import { DEVICE_SPECS, getDevice, outputSize, type DeviceSpec } from "./devices";
import { contrast, isHex, mix, readableOn } from "./render/color";
import { hashSeed } from "./render/random";
import type { Design, Scene, Sticker } from "./render/scene";
import { plainText } from "./render/text";
import {
  DEFAULT_STYLE,
  DEFAULT_THEME,
  FRAMES,
  LAYOUTS,
  ROLES,
  SHADOWS,
  THEMES,
  getTheme,
  themePalette,
  type Palette,
  type ShotStyle,
  type Theme,
} from "./themes";

/**
 * The `appshots.json` model, shared by the CLI, the web studio and the agent
 * skill: what a config may contain, how it is checked, and how one
 * screenshot's design is resolved from it.
 */

export const CONFIG_VERSION = "2.0.0";
export const SCHEMA_URL = "https://appshots.portfolio.ltd/schema.json";

// ─── Shape ───────────────────────────────────────────────────────────────────

export interface StickerConfig {
  /** Image path, relative to the config file. PNG, JPEG, WebP or SVG. */
  src: string;
  /** Centre, % of the canvas. Default 50, 50. */
  x?: number;
  y?: number;
  /** Width, % of the canvas width. Default 25. */
  size?: number;
  rotate?: number;
}

/** Caption text that a locale can replace. */
export interface ShotCopy {
  /** `*Asterisks*` emphasise words; `\n` starts a new line. */
  headline?: string;
  subheading?: string;
  /** A short label above the headline. */
  kicker?: string;
  /** A sticker on the device's corner, e.g. "Ages 3–8". */
  badge?: string;
  /** Text between two laurel branches, e.g. "Loved by\n2M parents". */
  laurel?: string;
  /** A testimonial card over the device. */
  quote?: string | { text: string; by?: string };
}

/** One screen of the app, captioned once and rendered for every device. */
export interface ShotConfig extends ShotCopy, Partial<ShotStyle> {
  /** Fills `{key}` in each device's file pattern, and names the output file. */
  key: string;
  /** Five stars, with an optional score and label. */
  rating?: number | { stars: number; label?: string };
  /** Show the app icon and name above the caption. */
  logo?: boolean;
  /** `duo` layout: the key of the screenshot on the second device. Default: the next one. */
  with?: string;
  /** Colour overrides for this screenshot only. */
  colors?: Partial<Palette>;
  stickers?: StickerConfig[];
}

export interface DeviceConfig {
  /** Path to the raw captures, relative to the config file, with `{key}` for the shot key and optionally `{locale}`. */
  files: string;
  /** Style changes for this device only. */
  style?: Partial<ShotStyle>;
  /** Caption overrides for single-image devices such as the Play feature graphic. */
  headline?: string;
  subheading?: string;
}

export interface AppShotsConfig {
  $schema?: string;
  /** Output folder, relative to the config file. Default: "appshots-out". */
  out?: string;
  app?: {
    name?: string;
    /** App icon path, relative to the config file. Used by `logo`. */
    icon?: string;
  };
  /** Theme id from `appshots themes`. */
  theme?: string;
  /** One of the theme's named colour schemes. */
  palette?: string;
  /** Colour overrides on top of the palette, e.g. your brand colour as `accent`. */
  colors?: Partial<Palette>;
  /** Style changes applied to every screenshot, on top of the theme. */
  style?: Partial<ShotStyle>;
  /** Changes every seeded detail (blob shapes, where sparkles land). Any integer. */
  seed?: number;
  /** Device id (from `appshots devices`) → file pattern or device settings. */
  devices: Record<string, string | DeviceConfig>;
  shots: ShotConfig[];
  /** The language the captions under `shots` are written in. Default "en-US". */
  locale?: string;
  /** Translated captions: locale → shot key → text. */
  locales?: Record<string, Record<string, ShotCopy>>;
}

const STYLE_KEYS = Object.keys(DEFAULT_STYLE) as (keyof ShotStyle)[];
const COPY_KEYS = ["headline", "subheading", "kicker", "badge", "laurel", "quote"] as const;
const SHOT_KEYS = new Set<string>(["key", ...COPY_KEYS, "rating", "logo", "with", "colors", "stickers", ...STYLE_KEYS]);
const TOP_KEYS = new Set(["$schema", "out", "app", "theme", "palette", "colors", "style", "seed", "devices", "shots", "locale", "locales", "template"]);

// ─── Validation ──────────────────────────────────────────────────────────────

