import { createCanvas, loadImage } from "@napi-rs/canvas";
import { existsSync, watch } from "node:fs";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  configSchema,
  baseLocale,
  fastlanePath,
  isBare,
  lintConfig,
  planJobs,
  validateConfig,
  type AppShotsConfig,
  type Finding,
} from "../../lib/config";
import { DEVICE_SPECS } from "../../lib/devices";
import { DEFAULT_THEME, LAYOUTS, THEMES, getTheme } from "../../lib/themes";
import { contactSheet, encode, forgetImages, renderJob, type Rendered, type SheetRow } from "./engine";
import { readPalette } from "../../lib/palette";
import { configFromImages, type FoundImage } from "../../lib/scan";

declare const __VERSION__: string;
const VERSION = typeof __VERSION__ === "string" ? __VERSION__ : "dev";

// ── Output helpers ─────────────────────────────────────────────────────────────

const tty = process.stdout.isTTY && !process.env.NO_COLOR;
const paint = (code: number) => (s: string) => (tty ? `\x1b[${code}m${s}\x1b[0m` : s);
const dim = paint(2), bold = paint(1), yellow = paint(33), green = paint(32), cyan = paint(36);

class UsageError extends Error {}

function fail(message: string): never {
  throw new UsageError(message);
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

function shown(target: string): string {
  const rel = path.relative(process.cwd(), target);
  return rel && !rel.startsWith("..") ? rel : target;
}

// ── Arguments ──────────────────────────────────────────────────────────────────

interface Flags {
  positional: string[];
  config?: string;
  out?: string;
  devices: string[];
  shots: string[];
  locales: string[];
  theme?: string;
  name?: string;
  scale: number;
  count: number;
  fastlane?: string;
  preview: boolean;
  watch: boolean;
  strict: boolean;
  json: boolean;
  force: boolean;
}

function parseFlags(args: string[]): Flags {
  const f: Flags = { positional: [], devices: [], shots: [], locales: [], scale: 1, count: 3, preview: true, watch: false, strict: false, json: false, force: false };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    const value = (what: string) => args[++i] ?? fail(`${a} needs ${what}.`);
    switch (a) {
      case "-c": case "--config": f.config = value("a path"); break;
      case "-o": case "--out": f.out = value("a folder"); break;
      case "-d": case "--device": f.devices.push(...value("a device id").split(",")); break;
      case "-s": case "--shot": f.shots.push(...value("a shot key").split(",")); break;
      case "-l": case "--locale": f.locales.push(...value("a locale").split(",")); break;
      case "-t": case "--theme": f.theme = value("a theme id"); break;
      case "-n": case "--name": f.name = value("an app name"); break;
      case "--count": f.count = Math.max(1, Number(value("a number")) || 3); break;
      case "--scale": {
        const n = Number(value("a number such as 0.5"));
        if (!(n > 0 && n <= 1)) fail("--scale takes a number above 0 and up to 1.");
        f.scale = n;
        break;
      }
      case "--fastlane": f.fastlane = args[i + 1] && !args[i + 1].startsWith("-") ? args[++i] : "fastlane"; break;
      case "--no-preview": f.preview = false; break;
      case "-w": case "--watch": f.watch = true; break;
      case "--strict": f.strict = true; break;
      case "--json": f.json = true; break;
      case "-f": case "--force": f.force = true; break;
      default:
        if (a.startsWith("-")) fail(`Unknown option "${a}". Run "appshots help".`);
        f.positional.push(a);
    }
  }
  return f;
}

async function loadConfig(flags: Flags): Promise<{ config: AppShotsConfig; file: string; baseDir: string }> {
  const file = path.resolve(flags.config ?? flags.positional[0] ?? "appshots.json");
  if (!existsSync(file)) fail(`No config at ${shown(file)}. Run "appshots init" to create one from the screenshots in this folder.`);
  let config: AppShotsConfig;
  try {
    config = JSON.parse(await readFile(file, "utf8"));
  } catch (e) {
    fail(`${shown(file)} is not valid JSON: ${(e as Error).message}`);
  }
  const problems = validateConfig(config);
  if (problems.length) fail(`${shown(file)} has ${plural(problems.length, "problem")}:\n  - ${problems.join("\n  - ")}`);
  return { config, file, baseDir: path.dirname(file) };
}

