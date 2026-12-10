import { existsSync } from "node:fs";
import {
  test,
  expect,
  type APIRequestContext,
  type Page,
} from "@playwright/test";
import type {
  BankHistoryResponse,
  ClanSettings,
  DashboardResponse,
  DewResponse,
  ResourceEntry,
  SessionResponse,
  SnipesResponse,
  WarActivity,
} from "../src/lib/types";
import { CHANCE_PLANNING_DETAILS, EMPTY_RESOURCES, RESOURCE_FIELDS } from "../src/lib/resources";
import { WAR_ACTIVITIES } from "../src/lib/war";
import { forgePointsPerHammer, validForgeLevel } from "../src/lib/forge";
import { minutesBeforeReset, snipeDay } from "../src/lib/snipe-day";
import { TEST_RATES } from "./legacy-rates";

const baseURL = process.env.PLAYWRIGHT_BASE_URL || "http://localhost:3000";
test.use({
  baseURL,
  browserName: "chromium",
  launchOptions: {
    // On GitHub (CI is set) the tests use Playwright's own Chromium, not the computer's.
    executablePath: process.env.CHROMIUM_PATH ||
      (!process.env.CI && existsSync("/usr/bin/chromium") ? "/usr/bin/chromium" : undefined),
  },
  viewport: { width: 1440, height: 1000 },
  actionTimeout: 15_000,
});
test.describe.configure({ mode: "serial" });
test.setTimeout(90_000);

async function read<T>(request: APIRequestContext, path: string): Promise<T> {
  const response = await request.get(path);
  expect(response.ok(), await response.text()).toBeTruthy();
  return response.json() as Promise<T>;
}

async function ownBank(request: APIRequestContext) {
  const data = await read<DashboardResponse>(request, "/api/bank");
  const entry = data.entries.find((row) => row.memberId === data.currentUser.id);
  expect(entry, "Demo admin must have a bank fixture").toBeTruthy();
  return { data, entry: entry! };
}

async function saveBank(request: APIRequestContext, entry: ResourceEntry) {
  const response = await request.put("/api/bank", {
    headers: { Origin: baseURL },
    data: {
      memberId: entry.memberId,
      resources: { ...EMPTY_RESOURCES, ...entry.resources },
      summoningCosts: entry.summoningCosts,
      planningDetails: { ...CHANCE_PLANNING_DETAILS, ...entry.planningDetails, extraMountChancePercent: entry.planningDetails?.extraMountChancePercent ?? 0, extraPetSummonPercent: entry.planningDetails?.extraPetSummonPercent ?? 0, forgeLevel: entry.planningDetails?.forgeLevel ?? 30, calculationVersion: 2 },
      notes: entry.notes,
    },
  });
  expect(response.ok(), await response.text()).toBeTruthy();
  return (await response.json()).entry as ResourceEntry;
}

async function saveSettings(request: APIRequestContext, settings: ClanSettings) {
  // The settings also show the clan tech, which is saved on its own page (/api/clan-tech).
  const response = await request.patch("/api/settings", {
    headers: { Origin: baseURL },
    data: { capacity: settings.capacity, warRates: settings.warRates },
  });
  expect(response.ok(), await response.text()).toBeTruthy();
}

async function noPageOverflow(page: Page) {
  expect(await page.evaluate(() =>
    document.documentElement.scrollWidth <= window.innerWidth + 1,
  )).toBeTruthy();
}

async function expectHeaderBalance(page: Page, balance: number) {
  const header = page.locator(".topbar-clan-points");
  const formatted = new Intl.NumberFormat("en-US").format(balance);
  await expect(header).toBeVisible();
  await expect(header).toHaveAttribute("aria-label", `${formatted} Clan Points. Open the Reward Shop.`);
  await expect(header).toContainText(formatted);
}

async function noHeaderOverlap(page: Page) {
  const balance = page.locator(".topbar-clan-points");
  const bounds = await balance.boundingBox();
  expect(bounds).toBeTruthy();
  expect(bounds!.x).toBeGreaterThanOrEqual(0);
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual((page.viewportSize()?.width ?? 0) + 1);
  for (const sibling of await page.locator(".topbar-actions > :not(.topbar-clan-points)").all()) {
    if (!await sibling.isVisible()) continue;
    const other = await sibling.boundingBox();
    if (!other) continue;
    const overlapWidth = Math.min(bounds!.x + bounds!.width, other.x + other.width) - Math.max(bounds!.x, other.x);
    const overlapHeight = Math.min(bounds!.y + bounds!.height, other.y + other.height) - Math.max(bounds!.y, other.y);
    expect(overlapWidth <= 1 || overlapHeight <= 1, "Clan Points must not overlap another top-bar control").toBeTruthy();
  }
}

async function selectActivities(page: Page, selected: WarActivity[]) {
  for (const activity of WAR_ACTIVITIES) {
    await page.getByRole("checkbox", { name: activity.label, exact: true })
      .setChecked(selected.includes(activity.key));
  }
}

test.beforeAll(async ({ request }) => {
  const session = await read<SessionResponse>(request, "/api/session");
  // These workflows exercise real writes and must never run against a live clan.
  test.skip(!session.demo || !session.user,
    "Use DEMO_MODE=true with a dedicated browser-test database.");
  const own = await ownBank(request);
  if (own.entry.planningDetails?.calculationVersion !== 2 || own.entry.planningDetails.extraMountChancePercent === undefined || own.entry.planningDetails.extraPetSummonPercent === undefined) await saveBank(request, own.entry);
  const history = await read<BankHistoryResponse>(request, "/api/history");
  const completed = history.snapshots.find((snapshot) => snapshot.week < history.current.week);
  expect(completed, "Demo seeds a completed legacy week to verify migration").toBeTruthy();
  const legacy = await read<DashboardResponse>(request, `/api/dashboard?week=${completed!.week}`);
  const bankValues = (entries: ResourceEntry[]) => entries.map((entry) => ({
    memberId: entry.memberId, resources: { ...EMPTY_RESOURCES, ...entry.resources }, summoningCosts: entry.summoningCosts,
  })).sort((a, b) => a.memberId.localeCompare(b.memberId));
  // Initial replay must preserve every old weekly submission, including members
  // who did not have a bank at an earlier intermediate replay timestamp.
  expect(bankValues(completed!.entries)).toEqual(bankValues(legacy.entries));
});

