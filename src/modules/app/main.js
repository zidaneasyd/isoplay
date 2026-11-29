import { createCanvas } from "../core/canvas.js";
import { attachCameraControls, createCamera } from "../core/camera.js?v=camera-1";
import { createRenderScheduler } from "../rendering/animation.js?v=render-2";
import { preventBrowserZoom } from "../controls/browser-controls.js";
import {
  createBoardGeometry,
  createTileBatchCache,
  drawBoard,
  drawCachedTileBatch,
  drawGrid,
  drawTile,
  drawTileColumn,
  drawTileBatch,
  drawTiles,
  countVisibleGridTiles,
  getVisibleTileBounds,
  isTileInBounds,
} from "../rendering/renderer.js?v=render-5";
import { elevationStep, gridToScreen, MAX_ELEVATION, tileH, tileW } from "../core/isometric.js";
import { createInspector } from "../controls/inspector.js?v=camera-1";
import { createRenderStats } from "../rendering/render-stats.js?v=stats-1";
import { createGridTiles } from "../models/grid-model.js";
import { createElevationModel } from "../models/elevation-model.js";
import { createObjectModel } from "../models/object-model.js";
import { createSelectionModel } from "../models/selection-model.js";
import {
  drawCubeObject,
  drawCubeObjectPreview,
  drawCubeObjectSelection,
  isPointOnCubeObject,
} from "../rendering/object-renderer.js";
import { attachTileInteraction } from "../interaction/tile-interaction.js?v=camera-2";
import { createTileInfoPanel } from "../controls/tile-info-panel.js";
import { createSandbox } from "../models/sandbox.js";
import { attachInspectorControls } from "../controls/ui-controls.js";

const canvas = document.getElementById("canvas");
const { context, getSize, resize } = createCanvas(canvas);
const sizeInput = document.getElementById("grid-size");
const sizeValue = document.getElementById("grid-size-value");
const axesInput = document.getElementById("show-axes");
const gridInput = document.getElementById("show-grid");
const tileToolButton = document.getElementById("tile-tool");
const objectToolButton = document.getElementById("object-tool");
const sandboxModeInput = document.getElementById("sandbox-mode");
const resetCameraButton = document.getElementById("reset-camera");
const inspector = createInspector(sizeInput, sizeValue, axesInput, gridInput, null);
attachInspectorControls({
  panel: document.getElementById("left-panel"),
  panelToggle: document.getElementById("panel-toggle"),
  worldToggle: document.getElementById("world-toggle"),
  worldInspectors: document.getElementById("world-inspectors"),
  inspectorItems: document.querySelectorAll?.(".inspector-item"),
  stepper: document.getElementById("size-stepper"),
  decrementButton: document.getElementById("size-dec"),
  incrementButton: document.getElementById("size-inc"),
  sizeInput,
  sizeLabel: document.getElementById("size-label"),
});
const selection = createSelectionModel();
const elevationModel = createElevationModel(inspector.getGridSize(), MAX_ELEVATION);
const objectModel = createObjectModel();
const objectsList = document.getElementById("objectsList");
const objectDetails = document.getElementById("object-details");
const objectCount = document.getElementById("object-count");
const cameraModeDropdown = document.getElementById("camera-mode");
let activeObjectId = null;
let activeTool = "object";
let cameraFollowMode = false;
function getObjectDisplayName(object) {
  const match = object?.id?.match(/(\d+)$/);
  return match ? `Object ${match[1].padStart(2, "0")}` : "Object";
}
function syncObjectDetails(object) {
  if (!objectDetails) return;
  objectDetails.replaceChildren();
  if (!object) return;
  const definition = objectModel.getDefinition(object.definitionId);
  const rows = [
    ["Name", getObjectDisplayName(object)],
    ["Type", definition?.id === "cube" ? "Cube" : definition?.id ?? "Unknown"],
    ["Coordinates", `(${object.col}, ${object.row})`],
    ["Support level", String(getTileHeightAt(object.col, object.row))],
    ["Height", `${definition?.heightLevels ?? 0} levels`],
  ];
  for (const [label, value] of rows) {
    const row = document.createElement("div");
    row.className = "object-detail-row";
    const name = document.createElement("span");
    name.textContent = label;
    const detail = document.createElement("span");
    detail.textContent = value;
    row.append(name, detail);
    objectDetails.append(row);
  }
}
function syncObjectsPanel() {
  if (!objectsList) return;
  const objects = objectModel.getObjects();
  if (objectCount) objectCount.textContent = `${objects.length} ${objects.length === 1 ? "object" : "objects"}`;
  if (!objects.some((object) => object.id === activeObjectId)) activeObjectId = null;
  objectsList.replaceChildren();
  if (objects.length === 0) {
    const empty = document.createElement("p");
    empty.className = "objects-empty";
    empty.textContent = "Belum ada objek";
    objectsList.append(empty);
    syncObjectDetails(null);
    return;
  }
  objects.forEach((object) => {
    const item = document.createElement("button");
    item.type = "button";
    item.className = `object-item${object.id === activeObjectId ? " is-active" : ""}`;
    item.dataset.objectId = object.id;
    item.textContent = getObjectDisplayName(object);
    item.setAttribute("aria-pressed", String(object.id === activeObjectId));
    objectsList.append(item);
  });
  const active = objects.find((object) => object.id === activeObjectId);
  syncObjectDetails(active);
}
function setActiveObject(object) {
  const nextId = object?.id ?? null;
  const clearedTiles = Boolean(object && selection.size > 0);
  if (clearedTiles) {
    selection.clear();
    panel.showActive([]);
    updateElevationReadout();

  }
  if (activeObjectId === nextId) {
    if (clearedTiles) requestRender();
    return;
  }
  activeObjectId = nextId;
  syncObjectsPanel();

  requestRender();
}
objectsList?.addEventListener("click", (event) => {
  const item = event.target.closest?.("[data-object-id]");
  if (!item) return;
  const object = objectModel.getObjects().find((candidate) => candidate.id === item.dataset.objectId);
  if (!object) return;
  setActiveObject(object);
});
document.querySelectorAll?.(".expand-btn")?.forEach((button) => button.addEventListener("click", () => {
  const target = document.getElementById(button.dataset.target);
  if (!target) return;
  const expanded = target.classList.toggle("is-expanded");
  button.setAttribute("aria-expanded", String(expanded));
  button.setAttribute("aria-label", expanded ? button.dataset.collapseLabel : button.dataset.expandLabel);
  if (target.id === "topBox") {
    document.documentElement.style.setProperty(
      "--active-right-box-width",
      expanded ? "var(--right-box-expanded-width)" : "var(--right-box-collapsed-width)"
    );
  }
}));
syncObjectsPanel();
let planeOrientation = 0;
let editorGridSize = inspector.getGridSize();
const elevationValue = document.getElementById("elevation-value");

