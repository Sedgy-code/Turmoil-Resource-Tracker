import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import type { Member } from "../src/lib/types";
import { initializeSchema, openDatabase, type Database } from "../src/lib/server/db";
import { memberFromRow } from "../src/lib/server/mappers";
import { leadershipDue, leadershipReminderMessage } from "../src/lib/server/reminders";
import { setClanDays, warPlan } from "../src/lib/server/war-days";
import { sendWarPlanDms, warPlanJob } from "../src/lib/server/war-plan-post";

Object.assign(process.env, { NODE_ENV: "test", APP_URL: "https://tracker.example", DISCORD_BOT_TOKEN: "bot", DISCORD_ROLE_ID: "777", DISCORD_WAR_PLAN_CHANNEL_ID: "100000000000000001" });

const LAST = "2026-11-30";
const WEEK = "2026-12-07";
const DAY_1 = new Date("2026-12-08T00:05:00Z");
const DAY_3 = new Date("2026-12-10T00:05:00Z");
const DAY_6 = new Date("2026-12-13T00:05:00Z");
const MONDAY_NOON = new Date("2026-12-07T12:00:00Z");

async function withDatabase(work: (db: Database, admin: Member) => Promise<void>) {
  const db = await openDatabase({ localPath: "memory://" });
  try { await initializeSchema(db); await work(db, await addMember(db, "leader", "ADMIN")); } finally { await db.close(); }
}
async function addMember(db: Database, username: string, role: Member["role"] = "MEMBER", active = true): Promise<Member> {
  const rows = await db.query("INSERT INTO app_members (id,discord_id,username,role,active) VALUES ($1,$2,$3,$4,$5) RETURNING *", [randomUUID(), String(Math.floor(Math.random() * 1e15)), username, role, active]);
  return memberFromRow(rows[0]);
}
function fakeDiscord() {
  const calls: { method: string; url: string; body: Record<string, unknown> }[] = [];
  const fetcher = (async (url: string | URL, init?: RequestInit) => {
    calls.push({ method: init?.method ?? "GET", url: String(url), body: init?.body ? JSON.parse(String(init.body)) : {} });
    return Response.json({ id: `m${calls.length}` });
  }) as typeof fetch;
  return { fetcher, calls, embeds: () => calls.filter((call) => call.method === "POST" && Array.isArray(call.body.embeds)) };
}
const description = (call: { body: Record<string, unknown> }) => (call.body.embeds as { description: string }[])[0].description;

test("Day 1 with no vials plan: last war's choice and amount carry over (not its note), marked same as last week", async () => {
  await withDatabase(async (db, admin) => {
    await setClanDays(admin, { week: LAST, days: [1], vials: "donate_amount", vialsAmount: 50, vialsNote: "old note" }, db);
    await setClanDays(admin, { week: WEEK, days: [2, 3] }, db);
    const discord = fakeDiscord();
    const result = await warPlanJob({ db, fetcher: discord.fetcher, now: DAY_1 });
    assert.equal(result.carried, true);
    const plan = await warPlan(db, WEEK);
    assert.deepEqual({ vials: plan.vials, amount: plan.vialsAmount, note: plan.vialsNote, source: plan.vialsSource },
      { vials: "donate_amount", amount: 50, note: "", source: "last_week" });
    assert.equal(discord.embeds().length, 1);
    assert.match(description(discord.embeds()[0]), /🧪 \*\*Vials: Donate 50 each\*\* \(same as last week\)/);
    // The job's own posting never pings, and an unchanged plan isn't sent again.
    await warPlanJob({ db, fetcher: discord.fetcher, now: new Date("2026-12-08T12:05:00Z") });
    assert.equal(discord.calls.length, 1);
  });
});

test("nothing to carry: Donate all with no marker, and days not picked yet say hold", async () => {
  await withDatabase(async (db) => {
    const discord = fakeDiscord();
    await warPlanJob({ db, fetcher: discord.fetcher, now: DAY_1 });
    const plan = await warPlan(db, WEEK);
    assert.equal(plan.vials, "donate_all");
    assert.equal(plan.vialsSource, "default");
    const text = description(discord.embeds()[0]);
    assert.match(text, /Fight Days: not picked yet/);
    assert.doesNotMatch(text, /same as last week/);
  });
});

test("an owed ping goes out at the job's next run on Days 1–5, never from Day 6", async () => {
  await withDatabase(async (db, admin) => {
    await setClanDays(admin, { week: WEEK, days: [2, 3], vials: "donate_all" }, db);
    const discord = fakeDiscord();
    await warPlanJob({ db, fetcher: discord.fetcher, now: DAY_1 });
    await db.query("UPDATE war_plan_posts SET ping_owed = TRUE");
    assert.equal((await warPlanJob({ db, fetcher: discord.fetcher, now: DAY_3 })).pinged, true);
    assert.match(String(discord.calls.at(-1)!.body.content), /^🔔 @everyone The war plan changed\./);
    await db.query("UPDATE war_plan_posts SET ping_owed = TRUE");
    const before = discord.calls.length;
    assert.equal((await warPlanJob({ db, fetcher: discord.fetcher, now: DAY_6 })).pinged, false);
    assert.equal(discord.calls.length, before);
  });
});

