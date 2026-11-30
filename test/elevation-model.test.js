import test from "node:test";
import assert from "node:assert/strict";
import { createElevationModel } from "../src/modules/models/elevation-model.js";
import { createGridTiles } from "../src/modules/models/grid-model.js";
import { MAX_ELEVATION } from "../src/modules/core/isometric.js";

function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

function boundModel(size) {
  const model = createElevationModel(size, MAX_ELEVATION);
  const tiles = createGridTiles(size);
  model.bindTiles(tiles);
  return { model, tiles };
}

test("model: nilai di luar grid dibaca 0 dan penulisan di luar grid ditolak", () => {
  const { model } = boundModel(9);
  assert.equal(model.getHeightAt(5, 0), 0);
  assert.equal(model.getHeightAt(0, -5), 0);
  assert.equal(model.setHeightAt(5, 0, 3), false);
  assert.equal(model.getHeightAt(5, 0), 0);
  assert.equal(model.getMaxHeight(), 0);
});

test("model: penulisan tidak valid ditolak dan tidak mengubah apa pun", () => {
  const { model } = boundModel(9);
  for (const bad of [-1, 1.5, NaN, Infinity, MAX_ELEVATION + 1, Number.MAX_SAFE_INTEGER, "3", null]) {
    assert.equal(model.setHeightAt(0, 0, bad), false, `harus menolak ${String(bad)}`);
  }
  assert.equal(model.getHeightAt(0, 0), 0);
  assert.equal(model.getElevatedTiles().length, 0);
  assert.equal(model.setHeightAt(0, 0, MAX_ELEVATION), true, "batas atas inklusif");
  assert.equal(model.getMaxHeight(), MAX_ELEVATION);
});

test("model: menulis nilai yang sama mengembalikan false (tidak ada perubahan semu)", () => {
  const { model } = boundModel(9);
  assert.equal(model.setHeightAt(1, 1, 4), true);
  assert.equal(model.setHeightAt(1, 1, 4), false);
});

test("model: resize mengecil membuang elevasi di luar grid dan max ikut turun", () => {
  const { model } = boundModel(15);
  model.setHeightAt(7, 0, 20); // di luar grid 9 (pusat 4)
  model.setHeightAt(2, 2, 5);
  assert.equal(model.getMaxHeight(), 20);
  assert.equal(model.resize(9), true);
  assert.equal(model.getHeightAt(7, 0), 0);
  assert.equal(model.getHeightAt(2, 2), 5);
  assert.equal(model.getMaxHeight(), 5, "max tidak boleh memuat tile yang sudah terbuang");
  assert.equal(model.resize(9), false);
});

test("model: resize membesar mempertahankan elevasi yang ada pada koordinat yang sama", () => {
  const { model } = boundModel(9);
  model.setHeightAt(-3, 4, 7);
  model.setHeightAt(4, -4, 2);
  model.resize(21);
  assert.equal(model.getHeightAt(-3, 4), 7);
  assert.equal(model.getHeightAt(4, -4), 2);
  assert.equal(model.getHeightAt(10, 10), 0);
});

test("model: replaceHeights menolak ukuran yang tidak cocok dan tipe selain Uint8Array", () => {
  const { model } = boundModel(9);
  assert.throws(() => model.replaceHeights(9, new Uint8Array(80)), TypeError);
  assert.throws(() => model.replaceHeights(9, new Array(81).fill(0)), TypeError);
  assert.equal(model.getMaxHeight(), 0);
});

test("model: bindTiles menyelaraskan tinggi dan warna tile dengan peta tinggi", () => {
  const model = createElevationModel(9, MAX_ELEVATION);
  const heights = new Uint8Array(81);
  heights[(0 + 4) * 9 + (0 + 4)] = 3;
  model.replaceHeights(9, heights);
  const tiles = createGridTiles(9);
  model.bindTiles(tiles);
  const raised = tiles.find((t) => t.col === 0 && t.row === 0);
  assert.equal(raised.height, 3);
  assert.equal(raised.color, "#404040");
  assert.equal(tiles.find((t) => t.col === 1 && t.row === 0).color, "#383838");
  assert.deepEqual(model.getElevatedTiles(), [raised]);
  assert.equal(model.getMaxHeight(), 3);
});

