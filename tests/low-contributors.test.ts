import assert from "node:assert/strict";
import { test } from "node:test";
import { lowContribution, warRecord, warStanding, type WarRecord } from "../src/lib/low-contributors";

/** A war (newest first in lists) where the rest of the clan scored 800, 1000 and 1200 (typical 1000). */
const war = (starts: number, mine: Record<string, number>): WarRecord =>
  warRecord(starts, [["x", 800], ["y", 1000], ["z", 1200], ...Object.entries(mine)]);

test("war score: every war since joining, compared with the clan's middle score in that war", () => {
  const typicalPlus = (points: number) => warRecord(0, [["x", 800], ["y", 1000], ["z", 1200], ["me", points]]);
  // With "me" in it the middle score is the average of the two middle ones.
  assert.equal(typicalPlus(1000).typical, 1000);
  // Eight wars, newest first; "me" scored 300 in six and missed two.
  const wars = [300, 300, 0, 300, 300, 0, 300, 300].map((points, index) => war(100 - index, points ? { me: points } : {}));
  const standing = warStanding(wars, "me", -Infinity);
  assert.equal(standing.counted, 8);
  assert.equal(standing.played, 6);
  // 300 of a typical 900 (the middle of 300, 800, 1000, 1200) in six wars, 0 in two.
  assert.ok(Math.abs(standing.score! - (6 * (300 / 900)) / 8) < 1e-9);
  // Bottom quarter in every war: lowest scorer, or missing.
  assert.equal(standing.bottomQuarter, 8);
  // Last 4 wars: 300, 300, 0, 300.
  assert.ok(Math.abs(standing.recentScore! - (3 * (300 / 900)) / 4) < 1e-9);
});

test("war score: wars before joining don't count, unless they scored in them anyway", () => {
  const wars = [war(30, { me: 1000 }), war(20, {}), war(10, { me: 500 }), war(5, {})];
  const standing = warStanding(wars, "me", 15);
  // Wars at 30 and 20 are after joining; 10 counts because they scored; 5 doesn't.
  assert.equal(standing.counted, 3);
  assert.equal(standing.played, 2);
  assert.equal(warStanding([], "me", 0).score, null);
});

test("low contributors: low on average, or in the bottom quarter in most wars; needs 4 wars", () => {
  const standing = (score: number, bottomQuarter: number, counted = 8, played = counted, recentScore = score) =>
    ({ counted, played, score, recentScore, bottomQuarter });
  // Under half of typical on average.
  assert.deepEqual(lowContribution(standing(0.4, 2)), { lowContributions: true, gettingBetter: false });
  // Not that low on average, but in the bottom quarter in 5 of 8 wars: flying under the radar.
  assert.deepEqual(lowContribution(standing(0.7, 5)), { lowContributions: true, gettingBetter: false });
  // A steady member isn't listed.
  assert.equal(lowContribution(standing(0.9, 2)), null);
  // Fewer than 4 wars since joining: too soon to tell.
  assert.equal(lowContribution(standing(0.1, 3, 3)), null);
  assert.equal(lowContribution(null), null);
  // Low because they miss wars, not because they score small: listed without the "Low Contributions" tag.
  assert.deepEqual(lowContribution(standing(0.3, 6, 8, 4)), { lowContributions: false, gettingBetter: false });
  // Clearly better in the last 4 wars than over all of them.
  assert.deepEqual(lowContribution(standing(0.4, 6, 10, 10, 0.6)), { lowContributions: true, gettingBetter: true });
});

test("how long they've been low: the run of latest wars under half of typical, and their average points", () => {
  // Newest first: 300, 0, 300 (low, low, low), then 1000 (fine), then 300.
  const wars = [war(50, { me: 300 }), war(40, {}), war(30, { me: 300 }), war(20, { me: 1000 }), war(10, { me: 300 })];
  const standing = warStanding(wars, "me", -Infinity);
  assert.equal(standing.lowStreak, 3);
  assert.equal(standing.lowSince, 30);
  assert.equal(standing.averagePoints, (300 + 0 + 300 + 1000 + 300) / 5);
  // A good latest war ends the run.
  const better = warStanding([war(60, { me: 1000 }), ...wars], "me", -Infinity);
  assert.deepEqual([better.lowStreak, better.lowSince], [0, null]);
});
