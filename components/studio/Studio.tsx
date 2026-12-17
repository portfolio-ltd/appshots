"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { ColorField, Section, Segmented, Slider } from "@/components/controls";
import { ShotCanvas } from "@/components/studio/ShotCanvas";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useHydrated } from "@/hooks/useHydrated";
import { lintConfig, resolveDesign, type AppShotsConfig, type ShotConfig } from "@/lib/config";
import { DEVICE_SPECS, getDevice, type DeviceSpec } from "@/lib/devices";
import { clearCaptures, deleteCapture, loadCaptures, saveCapture } from "@/lib/files";
import { ensureRenderFonts } from "@/lib/fonts";
import { BASE_PATH, SITE_NAME } from "@/lib/site";
import {
  EXAMPLE,
  addCaptures,
  emptyProject,
  exportedConfig,
  importConfig,
  loadProject,
  moveShot,
  removeShot,
  saveProject,
  toggleDevice,
  updateShot,
} from "@/lib/studio/project";
import { downloadBlob, exportZip, type Captures } from "@/lib/studio/render";
import { DEFAULT_THEME, FRAMES, LAYOUTS, THEMES, getTheme, themePalette, type ShotStyle } from "@/lib/themes";

/** The sizes most listings need; the rest sit behind "More sizes". */
const MAIN_DEVICES = ["ios-iphone-6.9", "ios-ipad-13", "play-phone", "play-tablet-10", "play-feature-graphic"];

const LAYOUT_LABELS: Record<(typeof LAYOUTS)[number], string> = {
  stack: "Stack: device runs off the edge",
  hero: "Hero: large and tilted",
  float: "Float: the whole device",
  duo: "Duo: two devices",
  full: "Full: capture fills the image",
  statement: "Statement: type only",
};

const FRAME_LABELS: Record<(typeof FRAMES)[number], string> = {
  real: "Real: dark metal",
  clay: "Clay: one matte colour",
  outline: "Outline: line drawing",
  sketch: "Sketch: marker outline",
  card: "Card: no device",
};

const selectClass = "h-9 w-full rounded-lg border bg-background px-2 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50";

function slug(text: string) {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "app";
}

export function Studio() {
  // The draft lives in this browser, so there is nothing to render on the server.
  const hydrated = useHydrated();
  if (!hydrated) return <main className="min-h-screen bg-background" aria-busy />;
  return <StudioApp />;
}

