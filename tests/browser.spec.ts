import { existsSync } from "node:fs";
import {
  test,
  expect,
  type APIRequestContext,
  type Locator,
  type Page,
} from "@playwright/test";
import type {
  DashboardResponse,
  DewResponse,
  Member,
  SessionResponse,
} from "../src/lib/types";
import { forgePointsPerHammer, validForgeLevel } from "../src/lib/forge";
import { CHANCE_PLANNING_DETAILS, EMPTY_RESOURCES, RESOURCE_FIELDS } from "../src/lib/resources";
// The Hub's default rates (no clan tech is saved in the test database, so these are the points shown).
import { DEFAULT_WAR_RATES as R } from "../src/lib/war";

const baseURL = process.env.PLAYWRIGHT_BASE_URL || "http://localhost:3000";
// GitHub's computers have a Chromium of their own at /usr/bin/chromium. On GitHub (CI is set)
// the tests use the one `npx playwright install chromium` adds instead, as they do here.
const executablePath =
  process.env.CHROMIUM_PATH ||
  (!process.env.CI && existsSync("/usr/bin/chromium") ? "/usr/bin/chromium" : undefined);
test.use({
  baseURL,
  browserName: "chromium",
  launchOptions: { executablePath },
  viewport: { width: 1440, height: 1000 },
});
test.describe.configure({ mode: "serial" });
test.setTimeout(90_000);

async function demoSession(
  request: APIRequestContext,
): Promise<SessionResponse> {
  const response = await request.get("/api/session");
  expect(response.ok()).toBeTruthy();
  const session = (await response.json()) as SessionResponse;
  // Browser workflows must never mutate a real clan's database.
  test.skip(
    !session.demo || !session.user,
    "Run browser workflows with DEMO_MODE=true on a development server.",
  );
  return session;
}
async function dashboard(
  request: APIRequestContext,
  week?: string,
): Promise<DashboardResponse> {
  const response = await request.get(
    `/api/bank${week ? `?week=${week}` : ""}`,
  );
  expect(response.ok()).toBeTruthy();
  return response.json() as Promise<DashboardResponse>;
}
async function patchMember(request: APIRequestContext, member: Member) {
  const response = await request.patch(`/api/members/${member.id}`, {
    headers: { Origin: baseURL },
    data: { role: member.role, active: member.active },
  });
  expect(response.ok(), await response.text()).toBeTruthy();
}
/**
 * Types into a box the way a person does. Tapping a box selects its number one frame later, so the
 * next key replaces it; typing before that frame would select (and then replace) the first key typed.
 */
async function typeInto(page: Page, box: Locator, text: string) {
  await box.click();
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
  await box.pressSequentially(text);
}
async function noPageOverflow(page: Page) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth + 1,
    ),
  ).toBeTruthy();
}

test.beforeAll(async ({ request }) => {
  await demoSession(request);
  // A persisted demo database may have crossed into a new week since it was seeded.
  // Keep required demo fixtures and their cost ranges usable across app updates.
  const current = await dashboard(request);
  const target = current.members.find(
    (member) =>
      member.id !== current.currentUser.id && member.role === "MEMBER",
  );
  expect(
    target,
    "The demo fixture needs an active nonadmin member",
  ).toBeTruthy();
  for (const [data, memberId] of [
    [current, current.currentUser.id],
    [current, target!.id],
  ] as const) {
    const existing = data.entries.find((entry) => entry.memberId === memberId);
    const skillCost = existing?.summoningCosts.fiveSkills ?? 0;
    const mountCost = existing?.summoningCosts.mount ?? 0;
    const validSkillCost = skillCost >= 150 && skillCost <= 200 && Number.isInteger(skillCost * 10);
    const validMountCost = mountCost >= 37.5 && mountCost <= 50;
    if (existing && validSkillCost && validMountCost && existing.planningDetails?.calculationVersion === 2 && existing.planningDetails.extraMountChancePercent !== undefined && existing.planningDetails.extraPetSummonPercent !== undefined) continue;
    const walletBefore = memberId === current.currentUser.id
      ? await (await request.get("/api/dew")).json() as DewResponse : null;
    const response = await request.put("/api/bank", {
      headers: { Origin: baseURL },
      data: {
        memberId,
        resources: existing?.resources ?? {
          ...EMPTY_RESOURCES,
          skillTickets: data.week === current.week ? 321 : 125,
          hammers: 25,
        },
        summoningCosts: {
          fiveSkills: validSkillCost ? skillCost : 150,
          mount: validMountCost ? mountCost : 37.5,
        },
        planningDetails: { ...CHANCE_PLANNING_DETAILS, ...existing?.planningDetails, extraMountChancePercent: existing?.planningDetails?.extraMountChancePercent ?? 0, extraPetSummonPercent: existing?.planningDetails?.extraPetSummonPercent ?? 0, forgeLevel: existing?.planningDetails?.forgeLevel ?? 30, calculationVersion: 2 },
        notes: existing?.notes ?? "Demo browser-test fixture.",
      },
    });
    expect(response.ok(), await response.text()).toBeTruthy();
    if (walletBefore) {
      const walletAfter = await (await request.get("/api/dew")).json() as DewResponse;
      expect(walletAfter.resourceRewardEarned).toBe(true);
      expect(walletAfter.balance).toBe(walletBefore.balance + (walletBefore.resourceRewardEarned ? 0 : 20));
    }
  }
});

