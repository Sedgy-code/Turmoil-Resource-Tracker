"use client";

import { useEffect, useState } from "react";
import { Check, Flame } from "lucide-react";
import { useLanguage } from "@/lib/i18n";
import { troublemakerChecks, TROUBLEMAKER_GUIDE } from "@/lib/troublemakers";
import type { MyStanding } from "@/lib/types";

/**
 * Me page: the Turmoil Troublemakers (trusted, active members with a private Discord channel).
 * Members see what leaders look for and where they stand; Troublemakers see where their channel is.
 */
export function TroublemakersCard({ memberId }: { memberId: string }) {
  const { t } = useLanguage();
  const [standing, setStanding] = useState<MyStanding | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let cancelled = false;
    fetch("/api/me/standing", { cache: "no-store" })
      .then((response) => response.ok ? response.json() as Promise<MyStanding> : Promise.reject())
      .then((result) => { if (!cancelled) setStanding(result); })
      .catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, [memberId]);

  const checks = standing && troublemakerChecks(standing);
  const item = (done: boolean, label: string, value: string) => <li className={done ? "done" : ""}>
    <span aria-hidden="true">{done ? <Check size={14} strokeWidth={3} /> : null}</span>{label}<b>{value}</b>
  </li>;
  return <section className="home-card me-troublemakers" aria-labelledby="me-troublemakers-title">
    <div className="home-card-head"><h2 id="me-troublemakers-title"><Flame size={21} />{t("Turmoil Troublemakers")}</h2></div>
    {!standing ? <p className="me-empty">{failed ? t("Couldn’t load this. Check your connection, then open this page again.") : "…"}</p>
      : standing.troublemaker ? <>
        <p className="me-away-now">{t("You’re one of the Turmoil Troublemakers.")}</p>
        <p className="me-hint">{t("Your private channel on Discord is #troublemakers, where leaders ask for your ideas.")}</p>
      </> : <>
        <p className="me-hint">{t("Trusted, active members who help leaders plan, with their own Discord channel. Leaders choose who joins. This is what they look for:")}</p>
        <ul className="me-earn">
          {item(checks!.weeks, t("{count}+ weeks in the clan", { count: TROUBLEMAKER_GUIDE.days / 7 }), t("{count} days", { count: standing.daysInClan }))}
          {item(checks!.score, t("Contribution score of {count}+", { count: TROUBLEMAKER_GUIDE.score }), standing.score === null ? "—" : String(standing.score))}
          {item(checks!.strikes, t("No strikes"), String(standing.strikes))}
        </ul>
        {standing.score === null && <p className="me-hint">{t("Your score shows after your first two weeks and your first full war.")}</p>}
        {checks!.all && <p className="me-hint">{t("You meet the guide. Keep it up, and a leader may invite you.")}</p>}
      </>}
  </section>;
}
