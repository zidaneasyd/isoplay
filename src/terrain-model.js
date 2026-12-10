export function rebuildHeightHistogram(heightMap, heightHistogram) {
  heightHistogram.fill(0);
  let maxHeight = 0;
  for (let i = 0; i < heightMap.length; i++) {
    const height = heightMap[i];
    heightHistogram[height]++;
    if (height > maxHeight) maxHeight = height;
  }
  return maxHeight;
}

export function createPresetHeightMap(gridSize, presetNumber, maxElevation) {
  const heightMap = new Uint8Array(gridSize * gridSize);
  let label;

  if (presetNumber === 1) {
    label = "1 — Datar";
  } else if (presetNumber === 2) {
    label = "2 — Undakan Depan";
    for (let r = 0; r < gridSize; r++) {
      const rowBase = r * gridSize;
      for (let c = 0; c < gridSize; c++) {
        heightMap[rowBase + c] = c === gridSize - 1 || (r < 2 && c >= gridSize - 2) ? 1 : 0;
      }
    }
  } else if (presetNumber === 3) {
    label = "3 — Piramida";
    for (let r = 0; r < gridSize; r++) {
      const rowBase = r * gridSize;
      const dr = Math.min(r, gridSize - 1 - r);
      for (let c = 0; c < gridSize; c++) {
        heightMap[rowBase + c] = Math.min(maxElevation, dr, c, gridSize - 1 - c);
      }
    }
  } else if (presetNumber === 4) {
    label = "4 — Terasering";
    const peak = Math.min(maxElevation, Math.floor(gridSize / 2));
    for (let r = 0; r < gridSize; r++) {
      const rowBase = r * gridSize;
      for (let c = 0; c < gridSize; c++) {
        heightMap[rowBase + c] = Math.max(0, peak - Math.floor((r + c) / 3));
      }
    }
  } else if (presetNumber === 5) {
    label = "5 — Acak";
    for (let i = 0; i < heightMap.length; i++) {
      heightMap[i] = (Math.random() * 4) | 0;
    }
  } else {
    return null;
  }

  return { heightMap, label };
}

export function resizeHeightMap(heightMap, gridSize, nextSize) {
  const nextMap = new Uint8Array(nextSize * nextSize);
  const copyLimit = Math.min(gridSize, nextSize);
  for (let r = 0; r < copyLimit; r++) {
    const oldOffset = r * gridSize;
    const newOffset = r * nextSize;
    nextMap.set(heightMap.subarray(oldOffset, oldOffset + copyLimit), newOffset);
  }
  return nextMap;
}

export function remapTileIndices(indices, fromGridSize, toGridSize) {
  const remapped = new Set();
  for (const oldIndex of indices) {
    const r = Math.floor(oldIndex / fromGridSize);
    const c = oldIndex - r * fromGridSize;
    if (r < toGridSize && c < toGridSize) {
      remapped.add(r * toGridSize + c);
    }
  }
  return remapped;
}
