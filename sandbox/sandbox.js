import {
  createBoardGeometry,
  drawBoard,
  drawGrid,
  drawTileColumn,
  getVisibleTileBounds,
  isTileInBounds,
} from "../src/modules/rendering/renderer.js?v=render-8";
import {
  drawCubeObject,
  drawCubeObjectSelection,
} from "../src/modules/rendering/object-renderer.js?v=object-wireframe-1";
import { createCamera } from "../src/modules/core/camera.js?v=camera-1";
import { elevationStep, gridToScreen } from "../src/modules/core/isometric.js";

const canvas = document.getElementById("plane");
const context = canvas.getContext("2d");
const jumpDuration = 700;
let activeJump = null;
const actorDefinition = {
  id: "cube",
  heightLevels: 4,
  colors: { top: "#9e9e9e", right: "#848484", left: "#6c6c6c", outline: null },
};
const defaultDefinition = {
  ...actorDefinition,
  colors: { top: "#404040", right: "#2d2d2d", left: "#252525", outline: null },
};
const platformDefinition = {
  id: "platform",
  heightLevels: 1,
  colors: { top: "#383838", right: "#303030", left: "#252525", outline: null },
};
function getObjectDefinition(object) {
  return object.type === "actor" ? actorDefinition : defaultDefinition;
}

let plane = {
  gridSize: 9,
  elevations: [],
  platforms: [],
  objects: [{ id: "object-1", definitionId: "cube", type: "default", thickness: 4, collision: true, col: 0, row: 0 }],
  activeObjectId: "object-1",
  showGrid: true,
  planeOrientation: 0,
  cameraFollowMode: false,
  camera: { offsetX: 0, offsetY: 0, zoom: 1 },
};

function validCell(cell, gridSize) {
  const center = (gridSize - 1) / 2;
  return Number.isInteger(cell.col) && Number.isInteger(cell.row)
    && Math.abs(cell.col) <= center && Math.abs(cell.row) <= center;
}

function applyPlaneSnapshot(snapshot) {
  if (!snapshot || snapshot.version !== 1
    || !Number.isInteger(snapshot.gridSize)
    || snapshot.gridSize < 1 || snapshot.gridSize > 301 || snapshot.gridSize % 2 === 0) return false;

  const gridSize = snapshot.gridSize;
  const elevations = Array.isArray(snapshot.elevations)
    ? snapshot.elevations.filter((tile) => validCell(tile, gridSize)
      && Number.isInteger(tile.height) && tile.height > 0 && tile.height <= 32)
      .map(({ col, row, height }) => ({ col, row, height, color: "#404040" }))
    : [];
  const objects = Array.isArray(snapshot.objects)
    ? snapshot.objects.filter((object) => object.definitionId === "cube" && validCell(object, gridSize))
      .map(({ id, definitionId, type, thickness, collision, col, row, supportPlatformId }) => ({
        id, definitionId, type: type === "actor" ? "actor" : "default",
        thickness: Number.isInteger(thickness) ? Math.max(1, Math.min(255, thickness)) : 4,
        collision: collision !== false, col, row, supportPlatformId: supportPlatformId ?? null,
      }))
    : [];
  const platforms = Array.isArray(snapshot.platforms)
    ? snapshot.platforms.filter((platform) => validCell(platform, gridSize)
      && Number.isInteger(platform.thickness) && platform.thickness >= 8
      && platform.thickness <= 255 * 8 && platform.thickness % 8 === 0)
      .map(({ id, col, row, thickness, airLevel, creationOrder }) => ({
        id, col, row, thickness, airLevel: Number.isInteger(airLevel) ? Math.max(0, Math.min(255, airLevel)) : 0,
        creationOrder,
      }))
    : [];
  if (objects.length === 0) {
    objects.push({ id: "object-1", definitionId: "cube", type: "default", thickness: 4, collision: true, col: 0, row: 0 });
  }
  const camera = snapshot.camera ?? {};
  const zoom = Number.isFinite(camera.zoom) ? Math.min(4, Math.max(.25, camera.zoom)) : 1;

  clearActiveJump();
  plane = {
    gridSize,
    elevations,
    platforms,
    objects,
    activeObjectId: objects[0].id,
    showGrid: snapshot.showGrid !== false,
    planeOrientation: Number.isInteger(snapshot.planeOrientation) ? snapshot.planeOrientation : 0,
    cameraFollowMode: snapshot.cameraFollowMode === true,
    camera: {
      zoom,
      offsetX: Number.isFinite(camera.offsetX) ? camera.offsetX : 0,
      offsetY: Number.isFinite(camera.offsetY) ? camera.offsetY : 0,
    },
  };
  updateCameraFollow();
  render();
  return true;
}

