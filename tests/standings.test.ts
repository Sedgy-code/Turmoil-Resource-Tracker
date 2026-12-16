import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import type { Member, StandingRow } from "../src/lib/types";
import { byResource, changeTone, typicalGains, watchReasons, worstFirst } from "../src/lib/standings";
import { initializeSchema, openDatabase, type Database } from "../src/lib/server/db";
import { memberFromRow } from "../src/lib/server/mappers";
import { setClanDays } from "../src/lib/server/war-days";
import { saveWarResult } from "../src/lib/server/war-results";
import { standingsReport } from "../src/lib/server/standings";
import { useTestRates } from "./legacy-rates";

// A Wednesday during the war that started on Tuesday 2026-10-13 (its Monday is 2026-10-12).
const NOW = new Date("2026-10-14T12:00:00Z");
const WEEK = "2026-10-12";

async function withDatabase(work: (db: Database) => Promise<void>) {
  const db = await openDatabase({ localPath: "memory://" });
  try { await initializeSchema(db); await useTestRates(db); await work(db); } finally { await db.close(); }
}

async function addMember(db: Database, username: string, role: Member["role"] = "MEMBER"): Promise<Member> {
  const rows = await db.query("INSERT INTO app_members (id,discord_id,username,role) VALUES ($1,$2,$3,$4) RETURNING *", [randomUUID(), randomUUID(), username, role]);
  return memberFromRow(rows[0]);
}

/** A save of `hammers` (2 war points each at the low estimate) at a set time. */
async function saveAt(db: Database, member: Member, hammers: number, at: string) {
  const resources = JSON.stringify({ hammers });
  await db.query(`INSERT INTO bank_versions (id,member_id,resources,summoning_costs,planning_details,notes,updated_at,updated_by)
    VALUES ($1,$2,$3::jsonb,'{}'::jsonb,'{}'::jsonb,'',$4,$2)`, [randomUUID(), member.id, resources, at]);
  await db.query(`INSERT INTO member_banks (member_id,resources,summoning_costs,planning_details,notes,updated_at,updated_by)
    VALUES ($1,$2::jsonb,'{}'::jsonb,'{}'::jsonb,'',$3,$1)
    ON CONFLICT (member_id) DO UPDATE SET resources=EXCLUDED.resources, updated_at=EXCLUDED.updated_at`, [member.id, resources, at]);
}

test("every member can see the standings, without the leaders' private notes", async () => {
  await withDatabase(async (db) => {
    const admin = await addMember(db, "Leader", "ADMIN");
    const member = await addMember(db, "Member");
    await db.query("INSERT INTO member_admin_notes (member_id, note, updated_by) VALUES ($1, 'secret', $2)", [member.id, admin.id]);
    const report = await standingsReport(member, db, NOW);
    assert.equal(report.rows.length, 2);
    assert.ok(!JSON.stringify(report).includes("secret"));
    for (const row of report.rows) assert.ok(!("note" in row));
  });
});

test("the week's net gain or loss compares this week's save with last week's", async () => {
  await withDatabase(async (db) => {
    const spender = await addMember(db, "Spender");
    const saver = await addMember(db, "Saver");
    const quiet = await addMember(db, "Quiet");
    await saveAt(db, spender, 1000, "2026-10-08T10:00:00Z");
    await saveAt(db, spender, 900, "2026-10-10T10:00:00Z");
    await saveAt(db, spender, 600, "2026-10-13T10:00:00Z");
    await saveAt(db, saver, 500, "2026-10-09T10:00:00Z");
    await saveAt(db, saver, 800, "2026-10-14T08:00:00Z");
    await saveAt(db, quiet, 500, "2026-10-09T10:00:00Z");
    const report = await standingsReport(quiet, db, NOW);
    const row = (name: string) => report.rows.find(({ member }) => member.username === name)!;
    // Last week's last save (900) against this week's latest (600): 300 hammers, 600 war points.
    assert.equal(row("Spender").weekChange, -600);
    // Which resources changed, and how much: 300 hammers spent; their pile shrank by a third.
    assert.deepEqual(row("Spender").weekItems, [{ key: "hammers", amount: -300 }]);
    assert.equal(row("Spender").weekPercent, -33);
    assert.equal(row("Saver").weekChange, 600);
    // Not saved this week yet: nothing to compare.
    assert.equal(row("Quiet").weekChange, null);
  });
});

test("spending during a save week is flagged; holding or growing isn't", async () => {
  await withDatabase(async (db) => {
    const admin = await addMember(db, "Leader", "ADMIN");
    const spender = await addMember(db, "Spender");
    const holder = await addMember(db, "Holder");
    await setClanDays(admin, { week: WEEK, days: [], saveWeek: true }, db);
    await saveAt(db, spender, 1000, "2026-10-12T10:00:00Z");
    await saveAt(db, spender, 700, "2026-10-14T10:00:00Z");
    await saveAt(db, holder, 1000, "2026-10-12T10:00:00Z");
    await saveAt(db, holder, 1100, "2026-10-14T10:00:00Z");
    const later = new Date("2026-10-15T12:00:00Z");
    const report = await standingsReport(holder, db, later);
    assert.equal(report.saveWeek, WEEK);
    const row = (name: string) => report.rows.find(({ member }) => member.username === name)!;
    assert.equal(row("Spender").saveWeekSpent, 600);
    assert.deepEqual(row("Spender").saveWeekItems, [{ key: "hammers", amount: -300 }]);
    assert.equal(row("Holder").saveWeekSpent, null);
    // Long after the save week, the flag is gone.
    const old = await standingsReport(holder, db, new Date("2026-11-20T12:00:00Z"));
    assert.equal(old.saveWeek, null);
    assert.ok(old.rows.every((item) => item.saveWeekSpent === null));
  });
});

