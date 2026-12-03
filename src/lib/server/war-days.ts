import { warWeekOf } from "../war-calendar";
import type { Vials, VialsSource } from "../war-plan";
import type { ClanDaysResponse, Member, WarDayReport, WarDayRow } from "../types";
import { database, type Database, type SqlConnection } from "./db";
import { ApiError } from "./errors";
import { memberFromRow } from "./mappers";
import { loadResults } from "./war-results";

/** War days where spending scores. Day 6 is the battle and Day 7 is for claiming rewards. */
export const SPENDING_DAYS = [1, 2, 3, 4, 5] as const;
/** More than this share of a member's war points on days that weren't clan days earns a black mark. */
export const OFF_DAY_LIMIT = 0.1;

async function activeMember(connection: SqlConnection, actorId: string): Promise<Member> {
  const rows = await connection.query("SELECT * FROM app_members WHERE id = $1 AND active = TRUE", [actorId]);
  if (!rows.length) throw new ApiError(403, "Your tracker account is inactive.", "ACCOUNT_INACTIVE");
  return memberFromRow(rows[0]);
}

export function parseDays(text: string): number[] {
  return [...new Set(text.split(",").map(Number).filter((day) => SPENDING_DAYS.includes(day as 1)))].sort((a, b) => a - b);
}

/**
 * What leadership decided for one war: the Fight Days, or a save week (nobody spends, so no Fight
 * Days), and the vials plan for that week's Clan Tech Race (null until someone sets it).
 */
export interface WarPlan {
  days: number[];
  saveWeek: boolean;
  vials: Vials | null;
  /** Donate X: the vials each member donates this race. */
  vialsAmount: number | null;
  vialsNote: string;
  vialsSource: VialsSource;
}

const VIALS = new Set<string>(["donate_all", "donate_amount", "hold"]);
const SOURCES = new Set<string>(["leaders", "last_week", "default"]);

export function planFromRow(row: Record<string, unknown> | undefined): WarPlan {
  if (!row) return { days: [], saveWeek: false, vials: null, vialsAmount: null, vialsNote: "", vialsSource: "leaders" };
  const saveWeek = row.save_week === true;
  const vials = VIALS.has(String(row.vials)) ? row.vials as Vials : null;
  return {
    days: saveWeek ? [] : parseDays(String(row.days ?? "")),
    saveWeek,
    vials,
    vialsAmount: vials === "donate_amount" && row.vials_amount !== null && row.vials_amount !== undefined ? Number(row.vials_amount) : null,
    vialsNote: String(row.vials_note ?? ""),
    vialsSource: SOURCES.has(String(row.vials_source)) ? row.vials_source as VialsSource : "leaders",
  };
}

export async function warPlan(connection: SqlConnection, week: string): Promise<WarPlan> {
  const rows = await connection.query("SELECT days, save_week, vials, vials_amount, vials_note, vials_source FROM clan_war_days WHERE war_week = $1", [week]);
  return planFromRow(rows[0]);
}

/** Leadership has decided the war: Fight Days picked, or a save week. */
export function decided(plan: Pick<WarPlan, "days" | "saveWeek">): boolean {
  return plan.saveWeek || plan.days.length > 0;
}

/** The whole plan is set: the Fight Days (or a save week) and the vials plan. */
export function complete(plan: WarPlan): boolean {
  return decided(plan) && plan.vials !== null;
}

/**
 * Whether the vials race of this week still needs its Day 6 upload: one made on Sunday (UTC), the
 * race's last day, since each upload is a running total. Not asked for in a Hold all donations week.
 */
export async function vialsUploadDue(connection: SqlConnection, raceWeek: string): Promise<boolean> {
  if ((await warPlan(connection, raceWeek)).vials === "hold") return false;
  const sunday = new Date(Date.parse(`${raceWeek}T00:00:00Z`) + 6 * 86_400_000).toISOString();
  const rows = await connection.query("SELECT 1 FROM war_results WHERE week_start = $1 AND kind = 'vials' AND created_at >= $2 LIMIT 1", [raceWeek, sunday]);
  return !rows.length;
}

/** The clan days leadership picked for one war (empty when not picked yet, or in a save week). */
export async function clanDays(connection: SqlConnection, week: string): Promise<number[]> {
  return (await warPlan(connection, week)).days;
}

/** Every war leadership made a save week, by its Monday. */
export async function saveWeeks(connection: SqlConnection): Promise<Set<string>> {
  const rows = await connection.query("SELECT war_week::text AS week FROM clan_war_days WHERE save_week = TRUE");
  return new Set(rows.map((row) => String(row.week).slice(0, 10)));
}

export async function getClanDays(actor: Member, week = warWeekOf(new Date()), db?: Database): Promise<ClanDaysResponse> {
  const connection = db ?? await database();
  await activeMember(connection, actor.id);
  return { week, ...await warPlan(connection, week) };
}

/**
 * Admins: the war's clan days, or a save week (nobody spends). A save week has no clan days, and
 * picking days ends it.
 */
export interface WarPlanInput {
  week: string;
  days: number[];
  saveWeek?: boolean;
  /** Left out: the stored vials plan stays as it is. */
  vials?: Vials;
  vialsAmount?: number | null;
  vialsNote?: string;
}

