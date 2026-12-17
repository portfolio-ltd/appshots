import { createCanvas, GlobalFonts, loadImage, type Canvas, type Image } from "@napi-rs/canvas";
import { existsSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync } from "node:zlib";
import {
  capturePath,
  devicePattern,
  lintScene,
  resolveDesign,
  stickerKey,
  type AppShotsConfig,
  type Finding,
  type RenderJob,
} from "../../lib/config";
import { pngFile, pngScanlines } from "../../lib/png";
import { renderScene, type Drawable, type RenderAssets } from "../../lib/render/draw";
import { shotKey } from "../../lib/render/scene";
import { FONT_IDS, TYPEFACES, type FontId } from "../../lib/typefaces";

// ── Fonts ──────────────────────────────────────────────────────────────────────

const here = path.dirname(fileURLToPath(import.meta.url));
let fonts: Record<FontId, string> | null = null;

/** Registers the bundled typefaces once and returns the family name for each. */
export function loadFonts(): Record<FontId, string> {
  if (fonts) return fonts;
  const bundled = path.join(here, "fonts");
  const require = createRequire(import.meta.url);
  const out = {} as Record<FontId, string>;
  for (const id of FONT_IDS) {
    const face = TYPEFACES[id];
    const family = `AppShots ${id}`;
    // Published builds carry the files in dist/fonts; a source checkout reads them from @fontsource.
    const dir = existsSync(bundled) ? bundled : path.join(path.dirname(require.resolve(`@fontsource/${face.pkg}/package.json`)), "files");
    for (const file of readdirSync(dir)) {
      if (!file.startsWith(`${face.pkg}-latin`) || !file.endsWith(".woff2")) continue;
      const [weight, style] = file.replace(/\.woff2$/, "").split("-").slice(-2);
      const wanted = style === "italic" ? face.italics?.includes(Number(weight)) : face.weights.includes(Number(weight));
      if (wanted) GlobalFonts.registerFromPath(path.join(dir, file), family);
    }
    out[id] = `"${family}"`;
  }
  fonts = out;
  return out;
}

// ── Images ─────────────────────────────────────────────────────────────────────

const images = new Map<string, Promise<Image | null>>();
const IMAGE_EXTENSIONS = [".png", ".jpg", ".jpeg", ".webp"];

/** Decodes an image once per run. Null when the file is missing or unreadable. */
export function readImage(file: string): Promise<Image | null> {
  let p = images.get(file);
  if (!p) {
    // "shots/{key}.png" still finds home.jpg: a set of captures rarely shares one format.
    const found = existsSync(file) ? file : IMAGE_EXTENSIONS.map((ext) => file.replace(/\.[a-z]+$/i, ext)).find((f) => existsSync(f));
    p = found ? loadImage(found).catch(() => null) : Promise.resolve(null);
    images.set(file, p);
  }
  return p;
}

export function forgetImages() {
  images.clear();
}

const offscreen: RenderAssets["createCanvas"] = (width, height) => {
  const canvas = createCanvas(width, height);
  return { canvas: canvas as unknown as CanvasImageSource, ctx: canvas.getContext("2d") as unknown as CanvasRenderingContext2D };
};

// ── Rendering ──────────────────────────────────────────────────────────────────

export interface Rendered {
  job: RenderJob;
  canvas: Canvas;
  findings: Finding[];
}

/**
 * Renders one screenshot. `scale` below 1 gives a faster, smaller draft with
 * the same layout. Returns null when the raw capture is missing.
 */
export async function renderJob(config: AppShotsConfig, job: RenderJob, baseDir: string, scale = 1): Promise<Rendered | null> {
  const { spec, index } = job;
  const shot = await readImage(path.resolve(baseDir, job.file));
  if (!shot) return null;

  const icon = config.app?.icon ? await readImage(path.resolve(baseDir, config.app.icon)) : null;
  const stickers = new Map<string, Image>();
  for (const s of job.shot.stickers ?? []) {
    const img = await readImage(path.resolve(baseDir, s.src));
    if (img) stickers.set(s.src, img);
  }
  const design = resolveDesign(
    config, spec, index,
    { hasIcon: Boolean(icon), stickerAspect: (src) => { const i = stickers.get(src); return i ? i.width / i.height : 0; } },
    job.locale,
  );

  const assets: RenderAssets = { images: new Map<string, Drawable>(), fonts: loadFonts(), createCanvas: offscreen };
  const put = (key: string, img: Image | null) => { if (img) assets.images.set(key, img as unknown as Drawable); };
  put(shotKey(0), shot);
  put("icon", icon);
  for (const [src, img] of stickers) put(stickerKey(src), img);
  // The second device of a `duo` shows another screenshot of the set.
  const partner = config.shots[index + design.partner];
  let partnerImage: Image | null = null;
  if (design.layout === "duo" && partner) {
    partnerImage = await readImage(path.resolve(baseDir, capturePath(devicePattern(config, spec.id), partner.key, job.locale)));
    put(shotKey(design.partner), partnerImage ?? shot);
  }

  const width = Math.max(1, Math.round(job.width * scale));
  const height = Math.max(1, Math.round(job.height * scale));
  const canvas = createCanvas(width, height);
  // @napi-rs/canvas implements the browser's 2D context API the renderer is written against.
  const ctx = canvas.getContext("2d") as unknown as CanvasRenderingContext2D;
  const scene = renderScene(ctx, {
    width, height, frame: spec.frame, design, index, count: job.count,
    aspect: (offset) => {
      const img = offset === 0 ? shot : offset === design.partner ? partnerImage ?? shot : null;
      return img ? img.width / img.height : 0;
    },
  }, assets);

  return { job, canvas, findings: lintScene(scene, spec, design) };
}

