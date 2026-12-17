---
name: appshots
description: Design and render App Store and Google Play screenshots from raw app captures with appshots-cli. Use when the user wants store screenshots, a store listing refresh, a Play feature graphic, localized screenshots, or fastlane screenshot folders, or mentions appshots or appshots.json. Also use when the user shares reference screenshots from another app and wants theirs in that style. Covers writing captions, choosing a theme and layouts, matching a reference, rendering exact store sizes for every device offline, and checking the set against store rules.
---

# AppShots

`appshots-cli` turns raw captures of an app (simulator screenshots, device
screenshots) into a designed, store-size screenshot set. It draws everything
itself in Node: no browser, no API key, no network. The same `appshots.json`
always renders the same pixels.

Run it with `npx appshots-cli@2 <command>` (Node 20+). Your job is the part the
tool cannot do: look at the screens, decide what each one sells, write the
captions, choose the look, and check the result with your own eyes.

## Workflow

### 1. Find the captures

Look for raw screenshots in the project (`screenshots/`, `fastlane/screenshots`,
`marketing/`, the Desktop). They must be plain captures of the running app, at
the device's native resolution, without frames or captions. Name them
`<anything>-<key>.png` so the key says what the screen is (`shots/app-today.png`,
`shots/app-stats.png`).

If there are none, ask the user for them, or take them when a simulator or
device is attached:

```bash
xcrun simctl io booted screenshot shots/app-today.png      # iOS simulator
adb exec-out screencap -p > shots/app-today.png            # Android
```

Never invent, redraw or AI-generate app UI. Stores reject screenshots that do
not show the real app.

### 2. Look at every capture

Read each image. For each one note: what the screen does for the user, and
whether the UI is dark or light. Pick the 4 to 8 that show the most valuable
moments, and put the strongest first: only the first three appear in App Store
search results.

### 3. Write the config

```bash
npx appshots-cli@2 init shots --name "App Name"
```

This writes `appshots.json` with one entry per capture, the device guessed from
the pixel size, and placeholder captions. Then edit it: reorder `shots`, delete
the weak ones, and write real captions (rules below).

### 4. Choose the look

```bash
npx appshots-cli@2 try                 # appshots-out/themes.png: the set in every theme
npx appshots-cli@2 try -t bubbly       # one theme in each of its palettes
```

Read the image it writes. Choose the theme whose mood matches the app and whose
background contrasts with the app's own UI, set `"theme"` and optionally
`"palette"`, and put the app's brand colour in `"colors": { "accent": "#…" }`.

### 5. Render a draft, look at it, fix it

```bash
npx appshots-cli@2 render --scale 0.4
```

Every render also writes a contact sheet per device to
`appshots-out/preview/<device>.png`. **Read that image after every render.**
Check that each caption is readable at thumbnail size, nothing important in the
UI is cropped or covered, and neighbouring screenshots do not look identical.
Adjust the config and render again. Two or three rounds is normal.

### 6. Check and deliver

```bash
npx appshots-cli@2 check               # store rules; add --strict to fail on warnings
npx appshots-cli@2 render              # full size, PNG without alpha
npx appshots-cli@2 render --fastlane   # or straight into fastlane/ for deliver and supply
```

Tell the user where the files are and show them the contact sheet.

## Matching a reference

When the user shares screenshots they like (another app's store listing, a
design they saved), carry over the *style*: colours, type mood, composition and
rhythm. Do not copy the other app's artwork, wording, logo or name.

1. **Look at the reference** and write down, for the set as a whole:
   - background: paper, flat colour, gradient, dark, pattern
   - type: heavy sans, light serif, rounded, monospace, handwritten; how the key words are marked (underline, highlight, box, italic serif, colour)
   - device: realistic, single-colour clay, line drawing, hand-drawn, or none; whole or cropped; tilted or straight; one or two
   - caption: above or below, centred or left
   - ornaments: sparkles, blobs, a line running through the set, grain, none
   - extras: badges, star ratings, laurels, testimonial cards, an app icon row
   - rhythm: what changes from one screenshot to the next
