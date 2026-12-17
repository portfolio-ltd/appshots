# Contributing to AppShots

Thanks for helping. Bug reports, store-spec corrections, new themes, device frames and docs fixes are all welcome.

## Getting set up

```bash
npm install
npm run dev                 # the site and studio at http://localhost:3000

cd cli
npm install
npm run build               # bundles dist/cli.mjs
node dist/cli.mjs render example/appshots.json
```

There is no backend and no environment configuration.

## Before opening a pull request

```bash
npm run lint && npm run typecheck && npm test && npm run build
cd cli && npm run typecheck && npm run build && npm run example
```

CI runs the same commands. For anything that changes rendering, also look at the result: render the example, open `cli/example/out/preview/ios-iphone-6.9.png`, and put before and after images in the pull request. The studio and the CLI share one renderer, so either is a reliable check.

## Where things live

- **Config:** `lib/config.ts` is the `appshots.json` model: types, validation, how one screenshot's design is resolved, output planning and the store-rule checks.
- **Themes:** `lib/themes.ts`. A theme is data: palettes, a type spec, a frame style, background layers and a list of per-position compositions.
- **Rendering:** `lib/render/`. `scene.ts` turns a design into a flat list of drawing operations; `decor.ts` builds the background layers; `text.ts` wraps and fits captions; `paths.ts` makes the hand-drawn shapes. All are pure and seeded. `draw.ts` is the only file that touches a canvas.
- **Devices and store specs:** `DEVICE_SPECS` in `lib/devices.ts`; frame proportions in `lib/render/geometry.ts`.
- **CLI:** `cli/src/cli.ts` (commands) and `cli/src/engine.ts` (fonts, images, encoding).
- **Studio:** `components/studio/` and `lib/studio/`. The page waits for `useHydrated()` and reads storage in lazy `useState` initialisers, so the static prerender never mismatches.
- **Agent skill:** `skills/appshots/SKILL.md`, with the plugin manifests in `.claude-plugin/`.

## Common changes

### Adding a theme

Add an entry to `THEMES` in `lib/themes.ts`. Give it at least one colourway (the tests check that every palette is valid and that captions are readable on it), a type spec that uses the bundled typefaces, and three to five `layouts` so neighbouring screenshots differ. Then:

```bash
cd cli && npm run build && npm run gallery
```

and add the theme to the tables in `README.md` and `skills/appshots/SKILL.md`.

### Adding or updating a device

1. Add an entry to `DEVICE_SPECS`. `output` must be a size the store accepts, in portrait.
2. Pick an existing `frame` or add a new `FrameKind`, with proportions in `lib/render/geometry.ts` and its details in `drawDevice` (`lib/render/draw.ts`).
3. `npm test` lays every theme out on every device.

### Changing the config

Update the types, `validateConfig` and `configSchema` together in `lib/config.ts`, then regenerate the schema the site serves:

```bash
cd cli && npm run build && node dist/cli.mjs schema > ../public/schema.json
```

A test fails if the two drift apart. Update `cli/README.md` and the skill as well: agents only know what the skill tells them.

### Store requirements changed?

Open an issue with a link to the official Apple or Google page. Spec fixes are the most valuable contributions.

## Style

- TypeScript strict mode. Prefer small pure functions for anything that is not UI.
- Nothing random that is not derived from the seed: the same config must render the same pixels.
- Match the surrounding code's naming and comment density. Comments explain *why*, not *what*.
- No new runtime dependencies without discussion. The CLI has one, and the studio's bundle is shipped to every visitor.

## License

By contributing, you agree that your contributions are licensed under the [AGPL-3.0](LICENSE).
