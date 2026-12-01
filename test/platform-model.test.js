import test from "node:test";
import assert from "node:assert/strict";
import { createPlatformModel, DEFAULT_PLATFORM_THICKNESS_PX } from "../src/modules/models/platform-model.js";

test("addAt places a platform on an empty cell at ground air level", () => {
  const model = createPlatformModel();
  const platform = model.addAt(2, -1);

  assert.deepEqual(platform, {
    id: "platform-1",
    col: 2,
    row: -1,
    thickness: DEFAULT_PLATFORM_THICKNESS_PX,
    airLevel: 0,
  });
  assert.equal(model.hasAt(2, -1), true);
  assert.equal(model.hasAt(0, 0), false);
  assert.deepEqual(model.getPlatforms(), [platform]);
});

test("addAt stacks a second platform directly on top of an existing one on the same cell", () => {
  const model = createPlatformModel();
  const first = model.addAt(0, 0);
  const second = model.addAt(0, 0);

  assert.equal(second.airLevel, first.airLevel + first.thickness / DEFAULT_PLATFORM_THICKNESS_PX);
  assert.equal(model.getPlatforms().length, 2);
});

test("addAt honors minimumAirLevel so new platforms clear existing objects", () => {
  const model = createPlatformModel();
  const platform = model.addAt(1, 1, DEFAULT_PLATFORM_THICKNESS_PX, undefined, 3);

  assert.equal(platform.airLevel, 3);
});

test("addAt with an explicit airLevel rejects a cell that is already occupied there", () => {
  const model = createPlatformModel();
  model.addAt(0, 0, DEFAULT_PLATFORM_THICKNESS_PX, 0);

  assert.equal(model.addAt(0, 0, DEFAULT_PLATFORM_THICKNESS_PX, 0), null);
  assert.equal(model.getPlatforms().length, 1);
});

test("restore validates thickness, air level, and rejects duplicate ids or overlaps", () => {
  const model = createPlatformModel();
  const base = { id: "platform-a", col: 2, row: 2, thickness: DEFAULT_PLATFORM_THICKNESS_PX, airLevel: 0 };

  assert.equal(model.restore(null), false);
  assert.equal(model.restore({ ...base, thickness: 5 }), false, "thickness bukan kelipatan unit dasar");
  assert.equal(model.restore({ ...base, airLevel: -1 }), false);
  assert.equal(model.restore({ ...base, col: 2.5 }), false);
  assert.equal(model.restore(base), true);
  assert.equal(model.restore(base), false, "id duplikat ditolak");
  assert.equal(model.restore({ ...base, id: "platform-b" }), false, "sel yang sama sudah ditempati pada air level yang sama");
  assert.deepEqual(model.getPlatforms(), [base]);
});

test("remove deletes a platform once and is a no-op afterward", () => {
  const model = createPlatformModel();
  const platform = model.addAt(3, 3);

  assert.deepEqual(model.remove(platform.id), platform);
  assert.equal(model.hasAt(3, 3), false);
  assert.equal(model.remove(platform.id), null);
});

test("move relocates a platform and rejects overlapping destinations", () => {
  const model = createPlatformModel();
  const moving = model.addAt(0, 0);
  const blocker = model.addAt(1, 0);
  void blocker;

  assert.equal(model.move(moving.id, 1, 0), false, "tujuan sudah ditempati pada air level yang sama");
  assert.equal(model.move(moving.id, 1, 0, 5), true, "air level berbeda tidak tumpang tindih");
  assert.equal(model.hasAt(0, 0), false);
  assert.equal(model.getAt(1, 0).airLevel, 5);
  assert.equal(model.move("missing", 2, 2), false);
});

test("setThickness enforces the step unit and blocks overlap with a stacked platform", () => {
  const model = createPlatformModel();
  const lower = model.addAt(0, 0);
  model.addAt(0, 0);

  assert.equal(model.setThickness(lower.id, 10), false, "bukan kelipatan unit dasar");
  assert.equal(model.setThickness(lower.id, DEFAULT_PLATFORM_THICKNESS_PX * 2), false, "akan menabrak platform di atasnya");
  assert.equal(model.setThickness(lower.id, DEFAULT_PLATFORM_THICKNESS_PX), false, "nilai sama bukan perubahan");
});

test("setAirLevel moves a single platform vertically and rejects collisions", () => {
  const model = createPlatformModel();
  const a = model.addAt(0, 0);
  const b = model.addAt(0, 0);

  assert.equal(model.setAirLevel(b.id, 50), true);
  assert.equal(model.getAt(0, 0).id, b.id);
  assert.equal(model.setAirLevel(a.id, 50), false, "akan bertumpuk dengan platform b");
});

test("setAirLevels applies a batch atomically and rejects any change that would overlap", () => {
  const model = createPlatformModel();
  const a = model.addAt(0, 0);
  const b = model.addAt(1, 1);

  assert.equal(model.setAirLevels([{ id: a.id, airLevel: 10 }, { id: b.id, airLevel: 20 }]), true);
  assert.equal(model.getAt(0, 0).airLevel, 10);
  assert.equal(model.getAt(1, 1).airLevel, 20);

  const c = model.addAt(5, 5);
  const d = model.addAt(5, 5, DEFAULT_PLATFORM_THICKNESS_PX, 50);
  assert.equal(
    model.setAirLevels([{ id: c.id, airLevel: 50 }]),
    false,
    "akan bertumpang tindih dengan d pada level 50, dan seluruh batch harus dibatalkan"
  );
  assert.equal(model.getAt(5, 5).id, d.id, "level c tidak boleh berubah karena batch gagal");
});

test("getAt and hasAt report the highest-stacked platform on a cell", () => {
  const model = createPlatformModel();
  const low = model.addAt(0, 0);
  const high = model.addAt(0, 0);

  assert.equal(model.getAt(0, 0).id, high.id);
  assert.equal(model.hasAt(0, 0), true);
  assert.equal(model.hasAt(9, 9), false);
  void low;
});

test("left and right rotation remap platform anchors the same way as other models", () => {
  const leftModel = createPlatformModel();
  const leftPlatform = leftModel.addAt(2, -1);
  assert.equal(leftModel.rotate("left"), true);
  assert.deepEqual(leftModel.getPlatforms()[0], { ...leftPlatform, col: 1, row: 2 });

  const rightModel = createPlatformModel();
  const rightPlatform = rightModel.addAt(2, -1);
  assert.equal(rightModel.rotate("right"), true);
  assert.deepEqual(rightModel.getPlatforms()[0], { ...rightPlatform, col: -1, row: -2 });
  assert.equal(rightModel.rotate("up"), false);
});

test("retainWithinGrid removes platforms outside the new grid and keeps edge cells", () => {
  const model = createPlatformModel();
  const edge = model.addAt(4, -4);
  const outside = model.addAt(5, 0);

  assert.deepEqual(model.retainWithinGrid(9), [outside]);
  assert.equal(model.hasAt(4, -4), true);
  assert.equal(model.hasAt(5, 0), false);
  assert.deepEqual(model.getPlatforms(), [edge]);
});

test("clear empties every platform", () => {
  const model = createPlatformModel();
  model.addAt(0, 0);
  model.addAt(1, 1);

  model.clear();
  assert.deepEqual(model.getPlatforms(), []);
  assert.equal(model.hasAt(0, 0), false);
});
