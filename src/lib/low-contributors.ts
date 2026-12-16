import type { LowContribution, WarStanding } from "./types";

/** The last few wars, shown next to the all-time number so a change shows early. */
export const RECENT_WARS = 4;
/** Fewer wars than this since joining: too soon to call anyone a low contributor. */
export const LOW_MIN_WARS = 4;
/** Listed when their average war score is under this share of a typical member's. */
export const LOW_SCORE = 0.5;
/** …or when they finished in the clan's bottom quarter in at least this share of their wars. */
export const LOW_BOTTOM_SHARE = 0.6;
/** "Low Contributions": they play at least this share of their wars, but score small. */
export const SHOWS_UP_SHARE = 0.8;
/** "Getting better": the last few wars are at least this much (of typical) above their all-time score. */
export const BETTER_BY = 0.15;

/** One war: each member's points, everyone's scores (lowest first) and the clan's middle score. */
export interface WarRecord { starts: number; points: Map<string, number>; scores: number[]; typical: number }

function median(sorted: number[]): number {
  if (!sorted.length) return 0;
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/** Builds a war from its result lines ([member or game name, points]); lines without a score are ignored for "typical". */
export function warRecord(starts: number, lines: [string, number][]): WarRecord {
  const points = new Map<string, number>();
  for (const [who, value] of lines) points.set(who, (points.get(who) ?? 0) + value);
  const scores = [...points.values()].filter((value) => value > 0).sort((a, b) => a - b);
  return { starts, points, scores, typical: median(scores) };
}

/**
 * How a member did across every war (newest first) since they joined: each war's points compared with
 * the clan's middle score in that same war (1 = typical), so quiet and big wars count alike. A war is
 * theirs when it started after they joined (missing it counts as 0), or when they scored in it anyway.
 */
export function warStanding(wars: WarRecord[], memberId: string, joinedFrom: number): WarStanding {
  const pointsIn = (war: WarRecord) => war.points.get(memberId) ?? 0;
  const mine = wars.filter((war) => pointsIn(war) > 0 || war.starts >= joinedFrom);
  const shares = mine.map((war) => war.typical > 0 ? pointsIn(war) / war.typical : 0);
  const average = (values: number[]) => values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
  // Bottom quarter: fewer than a quarter of the war's scorers did worse (or they missed it).
  const bottomQuarter = mine.filter((war) => {
    const points = pointsIn(war);
    return points <= 0 || war.scores.filter((score) => score < points).length < war.scores.length * 0.25;
  }).length;
  // How long they've been low: the latest wars in a row under half of typical, and when that run began.
  let lowStreak = 0;
  while (lowStreak < shares.length && shares[lowStreak] < LOW_SCORE) lowStreak++;
  return {
    counted: mine.length,
    lowStreak,
    lowSince: lowStreak ? mine[lowStreak - 1].starts : null,
    averagePoints: average(mine.map(pointsIn)),
    played: mine.filter((war) => pointsIn(war) > 0).length,
    score: average(shares),
    recentScore: average(shares.slice(0, RECENT_WARS)),
    bottomQuarter,
  };
}

/**
 * A low contributor (null when not): with enough wars, under half of typical on average, or in the
 * clan's bottom quarter in most of their wars. "Low Contributions" marks members who play nearly every
 * war but score small; "Getting better" those whose last few wars are clearly above their all-time score.
 */
export function lowContribution(standing: WarStanding | null): LowContribution | null {
  if (!standing || standing.score === null || standing.counted < LOW_MIN_WARS) return null;
  if (standing.score >= LOW_SCORE && standing.bottomQuarter / standing.counted < LOW_BOTTOM_SHARE) return null;
  return {
    lowContributions: standing.played / standing.counted >= SHOWS_UP_SHARE,
    gettingBetter: standing.recentScore !== null && standing.recentScore - standing.score >= BETTER_BY,
  };
}
