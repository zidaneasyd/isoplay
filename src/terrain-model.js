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
