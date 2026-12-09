import { encodeHeightMapRLE, decodeHeightMapRLE } from "./heightmap-data.js";
import { MIN_GRID, MAX_GRID, MAX_ELEVATION, MAX_STORED_ELEVATION, ELEVATION_MASK_WORDS, TILE_WIDTH, TILE_HEIGHT, ELEVATION_HEIGHT, HW, HH, MIN_ZOOM, MAX_ZOOM, RESIZE_REPEAT_INTERVAL_MS, MAX_UNDO_ENTRIES, MAX_UNDO_BYTES } from "./config.js";

    let gridSize = MIN_GRID;
    let originX = 0;
    let originY = -gridSize * HH;

    let heightMap = new Uint8Array(gridSize * gridSize);
    let currentMaxHeight = 0;
    let currentPresetLabel = "1 — Datar";

    const heightHistogram = new Uint32Array(MAX_STORED_ELEVATION + 1);

    const undoStack = [];
    const redoStack = [];
    let historyBytesUsed = 0;

    let viewportW = window.innerWidth;
    let viewportH = window.innerHeight;
    let zoom = 1.0;
    let panX = viewportW / 2;
    let panY = viewportH / 2;

    let dirtyCamera = true;
    let dirtyTerrain = true;
    let dirtySelection = true;
    let dirtyHover = true;
    let lastCullSignature = "";
    let cachedFrustum = null;
    let rafHandle = null;

    let pendingResizeDelta = 0;
    let resizeThrottleTimer = null;
    let statusClearTimer = null;

    const activeTiles = new Set();
    let hoveredTile = null;

    let isSelecting = false;
    let hasDraggedSelection = false;
    let shiftOnDown = false;
    let dragStartTile = null;
    let dragCurrentTile = null;
    let lastDragHoverKey = -1;
    let baseSelection = new Set();

    let isPanning = false;
    let panStartScreen = { x: 0, y: 0 };
    let panStartOffset = { x: 0, y: 0 };
    let isSpacePressed = false;
    const heldKeys = new Set();

    let lastFrameTime = performance.now();
    let fpsAccumTime = 0;
    let fpsFrameCount = 0;
    let lastRebuildMs = 0;

    const svg = document.getElementById("isoSvg");
    const viewportGroup = document.getElementById("viewportGroup");
    const terrainPath = document.getElementById("terrainLines");
    const activeAreaPath = document.getElementById("activeAreaPath");
    const dragBoundingPoly = document.getElementById("dragBounding");
    const hoverPoly = document.getElementById("hoverHighlight");
    const jsonFileInput = document.getElementById("jsonFileInput");

    const fpsStatEl = document.getElementById("fpsStat");
    const presetNameEl = document.getElementById("presetName");
    const gridStatEl = document.getElementById("gridStat");
    const cullStatEl = document.getElementById("cullStat");
    const zoomStatEl = document.getElementById("zoomStat");
    const lineCountEl = document.getElementById("lineCount");
    const historyStatEl = document.getElementById("historyStat");
    const hoverInfoEl = document.getElementById("hoverInfo");
    const activeInfoEl = document.getElementById("activeInfo");
    const statusMsgEl = document.getElementById("statusMsg");

    function showStatus(text, isError = false) {
      statusMsgEl.style.color = isError ? "#ff7b72" : "#78beff";
      statusMsgEl.textContent = text;
      if (statusClearTimer !== null) {
        clearTimeout(statusClearTimer);
      }
      statusClearTimer = setTimeout(() => {
        statusMsgEl.textContent = "";
        statusClearTimer = null;
      }, 3200);
    }

    function hasActiveCameraInput() {
      return (
        heldKeys.has("KeyW") ||
        heldKeys.has("KeyA") ||
        heldKeys.has("KeyS") ||
        heldKeys.has("KeyD")
      );
    }

    function hasPendingWork() {
      return (
        dirtyCamera ||
        dirtyTerrain ||
        dirtySelection ||
        dirtyHover ||
        hasActiveCameraInput()
      );
    }

    function scheduleRender() {
      if (rafHandle !== null || document.hidden) return;
      lastFrameTime = performance.now();
      rafHandle = requestAnimationFrame(gameLoop);
    }

    function updateGridMetrics() {
      originX = 0;
      originY = -gridSize * HH;
      gridStatEl.textContent = `${gridSize}×${gridSize} (${(gridSize * gridSize).toLocaleString("id-ID")} tile)`;
    }

    function resetCamera() {
      zoom = 1.0;
      panX = viewportW / 2;
      panY = viewportH / 2;
      dirtyCamera = true;
      dirtyHover = true;
      scheduleRender();
    }

    // =========================================================================
    // 1. FRUSTUM CULLING RUANG DUNIA KE INDEKS GRID
    // =========================================================================

    function computeVisibleFrustum() {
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

    // =========================================================================
    // 2. UJI OKLUSI DIAGONAL TEREDUKSI 1D (TANPA LOOP 2D)
    // =========================================================================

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

    // =========================================================================
    // 5. ZOOM, PAN, SELEKSI & HIT-TESTING BERURUT KEDALAMAN VISUAL
    // =========================================================================

    function screenToWorld(clientX, clientY) {
      return {
        x: (clientX - panX) / zoom,
        y: (clientY - panY) / zoom
      };
    }

    function projectToGridClamped(wx, wy) {
      const u = 0.5 * ((wx - originX) / HW + (wy - originY) / HH);
      const v = 0.5 * ((wy - originY) / HH - (wx - originX) / HW);
      return {
        r: Math.max(0, Math.min(gridSize - 1, Math.floor(u))),
        c: Math.max(0, Math.min(gridSize - 1, Math.floor(v)))
      };
    }

    function pickTile(wx, wy) {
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
        `${cx},${cy} ${cx + HW},${cy + HH} ${cx},${cy + TILE_HEIGHT} ${cx - HW},${cy + HH}`
      );
      hoverPoly.setAttribute("visibility", "visible");
      hoverInfoEl.textContent = `(${r}, ${c}) — Level ${h}`;
    }

    function updateDragBoundingVisual(rMin, rMax, cMin, cMax) {
      const u1 = rMin;
      const v1 = cMin;
      const u2 = rMax + 1;
      const v2 = cMax + 1;

      const pTop = `${originX + (u1 - v1) * HW},${originY + (u1 + v1) * HH}`;
      const pRight = `${originX + (u2 - v1) * HW},${originY + (u2 + v1) * HH}`;
      const pBottom = `${originX + (u2 - v2) * HW},${originY + (u2 + v2) * HH}`;
      const pLeft = `${originX + (u1 - v2) * HW},${originY + (u1 + v2) * HH}`;

      dragBoundingPoly.setAttribute("points", `${pTop} ${pRight} ${pBottom} ${pLeft}`);
      dragBoundingPoly.setAttribute("visibility", "visible");
    }

    function zoomAtPoint(factor, screenX, screenY) {
      const nextZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom * factor));
      if (nextZoom === zoom) return;

      const worldX = (screenX - panX) / zoom;
      const worldY = (screenY - panY) / zoom;

      zoom = nextZoom;
      panX = screenX - worldX * zoom;
      panY = screenY - worldY * zoom;
      dirtyCamera = true;
      scheduleRender();
    }

    svg.addEventListener("wheel", e => {
      e.preventDefault();
      const zoomIntensity = e.ctrlKey ? 0.015 : 0.0015;
      const factor = Math.exp(-e.deltaY * zoomIntensity);
      zoomAtPoint(factor, e.clientX, e.clientY);
    }, { passive: false });

    svg.addEventListener("contextmenu", e => e.preventDefault());

    svg.addEventListener("pointerdown", e => {
      const pt = screenToWorld(e.clientX, e.clientY);
      const hit = pickTile(pt.x, pt.y);

      if (e.button === 1 || e.button === 2 || (e.button === 0 && (isSpacePressed || !hit))) {
        isPanning = true;
        hasDraggedSelection = false;
        panStartScreen = { x: e.clientX, y: e.clientY };
        panStartOffset = { x: panX, y: panY };
        svg.classList.add("panning");
        dirtyHover = true;
        scheduleRender();
        return;
      }

      if (e.button !== 0) return;

      hoveredTile = hit;
      dirtyHover = true;

      isSelecting = true;
      hasDraggedSelection = false;
      shiftOnDown = e.shiftKey;
      dragStartTile = hit;
      dragCurrentTile = hit;
      lastDragHoverKey = hit.r * gridSize + hit.c;
      baseSelection = new Set(activeTiles);
      scheduleRender();
    });

    svg.addEventListener("pointermove", e => {
      if (isPanning) {
        const dx = e.clientX - panStartScreen.x;
        const dy = e.clientY - panStartScreen.y;
        if (Math.hypot(dx, dy) > 3) {
          hasDraggedSelection = true;
        }
        panX = panStartOffset.x + dx;
        panY = panStartOffset.y + dy;
        dirtyCamera = true;
        scheduleRender();
        return;
      }

      const pt = screenToWorld(e.clientX, e.clientY);
      const hit = pickTile(pt.x, pt.y);
      if (
        (!hit && hoveredTile) ||
        (hit && (!hoveredTile || hit.r !== hoveredTile.r || hit.c !== hoveredTile.c))
      ) {
        hoveredTile = hit;
        dirtyHover = true;
        scheduleRender();
      }

      if (!isSelecting || !dragStartTile) return;

      const cur = hit || projectToGridClamped(pt.x, pt.y);
      const curKey = cur.r * gridSize + cur.c;
      if (curKey === lastDragHoverKey) return;
      lastDragHoverKey = curKey;

      if (cur.r !== dragStartTile.r || cur.c !== dragStartTile.c) {
        hasDraggedSelection = true;
      }

      if (hasDraggedSelection) {
        dragCurrentTile = cur;
        const rMin = Math.min(dragStartTile.r, dragCurrentTile.r);
        const rMax = Math.max(dragStartTile.r, dragCurrentTile.r);
        const cMin = Math.min(dragStartTile.c, dragCurrentTile.c);
        const cMax = Math.max(dragStartTile.c, dragCurrentTile.c);

        activeTiles.clear();
        if (shiftOnDown) {
          for (const idx of baseSelection) activeTiles.add(idx);
        }
        for (let r = rMin; r <= rMax; r++) {
          const rowBase = r * gridSize;
          for (let c = cMin; c <= cMax; c++) {
            activeTiles.add(rowBase + c);
          }
        }

        updateDragBoundingVisual(rMin, rMax, cMin, cMax);
        dirtySelection = true;
        scheduleRender();
      }
    });

    window.addEventListener("pointerup", e => {
      if (isPanning) {
        if (e.button === 0 && !hasDraggedSelection && !e.shiftKey && !isSpacePressed) {
          activeTiles.clear();
          dirtySelection = true;
        }
        isPanning = false;
        hasDraggedSelection = false;
        svg.classList.remove("panning");
        dirtyHover = true;
        scheduleRender();
        return;
      }

      if (!isSelecting) return;

      if (!hasDraggedSelection && dragStartTile) {
        const idx = dragStartTile.r * gridSize + dragStartTile.c;
        if (shiftOnDown) {
          if (activeTiles.has(idx)) {
            activeTiles.delete(idx);
          } else {
            activeTiles.add(idx);
          }
        } else {
          activeTiles.clear();
          activeTiles.add(idx);
        }
        dirtySelection = true;
      }

      isSelecting = false;
      hasDraggedSelection = false;
      dragStartTile = null;
      dragCurrentTile = null;
      lastDragHoverKey = -1;
      dragBoundingPoly.setAttribute("visibility", "hidden");
      scheduleRender();
    });

    svg.addEventListener("pointerleave", () => {
      if (hoveredTile !== null) {
        hoveredTile = null;
        dirtyHover = true;
        scheduleRender();
      }
    });

    window.addEventListener("resize", () => {
      viewportW = window.innerWidth;
      viewportH = window.innerHeight;
      dirtyCamera = true;
      scheduleRender();
    });

    // =========================================================================
    // 6. RIWAYAT UNDO/REDO BERBASIS DELTA & SNAPSHOT HEMAT MEMORI
    // =========================================================================

    function updateHistoryHud() {
      historyStatEl.textContent = `Undo ${undoStack.length} / Redo ${redoStack.length}`;
    }

    function clearRedoStack() {
      for (let i = 0; i < redoStack.length; i++) {
        historyBytesUsed -= redoStack[i].byteSize;
      }
      redoStack.length = 0;
    }

    function pushUndoEntry(entry) {
      clearRedoStack();
      undoStack.push(entry);
      historyBytesUsed += entry.byteSize;

      while (
        undoStack.length > 1 &&
        (undoStack.length > MAX_UNDO_ENTRIES || historyBytesUsed > MAX_UNDO_BYTES)
      ) {
        const evicted = undoStack.shift();
        historyBytesUsed -= evicted.byteSize;
      }
      updateHistoryHud();
    }

    function syncMaxHeightFromHistogram() {
      for (let h = MAX_STORED_ELEVATION; h >= 0; h--) {
        if (heightHistogram[h] > 0) {
          currentMaxHeight = h;
          return;
        }
      }
      currentMaxHeight = 0;
    }

    // Pemetaan ulang koordinat (r, c) seleksi aktif saat stride gridSize berubah
    function remapActiveTilesToGrid(fromGridSize, toGridSize) {
      if (activeTiles.size > 0 && fromGridSize !== toGridSize) {
        const nextActive = new Set();
        for (const oldIdx of activeTiles) {
          const r = Math.floor(oldIdx / fromGridSize);
          const c = oldIdx - r * fromGridSize;
          if (r < toGridSize && c < toGridSize) {
            nextActive.add(r * toGridSize + c);
          }
        }
        activeTiles.clear();
        for (const idx of nextActive) activeTiles.add(idx);
      }
      if (hoveredTile && (hoveredTile.r >= toGridSize || hoveredTile.c >= toGridSize)) {
        hoveredTile = null;
      }
    }

    function applyHistoryEntry(entry, isRedo) {
      if (entry.type === "tiles") {
        const { indices, prevValues, nextValues } = entry;
        const targetVals = isRedo ? nextValues : prevValues;

        for (let i = 0; i < indices.length; i++) {
          const idx = indices[i];
          const cur = heightMap[idx];
          const next = targetVals[i];
          if (cur !== next) {
            heightMap[idx] = next;
            heightHistogram[cur]--;
            heightHistogram[next]++;
          }
        }

        syncMaxHeightFromHistogram();
        currentPresetLabel = isRedo ? entry.nextLabel : entry.prevLabel;
        presetNameEl.textContent = currentPresetLabel;
      } else if (entry.type === "snapshot") {
        const prevSize = gridSize;
        const targetSize = isRedo ? entry.nextGridSize : entry.prevGridSize;
        const sourceMap = isRedo ? entry.nextMap : entry.prevMap;

        gridSize = targetSize;
        heightMap = sourceMap.slice();
        remapActiveTilesToGrid(prevSize, targetSize);
        updateGridMetrics();
        recomputeMaxHeight();

        currentPresetLabel = isRedo ? entry.nextLabel : entry.prevLabel;
        presetNameEl.textContent = currentPresetLabel;
      }

      dirtyTerrain = true;
      dirtySelection = true;
      dirtyHover = true;
      scheduleRender();
    }

    function performUndo() {
      if (undoStack.length === 0) return;
      const entry = undoStack.pop();
      redoStack.push(entry);
      applyHistoryEntry(entry, false);
      updateHistoryHud();
      showStatus(`Undo (${undoStack.length} tersisa)`);
    }

    function performRedo() {
      if (redoStack.length === 0) return;
      const entry = redoStack.pop();
      undoStack.push(entry);
      applyHistoryEntry(entry, true);
      updateHistoryHud();
      showStatus(`Redo (${redoStack.length} tersisa)`);
    }

    // =========================================================================
    // 7. EKSPOR & IMPOR JSON TERKOMPRESI RLE (DRAG-AND-DROP / CTRL+O / CTRL+E)
    // =========================================================================

    // RLE helpers live in heightmap-data.js.
    function exportTerrainJSON() {
      const payload = {
        format: "isometric-wireframe-map",
        version: 1,
        gridSize,
        maxElevation: MAX_ELEVATION,
        maxStoredElevation: MAX_STORED_ELEVATION,
        tileMetrics: {
          width: TILE_WIDTH,
          height: TILE_HEIGHT,
          elevationStep: ELEVATION_HEIGHT
        },
        preset: currentPresetLabel,
        encoding: "rle",
        rle: encodeHeightMapRLE(heightMap),
        activeTiles: Array.from(activeTiles)
      };

      const jsonText = JSON.stringify(payload);
      const blob = new Blob([jsonText], { type: "application/json" });
      const url = URL.createObjectURL(blob);

      const link = document.createElement("a");
      link.href = url;
      link.download = `iso-wireframe-${gridSize}x${gridSize}.json`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);

      const kb = (blob.size / 1024).toFixed(1);
      showStatus(`Diekspor: iso-wireframe-${gridSize}x${gridSize}.json (${kb} KB)`);
    }

    function importTerrainJSONText(rawText, fileName = "map.json") {
      let data;
      try {
        data = JSON.parse(rawText);
      } catch {
        showStatus("Gagal impor: format JSON rusak.", true);
        return;
      }

      const nextSize = Number(data?.gridSize);
      if (!Number.isInteger(nextSize) || nextSize < MIN_GRID || nextSize > MAX_GRID) {
        showStatus(`Gagal impor: gridSize harus antara ${MIN_GRID}..${MAX_GRID}.`, true);
        return;
      }

      const expectedLen = nextSize * nextSize;
      let nextMap;

      try {
        if (Array.isArray(data.rle)) {
          nextMap = decodeHeightMapRLE(data.rle, expectedLen);
        } else if (Array.isArray(data.heights) && data.heights.length === expectedLen) {
          nextMap = new Uint8Array(expectedLen);
          for (let i = 0; i < expectedLen; i++) {
            const v = data.heights[i];
            if (!Number.isInteger(v) || v < 0 || v > MAX_STORED_ELEVATION) {
              throw new Error(`Nilai heights harus antara 0..${MAX_STORED_ELEVATION}.`);
            }
            nextMap[i] = v;
          }
        } else {
          throw new Error("Struktur data elevasi tidak ditemukan.");
        }
      } catch (err) {
        showStatus(`Gagal impor: ${err.message}`, true);
        return;
      }

      const prevGridSize = gridSize;
      const prevMap = heightMap.slice();
      const prevLabel = currentPresetLabel;
      const nextLabel = typeof data.preset === "string" && data.preset.trim()
        ? data.preset.trim()
        : `Impor (${fileName})`;

      gridSize = nextSize;
      heightMap = nextMap;

      activeTiles.clear();
      if (Array.isArray(data.activeTiles)) {
        for (let i = 0; i < data.activeTiles.length; i++) {
          const idx = data.activeTiles[i];
          if (Number.isInteger(idx) && idx >= 0 && idx < expectedLen) {
            activeTiles.add(idx);
          }
        }
      }

      hoveredTile = null;
      currentPresetLabel = nextLabel;
      presetNameEl.textContent = currentPresetLabel;

      updateGridMetrics();
      recomputeMaxHeight();

      pushUndoEntry({
        type: "snapshot",
        prevGridSize,
        nextGridSize: gridSize,
        prevMap,
        nextMap: heightMap.slice(),
        prevLabel,
        nextLabel,
        byteSize: prevMap.byteLength + heightMap.byteLength
      });

      dirtyTerrain = true;
      dirtySelection = true;
      dirtyHover = true;
      scheduleRender();
      showStatus(`Berhasil impor: ${fileName} (${gridSize}×${gridSize})`);
    }

    function handleImportedFile(file) {
      if (!file) return;
      file.text()
        .then(text => importTerrainJSONText(text, file.name))
        .catch(() => showStatus("Gagal membaca file JSON.", true));
    }

    jsonFileInput.addEventListener("change", e => {
      const file = e.target.files && e.target.files[0];
      handleImportedFile(file);
      jsonFileInput.value = "";
    });

    window.addEventListener("dragover", e => {
      e.preventDefault();
      svg.classList.add("file-dragover");
    });

    window.addEventListener("dragleave", e => {
      if (e.relatedTarget === null) {
        svg.classList.remove("file-dragover");
      }
    });

    window.addEventListener("drop", e => {
      e.preventDefault();
      svg.classList.remove("file-dragover");
      const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (file) {
        handleImportedFile(file);
      }
    });

    // =========================================================================
    // 8. PRESET, PERLUASAN LUAS (HINGGA 999x999) & ELEVASI
    // =========================================================================

    function recomputeMaxHeight() {
      heightHistogram.fill(0);
      let maxH = 0;
      for (let i = 0; i < heightMap.length; i++) {
        const h = heightMap[i];
        heightHistogram[h]++;
        if (h > maxH) maxH = h;
      }
      currentMaxHeight = maxH;
    }

    function applyPreset(num) {
      const prevMap = heightMap.slice();
      const prevLabel = currentPresetLabel;
      let nextLabel = prevLabel;

      if (num === 1) {
        nextLabel = "1 — Datar";
        heightMap.fill(0);
      } else if (num === 2) {
        nextLabel = "2 — Undakan Depan";
        for (let r = 0; r < gridSize; r++) {
          const rowBase = r * gridSize;
          for (let c = 0; c < gridSize; c++) {
            heightMap[rowBase + c] = c === gridSize - 1 || (r < 2 && c >= gridSize - 2) ? 1 : 0;
          }
        }
      } else if (num === 3) {
        nextLabel = "3 — Piramida";
        for (let r = 0; r < gridSize; r++) {
          const rowBase = r * gridSize;
          const dr = Math.min(r, gridSize - 1 - r);
          for (let c = 0; c < gridSize; c++) {
            heightMap[rowBase + c] = Math.min(MAX_ELEVATION, dr, c, gridSize - 1 - c);
          }
        }
      } else if (num === 4) {
        nextLabel = "4 — Terasering";
        const peak = Math.min(MAX_ELEVATION, Math.floor(gridSize / 2));
        for (let r = 0; r < gridSize; r++) {
          const rowBase = r * gridSize;
          for (let c = 0; c < gridSize; c++) {
            heightMap[rowBase + c] = Math.max(0, peak - Math.floor((r + c) / 3));
          }
        }
      } else if (num === 5) {
        nextLabel = "5 — Acak";
        for (let i = 0; i < heightMap.length; i++) {
          heightMap[i] = (Math.random() * 4) | 0;
        }
      }

      let changed = false;
      for (let i = 0; i < heightMap.length; i++) {
        if (heightMap[i] !== prevMap[i]) {
          changed = true;
          break;
        }
      }
      if (!changed && nextLabel === prevLabel) return;

      currentPresetLabel = nextLabel;
      presetNameEl.textContent = currentPresetLabel;
      recomputeMaxHeight();

      pushUndoEntry({
        type: "snapshot",
        prevGridSize: gridSize,
        nextGridSize: gridSize,
        prevMap,
        nextMap: heightMap.slice(),
        prevLabel,
        nextLabel,
        byteSize: prevMap.byteLength + heightMap.byteLength
      });

      dirtyTerrain = true;
      dirtySelection = true;
      dirtyHover = true;
      scheduleRender();
    }

    function resizeGrid(delta) {
      const nextSize = Math.max(MIN_GRID, Math.min(MAX_GRID, gridSize + delta));
      if (nextSize === gridSize) return;

      const prevGridSize = gridSize;
      const prevMap = heightMap.slice();
      const prevLabel = currentPresetLabel;

      const nextMap = new Uint8Array(nextSize * nextSize);
      const copyLimit = Math.min(gridSize, nextSize);

      for (let r = 0; r < copyLimit; r++) {
        const oldOffset = r * gridSize;
        const newOffset = r * nextSize;
        nextMap.set(heightMap.subarray(oldOffset, oldOffset + copyLimit), newOffset);
      }

      remapActiveTilesToGrid(prevGridSize, nextSize);

      gridSize = nextSize;
      heightMap = nextMap;

      updateGridMetrics();
      recomputeMaxHeight();

      pushUndoEntry({
        type: "snapshot",
        prevGridSize,
        nextGridSize: gridSize,
        prevMap,
        nextMap: heightMap.slice(),
        prevLabel,
        nextLabel: currentPresetLabel,
        byteSize: prevMap.byteLength + heightMap.byteLength
      });

      dirtyTerrain = true;
      dirtySelection = true;
      dirtyHover = true;
      scheduleRender();
    }

    function queueResizeGrid(delta, isRepeat) {
      if (!isRepeat) {
        if (resizeThrottleTimer !== null) {
          clearTimeout(resizeThrottleTimer);
          resizeThrottleTimer = null;
        }
        const totalDelta = pendingResizeDelta + delta;
        pendingResizeDelta = 0;
        resizeGrid(totalDelta);
        return;
      }

      pendingResizeDelta += delta;
      if (resizeThrottleTimer === null) {
        resizeThrottleTimer = setTimeout(() => {
          resizeThrottleTimer = null;
          const totalDelta = pendingResizeDelta;
          pendingResizeDelta = 0;
          if (totalDelta !== 0) {
            resizeGrid(totalDelta);
          }
        }, RESIZE_REPEAT_INTERVAL_MS);
      }
    }

    function adjustActiveElevation(delta) {
      if (activeTiles.size === 0) return;

      const count = activeTiles.size;
      const tmpIndices = new Uint32Array(count);
      const tmpPrev = new Uint8Array(count);
      const tmpNext = new Uint8Array(count);
      let changedCount = 0;
      let maxNewHeight = 0;

      for (const idx of activeTiles) {
        const prev = heightMap[idx];
        const editLimit = prev > MAX_ELEVATION ? MAX_STORED_ELEVATION : MAX_ELEVATION;
        const next = Math.max(0, Math.min(editLimit, prev + delta));
        if (next !== prev) {
          heightMap[idx] = next;
          heightHistogram[prev]--;
          heightHistogram[next]++;

          tmpIndices[changedCount] = idx;
          tmpPrev[changedCount] = prev;
          tmpNext[changedCount] = next;
          changedCount++;

          if (next > maxNewHeight) maxNewHeight = next;
        }
      }

      if (changedCount > 0) {
        const prevLabel = currentPresetLabel;
        currentPresetLabel = "Kustom";
        presetNameEl.textContent = currentPresetLabel;

        if (maxNewHeight > currentMaxHeight) {
          currentMaxHeight = maxNewHeight;
        } else {
          while (currentMaxHeight > 0 && heightHistogram[currentMaxHeight] === 0) {
            currentMaxHeight--;
          }
        }

        const indices = tmpIndices.slice(0, changedCount);
        const prevValues = tmpPrev.slice(0, changedCount);
        const nextValues = tmpNext.slice(0, changedCount);

        pushUndoEntry({
          type: "tiles",
          indices,
          prevValues,
          nextValues,
          prevLabel,
          nextLabel: currentPresetLabel,
          byteSize: indices.byteLength + prevValues.byteLength + nextValues.byteLength
        });

        dirtyTerrain = true;
        dirtySelection = true;
        dirtyHover = true;
        scheduleRender();
      }
    }

    window.addEventListener("keydown", e => {
      if (e.code === "Space" && !e.repeat && !e.ctrlKey && !e.metaKey) {
        isSpacePressed = true;
        svg.classList.add("pan-ready");
        return;
      }

      if (!e.ctrlKey && !e.metaKey && !e.altKey) {
        heldKeys.add(e.code);
        if (
          e.code === "KeyW" ||
          e.code === "KeyA" ||
          e.code === "KeyS" ||
          e.code === "KeyD"
        ) {
          scheduleRender();
        }
        return;
      }

      if (!e.ctrlKey && !e.metaKey) return;

      if (e.key >= "1" && e.key <= "5") {
        e.preventDefault();
        if (!e.repeat) applyPreset(Number(e.key));
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        queueResizeGrid(e.shiftKey ? 50 : 2, e.repeat);
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        queueResizeGrid(e.shiftKey ? -50 : -2, e.repeat);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        adjustActiveElevation(1);
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        adjustActiveElevation(-1);
      } else if (e.code === "KeyZ") {
        e.preventDefault();
        if (e.shiftKey) {
          performRedo();
        } else {
          performUndo();
        }
      } else if (e.code === "KeyY") {
        e.preventDefault();
        performRedo();
      } else if (e.code === "KeyE") {
        e.preventDefault();
        if (!e.repeat) exportTerrainJSON();
      } else if (e.code === "KeyO") {
        e.preventDefault();
        if (!e.repeat) jsonFileInput.click();
      } else if (e.key === "0" || e.code === "Digit0") {
        e.preventDefault();
        if (!e.repeat) resetCamera();
      } else if (e.key === "=" || e.key === "+") {
        e.preventDefault();
        zoomAtPoint(1.25, viewportW / 2, viewportH / 2);
      } else if (e.key === "-") {
        e.preventDefault();
        zoomAtPoint(0.8, viewportW / 2, viewportH / 2);
      }
    });

    window.addEventListener("keyup", e => {
      heldKeys.delete(e.code);
      if (e.code === "Space") {
        isSpacePressed = false;
        svg.classList.remove("pan-ready");
      }
    });

    window.addEventListener("blur", () => {
      heldKeys.clear();
      isSpacePressed = false;
      svg.classList.remove("pan-ready");
      svg.classList.remove("file-dragover");
      if (resizeThrottleTimer !== null) {
        clearTimeout(resizeThrottleTimer);
        resizeThrottleTimer = null;
        if (pendingResizeDelta !== 0) {
          const totalDelta = pendingResizeDelta;
          pendingResizeDelta = 0;
          resizeGrid(totalDelta);
        }
      }
    });

    // =========================================================================
    // 9. TRUE RENDER-ON-DEMAND LOOP (0% CPU SAAT IDLE)
    // =========================================================================

    function update(dt) {
      let moveX = 0;
      let moveY = 0;
      if (heldKeys.has("KeyA")) moveX += 1;
      if (heldKeys.has("KeyD")) moveX -= 1;
      if (heldKeys.has("KeyW")) moveY += 1;
      if (heldKeys.has("KeyS")) moveY -= 1;

      if (moveX !== 0 || moveY !== 0) {
        const speed = 720 * dt;
        panX += moveX * speed;
        panY += moveY * speed;
        dirtyCamera = true;
      }
    }

    function renderFrame() {
      if (dirtyCamera) {
        viewportGroup.setAttribute("transform", `translate(${panX} ${panY}) scale(${zoom})`);
        const pct = Math.round(zoom * 100);
        const wPx = Math.round(TILE_WIDTH * zoom * 10) / 10;
        const hPx = Math.round(TILE_HEIGHT * zoom * 10) / 10;
        zoomStatEl.textContent = `${pct}% (Tile ${wPx}×${hPx}px)`;
      }

      const cameraOrTerrainChanged = dirtyCamera || dirtyTerrain || !cachedFrustum;
      if (cameraOrTerrainChanged) {
        cachedFrustum = computeVisibleFrustum();
      }
      const frustum = cachedFrustum;

      if (cameraOrTerrainChanged) {
        const cullSignature = `${frustum.rMin},${frustum.rMax},${frustum.cMin},${frustum.cMax}`;
        if (dirtyTerrain || cullSignature !== lastCullSignature) {
          rebuildTerrainMesh(frustum);
          lastCullSignature = cullSignature;
          dirtyTerrain = false;
          dirtySelection = true;
        }
      }

      if (dirtySelection) {
        renderActiveAreaPolygons(frustum);
        dirtySelection = false;
      }

      if (dirtyHover) {
        updateHoverVisual();
        dirtyHover = false;
      }

      dirtyCamera = false;
    }

    function gameLoop(now) {
      rafHandle = null;
      const dt = Math.min(0.1, (now - lastFrameTime) / 1000);
      lastFrameTime = now;

      update(dt);
      renderFrame();

      fpsAccumTime += dt;
      fpsFrameCount++;

      if (hasPendingWork() && !document.hidden) {
        if (fpsAccumTime >= 0.25) {
          const fps = Math.round(fpsFrameCount / fpsAccumTime);
          fpsStatEl.textContent = `${fps} FPS (${lastRebuildMs.toFixed(1)} ms)`;
          fpsAccumTime = 0;
          fpsFrameCount = 0;
        }
        rafHandle = requestAnimationFrame(gameLoop);
      } else {
        fpsAccumTime = 0;
        fpsFrameCount = 0;
        fpsStatEl.textContent = `Idle (${lastRebuildMs.toFixed(1)} ms)`;
      }
    }

    document.addEventListener("visibilitychange", () => {
      if (!document.hidden && hasPendingWork()) {
        scheduleRender();
      }
    });

    updateGridMetrics();
    recomputeMaxHeight();
    updateHistoryHud();
    scheduleRender();