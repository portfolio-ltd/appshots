/**
 * A minimal PNG writer for opaque images: 8-bit RGB, no alpha channel.
 *
 * Canvas encoders always write RGBA, and both stores ask for screenshots
 * without an alpha channel (App Store Connect rejects them outright), so the
 * exports go through this instead. The zlib step is supplied by the caller:
 * `node:zlib` in the CLI, `CompressionStream` in the browser.
 */

const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

let crcTable: Uint32Array | null = null;

function crc32(bytes: Uint8Array, start: number, end: number): number {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (let i = start; i < end; i++) c = crcTable[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

/**
 * RGBA pixels → filtered RGB scanlines, ready to be zlib-compressed. Each row
 * gets whichever of the five PNG filters leaves the smallest residue.
 */
export function pngScanlines(rgba: ArrayLike<number>, width: number, height: number): Uint8Array {
  const stride = width * 3;
  const out = new Uint8Array((stride + 1) * height);
  let prev = new Uint8Array(stride);
  let row = new Uint8Array(stride);
  const candidates = Array.from({ length: 5 }, () => new Uint8Array(stride));

  for (let y = 0; y < height; y++) {
    for (let x = 0, i = y * width * 4, o = 0; x < width; x++, i += 4, o += 3) {
      row[o] = rgba[i];
      row[o + 1] = rgba[i + 1];
      row[o + 2] = rgba[i + 2];
    }
    const sums = [0, 0, 0, 0, 0];
    for (let i = 0; i < stride; i++) {
      const cur = row[i];
      const left = i >= 3 ? row[i - 3] : 0;
      const up = prev[i];
      const upLeft = i >= 3 ? prev[i - 3] : 0;
      const values = [cur, cur - left, cur - up, cur - ((left + up) >> 1), cur - paeth(left, up, upLeft)];
      for (let f = 0; f < 5; f++) {
        const v = values[f] & 0xff;
        candidates[f][i] = v;
        sums[f] += v < 128 ? v : 256 - v;
      }
    }
    let best = 0;
    for (let f = 1; f < 5; f++) if (sums[f] < sums[best]) best = f;
    const at = y * (stride + 1);
    out[at] = best;
    out.set(candidates[best], at + 1);
    [prev, row] = [row, prev];
  }
  return out;
}

/** Wraps zlib-compressed scanlines (from `pngScanlines`) in a PNG file. */
export function pngFile(width: number, height: number, compressed: Uint8Array): Uint8Array {
  const out = new Uint8Array(8 + 25 + 12 + compressed.length + 12);
  const view = new DataView(out.buffer);
  out.set(SIGNATURE, 0);
  let at = 8;
  const chunk = (type: string, length: number, write: (dataAt: number) => void) => {
    view.setUint32(at, length);
    for (let i = 0; i < 4; i++) out[at + 4 + i] = type.charCodeAt(i);
    write(at + 8);
    view.setUint32(at + 8 + length, crc32(out, at + 4, at + 8 + length));
    at += 12 + length;
  };
  chunk("IHDR", 13, (p) => {
    view.setUint32(p, width);
    view.setUint32(p + 4, height);
    out[p + 8] = 8; // bit depth
    out[p + 9] = 2; // colour type: RGB
  });
  chunk("IDAT", compressed.length, (p) => out.set(compressed, p));
  chunk("IEND", 0, () => undefined);
  return out;
}
