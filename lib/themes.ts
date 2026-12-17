import type { Orientation } from "./devices";
import { isDark, mix, readableOn } from "./render/color";
import type { FontId } from "./typefaces";

/**
 * A theme is a complete art direction: colours, type, how the device is
 * drawn, what sits behind it, and a sequence of compositions so a set of
 * screenshots reads as one designed piece instead of one layout repeated.
 */

// ─── Colour ──────────────────────────────────────────────────────────────────

export const ROLES = ["bg", "bg2", "ink", "sub", "accent", "pop", "frame", "card", "onAccent"] as const;
export type Role = (typeof ROLES)[number];

/**
 * - `bg` / `bg2`: canvas colour and its gradient partner
 * - `ink` / `sub`: headline and subheading text
 * - `accent`: the main brand colour (blobs, glows, highlights)
 * - `pop`: a second accent for small details (underlines, sparkles, badges)
 * - `frame`: device body or outline
 * - `card`: surfaces such as quote cards and sketched device bodies
 * - `onAccent`: text placed on `accent`
 */
export type Palette = Record<Role, string>;

/** Fills in the roles a colourway leaves out. */
export function palette(p: Pick<Palette, "bg" | "ink" | "accent"> & Partial<Palette>): Palette {
  const dark = isDark(p.bg);
  return {
    bg2: p.bg,
    sub: mix(p.ink, p.bg, 0.28),
    pop: p.accent,
    frame: p.ink,
    card: dark ? mix(p.bg, "#ffffff", 0.1) : "#ffffff",
    onAccent: readableOn(p.accent),
    ...p,
  };
}

// ─── Type ────────────────────────────────────────────────────────────────────

/** How `*emphasised*` words are marked. */
export type Mark = "none" | "underline" | "highlight" | "box" | "pill" | "circle";

export interface TypeSpec {
  /** Sizes are px on a 1290px-wide canvas, scaled to the real output. */
  headline: { font: FontId; weight: number; size: number; leading: number; tracking?: number; upper?: boolean };
  em: { font?: FontId; weight?: number; italic?: boolean; scale?: number; color?: Role; mark?: Mark; markColor?: Role };
  sub: { font: FontId; weight: number; size: number; leading?: number; tracking?: number; color?: Role };
  kicker: { font: FontId; weight: number; size: number; look: "caps" | "pill" | "hand" | "code" | "tag"; color?: Role };
}

// ─── Composition ─────────────────────────────────────────────────────────────

export const LAYOUTS = ["stack", "hero", "float", "duo", "full", "statement"] as const;
/**
 * - `stack`: caption, then a large device running off the edge
 * - `hero`: an oversized tilted device with the caption tucked in a corner
 * - `float`: the whole device, with room around it
 * - `duo`: two devices; the second shows another screen (`with`)
 * - `full`: the screenshot fills the canvas, caption over a scrim
 * - `statement`: type only, for a claim, rating or quote
 */
export type LayoutId = (typeof LAYOUTS)[number];

export const FRAMES = ["real", "clay", "outline", "sketch", "card"] as const;
/**
 * - `real`: a dark metal phone
 * - `clay`: a matte single-colour device
 * - `outline`: a crisp line drawing
 * - `sketch`: a wobbly marker outline
 * - `card`: no device, the screenshot as a rounded card
 */
export type FrameStyle = (typeof FRAMES)[number];

export const SHADOWS = ["soft", "hard", "glow", "none"] as const;
export type ShadowStyle = (typeof SHADOWS)[number];

export type Align = "left" | "center" | "right";