function printFindings(findings: Finding[]) {
  for (const f of findings) {
    console.log(f.level === "warn" ? `  ${yellow("warning")}  ${f.message}` : `  ${dim("note     " + f.message)}`);
  }
}

// ── render ─────────────────────────────────────────────────────────────────────

interface RenderSummary {
  out: string;
  files: { path: string; device: string; shot: string; locale?: string; width: number; height: number }[];
  previews: string[];
  missing: string[];
  findings: Finding[];
}

async function renderOnce(flags: Flags): Promise<RenderSummary> {
  const { config, baseDir } = await loadConfig(flags);
  const outDir = path.resolve(baseDir, flags.out ?? config.out ?? "appshots-out");
  for (const id of flags.devices) if (!config.devices[id]) fail(`Device "${id}" is not in this config's "devices".`);
  for (const key of flags.shots) if (!config.shots.some((s) => s.key === key)) fail(`No shot with the key "${key}".`);
  for (const l of flags.locales) if (!config.locales?.[l] && l !== baseLocale(config)) fail(`Locale "${l}" is not in this config's "locales".`);

  const jobs = planJobs(config, { devices: flags.devices, shots: flags.shots, locales: flags.locales });
  if (jobs.length === 0) fail("Nothing to render.");

  const summary: RenderSummary = { out: outDir, files: [], previews: [], missing: [], findings: lintConfig(config) };
  const log = (line: string) => { if (!flags.json) console.log(line); };
  const fastlaneDir = flags.fastlane ? path.resolve(baseDir, flags.fastlane) : null;
  const sceneNotes = new Map<string, Finding>();
  const groups = new Map<string, Rendered[]>();
  let skippedForFastlane = 0;

  for (const job of jobs) {
    const rendered = await renderJob(config, job, baseDir, flags.scale);
    if (!rendered) {
      if (!summary.missing.includes(job.file)) summary.missing.push(job.file);
      continue;
    }
    const { data, ext } = encode(rendered.canvas, job.spec.maxFileMB);
    let rel = `${job.output}.${ext}`;
    let dest = path.join(outDir, rel);
    if (fastlaneDir) {
      const mapped = fastlanePath(job, ext, baseLocale(config));
      if (!mapped) {
        skippedForFastlane++;
        continue;
      }
      rel = mapped;
      dest = path.join(fastlaneDir, mapped);
    }
    await mkdir(path.dirname(dest), { recursive: true });
    await writeFile(dest, data);
    summary.files.push({ path: dest, device: job.spec.id, shot: job.shot.key, locale: job.locale, width: rendered.canvas.width, height: rendered.canvas.height });
    log(`  ${green("✓")} ${rel}  ${dim(`${rendered.canvas.width}×${rendered.canvas.height}`)}`);
    // The same remark on every screenshot of a device is said once.
    for (const f of rendered.findings) sceneNotes.set(`${job.spec.id}|${f.message}`, { level: f.level, message: `${job.spec.label}: ${f.message}` });
    const group = [job.locale, job.spec.id].filter(Boolean).join("-");
    groups.set(group, [...(groups.get(group) ?? []), rendered]);
  }
  summary.findings.push(...sceneNotes.values());

  if (flags.preview && !flags.shots.length) {
    for (const [group, list] of groups) {
      if (isBare(list[0].job.spec)) continue;
      const file = path.join(outDir, "preview", `${group}.png`);
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, encode(contactSheet([{ shots: list.map((r) => r.canvas) }]), null).data);
      summary.previews.push(file);
    }
  }

  for (const file of summary.missing) log(`  ${yellow("skipped")}  ${file} not found`);
  if (skippedForFastlane) log(dim(`  ${plural(skippedForFastlane, "image")} left out: fastlane has no folder for that device.`));
  if (summary.files.length === 0) fail("No screenshots were rendered: none of the raw files exist. Check the file patterns under \"devices\".");

  if (flags.json) {
    console.log(JSON.stringify(summary, null, 2));
  } else {
    if (summary.findings.length) {
      console.log("");
      printFindings(summary.findings);
    }
    console.log(`\n${bold(plural(summary.files.length, "screenshot"))} written to ${shown(fastlaneDir ?? outDir)}${flags.scale < 1 ? dim(`  (draft at ${Math.round(flags.scale * 100)}%)`) : ""}`);
    for (const p of summary.previews) console.log(`${dim("Preview of the whole set:")} ${shown(p)}`);
  }
  return summary;
}

