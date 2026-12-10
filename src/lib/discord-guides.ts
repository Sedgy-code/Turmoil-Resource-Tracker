/**
 * The #about-us post and the four guide posts in the clan Discord, as the Clan Hub's bot posts
 * them. Sapphire made the first versions; the text here is theirs word for word, except the fixes
 * listed in the pull request that moved them here. The posts stay in English: the server's
 * translation bot handles other languages.
 *
 * To change a post: edit it here. The owner then sees "Update #channel" on Leadership → Discord
 * Posts, checks the preview, and presses it. A changed picture needs a new file name (such as
 * -v3), because Discord keeps showing its saved copy of an old link.
 */

export const GUIDE_SITE = "https://www.resources-turmoil.online";
/** The crest gold (`gold` in docs/brand/tokens.json), the bar colour of all the bot's embeds. */
export const GUIDE_COLOR = 0xe6bd59;

const guide = (name: string) => `${GUIDE_SITE}/discord/guides/${name}.webp`;
const banner = (name: string) => `${GUIDE_SITE}/discord/about-us/${name}.webp`;
const parts = (name: string, count: number) => Array.from({ length: count }, (_, index) => guide(`${name}-part${index + 1}`));
const text = (...lines: string[]) => lines.join("\n");

/** One card in Discord (an embed). A picture in parts shows as a gallery under the card's text. */
export interface GuideCard {
  title?: string;
  description?: string;
  images: string[];
  footer?: string;
}

export type GuideChannelKey = "aboutUs" | "ascension" | "forge" | "game" | "rewards";

export interface GuideChannel {
  key: GuideChannelKey;
  /** The channel's name in Discord, without its emoji. */
  name: string;
  /** Set this to the channel's id to skip finding it by name. */
  envVar: string;
  /** The messages as Sapphire had them. One may go out as two when Discord's limits force it. */
  messages: GuideCard[][];
}

const ASCENSION = "Turmoil Guides · Ascension";
const FORGE = "Turmoil Guides · Forge";
const GAME = "Turmoil Guides · Game";
const REWARDS = "Turmoil Guides · Rewards";