function comparePainterOrder(a, b) {
  return (a.col + a.row) - (b.col + b.row)
    || (a.col - a.row) - (b.col - b.row);
}

function compareRenderEvents(a, b) {
  const painter = comparePainterOrder(a.item, b.item);
  if (painter) return painter;
  if (a.kind === "tile" || b.kind === "tile") {
    return a.kind === b.kind ? 0 : a.kind === "tile" ? -1 : 1;
  }
  if (["platform", "object"].includes(a.kind) && ["platform", "object"].includes(b.kind)) {
    return a.supportHeight - b.supportHeight || a.layer - b.layer;
  }
  return a.layer - b.layer;
}

function getActiveObject() {
  return plane.objects.find((object) => object.id === plane.activeObjectId) ?? null;
}

function getObjectName(object) {
  const match = object?.id?.match(/(\d+)$/);
  return match ? `Object ${match[1].padStart(2, "0")}` : "Object";
}

function getTileHeight(col, row) {
  return plane.elevations.find((tile) => tile.col === col && tile.row === row)?.height ?? 0;
}

function getPlatformTop(platform) {
  return getTileHeight(platform.col, platform.row) + platform.airLevel + platform.thickness / 8;
}

function getObjectSupportHeight(object) {
  const platform = plane.platforms.find((item) => item.id === object.supportPlatformId
    && item.col === object.col && item.row === object.row);
  return platform ? getPlatformTop(platform) : getTileHeight(object.col, object.row);
}

function isObjectClearAtSupport(object, col, row, supportHeight) {
  const objectTop = supportHeight + (object.thickness ?? 4);
  return !plane.platforms.some((platform) => {
    if (platform.col !== col || platform.row !== row) return false;
    const bottom = getTileHeight(col, row) + platform.airLevel;
    return bottom < objectTop && supportHeight < getPlatformTop(platform);
  });
}

function getObjectSupportCandidates(object, col, row) {
  const candidates = [{ height: getTileHeight(col, row), platformId: null }];
  for (const platform of plane.platforms) {
    if (platform.col === col && platform.row === row) {
      candidates.push({ height: getPlatformTop(platform), platformId: platform.id });
    }
  }
  return candidates.filter(({ height }) => isObjectClearAtSupport(object, col, row, height))
    .sort((a, b) => b.height - a.height);
}

function updateCameraFollow(object = getActiveObject()) {
  if (!plane.cameraFollowMode || !object) return;
  const position = gridToScreen(object.col, object.row);
  const tileHeight = activeJump?.objectId === object.id ? activeJump.airborneSupport : getObjectSupportHeight(object);
  plane.camera.offsetX = -position.x * plane.camera.zoom;
  plane.camera.offsetY = -(position.y - tileHeight * elevationStep) * plane.camera.zoom;
}

function getJumpLift(object) {
  if (!activeJump || activeJump.objectId !== object.id) return 0;
  return Math.max(0, activeJump.airborneSupport - getObjectSupportHeight(object));
}

function getObjectTileHeight(object, col, row) {
  if (activeJump?.objectId === object.id && col === object.col && row === object.row) {
    return activeJump.airborneSupport;
  }
  if (col === object.col && row === object.row) return getObjectSupportHeight(object);
  return getTileHeight(col, row);
}

