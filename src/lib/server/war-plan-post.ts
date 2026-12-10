import { createHash } from "node:crypto";
import { nextWarWeek, warDay, warWeekOf } from "../war-calendar";
import { inPingWindow, WAR_PLAN_FROM } from "../war-plan";
import type { ClanDaysResponse, Member } from "../types";
import { appUrl } from "./config";
import { database, type Database, type SqlConnection } from "./db";
import { sendPrivateMessage } from "./auto-strikes";
import { botEdit, botSend, warPlanChannel } from "./discord-channels";
import { requireAdmin } from "./leadership";
import { botToken, dayStart, SPENDING_CHANNEL_ID } from "./spending-order";
import { complete, getClanDays, saveClanDays, warPlan, type WarPlan, type WarPlanInput } from "./war-days";

/*
 * The #war-plan post: one per war, in English (the server's translation bot does the rest), edited in
 * place as leadership changes the plan. The texts are the ones Ryan approved (design, Appendix A).
 */

/** The Hub's gold, as on the #spending-order posts. */
const EMBED_COLOR = 0xe6bd59;

/** What to spend on each Fight Day. */
export const SPEND_ON_DAY: Record<number, string> = {
  1: "hammers and skill tickets",
  2: "summon and merge mounts",
  3: "hammers, eggs and pets (skill tickets are Day 1 only)",
  4: "summon and merge mounts",
  5: "hammers, eggs and pets",
};