function StudioApp() {
  const [config, setConfig] = useState<AppShotsConfig>(loadProject);
  const [files, setFiles] = useState<Record<string, Blob>>({});
  const [captures, setCaptures] = useState<Captures>({});
  const [restored, setRestored] = useState(false);
  const [fontsReady, setFontsReady] = useState(false);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [deviceId, setDeviceId] = useState<string | null>(null);
  const [busy, setBusy] = useState<"example" | "export" | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const captureInput = useRef<HTMLInputElement>(null);
  const jsonInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let live = true;
    void ensureRenderFonts().then(() => { if (live) setFontsReady(true); });
    void loadCaptures().then(async (stored) => {
      const decoded: Captures = {};
      await Promise.all(Object.entries(stored).map(async ([key, blob]) => {
        try {
          decoded[key] = await createImageBitmap(blob);
        } catch {
          // An unreadable capture is shown as an empty screen.
        }
      }));
      if (!live) return;
      setFiles(stored);
      setCaptures(decoded);
      setRestored(true);
    });
    return () => { live = false; };
  }, []);

  useEffect(() => saveProject(config), [config]);

  const deviceIds = Object.keys(config.devices).filter((id) => getDevice(id));
  const spec: DeviceSpec | undefined = getDevice(deviceId && config.devices[deviceId] ? deviceId : deviceIds[0] ?? "");
  const theme = getTheme(config.theme) ?? getTheme(DEFAULT_THEME)!;
  const selected = config.shots.find((s) => s.key === selectedKey) ?? config.shots[0];
  const selectedIndex = selected ? config.shots.indexOf(selected) : -1;
  const design = spec && selected ? resolveDesign(config, spec, selectedIndex) : null;
  const findings = useMemo(() => (config.shots.length && Object.keys(config.devices).length ? lintConfig(config) : []), [config]);

  async function addFiles(list: FileList | File[]) {
    const images = [...list].filter((f) => f.type.startsWith("image/"));
    if (!images.length) return;
    const decoded = (await Promise.all(images.map(async (file) => {
      try {
        return { file, bitmap: await createImageBitmap(file) };
      } catch {
        return null;
      }
    }))).filter((d) => d !== null);
    if (!decoded.length) {
      setNotice("Those files could not be read as images.");
      return;
    }
    const added = addCaptures(config, decoded.map((d) => ({ name: d.file.name, width: d.bitmap.width, height: d.bitmap.height })));
    const newFiles = { ...files };
    const newCaptures = { ...captures };
    added.keys.forEach((key, i) => {
      newFiles[key] = decoded[i].file;
      newCaptures[key] = decoded[i].bitmap;
      void saveCapture(key, decoded[i].file);
    });
    setFiles(newFiles);
    setCaptures(newCaptures);
    setConfig(added.config);
    setSelectedKey(added.keys[0]);
    setNotice(null);
  }

  async function loadExample() {
    if (config.shots.length && !window.confirm("Replace your current screenshots with the example project?")) return;
    setBusy("example");
    try {
      const entries = await Promise.all(Object.entries(EXAMPLE.files).map(async ([key, file]) => {
        const res = await fetch(`${BASE_PATH}/examples/${file}`);
        if (!res.ok) throw new Error(file);
        const blob = await res.blob();
        return { key, blob, bitmap: await createImageBitmap(blob) };
      }));
      await clearCaptures();
      for (const e of entries) void saveCapture(e.key, e.blob);
      setFiles(Object.fromEntries(entries.map((e) => [e.key, e.blob])));
      setCaptures(Object.fromEntries(entries.map((e) => [e.key, e.bitmap])));
      setConfig(EXAMPLE.config);
      setSelectedKey(EXAMPLE.config.shots[0].key);
      setDeviceId(null);
      setNotice(null);
    } catch {
      setNotice("The example could not be loaded. Check your connection.");
    }
    setBusy(null);
  }

  async function importJson(file: File) {
    const result = importConfig(await file.text());
    if (result.errors) {
      setNotice(`That appshots.json has a problem: ${result.errors[0]}`);
      return;
    }
    setConfig(result.config);
    setSelectedKey(result.config.shots[0]?.key ?? null);
    setDeviceId(null);
    const missing = result.config.shots.filter((s) => !captures[s.key]).length;
    setNotice(missing ? `Imported. ${missing} of its screens have no capture here yet: add files named after their keys.` : null);
  }

  async function startOver() {
    if (!window.confirm("Remove every screenshot and caption from this browser?")) return;
    await clearCaptures();
    setFiles({});
    setCaptures({});
    setConfig(emptyProject());
    setSelectedKey(null);
    setDeviceId(null);
    setNotice(null);
  }

  async function runExport() {
    setBusy("export");
    setNotice(null);
    try {
      const zip = await exportZip(config, captures, files, (done, total) => setProgress({ done, total }));
      downloadBlob(zip, `${slug(config.app?.name ?? "app")}-screenshots.zip`);
    } catch (e) {
      setNotice(e instanceof Error ? `Export failed: ${e.message}` : "Export failed.");
    }
    setProgress(null);
    setBusy(null);
  }

  function remove(key: string) {
    void deleteCapture(key);
    setConfig(removeShot(config, key));
    setFiles(Object.fromEntries(Object.entries(files).filter(([k]) => k !== key)));
    setCaptures(Object.fromEntries(Object.entries(captures).filter(([k]) => k !== key)));
  }

  const patch = (change: Partial<ShotConfig>) => selected && setConfig(updateShot(config, selected.key, change));
  const styleSlider = (key: "tilt" | "scale" | "headlineSize", label: string, min: number, max: number, unit: string) =>
    design && selected && (
      <Slider
        label={label}
        value={Math.round(design[key])}
        min={min}
        max={max}
        format={(v) => `${v}${unit}`}
        onChange={(v) => patch({ [key]: v } as Partial<ShotStyle>)}
        onReset={selected[key] === undefined ? undefined : () => patch({ [key]: undefined } as Partial<ShotStyle>)}
      />
    );

  const pickers = (
    <>
      <input
        ref={captureInput}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        multiple
        hidden
        onChange={(e) => {
          if (e.target.files) void addFiles(e.target.files);
          e.target.value = "";
        }}
      />
      <input
        ref={jsonInput}
        type="file"
        accept="application/json,.json"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void importJson(file);
          e.target.value = "";
        }}
      />
    </>
  );

  const header = (
    <header className="border-b bg-card/60">
      <div className="mx-auto flex max-w-[1500px] flex-wrap items-center gap-3 px-4 py-3">
        <Link href="/" className="font-heading text-lg font-extrabold tracking-tight text-primary">{SITE_NAME}</Link>
        <span className="text-sm text-muted-foreground">Studio</span>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Button variant="ghost" size="sm" onClick={loadExample} disabled={busy !== null}>
            {busy === "example" ? "Loading…" : "Example"}
          </Button>
          <Button variant="ghost" size="sm" onClick={() => jsonInput.current?.click()}>Import appshots.json</Button>
          {config.shots.length > 0 && (
            <>
              <Button
                variant="outline"
                size="sm"
                onClick={() => downloadBlob(new Blob([`${JSON.stringify(exportedConfig(config), null, 2)}\n`], { type: "application/json" }), "appshots.json")}
              >
                Download appshots.json
              </Button>
              <Button size="sm" onClick={runExport} disabled={busy !== null || deviceIds.length === 0}>
                {progress ? `Rendering ${progress.done}/${progress.total}…` : "Export ZIP"}
              </Button>
            </>
          )}
        </div>
      </div>
    </header>
  );

  if (config.shots.length === 0) {
    return (
      <main className="min-h-screen bg-background">
        {pickers}
        {header}
        <div className="mx-auto max-w-2xl px-4 py-16">
          <div
            onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => { e.preventDefault(); setDragging(false); void addFiles(e.dataTransfer.files); }}
            className={`rounded-3xl border-2 border-dashed p-12 text-center transition-colors ${dragging ? "border-primary bg-primary/5" : "border-border"}`}
          >
            <h1 className="text-2xl font-extrabold">Drop your raw screenshots here</h1>
            <p className="mx-auto mt-3 max-w-md text-sm text-muted-foreground">
              Plain captures from a simulator or a device, without frames or captions. They stay in this browser:
              nothing is uploaded.
            </p>
            <div className="mt-6 flex flex-wrap justify-center gap-3">
              <Button size="lg" onClick={() => captureInput.current?.click()}>Choose files</Button>
              <Button size="lg" variant="outline" onClick={loadExample} disabled={busy !== null}>
                {busy === "example" ? "Loading…" : "Try the example"}
              </Button>
            </div>
            {notice && <p className="mt-4 text-sm text-destructive" role="alert">{notice}</p>}
          </div>
          <p className="mt-6 text-center text-xs text-muted-foreground">
            Prefer the terminal? <code className="font-mono">npx appshots-cli init</code> does the same from a folder of captures.
          </p>
        </div>
      </main>
    );
  }

  const palette = themePalette(theme, config.palette, 0);
  const paletteNames = Object.keys(theme.colorways);
  const landscape = spec ? spec.output.width > spec.output.height && spec.defaultOrientation !== "portrait" : false;
  const visible = spec ? config.shots.slice(0, spec.maxCount) : [];

  return (
    <main
      className="min-h-screen bg-background"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => { e.preventDefault(); void addFiles(e.dataTransfer.files); }}
    >
      {pickers}
      {header}
      <div className="mx-auto grid max-w-[1500px] gap-6 px-4 py-6 lg:grid-cols-[340px_minmax(0,1fr)]">
        <aside className="space-y-4">
          <Section title="Look" description="A theme sets the type, the device style and how each screenshot is composed.">
            <div className="grid grid-cols-2 gap-2">
              {THEMES.map((t) => {
                const p = themePalette(t, undefined, 0);
                const on = t.id === theme.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    aria-pressed={on}
                    title={t.blurb}
                    onClick={() => setConfig({ ...config, theme: t.id, palette: undefined })}
                    className={`flex items-center gap-2 rounded-lg border px-2 py-1.5 text-left text-xs font-medium transition-colors ${on ? "border-primary bg-primary/5 text-foreground" : "text-muted-foreground hover:text-foreground"}`}
                  >
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md border" style={{ background: p.bg }}>
                      <span className="h-2 w-2 rounded-full" style={{ background: p.accent }} />
                    </span>
                    {t.label}
                  </button>
                );
              })}
            </div>
            <p className="text-xs text-muted-foreground">{theme.blurb}</p>
            {paletteNames.length > 1 && (
              <Segmented
                label="Palette"
                value={config.palette && theme.colorways[config.palette] ? config.palette : paletteNames[0]}
                options={paletteNames.map((name) => ({ value: name, label: name }))}
                onChange={(name) => setConfig({ ...config, palette: name === paletteNames[0] ? undefined : name })}
              />
            )}
            <ColorField
              label="Accent colour"
              value={config.colors?.accent ?? palette.accent}
              onChange={(accent) => setConfig({ ...config, colors: { ...config.colors, accent } })}
            />
            {config.colors?.accent && (
              <button
                type="button"
                className="text-[11px] text-muted-foreground underline hover:text-foreground"
                onClick={() => {
                  const { accent: _accent, ...rest } = config.colors ?? {};
                  void _accent;
                  setConfig({ ...config, colors: Object.keys(rest).length ? rest : undefined });
                }}
              >
                Use the theme&apos;s colour
              </button>
            )}
          </Section>

          {selected && design && (
            <Section
              title={`Screenshot ${selectedIndex + 1}`}
              description={selected.key}
              action={
                <div className="flex gap-1">
                  <Button variant="ghost" size="icon-sm" aria-label="Move earlier" disabled={selectedIndex === 0} onClick={() => setConfig(moveShot(config, selected.key, -1))}>←</Button>
                  <Button variant="ghost" size="icon-sm" aria-label="Move later" disabled={selectedIndex === config.shots.length - 1} onClick={() => setConfig(moveShot(config, selected.key, 1))}>→</Button>
                  <Button variant="ghost" size="icon-sm" aria-label="Remove this screenshot" onClick={() => remove(selected.key)}>✕</Button>
                </div>
              }
            >
              <div className="space-y-1.5">
                <label htmlFor="headline" className="text-xs font-medium">Headline</label>
                <Textarea
                  id="headline"
                  rows={2}
                  value={selected.headline ?? ""}
                  placeholder={"Know what's\n*working*"}
                  onChange={(e) => patch({ headline: e.target.value })}
                />
                <p className="text-[11px] text-muted-foreground">
                  2 to 5 words. Wrap the key words in *asterisks*; press Enter to choose the line break.
                </p>
              </div>
              <div className="space-y-1.5">
                <label htmlFor="subheading" className="text-xs font-medium">Subheading</label>
                <Input id="subheading" value={selected.subheading ?? ""} onChange={(e) => patch({ subheading: e.target.value })} />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1.5">
                  <label htmlFor="kicker" className="text-xs font-medium">Label above</label>
                  <Input id="kicker" value={selected.kicker ?? ""} onChange={(e) => patch({ kicker: e.target.value || undefined })} />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="badge" className="text-xs font-medium">Sticker</label>
                  <Input id="badge" value={selected.badge ?? ""} placeholder="No ads" onChange={(e) => patch({ badge: e.target.value || undefined })} />
                </div>
              </div>
              <div className="space-y-1.5">
                <label htmlFor="layout" className="text-xs font-medium">Layout</label>
                <select
                  id="layout"
                  className={selectClass}
                  value={selected.layout ?? ""}
                  onChange={(e) => patch({ layout: (e.target.value || undefined) as ShotStyle["layout"] | undefined })}
                >
                  <option value="">Theme&apos;s choice ({design.layout})</option>
                  {LAYOUTS.map((l) => <option key={l} value={l}>{LAYOUT_LABELS[l]}</option>)}
                </select>
              </div>
              <div className="space-y-1.5">
                <label htmlFor="frame" className="text-xs font-medium">Device</label>
                <select
                  id="frame"
                  className={selectClass}
                  value={selected.frame ?? ""}
                  onChange={(e) => patch({ frame: (e.target.value || undefined) as ShotStyle["frame"] | undefined })}
                >
                  <option value="">Theme&apos;s choice ({design.frame})</option>
                  {FRAMES.map((f) => <option key={f} value={f}>{FRAME_LABELS[f]}</option>)}
                </select>
              </div>
              <Segmented
                label="Caption"
                value={design.text}
                options={[{ value: "top", label: "Above" }, { value: "bottom", label: "Below" }]}
                onChange={(text) => patch({ text })}
              />
              {styleSlider("scale", "Device size", 60, 160, "%")}
              {styleSlider("tilt", "Tilt", -30, 30, "°")}
              {styleSlider("headlineSize", "Headline size", 60, 160, "%")}
            </Section>
          )}

          <Section title="Sizes" description="Each one is rendered at the exact pixel size its store asks for.">
            <DeviceList ids={MAIN_DEVICES} config={config} onToggle={(id, on) => setConfig(toggleDevice(config, id, on))} />
            <details>
              <summary className="cursor-pointer text-xs text-muted-foreground hover:text-foreground">More sizes</summary>
              <div className="mt-2">
                <DeviceList
                  ids={DEVICE_SPECS.map((s) => s.id).filter((id) => !MAIN_DEVICES.includes(id))}
                  config={config}
                  onToggle={(id, on) => setConfig(toggleDevice(config, id, on))}
                />
              </div>
            </details>
            <div className="space-y-1.5">
              <label htmlFor="app-name" className="text-xs font-medium">App name</label>
              <Input
                id="app-name"
                value={config.app?.name ?? ""}
                onChange={(e) => setConfig({ ...config, app: { ...config.app, name: e.target.value } })}
              />
            </div>
            <button type="button" onClick={startOver} className="text-[11px] text-muted-foreground underline hover:text-destructive">
              Start over
            </button>
          </Section>
        </aside>

        <section className="min-w-0 space-y-4 self-start lg:sticky lg:top-4">
          {notice && <p className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive" role="alert">{notice}</p>}

          {deviceIds.length > 1 && spec && (
            <div role="tablist" aria-label="Size" className="flex flex-wrap gap-1">
              {deviceIds.map((id) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={id === spec.id}
                  onClick={() => setDeviceId(id)}
                  className={`rounded-full px-3 py-1 text-xs font-medium ${id === spec.id ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground hover:text-foreground"}`}
                >
                  {getDevice(id)!.label}
                </button>
              ))}
            </div>
          )}

          {spec ? (
            <div className="flex gap-4 overflow-x-auto rounded-2xl border bg-muted/40 p-5">
              {visible.map((shot, index) => (
                <button
                  key={shot.key}
                  type="button"
                  aria-pressed={shot.key === selected?.key}
                  onClick={() => setSelectedKey(shot.key)}
                  className={`shrink-0 rounded-xl outline-offset-4 ${shot.key === selected?.key ? "outline-2 outline-primary" : "outline-0"}`}
                >
                  <ShotCanvas config={config} spec={spec} index={index} captures={captures} ready={fontsReady && restored} height={landscape ? 300 : 560} />
                </button>
              ))}
              <button
                type="button"
                onClick={() => captureInput.current?.click()}
                className="flex shrink-0 items-center justify-center rounded-xl border-2 border-dashed px-6 text-sm text-muted-foreground hover:border-primary hover:text-foreground"
                style={{ height: landscape ? 300 : 560 }}
              >
                + Add captures
              </button>
            </div>
          ) : (
            <p className="rounded-2xl border bg-muted/40 p-8 text-sm text-muted-foreground">Pick at least one size on the left to see your screenshots.</p>
          )}

          {spec && (
            <p className="text-xs text-muted-foreground">
              {spec.label}: {spec.output.width}×{spec.output.height} px
              {config.shots.length > spec.maxCount ? `, first ${spec.maxCount} of ${config.shots.length} screenshots (the store's limit)` : ""}.
              The export also holds <code className="font-mono">appshots.json</code> and your captures, so{" "}
              <code className="font-mono">npx appshots-cli render</code> reproduces it from a terminal.
            </p>
          )}

          {findings.length > 0 && (
            <div className="rounded-2xl border bg-card p-5">
              <h2 className="text-sm font-semibold">Store checks</h2>
              <ul className="mt-3 space-y-2 text-sm">
                {findings.map((f, i) => (
                  <li key={i} className="flex gap-2">
                    <span className={`mt-0.5 h-fit shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${f.level === "warn" ? "bg-destructive/10 text-destructive" : "bg-muted text-muted-foreground"}`}>
                      {f.level === "warn" ? "Fix" : "Note"}
                    </span>
                    <span>{f.message}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}

function DeviceList({ ids, config, onToggle }: { ids: string[]; config: AppShotsConfig; onToggle: (id: string, on: boolean) => void }) {
  return (
    <ul className="space-y-1.5">
      {ids.map((id) => {
        const spec = getDevice(id);
        if (!spec) return null;
        return (
          <li key={id}>
            <label className="flex cursor-pointer items-center gap-2 text-sm">
              <input type="checkbox" className="accent-primary" checked={Boolean(config.devices[id])} onChange={(e) => onToggle(id, e.target.checked)} />
              <span>{spec.store === "app-store" ? "App Store" : "Google Play"} · {spec.label}</span>
              <span className="ml-auto text-[11px] tabular-nums text-muted-foreground">{spec.output.width}×{spec.output.height}</span>
            </label>
          </li>
        );
      })}
    </ul>
  );
}
