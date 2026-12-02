import test from "node:test";
import assert from "node:assert/strict";

const W = 1440;
const H = 900;
let instance = 0;

function fakeNode() {
  return {
    className: "", textContent: "", dataset: {}, children: [],
    append(...items) { this.children.push(...items); },
    replaceChildren(...items) { this.children = [...items]; },
    setAttribute() {}, click() {}, closest() { return null; }, style: {},
    classList: { toggle() {}, add() {}, remove() {} },
  };
}

async function loadApp({ gridSize = 9 } = {}) {
  const saved = {
    document: globalThis.document, window: globalThis.window,
    raf: globalThis.requestAnimationFrame, Path2D: globalThis.Path2D,
    createObjectURL: URL.createObjectURL, revokeObjectURL: URL.revokeObjectURL,
    HTMLElement: globalThis.HTMLElement,
    BroadcastChannel: globalThis.BroadcastChannel,
  };
  const frames = [];
  const channels = [];
  const openedWindows = [];
  const documentListeners = new Map();
  const pendingTimers = new Map();
  const clearedTimers = [];
  let nextTimerId = 1;
  const translations = [];
  const exported = { blob: null };
  const fillStyles = [];
  const store = {
    translate(x, y) { translations.push([x, y]); },
    fill() { fillStyles.push(store.fillStyle); },
  };
  const context = new Proxy(store, {
    get: (target, key) => (key in target ? target[key] : () => {}),
    set: (target, key, value) => { target[key] = value; return true; },
  });

  const element = (extra = {}) => {
    const listeners = new Map();
    return Object.assign(fakeNode(), {
      listeners,
      addEventListener(name, fn) { if (!listeners.has(name)) listeners.set(name, []); listeners.get(name).push(fn); },
      removeEventListener() {},
      dispatchEvent(event) { for (const fn of listeners.get(event.type) ?? []) fn(event); return true; },
      getBoundingClientRect: () => ({ left: 0, top: 0 }),
      setPointerCapture() {},
      fire(name, event = {}) { for (const fn of listeners.get(name) ?? []) fn({ preventDefault() {}, stopPropagation() {}, ...event }); },
    }, extra);
  };

  const canvas = element({ width: 0, height: 0, getContext: () => context });
  const slider = element({ value: String(gridSize) });
  const trigger = fakeNode();
  const label = fakeNode();
  const optionFollow = Object.assign(fakeNode(), { dataset: { value: "Follow object" } });
  const optionFree = Object.assign(fakeNode(), { dataset: { value: "Free camera" } });
  const dropdown = element({
    querySelector: (selector) => (selector === ".dropdown-trigger" ? trigger : selector === ".dropdown-label" ? label : null),
    querySelectorAll: () => [optionFree, optionFollow],
  });
  const objectTypeTrigger = fakeNode();
  const objectTypeLabel = fakeNode();
  const defaultTypeOption = Object.assign(fakeNode(), { dataset: { value: "default" } });
  const actorTypeOption = Object.assign(fakeNode(), { dataset: { value: "actor" } });
  const objectTypeDropdown = element({
    querySelector: (selector) => selector === ".dropdown-trigger" ? objectTypeTrigger
      : selector === ".dropdown-label" ? objectTypeLabel : null,
    querySelectorAll: () => [defaultTypeOption, actorTypeOption],
  });
  const elements = {
    canvas, "grid-size": slider, "grid-size-value": {}, "show-axes": element({ checked: true }),
    "show-grid": element({ checked: true }), "tile-tool": element(), "object-tool": element(),
    "platform-tool": element(),
    "platform-thickness-inc": element(), "platform-thickness-dec": element(),
    "platform-air-inc": element(), "platform-air-dec": element(),
    "sandbox-mode": element({ checked: false }), "hover-coordinates": {}, "active-coordinates": {},
    "elevation-inc": element(), "elevation-dec": element(), "elevation-value": { textContent: "" },
    "undo-action": element({ disabled: true }), "redo-action": element({ disabled: true }),
    "reset-camera": element(), "save-json": element(), "import-json": element(),
    "import-json-file": element({ files: [], value: "" }),
    objectsList: element(), "object-details": element(), "object-count": { textContent: "" },
    "camera-mode": dropdown, "object-type": objectTypeDropdown, "rotate-clockwise": element(),
  };

  globalThis.HTMLElement = class FakeHTMLElement {};
  class FakeBroadcastChannel {
    constructor(name) { this.name = name; this.listeners = new Map(); this.messages = []; this.closed = false; channels.push(this); }
    addEventListener(name, listener) { this.listeners.set(name, listener); }
    postMessage(message) { this.messages.push(message); }
    close() { this.closed = true; }
    dispatch(data) { this.listeners.get("message")?.({ data }); }
  }
  globalThis.BroadcastChannel = FakeBroadcastChannel;
  globalThis.document = {
    hidden: false,
    addEventListener(name, listener) { documentListeners.set(name, listener); },
    getElementById: (id) => elements[id],
    createElement: () => fakeNode(),
  };
  globalThis.window = {
    innerWidth: W, innerHeight: H, devicePixelRatio: 1, addEventListener() {},
    alert: () => {}, prompt: () => "uji",
    setTimeout(callback, delay) { const id = nextTimerId++; pendingTimers.set(id, { callback, delay }); return id; },
    clearTimeout(id) { clearedTimers.push(id); pendingTimers.delete(id); },
    BroadcastChannel: FakeBroadcastChannel,
    location: { href: "https://isoplay.test/index.html" },
    open(...args) { openedWindows.push(args); return {}; },
  };
  globalThis.requestAnimationFrame = (callback) => { frames.push(callback); return frames.length; };
  globalThis.Path2D = class { moveTo() {} lineTo() {} closePath() {} };
  URL.createObjectURL = (blob) => { exported.blob = blob; return "blob:test"; };
  URL.revokeObjectURL = () => {};

  instance += 1;
  await import(`../src/modules/app/main.js?object-audit=${instance}`);
  // The application intentionally starts in neutral mode; object scenarios opt in explicitly.
  elements["object-tool"].fire("click");

  let clock = 1000;
  const detailText = () => elements["object-details"].children
    .map((row) => row.children.map((cell) => cell.textContent).join("="));
  const app = {
    elements, translations, detailText, fillStyles, pendingTimers, clearedTimers, channels, openedWindows,
    frame() { while (frames.length) frames.shift()((clock += 16)); },
    keydown(event) { documentListeners.get("keydown")?.({ target: null, repeat: false, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, preventDefault() {}, ...event }); },
    startJump() { app.keydown({ code: "Space", key: " " }); },
    render() { elements["show-grid"].dispatchEvent({ type: "change" }); app.frame(); },
    point: (col, row) => ({ clientX: W / 2 + (col - row) * 32, clientY: H / 2 + (col + row) * 16 }),
    click(col, row) {
      canvas.fire("pointerdown", { ...app.point(col, row), button: 0, pointerId: 1 });
      canvas.fire("pointerup", { ...app.point(col, row) });
    },
    useTile() { elements["tile-tool"].fire("click"); },
    useObject() { elements["object-tool"].fire("click"); },
    usePlatform() { elements["platform-tool"].fire("click"); },
    adjustPlatformAir(delta, times = 1) {
      const button = elements[delta < 0 ? "platform-air-dec" : "platform-air-inc"];
      for (let i = 0; i < times; i += 1) button.fire("click");
    },
    adjustPlatformThickness(delta, times = 1) {
      const button = elements[delta < 0 ? "platform-thickness-dec" : "platform-thickness-inc"];
      for (let i = 0; i < times; i += 1) button.fire("click");
    },
    setTileElevation(col, row, height) {
      app.useTile();
      app.click(col, row);
      for (let level = 0; level < height; level += 1) elements["elevation-inc"].fire("click");
    },
    setObjectType(type) {
      const option = type === "actor" ? actorTypeOption : defaultTypeOption;
      objectTypeDropdown.fire("click", { target: { closest: () => option }, stopPropagation() {} });
    },
    undo() { elements["undo-action"].fire("click"); },
    redo() { elements["redo-action"].fire("click"); },
    rotate(direction = "left") {
      canvas.fire("wheel", { deltaY: direction === "left" ? -100 : 100, shiftKey: true, clientX: W / 2, clientY: H / 2 });
    },
    setGridSize(size) { slider.value = String(size); slider.dispatchEvent({ type: "input" }); },
    pickFromList(objectId) {
      elements.objectsList.fire("click", { target: { closest: () => ({ dataset: { objectId } }) } });
    },
    followMode() {
      dropdown.fire("click", { target: { closest: () => optionFollow } });
    },
    async importJson(data) {
      const file = elements["import-json-file"];
      file.files = [{ text: async () => JSON.stringify(data) }];
      for (const fn of file.listeners.get("change")) await fn({});
    },
    exportJson: async () => {
      elements["save-json"].fire("click");
      return JSON.parse(await exported.blob.text());
    },
    restore() {
      globalThis.document = saved.document; globalThis.window = saved.window;
      globalThis.requestAnimationFrame = saved.raf; globalThis.Path2D = saved.Path2D;
      if (saved.HTMLElement === undefined) delete globalThis.HTMLElement;
      else globalThis.HTMLElement = saved.HTMLElement;
      if (saved.BroadcastChannel === undefined) delete globalThis.BroadcastChannel;
      else globalThis.BroadcastChannel = saved.BroadcastChannel;
      URL.createObjectURL = saved.createObjectURL; URL.revokeObjectURL = saved.revokeObjectURL;
    },
  };
  app.render();
  return app;
}

