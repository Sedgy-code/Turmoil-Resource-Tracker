"use client";

import Link from "next/link";
import { ClanBrand } from "./clan-brand";
import { SnipePlanner } from "./snipe-planner";
import { RecognitionProvider } from "./recognition";
import { WarWeek } from "./war-week";
import { ResourcesVote } from "./resources-vote";
import { AscendPrompt } from "./ascend-prompt";
import { SpendingOrder } from "./spending-order";
import { HomeGreeting, HomeWeek } from "./home-week";
import {
  Builds, ClanRankings, ClanStandings, ClanTech, ClanTotals, ContributionRanking, DashboardSkeleton, DewStore, HoardingWatch,
  LeadershipSettings, MembersManager, StatusBoard, WarPlanner, WarResults, WeeklyHistory, preloadScreen, useBackgroundScreens,
} from "./lazy-screens";
import dynamic from "next/dynamic";
import { LeaderTodoCard } from "./leader-todo";
import { MePage } from "./me-page";
import { AfterSaveSheet, shouldOfferAfterSave } from "./first-visit";
import { celebrate, Celebrations } from "./celebrate";
import { forgetOfflineCopies, OfflineBanner, useOfflineSupport, useOnline } from "./offline";
import { ClanPointsBalance } from "./clan-points-balance";
import { PullToRefresh } from "./pull-to-refresh";
import { EggIcon, EggshellIcon, VialIcon } from "./resource-icons";
import { announceClanPointsUpdate } from "@/lib/clan-points";
import { SNIPE_ANSWERED } from "@/lib/snipe-day";
import { MemberAvatar as Avatar, MemberName, MemberTitle } from "./member-identity";
import { ago } from "./freshness";
import { essentials } from "./war-resources";
import { api, OFFLINE_MESSAGE } from "@/lib/api-client";
import { DEFAULT_WAR_RATES } from "@/lib/war";
import { FORGE_MAX_LEVEL } from "@/lib/forge";
import { assessBankCompleteness } from "@/lib/completeness";
import { LanguagePicker } from "./language-picker";
import { FieldGuide, type GuidedField } from "./field-guide";
import { LanguageProvider, useT } from "@/lib/i18n";
import { loginHref } from "@/lib/return-path";
import { tryTwice } from "@/lib/try-twice";
import { ADMIN_VIEWS, VIEW_HREF, phoneBar, sectionOf, sectionTabs, sideMenu, sideMenuActive, type Section, type View } from "@/lib/navigation";
import { useLeaveGuard } from "./leave-guard";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  Fragment,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ComponentType,
  type FocusEvent as ReactFocusEvent,
  type FormEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from "react";
import {
  Anvil,
  ArrowRight,
  ArrowUpRight,
  Backpack,
  Bell,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  CircleUserRound,
  Clipboard,
  Flame,
  History,
  House,
  LoaderCircle,
  LogOut,
  Menu,
  ShieldCheck,
  Trophy,
  Crosshair,
  Swords,
  X,
  WifiOff,
} from "lucide-react";
import {
  EMPTY_RESOURCES,
  EMPTY_PLANNING_DETAILS,
  CHANCE_PLANNING_DETAILS,
  EMPTY_SUMMONING_COSTS,
  MOUNT_SUMMON_COST_MIN,
  MOUNT_SUMMON_COST_MAX,
  SKILL_SUMMON_COST_MIN,
  SKILL_SUMMON_COST_MAX,
  RESOURCE_FIELDS,
  currentWeek,
  formatWeek,
  numberFormat,
  resourceMaximum,
  skillCostHasValidPrecision,
  shiftWeek,
  type PlanningDetails,
  type ResourceKey,
  type ResourceValues,
  type SummoningCosts,
  USUAL_FIVE_SKILLS_COST,
  USUAL_MOUNT_COST,
  costEntered,
} from "@/lib/resources";
import type { ClanSettings, DashboardResponse, DewResponse, EntryResponse, Member, SessionResponse, WarTech } from "@/lib/types";

// Rarely opened, so its code (and the posts' text) only loads when the page is opened.
const GuidePosts = dynamic(() => import("./guide-posts").then((module) => module.GuidePosts), {
  loading: () => <section className="panel war-empty"><LoaderCircle size={22} className="spin" /></section>,
});

type Icon = ComponentType<{
  size?: number;
  className?: string;
  strokeWidth?: number;
}>;
const viewNames = {
  dashboard: "Home",
  resources: "My Resources",
  members: "Manage Members",
  weeks: "Weekly History",
  war: "Points Calculator",
  warWeek: "This Week",
  spending: "Spending Order",
  snipes: "Snipes",
  store: "Reward Shop",
  hoarding: "Player Resource Management",
  warResults: "War Results",
  vials: "Vials",
  ranking: "Contribution Ranking",
  settings: "Settings",
  tech: "Clan Tech",
  builds: "Builds",
  clan: "Clan",
  me: "Me",
  status: "Status board",
  discordPosts: "Discord Posts",
  standings: "Standings",
};
/** The menus themselves are in src/lib/navigation.ts; these are their pictures. */
const SECTION_ICONS: Record<Section, Icon> = {
  home: House,
  resources: Backpack,
  war: Swords,
  snipes: Crosshair,
  clan: Trophy,
  builds: Anvil,
  me: CircleUserRound,
  leadership: ShieldCheck,
};
/** The form asked for red potions by mistake until this time; saves before it never gave Clan Tech Vials. */
const POTIONS_RETURNED = Date.parse("2026-10-18T04:45:00Z");
/** Short help under each box, and the caption for its picture of the game screen. */
const RESOURCE_GUIDE: Record<ResourceKey, { help: string; where: string }> = {
  skillTickets: { help: "Top left of the Skills screen.", where: "Skills screen → the green ticket number at the top left." },
  mountKeys: { help: "Top of the Mounts screen.", where: "Mounts screen → the key number at the top." },
  mountsToMerge: { help: "Open a mount’s Upgrade screen, select all, and use the “Selected” number.", where: "Tap a mount → Upgrade → select all spare mounts → use the “Selected” number." },
  hammers: { help: "The number on the anvil on the Forge screen.", where: "Forge screen → the hammer number on the anvil." },
  eggsPetsTotal: { help: "Open a pet’s Upgrade screen, select all, and use the “Selected” number.", where: "Tap a pet → Upgrade → select all spare eggs/pets → use the “Selected” number." },
  eggshellsTotal: { help: "Top left of the Pets screen.", where: "Pets screen → the eggshell number at the top left." },
  potions: { help: "Tech Tree screen: the green vial, under the red potion.", where: "Tech Tree screen → the green vial number, under the red potion at the top left." },
};

function validWeekFromQuery(value: string | null): string {
  if (
    !value ||
    !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
    value < "2000-01-01" ||
    value > "2100-12-31"
  )
    return currentWeek();
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) &&
    date.toISOString().slice(0, 10) === value
    ? currentWeek(date)
    : currentWeek();
}
function DiscordIcon() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
    >
      <path d="M19.7 5.5A18 18 0 0 0 15.5 4l-.5 1a15 15 0 0 0-6 0l-.5-1a18 18 0 0 0-4.2 1.5C1.6 9.6.8 13.6 1.2 17.5a17 17 0 0 0 5.2 2.6l1-1.7-1.7-.8.4-.3c3.8 1.7 8 1.7 11.8 0l.4.3-1.7.8 1 1.7a17 17 0 0 0 5.2-2.6c.5-4.5-.9-8.5-3.1-12ZM8.3 14.9c-1 0-1.7-.9-1.7-2s.7-2 1.7-2 1.8.9 1.7 2-.7 2-1.7 2Zm7.4 0c-1 0-1.7-.9-1.7-2s.7-2 1.7-2 1.8.9 1.7 2-.7 2-1.7 2Z" />
    </svg>
  );
}

