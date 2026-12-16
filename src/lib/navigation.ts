/**
 * The Hub's menus, in one place so they can be tested. Computers show every section in the side
 * menu. Phones show six sections in the bar along the bottom, and on each page its section's
 * other pages as tabs at the top. Members have no ☰ menu on phones (leaders do), so every page a
 * member can open has to be one of those tabs.
 */
export type View = "dashboard" | "resources" | "members" | "weeks" | "war" | "warWeek" | "spending" | "snipes" | "store" | "hoarding" | "warResults" | "vials" | "ranking" | "settings" | "tech" | "builds" | "clan" | "me" | "status" | "discordPosts" | "standings";
export type Section = "home" | "resources" | "war" | "snipes" | "clan" | "builds" | "me" | "leadership";
export type Role = "ADMIN" | "MEMBER";

export const ADMIN_VIEWS: View[] = ["members", "hoarding", "ranking", "settings", "status", "discordPosts"];
export const VIEW_HREF: Record<View, string> = {
  dashboard: "/",
  resources: "/resources",
  warWeek: "/war",
  spending: "/spending-order",
  snipes: "/snipes",
  war: "/war-points",
  warResults: "/war-results",
  vials: "/vial-donations",
  weeks: "/weeks",
  store: "/reward-shop",
  members: "/members",
  ranking: "/contribution-ranking",
  hoarding: "/hoarding-watch",
  settings: "/settings",
  tech: "/clan-tech",
  builds: "/builds",
  clan: "/clan",
  me: "/me",
  status: "/status",
  discordPosts: "/discord-posts",
  standings: "/standings",
};
export const VIEWS = Object.keys(VIEW_HREF) as View[];

export interface NavSection {
  section: Section;
  label: string;
  short: string;
  tabs: { view: View; label: string }[];
  /** Leaders only. */
  admin?: boolean;
  /**
   * A side menu shortcut to a page that lives among another section's tabs. It isn't in the phone
   * bar, and the page shows the tabs of the section it lives in.
   */
  shortcut?: true;
}

/**
 * The menu, the same six tabs for everyone: Home, Resources, War (what's happening now), Snipes (its
 * own tab, so the question "can you join?" is one tap away), Clan (how the clan and its members are
 * doing) and Me (your own things and settings). Each opens its first page; a section with more than
 * one page shows tabs. Builds is a tab under Me (so members reach it on phones) and keeps its own
 * line in the side menu for computers. Leaders also get Leadership in the side menu.
 */
export const SECTIONS: NavSection[] = [
  { section: "home", label: "Home", short: "Home", tabs: [{ view: "dashboard", label: "Home" }] },
  { section: "resources", label: "My Resources", short: "Resources", tabs: [{ view: "resources", label: "My Resources" }] },
  { section: "war", label: "War", short: "War", tabs: [{ view: "warWeek", label: "This Week" }, { view: "spending", label: "Spending Order" }, { view: "war", label: "Points Calculator" }] },
  { section: "snipes", label: "Snipes", short: "Snipes", tabs: [{ view: "snipes", label: "Snipes" }] },
  { section: "clan", label: "Clan", short: "Clan", tabs: [{ view: "clan", label: "Rankings" }, { view: "standings", label: "Standings" }, { view: "warResults", label: "War Results" }, { view: "vials", label: "Vials" }, { view: "tech", label: "Clan Tech" }, { view: "weeks", label: "Weekly History" }] },
  { section: "builds", label: "Builds", short: "Builds", shortcut: true, tabs: [{ view: "builds", label: "Builds" }] },
  { section: "me", label: "Me", short: "Me", tabs: [{ view: "me", label: "Me" }, { view: "store", label: "Reward Shop" }, { view: "builds", label: "Builds" }] },
  { section: "leadership", label: "Leadership", short: "Leadership", admin: true, tabs: [{ view: "status", label: "Status board" }, { view: "members", label: "Members" }, { view: "ranking", label: "Ranking" }, { view: "hoarding", label: "Player Resource Management" }, { view: "discordPosts", label: "Discord Posts" }, { view: "settings", label: "Settings" }] },
];

/** The section a page belongs to: it lights up in the phone bar, and its tabs show at the top. */
export const sectionOf = (view: View): NavSection =>
  SECTIONS.find((entry) => !entry.shortcut && entry.tabs.some((tab) => tab.view === view))!;

/** The side menu: always there on computers, and the ☰ menu leaders have on phones. */
export const sideMenu = (role: Role): NavSection[] =>
  SECTIONS.filter((entry) => !entry.admin || role === "ADMIN");

/** Whether a side menu entry is lit up on this page: its shortcut when the page has one, otherwise its section. */
export function sideMenuActive(entry: NavSection, view: View): boolean {
  const shortcut = SECTIONS.find((item) => item.shortcut && item.tabs[0].view === view);
  return shortcut ? entry.section === shortcut.section : !entry.shortcut && sectionOf(view).section === entry.section;
}

/** The bar along the bottom of phones (never Leadership or a shortcut). */
export const phoneBar = (): NavSection[] =>
  SECTIONS.filter((entry) => !entry.admin && !entry.shortcut);

/** The tabs at the top of a page: its section's pages, when there is more than one. */
export function sectionTabs(view: View, role: Role): NavSection["tabs"] {
  const section = sectionOf(view);
  return section.tabs.length > 1 && (!section.admin || role === "ADMIN") ? section.tabs : [];
}
