import assert from "node:assert/strict";
import { test } from "node:test";
import type { WarPlan } from "../src/lib/server/war-days";
import { remindersChannel, warPlanChannel } from "../src/lib/server/discord-channels";
import { SPENDING_CHANNEL_ID } from "../src/lib/server/spending-order";
import { changePingText, leaderDmText, pingWorthy, vialsMentionText, warPlanPost } from "../src/lib/server/war-plan-post";

const HUB = "https://hub.example";
const WEEK = "2026-12-07";
const plan = (over: Partial<WarPlan> = {}): WarPlan => ({ days: [2, 3], snipeDays: [], saveWeek: false, vials: "donate_all", vialsAmount: null, vialsNote: "", vialsSource: "leaders", ...over });
const embed = (week: string, value: WarPlan) => warPlanPost(week, value, HUB).embeds[0];

test("#war-plan post for a normal war, as Ryan approved it", () => {
  const post = warPlanPost(WEEK, plan({ vialsNote: "Aim for 50 each this week." }), HUB);
  assert.equal(post.embeds[0].title, "⚔️ War plan · Tue 8 – Mon 14 Dec");
  assert.equal(post.embeds[0].description, [
    "🗓️ **Fight Days: Day 2 and Day 3**",
    "• Day 2 (Wed 9 Dec): summon and merge mounts",
    "• Day 3 (Thu 10 Dec): hammers, skills, eggs and pets",
    "Spend only on Fight Days. Hold everything on other days.",
    "",
    "🧪 **Vials: Donate all**",
    "Put Clan Tech Vials first in clan missions and donate them all.",
    "📝 Aim for 50 each this week.",
    "",
    `📋 Each Fight Day's spending order goes up in <#${SPENDING_CHANNEL_ID}> the day before.`,
  ].join("\n"));
  assert.equal(post.embeds[0].color, 0xe6bd59);
  assert.equal(post.embeds[0].footer.text, "The Turmoil Way");
  assert.deepEqual(post.components, [{ type: 1, components: [{ type: 2, style: 5, label: "Open the war plan", url: `${HUB}/war` }] }]);
  // The post itself never pings anyone.
  assert.deepEqual(post.allowed_mentions, { parse: [] });
});

test("each Fight Day says what to spend, and the day list reads naturally", () => {
  const all = embed(WEEK, plan({ days: [1, 2, 4, 5] })).description;
  assert.match(all, /^🗓️ \*\*Fight Days: Day 1, Day 2, Day 4 and Day 5\*\*$/m);
  assert.match(all, /^• Day 1 \(Tue 8 Dec\): hammers and skill tickets$/m);
  assert.match(all, /^• Day 4 \(Fri 11 Dec\): summon and merge mounts$/m);
  assert.match(all, /^• Day 5 \(Sat 12 Dec\): hammers, eggs and pets$/m);
  assert.match(embed(WEEK, plan({ days: [1, 2, 4] })).description, /Fight Days: Day 1, Day 2 and Day 4\*\*/);
  assert.match(embed(WEEK, plan({ days: [2] })).description, /Fight Days: Day 2\*\*/);
  // The title spans Day 1 to Day 7, across months too.
  assert.equal(embed("2026-12-28", plan()).title, "⚔️ War plan · Tue 29 Dec – Mon 4 Jan");
});

test("Fight Days not picked yet: hold, and no #spending-order line", () => {
  const text = embed(WEEK, plan({ days: [] })).description;
  assert.equal(text, [
    "🗓️ **Fight Days: not picked yet**",
    "Hold your resources. This post updates when leadership picks the days.",
    "",
    "🧪 **Vials: Donate all**",
    "Put Clan Tech Vials first in clan missions and donate them all.",
  ].join("\n"));
});

test("a save week has its own title and first block, and no #spending-order line", () => {
  const post = embed(WEEK, plan({ days: [], saveWeek: true, vials: "hold" }));
  assert.equal(post.title, "🛡️ Save week · Tue 8 – Mon 14 Dec");
  assert.equal(post.description, [
    "Nobody spends this war. Forge upgrades, Hammers and Tech upgrades are still fine. Keep everything else for the next war.",
    "",
    "🧪 **Vials: Hold all donations**",
    "Keep your vials this week. Don't donate them yet.",
  ].join("\n"));
});

test("Donate X, and a carried-over plan marked same as last week", () => {
  assert.match(embed(WEEK, plan({ vials: "donate_amount", vialsAmount: 50 })).description,
    /🧪 \*\*Vials: Donate 50 each\*\*\nPut Clan Tech Vials first in clan missions and donate 50 vials this week\./);
  assert.match(embed(WEEK, plan({ vials: "donate_amount", vialsAmount: 1500 })).description, /Donate 1,500 each/);
  assert.match(embed(WEEK, plan({ vialsSource: "last_week" })).description, /^🧪 \*\*Vials: Donate all\*\* \(same as last week\)$/m);
  assert.doesNotMatch(embed(WEEK, plan({ vialsSource: "default" })).description, /same as last week/);
});