test("personal bank, eggshells, levels, costs, and percentage chances survive a page reload", async ({ page, request }) => {
  const { entry } = await ownBank(request);
  try {
    await page.goto("/resources");
    await page.getByLabel("Skill Tickets", { exact: true }).fill("600");
    await page.getByLabel("Mount Keys", { exact: true }).fill("75");
    await page.getByLabel("Hammers", { exact: true }).fill("10");
    await page.getByLabel("Total eggs/pets", { exact: true }).fill("20");
    await page.getByLabel("Eggshells total", { exact: true }).fill("1250");
    await page.getByLabel("Skill summon cost (×5)", { exact: true }).fill("150");
    await page.getByLabel("Mount summon cost (×1)", { exact: true }).fill("37.5");
    // Saved levels and extra chances rarely change, so they wait in a short summary until "Change".
    const levelsSummary = page.locator(".levels-summary");
    const change = page.getByRole("button", { name: "Change", exact: true });
    await expect(levelsSummary).toBeVisible();
    await expect(page.getByLabel("Skill level", { exact: true })).toHaveCount(0);
    await change.click();
    await expect(levelsSummary).toHaveCount(0);
    const levels = [
      ["Skill level", "42"], ["Mount level", "43"], ["Egg/pet level", "44"], ["Forge level", "30"],
      ["Extra mount chance %", "20.5"], ["Extra pet summon %", "25"],
    ];
    for (const [label, value] of levels) await page.getByLabel(label, { exact: true }).fill(value);
    const save = page.getByRole("button", { name: "Save resources", exact: true });
    const missing = page.locator(".bank-missing-fields");
    await expect(missing).toHaveCount(0);
    await expect(save).toBeEnabled();
    for (const label of ["Extra mount chance %", "Extra pet summon %"]) {
      const chance = page.getByLabel(label, { exact: true });
      const valid = await chance.inputValue();
      // The boxes take numbers only, so a minus sign never gets in.
      await chance.fill("-1");
      await expect(chance).toHaveValue("1");
      // Empty, over 1000% or finer than hundredths can't be saved, and the box is named.
      for (const invalid of ["", "1000.01", "0.001"]) {
        await chance.fill(invalid);
        await expect(missing).toContainText(label);
        await expect(save).toBeDisabled();
      }
      await chance.fill("0");
      await expect(missing).toHaveCount(0);
      await expect(save).toBeEnabled();
      await chance.fill(valid);
    }
    await page.getByLabel("Egg/pet level", { exact: true }).fill("");
    await expect(missing).toContainText("Egg/pet level");
    await expect(save).toBeDisabled();
    await page.getByLabel("Egg/pet level", { exact: true }).fill("44");
    // The note opens by itself only when one is saved.
    const note = page.locator("details.form-note");
    await expect(note).toHaveJSProperty("open", !!entry.notes);
    if (!entry.notes) await note.locator("summary").click();
    await page.getByLabel("Notes", { exact: true }).fill("Persistent bank browser fixture.");
    await save.click();
    await expect(page.locator(".toast")).toContainText(/saved/i);
    await page.reload();
    await expect(page.getByLabel("Skill Tickets", { exact: true })).toHaveValue("600");
    await expect(page.getByLabel("Mount summon cost (×1)", { exact: true })).toHaveValue("37.5");
    await expect(page.getByLabel("Eggshells total", { exact: true })).toHaveValue("1250");
    await expect(note).toHaveJSProperty("open", true);
    await expect(page.getByLabel("Notes", { exact: true })).toHaveValue("Persistent bank browser fixture.");
    for (const [label, value] of levels) {
      await expect(levelsSummary.locator("div").filter({ has: page.getByText(label, { exact: true }) }).locator("dd"))
        .toHaveText(label.endsWith("%") ? `${value}%` : value);
    }
    await change.click();
    for (const [label, value] of levels) await expect(page.getByLabel(label, { exact: true })).toHaveValue(value);
    await expect(page.getByLabel("Newly summoned mount merges", { exact: true })).toHaveCount(0);
    await expect(page.getByLabel("Existing egg/pet merges", { exact: true })).toHaveCount(0);
    const saved = (await ownBank(request)).entry;
    expect(saved.planningDetails).toMatchObject({
      skillLevel: 42, mountLevel: 43, eggLevel: 44, forgeLevel: 30,
      extraMountChancePercent: 20.5, extraPetSummonPercent: 25, calculationVersion: 2,
    });
    expect(saved.resources.eggshellsTotal).toBe(1250);
    expect(saved.summoningCosts).toEqual({ fiveSkills: 150, mount: 37.5 });
    expect(saved.notes).toBe("Persistent bank browser fixture.");
    // The clan's totals are on the Clan tab.
    await page.goto("/clan");
    await expect(page.locator(".arsenal-eggsPetsTotal")).toBeVisible();
  } finally {
    await saveBank(request, entry);
  }
});

test("contribution columns reverse their sort and the roster offers freshness ordering", async ({ page, request }) => {
  // Member contributions are on the Clan tab: cards at first, the sortable table under View options.
  await page.goto("/clan");
  await expect(page.locator(".member-resources")).toBeVisible();
  await expect(page.getByRole("table")).toHaveCount(0);
  await page.getByRole("button", { name: "View options", exact: true }).click();
  await page.getByRole("button", { name: "Table", exact: true }).click();
  const header = page.getByRole("columnheader").filter({
    has: page.getByRole("button", { name: "Skill Tickets", exact: true }),
  });
  const numericValues = async () => {
    const column = await header.evaluate((element) =>
      Array.from(element.parentElement!.children).indexOf(element),
    );
    return page.getByRole("table").locator("tbody tr").evaluateAll((rows, index) =>
      rows.map((row) => Number(row.children[index]?.textContent?.replace(/[^0-9.-]/g, "") || "0")),
    column);
  };
  await header.getByRole("button").click();
  const firstDirection = await header.getAttribute("aria-sort");
  const first = await numericValues();
  expect(first.length).toBeGreaterThan(1);
  expect(first).toEqual([...first].sort((a, b) => firstDirection === "ascending" ? a - b : b - a));
  await header.getByRole("button").click();
  await expect(header).toHaveAttribute("aria-sort", firstDirection === "ascending" ? "descending" : "ascending");
  const second = await numericValues();
  expect(second).toEqual([...first].reverse());
  await page.goto("/members");
  const sort = page.getByLabel("Sort", { exact: true });
  for (const label of ["Oldest update first", "Newest update first", "A–Z"]) {
    await sort.selectOption({ label });
    await expect(sort.locator("option:checked")).toHaveText(label);
  }
  await expect(page.getByText(/under 24/i)).toBeVisible();
  await expect(page.getByText(/week.*never|never.*week/i)).toBeVisible();
  const { settings } = await read<{ settings: ClanSettings }>(request, "/api/settings");
  try {
    await page.getByLabel("Member capacity", { exact: true }).fill("99");
    await page.getByRole("button", { name: "Save capacity", exact: true }).click();
    await expect(page.locator(".toast")).toContainText("Clan capacity saved");
    await page.reload();
    await expect(page.getByLabel("Member capacity", { exact: true })).toHaveValue("99");
    expect((await read<{ settings: ClanSettings }>(request, "/api/settings")).settings.capacity).toBe(99);
  } finally {
    await saveSettings(request, settings);
  }
});