function getTileHeightAt(col, row) {
  return elevationModel.getHeightAt(col, row);
}
const selectionGeometryCache = createTileBatchCache();
const panel = createTileInfoPanel(
  document.getElementById("hover-coordinates"),
  document.getElementById("active-coordinates")
);
const renderStats = createRenderStats({
  tiles: document.getElementById("rendered-tiles"),
  visibleTiles: document.getElementById("visible-tiles"),
  gridLines: document.getElementById("rendered-grid-lines"),
  fps: document.getElementById("render-fps"),
  time: document.getElementById("render-time"),
});

function getObjectAtPoint(point, width, height) {
  const candidates = objectModel.getObjects().sort((a, b) => comparePainterOrder(a, b)).reverse();
  for (const object of candidates) {
    const definition = objectModel.getDefinition(object.definitionId);
    if (isPointOnCubeObject(point, width, height, object, definition, { getTileHeight: getTileHeightAt })) {
      return object;
    }
  }
  return null;
}

const camera = createCamera();
cameraModeDropdown?.addEventListener("click", (event) => {
  event.stopPropagation();
  const trigger = cameraModeDropdown.querySelector(".dropdown-trigger");
  const option = event.target.closest?.(".dropdown-option");
  if (option) {
    cameraFollowMode = option.dataset.value === "Follow object";
    cameraModeDropdown.querySelectorAll(".dropdown-option").forEach((item) => item.classList.toggle("is-selected", item === option));
    cameraModeDropdown.querySelector(".dropdown-label").textContent = option.dataset.value;
    cameraModeDropdown.classList.remove("is-open");
    trigger.setAttribute("aria-expanded", "false");
    requestRender();
    return;
  }
  const open = cameraModeDropdown.classList.toggle("is-open");
  trigger.setAttribute("aria-expanded", String(open));
});
document.addEventListener("click", () => {
  if (!cameraModeDropdown) return;
  cameraModeDropdown.classList.remove("is-open");
  cameraModeDropdown.querySelector(".dropdown-trigger")?.setAttribute("aria-expanded", "false");
});
const sandbox = createSandbox();
let requestRender = () => {};
const undoButton = document.getElementById("undo-action");
const redoButton = document.getElementById("redo-action");
const history = [];
const redoHistory = [];
let applyingHistory = false;
function syncHistoryButtons() {
  if (undoButton) undoButton.disabled = history.length === 0;
  if (redoButton) redoButton.disabled = redoHistory.length === 0;
}
function recordCommand(command) {
  if (applyingHistory) return;
  history.push(command);
  if (history.length > 500) history.shift();
  redoHistory.length = 0;
  syncHistoryButtons();
}
function resetEditorHistory() {
  history.length = 0;
  redoHistory.length = 0;
  syncHistoryButtons();
}
function rotateHistoryCoordinates(direction) {
  const remap = (tile) => {
    const col = direction === "left" ? -tile.row : tile.row;
    const row = direction === "left" ? tile.col : -tile.col;
    return { ...tile, col: col === 0 ? 0 : col, row: row === 0 ? 0 : row };
  };
  for (const command of [...history, ...redoHistory]) {
    if (command.type === "elevation") command.changes = command.changes.map((change) => {
      const rotated = remap(change);
      return { ...change, col: rotated.col, row: rotated.row };
    });
    else if (command.type === "resize") command.removedTiles = command.removedTiles.map(remap);
    else if (command.type === "object-add") command.object = remap(command.object);
    if (command.type === "resize" && command.removedObjects) {
      command.removedObjects = command.removedObjects.map(remap);
    }
  }
}
function applyHistoryCommand(command, reverse) {
  applyingHistory = true;
  if (command.type === "elevation") {
    const updates = command.changes.map((change) => ({ ...change, height: reverse ? change.before : change.after }));
    for (const update of updates) elevationModel.setHeightAt(update.col, update.row, update.height);
    selection.setHeightsAt(updates);
    panel.showActive(selection.getTiles());
    updateElevationReadout();
    syncObjectsPanel();
  } else if (command.type === "resize") {
    const size = reverse ? command.beforeSize : command.afterSize;
    sizeInput.value = String(size);
    sizeInput.dispatchEvent(new Event("input", { bubbles: true }));
    if (reverse) {
      for (const tile of command.removedTiles) elevationModel.setHeightAt(tile.col, tile.row, tile.height);
      for (const object of command.removedObjects ?? []) objectModel.restore(object);
    }
    syncObjectsPanel();

  } else if (command.type === "object-add") {
    if (reverse) objectModel.remove(command.object.id);
    else objectModel.restore(command.object);
    syncObjectsPanel();

  }
  applyingHistory = false;
  cachedGridSize = null;
  interaction.refreshHover();
  requestRender();
}
function undo() { const command = history.pop(); if (!command) return; applyHistoryCommand(command, true); redoHistory.push(command); syncHistoryButtons(); }
function redo() { const command = redoHistory.pop(); if (!command) return; applyHistoryCommand(command, false); history.push(command); syncHistoryButtons(); }
undoButton?.addEventListener("click", undo);
redoButton?.addEventListener("click", redo);

