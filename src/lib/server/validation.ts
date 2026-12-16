import { z } from "zod";
import { FORGE_MAX_LEVEL } from "../forge";
import {
  LEGACY_EGGS_PETS_KEYS,
  MOUNT_SUMMON_COST_MIN,
  MOUNT_SUMMON_COST_MAX,
  SKILL_SUMMON_COST_MIN,
  SKILL_SUMMON_COST_MAX,
  RESOURCE_FIELDS,
  normalizeResources,
  resourceMaximum,
  skillCostHasValidPrecision,
} from "../resources";

export const weekSchema = z.string().refine((value) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return (
    Number.isFinite(date.getTime()) &&
    date.toISOString().slice(0, 10) === value &&
    date.getUTCDay() === 1 &&
    value >= "2000-01-01" &&
    value <= "2100-12-31"
  );
}, "Choose a valid week starting on Monday.");

export const resourceSchema = z
  .object(
    Object.fromEntries(
      [
        ...RESOURCE_FIELDS.map(({ key }) => [
          key,
          key === "eggsPetsTotal"
            ? z.number().int().min(0).max(resourceMaximum(key)).optional()
            : z.number().int().min(0).max(resourceMaximum(key)).default(0),
        ]),
        ...LEGACY_EGGS_PETS_KEYS.map((key) => [
          key,
          z.number().int().min(0).max(1_000_000_000).optional(),
        ]),
      ],
    ),
  )
  .strict()
  .transform(normalizeResources);

// 0 (or nothing) means the box was left empty: the Hub then uses the usual cost (see effectiveSummoningCosts).
export const summoningCostsSchema = z
  .object({
    fiveSkills: z.union([
      z.literal(0),
      z
        .number()
        .min(SKILL_SUMMON_COST_MIN)
        .max(SKILL_SUMMON_COST_MAX)
        .refine(
          skillCostHasValidPrecision,
          "Skill summon cost can have at most one decimal place.",
        ),
    ]).default(0),
    mount: z.union([z.literal(0), z.number().min(MOUNT_SUMMON_COST_MIN).max(MOUNT_SUMMON_COST_MAX)]).default(0),
  })
  .strict();

const extraChancePercent = z.number().min(0).max(1000).refine(
  value => Math.abs(value * 100 - Math.round(value * 100)) < 1e-8,
  "Extra summon chance can have at most two decimal places.",
);
export const planningDetailsSchema = z.object({
  skillLevel: z.number().int().min(0).max(1_000_000_000).default(0),
  mountLevel: z.number().int().min(0).max(1_000_000_000).default(0),
  eggLevel: z.number().int().min(0).max(1_000_000_000).default(0),
  // Keep prior action counts readable and accepted from older open clients.
  newMountMerges: z.number().int().min(0).max(1_000_000).default(0),
  eggMerges: z.number().int().min(0).max(1_000_000).default(0),
  eggSummonMerges: z.number().int().min(0).max(1_000_000).default(0),
  extraMountChancePercent: extraChancePercent.optional(),
  extraPetSummonPercent: extraChancePercent.optional(),
  // Optional: without one, hammers use the clan's general hammer range.
  forgeLevel: z.number().int().min(1).max(FORGE_MAX_LEVEL).optional(),
  calculationVersion: z.literal(2).optional(),
}).strict();

const completeBankResourcesSchema = z.object(Object.fromEntries(
  RESOURCE_FIELDS.map(({ key }) => [key, z.number().int().min(0).max(resourceMaximum(key))]),
)).strict().transform(normalizeResources);

const completePlanningDetailsSchema = planningDetailsSchema.extend({
  skillLevel: z.number().int().min(0).max(1_000_000_000),
  mountLevel: z.number().int().min(0).max(1_000_000_000),
  eggLevel: z.number().int().min(0).max(1_000_000_000),
  extraMountChancePercent: extraChancePercent,
  extraPetSummonPercent: extraChancePercent,
  calculationVersion: z.literal(2).default(2),
});

export const saveBankSchema = z.object({
  memberId: z.string().uuid().optional(),
  resources: completeBankResourcesSchema,
  summoningCosts: summoningCostsSchema.default({ fiveSkills: 0, mount: 0 }),
  planningDetails: completePlanningDetailsSchema,
  notes: z.string().trim().max(2000).default(""),
}).strict();

