import { randomUUID } from "node:crypto";
import { scoringDays, SPEND_RESOURCES } from "../spending-order";
import { REPORT_WARS } from "../standings";
import type { Member, SpendReport, SpendReportReason, SpendResource } from "../types";
import { warDay, warWeekOf } from "../war-calendar";
import { database, type Database, type SqlConnection } from "./db";
import { ApiError } from "./errors";
import { iso, memberFromRow } from "./mappers";
import { activeMember, requireLeader } from "./spending-order";
import { warPlan } from "./war-days";

/*
 * Leaders' reports that a member broke the Spending Order: spent before their turn, or spent early
 * without an approved request. The game doesn't say when in a day someone spent, so leaders report
 * what they saw. Everyone sees the reports, on the Spending Order and on Standings.
 */


const DAY = 24 * 60 * 60 * 1000;

const MEMBER_COLUMNS = ["id", "discord_id", "username", "display_name", "avatar_url", "role", "active", "last_updated_at", "joined_at",
  "badge", "cosmetic_title", "cosmetic_accent", "cosmetic_frame", "never_signed_in", "holiday_until"].map((column) => `m.${column} AS m_${column}`).join(", ");

function reportFromRow(row: Record<string, unknown>): SpendReport {
  return {
    id: String(row.id),
    week: String(row.war_week_text).slice(0, 10),
    day: Number(row.war_day),
    resource: String(row.resource) as SpendResource,
    member: memberFromRow(Object.fromEntries(Object.entries(row).filter(([key]) => key.startsWith("m_")).map(([key, value]) => [key.slice(2), value]))),
    reason: String(row.reason) as SpendReportReason,
    reportedBy: row.reported_by_name ? String(row.reported_by_name) : null,
    reportedAt: iso(row.reported_at) ?? "",
  };
}

/** One war's reports, newest first. */
export async function reportsFor(connection: SqlConnection, week: string): Promise<SpendReport[]> {
  const rows = await connection.query(`SELECT r.*, r.war_week::text AS war_week_text, ${MEMBER_COLUMNS},
      COALESCE(NULLIF(b.display_name, ''), b.username) AS reported_by_name
    FROM spend_reports r JOIN app_members m ON m.id = r.member_id LEFT JOIN app_members b ON b.id = r.reported_by
    WHERE r.war_week = $1 ORDER BY r.reported_at DESC, r.id`, [week]);
  return rows.map(reportFromRow);
}

/** The war that reports are for right now: this war, also on its Days 6 and 7 (spending just ended). */
export function reportWeek(now = new Date()): string {
  return warWeekOf(now);
}

/** The Fight Days of this war that can be reported so far (today included), per line. */
export function reportableDays(clanDays: readonly number[], today: number): Record<SpendResource, number[]> {
  return Object.fromEntries(SPEND_RESOURCES.map((resource) => [resource,
    [...clanDays].sort((a, b) => a - b).filter((day) => day <= today && scoringDays(resource).includes(day))])) as Record<SpendResource, number[]>;
}

export async function reportDaysNow(connection: SqlConnection, now = new Date()): Promise<Record<SpendResource, number[]>> {
  const plan = await warPlan(connection, reportWeek(now));
  return reportableDays(plan.saveWeek ? [] : plan.days, warDay(now).day);
}

/** A leader reports a member for one Fight Day and line of this war. Reporting the same thing twice changes nothing. */
export async function addSpendReport(actor: Member, input: { memberId: string; day: number; resource: SpendResource; reason: SpendReportReason }, db?: Database, now = new Date()): Promise<SpendReport[]> {
  const connection = db ?? await database();
  const leader = await requireLeader(connection, actor.id);
  const week = reportWeek(now);
  if (!(await reportDaysNow(connection, now))[input.resource].includes(input.day)) {
    throw new ApiError(400, "Pick a Fight Day of this war for that line.", "REPORT_BAD_DAY");
  }
  const member = await connection.query("SELECT id FROM app_members WHERE id = $1 AND active = TRUE", [input.memberId]);
  if (!member.length) throw new ApiError(404, "That member isn’t in the clan.", "MEMBER_NOT_FOUND");
  await connection.query(`INSERT INTO spend_reports (id, war_week, war_day, resource, member_id, reason, reported_by, reported_at)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8) ON CONFLICT (war_week, war_day, resource, member_id, reason) DO NOTHING`,
  [randomUUID(), week, input.day, input.resource, input.memberId, input.reason, leader.id, now.toISOString()]);
  return reportsFor(connection, week);
}

/** A leader takes a report back (made by mistake). */
export async function removeSpendReport(actor: Member, id: string, db?: Database, now = new Date()): Promise<SpendReport[]> {
  const connection = db ?? await database();
  await requireLeader(connection, actor.id);
  await connection.query("DELETE FROM spend_reports WHERE id = $1", [id]);
  return reportsFor(connection, reportWeek(now));
}

/** Any member: this war's reports. */
export async function spendReports(actor: Member, db?: Database, now = new Date()): Promise<SpendReport[]> {
  const connection = db ?? await database();
  await activeMember(connection, actor.id);
  return reportsFor(connection, reportWeek(now));
}

/** Per member: reports of each kind in every war, and both kinds in the last REPORT_WARS wars. */
export async function reportCounts(connection: SqlConnection, now = new Date()): Promise<Map<string, { order: number; early: number; recent: number; recentOrder: number; recentEarly: number }>> {
  const since = new Date(Date.parse(`${reportWeek(now)}T00:00:00Z`) - (REPORT_WARS - 1) * 7 * DAY).toISOString().slice(0, 10);
  const counts = new Map<string, { order: number; early: number; recent: number; recentOrder: number; recentEarly: number }>();
  for (const row of await connection.query("SELECT member_id, reason, war_week::text AS week FROM spend_reports")) {
    const id = String(row.member_id);
    const count = counts.get(id) ?? { order: 0, early: 0, recent: 0, recentOrder: 0, recentEarly: 0 };
    if (row.reason === "early") count.early += 1; else count.order += 1;
    if (String(row.week).slice(0, 10) >= since) {
      count.recent += 1;
      if (row.reason === "early") count.recentEarly += 1; else count.recentOrder += 1;
    }
    counts.set(id, count);
  }
  return counts;
}
