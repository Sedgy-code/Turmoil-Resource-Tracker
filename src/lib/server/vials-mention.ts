import { currentWeek, shiftWeek } from "../resources";
import { awayWeeksFrom } from "../streak";
import { WAR_PLAN_FROM } from "../war-plan";
import { database, type Database, type SqlConnection } from "./db";
import { botSend, remindersChannel } from "./discord-channels";
import { iso, memberFromRow } from "./mappers";
import { clanJoinDate } from "./ranking";
import { botToken } from "./spending-order";
import { warPlan } from "./war-days";
import { vialsMentionText } from "./war-plan-post";

const DAY = 86_400_000;
/** Discord messages are capped at 2,000 characters: 40 mentions per message. */
const MENTIONS_PER_POST = 40;

/**
 * Monday 12:00 UTC: members the race that just ended (Monday to Monday, the week before today) shows
 * with no vials. Null (skip the week) unless that race had a Hub vials plan that wasn't Hold all
 * donations, this week's plan isn't Hold all donations, and its newest upload was made on Sunday (UTC),
 * the race's last day: each upload is a running total, so an earlier one could name members who
 * donated after it. Only active members in the upload with 0, not away at any time during the race
 * or now, who joined before the race started. Members missing from the upload are never named.
 */
export async function vialsNonDonors(connection: SqlConnection, now: Date): Promise<{ discordId: string }[] | null> {
  const thisWeek = currentWeek(now);
  const race = shiftWeek(thisWeek, -1);
  if (race < WAR_PLAN_FROM) return null;
  const plan = await warPlan(connection, race);
  if (plan.vials === null || plan.vials === "hold") return null;
  if ((await warPlan(connection, thisWeek)).vials === "hold") return null;
  const raceStart = Date.parse(`${race}T00:00:00Z`);
  const uploads = await connection.query("SELECT id, created_at FROM war_results WHERE kind = 'vials' AND week_start = $1 ORDER BY created_at DESC LIMIT 1", [race]);
  if (!uploads.length || Date.parse(iso(uploads[0].created_at)!) < raceStart + 6 * DAY) return null;
  const zero = await connection.query(`SELECT m.*, SUM(p.points) AS vials FROM war_result_points p JOIN app_members m ON m.id = p.member_id
    WHERE p.result_id = $1 AND m.active = TRUE GROUP BY m.id HAVING SUM(p.points) = 0`, [uploads[0].id]);
  const names: { discordId: string; name: string }[] = [];
  for (const row of zero) {
    const member = memberFromRow(row);
    if (member.holidayUntil || Date.parse(clanJoinDate(member)) >= raceStart) continue;
    const holidays = await connection.query("SELECT kind, detail, created_at FROM member_events WHERE member_id = $1 AND kind IN ('holiday', 'holiday-ended')", [member.id]);
    if (awayWeeksFrom(holidays.map((event) => ({ kind: String(event.kind), detail: String(event.detail ?? ""), at: iso(event.created_at)! }))).includes(race)) continue;
    if (/^\d+$/.test(member.discordId)) names.push({ discordId: member.discordId, name: member.username });
  }
  return names.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" })).map(({ discordId }) => ({ discordId }));
}

/** Posts the weekly vials mention in #reminders, mentioning only those members. */
export async function sendVialsMention(dependencies: { db?: Database; fetcher?: typeof fetch; now?: Date } = {}): Promise<{ posted: boolean; members: number }> {
  const token = botToken();
  const channel = remindersChannel();
  if (!token || !channel) return { posted: false, members: 0 };
  const connection = dependencies.db ?? await database();
  const now = dependencies.now ?? new Date();
  const members = await vialsNonDonors(connection, now);
  if (!members?.length) return { posted: false, members: 0 };
  const thisWeek = await warPlan(connection, currentWeek(now));
  for (let start = 0; start < members.length; start += MENTIONS_PER_POST) {
    const ids = members.slice(start, start + MENTIONS_PER_POST).map((member) => member.discordId);
    await botSend(channel, {
      content: vialsMentionText(ids.map((id) => `<@${id}>`), thisWeek.vials ? thisWeek : null),
      // Only the named members: never @everyone, @here or roles.
      allowed_mentions: { parse: [], users: ids },
    }, token, dependencies.fetcher ?? fetch);
  }
  return { posted: true, members: members.length };
}
