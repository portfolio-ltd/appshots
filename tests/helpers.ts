import type { Measure } from "@/lib/render/text";

/** A stand-in for canvas text measurement: every glyph is half an em wide. */
export const measure: Measure = (text, font) => [...text].length * font.size * 0.5 * (1 + (font.tracking ?? 0));
