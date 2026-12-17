import type { FontId } from "../typefaces";
import { isDark, withAlpha } from "./color";
import type { FrameGeometry } from "./geometry";
import { sketchLine, sketchRoundRect, sketchRoundRectFill, type PathData, type Rect } from "./paths";
import { between, hashSeed, rng } from "./random";
import { buildScene, type Op, type Paint, type Scene, type SceneInput, type Shadow } from "./scene";
import type { FontSpec, Measure } from "./text";

/**
 * The only file that touches a canvas. It replays a `Scene` with the standard
 * 2D context API, which browsers and @napi-rs/canvas both implement, so the
 * web preview, the web export and the CLI draw identical pixels.
 */

type Ctx = CanvasRenderingContext2D;
export type Drawable = CanvasImageSource & { width: number; height: number };

export interface RenderAssets {
  /** Decoded images by key: `shot:0` (this screenshot), `shot:1` (the next), `icon`, `sticker:0`… */
  images: Map<string, Drawable>;
  /** CSS font-family for each bundled typeface. */
  fonts: Record<FontId, string>;
  /** An offscreen canvas, for textures. */
  createCanvas: (width: number, height: number) => { canvas: CanvasImageSource; ctx: Ctx };
}

const EMOJI_FALLBACK = '"Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';

function setFont(ctx: Ctx, font: FontSpec, fonts: RenderAssets["fonts"]) {
  ctx.font = `${font.italic ? "italic " : ""}${font.weight} ${font.size}px ${fonts[font.font]}, ${EMOJI_FALLBACK}`;
  if ("letterSpacing" in ctx) (ctx as Ctx & { letterSpacing: string }).letterSpacing = `${(font.tracking ?? 0) * font.size}px`;
}

/** A `Measure` backed by a canvas context. */
export function canvasMeasure(ctx: Ctx, fonts: RenderAssets["fonts"]): Measure {
  return (text, font) => {
    setFont(ctx, font, fonts);
    return ctx.measureText(text).width;
  };
}

/** Lays out and draws one screenshot. */
export function renderScene(ctx: Ctx, input: Omit<SceneInput, "measure">, assets: RenderAssets): Scene {
  const scene = buildScene({ ...input, measure: canvasMeasure(ctx, assets.fonts) });
  drawScene(ctx, scene, assets);
  return scene;
}

export function drawScene(ctx: Ctx, scene: Scene, assets: RenderAssets) {
  ctx.save();
  ctx.clearRect(0, 0, scene.width, scene.height);
  for (const op of scene.ops) drawOp(ctx, op, scene, assets);
  ctx.restore();
}

// ─── Paths & paint ───────────────────────────────────────────────────────────

function trace(ctx: Ctx, d: PathData) {
  ctx.beginPath();
  for (const c of d) {
    switch (c[0]) {
      case "M": ctx.moveTo(c[1], c[2]); break;
      case "L": ctx.lineTo(c[1], c[2]); break;
      case "Q": ctx.quadraticCurveTo(c[1], c[2], c[3], c[4]); break;
      case "C": ctx.bezierCurveTo(c[1], c[2], c[3], c[4], c[5], c[6]); break;
      case "Z": ctx.closePath(); break;
    }
  }
}

function roundRect(ctx: Ctx, r: Rect, radius: number) {
  const rad = Math.max(0, Math.min(radius, r.w / 2, r.h / 2));
  ctx.beginPath();
  ctx.moveTo(r.x + rad, r.y);
  ctx.arcTo(r.x + r.w, r.y, r.x + r.w, r.y + r.h, rad);
  ctx.arcTo(r.x + r.w, r.y + r.h, r.x, r.y + r.h, rad);
  ctx.arcTo(r.x, r.y + r.h, r.x, r.y, rad);
  ctx.arcTo(r.x, r.y, r.x + r.w, r.y, rad);
  ctx.closePath();
}

