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
  drawTileOutline,
} from "../rendering/renderer.js?v=render-8";
import { elevationStep, gridToScreen, MAX_ELEVATION, tileH, tileW } from "../core/isometric.js";
import { createInspector } from "../controls/inspector.js?v=camera-1";
import { createRenderStats } from "../rendering/render-stats.js?v=stats-1";
import { createGridTiles } from "../models/grid-model.js";
import { createElevationModel } from "../models/elevation-model.js?v=audit-1";
import { createObjectModel } from "../models/object-model.js?platform-support-1";
import { createPlatformModel, DEFAULT_PLATFORM_THICKNESS_PX } from "../models/platform-model.js?platform-support-1";
import { getJumpAirborneSupport } from "../models/jump-model.js";
import { createSelectionModel } from "../models/selection-model.js";
import {
  drawCubeObject,
  drawCubeObjectWireframe,
  drawCubeObjectSelection,
  isPointOnCubeObject,
} from "../rendering/object-renderer.js?v=object-wireframe-2";
import { attachTileInteraction, getTileAtPoint } from "../interaction/tile-interaction.js?v=platform-platform-walk-1";
import { createTileInfoPanel } from "../controls/tile-info-panel.js";
import { createSandbox } from "../models/sandbox.js";
import { attachInspectorControls } from "../controls/ui-controls.js";

