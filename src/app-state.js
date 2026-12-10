import { MIN_GRID, MAX_ELEVATION, HH } from "./config.js";

export function createAppState({ viewportW = window.innerWidth, viewportH = window.innerHeight } = {}) {
  const gridSize = MIN_GRID;
  return {
    gridSize,
    originX: 0,
    originY: -gridSize * HH,
    heightMap: new Uint8Array(gridSize * gridSize),
    currentMaxHeight: 0,
    currentPresetLabel: "1 — Datar",
    heightHistogram: new Uint32Array(MAX_ELEVATION + 1),

    viewportW,
    viewportH,
    zoom: 1,
    panX: viewportW / 2,
    panY: viewportH / 2,

    dirtyCamera: true,
    dirtyTerrain: true,
    dirtySelection: true,
    dirtyHover: true,
    lastCullSignature: "",
    cachedFrustum: null,

    pendingResizeDelta: 0,
    resizeThrottleTimer: null,
    activeTiles: new Set(),
    hoveredTile: null,
    inputState: { isSpacePressed: false, heldKeys: new Set() },
    continuousFpsMonitor: false
  };
}
