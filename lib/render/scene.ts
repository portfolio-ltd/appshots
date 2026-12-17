import type { FrameKind } from "../devices";
import type { FrameStyle, Palette, ShotStyle, Theme } from "../themes";
import { isDark, mix, readableOn, withAlpha } from "./color";
import { buildDecor } from "./decor";
import { frameGeometry, rotatedBounds, unitDevice, type FrameGeometry } from "./geometry";
import {
  burstPath,
  convexOverlap,
  ellipsePath,
  inflate,
  laurelBranch,
  rectCorners,
  rectPath,
  rotatedRectCorners,
  roundRectPath,
  sketchEllipse,
  sketchLine,
  starPath,
  type PathData,
  type Pt,
  type Rect,
} from "./paths";
import { hashSeed } from "./random";
import { baselineOf, layoutRich, type FontSpec, type Measure, type RichBlock } from "./text";

/**
 * Turns one screenshot's design into a flat list of drawing operations with
 * absolute pixel positions. Pure: no canvas, no DOM. `draw.ts` replays the
 * list, and tests can assert on it directly.
 */

/** Type sizes in themes are authored against a canvas this wide. */
export const REFERENCE_WIDTH = 1290;

// ─── Drawing operations ──────────────────────────────────────────────────────

export type Paint =
  | string
  | { type: "linear"; x0: number; y0: number; x1: number; y1: number; stops: [number, string][] };

export interface Stroke {
  color: string;
  width: number;
  cap?: "round" | "butt";
  dash?: number[];
}

export interface Shadow { color: string; blur: number; dx: number; dy: number }

export interface DeviceLook {
  style: FrameStyle;
  body: string;
  edge: string;
  /** Outline thickness in px (outline and sketch styles). */
  strokeWidth: number;
  /** Colour behind the screenshot while it loads, and of empty screens. */
  glass: string;
}

export type Op =
  | { kind: "fill"; paint: Paint }
  | { kind: "glow"; cx: number; cy: number; rx: number; ry: number; color: string; alpha: number }
  | {
      kind: "path";
      d: PathData;
      fill?: Paint;
      stroke?: Stroke;
      alpha?: number;
      shadow?: Shadow;
      /** Speckle the fill like dry crayon, letting `speck` show through. */
      crayon?: { speck: string; grain: number; seed: number };
    }
  | { kind: "grain"; amount: number; seed: number; grain: number }
  | {
      kind: "device";
      /** Asset key of the screenshot on its screen. */
      src: string;
      cx: number;
      cy: number;
      rotation: number;
      sideways: boolean;
      geometry: FrameGeometry;
      look: DeviceLook;
      shadow: Shadow | null;
      seed: number;
    }
  | {
      kind: "text";
      text: string;
      x: number;
      /** Alphabetic baseline. */
      y: number;
      font: FontSpec;
      color: string;
      alpha?: number;
    }
  | { kind: "image"; src: string; x: number; y: number; w: number; h: number; radius: number; alpha?: number; shadow?: Shadow }
  | { kind: "group"; cx: number; cy: number; rotation: number; ops: Op[] };

export interface DevicePlacement {
  cx: number;
  cy: number;
  /** Drawn size before rotation. */
  w: number;
  h: number;
  rotation: number;
  corners: Pt[];
}

export interface Scene {
  width: number;
  height: number;
  ops: Op[];
  /** Tight bounds of the caption, or null when there is none. */
  textBounds: Rect | null;
  /** The front device, or null for type-only and full-bleed layouts. */
  device: DevicePlacement | null;
}

// ─── Input ───────────────────────────────────────────────────────────────────

export interface Sticker {
  /** Asset key, e.g. `sticker:0`. */
  src: string;
  /** Centre, % of the canvas. */
  x: number;
  y: number;
  /** Width, % of the canvas width. */
  size: number;
  rotate: number;
  /** Natural width / height of the image. */
  aspect: number;
}

/** One screenshot's fully resolved design. */
export interface Design extends ShotStyle {
  theme: Theme;
  palette: Palette;
  headline: string;
  subheading: string;
  kicker: string;
  badge: string;
  rating: { stars: number; label: string } | null;
  laurel: string;
  quote: { text: string; by: string } | null;
  /** Show the app icon and name above the caption. */
  logo: boolean;
  appName: string;
  hasIcon: boolean;
  stickers: Sticker[];
  seed: number;
  /** Stores that want the bare UI (Wear OS, Android Automotive, Apple Watch): screenshot only. */
  bare: boolean;
  /** `duo`: which screenshot the second device shows, as an offset from this one. */
  partner: number;
}

