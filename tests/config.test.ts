import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  SAMPLE_CONFIG,
  configSchema,
  fastlanePath,
  lintConfig,
  planJobs,
  resolveDesign,
  validateConfig,
  type AppShotsConfig,
} from "@/lib/config";
import { getDevice } from "@/lib/devices";
import { THEMES } from "@/lib/themes";

const base: AppShotsConfig = {
  theme: "marker",
  devices: { "ios-iphone-6.9": "raw/{key}.png", "play-phone": "raw/android-{key}.png" },
  shots: [
    { key: "home", headline: "Build habits\n*that stick*" },
    { key: "stats", headline: "Know what's\n*working*" },
    { key: "add", headline: "Add one in *seconds*" },
    { key: "light", headline: "Light or *dark*" },
  ],
};
const iphone = getDevice("ios-iphone-6.9")!;
const play = getDevice("play-phone")!;

describe("validateConfig", () => {
  it("accepts the sample and the bundled example", () => {
    expect(validateConfig(SAMPLE_CONFIG)).toEqual([]);
    expect(validateConfig(JSON.parse(readFileSync("cli/example/appshots.json", "utf8")))).toEqual([]);
  });

  it("suggests the key a typo was meant to be", () => {
    const errors = validateConfig({ ...base, shots: [{ key: "home", headlne: "Hi" }] });
    expect(errors.join("\n")).toMatch(/headlne/);
    expect(errors.join("\n")).toMatch(/headline/);
  });

  it("explains the 1.x template key", () => {
    const { theme: _theme, ...rest } = base;
    void _theme;
    expect(validateConfig({ ...rest, template: "night-glow" }).join("\n")).toMatch(/"template" is now "theme"/);
  });

  it("rejects unknown themes, devices and out-of-range styles", () => {
    expect(validateConfig({ ...base, theme: "markr" }).join("\n")).toMatch(/Did you mean "marker"/);
    expect(validateConfig({ ...base, devices: { "ios-iphone-7": "x-{key}.png" } }).length).toBeGreaterThan(0);
    expect(validateConfig({ ...base, style: { tilt: 90 } }).length).toBeGreaterThan(0);
    expect(validateConfig({ ...base, style: { layout: "pile" } }).length).toBeGreaterThan(0);
    expect(validateConfig({ ...base, colors: { accent: "blue" } }).length).toBeGreaterThan(0);
  });

  it("rejects duplicate shot keys and translations for unknown shots", () => {
    expect(validateConfig({ ...base, shots: [{ key: "a" }, { key: "a" }] }).length).toBeGreaterThan(0);
    expect(validateConfig({ ...base, locales: { de: { nope: { headline: "Hallo" } } } }).length).toBeGreaterThan(0);
  });

  it("is not an object, is not a config", () => {
    expect(validateConfig(null)).toHaveLength(1);
    expect(validateConfig([])).toHaveLength(1);
  });
});

