"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, Trophy } from "lucide-react";
import { useT } from "@/lib/i18n";
import { numberFormat } from "@/lib/resources";
import { percentOfTypical, standingGroups, STANDING_LABELS } from "@/lib/standings";
import type { StandingRow, StandingsResponse } from "@/lib/types";
import "./standings.css";

const SHOWN = 5;

/** A signed number of war points: "+120,000" or "−340,000". */
export function signedPoints(value: number): string {
  const rounded = Math.round(value);
  return `${rounded > 0 ? "+" : rounded < 0 ? "−" : ""}${numberFormat(Math.abs(rounded))}`;
}

/**
 * Home: where you stand, the clan's top contributors, and who needs to step up, is hoarding, or
 * spent in a save week. Everyone sees the same names, so the clan can keep itself on track.
 */
export function HomeStandings({ meId }: { meId: string }) {
  const t = useT();
  const [report, setReport] = useState<StandingsResponse | null>(null);
  useEffect(() => {
    let current = true;
    fetch("/api/standings", { cache: "no-store" })
      .then((response) => response.ok ? response.json() as Promise<StandingsResponse> : null)
      .then((result) => { if (current && result) setReport(result); })
      .catch(() => undefined);
    return () => { current = false; };
  }, []);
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