const interaction = attachTileInteraction(canvas, {
  getCanvasSize: getSize,
  getGridSize: inspector.getGridSize,
  camera,
  getMultiSelect: () => activeTool === "tile",
  getTileHeight: getTileHeightAt,
  getMaxElevation: elevationModel.getMaxHeight,
  getObjectAtPoint,
  onObjectSelect: setActiveObject,
  onEmptyObjectClick(tile) {
    if (!tile || objectModel.hasAt(tile.col, tile.row)) return;
    const object = objectModel.addCubeAt(tile.col, tile.row);
    if (!object) return;
    activeObjectId = object.id;
    syncObjectsPanel();
    recordCommand({ type: "object-add", object });
    requestRender();
  },
  selection,
  onHover(tile) {
    panel.showHover(tile);
    requestRender();
  },
  onSelectionChange(tiles) {
    panel.showActive(tiles);
    activeObjectId = null;
    syncObjectsPanel();

    updateElevationReadout();
    requestRender();
  },
});

function updateSelectionMode(tool = activeTool) {
  activeTool = tool === "tile" ? "tile" : "object";
  const tileActive = activeTool === "tile";
  tileToolButton?.classList.toggle("is-active", tileActive);
  tileToolButton?.setAttribute("aria-pressed", String(tileActive));
  objectToolButton?.classList.toggle("is-active", !tileActive);
  objectToolButton?.setAttribute("aria-pressed", String(!tileActive));
  canvas.style.cursor = tileActive ? "crosshair" : "";
  if (!tileActive) {
    selection.clear();
    panel.showActive(selection.getTiles());
    activeObjectId = null;
    syncObjectsPanel();
  }

  interaction.refreshHover();
  updateElevationReadout();
  requestRender();
}

