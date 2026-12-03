import {
  RESOURCE_FIELDS,
  resourceMaximum,
  MOUNT_SUMMON_COST_MIN,
  MOUNT_SUMMON_COST_MAX,
  SKILL_SUMMON_COST_MIN,
  SKILL_SUMMON_COST_MAX,
  skillCostHasValidPrecision,
  type PlanningDetails,
  type ResourceValues,
  type SummoningCosts,
} from "./resources";
import { validForgeLevel } from "./forge";

type BankInformation = {
  resources?: Partial<ResourceValues>;
  summoningCosts?: Partial<SummoningCosts>;
  planningDetails?: Partial<PlanningDetails>;
};

const emptyCost = (value: unknown) => value === undefined || value === null || value === 0;

/** Zero is recorded information; absent, nonfinite, or invalid values are not. */
export function assessBankCompleteness(input: BankInformation): { complete: boolean; missing: string[] } {
  const missing: string[] = [];
  for (const { key, label } of RESOURCE_FIELDS) {
    const value = input.resources?.[key];
    if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > resourceMaximum(key)) missing.push(label);
  }
  // Summon costs are optional: empty (nothing or 0) uses the usual figures; one typed in must be real.
  const skills = input.summoningCosts?.fiveSkills;
  if (!emptyCost(skills) && (typeof skills !== "number" || !Number.isFinite(skills) || skills < SKILL_SUMMON_COST_MIN || skills > SKILL_SUMMON_COST_MAX || !skillCostHasValidPrecision(skills))) {
    missing.push("Cost for 5 skills");
  }
  const mount = input.summoningCosts?.mount;
  if (!emptyCost(mount) && (typeof mount !== "number" || !Number.isFinite(mount) || mount < MOUNT_SUMMON_COST_MIN || mount > MOUNT_SUMMON_COST_MAX)) missing.push("Mount summon cost");
  for (const [key, label] of [["skillLevel", "Skill level"], ["mountLevel", "Mount level"], ["eggLevel", "Egg/pet level"]] as const) {
    const value = input.planningDetails?.[key];
    if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > 1_000_000_000) missing.push(label);
  }
  for (const [key, label] of [["extraMountChancePercent", "Extra mount chance %"], ["extraPetSummonPercent", "Extra pet summon %"]] as const) {
    const value = input.planningDetails?.[key];
    if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 1000 || Math.abs(value * 100 - Math.round(value * 100)) > 1e-7) missing.push(label);
  }
  // Optional (empty uses the general hammer range); one typed in must be a whole number from 1 to 50.
  const forgeLevel = input.planningDetails?.forgeLevel;
  if (forgeLevel !== undefined && forgeLevel !== null && validForgeLevel(forgeLevel) === null) missing.push("Forge level");
  return { complete: missing.length === 0, missing };
}
