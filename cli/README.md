# appshots-cli

**Store screenshots that look designed, from one command.**

Turns raw captures of your app into App Store and Google Play screenshots with real art direction: hand-drawn outlines, considered type, a different composition for each screenshot, at the exact pixel sizes each store accepts. Plain Node: no browser, no API key, no network.

![Five App Store screenshots of a habit tracker in the Marker theme](https://raw.githubusercontent.com/portfolio-ltd/appshots/main/docs/showcase.webp)

## Quick start

```bash
npx appshots-cli init ./screenshots   # writes appshots.json from the captures it finds
npx appshots-cli try                  # one image: your screens in every theme
npx appshots-cli render               # the store-size files, plus a contact sheet
```

Requires Node.js 20+. Install it in a project with `npm install --save-dev appshots-cli`; the command is `appshots`.

Captures are plain screenshots of the running app, without frames or captions:

```bash
xcrun simctl io booted screenshot screenshots/app-today.png   # iOS simulator
adb exec-out screencap -p > screenshots/app-today.png         # Android
```

## Commands

| Command | What it does |
| --- | --- |
| `appshots init [folder]` | Scan a folder for captures and write `appshots.json`: devices guessed from pixel sizes, one caption slot per screen. `-t <theme>` and `-n <app name>` set those; `-f` overwrites |
| `appshots try [config]` | Write `themes.png`: your first screens in every theme. `-t <theme>` shows that theme's palettes instead; `--count <n>` sets how many screens |
| `appshots render [config]` | Render every screenshot at store size, and a contact sheet per device in `preview/` |
| `appshots check [config]` | Validate the config and check it against App Store and Google Play rules |
| `appshots colors <image…>` | Read the colours of a reference picture and print them as a `"colors"` block for the config |
| `appshots themes` | List themes and their palettes |
| `appshots devices` | List device ids, pixel sizes and how many images each store takes |
| `appshots schema` | Print the JSON Schema for `appshots.json` |

Run with no command in a folder that has an `appshots.json` and it renders.

| Option | |
| --- | --- |
| `-c, --config <file>` | Config file. Default `appshots.json` |
| `-o, --out <folder>` | Output folder. Default: `out` in the config, or `appshots-out` |
| `-d, --device <id>` | Only this device. Repeat or comma-separate |
| `-s, --shot <key>` | Only this screenshot |
| `-l, --locale <code>` | Only this locale |
| `--scale <0–1>` | A faster, smaller draft with the same layout |
| `--fastlane [folder]` | Write into fastlane's `screenshots/` and `metadata/android/` layout. Default folder `fastlane` |
| `--no-preview` | Skip the contact sheets |
| `-w, --watch` | Re-render when the config or a capture changes |
| `--strict` | Exit 1 when a store-rule warning is found |
| `--json` | Machine-readable output |

`render` exits 1 when a capture is missing, so CI catches it.

## appshots.json

```json
{
  "$schema": "https://appshots.portfolio.ltd/schema.json",
  "app": { "name": "Notchday", "icon": "assets/icon.png" },
  "theme": "marker",
  "palette": "cobalt",
  "colors": { "accent": "#F2571B" },
  "devices": {
    "ios-iphone-6.9": "screenshots/iphone-{key}.png",
    "play-phone": { "files": "screenshots/android-{key}.png", "style": { "frame": "card" } },
    "play-feature-graphic": { "files": "screenshots/android-{key}.png", "headline": "Habits that *stick*" }
  },
  "shots": [
    { "key": "today", "headline": "Tap once.\n*Keep the chain.*", "kicker": "Habit tracker" },
    { "key": "streaks", "headline": "Months of progress\n*at a glance*", "layout": "duo", "with": "stats" },
    { "key": "stats", "headline": "Know what's\n*working*", "subheading": "Momentum, best days and more." }
  ],
  "locales": {
    "de-DE": { "today": { "headline": "Einmal tippen.\n*Dranbleiben.*" } }
  }
}
```

- **`shots`** are your app's screens in store order. Each is captioned once and rendered for every device. `key` fills `{key}` in each device's file pattern and names the output file.
- **`devices`** maps a device id to its captures, relative to the config. A capture in another image format than the pattern says is still found. Single-image devices such as `play-feature-graphic` use the first shot and can carry their own caption.
- **`theme`** and **`palette`** set the look; **`colors`** overrides palette roles (`bg`, `bg2`, `ink`, `sub`, `accent`, `pop`, `frame`, `card`, `onAccent`), for the set or for one shot.
- **`locales`** translates captions per shot key. With translations, the config's own language is rendered too, under `locale` (default `en-US`). Use `{locale}` in a file pattern when the captures are localized.
- **`seed`** (an integer) reshuffles every seeded detail, such as blob shapes and where sparkles land.

### Captions

`*Asterisks*` emphasise words: themes underline, highlight, box or re-typeset them. `\n` breaks the line. Text that does not fit is balanced across lines, then shrunk.

| Key | What it adds |
| --- | --- |
| `headline`, `subheading` | The caption. Aim for 2 to 5 words in the headline |
| `kicker` | A short label above the headline |
| `logo: true` | App icon and name above the caption |
| `badge` | A sticker on the device's corner, such as `"No ads\never"` |
| `rating` | Five stars: `4.8`, or `{ "stars": 5, "label": "4.8 · 12K ratings" }` |
| `laurel` | Text between laurel branches |
| `quote` | A testimonial card: `{ "text": "…", "by": "Name, source" }` |
| `stickers` | Your own images: `[{ "src": "art/star.png", "x": 80, "y": 20, "size": 20, "rotate": 8 }]` |

Google Play allows no ratings, testimonials or awards in screenshots, so `rating`, `laurel` and `quote` are left out of Play images.

### Style

Themes vary the composition from one screenshot to the next. Override a key on one shot, for the whole set under `"style"`, or for one device under `devices.<id>.style`.

| Key | Values |
| --- | --- |
| `layout` | `stack` (device runs off the edge), `hero` (large, tilted), `float` (whole device), `duo` (two devices), `full` (capture fills the image), `statement` (type only) |
| `text` | `top`, `bottom` |
| `align` | `left`, `center`, `right` |
| `frame` | `real`, `clay`, `outline`, `sketch`, `card` (no device) |
| `shadow` | `soft`, `hard`, `glow`, `none` |
| `tilt` | Degrees, -45 to 45 |
| `scale` | Device size in %, 40 to 200 |
| `shiftX`, `shiftY` | Nudge the device, % of the canvas |
| `headlineSize`, `subSize` | % of the theme's size, 40 to 250 |
| `decor` | Amount of ornament, 0 to 100 |
| `orientation` | `portrait`, `landscape`, where the device allows it |

## Output

```
appshots-out/app-store/iphone-6.9/01-today.png      1320×2868
appshots-out/play-store/phone/01-today.png          1080×1920
appshots-out/play-store/feature-graphic/01-today.png  1024×500
appshots-out/preview/ios-iphone-6.9.png             the whole set, side by side
```

Files are PNG without an alpha channel, which App Store Connect requires, or JPEG where a PNG would exceed Google Play's size limit.

With `--fastlane`, screenshots go where `deliver` and `supply` upload from:

```
fastlane/screenshots/en-US/01_today_iphone-6.9.png
fastlane/metadata/android/en-US/images/phoneScreenshots/01_today.png
fastlane/metadata/android/en-US/images/featureGraphic.png
```

## Store checks

`appshots check` (and every `render`) reports:

- Google Play: ranking, price and call-to-action words ("#1", "Best", "Sale", "Download now"); captions covering more than 20% of a screenshot; fewer than 4 phone screenshots.
- App Store: Apple recognitions ("App of the Day"), prices, mentions of other platforms, sets where half or more of the screenshots are type only.
- Both: more screenshots than the store takes, long or repeated headlines, caption colours that are hard to read, missing translations.

They are checks, not guarantees: review decisions are the stores'.

## In CI

```yaml
- run: npx appshots-cli@2 render --strict
- uses: actions/upload-artifact@v4
  with:
    name: store-screenshots
    path: appshots-out
```

The same config always renders the same pixels, so a changed screenshot in a pull request means the app or the captions changed.

## With a coding agent

The repository is also an agent skill that drives this CLI: it looks at the captures, writes the captions, picks a theme, renders and checks the result.

```
/plugin install appshots --marketplace portfolio-ltd/appshots     # Claude Code
npx skills add portfolio-ltd/appshots                              # other agents
```

### From a reference

Paste screenshots you like into the agent session, or point it at the files, and ask for yours "in this style". The skill has the agent read the reference's colours (`appshots colors`), pick the closest theme, mirror its composition screenshot by screenshot, render, and compare. It carries over the style, not the other app's artwork or wording.

## Upgrading from 1.x

Version 2 is a new renderer and a new config. `"template"` is now `"theme"` and the looks are new; the old `style` keys (`bgColor`, `fontId`, `deviceStyle`…) are replaced by the ones above; captions take `*emphasis*`. `appshots check` names every key it no longer accepts.

## License

AGPL-3.0. The bundled typefaces are under the SIL Open Font License. Not affiliated with Apple or Google.
