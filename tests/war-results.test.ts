import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { currentWeek, shiftWeek } from "../src/lib/resources";
import type { Member } from "../src/lib/types";
import { initializeSchema, openDatabase, type Database } from "../src/lib/server/db";
import { ApiError } from "../src/lib/server/errors";
import { memberFromRow } from "../src/lib/server/mappers";
import { sendSnipeShoutout } from "../src/lib/server/reminders";
import { addWarResultImages, deleteWarResult, listWarResults, MAX_RECORD_SCREENSHOTS, nameKey, parseReading, readWarScreenshots, recognition, saveWarResult, snipeRecognition, updateWarResult } from "../src/lib/server/war-results";

const apiFailure = (code: string) => (error: unknown) => error instanceof ApiError && error.code === code;
const IMAGE = { mime: "image/jpeg" as const, data: "aGVsbG8gd29ybGQgaW1hZ2U=" };

async function withDatabase(work: (db: Database) => Promise<void>) {
  const db = await openDatabase({ localPath: "memory://" });
  try { await initializeSchema(db); await work(db); } finally { await db.close(); }
}

async function addMember(db: Database, username: string, role: Member["role"] = "MEMBER", displayName: string | null = null): Promise<Member> {
  const rows = await db.query("INSERT INTO app_members (id,discord_id,username,display_name,role) VALUES ($1,$2,$3,$4,$5) RETURNING *", [randomUUID(), randomUUID(), username, displayName, role]);
  return memberFromRow(rows[0]);
}

test("reader replies are cleaned: K/M numbers, commas, duplicates and unreadable rows", () => {
  const reading = parseReading(`Here you go:\n{"clanTotal":"12.5M","members":[
    {"name":"Lone Wolf","points":"1,234,567"},{"name":"lonewolf","points":5},
    {"name":"Ash","points":"35.6K"},{"name":"???","points":"n/a"},{"name":"","points":9},
    {"name":"Mira","points":null},{"name":"Zed","points":0},{"name":"zed","points":40}]}`);
  assert.equal(reading.clanTotal, 12_500_000);
  // A readable name with an unreadable number is kept (to type in); 0 is a real number.
  assert.deepEqual(reading.members, [
    { name: "Lone Wolf", points: 1_234_567 }, { name: "Ash", points: 35_600 }, { name: "Mira", points: null }, { name: "Zed", points: 0 },
  ]);
  // An overlapping screenshot can fill in a number that was missing the first time.
  assert.deepEqual(parseReading('{"members":[{"name":"Mira","points":null},{"name":"MIRA","points":"1.5K"}]}').members, [{ name: "Mira", points: 1500 }]);
  assert.throws(() => parseReading("sorry, I can't"), apiFailure("WAR_READ_FAILED"));
  assert.equal(nameKey("  Lone-Wolf_77 "), "lonewolf77");
});

test("reading screenshots matches names to members and needs the key and an admin", async () => {
  await withDatabase(async (db) => {
    const admin = await addMember(db, "leader", "ADMIN");
    const member = await addMember(db, "lonewolf", "MEMBER", "Lone Wolf");
    const fetcher = (async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body));
      assert.equal(body.messages[0].content[0].type, "image");
      return new Response(JSON.stringify({ content: [{ type: "text", text: '{"clanTotal":900,"members":[{"name":"Lone Wolf","points":500},{"name":"Stranger","points":400}]}' }] }));
    }) as typeof fetch;
    const previous = process.env.ANTHROPIC_API_KEY;
    try {
      delete process.env.ANTHROPIC_API_KEY;
      await assert.rejects(readWarScreenshots(admin, [IMAGE], { db, fetcher }), apiFailure("WAR_READER_NOT_CONFIGURED"));
      process.env.ANTHROPIC_API_KEY = "test-key";
      await assert.rejects(readWarScreenshots(member, [IMAGE], { db, fetcher }), apiFailure("ADMIN_REQUIRED"));
      const reading = await readWarScreenshots(admin, [IMAGE], { db, fetcher });
      assert.equal(reading.clanTotal, 900);
      assert.deepEqual(reading.rows, [{ gameName: "Lone Wolf", points: 500, memberId: member.id }, { gameName: "Stranger", points: 400, memberId: null }]);
    } finally {
      if (previous === undefined) delete process.env.ANTHROPIC_API_KEY; else process.env.ANTHROPIC_API_KEY = previous;
    }
  });
});

