import test from "node:test";
import assert from "node:assert/strict";
import { createObjectModel } from "../src/modules/models/object-model.js";
import {
  drawCubeObject,
  drawCubeObjectSelection,
  isPointOnCubeObject,
} from "../src/modules/rendering/object-renderer.js";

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

  assert.equal(drawCubeObject(context, 200, 160, object, model.getDefinition(object.definitionId, object.type)), true);
  assert.deepEqual(calls.filter((call) => call.type === "fill").map((call) => call.color), [
    "#2d2d2d", "#252525", "#404040",
  ]);
  assert.equal(calls.some((call) => call.type === "stroke"), false);
});

test("cube height is four elevation steps above the support tile", () => {
  const model = createObjectModel();
  const object = model.addCubeAt(0, 0);
  const { context, calls } = createContext();

  drawCubeObject(context, 200, 160, object, model.getDefinition(object.definitionId, object.type), {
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

  drawCubeObject(context, 200, 160, object, model.getDefinition(object.definitionId, object.type));

  assert.deepEqual(calls.find((call) => call.type === "move"), { type: "move", x: 196, y: 48 });
});

test("missing object or definition produces no drawing calls", () => {
  const { context, calls } = createContext();

  assert.equal(drawCubeObject(context, 200, 160, null, {}), false);
  assert.equal(drawCubeObject(context, 200, 160, { col: 0, row: 0 }, null), false);
  assert.deepEqual(calls, []);
});

test("object hit testing covers the visible top and both side faces", () => {
  const model = createObjectModel();
  const object = model.addCubeAt(0, 0);
  const definition = model.getDefinition(object.definitionId);

  for (const point of [{ x: 100, y: 48 }, { x: 116, y: 72 }, { x: 84, y: 72 }]) {
    assert.equal(isPointOnCubeObject(point, 200, 160, object, definition), true, `point ${JSON.stringify(point)}`);
  }
  assert.equal(isPointOnCubeObject({ x: 170, y: 100 }, 200, 160, object, definition), false);
});

test("selected object draws a thin outer outline and its label without filling faces", () => {
  const model = createObjectModel();
  const object = model.addCubeAt(0, 0);
  const { context, calls } = createContext();
  context.fillText = (text, x, y) => calls.push({ type: "text", text, x, y });

  assert.equal(drawCubeObjectSelection(context, 200, 160, object, model.getDefinition(object.definitionId, object.type), {
    name: "Object 01",
    strokeWidth: 1,
  }), true);
  assert.deepEqual(calls.filter((call) => call.type === "stroke").map((call) => call.color), ["#60a5fa"]);
  assert.equal(calls.some((call) => call.type === "fill"), false);
  assert.equal(calls.find((call) => call.type === "text").text, "Object 01");
});
