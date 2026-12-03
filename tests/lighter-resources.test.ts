import assert from "node:assert/strict";
import { test } from "node:test";
import { assessBankCompleteness } from "../src/lib/completeness";
import { entryPlanningIssues } from "../src/lib/planning-completeness";
import {
  CHANCE_PLANNING_DETAILS,
  EMPTY_RESOURCES,
  USUAL_FIVE_SKILLS_COST,
  USUAL_MOUNT_COST,
  effectiveSummoningCosts,
  type ResourceValues,
  type SummoningCosts,
} from "../src/lib/resources";
import { saveBankSchema } from "../src/lib/server/validation";
import { guideFactor } from "../src/lib/spending-order";
import type { ResourceEntry } from "../src/lib/types";
import { DEFAULT_WAR_RATES, estimateWar } from "../src/lib/war";

const planning = { skillLevel: 1, mountLevel: 1, eggLevel: 1, newMountMerges: 0, eggMerges: 0, eggSummonMerges: 0, extraMountChancePercent: 0, extraPetSummonPercent: 0 };

function entry(resources: Partial<ResourceValues>, summoningCosts: SummoningCosts = { fiveSkills: 0, mount: 0 }): ResourceEntry {
  return {
    id: "bank-m", memberId: "m", week: "2026-11-30",
    resources: { ...EMPTY_RESOURCES, ...resources }, summoningCosts,
    planningDetails: { ...CHANCE_PLANNING_DETAILS },
    notes: "", updatedAt: "2026-11-30T01:00:00.000Z",
    updatedBy: { id: "m", username: "Member" },
  };
}

test("the usual summon costs are the game's undiscounted ones: 200 tickets for 5 skills, 50 keys a mount", () => {
  assert.equal(USUAL_FIVE_SKILLS_COST, 200);
  assert.equal(USUAL_MOUNT_COST, 50);
});

test("empty summon costs fall back to the usual figures; entered ones are kept", () => {
  assert.deepEqual(effectiveSummoningCosts({ fiveSkills: 0, mount: 0 }), { fiveSkills: 200, mount: 50 });
  assert.deepEqual(effectiveSummoningCosts(undefined), { fiveSkills: 200, mount: 50 });
  assert.deepEqual(effectiveSummoningCosts({ fiveSkills: Number.NaN }), { fiveSkills: 200, mount: 50 });
  assert.deepEqual(effectiveSummoningCosts({ fiveSkills: 150, mount: 37.5 }), { fiveSkills: 150, mount: 37.5 });
});

test("a complete save no longer needs the summon costs or the Forge level", () => {
  const bank = { resources: { ...EMPTY_RESOURCES }, planningDetails: { ...planning } };
  assert.deepEqual(assessBankCompleteness(bank), { complete: true, missing: [] });
  assert.deepEqual(assessBankCompleteness({ ...bank, summoningCosts: { fiveSkills: 0, mount: 0 } }), { complete: true, missing: [] });
  // Anyone can still enter their own, and a wrong one is still caught.
  assert.deepEqual(assessBankCompleteness({ ...bank, summoningCosts: { fiveSkills: 175.5, mount: 40 }, planningDetails: { ...planning, forgeLevel: 30 } }), { complete: true, missing: [] });
  assert.deepEqual(
    assessBankCompleteness({ ...bank, summoningCosts: { fiveSkills: 120, mount: 60 }, planningDetails: { ...planning, forgeLevel: 60 } }).missing,
    ["Cost for 5 skills", "Mount summon cost", "Forge level"],
  );
  assert.deepEqual(assessBankCompleteness({ ...bank, planningDetails: { ...planning, forgeLevel: Number.NaN } }).missing, ["Forge level"]);
  // The game numbers themselves are still needed.
  assert.deepEqual(assessBankCompleteness({ planningDetails: { ...planning } }).missing.includes("Skill Tickets"), true);
});

test("the server accepts a save with empty summon costs and no Forge level", () => {
  const parsed = saveBankSchema.safeParse({ resources: { ...EMPTY_RESOURCES }, summoningCosts: { fiveSkills: 0, mount: 0 }, planningDetails: { ...planning } });
  assert.equal(parsed.success, true, JSON.stringify(parsed.error?.issues));
  const omitted = saveBankSchema.safeParse({ resources: { ...EMPTY_RESOURCES }, planningDetails: { ...planning } });
  assert.equal(omitted.success, true, JSON.stringify(omitted.error?.issues));
  assert.deepEqual(omitted.data?.summoningCosts, { fiveSkills: 0, mount: 0 });
  assert.equal(saveBankSchema.safeParse({ resources: { ...EMPTY_RESOURCES }, summoningCosts: { fiveSkills: 120, mount: 0 }, planningDetails: { ...planning } }).success, false);
});

test("war estimates use the usual summon costs for empty boxes, so nothing is left out", () => {
  // 400 tickets × 5 ÷ 200 = 10 skill summons; 100 keys ÷ 50 = 2 mounts.
  const estimate = estimateWar([entry({ skillTickets: 400, mountKeys: 100 })], DEFAULT_WAR_RATES, ["skillSummons", "mountSummons"]);
  assert.deepEqual(estimate.rows.map((row) => row.quantity), [10, 2]);
  assert.equal("missingCosts" in estimate, false);
  const own = estimateWar([entry({ skillTickets: 400, mountKeys: 100 }, { fiveSkills: 160, mount: 40 })], DEFAULT_WAR_RATES, ["skillSummons", "mountSummons"]);
  assert.deepEqual(own.rows.map((row) => row.quantity), [12, 2]);
});

test("leaders' missing-data lists no longer flag summon costs", () => {
  const bank = entry({ skillTickets: 1000, mountKeys: 100 });
  bank.planningDetails = { ...CHANCE_PLANNING_DETAILS, extraMountChancePercent: 20 };
  assert.deepEqual(entryPlanningIssues(bank), []);
});

test("the spending guide treats an empty cost the same as the usual cost", () => {
  assert.equal(guideFactor("skills", entry({})), guideFactor("skills", entry({}, { fiveSkills: 200, mount: 50 })));
  assert.equal(guideFactor("mounts", entry({})), guideFactor("mounts", entry({}, { fiveSkills: 200, mount: 50 })));
  assert.equal(guideFactor("skills", entry({}, { fiveSkills: 150, mount: 0 })), 0.75);
});
