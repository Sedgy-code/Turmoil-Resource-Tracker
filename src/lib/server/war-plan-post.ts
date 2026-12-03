import { createHash } from "node:crypto";
import type { WarPlan } from "./war-days";
import { dayStart, SPENDING_CHANNEL_ID } from "./spending-order";

/*
 * The #war-plan post: one per war, in English (the server's translation bot does the rest), edited in
 * place as leadership changes the plan. The texts are the ones Ryan approved (design, Appendix A).
 */

/** The Hub's gold, as on the #spending-order posts. */
const EMBED_COLOR = 0xe6bd59;

/** What to spend on each Fight Day. */
export const SPEND_ON_DAY: Record<number, string> = {
  1: "hammers and skill tickets",
  2: "summon and merge mounts",
  3: "hammers, skills, eggs and pets",
  4: "summon and merge mounts",
  5: "hammers, eggs and pets",
};

const short = (date: Date, parts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", ...parts }).format(date);
/** "Wed 9 Dec" */
const dayDate = (date: Date) => short(date, { weekday: "short", day: "numeric", month: "short" });

/** "Tue 8 – Mon 14 Dec", or "Tue 29 Dec – Mon 4 Jan" across months: Day 1 to Day 7. */
export function warSpan(week: string): string {
  const from = dayStart(week, 1);
  const to = dayStart(week, 7);
  return from.getUTCMonth() === to.getUTCMonth()
    ? `${short(from, { weekday: "short", day: "numeric" })} – ${dayDate(to)}`
    : `${dayDate(from)} – ${dayDate(to)}`;
}

/** "Day 2", "Day 2 and Day 3", "Day 1, Day 2 and Day 4". */
export function dayList(days: number[]): string {
  const names = days.map((day) => `Day ${day}`);
  return names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : names[0] ?? "";
}

/** "Donate all", "Donate 50 each" or "Hold all donations". */
export function vialsName(plan: Pick<WarPlan, "vials" | "vialsAmount">): string {
  if (plan.vials === "hold") return "Hold all donations";
  if (plan.vials === "donate_amount") return `Donate ${(plan.vialsAmount ?? 0).toLocaleString("en-US")} each`;
  return "Donate all";
}

/** A leaders' note as written, on one line, without pinging anyone. */
function plainNote(note: string): string {
  return note.replace(/\s+/g, " ").trim().replace(/@/g, "@​");
}

function vialsBlock(plan: WarPlan): string[] {
  const same = plan.vialsSource === "last_week" ? " (same as last week)" : "";
  const how = plan.vials === "hold" ? "Keep your vials this week. Don't donate them yet."
    : plan.vials === "donate_amount" ? `Put Clan Tech Vials first in clan missions and donate ${(plan.vialsAmount ?? 0).toLocaleString("en-US")} vials this week.`
      : "Put Clan Tech Vials first in clan missions and donate them all.";
  const note = plainNote(plan.vialsNote);
  return [`🧪 **Vials: ${vialsName(plan)}**${same}`, how, ...(note ? [`📝 ${note}`] : [])];
}

export interface WarPlanMessage {
  content: string;
  embeds: { color: number; title: string; description: string; footer: { text: string } }[];
  components: { type: 1; components: { type: 2; style: 5; label: string; url: string }[] }[];
  allowed_mentions: { parse: never[] };
}

/** The post as Discord's API takes it. It never pings anyone. */
export function warPlanPost(week: string, plan: WarPlan, hub: string): WarPlanMessage {
  const blocks: string[][] = [];
  if (plan.saveWeek) {
    blocks.push(["Nobody spends this war. Forge upgrades, Hammers and Tech upgrades are still fine. Keep everything else for the next war."]);
  } else if (!plan.days.length) {
    blocks.push(["🗓️ **Fight Days: not picked yet**", "Hold your resources. This post updates when leadership picks the days."]);
  } else {
    blocks.push([
      `🗓️ **Fight Days: ${dayList(plan.days)}**`,
      ...plan.days.map((day) => `• Day ${day} (${dayDate(dayStart(week, day))}): ${SPEND_ON_DAY[day]}`),
      "Spend only on Fight Days. Hold everything on other days.",
    ]);
  }
  blocks.push(vialsBlock(plan));
  if (!plan.saveWeek && plan.days.length) blocks.push([`📋 Each Fight Day's spending order goes up in <#${SPENDING_CHANNEL_ID}> the day before.`]);
  return {
    content: "",
    embeds: [{
      color: EMBED_COLOR,
      title: `${plan.saveWeek ? "🛡️ Save week" : "⚔️ War plan"} · ${warSpan(week)}`,
      description: blocks.map((lines) => lines.join("\n")).join("\n\n"),
      footer: { text: "The Turmoil Way" },
    }],
    components: [{ type: 1, components: [{ type: 2, style: 5, label: "Open the war plan", url: `${hub}/war` }] }],
    allowed_mentions: { parse: [] },
  };
}

/** What was sent, so an unchanged plan never edits the post or pings. */
export function planHash(message: unknown): string {
  return createHash("sha256").update(JSON.stringify(message)).digest("hex");
}

/** The one ping for a change members must act on: a reply to the post, mentioning only the Turmoil role. */
export function changePingText(plan: WarPlan, roleId: string): string {
  const days = plan.saveWeek ? "This war is now a save week." : plan.days.length ? `Fight Days: ${dayList(plan.days)}.` : "Fight Days: not picked yet.";
  return `🔔 <@&${roleId}> The war plan changed. ${days} Vials: ${vialsName(plan)}. See the plan above.`;
}

/** Monday 12:00 UTC, to each leader, when the next war's plan isn't complete. */
export function leaderDmText(day1: Date, hub: string): string {
  return [
    `⚔️ This war's plan isn't set yet. Day 1 starts <t:${Math.floor(day1.getTime() / 1000)}:R> (Tuesday 00:00 UTC).`,
    `Please pick the Fight Days (or Save week) and the vials plan: ${hub}/war`,
    "If nobody does, the vials plan stays the same as last week.",
  ].join("\n");
}

/** Mondays in #reminders: members whose Sunday screenshot showed no vials. `thisWeek` is null when not set yet. */
export function vialsMentionText(mentions: string[], thisWeek: Pick<WarPlan, "vials" | "vialsAmount"> | null): string {
  const ask = thisWeek?.vials
    ? `This week's plan is ${vialsName(thisWeek)}: please put Clan Tech Vials first in clan missions.`
    : "Please put Clan Tech Vials first in clan missions.";
  return ["🧪 **Clan Tech Vials**", mentions.join(" "), `Sunday's screenshot showed no vials from you in last week's race. ${ask}`].join("\n");
}