const pointRate = z.number().int().min(0).max(100_000);
export const warRatesSchema = z.object({
  hammersMin: pointRate, hammersMax: pointRate,
  skillSummons: pointRate, mountSummons: pointRate,
  newMountMerges: pointRate, mountMerges: pointRate,
  eggMerges: pointRate, eggSummonMerges: pointRate,
}).strict().refine(rates => rates.hammersMax >= rates.hammersMin, "The maximum hammer rate must be at least the minimum.");
export const settingsSchema = z.object({
  capacity: z.number().int().min(1).max(1000).optional(),
  warRates: warRatesSchema.optional(),
}).strict().refine(value => value.capacity !== undefined || value.warRates !== undefined, "Choose a setting to update.");
export const warActivitySchema = z.enum(["hammers", "skillSummons", "mountSummons", "newMountMerges", "mountMerges", "eggMerges", "eggSummonMerges"]);
const activitiesSchema = z.array(warActivitySchema).min(1).max(7).refine(values => new Set(values).size === values.length, "Select each activity only once.");
export const createSnipeSchema = z.object({
  title: z.string().trim().min(1).max(120),
  startsAt: z.string().datetime({ offset: true }),
  activities: activitiesSchema,
}).strict();
export const updateSnipeSchema = createSnipeSchema.partial().extend({ archived: z.boolean().optional() }).strict().refine(value => Object.keys(value).length > 0, "Choose a change to save.");
export const snipeResponseSchema = z.object({ answer: z.enum(["yes", "maybe", "no"]) }).strict();
export const purchaseDewSchema = z.object({ itemId: z.string().min(1).max(64) }).strict();
export const equipDewSchema = z.object({
  itemId: z.string().min(1).max(64).nullable(),
  category: z.enum(["badge", "title", "accent", "frame"]).optional(),
}).strict();
export const snipeAttendanceSchema = z.object({
  memberId: z.string().uuid(),
  attended: z.boolean(),
}).strict();

export const saveResourcesSchema = z
  .object({
    week: weekSchema,
    memberId: z.string().uuid().optional(),
    resources: resourceSchema,
    summoningCosts: summoningCostsSchema.optional(),
    notes: z.string().trim().max(2000).default(""),
  })
  .strict();

export const copyResourcesSchema = z
  .object({ week: weekSchema, memberId: z.string().uuid().optional() })
  .strict();
export const updateMemberSchema = z
  .object({
    role: z.enum(["ADMIN", "MEMBER"]).optional(),
    active: z.boolean().optional(),
  })
  .strict()
  .refine(
    (value) => value.role !== undefined || value.active !== undefined,
    "Select a change to save.",
  );
export const hoardingNoteSchema = z.object({
  memberId: z.string().uuid(),
  note: z.string().max(1000),
}).strict();
const screenshotSchema = z.object({
  mime: z.enum(["image/jpeg", "image/png", "image/webp"]),
  // Base64 only, at most about 1.5 MB per screenshot after the browser shrinks it.
  data: z.string().min(16).max(2_000_000).regex(/^[A-Za-z0-9+/=]+$/),
}).strict();
export const recordKindSchema = z.enum(["war", "vials", "warday"]);
export const readWarSchema = z.object({ images: z.array(screenshotSchema).min(1).max(6), kind: recordKindSchema.optional() }).strict();
const warRowsSchema = z.array(z.object({
  gameName: z.string().trim().min(1).max(80),
  memberId: z.string().uuid().nullable(),
  points: z.number().int().min(0).max(1e15),
}).strict()).max(200);
export const saveWarSchema = z.object({
  kind: recordKindSchema.optional(),
  warDay: z.number().int().min(1).max(5).nullable().optional(),
  week: weekSchema,
  label: z.string().max(120),
  clanTotal: z.number().int().min(0).max(1e15).nullable(),
  rows: warRowsSchema,
  // The site now saves screenshots one at a time afterwards (see addScreenshotsSchema).
  images: z.array(screenshotSchema).max(6),
}).strict();
export const updateWarSchema = z.object({
  label: z.string().max(120),
  clanTotal: z.number().int().min(0).max(1e15).nullable(),
  rows: warRowsSchema,
}).strict();
export const addScreenshotsSchema = z.object({ images: z.array(screenshotSchema).min(1).max(3) }).strict();
export const ascensionSchema = z.object({ pillars: z.array(z.enum(["forge", "skills", "mounts", "pets"])).max(4) }).strict();
export const clanDayVoteSchema = z.object({ days: z.array(z.number().int().min(1).max(5)).max(2) }).strict();
/**
 * A leader saves a war's whole plan (War → This Week): the Fight Days (or save week) and the vials
 * plan, which is required. Donate X needs a whole number of vials each (1–100,000); the note is one line.
 */