/** Everything about one screenshot's look that a config can override. */
export interface ShotStyle {
  layout: LayoutId;
  /** Caption above or below the device. On wide canvases: left or right of it. */
  text: "top" | "bottom";
  align: Align;
  /** Degrees clockwise. `hero` picks its own when this is 0. */
  tilt: number;
  /** Device size, % of the layout's own size. */
  scale: number;
  /** Nudge the device, % of the canvas width / height. */
  shiftX: number;
  shiftY: number;
  frame: FrameStyle;
  shadow: ShadowStyle;
  /** Caption sizes, % of the theme's. */
  headlineSize: number;
  subSize: number;
  /** Amount of decoration, 0–100. 0 leaves only the background colour. */
  decor: number;
  /** `null` uses the device's default. */
  orientation: Orientation | null;
}

export const DEFAULT_STYLE: ShotStyle = {
  layout: "stack",
  text: "top",
  align: "center",
  tilt: 0,
  scale: 100,
  shiftX: 0,
  shiftY: 0,
  frame: "real",
  shadow: "soft",
  headlineSize: 100,
  subSize: 100,
  decor: 100,
  orientation: null,
};

// ─── Decoration ──────────────────────────────────────────────────────────────

export type DoodleShape = "sparkle" | "cross" | "plus" | "dot" | "ring" | "star" | "squiggle" | "shine";

export type Layer =
  /** `bg` to `bg2`; angle in CSS degrees (180 = top to bottom). */
  | { kind: "gradient"; angle: number }
  /** Several soft pools of colour blended together. */
  | { kind: "mesh"; colors: Role[]; strength: number }
  /** One soft pool of light. */
  | { kind: "glow"; color: Role; at: "text" | "device" | "top" | "bottom"; strength: number; size?: number }
  | { kind: "rings"; color: Role; alpha: number; at: "device" | "corner"; count: number; width?: number }
  | { kind: "dots"; color: Role; alpha: number; gap: number; size: number }
  | { kind: "grid"; color: Role; alpha: number; gap: number }
  | { kind: "rays"; color: Role; alpha: number; count: number }
  /** Organic shapes. `edges` places them across the seams between screenshots, so a set reads as one strip. */
  | { kind: "blobs"; color: Role; texture: "crayon" | "flat" | "soft"; size: number; place: "edges" | "device"; alpha?: number }
  /** A line that runs through the whole set. `y` and `amp` are fractions of the height. */
  | { kind: "ribbon"; color: Role; width: number; y: number; amp: number; hand?: boolean; alpha?: number; dash?: boolean }
  | { kind: "doodles"; shapes: DoodleShape[]; colors: Role[]; count: number; size: number }
  /** Paper grain, 0–1. */
  | { kind: "grain"; amount: number }
  /** A hairline and the screenshot's number, e.g. "01". */
  | { kind: "index"; color: Role; font: FontId; weight: number }
  /** Registration marks in the corners. */
  | { kind: "corners"; color: Role; alpha: number }
  /** A solid border around the canvas. */
  | { kind: "border"; color: Role; width: number };

// ─── Theme ───────────────────────────────────────────────────────────────────

export interface Theme {
  id: string;
  label: string;
  /** One line for `appshots themes` and the gallery. */
  blurb: string;
  /** Named colour schemes; the first is the default. Each is cycled across the set, one palette per screenshot. */
  colorways: Record<string, Palette[]>;
  type: TypeSpec;
  /** Defaults for every screenshot. */
  style: Partial<ShotStyle>;
  /** Per-screenshot compositions, cycled by position. */
  layouts: Partial<ShotStyle>[];
  /** Drawn behind the device, in order. */
  background: Layer[];
  /** Device details the frame style needs. */
  device?: { strokeWidth?: number; body?: Role; tone?: "dark" | "light" };
  badge: "burst" | "circle" | "pill";
}

const paperGrain: Layer = { kind: "grain", amount: 0.34 };

