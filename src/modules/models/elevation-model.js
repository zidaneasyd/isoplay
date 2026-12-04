import { MAX_ELEVATION } from "../core/isometric.js";

function assertGridSize(gridSize) {
  if (!Number.isSafeInteger(gridSize) || gridSize < 1 || gridSize % 2 === 0) {
    throw new RangeError("Grid size must be a positive odd safe integer");
  }
}

export function createElevationModel(gridSize, maxElevation = MAX_ELEVATION) {
  assertGridSize(gridSize);
  if (!Number.isInteger(maxElevation) || maxElevation < 0 || maxElevation > 255) {
    throw new RangeError("Maximum elevation must be an integer between 0 and 255");
  }

  let size = gridSize;
  let heights = new Uint8Array(size * size);
  let tilesByIndex = new Array(size * size);
  let elevatedTiles = [];
  let tilesInPainterOrder = [];
  let tileRanks = new WeakMap();
  let maxHeight = 0;
  const counts = new Uint32Array(maxElevation + 1);
  counts[0] = size * size;

  function recountHeights() {
    counts.fill(0);
    maxHeight = 0;
    for (const height of heights) {
      counts[height] += 1;
      if (height > maxHeight) maxHeight = height;
    }
  }

  function indexAt(col, row, forSize = size) {
    if (!Number.isSafeInteger(col) || !Number.isSafeInteger(row)) return -1;
    const center = (forSize - 1) / 2;
    if (Math.abs(col) > center || Math.abs(row) > center) return -1;
    return (row + center) * forSize + col + center;
  }

  function setTileAppearance(tile, height) {
    tile.height = height;
    tile.color = height > 0 ? "#404040" : "#383838";
  }

  function removeElevatedTile(tile) {
    let low = 0;
    let high = elevatedTiles.length;
    const rank = tileRanks.get(tile);
    while (low < high) {
      const middle = (low + high) >>> 1;
      if (tileRanks.get(elevatedTiles[middle]) < rank) low = middle + 1;
      else high = middle;
    }
    if (elevatedTiles[low] === tile) elevatedTiles.splice(low, 1);
  }

  function insertElevatedTile(tile) {
    const rank = tileRanks.get(tile);
    let low = 0;
    let high = elevatedTiles.length;
    while (low < high) {
      const middle = (low + high) >>> 1;
      if (tileRanks.get(elevatedTiles[middle]) < rank) low = middle + 1;
      else high = middle;
    }
    elevatedTiles.splice(low, 0, tile);
  }

  function bindTiles(tiles) {
    tilesInPainterOrder = [...tiles];
    tilesByIndex = new Array(size * size);
    elevatedTiles = [];
    tileRanks = new WeakMap();
    for (let rank = 0; rank < tiles.length; rank += 1) {
      const tile = tiles[rank];
      const index = indexAt(tile.col, tile.row);
      if (index < 0) continue;
      const height = heights[index];
      setTileAppearance(tile, height);
      tilesByIndex[index] = tile;
      tileRanks.set(tile, rank);
      if (height > 0) {
        elevatedTiles.push(tile);
      }
    }
  }

  return {
    getHeightAt(col, row) {
      const index = indexAt(col, row);
      return index < 0 ? 0 : heights[index];
    },
    getUniformHeight() {
      for (let height = 0; height < counts.length; height += 1) {
        if (counts[height] === heights.length) return height;
      }
      return null;
    },
    getMajorityHeight() {
      let majority = 0;
      for (let height = 1; height < counts.length; height += 1) {
        if (counts[height] > counts[majority]) majority = height;
      }
      return majority;
    },
    getMinHeight() {
      for (let height = 0; height < counts.length; height += 1) {
        if (counts[height] > 0) return height;
      }
      return 0;
    },
    shiftAllHeights(delta) {
      if (!Number.isInteger(delta) || delta === 0) return false;
      for (const height of heights) {
        if (height + delta < 0 || height + delta > maxElevation) return false;
      }
      for (let index = 0; index < heights.length; index += 1) {
        heights[index] += delta;
        const tile = tilesByIndex[index];
        if (tile) setTileAppearance(tile, heights[index]);
      }
      recountHeights();
      const tileOrder = tilesInPainterOrder.length ? tilesInPainterOrder : tilesByIndex;
      elevatedTiles = tileOrder.filter((tile) => tile && tile.height > 0);
      return true;
    },
    setHeightAt(col, row, height) {
      if (!Number.isInteger(height) || height < 0 || height > maxElevation) return false;
      const index = indexAt(col, row);
      if (index < 0 || heights[index] === height) return false;
      const tile = tilesByIndex[index];
      const previousHeight = heights[index];
      heights[index] = height;
      if (tile) {
        setTileAppearance(tile, height);
        if (previousHeight === 0 && height > 0) insertElevatedTile(tile);
        else if (previousHeight > 0 && height === 0) removeElevatedTile(tile);
      }
      counts[previousHeight] -= 1;
      counts[height] += 1;
      if (height > maxHeight) maxHeight = height;
      else while (maxHeight > 0 && counts[maxHeight] === 0) maxHeight -= 1;
      return true;
    },
    resize(nextSize) {
      assertGridSize(nextSize);
      if (nextSize === size) return false;
      const nextHeights = new Uint8Array(nextSize * nextSize);
      const overlap = Math.min((size - 1) / 2, (nextSize - 1) / 2);
      const oldCenter = (size - 1) / 2;
      const nextCenter = (nextSize - 1) / 2;
      for (let row = -overlap; row <= overlap; row += 1) {
        for (let col = -overlap; col <= overlap; col += 1) {
          nextHeights[(row + nextCenter) * nextSize + col + nextCenter]
            = heights[(row + oldCenter) * size + col + oldCenter];
        }
      }
      size = nextSize;
      heights = nextHeights;
      tilesByIndex = new Array(size * size);
      elevatedTiles = [];
      tilesInPainterOrder = [];
      tileRanks = new WeakMap();
      recountHeights();
      return true;
    },
    replaceHeights(nextSize, nextHeights) {
      assertGridSize(nextSize);
      if (!(nextHeights instanceof Uint8Array) || nextHeights.length !== nextSize * nextSize) {
        throw new TypeError("Elevation data must match the grid size");
      }
      for (const height of nextHeights) {
        if (height > maxElevation) {
          throw new RangeError(`Elevation values must not exceed ${maxElevation}`);
        }
      }
      size = nextSize;
      heights = new Uint8Array(nextHeights);
      tilesByIndex = new Array(size * size);
      elevatedTiles = [];
      tilesInPainterOrder = [];
      tileRanks = new WeakMap();
      recountHeights();
    },
    rotate(direction) {
      if (direction !== "left" && direction !== "right") return false;
      const center = (size - 1) / 2;
      const rotated = new Uint8Array(size * size);
      for (let row = -center; row <= center; row += 1) {
        for (let col = -center; col <= center; col += 1) {
          const nextCol = direction === "left" ? -row : row;
          const nextRow = direction === "left" ? col : -col;
          rotated[(nextRow + center) * size + nextCol + center] = heights[(row + center) * size + col + center];
        }
      }
      heights = rotated;
      tilesByIndex = new Array(size * size);
      elevatedTiles = [];
      tilesInPainterOrder = [];
      tileRanks = new WeakMap();
      recountHeights();
      return true;
    },
    bindTiles,
    getElevatedTiles() {
      return elevatedTiles;
    },
    getMaxHeight() {
      return maxHeight;
    },
  };
}
