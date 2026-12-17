import { describe, expect, it } from "vitest";
import { isBare, lintScene, resolveDesign, type AppShotsConfig } from "@/lib/config";
import { DEVICE_SPECS, getDevice, outputSize, type DeviceSpec } from "@/lib/devices";
import { convexOverlap, rectCorners } from "@/lib/render/paths";
import { buildScene, type Op, type Scene } from "@/lib/render/scene";
import { LAYOUTS, THEMES } from "@/lib/themes";
import { measure } from "./helpers";

const config: AppShotsConfig = {
  theme: "marker",
  app: { name: "Notchday" },
  devices: Object.fromEntries(DEVICE_SPECS.map((d) => [d.id, "raw/{key}.png"])),
  shots: [
    { key: "today", headline: "Tap once.\n*Keep the chain.*", subheading: "Every habit you're building, on one screen." },
    { key: "streaks", headline: "Months of progress\n*at a glance*", subheading: "The days you showed up." },
    { key: "stats", headline: "Know what's\n*working*" },
    { key: "detail", headline: "Every day\n*counts*", subheading: "Streaks, best runs and a full history." },
    { key: "light", headline: "No account.\n*No subscription.*" },
  ],
};

const PHONE_CAPTURE = 1320 / 2868;

function scene(cfg: AppShotsConfig, spec: DeviceSpec, index: number, aspect = PHONE_CAPTURE): Scene {
  const design = resolveDesign(cfg, spec, index);
  const { width, height } = outputSize(spec, design.orientation ?? spec.defaultOrientation);
  return buildScene({ width, height, frame: spec.frame, design, index, count: Math.min(cfg.shots.length, spec.maxCount), aspect: () => aspect, measure });
}

/** Every number anywhere in the scene. */
function numbers(value: unknown, out: number[] = []): number[] {
  if (typeof value === "number") out.push(value);
  else if (Array.isArray(value)) for (const v of value) numbers(v, out);
  else if (value && typeof value === "object") for (const v of Object.values(value)) numbers(v, out);
  return out;
}

function count(ops: Op[], kind: Op["kind"]): number {
  return ops.reduce((n, op) => n + (op.kind === kind ? 1 : 0) + (op.kind === "group" ? count(op.ops, kind) : 0), 0);
}

const iphone = getDevice("ios-iphone-6.9")!;

describe("buildScene", () => {
  it.each(THEMES.map((t) => t.id))("%s lays out on every device without a stray number", (theme) => {
    for (const spec of DEVICE_SPECS) {
      for (let index = 0; index < Math.min(config.shots.length, spec.maxCount); index++) {
        const s = scene({ ...config, theme }, spec, index);
        const where = `${theme} / ${spec.id} / ${index}`;
        expect(s.ops.length, where).toBeGreaterThan(0);
        expect(numbers(s.ops).every(Number.isFinite), where).toBe(true);
        if (isBare(spec)) continue;
        expect(s.textBounds, where).not.toBeNull();
        const t = s.textBounds!;
        // The caption stays on the canvas, clear of the very edge.
        expect(t.x, where).toBeGreaterThanOrEqual(0);
        expect(t.y, where).toBeGreaterThanOrEqual(0);
        expect(t.x + t.w, where).toBeLessThanOrEqual(s.width + 1);
        expect(t.y + t.h, where).toBeLessThanOrEqual(s.height + 1);
      }
    }
  });

  it.each(THEMES.map((t) => t.id))("%s keeps the device off the caption on a phone", (theme) => {
    for (let index = 0; index < config.shots.length; index++) {
      const s = scene({ ...config, theme }, iphone, index);
      if (!s.device || !s.textBounds) continue;
      expect(convexOverlap(s.device.corners, rectCorners(s.textBounds)), `${theme} / ${index}`).toBe(false);
    }
  });

  it("is deterministic, and a new seed changes the decoration", () => {
    const a = scene(config, iphone, 1);
    expect(scene(config, iphone, 1)).toEqual(a);
    expect(scene({ ...config, seed: 99 }, iphone, 1).ops).not.toEqual(a.ops);
  });

  it("scales with the canvas: a draft is the same layout, smaller", () => {
    const design = resolveDesign(config, iphone, 0);
    const input = { frame: iphone.frame, design, index: 0, count: 5, aspect: () => PHONE_CAPTURE, measure };
    const full = buildScene({ ...input, width: 1320, height: 2868 });
    const half = buildScene({ ...input, width: 660, height: 1434 });
    expect(half.textBounds!.w * 2).toBeCloseTo(full.textBounds!.w, 0);
    expect(half.device!.w * 2).toBeCloseTo(full.device!.w, 0);
  });

  it.each(LAYOUTS)("layout %s draws what it promises", (layout) => {
    const s = scene({ ...config, style: { layout } }, iphone, 0);
    const devices = count(s.ops, "device");
    if (layout === "statement") expect(devices).toBe(0);
    else if (layout === "full") {
      expect(devices).toBe(0);
      expect(count(s.ops, "image")).toBeGreaterThan(0);
    }
    else if (layout === "duo") expect(devices).toBe(2);
    else expect(devices).toBe(1);
    expect(count(s.ops, "text")).toBeGreaterThan(0);
  });

  it("draws only the capture on devices that want the bare UI", () => {
    const s = scene(config, getDevice("ios-watch")!, 0, 422 / 514);
    expect(count(s.ops, "text")).toBe(0);
    expect(s.textBounds).toBeNull();
  });

  it("draws every extra that is asked for", () => {
    const plain = scene(config, iphone, 1);
    const extras = scene({
      ...config,
      shots: config.shots.map((shot, i) => (i === 1 ? { ...shot, kicker: "New", badge: "No ads", rating: 5, quote: { text: "Lovely", by: "Maya" }, logo: true } : shot)),
    }, iphone, 1);
    expect(count(extras.ops, "text")).toBeGreaterThan(count(plain.ops, "text") + 3);
    expect(extras.textBounds!.h).toBeGreaterThan(plain.textBounds!.h);
  });

  it("copes with a missing capture and with an empty caption", () => {
    const blank = scene({ ...config, shots: [{ key: "a" }] }, iphone, 0, 0);
    expect(numbers(blank.ops).every(Number.isFinite)).toBe(true);
    expect(blank.textBounds).toBeNull();
  });
});

describe("lintScene", () => {
  it("warns when a Play screenshot's caption takes more than a fifth of the image", () => {
    const play = getDevice("play-phone")!;
    const loud: AppShotsConfig = { ...config, style: { headlineSize: 220, subSize: 200 } };
    const design = resolveDesign(loud, play, 0);
    expect(lintScene(scene(loud, play, 0), play, design).some((f) => f.level === "warn")).toBe(true);
  });

  it("stays quiet about the App Store and about the feature graphic", () => {
    expect(lintScene(scene(config, iphone, 0), iphone, resolveDesign(config, iphone, 0))).toEqual([]);
    const graphic = getDevice("play-feature-graphic")!;
    expect(lintScene(scene(config, graphic, 0), graphic, resolveDesign(config, graphic, 0))).toEqual([]);
  });
});
