import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import type { Member } from "../src/lib/types";
import { initializeSchema, openDatabase, type Database } from "../src/lib/server/db";
import { ApiError } from "../src/lib/server/errors";
import { memberFromRow } from "../src/lib/server/mappers";
import { leaderTodo } from "../src/lib/server/leader";
import { leadershipDue } from "../src/lib/server/reminders";
import { getClanDays, setClanDays, warDayReport } from "../src/lib/server/war-days";
import { getVotes, setVote } from "../src/lib/server/war-votes";
import { saveWarResult } from "../src/lib/server/war-results";
import { warWeekOf } from "../src/lib/war-calendar";

/** The Fight Days part of a plan (the vials plan has its own tests in war-plan.test.ts). */
const plainPlan = ({ week, days, saveWeek }: { week: string; days: number[]; saveWeek: boolean }) => ({ week, days, saveWeek });
const apiFailure = (code: string) => (error: unknown) => error instanceof ApiError && error.code === code;
const WEEK = "2026-10-12";
const DURING_WAR = new Date("2026-10-15T12:00:00Z");

async function withDatabase(work: (db: Database) => Promise<void>) {
  const db = await openDatabase({ localPath: "memory://" });
  try { await initializeSchema(db); await work(db); } finally { await db.close(); }
}
async function addMember(db: Database, username: string, role: Member["role"] = "MEMBER"): Promise<Member> {
  const rows = await db.query("INSERT INTO app_members (id,discord_id,username,role) VALUES ($1,$2,$3,$4) RETURNING *", [randomUUID(), randomUUID(), username, role]);
  return memberFromRow(rows[0]);
}
const day = (admin: Member, warDay: number, rows: { member: Member | null; name?: string; points: number }[], db: Database) =>
  saveWarResult(admin, {
    kind: "warday", warDay, week: WEEK, label: "", clanTotal: null, images: [],
    rows: rows.map((row) => ({ gameName: row.name ?? row.member!.username, memberId: row.member?.id ?? null, points: row.points })),
  }, db);

test("the war a daily upload belongs to is the one that started on the Tuesday", () => {
  assert.equal(warWeekOf(DURING_WAR), WEEK);
});

test("every member can see the clan days; only admins pick them", async () => {
  await withDatabase(async (db) => {
    const admin = await addMember(db, "leader", "ADMIN");
    const member = await addMember(db, "member");
    assert.deepEqual(plainPlan(await getClanDays(member, WEEK, db)), { week: WEEK, days: [], saveWeek: false });
    await assert.rejects(setClanDays(member, { week: WEEK, days: [1] }, db), apiFailure("ADMIN_REQUIRED"));
    assert.deepEqual(plainPlan(await setClanDays(admin, { week: WEEK, days: [3, 1, 3] }, db)), { week: WEEK, days: [1, 3], saveWeek: false });
    assert.deepEqual((await getClanDays(member, WEEK, db)).days, [1, 3]);
    assert.deepEqual((await setClanDays(admin, { week: WEEK, days: [] }, db)).days, []);
  });
});

test("a save week has no clan days, closes the vote, and counts as decided", async () => {
  await withDatabase(async (db) => {
    const admin = await addMember(db, "leader", "ADMIN");
    const member = await addMember(db, "member");
    await setClanDays(admin, { week: WEEK, days: [1, 3] }, db);
    // Leadership expects to lose: a save week clears the clan days, and only admins can pick it.
    await assert.rejects(setClanDays(member, { week: WEEK, days: [], saveWeek: true }, db), apiFailure("ADMIN_REQUIRED"));
    assert.deepEqual(plainPlan(await setClanDays(admin, { week: WEEK, days: [1, 3], saveWeek: true }, db)), { week: WEEK, days: [], saveWeek: true });
    assert.deepEqual(plainPlan(await getClanDays(member, WEEK, db)), { week: WEEK, days: [], saveWeek: true });
    // The war is decided: no "pick the clan days" job for leaders, and no reminder about it.
    assert.equal((await leaderTodo(admin, db, DURING_WAR)).clanDays, null);
    assert.deepEqual((await leadershipDue(db, DURING_WAR, ["clanDays"])).tasks, []);
    // The daily report says so too.
    assert.deepEqual([(await warDayReport(member, WEEK, db)).saveWeek, (await warDayReport(member, WEEK, db)).clanDays], [true, []]);

    // Battle day: members vote for the next war's days until leadership decides; a save week closes the vote.
    const sunday = new Date("2026-10-18T12:00:00Z");
    assert.equal((await getVotes(member, db, sunday)).open, true);
    await setClanDays(admin, { week: "2026-10-19", days: [], saveWeek: true }, db);
    const votes = await getVotes(member, db, sunday);
    assert.deepEqual([votes.open, votes.saveWeek, votes.picked], [false, true, []]);
    await assert.rejects(setVote(member, [1, 3], db, sunday), apiFailure("VOTING_CLOSED"));
    assert.equal((await leaderTodo(admin, db, sunday)).clanDays, null);

    // Picking days ends the save week.
    assert.deepEqual(plainPlan(await setClanDays(admin, { week: WEEK, days: [2] }, db)), { week: WEEK, days: [2], saveWeek: false });
  });
});