test("strikes and black marks are public", async () => {
  await withDatabase(async (db) => {
    const admin = await addMember(db, "Leader", "ADMIN");
    const offDay = await addMember(db, "OffDay");
    const good = await addMember(db, "Good");
    await db.query("INSERT INTO member_strikes (id, member_id, reason, created_at, created_by) VALUES ($1,$2,'late',NOW(),$3)", [randomUUID(), offDay.id, admin.id]);
    await db.query("INSERT INTO member_strikes (id, member_id, reason, created_at, created_by, removed_at, removed_by) VALUES ($1,$2,'old',NOW(),$3,NOW(),$3)", [randomUUID(), offDay.id, admin.id]);
    await setClanDays(admin, { week: WEEK, days: [3] }, db);
    const upload = (warDay: number, rows: [Member, number][]) => saveWarResult(admin, {
      kind: "warday", warDay, week: WEEK, label: "", clanTotal: null, images: [],
      rows: rows.map(([member, points]) => ({ gameName: member.username, memberId: member.id, points })),
    }, db);
    await upload(1, [[offDay, 500]]);
    await upload(3, [[offDay, 100], [good, 600]]);
    const report = await standingsReport(good, db, new Date("2026-10-20T12:00:00Z"));
    const row = (name: string) => report.rows.find(({ member }) => member.username === name)!;
    assert.equal(row("OffDay").strikes, 1);
    assert.equal(row("OffDay").blackMarks, 1);
    assert.equal(row("Good").strikes, 0);
    assert.equal(row("Good").blackMarks, 0);
  });
});

test("low contributors and hoarders get a warning on Home; everyone else doesn't", () => {
  const row = (low: boolean, level: StandingRow["level"]) => ({ low, level }) as StandingRow;
  assert.deepEqual(watchReasons(row(true, "ok")), ["low"]);
  assert.deepEqual(watchReasons(row(false, "high")), ["hoarding"]);
  assert.deepEqual(watchReasons(row(true, "high")), ["low", "hoarding"]);
  // Keep an eye on (not yet hoarding) and good savers aren't warned.
  assert.deepEqual(watchReasons(row(false, "watch")), []);
  assert.deepEqual(watchReasons(row(false, "saver")), []);
  assert.deepEqual(watchReasons(undefined), []);
});

test("gains well below the clan's typical gain of that resource are small (amber)", () => {
  const rows: Pick<StandingRow, "weekItems">[] = [100, 200, 300, 400].map((amount) => ({ weekItems: [{ key: "hammers", amount }, { key: "skillTickets", amount: 5 }] }));
  rows.push({ weekItems: [{ key: "mountKeys", amount: 3 }, { key: "hammers", amount: -50 }] });
  const typical = typicalGains(rows);
  assert.equal(typical.get("hammers"), 250);
  assert.equal(typical.has("mountKeys"), false); // too few members gained some to say what's typical
  assert.equal(changeTone({ key: "hammers", amount: 100 }, typical), "small");
  assert.equal(changeTone({ key: "hammers", amount: 200 }, typical), "up");
  assert.equal(changeTone({ key: "hammers", amount: -10 }, typical), "down");
  assert.equal(changeTone({ key: "mountKeys", amount: 1 }, typical), "up");
});

test("the Standings list puts the worst first: save week spenders at the top", () => {
  const row = (username: string, score: number | null, extra: Partial<StandingRow> = {}) => ({
    member: { username } as Member, war: { score } as StandingRow["war"], low: false, level: "ok", saveWeekSpent: null,
    recentReports: 0, blackMarks: 0, strikes: 0, ...extra,
  }) as StandingRow;
  const order = worstFirst([
    row("Star", 1.8),
    row("New", null),
    row("Low", 0.3, { low: true }),
    row("SmallSpend", 1.2, { saveWeekSpent: 100 }),
    row("Hoarder", 0.9, { level: "high", strikes: 1 }),
    row("BigSpend", 1.5, { saveWeekSpent: 900 }),
    row("Middle", 1.0),
  ]).map((item) => item.member.username);
  assert.deepEqual(order, ["BigSpend", "SmallSpend", "Hoarder", "Low", "Middle", "Star", "New"]);
});

test("Standings can be sorted by one resource: who used the most, or gained the most", () => {
  const row = (username: string, hammers: number | null) => ({
    member: { username } as Member, weekChange: hammers === null ? null : 0,
    weekItems: hammers ? [{ key: "hammers", amount: hammers }] : [],
  }) as StandingRow;
  const rows = [row("Gainer", 500), row("Unsaved", null), row("Spender", -900), row("Same", 0), row("Small", -10)];
  assert.deepEqual(byResource(rows, "hammers", "used").map((item) => item.member.username), ["Spender", "Small", "Same", "Gainer", "Unsaved"]);
  assert.deepEqual(byResource(rows, "hammers", "gained").map((item) => item.member.username), ["Gainer", "Same", "Small", "Spender", "Unsaved"]);
});
