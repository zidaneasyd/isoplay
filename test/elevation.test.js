import test from "node:test";
import assert from "node:assert/strict";
import { drawTiles, getVisibleTileBounds, isTileInBounds } from "../src/modules/rendering/renderer.js";
import { getTileAtPoint } from "../src/modules/interaction/tile-interaction.js";
import { screenToGrid, tileH, tileW } from "../src/modules/core/isometric.js";
import { createCamera } from "../src/modules/core/camera.js";

const W = 1440;
const H = 900;
const WALL_X = "#2d2d2d"; // sisi +X (tetangga col + 1)
const WALL_Y = "#252525"; // sisi +Y (tetangga row + 1)

// ---------- helper ----------
function recordingContext() {
  const fills = [];
  let path = [];
  return {
    fills,
    beginPath() { path = []; },
    moveTo(x, y) { path.push([x, y]); },
    lineTo(x, y) { path.push([x, y]); },
    closePath() {},
    arc() {},
    fill() { fills.push({ style: this.fillStyle, points: path.slice() }); },
    stroke() {},
  };
}

function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

// Selisih y titik puncak antara tinggi 1 dan 0 = langkah elevasi (px per level).
// Dikalibrasi dari renderer sendiri supaya tes tidak mengunci konstanta 8.
function measureElevationStep() {
  const top = (height) => {
    const ctx = recordingContext();
    drawTiles(ctx, W, H, [{ col: 0, row: 0, height, color: "#404040" }], { alreadySorted: true });
    return ctx.fills.at(-1).points[0][1];
  };
  return top(0) - top(1);
}
const STEP = measureElevationStep();

// Bounds persis seperti main.js: bounds kamera + perluasan maxElevation/4.
// Jika perluasan ini Anda pindahkan ke getVisibleTileBounds, hapus dua baris `+=`.
function boundsFor(camera, maxElevation) {
  const bounds = getVisibleTileBounds(camera, W, H);
  bounds.maxCol += maxElevation / 4;
  bounds.maxRow += maxElevation / 4;
  return bounds;
}

// Kotak layar sebuah kolom: dari puncak belah ketupat sampai dasar belah ketupat.
function columnScreenBox(tile, camera) {
  const { zoom, offsetX, offsetY } = camera.getState();
  const cx = W / 2 + offsetX + ((tile.col - tile.row) * tileW / 2) * zoom;
  const baseY = H / 2 + offsetY + ((tile.col + tile.row) * tileH / 2) * zoom;
  const topY = baseY - tile.height * STEP * zoom;
  return {
    left: cx - tileW / 2 * zoom, right: cx + tileW / 2 * zoom,
    top: topY - tileH / 2 * zoom, bottom: baseY + tileH / 2 * zoom,
  };
}

// ============================================================
// 1. Culling kolom tinggi (bug #1)
// ============================================================
test("culling: kolom yang kotak layarnya menyentuh viewport tidak pernah dibuang", () => {
  const cases = [];
  for (const zoom of [0.25, 1, 2.5]) {
    for (const [ox, oy] of [[0, 0], [-300, 200], [250, -180]]) {
      const camera = createCamera();
      camera.zoomAt(zoom, { x: W / 2, y: H / 2 }, W, H);
      camera.panBy(ox, oy);
      for (const height of [0, 1, 5, 10, 14, 20, 32]) {
        const bounds = boundsFor(camera, 32);
        for (let col = -25; col <= 25; col += 1) {
          for (let row = -25; row <= 25; row += 1) {
            const tile = { col, row, height };
            const box = columnScreenBox(tile, camera);
            const touches = box.right >= 0 && box.left <= W && box.bottom >= 0 && box.top <= H;
            if (touches && !isTileInBounds(tile, bounds)) cases.push({ zoom, ox, oy, height, col, row });
          }
        }
      }
    }
  }
  assert.equal(cases.length, 0,
    `${cases.length} kolom terlihat ikut terbuang, contoh: ${JSON.stringify(cases[0])}`);
});

test("culling: dasar di dalam layar tetapi puncak di atas layar tetap digambar", () => {
  const camera = createCamera();
  const bounds = boundsFor(camera, 40);
  const sum = Math.round((20 - H / 2) / (tileH / 2)); // dasar di y layar ~ 18
  const tile = { col: Math.floor(sum / 2), row: Math.ceil(sum / 2), height: 40 };
  assert.ok(isTileInBounds(tile, bounds), "kolom setinggi 40 dengan dasar di layar harus digambar");
});

