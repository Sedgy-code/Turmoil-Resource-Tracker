# Turmoil Clan Hub

A responsive, browser-based resource tracker for the Turmoil Forge Masters clan. Members sign in with Discord, keep a persistent resource bank, and plan clan events using combined inventory and war estimates. The dark interface works on phones, tablets, and desktops; no native app is required.

To host it for your clan, follow the [beginner hosting guide](HOSTING-GUIDE.md) for Vercel, Neon, and Discord. It includes Windows-friendly secret generation and the exact settings to enter.

## Features

- Discord-only authentication with a configurable server membership requirement and optional required role.
- Persistent personal resource banks with retained summoning costs, levels, extra summon percentages, and instant save confirmation.
- Sortable clan totals and contributions, roster freshness and capacity, fixed weekly history, CSV export, and copy-to-clipboard.
- Personal, clan, and member war calculators with selectable scoring activities and editable clan point rates.
- Admin-managed snipe plans with Yes/No responses, confirmed attendance, participant estimates, and immutable archived results.
- A current Clan Points balance in the top bar and a Reward Shop with weekly rewards and five equal-price tiers of badges, titles, name accents, and avatar frames.
- One combined Total eggs/pets quantity, with existing egg and pet rarity entries carried forward automatically.
- Weekly personal summoning costs, with whole-number skill and mount summon totals calculated per member.
- Six balanced dashboard cards with points for every inventory, eggshell totals, an overall estimate, and a hammer range of 2–5 points each.
- Admin tools to edit any member's entry, promote or demote admins, and deactivate or reactivate members.
- Turmoil server nicknames and server avatars, last updated timestamps, and the identity of the member who last edited an entry.
- Persistent PostgreSQL storage in production, with a durable local PGlite database for development.
- Clan branding inspired by the Turmoil crest: charcoal surfaces, gold controls, emerald accents, and responsive logo artwork.

The stack is Next.js 16, React 19, TypeScript, and PostgreSQL. Discord OAuth is implemented on the server with authorization-code exchange and encrypted, expiring state validation. Session tokens live in HTTP-only cookies; privileged operations are checked on the server. The OAuth requests also include S256 challenge parameters, but Discord's documented flow does not guarantee provider-enforced PKCE.

## Clan branding

The full crest is stored in `public/turmoil-crest.png` and is optimized for each screen by Next Image. A small copy (`public/turmoil-crest-mark.webp`) is used in navigation. `src/components/clan-brand.tsx` renders both logo variants.

The browser tab icon (`src/app/icon.png`), the iPhone home screen icon (`src/app/apple-icon.png`) and the Android home screen icons (`public/app-icons/`) are all made from the crest. `src/app/manifest.ts` lets members add the hub to their phone's home screen and open it full screen, like an app, with no browser bar; its name, colour and icon list live in `src/lib/app-shell.ts`.

The core palette is defined at the beginning of `src/app/globals.css`; clan-specific surfaces, controls, and responsive crest layouts are in `src/app/clan-theme.css`. Publishing design changes to the GitHub branch connected to Vercel triggers a new website deployment. Editing the downloaded Windows folder updates only the local copy.

`public/discord/` holds the pictures used by the Sapphire posts in the Discord server: the #about-us banners in `about-us/` and the guide channel pictures in `guides/`. The posts link straight to these files, so renaming or deleting one removes that picture from Discord. The #about-us banners are `welcome-v2.webp`, `rules-v2.webp` and `mods-v2.webp` (1092x364); the older `.png` versions stay until no post links to them. Discord keeps its own copy of a picture, so a changed banner gets a new file name rather than replacing the old file.

## Run locally

On Windows with Node.js 22 or newer installed, extract the source ZIP and double-click `START-TURMOIL.bat` in the project folder. The launcher installs dependencies on the first run, starts the development demo, and opens the default browser. Keep its window open while using the app. It uses a separate local demo database and preserves existing environment files. See `START-HERE.txt` for the short instructions.

