import test from "node:test";
import assert from "node:assert/strict";
import { drawGrid, drawTiles } from "../src/modules/rendering/renderer.js";

test("drawGrid draws only grid lines, axes, and the origin marker", () => {
  const calls = { fills: 0, strokes: 0 };
  const context = {
    beginPath() {},
    moveTo() {},
    lineTo() {},
    closePath() {},
    arc() {},
    fill() { calls.fills += 1; },
    stroke() { calls.strokes += 1; },
  };

  drawGrid(context, 640, 480, 4);

  assert.equal(calls.fills, 1);
  assert.equal(calls.strokes, 5);
});

test("drawGrid rotates X/Y axis labels through all four orientations", () => {
  const labelsByRotation = [];
  for (let axisRotation = 0; axisRotation < 4; axisRotation += 1) {
    const labels = new Map();
    const context = {
      beginPath() {}, moveTo() {}, lineTo() {}, closePath() {}, arc() {},
      fill() {}, stroke() {},
      fillText(label, x, y) { labels.set(label, [x, y]); },
    };
    drawGrid(context, 1000, 800, 9, 9, { showGrid: false, axisRotation });
    labelsByRotation.push(labels);
  }

  const [base, left, half, right] = labelsByRotation;
  assert.ok(left.get("+X")[0] < 500, "+X points along the former +Y direction after a left turn");
  assert.ok(left.get("+Y")[0] < 500, "+Y points along the former -X direction after a left turn");
  assert.ok(half.get("+X")[0] < 500 && half.get("+Y")[0] > 500);
  assert.ok(right.get("+X")[0] > 500, "+X points along the former -Y direction after a right turn");
  const near = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 2;
  assert.ok(near(half.get("+X"), base.get("-X")));
  assert.ok(near(half.get("+Y"), base.get("-Y")));
  assert.ok(near(right.get("+X"), left.get("-X")));
  assert.ok(near(right.get("+Y"), left.get("-Y")));
});

test("drawTiles flushes the plane before an object at its anchor and resumes in front-to-back order", () => {
  const calls = [];
  const context = {
    fillStyle: null,
    beginPath() {},
    moveTo() {},
    lineTo() {},
    closePath() {},
    fill() { calls.push(`tile:${context.fillStyle}`); },
    stroke() {},
  };
  const tiles = [
    { col: -1, row: 0, height: 0, color: "#383838" },
    { col: 0, row: 0, height: 0, color: "#383838" },
    { col: 0, row: 1, height: 0, color: "#383838" },
  ];

  drawTiles(context, 200, 160, tiles, {
    alreadySorted: true,
    onAfterTile(tile) {
      if (tile.col === 0 && tile.row === 0) return () => calls.push("object:0,0");
      return null;
    },
  });

  assert.deepEqual(calls, ["tile:#383838", "object:0,0", "tile:#383838"]);
});
