import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import type { ContributionRow, Member } from "../src/lib/types";
import { initializeSchema, openDatabase, type Database } from "../src/lib/server/db";
import { memberFromRow } from "../src/lib/server/mappers";
import { slippingTroublemakers, troublemakerChecks, TROUBLEMAKER_GUIDE } from "../src/lib/troublemakers";

async function withDatabase(work: (db: Database) => Promise<void>) {
  const db = await openDatabase({ localPath: "memory://" });
  try { await initializeSchema(db); await work(db); } finally { await db.close(); }
}

async function addMember(db: Database, username: string, role: Member["role"] = "MEMBER"): Promise<Member> {
  const rows = await db.query("INSERT INTO app_members (id,discord_id,username,role) VALUES ($1,$2,$3,$4) RETURNING *", [randomUUID(), randomUUID(), username, role]);
  return memberFromRow(rows[0]);
}

const row = (username: string, score: number, extra: { strikes?: number; troublemaker?: boolean; settling?: boolean; daysInClan?: number } = {}) => ({
  member: { id: username, username, strikes: extra.strikes ?? 0, ...(extra.troublemaker ? { troublemaker: true } : {}) },
  score, settling: extra.settling ?? false, daysInClan: extra.daysInClan ?? 60,
} as unknown as ContributionRow);

test("the Troublemakers guide: 4+ weeks in the clan, a score of 70+ and no strikes", () => {
  assert.deepEqual(TROUBLEMAKER_GUIDE, { days: 28, score: 70, slippingScore: 50 });
  assert.deepEqual(troublemakerChecks({ daysInClan: 40, score: 82, strikes: 0 }), { weeks: true, score: true, strikes: true, all: true });
  assert.deepEqual(troublemakerChecks({ daysInClan: 20, score: 70, strikes: 0 }), { weeks: false, score: true, strikes: true, all: false });
  assert.deepEqual(troublemakerChecks({ daysInClan: 40, score: 69, strikes: 0 }), { weeks: true, score: false, strikes: true, all: false });
  assert.deepEqual(troublemakerChecks({ daysInClan: 40, score: 90, strikes: 1 }), { weeks: true, score: true, strikes: false, all: false });
  // Not scored yet (settling in): the score check isn't met.
  assert.deepEqual(troublemakerChecks({ daysInClan: 10, score: null, strikes: 0 }), { weeks: false, score: false, strikes: true, all: false });
});

test("Troublemakers who are slipping: under 50, or any strike; others and members settling in aren't listed", () => {
  const rows = [
    row("Ana", 45, { troublemaker: true }),
    row("Bo", 80, { troublemaker: true, strikes: 1 }),
    row("Cy", 80, { troublemaker: true }),
    row("Di", 20),
    row("Ed", 0, { troublemaker: true, settling: true }),
  ];
  assert.deepEqual(slippingTroublemakers(rows).map(({ row: item, reasons }) => [item.member.username, reasons]), [
    ["Ana", ["score"]],
    ["Bo", ["strikes"]],
  ]);
});

test("the Discord check marks who has the Turmoil Troublemakers role", async () => {
  const { syncDiscordMembers } = await import("../src/lib/server/discord-sync");
  await withDatabase(async (db) => {
    const leader = await addMember(db, "leader", "ADMIN");
    const trusted = await addMember(db, "trusted");
    const other = await addMember(db, "other");
    let trustedRoles = ["r-clan", "r-trouble"];
    const fetcher = (async (url: string) => new Response(JSON.stringify(url.endsWith("/roles")
      ? [{ id: "r-clan", name: "Turmoil" }, { id: "r-trouble", name: "Turmoil Troublemakers" }]
      : [
        { user: { id: leader.discordId, username: "leader" }, roles: ["r-clan"] },
        { user: { id: trusted.discordId, username: "trusted" }, roles: trustedRoles },
        { user: { id: other.discordId, username: "other" }, roles: ["r-clan"] },
      ]))) as typeof fetch;
    const previous = { token: process.env.DISCORD_BOT_TOKEN, guild: process.env.DISCORD_GUILD_ID };
    const flags = async () => Object.fromEntries((await db.query("SELECT username, troublemaker FROM app_members")).map((item) => [item.username, item.troublemaker]));
    try {
      process.env.DISCORD_BOT_TOKEN = "bot";
      process.env.DISCORD_GUILD_ID = "123";
      await syncDiscordMembers({ db, fetcher });
      assert.deepEqual(await flags(), { leader: false, trusted: true, other: false });
      const [saved] = await db.query("SELECT * FROM app_members WHERE id = $1", [trusted.id]);
      assert.equal(memberFromRow(saved).troublemaker, true);
      // Losing the role on Discord takes it off in the Clan Hub too.
      trustedRoles = ["r-clan"];
      await syncDiscordMembers({ db, fetcher });
      assert.deepEqual(await flags(), { leader: false, trusted: false, other: false });
    } finally {
      for (const [key, value] of [["DISCORD_BOT_TOKEN", previous.token], ["DISCORD_GUILD_ID", previous.guild]] as const) {
        if (value === undefined) delete process.env[key]; else process.env[key] = value;
      }
    }
  });
});

test("each member can see their own standing for the Troublemakers guide", async () => {
  const { myStanding } = await import("../src/lib/server/ranking");
  await withDatabase(async (db) => {
    await addMember(db, "leader", "ADMIN");
    const member = await addMember(db, "member");
    await db.query("UPDATE app_members SET joined_at = NOW() - INTERVAL '60 days'");
    await db.query("UPDATE app_members SET troublemaker = TRUE WHERE id = $1", [member.id]);
    const standing = await myStanding(member, db);
    assert.equal(standing.troublemaker, true);
    assert.equal(standing.strikes, 0);
    assert.ok(standing.daysInClan >= 59);
    assert.equal(typeof standing.score, "number");
  });
});