async function withApp(options, run) {
  const app = await loadApp(options);
  try { await run(app); } finally { app.restore(); }
}

const cells = (data) => data.objects.map((o) => `${o.col},${o.row}`).sort();

test("objek: klik tile kosong menambah kubus, klik lagi memilihnya tanpa duplikat", async () => {
  await withApp({}, async (app) => {
    app.click(-2, -2);
    assert.equal((await app.exportJson()).objects.length, 1);
    app.click(-2, -2);
    assert.equal((await app.exportJson()).objects.length, 1, "klik ke objek yang sama tidak boleh menambah");
    assert.equal(app.elements["object-count"].textContent, "1 object");
  });
});

test("objek: impor lalu tambah objek baru tidak menimpa objek hasil impor (tabrakan ID)", async () => {
  await withApp({}, async (app) => {
    await app.importJson({
      format: "isoplay-world", version: 1, gridSize: 9, tiles: [],
      objects: [
        { id: "object-1", definitionId: "cube", col: 3, row: 3 },
        { id: "object-2", definitionId: "cube", col: -3, row: 3 },
      ],
    });
    app.click(-3, -3);
    app.click(0, -3);
    const data = await app.exportJson();
    assert.equal(data.objects.length, 4, `objek tersisa: ${JSON.stringify(cells(data))}`);
    assert.equal(new Set(data.objects.map((o) => o.id)).size, 4, "ID harus unik");
  });
});

