import { elevationStep, gridToScreen, screenToGrid, tileW, tileH } from "../core/isometric.js";

const tileBatchSize = 64;
const renderOverscan = 64;

function drawTileWalls(context, centerX, centerY, tile, getNeighborHeight) {
  const height = tile.height ?? 0;
  if (height <= 0) return;
  const topY = centerY - height * elevationStep;
  const neighborX = getNeighborHeight(tile.col + 1, tile.row) ?? 0;
  if (neighborX < height) {
    const drop = (height - neighborX) * elevationStep;
    context.beginPath();
    context.moveTo(centerX + tileW / 2, topY);
    context.lineTo(centerX, topY + tileH / 2);
    context.lineTo(centerX, topY + tileH / 2 + drop);
    context.lineTo(centerX + tileW / 2, topY + drop);
    context.closePath();
    context.fillStyle = "#2d2d2d";
    context.fill();
  }

  const neighborY = getNeighborHeight(tile.col, tile.row + 1) ?? 0;
  if (neighborY < height) {
    const drop = (height - neighborY) * elevationStep;
    context.beginPath();
    context.moveTo(centerX, topY + tileH / 2);
    context.lineTo(centerX - tileW / 2, topY);
    context.lineTo(centerX - tileW / 2, topY + drop);
    context.lineTo(centerX, topY + tileH / 2 + drop);
    context.closePath();
    context.fillStyle = "#252525";
    context.fill();
  }
}

export function drawTile(context, centerX, centerY, color, strokeColor = null, strokeWidth = 1) {
  context.beginPath();
  context.moveTo(centerX, centerY - tileH / 2);
  context.lineTo(centerX + tileW / 2, centerY);
  context.lineTo(centerX, centerY + tileH / 2);
  context.lineTo(centerX - tileW / 2, centerY);
  context.closePath();
  context.fillStyle = color;
  context.fill();
  if (strokeColor) {
    context.strokeStyle = strokeColor;
    context.lineWidth = strokeWidth;
    context.stroke();
  }
}

export function drawTileOutline(context, centerX, centerY, strokeColor = "#60a5fa", strokeWidth = 1) {
  context.beginPath();
  context.moveTo(centerX, centerY - tileH / 2);
  context.lineTo(centerX + tileW / 2, centerY);
  context.lineTo(centerX, centerY + tileH / 2);
  context.lineTo(centerX - tileW / 2, centerY);
  context.closePath();
  context.strokeStyle = strokeColor;
  context.lineWidth = strokeWidth;
  context.stroke();
}

export function drawTileColumn(context, width, height, tile, {
  bounds = null,
  strokeColor = null,
  strokeWidth = 1,
  getTileHeight = () => 0,
} = {}) {
  if (!isTileInBounds(tile, bounds)) return 0;
  const position = gridToScreen(tile.col, tile.row);
  const centerX = width / 2 + position.x;
  const centerY = height / 2 + position.y;
  drawTileWalls(context, centerX, centerY, tile, getTileHeight);
  drawTile(
    context,
    centerX,
    centerY - (tile.height ?? 0) * elevationStep,
    tile.color ?? "#383838",
    strokeColor,
    strokeWidth
  );
  return 1;
}

export function createBoardGeometry(gridSize, PathClass = globalThis.Path2D) {
  if (typeof PathClass !== "function") {
    throw new Error("Path2D is required to create cached board geometry");
  }
  const half = gridSize / 2;
  const board = new PathClass();
  const lines = new PathClass();
  const corners = [[-half, -half], [half, -half], [half, half], [-half, half]]
    .map(([col, row]) => gridToScreen(col, row));

  board.moveTo(corners[0].x, corners[0].y);
  for (const corner of corners.slice(1)) board.lineTo(corner.x, corner.y);
  board.closePath();

  for (let step = 0; step <= gridSize; step += 1) {
    const offset = step - half;
    const colStart = gridToScreen(offset, -half);
    const colEnd = gridToScreen(offset, half);
    const rowStart = gridToScreen(-half, offset);
    const rowEnd = gridToScreen(half, offset);
    lines.moveTo(colStart.x, colStart.y);
    lines.lineTo(colEnd.x, colEnd.y);
    lines.moveTo(rowStart.x, rowStart.y);
    lines.lineTo(rowEnd.x, rowEnd.y);
  }

  return { gridSize, board, lines, lineCount: 2 * (gridSize + 1) };
}