Use Node.js 22 or 24 LTS and npm.

```bash
npm ci
cp .env.example .env.local
```

For a local preview without Discord credentials, set `DEMO_MODE=true` in `.env.local`, then run:

```bash
npm run dev
```

The development server uses port 3000. Demo mode uses sample members and a separate durable database at `.data/turmoil-demo`; it is available only during development. It automatically opens as the sample admin **Kael**, with no real Discord identity or membership validation. Signing out reloads the same demo identity while demo mode remains enabled. Turn demo mode off and configure the credentials below when testing real sign-in.

For real authentication, follow the Discord setup below, set `DEMO_MODE=false`, provide the OAuth settings and a strong `AUTH_SECRET`, then start the development server. Without a `DATABASE_URL`, development stores real application data in `.data/turmoil`. These directories are ignored by Git. Restarting the server retains local data.

## Discord setup

1. Open the [Discord Developer Portal](https://discord.com/developers/applications), create an application, and name it **Turmoil Resource Tracker**.
2. Open **OAuth2**, copy the Client ID, and generate or copy the Client Secret. Set `DISCORD_CLIENT_ID` and `DISCORD_CLIENT_SECRET` in your local or hosting environment. Keep the secret on the server.
3. Add the exact callback URL to the application's OAuth2 redirects:
   - Local development: `http://localhost:3000/api/auth/callback`
   - Vercel production: `https://your-project.vercel.app/api/auth/callback`
   - Custom domain: `https://tracker.your-domain.com/api/auth/callback`
4. Set `APP_URL` to the matching origin, without a trailing slash or callback path. The scheme, hostname, and port must match the registered redirect. For example, `APP_URL=https://tracker.your-domain.com`.
5. In Discord, enable **User Settings → Advanced → Developer Mode**. Right-click the Turmoil server and select **Copy Server ID**. Set that value as `DISCORD_GUILD_ID`.
6. If access should require a particular role, open **Server Settings → Roles**, copy the role's ID, and set `DISCORD_ROLE_ID`. Leave it empty to admit any member of the configured Turmoil server.
7. Sign in with a Discord account that belongs to the configured server and, if enabled, has the required role.

The app requests only `identify` and `guilds.members.read`. Discord server membership is always required; the role restriction is an additional check. No bot installation, privileged gateway intent, or Discord bot token is needed. The app stores the immutable Discord user ID and actual account username separately from the displayed clan profile, then creates its own application session. Sessions use a persistent, HTTP-only browser cookie lasting 180 days. A successful return visit renews the session and cookie for another 180 days. Existing unexpired sessions upgrade automatically; expired sessions need one new login. Signing out, administrator deactivation, Discord membership/role removal, or revoked Discord authorization ends access. Cookie clearing, private browsing, and switching between Discord's embedded browser and an external browser can require another login; persistence belongs to the same browser profile. Membership and the required role are checked at login and rechecked on requests after five minutes; Discord OAuth tokens refresh automatically. Application Admin/Member permissions are separate from Discord roles.

Names shown throughout the tracker prefer the member's **Turmoil server nickname**, then their global Discord display name, then their account username. Server-specific avatars take priority over global or default Discord avatars. Profiles refresh at sign-in and during the membership checks; sign out and back in to pick up a change immediately. Removing a server nickname or avatar restores the global fallback. Existing members adopt their server profiles as they next sign in or use the tracker; changing a name does not create a new member or affect resource history and permissions.

Register each actual callback you use. A changing Vercel preview domain needs its own registered redirect and matching `APP_URL`; use a stable staging domain for repeated OAuth testing.

## Initial admin and member access

For a deliberate initial admin, enable Discord Developer Mode, right-click that user's profile, choose **Copy User ID**, and set `INITIAL_ADMIN_DISCORD_ID` before the first login. Only that account is automatically assigned Admin. Other approved accounts can still log in as Members while waiting for the designated admin.

If `INITIAL_ADMIN_DISCORD_ID` is empty, the first approved Discord login becomes Admin. Initial assignment is protected by a database transaction and lock, so simultaneous first logins cannot both win that assignment.

Admins can promote more admins in **Manage Members**. The app prevents demoting or deactivating the last active admin. Deactivation preserves historical entries, blocks that member's tracker access, and excludes their resources from the active clan totals; reactivation restores access. Logging in again does not reactivate a disabled account.

## Environment variables

Copy [.env.example](.env.example) for local configuration. In production, enter values in the hosting provider's environment settings. Never commit secrets or expose these variables with a `NEXT_PUBLIC_` prefix.

| Variable | Purpose |
| --- | --- |
| `APP_URL` | Canonical application origin, such as `http://localhost:3000` or `https://tracker.example.com`. Used to build Discord redirects. |
| `AUTH_SECRET` | Required for real authentication. A random secret of at least 32 characters used to encrypt stored Discord OAuth tokens and pending OAuth state. |
| `DISCORD_CLIENT_ID` | OAuth application's Client ID. |
| `DISCORD_CLIENT_SECRET` | OAuth application's Client Secret. |
| `DISCORD_GUILD_ID` | Turmoil Discord server ID. `DISCORD_SERVER_ID` is accepted as an alternative name. |
| `DISCORD_ROLE_ID` | Optional required Discord role ID within that server. |
| `INITIAL_ADMIN_DISCORD_ID` | Optional Discord user ID that receives the initial Admin role. |
| `DATABASE_URL` | PostgreSQL connection URL for hosted deployments. Optional for development, which uses local PGlite when empty. |
| `DEMO_MODE` | Set to `true` only for the sample-data development preview. Set to `false` for real authentication and production. |
| `LOCAL_DATABASE_PATH` | Optional override for the local PGlite data directory; relative paths resolve from the project directory. |

Generate a local authentication secret with:

```bash
openssl rand -base64 48
```

Use a persistent secret across deployments. Rotating it invalidates encrypted Discord tokens, so existing users will need to sign in again. Production also requires HTTPS; secure session cookies are enabled there.

## Database and weekly data

Production uses a standard PostgreSQL connection and works with providers such as Neon, Supabase Postgres, or another managed PostgreSQL service. Provide the provider-supported connection URL and TLS settings; keep certificate verification enabled. Supabase's PostgreSQL connection URL is used directly—the app does not require a Supabase browser key or Supabase Auth.

Connections left unused for 10 seconds are closed, and every connection is renewed after 5 minutes. If a connection drops (the database restarting, the network, or the server waking from a pause), the app tries once more on a new connection, but only when that can't save a change twice: when the connection failed before the query was sent, or when the query only reads. Opening the Hub in the browser also tries once more, a second later, before it shows the "Couldn't connect" screen.

For manual database initialization, run the idempotent migration:

```bash
npm run db:migrate
```

Database initialization also runs on first application access. Migrations create the application's tables and constraints, add profile columns to existing member tables, and add weekly summoning costs to existing resource entries without resetting data. The configured PostgreSQL role needs permission to create and alter these tables and indexes because initialization also runs at application startup. The migration uses the same database configuration as the app.

The original core tables are:

| Table | Stored data |
| --- | --- |
| `app_members` | Unique Discord user ID, raw account username, displayed clan name/avatar, global name/avatar fallbacks, Admin/Member role, active status, join time, and most recent resource update time. |
| `resource_entries` | One entry per member and week, resource quantities in `resources` JSONB, personal skill/mount costs in `summoning_costs` JSONB, optional notes, last update time, and the member who last edited it. |
| `auth_sessions` | Session-token hashes, member association, expiration, encrypted Discord OAuth tokens, and membership-check timestamps. |

Additional tables store live banks, append-only bank/profile histories, weekly and manual snapshots, clan settings, snipe plans/responses/confirmed attendance, and virtual Clan Point balances/ownership/weekly earnings. Migrations preserve original submissions, purchases and balances, and retain stable activation dates for live history and chance estimates.

Resource banks remain active across weeks until members update them. Weekly history and rewards use **Monday at 00:00 UTC** boundaries (10am AEST / 11am AEDT in Sydney), labelled by the Monday's `YYYY-MM-DD` date. Each entry contains Skill Tickets, **Total eggs/pets**, **Eggshells total**, Mount Keys, Mounts to Merge, and Hammers. Total eggs/pets combines all eggs and pets; old rarity counts are added together when read, and an explicit combined value, including zero, takes precedence. Old records without eggshells read as zero without rewriting the stored history. Resource quantities must be entered as nonnegative whole numbers. Blank or invalid required fields block saving; an entered zero is valid. Notes remain optional.

Members can edit only their own entries; admins can edit any active member's entry. The database preserves historical weeks. Clan totals sum active members' saved quantities for the selected week, and members with no submission contribute zero. Export and clipboard actions apply to the currently selected week.

Open **My Resources**, complete all quantities, levels and extra summon chances, and select **Save resources**. **Cost of summoning 5 skills** must be **150–200 inclusive**, with up to **one decimal place**, such as **175.5**. **Cost per mount summon** must be **37.5–50 inclusive** and accepts decimals. Both costs are required and cannot be zero. Enter **Extra mount chance %** and **Extra pet summon %**, including an explicit zero when there is no bonus. Percentages accept up to two decimals and values up to 1,000% to support multiple extra summons. Existing historical values remain read-only, including legacy missing costs and manual action counts.

The Skill Tickets and Mount Keys cards include **Total skill summons** and **Total mount summons**. Calculate whole summons per member before adding them: `floor(skillTickets × 5 / fiveSkillsCost)` and `floor(mountKeys / mountCost)`. Spare resources cannot be pooled between members. For example, 122,000 tickets at a five-skill cost of 160 estimates 3,812 skill summons. The legacy weekly API retains its previous aggregate rounding for compatibility. Contributions, CSV, and clipboard export include all six inventory quantities; eggshells share the Eggs/Pets dashboard card.

A legacy zero or missing cost contributes zero summons for that resource, while the member's saved tickets and keys still count in the inventory totals. Each affected card shows how many members have positive inventory but a missing cost, so the clan knows its summon count is incomplete. Members with zero corresponding inventory or no saved entry do not trigger that notice. Submissions from older clients that omit the entire `summoningCosts` field preserve an entry's stored costs; a supplied cost object must include both numeric fields and meet the current ranges and precision rules.

Every inventory card shows **Potential clan war points** using saved clan rates. Mount Keys includes mount summons and expected bonus mount merges; Eggs/Pets includes existing merges and expected extra pet merges. Existing mounts remain separate. Hammers shows its minimum and maximum estimate. A sixth card adds all seven scoring activities once and matches the clan war calculator. Cards form three columns on desktop, two on tablets, and one on phones. Missing saved costs or bonus chances are flagged as incomplete estimates.

Hover, focus, or tap an incomplete-estimate warning to see the affected members and their missing fields. The contribution table highlights the same members in amber with a **Missing data** badge; members with no saved bank are shown separately. Missing costs or chances are only flagged when they affect saved positive inventory, and historical manual estimates retain their original requirements.

Current bank values, costs, levels, and bonus percentages carry forward automatically. Historical bank views are read-only and retain their original calculation model. Weekly History compares clan or individual values and movement between captures. Completed-week snapshots are captured automatically on application access and before bank/roster writes; delayed access replays the immutable version ledger at each missed Monday cutoff. Manual snapshots have separate IDs and never suppress the completed-week capture. Archived rosters and totals survive later edits or deactivation. These application snapshots do not replace provider database backups.

## Planning and rewards

Leadership can set the registered-member capacity and scoring rates. Rates are the game's base points before any tech, from the official Clan War Day Actions table: 125 per skill summon, 600 per mount summon or merge, 1,250 per egg/pet merge action, and a 1–3 range per hammer. Clan tech levels saved on the Clan Tech page are added in the background: each "War Points From …" and "Clan War Day …" level adds 4%, and the two are added together (with both maxed, 125 becomes 225). Members only see the points with clan tech included. Members enter their Forge level (1–50) on My Resources, and it's needed to save: their hammers score the official forging odds for that level (1 point a forge for Primitive to Early-Modern, 2 for Modern to Interstellar, 3 from Multiverse on, so always 3 from level 30). Older saves without one use the general hammer range. New mount merges use `whole mount summons × extraMountChancePercent / 100`. Existing egg/pet merges use `eggsPetsTotal`, assuming the clan will ascend and merge all of them when needed. Extra pet summon-then-merge actions use `eggshellsTotal / 100 × extraPetSummonPercent / 100`. Calculate each member's chance separately, retain fractional expected actions, and round points once per clan activity. Rates remain editable by leaders.

**Spending order posts.** With the daily post switched on (Spending Order page, leader panel), each clan day gets its own post in the #📋-spending-order forum: it goes up by itself the day before, updates with the order as it stands when the day starts (00:00 UTC), and closes when the day ends. To give members more notice, a leader can post any of the war's clan days still to come earlier with **Post Day … now**, one day at a time (the preview shows the next day not yet posted). Posts show names only; nobody is pinged.

**Save weeks.** When leadership expects to lose a war, an admin taps **Save week** next to the clan days on War → This Week (or **Make it a save week** in the next war's planner). A save week has no clan days: Home, the War page and the Spending Order tell members not to spend (Forge upgrades, Hammers and Tech upgrades are still fine) and to keep updating their resources; the vote for the next war's days closes; and the leader to-do and reminder treat the war as decided. In #📋-spending-order it gets one post in place of the clan day posts ("🛡️ Save week – don't spend this war"), which goes up by itself the day before the war (a leader can post it sooner) and closes when Day 5 ends; any clan day posts already up close when the save week is picked. Save-week wars don't count for war points in the contribution ranking, the hoarding watch's "not spending in wars" or the monthly war points award, so members who save as asked aren't marked down.

**Early spend requests.** On a clan day with a snipe planned, a member who can't make the snipe can ask to spend that line early, on the Spending Order page or with the Ask to spend early button on that day's Discord post. Only the top 20 in the line who have enough to ascend can ask, and only after picking a time zone role in #⏲️-pick-your-timezone. If the snipe falls between 11 pm and 7 am for them (judged from their role), no reason is needed; otherwise they must say why. Any leader approves or declines, in the Hub or in Discord. Each request opens a ticket: a private chat (thread) in #⏰-early-spend-tickets that only the member who asked and the leaders are in, so leaders can ask questions before deciding. Its first message has Approve and Decline for leaders and Cancel for the member, and its name shows ⏳ / ✅ / ✖️ / ↩️. The member is mentioned when it opens and on each decision; nobody else is pinged. Tickets close when their clan day ends, and the Hub links to the chat. Approved members are marked ⏰ in the order. Leaders switch the Discord part (the green Ask button and the tickets) on in the Spending Order's leader panel. The channel: members can view it and send messages in threads but not post or make threads; the bot's role needs View, Send Messages, Send Messages in Threads, Create Private Threads, Manage Threads, Embed Links and Read Message History there.

**Builds.** Builds (`/builds`) is in the side menu on computers and, on phones, a tab under **Me** next to Me and the Reward Shop, so every member can reach it (leaders also have it in the ☰ menu). It shows the strongest Forge Master builds of the moment, one card per goal (Arena & PvP, Main Quest, melee damage, ranged damage, healing), with what the top builds have in common. They come from the Preset Builds of [1vcian’s Forge Master site](https://1vcian.me/fm/#/presets), an open-source (MIT) fight simulator that tries the builds the game allows at maximum level: a daily job (`GET /api/cron/builds`) reads its newest builds file from [github.com/1vcian/fm](https://github.com/1vcian/fm) and keeps one boiled-down snapshot per game update, so older builds stay in an archive. Skill, pet, mount and stat names come from the game’s own localisation file, in the member’s language where the game has one. Leaders can press Check now, add links to other guides, and switch on the Discord builds thread: a message in #🛡️-build-guide (`DISCORD_BUILDS_CHANNEL_ID` overrides it) with a thread that gets the new builds after each game update, the older ones greyed out above. It is off until a leader switches it on.

**Contribution ranking.** Leadership → Ranking scores each member out of 100 from war points (35%), vials donated (35%) and weekly Clan Hub updates (30%), minus 5 for each strike leaders have given (up to 15) and 40 for never signing in. Snipes and spending on clan days are not scored: not everyone can make snipes (time zones, other commitments), and the daily war screenshots are no longer kept, so leadership gets no daily screenshot reminders either. Everything counts only from when each member joined (their Discord join date): war and vial records from before they joined are left out unless they scored in them, and weekly updates are weeks saved out of their own weeks in the clan, compared with everyone else's. Time in the clan neither raises nor lowers the score. Members in their first two weeks, or without a full war since joining, are listed under **Settling in** and are not scored, ranked or listed as low contributors.

**Automatic strikes.** From the war of 30 November 2026, a job runs every Wednesday at 00:05 UTC, just after War Day 1 ends (`/api/cron/auto-strikes`). Every active member still shown as not saved on the Status board gets one strike. Members on holiday are skipped. A member gets at most one automatic strike per war, even if a leader removes it. The bot sends each of them a private message and posts one silent, ping-free list in the leadership channel. The Monday reminder warns about it. Automatic strikes show as given by "Clan Hub (automatic)" and cost ranking points like any other strike.

Snipe plans use local browser date/time converted to a stored UTC instant. Only administrators create, edit, or archive plans. Members answer Yes, Maybe or No; unanswered members stay distinct. Maybe isn't counted as coming (or in the points estimate) and missing the snipe isn't held against them, but it opens #snipe-chat like Yes, and when leaders assemble the snipers, Maybes are pinged on a line of their own. Only Yes participants contribute to an open plan's points. Responses close at the event start; admins can then confirm actual attendance, including members who did not RSVP. Archiving freezes participants, responses, confirmed attendance identities, and estimates.

Saving complete information in your own bank earns **20 Clan Points once per clan week**, even if quantities are unchanged. Incomplete information cannot be saved or earn points; zeros are valid and notes are optional. An admin-confirmed attendance record for a snipe that starts in the current clan week earns **10 additional points once that week**, across all snipes. A Yes response alone earns nothing. Admin edits to another member's bank earn no resource reward. Historical attendance can be recorded but cannot generate a current-week reward. Weekly awards and purchases are transactional and cannot duplicate rewards, overspend, or charge twice.

The **Reward Shop** at `/reward-shop` offers one badge, title, name accent and avatar frame at each price: **10, 25, 50, 75 and 100 Clan Points per item**. Each item is purchased separately; members can equip one of each category together. Original badges and earlier purchases remain available. `/dew-store` redirects to the Reward Shop. Cosmetics preserve Discord names and avatars while adding catalog-controlled decorations. Existing balances, ownership and daily earning history remain intact.

The top bar shows the signed-in member's current **Clan Points**, including while viewing historical banks or editing another member. It links to the Reward Shop, updates immediately after earning or spending points, and refreshes on focus and every 30 seconds while visible. Loading or unavailable balances use a placeholder rather than an assumed zero.

An optional scheduler can call `GET /api/cron/snapshots` with `Authorization: Bearer <CRON_SECRET>`. Set `CRON_SECRET` securely on the hosting provider before using that endpoint. It rejects all calls when the secret is absent. Scheduling is optional: the automatic cutoff replay described above operates without it.

## Deploy to Vercel

1. Create a managed PostgreSQL database and copy its supported connection URL. A connection pooler is recommended for serverless deployments; follow the provider's connection and TLS guidance.
2. Import this repository into Vercel. Use the **Next.js** preset, Node.js 22 or 24, `npm ci` for installation, and `npm run build` for the build.
3. Add the production environment variables from the table above. Set `DATABASE_URL`, a strong `AUTH_SECRET`, the Discord client/server settings, and `DEMO_MODE=false`. Set the optional role and initial-admin IDs as appropriate.
4. Choose the production hostname and set `APP_URL` to its HTTPS origin. Add the corresponding full `/api/auth/callback` URL to the Discord application. Repeat these settings if you add a custom domain.
5. The app initializes its tables automatically on first database access. For optional manual initialization, run `npm run db:migrate` from a trusted environment with the same database configuration. Protect connection credentials; do not paste them into source code or build commands.
6. Deploy. Open the application in a browser and log in as the designated initial admin, or let the first approved member establish the Admin account when no ID is designated.
7. Verify that a second clan member can save their resource bank and that the dashboard shows its quantities. Verify that a Discord account outside the configured server is denied.

Local PGlite data is not a production database: Vercel filesystems are temporary and separate across instances. Set `DATABASE_URL` for hosted deployment. Demo mode is rejected in production. The application requires the Node.js runtime for its database driver; do not configure these server routes as Edge functions.

For another Node.js host, use the same environment variables, migrate the hosted database, then run `npm run build` and `npm run start`. Configure the host's HTTPS proxy and public origin to match `APP_URL`.

## Development checks

```bash
npm run typecheck
npm test
npm run build
```

`npm run dev` starts the development server. `npm run start` serves a production build. `npm run db:migrate` initializes the configured database. Real Discord login requires an OAuth application and an authorized Discord account; local demo checks do not substitute for that integration check.

The browser suite covers desktop/mobile layouts, persistent banks and planning counts, numeric ranges, whole per-member summon estimates, CSV export, sortable rosters, legacy-client compatibility, Monday rollover, frozen snapshots, snipe attendance/archive, virtual Clan Point purchases, and admin permissions. Start the demo server in one terminal:

```bash
DEMO_MODE=true npm run dev
```

In a second terminal, run:

```bash
npm run test:browser
```

These workflows run only against demo mode, ensure the required sample entries have valid prices, and restore the resource values, valid costs, and member settings changed during each test. For an isolated test database, also set `LOCAL_DATABASE_PATH=.data/turmoil-browser-tests` when starting the server. The suite uses `/usr/bin/chromium` if present (except on GitHub, where it uses Playwright's own Chromium). Set `CHROMIUM_PATH` to another system Chromium executable, or install Playwright's browser with `npx playwright install chromium`. The default test origin is `http://localhost:3000`; set `PLAYWRIGHT_BASE_URL` and the matching server `APP_URL` if using another origin.

## Troubleshooting

- **Discord rejects the redirect:** check the complete redirect in the Developer Portal against `APP_URL` plus `/api/auth/callback`, including protocol and port.
- **Membership or role denied:** confirm the copied server ID, confirm the account belongs to that server, and check the required role ID if configured.
- **Missing configuration:** use demo mode only for local previews, or supply the OAuth variables and `AUTH_SECRET` for real sign-in. Production needs a hosted `DATABASE_URL`.
- **No admin access:** sign in as the configured `INITIAL_ADMIN_DISCORD_ID`, or ask an existing active admin to promote your account. Changing the configured ID does not demote existing admins.
- **Database connection fails:** confirm the connection URL, provider allowlist, TLS configuration, and database permissions. Use the hosting provider's supported connection format. The server log names what failed without the database's own words, for example `Tracker request failed: database connection lost (57P01)`.
- **A member cannot regain access:** an admin must reactivate deactivated members; Discord sign-in does not override deactivation.

Keep database backups and protect the Discord application secret, authentication secret, and database credentials. Restore local development data from `.data` when moving a development workspace; managed production databases should use their provider's backup facilities.
