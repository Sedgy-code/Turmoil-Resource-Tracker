"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import {
  ArrowDown,
  ArrowDownToLine,
  ArrowRight,
  ArrowUp,
  ArrowUpDown,
  ArrowUpRight,
  ChevronsUp,
  CircleAlert,
  Clipboard,
  Crosshair,
  LayoutGrid,
  Search,
  SlidersHorizontal,
  Sparkles,
  Table2,
  Trophy,
  Users,
} from "lucide-react";
import { ASCENSIONS_UPDATED, PILLAR_LABELS } from "@/lib/ascension";
import { downloadRows } from "@/lib/csv";
import { useLanguage, useT } from "@/lib/i18n";
import { utcDateTime } from "@/lib/war-calendar";
import { filterPlanningIssues, memberPlanningIssues, type PlanningIssueKey } from "@/lib/planning-completeness";
import { EMPTY_RESOURCES, RESOURCE_FIELDS, numberFormat, type ResourceKey } from "@/lib/resources";
import type { AscensionPillar, AscensionsResponse, DashboardResponse, Member, WarEstimate, WarRates, WarTech } from "@/lib/types";
import { WAR_ACTIVITIES, boostedRates, estimateWar, warBoost } from "@/lib/war";
import { ContributionCards } from "./contribution-cards";
import { TermHelp } from "./first-visit";
import { Freshness } from "./freshness";
import { MemberAvatar as Avatar, MemberName, MemberTitle } from "./member-identity";
import { MissingDataIndicator } from "./missing-data-indicator";
import missingDataStyles from "./missing-data-indicator.module.css";
import { MonthlyAwardsPanel } from "./monthly-awards";
import { MyPlaces } from "./my-places";
import { useRecognition } from "./recognition";
import { RESOURCE_ICONS } from "./resource-icons";
import { SnipeChampions } from "./snipe-champions";
import { dashboardResources } from "./war-resources";

interface ClanTotalsProps {
  data: DashboardResponse;
  week: string;
  snapshotId: string | null;
  admin: boolean;
  warRates: WarRates;
  warTech: WarTech | undefined;
  notify: (message: string, error?: boolean) => void;
}

/** Clan → Rankings: your places pinned on top, then the clan's shared progress, last month's stars and every board. */
export function ClanRankings(props: ClanTotalsProps) {
  const t = useT();
  return <>
    <MyPlaces data={props.data} compact action={<Link className="home-link" href="/me">{t("Me")}<ArrowRight size={15} aria-hidden="true" /></Link>} />
    <div className="clan-totals"><ClanTotals {...props}>
      <MonthlyAwardsPanel members={props.data.members} />
      <SnipeChampions members={props.data.members} />
    </ClanTotals></div>
  </>;
}

