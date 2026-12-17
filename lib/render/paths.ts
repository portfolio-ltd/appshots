import { between, noise1, type Rand } from "./random";

/**
 * Vector shapes as plain data. Everything here is pure: builders return path
 * commands, `draw.ts` replays them onto a canvas. That keeps the hand-drawn
 * look (wobble, blobs, doodles) testable without a browser.
 */

export interface Pt { x: number; y: number }
export interface Rect { x: number; y: number; w: number; h: number }

export type Cmd =
  | ["M", number, number]
  | ["L", number, number]
  | ["Q", number, number, number, number]
  | ["C", number, number, number, number, number, number]
  | ["Z"];

export type PathData = Cmd[];

const TAU = Math.PI * 2;
/** Control-point distance for a quarter circle drawn as one cubic. */
const KAPPA = 0.5522847498;

// ─── Basic shapes ────────────────────────────────────────────────────────────

export function rectPath(r: Rect): PathData {
  return [["M", r.x, r.y], ["L", r.x + r.w, r.y], ["L", r.x + r.w, r.y + r.h], ["L", r.x, r.y + r.h], ["Z"]];
}

export function roundRectPath(r: Rect, radius: number): PathData {
  const rad = Math.max(0, Math.min(radius, r.w / 2, r.h / 2));
  if (rad === 0) return rectPath(r);
  const k = rad * KAPPA;
  const x0 = r.x, y0 = r.y, x1 = r.x + r.w, y1 = r.y + r.h;
  return [
    ["M", x0 + rad, y0],
    ["L", x1 - rad, y0],
    ["C", x1 - rad + k, y0, x1, y0 + rad - k, x1, y0 + rad],
    ["L", x1, y1 - rad],
    ["C", x1, y1 - rad + k, x1 - rad + k, y1, x1 - rad, y1],
    ["L", x0 + rad, y1],
    ["C", x0 + rad - k, y1, x0, y1 - rad + k, x0, y1 - rad],
    ["L", x0, y0 + rad],
    ["C", x0, y0 + rad - k, x0 + rad - k, y0, x0 + rad, y0],
    ["Z"],
  ];
}

export function ellipsePath(cx: number, cy: number, rx: number, ry = rx): PathData {
  const kx = rx * KAPPA, ky = ry * KAPPA;
  return [
    ["M", cx + rx, cy],
    ["C", cx + rx, cy + ky, cx + kx, cy + ry, cx, cy + ry],
    ["C", cx - kx, cy + ry, cx - rx, cy + ky, cx - rx, cy],
    ["C", cx - rx, cy - ky, cx - kx, cy - ry, cx, cy - ry],
    ["C", cx + kx, cy - ry, cx + rx, cy - ky, cx + rx, cy],
    ["Z"],
  ];
}

export function linePath(points: Pt[], close = false): PathData {
  const d: PathData = points.map((p, i) => [i === 0 ? "M" : "L", p.x, p.y] as Cmd);
  if (close) d.push(["Z"]);
  return d;
}

/** A Catmull-Rom spline through `points`, as cubic Béziers. */
export function smoothPath(points: Pt[], closed = false): PathData {
  const n = points.length;
  if (n < 3) return linePath(points, closed);
  const at = (i: number) => (closed ? points[((i % n) + n) % n] : points[Math.max(0, Math.min(n - 1, i))]);
  const d: PathData = [["M", points[0].x, points[0].y]];
  const last = closed ? n : n - 1;
  for (let i = 0; i < last; i++) {
    const p0 = at(i - 1), p1 = at(i), p2 = at(i + 1), p3 = at(i + 2);
    d.push([
      "C",
      p1.x + (p2.x - p0.x) / 6, p1.y + (p2.y - p0.y) / 6,
      p2.x - (p3.x - p1.x) / 6, p2.y - (p3.y - p1.y) / 6,
      p2.x, p2.y,
    ]);
  }
  if (closed) d.push(["Z"]);
  return d;
}

// ─── Transforms & measurement ────────────────────────────────────────────────

function mapPoints(d: PathData, fn: (x: number, y: number) => [number, number]): PathData {
  return d.map((c) => {
    if (c[0] === "Z") return c;
    const out: (string | number)[] = [c[0]];
    for (let i = 1; i < c.length; i += 2) out.push(...fn(c[i] as number, c[i + 1] as number));
    return out as Cmd;
  });
}

