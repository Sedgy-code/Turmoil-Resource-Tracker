import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import type { Member } from "../src/lib/types";
import { computeAwards } from "../src/lib/server/awards";
import { initializeSchema, openDatabase, type Database } from "../src/lib/server/db";
import { memberFromRow } from "../src/lib/server/mappers";
import { contributionRanking } from "../src/lib/server/ranking";
import { setClanDays } from "../src/lib/server/war-days";
import { sendVialsMention, vialsNonDonors } from "../src/lib/server/vials-mention";

Object.assign(process.env, { NODE_ENV: "test", APP_URL: "https://tracker.example", DISCORD_BOT_TOKEN: "bot", DISCORD_REMINDERS_CHANNEL_ID: "200000000000000002" });

const RACE = "2026-12-07";
const THIS_WEEK = "2026-12-14";
const MONDAY_NOON = new Date("2026-12-14T12:00:00Z");
const SUNDAY = "2026-12-13T09:00:00Z";
let next = 1000;

async function withDatabase(work: (db: Database, admin: Member) => Promise<void>) {
  const db = await openDatabase({ localPath: "memory://" });
  try {
    await initializeSchema(db);
    const admin = await addMember(db, "leader", { role: "ADMIN" });
    await setClanDays(admin, { week: RACE, days: [2, 3], vials: "donate_all" }, db);
    await work(db, admin);
  } finally { await db.close(); }
}
async function addMember(db: Database, username: string, options: { role?: Member["role"]; joined?: string; active?: boolean } = {}): Promise<Member> {
  const rows = await db.query("INSERT INTO app_members (id,discord_id,username,role,active,joined_at) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *",
    [randomUUID(), String(next++), username, options.role ?? "MEMBER", options.active ?? true, options.joined ?? "2026-10-01T00:00:00Z"]);
  return memberFromRow(rows[0]);
}
async function upload(db: Database, admin: Member, at: string, points: [Member, number][], week = RACE) {
  const id = randomUUID();
  await db.query("INSERT INTO war_results (id, week_start, label, created_by, kind, created_at) VALUES ($1, $2, '', $3, 'vials', $4)", [id, week, admin.id, at]);
  for (const [index, [member, value]] of points.entries()) {
    await db.query("INSERT INTO war_result_points (result_id, position, game_name, member_id, points) VALUES ($1, $2, $3, $4, $5)", [id, index + 1, member.username, member.id, value]);
  }
}
const fake = () => {
  const sent: { url: string; body: { content: string; allowed_mentions: unknown } }[] = [];
  const fetcher = (async (url: string | URL, init?: RequestInit) => { sent.push({ url: String(url), body: JSON.parse(String(init?.body)) }); return Response.json({ id: "1" }); }) as typeof fetch;
  return { sent, fetcher };
};