export function drawBoard(context, width, height, geometry, {
  fillColor = "#383838",
  strokeColor = null,
  strokeWidth = 1,
} = {}) {
  context.save();
  context.translate(width / 2, height / 2);
  context.fillStyle = fillColor;
  context.fill(geometry.board);
  if (strokeColor) {
    context.strokeStyle = strokeColor;
    context.lineWidth = strokeWidth;
    context.stroke(geometry.lines);
  }
  context.restore();
}

function zigZag(value) {
  return value >= 0 ? value * 2 : -value * 2 - 1;
}

function pairNumbers(a, b) {
  const sum = a + b;
  return sum * (sum + 1) / 2 + b;
}

function tileSurfaceKey(col, row, height) {
  return pairNumbers(pairNumbers(zigZag(col), zigZag(row)), zigZag(height));
}

function collectTileSurfaces(tiles, bounds = null) {
  const visibleTiles = [];
  const surfaces = new Set();
  for (const tile of tiles) {
    if (!isTileInBounds(tile, bounds)) continue;
    visibleTiles.push(tile);
    surfaces.add(tileSurfaceKey(tile.col, tile.row, tile.height ?? 0));
  }
  return { visibleTiles, surfaces };
}

function addUniqueTileEdges(path, centerX, centerY, tile, surfaces) {
  const tileHeight = tile.height ?? 0;
  const topX = centerX;
  const topY = centerY - tileH / 2;
  const rightX = centerX + tileW / 2;
  const rightY = centerY;
  const bottomX = centerX;
  const bottomY = centerY + tileH / 2;
  const leftX = centerX - tileW / 2;
  const leftY = centerY;
  path.moveTo(topX, topY);
  path.lineTo(rightX, rightY);
  path.moveTo(rightX, rightY);
  path.lineTo(bottomX, bottomY);
  if (!surfaces.has(tileSurfaceKey(tile.col, tile.row + 1, tileHeight))) {
    path.moveTo(bottomX, bottomY);
    path.lineTo(leftX, leftY);
  }
  if (!surfaces.has(tileSurfaceKey(tile.col - 1, tile.row, tileHeight))) {
    path.moveTo(leftX, leftY);
    path.lineTo(topX, topY);
  }
}

export function drawTileBatch(context, width, height, tiles, {
  bounds = null,
  fillColor,
  strokeColor = null,
  strokeWidth = 1,
} = {}) {
  const originX = width / 2;
  const originY = height / 2;
  const { visibleTiles, surfaces } = collectTileSurfaces(tiles, bounds);
  if (visibleTiles.length === 0) return 0;
  context.beginPath();
  for (const tile of visibleTiles) {
    const position = gridToScreen(tile.col, tile.row);
    const centerX = originX + position.x;
    const centerY = originY + position.y - (tile.height ?? 0) * elevationStep;
    context.moveTo(centerX, centerY - tileH / 2);
    context.lineTo(centerX + tileW / 2, centerY);
    context.lineTo(centerX, centerY + tileH / 2);
    context.lineTo(centerX - tileW / 2, centerY);
    context.closePath();
  }
  context.fillStyle = fillColor;
  context.fill();
  if (strokeColor) {
    context.beginPath();
    for (const tile of visibleTiles) {
      const position = gridToScreen(tile.col, tile.row);
      addUniqueTileEdges(
        context,
        originX + position.x,
        originY + position.y - (tile.height ?? 0) * elevationStep,
        tile,
        surfaces
      );
    }
    context.strokeStyle = strokeColor;
    context.lineWidth = strokeWidth;
    context.stroke();
  }
  return visibleTiles.length;
}

function createTileBatchGeometry(tiles, PathClass) {
  if (typeof PathClass !== "function") {
    throw new Error("Path2D is required to cache tile batch geometry");
  }
  const fillPath = new PathClass();
  const strokePath = new PathClass();
  const { visibleTiles, surfaces } = collectTileSurfaces(tiles);
  for (const tile of visibleTiles) {
    const position = gridToScreen(tile.col, tile.row);
    const centerY = position.y - (tile.height ?? 0) * elevationStep;
    fillPath.moveTo(position.x, centerY - tileH / 2);
    fillPath.lineTo(position.x + tileW / 2, centerY);
    fillPath.lineTo(position.x, centerY + tileH / 2);
    fillPath.lineTo(position.x - tileW / 2, centerY);
    fillPath.closePath();
    addUniqueTileEdges(strokePath, position.x, centerY, tile, surfaces);
  }
  return { fillPath, strokePath, count: visibleTiles.length };
}

