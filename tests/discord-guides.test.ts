import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import {
  GUIDE_CHANNELS, GUIDE_COLOR, GUIDE_SITE, guideMessages, guideImages, embedLength,
  type GuideCard, type GuideChannel,
} from "../src/lib/discord-guides";

// Tests run from the project folder (npm test).
const root = process.cwd();
/** The posts as Sapphire made them, read from Discord on 3 Dec 2026 (with the reader's notes). */
const sapphire = readFileSync(join(root, "tests/fixtures/sapphire-posts.md"), "utf8");
const sapphireLines = new Set(sapphire.split("\n").map((line) => line.trim()).filter(Boolean));

const channel = (key: string): GuideChannel => GUIDE_CHANNELS.find((entry) => entry.name === key)!;
const cards = (entry: GuideChannel): GuideCard[] => entry.messages.flat();
const allCards = GUIDE_CHANNELS.flatMap(cards);
const lines = (text = "") => text.split("\n").map((line) => line.trim()).filter(Boolean);

test("there are the five channels, by their Discord names", () => {
  assert.deepEqual(GUIDE_CHANNELS.map((entry) => entry.name), ["about-us", "ascension-guide", "forge-guide", "game-guide", "rewards-guide"]);
});

test("every picture is one the Hub serves from public/discord", () => {
  const images = GUIDE_CHANNELS.flatMap((entry) => guideImages(entry));
  assert.ok(images.length > 30);
  for (const url of images) {
    assert.ok(url.startsWith(`${GUIDE_SITE}/discord/`), url);
    const file = join(root, "public", new URL(url).pathname);
    assert.ok(existsSync(file), `${url} is not in public/discord`);
  }
});

test("only the new pictures are used, apart from the section headers", () => {
  const headers = ["game1-0.webp", "forge-0.webp", "ascension-0.webp", "rewards-0.webp"];
  for (const url of GUIDE_CHANNELS.flatMap((entry) => guideImages(entry))) {
    const file = url.split("/").pop()!;
    if (headers.includes(file)) continue;
    assert.match(file, /-v\d+(-part\d+)?\.webp$/, `${url} is an old picture`);
  }
  // Each section header is still there, as it was.
  const used = GUIDE_CHANNELS.flatMap((entry) => guideImages(entry)).map((url) => url.split("/").pop());
  for (const header of headers) assert.ok(used.includes(header), header);
  // Skills Ascension uses the official figures (v3), not the first redo.
  assert.ok(used.includes("ascension-5-v3-part1.webp") && used.includes("ascension-5-v3-part2.webp"));
  assert.ok(!used.some((file) => file?.startsWith("ascension-5-v2")));
  // The #about-us banners are the new ones.
  assert.deepEqual(guideImages(channel("about-us")).map((url) => url.split("/").pop()), ["welcome-v2.webp", "rules-v2.webp", "mods-v2.webp"]);
});

test("a picture in parts goes together in one card, in order, as a Discord gallery", () => {
  const skills = allCards.find((card) => card.title === "Skills")!;
  assert.deepEqual(skills.images.map((url) => url.split("/").pop()), ["ascension-5-v3-part1.webp", "ascension-5-v3-part2.webp"]);
  const league = allCards.find((card) => card.title === "League Rewards")!;
  assert.deepEqual(league.images.map((url) => url.split("/").pop()), ["rewards-4-v2-part1.webp", "rewards-4-v2-part2.webp", "rewards-4-v2-part3.webp"]);
  for (const entry of GUIDE_CHANNELS) {
    for (const message of guideMessages(entry)) {
      const urls = message.embeds.map((embed) => embed.url).filter(Boolean);
      for (const card of cards(entry).filter((item) => item.images.length > 1)) {
        const first = card.images[0];
        const gallery = message.embeds.filter((embed) => embed.url === first);
        if (!gallery.length) continue;
        // The first embed carries the text, the others only the next picture, all with the same link.
        assert.equal(gallery.length, card.images.length);
        assert.deepEqual(gallery.map((embed) => embed.image?.url), card.images);
        assert.ok(gallery.slice(1).every((embed) => !embed.title && !embed.description && !embed.footer));
      }
      // Two different galleries never share a link (Discord would merge them).
      const firsts = message.embeds.filter((embed, index) => embed.url && message.embeds[index - 1]?.url !== embed.url).map((embed) => embed.url);
      assert.equal(new Set(firsts).size, firsts.length);
      assert.ok(urls.length === 0 || urls.every((url) => url!.startsWith(GUIDE_SITE)));
    }
  }
  assert.ok(allCards.every((card) => card.images.length <= 4));
});

