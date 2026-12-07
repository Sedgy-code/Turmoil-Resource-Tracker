import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import type { Member } from "../src/lib/types";
import { initializeSchema, openDatabase, type Database } from "../src/lib/server/db";
import { memberFromRow } from "../src/lib/server/mappers";
import { getWarPlan, retryWarPlanPost, saveWarPlan } from "../src/lib/server/war-plan-post";

process.env.DISCORD_BOT_TOKEN = "bot";
process.env.DISCORD_ROLE_ID = "777";
process.env.DISCORD_WAR_PLAN_CHANNEL_ID = "100000000000000001";

const WEEK = "2026-12-07";
const BEFORE_WAR = new Date("2026-12-05T12:00:00Z");
const DAY_2 = new Date("2026-12-09T12:00:00Z");
const DAY_6 = new Date("2026-12-13T12:00:00Z");

async function withDatabase(work: (db: Database) => Promise<void>) {
  const db = await openDatabase({ localPath: "memory://" });
  try { await initializeSchema(db); await work(db); } finally { await db.close(); }
}
async function addMember(db: Database, username: string, role: Member["role"] = "MEMBER"): Promise<Member> {
  const rows = await db.query("INSERT INTO app_members (id,discord_id,username,role) VALUES ($1,$2,$3,$4) RETURNING *", [randomUUID(), randomUUID(), username, role]);
  return memberFromRow(rows[0]);
}

/** A pretend Discord: records each call; `down` makes every call fail, `deleted` makes edits find nothing. */
function fakeDiscord() {
  const calls: { method: string; url: string; body: Record<string, unknown> }[] = [];
  const state = { down: false, deleted: false, next: 1 };
  const fetcher = (async (url: string | URL, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    calls.push({ method, url: String(url), body: init?.body ? JSON.parse(String(init.body)) : {} });
    if (state.down) return new Response(JSON.stringify({ message: "Service unavailable" }), { status: 503 });
    if (method === "PATCH" && state.deleted) return new Response(JSON.stringify({ message: "Unknown Message", code: 10008 }), { status: 404 });
    return Response.json({ id: `m${state.next++}` });
  }) as typeof fetch;
  const posts = () => calls.filter((call) => call.method === "POST");
  const pings = () => posts().filter((call) => String(call.body.content ?? "").startsWith("🔔"));
  const edits = () => calls.filter((call) => call.method === "PATCH");
  return { fetcher, calls, state, posts, pings, edits };
}

const DAYS_2_3 = { week: WEEK, days: [2, 3], vials: "donate_all" as const };

test("the first complete plan before Day 1 posts once in #war-plan and pings @everyone with it", async () => {
  await withDatabase(async (db) => {
    const admin = await addMember(db, "leader", "ADMIN");
    const discord = fakeDiscord();
    const saved = await saveWarPlan(admin, DAYS_2_3, { db, fetcher: discord.fetcher, now: BEFORE_WAR });
    assert.deepEqual(saved.post, { updated: true, pingOwed: false });
    assert.equal(discord.posts().length, 1);
    assert.match(discord.posts()[0].url, /channels\/100000000000000001\/messages$/);
    // Ryan (2026-12-07): each new war plan pings @everyone.
    assert.equal(discord.posts()[0].body.content, "@everyone");
    assert.deepEqual(discord.posts()[0].body.allowed_mentions, { parse: ["everyone"] });
    // A change before Day 1 edits the same post, still without a ping, and keeps its @everyone line.
    await saveWarPlan(admin, { ...DAYS_2_3, days: [2, 4] }, { db, fetcher: discord.fetcher, now: BEFORE_WAR });
    assert.equal(discord.edits().length, 1);
    assert.match(discord.edits()[0].url, /messages\/m1$/);
    assert.equal("content" in discord.edits()[0].body, false);
    assert.equal(discord.posts().length, 1);
    assert.equal(discord.pings().length, 0);
  });
});

test("a change during Days 1–5 edits the post and pings @everyone once", async () => {
  await withDatabase(async (db) => {
    const admin = await addMember(db, "leader", "ADMIN");
    const discord = fakeDiscord();
    await saveWarPlan(admin, DAYS_2_3, { db, fetcher: discord.fetcher, now: BEFORE_WAR });
    const changed = await saveWarPlan(admin, { ...DAYS_2_3, days: [2, 4] }, { db, fetcher: discord.fetcher, now: DAY_2 });
    assert.deepEqual(changed.post, { updated: true, pingOwed: false });
    assert.equal(discord.pings().length, 1);
    const ping = discord.pings()[0].body;
    assert.equal(ping.content, "🔔 @everyone The war plan changed. Fight Days: Day 2 and Day 4. Vials: Donate all. See the plan above.");
    assert.deepEqual(ping.allowed_mentions, { parse: ["everyone"] });
    assert.deepEqual(ping.message_reference, { message_id: "m1", fail_if_not_exists: false });
    // The same save again (a double tap, or a second leader) changes nothing: no edit, no ping.
    await saveWarPlan(admin, { ...DAYS_2_3, days: [2, 4] }, { db, fetcher: discord.fetcher, now: DAY_2 });
    assert.equal(discord.pings().length, 1);
    assert.equal(discord.edits().length, 1);
    // A note-only change edits silently; a new vials amount pings (members must act on it).
    await saveWarPlan(admin, { ...DAYS_2_3, days: [2, 4], vialsNote: "Aim for 50" }, { db, fetcher: discord.fetcher, now: DAY_2 });
    assert.equal(discord.edits().length, 2);
    assert.equal(discord.pings().length, 1);
    await saveWarPlan(admin, { ...DAYS_2_3, days: [2, 4], vials: "donate_amount", vialsAmount: 50 }, { db, fetcher: discord.fetcher, now: DAY_2 });
    assert.equal(discord.pings().length, 2);
  });
});

