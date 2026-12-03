import { createHash } from "node:crypto";
import { GUIDE_CHANNELS, guideChannel, guideMessages, type GuideChannel, type GuideChannelKey } from "../discord-guides";
import type { Member } from "../types";
import { channelWords } from "./announcements";
import { guildId, isDemo } from "./config";
import { database, type Database, type SqlConnection } from "./db";
import { ApiError } from "./errors";
import { iso } from "./mappers";
import { discordReason, DISCORD_API } from "./spending-order";

/**
 * Leadership → Discord Posts: the Clan Hub's bot posts #about-us and the four guide channels from
 * src/lib/discord-guides.ts, and later edits its own messages in place when a post changes. The
 * owner checks each preview and presses the button; nothing goes out by itself. Sapphire's old
 * posts (and any other message that isn't the bot's) are never edited or deleted here.
 */

export type GuidePostStatus = "new" | "changed" | "current";

export interface GuidePostsState {
  /** Whether this viewer may press the buttons (the clan owner). */
  canPost: boolean;
  /** Demo mode: the buttons show, but nothing is sent to Discord. */
  demo: boolean;
  channels: { key: GuideChannelKey; name: string; status: GuidePostStatus; postedAt: string | null; messages: number }[];
}

export interface GuidePostResult {
  channel: string;
  posted: number;
  edited: number;
  deleted: number;
  upToDate: boolean;
  state: GuidePostsState;
}

interface Dependencies { db?: Database | SqlConnection; fetcher?: typeof fetch }

/** Text and announcement channels: the ones a message can go in. */
const POSTABLE_CHANNEL_TYPES = new Set([0, 5]);
const OWNER_CACHE_MS = 10 * 60 * 1000;
let ownerCache: { guild: string; ownerId: string | null; at: number } | null = null;

/** Tests: forget the Discord server owner looked up earlier. */
export function resetGuideOwnerCache(): void {
  ownerCache = null;
}

/** A fingerprint of everything the channel's messages show, so a change to text or a picture is noticed. */
export function guideHash(channel: GuideChannel): string {
  return createHash("sha256").update(JSON.stringify(guideMessages(channel))).digest("hex");
}

/** The one channel whose name, without its emoji, is the guide's ("📜・about-us" is about-us). */
export function findGuideChannel(channels: { id: string; name: string; type: number }[], guide: GuideChannel): { id: string; name: string } {
  const wanted = channelWords(guide.name);
  const matches = channels.filter((channel) => POSTABLE_CHANNEL_TYPES.has(channel.type) && channelWords(channel.name) === wanted);
  if (!matches.length)
    throw new ApiError(404, `No #${guide.name} channel found in the Turmoil server. Set ${guide.envVar} to its id.`, "GUIDE_CHANNEL_NOT_FOUND");
  if (matches.length > 1)
    throw new ApiError(409, `More than one channel is called #${guide.name} (${matches.map((channel) => channel.name).join(", ")}). Set ${guide.envVar} to the right one's id.`, "GUIDE_CHANNEL_AMBIGUOUS");
  return { id: matches[0].id, name: matches[0].name };
}

async function requireAdmin(connection: SqlConnection, actor: Member): Promise<void> {
  const rows = await connection.query("SELECT role, active FROM app_members WHERE id = $1", [actor.id]);
  if (!rows.length || rows[0].role !== "ADMIN" || rows[0].active !== true)
    throw new ApiError(403, "Only leaders can see the Discord posts.", "ADMIN_REQUIRED");
}

function token(): string {
  const value = process.env.DISCORD_BOT_TOKEN;
  if (!value || !guildId()) throw new ApiError(503, "Set DISCORD_BOT_TOKEN and DISCORD_GUILD_ID so the bot can post.", "ANNOUNCE_NOT_CONFIGURED");
  return value;
}