test("every message stays inside Discord's limits", () => {
  for (const entry of GUIDE_CHANNELS) {
    for (const message of guideMessages(entry)) {
      assert.ok(message.embeds.length >= 1 && message.embeds.length <= 10, `${entry.name}: ${message.embeds.length} embeds`);
      const total = message.embeds.reduce((sum, embed) => sum + embedLength(embed), 0);
      assert.ok(total <= 6000, `${entry.name}: ${total} characters`);
      assert.equal(message.content, "");
      assert.deepEqual(message.allowed_mentions, { parse: [] });
      for (const embed of message.embeds) {
        assert.ok((embed.title ?? "").length <= 256);
        assert.ok((embed.description ?? "").length <= 4096);
        assert.ok((embed.footer?.text ?? "").length <= 2048);
        assert.equal(embed.color, GUIDE_COLOR);
      }
    }
  }
});

test("a post is split into more messages only where Discord's limits force it", () => {
  // Pictures in parts use one embed each, so #ascension-guide (13) and the first #game-guide message (17) need two.
  assert.deepEqual(GUIDE_CHANNELS.map((entry) => [entry.name, guideMessages(entry).length]), [
    ["about-us", 1], ["ascension-guide", 2], ["forge-guide", 1], ["game-guide", 3], ["rewards-guide", 1],
  ]);
  for (const entry of GUIDE_CHANNELS) {
    const messages = guideMessages(entry);
    // Every split is forced: the next card would not have fitted in the message before it.
    for (let index = 1; index < messages.length; index++) {
      const before = messages[index - 1];
      const firstCardEmbeds = messages[index].embeds.filter((embed, position) => position === 0 || (embed.url && embed.url === messages[index].embeds[0].url));
      const sameSapphireMessage = entry.messages.some((group) => {
        const titles = group.map((card) => card.title);
        return titles.includes(before.embeds[0].title) && titles.includes(messages[index].embeds[0].title);
      });
      if (!sameSapphireMessage) continue;
      const fits = before.embeds.length + firstCardEmbeds.length <= 10 &&
        [...before.embeds, ...firstCardEmbeds].reduce((sum, embed) => sum + embedLength(embed), 0) <= 6000;
      assert.ok(!fits, `${entry.name}: message ${index + 1} could have gone in message ${index}`);
    }
  }
});

test("the crest gold from the brand guide is the left bar of every post, including #about-us", () => {
  const tokens = JSON.parse(readFileSync(join(root, "docs/brand/tokens.json"), "utf8")) as { color: { tokens: { name: string; value: string }[] } };
  const gold = tokens.color.tokens.find((token) => token.name === "gold")!.value;
  assert.equal(GUIDE_COLOR, parseInt(gold.slice(1), 16));
});

/** Lines Ryan approved changing since the Sapphire posts: the new line, then the old one. */
const APPROVED_EDITS = new Map([
  [
    "War Day 1 starts **Tuesday 00:00 UTC** (Day 7 is Monday). Leadership may ask you to hold resources for a snipe, so check #war-plan before you spend.",
    "War Day 1 starts **Tuesday 00:00 UTC** (Day 7 is Monday). Leadership may ask you to hold resources for a snipe, so check announcements before you spend.",
  ],
  // Leadership roles (Ryan, 2026-12-06): TeddyFergo moved from Officers to Clan Strategy and Policy Advisor.
  ["🪖 Officers - JBUC10 / Braxie", "🪖 Officers - JBUC10 / Braxie / TeddyFergo"],
  // Skill tickets are Day 1 only, the clan rule (Ryan, 2026-12-10).
  ["**Day 3:** Hammers · Eggs · Pets", "**Day 3:** Hammers · Skills · Eggs · Pets"],
]);
/** Lines Ryan approved adding since the Sapphire posts. */
const APPROVED_ADDITIONS = new Set([
  "🧭 Clan Strategy and Policy Advisors - RoyHuhMeah / TeddyFergo",
  "**Turmoil rule:** use skill tickets on **Day 1 only**. The game also counts skill summons on Day 3, but we don't spend them then.",
]);
const asPosted = (line: string) => APPROVED_EDITS.get(line) ?? line;

test("the text is Sapphire's, word for word: every line of every card is in the old posts", () => {
  for (const card of allCards) {
    if (card.title) assert.ok(sapphire.includes(`**${card.title}**`), `title “${card.title}” is not in the old posts`);
    for (const line of lines(card.description).filter((item) => !APPROVED_ADDITIONS.has(item)).map(asPosted)) assert.ok(sapphireLines.has(line), `“${line}” is not a line of the old posts`);
    if (card.footer) {
      const shortened = card.footer.replace(/^Turmoil Guides · Game · /, "… ");
      assert.ok(sapphire.includes(`"${card.footer}"`) || sapphire.includes(`"${shortened}"`) || /unless noted|except the first/.test(sapphire), card.footer);
    }
  }
});

