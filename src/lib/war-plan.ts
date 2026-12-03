/**
 * The war plan leadership sets on War → This Week: the Fight Days (or a save week) and the vials
 * plan for that week's Clan Tech Race. Shared by the app and the server.
 */
export const VIALS_CHOICES = ["donate_all", "donate_amount", "hold"] as const;
/** Donate all, Donate X (vials each member donates this race) or Hold all donations. */
export type Vials = (typeof VIALS_CHOICES)[number];
/** Who set the vials plan: a leader, the job carrying last week's over, or the clan rule (Donate all). */
export type VialsSource = "leaders" | "last_week" | "default";
export const VIALS_MAX = 100_000;
export const NOTE_MAX = 200;
/**
 * The first war with a #war-plan post, a carried-over vials plan and leader DMs: Day 1 is Tuesday
 * 8 December 2026. Move it if go-live slips, so nothing is posted for a war already under way.
 */
export const WAR_PLAN_FROM = "2026-12-07";

const DAY = 86_400_000;

/** A change to this war's plan pings members from Day 1 00:00 UTC until Day 6 00:00 UTC. */
export function inPingWindow(week: string, now: Date): boolean {
  const monday = Date.parse(`${week}T00:00:00Z`);
  return now.getTime() >= monday + DAY && now.getTime() < monday + 6 * DAY;
}