const ENUMS: Partial<Record<keyof ShotStyle, readonly string[]>> = {
  layout: LAYOUTS,
  text: ["top", "bottom"],
  align: ["left", "center", "right"],
  frame: FRAMES,
  shadow: SHADOWS,
  orientation: ["portrait", "landscape"],
};

const RANGES: Partial<Record<keyof ShotStyle, [number, number]>> = {
  tilt: [-45, 45],
  scale: [40, 200],
  shiftX: [-100, 100],
  shiftY: [-100, 100],
  headlineSize: [40, 250],
  subSize: [40, 250],
  decor: [0, 100],
};

function isObject(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === "object" && !Array.isArray(v);
}

/** The known name closest to `name`, when it is close enough to be a typo. */
function closest(name: string, known: Iterable<string>): string | null {
  let best: string | null = null;
  let bestDistance = Infinity;
  for (const k of known) {
    const a = name.toLowerCase(), b = k.toLowerCase();
    const row = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      let prev = row[0];
      row[0] = i;
      for (let j = 1; j <= b.length; j++) {
        const next = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
        prev = row[j];
        row[j] = next;
      }
    }
    if (row[b.length] < bestDistance) {
      bestDistance = row[b.length];
      best = k;
    }
  }
  return best && bestDistance <= Math.max(2, Math.floor(name.length / 3)) ? best : null;
}

function unknownKey(key: string, where: string, known: Iterable<string>): string {
  const hint = closest(key, known);
  return `Unknown option "${key}" in ${where}.${hint ? ` Did you mean "${hint}"?` : ""}`;
}

function checkStyle(style: Record<string, unknown>, where: string, errors: string[], allowed?: Set<string>) {
  for (const [k, v] of Object.entries(style)) {
    if (!STYLE_KEYS.includes(k as keyof ShotStyle)) {
      if (!allowed) errors.push(unknownKey(k, where, STYLE_KEYS));
      continue;
    }
    const key = k as keyof ShotStyle;
    const options = ENUMS[key];
    const range = RANGES[key];
    if (options) {
      if (!(key === "orientation" && v === null) && !options.includes(v as string)) {
        errors.push(`${where}.${k} must be one of: ${options.join(", ")}.`);
      }
    } else if (range) {
      if (typeof v !== "number" || !Number.isFinite(v) || v < range[0] || v > range[1]) {
        errors.push(`${where}.${k} must be a number from ${range[0]} to ${range[1]}.`);
      }
    }
  }
}

function checkColors(colors: unknown, where: string, errors: string[]) {
  if (colors === undefined) return;
  if (!isObject(colors)) {
    errors.push(`${where} must be an object of colours, e.g. { "accent": "#ff5a1f" }.`);
    return;
  }
  for (const [k, v] of Object.entries(colors)) {
    if (!(ROLES as readonly string[]).includes(k)) errors.push(unknownKey(k, where, ROLES));
    else if (!isHex(v)) errors.push(`${where}.${k} must be a hex colour such as "#ff5a1f".`);
  }
}

function checkCopy(copy: Record<string, unknown>, where: string, errors: string[]) {
  for (const k of ["headline", "subheading", "kicker", "badge", "laurel"] as const) {
    if (copy[k] !== undefined && typeof copy[k] !== "string") errors.push(`${where}.${k} must be text.`);
  }
  const q = copy.quote;
  if (q !== undefined && typeof q !== "string" && !(isObject(q) && typeof q.text === "string")) {
    errors.push(`${where}.quote must be text, or { "text": "…", "by": "…" }.`);
  }
}