export function createTileBatchCache(PathClass = globalThis.Path2D) {
  let cachedKey = null;
  let cachedGeometry = null;
  let buildCount = 0;

  return {
    get(revision, width, height, tiles) {
      if (revision !== cachedKey) {
        cachedGeometry = createTileBatchGeometry(tiles, PathClass);
        cachedKey = revision;
        buildCount += 1;
      }
      return cachedGeometry;
    },
    getBuildCount: () => buildCount,
  };
}

export function drawCachedTileBatch(context, geometry, {
  fillColor,
  strokeColor = null,
  strokeWidth = 1,
  originX = 0,
  originY = 0,
} = {}) {
  if (!geometry || geometry.count === 0) return 0;
  const translated = originX !== 0 || originY !== 0;
  if (translated) {
    context.save();
    context.translate(originX, originY);
  }
  context.fillStyle = fillColor;
  context.fill(geometry.fillPath);
  if (strokeColor) {
    context.strokeStyle = strokeColor;
    context.lineWidth = strokeWidth;
    context.stroke(geometry.strokePath);
  }
  if (translated) context.restore();
  return geometry.count;
}

export function getVisibleTileBounds(camera, width, height) {
  const corners = [
    { x: -renderOverscan, y: -renderOverscan },
    { x: width + renderOverscan, y: -renderOverscan },
    { x: width + renderOverscan, y: height + renderOverscan },
    { x: -renderOverscan, y: height + renderOverscan },
  ].map((point) => {
    const world = camera.screenToWorld(point, width, height);
    return screenToGrid(world.x - width / 2, world.y - height / 2);
  });
  const columns = corners.map(({ col }) => col);
  const rows = corners.map(({ row }) => row);
  const { zoom, offsetX, offsetY } = camera.getState();

  // A tile spans one grid unit along each projected axis. The margin keeps
  // diamonds intersecting a viewport edge from being culled by their centers.
  return {
    minCol: Math.floor(Math.min(...columns)) - 1,
    maxCol: Math.ceil(Math.max(...columns)) + 1,
    minRow: Math.floor(Math.min(...rows)) - 1,
    maxRow: Math.ceil(Math.max(...rows)) + 1,
    width,
    height,
    margin: renderOverscan,
    zoom,
    offsetX,
    offsetY,
  };
}

export function isTileInBounds(tile, bounds) {
  if (!bounds) return true;
  const margin = bounds.margin ?? 0;
  if (
    tile.col < bounds.minCol || tile.col > bounds.maxCol
    || tile.row < bounds.minRow || tile.row > bounds.maxRow
  ) return false;

  const centerX = bounds.width / 2 + bounds.offsetX
    + (tile.col - tile.row) * tileW / 2 * bounds.zoom;
  const centerY = bounds.height / 2 + bounds.offsetY
    + ((tile.col + tile.row) * tileH / 2 - (tile.height ?? 0) * elevationStep) * bounds.zoom;
  const halfWidth = tileW / 2 * bounds.zoom;
  const halfHeight = tileH / 2 * bounds.zoom;
  const columnDrop = (tile.height ?? 0) * elevationStep * bounds.zoom;
  const overlapsX = centerX + halfWidth >= -margin && centerX - halfWidth <= bounds.width + margin;
  const overlapsY = centerY + halfHeight + columnDrop >= -margin
    && centerY - halfHeight <= bounds.height + margin;
  // The diagonal viewport checks describe the top diamond. A raised tile's
  // wall can still intersect the viewport even when that diamond does not.
  if ((tile.height ?? 0) > 0) return overlapsX && overlapsY;
  const diagonalExtent = Math.max(halfWidth, halfHeight);
  const diagonalSum = centerX + centerY;
  const diagonalDifference = centerX - centerY;

  return overlapsX && overlapsY
    && diagonalSum + diagonalExtent >= -2 * margin
    && diagonalSum - diagonalExtent <= bounds.width + bounds.height + 2 * margin
    && diagonalDifference + diagonalExtent >= -bounds.height - 2 * margin
    && diagonalDifference - diagonalExtent <= bounds.width + 2 * margin;
}

