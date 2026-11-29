import test from "node:test";
import assert from "node:assert/strict";

// DILEWATI: skenario ini masih memakai UI lama (tombol "add-object" dan checkbox "tile-selection")
// yang sudah diganti alat Tile/Object. Cakupan padanannya ada di startup-lifecycle.test.js
// (startup, sumbu, sandbox, lifecycle) dan object-audit.test.js (alur objek).
test.skip("application startup wires resize, grid input, and render loop", async () => {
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
    dispatchEvent(event) {
      for (const listener of sliderListeners.get(event.type) ?? []) listener(event);
      return true;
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
  function makeButton() {
    const buttonListeners = new Map();
    return {
      disabled: false,
      title: "",
      addEventListener(name, listener) { buttonListeners.set(name, listener); },
      fire(name = "click") {
        if (this.disabled) return;
        buttonListeners.get(name)?.({ preventDefault() {} });
      },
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
  const addObjectButton = makeButton();
  const undoButton = makeButton();
  const redoButton = makeButton();
  const rotateButton = makeButton();
  const elevationIncrementButton = makeButton();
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
        "add-object": addObjectButton,
        "undo-action": undoButton,
        "redo-action": redoButton,
        "rotate-clockwise": rotateButton,
        "elevation-inc": elevationIncrementButton,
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
    await import(`../src/modules/app/main.js?test=${Date.now()}`);

    assert.deepEqual([canvas.width, canvas.height], [1600, 1200]);
    assert.deepEqual(calls.transforms, [[2, 0, 0, 2, 0, 0]]);
    assert.equal(output.value, "9 \u00d7 9");
    assert.equal(axesToggle.checked, true);
    assert.equal(gridToggle.checked, true);
    assert.equal(canvas.style.cursor, "crosshair");
    assert.equal(addObjectButton.disabled, true, "object creation waits for an active tile");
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

    fireCanvas("wheel", {
      clientX: 400, clientY: 300, deltaY: -100, shiftKey: true, preventDefault() {},
    });
    frames.shift()(1004);
    const rotatedPositiveX = calls.axisLabels.filter(([label]) => label === "+X").at(-1);
    assert.ok(rotatedPositiveX[1] < 400,
      `Shift + scroll up rotates the X axis left (label=${JSON.stringify(rotatedPositiveX)}, frames=${frames.length})`);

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

    assert.equal(addObjectButton.disabled, false);
    assert.equal(addObjectButton.title, "Tambah kubus (0, 0)");
    addObjectButton.fire();
    assert.equal(addObjectButton.disabled, true, "an occupied active tile cannot receive another cube");
    const objectFrameStart = calls.fillStyles.length;
    frames.shift()(1013);
    assert.deepEqual(calls.fillStyles.slice(objectFrameStart).filter((color) => ["#6c6c6c", "#848484", "#9e9e9e"].includes(color)), [
      "#848484", "#6c6c6c", "#9e9e9e",
    ]);

    undoButton.fire();
    assert.equal(addObjectButton.disabled, false, "undo frees the active tile");
    const undoObjectFrameStart = calls.fillStyles.length;
    frames.shift()(1014);
    assert.equal(calls.fillStyles.slice(undoObjectFrameStart).includes("#9e9e9e"), false);
    redoButton.fire();
    assert.equal(addObjectButton.disabled, true, "redo restores occupancy");
    const redoObjectFrameStart = calls.fillStyles.length;
    frames.shift()(1015);
    assert.equal(calls.fillStyles.slice(redoObjectFrameStart).filter((color) => color === "#9e9e9e").length, 1);

    fireCanvas("pointerdown", { clientX: 432, clientY: 316, button: 0, pointerId: 7 });
    fireCanvas("pointerup", { clientX: 432, clientY: 316 });
    frames.shift()(1016);
    assert.equal(addObjectButton.disabled, false);
    assert.equal(addObjectButton.title, "Tambah kubus (1, 0)");
    addObjectButton.fire();
    const secondObjectFrameStart = calls.fillStyles.length;
    frames.shift()(1017);
    assert.equal(calls.fillStyles.slice(secondObjectFrameStart).filter((color) => color === "#9e9e9e").length, 2,
      "the add button can create another cube on a different active tile");

    rotateButton.fire();
    assert.equal(addObjectButton.title, "Tambah kubus (0, -1)");
    assert.equal(addObjectButton.disabled, true, "rotation moves object occupancy with its tile");
    frames.shift()(1018);
    undoButton.fire();
    assert.equal(addObjectButton.disabled, false, "undo removes the rotated object at its rotated anchor");
    frames.shift()(1019);
    redoButton.fire();
    assert.equal(addObjectButton.disabled, true, "redo restores the rotated object at its rotated anchor");
    frames.shift()(1020);
    fireCanvas("wheel", {
      clientX: 400, clientY: 300, deltaY: -100, shiftKey: true, preventDefault() {},
    });
    frames.shift()(1021);
    assert.equal(addObjectButton.title, "Tambah kubus (1, 0)", "rotating back restores the object's original anchor");

    fireCanvas("pointerdown", { clientX: 368, clientY: 316, button: 0, pointerId: 8 });
    fireCanvas("pointerup", { clientX: 368, clientY: 316 });
    frames.shift()(1022);
    const depthFrameStart = calls.fillStyles.length;
    elevationIncrementButton.fire();
    frames.shift()(1023);
    const depthFrameFills = calls.fillStyles.slice(depthFrameStart);
    assert.ok(depthFrameFills.indexOf("#9e9e9e") >= 0);
    assert.ok(depthFrameFills.indexOf("#2d2d2d") > depthFrameFills.indexOf("#9e9e9e"),
      "a foreground raised tile is rendered after the cube behind it");

    fireCanvas("pointerdown", { clientX: 400, clientY: 300, button: 0, pointerId: 9 });
    fireCanvas("pointerup", { clientX: 400, clientY: 300 });
    frames.shift()(1024);

    axesToggle.checked = false;
    axesToggle.dispatch("change");
    const strokesBeforeAxesToggle = calls.strokes;
    frames.shift()(1025);
    assert.equal(calls.strokes - strokesBeforeAxesToggle, 4,
      "grid edges, the elevated top, origin marker, and selected object outline are stroked");
    assert.ok(calls.strokeStyles.slice(strokesBeforeAxesToggle).includes("#60a5fa"));

    gridToggle.checked = false;
    gridToggle.dispatch("change");
    const strokesBeforePlain = calls.strokes;
    frames.shift()(1033);
    assert.equal(calls.strokes - strokesBeforePlain, 2, "the origin marker and selected object outline remain on a plain plane");

    multiSelectToggle.dispatch("change");
    assert.equal(canvas.style.cursor, "crosshair");
    fireCanvas("pointerdown", { clientX: 432, clientY: 316, button: 0, shiftKey: true, pointerId: 1, preventDefault() {} });
    fireCanvas("pointermove", { clientX: 400, clientY: 300, buttons: 1, shiftKey: true });
    fireCanvas("pointerup", { clientX: 400, clientY: 300 });
    frames.shift()(1041);
    assert.equal(hoverOutput.textContent, "(0, 0)");
    assert.equal(activeOutput.textContent, "2 tile aktif");
    assert.ok(calls.fillStyles.includes("rgba(153, 132, 194, 0.5)"));
    assert.ok(calls.strokeStyles.includes("rgba(211, 198, 255, 0.5)"));

    fireCanvas("pointerdown", { clientX: 368, clientY: 284, button: 0, shiftKey: true, pointerId: 4, preventDefault() {} });
    fireCanvas("pointerup", { clientX: 368, clientY: 284 });
    frames.shift()(1043);
    assert.equal(activeOutput.textContent, "3 tile aktif", "multi-select click adds to the existing selection");

    fireCanvas("pointerdown", { clientX: 400, clientY: 300, button: 2, shiftKey: true, pointerId: 2, preventDefault() {} });
    fireCanvas("pointermove", { clientX: 432, clientY: 316, buttons: 2, shiftKey: true });
    fireCanvas("pointerup", { clientX: 432, clientY: 316 });
    frames.shift()(1045);
    assert.equal(activeOutput.textContent, "(-1, 0)", "right-drag removes only the tiles on its path");

    multiSelectToggle.checked = false;
    multiSelectToggle.dispatch("change");
    assert.equal(canvas.style.cursor, "");
    assert.equal(activeOutput.textContent, "0 tile aktif", "turning off multi-select clears its selection");
    fireCanvas("pointerdown", { clientX: 432, clientY: 316, button: 0, pointerId: 3 });
    fireCanvas("pointerup", { clientX: 432, clientY: 316 });
    frames.shift()(1047);
    assert.equal(activeOutput.textContent, "0 tile aktif", "turning off tile selection blocks pointer selection");

    fireCanvas("pointerdown", { clientX: 400, clientY: 300, button: 2, pointerId: 5, preventDefault() {} });
    fireCanvas("pointerup", { clientX: 400, clientY: 300 });
    assert.equal(activeOutput.textContent, "0 tile aktif", "right click is ignored while tile selection is disabled");

    axesToggle.checked = true;
    axesToggle.dispatch("change");
    frames.shift()(1048);

    fireCanvas("wheel", {
      clientX: 400, clientY: 300, deltaY: -100, shiftKey: true, preventDefault() {},
    });
    frames.shift()(1049);
    const rotatedAgain = calls.axisLabels.filter(([label]) => label === "+X").at(-1);
    assert.ok(rotatedAgain[1] < 400,
      "Shift + scroll rotation remains active after selection interactions");

    resetButton.fire("click");
    frames.shift()(1050);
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
    assert.equal(calls.fills - fillsBeforeResizeFrame, 11,
      "the board, origin marker, elevated tile, and two cube objects render after resizing");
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

    multiSelectToggle.checked = true;
    multiSelectToggle.dispatch("change");
    frames.shift()(2050);
    fireCanvas("pointerdown", { clientX: 672, clientY: 464, button: 0, pointerId: 10 });
    fireCanvas("pointerup", { clientX: 672, clientY: 464 });
    frames.shift()(2052);
    assert.equal(addObjectButton.title, "Tambah kubus (5, 0)");
    addObjectButton.fire();
    const edgeObjectFrameStart = calls.fillStyles.length;
    frames.shift()(2054);
    assert.equal(calls.fillStyles.slice(edgeObjectFrameStart).filter((color) => color === "#9e9e9e").length, 3);

    const shrinkFrameStart = calls.fillStyles.length;
    slider.value = "9";
    for (const listener of sliderListeners.get("input")) listener();
    frames.shift()(2056);
    assert.equal(calls.fillStyles.slice(shrinkFrameStart).filter((color) => color === "#9e9e9e").length, 2,
      "shrinking the world removes an object whose anchor falls outside it");
    const undoResizeFrameStart = calls.fillStyles.length;
    undoButton.fire();
    frames.shift()(2058);
    assert.equal(calls.fillStyles.slice(undoResizeFrameStart).filter((color) => color === "#9e9e9e").length, 3,
      "undoing the resize restores the removed object");
    const redoResizeFrameStart = calls.fillStyles.length;
    redoButton.fire();
    frames.shift()(2060);
    assert.equal(calls.fillStyles.slice(redoResizeFrameStart).filter((color) => color === "#9e9e9e").length, 2,
      "redoing the resize removes the out-of-bounds object again");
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
