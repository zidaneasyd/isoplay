import {
  elevationStep,
  gridToScreen,
  MAX_ELEVATION,
  screenToGrid,
  tileH,
  tileW,
} from "../core/isometric.js";

function tilesOnLine(start, end) {
  const tiles = [];
  let col = start.col;
  let row = start.row;
  const dx = Math.abs(end.col - col);
  const sx = col < end.col ? 1 : -1;
  const dy = -Math.abs(end.row - row);
  const sy = row < end.row ? 1 : -1;
  let error = dx + dy;

  while (true) {
    tiles.push({ col, row, height: 0 });
    if (col === end.col && row === end.row) break;
    const doubledError = 2 * error;
    if (doubledError >= dy) {
      error += dy;
      col += sx;
    }
    if (doubledError <= dx) {
      error += dx;
      row += sy;
    }
  }

  return tiles;
}

function sameTile(a, b) {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.col === b.col && a.row === b.row
    && (a.height ?? 0) === (b.height ?? 0)
    && (a.color ?? null) === (b.color ?? null);
}

function roundedCoordinate(value) {
  const rounded = Math.round(value);
  return Object.is(rounded, -0) ? 0 : rounded;
}

function isWithinGrid(col, row, gridSize) {
  const center = (gridSize - 1) / 2;
  return Math.abs(col) <= center && Math.abs(row) <= center;
}

function pointOnWall(point, centerX, baseY, height, neighborHeight, side) {
  if (neighborHeight >= height) return false;
  const topCenterY = baseY - height * elevationStep;
  const drop = (height - neighborHeight) * elevationStep;
  let ax;
  let ay;
  let bx;
  let by;
  if (side === "x") {
    ax = centerX + tileW / 2;
    ay = topCenterY;
    bx = centerX;
    by = topCenterY + tileH / 2;
  } else {
    ax = centerX;
    ay = topCenterY + tileH / 2;
    bx = centerX - tileW / 2;
    by = topCenterY;
  }
  const dx = bx - ax;
  const u = (point.x - ax) / dx;
  if (u < -1e-9 || u > 1 + 1e-9) return false;
  const v = (point.y - (ay + u * (by - ay))) / drop;
  return v >= -1e-9 && v <= 1 + 1e-9;
}

function getWallTileAtPoint(point, width, height, gridSize, getTileHeight, col, row, side, dc, dr) {
  if (!isWithinGrid(col, row, gridSize)) return null;
  const tileHeight = getTileHeight(col, row) ?? 0;
  if (tileHeight <= 0) return null;
  const neighborHeight = getTileHeight(col + dc, row + dr) ?? 0;
  const position = gridToScreen(col, row);
  return pointOnWall(
    point,
    width / 2 + position.x,
    height / 2 + position.y,
    tileHeight,
    neighborHeight,
    side
  ) ? { col, row, height: tileHeight } : null;
}

export function getTileAtPoint(
  point,
  width,
  height,
  gridSize,
  getTileHeight = () => 0,
  maxElevation = MAX_ELEVATION
) {
  if (!point) return null;

  const highest = Math.min(MAX_ELEVATION, Math.max(0, Math.floor(maxElevation)));
  const localX = point.x - width / 2;
  const localY = point.y - height / 2;
  for (let level = highest; level >= 0; level -= 1) {
    const grid = screenToGrid(localX, localY + level * elevationStep);
    const col = roundedCoordinate(grid.col);
    const row = roundedCoordinate(grid.row);
    if (isWithinGrid(col, row, gridSize)
      && (getTileHeight(col, row) ?? 0) === level
      && Math.abs(grid.col - col) + Math.abs(grid.row - row) <= 1 + 1e-9) {
      return { col, row, height: level };
    }

    const wallTile = getWallTileAtPoint(
      point, width, height, gridSize, getTileHeight,
      roundedCoordinate(grid.col - 0.5), roundedCoordinate(grid.row), "x", 1, 0
    ) ?? getWallTileAtPoint(
      point, width, height, gridSize, getTileHeight,
      roundedCoordinate(grid.col), roundedCoordinate(grid.row - 0.5), "y", 0, 1
    );
    if (wallTile) return wallTile;
  }
  return null;
}