export function translatePath(d: PathData, dx: number, dy: number): PathData {
  return mapPoints(d, (x, y) => [x + dx, y + dy]);
}

/** Rotates by `deg` clockwise (canvas convention) around (`cx`, `cy`). */
export function rotatePath(d: PathData, deg: number, cx = 0, cy = 0): PathData {
  const a = (deg * Math.PI) / 180;
  const cos = Math.cos(a), sin = Math.sin(a);
  return mapPoints(d, (x, y) => [cx + (x - cx) * cos - (y - cy) * sin, cy + (x - cx) * sin + (y - cy) * cos]);
}

export function rotatePoint(p: Pt, deg: number, cx = 0, cy = 0): Pt {
  const a = (deg * Math.PI) / 180;
  const cos = Math.cos(a), sin = Math.sin(a);
  return { x: cx + (p.x - cx) * cos - (p.y - cy) * sin, y: cy + (p.x - cx) * sin + (p.y - cy) * cos };
}

/** Bounding box of every point in the path, control points included. */
export function pathBounds(d: PathData): Rect {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const c of d) {
    for (let i = 1; i < c.length; i += 2) {
      const x = c[i] as number, y = c[i + 1] as number;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  return x0 === Infinity ? { x: 0, y: 0, w: 0, h: 0 } : { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** Corners of a `w × h` rectangle centred on (`cx`, `cy`) and rotated by `deg`: TL, TR, BR, BL. */
export function rotatedRectCorners(cx: number, cy: number, w: number, h: number, deg: number): Pt[] {
  return [
    { x: -w / 2, y: -h / 2 }, { x: w / 2, y: -h / 2 }, { x: w / 2, y: h / 2 }, { x: -w / 2, y: h / 2 },
  ].map((p) => rotatePoint({ x: cx + p.x, y: cy + p.y }, deg, cx, cy));
}

export function rectCorners(r: Rect): Pt[] {
  return [{ x: r.x, y: r.y }, { x: r.x + r.w, y: r.y }, { x: r.x + r.w, y: r.y + r.h }, { x: r.x, y: r.y + r.h }];
}

/** Whether two convex polygons overlap (separating-axis test). */
export function convexOverlap(a: Pt[], b: Pt[]): boolean {
  for (const poly of [a, b]) {
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i], q = poly[(i + 1) % poly.length];
      const nx = q.y - p.y, ny = p.x - q.x;
      let aMin = Infinity, aMax = -Infinity, bMin = Infinity, bMax = -Infinity;
      for (const v of a) { const s = v.x * nx + v.y * ny; aMin = Math.min(aMin, s); aMax = Math.max(aMax, s); }
      for (const v of b) { const s = v.x * nx + v.y * ny; bMin = Math.min(bMin, s); bMax = Math.max(bMax, s); }
      if (aMax <= bMin || bMax <= aMin) return false;
    }
  }
  return true;
}

export function pointInConvex(p: Pt, poly: Pt[]): boolean {
  let sign = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const cross = (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
    if (cross !== 0) {
      if (sign !== 0 && Math.sign(cross) !== sign) return false;
      sign = Math.sign(cross);
    }
  }
  return true;
}

export function inflate(r: Rect, by: number): Rect {
  return { x: r.x - by, y: r.y - by, w: r.w + by * 2, h: r.h + by * 2 };
}

// ─── Hand-drawn ──────────────────────────────────────────────────────────────

/** Points every `step` px around a rounded rectangle, clockwise, starting `startAt` (0–1) along the top edge. */
export function roundRectPoints(r: Rect, radius: number, step: number, startAt = 0.3): Pt[] {
  const rad = Math.max(0, Math.min(radius, r.w / 2, r.h / 2));
  const pts: Pt[] = [];
  const line = (ax: number, ay: number, bx: number, by: number) => {
    const n = Math.max(1, Math.round(Math.hypot(bx - ax, by - ay) / step));
    for (let i = 0; i < n; i++) pts.push({ x: ax + ((bx - ax) * i) / n, y: ay + ((by - ay) * i) / n });
  };
  const arc = (cx: number, cy: number, from: number) => {
    const n = Math.max(2, Math.round((rad * Math.PI) / 2 / step));
    for (let i = 0; i < n; i++) {
      const a = from + ((Math.PI / 2) * i) / n;
      pts.push({ x: cx + Math.cos(a) * rad, y: cy + Math.sin(a) * rad });
    }
  };
  const x0 = r.x, y0 = r.y, x1 = r.x + r.w, y1 = r.y + r.h;
  line(x0 + rad, y0, x1 - rad, y0);
  arc(x1 - rad, y0 + rad, -Math.PI / 2);
  line(x1, y0 + rad, x1, y1 - rad);
  arc(x1 - rad, y1 - rad, 0);
  line(x1 - rad, y1, x0 + rad, y1);
  arc(x0 + rad, y1 - rad, Math.PI / 2);
  line(x0, y1 - rad, x0, y0 + rad);
  arc(x0 + rad, y0 + rad, Math.PI);
  // Rotate the list so the stroke starts part-way along the top edge.
  const topCount = Math.max(1, Math.round((r.w - rad * 2) / step));
  const shift = Math.floor(topCount * startAt);
  return [...pts.slice(shift), ...pts.slice(0, shift)];
}

/**
 * Pushes each point sideways by smooth noise, the way a hand drifts off a
 * ruler. `amp` is the largest drift in px, `wavelength` how far the pen
 * travels between drifts.
 */
export function wobble(points: Pt[], amp: number, wavelength: number, seed: number): Pt[] {
  if (points.length < 2 || amp === 0) return points;
  const nx = noise1(seed);
  const ny = noise1(seed + 7919);
  let travelled = 0;
  return points.map((p, i) => {
    if (i > 0) travelled += Math.hypot(p.x - points[i - 1].x, p.y - points[i - 1].y);
    const t = travelled / wavelength;
    return { x: p.x + nx(t) * amp, y: p.y + ny(t) * amp };
  });
}

/**
 * A rounded rectangle drawn in one marker stroke: slightly wobbly, and the pen
 * overshoots where it meets its own start instead of closing perfectly.
 */
export function sketchRoundRect(r: Rect, radius: number, seed: number, roughness = 1): PathData {
  const size = Math.min(r.w, r.h);
  const step = Math.max(2, size / 28);
  const ring = roundRectPoints(r, radius, step);
  const overshoot = Math.max(2, Math.round(ring.length * 0.035));
  const loop = [...ring, ...ring.slice(0, overshoot)];
  return smoothPath(wobble(loop, size * 0.0085 * roughness, size * 0.42, seed));
}

/** The same outline, closed, for filling underneath the stroke. */
export function sketchRoundRectFill(r: Rect, radius: number, seed: number, roughness = 1): PathData {
  const size = Math.min(r.w, r.h);
  const ring = roundRectPoints(r, radius, Math.max(2, size / 28));
  return smoothPath(wobble(ring, size * 0.0085 * roughness, size * 0.42, seed), true);
}

/** A hand-drawn stroke from `a` to `b`, bowed sideways by `bow` (fraction of its length). */
export function sketchLine(a: Pt, b: Pt, seed: number, bow = 0.02, roughness = 1): PathData {
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  if (len === 0) return [["M", a.x, a.y]];
  const n = Math.max(4, Math.round(len / 40));
  const nx = -(b.y - a.y) / len, ny = (b.x - a.x) / len;
  const pts: Pt[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const arch = Math.sin(t * Math.PI) * bow * len;
    pts.push({ x: a.x + (b.x - a.x) * t + nx * arch, y: a.y + (b.y - a.y) * t + ny * arch });
  }
  return smoothPath(wobble(pts, len * 0.006 * roughness, len * 0.45, seed));
}

/** A hand-drawn loop around an ellipse, overlapping itself at the end. */
export function sketchEllipse(cx: number, cy: number, rx: number, ry: number, seed: number): PathData {
  const pts: Pt[] = [];
  const n = 36;
  const start = -Math.PI * 0.75;
  for (let i = 0; i <= n + 4; i++) {
    const a = start + (TAU * i) / n;
    // Spiral outwards a touch so the overlap doesn't sit exactly on the start.
    const grow = 1 + (i / n) * 0.05;
    pts.push({ x: cx + Math.cos(a) * rx * grow, y: cy + Math.sin(a) * ry * grow });
  }
  return smoothPath(wobble(pts, Math.min(rx, ry) * 0.05, Math.max(rx, ry) * 1.1, seed));
}

/** An organic closed shape: a circle whose radius drifts by up to `irregularity` (0–1). */
export function blobPath(cx: number, cy: number, radius: number, rand: Rand, irregularity = 0.16, lobes = 9): PathData {
  const pts: Pt[] = [];
  const turn = rand() * TAU;
  for (let i = 0; i < lobes; i++) {
    const a = turn + (TAU * i) / lobes;
    const r = radius * (1 + between(rand, -irregularity, irregularity));
    pts.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r });
  }
  return smoothPath(pts, true);
}