test("war estimates derive fractional bonus actions from per-member chances across scopes", async ({ page, request }) => {
  const { entry } = await ownBank(request);
  const { settings } = await read<{ settings: ClanSettings }>(request, "/api/settings");
  try {
    await saveSettings(request, { ...settings, warRates: TEST_RATES });
    await saveBank(request, {
      ...entry,
      resources: { ...EMPTY_RESOURCES, skillTickets: 600, mountKeys: 75, hammers: 10, mountsToMerge: 4, eggsPetsTotal: 20, eggshellsTotal: 1250 },
      summoningCosts: { fiveSkills: 150, mount: 37.5 },
      planningDetails: { ...CHANCE_PLANNING_DETAILS, extraMountChancePercent: 25, extraPetSummonPercent: 20, forgeLevel: 30 },
    });
    await page.goto("/war-points");
    await page.getByRole("button", { name: "My totals", exact: true }).click();
    await selectActivities(page, ["hammers", "mountSummons", "newMountMerges", "eggMerges", "eggSummonMerges"]);
    // Forge level 30 expects 3 points a hammer, so the 10 hammers are exactly 30 points.
    expect(10 * forgePointsPerHammer(30)).toBe(30);
    // 2 mount summons + 0.5 bonus merges, 20 existing eggs/pets + 2.5 extra pet merges.
    // Mount Keys / 37.5 is the summon basis; raw keys must not drive bonus merges.
    await expect(page.locator(".war-estimate-total")).toHaveText("53,355");
    await expect(page.getByRole("row").filter({ has: page.getByRole("rowheader", { name: "Merge newly summoned mounts", exact: true }) })).toContainText("0.5");
    await expect(page.getByRole("row").filter({ has: page.getByRole("rowheader", { name: "Egg/pet summon then merge", exact: true }) })).toContainText("2.5");
    await selectActivities(page, ["hammers", "mountSummons", "eggMerges"]);
    await expect(page.locator(".war-estimate-total")).toHaveText("47,190");
    await page.getByRole("button", { name: "Clan totals", exact: true }).click();
    const live = await read<DashboardResponse>(request, "/api/bank");
    // Members with a forge level score its expected points a hammer; the others use the 2–5 range.
    const hammerPoints = (rate: number) => Math.round(live.entries.reduce((total, row) => {
      const forge = validForgeLevel(row.planningDetails?.forgeLevel);
      return total + row.resources.hammers * (forge ? forgePointsPerHammer(forge) : rate);
    }, 0));
    const fixed = live.entries.reduce((total, row) => total +
      (row.summoningCosts.mount > 0 ? Math.floor(row.resources.mountKeys / row.summoningCosts.mount) * 1080 : 0) +
      row.resources.eggsPetsTotal * 2250, 0);
    const format = new Intl.NumberFormat("en-US");
    const [lowest, highest] = [fixed + hammerPoints(TEST_RATES.hammersMin), fixed + hammerPoints(TEST_RATES.hammersMax)];
    await expect(page.locator(".war-estimate-total")).toHaveText(lowest === highest ? format.format(lowest) : `${format.format(lowest)}–${format.format(highest)}`);
    await page.getByRole("button", { name: "Individual member", exact: true }).click();
    await page.getByLabel("Select member", { exact: true }).selectOption(entry.memberId);
    await expect(page.locator(".war-estimate-total")).toHaveText("47,190");
    await page.getByRole("button", { name: "Edit rates", exact: true }).click();
    await page.getByLabel("Mount summons: points each", { exact: true }).fill("1200");
    await page.getByRole("button", { name: "Save point rates", exact: true }).click();
    await expect(page.locator(".war-estimate-total")).toHaveText("47,430");
    await page.reload();
    await selectActivities(page, ["hammers", "mountSummons", "eggMerges"]);
    await expect(page.locator(".war-estimate-total")).toHaveText("47,430");
    expect((await read<{ settings: ClanSettings }>(request, "/api/settings")).settings.warRates.mountSummons).toBe(1200);
  } finally {
    await saveBank(request, entry);
    await saveSettings(request, settings);
  }
});

