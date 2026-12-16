"use client";

import { useId, useState } from "react";
import { ArrowDown, ArrowUp, ChevronDown, Trophy } from "lucide-react";
import { useT } from "@/lib/i18n";
import type { ResourceKey } from "@/lib/resources";
import { byResource, changeTone, resourceChange } from "@/lib/standings";
import type { StandingRow } from "@/lib/types";
import { BOARDS, RankBadge } from "./contribution-cards";
import { signedPoints } from "./home-standings";
import { MemberAvatar, MemberName } from "./member-identity";
import { RESOURCE_ICONS, type ResourcePicture } from "./resource-icons";

/*
 * Standings by one resource, drawn like Clan → Rankings' Member contributions: a row of resource
 * buttons, then one card ranking members by how much of it they used (or gained) this week. The
 * first button, Overall, keeps the full Standings list.
 */

/** Vials have their own plan, so they're left out (as everywhere on Standings). */
export const STANDING_BOARDS = BOARDS.filter((board) => board.key !== "potions");
export type StandingBoard = ResourceKey | "overall";

const TOP = 5;

export function StandingsPicker({ board, onBoard }: { board: StandingBoard; onBoard: (board: StandingBoard) => void }) {
  const t = useT();
  return <div className="contrib-picker" role="group" aria-label={t("Resource")}>
    <button type="button" className="tone-gold" aria-pressed={board === "overall"} onClick={() => onBoard("overall")}>
      <Trophy size={18} aria-hidden="true" /><span>{t("Overall")}</span>
    </button>
    {STANDING_BOARDS.map(({ key, label, tone }) => {
      const Picture: ResourcePicture = RESOURCE_ICONS[key];
      return <button key={key} type="button" className={`tone-${tone}`} aria-pressed={board === key} onClick={() => onBoard(key)}>
        <Picture size={22} /><span>{t(label)}</span>
      </button>;
    })}
  </div>;
}

/** One resource's change this week, member by member: who used the most first (tap the heading for who gained the most). */
export function StandingsResourceBoard({ resource, rows, meId, typical, filtered }: {
  resource: ResourceKey; rows: StandingRow[]; meId: string; typical: Map<string, number>; filtered: boolean;
}) {
  const t = useT();
  const id = useId();
  const [way, setWay] = useState<"used" | "gained">("used");
  const [all, setAll] = useState(false);
  const board = STANDING_BOARDS.find((item) => item.key === resource)!;
  const Picture: ResourcePicture = RESOURCE_ICONS[resource];
  const sorted = byResource(rows, resource, way);
  const everyone = filtered || all;
  const shown = everyone ? sorted : sorted.slice(0, TOP);
  const me = everyone || shown.some((row) => row.member.id === meId) ? undefined : sorted.find((row) => row.member.id === meId);
  const line = (row: StandingRow) => {
    const amount = resourceChange(row, resource);
    const place = sorted.indexOf(row) + 1;
    return <li key={row.member.id} className={`contrib-row${place === 1 ? " top" : ""}${row.member.id === meId ? " me" : ""}`}>
      <RankBadge rank={amount === null ? undefined : place} />
      <span className="contrib-member">
        <MemberAvatar member={row.member} small />
        <span className="contrib-name"><MemberName member={row.member} /></span>
        {row.member.id === meId && <span className="you-badge">{t("you")}</span>}
      </span>
      <span className="contrib-value">{amount === null ? <span className="standings-change-none">{t("Not saved yet")}</span>
        : <span className={`standings-change-${amount === 0 ? "none" : changeTone({ key: resource, amount }, typical)}`}>{signedPoints(amount)}</span>}</span>
    </li>;
  };
  return <section className={`contrib-board tone-${board.tone}`} aria-labelledby={`${id}-title`}>
    <div className="contrib-head">
      <span aria-hidden="true">#</span>
      <span>{t("Member")}</span>
      <button type="button" className="contrib-sort" onClick={() => setWay(way === "used" ? "gained" : "used")}
        aria-label={`${t(board.label)}: ${way === "used" ? t("Used most") : t("Gained most")}`}>
        <Picture size={28} />
        <strong id={`${id}-title`}>{t(board.label)}</strong>
        <small className="standings-board-way">{way === "used" ? t("Used most") : t("Gained most")}</small>
        {way === "used" ? <ArrowDown size={15} aria-hidden="true" /> : <ArrowUp size={15} aria-hidden="true" />}
      </button>
    </div>
    <p className="standings-board-note">{t("{resource} since last week:", { resource: t(board.label) })}</p>
    <ol className="contrib-rows">
      {shown.map(line)}
      {me && <><li className="contrib-gap" aria-hidden="true">⋯</li>{line(me)}</>}
    </ol>
    {!filtered && sorted.length > TOP && <button type="button" className={`contrib-more${all ? " open" : ""}`} aria-expanded={all} onClick={() => setAll(!all)}>
      {all ? t("Show the top 5") : t("Show all {count}", { count: sorted.length })}<ChevronDown size={16} aria-hidden="true" />
    </button>}
  </section>;
}
