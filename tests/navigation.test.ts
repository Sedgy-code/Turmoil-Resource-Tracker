import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { ADMIN_VIEWS, VIEWS, VIEW_HREF, phoneBar, sectionOf, sectionTabs, sideMenu, sideMenuActive, type Role, type View } from "../src/lib/navigation";

/**
 * What a phone shows: the bar along the bottom, and on each page its section's tabs at the top.
 * Members have no ☰ menu on phones; leaders also have the side menu there.
 */
function reachableOnPhone(role: Role): Set<View> {
  const reachable = new Set<View>();
  const entries = role === "ADMIN" ? [...phoneBar(), ...sideMenu(role)] : phoneBar();
  for (const entry of entries) {
    const opened = entry.tabs[0].view;
    reachable.add(opened);
    for (const tab of sectionTabs(opened, role)) reachable.add(tab.view);
  }
  return reachable;
}

test("every page a member can open is reachable on a phone, Builds included", () => {
  const reachable = reachableOnPhone("MEMBER");
  const memberPages = VIEWS.filter((view) => !ADMIN_VIEWS.includes(view));
  assert.ok(memberPages.includes("builds"));
  assert.deepEqual(memberPages.filter((view) => !reachable.has(view)), []);
});

test("leaders reach every page on a phone too", () => {
  const reachable = reachableOnPhone("ADMIN");
  assert.deepEqual(VIEWS.filter((view) => !reachable.has(view)), []);
});

test("Builds is a tab under Me, next to Me and the Reward Shop", () => {
  assert.deepEqual(sectionTabs("me", "MEMBER").map((tab) => tab.view), ["me", "store", "builds"]);
  // On the Builds page the same tabs show, and Me lights up in the phone bar.
  assert.deepEqual(sectionTabs("builds", "MEMBER").map((tab) => tab.view), ["me", "store", "builds"]);
  assert.equal(sectionOf("builds").section, "me");
});

test("the phone bar keeps its six tabs", () => {
  assert.deepEqual(phoneBar().map((entry) => entry.section), ["home", "resources", "war", "snipes", "clan", "me"]);
});

test("computers keep Builds one click away in the side menu, lit up on its own page", () => {
  for (const role of ["MEMBER", "ADMIN"] as const) {
    const menu = sideMenu(role);
    const builds = menu.find((entry) => entry.tabs[0].view === "builds");
    assert.ok(builds, `${role} side menu has Builds`);
    const lit = menu.filter((entry) => sideMenuActive(entry, "builds"));
    assert.deepEqual(lit.map((entry) => entry.section), [builds.section], "only Builds is lit on the Builds page");
    assert.deepEqual(menu.filter((entry) => sideMenuActive(entry, "store")).map((entry) => entry.section), ["me"]);
  }
  assert.equal(sideMenu("MEMBER").some((entry) => entry.admin), false, "members don't see Leadership");
});

test("leadership tabs stay hidden from members", () => {
  assert.deepEqual(sectionTabs("status", "MEMBER"), []);
  assert.ok(sectionTabs("status", "ADMIN").length > 1);
});

test("every menu link opens a page of the Hub", () => {
  for (const view of VIEWS) {
    const href = VIEW_HREF[view];
    const file = href === "/" ? "src/app/page.tsx" : join("src/app", href, "page.tsx");
    assert.ok(existsSync(join(process.cwd(), file)), `${view} → ${href}`);
  }
});