function startJump() {
  const object = getActiveObject();
  if (!object || object.type !== "actor" || activeJump) return;
  const supportHeight = getObjectSupportHeight(object);
  const objectHeight = object.thickness ?? 4;
  const overheadPlatforms = plane.platforms
    .filter((platform) => platform.col === object.col && platform.row === object.row)
    .map((platform) => getTileHeight(object.col, object.row) + platform.airLevel)
    .filter((bottom) => bottom > supportHeight);
  const ceilingHeight = overheadPlatforms.length ? Math.min(...overheadPlatforms) - objectHeight : Infinity;
  const airborneSupport = Math.min(supportHeight + 3, ceilingHeight);
  if (airborneSupport <= supportHeight) return;
  activeJump = {
    objectId: object.id,
    airborneSupport,
    timeoutId: window.setTimeout(() => {
      activeJump = null;
      updateCameraFollow(object);
      render();
    }, jumpDuration),
  };
  updateCameraFollow(object);
  render();
}

function clearActiveJump() {
  if (!activeJump) return;
  window.clearTimeout(activeJump.timeoutId);
  activeJump = null;
}

function moveActiveObject(deltaCol, deltaRow) {
  const object = getActiveObject();
  if (!object) return false;
  const col = object.col + deltaCol;
  const row = object.row + deltaRow;
  const center = (plane.gridSize - 1) / 2;
  if (Math.abs(col) > center || Math.abs(row) > center) return false;
  if (object.collision !== false && plane.objects.some((other) => (
    other.id !== object.id && other.collision !== false && other.col === col && other.row === row
  ))) return false;

  const currentSupport = getObjectSupportHeight(object);
  const support = getObjectSupportCandidates(object, col, row).find((candidate) => (
    activeJump?.objectId === object.id
      ? candidate.height <= activeJump.airborneSupport
      : Math.abs(candidate.height - currentSupport) <= 2
  ));
  if (!support) return false;
  const destinationSupport = support.height;
  if (activeJump?.objectId === object.id) {
    if (destinationSupport > activeJump.airborneSupport) return false;
  } else if (Math.abs(destinationSupport - currentSupport) > 2) {
    return false;
  }
  object.col = col;
  object.row = row;
  object.supportPlatformId = support.platformId;
  updateCameraFollow(object);
  render();
  return true;
}

function selectNextObject() {
  if (plane.objects.length === 0) return;
  const activeIndex = plane.objects.findIndex((object) => object.id === plane.activeObjectId);
  clearActiveJump();
  plane.activeObjectId = plane.objects[(activeIndex + 1) % plane.objects.length].id;
  updateCameraFollow();
  render();
}