export async function setClanDays(actor: Member, input: WarPlanInput, db?: Database): Promise<ClanDaysResponse> {
  return (await saveClanDays(actor, input, db)).after;
}

/** Saves a war's plan and says what it was before, so a change members must act on can be told apart. */
export async function saveClanDays(actor: Member, input: WarPlanInput, db?: Database): Promise<{ before: WarPlan; after: ClanDaysResponse }> {
  const connection = db ?? await database();
  return connection.transaction(async (tx) => {
    const admin = await activeMember(tx, actor.id);
    if (admin.role !== "ADMIN") throw new ApiError(403, "Only administrators can pick the Fight Days.", "ADMIN_REQUIRED");
    const before = await warPlan(tx, input.week);
    const saveWeek = input.saveWeek === true;
    const days = saveWeek ? [] : parseDays(input.days.join(","));
    const vials = input.vials ?? before.vials;
    const fromLeaders = input.vials !== undefined;
    const amount = vials === "donate_amount" ? (fromLeaders ? input.vialsAmount ?? null : before.vialsAmount) : null;
    const note = fromLeaders ? (input.vialsNote ?? "").trim() : before.vialsNote;
    const source = fromLeaders ? "leaders" : before.vialsSource;
    await tx.query(`INSERT INTO clan_war_days (war_week, days, save_week, vials, vials_amount, vials_note, vials_source, updated_by, updated_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW())
      ON CONFLICT (war_week) DO UPDATE SET days = EXCLUDED.days, save_week = EXCLUDED.save_week, vials = EXCLUDED.vials, vials_amount = EXCLUDED.vials_amount,
        vials_note = EXCLUDED.vials_note, vials_source = EXCLUDED.vials_source, updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
    [input.week, days.join(","), saveWeek, vials, amount, note, source, admin.id]);
    return { before, after: { week: input.week, ...await warPlan(tx, input.week) } };
  });
}

export function hasBlackMark(row: Pick<WarDayRow, "onClanDays" | "otherDays">, days: number[]): boolean {
  const total = row.onClanDays + row.otherDays;
  return days.length > 0 && row.otherDays > 0 && row.otherDays / total > OFF_DAY_LIMIT;
}

/**
 * Who scored on which day of one war, from the daily uploads. Points on clan days count;
 * points on other spending days are "other days". Unmatched in-game names get their own rows.
 */
export async function weekBreakdown(connection: SqlConnection, week: string) {
  const { days, saveWeek } = await warPlan(connection, week);
  const uploads = (await loadResults(connection, { kind: "warday", week }))
    .filter((upload) => upload.warDay !== null && upload.warDay >= 1 && upload.warDay <= 5)
    .sort((a, b) => (a.warDay ?? 0) - (b.warDay ?? 0));
  const rows = new Map<string, { memberId: string | null; name: string; days: (number | null)[]; onClanDays: number; otherDays: number }>();
  for (const upload of uploads) {
    for (const point of upload.points) {
      const key = point.memberId ?? `name:${point.gameName.toLowerCase()}`;
      const row = rows.get(key) ?? { memberId: point.memberId, name: point.gameName, days: SPENDING_DAYS.map(() => null), onClanDays: 0, otherDays: 0 };
      const index = (upload.warDay ?? 1) - 1;
      row.days[index] = (row.days[index] ?? 0) + point.points;
      rows.set(key, row);
    }
  }
  if (days.length) {
    for (const row of rows.values()) {
      row.days.forEach((value, index) => {
        if (!value) return;
        if (days.includes(index + 1)) row.onClanDays += value; else row.otherDays += value;
      });
    }
  }
  return { week, clanDays: days, saveWeek, uploads, rows: [...rows.values()] };
}

export async function warDayReport(actor: Member, week?: string, db?: Database, now = new Date()): Promise<WarDayReport> {
  const connection = db ?? await database();
  await activeMember(connection, actor.id);
  const weeks = (await connection.query("SELECT DISTINCT week_start::text AS week FROM war_results WHERE kind = 'warday' ORDER BY week DESC"))
    .map((row) => String(row.week).slice(0, 10));
  const breakdown = await weekBreakdown(connection, week ?? warWeekOf(now));
  const members = (await connection.query("SELECT * FROM app_members WHERE active = TRUE")).map(memberFromRow);
  const byId = new Map(members.map((member) => [member.id, member]));
  const rows: WarDayRow[] = breakdown.rows
    .filter((row) => !row.memberId || byId.has(row.memberId))
    .map((row) => ({
      member: row.memberId ? byId.get(row.memberId) ?? null : null,
      name: row.name,
      days: row.days,
      onClanDays: row.onClanDays,
      otherDays: row.otherDays,
      blackMark: hasBlackMark(row, breakdown.clanDays),
    }));
  // Members with nothing on any uploaded day are listed too, so leadership sees who didn't score.
  if (breakdown.uploads.length) {
    const listed = new Set(rows.map((row) => row.member?.id).filter(Boolean));
    for (const member of members) {
      if (!listed.has(member.id)) rows.push({ member, name: member.username, days: SPENDING_DAYS.map(() => null), onClanDays: 0, otherDays: 0, blackMark: false });
    }
  }
  return { week: breakdown.week, weeks, clanDays: breakdown.clanDays, saveWeek: breakdown.saveWeek, uploads: breakdown.uploads, rows, offDayLimit: OFF_DAY_LIMIT };
}