test("one upload per war day, and it must say which day", async () => {
  await withDatabase(async (db) => {
    const admin = await addMember(db, "leader", "ADMIN");
    await assert.rejects(saveWarResult(admin, { kind: "warday", week: WEEK, label: "", clanTotal: 5, rows: [], images: [] }, db), apiFailure("INVALID_WAR_DAY"));
    const saved = await day(admin, 1, [{ member: admin, points: 10 }], db);
    assert.equal(saved.warDay, 1);
    await assert.rejects(day(admin, 1, [{ member: admin, points: 20 }], db), apiFailure("WAR_DAY_TAKEN"));
  });
});

test("points on clan days count; too much on other days earns a black mark", async () => {
  await withDatabase(async (db) => {
    const admin = await addMember(db, "leader", "ADMIN");
    const loyal = await addMember(db, "loyal");
    const offday = await addMember(db, "offday");
    const slip = await addMember(db, "slip");
    const idle = await addMember(db, "idle");
    await setClanDays(admin, { week: WEEK, days: [1, 3] }, db);
    await day(admin, 1, [{ member: loyal, points: 100 }, { member: offday, points: 50 }, { member: slip, points: 95 }, { member: null, name: "Guest", points: 7 }], db);
    await day(admin, 2, [{ member: offday, points: 50 }, { member: slip, points: 5 }], db);
    await day(admin, 3, [{ member: loyal, points: 100 }], db);
    const report = await warDayReport(idle, WEEK, db, DURING_WAR);
    assert.deepEqual(report.clanDays, [1, 3]);
    assert.deepEqual(report.uploads.map((upload) => upload.warDay), [1, 2, 3]);
    assert.deepEqual(report.weeks, [WEEK]);
    const row = (name: string) => report.rows.find((item) => (item.member?.username ?? item.name) === name)!;
    assert.deepEqual([row("loyal").onClanDays, row("loyal").otherDays, row("loyal").blackMark], [200, 0, false]);
    assert.deepEqual([row("offday").onClanDays, row("offday").otherDays, row("offday").blackMark], [50, 50, true]);
    // 5 of 100 on another day is within the 10% allowance (auto-forge and the like).
    assert.deepEqual([row("slip").onClanDays, row("slip").otherDays, row("slip").blackMark], [95, 5, false]);
    assert.deepEqual(row("loyal").days, [100, null, 100, null, null]);
    assert.equal(row("Guest").member, null);
    assert.deepEqual(row("idle").days, [null, null, null, null, null], "members who scored nothing are listed too");
  });
});

test("strikes dock the ranking; spending on clan days isn't scored, as the daily screenshots aren't kept", async () => {
  const { contributionRanking, STRIKE_PENALTY, STRIKE_CAP, RANKING_WEIGHTS } = await import("../src/lib/server/ranking");
  const { applyLeadershipAction } = await import("../src/lib/server/leadership");
  await withDatabase(async (db) => {
    const admin = await addMember(db, "leader", "ADMIN");
    const loyal = await addMember(db, "loyal");
    const offday = await addMember(db, "offday");
    await db.query("UPDATE app_members SET joined_at = NOW() - INTERVAL '60 days'");
    await setClanDays(admin, { week: WEEK, days: [1, 3] }, db);
    await day(admin, 1, [{ member: loyal, points: 100 }, { member: offday, points: 10 }], db);
    await day(admin, 2, [{ member: offday, points: 90 }], db);
    let ranking = await contributionRanking(admin, db, DURING_WAR);
    const row = (id: string) => ranking.rows.find(({ member }) => member.id === id)!;
    assert.equal("clanDays" in RANKING_WEIGHTS, false);
    assert.equal("clanDays" in ranking.weights, false);
    // Spending on other days, seen in the daily uploads, no longer costs points by itself.
    assert.equal(row(offday.id).penalty, 0);
    assert.equal(row(offday.id).score, row(loyal.id).score);
    // Leaders give strikes by hand: 5 points off each, up to 15.
    await applyLeadershipAction(admin, offday.id, { action: "strike", reason: "Spent on Day 2" }, db);
    ranking = await contributionRanking(admin, db, DURING_WAR);
    assert.equal(row(offday.id).member.strikes, 1);
    assert.equal(row(offday.id).penalty, STRIKE_PENALTY);
    assert.ok(row(offday.id).rank < row(loyal.id).rank, "a strike ranks lower (nearer the top)");
    for (let index = 0; index < 4; index++) await applyLeadershipAction(admin, offday.id, { action: "strike", reason: "Again" }, db);
    ranking = await contributionRanking(admin, db, DURING_WAR);
    assert.equal(row(offday.id).penalty, STRIKE_CAP);
  });
});

