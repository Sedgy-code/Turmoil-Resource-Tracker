import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import type { Member } from "../src/lib/types";
import { initializeSchema, openDatabase, type Database } from "../src/lib/server/db";
import { memberFromRow } from "../src/lib/server/mappers";
import { complete, getClanDays, setClanDays, warPlan } from "../src/lib/server/war-days";
import { warPlanSchema } from "../src/lib/server/validation";
import { inPingWindow, WAR_PLAN_FROM } from "../src/lib/war-plan";

const WEEK = "2026-12-07";

async function withDatabase(work: (db: Database) => Promise<void>) {
  const db = await openDatabase({ localPath: "memory://" });
  try { await initializeSchema(db); await work(db); } finally { await db.close(); }
}
async function addMember(db: Database, username: string, role: Member["role"] = "MEMBER"): Promise<Member> {
  const rows = await db.query("INSERT INTO app_members (id,discord_id,username,role) VALUES ($1,$2,$3,$4) RETURNING *", [randomUUID(), randomUUID(), username, role]);
  return memberFromRow(rows[0]);
}

test("the first war plan post is for the war starting Tuesday 8 December 2026", () => {
  assert.equal(WAR_PLAN_FROM, "2026-12-07");
});

test("the ping window is Day 1 00:00 UTC until Day 6 00:00 UTC", () => {
  assert.equal(inPingWindow(WEEK, new Date("2026-12-07T23:59:59Z")), false);
  assert.equal(inPingWindow(WEEK, new Date("2026-12-08T00:00:00Z")), true);
  assert.equal(inPingWindow(WEEK, new Date("2026-12-12T23:59:59Z")), true);
  assert.equal(inPingWindow(WEEK, new Date("2026-12-13T00:00:00Z")), false);
});

test("a war plan keeps the vials plan, its amount and the leaders' note", async () => {
  await withDatabase(async (db) => {
    const admin = await addMember(db, "leader", "ADMIN");
    const member = await addMember(db, "member");
    const empty = await warPlan(db, WEEK);
    assert.deepEqual(empty, { days: [], snipeDays: [], saveWeek: false, vials: null, vialsAmount: null, vialsNote: "", vialsSource: "leaders" });
    assert.equal(complete(empty), false);
    const saved = await setClanDays(admin, { week: WEEK, days: [3, 2], vials: "donate_amount", vialsAmount: 50, vialsNote: "Aim high" }, db);
    assert.deepEqual(saved, { week: WEEK, days: [2, 3], snipeDays: [], saveWeek: false, vials: "donate_amount", vialsAmount: 50, vialsNote: "Aim high", vialsSource: "leaders" });
    assert.deepEqual(await getClanDays(member, WEEK, db), saved);
    assert.equal(complete(saved), true);
    // Days only (the old way of saving) keep the stored vials plan.
    const daysOnly = await setClanDays(admin, { week: WEEK, days: [1] }, db);
    assert.equal(daysOnly.vials, "donate_amount");
    assert.equal(daysOnly.vialsAmount, 50);
    // An amount only goes with Donate X.
    const all = await setClanDays(admin, { week: WEEK, days: [1], vials: "donate_all", vialsAmount: 50 }, db);
    assert.equal(all.vialsAmount, null);
    // Days without vials aren't a complete plan.
    assert.equal(complete({ days: [1], snipeDays: [], saveWeek: false, vials: null, vialsAmount: null, vialsNote: "", vialsSource: "leaders" }), false);
    assert.equal(complete({ days: [], snipeDays: [], saveWeek: true, vials: "hold", vialsAmount: null, vialsNote: "", vialsSource: "leaders" }), true);
  });
});

test("saving a war plan needs the days (or save week) and a vials plan", () => {
  const ok = { week: WEEK, days: [2, 3], vials: "donate_all" };
  assert.equal(warPlanSchema.safeParse(ok).success, true);
  assert.equal(warPlanSchema.safeParse({ week: WEEK, days: [], saveWeek: true, vials: "hold", vialsNote: "" }).success, true);
  assert.equal(warPlanSchema.safeParse({ week: WEEK, days: [2, 3], vials: "donate_amount", vialsAmount: 100000 }).success, true);
  assert.equal(warPlanSchema.safeParse({ ...ok, snipeDays: [1] }).success, true, "a possible snipe day is optional");
  assert.equal(warPlanSchema.safeParse({ ...ok, snipeDays: [6] }).success, false, "snipe days are spending days (1–5)");
  for (const bad of [
    { week: WEEK, days: [2, 3] },
    { week: WEEK, days: [], vials: "donate_all" },
    { week: WEEK, days: [2], vials: "donate_amount" },
    { week: WEEK, days: [2], vials: "donate_amount", vialsAmount: 0 },
    { week: WEEK, days: [2], vials: "donate_amount", vialsAmount: 100001 },
    { week: WEEK, days: [2], vials: "donate_amount", vialsAmount: 1.5 },
    { week: WEEK, days: [2], vials: "donate_all", vialsAmount: 50 },
    { week: WEEK, days: [2], vials: "donate_all", vialsNote: "x".repeat(201) },
    { week: WEEK, days: [2], vials: "donate_all", vialsNote: "two\nlines" },
    { week: WEEK, days: [2], vials: "maybe" },
  ]) assert.equal(warPlanSchema.safeParse(bad).success, false, JSON.stringify(bad));
});
