import { describe, expect, it } from "vitest";
import { validateConfig } from "@/lib/config";
import { configFromImages, guessDevice, placeholderHeadline } from "@/lib/scan";

describe("guessDevice", () => {
  it("recognises exact store sizes", () => {
    expect(guessDevice({ path: "a.png", width: 1320, height: 2868 })).toBe("ios-iphone-6.9");
    expect(guessDevice({ path: "a.png", width: 2064, height: 2752 })).toBe("ios-ipad-13");
  });

  it("uses the file name when the size is ambiguous", () => {
    expect(guessDevice({ path: "pixel-home.png", width: 1080, height: 2400 })).toBe("play-phone");
    expect(guessDevice({ path: "ipad-home.png", width: 1000, height: 1400 })).toBe("ios-ipad-13");
  });

  it("puts every iPhone and iPad capture on the size App Store Connect requires", () => {
    expect(guessDevice({ path: "x.png", width: 1179, height: 2556 })).toBe("ios-iphone-6.9");
    expect(guessDevice({ path: "x.png", width: 1668, height: 2388 })).toBe("ios-ipad-13");
  });

  it("falls back on the aspect ratio", () => {
    expect(guessDevice({ path: "x.png", width: 1000, height: 2200 })).toBe("ios-iphone-6.9");
    expect(guessDevice({ path: "x.png", width: 1500, height: 2000 })).toBe("ios-ipad-13");
  });
});

describe("configFromImages", () => {
  it("derives a {key} pattern from the common prefix and extension", () => {
    const { config, skipped } = configFromImages(
      ["shots/app-home.png", "shots/app-stats.png", "shots/app-settings.png"].map((path) => ({ path, width: 1320, height: 2868 })),
      "marker",
      "Demo",
    );
    expect(config.devices).toEqual({ "ios-iphone-6.9": "shots/app-{key}.png" });
    expect(config.shots.map((s) => s.key)).toEqual(["home", "settings", "stats"]);
    expect(config.app).toEqual({ name: "Demo" });
    expect(skipped).toEqual([]);
    expect(validateConfig(config)).toEqual([]);
  });

  it("orders numbered captures naturally", () => {
    const { config } = configFromImages(
      ["10.png", "2.png", "1.png"].map((path) => ({ path, width: 1320, height: 2868 })),
      "swiss",
    );
    expect(config.shots.map((s) => s.key)).toEqual(["1", "2", "10"]);
  });

  it("does not eat the start of keys that merely share letters", () => {
    const { config } = configFromImages(
      ["home.png", "history.png"].map((path) => ({ path, width: 1320, height: 2868 })),
      "marker",
    );
    expect(config.shots.map((s) => s.key).sort()).toEqual(["history", "home"]);
  });

  it("groups captures by device and shares keys between them", () => {
    const { config } = configFromImages(
      [
        { path: "ios/home.png", width: 1320, height: 2868 },
        { path: "ipad/home.png", width: 2064, height: 2752 },
      ],
      "marker",
    );
    expect(Object.keys(config.devices).sort()).toEqual(["ios-ipad-13", "ios-iphone-6.9"]);
    expect(config.shots).toHaveLength(1);
  });

  it("writes a sample when the folder is empty", () => {
    const { config } = configFromImages([], "pop");
    expect(config.theme).toBe("pop");
    expect(validateConfig(config)).toEqual([]);
  });
});

describe("placeholderHeadline", () => {
  it("turns a file key into readable words", () => {
    expect(placeholderHeadline("02-weekly_stats")).toBe("Caption for\n*weekly stats*");
  });
});