2. **Read its colours.** If the reference is a file, run
   `npx appshots-cli@2 colors reference.png`. It prints the picture's colours
   and a starting `"colors"` block. `bg` is reliable (it is read from the
   picture's edges). `ink` and `accent` are guesses that can pick up the
   pictured app's own UI, so check them against what you see and take the
   right hex from the list. If the reference was pasted and is not on disk,
   estimate the colours by eye.
3. **Pick the closest theme**, then override what differs:

   | The reference has | Start from | Then set |
   | --- | --- | --- |
   | Marker or crayon drawing, paper, underlined words | `marker` | `colors.ink` (the line colour), `colors.accent` (the crayon) |
   | Black and white, serif mixed with sans, line-drawn phone | `editorial` | palette `noir` when it is dark |
   | Pastel, rounded type, a line threading through | `bubbly` | `colors.bg`, `colors.accent` |
   | Dark with coloured light | `night-glow` | `colors.accent` |
   | Soft multi-colour gradient | `aurora` | `colors.bg`, `colors.bg2`, `colors.accent` |
   | Flat colour, thick black outlines, hard shadows | `brutal` | `colors.bg` |
   | Pale and quiet, realistic device | `soft-daylight` | `colors.bg`, `colors.accent` |
   | Huge left-aligned type, numbered, no ornament | `swiss` | `colors.accent` |
   | Grid, monospace, neon | `terminal` | `colors.accent` |
   | One brand colour, bold and pale panels alternating | `pop` | `colors.accent` |
   | Sunburst, warm print colours, grain | `retro` | `colors.bg`, `colors.accent` |

   Top-level `"style"` changes the whole set: `frame` for the device
   treatment, `align`, `shadow`, `decor` (0 removes the ornaments).
4. **Mirror the rhythm** shot by shot: give each screenshot the `layout`,
   `text` position, `tilt` and `scale` of the reference screenshot in the same
   position, and add the same kind of extras (`kicker`, `badge`, `rating`,
   `laurel`, `quote`, `logo`) where the reference has them and the user can
   supply true content for them.
5. **Render a draft and compare** it with the reference side by side. Fix the
   biggest difference first. Stop after three rounds and tell the user plainly
   what the renderer cannot reproduce: custom illustration, 3D devices,
   typefaces outside its nine, free-form collage.

## Every device from one set of captures

One `shots` list feeds every device under `devices`. Add each size the user
needs; the output folder gets one sub-folder per device, named for the store.

```json
"devices": {
  "ios-iphone-6.9": "shots/iphone-{key}.png",
  "ios-ipad-13": "shots/ipad-{key}.png",
  "ios-iphone-duo-inner": "shots/duo-{key}.png",
  "ios-watch": "shots/watch-{key}.png",
  "play-phone": "shots/android-{key}.png",
  "play-tablet-10": "shots/android-tablet-{key}.png",
  "play-feature-graphic": { "files": "shots/android-{key}.png", "headline": "Habits that *stick*" }
}
```

- Use real captures from each kind of device where they exist: an iPad
  listing must show the iPad UI. When the user only has phone captures and
  wants a quick draft of other sizes, a device may reuse another's pattern.
- A device whose capture for a shot is missing skips that shot and says so.
- Apple Watch, Wear OS and Android Automotive take the bare UI: the capture
  is fitted to the store size with no caption or frame.
- Captures need not be at the store's pixel size. The output always is.
- `-d <id>` renders one device while iterating; render them all at the end.

## Captions

- 2 to 5 words in the headline. One idea per screenshot. Write the outcome for
  the user ("Know where the money went"), not the feature name ("Analytics").
- Wrap the one or two words that carry the point in `*asterisks*`; themes
  underline, highlight, box or re-typeset them. Use `\n` to choose the line break.
- `subheading` is optional. One short line, or leave it out.
- Never repeat a headline. Keep the same voice across the set.
- Sentence case. No exclamation marks, no emoji.
- Use only claims the user can back up. Never invent ratings, awards, download
  counts, press quotes or testimonials; ask the user for real ones.

## appshots.json

```json
{
  "$schema": "https://appshots.portfolio.ltd/schema.json",
  "app": { "name": "Notchday", "icon": "assets/icon.png" },
  "theme": "marker",
  "palette": "cobalt",
  "colors": { "accent": "#2B3FE0" },
  "devices": {
    "ios-iphone-6.9": "shots/iphone-{key}.png",
    "play-phone": "shots/android-{key}.png",
    "play-feature-graphic": { "files": "shots/android-{key}.png", "headline": "Habits that *stick*" }
  },
  "shots": [
    { "key": "today", "headline": "Tap once.\n*Keep the chain.*", "kicker": "Habit tracker" },
    { "key": "streaks", "headline": "Months of progress\n*at a glance*", "layout": "duo", "with": "stats" },
    { "key": "stats", "headline": "Know what's\n*working*", "subheading": "Momentum, best days and more." },
    { "key": "reviews", "layout": "statement", "headline": "The tracker people\n*keep using*", "rating": { "stars": 5, "label": "4.8 · 12K ratings" } }
  ],
  "locales": {
    "de-DE": { "today": { "headline": "Einmal tippen.\n*Dranbleiben.*" } }
  }
}
```

- `devices` maps a device id (`appshots devices` lists them with their sizes) to
  a file pattern. `{key}` is replaced by each shot's key; `{locale}` by the
  locale, when captures are localized too.
- A shot is captioned once and rendered for every device. Missing capture files
  are skipped and reported.
- `colors` overrides palette roles: `bg`, `bg2`, `ink`, `sub`, `accent`, `pop`,
  `frame`, `card`, `onAccent`. Hex only. A shot can carry its own `colors`.

### Per-shot extras

| Key | What it adds |
| --- | --- |
| `kicker` | A short label above the headline |
| `logo: true` | App icon and name above the caption (`app.icon`, `app.name`) |
| `badge` | A sticker on the device's corner, such as `"No ads\never"` |
| `rating` | Five stars: `4.8` or `{ "stars": 5, "label": "4.8 · 12K ratings" }` |
| `laurel` | Text between laurel branches, such as `"Loved by\n2M people"` |
| `quote` | A testimonial card: `{ "text": "…", "by": "Name, source" }` |
| `stickers` | Your own images: `[{ "src": "art/star.png", "x": 80, "y": 20, "size": 20, "rotate": 8 }]` |

Google Play allows no ratings, testimonials or awards, so `rating`, `laurel`
and `quote` are left out of Play images automatically.

### Style

Each theme already varies the composition from one screenshot to the next.
Override only what needs it, on one shot, or for the whole set under `"style"`,
or for one device under `devices.<id>.style`.

| Key | Values |
| --- | --- |
| `layout` | `stack` (device runs off the edge), `hero` (large, tilted, cropped), `float` (whole device), `duo` (two devices), `full` (capture fills the canvas), `statement` (type only) |
| `text` | `top`, `bottom` |
| `align` | `left`, `center`, `right` |
| `frame` | `real`, `clay`, `outline`, `sketch`, `card` (no device) |
| `shadow` | `soft`, `hard`, `glow`, `none` |
| `tilt` | degrees, -45 to 45 |
| `scale` | device size in %, 40 to 200 |
| `shiftX`, `shiftY` | nudge the device, % of the canvas |
| `headlineSize`, `subSize` | % of the theme's size, 40 to 250 |
| `decor` | amount of ornament, 0 to 100 |
| `orientation` | `portrait`, `landscape` |

`"seed": <integer>` at the top level reshuffles every seeded detail (blob
shapes, where sparkles land) when the first arrangement is unlucky.

## Themes

| Theme | Use it for |
| --- | --- |
| `marker` | Friendly consumer apps; hand-drawn outlines, crayon shapes, paper |
| `editorial` | Premium, calm, writing and wellness apps; black on white, serif accents |
| `bubbly` | Kids, family and playful apps; pastel, rounded type, a line through the set |
| `night-glow` | Dark-UI apps; near-black with coloured light |
| `aurora` | Modern consumer and AI apps; grainy mesh gradient |
| `brutal` | Loud, opinionated tools; flat colour, thick outlines, hard shadows |
| `soft-daylight` | Productivity and health; pale, quiet, clean |
| `swiss` | Utilities and finance; huge type on a strict grid, numbered |
| `terminal` | Developer tools; grid, monospace, wireframe device |
| `pop` | One brand hue in alternating bold and pale panels |
| `retro` | Games, food, music; sunburst, warm print colours, grain |

`appshots themes` lists every theme's palettes.

## Store rules to respect

`appshots check` catches most of these, but write with them in mind:

- **Both stores**: show the real app in use. More than half of the set must be
  actual screens, so use `statement` at most once or twice.
- **App Store**: no prices or discounts, no mention of other platforms, no Apple
  recognitions ("App of the Day", "Editors' Choice"). 1 to 10 screenshots per
  size; `ios-iphone-6.9` alone is enough for every iPhone.
- **Google Play**: no "Best", "#1", "Top", "New", "Free", "Sale", download
  counts or calls to action ("Download now"). 2 to 8 phone screenshots, at
  least 4 to be eligible for recommendations. Play advises against device
  frames: set `"frame": "card"` under `devices.play-phone.style` to follow that.
  The feature graphic is 1024×500 and takes its own `headline`.

## Troubleshooting

- "not found" for a capture: the device's file pattern and the shot `key` do not
  produce the file name. Fix the pattern or the key.
- The caption shrinks or wraps badly: shorten it, or place the break with `\n`.
- The device hides the part of the UI the caption is about: change `layout`,
  flip `text`, or adjust `scale` and `shiftY`.
- Text is hard to read: pick another `palette`, or set `colors.ink`.
- Unknown key errors name the closest valid key. `appshots schema` prints the
  full JSON Schema.
