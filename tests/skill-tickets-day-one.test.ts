import assert from "node:assert/strict";
import { test } from "node:test";
import { DAY_ACTIVITIES, PILLAR_DAYS } from "../src/lib/clan-day-planner";
import { GUIDE_CHANNELS } from "../src/lib/discord-guides";
import { snipeDayActivities, snipeTitle } from "../src/lib/snipe-day";
import { resourcesOnDay, scoringDays } from "../src/lib/spending-order";
import { SPEND_ON_DAY } from "../src/lib/server/war-plan-post";
import { WAR_DAYS } from "../src/lib/war-calendar";

// Clan policy (Ryan, 2026-12-10): skill tickets are used on Day 1 only, even though the game also
// scores skill summons on Day 3.

test("skills score only on Day 1 in the Clan Hub", () => {
  assert.deepEqual(scoringDays("skills"), [1]);
  assert.deepEqual(resourcesOnDay(1), ["skills"]);
  assert.deepEqual(resourcesOnDay(3), ["pets"]);
  for (const day of [2, 3, 4, 5]) assert.ok(!DAY_ACTIVITIES[day].includes("skillSummons"), `Day ${day}`);
  assert.deepEqual(PILLAR_DAYS.skills, [1]);
});

test("Day 3 snipes can't pick skills", () => {
  assert.ok(snipeDayActivities(1).includes("skillSummons"));
  assert.ok(!snipeDayActivities(3).includes("skillSummons"));
  assert.equal(snipeTitle(3, snipeDayActivities(3)), "Day 3 – Hammers, Pets");
});

test("the war calendar and the war plan post keep skill tickets for Day 1", () => {
  const day3 = WAR_DAYS[2];
  assert.ok(!day3.resources.includes("skillTickets"));
  assert.ok(!day3.activities.includes("Skill summons"));
  assert.equal(day3.tip, "Hammers, eggs and pets count today. Keep skill tickets for Day 1.");
  assert.match(WAR_DAYS[0].tip, /Day 1/);
  assert.equal(SPEND_ON_DAY[3], "hammers, eggs and pets (skill tickets are Day 1 only)");
  assert.match(SPEND_ON_DAY[1], /skill tickets/);
});

test("the Clan War Week guide says skill tickets are for Day 1 only", () => {
  const card = GUIDE_CHANNELS.flatMap((channel) => channel.messages.flat()).find((entry) => entry.title === "Clan War Week");
  assert.ok(card?.description);
  assert.match(card.description, /\*\*Day 3:\*\* Hammers · Eggs · Pets/);
  assert.match(card.description, /skill tickets on \*\*Day 1 only\*\*/i);
});
