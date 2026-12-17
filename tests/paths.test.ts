import { describe, expect, it } from "vitest";
import {
  blobPath,
  convexOverlap,
  inflate,
  pathBounds,
  pointInConvex,
  rectCorners,
  rotatedRectCorners,
  roundRectPath,
  sketchRoundRect,
  wobble,
  type PathData,
} from "@/lib/render/paths";
import { hashSeed, noise1, rng } from "@/lib/render/random";

const numbers = (d: PathData) => d.flatMap((c) => c.slice(1) as number[]);

describe("seeded randomness", () => {
  it("repeats for the same seed and differs for another", () => {
    const a = rng(42), b = rng(42), c = rng(43);
    const seqA = [a(), a(), a()], seqB = [b(), b(), b()], seqC = [c(), c(), c()];
    expect(seqA).toEqual(seqB);
    expect(seqA).not.toEqual(seqC);
    for (const v of seqA) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });

  it("hashes strings and numbers to a stable integer", () => {
    expect(hashSeed("marker", 1)).toBe(hashSeed("marker", 1));
    expect(hashSeed("marker", 1)).not.toBe(hashSeed("marker", 2));
    expect(Number.isInteger(hashSeed("a"))).toBe(true);
  });

  it("makes smooth noise in -1…1", () => {
    const n = noise1(7);
    for (let t = 0; t < 20; t += 0.37) expect(Math.abs(n(t))).toBeLessThanOrEqual(1);
    expect(Math.abs(n(1.0) - n(1.01))).toBeLessThan(0.1);
  });
});

describe("geometry helpers", () => {
  it("measures a path's bounds", () => {
    const b = pathBounds(roundRectPath({ x: 10, y: 20, w: 100, h: 50 }, 8));
    expect(b.x).toBeCloseTo(10);
    expect(b.y).toBeCloseTo(20);
    expect(b.w).toBeCloseTo(100);
    expect(b.h).toBeCloseTo(50);
  });

  it("detects overlap between a rotated device and a caption box", () => {
    const device = rotatedRectCorners(500, 900, 400, 800, 20);
    expect(convexOverlap(device, rectCorners({ x: 300, y: 600, w: 200, h: 100 }))).toBe(true);
    expect(convexOverlap(device, rectCorners({ x: 0, y: 0, w: 200, h: 100 }))).toBe(false);
  });

  it("tells whether a point is inside a convex shape", () => {
    const square = rectCorners({ x: 0, y: 0, w: 10, h: 10 });
    expect(pointInConvex({ x: 5, y: 5 }, square)).toBe(true);
    expect(pointInConvex({ x: 15, y: 5 }, square)).toBe(false);
  });

  it("inflates a rectangle on every side", () => {
    expect(inflate({ x: 10, y: 10, w: 20, h: 20 }, 5)).toEqual({ x: 5, y: 5, w: 30, h: 30 });
  });
});

describe("hand-drawn shapes", () => {
  it("are the same for the same seed", () => {
    const r = { x: 0, y: 0, w: 400, h: 800 };
    expect(sketchRoundRect(r, 60, 5)).toEqual(sketchRoundRect(r, 60, 5));
    expect(sketchRoundRect(r, 60, 5)).not.toEqual(sketchRoundRect(r, 60, 6));
  });

  it("stay close to the shape they trace", () => {
    const r = { x: 100, y: 100, w: 400, h: 800 };
    const b = pathBounds(sketchRoundRect(r, 60, 11));
    expect(b.x).toBeGreaterThan(40);
    expect(b.x + b.w).toBeLessThan(560);
    expect(b.h).toBeGreaterThan(760);
  });

  it("wobble moves points by no more than a few amplitudes and keeps the count", () => {
    const line = Array.from({ length: 30 }, (_, i) => ({ x: i * 10, y: 0 }));
    const out = wobble(line, 4, 80, 3);
    expect(out).toHaveLength(30);
    for (const p of out) expect(Math.abs(p.y)).toBeLessThanOrEqual(12);
  });

  it("never produce NaN", () => {
    const all = [...sketchRoundRect({ x: 0, y: 0, w: 1, h: 1 }, 0, 1), ...blobPath(0, 0, 100, rng(1))];
    for (const v of numbers(all)) expect(Number.isFinite(v)).toBe(true);
  });
});