test("snipe creation, attendance, selected points, and archived history use the saved bank", async ({ page, request }) => {
  const { entry } = await ownBank(request);
  // The Hub writes a snipe's title from its war day and activities.
  const title = "Day 1 – Hammers";
  let createdId: string | undefined;
  let secondId: string | undefined;
  try {
    // At forge level 30 a hammer is expected to score 3 points, so 10 hammers are 30 points.
    await saveBank(request, { ...entry, resources: { ...entry.resources, hammers: 10 }, planningDetails: { ...CHANCE_PLANNING_DETAILS, ...entry.planningDetails, forgeLevel: 30 } });
    const hammerPoints = 10 * forgePointsPerHammer(30);
    expect(hammerPoints).toBe(30);
    // A run that was stopped part-way can leave its plan open with the same title and start time.
    for (const plan of (await read<SnipesResponse>(request, "/api/snipes")).plans) {
      if (plan.archived || plan.title !== title) continue;
      const leftover = await request.patch(`/api/snipes/${plan.id}`, { headers: { Origin: baseURL }, data: { archived: true } });
      expect(leftover.ok(), await leftover.text()).toBeTruthy();
    }
    const existing = new Set((await read<SnipesResponse>(request, "/api/snipes")).plans.map((plan) => plan.id));
    const beforeAttendance = await read<DewResponse>(request, "/api/dew");
    await page.goto("/snipes");
    await expectHeaderBalance(page, beforeAttendance.balance);
    await page.getByRole("button", { name: "New snipe", exact: true }).click();
    // Leaders pick the war day and how long before the reset; the Hub works out the date.
    const form = page.locator(".planning-plan-form");
    // Skill tickets are Day 1 only (clan rule): a Day 3 snipe can't pick skill summons.
    await form.getByRole("button", { name: "Day 3", exact: true }).click();
    await expect(form.getByRole("checkbox", { name: "Hammers", exact: true })).toBeVisible();
    await expect(form.getByRole("checkbox", { name: "Skill summons", exact: true })).toHaveCount(0);
    await form.getByRole("button", { name: "Day 1", exact: true }).click();
    await form.getByRole("button", { name: "30 min", exact: true }).click();
    // Day 1 scores with hammers and skill summons; this snipe counts hammers only.
    await expect(form.getByRole("checkbox", { name: "Skill summons", exact: true })).toBeChecked();
    await form.getByRole("checkbox", { name: "Skill summons", exact: true }).uncheck();
    await expect(form.getByRole("checkbox", { name: "Hammers", exact: true })).toBeChecked();
    await expect(form.locator(".snipe-title-preview strong")).toHaveText(title);
    await form.getByRole("button", { name: "Create snipe", exact: true }).click();
    await expect(form).toHaveCount(0);
    const created = (await read<SnipesResponse>(request, "/api/snipes")).plans.find((plan) => !existing.has(plan.id));
    expect(created, "The new snipe is saved").toBeTruthy();
    createdId = created!.id;
    expect(created).toMatchObject({ title, activities: ["hammers"], archived: false });
    // The coming Day 1, 30 minutes before the 00:00 UTC reset.
    expect(snipeDay(created!.startsAt)).toBe(1);
    expect(minutesBeforeReset(created!.startsAt)).toBe(30);
    expect(new Date(created!.startsAt).getTime()).toBeGreaterThan(Date.now());
    // Titles repeat from war to war, so a card is found by its start time.
    const snipeCard = (startsAt: string) => page.locator(".snipe-card").filter({ has: page.locator(`time[datetime="${startsAt}"]`) });
    let card = snipeCard(created!.startsAt);
    await expect(card.getByRole("heading", { name: title, exact: true })).toBeVisible();
    const premature = await request.post(`/api/snipes/${createdId}/attendance`, {
      headers: { Origin: baseURL }, data: { memberId: entry.memberId, attended: true },
    });
    expect(premature.status()).toBe(409);
    await card.getByRole("button", { name: "Yes", exact: true }).click();
    await expect(card.locator(".planning-total strong")).toHaveText(String(hammerPoints));
    const yesPlan = (await read<SnipesResponse>(request, "/api/snipes")).plans.find((plan) => plan.id === createdId)!;
    expect(yesPlan.counts.yes).toBe(1);
    expect(yesPlan.estimate.minimum).toBe(hammerPoints);
    expect(yesPlan.estimate.maximum).toBe(hammerPoints);
    expect((await read<DewResponse>(request, "/api/dew")).balance).toBe(beforeAttendance.balance);
    await card.getByRole("button", { name: "No", exact: true }).click();
    await expect(card.locator(".planning-no")).toHaveText("No: 1");
    const noPlan = (await read<SnipesResponse>(request, "/api/snipes")).plans.find((plan) => plan.id === createdId)!;
    expect(noPlan.counts.no).toBe(1);
    expect(noPlan.estimate.minimum).toBe(0);
    // Maybe isn't counted as coming.
    await card.getByRole("button", { name: "Maybe", exact: true }).click();
    await expect(card.locator(".planning-maybe")).toHaveText("Maybe: 1");
    const maybePlan = (await read<SnipesResponse>(request, "/api/snipes")).plans.find((plan) => plan.id === createdId)!;
    expect([maybePlan.counts.yes, maybePlan.counts.maybe, maybePlan.estimate.minimum]).toEqual([0, 1, 0]);
    await card.getByRole("button", { name: "Yes", exact: true }).click();
    await expect(card.locator(".planning-yes")).toHaveText("Yes: 1");
    // A response saved from another device must become visible without
    // navigating away or discarding a leader's in-progress event form.
    const remoteResponse = await request.post(`/api/snipes/${createdId}/response`, {
      headers: { Origin: baseURL }, data: { answer: "no" },
    });
    expect(remoteResponse.ok(), await remoteResponse.text()).toBeTruthy();
    await page.getByRole("button", { name: "Refresh", exact: true }).click();
    await expect(card.locator(".planning-no")).toHaveText("No: 1");
    await expect(card.locator(".planning-total strong")).toHaveText("0");
    await card.getByRole("button", { name: "Yes", exact: true }).click();
    await expect(card.locator(".planning-yes")).toHaveText("Yes: 1");
    await expect(card.locator(".planning-total strong")).toHaveText(String(hammerPoints));
    const startedAt = new Date(Date.now() + 2000).toISOString();
    const start = await request.patch(`/api/snipes/${createdId}`, {
      headers: { Origin: baseURL }, data: { startsAt: startedAt },
    });
    expect(start.ok(), await start.text()).toBeTruthy();
    card = snipeCard((await start.json()).plan.startsAt);
    await expect.poll(() => Date.now()).toBeGreaterThanOrEqual(new Date(startedAt).getTime());
    await page.getByRole("button", { name: "Refresh", exact: true }).click();
    // The tick shows once the server has saved it.
    const attended = card.getByRole("checkbox", { name: `${(await ownBank(request)).data.currentUser.username} attended`, exact: true });
    await attended.click();
    await expect(attended).toBeChecked();
    await expect(card.getByText("You attended", { exact: true })).toBeVisible();
    const afterAttendance = await read<DewResponse>(request, "/api/dew");
    expect(afterAttendance.snipeRewardEarned).toBe(true);
    expect(afterAttendance.balance).toBe(beforeAttendance.balance + (beforeAttendance.snipeRewardEarned ? 0 : 10));
    await expectHeaderBalance(page, afterAttendance.balance);
    const repeated = await request.post(`/api/snipes/${createdId}/attendance`, {
      headers: { Origin: baseURL }, data: { memberId: entry.memberId, attended: true },
    });
    expect(repeated.ok(), await repeated.text()).toBeTruthy();
    const secondStart = new Date(Date.now() + 2000).toISOString();
    const second = await request.post("/api/snipes", {
      headers: { Origin: baseURL }, data: { title: `${title} second attendance`, startsAt: secondStart, activities: ["hammers"] },
    });
    expect(second.ok(), await second.text()).toBeTruthy();
    secondId = (await second.json()).plan.id;
    await expect.poll(() => Date.now()).toBeGreaterThanOrEqual(new Date(secondStart).getTime());
    const secondAttendance = await request.post(`/api/snipes/${secondId}/attendance`, {
      headers: { Origin: baseURL }, data: { memberId: entry.memberId, attended: true },
    });
    expect(secondAttendance.ok(), await secondAttendance.text()).toBeTruthy();
    expect((await read<DewResponse>(request, "/api/dew")).balance).toBe(afterAttendance.balance);
    await card.getByRole("button", { name: "Archive snipe", exact: true }).click();
    await expect(card).toHaveCount(0);
    const archived = (await read<SnipesResponse>(request, "/api/snipes")).plans.find((plan) => plan.id === createdId)!;
    await saveBank(request, { ...entry, resources: { ...entry.resources, hammers: 999 } });
    expect((await read<SnipesResponse>(request, "/api/snipes")).plans.find((plan) => plan.id === createdId)).toEqual(archived);
    await page.getByRole("button", { name: /^History/ }).click();
    await expect(card).toBeVisible();
    await expect(card.getByRole("button", { name: "Yes", exact: true })).toHaveCount(0);
    await expect(card.locator(".planning-total strong")).toHaveText(String(hammerPoints));
  } finally {
    for (const cleanupId of [createdId, secondId]) {
      if (!cleanupId) continue;
      const plan = (await read<SnipesResponse>(request, "/api/snipes")).plans.find((item) => item.id === cleanupId);
      if (plan && !plan.archived) {
        const response = await request.patch(`/api/snipes/${cleanupId}`, {
          headers: { Origin: baseURL }, data: { archived: true },
        });
        expect(response.ok(), await response.text()).toBeTruthy();
      }
    }
    await saveBank(request, entry);
  }
});

