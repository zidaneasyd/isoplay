export function encodeHeightMapRLE(map) {
  const rle = [];
  if (map.length === 0) return rle;

  let currentVal = map[0];
  let count = 1;
  for (let i = 1; i < map.length; i++) {
    const value = map[i];
    if (value === currentVal) {
      count++;
    } else {
      rle.push(currentVal, count);
      currentVal = value;
      count = 1;
    }
  }
  rle.push(currentVal, count);
  return rle;
}

export function decodeHeightMapRLE(rle, expectedLen, maxElevation) {
  if (!Array.isArray(rle) || rle.length === 0 || (rle.length & 1) !== 0) {
    throw new Error("Data RLE JSON tidak valid.");
  }

  const out = new Uint8Array(expectedLen);
  let offset = 0;
  for (let i = 0; i < rle.length; i += 2) {
    const val = rle[i];
    const run = rle[i + 1];

    if (!Number.isInteger(val) || val < 0 || val > maxElevation) {
      throw new Error(`Nilai elevasi di luar batas (0..${maxElevation}).`);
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