/** The clan's totals and every member's numbers (on Clan, and on Home when looking at a past week). */
export function ClanTotals({ data, week, snapshotId, admin, warRates, warTech, notify, children }: ClanTotalsProps & { children?: ReactNode }) {
  const t = useT();
  let dashboardWar: ReturnType<typeof estimateWar> | null = null;
  let warEstimateError = "";
  try { dashboardWar = estimateWar(data.entries, warRates, WAR_ACTIVITIES.map(({ key }) => key), data.live === false ? "historical" : "current", warBoost(warTech, null)); }
  catch (e) { warEstimateError = (e as Error).message; }
  function downloadCsv() {
    // Clan totals first, then one row per member, so it opens straight in a spreadsheet.
    const names = new Map(data.members.map((member) => [member.id, member.username]));
    downloadRows(`turmoil-resources-${week}.csv`, [
      ["Member", ...RESOURCE_FIELDS.map(({ label }) => label), "Last updated"],
      ["CLAN TOTAL", ...RESOURCE_FIELDS.map(({ key }) => data.totals[key as ResourceKey] ?? 0), ""],
      ...data.entries
        .slice()
        .sort((a, b) => (names.get(a.memberId) ?? "").localeCompare(names.get(b.memberId) ?? ""))
        .map((entry) => [names.get(entry.memberId) ?? entry.updatedBy.username, ...RESOURCE_FIELDS.map(({ key }) => entry.resources[key as ResourceKey] ?? 0), entry.updatedAt]),
    ]);
    notify(t("Weekly totals exported as CSV."));
  }
  async function copyTotals() {
    try {
      await navigator.clipboard.writeText(
        `Turmoil · Week of ${week}\n${RESOURCE_FIELDS.map(({ key, label }) => `${label}: ${numberFormat(data.totals[key as ResourceKey])}`).join("\n")}`,
      );
      notify(t("Clan totals copied to your clipboard."));
    } catch {
      notify(t("Clipboard unavailable. Use Export CSV instead."), true);
    }
  }
  return <>
    <div className="section-heading">
      <div>
        <h2>
          {t(data.live === false ? "Saved weekly arsenal" : "The clan’s current arsenal")}{" "}
          <span className="live-badge">
            <i />
            {t(data.live === false ? "READ-ONLY HISTORY" : "LIVE TOTALS")}
          </span>
        </h2>
        <p>{t(data.live === false ? "Totals as they were saved that week." : "Everyone’s saved resources added together.")}</p>
      </div>
      {admin && <div className="section-actions">
        <button className="button subtle" onClick={copyTotals}>
          <Clipboard size={15} />
          <span>{t("Copy totals")}</span>
        </button>
        <button className="button secondary" onClick={downloadCsv}>
          <ArrowDownToLine size={15} />
          {t("Export CSV")}
        </button>
      </div>}
    </div>
    {warEstimateError && <div className="error-banner" role="alert">{t("War estimate unavailable:")} {t(warEstimateError)}</div>}
    <ClanArsenal data={data} estimate={dashboardWar} rates={boostedRates(warRates, warBoost(warTech, null))} estimateError={warEstimateError} snapshotId={snapshotId} />
    {children}
    <MemberResources data={data} week={week} admin={admin} snapshotId={snapshotId} />
  </>;
}

function WarPointRange({ minimum, maximum }: { minimum: number | null; maximum: number | null }) {
  const t = useT();
  return (
    <div className="war-point-range">
      <div><span>{t("Low estimate")}</span><strong>{minimum === null ? "--" : numberFormat(minimum)}</strong></div>
      <div><span>{t("High estimate")}</span><strong>{maximum === null ? "--" : numberFormat(maximum)}</strong></div>
    </div>
  );
}