test("desktop resources persist, update live totals, preserve history, and export complete CSV", async ({
  page,
  request,
}, testInfo) => {
  await demoSession(request);
  const original = await dashboard(request);
  const ownEntry = original.entries.find(
    (entry) => entry.memberId === original.currentUser.id,
  )!;
  expect(ownEntry).toBeTruthy();
  const previousWeek = new Date(`${original.week}T00:00:00Z`);
  previousWeek.setUTCDate(previousWeek.getUTCDate() - 7);
  const previous = await dashboard(
    request,
    previousWeek.toISOString().slice(0, 10),
  );
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("dialog", (dialog) => dialog.accept());
  try {
    const planningDetails = { ...CHANCE_PLANNING_DETAILS, ...ownEntry.planningDetails, forgeLevel: ownEntry.planningDetails?.forgeLevel ?? 30, skillLevel: 42 };
    const planningFixture = await request.put("/api/bank", {
      headers: { Origin: baseURL },
      data: { memberId: ownEntry.memberId, resources: { ...ownEntry.resources, eggshellsTotal: 1350 },
        summoningCosts: ownEntry.summoningCosts, planningDetails, notes: ownEntry.notes },
    });
    expect(planningFixture.ok(), await planningFixture.text()).toBeTruthy();
    const { eggshellsTotal: omittedShells, ...cachedResources } = ownEntry.resources;
    expect(omittedShells).toBeGreaterThanOrEqual(0);
    const legacyUpdate = await request.put("/api/resources", {
      headers: { Origin: baseURL },
      data: { week: original.week, memberId: ownEntry.memberId,
        resources: { ...cachedResources, hammers: ownEntry.resources.hammers + 1 },
        summoningCosts: ownEntry.summoningCosts, notes: "Legacy client browser fixture." },
    });
    expect(legacyUpdate.ok(), await legacyUpdate.text()).toBeTruthy();
    const afterLegacy = (await dashboard(request)).entries.find((entry) => entry.memberId === ownEntry.memberId)!;
    expect(afterLegacy.resources.hammers).toBe(ownEntry.resources.hammers + 1);
    expect(afterLegacy.resources.eggshellsTotal).toBe(1350);
    expect(afterLegacy.planningDetails).toEqual(planningDetails);
    const walletBeforeInvalid = await (await request.get("/api/dew")).json() as DewResponse;
    const invalidLegacy = await request.put("/api/resources", {
      headers: { Origin: baseURL },
      data: { week: original.week, memberId: ownEntry.memberId, resources: {}, summoningCosts: ownEntry.summoningCosts },
    });
    expect(invalidLegacy.status()).toBe(400);
    expect((await invalidLegacy.json()).code).toBe("BANK_INCOMPLETE");
    expect((await dashboard(request)).entries.find((entry) => entry.memberId === ownEntry.memberId)).toEqual(afterLegacy);
    expect((await (await request.get("/api/dew")).json() as DewResponse).balance).toBe(walletBeforeInvalid.balance);
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1, name: /^Hi, / })).toBeVisible();
    await expect(page.locator(".home-jobs-card")).toBeVisible();
    // Home stays short: the clan's totals and every member's numbers live on the Clan tab.
    await expect(page.locator(".arsenal-row")).toHaveCount(0);
    await expect(page.locator(".member-resources")).toHaveCount(0);
    await page.getByRole("link", { name: "Clan", exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Clan", exact: true })).toBeVisible();
    // Member contributions start as cards; View options switches this device to the full table.
    await expect(page.locator(".member-resources")).toBeVisible();
    await expect(page.getByRole("table")).toHaveCount(0);
    await page.getByRole("button", { name: "View options", exact: true }).click();
    await page.getByRole("button", { name: "Table", exact: true }).click();
    await expect(page.getByRole("table")).toBeVisible();
    // Clan Tech Vials (tracked only, no war points): a column in the member table.
    await expect(page.getByRole("columnheader", { name: "Clan Tech Vials", exact: true })).toHaveCount(1);
    // Wide screens show the five resource cards in one row, in this order.
    const cardOrder = ["hammers", "skillTickets", "eggsPetsTotal", "mountKeys", "mountsToMerge"];
    await expect(page.locator(".arsenal-row .stat-card")).toHaveCount(cardOrder.length);
    const bounds = await Promise.all(cardOrder.map((key) => page.locator(`.arsenal-row .arsenal-${key}`).boundingBox()));
    expect(bounds.every(Boolean)).toBeTruthy();
    for (let index = 1; index < bounds.length; index++) {
      expect(Math.abs(bounds[index]!.y - bounds[0]!.y)).toBeLessThanOrEqual(1);
      expect(bounds[index]!.x).toBeGreaterThan(bounds[index - 1]!.x);
    }
    await expect(page.locator(".arsenal-total")).toBeVisible();
    await noPageOverflow(page);
    await page.screenshot({
      path: testInfo.outputPath("desktop-dashboard.png"),
      fullPage: true,
    });
    await page.getByRole("link", { name: "My Resources", exact: true }).click();
    await expect(page.getByLabel("Clan Tech Vials", { exact: true })).toHaveCount(1);
    await expect(page.getByLabel("Skill Tickets", { exact: true })).toHaveValue(
      String(ownEntry.resources.skillTickets),
    );
    await expect(page.getByLabel("Total eggs/pets", { exact: true })).toHaveValue(
      String(ownEntry.resources.eggsPetsTotal),
    );
    await page.getByLabel("Skill Tickets", { exact: true }).fill("54321");
    await page.getByLabel("Hammers", { exact: true }).fill("12345");
    await page.getByLabel("Skill summon cost (×5)", { exact: true }).fill("185.5");
    await page.getByLabel("Mount summon cost (×1)", { exact: true }).fill("45.25");
    await page.getByLabel("Total eggs/pets", { exact: true }).fill("16");
    await page
      .getByLabel("Notes", { exact: true })
      .fill("Browser verification — saved and reloaded.");
    await page
      .getByRole("button", { name: "Save resources", exact: true })
      .click();
    await expect(page.locator(".toast")).toContainText(/Saved!|resources are saved/);
    await page.reload();
    await expect(page.getByLabel("Skill Tickets", { exact: true })).toHaveValue(
      "54321",
    );
    await expect(page.getByLabel("Total eggs/pets", { exact: true })).toHaveValue("16");
    await expect(page.getByLabel("Hammers", { exact: true })).toHaveValue("12345");
    await expect(page.getByLabel("Skill summon cost (×5)", { exact: true })).toHaveValue("185.5");
    await expect(page.getByLabel("Mount summon cost (×1)", { exact: true })).toHaveValue("45.25");
    await expect(page.getByLabel("Notes", { exact: true })).toHaveValue(
      "Browser verification — saved and reloaded.",
    );
    const saved = await dashboard(request, original.week);
    expect(saved.totals.hammers).toBe(original.totals.hammers - ownEntry.resources.hammers + 12345);
    await page.getByRole("link", { name: "Clan", exact: true }).click();
    const hammerCard = page.locator(".arsenal-hammers");
    const format = new Intl.NumberFormat("en-US");
    // A member's forge level scores their hammers at its expected points; the rest use the general range.
    const hammerPoints = (rate: number) => Math.round(saved.entries.reduce((sum, entry) => {
      const forge = validForgeLevel(entry.planningDetails?.forgeLevel);
      return sum + entry.resources.hammers * (forge ? forgePointsPerHammer(forge) : rate);
    }, 0));
    const [hammersMin, hammersMax] = [hammerPoints(R.hammersMin), hammerPoints(R.hammersMax)];
    await expect(hammerCard.locator(".war-point-range strong")).toHaveText([format.format(hammersMin), format.format(hammersMax)]);
    const perHammer = (points: number) => format.format(Math.round(points / saved.totals.hammers * 10) / 10);
    await expect(hammerCard.locator(".arsenal-note")).toContainText(perHammer(hammersMin) === perHammer(hammersMax)
      ? `${perHammer(hammersMin)} points per hammer.` : `${perHammer(hammersMin)}–${perHammer(hammersMax)} points per hammer.`);
    // The live bank remains saved while completed weekly snapshots stay fixed.
    expect((await dashboard(request, previous.week)).entries).toEqual(previous.entries);
    expect(saved.live).toBe(true);
    await expect(page.locator(".stat-card").filter({ hasText: "Skill Tickets" })
      .locator(".stat-number")).toHaveText(new Intl.NumberFormat("en-US").format(saved.totals.skillTickets));
    const wholeSkills = saved.entries.reduce((sum, entry) => sum + (entry.summoningCosts.fiveSkills > 0
      ? Math.floor(entry.resources.skillTickets * 5 / entry.summoningCosts.fiveSkills) : 0), 0);
    await expect(page.locator(".stat-card").filter({ hasText: "Skill Tickets" })
      .locator(".war-points-total")).toHaveText(new Intl.NumberFormat("en-US").format(wholeSkills * R.skillSummons));
    await expect(page.locator(".stat-card").filter({ hasText: "Mounts to Merge" })
      .locator(".war-points-total")).toHaveText(new Intl.NumberFormat("en-US").format(saved.totals.mountsToMerge * R.mountMerges));
    const availableMounts = saved.entries.reduce((sum, entry) => sum + (entry.summoningCosts.mount > 0
      ? Math.floor(entry.resources.mountKeys / entry.summoningCosts.mount) : 0), 0);
    const bonusMounts = saved.entries.reduce((sum, entry) => sum + (entry.summoningCosts.mount > 0
      ? Math.floor(entry.resources.mountKeys / entry.summoningCosts.mount) * (entry.planningDetails?.extraMountChancePercent ?? 0) / 100 : 0), 0);
    const extraPets = saved.entries.reduce((sum, entry) => sum + entry.resources.eggshellsTotal / 100
      * (entry.planningDetails?.extraPetSummonPercent ?? 0) / 100, 0);
    const mountPoints = availableMounts * R.mountSummons + Math.round(bonusMounts * R.newMountMerges);
    const eggPoints = saved.totals.eggsPetsTotal * R.eggMerges + Math.round(extraPets * R.eggSummonMerges);
    await expect(page.locator(".arsenal-mountKeys .war-points-total")).toHaveText(format.format(mountPoints));
    await expect(page.locator(".arsenal-eggsPetsTotal .war-points-total")).toHaveText(format.format(eggPoints));
    const fixedPoints = wholeSkills * R.skillSummons + mountPoints + eggPoints + saved.totals.mountsToMerge * R.mountMerges;
    await expect(page.locator(".arsenal-summary .war-point-range strong")).toHaveText([
      format.format(fixedPoints + hammersMin), format.format(fixedPoints + hammersMax),
    ]);
    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: "Export CSV", exact: true }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe(
      `turmoil-resources-${original.week}.csv`,
    );
    const stream = await download.createReadStream();
    expect(stream).toBeTruthy();
    const chunks: Buffer[] = [];
    for await (const chunk of stream!) chunks.push(Buffer.from(chunk));
    const csv = Buffer.concat(chunks).toString("utf8");
    // A spreadsheet for leaders: the clan's totals first, then one row per member who saved.
    const rows = csv.replace(/^\uFEFF/, "").trim().split("\r\n").map((line) => line.split(","));
    expect(rows).toHaveLength(saved.entries.length + 2);
    expect(rows[0]).toEqual(["Member", ...RESOURCE_FIELDS.map(({ label }) => label), "Last updated"]);
    expect(rows[0]).toContain("Clan Tech Vials");
    expect(rows[1]).toEqual(["CLAN TOTAL", ...RESOURCE_FIELDS.map(({ key }) => String(saved.totals[key as keyof typeof saved.totals])), ""]);
    const ownName = saved.members.find((member) => member.id === ownEntry.memberId)!.username;
    expect(rows.find((row) => row[0] === ownName)?.slice(1, -1)).toEqual(
      RESOURCE_FIELDS.map(({ key }) => String(saved.entries.find((entry) => entry.memberId === ownEntry.memberId)!.resources[key as keyof typeof saved.totals])));
    expect(csv).not.toMatch(/Common|Rare|Epic|Legendary|Ultimate|Mythic/);
    await expect(page.locator(".arsenal-eggsPetsTotal")).toContainText(
      new Intl.NumberFormat("en-US").format(saved.totals.eggsPetsTotal),
    );
    await expect(page.getByRole("columnheader", { name: "Total eggs/pets", exact: true })).toBeVisible();
    await page.getByRole("link", { name: "Weekly History", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "Weekly History", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: "View that week" }).first(),
    ).toBeVisible();
    expect(errors).toEqual([]);
  } finally {
    const restored = await request.put("/api/bank", {
      headers: { Origin: baseURL },
      data: {
        memberId: ownEntry.memberId,
        resources: ownEntry.resources,
        summoningCosts: ownEntry.summoningCosts,
        planningDetails: ownEntry.planningDetails,
        notes: ownEntry.notes,
      },
    });
    expect(restored.ok(), await restored.text()).toBeTruthy();
  }
});

