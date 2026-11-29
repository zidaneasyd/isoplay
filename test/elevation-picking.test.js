import test from "node:test";
import assert from "node:assert/strict";
import { getTileAtPoint } from "../src/modules/interaction/tile-interaction.js";
import { elevationStep as STEP, tileH, tileW } from "../src/modules/core/isometric.js";

const W = 1440;
const H = 900;

function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

const norm = (t) => (t ? { col: t.col + 0, row: t.row + 0, height: t.height + 0 } : t);

// Titik pada jajar genjang dinding, u sepanjang tepi atas, v ke bawah (0..1).
function wallPoint(height, side, u, v) {
  const topY = -height * STEP;
  return side === "x"
    ? { x: (tileW / 2) * (1 - u), y: topY + (tileH / 2) * u + v * height * STEP }
    : { x: (-tileW / 2) * u, y: topY + tileH / 2 - (tileH / 2) * u + v * height * STEP };
}

test("dinding: setiap titik di dalam dinding +X dan +Y tile terisolasi memilih tile itu", () => {
  const misses = [];
  for (const height of [1, 2, 3, 5, 8, 16, 32]) {
    const heightAt = (c, r) => (c === 0 && r === 0 ? height : 0);
    for (const side of ["x", "y"]) {
      for (let i = 0; i <= 40; i += 1) {
        for (let j = 0; j <= 40; j += 1) {
          const u = 0.002 + (0.996 * i) / 40;
          const v = 0.002 + (0.996 * j) / 40;
          const p = wallPoint(height, side, u, v);
          const hit = getTileAtPoint({ x: W / 2 + p.x, y: H / 2 + p.y }, W, H, 9, heightAt, height);
          if (!hit || hit.col !== 0 || hit.row !== 0 || hit.height !== height) {
            misses.push({ height, side, u: +u.toFixed(3), v: +v.toFixed(3), hit });
          }
        }
      }
    }
  }
  assert.equal(misses.length, 0, `${misses.length} titik dinding salah; contoh ${JSON.stringify(misses[0])}`);
});

// ---------- referensi: pemilik piksel menurut urutan painter ----------
function inConvex(poly, x, y) {
  let sign = 0;
  for (let i = 0; i < poly.length; i += 1) {
    const [x1, y1] = poly[i];
    const [x2, y2] = poly[(i + 1) % poly.length];
    const cross = (x2 - x1) * (y - y1) - (y2 - y1) * (x - x1);
    if (cross === 0) continue;
    const s = Math.sign(cross);
    if (sign === 0) sign = s;
    else if (s !== sign) return false;
  }
  return true;
}

function buildReference(gridSize, heightAt) {
  const center = (gridSize - 1) / 2;
  const tiles = [];
  for (let row = -center; row <= center; row += 1) {
    for (let col = -center; col <= center; col += 1) tiles.push({ col, row, height: heightAt(col, row) });
  }
  // depan -> belakang (kebalikan urutan gambar)
  tiles.sort((a, b) => (b.col + b.row) - (a.col + a.row) || (b.col - b.row) - (a.col - a.row));
  const shapes = tiles.map((tile) => {
    const cx = (tile.col - tile.row) * tileW / 2;
    const baseY = (tile.col + tile.row) * tileH / 2;
    const topY = baseY - tile.height * STEP;
    const polys = [[[cx, topY - tileH / 2], [cx + tileW / 2, topY], [cx, topY + tileH / 2], [cx - tileW / 2, topY]]];
    const dropX = (tile.height - heightAt(tile.col + 1, tile.row)) * STEP;
    if (tile.height > 0 && dropX > 0) {
      polys.push([[cx + tileW / 2, topY], [cx, topY + tileH / 2], [cx, topY + tileH / 2 + dropX], [cx + tileW / 2, topY + dropX]]);
    }
    const dropY = (tile.height - heightAt(tile.col, tile.row + 1)) * STEP;
    if (tile.height > 0 && dropY > 0) {
      polys.push([[cx, topY + tileH / 2], [cx - tileW / 2, topY], [cx - tileW / 2, topY + dropY], [cx, topY + tileH / 2 + dropY]]);
    }
    return { tile, polys };
  });
  return (x, y) => {
    for (const { tile, polys } of shapes) {
      if (polys.some((poly) => inConvex(poly, x, y))) return tile;
    }
    return null;
  };
}

test("hit-test: sama dengan pemilik piksel urutan painter (puncak, dinding, lantai) di titik acak", () => {
  const rand = seeded(20261130);
  const offsets = [[0.75, 0], [-0.75, 0], [0, 0.75], [0, -0.75]];
  for (const gridSize of [9, 15]) {
    const center = (gridSize - 1) / 2;
    const map = new Map();
    let maxHeight = 0;
    for (let row = -center; row <= center; row += 1) {
      for (let col = -center; col <= center; col += 1) {
        if (rand() < 0.5) {
          const h = 1 + Math.floor(rand() * 12);
          map.set(`${col},${row}`, h);
          maxHeight = Math.max(maxHeight, h);
        }
      }
    }
    const heightAt = (c, r) => (Math.abs(c) > center || Math.abs(r) > center ? 0 : map.get(`${c},${r}`) ?? 0);
    const owner = buildReference(gridSize, heightAt);
    const spanX = center * tileW + tileW;
    const spanY = center * tileH + tileH + maxHeight * STEP;
    let compared = 0;
    const failures = [];
    for (let i = 0; i < 6000; i += 1) {
      const x = (rand() * 2 - 1) * spanX;
      const y = (rand() * 2 - 1) * spanY;
      const expected = owner(x, y);
      // lewati titik di dekat batas poligon (hasil ambigu)
      if (offsets.some(([dx, dy]) => (owner(x + dx, y + dy)?.col !== expected?.col
        || owner(x + dx, y + dy)?.row !== expected?.row))) continue;
      const actual = getTileAtPoint({ x: W / 2 + x, y: H / 2 + y }, W, H, gridSize, heightAt, maxHeight);
      compared += 1;
      if (JSON.stringify(norm(actual)) !== JSON.stringify(norm(expected))) {
        failures.push({ x: +x.toFixed(2), y: +y.toFixed(2), actual: norm(actual), expected: norm(expected) });
      }
    }
    assert.ok(compared > 2500, `sampel terlalu sedikit (${compared})`);
    assert.equal(failures.length, 0, `grid ${gridSize}: ${failures.length}/${compared} salah; contoh ${JSON.stringify(failures[0])}`);
  }
});