export const GUIDE_CHANNELS: GuideChannel[] = [
  {
    key: "aboutUs",
    name: "about-us",
    envVar: "DISCORD_ABOUT_US_CHANNEL_ID",
    messages: [[
      { images: [banner("welcome-v2")] },
      {
        title: "Welcome to Turmoil - S27",
        description: "First things first, let's build a community everyone enjoys being part of. We are here to have fun, grow stronger together, and escape the stresses of everyday life, while maintaining a competitive edge. We believe in pushing each other to improve, celebrating our wins as a team. Respect, teamwork, and a winning mentality are what set us apart. Let's keep the atmosphere positive and make Turmoil a force to be reckoned with!",
        images: [],
      },
      { images: [banner("rules-v2")] },
      {
        description: text(
          "😊 Be cool, kind, and respectful to one another.",
          "🚫 No hate speech, slurs, or harassment, in chat or in-game.",
          "🧘 Leave drama at the door. If you have an issue with someone, take it to Leadership privately.",
          "⚔️ Clan Wars: Leadership sets the war days. Show up and play on those days.",
          "📅 2 days inactive without telling us = removal from the clan. Going away? Post in clan-chat and we'll hold your spot.",
          "🏷️ Set your server nickname to match your in-game name (see username-and-clan).",
          "🤝 Rules are subject to common sense. Leadership has the final say.",
        ),
        images: [],
      },
      { images: [banner("mods-v2")] },
      {
        title: "Turmoil",
        description: text(
          "👑 Clan Leader - Sedgy",
          "🪖 Officers - JBUC10 / Braxie",
          "🧭 Clan Strategy and Policy Advisors - RoyHuhMeah / TeddyFergo",
        ),
        images: [],
      },
    ]],
  },
  {
    key: "ascension",
    name: "ascension-guide",
    envVar: "DISCORD_ASCENSION_GUIDE_CHANNEL_ID",
    messages: [[
      {
        title: "Ascension Guide",
        description: text(
          "Read this before you ascend a pillar. There are 4 pillars: Forge, Skills, Pets and Mounts.",
          "",
          "**In this channel**",
          "Quick costs · Total cost until ascension · Before you ascend · Which pillar first · Skills · Mounts · Pets · Forge",
        ),
        images: [guide("ascension-0")],
      },
      {
        title: "Quick Costs",
        // Fixed: Sapphire's copy had this list twice, the second time with Skills at 50k–70k.
        description: text(
          "Roughly what you need saved for each pillar.",
          "",
          "**Skills:** 37k–50k tickets",
          "**Mounts:** 23k–27k mount keys",
          "**Pets:** 45k–65k eggshells",
          "**Forge:** 5M–6M coins",
        ),
        images: [],
        footer: `${ASCENSION} · from JBUC10`,
      },
      {
        title: "Total Cost Until Ascension",
        description: "What you'll spend taking each pillar to max before ascending, at every tech level. Find your discount row.",
        images: parts("ascension-2-v2", 2),
        footer: ASCENSION,
      },
      {
        title: "Before You Ascend",
        description: text(
          "**Build to have before you ascend**",
          "Crit Chance 50% · Crit Damage 350% · Lifesteal 30% · Double Chance 30% · Attack Speed 150%",
          "Full builds for every stage are in build-guide.",
          "",
          "• Push dungeons as far as you can (19-1 to 20-1)",
          "• Max at least tier 3 tech upgrades for discount and drop chance before your first ascension. **Tier 4 is highly recommended**",
          "• Get as high in Ranked League as you can",
          "• Ascended pillars (except Skills) always have 2 substats, whatever the rarity",
        ),
        images: [],
        footer: ASCENSION,
      },
      {
        title: "Which Pillar First?",
        description: text(
          "🟢 **1. Forge** (very high)",
          "The slowest pillar, and you'll be weaker for a while, but staying at level 35 too long holds you back. Ascend Skills alongside it.",
          "",
          "🔵 **2. Skills** (high)",
          "Easiest to ascend. Ascended Mythic Higher Morale is the best way to carry you through the Forge ascension.",
          "",
          "🟡 **3. Pets** (medium)",
          "Cheap, but you lose egg hatching for clan war points for a while. Best when you can reach Legendary pets straight after.",
          "",
          "🔴 **4. Mounts** (low)",
          "Getting both the discount and extra drop chance tech takes a long time. Ascend mounts last.",
        ),
        images: [],
        footer: ASCENSION,
      },
      {
        title: "Skills",
        description: text(
          "Your skills reset to level 1. You keep your tickets to summon better ones.",
          "",
          "**Aim for:** Legendary (= non-ascended Mythic)",
          "**Drop rate:** starts at lvl 18 (0.03%). Reach **lvl 24** for 2%.",
          "**Cost, base 100 → A1 24:** 49,600 tickets, or 37,200 with 25% discount",
          "",
          "2% is enough to collect every Legendary skill. Getting ascended Mythic Higher Morale carries you through the Forge ascension.",
        ),
        images: parts("ascension-5-v3", 2),
        footer: ASCENSION,
      },
      {
        title: "Mounts",
        description: text(
          "Your mounts are scrapped and reset to level 1. You keep your mount keys.",
          "",
          "**Aim for:** Epic (= non-ascended Mythic)",
          "**Drop rate:** starts at lvl 22 (0.07%). Reach **lvl 31** for 7.2%.",
          "**Cost, base 100 → A1 31:** 30,000 keys, or 15,201 with 25% discount + 50% extra drop",
          "",
          "Ascend mounts last: getting both discount and extra drop chance in the tech tree takes a long time.",
        ),
        images: parts("ascension-6-v2", 2),
        footer: ASCENSION,
      },
      {
        title: "Pets",
        description: text(
          "Your pets are lost and reset to level 1. You keep your eggshells.",
          "",
          "**Aim for:** Legendary (= non-ascended Mythic)",
          "**Drop rate:** starts at lvl 28 (0.07%). Reach **lvl 37** for 7.2%.",
          "**Cost, base 100 → A1 37:** 48,600 eggshells, or 32,400 with 50% extra drop",
          "",
          "**Cheaper option: Epic**",
          "If your Mythic pets have bad stats, go for Epic instead (A1 Epic = non-ascended Ultimate). Reach lvl 15 for a 20% drop: 7,100 eggshells, or 4,733 with 50% extra drop. Good stats are far more likely than with Legendary.",
          "",
          "**Ascend pets once you have one of these**",
          "Ultimate ascended skills · Legendary ascended mounts · ascended Quantum gear. Going straight for Legendary pets? Skip these.",
        ),
        images: parts("ascension-7-v2", 2),
        footer: ASCENSION,
      },
      {
        title: "Forge",
        description: text(
          "Your gear is removed and the Forge resets to level 1. You keep your hammers and coins.",
          "",
          "**Multiverse** (= non-ascended Divine)",
          "Starts at lvl 17 (0.05%). Reach **lvl 22** for 4%.",
          "Base 35 → A1 22: 11,471,100 coins, or 8,603,325 with 25% discount",
          "",
          "**Quantum** (A1 = 2× non-ascended Divine)",
          "Starts at lvl 20 (0.05%). Reach **lvl 25** for 4%.",
          "Base 35 → A1 25: 16,841,100 coins, or 12,630,825 with 25% discount",
          "",
          "Plus the 3M coin ascension cost (totals assume rushing with gems).",
          "",
          "**Tip:** ascend Skills alongside the Forge. Ascended Mythic Higher Morale lets you keep fighting while your new gear catches up.",
        ),
        images: [],
        footer: ASCENSION,
      },
    ]],
  },
  {
    key: "forge",
    name: "forge-guide",
    envVar: "DISCORD_FORGE_GUIDE_CHANNEL_ID",
    messages: [[
      {
        title: "Forge Guide",
        description: text(
          "How the Forge levels up, and how to work out what each upgrade will cost you in coins and time.",
          "",
          "**In this channel**",
          "Forge basics · Upgrade cost · Upgrade time · Upgrades table · Forging odds",
        ),
        images: [guide("forge-0")],
      },
      {
        title: "Forge Basics",
        description: text(
          "• Max Forge level is **35**",
          "• The Forge can be ascended up to **3 times**",
          "• Upgrade cost and time are the same at base and at every ascension",
          "• The free gem skip for levels 1–4 only works at base",
        ),
        images: [],
        footer: FORGE,
      },
      {
        title: "Working Out Upgrade Cost",
        description: text(
          "```",
          "Cost = Base × (1 − Forge Upgrade Cost %)",
          "```",
          "**Example:** Level 20 → 21 costs 146k × 10 at base. With a −15% Forge Upgrade Cost:",
          "```",
          "146k × (1 − 0.15) = 146k × 0.85 = 124.1k",
          "124.1k × 10 = 1.24M",
          "```",
        ),
        images: [],
        footer: FORGE,
      },
      {
        title: "Working Out Upgrade Time",
        description: text(
          "```",
          "Time = Base ÷ (1 + Forge Timer Speed %)",
          "```",
          "**Example:** Level 20 → 21 takes 3 days 21 hours (93 hours) at base. With +30% Forge Timer Speed:",
          "```",
          "93h ÷ (1 + 0.30) = 93h ÷ 1.3 = 71h 32m",
          "= 2 days 23 hours 32 minutes",
          "```",
        ),
        images: [],
        footer: FORGE,
      },
      {
        title: "Forge Upgrades",
        description: "Coins, time and gems for every Forge level.",
        images: parts("forge-4-v2", 2),
        footer: FORGE,
      },
      {
        title: "Forging Odds by Level",
        description: "The chance of each rarity dropping at every Forge level. The gold box is your most likely result.",
        images: parts("forge-5-v2", 2),
        footer: FORGE,
      },
    ]],
  },
  {
    key: "game",
    name: "game-guide",
    envVar: "DISCORD_GAME_GUIDE_CHANNEL_ID",
    messages: [
      [
        {
          title: "Game Guide",
          description: text(
            "General Forge Master help, plus the mounts, pets, skills and egg tables that used to be hidden in threads.",
            "",
            "**In this channel**",
            "FAQ · Attack speed · Mounts · Pets · Skills · Egg hatching",
          ),
          images: [guide("game1-0")],
        },
        {
          title: "FAQ",
          description: text(
            "**Where do I find info on the game?**",
            "Start with the guide channels: rewards-guide, forge-guide, ascension-guide and build-guide. This channel covers everything else.",
            "",
            "**Is this the official Forge Master server?**",
            "No. This is Turmoil's clan server. Official news and patch notes are mirrored in forge-master-announcements.",
            "",
            "**How do I hide channels I don't need?**",
            "Open **Channels & Roles** at the top of the channel list, scroll down and untick anything you don't want to see.",
            "",
            "**Which substats should I chase early?**",
            "Aim for **40+ Lifesteal**, **80+ Double Chance** and **100+ Attack Speed**. Until you reach 4-15, **10+ Health Regen** from a pet or skill helps a lot.",
            "",
            "**Do leftover dungeon keys carry over at reset?**",
            "If you have more than 2 left, you won't get new ones. Use them before reset.",
            "",
            "**How do I get mounts?**",
            "Mount keys (clockwinders) come from weekly league rewards, clan war rewards, the shop and the progression pass.",
            "",
            "**Where do I report bugs?**",
            "Report them on the official Forge Master Discord.",
          ),
          images: [],
          footer: GAME,
        },
        {
          title: "Attack Speed vs Time Per Attack",
          description: "How different Attack Speed percentages change the time between attacks.",
          images: [guide("game1-2-v2")],
          footer: "Source: official Forge Master Discord · Turmoil Guides",
        },
        { title: "Mounts: Summon Cost & Odds (Lv 1–50)", images: parts("game1-3-v2", 2), footer: `${GAME} · moved from the mounts thread` },
        { title: "Mounts: Summon Cost & Odds (Lv 51–100)", images: parts("game1-4-v2", 2), footer: `${GAME} · moved from the mounts thread` },
        { title: "Pets: Summon Cost & Odds (Lv 1–50)", images: parts("game1-5-v2", 2), footer: `${GAME} · moved from the pets thread` },
        { title: "Pets: Summon Cost & Odds (Lv 51–100)", images: parts("game1-6-v2", 2), footer: `${GAME} · moved from the pets thread` },
        { title: "Skills: Summon Cost & Odds (Lv 1–50)", images: parts("game1-7-v2", 2), footer: `${GAME} · moved from the skills thread` },
        { title: "Skills: Summon Cost & Odds (Lv 51–100)", images: parts("game1-8-v2", 2), footer: `${GAME} · moved from the skills thread` },
        {
          title: "Egg Hatching Times",
          description: "Hatch time at each level of **Egg Hatch Timer** in the Tech Tree.",
          images: parts("game1-9-v2", 2),
          footer: `${GAME} · moved from the egg hatching thread`,
        },
      ],
      [
        {
          title: "🧚 Fairies",
          description: text(
            "A seasonal power system. Fairies add extra stats based on stats you already have. You keep the original stat.",
            "",
            "• Unlock at **stage 10-1** (Fairy icon, top right of the main screen)",
            "• Each **8-week season** has 3 Fairies to choose from. Progress resets each season",
            "• Switch Fairies **any time, for free**. Levels are shared between them",
            "• **Max level 20.** Every level costs the same, and you can pay with any one resource",
            "• Only full thresholds count. E.g. \"+20% Crit Chance per 15% Skill Damage\" with 43% Skill Damage gives +40%",
            "• A stat cap on a Fairy caps your **total** stat",
            "",
            "**Which one?** Pick the one that matches your build:",
            "• **Mira:** +20% Crit Chance for every +15% Skill Damage (max +80%). Crit builds",
            "• **Tira:** +5% Block Chance for every -1% Skill Cooldown (max +30%). Skill builds",
            "• **Lora:** +15% Reflect Chance for every +10% Health (max +30%). Health/tank builds",
            "Your Fairy and its upgrades reset at the same time as the Clan Tech tree.",
            "",
            "⚠️ Spending resources on your Fairy uses up resources you might need for war days. Check with leadership before a big upgrade.",
          ),
          images: [],
        },
        {
          title: "🧪 Clan Tech & the Tech Race",
          description: text(
            "Clan Tech boosts everyone in Turmoil, especially in Clan Wars. It's paid for with **vials** that members donate.",
            "",
            "**Clan Tech Race**",
            "• Each race lasts **7 days** with **7 clans** in a group",
            "• **The lowest clan is knocked out every day**, so donate a little every day, not just once",
            "• Clans in the red **Elimination Zone** are knocked out about **00:00 UTC** each day. The race ends **Monday 00:00 UTC**",
            "• The top places win vials. Example: 1st 2,560 · 2nd 960 · 3rd 480",
            "• Race rewards are multiplied by your ascension bonus (+5% per Ascension Star, up to 12 stars = +60%)",
            "",
            "**Good to know**",
            "• The Clan Tech tree **resets every 8 weeks**",
            "• Clan War Damage and Health nodes now **multiply** (+10,000% = ×101), so they're very strong",
            "• Diamond II and III Arena leagues also reward Clan Tech potions",
            "",
            "Leadership tracks vial donations on the Clan Hub. Every vial counts!",
          ),
          images: [],
          footer: `${GAME} · source: official Forge Master Discord`,
        },
        {
          title: "🧪 Clan Tech: what we fund first",
          description: text(
            "Current plan for the Clan War (1–7 Dec). Donate in this order:",
            "**1. Ultimate Egg Timer** (level 10 → 60): 13,500 vials",
            "**2. War Points: Dungeon Keys** (0 → 10): 4,860",
            "**3. War Points: Forge Upgrades** (0 → 10): 4,860",
            "**4. Pet Damage** (0 → 20): 24,320",
            "**5. Mount Damage** (0 → 20): 24,320",
            "**6. Pet Health** (0 → 20): 24,320",
            "**7. Mount Health** (0 → 20): 24,320",
            "**8. Attack Range** (0 → 3): 24,336",
            "**9. Movement Speed** (0 → 20): 24,320",
            "Full plan: 169,156 vials.",
            "",
            "Donate every day to stay in the race. Unspent vials are wiped Mon 28 Dec, 18:00 UTC.",
            "",
            "🔧 Want to check your build? Try **ForgeMaster Helper**: https://1vcian.me/fm (build calculator, gear scanner and PvP simulator).",
          ),
          images: [],
          footer: `${GAME} · set by Turmoil leadership`,
        },
      ],
    ],
  },
  {
    key: "rewards",
    name: "rewards-guide",
    envVar: "DISCORD_REWARDS_GUIDE_CHANNEL_ID",
    messages: [[
      {
        title: "Rewards Guide",
        description: text(
          "Everything you can earn from Clan Wars and Ranked League, and when you have to claim it.",
          "",
          "**In this channel**",
          "Individual war rewards · Clan war rewards · Clan tiers · League rewards · Clan war week",
        ),
        images: [guide("rewards-0")],
      },
      {
        title: "Individual War Rewards",
        description: text(
          "• Earned while you're in a clan",
          "• Reset after every war",
          "• No more rewards past **3M** points",
          "• Claim any time during the war",
        ),
        images: [guide("rewards-1-v2")],
        footer: REWARDS,
      },
      {
        title: "Clan War Rewards",
        description: text(
          "• You only get **1 day** to claim them",
          "• Claim during the cooldown between wars",
          "• Only players who are **in Turmoil when the war starts** can take part. Don't leave or switch clans during a war",
        ),
        images: [guide("rewards-2-v2")],
        footer: REWARDS,
      },
      {
        title: "Clan Tiers",
        description: text(
          "Win Clan Wars to earn Tier Points. The higher Turmoil's tier, the better everyone's rewards.",
          "",
          "• A win: **+5** points (max 60)",
          "• A loss: **−5** at S++, S+ and S · **−3** at A · **−1** at B",
          "• Lower tiers still gain from a loss: **+1** at C · **+2** at D · **+3** at E",
        ),
        images: [guide("rewards-3-v2")],
        footer: REWARDS,
      },
      {
        title: "League Rewards",
        description: text(
          "• Rewards for every division",
          "• You only get **1 day** to claim them",
          "• Anything you don't claim is lost for good",
        ),
        images: parts("rewards-4-v2", 3),
        footer: REWARDS,
      },
      {
        title: "Clan War Week",
        description: text(
          "Each war follows the same 7-day rotation. Save your resources for the days they score points.",
          "",
          "**Day 1:** Hammers · Keys · Skills",
          "**Day 2:** Forge · Tech · Mounts",
          "**Day 3:** Hammers · Eggs · Pets",
          "**Day 4:** Forge · Keys · Mounts",
          "**Day 5:** Hammers · Tech · Eggs · Pets",
          "**Day 6:** Battle day. Beat all but 5 of the other clan to reset the board (e.g. 35 of 40)",
          "**Day 7:** Claim your rewards (1 day only!)",
          "",
          "**Turmoil rule:** use skill tickets on **Day 1 only**. The game also counts skill summons on Day 3, but we don't spend them then.",
          "",
          "War Day 1 starts **Tuesday 00:00 UTC** (Day 7 is Monday). Leadership may ask you to hold resources for a snipe, so check #war-plan before you spend.",
        ),
        images: [],
        footer: `${REWARDS} · source: official Forge Master Discord`,
      },
    ]],
  },
];