describe("resolveDesign", () => {
  it("layers theme, config style, shot and device overrides in that order", () => {
    const config: AppShotsConfig = {
      ...base,
      style: { scale: 90, tilt: 3 },
      devices: { "ios-iphone-6.9": { files: "raw/{key}.png", style: { tilt: 7 } } },
      shots: [{ key: "home", headline: "Hi", tilt: 5, layout: "float" }, { key: "stats" }],
    };
    const first = resolveDesign(config, iphone, 0);
    expect(first.layout).toBe("float");
    expect(first.scale).toBe(90);
    expect(first.tilt).toBe(7);
    expect(resolveDesign(config, iphone, 1).tilt).toBe(7);
  });

  it("takes each position's composition from the theme", () => {
    const theme = THEMES.find((t) => t.id === "marker")!;
    for (let i = 0; i < base.shots.length; i++) {
      const expected = theme.layouts[i % theme.layouts.length].layout;
      if (expected) expect(resolveDesign(base, iphone, i).layout).toBe(expected);
    }
  });

  it("applies colour overrides and derives what follows from them", () => {
    const design = resolveDesign({ ...base, colors: { accent: "#000000" } }, iphone, 0);
    expect(design.palette.accent).toBe("#000000");
    expect(design.palette.onAccent.toLowerCase()).toBe("#ffffff");
  });

  it("uses a locale's captions and falls back to the original", () => {
    const config: AppShotsConfig = { ...base, locales: { "de-DE": { home: { headline: "Hallo" } } } };
    expect(resolveDesign(config, iphone, 0, undefined, "de-DE").headline).toBe("Hallo");
    expect(resolveDesign(config, iphone, 1, undefined, "de-DE").headline).toBe(base.shots[1].headline);
  });

  it("leaves ratings, quotes and laurels out of Google Play images", () => {
    const config: AppShotsConfig = { ...base, shots: [{ key: "home", headline: "Hi", rating: 4.8, quote: "Great", laurel: "Loved", badge: "No ads" }] };
    const ios = resolveDesign(config, iphone, 0);
    const android = resolveDesign(config, play, 0);
    expect(ios.rating).toEqual({ stars: 4.8, label: "" });
    expect(ios.quote).toEqual({ text: "Great", by: "" });
    expect(ios.laurel).toBe("Loved");
    expect(android.rating).toBeNull();
    expect(android.quote).toBeNull();
    expect(android.laurel).toBe("");
    expect(android.badge).toBe("No ads");
  });

  it("gives a single-image device its own caption and a banner layout", () => {
    const graphic = getDevice("play-feature-graphic")!;
    const config: AppShotsConfig = { ...base, devices: { "play-feature-graphic": { files: "raw/{key}.png", headline: "Banner" } } };
    const design = resolveDesign(config, graphic, 0);
    expect(design.headline).toBe("Banner");
    expect(design.align).toBe("left");
  });

  it("is seeded: the same config resolves the same way, another seed differs", () => {
    expect(resolveDesign(base, iphone, 0).seed).toBe(resolveDesign(base, iphone, 0).seed);
    expect(resolveDesign({ ...base, seed: 2 }, iphone, 0).seed).not.toBe(resolveDesign(base, iphone, 0).seed);
  });
});

describe("planJobs", () => {
  it("names outputs by store, device and position, at the store's size", () => {
    const jobs = planJobs(base);
    expect(jobs).toHaveLength(8);
    const first = jobs.find((j) => j.spec.id === "ios-iphone-6.9" && j.index === 0)!;
    expect(first.output).toBe("app-store/iphone-6.9/01-home");
    expect(first.file).toBe("raw/home.png");
    expect([first.width, first.height]).toEqual([1320, 2868]);
    expect(jobs.find((j) => j.spec.id === "play-phone" && j.index === 1)!.file).toBe("raw/android-stats.png");
  });

  it("honours device, shot and store-count limits", () => {
    expect(planJobs(base, { devices: ["play-phone"] })).toHaveLength(4);
    expect(planJobs(base, { shots: ["stats"] }).map((j) => j.output)).toEqual(
      expect.arrayContaining(["app-store/iphone-6.9/02-stats", "play-store/phone/02-stats"]),
    );
    const many: AppShotsConfig = { ...base, devices: { "play-phone": "x-{key}.png" }, shots: Array.from({ length: 12 }, (_, i) => ({ key: `s${i}` })) };
    expect(planJobs(many)).toHaveLength(8);
    expect(planJobs({ ...base, devices: { "play-feature-graphic": "x-{key}.png" } })).toHaveLength(1);
  });

  it("renders the config's own language as a locale next to the translations", () => {
    const config: AppShotsConfig = { ...base, devices: { "ios-iphone-6.9": "raw/{locale}/{key}.png" }, locales: { "de-DE": {} } };
    const jobs = planJobs(config);
    expect(new Set(jobs.map((j) => j.locale))).toEqual(new Set(["en-US", "de-DE"]));
    expect(jobs[0].output).toBe("en-US/app-store/iphone-6.9/01-home");
    expect(jobs.find((j) => j.locale === "de-DE")!.file).toBe("raw/de-DE/home.png");
    expect(planJobs({ ...config, locale: "fr-FR" })[0].locale).toBe("fr-FR");
    expect(planJobs(config, { locales: ["de-DE"] }).every((j) => j.locale === "de-DE")).toBe(true);
  });

  it("strips order prefixes and unsafe characters from file names", () => {
    const jobs = planJobs({ ...base, devices: { "ios-iphone-6.9": "{key}.png" }, shots: [{ key: "01_Home screen/v2" }] });
    expect(jobs[0].output).toBe("app-store/iphone-6.9/01-Home-screen-v2");
  });
});