test("members can RSVP but only admins see snipe management and attendance controls", async ({ page, request }) => {
  const { data } = await ownBank(request);
  const title = `Member-view snipe ${Date.now()}`;
  const created = await request.post("/api/snipes", {
    headers: { Origin: baseURL },
    data: { title, startsAt: new Date(Date.now() + 86_400_000).toISOString(), activities: ["hammers"] },
  });
  expect(created.ok(), await created.text()).toBeTruthy();
  const id = (await created.json()).plan.id as string;
  const session = await read<SessionResponse>(request, "/api/session");
  const memberView = { ...data.currentUser, role: "MEMBER" as const };
  await page.route("**/api/session", (route) => route.fulfill({ json: { ...session, user: memberView } }));
  await page.route(/\/api\/bank(?:\?|$)/, (route) => route.fulfill({ json: { ...data, currentUser: memberView } }));
  try {
    await page.goto("/snipes");
    const card = page.getByRole("region", { name: title, exact: true });
    await expect(card).toBeVisible();
    await expect(page.getByRole("button", { name: "New snipe", exact: true })).toHaveCount(0);
    await expect(card.getByRole("button", { name: "Edit plan", exact: true })).toHaveCount(0);
    await expect(card.getByRole("button", { name: "Archive snipe", exact: true })).toHaveCount(0);
    await expect(card.getByRole("checkbox", { name: / attended$/ })).toHaveCount(0);
    await card.getByRole("button", { name: "Yes", exact: true }).click();
    await expect(card.locator(".planning-yes")).toHaveText("Yes: 1");
    await expect(card.getByRole("button", { name: "No", exact: true })).toBeEnabled();
  } finally {
    const response = await request.patch(`/api/snipes/${id}`, { headers: { Origin: baseURL }, data: { archived: true } });
    expect(response.ok(), await response.text()).toBeTruthy();
  }
});