test("saved results list newest first, remember matched names, and feed the latest-war numbers", async () => {
  await withDatabase(async (db) => {
    const admin = await addMember(db, "leader", "ADMIN");
    const member = await addMember(db, "ash");
    await assert.rejects(saveWarResult(member, { week: currentWeek(), label: "", clanTotal: 1, rows: [], images: [] }, db), apiFailure("ADMIN_REQUIRED"));
    await saveWarResult(admin, { week: shiftWeek(currentWeek(), -1), label: "War 1", clanTotal: 1000, rows: [], images: [] }, db);
    const saved = await saveWarResult(admin, {
      week: currentWeek(), label: "War 2", clanTotal: 2500,
      rows: [{ gameName: "AshTheGreat", memberId: member.id, points: 700 }, { gameName: "Guest", memberId: null, points: 900 }],
      images: [IMAGE],
    }, db);
    assert.deepEqual(saved.points.map(({ points }) => points), [900, 700]);
    assert.equal(saved.imageIds.length, 1);
    const listed = await listWarResults(member, db);
    assert.deepEqual(listed.results.map(({ label }) => label), ["War 2", "War 1"]);
    const recognised = await recognition(member, db);
    assert.equal(recognised.latestWar?.clanTotal, 2500);
    assert.deepEqual(recognised.latestWar?.points, { [member.id]: 700 });
    // "AshTheGreat" is now remembered as this member for the next reading.
    const remembered = await db.query("SELECT member_id FROM member_game_names WHERE game_name_key = 'ashthegreat'");
    assert.equal(remembered[0].member_id, member.id);
    await deleteWarResult(admin, saved.id, db);
    assert.equal((await listWarResults(member, db)).results.length, 1);
    assert.equal((await db.query("SELECT id FROM war_result_images")).length, 0);
  });
});

test("snipe counts feed badges, the leaderboard and the Monday Discord thank-you", async () => {
  await withDatabase(async (db) => {
    const admin = await addMember(db, "leader", "ADMIN");
    const sniper = await addMember(db, "sniper");
    const lastWeek = new Date(`${shiftWeek(currentWeek(), -1)}T12:00:00Z`).toISOString();
    for (const startsAt of [lastWeek, new Date(Date.now() - 60 * 86_400_000 * 2).toISOString()]) {
      const id = randomUUID();
      await db.query("INSERT INTO snipe_plans (id,title,starts_at,activities,archived,created_by) VALUES ($1,'S',$2,'[\"hammers\"]'::jsonb,FALSE,$3)", [id, startsAt, admin.id]);
      await db.query("INSERT INTO snipe_attendance (snipe_id,member_id,confirmed_by) VALUES ($1,$2,$3)", [id, sniper.id, admin.id]);
    }
    const counts = await snipeRecognition(db);
    assert.equal(counts.recent[sniper.id], 1);
    assert.equal(counts.total[sniper.id], 2);
    assert.deepEqual(counts.lastWeek, [sniper.id]);
    const previous = process.env.DISCORD_BOT_TOKEN;
    let posted = "";
    let where = "";
    try {
      process.env.DISCORD_BOT_TOKEN = "bot";
      const result = await sendSnipeShoutout({ db, fetcher: (async (url: string, init?: RequestInit) => { where = url; posted = String(init?.body); return Response.json({ id: "1" }); }) as typeof fetch });
      assert.deepEqual(result, { posted: true, members: 1 });
      // Thank-yous go to #snipe-chat, posted by the bot.
      assert.equal(where, "https://discord.com/api/v10/channels/1505158084627136583/messages");
      assert.match(posted, /Snipe Champions/);
      assert.match(posted, new RegExp(`<@${sniper.discordId}>`));
    } finally {
      if (previous === undefined) delete process.env.DISCORD_BOT_TOKEN; else process.env.DISCORD_BOT_TOKEN = previous;
    }
  });
});

