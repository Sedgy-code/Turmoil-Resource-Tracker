"use client";

import { useEffect, useState, type ComponentType } from "react";
import { WifiOff } from "lucide-react";
import { useT } from "@/lib/i18n";
import { ADMIN_VIEWS, type Role, type View } from "@/lib/navigation";
import { backgroundDownloadsAllowed, screenCode, type ConnectionHints, type ScreenCode } from "@/lib/screen-code";
import { useOnline } from "./offline";
import { dashboardResources } from "./war-resources";

/*
 * Screens most members open now and then, and the leaders' own screens. Their code isn't part of
 * the Hub's first download, so the Hub opens faster: each downloads when someone opens it, and
 * quietly in the background once the phone is idle, so it still opens at once (and is kept for
 * offline use). Home, My Resources, War → This Week, Spending Order, Snipes and Me are in the
 * first download.
 */
const code = {
  builds: screenCode(() => import("./builds")),
  clanRankings: screenCode(() => import("./clan-rankings")),
  clanStandings: screenCode(() => import("./clan-standings")),
  clanTech: screenCode(() => import("./clan-tech")),
  contributionRanking: screenCode(() => import("./contribution-ranking")),
  dewStore: screenCode(() => import("./dew-store")),
  hoardingWatch: screenCode(() => import("./hoarding-watch")),
  leadershipSettings: screenCode(() => import("./leadership-settings")),
  membersManager: screenCode(() => import("./members-manager")),
  statusBoard: screenCode(() => import("./status-board")),
  warPlanner: screenCode(() => import("./war-planner")),
  warResults: screenCode(() => import("./war-results")),
  weeklyHistory: screenCode(() => import("./weekly-history")),
};

/** The screen each page opens, when it isn't in the first download. */
const PAGE_CODE: Partial<Record<View, ScreenCode<unknown>>> = {
  builds: code.builds,
  weeks: code.weeklyHistory,
  warResults: code.warResults,
  vials: code.warResults,
  tech: code.clanTech,
  war: code.warPlanner,
  store: code.dewStore,
  clan: code.clanRankings,
  standings: code.clanStandings,
  status: code.statusBoard,
  members: code.membersManager,
  ranking: code.contributionRanking,
  hoarding: code.hoardingWatch,
  settings: code.leadershipSettings,
};

/**
 * A screen whose code downloads when it's first shown. While it downloads, the page keeps its
 * frame and shows the usual loading skeleton; if it can't download, a short message with Try again.
 */
function lazyScreen<M, P extends object>(screen: ScreenCode<M>, pick: (module: M) => ComponentType<P>) {
  function LazyScreen(props: P) {
    // Code that's already here (opened before, or fetched in the background) shows at once.
    const [loaded, setLoaded] = useState(screen.current);
    const [tries, setTries] = useState(0);
    const [failed, setFailed] = useState(false);
    useEffect(() => {
      if (loaded) return;
      let current = true;
      // Joins a download already under way, or finishes at once if the code arrived since.
      screen.load().then((module) => {
        if (current) setLoaded(() => module);
      }, () => {
        if (!current) return;
        // Failing again while online usually means the Hub was updated since this page opened:
        // a fresh copy of the page brings the new code.
        if (tries > 0 && navigator.onLine) window.location.reload();
        else setFailed(true);
      });
      return () => { current = false; };
    }, [loaded, tries]);
    if (loaded) {
      const Screen = pick(loaded);
      return <Screen {...props} />;
    }
    if (failed) return <ScreenUnavailable onRetry={() => { setFailed(false); setTries((count) => count + 1); }} />;
    return <DashboardSkeleton />;
  }
  return LazyScreen;
}

