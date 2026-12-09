import { HistoryManager } from "./history.js";
import { createKeyboardController } from "./keyboard-controller.js";
import { createPointerController } from "./pointer-controller.js";
import { createRenderLoop } from "./render-loop.js";
import { createTerrainMeshRenderer } from "./terrain-mesh-renderer.js";
import { createSelectionRenderer } from "./selection-renderer.js";
import { createTerrainPayload, parseTerrainImport, bindTerrainFileImport } from "./terrain-io.js";
import { computeVisibleFrustum } from "./geometry.js";
import { createTerrainPreset, measureHeightMap, resizeHeightMap, applyElevationDelta } from "./terrain-operations.js";
import { MIN_GRID, MAX_GRID, MAX_STORED_ELEVATION, TILE_WIDTH, TILE_HEIGHT, ELEVATION_HEIGHT, HW, HH, MIN_ZOOM, MAX_ZOOM, RESIZE_REPEAT_INTERVAL_MS, MAX_UNDO_ENTRIES, MAX_UNDO_BYTES } from "./config.js";

    let gridSize = MIN_GRID;
    let originX = 0;
    let originY = -gridSize * HH;

    let heightMap = new Uint8Array(gridSize * gridSize);
    let currentMaxHeight = 0;
    let currentPresetLabel = "1 — Datar";
    let presetCycleIndex = 1;

    const heightHistogram = new Uint32Array(MAX_STORED_ELEVATION + 1);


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
    let lastDotSignature = "";
    let cachedFrustum = null;

    let pendingResizeDelta = 0;
    let resizeThrottleTimer = null;
    let statusClearTimer = null;

    const activeTiles = new Set();
    let hoveredTile = null;


    let isSpacePressed = false;
    const heldKeys = new Set();


    const svg = document.getElementById("isoSvg");
    const outsideDotPath = document.getElementById("outsideDotPattern");
    const viewportGroup = document.getElementById("viewportGroup");
    const terrainPath = document.getElementById("terrainLines");
    const activeAreaPath = document.getElementById("activeAreaPath");
    const activeAreaOutlinePath = document.getElementById("activeAreaOutline");
    const selectionMask = document.getElementById("selectionStrokeMask");
    const selectionMaskBounds = document.getElementById("selectionMaskBounds");
    const selectionMaskShape = document.getElementById("selectionMaskShape");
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

    const terrainMeshRenderer = createTerrainMeshRenderer({ terrainPath, lineCountEl, cullStatEl });
    const selectionRenderer = createSelectionRenderer({ activeAreaPath, activeAreaOutlinePath, selectionMask, selectionMaskBounds, selectionMaskShape, activeInfoEl });
    const history = new HistoryManager({ maxEntries: MAX_UNDO_ENTRIES, maxBytes: MAX_UNDO_BYTES });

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

    let renderLoop;
    function scheduleRender() {
      renderLoop.scheduleRender();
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

    function rebuildOutsideDots() {
      const worldLeft = -panX / zoom;
      const worldRight = (viewportW - panX) / zoom;
      const worldTop = -panY / zoom;
      const worldBottom = (viewportH - panY) / zoom;
      const uMin = Math.floor(0.5 * ((worldLeft - originX) / HW + (worldTop - originY) / HH)) - 2;
      const uMax = Math.ceil(0.5 * ((worldRight - originX) / HW + (worldBottom - originY) / HH)) + 2;
      const vMin = Math.floor(0.5 * ((worldTop - originY) / HH - (worldRight - originX) / HW)) - 2;
      const vMax = Math.ceil(0.5 * ((worldBottom - originY) / HH - (worldLeft - originX) / HW)) + 2;
      const step = zoom < 0.35 ? 2 : 1;
      const radius = Math.max(0.8, 1.15 / Math.sqrt(Math.max(0.5, zoom)));
      const parts = [];

      for (let u = uMin; u <= uMax; u += step) {
        for (let v = vMin; v <= vMax; v += step) {
          if (u >= 0 && u <= gridSize && v >= 0 && v <= gridSize) continue;
          const px = originX + (u - v) * HW;
          const py = originY + (u + v) * HH;
          if (px < worldLeft - 10 || px > worldRight + 10 || py < worldTop - 10 || py > worldBottom + 10) continue;
          const diameter = radius * 2;
          parts.push(`M${(px - radius).toFixed(2)} ${py.toFixed(2)}a${radius.toFixed(2)} ${radius.toFixed(2)} 0 1 0 ${diameter.toFixed(2)} 0a${radius.toFixed(2)} ${radius.toFixed(2)} 0 1 0 ${(-diameter).toFixed(2)} 0`);
        }
      }

      outsideDotPath.setAttribute("d", parts.join(""));
    }


    // =========================================================================
    // Tampilan hover dan kamera
    // =========================================================================

    function updateHoverVisual() {
      if (!hoveredTile || pointerController.isPanning) {
        hoverPoly.setAttribute("visibility", "hidden");
        if (!hoveredTile) hoverInfoEl.textContent = "-";
        return;
      }

      const { r, c } = hoveredTile;
      const h = heightMap[r * gridSize + c];
      const cx = originX + (r - c) * HW;
      const cy = originY + (r + c) * HH - h * ELEVATION_HEIGHT;

      hoverPoly.setAttribute(
        "d",
        `M${cx} ${cy}L${cx + HW} ${cy + HH}L${cx} ${cy + TILE_HEIGHT}L${cx - HW} ${cy + HH}Z`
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

    const pointerController = createPointerController({
      svg,
      target: window,
      activeTiles,
      getCamera() { return { panX, panY, zoom, viewportW, viewportH }; },
      setPan(x, y) { panX = x; panY = y; dirtyCamera = true; },
      getTerrain() { return { gridSize, originX, originY, currentMaxHeight, heightMap }; },
      isSpacePressed() { return isSpacePressed; },
      getHoveredTile() { return hoveredTile; },
      setHoveredTile(tile) { hoveredTile = tile; },
      updateDragBoundingVisual,
      clearDragBounding() { dragBoundingPoly.setAttribute("visibility", "hidden"); },
      markDirty({ camera = false, selection = false, hover = false } = {}) {
        if (camera) dirtyCamera = true;
        if (selection) dirtySelection = true;
        if (hover) dirtyHover = true;
      },
      scheduleRender,
      zoomAtPoint,
      resize(width, height) {
        viewportW = width;
        viewportH = height;
        dirtyCamera = true;
        scheduleRender();
      }
    });

    // =========================================================================
    // Riwayat aplikasi dan penerapan perubahan
    // =========================================================================

    function updateHistoryHud() {
      historyStatEl.textContent = `Undo ${history.undoCount} / Redo ${history.redoCount}`;
    }

    function pushUndoEntry(entry) {
      history.push(entry);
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
      const entry = history.undo();
      if (!entry) return;
      applyHistoryEntry(entry, false);
      updateHistoryHud();
      showStatus(`Undo (${history.undoCount} tersisa)`);
    }

    function performRedo() {
      const entry = history.redo();
      if (!entry) return;
      applyHistoryEntry(entry, true);
      updateHistoryHud();
      showStatus(`Redo (${history.redoCount} tersisa)`);
    }

    // =========================================================================
    // Impor dan ekspor peta
    // =========================================================================

    // RLE helpers live in heightmap-data.js.
    function exportTerrainJSON() {
      const payload = createTerrainPayload({ gridSize, heightMap, currentPresetLabel, activeTiles });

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
      let imported;
      try {
        imported = parseTerrainImport(rawText, fileName);
      } catch (err) {
        showStatus(`Gagal impor: ${err.message}`, true);
        return;
      }

      const { nextSize, nextMap, nextLabel, importedActiveTiles } = imported;

      const prevGridSize = gridSize;
      const prevMap = heightMap.slice();
      const prevLabel = currentPresetLabel;
      gridSize = nextSize;
      heightMap = nextMap;

      activeTiles.clear();
      for (const idx of importedActiveTiles) activeTiles.add(idx);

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

    bindTerrainFileImport({
      fileInput: jsonFileInput,
      target: window,
      svg,
      onFileText: importTerrainJSONText,
      onReadError() { showStatus("Gagal membaca file JSON.", true); }
    });

    // =========================================================================
    // Operasi terrain dan koordinasi state
    // =========================================================================

    function recomputeMaxHeight() {
      currentMaxHeight = measureHeightMap(heightMap, heightHistogram);
    }

    function applyPreset(num) {
      const prevMap = heightMap.slice();
      const prevLabel = currentPresetLabel;
      const preset = createTerrainPreset(num, gridSize);
      if (!preset) return;
      const { label: nextLabel, heightMap: nextMap } = preset;
      heightMap = nextMap;
      presetCycleIndex = num;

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

      const nextMap = resizeHeightMap(heightMap, gridSize, nextSize);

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

      const changes = applyElevationDelta(heightMap, activeTiles, delta, heightHistogram, currentMaxHeight);
      if (!changes) return;
      const { indices, prevValues, nextValues } = changes;
      currentMaxHeight = changes.currentMaxHeight;
      const prevLabel = currentPresetLabel;
      currentPresetLabel = "Kustom";
      presetNameEl.textContent = currentPresetLabel;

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

    function flushQueuedGridResize() {
      if (resizeThrottleTimer !== null) {
        clearTimeout(resizeThrottleTimer);
        resizeThrottleTimer = null;
        if (pendingResizeDelta !== 0) {
          const totalDelta = pendingResizeDelta;
          pendingResizeDelta = 0;
          resizeGrid(totalDelta);
        }
      }
    }

    createKeyboardController({
      target: window,
      svg,
      heldKeys,
      setSpacePressed(value) { isSpacePressed = value; },
      scheduleRender,
      applyPreset,
      queueResizeGrid,
      adjustActiveElevation,
      performUndo,
      performRedo,
      exportTerrainJSON,
      openImportDialog() { jsonFileInput.click(); },
      resetCamera,
      getViewportCenter() { return { x: viewportW / 2, y: viewportH / 2 }; },
      zoomAtPoint,
      flushQueuedGridResize
    });

    // =========================================================================
    // Pembaruan kamera dan koordinasi frame render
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
        selectionRenderer.updateMaskBounds({
          x: -panX / zoom,
          y: -panY / zoom,
          width: viewportW / zoom,
          height: viewportH / zoom
        });
      }

      const cameraOrTerrainChanged = dirtyCamera || dirtyTerrain || !cachedFrustum;
      if (dirtyCamera || dirtyTerrain) {
        const dotSignature = `${gridSize},${Math.round(panX * 10)},${Math.round(panY * 10)},${Math.round(zoom * 1000)},${viewportW},${viewportH}`;
        if (dotSignature !== lastDotSignature) {
          rebuildOutsideDots();
          lastDotSignature = dotSignature;
        }
      }
      if (cameraOrTerrainChanged) {
        cachedFrustum = computeVisibleFrustum({ panX, panY, zoom, viewportW, viewportH, originX, originY, currentMaxHeight, gridSize });
      }
      const frustum = cachedFrustum;

      if (cameraOrTerrainChanged) {
        const cullSignature = `${frustum.rMin},${frustum.rMax},${frustum.cMin},${frustum.cMax}`;
        if (dirtyTerrain || cullSignature !== lastCullSignature) {
          terrainMeshRenderer.rebuildTerrainMesh(frustum, {
            gridSize, originX, originY, heightMap, currentMaxHeight
          });
          lastCullSignature = cullSignature;
          dirtyTerrain = false;
          dirtySelection = true;
        }
      }

      if (dirtySelection) {
        selectionRenderer.renderActiveAreaPolygons(frustum, {
          gridSize, originX, originY, heightMap, activeTiles
        });
        dirtySelection = false;
      }

      if (dirtyHover) {
        updateHoverVisual();
        dirtyHover = false;
      }

      dirtyCamera = false;
    }

    renderLoop = createRenderLoop({
      update,
      renderFrame,
      hasPendingWork,
      getLastRebuildMs: () => terrainMeshRenderer.getLastRebuildMs(),
      fpsStatEl
    });

    updateGridMetrics();
    recomputeMaxHeight();
    updateHistoryHud();
    scheduleRender();
    document.getElementById("menuFileBtn").addEventListener("click", () => jsonFileInput.click());
    document.getElementById("menuEditBtn").addEventListener("click", () => {
      if (activeTiles.size === 0) return;
      activeTiles.clear();
      dirtySelection = true;
      scheduleRender();
      showStatus("Seleksi dibersihkan");
    });
    document.getElementById("menuViewBtn").addEventListener("click", () => {
      resetCamera();
      showStatus("Kamera direset");
    });
    document.getElementById("menuPresetBtn").addEventListener("click", () => {
      applyPreset((presetCycleIndex % 5) + 1);
      showStatus(`Preset ${currentPresetLabel}`);
    });
    document.getElementById("menuHelpBtn").addEventListener("click", () => {
      showStatus("Panduan pintasan tersedia di bagian bawah layar");
    });
    document.getElementById("btnUndo").addEventListener("click", performUndo);
    document.getElementById("btnRedo").addEventListener("click", performRedo);
    document.getElementById("btnResetCam").addEventListener("click", resetCamera);
    document.getElementById("btnImport").addEventListener("click", () => jsonFileInput.click());
    document.getElementById("btnExport").addEventListener("click", exportTerrainJSON);
