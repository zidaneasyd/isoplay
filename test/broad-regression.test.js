import test from "node:test";
import assert from "node:assert/strict";
import { createCamera } from "../src/modules/core/camera.js";
import { gridToScreen } from "../src/modules/core/isometric.js";
import { getTileAtPoint } from "../src/modules/interaction/tile-interaction.js";
import { createElevationModel } from "../src/modules/models/elevation-model.js";
import { createGridTiles } from "../src/modules/models/grid-model.js";
import { createObjectModel } from "../src/modules/models/object-model.js";

function createRandom(seed = 0x12345678) {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

function key(col, row) {
  return `${col},${row}`;
}

function randomInteger(random, min, max) {
  return min + Math.floor(random() * (max - min + 1));
}

test("regression: elevasi tetap sinkron dengan model referensi selama mutasi acak", () => {
  const random = createRandom(0x51a7e);
  for (let trial = 0; trial < 15; trial += 1) {
    let size = randomInteger(random, 1, 7) * 2 + 1;
    const model = createElevationModel(size, 12);
    const heights = new Map();
    const isInside = (col, row, gridSize) =>
      Math.abs(col) <= (gridSize - 1) / 2 && Math.abs(row) <= (gridSize - 1) / 2;

    for (let step = 0; step < 120; step += 1) {
      const operation = randomInteger(random, 0, 9);
      if (operation <= 6) {
        const col = randomInteger(random, -(size - 1) / 2, (size - 1) / 2);
        const row = randomInteger(random, -(size - 1) / 2, (size - 1) / 2);
        const height = randomInteger(random, 0, 12);
        model.setHeightAt(col, row, height);
        if (height === 0) heights.delete(key(col, row));
        else heights.set(key(col, row), height);
      } else if (operation <= 8) {
        const direction = random() < 0.5 ? "left" : "right";
        model.rotate(direction);
        const rotated = new Map();
        for (const [coordinate, height] of heights) {
          const [col, row] = coordinate.split(",").map(Number);
          const nextCol = direction === "left" ? -row : row;
          const nextRow = direction === "left" ? col : -col;
          rotated.set(key(nextCol, nextRow), height);
        }
        heights.clear();
        for (const [coordinate, height] of rotated) heights.set(coordinate, height);
      } else {
        const nextSize = randomInteger(random, 1, 7) * 2 + 1;
        model.resize(nextSize);
        for (const coordinate of [...heights.keys()]) {
          const [col, row] = coordinate.split(",").map(Number);
          if (!isInside(col, row, nextSize)) heights.delete(coordinate);
        }
        size = nextSize;
      }

      assert.equal(model.getMaxHeight(), Math.max(0, ...heights.values()));
      for (let row = -(size - 1) / 2; row <= (size - 1) / 2; row += 1) {
        for (let col = -(size - 1) / 2; col <= (size - 1) / 2; col += 1) {
          assert.equal(model.getHeightAt(col, row), heights.get(key(col, row)) ?? 0);
        }
      }

      const tiles = createGridTiles(size);
      model.bindTiles(tiles);
      assert.deepEqual(
        model.getElevatedTiles().map((tile) => key(tile.col, tile.row)),
        tiles
          .filter((tile) => (heights.get(key(tile.col, tile.row)) ?? 0) > 0)
          .map((tile) => key(tile.col, tile.row))
      );
    }
  }
});

test("regression: picking di pusat semua tile datar tepat untuk berbagai ukuran grid", () => {
  for (const size of [3, 9, 31, 101]) {
    for (let row = -(size - 1) / 2; row <= (size - 1) / 2; row += 1) {
      for (let col = -(size - 1) / 2; col <= (size - 1) / 2; col += 1) {
        const projected = gridToScreen(col, row);
        assert.deepEqual(
          getTileAtPoint({ x: 400 + projected.x, y: 300 + projected.y }, 800, 600, size),
          { col, row, height: 0 },
          `grid ${size}, tile (${col}, ${row})`
        );
      }
    }
  }
});

test("regression: transform kamera tetap round-trip untuk pan, zoom, dan viewport acak", () => {
  const random = createRandom(0xca6e12);
  for (let iteration = 0; iteration < 500; iteration += 1) {
    const camera = createCamera();
    const width = randomInteger(random, 320, 2400);
    const height = randomInteger(random, 240, 1600);
    camera.panBy(randomInteger(random, -5000, 5000), randomInteger(random, -5000, 5000));
    camera.zoomAt(
      0.25 + random() * 3.75,
      { x: random() * width, y: random() * height },
      width,
      height
    );
    const point = { x: random() * width, y: random() * height };
    const restored = camera.worldToScreen(camera.screenToWorld(point, width, height), width, height);
    assert.ok(Math.abs(restored.x - point.x) < 1e-8);
    assert.ok(Math.abs(restored.y - point.y) < 1e-8);
  }
});

test("regression: occupancy objek tetap konsisten selama tambah, hapus, dan rotasi acak", () => {
  const random = createRandom(0x0b1ec7);
  for (let trial = 0; trial < 20; trial += 1) {
    const model = createObjectModel();
    const objectsByCoordinate = new Map();

    for (let step = 0; step < 150; step += 1) {
      const operation = randomInteger(random, 0, 4);
      if (operation <= 1) {
        const col = randomInteger(random, -20, 20);
        const row = randomInteger(random, -20, 20);
        const object = model.addCubeAt(col, row);
        if (objectsByCoordinate.has(key(col, row))) {
          assert.equal(object, null);
        } else {
          assert.ok(object);
          objectsByCoordinate.set(key(col, row), object.id);
        }
      } else if (operation === 2 && objectsByCoordinate.size > 0) {
        const [coordinate, id] = [...objectsByCoordinate.entries()][
          randomInteger(random, 0, objectsByCoordinate.size - 1)
        ];
        assert.ok(model.remove(id));
        objectsByCoordinate.delete(coordinate);
      } else {
        const direction = random() < 0.5 ? "left" : "right";
        model.rotate(direction);
        const rotated = new Map();
        for (const [coordinate, id] of objectsByCoordinate) {
          const [col, row] = coordinate.split(",").map(Number);
          const nextCol = direction === "left" ? -row : row;
          const nextRow = direction === "left" ? col : -col;
          rotated.set(key(nextCol, nextRow), id);
        }
        objectsByCoordinate.clear();
        for (const [coordinate, id] of rotated) objectsByCoordinate.set(coordinate, id);
      }

      const objects = model.getObjects();
      assert.equal(objects.length, objectsByCoordinate.size);
      for (const [coordinate, id] of objectsByCoordinate) {
        const [col, row] = coordinate.split(",").map(Number);
        const stored = objects.find((object) => object.id === id);
        assert.equal(model.hasAt(col, row), true);
        assert.equal(stored?.col, col);
        assert.equal(stored?.row, row);
      }
    }
  }
});

test("regression: picking tetap menemukan permukaan atas dan kedua dinding pada semua level elevasi", () => {
  for (const height of [1, 2, 8, 16, 24, 32]) {
    const getHeight = (col, row) => (col === 0 && row === 0 ? height : 0);
    const projected = gridToScreen(0, 0);
    const centerX = 400 + projected.x;
    const baseY = 300 + projected.y;
    const topY = baseY - height * 8;
    const points = [
      { x: centerX, y: topY },
      { x: centerX + 16, y: topY + height * 4 },
      { x: centerX - 16, y: topY + height * 4 },
    ];
    for (const point of points) {
      assert.deepEqual(
        getTileAtPoint(point, 800, 600, 9, getHeight, height),
        { col: 0, row: 0, height }
      );
    }
  }
});