export function countVisibleGridTiles(gridWidth, gridHeight = gridWidth, bounds = null) {
  const colCenter = (gridWidth - 1) / 2;
  const rowCenter = (gridHeight - 1) / 2;
  const firstRow = bounds ? Math.max(0, Math.ceil(bounds.minRow + rowCenter)) : 0;
  const lastRow = bounds ? Math.min(gridHeight - 1, Math.floor(bounds.maxRow + rowCenter)) : gridHeight - 1;
  const firstCol = bounds ? Math.max(0, Math.ceil(bounds.minCol + colCenter)) : 0;
  const lastCol = bounds ? Math.min(gridWidth - 1, Math.floor(bounds.maxCol + colCenter)) : gridWidth - 1;
  let count = 0;

  for (let row = firstRow; row <= lastRow; row += 1) {
    for (let col = firstCol; col <= lastCol; col += 1) {
      if (isTileInBounds({ col: col - colCenter, row: row - rowCenter }, bounds)) count += 1;
    }
  }
  return count;
}

export function drawTiles(context, width, height, tiles, {
  alreadySorted = false,
  bounds = null,
  strokeColor = null,
  strokeWidth = 1,
  getTileHeight = () => 0,
  onAfterTile = null,
} = {}) {
  const originX = width / 2;
  const originY = height / 2;
  const sortedTiles = alreadySorted ? tiles : [...tiles].sort((a, b) =>
    (a.col + a.row) - (b.col + b.row)
    || (a.height ?? 0) - (b.height ?? 0)
    || a.col - b.col
    || a.row - b.row
  );

  let renderedTiles = 0;
  let currentColor = null;
  let batchCount = 0;
  const flushBatch = () => {
    if (batchCount === 0) return;
    context.fillStyle = currentColor;
    context.fill();
    if (strokeColor) {
      context.strokeStyle = strokeColor;
      context.lineWidth = strokeWidth;
      context.stroke();
    }
    batchCount = 0;
  };
  const drawAfterTile = (tile) => {
    const draw = onAfterTile?.(tile);
    if (typeof draw !== "function") return;
    flushBatch();
    draw();
  };

  for (const tile of sortedTiles) {
    if (!isTileInBounds(tile, bounds)) continue;
    const color = tile.color ?? "#383838";
    const position = gridToScreen(tile.col, tile.row);
    if ((tile.height ?? 0) > 0) flushBatch();
    drawTileWalls(
      context,
      originX + position.x,
      originY + position.y,
      tile,
      getTileHeight
    );
    const canBatch = color === "#383838" && (tile.height ?? 0) === 0;
    if (!canBatch) {
      flushBatch();
      drawTile(
        context,
        originX + position.x,
        originY + position.y - (tile.height ?? 0) * elevationStep,
        color,
        strokeColor,
        strokeWidth
      );
      currentColor = null;
      renderedTiles += 1;
      drawAfterTile(tile);
      continue;
    }
    if (color !== currentColor || batchCount >= tileBatchSize) {
      flushBatch();
      currentColor = color;
      context.beginPath();
    }
    const centerX = originX + position.x;
    const centerY = originY + position.y - (tile.height ?? 0) * elevationStep;
    context.moveTo(centerX, centerY - tileH / 2);
    context.lineTo(centerX + tileW / 2, centerY);
    context.lineTo(centerX, centerY + tileH / 2);
    context.lineTo(centerX - tileW / 2, centerY);
    context.closePath();
    batchCount += 1;
    renderedTiles += 1;
    drawAfterTile(tile);
  }
  flushBatch();
  return renderedTiles;
}