function toStyle(ctx: Ctx, paint: Paint): string | CanvasGradient {
  if (typeof paint === "string") return paint;
  const g = ctx.createLinearGradient(paint.x0, paint.y0, paint.x1, paint.y1);
  for (const [at, color] of paint.stops) g.addColorStop(Math.max(0, Math.min(1, at)), color);
  return g;
}

function setShadow(ctx: Ctx, s: Shadow | null | undefined) {
  if (!s) return;
  ctx.shadowColor = s.color;
  ctx.shadowBlur = s.blur;
  ctx.shadowOffsetX = s.dx;
  ctx.shadowOffsetY = s.dy;
}

// ─── Textures ────────────────────────────────────────────────────────────────

const tiles = new WeakMap<RenderAssets["createCanvas"], Map<string, CanvasImageSource>>();

/**
 * A repeatable tile of small specks. `clump` > 0 gathers them into patches,
 * the way crayon skips over paper. Sized in whole `grain` px so the texture
 * is as fine on a 400px preview as on a 2,800px export.
 */
function speckTile(
  assets: RenderAssets,
  key: string,
  grain: number,
  seed: number,
  density: number,
  clump: number,
  color: (rand: () => number) => string,
): CanvasImageSource {
  let cache = tiles.get(assets.createCanvas);
  if (!cache) tiles.set(assets.createCanvas, (cache = new Map()));
  const id = `${key}|${grain.toFixed(2)}|${seed}|${density}|${clump}`;
  const hit = cache.get(id);
  if (hit) return hit;

  const cells = 200;
  const size = Math.max(32, Math.round(cells * grain));
  const { canvas, ctx } = assets.createCanvas(size, size);
  const rand = rng(seed);
  // A coarse, wrapping lattice of patchiness so the tile repeats without seams.
  const lattice = 6;
  const patch = Array.from({ length: lattice * lattice }, () => rand());
  const patchAt = (x: number, y: number) => {
    const fx = (x / size) * lattice, fy = (y / size) * lattice;
    const ix = Math.floor(fx), iy = Math.floor(fy);
    const tx = fx - ix, ty = fy - iy;
    const at = (i: number, j: number) => patch[(((j % lattice) + lattice) % lattice) * lattice + (((i % lattice) + lattice) % lattice)];
    const a = at(ix, iy) * (1 - tx) + at(ix + 1, iy) * tx;
    const b = at(ix, iy + 1) * (1 - tx) + at(ix + 1, iy + 1) * tx;
    return a * (1 - ty) + b * ty;
  };
  const count = Math.round((density * cells * cells) / 2.4);
  for (let i = 0; i < count; i++) {
    const x = rand() * size, y = rand() * size;
    if (clump > 0 && rand() > 1 - clump + patchAt(x, y) * clump * 1.6) continue;
    ctx.fillStyle = color(rand);
    const w = grain * between(rand, 0.8, 2.4), h = grain * between(rand, 0.8, 1.9);
    ctx.fillRect(x, y, w, h);
    // Wrap specks that cross the tile's edge.
    if (x + w > size) ctx.fillRect(x - size, y, w, h);
    if (y + h > size) ctx.fillRect(x, y - size, w, h);
  }
  cache.set(id, canvas);
  return canvas;
}

function drawGrain(ctx: Ctx, scene: Scene, op: Extract<Op, { kind: "grain" }>, assets: RenderAssets) {
  const tile = speckTile(assets, "grain", op.grain, op.seed, 0.9, 0, (rand) => {
    const a = (0.05 + rand() * 0.2) * op.amount;
    return rand() < 0.5 ? `rgba(0, 0, 0, ${a})` : `rgba(255, 255, 255, ${a * 1.15})`;
  });
  const pattern = ctx.createPattern(tile, "repeat");
  if (!pattern) return;
  ctx.save();
  ctx.fillStyle = pattern;
  ctx.fillRect(0, 0, scene.width, scene.height);
  ctx.restore();
}

