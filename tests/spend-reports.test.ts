import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import type { Member, StandingRow } from "../src/lib/types";
import { watchReasons } from "../src/lib/standings";
import { initializeSchema, openDatabase, type Database } from "../src/lib/server/db";
import { memberFromRow } from "../src/lib/server/mappers";
import { addSpendReport, removeSpendReport, reportableDays } from "../src/lib/server/spend-reports";
import { getSpendingOrder } from "../src/lib/server/spending-order";
import { standingsReport } from "../src/lib/server/standings";
import { setClanDays } from "../src/lib/server/war-days";
import { watchMessage } from "../src/lib/server/watch-messages";
import { useTestRates } from "./legacy-rates";

// Wednesday 2026-10-14 is Day 2 of the war that started Tuesday 2026-10-13 (its Monday is 2026-10-12).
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

test("only Fight Days of this war so far can be reported, per line", () => {
  // Fight Days 1, 2 and 3 on Day 2: Skills Day 1, Mounts Day 2; Pets' Day 3 hasn't come yet.
  assert.deepEqual(reportableDays([3, 1, 2], 2), { skills: [1], pets: [], mounts: [2] });
  assert.deepEqual(reportableDays([1, 2, 3, 4, 5], 7), { skills: [1], pets: [3, 5], mounts: [2, 4] });
});

test("leaders report out of turn or early spending; everyone sees it", async () => {
  await withDatabase(async (db) => {
    const leader = await addMember(db, "Leader", "ADMIN");
    const barterio = await addMember(db, "Barterio");
    const member = await addMember(db, "Member");
    await setClanDays(leader, { week: WEEK, days: [1, 2, 3] }, db);

    await addSpendReport(leader, { memberId: barterio.id, day: 1, resource: "skills", reason: "order" }, db, NOW);
    // The same report twice counts once.
    await addSpendReport(leader, { memberId: barterio.id, day: 1, resource: "skills", reason: "order" }, db, NOW);
    const reports = await addSpendReport(leader, { memberId: barterio.id, day: 2, resource: "mounts", reason: "early" }, db, NOW);
    assert.equal(reports.length, 2);
    assert.equal(reports[0].reportedBy, "Leader");

    // Members can't report, and only this war's Fight Days for that line count.
    await assert.rejects(addSpendReport(member, { memberId: barterio.id, day: 1, resource: "skills", reason: "order" }, db, NOW));
    await assert.rejects(addSpendReport(leader, { memberId: barterio.id, day: 3, resource: "pets", reason: "order" }, db, NOW), /Fight Day/);
    await assert.rejects(addSpendReport(leader, { memberId: barterio.id, day: 2, resource: "skills", reason: "order" }, db, NOW), /Fight Day/);

    // Every member sees them on the Spending Order; only leaders get the report form's days.
    const seen = await getSpendingOrder(member, db, NOW);
    assert.equal(seen.reports.length, 2);
    assert.equal(seen.reportDays, undefined);
    assert.deepEqual((await getSpendingOrder(leader, db, NOW)).reportDays, { skills: [1], pets: [], mounts: [2] });

    // And on Standings, with two reports in the last 4 wars putting them on the warning.
    const standings = await standingsReport(member, db, NOW);
    const row = standings.rows.find((item) => item.member.username === "Barterio")!;
    assert.equal(row.outOfTurn, 1);
    assert.equal(row.earlyNoAsk, 1);
    assert.equal(row.recentReports, 2);
    assert.equal(row.recentOutOfTurn, 1);
    assert.equal(row.recentEarlyNoAsk, 1);
    assert.ok(watchReasons(row).includes("spending"));
    assert.equal(standings.rows.find((item) => item.member.username === "Member")!.recentReports, 0);

    // A leader can take a report back.
    const left = await removeSpendReport(leader, reports[0].id, db, NOW);
    assert.equal(left.length, 1);
  });
});

test("reports older than the last 4 wars still show but don't warn", async () => {
  await withDatabase(async (db) => {
    const leader = await addMember(db, "Leader", "ADMIN");
    const old = await addMember(db, "Old");
    for (const week of ["2026-09-07", "2026-09-14"]) {
      await db.query("INSERT INTO spend_reports (id, war_week, war_day, resource, member_id, reason, reported_by) VALUES ($1,$2,1,'skills',$3,'order',$4)", [randomUUID(), week, old.id, leader.id]);
    }
    const row = (await standingsReport(old, db, NOW)).rows.find((item) => item.member.id === old.id)!;
    assert.equal(row.outOfTurn, 2);
    assert.equal(row.recentReports, 0);
    assert.equal(row.recentOutOfTurn, 0);
    assert.deepEqual(watchReasons(row), []);
  });
});

test("one report isn't enough for a warning; two are, and the message says why", () => {
  const row = (recentReports: number) => ({ low: false, level: "ok", recentReports }) as StandingRow;
  assert.deepEqual(watchReasons(row(1)), []);
  assert.deepEqual(watchReasons(row(2)), ["spending"]);
  const text = watchMessage(["spending"], "x");
  assert.match(text, /out of turn or early without asking/);
  assert.match(text, /Spending Order/);
  assert.doesNotMatch(text, /Hoarding/);
});
