import { test } from "node:test";
import assert from "node:assert/strict";
import { createSpriteController } from "../../src/sprite-controller.js";
import { HW, HH } from "../../src/config.js";

const fakeBitmap = (w = 100, h = 50) => ({ width: w, height: h });

function makeController() {
  let changes = 0;
  const ctrl = createSpriteController({ onHistoryChange: () => changes++ });
  return { ctrl, changes: () => changes };
}

test("import memusatkan sprite di origin dunia dan memilihnya di mode sprite", () => {
  const { ctrl } = makeController();
  ctrl.setMode(true);
  const s = ctrl.importSprite({ bitmap: fakeBitmap(100, 50), name: "a.png" });
  assert.equal(s.x, -50);
  assert.equal(s.y, -25);
  assert.equal(s.selected, true);
  assert.equal(ctrl.undoCount, 1);
});

test("import memakai posisi eksplisit bila diberikan", () => {
  const { ctrl } = makeController();
  ctrl.setMode(true);
  const s = ctrl.importSprite({ bitmap: fakeBitmap(10, 10), x: 7, y: -3 });
  assert.deepEqual([s.x, s.y], [7, -3]);
});

test("drag snap: geseran selalu kelipatan kisi isometrik", () => {
  const { ctrl } = makeController();
  ctrl.setMode(true);
  ctrl.importSprite({ bitmap: fakeBitmap(), x: 0, y: 0 });
  ctrl.beginDrag(10, 10);
  for (const [wx, wy] of [[30, 25], [80, 13], [-55, 70], [123, -47], [0, 200]]) {
    ctrl.updateDrag(wx, wy);
    const { x, y } = ctrl.getSprite();
    const dr = (x / HW + y / HH) / 2;
    const dc = (y / HH - x / HW) / 2;
    assert.ok(Number.isInteger(dr) && Number.isInteger(dc), `(${x},${y}) bukan titik kisi`);
  }
  ctrl.endDrag();
});

test("drag bebas (Shift) bergerak per piksel dan endDrag menulis satu entri riwayat", () => {
  const { ctrl } = makeController();
  ctrl.setMode(true);
  ctrl.importSprite({ bitmap: fakeBitmap(), x: 0, y: 0 });
  ctrl.beginDrag(0, 0);
  ctrl.updateDrag(3, 4, { freeMove: true });
  ctrl.updateDrag(5, 7, { freeMove: true });
  assert.equal(ctrl.endDrag(), true);
  assert.deepEqual([ctrl.getSprite().x, ctrl.getSprite().y], [5, 7]);
  assert.equal(ctrl.undoCount, 2);
  ctrl.undo();
  assert.deepEqual([ctrl.getSprite().x, ctrl.getSprite().y], [0, 0]);
  ctrl.redo();
  assert.deepEqual([ctrl.getSprite().x, ctrl.getSprite().y], [5, 7]);
});

test("drag tanpa perpindahan tidak menambah riwayat", () => {
  const { ctrl } = makeController();
  ctrl.setMode(true);
  ctrl.importSprite({ bitmap: fakeBitmap(), x: 0, y: 0 });
  ctrl.beginDrag(0, 0);
  ctrl.updateDrag(2, 1);
  assert.equal(ctrl.endDrag(), false);
  assert.equal(ctrl.undoCount, 1);
});

test("hapus lalu undo mengembalikan sprite yang sama", () => {
  const { ctrl } = makeController();
  ctrl.setMode(true);
  const bmp = fakeBitmap();
  ctrl.importSprite({ bitmap: bmp, x: 4, y: 8 });
  assert.equal(ctrl.deleteSprite(), true);
  assert.equal(ctrl.getSprite(), null);
  ctrl.undo();
  assert.equal(ctrl.getSprite().bitmap, bmp);
  assert.deepEqual([ctrl.getSprite().x, ctrl.getSprite().y], [4, 8]);
});

