import type { DoodleShape, Layer, Palette } from "../themes";
import {
  blobPath,
  ellipsePath,
  inflate,
  linePath,
  pointInConvex,
  rayPaths,
  rectPath,
  sketchLine,
  smoothPath,
  sparklePath,
  squigglePath,
  starPath,
  wobble,
  type PathData,
  type Pt,
  type Rect,
} from "./paths";
import { between, hashSeed, pick, rng } from "./random";
import type { DevicePlacement, Op } from "./scene";
import type { Measure } from "./text";

/**
 * Background decoration: a theme's layers turned into drawing operations for
 * one screenshot. Pure and seeded.
 *
 * Layers marked "through the set" are positioned in a shared strip coordinate
 * system (every screenshot side by side with a small gap), so a blob or line
 * that leaves one screenshot's edge continues on the next.
 */

export interface DecorContext {
  W: number;
  H: number;
  u: number;
  palette: Palette;
  index: number;
  count: number;
  seed: number;
  /** 0–1. Scales how much ornament is drawn; washes of colour and grain always are. */
  density: number;
  textBounds: Rect | null;
  device: DevicePlacement | null;
  /** Caption above the device. */
  top: boolean;
  measure: Measure;
}

/** The gap between neighbouring screenshots in a store listing, as a share of their width. */
const SEAM = 0.05;

function circleHitsRect(cx: number, cy: number, r: number, rect: Rect): boolean {
  const nx = Math.max(rect.x, Math.min(cx, rect.x + rect.w));
  const ny = Math.max(rect.y, Math.min(cy, rect.y + rect.h));
  return Math.hypot(cx - nx, cy - ny) < r;
}

export function buildDecor(layers: Layer[], c: DecorContext): Op[] {
  const ops: Op[] = [];
  layers.forEach((layer, li) => ops.push(...layerOps(layer, c, hashSeed(c.seed, layer.kind, li))));
  return ops;
}