describe("fastlanePath", () => {
  it("maps to deliver's and supply's folders", () => {
    const jobs = planJobs({ ...base, devices: { ...base.devices, "play-feature-graphic": "raw/{key}.png", "play-xr": "raw/{key}.png" } });
    const of = (id: string) => fastlanePath(jobs.find((j) => j.spec.id === id)!, "png");
    expect(of("ios-iphone-6.9")).toBe("screenshots/en-US/01_home_iphone-6.9.png");
    expect(of("play-phone")).toBe("metadata/android/en-US/images/phoneScreenshots/01_home.png");
    expect(of("play-feature-graphic")).toBe("metadata/android/en-US/images/featureGraphic.png");
    expect(of("play-xr")).toBeNull();
  });

  it("uses the job's locale", () => {
    const job = planJobs({ ...base, locales: { ja: {} } }).find((j) => j.locale === "ja")!;
    expect(fastlanePath(job, "png")).toContain("/ja/");
  });
});

describe("lintConfig", () => {
  const messages = (config: AppShotsConfig) => lintConfig(config).map((f) => `${f.level}: ${f.message}`).join("\n");

  it("has nothing to say about a clean set", () => {
    expect(lintConfig(base).filter((f) => f.level === "warn")).toEqual([]);
  });

  it("flags Google Play's banned words", () => {
    const config = { ...base, shots: [{ key: "home", headline: "The #1 habit app" }, ...base.shots.slice(1)] };
    expect(messages(config)).toMatch(/warn: "home": Google Play/);
    expect(messages({ ...config, devices: { "ios-iphone-6.9": "raw/{key}.png" } })).not.toMatch(/Google Play asks/);
  });

  it("only notes words that are promotional in some sentences and ordinary in others", () => {
    const config = { ...base, shots: [{ key: "home", headline: "Add a new habit" }, ...base.shots.slice(1)] };
    expect(lintConfig(config).filter((f) => f.level === "warn")).toEqual([]);
    expect(messages(config)).toMatch(/note: "home": Google Play rejects "new"/);
    expect(messages({ ...config, shots: [{ key: "home", headline: "The best new app" }] })).toMatch(/warn: .*"best"/);
  });

  it("flags Apple recognitions, prices and other platforms on the App Store", () => {
    const withHeadline = (headline: string): AppShotsConfig => ({ ...base, devices: { "ios-iphone-6.9": "raw/{key}.png" }, shots: [{ key: "home", headline }, ...base.shots.slice(1)] });
    expect(messages(withHeadline("App of the Day"))).toMatch(/warn: .*recognitions/);
    expect(messages(withHeadline("Only $4.99 a month"))).toMatch(/warn: .*prices/);
    expect(messages(withHeadline("Also on Android"))).toMatch(/warn: .*other platforms/);
  });

  it("notes long and repeated headlines", () => {
    const config = { ...base, shots: [{ key: "a", headline: "One two three four five six seven eight nine" }, { key: "b", headline: "Same" }, { key: "c", headline: "*Same*" }] };
    expect(messages(config)).toMatch(/9 words/);
    expect(messages(config)).toMatch(/"c" repeats the headline of "b"/);
  });

  it("warns when half the App Store set is type only", () => {
    const config: AppShotsConfig = { ...base, devices: { "ios-iphone-6.9": "raw/{key}.png" }, shots: base.shots.map((s, i) => (i < 2 ? { ...s, layout: "statement" as const } : s)) };
    expect(messages(config)).toMatch(/more than half/);
  });

  it("warns about unreadable caption colours", () => {
    expect(messages({ ...base, colors: { ink: "#f5f2ea", bg: "#f4f1e9" } })).toMatch(/hard to read/);
  });

  it("notes missing translations and too few Play screenshots", () => {
    expect(messages({ ...base, locales: { de: { home: { headline: "Hallo" } } } })).toMatch(/de: no translated headline for stats, add, light/);
    expect(messages({ ...base, shots: base.shots.slice(0, 2) })).toMatch(/4 or more phone screenshots/);
  });
});

describe("configSchema", () => {
  it("matches the copy the site serves", () => {
    expect(JSON.parse(readFileSync("public/schema.json", "utf8"))).toEqual(JSON.parse(JSON.stringify(configSchema())));
  });

  it("lists every theme", () => {
    expect(JSON.stringify(configSchema())).toContain(THEMES[THEMES.length - 1].id);
  });
});
