import type { HoardingLevel, StandingRow } from "./types";

/** How a member is doing, as one short word everyone understands. */
export const STANDING_LABELS: Record<HoardingLevel, string> = { high: "Hoarding", watch: "Keep an eye on", saver: "💰 Good saver", ok: "OK" };

/** War score against the clan's middle score, as a whole percentage; null without wars. */
export const percentOfTypical = (score: number | null): number | null => score === null ? null : Math.round(score * 100);

/** The groups the Home card and the Standings page show. Rows come best war score first. */
export function standingGroups(rows: StandingRow[]) {
  return {
    top: rows.filter((row) => row.war.score !== null && row.war.score > 0 && !row.low).slice(0, 5),
    stepUp: rows.filter((row) => row.low).reverse(),
    hoarding: rows.filter((row) => row.level === "high"),
    spentInSaveWeek: rows.filter((row) => row.saveWeekSpent !== null),
    reported: rows.filter((row) => row.recentReports > 0).sort((a, b) => b.recentReports - a.recentReports),
  };
}

export type WatchReason = "low" | "hoarding" | "spending";

/** How many wars back a leader's Spending Order report counts toward the warning, and how many put a member on it. */
export const REPORT_WARS = 4;
export const REPORT_LIMIT = 2;

/** Why a member gets the warning on Home that leaders are watching: low contributions, hoarding, or breaking the Spending Order. */
export function watchReasons(row: Pick<StandingRow, "low" | "level" | "recentReports"> | undefined): WatchReason[] {
  if (!row) return [];
  const reasons: WatchReason[] = [];
  if (row.low) reasons.push("low");
  if (row.level === "high") reasons.push("hoarding");
  if ((row.recentReports ?? 0) >= REPORT_LIMIT) reasons.push("spending");
  return reasons;
}
