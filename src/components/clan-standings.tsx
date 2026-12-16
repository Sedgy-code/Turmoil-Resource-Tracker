"use client";

import { useEffect, useState } from "react";
import { LoaderCircle } from "lucide-react";
import { useLanguage, useT } from "@/lib/i18n";
import { RESOURCE_FIELDS } from "@/lib/resources";
import { RECENT_WARS } from "@/lib/low-contributors";
import { byResource, changeTone, percentOfTypical, resourceChange, standingGroups, typicalGains, worstFirst, STANDING_LABELS } from "@/lib/standings";
import type { StandingRow, StandingsResponse } from "@/lib/types";
import { MemberAvatar, MemberName } from "./member-identity";
import { ChangeList, lowLine, signedPoints, WeekChanges } from "./home-standings";
import "./hoarding-watch.css";
import "./standings.css";

type Filter = "all" | "top" | "stepUp" | "hoarding" | "reported";

/** Clan → Standings: every member's war score, weekly gain or loss, strikes and black marks. */
export function ClanStandings({ meId }: { meId: string }) {
  const t = useT();
  const { language } = useLanguage();
  const [report, setReport] = useState<StandingsResponse | null>(null);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [sortKey, setSortKey] = useState("");
  const [way, setWay] = useState<"used" | "gained">("used");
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
  const usualGains = typicalGains(report.rows);
  const listed: StandingRow[] = filter === "top" ? groups.top : filter === "stepUp" ? groups.stepUp : filter === "hoarding" ? worstFirst(groups.hoarding) : filter === "reported" ? groups.reported : worstFirst(report.rows);
  const shown = sortKey ? byResource(listed, sortKey, way) : listed;
  const sortLabel = RESOURCE_FIELDS.find((field) => field.key === sortKey)?.label ?? "";
  const typical = (score: number | null) => score === null ? "—" : t("{percent}% of typical", { percent: percentOfTypical(score)! });
  const tab = (key: Filter, label: string, count: number) =>
    <button className={filter === key ? "active" : ""} onClick={() => setFilter(key)}>{label}<span>{count}</span></button>;
  return <div className="hoard-page">
    <p className="standings-intro">{t("War score compares each war with the clan’s middle score (100% = typical), across every war since each member joined. “Resources since last week” shows what went up or down between their last save last week and their latest save.")}</p>
    <div className="table-tabs hoard-tabs">
      {tab("all", t("Everyone"), report.rows.length)}
      {tab("top", t("Top contributors"), groups.top.length)}
      {tab("stepUp", t("Needs to step up"), groups.stepUp.length)}
      {tab("hoarding", t("Hoarding"), groups.hoarding.length)}
      {tab("reported", t("Broke the order"), groups.reported.length)}
    </div>
    <div className="standings-sort">
      <label>{t("Sort by")}
        <select value={sortKey} onChange={(event) => setSortKey(event.target.value)}>
          <option value="">{t("Worst first")}</option>
          {RESOURCE_FIELDS.filter((field) => field.key !== "potions").map((field) => <option key={field.key} value={field.key}>{t(field.label)}</option>)}
        </select>
      </label>
      {sortKey && <div className="standings-sort-way" role="group" aria-label={t("Sort by")}>
        <button type="button" aria-pressed={way === "used"} onClick={() => setWay("used")}>{t("Used most")}</button>
        <button type="button" aria-pressed={way === "gained"} onClick={() => setWay("gained")}>{t("Gained most")}</button>
      </div>}
    </div>
    {shown.length === 0 ? <section className="panel hoard-state"><p>{t("Nobody here right now.")}</p></section> : <ol className="panel standings-list">
      {shown.map((row) => <li key={row.member.id} className={`standings-row${row.member.id === meId ? " standings-mine" : ""}`}>
        <div className="standings-who">
          <MemberAvatar member={row.member} small />
          <strong><MemberName member={row.member} /></strong>
          {row.low && <span className="hoard-level hoard-level-high">{t(row.lowContributions ? "Low Contributions" : "Needs to step up")}</span>}
          {row.level !== "ok" && <span className={`hoard-level ${row.level === "saver" ? "hoard-level-ok" : row.level === "high" ? "hoard-level-high" : "hoard-level-watch"}`}>{t(STANDING_LABELS[row.level])}</span>}
          {row.saveWeekSpent !== null && <span className="hoard-level hoard-level-high">{t("Spent in the save week")}</span>}
          {row.strikes > 0 && <span className="hoard-level hoard-level-high">{t("Strikes: {count}", { count: row.strikes })}</span>}
          {row.blackMarks > 0 && <span className="hoard-level hoard-level-high">{t("Black marks: {count}", { count: row.blackMarks })}</span>}
          {row.outOfTurn > 0 && <span className="hoard-level hoard-level-high">{t("Out of turn: {count}", { count: row.outOfTurn })}</span>}
          {row.earlyNoAsk > 0 && <span className="hoard-level hoard-level-high">{t("Early without asking: {count}", { count: row.earlyNoAsk })}</span>}
        </div>
        {sortKey && <p className="standings-facts standings-picked">{t("{resource} since last week:", { resource: t(sortLabel) })}{" "}
          <b>{(() => { const amount = resourceChange(row, sortKey); return amount === null ? t("Not saved yet")
            : <span className={`standings-change-${amount === 0 ? "none" : changeTone({ key: sortKey as never, amount }, usualGains)}`}>{signedPoints(amount)}</span>; })()}</b></p>}
        <p className="standings-facts">
          <span>{t("All wars")} <b>{typical(row.war.score)}</b></span>
          <span>{t("Last {wars} wars", { wars: RECENT_WARS })} <b>{typical(row.war.recentScore)}</b></span>
        </p>
        <p className="standings-facts"><span>{t("Resources since last week:")} <b><WeekChanges row={row} typical={usualGains} /></b></span></p>
        {row.low && <p className="standings-facts standings-detail">{lowLine(row, t, language)}</p>}
        {row.saveWeekSpent !== null && <p className="standings-facts standings-detail">{t("Spent in the save week:")} {row.saveWeekItems.length ? <ChangeList items={row.saveWeekItems} max={6} /> : signedPoints(-row.saveWeekSpent)}</p>}
      </li>)}
    </ol>}
  </div>;
}
