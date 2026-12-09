import { MIN_GRID, MAX_GRID, MAX_ELEVATION, MAX_STORED_ELEVATION, TILE_WIDTH, TILE_HEIGHT, ELEVATION_HEIGHT } from "./config.js";
import { encodeHeightMapRLE, decodeHeightMapRLE } from "./heightmap-data.js";

export function createTerrainPayload({ gridSize, heightMap, currentPresetLabel, activeTiles }) {
  return {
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
}

export function parseTerrainImport(rawText, fileName = "map.json") {
  let data;
  try {
    data = JSON.parse(rawText);
  } catch {
    throw new Error("format JSON rusak.");
  }

  const nextSize = Number(data?.gridSize);
  if (!Number.isInteger(nextSize) || nextSize < MIN_GRID || nextSize > MAX_GRID) {
    throw new Error(`gridSize harus antara ${MIN_GRID}..${MAX_GRID}.`);
  }

  const expectedLen = nextSize * nextSize;
  let nextMap;
  if (Array.isArray(data.rle)) {
    nextMap = decodeHeightMapRLE(data.rle, expectedLen);
  } else if (Array.isArray(data.heights) && data.heights.length === expectedLen) {
    nextMap = new Uint8Array(expectedLen);
    for (let i = 0; i < expectedLen; i++) {
      const value = data.heights[i];
      if (!Number.isInteger(value) || value < 0 || value > MAX_STORED_ELEVATION) {
        throw new Error(`Nilai heights harus antara 0..${MAX_STORED_ELEVATION}.`);
      }
      nextMap[i] = value;
    }
  } else {
    throw new Error("Struktur data elevasi tidak ditemukan.");
  }

  const importedActiveTiles = new Set();
  if (Array.isArray(data.activeTiles)) {
    for (const idx of data.activeTiles) {
      if (Number.isInteger(idx) && idx >= 0 && idx < expectedLen) importedActiveTiles.add(idx);
    }
  }

  const nextLabel = typeof data.preset === "string" && data.preset.trim()
    ? data.preset.trim()
    : `Impor (${fileName})`;

  return { nextSize, nextMap, nextLabel, importedActiveTiles };
}

export function bindTerrainFileImport({ fileInput, target, svg, onFileText, onReadError }) {
  function handleFile(file) {
    if (!file) return;
    file.text()
      .then(text => onFileText(text, file.name))
      .catch(onReadError);
  }

  fileInput.addEventListener("change", event => {
    const file = event.target.files && event.target.files[0];
    handleFile(file);
    fileInput.value = "";
  });

  target.addEventListener("dragover", event => {
    event.preventDefault();
    svg.classList.add("file-dragover");
  });

  target.addEventListener("dragleave", event => {
    if (event.relatedTarget === null) svg.classList.remove("file-dragover");
  });

  target.addEventListener("drop", event => {
    event.preventDefault();
    svg.classList.remove("file-dragover");
    const file = event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0];
    handleFile(file);
  });
}
