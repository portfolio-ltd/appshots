import Image from "next/image";
import Link from "next/link";
import { CopyCommand } from "@/components/CopyCommand";
import { Button } from "@/components/ui/button";
import { BASE_PATH, REPO_URL, SITE_NAME } from "@/lib/site";
import { THEMES } from "@/lib/themes";

const STEPS = [
  {
    command: "npx appshots-cli init ./screenshots",
    title: "Point it at your captures",
    body: "It reads the pixel sizes, works out which devices they came from and writes one appshots.json with a caption slot per screen.",
  },
  {
    command: "npx appshots-cli try",
    title: "See your app in every theme",
    body: "One image with your own screens in all eleven looks, so you choose with your eyes instead of a settings panel.",
  },
  {
    command: "npx appshots-cli render",
    title: "Get the store files",
    body: "Exact App Store and Google Play pixel sizes, PNG without an alpha channel, a contact sheet of each set. Add --fastlane to write straight into deliver and supply folders.",
  },
];

const FACTS = [
  {
    title: "No browser, no API key",
    body: "The renderer is plain Node with one native dependency. It never starts Chrome, never calls an image model and works offline, on your laptop or in CI.",
  },
  {
    title: "Your real UI, untouched",
    body: "Captures are placed, not regenerated. What reviewers and users see in the listing is pixel for pixel what your app shows.",
  },
  {
    title: "The same pixels every time",
    body: "Every wobble of a hand-drawn line comes from a seed. The same appshots.json gives the same images, so a set can live in git and be reviewed in a pull request.",
  },
  {
    title: "Knows the store rules",
    body: "appshots check flags prices, rankings, calls to action, Apple recognitions and type-only sets before review does. Ratings and testimonials are left out of Play images automatically.",
  },
  {
    title: "Both stores from one file",
    body: "iPhone, iPad, Watch, Android phones and tablets, Chromebook, TV, XR and the Play feature graphic. Captions are written once and translated per locale.",
  },
  {
    title: "Free and open source",
    body: "AGPL-3.0. No account, no watermark, no upload: in the studio your captures never leave the browser.",
  },
];

const COMPARE: { name: string; rows: [string, string, string, string] }[] = [
  { name: "AppShots", rows: ["One command, or your coding agent", "Nothing but Node", "Your real captures", "Built in"] },
  { name: "Browser-based generators", rows: ["Manual, per screenshot", "A browser session, often an account", "Your real captures", "Rarely"] },
  { name: "Headless-browser toolkits", rows: ["Scripted", "Chrome or Playwright, a dev server", "Your real captures", "No"] },
  { name: "AI image generators", rows: ["A prompt", "A paid image API", "Redrawn, can differ from the app", "No"] },
  { name: "Design-tool templates", rows: ["Manual, per screenshot", "A design tool and its export step", "Your real captures", "No"] },
];