/** How many upcoming snipes are waiting for this member's answer, on the Snipes tab. */
function SnipeBadge({ count }: { count: number }) {
  const t = useT();
  return <>
    <b className="tab-badge" aria-hidden="true">{count > 9 ? "9+" : count}</b>
    <span className="visually-hidden">{t("No answer yet")}</span>
  </>;
}

export default function Tracker({ view }: { view: View }) {
  return (
    <LanguageProvider>
      <TrackerApp view={view} />
    </LanguageProvider>
  );
}

function TrackerApp({ view }: { view: View }) {
  const t = useT();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const snapshotId = params.get("snapshot");
  const explicitWeek = params.get("week");
  const [session, setSession] = useState<SessionResponse | null>(null);
  // Upcoming snipes this member hasn't said Yes or No to: a number on the Snipes tab.
  const snipesToAnswer = session?.snipesToAnswer ?? 0;
  // A snipe is open (to come or on now): the Snipes tab glows so nobody misses it.
  const snipeOpen = (session?.snipesOpen ?? 0) > 0;
  useOfflineSupport(session?.user?.id);
  const [sessionError, setSessionError] = useState("");
  const [week, setWeek] = useState(currentWeek());
  const [data, setData] = useState<DashboardResponse | null>(null);
  const [warRates, setWarRates] = useState(DEFAULT_WAR_RATES);
  // The Clan Tech page's war point bonuses, added on top of the rates.
  const [warTech, setWarTech] = useState<WarTech | undefined>(undefined);
  const [loadedSnapshotId, setLoadedSnapshotId] = useState<string | null | undefined>(undefined);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [toast, setToast] = useState<{
    message: string;
    error?: boolean;
  } | null>(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [notifications, setNotifications] = useState(false);
  const [help, setHelp] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const requestGeneration = useRef(0);
  const notify = useCallback((message: string, isError = false) => {
    setToast({ message, error: isError });
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setToast(null), 4500);
  }, []);
  useEffect(() => {
    setWeek(validWeekFromQuery(params.get("week")));
  }, [params]);
  const checkSession = useCallback(async () => {
    try {
      // A dropped connection or a server hiccup gets one more try before the error screen.
      const result = await tryTwice(() => api<SessionResponse>("/api/session"));
      if (result.canonicalOrigin && window.location.origin !== result.canonicalOrigin) {
        // Opened from an old link: move to the public address so sign-in sticks.
        window.location.replace(`${result.canonicalOrigin}${window.location.pathname}${window.location.search}`);
        return;
      }
      setSessionError("");
      setSession(result);
      if (!result.user) {
        requestGeneration.current++;
        setData(null);
      }
    } catch (e) {
      const status = (e as Error & { status?: number }).status;
      if (status === 401 || status === 403) {
        requestGeneration.current++;
        setData(null);
        setSession((previous) => ({ configured: previous?.configured ?? true, demo: previous?.demo ?? false, user: null, error: "discord-auth-failed" }));
      } else {
        // Temporary service failures must not discard a valid device session.
        setSessionError((e as Error).message);
      }
    }
  }, []);
  useEffect(() => {
    void checkSession();
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [checkSession]);
  useEffect(() => {
    const answered = () => void checkSession();
    window.addEventListener(SNIPE_ANSWERED, answered);
    return () => window.removeEventListener(SNIPE_ANSWERED, answered);
  }, [checkSession]);
  const sessionUserId = session?.user?.id;
  const refresh = useCallback(async () => {
    if (!sessionUserId) return;
    // An unselected dashboard follows the live week across the Monday cutoff.
    // Explicit historical dates and snapshot links keep their selected period.
    const liveWeek = currentWeek();
    if (explicitWeek === null && snapshotId === null && week !== liveWeek) {
      requestGeneration.current++;
      setWeek(liveWeek);
      return;
    }
    const generation = ++requestGeneration.current;
    setLoading(true);
    setError("");
    try {
      const [bankResult, settingsResult] = await Promise.allSettled([
        api<DashboardResponse>(`/api/bank?week=${week}${snapshotId ? `&snapshot=${encodeURIComponent(snapshotId)}` : ""}`),
        api<{ settings: ClanSettings }>("/api/settings"),
      ]);
      if (bankResult.status === "rejected") throw bankResult.reason;
      if (generation === requestGeneration.current) {
        setData(bankResult.value);
        setLoadedSnapshotId(snapshotId);
        if (settingsResult.status === "fulfilled") { setWarRates(settingsResult.value.settings.warRates); setWarTech(settingsResult.value.settings.warTech); }
      }
    } catch (e) {
      if (generation === requestGeneration.current) setError((e as Error).message);
      if ((e as Error & { status?: number }).status === 401) await checkSession();
    } finally {
      if (generation === requestGeneration.current) setLoading(false);
    }
  }, [sessionUserId, week, explicitWeek, snapshotId, checkSession]);
  useEffect(() => {
    void refresh();
  }, [refresh]);
  // Pull down to refresh (home-screen app): reload the week's numbers, then remount the page so its
  // own lists (snipes, votes, war results…) load again, and update the Clan Points pill.
  const [pageKey, setPageKey] = useState(0);
  const pullRefresh = useCallback(async () => {
    await Promise.allSettled([refresh(), checkSession()]);
    setPageKey((key) => key + 1);
    if (sessionUserId) announceClanPointsUpdate(sessionUserId);
  }, [refresh, checkSession, sessionUserId]);
  useEffect(() => {
    const renew = () => {
      if (document.visibilityState === "visible") {
        void checkSession();
        if (sessionUserId && ["dashboard", "war", "warWeek", "snipes", "clan", "me"].includes(view)) void refresh();
      }
    };
    const interval = setInterval(() => {
      if (document.visibilityState === "visible") void checkSession();
    }, 5 * 60 * 1000);
    window.addEventListener("focus", renew);
    document.addEventListener("visibilitychange", renew);
    return () => {
      clearInterval(interval);
      window.removeEventListener("focus", renew);
      document.removeEventListener("visibilitychange", renew);
    };
  }, [sessionUserId, view, checkSession, refresh]);
  useEffect(() => {
    if (!["dashboard", "war", "warWeek", "snipes"].includes(view) || !sessionUserId) return;
    const interval = setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, 30000);
    return () => clearInterval(interval);
  }, [view, sessionUserId, refresh]);
  // The page's own screen starts downloading now, alongside its numbers (when it isn't in the first download).
  useEffect(() => {
    preloadScreen(view);
  }, [view]);
  // Once the first screen is up, the other screens download quietly while the phone is idle.
  useBackgroundScreens(data ? session?.user?.role : undefined);
  function selectWeek(value: string) {
    const next = new URLSearchParams(params.toString());
    next.set("week", currentWeek(new Date(`${value}T00:00:00Z`)));
    next.delete("snapshot");
    router.push(`${pathname}?${next}`);
  }
  async function signOut() {
    try {
      await api("/api/auth/logout", { method: "POST" });
      await forgetOfflineCopies();
      window.location.href = "/";
    } catch (e) {
      notify((e as Error).message, true);
    }
  }
  if (!session)
    return (
      <div className="initial-loading">
        <span className="brand-mark">
          <ClanBrand decorative />
        </span>
        {sessionError ? (
          <>
            <h2>{t("Couldn’t connect to the tracker")}</h2>
            <p>{t(sessionError)}</p>
            <button
              className="button primary"
              onClick={() => window.location.reload()}
            >
              {t("Try again")}
            </button>
          </>
        ) : (
          <>
            <LoaderCircle className="spin" size={22} />
            <p>{t("Loading…")}</p>
          </>
        )}
      </div>
    );
  if (!session.user)
    return (
      <Login
        configured={session.configured}
        error={session.error || params.get("error") || ""}
      />
    );
  const user =
    data?.currentUser.id === session.user.id
      ? data.currentUser
      : session.user;
  const denied = ADMIN_VIEWS.includes(view) && user.role !== "ADMIN";
  const dataMatches = !!data && data.week === week && loadedSnapshotId === snapshotId;
  // Home normally shows this week; a link from Weekly History opens an earlier week instead.
  const pastHome = snapshotId !== null || week !== currentWeek();
  return (
    <RecognitionProvider enabled={!!sessionUserId}>
    <div className="app-shell">
      <PullToRefresh onRefresh={pullRefresh} />
      <Celebrations />
      {mobileOpen && (
        <button
          className="sidebar-scrim"
          aria-label={t("Close navigation")}
          onClick={() => setMobileOpen(false)}
        />
      )}
      <aside className={`sidebar ${mobileOpen ? "open" : ""}`}>
        <Link className="brand" href="/">
          <span className="brand-mark">
            <ClanBrand decorative />
          </span>
          <span>
            <strong>TURMOIL</strong>
            <small>{t("CLAN HUB")}</small>
          </span>
        </Link>
        <span className="sidebar-label">{t("CLAN WORKSPACE")}</span>
        <nav aria-label={t("Main navigation")}>
          {sideMenu(user.role)
            .map((entry) => {
              const { section, label, tabs, admin } = entry;
              const NavIcon = SECTION_ICONS[section];
              const active = sideMenuActive(entry, view);
              return (
                <Link
                  href={VIEW_HREF[tabs[0].view]}
                  key={section}
                  className={`nav-link ${active ? "active" : ""}${section === "snipes" && snipeOpen ? " snipe-open" : ""}`}
                  aria-current={active ? "page" : undefined}
                  onClick={() => setMobileOpen(false)}
                >
                  <NavIcon size={19} />
                  <span>{t(label)}</span>
                  {section === "snipes" && snipesToAnswer > 0 && <SnipeBadge count={snipesToAnswer} />}
                  {section === "snipes" && snipeOpen && <span className="visually-hidden">{t("A snipe is open")}</span>}
                  {admin && (
                    <span className="nav-admin">
                      <ShieldCheck size={13} />
                    </span>
                  )}
                  {active && <span className="nav-active-dot" />}
                </Link>
              );
            })}
        </nav>
        <div className="sidebar-bottom">
          <div className="game-card">
            <Swords size={22} />
            <div>
              <strong>Forge Master</strong>
            </div>
          </div>
          <button className="nav-link help-link" onClick={() => setHelp(true)}>
            <CircleHelp size={18} />
            {t("Tracker guide")}
            <ArrowUpRight size={14} />
          </button>
          <div className="sidebar-profile">
            <Avatar member={user} />
            <div>
              <strong><MemberName member={user} /></strong>
              <MemberTitle member={user} />
              <span>
                {user.role === "ADMIN" ? t("Clan admin") : t("Clan member")}
              </span>
            </div>
            <button
              className="icon-button"
              title={t("Sign out")}
              aria-label={t("Sign out")}
              onClick={signOut}
            >
              <LogOut size={17} />
            </button>
          </div>
        </div>
      </aside>
      <div className="workspace">
        <header className="topbar">
          <div className="breadcrumb">
            {/* Members find every page in the bar along the bottom and the tabs at the top (Builds is under Me); leaders keep the full menu. */}
            {user.role === "ADMIN" && <button
              className="icon-button mobile-menu"
              aria-label={t("Open navigation")}
              aria-expanded={mobileOpen}
              onClick={() => setMobileOpen(true)}
            >
              <Menu size={22} />
            </button>}
            <span>Turmoil Clan Hub</span>
            <ChevronRight size={13} />
            <strong>{t(viewNames[view])}</strong>
          </div>
          <div className="topbar-actions">
            <LanguagePicker className="topbar-language" />
            <ClanPointsBalance memberId={user.id} revision={data?.currentUser.lastUpdatedAt} />
            {session.demo && <span className="demo-pill">{t("Demo workspace")}</span>}
            <span className="connection">
              <i />
              {t("Clan connected")}
            </span>
            <div className="notification-wrap">
              <button
                className={`icon-button ${notifications ? "selected" : ""}`}
                aria-label={t("Recent activity")}
                onClick={() => setNotifications(!notifications)}
              >
                <Bell size={19} />
                <span className="notification-dot" />
              </button>
              {notifications && (
                <div className="notification-panel">
                  <h3>{t("Recent clan activity")}</h3>
                  {data?.entries
                    .slice()
                    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
                    .slice(0, 4)
                    .map((entry) => (
                      <div key={entry.id}>
                        <CheckCircle2 size={17} />
                        <p>
                          <strong>{entry.updatedBy.username}</strong> {t("updated resources")}
                          <small>{ago(entry.updatedAt, t)}</small>
                        </p>
                      </div>
                    ))}
                  {!data?.entries.length && <p>{t("No resource bank updates yet.")}</p>}
                </div>
              )}
            </div>
            <Link className="topbar-me" href="/me" aria-label={t("Me")} title={t("Me")}>
              <Avatar member={user} small />
            </Link>
          </div>
        </header>
        <main className="main-content">
          <OfflineBanner />
          {sectionTabs(view, user.role).length > 0 && (
            <nav className="section-tabs" aria-label={t(sectionOf(view).label)}>
              {sectionTabs(view, user.role).map((tab) => (
                <Link key={tab.view} href={VIEW_HREF[tab.view]} className={tab.view === view ? "active" : ""} aria-current={tab.view === view ? "page" : undefined}>
                  {t(tab.label)}
                </Link>
              ))}
            </nav>
          )}
          <div className={`page-heading${view === "dashboard" && !pastHome ? " home-heading" : ""}`}>
            <div>
              <h1>
                {view !== "dashboard" ? t(viewNames[view]) : pastHome ? t("Resource Dashboard") : <HomeGreeting name={user.username} />}
              </h1>
              {(view !== "dashboard" || pastHome) && <p>
                {t(view === "dashboard"
                  ? "Saved weekly totals for the clan."
                  : view === "resources"
                    ? "Copy each number from the game, then press Save. A complete save earns 20 Clan Points."
                    : view === "members"
                      ? "Manage who can use the tracker."
                      : view === "tech" ? "The clan’s tech tree and what we spend vials on next."
                      : view === "builds" ? "The strongest builds right now, checked against 1vcian’s site every day."
                      : view === "clan" ? "How the clan is doing, and where you stand."
                      : view === "me" ? "Your numbers, your Clan Points and your settings."
                      : view === "status" ? "Every member’s week at a glance. Remind the ones who haven’t saved."
                      : view === "settings" ? "Clan Hub settings for leadership."
                      : view === "standings" ? "Who carries the clan in wars, who needs to step up, and who’s hoarding."
                      : view === "discordPosts" ? "The #about-us and guide posts in Discord. Check each one before it goes out."
                      : view === "hoarding" ? "Who’s hoarding, who saves well, and who adds the least in wars. Only admins can see this page."
                      : view === "warResults" ? "Final clan war scores, read from the end-of-war screenshots."
                      : view === "vials" ? "Clan tech vial donations, read from the donation screenshots."
                      : view === "ranking" ? "Everyone ranked by how much they contribute. The bottom of the list is who to talk to first when space is needed."
                      : view === "war" ? "Pick activities to estimate the clan’s war points."
                      : view === "warWeek" ? "What scores on each war day, and how much the clan has saved for it."
                      : view === "spending" ? "Who spends first on each Fight Day, and whether you’re ready to ascend."
                        : view === "snipes" ? "Plan events and say when you can join."
                          : view === "store" ? "Earn Clan Points by saving your resources each week, voting for Fight Days and joining snipes."
                          : view === "weeks" ? "Saved every Monday at 00:00 UTC, with who was in the clan then. Saved weeks can’t be changed."
                            : "Saved weekly totals for the clan.")}
              </p>}
            </div>
            {(view === "weeks" || (view === "resources" && (user.role === "ADMIN" || week !== currentWeek())) || (view === "dashboard" && pastHome)) && (
              <div className="week-control">
                <button
                  className="icon-button"
                  aria-label={t("Previous week")}
                  onClick={() => selectWeek(shiftWeek(week, -1))}
                >
                  <ChevronLeft size={17} />
                </button>
                <label className="week-picker">
                  <CalendarDays size={16} />
                  <span>{t("Week of {date}", { date: formatWeek(week) })}</span>
                  <ChevronDown size={14} />
                  <input
                    aria-label={t("Select week")}
                    type="date"
                    value={week}
                    onChange={(e) =>
                      e.target.value && selectWeek(e.target.value)
                    }
                  />
                </label>
                <button
                  className="icon-button"
                  aria-label={t("Next week")}
                  onClick={() => selectWeek(shiftWeek(week, 1))}
                >
                  <ChevronRight size={17} />
                </button>
              </div>
            )}
          </div>
          {error && (
            <div className="error-banner" role="alert">
              <span>{t(error)}</span>
              <button onClick={refresh}>{t("Retry")}</button>
            </div>
          )}
          <Fragment key={pageKey}>
          {denied ? (
            <section className="empty-state">
              <ShieldCheck size={32} />
              <h2>{t("Admin access required")}</h2>
              <p>{t("Only clan admins can manage the member roster.")}</p>
              <Link href="/" className="button primary">
                {t("Home")}
              </Link>
            </section>
          ) : !dataMatches && loading ? (
            <DashboardSkeleton />
          ) : data && dataMatches && view === "dashboard" ? (
            data.live === false ? (
              <>
                <div className="home-history">
                  <span>{t("{count} of {total} members", { count: data.stats.submittedMembers, total: data.stats.totalMembers })} {t("had resources in this saved week")}</span>
                  <div className="section-actions">
                    <Link className="button subtle" href={`/resources?week=${week}${snapshotId ? `&snapshot=${encodeURIComponent(snapshotId)}` : ""}`}>{t("View saved resources")}</Link>
                    <Link className="button secondary" href="/">{t("Back to this week")}<ArrowRight size={15} /></Link>
                  </div>
                </div>
                <ClanTotals data={data} week={week} snapshotId={snapshotId} admin={user.role === "ADMIN"} warRates={warRates} warTech={warTech} notify={notify} />
              </>
            ) : (
              <HomeWeek data={data} notify={notify} leader={user.role === "ADMIN" ? <LeaderTodoCard /> : undefined} />
            )
          ) : data && dataMatches && view === "clan" ? (
            <ClanRankings data={data} week={week} snapshotId={snapshotId} admin={user.role === "ADMIN"} warRates={warRates} warTech={warTech} notify={notify} />
          ) : data && dataMatches && view === "me" ? (
            <MePage data={data} notify={notify} refresh={refresh} onSignOut={() => void signOut()} onOpenGuide={() => setHelp(true)} />
          ) : data && view === "status" ? (
            <StatusBoard notify={notify} />
          ) : data && dataMatches && view === "resources" ? (
            <>
              {/* Days 6–7: vote for the next war's clan days right where you update (only on your own, current form). */}
              {!snapshotId && week === currentWeek() && (!params.get("member") || params.get("member") === user.id) && <>
                <ResourcesVote memberId={user.id} notify={notify} />
                {/* Enough saved to ascend: it says so and asks whether you will this week. */}
                <AscendPrompt entry={data.entries.find((item) => item.memberId === user.id)} notify={notify} />
              </>}
              <ResourceForm
                data={data}
                week={week}
                memberId={params.get("member")}
                snapshotId={snapshotId}
                notify={notify}
                refresh={refresh}
              />
            </>
          ) : data && view === "vials" ? (
            <WarResults kind="vials" members={data.members} meId={user.id} admin={user.role === "ADMIN"} notify={notify} />
          ) : data && view === "ranking" ? (
            <ContributionRanking />
          ) : data && view === "warResults" ? (
            <WarResults members={data.members} meId={user.id} admin={user.role === "ADMIN"} notify={notify} />
          ) : data && view === "tech" ? (
            <ClanTech notify={notify} />
          ) : data && view === "builds" ? (
            <Builds notify={notify} />
          ) : data && view === "settings" ? (
            <LeadershipSettings />
          ) : data && view === "standings" ? (
            <ClanStandings meId={user.id} />
          ) : data && view === "discordPosts" ? (
            <GuidePosts notify={notify} />
          ) : data && view === "hoarding" ? (
            <HoardingWatch notify={notify} />
          ) : data && view === "members" ? (
            <MembersManager currentUser={user} notify={notify} refresh={refresh} />
          ) : data && dataMatches && view === "weeks" ? (
            <WeeklyHistory data={data} notify={notify} refresh={refresh} />
          ) : data && view === "warWeek" ? (
            <WarWeek data={data} rates={warRates} tech={warTech} admin={user.role === "ADMIN"} notify={notify} />
          ) : data && view === "spending" ? (
            <SpendingOrder data={data} notify={notify} />
          ) : data && view === "war" ? (
            <WarPlanner data={data} notify={notify} refresh={refresh} />
          ) : data && view === "snipes" ? (
            <SnipePlanner data={data} notify={notify} refresh={refresh} />
          ) : data && view === "store" ? (
            <DewStore data={data} notify={notify} refresh={refresh} />
          ) : null}
          </Fragment>
          <footer className="page-footer">
            <span>
              <Flame size={13} />
              {t("THE TURMOIL WAY")}
            </span>
          </footer>
        </main>
      </div>
      <nav className="bottom-bar" aria-label={t("Quick navigation")}>
        {phoneBar().map(({ section, short, tabs }) => {
          const NavIcon = SECTION_ICONS[section];
          return <Link key={section} href={VIEW_HREF[tabs[0].view]} className={[sectionOf(view).section === section ? "active" : "", section === "snipes" && snipeOpen ? "snipe-open" : ""].filter(Boolean).join(" ") || undefined} aria-current={sectionOf(view).section === section ? "page" : undefined}>
            <NavIcon size={20} />
            <span>{t(short)}</span>
            {section === "snipes" && snipesToAnswer > 0 && <SnipeBadge count={snipesToAnswer} />}
            {section === "snipes" && snipeOpen && <span className="visually-hidden">{t("A snipe is open")}</span>}
          </Link>;
        })}
      </nav>
      {toast && (
        <div
          className={`toast ${toast.error ? "toast-error" : ""}`}
          role="status"
        >
          {toast.error ? <X size={18} /> : <CheckCircle2 size={18} />}
          {t(toast.message)}
          <button
            className="icon-button"
            aria-label={t("Dismiss notification")}
            onClick={() => setToast(null)}
          >
            <X size={15} />
          </button>
        </div>
      )}
      {help && (
        <div className="modal-backdrop" onClick={() => setHelp(false)}>
          <section
            className="guide-modal"
            role="dialog"
            aria-modal="true"
            aria-label={t("Tracker guide")}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              className="icon-button modal-close"
              aria-label={t("Close guide")}
              onClick={() => setHelp(false)}
            >
              <X size={20} />
            </button>
            <span className="brand-mark">
              <ClanBrand decorative />
            </span>
            <h2>{t("How the tracker works")}</h2>
            <p>{t("Open My Resources, copy each number from the game, and press Save. Your numbers stay saved until you change them.")}</p>
            <div className="guide-row">
              <Backpack size={20} />
              <div>
                <strong>{t("1. Fill in every box")}</strong>
                <p>{t("Not sure where a number is? Tap “Where do I find this?” under the box to see a picture of the game screen.")}</p>
              </div>
            </div>
            <div className="guide-row">
              <Check size={20} />
              <div>
                <strong>{t("2. Press Save each week")}</strong>
                <p>{t("Saving a complete form earns 20 Clan Points each week. You only need to change numbers that changed.")}</p>
              </div>
            </div>
            <div className="guide-row">
              <CalendarDays size={20} />
              <div>
                <strong>{t("3. Weekly totals")}</strong>
                <p>{t("Every Monday at 00:00 UTC the clan totals are saved. You can view past weeks, but not change them.")}</p>
              </div>
            </div>
            <Link className="button secondary guide-modal-link" href="/guide">
              {t("See the picture guide")}
              <ArrowRight size={16} />
            </Link>
            <button className="button primary" onClick={() => setHelp(false)}>
              {t("Got it")}
              <Check size={16} />
            </button>
          </section>
        </div>
      )}
    </div>
    </RecognitionProvider>
  );
}