test("objek: ekspor-impor bolak-balik mempertahankan objek dan posisinya", async () => {
  await withApp({}, async (app) => {
    app.click(-2, 1); app.click(3, -1); app.click(0, 3);
    const first = await app.exportJson();
    await app.importJson(first);
    const second = await app.exportJson();
    assert.deepEqual(second.objects, first.objects);
  });
});

test("objek: impor menolak id ganda, sel ganda, di luar grid, dan definisi tak dikenal tanpa mengubah scene", async () => {
  await withApp({}, async (app) => {
    app.click(1, 1);
    const before = await app.exportJson();
    const base = { format: "isoplay-world", version: 1, gridSize: 9, tiles: [] };
    const bad = [
      [{ id: "a", definitionId: "cube", col: 0, row: 0 }, { id: "a", definitionId: "cube", col: 1, row: 0 }],
      [{ id: "a", definitionId: "cube", col: 0, row: 0 }, { id: "b", definitionId: "cube", col: 0, row: 0 }],
      [{ id: "a", definitionId: "cube", col: 9, row: 0 }],
      [{ id: "a", definitionId: "sphere", col: 0, row: 0 }],
      [{ id: "", definitionId: "cube", col: 0, row: 0 }],
      [null],
    ];
    for (const objects of bad) {
      await app.importJson({ ...base, objects });
      assert.deepEqual(await app.exportJson(), before, `ditolak: ${JSON.stringify(objects)}`);
    }
  });
});

