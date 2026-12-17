import { deflateSync, inflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { pngFile, pngScanlines } from "@/lib/png";

describe("png", () => {
  const width = 5, height = 4;
  const rgba = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) rgba.set([i * 9, 255 - i * 7, (i * 31) % 256, 255], i * 4);

  it("writes an 8-bit RGB header with no alpha channel", () => {
    const file = pngFile(width, height, deflateSync(pngScanlines(rgba, width, height)));
    const view = new DataView(file.buffer);
    expect([...file.slice(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect(view.getUint32(16)).toBe(width);
    expect(view.getUint32(20)).toBe(height);
    expect(file[24]).toBe(8);
    expect(file[25]).toBe(2);
  });

  it("round-trips the pixels through its filters", () => {
    const lines = inflateSync(deflateSync(pngScanlines(rgba, width, height)));
    const stride = width * 3;
    const out = new Uint8Array(stride * height);
    const paeth = (a: number, b: number, c: number) => {
      const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
      return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
    };
    for (let y = 0; y < height; y++) {
      const filter = lines[y * (stride + 1)];
      for (let i = 0; i < stride; i++) {
        const raw = lines[y * (stride + 1) + 1 + i];
        const left = i >= 3 ? out[y * stride + i - 3] : 0;
        const up = y > 0 ? out[(y - 1) * stride + i] : 0;
        const upLeft = y > 0 && i >= 3 ? out[(y - 1) * stride + i - 3] : 0;
        const predicted = [0, left, up, (left + up) >> 1, paeth(left, up, upLeft)][filter];
        out[y * stride + i] = (raw + predicted) & 0xff;
      }
    }
    for (let i = 0; i < width * height; i++) {
      expect([...out.slice(i * 3, i * 3 + 3)]).toEqual([...rgba.slice(i * 4, i * 4 + 3)]);
    }
  });
});