function Login({ configured, error }: { configured: boolean; error: string }) {
  const t = useT();
  // Signing in comes back to this page (a reminder's link to the resource form, say), not always Home.
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const returnTo = `${pathname}${search ? `?${search}` : ""}`;
  const messages: Record<string, string> = {
    "auth-cancelled":
      "Discord authorization was cancelled. You can try signing in again.",
    "invalid-state": "Your sign-in request expired. Please start again.",
    "guild-required":
      "You need to belong to the Turmoil Discord server to sign in.",
    "role-required":
      "Your Discord account needs the required Turmoil role to sign in.",
    "account-inactive":
      "Your tracker account has been deactivated. Contact a clan admin.",
    "discord-unavailable":
      "Discord is temporarily unavailable. Please try again shortly.",
    "discord-auth-failed":
      "Your Discord authorization expired. Please sign in again.",
    "sign-in-failed":
      "Discord sign-in could not be completed. Please try again.",
  };
  const message =
    messages[error] ||
    (error ? "Discord sign-in could not be completed. Please try again." : "");
  return (
    <main className="login-page">
      <div className="login-grid" />
      <div className="login-brand">
        <span className="brand-mark">
          <ClanBrand decorative />
        </span>
        <strong>TURMOIL</strong>
      </div>
      <LanguagePicker className="login-language" />
      <div className="login-stage">
        <div className="login-art">
          <ClanBrand
            variant="full"
            className="login-crest"
            size={480}
            sizes="(max-width: 650px) 195px, (max-width: 900px) 340px, 480px"
          />
          <span className="crest-caption">{t("THE TURMOIL WAY")}</span>
        </div>
        <section className="login-card">
          <h1>
            Turmoil
            <br />
            <span>Clan Hub</span>
          </h1>
          <p>{t("Sign in with Discord once. This device will remember you.")}</p>
          {message && (
            <div className="error-banner" role="alert">
              {t(message)}
            </div>
          )}
          <a
            className={`button discord-button ${!configured ? "disabled" : ""}`}
            href={configured ? loginHref(returnTo) : undefined}
            aria-disabled={!configured}
          >
            <DiscordIcon />
            {t("Continue with Discord")}
            <ArrowRight size={17} />
          </a>
          <p className="login-device-note">{t("Opened this from Discord on your phone? Tap ⋯ and choose “Open in browser” so you stay signed in.")}</p>
          <div className="login-security">
            <ShieldCheck size={15} />
            {t("Only for members of the Turmoil clan")}
          </div>
          {!configured && (
            <p className="login-config">
              Discord login is awaiting configuration. Follow the repository setup
              guide to connect your Discord application.
            </p>
          )}
        </section>
      </div>
    </main>
  );
}