test("a leaders' note can't ping anyone or break the layout", () => {
  const text = embed(WEEK, plan({ vialsNote: "@everyone go" })).description;
  assert.doesNotMatch(text, /@everyone/);
  assert.match(text, /📝 @​everyone go/);
});

test("the change ping mentions only the Turmoil role and sums up the plan", () => {
  assert.equal(changePingText(plan({ days: [2, 4] }), "42"), "🔔 <@&42> The war plan changed. Fight Days: Day 2 and Day 4. Vials: Donate all. See the plan above.");
  assert.equal(changePingText(plan({ days: [], saveWeek: true, vials: "hold" }), "42"), "🔔 <@&42> The war plan changed. This war is now a save week. Vials: Hold all donations. See the plan above.");
  assert.equal(changePingText(plan({ days: [], vials: "donate_amount", vialsAmount: 50 }), "42"), "🔔 <@&42> The war plan changed. Fight Days: not picked yet. Vials: Donate 50 each. See the plan above.");
});

test("the Monday DM to leaders, with Discord's own countdown to Day 1", () => {
  assert.equal(leaderDmText(new Date("2026-12-08T00:00:00Z"), HUB), [
    "⚔️ This war's plan isn't set yet. Day 1 starts <t:1796688000:R> (Tuesday 00:00 UTC).",
    `Please pick the Fight Days (or Save week) and the vials plan: ${HUB}/war`,
    "If nobody does, the vials plan stays the same as last week.",
  ].join("\n"));
});

test("the weekly vials mention, for each kind of plan this week", () => {
  const first = "🧪 **Clan Tech Vials**\n<@1> <@2>\nSunday's screenshot showed no vials from you in last week's race. ";
  assert.equal(vialsMentionText(["<@1>", "<@2>"], plan()), `${first}This week's plan is Donate all: please put Clan Tech Vials first in clan missions.`);
  assert.equal(vialsMentionText(["<@1>", "<@2>"], plan({ vials: "donate_amount", vialsAmount: 50 })), `${first}This week's plan is Donate 50 each: please put Clan Tech Vials first in clan missions.`);
  assert.equal(vialsMentionText(["<@1>", "<@2>"], null), `${first}Please put Clan Tech Vials first in clan missions.`);
});

test("the two new channels, which the environment can override; a placeholder sends nothing", () => {
  const before = { warPlan: process.env.DISCORD_WAR_PLAN_CHANNEL_ID, reminders: process.env.DISCORD_REMINDERS_CHANNEL_ID };
  try {
    delete process.env.DISCORD_WAR_PLAN_CHANNEL_ID;
    delete process.env.DISCORD_REMINDERS_CHANNEL_ID;
    assert.equal(warPlanChannel(), "1577883159729676400");
    assert.equal(remindersChannel(), "1577883618272084128");
    process.env.DISCORD_WAR_PLAN_CHANNEL_ID = "placeholder";
    process.env.DISCORD_REMINDERS_CHANNEL_ID = "123456789012345678";
    assert.equal(warPlanChannel(), null);
    assert.equal(remindersChannel(), "123456789012345678");
  } finally {
    if (before.warPlan === undefined) delete process.env.DISCORD_WAR_PLAN_CHANNEL_ID; else process.env.DISCORD_WAR_PLAN_CHANNEL_ID = before.warPlan;
    if (before.reminders === undefined) delete process.env.DISCORD_REMINDERS_CHANNEL_ID; else process.env.DISCORD_REMINDERS_CHANNEL_ID = before.reminders;
  }
});

test("a possible snipe day gets its own block, in the change ping too, and changing it pings", () => {
  const text = embed(WEEK, plan({ snipeDays: [1] })).description;
  assert.equal(text.split("\n\n")[1], [
    "🎯 **Possible snipe: Day 1**",
    "Hold your resources that day unless a snipe is called and you join it.",
  ].join("\n"));
  assert.match(embed(WEEK, plan({ snipeDays: [1, 4] })).description, /^🎯 \*\*Possible snipe: Day 1 and Day 4\*\*$/m);
  assert.doesNotMatch(embed(WEEK, plan()).description, /snipe/);
  assert.equal(changePingText(plan({ snipeDays: [1] }), "42"),
    "🔔 <@&42> The war plan changed. Fight Days: Day 2 and Day 3. Possible snipe: Day 1. Vials: Donate all. See the plan above.");
  assert.equal(pingWorthy(plan(), plan({ snipeDays: [1] })), true);
  assert.equal(pingWorthy(plan({ snipeDays: [1] }), plan({ snipeDays: [1] })), false);
});