test("culling: tile yang jelas di luar layar tetap dibuang (tidak over-inclusive)", () => {
  const camera = createCamera();
  const bounds = boundsFor(camera, 8);
  const margin = 64;
  let checked = 0;
  for (let col = -60; col <= 60; col += 3) {
    for (let row = -60; row <= 60; row += 3) {
      for (const height of [0, 4, 8]) {
        const tile = { col, row, height };
        const box = columnScreenBox(tile, camera);
        const farAway = box.right < -(margin + 150) || box.left > W + margin + 150
          || box.bottom < -(margin + 150) || box.top > H + margin + 150;
        if (!farAway) continue;
        checked += 1;
        assert.equal(isTileInBounds(tile, bounds), false, `harus dibuang: ${JSON.stringify(tile)}`);
      }
    }
  }
  assert.ok(checked > 500, "sampel tile jauh terlalu sedikit");
});

// ============================================================
// 2. Geometri dinding (invarian: dasar dinding menempel di sisi puncak tetangga)
// ============================================================
function drawSingle(tile, getTileHeight) {
  const ctx = recordingContext();
  drawTiles(ctx, W, H, [{ color: "#404040", ...tile }], { alreadySorted: true, getTileHeight });
  return ctx.fills;
}

test("dinding: tile terisolasi menggambar 2 dinding lalu puncak, dengan urutan dan warna tetap", () => {
  const fills = drawSingle({ col: 0, row: 0, height: 3 }, () => 0);
  assert.deepEqual(fills.map((f) => f.style), [WALL_X, WALL_Y, "#404040"]);
});

test("dinding: tinggi turunan = selisih tinggi dengan tetangga × langkah", () => {
  const h = 6;
  for (const neighbor of [0, 1, 4, 5]) {
    const fills = drawSingle({ col: 0, row: 0, height: h }, (c, r) => (c === 1 && r === 0 ? neighbor : 0));
    const wallX = fills.find((f) => f.style === WALL_X);
    const [a, b, bDrop, aDrop] = wallX.points;
    const expected = (h - neighbor) * STEP;
    assert.equal(bDrop[1] - b[1], expected, `neighbor=${neighbor}`);
    assert.equal(aDrop[1] - a[1], expected, `neighbor=${neighbor}`);
    // tepi atas dinding = sisi kanan-bawah puncak (sudut kanan -> sudut bawah)
    assert.equal(a[0] - b[0], tileW / 2);
    assert.equal(b[1] - a[1], tileH / 2);
  }
});

test("dinding: tidak digambar bila tetangga sama tinggi atau lebih tinggi", () => {
  for (const neighbor of [4, 5, 9]) {
    const fills = drawSingle({ col: 0, row: 0, height: 4 }, (c, r) => (c === 1 && r === 0 ? neighbor : 0));
    assert.equal(fills.some((f) => f.style === WALL_X), false, `neighbor=${neighbor}`);
    assert.equal(fills.some((f) => f.style === WALL_Y), true, "dinding +Y tidak terpengaruh");
  }
});

test("dinding: tile datar tidak menggambar dinding", () => {
  const fills = drawSingle({ col: 0, row: 0, height: 0, color: "#383838" }, () => 0);
  assert.equal(fills.some((f) => f.style === WALL_X || f.style === WALL_Y), false);
});

// ============================================================
// 3. Urutan painter
// ============================================================
test("painter: tile belakang -> dinding -> puncak -> tile depan", () => {
  const tiles = [
    { col: -1, row: -1, height: 0, color: "#111111" }, // belakang
    { col: 0, row: 0, height: 3, color: "#404040" },
    { col: 1, row: 1, height: 0, color: "#222222" }, // depan
  ];
  const ctx = recordingContext();
  drawTiles(ctx, W, H, tiles, { alreadySorted: true, getTileHeight: (c, r) => (c === 0 && r === 0 ? 3 : 0) });
  const order = ctx.fills.map((f) => f.style);
  const at = (style) => order.indexOf(style);
  assert.ok(at("#111111") < at(WALL_X), "tile belakang harus lebih dulu dari dinding");
  assert.ok(at(WALL_X) < at("#404040") && at(WALL_Y) < at("#404040"), "dinding sebelum puncaknya");
  assert.ok(at("#404040") < at("#222222"), "tile depan digambar terakhir");
});

