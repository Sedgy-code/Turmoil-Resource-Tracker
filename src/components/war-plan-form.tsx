"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { ArrowRight, Check, Crosshair, Plus, RefreshCw, Shield } from "lucide-react";
import { useT, type Translate } from "@/lib/i18n";
import { inPingWindow, NOTE_MAX, VIALS_MAX, type Vials } from "@/lib/war-plan";
import type { ClanDaysResponse } from "@/lib/types";

const SPENDING_DAYS = [1, 2, 3, 4, 5];

/** What a leader has picked on the form, before saving. The amount stays text while it's typed. */
export interface WarPlanDraft { days: number[]; snipeDays: number[]; saveWeek: boolean; vials: Vials | null; amount: string; note: string }

/** One war's plan as the form needs it: the saved plan, and how to save it. */
export interface WarPlanTarget {
  week: string;
  plan: ClanDaysResponse | null;
  loaded: boolean;
  saving: boolean;
  savePlan: (draft: WarPlanDraft) => Promise<ClanDaysResponse | null>;
  retry: () => Promise<ClanDaysResponse | null>;
}

function fromPlan(plan: ClanDaysResponse | null): WarPlanDraft {
  return {
    days: plan?.days ?? [],
    snipeDays: plan?.snipeDays ?? [],
    saveWeek: !!plan?.saveWeek,
    vials: plan?.vials ?? null,
    amount: plan?.vialsAmount ? String(plan.vialsAmount) : "",
    note: plan?.vialsNote ?? "",
  };
}

/** A whole number of vials each, 1–100,000, or null. */
export function vialsAmount(text: string): number | null {
  if (!/^\d+$/.test(text.trim())) return null;
  const value = Number(text.trim());
  return value >= 1 && value <= VIALS_MAX ? value : null;
}

/** Ready to save: the Fight Days (or save week), and a vials plan with its number for Donate X. */
export function draftComplete(draft: WarPlanDraft): boolean {
  return (draft.saveWeek || draft.days.length > 0) && draft.vials !== null && (draft.vials !== "donate_amount" || vialsAmount(draft.amount) !== null);
}

function sameAsSaved(draft: WarPlanDraft, plan: ClanDaysResponse | null): boolean {
  const saved = fromPlan(plan);
  return !!plan && plan.vials !== null && plan.vialsSource === "leaders" && draftComplete(draft) && saved.days.join(",") === draft.days.join(",") && saved.snipeDays.join(",") === draft.snipeDays.join(",") && saved.saveWeek === draft.saveWeek && saved.vials === draft.vials
    && (draft.vials !== "donate_amount" || vialsAmount(draft.amount) === plan?.vialsAmount) && saved.note === draft.note.trim();
}

/**
 * The form's picks, kept apart from what's saved: tapping only changes the form. A change of week
 * (or a save) starts again from the saved plan.
 */
export function useWarPlanDraft(target: WarPlanTarget) {
  const [edit, setEdit] = useState<{ week: string; draft: WarPlanDraft } | null>(null);
  const draft = edit?.week === target.week ? edit.draft : fromPlan(target.plan);
  return {
    draft,
    change: (update: (current: WarPlanDraft) => WarPlanDraft) => setEdit({ week: target.week, draft: update(draft) }),
    reset: () => setEdit(null),
  };
}

/** "Vials this week: Donate all", in the member's language. */
export function vialsLine(plan: Pick<ClanDaysResponse, "vials" | "vialsAmount"> | null, t: Translate): string {
  if (plan?.vials === "hold") return t("Vials this week: Hold all donations");
  if (plan?.vials === "donate_amount") return t("Vials this week: Donate {count} each", { count: (plan.vialsAmount ?? 0).toLocaleString() });
  if (plan?.vials === "donate_all") return t("Vials this week: Donate all");
  return t("Vials this week: not set yet");
}

const VIALS_CHOICES: { key: Vials; label: string }[] = [
  { key: "donate_all", label: "Donate all" },
  { key: "donate_amount", label: "Donate X" },
  { key: "hold", label: "Hold all donations" },
];

/**
 * Leaders' war plan form (War → This Week): the Fight Days or Save week, the vials plan (required),
 * an optional one-line note, and one Save button. During Days 1–5 of the war, saving pings members once.
 */