export const warPlanSchema = z.object({
  week: weekSchema,
  days: z.array(z.number().int().min(1).max(5)).max(5),
  /** Possible snipe days (optional): days that aren't Fight Days, where a snipe may be called. */
  snipeDays: z.array(z.number().int().min(1).max(5)).max(5).optional(),
  saveWeek: z.boolean().optional(),
  vials: z.enum(["donate_all", "donate_amount", "hold"]),
  vialsAmount: z.number().int().min(1).max(100_000).nullable().optional(),
  vialsNote: z.string().max(200).refine((value) => !/[\r\n]/.test(value), "Keep the note on one line.").optional(),
}).strict()
  .refine((value) => value.saveWeek === true || value.days.length > 0, "Pick the Fight Days or Save week.")
  .refine((value) => (value.vials === "donate_amount") === (value.vialsAmount !== undefined && value.vialsAmount !== null), "Enter the vials each member donates.");
/** A leader asks #war-plan to catch up (the post, or the members' ping) after Discord failed. */
export const warPlanRetrySchema = z.object({ week: weekSchema }).strict();
export const hoardingRulesSchema = z.object({
  largeMultiple: z.number().min(1).max(20),
  spendPercent: z.number().min(0).max(100),
  wars: z.number().int().min(1).max(10),
}).strict();
/** Leaders: switch the daily #spending-order post on or off. */
export const spendSettingsSchema = z.object({ postEnabled: z.boolean().optional(), earlyDiscord: z.boolean().optional() }).strict()
  .refine((value) => value.postEnabled !== undefined || value.earlyDiscord !== undefined, "Nothing to change.");
/** A leader posts a clan day's #spending-order post now (the day in their preview). */
export const spendPostSchema = z.object({ day: z.number().int().min(1).max(5).optional() }).strict();
/** A member asks to spend a line early (they can't make that day's snipe). */
export const earlyAskSchema = z.object({
  day: z.number().int().min(1).max(5),
  resource: z.enum(["skills", "pets", "mounts"]),
  spendAt: z.string().trim().max(5).nullable().optional(),
  reason: z.string().max(300).nullable().optional(),
}).strict();
/** Leaders approve or decline; the member who asked can cancel. */
export const earlyDecisionSchema = z.object({ id: z.string().min(1).max(100), status: z.enum(["approved", "declined", "cancelled"]) }).strict();
/** Leaders report a member for breaking the Spending Order, or take a report back. */
export const spendReportSchema = z.object({
  memberId: z.string().min(1).max(100),
  day: z.number().int().min(1).max(5),
  resource: z.enum(["skills", "pets", "mounts"]),
  reason: z.enum(["order", "early"]),
}).strict();
export const spendReportRemoveSchema = z.object({ id: z.string().min(1).max(100) }).strict();
/** Leaders: a link on the Builds page to another guide. */
export const buildLinkSchema = z.object({
  title: z.string().trim().min(1, "Give the link a name.").max(80, "Keep the name under 80 characters."),
  url: z.string().trim().max(300, "That link is too long.").refine((value) => /^https:\/\/[^\s/]+\.[^\s]+$/i.test(value), "Paste the full link, starting with https://."),
  note: z.string().trim().max(200, "Keep the note under 200 characters.").optional(),
}).strict();
export const buildLinkRemoveSchema = z.object({ id: z.number().int().positive() }).strict();
export const buildSettingsSchema = z.object({ discordEnabled: z.boolean() }).strict();