async function render(flags: Flags) {
  const exitCodeFor = (s: RenderSummary) => (s.missing.length || (flags.strict && s.findings.some((f) => f.level === "warn")) ? 1 : 0);
  if (!flags.watch) {
    process.exitCode = exitCodeFor(await renderOnce(flags));
    return;
  }

  const file = path.resolve(flags.config ?? flags.positional[0] ?? "appshots.json");
  const baseDir = path.dirname(file);
  let outDir = "";
  let running = false;
  let again = false;
  const run = async () => {
    if (running) {
      again = true;
      return;
    }
    running = true;
    forgetImages();
    try {
      outDir = (await renderOnce(flags)).out;
    } catch (e) {
      console.error(e instanceof UsageError ? `appshots: ${e.message}` : e);
    }
    running = false;
    console.log(dim("\nWatching for changes. Ctrl+C to stop."));
    if (again) {
      again = false;
      void run();
    }
  };
  await run();
  let timer: NodeJS.Timeout | undefined;
  watch(baseDir, { recursive: true }, (_event, name) => {
    if (!name) return;
    const changed = path.resolve(baseDir, name.toString());
    const fastlane = flags.fastlane ? path.resolve(baseDir, flags.fastlane) : null;
    // Our own output must not retrigger a render.
    if ((outDir && changed.startsWith(outDir)) || (fastlane && changed.startsWith(fastlane)) || /node_modules|\.git\//.test(changed)) return;
    if (changed !== file && !/\.(png|jpe?g|webp|svg)$/i.test(changed)) return;
    clearTimeout(timer);
    timer = setTimeout(() => void run(), 150);
  });
}

// ── try: every theme on your screenshots ───────────────────────────────────────

async function tryThemes(flags: Flags) {
  const { config, baseDir } = await loadConfig(flags);
  const outDir = path.resolve(baseDir, flags.out ?? config.out ?? "appshots-out");
  const spec = DEVICE_SPECS.find((s) => config.devices[s.id] && !isBare(s) && s.maxCount > 1 && (!flags.devices.length || flags.devices.includes(s.id)));
  if (!spec) fail("This config has no device a theme can be shown on.");
  const themes = flags.theme ? [getTheme(flags.theme) ?? fail(`Unknown theme "${flags.theme}".`)] : THEMES;

  const rows: SheetRow[] = [];
  for (const theme of themes) {
    // With one theme named, show each of its palettes instead.
    const palettes = flags.theme ? Object.keys(theme.colorways) : [undefined];
    for (const palette of palettes) {
      // The gallery shows each theme as designed, without this config's own colour overrides.
      const themed: AppShotsConfig = { ...config, theme: theme.id, palette, colors: undefined };
      const jobs = planJobs(themed, { devices: [spec.id] }).slice(0, flags.count);
      const shots = [];
      for (const job of jobs) {
        const r = await renderJob(themed, job, baseDir, Math.min(1, 900 / job.height));
        if (r) shots.push(r.canvas);
      }
      if (shots.length) {
        rows.push(flags.theme
          ? { label: `${theme.id} · ${palette}`, note: `"theme": "${theme.id}", "palette": "${palette}"`, shots }
          : { label: theme.id, note: theme.blurb, shots });
      }
      if (!flags.json) process.stdout.write(`  ${green("✓")} ${theme.id}${palette ? ` · ${palette}` : ""}\n`);
    }
  }
  if (rows.length === 0) fail("No screenshots were rendered: none of the raw files exist.");
  const file = path.join(outDir, flags.theme ? `palettes-${flags.theme}.png` : "themes.png");
  await mkdir(outDir, { recursive: true });
  await writeFile(file, encode(contactSheet(rows, 640), null).data);
  if (flags.json) console.log(JSON.stringify({ sheet: file, rows: rows.map((r) => r.label) }, null, 2));
  else console.log(`\n${bold(flags.theme ? "Every palette" : "Every theme")} on your screenshots: ${shown(file)}`);
}

// ── init ───────────────────────────────────────────────────────────────────────

const SKIP_DIRS = new Set(["node_modules", ".git", "appshots-out", "dist", "build", ".next", "out", "Pods", "DerivedData", ".gradle", "fastlane"]);

async function findImages(root: string, dir = root, depth = 0): Promise<string[]> {
  if (depth > 3) return [];
  const found: string[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.name.startsWith(".") || SKIP_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) found.push(...await findImages(root, full, depth + 1));
    else if (/\.(png|jpe?g|webp)$/i.test(entry.name)) found.push(path.relative(root, full).split(path.sep).join("/"));
  }
  return found;
}

