import { existsSync } from "node:fs";
import { test, expect, type BrowserContext, type Page } from "@playwright/test";

// Small slips on a phone: arrows that point the right way in Arabic, countdowns in the
// member's language, times in UTC, and what a screen reader hears.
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
test.setTimeout(90_000);

test.beforeAll(async ({ request }) => {
  const session = await (await request.get("/api/session")).json();
  test.skip(!session.demo || !session.user, "Run browser workflows with DEMO_MODE=true on a development server.");
});

async function useLanguage(context: BrowserContext, language: string) {
  await context.addCookies([{ name: "turmoil_language", value: language, url: baseURL }]);
  await context.addInitScript((code) => {
    try { localStorage.setItem("turmoil-language", code); } catch { /* private window */ }
  }, language);
}

/** The sign-in screen, as someone who isn't signed in sees it. */
async function signedOut(page: Page) {
  await page.route("**/api/session", async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...(await response.json()), user: null } });
  });
  await page.goto("/");
  await expect(page.locator(".discord-button")).toBeVisible();
}

/** -1 when the element is drawn mirrored (scaleX(-1)), 1 when not. */
const flip = (page: Page, selector: string) =>
  page.locator(selector).first().evaluate((element) => new DOMMatrix(getComputedStyle(element).transform).a);

for (const language of ["en", "ar"]) {
  test(`sign-in arrows sit where they belong (${language})`, async ({ page, context }) => {
    await useLanguage(context, language);
    await signedOut(page);
    // The language menu's little arrow is inside its box, not off at the edge of the screen.
    const picker = await page.locator(".login-language").boundingBox();
    const chevron = await page.locator(".login-language .language-chevron").boundingBox();
    expect(chevron!.x).toBeGreaterThanOrEqual(picker!.x);
    expect(chevron!.x + chevron!.width).toBeLessThanOrEqual(picker!.x + picker!.width);
    // The Discord button's arrow is at the far end of the button and points onwards.
    const button = await page.locator(".discord-button").boundingBox();
    const arrow = await page.locator(".discord-button > svg.lucide-arrow-right").boundingBox();
    if (language === "ar") {
      expect(arrow!.x - button!.x).toBeLessThan(40);
      expect(await flip(page, ".discord-button > svg.lucide-arrow-right")).toBe(-1);
    } else {
      expect(button!.x + button!.width - (arrow!.x + arrow!.width)).toBeLessThan(40);
      expect(await flip(page, ".discord-button > svg.lucide-arrow-right")).toBe(1);
    }
  });
}

test("arrows and chevrons point the other way in Arabic", async ({ page, context }) => {
  await useLanguage(context, "ar");
  await page.goto("/resources");
  // The week picker: "previous week" points right and "next week" points left in Arabic.
  await expect(page.locator("main svg.lucide-chevron-left").first()).toBeVisible();
  for (const selector of ["main svg.lucide-chevron-left", "main svg.lucide-chevron-right"]) {
    expect(await flip(page, selector), selector).toBe(-1);
  }
  await page.goto("/");
  await expect(page.locator("main svg.lucide-arrow-right").first()).toBeVisible();
  expect(await flip(page, "main svg.lucide-arrow-right")).toBe(-1);
});

test("countdowns are in the member's language", async ({ page, context }) => {
  await useLanguage(context, "ar");
  await page.goto("/war");
  const timer = page.locator(".war-week-timer");
  await expect(timer).toBeVisible();
  // "Day 4 starts in 21h 13m" built in English would leave Latin d/h/m in the Arabic text.
  await expect(timer).not.toHaveText(/\d+\s*[dhm]\b/);
});

test("last-saved tooltips are in UTC, not the phone's time", async ({ page }) => {
  await page.goto("/members");
  const cells = page.locator("td[title].stack-key");
  await expect(cells.first()).toBeAttached();
  const titles = (await cells.evaluateAll((items) => items.map((item) => item.getAttribute("title") ?? ""))).filter(Boolean);
  expect(titles.length).toBeGreaterThan(0);
  for (const title of titles) expect(title).toMatch(/UTC$/);
});

test("screen readers skip the closed phone menu and member pictures", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  // Off screen on a phone until opened, so it isn't read out on every page.
  await expect(page.getByRole("navigation", { name: "Main navigation" })).toHaveCount(0);
  const menu = page.getByRole("button", { name: "Open navigation" });
  await expect(menu).toHaveAttribute("aria-expanded", "false");
  await menu.click();
  await expect(page.getByRole("navigation", { name: "Main navigation" })).toBeVisible();
  await expect(menu).toHaveAttribute("aria-expanded", "true");
  // A member's picture (or its initials) sits next to their name: it isn't read out again.
  for (const avatar of await page.locator(".avatar").all()) await expect(avatar).toHaveAttribute("aria-hidden", "true");
});
