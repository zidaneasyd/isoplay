    import {
      MAX_ELEVATION, TILE_WIDTH, TILE_HEIGHT,
      ELEVATION_HEIGHT, HW, HH, MIN_ZOOM, MAX_ZOOM,
      RESIZE_REPEAT_INTERVAL_MS
    } from "./config.js";
    import {
      computeVisibleFrustum as getVisibleFrustum
    } from "./geometry.js";
    import {
      createTerrainPayload,
      parseTerrainJSON,
      downloadTerrainJSON,
      bindMapFileControls
    } from "./map-io.js";
    import { createTerrainController } from "./terrain-controller.js";
    import { createAppState } from "./app-state.js";
    import { createRenderLoop } from "./render-loop.js";
    import { bindKeyboardInput } from "./input-controller.js";
    import { createSvgRenderer } from "./svg-renderer.js";
    import { bindPointerInput } from "./pointer-controller.js";
    import { createStatusReporter, bindToolbar } from "./ui-controller.js";

    const appState = createAppState();

    let renderLoop = null;

    let pointerInput = null;
    let mapFileControls = null;

    const svg = document.getElementById("isoSvg");
    const viewportGroup = document.getElementById("viewportGroup");
    const terrainPath = document.getElementById("terrainLines");
    const activeAreaPath = document.getElementById("activeAreaPath");
    const dragBoundingPoly = document.getElementById("dragBounding");
    const hoverPoly = document.getElementById("hoverHighlight");
    const activeOutlinePath = document.getElementById("activeOutlinePath");
    const jsonFileInput = document.getElementById("jsonFileInput");

    const fpsStatEl = document.getElementById("fpsStat");
    const presetNameEl = document.getElementById("presetName");
    const gridStatEl = document.getElementById("gridStat");
    const cullStatEl = document.getElementById("cullStat");
    const zoomStatEl = document.getElementById("zoomStat");
    const lineCountEl = document.getElementById("lineCount");
    const historyStatEl = document.getElementById("historyStat");
    const activeInfoEl = document.getElementById("activeInfo");
    const statusMsgEl = document.getElementById("statusMsg");

    const svgRenderer = createSvgRenderer({
      terrainPath,
      lineCountEl,
      cullStatEl,
      activeAreaPath,
      activeOutlinePath,
      activeInfoEl,
      hoverPoly,
      hoverInfoEl: document.getElementById("hoverInfo")
    });

    const showStatus = createStatusReporter(statusMsgEl);

    const terrainController = createTerrainController({
      getState: () => appState,
      setState: updates => Object.assign(appState, updates),
      callbacks: {
        updatePresetLabel: label => { presetNameEl.textContent = label; },
        updateGridMetrics,
        updateHistoryHud,
        markModelChanged: () => {
          appState.dirtyTerrain = true;
          appState.dirtySelection = true;
          appState.dirtyHover = true;
          scheduleRender();
        },
        showStatus
      }
    });
    const {
      applyPreset,
      resizeGrid,
      adjustActiveElevation,
      applyImportedMap,
      performUndo,
      performRedo,
      recomputeMaxHeight
    } = terrainController;

    function hasActiveCameraInput() {
      return (
        appState.inputState.heldKeys.has("KeyW") ||
        appState.inputState.heldKeys.has("KeyA") ||
        appState.inputState.heldKeys.has("KeyS") ||
        appState.inputState.heldKeys.has("KeyD")
      );
    }

    function hasPendingWork() {
      return (
        appState.dirtyCamera ||
        appState.dirtyTerrain ||
        appState.dirtySelection ||
        appState.dirtyHover ||
        appState.continuousFpsMonitor ||
        hasActiveCameraInput()
      );
    }

    function scheduleRender() {
      renderLoop?.schedule();
    }

    function updateGridMetrics() {
      appState.originX = 0;
      appState.originY = -appState.gridSize * HH;
      gridStatEl.textContent = `${appState.gridSize}×${appState.gridSize} (${(appState.gridSize * appState.gridSize).toLocaleString("id-ID")} tile)`;
    }

    function resetCamera() {
      appState.zoom = 1.0;
      appState.panX = appState.viewportW / 2;
      appState.panY = appState.viewportH / 2;
      appState.dirtyCamera = true;
      appState.dirtyHover = true;
      scheduleRender();
    }

    // =========================================================================
    // 1. FRUSTUM CULLING RUANG DUNIA KE INDEKS GRID
    // =========================================================================

    function computeVisibleFrustum() {
      return getVisibleFrustum({
        viewportW: appState.viewportW,
        viewportH: appState.viewportH,
        panX: appState.panX,
        panY: appState.panY,
        zoom: appState.zoom,
        originX: appState.originX,
        originY: appState.originY,
        currentMaxHeight: appState.currentMaxHeight,
        gridSize: appState.gridSize
      }, { HW, HH, ELEVATION_HEIGHT });
    }

    // =========================================================================
    // 5. ZOOM, PAN, SELEKSI & HIT-TESTING BERURUT KEDALAMAN VISUAL
    // =========================================================================

    function zoomAtPoint(factor, screenX, screenY) {
      const nextZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, appState.zoom * factor));
      if (nextZoom === appState.zoom) return;

      const worldX = (screenX - appState.panX) / appState.zoom;
      const worldY = (screenY - appState.panY) / appState.zoom;

      appState.zoom = nextZoom;
      appState.panX = screenX - worldX * appState.zoom;
      appState.panY = screenY - worldY * appState.zoom;
      appState.dirtyCamera = true;
      scheduleRender();
    }

    pointerInput = bindPointerInput({
      svg,
      getState: () => ({
        viewportW: appState.viewportW,
        viewportH: appState.viewportH,
        zoom: appState.zoom,
        panX: appState.panX,
        panY: appState.panY,
        gridSize: appState.gridSize,
        originX: appState.originX,
        originY: appState.originY,
        heightMap: appState.heightMap,
        currentMaxHeight: appState.currentMaxHeight,
        activeTiles: appState.activeTiles,
        hoveredTile: appState.hoveredTile,
        isSpacePressed: appState.inputState.isSpacePressed
      }),
      actions: {
        dragBoundingPoly,
        zoomAtPoint,
        setCamera: (nextPanX, nextPanY) => {
          appState.panX = nextPanX;
          appState.panY = nextPanY;
          appState.dirtyCamera = true;
          scheduleRender();
        },
        setHoveredTile: tile => {
          appState.hoveredTile = tile;
          appState.dirtyHover = true;
          scheduleRender();
        },
        markHoverDirty: () => {
          appState.dirtyHover = true;
          scheduleRender();
        },
        markSelectionDirty: (shouldSchedule = true) => {
          appState.dirtySelection = true;
          if (shouldSchedule) scheduleRender();
        },
        scheduleRender
      }
    });
    window.addEventListener("resize", () => {
      appState.viewportW = window.innerWidth;
      appState.viewportH = window.innerHeight;
      appState.dirtyCamera = true;
      scheduleRender();
    });

    // =========================================================================
    // 6. RIWAYAT UNDO/REDO BERBASIS DELTA & SNAPSHOT HEMAT MEMORI
    // =========================================================================

    function updateHistoryHud() {
      historyStatEl.textContent = `Undo ${terrainController.undoCount} / Redo ${terrainController.redoCount}`;
    }

    // 7. EKSPOR & IMPOR JSON TERKOMPRESI RLE (DRAG-AND-DROP / CTRL+O / CTRL+E)
    // =========================================================================

    function exportTerrainJSON() {
      const payload = createTerrainPayload({
        gridSize: appState.gridSize,
        preset: appState.currentPresetLabel,
        heightMap: appState.heightMap,
        activeTiles: appState.activeTiles
      });
      const { fileName, sizeKB } = downloadTerrainJSON(payload, appState.gridSize);
      showStatus(`Diekspor: ${fileName} (${sizeKB} KB)`);
    }

    function importTerrainJSONText(rawText, fileName = "map.json") {
      let imported;
      try {
        imported = parseTerrainJSON(rawText, fileName);
      } catch (err) {
        showStatus(`Gagal impor: ${err.message}`, true);
        return;
      }

      applyImportedMap(imported);
      showStatus(`Berhasil impor: ${fileName} (${appState.gridSize}×${appState.gridSize})`);
    }

    mapFileControls = bindMapFileControls({
      svg,
      jsonFileInput,
      onImportText: importTerrainJSONText,
      onReadError: () => showStatus("Gagal membaca file JSON.", true)
    });

    // =========================================================================
    // 8. PRESET, PERLUASAN LUAS (HINGGA 999x999) & ELEVASI
    // =========================================================================

    function queueResizeGrid(delta, isRepeat) {
      if (!isRepeat) {
        if (appState.resizeThrottleTimer !== null) {
          clearTimeout(appState.resizeThrottleTimer);
          appState.resizeThrottleTimer = null;
        }
        const totalDelta = appState.pendingResizeDelta + delta;
        appState.pendingResizeDelta = 0;
        resizeGrid(totalDelta);
        return;
      }

      appState.pendingResizeDelta += delta;
      if (appState.resizeThrottleTimer === null) {
        appState.resizeThrottleTimer = setTimeout(() => {
          appState.resizeThrottleTimer = null;
          const totalDelta = appState.pendingResizeDelta;
          appState.pendingResizeDelta = 0;
          if (totalDelta !== 0) {
            resizeGrid(totalDelta);
          }
        }, RESIZE_REPEAT_INTERVAL_MS);
      }
    }

    function flushPendingResize() {
      if (appState.resizeThrottleTimer !== null) {
        clearTimeout(appState.resizeThrottleTimer);
        appState.resizeThrottleTimer = null;
        if (appState.pendingResizeDelta !== 0) {
          const totalDelta = appState.pendingResizeDelta;
          appState.pendingResizeDelta = 0;
          resizeGrid(totalDelta);
        }
      }
    }

    function toggleFpsMonitor() {
      appState.continuousFpsMonitor = !appState.continuousFpsMonitor;
      showStatus(appState.continuousFpsMonitor ? "Monitor FPS kontinu: AKTIF" : "Monitor FPS kontinu: mati");
      scheduleRender();
    }

    bindKeyboardInput({
      svg,
      inputState: appState.inputState,
      actions: {
        toggleFpsMonitor,
        applyPreset,
        resizeGrid: queueResizeGrid,
        adjustElevation: adjustActiveElevation,
        undo: performUndo,
        redo: performRedo,
        exportMap: exportTerrainJSON,
        importMap: () => mapFileControls.openFilePicker(),
        resetCamera,
        zoomAtCenter: factor => zoomAtPoint(factor, appState.viewportW / 2, appState.viewportH / 2),
        scheduleRender,
        flushPendingResize
      }
    });

    // =========================================================================
    // 9. TRUE RENDER-ON-DEMAND LOOP (0% CPU SAAT IDLE)
    // =========================================================================

    function update(dt) {
      let moveX = 0;
      let moveY = 0;
      if (appState.inputState.heldKeys.has("KeyA")) moveX += 1;
      if (appState.inputState.heldKeys.has("KeyD")) moveX -= 1;
      if (appState.inputState.heldKeys.has("KeyW")) moveY += 1;
      if (appState.inputState.heldKeys.has("KeyS")) moveY -= 1;

      if (moveX !== 0 || moveY !== 0) {
        const speed = 720 * dt;
        appState.panX += moveX * speed;
        appState.panY += moveY * speed;
        appState.dirtyCamera = true;
      }
    }

    function renderFrame() {
      svgRenderer.setState({
        gridSize: appState.gridSize,
        heightMap: appState.heightMap,
        currentMaxHeight: appState.currentMaxHeight,
        originX: appState.originX,
        originY: appState.originY,
        activeTiles: appState.activeTiles,
        hoveredTile: appState.hoveredTile,
        isPanning: pointerInput?.isPanning
      });

      if (appState.dirtyCamera) {
        viewportGroup.setAttribute("transform", `translate(${appState.panX} ${appState.panY}) scale(${appState.zoom})`);
        const pct = Math.round(appState.zoom * 100);
        const wPx = Math.round(TILE_WIDTH * appState.zoom * 10) / 10;
        const hPx = Math.round(TILE_HEIGHT * appState.zoom * 10) / 10;
        zoomStatEl.textContent = `${pct}% (Tile ${wPx}×${hPx}px)`;
      }

      const cameraOrTerrainChanged = appState.dirtyCamera || appState.dirtyTerrain || !appState.cachedFrustum;
      if (cameraOrTerrainChanged) {
        appState.cachedFrustum = computeVisibleFrustum();
      }
      const frustum = appState.cachedFrustum;

      if (cameraOrTerrainChanged) {
        const cullSignature = `${frustum.rMin},${frustum.rMax},${frustum.cMin},${frustum.cMax}`;
        if (appState.dirtyTerrain || cullSignature !== appState.lastCullSignature) {
          svgRenderer.rebuildTerrainMesh(frustum);
          appState.lastCullSignature = cullSignature;
          appState.dirtyTerrain = false;
          appState.dirtySelection = true;
        }
      }

      if (appState.dirtySelection) {
        svgRenderer.renderActiveAreaPolygons(frustum);
        appState.dirtySelection = false;
      }

      if (appState.dirtyHover) {
        svgRenderer.updateHoverVisual();
        appState.dirtyHover = false;
      }

      appState.dirtyCamera = false;
    }

    renderLoop = createRenderLoop({
      hasPendingWork,
      update,
      renderFrame,
      onFpsUpdate: fps => {
        fpsStatEl.textContent = `${fps} FPS (${svgRenderer.getLastRebuildMs().toFixed(1)} ms)`;
      },
      onIdle: () => {
        fpsStatEl.textContent = `Idle (${svgRenderer.getLastRebuildMs().toFixed(1)} ms)`;
      }
    });

    bindToolbar({
      topbarEl: document.getElementById("topbar"),
      commands: {
        preset: applyPreset,
        undo: performUndo,
        redo: performRedo,
        reset: resetCamera,
        export: exportTerrainJSON,
        import: () => mapFileControls.openFilePicker(),
        "elev+": () => adjustActiveElevation(1),
        "elev-": () => adjustActiveElevation(-1),
        "grid+": () => queueResizeGrid(2, false),
        "grid-": () => queueResizeGrid(-2, false),
        zoomin: () => zoomAtPoint(1.25, appState.viewportW / 2, appState.viewportH / 2),
        zoomout: () => zoomAtPoint(0.8, appState.viewportW / 2, appState.viewportH / 2),
        keys: () => document.getElementById("hudKeys").classList.toggle("hidden"),
        fps: toggleFpsMonitor
      }
    });

    document.addEventListener("visibilitychange", () => {
      if (!document.hidden && hasPendingWork()) {
        scheduleRender();
      }
    });

    updateGridMetrics();
    recomputeMaxHeight();
    updateHistoryHud();
    scheduleRender();