export interface SceneInput {
  width: number;
  height: number;
  frame: FrameKind;
  design: Design;
  /** Position in the set, and the set's size. */
  index: number;
  count: number;
  /** Width / height of the screenshot at `offset` from this one; 0 when unknown. */
  aspect: (offset: number) => number;
  measure: Measure;
}

export const shotKey = (offset: number) => `shot:${offset}`;

// ─── Caption stack ───────────────────────────────────────────────────────────

interface StackItem {
  w: number;
  h: number;
  /** Space below, before the next item. */
  gap: number;
  draw: (x: number, y: number) => Op[];
}

type Align = Design["align"];

function alignX(left: number, boxW: number, w: number, align: Align) {
  return align === "left" ? left : align === "right" ? left + boxW - w : left + (boxW - w) / 2;
}

interface StackContext {
  design: Design;
  u: number;
  width: number;
  align: Align;
  measure: Measure;
  /** Extra size for type-only layouts. */
  boost: number;
}

function headlineItem(c: StackContext, block: RichBlock): StackItem {
  const { design, align } = c;
  const { palette: p, theme } = design;
  const em = theme.type.em;
  const mark = em.mark ?? "none";
  const markColor = p[em.markColor ?? "accent"];
  const seed = hashSeed(design.seed, "mark");
  return {
    w: block.width,
    h: block.height,
    gap: 0,
    draw: (x, y) => {
      const behind: Op[] = [];
      const text: Op[] = [];
      let top = y;
      // A pen underlines or circles a phrase once, under its last line, not every line it wraps onto.
      const lastEmLine = block.lines.reduce((last, line, i) => (line.runs.some((r) => r.em) ? i : last), -1);
      const once = mark === "underline" || mark === "circle";
      block.lines.forEach((line, li) => {
        const lx = alignX(x, block.width, line.width, align);
        const base = baselineOf(line, top);
        line.runs.forEach((run, ri) => {
          const rx = lx + run.x;
          const s = run.font.size;
          let color = run.em && em.color ? p[em.color] : p.ink;
          if (run.em && mark !== "none" && (!once || li === lastEmLine)) {
            const rs = hashSeed(seed, li, ri);
            if (mark === "underline") {
              behind.push({
                kind: "path",
                d: sketchLine({ x: rx - s * 0.04, y: base + s * 0.17 }, { x: rx + run.width + s * 0.06, y: base + s * 0.13 }, rs, -0.012),
                stroke: { color: markColor, width: s * 0.085, cap: "round" },
              });
            } else if (mark === "highlight") {
              const r = { x: rx - s * 0.08, y: base - s * 0.44, w: run.width + s * 0.16, h: s * 0.6 };
              behind.push({ kind: "path", d: roundRectPath(r, s * 0.08), fill: markColor });
              // On a dark canvas the highlight is light, so the words on it flip to dark.
              if (isDark(p.bg) && !isDark(markColor)) color = readableOn(markColor);
            } else if (mark === "box" || mark === "pill") {
              const r = { x: rx - s * 0.12, y: base - s * 0.86, w: run.width + s * 0.24, h: s * 1.1 };
              behind.push({ kind: "path", d: roundRectPath(r, mark === "pill" ? r.h / 2 : 0), fill: markColor });
              color = readableOn(markColor, "#111111");
            } else if (mark === "circle") {
              behind.push({
                kind: "path",
                d: sketchEllipse(rx + run.width / 2, base - s * 0.3, run.width / 2 + s * 0.2, s * 0.62, rs),
                stroke: { color: markColor, width: s * 0.055, cap: "round" },
              });
            }
          }
          text.push({ kind: "text", text: run.text, x: rx, y: base, font: run.font, color });
        });
        top += line.height;
      });
      return [...behind, ...text];
    },
  };
}

function plainItem(c: StackContext, block: RichBlock, color: string, alpha = 1): StackItem {
  return {
    w: block.width,
    h: block.height,
    gap: 0,
    draw: (x, y) => {
      const ops: Op[] = [];
      let top = y;
      for (const line of block.lines) {
        const lx = alignX(x, block.width, line.width, c.align);
        const base = baselineOf(line, top);
        for (const run of line.runs) {
          ops.push({ kind: "text", text: run.text, x: lx + run.x, y: base, font: run.font, color, alpha });
        }
        top += line.height;
      }
      return ops;
    },
  };
}

