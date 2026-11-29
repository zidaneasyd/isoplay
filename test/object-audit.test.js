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
    setAttribute() {}, click() {}, style: {},
    classList: { toggle() {}, add() {}, remove() {} },
  };
}

async function loadApp({ gridSize = 9 } = {}) {
  const saved = {
    document: globalThis.document, window: globalThis.window,
    raf: globalThis.requestAnimationFrame, Path2D: globalThis.Path2D,
    createObjectURL: URL.createObjectURL, revokeObjectURL: URL.revokeObjectURL,
  };
  const frames = [];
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
  const elements = {
    canvas, "grid-size": slider, "grid-size-value": {}, "show-axes": element({ checked: true }),
    "show-grid": element({ checked: true }), "tile-tool": element(), "object-tool": element(),
    "sandbox-mode": element({ checked: false }), "hover-coordinates": {}, "active-coordinates": {},
    "elevation-inc": element(), "elevation-dec": element(), "elevation-value": { textContent: "" },
    "undo-action": element({ disabled: true }), "redo-action": element({ disabled: true }),
    "reset-camera": element(), "save-json": element(), "import-json": element(),
    "import-json-file": element({ files: [], value: "" }),
    objectsList: element(), "object-details": element(), "object-count": { textContent: "" },
    "camera-mode": dropdown, "rotate-clockwise": element(),
  };

  globalThis.document = {
    hidden: false, addEventListener() {},
    getElementById: (id) => elements[id],
    createElement: () => fakeNode(),
  };
  globalThis.window = {
    innerWidth: W, innerHeight: H, devicePixelRatio: 1, addEventListener() {},
    alert: () => {}, prompt: () => "uji",
  };
  globalThis.requestAnimationFrame = (callback) => { frames.push(callback); return frames.length; };
  globalThis.Path2D = class { moveTo() {} lineTo() {} closePath() {} };
  URL.createObjectURL = (blob) => { exported.blob = blob; return "blob:test"; };
  URL.revokeObjectURL = () => {};

  instance += 1;
  await import(`../src/modules/app/main.js?object-audit=${instance}`);

  let clock = 1000;
  const detailText = () => elements["object-details"].children
    .map((row) => row.children.map((cell) => cell.textContent).join("="));
  const app = {
    elements, translations, detailText, fillStyles,
    frame() { while (frames.length) frames.shift()((clock += 16)); },
    render() { elements["show-grid"].dispatchEvent({ type: "change" }); app.frame(); },
    point: (col, row) => ({ clientX: W / 2 + (col - row) * 32, clientY: H / 2 + (col + row) * 16 }),
    click(col, row) {
      canvas.fire("pointerdown", { ...app.point(col, row), button: 0, pointerId: 1 });
      canvas.fire("pointerup", { ...app.point(col, row) });
    },
    useTile() { elements["tile-tool"].fire("click"); },
    useObject() { elements["object-tool"].fire("click"); },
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

test("objek: pilihan objek bertahan saat pindah ke alat tile dan dibersihkan saat kembali ke alat objek (perilaku saat ini)", async () => {
  await withApp({}, async (app) => {
    app.click(-3, 1);
    assert.equal(app.detailText().length, 5);
    app.useTile();
    assert.equal(app.detailText().length, 5, "pindah ke tile tidak menghapus pilihan objek");
    app.useObject();
    assert.equal(app.detailText().length, 0, "kembali ke objek membersihkan pilihan");
  });
});

test("objek: kolom berelevasi di depan kubus digambar setelah kubus (urutan painter)", async () => {
  await withApp({}, async (app) => {
    app.click(0, 0);                       // kubus di (0,0)
    app.useTile();
    app.click(1, 1);                       // tile di depan kubus (col+row lebih besar)
    for (let i = 0; i < 3; i += 1) app.elements["elevation-inc"].fire("click");
    app.fillStyles.length = 0;
    app.render();
    const cubeTop = app.fillStyles.indexOf("#9e9e9e");
    const wall = app.fillStyles.indexOf("#2d2d2d");
    assert.ok(cubeTop >= 0, "puncak kubus tergambar");
    assert.ok(wall > cubeTop, `dinding tile depan harus setelah kubus (kubus=${cubeTop}, dinding=${wall})`);
  });
});

test("objek: urutan muka kubus kanan, kiri, lalu atas", async () => {
  await withApp({}, async (app) => {
    app.click(0, 0);
    app.fillStyles.length = 0;
    app.render();
    const faces = app.fillStyles.filter((color) => ["#848484", "#6c6c6c", "#9e9e9e"].includes(color));
    assert.deepEqual(faces, ["#848484", "#6c6c6c", "#9e9e9e"]);
  });
});
