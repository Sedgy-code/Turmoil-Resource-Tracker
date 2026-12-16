"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle, ArrowRight, Trophy } from "lucide-react";
import { useT } from "@/lib/i18n";
import { numberFormat } from "@/lib/resources";
import { percentOfTypical, standingGroups, STANDING_LABELS, watchReasons } from "@/lib/standings";
import type { StandingRow, StandingsResponse } from "@/lib/types";
import "./standings.css";

const SHOWN = 5;

/** A signed number of war points: "+120,000" or "−340,000". */
export function signedPoints(value: number): string {
  const rounded = Math.round(value);
  return `${rounded > 0 ? "+" : rounded < 0 ? "−" : ""}${numberFormat(Math.abs(rounded))}`;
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
  if (!report || !report.rows.length) return null;
  const mine = report.rows.find((row) => row.member.id === meId);
  const groups = standingGroups(report.rows);
  const names = (rows: StandingRow[]) => {
    const shown = rows.slice(0, SHOWN).map((row) => row.member.username).join(", ");
    return rows.length > SHOWN ? `${shown} ${t("+{count} more", { count: rows.length - SHOWN })}` : shown;
  };
  const line = (label: string, rows: StandingRow[], tone: string) => rows.length > 0 && <p className={`standings-line ${tone}`}><strong>{label}</strong> {names(rows)}</p>;
  return <section className="home-card home-standings" aria-labelledby="home-standings-title">
    <div className="home-card-head"><h2 id="home-standings-title" className="home-kicker"><Trophy size={19} />{t("Clan standings")}</h2></div>
    {mine && <p className="standings-me">
      <strong>{t("You")}</strong>{" "}
      {mine.war.score === null ? t("No wars yet") : t("{percent}% of typical", { percent: percentOfTypical(mine.war.score)! })}
      {" · "}{mine.low ? t("Needs to step up") : t(STANDING_LABELS[mine.level])}
      {mine.weekChange !== null && <>{" · "}{t("This week {points}", { points: signedPoints(mine.weekChange) })}</>}
    </p>}
    {line(t("Top contributors:"), groups.top, "tone-good")}
    {line(t("Needs to step up:"), groups.stepUp, "tone-bad")}
    {line(t("Hoarding:"), groups.hoarding, "tone-bad")}
    {line(t("Spent in the save week:"), groups.spentInSaveWeek, "tone-bad")}
    <Link className="home-link" href="/standings">{t("See everyone")}<ArrowRight size={15} /></Link>
  </section>;
}