test("hammer clan war estimates follow the selected week and show a zero range for no hammers", async ({
  page,
  request,
}) => {
  await demoSession(request);
  const original = await dashboard(request);
  const adjacentWeek = (offset: number) => {
    const date = new Date(`${original.week}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() + offset * 7);
    return date.toISOString().slice(0, 10);
  };
  const previousWeek = adjacentWeek(-1);
  const twoWeeksBack = adjacentWeek(-2);
  const hammerTotals = new Map([
    [original.week, 1_234],
    [previousWeek, 67_890],
    [twoWeeksBack, 0],
  ]);
  await page.route(/\/api\/bank(?:\?|$)/, (route) => {
    const week = new URL(route.request().url()).searchParams.get("week") || original.week;
    return route.fulfill({
      json: {
        ...original,
        week,
        // Earlier weeks are read-only saved history, as the server answers them.
        live: week === original.week,
        // One member holds every hammer, with no forge level, so the general per-hammer range applies.
        entries: original.entries.map((entry, index) => ({
          ...entry,
          planningDetails: index === 0 ? { ...entry.planningDetails, forgeLevel: undefined } : entry.planningDetails,
          resources: { ...entry.resources, hammers: index === 0 ? hammerTotals.get(week) ?? 0 : 0 },
        })),
        totals: { ...original.totals, hammers: hammerTotals.get(week) ?? 0 },
      },
    });
  });
  const range = (hammers: number) => [hammers * R.hammersMin, hammers * R.hammersMax].map((points) => new Intl.NumberFormat("en-US").format(points));
  // This week's live totals are on the Clan tab.
  await page.goto("/clan");
  const hammerCard = page.locator(".arsenal-hammers");
  await expect(hammerCard.locator(".stat-number")).toHaveText("1,234");
  await expect(hammerCard.locator(".war-point-range strong")).toHaveText(range(1_234));
  await expect(hammerCard.locator(".arsenal-note")).toContainText(`${R.hammersMin}–${R.hammersMax} points per hammer.`);
  // An earlier week opens on Home (from Weekly History), with buttons to step between weeks.
  await page.goto(`/?week=${previousWeek}`);
  await expect(page.getByLabel("Select week", { exact: true })).toHaveValue(previousWeek);
  await expect(hammerCard.locator(".stat-number")).toHaveText("67,890");
  await expect(hammerCard.locator(".war-point-range strong")).toHaveText(range(67_890));
  await page.getByRole("button", { name: "Previous week", exact: true }).click();
  await expect(page.getByLabel("Select week", { exact: true })).toHaveValue(twoWeeksBack);
  await expect(hammerCard.locator(".stat-number")).toHaveText("0");
  await expect(hammerCard.locator(".war-point-range strong")).toHaveText(["0", "0"]);
  await page.getByRole("button", { name: "Next week", exact: true }).click();
  await expect(page.getByLabel("Select week", { exact: true })).toHaveValue(previousWeek);
  await expect(hammerCard.locator(".war-point-range strong")).toHaveText(range(67_890));
  // Stepping on to this week goes back to Home itself, which leaves the totals to the Clan tab.
  await page.getByRole("button", { name: "Next week", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: /^Hi, / })).toBeVisible();
  await expect(hammerCard).toHaveCount(0);
});

test("blank resource fields block saving while explicitly entered zero quantities are valid", async ({
  page,
  request,
}) => {
  await demoSession(request);
  const original = await dashboard(request);
  const ownEntry = original.entries.find(
    (entry) => entry.memberId === original.currentUser.id,
  )!;
  expect(ownEntry).toBeTruthy();
  try {
    const reset = await request.put("/api/bank", {
      headers: { Origin: baseURL },
      data: {
        memberId: ownEntry.memberId,
        resources: EMPTY_RESOURCES,
        summoningCosts: ownEntry.summoningCosts,
        planningDetails: ownEntry.planningDetails,
        notes: ownEntry.notes,
      },
    });
    expect(reset.ok(), await reset.text()).toBeTruthy();
    await page.goto(`/resources?week=${original.week}`);
    for (const { label } of RESOURCE_FIELDS) {
      const input = page.getByLabel(label, { exact: true });
      await expect(input).toHaveValue("0");
      await input.fill("");
      await expect(input).toHaveValue("");
    }
    await expect(page.locator(".save-bar")).toContainText("left to fill in");
    await expect(page.getByRole("button", { name: "Save resources", exact: true })).toBeDisabled();
    await expect(page.locator(".bank-completeness")).toContainText("Fill in every box to save");
    await expect(page.locator(".page-heading")).toContainText("A complete save earns 20 Clan Points.");
    const tickets = page.getByLabel("Skill Tickets", { exact: true });
    await typeInto(page, tickets, "42");
    await expect(tickets).toHaveValue("42");
    // Tapping a filled box selects its number, so typing replaces it instead of adding digits.
    await tickets.blur();
    await typeInto(page, tickets, "43");
    await expect(tickets).toHaveValue("43");
    const eggs = page.getByLabel("Total eggs/pets", { exact: true });
    await typeInto(page, eggs, "7");
    await expect(eggs).toHaveValue("7");
    // Number-only boxes: a minus sign or a decimal point can't go into a whole-number box...
    for (const [typed, kept] of [["-1", "1"], ["1.5", "15"]]) {
      await tickets.fill(typed);
      await expect(tickets).toHaveValue(kept);
    }
    // ...and a number above the limit is listed as still to fill in, like a blank box.
    const missingFields = page.locator(".bank-missing-fields");
    await expect(missingFields).not.toContainText("Skill Tickets");
    await tickets.fill("1000000001");
    await expect(missingFields).toContainText("Skill Tickets");
    await tickets.fill("42");
    await expect(missingFields).not.toContainText("Skill Tickets");
    for (const { label } of RESOURCE_FIELDS) {
      const input = page.getByLabel(label, { exact: true });
      if (await input.inputValue() === "") await input.fill("0");
    }
    await expect(page.getByRole("button", { name: "Save resources", exact: true })).toBeEnabled();
    await page
      .getByRole("button", { name: "Save resources", exact: true })
      .click();
    await expect(page.locator(".toast")).toContainText(/Saved!|resources are saved/);
    const expected = {
      ...EMPTY_RESOURCES,
      skillTickets: 42,
      eggsPetsTotal: 7,
    };
    const saved = await dashboard(request, original.week);
    expect(
      saved.entries.find((entry) => entry.memberId === ownEntry.memberId)
        ?.resources,
    ).toEqual(expected);
    await page.reload();
    for (const { key, label } of RESOURCE_FIELDS) {
      await expect(page.getByLabel(label, { exact: true })).toHaveValue(
        String(expected[key as keyof typeof expected]),
      );
    }
    await expect(page.locator(".save-bar")).toContainText("All changes saved");
  } finally {
    const restored = await request.put("/api/bank", {
      headers: { Origin: baseURL },
      data: {
        memberId: ownEntry.memberId,
        resources: ownEntry.resources,
        summoningCosts: ownEntry.summoningCosts,
        planningDetails: ownEntry.planningDetails,
        notes: ownEntry.notes,
      },
    });
    expect(restored.ok(), await restored.text()).toBeTruthy();
  }
});

test("personal summoning costs persist, enforce decimal ranges, and use the usual figures when empty", async ({ page, request }) => {
  await demoSession(request);
  const original = await dashboard(request);
  const own = original.entries.find((entry) => entry.memberId === original.currentUser.id)!;
  const other = original.entries.find((entry) => entry.memberId !== own.memberId)!;
  expect(own).toBeTruthy();
  expect(other).toBeTruthy();
  const skillCostLabel = "Skill summon cost (×5)";
  const mountCostLabel = "Mount summon cost (×1)";
  let costSaves = 0;
  page.on("request", (outgoing) => {
    if (new URL(outgoing.url()).pathname === "/api/bank" && outgoing.method() === "PUT") costSaves++;
  });
  try {
    const seeded = await request.put("/api/bank", {
      headers: { Origin: baseURL },
      data: { memberId: other.memberId,
        resources: { ...EMPTY_RESOURCES, skillTickets: 600, mountKeys: 90 },
        summoningCosts: { fiveSkills: 150, mount: 45 }, planningDetails: other.planningDetails, notes: other.notes },
    });
    expect(seeded.ok(), await seeded.text()).toBeTruthy();
    await page.goto(`/resources?week=${original.week}`);
    await page.getByLabel("Skill Tickets", { exact: true }).fill("702");
    await page.getByLabel("Mount Keys", { exact: true }).fill("75");
    const skillCost = page.getByLabel(skillCostLabel, { exact: true });
    const mountCost = page.getByLabel(mountCostLabel, { exact: true });
    // Costs go in number-only boxes. Like the server, the form refuses a cost outside its range:
    // it is listed as still to fill in and Save stays off until it is right.
    const save = page.getByRole("button", { name: "Save resources", exact: true });
    const missing = page.locator(".bank-missing-fields");
    const costs = [
      [skillCost, "Cost for 5 skills", ["149.9", "200.1", "175.55"], ["150", "150.1", "175.5", "200"], "200 (usual)"],
      [mountCost, "Mount summon cost", ["37.49", "50.01"], ["37.5", "45.25", "50"], "50 (usual)"],
    ] as const;
    for (const [input, missingLabel, invalidValues, validValues] of costs) {
      await expect(input).toHaveAttribute("inputmode", "decimal");
      for (const invalid of invalidValues) {
        await input.fill(invalid);
        await expect(missing).toContainText(missingLabel);
        await expect(save).toBeDisabled();
      }
      for (const valid of validValues) {
        await input.fill(valid);
        await expect(missing).toHaveCount(0);
        await expect(save).toBeEnabled();
      }
    }
    // An empty cost is fine: it shows the usual figure, which the Hub then uses.
    for (const [input, , , , usual] of costs) {
      await input.fill("");
      await expect(input).toHaveValue("");
      await expect(input).toHaveAttribute("placeholder", usual);
      expect(await input.evaluate((field: HTMLInputElement) => field.checkValidity())).toBeTruthy();
      await expect(missing).toHaveCount(0);
      await expect(save).toBeEnabled();
    }
    await typeInto(page, skillCost, "175.5");
    await typeInto(page, mountCost, "37.5");
    await expect(page.locator(".save-bar")).toContainText("Unsaved changes");
    await page.getByRole("button", { name: "Save resources", exact: true }).click();
    await expect(page.locator(".toast")).toContainText(/Saved!|resources are saved/);
    expect(costSaves).toBe(1);
    await page.reload();
    await expect(page.getByLabel(skillCostLabel, { exact: true })).toHaveValue("175.5");
    await expect(page.getByLabel(mountCostLabel, { exact: true })).toHaveValue("37.5");
    const saved = await dashboard(request, original.week);
    expect(saved.entries.find((entry) => entry.memberId === own.memberId)?.summoningCosts)
      .toEqual({ fiveSkills: 175.5, mount: 37.5 });
    const baseline = original.entries.filter((entry) => entry.memberId !== own.memberId && entry.memberId !== other.memberId);
    // Members with an empty cost are counted at the usual 200 and 50.
    const baselineSkills = baseline.reduce((sum, entry) => sum + Math.floor(entry.resources.skillTickets * 5 / (entry.summoningCosts.fiveSkills || 200)), 0);
    const baselineMounts = baseline.reduce((sum, entry) => sum + Math.floor(entry.resources.mountKeys / (entry.summoningCosts.mount || 50)), 0);
    expect(saved.summons.skills).toBe(baselineSkills + 40);
    expect(saved.summons.mounts).toBe(baselineMounts + 4);
    // The clan's totals and summon counts are on the Clan tab.
    await page.getByRole("link", { name: "Clan", exact: true }).click();
    const skillCard = page.locator(".arsenal-skillTickets");
    const mountCard = page.locator(".arsenal-mountKeys");
    await expect(skillCard.locator(".arsenal-metric").filter({ hasText: "Total skill summons" }).locator("strong")).toHaveText(new Intl.NumberFormat("en-US").format(saved.summons.skills));
    await expect(skillCard.locator(".war-points-total")).toHaveText(new Intl.NumberFormat("en-US").format(saved.summons.skills * R.skillSummons));
    await expect(mountCard.locator(".arsenal-metric").filter({ hasText: "Total mount summons" }).locator("strong")).toHaveText(new Intl.NumberFormat("en-US").format(saved.summons.mounts));
    // Personal costs stay out of the member table.
    await page.getByRole("button", { name: "View options", exact: true }).click();
    await page.getByRole("button", { name: "Table", exact: true }).click();
    const headers = page.getByRole("table").locator("thead");
    await expect(headers).toContainText("Skill Tickets");
    await expect(headers).not.toContainText(/summon|cost/i);
    await page.getByRole("link", { name: "My Resources", exact: true }).click();
    // Emptying the costs is allowed; an empty resource box still blocks the save.
    await page.getByLabel(skillCostLabel, { exact: true }).fill("");
    await page.getByLabel(mountCostLabel, { exact: true }).fill("");
    await page.getByLabel("Total eggs/pets", { exact: true }).fill("");
    await expect(page.getByRole("button", { name: "Save resources", exact: true })).toBeDisabled();
    await expect(page.locator(".bank-completeness")).toContainText("Fill in every box to save");
    await expect(page.locator(".bank-missing-fields")).not.toContainText("Cost for 5 skills");
    await expect(page.locator(".bank-missing-fields")).not.toContainText("Mount summon cost");
    expect(costSaves).toBe(1);
    await page.getByLabel("Total eggs/pets", { exact: true }).fill("0");
    await page.getByRole("button", { name: "Save resources", exact: true }).click();
    await expect(page.locator(".toast")).toContainText(/Saved!|resources are saved/);
    expect(costSaves).toBe(2);
    const cleared = await dashboard(request, original.week);
    expect(cleared.entries.find((entry) => entry.memberId === own.memberId)?.summoningCosts).toEqual({ fiveSkills: 0, mount: 0 });
    expect(cleared.entries.find((entry) => entry.memberId === own.memberId)?.resources.eggsPetsTotal).toBe(0);
    // 702 tickets at the usual 200 = 17, plus the other member's 20; 75 keys at the usual 50 = 1, plus 2.
    expect(cleared.summons.skills).toBe(baselineSkills + 37);
    expect(cleared.summons.mounts).toBe(baselineMounts + 3);
    await page.reload();
    await expect(page.getByLabel(skillCostLabel, { exact: true })).toHaveValue("");
    await expect(page.getByLabel(mountCostLabel, { exact: true })).toHaveValue("");
    await expect(page.getByLabel("Total eggs/pets", { exact: true })).toHaveValue("0");
    await page.getByRole("link", { name: "Clan", exact: true }).click();
    // Nobody is flagged for a summon cost any more.
    await expect(skillCard.locator(".summon-warning").filter({ hasText: "summon cost" })).toHaveCount(0);
    await expect(skillCard.locator(".war-points-total")).toHaveText(new Intl.NumberFormat("en-US").format(cleared.summons.skills * R.skillSummons));
    await expect(mountCard.locator(".summon-warning").filter({ hasText: "summon cost" })).toHaveCount(0);
  } finally {
    for (const entry of [own, other]) {
      const restored = await request.put("/api/bank", {
        headers: { Origin: baseURL },
        data: { memberId: entry.memberId, resources: entry.resources,
          summoningCosts: entry.summoningCosts, planningDetails: entry.planningDetails, notes: entry.notes },
      });
      expect(restored.ok(), await restored.text()).toBeTruthy();
    }
  }
});

test("refreshed clan profile replaces the login snapshot and retries a changed avatar", async ({
  page,
  request,
}) => {
  const session = await demoSession(request);
  const original = await dashboard(request);
  const brokenAvatar = "/browser-avatar-missing.svg";
  const updatedAvatar = "/browser-avatar-updated.svg";
  await page.route("**/api/session", (route) =>
    route.fulfill({
      json: {
        ...session,
        user: {
          ...original.currentUser,
          username: "OldDiscordUsername",
          avatarUrl: brokenAvatar,
        },
      },
    }),
  );
  await page.route(`**${brokenAvatar}`, (route) =>
    route.fulfill({ status: 404, body: "" }),
  );
  await page.route(`**${updatedAvatar}`, (route) =>
    route.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><rect width="32" height="32" fill="#4fc491"/></svg>',
    }),
  );
  await page.route(/\/api\/bank(?:\?|$)/, (route) => {
    const week =
      new URL(route.request().url()).searchParams.get("week") || original.week;
    const updated = week !== original.week;
    const profile = {
      ...original.currentUser,
      username: updated ? "UpdatedClanNickname" : "CurrentClanNickname",
      avatarUrl: updated ? updatedAvatar : brokenAvatar,
    };
    return route.fulfill({
      json: {
        ...original,
        week,
        currentUser: profile,
        members: original.members.map((member) =>
          member.id === profile.id ? profile : member,
        ),
      },
    });
  });
  await page.goto(`/resources?week=${original.week}`);
  const sidebarProfile = page.locator(".sidebar-profile");
  // The name itself: once the demo admin has joined a snipe, a badge with a count follows it.
  const sidebarName = sidebarProfile.locator("strong .member-name-text");
  await expect(sidebarName).toHaveText("CurrentClanNickname");
  await expect(sidebarProfile.locator(".avatar img")).toHaveCount(0);
  await page.getByRole("button", { name: "Next week", exact: true }).click();
  await expect(sidebarName).toHaveText("UpdatedClanNickname");
  const avatar = sidebarProfile.locator(".avatar img");
  await expect(avatar).toHaveAttribute("src", updatedAvatar);
  await expect
    .poll(() =>
      avatar.evaluate(
        (image: HTMLImageElement) => image.complete && image.naturalWidth > 0,
      ),
    )
    .toBeTruthy();
  await expect(page.locator(".topbar-actions .avatar img")).toHaveAttribute(
    "src",
    updatedAvatar,
  );
});

test("admin can edit another member, promote, deactivate, and restore access", async ({
  page,
  request,
}) => {
  const session = await demoSession(request);
  test.skip(
    session.user?.role !== "ADMIN",
    "This workflow requires the demo admin.",
  );
  const original = await dashboard(request);
  const member = original.members.find(
    (candidate) =>
      candidate.id !== original.currentUser.id && candidate.role === "MEMBER",
  )!;
  const entry = original.entries.find(
    (candidate) => candidate.memberId === member.id,
  )!;
  expect(member).toBeTruthy();
  expect(entry).toBeTruthy();
  page.on("dialog", (dialog) => dialog.accept());
  try {
    await page.goto(`/resources?week=${original.week}&member=${member.id}`);
    await expect(page.getByLabel("Editing member")).toHaveValue(member.id);
    await page.getByLabel("Hammers", { exact: true }).fill("43210");
    await page
      .getByRole("button", { name: "Save resources", exact: true })
      .click();
    await expect(page.locator(".toast")).toContainText(/Saved!|resources are saved/);
    const edited = await dashboard(request);
    expect(
      edited.entries.find((candidate) => candidate.memberId === member.id)
        ?.updatedBy.id,
    ).toBe(original.currentUser.id);
    expect(
      edited.entries.find((candidate) => candidate.memberId === member.id)
        ?.resources.hammers,
    ).toBe(43210);
    // Leaders manage the roster under Leadership › Members.
    await page.getByRole("link", { name: "Leadership", exact: true }).click();
    await page.getByRole("link", { name: "Members", exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Manage Members", exact: true })).toBeVisible();
    const row = page.getByRole("row").filter({ hasText: member.username });
    await row.getByRole("button", { name: "Make admin", exact: true }).click();
    await expect(
      row.getByRole("button", { name: "Remove admin", exact: true }),
    ).toBeVisible();
    await row.getByRole("button", { name: "Deactivate", exact: true }).click();
    await expect(row).toHaveCount(0);
    const inactive = await dashboard(request);
    expect(
      inactive.members.some((candidate) => candidate.id === member.id),
    ).toBeFalsy();
    expect(
      inactive.entries.some((candidate) => candidate.memberId === member.id),
    ).toBeFalsy();
    expect(inactive.totals.hammers).toBe(edited.totals.hammers - 43210);
    await page
      .getByRole("button", { name: "Inactive members", exact: true })
      .click();
    await row.getByRole("button", { name: "Reactivate", exact: true }).click();
    await expect(row).toHaveCount(0);
    await page
      .getByRole("button", { name: "Active members", exact: true })
      .click();
    await row.getByRole("button", { name: "Remove admin", exact: true }).click();
    await expect(
      row.getByRole("button", { name: "Make admin", exact: true }),
    ).toBeVisible();
  } finally {
    await patchMember(request, member);
    const restored = await request.put("/api/bank", {
      headers: { Origin: baseURL },
      data: {
        memberId: member.id,
        resources: entry.resources,
        summoningCosts: entry.summoningCosts,
        planningDetails: entry.planningDetails,
        notes: entry.notes,
      },
    });
    expect(restored.ok(), await restored.text()).toBeTruthy();
  }
});

test("mobile dashboard, menu, complete resource form, and week navigation fit the viewport", async ({
  page,
  request,
}, testInfo) => {
  await demoSession(request);
  await page.setViewportSize({ width: 390, height: 844 });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: /^Hi, / })).toBeVisible();
  await expect(page.locator(".home-jobs-card")).toBeVisible();
  // Home stays short on a phone; the clan's totals are one tap away on the Clan tab.
  await expect(page.locator(".arsenal-card")).toHaveCount(0);
  await page.locator(".bottom-bar").getByRole("link", { name: "Clan", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Clan", exact: true })).toBeVisible();
  await expect(page.locator(".arsenal-summary .war-point-range strong")).toHaveCount(2);
  // Phones show a row of resource pictures; tapping one opens that resource's card.
  const tiles = page.locator(".arsenal-tile");
  await expect(tiles).toHaveCount(5);
  const tileBounds = await Promise.all(Array.from({ length: 5 }, (_, index) => tiles.nth(index).boundingBox()));
  expect(tileBounds.every(Boolean)).toBeTruthy();
  for (let index = 1; index < tileBounds.length; index++) {
    expect(Math.abs(tileBounds[index]!.y - tileBounds[0]!.y)).toBeLessThanOrEqual(1);
    expect(tileBounds[index]!.x).toBeGreaterThan(tileBounds[index - 1]!.x);
  }
  const eggsCard = page.locator(".arsenal-eggsPetsTotal");
  await expect(eggsCard).toBeHidden();
  await page.getByRole("button", { name: "Total eggs/pets", exact: true }).and(tiles).click();
  await expect(eggsCard).toBeVisible();
  await expect(eggsCard).toContainText("Total eggs/pets");
  await expect(page.locator(".arsenal-card:visible")).toHaveCount(1);
  await page.getByRole("button", { name: "Hammers", exact: true }).and(tiles).click();
  await expect(page.locator(".arsenal-hammers")).toBeVisible();
  await expect(eggsCard).toBeHidden();
  // The full member table scrolls sideways inside its own box, not the page.
  await page.getByRole("button", { name: "View options", exact: true }).click();
  await page.getByRole("button", { name: "Table", exact: true }).click();
  await expect(page.getByRole("table")).toBeVisible();
  await noPageOverflow(page);
  await page.screenshot({
    path: testInfo.outputPath("mobile-clan.png"),
    fullPage: true,
  });
  await page
    .getByRole("button", { name: "Open navigation", exact: true })
    .click();
  await page.getByRole("link", { name: "My Resources", exact: true }).click();
  await expect(page.getByLabel("Skill Tickets", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Total eggs/pets", { exact: true })).toHaveCount(1);
  // Number-only boxes: seven resources and two costs; saved levels and chances fold behind "Change".
  const boxes = page.locator(".bank-fields input[inputmode]");
  await expect(boxes).toHaveCount(9);
  await page.getByRole("button", { name: "Change", exact: true }).click();
  await expect(boxes).toHaveCount(15);
  await expect(page.getByLabel("Forge level", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Clan Tech Vials", { exact: true })).toHaveCount(1);
  await expect(page.getByLabel("Skill summon cost (×5)", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Mount summon cost (×1)", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Save resources", exact: true }),
  ).toBeVisible();
  await noPageOverflow(page);
  const selectedWeek = await page
    .getByLabel("Select week", { exact: true })
    .inputValue();
  await page
    .getByRole("button", { name: "Previous week", exact: true })
    .click();
  await expect(page.getByLabel("Select week", { exact: true })).not.toHaveValue(
    selectedWeek,
  );
  await expect(page.getByLabel("Skill Tickets", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Next week", exact: true }).click();
  await expect(page.getByLabel("Select week", { exact: true })).toHaveValue(
    selectedWeek,
  );
  await expect(page.getByLabel("Skill Tickets", { exact: true })).toBeVisible();
  await noPageOverflow(page);
  await page.screenshot({
    path: testInfo.outputPath("mobile-resources.png"),
    fullPage: true,
  });
  await page.setViewportSize({ width: 320, height: 740 });
  await noPageOverflow(page);
  await expect(page.getByLabel("Skill summon cost (×5)", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Mount summon cost (×1)", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Open navigation", exact: true }).click();
  await page.locator(".sidebar").getByRole("link", { name: "Clan", exact: true }).click();
  await expect(page.locator(".arsenal-card")).toHaveCount(5);
  await expect(page.locator(".arsenal-tile")).toHaveCount(5);
  await expect(page.locator(".stat-war-points")).toHaveCount(5);
  await expect(page.locator(".arsenal-summary .war-point-range strong")).toHaveCount(2);
  await noPageOverflow(page);
  expect(errors).toEqual([]);
});

test("a delayed old-week response cannot replace the selected week's inventory", async ({
  page,
  request,
}) => {
  await demoSession(request);
  const current = await dashboard(request);
  const currentEntry = current.entries.find(
    (entry) => entry.memberId === current.currentUser.id,
  )!;
  const previousDate = new Date(`${current.week}T00:00:00Z`);
  previousDate.setUTCDate(previousDate.getUTCDate() - 7);
  const previousWeek = previousDate.toISOString().slice(0, 10);
  await page.goto("/resources");
  await expect(page.getByLabel("Skill Tickets", { exact: true })).toHaveValue(
    String(currentEntry.resources.skillTickets),
  );
  let responseStarted!: () => void;
  let responseFinished!: () => void;
  const started = new Promise<void>((resolve) => {
    responseStarted = resolve;
  });
  const finished = new Promise<void>((resolve) => {
    responseFinished = resolve;
  });
  await page.route(`**/api/bank?week=${previousWeek}`, async (route) => {
    const response = await route.fetch();
    responseStarted();
    // Reproduce a slow older request arriving after a fast newer request.
    await new Promise<void>((resolve) => setTimeout(resolve, 600));
    await route.fulfill({ response });
    responseFinished();
  });
  await page
    .getByRole("button", { name: "Previous week", exact: true })
    .click();
  await started;
  await page.getByRole("button", { name: "Next week", exact: true }).click();
  await expect(page.getByLabel("Select week", { exact: true })).toHaveValue(
    current.week,
  );
  await expect(page.getByLabel("Skill Tickets", { exact: true })).toHaveValue(
    String(currentEntry.resources.skillTickets),
  );
  await finished;
  await expect(page.getByLabel("Skill Tickets", { exact: true })).toHaveValue(
    String(currentEntry.resources.skillTickets),
  );
});

test("Monday rollover refreshes the default live bank and preserves an explicitly selected snapshot", async ({ page, request }) => {
  await demoSession(request);
  const current = await dashboard(request);
  const monday = new Date(`${current.week}T00:00:00Z`);
  const sunday = new Date(monday.getTime() - 5_000);
  const previousMonday = new Date(monday.getTime() - 7 * 86_400_000).toISOString().slice(0, 10);
  const snapshotId = "00000000-0000-4000-8000-000000000001";
  const calls: { week: string; snapshot: string | null }[] = [];
  await page.clock.install({ time: sunday });
  await page.route(/\/api\/bank(?:\?|$)/, (route) => {
    const parameters = new URL(route.request().url()).searchParams;
    const week = parameters.get("week")!;
    const snapshot = parameters.get("snapshot");
    calls.push({ week, snapshot });
    return route.fulfill({ json: { ...current, week, live: !snapshot,
      snapshot: snapshot ? { capturedAt: monday.toISOString(), automatic: false } : null } });
  });
  // The Clan tab shows the live bank, so it follows the week across the Monday cutoff. Its member
  // links (for leaders) open that week's resources.
  await page.goto("/clan");
  await expect(page.locator(".arsenal-total")).toBeVisible();
  await expect.poll(() => calls.some((call) => call.week === previousMonday && !call.snapshot)).toBeTruthy();
  const memberLink = page.locator(".member-resources a[href*='member=']").first();
  await expect(memberLink).toHaveAttribute("href", new RegExp(`week=${previousMonday}&`));
  calls.length = 0;
  await page.clock.fastForward(10_000);
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(memberLink).toHaveAttribute("href", new RegExp(`week=${current.week}&`));
  await expect.poll(() => calls.some((call) => call.week === current.week)).toBeTruthy();
  expect(calls.every((call) => call.week === current.week && !call.snapshot)).toBeTruthy();

  await page.clock.setSystemTime(sunday);
  await page.goto(`/?week=${previousMonday}&snapshot=${snapshotId}`);
  await expect(page.getByLabel("Select week", { exact: true })).toHaveValue(previousMonday);
  await expect(page.locator(".arsenal-total")).toBeVisible();
  calls.length = 0;
  await page.clock.fastForward(10_000);
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect.poll(() => calls.some((call) => call.snapshot === snapshotId)).toBeTruthy();
  await expect(page.getByLabel("Select week", { exact: true })).toHaveValue(previousMonday);
  expect(calls.every((call) => call.week === previousMonday && call.snapshot === snapshotId)).toBeTruthy();
});

test("leaders set the whole war plan on a phone; members see the vials plan on War and Home", async ({ page, request }) => {
  const session = await demoSession(request);
  // A war far from today, so the clock is pinned and no other test sees this plan: Wednesday is Day 2.
  await page.clock.install({ time: new Date("2027-06-09T12:00:00Z") });
  // The clan's saved resources as they are today, for that week.
  const current = await dashboard(request);
  let role: Member["role"] = "ADMIN";
  await page.route(/\/api\/bank(?:\?|$)/, (route) => route.fulfill({ json: {
    ...current, week: new URL(route.request().url()).searchParams.get("week") ?? current.week, live: true, currentUser: { ...current.currentUser, role },
  } }));
  // Start from a known plan: Day 1, Donate all.
  const start = await request.put("/api/war-days", { headers: { Origin: baseURL }, data: { week: "2027-06-07", days: [1], vials: "donate_all", vialsNote: "" } });
  expect(start.ok(), await start.text()).toBeTruthy();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/war");
  const card = page.locator(".war-clan-days");
  await expect(card.getByRole("heading", { name: "War plan this war" })).toBeVisible();
  await expect(card.getByText("Saved", { exact: true })).toBeVisible();
  // Tapping only changes the form. During Days 1–5 a save pings members once, and the button says so.
  await card.getByRole("button", { name: "Day 1", exact: true }).click();
  const save = card.getByRole("button", { name: "Save and notify members" });
  await expect(save).toBeDisabled();
  await expect(card.getByText("Members get one ping in #war-plan.")).toBeVisible();
  await card.getByRole("button", { name: "Day 2", exact: true }).click();
  await card.getByRole("button", { name: "Day 4", exact: true }).click();
  await expect(save).toBeEnabled();
  // Donate X needs the number of vials each.
  await card.getByRole("button", { name: "Donate X" }).click();
  await expect(save).toBeDisabled();
  await expect(card.getByText("vials each")).toBeVisible();
  await typeInto(page, card.getByRole("textbox").first(), "50");
  await card.getByLabel("Note for members (optional)").fill("Aim high this week");
  await expect(save).toBeEnabled();
  await noPageOverflow(page);
  await save.click();
  await expect(card.getByText("Saved", { exact: true })).toBeVisible();
  await page.reload();
  await expect(card.getByRole("button", { name: "Day 4", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(card.getByRole("button", { name: "Donate X" })).toHaveAttribute("aria-pressed", "true");
  await expect(card.getByText("Saved", { exact: true })).toBeVisible();

  // A member sees the plan, not the form.
  role = "MEMBER";
  await page.route(/\/api\/session$/, (route) => route.fulfill({ json: { ...session, user: { ...session.user!, role } } }));
  await page.goto("/war");
  await expect(card.getByText("Vials this week: Donate 50 each")).toBeVisible();
  await expect(card.getByText("📝 Aim high this week")).toBeVisible();
  await expect(card.getByRole("button", { name: /Save/ })).toHaveCount(0);
  await noPageOverflow(page);
  await page.goto("/");
  await expect(page.locator(".home-today")).toContainText("In clan missions, pick Clan Tech Vials first and donate 50 this week.");
  await noPageOverflow(page);
});

test("leaders mark a possible snipe day; members see it on War and Home", async ({ page, request }) => {
  const session = await demoSession(request);
  // Day 1 of a war no other test uses (it starts Tuesday 22 June 2027).
  await page.clock.install({ time: new Date("2027-06-22T12:00:00Z") });
  const current = await dashboard(request);
  let role: Member["role"] = "ADMIN";
  await page.route(/\/api\/bank(?:\?|$)/, (route) => route.fulfill({ json: {
    ...current, week: new URL(route.request().url()).searchParams.get("week") ?? current.week, live: true, currentUser: { ...current.currentUser, role },
  } }));
  const start = await request.put("/api/war-days", { headers: { Origin: baseURL }, data: { week: "2027-06-21", days: [1], vials: "donate_all", vialsNote: "" } });
  expect(start.ok(), await start.text()).toBeTruthy();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/war");
  const card = page.locator(".war-clan-days");
  await expect(card.getByText("Saved", { exact: true })).toBeVisible();
  // Fight Days 2 and 3; Day 1 becomes a possible snipe day.
  await card.getByRole("button", { name: "Day 1", exact: true }).click();
  await card.getByRole("button", { name: "Day 2", exact: true }).click();
  await card.getByRole("button", { name: "Day 3", exact: true }).click();
  // A Fight Day isn't offered as a snipe day.
  await expect(card.getByRole("button", { name: "Possible snipe on Day 2" })).toHaveCount(0);
  await card.getByRole("button", { name: "Possible snipe on Day 1" }).click();
  await expect(card.getByRole("link", { name: /Create the snipe on the Snipes page/ })).toBeVisible();
  await noPageOverflow(page);
  await card.getByRole("button", { name: "Save and notify members" }).click();
  await expect(card.getByText("Saved", { exact: true })).toBeVisible();
  await page.reload();
  await expect(card.getByRole("button", { name: "Possible snipe on Day 1" })).toHaveAttribute("aria-pressed", "true");

  // Members: today (Day 1) is a possible snipe day, not a plain hold day.
  role = "MEMBER";
  await page.route(/\/api\/session$/, (route) => route.fulfill({ json: { ...session, user: { ...session.user!, role } } }));
  await page.goto("/war");
  await expect(page.locator(".war-week-now")).toContainText("Possible snipe day: hold your resources unless a snipe is called and you join it.");
  await expect(page.locator(".war-day").first().locator(".war-day-badge")).toHaveText("🎯 Possible snipe");
  await noPageOverflow(page);
  await page.goto("/");
  await expect(page.locator(".home-today")).toContainText("Possible snipe day");
  await expect(page.locator(".home-today .home-badge")).toHaveText("Possible snipe");
  await noPageOverflow(page);
});
