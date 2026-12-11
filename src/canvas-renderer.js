import {
  MIN_GRID, HW, HH, ELEVATION_HEIGHT
} from "./config.js";
import {
  isSoutheastOccluded as testSoutheastOccluded,
  isSouthwestOccluded as testSouthwestOccluded
} from "./geometry.js";

export function createCanvasRenderer(elements) {
  const {
    terrainPath, lineCountEl, cullStatEl, activeAreaPath, activeOutlinePath,
    activeInfoEl, hoverPoly, hoverInfoEl
  } = elements;
  let gridSize;
  let heightMap;
  let currentMaxHeight;
  let originX;
  let originY;
  let activeTiles;
  let hoveredTile;
  let isPanning;
  let lastRebuildMs = 0;

  function setState(state) {
    gridSize = state.gridSize;
    heightMap = state.heightMap;
    currentMaxHeight = state.currentMaxHeight;
    originX = state.originX;
    originY = state.originY;
    activeTiles = state.activeTiles;
    hoveredTile = state.hoveredTile;
    isPanning = state.isPanning;
  }
// 2. UJI OKLUSI DIAGONAL TEREDUKSI 1D (TANPA LOOP 2D)
// =========================================================================

function isSoutheastOccluded(r, offset, c, z, maxDeltaZ) {
  return testSoutheastOccluded(r, offset, c, z, maxDeltaZ, gridSize, heightMap);
}

function isSouthwestOccluded(r, c, offset, z, maxDeltaZ) {
  return testSouthwestOccluded(r, c, offset, z, maxDeltaZ, gridSize, heightMap);
}

// =========================================================================
// 3. PENYAMBUNGAN GARIS SERENTAK (FAST-PATH DATAR + BITMASK + 1D VERTIKAL)
// =========================================================================

function rebuildTerrainMesh(frustum) {
  const t0 = performance.now();

  if (!frustum.hasVisible) {
    terrainPath.setAttribute("d", "");
    lineCountEl.textContent = "0";
    cullStatEl.textContent = `0 / ${(gridSize * gridSize).toLocaleString("id-ID")} tile (0%)`;
    lastRebuildMs = performance.now() - t0;
    return;
  }

  const { rMin, rMax, cMin, cMax, visibleCount } = frustum;
  const commands = [];
  const rEdgeEnd = Math.min(gridSize, rMax + 1);
  const cEdgeEnd = Math.min(gridSize, cMax + 1);

  if (currentMaxHeight === 0) {
    const uStart = rMin;
    const uEnd = rMax + 1;
    const vStart = cMin;
    const vEnd = cMax + 1;

    for (let c = cMin; c <= cEdgeEnd; c++) {
      const x1 = originX + (uStart - c) * HW;
      const y1 = originY + (uStart + c) * HH;
      const x2 = originX + (uEnd - c) * HW;
      const y2 = originY + (uEnd + c) * HH;
      commands.push(`M${x1} ${y1}L${x2} ${y2}`);
    }

    for (let r = rMin; r <= rEdgeEnd; r++) {
      const x1 = originX + (r - vStart) * HW;
      const y1 = originY + (r + vStart) * HH;
      const x2 = originX + (r - vEnd) * HW;
      const y2 = originY + (r + vEnd) * HH;
      commands.push(`M${x1} ${y1}L${x2} ${y2}`);
    }

    terrainPath.setAttribute("d", commands.join(""));
    const totalTiles = gridSize * gridSize;
    const pct = ((visibleCount / totalTiles) * 100).toFixed(visibleCount === totalTiles ? 0 : 1);
    cullStatEl.textContent = `${visibleCount.toLocaleString("id-ID")} / ${totalTiles.toLocaleString("id-ID")} tile (${pct}%)`;
    lineCountEl.textContent = commands.length.toLocaleString("id-ID");
    lastRebuildMs = performance.now() - t0;
    return;
  }

  // A. Sapuan garis arah Tenggara
  for (let c = cMin; c <= cEdgeEnd; c++) {
    let zMask = c === gridSize ? 1 : 0;
    const hasBackCol = c > 0;
    const hasFrontCol = c < gridSize;

    for (let r = rMin; r <= rMax; r++) {
      const rowBase = r * gridSize;
      if (hasBackCol) zMask |= 1 << heightMap[rowBase + c - 1];
      if (hasFrontCol) zMask |= 1 << heightMap[rowBase + c];
    }

    for (let mask = zMask; mask !== 0; mask &= mask - 1) {
      const z = 31 - Math.clz32(mask & -mask);
      const zElevPx = z * ELEVATION_HEIGHT;
      const maxDeltaZ = currentMaxHeight - z;
      const isTopGlobal = maxDeltaZ <= 0;
      let startStep = -1;

      for (let r = rMin; r <= rMax; r++) {
        const rowBase = r * gridSize;
        const hBack = hasBackCol ? heightMap[rowBase + c - 1] : 0;
        const hFront = hasFrontCol ? heightMap[rowBase + c] : 0;

        const hasCrease =
          (hasFrontCol && z === hFront) ||
          (hasBackCol && z === hBack) ||
          (c === gridSize && z === 0);

        if (!hasCrease) {
          if (startStep !== -1) {
            const u1 = startStep * 0.25;
            const x1 = originX + (u1 - c) * HW;
            const y1 = originY + (u1 + c) * HH - zElevPx;
            const x2 = originX + (r - c) * HW;
            const y2 = originY + (r + c) * HH - zElevPx;
            commands.push(`M${x1} ${y1}L${x2} ${y2}`);
            startStep = -1;
          }
          continue;
        }

        if (isTopGlobal) {
          if (startStep === -1) startStep = r * 4;
          continue;
        }

        const baseStep = r * 4;
        for (let s = 0; s < 4; s++) {
          const step = baseStep + s;
          const offset = s * 0.25 + 0.125;
          const visible = !isSoutheastOccluded(r, offset, c, z, maxDeltaZ);

          if (visible && startStep === -1) {
            startStep = step;
          } else if (!visible && startStep !== -1) {
            const u1 = startStep * 0.25;
            const u2 = step * 0.25;
            const x1 = originX + (u1 - c) * HW;
            const y1 = originY + (u1 + c) * HH - zElevPx;
            const x2 = originX + (u2 - c) * HW;
            const y2 = originY + (u2 + c) * HH - zElevPx;
            commands.push(`M${x1} ${y1}L${x2} ${y2}`);
            startStep = -1;
          }
        }
      }

      if (startStep !== -1) {
        const u1 = startStep * 0.25;
        const u2 = rMax + 1;
        const x1 = originX + (u1 - c) * HW;
        const y1 = originY + (u1 + c) * HH - zElevPx;
        const x2 = originX + (u2 - c) * HW;
        const y2 = originY + (u2 + c) * HH - zElevPx;
        commands.push(`M${x1} ${y1}L${x2} ${y2}`);
      }
    }
  }

  // B. Sapuan garis arah Barat Daya
  for (let r = rMin; r <= rEdgeEnd; r++) {
    let zMask = r === gridSize ? 1 : 0;
    const hasBackRow = r > 0;
    const hasFrontRow = r < gridSize;
    const prevRowBase = (r - 1) * gridSize;
    const currRowBase = r * gridSize;

    for (let c = cMin; c <= cMax; c++) {
      if (hasBackRow) zMask |= 1 << heightMap[prevRowBase + c];
      if (hasFrontRow) zMask |= 1 << heightMap[currRowBase + c];
    }

    for (let mask = zMask; mask !== 0; mask &= mask - 1) {
      const z = 31 - Math.clz32(mask & -mask);
      const zElevPx = z * ELEVATION_HEIGHT;
      const maxDeltaZ = currentMaxHeight - z;
      const isTopGlobal = maxDeltaZ <= 0;
      let startStep = -1;

      for (let c = cMin; c <= cMax; c++) {
        const hBack = hasBackRow ? heightMap[prevRowBase + c] : 0;
        const hFront = hasFrontRow ? heightMap[currRowBase + c] : 0;

        const hasCrease =
          (hasFrontRow && z === hFront) ||
          (hasBackRow && z === hBack) ||
          (r === gridSize && z === 0);

        if (!hasCrease) {
          if (startStep !== -1) {
            const v1 = startStep * 0.25;
            const x1 = originX + (r - v1) * HW;
            const y1 = originY + (r + v1) * HH - zElevPx;
            const x2 = originX + (r - c) * HW;
            const y2 = originY + (r + c) * HH - zElevPx;
            commands.push(`M${x1} ${y1}L${x2} ${y2}`);
            startStep = -1;
          }
          continue;
        }

        if (isTopGlobal) {
          if (startStep === -1) startStep = c * 4;
          continue;
        }

        const baseStep = c * 4;
        for (let s = 0; s < 4; s++) {
          const step = baseStep + s;
          const offset = s * 0.25 + 0.125;
          const visible = !isSouthwestOccluded(r, c, offset, z, maxDeltaZ);

          if (visible && startStep === -1) {
            startStep = step;
          } else if (!visible && startStep !== -1) {
            const v1 = startStep * 0.25;
            const v2 = step * 0.25;
            const x1 = originX + (r - v1) * HW;
            const y1 = originY + (r + v1) * HH - zElevPx;
            const x2 = originX + (r - v2) * HW;
            const y2 = originY + (r + v2) * HH - zElevPx;
            commands.push(`M${x1} ${y1}L${x2} ${y2}`);
            startStep = -1;
          }
        }
      }

      if (startStep !== -1) {
        const v1 = startStep * 0.25;
        const v2 = cMax + 1;
        const x1 = originX + (r - v1) * HW;
        const y1 = originY + (r + v1) * HH - zElevPx;
        const x2 = originX + (r - v2) * HW;
        const y2 = originY + (r + v2) * HH - zElevPx;
        commands.push(`M${x1} ${y1}L${x2} ${y2}`);
      }
    }
  }

  // C. Sapuan garis Vertikal
  for (let r = rMin; r <= rEdgeEnd; r++) {
    const prevRowBase = (r - 1) * gridSize;
    const currRowBase = r * gridSize;

    for (let c = cMin; c <= cEdgeEnd; c++) {
      const h00 = r > 0 && c > 0 ? heightMap[prevRowBase + c - 1] : 0;
      const h10 = r < gridSize && c > 0 ? heightMap[currRowBase + c - 1] : 0;
      const h01 = r > 0 && c < gridSize ? heightMap[prevRowBase + c] : 0;
      const h11 = r < gridSize && c < gridSize ? heightMap[currRowBase + c] : 0;

      const minZ = Math.min(h00, h10, h01, h11);
      const maxZ = Math.max(h00, h10, h01, h11);

      let zStart = minZ > h11 ? minZ : h11;
      if (zStart >= maxZ) continue;

      const kMax = Math.min(
        gridSize - 1 - r,
        gridSize - 1 - c,
        Math.ceil((currentMaxHeight - zStart) * 0.25) - 1
      );

      for (let k = 1; k <= kMax; k++) {
        const occludedUntil = heightMap[(r + k) * gridSize + (c + k)] - 4 * k;
        if (occludedUntil > zStart) {
          zStart = occludedUntil;
          if (zStart >= maxZ) break;
        }
      }

      if (zStart < maxZ) {
        const x = originX + (r - c) * HW;
        const baseY = originY + (r + c) * HH;
        const y1 = baseY - zStart * ELEVATION_HEIGHT;
        const y2 = baseY - maxZ * ELEVATION_HEIGHT;
        commands.push(`M${x} ${y1}V${y2}`);
      }
    }
  }

  terrainPath.setAttribute("d", commands.join(""));

  const totalTiles = gridSize * gridSize;
  const pct = ((visibleCount / totalTiles) * 100).toFixed(visibleCount === totalTiles ? 0 : 1);
  cullStatEl.textContent = `${visibleCount.toLocaleString("id-ID")} / ${totalTiles.toLocaleString("id-ID")} tile (${pct}%)`;
  lineCountEl.textContent = commands.length.toLocaleString("id-ID");
  lastRebuildMs = performance.now() - t0;
}

// =========================================================================
// 4. SELEKSI AKTIF TERPADU (1 NODE <PATH> + STAMP BUFFER TANPA DOM CHURN)
// =========================================================================

let visitedStampBuffer = new Uint32Array(MIN_GRID * MIN_GRID);
let compStampBuffer = new Uint32Array(MIN_GRID * MIN_GRID);
let currentVisitStamp = 1;
let currentCompStamp = 1;
const bfsQueue = [];

function ensureSelectionBufferCapacity() {
  const needed = gridSize * gridSize;
  if (visitedStampBuffer.length < needed) {
    visitedStampBuffer = new Uint32Array(needed);
    compStampBuffer = new Uint32Array(needed);
    currentVisitStamp = 1;
    currentCompStamp = 1;
  }
}

function simplifyOrthogonalLoop(loop) {
  if (loop.length <= 3) return loop;
  const simplified = [];
  const n = loop.length;

  for (let i = 0; i < n; i++) {
    const prev = loop[(i - 1 + n) % n];
    const curr = loop[i];
    const next = loop[(i + 1) % n];

    const collinearR = prev[0] === curr[0] && curr[0] === next[0];
    const collinearC = prev[1] === curr[1] && curr[1] === next[1];
    if (!collinearR && !collinearC) {
      simplified.push(curr);
    }
  }
  return simplified;
}

function extractClosedContours(compIndices, compStamp) {
  const edges = [];
  for (let i = 0; i < compIndices.length; i++) {
    const idx = compIndices[i];
    const r = Math.floor(idx / gridSize);
    const c = idx - r * gridSize;

    if (c === 0 || compStampBuffer[idx - 1] !== compStamp) {
      edges.push([r, c, r + 1, c]);
    }
    if (r === gridSize - 1 || compStampBuffer[idx + gridSize] !== compStamp) {
      edges.push([r + 1, c, r + 1, c + 1]);
    }
    if (c === gridSize - 1 || compStampBuffer[idx + 1] !== compStamp) {
      edges.push([r + 1, c + 1, r, c + 1]);
    }
    if (r === 0 || compStampBuffer[idx - gridSize] !== compStamp) {
      edges.push([r, c + 1, r, c]);
    }
  }

  const outgoing = new Map();
  const stride = gridSize + 1;
  for (let i = 0; i < edges.length; i++) {
    const e = edges[i];
    const startVertex = e[0] * stride + e[1];
    if (!outgoing.has(startVertex)) outgoing.set(startVertex, []);
    outgoing.get(startVertex).push(i);
  }

  const used = new Uint8Array(edges.length);
  const loops = [];

  for (let i = 0; i < edges.length; i++) {
    if (used[i]) continue;

    const rawLoop = [];
    let currIdx = i;

    while (!used[currIdx]) {
      used[currIdx] = 1;
      const [u1, v1, u2, v2] = edges[currIdx];
      rawLoop.push([u1, v1]);

      const endVertex = u2 * stride + v2;
      const nextCandidates = (outgoing.get(endVertex) || []).filter(idx => !used[idx]);
      if (nextCandidates.length === 0) break;

      if (nextCandidates.length === 1) {
        currIdx = nextCandidates[0];
      } else {
        const dr = u2 - u1;
        const dc = v2 - v1;
        const priorityDirs = [
          [dc, -dr],
          [dr, dc],
          [-dc, dr]
        ];
        let chosen = nextCandidates[0];
        for (const [pdr, pdc] of priorityDirs) {
          const match = nextCandidates.find(idx => {
            const ne = edges[idx];
            return ne[2] - ne[0] === pdr && ne[3] - ne[1] === pdc;
          });
          if (match !== undefined) {
            chosen = match;
            break;
          }
        }
        currIdx = chosen;
      }
    }

    const cleanLoop = simplifyOrthogonalLoop(rawLoop);
    if (cleanLoop.length >= 3) {
      loops.push(cleanLoop);
    }
  }

  return loops;
}

function renderActiveAreaPolygons(frustum) {
  if (activeTiles.size === 0) {
    activeOutlinePath.setAttribute("d", "");
    activeAreaPath.setAttribute("d", "");
    activeInfoEl.textContent = "0 dipilih";
    return;
  }

  ensureSelectionBufferCapacity();
  currentVisitStamp++;
  if (currentVisitStamp === 0xffffffff) {
    visitedStampBuffer.fill(0);
    currentVisitStamp = 1;
  }
  const visitStamp = currentVisitStamp;

  const pathParts = [];
  const elevations = new Set();

  for (const startIdx of activeTiles) {
    if (visitedStampBuffer[startIdx] === visitStamp) continue;

    currentCompStamp++;
    if (currentCompStamp === 0xffffffff) {
      compStampBuffer.fill(0);
      currentCompStamp = 1;
    }
    const compStamp = currentCompStamp;

    const h = heightMap[startIdx];
    elevations.add(h);

    bfsQueue.length = 0;
    bfsQueue.push(startIdx);
    visitedStampBuffer[startIdx] = visitStamp;
    compStampBuffer[startIdx] = compStamp;

    let minR = gridSize, maxR = -1, minC = gridSize, maxC = -1;

    for (let q = 0; q < bfsQueue.length; q++) {
      const idx = bfsQueue[q];
      const r = Math.floor(idx / gridSize);
      const c = idx - r * gridSize;

      if (r < minR) minR = r;
      if (r > maxR) maxR = r;
      if (c < minC) minC = c;
      if (c > maxC) maxC = c;

      if (r > 0) {
        const nIdx = idx - gridSize;
        if (visitedStampBuffer[nIdx] !== visitStamp && activeTiles.has(nIdx) && heightMap[nIdx] === h) {
          visitedStampBuffer[nIdx] = visitStamp;
          compStampBuffer[nIdx] = compStamp;
          bfsQueue.push(nIdx);
        }
      }
      if (r < gridSize - 1) {
        const nIdx = idx + gridSize;
        if (visitedStampBuffer[nIdx] !== visitStamp && activeTiles.has(nIdx) && heightMap[nIdx] === h) {
          visitedStampBuffer[nIdx] = visitStamp;
          compStampBuffer[nIdx] = compStamp;
          bfsQueue.push(nIdx);
        }
      }
      if (c > 0) {
        const nIdx = idx - 1;
        if (visitedStampBuffer[nIdx] !== visitStamp && activeTiles.has(nIdx) && heightMap[nIdx] === h) {
          visitedStampBuffer[nIdx] = visitStamp;
          compStampBuffer[nIdx] = compStamp;
          bfsQueue.push(nIdx);
        }
      }
      if (c < gridSize - 1) {
        const nIdx = idx + 1;
        if (visitedStampBuffer[nIdx] !== visitStamp && activeTiles.has(nIdx) && heightMap[nIdx] === h) {
          visitedStampBuffer[nIdx] = visitStamp;
          compStampBuffer[nIdx] = compStamp;
          bfsQueue.push(nIdx);
        }
      }
    }

    if (
      !frustum.hasVisible ||
      maxR < frustum.rMin ||
      minR > frustum.rMax ||
      maxC < frustum.cMin ||
      minC > frustum.cMax
    ) {
      continue;
    }

    const yOff = h * ELEVATION_HEIGHT;
    const rectArea = (maxR - minR + 1) * (maxC - minC + 1);

    if (bfsQueue.length === rectArea) {
      const u1 = minR, v1 = minC;
      const u2 = maxR + 1, v2 = maxC + 1;

      const x1 = originX + (u1 - v1) * HW, y1 = originY + (u1 + v1) * HH - yOff;
      const x2 = originX + (u2 - v1) * HW, y2 = originY + (u2 + v1) * HH - yOff;
      const x3 = originX + (u2 - v2) * HW, y3 = originY + (u2 + v2) * HH - yOff;
      const x4 = originX + (u1 - v2) * HW, y4 = originY + (u1 + v2) * HH - yOff;

      pathParts.push(`M${x1} ${y1}L${x2} ${y2}L${x3} ${y3}L${x4} ${y4}Z`);
    } else {
      const loops = extractClosedContours(bfsQueue, compStamp);
      for (let i = 0; i < loops.length; i++) {
        const loop = loops[i];
        const coords = new Array(loop.length);
        for (let k = 0; k < loop.length; k++) {
          const u = loop[k][0];
          const v = loop[k][1];
          coords[k] = `${originX + (u - v) * HW} ${originY + (u + v) * HH - yOff}`;
        }
        pathParts.push(`M${coords.join("L")}Z`);
      }
    }
  }

  activeAreaPath.setAttribute("d", pathParts.join(""));

  // Garis tepi: hanya sisi tile terpilih yang tetangganya TIDAK terpilih
  // (beda level tetap dianggap satu seleksi). Di sudut tempat ujung tepi
  // dari level berbeda bertemu, ditambah garis tegak penyambung.
  const outline = [];
  const cornerZ = new Map(); // indeks sudut -> [zMin, zMax]
  const stride = gridSize + 1;
  const addSeg = (u1, v1, u2, v2, z) => {
    const yOff = z * ELEVATION_HEIGHT;
    outline.push(`M${originX + (u1 - v1) * HW} ${originY + (u1 + v1) * HH - yOff}L${originX + (u2 - v2) * HW} ${originY + (u2 + v2) * HH - yOff}`);
    for (const key of [u1 * stride + v1, u2 * stride + v2]) {
      const e = cornerZ.get(key);
      if (!e) cornerZ.set(key, [z, z]);
      else { if (z < e[0]) e[0] = z; if (z > e[1]) e[1] = z; }
    }
  };
  if (frustum.hasVisible) {
    for (const idx of activeTiles) {
      const r = Math.floor(idx / gridSize);
      const c = idx - r * gridSize;
      if (r < frustum.rMin || r > frustum.rMax || c < frustum.cMin || c > frustum.cMax) continue;
      const z = heightMap[idx];
      if (c === 0 || !activeTiles.has(idx - 1)) addSeg(r, c, r + 1, c, z);
      if (r === gridSize - 1 || !activeTiles.has(idx + gridSize)) addSeg(r + 1, c, r + 1, c + 1, z);
      if (c === gridSize - 1 || !activeTiles.has(idx + 1)) addSeg(r, c + 1, r + 1, c + 1, z);
      if (r === 0 || !activeTiles.has(idx - gridSize)) addSeg(r, c, r, c + 1, z);
    }
    for (const [key, [zMin, zMax]] of cornerZ) {
      if (zMin === zMax) continue;
      const u = Math.floor(key / stride);
      const v = key - u * stride;
      const x = originX + (u - v) * HW;
      const baseY = originY + (u + v) * HH;
      outline.push(`M${x} ${baseY - zMin * ELEVATION_HEIGHT}V${baseY - zMax * ELEVATION_HEIGHT}`);
    }
  }
  activeOutlinePath.setAttribute("d", outline.join(""));

  if (activeTiles.size === 1) {
    const [onlyIdx] = activeTiles;
    const r = Math.floor(onlyIdx / gridSize);
    const c = onlyIdx - r * gridSize;
    const h = heightMap[onlyIdx];
    activeInfoEl.textContent = `(${r}, ${c}) — Level ${h} (${h * ELEVATION_HEIGHT}px)`;
  } else if (elevations.size === 1) {
    const [h] = elevations;
    activeInfoEl.textContent = `${activeTiles.size.toLocaleString("id-ID")} tile — Level ${h} (${h * ELEVATION_HEIGHT}px)`;
  } else {
    activeInfoEl.textContent = `${activeTiles.size.toLocaleString("id-ID")} tile (multi-level)`;
  }
}

function updateHoverVisual() {
  if (!hoveredTile || isPanning) {
    hoverPoly.setAttribute("visibility", "hidden");
    if (!hoveredTile) hoverInfoEl.textContent = "-";
    return;
  }

  const { r, c } = hoveredTile;
  const h = heightMap[r * gridSize + c];
  const cx = originX + (r - c) * HW;
  const cy = originY + (r + c) * HH - h * ELEVATION_HEIGHT;

  hoverPoly.setAttribute(
    "points",
    `${cx},${cy} ${cx + HW},${cy + HH} ${cx},${cy + 2 * HH} ${cx - HW},${cy + HH}`
  );
  hoverPoly.setAttribute("visibility", "visible");
  hoverInfoEl.textContent = `(${r}, ${c}) — Level ${h}`;
}

// =========================================================================

  return {
    setState,
    rebuildTerrainMesh,
    renderActiveAreaPolygons,
    updateHoverVisual,
    getLastRebuildMs: () => lastRebuildMs
  };
}
