import {
  MIN_GRID, MAX_GRID, MAX_ELEVATION, TILE_WIDTH, TILE_HEIGHT, ELEVATION_HEIGHT,
  MIN_ZOOM, MAX_ZOOM
} from "./config.js";
import { encodeHeightMapRLE, decodeHeightMapRLE } from "./map-codec.js";

function encodeElevationRows(heightMap, gridSize) {
  const rows = [];
  for (let r = 0; r < gridSize; r++) {
    const runs = [];
    let level = heightMap[r * gridSize];
    let tiles = 1;
    for (let c = 1; c < gridSize; c++) {
      const nextLevel = heightMap[r * gridSize + c];
      if (nextLevel === level) tiles++;
      else {
        runs.push({ level, tiles });
        level = nextLevel;
        tiles = 1;
      }
    }
    runs.push({ level, tiles });
    rows.push(runs);
  }
  return rows;
}

function decodeElevationRows(rows, gridSize) {
  if (!Array.isArray(rows) || rows.length !== gridSize) {
    throw new Error("Baris elevasi tidak sesuai ukuran grid.");
  }
  const heightMap = new Uint8Array(gridSize * gridSize);
  for (let r = 0; r < gridSize; r++) {
    const runs = rows[r];
    if (!Array.isArray(runs) || runs.length === 0) {
      throw new Error(`Baris elevasi ${r} tidak valid.`);
    }
    let column = 0;
    for (const run of runs) {
      if (
        !Number.isInteger(run?.level) || run.level < 0 || run.level > MAX_ELEVATION ||
        !Number.isInteger(run?.tiles) || run.tiles <= 0 || column + run.tiles > gridSize
      ) {
        throw new Error(`Rentang elevasi pada baris ${r} tidak valid.`);
      }
      heightMap.fill(run.level, r * gridSize + column, r * gridSize + column + run.tiles);
      column += run.tiles;
    }
    if (column !== gridSize) throw new Error(`Jumlah tile pada baris elevasi ${r} tidak lengkap.`);
  }
  return heightMap;
}

function encodeSelection(activeTiles, gridSize) {
  return Array.from(activeTiles, index => ({
    row: Math.floor(index / gridSize),
    column: index % gridSize
  }));
}

export function createTerrainPayload({
  gridSize, heightMap, activeTiles, objects = [], sprite = null, view = null
}) {
  return {
    format: "isometric-wireframe-map",
    version: 2,
    grid: {
      rows: gridSize,
      columns: gridSize,
      maxElevationLevel: MAX_ELEVATION,
      tile: {
        width: TILE_WIDTH,
        height: TILE_HEIGHT,
        elevationStep: ELEVATION_HEIGHT
      }
    },
    terrain: { elevationRows: encodeElevationRows(heightMap, gridSize) },
    selection: { tiles: encodeSelection(activeTiles, gridSize) },
    objects: objects.map(({ r, c, heightLevels = 8, color = "#168cff", widthPx = 1 }) => ({
      type: "vertical-line",
      tile: { row: r, column: c },
      heightLevels,
      style: { color, widthPx }
    })),
    sprite,
    view
  };
}

export function parseTerrainJSON(rawText, fileName = "map.json") {
  let data;
  try {
    data = JSON.parse(rawText);
  } catch {
    throw new Error("format JSON rusak.");
  }

  const version = Number(data?.version);
  const isStructured = version === 2;
  const gridSize = Number(isStructured ? data?.grid?.rows : data?.gridSize);
  if (!Number.isInteger(gridSize) || gridSize < MIN_GRID || gridSize > MAX_GRID) {
    throw new Error(`gridSize harus antara ${MIN_GRID}..${MAX_GRID}.`);
  }
  if (isStructured && Number(data.grid.columns) !== gridSize) {
    throw new Error("Jumlah baris dan kolom grid harus sama.");
  }

  const expectedLen = gridSize * gridSize;
  let heightMap;
  if (isStructured) {
    heightMap = decodeElevationRows(data.terrain?.elevationRows, gridSize);
  } else if (Array.isArray(data.rle)) {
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
  if (isStructured && Array.isArray(data.selection?.tiles)) {
    for (const tile of data.selection.tiles) {
      if (
        Number.isInteger(tile?.row) && tile.row >= 0 && tile.row < gridSize &&
        Number.isInteger(tile?.column) && tile.column >= 0 && tile.column < gridSize
      ) activeTiles.add(tile.row * gridSize + tile.column);
    }
  } else if (Array.isArray(data.activeTiles)) {
    for (const index of data.activeTiles) {
      if (Number.isInteger(index) && index >= 0 && index < expectedLen) {
        activeTiles.add(index);
      }
    }
  }

  const objects = [];
  if (Array.isArray(data.objects)) {
    for (const object of data.objects) {
      const row = object?.tile?.row;
      const column = object?.tile?.column;
      const heightLevels = object?.heightLevels ?? 8;
      const color = object?.style?.color ?? "#168cff";
      const widthPx = object?.style?.widthPx ?? 1;
      if (
        object?.type === "vertical-line" &&
        Number.isInteger(row) && row >= 0 && row < gridSize &&
        Number.isInteger(column) && column >= 0 && column < gridSize &&
        Number.isInteger(heightLevels) && heightLevels > 0 && heightLevels <= MAX_ELEVATION &&
        typeof color === "string" && /^#[\da-f]{6}$/i.test(color) &&
        Number.isFinite(widthPx) && widthPx > 0 && widthPx <= 32
      ) {
        objects.push({ r: row, c: column, heightLevels, color, widthPx });
      }
    }
  }

  let sprite;
  if (isStructured) {
    sprite = null;
  }
  if (isStructured && data.sprite !== null && data.sprite !== undefined) {
    const imageData = data.sprite?.image?.data;
    const width = data.sprite?.size?.width;
    const height = data.sprite?.size?.height;
    const x = data.sprite?.position?.x;
    const y = data.sprite?.position?.y;
    if (
      typeof imageData !== "string" || !imageData.startsWith("data:image/") ||
      !Number.isFinite(width) || width <= 0 || !Number.isFinite(height) || height <= 0 ||
      !Number.isFinite(x) || !Number.isFinite(y)
    ) throw new Error("Data sprite tidak valid.");
    sprite = {
      name: typeof data.sprite.name === "string" ? data.sprite.name : "sprite",
      imageData,
      width,
      height,
      x,
      y
    };
  }

  let view = null;
  const camera = data.view?.camera;
  if (
    camera && Number.isFinite(camera.zoom) && camera.zoom >= MIN_ZOOM && camera.zoom <= MAX_ZOOM &&
    Number.isFinite(camera.focus?.x) && Number.isFinite(camera.focus?.y)
  ) {
    view = {
      zoom: camera.zoom,
      focusX: camera.focus.x,
      focusY: camera.focus.y,
      wireframe: typeof data.view.wireframe === "boolean" ? data.view.wireframe : true,
      mapPreview: typeof data.view.mapPreview === "boolean" ? data.view.mapPreview : false
    };
  }

  return { gridSize, heightMap, activeTiles, objects, sprite, view };
}

export function downloadTerrainJSON(payload, gridSize) {
  const fileName = `iso-wireframe-${gridSize}x${gridSize}.json`;
  const blob = new Blob([`${JSON.stringify(payload, null, 2)}\n`], { type: "application/json" });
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
