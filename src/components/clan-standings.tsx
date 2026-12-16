"use client";

import { useEffect, useState } from "react";
import { LoaderCircle } from "lucide-react";
import { useT } from "@/lib/i18n";
import { RECENT_WARS } from "@/lib/low-contributors";
import { percentOfTypical, standingGroups, STANDING_LABELS } from "@/lib/standings";
import type { StandingRow, StandingsResponse } from "@/lib/types";
import { MemberAvatar, MemberName } from "./member-identity";
import { signedPoints } from "./home-standings";
import "./hoarding-watch.css";
import "./standings.css";

type Filter = "all" | "top" | "stepUp" | "hoarding";

/** Clan → Standings: every member's war score, weekly gain or loss, strikes and black marks. */
export function ClanStandings({ meId }: { meId: string }) {
  const t = useT();
  const [report, setReport] = useState<StandingsResponse | null>(null);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [tries, setTries] = useState(0);
  useEffect(() => {
    let current = true;
    setError("");
    fetch("/api/standings", { cache: "no-store" })
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "Please try again.");
        if (current) setReport(result as StandingsResponse);
      })
      .catch((e) => { if (current) setError(e instanceof Error ? e.message : "Please try again."); });
    return () => { current = false; };
  }, [tries]);
  if (!report) return <section className="panel hoard-state">{error
    ? <><p>{t(error)}</p><button className="button primary" onClick={() => setTries((count) => count + 1)}>{t("Try again")}</button></>
    : <LoaderCircle size={24} className="spin" />}</section>;
  const groups = standingGroups(report.rows);
  const shown: StandingRow[] = filter === "top" ? groups.top : filter === "stepUp" ? groups.stepUp : filter === "hoarding" ? groups.hoarding : report.rows;
  const typical = (score: number | null) => score === null ? "—" : t("{percent}% of typical", { percent: percentOfTypical(score)! });
  const tab = (key: Filter, label: string, count: number) =>
    <button className={filter === key ? "active" : ""} onClick={() => setFilter(key)}>{label}<span>{count}</span></button>;
  return <div className="hoard-page">
    <p className="standings-intro">{t("War score compares each war with the clan’s middle score (100% = typical), across every war since each member joined. “This week” is their latest save against last week’s, in war points.")}</p>
    <div className="table-tabs hoard-tabs">
      {tab("all", t("Everyone"), report.rows.length)}
      {tab("top", t("Top contributors"), groups.top.length)}
      {tab("stepUp", t("Needs to step up"), groups.stepUp.length)}
      {tab("hoarding", t("Hoarding"), groups.hoarding.length)}
    </div>
    {shown.length === 0 ? <section className="panel hoard-state"><p>{t("Nobody here right now.")}</p></section> : <ol className="panel standings-list">
      {shown.map((row) => <li key={row.member.id} className={`standings-row${row.member.id === meId ? " standings-mine" : ""}`}>
        <div className="standings-who">
          <MemberAvatar member={row.member} small />
          <strong><MemberName member={row.member} /></strong>
          {row.low && <span className="hoard-level hoard-level-high">{t(row.lowContributions ? "Low Contributions" : "Needs to step up")}</span>}
          {row.level !== "ok" && <span className={`hoard-level ${row.level === "saver" ? "hoard-level-ok" : row.level === "high" ? "hoard-level-high" : "hoard-level-watch"}`}>{t(STANDING_LABELS[row.level])}</span>}
          {row.saveWeekSpent !== null && <span className="hoard-level hoard-level-high">{t("Spent in the save week")} {signedPoints(-row.saveWeekSpent)}</span>}
          {row.strikes > 0 && <span className="hoard-level hoard-level-high">{t("Strikes: {count}", { count: row.strikes })}</span>}
          {row.blackMarks > 0 && <span className="hoard-level hoard-level-high">{t("Black marks: {count}", { count: row.blackMarks })}</span>}
        </div>
        <p className="standings-facts">
          <span>{t("All wars")} <b>{typical(row.war.score)}</b></span>
          <span>{t("Last {wars} wars", { wars: RECENT_WARS })} <b>{typical(row.war.recentScore)}</b></span>
          <span>{t("This week")} <b className={row.weekChange !== null && row.weekChange < 0 ? "standings-loss" : undefined}>{row.weekChange === null ? t("Not saved yet") : signedPoints(row.weekChange)}</b></span>
        </p>
      </li>)}
    </ol>}
  </div>;
}
