import { MIN_GRID, TILE_WIDTH, TILE_HEIGHT, ELEVATION_HEIGHT, HW, HH } from "./config.js";

export function createSelectionRenderer({ activeAreaPath, activeAreaOutlinePath, selectionMask, selectionMaskBounds, selectionMaskShape, activeInfoEl }) {
  let gridSize = 0;
  let originX = 0;
  let originY = 0;
  let heightMap = null;
  let activeTiles = null;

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

    function renderActiveAreaPolygonsInternal(frustum) {
      if (activeTiles.size === 0) {
        activeAreaPath.setAttribute("d", "");
        activeAreaOutlinePath.setAttribute("d", "");
        selectionMaskShape.setAttribute("d", "");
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

      const selectionPath = pathParts.join("");
      activeAreaPath.setAttribute("d", selectionPath);
      activeAreaOutlinePath.setAttribute("d", selectionPath);
      selectionMaskShape.setAttribute("d", selectionPath);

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

  return {
    updateMaskBounds({ x, y, width, height }) {
      const padding = 16;
      const maskX = x - padding;
      const maskY = y - padding;
      const maskWidth = width + padding * 2;
      const maskHeight = height + padding * 2;
      selectionMask.setAttribute("x", maskX);
      selectionMask.setAttribute("y", maskY);
      selectionMask.setAttribute("width", maskWidth);
      selectionMask.setAttribute("height", maskHeight);
      selectionMaskBounds.setAttribute("x", maskX);
      selectionMaskBounds.setAttribute("y", maskY);
      selectionMaskBounds.setAttribute("width", maskWidth);
      selectionMaskBounds.setAttribute("height", maskHeight);
    },
    renderActiveAreaPolygons(frustum, state) {
      ({ gridSize, originX, originY, heightMap, activeTiles } = state);
      renderActiveAreaPolygonsInternal(frustum);
    }
  };
}