function drawPath(ctx: Ctx, op: Extract<Op, { kind: "path" }>, assets: RenderAssets) {
  ctx.save();
  if (op.alpha !== undefined) ctx.globalAlpha = op.alpha;
  trace(ctx, op.d);
  if (op.fill) {
    ctx.save();
    setShadow(ctx, op.shadow);
    ctx.fillStyle = toStyle(ctx, op.fill);
    ctx.fill();
    ctx.restore();
  }
  if (op.crayon && typeof op.fill === "string") {
    const { grain, seed, speck } = op.crayon;
    const fill = op.fill;
    // Colour sprayed just past the outline, then paper showing through the whole shape: a dry, grainy edge.
    const spray = ctx.createPattern(speckTile(assets, `spray${fill}`, grain, seed, 0.55, 0, () => fill), "repeat");
    const gaps = ctx.createPattern(speckTile(assets, `gaps${speck}`, grain, seed + 1, 0.42, 0.75, () => speck), "repeat");
    ctx.lineJoin = "round";
    if (spray) {
      ctx.strokeStyle = spray;
      ctx.lineWidth = grain * 9;
      ctx.stroke();
    }
    if (gaps) {
      ctx.fillStyle = gaps;
      ctx.fill();
      ctx.strokeStyle = gaps;
      ctx.lineWidth = grain * 7;
      ctx.stroke();
    }
  }
  if (op.stroke) {
    if (!op.fill) setShadow(ctx, op.shadow);
    ctx.strokeStyle = op.stroke.color;
    ctx.lineWidth = op.stroke.width;
    ctx.lineCap = op.stroke.cap ?? "butt";
    ctx.lineJoin = "round";
    if (op.stroke.dash) ctx.setLineDash(op.stroke.dash);
    ctx.stroke();
  }
  ctx.restore();
}

function drawGlow(ctx: Ctx, op: Extract<Op, { kind: "glow" }>) {
  if (op.alpha <= 0 || op.rx <= 0) return;
  ctx.save();
  ctx.translate(op.cx, op.cy);
  ctx.scale(1, op.ry / op.rx);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, op.rx);
  g.addColorStop(0, withAlpha(op.color, op.alpha));
  g.addColorStop(0.45, withAlpha(op.color, op.alpha * 0.5));
  g.addColorStop(1, withAlpha(op.color, 0));
  ctx.fillStyle = g;
  ctx.fillRect(-op.rx, -op.rx, op.rx * 2, op.rx * 2);
  ctx.restore();
}

// ─── Images ──────────────────────────────────────────────────────────────────

/** Draws `img` covering `r` (centre crop). */
function drawCover(ctx: Ctx, img: Drawable, r: Rect) {
  const s = Math.max(r.w / img.width, r.h / img.height);
  const w = img.width * s;
  const h = img.height * s;
  ctx.drawImage(img, r.x + (r.w - w) / 2, r.y + (r.h - h) / 2, w, h);
}

function drawImage(ctx: Ctx, op: Extract<Op, { kind: "image" }>, assets: RenderAssets) {
  const img = assets.images.get(op.src);
  if (!img || !img.width) return;
  const r = { x: op.x, y: op.y, w: op.w, h: op.h };
  ctx.save();
  if (op.alpha !== undefined) ctx.globalAlpha = op.alpha;
  if (op.shadow) {
    ctx.save();
    setShadow(ctx, op.shadow);
    roundRect(ctx, r, op.radius);
    ctx.fillStyle = "#000";
    ctx.fill();
    ctx.restore();
  }
  if (op.radius > 0) {
    roundRect(ctx, r, op.radius);
    ctx.clip();
  }
  drawCover(ctx, img, r);
  ctx.restore();
}

// ─── Devices ─────────────────────────────────────────────────────────────────

type DeviceOp = Extract<Op, { kind: "device" }>;