test("weekly resource rewards are capped and four cosmetic categories equip independently", async ({ page, request }) => {
  const { entry } = await ownBank(request);
  const before = await read<DewResponse>(request, "/api/dew");
  try {
    await saveBank(request, entry);
    const afterOne = await read<DewResponse>(request, "/api/dew");
    expect(afterOne.resourceRewardEarned).toBe(true);
    expect(afterOne.balance).toBe(before.balance + (before.resourceRewardEarned ? 0 : 20));
    await saveBank(request, entry);
    const afterTwo = await read<DewResponse>(request, "/api/dew");
    expect(afterTwo.balance).toBe(afterOne.balance);
    const tiered = afterTwo.items.filter((item) => !item.legacy);
    expect(tiered).toHaveLength(20);
    for (const cost of [10, 25, 50, 75, 100]) {
      expect(tiered.filter((item) => item.cost === cost).map((item) => item.category).sort())
        .toEqual(["accent", "badge", "frame", "title"]);
    }
    expect(afterTwo.items.filter((item) => item.legacy)).toHaveLength(6);
    await page.goto("/dew-store");
    await expect(page).toHaveURL(`${baseURL}/reward-shop`);
    await expect(page.getByRole("heading", { name: "Reward Shop", exact: true }).first()).toBeVisible();
    await expect(page.getByRole("link", { name: "Dew Store", exact: true })).toHaveCount(0);
    await expectHeaderBalance(page, afterTwo.balance);
    const format = new Intl.NumberFormat("en-US");
    await expect(page.locator(".planning-dew-balance")).toHaveAttribute("aria-label", `${format.format(afterTwo.balance)} Clan Points`);
    await expect(page.locator(".planning-reward-shop")).not.toContainText(/Dew Points?/);
    const weekly = page.locator('[aria-label="This week’s Clan Point rewards"]');
    await expect(weekly).toContainText("+20 points");
    await expect(weekly).toContainText("+10 points");
    // One tier at a time, picked with the tier buttons.
    const tierButtons = page.getByRole("group", { name: "Reward tiers", exact: true });
    const showTier = (index: number, cost: number) =>
      tierButtons.getByRole("button", { name: `Tier ${index + 1}: ${cost} Clan Points each`, exact: true }).click();
    for (const [index, cost] of [10, 25, 50, 75, 100].entries()) {
      await showTier(index, cost);
      const tier = page.getByRole("region", { name: `Tier ${index + 1}: ${cost} Clan Points each`, exact: true });
      await expect(tier.locator("article.dew-item")).toHaveCount(4);
    }
    await showTier(0, 10);
    const selected = [
      afterTwo.items.find((item) => item.id === "forge-scout")!,
      ...["title", "accent", "frame"].map((category) => tiered.find((item) => item.category === category && item.cost === 10)!),
    ];
    // The original collection (Forge Scout is one of its badges) stays folded until it's opened.
    const classic = page.locator("details.planning-legacy-rewards");
    await expect(classic).toHaveJSProperty("open", false);
    await classic.locator("summary").click();
    const equipment = { ...afterTwo.equippedCosmetics };
    let balance = afterTwo.balance;
    for (const item of selected) {
      const card = page.getByRole("article", { name: item.name, exact: true });
      if (!afterTwo.owned.includes(item.id)) {
        expect(balance, `Test wallet must afford ${item.name}`).toBeGreaterThanOrEqual(item.cost);
        await card.getByRole("button", { name: `Unlock for ${item.cost} points`, exact: true }).click();
        // Spending points asks first.
        await card.getByRole("group", { name: `Spend ${item.cost} points on ${item.name}?`, exact: true })
          .getByRole("button", { name: "Yes, unlock", exact: true }).click();
        await expect(card.getByText("Owned", { exact: true })).toBeVisible();
        balance -= item.cost;
        const purchased = await read<DewResponse>(request, "/api/dew");
        expect(purchased.owned).toContain(item.id);
        expect(purchased.balance).toBe(balance);
        await expectHeaderBalance(page, balance);
        await expect(page.locator(".planning-dew-balance")).toHaveAttribute("aria-label", `${format.format(balance)} Clan Points`);
      }
      if (equipment[item.category] !== item.id) await card.getByRole("button", { name: "Equip", exact: true }).click();
      equipment[item.category] = item.id;
      await expect.poll(async () => (await read<DewResponse>(request, "/api/dew")).equippedCosmetics).toEqual(equipment);
    }
    await page.reload();
    await expectHeaderBalance(page, balance);
    await showTier(0, 10);
    await expect(classic).toHaveJSProperty("open", false);
    await classic.locator("summary").click();
    const profile = page.getByRole("region", { name: "Your equipped rewards", exact: true });
    for (const item of selected) {
      await expect(profile).toContainText(item.name);
      await expect(page.getByRole("article", { name: item.name, exact: true }).getByText("Equipped", { exact: true })).toBeVisible();
    }
    await page.getByRole("article", { name: selected[2].name, exact: true }).getByRole("button", { name: "Remove", exact: true }).click();
    equipment.accent = null;
    await expect.poll(async () => (await read<DewResponse>(request, "/api/dew")).equippedCosmetics).toEqual(equipment);
    await expect(profile).toContainText(selected[1].name);
    await expect(profile).toContainText(selected[3].name);
  } finally {
    for (const [category, itemId] of Object.entries(before.equippedCosmetics)) {
      const response = await request.post("/api/dew/equip", {
        headers: { Origin: baseURL }, data: { itemId, category },
      });
      expect(response.ok(), await response.text()).toBeTruthy();
    }
  }
});

