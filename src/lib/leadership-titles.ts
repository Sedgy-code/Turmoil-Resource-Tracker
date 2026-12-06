/**
 * Leadership tags on the Clan Hub, read from Discord roles in the Discord check (like the
 * Troublemaker tag). Change who holds a title on Discord and the Hub follows.
 */
export type LeadershipTitle = "LEADER" | "OFFICER" | "ADVISOR";

/** The Discord role behind each title, highest first (a member shows only their highest). */
export const LEADERSHIP_ROLE_NAMES: Record<LeadershipTitle, string> = {
  LEADER: "Clan Leader",
  OFFICER: "Officers",
  ADVISOR: "Clan Strategy and Policy Advisor",
};

/** What the tag shows: the Discord role's own icon (public/roles), and a label that goes through translations. */
export const LEADERSHIP_TAGS: Record<LeadershipTitle, { icon: string; label: string }> = {
  LEADER: { icon: "/roles/leader.svg", label: "Leader" },
  OFFICER: { icon: "/roles/officer.svg", label: "Officer" },
  ADVISOR: { icon: "/roles/advisor.svg", label: "Clan Strategy and Policy Advisor" },
};

export const LEADERSHIP_TITLES = Object.keys(LEADERSHIP_ROLE_NAMES) as LeadershipTitle[];

export function isLeadershipTitle(value: unknown): value is LeadershipTitle {
  return typeof value === "string" && (LEADERSHIP_TITLES as string[]).includes(value);
}
