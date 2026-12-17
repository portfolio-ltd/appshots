/**
 * Seeded randomness. Every "hand-made" detail (wobble, blob outlines, where a
 * sparkle lands) comes from here, so the same config always renders the same
 * pixels: screenshots can be regenerated in CI and diffed.
 */

/** FNV-1a over the parts, as an unsigned 32-bit seed. */
export function hashSeed(...parts: (string | number)[]): number {
  let h = 0x811c9dc5;
  for (const ch of parts.join("|")) {
    h ^= ch.codePointAt(0)!;
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export type Rand = () => number;

/** mulberry32: small, fast, and good enough for decoration. Returns values in [0, 1). */
export function rng(seed: number): Rand {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A value in [min, max). */
export function between(rand: Rand, min: number, max: number) {
  return min + (max - min) * rand();
}

export function pick<T>(rand: Rand, items: readonly T[]): T {
  return items[Math.floor(rand() * items.length) % items.length];
}

/** Smooth 1-D value noise in [-1, 1]; `t` is in lattice units. */
export function noise1(seed: number): (t: number) => number {
  const at = (i: number) => rng(hashSeed(seed, i))() * 2 - 1;
  return (t) => {
    const i = Math.floor(t);
    const f = t - i;
    const s = f * f * (3 - 2 * f);
    return at(i) * (1 - s) + at(i + 1) * s;
  };
}
