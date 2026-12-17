"use client";

import { useEffect, useRef } from "react";
import type { AppShotsConfig } from "@/lib/config";
import type { DeviceSpec } from "@/lib/devices";
import { drawShot, shotSize, type Captures } from "@/lib/studio/render";

/** A live preview of one screenshot, drawn by the same renderer as the export. */
export function ShotCanvas({
  config,
  spec,
  index,
  captures,
  ready,
  height,
}: {
  config: AppShotsConfig;
  spec: DeviceSpec;
  index: number;
  captures: Captures;
  /** False until the fonts have loaded: text measured before then would wrap wrongly. */
  ready: boolean;
  /** CSS pixels. */
  height: number;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const size = shotSize(config, spec, index);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || !ready) return;
    // One paint per frame, however fast the captions are typed.
    const frame = requestAnimationFrame(() => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const full = shotSize(config, spec, index);
      drawShot(canvas, config, spec, index, captures, Math.min(1, (height * dpr) / full.height));
    });
    return () => cancelAnimationFrame(frame);
  }, [config, spec, index, captures, ready, height]);

  return (
    <canvas
      ref={ref}
      aria-label={`Screenshot ${index + 1} preview`}
      className="block rounded-xl bg-muted shadow-md"
      style={{ height, aspectRatio: `${size.width} / ${size.height}` }}
    />
  );
}
