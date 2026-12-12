// Uji end-to-end headless: `npm run test:e2e` (perlu `npm i` + `npx playwright install chromium` sekali).
import { chromium } from "playwright";
import { readFile } from "node:fs/promises";
import { startServer } from "../serve.mjs";
import { makePng } from "./png.mjs";

const VW = 1280, VH = 800;
const results = [];
const server = await startServer(0);
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: VW, height: VH }, deviceScaleFactor: 1, acceptDownloads: true });

const pageErrors = [];
page.on("pageerror", e => pageErrors.push(e.message));
page.on("console", m => { if (m.type() === "error") pageErrors.push(m.text()); });

async function step(name, fn) {
  try { await fn(); results.push([true, name]); }
  catch (e) { results.push([false, name, e.message.split("\n")[0]]); }
}
function expect(cond, msg) { if (!cond) throw new Error(msg); }
const text = sel => page.locator(sel).innerText();
const idle = () => page.waitForTimeout(80);
async function spriteInfo() {
  const t = await text("#spriteInfo");
  const m = t.match(/(\d+)×(\d+)px \((-?\d+), (-?\d+)\)/);
  return m ? { w: +m[1], h: +m[2], x: +m[3], y: +m[4] } : null;
}
// Kamera default (zoom 1, pan di tengah) -> world (x,y) = layar (x+VW/2, y+VH/2)
const toScreen = (wx, wy) => [wx + VW / 2, wy + VH / 2];
// Koordinat sprite relatif origin grid (sudut atas tile 0,0); grid 9×9 -> originY = -144
let originY = -144;
const spriteToScreen = (sx, sy) => toScreen(sx, sy + originY);
async function countColor(points, test) {
  let n = 0;
  for (const [x, y] of points) { const [r, g, b] = await pixel(x, y); if (test(r, g, b)) n++; }
  return n;
}
async function pixel(x, y) {
  return page.evaluate(([x, y]) => Array.from(
    document.getElementById("isoCanvas").getContext("2d").getImageData(x, y, 1, 1).data), [x, y]);
}
async function importSprite(buffer, name = "sprite.png") {
  await page.setInputFiles("#spriteFileInput", { name, mimeType: "image/png", buffer });
  await page.waitForFunction(() => document.getElementById("spriteInfo").textContent !== "-");
  await idle();
}
async function dragMouse(from, to, { shift = false, steps = 8 } = {}) {
  await page.mouse.move(...from);
  if (shift) await page.keyboard.down("Shift");
  await page.mouse.down();
  await page.mouse.move(...to, { steps });
  await page.mouse.up();
  if (shift) await page.keyboard.up("Shift");
  await idle();
}
const isDisabled = action => page.locator(`.tools [data-action="${action}"], .dropdown [data-action="${action}"]`).first().isDisabled();

await page.goto(base);
await page.waitForFunction(() => /FPS|Idle/.test(document.getElementById("fpsStat").textContent));
await idle();

await step("halaman dimuat tanpa error konsol", async () => {
  expect(pageErrors.length === 0, pageErrors.join(" | "));
});

await step("plane: klik tile memilih 1 tile", async () => {
  await page.mouse.click(...toScreen(0, 0));
  await idle();
  expect(/\(4, 4\)/.test(await text("#activeInfo")), await text("#activeInfo"));
});

await step("plane: Ctrl+↑ elevasi lalu Ctrl+Z undo", async () => {
  await page.keyboard.press("Control+ArrowUp");
  await idle();
  expect(/Undo 1/.test(await text("#historyStat")), await text("#historyStat"));
  await page.keyboard.press("Control+z");
  await idle();
  expect(/Undo 0 \/ Redo 1/.test(await text("#historyStat")), await text("#historyStat"));
});

await step("impor sprite: pindah ke mode Sprite, terpusat, tombol plane nonaktif", async () => {
  await importSprite(makePng(100, 50, [220, 40, 40]), "merah.png");
  const s = await spriteInfo();
  expect(s && s.w === 100 && s.h === 50 && s.x === -50 && s.y === 119, JSON.stringify(s));
  expect(await page.locator('[data-mode="sprite"]').getAttribute("aria-pressed") === "true", "mode switch");
  expect(await isDisabled("elev+"), "elev+ masih aktif di mode sprite");
  expect(!(await isDisabled("delete-sprite")), "hapus sprite nonaktif");
});