function layerOps(layer: Layer, c: DecorContext, seed: number): Op[] {
  const { W, H, palette: p } = c;
  const stripX = c.index * W * (1 + SEAM);

  switch (layer.kind) {
    case "gradient": {
      if (p.bg2.toLowerCase() === p.bg.toLowerCase()) return [];
      // CSS-style angle: 0° points up, the gradient runs towards that direction.
      const a = ((layer.angle - 90) * Math.PI) / 180;
      const half = (Math.abs(W * Math.cos(a)) + Math.abs(H * Math.sin(a))) / 2;
      const dx = Math.cos(a) * half, dy = Math.sin(a) * half;
      return [{
        kind: "path", d: rectPath({ x: 0, y: 0, w: W, h: H }),
        fill: { type: "linear", x0: W / 2 - dx, y0: H / 2 - dy, x1: W / 2 + dx, y1: H / 2 + dy, stops: [[0, p.bg], [1, p.bg2]] },
      }];
    }

    case "mesh": {
      const rand = rng(hashSeed(seed, c.index));
      const size = Math.max(W, H);
      const n = layer.colors.length;
      // One pool per colour, spread down the canvas and pushed towards alternate sides.
      return layer.colors.map((role, i) => {
        const side = (i + c.index) % 2 === 0 ? -1 : 1;
        return {
          kind: "glow" as const,
          cx: W * (0.5 + side * between(rand, 0.18, 0.5)),
          cy: H * ((i + 0.5) / n + between(rand, -0.12, 0.12)),
          rx: size * between(rand, 0.55, 0.8),
          ry: size * between(rand, 0.45, 0.65),
          color: p[role],
          alpha: layer.strength,
        };
      });
    }

    case "glow": {
      const short = Math.min(W, H);
      const scale = layer.size ?? 1;
      let cx = W / 2;
      let cy: number;
      let rx = W * 0.8 * scale;
      if (layer.at === "device" && c.device) {
        cx = c.device.cx;
        // A device that runs off the canvas still lights the part that's visible.
        cy = Math.min(Math.max(c.device.cy, H * 0.3), H * 0.75);
        rx = short * 0.85 * scale;
      } else if (layer.at === "text" && c.textBounds) {
        cx = c.textBounds.x + c.textBounds.w / 2;
        // Light from beyond the caption, the way a spotlight would fall.
        cy = W > H * 1.15 ? c.textBounds.y + c.textBounds.h / 2 : c.top ? c.textBounds.y : c.textBounds.y + c.textBounds.h;
      } else if (layer.at === "bottom" || (layer.at === "text" && !c.top)) {
        cy = H;
      } else {
        cy = layer.at === "device" ? H * 0.6 : 0;
      }
      return [{ kind: "glow", cx, cy, rx, ry: rx * 0.75, color: p[layer.color], alpha: layer.strength }];
    }

    case "rings": {
      if (c.density <= 0) return [];
      const rand = rng(hashSeed(seed, c.index));
      let center: Pt = { x: W * 0.85, y: H * 0.14 };
      if (layer.at === "device" && c.device) {
        // Around one of the device's upper corners, so the rings read as coming from it.
        const upper = [...c.device.corners].sort((a, b) => a.y - b.y).slice(0, 2);
        const corner = pick(rand, upper);
        center = { x: Math.max(W * 0.1, Math.min(W * 0.9, corner.x)), y: Math.max(H * 0.08, Math.min(H * 0.7, corner.y)) };
      }
      const step = W * 0.078;
      const count = Math.round(layer.count * c.density);
      const out: Op[] = [];
      for (let i = 1; i <= count; i++) {
        out.push({
          kind: "path", d: ellipsePath(center.x, center.y, step * (i + 0.6)),
          stroke: { color: p[layer.color], width: Math.max(1, W * (layer.width ?? 0.0022)) },
          alpha: layer.alpha * (1 - (i / (count + 1)) * 0.55),
        });
      }
      return out;
    }

    case "dots": {
      if (c.density <= 0) return [];
      const gap = W * layer.gap;
      const r = Math.max(0.6, W * layer.size);
      const d: PathData = [];
      for (let y = gap / 2; y < H; y += gap) {
        for (let x = gap / 2; x < W; x += gap) d.push(...ellipsePath(x, y, r));
      }
      return [{ kind: "path", d, fill: p[layer.color], alpha: layer.alpha }];
    }

    case "grid": {
      if (c.density <= 0) return [];
      const gap = W * layer.gap;
      const d: PathData = [];
      // Centred, so the grid is symmetrical about the device.
      for (let x = (W % gap) / 2; x <= W; x += gap) d.push(["M", x, 0], ["L", x, H]);
      for (let y = (H % gap) / 2; y <= H; y += gap) d.push(["M", 0, y], ["L", W, y]);
      return [{ kind: "path", d, stroke: { color: p[layer.color], width: Math.max(1, W * 0.0013) }, alpha: layer.alpha }];
    }

    case "rays": {
      if (c.density <= 0) return [];
      const cx = c.device?.cx ?? W / 2;
      const cy = c.device ? Math.min(Math.max(c.device.cy, H * 0.35), H * 0.7) : H * 0.55;
      const turn = rng(hashSeed(seed, c.index))() * Math.PI;
      return rayPaths(cx, cy, Math.hypot(W, H), layer.count, turn).map((d) => ({
        kind: "path" as const, d, fill: p[layer.color], alpha: layer.alpha,
      }));
    }

    case "blobs": {
      if (c.density <= 0) return [];
      const out: Op[] = [];
      const keepOut = c.textBounds ? inflate(c.textBounds, W * 0.02) : null;
      const add = (cx: number, cy: number, r: number, shapeSeed: number) => {
        if (keepOut && circleHitsRect(cx, cy, r * 1.05, keepOut)) return;
        if (layer.texture === "soft") {
          out.push({ kind: "glow", cx, cy, rx: r, ry: r, color: p[layer.color], alpha: layer.alpha ?? 1 });
          return;
        }
        out.push({
          kind: "path", d: blobPath(cx, cy, r, rng(shapeSeed), 0.13), fill: p[layer.color], alpha: layer.alpha,
          crayon: layer.texture === "crayon" ? { speck: p.bg, grain: Math.max(1, W * 0.0021), seed: shapeSeed } : undefined,
        });
      };
      if (layer.place === "device") {
        const rand = rng(hashSeed(seed, c.index));
        const cx = (c.device?.cx ?? W / 2) + between(rand, -0.2, 0.2) * W;
        const cy = c.device ? Math.min(Math.max(c.device.cy, H * 0.3), H * 0.75) + between(rand, -0.08, 0.08) * H : H * 0.6;
        add(cx, cy, W * layer.size, hashSeed(seed, c.index, "shape"));
      } else {
        // One blob per seam between screenshots; each screenshot shows the halves on its two edges.
        for (const seam of [c.index, c.index + 1]) {
          const rand = rng(hashSeed(seed, "seam", seam));
          const present = rand() < 0.5 + c.density * 0.35 || seam === 1;
          const r = W * layer.size * between(rand, 0.78, 1.12);
          const cy = H * between(rand, 0.3, 0.9);
          const cx = seam * W * (1 + SEAM) - (W * SEAM) / 2 + between(rand, -0.1, 0.1) * W - stripX;
          if (present) add(cx, cy, r, hashSeed(seed, "shape", seam));
        }
      }
      return out;
    }

    case "ribbon": {
      if (c.density <= 0) return [];
      // Kept clear of the caption: it runs along whichever side the device is on.
      const y0 = (c.top ? layer.y >= 0.5 : layer.y < 0.5) ? layer.y : 1 - layer.y;
      const period = W * (1 + SEAM) * 1.6;
      const phase = rng(seed)() * Math.PI * 2;
      const pts: Pt[] = [];
      for (let x = -W * 0.1; x <= W * 1.1; x += W * 0.04) {
        const t = ((x + stripX) / period) * Math.PI * 2;
        const wave = Math.sin(t + phase) + 0.4 * Math.sin(t * 2.13 + phase * 1.7);
        pts.push({ x, y: H * (y0 + (layer.amp * wave) / 1.4) });
      }
      const width = W * layer.width;
      if (c.textBounds) {
        // Where it would still strike through the caption, the whole line moves past it, or goes.
        const keep = inflate(c.textBounds, width * 2);
        const over = pts.filter((q) => q.x >= keep.x && q.x <= keep.x + keep.w && q.y >= keep.y && q.y <= keep.y + keep.h);
        if (over.length) {
          const down = keep.y + keep.h - Math.min(...over.map((q) => q.y));
          const up = keep.y - Math.max(...over.map((q) => q.y));
          const fits = (dy: number) => pts.every((q) => q.y + dy > H * 0.04 && q.y + dy < H * 0.96);
          const dy = [down, up].sort((m, n) => Math.abs(m) - Math.abs(n)).find(fits);
          if (dy === undefined) return [];
          for (const q of pts) q.y += dy;
        }
      }
      const line = layer.hand ? wobble(pts, W * 0.004, W * 0.5, hashSeed(seed, c.index)) : pts;
      return [{
        kind: "path", d: smoothPath(line),
        stroke: { color: p[layer.color], width, cap: "round", dash: layer.dash ? [width * 0.1, width * 2.6] : undefined },
        alpha: layer.alpha,
      }];
    }

    case "doodles": {
      const count = Math.round(layer.count * c.density);
      if (count <= 0) return [];
      const rand = rng(hashSeed(seed, c.index));
      const keepOut = c.textBounds ? inflate(c.textBounds, W * 0.035) : null;
      const placed: Pt[] = [];
      const out: Op[] = [];
      for (let i = 0; i < count; i++) {
        const shape = layer.shapes[i % layer.shapes.length];
        const color = p[layer.colors[i % layer.colors.length]];
        if (shape === "shine" && c.device) {
          // Emphasis lines belong to the device: they radiate from one of its visible corners.
          const visible = c.device.corners.filter((q) => q.x > W * 0.08 && q.x < W * 0.92 && q.y > H * 0.06 && q.y < H * 0.94);
          const free = visible.filter((q) => !keepOut || !circleHitsRect(q.x, q.y, W * 0.09, keepOut));
          if (free.length) {
            const corner = pick(rand, free);
            const dx = corner.x - c.device.cx, dy = corner.y - c.device.cy;
            const len = Math.hypot(dx, dy) || 1;
            const size = W * layer.size * 1.15;
            const pt = { x: corner.x + (dx / len) * size * 0.2, y: corner.y + (dy / len) * size * 0.2 };
            placed.push(pt);
            out.push({
              kind: "group", cx: pt.x, cy: pt.y, rotation: (Math.atan2(dy, dx) * 180) / Math.PI + 90,
              ops: doodle(shape, size, color, hashSeed(seed, c.index, i)),
            });
          }
          continue;
        }
        for (let attempt = 0; attempt < 50; attempt++) {
          const pt = { x: W * between(rand, 0.06, 0.94), y: H * between(rand, 0.04, 0.96) };
          const inText = keepOut && pt.x > keepOut.x && pt.x < keepOut.x + keepOut.w && pt.y > keepOut.y && pt.y < keepOut.y + keepOut.h;
          if (inText || (c.device && pointInConvex(pt, c.device.corners))) continue;
          if (placed.some((q) => Math.hypot(q.x - pt.x, q.y - pt.y) < W * 0.17)) continue;
          placed.push(pt);
          const size = W * layer.size * between(rand, 0.8, 1.35);
          out.push({
            kind: "group", cx: pt.x, cy: pt.y, rotation: between(rand, -25, 25),
            ops: doodle(shape, size, color, hashSeed(seed, c.index, i)),
          });
          break;
        }
      }
      return out;
    }

    case "grain":
      return layer.amount > 0 ? [{ kind: "grain", amount: layer.amount, seed, grain: Math.max(1, W * 0.0016) }] : [];

    case "index": {
      if (c.density <= 0) return [];
      const pad = Math.min(W, H) * 0.075;
      const size = 30 * c.u;
      const color = p[layer.color];
      const font = { font: layer.font, weight: layer.weight, size, tracking: 0.04 };
      const label = String(c.index + 1).padStart(2, "0");
      const total = `/ ${String(c.count).padStart(2, "0")}`;
      const ruleY = c.top ? H * 0.04 : H * 0.96;
      const textY = c.top ? ruleY - size * 0.6 : ruleY + size * 1.35;
      return [
        { kind: "path", d: linePath([{ x: pad, y: ruleY }, { x: W - pad, y: ruleY }]), stroke: { color, width: Math.max(1, W * 0.0022) } },
        { kind: "text", text: label, x: pad, y: textY, font, color },
        { kind: "text", text: total, x: W - pad - c.measure(total, font), y: textY, font, color, alpha: 0.55 },
      ];
    }

    case "corners": {
      if (c.density <= 0) return [];
      const inset = Math.min(W, H) * 0.035;
      const arm = Math.min(W, H) * 0.035;
      const d: PathData = [];
      for (const [x, sx] of [[inset, 1], [W - inset, -1]] as const) {
        for (const [y, sy] of [[inset, 1], [H - inset, -1]] as const) {
          d.push(["M", x + arm * sx, y], ["L", x, y], ["L", x, y + arm * sy]);
        }
      }
      return [{ kind: "path", d, stroke: { color: p[layer.color], width: Math.max(1.5, W * 0.003) }, alpha: layer.alpha }];
    }

    case "border": {
      const w = W * layer.width;
      return [{ kind: "path", d: rectPath({ x: w / 2, y: w / 2, w: W - w, h: H - w }), stroke: { color: p[layer.color], width: w } }];
    }
  }
}

