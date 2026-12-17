import type { FrameKind } from "../devices";
import type { Rect } from "./paths";

export type { Rect };

/**
 * Device chrome measured around a screen of `screenW × screenH`, in a local
 * coordinate system centred on the whole device box (body + laptop base).
 *
 * Phones, tablets and watches are always described upright; the renderer
 * rotates them by -90° for landscape screenshots. Laptops are always landscape.
 */
export interface FrameGeometry {
  kind: FrameKind;
  /** Bounding box of everything that gets drawn (before tilt). */
  box: { w: number; h: number };
  body: Rect;
  screen: Rect;
  screenRadius: number;
  bodyRadius: number;
  bezel: number;
  /** Laptop keyboard deck, drawn under the body. */
  base: Rect | null;
}

interface FrameRatios {
  bezel: number;        // × short side of the screen
  screenRadius: number; // × short side of the screen
  chin?: number;        // extra bottom bezel (laptop), × screen width
}

const RATIOS: Record<FrameKind, FrameRatios> = {
  iphone: { bezel: 0.04, screenRadius: 0.13 },
  // Book-style fold opened flat: thin bezel, squarer corners than a phone.
  foldable: { bezel: 0.03, screenRadius: 0.05 },
  ipad: { bezel: 0.05, screenRadius: 0.04 },
  watch: { bezel: 0.1, screenRadius: 0.24 },
  "android-phone": { bezel: 0.032, screenRadius: 0.08 },
  "android-tablet": { bezel: 0.045, screenRadius: 0.03 },
  laptop: { bezel: 0.022, screenRadius: 0.012, chin: 0.03 },
  none: { bezel: 0, screenRadius: 0.035 },
};

export function frameGeometry(kind: FrameKind, screenW: number, screenH: number): FrameGeometry {
  const r = RATIOS[kind];
  const short = Math.min(screenW, screenH);
  const bezel = r.bezel * (kind === "laptop" ? screenW : short);
  const chin = (r.chin ?? 0) * screenW;
  const screenRadius = r.screenRadius * (kind === "laptop" ? screenW : short);

  const bodyW = screenW + bezel * 2;
  const bodyH = screenH + bezel * 2 + chin;

  let base: Rect | null = null;
  let boxW = bodyW;
  let boxH = bodyH;
  if (kind === "laptop") {
    const baseW = bodyW * 1.16;
    const baseH = bodyW * 0.032;
    boxW = baseW;
    boxH = bodyH + baseH;
    base = { x: -baseW / 2, y: boxH / 2 - baseH, w: baseW, h: baseH };
  }

  const body: Rect = { x: -bodyW / 2, y: -boxH / 2, w: bodyW, h: bodyH };
  const screen: Rect = { x: body.x + bezel, y: body.y + bezel, w: screenW, h: screenH };

  return {
    kind,
    box: { w: boxW, h: boxH },
    body,
    screen,
    screenRadius,
    bodyRadius: kind === "none" ? screenRadius : screenRadius + bezel * 0.85,
    bezel,
    base,
  };
}

/** Axis-aligned size of a `w × h` box rotated by `deg`. */
export function rotatedBounds(w: number, h: number, deg: number) {
  const a = (Math.abs(deg) * Math.PI) / 180;
  return {
    w: w * Math.cos(a) + h * Math.sin(a),
    h: w * Math.sin(a) + h * Math.cos(a),
  };
}

/** Natural screen aspect for the frame when the screenshot's is `aspect` (w / h). */
function screenAspectFor(frame: FrameKind, aspect: number) {
  // Laptops show landscape content; portrait screenshots are cropped to 16:10.
  if (frame === "laptop") return aspect >= 1 ? aspect : 16 / 10;
  return aspect;
}

/** A device measured around a screen one unit wide (or tall, when it lies on its side). */
export interface UnitDevice {
  /** Screen size in units, upright. Multiply by a scale to get pixels. */
  screenW: number;
  screenH: number;
  /** Size of everything drawn, as seen on the canvas (already swapped for sideways devices). */
  boxW: number;
  boxH: number;
  /** Phones and tablets holding a landscape screenshot are drawn rotated -90°. */
  sideways: boolean;
}

export function unitDevice(frame: FrameKind, screenshotAspect: number): UnitDevice {
  const raw = screenshotAspect > 0 ? screenshotAspect : 9 / 19.5;
  const sideways = frame !== "laptop" && frame !== "none" && raw > 1;
  const aspect = screenAspectFor(frame, raw);
  const screenW = sideways ? 1 / aspect : 1;
  const screenH = sideways ? 1 : 1 / aspect;
  const geo = frameGeometry(frame, screenW, screenH);
  return {
    screenW,
    screenH,
    boxW: sideways ? geo.box.h : geo.box.w,
    boxH: sideways ? geo.box.w : geo.box.h,
    sideways,
  };
}
