import { SAMPLE_CONFIG, SCHEMA_URL, type AppShotsConfig, type ShotConfig } from "./config";
import { DEVICE_SPECS } from "./devices";

/**
 * `appshots init`: works out a config from the screenshots already in a
 * folder. Pure — the caller lists the files and reads their sizes.
 */

export interface FoundImage {
  /** Path relative to the config file, with forward slashes. */
  path: string;
  width: number;
  height: number;
}

/** Exact pixel sizes each device accepts, from the spec table. */
const EXACT = new Map<string, string>();
for (const spec of DEVICE_SPECS) {
  const sizes = [[spec.output.width, spec.output.height], ...[...spec.acceptedDimensions.matchAll(/(\d{3,4})×(\d{3,4})/g)].map((m) => [Number(m[1]), Number(m[2])])];
  for (const [w, h] of sizes) {
    for (const key of spec.allowLandscape ? [`${w}x${h}`, `${h}x${w}`] : [`${w}x${h}`]) {
      if (!EXACT.has(key)) EXACT.set(key, spec.id);
    }
  }
}

/** The device a raw capture most likely came from. `path` only needs to be a file name. */
export function guessDevice(image: FoundImage): string {
  const name = image.path.toLowerCase();
  const exact = EXACT.get(`${image.width}x${image.height}`);
  const android = /android|pixel|galaxy|emulator|play/.test(name);
  if (/ipad/.test(name)) return "ios-ipad-13";
  if (/watch/.test(name)) return "ios-watch";
  if (/tablet/.test(name)) return "play-tablet-10";
  if (exact && !(android && exact.startsWith("ios-iphone"))) {
    // Any iPhone or iPad capture goes on the one size App Store Connect requires; it scales the rest from that.
    if (/^ios-iphone-\d/.test(exact)) return "ios-iphone-6.9";
    if (exact.startsWith("ios-ipad")) return "ios-ipad-13";
    return exact;
  }
  const portrait = Math.min(image.width, image.height) / Math.max(image.width, image.height);
  if (portrait > 0.62) return android ? "play-tablet-10" : "ios-ipad-13";
  if (android || portrait > 0.52) return "play-phone";
  return "ios-iphone-6.9";
}

function commonPrefix(names: string[]): string {
  let prefix = names[0] ?? "";
  for (const n of names) while (!n.startsWith(prefix)) prefix = prefix.slice(0, -1);
  // Only cut at a separator, so "home" and "history" don't lose their "h".
  const cut = Math.max(prefix.lastIndexOf("-"), prefix.lastIndexOf("_"), prefix.lastIndexOf(" "), prefix.lastIndexOf("."));
  return prefix.slice(0, cut + 1);
}

function commonSuffix(names: string[]): string {
  const reversed = names.map((n) => [...n].reverse().join(""));
  return [...commonPrefix(reversed)].reverse().join("");
}

const natural = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

/** A readable placeholder headline for a shot key such as "02-weekly_stats". */
export function placeholderHeadline(key: string): string {
  const words = key.replace(/^\d+[-_ .]*/, "").replace(/[-_.]+/g, " ").trim() || key;
  return `Caption for\n*${words}*`;
}

export interface ScanResult {
  config: AppShotsConfig;
  /** Files that fit no device's pattern and were left out. */
  skipped: string[];
}

export function configFromImages(images: FoundImage[], theme: string, appName?: string): ScanResult {
  if (images.length === 0) {
    return { config: { ...SAMPLE_CONFIG, theme, app: appName ? { name: appName } : SAMPLE_CONFIG.app }, skipped: [] };
  }
  const byDevice = new Map<string, FoundImage[]>();
  for (const image of images) {
    const id = guessDevice(image);
    byDevice.set(id, [...(byDevice.get(id) ?? []), image]);
  }

  const devices: Record<string, string> = {};
  const keys: string[] = [];
  const skipped: string[] = [];
  for (const spec of DEVICE_SPECS) {
    const found = byDevice.get(spec.id);
    if (!found) continue;
    // One pattern covers one folder and one extension: take the biggest such group.
    const groups = new Map<string, FoundImage[]>();
    for (const image of found) {
      const slash = image.path.lastIndexOf("/");
      const dot = image.path.lastIndexOf(".");
      const group = `${image.path.slice(0, slash + 1)}|${image.path.slice(dot)}`;
      groups.set(group, [...(groups.get(group) ?? []), image]);
    }
    const [group, members] = [...groups.entries()].sort((a, b) => b[1].length - a[1].length)[0];
    const [dir, ext] = group.split("|");
    for (const image of found) if (!members.includes(image)) skipped.push(image.path);

    const stems = members.map((m) => m.path.slice(dir.length, m.path.length - ext.length)).sort(natural.compare);
    let prefix = stems.length > 1 ? commonPrefix(stems) : "";
    let suffix = stems.length > 1 ? commonSuffix(stems.map((s) => s.slice(prefix.length))) : "";
    if (stems.some((s) => s.length <= prefix.length + suffix.length)) prefix = suffix = "";
    devices[spec.id] = `${dir}${prefix}{key}${suffix}${ext}`;
    for (const stem of stems) {
      const key = stem.slice(prefix.length, stem.length - suffix.length);
      if (!keys.includes(key)) keys.push(key);
    }
  }

  const shots: ShotConfig[] = keys.map((key) => ({ key, headline: placeholderHeadline(key), subheading: "" }));
  return {
    config: { $schema: SCHEMA_URL, ...(appName ? { app: { name: appName } } : {}), theme, devices, shots },
    skipped,
  };
}
