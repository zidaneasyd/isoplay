import test from "node:test";
import assert from "node:assert/strict";
import { createTileInfoPanel } from "../src/modules/controls/tile-info-panel.js";

test("tile status shows one selected coordinate and a count for multiple tiles", () => {
  const hover = {};
  const active = {};
  const panel = createTileInfoPanel(hover, active);

  assert.equal(active.textContent, "0 tile aktif");
  panel.showActive([{ col: -2, row: 3 }]);
  assert.equal(active.textContent, "(-2, 3)");
  panel.showActive([{ col: -2, row: 3 }, { col: 1, row: 0 }]);
  assert.equal(active.textContent, "2 tile aktif");
});