test("the job does nothing for the war under way at go-live, or while #war-plan is a placeholder", async () => {
  await withDatabase(async (db) => {
    const discord = fakeDiscord();
    await warPlanJob({ db, fetcher: discord.fetcher, now: new Date("2026-12-01T00:05:00Z") });
    assert.equal(discord.calls.length, 0);
    assert.equal((await warPlan(db, LAST)).vials, null);
    const channel = process.env.DISCORD_WAR_PLAN_CHANNEL_ID;
    process.env.DISCORD_WAR_PLAN_CHANNEL_ID = "placeholder";
    try {
      await warPlanJob({ db, fetcher: discord.fetcher, now: DAY_1 });
      assert.equal(discord.calls.length, 0);
    } finally { process.env.DISCORD_WAR_PLAN_CHANNEL_ID = channel; }
  });
});

test("Monday noon: each active leader gets a DM while the next war's plan isn't complete", async () => {
  await withDatabase(async (db, admin) => {
    await addMember(db, "second leader", "ADMIN");
    await addMember(db, "former leader", "ADMIN", false);
    await addMember(db, "member");
    await setClanDays(admin, { week: WEEK, days: [2, 3] }, db);
    const discord = fakeDiscord();
    assert.deepEqual(await sendWarPlanDms({ db, fetcher: discord.fetcher, now: MONDAY_NOON }), { sent: 2, notSent: 0 });
    const messages = discord.calls.filter((call) => /channels\/m\d+\/messages$/.test(call.url));
    assert.equal(messages.length, 2);
    assert.match(String(messages[0].body.content), /^⚔️ This war's plan isn't set yet\. Day 1 starts <t:1796688000:R> \(Tuesday 00:00 UTC\)\./);
    assert.deepEqual(messages[0].body.allowed_mentions, { parse: [] });
    // Complete: nobody is messaged.
    await setClanDays(admin, { week: WEEK, days: [2, 3], vials: "hold" }, db);
    const quiet = fakeDiscord();
    assert.deepEqual(await sendWarPlanDms({ db, fetcher: quiet.fetcher, now: MONDAY_NOON }), { sent: 0, notSent: 0 });
    assert.equal(quiet.calls.length, 0);
  });
});

test("the Monday leadership reminder asks for the whole war plan, Fight Days and vials", async () => {
  await withDatabase(async (db, admin) => {
    const monday = new Date("2026-12-07T10:00:00Z");
    await setClanDays(admin, { week: WEEK, days: [2, 3] }, db);
    const due = await leadershipDue(db, monday, ["clanDays"]);
    assert.deepEqual(due.tasks, ["clanDays"]);
    assert.equal(leadershipReminderMessage({ ...due, votes: [0, 5, 4, 0, 0] }, "https://x"), [
      "📌 **Leadership reminder**",
      "",
      "🗓️ **War plan for the next war**: pick the Fight Days (or Save week) and the vials plan before Day 1 starts (Tuesday 00:00 UTC) → https://x/war",
      "Members voted for: Day 2 (5), Day 3 (4).",
    ].join("\n"));
    await setClanDays(admin, { week: WEEK, days: [2, 3], vials: "donate_all" }, db);
    assert.deepEqual((await leadershipDue(db, monday, ["clanDays"])).tasks, []);
  });
});

test("leaders' Home: setting the war plan comes first and says what's missing", async () => {
  const { leaderTodo } = await import("../src/lib/server/leader");
  await withDatabase(async (db, admin) => {
    const sunday = new Date("2026-12-06T12:00:00Z");
    assert.deepEqual((await leaderTodo(admin, db, sunday)).clanDays, { nextWar: true, voters: 0, missing: "both" });
    await setClanDays(admin, { week: WEEK, days: [2, 3] }, db);
    assert.deepEqual((await leaderTodo(admin, db, sunday)).clanDays, { nextWar: true, voters: 0, missing: "vials" });
    await setClanDays(admin, { week: WEEK, days: [], vials: "donate_all" }, db);
    assert.deepEqual((await leaderTodo(admin, db, sunday)).clanDays, { nextWar: true, voters: 0, missing: "days" });
    await setClanDays(admin, { week: WEEK, days: [2], vials: "donate_all" }, db);
    assert.equal((await leaderTodo(admin, db, sunday)).clanDays, null);
    // The war under way at go-live only ever needed its days.
    await setClanDays(admin, { week: LAST, days: [1] }, db);
    assert.equal((await leaderTodo(admin, db, new Date("2026-12-03T12:00:00Z"))).clanDays, null);
  });
});

test("Day 6: the vials upload is asked for until one is made on Sunday, and never in a Hold week", async () => {
  const { leaderTodo } = await import("../src/lib/server/leader");
  await withDatabase(async (db, admin) => {
    const race = "2026-12-07";
    const sunday = new Date("2026-12-13T12:00:00Z");
    const upload = (at: string) => db.query("INSERT INTO war_results (id, week_start, label, created_by, kind, created_at) VALUES ($1, $2, '', $3, 'vials', $4)", [randomUUID(), race, admin.id, at]);
    await upload("2026-12-12T20:00:00Z");
    assert.notEqual((await leaderTodo(admin, db, sunday)).vials, null);
    assert.deepEqual((await leadershipDue(db, new Date("2026-12-13T10:00:00Z"), ["vials"])).tasks, ["vials"]);
    await upload("2026-12-13T09:00:00Z");
    assert.equal((await leaderTodo(admin, db, sunday)).vials, null);
    assert.deepEqual((await leadershipDue(db, new Date("2026-12-13T10:00:00Z"), ["vials"])).tasks, []);
    await db.query("DELETE FROM war_results");
    await setClanDays(admin, { week: race, days: [2], vials: "hold" }, db);
    assert.equal((await leaderTodo(admin, db, sunday)).vials, null);
    assert.deepEqual((await leadershipDue(db, new Date("2026-12-13T10:00:00Z"), ["vials"])).tasks, []);
  });
});
