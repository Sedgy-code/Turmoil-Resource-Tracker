import { randomUUID } from "node:crypto";
import { capturePendingSnapshots } from "./banks";
import { guildId } from "./config";
import { database, lockAdministration, type Database, type SqlConnection } from "./db";
import { discordJoinDate } from "./discord";
import { ApiError } from "./errors";
import { recordMemberProfile } from "./auth";
import { iso, memberFromRow } from "./mappers";
import { TROUBLEMAKER_ROLE_NAME } from "../troublemakers";
import { LEADERSHIP_ROLE_NAMES, LEADERSHIP_TITLES, type LeadershipTitle } from "../leadership-titles";

/** Never remove more than this share of the roster in one go; something is probably wrong with Discord. */
const MAX_REMOVAL_SHARE = 0.3;

export interface DiscordSyncResult {
  configured: boolean;
  removed: string[];
  restored: string[];
  /** Clan members on Discord who were added to the site without having signed in. */
  added: string[];
  skipped?: string;
}

export interface GuildMember {
  user?: { id?: string; username?: string; global_name?: string | null; avatar?: string | null; bot?: boolean };
  nick?: string | null;
  roles?: string[];
  /** When they joined the server. */
  joined_at?: string | null;
}

/** A Discord role's id from its name (any case), or null when Discord can't say. */
async function roleIdByName(name: string, token: string, fetcher: typeof fetch): Promise<string | null> {
  const response = await fetcher(`https://discord.com/api/v10/guilds/${encodeURIComponent(guildId())}/roles`, { headers: { Authorization: `Bot ${token}` } });
  if (!response.ok) return null;
  const roles = await response.json() as { id: string; name: string }[];
  const wanted = name.toLowerCase();
  return Array.isArray(roles) ? roles.find((role) => String(role?.name ?? "").toLowerCase() === wanted)?.id ?? null : null;
}

/** The clan's Discord role ("Turmoil" unless DISCORD_CLAN_ROLE_NAME says otherwise). */
export async function clanRoleId(token: string, fetcher: typeof fetch): Promise<string | null> {
  if (process.env.DISCORD_ROLE_ID) return process.env.DISCORD_ROLE_ID;
  return roleIdByName(process.env.DISCORD_CLAN_ROLE_NAME || "Turmoil", token, fetcher);
}

/** The Turmoil Troublemakers role (trusted, active members), or null if it can't be found. */
async function troublemakerRoleId(token: string, fetcher: typeof fetch): Promise<string | null> {
  try { return await roleIdByName(TROUBLEMAKER_ROLE_NAME, token, fetcher); } catch { return null; }
}

/**
 * Marks who has the Turmoil Troublemakers role on Discord; only changes are written. Without the
 * role (not found, or Discord didn't say), nothing changes.
 */
async function saveTroublemakers(tx: SqlConnection, guildMembers: GuildMember[], roleId: string | null): Promise<void> {
  if (!roleId) return;
  const holders = new Set(guildMembers.filter((member) => member.roles?.includes(roleId)).map((member) => member.user?.id ?? ""));
  for (const row of await tx.query("SELECT id, discord_id, troublemaker FROM app_members")) {
    const has = holders.has(String(row.discord_id));
    if (has !== (row.troublemaker === true)) await tx.query("UPDATE app_members SET troublemaker = $2 WHERE id = $1", [row.id, has]);
  }
}

/** Each leadership title's Discord role id; titles whose role can't be found are left out. */
async function leadershipRoleIds(token: string, fetcher: typeof fetch): Promise<Partial<Record<LeadershipTitle, string>> | null> {
  try {
    const response = await fetcher(`https://discord.com/api/v10/guilds/${encodeURIComponent(guildId())}/roles`, { headers: { Authorization: `Bot ${token}` } });
    if (!response.ok) return null;
    const roles = await response.json() as { id: string; name: string }[];
    if (!Array.isArray(roles)) return null;
    const ids: Partial<Record<LeadershipTitle, string>> = {};
    for (const title of LEADERSHIP_TITLES) {
      const wanted = LEADERSHIP_ROLE_NAMES[title].toLowerCase();
      const id = roles.find((role) => String(role?.name ?? "").toLowerCase() === wanted)?.id;
      if (id) ids[title] = id;
    }
    return ids;
  } catch { return null; }
}

/**
 * Gives each member the highest leadership title whose Discord role they hold; only changes are
 * written. If Discord's role list couldn't be read, nothing changes.
 */