function kickerItem(c: StackContext): StackItem | null {
  const { design, u, measure } = c;
  const spec = design.theme.type.kicker;
  const p = design.palette;
  const raw = design.kicker.trim();
  if (!raw) return null;
  const size = spec.size * u * c.boost;
  const color = p[spec.color ?? "accent"];
  const upper = spec.look === "caps" || spec.look === "tag";
  const text = spec.look === "code" ? `// ${raw}` : upper ? raw.toUpperCase() : raw;
  const font: FontSpec = { font: spec.font, weight: spec.weight, size, tracking: upper ? 0.14 : 0 };
  const tw = measure(text, font);

  if (spec.look === "pill" || spec.look === "tag") {
    const padX = size * (spec.look === "pill" ? 0.75 : 0.5);
    const h = size * 1.9;
    const w = tw + padX * 2;
    const fill = spec.look === "tag" ? p.accent : color;
    return {
      w, h, gap: size * 0.9,
      draw: (x, y) => [
        {
          kind: "path",
          d: roundRectPath({ x, y, w, h }, spec.look === "pill" ? h / 2 : 0),
          fill,
          stroke: spec.look === "tag" ? { color: p.ink, width: Math.max(2, size * 0.1) } : undefined,
        },
        { kind: "text", text, x: x + padX, y: y + h / 2 + size * 0.35, font, color: readableOn(fill, "#111111") },
      ],
    };
  }
  if (spec.look === "hand") {
    const h = size * 1.05;
    return {
      w: tw, h, gap: size * 0.2,
      // Written at a slight slant, like a note in the margin.
      draw: (x, y) => [{
        kind: "group", cx: x + tw / 2, cy: y + h / 2, rotation: -3,
        ops: [{ kind: "text", text, x: -tw / 2, y: size * 0.3, font, color }],
      }],
    };
  }
  const h = size * 1.3;
  return {
    w: tw, h, gap: size * 0.75,
    draw: (x, y) => [{ kind: "text", text, x, y: y + h / 2 + size * 0.35, font, color }],
  };
}

function logoItem(c: StackContext): StackItem | null {
  const { design, u, measure } = c;
  if (!design.logo || (!design.hasIcon && !design.appName)) return null;
  const h = 92 * u * c.boost;
  const head = design.theme.type.headline;
  const font: FontSpec = { font: head.font, weight: head.weight, size: h * 0.5, tracking: head.tracking };
  const name = design.appName;
  const tw = name ? measure(name, font) : 0;
  const iconW = design.hasIcon ? h : 0;
  const gap = iconW && tw ? h * 0.28 : 0;
  return {
    w: iconW + gap + tw, h, gap: 44 * u,
    draw: (x, y) => {
      const ops: Op[] = [];
      if (iconW) {
        ops.push({
          kind: "image", src: "icon", x, y, w: h, h, radius: h * 0.225,
          shadow: { color: "rgba(0, 0, 0, 0.18)", blur: h * 0.2, dx: 0, dy: h * 0.06 },
        });
      }
      if (tw) ops.push({ kind: "text", text: name, x: x + iconW + gap, y: y + h / 2 + font.size * 0.35, font, color: design.palette.ink });
      return ops;
    },
  };
}

function ratingItem(c: StackContext): StackItem | null {
  const { design, u, measure } = c;
  if (!design.rating) return null;
  const p = design.palette;
  const s = 50 * u * c.boost;
  const gap = s * 0.16;
  const starsW = s * 5 + gap * 4;
  const filled = Math.max(0, Math.min(5, Math.round(design.rating.stars)));
  const sub = design.theme.type.sub;
  const font: FontSpec = { font: sub.font, weight: Math.max(sub.weight, 600), size: s * 0.74 };
  const label = design.rating.label || design.rating.stars.toFixed(1);
  const tw = label ? measure(label, font) : 0;
  const starColor = p.pop === p.bg ? p.ink : p.pop;
  return {
    w: starsW + (tw ? s * 0.4 + tw : 0), h: s, gap: 30 * u,
    draw: (x, y) => {
      const ops: Op[] = [];
      for (let i = 0; i < 5; i++) {
        ops.push({
          kind: "path",
          d: starPath(x + s / 2 + i * (s + gap), y + s * 0.54, s * 0.52),
          fill: starColor,
          alpha: i < filled ? 1 : 0.25,
        });
      }
      if (tw) ops.push({ kind: "text", text: label, x: x + starsW + s * 0.4, y: y + s / 2 + font.size * 0.35, font, color: p.ink });
      return ops;
    },
  };
}