async function discord(fetcher: typeof fetch, path: string, method = "GET", body?: unknown, retried = false): Promise<Response> {
  const response = await fetcher(`${DISCORD_API}${path}`, {
    method,
    headers: { Authorization: `Bot ${token()}`, "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(15000),
  }).catch(() => null);
  if (!response) throw new ApiError(502, "Couldn’t reach Discord. Please try again.", "DISCORD_UNAVAILABLE");
  if (response.status === 429 && !retried) {
    // Discord asks to slow down: wait as long as it says (a few seconds at most) and try once more.
    const wait = Number(((await response.json().catch(() => ({}))) as { retry_after?: unknown }).retry_after);
    await new Promise((resolve) => setTimeout(resolve, Math.min(Number.isFinite(wait) ? wait * 1000 : 1000, 5000)));
    return discord(fetcher, path, method, body, true);
  }
  return response;
}

/**
 * The clan owner: the Turmoil Discord server's owner, or the Hub's designated first leader
 * (INITIAL_ADMIN_DISCORD_ID). Other leaders can see the previews but not post.
 */
async function isOwner(actor: Member, fetcher: typeof fetch): Promise<boolean> {
  if (actor.role !== "ADMIN") return false;
  if (isDemo()) return true;
  const designated = process.env.INITIAL_ADMIN_DISCORD_ID;
  if (designated && designated === actor.discordId) return true;
  const guild = guildId();
  if (!guild || !process.env.DISCORD_BOT_TOKEN) return false;
  if (!ownerCache || ownerCache.guild !== guild || Date.now() - ownerCache.at > OWNER_CACHE_MS) {
    const response = await discord(fetcher, `/guilds/${encodeURIComponent(guild)}`).catch(() => null);
    if (!response?.ok) return false;
    const ownerId = ((await response.json().catch(() => ({}))) as { owner_id?: unknown }).owner_id;
    ownerCache = { guild, ownerId: typeof ownerId === "string" ? ownerId : null, at: Date.now() };
  }
  return ownerCache.ownerId === actor.discordId;
}

interface Stored { channelId: string; messageIds: string[]; hash: string | null; postedAt: string | null }

async function storedPosts(connection: SqlConnection): Promise<Map<string, Stored>> {
  const rows = await connection.query("SELECT channel_key, channel_id, message_ids, content_hash, posted_at FROM discord_guide_posts");
  return new Map(rows.map((row) => {
    let ids: unknown;
    try { ids = JSON.parse(String(row.message_ids)); } catch { ids = []; }
    return [String(row.channel_key), {
      channelId: String(row.channel_id),
      messageIds: Array.isArray(ids) ? ids.map(String) : [],
      hash: row.content_hash ? String(row.content_hash) : null,
      postedAt: iso(row.posted_at),
    }];
  }));
}

async function save(connection: SqlConnection, key: string, channelId: string, ids: string[], hash: string | null, actor: Member): Promise<void> {
  await connection.query(`INSERT INTO discord_guide_posts (channel_key, channel_id, message_ids, content_hash, posted_by, posted_at)
    VALUES ($1, $2, $3, $4, $5, NOW())
    ON CONFLICT (channel_key) DO UPDATE SET channel_id = EXCLUDED.channel_id, message_ids = EXCLUDED.message_ids,
      content_hash = EXCLUDED.content_hash, posted_by = EXCLUDED.posted_by, posted_at = EXCLUDED.posted_at`,
  [key, channelId, JSON.stringify(ids), hash, actor.id]);
}

async function state(connection: SqlConnection, actor: Member, fetcher: typeof fetch): Promise<GuidePostsState> {
  const stored = await storedPosts(connection);
  return {
    canPost: await isOwner(actor, fetcher),
    demo: isDemo(),
    channels: GUIDE_CHANNELS.map((channel) => {
      const row = stored.get(channel.key);
      const status: GuidePostStatus = !row?.messageIds.length ? "new" : row.hash === guideHash(channel) ? "current" : "changed";
      return { key: channel.key, name: channel.name, status, postedAt: row?.postedAt ?? null, messages: guideMessages(channel).length };
    }),
  };
}

/** Leaders: each channel and whether its post is out, changed or up to date. Nothing is sent to Discord. */
export async function loadGuidePosts(actor: Member, dependencies: Dependencies = {}): Promise<GuidePostsState> {
  const connection = dependencies.db ?? await database();
  await requireAdmin(connection, actor);
  return state(connection, actor, dependencies.fetcher ?? fetch);
}

async function targetChannel(fetcher: typeof fetch, guide: GuideChannel): Promise<{ id: string; name: string }> {
  const override = process.env[guide.envVar]?.trim();
  if (override) return { id: override, name: guide.name };
  const listed = await discord(fetcher, `/guilds/${encodeURIComponent(guildId())}/channels`);
  if (!listed.ok) throw new ApiError(502, "Discord’s channel list could not be read.", "DISCORD_UNAVAILABLE");
  const channels = (await listed.json()) as { id: string; name: string; type: number }[];
  return findGuideChannel(Array.isArray(channels) ? channels : [], guide);
}

const failed = async (what: string, response: Response, channel: string) =>
  new ApiError(502, `Discord didn’t ${what} in #${channel} (${await discordReason(response)}).`, "GUIDE_POST_FAILED");

/**
 * The owner only: brings one channel's posts up to date. The first time it posts the messages;
 * after that it edits the bot's own messages in place, posts any extra ones at the end and deletes
 * the bot's ones no longer needed. If one of the bot's messages was deleted by hand, it and the
 * bot's messages after it are posted again, so the order stays right. No one is pinged.
 */
export async function postGuideChannel(actor: Member, key: string, dependencies: Dependencies = {}): Promise<GuidePostResult> {
  try {
    return await sendGuideChannel(actor, key, dependencies);
  } catch (error) {
    // Most failures here are expected answers (not the owner, a missing channel, Discord refusing),
    // which the shared error handler doesn't log. Log them so a failed post never goes unseen.
    const reason = error instanceof ApiError ? `${error.code}: ${error.message}` : error instanceof Error ? error.name : "unknown error";
    console.warn(`Discord guide post failed for ${key}. ${reason}`);
    throw error;
  }
}

async function sendGuideChannel(actor: Member, key: string, dependencies: Dependencies): Promise<GuidePostResult> {
  const connection = dependencies.db ?? await database();
  const fetcher = dependencies.fetcher ?? fetch;
  await requireAdmin(connection, actor);
  const guide = guideChannel(key);
  if (!guide) throw new ApiError(404, "That channel isn’t one of the Discord posts.", "GUIDE_CHANNEL_UNKNOWN");
  if (isDemo()) throw new ApiError(409, "Demo mode: nothing is sent to Discord.", "DEMO_MODE");
  if (!(await isOwner(actor, fetcher))) throw new ApiError(403, "Only the clan owner can post these.", "OWNER_REQUIRED");

  const messages = guideMessages(guide);
  const hash = guideHash(guide);
  const stored = (await storedPosts(connection)).get(guide.key);
  const target = await targetChannel(fetcher, guide);
  // Messages in another channel (it was replaced, or the id changed) are left where they are.
  const previous = stored && stored.channelId === target.id ? stored.messageIds : [];
  if (previous.length && stored?.hash === hash)
    return { channel: target.name, posted: 0, edited: 0, deleted: 0, upToDate: true, state: await state(connection, actor, fetcher) };

  const ids: string[] = [];
  let posted = 0;
  let edited = 0;
  let deleted = 0;
  let index = 0;
  let gone: string | null = null;
  // Edit the bot's messages in place, while they're all still there.
  for (; index < messages.length && index < previous.length; index++) {
    const response = await discord(fetcher, `/channels/${target.id}/messages/${previous[index]}`, "PATCH", messages[index]);
    if (response.status === 404) { gone = previous[index]; break; }
    if (!response.ok) throw await failed("take the update", response, target.name);
    ids.push(previous[index]);
    edited++;
  }
  // The bot's messages from here on aren't needed (or would now be out of order): remove them.
  for (const id of previous.filter((entry) => !ids.includes(entry) && entry !== gone)) {
    const response = await discord(fetcher, `/channels/${target.id}/messages/${id}`, "DELETE");
    if (response.ok) deleted++;
    else if (response.status !== 404) throw await failed("remove an old message of the bot's", response, target.name);
  }
  await save(connection, guide.key, target.id, ids, null, actor);
  // Post the rest, saving after each so a failure part-way can be finished with another press.
  for (; index < messages.length; index++) {
    const response = await discord(fetcher, `/channels/${target.id}/messages`, "POST", messages[index]);
    if (!response.ok) throw await failed("take the post", response, target.name);
    const id = String(((await response.json().catch(() => ({}))) as { id?: unknown }).id ?? "");
    if (!id) throw new ApiError(502, `Discord didn’t say which message it posted in #${target.name}.`, "GUIDE_POST_FAILED");
    ids.push(id);
    posted++;
    await save(connection, guide.key, target.id, ids, null, actor);
  }
  await save(connection, guide.key, target.id, ids, hash, actor);
  return { channel: target.name, posted, edited, deleted, upToDate: false, state: await state(connection, actor, fetcher) };
}
