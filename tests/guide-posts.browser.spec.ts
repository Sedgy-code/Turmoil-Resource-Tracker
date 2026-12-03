import { existsSync } from "node:fs";
import { test, expect } from "@playwright/test";

// Leadership → Discord Posts, in demo mode: the previews and buttons show, and pressing a button
// (after its confirm) sends nothing to Discord.
const baseURL = process.env.PLAYWRIGHT_BASE_URL || "http://localhost:3000";
test.use({
  baseURL,
  browserName: "chromium",
  launchOptions: {
    executablePath: process.env.CHROMIUM_PATH ||
      (!process.env.CI && existsSync("/usr/bin/chromium") ? "/usr/bin/chromium" : undefined),
  },
  viewport: { width: 390, height: 844 },
  actionTimeout: 15_000,
});
test.setTimeout(120_000);

test("leaders see each Discord post's preview and its button; demo mode sends nothing", async ({ page }) => {
  const posted: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST" && request.url().includes("/api/discord/guides")) posted.push(request.postData() ?? "");
  });
  await page.goto("/discord-posts");
  await expect(page.getByRole("heading", { level: 1, name: "Discord Posts" })).toBeVisible({ timeout: 60_000 });
  for (const name of ["about-us", "ascension-guide", "forge-guide", "game-guide", "rewards-guide"])
    await expect(page.getByRole("heading", { level: 2, name: `#${name}` })).toBeVisible();
  await expect(page.getByText("Demo mode: nothing is sent to Discord.")).toBeVisible();

  const ascension = page.locator('[data-channel="ascension"]');
  await expect(ascension.getByText("Not posted yet")).toBeVisible();
  const button = ascension.getByRole("button", { name: "Post to #ascension-guide" });
  await expect(button).toBeEnabled();

  // The preview looks like the Discord post: titles, bold text, the Skills pictures as a gallery, footers.
  await ascension.getByRole("button", { name: "Show the preview" }).click();
  const preview = ascension.locator(".guide-discord");
  await expect(preview.getByText("Quick Costs", { exact: true })).toBeVisible();
  await expect(preview.locator("strong", { hasText: "Skills:" }).first()).toBeVisible();
  await expect(preview.getByText("Turmoil Guides · Ascension · from JBUC10")).toBeVisible();
  const skillsPictures = preview.locator('img[src="/discord/guides/ascension-5-v3-part1.webp"], img[src="/discord/guides/ascension-5-v3-part2.webp"]');
  await expect(skillsPictures).toHaveCount(2);
  // Two messages: Discord allows 10 embeds per message.
  await expect(preview.locator(".guide-message")).toHaveCount(2);
  await skillsPictures.first().scrollIntoViewIfNeeded();
  await expect.poll(() => skillsPictures.first().evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0), { timeout: 15_000 }).toBe(true);

  // Code blocks in #forge-guide.
  const forge = page.locator('[data-channel="forge"]');
  await forge.getByRole("button", { name: "Show the preview" }).click();
  await expect(forge.locator(".guide-code").first()).toContainText("Cost = Base × (1 − Forge Upgrade Cost %)");

  // Nothing is wider than the phone.
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

  // The button asks first; saying no sends nothing.
  page.once("dialog", (dialog) => { expect(dialog.message()).toContain("#ascension-guide"); void dialog.dismiss(); });
  await button.click();
  await page.waitForTimeout(300);
  expect(posted).toHaveLength(0);

  // Saying yes asks the Hub, which in demo mode refuses to send anything.
  page.once("dialog", (dialog) => void dialog.accept());
  await button.click();
  await expect(page.locator(".toast")).toContainText("Demo mode: nothing is sent to Discord.");
  expect(posted).toEqual([JSON.stringify({ channel: "ascension" })]);
  await expect(ascension.getByText("Not posted yet")).toBeVisible();
});

test("the Hub refuses a channel that isn't one of the posts", async ({ request }) => {
  const response = await request.post("/api/discord/guides", { data: { channel: "nope" }, headers: { Origin: baseURL } });
  expect(response.status()).toBe(400);
});