function laurelItem(c: StackContext): StackItem | null {
  const { design, u, measure } = c;
  if (!design.laurel.trim()) return null;
  const p = design.palette;
  const head = design.theme.type.headline;
  const size = 38 * u * c.boost;
  const block = layoutRich(
    design.laurel,
    { base: { font: head.font, weight: Math.max(head.weight, 600), size }, leading: 1.14 },
    size * 9, 3, measure,
  );
  if (!block) return null;
  const r = Math.max(block.height * 0.72, size * 1.5);
  const h = r * 2.1;
  const w = block.width + r * 1.5;
  return {
    w, h, gap: 30 * u,
    draw: (x, y) => {
      const cy = y + h / 2;
      const ops: Op[] = [];
      for (const [side, cx] of [["left", x + r * 0.95], ["right", x + w - r * 0.95]] as const) {
        for (const d of laurelBranch(cx, cy, r * 0.9, side)) ops.push({ kind: "path", d, fill: p.ink });
      }
      let top = cy - block.height / 2;
      for (const line of block.lines) {
        const lx = x + (w - line.width) / 2;
        for (const run of line.runs) {
          ops.push({ kind: "text", text: run.text, x: lx + run.x, y: baselineOf(line, top), font: run.font, color: p.ink });
        }
        top += line.height;
      }
      return ops;
    },
  };
}

interface Stack {
  items: StackItem[];
  w: number;
  h: number;
  /** Draws the stack with its box's top-left at (`x`, `y`); returns the ops and the tight bounds. */
  place: (x: number, y: number) => { ops: Op[]; bounds: Rect };
}

function buildStack(c: StackContext, maxLines: number): Stack {
  const { design, u, width, measure, boost } = c;
  const t = design.theme.type;
  const p = design.palette;
  const items: StackItem[] = [];

  const logo = logoItem(c);
  if (logo) items.push(logo);
  const kicker = kickerItem(c);
  if (kicker) items.push(kicker);

  const headline = layoutRich(
    design.headline,
    {
      base: {
        font: t.headline.font, weight: t.headline.weight,
        size: t.headline.size * u * boost * (design.headlineSize / 100),
        tracking: t.headline.tracking,
      },
      em: { font: t.em.font, weight: t.em.weight, italic: t.em.italic, scale: t.em.scale },
      leading: t.headline.leading,
      upper: t.headline.upper,
    },
    width, maxLines, measure,
  );
  const sub = layoutRich(
    design.subheading,
    {
      base: { font: t.sub.font, weight: t.sub.weight, size: t.sub.size * u * boost * (design.subSize / 100), tracking: t.sub.tracking },
      leading: t.sub.leading ?? 1.3,
    },
    Math.min(width, t.sub.size * u * boost * 28), 3, measure,
  );
  if (headline) {
    const item = headlineItem(c, headline);
    item.gap = sub ? Math.max(headline.size * 0.3, 16 * u) : 40 * u;
    items.push(item);
  }
  if (sub) {
    const item = plainItem(c, sub, p[t.sub.color ?? "sub"]);
    item.gap = 40 * u;
    items.push(item);
  }
  const rating = ratingItem(c);
  if (rating) items.push(rating);
  const laurel = laurelItem(c);
  if (laurel) items.push(laurel);

  if (items.length) items[items.length - 1].gap = 0;
  const w = Math.max(0, ...items.map((i) => i.w));
  const h = items.reduce((sum, i) => sum + i.h + i.gap, 0);

  return {
    items, w, h,
    place: (x, y) => {
      const ops: Op[] = [];
      let top = y;
      for (const item of items) {
        ops.push(...item.draw(alignX(x, width, item.w, c.align), top));
        top += item.h + item.gap;
      }
      return { ops, bounds: { x: alignX(x, width, w, c.align), y, w, h } };
    },
  };
}

// ─── Devices ─────────────────────────────────────────────────────────────────

interface Placed extends DevicePlacement {
  geometry: FrameGeometry;
  sideways: boolean;
  src: string;
}

