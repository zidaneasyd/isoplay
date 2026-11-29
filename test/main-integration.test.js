import test from "node:test";
import assert from "node:assert/strict";

test("application startup wires resize, grid input, and render loop", async () => {
  const originalDocument = globalThis.document;
  const originalWindow = globalThis.window;
  const originalRaf = globalThis.requestAnimationFrame;
  const originalPath2D = globalThis.Path2D;
  const listeners = new Map();
  const documentListeners = new Map();
  const frames = [];
  const calls = { transforms: [], clears: [], fills: 0, strokes: 0, fillStyles: [], strokeStyles: [], axisLabels: [] };
  const context = {
    setTransform: (...args) => calls.transforms.push(args),
    clearRect: (...args) => calls.clears.push(args),
    save() {}, restore() {}, translate() {}, scale() {},
    beginPath() {}, moveTo() {}, lineTo() {}, closePath() {}, arc() {},
    fill() { calls.fills += 1; calls.fillStyles.push(context.fillStyle); },
    stroke() { calls.strokes += 1; calls.strokeStyles.push(context.strokeStyle); },
    fillText(label, x, y) { calls.axisLabels.push([label, x, y]); },
  };
  const canvasListeners = new Map();
  const canvas = {
    width: 0,
    height: 0,
    style: {},
    addEventListener(name, listener) {
      if (!canvasListeners.has(name)) canvasListeners.set(name, []);
      canvasListeners.get(name).push(listener);
    },
    getBoundingClientRect() { return { left: 0, top: 0 }; },
    getContext(type) { assert.equal(type, "2d"); return context; },
  };
  const sliderListeners = new Map();
  const slider = {
    value: "9",
    addEventListener(name, listener) {
      if (!sliderListeners.has(name)) sliderListeners.set(name, []);
      sliderListeners.get(name).push(listener);
    },
  };
  const output = {};
  const hoverOutput = {};
  const activeOutput = {};
  const fireCanvas = (name, event = {}) => {
    for (const listener of canvasListeners.get(name) ?? []) listener(event);
  };
  function makeToggle(checked) {
    const listeners = new Map();
    return {
      checked,
      addEventListener(name, listener) { listeners.set(name, listener); },
      dispatch(name) { listeners.get(name)?.(); },
    };
  }
  const axesToggle = makeToggle(true);
  const gridToggle = makeToggle(true);
  const multiSelectToggle = makeToggle(true);
  const sandboxModeToggle = makeToggle(false);
  const resetListeners = new Map();
  const resetButton = {
    addEventListener(name, listener) { resetListeners.set(name, listener); },
    fire(name) { resetListeners.get(name)?.({ preventDefault() {} }); },
  };
  globalThis.document = {
    hidden: false,
    addEventListener(name, listener) { documentListeners.set(name, listener); },
    getElementById(id) {
      return ({
        canvas,
        "grid-size": slider,
        "grid-size-value": output,
        "show-axes": axesToggle,
        "show-grid": gridToggle,
        "tile-selection": multiSelectToggle,
        "sandbox-mode": sandboxModeToggle,
        "reset-camera": resetButton,
        "hover-coordinates": hoverOutput,
        "active-coordinates": activeOutput,
      })[id];
    },
  };
  globalThis.window = {
    innerWidth: 800,
    innerHeight: 600,
    devicePixelRatio: 2,
    addEventListener(name, listener) { listeners.set(name, listener); },
  };
  globalThis.requestAnimationFrame = (callback) => { frames.push(callback); return frames.length; };
  globalThis.Path2D = class {
    moveTo() {}
    lineTo() {}
    closePath() {}
  };

  try {
    await import(`../src/js/main.js?test=${Date.now()}`);

    assert.deepEqual([canvas.width, canvas.height], [1600, 1200]);
    assert.deepEqual(calls.transforms, [[2, 0, 0, 2, 0, 0]]);
    assert.equal(output.value, "9 \u00d7 9");
    assert.equal(axesToggle.checked, true);
    assert.equal(gridToggle.checked, true);
    assert.equal(canvas.style.cursor, "crosshair");
    assert.ok(listeners.has("resize"));
    assert.ok(listeners.has("orientationchange"));
    assert.ok(listeners.has("focus"));
    assert.ok(listeners.has("pageshow"));
    assert.ok(documentListeners.has("visibilitychange"));
    assert.ok(canvasListeners.has("contextrestored"));
    assert.ok(listeners.has("wheel"));
    assert.ok(canvasListeners.has("wheel"), "camera controls attach canvas zoom");
    assert.equal(frames.length, 1);

    frames.shift()(1000);
    assert.deepEqual(calls.clears[0], [0, 0, 800, 600]);
    assert.equal(calls.fills, 2, "the cached board and origin marker each fill once");
    const initialPositiveX = calls.axisLabels.find(([label]) => label === "+X");
    assert.ok(initialPositiveX[1] > 400, "+X initially follows the positive column direction");

    fireCanvas("pointerdown", {
      clientX: 400, clientY: 300, button: 1, shiftKey: true, pointerId: 77, preventDefault() {},
    });
    fireCanvas("pointermove", { clientX: 340, clientY: 300, buttons: 4, shiftKey: true, pointerId: 77 });
    fireCanvas("pointerup", { clientX: 340, clientY: 300, pointerId: 77 });
    frames.shift()(1004);
    const rotatedPositiveX = calls.axisLabels.filter(([label]) => label === "+X").at(-1);
    assert.ok(rotatedPositiveX[1] < 400,
      `Shift + pan left rotates the X axis with the plane (label=${JSON.stringify(rotatedPositiveX)}, frames=${frames.length})`);

    resetButton.fire("click");
    frames.shift()(1006);
    const resetPositiveX = calls.axisLabels.filter(([label]) => label === "+X").at(-1);
    assert.ok(resetPositiveX[1] > 400, "reset restores the default axis heading");

    fireCanvas("pointermove", { clientX: 400, clientY: 300 });
    frames.shift()(1008);
    assert.equal(hoverOutput.textContent, "(0, 0)");
    assert.equal(calls.fillStyles.at(-1), "rgba(189, 121, 82, 0.5)");

    const fillsBeforeSelection = calls.fillStyles.length;
    fireCanvas("pointerdown", { clientX: 400, clientY: 300, button: 0, pointerId: 6, preventDefault() {} });
    fireCanvas("pointerup", { clientX: 400, clientY: 300 });
    frames.shift()(1012);
    const selectionFrameFills = calls.fillStyles.slice(fillsBeforeSelection);
    assert.equal(selectionFrameFills.includes("rgba(189, 121, 82, 0.5)"), false,
      "a selected hover tile is drawn once with the selection outline");
    assert.equal(selectionFrameFills.at(-1), "rgba(153, 132, 194, 0.5)");

    axesToggle.checked = false;
    axesToggle.dispatch("change");
    const strokesBeforeAxesToggle = calls.strokes;
    frames.shift()(1016);
    assert.equal(calls.strokes - strokesBeforeAxesToggle, 2, "unique grid edges and the active selection outline are each stroked once");
    assert.equal(calls.strokeStyles.at(-1), "rgba(211, 198, 255, 0.5)");

    gridToggle.checked = false;
    gridToggle.dispatch("change");
    const strokesBeforePlain = calls.strokes;
    frames.shift()(1024);
    assert.equal(calls.strokes - strokesBeforePlain, 1, "only the active selection outline remains on a plain plane");

    multiSelectToggle.dispatch("change");
    assert.equal(canvas.style.cursor, "crosshair");
    fireCanvas("pointerdown", { clientX: 432, clientY: 316, button: 0, shiftKey: true, pointerId: 1, preventDefault() {} });
    fireCanvas("pointermove", { clientX: 400, clientY: 300, buttons: 1, shiftKey: true });
    fireCanvas("pointerup", { clientX: 400, clientY: 300 });
    frames.shift()(1032);
    assert.equal(hoverOutput.textContent, "(0, 0)");
    assert.equal(activeOutput.textContent, "2 tile aktif");
    assert.equal(calls.fillStyles.at(-1), "rgba(153, 132, 194, 0.5)");
    assert.equal(calls.strokeStyles.at(-1), "rgba(211, 198, 255, 0.5)");

    fireCanvas("pointerdown", { clientX: 368, clientY: 284, button: 0, shiftKey: true, pointerId: 4, preventDefault() {} });
    fireCanvas("pointerup", { clientX: 368, clientY: 284 });
    frames.shift()(1034);
    assert.equal(activeOutput.textContent, "3 tile aktif", "multi-select click adds to the existing selection");

    fireCanvas("pointerdown", { clientX: 400, clientY: 300, button: 2, shiftKey: true, pointerId: 2, preventDefault() {} });
    fireCanvas("pointermove", { clientX: 432, clientY: 316, buttons: 2, shiftKey: true });
    fireCanvas("pointerup", { clientX: 432, clientY: 316 });
    frames.shift()(1036);
    assert.equal(activeOutput.textContent, "1 tile aktif (-1, 0)", "right-drag removes only the tiles on its path");

    multiSelectToggle.checked = false;
    multiSelectToggle.dispatch("change");
    assert.equal(canvas.style.cursor, "");
    assert.equal(activeOutput.textContent, "0 tile aktif", "turning off multi-select clears its selection");
    fireCanvas("pointerdown", { clientX: 432, clientY: 316, button: 0, pointerId: 3 });
    fireCanvas("pointerup", { clientX: 432, clientY: 316 });
    frames.shift()(1038);
    assert.equal(activeOutput.textContent, "0 tile aktif", "turning off tile selection blocks pointer selection");

    fireCanvas("pointerdown", { clientX: 400, clientY: 300, button: 2, pointerId: 5, preventDefault() {} });
    fireCanvas("pointerup", { clientX: 400, clientY: 300 });
    assert.equal(activeOutput.textContent, "0 tile aktif", "right click is ignored while tile selection is disabled");

    axesToggle.checked = true;
    axesToggle.dispatch("change");
    frames.shift()(1038);

    fireCanvas("pointerdown", {
      clientX: 400, clientY: 300, button: 1, shiftKey: true, pointerId: 78, preventDefault() {},
    });
    assert.equal(canvas.style.cursor, "grabbing");
    fireCanvas("pointermove", { clientX: 340, clientY: 300, buttons: 4, shiftKey: true, pointerId: 78 });
    fireCanvas("pointerup", { clientX: 340, clientY: 300, pointerId: 78 });
    frames.shift()(1039);
    const rotatedAgain = calls.axisLabels.filter(([label]) => label === "+X").at(-1);
    assert.ok(rotatedAgain[1] < 400,
      "rotation gesture remains active after selection interactions");

    resetButton.fire("click");
    frames.shift()(1040);
    const resetAfterInteractions = calls.axisLabels.filter(([label]) => label === "+X").at(-1);
    assert.ok(resetAfterInteractions[1] > 400, "reset also restores orientation after selection interactions");

    fireCanvas("pointerleave");
    assert.equal(hoverOutput.textContent, "—");
    assert.equal(activeOutput.textContent, "0 tile aktif");

    slider.value = "11";
    for (const listener of sliderListeners.get("input")) listener();
    assert.equal(output.value, "11 \u00d7 11");
    window.innerWidth = 1024;
    window.innerHeight = 768;
    listeners.get("resize")();
    assert.deepEqual([canvas.width, canvas.height], [2048, 1536]);

    const fillsBeforeResizeFrame = calls.fills;
    frames.shift()(1056);
    assert.deepEqual(calls.clears.at(-1), [0, 0, 1024, 768]);
    assert.equal(calls.fills - fillsBeforeResizeFrame, 2,
      "the board and origin marker are filled once while tile selection is disabled");
    assert.equal(frames.length, 0, "Dev mode returns to idle after each change-driven render");

    sandboxModeToggle.checked = true;
    sandboxModeToggle.dispatch("change");
    assert.equal(frames.length, 1, "entering Sandbox starts the continuous loop");
    frames.shift()(2000);
    assert.equal(frames.length, 1, "Sandbox schedules its next frame while active");
    frames.shift()(2016);
    sandboxModeToggle.checked = false;
    sandboxModeToggle.dispatch("change");
    assert.equal(frames.length, 1, "leaving Sandbox allows one final pending frame");
    frames.shift()(2032);
    assert.equal(frames.length, 0, "leaving Sandbox stops continuous rendering");

    listeners.get("focus")();
    listeners.get("pageshow")();
    listeners.get("orientationchange")();
    documentListeners.get("visibilitychange")();
    fireCanvas("contextrestored");
    assert.equal(frames.length, 1, "general lifecycle triggers coalesce to one Dev render");
    frames.shift()(2048);
    assert.equal(frames.length, 0);
  } finally {
    if (originalDocument === undefined) delete globalThis.document;
    else globalThis.document = originalDocument;
    if (originalWindow === undefined) delete globalThis.window;
    else globalThis.window = originalWindow;
    if (originalRaf === undefined) delete globalThis.requestAnimationFrame;
    else globalThis.requestAnimationFrame = originalRaf;
    if (originalPath2D === undefined) delete globalThis.Path2D;
    else globalThis.Path2D = originalPath2D;
  }
});