/** Problems with a config, in plain words. Empty when it is valid. */
export function validateConfig(raw: unknown): string[] {
  const errors: string[] = [];
  if (!isObject(raw)) return ["The config must be a JSON object."];
  const c = raw as Partial<AppShotsConfig> & Record<string, unknown>;

  for (const k of Object.keys(c)) if (!TOP_KEYS.has(k)) errors.push(unknownKey(k, "the config", TOP_KEYS));

  if (c.template !== undefined && c.theme === undefined) {
    errors.push('"template" is now "theme". Rename the key, and run "appshots themes" to see the new looks.');
  }
  let theme: Theme | undefined;
  if (c.theme !== undefined) {
    theme = typeof c.theme === "string" ? getTheme(c.theme) : undefined;
    if (!theme) {
      const hint = typeof c.theme === "string" ? closest(c.theme, THEMES.map((t) => t.id)) : null;
      errors.push(`Unknown theme "${String(c.theme)}".${hint ? ` Did you mean "${hint}"?` : ""} Run "appshots themes" to list them.`);
    }
  }
  theme ??= getTheme(DEFAULT_THEME)!;
  if (c.palette !== undefined && !(typeof c.palette === "string" && theme.colorways[c.palette])) {
    errors.push(`The ${theme.id} theme has no palette "${String(c.palette)}". Its palettes: ${Object.keys(theme.colorways).join(", ")}.`);
  }
  checkColors(c.colors, "colors", errors);
  if (c.style !== undefined) {
    if (isObject(c.style)) checkStyle(c.style, "style", errors);
    else errors.push('"style" must be an object.');
  }
  if (c.seed !== undefined && !Number.isInteger(c.seed)) errors.push('"seed" must be a whole number.');
  if (c.app !== undefined && !isObject(c.app)) errors.push('"app" must be an object, e.g. { "name": "Notchday", "icon": "icon.png" }.');

  if (!isObject(c.devices) || Object.keys(c.devices).length === 0) {
    errors.push('"devices" must map at least one device id to a file pattern, e.g. { "ios-iphone-6.9": "raw/{key}.png" }.');
  } else {
    for (const [id, d] of Object.entries(c.devices)) {
      if (!getDevice(id)) {
        const hint = closest(id, DEVICE_SPECS.map((s) => s.id));
        errors.push(`Unknown device "${id}".${hint ? ` Did you mean "${hint}"?` : ""} Run "appshots devices" to list them.`);
      }
      const files = typeof d === "string" ? d : isObject(d) ? d.files : undefined;
      if (typeof files !== "string" || !files) errors.push(`Device "${id}" needs a file pattern, e.g. "raw/phone-{key}.png".`);
      if (isObject(d) && d.style !== undefined) {
        if (isObject(d.style)) checkStyle(d.style, `devices.${id}.style`, errors);
        else errors.push(`devices.${id}.style must be an object.`);
      }
    }
  }

  const keys = new Set<string>();
  if (!Array.isArray(c.shots) || c.shots.length === 0) {
    errors.push('"shots" must list at least one screenshot.');
  } else {
    c.shots.forEach((s: unknown, i) => {
      const where = `shots[${i}]`;
      if (!isObject(s)) {
        errors.push(`${where} must be an object.`);
        return;
      }
      if (typeof s.key !== "string" || !s.key) errors.push(`${where} needs a "key".`);
      else if (keys.has(s.key)) errors.push(`${where} repeats the key "${s.key}".`);
      else keys.add(s.key);
      for (const k of Object.keys(s)) if (!SHOT_KEYS.has(k)) errors.push(unknownKey(k, where, SHOT_KEYS));
      checkStyle(s, where, errors, SHOT_KEYS);
      checkCopy(s, where, errors);
      checkColors(s.colors, `${where}.colors`, errors);
      const r = s.rating;
      const stars = typeof r === "number" ? r : isObject(r) ? r.stars : undefined;
      if (r !== undefined && (typeof stars !== "number" || stars < 0 || stars > 5)) {
        errors.push(`${where}.rating must be a number from 0 to 5, or { "stars": 4.8, "label": "12K ratings" }.`);
      }
      if (s.stickers !== undefined) {
        if (!Array.isArray(s.stickers) || s.stickers.some((x) => !isObject(x) || typeof x.src !== "string")) {
          errors.push(`${where}.stickers must be a list of { "src": "image.png", "x": 50, "y": 50, "size": 25 }.`);
        }
      }
    });
    c.shots.forEach((s: unknown, i) => {
      if (isObject(s) && s.with !== undefined && !(typeof s.with === "string" && keys.has(s.with))) {
        errors.push(`shots[${i}].with must be the key of another screenshot.`);
      }
    });
  }

  if (c.locale !== undefined && (typeof c.locale !== "string" || !c.locale.trim())) errors.push('"locale" must be a locale code such as "en-US".');
  if (c.locales !== undefined) {
    if (!isObject(c.locales)) errors.push('"locales" must map a locale to translated captions.');
    else {
      for (const [locale, table] of Object.entries(c.locales)) {
        if (!isObject(table)) {
          errors.push(`locales.${locale} must map shot keys to captions.`);
          continue;
        }
        for (const [key, copy] of Object.entries(table)) {
          if (keys.size && !keys.has(key)) errors.push(`locales.${locale} has captions for "${key}", which is not a shot key.`);
          if (isObject(copy)) checkCopy(copy, `locales.${locale}.${key}`, errors);
          else errors.push(`locales.${locale}.${key} must be an object with "headline" and so on.`);
        }
      }
    }
  }
  return errors;
}

