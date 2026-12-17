// Bundles the CLI and copies the font files it needs next to it, so the
// published package depends on nothing but the canvas binding.
import { build } from "esbuild";
import { cp, mkdir, readFile, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(path.join(root, "package.json"));
const pkg = JSON.parse(await readFile(path.join(root, "package.json"), "utf8"));

await rm(path.join(root, "dist"), { recursive: true, force: true });
await build({
  entryPoints: [path.join(root, "src/cli.ts")],
  outfile: path.join(root, "dist/cli.mjs"),
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node20",
  packages: "external",
  banner: { js: "#!/usr/bin/env node" },
  define: { __VERSION__: JSON.stringify(pkg.version) },
  logLevel: "warning",
});

// The typeface table is plain data; pull it out of the bundle's source rather than duplicating it here.
const source = await readFile(path.join(root, "../lib/typefaces.ts"), "utf8");
const faces = [...source.matchAll(/pkg: "([^"]+)", weights: \[([^\]]+)\](?:, italics: \[([^\]]+)\])?/g)].map((m) => ({
  pkg: m[1],
  weights: m[2].split(",").map((w) => w.trim()),
  italics: m[3] ? m[3].split(",").map((w) => w.trim()) : [],
}));
if (faces.length === 0) throw new Error("No typefaces found in lib/typefaces.ts");

const fontsDir = path.join(root, "dist/fonts");
await mkdir(fontsDir, { recursive: true });
let copied = 0;
for (const face of faces) {
  const dir = path.join(path.dirname(require.resolve(`@fontsource/${face.pkg}/package.json`)), "files");
  const styles = [...face.weights.map((w) => [w, "normal"]), ...face.italics.map((w) => [w, "italic"])];
  for (const [weight, style] of styles) {
    for (const subset of ["latin", "latin-ext"]) {
      const file = `${face.pkg}-${subset}-${weight}-${style}.woff2`;
      if (!existsSync(path.join(dir, file))) {
        if (subset === "latin") throw new Error(`Missing font file ${file}`);
        continue;
      }
      await cp(path.join(dir, file), path.join(fontsDir, file));
      copied++;
    }
  }
}
console.log(`Built dist/cli.mjs and copied ${copied} font files.`);
