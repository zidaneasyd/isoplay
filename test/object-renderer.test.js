import test from "node:test";
import assert from "node:assert/strict";
import { createObjectModel } from "../src/modules/models/object-model.js";
import { drawCubeObject } from "../src/modules/rendering/object-renderer.js";

function createContext() {
  const calls = [];
  const context = {
    fillStyle: null,
    beginPath() { calls.push({ type: "begin" }); },
    moveTo(x, y) { calls.push({ type: "move", x, y }); },
    lineTo(x, y) { calls.push({ type: "line", x, y }); },
    closePath() { calls.push({ type: "close" }); },
    fill() { calls.push({ type: "fill", color: context.fillStyle }); },
    stroke() { calls.push({ type: "stroke", color: context.strokeStyle }); },
  };
  return { context, calls };
}

test("cube draws left, right, and top faces in reference colors without outlines", () => {
  const model = createObjectModel();
  const object = model.addCubeAt(0, 0);
  const { context, calls } = createContext();

  assert.equal(drawCubeObject(context, 200, 160, object, model.getDefinition("cube")), true);
  assert.deepEqual(calls.filter((call) => call.type === "fill").map((call) => call.color), [
    "#848484", "#6c6c6c", "#9e9e9e",
  ]);
  assert.equal(calls.some((call) => call.type === "stroke"), false);
});

test("cube height is four elevation steps above the support tile", () => {
  const model = createObjectModel();
  const object = model.addCubeAt(0, 0);
  const { context, calls } = createContext();

  drawCubeObject(context, 200, 160, object, model.getDefinition("cube"), {
    getTileHeight: () => 3,
  });

  const firstFaceMoves = calls.filter((call) => call.type === "move");
  assert.deepEqual(firstFaceMoves, [
    { type: "move", x: 132, y: 24 },
    { type: "move", x: 100, y: 40 },
    { type: "move", x: 100, y: 8 },
  ]);
});

test("cube projection follows its non-origin anchor", () => {
  const model = createObjectModel();
  const object = model.addCubeAt(1, -1);
  const { context, calls } = createContext();

  drawCubeObject(context, 200, 160, object, model.getDefinition("cube"));

  assert.deepEqual(calls.find((call) => call.type === "move"), { type: "move", x: 196, y: 48 });
});

test("missing object or definition produces no drawing calls", () => {
  const { context, calls } = createContext();

  assert.equal(drawCubeObject(context, 200, 160, null, {}), false);
  assert.equal(drawCubeObject(context, 200, 160, { col: 0, row: 0 }, null), false);
  assert.deepEqual(calls, []);
});