test("the daily Discord check removes members who left and restores them if they return", async () => {
  const { syncDiscordMembers } = await import("../src/lib/server/discord-sync");
  await withDatabase(async (db) => {
    const admin = await addMember(db, "leader", "ADMIN");
    const stay = [await addMember(db, "a"), await addMember(db, "b"), await addMember(db, "c"), await addMember(db, "d")];
    const leaver = await addMember(db, "leaver");
    let inServer = [admin, ...stay].map((member) => member.discordId);
    const fetcher = (async () => new Response(JSON.stringify(inServer.map((id) => ({ user: { id }, roles: [] }))))) as typeof fetch;
    const previous = { token: process.env.DISCORD_BOT_TOKEN, guild: process.env.DISCORD_GUILD_ID };
    try {
      delete process.env.DISCORD_BOT_TOKEN;
      assert.equal((await syncDiscordMembers({ db, fetcher })).configured, false);
      process.env.DISCORD_BOT_TOKEN = "bot";
      process.env.DISCORD_GUILD_ID = "123";
      assert.deepEqual((await syncDiscordMembers({ db, fetcher })).removed, ["leaver"]);
      assert.equal((await db.query("SELECT active FROM app_members WHERE id=$1", [leaver.id]))[0].active, false);
      inServer = [...inServer, leaver.discordId];
      assert.deepEqual((await syncDiscordMembers({ db, fetcher })).restored, ["leaver"]);
      assert.equal((await db.query("SELECT active FROM app_members WHERE id=$1", [leaver.id]))[0].active, true);
      // An empty or broken member list never empties the roster.
      inServer = [];
      assert.match((await syncDiscordMembers({ db, fetcher })).skipped ?? "", /nothing was changed/);
      assert.equal((await db.query("SELECT COUNT(*)::int AS n FROM app_members WHERE active")).at(0)?.n, 6);
    } finally {
      for (const [key, value] of [["DISCORD_BOT_TOKEN", previous.token], ["DISCORD_GUILD_ID", previous.guild]] as const) {
        if (value === undefined) delete process.env[key]; else process.env[key] = value;
      }
    }
  });
});

test("the contribution ranking puts the least active members first", async () => {
  const { contributionRanking, percentile } = await import("../src/lib/server/ranking");
  assert.equal(percentile(5, [5]), 0.5);
  assert.equal(percentile(1, [1, 2, 3]), 0);
  assert.equal(percentile(3, [1, 2, 3]), 1);
  await withDatabase(async (db) => {
    const admin = await addMember(db, "leader", "ADMIN");
    const star = await addMember(db, "star");
    const idle = await addMember(db, "idle");
    await db.query("UPDATE app_members SET joined_at = NOW() - INTERVAL '60 days'");
    await saveWarResult(admin, { week: currentWeek(), label: "", clanTotal: 100, rows: [
      { gameName: "star", memberId: star.id, points: 900 }, { gameName: "leader", memberId: admin.id, points: 400 },
    ], images: [] }, db);
    await saveWarResult(admin, { kind: "vials", week: currentWeek(), label: "", clanTotal: null, rows: [{ gameName: "star", memberId: star.id, points: 50 }], images: [] }, db);
    await db.query("INSERT INTO dew_weekly_earnings (member_id, week_start, reason, amount) VALUES ($1, $2, 'resources', 20)", [star.id, currentWeek()]);
    await assert.rejects(contributionRanking(star, db), apiFailure("ADMIN_REQUIRED"));
    const ranking = await contributionRanking(admin, db);
    assert.equal(ranking.rows[0].member.id, idle.id);
    assert.equal(ranking.rows.at(-1)?.member.id, star.id);
    assert.equal(ranking.rows.find(({ member }) => member.id === star.id)?.vials, 50);
    assert.equal(ranking.records.wars, 1);
    assert.equal(ranking.weights.vials, 35);
    // War points and vials count most, then weekly updates; snipes (time zones and other commitments)
    // and spending on clan days (the daily screenshots are often missed) don't; the parts add up to 100.
    const { RANKING_WEIGHTS } = await import("../src/lib/server/ranking");
    assert.deepEqual(RANKING_WEIGHTS, { warPoints: 35, vials: 35, updates: 30 });
    assert.equal("snipes" in RANKING_WEIGHTS, false);
    assert.equal("snipes" in ranking.weights, false);
    assert.equal(Object.values(RANKING_WEIGHTS).reduce((sum, weight) => sum + weight, 0), 100);
    // Hoarding isn't part of the score any more.
    assert.equal("hoarding" in ranking.rows[0], false);
    // Members there from the start aren't "new", even though the site is young.
    await db.query("UPDATE app_members SET joined_at = NOW() - INTERVAL '5 days'");
    assert.equal((await contributionRanking(admin, db)).rows.some((row) => row.isNew), false);
    // Days in clan count from when they joined the Turmoil Discord server, once Discord has said.
    await db.query("UPDATE app_members SET discord_joined_at = NOW() - INTERVAL '200 days' WHERE id = $1", [star.id]);
    await db.query("UPDATE app_members SET discord_joined_at = NOW() - INTERVAL '3 days' WHERE id = $1", [idle.id]);
    const byDiscord = await contributionRanking(admin, db);
    assert.equal(byDiscord.rows.find(({ member }) => member.id === star.id)?.daysInClan, 200);
    assert.equal(byDiscord.rows.find(({ member }) => member.id === idle.id)?.isNew, true);
    assert.equal(byDiscord.rows.find(({ member }) => member.id === admin.id)?.daysInClan, 5);
  });
});

