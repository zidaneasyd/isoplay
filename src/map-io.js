import {
  MIN_GRID, MAX_GRID, MAX_ELEVATION, TILE_WIDTH, TILE_HEIGHT, ELEVATION_HEIGHT
} from "./config.js";
import { encodeHeightMapRLE, decodeHeightMapRLE } from "./map-codec.js";

export function createTerrainPayload({ gridSize, preset, heightMap, activeTiles }) {
  return {
    format: "isometric-wireframe-map",
    version: 1,
    gridSize,
    maxElevation: MAX_ELEVATION,
    tileMetrics: {
      width: TILE_WIDTH,
      height: TILE_HEIGHT,
      elevationStep: ELEVATION_HEIGHT
    },
    preset,
    encoding: "rle",
    rle: encodeHeightMapRLE(heightMap),
    activeTiles: Array.from(activeTiles)
  };
}

export function parseTerrainJSON(rawText, fileName = "map.json") {
  let data;
  try {
    data = JSON.parse(rawText);
  } catch {
    throw new Error("format JSON rusak.");
  }

  const gridSize = Number(data?.gridSize);
  if (!Number.isInteger(gridSize) || gridSize < MIN_GRID || gridSize > MAX_GRID) {
    throw new Error(`gridSize harus antara ${MIN_GRID}..${MAX_GRID}.`);
  }

  const expectedLen = gridSize * gridSize;
  let heightMap;
  if (Array.isArray(data.rle)) {
    heightMap = decodeHeightMapRLE(data.rle, expectedLen, MAX_ELEVATION);
  } else if (Array.isArray(data.heights) && data.heights.length === expectedLen) {
    heightMap = new Uint8Array(expectedLen);
    for (let i = 0; i < expectedLen; i++) {
      const value = data.heights[i];
      if (!Number.isInteger(value) || value < 0 || value > MAX_ELEVATION) {
        throw new Error("Nilai heights tidak valid.");
      }
      heightMap[i] = value;
    }
  } else {
    throw new Error("Struktur data elevasi tidak ditemukan.");
  }

  const activeTiles = new Set();
  if (Array.isArray(data.activeTiles)) {
    for (const index of data.activeTiles) {
      if (Number.isInteger(index) && index >= 0 && index < expectedLen) {
        activeTiles.add(index);
      }
    }
  }

  const preset = typeof data.preset === "string" && data.preset.trim()
    ? data.preset.trim()
    : `Impor (${fileName})`;

  return { gridSize, heightMap, activeTiles, preset };
}

export function downloadTerrainJSON(payload, gridSize) {
  const fileName = `iso-wireframe-${gridSize}x${gridSize}.json`;
  const blob = new Blob([JSON.stringify(payload)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
  return { fileName, sizeKB: (blob.size / 1024).toFixed(1) };
}

export function bindMapFileControls({ canvas, jsonFileInput, onImportText, onImportImage, onReadError }) {
  function isImageFile(file) {
    return Boolean(file && (
      file.type.startsWith("image/") ||
      /\.(png|jpe?g|webp|gif|bmp|svg|avif)$/i.test(file.name)
    ));
  }

  function handleImportedFile(file) {
    if (!file) return;
    file.text()
      .then(text => onImportText(text, file.name))
      .catch(onReadError);
  }

  jsonFileInput.addEventListener("change", e => {
    const file = e.target.files && e.target.files[0];
    handleImportedFile(file);
    jsonFileInput.value = "";
  });

  window.addEventListener("dragover", e => {
    e.preventDefault();
    canvas.classList.add("file-dragover");
  });

  window.addEventListener("dragleave", e => {
    if (e.relatedTarget === null) canvas.classList.remove("file-dragover");
  });

  window.addEventListener("drop", e => {
    e.preventDefault();
    canvas.classList.remove("file-dragover");
    const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (onImportImage && isImageFile(file)) {
      onImportImage(file);
    } else {
      handleImportedFile(file);
    }
  });

  return {
    openFilePicker: () => jsonFileInput.click()
  };
}