function ClanArsenal({ data, estimate, rates, estimateError, snapshotId }: { data: DashboardResponse; estimate: WarEstimate | null; rates: WarRates; estimateError: string; snapshotId: string | null }) {
  const t = useT();
  const quantity = (activity: WarEstimate["rows"][number]["activity"]) => estimate?.rows.find((row) => row.activity === activity)?.quantity ?? 0;
  const points = (...activities: WarEstimate["rows"][number]["activity"][]) => estimate?.rows.filter((row) => activities.includes(row.activity)).reduce((total, row) => total + row.minimum, 0) ?? 0;
  const expected = (value: number) => new Intl.NumberFormat("en-US", { maximumFractionDigits: 3 }).format(value);
  const live = data.live !== false;
  const chanceEntries = data.entries.filter((entry) => entry.planningDetails?.calculationVersion === 2 || entry.planningDetails?.extraMountChancePercent !== undefined || entry.planningDetails?.extraPetSummonPercent !== undefined).length;
  const chanceHistory = live || chanceEntries > 0;
  const mixedHistory = !live && chanceEntries > 0 && chanceEntries < data.entries.length;
  const incompleteMembers = memberPlanningIssues(data);
  const membersMissingCosts = filterPlanningIssues(incompleteMembers, ["fiveSkills", "mount"]);
  // Phones and tablets show a row of small picture buttons; tapping one opens that resource's card.
  const [shown, setShown] = useState<ResourceKey | null>(null);
  return (
    <>
      <article className="stat-card arsenal-summary arsenal-total">
        <div className="arsenal-summary-head">
          <div className="stat-label"><span className="resource-icon gold"><Sparkles size={19} /></span><span>{t("Total Potential War Points")}</span><TermHelp term="warPoints" /></div>
          <p className="arsenal-summary-copy">{t("The clan’s combined war estimate")}</p>
        </div>
        <WarPointRange minimum={estimateError ? null : estimate?.minimum ?? 0} maximum={estimateError ? null : estimate?.maximum ?? 0} />
        <div className="arsenal-summary-footer">
          <MissingDataIndicator members={incompleteMembers} label={t(membersMissingCosts.length > 0
            ? "Some summon costs are missing. This total is incomplete."
            : "Add missing extra chances to include all bonus points.")} />
          <Link className="arsenal-planner-link" href={`/war-points${data.live === false ? `?week=${data.week}${snapshotId ? `&snapshot=${encodeURIComponent(snapshotId)}` : ""}` : ""}`}>{t("View war calculator")} <ArrowRight size={14} /></Link>
        </div>
      </article>
    <div className="arsenal-tiles" role="group" aria-label={t("Clan totals")}>
      {dashboardResources.map(({ key, label, icon: TileIcon, color }) => (
        <button key={key} type="button" className={`arsenal-tile ${color}`} aria-pressed={shown === key} aria-label={t(label)} title={t(label)} onClick={() => setShown(shown === key ? null : key)}>
          <TileIcon size={32} />
        </button>
      ))}
    </div>
    {!shown && <p className="arsenal-tap-hint">{t("Tap an icon to see the clan’s totals.")}</p>}
    <div className="stat-grid arsenal-grid arsenal-row">
      {dashboardResources.map(({ key, label, icon: StatIcon, color }) => {
        const cardPoints = key === "skillTickets" ? points("skillSummons")
          : key === "mountKeys" ? points("mountSummons", "newMountMerges")
            : key === "eggsPetsTotal" ? points("eggMerges", "eggSummonMerges")
              : key === "mountsToMerge" ? points("mountMerges") : points("hammers");
        const cardIssues = filterPlanningIssues(incompleteMembers, key === "skillTickets" ? ["fiveSkills"] : key === "mountKeys" ? ["mount", "extraMountChancePercent"] : key === "eggsPetsTotal" ? ["extraPetSummonPercent"] : []);
        const missingCosts = filterPlanningIssues(cardIssues, ["fiveSkills", "mount"]).length;
        const missingChances = filterPlanningIssues(cardIssues, ["extraMountChancePercent", "extraPetSummonPercent"]).length;
        return (
          <article className={`stat-card arsenal-card arsenal-${key}${shown === key ? " shown" : ""}`} key={key}>
            <div className="stat-label"><span className={`resource-icon ${color}`}><StatIcon size={26} /></span><span>{t(label)}</span></div>
            <strong className="stat-number">{numberFormat(data.totals[key])}</strong>
            <div className="stat-war-points">
              <span className="war-points-label">{t("Potential clan war points")}</span>
              {key === "hammers" ? <WarPointRange minimum={estimateError ? null : cardPoints} maximum={estimateError ? null : estimate?.rows.find((row) => row.activity === "hammers")?.maximum ?? 0} /> : <strong className="war-points-total">{estimateError ? "--" : numberFormat(cardPoints)}</strong>}
            </div>
            <MissingDataIndicator members={cardIssues} label={missingCosts > 0
              ? `${t("Incomplete: {count} member(s) missing a summon cost.", { count: missingCosts })}${missingChances > 0 ? ` ${t("Extra chances are also missing.")}` : ""}`
              : t("{count} member(s) missing an extra chance, so bonus points are incomplete.", { count: missingChances })} />
            <details className="arsenal-more">
            <summary>{t("Details")}</summary>
            <div className="arsenal-details">
              {key === "skillTickets" && <div className="arsenal-metric"><span>{t("Total skill summons")}</span><strong>{estimateError ? "--" : numberFormat(quantity("skillSummons"))}</strong></div>}
              {key === "mountKeys" && <>
                <div className="arsenal-metric"><span>{t("Total mount summons")}</span><strong>{estimateError ? "--" : numberFormat(quantity("mountSummons"))}</strong></div>
                <div className="arsenal-metric"><span>{t(mixedHistory ? "Bonus / planned new merges" : chanceHistory ? "Expected bonus merges" : "Planned new merges")}</span><strong>{estimateError ? "--" : expected(quantity("newMountMerges"))}</strong></div>
              </>}
              {key === "eggsPetsTotal" && <>
                <div className="arsenal-metric"><span>{t("Eggshells total")}</span><strong>{numberFormat(data.totals.eggshellsTotal)}</strong></div>
                {!live && <div className="arsenal-metric"><span>{t("Saved existing merges")}</span><strong>{estimateError ? "--" : numberFormat(quantity("eggMerges"))}</strong></div>}
                <div className="arsenal-metric"><span>{t(mixedHistory ? "Extra / planned pet merges" : chanceHistory ? "Expected extra pet merges" : "Planned summon/merge actions")}</span><strong>{estimateError ? "--" : expected(quantity("eggSummonMerges"))}</strong></div>
              </>}
              {key === "mountsToMerge" && <p className="arsenal-note">{t("Mounts you already have. Bonus mounts are counted under Mount Keys.")}</p>}
              {key === "hammers" && (() => {
                // The clan's average per hammer: members' forge levels make it exact, the rest use the general range.
                const row = estimate?.rows.find((item) => item.activity === "hammers");
                const [min, max] = row && row.quantity > 0
                  ? [Math.round(row.minimum / row.quantity * 10) / 10, Math.round(row.maximum / row.quantity * 10) / 10]
                  : [rates.hammersMin, rates.hammersMax];
                return <p className="arsenal-note">{min === max ? t("{points} points per hammer.", { points: numberFormat(min) }) : t("{min}–{max} points per hammer.", { min: numberFormat(min), max: numberFormat(max) })}</p>;
              })()}
              {(key === "skillTickets" || key === "mountKeys") && <p className="arsenal-note">{t("Whole summons, worked out for each member.")}{key === "mountKeys" && chanceHistory ? ` ${t("Bonus merges use each member’s extra mount chance.")}` : ""}</p>}
              {key === "eggsPetsTotal" && <p className="arsenal-note">{t(mixedHistory ? "Older entries keep their original counts; newer ones use totals and extra chances." : chanceHistory ? "All eggs/pets can be merged. Extra pets = eggshells ÷ 100 × each member’s extra chance." : "This week keeps its original saved merge counts.")}</p>}
              <p className="war-points-note">{key === "skillTickets" ? t("{points} points per skill summon.", { points: numberFormat(rates.skillSummons) })
                : key === "mountKeys" ? t("Summons {summon} + bonus merges {bonus} points each.", { summon: numberFormat(rates.mountSummons), bonus: numberFormat(rates.newMountMerges) })
                  : key === "eggsPetsTotal" ? t("Existing merges {existing} + extra pet merges {extra} points each.", { existing: numberFormat(rates.eggMerges), extra: numberFormat(rates.eggSummonMerges) })
                    : key === "mountsToMerge" ? t("{points} points per existing mount merge.", { points: numberFormat(rates.mountMerges) }) : t("Shows the lowest and highest hammer estimate.")}</p>
            </div>
            </details>
          </article>
        );
      })}
    </div>
    </>
  );
}

