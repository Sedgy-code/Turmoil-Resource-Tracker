import { currentWeek } from "../resources";
import { watchReasons, type WatchReason } from "../standings";
import type { Member } from "../types";
import { sendPrivateMessage } from "./auto-strikes";
import { appUrl, isDemo } from "./config";
import { database, type Database } from "./db";
import { LEADERSHIP_CHANNEL_ID } from "./reminders";
import { standingsData } from "./standings";

const DISCORD_API = "https://discord.com/api/v10";

export interface WatchMessagesResult {
  week: string;
  /** Members who got the warning this run. */
  messaged: string[];
  /** Members the bot couldn't message (closed DMs or Discord down). */
  notMessaged: string[];
  posted: boolean;
  skipped?: string;
}

/** The weekly private warning (English, like every Discord post): which list they're on and what to do. */
export function watchMessage(reasons: WatchReason[], link: string): string {
  return [
    "⚠️ **Turmoil leaders are watching**",
    ...(reasons.includes("low") ? ["You're on the clan's **Needs to step up** list: your war scores are well below a typical member's. Score more on the Fight Days."] : []),
    ...(reasons.includes("hoarding") ? ["You're on the clan's **Hoarding** list: you hold a lot and barely use it in wars. Spend it on the Fight Days."] : []),
    ...(reasons.includes("spending") ? ["Leaders reported you more than once in the last 4 wars for spending out of turn or early without asking. Follow the **Spending Order**, and ask before you spend early."] : []),
    `Members who stay on the list may be removed from the clan. See where you stand: ${link}`,
    "If you think this is a mistake, message a leader.",
  ].join("\n");
}

/** The leaders' silent list in the leadership channel. Names only: nobody is pinged. */
export function watchLeadershipMessage(names: string[], notMessaged: string[], base: string): string {
  return [
    "👀 **Weekly warnings sent**",
    `Members on the Needs to step up or Hoarding list, or reported for the Spending Order, got a private warning: ${names.join(", ")}`,
    ...(notMessaged.length ? [`Couldn't send a private message to: ${notMessaged.join(", ")}`] : []),
    `Standings → ${base}/standings`,
  ].join("\n");
}

/**
 * Once a week (Tuesday 00:15 UTC, as Day 1 starts), every member on the Needs to step up or Hoarding
 * list gets a private message from the bot, and leadership gets one silent list. At most one message
 * per member per week, even if this runs again.
 */
export async function sendWatchMessages(dependencies: {
  db?: Database; fetcher?: typeof fetch; now?: Date; token?: string;
  /** For tests: who is flagged, instead of working it out from the standings. */
  flagged?: { member: Member; reasons: WatchReason[] }[];
} = {}): Promise<WatchMessagesResult> {
  const connection = dependencies.db ?? await database();
  const now = dependencies.now ?? new Date();
  const week = currentWeek(now);
  const result: WatchMessagesResult = { week, messaged: [], notMessaged: [], posted: false };
  const token = dependencies.token ?? process.env.DISCORD_BOT_TOKEN;
  if (!token || isDemo()) return { ...result, skipped: "No Discord bot, or demo mode." };
  const flagged = dependencies.flagged ?? (await standingsData(connection, now)).rows
    .map((row) => ({ member: row.member, reasons: watchReasons(row) }))
    .filter(({ reasons }) => reasons.length > 0);
  if (!flagged.length) return result;

  const fetcher = dependencies.fetcher ?? fetch;
  const base = appUrl();
  for (const { member, reasons } of flagged) {
    // Claim this week's message first, so a second run never sends it again.
    const claimed = await connection.query("INSERT INTO watch_messages (member_id, week) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING member_id", [member.id, week]);
    if (!claimed.length) continue;
    if (await sendPrivateMessage(member.discordId, watchMessage(reasons, `${base}/standings`), fetcher, token)) result.messaged.push(member.username);
    else result.notMessaged.push(member.username);
  }
  if (!result.messaged.length && !result.notMessaged.length) return result;
  const channel = process.env.DISCORD_LEADERSHIP_CHANNEL_ID || LEADERSHIP_CHANNEL_ID;
  const posted = await fetcher(`${DISCORD_API}/channels/${channel}/messages`, {
    method: "POST",
    headers: { Authorization: `Bot ${token}`, "Content-Type": "application/json" },
    // No pings (names only), no link previews (4), silent (4096).
    body: JSON.stringify({ content: watchLeadershipMessage([...result.messaged, ...result.notMessaged], result.notMessaged, base), allowed_mentions: { parse: [] }, flags: 4 | 4096 }),
  }).catch(() => null);
  result.posted = !!posted?.ok;
  return result;
}