export function WarPlanForm({ target, draft, change, reset, now, votes, notify }: {
  target: WarPlanTarget;
  draft: WarPlanDraft;
  change: (update: (current: WarPlanDraft) => WarPlanDraft) => void;
  reset: () => void;
  now: Date;
  /** Members' votes for each day (index 0 = Day 1), when planning the next war. */
  votes?: number[] | null;
  notify?: (message: string, error?: boolean) => void;
}) {
  const t = useT();
  const pings = inPingWindow(target.week, now);
  const ready = draftComplete(draft);
  const saved = target.loaded && sameAsSaved(draft, target.plan);
  const busy = !target.loaded || target.saving;
  const post = target.plan?.post;
  const amountWrong = draft.vials === "donate_amount" && draft.amount.trim() !== "" && vialsAmount(draft.amount) === null;
  function toggleDay(day: number) {
    // A Fight Day can't also be a possible snipe day.
    change((current) => ({ ...current, saveWeek: false, snipeDays: current.snipeDays.filter((item) => item !== day), days: current.days.includes(day) ? current.days.filter((item) => item !== day) : [...current.days, day].sort((a, b) => a - b) }));
  }
  function toggleSnipeDay(day: number) {
    change((current) => ({ ...current, snipeDays: current.snipeDays.includes(day) ? current.snipeDays.filter((item) => item !== day) : [...current.snipeDays, day].sort((a, b) => a - b) }));
  }
  const snipeChoices = SPENDING_DAYS.filter((day) => !draft.days.includes(day));
  async function save() {
    const result = await target.savePlan(draft);
    if (!result) { notify?.(t("Please try again."), true); return; }
    reset();
    notify?.(t("War plan saved."));
  }
  async function retry() {
    const result = await target.retry();
    if (!result || result.post?.pingOwed || result.post?.updated === false) notify?.(t("Discord didn’t take it yet. Try again in a few minutes."), true);
    else notify?.(t("#war-plan is up to date."));
  }
  const chip = (key: string, on: boolean, onClick: () => void, children: ReactNode, extra = "", label?: string) =>
    <button key={key} type="button" className={`war-clan-day${extra}${on ? " on" : ""}`} aria-pressed={on} aria-label={label} disabled={busy} onClick={onClick}>{children}</button>;
  return <div className="war-plan-form">
    <div className="war-clan-day-list" role="group" aria-label={t("Fight Days")}>
      {SPENDING_DAYS.map((day) => chip(String(day), draft.days.includes(day), () => toggleDay(day), <>
        {draft.days.includes(day) ? <Check size={14} /> : <Plus size={14} />}{t("Day {day}", { day })}
        {!!votes?.[day - 1] && <span className="war-clan-day-votes">{votes[day - 1]}</span>}
      </>))}
      {/* A save week: leadership expects to lose this war, so there are no Fight Days and nobody spends. */}
      {chip("save", draft.saveWeek, () => change((current) => ({ ...current, saveWeek: !current.saveWeek, days: [], snipeDays: [] })), <><Shield size={14} />{t("Save week")}</>, " save")}
    </div>
    {/* Optional: a day that isn't a Fight Day where leadership may snipe, so members hold for it. */}
    {!draft.saveWeek && draft.days.length > 0 && snipeChoices.length > 0 && <fieldset className="war-plan-snipe">
      <legend>🎯 {t("Possible snipe day (optional)")}</legend>
      <div className="war-clan-day-list">
        {snipeChoices.map((day) => chip(`snipe-${day}`, draft.snipeDays.includes(day), () => toggleSnipeDay(day),
          <>{draft.snipeDays.includes(day) ? <Crosshair size={14} /> : <Plus size={14} />}{t("Day {day}", { day })}</>, " snipe", t("Possible snipe on Day {day}", { day })))}
      </div>
      <small>{t("Members hold that day unless a snipe is called and they join it. Snipers who check in don’t get a black mark.")}</small>
      {draft.snipeDays.length > 0 && <Link className="war-week-link" href="/snipes">{t("Create the snipe on the Snipes page")} <ArrowRight size={14} /></Link>}
    </fieldset>}
    <fieldset className="war-plan-vials">
      <legend>🧪 {t("Vials")}</legend>
      <div className="war-clan-day-list">
        {VIALS_CHOICES.map(({ key, label }) => chip(key, draft.vials === key, () => change((current) => ({ ...current, vials: key })), t(label)))}
      </div>
      {draft.vials === "donate_amount" && <label className="war-plan-amount">
        <input type="text" inputMode="numeric" pattern="[0-9]*" maxLength={6} value={draft.amount} disabled={busy} aria-invalid={amountWrong}
          onChange={(event) => { const value = event.target.value.replace(/\D/g, ""); change((current) => ({ ...current, amount: value })); }} />
        <span>{t("vials each")}</span>
      </label>}
      {amountWrong && <p className="war-plan-problem" role="alert">{t("Enter a whole number from 1 to 100,000.")}</p>}
      <label className="war-plan-note">
        <span>{t("Note for members (optional)")}</span>
        <input type="text" maxLength={NOTE_MAX} value={draft.note} disabled={busy}
          onChange={(event) => { const value = event.target.value.replace(/[\r\n]+/g, " "); change((current) => ({ ...current, note: value })); }} />
      </label>
    </fieldset>
    <div className="war-plan-save">
      {saved
        ? <span className="war-plan-saved"><Check size={15} />{t("Saved")}</span>
        : <button type="button" className="button primary" disabled={busy || !ready} onClick={() => void save()}>
          {pings ? t("Save and notify members") : t("Save plan")}
        </button>}
      {!saved && pings && <small>{t("Members get one ping in #war-plan.")}</small>}
      {!saved && !ready && <small>{t("Pick the Fight Days (or Save week) and the vials plan.")}</small>}
    </div>
    {post && (post.pingOwed || !post.updated) && <div className="war-plan-status" role="status">
      <p>{post.pingOwed ? t("Saved, but members haven’t been pinged yet.") : t("Saved. #war-plan will update shortly.")}</p>
      {post.pingOwed && <button type="button" className="button secondary small-button" disabled={busy} onClick={() => void retry()}><RefreshCw size={13} />{t("Try again")}</button>}
    </div>}
  </div>;
}
