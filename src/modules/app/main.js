import { createCanvas } from "../core/canvas.js";
import { attachCameraControls, createCamera } from "../core/camera.js?v=camera-1";
import { createRenderScheduler } from "../rendering/animation.js?v=render-2";
import { preventBrowserZoom } from "../controls/browser-controls.js";
import {
  createBoardGeometry,
  drawBoard,
  drawGrid,
  drawTileColumn,
  drawTiles,
  countVisibleGridTiles,
  getVisibleTileBounds,
  isTileInBounds,
  drawWorldAxes,
} from "../rendering/renderer.js?v=render-8";
import { elevationStep, gridToScreen, MAX_ELEVATION, tileH, tileW } from "../core/isometric.js";
import { createInspector } from "../controls/inspector.js?v=camera-1";
import { createRenderStats } from "../rendering/render-stats.js?v=stats-1";
import { createGridTiles } from "../models/grid-model.js";
import { createElevationModel } from "../models/elevation-model.js?v=audit-1";
import { createObjectModel } from "../models/object-model.js?types-1";
import { createSelectionModel } from "../models/selection-model.js";
import {
  drawCubeObject,
  drawCubeObjectWireframe,
  drawCubeObjectSelection,
  isPointOnCubeObject,
} from "../rendering/object-renderer.js?v=object-wireframe-2";
import { attachTileInteraction, getTileAtPoint } from "../interaction/tile-interaction.js?v=camera-6";
import { createTileInfoPanel } from "../controls/tile-info-panel.js";
import { createSandbox } from "../models/sandbox.js";
import { attachInspectorControls } from "../controls/ui-controls.js";