// ─── Resolving a design ──────────────────────────────────────────────────────

/** Stores that want the raw app UI only get the screenshot and nothing else. */
export function isBare(spec: DeviceSpec): boolean {
  return Boolean(spec.uiOnly) || spec.frame === "watch";
}

/** Per-device defaults applied after the theme and before the config's own style. */
export function deviceDefaults(spec: DeviceSpec): Partial<ShotStyle> {
  if (spec.frame === "none") return { frame: "card" };
  // A 500px-tall banner: big type on the left, the phone running off the bottom.
  if (spec.id === "play-feature-graphic") return { layout: "stack", text: "top", align: "left", tilt: 0, scale: 100, headlineSize: 190, subSize: 190 };
  return {};
}

function pickStyle(source: object | undefined): Partial<ShotStyle> {
  if (!source) return {};
  const out: Record<string, unknown> = {};
  for (const k of STYLE_KEYS) {
    const v = (source as Record<string, unknown>)[k];
    if (v !== undefined) out[k] = v;
  }
  return out as Partial<ShotStyle>;
}

/** Applies colour overrides, re-deriving the roles that depend on the ones changed. */
export function overridePalette(base: Palette, ...overrides: (Partial<Palette> | undefined)[]): Palette {
  let p = base;
  for (const o of overrides) {
    if (!o) continue;
    const next = { ...p, ...o };
    if (o.bg && !o.bg2) next.bg2 = o.bg;
    if ((o.ink || o.bg) && !o.sub) next.sub = mix(next.ink, next.bg, 0.28);
    if (o.ink && !o.frame && p.frame === p.ink) next.frame = o.ink;
    if (o.accent && !o.onAccent) next.onAccent = readableOn(o.accent);
    if (o.accent && !o.pop && p.pop === p.accent) next.pop = o.accent;
    p = next;
  }
  return p;
}

export interface DesignAssets {
  hasIcon: boolean;
  /** Natural width / height of a sticker image; 0 when it could not be loaded. */
  stickerAspect: (src: string) => number;
}

export const stickerKey = (src: string) => `sticker:${src}`;

/** The complete design of screenshot `index` on `spec`. Assumes a valid config. */
export function resolveDesign(
  config: AppShotsConfig,
  spec: DeviceSpec,
  index: number,
  assets: DesignAssets = { hasIcon: false, stickerAspect: () => 0 },
  locale?: string,
): Design {
  const theme = getTheme(config.theme) ?? getTheme(DEFAULT_THEME)!;
  const shot = config.shots[index];
  const entry = config.devices[spec.id];
  const device: Partial<DeviceConfig> = typeof entry === "string" ? { files: entry } : entry ?? {};
  const single = spec.maxCount === 1;
  const copy: ShotCopy = { ...shot, ...(locale ? config.locales?.[locale]?.[shot.key] : undefined) };

  const style: ShotStyle = {
    ...DEFAULT_STYLE,
    ...theme.style,
    // A lone banner takes the theme's plain look, not whichever composition comes first in the set.
    ...(single ? {} : theme.layouts[index % theme.layouts.length]),
    ...deviceDefaults(spec),
    ...pickStyle(config.style),
    ...pickStyle(shot),
    ...pickStyle(device.style),
  };

  // Google Play allows no ratings, testimonials or awards in its images, so one config can serve both stores.
  const proof = spec.store !== "play-store";
  const rating = !proof || shot.rating === undefined ? null
    : typeof shot.rating === "number" ? { stars: shot.rating, label: "" }
    : { stars: shot.rating.stars, label: shot.rating.label ?? "" };
  const quote = !proof || copy.quote === undefined ? null
    : typeof copy.quote === "string" ? { text: copy.quote, by: "" }
    : { text: copy.quote.text, by: copy.quote.by ?? "" };

  const partnerIndex = shot.with ? config.shots.findIndex((s) => s.key === shot.with) : -1;
  const partner = partnerIndex >= 0 ? partnerIndex - index : index + 1 < config.shots.length ? 1 : -1;

  const stickers: Sticker[] = (shot.stickers ?? [])
    .map((s) => ({ src: stickerKey(s.src), x: s.x ?? 50, y: s.y ?? 50, size: s.size ?? 25, rotate: s.rotate ?? 0, aspect: assets.stickerAspect(s.src) }))
    .filter((s) => s.aspect > 0);

  return {
    ...style,
    theme,
    palette: overridePalette(themePalette(theme, config.palette, index), config.colors, shot.colors),
    headline: (single ? device.headline : undefined) ?? copy.headline ?? "",
    subheading: (single ? device.subheading : undefined) ?? copy.subheading ?? "",
    kicker: copy.kicker ?? "",
    badge: copy.badge ?? "",
    rating,
    laurel: proof ? copy.laurel ?? "" : "",
    quote,
    logo: shot.logo ?? false,
    appName: config.app?.name ?? "",
    hasIcon: assets.hasIcon,
    stickers,
    seed: hashSeed(config.seed ?? 1, theme.id),
    bare: isBare(spec),
    partner: config.shots.length > 1 ? partner : 0,
  };
}