test("objek: Undo/Redo penambahan objek", async () => {
  await withApp({}, async (app) => {
    app.click(-2, 2);
    app.undo();
    assert.equal((await app.exportJson()).objects.length, 0);
    app.redo();
    assert.deepEqual(cells(await app.exportJson()), ["-2,2"]);
  });
});

test("objek: rotasi lalu Undo/Redo memakai koordinat baru", async () => {
  await withApp({}, async (app) => {
    app.click(2, 1);
    app.rotate("left");
    const rotated = cells(await app.exportJson());
    assert.deepEqual(rotated, ["-1,2"]);
    app.undo();
    assert.equal((await app.exportJson()).objects.length, 0);
    app.redo();
    assert.deepEqual(cells(await app.exportJson()), rotated);
  });
});

test("objek: empat rotasi mengembalikan posisi awal", async () => {
  await withApp({}, async (app) => {
    app.click(3, -2); app.click(-1, 4);
    const before = await app.exportJson();
    for (let i = 0; i < 4; i += 1) app.rotate("left");
    assert.deepEqual((await app.exportJson()).objects, before.objects);
  });
});

test("objek: mengecilkan grid membuang objek di luar, Undo memulihkan, Redo membuangnya lagi", async () => {
  await withApp({ gridSize: 11 }, async (app) => {
    app.click(5, 0); app.click(-1, 1);
    app.setGridSize(9);
    assert.deepEqual(cells(await app.exportJson()), ["-1,1"]);
    app.undo();
    assert.deepEqual(cells(await app.exportJson()), ["-1,1", "5,0"]);
    app.redo();
    assert.deepEqual(cells(await app.exportJson()), ["-1,1"]);
  });
});

test("objek: Undo pengecilan grid lalu tambah objek tidak menabrak ID objek yang dipulihkan", async () => {
  await withApp({ gridSize: 11 }, async (app) => {
    app.click(5, 0);
    app.setGridSize(9);
    app.undo();
    app.click(-4, 0);
    const data = await app.exportJson();
    assert.equal(data.objects.length, 2);
    assert.equal(new Set(data.objects.map((o) => o.id)).size, 2);
  });
});

test("objek: panel detail menampilkan 'Support level' terbaru setelah Undo elevasi", async () => {
  await withApp({}, async (app) => {
    app.click(2, 2);                       // objek di (2,2) pada tinggi 0
    app.useTile();
    app.click(2, 2);                       // pilih tile yang sama
    app.elements["elevation-inc"].fire("click");
    app.elements["elevation-inc"].fire("click");
    app.useObject();
    app.click(2, 2);                       // pilih objek; panel membaca tinggi tile
    const row = () => app.detailText().find((line) => line.startsWith("Support level"));
    assert.equal(row(), "Support level=2");
    app.undo();                            // elevasi kembali 1, objek masih terpilih
    assert.equal(row(), "Support level=1", `panel basi: ${row()}`);
  });
});

