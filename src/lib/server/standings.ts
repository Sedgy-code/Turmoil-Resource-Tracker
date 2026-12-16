import { currentWeek, RESOURCE_FIELDS, type ResourceValues } from "../resources";
import type { Member, ResourceChange, StandingRow, StandingsResponse } from "../types";
import { warBoost } from "../war";
import { database, type Database, type SqlConnection } from "./db";
import { hoardingData, versionEntry, warValue } from "./hoarding";
import { strikeCounts } from "./leadership";
import { getSettings } from "./settings";
import { reportCounts } from "./spend-reports";
import { activeMember } from "./spending-order";
import { hasBlackMark, saveWeeks, weekBreakdown } from "./war-days";

const DAY = 24 * 60 * 60 * 1000;

interface Point { at: number; value: number; resources: ResourceValues }

/** Each resource that went up or down between two saves, biggest change first. Vials are left out: they have their own plan. */
export function resourceChanges(before: ResourceValues, after: ResourceValues): ResourceChange[] {
  return RESOURCE_FIELDS.map(({ key }) => key).filter((key) => key !== "potions")
    .map((key) => ({ key, amount: Math.round((after[key] ?? 0) - (before[key] ?? 0)) }))
    .filter((item) => item.amount !== 0)
    .sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount));
}
/** A drop of at least this share of the pile counts as spending (the same as the leaders' page). */
const SPEND_THRESHOLD = 0.05;
/** How long after a save week ends its "spent in the save week" flag stays up. */
const SAVE_WEEK_SHOWN = 14 * DAY;

/**
 * The clan's Standings, for every member: who carries the clan in wars, who's hoarding, who needs
 * to step up, the week's gain or loss, spending in a save week, strikes and black marks. It's the
 * leaders' Player Resource Management without their private notes and rules.
 */
export async function standingsReport(actor: Member, db?: Database, now = new Date()): Promise<StandingsResponse> {
  const connection = db ?? await database();
  await activeMember(connection, actor.id);
  return standingsData(connection, now);
}

/** The standings without the member check: for the weekly warning messages. */
export async function standingsData(connection: SqlConnection, now = new Date()): Promise<StandingsResponse> {
  const report = await hoardingData(connection, now);
  const settings = await getSettings(undefined, connection);
  const boost = warBoost(settings.warTech, null);

  // Every save, as war points over time.
  const history = new Map<string, Point[]>();
  for (const row of await connection.query("SELECT * FROM bank_versions ORDER BY member_id, updated_at, id")) {
    const entry = versionEntry(row);
    const id = String(row.member_id);
    history.set(id, [...(history.get(id) ?? []), { at: new Date(entry.updatedAt).getTime(), value: warValue(entry, settings.warRates, boost), resources: entry.resources }]);
  }
  const lastBefore = (points: Point[], time: number) => [...points].reverse().find((point) => point.at < time) ?? null;
  const lastIn = (points: Point[], from: number, to: number) => [...points].reverse().find((point) => point.at >= from && point.at < to) ?? null;

  // This week (from Monday 00:00 UTC) against last week's last save.
  const weekStart = Date.parse(`${currentWeek(now)}T00:00:00Z`);

  // The latest save week whose war has started and ended no more than two weeks ago. Its Day 1 is
  // the Tuesday after its Monday; Day 7 ends a week later.
  const saveWeek = [...await saveWeeks(connection)].sort().reverse().find((week) => {
    const start = Date.parse(`${week}T00:00:00Z`) + DAY;
    return start <= now.getTime() && start + 7 * DAY + SAVE_WEEK_SHOWN > now.getTime();
  }) ?? null;
  const saveStart = saveWeek ? Date.parse(`${saveWeek}T00:00:00Z`) + DAY : 0;

  // Black marks: every war with daily uploads.
  const blackMarks = new Map<string, number>();
  const wardayWeeks = await connection.query("SELECT DISTINCT week_start::text AS week FROM war_results WHERE kind = 'warday'");
  for (const { week } of wardayWeeks) {
    const breakdown = await weekBreakdown(connection, String(week).slice(0, 10));
    for (const row of breakdown.rows) {
      if (row.memberId && hasBlackMark(row, breakdown.clanDays)) blackMarks.set(row.memberId, (blackMarks.get(row.memberId) ?? 0) + 1);
    }
  }
  const strikes = await strikeCounts(connection);
  const reports = await reportCounts(connection, now);

  const rows: StandingRow[] = report.rows.map((row) => {
    const points = history.get(row.member.id) ?? [];
    const lastWeek = lastBefore(points, weekStart);
    const thisWeek = lastIn(points, weekStart, Infinity);
    let saveWeekSpent: number | null = null;
    let saveWeekItems: ResourceChange[] = [];
    if (saveWeek) {
      const before = lastBefore(points, saveStart);
      const after = lastIn(points, saveStart, saveStart + 7 * DAY);
      if (before && after && before.value > 0 && after.value < before.value * (1 - SPEND_THRESHOLD)) {
        saveWeekSpent = before.value - after.value;
        saveWeekItems = resourceChanges(before.resources, after.resources).filter((item) => item.amount < 0);
      }
    }
    return {
      member: row.member,
      level: row.level,
      low: row.low !== null,
      lowContributions: row.low?.lowContributions ?? false,
      war: row.war,
      weekChange: lastWeek && thisWeek ? thisWeek.value - lastWeek.value : null,
      weekItems: lastWeek && thisWeek ? resourceChanges(lastWeek.resources, thisWeek.resources) : [],
      weekPercent: lastWeek && thisWeek && lastWeek.value > 0 ? Math.round(((thisWeek.value - lastWeek.value) / lastWeek.value) * 100) : null,
      saveWeekSpent,
      saveWeekItems,
      strikes: strikes.get(row.member.id) ?? 0,
      blackMarks: blackMarks.get(row.member.id) ?? 0,
      outOfTurn: reports.get(row.member.id)?.order ?? 0,
      earlyNoAsk: reports.get(row.member.id)?.early ?? 0,
      recentReports: reports.get(row.member.id)?.recent ?? 0,
      recentOutOfTurn: reports.get(row.member.id)?.recentOrder ?? 0,
      recentEarlyNoAsk: reports.get(row.member.id)?.recentEarly ?? 0,
    };
  });
  // Best war score first; members without wars yet at the end.
  rows.sort((a, b) => (b.war.score ?? -1) - (a.war.score ?? -1) || a.member.username.localeCompare(b.member.username));
  return { rows, saveWeek, measuredWars: report.measuredWars, generatedAt: now.toISOString() };
}