// ─── Planning ────────────────────────────────────────────────────────────────

export interface RenderJob {
  spec: DeviceSpec;
  shot: ShotConfig;
  /** Position in the set, and the number of screenshots this device gets. */
  index: number;
  count: number;
  /** `undefined` for a config without locales. */
  locale?: string;
  /** Raw capture path, relative to the config file. */
  file: string;
  /** Output path, relative to the output folder, without an extension. */
  output: string;
  width: number;
  height: number;
}

export function devicePattern(config: AppShotsConfig, deviceId: string): string {
  const entry = config.devices[deviceId];
  return typeof entry === "string" ? entry : entry?.files ?? "";
}

export function capturePath(pattern: string, key: string, locale?: string): string {
  return pattern.replaceAll("{key}", key).replaceAll("{locale}", locale ?? "");
}

/** A shot key as a file name: no leading order number (the export adds its own), no path or shell characters. */
export function fileSlug(key: string): string {
  const base = key.replace(/^\d+[-_ .]*/, "") || key;
  return base.replace(/[^\p{L}\p{N}._-]+/gu, "-").replace(/^-+|-+$/g, "") || "shot";
}

export interface PlanOptions {
  devices?: string[];
  locales?: string[];
  shots?: string[];
}

/** Every image to render, in export order. Assumes a valid config. */
export const baseLocale = (config: AppShotsConfig) => config.locale ?? "en-US";

export function planJobs(config: AppShotsConfig, options: PlanOptions = {}): RenderJob[] {
  const jobs: RenderJob[] = [];
  const translated = Object.keys(config.locales ?? {});
  // With translations, the language the config is written in is one more locale, rendered first.
  const all = translated.length ? [baseLocale(config), ...translated.filter((l) => l !== baseLocale(config))] : [];
  const locales: (string | undefined)[] = all.length
    ? all.filter((l) => !options.locales?.length || options.locales.includes(l))
    : [undefined];

  for (const locale of locales) {
    for (const spec of DEVICE_SPECS) {
      if (!config.devices[spec.id] || (options.devices?.length && !options.devices.includes(spec.id))) continue;
      const pattern = devicePattern(config, spec.id);
      const shots = config.shots.slice(0, spec.maxCount);
      shots.forEach((shot, index) => {
        if (options.shots?.length && !options.shots.includes(shot.key)) return;
        const design = resolveDesign(config, spec, index, undefined, locale);
        const { width, height } = outputSize(spec, design.orientation ?? spec.defaultOrientation);
        const name = `${String(index + 1).padStart(2, "0")}-${fileSlug(shot.key)}`;
        jobs.push({
          spec, shot, index, count: shots.length, locale,
          file: capturePath(pattern, shot.key, locale),
          output: [locale, spec.store, spec.slug, name].filter(Boolean).join("/"),
          width, height,
        });
      });
    }
  }
  return jobs;
}

const SUPPLY_FOLDERS: Record<string, string> = {
  "play-phone": "phoneScreenshots",
  "play-tablet-7": "sevenInchScreenshots",
  "play-tablet-10": "tenInchScreenshots",
  "play-tv": "tvScreenshots",
  "play-wear": "wearScreenshots",
};

/**
 * Where fastlane expects a screenshot, relative to the `fastlane/` folder:
 * `deliver` reads `screenshots/<locale>/` and tells devices apart by pixel
 * size; `supply` reads one folder per device class under
 * `metadata/android/<locale>/images/`. Null for devices fastlane has no slot for.
 */
export function fastlanePath(job: RenderJob, ext: string, defaultLocale = "en-US"): string | null {
  const locale = job.locale ?? defaultLocale;
  const name = `${String(job.index + 1).padStart(2, "0")}_${fileSlug(job.shot.key)}`;
  if (job.spec.store === "app-store") return `screenshots/${locale}/${name}_${job.spec.slug}.${ext}`;
  const images = `metadata/android/${locale}/images`;
  if (job.spec.id === "play-feature-graphic") return `${images}/featureGraphic.${ext}`;
  const folder = SUPPLY_FOLDERS[job.spec.id];
  return folder ? `${images}/${folder}/${name}.${ext}` : null;
}

