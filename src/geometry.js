export function computeVisibleFrustum({
  viewportW,
  viewportH,
  panX,
  panY,
  zoom,
  originX,
  originY,
  currentMaxHeight,
  gridSize
}, { HW, HH, ELEVATION_HEIGHT }) {
  const worldLeft = -panX / zoom;
  const worldRight = (viewportW - panX) / zoom;
  const worldTop = -panY / zoom;
  const worldBottom = (viewportH - panY) / zoom;

  const dMin = (worldLeft - originX) / HW - 1;
  const dMax = (worldRight - originX) / HW + 1;
  const sMin = (worldTop - originY) / HH - 1;
  const sMax = (worldBottom - originY + currentMaxHeight * ELEVATION_HEIGHT) / HH + 1;

  const rMin = Math.max(0, Math.floor((sMin + dMin) * 0.5));
  const rMax = Math.min(gridSize - 1, Math.ceil((sMax + dMax) * 0.5));
  const cMin = Math.max(0, Math.floor((sMin - dMax) * 0.5));
  const cMax = Math.min(gridSize - 1, Math.ceil((sMax - dMin) * 0.5));

  const hasVisible = rMin <= rMax && cMin <= cMax;
  const visibleCount = hasVisible ? (rMax - rMin + 1) * (cMax - cMin + 1) : 0;
  return { rMin, rMax, cMin, cMax, hasVisible, visibleCount };
}

export function isSoutheastOccluded(r, offset, c, z, maxDeltaZ, gridSize, heightMap) {
  if (c < gridSize && heightMap[r * gridSize + c] > z) return true;

  // Include the east edge: tile (r+k, c+k-1) exists while k <= gridSize-c.
  const kMax = Math.min(
    gridSize - 1 - r,
    gridSize - c,
    Math.ceil(maxDeltaZ * 0.25 + offset) - 1
  );

  for (let k = 1; k <= kMax; k++) {
    const diagBase = (r + k) * gridSize + (c + k);
    if (heightMap[diagBase - 1] > z + 4 * (k - offset)) return true;
    if (c + k < gridSize && heightMap[diagBase] > z + 4 * k) return true;
  }
  return false;
}

export function isSouthwestOccluded(r, c, offset, z, maxDeltaZ, gridSize, heightMap) {
  if (r < gridSize && heightMap[r * gridSize + c] > z) return true;

  // Include the south edge: tile (r+k-1, c+k) exists while k <= gridSize-r.
  const kMax = Math.min(
    gridSize - r,
    gridSize - 1 - c,
    Math.ceil(maxDeltaZ * 0.25 + offset) - 1
  );

  for (let k = 1; k <= kMax; k++) {
    const diagBase = (r + k) * gridSize + (c + k);
    if (heightMap[diagBase - gridSize] > z + 4 * (k - offset)) return true;
    if (r + k < gridSize && heightMap[diagBase] > z + 4 * k) return true;
  }
  return false;
}

export function screenToWorld(clientX, clientY, { panX, panY, zoom }) {
  return {
    x: (clientX - panX) / zoom,
    y: (clientY - panY) / zoom
  };
}

export function projectToGridClamped(wx, wy, { gridSize, originX, originY }, { HW, HH }) {
  const u = 0.5 * ((wx - originX) / HW + (wy - originY) / HH);
  const v = 0.5 * ((wy - originY) / HH - (wx - originX) / HW);
  return {
    r: Math.max(0, Math.min(gridSize - 1, Math.floor(u))),
    c: Math.max(0, Math.min(gridSize - 1, Math.floor(v)))
  };
}

export function pickTile(wx, wy, {
  gridSize,
  currentMaxHeight,
  heightMap,
  originX,
  originY
}, { HW, HH, ELEVATION_HEIGHT }) {
  let picked = null;
  let bestDepth = -1;

  const u0 = 0.5 * ((wx - originX) / HW + (wy - originY) / HH);
  const v0 = 0.5 * ((wy - originY) / HH - (wx - originX) / HW);
  const reach = 0.25 * currentMaxHeight + 1.5;
  const uvDiff = v0 - u0;

  const rMin = Math.max(0, Math.floor(u0 - 1.5));
  const rMax = Math.min(gridSize - 1, Math.ceil(u0 + reach));

  for (let r = rMin; r <= rMax; r++) {
    const diagC = r + uvDiff;
    const cMin = Math.max(0, Math.floor(diagC - 1.5));
    const cMax = Math.min(gridSize - 1, Math.ceil(diagC + 1.5));
    const rowBase = r * gridSize;

    for (let c = cMin; c <= cMax; c++) {
      const depth = r + c;
      if (depth < bestDepth) continue;

      const h = heightMap[rowBase + c];
      const cx = originX + (r - c) * HW;
      const topY = originY + depth * HH - h * ELEVATION_HEIGHT;

      const dx = Math.abs(wx - cx) / HW;
      const dy = Math.abs(wy - (topY + HH)) / HH;
      if (dx + dy <= 1) {
        bestDepth = depth;
        picked = { r, c };
        continue;
      }

      if (h > 0 && wx >= cx - HW && wx <= cx + HW) {
        const wallHeight = h * ELEVATION_HEIGHT;
        const upperEdgeY = topY + HH + (1 - Math.abs(wx - cx) / HW) * HH;
        if (wy >= upperEdgeY && wy <= upperEdgeY + wallHeight) {
          bestDepth = depth;
          picked = { r, c };
        }
      }
    }
  }
  return picked;
}
