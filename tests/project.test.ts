import { describe, expect, it } from "vitest";
import { validateConfig } from "@/lib/config";
import {
  CAPTURE_PATTERN,
  EXAMPLE,
  addCaptures,
  emptyProject,
  exportedConfig,
  importConfig,
  keyFromFileName,
  moveShot,
  removeShot,
  toggleDevice,
  updateShot,
} from "@/lib/studio/project";

describe("studio project", () => {
  it("makes a readable, unique key from a file name", () => {
    expect(keyFromFileName("Simulator Screenshot - Home.PNG", [])).toBe("simulator-screenshot-home");
    expect(keyFromFileName("home.png", ["home", "home-2"])).toBe("home-3");
    expect(keyFromFileName("???.png", [])).toBe("screen");
  });

  it("adds one shot per capture and picks the device from the first", () => {
    const { config, keys } = addCaptures(emptyProject(), [
      { name: "home.png", width: 1320, height: 2868 },
      { name: "home.png", width: 1320, height: 2868 },
    ]);
    expect(keys).toEqual(["home", "home-2"]);
    expect(config.devices).toEqual({ "ios-iphone-6.9": CAPTURE_PATTERN });
    const more = addCaptures(config, [{ name: "pixel.png", width: 1080, height: 2400 }]);
    expect(Object.keys(more.config.devices)).toEqual(["ios-iphone-6.9"]);
    expect(validateConfig(more.config)).toEqual([]);
  });

  it("turns devices on and off in store order", () => {
    let config = toggleDevice(EXAMPLE.config, "play-phone", true);
    config = toggleDevice(config, "ios-ipad-13", true);
    expect(Object.keys(config.devices)).toEqual(["play-phone", "ios-iphone-6.9", "ios-ipad-13"]);
    expect(Object.keys(toggleDevice(config, "ios-iphone-6.9", false).devices)).toEqual(["play-phone", "ios-ipad-13"]);
  });

  it("removes a style key when it is set back to the theme's choice", () => {
    const tilted = updateShot(EXAMPLE.config, "today", { tilt: 12, headline: "Hi" });
    expect(tilted.shots[0]).toMatchObject({ tilt: 12, headline: "Hi" });
    const reset = updateShot(tilted, "today", { tilt: undefined });
    expect("tilt" in reset.shots[0]).toBe(false);
    expect(validateConfig(reset)).toEqual([]);
  });

  it("reorders and removes shots, with what points at them", () => {
    expect(moveShot(EXAMPLE.config, "today", 1).shots.map((s) => s.key).slice(0, 2)).toEqual(["streaks", "today"]);
    expect(moveShot(EXAMPLE.config, "today", -1)).toBe(EXAMPLE.config);
    const linked = updateShot({ ...EXAMPLE.config, locales: { de: { stats: { headline: "Statistik" } } } }, "today", { layout: "duo", with: "stats" });
    const gone = removeShot(linked, "stats");
    expect(gone.shots.some((s) => s.key === "stats")).toBe(false);
    expect(gone.shots[0].with).toBeUndefined();
    expect(gone.locales).toEqual({ de: {} });
  });

  it("exports a config the CLI accepts, and reads it back", () => {
    const out = exportedConfig({ ...EXAMPLE.config, out: "somewhere" });
    expect(out.$schema).toMatch(/schema\.json$/);
    expect(out.out).toBeUndefined();
    expect(validateConfig(out)).toEqual([]);
    const back = importConfig(JSON.stringify(out));
    expect(back.config?.shots).toEqual(EXAMPLE.config.shots);
  });

  it("imports a CLI config, replacing its file patterns", () => {
    const result = importConfig(JSON.stringify({
      theme: "swiss",
      devices: { "ios-iphone-6.9": "fastlane/raw/{key}.png", "play-phone": { files: "android/{key}.png", style: { frame: "card" } } },
      shots: [{ key: "home", headline: "Hi" }],
    }));
    expect(result.config?.devices).toEqual({ "ios-iphone-6.9": CAPTURE_PATTERN, "play-phone": { files: CAPTURE_PATTERN, style: { frame: "card" } } });
  });

  it("explains what is wrong with a file it cannot use", () => {
    expect(importConfig("{nope").errors).toEqual(["That file is not valid JSON."]);
    expect(importConfig(JSON.stringify({ theme: "marker" })).errors!.length).toBeGreaterThan(0);
  });

  it("ships a valid example with a capture for every shot", () => {
    expect(validateConfig(EXAMPLE.config)).toEqual([]);
    expect(Object.keys(EXAMPLE.files)).toEqual(EXAMPLE.config.shots.map((s) => s.key));
  });
});