test("clan members who never signed in are added from Discord and ranked with a big penalty", async () => {
  const { syncDiscordMembers } = await import("../src/lib/server/discord-sync");
  const { contributionRanking, NEVER_SIGNED_IN_PENALTY } = await import("../src/lib/server/ranking");
  const { registerDiscordMember } = await import("../src/lib/server/auth");
  await withDatabase(async (db) => {
    const admin = await addMember(db, "leader", "ADMIN");
    const fetcher = (async (url: string) => new Response(JSON.stringify(url.endsWith("/roles")
      ? [{ id: "r-clan", name: "Turmoil" }, { id: "r-guest", name: "Verified" }]
      : [
        { user: { id: admin.discordId, username: "leader" }, roles: ["r-clan"], joined_at: "2025-03-01T10:00:00.000000+00:00" },
        { user: { id: "555", username: "lurker", global_name: "Lurker" }, roles: ["r-clan"], joined_at: "2026-01-15T08:30:00+00:00" },
        { user: { id: "666", username: "guest" }, roles: ["r-guest"] },
        { user: { id: "777", username: "somebot", bot: true }, roles: ["r-clan"] },
      ]))) as typeof fetch;
    const previous = { token: process.env.DISCORD_BOT_TOKEN, guild: process.env.DISCORD_GUILD_ID };
    try {
      process.env.DISCORD_BOT_TOKEN = "bot";
      process.env.DISCORD_GUILD_ID = "123";
      const result = await syncDiscordMembers({ db, fetcher });
      assert.deepEqual(result.added, ["Lurker"]);
      const rows = await db.query("SELECT discord_id, never_signed_in FROM app_members ORDER BY discord_id");
      assert.deepEqual(rows.map((row) => [row.discord_id, row.never_signed_in]).filter(([id]) => id !== admin.discordId), [["555", true]]);
      // Everyone's Discord join date is kept, for "days in clan".
      const joined = await db.query("SELECT discord_id, discord_joined_at FROM app_members ORDER BY discord_id");
      assert.deepEqual(joined.map((row) => [row.discord_id, new Date(row.discord_joined_at as string).toISOString()]),
        [["555", "2026-01-15T08:30:00.000Z"], [admin.discordId, "2025-03-01T10:00:00.000Z"]].sort((a, b) => a[0].localeCompare(b[0])));
      const ranking = await contributionRanking(admin, db);
      const lurker = ranking.rows.find(({ member }) => member.discordId === "555")!;
      assert.equal(lurker.member.neverSignedIn, true);
      assert.ok(lurker.penalty >= NEVER_SIGNED_IN_PENALTY);
      assert.equal(ranking.rows[0].member.discordId, "555");
      // Signing in for the first time clears the flag.
      const member = await registerDiscordMember({ id: "555", username: "lurker", global_name: "Lurker", avatar: null } as never, db);
      assert.equal(member.neverSignedIn, undefined);
      // A second sync doesn't add them again.
      assert.deepEqual((await syncDiscordMembers({ db, fetcher })).added, []);
    } finally {
      for (const [key, value] of [["DISCORD_BOT_TOKEN", previous.token], ["DISCORD_GUILD_ID", previous.guild]] as const) {
        if (value === undefined) delete process.env[key]; else process.env[key] = value;
      }
    }
  });
});

test("admins can fix a saved record and add screenshots to it", async () => {
  await withDatabase(async (db) => {
    const admin = await addMember(db, "leader", "ADMIN");
    const member = await addMember(db, "member");
    const missed = await addMember(db, "missed");
    const saved = await saveWarResult(admin, {
      kind: "vials", week: currentWeek(), label: "Day 1", clanTotal: 300,
      rows: [{ gameName: "member", memberId: member.id, points: 300 }], images: [IMAGE],
    }, db);
    await assert.rejects(updateWarResult(member, saved.id, { label: "", clanTotal: 1, rows: [] }, db), apiFailure("ADMIN_REQUIRED"));
    await assert.rejects(updateWarResult(admin, randomUUID(), { label: "", clanTotal: 1, rows: [] }, db), apiFailure("WAR_RESULT_NOT_FOUND"));
    const fixed = await updateWarResult(admin, saved.id, {
      label: "Day 1 (fixed)", clanTotal: 450,
      rows: [{ gameName: "member", memberId: member.id, points: 320 }, { gameName: "Missed One", memberId: missed.id, points: 130 }],
    }, db);
    assert.equal(fixed.label, "Day 1 (fixed)");
    assert.equal(fixed.clanTotal, 450);
    assert.deepEqual(fixed.points.map((point) => [point.memberId, point.points]), [[member.id, 320], [missed.id, 130]]);
    assert.equal(fixed.imageIds.length, 1, "screenshots stay when rows are edited");
    assert.equal(fixed.week, saved.week);

    await assert.rejects(addWarResultImages(member, saved.id, [IMAGE], db), apiFailure("ADMIN_REQUIRED"));
    const added = await addWarResultImages(admin, saved.id, [IMAGE, IMAGE], db);
    assert.equal(added.imageIds.length, 2);
    const listed = (await listWarResults(admin, db, "vials")).results.find((result) => result.id === saved.id)!;
    assert.deepEqual(listed.imageIds.slice(1), added.imageIds, "new screenshots go after the old ones");
    const tooMany = Array.from({ length: MAX_RECORD_SCREENSHOTS }, () => IMAGE);
    await assert.rejects(addWarResultImages(admin, saved.id, tooMany, db), apiFailure("TOO_MANY_SCREENSHOTS"));
  });
});

