# War plan in #war-plan: design

Date: 3 December 2026. Owner: Ryan (clan leader, not a developer). Status: approach, design and the Appendix A texts approved by Ryan in the project thread (3 Dec), with two changes he asked for: "Clan days" is called **Fight Days** everywhere (app and Discord), and the vials plan has three choices: **Donate all**, **Donate X** (leaders give the number of vials) or **Hold all donations**. Hold weeks are left out of vials scoring (Ryan: yes).

## Why

Leaders keep repeating the war plan and the Clan Tech Vials instructions. Each war's plan lived in four places (#turmoil-announcements, #spending-order, the vials plan in #game-guide and the Clan Hub), and changes went out as stacked @everyone posts: on 1 Dec three landed within about 2.5 hours ("win Days 2, 3 & 6", then "saving, don't spend", then "only spend potions"). The Clan Hub's only vials reminder went to leaders, in #the-dictators-den, and leaders ignore reminders there.

Success: members open one channel and always see the current plan; leaders set the whole plan, vials included, in the one place they already use (War → This Week); nobody is pinged more than the plan needs.

## Goals

1. A read-only **#war-plan** channel with **one post per war**, kept up to date by the Clan Hub's bot: the Fight Days (or save week) with what to spend each day, the vials plan (Donate all, Donate X or Hold all donations, with an optional leaders' note), and a pointer to #spending-order. Edited in place.
2. **The vials plan is required** whenever leaders save a war's plan (the forcing function).
3. **Leader prompts**: an unfinished plan is the first job on leaders' Home; at Monday 12:00 UTC the bot DMs each leader if the next war's plan is still unfinished; at Day 1 the post goes up anyway, with last week's vials plan carried over and marked "same as last week".
4. **Pings**: none by default. One @Turmoil role ping per saved change to the current war's plan between Day 1 00:00 UTC and the end of Day 5.
5. **Weekly vials mention**: on Mondays, one message in #reminders mentioning only members who donated no vials in the race that just ended.
6. **Routine bot posts move out of #turmoil-announcements**: the weekly resource reminder and leaders' reminders go to a new **#reminders** channel; snipe thank-yous go to #snipe-chat; monthly awards stay in #turmoil-announcements.

## Non-goals

- No change to the #spending-order forum posts, early spend tickets, votes or the vials screenshot upload.
- Leaders' notes are not translated in the app (Discord's translation bot handles the post).
- No new settings page; channel ids are code constants with environment overrides, like `SPENDING_CHANNEL_ID`.

## Anti-goals (a failure even if it technically works)

- Members pinged more than once for one change, for example once per tap.
- Any @everyone, @here or guest ping.
- A half-made plan going out as if final (for example days without vials while a leader is still choosing).
- A Discord failure losing a leader's plan, or failing silently: the plan always saves; leaders see that #war-plan wasn't updated, and the job retries.
- Publicly naming a member as a non-donor who was away, joined after the race started, or wasn't in a vials upload at all.

## Constraints

