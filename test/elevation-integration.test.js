import test from "node:test";
import assert from "node:assert/strict";

const W = 1440;
const H = 900;
let instance = 0;

// Memuat main.js dengan DOM tiruan ringkas. Mengembalikan kendali untuk menggerakkan UI
// dan menghitung panggilan gambar per frame.
async function loadApp({ gridSize = 9 } = {}) {
  const saved = {
    document: globalThis.document, window: globalThis.window,
    raf: globalThis.requestAnimationFrame, Path2D: globalThis.Path2D,
    createObjectURL: URL.createObjectURL, revokeObjectURL: URL.revokeObjectURL,
  };
  const frames = [];
  const calls = { fills: 0, strokes: 0 };
  const alerts = [];
  const exported = { blob: null };
  const context = new Proxy({
    fill() { calls.fills += 1; },
    stroke() { calls.strokes += 1; },
  }, { get: (target, key) => (key in target ? target[key] : () => {}), set: (target, key, value) => { target[key] = value; return true; } });

  const element = (extra = {}) => {
    const listeners = new Map();
    return Object.assign({
      listeners,
      style: {},
      addEventListener(name, fn) { if (!listeners.has(name)) listeners.set(name, []); listeners.get(name).push(fn); },
      removeEventListener() {},
      dispatchEvent(event) { for (const fn of listeners.get(event.type) ?? []) fn(event); return true; },
      getBoundingClientRect: () => ({ left: 0, top: 0 }),
      setPointerCapture() {},
      fire(name, event = {}) { for (const fn of listeners.get(name) ?? []) fn({ preventDefault() {}, ...event }); },
    }, extra);
  };

  const canvas = element({ width: 0, height: 0, getContext: () => context });
  const slider = element({ value: String(gridSize) });
  const readout = { textContent: "" };
  const elements = {
    canvas,
    "grid-size": slider,
    "grid-size-value": {},
    "show-axes": element({ checked: true }),
    "show-grid": element({ checked: true }),
    "tile-selection": element({ checked: true }),
    "sandbox-mode": element({ checked: false }),
    "hover-coordinates": {},
    "active-coordinates": {},
    "elevation-inc": element(),
    "elevation-dec": element(),
    "elevation-value": readout,
    "save-json": element(),
    "import-json": element(),
    "import-json-file": element({ files: [], value: "" }),
  };

  globalThis.document = {
    hidden: false,
    addEventListener() {},
    getElementById: (id) => elements[id],
    createElement: () => ({ click() {} }),
  };
  globalThis.window = {
    innerWidth: W, innerHeight: H, devicePixelRatio: 1,
    addEventListener() {},
    alert: (message) => alerts.push(message),
  };
  globalThis.requestAnimationFrame = (callback) => { frames.push(callback); return frames.length; };
  globalThis.Path2D = class { moveTo() {} lineTo() {} closePath() {} };
  URL.createObjectURL = (blob) => { exported.blob = blob; return "blob:test"; };
  URL.revokeObjectURL = () => {};

  instance += 1;
  await import(`../src/js/main.js?elevation-integration=${instance}`);

  let clock = 1000;
  const app = {
    elements, alerts, calls, readout, exported,
    // Jalankan semua frame yang tertunda; kembalikan jumlah fill/stroke frame tersebut.
    frame() {
      calls.fills = 0;
      calls.strokes = 0;
      while (frames.length) frames.shift()((clock += 16));
      return { fills: calls.fills, strokes: calls.strokes };
    },
    // Paksa satu frame penuh lalu ukur (frame() saja hanya menguras frame yang sudah antre).
    render() {
      elements["show-grid"].dispatchEvent({ type: "change" });
      return app.frame();
    },
    // Matikan seleksi tile: menghapus seleksi dan hover agar overlay tidak ikut terhitung.
    deselect() {
      elements["tile-selection"].checked = false;
      elements["tile-selection"].dispatchEvent({ type: "change" });
    },
    point: (col, row) => ({ clientX: W / 2 + (col - row) * 32, clientY: H / 2 + (col + row) * 16 }),
    click(col, row, extra = {}) {
      canvas.fire("pointerdown", { ...app.point(col, row), button: 0, pointerId: 1, ...extra });
      canvas.fire("pointerup", { ...app.point(col, row) });
    },
    selectBoard(size) {
      const k = (size - 1) / 2;
      canvas.fire("pointerdown", { ...app.point(-k, -k), button: 0, shiftKey: true, pointerId: 1 });
      for (let row = -k; row <= k; row += 1) {
        canvas.fire("pointermove", { ...app.point(-k, row), buttons: 1, shiftKey: true });
        canvas.fire("pointermove", { ...app.point(k, row), buttons: 1, shiftKey: true });
      }
      canvas.fire("pointerup", { ...app.point(k, k) });
    },
    zoomOut() { canvas.fire("wheel", { deltaY: 1400, clientX: W / 2, clientY: H / 2 }); },
    setGridSize(size) {
      slider.value = String(size);
      slider.dispatchEvent({ type: "input" });
    },
    async importJson(data) {
      const file = elements["import-json-file"];
      file.files = [{ text: async () => (typeof data === "string" ? data : JSON.stringify(data)) }];
      for (const fn of file.listeners.get("change")) await fn({});
    },
    async exportJson() {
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

const raiseOne = (app, col, row, times = 1) => {
  app.click(col, row);
  for (let i = 0; i < times; i += 1) app.elements["elevation-inc"].fire("click");
};

test("render: satu tile berelevasi di grid 99x99 memakai papan ber-cache, bukan menggambar ulang semua tile", async () => {
  await withApp({ gridSize: 99 }, (app) => {
    const flat = app.render();
    raiseOne(app, 0, 0);
    app.deselect();
    const raised = app.render();
    assert.ok(raised.fills - flat.fills <= 5, `fill naik ${raised.fills - flat.fills}; harus ~3 (2 dinding + puncak)`);
    app.zoomOut();
    const zoomedOut = app.render();
    assert.ok(zoomedOut.fills <= 15 && zoomedOut.strokes <= 15,
      `zoom 0.25: ${zoomedOut.fills} fill / ${zoomedOut.strokes} stroke (jalur lama ~157)`);
  });
});

test("render: satu tile berelevasi + seluruh papan terseleksi tidak menggambar overlay satu per satu", async () => {
  await withApp({ gridSize: 99 }, (app) => {
    raiseOne(app, 0, 0);
    app.selectBoard(99);
    app.zoomOut();
    const { fills, strokes } = app.render();
    assert.ok(fills <= 30 && strokes <= 30,
      `${fills} fill / ${strokes} stroke untuk 9801 overlay; harus digabung (kontrol tanpa elevasi: 3/6)`);
  });
});

test("render: biaya gambar overlay berbanding dengan jumlah kolom berelevasi, bukan jumlah tile terseleksi", async () => {
  await withApp({ gridSize: 99 }, (app) => {
    raiseOne(app, 0, 0);
    raiseOne(app, 10, -7);
    raiseOne(app, -12, 5);
    app.selectBoard(99);
    app.zoomOut();
    const { fills } = app.render();
    // 3 kolom x (2 dinding + puncak) + papan + sumbu + beberapa batch overlay
    assert.ok(fills <= 40, `${fills} fill dengan 3 kolom dan 9801 tile terseleksi`);
  });
});

test("elevasi: menekan + terus-menerus berhenti di batas atas, menekan - berhenti di nol", async () => {
  await withApp({}, (app) => {
    app.click(0, 0);
    for (let i = 0; i < 100; i += 1) app.elements["elevation-inc"].fire("click");
    assert.match(app.readout.textContent, /^32 /, `readout: ${app.readout.textContent}`);
    for (let i = 0; i < 200; i += 1) app.elements["elevation-dec"].fire("click");
    assert.match(app.readout.textContent, /^0 /, `readout: ${app.readout.textContent}`);
  });
});

test("elevasi: seleksi bertinggi campuran menampilkan 'Campuran' dan naik bersama", async () => {
  await withApp({}, (app) => {
    app.click(0, 0);
    app.elements["elevation-inc"].fire("click");
    app.click(2, 0, { shiftKey: true });
    assert.equal(app.readout.textContent, "Campuran");
    app.elements["elevation-inc"].fire("click");
    app.elements["elevation-inc"].fire("click");
    assert.equal(app.readout.textContent, "Campuran", "selisih satu tetap campuran setelah naik bersama");
  });
});

test("impor: nilai tidak valid ditolak seluruhnya dan scene yang ada tidak berubah", async () => {
  await withApp({}, async (app) => {
    const flat = app.render();
    const base = { format: "isoplay-world", version: 1, gridSize: 9 };
    const invalid = [
      { ...base, tiles: [{ col: 0, row: 0, height: 3 }, { col: 1, row: 0, height: 33 }] },
      { ...base, tiles: [{ col: 0, row: 0, height: 3 }, { col: 1, row: 0, height: -1 }] },
      { ...base, tiles: [{ col: 0, row: 0, height: 3 }, { col: 1, row: 0, height: 1.5 }] },
      { ...base, tiles: [{ col: 0, row: 0, height: 3 }, { col: 9, row: 0, height: 1 }] },
      { ...base, tiles: [{ col: 0, row: 0, height: Number.MAX_SAFE_INTEGER }] },
      { ...base, gridSize: 10, tiles: [] },
      { ...base, version: 2, tiles: [] },
      "bukan json",
    ];
    for (const data of invalid) await app.importJson(data);
    assert.equal(app.alerts.length, invalid.length, "setiap berkas tidak valid memunculkan peringatan");
    assert.deepEqual(app.render(), flat, "tile pertama yang valid tidak boleh bocor ke scene");
  });
});

test("impor: berkas valid memunculkan kolom (2 dinding + puncak) pada posisi yang benar", async () => {
  await withApp({}, async (app) => {
    const flat = app.render();
    await app.importJson({ format: "isoplay-world", version: 1, gridSize: 9, tiles: [{ col: 0, row: 0, height: 3 }] });
    assert.equal(app.alerts.length, 0);
    const raised = app.render();
    assert.equal(raised.fills - flat.fills, 3);
  });
});

test("ekspor/impor: hanya tile bertinggi > 0 disimpan dan data kembali identik", async () => {
  const world = {
    format: "isoplay-world", version: 1, gridSize: 9, elevationStepPx: 8,
    tiles: [
      { col: -2, row: -3, height: 1 },
      { col: 4, row: -3, height: 32 },
      { col: 0, row: 0, height: 7 },
      { col: -4, row: 4, height: 2 },
    ],
  };
  const sorted = [...world.tiles].sort((a, b) => a.row - b.row || a.col - b.col);
  await withApp({}, async (app) => {
    await app.importJson({ ...world, tiles: sorted });
    const out = await app.exportJson();
    assert.equal(out.gridSize, 9);
    assert.deepEqual(out.tiles, sorted, "ekspor harus sparse dan terurut baris-kolom");
    assert.ok(out.tiles.every((tile) => tile.height > 0));
    const before = app.render();
    await app.importJson(out);
    assert.deepEqual(app.render(), before, "impor ulang menghasilkan render yang sama");
  });
});

test("impor: ukuran grid dari berkas diterapkan dan elevasi tidak bergeser", async () => {
  await withApp({ gridSize: 9 }, async (app) => {
    await app.importJson({ format: "isoplay-world", version: 1, gridSize: 21, tiles: [{ col: 8, row: -9, height: 5 }] });
    app.frame();
    const out = await app.exportJson();
    assert.equal(out.gridSize, 21);
    assert.deepEqual(out.tiles, [{ col: 8, row: -9, height: 5 }]);
  });
});

test("resize: elevasi hantu di luar grid tidak menghilangkan dinding tile tepi", async () => {
  await withApp({ gridSize: 15 }, async (app) => {
    const flat = app.render();
    // Urutan penting: setelah (5,0) naik, titik tengah (4,0) tertutup dinding +Y miliknya.
    raiseOne(app, 4, 0, 3); // tile tepi grid 9; tetangga +X-nya adalah sel hantu (5,0)
    raiseOne(app, 5, 0, 6); // di luar grid 9 setelah mengecil (pusat = 4)
    app.deselect();
    app.setGridSize(9);
    const after = app.render();
    const out = await app.exportJson();
    assert.deepEqual(out.tiles, [{ col: 4, row: 0, height: 3 }], "elevasi (5,0) harus hilang bersama grid");
    assert.equal(after.fills - flat.fills, 3,
      "tile tepi tetap menggambar 2 dinding + puncak; tetangga di luar grid dibaca tinggi 0");
  });
});

test("resize: membesarkan lagi tidak menghidupkan kembali elevasi yang sudah dibuang (perilaku terdokumentasi)", async () => {
  await withApp({ gridSize: 15 }, async (app) => {
    raiseOne(app, 7, 0, 5);
    app.setGridSize(9);
    app.frame();
    app.setGridSize(15);
    app.frame();
    const out = await app.exportJson();
    assert.deepEqual(out.tiles, [], "keputusan desain: elevasi di luar grid tidak diingat");
  });
});

test("resize: elevasi di dalam grid yang tersisa bertahan setelah mengecil lalu membesar", async () => {
  await withApp({ gridSize: 9 }, async (app) => {
    raiseOne(app, 1, 1, 4);
    app.setGridSize(15);
    app.frame();
    app.setGridSize(9);
    app.frame();
    const out = await app.exportJson();
    assert.deepEqual(out.tiles, [{ col: 1, row: 1, height: 4 }]);
  });
});
