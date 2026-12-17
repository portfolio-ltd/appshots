# AppShots

**Store screenshots that look designed, from one command.**

AppShots turns raw simulator captures into App Store and Google Play screenshots with real art direction: hand-drawn outlines, considered type, a different composition for each screenshot, and the exact pixel sizes each store accepts. It runs as a CLI, as a skill for your coding agent, and as a studio in the browser. All three share one renderer.

[![CI](https://github.com/portfolio-ltd/appshots/actions/workflows/ci.yml/badge.svg)](https://github.com/portfolio-ltd/appshots/actions/workflows/ci.yml)
[![npm: appshots-cli](https://img.shields.io/npm/v/appshots-cli?label=appshots-cli)](https://www.npmjs.com/package/appshots-cli)
[![License: AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-blue.svg)](LICENSE)

![Five App Store screenshots of a habit tracker in the Marker theme: blue hand-drawn phone outlines, orange crayon shapes and underlined headlines on paper](docs/showcase.webp)

That image is the output of `appshots render` on five raw captures. No design tool was opened.

## Quick start

You need Node.js 20 or newer, and a folder of plain captures of your app (no frames, no captions).

```bash
npx appshots-cli init ./screenshots   # writes appshots.json from the captures it finds
npx appshots-cli try                  # one image: your screens in every theme
npx appshots-cli render               # the store-size files, plus a contact sheet
```

`init` reads each capture's pixel size, works out the device, and writes one caption slot per screen. Write the captions, pick a theme from the `try` sheet, render.

```json
{
  "theme": "marker",
  "devices": {
    "ios-iphone-6.9": "screenshots/iphone-{key}.png",
    "play-phone": "screenshots/android-{key}.png"
  },
  "shots": [
    { "key": "today", "headline": "Tap once.\n*Keep the chain.*" },
    { "key": "stats", "headline": "Know what's\n*working*", "subheading": "Momentum, best days and more." }
  ]
}
```

`*Asterisks*` mark the words that carry the point; each theme underlines, highlights, boxes or re-typesets them. The full reference is in [cli/README.md](cli/README.md).

## Let your coding agent do it

The repo is also an agent skill. It teaches the agent the whole job: look at each capture, write captions that sell the screen, choose a theme that suits the app, render, look at the contact sheet and fix what is off.

Claude Code:

```
/plugin install appshots --marketplace portfolio-ltd/appshots
```

Any agent that reads the open skills format (Codex, Cursor, Gemini CLI and others):

```bash
npx skills add portfolio-ltd/appshots
```

Then ask for "store screenshots for this app".

**From a reference.** Paste screenshots you like into the session (another listing, a saved design) and ask for yours in that style. The agent reads the reference's colours with `appshots colors`, picks the closest theme, mirrors its composition screenshot by screenshot, renders for every device you list (iPhone, iPad, iPhone Duo, Apple Watch, Android phones and tablets) and compares the result with the reference. It carries over the style, not the other app's artwork or wording.

For an agent without skill support, this rule in its instructions file does the same:

```
For store screenshots, use appshots-cli (npx appshots-cli@2 help). Read
https://raw.githubusercontent.com/portfolio-ltd/appshots/main/skills/appshots/SKILL.md
first and follow it.
```

## Themes

Eleven themes. A theme sets the type pairing, how the device is drawn, how key words are marked, and a composition for each position in the set. Each has several palettes, and your brand colour drops in with `"colors": { "accent": "#…" }`.

| | |
| --- | --- |
| ![marker](public/gallery/marker.webp) **marker**: hand-drawn outlines, crayon shapes, paper | ![editorial](public/gallery/editorial.webp) **editorial**: black on white, serif accents, line-drawn devices |
| ![bubbly](public/gallery/bubbly.webp) **bubbly**: pastel, rounded type, a line through the set | ![night-glow](public/gallery/night-glow.webp) **night-glow**: near-black with coloured light |
| ![aurora](public/gallery/aurora.webp) **aurora**: grainy mesh gradient, serif italic key words | ![brutal](public/gallery/brutal.webp) **brutal**: flat colour, thick outlines, hard shadows |
| ![soft-daylight](public/gallery/soft-daylight.webp) **soft-daylight**: pale, quiet, clean | ![swiss](public/gallery/swiss.webp) **swiss**: huge type on a strict left edge, numbered |
| ![terminal](public/gallery/terminal.webp) **terminal**: grid, monospace, wireframe device | ![pop](public/gallery/pop.webp) **pop**: one hue in alternating bold and pale panels |
| ![retro](public/gallery/retro.webp) **retro**: sunburst, warm print colours, grain | |

Every image above is the same four captures and the same captions.

## What it takes care of

- **Exact store sizes.** iPhone, iPad, Apple Watch, Android phones and tablets, Chromebook, Wear OS, Android TV, Automotive, XR and the Play feature graphic. `appshots devices` lists them.
- **Files the stores accept.** PNG without an alpha channel (App Store Connect rejects the RGBA files most tools write), JPEG when a PNG would pass Google Play's size limit.
- **Store rules.** `appshots check` flags prices, rankings, calls to action, Apple recognitions, type-only sets and unreadable caption colours before review does. Ratings and testimonials, which Google Play does not allow, are left out of Play images automatically.
- **Both stores from one file.** A screen is captioned once and rendered for every device. `locales` adds translations.
- **fastlane.** `appshots render --fastlane` writes straight into the folders `deliver` and `supply` upload from.
- **The same pixels every time.** Every hand-drawn wobble comes from a seed, so a set can live in git and be regenerated in CI.

```yaml
# .github/workflows/screenshots.yml
- run: npx appshots-cli@2 render --strict
- uses: actions/upload-artifact@v4
  with:
    name: store-screenshots
    path: appshots-out
```

## The studio

[appshots.portfolio.ltd/studio](https://appshots.portfolio.ltd/studio) is the same renderer in a browser tab: drop captures, pick a theme, type captions, download a ZIP. Nothing is uploaded; there is no server. The ZIP also holds `appshots.json` and your captures, so `npx appshots-cli render` reproduces it from a terminal later.

## How it compares

There are good tools in each of these groups, and some do things AppShots does not, such as 3D device mockups or free-form layout.

| Approach | A whole set takes | Needs | The UI shown is | Store-rule checks |
| --- | --- | --- | --- | --- |
| **AppShots** | One command, or your coding agent | Nothing but Node | Your real captures | Built in |
| Browser-based generators | Manual, per screenshot | A browser session, often an account | Your real captures | Rarely |
| Headless-browser toolkits | Scripted | Chrome or Playwright, a dev server | Your real captures | No |
| AI image generators | A prompt | A paid image API | Redrawn, can differ from the app | No |
| Design-tool templates | Manual, per screenshot | A design tool and its export step | Your real captures | No |

## How it works

```
appshots.json ──▶ resolveDesign ──▶ buildScene ──▶ drawScene ──▶ PNG
   (config)        (theme + overrides)  (pure layout)   (canvas)
```

- `lib/config.ts`: the config model, validation, store-rule checks and output planning.
- `lib/themes.ts`: the eleven themes as data.
- `lib/render/scene.ts`: turns one screenshot's design into a flat list of drawing operations. Pure and seeded: no canvas, no DOM, no randomness that is not derived from the seed.
- `lib/render/draw.ts`: the only file that touches a canvas. It uses the standard 2D context, which browsers and [`@napi-rs/canvas`](https://github.com/Brooooooklyn/canvas) both implement, so the CLI and the studio draw the same pixels.
- `cli/`: the `appshots-cli` package. `skills/appshots/`: the agent skill. `app/`: the site and studio, a static Next.js export.

## Development

```bash
npm install
npm run dev                         # the site and studio at http://localhost:3000

cd cli && npm install
npm run build                       # bundles dist/cli.mjs
node dist/cli.mjs render example/appshots.json
npm run gallery                     # re-renders the images in this README and on the site
```

Before opening a pull request: `npm run lint && npm run typecheck && npm test && npm run build`. See [CONTRIBUTING.md](CONTRIBUTING.md).

## Upgrading from 1.x

`appshots-cli` 2 is a new renderer and a new config. `"template"` is now `"theme"` and the looks are new; `style` keys changed (`appshots schema` prints them all); captions take `*emphasis*`. `appshots check` names every key it no longer accepts.

## License

[AGPL-3.0](LICENSE). The bundled typefaces are under the SIL Open Font License. AppShots is not affiliated with Apple or Google.