async function init(flags: Flags) {
  const target = path.resolve(flags.config ?? "appshots.json");
  if (existsSync(target) && !flags.force) fail(`${shown(target)} already exists. Pass --force to replace it.`);
  const themeId = flags.theme ?? DEFAULT_THEME;
  if (!getTheme(themeId)) fail(`Unknown theme "${themeId}". Run "appshots themes" to list them.`);
  const baseDir = path.dirname(target);
  const scanDir = path.resolve(baseDir, flags.positional[0] ?? ".");

  const images: FoundImage[] = [];
  for (const rel of await findImages(scanDir)) {
    const full = path.join(scanDir, rel);
    try {
      const img = await loadImage(full);
      // App icons, logos and thumbnails are not captures.
      if (Math.max(img.width, img.height) >= 700 && img.width !== img.height) {
        images.push({ path: path.relative(baseDir, full).split(path.sep).join("/"), width: img.width, height: img.height });
      }
    } catch {
      // Unreadable image: not a capture.
    }
  }

  const { config, skipped } = configFromImages(images, themeId, flags.name);
  await writeFile(target, `${JSON.stringify(config, null, 2)}\n`);

  if (flags.json) {
    console.log(JSON.stringify({ config: target, found: images.length, devices: config.devices, shots: config.shots.map((s) => s.key), skipped }, null, 2));
    return;
  }
  console.log(`${green("✓")} Created ${shown(target)}`);
  if (images.length === 0) {
    console.log(`  No screenshots found under ${shown(scanDir) || "."}, so this is a sample. Point "devices" at your raw captures.`);
  } else {
    for (const [id, pattern] of Object.entries(config.devices)) console.log(`  ${id.padEnd(22)} ${dim(String(pattern))}`);
    console.log(`  ${plural(config.shots.length, "screen")}: ${config.shots.map((s) => s.key).join(", ")}`);
    if (skipped.length) console.log(dim(`  Left out (a different folder or file type): ${skipped.join(", ")}`));
  }
  console.log(`\nNext:\n  1. Write the captions in ${shown(target)} ${dim("(*asterisks* emphasise, \\n breaks the line)")}\n  2. ${cyan("appshots try")}     ${dim("see your screens in every theme")}\n  3. ${cyan("appshots render")}  ${dim("write the store-size images")}`);
}

// ── Listings ───────────────────────────────────────────────────────────────────

function listDevices(flags: Flags) {
  if (flags.json) {
    console.log(JSON.stringify(DEVICE_SPECS.map((d) => ({ id: d.id, label: d.label, store: d.store, width: d.output.width, height: d.output.height, min: d.minCount, max: d.maxCount, note: d.note })), null, 2));
    return;
  }
  for (const store of ["app-store", "play-store"] as const) {
    console.log(bold(store === "app-store" ? "App Store" : "\nGoogle Play"));
    for (const d of DEVICE_SPECS.filter((s) => s.store === store)) {
      const count = d.maxCount === 1 ? "1 image" : `${d.minCount}–${d.maxCount} images`;
      console.log(`  ${d.id.padEnd(24)} ${`${d.output.width}×${d.output.height}`.padEnd(11)} ${count.padEnd(12)} ${dim(d.label)}`);
    }
  }
}

function listThemes(flags: Flags) {
  if (flags.json) {
    console.log(JSON.stringify(THEMES.map((t) => ({ id: t.id, label: t.label, description: t.blurb, palettes: Object.keys(t.colorways) })), null, 2));
    return;
  }
  for (const t of THEMES) {
    console.log(`  ${bold(t.id.padEnd(15))} ${t.blurb}`);
    console.log(`  ${"".padEnd(15)} ${dim(`palettes: ${Object.keys(t.colorways).join(", ")}`)}`);
  }
  console.log(`\n  ${dim(`Layouts: ${LAYOUTS.join(", ")}.`)}\n  ${dim('Run "appshots try" to see every theme on your own screenshots.')}`);
}

// ── colors: read a reference picture's palette ─────────────────────────────────

