import type { ContributionRow } from "./types";

/**
 * Turmoil Troublemakers: a Discord role for trusted, active members, with a private channel where
 * leaders ask for their input. Leaders choose who joins and give the role by hand on Discord; this
 * is the guide they go by, which members also see on their own page.
 */
export const TROUBLEMAKER_GUIDE = {
  /** Time in the clan (from joining the Discord server): 4 weeks. */
  days: 28,
  /** Contribution Ranking score. */
  score: 70,
  /** A Troublemaker under this score is flagged to leaders. */
  slippingScore: 50,
} as const;

/** The Discord role's name (the Clan Hub reads who has it in its Discord check). */
export const TROUBLEMAKER_ROLE_NAME = "Turmoil Troublemakers";
/** The Turmoil Troublemakers role's Discord icon, shown on their tag. */
export const TROUBLEMAKER_ICON = "/roles/troublemaker.svg";

export interface TroublemakerChecks {
  weeks: boolean;
  score: boolean;
  strikes: boolean;
  all: boolean;
}

/** Which parts of the guide a member meets. A score of null means not scored yet (settling in). */
export function troublemakerChecks({ daysInClan, score, strikes }: { daysInClan: number; score: number | null; strikes: number }): TroublemakerChecks {
  const checks = {
    weeks: daysInClan >= TROUBLEMAKER_GUIDE.days,
    score: score !== null && score >= TROUBLEMAKER_GUIDE.score,
    strikes: strikes === 0,
  };
  return { ...checks, all: checks.weeks && checks.score && checks.strikes };
}

export type SlippingReason = "score" | "strikes";

/**
 * Troublemakers leaders may want to talk to: a score under 50 (the score already covers their last
 * few wars and 8 weeks of updates, so one bad week doesn't do it), or any active strike. Members
 * settling in aren't scored, so they're never listed. Lowest score first.
 */
export function slippingTroublemakers(rows: ContributionRow[]): { row: ContributionRow; reasons: SlippingReason[] }[] {
  return rows
    .filter((row) => row.member.troublemaker && !row.settling)
    .map((row) => ({
      row,
      reasons: [
        ...(row.score < TROUBLEMAKER_GUIDE.slippingScore ? ["score" as const] : []),
        ...((row.member.strikes ?? 0) > 0 ? ["strikes" as const] : []),
      ],
    }))
    .filter(({ reasons }) => reasons.length > 0)
    .sort((a, b) => a.row.score - b.row.score);
}
