import { describe, expect, it } from "vitest";
import { DEVICE_SPECS, outputSize } from "@/lib/devices";
import { contrast, isHex } from "@/lib/render/color";
import { DEFAULT_THEME, ROLES, THEMES, getTheme, themePalette } from "@/lib/themes";
import { FONT_IDS, TYPEFACES, nearestWeight } from "@/lib/typefaces";

describe("themes", () => {
  it("have unique ids and the default exists", () => {
    expect(new Set(THEMES.map((t) => t.id)).size).toBe(THEMES.length);
    expect(getTheme(DEFAULT_THEME)).toBeDefined();
  });

  it.each(THEMES.map((t) => [t.id, t] as const))("%s: every palette is complete, valid hex and readable", (_id, theme) => {
    expect(Object.keys(theme.colorways).length).toBeGreaterThan(0);
    expect(theme.layouts.length).toBeGreaterThan(0);
    for (const [name, palettes] of Object.entries(theme.colorways)) {
      expect(palettes.length, name).toBeGreaterThan(0);
      for (const p of palettes) {
        for (const role of ROLES) expect(isHex(p[role]), `${name}.${role} = ${p[role]}`).toBe(true);
        // Large display type: WCAG asks 3:1.
        expect(contrast(p.ink, p.bg), `${name}: ink on bg`).toBeGreaterThanOrEqual(3);
        expect(contrast(p.onAccent, p.accent), `${name}: onAccent on accent`).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it.each(THEMES.map((t) => [t.id, t] as const))("%s: uses only bundled fonts and weights", (_id, theme) => {
    const specs = [theme.type.headline, theme.type.sub, theme.type.kicker].filter(Boolean);
    for (const spec of specs) {
      expect(FONT_IDS).toContain(spec.font);
      expect(TYPEFACES[spec.font].weights).toContain(nearestWeight(spec.font, spec.weight));
    }
  });

  it("maps the 1.x template ids to a theme", () => {
    for (const old of ["violet-lilac", "midnight-launch", "paper-minimal", "slate-editorial"]) expect(getTheme(old)).toBeDefined();
    expect(getTheme("no-such-theme")).toBeUndefined();
  });

  it("cycles a colourway across the set and falls back for unknown names", () => {
    const theme = THEMES.find((t) => Object.values(t.colorways)[0].length > 1) ?? THEMES[0];
    const list = Object.values(theme.colorways)[0];
    expect(themePalette(theme, undefined, list.length)).toBe(list[0]);
    expect(themePalette(theme, "nope", 0)).toBe(list[0]);
  });
});

describe("devices", () => {
  it("have unique ids and sane store limits", () => {
    expect(new Set(DEVICE_SPECS.map((d) => d.id)).size).toBe(DEVICE_SPECS.length);
    for (const d of DEVICE_SPECS) {
      expect(d.maxCount).toBeGreaterThanOrEqual(Math.max(1, d.minCount));
      expect(d.output.width).toBeGreaterThan(0);
      expect(d.output.height).toBeGreaterThan(0);
    }
  });

  it("swap width and height in landscape only when the device rotates", () => {
    for (const d of DEVICE_SPECS) {
      const landscape = outputSize(d, "landscape");
      if (d.allowLandscape) expect(landscape.width).toBeGreaterThanOrEqual(landscape.height);
      else expect(landscape).toEqual(outputSize(d, d.defaultOrientation));
    }
  });
});