export const Builds = lazyScreen(code.builds, (module) => module.Builds);
export const ClanRankings = lazyScreen(code.clanRankings, (module) => module.ClanRankings);
/** The clan totals on Home when it shows a past week. */
export const ClanTotals = lazyScreen(code.clanRankings, (module) => module.ClanTotals);
export const ClanStandings = lazyScreen(code.clanStandings, (module) => module.ClanStandings);
export const ClanTech = lazyScreen(code.clanTech, (module) => module.ClanTech);
export const ContributionRanking = lazyScreen(code.contributionRanking, (module) => module.ContributionRanking);
export const DewStore = lazyScreen(code.dewStore, (module) => module.DewStore);
export const HoardingWatch = lazyScreen(code.hoardingWatch, (module) => module.HoardingWatch);
export const LeadershipSettings = lazyScreen(code.leadershipSettings, (module) => module.LeadershipSettings);
export const MembersManager = lazyScreen(code.membersManager, (module) => module.MembersManager);
export const StatusBoard = lazyScreen(code.statusBoard, (module) => module.StatusBoard);
export const WarPlanner = lazyScreen(code.warPlanner, (module) => module.WarPlanner);
export const WarResults = lazyScreen(code.warResults, (module) => module.WarResults);
export const WeeklyHistory = lazyScreen(code.weeklyHistory, (module) => module.WeeklyHistory);

/** A page's screen starts downloading as the page opens, alongside its numbers. */
export function preloadScreen(view: View) {
  PAGE_CODE[view]?.load().catch(() => undefined);
}

/** After the first screen shows: long enough for its own pictures and numbers to arrive first. */
const BACKGROUND_DELAY_MS = 2000;
let backgroundStarted = false;
const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
/** When the phone has nothing else to do (Safari has no idle callback: a short pause instead). */
const whenIdle = () => new Promise<void>((resolve) => {
  if (typeof window.requestIdleCallback === "function") window.requestIdleCallback(() => resolve(), { timeout: 3000 });
  else setTimeout(resolve, 300);
});

/**
 * Once the first screen is up (pass the member's role then) and the phone is idle, the other
 * screens' code downloads quietly, one at a time. Members don't get the leaders' screens. Nothing
 * downloads when the phone asks to save data, or while it's offline.
 */
export function useBackgroundScreens(role: Role | undefined) {
  useEffect(() => {
    if (!role || backgroundStarted || !backgroundDownloadsAllowed(navigator as ConnectionHints)) return;
    backgroundStarted = true;
    const screens = new Set(Object.entries(PAGE_CODE)
      .filter(([view]) => role === "ADMIN" || !ADMIN_VIEWS.includes(view as View))
      .map(([, screen]) => screen!));
    void (async () => {
      await pause(BACKGROUND_DELAY_MS);
      for (const screen of screens) {
        await whenIdle();
        try {
          await screen.load();
        } catch {
          // Probably offline again: the next page to open tries the rest.
          backgroundStarted = false;
          return;
        }
      }
    })();
  }, [role]);
}

/** The loading skeleton every page shows while its numbers, or its screen, are on the way. */
export function DashboardSkeleton() {
  const t = useT();
  return (
    <div
      className="dashboard-skeleton"
      aria-label={t("Loading…")}
      aria-busy="true"
    >
      <div className="skeleton skeleton-hero" />
      <div className="stat-grid arsenal-grid">
        {[...dashboardResources, { key: "war-summary" }].map((item) => (
          <div className="skeleton skeleton-stat" key={item.key} />
        ))}
      </div>
    </div>
  );
}

/** The page's frame stays; only the screen itself says it couldn't download. */
function ScreenUnavailable({ onRetry }: { onRetry: () => void }) {
  const t = useT();
  const online = useOnline();
  return (
    <section className="empty-state" role="alert">
      <WifiOff size={32} aria-hidden="true" />
      <h2>{t("This page couldn’t open.")}</h2>
      <p>{t(online ? "Check your connection, then try again." : "It isn’t saved on this phone yet. Connect to the internet, then try again.")}</p>
      <button type="button" className="button primary" onClick={onRetry}>{t("Try again")}</button>
    </section>
  );
}
