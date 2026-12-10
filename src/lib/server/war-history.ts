import { warRecord, type WarRecord } from "../low-contributors";
import type { Member } from "../types";
import type { SqlConnection } from "./db";
import { clanJoinDate } from "./ranking";
import { dayStart } from "./spending-order";

const DAY = 86_400_000;

/**
 * Every war result on record, newest first. Save weeks are left out: leadership asked nobody to spend,
 * so saving as asked isn't marked down. A war starts on Day 1 (Tuesday).
 */
export async function allWarRecords(connection: SqlConnection): Promise<WarRecord[]> {
  const rows = await connection.query(`SELECT result.id, result.week_start::text AS week, points.member_id, points.game_name, points.points
    FROM war_results result LEFT JOIN war_result_points points ON points.result_id = result.id
    WHERE result.kind = 'war' AND result.week_start NOT IN (SELECT war_week FROM clan_war_days WHERE save_week = TRUE)
    ORDER BY result.week_start DESC, result.created_at DESC, points.position`);
  const wars = new Map<string, { week: string; lines: [string, number][] }>();
  for (const row of rows) {
    const id = String(row.id);
    const war = wars.get(id) ?? { week: String(row.week).slice(0, 10), lines: [] };
    wars.set(id, war);
    // Lines not matched to a member still count towards the clan's typical score.
    if (row.points !== null) war.lines.push([row.member_id ? String(row.member_id) : `name:${row.game_name}`, Number(row.points)]);
  }
  return [...wars.values()].map((war) => warRecord(dayStart(war.week, 1).getTime(), war.lines));
}

/**
 * From when each member's wars count. Without a Discord join date, everyone who signed up in the
 * Clan Hub's first few days was already in the clan at launch, so every war counts for them.
 */
export function warsCountFrom(members: Member[]): (member: Member) => number {
  const launch = Math.min(...members.map((member) => Date.parse(member.joinedAt)));
  return (member) => member.discordJoinedAt || Date.parse(member.joinedAt) > launch + 3 * DAY ? Date.parse(clanJoinDate(member)) : -Infinity;
}