test("the ranking fills in missing Discord join dates straight away", async () => {
  const { contributionRanking } = await import("../src/lib/server/ranking");
  await withDatabase(async (db) => {
    const admin = await addMember(db, "leader", "ADMIN");
    const member = await addMember(db, "newbie");
    const calls: string[] = [];
    const now = new Date();
    const fetcher = (async (url: string) => {
      calls.push(url);
      return new Response(JSON.stringify([
        { user: { id: admin.discordId, username: "leader" }, roles: [], joined_at: new Date(now.getTime() - 90 * 86_400_000).toISOString() },
        { user: { id: member.discordId, username: "newbie" }, roles: [], joined_at: new Date(now.getTime() - 2 * 86_400_000).toISOString() },
      ]));
    }) as typeof fetch;
    const previous = { token: process.env.DISCORD_BOT_TOKEN, guild: process.env.DISCORD_GUILD_ID };
    try {
      process.env.DISCORD_BOT_TOKEN = "bot";
      process.env.DISCORD_GUILD_ID = "123";
      const ranking = await contributionRanking(admin, db, now, { fetcher });
      assert.equal(calls.length, 1);
      assert.equal(ranking.rows.find((row) => row.member.id === admin.id)?.daysInClan, 90);
      assert.equal(ranking.rows.find((row) => row.member.id === member.id)?.daysInClan, 2);
      assert.equal(ranking.rows.find((row) => row.member.id === member.id)?.isNew, true);
      // Everyone has a date now, so Discord isn't asked again.
      await contributionRanking(admin, db, now, { fetcher });
      assert.equal(calls.length, 1);
    } finally {
      for (const [key, value] of [["DISCORD_BOT_TOKEN", previous.token], ["DISCORD_GUILD_ID", previous.guild]] as const) {
        if (value === undefined) delete process.env[key]; else process.env[key] = value;
      }
    }
  });
});