/** Each "Embed N: **Title**" section of the old posts and its text lines (pictures and notes left out). */
function sapphireEmbeds(): { channel: string; title: string; lines: string[]; footer: string | null }[] {
  const found: { channel: string; title: string; lines: string[]; footer: string | null }[] = [];
  let current = "";
  let embed: (typeof found)[number] | null = null;
  for (const raw of sapphire.split("\n")) {
    const line = raw.trim();
    const heading = /^## #([a-z-]+)/.exec(line);
    if (heading) { current = heading[1]; embed = null; continue; }
    const start = /^#{3,4} Embed \d+: \*\*(.+?)\*\*(.*)$/.exec(line);
    if (start) {
      const footer = /footer:? "([^"]+)"/.exec(start[2]);
      embed = { channel: current, title: start[1], lines: [], footer: /no footer/.test(start[2]) ? null : footer ? footer[1] : "" };
      found.push(embed);
      continue;
    }
    if (/^#{2,4} /.test(line)) { embed = null; continue; }
    if (!embed || !line || line.startsWith("[image") || line.startsWith("[NOTE")) continue;
    embed.lines.push(line.replace(/\s*\[NOTE:.*$/, ""));
  }
  return found;
}

test("nothing of the old posts is left out (apart from the Quick Costs fix)", () => {
  const old = sapphireEmbeds();
  assert.equal(old.length, 9 + 6 + 13 + 6);
  for (const embed of old) {
    const card = cards(channel(embed.channel)).find((item) => item.title === embed.title);
    assert.ok(card, `${embed.channel}: “${embed.title}” is missing`);
    if (embed.title === "Quick Costs") continue;
    assert.deepEqual(lines(card.description).filter((item) => !APPROVED_ADDITIONS.has(item)).map(asPosted), embed.lines, `${embed.channel}: “${embed.title}” text differs`);
    if (embed.footer === null) assert.equal(card.footer, undefined, `${embed.title} has no footer`);
    else if (embed.footer) assert.ok(card.footer === embed.footer || card.footer?.endsWith(embed.footer.replace(/^… /, "")), `${embed.title}: footer ${card.footer}`);
  }
  // In the same order as the old posts.
  for (const name of ["ascension-guide", "forge-guide", "game-guide", "rewards-guide"])
    assert.deepEqual(cards(channel(name)).map((card) => card.title), old.filter((embed) => embed.channel === name).map((embed) => embed.title));
  // Footers that the notes give for a whole channel.
  const footers = (name: string) => cards(channel(name)).map((card) => card.footer ?? null);
  assert.deepEqual(footers("forge-guide"), [null, ...Array(5).fill("Turmoil Guides · Forge")]);
  assert.deepEqual(footers("rewards-guide"), [null, ...Array(4).fill("Turmoil Guides · Rewards"), "Turmoil Guides · Rewards · source: official Forge Master Discord"]);
  assert.deepEqual(footers("ascension-guide"), [null, "Turmoil Guides · Ascension · from JBUC10", ...Array(7).fill("Turmoil Guides · Ascension")]);
});

test("Quick Costs has its list once, with Skills at 37k–50k tickets", () => {
  const quick = cards(channel("ascension-guide")).find((card) => card.title === "Quick Costs")!;
  assert.equal(quick.description, [
    "Roughly what you need saved for each pillar.",
    "",
    "**Skills:** 37k–50k tickets",
    "**Mounts:** 23k–27k mount keys",
    "**Pets:** 45k–65k eggshells",
    "**Forge:** 5M–6M coins",
  ].join("\n"));
});

test("#about-us: each banner, then its card", () => {
  const about = cards(channel("about-us"));
  assert.deepEqual(about.map((card) => [card.title ?? null, card.images.length, lines(card.description).length]), [
    [null, 1, 0], ["Welcome to Turmoil - S27", 0, 1], [null, 1, 0], [null, 0, 7], [null, 1, 0], ["Turmoil", 0, 3],
  ]);
  for (const card of about) for (const line of lines(card.description).filter((item) => !APPROVED_ADDITIONS.has(item)).map(asPosted)) assert.ok(sapphireLines.has(line), line);
  assert.ok(about.every((card) => !card.footer));
});

test("the #rewards-guide war week card sends members to #war-plan before they spend", () => {
  const week = cards(channel("rewards-guide")).find((card) => card.title === "Clan War Week")!;
  assert.ok(week.description!.endsWith("Leadership may ask you to hold resources for a snipe, so check #war-plan before you spend."));
  assert.ok(!week.description!.includes("check announcements"));
});
