"use client";

import Link from "next/link";
import { ArrowUpRight, CalendarDays, Check, ChevronRight, CircleHelp, Users } from "lucide-react";
import { useT } from "@/lib/i18n";
import { currentWeek, formatWeek, numberFormat } from "@/lib/resources";
import type { DashboardResponse } from "@/lib/types";
import { BankHistory } from "./bank-history";
import { WarTotalsHistory } from "./war-results";

/** Clan → Weekly History: every saved week, the war and vial totals, and the saved bank changes. */
export function WeeklyHistory({
  data,
  week,
  selectWeek,
  notify,
  refresh,
}: {
  data: DashboardResponse;
  week: string;
  selectWeek: (value: string) => void;
  notify: (message: string, error?: boolean) => void;
  refresh: () => Promise<void>;
}) {
  const t = useT();
  const weeks = [...new Set([currentWeek(), week, ...data.weeks])]
    .sort()
    .reverse();
  return (
    <>
      <section className="archive-intro panel">
        <CalendarDays size={28} />
        <div>
          <h2>{t("Weekly history")}</h2>
          <p>{t("Every Monday at 00:00 UTC the clan’s totals are saved, with who was in the clan then. Look back at any week here; saved weeks can’t be changed.")}</p>
        </div>
        <span className="count-badge">{t("{count} saved weeks", { count: data.weeks.length })}</span>
      </section>
      <WarTotalsHistory />
      <WarTotalsHistory kind="vials" />
      <BankHistory admin={data.currentUser.role === "ADMIN"} notify={notify} refresh={refresh} />
      <div className="weeks-grid">
        {weeks.map((item) => (
          <article
            className={`week-card panel ${item === week ? "selected-week" : ""}`}
            key={item}
          >
            <div>
              <span className="week-card-icon">
                <CalendarDays size={23} />
              </span>
              {item === currentWeek() && (
                <span className="status-badge active-status">
                  <i />
                  {t("Current week")}
                </span>
              )}
            </div>
            <h2>{t("Week of {date}", { date: formatWeek(item) })}</h2>
            <p>
              {formatWeek(item)} – {formatWeek(shiftDate(item, 6))}
            </p>
            {item === week && (
              <div className="week-card-stats">
                <span>
                  <Users size={15} />
                  {t("{count} members saved", { count: data.stats.submittedMembers })}
                </span>
                <span>
                  {t("{count} skill tickets", { count: numberFormat(data.totals.skillTickets) })}
                </span>
              </div>
            )}
            <div className="week-card-actions">
              <Link className="button secondary" href={`/?week=${item}`}>
                {t("View that week")}
                <ArrowUpRight size={15} />
              </Link>
              {item !== week && (
                <button
                  className="icon-button"
                  aria-label={t("Select week of {date}", { date: formatWeek(item) })}
                  onClick={() => selectWeek(item)}
                >
                  <ChevronRight size={18} />
                </button>
              )}
              {item === week && (
                <span className="selected-label">
                  <Check size={14} />
                  {t("Selected")}
                </span>
              )}
            </div>
          </article>
        ))}
      </div>
      <div className="archive-note">
        <CircleHelp size={16} />
        <span>{t("Weeks begin Monday 00:00 UTC. Saved weeks are read-only; everyone’s current numbers carry forward.")}</span>
      </div>
    </>
  );
}
function shiftDate(week: string, days: number) {
  const date = new Date(`${week}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}
