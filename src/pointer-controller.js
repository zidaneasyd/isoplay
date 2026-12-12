import { HW, HH, ELEVATION_HEIGHT } from "./config.js";
import { screenToWorld, projectToGridClamped, pickTile } from "./geometry.js";

export function bindPointerInput({
  canvas,
  targetWindow = window,
  getState,
  actions,
  isSpriteMode = () => false,
  isObjectMode = () => false,
  canSelectTiles = () => !isSpriteMode()
}) {
  let isSelecting = false;
  let hasDraggedSelection = false;
  let shiftOnDown = false;
  let dragStartTile = null;
  let dragCurrentTile = null;
  let lastDragHoverKey = -1;
  let baseSelection = new Set();

  let isPanning = false;
  let panStartScreen = { x: 0, y: 0 };
  let panStartOffset = { x: 0, y: 0 };

  function updateDragBoundingVisual(rMin, rMax, cMin, cMax) {
    const { originX, originY } = getState();
    const u1 = rMin;
    const v1 = cMin;
    const u2 = rMax + 1;
    const v2 = cMax + 1;

    const pTop = `${originX + (u1 - v1) * HW},${originY + (u1 + v1) * HH}`;
    const pRight = `${originX + (u2 - v1) * HW},${originY + (u2 + v1) * HH}`;
    const pBottom = `${originX + (u2 - v2) * HW},${originY + (u2 + v2) * HH}`;
    const pLeft = `${originX + (u1 - v2) * HW},${originY + (u1 + v2) * HH}`;

    actions.dragBoundingPoly.setAttribute("points", `${pTop} ${pRight} ${pBottom} ${pLeft}`);
    actions.dragBoundingPoly.setAttribute("visibility", "visible");
  }

  canvas.addEventListener("wheel", e => {
    e.preventDefault();
    const zoomIntensity = e.ctrlKey ? 0.015 : 0.0015;
    const factor = Math.exp(-e.deltaY * zoomIntensity);
    actions.zoomAtPoint(factor, e.clientX, e.clientY);
  }, { passive: false });

  canvas.addEventListener("contextmenu", e => {
    e.preventDefault();
    if (isObjectMode()) {
      const state = getState();
      const point = screenToWorld(e.clientX, e.clientY, state);
      const tile = pickTile(point.x, point.y, state, { HW, HH, ELEVATION_HEIGHT });
      actions.showObjectContextMenu?.(e.clientX, e.clientY, tile);
    }
  });

  canvas.addEventListener("pointerdown", e => {
    const state = getState();
    if (e.button === 2 && isObjectMode()) return;
    const pt = screenToWorld(e.clientX, e.clientY, state);
    const hit = pickTile(pt.x, pt.y, state, { HW, HH, ELEVATION_HEIGHT });

    if (e.button === 1 || e.button === 2 || (e.button === 0 && (state.isSpacePressed || !hit || !canSelectTiles()))) {
      isPanning = true;
      hasDraggedSelection = false;
      panStartScreen = { x: e.clientX, y: e.clientY };
      panStartOffset = { x: state.panX, y: state.panY };
      canvas.classList.add("panning");
      actions.onPanStateChange?.(true);
      if (!isSpriteMode()) actions.markHoverDirty();
      return;
    }

    if (e.button !== 0) return;

    if (!isSpriteMode()) actions.setHoveredTile(hit);
    if (!canSelectTiles()) return;
    isSelecting = true;
    hasDraggedSelection = false;
    shiftOnDown = e.shiftKey;
    dragStartTile = hit;
    dragCurrentTile = hit;
    lastDragHoverKey = hit.r * state.gridSize + hit.c;
    baseSelection = new Set(state.activeTiles);
    actions.scheduleRender();
  });

  canvas.addEventListener("pointermove", e => {
    if (isPanning) {
      const dx = e.clientX - panStartScreen.x;
      const dy = e.clientY - panStartScreen.y;
      if (Math.hypot(dx, dy) > 3) hasDraggedSelection = true;
      actions.setCamera(panStartOffset.x + dx, panStartOffset.y + dy);
      return;
    }

    const state = getState();
    const pt = screenToWorld(e.clientX, e.clientY, state);
    const hit = pickTile(pt.x, pt.y, state, { HW, HH, ELEVATION_HEIGHT });
    if (!isSpriteMode() && (
      (!hit && state.hoveredTile) ||
      (hit && (!state.hoveredTile || hit.r !== state.hoveredTile.r || hit.c !== state.hoveredTile.c))
    )) {
      actions.setHoveredTile(hit);
    }

    if (!isSelecting || !dragStartTile) return;
    if (!canSelectTiles()) {
      endSelecting();
      return;
    }

    const cur = hit || projectToGridClamped(pt.x, pt.y, state, { HW, HH });
    const curKey = cur.r * state.gridSize + cur.c;
    if (curKey === lastDragHoverKey) return;
    lastDragHoverKey = curKey;

    if (cur.r !== dragStartTile.r || cur.c !== dragStartTile.c) hasDraggedSelection = true;

    if (hasDraggedSelection) {
      dragCurrentTile = cur;
      const rMin = Math.min(dragStartTile.r, dragCurrentTile.r);
      const rMax = Math.max(dragStartTile.r, dragCurrentTile.r);
      const cMin = Math.min(dragStartTile.c, dragCurrentTile.c);
      const cMax = Math.max(dragStartTile.c, dragCurrentTile.c);

      state.activeTiles.clear();
      if (shiftOnDown) {
        for (const idx of baseSelection) state.activeTiles.add(idx);
      }
      for (let r = rMin; r <= rMax; r++) {
        const rowBase = r * state.gridSize;
        for (let c = cMin; c <= cMax; c++) state.activeTiles.add(rowBase + c);
      }

      updateDragBoundingVisual(rMin, rMax, cMin, cMax);
      actions.markSelectionDirty();
    }
  });

  function endPanning() {
    isPanning = false;
    hasDraggedSelection = false;
    canvas.classList.remove("panning");
    actions.onPanStateChange?.(false);
    if (!isSpriteMode()) actions.markHoverDirty();
  }

  function endSelecting() {
    isSelecting = false;
    hasDraggedSelection = false;
    dragStartTile = null;
    dragCurrentTile = null;
    lastDragHoverKey = -1;
    actions.dragBoundingPoly.setAttribute("visibility", "hidden");
    actions.scheduleRender();
  }

  function resetActivePointers() {
    if (isPanning) endPanning();
    if (isSelecting) endSelecting();
  }

  targetWindow.addEventListener("pointerup", e => {
    const state = getState();
    if (isPanning) {
      if (canSelectTiles() && e.button === 0 && !hasDraggedSelection && !e.shiftKey && !state.isSpacePressed) {
        state.activeTiles.clear();
        actions.markSelectionDirty();
      }
      endPanning();
      return;
    }

    if (!isSelecting) return;

    if (canSelectTiles() && !hasDraggedSelection && dragStartTile) {
      const idx = dragStartTile.r * state.gridSize + dragStartTile.c;
      if (shiftOnDown) {
        if (state.activeTiles.has(idx)) state.activeTiles.delete(idx);
        else state.activeTiles.add(idx);
      } else {
        state.activeTiles.clear();
        state.activeTiles.add(idx);
      }
      actions.markSelectionDirty(false);
    }

    endSelecting();
  });

  targetWindow.addEventListener("pointercancel", resetActivePointers);
  targetWindow.addEventListener("blur", resetActivePointers);

  canvas.addEventListener("pointerleave", () => {
    if (!isSpriteMode() && getState().hoveredTile !== null) actions.setHoveredTile(null);
  });

  return {
    get isPanning() {
      return isPanning;
    }
  };
}