test("undo impor kedua mengembalikan sprite pertama", () => {
  const { ctrl } = makeController();
  ctrl.setMode(true);
  const a = fakeBitmap(10, 10);
  const b = fakeBitmap(20, 20);
  ctrl.importSprite({ bitmap: a, x: 1, y: 1 });
  ctrl.importSprite({ bitmap: b, x: 2, y: 2 });
  ctrl.undo();
  assert.equal(ctrl.getSprite().bitmap, a);
});

test("snapshot riwayat tidak ikut berubah saat sprite digeser", () => {
  const { ctrl } = makeController();
  ctrl.setMode(true);
  ctrl.importSprite({ bitmap: fakeBitmap(), x: 0, y: 0 });
  ctrl.nudge(1, 0);
  ctrl.beginDrag(0, 0);
  ctrl.updateDrag(50, 50, { freeMove: true });
  ctrl.endDrag();
  ctrl.undo();
  assert.deepEqual([ctrl.getSprite().x, ctrl.getSprite().y], [1, 0]);
  ctrl.undo();
  assert.deepEqual([ctrl.getSprite().x, ctrl.getSprite().y], [0, 0]);
});

test("nudge hanya bekerja saat sprite terpilih di mode sprite", () => {
  const { ctrl } = makeController();
  ctrl.importSprite({ bitmap: fakeBitmap(), x: 0, y: 0 });
  assert.equal(ctrl.nudge(1, 0), false);
  ctrl.setMode(true);
  ctrl.setSelected(true);
  assert.equal(ctrl.nudge(1, 0), true);
});

test("keluar dari mode sprite saat drag tetap mencatat perpindahan ke riwayat", () => {
  const { ctrl } = makeController();
  ctrl.setMode(true);
  ctrl.importSprite({ bitmap: fakeBitmap(), x: 0, y: 0 });
  ctrl.beginDrag(0, 0);
  ctrl.updateDrag(40, 30, { freeMove: true });
  ctrl.setMode(false);
  assert.equal(ctrl.isDragging(), false);
  assert.equal(ctrl.undoCount, 2, "perpindahan hilang dari riwayat");
  ctrl.undo();
  assert.deepEqual([ctrl.getSprite().x, ctrl.getSprite().y], [0, 0]);
});

test("Esc saat drag membatalkan perpindahan (kembali ke posisi awal)", () => {
  const { ctrl } = makeController();
  ctrl.setMode(true);
  ctrl.importSprite({ bitmap: fakeBitmap(), x: 0, y: 0 });
  ctrl.beginDrag(0, 0);
  ctrl.updateDrag(40, 30, { freeMove: true });
  ctrl.setSelected(false);
  assert.deepEqual([ctrl.getSprite().x, ctrl.getSprite().y], [0, 0], "sprite tertinggal di posisi drag tanpa riwayat");
  assert.equal(ctrl.undoCount, 1);
});

test("nudge berulang (key repeat) digabung menjadi satu entri riwayat", () => {
  const { ctrl } = makeController();
  ctrl.setMode(true);
  ctrl.importSprite({ bitmap: fakeBitmap(), x: 0, y: 0 });
  for (let i = 0; i < 100; i++) ctrl.nudge(1, 0, { coalesce: i > 0 });
  assert.equal(ctrl.getSprite().x, 100);
  assert.equal(ctrl.undoCount, 2, "satu tahan tombol membanjiri riwayat");
  ctrl.undo();
  assert.equal(ctrl.getSprite().x, 0);
});

test("ukuran riwayat memperhitungkan memori bitmap", () => {
  const { ctrl } = makeController();
  ctrl.setMode(true);
  // 3000x3000 RGBA ~ 36 MB > batas 32 MB: impor ke-2 harus menggusur entri lama
  ctrl.importSprite({ bitmap: fakeBitmap(3000, 3000) });
  ctrl.importSprite({ bitmap: fakeBitmap(3000, 3000) });
  assert.equal(ctrl.undoCount, 1, "bitmap besar ditahan di riwayat tanpa batas memori");
});