test("objek: mode kamera 'Follow object' memusatkan objek aktif di layar", async () => {
  await withApp({}, async (app) => {
    app.click(3, -2);
    app.followMode();
    app.render(); app.render(); app.render();
    const [x, y] = app.translations.at(-3);
    // posisi dunia objek: ((3-(-2))*32, (3+(-2))*16) = (160, 16); offset = -pos
    assert.ok(Math.abs(x - (W / 2 - 160)) < 1, `translate x = ${x}`);
    assert.ok(Math.abs(y - (H / 2 - 16)) < 1, `translate y = ${y}`);
  });
});

test("objek: daftar objek memilih objek dan panel detail terisi", async () => {
  await withApp({}, async (app) => {
    app.click(-3, 1); app.click(3, 1);
    app.pickFromList("object-1");
    const lines = app.detailText();
    assert.ok(lines.includes("Name=Object 01"), JSON.stringify(lines));
    assert.ok(lines.includes("Coordinates=(-3, 1)"), JSON.stringify(lines));
  });
});

test("objek: pilihan objek dibersihkan saat berpindah ke alat tile", async () => {
  await withApp({}, async (app) => {
    app.click(-3, 1);
    assert.equal(app.detailText().length, 6);
    app.useTile();
    assert.equal(app.detailText().length, 0, "berpindah ke tile membersihkan pilihan objek");
    app.useObject();
    assert.equal(app.detailText().length, 0, "objek tetap tidak terpilih saat kembali ke alat objek");
  });
});

test("objek: Undo dan Redo membatalkan lompatan aktif", async () => {
  await withApp({}, async (app) => {
    app.setObjectType("actor");
    app.click(0, 0);

    app.startJump();
    assert.equal(app.pendingTimers.size, 1, "lompatan membuat satu timer aktif");
    app.keydown({ key: "d", code: "KeyD" });
    app.undo();
    assert.equal(app.pendingTimers.size, 0, "Undo membatalkan timer lompatan");
    assert.equal(app.clearedTimers.length, 1);
    assert.deepEqual(cells(await app.exportJson()), ["0,0"]);

    app.startJump();
    assert.equal(app.pendingTimers.size, 1);
    app.redo();
    assert.equal(app.pendingTimers.size, 0, "Redo juga membatalkan timer lompatan");
    assert.equal(app.clearedTimers.length, 2);
    assert.deepEqual(cells(await app.exportJson()), ["0,-1"]);
  });
});

test("objek: lompatan tidak menembus platform yang menempel tepat di atas objek", async () => {
  await withApp({}, async (app) => {
    app.setObjectType("actor");
    app.click(0, 0);
    app.usePlatform();
    app.click(0, 0);
    app.useObject();
    app.click(0, 0);
    assert.equal((await app.exportJson()).objects[0].type, "actor", "aktor harus terpilih kembali");

    app.startJump();
    assert.equal(app.pendingTimers.size, 0,
      "platform menempel tepat di batas atas objek (tanpa ruang) sehingga lompatan harus ditolak");
  });
});

test("objek: ruang parsial di bawah platform membatasi tinggi lompatan", async () => {
  for (const headroom of [1, 2, 3]) {
    await withApp({}, async (app) => {
      app.setObjectType("actor");
      app.click(0, 0);
      app.usePlatform();
      app.click(0, 0); // air level awal 4, tepat di atas aktor setebal 4 level
      app.adjustPlatformAir(1, headroom); // ruang kepala 1, 2, atau 3 level
      app.setTileElevation(-1, 0, 3);
      app.useObject();
      app.click(0, 0);

      app.startJump();
      assert.equal(app.pendingTimers.size, 1, `ruang ${headroom} level tetap memungkinkan lompatan`);
      app.keydown({ key: "w" }); // tujuan membutuhkan support level 3
      const object = (await app.exportJson()).objects[0];
      assert.equal(object.col, headroom === 3 ? -1 : 0,
        `ruang ${headroom} level ${headroom === 3 ? "mencapai" : "tidak mencapai"} level 3`);
    });
  }
});