export function attachTileInteraction(canvas, {
  getCanvasSize,
  getGridSize,
  camera = { screenToWorld: (point) => point },
  getMultiSelect = () => true,
  getPointerMode = () => "object",
  getTileHeight = () => 0,
  getMaxElevation = () => MAX_ELEVATION,
  getObjectAtPoint = () => null,
  getPlatformAtPoint = () => null,
  onObjectSelect = () => {},
  onPlatformSelect = () => {},
  onEmptyObjectClick = () => {},
  onPlatformPlace = () => {},
  selection,
  onHover = () => {},
  onSelectionChange = () => {},
}) {
  let pointer = null;
  let hoveredTile = null;
  let hoveredEntity = null;
  let dragMode = null;
  let dragButtonMask = 0;
  let lastDragTile = null;

  function tileAtPointer() {
    if (!pointer) return null;
    const { width, height } = getCanvasSize();
    return getTileAtPoint(
      camera.screenToWorld(pointer, width, height),
      width,
      height,
      getGridSize(),
      getTileHeight,
      getMaxElevation()
    );
  }

  function objectAtPointer() {
    if (!pointer) return null;
    const { width, height } = getCanvasSize();
    return getObjectAtPoint(camera.screenToWorld(pointer, width, height), width, height);
  }

  function platformAtPointer() {
    if (!pointer) return null;
    const { width, height } = getCanvasSize();
    return getPlatformAtPoint(camera.screenToWorld(pointer, width, height), width, height);
  }

  function updateHover() {
    const object = objectAtPointer();
    const platform = object ? null : platformAtPointer();
    const nextEntity = object
      ? { kind: "object", item: object }
      : platform ? { kind: "platform", item: platform } : null;
    const picked = object ?? platform;
    const nextTile = picked ? {
      col: picked.col,
      row: picked.row,
      height: object ? (object.hoverHeight ?? getTileHeight(object.col, object.row)) : platform.hoverHeight,
    } : tileAtPointer();
    const tileUnchanged = sameTile(hoveredTile, nextTile);
    const entityUnchanged = hoveredEntity?.kind === nextEntity?.kind
      && (hoveredEntity?.item?.id ?? null) === (nextEntity?.item?.id ?? null);
    hoveredTile = nextTile;
    hoveredEntity = nextEntity;
    if (tileUnchanged && entityUnchanged) return;
    onHover(hoveredTile, hoveredEntity);
  }

  function canvasPoint(event) {
    const bounds = canvas.getBoundingClientRect?.() ?? { left: 0, top: 0 };
    return { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
  }

  function applySelection(tile, mode) {
    if (mode === "add") return selection.add(tile);
    return selection.remove(tile);
  }

  function updateSelection(mode) {
    if (!applySelection(tileAtPointer(), mode)) return;
    onSelectionChange(selection.getTiles());
  }

  function updateDragSelection(mode) {
    const tile = tileAtPointer();
    if (!tile) {
      lastDragTile = null;
      return;
    }
    const path = (lastDragTile ? tilesOnLine(lastDragTile, tile) : [tile])
      .map((pathTile) => ({ ...pathTile, height: getTileHeight(pathTile.col, pathTile.row) }));
    let changed = false;
    for (const pathTile of path) {
      if (applySelection(pathTile, mode)) changed = true;
    }
    lastDragTile = tile;
    if (!changed) return;
    onSelectionChange(selection.getTiles());
  }

  const listeners = {
    pointermove(event) {
      pointer = canvasPoint(event);
      updateHover();
      if (dragMode && (!getMultiSelect() || !event.shiftKey)) {
        dragMode = null;
        dragButtonMask = 0;
        lastDragTile = null;
      }
      if (dragMode && (event.buttons & dragButtonMask)) updateDragSelection(dragMode);
    },
    pointerleave() {
      if (!dragMode) {
        pointer = null;
        updateHover();
      }
    },
    pointerdown(event) {
      pointer = canvasPoint(event);
      updateHover();
      if (getPointerMode() === "platform") {
        if (event.button === 0 && !objectAtPointer() && !platformAtPointer()) {
          onPlatformPlace(tileAtPointer());
        }
        return;
      }
      if (!getMultiSelect() && event.button === 0 && (getPointerMode() === "neutral" || !event.shiftKey)) {
        const object = objectAtPointer();
        onObjectSelect(object);
        if (object) return;
        if (getPointerMode() === "neutral") {
          onPlatformSelect(platformAtPointer());
          return;
        }
        if (getPointerMode() === "object" && !platformAtPointer()) onEmptyObjectClick(tileAtPointer());
        return;
      }
      if (!getMultiSelect()) return;

      const tile = tileAtPointer();
      if (!event.shiftKey) {
        if (event.button !== 0 || !selection.selectOnly(tile)) return;
        onSelectionChange(selection.getTiles());
        return;
      }

      const mode = event.button === 0 ? "add" : event.button === 2 ? "remove" : null;
      if (!mode) return;

      const dragModeForGesture = mode;

      event.preventDefault();
      dragMode = dragModeForGesture;
      dragButtonMask = event.button === 0 ? 1 : 2;
      canvas.setPointerCapture?.(event.pointerId);
      updateSelection(dragModeForGesture);
      lastDragTile = tile;
    },
    pointerup(event) {
      pointer = canvasPoint(event);
      updateHover();
      dragMode = null;
      dragButtonMask = 0;
      lastDragTile = null;
    },
    pointercancel() { dragMode = null; dragButtonMask = 0; lastDragTile = null; },
    lostpointercapture() { dragMode = null; dragButtonMask = 0; lastDragTile = null; },
    contextmenu(event) { event.preventDefault(); },
  };

  for (const [name, listener] of Object.entries(listeners)) {
    canvas.addEventListener?.(name, listener);
  }

  return {
    getHoveredTile: () => hoveredTile,
    getHoveredEntity: () => hoveredEntity,
    refreshHover: updateHover,
    dispose() {
      for (const [name, listener] of Object.entries(listeners)) {
        canvas.removeEventListener?.(name, listener);
      }
    },
  };
}