function drawDevice(ctx: Ctx, op: DeviceOp, assets: RenderAssets) {
  const g = op.geometry;
  const { look } = op;
  ctx.save();
  ctx.translate(op.cx, op.cy);
  ctx.rotate((op.rotation * Math.PI) / 180);
  if (op.sideways) ctx.rotate(-Math.PI / 2);

  const card = look.style === "card" || g.kind === "none";
  const sketch = look.style === "sketch" && !card;
  const outline = sketch || (look.style === "outline" && !card);
  const silhouette = () => {
    if (sketch) trace(ctx, sketchRoundRectFill(g.body, g.bodyRadius, op.seed));
    else roundRect(ctx, g.body, g.bodyRadius);
  };

  // Shadow, cast by the body's silhouette.
  if (op.shadow) {
    ctx.save();
    setShadow(ctx, op.shadow);
    silhouette();
    ctx.fillStyle = card ? "#000" : look.body;
    ctx.fill();
    if (g.base) {
      ctx.fillRect(g.base.x, g.base.y, g.base.w, g.base.h);
    }
    ctx.restore();
  }

  if (!card) {
    if (!sketch) drawButtons(ctx, g, look.style === "real" ? "#3c3c40" : look.edge);
    if (look.style === "real") {
      // Titanium-ish rim: lighter outer band, near-black bezel inside it.
      const { body } = g;
      const rim = ctx.createLinearGradient(body.x, body.y, body.x + body.w, body.y + body.h);
      rim.addColorStop(0, "#63636a");
      rim.addColorStop(0.5, "#2a2a2d");
      rim.addColorStop(1, "#4d4d53");
      roundRect(ctx, body, g.bodyRadius);
      ctx.fillStyle = rim;
      ctx.fill();
      const inset = Math.max(1, g.bezel * 0.18);
      roundRect(ctx, { x: body.x + inset, y: body.y + inset, w: body.w - inset * 2, h: body.h - inset * 2 }, g.bodyRadius - inset);
      ctx.fillStyle = look.body;
      ctx.fill();
    } else {
      silhouette();
      ctx.fillStyle = look.body;
      ctx.fill();
      if (look.style === "clay") {
        // A soft highlight from the top-left gives the flat body some form.
        const { body } = g;
        const sheen = ctx.createLinearGradient(body.x, body.y, body.x + body.w * 0.9, body.y + body.h * 0.6);
        sheen.addColorStop(0, "rgba(255, 255, 255, 0.22)");
        sheen.addColorStop(0.5, "rgba(255, 255, 255, 0.04)");
        sheen.addColorStop(1, "rgba(0, 0, 0, 0.08)");
        ctx.fillStyle = sheen;
        ctx.fill();
      }
    }
  }

  // Screen.
  ctx.save();
  roundRect(ctx, g.screen, g.screenRadius);
  ctx.clip();
  ctx.fillStyle = look.glass;
  ctx.fillRect(g.screen.x, g.screen.y, g.screen.w, g.screen.h);
  const img = assets.images.get(op.src);
  if (img && img.width) {
    if (op.sideways) {
      // Undo the device rotation so the landscape screenshot reads upright.
      ctx.translate(g.screen.x + g.screen.w / 2, g.screen.y + g.screen.h / 2);
      ctx.rotate(Math.PI / 2);
      drawCover(ctx, img, { x: -g.screen.h / 2, y: -g.screen.w / 2, w: g.screen.h, h: g.screen.w });
    } else {
      drawCover(ctx, img, g.screen);
    }
  }
  ctx.restore();

  if (card) {
    // Hairline so light screenshots don't melt into light backgrounds.
    roundRect(ctx, g.screen, g.screenRadius);
    ctx.strokeStyle = look.edge;
    ctx.lineWidth = look.strokeWidth;
    ctx.stroke();
    ctx.restore();
    return;
  }

  if (look.style === "clay") {
    roundRect(ctx, g.screen, g.screenRadius);
    ctx.strokeStyle = "rgba(0, 0, 0, 0.28)";
    ctx.lineWidth = Math.max(1, g.bezel * 0.14);
    ctx.stroke();
  }

  // A line drawing on a pale body gets its camera in the line colour; everywhere else it is black glass.
  drawCameras(ctx, g, look.style === "outline" && !isDark(look.body) ? look.edge : "#000");
  if (g.base) drawLaptopBase(ctx, g, look.style === "real" ? null : look.edge);

  if (outline) {
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.strokeStyle = look.edge;
    if (!sketch) {
      roundRect(ctx, g.screen, g.screenRadius);
      ctx.lineWidth = Math.max(1, look.strokeWidth * 0.55);
      ctx.stroke();
      roundRect(ctx, g.body, g.bodyRadius);
      ctx.lineWidth = look.strokeWidth;
      ctx.stroke();
    } else {
      trace(ctx, sketchRoundRect(g.body, g.bodyRadius, op.seed));
      ctx.lineWidth = look.strokeWidth;
      ctx.stroke();
      drawSketchButtons(ctx, g, look.strokeWidth, op.seed);
    }
  }
  ctx.restore();
}

