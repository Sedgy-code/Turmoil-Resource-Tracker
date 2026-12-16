export const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS app_members (
  id TEXT PRIMARY KEY,
  discord_id TEXT NOT NULL UNIQUE,
  username TEXT NOT NULL,
  display_name TEXT,
  global_display_name TEXT,
  avatar_url TEXT,
  global_avatar_url TEXT,
  role TEXT NOT NULL DEFAULT 'MEMBER' CHECK (role IN ('ADMIN', 'MEMBER')),
  active BOOLEAN NOT NULL DEFAULT TRUE,
  last_updated_at TIMESTAMPTZ,
  joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE app_members ADD COLUMN IF NOT EXISTS display_name TEXT;
ALTER TABLE app_members ADD COLUMN IF NOT EXISTS global_display_name TEXT;
ALTER TABLE app_members ADD COLUMN IF NOT EXISTS global_avatar_url TEXT;
CREATE TABLE IF NOT EXISTS resource_entries (
  id TEXT PRIMARY KEY,
  member_id TEXT NOT NULL REFERENCES app_members(id),
  week_start DATE NOT NULL CHECK (EXTRACT(ISODOW FROM week_start) = 1),
  resources JSONB NOT NULL DEFAULT '{}'::jsonb,
  summoning_costs JSONB NOT NULL DEFAULT '{}'::jsonb,
  notes TEXT NOT NULL DEFAULT '' CHECK (LENGTH(notes) <= 2000),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by TEXT NOT NULL REFERENCES app_members(id),
  UNIQUE (member_id, week_start)
);
ALTER TABLE resource_entries ADD COLUMN IF NOT EXISTS summoning_costs JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE resource_entries ADD COLUMN IF NOT EXISTS planning_details JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE app_members ADD COLUMN IF NOT EXISTS badge TEXT;
ALTER TABLE app_members ADD COLUMN IF NOT EXISTS cosmetic_title TEXT;
ALTER TABLE app_members ADD COLUMN IF NOT EXISTS cosmetic_accent TEXT;
ALTER TABLE app_members ADD COLUMN IF NOT EXISTS cosmetic_frame TEXT;
CREATE INDEX IF NOT EXISTS entries_week_idx ON resource_entries(week_start);
CREATE TABLE IF NOT EXISTS auth_sessions (
  token_hash TEXT PRIMARY KEY,
  member_id TEXT NOT NULL REFERENCES app_members(id),
  encrypted_access_token TEXT NOT NULL,
  encrypted_refresh_token TEXT NOT NULL,
  oauth_expires_at TIMESTAMPTZ NOT NULL,
  membership_checked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS sessions_expiry_idx ON auth_sessions(expires_at);
CREATE TABLE IF NOT EXISTS member_banks (
  member_id TEXT PRIMARY KEY REFERENCES app_members(id),
  resources JSONB NOT NULL DEFAULT '{}'::jsonb,
  summoning_costs JSONB NOT NULL DEFAULT '{}'::jsonb,
  planning_details JSONB NOT NULL DEFAULT '{}'::jsonb,
  notes TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by TEXT NOT NULL REFERENCES app_members(id)
);
INSERT INTO member_banks (member_id, resources, summoning_costs, planning_details, notes, updated_at, updated_by)
SELECT DISTINCT ON (member_id) member_id, resources, summoning_costs, planning_details, notes, updated_at, updated_by
FROM resource_entries ORDER BY member_id, week_start DESC, updated_at DESC
ON CONFLICT (member_id) DO NOTHING;
CREATE TABLE IF NOT EXISTS bank_versions (
  id TEXT PRIMARY KEY,
  member_id TEXT NOT NULL REFERENCES app_members(id),
  resources JSONB NOT NULL,
  summoning_costs JSONB NOT NULL,
  planning_details JSONB NOT NULL DEFAULT '{}'::jsonb,
  notes TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL,
  updated_by TEXT NOT NULL REFERENCES app_members(id)
);
CREATE INDEX IF NOT EXISTS bank_versions_cutoff_idx ON bank_versions(member_id, updated_at DESC);
INSERT INTO bank_versions (id, member_id, resources, summoning_costs, planning_details, notes, updated_at, updated_by)
SELECT 'initial:' || b.member_id, b.member_id, b.resources, b.summoning_costs, b.planning_details, b.notes, b.updated_at, b.updated_by
FROM member_banks b WHERE NOT EXISTS (SELECT 1 FROM bank_versions v WHERE v.member_id = b.member_id)
ON CONFLICT (id) DO NOTHING;
CREATE TABLE IF NOT EXISTS member_status_events (
  id TEXT PRIMARY KEY,
  member_id TEXT NOT NULL REFERENCES app_members(id),
  active BOOLEAN NOT NULL,
  role TEXT NOT NULL,
  username TEXT NOT NULL,
  avatar_url TEXT,
  changed_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS member_status_cutoff_idx ON member_status_events(member_id, changed_at DESC);
INSERT INTO member_status_events (id,member_id,active,role,username,avatar_url,changed_at)
SELECT 'initial:' || m.id,m.id,m.active,m.role,COALESCE(NULLIF(m.display_name,''),m.username),m.avatar_url,m.joined_at
FROM app_members m WHERE NOT EXISTS (SELECT 1 FROM member_status_events e WHERE e.member_id=m.id)
ON CONFLICT (id) DO NOTHING;
CREATE TABLE IF NOT EXISTS bank_snapshots (
  week_start DATE PRIMARY KEY,
  captured_at TIMESTAMPTZ NOT NULL,
  automatic BOOLEAN NOT NULL DEFAULT TRUE,
  members JSONB NOT NULL,
  entries JSONB NOT NULL,
  totals JSONB NOT NULL
);
CREATE TABLE IF NOT EXISTS bank_history_state (
  id TEXT PRIMARY KEY,
  started_at TIMESTAMPTZ NOT NULL
);
INSERT INTO bank_history_state(id,started_at) VALUES('live-banks',clock_timestamp()) ON CONFLICT(id) DO NOTHING;
INSERT INTO bank_history_state(id,started_at) VALUES('chance-war-estimates',clock_timestamp()) ON CONFLICT(id) DO NOTHING;
CREATE TABLE IF NOT EXISTS clan_settings (
  id TEXT PRIMARY KEY,
  capacity INTEGER NOT NULL DEFAULT 50 CHECK (capacity BETWEEN 1 AND 1000),
  war_rates JSONB NOT NULL DEFAULT '{}'::jsonb
);
-- Point rates are now the base points from the game, before tech. Clan tech is added in code.
-- The older war_rates column held points with clan tech already in, so it is no longer read.
ALTER TABLE clan_settings ADD COLUMN IF NOT EXISTS war_base_rates JSONB;
CREATE TABLE IF NOT EXISTS bank_manual_snapshots (
  id TEXT PRIMARY KEY,
  week_start DATE NOT NULL,
  captured_at TIMESTAMPTZ NOT NULL,
  members JSONB NOT NULL,
  entries JSONB NOT NULL,
  totals JSONB NOT NULL
);
CREATE TABLE IF NOT EXISTS snipe_plans (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  starts_at TIMESTAMPTZ NOT NULL,
  activities JSONB NOT NULL,
  archived BOOLEAN NOT NULL DEFAULT FALSE,
  created_by TEXT NOT NULL REFERENCES app_members(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  archived_result JSONB
);
CREATE TABLE IF NOT EXISTS snipe_responses (
  snipe_id TEXT NOT NULL REFERENCES snipe_plans(id),
  member_id TEXT NOT NULL REFERENCES app_members(id),
  answer TEXT NOT NULL CHECK (answer IN ('yes','no')),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (snipe_id, member_id)
);
CREATE TABLE IF NOT EXISTS snipe_attendance (
  snipe_id TEXT NOT NULL REFERENCES snipe_plans(id),
  member_id TEXT NOT NULL REFERENCES app_members(id),
  confirmed_by TEXT NOT NULL REFERENCES app_members(id),
  confirmed_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (snipe_id, member_id)
);
CREATE TABLE IF NOT EXISTS dew_balances (
  member_id TEXT PRIMARY KEY REFERENCES app_members(id),
  balance INTEGER NOT NULL DEFAULT 0 CHECK (balance >= 0)
);
CREATE TABLE IF NOT EXISTS dew_earnings (
  member_id TEXT NOT NULL REFERENCES app_members(id),
  earned_on DATE NOT NULL,
  PRIMARY KEY (member_id, earned_on)
);
CREATE TABLE IF NOT EXISTS dew_weekly_earnings (
  member_id TEXT NOT NULL REFERENCES app_members(id),
  week_start DATE NOT NULL CHECK (EXTRACT(ISODOW FROM week_start) = 1),
  reason TEXT NOT NULL CHECK (reason IN ('resources', 'snipe')),
  amount INTEGER NOT NULL CHECK ((reason = 'resources' AND amount = 20) OR (reason = 'snipe' AND amount = 10)),
  earned_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (member_id, week_start, reason)
);
CREATE TABLE IF NOT EXISTS dew_owned (
  member_id TEXT NOT NULL REFERENCES app_members(id),
  item_id TEXT NOT NULL,
  purchased_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (member_id, item_id)
);
CREATE TABLE IF NOT EXISTS member_admin_notes (
  member_id TEXT PRIMARY KEY REFERENCES app_members(id),
  note TEXT NOT NULL DEFAULT '' CHECK (LENGTH(note) <= 1000),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by TEXT NOT NULL REFERENCES app_members(id)
);
CREATE TABLE IF NOT EXISTS war_results (
  id TEXT PRIMARY KEY,
  week_start DATE NOT NULL CHECK (EXTRACT(ISODOW FROM week_start) = 1),
  label TEXT NOT NULL DEFAULT '' CHECK (LENGTH(label) <= 120),
  clan_total BIGINT CHECK (clan_total IS NULL OR clan_total >= 0),
  created_by TEXT NOT NULL REFERENCES app_members(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS war_results_week_idx ON war_results(week_start DESC);
CREATE TABLE IF NOT EXISTS war_result_points (
  result_id TEXT NOT NULL REFERENCES war_results(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  game_name TEXT NOT NULL CHECK (LENGTH(game_name) <= 80),
  member_id TEXT REFERENCES app_members(id),
  points BIGINT NOT NULL CHECK (points >= 0),
  PRIMARY KEY (result_id, position)
);
CREATE TABLE IF NOT EXISTS war_result_images (
  id TEXT PRIMARY KEY,
  result_id TEXT NOT NULL REFERENCES war_results(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  mime TEXT NOT NULL CHECK (mime IN ('image/jpeg','image/png','image/webp')),
  data TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS member_game_names (
  game_name_key TEXT PRIMARY KEY,
  member_id TEXT NOT NULL REFERENCES app_members(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS member_auto_removals (
  member_id TEXT PRIMARY KEY REFERENCES app_members(id),
  removed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE war_results ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'war';
ALTER TABLE war_results ADD COLUMN IF NOT EXISTS war_day SMALLINT CHECK (war_day IS NULL OR war_day BETWEEN 1 AND 7);
CREATE TABLE IF NOT EXISTS clan_war_days (
  war_week DATE PRIMARY KEY CHECK (EXTRACT(ISODOW FROM war_week) = 1),
  days TEXT NOT NULL DEFAULT '' CHECK (days ~ '^([1-5](,[1-5])*)?$'),
  updated_by TEXT REFERENCES app_members(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
-- A save week: leadership expects to lose that war, so nobody spends and there are no clan days.
ALTER TABLE clan_war_days ADD COLUMN IF NOT EXISTS save_week BOOLEAN NOT NULL DEFAULT FALSE;
-- The war's vials plan (Donate all, Donate X each, or Hold all donations), with the leaders' note.
ALTER TABLE clan_war_days ADD COLUMN IF NOT EXISTS vials TEXT CHECK (vials IS NULL OR vials IN ('donate_all', 'donate_amount', 'hold'));
ALTER TABLE clan_war_days ADD COLUMN IF NOT EXISTS vials_amount INTEGER CHECK (vials_amount IS NULL OR vials_amount BETWEEN 1 AND 100000);
ALTER TABLE clan_war_days ADD COLUMN IF NOT EXISTS vials_note TEXT NOT NULL DEFAULT '' CHECK (LENGTH(vials_note) <= 200);
-- 'leaders' (a leader saved it), 'last_week' (carried over by the job) or 'default' (nothing to carry: Donate all).
ALTER TABLE clan_war_days ADD COLUMN IF NOT EXISTS vials_source TEXT NOT NULL DEFAULT 'leaders' CHECK (vials_source IN ('leaders', 'last_week', 'default'));
-- Possible snipe days: days that aren't Fight Days where leadership may call a snipe (members hold unless they join it).
ALTER TABLE clan_war_days ADD COLUMN IF NOT EXISTS snipe_days TEXT NOT NULL DEFAULT '' CHECK (snipe_days ~ '^([1-5](,[1-5])*)?$');
-- The one #war-plan post per war, edited in place. content_hash: what was last sent, so an unchanged plan never edits or pings.
-- ping_owed: a change members must hear about whose ping didn't go out yet. claimed_at: a run is posting it right now.
CREATE TABLE IF NOT EXISTS war_plan_posts (
  war_week DATE PRIMARY KEY CHECK (EXTRACT(ISODOW FROM war_week) = 1),
  channel_id TEXT NOT NULL DEFAULT '',
  message_id TEXT NOT NULL DEFAULT '',
  content_hash TEXT NOT NULL DEFAULT '',
  ping_owed BOOLEAN NOT NULL DEFAULT FALSE,
  claimed_at TIMESTAMPTZ,
  posted_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ
);
CREATE TABLE IF NOT EXISTS hoarding_rules (
  id TEXT PRIMARY KEY,
  large_multiple NUMERIC NOT NULL CHECK (large_multiple >= 1 AND large_multiple <= 20),
  spend_percent NUMERIC NOT NULL CHECK (spend_percent >= 0 AND spend_percent <= 100),
  wars INTEGER NOT NULL CHECK (wars BETWEEN 1 AND 10)
);
ALTER TABLE app_members ADD COLUMN IF NOT EXISTS never_signed_in BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE app_members ADD COLUMN IF NOT EXISTS holiday_until DATE;
CREATE TABLE IF NOT EXISTS member_strikes (
  id TEXT PRIMARY KEY,
  member_id TEXT NOT NULL REFERENCES app_members(id),
  reason TEXT NOT NULL DEFAULT '' CHECK (LENGTH(reason) <= 300),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by TEXT NOT NULL REFERENCES app_members(id),
  removed_at TIMESTAMPTZ,
  removed_by TEXT REFERENCES app_members(id)
);
CREATE INDEX IF NOT EXISTS member_strikes_member_idx ON member_strikes(member_id);
ALTER TABLE member_strikes ALTER COLUMN created_by DROP NOT NULL;
ALTER TABLE member_strikes ADD COLUMN IF NOT EXISTS auto_week DATE;
CREATE UNIQUE INDEX IF NOT EXISTS member_strikes_auto_week_idx ON member_strikes (member_id, auto_week) WHERE auto_week IS NOT NULL;
CREATE TABLE IF NOT EXISTS member_events (
  id TEXT PRIMARY KEY,
  member_id TEXT NOT NULL REFERENCES app_members(id),
  kind TEXT NOT NULL CHECK (LENGTH(kind) <= 40),
  detail TEXT NOT NULL DEFAULT '' CHECK (LENGTH(detail) <= 300),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by TEXT REFERENCES app_members(id)
);
CREATE INDEX IF NOT EXISTS member_events_member_idx ON member_events(member_id, created_at DESC);
CREATE TABLE IF NOT EXISTS clan_tech_levels (
  node_key TEXT PRIMARY KEY CHECK (LENGTH(node_key) <= 60),
  level INTEGER NOT NULL CHECK (level BETWEEN 0 AND 100),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by TEXT REFERENCES app_members(id)
);
CREATE TABLE IF NOT EXISTS monthly_awards (
  month TEXT NOT NULL CHECK (month ~ '^[0-9]{4}-[0-9]{2}$'),
  award TEXT NOT NULL CHECK (LENGTH(award) <= 30),
  member_id TEXT NOT NULL REFERENCES app_members(id),
  value BIGINT NOT NULL DEFAULT 0,
  PRIMARY KEY (month, award, member_id)
);
CREATE TABLE IF NOT EXISTS discord_applications (
  id TEXT PRIMARY KEY,
  discord_id TEXT NOT NULL CHECK (LENGTH(discord_id) <= 30),
  discord_name TEXT NOT NULL DEFAULT '' CHECK (LENGTH(discord_name) <= 100),
  game_name TEXT NOT NULL CHECK (LENGTH(game_name) BETWEEN 1 AND 40),
  power TEXT NOT NULL DEFAULT '' CHECK (LENGTH(power) <= 20),
  server TEXT NOT NULL DEFAULT '' CHECK (LENGTH(server) <= 20),
  war_days TEXT NOT NULL DEFAULT '' CHECK (LENGTH(war_days) <= 20),
  about TEXT NOT NULL DEFAULT '' CHECK (LENGTH(about) <= 500),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','declined')),
  message_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  decided_at TIMESTAMPTZ,
  decided_by TEXT CHECK (LENGTH(decided_by) <= 100)
);
CREATE INDEX IF NOT EXISTS discord_applications_discord_idx ON discord_applications(discord_id, created_at DESC);
ALTER TABLE discord_applications ADD COLUMN IF NOT EXISTS agreed BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE dew_weekly_earnings DROP CONSTRAINT IF EXISTS dew_weekly_earnings_reason_check;
ALTER TABLE dew_weekly_earnings DROP CONSTRAINT IF EXISTS dew_weekly_earnings_check;
ALTER TABLE dew_weekly_earnings DROP CONSTRAINT IF EXISTS dew_weekly_earnings_reward_check;
ALTER TABLE dew_weekly_earnings ADD CONSTRAINT dew_weekly_earnings_reward_check CHECK ((reason = 'resources' AND amount = 20) OR (reason = 'snipe' AND amount = 10) OR (reason = 'vote' AND amount = 10));
CREATE TABLE IF NOT EXISTS clan_day_votes (
  member_id TEXT NOT NULL REFERENCES app_members(id),
  war_week DATE NOT NULL CHECK (EXTRACT(ISODOW FROM war_week) = 1),
  days TEXT NOT NULL DEFAULT '' CHECK (days ~ '^([1-5](,[1-5])*)?$'),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (member_id, war_week)
);
WITH awarded AS (
  INSERT INTO dew_weekly_earnings (member_id, week_start, reason, amount)
  SELECT v.member_id, v.war_week, 'vote', 10 FROM clan_day_votes v JOIN app_members m ON m.id = v.member_id
  WHERE m.active = TRUE AND v.days <> ''
  ON CONFLICT (member_id, week_start, reason) DO NOTHING RETURNING member_id
)
INSERT INTO dew_balances (member_id, balance) SELECT member_id, 10 FROM awarded
ON CONFLICT (member_id) DO UPDATE SET balance = dew_balances.balance + 10;
CREATE TABLE IF NOT EXISTS member_ascensions (
  member_id TEXT NOT NULL REFERENCES app_members(id),
  week_start DATE NOT NULL CHECK (EXTRACT(ISODOW FROM week_start) = 1),
  pillars TEXT NOT NULL DEFAULT '' CHECK (pillars ~ '^((forge|skills|mounts|pets)(,(forge|skills|mounts|pets))*)?$'),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (member_id, week_start)
);
ALTER TABLE app_members ADD COLUMN IF NOT EXISTS reminders_allowed BOOLEAN NOT NULL DEFAULT FALSE;
-- When they joined the Turmoil Discord server (Discord's own date), for "days in clan".
ALTER TABLE app_members ADD COLUMN IF NOT EXISTS discord_joined_at TIMESTAMPTZ;
ALTER TABLE app_members ADD COLUMN IF NOT EXISTS troublemaker BOOLEAN NOT NULL DEFAULT FALSE;
-- Leader, Officer or Clan Strategy and Policy Advisor, from their Discord role (read in the Discord check).
ALTER TABLE app_members ADD COLUMN IF NOT EXISTS leadership_title TEXT;
CREATE TABLE IF NOT EXISTS member_nudges (
  member_id TEXT NOT NULL REFERENCES app_members(id),
  week_start DATE NOT NULL CHECK (EXTRACT(ISODOW FROM week_start) = 1),
  nudged_by TEXT NOT NULL REFERENCES app_members(id),
  nudged_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  channel TEXT NOT NULL DEFAULT 'dm' CHECK (channel IN ('dm', 'mention', 'demo')),
  PRIMARY KEY (member_id, week_start)
);
-- A leader's reminder to everyone who hasn't saved, posted in the reminder channel (at most every 12 hours).
CREATE TABLE IF NOT EXISTS clan_reminders (
  id TEXT PRIMARY KEY,
  week_start DATE NOT NULL,
  sent_by TEXT NOT NULL REFERENCES app_members(id),
  sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  member_count INTEGER NOT NULL CHECK (member_count >= 0)
);
CREATE TABLE IF NOT EXISTS snipe_assemblies (
  id TEXT PRIMARY KEY,
  snipe_id TEXT NOT NULL REFERENCES snipe_plans(id),
  sent_by TEXT NOT NULL REFERENCES app_members(id),
  sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  member_count INTEGER NOT NULL CHECK (member_count >= 0)
);
CREATE INDEX IF NOT EXISTS snipe_assemblies_snipe_idx ON snipe_assemblies(snipe_id, sent_at DESC);
-- A leader called the snipe off (not needed): it's archived and closed to answers and check-in.
ALTER TABLE snipe_plans ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ;
ALTER TABLE snipe_plans ADD COLUMN IF NOT EXISTS cancelled_by TEXT REFERENCES app_members(id);
-- The snipe's post in #snipe-chat (made when a leader plans it), so it can follow changes and a cancel.
ALTER TABLE snipe_plans ADD COLUMN IF NOT EXISTS discord_message_id TEXT;
-- The spending order (War → Spending order): the Discord post switch.
CREATE TABLE IF NOT EXISTS spending_settings (
  id TEXT PRIMARY KEY,
  post_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  updated_by TEXT REFERENCES app_members(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
-- Turns and the done button were taken out (the order is all the clan needs), so their storage goes too.
ALTER TABLE spending_settings DROP COLUMN IF EXISTS turns;
DROP TABLE IF EXISTS spending_done;
-- One #spending-order forum post per clan day, opened the day before (or earlier by a leader) and closed (archived and locked) when the day ends.
CREATE TABLE IF NOT EXISTS spending_posts (
  war_week DATE NOT NULL CHECK (EXTRACT(ISODOW FROM war_week) = 1),
  war_day SMALLINT NOT NULL CHECK (war_day BETWEEN 1 AND 5),
  channel_id TEXT NOT NULL DEFAULT '',
  thread_id TEXT NOT NULL DEFAULT '',
  opened_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  closed_at TIMESTAMPTZ,
  PRIMARY KEY (war_week, war_day)
);
-- When the post got the order as it stood at the start of its day (set straight away for a post opened on the day).
ALTER TABLE spending_posts ADD COLUMN IF NOT EXISTS refreshed_at TIMESTAMPTZ;
-- A save week's #spending-order post (in place of the clan day posts): one per war, up from the day before Day 1 until Day 5 ends.
CREATE TABLE IF NOT EXISTS save_week_posts (
  war_week DATE PRIMARY KEY CHECK (EXTRACT(ISODOW FROM war_week) = 1),
  channel_id TEXT NOT NULL DEFAULT '',
  thread_id TEXT NOT NULL DEFAULT '',
  opened_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  closed_at TIMESTAMPTZ
);
-- Early spend requests: a member who can't make a clan day's snipe asks to spend that line early, and a leader decides.
-- One per member, day and line (asking again after a decline or cancel reuses it). The notice is the bot's message in that day's post.
CREATE TABLE IF NOT EXISTS early_spends (
  id TEXT PRIMARY KEY,
  war_week DATE NOT NULL CHECK (EXTRACT(ISODOW FROM war_week) = 1),
  war_day SMALLINT NOT NULL CHECK (war_day BETWEEN 1 AND 5),
  resource TEXT NOT NULL CHECK (resource IN ('skills', 'pets', 'mounts')),
  member_id TEXT NOT NULL REFERENCES app_members(id),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'declined', 'cancelled')),
  spend_at TIMESTAMPTZ,
  reason TEXT NOT NULL DEFAULT '' CHECK (LENGTH(reason) <= 300),
  place SMALLINT,
  points INTEGER NOT NULL DEFAULT 0,
  zone JSONB,
  snipe_at TIMESTAMPTZ NOT NULL,
  night BOOLEAN NOT NULL DEFAULT FALSE,
  requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  decided_by TEXT REFERENCES app_members(id),
  decided_at TIMESTAMPTZ,
  notice_channel_id TEXT NOT NULL DEFAULT '',
  notice_message_id TEXT NOT NULL DEFAULT '',
  UNIQUE (war_week, war_day, resource, member_id)
);
-- When a request's ticket in #⏰-early-spend-requests was closed (its clan day ended).
ALTER TABLE early_spends ADD COLUMN IF NOT EXISTS notice_closed_at TIMESTAMPTZ;
-- Whether early spend requests show in Discord: an Ask button on each day's post, and a ticket for each request.
ALTER TABLE spending_settings ADD COLUMN IF NOT EXISTS early_discord BOOLEAN NOT NULL DEFAULT FALSE;
-- Snipe answers can be Maybe: not counted as coming, and missing the snipe is not held against them.
ALTER TABLE snipe_responses DROP CONSTRAINT IF EXISTS snipe_responses_answer_check;
ALTER TABLE snipe_responses ADD CONSTRAINT snipe_responses_answer_check CHECK (answer IN ('yes','maybe','no'));
-- Builds: the top builds of each game update, pulled daily from 1vcian's Forge Master site and boiled down.
-- One row per game update (its builds file), the older ones kept as the archive.
CREATE TABLE IF NOT EXISTS build_snapshots (
  id BIGSERIAL PRIMARY KEY,
  source_version TEXT NOT NULL,
  source_file TEXT NOT NULL,
  game_date TIMESTAMPTZ,
  content_hash TEXT NOT NULL,
  data JSONB NOT NULL,
  first_seen TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  replaced_at TIMESTAMPTZ,
  discord_message_id TEXT,
  discord_posted_hash TEXT,
  UNIQUE (source_version, source_file)
);
-- Which set is current, the last daily check, and the Discord builds thread in #🛡️-build-guide.
CREATE TABLE IF NOT EXISTS build_sync (
  id TEXT PRIMARY KEY CHECK (id = 'clan'),
  current_id BIGINT REFERENCES build_snapshots(id) ON DELETE SET NULL,
  checked_at TIMESTAMPTZ,
  error TEXT,
  error_at TIMESTAMPTZ,
  discord_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  discord_channel_id TEXT,
  discord_intro_id TEXT,
  discord_thread_id TEXT,
  discord_error TEXT,
  updated_by TEXT REFERENCES app_members(id) ON DELETE SET NULL
);
-- A fingerprint of the builds channel message as last written, so new wording reaches Discord without waiting for new builds.
ALTER TABLE build_sync ADD COLUMN IF NOT EXISTS discord_intro_hash TEXT;
-- Leaders' links to other guides (Discord posts, videos, sites), shown on the Builds page.
CREATE TABLE IF NOT EXISTS build_links (
  id BIGSERIAL PRIMARY KEY,
  title TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 80),
  url TEXT NOT NULL CHECK (char_length(url) BETWEEN 8 AND 300),
  note TEXT NOT NULL DEFAULT '' CHECK (char_length(note) <= 200),
  added_by TEXT REFERENCES app_members(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
-- The #about-us and guide posts the Hub's bot made (Leadership → Discord Posts): which channel,
-- the bot's own message ids in order (JSON), and a fingerprint of what they show.
CREATE TABLE IF NOT EXISTS discord_guide_posts (
  channel_key TEXT PRIMARY KEY,
  channel_id TEXT NOT NULL,
  message_ids TEXT NOT NULL DEFAULT '[]',
  content_hash TEXT,
  posted_by TEXT REFERENCES app_members(id) ON DELETE SET NULL,
  posted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
-- The weekly private warning to members on the Needs to step up or Hoarding list: one per member per week.
CREATE TABLE IF NOT EXISTS watch_messages (
  member_id TEXT NOT NULL REFERENCES app_members(id) ON DELETE CASCADE,
  week DATE NOT NULL,
  sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (member_id, week)
);
-- Leaders' reports that a member broke the Spending Order: spent out of turn, or early without an approved request. Public.
CREATE TABLE IF NOT EXISTS spend_reports (
  id TEXT PRIMARY KEY,
  war_week DATE NOT NULL CHECK (EXTRACT(ISODOW FROM war_week) = 1),
  war_day SMALLINT NOT NULL CHECK (war_day BETWEEN 1 AND 5),
  resource TEXT NOT NULL CHECK (resource IN ('skills', 'pets', 'mounts')),
  member_id TEXT NOT NULL REFERENCES app_members(id) ON DELETE CASCADE,
  reason TEXT NOT NULL CHECK (reason IN ('order', 'early')),
  reported_by TEXT REFERENCES app_members(id),
  reported_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (war_week, war_day, resource, member_id, reason)
);
`;