async function saveLeadershipTitles(tx: SqlConnection, guildMembers: GuildMember[], roleIds: Partial<Record<LeadershipTitle, string>> | null): Promise<void> {
  if (!roleIds) return;
  const titles = new Map<string, LeadershipTitle>();
  for (const member of guildMembers) {
    const title = LEADERSHIP_TITLES.find((item) => roleIds[item] && member.roles?.includes(roleIds[item]!));
    if (title && member.user?.id) titles.set(member.user.id, title);
  }
  for (const row of await tx.query("SELECT id, discord_id, leadership_title FROM app_members")) {
    const title = titles.get(String(row.discord_id)) ?? null;
    if (title !== (row.leadership_title ?? null)) await tx.query("UPDATE app_members SET leadership_title = $2 WHERE id = $1", [row.id, title]);
  }
}

/** Every server member, read with the site's bot. */
export async function fetchGuildMembers(token: string, fetcher: typeof fetch): Promise<GuildMember[]> {
  const all: GuildMember[] = [];
  let after = "0";
  for (let page = 0; page < 20; page++) {
    const response = await fetcher(`https://discord.com/api/v10/guilds/${encodeURIComponent(guildId())}/members?limit=1000&after=${after}`, {
      headers: { Authorization: `Bot ${token}` },
    });
    if (!response.ok) throw new ApiError(502, "Discord’s member list could not be read.", "DISCORD_SYNC_FAILED");
    const members = await response.json() as GuildMember[];
    if (!Array.isArray(members)) throw new ApiError(502, "Discord’s member list could not be read.", "DISCORD_SYNC_FAILED");
    all.push(...members);
    if (members.length < 1000) return all;
    after = members[members.length - 1].user?.id ?? after;
  }
  return all;
}

function avatarUrl(member: GuildMember): string | null {
  return member.user?.id && member.user.avatar ? `https://cdn.discordapp.com/avatars/${member.user.id}/${member.user.avatar}.png?size=128` : null;
}

/** Saves when each member joined the Turmoil Discord server ("days in clan"); only changed dates are written. */
async function saveJoinDates(tx: SqlConnection, guildMembers: GuildMember[]): Promise<number> {
  const joined = new Map(guildMembers.map((member) => [member.user?.id ?? "", discordJoinDate(member.joined_at)]).filter(([id, date]) => id && date) as [string, string][]);
  if (!joined.size) return 0;
  let changed = 0;
  for (const row of await tx.query("SELECT id, discord_id, discord_joined_at FROM app_members")) {
    const date = joined.get(String(row.discord_id));
    const current = iso(row.discord_joined_at);
    if (!date || date === current) continue;
    await tx.query("UPDATE app_members SET discord_joined_at = $2 WHERE id = $1", [row.id, date]);
    changed++;
  }
  return changed;
}

/**
 * Fills in Discord join dates now (the nightly check also does it), for members who don't have one
 * yet. Nothing else about the roster changes. Returns how many were filled in.
 */
export async function refreshDiscordJoinDates(dependencies: { db?: Database; fetcher?: typeof fetch } = {}): Promise<number> {
  const token = process.env.DISCORD_BOT_TOKEN;
  if (!token) return 0;
  const guildMembers = await fetchGuildMembers(token, dependencies.fetcher ?? fetch);
  const db = dependencies.db ?? await database();
  return db.transaction((tx) => saveJoinDates(tx, guildMembers));
}

/** Opening the Members page checks Discord at most this often (the nightly check runs regardless). */
const ON_DEMAND_SYNC_MS = 2 * 60 * 1000;
let lastOnDemandSync = 0;

/**
 * The same check as the nightly one, when a leader opens the Members page, so new clan members and
 * leavers show up straight away. Skipped if it ran in the last couple of minutes; if Discord can't
 * be reached the page still loads (the nightly check catches up). Returns null when it didn't run.
 */
export async function syncDiscordMembersOnDemand(dependencies: { db?: Database; fetcher?: typeof fetch } = {}): Promise<DiscordSyncResult | null> {
  if (!process.env.DISCORD_BOT_TOKEN || Date.now() - lastOnDemandSync < ON_DEMAND_SYNC_MS) return null;
  lastOnDemandSync = Date.now();
  try {
    return await syncDiscordMembers(dependencies);
  } catch {
    return null;
  }
}

/**
 * Deactivates tracker members who have left the Discord server (or lost the Turmoil role), and
 * reactivates anyone this check removed who has since come back. Members switched off by an admin
 * stay off.
 */