await step("sprite benar-benar tergambar di canvas", async () => {
  const [sx, sy] = toScreen(-40, -20);
  const [r, g, b] = await pixel(sx, sy);
  expect(r > 150 && g < 90 && b < 90, `pixel ${r},${g},${b}`);
});

await step("drag sprite snap ke kisi iso (dx=70, dy=20 -> +64,+32)", async () => {
  const [cx, cy] = toScreen(0, 0);
  await dragMouse([cx, cy], [cx + 70, cy + 20]);
  const s = await spriteInfo();
  expect(s.x === 14 && s.y === 151, JSON.stringify(s));
  expect(/Undo 2/.test(await text("#historyStat")), await text("#historyStat"));
});

await step("Shift+drag bergerak bebas per piksel", async () => {
  const [cx, cy] = spriteToScreen(14 + 50, 151 + 25);
  await dragMouse([cx, cy], [cx + 3, cy + 5], { shift: true });
  const s = await spriteInfo();
  expect(s.x === 17 && s.y === 156, JSON.stringify(s));
});

await step("Shift+Panah nudge 1px, lalu undo", async () => {
  await page.keyboard.press("Shift+ArrowRight");
  await idle();
  expect((await spriteInfo()).x === 18, JSON.stringify(await spriteInfo()));
  await page.keyboard.press("Control+z");
  await idle();
  expect((await spriteInfo()).x === 17, JSON.stringify(await spriteInfo()));
});

await step("tahan Shift+Panah (key repeat) = satu langkah undo", async () => {
  const before = await text("#historyStat");
  const n0 = +before.match(/Undo (\d+)/)[1];
  await page.keyboard.down("Shift");
  await page.keyboard.down("ArrowDown");
  for (let i = 0; i < 9; i++) await page.keyboard.down("ArrowDown"); // repeat=true
  await page.keyboard.up("ArrowDown");
  await page.keyboard.up("Shift");
  await idle();
  const s = await spriteInfo();
  expect(s.y === 166, JSON.stringify(s));
  const n1 = +(await text("#historyStat")).match(/Undo (\d+)/)[1];
  expect(n1 === n0 + 1, `riwayat bertambah ${n1 - n0} entri`);
  await page.keyboard.press("Control+z");
  await idle();
  expect((await spriteInfo()).y === 156, JSON.stringify(await spriteInfo()));
});

await step("Esc di tengah drag membatalkan geseran", async () => {
  const s0 = await spriteInfo();
  const [cx, cy] = spriteToScreen(s0.x + 50, s0.y + 25);
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx + 140, cy + 60, { steps: 6 });
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await idle();
  const s1 = await spriteInfo();
  expect(s1.x === s0.x && s1.y === s0.y, `${JSON.stringify(s0)} -> ${JSON.stringify(s1)}`);
});

await step("drag area kosong di mode sprite = pan (sprite tidak bergeser)", async () => {
  const s0 = await spriteInfo();
  await dragMouse([150, 650], [250, 650]);
  const s1 = await spriteInfo();
  expect(s1.x === s0.x && s1.y === s0.y, "sprite ikut bergeser");
  await page.keyboard.press("Control+0");
  await idle();
});

await step("Delete menghapus sprite, Ctrl+Z mengembalikan", async () => {
  const s0 = await spriteInfo();
  await page.mouse.click(...spriteToScreen(s0.x + 50, s0.y + 25));
  await page.keyboard.press("Delete");
  await idle();
  expect(await text("#spriteInfo") === "-", await text("#spriteInfo"));
  await page.keyboard.press("Control+z");
  await idle();
  expect(await spriteInfo(), "sprite tidak kembali");
});

await step("kembali ke Plane: seleksi tile jalan lagi & riwayat terrain terpisah", async () => {
  await page.click('[data-mode="plane"]');
  await idle();
  expect(/Undo 0 \/ Redo 1/.test(await text("#historyStat")), await text("#historyStat"));
  await page.mouse.click(...toScreen(0, 0));
  await idle();
  expect(/\(4, 4\)/.test(await text("#activeInfo")), await text("#activeInfo"));
  expect(!(await isDisabled("elev+")), "elev+ masih nonaktif");
});

