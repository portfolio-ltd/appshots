import { contrast, toHex } from "./render/color";

/**
 * Reads the colours a picture is made of, so a reference screenshot's palette
 * can be carried into a config's `colors`. Pure: the caller decodes the image.
 */

export interface Swatch {
  hex: string;
  /** Share of the picture, 0–1. */
  share: number;
}

export interface ReadPalette {
  /** Most to least common. */
  swatches: Swatch[];
  /**
   * A starting point for `colors` in appshots.json: `bg` is the colour at the picture's edges, `ink` the
   * one that contrasts most with it, `accent` the most vivid. In a screenshot of a store listing the
   * swatches include the pictured app's own UI, so check them against the picture.
   */
  suggested: { bg: string; ink: string; accent?: string };
}

interface Bucket { r: number; g: number; b: number; n: number }

const distance = (a: Bucket, b: Bucket) => Math.hypot(a.r - b.r, a.g - b.g, a.b - b.b);

/** How vivid a colour is, 0–1. Unlike HSV saturation, a near-black navy scores low. */
function chroma({ r, g, b }: Bucket): number {
  return (Math.max(r, g, b) - Math.min(r, g, b)) / 255;
}

/** The dominant colours of RGBA pixels, with near-identical shades merged. */
export function readPalette(rgba: ArrayLike<number>, width: number, height: number, max = 6): ReadPalette {
  // Up to about 40,000 samples: plenty for flat marketing art, and fast on a 4K screenshot.
  const step = Math.max(1, Math.round(Math.sqrt((width * height) / 40_000)));
  const buckets = new Map<number, Bucket>();
  // A store screenshot is mostly the app's own UI, inside the device. Its background is what reaches the edges.
  const edge = new Map<number, number>();
  const band = Math.max(1, Math.round(Math.min(width, height) * 0.04));
  let total = 0;
  for (let y = 0; y < height; y += step) {
    for (let x = 0; x < width; x += step) {
      const i = (y * width + x) * 4;
      if (rgba[i + 3] < 128) continue;
      const r = rgba[i], g = rgba[i + 1], b = rgba[i + 2];
      const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
      const bucket = buckets.get(key);
      if (bucket) {
        bucket.r += r;
        bucket.g += g;
        bucket.b += b;
        bucket.n++;
      } else {
        buckets.set(key, { r, g, b, n: 1 });
      }
      if (x < band || y < band || x >= width - band || y >= height - band) edge.set(key, (edge.get(key) ?? 0) + 1);
      total++;
    }
  }
  if (total === 0) return { swatches: [], suggested: { bg: "#ffffff", ink: "#000000" } };

  const mean = (k: Bucket): Bucket => ({ r: k.r / k.n, g: k.g / k.n, b: k.b / k.n, n: k.n });
  const ranked = [...buckets.values()].map(mean).sort((a, b) => b.n - a.n);

  // A gradient or a JPEG spreads one colour over many buckets: fold each into the commonest shade near it.
  const merged: Bucket[] = [];
  for (const bucket of ranked) {
    const near = merged.find((m) => distance(m, bucket) < 42);
    if (near) near.n += bucket.n;
    else merged.push({ ...bucket });
  }
  merged.sort((a, b) => b.n - a.n);

  const hex = (k: Bucket) => toHex({ r: Math.round(k.r), g: Math.round(k.g), b: Math.round(k.b) });
  const visible = merged.filter((m) => m.n / total >= 0.004);
  // Each edge sample votes for the swatch its shade was folded into, so a striped or graded background counts as one.
  const votes = new Map<Bucket, number>();
  for (const [key, n] of edge) {
    const shade = mean(buckets.get(key)!);
    const swatch = merged.reduce((best, m) => (distance(m, shade) < distance(best, shade) ? m : best));
    votes.set(swatch, (votes.get(swatch) ?? 0) + n);
  }
  const bg = [...votes.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? visible[0];
  const others = visible.filter((m) => m !== bg);
  // A sliver of pure black (a camera cutout, a bezel) must not pass for the text colour.
  const sizeable = others.filter((m) => m.n / total >= 0.015);
  const ink = [...(sizeable.length ? sizeable : others)].sort((a, b) => contrast(hex(b), hex(bg)) - contrast(hex(a), hex(bg)))[0]
    ?? { r: 255 - bg.r, g: 255 - bg.g, b: 255 - bg.b, n: 0 };
  // The accent is the most vivid colour, weighted a little by how much of the picture it covers.
  const accent = others
    .filter((m) => m !== ink && chroma(m) > 0.25 && contrast(hex(m), hex(bg)) > 1.3)
    .sort((a, b) => chroma(b) * Math.sqrt(b.n) - chroma(a) * Math.sqrt(a.n))[0];

  return {
    swatches: visible.slice(0, max).map((m) => ({ hex: hex(m), share: m.n / total })),
    suggested: { bg: hex(bg), ink: hex(ink), ...(accent ? { accent: hex(accent) } : {}) },
  };
}