test("possible snipe days: only days that aren't Fight Days, none in a save week", async () => {
  await withDatabase(async (db) => {
    const admin = await addMember(db, "leader", "ADMIN");
    const member = await addMember(db, "member");
    assert.deepEqual((await getClanDays(member, WEEK, db)).snipeDays, []);
    const saved = await setClanDays(admin, { week: WEEK, days: [2, 3], snipeDays: [3, 1, 1] }, db);
    assert.deepEqual([saved.days, saved.snipeDays], [[2, 3], [1]], "a Fight Day can't also be a snipe day");
    assert.deepEqual((await getClanDays(member, WEEK, db)).snipeDays, [1]);
    // Saving without snipe days clears them, as the form always sends the whole plan.
    assert.deepEqual((await setClanDays(admin, { week: WEEK, days: [2, 3] }, db)).snipeDays, []);
    assert.deepEqual((await setClanDays(admin, { week: WEEK, days: [], saveWeek: true, snipeDays: [1] }, db)).snipeDays, []);
  });
});

test("on a possible snipe day, members who checked in to that day's snipe get no black mark", async () => {
  await withDatabase(async (db) => {
    const admin = await addMember(db, "leader", "ADMIN");
    const sniper = await addMember(db, "sniper");
    const spender = await addMember(db, "spender");
    await setClanDays(admin, { week: WEEK, days: [2, 3], snipeDays: [1] }, db);
    // Day 1 is Tue 13 Oct; the snipe starts 30 minutes before its reset.
    const snipe = randomUUID();
    await db.query("INSERT INTO snipe_plans (id,title,starts_at,activities,created_by) VALUES ($1,'Day 1 – Hammers','2026-10-13T23:30:00Z','[\"hammers\"]'::jsonb,$2)", [snipe, admin.id]);
    await db.query("INSERT INTO snipe_attendance (snipe_id,member_id,confirmed_by) VALUES ($1,$2,$2)", [snipe, sniper.id]);
    await day(admin, 1, [{ member: sniper, points: 80 }, { member: spender, points: 80 }], db);
    await day(admin, 2, [{ member: sniper, points: 20 }, { member: spender, points: 20 }], db);
    const report = await warDayReport(admin, WEEK, db, DURING_WAR);
    assert.deepEqual(report.snipeDays, [1]);
    const row = (name: string) => report.rows.find((item) => item.member?.username === name)!;
    assert.deepEqual([row("sniper").onClanDays, row("sniper").otherDays, row("sniper").blackMark], [100, 0, false]);
    assert.deepEqual([row("spender").onClanDays, row("spender").otherDays, row("spender").blackMark], [20, 80, true]);
    assert.deepEqual([row("sniper").snipedDays, row("spender").snipedDays], [[1], []]);
  });
});

test("a checked-in snipe on a day that isn't a possible snipe day still counts as an other day", async () => {
  await withDatabase(async (db) => {
    const admin = await addMember(db, "leader", "ADMIN");
    const sniper = await addMember(db, "sniper");
    await setClanDays(admin, { week: WEEK, days: [2, 3] }, db);
    const snipe = randomUUID();
    await db.query("INSERT INTO snipe_plans (id,title,starts_at,activities,created_by) VALUES ($1,'Day 1 – Hammers','2026-10-13T23:30:00Z','[\"hammers\"]'::jsonb,$2)", [snipe, admin.id]);
    await db.query("INSERT INTO snipe_attendance (snipe_id,member_id,confirmed_by) VALUES ($1,$2,$2)", [snipe, sniper.id]);
    await day(admin, 1, [{ member: sniper, points: 80 }], db);
    const report = await warDayReport(admin, WEEK, db, DURING_WAR);
    assert.deepEqual(report.rows.find((item) => item.member?.username === "sniper")!.otherDays, 80);
  });
});
