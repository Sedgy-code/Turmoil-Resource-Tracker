import { existsSync } from "node:fs";
import { test, expect, type Page } from "@playwright/test";
import type { ContributionRankingResponse, MyStanding, SessionResponse } from "../src/lib/types";

// Turmoil Troublemakers on a phone: the guide on Me, and the leaders' "check on" box on the Ranking page.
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

const standing = (value: MyStanding) => async (page: Page) =>
  page.route("**/api/me/standing", (route) => route.fulfill({ json: value }));

test("Me shows the Troublemakers guide and where the member stands", async ({ page }) => {
  await demo(page);
  await standing({ troublemaker: false, daysInClan: 42, score: 64, strikes: 0 })(page);
  await page.goto("/me");
  const card = page.getByRole("region", { name: "Turmoil Troublemakers" });
  await expect(card).toBeVisible();
  await expect(card).toContainText("Leaders choose who joins");
  await expect(card.locator("li")).toHaveCount(3);
  await expect(card.locator("li.done")).toHaveCount(2);
  await expect(card).toContainText("64");
  await noSidewaysScroll(page);
  await card.screenshot({ path: "test-results/troublemakers-me-guide.png" });
});

test("Me tells a Troublemaker where their channel is", async ({ page }) => {
  await demo(page);
  await standing({ troublemaker: true, daysInClan: 90, score: 88, strikes: 0 })(page);
  await page.goto("/me");
  const card = page.getByRole("region", { name: "Turmoil Troublemakers" });
  await expect(card).toContainText("You’re one of the Turmoil Troublemakers.");
  await expect(card).toContainText("#troublemakers");
  await expect(card.locator("li")).toHaveCount(0);
  await card.screenshot({ path: "test-results/troublemakers-me-member.png" });
});

test("the Ranking page lists Troublemakers who are slipping", async ({ page }) => {
  await demo(page);
  await page.route("**/api/ranking", async (route) => {
    const ranking = await (await route.fetch()).json() as ContributionRankingResponse;
    const ranked = ranking.rows.filter((row) => !row.settling);
    // The lowest scorer is a Troublemaker (slipping); the highest is one too (doing fine).
    ranked[0].member.troublemaker = true;
    ranked[0].score = 30;
    ranked.at(-1)!.member.troublemaker = true;
    ranked.at(-1)!.score = 95;
    await route.fulfill({ json: ranking });
  });
  await page.goto("/contribution-ranking");
  const box = page.getByRole("region", { name: /Troublemakers to check on/ });
  await expect(box).toBeVisible();
  await expect(box.locator("li")).toHaveCount(1);
  await expect(box).toContainText("Score 30");
  await expect(page.locator(".rank-table .member-tag-tm")).toHaveCount(2);
  await noSidewaysScroll(page);
  await box.screenshot({ path: "test-results/troublemakers-ranking.png" });
});

test("the Ranking page shows Leader, Officer and Advisor tags from Discord roles", async ({ page }) => {
  await demo(page);
  await page.route("**/api/ranking", async (route) => {
    const ranking = await (await route.fetch()).json() as ContributionRankingResponse;
    const ranked = ranking.rows.filter((row) => !row.settling);
    ranked[0].member.leadershipTitle = "LEADER";
    ranked[1].member.leadershipTitle = "OFFICER";
    ranked[2].member.leadershipTitle = "ADVISOR";
    ranked[2].member.troublemaker = true;
    await route.fulfill({ json: ranking });
  });
  await page.goto("/contribution-ranking");
  await expect(page.locator(".rank-table .member-tag-lead")).toHaveCount(3);
  await expect(page.locator(".member-tag-lead", { hasText: "Clan Strategy and Policy Advisor" })).toBeVisible();
  await expect(page.locator(".member-tag-lead", { hasText: "Leader" })).toBeVisible();
  await expect(page.locator(".member-tag-lead", { hasText: "Officer" })).toBeVisible();
  // The same icons as the Discord roles, not emoji.
  await expect(page.locator(".rank-table .member-tag-lead img")).toHaveCount(3);
  await expect(page.locator(".member-tag-tm img").first()).toHaveAttribute("src", "/roles/troublemaker.svg");
  expect(await page.locator(".member-tag img").evaluateAll((images) => images.every((image) => (image as HTMLImageElement).naturalWidth > 0))).toBe(true);
  await noSidewaysScroll(page);
  await page.locator(".rank-table tbody tr").nth(2).screenshot({ path: "test-results/leadership-tags-ranking.png" });
  await page.locator(".rank-table tbody").screenshot({ path: "test-results/leadership-tags-ranking-list.png" });
});