test("painter: dua kolom berelevasi, yang col+row lebih besar menutupi yang lain", () => {
  const heights = { "0,0": 8, "1,0": 2 };
  const tiles = [
    { col: 0, row: 0, height: 8, color: "#404040" },
    { col: 1, row: 0, height: 2, color: "#414141" },
  ];
  const ctx = recordingContext();
  drawTiles(ctx, W, H, tiles, { alreadySorted: true, getTileHeight: (c, r) => heights[`${c},${r}`] ?? 0 });
  const order = ctx.fills.map((f) => f.style);
  assert.ok(order.indexOf("#404040") < order.indexOf("#414141"));
});

// ============================================================
// 4. Hit-test
// ============================================================
const centerPoint = (dx, dy) => ({ x: W / 2 + dx, y: H / 2 + dy });

test("hit-test: grid datar", () => {
  assert.deepEqual(getTileAtPoint(centerPoint(0, 0), W, H, 9), { col: 0, row: 0, height: 0 });
});

test("hit-test: puncak tile berelevasi dipilih pada posisi puncaknya, bukan posisi dasarnya", () => {
  const getH = (c, r) => (c === 0 && r === 0 ? 5 : 0);
  assert.deepEqual(getTileAtPoint(centerPoint(0, -5 * STEP), W, H, 9, getH), { col: 0, row: 0, height: 5 });
  // posisi dasar tertutup balok: yang terpilih harus tile di depannya/dalam kolom, bukan lantai (0,0)
  const atBase = getTileAtPoint(centerPoint(0, 0), W, H, 9, getH);
  assert.notDeepEqual(atBase, { col: 0, row: 0, height: 0 });
});

test("hit-test: tile depan yang lebih tinggi menutupi tile di belakangnya", () => {
  const getH = (c, r) => (c === 1 && r === 1 ? 6 : 0);
  const topOfFront = centerPoint(0, (1 + 1) * tileH / 2 - 6 * STEP);
  assert.deepEqual(getTileAtPoint(topOfFront, W, H, 9, getH), { col: 1, row: 1, height: 6 });
});

test("hit-test: klik pada dinding +X dan +Y memilih tile berelevasi itu (bug #3)", () => {
  const h = 10;
  const getH = (c, r) => (c === 0 && r === 0 ? h : 0);
  const topY = -h * STEP;
  const wallXMid = centerPoint(tileW / 4, topY + tileH / 4 + (h * STEP) / 2); // tengah dinding +X
  const wallYMid = centerPoint(-tileW / 4, topY + tileH / 4 + (h * STEP) / 2); // tengah dinding +Y
  assert.deepEqual(getTileAtPoint(wallXMid, W, H, 9, getH), { col: 0, row: 0, height: h }, "+X");
  assert.deepEqual(getTileAtPoint(wallYMid, W, H, 9, getH), { col: 0, row: 0, height: h }, "+Y");
});

test("hit-test: area 'dinding' antara dua tile sama tinggi tidak memilih tile itu", () => {
  const h = 6;
  const getH = (c, r) => ((c === 0 || c === 1) && r === 0 ? h : 0);
  const wallXMid = centerPoint(tileW / 4, -h * STEP + tileH / 4 + (h * STEP) / 2);
  const hit = getTileAtPoint(wallXMid, W, H, 9, getH);
  // tetangga +X setinggi sama -> tidak ada dinding; titik ini ada di badan kolom (1,0)
  assert.notDeepEqual(hit, { col: 0, row: 0, height: h });
});

test("hit-test: tile hantu di luar grid tidak pernah terpilih, walau puncaknya terproyeksi ke area papan", () => {
  const ghost = (c, r) => (c > 4 || r > 4 ? 30 : 0); // sisa elevasi di luar grid 9x9 (pusat = 4)
  // puncak hantu (6,6) setinggi 30 tampil di y = 6*32 - 30*STEP, di atas area papan
  const projected = centerPoint(0, 6 * tileH - 30 * STEP);
  const hit = getTileAtPoint(projected, W, H, 9, ghost);
  assert.ok(hit === null || (Math.abs(hit.col) <= 4 && Math.abs(hit.row) <= 4), `terpilih di luar grid: ${JSON.stringify(hit)}`);
  assert.equal(getTileAtPoint(centerPoint(5000, 5000), W, H, 9), null);
  assert.equal(getTileAtPoint(null, W, H, 9), null);
});