test("model: properti — setelah operasi acak, max dan daftar tile berelevasi sama dengan brute-force", () => {
  const rand = seeded(20261130);
  let size = 11;
  let { model, tiles } = boundModel(size);
  for (let step = 0; step < 4000; step += 1) {
    const action = rand();
    if (action < 0.9) {
      const center = (size - 1) / 2;
      const col = Math.round((rand() * 2 - 1) * (center + 1)); // sesekali di luar grid
      const row = Math.round((rand() * 2 - 1) * (center + 1));
      const height = rand() < 0.35 ? 0 : Math.floor(rand() * (MAX_ELEVATION + 1));
      model.setHeightAt(col, row, height);
    } else if (action < 0.96) {
      size = [9, 11, 15, 21][Math.floor(rand() * 4)];
      model.resize(size);
      tiles = createGridTiles(size);
      model.bindTiles(tiles);
    } else {
      size = [9, 11, 15][Math.floor(rand() * 3)];
      const next = new Uint8Array(size * size);
      for (let i = 0; i < next.length; i += 1) if (rand() < 0.2) next[i] = 1 + Math.floor(rand() * MAX_ELEVATION);
      model.replaceHeights(size, next);
      tiles = createGridTiles(size);
      model.bindTiles(tiles);
    }

    if (step % 25 === 0) {
      const expectedRaised = tiles.filter((t) => model.getHeightAt(t.col, t.row) > 0);
      const expectedMax = expectedRaised.reduce((m, t) => Math.max(m, model.getHeightAt(t.col, t.row)), 0);
      assert.equal(model.getMaxHeight(), expectedMax, `langkah ${step}: max salah`);
      assert.deepEqual(model.getElevatedTiles(), expectedRaised, `langkah ${step}: daftar/urutan painter salah`);
      for (const tile of tiles) {
        assert.equal(tile.height, model.getHeightAt(tile.col, tile.row), `langkah ${step}: height tile tidak sinkron`);
        assert.equal(tile.color, tile.height > 0 ? "#404040" : "#383838");
      }
    }
  }
});

test("model: menurunkan 9801 tile sekaligus tidak memindai ulang seluruh tile (anggaran O(N))", () => {
  const size = 99;
  const model = createElevationModel(size, MAX_ELEVATION);
  const tiles = createGridTiles(size);
  let heightReads = 0;
  for (const tile of tiles) {
    let value = 0;
    Object.defineProperty(tile, "height", {
      configurable: true,
      get() { heightReads += 1; return value; },
      set(next) { value = next; },
    });
  }
  model.bindTiles(tiles);
  for (const tile of tiles) model.setHeightAt(tile.col, tile.row, 2);
  heightReads = 0;
  for (const tile of tiles) model.setHeightAt(tile.col, tile.row, 1); // tiap panggilan menyentuh tinggi maksimum
  assert.equal(model.getMaxHeight(), 1);
  assert.ok(heightReads < 100_000,
    `${heightReads} pembacaan tinggi; implementasi kuadratik membaca ~96 juta`);
});

test("rotasi kiri mengubah matriks elevasi sesuai koordinat, rotasi empat kali kembali persis", () => {
  const model = createElevationModel(3, MAX_ELEVATION);
  const heights = Uint8Array.from([
    0, 0, 0,
    0, 0, 0,
    1, 1, 1,
  ]);
  model.replaceHeights(3, heights);
  const tiles = createGridTiles(3);
  model.bindTiles(tiles);

  assert.equal(model.rotate("left"), true);
  assert.equal(model.getMaxHeight(), 1);
  assert.deepEqual(
    [-1, 0, 1].map((row) => [-1, 0, 1].map((col) => model.getHeightAt(col, row))),
    [[1, 0, 0], [1, 0, 0], [1, 0, 0]],
  );
  const rotatedTiles = createGridTiles(3);
  model.bindTiles(rotatedTiles);
  assert.deepEqual(model.getElevatedTiles().map(({ col, row, height }) => [col, row, height]), [
    [-1, -1, 1], [-1, 0, 1], [-1, 1, 1],
  ]);

  for (let i = 0; i < 3; i += 1) {
    assert.equal(model.rotate("left"), true);
    model.bindTiles(createGridTiles(3));
  }
  assert.deepEqual(Array.from({ length: 9 }, (_, i) => model.getHeightAt(i % 3 - 1, Math.floor(i / 3) - 1)), [...heights]);
  assert.equal(model.getMaxHeight(), 1);
});