export default function HomePage() {
  return (
    <main className="min-h-screen bg-background">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-4 py-5">
        <span className="font-heading text-lg font-extrabold tracking-tight text-primary">{SITE_NAME}</span>
        <nav className="flex items-center gap-5 text-sm text-muted-foreground">
          <Link href="/studio" className="hover:text-foreground">Studio</Link>
          <a href={`${REPO_URL}#readme`} target="_blank" rel="noopener noreferrer" className="hover:text-foreground">Docs</a>
          <a href={REPO_URL} target="_blank" rel="noopener noreferrer" className="hover:text-foreground">GitHub</a>
        </nav>
      </header>

      <section className="mx-auto max-w-6xl px-4 pt-10 text-center">
        <p className="inline-block rounded-full bg-primary/10 px-3 py-1 text-xs font-semibold uppercase tracking-widest text-primary">
          Free &amp; open source · v2
        </p>
        <h1 className="mx-auto mt-5 max-w-3xl text-4xl font-extrabold sm:text-6xl">
          Store screenshots that look designed. From one command.
        </h1>
        <p className="mx-auto mt-5 max-w-2xl text-lg text-muted-foreground">
          {SITE_NAME} turns raw simulator captures into App Store and Google Play screenshots with real art direction:
          hand-drawn outlines, considered type, exact store sizes. Run it from a terminal, hand it to your coding agent,
          or use the studio in your browser.
        </p>
        <div className="mx-auto mt-8 max-w-xl text-left">
          <CopyCommand command="npx appshots-cli init ./screenshots" />
        </div>
        <div className="mt-5 flex flex-wrap justify-center gap-3">
          <Button asChild size="lg" className="px-6 shadow-lg shadow-primary/20">
            <Link href="/studio">Open the studio</Link>
          </Button>
          <Button asChild size="lg" variant="outline" className="px-6">
            <a href={REPO_URL} target="_blank" rel="noopener noreferrer">Star on GitHub</a>
          </Button>
        </div>
      </section>

      <figure className="mx-auto mt-12 max-w-7xl px-4">
        <Image
          src={`${BASE_PATH}/gallery/hero.webp`}
          alt="Five App Store screenshots of a habit tracker in the Marker theme: blue hand-drawn phone outlines, orange crayon shapes and underlined headlines on paper."
          width={2100}
          height={925}
          priority
          className="h-auto w-full rounded-2xl border"
        />
        <figcaption className="mt-3 text-center text-xs text-muted-foreground">
          The output of <code className="font-mono">appshots render</code> on five raw captures of Notchday, a habit tracker. No design tool was opened.
        </figcaption>
      </figure>

      <section className="mx-auto max-w-6xl px-4 py-20">
        <h2 className="text-3xl font-extrabold">Three commands</h2>
        <ol className="mt-8 grid gap-6 lg:grid-cols-3">
          {STEPS.map((step, i) => (
            <li key={step.command} className="space-y-3 rounded-2xl border bg-card p-5">
              <p className="font-mono text-xs text-muted-foreground">0{i + 1}</p>
              <h3 className="text-lg font-bold">{step.title}</h3>
              <CopyCommand command={step.command} className="text-xs" />
              <p className="text-sm text-muted-foreground">{step.body}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="border-y bg-muted/30">
        <div className="mx-auto max-w-6xl px-4 py-20">
          <h2 className="text-3xl font-extrabold">Eleven themes, each a full art direction</h2>
          <p className="mt-3 max-w-2xl text-muted-foreground">
            A theme is more than a background: it sets the type pairing, how the device is drawn, how key words are
            marked, and a different composition for each position in the set. Every image below is the same four
            captures and the same captions.
          </p>
          <div className="mt-10 grid gap-8 md:grid-cols-2">
            {THEMES.map((theme) => (
              <figure key={theme.id}>
                <Image
                  src={`${BASE_PATH}/gallery/${theme.id}.webp`}
                  alt={`Four screenshots in the ${theme.label} theme. ${theme.blurb}`}
                  width={1280}
                  height={700}
                  className="h-auto w-full rounded-xl border"
                />
                <figcaption className="mt-3">
                  <span className="font-mono text-sm font-semibold">{theme.id}</span>
                  <span className="ml-2 text-sm text-muted-foreground">{theme.blurb}</span>
                </figcaption>
              </figure>
            ))}
          </div>
        </div>
      </section>

      <section className="mx-auto grid max-w-6xl gap-10 px-4 py-20 lg:grid-cols-2">
        <div>
          <h2 className="text-3xl font-extrabold">Or let your coding agent do it</h2>
          <p className="mt-3 text-muted-foreground">
            The {SITE_NAME} skill teaches Claude Code, Codex, Cursor, Gemini CLI and other agents the whole job: look at
            each capture, write captions that sell the screen, pick a theme that suits the app, render, look at the
            result and fix what is off. Ask for &ldquo;store screenshots for this app&rdquo; and review the contact sheet.
          </p>
        </div>
        <div className="space-y-4">
          <div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-widest text-muted-foreground">Claude Code</p>
            <CopyCommand command="/plugin install appshots --marketplace portfolio-ltd/appshots" className="text-xs" />
          </div>
          <div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-widest text-muted-foreground">Any agent that reads skills</p>
            <CopyCommand command="npx skills add portfolio-ltd/appshots" className="text-xs" />
          </div>
        </div>
      </section>

      <section className="border-y bg-muted/30">
        <div className="mx-auto grid max-w-6xl gap-8 px-4 py-20 sm:grid-cols-2 lg:grid-cols-3">
          {FACTS.map((fact) => (
            <div key={fact.title} className="space-y-2">
              <h3 className="text-base font-bold">{fact.title}</h3>
              <p className="text-sm text-muted-foreground">{fact.body}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 py-20">
        <h2 className="text-3xl font-extrabold">How it compares</h2>
        <p className="mt-3 max-w-2xl text-muted-foreground">
          There are good tools in each of these groups, and some do things {SITE_NAME} does not, such as 3D device
          mockups or free-form layout. This is where it sits.
        </p>
        <div className="mt-8 overflow-x-auto">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead>
              <tr className="border-b text-xs uppercase tracking-wider text-muted-foreground">
                <th scope="col" className="py-3 pr-4 font-semibold">Approach</th>
                <th scope="col" className="py-3 pr-4 font-semibold">A whole set takes</th>
                <th scope="col" className="py-3 pr-4 font-semibold">Needs</th>
                <th scope="col" className="py-3 pr-4 font-semibold">The UI shown is</th>
                <th scope="col" className="py-3 font-semibold">Store-rule checks</th>
              </tr>
            </thead>
            <tbody>
              {COMPARE.map((row, i) => (
                <tr key={row.name} className={`border-b ${i === 0 ? "font-medium" : "text-muted-foreground"}`}>
                  <th scope="row" className={`py-3 pr-4 font-semibold ${i === 0 ? "text-primary" : "text-foreground"}`}>{row.name}</th>
                  {row.rows.map((cell, c) => <td key={c} className="py-3 pr-4">{cell}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <footer className="mx-auto flex max-w-6xl flex-wrap justify-between gap-2 border-t px-4 py-8 text-xs text-muted-foreground">
        <span>{SITE_NAME} is licensed under AGPL-3.0. Not affiliated with Apple or Google.</span>
        <span className="flex gap-4">
          <a href="https://www.npmjs.com/package/appshots-cli" target="_blank" rel="noopener noreferrer" className="hover:text-foreground">npm</a>
          <a href={REPO_URL} target="_blank" rel="noopener noreferrer" className="hover:text-foreground">Source code &amp; issues</a>
        </span>
      </footer>
    </main>
  );
}
