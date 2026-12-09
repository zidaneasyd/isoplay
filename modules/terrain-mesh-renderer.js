import { ELEVATION_MASK_WORDS, ELEVATION_HEIGHT, HW, HH } from "./config.js";

export function createTerrainMeshRenderer({ terrainPath, lineCountEl, cullStatEl }) {
  let gridSize = 0;
  let originX = 0;
  let originY = 0;
  let heightMap = null;
  let currentMaxHeight = 0;
  let lastRebuildMs = 0;

    function isSoutheastOccluded(r, offset, c, z, maxDeltaZ) {
      if (c < gridSize && heightMap[r * gridSize + c] > z) {
        return true;
      }

      // Sisi pertama berada di kolom c + k - 1, sehingga dapat
      // mencapai satu kolom lebih jauh daripada sisi kedua.
      const kMax = Math.min(
        gridSize - 1 - r,
        gridSize - c,
        Math.ceil(maxDeltaZ * 0.25 + offset) - 1
      );

      for (let k = 1; k <= kMax; k++) {
        const diagBase = (r + k) * gridSize + (c + k);
        if (heightMap[diagBase - 1] > z + 4 * (k - offset)) return true;

        // Sisi kedua sudah berada di luar grid pada iterasi batas.
        if (
          c + k < gridSize &&
          heightMap[diagBase] > z + 4 * k
        ) {
          return true;
        }
      }
      return false;
    }

    function isSouthwestOccluded(r, c, offset, z, maxDeltaZ) {
      if (r < gridSize && heightMap[r * gridSize + c] > z) {
        return true;
      }

      // Sisi pertama berada di baris r + k - 1, sehingga masih valid
      // satu baris setelah sisi kedua (r + k) mencapai batas grid.
      const kMax = Math.min(
        gridSize - r,
        gridSize - 1 - c,
        Math.ceil(maxDeltaZ * 0.25 + offset) - 1
      );

      for (let k = 1; k <= kMax; k++) {
        const diagBase = (r + k) * gridSize + (c + k);
        if (heightMap[diagBase - gridSize] > z + 4 * (k - offset)) return true;

        // Hindari membaca kandidat sisi kedua ketika sudah melewati baris terakhir.
        if (
          r + k < gridSize &&
          heightMap[diagBase] > z + 4 * k
        ) {
          return true;
        }
      }
      return false;
    }

    // =========================================================================
    // 3. PENYAMBUNGAN GARIS SERENTAK (FAST-PATH DATAR + BITMASK + 1D VERTIKAL)
    // =========================================================================

    function rebuildTerrainMeshInternal(frustum) {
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
      // Bitset 8 x 32-bit: semua level yang benar-benar ada pada scanline.
      // Ini mempertahankan iterasi set-bit yang cepat tanpa mengunci renderer ke 32 level.
      const elevationMasks = new Uint32Array(ELEVATION_MASK_WORDS);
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
        elevationMasks.fill(0);
        let maxMaskWord = 0;
        if (c === gridSize) elevationMasks[0] = 1;
        const hasBackCol = c > 0;
        const hasFrontCol = c < gridSize;

        for (let r = rMin; r <= rMax; r++) {
          const rowBase = r * gridSize;
          if (hasBackCol) {
            const h = heightMap[rowBase + c - 1];
            const wordIndex = h >>> 5;
            elevationMasks[wordIndex] |= 1 << (h & 31);
            if (wordIndex > maxMaskWord) maxMaskWord = wordIndex;
          }
          if (hasFrontCol) {
            const h = heightMap[rowBase + c];
            const wordIndex = h >>> 5;
            elevationMasks[wordIndex] |= 1 << (h & 31);
            if (wordIndex > maxMaskWord) maxMaskWord = wordIndex;
          }
        }

        for (let wordIndex = 0; wordIndex <= maxMaskWord; wordIndex++) {
          for (let mask = elevationMasks[wordIndex]; mask !== 0; mask &= mask - 1) {
            const z = wordIndex * 32 + 31 - Math.clz32(mask & -mask);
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
      }

      // B. Sapuan garis arah Barat Daya
      for (let r = rMin; r <= rEdgeEnd; r++) {
        elevationMasks.fill(0);
        let maxMaskWord = 0;
        if (r === gridSize) elevationMasks[0] = 1;
        const hasBackRow = r > 0;
        const hasFrontRow = r < gridSize;
        const prevRowBase = (r - 1) * gridSize;
        const currRowBase = r * gridSize;

        for (let c = cMin; c <= cMax; c++) {
          if (hasBackRow) {
            const h = heightMap[prevRowBase + c];
            const wordIndex = h >>> 5;
            elevationMasks[wordIndex] |= 1 << (h & 31);
            if (wordIndex > maxMaskWord) maxMaskWord = wordIndex;
          }
          if (hasFrontRow) {
            const h = heightMap[currRowBase + c];
            const wordIndex = h >>> 5;
            elevationMasks[wordIndex] |= 1 << (h & 31);
            if (wordIndex > maxMaskWord) maxMaskWord = wordIndex;
          }
        }

        for (let wordIndex = 0; wordIndex <= maxMaskWord; wordIndex++) {
          for (let mask = elevationMasks[wordIndex]; mask !== 0; mask &= mask - 1) {
            const z = wordIndex * 32 + 31 - Math.clz32(mask & -mask);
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

  return {
    getLastRebuildMs() { return lastRebuildMs; },
    rebuildTerrainMesh(frustum, state) {
      ({ gridSize, originX, originY, heightMap, currentMaxHeight } = state);
      rebuildTerrainMeshInternal(frustum);
      return lastRebuildMs;
    }
  };
}
