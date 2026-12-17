import type { FontId } from "../typefaces";

/**
 * Caption layout: parsing `*emphasis*`, wrapping lines that mix two type
 * styles, shrinking to fit, and balancing ragged lines. Pure — widths come
 * from a `measure` callback so this runs the same in a browser, in Node and
 * in tests.
 */

export interface FontSpec {
  font: FontId;
  weight: number;
  /** px */
  size: number;
  italic?: boolean;
  /** Letter spacing in em. */
  tracking?: number;
}

export type Measure = (text: string, font: FontSpec) => number;

export interface Segment { text: string; em: boolean }

/** An unbreakable piece of a line: a word, or one CJK character with its punctuation. */
export interface Unit {
  segs: Segment[];
  /** Whether a space separates it from the unit before. */
  space: boolean;
}

const CJK = /[⺀-鿿가-힯豈-﫿＀-￯]/;
/** Characters that must not start a line (closing brackets, full stops, small kana…). */
const NO_LINE_START = /[、。，．！？：；）」』】〉》ー々ぁぃぅぇぉっゃゅょァィゥェォッャュョ!?,.:;)\]}%]/;

/** Splits `text` into paragraphs of units. `*like this*` marks emphasis; `\*` is a literal asterisk. */
export function parseRich(text: string): Unit[][] {
  return text.split("\n").map((paragraph) => {
    const units: Unit[] = [];
    let segs: Segment[] = [];
    let buf = "";
    let em = false;
    let space = false;
    let prev = "";
    const flushSeg = () => {
      if (buf) segs.push({ text: buf, em });
      buf = "";
    };
    const flushUnit = (nextSpace: boolean) => {
      flushSeg();
      if (segs.length) units.push({ segs, space });
      if (segs.length || nextSpace) space = nextSpace;
      segs = [];
    };
    const chars = Array.from(paragraph);
    for (let i = 0; i < chars.length; i++) {
      const c = chars[i];
      if (c === "\\" && chars[i + 1] === "*") {
        buf += "*";
        prev = "*";
        i++;
      } else if (c === "*") {
        flushSeg();
        em = !em;
      } else if (/\s/.test(c)) {
        flushUnit(true);
        prev = c;
      } else {
        const started = buf.length > 0 || segs.length > 0;
        if (started && (CJK.test(c) || CJK.test(prev)) && !NO_LINE_START.test(c)) flushUnit(false);
        buf += c;
        prev = c;
      }
    }
    flushUnit(false);
    return units;
  });
}

/** The caption with emphasis markers removed, for word counts and alt text. */
export function plainText(text: string): string {
  return parseRich(text)
    .map((units) => units.map((u, i) => (i > 0 && u.space ? " " : "") + u.segs.map((s) => s.text).join("")).join(""))
    .join("\n");
}

export interface Run {
  text: string;
  em: boolean;
  font: FontSpec;
  /** Left edge, relative to the line's own left edge. */
  x: number;
  width: number;
}

export interface Line {
  runs: Run[];
  width: number;
  /** The largest font size on the line. */
  size: number;
  height: number;
}

export interface RichBlock {
  lines: Line[];
  width: number;
  height: number;
  /** Base font size after shrinking to fit. */
  size: number;
}

export interface RichStyle {
  base: FontSpec;
  /** How emphasised words differ from `base`. `scale` multiplies the size. */
  em?: Partial<Omit<FontSpec, "size">> & { scale?: number };
  /** Line height as a multiple of the line's largest font size. */
  leading: number;
  upper?: boolean;
}

function fontsFor(style: RichStyle, size: number): { base: FontSpec; em: FontSpec } {
  const base = { ...style.base, size };
  const { scale = 1, ...rest } = style.em ?? {};
  // Only the keys a theme actually sets: an explicit `undefined` must not blank out the base font.
  const overrides = Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined));
  return { base, em: { ...base, ...overrides, size: size * scale } };
}

interface Sized { unit: Unit; width: number; size: number }

function wrapUnits(units: Sized[], maxWidth: number, spaceWidth: (a: Sized, b: Sized) => number): Sized[][] {
  const lines: Sized[][] = [];
  let line: Sized[] = [];
  let width = 0;
  for (const u of units) {
    const gap = line.length && u.unit.space ? spaceWidth(line[line.length - 1], u) : 0;
    if (line.length && width + gap + u.width > maxWidth) {
      lines.push(line);
      line = [u];
      width = u.width;
    } else {
      line.push(u);
      width += gap + u.width;
    }
  }
  if (line.length) lines.push(line);
  return lines;
}

