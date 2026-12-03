import { existsSync } from "node:fs";
import { test, expect, type Page } from "@playwright/test";

// On a phone, the numbers and labels people read are at least 12px, and the key figures about 13px.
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

/**
 * Text on screen inside `selector` that is smaller than `min` px. Left out: text only screen readers
 * hear, and a member picture's initials (they show only when the picture can't load).
 */
function smallerThan(page: Page, selector: string, min: number) {
  return page.evaluate(([selector, min]) => {
    const shown = (element: Element) => {
      const box = element.getBoundingClientRect();
      if (box.width < 1 || box.height < 1 || element.closest(".visually-hidden, .avatar")) return false;
      for (let item: Element | null = element; item; item = item.parentElement) {
        const style = getComputedStyle(item);
        if (style.display === "none" || style.visibility === "hidden") return false;
      }
      return true;
    };
    const found: string[] = [];
    for (const root of document.querySelectorAll(selector)) {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const text = node.textContent?.trim();
        const element = node.parentElement;
        if (!text || !element || !shown(element)) continue;
        const size = parseFloat(getComputedStyle(element).fontSize);
        if (size < min) found.push(`${size}px "${text.slice(0, 30)}" (${element.className || element.tagName})`);
      }
    }
    return [...new Set(found)];
  }, [selector, min] as const);
}

const PAGES = [
  { name: "War → This Week", path: "/war", figures: ".war-day-clan b" },
  { name: "Reward Shop", path: "/reward-shop", figures: ".planning-store-price, .planning-weekly-reward strong > span, .planning-dew-balance strong" },
];

for (const { name, path, figures } of PAGES) {
  test(`${name}: every number and label on a phone is easy to read`, async ({ page }) => {
    await page.goto(path);
    await expect(page.locator(".initial-loading")).toHaveCount(0, { timeout: 60_000 });
    await expect(page.locator(figures).first()).toBeVisible({ timeout: 30_000 });
    // The page and the bar along the top. The labels in the bottom bar stay the size phone apps use
    // under their tab icons, so all six still fit across in every language.
    expect(await smallerThan(page, "main, .topbar", 12)).toEqual([]);
    expect(await smallerThan(page, figures, 13)).toEqual([]);
    // Still fits the phone's width.
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  });
}