test("time in the clan doesn't raise or lower the ranking: only each member's own time counts", async () => {
  const { contributionRanking, percentile } = await import("../src/lib/server/ranking");
  await withDatabase(async (db) => {
    const now = new Date("2026-11-26T12:00:00Z"); // Thursday; this week started Monday 23 November.
    const admin = await addMember(db, "leader", "ADMIN");
    const veteran = await addMember(db, "veteran");
    const newer = await addMember(db, "newer");
    const coaster = await addMember(db, "coaster");
    const settler = await addMember(db, "settler");
    const joinedDiscord = async (member: Member, date: string) => db.query("UPDATE app_members SET discord_joined_at = $2 WHERE id = $1", [member.id, date]);
    for (const member of [admin, veteran, coaster]) await joinedDiscord(member, "2026-05-01T00:00:00Z");
    await joinedDiscord(newer, "2026-11-05T09:00:00Z"); // three weeks ago, after two of the four wars began
    await joinedDiscord(settler, "2026-11-21T09:00:00Z"); // five days ago
    // Four wars. The newer member missed the first two: they weren't in the clan yet.
    const war = (week: string, rows: [Member, number][]) => saveWarResult(admin, { week, label: "", clanTotal: null, images: [],
      rows: rows.map(([member, points]) => ({ gameName: member.username, memberId: member.id, points })) }, db);
    await war("2026-10-26", [[veteran, 1000], [coaster, 200], [admin, 600]]);
    await war("2026-11-02", [[veteran, 1000], [coaster, 200], [admin, 600]]);
    await war("2026-11-09", [[veteran, 1000], [newer, 1000], [coaster, 200], [admin, 600]]);
    await war("2026-11-16", [[veteran, 1000], [newer, 1000], [coaster, 200], [admin, 600], [settler, 5000]]);
    // Weekly saves: the veteran every week, the newer member every week since joining, the coaster every other week.
    const save = (member: Member, week: string) => db.query("INSERT INTO dew_weekly_earnings (member_id, week_start, reason, amount) VALUES ($1, $2, 'resources', 20)", [member.id, week]);
    const weeks = Array.from({ length: 9 }, (_, index) => shiftWeek("2026-09-28", index)); // the last 8 weeks and this one
    for (const week of weeks) await save(veteran, week);
    for (const week of ["2026-11-09", "2026-11-16", "2026-11-23"]) await save(newer, week);
    for (const week of weeks.filter((_, index) => index % 2 === 0)) await save(coaster, week);

    const ranking = await contributionRanking(admin, db, now);
    const row = (member: Member) => ranking.rows.find((item) => item.member.id === member.id)!;
    // Only the wars since they joined count for the newer member: 1,000 a war, just like the veteran.
    assert.deepEqual([row(newer).warPoints, row(newer).warsPlayed, row(newer).warsCounted], [1000, 2, 2]);
    assert.deepEqual([row(veteran).warPoints, row(veteran).warsCounted], [1000, 4]);
    // Weekly saves out of their own weeks here (this week counts once saved).
    assert.deepEqual([row(newer).updates, row(newer).updatesDue], [3, 3]);
    assert.deepEqual([row(veteran).updates, row(veteran).updatesDue], [9, 9]);
    assert.deepEqual([row(coaster).updates, row(coaster).updatesDue], [5, 9]);
    // Keeping up with every week of theirs counts the same as the veteran's every week.
    assert.equal(row(newer).parts.updates, row(veteran).parts.updates);
    assert.ok(row(coaster).parts.updates! < row(newer).parts.updates!);
    // Same effort, same score, whatever the time in the clan; a long-time member doing little stays low.
    assert.equal(row(newer).score, row(veteran).score);
    assert.ok(row(coaster).score < row(newer).score - 30);
    assert.ok(row(coaster).rank < row(newer).rank);
    // Settling in: in the first two weeks, not scored or ranked, listed after everyone else,
    // and their big first war doesn't change anyone else's score.
    assert.deepEqual([row(settler).settling, row(settler).rank, row(settler).score], [true, 0, 0]);
    assert.equal(ranking.rows.at(-1)?.member.id, settler.id);
    assert.deepEqual(ranking.rows.filter((item) => !item.settling).map((item) => item.rank), [1, 2, 3, 4]);
    // Wars: the veteran and the newer member tie for the top among ranked members (5,000 from the settler isn't counted).
    assert.equal(row(veteran).parts.warPoints, percentile(1000, [600, 1000, 1000, 200]));
    assert.equal(row(newer).parts.warPoints, row(veteran).parts.warPoints);
  });
});

test("save weeks don't count for war points in the ranking or the monthly award", async () => {
  const { contributionRanking } = await import("../src/lib/server/ranking");
  const { computeAwards } = await import("../src/lib/server/awards");
  const { setClanDays } = await import("../src/lib/server/war-days");
  await withDatabase(async (db) => {
    const now = new Date("2026-11-26T12:00:00Z");
    const admin = await addMember(db, "leader", "ADMIN");
    const saver = await addMember(db, "saver");
    const spender = await addMember(db, "spender");
    for (const member of [admin, saver, spender]) await db.query("UPDATE app_members SET discord_joined_at = '2026-05-01T00:00:00Z' WHERE id = $1", [member.id]);
    const war = (week: string, rows: [Member, number][]) => saveWarResult(admin, { week, label: "", clanTotal: null, images: [],
      rows: rows.map(([member, points]) => ({ gameName: member.username, memberId: member.id, points })) }, db);
    await war("2026-11-02", [[saver, 1000], [spender, 900], [admin, 600]]);
    await war("2026-11-09", [[saver, 1000], [spender, 900], [admin, 600]]);
    // The war of 17 November was a save week: the saver held everything as asked; the spender didn't.
    await war("2026-11-16", [[saver, 50], [spender, 5000], [admin, 40]]);
    const before = await contributionRanking(admin, db, now);
    assert.ok(before.rows.find((row) => row.member.id === spender.id)!.warPoints! > before.rows.find((row) => row.member.id === saver.id)!.warPoints!);
    await setClanDays(admin, { week: "2026-11-16", days: [], saveWeek: true }, db);

    const ranking = await contributionRanking(admin, db, now);
    const row = (member: Member) => ranking.rows.find((item) => item.member.id === member.id)!;
    assert.deepEqual([row(saver).warPoints, row(saver).warsCounted], [1000, 2]);
    assert.deepEqual([row(spender).warPoints, row(spender).warsCounted], [900, 2]);
    assert.ok(row(saver).parts.warPoints! > row(spender).parts.warPoints!);
    // November's war points award: spending in the save week doesn't win it.
    const award = (await computeAwards(db, "2026-11")).items.find((item) => item.award === "war")!;
    assert.deepEqual([award.memberIds, award.value], [[saver.id], 2000]);
  });
});

