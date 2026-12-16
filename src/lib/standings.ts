import type { HoardingLevel, ResourceChange, StandingRow } from "./types";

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

/** A gain under this share of the clan's typical gain of that resource this week is small (amber). */
export const SMALL_GAIN = 0.5;
/** Members who must have gained a resource this week before "typical" means anything. */
const TYPICAL_MIN = 3;

/** The clan's typical (middle) gain of each resource this week, among members who gained some. */
export function typicalGains(rows: Pick<StandingRow, "weekItems">[]): Map<string, number> {
  const gains = new Map<string, number[]>();
  for (const row of rows) for (const item of row.weekItems) if (item.amount > 0) gains.set(item.key, [...(gains.get(item.key) ?? []), item.amount]);
  const typical = new Map<string, number>();
  for (const [key, amounts] of gains) {
    if (amounts.length < TYPICAL_MIN) continue;
    const sorted = [...amounts].sort((a, b) => a - b);
    const middle = Math.floor(sorted.length / 2);
    typical.set(key, sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2);
  }
  return typical;
}

/** Red for a loss, amber for a small gain, green for a real one. */
export function changeTone(item: ResourceChange, typical?: Map<string, number>): "down" | "small" | "up" {
  if (item.amount < 0) return "down";
  const usual = typical?.get(item.key);
  return usual !== undefined && item.amount < usual * SMALL_GAIN ? "small" : "up";
}

/** How many problems a member has: needs to step up, hoarding, broke the order, black marks, strikes. */
function problems(row: StandingRow): number {
  return [row.low, row.level === "high", (row.recentReports ?? 0) >= REPORT_LIMIT, row.blackMarks > 0, row.strikes > 0].filter(Boolean).length;
}

/**
 * Worst first, so the clan sees who needs to change: anyone who spent in the save week at the top
 * (biggest spend first), then the most problems, then the lowest war score. Members without wars yet go last.
 */
export function worstFirst<T extends StandingRow>(rows: T[]): T[] {
  return [...rows].sort((a, b) =>
    Number(b.saveWeekSpent !== null) - Number(a.saveWeekSpent !== null)
    || (b.saveWeekSpent ?? 0) - (a.saveWeekSpent ?? 0)
    || problems(b) - problems(a)
    || (a.war.score ?? Infinity) - (b.war.score ?? Infinity)
    || a.member.username.localeCompare(b.member.username));
}

/** One resource's change this week for a member (0 when it didn't change); null when they haven't saved both weeks. */
export function resourceChange(row: Pick<StandingRow, "weekChange" | "weekItems">, key: string): number | null {
  if (row.weekChange === null) return null;
  return row.weekItems.find((item) => item.key === key)?.amount ?? 0;
}

/** Sorted by one resource's change this week: who used the most (biggest drop first) or gained the most. Not saved yet goes last. */
export function byResource<T extends StandingRow>(rows: T[], key: string, way: "used" | "gained"): T[] {
  const sign = way === "used" ? 1 : -1;
  return [...rows].sort((a, b) => {
    const x = resourceChange(a, key), y = resourceChange(b, key);
    if (x === null || y === null) return Number(x === null) - Number(y === null) || a.member.username.localeCompare(b.member.username);
    return sign * (x - y) || a.member.username.localeCompare(b.member.username);
  });
}