export function drawGrid(
  context,
  width,
  height,
  gridWidth,
  gridHeight = gridWidth,
  { showAxes = true, showGrid = true, strokeScale = 1, bounds = null, onGridLines = null, axisRotation = 0 } = {}
) {
  // Cell coordinates are centered on the world origin; odd dimensions put (0, 0) on a cell.
  const colCenter = (gridWidth - 1) / 2;
  const rowCenter = (gridHeight - 1) / 2;
  const originX = width / 2;
  const originY = height / 2;
  let renderedGridCells = 0;

  if (showGrid) {
    const firstRow = bounds ? Math.max(0, Math.ceil(bounds.minRow + rowCenter)) : 0;
    const lastRow = bounds ? Math.min(gridHeight - 1, Math.floor(bounds.maxRow + rowCenter)) : gridHeight - 1;
    const firstCol = bounds ? Math.max(0, Math.ceil(bounds.minCol + colCenter)) : 0;
    const lastCol = bounds ? Math.min(gridWidth - 1, Math.floor(bounds.maxCol + colCenter)) : gridWidth - 1;
    const visible = new Uint8Array(gridWidth * gridHeight);
    for (let row = firstRow; row <= lastRow; row += 1) {
      for (let col = firstCol; col <= lastCol; col += 1) {
        const tile = { col: col - colCenter, row: row - rowCenter };
        if (!isTileInBounds(tile, bounds)) continue;
        visible[row * gridWidth + col] = 1;
        renderedGridCells += 1;
      }
    }

    let edgeCount = 0;
    context.beginPath();
    for (let row = firstRow; row <= lastRow; row += 1) {
      for (let col = firstCol; col <= lastCol; col += 1) {
        const index = row * gridWidth + col;
        if (!visible[index]) continue;
        const position = gridToScreen(col - colCenter, row - rowCenter);
        const tileX = originX + position.x;
        const tileY = originY + position.y;
        const topX = tileX;
        const topY = tileY - tileH / 2;
        const rightX = tileX + tileW / 2;
        const rightY = tileY;
        const bottomX = tileX;
        const bottomY = tileY + tileH / 2;
        const leftX = tileX - tileW / 2;
        const leftY = tileY;

        context.moveTo(topX, topY);
        context.lineTo(rightX, rightY);
        context.moveTo(rightX, rightY);
        context.lineTo(bottomX, bottomY);
        edgeCount += 2;

        if (row + 1 >= gridHeight || visible[index + gridWidth] === 0) {
          context.moveTo(bottomX, bottomY);
          context.lineTo(leftX, leftY);
          edgeCount += 1;
        }
        if (col === 0 || visible[index - 1] === 0) {
          context.moveTo(leftX, leftY);
          context.lineTo(topX, topY);
          edgeCount += 1;
        }
      }
    }
    if (edgeCount > 0) {
      context.strokeStyle = "#4c4c4c";
      context.lineWidth = strokeScale;
      context.stroke();
    }
    onGridLines?.(edgeCount);
  } else {
    onGridLines?.(0);
  }

  if (!showAxes) return renderedGridCells;

  const rotation = ((axisRotation % 4) + 4) % 4;
  const axes = [
    [{ axis: "col", sign: 1 }, { axis: "row", sign: 1 }],
    [{ axis: "row", sign: 1 }, { axis: "col", sign: -1 }],
    [{ axis: "col", sign: -1 }, { axis: "row", sign: -1 }],
    [{ axis: "row", sign: -1 }, { axis: "col", sign: 1 }],
  ][rotation];

  function drawAxis({ axis, sign }, color, positiveLabel, negativeLabel) {
    const extent = axis === "col" ? gridWidth / 2 : gridHeight / 2;
    const positive = axis === "col"
      ? gridToScreen(sign * extent, 0)
      : gridToScreen(0, sign * extent);
    const negative = { x: -positive.x, y: -positive.y };
    context.beginPath();
    context.moveTo(originX + negative.x, originY + negative.y);
    context.lineTo(originX + positive.x, originY + positive.y);
    context.strokeStyle = color;
    context.lineWidth = strokeScale;
    context.stroke();

    const length = Math.hypot(positive.x, positive.y) || 1;
    context.fillStyle = color;
    context.fillText?.(positiveLabel,
      originX + positive.x + positive.x / length * 9 * strokeScale,
      originY + positive.y + positive.y / length * 9 * strokeScale);
    context.fillText?.(negativeLabel,
      originX + negative.x - positive.x / length * 8 * strokeScale,
      originY + negative.y - positive.y / length * 8 * strokeScale);
  }

  const yAxisTipX = originX;
  const yAxisTipY = originY - 40;
  const arrowSize = 4;
  context.beginPath();
  context.moveTo(originX, originY);
  context.lineTo(yAxisTipX, yAxisTipY);
  context.strokeStyle = "#22c55e";
  context.lineWidth = strokeScale;
  context.stroke();

  context.beginPath();
  context.moveTo(yAxisTipX, yAxisTipY);
  context.lineTo(yAxisTipX - arrowSize / 2, yAxisTipY + arrowSize);
  context.moveTo(yAxisTipX, yAxisTipY);
  context.lineTo(yAxisTipX + arrowSize / 2, yAxisTipY + arrowSize);
  context.strokeStyle = "#22c55e";
  context.lineWidth = strokeScale;
  context.stroke();

  context.font = `600 ${10 * strokeScale}px system-ui, sans-serif`;
  context.textAlign = "center";
  context.textBaseline = "middle";
  drawAxis(axes[0], "#3b82f6", "+X", "-X");
  drawAxis(axes[1], "#ef4444", "+Y", "-Y");
  context.fillStyle = "#22c55e";
  context.fillText?.("+Z", yAxisTipX, yAxisTipY - 8 * strokeScale);

  // Mark the world origin where the two grid axes meet.
  context.beginPath();
  context.arc(originX, originY, 3 * strokeScale, 0, Math.PI * 2);
  context.fillStyle = "#f5f5f5";
  context.fill();

  return renderedGridCells;
}

