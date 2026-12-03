import { existsSync } from "node:fs";
import { test, expect, type Page } from "@playwright/test";

/*
 * Rarely used screens and the leaders' screens download when someone opens them
 * (src/components/lazy-screens.tsx), not with Home. On a phone: what downloads with Home, what a
 * screen says when its code can't download, and what the phone fetches quietly afterwards.
 */
const baseURL = process.env.PLAYWRIGHT_BASE_URL || "http://localhost:3000";
// On GitHub (CI is set) the tests use Playwright's own Chromium, not the computer's.
const executablePath =
  process.env.CHROMIUM_PATH ||
  (!process.env.CI && existsSync("/usr/bin/chromium") ? "/usr/bin/chromium" : undefined);
test.use({
  baseURL,
  browserName: "chromium",
  launchOptions: { executablePath },
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
});
test.setTimeout(120_000);

test.beforeAll(async ({ request }) => {
  const session = await (await request.get("/api/session")).json();
  test.skip(!session.demo || !session.user, "Run browser workflows with DEMO_MODE=true on a development server.");
});

/** A sentence only that screen's own code contains, to spot its code as it downloads. */
const MEMBER_SCREENS = {
  Builds: "Wins the most simulated arena fights against the other top builds.",
  "Clan → Rankings": "Clan totals copied to your clipboard.",
};
const LEADER_SCREENS = {
  Status: "This clan week, Monday to Monday (UTC). Members still to save are first.",
  Members: "Counts reflect active members registered on this tracker.",
  Ranking: "Minus 40 for never signing in to the Clan Hub.",
  "Player Resource Management": "Note saved. Only admins can see it.",
  Settings: "Clan capacity, strikes and holidays",
};
/** Long enough for the quiet background downloads to have started (2 seconds after Home shows). */
const PAST_BACKGROUND_START_MS = 4000;

/** Keeps the JavaScript the phone downloads, to tell which screens' code has arrived. */
function watchCode(page: Page) {
  const scripts: string[] = [];
  page.on("response", async (response) => {
    if (!new URL(response.url()).pathname.endsWith(".js")) return;
    try {
      scripts.push(await response.text());
    } catch {
      // A download that was stopped has nothing to read.
    }
  });
  return (sentence: string) => scripts.some((script) => script.includes(sentence));
}

/** The phone asks to save data, so nothing downloads in the background. */
async function saveData(page: Page) {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "connection", { configurable: true, value: { saveData: true } });
  });
}

async function openHome(page: Page) {
  await page.goto("/");
  await expect(page.locator(".initial-loading")).toHaveCount(0, { timeout: 60_000 });
  await expect(page.locator(".home-week")).toBeVisible({ timeout: 30_000 });
}

/** Builds is a tab under Me, the way members reach it on a phone. */
async function openBuilds(page: Page) {
  await page.getByRole("navigation", { name: "Quick navigation" }).getByRole("link", { name: "Me", exact: true }).click();
  await page.getByRole("navigation", { name: "Me", exact: true }).getByRole("link", { name: "Builds", exact: true }).click();
}

test("Home leaves rarely used screens for later, and Builds opens when tapped", async ({ page }) => {
  await saveData(page);
  const arrived = watchCode(page);
  await openHome(page);
  await page.waitForTimeout(PAST_BACKGROUND_START_MS);
  expect(arrived(MEMBER_SCREENS.Builds), "Builds' code came with Home").toBe(false);
  await openBuilds(page);
  await expect(page.getByRole("heading", { level: 1, name: "Builds" })).toBeVisible();
  await expect(page.locator(".builds-page")).toBeVisible({ timeout: 60_000 });
  expect(arrived(MEMBER_SCREENS.Builds), "Builds' code arrived when it was opened").toBe(true);
});

test("a screen whose code can't download says so, and Try again opens it", async ({ page }) => {
  await saveData(page);
  await openHome(page);
  let blocked = true;
  await page.route((url) => url.pathname.endsWith(".js"), async (route) => {
    const response = await route.fetch();
    if (blocked && (await response.text()).includes(MEMBER_SCREENS.Builds)) return route.abort("internetdisconnected");
    return route.fulfill({ response });
  });
  // A full reload of the page would forget this.
  await page.evaluate(() => Object.assign(window, { samePage: true }));
  await openBuilds(page);
  const message = page.getByRole("alert").filter({ hasText: "This page couldn’t open." });
  await expect(message).toBeVisible({ timeout: 60_000 });
  await expect(message).toContainText("Check your connection, then try again.");
  // The page keeps its frame: its heading, the tabs and the bar along the bottom.
  await expect(page.getByRole("heading", { level: 1, name: "Builds" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Me", exact: true })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Quick navigation" })).toBeVisible();
  blocked = false;
  await message.getByRole("button", { name: "Try again" }).click();
  await expect(page.locator(".builds-page")).toBeVisible({ timeout: 60_000 });
  await expect(message).toHaveCount(0);
  expect(await page.evaluate(() => "samePage" in window), "Try again opened Builds without reloading the page").toBe(true);
});

test("afterwards a member's phone quietly fetches the other member screens, but not the leaders' ones", async ({ page }) => {
  // The demo account is a leader: show the Hub as a member sees it.
  await page.route("**/api/session", async (route) => {
    const response = await route.fetch();
    const session = await response.json();
    await route.fulfill({ response, json: { ...session, user: session.user && { ...session.user, role: "MEMBER" } } });
  });
  await page.route(/\/api\/bank(?:\?|$)/, async (route) => {
    const response = await route.fetch();
    const bank = await response.json();
    await route.fulfill({ response, json: { ...bank, currentUser: { ...bank.currentUser, role: "MEMBER" } } });
  });
  const arrived = watchCode(page);
  await openHome(page);
  // Clan → Rankings is the last member screen fetched, so the quiet downloads are done once it's here.
  await expect.poll(() => Object.values(MEMBER_SCREENS).every(arrived), { timeout: 60_000 }).toBe(true);
  await page.waitForTimeout(PAST_BACKGROUND_START_MS);
  expect(Object.entries(LEADER_SCREENS).filter(([, sentence]) => arrived(sentence)).map(([screen]) => screen)).toEqual([]);
});