test("weekly updates only count the weeks the Clan Hub was keeping saves", async () => {
  const { contributionRanking } = await import("../src/lib/server/ranking");
  await withDatabase(async (db) => {
    const now = new Date("2026-11-26T12:00:00Z");
    const admin = await addMember(db, "leader", "ADMIN");
    const founder = await addMember(db, "founder");
    const late = await addMember(db, "late");
    await db.query("UPDATE app_members SET discord_joined_at = '2026-04-11T00:00:00Z'");
    const save = (member: Member, week: string) => db.query("INSERT INTO dew_weekly_earnings (member_id, week_start, reason, amount) VALUES ($1, $2, 'resources', 20)", [member.id, week]);
    // The last 8 weeks start on 28 September, but the first save anyone made was for the week of 12 October.
    const tracked = ["2026-10-12", "2026-10-19", "2026-10-26", "2026-11-02", "2026-11-09", "2026-11-16", "2026-11-23"];
    for (const week of tracked) await save(founder, week);
    for (const week of tracked.slice(2)) await save(late, week);
    const ranking = await contributionRanking(admin, db, now);
    const row = (member: Member) => ranking.rows.find((item) => item.member.id === member.id)!;
    // Saving every week there was to save: all of them, not 7 of 9.
    assert.deepEqual([row(founder).updates, row(founder).updatesDue], [7, 7]);
    // Weeks the Hub was keeping saves still count when they're missed.
    assert.deepEqual([row(late).updates, row(late).updatesDue], [5, 7]);
    assert.deepEqual([row(admin).updates, row(admin).updatesDue], [0, 6]);
  });
});

test("settling in also covers members who haven't had a full war since joining", async () => {
  const { contributionRanking } = await import("../src/lib/server/ranking");
  await withDatabase(async (db) => {
    const now = new Date("2026-11-26T12:00:00Z");
    const admin = await addMember(db, "leader", "ADMIN");
    const waiting = await addMember(db, "waiting");
    const midWar = await addMember(db, "midwar");
    await db.query("UPDATE app_members SET discord_joined_at = '2026-05-01T00:00:00Z' WHERE id = $1", [admin.id]);
    // Joined 18 days ago, during the last recorded war (it began Tuesday 3 November).
    await db.query("UPDATE app_members SET discord_joined_at = '2026-11-08T00:00:00Z' WHERE id <> $1", [admin.id]);
    await saveWarResult(admin, { week: "2026-11-02", label: "", clanTotal: null, images: [], rows: [
      { gameName: "leader", memberId: admin.id, points: 500 }, { gameName: "midwar", memberId: midWar.id, points: 300 },
    ] }, db);
    const ranking = await contributionRanking(admin, db, now);
    const row = (member: Member) => ranking.rows.find((item) => item.member.id === member.id)!;
    assert.equal(row(waiting).settling, true, "no full war since joining yet");
    assert.equal(row(waiting).isNew, false);
    // Scoring in the war they joined partway through counts, so they're ranked.
    assert.equal(row(midWar).settling, false);
    assert.deepEqual([row(midWar).warPoints, row(midWar).warsCounted], [300, 1]);
  });
});

test("vials: donating at least 80% of a typical donor's amount earns full marks", async () => {
  const { contributionRanking, VIALS_FULL_MARKS } = await import("../src/lib/server/ranking");
  assert.equal(VIALS_FULL_MARKS, 0.8);
  await withDatabase(async (db) => {
    const admin = await addMember(db, "leader", "ADMIN");
    const high = await addMember(db, "high");
    const steady = await addMember(db, "steady");
    const low = await addMember(db, "low");
    await saveWarResult(admin, { kind: "vials", week: currentWeek(), label: "", clanTotal: null, rows: [
      { gameName: "high", memberId: high.id, points: 100 }, { gameName: "steady", memberId: steady.id, points: 70 }, { gameName: "low", memberId: low.id, points: 40 },
    ], images: [] }, db);
    const ranking = await contributionRanking(admin, db);
    const part = (id: string) => ranking.rows.find(({ member }) => member.id === id)?.parts.vials;
    // Typical donor: 70. Full marks from 56 vials, so a lower ascension bonus doesn't cost a member doing their share.
    assert.equal(part(high.id), 1);
    assert.equal(part(steady.id), 1);
    assert.equal(part(low.id), 40 / 56);
    assert.equal(part(admin.id), 0);
  });
});