function deviceLook(design: Design, screenW: number): DeviceLook {
  const p = design.palette;
  const d = design.theme.device ?? {};
  const glass = isDark(p.bg) ? "#1c1c1f" : "#e9e9ee";
  switch (design.frame) {
    case "clay":
      return { style: "clay", body: p.frame, edge: mix(p.frame, "#000000", 0.25), strokeWidth: 0, glass };
    case "outline":
      return { style: "outline", body: p[d.body ?? "card"], edge: p.frame, strokeWidth: Math.max(1.5, screenW * (d.strokeWidth ?? 0.012)), glass };
    case "sketch":
      return { style: "sketch", body: p[d.body ?? "card"], edge: p.frame, strokeWidth: Math.max(2, screenW * (d.strokeWidth ?? 0.027)), glass };
    case "card":
      return { style: "card", body: "#000000", edge: withAlpha(p.ink, 0.14), strokeWidth: Math.max(1, screenW * 0.003), glass };
    default:
      return { style: "real", body: "#0b0b0c", edge: "#3c3c40", strokeWidth: 0, glass };
  }
}

function deviceShadow(design: Design, size: number): Shadow | null {
  const p = design.palette;
  switch (design.shadow) {
    case "none": return null;
    case "hard": return { color: p.frame === p.bg ? p.ink : p.frame, blur: 0, dx: size * 0.028, dy: size * 0.028 };
    case "glow": return { color: withAlpha(p.accent, 0.6), blur: size * 0.12, dx: 0, dy: 0 };
    default: return { color: `rgba(0, 0, 0, ${isDark(p.bg) ? 0.5 : 0.26})`, blur: size * 0.075, dx: 0, dy: size * 0.032 };
  }
}

/** Places a device: `k` px per unit of screen width, centre at (`cx`, `cy`). */
function placeDevice(frame: FrameKind, aspect: number, k: number, cx: number, cy: number, rotation: number, src: string): Placed {
  const unit = unitDevice(frame, aspect);
  const geometry = frameGeometry(frame, unit.screenW * k, unit.screenH * k);
  const w = unit.boxW * k;
  const h = unit.boxH * k;
  return { cx, cy, w, h, rotation, corners: rotatedRectCorners(cx, cy, w, h, rotation), geometry, sideways: unit.sideways, src };
}

// ─── Scene ───────────────────────────────────────────────────────────────────