/** Side buttons as [side, start, length], in fractions of the body's edge. */
function buttonSpecs(kind: FrameGeometry["kind"]): ["left" | "right" | "top", number, number][] {
  switch (kind) {
    case "iphone": return [["left", 0.16, 0.035], ["left", 0.23, 0.065], ["left", 0.31, 0.065], ["right", 0.26, 0.1]];
    case "android-phone": return [["right", 0.2, 0.08], ["right", 0.31, 0.12]];
    case "foldable": return [["left", 0.14, 0.05], ["left", 0.21, 0.05], ["right", 0.18, 0.09]];
    case "ipad": return [["top", 0.8, 0.07], ["right", 0.08, 0.05], ["right", 0.14, 0.05]];
    case "android-tablet": return [["top", 0.15, 0.08], ["top", 0.28, 0.06]];
    case "watch": return [["right", 0.26, 0.18], ["right", 0.55, 0.18]];
    default: return [];
  }
}

function drawButtons(ctx: Ctx, g: FrameGeometry, color: string) {
  const { body } = g;
  const t = Math.max(1.5, g.bezel * 0.3);
  ctx.fillStyle = color;
  for (const [side, at, len] of buttonSpecs(g.kind)) {
    const r = side === "top"
      ? { x: body.x + body.w * at, y: body.y - t, w: body.w * len, h: t * 2 }
      : { x: side === "left" ? body.x - t : body.x + body.w - t, y: body.y + body.h * at, w: t * 2, h: body.h * len };
    roundRect(ctx, r, t);
    ctx.fill();
  }
}

/** Buttons as short pen strokes just outside the outline. */
function drawSketchButtons(ctx: Ctx, g: FrameGeometry, width: number, seed: number) {
  const { body } = g;
  const off = width * 1.25;
  buttonSpecs(g.kind).forEach(([side, at, len], i) => {
    const a = side === "top"
      ? { x: body.x + body.w * at, y: body.y - off }
      : { x: side === "left" ? body.x - off : body.x + body.w + off, y: body.y + body.h * at };
    const b = side === "top" ? { x: a.x + body.w * len, y: a.y } : { x: a.x, y: a.y + body.h * len };
    trace(ctx, sketchLine(a, b, hashSeed(seed, "button", i), 0.04));
    ctx.lineWidth = width * 0.95;
    ctx.stroke();
  });
}