/** Encodes for upload: PNG without an alpha channel, or JPEG when the PNG is over the store's file limit. */
export function encode(canvas: Canvas, maxFileMB: number | null): { data: Uint8Array; ext: "png" | "jpg" } {
  const { width, height } = canvas;
  const rgba = canvas.getContext("2d").getImageData(0, 0, width, height).data;
  const png = pngFile(width, height, deflateSync(pngScanlines(rgba, width, height), { level: 7 }));
  const limit = maxFileMB ? maxFileMB * 1024 * 1024 : Infinity;
  if (png.length <= limit) return { data: png, ext: "png" };
  let jpeg: Buffer = canvas.toBuffer("image/jpeg", 92);
  for (const quality of [85, 75]) {
    if (jpeg.length <= limit) break;
    jpeg = canvas.toBuffer("image/jpeg", quality);
  }
  return { data: jpeg, ext: "jpg" };
}

// ── Contact sheets ─────────────────────────────────────────────────────────────

export interface SheetRow {
  label?: string;
  note?: string;
  shots: Canvas[];
}

/**
 * Lays rendered screenshots out side by side, the way a store listing shows
 * them: one image to judge a whole set (or several themes) at a glance.
 */
export function contactSheet(rows: SheetRow[], shotHeight = 820): Canvas {
  const family = loadFonts().sans;
  const pad = Math.round(shotHeight * 0.07);
  const gap = Math.round(shotHeight * 0.035);
  const labelH = rows.some((r) => r.label) ? Math.round(shotHeight * 0.085) : 0;

  const sized = rows.map((row) => {
    // Landscape sets are shown smaller so a row of them still fits a screen.
    const tall = row.shots.every((s) => s.height >= s.width);
    const h = tall ? shotHeight : Math.round(shotHeight * 0.5);
    const shots = row.shots.map((canvas) => ({ canvas, w: Math.round((canvas.width / canvas.height) * h), h }));
    const width = shots.reduce((sum, s) => sum + s.w, 0) + gap * Math.max(0, shots.length - 1);
    return { row, shots, width, h };
  });
  const width = pad * 2 + Math.max(1, ...sized.map((r) => r.width));
  const height = pad + sized.reduce((sum, r) => sum + labelH + r.h + pad, 0);

  const sheet = createCanvas(width, height);
  const ctx = sheet.getContext("2d");
  ctx.fillStyle = "#f2f2f6";
  ctx.fillRect(0, 0, width, height);

  let y = pad;
  for (const { row, shots, h } of sized) {
    if (row.label) {
      ctx.textBaseline = "alphabetic";
      ctx.fillStyle = "#16161a";
      ctx.font = `700 ${labelH * 0.44}px ${family}`;
      ctx.fillText(row.label, pad, y + labelH * 0.52);
      if (row.note) {
        const labelW = ctx.measureText(row.label).width;
        ctx.fillStyle = "#6b6b76";
        ctx.font = `500 ${labelH * 0.34}px ${family}`;
        ctx.fillText(row.note, pad + labelW + labelH * 0.35, y + labelH * 0.52);
      }
      y += labelH;
    }
    let x = pad;
    for (const shot of shots) {
      const radius = Math.min(shot.w, shot.h) * 0.07;
      ctx.save();
      ctx.shadowColor = "rgba(0, 0, 0, 0.12)";
      ctx.shadowBlur = h * 0.03;
      ctx.shadowOffsetY = h * 0.008;
      ctx.beginPath();
      ctx.roundRect(x, y, shot.w, shot.h, radius);
      ctx.fillStyle = "#fff";
      ctx.fill();
      ctx.restore();
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(x, y, shot.w, shot.h, radius);
      ctx.clip();
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(shot.canvas, x, y, shot.w, shot.h);
      ctx.restore();
      x += shot.w + gap;
    }
    y += h + pad;
  }
  return sheet;
}