export function buildScene(input: SceneInput): Scene {
  const { width: W, height: H, design, measure } = input;
  const p = design.palette;
  const ops: Op[] = [];

  if (design.bare) {
    return {
      width: W, height: H,
      ops: [{ kind: "fill", paint: "#000000" }, { kind: "image", src: shotKey(0), x: 0, y: 0, w: W, h: H, radius: 0 }],
      textBounds: null, device: null,
    };
  }

  const u = Math.min(W, H) / REFERENCE_WIDTH;
  const pad = Math.min(W, H) * 0.075;
  const wide = W > H * 1.15;
  const frame: FrameKind = design.frame === "card" ? "none" : input.frame;
  const layout = design.layout;
  const top = design.text === "top";

  // ── Caption ────────────────────────────────────────────────────────────────
  const statement = layout === "statement";
  const hero = layout === "hero" && !wide;
  const textW = wide ? W * 0.36 : hero ? W * 0.78 : W - pad * 2;
  const align: Align = wide && design.align === "center" && layout !== "statement" ? "left" : design.align;
  const stack = buildStack(
    { design, u, width: statement && wide ? W * 0.7 : textW, align: statement ? design.align : align, measure, boost: statement ? 1.18 : 1 },
    statement ? 5 : 3,
  );
  const hasText = stack.h > 0;

  let textX = pad;
  let textY = 0;
  const devices: Placed[] = [];
  const aspect = input.aspect(0);
  const unit = unitDevice(frame, aspect);
  const scale = design.scale / 100;
  const shift = { x: (design.shiftX / 100) * W, y: (design.shiftY / 100) * H };

  if (statement) {
    const boxW = wide ? W * 0.7 : textW;
    textX = (W - boxW) / 2;
    textY = (H - stack.h) / 2;
  } else if (layout === "full") {
    const marginY = Math.max(pad * 1.2, H * 0.05);
    textY = top ? marginY : H - marginY - stack.h;
  } else if (wide) {
    // ── Wide canvases: caption in a column, device beside it ─────────────────
    const colX = top ? pad * 1.3 : W - pad * 1.3 - textW;
    textX = colX;
    textY = (H - stack.h) / 2;
    const region: Rect = hasText
      ? { x: top ? colX + textW + pad : pad, y: pad, w: W - textW - pad * 3.3, h: H - pad * 2 }
      : { x: pad, y: pad, w: W - pad * 2, h: H - pad * 2 };
    const rot = rotatedBounds(unit.boxW, unit.boxH, design.tilt);
    const tall = rot.h > rot.w * 1.25;
    // A phone on a banner stays a phone: sized past the canvas height and run off the bottom.
    const k = (tall && layout !== "float"
      ? Math.min(region.w / rot.w, (region.h * 1.7) / rot.h)
      : Math.min(region.w / rot.w, region.h / rot.h)) * scale;
    const drawnH = rot.h * k;
    const cy = drawnH > region.h ? region.y + drawnH / 2 : region.y + region.h / 2;
    devices.push(placeDevice(frame, aspect, k, region.x + region.w / 2 + shift.x, cy + shift.y, design.tilt, shotKey(0)));
  } else if (hero) {
    // ── Hero: an oversized tilted device, caption tucked into the free corner ─
    const marginY = Math.max(pad * 1.25, H * 0.055);
    textY = top ? marginY : H - marginY - stack.h;
    textX = align === "right" ? W - pad - textW : pad;
    const side = align === "right" ? -1 : 1;
    const rotation = design.tilt !== 0 ? design.tilt : (top ? -1 : 1) * side * 20;
    const k = (W * 0.88 * scale) / unit.boxW;
    const cx = W / 2 + side * W * 0.1 + shift.x;
    let cy = H * (top ? 0.56 : 0.45);
    if (hasText) {
      // Slide the device away until it clears the caption.
      const keepOut = rectCorners(inflate({ x: alignX(textX, textW, stack.w, align), y: textY, w: stack.w, h: stack.h }, pad * 0.45));
      const step = H * 0.01 * (top ? 1 : -1);
      for (let i = 0; i < 40; i++) {
        const corners = rotatedRectCorners(cx, cy, unit.boxW * k, unit.boxH * k, rotation);
        if (!convexOverlap(corners, keepOut)) break;
        cy += step;
      }
    }
    devices.push(placeDevice(frame, aspect, k, cx, cy + shift.y, rotation, shotKey(0)));
  } else {
    // ── Stack, float and duo: caption above or below the device ──────────────
    const marginY = Math.max(pad * 1.25, H * 0.055);
    const gap = H * 0.042;
    textY = top ? marginY : H - marginY - stack.h;
    const region: Rect = !hasText
      ? { x: 0, y: H * 0.05, w: W, h: H * 0.9 }
      : top
        ? { x: 0, y: textY + stack.h + gap, w: W, h: H - (textY + stack.h + gap) }
        : { x: 0, y: 0, w: W, h: textY - gap };
    const edge = H * 0.045;

    const fit = (tilt: number, widthShare: number, forceContain: boolean) => {
      const rot = rotatedBounds(unit.boxW, unit.boxH, tilt);
      const kPeek = (W * widthShare) / rot.w;
      const kContain = Math.min((W - pad * 2) / rot.w, (region.h - edge) / rot.h);
      // A device that would only just run off the edge looks like a mistake: show it whole instead.
      const contain = forceContain || !hasText || region.h / (kPeek * rot.h) > 0.96;
      const k = (contain ? Math.min(kPeek, kContain) : kPeek) * scale;
      const drawnH = rot.h * k;
      let cy: number;
      if (!hasText) cy = region.y + region.h / 2;
      else if (drawnH + edge <= region.h) cy = top ? region.y + (region.h - edge) / 2 : edge + (region.h - edge) / 2;
      else cy = top ? region.y + drawnH / 2 : region.y + region.h - drawnH / 2;
      return { k, cy };
    };

    if (layout === "duo") {
      const front = fit(design.tilt || -5, 0.62, false);
      const back = fit(design.tilt ? -design.tilt : 6, 0.56, false);
      const partner = design.partner || 1;
      devices.push(placeDevice(frame, input.aspect(partner) || aspect, back.k, W * 0.69 + shift.x, back.cy + H * 0.075 * (top ? 1 : -1) + shift.y, design.tilt ? -design.tilt : 6, shotKey(partner)));
      devices.push(placeDevice(frame, aspect, front.k, W * 0.36 + shift.x, front.cy + shift.y, design.tilt || -5, shotKey(0)));
    } else {
      const { k, cy } = fit(design.tilt, 0.9, layout === "float");
      devices.push(placeDevice(frame, aspect, k, W / 2 + shift.x, cy + shift.y, design.tilt, shotKey(0)));
    }
  }

  const placedText = hasText ? stack.place(textX, textY) : null;
  const textBounds = placedText?.bounds ?? null;
  const front = devices[devices.length - 1] ?? null;

  // ── Background ─────────────────────────────────────────────────────────────
  ops.push({ kind: "fill", paint: p.bg });
  if (layout === "full") {
    ops.push({ kind: "image", src: shotKey(0), x: 0, y: 0, w: W, h: H, radius: 0 });
    if (textBounds) {
      // Scrim in the canvas colour: solid behind the caption, then a soft fade.
      const solidTo = top ? textBounds.y + textBounds.h + H * 0.02 : textBounds.y - H * 0.02;
      const fadeTo = top ? solidTo + H * 0.14 : solidTo - H * 0.14;
      const edgeY = top ? 0 : H;
      const stop = Math.abs(solidTo - edgeY) / Math.abs(fadeTo - edgeY);
      ops.push({
        kind: "path", d: rectPath({ x: 0, y: 0, w: W, h: H }),
        fill: { type: "linear", x0: 0, y0: edgeY, x1: 0, y1: fadeTo, stops: [[0, withAlpha(p.bg, 0.95)], [stop, withAlpha(p.bg, 0.9)], [1, withAlpha(p.bg, 0)]] },
      });
    }
  } else {
    ops.push(...buildDecor(design.theme.background, {
      W, H, u, palette: p, index: input.index, count: input.count, seed: design.seed,
      density: design.decor / 100, textBounds, device: front, top, measure,
    }));
  }

  // ── Devices ────────────────────────────────────────────────────────────────
  for (const d of devices) {
    const screenW = Math.min(d.geometry.screen.w, d.geometry.screen.h);
    ops.push({
      kind: "device", src: d.src, cx: d.cx, cy: d.cy, rotation: d.rotation, sideways: d.sideways,
      geometry: d.geometry, look: deviceLook(design, screenW),
      shadow: deviceShadow(design, Math.max(d.geometry.body.w, d.geometry.body.h)),
      seed: hashSeed(design.seed, "device", d.src, input.index),
    });
  }

  // ── Caption ────────────────────────────────────────────────────────────────
  if (placedText) ops.push(...placedText.ops);

  // ── Badge, quote, stickers ─────────────────────────────────────────────────
  if (design.badge.trim()) ops.push(...badgeOps(input, u, front, textBounds));
  if (design.quote && design.quote.text.trim()) ops.push(...quoteOps(input, u, front, top));
  for (const s of design.stickers) {
    const w = (s.size / 100) * W;
    const h = w / (s.aspect || 1);
    ops.push({
      kind: "group", cx: (s.x / 100) * W, cy: (s.y / 100) * H, rotation: s.rotate,
      ops: [{ kind: "image", src: s.src, x: -w / 2, y: -h / 2, w, h, radius: 0 }],
    });
  }

  return {
    width: W, height: H, ops, textBounds,
    device: front ? { cx: front.cx, cy: front.cy, w: front.w, h: front.h, rotation: front.rotation, corners: front.corners } : null,
  };
}