test("a post deleted by hand is posted again and its new id kept", async () => {
  await withDatabase(async (db) => {
    const admin = await addMember(db, "leader", "ADMIN");
    const discord = fakeDiscord();
    await saveWarPlan(admin, DAYS_2_3, { db, fetcher: discord.fetcher, now: BEFORE_WAR });
    discord.state.deleted = true;
    await saveWarPlan(admin, { ...DAYS_2_3, days: [3] }, { db, fetcher: discord.fetcher, now: BEFORE_WAR });
    assert.equal(discord.posts().length, 2);
    // Posting it again isn't a new plan: no second @everyone.
    assert.deepEqual([discord.posts()[1].body.content, discord.posts()[1].body.allowed_mentions], ["", { parse: [] }]);
    discord.state.deleted = false;
    await saveWarPlan(admin, { ...DAYS_2_3, days: [3, 5] }, { db, fetcher: discord.fetcher, now: BEFORE_WAR });
    assert.match(discord.edits().at(-1)!.url, /messages\/m2$/);
  });
});

test("Discord down: the plan still saves, the ping is owed, and Try again sends it", async () => {
  await withDatabase(async (db) => {
    const admin = await addMember(db, "leader", "ADMIN");
    const discord = fakeDiscord();
    await saveWarPlan(admin, DAYS_2_3, { db, fetcher: discord.fetcher, now: BEFORE_WAR });
    discord.state.down = true;
    const saved = await saveWarPlan(admin, { ...DAYS_2_3, days: [1, 2] }, { db, fetcher: discord.fetcher, now: DAY_2 });
    assert.deepEqual(saved.days, [1, 2]);
    assert.deepEqual(saved.post, { updated: false, pingOwed: true });
    assert.deepEqual((await getWarPlan(admin, WEEK, { db, now: DAY_2 })).post, { updated: false, pingOwed: true });
    discord.state.down = false;
    const retried = await retryWarPlanPost(admin, WEEK, { db, fetcher: discord.fetcher, now: DAY_2 });
    assert.deepEqual(retried.post, { updated: true, pingOwed: false });
    assert.equal(discord.pings().length, 1);
    assert.match(String(discord.pings()[0].body.content), /Fight Days: Day 1 and Day 2\./);
    // Nothing more owed: leaders see nothing to fix.
    assert.equal((await getWarPlan(admin, WEEK, { db, now: DAY_2 })).post, undefined);
  });
});

test("the edit works but the ping fails: the ping is still owed, and members never get two", async () => {
  await withDatabase(async (db) => {
    const admin = await addMember(db, "leader", "ADMIN");
    const discord = fakeDiscord();
    await saveWarPlan(admin, DAYS_2_3, { db, fetcher: discord.fetcher, now: BEFORE_WAR });
    const failPings = (async (url: string | URL, init?: RequestInit) => init?.method === "POST"
      ? new Response("{}", { status: 500 }) : discord.fetcher(url, init)) as typeof fetch;
    const saved = await saveWarPlan(admin, { ...DAYS_2_3, days: [3] }, { db, fetcher: failPings, now: DAY_2 });
    assert.deepEqual(saved.post, { updated: true, pingOwed: true });
    await retryWarPlanPost(admin, WEEK, { db, fetcher: discord.fetcher, now: DAY_2 });
    await retryWarPlanPost(admin, WEEK, { db, fetcher: discord.fetcher, now: DAY_2 });
    assert.equal(discord.pings().length, 1);
  });
});

test("no change ping for the next war's plan on Day 6 (its new post pings once), or for wars before #war-plan started", async () => {
  await withDatabase(async (db) => {
    const admin = await addMember(db, "leader", "ADMIN");
    const member = await addMember(db, "member");
    const discord = fakeDiscord();
    // Day 6: this war is locked on the page; a save for the next war posts its own post (with @everyone) and changes edit it silently.
    await saveWarPlan(admin, { ...DAYS_2_3, week: "2026-12-14" }, { db, fetcher: discord.fetcher, now: DAY_6 });
    await saveWarPlan(admin, { ...DAYS_2_3, week: "2026-12-14", days: [1] }, { db, fetcher: discord.fetcher, now: DAY_6 });
    assert.equal(discord.pings().length, 0);
    // The war under way when this went live gets no post at all.
    const old = await saveWarPlan(admin, { ...DAYS_2_3, week: "2026-11-30" }, { db, fetcher: discord.fetcher, now: new Date("2026-12-03T12:00:00Z") });
    assert.equal(old.post, null);
    assert.equal(discord.calls.filter((call) => /m3|2026-11-30/.test(call.url)).length, 0);
    assert.equal(discord.posts().length, 1);
    // Only leaders can save or retry.
    await assert.rejects(saveWarPlan(member, DAYS_2_3, { db, fetcher: discord.fetcher, now: BEFORE_WAR }));
    await assert.rejects(retryWarPlanPost(member, WEEK, { db, fetcher: discord.fetcher, now: BEFORE_WAR }));
  });
});

test("a plan first posted during the war pings @everyone once, not twice", async () => {
  await withDatabase(async (db) => {
    const admin = await addMember(db, "leader", "ADMIN");
    const discord = fakeDiscord();
    await saveWarPlan(admin, DAYS_2_3, { db, fetcher: discord.fetcher, now: DAY_2 });
    assert.equal(discord.posts().length, 1);
    assert.equal(discord.posts()[0].body.content, "@everyone");
    assert.equal(discord.pings().length, 0);
  });
});