interface EntryBox {
  /** Accessible name of the box (also used by the picture guide). */
  label: string;
  /** Small caption shown above the box when a line has two boxes. */
  caption?: string;
  decimal?: boolean;
  /** Can stay empty: the Hub uses the usual figure shown as its placeholder. */
  optional?: boolean;
  placeholder?: string;
  value: string;
  /** The saved number: shown under the box once it's changed, so the old one stays in view. */
  saved?: string;
  onChange: (value: string) => void;
  suffix?: string;
}

/** Under a changed box: the saved number, or a warning when the new one is ten times bigger (an extra digit?). */
function SavedHint({ box }: { box: EntryBox }) {
  const t = useT();
  if (box.saved === undefined || box.saved === "" || box.value === box.saved) return null;
  const saved = Number(box.saved);
  const now = Number(box.value);
  const shown = box.decimal ? box.saved : numberFormat(saved);
  const jump = saved > 0 && now >= saved * 10 && now >= 100;
  return <small className={`entry-row-was${jump ? " jump" : ""}`} role={jump ? "status" : undefined}>
    {jump ? t("Ten times the saved {value}. Check for an extra digit.", { value: shown }) : t("Saved: {value}", { value: shown })}
  </small>;
}

/** Keeps only digits (and one decimal point where allowed), so letters and commas can't be typed. */
function digitsOnly(value: string, decimal: boolean): string {
  const cleaned = value.replace(decimal ? /[^0-9.]/g : /[^0-9]/g, "");
  if (!decimal) return cleaned;
  const [whole, ...rest] = cleaned.split(".");
  return rest.length ? `${whole}.${rest.join("")}` : whole;
}