test("platform: kontrol air level dan thickness tersimpan di scene", async () => {
  await withApp({}, async (app) => {
    app.usePlatform();
    app.click(1, 1);
    app.adjustPlatformAir(1);
    app.adjustPlatformThickness(1);

    const [platform] = (await app.exportJson()).platforms;
    assert.equal(platform.airLevel, 1);
    assert.equal(platform.thickness, 16);
  });
});

test("objek: impor scene membatalkan lompatan aktif meski ID objek dipakai ulang", async () => {
  await withApp({}, async (app) => {
    app.setObjectType("actor");
    app.click(0, 0);
    app.startJump();
    assert.equal(app.pendingTimers.size, 1);

    await app.importJson({
      format: "isoplay-world", version: 1, gridSize: 9, tiles: [],
      objects: [{ id: "object-1", definitionId: "cube", type: "actor", col: 1, row: 0 }],
    });

    assert.equal(app.pendingTimers.size, 0, "impor membatalkan timer dari scene sebelumnya");
    assert.equal(app.clearedTimers.length, 1);
    assert.deepEqual(await app.exportJson().then((data) => data.objects.map(({ id, type, col, row }) => ({ id, type, col, row }))), [
      { id: "object-1", type: "actor", col: 1, row: 0 },
    ]);
  });
});

test("objek: WASD dan tombol panah memakai pemetaan gerak yang sama", async () => {
  const cases = [
    ["w", -1, 0], ["ArrowUp", -1, 0],
    ["a", 0, 1], ["ArrowLeft", 0, 1],
    ["s", 1, 0], ["ArrowDown", 1, 0],
    ["d", 0, -1], ["ArrowRight", 0, -1],
  ];
  for (const [key, col, row] of cases) {
    await withApp({}, async (app) => {
      app.click(0, 0);
      app.keydown({ key });
      assert.deepEqual(cells(await app.exportJson()), [`${col},${row}`], `key ${key}`);
    });
  }
});

test("objek: gerak ditahan pada keempat batas grid", async () => {
  const cases = [
    [4, 0, "s"], [-4, 0, "w"], [0, 4, "a"], [0, -4, "d"],
  ];
  for (const [col, row, key] of cases) {
    await withApp({}, async (app) => {
      app.click(col, row);
      app.keydown({ key });
      assert.deepEqual(cells(await app.exportJson()), [`${col},${row}`], `blocked at (${col}, ${row}) with ${key}`);
    });
  }
});

test("objek: gerak ditolak ketika sel tujuan sudah ditempati", async () => {
  await withApp({}, async (app) => {
    await app.importJson({
      format: "isoplay-world", version: 1, gridSize: 9, tiles: [],
      objects: [
        { id: "object-1", definitionId: "cube", col: 0, row: 0 },
        { id: "object-2", definitionId: "cube", col: 0, row: -1 },
      ],
    });
    app.pickFromList("object-1");
    app.keydown({ key: "d" });
    assert.deepEqual(cells(await app.exportJson()), ["0,-1", "0,0"]);
  });
});

test("objek: gerak diizinkan untuk beda support dua level dan ditolak untuk tiga level", async () => {
  await withApp({}, async (app) => {
    app.click(0, 0);
    app.useTile();
    app.click(0, -1);
    app.elements["elevation-inc"].fire("click");
    app.elements["elevation-inc"].fire("click");
    app.useObject();
    app.pickFromList("object-1");
    app.keydown({ key: "d" });
    assert.deepEqual(cells(await app.exportJson()), ["0,-1"], "two levels remain traversable");
  });

  await withApp({}, async (app) => {
    app.click(0, 0);
    app.useTile();
    app.click(0, -1);
    for (let level = 0; level < 3; level += 1) app.elements["elevation-inc"].fire("click");
    app.useObject();
    app.pickFromList("object-1");
    app.keydown({ key: "d" });
    assert.deepEqual(cells(await app.exportJson()), ["0,0"], "three levels exceed the movement threshold");
  });
});