export async function syncDiscordMembers(dependencies: { db?: Database; fetcher?: typeof fetch } = {}): Promise<DiscordSyncResult> {
  const token = process.env.DISCORD_BOT_TOKEN;
  if (!token) return { configured: false, removed: [], restored: [], added: [] };
  const fetcher = dependencies.fetcher ?? fetch;
  const guildMembers = (await fetchGuildMembers(token, fetcher)).filter((member) => member.user?.id && !member.user.bot);
  const requiredRole = process.env.DISCORD_ROLE_ID;
  const present = new Set(guildMembers.filter((member) => !requiredRole || member.roles?.includes(requiredRole)).map((member) => member.user!.id!));
  const roleId = await clanRoleId(token, fetcher);
  const clanMembers = roleId ? guildMembers.filter((member) => member.roles?.includes(roleId)) : [];
  const troublemakersRole = await troublemakerRoleId(token, fetcher);
  const leadershipRoles = await leadershipRoleIds(token, fetcher);
  const db = dependencies.db ?? await database();
  return db.transaction(async (tx) => {
    await lockAdministration(tx, db.dialect);
    await saveJoinDates(tx, guildMembers);
    await saveTroublemakers(tx, guildMembers, troublemakersRole);
    await saveLeadershipTitles(tx, guildMembers, leadershipRoles);
    const members = await tx.query("SELECT id, discord_id, username, role, active, avatar_url FROM app_members");
    const autoRemoved = new Set((await tx.query("SELECT member_id FROM member_auto_removals")).map((row) => String(row.member_id)));
    const active = members.filter((row) => row.active === true);
    let leaving = active.filter((row) => !present.has(String(row.discord_id)));
    const returning = members.filter((row) => row.active !== true && autoRemoved.has(String(row.id)) && present.has(String(row.discord_id)));
    if (!present.size || leaving.length > Math.max(3, active.length * MAX_REMOVAL_SHARE)) {
      return { configured: true, removed: [], restored: [], added: [], skipped: "Too many members would be removed at once; nothing was changed." };
    }
    // Always keep at least one active admin.
    const adminsStaying = active.filter((row) => row.role === "ADMIN" && present.has(String(row.discord_id))).length;
    if (!adminsStaying) leaving = leaving.filter((row) => row.role !== "ADMIN");
    // Clan members (Turmoil role) who have never signed in still count: add them so rankings include them.
    const known = new Set(members.map((row) => String(row.discord_id)));
    const newcomers = clanMembers.filter((member) => !known.has(member.user!.id!));
    // Close off completed weeks first so a roster change never rewrites an old week's totals.
    if (newcomers.length || leaving.length || returning.length) await capturePendingSnapshots(tx, new Date());
    const added: string[] = [];
    for (const member of newcomers) {
      const user = member.user!;
      const name = (member.nick || user.global_name || user.username || "Clan member").slice(0, 80);
      const rows = await tx.query(`INSERT INTO app_members (id, discord_id, username, display_name, avatar_url, role, never_signed_in, discord_joined_at)
        VALUES ($1, $2, $3, $4, $5, 'MEMBER', TRUE, $6) ON CONFLICT (discord_id) DO NOTHING RETURNING *`,
      [randomUUID(), user.id, user.username || name, name, avatarUrl(member), discordJoinDate(member.joined_at)]);
      if (rows.length) {
        await recordMemberProfile(tx, memberFromRow(rows[0]));
        added.push(name);
      }
    }
    if (!leaving.length && !returning.length) return { configured: true, removed: [], restored: [], added };
    for (const row of [...leaving.map((r) => ({ row: r, active: false })), ...returning.map((r) => ({ row: r, active: true }))]) {
      await tx.query("UPDATE app_members SET active = $2 WHERE id = $1", [row.row.id, row.active]);
      await tx.query(`INSERT INTO member_status_events (id,member_id,active,role,username,avatar_url,changed_at)
        VALUES ($1,$2,$3,$4,$5,$6,clock_timestamp())`, [randomUUID(), row.row.id, row.active, row.row.role, row.row.username, row.row.avatar_url]);
      if (row.active) await tx.query("DELETE FROM member_auto_removals WHERE member_id = $1", [row.row.id]);
      else {
        await tx.query("DELETE FROM auth_sessions WHERE member_id = $1", [row.row.id]);
        await tx.query("INSERT INTO member_auto_removals (member_id, removed_at) VALUES ($1, NOW()) ON CONFLICT (member_id) DO UPDATE SET removed_at = NOW()", [row.row.id]);
      }
    }
    return { configured: true, removed: leaving.map((row) => String(row.username)), restored: returning.map((row) => String(row.username)), added };
  });
}