/**
 * Tapping a filled box selects its number, so typing replaces it instead of gluing on ("400" into
 * "321" used to give 400321). The tap's own mouseup would put the caret back, so it is skipped once.
 */
function selectBox(event: ReactFocusEvent<HTMLInputElement>) {
  const box = event.currentTarget;
  box.dataset.justFocused = "1";
  requestAnimationFrame(() => box.setSelectionRange(0, box.value.length));
}
function keepSelection(event: ReactMouseEvent<HTMLInputElement>) {
  if (event.currentTarget.dataset.justFocused !== "1") return;
  delete event.currentTarget.dataset.justFocused;
  event.preventDefault();
}
/** Numbers typed into the resource form but not saved yet, kept on this phone. */
interface FormDraft {
  /** When the saved entry was last updated: a later save makes this draft out of date. */
  base: string;
  values: Record<string, string>;
  costs: Record<string, string>;
  planning: Record<string, string>;
  notes: string;
}
function readFormDraft(key: string, base: string): FormDraft | null {
  try {
    const draft = JSON.parse(window.localStorage.getItem(key) ?? "null") as FormDraft | null;
    if (draft && draft.base === base) return draft;
    if (draft) window.localStorage.removeItem(key);
  } catch { /* private mode or unreadable: nothing kept */ }
  return null;
}
function writeFormDraft(key: string, draft: FormDraft | null) {
  try {
    if (draft) window.localStorage.setItem(key, JSON.stringify(draft));
    else window.localStorage.removeItem(key);
  } catch { /* private mode: kept for this visit only */ }
}

/** The keypad's Next key: on to the next box in the form; after the last box, the keypad closes. */
function focusNextBox(current: HTMLInputElement) {
  const boxes = Array.from(current.form?.querySelectorAll<HTMLInputElement>(".entry-row input") ?? []);
  const next = boxes.at(boxes.indexOf(current) + 1);
  if (next) next.focus();
  else current.blur();
}

/** One line of the resource form: what to enter on the left, small boxes on the right. */
function EntryRow({ id, label, icon, badge, help, guide, boxes }: {
  id: string;
  label: string;
  icon?: ReactNode;
  /** A short tag after the label, e.g. "New". */
  badge?: string;
  help: string;
  guide?: ReactNode;
  boxes: EntryBox[];
}) {
  return (
    <div className={`entry-row${boxes.length > 1 ? " entry-row-pair" : ""}${icon ? " has-icon" : ""}`}>
      <div className="entry-row-text">
        {icon && <span className="entry-row-icon" aria-hidden="true">{icon}</span>}
        <label htmlFor={`field-${id}-0`}>{label}{badge && <span className="entry-row-badge">{badge}</span>}</label>
        <small className="field-help" id={`help-${id}`}>{help}</small>
      </div>
      <div className="entry-row-boxes">
        {boxes.map((box, index) => (
          <div className="entry-row-box" key={box.label}>
            {box.caption && <span className="entry-row-caption" aria-hidden="true">{box.caption}</span>}
            <div className="entry-row-field">
              <input
                id={`field-${id}-${index}`}
                aria-label={box.label}
                aria-describedby={`help-${id}`}
                type="text"
                inputMode={box.decimal ? "decimal" : "numeric"}
                enterKeyHint="next"
                autoComplete="off"
                required={!box.optional}
                placeholder={box.placeholder}
                value={box.value}
                onFocus={selectBox}
                onMouseUp={keepSelection}
                onKeyDown={(event) => {
                  if (event.key !== "Enter") return;
                  event.preventDefault();
                  focusNextBox(event.currentTarget);
                }}
                onChange={(event) => box.onChange(digitsOnly(event.target.value, !!box.decimal))}
              />
              {box.suffix && <span className="entry-row-suffix" aria-hidden="true">{box.suffix}</span>}
            </div>
            <SavedHint box={box} />
          </div>
        ))}
      </div>
      {guide ? <div className="entry-row-guide">{guide}</div> : null}
    </div>
  );
}