await step("Ekspor Base Map PNG lalu impor ulang: sejajar dengan grid", async () => {
  // pilih tile (2,6) dan naikkan 3 level agar bounding box tidak simetris
  const [tx, ty] = toScreen((2 - 6) * 32, -144 + 8 * 16 + 16);
  await page.mouse.click(tx, ty);
  for (let i = 0; i < 3; i++) await page.keyboard.press("Control+ArrowUp");
  await idle();
  const [dl] = await Promise.all([page.waitForEvent("download"), page.keyboard.press("Control+Alt+p")]);
  const buf = await readFile(await dl.path());
  expect(dl.suggestedFilename().startsWith("iso-base-map"), dl.suggestedFilename());
  await importSprite(buf, dl.suggestedFilename());
  const s = await spriteInfo();
  // tile (2,6): x kiri = -128-32, atas = -144+128-3*8; margin bake 2px
  expect(s.x === -162 && s.y === 102, `posisi ${s.x},${s.y} (harusnya -162,102)`);
});

await step("preset terrain dan label default tidak lagi ditampilkan", async () => {
  expect(await page.locator('[data-action^="preset"]').count() === 0, "menu preset masih tersedia");
  expect(await page.locator("#presetName").count() === 0, "label preset masih tersedia");
});

await step("drop file gambar ke kanvas mengimpor sprite", async () => {
  const b64 = makePng(40, 40, [40, 200, 40]).toString("base64");
  await page.evaluate(b64 => {
    const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
    const dt = new DataTransfer();
    dt.items.add(new File([bytes], "hijau.png", { type: "image/png" }));
    window.dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true }));
  }, b64);
  await page.waitForFunction(() => document.getElementById("spriteInfo").textContent.startsWith("40×40"));
});

await step("resize grid: sprite tetap menempel di tile yang sama", async () => {
  // sprite hijau 40×40 terpusat: relatif (−20, 124) -> layar (620..660, 380..420)
  const green = (r, g, b) => g > 150 && r < 100 && b < 100;
  const pts = dy => [[632, 392 + dy], [648, 392 + dy], [632, 408 + dy], [648, 408 + dy], [640, 400 + dy]];
  await idle();
  expect(await countColor(pts(0), green) >= 3, "sprite hijau tidak terlihat sebelum resize");
  await page.click('[data-mode="plane"]');
  await page.keyboard.press("Control+ArrowRight"); // 9 -> 11, origin naik 32px
  await idle();
  expect((await text("#gridStat")).startsWith("11"), await text("#gridStat"));
  expect(await countColor(pts(-32), green) >= 3, "sprite tidak ikut bergeser bersama grid");
  await page.keyboard.press("Control+z");
  await idle();
  expect(await countColor(pts(0), green) >= 3, "sprite tidak kembali setelah undo resize");
});

await step("tidak ada error konsol sepanjang skenario", async () => {
  expect(pageErrors.length === 0, pageErrors.join(" | "));
});

await step("performa: pan 2 detik di grid 999×999 piramida", async () => {
  await page.click('[data-mode="plane"]');
  await page.keyboard.press("Control+3");
  for (let i = 0; i < 20; i++) await page.keyboard.press("Control+Shift+ArrowRight");
  await page.waitForTimeout(300);
  const grid = await text("#gridStat");
  expect(grid.startsWith("999"), grid);
  const frames = await page.evaluate(() => new Promise(resolve => {
    let n = 0; const t0 = performance.now(); const times = [];
    let last = t0;
    window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyD", key: "d" }));
    (function tick(now) {
      times.push(now - last); last = now; n++;
      if (now - t0 < 2000) requestAnimationFrame(tick);
      else {
        window.dispatchEvent(new KeyboardEvent("keyup", { code: "KeyD", key: "d" }));
        times.sort((a, b) => a - b);
        resolve({ fps: n / ((now - t0) / 1000), p95: times[Math.floor(times.length * 0.95)] });
      }
    })(t0);
  }));
  const rebuild = await text("#fpsStat");
  console.log(`      info: ${frames.fps.toFixed(1)} fps, p95 frame ${frames.p95.toFixed(1)} ms, HUD "${rebuild}"`);
});

await browser.close();
server.close();

let failed = 0;
for (const [ok, name, err] of results) {
  console.log(`${ok ? "  ✓" : "  ✗"} ${name}${ok ? "" : `\n      → ${err}`}`);
  if (!ok) failed++;
}
console.log(`\n${results.length - failed}/${results.length} lulus`);
process.exit(failed ? 1 : 0);
