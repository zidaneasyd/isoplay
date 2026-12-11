import { test } from "node:test";
import assert from "node:assert/strict";
import { HistoryManager } from "../../src/history.js";
import { encodeHeightMapRLE, decodeHeightMapRLE } from "../../src/map-codec.js";
import { parseTerrainJSON, createTerrainPayload } from "../../src/map-io.js";
import { pickTile, screenToWorld, projectToGridClamped, computeVisibleFrustum } from "../../src/geometry.js";
import { HW, HH, ELEVATION_HEIGHT, MAX_ELEVATION } from "../../src/config.js";

test("HistoryManager menggusur entri tertua di atas batas", () => {
  const h = new HistoryManager({ maxEntries: 3, maxBytes: 100 });
  for (let i = 0; i < 5; i++) h.push({ id: i, byteSize: 10 });
  assert.equal(h.undoCount, 3);
  assert.equal(h.takeUndo().id, 4);
  h.push({ id: 9, byteSize: 10 });
  assert.equal(h.redoCount, 0);
  assert.equal(h.bytesUsed, 30);
});

test("RLE round-trip", () => {
  const src = new Uint8Array([0, 0, 0, 3, 3, 16, 0, 1]);
  const out = decodeHeightMapRLE(encodeHeightMapRLE(src), src.length, MAX_ELEVATION);
  assert.deepEqual(Array.from(out), Array.from(src));
});

test("JSON peta round-trip lewat payload", () => {
  const heightMap = new Uint8Array(81);
  heightMap[40] = 5;
  const payload = createTerrainPayload({ gridSize: 9, preset: "x", heightMap, activeTiles: new Set([1, 2]) });
  const parsed = parseTerrainJSON(JSON.stringify(payload));
  assert.equal(parsed.gridSize, 9);
  assert.equal(parsed.heightMap[40], 5);
  assert.deepEqual([...parsed.activeTiles], [1, 2]);
});

test("parseTerrainJSON menolak data rusak", () => {
  assert.throws(() => parseTerrainJSON("{"), /rusak/);
  assert.throws(() => parseTerrainJSON(JSON.stringify({ gridSize: 3 })), /gridSize/);
});

test("pickTile pusat tiap tile datar mengembalikan tile itu", () => {
  const gridSize = 9;
  const state = { gridSize, currentMaxHeight: 0, heightMap: new Uint8Array(81), originX: 0, originY: -gridSize * HH };
  for (let r = 0; r < gridSize; r++) for (let c = 0; c < gridSize; c++) {
    const wx = state.originX + (r - c) * HW;
    const wy = state.originY + (r + c) * HH + HH;
    assert.deepEqual(pickTile(wx, wy, state, { HW, HH, ELEVATION_HEIGHT }), { r, c });
  }
});

test("pickTile memilih tile yang lebih depan saat ada elevasi", () => {
  const gridSize = 9;
  const heightMap = new Uint8Array(81);
  heightMap[4 * 9 + 4] = 8;
  const state = { gridSize, currentMaxHeight: 8, heightMap, originX: 0, originY: -gridSize * HH };
  const wx = 0, wy = state.originY + 8 * HH + HH - 8 * ELEVATION_HEIGHT;
  assert.deepEqual(pickTile(wx, wy, state, { HW, HH, ELEVATION_HEIGHT }), { r: 4, c: 4 });
});

test("screenToWorld dan projectToGridClamped", () => {
  assert.deepEqual(screenToWorld(110, 60, { panX: 10, panY: 20, zoom: 2 }), { x: 50, y: 20 });
  assert.deepEqual(projectToGridClamped(1e6, 1e6, { gridSize: 9, originX: 0, originY: 0 }, { HW, HH }), { r: 8, c: 8 });
});

test("frustum mencakup seluruh grid kecil di zoom 1", () => {
  const f = computeVisibleFrustum({ viewportW: 1280, viewportH: 720, panX: 640, panY: 360, zoom: 1,
    originX: 0, originY: -9 * HH, currentMaxHeight: 0, gridSize: 9 }, { HW, HH, ELEVATION_HEIGHT });
  assert.deepEqual([f.rMin, f.rMax, f.cMin, f.cMax], [0, 8, 0, 8]);
});
