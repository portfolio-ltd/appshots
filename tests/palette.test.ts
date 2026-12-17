import { describe, expect, it } from "vitest";
import { readPalette } from "@/lib/palette";

/** A picture of `width`×`height`, coloured by `at(x, y)`. */
function picture(width: number, height: number, at: (x: number, y: number) => [number, number, number, number?]): Uint8Array {
  const rgba = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [r, g, b, a = 255] = at(x, y);
      rgba.set([r, g, b, a], (y * width + x) * 4);
    }
  }
  return rgba;
}

describe("readPalette", () => {
  // Paper background, a dark "device" filling most of the middle, a blue caption bar and a small orange accent.
  const width = 100, height = 200;
  const rgba = picture(width, height, (x, y) => {
    if (x >= 8 && x < 92 && y >= 50 && y < 192) return x > 70 && y > 170 ? [242, 87, 27] : [28, 29, 55];
    if (y >= 20 && y < 30 && x >= 20 && x < 80) return [43, 63, 224];
    return [244, 241, 234];
  });
  const palette = readPalette(rgba, width, height);

  it("takes the background from the edges, not from whatever covers the most area", () => {
    expect(palette.swatches[0].hex).toBe("#1c1d37");
    expect(palette.suggested.bg).toBe("#f4f1ea");
  });

  it("suggests the most contrasting colour for text and the most vivid as the accent", () => {
    expect(palette.suggested.ink).toBe("#1c1d37");
    expect(["#2b3fe0", "#f2571b"]).toContain(palette.suggested.accent);
  });

  it("reports shares that add up to the picture", () => {
    expect(palette.swatches.reduce((sum, s) => sum + s.share, 0)).toBeCloseTo(1, 1);
    for (const s of palette.swatches) expect(s.hex).toMatch(/^#[0-9a-f]{6}$/);
  });

  it("merges the shades of a gradient into one swatch", () => {
    const fade = picture(64, 64, (_x, y) => [200 + Math.round(y / 4), 100, 100]);
    expect(readPalette(fade, 64, 64).swatches).toHaveLength(1);
  });

  it("leaves the accent out of a picture with no vivid colour, and ignores transparent pixels", () => {
    const grey = picture(40, 40, (x) => (x < 20 ? [250, 250, 250] : [20, 20, 20]));
    expect(readPalette(grey, 40, 40).suggested.accent).toBeUndefined();
    const clear = picture(10, 10, () => [255, 0, 0, 0]);
    expect(readPalette(clear, 10, 10).swatches).toEqual([]);
  });

  it("limits the number of swatches", () => {
    const stripes = picture(80, 10, (x) => [Math.floor(x / 10) * 36, 255 - Math.floor(x / 10) * 36, (Math.floor(x / 10) * 90) % 256]);
    expect(readPalette(stripes, 80, 10, 3).swatches).toHaveLength(3);
  });
});