test("only members the Sunday screenshot shows with 0 vials are named, and only them are pinged", async () => {
  await withDatabase(async (db, admin) => {
    const donor = await addMember(db, "donor");
    const zero = await addMember(db, "zero");
    const away = await addMember(db, "away");
    const late = await addMember(db, "late", { joined: "2026-12-09T00:00:00Z" });
    const gone = await addMember(db, "gone", { active: false });
    await addMember(db, "missing from the upload");
    // Away for part of the race: a holiday set on Tuesday, ended on Thursday.
    await db.query("INSERT INTO member_events (id, member_id, kind, detail, created_at) VALUES ($1, $2, 'holiday', '2026-12-20', '2026-12-08T10:00:00Z')", [randomUUID(), away.id]);
    await db.query("INSERT INTO member_events (id, member_id, kind, detail, created_at) VALUES ($1, $2, 'holiday-ended', '', '2026-12-10T10:00:00Z')", [randomUUID(), away.id]);
    await upload(db, admin, SUNDAY, [[donor, 120], [zero, 0], [away, 0], [late, 0], [gone, 0]]);
    assert.deepEqual((await vialsNonDonors(db, MONDAY_NOON))?.map((member) => member.discordId), [zero.discordId]);
    const discord = fake();
    assert.deepEqual(await sendVialsMention({ db, fetcher: discord.fetcher, now: MONDAY_NOON }), { posted: true, members: 1 });
    assert.equal(discord.sent[0].url, "https://discord.com/api/v10/channels/200000000000000002/messages");
    assert.equal(discord.sent[0].body.content, `🧪 **Clan Tech Vials**\n<@${zero.discordId}>\nSunday's screenshot showed no vials from you in last week's race. Please put Clan Tech Vials first in clan missions.`);
    assert.deepEqual(discord.sent[0].body.allowed_mentions, { parse: [], users: [zero.discordId] });
    // This week's plan, once set, is named in the message.
    await setClanDays(admin, { week: THIS_WEEK, days: [1], vials: "donate_amount", vialsAmount: 50 }, db);
    const again = fake();
    await sendVialsMention({ db, fetcher: again.fetcher, now: MONDAY_NOON });
    assert.match(again.sent[0].body.content, /This week's plan is Donate 50 each: please put Clan Tech Vials first in clan missions\.$/);
  });
});

test("no mention without a Sunday upload, in a Hold week, before #war-plan, or with no Hub vials plan", async () => {
  await withDatabase(async (db, admin) => {
    const zero = await addMember(db, "zero");
    // Saturday's upload is a running total: someone may have donated after it.
    await upload(db, admin, "2026-12-12T20:00:00Z", [[zero, 0]]);
    assert.equal(await vialsNonDonors(db, MONDAY_NOON), null);
    await upload(db, admin, SUNDAY, [[zero, 0]]);
    assert.equal((await vialsNonDonors(db, MONDAY_NOON))?.length, 1);
    // This week's plan is Hold all donations: don't ask anyone to donate.
    await setClanDays(admin, { week: THIS_WEEK, days: [1], vials: "hold" }, db);
    assert.equal(await vialsNonDonors(db, MONDAY_NOON), null);
    await setClanDays(admin, { week: THIS_WEEK, days: [1], vials: "donate_all" }, db);
    // Last week's race was a Hold week: nobody was meant to donate.
    await setClanDays(admin, { week: RACE, days: [2, 3], vials: "hold" }, db);
    assert.equal(await vialsNonDonors(db, MONDAY_NOON), null);
    // The race before #war-plan had no Hub vials plan.
    await upload(db, admin, "2026-12-06T09:00:00Z", [[zero, 0]], "2026-11-30");
    assert.equal(await vialsNonDonors(db, new Date("2026-12-07T12:00:00Z")), null);
    const discord = fake();
    assert.deepEqual(await sendVialsMention({ db, fetcher: discord.fetcher, now: MONDAY_NOON }), { posted: false, members: 0 });
    assert.equal(discord.sent.length, 0);
  });
});

test("a long list is split, 40 mentions a message", async () => {
  await withDatabase(async (db, admin) => {
    const members: [Member, number][] = [];
    for (let index = 0; index < 41; index++) members.push([await addMember(db, `m${index}`), 0]);
    await upload(db, admin, SUNDAY, members);
    const discord = fake();
    await sendVialsMention({ db, fetcher: discord.fetcher, now: MONDAY_NOON });
    assert.equal(discord.sent.length, 2);
    assert.equal((discord.sent[1].body.content.match(/<@\d+>/g) ?? []).length, 1);
  });
});

test("a Hold week is left out of vials scoring: the ranking and Top Vial Donor", async () => {
  await withDatabase(async (db, admin) => {
    const donor = await addMember(db, "donor");
    await upload(db, admin, SUNDAY, [[donor, 500]]);
    const before = await contributionRanking(admin, db, MONDAY_NOON);
    assert.equal(before.records.vials, 1);
    assert.ok((await computeAwards(db, "2026-12")).items.some((item) => item.award === "vials"));
    await setClanDays(admin, { week: RACE, days: [2, 3], vials: "hold" }, db);
    assert.equal((await contributionRanking(admin, db, MONDAY_NOON)).records.vials, 0);
    assert.equal((await computeAwards(db, "2026-12")).items.some((item) => item.award === "vials"), false);
  });
});