const canvas = document.getElementById("canvas");
const { context, getSize, resize } = createCanvas(canvas);
const sizeInput = document.getElementById("grid-size");
const sizeValue = document.getElementById("grid-size-value");
const axisModeDropdown = document.getElementById("axis-mode");
const gridInput = document.getElementById("show-grid");
const worldLevelValue = document.getElementById("world-level-value");
let worldLevel = 1;
const pickerToolButton = document.getElementById("picker-tool");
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
elevationModel.shiftAllHeights(1);
const objectModel = createObjectModel();
const platformModel = createPlatformModel();
const objectsList = document.getElementById("objectsList");
const objectDetails = document.getElementById("object-details");
const objectCount = document.getElementById("object-count");
const objectTypeDropdown = document.getElementById("object-type");
const objectThicknessValue = document.getElementById("object-thickness-value");
const objectThicknessDec = document.getElementById("object-thickness-dec");
const objectThicknessInc = document.getElementById("object-thickness-inc");
const objectCollisionInput = document.getElementById("object-collision");
const platformCount = document.getElementById("platform-count");
const platformThicknessValue = document.getElementById("platform-thickness-value");
const platformThicknessDec = document.getElementById("platform-thickness-dec");
const platformThicknessInc = document.getElementById("platform-thickness-inc");
const platformAirValue = document.getElementById("platform-air-value");
const platformAirDec = document.getElementById("platform-air-dec");
const platformAirInc = document.getElementById("platform-air-inc");
const cameraModeDropdown = document.getElementById("camera-mode");
let activeObjectId = null;
let activePlatformId = null;
let nextCreationOrder = 1;
let activeTool = "neutral";
let cameraFollowMode = false;
let axisMode = "inactive";
let activeJump = null;
let newObjectType = "actor";
const platformDefinition = {
  heightLevels: 1,
  colors: { top: "#383838", right: "#303030", left: "#252525", outline: null },
};
function getObjectDisplayName(object) {
  const match = object?.id?.match(/(\d+)$/);
  return match ? `Object ${match[1].padStart(2, "0")}` : "Object";
}
function getPlatformDisplayName(platform) {
  const match = platform?.id?.match(/(\d+)$/);
  return match ? `Platform ${match[1].padStart(2, "0")}` : "Platform";
}
function syncObjectDetails(object, platform) {
  if (!objectDetails) return;
  objectDetails.replaceChildren();
  const section = objectDetails.closest(".object-details-section");
  if (section) section.hidden = !object && !platform;
  if (!object && !platform) return;
  const definition = object && objectModel.getDefinition(object.definitionId, object.type);
  const rows = object ? [
    ["Name", getObjectDisplayName(object)],
    ["Type", object.type === "actor" ? "Actor" : "Default"],
    ["Coordinates", `(${object.col}, ${object.row})`],
    ["Support level", String(getObjectSupportHeight(object))],
    ["Thickness level", String(object.thickness ?? definition?.heightLevels ?? 0)],
    ["Collision", object.collision === false ? "Off" : "On"],
  ] : [
    ["Name", getPlatformDisplayName(platform)],
    ["Coordinates", `(${platform.col}, ${platform.row})`],
    ["Thickness level", String(platform.thickness / DEFAULT_PLATFORM_THICKNESS_PX)],
    ["Air level", String(platform.airLevel)],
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
  const objects = objectModel.getObjects();
  const platforms = platformModel.getPlatforms();
  if (objectCount) objectCount.textContent = `${objects.length} ${objects.length === 1 ? "object" : "objects"}`;
  if (platformCount) platformCount.textContent = `${platforms.length} ${platforms.length === 1 ? "platform" : "platforms"}`;
  if (activeObjectId && !objects.some((object) => object.id === activeObjectId)) {
    activeObjectId = null;
    clearActiveJump();
  }
  if (activePlatformId && !platforms.some((platform) => platform.id === activePlatformId)) activePlatformId = null;
  objectsList?.replaceChildren();
  const entities = [
    ...objects.map((item) => ({ kind: "object", item })),
    ...platforms.map((item) => ({ kind: "platform", item })),
  ].sort((a, b) => (a.item.creationOrder ?? Number.MAX_SAFE_INTEGER)
    - (b.item.creationOrder ?? Number.MAX_SAFE_INTEGER));
  if (entities.length === 0) {
    const empty = document.createElement("p");
    empty.className = "objects-empty";
    empty.textContent = "Belum ada objek atau platform";
    objectsList?.append(empty);
  } else entities.forEach(({ kind, item: entity }) => {
    const element = document.createElement("button");
    element.type = "button";
    const active = kind === "object" ? entity.id === activeObjectId : entity.id === activePlatformId;
    element.className = `object-item${active ? " is-active" : ""}`;
    element.dataset.entityId = entity.id;
    element.dataset.entityKind = kind;
    if (kind === "object") element.dataset.objectId = entity.id;
    element.textContent = kind === "object" ? getObjectDisplayName(entity) : getPlatformDisplayName(entity);
    element.setAttribute("aria-pressed", String(active));
    objectsList?.append(element);
  });
  const active = objects.find((object) => object.id === activeObjectId);
  const activePlatform = platforms.find((platform) => platform.id === activePlatformId);
  if (objectThicknessValue) objectThicknessValue.textContent = String(active?.thickness ?? 4);
  if (objectThicknessDec) objectThicknessDec.disabled = !active || active.thickness <= 1;
  if (objectThicknessInc) objectThicknessInc.disabled = !active || active.thickness >= 255;
  if (objectCollisionInput) {
    objectCollisionInput.checked = active?.collision !== false;
    objectCollisionInput.disabled = !active;
  }
  const platformThicknessLevel = (activePlatform?.thickness ?? DEFAULT_PLATFORM_THICKNESS_PX) / DEFAULT_PLATFORM_THICKNESS_PX;
  const airLevel = activePlatform?.airLevel ?? 0;
  if (platformThicknessValue) platformThicknessValue.textContent = String(platformThicknessLevel);
  if (platformThicknessDec) platformThicknessDec.disabled = !activePlatform || platformThicknessLevel <= 1;
  if (platformThicknessInc) platformThicknessInc.disabled = !activePlatform || platformThicknessLevel >= 255;
  if (platformAirValue) platformAirValue.textContent = String(airLevel);
  if (platformAirDec) platformAirDec.disabled = !activePlatform || airLevel <= 0;
  if (platformAirInc) platformAirInc.disabled = !activePlatform || airLevel >= 255;
  syncObjectTypeDropdown(active);
  syncObjectDetails(active, activePlatform);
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
  if (activeObjectId === nextId && activePlatformId === null) {
    if (clearedTiles) requestRender();
    return;
  }
  clearActiveJump();
  activeObjectId = nextId;
  activePlatformId = null;
  syncObjectsPanel();

  requestRender();
}
function setActivePlatform(platform) {
  const nextId = platform?.id ?? null;
  const clearedTiles = selection.size > 0;
  if (clearedTiles) {
    selection.clear();
    panel.showActive([]);
    updateElevationReadout();
  }
  if (activePlatformId === nextId && activeObjectId === null) {
    if (clearedTiles) requestRender();
    return;
  }
  clearActiveJump();
  activePlatformId = nextId;
  activeObjectId = null;
  syncObjectsPanel();
  requestRender();
}
objectsList?.addEventListener("click", (event) => {
  const item = event.target.closest?.("[data-entity-id], [data-object-id]");
  if (!item) return;
  const id = item.dataset.entityId ?? item.dataset.objectId;
  if (item.dataset.entityKind === "platform") {
    const platform = platformModel.getPlatforms().find((candidate) => candidate.id === id);
    if (platform) setActivePlatform(platform);
    return;
  }
  const object = objectModel.getObjects().find((candidate) => candidate.id === id);
  if (object) setActiveObject(object);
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
function changeActivePlatformProperty(property, delta) {
  const platform = platformModel.getPlatforms().find((candidate) => candidate.id === activePlatformId);
  if (!platform) return;
  const before = platform[property];
  const step = property === "thickness" ? DEFAULT_PLATFORM_THICKNESS_PX : 1;
  const minimum = property === "thickness" ? DEFAULT_PLATFORM_THICKNESS_PX : 0;
  const maximum = property === "thickness" ? 255 * step : 255;
  const after = Math.max(minimum, Math.min(maximum, before + delta * step));
  if (after === before) return;
  const nextAirLevel = property === "airLevel" ? after : platform.airLevel;
  const nextThickness = property === "thickness" ? after : platform.thickness;
  const platformBottom = getTileHeightAt(platform.col, platform.row) + nextAirLevel;
  const platformTop = platformBottom + nextThickness / elevationStep;
  const intersectsObject = objectModel.getObjects().some((object) => {
    if (object.col !== platform.col || object.row !== platform.row) return false;
    if (object.supportPlatformId === platform.id) return false;
    const objectBottom = getObjectSupportHeight(object);
    const objectTop = objectBottom + (object.thickness ?? 4);
    return platformBottom < objectTop && objectBottom < platformTop;
  });
  if (intersectsObject) return;
  const changed = property === "thickness"
    ? platformModel.setThickness(platform.id, after)
    : platformModel.setAirLevel(platform.id, after);
  if (!changed) return;
  recordCommand({ type: "platform-property", platformId: platform.id, property, before, after });
  syncObjectsPanel();
  interaction.refreshHover();
  requestRender();
}
platformThicknessDec?.addEventListener("click", () => changeActivePlatformProperty("thickness", -1));
platformThicknessInc?.addEventListener("click", () => changeActivePlatformProperty("thickness", 1));
platformAirDec?.addEventListener("click", () => changeActivePlatformProperty("airLevel", -1));
platformAirInc?.addEventListener("click", () => changeActivePlatformProperty("airLevel", 1));
objectCollisionInput?.addEventListener("change", () => {
  const object = objectModel.getObjects().find((candidate) => candidate.id === activeObjectId);
  if (!object) return;
  const before = object.collision !== false;
  const after = objectCollisionInput.checked;
  if (!objectModel.setCollision(object.id, after)) {
    syncObjectsPanel();
    return;
  }
  recordCommand({ type: "object-collision", objectId: object.id, before, after });
  syncObjectsPanel();
  requestRender();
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
function getPlatformSurfaceHeight(platform) {
  return getTileHeightAt(platform.col, platform.row) + platform.airLevel + platform.thickness / elevationStep;
}
function getObjectSupportHeight(object) {
  if (object.supportObjectId) {
    const supportObject = objectModel.getObjects().find((candidate) => (
      candidate.id === object.supportObjectId && candidate.col === object.col && candidate.row === object.row
    ));
    if (supportObject) return getObjectTopHeight(supportObject);
  }
  const support = platformModel.getPlatforms().find((platform) => (
    platform.id === object.supportPlatformId && platform.col === object.col && platform.row === object.row
  ));
  return support ? getPlatformSurfaceHeight(support) : getTileHeightAt(object.col, object.row);
}
function isObjectClearAtSupport(object, col, row, supportHeight) {
  const objectTop = supportHeight + (object.thickness ?? 4);
  const platformOverlap = platformModel.getPlatforms().some((platform) => {
    if (platform.col !== col || platform.row !== row || platform.id === object.supportPlatformId) return false;
    const platformBottom = getTileHeightAt(col, row) + platform.airLevel;
    const platformTop = getPlatformSurfaceHeight(platform);
    return platformBottom < objectTop && supportHeight < platformTop;
  });
  if (platformOverlap) return false;
  return !objectModel.getObjects().some((other) => {
    if (other.id === object.id || other.col !== col || other.row !== row || other.id === object.supportObjectId) return false;
    const otherBottom = getObjectSupportHeight(other);
    const otherTop = getObjectTopHeight(other);
    return otherBottom < objectTop && supportHeight < otherTop;
  });
}
function getObjectSupportCandidates(col, row, thickness = 4, movingObject = null) {
  const candidates = [{ height: getTileHeightAt(col, row), platformId: null, objectId: null }];
  for (const platform of platformModel.getPlatforms()) {
    if (platform.col === col && platform.row === row) {
      candidates.push({ height: getPlatformSurfaceHeight(platform), platformId: platform.id, objectId: null });
    }
  }
  for (const object of objectModel.getObjects()) {
    if (object.id === movingObject?.id || object.col !== col || object.row !== row) continue;
    candidates.push({ height: getObjectTopHeight(object), platformId: null, objectId: object.id });
  }
  return candidates
    .filter(({ height, platformId, objectId }) => isObjectClearAtSupport({
      id: movingObject?.id,
      thickness,
      supportPlatformId: platformId,
      supportObjectId: objectId,
    }, col, row, height))
    .sort((a, b) => b.height - a.height);
}
function objectVerticalBounds(object) {
  const bottom = getObjectSupportHeight(object);
  return { bottom, top: bottom + (object.thickness ?? 4), supportObjectId: object.supportObjectId ?? null };
}
function restoreObjectWithSupport(object) {
  if (objectModel.getObjects().some((candidate) => candidate.id === object.id)) return true;
  if (object.supportObjectId) {
    const support = [...(objectModel.getObjects()), ...(pendingObjectRestores ?? [])]
      .find((candidate) => candidate.id === object.supportObjectId);
    if (!support || !restoreObjectWithSupport(support)) return false;
  }
  return objectModel.restore(object, objectVerticalBounds(object));
}
let pendingObjectRestores = null;
function getPlatformTopHeightAt(col, row) {
  const terrainHeight = getTileHeightAt(col, row);
  return platformModel.getPlatforms()
    .filter((platform) => platform.col === col && platform.row === row)
    .reduce((highest, platform) => Math.max(
      highest, terrainHeight + platform.airLevel + platform.thickness / elevationStep
    ), terrainHeight);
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

function isPointOnPlatform(point, width, height, platform) {
  const item = { ...platform, thickness: platform.thickness / elevationStep };
  const supportHeight = getTileHeightAt(platform.col, platform.row) + platform.airLevel;
  return isPointOnCubeObject(point, width, height, item, platformDefinition, {
    getTileHeight: () => supportHeight,
  });
}

function getObjectAtPoint(point, width, height) {
  const maxPickHeight = platformModel.getPlatforms().reduce((max, platform) => (
    Math.max(max, getPlatformSurfaceHeight(platform))
  ), Math.max(elevationModel.getMaxHeight(), activeJump?.airborneSupport ?? 0));
  const hitTile = getTileAtPoint(
    point,
    width,
    height,
    inspector.getGridSize(),
    getTileHeightAt,
    maxPickHeight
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
      const coveredByPlatform = platformModel.getPlatforms().some((platform) => (
        (comparePainterOrder(platform, object) > 0
          || (platform.col === object.col && platform.row === object.row
            && getTileHeightAt(platform.col, platform.row) + platform.airLevel >= getObjectTopHeight(object)))
        && isPointOnPlatform(point, width, height, platform)
        && (!hitTile || comparePainterOrder(hitTile, platform) <= 0)
      ));
      if (coveredByPlatform) return null;
      return { ...object, hoverHeight: getObjectSupportHeight(object) };
    }
  }
  return null;
}

function getPlatformAtPoint(point, width, height) {
  const maxHeight = platformModel.getPlatforms().reduce((max, platform) => (
    Math.max(max, getTileHeightAt(platform.col, platform.row) + platform.airLevel + platform.thickness / elevationStep)
  ), elevationModel.getMaxHeight());
  const hitTile = getTileAtPoint(
    point, width, height, inspector.getGridSize(), getTileHeightAt, maxHeight
  );
  const candidates = platformModel.getPlatforms()
    .sort((a, b) => comparePainterOrder(a, b)
      || (a.airLevel + a.thickness / elevationStep) - (b.airLevel + b.thickness / elevationStep)).reverse();
  for (const platform of candidates) {
    if (!isPointOnPlatform(point, width, height, platform)) continue;
    if (hitTile && comparePainterOrder(hitTile, platform) > 0) continue;
    if (getObjectAtPoint(point, width, height)) return null;
    return {
      ...platform,
      hoverHeight: getPlatformTopHeightAt(platform.col, platform.row),
    };
  }
  return null;
}

const camera = createCamera();
axisModeDropdown?.addEventListener("click", (event) => {
  event.stopPropagation();
  const trigger = axisModeDropdown.querySelector(".dropdown-trigger");
  const option = event.target.closest?.(".dropdown-option");
  if (option) {
    axisMode = ["plane", "world", "inactive"].includes(option.dataset.value)
      ? option.dataset.value
      : "inactive";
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
    else if (command.type === "platform-add") command.platform = remap(command.platform);
    else if (command.type === "platform-move") {
      command.from = remap(command.from);
      command.to = remap(command.to);
    }
    if (command.type === "resize" && command.removedObjects) {
      command.removedObjects = command.removedObjects.map(remap);
    }
    if (command.type === "resize" && command.removedPlatforms) {
      command.removedPlatforms = command.removedPlatforms.map(remap);
    }
  }
}
function syncWorldLevelReadout() {
  worldLevel = elevationModel.getMinHeight();
  if (worldLevelValue) worldLevelValue.textContent = String(worldLevel);
}
function applyHistoryCommand(command, reverse) {
  clearActiveJump();
  applyingHistory = true;
  if (command.type === "world-level") {
    shiftWorldLevel(reverse ? -command.delta : command.delta, false);
  } else if (command.type === "elevation") {
    const updates = command.changes.map((change) => ({ ...change, height: reverse ? change.before : change.after }));
    platformModel.setAirLevels((command.platformAirChanges ?? []).map((change) => ({
      id: change.id,
      airLevel: reverse ? change.before : change.after,
    })));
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
      for (const platform of command.removedPlatforms ?? []) platformModel.restore(platform);
      pendingObjectRestores = command.removedObjects ?? [];
      for (const object of pendingObjectRestores) restoreObjectWithSupport(object);
      pendingObjectRestores = null;
    }
    syncObjectsPanel();

  } else if (command.type === "object-add") {
    if (reverse) objectModel.remove(command.object.id);
    else restoreObjectWithSupport(command.object);
    syncObjectsPanel();

  } else if (command.type === "platform-add") {
    if (reverse) {
      platformModel.remove(command.platform.id);
      if (activePlatformId === command.platform.id) activePlatformId = null;
    } else platformModel.restore(command.platform);
    syncObjectsPanel();

  } else if (command.type === "platform-property") {
    const value = reverse ? command.before : command.after;
    if (command.property === "thickness") platformModel.setThickness(command.platformId, value);
    else if (command.property === "airLevel") platformModel.setAirLevel(command.platformId, value);
    syncObjectsPanel();

  } else if (command.type === "platform-move") {
    const destination = reverse ? command.from : command.to;
    platformModel.move(command.platformId, destination.col, destination.row, destination.airLevel);
    syncObjectsPanel();

  } else if (command.type === "object-move") {
    const destination = reverse ? command.from : command.to;
    const movedObject = objectModel.getObjects().find((object) => object.id === command.objectId);
    const supportObject = destination.supportObjectId
      ? objectModel.getObjects().find((object) => object.id === destination.supportObjectId) : null;
    const supportPlatform = destination.supportPlatformId
      ? platformModel.getPlatforms().find((platform) => platform.id === destination.supportPlatformId) : null;
    const bottom = supportObject ? getObjectTopHeight(supportObject)
      : supportPlatform ? getPlatformSurfaceHeight(supportPlatform)
        : getTileHeightAt(destination.col, destination.row);
    objectModel.move(command.objectId, destination.col, destination.row, destination.supportPlatformId ?? null, {
      bottom,
      top: bottom + (movedObject?.thickness ?? 4),
      supportObjectId: destination.supportObjectId ?? null,
    });
    syncObjectsPanel();

  } else if (command.type === "object-type") {
    objectModel.setType(command.objectId, reverse ? command.before : command.after);
    syncObjectsPanel();

  } else if (command.type === "object-thickness") {
    objectModel.setThickness(command.objectId, reverse ? command.before : command.after);
    syncObjectsPanel();

  } else if (command.type === "object-collision") {
    objectModel.setCollision(command.objectId, reverse ? command.before : command.after);
    syncObjectsPanel();

  }
  syncWorldLevelReadout();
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
  getTileHeight: (col, row) => activeTool === "object"
    ? getPlatformTopHeightAt(col, row)
    : getTileHeightAt(col, row),
  getMaxElevation: () => activeTool === "platform"
    ? elevationModel.getMaxHeight()
    : platformModel.getPlatforms().reduce((maxHeight, platform) => (
      Math.max(maxHeight, getTileHeightAt(platform.col, platform.row) + platform.airLevel + platform.thickness / elevationStep)
    ), elevationModel.getMaxHeight()),
  getObjectAtPoint,
  getPlatformAtPoint,
  onObjectSelect: setActiveObject,
  onPlatformSelect: setActivePlatform,
  onEmptyObjectClick(tile) {
    if (!tile) return;
    const support = getObjectSupportCandidates(tile.col, tile.row)[0];
    if (!support) return;
    const object = objectModel.addCubeAt(tile.col, tile.row, newObjectType, support.platformId, {
      bottom: support.height,
      top: support.height + 4,
      supportObjectId: support.objectId,
    });
    if (!object) return;
    object.creationOrder = nextCreationOrder++;
    activeObjectId = object.id;
    activePlatformId = null;
    syncObjectsPanel();
    recordCommand({ type: "object-add", object });
    requestRender();
  },
  onPlatformPlace(tile) {
    if (!tile) return;
    const terrainHeight = getTileHeightAt(tile.col, tile.row);
    const minimumAirLevel = objectModel.getObjects()
      .filter((object) => object.col === tile.col && object.row === tile.row)
      .reduce((minimum, object) => Math.max(minimum, getObjectTopHeight(object) - terrainHeight), 0);
    const platform = platformModel.addAt(
      tile.col, tile.row, DEFAULT_PLATFORM_THICKNESS_PX, undefined, Math.ceil(minimumAirLevel)
    );
    if (!platform) return;
    platform.creationOrder = nextCreationOrder++;
    setActivePlatform(platform);
    recordCommand({ type: "platform-add", platform });
    interaction.refreshHover();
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
  const previousTool = activeTool;
  activeTool = ["tile", "platform", "object", "neutral"].includes(tool) ? tool : "neutral";
  const toolChanged = activeTool !== previousTool;
  if (toolChanged) {
    clearActiveJump();
    activeObjectId = null;
    activePlatformId = null;
    syncObjectsPanel();
  }
  pickerToolButton?.classList.toggle("is-active", activeTool === "neutral");
  pickerToolButton?.setAttribute("aria-pressed", String(activeTool === "neutral"));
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
  if (!object || objectModel.getObjects().some((candidate) => candidate.supportObjectId === object.id)) return false;

  const col = object.col + deltaCol;
  const row = object.row + deltaRow;
  const center = (inspector.getGridSize() - 1) / 2;
  if (Math.abs(col) > center || Math.abs(row) > center) return false;
  const currentSupportLevel = getObjectSupportHeight(object);
  const jumping = activeJump?.objectId === object.id;
  const support = getObjectSupportCandidates(col, row, object.thickness ?? 4, object)
    .find((candidate) => {
      if (candidate.objectId) {
        // Actors must spend a jump to climb onto another actor, and their
        // upward landing height is bounded by the same three-level jump limit.
        return object.type !== "actor" || (jumping
          && candidate.height <= currentSupportLevel + 3
          && candidate.height <= activeJump.airborneSupport);
      }
      return jumping
        ? candidate.height <= activeJump.airborneSupport
        : Math.abs(candidate.height - currentSupportLevel) <= 2;
    });
  if (!support) return false;
  const supportLevel = support.height;
  if (activeJump?.objectId === object.id) {
    if (supportLevel > activeJump.airborneSupport) return false;
  } else if (!support.objectId && Math.abs(supportLevel - currentSupportLevel) > 2) {
    return false;
  }
  if (jumping && object.type === "actor") {
    const sweptTop = activeJump.airborneSupport + (object.thickness ?? 4);
    const blockedByPlatform = platformModel.getPlatforms().some((platform) => {
      if (platform.col !== col || platform.row !== row || platform.id === support.platformId) return false;
      const bottom = getTileHeightAt(col, row) + platform.airLevel;
      return bottom < sweptTop && supportLevel < getPlatformSurfaceHeight(platform);
    });
    const blockedByObject = objectModel.getObjects().some((other) => {
      if (other.id === object.id || other.id === support.objectId
        || other.col !== col || other.row !== row) return false;
      return getObjectSupportHeight(other) < sweptTop && supportLevel < getObjectTopHeight(other);
    });
    if (blockedByPlatform || blockedByObject) return false;
  }
  const from = {
    col: object.col,
    row: object.row,
    supportPlatformId: object.supportPlatformId ?? null,
    supportObjectId: object.supportObjectId ?? null,
  };
  const bounds = {
    bottom: supportLevel,
    top: supportLevel + (object.thickness ?? 4),
    supportObjectId: support.objectId,
  };
  if (!objectModel.move(object.id, col, row, support.platformId, bounds)) return false;
  recordCommand({
    type: "object-move",
    objectId: object.id,
    from,
    to: { col, row, supportPlatformId: support.platformId, supportObjectId: support.objectId },
  });
  syncObjectsPanel();
  interaction.refreshHover();
  requestRender();
  return true;
}

function moveActivePlatform(deltaCol, deltaRow) {
  if (!activePlatformId) return false;
  const platform = platformModel.getPlatforms().find((candidate) => candidate.id === activePlatformId);
  if (!platform) return false;
  const col = platform.col + deltaCol;
  const row = platform.row + deltaRow;
  const nextAirLevel = getTileHeightAt(platform.col, platform.row) + platform.airLevel
    - getTileHeightAt(col, row);
  const platformWorldBottom = getTileHeightAt(platform.col, platform.row) + platform.airLevel;
  const platformWorldTop = platformWorldBottom + platform.thickness / elevationStep;
  const center = (inspector.getGridSize() - 1) / 2;
  if (Math.abs(col) > center || Math.abs(row) > center
    || objectModel.getObjects().some((object) => object.col === col && object.row === row
      && platformWorldBottom < getObjectTopHeight(object, col, row)
      && getObjectSupportHeight(object) < platformWorldTop)
    || nextAirLevel < 0 || nextAirLevel > 255) return false;
  const from = { col: platform.col, row: platform.row, airLevel: platform.airLevel };
  if (!platformModel.move(platform.id, col, row, nextAirLevel)) return false;
  recordCommand({
    type: "platform-move",
    platformId: platform.id,
    from,
    to: { col, row, airLevel: nextAirLevel },
  });
  syncObjectsPanel();
  interaction.refreshHover();
  requestRender();
  return true;
}

function getObjectTileHeight(object, col, row) {
  if (activeJump?.objectId === object.id && col === object.col && row === object.row) {
    return activeJump.airborneSupport;
  }
  if (col === object.col && row === object.row) return getObjectSupportHeight(object);
  return getTileHeightAt(col, row);
}

function getObjectTopHeight(object, col = object.col, row = object.row) {
  const definition = objectModel.getDefinition(object.definitionId, object.type);
  const supportHeight = col === object.col && row === object.row
    ? getObjectSupportHeight(object)
    : getTileHeightAt(col, row);
  return supportHeight + (object.thickness ?? definition?.heightLevels ?? 0);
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
  // Lompatan tidak boleh menembus platform yang ada tepat di atas objek: batasi
  // airborneSupport pada bagian bawah platform terdekat di atasnya (dikurangi tebal
  // objek sendiri), dan batalkan lompatan jika memang tidak ada ruang untuk naik.
  const supportHeight = getObjectSupportHeight(object);
  const objectThickness = object.thickness ?? 4;
  const terrainHeight = getTileHeightAt(object.col, object.row);
  const overheadBottoms = platformModel.getPlatforms()
    .filter((platform) => platform.col === object.col && platform.row === object.row)
    .map((platform) => terrainHeight + platform.airLevel)
    .filter((bottom) => bottom > supportHeight);
  const airborneSupport = getJumpAirborneSupport(supportHeight, objectThickness, overheadBottoms);
  if (airborneSupport === null) return;
  activeJump = {
    objectId: object.id,
    airborneSupport,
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
  const platformAirChanges = [];
  for (const tile of tiles) {
    const before = elevationModel.getHeightAt(tile.col, tile.row);
    const atTile = platformModel.getPlatforms().filter((platform) => (
      platform.col === tile.col && platform.row === tile.row
    ));
    let step = delta;
    if (step > 0 && atTile.length) step = Math.min(step, ...atTile.map((platform) => platform.airLevel));
    if (step < 0 && atTile.length) step = -Math.min(-step, ...atTile.map((platform) => 255 - platform.airLevel));
    const height = Math.min(MAX_ELEVATION, Math.max(0, before + step));
    if (height === before) continue;
    const appliedStep = height - before;
    for (const platform of atTile) {
      platformAirChanges.push({ id: platform.id, before: platform.airLevel, after: platform.airLevel - appliedStep });
    }
    elevationModel.setHeightAt(tile.col, tile.row, height);
    updates.push({ col: tile.col, row: tile.row, before, height });
  }
  if (!updates.length) return;
  if (!platformModel.setAirLevels(platformAirChanges.map(({ id, after }) => ({ id, airLevel: after })))) {
    for (const update of updates) elevationModel.setHeightAt(update.col, update.row, update.before);
    return;
  }
  selection.setHeightsAt(updates);
  recordCommand({
    type: "elevation",
    changes: updates.map(({ col, row, before, height }) => ({ col, row, before, after: height })),
    platformAirChanges,
  });
  const active = selection.getTiles();
  panel.showActive(active);
  updateElevationReadout();
  syncWorldLevelReadout();
  interaction.refreshHover();
  requestRender();
}

function shiftWorldLevel(delta, record = true) {
  if (!Number.isInteger(delta) || delta === 0 || !elevationModel.shiftAllHeights(delta)) return false;
  syncWorldLevelReadout();
  selection.setHeightsAt(selection.getTiles().map((tile) => ({
    col: tile.col,
    row: tile.row,
    height: (tile.height ?? 0) + delta,
  })));
  panel.showActive(selection.getTiles());
  updateElevationReadout();
  if (record && !applyingHistory) recordCommand({ type: "world-level", delta });
  interaction.refreshHover();
  syncObjectsPanel();
  requestRender();
  return true;
}
document.getElementById("world-level-dec")?.addEventListener("click", () => shiftWorldLevel(-1));
document.getElementById("world-level-inc")?.addEventListener("click", () => shiftWorldLevel(1));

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
    platforms: platformModel.getPlatforms(),
    objects: objectModel.getObjects().map(({ id, definitionId, type, thickness, collision, creationOrder, col, row, supportPlatformId, supportObjectId }) => ({
      id, definitionId, type, thickness, collision, creationOrder, col, row, supportPlatformId, supportObjectId,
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
      || (data.platforms !== undefined && !Array.isArray(data.platforms))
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
    const nextPlatforms = (data.platforms ?? []).map((platform, index) => ({
      id: platform?.id ?? `platform-import-${index + 1}`,
      col: platform?.col,
      row: platform?.row,
      thickness: platform?.thickness ?? DEFAULT_PLATFORM_THICKNESS_PX,
      airLevel: platform?.airLevel ?? 0,
      creationOrder: platform?.creationOrder,
    }));
    const platformIds = new Set();
    for (const platform of nextPlatforms) {
      if (typeof platform.id !== "string" || !platform.id || platformIds.has(platform.id)
        || !Number.isInteger(platform.col) || !Number.isInteger(platform.row)
        || Math.abs(platform.col) > center || Math.abs(platform.row) > center
        || !Number.isInteger(platform.thickness) || platform.thickness < DEFAULT_PLATFORM_THICKNESS_PX
        || platform.thickness > 255 * DEFAULT_PLATFORM_THICKNESS_PX
        || platform.thickness % DEFAULT_PLATFORM_THICKNESS_PX !== 0
        || !Number.isInteger(platform.airLevel) || platform.airLevel < 0 || platform.airLevel > 255
        || (platform.creationOrder !== undefined && (!Number.isSafeInteger(platform.creationOrder) || platform.creationOrder < 1))) {
        throw new Error("Data platform tidak valid");
      }
      const bottom = platform.airLevel;
      const top = bottom + platform.thickness / DEFAULT_PLATFORM_THICKNESS_PX;
      if (nextPlatforms.some((other) => other !== platform && other.col === platform.col && other.row === platform.row
        && bottom < other.airLevel + other.thickness / DEFAULT_PLATFORM_THICKNESS_PX
        && other.airLevel < top)) throw new Error("Data platform saling bertumpang tindih");
      platformIds.add(platform.id);
    }
    const nextObjects = (data.objects ?? []).map((object) => ({
      id: object?.id,
      definitionId: object?.definitionId,
      type: object?.type ?? "default",
      thickness: object?.thickness ?? 4,
      collision: object?.collision !== false,
      creationOrder: object?.creationOrder,
      supportPlatformId: object?.supportPlatformId ?? null,
      supportObjectId: object?.supportObjectId ?? null,
      col: object?.col,
      row: object?.row,
    }));
    const objectIds = new Set();
    const objectsById = new Map(nextObjects.map((object) => [object.id, object]));
    const objectBounds = new Map();
    for (const object of nextObjects) {
      if (typeof object.id !== "string" || object.id.length === 0 || objectIds.has(object.id)
        || object.definitionId !== "cube" || !["default", "actor"].includes(object.type)
        || !Number.isInteger(object.thickness) || object.thickness < 1 || object.thickness > 255
        || typeof object.collision !== "boolean"
        || (object.supportPlatformId !== null && typeof object.supportPlatformId !== "string")
        || (object.supportObjectId !== null && typeof object.supportObjectId !== "string")
        || (object.supportPlatformId && object.supportObjectId)
        || (object.creationOrder !== undefined && (!Number.isSafeInteger(object.creationOrder) || object.creationOrder < 1))
        || !Number.isInteger(object.col) || !Number.isInteger(object.row)
        || Math.abs(object.col) > center || Math.abs(object.row) > center) {
        throw new Error("Data objek tidak valid");
      }
      objectIds.add(object.id);
    }
    const resolvingObjects = new Set();
    function resolveObjectBottom(object) {
      if (objectBounds.has(object.id)) return objectBounds.get(object.id).bottom;
      if (resolvingObjects.has(object.id)) throw new Error("Pijakan objek membentuk siklus");
      resolvingObjects.add(object.id);
      const terrainHeight = nextElevations[(object.row + center) * data.gridSize + object.col + center];
      let bottom = terrainHeight;
      if (object.supportPlatformId) {
        const support = nextPlatforms.find((platform) => platform.id === object.supportPlatformId
          && platform.col === object.col && platform.row === object.row);
        if (!support) throw new Error("Pijakan platform objek tidak valid");
        bottom = terrainHeight + support.airLevel + support.thickness / DEFAULT_PLATFORM_THICKNESS_PX;
      }
      if (object.supportObjectId) {
        const support = objectsById.get(object.supportObjectId);
        if (!support || support.id === object.id || support.col !== object.col || support.row !== object.row) {
          throw new Error("Pijakan objek tidak valid");
        }
        bottom = resolveObjectBottom(support) + support.thickness;
      }
      resolvingObjects.delete(object.id);
      objectBounds.set(object.id, { bottom, top: bottom + object.thickness });
      return bottom;
    }
    for (const object of nextObjects) resolveObjectBottom(object);
    for (const object of nextObjects) {
      const { bottom, top } = objectBounds.get(object.id);
      const terrainHeight = nextElevations[(object.row + center) * data.gridSize + object.col + center];
      if (nextPlatforms.some((platform) => platform.col === object.col && platform.row === object.row
        && terrainHeight + platform.airLevel < top
        && bottom < terrainHeight + platform.airLevel + platform.thickness / DEFAULT_PLATFORM_THICKNESS_PX)) {
        throw new Error("Data objek dan platform saling bertumpang tindih");
      }
      if (nextObjects.some((other) => other.id !== object.id && other.col === object.col && other.row === object.row
        && bottom < objectBounds.get(other.id).top && objectBounds.get(other.id).bottom < top)) {
        throw new Error("Data objek saling bertumpang tindih");
      }
    }
    const importedEntities = [
      ...nextObjects.map((item) => ({ kind: "object", item })),
      ...nextPlatforms.map((item) => ({ kind: "platform", item })),
    ].sort((a, b) => (a.item.creationOrder ?? Number.MAX_SAFE_INTEGER)
      - (b.item.creationOrder ?? Number.MAX_SAFE_INTEGER));
    const usedOrders = new Set();
    let importedOrder = 1;
    for (const { item } of importedEntities) {
      if (!Number.isSafeInteger(item.creationOrder) || usedOrders.has(item.creationOrder)) {
        while (usedOrders.has(importedOrder)) importedOrder += 1;
        item.creationOrder = importedOrder;
      }
      usedOrders.add(item.creationOrder);
      importedOrder = Math.max(importedOrder, item.creationOrder + 1);
    }
    clearActiveJump();
    elevationModel.replaceHeights(data.gridSize, nextElevations);
    syncWorldLevelReadout();
    platformModel.clear();
    for (const platform of nextPlatforms) platformModel.restore(platform);
    objectModel.clear();
    const pendingObjects = [...nextObjects];
    while (pendingObjects.length) {
      const readyIndex = pendingObjects.findIndex((object) => !object.supportObjectId
        || objectModel.getObjects().some((support) => support.id === object.supportObjectId));
      if (readyIndex < 0) throw new Error("Pijakan objek tidak valid");
      const [object] = pendingObjects.splice(readyIndex, 1);
      const bounds = objectBounds.get(object.id);
      if (!objectModel.restore(object, bounds)) throw new Error("Objek saling bertumpang tindih");
    }
    nextCreationOrder = importedOrder;
    activeObjectId = null;
    activePlatformId = null;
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

pickerToolButton?.addEventListener("click", () => updateSelectionMode("neutral"));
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
  platformModel.rotate(direction);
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
      platforms: platformModel.getPlatforms(),
      objects: objectModel.getObjects().map(({ id, definitionId, type, thickness, collision, creationOrder, col, row, supportPlatformId, supportObjectId }) => ({
        id, definitionId, type, thickness, collision, creationOrder, col, row, supportPlatformId, supportObjectId,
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

function compareSceneEvents(a, b) {
  const painterOrder = comparePainterOrder(a.item, b.item);
  if (painterOrder) return painterOrder;
  if (a.kind === "column" || b.kind === "column") {
    return a.kind === b.kind ? 0 : a.kind === "column" ? -1 : 1;
  }
  const aEntity = a.kind === "platform" || a.kind === "object";
  const bEntity = b.kind === "platform" || b.kind === "object";
  if (aEntity && bEntity) {
    return a.supportHeight - b.supportHeight || a.layer - b.layer;
  }
  if (a.kind === "platform-marker" || b.kind === "platform-marker") {
    return a.kind === b.kind ? 0 : a.kind === "platform-marker" ? 1 : -1;
  }
  if (a.kind === "overlay" || b.kind === "overlay") {
    return a.kind === b.kind ? a.layer - b.layer : a.kind === "overlay" ? 1 : -1;
  }
  return a.layer - b.layer;
}

function drawRaisedScene(
  context,
  width,
  height,
  elevatedTiles,
  objects,
  platforms,
  selectedTiles,
  hoveredEntity,
  bounds,
  strokeScale,
  showGrid
) {
  const events = elevatedTiles
    .filter((tile) => isTileInBounds(tile, bounds))
    .map((tile) => ({ kind: "column", item: tile, layer: 0 }));
  for (const platform of platforms) {
    const supportHeight = getTileHeightAt(platform.col, platform.row) + platform.airLevel;
    if (!isTileInBounds({ ...platform, height: supportHeight + platform.thickness / elevationStep }, bounds)) continue;
    events.push({
      kind: "platform",
      item: { ...platform, thickness: platform.thickness / elevationStep },
      definition: platformDefinition,
      supportHeight,
      layer: 1.5,
    });
  }
  for (const object of objects) {
    const definition = objectModel.getDefinition(object.definitionId, object.type);
    if (!definition) continue;
    const tileHeight = getObjectTileHeight(object, object.col, object.row);
    if (!isTileInBounds({ ...object, height: tileHeight + (object.thickness ?? definition.heightLevels) }, bounds)) continue;
    events.push({
      kind: "object",
      item: object,
      definition,
      supportHeight: tileHeight,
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
        fillColor: null,
        strokeColor: "rgba(175, 195, 220, 0.6)",
        layer: 2.5,
      });
    }
  }
  for (const tile of selectedTiles) {
    overlays.push({
      tile,
      fillColor: null,
      strokeColor: "#a78bfa",
      strokeWidth: strokeScale,
    });
  }
  for (const overlay of overlays) {
    events.push({ kind: "overlay", item: overlay.tile, overlay, layer: overlay.layer ?? 2 });
  }
  events.sort(compareSceneEvents);
  if (activePlatformId) {
    const activePlatform = platforms.find((platform) => platform.id === activePlatformId);
    if (activePlatform) events.push({
      kind: "platform-marker",
      item: { col: activePlatform.col, row: activePlatform.row },
      layer: 3,
    });
    events.sort(compareSceneEvents);
  }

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
    if (batchStyle.fillColor) {
      context.fillStyle = batchStyle.fillColor;
      context.fill();
    }
    if (batchStyle.strokeColor) {
      context.strokeStyle = batchStyle.strokeColor;
      context.lineWidth = batchStyle.strokeWidth ?? 2 * strokeScale;
      context.stroke();
    }
    batchStyle = null;
  };
  for (const event of events) {
    if (event.kind === "column") {
      flushOverlays();
      rendered += drawTileColumn(context, width, height, event.item, columnStyle);
      continue;
    }
    if (event.kind === "platform") {
      flushOverlays();
      drawCubeObject(context, width, height, event.item, event.definition, {
        getTileHeight: () => event.supportHeight,
        strokeWidth: strokeScale,
      });
      continue;
    }
    if (event.kind === "platform-marker") {
      const position = gridToScreen(event.item.col, event.item.row);
      context.beginPath();
      context.arc(width / 2 + position.x, height / 2 + position.y
        - getTileHeightAt(event.item.col, event.item.row) * elevationStep, strokeScale, 0, Math.PI * 2);
      context.fillStyle = "#3b82f6";
      context.fill();
      continue;
    }
    if (event.kind === "object") {
      flushOverlays();
      const drawObject = activeTool === "tile" ? drawCubeObjectWireframe : drawCubeObject;
      drawObject(context, width, height, event.item, event.definition, {
        getTileHeight: (col, row) => getObjectTileHeight(event.item, col, row),
        strokeWidth: strokeScale,
      });
      continue;
    }
    const overlay = event.overlay;
    if (isTileInBounds(overlay.tile, bounds)) {
      if (batchStyle !== null && (batchStyle.fillColor !== overlay.fillColor
        || batchStyle.strokeColor !== overlay.strokeColor
        || batchStyle.strokeWidth !== overlay.strokeWidth)) flushOverlays();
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

function drawHoveredEntityOutline(context, width, height, hoveredEntity, strokeScale) {
  if (!hoveredEntity) return;
  if (hoveredEntity.kind === "object") {
    const object = hoveredEntity.item;
    const definition = objectModel.getDefinition(object.definitionId, object.type);
    drawCubeObjectSelection(context, width, height, object, definition, {
      getTileHeight: (col, row) => getObjectTileHeight(object, col, row),
      strokeWidth: strokeScale,
      strokeColor: "#a78bfa",
    });
    return;
  }
  if (hoveredEntity.kind === "platform") {
    const platform = hoveredEntity.item;
    const item = { ...platform, thickness: platform.thickness / elevationStep };
    const supportHeight = getTileHeightAt(item.col, item.row) + item.airLevel;
    drawCubeObjectSelection(context, width, height, item, platformDefinition, {
      getTileHeight: () => supportHeight,
      strokeWidth: strokeScale,
      strokeColor: "#a78bfa",
    });
  }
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

function getMajorityTileLevel() {
  return elevationModel.getMajorityHeight();
}

function drawWorldAxesIfSelected(width, height) {
  if (axisMode !== "world") return;
  drawWorldAxes(context, width, height, {
    ...camera.getState(),
    pixelRatio: window.devicePixelRatio || 1,
    gridSize: inspector.getGridSize(),
    offsetY: camera.getState().offsetY - getMajorityTileLevel() * elevationStep,
    strokeWidth: 1,
    zHeight: 128,
  });
}

function drawUniformWorldSurface(context, width, height, gridSize, level, geometry, showGrid, strokeScale, bounds) {
  const elevationOffset = level * elevationStep;
  context.save();
  context.translate(0, -elevationOffset);
  if (geometry) {
    drawBoard(context, width, height, geometry, {
      fillColor: "#383838",
      strokeColor: showGrid ? "#4c4c4c" : null,
      strokeWidth: strokeScale,
    });
  } else {
    const half = gridSize / 2;
    const corners = [
      gridToScreen(-half, -half),
      gridToScreen(half, -half),
      gridToScreen(half, half),
      gridToScreen(-half, half),
    ];
    context.beginPath();
    context.moveTo(width / 2 + corners[0].x, height / 2 + corners[0].y);
    for (const corner of corners.slice(1)) context.lineTo(width / 2 + corner.x, height / 2 + corner.y);
    context.closePath();
    context.fillStyle = "#383838";
    context.fill();
    drawGrid(context, width, height, gridSize, gridSize, {
      showAxes: axisMode === "plane",
      showGrid,
      strokeScale,
      bounds,
      axisRotation: planeOrientation,
    });
  }
  if (geometry) {
    drawGrid(context, width, height, gridSize, gridSize, {
      showAxes: axisMode === "plane",
      showGrid: false,
      strokeScale,
      axisRotation: planeOrientation,
    });
  }
  drawWorldAxesIfSelected(width, height);
  context.restore();

  if (level <= 0) return;
  const half = gridSize / 2;
  const corners = [
    gridToScreen(-half, -half),
    gridToScreen(half, -half),
    gridToScreen(half, half),
    gridToScreen(-half, half),
  ].map((point) => ({ x: width / 2 + point.x, y: height / 2 + point.y }));
  const right = corners[1];
  const front = corners[2];
  const left = corners[3];
  const topRight = { x: right.x, y: right.y - elevationOffset };
  const topFront = { x: front.x, y: front.y - elevationOffset };
  const topLeft = { x: left.x, y: left.y - elevationOffset };
  context.beginPath();
  context.moveTo(topRight.x, topRight.y);
  context.lineTo(topFront.x, topFront.y);
  context.lineTo(front.x, front.y);
  context.lineTo(right.x, right.y);
  context.closePath();
  context.fillStyle = "#2d2d2d";
  context.fill();
  context.beginPath();
  context.moveTo(topFront.x, topFront.y);
  context.lineTo(topLeft.x, topLeft.y);
  context.lineTo(left.x, left.y);
  context.lineTo(front.x, front.y);
  context.closePath();
  context.fillStyle = "#252525";
  context.fill();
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
  const maxElevation = platformModel.getPlatforms().reduce((maxHeight, platform) => (
    Math.max(maxHeight, getTileHeightAt(platform.col, platform.row) + platform.airLevel + platform.thickness / elevationStep)
  ), Math.max(elevationModel.getMaxHeight(), activeJump?.airborneSupport ?? 0));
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
  let renderedGridLines = 0;
  const objects = objectModel.getObjects();
  const uniformElevation = elevationModel.getUniformHeight();
  const raisedUniformWorld = uniformElevation !== null && uniformElevation > 0;
  if (raisedUniformWorld) {
    drawUniformWorldSurface(context, width, height, gridSize, uniformElevation, boardGeometry, showGrid, strokeScale, visibleBounds);
    renderedTiles = gridTiles.length;
    visibleTiles = getVisibleGridTileCount(gridSize, visibleBounds);
    renderedGridLines = showGrid ? (boardGeometry?.lineCount ?? 2 * (gridSize + 1)) : 0;
  } else if (boardGeometry !== null) {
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

  const elevatedTiles = raisedUniformWorld ? [] : elevationModel.getElevatedTiles();
  renderedTiles += drawRaisedScene(
    context,
    width,
    height,
    elevatedTiles,
    objects,
    platformModel.getPlatforms(),
    selection.values(),
    interaction.getHoveredEntity(),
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

  const activePlatform = platformModel.getPlatforms().find((platform) => platform.id === activePlatformId);
  if (activePlatform) {
    const item = { ...activePlatform, thickness: activePlatform.thickness / elevationStep };
    const supportHeight = getTileHeightAt(item.col, item.row) + item.airLevel;
    if (isTileInBounds({ ...item, height: supportHeight + item.thickness }, visibleBounds)) {
      drawCubeObjectSelection(context, width, height, item, platformDefinition, {
        getTileHeight: () => supportHeight,
        strokeWidth: 2 * strokeScale,
        name: getPlatformDisplayName(activePlatform),
        nameSize: 11 * strokeScale,
      });
    }
  }

  const hoveredEntity = interaction.getHoveredEntity();
  drawHoveredEntityOutline(context, width, height, hoveredEntity, strokeScale);
  if (hoveredTile && !hoveredEntity) {
    const position = gridToScreen(hoveredTile.col, hoveredTile.row);
    drawTileOutline(
      context,
      width / 2 + position.x,
      height / 2 + position.y - (hoveredTile.height ?? 0) * elevationStep,
      "#ffffff",
      2 * strokeScale
    );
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
  const removedPlatforms = platformModel.retainWithinGrid(nextSize);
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
  if (nextSize > previousSize && worldLevel > 0) {
    for (let row = -nextCenter; row <= nextCenter; row += 1) {
      for (let col = -nextCenter; col <= nextCenter; col += 1) {
        if (Math.abs(col) <= previousCenter && Math.abs(row) <= previousCenter) continue;
        elevationModel.setHeightAt(col, row, worldLevel);
      }
    }
  }

  editorGridSize = nextSize;
  syncWorldLevelReadout();
  // Tile/objek yang sedang di-hover bisa jadi berada di luar grid baru (atau tingginya
  // berubah karena elevasi hantu dibuang). Tanpa ini, overlay hover lama tetap digambar
  // di posisi/tinggi usang walau tile itu sudah tidak ada — konsisten dengan setiap
  // operasi lain yang mengubah grid (import, rotate, reset camera) yang selalu me-refresh hover.
  interaction.refreshHover();
  if (!applyingHistory) recordCommand({ type: "resize", beforeSize: previousSize, afterSize: nextSize, removedTiles, removedObjects, removedPlatforms });
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    event.preventDefault();
    for (const dropdown of [cameraModeDropdown, axisModeDropdown, objectTypeDropdown]) {
      dropdown?.classList.remove("is-open");
      dropdown?.querySelector(".dropdown-trigger")?.setAttribute("aria-expanded", "false");
    }
    clearActiveJump();
    selection.clear();
    panel.showActive([]);
    activeObjectId = null;
    activePlatformId = null;
    cameraFollowMode = false;
    cameraModeDropdown?.querySelectorAll(".dropdown-option").forEach((option) => {
      option.classList.toggle("is-selected", option.dataset.value === "Lock");
    });
    const cameraModeLabel = cameraModeDropdown?.querySelector(".dropdown-label");
    if (cameraModeLabel) cameraModeLabel.textContent = "Lock";
    updateSelectionMode("neutral");
    syncObjectsPanel();
    document.activeElement?.blur?.();
    requestRender();
    return;
  }
  const target = event.target;
  const editing = target instanceof HTMLElement
    && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));
  if (editing) return;
  if (!event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey) {
    const quickAction = {
      Digit1: tileToolButton,
      Numpad1: tileToolButton,
      Digit2: objectToolButton,
      Numpad2: objectToolButton,
      Digit3: platformToolButton,
      Numpad3: platformToolButton,
      Digit4: resetCameraButton,
      Numpad4: resetCameraButton,
      Digit5: document.getElementById("rotate-clockwise"),
      Numpad5: document.getElementById("rotate-clockwise"),
    }[event.code];
    if (quickAction) {
      event.preventDefault();
      if (!event.repeat) quickAction.click();
      return;
    }
  }
  if (event.code === "Space" && activePlatformId
    && !event.ctrlKey && !event.metaKey && !event.altKey) {
    event.preventDefault();
    if (!event.repeat) changeActivePlatformProperty("airLevel", event.shiftKey ? -1 : 1);
    return;
  }
  if (event.code === "Space" && activeObjectId && activeTool !== "tile"
    && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey) {
    event.preventDefault();
    if (!event.repeat) startActiveJump();
    return;
  }
  if (activePlatformId && activeTool !== "tile"
    && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey) {
    const movement = {
      w: [-1, 0], ArrowUp: [-1, 0],
      a: [0, 1], ArrowLeft: [0, 1],
      s: [1, 0], ArrowDown: [1, 0],
      d: [0, -1], ArrowRight: [0, -1],
    }[event.key.length === 1 ? event.key.toLowerCase() : event.key];
    if (movement) {
      event.preventDefault();
      moveActivePlatform(movement[0], movement[1]);
      return;
    }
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
    if (!event.altKey && !event.shiftKey && event.key.toLowerCase() === "e") {
      event.preventDefault();
      document.getElementById("save-json")?.click();
    } else if (!event.altKey && !event.shiftKey && event.key.toLowerCase() === "i") {
      event.preventDefault();
      document.getElementById("import-json")?.click();
    } else if (event.key.toLowerCase() === "z") {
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