// ─── Store rules ─────────────────────────────────────────────────────────────

export interface Finding {
  /** `warn`: a store may reject this. `note`: worth knowing. */
  level: "warn" | "note";
  message: string;
}

/** Words Google Play asks developers to keep out of screenshots and feature graphics. */
const PLAY_STRONG = /(^|[^\p{L}])(best|#\s?1|no\.?\s?1|discount|sale|million downloads|download now|install now|play now|try now)(?=$|[^\p{L}])/iu;
const PLAY_EVERYDAY = /(^|[^\p{L}])(top|new|free)(?=$|[^\p{L}])/iu;
const APPLE_AWARDS = /app of the day|game of the day|editor'?s'? choice|apple design award/i;
const PRICE = /[$€£¥₹]\s?\d|\d\s?[$€£¥₹]|\d+\s?% off|https?:\/\/|www\.|©/i;
const OTHER_PLATFORM = /\bandroid\b|google play|play store/i;

function wordCount(text: string): number {
  return plainText(text).split(/\s+/).filter(Boolean).length;
}

function copyOf(shot: ShotCopy): string {
  const quote = typeof shot.quote === "string" ? shot.quote : shot.quote?.text ?? "";
  return [shot.headline, shot.subheading, shot.kicker, shot.badge, shot.laurel, quote].filter(Boolean).join(" · ");
}

/**
 * Checks a valid config against what the stores publish about screenshot
 * content, and against a few conventions that keep captions readable.
 *
 * Sources, checked 2026-12-17:
 *   Apple  https://developer.apple.com/app-store/review/guidelines/ (2.3.3, 2.3.7, 2.3.10)
 *          https://developer.apple.com/app-store/asset-best-practices/
 *   Google https://support.google.com/googleplay/android-developer/answer/9866151
 */
export function lintConfig(config: AppShotsConfig): Finding[] {
  const out: Finding[] = [];
  const specs = DEVICE_SPECS.filter((s) => config.devices[s.id]);
  const ios = specs.some((s) => s.store === "app-store");
  const play = specs.some((s) => s.store === "play-store" && !isBare(s));
  const n = config.shots.length;

  for (const spec of specs) {
    if (n < spec.minCount) {
      out.push({ level: "warn", message: `${spec.label}: ${n} screenshot${n === 1 ? "" : "s"}, and the store asks for at least ${spec.minCount}.` });
    }
    if (n > spec.maxCount && spec.maxCount > 1) {
      out.push({ level: "note", message: `${spec.label}: the store takes ${spec.maxCount} screenshots, so only the first ${spec.maxCount} are rendered.` });
    }
  }
  if (config.devices["play-phone"] && n >= 2 && n < 4) {
    out.push({ level: "note", message: "Google Play only recommends apps with 4 or more phone screenshots." });
  }
  if (ios && !config.devices["ios-iphone-6.9"] && !config.devices["ios-iphone-6.5"] && specs.some((s) => s.frame === "iphone")) {
    out.push({ level: "note", message: 'Add "ios-iphone-6.9": App Store Connect scales the other iPhone sizes from it.' });
  }

  const seen = new Map<string, string>();
  config.shots.forEach((shot, i) => {
    const where = `"${shot.key}"`;
    const text = copyOf(shot);
    const headline = shot.headline ?? "";

    if (!headline.trim() && shot.layout !== "full") {
      out.push({ level: "note", message: `${where} has no headline.` });
    } else {
      const words = wordCount(headline);
      if (words > 8) out.push({ level: "note", message: `${where}: the headline is ${words} words. At search-result size, 2 to 5 reads best.` });
      const same = seen.get(plainText(headline).toLowerCase());
      if (same) out.push({ level: "note", message: `${where} repeats the headline of ${same}.` });
      else seen.set(plainText(headline).toLowerCase(), where);
    }
    if (wordCount(shot.subheading ?? "") > 14) {
      out.push({ level: "note", message: `${where}: the subheading is long. One short line is easier to read at store size.` });
    }

    if (play) {
      const banned = PLAY_STRONG.exec(text) ?? PLAY_EVERYDAY.exec(text);
      if (banned) {
        // "New", "top" and "free" are also ordinary words ("Add a new habit"): worth a look, not a failure.
        const everyday = /^(new|top|free)$/i.test(banned[2]);
        out.push({
          level: everyday ? "note" : "warn",
          message: everyday
            ? `${where}: Google Play rejects "${banned[2]}" when it is used as a promotional claim. Fine if it describes the app.`
            : `${where}: Google Play asks for no ranking, price or call-to-action words in screenshots ("${banned[2]}").`,
        });
      }
      if (shot.rating !== undefined || shot.quote !== undefined || shot.laurel) {
        out.push({ level: "note", message: `${where}: Google Play allows no ratings, testimonials or awards in screenshots, so its rating, quote and laurel are left out of the Play images.` });
      }
    }
    if (ios) {
      if (APPLE_AWARDS.test(text)) {
        out.push({ level: "warn", message: `${where}: Apple asks developers not to show its own recognitions (App of the Day, Editors' Choice…) in screenshots.` });
      }
      if (PRICE.test(text)) out.push({ level: "warn", message: `${where}: Apple asks for no prices, discounts, URLs or © in screenshots.` });
      if (OTHER_PLATFORM.test(text)) out.push({ level: "warn", message: `${where}: App Store screenshots must not mention other platforms.` });
    }

    for (const spec of specs.slice(0, 1)) {
      const design = resolveDesign(config, spec, i);
      const ratio = contrast(design.palette.ink, design.palette.bg);
      if (ratio < 3 && design.layout !== "full" && design.theme.background.every((l) => l.kind !== "mesh")) {
        out.push({ level: "warn", message: `${where}: the headline colour is hard to read on this background (contrast ${ratio.toFixed(1)}:1; aim for 4.5:1).` });
      }
    }
  });

  const typeOnly = config.shots.filter((s, i) => resolveDesign(config, specs[0] ?? DEVICE_SPECS[0], i).layout === "statement").length;
  if (ios && typeOnly * 2 >= n && typeOnly > 0) {
    out.push({ level: "warn", message: "Apple approves a set only when more than half of its screenshots show the app in use. Fewer type-only screenshots, please." });
  }

  for (const [locale, table] of Object.entries(config.locales ?? {})) {
    const missing = config.shots.filter((s) => s.headline && !table[s.key]?.headline).map((s) => s.key);
    if (missing.length) out.push({ level: "note", message: `${locale}: no translated headline for ${missing.join(", ")}. The original is used.` });
  }
  return out;
}

/** Checks that need the laid-out screenshot. */
export function lintScene(scene: Scene, spec: DeviceSpec, design: Design): Finding[] {
  const out: Finding[] = [];
  // The banner has its own rules; these two are about screenshots.
  if (spec.maxCount === 1) return out;
  if (spec.store === "play-store" && scene.textBounds) {
    const share = (scene.textBounds.w * scene.textBounds.h) / (scene.width * scene.height);
    if (share > 0.2) {
      out.push({ level: "warn", message: `the caption covers ${Math.round(share * 100)}% of the image; Google Play asks for 20% at most.` });
    }
  }
  if (spec.store === "play-store" && scene.device && design.frame !== "card") {
    out.push({ level: "note", message: 'Google Play advises against device frames. Set "frame": "card" for this device to go frameless.' });
  }
  return out;
}

// ─── Starter config & JSON Schema ────────────────────────────────────────────

export const SAMPLE_CONFIG: AppShotsConfig = {
  $schema: SCHEMA_URL,
  app: { name: "Notchday" },
  theme: DEFAULT_THEME,
  devices: {
    "ios-iphone-6.9": "raw/{key}.png",
  },
  shots: [
    { key: "home", headline: "Build habits\n*that stick*", subheading: "Every habit you're building, on one screen." },
    { key: "stats", headline: "Know what's\n*working*", subheading: "Momentum, consistency and best days." },
  ],
};

/** A JSON Schema for `appshots.json`, so editors can complete and check it. */
export function configSchema(): Record<string, unknown> {
  const text = (description: string) => ({ type: "string", description });
  const styleProps: Record<string, unknown> = {
    layout: { enum: LAYOUTS, description: "stack: caption then a large device. hero: oversized tilted device. float: the whole device. duo: two devices. full: screenshot fills the canvas. statement: type only." },
    text: { enum: ["top", "bottom"], description: "Caption above or below the device (left or right on wide canvases)." },
    align: { enum: ["left", "center", "right"] },
    tilt: { type: "number", minimum: -45, maximum: 45, description: "Degrees clockwise." },
    scale: { type: "number", minimum: 40, maximum: 200, description: "Device size, % of the layout's own." },
    shiftX: { type: "number", minimum: -100, maximum: 100, description: "Nudge the device, % of the canvas width." },
    shiftY: { type: "number", minimum: -100, maximum: 100, description: "Nudge the device, % of the canvas height." },
    frame: { enum: FRAMES, description: "real: metal phone. clay: matte. outline: line drawing. sketch: marker outline. card: no device." },
    shadow: { enum: SHADOWS },
    headlineSize: { type: "number", minimum: 40, maximum: 250, description: "% of the theme's headline size." },
    subSize: { type: "number", minimum: 40, maximum: 250, description: "% of the theme's subheading size." },
    decor: { type: "number", minimum: 0, maximum: 100, description: "Amount of decoration. 0 turns ornaments off." },
    orientation: { enum: ["portrait", "landscape", null] },
  };
  const colors = {
    type: "object",
    additionalProperties: false,
    properties: Object.fromEntries(ROLES.map((r) => [r, { type: "string", pattern: "^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$" }])),
  };
  const copyProps = {
    headline: text("*Asterisks* emphasise words; \\n starts a new line."),
    subheading: text("One short supporting line."),
    kicker: text("A short label above the headline."),
    badge: text('A sticker on the device\'s corner, e.g. "Ages 3–8".'),
    laurel: text("Text between two laurel branches. App Store only."),
    quote: {
      description: "A testimonial card over the device. App Store only.",
      oneOf: [{ type: "string" }, { type: "object", required: ["text"], additionalProperties: false, properties: { text: { type: "string" }, by: { type: "string" } } }],
    },
  };
  const style = { type: "object", additionalProperties: false, properties: styleProps };
  return {
    $schema: "http://json-schema.org/draft-07/schema#",
    $id: SCHEMA_URL,
    title: "AppShots config",
    type: "object",
    required: ["devices", "shots"],
    additionalProperties: false,
    properties: {
      $schema: { type: "string" },
      out: text('Output folder, relative to this file. Default "appshots-out".'),
      app: { type: "object", additionalProperties: false, properties: { name: { type: "string" }, icon: text("App icon path, used by \"logo\".") } },
      theme: { enum: THEMES.map((t) => t.id), description: THEMES.map((t) => `${t.id}: ${t.blurb}`).join(" ") },
      palette: { type: "string", description: THEMES.map((t) => `${t.id}: ${Object.keys(t.colorways).join(", ")}.`).join(" ") },
      colors: { ...colors, description: "Colour overrides on top of the palette." },
      style: { ...style, description: "Applied to every screenshot, on top of the theme." },
      seed: { type: "integer", description: "Changes every seeded detail: blob shapes, where sparkles land." },
      devices: {
        type: "object",
        description: "Device id → file pattern with {key}, or { files, style }.",
        additionalProperties: false,
        properties: Object.fromEntries(DEVICE_SPECS.map((d) => [d.id, {
          description: `${d.label}, ${d.output.width}×${d.output.height}. ${d.note ?? ""}`.trim(),
          oneOf: [
            { type: "string" },
            { type: "object", required: ["files"], additionalProperties: false, properties: { files: { type: "string" }, style, headline: { type: "string" }, subheading: { type: "string" } } },
          ],
        }])),
      },
      shots: {
        type: "array",
        minItems: 1,
        items: {
          type: "object",
          required: ["key"],
          additionalProperties: false,
          properties: {
            key: text("Fills {key} in the file patterns and names the output file."),
            ...copyProps,
            rating: { description: "Five stars with an optional score and label. App Store only.", oneOf: [{ type: "number", minimum: 0, maximum: 5 }, { type: "object", required: ["stars"], additionalProperties: false, properties: { stars: { type: "number", minimum: 0, maximum: 5 }, label: { type: "string" } } }] },
            logo: { type: "boolean", description: "Show the app icon and name above the caption." },
            with: text("duo layout: the key of the screenshot on the second device."),
            colors,
            stickers: {
              type: "array",
              items: { type: "object", required: ["src"], additionalProperties: false, properties: { src: { type: "string" }, x: { type: "number" }, y: { type: "number" }, size: { type: "number" }, rotate: { type: "number" } } },
            },
            ...styleProps,
          },
        },
      },
      locale: { type: "string", description: 'The language the captions under "shots" are written in. Default "en-US".' },
      locales: {
        type: "object",
        description: "Translated captions: locale → shot key → text.",
        additionalProperties: { type: "object", additionalProperties: { type: "object", additionalProperties: false, properties: copyProps } },
      },
    },
  };
}