// ─── Doodles & badges ────────────────────────────────────────────────────────

/** A four-point sparkle with pinched sides. */
export function sparklePath(cx: number, cy: number, r: number, pinch = 0.16): PathData {
  const d: PathData = [["M", cx, cy - r]];
  const tips: Pt[] = [{ x: cx + r, y: cy }, { x: cx, y: cy + r }, { x: cx - r, y: cy }, { x: cx, y: cy - r }];
  const inner = r * pinch;
  const mids: Pt[] = [
    { x: cx + inner, y: cy - inner }, { x: cx + inner, y: cy + inner },
    { x: cx - inner, y: cy + inner }, { x: cx - inner, y: cy - inner },
  ];
  tips.forEach((t, i) => d.push(["Q", mids[i].x, mids[i].y, t.x, t.y]));
  d.push(["Z"]);
  return d;
}

export function starPath(cx: number, cy: number, outer: number, inner = outer * 0.46, points = 5, rotation = -90): PathData {
  const pts: Pt[] = [];
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outer : inner;
    const a = ((rotation + (180 * i) / points) * Math.PI) / 180;
    pts.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r });
  }
  return linePath(pts, true);
}

/** A scalloped seal, the "sticker" outline. */
export function burstPath(cx: number, cy: number, radius: number, scallops = 14, depth = 0.1): PathData {
  const pts: Pt[] = [];
  for (let i = 0; i < scallops * 2; i++) {
    const r = radius * (i % 2 === 0 ? 1 : 1 - depth);
    const a = (TAU * i) / (scallops * 2);
    pts.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r });
  }
  return smoothPath(pts, true);
}