test("rotasi menolak arah tak dikenal tanpa mengubah data", () => {
  const model = createElevationModel(3, MAX_ELEVATION);
  model.setHeightAt(1, 0, 4);
  assert.equal(model.rotate("up"), false);
  assert.equal(model.getHeightAt(1, 0), 4);
  assert.equal(model.getMaxHeight(), 4);
});

test("rotasi kiri/kanan berurutan mempertahankan tinggi dan batas maksimum pada berbagai ukuran", () => {
  const rand = seeded(20261129);
  for (const size of [3, 9, 99]) {
    const model = createElevationModel(size, MAX_ELEVATION);
    let expected = new Uint8Array(size * size);
    for (let i = 0; i < expected.length; i += 1) {
      if (rand() < 0.24) expected[i] = 1 + Math.floor(rand() * MAX_ELEVATION);
    }
    model.replaceHeights(size, expected);

    for (let turn = 0; turn < 24; turn += 1) {
      const direction = rand() < 0.5 ? "left" : "right";
      const center = (size - 1) / 2;
      const next = new Uint8Array(size * size);
      for (let row = -center; row <= center; row += 1) {
        for (let col = -center; col <= center; col += 1) {
          const nextCol = direction === "left" ? -row : row;
          const nextRow = direction === "left" ? col : -col;
          next[(nextRow + center) * size + nextCol + center]
            = expected[(row + center) * size + col + center];
        }
      }
      expected = next;
      assert.equal(model.rotate(direction), true);
      const actual = new Uint8Array(size * size);
      for (let row = -center; row <= center; row += 1) {
        for (let col = -center; col <= center; col += 1) {
          actual[(row + center) * size + col + center] = model.getHeightAt(col, row);
        }
      }
      assert.deepEqual(actual, expected, `size ${size}, turn ${turn} (${direction})`);
      assert.equal(model.getMaxHeight(), expected.reduce((max, height) => Math.max(max, height), 0));
    }
  }
});

test("model: ukuran grid dan batas maksimum elevasi divalidasi", () => {
  assert.throws(() => createElevationModel(0), RangeError);
  assert.throws(() => createElevationModel(4), RangeError);
  assert.throws(() => createElevationModel(3.5), RangeError);
  assert.throws(() => createElevationModel(3, -1), RangeError);
  assert.throws(() => createElevationModel(3, 1.5), RangeError);
  assert.throws(() => createElevationModel(3, 256), RangeError);
});

test("model: koordinat non-integer atau non-finite tidak dapat dibaca maupun ditulis", () => {
  const model = createElevationModel(9, 8);
  for (const coordinate of [0.5, NaN, Infinity, -Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    assert.equal(model.getHeightAt(coordinate, 0), 0);
    assert.equal(model.getHeightAt(0, coordinate), 0);
    assert.equal(model.setHeightAt(coordinate, 0, 3), false);
    assert.equal(model.setHeightAt(0, coordinate, 3), false);
  }
  assert.equal(model.getMaxHeight(), 0);
  assert.equal(model.setHeightAt(0, 0, 3), true);
  assert.equal(model.getHeightAt(0, 0), 3);
});

test("model: resize menolak ukuran genap tanpa mengubah data atau ukuran aktif", () => {
  const model = createElevationModel(3, 8);
  model.setHeightAt(1, -1, 5);
  assert.throws(() => model.resize(4), RangeError);
  assert.throws(() => model.resize(0), RangeError);
  assert.throws(() => model.resize(3.5), RangeError);
  assert.equal(model.getHeightAt(1, -1), 5);
  assert.equal(model.getHeightAt(0, 0), 0);
  assert.equal(model.resize(3), false);
  assert.equal(model.resize(5), true);
  assert.equal(model.getHeightAt(1, -1), 5);
});

test("model: replaceHeights menolak elevasi di atas konfigurasi secara atomik", () => {
  const model = createElevationModel(3, 4);
  model.setHeightAt(0, 0, 2);
  const invalid = new Uint8Array(25);
  invalid[12] = 5;
  assert.throws(() => model.replaceHeights(5, invalid), RangeError);
  assert.equal(model.getHeightAt(0, 0), 2);
  assert.equal(model.getMaxHeight(), 2);
  assert.throws(() => model.replaceHeights(4, new Uint8Array(16)), RangeError);
});
