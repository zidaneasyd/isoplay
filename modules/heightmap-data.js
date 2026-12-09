import { MAX_STORED_ELEVATION } from "./config.js";

export function encodeHeightMapRLE(map) {
      const rle = [];
      const len = map.length;
      if (len === 0) return rle;

      let currentVal = map[0];
      let count = 1;
      for (let i = 1; i < len; i++) {
        const v = map[i];
        if (v === currentVal) {
          count++;
        } else {
          rle.push(currentVal, count);
          currentVal = v;
          count = 1;
        }
      }
      rle.push(currentVal, count);
      return rle;
    }

export function decodeHeightMapRLE(rle, expectedLen) {
      if (!Array.isArray(rle) || rle.length === 0 || (rle.length & 1) !== 0) {
        throw new Error("Data RLE JSON tidak valid.");
      }

      const out = new Uint8Array(expectedLen);
      let offset = 0;

      for (let i = 0; i < rle.length; i += 2) {
        const val = rle[i];
        const run = rle[i + 1];

        if (!Number.isInteger(val) || val < 0 || val > MAX_STORED_ELEVATION) {
          throw new Error(`Nilai elevasi render di luar batas (0..${MAX_STORED_ELEVATION}).`);
        }
        if (!Number.isInteger(run) || run <= 0 || offset + run > expectedLen) {
          throw new Error("Panjang run RLE tidak sesuai dengan ukuran grid.");
        }

        out.fill(val, offset, offset + run);
        offset += run;
      }

      if (offset !== expectedLen) {
        throw new Error("Jumlah total tile RLE tidak lengkap.");
      }
      return out;
    }
