import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { test } from "node:test";
import { backgroundDownloadsAllowed, screenCode } from "../src/lib/screen-code";

/*
 * What a phone downloads to open the Hub: every page is src/components/tracker.tsx, so the first
 * download is that file and everything it imports statically, all the way down. Code reached only
 * through import("…") downloads later, when a screen needs it.
 */
const root = process.cwd();

/** Modules a file imports statically. `import type` never reaches the browser, and import("…") is not static. */
function staticImports(file: string): string[] {
  const source = readFileSync(file, "utf8");
  return [...source.matchAll(/^\s*(?:import|export)\s+(type\s+)?(?:[\w$*{},\s]+?\s+from\s+)?["']([^"']+)["']/gm)]
    .filter((match) => !match[1])
    .map((match) => match[2]);
}
function lazyImports(file: string): string[] {
  return [...readFileSync(file, "utf8").matchAll(/\bimport\(\s*["']([^"']+)["']\s*\)/g)].map((match) => match[1]);
}
/** The project file a specifier points at; packages, styles and data files are left out. */
function resolveModule(from: string, specifier: string): string | null {
  const base = specifier.startsWith("@/") ? join(root, "src", specifier.slice(2))
    : specifier.startsWith(".") ? join(dirname(from), specifier) : null;
  if (!base) return null;
  return [base, `${base}.ts`, `${base}.tsx`, join(base, "index.ts"), join(base, "index.tsx")]
    .find((candidate) => /\.tsx?$/.test(candidate) && existsSync(candidate)) ?? null;
}
function firstDownload(entry: string): Set<string> {
  const seen = new Set<string>();
  const queue = [join(root, entry)];
  while (queue.length) {
    const file = queue.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    for (const specifier of staticImports(file)) {
      const target = resolveModule(file, specifier);
      if (target) queue.push(target);
    }
  }
  return new Set([...seen].map((file) => relative(root, file)));
}

/** What members use every week, and the frame around every page: part of the first download. */
const WEEKLY = {
  "Home": "src/components/home-week.tsx",
  "My Resources (vote and ascend prompts; the form is in tracker.tsx)": "src/components/resources-vote.tsx",
  "War → This Week": "src/components/war-week.tsx",
  "Spending Order": "src/components/spending-order.tsx",
  "Snipes": "src/components/snipe-planner.tsx",
  "Me": "src/components/me-page.tsx",
  "Menus": "src/lib/navigation.ts",
  "Offline banner": "src/components/offline.tsx",
  "Language picker": "src/components/language-picker.tsx",
  "Clan Points in the top bar": "src/components/clan-points-balance.tsx",
};
/** Rarely used screens and the leaders' screens, each with the file its code starts in. */
const RARE = {
  "Builds": "src/components/builds.tsx",
  "Weekly History": "src/components/weekly-history.tsx",
  "War Results and Vials": "src/components/war-results.tsx",
  "Clan Tech": "src/components/clan-tech.tsx",
  "Points Calculator": "src/components/war-planner.tsx",
  "Reward Shop": "src/components/dew-store.tsx",
  "Clan → Rankings": "src/components/clan-rankings.tsx",
  "Status board": "src/components/status-board.tsx",
  "Members": "src/components/members-manager.tsx",
  "Ranking": "src/components/contribution-ranking.tsx",
  "Player Resource Management": "src/components/hoarding-watch.tsx",
  "Settings": "src/components/leadership-settings.tsx",
};
/** Parts only those screens use. */
const RARE_PARTS = [
  "src/components/bank-history.tsx",
  "src/components/member-history.tsx",
  "src/components/monthly-awards.tsx",
  "src/components/snipe-champions.tsx",
  "src/components/record-editor.tsx",
];

test("opening the Hub downloads the weekly screens and the page frame", () => {
  const first = firstDownload("src/components/tracker.tsx");
  for (const [screen, file] of Object.entries(WEEKLY)) assert.ok(first.has(file), `${screen} (${file}) is in the first download`);
});

test("rarely used screens and the leaders' screens are left out of the first download", () => {
  const first = firstDownload("src/components/tracker.tsx");
  const included = [...Object.values(RARE), ...RARE_PARTS].filter((file) => first.has(file));
  assert.deepEqual(included, []);
});

test("each rarely used screen downloads when it is opened", () => {
  const registry = "src/components/lazy-screens.tsx";
  assert.ok(existsSync(join(root, registry)), `${registry} lists the screens that download when opened`);
  const loaded = new Set(lazyImports(join(root, registry)).map((specifier) => {
    const file = resolveModule(join(root, registry), specifier);
    return file && relative(root, file);
  }));
  for (const [screen, file] of Object.entries(RARE)) {
    assert.ok(existsSync(join(root, file)), `${screen}: ${file} exists`);
    assert.ok(loaded.has(file), `${screen} (${file}) downloads when opened`);
  }
});

/** A stand-in for a screen's code download that the test finishes by hand. */
function download<T>() {
  const calls: { resolve: (value: T) => void; reject: (error: Error) => void }[] = [];
  const start = () => new Promise<T>((resolve, reject) => { calls.push({ resolve, reject }); });
  return { start, calls };
}

test("a screen's code downloads once, even when the screen is opened twice at once", async () => {
  const fake = download<string>();
  const code = screenCode(fake.start);
  assert.equal(code.current(), undefined, "nothing is there before the download");
  const first = code.load();
  const second = code.load();
  assert.equal(fake.calls.length, 1, "one download for both");
  fake.calls[0].resolve("Builds");
  assert.equal(await first, "Builds");
  assert.equal(await second, "Builds");
  // Kept: an opened screen shows straight away, without waiting or downloading again.
  assert.equal(code.current(), "Builds");
  assert.equal(await code.load(), "Builds");
  assert.equal(fake.calls.length, 1);
});

test("a failed download can be tried again", async () => {
  const fake = download<string>();
  const code = screenCode(fake.start);
  const failed = code.load();
  fake.calls[0].reject(new Error("offline"));
  await assert.rejects(failed, /offline/);
  assert.equal(code.current(), undefined);
  const retried = code.load();
  assert.equal(fake.calls.length, 2, "Try again downloads again instead of repeating the old failure");
  fake.calls[1].resolve("Builds");
  assert.equal(await retried, "Builds");
  assert.equal(code.current(), "Builds");
});

test("background downloads wait when the phone saves data or is offline", () => {
  assert.equal(backgroundDownloadsAllowed({ onLine: true }), true);
  assert.equal(backgroundDownloadsAllowed({ onLine: true, connection: { saveData: false } }), true);
  assert.equal(backgroundDownloadsAllowed({ onLine: true, connection: { saveData: true } }), false);
  assert.equal(backgroundDownloadsAllowed({ onLine: false }), false);
  // Browsers that don't say (no connection details) still get the faster screens.
  assert.equal(backgroundDownloadsAllowed({}), true);
});
