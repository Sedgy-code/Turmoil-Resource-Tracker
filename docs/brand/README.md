# Turmoil brand guide

A copy of the brand guide at https://claude.ai/artifact/BSJNxALLMS2avD7cLTwYrZ, kept here so every change to the Clan Hub, its Discord posts and its pictures follows it. Colour and type tokens are in `tokens.json` next to this file. If the two disagree, update both.

Turmoil is a Forge Masters clan (tag TM, Server 27). Its look comes from the clan crest: charcoal stone, gold metal and emerald gems. The Clan Hub app, the Discord posts and every clan picture use those three colours.

## Voice

- Write for members who read English as a second language: simple words, short sentences, no slang or idioms. Discord's translation bot and the Clan Hub's translations (16 languages) carry it to everyone, and plain English translates best.
- Write Discord posts in English. Open with a bold title, then short bullet points. No @everyone.
- Give every time in UTC, never a local time. In Discord, add a timestamp (`<t:UNIX:F>`) so each member also sees their own time.
- Write app text in sentence case with curly apostrophes (’): "Check Today before you spend", "Couldn’t load the Fight Days. Check your connection, then open this page again." Game items and events keep their in-game capitals: Clan Tech Vials, Clan Tech Race, Clan War.
- Use emoji with the meanings members already know from the app and Discord: ⚔️ war, 🧪 Clan Tech Vials, 🎯 snipes, 💾 saved resources, 🏆 Top War Scorer, 📋 reminders and the spending order, ⚠️ strikes and warnings.
- "The Turmoil Way" is the clan's only slogan. End important posts with it where it fits.

## Colour

- Lay everything on charcoal: `bg` for pages and picture backgrounds, `sidebar` for the side menu and bottom bar, `panel` for cards, `panel-hover` for a touched card or row. Edge cards, tables and inputs with `border`.
- Set text in `text`, secondary text and labels in `muted`, hints in `subtle`.
- Use `gold` for what to tap or notice: primary buttons (`gold` fill, `on-gold` text, `gold-hover` under the pointer), the chosen tab or chip, key numbers and links. The bot's Discord embeds use `gold` as their colour bar.
- Use `emerald` for live and active: the current page's dot, the live badge, "updated" dots.
- Member tags (on every page that lists members, under the name; icon only in one-line rows such as the Clan contribution lists and the resources table): each shows its Discord role's icon (`public/roles/*.svg`, the same badges as on Discord). Leadership tags (Leader, Officer, Clan Strategy and Policy Advisor) are `gold` text on a 20% `gold` tint; the Troublemaker tag is `emerald` on a 20% `emerald` tint. On Discord the Clan Strategy and Policy Advisor role is gold too.
- Use `danger` for warnings, always beside a word, never colour alone. A warning badge sits on `danger-surface`.
- Never use blue, indigo or purple: the crest has none. Glows and gradients stay within gold and emerald.
- Show keyboard focus with a 2px solid `gold` outline, 4px out from the element.
- Keep as they are: game rarity colours, resource and crest pictures, colours members buy (name colours and frames), and Discord post previews, which look like Discord. `tests/crest-colours.test.ts` checks that every other colour in the Clan Hub is one of the tokens.

## Type

- In the Clan Hub, set headings in Manrope (`display`, `title`, `section`, `card-title`) and everything else in DM Sans (`body`, `small`).
- Keep text people need to read at 12px or more, and key numbers at 13px or more. Use tabular figures for numbers in tables so the columns line up.
- Manrope covers Latin, Cyrillic, Greek and Vietnamese letters; DM Sans covers Latin. Chinese, Japanese, Korean, Arabic, Thai and other scripts use the device's own font.
- Guide pictures for Discord have their own look, kept in their templates (`scripts/guide-pictures/` in the Clan Hub's code): bold serif titles, table text at 34px so it stays readable on a phone, bold labels, and “TURMOIL · S27” at the bottom right.

## Crest and pictures

- Use the crest exactly as drawn: `turmoil-crest.png` (transparent) where there is room, `turmoil-crest-mark.webp` in small spots such as the app header. Never redraw, recolour, crop or stretch it.
- Make pictures bold and vibrant: crest gold and emerald glowing on charcoal, no heavy shadows, no over-sharpening.
- Interface icons in the Clan Hub are Lucide line icons. Emoji mark awards, badges and celebrations.

## Sizes and file formats

| Picture | Size in pixels | Format |
|---|---|---|
| #about-us banners (WELCOME, RULES, MODS) | 1092 × 364 | WebP, quality 88, about 130 KB. Masters 1920 × 640 PNG |
| Guide pictures in Discord | 1080 wide, at most 1600 tall; longer tables split into parts | WebP |
| Guide section headers in Discord | 1086 × 362 | WebP |
| Pictures inside the Clan Hub's guide | 720 wide | WebP |
| Crest | 1254 × 1254, and a 160 × 160 mark | PNG with transparency; the mark WebP |
| Home-screen icons | 512 and 192, each also as a maskable version; Apple 180 | PNG |

- Use WebP for every picture Discord or the app shows. Keep PNG for masters, the crest and icons.
- Pictures in Discord posts are served by the Clan Hub (`resources-turmoil.online/discord/…`), so they live in its code under `public/discord/`.
- Name files in lowercase words with dashes. A changed picture always gets a new name (`welcome-v2.webp`, `game1-6-v2-part1.webp`): Discord keeps its own copy of a picture by its link, so an old link keeps showing the old picture.

## Not synced

Read from the Clan Hub's code at `main@82f340e`. Left out: the blue-grey overrides in `glow-theme.css` and `colour-refine.css` and the app's other hard-coded colours (`on-gold`, `danger` and `danger-surface` are lifted from hard-coded rules); Manrope's Cyrillic, Greek and Vietnamese font files and DM Sans italics; spacing, which the app doesn't keep to a scale. No components were built. Since then, `on-gold`, `danger` and `danger-surface` are set in `globals.css` too, and the blue-grey overrides and hard-coded colours are gone.