export function drawWorldAxes(context, width, height, {
  zoom = 1,
  offsetX = 0,
  offsetY = 0,
  pixelRatio = 1,
  gridSize = 9,
  margin = 64,
  zHeight = 128,
  color = "rgba(243, 244, 246, .8)",
  strokeWidth = 1,
} = {}) {
  context.save();
  context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);

  const origin = { x: width / 2 + offsetX, y: height / 2 + offsetY };
  const directionX = { x: tileW / 2 * zoom, y: tileH / 2 * zoom };
  const directionY = { x: -tileW / 2 * zoom, y: tileH / 2 * zoom };
  const axisReach = (gridSize / 2) * Math.hypot(tileW / 2, tileH / 2) * zoom + margin;

  function lineBounds(direction) {
    let minT = -Infinity;
    let maxT = Infinity;
    for (const [position, delta, limit] of [
      [origin.x, direction.x, width],
      [origin.y, direction.y, height],
    ]) {
      if (Math.abs(delta) < 1e-9) {
        if (position < 0 || position > limit) return null;
        continue;
      }
      const first = (0 - position) / delta;
      const second = (limit - position) / delta;
      minT = Math.max(minT, Math.min(first, second));
      maxT = Math.min(maxT, Math.max(first, second));
    }
    const maxAxisT = axisReach / Math.hypot(direction.x, direction.y);
    minT = Math.max(minT, -maxAxisT);
    maxT = Math.min(maxT, maxAxisT);
    return minT <= maxT ? [minT, maxT] : null;
  }

  function drawAxis(direction, positiveLabel, negativeLabel) {
    const bounds = lineBounds(direction);
    if (!bounds) return;
    const [minT, maxT] = bounds;
    const start = { x: origin.x + minT * direction.x, y: origin.y + minT * direction.y };
    const end = { x: origin.x + maxT * direction.x, y: origin.y + maxT * direction.y };
    const length = Math.hypot(direction.x, direction.y) || 1;
    const unit = { x: direction.x / length, y: direction.y / length };

    context.beginPath();
    context.moveTo(start.x, start.y);
    context.lineTo(end.x, end.y);
    context.strokeStyle = color;
    context.lineWidth = strokeWidth;
    context.stroke();

    context.fillStyle = color;
    context.font = "600 10px system-ui, sans-serif";
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText(positiveLabel,
      end.x - unit.x * 20 - unit.y * 8,
      end.y - unit.y * 20 + unit.x * 8);
    context.fillText(negativeLabel,
      start.x + unit.x * 20 - unit.y * 8,
      start.y + unit.y * 20 + unit.x * 8);
  }

  drawAxis(directionX, "+X", "-X");
  drawAxis(directionY, "+Y", "-Y");

  const zTip = { x: origin.x, y: origin.y - zHeight };
  context.beginPath();
  context.moveTo(origin.x, origin.y);
  context.lineTo(zTip.x, zTip.y);
  context.strokeStyle = color;
  context.lineWidth = strokeWidth;
  context.stroke();
  context.beginPath();
  context.moveTo(zTip.x, zTip.y);
  context.lineTo(zTip.x - 4, zTip.y + 9);
  context.moveTo(zTip.x, zTip.y);
  context.lineTo(zTip.x + 4, zTip.y + 9);
  context.stroke();
  context.fillStyle = color;
  context.font = "600 10px system-ui, sans-serif";
  context.textAlign = "center";
  context.textBaseline = "bottom";
  context.fillText("+Z", zTip.x, zTip.y - 5);
  context.restore();
}
