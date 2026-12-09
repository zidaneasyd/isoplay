import { MAX_ELEVATION, MAX_STORED_ELEVATION } from "./config.js";

export function createTerrainPreset(num, gridSize) {
  const heightMap = new Uint8Array(gridSize * gridSize);
  let label;

  if (num === 1) {
    label = "1 ? Datar";
  } else if (num === 2) {
    label = "2 ? Undakan Depan";
    for (let r = 0; r < gridSize; r++) {
      const rowBase = r * gridSize;
      for (let c = 0; c < gridSize; c++) {
        heightMap[rowBase + c] = c === gridSize - 1 || (r < 2 && c >= gridSize - 2) ? 1 : 0;
      }
    }
  } else if (num === 3) {
    label = "3 ? Piramida";
    for (let r = 0; r < gridSize; r++) {
      const rowBase = r * gridSize;
      const dr = Math.min(r, gridSize - 1 - r);
      for (let c = 0; c < gridSize; c++) {
        heightMap[rowBase + c] = Math.min(MAX_ELEVATION, dr, c, gridSize - 1 - c);
      }
    }
  } else if (num === 4) {
    label = "4 ? Terasering";
    const peak = Math.min(MAX_ELEVATION, Math.floor(gridSize / 2));
    for (let r = 0; r < gridSize; r++) {
      const rowBase = r * gridSize;
      for (let c = 0; c < gridSize; c++) {
        heightMap[rowBase + c] = Math.max(0, peak - Math.floor((r + c) / 3));
      }
    }
  } else if (num === 5) {
    label = "5 ? Acak";
    for (let i = 0; i < heightMap.length; i++) {
      heightMap[i] = (Math.random() * 4) | 0;
    }
  } else {
    return null;
  }

  return { label, heightMap };
}

export function measureHeightMap(heightMap, histogram) {
  histogram.fill(0);
  let maxHeight = 0;
  for (const height of heightMap) {
    histogram[height]++;
    if (height > maxHeight) maxHeight = height;
  }
  return maxHeight;
}

export function resizeHeightMap(heightMap, fromSize, toSize) {
  const nextMap = new Uint8Array(toSize * toSize);
  const copyLimit = Math.min(fromSize, toSize);
  for (let row = 0; row < copyLimit; row++) {
    const oldOffset = row * fromSize;
    const newOffset = row * toSize;
    nextMap.set(heightMap.subarray(oldOffset, oldOffset + copyLimit), newOffset);
  }
  return nextMap;
}

export function applyElevationDelta(heightMap, activeTiles, delta, histogram, currentMaxHeight) {
  const indices = new Uint32Array(activeTiles.size);
  const prevValues = new Uint8Array(activeTiles.size);
  const nextValues = new Uint8Array(activeTiles.size);
  let changedCount = 0;
  let maxNewHeight = 0;

  for (const idx of activeTiles) {
    const previous = heightMap[idx];
    const editLimit = previous > MAX_ELEVATION ? MAX_STORED_ELEVATION : MAX_ELEVATION;
    const next = Math.max(0, Math.min(editLimit, previous + delta));
    if (next === previous) continue;

    heightMap[idx] = next;
    histogram[previous]--;
    histogram[next]++;
    indices[changedCount] = idx;
    prevValues[changedCount] = previous;
    nextValues[changedCount] = next;
    changedCount++;
    if (next > maxNewHeight) maxNewHeight = next;
  }

  if (changedCount === 0) return null;
  if (maxNewHeight > currentMaxHeight) {
    currentMaxHeight = maxNewHeight;
  } else {
    while (currentMaxHeight > 0 && histogram[currentMaxHeight] === 0) currentMaxHeight--;
  }

  return {
    indices: indices.slice(0, changedCount),
    prevValues: prevValues.slice(0, changedCount),
    nextValues: nextValues.slice(0, changedCount),
    currentMaxHeight
  };
}
