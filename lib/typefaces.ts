/**
 * The bundled typefaces. All are SIL Open Font License families: the CLI ships
 * the files (copied from @fontsource at build time) and the web app loads the
 * same families through next/font, so both render the same letterforms.
 */

export type FontId = "grotesk" | "sans" | "display" | "serif" | "soft" | "rounded" | "tech" | "mono" | "hand";

export interface Typeface {
  label: string;
  /** @fontsource package name, also the file-name prefix. */
  pkg: string;
  weights: number[];
  /** Weights that also ship an italic. */
  italics?: number[];
}

export const TYPEFACES: Record<FontId, Typeface> = {
  grotesk: { label: "Bricolage Grotesque", pkg: "bricolage-grotesque", weights: [500, 700, 800] },
  sans: { label: "Inter", pkg: "inter", weights: [500, 600, 700, 800] },
  display: { label: "Plus Jakarta Sans", pkg: "plus-jakarta-sans", weights: [500, 700, 800] },
  serif: { label: "Instrument Serif", pkg: "instrument-serif", weights: [400], italics: [400] },
  soft: { label: "Fraunces", pkg: "fraunces", weights: [400, 600, 900], italics: [400, 900] },
  rounded: { label: "Fredoka", pkg: "fredoka", weights: [500, 600, 700] },
  tech: { label: "Space Grotesk", pkg: "space-grotesk", weights: [500, 700] },
  mono: { label: "JetBrains Mono", pkg: "jetbrains-mono", weights: [500, 700, 800] },
  hand: { label: "Caveat", pkg: "caveat", weights: [600, 700] },
};

export const FONT_IDS = Object.keys(TYPEFACES) as FontId[];

/** The bundled weight closest to `weight`. */
export function nearestWeight(font: FontId, weight: number): number {
  return TYPEFACES[font].weights.reduce((best, w) => (Math.abs(w - weight) < Math.abs(best - weight) ? w : best));
}