test("a long name with badges and the Advisor tag still fits on a phone, score included", async ({ page }) => {
  await demo(page);
  await page.route("**/api/ranking", async (route) => {
    const ranking = await (await route.fetch()).json() as ContributionRankingResponse;
    const ranked = ranking.rows.filter((row) => !row.settling);
    ranked[0].member.username = "Antoinelafoufou";
    ranked[0].member.cosmetics = { badge: "war-ready", title: null, accent: null, frame: null };
    ranked[0].member.leadershipTitle = "ADVISOR";
    ranked[0].member.troublemaker = true;
    await route.fulfill({ json: ranking });
  });
  // Snipes and awards add badges beside every name (as on the live Hub).
  const ids = ((await (await page.request.get("/api/ranking")).json()) as ContributionRankingResponse).rows.map((row) => row.member.id);
  await page.route("**/api/recognition", (route) => route.fulfill({ json: {
    snipes: { recent: Object.fromEntries(ids.map((id) => [id, 7])), total: {}, lastWeek: [] }, latestWar: null,
    awards: { month: "2026-11", items: [{ award: "saver", memberIds: ids, value: 5 }, { award: "snipes", memberIds: ids, value: 9 }] },
  } }));
  await page.goto("/contribution-ranking");
  const row = page.locator(".rank-table tbody tr").first();
  await expect(row.locator(".member-tag-lead")).toBeVisible();
  await expect(row.locator(".snipe-badge")).toBeVisible();
  const right = (selector: string) => row.locator(selector).first().evaluate((element) => element.getBoundingClientRect().right);
  // The score stays inside its card, left of the open button.
  const card = await page.locator(".table-scroll").first().evaluate((element) => element.getBoundingClientRect().right);
  expect(await right(".stack-key")).toBeLessThanOrEqual(card);
  expect(await right(".stack-key")).toBeLessThanOrEqual(await row.locator(".stack-toggle").evaluate((element) => element.getBoundingClientRect().left));
  expect(await right(".member-tag-lead")).toBeLessThanOrEqual(await right(".stack-key"));
  // The place number stays on one line.
  expect(await row.locator(".rank-place.stack-only").evaluate((element) => element.getBoundingClientRect().height)).toBeLessThan(40);
  await noSidewaysScroll(page);
  await row.screenshot({ path: "test-results/leadership-tags-long-name.png" });
});

test("the role tags show beside members' names on other pages too", async ({ page }) => {
  await demo(page);
  // Every member list gets its members through the same name component; give everyone a title.
  const titles = ["LEADER", "OFFICER", "ADVISOR"] as const;
  await page.route("**/api/**", async (route) => {
    const response = await route.fetch();
    const type = response.headers()["content-type"] ?? "";
    if (!type.includes("json")) return route.fulfill({ response });
    const text = (await response.text()).replace(/"username":"([^"]*)"/g, (match) => `${match},"leadershipTitle":"${titles[match.length % 3]}","troublemaker":true`);
    await route.fulfill({ response, body: text });
  });
  for (const path of ["/members", "/clan", "/contribution-ranking"]) {
    await page.goto(path);
    await expect(page.locator(".table-member .member-tag-lead:visible, .contrib-name .member-tag-lead:visible").first()).toBeVisible();
    await expect(page.locator(".table-member .member-tag-tm:visible, .contrib-name .member-tag-tm:visible").first()).toBeVisible();
    await noSidewaysScroll(page);
  }
  await page.goto("/members");
  await page.screenshot({ path: "test-results/role-tags-members.png" });
  await page.unrouteAll({ behavior: "ignoreErrors" });
});