async function colors(flags: Flags) {
  if (flags.positional.length === 0) fail('Give one or more images: "appshots colors reference.png".');
  const results = [];
  for (const file of flags.positional) {
    const image = await loadImage(path.resolve(file)).catch(() => fail(`${shown(path.resolve(file))} could not be read as an image.`));
    // Colours survive downscaling; the smaller canvas keeps this instant on a 4K screenshot.
    const scale = Math.min(1, 400 / Math.max(image.width, image.height));
    const width = Math.max(1, Math.round(image.width * scale));
    const height = Math.max(1, Math.round(image.height * scale));
    const canvas = createCanvas(width, height);
    const ctx = canvas.getContext("2d");
    ctx.drawImage(image, 0, 0, width, height);
    results.push({ file, ...readPalette(ctx.getImageData(0, 0, width, height).data, width, height) });
  }
  if (flags.json) {
    console.log(JSON.stringify(results, null, 2));
    return;
  }
  for (const r of results) {
    console.log(bold(r.file));
    for (const s of r.swatches) console.log(`  ${s.hex}  ${`${Math.round(s.share * 100)}%`.padStart(4)}`);
    console.log(`  ${dim("for appshots.json:")} "colors": ${JSON.stringify(r.suggested)}\n`);
  }
}

async function check(flags: Flags) {
  const { config, file } = await loadConfig(flags);
  const findings = lintConfig(config);
  if (flags.json) console.log(JSON.stringify({ config: file, findings }, null, 2));
  else if (findings.length === 0) console.log(`${green("✓")} ${shown(file)} is valid, and nothing in it conflicts with the store rules we check.`);
  else {
    console.log(`${shown(file)} is valid.\n`);
    printFindings(findings);
  }
  if (flags.strict && findings.some((f) => f.level === "warn")) process.exitCode = 1;
}

const HELP = `${bold(`appshots ${VERSION}`)}  store-ready App Store and Google Play screenshots from your raw captures

${bold("Usage")}
  appshots init [folder]        Write appshots.json from the screenshots in a folder
  appshots try [config]         One image showing your screens in every theme
  appshots render [config]      Render every screenshot at exact store sizes
  appshots check [config]       Check the config against App Store and Play rules
  appshots colors <image…>      Read the palette of a reference picture, as "colors" for the config
  appshots themes | devices     List theme ids and palettes, or device ids and sizes
  appshots schema               Print the JSON Schema for appshots.json

${bold("Options")}
  -c, --config <file>           Config file (default: appshots.json)
  -o, --out <folder>            Output folder (default: "out" in the config, or appshots-out)
  -d, --device <id>             Only this device; repeat or comma-separate for several
  -s, --shot <key>              Only this screenshot
  -l, --locale <code>           Only this locale
  -t, --theme <id>              init: theme to start with.  try: show this theme's palettes
  -n, --name <app name>         init: the app's name
  -f, --force                   init: replace an existing config
      --count <n>               try: how many screens per theme (default 3)
      --scale <0–1>             Render a faster, smaller draft
      --fastlane [folder]       Write into fastlane's screenshots/ and metadata/android/ layout
      --no-preview              Skip the contact sheet of each set
  -w, --watch                   Re-render when the config or a capture changes
      --strict                  Exit 1 when a store-rule warning is found
      --json                    Machine-readable output

Docs and the browser studio: https://appshots.portfolio.ltd
`;

async function main() {
  const [command, ...rest] = process.argv.slice(2);
  switch (command) {
    case "render": return render(parseFlags(rest));
    case "try": return tryThemes(parseFlags(rest));
    case "init": return init(parseFlags(rest));
    case "check": case "lint": return check(parseFlags(rest));
    case "colors": return colors(parseFlags(rest));
    case "devices": return listDevices(parseFlags(rest));
    case "themes": return listThemes(parseFlags(rest));
    case "schema": console.log(JSON.stringify(configSchema(), null, 2)); return;
    case "-v": case "--version": case "version": console.log(VERSION); return;
    case "help": case "-h": case "--help": console.log(HELP); return;
    case undefined:
      // In a project that already has a config, the bare command renders it.
      if (existsSync("appshots.json")) return render(parseFlags([]));
      console.log(HELP);
      return;
    default: fail(`Unknown command "${command}". Run "appshots help".`);
  }
}

main().catch((e) => {
  if (e instanceof UsageError) {
    console.error(`appshots: ${e.message}`);
    process.exit(1);
  }
  throw e;
});