test("objek: Undo dan Redo perubahan tipe memulihkan tipe sebelumnya", async () => {
  await withApp({}, async (app) => {
    app.setObjectType("actor");
    app.click(0, 0);
    app.setObjectType("default");
    assert.equal((await app.exportJson()).objects[0].type, "default");
    app.undo();
    assert.equal((await app.exportJson()).objects[0].type, "actor");
    app.redo();
    assert.equal((await app.exportJson()).objects[0].type, "default");
  });
});

test("sandbox: snapshot mempertahankan elevasi, tipe objek, rotasi, kamera, dan mode follow", async () => {
  await withApp({}, async (app) => {
    app.setObjectType("actor");
    app.click(1, 0);
    app.useTile();
    app.click(2, 2);
    app.elements["elevation-inc"].fire("click");
    app.elements["elevation-inc"].fire("click");
    app.useObject();
    app.pickFromList("object-1");
    app.followMode();
    app.rotate("left");
    app.elements.canvas.fire("wheel", { deltaY: -100, clientX: W / 2 + 40, clientY: H / 2, preventDefault() {} });

    app.keydown({ key: "r", shiftKey: true });
    assert.equal(app.openedWindows.length, 1);
    assert.equal(app.channels.length, 1);
    const channel = app.channels[0];
    assert.ok(channel.name.startsWith("isoplay-sandbox-"));
    assert.equal(app.pendingTimers.size, 1, "sandbox channel schedules its cleanup timeout");

    channel.dispatch({ type: "sandbox-ready" });
    assert.equal(channel.messages.length, 1);
    const message = channel.messages[0];
    assert.equal(message.type, "plane-snapshot");
    assert.equal(message.snapshot.gridSize, 9);
    assert.deepEqual(message.snapshot.elevations, [{ col: -2, row: 2, height: 2 }]);
    assert.deepEqual(message.snapshot.objects, [{
      id: "object-1", definitionId: "cube", type: "actor", col: 0, row: 1,
      thickness: 4, collision: true, creationOrder: 1, supportPlatformId: null,
    }]);
    assert.equal(message.snapshot.planeOrientation, 1);
    assert.equal(message.snapshot.cameraFollowMode, true);
    assert.ok(message.snapshot.camera.zoom > 1);

    channel.dispatch({ type: "snapshot-received" });
    assert.equal(channel.closed, true);
    assert.equal(app.pendingTimers.size, 0);
    assert.equal(app.clearedTimers.length, 1);
  });
});

test("objek: kolom berelevasi di depan kubus digambar setelah kubus (urutan painter)", async () => {
  await withApp({}, async (app) => {
    app.setObjectType("actor");
    app.click(0, 0);                       // kubus actor di (0,0)
    app.useTile();
    app.click(1, 1);                       // tile di depan kubus (col+row lebih besar)
    for (let i = 0; i < 3; i += 1) app.elements["elevation-inc"].fire("click");
    app.useObject();
    app.fillStyles.length = 0;
    app.render();
    const cubeTop = app.fillStyles.indexOf("#9e9e9e");
    const walls = app.fillStyles.flatMap((color, index) => ["#2d2d2d", "#252525"].includes(color) ? [index] : []);
    assert.ok(cubeTop >= 0, "puncak kubus actor tergambar");
    assert.ok(walls.some((index) => index > cubeTop), `dinding tile depan harus setelah puncak kubus actor (kubus=${cubeTop}, dinding=${walls})`);
  });
});

test("objek: urutan muka kubus kanan, kiri, lalu atas", async () => {
  await withApp({}, async (app) => {
    app.click(0, 0);
    app.fillStyles.length = 0;
    app.render();
    const faces = app.fillStyles.filter((color) => ["#2d2d2d", "#252525", "#404040"].includes(color));
    assert.deepEqual(faces, ["#2d2d2d", "#252525", "#404040"]);
  });
});
