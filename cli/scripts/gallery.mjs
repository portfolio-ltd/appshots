// Renders the images the site and the READMEs show, with the CLI itself:
// public/gallery/<theme>.webp, public/gallery/hero.webp, docs/showcase.webp,
// the share cards in app/ and the plugin icon. Run after `npm run build`.
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");
const cli = path.resolve(here, "../dist/cli.mjs");
const example = JSON.parse(readFileSync(path.resolve(here, "../example/appshots.json"), "utf8"));
const work = mkdtempSync(path.join(tmpdir(), "appshots-gallery-"));
const captures = path.join(root, "public/examples/notchday-{key}.jpg");

function run(...args) {
  return execFileSync(process.execPath, [cli, ...args], { encoding: "utf8" });
}

/** Renders `shots` of the example in `theme` and returns its contact sheet. */
function sheet(theme, keys, scale) {
  const config = {
    ...example,
    theme,
    out: `out-${theme}`,
    devices: { "ios-iphone-6.9": captures },
    shots: keys.map((key) => example.shots.find((s) => s.key === key)),
  };
  const file = path.join(work, `${theme}.json`);
  writeFileSync(file, JSON.stringify(config));
  run("render", file, "--scale", String(scale));
  return path.join(work, `out-${theme}`, "preview", "ios-iphone-6.9.png");
}

async function webp(from, to, width, quality = 84) {
  const image = await loadImage(from);
  const w = Math.min(width, image.width);
  const h = Math.round((image.height / image.width) * w);
  const canvas = createCanvas(w, h);
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(image, 0, 0, w, h);
  mkdirSync(path.dirname(to), { recursive: true });
  const data = canvas.toBuffer("image/webp", quality);
  writeFileSync(to, data);
  console.log(`${path.relative(root, to)}  ${w}×${h}  ${Math.round(data.length / 1024)} KB`);
}

const themes = run("themes", "--json");
const ids = JSON.parse(themes).map((t) => t.id);

for (const id of ids) {
  await webp(sheet(id, ["today", "streaks", "stats", "detail"], 0.4), path.join(root, "public/gallery", `${id}.webp`), 1280);
}
const hero = sheet("marker", ["today", "streaks", "stats", "detail", "light"], 0.55);
await webp(hero, path.join(root, "public/gallery/hero.webp"), 2100, 86);
await webp(hero, path.join(root, "docs/showcase.webp"), 2100, 86);

// Share cards: the middle of the hero strip, cropped to 1200×630.
{
  const image = await loadImage(hero);
  const canvas = createCanvas(1200, 630);
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingQuality = "high";
  const scale = 760 / image.height;
  ctx.fillStyle = "#f2f2f6";
  ctx.fillRect(0, 0, 1200, 630);
  ctx.drawImage(image, (1200 - image.width * scale) / 2 + 190, (630 - image.height * scale) / 2, image.width * scale, image.height * scale);
  const data = canvas.toBuffer("image/jpeg", 88);
  for (const name of ["opengraph-image.jpg", "twitter-image.jpg"]) writeFileSync(path.join(root, "app", name), data);
  console.log(`app/opengraph-image.jpg  1200×630  ${Math.round(data.length / 1024)} KB`);
}

// The plugin's icon: a marker-drawn phone on the theme's blue.
{
  const size = 512;
  const canvas = createCanvas(size, size);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#2B3FE0";
  ctx.beginPath();
  ctx.roundRect(0, 0, size, size, 112);
  ctx.fill();
  ctx.translate(size / 2, size / 2);
  ctx.rotate(-0.14);
  ctx.fillStyle = "#F4F1EA";
  ctx.beginPath();
  ctx.roundRect(-112, -178, 224, 356, 46);
  ctx.fill();
  ctx.fillStyle = "#2B3FE0";
  ctx.beginPath();
  ctx.roundRect(-42, -154, 84, 22, 11);
  ctx.fill();
  ctx.lineCap = "round";
  ctx.lineWidth = 22;
  ctx.strokeStyle = "#2B3FE0";
  ctx.beginPath();
  ctx.moveTo(-64, -40);
  ctx.lineTo(64, -40);
  ctx.moveTo(-64, 12);
  ctx.lineTo(30, 12);
  ctx.stroke();
  ctx.strokeStyle = "#FF4FA3";
  ctx.beginPath();
  ctx.moveTo(-66, 72);
  ctx.quadraticCurveTo(0, 56, 66, 70);
  ctx.stroke();
  writeFileSync(path.join(root, ".claude-plugin/icon.png"), canvas.toBuffer("image/png"));
  console.log(".claude-plugin/icon.png  512×512");
}

rmSync(work, { recursive: true, force: true });
