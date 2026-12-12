    import {
      MAX_ELEVATION, TILE_WIDTH, TILE_HEIGHT,
      ELEVATION_HEIGHT, HW, HH, MIN_ZOOM, MAX_ZOOM,
      RESIZE_REPEAT_INTERVAL_MS
    } from "./config.js";
    import {
      computeVisibleFrustum as getVisibleFrustum,
      screenToWorld
    } from "./geometry.js";
    import {
      createTerrainPayload,
      parseTerrainJSON,
      downloadTerrainJSON,
      bindMapFileControls
    } from "./map-io.js";
    import { createTerrainController } from "./terrain-controller.js";
    import { createSpriteController } from "./sprite-controller.js";
    import { createAppState } from "./app-state.js";
    import { createRenderLoop } from "./render-loop.js";
    import { bindKeyboardInput } from "./input-controller.js";
    import { createCanvasRenderer } from "./canvas-renderer.js";
    import { bindPointerInput } from "./pointer-controller.js";
    import { createStatusReporter, bindToolbar } from "./ui-controller.js";

    const appState = createAppState();

    let renderLoop = null;

    let pointerInput = null;
    let mapFileControls = null;

    const canvas = document.getElementById("isoCanvas");
    const ctx = canvas.getContext("2d");
    const mapPreview = document.getElementById("mapPreview");
    const mapPreviewCtx = mapPreview.getContext("2d");
    let showMapPreview = false;
    const terrainLayer = document.createElement("canvas");
    const terrainCtx = terrainLayer.getContext("2d");
    let terrainLayerDirty = true;
    const makeShape = () => ({
      attrs: {}, cachedPath: null, cachedD: null,
      setAttribute(k, v) {
        this.attrs[k] = String(v);
        if (k === "d") { this.cachedPath = null; this.cachedD = null; }
      },
      getAttribute(k) { return this.attrs[k] || ""; }
    });
    const terrainPath = makeShape();
    const activeAreaPath = makeShape();
    const dragBoundingPoly = makeShape();
    const hoverPoly = makeShape();
    const activeOutlinePath = makeShape();
    let showWireframe = true;
    const jsonFileInput = document.getElementById("jsonFileInput");
    const modeSwitch = document.getElementById("modeSwitch");
    const objectContextMenu = document.getElementById("objectContextMenu");
    const addObjectMenuItem = document.getElementById("addObjectMenuItem");
    const spriteFileInput = document.getElementById("spriteFileInput");
    const fpsStatEl = document.getElementById("fpsStat");
    const gridStatEl = document.getElementById("gridStat");
    const cullStatEl = document.getElementById("cullStat");
    const zoomStatEl = document.getElementById("zoomStat");
    const lineCountEl = document.getElementById("lineCount");
    const historyStatEl = document.getElementById("historyStat");
    const activeInfoEl = document.getElementById("activeInfo");
    const objectCountEl = document.getElementById("objectCount");
    const spriteInfoEl = document.getElementById("spriteInfo");
    const statusMsgEl = document.getElementById("statusMsg");
    const hudKeysEl = document.getElementById("hudKeys");
    const PLANE_KEYS_HINT = hudKeysEl.innerHTML;
    const SPRITE_KEYS_HINT = "Drag Sprite untuk Geser Snap Iso (Shift+Drag: Bebas 1px) · Shift+Panah Geser 1px · Del Hapus Sprite · Esc Batal Pilih<br />Scroll Zoom · Drag Kosong, Klik Kanan/Tengah, Spasi+Drag, atau WASD/Panah untuk Pan · Ctrl+Z/Y Undo/Redo · Ctrl+0 Reset";
    const OBJECT_KEYS_HINT = "Mode Object · Scroll Zoom · Drag Kosong, Klik Kanan/Tengah, Spasi+Drag, atau WASD/Panah untuk Pan · Ctrl+0 Reset";

    let spriteMode = false;
    let objectMode = false;
    const objectLines = [];
    let contextObjectTile = null;
    let lastPointerClientPos = null;
    const spriteController = createSpriteController({
      onHistoryChange: () => {
        updateHistoryHud();
        updateModeActions();
      }
    });

    function hideObjectContextMenu() {
      objectContextMenu.hidden = true;
    }

    function updateObjectCount() {
      objectCountEl.textContent = `${objectLines.length} garis`;
    }

    function showObjectContextMenu(clientX, clientY, tile) {
      contextObjectTile = tile;
      addObjectMenuItem.disabled = !tile;
      objectContextMenu.hidden = false;
      const rect = objectContextMenu.getBoundingClientRect();
      objectContextMenu.style.left = `${Math.max(8, Math.min(clientX, window.innerWidth - rect.width - 8))}px`;
      objectContextMenu.style.top = `${Math.max(8, Math.min(clientY, window.innerHeight - rect.height - 8))}px`;
    }

    document.addEventListener("pointerdown", event => {
      if (!objectContextMenu.contains(event.target)) hideObjectContextMenu();
    });

    addObjectMenuItem.addEventListener("click", () => {
      if (!objectMode || !contextObjectTile) return;
      objectLines.push({
        r: contextObjectTile.r,
        c: contextObjectTile.c,
        heightLevels: 8,
        color: "#168cff",
        widthPx: 1
      });
      updateObjectCount();
      hideObjectContextMenu();
      scheduleRender();
    });

    // Sprite disimpan relatif terhadap origin grid agar tetap menempel di tile saat grid di-resize.
    function spritePointAt(clientX, clientY) {
      const world = screenToWorld(clientX, clientY, appState);
      return { x: world.x - appState.originX, y: world.y - appState.originY };
    }

    function updateSpriteCursor(spritePoint = null) {
      if (!spriteMode) {
        canvas.style.cursor = "";
        return;
      }
      if (pointerInput?.isPanning || appState.inputState.isSpacePressed) {
        canvas.style.cursor = "";
        return;
      }
      if (spriteController.isDragging()) {
        canvas.style.cursor = "grabbing";
        return;
      }
      const pt = spritePoint ?? (
        lastPointerClientPos
          ? spritePointAt(lastPointerClientPos.x, lastPointerClientPos.y)
          : null
      );
      canvas.style.cursor = pt && spriteController.isPointInside(pt.x, pt.y) ? "grab" : "default";
    }

    function updateSpriteHud() {
      const sprite = spriteController.getSprite();
      spriteInfoEl.textContent = sprite
        ? `${Math.round(sprite.width)}×${Math.round(sprite.height)}px (${Math.round(sprite.x)}, ${Math.round(sprite.y)})`
        : "-";
      updateModeActions();
    }

    function updateModeActions() {
      const hasSprite = Boolean(spriteController.getSprite());
      const undoCount = spriteMode ? spriteController.undoCount : terrainController.undoCount;
      const redoCount = spriteMode ? spriteController.redoCount : terrainController.redoCount;
      document.querySelectorAll('[data-action="elev+"], [data-action="elev-"]').forEach(button => {
        button.disabled = spriteMode || objectMode;
      });
      document.querySelectorAll('[data-action="grid+"], [data-action="grid-"]').forEach(button => {
        button.disabled = spriteMode;
      });
      document.querySelectorAll('[data-action="delete-sprite"]').forEach(button => {
        button.disabled = !(spriteMode && hasSprite);
      });
      document.querySelectorAll('[data-action="undo"]').forEach(button => {
        button.disabled = undoCount === 0;
      });
      document.querySelectorAll('[data-action="redo"]').forEach(button => {
        button.disabled = redoCount === 0;
      });
    }

    function setEditorMode(mode) {
      hideObjectContextMenu();
      const nextSpriteMode = mode === "sprite";
      const nextObjectMode = mode === "object";
      if (nextSpriteMode && !spriteMode) {
        flushPendingResize();
      }
      spriteMode = nextSpriteMode;
      objectMode = nextObjectMode;
      spriteController.setMode(spriteMode);
      modeSwitch.querySelectorAll("[data-mode]").forEach(button => {
        const active = button.dataset.mode === mode;
        button.classList.toggle("active", active);
        button.setAttribute("aria-pressed", String(active));
      });
      hudKeysEl.innerHTML = spriteMode ? SPRITE_KEYS_HINT : objectMode ? OBJECT_KEYS_HINT : PLANE_KEYS_HINT;
      if ((spriteMode || objectMode) && appState.activeTiles.size > 0) {
        appState.activeTiles.clear();
        appState.dirtySelection = true;
      }
      appState.hoveredTile = null;
      appState.dirtyHover = true;
      updateHistoryHud();
      updateSpriteHud();
      updateSpriteCursor();
      scheduleRender();
    }

    modeSwitch.addEventListener("mousedown", event => event.preventDefault());
    modeSwitch.addEventListener("click", event => {
      const option = event.target.closest("[data-mode]");
      if (!option) return;
      setEditorMode(option.dataset.mode);
    });

    async function loadSpriteImage(file) {
      try {
        return await createImageBitmap(file);
      } catch {
        const objectUrl = URL.createObjectURL(file);
        try {
          const img = new Image();
          img.decoding = "async";
          await new Promise((resolve, reject) => {
            img.onload = resolve;
            img.onerror = reject;
            img.src = objectUrl;
          });
          return img;
        } finally {
          URL.revokeObjectURL(objectUrl);
        }
      }
    }

    // Base Map PNG terakhir yang diekspor (posisi relatif origin grid). Disimpan juga di
    // localStorage agar hasil edit gambar tetap bisa diselaraskan setelah halaman dimuat ulang.
    const BAKE_STORAGE_KEY = "isoplay:last-base-map";
    let lastBake = (() => {
      try {
        const saved = JSON.parse(localStorage.getItem(BAKE_STORAGE_KEY) || "null");
        return saved && Number.isFinite(saved.x) && Number.isFinite(saved.y) ? saved : null;
      } catch {
        return null;
      }
    })();

    function rememberBake(bake) {
      lastBake = bake;
      try { localStorage.setItem(BAKE_STORAGE_KEY, JSON.stringify(bake)); } catch { /* mode privat */ }
    }

    function resolveSpritePlacement(width, height) {
      if (lastBake && width === lastBake.pixelWidth && height === lastBake.pixelHeight) {
        return {
          x: lastBake.x,
          y: lastBake.y,
          width: width / lastBake.scale,
          height: height / lastBake.scale,
          aligned: true
        };
      }
      // Default: pusat grid (sudut atas grid = 0,0; pusat = 0, gridSize*HH).
      return {
        x: Math.round(-width / 2),
        y: Math.round(appState.gridSize * HH - height / 2),
        width,
        height,
        aligned: false
      };
    }

    async function importSpriteFile(file) {
      if (!file) return;
      let bitmap;
      try {
        bitmap = await loadSpriteImage(file);
      } catch {
        showStatus("Gagal membaca file gambar.", true);
        return;
      }
      const pixelWidth = bitmap.naturalWidth || bitmap.width;
      const pixelHeight = bitmap.naturalHeight || bitmap.height;
      if (!pixelWidth || !pixelHeight) {
        showStatus("Dimensi gambar tidak valid.", true);
        return;
      }
      setEditorMode("sprite");
      const { aligned, ...placement } = resolveSpritePlacement(pixelWidth, pixelHeight);
      spriteController.importSprite({ bitmap, name: file.name, ...placement });
      updateSpriteHud();
      updateHistoryHud();
      updateSpriteCursor();
      showStatus(`Sprite diimpor: ${file.name} (${pixelWidth}×${pixelHeight}px)${aligned ? " — diselaraskan ke Base Map" : ""}`);
      scheduleRender();
    }

    spriteFileInput.addEventListener("change", async () => {
      const file = spriteFileInput.files?.[0];
      spriteFileInput.value = "";
      await importSpriteFile(file);
    });

    const captureSpritePointer = event => {
      lastPointerClientPos = { x: event.clientX, y: event.clientY };
      if (!spriteMode) return;
      if (event.type === "pointerdown") {
        if (event.button !== 0 || pointerInput?.isPanning || appState.inputState.isSpacePressed) return;
        const point = spritePointAt(event.clientX, event.clientY);
        if (!spriteController.isPointInside(point.x, point.y)) {
          if (spriteController.setSelected(false)) {
            updateSpriteHud();
            scheduleRender();
          }
          return;
        }
        event.preventDefault();
        event.stopImmediatePropagation();
        spriteController.beginDrag(point.x, point.y);
        canvas.setPointerCapture(event.pointerId);
        updateSpriteCursor(point);
        updateSpriteHud();
        scheduleRender();
      } else if (event.type === "pointermove") {
        const point = spritePointAt(event.clientX, event.clientY);
        if (spriteController.isDragging()) {
          event.preventDefault();
          event.stopImmediatePropagation();
          if (spriteController.updateDrag(point.x, point.y, { freeMove: event.shiftKey })) {
            updateSpriteHud();
            scheduleRender();
          }
        } else {
          updateSpriteCursor(point);
        }
      } else if (event.type === "pointerup" || event.type === "pointercancel") {
        if (!spriteController.isDragging()) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        const moved = spriteController.endDrag();
        if (canvas.hasPointerCapture?.(event.pointerId)) {
          canvas.releasePointerCapture(event.pointerId);
        }
        updateSpriteCursor(spritePointAt(event.clientX, event.clientY));
        if (moved) {
          updateSpriteHud();
        }
        scheduleRender();
      }
    };
    for (const type of ["pointerdown", "pointermove", "pointerup", "pointercancel"]) {
      canvas.addEventListener(type, captureSpritePointer, { capture: true, passive: false });
    }
    canvas.addEventListener("pointerleave", () => {
      lastPointerClientPos = null;
      if (spriteMode && !spriteController.isDragging()) updateSpriteCursor();
    });
    window.addEventListener("blur", () => {
      if (spriteController.isDragging()) {
        spriteController.endDrag();
        updateSpriteHud();
        updateSpriteCursor();
        scheduleRender();
      }
    });

    const terrainRenderer = createCanvasRenderer({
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
        appState.inputState.heldKeys.has("KeyD") ||
        appState.inputState.heldKeys.has("ArrowUp") ||
        appState.inputState.heldKeys.has("ArrowDown") ||
        appState.inputState.heldKeys.has("ArrowLeft") ||
        appState.inputState.heldKeys.has("ArrowRight")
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
      canvas,
      isSpriteMode: () => spriteMode,
      isObjectMode: () => objectMode,
      canSelectTiles: () => !spriteMode && !objectMode,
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
        showObjectContextMenu,
        onPanStateChange: () => updateSpriteCursor(),
        scheduleRender
      }
    });
    window.addEventListener("resize", () => {
      appState.viewportW = window.innerWidth;
      appState.viewportH = window.innerHeight;
      resizeCanvas();
      appState.dirtyCamera = true;
      scheduleRender();
    });

    function resizeCanvas() {
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.round(window.innerWidth * dpr);
      canvas.height = Math.round(window.innerHeight * dpr);
      canvas.style.width = `${window.innerWidth}px`;
      canvas.style.height = `${window.innerHeight}px`;
      terrainLayer.width = canvas.width;
      terrainLayer.height = canvas.height;
      terrainLayerDirty = true;
    }

    function drawPath(targetCtx, shape, fill, stroke, width, dash = []) {
      const d = shape.getAttribute("d");
      if (!d) return;
      if (!shape.cachedPath || shape.cachedD !== d) {
        shape.cachedPath = new Path2D(d);
        shape.cachedD = d;
      }
      const p = shape.cachedPath;
      if (fill) { targetCtx.fillStyle = fill; targetCtx.fill(p); }
      if (stroke) {
        targetCtx.strokeStyle = stroke;
        targetCtx.lineWidth = width / appState.zoom;
        targetCtx.lineCap = "round";
        targetCtx.lineJoin = "round";
        targetCtx.setLineDash(dash.map(v => v / appState.zoom));
        targetCtx.stroke(p);
        targetCtx.setLineDash([]);
      }
    }

    function drawPolygon(shape, fill, stroke, width, dash = []) {
      const pts = (shape.getAttribute("points") || "").trim().split(/[ ,]+/).map(Number);
      if (pts.length < 6 || shape.getAttribute("visibility") === "hidden") return;
      ctx.beginPath(); ctx.moveTo(pts[0], pts[1]);
      for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1]);
      ctx.closePath();
      if (fill) { ctx.fillStyle = fill; ctx.fill(); }
      if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = width / appState.zoom; ctx.setLineDash(dash.map(v => v / appState.zoom)); ctx.stroke(); ctx.setLineDash([]); }
    }

    function paintCanvas() {
      const dpr = window.devicePixelRatio || 1;
      if (terrainLayerDirty) {
        terrainCtx.setTransform(1, 0, 0, 1, 0, 0);
        terrainCtx.clearRect(0, 0, terrainLayer.width, terrainLayer.height);
        if (showWireframe) {
          terrainCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
          terrainCtx.save();
          terrainCtx.translate(appState.panX, appState.panY);
          terrainCtx.scale(appState.zoom, appState.zoom);
          drawPath(terrainCtx, terrainPath, null, "#8e9093", 0.85);
          terrainCtx.restore();
        }
        terrainLayerDirty = false;
      }
      const sprite = spriteController.getSprite();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, appState.viewportW, appState.viewportH);
      if (sprite) {
        ctx.save();
        ctx.translate(appState.panX, appState.panY);
        ctx.scale(appState.zoom, appState.zoom);
        ctx.translate(appState.originX, appState.originY);
        // Piksel tajam saat diperbesar; smoothing saat diperkecil agar tidak berkilau/aliasing.
        ctx.imageSmoothingEnabled = appState.zoom < 1;
        ctx.drawImage(sprite.bitmap, sprite.x, sprite.y, sprite.width, sprite.height);
        ctx.restore();
      }
      ctx.drawImage(terrainLayer, 0, 0, appState.viewportW, appState.viewportH);
      ctx.save(); ctx.translate(appState.panX, appState.panY); ctx.scale(appState.zoom, appState.zoom);
      drawPath(ctx, activeAreaPath, "rgba(96,178,255,0.16)", null, 0);
      drawPath(ctx, activeOutlinePath, null, "#60b2ff", 1.35);
      drawPolygon(dragBoundingPoly, "rgba(120,190,255,0.08)", "#78beff", 1, [4, 3]);
      drawPolygon(hoverPoly, "rgba(255,255,255,0.07)", "#c8cacd", 0.9);
      if (objectLines.length > 0) {
        ctx.save();
        ctx.translate(appState.originX, appState.originY);
        ctx.lineCap = "butt";
        const objectStyles = new Map();
        for (const line of objectLines) {
          const color = line.color ?? "#168cff";
          const widthPx = line.widthPx ?? 1;
          const key = `${color}:${widthPx}`;
          if (!objectStyles.has(key)) objectStyles.set(key, { color, widthPx, paths: [] });
          const index = line.r * appState.gridSize + line.c;
          const x = (line.r - line.c) * HW;
          const y = (line.r + line.c) * HH - appState.heightMap[index] * ELEVATION_HEIGHT + HH;
          objectStyles.get(key).paths.push([x, y, x, y - (line.heightLevels ?? 8) * ELEVATION_HEIGHT]);
        }
        for (const style of objectStyles.values()) {
          ctx.strokeStyle = style.color;
          ctx.lineWidth = style.widthPx / appState.zoom;
          ctx.beginPath();
          for (const [x1, y1, x2, y2] of style.paths) {
            ctx.moveTo(x1, y1);
            ctx.lineTo(x2, y2);
          }
          ctx.stroke();
        }
        ctx.restore();
      }
      if (sprite && sprite.selected) {
        ctx.strokeStyle = "#78beff";
        ctx.lineWidth = 1 / appState.zoom;
        ctx.setLineDash([5 / appState.zoom, 3 / appState.zoom]);
        ctx.strokeRect(appState.originX + sprite.x, appState.originY + sprite.y, sprite.width, sprite.height);
        ctx.setLineDash([]);
      }
      ctx.restore();
      if (showMapPreview) paintMapPreview();
    }

    function paintMapPreview() {
      const dpr = window.devicePixelRatio || 1;
      const width = mapPreview.clientWidth;
      const height = mapPreview.clientHeight;
      if (!width || !height) return;
      const backingWidth = Math.round(width * dpr);
      const backingHeight = Math.round(height * dpr);
      if (mapPreview.width !== backingWidth || mapPreview.height !== backingHeight) {
        mapPreview.width = backingWidth;
        mapPreview.height = backingHeight;
      }
      mapPreviewCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      mapPreviewCtx.clearRect(0, 0, width, height);

      const pad = 9;
      const scale = Math.min((width - 2 * pad) / (2 * appState.gridSize * HW),
        (height - 2 * pad) / (2 * appState.gridSize * HH));
      const mapX = originX => width / 2 + (originX - appState.originX) * scale;
      const mapY = worldY => pad + (worldY - appState.originY) * scale;
      const corner = (r, c) => ({
        x: mapX(appState.originX + (r - c) * HW),
        y: mapY(appState.originY + (r + c) * HH)
      });
      const outline = [corner(0, 0), corner(appState.gridSize, 0),
        corner(appState.gridSize, appState.gridSize), corner(0, appState.gridSize)];
      mapPreviewCtx.beginPath();
      mapPreviewCtx.moveTo(outline[0].x, outline[0].y);
      for (let i = 1; i < outline.length; i++) mapPreviewCtx.lineTo(outline[i].x, outline[i].y);
      mapPreviewCtx.closePath();
      mapPreviewCtx.fillStyle = "rgba(130, 150, 170, 0.08)";
      mapPreviewCtx.fill();
      mapPreviewCtx.strokeStyle = "rgba(190, 205, 220, 0.78)";
      mapPreviewCtx.lineWidth = 1;
      mapPreviewCtx.stroke();

      mapPreviewCtx.save();
      mapPreviewCtx.beginPath();
      mapPreviewCtx.moveTo(outline[0].x, outline[0].y);
      for (let i = 1; i < outline.length; i++) mapPreviewCtx.lineTo(outline[i].x, outline[i].y);
      mapPreviewCtx.closePath();
      mapPreviewCtx.clip();
      mapPreviewCtx.beginPath();
      const viewport = [[0, 0], [appState.viewportW, 0],
        [appState.viewportW, appState.viewportH], [0, appState.viewportH]];
      viewport.forEach(([sx, sy], i) => {
        const x = (sx - appState.panX) / appState.zoom;
        const y = (sy - appState.panY) / appState.zoom;
        const px = mapX(x);
        const py = mapY(y);
        if (i === 0) mapPreviewCtx.moveTo(px, py);
        else mapPreviewCtx.lineTo(px, py);
      });
      mapPreviewCtx.closePath();
      mapPreviewCtx.fillStyle = "rgba(96, 178, 255, 0.08)";
      mapPreviewCtx.fill();
      mapPreviewCtx.strokeStyle = "rgba(120, 190, 255, 0.68)";
      mapPreviewCtx.lineWidth = 1.5;
      mapPreviewCtx.stroke();
      mapPreviewCtx.restore();
    }

    function toggleMapPreview() {
      showMapPreview = !showMapPreview;
      mapPreview.classList.toggle("visible", showMapPreview);
      setToggleAction("map-preview", showMapPreview, "Preview Peta");
      if (showMapPreview) paintMapPreview();
    }

    function setToggleAction(action, enabled, label) {
      document.querySelectorAll(`[data-action="${action}"]`).forEach(button => {
        button.setAttribute("aria-pressed", String(enabled));
        const text = button.querySelector("span");
        if (text) text.textContent = `${label}: ${enabled ? "On" : "Off"}`;
      });
    }

    function toggleStats() {
      const stats = document.getElementById("hudStats");
      const visible = stats.classList.toggle("hidden") === false;
      setToggleAction("stats", visible, "Statistik");
    }

    function toggleKeys() {
      const keys = document.getElementById("hudKeys");
      const visible = keys.classList.toggle("hidden") === false;
      setToggleAction("keys", visible, "Pintasan");
    }

    // =========================================================================
    // 6. RIWAYAT UNDO/REDO BERBASIS DELTA & SNAPSHOT HEMAT MEMORI
    // =========================================================================

    function updateHistoryHud() {
      const undoCount = spriteMode ? spriteController.undoCount : terrainController.undoCount;
      const redoCount = spriteMode ? spriteController.redoCount : terrainController.redoCount;
      historyStatEl.textContent = `Undo ${undoCount} / Redo ${redoCount}`;
      updateModeActions();
    }

    // 7. EKSPOR & IMPOR JSON TERKOMPRESI RLE (DRAG-AND-DROP / CTRL+O / CTRL+E)
    // =========================================================================

    function serializeSprite(sprite) {
      if (!sprite) return null;
      const imageCanvas = document.createElement("canvas");
      imageCanvas.width = sprite.bitmap.width;
      imageCanvas.height = sprite.bitmap.height;
      const imageContext = imageCanvas.getContext("2d");
      imageContext.drawImage(sprite.bitmap, 0, 0);
      return {
        name: sprite.name,
        image: { mimeType: "image/png", data: imageCanvas.toDataURL("image/png") },
        position: { x: sprite.x, y: sprite.y },
        size: { width: sprite.width, height: sprite.height }
      };
    }

    async function exportTerrainJSON() {
      try {
        const sprite = serializeSprite(spriteController.getSprite());
        const view = {
          camera: {
            zoom: appState.zoom,
            focus: {
              x: (appState.viewportW / 2 - appState.panX) / appState.zoom,
              y: (appState.viewportH / 2 - appState.panY) / appState.zoom
            }
          },
          wireframe: showWireframe,
          mapPreview: showMapPreview
        };
        const payload = createTerrainPayload({
          gridSize: appState.gridSize,
          heightMap: appState.heightMap,
          activeTiles: appState.activeTiles,
          objects: objectLines,
          sprite,
          view
        });
        const { fileName, sizeKB } = downloadTerrainJSON(payload, appState.gridSize);
        showStatus(`Diekspor: ${fileName} (${sizeKB} KB)`);
      } catch (error) {
        showStatus(`Gagal mengekspor: ${error.message}`, true);
      }
    }

    function toggleWireframe() {
      showWireframe = !showWireframe;
      setToggleAction("wireframe", showWireframe, "Wireframe");
      terrainLayerDirty = true;
      scheduleRender();
      showStatus(`Wireframe ${showWireframe ? "aktif" : "disembunyikan"}`);
    }

    function exportSprite() {
      const selected = appState.activeTiles.size > 0;
      let rMin = 0, cMin = 0, rMax = appState.gridSize - 1, cMax = appState.gridSize - 1;
      if (selected) {
        rMin = cMin = Infinity; rMax = cMax = -Infinity;
        for (const idx of appState.activeTiles) {
          const r = Math.floor(idx / appState.gridSize), c = idx - r * appState.gridSize;
          rMin = Math.min(rMin, r); rMax = Math.max(rMax, r); cMin = Math.min(cMin, c); cMax = Math.max(cMax, c);
        }
      }
      const tileInBake = idx => !selected || appState.activeTiles.has(idx);
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (let r = rMin; r <= rMax; r++) for (let c = cMin; c <= cMax; c++) {
        const idx = r * appState.gridSize + c;
        if (!tileInBake(idx)) continue;
        const z = appState.heightMap[idx];
        for (const [u, v] of [[r, c], [r + 1, c], [r + 1, c + 1], [r, c + 1]]) {
          const x = appState.originX + (u - v) * HW;
          const y = appState.originY + (u + v) * HH;
          minX = Math.min(minX, x); maxX = Math.max(maxX, x);
          minY = Math.min(minY, y - z * ELEVATION_HEIGHT);
          maxY = Math.max(maxY, y);
        }
      }
      const margin = 2;
      minX -= margin; minY -= margin; maxX += margin; maxY += margin;
      const out = document.createElement("canvas");
      const spriteScale = Math.min(1, 8192 / (maxX - minX), 8192 / (maxY - minY));
      out.width = Math.max(1, Math.ceil((maxX - minX) * spriteScale));
      out.height = Math.max(1, Math.ceil((maxY - minY) * spriteScale));
      const bctx = out.getContext("2d");
      bctx.clearRect(0, 0, out.width, out.height);
      bctx.scale(spriteScale, spriteScale);
      const basePoint = (u, v) => ({
        x: appState.originX + (u - v) * HW - minX,
        y: appState.originY + (u + v) * HH - minY
      });
      const drawWall = (start, end, topZ, lowerZ, shade) => {
        if (topZ <= lowerZ) return;
        const drop = (topZ - lowerZ) * ELEVATION_HEIGHT;
        bctx.beginPath();
        bctx.moveTo(start.x, start.y - topZ * ELEVATION_HEIGHT);
        bctx.lineTo(end.x, end.y - topZ * ELEVATION_HEIGHT);
        bctx.lineTo(end.x, end.y - topZ * ELEVATION_HEIGHT + drop);
        bctx.lineTo(start.x, start.y - topZ * ELEVATION_HEIGHT + drop);
        bctx.closePath();
        const levelShade = Math.round(72 + topZ * 5);
        bctx.fillStyle = `rgb(${levelShade - shade},${levelShade - 8},${levelShade + 5})`;
        bctx.fill();
      };

      // Isometric painter order: far rows first, then the two visible front walls and tile top.
      for (let depth = rMin + cMin; depth <= rMax + cMax; depth++) {
        const rowStart = Math.max(rMin, depth - cMax);
        const rowEnd = Math.min(rMax, depth - cMin);
        for (let r = rowStart; r <= rowEnd; r++) {
          const c = depth - r;
          const idx = r * appState.gridSize + c;
          if (!tileInBake(idx)) continue;
          const z = appState.heightMap[idx];
          const top = basePoint(r, c);
          const right = basePoint(r + 1, c);
          const bottom = basePoint(r + 1, c + 1);
          const left = basePoint(r, c + 1);
          const rowNeighbor = r + 1 < appState.gridSize ? idx + appState.gridSize : -1;
          const colNeighbor = c + 1 < appState.gridSize ? idx + 1 : -1;
          const rowBaseZ = rowNeighbor >= 0 && tileInBake(rowNeighbor) ? appState.heightMap[rowNeighbor] : 0;
          const colBaseZ = colNeighbor >= 0 && tileInBake(colNeighbor) ? appState.heightMap[colNeighbor] : 0;

          drawWall(right, bottom, z, rowBaseZ, 18);
          drawWall(bottom, left, z, colBaseZ, 8);

          const y = top.y - z * ELEVATION_HEIGHT;
          bctx.beginPath();
          bctx.moveTo(top.x, y);
          bctx.lineTo(right.x, right.y - z * ELEVATION_HEIGHT);
          bctx.lineTo(bottom.x, bottom.y - z * ELEVATION_HEIGHT);
          bctx.lineTo(left.x, left.y - z * ELEVATION_HEIGHT);
          bctx.closePath();
          const shade = Math.round(105 + z * 7);
          bctx.fillStyle = `rgb(${shade - 17},${shade},${shade + 16})`;
          bctx.fill();
        }
      }
      const bakeInfo = {
        x: minX - appState.originX,
        y: minY - appState.originY,
        scale: spriteScale,
        pixelWidth: out.width,
        pixelHeight: out.height
      };
      out.toBlob(blob => {
        if (!blob) { showStatus("Gagal membuat PNG.", true); return; }
        rememberBake(bakeInfo);
        const link = document.createElement("a"), url = URL.createObjectURL(blob);
        link.href = url; link.download = `iso-base-map-${selected ? "selection" : `${appState.gridSize}x${appState.gridSize}`}.png`;
        link.click(); URL.revokeObjectURL(url);
        showStatus(`Base map PNG diekspor (${(blob.size / 1024).toFixed(1)} KB)`);
      }, "image/png");
    }

    function applyImportedView(view) {
      if (!view) return;
      appState.zoom = view.zoom;
      appState.panX = appState.viewportW / 2 - view.focusX * view.zoom;
      appState.panY = appState.viewportH / 2 - view.focusY * view.zoom;
      showWireframe = view.wireframe;
      showMapPreview = view.mapPreview;
      terrainLayerDirty = true;
      mapPreview.classList.toggle("visible", showMapPreview);
      setToggleAction("wireframe", showWireframe, "Wireframe");
      setToggleAction("map-preview", showMapPreview, "Preview Peta");
      appState.dirtyCamera = true;
      scheduleRender();
    }

    async function importTerrainJSONText(rawText, fileName = "map.json") {
      let imported;
      let spriteBitmap = null;
      try {
        imported = parseTerrainJSON(rawText, fileName);
        if (imported.sprite) {
          const response = await fetch(imported.sprite.imageData);
          if (!response.ok) throw new Error("Gambar sprite dalam JSON tidak dapat dibaca.");
          spriteBitmap = await loadSpriteImage(await response.blob());
        }
      } catch (err) {
        showStatus(`Gagal impor: ${err.message}`, true);
        return;
      }

      applyImportedMap(imported);
      objectLines.splice(0, objectLines.length, ...imported.objects);
      updateObjectCount();
      if (imported.sprite !== undefined) {
        if (imported.sprite) {
          spriteController.importSprite({
            bitmap: spriteBitmap,
            name: imported.sprite.name,
            width: imported.sprite.width,
            height: imported.sprite.height,
            x: imported.sprite.x,
            y: imported.sprite.y
          });
        } else if (spriteController.getSprite()) {
          spriteController.deleteSprite();
        }
        updateSpriteHud();
        updateSpriteCursor();
      }
      applyImportedView(imported.view);
      scheduleRender();
      showStatus(`Berhasil impor: ${fileName} (${appState.gridSize}×${appState.gridSize})`);
    }

    mapFileControls = bindMapFileControls({
      canvas,
      jsonFileInput,
      onImportText: importTerrainJSONText,
      onImportImage: importSpriteFile,
      onReadError: () => showStatus("Gagal membaca file JSON.", true)
    });

    // =========================================================================
    // 8. PRESET, PERLUASAN LUAS (HINGGA 999x999) & ELEVASI
    // =========================================================================

    function queueResizeGrid(delta, isRepeat) {
      if (spriteMode) return;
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
      setToggleAction("fps", appState.continuousFpsMonitor, "Monitor FPS");
      showStatus(appState.continuousFpsMonitor ? "Monitor FPS kontinu: AKTIF" : "Monitor FPS kontinu: mati");
      scheduleRender();
    }

    function handleUndo() {
      if (spriteMode) {
        if (spriteController.undo()) {
          updateSpriteHud();
          updateSpriteCursor();
          scheduleRender();
          showStatus(`Undo sprite (${spriteController.undoCount} tersisa)`);
        }
        return;
      }
      performUndo();
    }

    function handleRedo() {
      if (spriteMode) {
        if (spriteController.redo()) {
          updateSpriteHud();
          updateSpriteCursor();
          scheduleRender();
          showStatus(`Redo sprite (${spriteController.redoCount} tersisa)`);
        }
        return;
      }
      performRedo();
    }

    function handleDeleteSprite() {
      if (!spriteMode) return;
      if (spriteController.deleteSprite()) {
        updateSpriteHud();
        updateSpriteCursor();
        scheduleRender();
        showStatus("Sprite dihapus");
      }
    }

    function handleDeselectSprite() {
      if (!spriteMode) return;
      const wasDragging = spriteController.isDragging();
      if (spriteController.setSelected(false) || wasDragging) {
        updateSpriteHud();
        updateSpriteCursor();
        scheduleRender();
        if (wasDragging) showStatus("Geser sprite dibatalkan");
      }
    }

    function handleNudgeSprite(code, isRepeat = false) {
      const deltas = {
        ArrowLeft: [-1, 0],
        ArrowRight: [1, 0],
        ArrowUp: [0, -1],
        ArrowDown: [0, 1]
      };
      const delta = deltas[code];
      if (!delta) return false;
      if (!spriteController.nudge(delta[0], delta[1], { coalesce: isRepeat })) return false;
      updateSpriteHud();
      scheduleRender();
      return true;
    }

    bindKeyboardInput({
      canvas,
      isSpriteMode: () => spriteMode,
      isObjectMode: () => objectMode,
      inputState: appState.inputState,
      actions: {
        toggleFpsMonitor,
        resizeGrid: queueResizeGrid,
        adjustElevation: adjustActiveElevation,
        undo: handleUndo,
        redo: handleRedo,
        deleteSprite: handleDeleteSprite,
        deselectSprite: handleDeselectSprite,
        nudgeSprite: handleNudgeSprite,
        onSpaceChange: () => updateSpriteCursor(),
        exportMap: exportTerrainJSON,
        exportSprite,
        toggleWireframe,
        toggleMapPreview,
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
      const held = appState.inputState.heldKeys;
      const has = (...keys) => keys.every(key => held.has(key));
      const isoPairs = [
        [["KeyW", "KeyA"], [1, 0.5]],
        [["KeyA", "KeyS"], [1, -0.5]],
        [["KeyS", "KeyD"], [-1, -0.5]],
        [["KeyD", "KeyW"], [-1, 0.5]],
        [["ArrowUp", "ArrowLeft"], [1, 0.5]],
        [["ArrowLeft", "ArrowDown"], [1, -0.5]],
        [["ArrowDown", "ArrowRight"], [-1, -0.5]],
        [["ArrowRight", "ArrowUp"], [-1, 0.5]]
      ];
      const isoPair = isoPairs.find(([keys]) => has(...keys));

      if (isoPair) {
        [moveX, moveY] = isoPair[1];
      } else {
        // WASD and arrow keys use the same pan directions.
        if (held.has("KeyA")) moveX += 1;
        if (held.has("KeyD")) moveX -= 1;
        if (held.has("KeyW")) moveY += 1;
        if (held.has("KeyS")) moveY -= 1;
        if (held.has("ArrowLeft")) moveX += 1;
        if (held.has("ArrowRight")) moveX -= 1;
        if (held.has("ArrowUp")) moveY += 1;
        if (held.has("ArrowDown")) moveY -= 1;
      }

      if (moveX !== 0 || moveY !== 0) {
        // Keep speed consistent for both single keys and isometric combinations.
        const magnitude = Math.hypot(moveX, moveY);
        const speed = 720 * dt / magnitude;
        appState.panX += moveX * speed;
        appState.panY += moveY * speed;
        appState.dirtyCamera = true;
      }
    }

    function renderFrame() {
      terrainRenderer.setState({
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
        const pct = Math.round(appState.zoom * 100);
        const wPx = Math.round(TILE_WIDTH * appState.zoom * 10) / 10;
        const hPx = Math.round(TILE_HEIGHT * appState.zoom * 10) / 10;
        zoomStatEl.textContent = `${pct}% (Tile ${wPx}×${hPx}px)`;
      }

      const cameraOrTerrainChanged = appState.dirtyCamera || appState.dirtyTerrain || !appState.cachedFrustum;
      if (cameraOrTerrainChanged) terrainLayerDirty = true;
      if (cameraOrTerrainChanged) {
        appState.cachedFrustum = computeVisibleFrustum();
      }
      const frustum = appState.cachedFrustum;

      if (cameraOrTerrainChanged) {
        const cullSignature = `${frustum.rMin},${frustum.rMax},${frustum.cMin},${frustum.cMax}`;
        if (appState.dirtyTerrain || cullSignature !== appState.lastCullSignature) {
          terrainRenderer.rebuildTerrainMesh(frustum);
          appState.lastCullSignature = cullSignature;
          appState.dirtyTerrain = false;
          appState.dirtySelection = true;
        }
      }

      if (appState.dirtySelection) {
        terrainRenderer.renderActiveAreaPolygons(frustum);
        appState.dirtySelection = false;
      }

      if (appState.dirtyHover) {
        terrainRenderer.updateHoverVisual();
        appState.dirtyHover = false;
      }

      paintCanvas();

      appState.dirtyCamera = false;
    }

    renderLoop = createRenderLoop({
      hasPendingWork,
      update,
      renderFrame,
      onFpsUpdate: fps => {
        fpsStatEl.textContent = `${fps} FPS (${terrainRenderer.getLastRebuildMs().toFixed(1)} ms)`;
      },
      onIdle: () => {
        fpsStatEl.textContent = `Idle (${terrainRenderer.getLastRebuildMs().toFixed(1)} ms)`;
      }
    });

    bindToolbar({
      topbarEl: document.getElementById("topbar"),
      commands: {
        undo: handleUndo,
        redo: handleRedo,
        reset: resetCamera,
        export: exportTerrainJSON,
        import: () => mapFileControls.openFilePicker(),
        "import-sprite": () => spriteFileInput.click(),
        "delete-sprite": handleDeleteSprite,
        "elev+": () => { if (!spriteMode && !objectMode) adjustActiveElevation(1); },
        "elev-": () => { if (!spriteMode && !objectMode) adjustActiveElevation(-1); },
        "grid+": () => queueResizeGrid(2, false),
        "grid-": () => queueResizeGrid(-2, false),
        zoomin: () => zoomAtPoint(1.25, appState.viewportW / 2, appState.viewportH / 2),
        zoomout: () => zoomAtPoint(0.8, appState.viewportW / 2, appState.viewportH / 2),
        keys: toggleKeys,
        stats: toggleStats,
        fps: toggleFpsMonitor,
        wireframe: toggleWireframe,
        "map-preview": toggleMapPreview,
        bake: exportSprite
      }
    });

    document.addEventListener("visibilitychange", () => {
      if (!document.hidden && hasPendingWork()) {
        scheduleRender();
      }
    });

    updateGridMetrics();
    resizeCanvas();
    recomputeMaxHeight();
    updateHistoryHud();
    updateSpriteHud();
    scheduleRender();