function ResourceForm({
  data,
  week,
  memberId,
  snapshotId,
  notify,
  refresh,
}: {
  data: DashboardResponse;
  week: string;
  memberId: string | null;
  snapshotId: string | null;
  notify: (message: string, error?: boolean) => void;
  refresh: () => Promise<void>;
}) {
  const t = useT();
  const router = useRouter();
  const selected =
    data.currentUser.role === "ADMIN" && memberId
      ? (data.members.find((member) => member.id === memberId) ??
        data.currentUser)
      : data.currentUser;
  const entry = data.entries.find((item) => item.memberId === selected.id);
  const savedResources = entry?.resources ?? EMPTY_RESOURCES;
  const savedCosts = entry?.summoningCosts ?? EMPTY_SUMMONING_COSTS;
  const savedPlanning = entry?.planningDetails ?? EMPTY_PLANNING_DETAILS;
  const readOnly = data.live === false;
  const legacyHistory = readOnly && savedPlanning.calculationVersion !== 2 && savedPlanning.extraMountChancePercent === undefined && savedPlanning.extraPetSummonPercent === undefined;
  type PlanningFieldKey = Exclude<keyof PlanningDetails, "calculationVersion">;
  const isChance = (key: PlanningFieldKey) => key === "extraMountChancePercent" || key === "extraPetSummonPercent";
  const planningMaximum = (key: PlanningFieldKey) => isChance(key) ? 1000 : key === "forgeLevel" ? FORGE_MAX_LEVEL : key.endsWith("Level") ? 1_000_000_000 : 1_000_000;
  // Optional boxes can stay empty: the Hub then uses the clan's usual figure.
  const planningFields: { key: PlanningFieldKey; label: string; help: string; picture?: GuidedField; where?: string; optional?: boolean }[] = [
    { key: "skillLevel", label: "Skill level", help: "Tap ⓘ next to the Summon button on the Skills screen.", picture: "skillLevel", where: "Skills screen → tap ⓘ next to Summon. Use the Level number at the top." },
    { key: "mountLevel", label: "Mount level", help: "Tap ⓘ next to the Summon button on the Mounts screen.", picture: "mountLevel", where: "Mounts screen → tap ⓘ next to Summon. Use the Level number at the top." },
    { key: "eggLevel", label: "Egg/pet level", help: legacyHistory ? "Saved for reference alongside the original planned actions." : "Tap ⓘ next to the Summon button on the Pets screen.", picture: legacyHistory ? undefined : "eggLevel", where: "Pets screen → tap ⓘ next to Summon. Use the Level number at the top." },
    ...(legacyHistory ? [
      { key: "newMountMerges" as const, label: "Newly summoned mount merges", help: "Original planned merge count saved in this snapshot." },
      { key: "eggMerges" as const, label: "Existing egg/pet merges", help: "Original existing merge count saved in this snapshot." },
      { key: "eggSummonMerges" as const, label: "Egg/pet summon then merge", help: "Original future summon/merge count saved in this snapshot." },
    ] : [
      { key: "forgeLevel" as const, label: "Forge level", help: "Your Forge level, from the Forge screen. It makes your hammer points exact.", optional: true },
      { key: "extraMountChancePercent" as const, label: "Extra mount chance %", help: "Enter the number only, e.g. 42. Enter 0 if you have none.", picture: "extraMountChancePercent" as const, where: "Tech Tree → tap ⓘ to open Total Bonuses → “Chance to summon an extra mount”." },
      { key: "extraPetSummonPercent" as const, label: "Extra pet summon %", help: "Enter the number only, e.g. 50. Enter 0 if you have none.", picture: "extraPetSummonPercent" as const, where: "Tech Tree → tap ⓘ to open Total Bonuses → “Chance to summon an extra egg”." },
    ]),
  ];
  const planningText = (details: PlanningDetails, key: PlanningFieldKey) => details[key] === undefined || (!entry && !readOnly && key.endsWith("Level")) ? "" : String(details[key]);
  const draftPlanning = (details: PlanningDetails) => Object.fromEntries(planningFields.map(({ key }) => [key, planningText(details, key)])) as Record<PlanningFieldKey, string>;
  const [planningValues, setPlanningValues] = useState(() => draftPlanning(savedPlanning));
  const resourceKeys = RESOURCE_FIELDS.map(({ key }) => key as ResourceKey);
  const potionsNeverAsked = !!entry && !readOnly && Date.parse(entry.updatedAt) < POTIONS_RETURNED;
  // A member's first save starts with empty boxes, not zeros, so nothing counts as filled until it's typed.
  const draftResources = (resources: ResourceValues) =>
    Object.fromEntries(
      resourceKeys.map((key) => [key, !entry || (key === "potions" && potionsNeverAsked) ? "" : String(resources[key])]),
    ) as Record<ResourceKey, string>;
  const draftCosts = (costs: SummoningCosts): Record<keyof SummoningCosts, string> => ({
    // A saved 0 means the box was left empty (the usual cost is used).
    fiveSkills: entry && costEntered(costs.fiveSkills) ? String(costs.fiveSkills) : "",
    mount: entry && costEntered(costs.mount) ? String(costs.mount) : "",
  });
  const [values, setValues] = useState<Record<ResourceKey, string>>(() =>
    draftResources(savedResources),
  );
  const [costValues, setCostValues] = useState<Record<keyof SummoningCosts, string>>(() => draftCosts(savedCosts));
  const [notes, setNotes] = useState(entry?.notes ?? "");
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [afterSave, setAfterSave] = useState<"first" | "again" | null>(null);
  // No connection when Save was pressed: the numbers wait on this phone and go when it's back online.
  const [waiting, setWaiting] = useState(false);
  const online = useOnline();
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (online && waiting) {
      setWaiting(false);
      formRef.current?.requestSubmit();
    }
  }, [online, waiting]);
  const savedDraft = draftResources(savedResources);
  const savedCostDraft = draftCosts(savedCosts);
  const dirty =
    resourceKeys.some((key) => values[key] !== savedDraft[key]) ||
    costValues.fiveSkills !== savedCostDraft.fiveSkills ||
    costValues.mount !== savedCostDraft.mount ||
    planningFields.some(({ key }) => planningValues[key] !== planningText(savedPlanning, key)) ||
    notes !== (entry?.notes ?? "");
  // Numbers typed but not saved stay on this phone (per member and week), so switching tabs or
  // closing the app never loses them. A save since then makes the kept numbers out of date.
  const draftKey = `turmoil-draft:${selected.id}:${week}`;
  const draftBase = entry?.updatedAt ?? "";
  const touched = useRef(false);
  const touch = () => { touched.current = true; };
  useEffect(() => {
    touched.current = false;
    const kept = readOnly ? null : readFormDraft(draftKey, draftBase);
    setValues({ ...draftResources(entry?.resources ?? EMPTY_RESOURCES), ...kept?.values });
    setCostValues({ ...draftCosts(entry?.summoningCosts ?? EMPTY_SUMMONING_COSTS), ...kept?.costs });
    setPlanningValues({ ...draftPlanning(entry?.planningDetails ?? EMPTY_PLANNING_DETAILS), ...kept?.planning });
    setNotes(kept?.notes ?? entry?.notes ?? "");
    setFormError("");
    if (kept) notify(t("Your unsaved numbers are back. Tap Save when you’re ready."));
  }, [selected.id, week, entry]);
  useEffect(() => {
    if (readOnly || !touched.current) return;
    writeFormDraft(draftKey, dirty ? { base: draftBase, values, costs: costValues, planning: planningValues, notes } : null);
  }, [readOnly, dirty, draftKey, draftBase, values, costValues, planningValues, notes]);
  useLeaveGuard(dirty && !readOnly, t("Your numbers aren’t saved yet. Leave anyway? They stay on this phone until you save."));
  const enteredNumber = (value: string | undefined) => !value?.trim() ? Number.NaN : Number(value);
  // Empty summon costs are sent as 0 and an empty Forge level is left out: both use the usual figures.
  const optionalCost = (value: string | undefined) => !value?.trim() ? 0 : Number(value);
  const draftBank = {
    resources: Object.fromEntries(resourceKeys.map((key) => [key, enteredNumber(values[key])])) as ResourceValues,
    summoningCosts: { fiveSkills: optionalCost(costValues.fiveSkills), mount: optionalCost(costValues.mount) },
    planningDetails: { ...CHANCE_PLANNING_DETAILS, ...savedPlanning, ...Object.fromEntries(planningFields.map(({ key, optional }) => [key, optional && !planningValues[key]?.trim() ? undefined : enteredNumber(planningValues[key])])), calculationVersion: 2 as const },
  };
  const completeness = assessBankCompleteness(draftBank);
  // Levels and extra chances rarely change: once saved, show them in a short summary.
  const [showLevels, setShowLevels] = useState(false);
  const levelsSaved = !legacyHistory && !!entry && planningFields.every(({ key, optional }) => optional || planningText(savedPlanning, key) !== "");
  const levelsFolded = !readOnly && levelsSaved && !showLevels && !planningFields.some(({ label }) => completeness.missing.includes(label));
  const [noteOpen] = useState(() => !!entry?.notes);
  async function save(event: FormEvent) {
    event.preventDefault();
    if (readOnly) return;
    const firstSave = !entry;
    if (!completeness.complete) {
      setFormError(t("Some boxes are still empty or wrong: {fields}.", { fields: completeness.missing.map((field) => t(field)).join(", ") }));
      return;
    }
    const planningDetails = draftBank.planningDetails;
    const resources = draftBank.resources;
    const summoningCosts: SummoningCosts = draftBank.summoningCosts;
    const invalidResource = RESOURCE_FIELDS.find(({ key }) => {
      const value = resources[key as ResourceKey];
      return (
        !Number.isInteger(value) ||
        value < 0 ||
        value > resourceMaximum(key as ResourceKey)
      );
    });
    if (invalidResource) {
      setFormError(
        t("{field}: enter a whole number from 0 to {max}, with no commas or letters.", { field: t(invalidResource.label), max: numberFormat(resourceMaximum(invalidResource.key as ResourceKey)) }),
      );
      return;
    }
    if (
      costEntered(summoningCosts.fiveSkills) && (
      summoningCosts.fiveSkills < SKILL_SUMMON_COST_MIN ||
      summoningCosts.fiveSkills > SKILL_SUMMON_COST_MAX ||
      !skillCostHasValidPrecision(summoningCosts.fiveSkills))
    ) {
      setFormError(
        t("Skill summon cost (×5) must be between 150 and 200, for example 150."),
      );
      return;
    }
    if (
      costEntered(summoningCosts.mount) && (
      summoningCosts.mount < MOUNT_SUMMON_COST_MIN ||
      summoningCosts.mount > MOUNT_SUMMON_COST_MAX)
    ) {
      setFormError(t("Mount summon cost must be between 37.5 and 50, for example 40."));
      return;
    }
    setSaving(true);
    setFormError("");
    try {
      await api<EntryResponse>("/api/bank", {
        method: "PUT",
        body: JSON.stringify({
          memberId: selected.id,
          resources,
          summoningCosts,
          planningDetails,
          notes,
        }),
      });
      writeFormDraft(draftKey, null);
      touched.current = false;
      announceClanPointsUpdate(selected.id);
      await refresh();
      notify(
        selected.id === data.currentUser.id
          ? t("Saved! Thank you. Clan totals are updated.")
          : t("{name}’s resources are saved.", { name: selected.username }),
      );
      if (selected.id === data.currentUser.id) {
        // Once per phone, right after their own save: home-screen help and Discord reminders.
        if (shouldOfferAfterSave(data.currentUser)) setAfterSave(firstSave ? "first" : "again");
        else if (firstSave) celebrate(t("🎉 Your first save! Welcome to the clan’s numbers."), "first-save");
        // Streak milestones are celebrated once each.
        void fetch("/api/dew", { cache: "no-store" })
          .then((response) => response.ok ? response.json() as Promise<DewResponse> : null)
          .then((dew) => {
            const weeks = dew?.streak?.weeks ?? 0;
            if (dew?.resourceRewardEarned && [4, 8, 12, 26, 52].includes(weeks)) {
              celebrate(t("🔥 {count} weeks in a row! Thanks for keeping the clan’s numbers fresh.", { count: weeks }), `streak:${weeks}:${week}`);
            }
          })
          .catch(() => undefined);
      }
    } catch (e) {
      if ((e as Error).message === OFFLINE_MESSAGE || !navigator.onLine) {
        setWaiting(true);
        setFormError(t("You’re offline. Your numbers are kept on this phone and will be saved when you’re back online."));
        // Also as a toast: the note above the form may be off screen when Save is pressed.
        notify(t("You’re offline. Your numbers are kept on this phone and will be saved when you’re back online."));
      } else setFormError(t((e as Error).message));
    } finally {
      setSaving(false);
    }
  }
  const update = (key: ResourceKey, value: string) => {
    touch();
    setValues((existing) => ({
      ...existing,
      [key]: value,
    }));
  };
  return (
    <>
    {afterSave && <AfterSaveSheet member={data.currentUser} first={afterSave === "first"} notify={notify} onClose={() => setAfterSave(null)} />}
    <form ref={formRef} className="resource-form" onSubmit={save} noValidate>
      {data.currentUser.role === "ADMIN" && <div className="entry-profile panel">
        <Avatar member={selected} />
        <div>
          <strong>
            <MemberName member={selected} />
            <span className="role-badge">
              {selected.role === "ADMIN" ? t("Admin") : t("Member")}
            </span>
          </strong>
          <MemberTitle member={selected} />
        </div>
        {data.currentUser.role === "ADMIN" && (
          <label className="member-select">
            <span>{readOnly ? t("Viewing member") : t("Editing member")}</span>
            <select
              aria-label={t("Editing member")}
              value={selected.id}
              onChange={(e) => {
                if (
                  dirty &&
                  !window.confirm(
                    t("You have unsaved changes. Switch members without saving?"),
                  )
                )
                  return;
                router.push(`/resources?week=${week}&member=${e.target.value}${snapshotId ? `&snapshot=${encodeURIComponent(snapshotId)}` : ""}`);
              }}
            >
              {data.members.map((member) => (
                <option value={member.id} key={member.id}>
                  {member.username}
                  {member.id === data.currentUser.id ? ` (${t("you")})` : ""}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>}
      {readOnly && <div className="entry-notice">
        <ShieldCheck size={17} />
        <span>{t("These are the numbers saved for the week of {date}. They can’t be changed.", { date: formatWeek(week) })}</span>
      </div>}
      {/* The page's one intro line is in the heading above; past weeks get a way back. */}
      {readOnly && <div className="section-heading">
        <div><h2>{t("Saved inventory")}</h2></div>
        <Link className="button primary" href={`/resources${selected.id !== data.currentUser.id ? `?member=${selected.id}` : ""}`}>{t("Back to this week")} <ArrowRight size={15} /></Link>
      </div>}
      {!readOnly && (!completeness.complete || selected.id !== data.currentUser.id) && <div className={`bank-completeness ${completeness.complete ? "complete" : "incomplete"}`} role="status">
        <ShieldCheck size={17} />
        <div>
          {!completeness.complete && <>
            <strong>{t("Fill in every box to save")}</strong>
            <p className="bank-missing-fields">{t("Still to fill in:")} {completeness.missing.map((field) => t(field)).join(", ")}</p>
          </>}
          {selected.id !== data.currentUser.id && <p>{t("Editing another member does not earn you Clan Points.")}</p>}
        </div>
      </div>}
      {formError && (waiting
        // Waiting for a connection isn't an error: the numbers go as soon as the phone is online.
        ? <p className="offline-banner" role="status"><WifiOff size={17} aria-hidden="true" />{formError}</p>
        : <div className="error-banner" role="alert">
          {formError}
        </div>
      )}
      <fieldset className="bank-fields" disabled={readOnly || saving}>
      <section className="panel form-section">
        <h3>
          <Backpack size={19} />
          {t("Main resources")}
        </h3>
        <div className="entry-list">
          {essentials.map(({ key, label, icon: InputIcon }) => {
            const guide = RESOURCE_GUIDE[key];
            const cost = key === "skillTickets"
              ? { key: "fiveSkills" as const, usual: USUAL_FIVE_SKILLS_COST, label: "Skill summon cost (×5)", caption: "Cost ×5", help: "On the blue Summon ×5 button. Between 150 and 200.", where: "Skills screen → the number on the blue “Summon x5” button." }
              : key === "mountKeys"
                ? { key: "mount" as const, usual: USUAL_MOUNT_COST, label: "Mount summon cost (×1)", caption: "Cost ×1", help: "On the blue Summon ×1 button. Between 37.5 and 50.", where: "Mounts screen → the number on the blue “Summon x1” button." }
                : null;
            const boxes: EntryBox[] = [{ label: t(label), caption: cost ? t("Amount") : undefined, placeholder: t("0 if none"), value: values[key], saved: savedDraft[key], onChange: (value) => update(key, value) }];
            if (cost) boxes.push({ label: t(cost.label), caption: t(cost.caption), decimal: true, optional: true, placeholder: t("{value} (usual)", { value: cost.usual }), value: costValues[cost.key], saved: savedCostDraft[cost.key], onChange: (value) => { touch(); setCostValues((existing) => ({ ...existing, [cost.key]: value })); } });
            return (
              <EntryRow
                key={key}
                id={`resource-${key}`}
                label={t(label)}
                icon={<InputIcon size={34} />}
                help={cost ? `${t(guide.help)} ${t(cost.help)} ${t("Leave it empty to use the usual figure.")}` : t(guide.help)}
                guide={!readOnly && <>
                  <FieldGuide field={key} hint={t(guide.where)} label={cost ? t("Where’s the amount?") : undefined} />
                  {cost && <FieldGuide field={cost.key} hint={t(cost.where)} label={t("Where’s the cost?")} />}
                </>}
                boxes={boxes}
              />
            );
          })}
          <EntryRow
            id="resource-potions"
            label={t("Clan Tech Vials")}
            icon={<VialIcon size={34} />}
            badge={potionsNeverAsked ? t("New") : undefined}
            help={t(RESOURCE_GUIDE.potions.help)}
            guide={!readOnly && <FieldGuide field="potions" hint={t(RESOURCE_GUIDE.potions.where)} />}
            boxes={[{ label: t("Clan Tech Vials"), placeholder: t("0 if none"), value: values.potions, saved: savedDraft.potions, onChange: (value) => update("potions", value) }]}
          />
        </div>
      </section>
      <section className="panel form-section">
        <h3>
          <EggIcon size={24} />{t("Eggs and pets")}
        </h3>
        <div className="entry-list">
          {(["eggsPetsTotal", "eggshellsTotal"] as const).map((key) => (
            <EntryRow
              key={key}
              id={`resource-${key}`}
              label={t(key === "eggsPetsTotal" ? "Total eggs/pets" : "Eggshells total")}
              icon={key === "eggsPetsTotal" ? <EggIcon size={34} /> : <EggshellIcon size={34} />}
              help={t(RESOURCE_GUIDE[key].help)}
              guide={!readOnly && <FieldGuide field={key} hint={t(RESOURCE_GUIDE[key].where)} />}
              boxes={[{ label: t(key === "eggsPetsTotal" ? "Total eggs/pets" : "Eggshells total"), placeholder: t("0 if none"), value: values[key], saved: savedDraft[key], onChange: (value) => update(key, value) }]}
            />
          ))}
        </div>
      </section>
      <section className="panel form-section">
        <div className="form-section-head">
          <h3><Swords size={19} />{legacyHistory ? t("Saved levels and planned actions") : t("Levels and extra chances")}</h3>
          {levelsFolded && <button type="button" className="button subtle small-button" onClick={() => setShowLevels(true)}>{t("Change")}</button>}
        </div>
        {levelsFolded ? <dl className="levels-summary">
          {planningFields.map(({ key, label }) => <div key={key}><dt>{t(label)}</dt><dd>{planningValues[key] === "" && key === "forgeLevel" ? t("Usual hammer points") : `${planningValues[key]}${isChance(key) ? "%" : ""}`}</dd></div>)}
        </dl> : <>
          <p className="form-section-subtitle">{legacyHistory ? t("This week keeps its original saved counts.") : t("Copy these from the game. The tracker does the maths for you.")}</p>
          <div className="entry-list">
            {planningFields.map(({ key, label, help, picture, where, optional }) => (
              <EntryRow
                key={key}
                id={`planning-${key}`}
                label={t(label)}
                help={optional ? `${t(help)} ${t("Leave it empty to use the usual figure.")}` : t(help)}
                guide={!readOnly && picture && where && <FieldGuide field={picture} hint={t(where)} />}
                boxes={[{ label: t(label), decimal: isChance(key), optional, placeholder: isChance(key) ? t("Enter 0 if none") : key === "forgeLevel" ? t("Usual hammer points") : t("e.g. 100"), value: planningValues[key], saved: planningText(savedPlanning, key), onChange: (value) => { touch(); setPlanningValues((old) => ({ ...old, [key]: value })); }, suffix: isChance(key) ? "%" : undefined }]}
              />
            ))}
          </div>
        </>}
      </section>
      <details className="panel form-section form-note" open={noteOpen}>
        <summary>
          <Clipboard size={19} />{t("A note for the clan")}{" "}
          <span className="optional-badge">{t("OPTIONAL")}</span>
          <ChevronDown size={16} className="form-note-chevron" />
        </summary>
        <textarea
          aria-label={t("Notes")}
          maxLength={1000}
          placeholder={t("Anything the clan should know? (optional)")}
          rows={3}
          value={notes}
          onChange={(e) => { touch(); setNotes(e.target.value); }}
        />
        <div className="character-count">{notes.length} / 1,000</div>
      </details>
      </fieldset>
      {!readOnly && <div className="save-bar">
        <span className={!completeness.complete || dirty ? "unsaved" : "saved"}>
          {!completeness.complete ? (
            <><CircleHelp size={16} />{t("{count} box(es) left to fill in", { count: completeness.missing.length })}</>
          ) : dirty ? (
            <>
              <span />
              {t("Unsaved changes")}
            </>
          ) : entry ? (
            <>
              <CheckCircle2 size={16} />
              {t("All changes saved")}
            </>
          ) : (
            <>
              <CircleHelp size={16} />
              {t("Ready to save")}
            </>
          )}
          <small className="save-bar-saved">
            {entry ? t("Last saved {time} by {name}", { time: ago(entry.updatedAt, t), name: entry.updatedBy.username }) : t("Nothing saved yet.")}
          </small>
        </span>
        <button
          className="button primary"
          type="submit"
          disabled={saving || !completeness.complete}
        >
          {saving ? (
            <LoaderCircle size={17} className="spin" />
          ) : (
            <Check size={17} />
          )}
          {saving ? t("Saving…") : t("Save resources")}
        </button>
      </div>}
    </form>
    </>
  );
}
