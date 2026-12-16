"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { AlertTriangle, ArrowRight, Trophy } from "lucide-react";
import { useLanguage, useT, type Translate } from "@/lib/i18n";
import { formatWeek, numberFormat, RESOURCE_FIELDS } from "@/lib/resources";
import { changeTone, percentOfTypical, REPORT_WARS, typicalGains, standingGroups, STANDING_LABELS, watchReasons } from "@/lib/standings";
import type { ResourceChange, StandingRow, StandingsResponse } from "@/lib/types";
import "./standings.css";

const SHOWN = 5;

/** A signed number of war points: "+120,000" or "−340,000". */
export function signedPoints(value: number): string {
  const rounded = Math.round(value);
  return `${rounded > 0 ? "+" : rounded < 0 ? "−" : ""}${numberFormat(Math.abs(rounded))}`;
}

const LABELS = new Map<string, string>(RESOURCE_FIELDS.map(({ key, label }) => [key, label]));

/** The resources that changed, with "+2 more" as a button that shows the rest. */
export function ChangeList({ items, max = 3, typical }: { items: ResourceChange[]; max?: number; typical?: Map<string, number> }) {
  const t = useT();
  const [all, setAll] = useState(false);
  const shown = all ? items : items.slice(0, max);
  const list = shown.map((item, index) => <span key={item.key}>{index > 0 && ", "}
    <span className={`standings-change-${changeTone(item, typical)}`}>{signedPoints(item.amount)} {t(LABELS.get(item.key) ?? item.key)}</span></span>);
  if (all || items.length <= max) return <span className="standings-changes">{list}</span>;
  return <span className="standings-changes">{list}{" "}
    <button type="button" className="standings-more-button" onClick={() => setAll(true)} aria-label={t("Show all {count} resources", { count: items.length })}>
      {t("+{count} more", { count: items.length - max })}
    </button></span>;
}

/** This week's change for one member: the resources, "No change", or "Not saved yet". */
export function WeekChanges({ row, typical }: { row: StandingRow; typical?: Map<string, number> }) {
  const t = useT();
  if (row.weekChange === null) return <>{t("Not saved yet")}</>;
  return row.weekItems.length ? <ChangeList items={row.weekItems} typical={typical} /> : <>{t("No change")}</>;
}

/** How little a low contributor adds, and for how long: "35% of typical (avg 410,000 war points), low for 6 wars in a row, since Nov 2, 2026". */
export function lowLine(row: StandingRow, t: Translate, language?: string): string {
  const parts = [t("{percent}% of typical", { percent: percentOfTypical(row.war.score) ?? 0 })];
  if (row.war.averagePoints !== null && row.war.averagePoints !== undefined) parts[0] += ` ${t("(avg {points} war points a war)", { points: numberFormat(Math.round(row.war.averagePoints)) })}`;
  const streak = row.war.lowStreak ?? 0;
  if (streak >= 2 && row.war.lowSince) parts.push(t("low for {count} wars in a row, since {date}", { count: streak, date: formatWeek(new Date(row.war.lowSince).toISOString().slice(0, 10), language) }));
  else parts.push(t("bottom quarter in {count} of {total} wars", { count: row.war.bottomQuarter, total: row.war.counted }));
  return parts.join(", ");
}

/** A member's Spending Order reports in the last few wars: "Out of turn: 2, Early without asking: 1". */
export function reportLine(row: StandingRow, t: Translate): string {
  return [
    ...(row.recentOutOfTurn ? [t("Out of turn: {count}", { count: row.recentOutOfTurn })] : []),
    ...(row.recentEarlyNoAsk ? [t("Early without asking: {count}", { count: row.recentEarlyNoAsk })] : []),
  ].join(", ");
}

/** The clan's standings, loaded once for Home's warning and its card. */
export function useStandings(): StandingsResponse | null {
  const [report, setReport] = useState<StandingsResponse | null>(null);
  useEffect(() => {
    let current = true;
    fetch("/api/standings", { cache: "no-store" })
      .then((response) => response.ok ? response.json() as Promise<StandingsResponse> : null)
      .then((result) => { if (current && result) setReport(result); })
      .catch(() => undefined);
    return () => { current = false; };
  }, []);
  return report;
}

/**
 * Top of Home, for a member on the Needs to step up or Hoarding list: leaders are watching, and
 * members who stay on the list may be removed. It can't be closed; it goes once they're off the list.
 */
