import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import type { Member } from "../src/lib/types";
import { initializeSchema, openDatabase, type Database } from "../src/lib/server/db";
import { memberFromRow } from "../src/lib/server/mappers";
import { LEADERSHIP_ROLE_NAMES, LEADERSHIP_TAGS } from "../src/lib/leadership-titles";
import { GUIDE_CHANNELS } from "../src/lib/discord-guides";

async function withDatabase(work: (db: Database) => Promise<void>) {
  const db = await openDatabase({ localPath: "memory://" });
  try { await initializeSchema(db); await work(db); } finally { await db.close(); }
}

async function addMember(db: Database, username: string, role: Member["role"] = "MEMBER"): Promise<Member> {
  const rows = await db.query("INSERT INTO app_members (id,discord_id,username,role) VALUES ($1,$2,$3,$4) RETURNING *", [randomUUID(), randomUUID(), username, role]);
  return memberFromRow(rows[0]);
}

test("leadership tags come from the Clan Leader, Officers and Clan Strategy and Policy Advisor roles", () => {
  assert.deepEqual(LEADERSHIP_ROLE_NAMES, { LEADER: "Clan Leader", OFFICER: "Officers", ADVISOR: "Clan Strategy and Policy Advisor" });
  assert.deepEqual(Object.fromEntries(Object.entries(LEADERSHIP_TAGS).map(([key, tag]) => [key, tag.label])), {
    LEADER: "Leader", OFFICER: "Officer", ADVISOR: "Clan Strategy and Policy Advisor",
  });
});

test("each tag shows the same icon as its Discord role", async () => {
  const { existsSync } = await import("node:fs");
  const { TROUBLEMAKER_ICON } = await import("../src/lib/troublemakers");
  assert.deepEqual(Object.fromEntries(Object.entries(LEADERSHIP_TAGS).map(([key, tag]) => [key, tag.icon])), {
    LEADER: "/roles/leader.svg", OFFICER: "/roles/officer.svg", ADVISOR: "/roles/advisor.svg",
  });
  assert.equal(TROUBLEMAKER_ICON, "/roles/troublemaker.svg");
  for (const icon of [...Object.values(LEADERSHIP_TAGS).map((tag) => tag.icon), TROUBLEMAKER_ICON]) assert.ok(existsSync(`public${icon}`), icon);
});

test("the Discord check gives each leader their title, highest first, and takes it off when the role goes", async () => {
  const { syncDiscordMembers } = await import("../src/lib/server/discord-sync");
  await withDatabase(async (db) => {
    const leader = await addMember(db, "leader", "ADMIN");
    const officer = await addMember(db, "officer");
    const advisor = await addMember(db, "advisor");
    const other = await addMember(db, "other");
    let advisorRoles = ["r-clan", "r-advisor"];
    const fetcher = (async (url: string) => new Response(JSON.stringify(url.endsWith("/roles")
      ? [{ id: "r-clan", name: "Turmoil" }, { id: "r-leader", name: "Clan Leader" }, { id: "r-officer", name: "Officers" }, { id: "r-advisor", name: "Clan Strategy and Policy Advisor" }]
      : [
        // Holding two leadership roles shows only the highest.
        { user: { id: leader.discordId, username: "leader" }, roles: ["r-clan", "r-officer", "r-leader"] },
        { user: { id: officer.discordId, username: "officer" }, roles: ["r-clan", "r-officer"] },
        { user: { id: advisor.discordId, username: "advisor" }, roles: advisorRoles },
        { user: { id: other.discordId, username: "other" }, roles: ["r-clan"] },
      ]))) as typeof fetch;
    const previous = { token: process.env.DISCORD_BOT_TOKEN, guild: process.env.DISCORD_GUILD_ID };
    const titles = async () => Object.fromEntries((await db.query("SELECT * FROM app_members")).map((item) => [item.username, memberFromRow(item).leadershipTitle ?? null]));
    try {
      process.env.DISCORD_BOT_TOKEN = "bot";
      process.env.DISCORD_GUILD_ID = "123";
      await syncDiscordMembers({ db, fetcher });
      assert.deepEqual(await titles(), { leader: "LEADER", officer: "OFFICER", advisor: "ADVISOR", other: null });
      advisorRoles = ["r-clan"];
      await syncDiscordMembers({ db, fetcher });
      assert.deepEqual(await titles(), { leader: "LEADER", officer: "OFFICER", advisor: null, other: null });
    } finally {
      for (const [key, value] of [["DISCORD_BOT_TOKEN", previous.token], ["DISCORD_GUILD_ID", previous.guild]] as const) {
        if (value === undefined) delete process.env[key]; else process.env[key] = value;
      }
    }
  });
});

test("the #about-us welcome post lists the leader, officers and advisors", () => {
  const aboutUs = GUIDE_CHANNELS.find((channel) => channel.key === "aboutUs")!;
  const leadership = aboutUs.messages[0].at(-1)!;
  assert.equal(leadership.description, [
    "👑 Clan Leader - Sedgy",
    "🪖 Officers - JBUC10 / Braxie",
    "🧭 Clan Strategy and Policy Advisors - RoyHuhMeah / TeddyFergo",
  ].join("\n"));
});
