import {
  Bricolage_Grotesque,
  Caveat,
  Fraunces,
  Fredoka,
  Instrument_Serif,
  Inter,
  JetBrains_Mono,
  Plus_Jakarta_Sans,
  Space_Grotesk,
} from "next/font/google";
import { FONT_IDS, TYPEFACES, type FontId } from "./typefaces";

// The nine families of `lib/typefaces.ts`, self-hosted by next/font at build
// time. Three of them double as the site's own type and are preloaded; the
// rest are only fetched when the studio draws with them.

// next/font reads these options at build time, so each call spells them out as literals.
const inter = Inter({ variable: "--font-inter", subsets: ["latin", "latin-ext"], display: "swap" });
const bricolage = Bricolage_Grotesque({ variable: "--font-bricolage", subsets: ["latin", "latin-ext"], display: "swap" });
const jetbrainsMono = JetBrains_Mono({ variable: "--font-mono", subsets: ["latin", "latin-ext"], display: "swap" });
const jakarta = Plus_Jakarta_Sans({ subsets: ["latin", "latin-ext"], display: "swap", preload: false, adjustFontFallback: false });
const instrumentSerif = Instrument_Serif({ subsets: ["latin", "latin-ext"], display: "swap", preload: false, adjustFontFallback: false, weight: "400", style: ["normal", "italic"] });
const fraunces = Fraunces({ subsets: ["latin", "latin-ext"], display: "swap", preload: false, adjustFontFallback: false, style: ["normal", "italic"] });
const fredoka = Fredoka({ subsets: ["latin", "latin-ext"], display: "swap", preload: false, adjustFontFallback: false });
const spaceGrotesk = Space_Grotesk({ subsets: ["latin", "latin-ext"], display: "swap", preload: false, adjustFontFallback: false });
const caveat = Caveat({ subsets: ["latin", "latin-ext"], display: "swap", preload: false, adjustFontFallback: false });

export const fontVariables = [inter, bricolage, jetbrainsMono].map((f) => f.variable).join(" ");

/** CSS font-family for each typeface, as the renderer wants it. */
export const RENDER_FONTS: Record<FontId, string> = {
  grotesk: bricolage.style.fontFamily,
  sans: inter.style.fontFamily,
  display: jakarta.style.fontFamily,
  serif: instrumentSerif.style.fontFamily,
  soft: fraunces.style.fontFamily,
  rounded: fredoka.style.fontFamily,
  tech: spaceGrotesk.style.fontFamily,
  mono: jetbrainsMono.style.fontFamily,
  hand: caveat.style.fontFamily,
};

let loading: Promise<void> | null = null;

/**
 * Canvas text falls back to a system font, silently, when a web font has not
 * arrived yet, and the caption is then measured and wrapped wrongly. Every
 * render waits for this first.
 */
export function ensureRenderFonts(): Promise<void> {
  if (typeof document === "undefined" || !document.fonts) return Promise.resolve();
  loading ??= Promise.all(
    FONT_IDS.flatMap((id) => {
      const face = TYPEFACES[id];
      return [
        ...face.weights.map((w) => `${w} 32px ${RENDER_FONTS[id]}`),
        ...(face.italics ?? []).map((w) => `italic ${w} 32px ${RENDER_FONTS[id]}`),
      ].map((font) => document.fonts.load(font).catch(() => undefined));
    }),
  ).then(() => undefined);
  return loading;
}