test("weekly snapshots remain fixed when a member's live bank changes", async ({ page, request }) => {
  const { entry } = await ownBank(request);
  const before = await read<BankHistoryResponse>(request, "/api/history");
  expect(before.snapshots.length).toBeGreaterThan(0);
  const historical = before.snapshots.find((snapshot) => snapshot.week < before.current.week);
  expect(historical, "Demo history must contain a completed week").toBeTruthy();
  try {
    await page.goto("/weeks");
    await page.getByRole("button", { name: "Save this week now", exact: true }).click();
    await expect(page.locator(".toast")).toContainText("This week is saved. Its members and totals are now fixed.");
    const captured = await read<BankHistoryResponse>(request, "/api/history");
    const oldIds = new Set(before.snapshots.map((snapshot) => snapshot.id));
    const manual = captured.snapshots.find((snapshot) => !snapshot.automatic && !oldIds.has(snapshot.id));
    expect(manual, "Manual capture creates a distinct immutable snapshot").toBeTruthy();
    await saveBank(request, { ...entry, resources: { ...entry.resources, hammers: entry.resources.hammers + 123 } });
    const after = await read<BankHistoryResponse>(request, "/api/history");
    expect(after.snapshots.find((snapshot) => snapshot.week === historical!.week)).toEqual(historical);
    expect(after.snapshots.find((snapshot) => snapshot.id === manual!.id)).toEqual(manual);
    await page.goto("/weeks");
    const history = page.locator(".bank-history");
    await expect(history.getByLabel("Compare", { exact: true })).toBeVisible();
    await history.getByLabel("Resource", { exact: true }).selectOption("hammers");
    await history.getByLabel("Compare", { exact: true }).selectOption("member");
    await history.getByLabel("Member", { exact: true }).selectOption(entry.memberId);
    const row = page.locator(".history-table tbody tr");
    await expect(row).toHaveCount(1);
    await expect(row.locator("td").nth(3)).toHaveText("+123");
    await history.getByLabel("Week", { exact: true }).selectOption(manual!.id!);
    await expect(row.locator("td").nth(1)).toHaveText(new Intl.NumberFormat("en-US").format(entry.resources.hammers));
    await page.goto(`/resources?week=${manual!.week}&snapshot=${manual!.id}`);
    await expect(page.getByText(/^These are the numbers saved for the week of .+\. They can’t be changed\.$/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Save resources", exact: true })).toHaveCount(0);
    await expect(page.getByLabel("Skill Tickets", { exact: true })).toBeDisabled();
    await expect(page.getByLabel("Hammers", { exact: true })).toHaveValue(String(entry.resources.hammers));
  } finally {
    await saveBank(request, entry);
  }
});

test("top bar updates weekly Clan Points after an own save and keeps the own wallet while editing another member", async ({ page, request }, testInfo) => {
  const { data, entry } = await ownBank(request);
  const other = data.entries.find((row) => row.memberId !== data.currentUser.id)!;
  expect(other).toBeTruthy();
  const actualWallet = await read<DewResponse>(request, "/api/dew");
  // A controlled wallet gives this browser workflow a fresh weekly award even
  // when other tests have already earned the real fixture's once-weekly reward.
  let balance = 0;
  let ownAwarded = false;
  let walletReads = 0;
  await page.route("**/api/dew", (route) => {
    walletReads++;
    return route.fulfill({ json: { ...actualWallet, balance, resourceRewardEarned: ownAwarded } });
  });
  await page.route(/\/api\/bank(?:\?|$)/, async (route) => {
    if (route.request().method() !== "PUT") return route.continue();
    const response = await route.fetch();
    if (response.ok() && route.request().postDataJSON().memberId === entry.memberId && !ownAwarded) {
      ownAwarded = true;
      balance += 20;
    }
    return route.fulfill({ response });
  });
  try {
    // Complete the second member's fixture if an isolated planning-only run
    // encounters a bank from before the percentage fields were introduced.
    await saveBank(request, other);
    await page.goto("/resources");
    await expectHeaderBalance(page, 0);
    const readsBeforeSave = walletReads;
    await page.getByLabel("Hammers", { exact: true }).fill(String(entry.resources.hammers + 1));
    await page.getByRole("button", { name: "Save resources", exact: true }).click();
    await expect(page.locator(".toast")).toContainText(/saved/i);
    await expectHeaderBalance(page, 20);
    expect(walletReads).toBeGreaterThan(readsBeforeSave);
    // Once per phone, right after their own save, a member is offered the home screen and reminders.
    const extras = page.getByRole("dialog", { name: "Saved! Two quick extras", exact: true });
    await expect(extras).toBeVisible();
    await extras.getByRole("button", { name: "Done", exact: true }).click();
    await expect(extras).toHaveCount(0);

    await page.getByLabel("Editing member", { exact: true }).selectOption(other.memberId);
    await expect(page.getByLabel("Hammers", { exact: true })).toHaveValue(String(other.resources.hammers));
    await page.getByLabel("Hammers", { exact: true }).fill(String(other.resources.hammers + 1));
    await page.getByRole("button", { name: "Save resources", exact: true }).click();
    await expect(page.locator(".toast")).toContainText(/saved/i);
    await expectHeaderBalance(page, 20);

    await page.getByRole("button", { name: "Previous week", exact: true }).click();
    await expect(page.getByText(/^These are the numbers saved for the week of .+\. They can’t be changed\.$/)).toBeVisible();
    await expectHeaderBalance(page, 20);
    await page.locator(".topbar-clan-points").click();
    await expect(page).toHaveURL(`${baseURL}/reward-shop`);
    await expect(page.locator(".planning-dew-balance")).toHaveAttribute("aria-label", "20 Clan Points");

    balance = 1250;
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expectHeaderBalance(page, 1250);
    for (const width of [320, 390, 1440]) {
      await page.setViewportSize({ width, height: 844 });
      await expectHeaderBalance(page, 1250);
      await noHeaderOverlap(page);
      await noPageOverflow(page);
      await page.locator(".topbar").screenshot({ path: testInfo.outputPath(`clan-points-topbar-${width}.png`) });
    }
  } finally {
    await saveBank(request, entry);
    await saveBank(request, other);
  }
});

test("an unavailable Clan Points wallet does not display a false zero and recovers on focus", async ({ page, request }) => {
  const wallet = await read<DewResponse>(request, "/api/dew");
  let available = false;
  await page.route("**/api/dew", (route) => available
    ? route.fulfill({ json: { ...wallet, balance: 0 } })
    : route.fulfill({ status: 503, json: { error: "Wallet is temporarily unavailable." } }));
  const initialFailure = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/dew" && response.status() === 503);
  await page.goto("/");
  await initialFailure;
  const header = page.locator(".topbar-clan-points");
  await expect(header).toBeVisible();
  await expect(header).toHaveAttribute("aria-label", "Clan Points. Open the Reward Shop.");
  await expect(header).toHaveAttribute("title", "Couldn’t update your Clan Points. Open the Reward Shop to try again.");
  await expect(header).not.toHaveAttribute("aria-label", "0 Clan Points. Open the Reward Shop.");
  available = true;
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expectHeaderBalance(page, 0);
  available = false;
  const refreshFailure = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/dew" && response.status() === 503);
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await refreshFailure;
  await expect(header).toHaveAttribute("title", "Couldn’t update your Clan Points. Open the Reward Shop to try again.");
  await expectHeaderBalance(page, 0);
});

test("incomplete war estimates identify missing members and fields without flagging zero inventories", async ({ page, request }) => {
  const current = await read<DashboardResponse>(request, "/api/bank");
  expect(current.entries.length).toBeGreaterThanOrEqual(4);
  const [skill, bonus, zero, absent] = current.entries;
  const fixture = current.entries.filter((row) => row.memberId !== absent.memberId).map((row) => {
    const normal: ResourceEntry = { ...row, resources: { ...EMPTY_RESOURCES },
      summoningCosts: { fiveSkills: 150, mount: 37.5 }, planningDetails: { ...CHANCE_PLANNING_DETAILS } };
    if (row.memberId === skill.memberId) return { ...normal,
      resources: { ...normal.resources, skillTickets: 100 }, summoningCosts: { ...normal.summoningCosts, fiveSkills: 0 } };
    if (row.memberId === bonus.memberId) return { ...normal,
      resources: { ...normal.resources, mountKeys: 75, eggshellsTotal: 1250 },
      summoningCosts: { ...normal.summoningCosts, mount: 0 },
      planningDetails: { ...CHANCE_PLANNING_DETAILS, extraMountChancePercent: undefined, extraPetSummonPercent: undefined } };
    if (row.memberId === zero.memberId) return { ...normal,
      summoningCosts: { fiveSkills: 0, mount: 0 },
      planningDetails: { ...CHANCE_PLANNING_DETAILS, extraMountChancePercent: undefined, extraPetSummonPercent: undefined } };
    return normal;
  });
  const totals = fixture.reduce((sum, row) => {
    for (const { key } of RESOURCE_FIELDS) sum[key] += row.resources[key];
    return sum;
  }, { ...EMPTY_RESOURCES });
  const data = { ...current, entries: fixture, totals,
    summons: { skills: 0, mounts: 0 },
    stats: { ...current.stats, submittedMembers: fixture.length, pendingMembers: current.members.length - fixture.length } };
  await page.route(/\/api\/bank(?:\?|$)/, (route) => route.fulfill({ json: data }));
  const username = (memberId: string) => current.members.find((member) => member.id === memberId)!.username;
  // The clan's totals and member contributions are on the Clan tab.
  await page.goto("/clan");
  // An empty summon cost uses the usual figure, so it is never flagged.
  await expect(page.locator(".arsenal-skillTickets .summon-warning")).toHaveCount(0);

  const summaryWarning = page.locator(".arsenal-summary .summon-warning");
  await summaryWarning.hover();
  const summaryTip = page.getByRole("tooltip").filter({ hasText: "Extra mount chance %" });
  await expect(summaryTip).toBeVisible();
  for (const label of [username(bonus.memberId), "Extra mount chance %", "Extra pet summon %"]) {
    await expect(summaryTip).toContainText(label);
  }
  for (const label of [username(skill.memberId), "Cost for 5 skills", "Mount summon cost"]) await expect(summaryTip).not.toContainText(label);
  await expect(summaryTip).not.toContainText(username(zero.memberId));
  await expect(summaryTip).not.toContainText(username(absent.memberId));
  await summaryWarning.press("Escape");

  await page.getByRole("button", { name: "View options", exact: true }).click();
  await page.getByRole("button", { name: "Table", exact: true }).click();
  const table = page.getByRole("table");
  const memberRow = (memberId: string) => table.getByRole("row").filter({ has: page.locator(".table-member").getByText(username(memberId), { exact: true }) });
  const skillRow = memberRow(skill.memberId);
  const bonusRow = memberRow(bonus.memberId);
  await expect(skillRow).not.toHaveAttribute("data-planning-incomplete", "true");
  await expect(bonusRow).toHaveAttribute("data-planning-incomplete", "true");
  await expect(table.locator('tbody tr[data-planning-incomplete="true"]')).toHaveCount(1);
  await expect(memberRow(zero.memberId).getByRole("button", { name: /^Missing war-planning data/ })).toHaveCount(0);
  await expect(memberRow(absent.memberId)).toContainText("Not saved yet");

  const memberNote = bonusRow.locator(".row-missing");
  await expect(memberNote).not.toContainText("Mount summon cost");
  await expect(memberNote).toContainText("Extra mount chance %");
  await expect(memberNote).toContainText("Extra pet summon %");
  await expect(bonusRow.locator("td.cell-missing")).toHaveCount(2);

  await page.setViewportSize({ width: 320, height: 844 });
  await summaryWarning.click();
  await expect(summaryTip).toBeVisible();
  await noPageOverflow(page);
  const bounds = await summaryTip.boundingBox();
  expect(bounds).toBeTruthy();
  expect(bounds!.x).toBeGreaterThanOrEqual(0);
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(321);
  await summaryWarning.click();
  await expect(summaryWarning).toHaveAttribute("aria-expanded", "false");
});

test("new planning and history pages keep the current Clan Points balance usable at narrow mobile widths", async ({ page, request }, testInfo) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const wallet = await read<DewResponse>(request, "/api/dew");
  for (const width of [320, 390, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    for (const path of ["/resources", "/members", "/weeks", "/war-points", "/snipes", "/reward-shop"]) {
      await page.goto(path);
      await expect(page.locator("main h1")).toBeVisible();
      if (path === "/resources") await expect(page.getByLabel("Skill Tickets", { exact: true })).toBeVisible();
      if (path === "/members") await expect(page.locator(".management-table tbody tr").first()).toBeVisible();
      if (path === "/weeks") await expect(page.locator(".history-table")).toBeVisible();
      if (path === "/war-points") await expect(page.locator(".war-estimate-total")).toBeVisible();
      if (path === "/snipes") await expect(page.getByRole("button", { name: "New snipe", exact: true })).toBeEnabled();
      if (path === "/reward-shop") await expect(page.locator(".planning-dew-balance")).toBeVisible();
      await expectHeaderBalance(page, wallet.balance);
      await noHeaderOverlap(page);
      await noPageOverflow(page);
    }
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: testInfo.outputPath("mobile-dew-store.png"), fullPage: true });
  expect(errors).toEqual([]);
});

test("My Resources: one short intro line, the last-saved note by Save, and summon costs and Forge level left empty use the usual figures", async ({ page, request }) => {
  const { entry } = await ownBank(request);
  await page.setViewportSize({ width: 390, height: 844 });
  try {
    await page.goto("/resources");
    // One intro line at the top, and no second intro inside the form.
    await expect(page.locator(".page-heading p")).toHaveText("Copy each number from the game, then press Save. A complete save earns 20 Clan Points.");
    await expect(page.locator(".resource-form .section-heading")).toHaveCount(0);
    await expect(page.getByText("Your numbers are shared with the clan", { exact: false })).toHaveCount(0);
    // The "last saved" note sits next to the Save button.
    const saveBar = page.locator(".save-bar");
    await expect(saveBar.locator(".save-bar-saved")).toContainText("Last saved");
    await expect(page.locator(".entry-saved-line")).toHaveCount(0);
    await noPageOverflow(page);

    // Empty cost boxes show the usual figure, and the Forge level can stay empty too.
    const skillCost = page.getByLabel("Skill summon cost (×5)", { exact: true });
    const mountCost = page.getByLabel("Mount summon cost (×1)", { exact: true });
    await skillCost.fill("");
    await mountCost.fill("");
    await expect(skillCost).toHaveAttribute("placeholder", "200 (usual)");
    await expect(mountCost).toHaveAttribute("placeholder", "50 (usual)");
    const change = page.getByRole("button", { name: "Change", exact: true });
    if (await change.count()) await change.click();
    await page.getByLabel("Forge level", { exact: true }).fill("");
    await page.getByLabel("Skill Tickets", { exact: true }).fill("400");
    await page.getByLabel("Mount Keys", { exact: true }).fill("100");
    await expect(page.locator(".bank-missing-fields")).toHaveCount(0);
    const save = page.getByRole("button", { name: "Save resources", exact: true });
    await expect(save).toBeEnabled();
    await save.click();
    await expect(page.locator(".toast")).toContainText(/saved/i);
    const saved = (await ownBank(request)).entry;
    expect(saved.summoningCosts).toEqual({ fiveSkills: 0, mount: 0 });
    expect(saved.planningDetails?.forgeLevel).toBeUndefined();
    await page.reload();
    await expect(page.getByLabel("Skill summon cost (×5)", { exact: true })).toHaveValue("");
  } finally {
    await saveBank(request, entry);
  }
});