/** One small ornament, centred on the origin. */
function doodle(shape: DoodleShape, size: number, color: string, seed: number): Op[] {
  const pen = { color, width: Math.max(1.5, size * 0.24), cap: "round" as const };
  switch (shape) {
    case "sparkle":
      return [{ kind: "path", d: sparklePath(0, 0, size * 1.15), fill: color }];
    case "star":
      return [{ kind: "path", d: starPath(0, 0, size), fill: color }];
    case "dot":
      return [{ kind: "path", d: ellipsePath(0, 0, size * 0.42), fill: color }];
    case "ring":
      return [{ kind: "path", d: ellipsePath(0, 0, size * 0.7), stroke: { ...pen, width: size * 0.22 } }];
    case "squiggle":
      return [{ kind: "path", d: squigglePath(-size * 1.4, size * 1.4, 0, size * 0.3, 2), stroke: pen }];
    case "plus":
      return [
        { kind: "path", d: linePath([{ x: -size, y: 0 }, { x: size, y: 0 }]), stroke: pen },
        { kind: "path", d: linePath([{ x: 0, y: -size }, { x: 0, y: size }]), stroke: pen },
      ];
    case "cross":
      // Two quick pen strokes and a dot, like a hand-drawn twinkle.
      return [
        { kind: "path", d: sketchLine({ x: -size, y: -size * 0.15 }, { x: size, y: size * 0.1 }, seed, 0.06), stroke: pen },
        { kind: "path", d: sketchLine({ x: -size * 0.1, y: -size }, { x: size * 0.12, y: size }, seed + 1, -0.06), stroke: pen },
      ];
    case "shine": {
      const out: Op[] = [];
      for (const deg of [-32, 0, 32]) {
        const a = ((deg - 90) * Math.PI) / 180;
        out.push({
          kind: "path",
          d: sketchLine(
            { x: Math.cos(a) * size * 0.7, y: Math.sin(a) * size * 0.7 },
            { x: Math.cos(a) * size * 1.7, y: Math.sin(a) * size * 1.7 },
            seed + deg, 0.03,
          ),
          stroke: pen,
        });
      }
      return out;
    }
  }
}