/**
 * Lays `text` out in at most `maxLines` lines no wider than `maxWidth`,
 * shrinking the type (down to 45%) until it fits. Returns null for empty text.
 */
export function layoutRich(
  text: string,
  style: RichStyle,
  maxWidth: number,
  maxLines: number,
  measure: Measure,
): RichBlock | null {
  const source = style.upper ? text.toUpperCase() : text;
  const paragraphs = parseRich(source).filter((p) => p.length > 0);
  if (paragraphs.length === 0) return null;

  const build = (size: number) => {
    const fonts = fontsFor(style, size);
    const fontOf = (s: Segment) => (s.em ? fonts.em : fonts.base);
    const sized = paragraphs.map((p) =>
      p.map((unit): Sized => ({
        unit,
        width: unit.segs.reduce((w, s) => w + measure(s.text, fontOf(s)), 0),
        size: Math.max(...unit.segs.map((s) => fontOf(s).size)),
      })),
    );
    // A space between two styles takes the width of the smaller one.
    const spaceWidth = (a: Sized, b: Sized) => {
      const sa = a.unit.segs[a.unit.segs.length - 1];
      const sb = b.unit.segs[0];
      return measure(" ", fontOf(sa).size <= fontOf(sb).size ? fontOf(sa) : fontOf(sb));
    };
    return { fonts, fontOf, sized, spaceWidth };
  };

  const minSize = style.base.size * 0.45;
  let size = style.base.size;
  let state = build(size);
  let wrapped = state.sized.map((p) => wrapUnits(p, maxWidth, state.spaceWidth));
  const tooBig = () =>
    wrapped.reduce((n, p) => n + p.length, 0) > maxLines ||
    state.sized.some((p) => p.some((u) => u.width > maxWidth));
  while (tooBig() && size > minSize) {
    size = Math.max(minSize, size * 0.94);
    state = build(size);
    wrapped = state.sized.map((p) => wrapUnits(p, maxWidth, state.spaceWidth));
  }

  // Balance each paragraph: the narrowest wrap width that keeps its line count,
  // so a caption never ends on one orphaned word.
  wrapped = wrapped.map((lines, i) => {
    if (lines.length < 2) return lines;
    const units = state.sized[i];
    const widest = Math.max(...units.map((u) => u.width));
    let lo = Math.max(maxWidth * 0.4, Math.min(widest, maxWidth));
    let hi = maxWidth;
    for (let k = 0; k < 12; k++) {
      const mid = (lo + hi) / 2;
      if (wrapUnits(units, mid, state.spaceWidth).length > lines.length) lo = mid;
      else hi = mid;
    }
    return wrapUnits(units, hi, state.spaceWidth);
  });

  const lines: Line[] = [];
  for (const paragraph of wrapped) {
    for (const lineUnits of paragraph) {
      // Merge neighbours that share a style into one run, so kerning and
      // ligatures across a space survive.
      const runs: Run[] = [];
      let x = 0;
      let pending: { text: string; em: boolean } | null = null;
      const flush = () => {
        if (!pending) return;
        const font = state.fontOf(pending);
        const width = measure(pending.text, font);
        runs.push({ text: pending.text, em: pending.em, font, x, width });
        x += width;
        pending = null;
      };
      lineUnits.forEach((u, ui) => {
        u.unit.segs.forEach((seg, si) => {
          const spaced = ui > 0 && si === 0 && u.unit.space;
          if (pending && pending.em === seg.em) {
            pending.text += (spaced ? " " : "") + seg.text;
            return;
          }
          const before = pending;
          flush();
          if (spaced && before) x += state.spaceWidth(lineUnits[ui - 1], u);
          pending = { text: seg.text, em: seg.em };
        });
      });
      flush();
      const lineSize = Math.max(...runs.map((r) => r.font.size));
      lines.push({ runs, width: x, size: lineSize, height: lineSize * style.leading });
    }
  }

  return {
    lines,
    width: Math.max(...lines.map((l) => l.width)),
    height: lines.reduce((h, l) => h + l.height, 0),
    size,
  };
}

/** Share of the em square above the baseline that capital letters occupy, near enough for every bundled face. */
export const CAP_HEIGHT = 0.7;

/** Baseline of a line whose top is at `top`: capitals sit centred in the line box. */
export function baselineOf(line: Line, top: number): number {
  return top + line.height / 2 + (line.size * CAP_HEIGHT) / 2;
}
