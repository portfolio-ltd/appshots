<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

# Project notes

- Fully static, client-only app (`output: "export"`): no API routes, server actions, middleware or env secrets.
- `lib/render/` is the single renderer shared by the studio preview, the studio export and the CLI (`cli/`). Only `draw.ts` may touch a canvas; `scene.ts`, `decor.ts`, `text.ts`, `paths.ts` and `geometry.ts` stay pure (no canvas, no DOM, randomness only from the seed), with unit tests in `tests/`.
- `lib/config.ts` is the `appshots.json` model for all three surfaces. After changing it, regenerate `public/schema.json` with `node cli/dist/cli.mjs schema` (a test compares them) and update `skills/appshots/SKILL.md` and `cli/README.md`.
- After changing how anything is drawn, rebuild the CLI and look at the output: `cd cli && npm run build && npm run gallery`.
- Pages that read the local draft gate on `useHydrated()` and read storage in lazy `useState` initialisers — don't `setState` synchronously inside effects (the lint config rejects it).
- Before finishing: `npm run lint && npm run typecheck && npm test && npm run build`, and in `cli/`: `npm run typecheck && npm run build && npm run example`.