function drawCameras(ctx: Ctx, g: FrameGeometry, color: string) {
  const { screen, body, kind } = g;
  const short = Math.min(screen.w, screen.h);
  ctx.fillStyle = color;
  if (kind === "iphone") {
    // Dynamic Island.
    const w = short * 0.29;
    const h = short * 0.085;
    roundRect(ctx, { x: -w / 2, y: screen.y + short * 0.026, w, h }, h / 2);
    ctx.fill();
  } else if (kind === "android-phone") {
    ctx.beginPath();
    ctx.arc(0, screen.y + short * 0.035, short * 0.0225, 0, Math.PI * 2);
    ctx.fill();
  } else if (kind === "foldable") {
    // Punch-hole camera in the right-hand panel, and a faint crease down the hinge.
    ctx.beginPath();
    ctx.arc(screen.x + screen.w * 0.75, screen.y + short * 0.03, short * 0.015, 0, Math.PI * 2);
    ctx.fill();
    const crease = Math.max(1, short * 0.004);
    ctx.fillStyle = "rgba(0, 0, 0, 0.12)";
    ctx.fillRect(-crease / 2, screen.y, crease, screen.h);
  } else if (kind === "ipad" || kind === "android-tablet" || kind === "laptop") {
    ctx.fillStyle = color === "#000" ? "#26262a" : color;
    ctx.beginPath();
    ctx.arc(0, body.y + g.bezel / 2, Math.max(1, g.bezel * 0.15), 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawLaptopBase(ctx: Ctx, g: FrameGeometry, flat: string | null) {
  const base = g.base!;
  ctx.save();
  ctx.beginPath();
  const r = base.h * 0.5;
  ctx.moveTo(base.x, base.y);
  ctx.lineTo(base.x + base.w, base.y);
  ctx.lineTo(base.x + base.w - r * 0.4, base.y + base.h - r * 0.3);
  ctx.quadraticCurveTo(base.x + base.w - r, base.y + base.h, base.x + base.w - r * 2, base.y + base.h);
  ctx.lineTo(base.x + r * 2, base.y + base.h);
  ctx.quadraticCurveTo(base.x + r, base.y + base.h, base.x + r * 0.4, base.y + base.h - r * 0.3);
  ctx.closePath();
  if (flat) {
    ctx.fillStyle = flat;
  } else {
    const grad = ctx.createLinearGradient(0, base.y, 0, base.y + base.h);
    grad.addColorStop(0, "#d4d4d8");
    grad.addColorStop(1, "#8e8e93");
    ctx.fillStyle = grad;
  }
  ctx.fill();
  // Thumb notch.
  const nw = base.w * 0.12;
  roundRect(ctx, { x: -nw / 2, y: base.y, w: nw, h: base.h * 0.3 }, base.h * 0.15);
  ctx.fillStyle = "rgba(0, 0, 0, 0.18)";
  ctx.fill();
  ctx.restore();
}

// ─── Dispatch ────────────────────────────────────────────────────────────────

function drawOp(ctx: Ctx, op: Op, scene: Scene, assets: RenderAssets) {
  switch (op.kind) {
    case "fill":
      ctx.fillStyle = toStyle(ctx, op.paint);
      ctx.fillRect(0, 0, scene.width, scene.height);
      break;
    case "glow": drawGlow(ctx, op); break;
    case "path": drawPath(ctx, op, assets); break;
    case "grain": drawGrain(ctx, scene, op, assets); break;
    case "device": drawDevice(ctx, op, assets); break;
    case "image": drawImage(ctx, op, assets); break;
    case "text":
      ctx.save();
      setFont(ctx, op.font, assets.fonts);
      ctx.textAlign = "left";
      ctx.textBaseline = "alphabetic";
      if (op.alpha !== undefined) ctx.globalAlpha = op.alpha;
      ctx.fillStyle = op.color;
      ctx.fillText(op.text, op.x, op.y);
      ctx.restore();
      break;
    case "group":
      ctx.save();
      ctx.translate(op.cx, op.cy);
      ctx.rotate((op.rotation * Math.PI) / 180);
      for (const child of op.ops) drawOp(ctx, child, scene, assets);
      ctx.restore();
      break;
  }
}