const short = (date: Date, parts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", ...parts }).format(date);
/** "Wed 9 Dec" */
const dayDate = (date: Date) => short(date, { weekday: "short", day: "numeric", month: "short" });

/** "Tue 8 – Mon 14 Dec", or "Tue 29 Dec – Mon 4 Jan" across months: Day 1 to Day 7. */
export function warSpan(week: string): string {
  const from = dayStart(week, 1);
  const to = dayStart(week, 7);
  return from.getUTCMonth() === to.getUTCMonth()
    ? `${short(from, { weekday: "short", day: "numeric" })} – ${dayDate(to)}`
    : `${dayDate(from)} – ${dayDate(to)}`;
}

/** "Day 2", "Day 2 and Day 3", "Day 1, Day 2 and Day 4". */
export function dayList(days: number[]): string {
  const names = days.map((day) => `Day ${day}`);
  return names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : names[0] ?? "";
}

/** "Donate all", "Donate 50 each" or "Hold all donations". */
export function vialsName(plan: Pick<WarPlan, "vials" | "vialsAmount">): string {
  if (plan.vials === "hold") return "Hold all donations";
  if (plan.vials === "donate_amount") return `Donate ${(plan.vialsAmount ?? 0).toLocaleString("en-US")} each`;
  return "Donate all";
}

/** A leaders' note as written, on one line, without pinging anyone. */
function plainNote(note: string): string {
  return note.replace(/\s+/g, " ").trim().replace(/@/g, "@​");
}

function vialsBlock(plan: WarPlan): string[] {
  const same = plan.vialsSource === "last_week" ? " (same as last week)" : "";
  const how = plan.vials === "hold" ? "Keep your vials this week. Don't donate them yet."
    : plan.vials === "donate_amount" ? `Put Clan Tech Vials first in clan missions and donate ${(plan.vialsAmount ?? 0).toLocaleString("en-US")} vials this week.`
      : "Put Clan Tech Vials first in clan missions and donate them all.";
  const note = plainNote(plan.vialsNote);
  return [`🧪 **Vials: ${vialsName(plan)}**${same}`, how, ...(note ? [`📝 ${note}`] : [])];
}

export interface WarPlanMessage {
  content: string;
  embeds: { color: number; title: string; description: string; footer: { text: string } }[];
  components: { type: 1; components: { type: 2; style: 5; label: string; url: string }[] }[];
  allowed_mentions: { parse: never[] };
}

/** The post as Discord's API takes it. It pings nobody by itself: a war's first post adds the @everyone line (newPlanPing). */
export function warPlanPost(week: string, plan: WarPlan, hub: string): WarPlanMessage {
  const blocks: string[][] = [];
  if (plan.saveWeek) {
    blocks.push(["Nobody spends this war. Forge upgrades, Hammers and Tech upgrades are still fine. Keep everything else for the next war."]);
  } else if (!plan.days.length) {
    blocks.push(["🗓️ **Fight Days: not picked yet**", "Hold your resources. This post updates when leadership picks the days."]);
  } else {
    blocks.push([
      `🗓️ **Fight Days: ${dayList(plan.days)}**`,
      ...plan.days.map((day) => `• Day ${day} (${dayDate(dayStart(week, day))}): ${SPEND_ON_DAY[day]}`),
      "Spend only on Fight Days. Hold everything on other days.",
    ]);
  }
  if (!plan.saveWeek && plan.snipeDays.length) {
    blocks.push([`🎯 **Possible snipe: ${dayList(plan.snipeDays)}**`, "Hold your resources that day unless a snipe is called and you join it."]);
  }
  blocks.push(vialsBlock(plan));
  if (!plan.saveWeek && plan.days.length) blocks.push([`📋 Each Fight Day's spending order goes up in <#${SPENDING_CHANNEL_ID}> the day before.`]);
  return {
    content: "",
    embeds: [{
      color: EMBED_COLOR,
      title: `${plan.saveWeek ? "🛡️ Save week" : "⚔️ War plan"} · ${warSpan(week)}`,
      description: blocks.map((lines) => lines.join("\n")).join("\n\n"),
      footer: { text: "The Turmoil Way" },
    }],
    components: [{ type: 1, components: [{ type: 2, style: 5, label: "Open the war plan", url: `${hub}/war` }] }],
    allowed_mentions: { parse: [] },
  };
}

/** What was sent, so an unchanged plan never edits the post or pings. */
export function planHash(message: unknown): string {
  return createHash("sha256").update(JSON.stringify(message)).digest("hex");
}

/** Ryan (2026-12-07): each new war plan pings @everyone. Added to a war's first post only, so a re-post or an edit never pings again. */
export function newPlanPing(body: WarPlanMessage) {
  return { ...body, content: "@everyone", allowed_mentions: { parse: ["everyone" as const] } };
}

/** The post as an edit: without its content, so the first post's @everyone line stays as it was. */
function asEdit(body: WarPlanMessage) {
  const { content: _content, ...rest } = body;
  return rest;
}

/** The one ping for a change members must act on: a reply to the post, mentioning @everyone. */
export function changePingText(plan: WarPlan): string {
  const days = plan.saveWeek ? "This war is now a save week." : plan.days.length ? `Fight Days: ${dayList(plan.days)}.` : "Fight Days: not picked yet.";
  const snipe = !plan.saveWeek && plan.snipeDays.length ? ` Possible snipe: ${dayList(plan.snipeDays)}.` : "";
  return `🔔 @everyone The war plan changed. ${days}${snipe} Vials: ${vialsName(plan)}. See the plan above.`;
}

/** Monday 12:00 UTC, to each leader, when the next war's plan isn't complete. */
export function leaderDmText(day1: Date, hub: string): string {
  return [
    `⚔️ This war's plan isn't set yet. Day 1 starts <t:${Math.floor(day1.getTime() / 1000)}:R> (Tuesday 00:00 UTC).`,
    `Please pick the Fight Days (or Save week) and the vials plan: ${hub}/war`,
    "If nobody does, the vials plan stays the same as last week.",
  ].join("\n");
}

/** Mondays in #reminders: members whose Sunday screenshot showed no vials. `thisWeek` is null when not set yet. */
export function vialsMentionText(mentions: string[], thisWeek: Pick<WarPlan, "vials" | "vialsAmount"> | null): string {
  const ask = thisWeek?.vials
    ? `This week's plan is ${vialsName(thisWeek)}: please put Clan Tech Vials first in clan missions.`
    : "Please put Clan Tech Vials first in clan missions.";
  return ["🧪 **Clan Tech Vials**", mentions.join(" "), `Sunday's screenshot showed no vials from you in last week's race. ${ask}`].join("\n");
}

/* ---------------------------------------------------------------------------------------------
 * Keeping the post in sync. One row per war in war_plan_posts: the message, a hash of what was last
 * sent, and whether members are still owed a ping. A Discord failure never undoes a leader's save:
 * the response says #war-plan wasn't updated, and the job (or the leader's Try again) catches up.
 * ------------------------------------------------------------------------------------------- */

const DAY = 86_400_000;
/** A run that claimed the post but never finished (it crashed) lets another try after this long. */
const CLAIM_MS = 60_000;

export interface PostState { updated: boolean; pingOwed: boolean }
interface SyncOptions { token: string; fetcher: typeof fetch; now: Date; ping?: boolean; create?: boolean }

/** A change members must act on: the Fight Days (or save week), the possible snipe days or the vials plan. A note alone isn't one. */
export function pingWorthy(before: WarPlan, after: WarPlan): boolean {
  return before.days.join(",") !== after.days.join(",") || before.snipeDays.join(",") !== after.snipeDays.join(",") || before.saveWeek !== after.saveWeek
    || before.vials !== after.vials || before.vialsAmount !== after.vialsAmount;
}

/** Whether #war-plan has anything to do with this war: from WAR_PLAN_FROM, until its Day 7 ends, with the channel set. */
function postChannel(week: string, now: Date): string | null {
  if (week < WAR_PLAN_FROM || now.getTime() >= dayStart(week, 8).getTime()) return null;
  return warPlanChannel();
}

async function postRow(connection: SqlConnection, week: string) {
  const rows = await connection.query("SELECT message_id, content_hash, ping_owed, posted_at FROM war_plan_posts WHERE war_week = $1", [week]);
  return rows[0] ? { messageId: String(rows[0].message_id ?? ""), hash: String(rows[0].content_hash ?? ""), pingOwed: rows[0].ping_owed === true, posted: rows[0].posted_at != null } : null;
}

/**
 * Posts the war's message, unless another run is posting it right now. Returns its id, or null.
 * The war's first post pings @everyone, which also covers any change ping owed so far.
 */
async function postNew(connection: SqlConnection, week: string, channel: string, body: WarPlanMessage, hash: string, options: SyncOptions, first: boolean): Promise<string | null> {
  const now = options.now.toISOString();
  const claimed = await connection.query(`INSERT INTO war_plan_posts (war_week, channel_id, claimed_at) VALUES ($1, $2, $3)
    ON CONFLICT (war_week) DO UPDATE SET claimed_at = EXCLUDED.claimed_at, channel_id = EXCLUDED.channel_id
    WHERE war_plan_posts.message_id = '' AND (war_plan_posts.claimed_at IS NULL OR war_plan_posts.claimed_at < $4)
    RETURNING war_week`, [week, channel, now, new Date(options.now.getTime() - CLAIM_MS).toISOString()]);
  if (!claimed.length) return null;
  try {
    const { id } = await botSend(channel, first ? newPlanPing(body) : body, options.token, options.fetcher);
    await connection.query(`UPDATE war_plan_posts SET message_id = $2, content_hash = $3, posted_at = $4, updated_at = $4, claimed_at = NULL${first ? ", ping_owed = FALSE" : ""} WHERE war_week = $1`, [week, id, hash, now]);
    return id;
  } catch (error) {
    await connection.query("UPDATE war_plan_posts SET claimed_at = NULL WHERE war_week = $1", [week]);
    throw error;
  }
}

/**
 * Makes the war's #war-plan post match its plan: posts it the first time the plan is complete (or
 * when `create`, the job on Days 1–5), edits it when it changed, and posts it again if it was
 * deleted. With `ping`, members are owed one ping for this change, sent as a reply once the post is
 * current, only while the war is on Days 1–5. Null when #war-plan has nothing to do with this war.
 */
export async function syncWarPlanPost(connection: SqlConnection, week: string, options: SyncOptions): Promise<PostState | null> {
  const channel = postChannel(week, options.now);
  if (!channel) return null;
  if (options.ping && inPingWindow(week, options.now)) {
    await connection.query(`INSERT INTO war_plan_posts (war_week, channel_id, ping_owed) VALUES ($1, $2, TRUE)
      ON CONFLICT (war_week) DO UPDATE SET ping_owed = TRUE`, [week, channel]);
  }
  const plan = await warPlan(connection, week);
  const body = warPlanPost(week, plan, appUrl());
  const hash = planHash(body);
  let row = await postRow(connection, week);
  let messageId = row?.messageId ?? "";
  let updated = false;
  try {
    if (messageId) {
      if (row!.hash !== hash) {
        if (await botEdit(channel, messageId, asEdit(body), options.token, options.fetcher) === "gone") {
          // Deleted by hand: post it again.
          await connection.query("UPDATE war_plan_posts SET message_id = '', content_hash = '' WHERE war_week = $1 AND message_id = $2", [week, messageId]);
          messageId = await postNew(connection, week, channel, body, hash, options, false) ?? "";
        } else {
          await connection.query("UPDATE war_plan_posts SET content_hash = $2, updated_at = $3 WHERE war_week = $1", [week, hash, options.now.toISOString()]);
        }
      }
      updated = !!messageId;
    } else if (options.create || complete(plan)) {
      // Never posted before: a new plan, so it pings @everyone.
      messageId = await postNew(connection, week, channel, body, hash, options, !row?.posted) ?? "";
      updated = !!messageId;
    } else {
      return row?.pingOwed ? { updated: false, pingOwed: true } : null;
    }
  } catch (error) {
    console.error("#war-plan post:", error);
  }
  row = await postRow(connection, week);
  if (!row?.pingOwed) return { updated, pingOwed: false };
  if (!inPingWindow(week, options.now)) {
    // Day 6 has started: a late ping would only confuse.
    await connection.query("UPDATE war_plan_posts SET ping_owed = FALSE WHERE war_week = $1", [week]);
    return { updated, pingOwed: false };
  }
  if (!updated) return { updated, pingOwed: true };
  return { updated, pingOwed: !(await sendPing(connection, week, channel, messageId, plan, options)) };
}

/** The owed ping, at most once: the flag is taken first, and put back if Discord doesn't take it. */
async function sendPing(connection: SqlConnection, week: string, channel: string, messageId: string, plan: WarPlan, options: SyncOptions): Promise<boolean> {
  const taken = await connection.query("UPDATE war_plan_posts SET ping_owed = FALSE WHERE war_week = $1 AND ping_owed = TRUE RETURNING war_week", [week]);
  if (!taken.length) return true;
  try {
    await botSend(channel, {
      content: changePingText(plan),
      message_reference: { message_id: messageId, fail_if_not_exists: false },
      // @everyone (Ryan, 2026-12-07), never @here or anyone else.
      allowed_mentions: { parse: ["everyone"] },
    }, options.token, options.fetcher);
    return true;
  } catch (error) {
    console.error("#war-plan ping:", error);
    await connection.query("UPDATE war_plan_posts SET ping_owed = TRUE WHERE war_week = $1", [week]);
    return false;
  }
}

/** For leaders on War → This Week: #war-plan is behind, or members are still owed a ping. Null when all is well. */
export async function warPlanPostState(connection: SqlConnection, week: string, now: Date): Promise<PostState | null> {
  if (!botToken() || !postChannel(week, now)) return null;
  const row = await postRow(connection, week);
  if (!row) return null;
  const plan = await warPlan(connection, week);
  const updated = !!row.messageId && row.hash === planHash(warPlanPost(week, plan, appUrl()));
  const pingOwed = row.pingOwed && inPingWindow(week, now);
  if (updated && !pingOwed) return null;
  if (!row.messageId && !complete(plan) && !pingOwed) return null;
  return { updated, pingOwed };
}

interface Dependencies { db?: Database; fetcher?: typeof fetch; now?: Date }

/** Everyone: a war's plan. Leaders also see whether #war-plan needs a Try again. */
export async function getWarPlan(actor: Member, week = warWeekOf(new Date()), dependencies: Dependencies = {}): Promise<ClanDaysResponse> {
  const connection = dependencies.db ?? await database();
  const plan = await getClanDays(actor, week, connection);
  if (actor.role !== "ADMIN") return plan;
  const post = await warPlanPostState(connection, week, dependencies.now ?? new Date());
  return post ? { ...plan, post } : plan;
}

/**
 * Leaders: saves a war's plan, then brings #war-plan up to date. A change members must act on,
 * saved during Days 1–5 of the war, pings them once. Discord trouble never undoes the save.
 */
export async function saveWarPlan(actor: Member, input: WarPlanInput, dependencies: Dependencies = {}): Promise<ClanDaysResponse> {
  const connection = dependencies.db ?? await database();
  const now = dependencies.now ?? new Date();
  const { before, after } = await saveClanDays(actor, input, connection);
  const token = botToken();
  if (!token) return { ...after, post: null };
  const ping = inPingWindow(input.week, now) && pingWorthy(before, after);
  const post = await syncWarPlanPost(connection, input.week, { token, fetcher: dependencies.fetcher ?? fetch, now, ping })
    .catch((error) => { console.error("#war-plan after a save:", error); return { updated: false, pingOwed: ping }; });
  return { ...after, post };
}

/** Leaders: Try again, after #war-plan wasn't updated or members weren't pinged. */
export async function retryWarPlanPost(actor: Member, week: string, dependencies: Dependencies = {}): Promise<ClanDaysResponse> {
  const connection = dependencies.db ?? await database();
  const now = dependencies.now ?? new Date();
  const leader = await requireAdmin(connection, actor.id);
  const plan = await getClanDays(leader, week, connection);
  const token = botToken();
  if (!token) return { ...plan, post: null };
  const post = await syncWarPlanPost(connection, week, { token, fetcher: dependencies.fetcher ?? fetch, now });
  return { ...plan, post };
}

/** The Monday before the one given. */
const weekBefore = (week: string) => new Date(Date.parse(`${week}T00:00:00Z`) - 7 * DAY).toISOString().slice(0, 10);

/**
 * Days 1–5 with no vials plan yet: last war's choice and amount (not its note) carry over, marked
 * "same as last week"; with nothing to carry, the clan rule: Donate all. A leader's later save replaces it.
 */
async function carryVials(connection: SqlConnection, week: string): Promise<boolean> {
  if ((await warPlan(connection, week)).vials !== null) return false;
  const last = await warPlan(connection, weekBefore(week));
  const vials = last.vials ?? "donate_all";
  const rows = await connection.query(`INSERT INTO clan_war_days (war_week, days, vials, vials_amount, vials_source, updated_at) VALUES ($1, '', $2, $3, $4, NOW())
    ON CONFLICT (war_week) DO UPDATE SET vials = EXCLUDED.vials, vials_amount = EXCLUDED.vials_amount, vials_source = EXCLUDED.vials_source
    WHERE clan_war_days.vials IS NULL RETURNING war_week`,
  [week, vials, vials === "donate_amount" ? last.vialsAmount : null, last.vials ? "last_week" : "default"]);
  return rows.length > 0;
}

/**
 * The daily job (with the #spending-order sync, just after 00:00 and 12:00 UTC). Days 1–5: carry the
 * vials plan over if nobody set one, make sure the post is up and current, and send a ping still
 * owed. Days 6–7: catch up the next war's post if a leader's save didn't reach Discord. Never pings
 * by itself: only a leader's change does.
 */
export async function warPlanJob(dependencies: Dependencies = {}): Promise<{ carried: boolean; synced: boolean; pinged: boolean; skipped?: string }> {
  const token = botToken();
  const now = dependencies.now ?? new Date();
  const result = { carried: false, synced: false, pinged: false };
  if (!token) return { ...result, skipped: "not configured" };
  const connection = dependencies.db ?? await database();
  const fetcher = dependencies.fetcher ?? fetch;
  const { day } = warDay(now);
  const week = day <= 5 ? warWeekOf(now) : nextWarWeek(now);
  if (!postChannel(week, now)) return { ...result, skipped: "nothing to post" };
  if (day <= 5) result.carried = await carryVials(connection, week);
  const owed = (await postRow(connection, week))?.pingOwed === true;
  const post = await syncWarPlanPost(connection, week, { token, fetcher, now, create: day <= 5 });
  result.synced = !!post?.updated;
  result.pinged = owed && !!post && !post.pingOwed && inPingWindow(week, now);
  return result;
}

/**
 * Monday 12:00 UTC: if the war starting the next day isn't complete (Fight Days or vials missing),
 * the bot messages each active leader. Closed DMs are logged and skipped; there's no fallback post.
 */
export async function sendWarPlanDms(dependencies: Dependencies = {}): Promise<{ sent: number; notSent: number; skipped?: string }> {
  const token = botToken();
  if (!token) return { sent: 0, notSent: 0, skipped: "not configured" };
  const connection = dependencies.db ?? await database();
  const now = dependencies.now ?? new Date();
  const week = nextWarWeek(now);
  if (week < WAR_PLAN_FROM) return { sent: 0, notSent: 0, skipped: "before #war-plan" };
  if (complete(await warPlan(connection, week))) return { sent: 0, notSent: 0 };
  const leaders = await connection.query("SELECT discord_id, username FROM app_members WHERE active = TRUE AND role = 'ADMIN' ORDER BY username");
  const text = leaderDmText(dayStart(week, 1), appUrl());
  let sent = 0;
  for (const leader of leaders) {
    if (await sendPrivateMessage(String(leader.discord_id), text, dependencies.fetcher ?? fetch, token)) sent++;
    else console.warn(`War plan DM not delivered to ${String(leader.username)} (messages closed?)`);
  }
  return { sent, notSent: leaders.length - sent };
}