function render() {
  const pixelRatio = window.devicePixelRatio || 1;
  const width = window.innerWidth;
  const height = window.innerHeight;
  canvas.width = Math.round(width * pixelRatio);
  canvas.height = Math.round(height * pixelRatio);
  context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  context.clearRect(0, 0, width, height);

  const camera = createCamera();
  camera.zoomAt(plane.camera.zoom, { x: width / 2, y: height / 2 }, width, height);
  camera.panBy(plane.camera.offsetX, plane.camera.offsetY);
  context.save();
  camera.applyToContext(context, width, height);

  const boardGeometry = createBoardGeometry(plane.gridSize);
  const strokeScale = 1 / plane.camera.zoom;
  drawBoard(context, width, height, boardGeometry, {
    fillColor: "#383838",
    strokeColor: plane.showGrid ? "#4c4c4c" : null,
    strokeWidth: strokeScale,
  });
  drawGrid(context, width, height, plane.gridSize, plane.gridSize, {
    showAxes: false,
    showGrid: false,
    strokeScale,
    axisRotation: plane.planeOrientation,
  });
  const heights = new Map(plane.elevations.map((tile) => [`${tile.col},${tile.row}`, tile.height]));
  const getTileHeight = (col, row) => heights.get(`${col},${row}`) ?? 0;
  const bounds = getVisibleTileBounds(camera, width, height);
  const maxElevation = plane.platforms.reduce((max, platform) => (
    Math.max(max, (getTileHeight(platform.col, platform.row) + platform.airLevel + platform.thickness / 8))
  ), plane.elevations.reduce((max, tile) => Math.max(max, tile.height), 0));
  const jumpAllowance = activeJump ? 3 : 0;
  bounds.maxCol += (maxElevation + jumpAllowance) / 4;
  bounds.maxRow += (maxElevation + jumpAllowance) / 4;
  const events = [];

  for (const tile of plane.elevations) {
    if (isTileInBounds(tile, bounds)) events.push({ kind: "tile", item: tile, layer: 0 });
  }
  for (const platform of plane.platforms) {
    const supportHeight = getTileHeight(platform.col, platform.row) + platform.airLevel;
    const item = { ...platform, thickness: platform.thickness / 8 };
    if (isTileInBounds({ ...item, height: supportHeight + item.thickness }, bounds)) {
      events.push({ kind: "platform", item, definition: platformDefinition, supportHeight, layer: 0.5 });
    }
  }
  for (const object of plane.objects) {
    const definition = getObjectDefinition(object);
    const supportHeight = getObjectTileHeight(object, object.col, object.row);
    if (isTileInBounds({ ...object, height: supportHeight + (object.thickness ?? definition.heightLevels) }, bounds)) {
      events.push({ kind: "object", item: object, definition, supportHeight, layer: 1 });
    }
  }
  events.sort(compareRenderEvents);

  for (const event of events) {
    if (event.kind === "tile") {
      drawTileColumn(context, width, height, event.item, {
        bounds,
        strokeColor: plane.showGrid ? "#4c4c4c" : null,
        strokeWidth: strokeScale,
        getTileHeight,
      });
    } else if (event.kind === "platform") {
      drawCubeObject(context, width, height, event.item, event.definition, {
        getTileHeight: () => event.supportHeight,
        strokeWidth: strokeScale,
      });
    } else {
      const objectTileHeight = (col, row) => getObjectTileHeight(event.item, col, row);
      drawCubeObject(context, width, height, event.item, event.definition, {
        getTileHeight: objectTileHeight,
        strokeWidth: strokeScale,
      });
      if (event.item.id === plane.activeObjectId) {
        drawCubeObjectSelection(context, width, height, event.item, event.definition, {
          getTileHeight: objectTileHeight,
          strokeWidth: 2 * strokeScale,
          name: getObjectName(event.item),
          nameSize: 11 * strokeScale,
        });
      }
    }
  }
  context.restore();
}

window.addEventListener("resize", render);
window.addEventListener("keydown", (event) => {
  const target = event.target;
  if (target instanceof HTMLElement
    && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))) return;

  if (event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey
    && event.key.toLowerCase() === "n") {
    event.preventDefault();
    selectNextObject();
    return;
  }
  if (event.code === "Space" && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey) {
    event.preventDefault();
    if (!event.repeat) startJump();
    return;
  }
  if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
  const movement = {
    w: [-1, 0], ArrowUp: [-1, 0],
    a: [0, 1], ArrowLeft: [0, 1],
    s: [1, 0], ArrowDown: [1, 0],
    d: [0, -1], ArrowRight: [0, -1],
  }[event.key.length === 1 ? event.key.toLowerCase() : event.key];
  if (movement) {
    event.preventDefault();
    if (!event.repeat || activeJump?.objectId === plane.activeObjectId) {
      moveActiveObject(movement[0], movement[1]);
    }
  }
});
render();

const channelId = new URLSearchParams(window.location.search).get("channel");
if (channelId && "BroadcastChannel" in window) {
  const channel = new BroadcastChannel(`isoplay-sandbox-${channelId}`);
  channel.addEventListener("message", (event) => {
    if (event.data?.type !== "plane-snapshot") return;
    if (applyPlaneSnapshot(event.data.snapshot)) channel.postMessage({ type: "snapshot-received" });
    channel.close();
  }, { once: true });
  channel.postMessage({ type: "sandbox-ready" });
}