/** A sticker pinned to the device's upper corner, or the canvas corner when there is no device. */
function badgeOps(input: SceneInput, u: number, device: DevicePlacement | null, textBounds: Rect | null): Op[] {
  const { width: W, height: H, design, measure } = input;
  const p = design.palette;
  const r = Math.min(W, H * 0.9) * 0.118;
  const head = design.theme.type.headline;
  const fill = p.pop === p.bg ? p.accent : p.pop;
  const ink = readableOn(fill, "#111111");
  const pill = design.theme.badge === "pill";
  const block = layoutRich(
    design.badge,
    { base: { font: head.font, weight: Math.max(head.weight, 700), size: r * (pill ? 0.34 : 0.4), tracking: head.tracking }, leading: 1.05 },
    pill ? W * 0.5 : r * 1.55, pill ? 1 : 3, measure,
  );
  if (!block) return [];

  const halfW = pill ? block.width / 2 + r * 0.32 : r;
  const halfH = pill ? block.height / 2 + r * 0.16 : r;
  // The corner of the device that sits highest on the canvas, on the right where possible.
  let cx = W - halfW - W * 0.05;
  let cy = textBounds && textBounds.y < H / 2 ? textBounds.y + textBounds.h + halfH + H * 0.02 : halfH + H * 0.06;
  if (device) {
    const onCanvas = device.corners.filter((c) => c.y > H * 0.04 && c.y < H * 0.96);
    const corner = (onCanvas.length ? onCanvas : device.corners).reduce((a, b) => (b.x - b.y * 0.4 > a.x - a.y * 0.4 ? b : a));
    cx = Math.min(W - halfW - W * 0.025, Math.max(halfW + W * 0.025, corner.x - halfW * 0.35));
    cy = Math.min(H - halfH - H * 0.02, Math.max(halfH + H * 0.02, corner.y + halfH * 0.2));
  }

  const shape: PathData = pill
    ? roundRectPath({ x: -halfW, y: -halfH, w: halfW * 2, h: halfH * 2 }, halfH)
    : design.theme.badge === "burst" ? burstPath(0, 0, r, 16, 0.09) : ellipsePath(0, 0, r);
  const hard = design.shadow === "hard";
  const inner: Op[] = [{
    kind: "path", d: shape, fill,
    stroke: hard ? { color: p.ink, width: Math.max(2, W * 0.004) } : undefined,
    shadow: hard
      ? { color: p.ink, blur: 0, dx: W * 0.008, dy: W * 0.008 }
      : { color: "rgba(0, 0, 0, 0.2)", blur: r * 0.3, dx: 0, dy: r * 0.1 },
  }];
  let top = -block.height / 2;
  for (const line of block.lines) {
    for (const run of line.runs) {
      inner.push({ kind: "text", text: run.text, x: -line.width / 2 + run.x, y: baselineOf(line, top), font: run.font, color: ink });
    }
    top += line.height;
  }
  return [{ kind: "group", cx, cy, rotation: pill ? -4 : 10, ops: inner }];
}

