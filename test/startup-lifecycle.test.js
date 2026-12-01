import test from "node:test";
import assert from "node:assert/strict";

test("startup, rotasi sumbu, sandbox, dan lifecycle tetap tersambung dengan UI alat Tile/Object", async () => {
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
  function makeToolButton() {
    const toolListeners = new Map();
    const attributes = new Map();
    return {
      attributes,
      classList: { toggle() {}, add() {}, remove() {} },
      setAttribute(name, value) { attributes.set(name, value); },
      addEventListener(name, listener) { toolListeners.set(name, listener); },
      fire() { toolListeners.get("click")?.({ preventDefault() {} }); },
    };
  }
  const tileTool = makeToolButton();
  const objectTool = makeToolButton();
  const sandboxModeToggle = makeToggle(false);
  const resetListeners = new Map();
  const resetButton = {
    addEventListener(name, listener) { resetListeners.set(name, listener); },
    fire(name) { resetListeners.get(name)?.({ preventDefault() {} }); },
  };
  const undoButton = makeButton();
  const redoButton = makeButton();
  const rotateButton = makeButton();
  // Node DOM-tiruan ringan untuk elemen yang dibuat lewat document.createElement (mis.
  // pesan "Belum ada objek atau platform" yang dirender syncObjectsPanel saat startup).
  function fakeNode() {
    return {
      className: "", textContent: "", dataset: {}, style: {}, children: [],
      append(...items) { this.children.push(...items); },
      replaceChildren(...items) { this.children = [...items]; },
      setAttribute() {}, closest() { return null; },
      classList: { toggle() {}, add() {}, remove() {} },
    };
  }
  globalThis.document = {
    hidden: false,
    createElement: () => fakeNode(),
    addEventListener(name, listener) { documentListeners.set(name, listener); },
    getElementById(id) {
      return ({
        canvas,
        "grid-size": slider,
        "grid-size-value": output,
        "show-axes": axesToggle,
        "show-grid": gridToggle,
        "tile-tool": tileTool,
        "object-tool": objectTool,
        "sandbox-mode": sandboxModeToggle,
        "reset-camera": resetButton,
        "undo-action": undoButton,
        "redo-action": redoButton,
        "rotate-clockwise": rotateButton,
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

  const flush = (start) => { let t = start; while (frames.length) frames.shift()((t += 16)); };
  try {
    await import(`../src/modules/app/main.js?test=${Date.now()}`);

    assert.deepEqual([canvas.width, canvas.height], [1600, 1200]);
    assert.deepEqual(calls.transforms, [[2, 0, 0, 2, 0, 0]]);
    assert.equal(output.value, "9 \u00d7 9");
    assert.equal(canvas.style.cursor, "", "mode netral memakai kursor normal");
    assert.equal(tileTool.attributes.get("aria-pressed"), "false");
    assert.equal(objectTool.attributes.get("aria-pressed"), "false");
    assert.ok(listeners.has("resize"));
    assert.ok(listeners.has("orientationchange"));
    assert.ok(listeners.has("focus"));
    assert.ok(listeners.has("pageshow"));
    assert.ok(documentListeners.has("visibilitychange"));
    assert.ok(canvasListeners.has("contextrestored"));
    assert.ok(canvasListeners.has("wheel"), "camera controls attach canvas zoom");
    assert.equal(frames.length, 1);

    frames.shift()(1000);
    assert.deepEqual(calls.clears[0], [0, 0, 800, 600]);
    assert.equal(calls.fills, 2, "the cached board and origin marker each fill once");
    const initialPositiveX = calls.axisLabels.find(([label]) => label === "+X");
    assert.ok(initialPositiveX[1] > 400, "+X initially follows the positive column direction");

    fireCanvas("wheel", { clientX: 400, clientY: 300, deltaY: -100, shiftKey: true, preventDefault() {} });
    flush(1004);
    assert.ok(calls.axisLabels.filter(([label]) => label === "+X").at(-1)[1] < 400, "Shift + scroll up rotates the X axis left");

    resetButton.fire("click");
    flush(1010);
    assert.ok(calls.axisLabels.filter(([label]) => label === "+X").at(-1)[1] > 400, "reset restores the default axis heading");

    fireCanvas("pointermove", { clientX: 400, clientY: 300 });
    flush(1020);
    assert.equal(hoverOutput.textContent, "—", "mode netral tidak menampilkan hover tile");

    tileTool.fire();
    assert.equal(canvas.style.cursor, "crosshair", "alat Tile memakai kursor crosshair");
    assert.equal(hoverOutput.textContent, "(0, 0)", "aktivasi alat Tile memperbarui hover pointer terakhir");
    flush(1030);
    assert.equal(calls.fillStyles.at(-1), "rgba(255, 166, 77, 0.18)", "hover tile digambar pada alat Tile");
    fireCanvas("pointerdown", { clientX: 400, clientY: 300, button: 0, pointerId: 6, preventDefault() {} });
    fireCanvas("pointerup", { clientX: 400, clientY: 300 });
    flush(1040);
    assert.equal(activeOutput.textContent, "(0, 0)");
    objectTool.fire();
    flush(1050);
    assert.equal(canvas.style.cursor, "");
    assert.equal(activeOutput.textContent, "0 tile aktif", "kembali ke alat Object membersihkan seleksi tile");

    fireCanvas("pointerleave");
    assert.equal(hoverOutput.textContent, "\u2014");

    slider.value = "11";
    for (const listener of sliderListeners.get("input")) listener();
    assert.equal(output.value, "11 \u00d7 11");
    window.innerWidth = 1024;
    window.innerHeight = 768;
    listeners.get("resize")();
    assert.deepEqual([canvas.width, canvas.height], [2048, 1536]);
    flush(1060);
    assert.deepEqual(calls.clears.at(-1), [0, 0, 1024, 768]);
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