/** Which table column each missing detail belongs to, so only that box is marked. */
const CELL_ISSUES: Partial<Record<ResourceKey, PlanningIssueKey[]>> = {
  skillTickets: ["fiveSkills"],
  mountKeys: ["mount", "extraMountChancePercent"],
  eggshellsTotal: ["extraPetSummonPercent"],
};

/** Remembers, on this device, whether Member contributions shows cards or the full table. */
const CONTRIBUTION_VIEW_KEY = "turmoil-contributions-view";

/** Who is ascending in a clan week (memberId → what), for the member table. */
function useAscending(week: string): Map<string, AscensionPillar[]> {
  const [state, setState] = useState<{ week: string; members: Map<string, AscensionPillar[]> } | null>(null);
  useEffect(() => {
    let cancelled = false;
    const load = () => fetch(`/api/ascensions?week=${week}`, { cache: "no-store" })
      .then((response) => response.ok ? response.json() as Promise<AscensionsResponse> : Promise.reject())
      .then((result) => { if (!cancelled) setState({ week, members: new Map(result.ascending.map((item) => [item.memberId, item.pillars])) }); })
      .catch(() => { if (!cancelled) setState((current) => current?.week === week ? current : { week, members: new Map() }); });
    void load();
    // Your own answer on Home changes the list straight away.
    window.addEventListener(ASCENSIONS_UPDATED, load);
    return () => { cancelled = true; window.removeEventListener(ASCENSIONS_UPDATED, load); };
  }, [week]);
  return state?.week === week ? state.members : new Map();
}