- Next.js 16.4.5 (read `node_modules/next/dist/docs/` before writing code), React 19, `pg` / PGlite, Zod 4.6.6. Tests with `node:test` via `tsx`, test-driven. Checks: `npm run typecheck`, `npm test`, `node scripts/i18n-keys.mjs`, `npm run test:browser` for page changes.
- Mobile-first, short pages. All interface text through translations (16 locales). Discord posts in English only. All clan times in UTC; Discord timestamps (`<t:UNIX:…>`) are fine.
- Vercel crons may start late within their hour (Hobby plan); nothing may depend on exact minutes.
- The bot posts with `DISCORD_BOT_TOKEN` (as for #spending-order and #snipe-chat). Leadership asked for no pings in #the-dictators-den.
- Ryan sees every Discord text before it goes live. The texts in Appendix A go live only after his yes; changing one later needs his yes again.

## Approaches considered

1. **The Clan Hub's bot keeps one post per war in a plain read-only text channel, edited in place (chosen).** Reuses the #spending-order pattern (bot token, stored message id, edit in place, cron catch-up). The newest plan is always at the bottom of the channel, where Discord opens.
2. A forum channel with one thread per war, like #spending-order. Rejected: members have to open a thread to see the plan, and the newest plan isn't visible at a glance.
3. Leaders keep posting by hand (Sapphire or the Hub's announcement tool). Rejected: that is today's problem.

## Design

### Data

- `clan_war_days` gains:
  - `vials TEXT` — `'donate_all'`, `'donate_amount'`, `'hold'` or NULL (not set). CHECK constraint.
  - `vials_amount INTEGER` — the X in "Donate X": vials each member donates this race, 1–100,000; required when `vials = 'donate_amount'`, NULL otherwise (CHECK). *(Claude's reading of Ryan's "specific amount specified by leadership": an amount per member.)*
  - `vials_note TEXT NOT NULL DEFAULT ''` — at most 200 characters, one line.
  - `vials_source TEXT NOT NULL DEFAULT 'leaders'` — `'leaders'` (saved by a leader), `'last_week'` (carried over from the previous war by the job) or `'default'` (nothing to carry, so the clan rule: Donate all).
- `WarPlan` gains `vials`, `vialsAmount`, `vialsNote`, `vialsSource`. `decided()` keeps its meaning (days or save week). A new `complete(plan)` is `decided(plan) && plan.vials !== null`.
- New table `war_plan_posts`: `war_week DATE PRIMARY KEY` (the Monday before Day 1), `channel_id`, `message_id`, `posted_at`, `updated_at`, and a hash of the last content sent, so an unchanged plan never edits or pings.
- Schema changes go in `SCHEMA_SQL` as `ALTER TABLE … ADD COLUMN IF NOT EXISTS` / `CREATE TABLE IF NOT EXISTS` (the schema version hash migrates on deploy).

### Saving the plan (War → This Week)

- For leaders, the Fight Days card becomes a small form, still one screen tall on a phone:
  - Day chips 1–5 and the Save week chip, as today, but tapping only changes the form.
  - **Vials: Donate all / Donate X / Hold all donations** (three chips, one must be picked). Picking Donate X shows a number box ("vials each"), which must hold a whole number from 1 to 100,000.
  - **Note** (optional, one line, 200 characters).
  - **Save plan** button, disabled until days or save week are picked *and* vials is picked. When the form matches what's saved, it shows as saved instead.
  - Between Day 1 00:00 UTC and the end of Day 5, the button reads **Save and notify members**, with the hint "Members get one ping in #war-plan."
- On Day 6 this war's plan is locked, as today. The next war's plan is set with the same form (the existing planner on Days 6–7, which keeps showing members' votes; picking a suggested pair fills the form).
- `PUT /api/war-days` takes `{ week, days, saveWeek, vials, vialsAmount, vialsNote }`; `vials` is required, and `vialsAmount` with Donate X. Saving sets `vials_source = 'leaders'`.
- After a save, the route runs `afterWarPlanChange()` (as today) and then syncs the #war-plan post for that week. A Discord failure never undoes the save: the response says whether #war-plan was updated, and the form shows "Saved. #war-plan will update shortly." when it wasn't.
- Members see the vials plan wherever the Fight Days show: War → This Week (a "Vials this week: Donate all" / "Donate 50 each" / "Hold all donations" line, with the note) and one line on Home's "Spend or hold?" card.
- Member-facing texts that say "check announcements before you spend" point to #war-plan instead.

### The #war-plan post

- Channel: `WAR_PLAN_CHANNEL_ID` constant (filled in once the channel exists), overridable with `DISCORD_WAR_PLAN_CHANNEL_ID`.
- One message per war. It is created the first time that war's plan is complete (a leader's save) or by the job at Day 1, whichever comes first. After that, every change edits the same message. Past wars (after Day 7) are never edited.
- If the stored message is gone (deleted by hand), the next sync posts a new one and stores its id.
- Content and layout: Appendix A (embed in the Hub's gold `0xe6bd59`, link button "Open the war plan" → `/war`). The post itself never pings (`allowed_mentions: { parse: [] }`).

### Change ping

- When a leader saves a change to the **current** war's plan from Day 1 00:00 UTC until Day 6 00:00 UTC, and the post's content actually changed: edit the post, then send one new message in #war-plan that replies to the post and mentions the Turmoil role (`clanRoleId()`, `allowed_mentions: { roles: [id] }`). Text: Appendix A.
- Only a change members must act on pings: the Fight Days (or save week) or the vials choice. A note-only edit, or a leader saving a carried-over plan unchanged (which only removes "same as last week"), updates the post silently. *(Claude's call.)*
- No ping for: saves before Day 1, the next war's plan, the job's own posting or carry-over, or a save that changes nothing.
- If Discord fails during such a save, the save stands and the ping is owed: `war_plan_posts` keeps a "ping owed" flag. The form says members haven't been pinged yet and offers **Try again**; the job also sends an owed ping at its next run, but only while that war is still on Days 1–5. The ping always shows the current plan, so a late one is still right. The same applies when the edit works but the ping fails. *(Claude's call.)*

### Leader prompts

- **Home**: the existing Fight Days job on the leaders' to-do card becomes "Set this war's plan" / "Set next war's plan" whenever the plan isn't complete, says what's missing (Fight Days, vials or both), and stays first.
- **DM**: in the Monday 12:00 UTC job, if the war starting the next day isn't complete, the bot DMs each active leader (role ADMIN). Text: Appendix A. A leader whose DMs are closed is logged and skipped; there's no fallback post.
- The Monday 10:00 UTC leadership reminder in #the-dictators-den asks for the war plan (Fight Days and vials) instead of only the Fight Days. Text: Appendix A. It stays silent.

### Start date

- Nothing is posted for a war that is already under way when this goes live. The first #war-plan post is for the first war whose Day 1 comes after go-live (Tue 8 Dec 2026 if it's live by then), and the first weekly vials mention is for the first race that had a Hub vials plan. A `WAR_PLAN_FROM` date constant, like `AUTO_STRIKES_FROM`; move it if go-live slips. *(Claude's call.)*

### Day 1 catch-up (the job)

- The daily job (00:05 and 12:05 UTC, with the #spending-order sync) also syncs #war-plan: from Day 1 to Day 5, if the current war has no vials plan, it copies the previous war's choice and amount (not its note) with `vials_source = 'last_week'`, or Donate all with `'default'` if the previous war had none. Then it makes sure the post exists and is current. Days not picked yet show as "not picked yet: hold".
- A later leader save replaces a carried plan (`'leaders'`).

### Weekly vials mention

- In the Monday 12:00 UTC job, for the race that just ended (Monday to Monday, the week before today):
  - Skip if that race's war plan said Hold all donations, or if this week's plan says Hold all donations. In Donate X weeks the mention still names only members with 0 vials, not those below X. *(Claude's call: a softer rule than Ryan approved would need his yes.)*
  - Use only an upload made on the race's last day (Sunday, Day 6, UTC). Each upload is a running total, so an earlier one would name members who donated after it. If the newest upload for that race is older, or there is none, skip that week. *(Claude's call.)*
  - So that a Sunday upload exists: the Day 6 leader to-do and the Sunday 10:00 UTC leadership reminder keep asking until that race has an upload made on Sunday (today they stop at any upload for the race). *(Claude's call.)*
  - Non-donors: active members, not away at any time during that race or now, who joined before the race started, and who are in the upload with 0 vials. Members missing from the upload are **not** named (a wrong public callout is worse than a missed one).
  - Post in #reminders by the bot, mentioning only those members (40 per message). Text: Appendix A.

### Hold weeks and vials scoring (Ryan: yes)

- Vials are 35% of the contribution ranking, and the monthly awards include Top Vial Donor. A race whose war plan said Hold all donations is left out of vials scoring: it doesn't count toward the vials part of the ranking (`ranking.ts`) or Top Vial Donor (`awards.ts`), the same way save weeks are left out of war points. In Hold weeks the Day 6 vials upload isn't asked for (leader to-do and Sunday reminder stay quiet about it).

### #reminders and other routine posts

- `REMINDERS_CHANNEL_ID` constant (filled in once the channel exists), overridable with `DISCORD_REMINDERS_CHANNEL_ID`.
- The weekly resource reminder, a leader's "remind everyone" post and the nudge's fallback mention post there with the bot instead of the webhook. Same texts as today.
- Snipe thank-yous post with the bot in #snipe-chat (`SNIPE_CHANNEL_ID`). Same text as today.
- Monthly awards keep using the webhook in #turmoil-announcements.

### Discord setup (done by Claude in Ryan's Discord app, with a heads-up first)

- Create #war-plan and #reminders under Clan Channels: members and guests can read, not send; the bot can send, embed links, read history and, in #war-plan only, mention roles.
- Fill in the two channel ids in code before merging.

## Left to the builder

Component and file structure, the content hash, how the form state is held, CSS, test layout and fakes, exact log messages, and splitting the work into tasks.

## Appendix A: Discord texts

Dates are UTC. `{hub}` is the Hub's address. Lines in [brackets] are notes, not text.

**Post, normal war** (embed title, then description):

```
⚔️ War plan · Tue 8 – Mon 14 Dec

🗓️ **Fight Days: Day 2 and Day 3**
• Day 2 (Wed 9 Dec): summon and merge mounts
• Day 3 (Thu 10 Dec): hammers, skills, eggs and pets
Spend only on Fight Days. Hold everything on other days.

🧪 **Vials: Donate all**
Put Clan Tech Vials first in clan missions and donate them all.
📝 Aim for 50 each this week.   [only when leaders wrote a note]

📋 Each Fight Day's spending order goes up in #spending-order the day before.   [channel mention]

The Turmoil Way
[button: Open the war plan → {hub}/war]
```

What to spend, per day: Day 1 "hammers and skill tickets", Day 2 "summon and merge mounts", Day 3 "hammers, skills, eggs and pets", Day 4 "summon and merge mounts", Day 5 "hammers, eggs and pets". Day lists read "Day 2", "Day 2 and Day 3", "Day 1, Day 2 and Day 4". The title spans Day 1 to Day 7 ("Tue 29 Dec – Mon 4 Jan" across months).

**Fight Days not picked yet** (replaces the Fight Days block; no #spending-order line):

```
🗓️ **Fight Days: not picked yet**
Hold your resources. This post updates when leadership picks the days.
```

**Save week** (title and first block; no #spending-order line):

```
🛡️ Save week · Tue 8 – Mon 14 Dec

Nobody spends this war. Forge upgrades, Hammers and Tech upgrades are still fine. Keep everything else for the next war.
```

**Vials: Donate X**:

```
🧪 **Vials: Donate 50 each**
Put Clan Tech Vials first in clan missions and donate 50 vials this week.
```

**Vials: Hold all donations**:

```
🧪 **Vials: Hold all donations**
Keep your vials this week. Don't donate them yet.
```

**Carried over**: the vials heading gets " (same as last week)", for example `🧪 **Vials: Donate all** (same as last week)`. A `'default'` plan shows no marker.

**Change ping** (a reply to the post):

```
🔔 @Turmoil The war plan changed. Fight Days: Day 2 and Day 4. Vials: Donate all. See the plan above.
```

[In a save week: "This war is now a save week." in place of the Fight Days. Fight Days not picked: "Fight Days: not picked yet."]

**DM to each leader** (Monday 12:00 UTC, only if the next war's plan isn't complete):

```
⚔️ This war's plan isn't set yet. Day 1 starts in 12 hours (Tuesday 00:00 UTC).
Please pick the Fight Days (or Save week) and the vials plan: {hub}/war
If nobody does, the vials plan stays the same as last week.
```

["in 12 hours" may be a Discord relative timestamp, since the job can start late.]

**Weekly vials mention** (#reminders, Mondays):

```
🧪 **Clan Tech Vials**
@Member1 @Member2
Sunday's screenshot showed no vials from you in last week's race. This week's plan is Donate all: please put Clan Tech Vials first in clan missions.
```

[In a Donate X week: "This week's plan is Donate 50 each: please put Clan Tech Vials first in clan missions." If this week's plan isn't set yet, the second sentence is "Please put Clan Tech Vials first in clan missions."]

**Leadership reminder** (Monday 10:00 UTC, #the-dictators-den, silent; replaces today's "Fight Days for the next war" block, the votes line stays):

```
🗓️ **War plan for the next war**: pick the Fight Days (or Save week) and the vials plan before Day 1 starts (Tuesday 00:00 UTC) → {hub}/war
Members voted for: Day 2 (5), Day 3 (4).
```

[The "Fight Days this war" block stays as it is: by then the vials plan has been carried over, so only the days can be missing.]

## Renaming "Clan days" to "Fight Days"

Ryan wants "Fight Days" wherever members or leaders read "Clan days" / "clan day(s)": every language file in `src/lib/i18n` (translated, not left in English), Discord texts the bot sends (#war-plan, #spending-order, reminders, leaders' to-dos and DMs) and guide text in the app. Code names, database tables (`clan_war_days`) and API routes keep their names.
