import { existsSync } from "node:fs";
import { test, expect, type Page } from "@playwright/test";
import type { DewResponse, SessionResponse } from "../src/lib/types";

// Shorter pages on a phone: one table at a time on Clan Rankings, one tier at a time in the Reward
// Shop, no week cards on Weekly History, and tap-to-open pictures on the Tracker Guide.
const baseURL = process.env.PLAYWRIGHT_BASE_URL || "http://localhost:3000";
test.use({
  baseURL,
  browserName: "chromium",
  launchOptions: {
    // On GitHub (CI is set) the tests use Playwright's own Chromium, not the computer's.
    executablePath: process.env.CHROMIUM_PATH ||
      (!process.env.CI && existsSync("/usr/bin/chromium") ? "/usr/bin/chromium" : undefined),
  },
  viewport: { width: 390, height: 844 },
  actionTimeout: 15_000,
});
test.describe.configure({ mode: "serial" });
test.setTimeout(90_000);

async function demo(page: Page) {
  const response = await page.request.get("/api/session");
  expect(response.ok()).toBeTruthy();
  const session = (await response.json()) as SessionResponse;
  test.skip(!session.demo || !session.user, "Run browser workflows with DEMO_MODE=true on a development server.");
}

const noSidewaysScroll = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

test("Clan Rankings shows one table, chosen with resource buttons that stay picked", async ({ page }) => {
  await demo(page);
  await page.goto("/clan");
  const picker = page.getByRole("group", { name: "Resource", exact: true });
  await expect(picker).toBeVisible();
  const buttons = picker.getByRole("button");
  await expect(buttons).toHaveCount(8);
  for (const box of await buttons.evaluateAll((items) => items.map((item) => item.getBoundingClientRect().height))) {
    expect(box).toBeGreaterThanOrEqual(44);
  }
  // The row scrolls sideways inside itself, never the whole page.
  expect(await picker.evaluate((item) => getComputedStyle(item).overflowX)).toBe("auto");
  await noSidewaysScroll(page);

  const boards = page.locator(".contrib-board");
  await expect(boards).toHaveCount(1);
  await expect(picker.getByRole("button", { name: "Skill Tickets" })).toHaveAttribute("aria-pressed", "true");
  await expect(boards.first()).toContainText("Skill Tickets");

  await picker.getByRole("button", { name: "Hammers" }).click();
  await expect(picker.getByRole("button", { name: "Hammers" })).toHaveAttribute("aria-pressed", "true");
  await expect(boards).toHaveCount(1);
  await expect(boards.first()).toContainText("Hammers");

  // A search that matches nobody, then clearing it, keeps the chosen resource.
  const search = page.getByRole("textbox", { name: "Search members…" });
  await search.fill("nobody-has-this-name");
  await expect(boards).toHaveCount(0);
  await search.fill("");
  await expect(boards.first()).toContainText("Hammers");

  await picker.getByRole("button", { name: "Last war points" }).click();
  await expect(boards).toHaveCount(1);
  await expect(boards.first()).toContainText("Last updated");
});

async function shopWith(page: Page, change: (wallet: DewResponse) => DewResponse) {
  await page.route(/\/api\/dew(?:\?|$)/, async (route) => {
    const response = await route.fetch();
    await route.fulfill({ json: change((await response.json()) as DewResponse) });
  });
  await page.goto("/reward-shop");
}
const tierIds = (wallet: DewResponse, cost: number) => wallet.items.filter((item) => !item.legacy && item.cost === cost).map((item) => item.id);

test("the Reward Shop shows one tier, opening on the dearest one with something new to afford", async ({ page }) => {
  await demo(page);
  await shopWith(page, (wallet) => ({ ...wallet, balance: 60, owned: [] }));
  const tiers = page.getByRole("group", { name: "Reward tiers" });
  await expect(tiers.getByRole("button")).toHaveCount(5);
  await expect(tiers.getByRole("button", { name: /50 Clan Points each/ })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".planning-reward-tier:not(.planning-legacy-rewards)")).toHaveCount(1);
  await expect(page.locator(".planning-store-grid").first().locator("article")).toHaveCount(4);
  for (const height of await tiers.getByRole("button").evaluateAll((items) => items.map((item) => item.getBoundingClientRect().height))) {
    expect(height).toBeGreaterThanOrEqual(44);
  }
  await noSidewaysScroll(page);

  await tiers.getByRole("button", { name: /100 Clan Points each/ }).click();
  await expect(tiers.getByRole("button", { name: /100 Clan Points each/ })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("article", { name: "Celestial Crest" })).toBeVisible();
  // The category filter still works inside a tier.
  await page.getByRole("button", { name: "Title", exact: true }).click();
  await expect(page.locator(".planning-store-grid").first().locator("article")).toHaveCount(1);
});

