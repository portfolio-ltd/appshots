import { describe, expect, it } from "vitest";
import { layoutRich, parseRich, plainText, type RichStyle } from "@/lib/render/text";
import { measure } from "./helpers";

const style: RichStyle = { base: { font: "sans", weight: 700, size: 100 }, leading: 1.1 };

describe("parseRich", () => {
  it("splits lines on newlines and marks emphasised words", () => {
    const lines = parseRich("Tap once.\n*Keep the chain.*");
    expect(lines).toHaveLength(2);
    expect(lines[0].flatMap((u) => u.segs).every((s) => !s.em)).toBe(true);
    expect(lines[1].flatMap((u) => u.segs).every((s) => s.em)).toBe(true);
  });

  it("keeps an escaped asterisk as text", () => {
    expect(plainText("5\\* rated")).toBe("5* rated");
  });

  it("lets CJK text break between characters", () => {
    expect(parseRich("習慣を追加")[0].length).toBeGreaterThan(1);
  });
});

describe("plainText", () => {
  it("drops the emphasis marks and keeps the words", () => {
    expect(plainText("Know what's\n*really* working")).toBe("Know what's\nreally working");
  });
});

describe("layoutRich", () => {
  it("returns null for empty text", () => {
    expect(layoutRich("  ", style, 1000, 3, measure)).toBeNull();
  });

  it("keeps the author's line breaks when they fit", () => {
    const block = layoutRich("Tap once.\n*Keep going.*", style, 2000, 3, measure)!;
    expect(block.lines).toHaveLength(2);
    expect(block.size).toBe(100);
  });

  it("wraps a long line within the width", () => {
    const block = layoutRich("One two three four five six", style, 600, 4, measure)!;
    expect(block.lines.length).toBeGreaterThan(1);
    for (const line of block.lines) expect(line.width).toBeLessThanOrEqual(600 + 1e-6);
  });

  it("shrinks the type when the text cannot fit the line budget", () => {
    const block = layoutRich("One two three four five six", style, 600, 2, measure)!;
    expect(block.size).toBeLessThan(100);
    expect(block.lines.length).toBeLessThanOrEqual(2);
    for (const line of block.lines) expect(line.width).toBeLessThanOrEqual(600 + 1e-6);
  });

  it("never shrinks below 45% of the asked size", () => {
    const block = layoutRich("supercalifragilisticexpialidocious ".repeat(6), style, 200, 1, measure)!;
    expect(block.size).toBeGreaterThanOrEqual(45 - 1e-6);
  });

  it("gives emphasised runs the theme's own font, inheriting what it leaves unset", () => {
    const block = layoutRich("Plain *loud*", { ...style, em: { font: "serif", italic: true, weight: undefined, scale: 1.2 } }, 4000, 1, measure)!;
    const runs = block.lines[0].runs;
    const loud = runs.find((r) => r.em)!;
    const plain = runs.find((r) => !r.em)!;
    expect(loud.font.font).toBe("serif");
    expect(loud.font.italic).toBe(true);
    expect(loud.font.weight).toBe(700);
    expect(loud.font.size).toBeCloseTo(plain.font.size * 1.2);
  });

  it("upper-cases when the theme asks", () => {
    const block = layoutRich("quiet", { ...style, upper: true }, 2000, 1, measure)!;
    expect(block.lines[0].runs[0].text).toBe("QUIET");
  });

  it("is deterministic", () => {
    const a = layoutRich("Months of progress\n*at a glance*", style, 700, 3, measure);
    const b = layoutRich("Months of progress\n*at a glance*", style, 700, 3, measure);
    expect(a).toEqual(b);
  });
});
