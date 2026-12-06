"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowDownToLine, History, LoaderCircle, Search, ShieldCheck, Swords, Users } from "lucide-react";
import { api } from "@/lib/api-client";
import { downloadRows } from "@/lib/csv";
import { useLanguage } from "@/lib/i18n";
import { utcDateTime } from "@/lib/war-calendar";
import type { ClanSettings, Member, MembersResponse } from "@/lib/types";
import { Freshness } from "./freshness";
import { MemberHistoryPanel } from "./member-history";
import { MemberAvatar as Avatar, MemberName, MemberTitle } from "./member-identity";
import { useSortable } from "./sortable";
import { useStackFold } from "./stack-fold";

/** Leadership → Members: the roster, clan capacity, admins, and each member's holiday, strikes and history. */
export function MembersManager({
  currentUser,
  notify,
  refresh,
}: {
  currentUser: Member;
  notify: (message: string, error?: boolean) => void;
  refresh: () => Promise<void>;
}) {
  const { t, language } = useLanguage();
  const [members, setMembers] = useState<Member[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("active");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  type RosterSort = "member" | "role" | "status" | "strikes" | "updated" | "joined";
  const [historyFor, setHistoryFor] = useState<Member | null>(null);
  const [capacity, setCapacity] = useState(50);
  const [capacityDraft, setCapacityDraft] = useState("50");
  const [capacitySaving, setCapacitySaving] = useState(false);
  // The latest toast, refresh and language for load(), which stays the same function between renders.
  const latest = useRef({ notify, refresh, t });
  useEffect(() => { latest.current = { notify, refresh, t }; });
  const load = useCallback(async () => {
    const results = await Promise.allSettled([
      api<MembersResponse>("/api/members"),
      api<{ settings: ClanSettings }>("/api/settings"),
    ]);
    if (results[0].status === "fulfilled") {
      setMembers(results[0].value.members);
      setError("");
      // The Discord check found new members or leavers: say who, and update the clan totals.
      const discord = results[0].value.discord;
      if (discord) {
        const { notify: say, refresh: reload, t } = latest.current;
        say([
          discord.added.length ? t("New from Discord: {names}", { names: discord.added.join(", ") }) : "",
          discord.restored.length ? t("Back on Discord: {names}", { names: discord.restored.join(", ") }) : "",
          discord.removed.length ? t("Left Discord: {names}", { names: discord.removed.join(", ") }) : "",
        ].filter(Boolean).join(" · "));
        void reload();
      }
    } else setError((results[0].reason as Error).message);
    if (results[1].status === "fulfilled") {
      setCapacity(results[1].value.settings.capacity);
      setCapacityDraft(String(results[1].value.settings.capacity));
    } else {
      const message = (results[1].reason as Error).message;
      setError((previous) => previous || message);
    }
    setLoading(false);
  }, []);
  async function saveCapacity(event: FormEvent) {
    event.preventDefault();
    const value = Number(capacityDraft);
    if (!Number.isInteger(value) || value < 1 || value > 1000) {
      notify(t("Clan capacity must be a whole number between 1 and 1,000."), true);
      return;
    }
    setCapacitySaving(true);
    try {
      const result = await api<{ settings: ClanSettings }>("/api/settings", { method: "PATCH", body: JSON.stringify({ capacity: value }) });
      setCapacity(result.settings.capacity);
      await refresh();
      notify(t("Clan capacity saved."));
    } catch (e) { notify((e as Error).message, true); }
    finally { setCapacitySaving(false); }
  }
  useEffect(() => {
    void load();
  }, [load]);
  async function change(
    member: Member,
    patch: { role?: "ADMIN" | "MEMBER"; active?: boolean },
  ) {
    if (
      patch.active === false &&
      !window.confirm(
        t("Deactivate {name}? Their saved numbers are kept, but they lose access and leave the clan totals.", { name: member.username }),
      )
    )
      return;
    if (
      patch.role &&
      !window.confirm(
        patch.role === "ADMIN" ? t("Make {name} an admin?", { name: member.username }) : t("Make {name} a member instead of an admin?", { name: member.username }),
      )
    )
      return;
    setBusy(member.id);
    try {
      await api(`/api/members/${member.id}`, {
        method: "PATCH",
        body: JSON.stringify(patch),
      });
      await load();
      await refresh();
      notify(t("Member updated."));
      if (member.id === currentUser.id) window.location.reload();
    } catch (e) {
      notify((e as Error).message, true);
    } finally {
      setBusy(null);
    }
  }
  const shown = members
    .filter((member) =>
      member.username.toLowerCase().includes(search.toLowerCase()),
    )
    .filter(
      (member) => filter === "all" || member.active === (filter === "active"),
    );
  const { sorted: filtered, sort: rosterSort, setSort: setRosterSort, header: rosterHeader } = useSortable<Member, RosterSort>(shown, {
    member: (member) => member.username,
    role: (member) => member.role === "ADMIN" ? "Admin" : "Member",
    status: (member) => member.active ? (member.holidayUntil ? "Holiday" : "Active") : "Inactive",
    strikes: (member) => member.strikes ?? 0,
    // Never-updated members count as the oldest.
    updated: (member) => new Date(member.lastUpdatedAt ?? 0).getTime(),
    // "Joined" is when they joined the Turmoil Discord server, once Discord has told us.
    joined: (member) => new Date(member.discordJoinedAt ?? member.joinedAt).getTime(),
  }, { key: "updated", direction: "asc" });
  const sort = rosterSort.key === "member" ? "alphabetical" : rosterSort.key === "updated" ? (rosterSort.direction === "asc" ? "oldest" : "newest") : "";
  const setSort = (value: string) => setRosterSort(value === "alphabetical" ? { key: "member", direction: "asc" } : { key: "updated", direction: value === "newest" ? "desc" : "asc" });
  const activeCount = members.filter((member) => member.active).length;
  const openSlots = Math.max(0, capacity - activeCount);
  // On a phone each member is one line (name and last update) until tapped; a search that finds
  // only a few shows them in full, buttons and all.
  const fold = useStackFold(null, filtered.length <= 3);
  return (
    <>
      <div className="management-stats">
        <article className="panel">
          <Users size={21} />
          <strong>{activeCount}/{capacity}</strong>
          <span>{t("Active registered members")}</span>
        </article>
        <article className="panel">
          <ShieldCheck size={21} />
          <strong>
            {members.filter((m) => m.active && m.role === "ADMIN").length}
          </strong>
          <span>{t("Clan admins")}</span>
        </article>
        <article className="panel">
          <Swords size={21} />
          <strong>{openSlots}</strong>
          <span>{activeCount > capacity ? t("{count} above capacity", { count: activeCount - capacity }) : t("Open clan slots")}</span>
        </article>
      </div>
      <form className="capacity-form panel" onSubmit={saveCapacity}>
        <div><h2>{t("Clan capacity")}</h2><p>{t("Counts reflect active members registered on this tracker.")}</p></div>
        <label><span>{t("Member capacity")}</span><input aria-label={t("Member capacity")} type="number" min="1" max="1000" step="1" value={capacityDraft} onChange={(event) => setCapacityDraft(event.target.value)} /></label>
        <button className="button secondary" type="submit" disabled={capacitySaving}>{capacitySaving ? t("Saving…") : t("Save capacity")}</button>
      </form>
      <div className="entry-notice">
        <ShieldCheck size={17} />
        <span>{t("Members join through Discord. Deactivating a member keeps their history and removes them from the clan totals.")}</span>
      </div>
      <section className="panel">
        <div className="table-section-heading">
          <div>
            <h2>{t("The Turmoil roster")}</h2>
            <p>{t("Manage access and admin permissions.")}</p>
          </div>
          <label className="search-input">
            <Search size={16} />
            <input
              aria-label={t("Search members…")}
              placeholder={t("Search members…")}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
        </div>
        <div className="table-tabs">
          {["active", "inactive", "all"].map((item) => (
            <button
              key={item}
              className={filter === item ? "active" : ""}
              onClick={() => setFilter(item)}
            >
              {item === "all" ? t("All members") : item === "active" ? t("Active members") : t("Inactive members")}
            </button>
          ))}
        </div>
        <div className="roster-tools">
          <label><span>{t("Sort")}</span><select aria-label={t("Sort")} value={sort} onChange={(event) => setSort(event.target.value)}>{sort === "" && <option value="">{t("By column")}</option>}<option value="oldest">{t("Oldest update first")}</option><option value="newest">{t("Newest update first")}</option><option value="alphabetical">A–Z</option></select></label>
          <div className="freshness-legend"><span className="freshness fresh"><i />{t("Under 24h")}</span><span className="freshness aging"><i />{t("1–7 days")}</span><span className="freshness stale"><i />{t("A week or never")}</span></div>
        </div>
        {error && (
          <div className="error-banner" role="alert">
            {t(error)}
            <button onClick={load}>{t("Retry")}</button>
          </div>
        )}
        <div className="table-scroll">
          <table className="management-table stack-table members-roster">
            <thead>
              <tr>
                {rosterHeader("member", t("Member"))}
                {rosterHeader("role", t("Role"))}
                {rosterHeader("status", t("Status"))}
                {rosterHeader("strikes", t("Strikes"))}
                {rosterHeader("updated", t("Last resource update"))}
                {rosterHeader("joined", t("Joined"))}
                <th>{t("Actions")}</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((member) => (
                <tr key={member.id} {...fold.row(member.id, member.id === currentUser.id ? "row-me" : undefined)}>
                  <td className="stack-title">
                    <div className="table-member">
                      <Avatar member={member} />
                      <div>
                        <strong>
                          <MemberName member={member} />
                          {member.id === currentUser.id && (
                            <span className="you-badge">{t("you")}</span>
                          )}
                        </strong>
                        <MemberTitle member={member} />
                        <span className="member-discord">Discord · {member.discordId}{member.neverSignedIn ? ` · ${t("Never signed in")}` : ""}</span>
                      </div>
                    </div>
                  </td>
                  <td data-label={t("Role")}>
                    <span
                      className={`role-badge ${member.role === "ADMIN" ? "admin-role" : ""}`}
                    >
                      {member.role === "ADMIN" && <ShieldCheck size={12} />}
                      {member.role === "ADMIN" ? t("Admin") : t("Member")}
                    </span>
                  </td>
                  <td className="stack-wide" data-label={t("Status")}>
                    <span
                      className={`status-badge ${member.active ? "active-status" : "inactive-status"}`}
                    >
                      <i />
                      {member.active ? (member.holidayUntil ? t("Away until {date}", { date: member.holidayUntil }) : t("Active")) : t("Inactive")}
                    </span>
                  </td>
                  <td data-label={t("Strikes")}>
                    <span className={`roster-strikes ${(member.strikes ?? 0) > 0 ? "has" : ""}`}>{member.strikes ?? 0}</span>
                  </td>
                  <td
                    className="stack-key"
                    data-label={t("Last resource update")}
                    title={
                      member.lastUpdatedAt
                        ? utcDateTime(member.lastUpdatedAt, language)
                        : ""
                    }
                  >
                    <Freshness date={member.lastUpdatedAt} />
                  </td>
                  <td data-label={t("Joined")}>
                    {new Date(member.discordJoinedAt ?? member.joinedAt).toLocaleDateString(language, {
                      month: "short",
                      day: "numeric",
                      year: "numeric",
                      timeZone: "UTC",
                    })}
                  </td>
                  <td className="stack-full">
                    <div className="member-actions">
                      <button className="button secondary small-button" onClick={() => setHistoryFor(member)}>
                        <History size={13} />
                        {t("Holiday, strikes & history")}
                      </button>
                      <button
                        className="button secondary small-button"
                        disabled={busy !== null || !member.active}
                        onClick={() =>
                          change(member, {
                            role: member.role === "ADMIN" ? "MEMBER" : "ADMIN",
                          })
                        }
                      >
                        {busy === member.id ? (
                          <LoaderCircle size={13} className="spin" />
                        ) : (
                          <ShieldCheck size={13} />
                        )}
                        {member.role === "ADMIN" ? t("Remove admin") : t("Make admin")}
                      </button>
                      <button
                        className={`button subtle small-button ${member.active ? "danger-text" : ""}`}
                        disabled={busy !== null || member.id === currentUser.id}
                        onClick={() =>
                          change(member, { active: !member.active })
                        }
                      >
                        {member.active ? t("Deactivate") : t("Reactivate")}
                      </button>
                    </div>
                  </td>
                  {fold.toggleCell(member.id)}
                </tr>
              ))}
            </tbody>
          </table>
          {loading && (
            <div className="table-empty">
              <LoaderCircle className="spin" size={20} />
              <p>{t("Loading members…")}</p>
            </div>
          )}
          {!loading && !filtered.length && (
            <div className="table-empty">
              <Users size={24} />
              <p>{t("No members match this view.")}</p>
            </div>
          )}
        </div>
        <div className="table-footer">
          <span>{t("{count} members", { count: filtered.length })}</span>
          <button className="button subtle small-button" onClick={() => downloadRows(`turmoil-members-${new Date().toISOString().slice(0, 10)}.csv`, [
            ["Member", "Discord ID", "Role", "Status", "Holiday until", "Strikes", "Last resource update", "Joined", "Never signed in"],
            ...filtered.map((member) => [member.username, member.discordId, member.role, member.active ? "Active" : "Inactive", member.holidayUntil ?? "", String(member.strikes ?? 0), member.lastUpdatedAt ?? "", member.discordJoinedAt ?? member.joinedAt, member.neverSignedIn ? "Yes" : ""]),
          ])}><ArrowDownToLine size={13} />{t("Export CSV")}</button>
          <span>{t("At least one active admin is always required")}</span>
        </div>
      </section>
      {historyFor && <MemberHistoryPanel member={historyFor} notify={notify} onClose={() => setHistoryFor(null)} onChanged={() => { void load(); void refresh(); }} />}
    </>
  );
}