test("saying Yes to a snipe and not turning up never costs points, cancelled or not", async () => {
  const { contributionRanking } = await import("../src/lib/server/ranking");
  await withDatabase(async (db) => {
    const admin = await addMember(db, "leader", "ADMIN");
    const came = await addMember(db, "came");
    const missed = await addMember(db, "missed");
    const yesterday = new Date(Date.now() - 86_400_000).toISOString();
    const addSnipe = async (cancelled: boolean) => {
      const id = randomUUID();
      await db.query(`INSERT INTO snipe_plans (id, title, starts_at, activities, created_by, archived, cancelled_at, cancelled_by)
        VALUES ($1, 'Day 2 – Mounts', $2, '["mountSummons"]'::jsonb, $3, $4, $5, $6)`,
      [id, yesterday, admin.id, cancelled, cancelled ? yesterday : null, cancelled ? admin.id : null]);
      for (const member of [came, missed]) await db.query("INSERT INTO snipe_responses (snipe_id, member_id, answer) VALUES ($1, $2, 'yes')", [id, member.id]);
      // "came" checked in before it was called off.
      await db.query("INSERT INTO snipe_attendance (snipe_id, member_id, confirmed_by) VALUES ($1, $2, $2)", [id, came.id]);
    };
    const row = async () => (await contributionRanking(admin, db)).rows.find(({ member }) => member.id === missed.id)!;
    await addSnipe(true);
    await addSnipe(false);
    assert.equal((await row()).penalty, 0, "snipes are often called off, so no-shows aren't held against anyone");
    assert.equal("noShows" in (await row()), false);
    // Joining snipes doesn't change the score either: time zones and other commitments decide who can make them.
    const ranking = await contributionRanking(admin, db);
    const score = (id: string) => ranking.rows.find(({ member }) => member.id === id)!.score;
    assert.equal(score(came.id), score(missed.id));
    assert.equal("snipes" in ranking.rows[0].parts, false);
  });
});

test("opening the Members page checks Discord straight away, at most every couple of minutes", async () => {
  const { syncDiscordMembersOnDemand } = await import("../src/lib/server/discord-sync");
  await withDatabase(async (db) => {
    const admin = await addMember(db, "leader", "ADMIN");
    let calls = 0;
    const fetcher = (async (url: string) => {
      calls++;
      return new Response(JSON.stringify(url.endsWith("/roles")
        ? [{ id: "r-clan", name: "Turmoil" }]
        : [
          { user: { id: admin.discordId, username: "leader" }, roles: ["r-clan"] },
          { user: { id: "888", username: "newbie", global_name: "Newbie" }, roles: ["r-clan"], joined_at: "2026-10-19T09:00:00+00:00" },
        ]));
    }) as typeof fetch;
    const previous = { token: process.env.DISCORD_BOT_TOKEN, guild: process.env.DISCORD_GUILD_ID };
    try {
      delete process.env.DISCORD_BOT_TOKEN;
      assert.equal(await syncDiscordMembersOnDemand({ db, fetcher }), null, "no bot: nothing to check");
      process.env.DISCORD_BOT_TOKEN = "bot";
      process.env.DISCORD_GUILD_ID = "123";
      const first = await syncDiscordMembersOnDemand({ db, fetcher });
      assert.deepEqual(first?.added, ["Newbie"]);
      const newbie = (await db.query("SELECT never_signed_in, discord_joined_at FROM app_members WHERE discord_id = '888'"))[0];
      assert.equal(newbie.never_signed_in, true);
      assert.equal(new Date(newbie.discord_joined_at as string).toISOString(), "2026-10-19T09:00:00.000Z");
      // Opening the page again right away doesn't ask Discord again.
      const before = calls;
      assert.equal(await syncDiscordMembersOnDemand({ db, fetcher }), null);
      assert.equal(calls, before);
    } finally {
      for (const [key, value] of [["DISCORD_BOT_TOKEN", previous.token], ["DISCORD_GUILD_ID", previous.guild]] as const) {
        if (value === undefined) delete process.env[key]; else process.env[key] = value;
      }
    }
  });
});