function updateElevationReadout() {
  const tiles = selection.getTiles();
  if (tiles.length === 0) {
    if (elevationValue) elevationValue.textContent = "";
    return;
  }
  const levels = tiles.map((tile) => tile.height ?? 0);
  const level = levels.length && levels.every((value) => value === levels[0]) ? levels[0] : null;
  if (elevationValue) elevationValue.textContent = level === null
    ? "Campuran"
    : String(level);
}

function changeSelectedElevation(delta) {
  const tiles = selection.getTiles();
  if (!tiles.length) return;
  const updates = [];
  for (const tile of tiles) {
    const before = elevationModel.getHeightAt(tile.col, tile.row);
    const height = Math.min(MAX_ELEVATION, Math.max(0, before + delta));
    if (height === before) continue;
    elevationModel.setHeightAt(tile.col, tile.row, height);
    updates.push({ col: tile.col, row: tile.row, height });
  }
  if (!updates.length) return;
  selection.setHeightsAt(updates);
  recordCommand({ type: "elevation", changes: updates.map(({ col, row, height }) => ({ col, row, before: height - delta, after: height })) });
  const active = selection.getTiles();
  panel.showActive(active);
  updateElevationReadout();
  interaction.refreshHover();
  requestRender();
}

document.getElementById("elevation-dec")?.addEventListener("click", () => changeSelectedElevation(-1));
document.getElementById("elevation-inc")?.addEventListener("click", () => changeSelectedElevation(1));
updateElevationReadout();