test("the Reward Shop skips a tier the member owns, and opens on the cheapest when nothing fits", async ({ page }) => {
  await demo(page);
  await shopWith(page, (wallet) => ({ ...wallet, balance: 60, owned: tierIds(wallet, 50) }));
  const tiers = page.getByRole("group", { name: "Reward tiers" });
  await expect(tiers.getByRole("button", { name: /25 Clan Points each/ })).toHaveAttribute("aria-pressed", "true");
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await shopWith(page, (wallet) => ({ ...wallet, balance: 3, owned: [] }));
  await expect(tiers.getByRole("button", { name: /10 Clan Points each/ })).toHaveAttribute("aria-pressed", "true");
});

test("Weekly History explains itself in one line and has no list of week cards", async ({ page }) => {
  await demo(page);
  await page.goto("/weeks");
  await expect(page.locator(".page-heading p")).toHaveText(/every Monday at 00:00 UTC/);
  await expect(page.getByRole("heading", { name: "Week by week" })).toBeVisible();
  await expect(page.locator(".archive-intro")).toHaveCount(0);
  await expect(page.locator(".week-card")).toHaveCount(0);
  await expect(page.locator(".archive-note")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Previous week" })).toBeVisible();
  await noSidewaysScroll(page);
});

test("the Tracker Guide opens each picture with a tap and has one card for the three levels", async ({ page }) => {
  await page.goto("/guide");
  await expect(page.getByRole("heading", { name: "Tracker guide" })).toBeVisible();
  await expect(page.locator(".guide-card")).toHaveCount(12);
  await expect(page.locator(".guide-card img")).toHaveCount(0);

  const tickets = page.getByRole("button", { name: "Skill Tickets" });
  expect((await tickets.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await tickets.click();
  await expect(tickets).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByRole("img", { name: "Skills screen → the green ticket number at the top left." })).toBeVisible();

  const levels = page.locator(".guide-card", { has: page.getByRole("button", { name: "Mount level" }) });
  await expect(levels.getByRole("button")).toHaveCount(3);
  await levels.getByRole("button", { name: "Egg/pet level" }).click();
  await expect(levels.getByRole("img", { name: "Pets screen → tap ⓘ next to Summon. Use the Level number at the top." })).toBeVisible();
  await noSidewaysScroll(page);
});

test("Manage Members cards fit a phone: one-line names, no squeezed Discord IDs, nothing spilling out", async ({ page }) => {
  await demo(page);
  // Real Discord IDs are 18–19 digits, and a holiday makes the longest status ("Away until …").
  await page.route(/\/api\/members(?:\?|$)/, async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as { members: { username: string; discordId: string; holidayUntil?: string | null }[] };
    body.members.forEach((member, index) => { member.discordId = String(710155781076549652n + BigInt(index)); });
    body.members[1].username = "BabyChunTheGreatest";
    body.members[1].holidayUntil = "2026-12-20";
    await route.fulfill({ json: body });
  });
  await page.goto("/members");
  const cards = page.locator("table.stack-table > tbody > tr");
  await expect(cards.first()).toBeVisible();
  await noSidewaysScroll(page);

  // Folded, each card's title is one line of name, with no Discord ID wrapping over three lines.
  for (const card of (await cards.all()).slice(0, 5)) {
    const name = card.locator(".member-name").first();
    const height = await name.evaluate((item) => item.getBoundingClientRect().height);
    expect(height).toBeLessThan(34);
    await expect(card.locator(".member-discord")).toBeHidden();
  }

  // Opened, the Discord ID sits on one line and every pill stays inside the card.
  const away = cards.filter({ hasText: "BabyChunTheGreatest" });
  await away.locator(".stack-toggle").click();
  await expect(away.getByText("Away until 2026-12-20")).toBeVisible();
  const id = away.locator(".member-discord");
  await expect(id).toBeVisible();
  expect(await id.evaluate((item) => item.getBoundingClientRect().height)).toBeLessThan(26);
  const spills = await away.evaluate((row) => {
    const edge = row.getBoundingClientRect();
    const cells = [...row.querySelectorAll(":scope > td")];
    return [...row.querySelectorAll(".status-badge, .role-badge, .roster-strikes")].filter((pill) => {
      const box = pill.getBoundingClientRect();
      const cell = cells.find((td) => td.contains(pill))!.getBoundingClientRect();
      return box.right > Math.min(edge.right, cell.right) + 1 || box.left < Math.max(edge.left, cell.left) - 1;
    }).map((pill) => pill.textContent);
  });
  expect(spills).toEqual([]);
});
