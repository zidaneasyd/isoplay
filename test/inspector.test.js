import test from "node:test";
import assert from "node:assert/strict";
import { createInspector } from "../src/modules/controls/inspector.js";

function createInput(value) {
  const listeners = new Map();
  return {
    value: String(value),
    addEventListener(name, listener) { listeners.set(name, listener); },
    dispatch(name) { listeners.get(name)?.(); },
  };
}

test("inspector initializes its reported size from the slider", () => {
  const input = createInput(9);
  const output = {};
  const inspector = createInspector(input, output);

  assert.equal(inspector.getGridSize(), 9);
  assert.equal(output.value, "9 \u00d7 9");
  assert.equal(output.textContent, "9 \u00d7 9");
});

test("inspector updates the grid size and output when the slider changes", () => {
  const input = createInput(9);
  const output = {};
  const inspector = createInspector(input, output);

  for (const size of [11, 31, 63]) {
    input.value = String(size);
    input.dispatch("input");
    assert.equal(inspector.getGridSize(), size);
    assert.equal(output.value, `${size} \u00d7 ${size}`);
    assert.equal(output.textContent, output.value);
  }
});

test("inspector clamps plane sizes to the supported 9 through 301 range", () => {
  const input = createInput(999);
  const output = {};
  const inspector = createInspector(input, output);

  assert.equal(inspector.getGridSize(), 301);
  assert.equal(input.value, "301");
  assert.equal(output.value, "301 \u00d7 301");

  input.value = "8";
  input.dispatch("input");
  assert.equal(inspector.getGridSize(), 9);
  assert.equal(input.value, "9");
  assert.equal(output.value, "9 \u00d7 9");
});

test("inspector normalizes even grid sizes to the nearest supported odd size", () => {
  const input = createInput(9);
  const output = {};
  const inspector = createInspector(input, output);

  for (const [requested, expected] of [[10, 11], [12, 13], [300, 301], [8, 9], [302, 301]]) {
    input.value = String(requested);
    input.dispatch("input");
    assert.equal(inspector.getGridSize(), expected, `requested ${requested}`);
    assert.equal(input.value, String(expected), `input normalized for ${requested}`);
    assert.equal(output.value, `${expected} \u00d7 ${expected}`, `output normalized for ${requested}`);
  }
});

test("inspector exposes axis and grid visibility toggles", () => {
  const input = createInput(9);
  const output = {};
  const axes = createInput("");
  const grid = createInput("");
  axes.checked = true;
  grid.checked = true;
  const inspector = createInspector(input, output, axes, grid);

  assert.equal(inspector.getShowAxes(), true);
  assert.equal(inspector.getShowGrid(), true);

  axes.checked = false;
  assert.equal(inspector.getShowAxes(), false, "visibility reads the live checkbox state");
  axes.dispatch("change");
  grid.checked = false;
  assert.equal(inspector.getShowGrid(), false, "grid visibility reads the live checkbox state");
  grid.dispatch("change");

  assert.equal(inspector.getShowAxes(), false);
  assert.equal(inspector.getShowGrid(), false);
});

test("inspector defaults axes and grid to visible when toggles are omitted", () => {
  const inspector = createInspector(createInput(9), {});

  assert.equal(inspector.getShowAxes(), true);
  assert.equal(inspector.getShowGrid(), true);
  assert.equal(inspector.getMultiSelect(), false);
});

test("inspector exposes the multi-select toggle state", () => {
  const multiSelect = createInput("");
  multiSelect.checked = false;
  const inspector = createInspector(createInput(9), {}, undefined, undefined, multiSelect);

  assert.equal(inspector.getMultiSelect(), false);
  multiSelect.checked = true;
  multiSelect.dispatch("change");
  assert.equal(inspector.getMultiSelect(), true);
});