const canvas = document.getElementById("canvas");
const { context, getSize, resize } = createCanvas(canvas);
const sizeInput = document.getElementById("grid-size");
const sizeValue = document.getElementById("grid-size-value");
const axisModeDropdown = document.getElementById("axis-mode");
const gridInput = document.getElementById("show-grid");
const tileToolButton = document.getElementById("tile-tool");
const platformToolButton = document.getElementById("platform-tool");
const objectToolButton = document.getElementById("object-tool");
const sandboxModeInput = document.getElementById("sandbox-mode");
const resetCameraButton = document.getElementById("reset-camera");
const inspector = createInspector(sizeInput, sizeValue, null, gridInput, null);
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
const objectTypeDropdown = document.getElementById("object-type");
const objectThicknessValue = document.getElementById("object-thickness-value");
const objectThicknessDec = document.getElementById("object-thickness-dec");
const objectThicknessInc = document.getElementById("object-thickness-inc");
const cameraModeDropdown = document.getElementById("camera-mode");
let activeObjectId = null;
let activeTool = "neutral";
let cameraFollowMode = false;
let axisMode = "plane";
let activeJump = null;
let newObjectType = "default";
function getObjectDisplayName(object) {
  const match = object?.id?.match(/(\d+)$/);
  return match ? `Object ${match[1].padStart(2, "0")}` : "Object";
}
function syncObjectDetails(object) {
  if (!objectDetails) return;
  objectDetails.replaceChildren();
  const section = objectDetails.closest(".object-details-section");
  if (section) section.hidden = !object;
  if (!object) return;
  const definition = objectModel.getDefinition(object.definitionId, object.type);
  const rows = [
    ["Name", getObjectDisplayName(object)],
    ["Type", object.type === "actor" ? "Actor" : "Default"],
    ["Coordinates", `(${object.col}, ${object.row})`],
    ["Support level", String(getTileHeightAt(object.col, object.row))],
    ["Thickness level", String(object.thickness ?? definition?.heightLevels ?? 0)],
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
  if (activeObjectId && !objects.some((object) => object.id === activeObjectId)) {
    activeObjectId = null;
    clearActiveJump();
  }
  objectsList.replaceChildren();
  if (objects.length === 0) {
    const empty = document.createElement("p");
    empty.className = "objects-empty";
    empty.textContent = "Belum ada objek";
    objectsList.append(empty);
    if (objectThicknessValue) objectThicknessValue.textContent = "4";
    if (objectThicknessDec) objectThicknessDec.disabled = true;
    if (objectThicknessInc) objectThicknessInc.disabled = true;
    syncObjectDetails(null);
    syncObjectTypeDropdown(null);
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
  if (objectThicknessValue) objectThicknessValue.textContent = String(active?.thickness ?? 4);
  if (objectThicknessDec) objectThicknessDec.disabled = !active || active.thickness <= 1;
  if (objectThicknessInc) objectThicknessInc.disabled = !active || active.thickness >= 255;
  syncObjectTypeDropdown(active);
  syncObjectDetails(active);
}
function syncObjectTypeDropdown(object) {
  if (object) newObjectType = object.type === "actor" ? "actor" : "default";
  const value = object?.type === "actor" ? "actor" : newObjectType;
  const label = value === "actor" ? "Actor" : "Default";
  const dropdownLabel = objectTypeDropdown?.querySelector(".dropdown-label");
  if (dropdownLabel) dropdownLabel.textContent = label;
  objectTypeDropdown?.querySelectorAll(".dropdown-option").forEach((option) => {
    option.classList.toggle("is-selected", option.dataset.value === value);
  });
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
  clearActiveJump();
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
objectTypeDropdown?.addEventListener("click", (event) => {
  event.stopPropagation();
  const trigger = objectTypeDropdown.querySelector(".dropdown-trigger");
  const option = event.target.closest?.(".dropdown-option");
  if (!option) {
    const open = objectTypeDropdown.classList.toggle("is-open");
    trigger?.setAttribute("aria-expanded", String(open));
    return;
  }

  const type = option.dataset.value === "actor" ? "actor" : "default";
  newObjectType = type;
  const active = objectModel.getObjects().find((object) => object.id === activeObjectId);
  if (active && active.type !== type) {
    const before = active.type;
    clearActiveJump();
    objectModel.setType(active.id, type);
    recordCommand({ type: "object-type", objectId: active.id, before, after: type });
  }
  objectTypeDropdown.classList.remove("is-open");
  trigger?.setAttribute("aria-expanded", "false");
  syncObjectsPanel();
  requestRender();
});
function changeActiveObjectThickness(delta) {
  const object = objectModel.getObjects().find((candidate) => candidate.id === activeObjectId);
  if (!object) return;
  const before = object.thickness ?? 4;
  const after = Math.max(1, Math.min(255, before + delta));
  if (after === before || !objectModel.setThickness(object.id, after)) return;
  recordCommand({ type: "object-thickness", objectId: object.id, before, after });
  syncObjectsPanel();
  requestRender();
}
objectThicknessDec?.addEventListener("click", () => changeActiveObjectThickness(-1));
objectThicknessInc?.addEventListener("click", () => changeActiveObjectThickness(1));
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
  const hitTile = getTileAtPoint(
    point,
    width,
    height,
    inspector.getGridSize(),
    getTileHeightAt,
    elevationModel.getMaxHeight()
  );
  const candidates = objectModel.getObjects().sort((a, b) => comparePainterOrder(a, b)).reverse();
  for (const object of candidates) {
    const definition = objectModel.getDefinition(object.definitionId, object.type);
    if (isPointOnCubeObject(point, width, height, object, definition, {
      getTileHeight: (col, row) => getObjectTileHeight(object, col, row),
    })) {
      // Terrain only hides the object when it is later in the same painter order
      // used by drawRaisedScene. A taller tile behind the object must not block selection.
      if (hitTile && comparePainterOrder(hitTile, object) > 0) return null;
      return object;
    }
  }
  return null;
}

const camera = createCamera();
axisModeDropdown?.addEventListener("click", (event) => {
  event.stopPropagation();
  const trigger = axisModeDropdown.querySelector(".dropdown-trigger");
  const option = event.target.closest?.(".dropdown-option");
  if (option) {
    axisMode = ["plane", "world", "none"].includes(option.dataset.value)
      ? option.dataset.value
      : "none";
    axisModeDropdown.querySelectorAll(".dropdown-option").forEach((item) => item.classList.toggle("is-selected", item === option));
    axisModeDropdown.querySelector(".dropdown-label").textContent = option.textContent;
    axisModeDropdown.classList.remove("is-open");
    trigger.setAttribute("aria-expanded", "false");
    requestRender();
    return;
  }
  const open = axisModeDropdown.classList.toggle("is-open");
  trigger.setAttribute("aria-expanded", String(open));
});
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
  for (const dropdown of [cameraModeDropdown, axisModeDropdown, objectTypeDropdown]) {
    dropdown?.classList.remove("is-open");
    dropdown?.querySelector(".dropdown-trigger")?.setAttribute("aria-expanded", "false");
  }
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
    else if (command.type === "object-move") {
      command.from = remap(command.from);
      command.to = remap(command.to);
    }
    if (command.type === "resize" && command.removedObjects) {
      command.removedObjects = command.removedObjects.map(remap);
    }
  }
}
function applyHistoryCommand(command, reverse) {
  clearActiveJump();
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

  } else if (command.type === "object-move") {
    const destination = reverse ? command.from : command.to;
    objectModel.move(command.objectId, destination.col, destination.row);
    syncObjectsPanel();

  } else if (command.type === "object-type") {
    objectModel.setType(command.objectId, reverse ? command.before : command.after);
    syncObjectsPanel();

  } else if (command.type === "object-thickness") {
    objectModel.setThickness(command.objectId, reverse ? command.before : command.after);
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
  getPointerMode: () => activeTool,
  getTileHeight: getTileHeightAt,
  getMaxElevation: elevationModel.getMaxHeight,
  getObjectAtPoint,
  onObjectSelect: setActiveObject,
  onEmptyObjectClick(tile) {
    if (!tile || objectModel.hasAt(tile.col, tile.row)) return;
    const object = objectModel.addCubeAt(tile.col, tile.row, newObjectType);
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
  activeTool = ["tile", "platform", "object", "neutral"].includes(tool) ? tool : "neutral";
  const tileActive = activeTool === "tile";
  const platformActive = activeTool === "platform";
  const objectActive = activeTool === "object";
  tileToolButton?.classList.toggle("is-active", tileActive);
  tileToolButton?.setAttribute("aria-pressed", String(tileActive));
  platformToolButton?.classList.toggle("is-active", platformActive);
  platformToolButton?.setAttribute("aria-pressed", String(platformActive));
  objectToolButton?.classList.toggle("is-active", objectActive);
  objectToolButton?.setAttribute("aria-pressed", String(objectActive));
  canvas.style.cursor = tileActive || platformActive ? "crosshair" : "";
  if (activeTool !== "tile") {
    selection.clear();
    panel.showActive(selection.getTiles());
    updateElevationReadout();
  }
  if (tileActive) {
    activeObjectId = null;
    syncObjectsPanel();
  }

  interaction.refreshHover();
  updateElevationReadout();
  requestRender();
}

function moveActiveObject(deltaCol, deltaRow) {
  if (!activeObjectId) return false;
  const object = objectModel.getObjects().find((candidate) => candidate.id === activeObjectId);
  if (!object) return false;

  const col = object.col + deltaCol;
  const row = object.row + deltaRow;
  const center = (inspector.getGridSize() - 1) / 2;
  if (Math.abs(col) > center || Math.abs(row) > center) return false;
  if (objectModel.hasAt(col, row)) return false;
  const currentSupportLevel = getTileHeightAt(object.col, object.row);
  const supportLevel = getTileHeightAt(col, row);
  if (activeJump?.objectId === object.id) {
    if (supportLevel > activeJump.airborneSupport) return false;
  } else if (Math.abs(supportLevel - currentSupportLevel) > 2) {
    return false;
  }
  const from = { col: object.col, row: object.row };
  if (!objectModel.move(object.id, col, row)) return false;
  recordCommand({ type: "object-move", objectId: object.id, from, to: { col, row } });
  syncObjectsPanel();
  interaction.refreshHover();
  requestRender();
  return true;
}

function getObjectTileHeight(object, col, row) {
  if (activeJump?.objectId === object.id && col === object.col && row === object.row) {
    return activeJump.airborneSupport;
  }
  return getTileHeightAt(col, row);
}

function clearActiveJump() {
  if (!activeJump) return;
  window.clearTimeout(activeJump.timeoutId);
  activeJump = null;
}

function startActiveJump() {
  if (!activeObjectId || activeTool === "tile" || activeJump) return;
  const object = objectModel.getObjects().find((candidate) => candidate.id === activeObjectId);
  if (!object || object.type !== "actor") return;
  activeJump = {
    objectId: object.id,
    airborneSupport: getTileHeightAt(object.col, object.row) + 3,
    timeoutId: window.setTimeout(() => {
      activeJump = null;
      requestRender();
    }, 700),
  };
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
document.querySelectorAll?.(".stepper:not(#size-stepper)")?.forEach((stepper) => {
  stepper.addEventListener("wheel", (event) => {
    event.preventDefault();
    const buttons = stepper.querySelectorAll(".stepper-btn");
    const button = buttons[event.deltaY < 0 ? buttons.length - 1 : 0];
    if (button && !button.disabled) button.click();
  }, { passive: false });
});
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
    objects: objectModel.getObjects().map(({ id, definitionId, type, thickness, col, row }) => ({
      id, definitionId, type, thickness, col, row,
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
    const importedTileCoordinates = new Set();
    for (const tile of data.tiles) {
      if (!Number.isInteger(tile.col) || !Number.isInteger(tile.row)
        || Math.abs(tile.col) > center || Math.abs(tile.row) > center
        || !Number.isSafeInteger(tile.height) || tile.height < 0 || tile.height > MAX_ELEVATION) {
        throw new Error("Data elevasi tile tidak valid");
      }
      const coordinate = `${tile.col},${tile.row}`;
      if (importedTileCoordinates.has(coordinate)) {
        throw new Error("Data elevasi berisi koordinat tile duplikat");
      }
      importedTileCoordinates.add(coordinate);
      nextElevations[(tile.row + center) * data.gridSize + tile.col + center] = tile.height;
    }
    const nextObjects = (data.objects ?? []).map((object) => ({
      id: object?.id,
      definitionId: object?.definitionId,
      type: object?.type ?? "default",
      thickness: object?.thickness ?? 4,
      col: object?.col,
      row: object?.row,
    }));
    const objectIds = new Set();
    const objectCells = new Set();
    for (const object of nextObjects) {
      const cell = `${object.col},${object.row}`;
      if (typeof object.id !== "string" || object.id.length === 0 || objectIds.has(object.id)
        || object.definitionId !== "cube" || !["default", "actor"].includes(object.type)
        || !Number.isInteger(object.thickness) || object.thickness < 1 || object.thickness > 255
        || !Number.isInteger(object.col) || !Number.isInteger(object.row)
        || Math.abs(object.col) > center || Math.abs(object.row) > center || objectCells.has(cell)) {
        throw new Error("Data objek tidak valid");
      }
      objectIds.add(object.id);
      objectCells.add(cell);
    }
    clearActiveJump();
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

tileToolButton?.addEventListener("click", () => updateSelectionMode(activeTool === "tile" ? "neutral" : "tile"));
platformToolButton?.addEventListener("click", () => updateSelectionMode(activeTool === "platform" ? "neutral" : "platform"));
objectToolButton?.addEventListener("click", () => updateSelectionMode(activeTool === "object" ? "neutral" : "object"));
updateSelectionMode("neutral");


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
function openSandboxPage() {
  const channelId = globalThis.crypto?.randomUUID?.()
    ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const channel = "BroadcastChannel" in window
    ? new BroadcastChannel(`isoplay-sandbox-${channelId}`)
    : null;
  let timeoutId = null;

  if (channel) {
    const gridSize = inspector.getGridSize();
    const center = (gridSize - 1) / 2;
    const elevations = [];
    for (let row = -center; row <= center; row += 1) {
      for (let col = -center; col <= center; col += 1) {
        const height = elevationModel.getHeightAt(col, row);
        if (height > 0) elevations.push({ col, row, height });
      }
    }
    const snapshot = {
      version: 1,
      gridSize,
      elevations,
      objects: objectModel.getObjects().map(({ id, definitionId, type, thickness, col, row }) => ({
        id, definitionId, type, thickness, col, row,
      })),
      showGrid: inspector.getShowGrid(),
      planeOrientation,
      cameraFollowMode,
      camera: camera.getState(),
    };

    timeoutId = window.setTimeout(() => channel.close(), 15000);
    channel.addEventListener("message", (event) => {
      if (event.data?.type === "sandbox-ready") {
        channel.postMessage({ type: "plane-snapshot", snapshot });
      } else if (event.data?.type === "snapshot-received") {
        window.clearTimeout(timeoutId);
        channel.close();
      }
    });
  }

  const url = new URL("./sandbox/index.html", window.location.href);
  if (channel) url.searchParams.set("channel", channelId);
  window.open(url.href, "_blank", "noopener");
}
document.getElementById("open-sandbox")?.addEventListener("click", openSandboxPage);
let cachedGridSize = null;
let gridTiles = [];
let flatGridTiles = [];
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
    const definition = objectModel.getDefinition(object.definitionId, object.type);
    if (!definition) continue;
    const tileHeight = getObjectTileHeight(object, object.col, object.row);
    if (!isTileInBounds({ ...object, height: tileHeight + (object.thickness ?? definition.heightLevels) }, bounds)) continue;
    events.push({
      kind: "object",
      item: object,
      definition,
      layer: 4,
    });
  }
  const overlays = [];
  if (activeTool === "tile") {
    for (const object of objects) {
      const tile = {
        col: object.col,
        row: object.row,
        height: getTileHeightAt(object.col, object.row),
      };
      if (!isTileInBounds(tile, bounds)) continue;
      overlays.push({
        tile,
        fillColor: "rgba(153, 174, 200, 0.24)",
        strokeColor: "rgba(175, 195, 220, 0.18)",
        layer: 2.5,
      });
    }
  }
  for (const tile of selectedTiles) {
    overlays.push({
      tile,
      fillColor: "rgba(153, 132, 194, 0.5)",
      strokeColor: "rgba(211, 198, 255, 0.5)",
    });
  }
  if (hoveredTile) {
    const hoverStyle = activeTool === "platform"
      ? { fillColor: "rgba(255, 255, 255, 0.16)", strokeColor: "rgba(255, 255, 255, 0.78)" }
      : activeTool === "object"
        ? { fillColor: "rgba(96, 165, 250, 0.16)", strokeColor: "rgba(96, 165, 250, 0.82)" }
        : { fillColor: "rgba(255, 166, 77, 0.18)", strokeColor: "rgba(255, 166, 77, 0.82)" };
    overlays.push({
      tile: hoveredTile,
      ...hoverStyle,
    });
  }
  for (const overlay of overlays) {
    events.push({ kind: "overlay", item: overlay.tile, overlay, layer: overlay.layer ?? 2 });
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
  const objectEvents = [];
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
      objectEvents.push(event);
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
  for (const event of objectEvents) {
    const drawObject = activeTool === "tile" ? drawCubeObjectWireframe : drawCubeObject;
    drawObject(context, width, height, event.item, event.definition, {
      getTileHeight: (col, row) => getObjectTileHeight(event.item, col, row),
      strokeWidth: strokeScale,
    });
  }
  return rendered;
}

function updateCameraFollow() {
  if (!cameraFollowMode) return;
  const object = objectModel.getObjects().find((candidate) => candidate.id === activeObjectId);
  if (!object) return;
  const position = gridToScreen(object.col, object.row);
  const zoom = camera.getState().zoom;
  const nextX = -position.x * zoom;
  const nextY = -(position.y - getObjectTileHeight(object, object.col, object.row) * elevationStep) * zoom;
  const state = camera.getState();
  const dx = nextX - state.offsetX;
  const dy = nextY - state.offsetY;
  if (Math.abs(dx) < 0.1 && Math.abs(dy) < 0.1) return;
  camera.panBy(dx, dy);
  interaction.refreshHover();
}

function drawWorldAxesIfSelected(width, height) {
  if (axisMode !== "world") return;
  drawWorldAxes(context, width, height, {
    ...camera.getState(),
    pixelRatio: window.devicePixelRatio || 1,
    gridSize: inspector.getGridSize(),
    strokeWidth: 1,
    zHeight: 128,
  });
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
  const maxElevation = Math.max(elevationModel.getMaxHeight(), activeJump?.airborneSupport ?? 0);
  visibleBounds.maxCol += maxElevation / 4;
  visibleBounds.maxRow += maxElevation / 4;
  const strokeScale = 1 / camera.getState().zoom;
  if (gridSize !== cachedGridSize) {
    cachedGridSize = gridSize;
    gridTiles = createGridTiles(gridSize);
    flatGridTiles = gridTiles.map(({ col, row }) => ({ col, row, height: 0, color: "#383838" }));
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
      showAxes: axisMode === "plane",
      showGrid: false,
      strokeScale,
      axisRotation: planeOrientation,
    });
    drawWorldAxesIfSelected(width, height);
  } else {
    renderedTiles = drawTiles(context, width, height, flatGridTiles, {
      alreadySorted: true,
      bounds: visibleBounds,
      strokeColor: showGrid ? "#4c4c4c" : null,
      strokeWidth: strokeScale,
    });
    visibleTiles = renderedTiles;
    renderedGridLines = showGrid ? renderedTiles * 4 : 0;
    drawGrid(context, width, height, gridSize, gridSize, {
      showAxes: axisMode === "plane",
      showGrid: false,
      strokeScale,
      axisRotation: planeOrientation,
    });
    drawWorldAxesIfSelected(width, height);
  }

  const elevatedTiles = elevationModel.getElevatedTiles();
  renderedTiles += drawRaisedScene(
    context,
    width,
    height,
    elevatedTiles,
    objects,
    selection.values(),
    ["tile", "platform", "object"].includes(activeTool) ? hoveredTile : null,
    visibleBounds,
    strokeScale,
    showGrid
  );

  const activeObject = objects.find((object) => object.id === activeObjectId);
  const activeDefinition = activeObject && objectModel.getDefinition(activeObject.definitionId, activeObject.type);
  if (activeObject && activeDefinition
    && isTileInBounds({
      ...activeObject,
      height: getObjectTileHeight(activeObject, activeObject.col, activeObject.row) + (activeObject.thickness ?? activeDefinition.heightLevels),
    }, visibleBounds)) {
    drawCubeObjectSelection(context, width, height, activeObject, activeDefinition, {
      getTileHeight: (col, row) => getObjectTileHeight(activeObject, col, row),
      strokeWidth: 2 * strokeScale,
      name: getObjectDisplayName(activeObject),
      nameSize: 11 * strokeScale,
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
  if (event.code === "Space" && activeObjectId && activeTool !== "tile"
    && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey) {
    event.preventDefault();
    if (!event.repeat) startActiveJump();
    return;
  }
  if (activeObjectId && activeTool !== "tile"
    && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey) {
    const movement = {
      w: [-1, 0], ArrowUp: [-1, 0],
      a: [0, 1], ArrowLeft: [0, 1],
      s: [1, 0], ArrowDown: [1, 0],
      d: [0, -1], ArrowRight: [0, -1],
    }[event.key.length === 1 ? event.key.toLowerCase() : event.key];
    if (movement) {
      event.preventDefault();
      if (!event.repeat || activeJump?.objectId === activeObjectId) {
        moveActiveObject(movement[0], movement[1]);
      }
      return;
    }
  }
  if (event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey
    && event.key.toLowerCase() === "r") {
    event.preventDefault();
    openSandboxPage();
    return;
  }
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
