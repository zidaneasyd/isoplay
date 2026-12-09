import { screenToWorld, projectToGridClamped, pickTile } from "./geometry.js";

export function createPointerController({
  svg,
  target,
  activeTiles,
  getCamera,
  setPan,
  getTerrain,
  isSpacePressed,
  getHoveredTile,
  setHoveredTile,
  updateDragBoundingVisual,
  clearDragBounding,
  markDirty,
  scheduleRender,
  zoomAtPoint,
  resize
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

  svg.addEventListener("wheel", event => {
    event.preventDefault();
    const zoomIntensity = event.ctrlKey ? 0.015 : 0.0015;
    zoomAtPoint(Math.exp(-event.deltaY * zoomIntensity), event.clientX, event.clientY);
  }, { passive: false });

  svg.addEventListener("contextmenu", event => event.preventDefault());

  svg.addEventListener("pointerdown", event => {
    const camera = getCamera();
    const terrain = getTerrain();
    const point = screenToWorld(event.clientX, event.clientY, camera.panX, camera.panY, camera.zoom);
    const hit = pickTile(point.x, point.y, terrain);

    if (event.button === 1 || event.button === 2 || (event.button === 0 && (isSpacePressed() || !hit))) {
      isPanning = true;
      hasDraggedSelection = false;
      panStartScreen = { x: event.clientX, y: event.clientY };
      panStartOffset = { x: camera.panX, y: camera.panY };
      svg.classList.add("panning");
      markDirty({ hover: true });
      scheduleRender();
      return;
    }

    if (event.button !== 0) return;
    setHoveredTile(hit);
    markDirty({ hover: true });
    isSelecting = true;
    hasDraggedSelection = false;
    shiftOnDown = event.shiftKey;
    dragStartTile = hit;
    dragCurrentTile = hit;
    lastDragHoverKey = hit.r * terrain.gridSize + hit.c;
    baseSelection = new Set(activeTiles);
    scheduleRender();
  });

  svg.addEventListener("pointermove", event => {
    if (isPanning) {
      const dx = event.clientX - panStartScreen.x;
      const dy = event.clientY - panStartScreen.y;
      if (Math.hypot(dx, dy) > 3) hasDraggedSelection = true;
      setPan(panStartOffset.x + dx, panStartOffset.y + dy);
      scheduleRender();
      return;
    }

    const camera = getCamera();
    const terrain = getTerrain();
    const point = screenToWorld(event.clientX, event.clientY, camera.panX, camera.panY, camera.zoom);
    const hit = pickTile(point.x, point.y, terrain);
    const hoveredTile = getHoveredTile();
    if ((!hit && hoveredTile) || (hit && (!hoveredTile || hit.r !== hoveredTile.r || hit.c !== hoveredTile.c))) {
      setHoveredTile(hit);
      markDirty({ hover: true });
      scheduleRender();
    }

    if (!isSelecting || !dragStartTile) return;
    const current = hit || projectToGridClamped(point.x, point.y, terrain);
    const currentKey = current.r * terrain.gridSize + current.c;
    if (currentKey === lastDragHoverKey) return;
    lastDragHoverKey = currentKey;
    if (current.r !== dragStartTile.r || current.c !== dragStartTile.c) hasDraggedSelection = true;

    if (hasDraggedSelection) {
      dragCurrentTile = current;
      const rMin = Math.min(dragStartTile.r, dragCurrentTile.r);
      const rMax = Math.max(dragStartTile.r, dragCurrentTile.r);
      const cMin = Math.min(dragStartTile.c, dragCurrentTile.c);
      const cMax = Math.max(dragStartTile.c, dragCurrentTile.c);
      activeTiles.clear();
      if (shiftOnDown) for (const idx of baseSelection) activeTiles.add(idx);
      for (let r = rMin; r <= rMax; r++) {
        const rowBase = r * terrain.gridSize;
        for (let c = cMin; c <= cMax; c++) activeTiles.add(rowBase + c);
      }
      updateDragBoundingVisual(rMin, rMax, cMin, cMax);
      markDirty({ selection: true });
      scheduleRender();
    }
  });

  target.addEventListener("pointerup", event => {
    const terrain = getTerrain();
    if (isPanning) {
      if (event.button === 0 && !hasDraggedSelection && !event.shiftKey && !isSpacePressed()) {
        activeTiles.clear();
        markDirty({ selection: true });
      }
      isPanning = false;
      hasDraggedSelection = false;
      svg.classList.remove("panning");
      markDirty({ hover: true });
      scheduleRender();
      return;
    }

    if (!isSelecting) return;
    if (!hasDraggedSelection && dragStartTile) {
      const idx = dragStartTile.r * terrain.gridSize + dragStartTile.c;
      if (shiftOnDown) {
        activeTiles.has(idx) ? activeTiles.delete(idx) : activeTiles.add(idx);
      } else {
        activeTiles.clear();
        activeTiles.add(idx);
      }
      markDirty({ selection: true });
    }

    isSelecting = false;
    hasDraggedSelection = false;
    dragStartTile = null;
    dragCurrentTile = null;
    lastDragHoverKey = -1;
    clearDragBounding();
    scheduleRender();
  });

  svg.addEventListener("pointerleave", () => {
    if (getHoveredTile() !== null) {
      setHoveredTile(null);
      markDirty({ hover: true });
      scheduleRender();
    }
  });

  target.addEventListener("resize", () => resize(target.innerWidth, target.innerHeight));

  return { get isPanning() { return isPanning; } };
}