export const THEMES: Theme[] = [
  {
    id: "marker",
    label: "Marker",
    blurb: "Hand-drawn outlines, crayon blobs and an underlined punchline on paper.",
    colorways: {
      cobalt: [palette({ bg: "#f1eee6", ink: "#2238d9", accent: "#f2571b", pop: "#f0379a", card: "#fbfaf7" })],
      forest: [palette({ bg: "#f2eee1", ink: "#18563a", accent: "#f2b233", pop: "#ef5a45", card: "#fcfbf6" })],
      ink: [palette({ bg: "#f4f1ea", ink: "#17171c", accent: "#ffd02e", pop: "#ff4f87", card: "#ffffff" })],
      midnight: [palette({ bg: "#14152b", ink: "#f6f0e4", accent: "#6d5cff", pop: "#ffc24b", card: "#22244a" })],
    },
    type: {
      headline: { font: "grotesk", weight: 700, size: 96, leading: 1.02, tracking: -0.025 },
      em: { weight: 800, scale: 1.72, mark: "underline", markColor: "pop" },
      sub: { font: "grotesk", weight: 500, size: 44, leading: 1.25 },
      kicker: { font: "hand", weight: 700, size: 58, look: "hand", color: "pop" },
    },
    style: { frame: "sketch", shadow: "none", align: "left" },
    layouts: [
      { layout: "hero", text: "bottom", align: "left" },
      { layout: "stack", text: "top", align: "right" },
      { layout: "stack", text: "top", align: "left", tilt: -5 },
      { layout: "stack", text: "top", align: "left", tilt: 6 },
      { layout: "stack", text: "bottom", align: "center" },
      { layout: "stack", text: "top", align: "right", tilt: -4 },
    ],
    background: [
      { kind: "rings", color: "ink", alpha: 0.34, at: "device", count: 7 },
      { kind: "blobs", color: "accent", texture: "crayon", size: 0.5, place: "edges" },
      { kind: "ribbon", color: "ink", width: 0.011, y: 0.93, amp: 0.035, hand: true },
      { kind: "doodles", shapes: ["cross", "sparkle", "cross", "shine"], colors: ["pop", "ink"], count: 5, size: 0.028 },
      paperGrain,
    ],
    badge: "burst",
  },
  {
    id: "editorial",
    label: "Editorial",
    blurb: "Black on white, a light serif against a heavy sans, line-drawn devices.",
    colorways: {
      paper: [palette({ bg: "#ffffff", ink: "#0b0b0c", sub: "#3f3f46", accent: "#0b0b0c", card: "#f4f4f2" })],
      ivory: [palette({ bg: "#f5f0e6", ink: "#1c1917", sub: "#57534e", accent: "#b4530b", card: "#fffdf8" })],
      noir: [palette({ bg: "#0b0b0c", ink: "#faf9f5", sub: "#a8a8ad", accent: "#faf9f5", card: "#1a1a1d" })],
    },
    type: {
      headline: { font: "serif", weight: 400, size: 132, leading: 1.02, tracking: -0.015 },
      em: { font: "display", weight: 800, scale: 0.86 },
      sub: { font: "sans", weight: 500, size: 40, leading: 1.35 },
      kicker: { font: "hand", weight: 600, size: 60, look: "hand", color: "ink" },
    },
    style: { frame: "outline", shadow: "none", align: "center" },
    layouts: [
      { layout: "float", text: "top" },
      { layout: "stack", text: "top" },
      { layout: "stack", text: "top", scale: 112 },
      { layout: "stack", text: "bottom" },
      { layout: "float", text: "top" },
    ],
    background: [{ kind: "grain", amount: 0.18 }],
    device: { strokeWidth: 0.011, body: "bg" },
    badge: "circle",
  },
  {
    id: "bubbly",
    label: "Bubbly",
    blurb: "Soft colour, rounded type and a line that threads through the whole set.",
    colorways: {
      sky: [palette({ bg: "#cfe6fb", bg2: "#eaf5ff", ink: "#1b2559", accent: "#7a4dff", pop: "#ff5a5f", frame: "#1b2559" })],
      peach: [palette({ bg: "#ffdcc9", bg2: "#fff1e6", ink: "#4a1d24", accent: "#ff6f4d", pop: "#7a4dff", frame: "#4a1d24" })],
      mint: [palette({ bg: "#cdf3de", bg2: "#ecfbf2", ink: "#0f3d2e", accent: "#10b981", pop: "#ff8a3d", frame: "#0f3d2e" })],
      lemon: [palette({ bg: "#ffe98a", bg2: "#fff7cf", ink: "#3b2a05", accent: "#ff7a1a", pop: "#2f6bff", frame: "#3b2a05" })],
    },
    type: {
      headline: { font: "rounded", weight: 500, size: 108, leading: 1.06, tracking: -0.01 },
      em: { weight: 700 },
      sub: { font: "rounded", weight: 500, size: 44, leading: 1.25 },
      kicker: { font: "rounded", weight: 600, size: 40, look: "pill", color: "accent" },
    },
    style: { frame: "clay", shadow: "soft", align: "center" },
    layouts: [
      { layout: "stack", text: "top", tilt: -4 },
      { layout: "stack", text: "top" },
      { layout: "stack", text: "top", tilt: 4 },
      { layout: "stack", text: "bottom" },
      { layout: "float", text: "top" },
    ],
    background: [
      { kind: "gradient", angle: 180 },
      { kind: "blobs", color: "bg2", texture: "flat", size: 0.42, place: "edges", alpha: 0.9 },
      { kind: "ribbon", color: "ink", width: 0.008, y: 0.6, amp: 0.07 },
      { kind: "doodles", shapes: ["star", "plus", "dot", "ring"], colors: ["accent", "pop"], count: 5, size: 0.026 },
    ],
    badge: "circle",
  },
  {
    id: "night-glow",
    label: "Night Glow",
    blurb: "Near-black with a pool of coloured light behind each caption.",
    colorways: {
      aurora: ["#6c63ff", "#e07a5f", "#ff6b35", "#7d9e7e", "#6b8e9f", "#d4a373"].map((accent) =>
        palette({ bg: "#0e0e20", bg2: "#08080f", ink: "#ffffff", sub: "#c9c9d6", accent, pop: mix(accent, "#ffffff", 0.45) }),
      ),
      violet: [palette({ bg: "#0f0c24", bg2: "#07060f", ink: "#ffffff", sub: "#c8c4dc", accent: "#7c5cff", pop: "#c4b5fd" })],
      ember: [palette({ bg: "#170d0a", bg2: "#090605", ink: "#fff7f0", sub: "#d9c7bb", accent: "#ff6a2b", pop: "#ffc59e" })],
      emerald: [palette({ bg: "#07140f", bg2: "#040806", ink: "#f2fff8", sub: "#b7cfc3", accent: "#19c37d", pop: "#9ff0cb" })],
    },
    type: {
      headline: { font: "display", weight: 800, size: 108, leading: 1.06, tracking: -0.02 },
      em: { color: "pop" },
      sub: { font: "sans", weight: 500, size: 44, leading: 1.3 },
      kicker: { font: "sans", weight: 700, size: 30, look: "caps", color: "pop" },
    },
    style: { frame: "real", shadow: "soft", align: "center" },
    layouts: [
      { layout: "stack", text: "top" },
      { layout: "stack", text: "top" },
      { layout: "stack", text: "top", scale: 118 },
      { layout: "stack", text: "bottom" },
      { layout: "stack", text: "top" },
    ],
    background: [
      { kind: "gradient", angle: 180 },
      { kind: "glow", color: "accent", at: "text", strength: 0.62 },
      { kind: "glow", color: "accent", at: "bottom", strength: 0.22, size: 0.9 },
      { kind: "grain", amount: 0.22 },
    ],
    badge: "pill",
  },
  {
    id: "aurora",
    label: "Aurora",
    blurb: "A grainy mesh gradient, bold sans with a serif italic for the key words.",
    colorways: {
      dusk: [palette({ bg: "#2a1b6b", bg2: "#ff7a59", ink: "#ffffff", sub: "#efe6ff", accent: "#ff4fa3", pop: "#ffd166", frame: "#111118" })],
      ocean: [palette({ bg: "#062a4f", bg2: "#19c6c2", ink: "#ffffff", sub: "#dff7ff", accent: "#2f7bff", pop: "#9dfcd3", frame: "#111118" })],
      peach: [palette({ bg: "#ffe2d1", bg2: "#ffc4dd", ink: "#2b1433", sub: "#5b3d63", accent: "#ff8a5c", pop: "#b59cff", frame: "#1c1420" })],
      lime: [palette({ bg: "#0f2a1d", bg2: "#c6f432", ink: "#ffffff", sub: "#e3f5d7", accent: "#19a974", pop: "#f4ff9c", frame: "#101410" })],
    },
    type: {
      headline: { font: "display", weight: 800, size: 110, leading: 1.04, tracking: -0.025 },
      em: { font: "serif", weight: 400, italic: true, scale: 1.14 },
      sub: { font: "sans", weight: 500, size: 44, leading: 1.3 },
      kicker: { font: "sans", weight: 700, size: 30, look: "pill", color: "ink" },
    },
    style: { frame: "real", shadow: "soft", align: "center" },
    layouts: [
      { layout: "hero", text: "top", align: "left" },
      { layout: "stack", text: "top" },
      { layout: "stack", text: "top", tilt: -5 },
      { layout: "stack", text: "bottom" },
      { layout: "stack", text: "top", tilt: 5 },
    ],
    background: [
      { kind: "mesh", colors: ["bg2", "accent", "pop", "bg"], strength: 0.9 },
      { kind: "grain", amount: 0.6 },
    ],
    badge: "pill",
  },
  {
    id: "brutal",
    label: "Brutal",
    blurb: "Flat colour, thick black outlines, hard shadows and boxed keywords.",
    colorways: {
      acid: [
        palette({ bg: "#f3efe4", ink: "#111111", accent: "#c8f52f", pop: "#ff4d97", frame: "#111111" }),
        palette({ bg: "#c8f52f", ink: "#111111", accent: "#ffffff", pop: "#ff4d97", frame: "#111111" }),
        palette({ bg: "#ff8fcf", ink: "#111111", accent: "#fff14d", pop: "#ffffff", frame: "#111111" }),
      ],
      sun: [
        palette({ bg: "#ffd23f", ink: "#111111", accent: "#ffffff", pop: "#3557ff", frame: "#111111" }),
        palette({ bg: "#f3efe4", ink: "#111111", accent: "#ffd23f", pop: "#3557ff", frame: "#111111" }),
        palette({ bg: "#3557ff", ink: "#ffffff", sub: "#e3e8ff", accent: "#ffd23f", pop: "#ffffff", frame: "#111111" }),
      ],
      mono: [
        palette({ bg: "#f4f4f0", ink: "#111111", accent: "#111111", pop: "#ff4a1c", frame: "#111111" }),
        palette({ bg: "#111111", ink: "#f4f4f0", accent: "#f4f4f0", pop: "#ff4a1c", frame: "#f4f4f0", card: "#1d1d1d" }),
      ],
    },
    type: {
      headline: { font: "tech", weight: 700, size: 112, leading: 1.08, tracking: -0.03 },
      em: { mark: "box", markColor: "accent" },
      sub: { font: "tech", weight: 500, size: 42, leading: 1.3 },
      kicker: { font: "mono", weight: 700, size: 30, look: "tag", color: "ink" },
    },
    style: { frame: "outline", shadow: "hard", align: "left" },
    layouts: [
      { layout: "stack", text: "top", tilt: -3 },
      { layout: "stack", text: "top", tilt: 3 },
      { layout: "stack", text: "top" },
      { layout: "stack", text: "bottom", tilt: -3 },
    ],
    background: [
      { kind: "dots", color: "ink", alpha: 0.16, gap: 0.045, size: 0.0045 },
      { kind: "doodles", shapes: ["star", "sparkle", "ring"], colors: ["pop", "ink"], count: 3, size: 0.04 },
    ],
    device: { strokeWidth: 0.02, body: "frame" },
    badge: "burst",
  },
  {
    id: "soft-daylight",
    label: "Soft Daylight",
    blurb: "A pale wash with a tinted glow behind the device. Quiet and clean.",
    colorways: {
      lavender: ["#f26b1c", "#6e4af5", "#1fa363", "#ffc23d", "#2e8cf0"].map((accent) =>
        palette({ bg: "#e6e6ff", bg2: "#ffebdb", ink: "#17171c", sub: "#4b4b57", accent, frame: "#17171c" }),
      ),
      sand: [palette({ bg: "#f6efe4", bg2: "#fbe3d0", ink: "#2a1f17", sub: "#6b5a4d", accent: "#e8784a", frame: "#2a1f17" })],
      sage: [palette({ bg: "#e7f0e6", bg2: "#f6f3e1", ink: "#16241b", sub: "#4d5f53", accent: "#3f9b6c", frame: "#16241b" })],
      sky: [palette({ bg: "#e2eefc", bg2: "#f2e9ff", ink: "#111a2e", sub: "#48546b", accent: "#3b82f6", frame: "#111a2e" })],
    },
    type: {
      headline: { font: "sans", weight: 700, size: 100, leading: 1.08, tracking: -0.025 },
      em: { color: "accent" },
      sub: { font: "sans", weight: 500, size: 42, leading: 1.32 },
      kicker: { font: "sans", weight: 700, size: 28, look: "caps", color: "accent" },
    },
    style: { frame: "real", shadow: "soft", align: "center" },
    layouts: [
      { layout: "float", text: "top" },
      { layout: "stack", text: "top" },
      { layout: "float", text: "bottom" },
      { layout: "stack", text: "top", scale: 115 },
    ],
    background: [
      { kind: "gradient", angle: 135 },
      { kind: "glow", color: "accent", at: "device", strength: 0.42 },
      { kind: "grain", amount: 0.15 },
    ],
    badge: "pill",
  },
  {
    id: "swiss",
    label: "Swiss",
    blurb: "Huge tight type on a strict left edge, numbered, no ornament.",
    colorways: {
      white: [palette({ bg: "#f6f6f3", ink: "#0d0d0d", sub: "#55555a", accent: "#e4281b", frame: "#0d0d0d" })],
      red: [palette({ bg: "#e4281b", ink: "#ffffff", sub: "#ffe1dd", accent: "#0d0d0d", frame: "#0d0d0d", card: "#ffffff" })],
      black: [palette({ bg: "#0d0d0d", ink: "#f6f6f3", sub: "#a3a3a8", accent: "#ffd400", frame: "#2a2a2d" })],
      blue: [palette({ bg: "#1437e0", ink: "#ffffff", sub: "#dbe2ff", accent: "#ffd400", frame: "#0d0d0d", card: "#ffffff" })],
    },
    type: {
      headline: { font: "sans", weight: 800, size: 124, leading: 0.98, tracking: -0.045 },
      em: { color: "accent" },
      sub: { font: "sans", weight: 500, size: 40, leading: 1.3, tracking: -0.01 },
      kicker: { font: "mono", weight: 500, size: 28, look: "caps", color: "sub" },
    },
    style: { frame: "card", shadow: "soft", align: "left" },
    layouts: [
      { layout: "stack", text: "top" },
      { layout: "stack", text: "bottom" },
      { layout: "stack", text: "top" },
      { layout: "float", text: "top" },
    ],
    background: [{ kind: "index", color: "ink", font: "mono", weight: 500 }],
    badge: "circle",
  },
  {
    id: "terminal",
    label: "Terminal",
    blurb: "A dark grid, monospace type and a glowing wireframe. For developer tools.",
    colorways: {
      phosphor: [palette({ bg: "#07110c", bg2: "#040806", ink: "#e9fff3", sub: "#8fb5a0", accent: "#3dffa2", pop: "#3dffa2", frame: "#3dffa2", card: "#0c1a13" })],
      blueprint: [palette({ bg: "#0f3fd6", bg2: "#0a2ea3", ink: "#ffffff", sub: "#c9d6ff", accent: "#ffffff", pop: "#ffe14d", frame: "#ffffff", card: "#0b34b8" })],
      amber: [palette({ bg: "#140e05", bg2: "#090602", ink: "#fff4dc", sub: "#c9ad7a", accent: "#ffb020", pop: "#ffb020", frame: "#ffb020", card: "#1f1608" })],
      mono: [palette({ bg: "#0c0c0d", bg2: "#060606", ink: "#f5f5f5", sub: "#9a9aa0", accent: "#f5f5f5", pop: "#ff5c39", frame: "#f5f5f5", card: "#161618" })],
    },
    type: {
      headline: { font: "mono", weight: 800, size: 88, leading: 1.14, tracking: -0.03 },
      em: { color: "accent" },
      sub: { font: "mono", weight: 500, size: 36, leading: 1.4 },
      kicker: { font: "mono", weight: 500, size: 30, look: "code", color: "accent" },
    },
    style: { frame: "outline", shadow: "glow", align: "left" },
    layouts: [
      { layout: "stack", text: "top" },
      { layout: "stack", text: "top", scale: 116 },
      { layout: "stack", text: "top" },
      { layout: "stack", text: "bottom" },
    ],
    background: [
      { kind: "gradient", angle: 180 },
      { kind: "grid", color: "accent", alpha: 0.09, gap: 0.062 },
      { kind: "glow", color: "accent", at: "device", strength: 0.16 },
      { kind: "corners", color: "accent", alpha: 0.7 },
    ],
    device: { strokeWidth: 0.008, body: "card" },
    badge: "pill",
  },
  {
    id: "pop",
    label: "Pop",
    blurb: "One hue, alternating bold and pale panels, a matching clay device.",
    colorways: {
      violet: [
        palette({ bg: "#6d3df5", bg2: "#8f6bff", ink: "#ffffff", sub: "#ece6ff", accent: "#ffd84d", frame: "#1b1140" }),
        palette({ bg: "#f3eeff", bg2: "#e3d8ff", ink: "#1b1140", sub: "#4c3f7a", accent: "#6d3df5", frame: "#6d3df5" }),
      ],
      emerald: [
        palette({ bg: "#0c9b6a", bg2: "#2cc48d", ink: "#ffffff", sub: "#e0fff3", accent: "#ffe45c", frame: "#063b29" }),
        palette({ bg: "#e9fbf2", bg2: "#d0f5e3", ink: "#063b29", sub: "#3a6b58", accent: "#0c9b6a", frame: "#0c9b6a" }),
      ],
      coral: [
        palette({ bg: "#ff5a45", bg2: "#ff8a6b", ink: "#ffffff", sub: "#ffe9e4", accent: "#ffe45c", frame: "#4a120a" }),
        palette({ bg: "#fff0eb", bg2: "#ffdcd2", ink: "#4a120a", sub: "#7d4038", accent: "#ff5a45", frame: "#ff5a45" }),
      ],
      blue: [
        palette({ bg: "#1f5bff", bg2: "#4d8dff", ink: "#ffffff", sub: "#e3ecff", accent: "#ffe45c", frame: "#0b1d4d" }),
        palette({ bg: "#ecf2ff", bg2: "#d6e3ff", ink: "#0b1d4d", sub: "#3f5286", accent: "#1f5bff", frame: "#1f5bff" }),
      ],
    },
    type: {
      headline: { font: "display", weight: 800, size: 118, leading: 1.04, tracking: -0.03 },
      em: { mark: "highlight", markColor: "accent" },
      sub: { font: "display", weight: 500, size: 44, leading: 1.3 },
      kicker: { font: "display", weight: 700, size: 30, look: "pill", color: "accent" },
    },
    style: { frame: "clay", shadow: "soft", align: "center" },
    layouts: [
      { layout: "stack", text: "top" },
      { layout: "stack", text: "top", tilt: -4 },
      { layout: "stack", text: "top", scale: 116 },
      { layout: "stack", text: "bottom", tilt: 4 },
    ],
    background: [
      { kind: "gradient", angle: 180 },
      { kind: "blobs", color: "bg2", texture: "soft", size: 0.6, place: "device", alpha: 0.9 },
    ],
    badge: "circle",
  },
  {
    id: "retro",
    label: "Retro",
    blurb: "Sunburst rays, warm print colours, a fat soft serif and heavy grain.",
    colorways: {
      sunset: [palette({ bg: "#f4e3c1", bg2: "#efd2a0", ink: "#3b1f14", sub: "#6e4a37", accent: "#e2572b", pop: "#f2a93b", frame: "#3b1f14", card: "#fbf1dc" })],
      avocado: [palette({ bg: "#eee3c0", bg2: "#e0d29d", ink: "#2c3317", sub: "#5c6240", accent: "#7a8b2b", pop: "#d9622b", frame: "#2c3317", card: "#f8f1d8" })],
      plum: [palette({ bg: "#f3dfd3", bg2: "#ecc7b6", ink: "#3d1532", sub: "#6f4563", accent: "#b03a6b", pop: "#f2a93b", frame: "#3d1532", card: "#fbeee6" })],
      night: [palette({ bg: "#1d1730", bg2: "#2a2046", ink: "#f8e9c8", sub: "#c5b596", accent: "#ff7a45", pop: "#ffc857", frame: "#f8e9c8", card: "#2a2046" })],
    },
    type: {
      headline: { font: "soft", weight: 900, size: 116, leading: 1.0, tracking: -0.025 },
      em: { italic: true, color: "accent" },
      sub: { font: "soft", weight: 400, size: 44, leading: 1.28 },
      kicker: { font: "soft", weight: 600, size: 34, look: "caps", color: "accent" },
    },
    style: { frame: "clay", shadow: "hard", align: "center" },
    layouts: [
      { layout: "stack", text: "top" },
      { layout: "stack", text: "top", tilt: -4 },
      { layout: "stack", text: "top", tilt: 4 },
      { layout: "stack", text: "bottom" },
    ],
    background: [
      { kind: "rays", color: "bg2", alpha: 1, count: 14 },
      { kind: "blobs", color: "pop", texture: "crayon", size: 0.36, place: "device" },
      { kind: "grain", amount: 0.85 },
    ],
    badge: "burst",
  },
];

export const THEME_IDS = THEMES.map((t) => t.id);
export const DEFAULT_THEME = "marker";

/** Ids from appshots-cli 1.x that no longer exist, and the theme closest to each. */
const RENAMED: Record<string, string> = {
  "violet-lilac": "pop",
  "midnight-launch": "night-glow",
  "ocean-calm": "aurora",
  "sunset-energy": "bubbly",
  "forest-fresh": "soft-daylight",
  "paper-minimal": "swiss",
  "slate-editorial": "editorial",
  "grape-bold": "pop",
  "blush-playful": "bubbly",
};

export function getTheme(id: string | undefined): Theme | undefined {
  if (!id) return undefined;
  return THEMES.find((t) => t.id === id) ?? THEMES.find((t) => t.id === RENAMED[id]);
}

/** The palette a theme gives the screenshot at `index`. Unknown colourway names fall back to the default. */
export function themePalette(theme: Theme, colorway: string | undefined, index: number): Palette {
  const list = (colorway && theme.colorways[colorway]) || Object.values(theme.colorways)[0];
  return list[index % list.length];
}
