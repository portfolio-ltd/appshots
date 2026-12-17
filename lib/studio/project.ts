import { SCHEMA_URL, validateConfig, type AppShotsConfig, type ShotConfig } from "../config";
import { DEVICE_SPECS, getDevice } from "../devices";
import { guessDevice } from "../scan";
import { DEFAULT_THEME } from "../themes";

/**
 * The studio edits the same `appshots.json` the CLI reads. In the browser the
 * raw captures live in IndexedDB under their shot key, so every device's file
 * pattern is this one; the exported ZIP lays the captures out to match.
 */
export const CAPTURE_PATTERN = "captures/{key}.png";

const STORAGE_KEY = "appshots:v3:project";

export function emptyProject(): AppShotsConfig {
  return { theme: DEFAULT_THEME, devices: {}, shots: [] };
}

/** A shot key from a file name: "Simulator Screenshot - Home.PNG" → "simulator-screenshot-home". */
export function keyFromFileName(name: string, taken: Iterable<string>): string {
  const base = name.replace(/\.[a-z0-9]+$/i, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "") || "screen";
  const used = new Set(taken);
  let key = base;
  for (let n = 2; used.has(key); n++) key = `${base}-${n}`;
  return key;
}

export interface NewCapture {
  name: string;
  width: number;
  height: number;
}

/**
 * Adds one screenshot per capture. The first captures of a project also pick
 * its device, from their pixel size. Returns the keys given, in order.
 */
export function addCaptures(config: AppShotsConfig, captures: NewCapture[]): { config: AppShotsConfig; keys: string[] } {
  const keys: string[] = [];
  const shots: ShotConfig[] = [...config.shots];
  for (const capture of captures) {
    const key = keyFromFileName(capture.name, shots.map((s) => s.key));
    keys.push(key);
    shots.push({ key, headline: "", subheading: "" });
  }
  let devices = config.devices;
  if (Object.keys(devices).length === 0 && captures.length) {
    const first = captures[0];
    devices = { [guessDevice({ path: first.name, width: first.width, height: first.height })]: CAPTURE_PATTERN };
  }
  return { config: { ...config, devices, shots }, keys };
}

/** Turns a device on or off, keeping the config's devices in store order. */
export function toggleDevice(config: AppShotsConfig, id: string, on: boolean): AppShotsConfig {
  const next = { ...config.devices };
  if (on) next[id] = next[id] ?? CAPTURE_PATTERN;
  else delete next[id];
  return { ...config, devices: Object.fromEntries(DEVICE_SPECS.filter((s) => next[s.id]).map((s) => [s.id, next[s.id]])) };
}

export function updateShot(config: AppShotsConfig, key: string, patch: Partial<ShotConfig>): AppShotsConfig {
  return {
    ...config,
    shots: config.shots.map((shot) => {
      if (shot.key !== key) return shot;
      const next: Record<string, unknown> = { ...shot, ...patch };
      // `undefined` means "back to the theme's choice": the key goes, so the JSON stays clean.
      for (const [k, v] of Object.entries(patch)) if (v === undefined) delete next[k];
      return next as unknown as ShotConfig;
    }),
  };
}

export function moveShot(config: AppShotsConfig, key: string, by: -1 | 1): AppShotsConfig {
  const from = config.shots.findIndex((s) => s.key === key);
  const to = from + by;
  if (from < 0 || to < 0 || to >= config.shots.length) return config;
  const shots = [...config.shots];
  [shots[from], shots[to]] = [shots[to], shots[from]];
  return { ...config, shots };
}

export function removeShot(config: AppShotsConfig, key: string): AppShotsConfig {
  return {
    ...config,
    shots: config.shots.filter((s) => s.key !== key).map((s) => (s.with === key ? { ...s, with: undefined } : s)),
    locales: config.locales && Object.fromEntries(
      Object.entries(config.locales).map(([locale, table]) => [locale, Object.fromEntries(Object.entries(table).filter(([k]) => k !== key))]),
    ),
  };
}

/** The config as the CLI should read it next to the ZIP's `captures/` folder. */
export function exportedConfig(config: AppShotsConfig): AppShotsConfig {
  const devices = Object.fromEntries(
    Object.entries(config.devices).map(([id, entry]) => [id, typeof entry === "string" ? CAPTURE_PATTERN : { ...entry, files: CAPTURE_PATTERN }]),
  );
  const { $schema: _schema, out: _out, ...rest } = config;
  void _schema;
  void _out;
  return { $schema: SCHEMA_URL, ...rest, devices };
}

export type Imported = { config: AppShotsConfig; errors?: undefined } | { config?: undefined; errors: string[] };

/** Reads an `appshots.json`. Captures are matched to its shots by key, so the file patterns are replaced. */
export function importConfig(text: string): Imported {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { errors: ["That file is not valid JSON."] };
  }
  const errors = validateConfig(raw);
  if (errors.length) return { errors };
  const config = raw as AppShotsConfig;
  const known = Object.fromEntries(Object.entries(config.devices).filter(([id]) => getDevice(id)));
  return { config: exportedConfig({ ...config, devices: known }) };
}

export function loadProject(): AppShotsConfig {
  if (typeof window === "undefined") return emptyProject();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return emptyProject();
    const parsed: unknown = JSON.parse(raw);
    return validateConfig(parsed).length ? emptyProject() : (parsed as AppShotsConfig);
  } catch {
    return emptyProject();
  }
}

export function saveProject(config: AppShotsConfig): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
  } catch {
    // Storage full or blocked: the studio keeps working in memory.
  }
}

/** The sample project: real captures of Notchday, a habit tracker, served from `/examples`. */
export const EXAMPLE: { config: AppShotsConfig; files: Record<string, string> } = {
  config: {
    app: { name: "Notchday" },
    theme: "marker",
    devices: { "ios-iphone-6.9": CAPTURE_PATTERN },
    shots: [
      { key: "today", headline: "Tap once.\n*Keep the chain.*", subheading: "" },
      { key: "streaks", headline: "Months of progress\n*at a glance*", subheading: "The days you showed up, and the ones you didn't." },
      { key: "stats", headline: "Know what's\n*working*", subheading: "Momentum, consistency, best days and more." },
      { key: "detail", headline: "Every day\n*counts*", subheading: "Streaks, best runs and a full history for each habit." },
      { key: "add", headline: "Daily. Weekly.\n*Monthly.*", subheading: "Each habit on its own schedule." },
      { key: "light", headline: "No account.\n*No subscription.*", subheading: "Your data stays on your device." },
    ],
  },
  files: Object.fromEntries(["today", "streaks", "stats", "detail", "add", "light"].map((k) => [k, `notchday-${k}.jpg`])),
};