// Math.round(-0.3) === -0 dan deepStrictEqual membedakannya dari 0; normalkan.
const norm = (t) => (t ? { col: t.col + 0, row: t.row + 0, height: t.height + 0 } : t);

// Referensi: algoritma lama O(N^2), hanya puncak, urut dari depan.
function referencePick(point, gridSize, heightAt) {
  const center = (gridSize - 1) / 2;
  const order = [];
  for (let row = -center; row <= center; row += 1) for (let col = -center; col <= center; col += 1) order.push({ col, row });
  order.sort((a, b) => (a.col + a.row) - (b.col + b.row) || (a.col - a.row) - (b.col - b.row));
  for (let i = order.length - 1; i >= 0; i -= 1) {
    const { col, row } = order[i];
    const h = heightAt(col, row);
    const g = screenToGrid(point.x - W / 2, point.y - H / 2 + h * STEP);
    if (Math.round(g.col) === col && Math.round(g.row) === row) return { col, row, height: h };
  }
  return null;
}

function insideWallOfAnyTile(point, gridSize, heightAt) {
  const center = (gridSize - 1) / 2;
  const px = point.x - W / 2;
  const py = point.y - H / 2;
  for (let row = -center; row <= center; row += 1) {
    for (let col = -center; col <= center; col += 1) {
      const h = heightAt(col, row);
      if (h <= 0) continue;
      const cx = (col - row) * tileW / 2;
      const topY = (col + row) * tileH / 2 - h * STEP;
      for (const [dc, dr] of [[1, 0], [0, 1]]) {
        const drop = (h - heightAt(col + dc, row + dr)) * STEP;
        if (drop <= 0) continue;
        // dinding = jajar genjang; uji lewat dua sisi miring + rentang x
        const x0 = dc === 1 ? cx : cx - tileW / 2;
        const x1 = dc === 1 ? cx + tileW / 2 : cx;
        if (px < x0 || px > x1) continue;
        const t = (px - x0) / (x1 - x0);
        const edgeY = dc === 1 ? topY + tileH / 2 * (1 - t) : topY + tileH / 2 * t;
        if (py >= edgeY - 0.5 && py <= edgeY + drop + 0.5) return true;
      }
    }
  }
  return false;
}

test("hit-test: hasil sama dengan referensi O(N^2) pada peta tinggi acak (di luar area dinding)", () => {
  const rand = seeded(20261129);
  for (const gridSize of [9, 15]) {
    const center = (gridSize - 1) / 2;
    const map = new Map();
    for (let row = -center; row <= center; row += 1) {
      for (let col = -center; col <= center; col += 1) {
        if (rand() < 0.45) map.set(`${col},${row}`, Math.floor(rand() * 9));
      }
    }
    const heightAt = (c, r) => (Math.abs(c) > center || Math.abs(r) > center ? 0 : map.get(`${c},${r}`) ?? 0);
    let compared = 0;
    for (let i = 0; i < 1500; i += 1) {
      const col = Math.round((rand() * 2 - 1) * center);
      const row = Math.round((rand() * 2 - 1) * center);
      const h = heightAt(col, row);
      const cx = (col - row) * tileW / 2;
      const cy = (col + row) * tileH / 2 - h * STEP;
      const jitterX = (rand() - 0.5) * tileW * 0.6;
      const jitterY = (rand() - 0.5) * tileH * 0.6;
      const point = { x: W / 2 + cx + jitterX, y: H / 2 + cy + jitterY };
      if (insideWallOfAnyTile(point, gridSize, heightAt)) continue;
      assert.deepEqual(norm(getTileAtPoint(point, W, H, gridSize, heightAt)),
        norm(referencePick(point, gridSize, heightAt)), `grid ${gridSize}, titik ${JSON.stringify(point)}`);
      compared += 1;
    }
    assert.ok(compared > 800, `sampel terlalu sedikit (${compared})`);
  }
});

test("hit-test: jumlah pembacaan tinggi per query tidak lagi O(N^2) pada grid 99x99", () => {
  let reads = 0;
  const heightAt = (c, r) => { reads += 1; return c === 0 && r === 0 ? 8 : 0; };
  for (let i = 0; i < 20; i += 1) getTileAtPoint(centerPoint(-700 + i, -420), W, H, 99, heightAt);
  assert.ok(reads / 20 < 500, `rata-rata ${reads / 20} pembacaan per query (referensi lama: 9801)`);
});
