import { deflateSync, crc32 } from "node:zlib";

/** PNG RGBA solid (atau kotak-kotak bila checker=true) tanpa dependensi. */
export function makePng(width, height, [r, g, b, a = 255], { checker = false } = {}) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    const row = y * (width * 4 + 1);
    for (let x = 0; x < width; x++) {
      const dark = checker && ((x >> 3) + (y >> 3)) % 2;
      const o = row + 1 + x * 4;
      raw[o] = dark ? r >> 1 : r; raw[o + 1] = dark ? g >> 1 : g; raw[o + 2] = dark ? b >> 1 : b; raw[o + 3] = a;
    }
  }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td) >>> 0);
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))
  ]);
}