export function StandingsAlert({ meId, report }: { meId: string; report: StandingsResponse | null }) {
  const t = useT();
  const reasons = watchReasons(report?.rows.find((row) => row.member.id === meId));
  if (!reasons.length) return null;
  return <section className="home-card standings-alert" role="alert" aria-labelledby="standings-alert-title">
    <h2 id="standings-alert-title"><AlertTriangle size={20} aria-hidden="true" />{t("Leaders are watching")}</h2>
    {reasons.includes("low") && <p>{t("You’re on the clan’s Needs to step up list: your war scores are well below a typical member’s. Score more on the Fight Days, or you may be removed from the clan.")}</p>}
    {reasons.includes("hoarding") && <p>{t("You’re on the clan’s Hoarding list: you hold a lot and barely use it in wars. Spend it on the Fight Days, or you may be removed from the clan.")}</p>}
    {reasons.includes("spending") && <p>{t("Leaders reported you more than once in the last {wars} wars for spending out of turn or early without asking. Follow the Spending Order and ask before you spend early, or you may be removed from the clan.", { wars: REPORT_WARS })}</p>}
    <p className="standings-alert-note">{t("This stays here until you’re off the list.")}</p>
    <Link className="home-link" href="/spending-order">{t("Spending Order")}<ArrowRight size={15} /></Link>
  </section>;
}

/**
 * Home: where you stand, the clan's top contributors, and who needs to step up, is hoarding, or
 * spent in a save week. Everyone sees the same names, so the clan can keep itself on track.
 */
export function HomeStandings({ meId, report }: { meId: string; report: StandingsResponse | null }) {
  const t = useT();
  const { language } = useLanguage();
  if (!report || !report.rows.length) return null;
  const mine = report.rows.find((row) => row.member.id === meId);
  const groups = standingGroups(report.rows);
  const names = (rows: StandingRow[]) => {
    const shown = rows.slice(0, SHOWN).map((row) => row.member.username).join(", ");
    return rows.length > SHOWN ? `${shown} ${t("+{count} more", { count: rows.length - SHOWN })}` : shown;
  };
  const people = (label: string, rows: StandingRow[], detail: (row: StandingRow) => ReactNode) => rows.length > 0 && <div className="standings-group">
    <strong className="tone-bad">{label}</strong>
    <ul>
      {rows.slice(0, SHOWN).map((row) => <li key={row.member.id}><b>{row.member.username}</b>: {detail(row)}</li>)}
      {rows.length > SHOWN && <li className="standings-more">{t("+{count} more", { count: rows.length - SHOWN })}</li>}
    </ul>
  </div>;
  return <section className="home-card home-standings" aria-labelledby="home-standings-title">
    <div className="home-card-head"><h2 id="home-standings-title" className="home-kicker"><Trophy size={19} />{t("Clan standings")}</h2></div>
    {mine && <div className="standings-me">
      <p><strong>{t("You")}</strong> · {mine.war.score === null ? t("No wars yet") : t("War score: {percent}% of a typical member", { percent: percentOfTypical(mine.war.score)! })}
        {" · "}{mine.low ? t("Needs to step up") : t(STANDING_LABELS[mine.level])}</p>
      <p>{t("Your resources since last week:")} <WeekChanges row={mine} typical={typicalGains(report.rows)} /></p>
    </div>}
    {groups.top.length > 0 && <p className="standings-line tone-good"><strong>{t("Top contributors:")}</strong> {names(groups.top)}</p>}
    {people(t("Needs to step up:"), groups.stepUp, (row) => lowLine(row, t, language))}
    {groups.hoarding.length > 0 && <p className="standings-line tone-bad"><strong>{t("Hoarding:")}</strong> {names(groups.hoarding)}</p>}
    {people(t("Spent in the save week:"), groups.spentInSaveWeek, (row) => row.saveWeekItems.length ? <ChangeList items={row.saveWeekItems} /> : signedPoints(-(row.saveWeekSpent ?? 0)))}
    {people(t("Broke the Spending Order (last {wars} wars):", { wars: REPORT_WARS }), groups.reported, (row) => reportLine(row, t))}
    <p className="standings-legend">{t("War score: their war points against a typical member’s (100% = typical). Good saver: keeps a big pile and uses it in wars. Hoarding: a big pile that keeps growing and is barely used in wars.")}</p>
    <Link className="home-link" href="/standings">{t("See everyone")}<ArrowRight size={15} /></Link>
  </section>;
}