document.getElementById("save-json")?.addEventListener("click", () => {
  const requestedName = window.prompt?.("Nama berkas JSON:", "isoplay-world");
  if (requestedName === null || requestedName === undefined) return;
  const baseName = requestedName.trim().replace(/[<>:\"/\\|?*\u0000-\u001f]/g, "-").replace(/\.json$/i, "");
  if (!baseName) return;
  const gridSize = inspector.getGridSize();
  const center = (gridSize - 1) / 2;
  const tiles = [];
  for (let row = -center; row <= center; row += 1) {
    for (let col = -center; col <= center; col += 1) {
      const height = elevationModel.getHeightAt(col, row);
      if (height > 0) tiles.push({ col, row, height });
    }
  }
  const data = {
    format: "isoplay-world",
    version: 1,
    gridSize,
    elevationStepPx: elevationStep,
    axisOrientation: planeOrientation,
    tiles,
    objects: objectModel.getObjects().map(({ id, definitionId, col, row }) => ({
      id, definitionId, col, row,
    })),
  };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${baseName}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
});

const importJsonButton = document.getElementById("import-json");
const importJsonFile = document.getElementById("import-json-file");
importJsonButton?.addEventListener("click", () => importJsonFile?.click());
importJsonFile?.addEventListener("change", async () => {
  const file = importJsonFile.files?.[0];
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    if (data.format !== "isoplay-world" || data.version !== 1
      || !Number.isInteger(data.gridSize) || data.gridSize < 9 || data.gridSize > 301
      || data.gridSize % 2 === 0 || !Array.isArray(data.tiles)
      || (data.objects !== undefined && !Array.isArray(data.objects))
      || (data.axisOrientation !== undefined
        && (!Number.isInteger(data.axisOrientation) || data.axisOrientation < 0 || data.axisOrientation > 3))) {
      throw new Error("Format JSON Isoplay tidak valid");
    }
    const center = (data.gridSize - 1) / 2;
    const nextElevations = new Uint8Array(data.gridSize * data.gridSize);
    for (const tile of data.tiles) {
      if (!Number.isInteger(tile.col) || !Number.isInteger(tile.row)
        || Math.abs(tile.col) > center || Math.abs(tile.row) > center
        || !Number.isSafeInteger(tile.height) || tile.height < 0 || tile.height > MAX_ELEVATION) {
        throw new Error("Data elevasi tile tidak valid");
      }
      nextElevations[(tile.row + center) * data.gridSize + tile.col + center] = tile.height;
    }
    const nextObjects = (data.objects ?? []).map((object) => ({
      id: object?.id,
      definitionId: object?.definitionId,
      col: object?.col,
      row: object?.row,
    }));
    const objectIds = new Set();
    const objectCells = new Set();
    for (const object of nextObjects) {
      const cell = `${object.col},${object.row}`;
      if (typeof object.id !== "string" || object.id.length === 0 || objectIds.has(object.id)
        || object.definitionId !== "cube" || !Number.isInteger(object.col) || !Number.isInteger(object.row)
        || Math.abs(object.col) > center || Math.abs(object.row) > center || objectCells.has(cell)) {
        throw new Error("Data objek tidak valid");
      }
      objectIds.add(object.id);
      objectCells.add(cell);
    }
    elevationModel.replaceHeights(data.gridSize, nextElevations);
    objectModel.clear();
    for (const object of nextObjects) objectModel.restore(object);
    activeObjectId = null;
    syncObjectsPanel();

    planeOrientation = data.axisOrientation ?? 0;
    sizeInput.value = String(data.gridSize);
    applyingHistory = true;
    sizeInput.dispatchEvent(new Event("input", { bubbles: true }));
    applyingHistory = false;
    selection.clear();

    panel.showActive(selection.getTiles());
    updateElevationReadout();
    resetEditorHistory();
    cachedGridSize = null;
    interaction.refreshHover();
    requestRender();
  } catch (error) {
    window.alert?.(`Gagal mengimpor JSON: ${error.message}`);
  } finally {
    importJsonFile.value = "";
  }
});

tileToolButton?.addEventListener("click", () => updateSelectionMode("tile"));
objectToolButton?.addEventListener("click", () => updateSelectionMode("object"));
updateSelectionMode("object");


attachCameraControls(canvas, {
  camera,
  getCanvasSize: getSize,
  onRotate(direction) {
    rotatePlane(direction);
  },
  onChange() {
    interaction.refreshHover();
    requestRender();
  },
  getDefaultCursor: () => activeTool === "tile" ? "crosshair" : "",
});

resetCameraButton?.addEventListener("click", () => {
  camera.reset();
  while (planeOrientation !== 0) rotatePlane("right", false);
  panel.showActive(selection.getTiles());
  interaction.refreshHover();
  requestRender();
});

function rotatePlane(direction, render = true) {
  if (!elevationModel.rotate(direction)) return;
  selection.rotate(direction);
  objectModel.rotate(direction);
  syncObjectsPanel();
  rotateHistoryCoordinates(direction);
  planeOrientation = (planeOrientation + (direction === "left" ? 1 : 3)) % 4;
  panel.showActive(selection.getTiles());

  cachedGridSize = null;
  interaction.refreshHover();
  if (render) requestRender();
}

document.getElementById("rotate-clockwise")?.addEventListener("click", () => rotatePlane("right"));
let cachedGridSize = null;
let gridTiles = [];
let boardGeometry = null;
let visibleTileCountKey = null;
let visibleTileCount = 0;

function getVisibleGridTileCount(gridSize, bounds) {
  const key = JSON.stringify([
    gridSize, bounds.minCol, bounds.maxCol, bounds.minRow, bounds.maxRow,
    bounds.width, bounds.height, bounds.zoom, bounds.offsetX, bounds.offsetY,
  ]);
  if (key !== visibleTileCountKey) {
    visibleTileCount = countVisibleGridTiles(gridSize, gridSize, bounds);
    visibleTileCountKey = key;
  }
  return visibleTileCount;
}

function comparePainterOrder(a, b) {
  return (a.col + a.row) - (b.col + b.row)
    || (a.col - a.row) - (b.col - b.row);
}

function drawRaisedScene(
  context,
  width,
  height,
  elevatedTiles,
  objects,
  selectedTiles,
  hoveredTile,
  bounds,
  strokeScale,
  showGrid
) {
  const events = elevatedTiles.map((tile) => ({ kind: "column", item: tile, layer: 0 }));
  for (const object of objects) {
    const definition = objectModel.getDefinition(object.definitionId);
    if (!definition) continue;
    const tileHeight = getTileHeightAt(object.col, object.row);
    if (!isTileInBounds({ ...object, height: tileHeight + definition.heightLevels }, bounds)) continue;
    events.push({ kind: "object", item: object, definition, layer: 1 });
  }
  const overlays = [];
  for (const tile of selectedTiles) {
    overlays.push({
      tile,
      fillColor: "rgba(153, 132, 194, 0.5)",
      strokeColor: "rgba(211, 198, 255, 0.5)",
    });
  }
  if (hoveredTile) {
    overlays.push({
      tile: hoveredTile,
      fillColor: "rgba(189, 121, 82, 0.5)",
      strokeColor: "rgba(255, 184, 138, 0.5)",
    });
  }
  for (const overlay of overlays) {
    events.push({ kind: "overlay", item: overlay.tile, overlay, layer: 2 });
  }
  events.sort((a, b) => comparePainterOrder(a.item, b.item) || a.layer - b.layer);

  let rendered = 0;
  const columnStyle = {
    bounds,
    strokeColor: showGrid ? "#4c4c4c" : null,
    strokeWidth: strokeScale,
    getTileHeight: getTileHeightAt,
  };
  let batchStyle = null;
  const flushOverlays = () => {
    if (batchStyle === null) return;
    context.fillStyle = batchStyle.fillColor;
    context.fill();
    context.strokeStyle = batchStyle.strokeColor;
    context.lineWidth = 2 * strokeScale;
    context.stroke();
    batchStyle = null;
  };
  for (const event of events) {
    if (event.kind === "column") {
      flushOverlays();
      rendered += drawTileColumn(context, width, height, event.item, columnStyle);
      continue;
    }
    if (event.kind === "object") {
      flushOverlays();
      drawCubeObject(context, width, height, event.item, event.definition, {
        getTileHeight: getTileHeightAt,
        strokeWidth: strokeScale,
      });
      continue;
    }
    const overlay = event.overlay;
    if (isTileInBounds(overlay.tile, bounds)) {
      if (batchStyle !== null && batchStyle.fillColor !== overlay.fillColor) flushOverlays();
      if (batchStyle === null) {
        context.beginPath();
        batchStyle = overlay;
      }
      const position = gridToScreen(overlay.tile.col, overlay.tile.row);
      const centerX = width / 2 + position.x;
      const centerY = height / 2 + position.y - (overlay.tile.height ?? 0) * elevationStep;
      context.moveTo(centerX, centerY - tileH / 2);
      context.lineTo(centerX + tileW / 2, centerY);
      context.lineTo(centerX, centerY + tileH / 2);
      context.lineTo(centerX - tileW / 2, centerY);
      context.closePath();
      rendered += 1;
    }
  }
  flushOverlays();
  return rendered;
}

function updateCameraFollow() {
  if (!cameraFollowMode) return;
  const object = objectModel.getObjects().find((candidate) => candidate.id === activeObjectId);
  if (!object) return;
  const position = gridToScreen(object.col, object.row);
  const zoom = camera.getState().zoom;
  const nextX = -position.x * zoom;
  const nextY = -(position.y - getTileHeightAt(object.col, object.row) * elevationStep) * zoom;
  const state = camera.getState();
  const dx = nextX - state.offsetX;
  const dy = nextY - state.offsetY;
  if (Math.abs(dx) < 0.1 && Math.abs(dy) < 0.1) return;
  camera.panBy(dx, dy);
  interaction.refreshHover();
}

function renderFrame(dt) {
  if (sandbox.isActive()) sandbox.update(dt);
  updateCameraFollow();
  const renderStartedAt = performance.now();
  const { width, height } = getSize();
  const gridSize = inspector.getGridSize();
  const showGrid = inspector.getShowGrid();
  if (gridSize !== cachedGridSize) elevationModel.resize(gridSize);
  const visibleBounds = getVisibleTileBounds(camera, width, height);
  const maxElevation = elevationModel.getMaxHeight();
  visibleBounds.maxCol += maxElevation / 4;
  visibleBounds.maxRow += maxElevation / 4;
  const strokeScale = 1 / camera.getState().zoom;
  if (gridSize !== cachedGridSize) {
    cachedGridSize = gridSize;
    gridTiles = createGridTiles(gridSize);
    elevationModel.bindTiles(gridTiles);
    boardGeometry = typeof globalThis.Path2D === "function" ? createBoardGeometry(gridSize) : null;
    if (selection.retainWithinGrid(gridSize)) {
      panel.showActive(selection.getTiles());

    }
  }

  context.clearRect(0, 0, width, height);
  context.save();
  camera.applyToContext(context, width, height);
  let renderedTiles;
  let visibleTiles;
  const hoveredTile = interaction.getHoveredTile();
  const hoveredTileIsSelected = selection.has(hoveredTile);
  let renderedGridLines = 0;
  const objects = objectModel.getObjects();
  if (boardGeometry !== null) {
    drawBoard(context, width, height, boardGeometry, {
      fillColor: "#383838",
      strokeColor: showGrid ? "#4c4c4c" : null,
      strokeWidth: strokeScale,
    });
    renderedTiles = gridTiles.length;
    visibleTiles = getVisibleGridTileCount(gridSize, visibleBounds);
    renderedGridLines = showGrid ? boardGeometry.lineCount : 0;
    drawGrid(context, width, height, gridSize, gridSize, {
      showAxes: inspector.getShowAxes(),
      showGrid: false,
      strokeScale,
      axisRotation: planeOrientation,
    });
  } else {
    renderedTiles = drawTiles(context, width, height, gridTiles, {
      alreadySorted: true,
      bounds: visibleBounds,
      strokeColor: showGrid ? "#4c4c4c" : null,
      strokeWidth: strokeScale,
      getTileHeight: getTileHeightAt,
      onAfterTile: (tile) => {
        const object = objects.find((candidate) => candidate.col === tile.col && candidate.row === tile.row);
        const definition = object && objectModel.getDefinition(object.definitionId);
        if (!object || !definition
          || !isTileInBounds({ ...object, height: getTileHeightAt(object.col, object.row) + definition.heightLevels }, visibleBounds)) return null;
        return () => drawCubeObject(context, width, height, object, definition, {
          getTileHeight: getTileHeightAt,
          strokeWidth: strokeScale,
        });
      },
    });
    visibleTiles = renderedTiles;
    renderedGridLines = showGrid ? renderedTiles * 4 : 0;
    drawGrid(context, width, height, gridSize, gridSize, {
      showAxes: inspector.getShowAxes(),
      showGrid: false,
      strokeScale,
      axisRotation: planeOrientation,
    });
  }

  const elevatedTiles = elevationModel.getElevatedTiles();
  if (boardGeometry !== null && (elevatedTiles.length > 0 || objects.length > 0)) {
    renderedTiles += drawRaisedScene(
      context,
      width,
      height,
      elevatedTiles,
      objects,
      selection.values(),
      activeTool === "tile" && !hoveredTileIsSelected ? hoveredTile : null,
      visibleBounds,
      strokeScale,
      showGrid
    );
  } else {
    if (activeTool === "tile" && hoveredTile && !hoveredTileIsSelected) {
      const position = gridToScreen(hoveredTile.col, hoveredTile.row);
      drawTile(
        context,
        width / 2 + position.x,
        height / 2 + position.y - (hoveredTile.height ?? 0) * elevationStep,
        "rgba(189, 121, 82, 0.5)",
        "rgba(255, 184, 138, 0.5)",
        2 * strokeScale
      );
      renderedTiles += 1;
    }

    if (selection.hasUniformHeight()) {
      const selectionStyle = {
        fillColor: "rgba(153, 132, 194, 0.5)",
        strokeColor: "rgba(211, 198, 255, 0.5)",
        strokeWidth: 2 * strokeScale,
      };
      if (typeof globalThis.Path2D === "function") {
        const geometry = selectionGeometryCache.get(
          selection.getRevision(), width, height, selection.values()
        );
        renderedTiles += drawCachedTileBatch(context, geometry, {
          ...selectionStyle,
          originX: width / 2,
          originY: height / 2,
        });
      } else {
        renderedTiles += drawTileBatch(context, width, height, selection.values(), {
          bounds: visibleBounds,
          ...selectionStyle,
        });
      }
    } else {
      for (const tile of selection.values()) {
        if (!isTileInBounds(tile, visibleBounds)) continue;
        const position = gridToScreen(tile.col, tile.row);
        drawTile(
          context,
          width / 2 + position.x,
          height / 2 + position.y - (tile.height ?? 0) * elevationStep,
          "rgba(153, 132, 194, 0.5)",
          "rgba(211, 198, 255, 0.5)",
          2 * strokeScale
        );
        renderedTiles += 1;
      }
    }
  }

  if (activeTool === "object" && hoveredTile
    && !objectModel.hasAt(hoveredTile.col, hoveredTile.row)) {
    drawCubeObjectPreview(context, width, height, hoveredTile, objectModel.getDefinition("cube"), {
      getTileHeight: getTileHeightAt,
      strokeWidth: strokeScale,
    });
  }

  const activeObject = objects.find((object) => object.id === activeObjectId);
  const activeDefinition = activeObject && objectModel.getDefinition(activeObject.definitionId);
  if (activeObject && activeDefinition
    && isTileInBounds({
      ...activeObject,
      height: getTileHeightAt(activeObject.col, activeObject.row) + activeDefinition.heightLevels,
    }, visibleBounds)) {
    drawCubeObjectSelection(context, width, height, activeObject, activeDefinition, {
      getTileHeight: getTileHeightAt,
      strokeWidth: strokeScale,
      name: getObjectDisplayName(activeObject),
    });
  }

  context.restore();

  renderStats.record({
    tiles: renderedTiles,
    visibleTiles,
    gridLines: renderedGridLines,
    renderMs: performance.now() - renderStartedAt,
  });
}

const scheduler = createRenderScheduler(renderFrame);
requestRender = scheduler.invalidate;
function updateExecutionMode() {
  if (sandboxModeInput?.checked) {
    sandbox.start();
    scheduler.setContinuous(true);
  } else {
    sandbox.stop();
    scheduler.setContinuous(false);
    requestRender();
  }
}

sandboxModeInput?.addEventListener("change", updateExecutionMode);
sizeInput.addEventListener("input", requestRender);
sizeInput.addEventListener("input", () => {
  const nextSize = inspector.getGridSize();
  if (nextSize === editorGridSize) return;
  const previousSize = editorGridSize;
  const nextCenter = (nextSize - 1) / 2;
  const previousCenter = (previousSize - 1) / 2;
  const removedTiles = [];
  const removedObjects = objectModel.retainWithinGrid(nextSize);
  syncObjectsPanel();
  if (nextSize < previousSize) {
    for (let row = -previousCenter; row <= previousCenter; row++) {
      for (let col = -previousCenter; col <= previousCenter; col++) {
        if (Math.abs(col) <= nextCenter && Math.abs(row) <= nextCenter) continue;
        const height = elevationModel.getHeightAt(col, row);
        if (height > 0) removedTiles.push({ col, row, height });
      }
    }
  }
  elevationModel.resize(nextSize);

  editorGridSize = nextSize;
  if (!applyingHistory) recordCommand({ type: "resize", beforeSize: previousSize, afterSize: nextSize, removedTiles, removedObjects });
});
document.addEventListener("keydown", (event) => {
  const target = event.target;
  const editing = target instanceof HTMLElement
    && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));
  if (editing) return;
  if (event.ctrlKey || event.metaKey) {
    if (event.key.toLowerCase() === "z") {
      event.preventDefault();
      if (event.shiftKey) redo(); else undo();
    } else if (event.key.toLowerCase() === "y") {
      event.preventDefault();
      redo();
    }
    return;
  }
  if (event.key === "ArrowUp" || event.key === "ArrowDown") {
    event.preventDefault();
    changeSelectedElevation(event.key === "ArrowUp" ? 1 : -1);
  }
});
sizeInput.addEventListener("change", requestRender);
axesInput?.addEventListener("change", requestRender);
gridInput?.addEventListener("change", requestRender);

function resizeCanvas() {
  resize();
  interaction.refreshHover();
  requestRender();
}

preventBrowserZoom();
window.addEventListener("resize", resizeCanvas);
window.addEventListener("orientationchange", resizeCanvas);
window.addEventListener("focus", requestRender);
window.addEventListener("pageshow", requestRender);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) requestRender();
});
canvas.addEventListener("contextrestored", requestRender);
resizeCanvas();