/** A testimonial card laid over the lower part of the device. */
function quoteOps(input: SceneInput, u: number, device: DevicePlacement | null, top: boolean): Op[] {
  const { width: W, height: H, design, measure } = input;
  const p = design.palette;
  const quote = design.quote!;
  const sub = design.theme.type.sub;
  const cardW = Math.min(W * 0.8, 1040 * u);
  const padX = 52 * u;
  const ink = readableOn(p.card, "#16161a");
  const body = layoutRich(
    `“${quote.text.trim()}”`,
    { base: { font: sub.font, weight: Math.max(sub.weight, 500), size: 42 * u }, leading: 1.3 },
    cardW - padX * 2, 4, measure,
  );
  if (!body) return [];
  const by = quote.by.trim()
    ? layoutRich(quote.by, { base: { font: sub.font, weight: 500, size: 32 * u }, leading: 1.3 }, cardW - padX * 2, 1, measure)
    : null;
  const star = 40 * u;
  const cardH = padX * 0.9 + star + 22 * u + body.height + (by ? 18 * u + by.height : 0) + padX * 0.9;
  const x = (W - cardW) / 2;
  // Over the device's lower third when the caption is on top, its upper third otherwise.
  const anchor = device ? (top ? Math.min(H * 0.82, device.cy + device.h * 0.22) : Math.max(H * 0.18, device.cy - device.h * 0.22)) : H * 0.75;
  const y = Math.min(H - cardH - H * 0.035, Math.max(H * 0.035, anchor - cardH / 2));
  const hard = design.shadow === "hard";

  const ops: Op[] = [{
    kind: "path", d: roundRectPath({ x, y, w: cardW, h: cardH }, hard ? 0 : 40 * u), fill: p.card,
    stroke: hard ? { color: p.ink, width: Math.max(2, W * 0.004) } : undefined,
    shadow: hard
      ? { color: p.ink, blur: 0, dx: W * 0.01, dy: W * 0.01 }
      : { color: "rgba(0, 0, 0, 0.22)", blur: 60 * u, dx: 0, dy: 22 * u },
  }];
  const starColor = isDark(p.card) ? "#ffc53d" : "#f5a623";
  const starsW = star * 5 + star * 0.14 * 4;
  for (let i = 0; i < 5; i++) {
    ops.push({ kind: "path", d: starPath(x + (cardW - starsW) / 2 + star / 2 + i * star * 1.14, y + padX * 0.9 + star * 0.54, star * 0.52), fill: starColor });
  }
  let lineTop = y + padX * 0.9 + star + 22 * u;
  for (const [block, color, alpha] of [[body, ink, 1], [by, ink, 0.6]] as const) {
    if (!block) continue;
    for (const line of block.lines) {
      const lx = x + (cardW - line.width) / 2;
      for (const run of line.runs) {
        ops.push({ kind: "text", text: run.text, x: lx + run.x, y: baselineOf(line, lineTop), font: run.font, color, alpha });
      }
      lineTop += line.height;
    }
    lineTop += 18 * u;
  }
  return ops;
}
