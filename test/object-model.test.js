import test from "node:test";
import assert from "node:assert/strict";
import { createObjectModel } from "../src/modules/models/object-model.js";

test("cube definition has one-cell footprint, four visual levels, and solid reference colors", () => {
  const model = createObjectModel();
  const definition = model.getDefinition("cube");

  assert.deepEqual(definition.footprint, [[0, 0]]);
  assert.equal(definition.heightLevels, 4);
  assert.deepEqual(definition.colors, {
    top: "#9e9e9e",
    right: "#848484",
    left: "#6c6c6c",
    outline: null,
  });
  assert.equal(model.getDefinition("missing"), null);
  assert.deepEqual(model.getObjects(), []);
});

test("adding an object records its anchor and occupancy", () => {
  const model = createObjectModel();
  const object = model.addCubeAt(-2, 3);

  assert.deepEqual(object, {
    id: "object-1",
    definitionId: "cube",
    col: -2,
    row: 3,
  });
  assert.equal(model.hasAt(-2, 3), true);
  assert.equal(model.hasAt(-1, 3), false);
  assert.deepEqual(model.getObjects(), [object]);
});

test("invalid coordinates and occupied cells do not create extra objects", () => {
  const model = createObjectModel();
  model.addCubeAt(0, 0);

  assert.equal(model.addCubeAt(0.5, 0), null);
  assert.equal(model.addCubeAt(0, Number.NaN), null);
  assert.equal(model.addCubeAt(0, 0), null);
  assert.equal(model.getObjects().length, 1);
});

test("remove vacates the footprint and can be repeated safely", () => {
  const model = createObjectModel();
  const object = model.addCubeAt(1, -1);

  assert.deepEqual(model.remove(object.id), object);
  assert.equal(model.hasAt(1, -1), false);
  assert.equal(model.remove(object.id), null);
  assert.deepEqual(model.getObjects(), []);
});

test("restore validates records and restores occupancy", () => {
  const model = createObjectModel();
  const first = { id: "object-a", definitionId: "cube", col: 2, row: -1 };
  const second = { id: "object-b", definitionId: "cube", col: 2, row: -1 };

  assert.equal(model.restore(null), false);
  assert.equal(model.restore({ ...first, col: 2.2 }), false);
  assert.equal(model.restore({ ...first, definitionId: "tree" }), false);
  assert.equal(model.restore(first), true);
  assert.equal(model.restore(first), false);
  assert.equal(model.restore(second), false);
  assert.equal(model.hasAt(2, -1), true);
  assert.deepEqual(model.getObjects(), [first]);
});

test("left and right rotations remap anchors and rebuild occupancy", () => {
  const leftModel = createObjectModel();
  const leftObject = leftModel.addCubeAt(2, -1);
  assert.equal(leftModel.rotate("left"), true);
  assert.deepEqual(leftModel.getObjects()[0], { ...leftObject, col: 1, row: 2 });
  assert.equal(leftModel.hasAt(1, 2), true);
  assert.equal(leftModel.hasAt(2, -1), false);

  const rightModel = createObjectModel();
  const rightObject = rightModel.addCubeAt(2, -1);
  assert.equal(rightModel.rotate("right"), true);
  assert.deepEqual(rightModel.getObjects()[0], { ...rightObject, col: -1, row: -2 });
  assert.equal(rightModel.hasAt(-1, -2), true);
  assert.equal(rightModel.hasAt(2, -1), false);
  assert.equal(rightModel.rotate("up"), false);
});

test("grid retention removes out-of-bounds objects and preserves edge cells", () => {
  const model = createObjectModel();
  const edgeObject = model.addCubeAt(4, -4);
  const outsideObject = model.addCubeAt(5, 0);

  assert.deepEqual(model.retainWithinGrid(9), [outsideObject]);
  assert.equal(model.hasAt(4, -4), true);
  assert.equal(model.hasAt(5, 0), false);
  assert.deepEqual(model.getObjects(), [edgeObject]);
});

test("clear empties objects and occupancy", () => {
  const model = createObjectModel();
  model.addCubeAt(0, 0);
  model.addCubeAt(1, 0);

  model.clear();
  assert.deepEqual(model.getObjects(), []);
  assert.equal(model.hasAt(0, 0), false);
  assert.equal(model.hasAt(1, 0), false);
});