/** One leaf, pointing along +x from the origin, `len` long. */
function leaf(len: number, fat: number): PathData {
  return [
    ["M", 0, 0],
    ["Q", len * 0.45, -len * fat, len, 0],
    ["Q", len * 0.45, len * fat, 0, 0],
    ["Z"],
  ];
}

/**
 * One branch of a laurel wreath, as separate leaf shapes. The branch curves
 * around (`cx`, `cy`) from the bottom up the `side`, `radius` away.
 */
export function laurelBranch(cx: number, cy: number, radius: number, side: "left" | "right", leaves = 7): PathData[] {
  const out: PathData[] = [];
  const dir = side === "left" ? 1 : -1;
  for (let i = 0; i < leaves; i++) {
    const t = i / (leaves - 1);
    // From just past the bottom (100°) up to near the top (250°), measured clockwise from +x.
    const deg = 90 + dir * (22 + t * 128);
    const a = (deg * Math.PI) / 180;
    const x = cx + Math.cos(a) * radius;
    const y = cy + Math.sin(a) * radius;
    const size = radius * (0.34 - Math.abs(t - 0.45) * 0.12);
    // Leaves lean outwards and forwards along the branch.
    const lean = deg + dir * 62;
    out.push(translatePath(rotatePath(leaf(size, 0.3), lean), x, y));
    if (i > 0 && i < leaves - 1) {
      out.push(translatePath(rotatePath(leaf(size * 0.8, 0.3), deg + dir * 128), x, y));
    }
  }
  return out;
}

/** A gentle wave from (`x0`, `y`) to (`x1`, `y`). */
export function squigglePath(x0: number, x1: number, y: number, amp: number, waves = 3): PathData {
  const pts: Pt[] = [];
  const n = waves * 8;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    pts.push({ x: x0 + (x1 - x0) * t, y: y + Math.sin(t * waves * TAU) * amp });
  }
  return smoothPath(pts);
}

/** Alternating wedges from a centre point: a sunburst. Every second wedge is returned. */
export function rayPaths(cx: number, cy: number, radius: number, count: number, turn = 0): PathData[] {
  const out: PathData[] = [];
  const step = TAU / (count * 2);
  for (let i = 0; i < count; i++) {
    const a = turn + i * step * 2;
    out.push([
      ["M", cx, cy],
      ["L", cx + Math.cos(a) * radius, cy + Math.sin(a) * radius],
      ["L", cx + Math.cos(a + step) * radius, cy + Math.sin(a + step) * radius],
      ["Z"],
    ]);
  }
  return out;
}
