import type { Member, ResourceEntry } from "../types";
import { cosmeticItem } from "../dew";
import { isLeadershipTitle } from "../leadership-titles";
import { normalizeResources, EMPTY_SUMMONING_COSTS, EMPTY_PLANNING_DETAILS, type SummoningCosts, type PlanningDetails } from "../resources";

export function iso(value: unknown): string | null {
  if (!value) return null;
  return value instanceof Date
    ? value.toISOString()
    : new Date(String(value)).toISOString();
}
function dateText(value: unknown): string {
  return value instanceof Date ? value.toISOString().slice(0, 10) : String(value).slice(0, 10);
}
export function memberFromRow(row: Record<string, unknown>): Member {
  return {
    id: String(row.id),
    discordId: String(row.discord_id),
    username: String(row.display_name || row.username),
    avatarUrl: row.avatar_url ? String(row.avatar_url) : null,
    role: row.role as Member["role"],
    active: row.active === true,
    lastUpdatedAt: iso(row.last_updated_at),
    joinedAt: iso(row.joined_at)!,
    badge: cosmeticItem(row.badge, "badge")?.id ?? null,
    cosmetics: {
      badge: cosmeticItem(row.badge, "badge")?.id ?? null,
      title: cosmeticItem(row.cosmetic_title, "title")?.id ?? null,
      accent: cosmeticItem(row.cosmetic_accent, "accent")?.id ?? null,
      frame: cosmeticItem(row.cosmetic_frame, "frame")?.id ?? null,
    },
    // Added from the Discord member list but has never signed in to the Clan Hub.
    ...(row.never_signed_in === true ? { neverSignedIn: true } : {}),
    // Only while the holiday is still running (it ends after the given day, UTC).
    ...(row.holiday_until && dateText(row.holiday_until) >= new Date().toISOString().slice(0, 10) ? { holidayUntil: dateText(row.holiday_until) } : {}),
    // Said yes to a Discord message when they forget to save (leaders can nudge them once a week).
    ...(row.reminders_allowed === true ? { remindersAllowed: true } : {}),
    // When they joined the Turmoil Discord server, once Discord has told us.
    ...(row.discord_joined_at ? { discordJoinedAt: iso(row.discord_joined_at)! } : {}),
    // Has the Turmoil Troublemakers role on Discord (read in the Discord check).
    ...(row.troublemaker === true ? { troublemaker: true } : {}),
    // Leader, Officer or Clan Strategy and Policy Advisor, from their Discord role.
    ...(isLeadershipTitle(row.leadership_title) ? { leadershipTitle: row.leadership_title } : {}),
  };
}
export function entryFromRow(row: Record<string, unknown>): ResourceEntry {
  const values =
    typeof row.resources === "string"
      ? JSON.parse(row.resources)
      : row.resources;
  const week =
    row.week_start instanceof Date
      ? row.week_start.toISOString().slice(0, 10)
      : String(row.week_start).slice(0, 10);
  const summoningCosts =
    typeof row.summoning_costs === "string"
      ? JSON.parse(row.summoning_costs)
      : row.summoning_costs;
  const planningDetails = typeof row.planning_details === "string" ? JSON.parse(row.planning_details) : row.planning_details;
  return {
    id: String(row.id),
    memberId: String(row.member_id),
    week,
    resources: normalizeResources(values),
    summoningCosts: { ...EMPTY_SUMMONING_COSTS, ...(summoningCosts as SummoningCosts) },
    planningDetails: { ...EMPTY_PLANNING_DETAILS, ...(planningDetails as PlanningDetails) },
    notes: String(row.notes),
    updatedAt: iso(row.updated_at)!,
    updatedBy: {
      id: String(row.updated_by),
      username: String(row.updated_by_username ?? "Clan member"),
    },
  };
}
