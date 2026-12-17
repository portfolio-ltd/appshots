import JSZip from "jszip";
import { planJobs, resolveDesign, type AppShotsConfig, type RenderJob } from "../config";
import { outputSize, type DeviceSpec } from "../devices";
import { ensureRenderFonts, RENDER_FONTS } from "../fonts";
import { pngFile, pngScanlines } from "../png";
import { renderScene, type Drawable, type RenderAssets } from "../render/draw";
import { shotKey, type Scene } from "../render/scene";
import { exportedConfig } from "./project";

/** Decoded captures by shot key. */
export type Captures = Record<string, ImageBitmap>;

// One stable function: the renderer caches its textures per canvas factory.
const offscreen: RenderAssets["createCanvas"] = (width, height) => {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return { canvas, ctx: canvas.getContext("2d")! };
};

/** The pixel size the store wants for screenshot `index` on `spec`. */
export function shotSize(config: AppShotsConfig, spec: DeviceSpec, index: number) {
  const design = resolveDesign(config, spec, index);
  return outputSize(spec, design.orientation ?? spec.defaultOrientation);
}

/**
 * Draws screenshot `index` for `spec` onto `canvas`, resized to the store's
 * size times `scale`. The preview and the export both come through here, and
 * the CLI drives the same renderer, so all three agree.
 */
export function drawShot(
  canvas: HTMLCanvasElement,
  config: AppShotsConfig,
  spec: DeviceSpec,
  index: number,
  captures: Captures,
  scale = 1,
  locale?: string,
): Scene | null {
  const shot = config.shots[index];
  if (!shot) return null;
  const design = resolveDesign(config, spec, index, undefined, locale);
  const size = outputSize(spec, design.orientation ?? spec.defaultOrientation);
  const width = Math.max(1, Math.round(size.width * scale));
  const height = Math.max(1, Math.round(size.height * scale));
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const own = captures[shot.key] ?? null;
  const partner = design.layout === "duo" ? captures[config.shots[index + design.partner]?.key ?? ""] ?? own : null;
  const images = new Map<string, Drawable>();
  if (own) images.set(shotKey(0), own);
  if (partner) images.set(shotKey(design.partner), partner);

  return renderScene(ctx, {
    width, height, frame: spec.frame, design, index,
    count: Math.min(config.shots.length, spec.maxCount),
    aspect: (offset) => {
      const img = offset === 0 ? own : offset === design.partner ? partner : null;
      return img ? img.width / img.height : 0;
    },
  }, { images, fonts: RENDER_FONTS, createCanvas: offscreen });
}

async function deflate(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new CompressionStream("deflate"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function toBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("The browser could not encode the image."))), type, quality));
}

/**
 * Encodes for upload: a PNG without an alpha channel (App Store Connect turns
 * away the RGBA files canvases write), or a JPEG when that is over the store's
 * file-size limit.
 */
export async function encodeShot(canvas: HTMLCanvasElement, maxFileMB: number | null): Promise<{ blob: Blob; ext: "png" | "jpg" }> {
  const limit = maxFileMB ? maxFileMB * 1024 * 1024 : Infinity;
  const { width, height } = canvas;
  let png: Blob;
  if (typeof CompressionStream === "undefined") {
    png = await toBlob(canvas, "image/png");
  } else {
    const pixels = canvas.getContext("2d")!.getImageData(0, 0, width, height).data;
    png = new Blob([pngFile(width, height, await deflate(pngScanlines(pixels, width, height))) as BlobPart], { type: "image/png" });
  }
  if (png.size <= limit) return { blob: png, ext: "png" };
  let jpeg = await toBlob(canvas, "image/jpeg", 0.92);
  for (const quality of [0.85, 0.75]) {
    if (jpeg.size <= limit) break;
    jpeg = await toBlob(canvas, "image/jpeg", quality);
  }
  return { blob: jpeg, ext: "jpg" };
}

const EXTENSIONS: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };

/**
 * Renders every screenshot at store size and packs them with the project's
 * `appshots.json` and raw captures, so the ZIP is also a ready CLI project.
 */
export async function exportZip(
  config: AppShotsConfig,
  captures: Captures,
  files: Record<string, Blob>,
  onProgress: (done: number, total: number) => void,
): Promise<Blob> {
  await ensureRenderFonts();
  const jobs: RenderJob[] = planJobs(config);
  const zip = new JSZip();
  const canvas = document.createElement("canvas");
  let done = 0;
  onProgress(0, jobs.length);
  for (const job of jobs) {
    drawShot(canvas, config, job.spec, job.index, captures, 1, job.locale);
    const { blob, ext } = await encodeShot(canvas, job.spec.maxFileMB);
    zip.file(`${job.output}.${ext}`, blob);
    onProgress(++done, jobs.length);
    // Let the progress bar paint between 4K canvases.
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  // Release the backing store: a full-size canvas is tens of megabytes.
  canvas.width = canvas.height = 0;

  zip.file("appshots.json", `${JSON.stringify(exportedConfig(config), null, 2)}\n`);
  for (const shot of config.shots) {
    const file = files[shot.key];
    if (file) zip.file(`captures/${shot.key}.${EXTENSIONS[file.type] ?? "png"}`, file);
  }
  return zip.generateAsync({ type: "blob", compression: "STORE" });
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