export const guideChannel = (key: string): GuideChannel | undefined => GUIDE_CHANNELS.find((entry) => entry.key === key);

/** An embed as Discord's API takes it. */
export interface DiscordEmbed {
  color: number;
  title?: string;
  description?: string;
  /** Embeds in one message with the same link show as one card with a gallery of up to 4 pictures. */
  url?: string;
  image?: { url: string };
  footer?: { text: string };
}

export interface DiscordGuideMessage {
  content: "";
  embeds: DiscordEmbed[];
  allowed_mentions: { parse: [] };
}

const MAX_EMBEDS = 10;
const MAX_CHARACTERS = 6000;

/** The characters Discord counts towards a message's 6,000. */
export const embedLength = (embed: DiscordEmbed) =>
  (embed.title ?? "").length + (embed.description ?? "").length + (embed.footer?.text ?? "").length;

/** A card's embeds: its text with the first picture, then one embed per further picture. */
function cardEmbeds(card: GuideCard): DiscordEmbed[] {
  const gallery = card.images.length > 1 ? { url: card.images[0] } : {};
  const first: DiscordEmbed = {
    color: GUIDE_COLOR,
    ...(card.title ? { title: card.title } : {}),
    ...(card.description ? { description: card.description } : {}),
    ...gallery,
    ...(card.images[0] ? { image: { url: card.images[0] } } : {}),
    ...(card.footer ? { footer: { text: card.footer } } : {}),
  };
  return [first, ...card.images.slice(1).map((url) => ({ color: GUIDE_COLOR, url: card.images[0], image: { url } }))];
}

/**
 * The Discord messages for one channel, in order. Each of Sapphire's messages stays one message
 * unless it holds more than 10 embeds or 6,000 characters; then it carries on in the next message.
 * A card is never split between messages.
 */
export function guideMessages(channel: GuideChannel): DiscordGuideMessage[] {
  const messages: DiscordGuideMessage[] = [];
  for (const group of channel.messages) {
    let current: DiscordEmbed[] = [];
    for (const card of group) {
      const embeds = cardEmbeds(card);
      const size = (list: DiscordEmbed[]) => list.reduce((sum, embed) => sum + embedLength(embed), 0);
      if (current.length && (current.length + embeds.length > MAX_EMBEDS || size(current) + size(embeds) > MAX_CHARACTERS)) {
        messages.push({ content: "", embeds: current, allowed_mentions: { parse: [] } });
        current = [];
      }
      current.push(...embeds);
    }
    if (current.length) messages.push({ content: "", embeds: current, allowed_mentions: { parse: [] } });
  }
  return messages;
}

/** Every picture a channel's posts show, in order. */
export const guideImages = (channel: GuideChannel): string[] => channel.messages.flat().flatMap((card) => card.images);