function MemberResources({
  data,
  week,
  admin,
  snapshotId,
}: {
  data: DashboardResponse;
  week: string;
  admin: boolean;
  snapshotId: string | null;
}) {
  const { t, language } = useLanguage();
  const [search, setSearch] = useState("");
  const [tab, setTab] = useState("all");
  const ascending = useAscending(week);
  // Cards (one per resource) or the full table; each device remembers its choice.
  const [view, setView] = useState<"cards" | "table">(() => {
    try { return window.localStorage.getItem(CONTRIBUTION_VIEW_KEY) === "table" ? "table" : "cards"; } catch { return "cards"; }
  });
  const [options, setOptions] = useState(false);
  const chooseView = (next: "cards" | "table") => {
    setView(next);
    try { window.localStorage.setItem(CONTRIBUTION_VIEW_KEY, next); } catch { /* private mode: this visit only */ }
  };
  const clearFilters = () => { setSearch(""); setTab("all"); };
  type ContributionSort = "username" | "updatedAt" | "snipes" | "war" | ResourceKey;
  const { data: recognitionData } = useRecognition();
  const snipeCount = (memberId: string) => recognitionData?.snipes.recent[memberId] ?? 0;
  const warPoints = (memberId: string) => recognitionData?.latestWar?.points[memberId];
  const [sort, setSort] = useState<{ key: ContributionSort; direction: "asc" | "desc" }>({ key: "username", direction: "asc" });
  const entries = new Map(data.entries.map((entry) => [entry.memberId, entry]));
  const incompleteMembers = memberPlanningIssues(data);
  const incompleteByMember = new Map(incompleteMembers.map((member) => [member.memberId, member]));
  const changeSort = (key: ContributionSort) => setSort((old) => ({
    key,
    direction: old.key === key ? (old.direction === "asc" ? "desc" : "asc") : key === "username" ? "asc" : "desc",
  }));
  const sortOrder = (key: ContributionSort) => sort.key === key ? (sort.direction === "asc" ? "ascending" as const : "descending" as const) : "none" as const;
  const sortIcon = (key: ContributionSort) => sort.key === key
    ? sort.direction === "asc" ? <ArrowUp size={12} aria-hidden="true" /> : <ArrowDown size={12} aria-hidden="true" />
    : <ArrowUpDown size={12} aria-hidden="true" />;
  const members = data.members
    .filter((member) => member.username.toLowerCase().includes(search.toLowerCase()))
    .filter((member) => tab === "all" || (tab === "ascending" ? ascending.has(member.id) : tab === "submitted" ? entries.has(member.id) : !entries.has(member.id)))
    .sort((a, b) => {
      const value = (member: Member) => sort.key === "username" ? member.username : sort.key === "updatedAt"
        ? new Date(entries.get(member.id)?.updatedAt ?? 0).getTime()
        : sort.key === "snipes" ? snipeCount(member.id)
          : sort.key === "war" ? warPoints(member.id) ?? -1
            : entries.get(member.id)?.resources[sort.key] ?? 0;
      const av = value(a), bv = value(b);
      const comparison = typeof av === "string" && typeof bv === "string"
        ? av.localeCompare(bv, undefined, { sensitivity: "base", numeric: true }) : Number(av) - Number(bv);
      return comparison * (sort.direction === "asc" ? 1 : -1);
    });
  return (
    <section className={`member-resources panel view-${view}`}>
      <div className="table-section-heading contrib-heading">
        <div>
          <h2>
            {t("Member contributions")}{" "}
            <span className="count-badge">{data.stats.totalMembers}</span>
          </h2>
          <p>{t("What each member has saved.")}</p>
        </div>
        <div className="contrib-tools">
          <label className="search-input">
            <Search size={16} />
            <input
              placeholder={t("Search members…")}
              aria-label={t("Search members…")}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
          <button
            type="button"
            className={`contrib-options-toggle${options ? " open" : ""}`}
            aria-expanded={options}
            aria-label={t("View options")}
            title={t("View options")}
            onClick={() => setOptions(!options)}
          >
            <SlidersHorizontal size={20} aria-hidden="true" />
          </button>
        </div>
      </div>
      {options && <div className="contrib-options" role="group" aria-label={t("View options")}>
        <button type="button" aria-pressed={view === "cards"} onClick={() => chooseView("cards")}><LayoutGrid size={16} aria-hidden="true" />{t("Cards")}</button>
        <button type="button" aria-pressed={view === "table"} onClick={() => chooseView("table")}><Table2 size={16} aria-hidden="true" />{t("Table")}</button>
      </div>}
      <div className="table-tabs contrib-status">
        <button className={`all${tab === "all" ? " active" : ""}`} aria-pressed={tab === "all"} onClick={() => setTab("all")}>
          <Users size={18} aria-hidden="true" />{t("All members")}<span>{data.stats.totalMembers}</span>
        </button>
        <button className={`updated${tab === "submitted" ? " active" : ""}`} aria-pressed={tab === "submitted"} onClick={() => setTab("submitted")}>
          <i aria-hidden="true" />{t("Updated")}<span>{data.stats.submittedMembers}</span>
        </button>
        <button className={`pending${tab === "pending" ? " active" : ""}`} aria-pressed={tab === "pending"} onClick={() => setTab("pending")}>
          <i aria-hidden="true" />{t("Pending")}<span>{data.stats.pendingMembers}</span>
        </button>
        <button className={`ascending${tab === "ascending" ? " active" : ""}`} aria-pressed={tab === "ascending"} onClick={() => setTab("ascending")}>
          <ChevronsUp size={20} strokeWidth={2.6} aria-hidden="true" />{t("Ascending")}<span>{ascending.size}</span>
        </button>
      </div>
      {incompleteMembers.length > 0 && <p className={missingDataStyles.legend}><CircleAlert size={13} aria-hidden="true" />{view === "cards" ? t("Dashed boxes show what a member still needs to add.") : t("Dashed boxes show numbers a member still needs to add.")}</p>}
      {view === "cards" ? (members.length ? <ContributionCards
        members={members}
        everyone={data.members}
        meId={data.currentUser.id}
        amount={(memberId, key) => entries.get(memberId)?.resources[key]}
        missing={(memberId, key) => incompleteByMember.get(memberId)?.issues.filter((issue) => CELL_ISSUES[key]?.includes(issue.key)).map((issue) => t(issue.label)).join(", ") ?? ""}
        warPoints={warPoints}
        updatedAt={(memberId) => { const entry = entries.get(memberId); return entry ? new Date(entry.updatedAt).getTime() : undefined; }}
        updated={(memberId) => <Freshness date={entries.get(memberId)?.updatedAt ?? null} />}
        ascending={ascending}
        editHref={admin ? (memberId) => `/resources?week=${week}&member=${memberId}${snapshotId ? `&snapshot=${encodeURIComponent(snapshotId)}` : ""}` : undefined}
        filtered={search.trim() !== "" || tab !== "all"}
      /> : <div className="table-empty">
        <Search size={22} />
        <p>{t("No members match this view.")}</p>
        <button className="text-link" onClick={clearFilters}>{t("Clear filters")}</button>
      </div>) : <>
      <p className="table-scroll-hint">
        {t("Scroll sideways to see all resources")}
        <ArrowRight size={13} />
      </p>
      <div className="table-scroll">
        <table className="resource-table">
          <thead>
            <tr>
              <th className="sticky-member" aria-sort={sortOrder("username")}><button className="column-sort" onClick={() => changeSort("username")}>{t("Member")} {sortIcon("username")}</button></th>
              {RESOURCE_FIELDS.map(({ key, label }) => {
                const FieldIcon = RESOURCE_ICONS[key];
                return (
                  <th key={key} aria-sort={sortOrder(key)}>
                    <button className="column-sort" onClick={() => changeSort(key)}>
                      <FieldIcon size={18} />{t(label)}{sortIcon(key)}
                    </button>
                  </th>
                );
              })}
              <th aria-sort={sortOrder("snipes")}><button className="column-sort" onClick={() => changeSort("snipes")}><Crosshair size={14} aria-hidden="true" />{t("Snipes (8 wk)")}{sortIcon("snipes")}</button></th>
              <th aria-sort={sortOrder("war")}><button className="column-sort" onClick={() => changeSort("war")}><Trophy size={14} aria-hidden="true" />{t("Last war points")}{sortIcon("war")}</button></th>
              <th aria-sort={sortOrder("updatedAt")}><button className="column-sort" onClick={() => changeSort("updatedAt")}>{t("Last updated")} {sortIcon("updatedAt")}</button></th>
              <th>{t("Notes")}</th>
              {admin && <th>{t("Edit")}</th>}
            </tr>
          </thead>
          <tbody>
            {members.map((member) => {
              const entry = data.entries.find(
                (item) => item.memberId === member.id,
              );
              const resources = entry?.resources ?? EMPTY_RESOURCES;
              const missingInformation = incompleteByMember.get(member.id);
              return (
                <tr key={member.id} data-planning-incomplete={missingInformation ? "true" : undefined}>
                  <td className="sticky-member">
                    <div className="table-member">
                      <Avatar member={member} small />
                      <div>
                        <strong>
                          <MemberName member={member} />
                          {member.id === data.currentUser.id && (
                            <span className="you-badge">{t("you")}</span>
                          )}
                        </strong>
                        <MemberTitle member={member} />
                        <span>
                          <i
                            className={entry ? "updated-dot" : "pending-dot"}
                          />
                          {t(entry ? "Resources saved" : member.neverSignedIn ? "Never signed in" : "Not saved yet")}
                        </span>
                        {ascending.has(member.id) && <small className="row-ascending"><ChevronsUp size={12} aria-hidden="true" />{t("Ascending: {what}", { what: ascending.get(member.id)!.map((pillar) => t(PILLAR_LABELS[pillar])).join(", ") })}</small>}
                        {missingInformation && <small className="row-missing"><CircleAlert size={12} aria-hidden="true" />{t("Missing:")} {missingInformation.issues.map((issue) => t(issue.label)).join(", ")}</small>}
                      </div>
                    </div>
                  </td>
                  {RESOURCE_FIELDS.map(({ key }) => {
                    const cellIssues = missingInformation?.issues.filter((issue) => CELL_ISSUES[key as ResourceKey]?.includes(issue.key)) ?? [];
                    const missingText = cellIssues.map((issue) => t(issue.label)).join(", ");
                    return (
                      <td
                        key={key}
                        className={[key === "eggsPetsTotal" ? "accent-number" : "", cellIssues.length ? "cell-missing" : ""].filter(Boolean).join(" ") || undefined}
                        title={cellIssues.length ? t("Missing: {fields}", { fields: missingText }) : undefined}
                      >
                        {cellIssues.length > 0 && <CircleAlert size={12} className="cell-missing-icon" aria-label={t("Missing: {fields}", { fields: missingText })} />}
                        {numberFormat(resources[key as ResourceKey])}
                      </td>
                    );
                  })}
                  <td className={snipeCount(member.id) ? "snipe-cell" : undefined}>{snipeCount(member.id) || "—"}</td>
                  <td className="war-cell">{warPoints(member.id) === undefined ? "—" : numberFormat(warPoints(member.id)!)}</td>
                  <td
                    className="updated-cell"
                    title={
                      entry ? utcDateTime(entry.updatedAt, language) : ""
                    }
                  >
                    {entry ? (
                      <>
                        <Freshness date={entry.updatedAt} />
                        <small>{t("by {name}", { name: entry.updatedBy.username })}</small>
                      </>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td className="notes-cell">{entry?.notes || "—"}</td>
                  {admin && (
                    <td>
                      <Link
                        className="text-link"
                        href={`/resources?week=${week}&member=${member.id}${snapshotId ? `&snapshot=${encodeURIComponent(snapshotId)}` : ""}`}
                      >
                        {t(data.live === false ? "View" : "Edit")}
                        <ArrowUpRight size={13} />
                      </Link>
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
        {!members.length && (
          <div className="table-empty">
            <Search size={22} />
            <p>{t("No members match this view.")}</p>
            <button
              className="text-link"
              onClick={() => {
                setSearch("");
                setTab("all");
              }}
            >
              {t("Clear filters")}
            </button>
          </div>
        )}
      </div>
      </>}
      <div className="table-footer">
        <span>
          {t("Showing {count} of {total} members", { count: members.length, total: data.members.length })}
        </span>
        <span>
          <i />
          {t("Totals include active members only")}
        </span>
      </div>
    </section>
  );
}
