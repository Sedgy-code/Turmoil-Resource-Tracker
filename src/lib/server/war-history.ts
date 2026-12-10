import { warRecord, type WarRecord } from "../low-contributors";
import type { Member } from "../types";
import type { SqlConnection } from "./db";
import { clanJoinDate } from "./ranking";
import { dayStart } from "./spending-order";

const DAY = 86_400_000;

/**
 * Every war on record, newest first, one per war week: a week uploaded in several parts is one war.
 * Save weeks are left out (leadership asked nobody to spend, so saving as asked isn't marked down),
 * and so are records with no scores in them (a clan total only). A war starts on Day 1 (Tuesday).
 */
export async function allWarRecords(connection: SqlConnection): Promise<(WarRecord & { week: string })[]> {
  const rows = await connection.query(`SELECT result.week_start::text AS week, points.member_id, points.game_name, points.points
    FROM war_results result JOIN war_result_points points ON points.result_id = result.id
    WHERE result.kind = 'war' AND result.week_start NOT IN (SELECT war_week FROM clan_war_days WHERE save_week = TRUE)
    ORDER BY result.week_start DESC, result.created_at DESC, points.position`);
  const weeks = new Map<string, [string, number][]>();
  for (const row of rows) {
    const week = String(row.week).slice(0, 10);
    // Lines not matched to a member still count towards the clan's typical score.
    weeks.set(week, [...(weeks.get(week) ?? []), [row.member_id ? String(row.member_id) : `name:${row.game_name}`, Number(row.points)]]);
  }
  return [...weeks].map(([week, lines]) => ({ week, ...warRecord(dayStart(week, 1).getTime(), lines) }))
    .filter((war) => war.scores.length > 0);
}

/**
 * From when each member's wars count. Without a Discord join date, everyone who signed up in the
 * Clan Hub's first few days was already in the clan at launch, so every war counts for them.
 */
export function warsCountFrom(members: Member[]): (member: Member) => number {
  const launch = Math.min(...members.map((member) => Date.parse(member.joinedAt)));
  return (member) => member.discordJoinedAt || Date.parse(member.joinedAt) > launch + 3 * DAY ? Date.parse(clanJoinDate(member)) : -Infinity;
}
