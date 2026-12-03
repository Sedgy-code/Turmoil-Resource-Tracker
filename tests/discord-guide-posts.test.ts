import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, afterEach, before, test } from "node:test";
import { guideChannel, guideMessages } from "../src/lib/discord-guides";
import { initializeSchema, openDatabase, type Database } from "../src/lib/server/db";
import { findGuideChannel, guideHash, loadGuidePosts, postGuideChannel, resetGuideOwnerCache } from "../src/lib/server/discord-guides";
import { ApiError } from "../src/lib/server/errors";
import { memberFromRow } from "../src/lib/server/mappers";
import type { Member } from "../src/lib/types";

/**
 * A pretend Discord: it remembers which messages "the bot" posted, refuses to touch any other
 * message, and records every call. Nothing goes over the network.
 */
class FakeDiscord {
  calls: { method: string; path: string; body: Record<string, unknown> | null }[] = [];
  channels = [
    { id: "c-about", name: "📜・about-us", type: 0 },
    { id: "c-asc", name: "🌟-ascension-guide", type: 0 },
    { id: "c-forge", name: "⚒️・forge-guide", type: 0 },
    { id: "c-game", name: "🎮-game-guide", type: 0 },
    { id: "c-rewards", name: "🎁-rewards-guide", type: 0 },
    { id: "c-voice", name: "about-us", type: 2 },
    { id: "c-chat", name: "clan-chat", type: 0 },
  ];
  ownerId = "owner-discord";
  /** Messages in each channel, by id: who wrote them. */
  messages = new Map<string, { channel: string; author: "bot" | "sapphire" }>([["sapphire-1", { channel: "c-about", author: "sapphire" }]]);
  next = 1;
  /** Discord answers "slow down" to every new message. */
  rateLimited = false;
  fetcher = (async (url: string, init: RequestInit = {}) => {
    const method = String(init.method ?? "GET");
    const path = url.replace("https://discord.com/api/v10", "");
    this.calls.push({ method, path, body: init.body ? JSON.parse(String(init.body)) : null });
    assert.equal((init.headers as Record<string, string>).Authorization, "Bot bot-token");
    if (method === "GET" && path === "/guilds/guild-1") return Response.json({ id: "guild-1", owner_id: this.ownerId });
    if (method === "GET" && path === "/guilds/guild-1/channels") return Response.json(this.channels);
    const create = /^\/channels\/([^/]+)\/messages$/.exec(path);
    if (create && method === "POST") {
      if (this.rateLimited) return Response.json({ message: "You are being rate limited.", retry_after: 0.01 }, { status: 429 });
      const id = `bot-${this.next++}`;
      this.messages.set(id, { channel: create[1], author: "bot" });
      return Response.json({ id });
    }
    const one = /^\/channels\/([^/]+)\/messages\/([^/]+)$/.exec(path);
    if (one) {
      const message = this.messages.get(one[2]);
      if (!message || message.channel !== one[1]) return Response.json({ message: "Unknown Message", code: 10008 }, { status: 404 });
      if (message.author !== "bot") return Response.json({ message: "Cannot edit a message authored by another user", code: 50005 }, { status: 403 });
      if (method === "DELETE") { this.messages.delete(one[2]); return new Response(null, { status: 204 }); }
      if (method === "PATCH") return Response.json({ id: one[2] });
    }
    return Response.json({ message: "Not found" }, { status: 404 });
  }) as unknown as typeof fetch;
  messageCalls = () => this.calls.filter((call) => call.path.includes("/messages"));
  botMessages = (channel: string) => [...this.messages].filter(([, message]) => message.channel === channel && message.author === "bot").map(([id]) => id);
}

let db: Database;
let discord: FakeDiscord;
const previous = { ...process.env };
let owner: Member;
let leader: Member;
let member: Member;

async function addMember(discordId: string, role: "ADMIN" | "MEMBER"): Promise<Member> {
  const rows = await db.query("INSERT INTO app_members (id, discord_id, username, role) VALUES ($1, $2, $3, $4) RETURNING *", [randomUUID(), discordId, `user-${discordId}`, role]);
  return memberFromRow(rows[0]);
}
const code = (expected: string) => (error: unknown) => error instanceof ApiError && error.code === expected;
const deps = () => ({ db, fetcher: discord.fetcher });
const status = async (actor: Member, key: string) => (await loadGuidePosts(actor, deps())).channels.find((entry) => entry.key === key)!.status;

before(async () => {
  Object.assign(process.env, { NODE_ENV: "test", DISCORD_BOT_TOKEN: "bot-token", DISCORD_GUILD_ID: "guild-1" });
  delete process.env.DEMO_MODE;
  delete process.env.INITIAL_ADMIN_DISCORD_ID;
  db = await openDatabase({ localPath: "memory://" });
  await initializeSchema(db);
  owner = await addMember("owner-discord", "ADMIN");
  leader = await addMember("officer-discord", "ADMIN");
  member = await addMember("member-discord", "MEMBER");
});
afterEach(async () => {
  await db.query("DELETE FROM discord_guide_posts");
  resetGuideOwnerCache();
  delete process.env.INITIAL_ADMIN_DISCORD_ID;
  delete process.env.DISCORD_ABOUT_US_CHANNEL_ID;
  delete process.env.DEMO_MODE;
});
after(async () => {
  await db.close();
  process.env = previous;
});

test("members can't see the screen or post", async () => {
  discord = new FakeDiscord();
  await assert.rejects(loadGuidePosts(member, deps()), code("ADMIN_REQUIRED"));
  await assert.rejects(postGuideChannel(member, "aboutUs", deps()), code("ADMIN_REQUIRED"));
  assert.equal(discord.messageCalls().length, 0);
});

test("leaders see every channel as not posted yet; only the Discord server's owner may post", async () => {
  discord = new FakeDiscord();
  const forLeader = await loadGuidePosts(leader, deps());
  assert.equal(forLeader.canPost, false);
  assert.deepEqual(forLeader.channels.map((entry) => [entry.key, entry.name, entry.status]), [
    ["aboutUs", "about-us", "new"], ["ascension", "ascension-guide", "new"], ["forge", "forge-guide", "new"], ["game", "game-guide", "new"], ["rewards", "rewards-guide", "new"],
  ]);
  await assert.rejects(postGuideChannel(leader, "aboutUs", deps()), code("OWNER_REQUIRED"));
  assert.equal(discord.messageCalls().length, 0);
  assert.equal((await loadGuidePosts(owner, deps())).canPost, true);
});

test("the Hub's first leader (INITIAL_ADMIN_DISCORD_ID) counts as the owner too", async () => {
  discord = new FakeDiscord();
  discord.ownerId = "someone-else";
  assert.equal((await loadGuidePosts(owner, deps())).canPost, false);
  resetGuideOwnerCache();
  process.env.INITIAL_ADMIN_DISCORD_ID = "officer-discord";
  assert.equal((await loadGuidePosts(leader, deps())).canPost, true);
});

test("posting finds the channel by name, posts the messages in order with no pings, then it's up to date", async () => {
  discord = new FakeDiscord();
  const result = await postGuideChannel(owner, "game", deps());
  assert.deepEqual([result.posted, result.edited, result.deleted], [3, 0, 0]);
  const posts = discord.messageCalls();
  assert.ok(posts.every((call) => call.method === "POST" && call.path === "/channels/c-game/messages"));
  assert.deepEqual(posts.map((call) => call.body), guideMessages(guideChannel("game")!));
  assert.ok(posts.every((call) => JSON.stringify(call.body!.allowed_mentions) === JSON.stringify({ parse: [] })));
  assert.equal(await status(owner, "game"), "current");

  // Pressing again sends nothing.
  discord.calls = [];
  const again = await postGuideChannel(owner, "game", deps());
  assert.equal(again.upToDate, true);
  assert.equal(discord.messageCalls().length, 0);
});

test("a changed post is edited in place, and Sapphire's old post is never touched", async () => {
  discord = new FakeDiscord();
  await postGuideChannel(owner, "aboutUs", deps());
  const [id] = discord.botMessages("c-about");
  await db.query("UPDATE discord_guide_posts SET content_hash = 'older' WHERE channel_key = 'aboutUs'");
  assert.equal(await status(owner, "aboutUs"), "changed");
  discord.calls = [];
  const result = await postGuideChannel(owner, "aboutUs", deps());
  assert.deepEqual([result.posted, result.edited, result.deleted], [0, 1, 0]);
  assert.deepEqual(discord.messageCalls().map((call) => [call.method, call.path]), [["PATCH", `/channels/c-about/messages/${id}`]]);
  assert.deepEqual(discord.messageCalls()[0].body!.allowed_mentions, { parse: [] });
  assert.ok(discord.messages.has("sapphire-1"));
  assert.equal(await status(owner, "aboutUs"), "current");
});

test("when the posts need fewer messages than before, the bot's extra ones are removed", async () => {
  discord = new FakeDiscord();
  await postGuideChannel(owner, "forge", deps());
  // Pretend an earlier version had two messages.
  const extra = "bot-extra";
  discord.messages.set(extra, { channel: "c-forge", author: "bot" });
  const [first] = discord.botMessages("c-forge");
  await db.query("UPDATE discord_guide_posts SET content_hash = 'older', message_ids = $1 WHERE channel_key = 'forge'", [JSON.stringify([first, extra])]);
  discord.calls = [];
  const result = await postGuideChannel(owner, "forge", deps());
  assert.deepEqual([result.posted, result.edited, result.deleted], [0, 1, 1]);
  assert.deepEqual(discord.messageCalls().map((call) => call.method), ["PATCH", "DELETE"]);
  assert.deepEqual(discord.botMessages("c-forge"), [first]);
});

test("if one of the bot's messages was deleted by hand, it and the ones after it are posted again so the order stays right", async () => {
  discord = new FakeDiscord();
  await postGuideChannel(owner, "game", deps());
  const [first, second, third] = discord.botMessages("c-game");
  discord.messages.delete(second);
  await db.query("UPDATE discord_guide_posts SET content_hash = 'older' WHERE channel_key = 'game'");
  discord.calls = [];
  const result = await postGuideChannel(owner, "game", deps());
  assert.deepEqual(discord.messageCalls().map((call) => call.method), ["PATCH", "PATCH", "DELETE", "POST", "POST"]);
  assert.deepEqual([result.posted, result.edited, result.deleted], [2, 1, 1]);
  assert.ok(!discord.messages.has(third));
  const stored = await db.query("SELECT message_ids FROM discord_guide_posts WHERE channel_key = 'game'");
  const ids = JSON.parse(String(stored[0].message_ids)) as string[];
  assert.equal(ids[0], first);
  assert.deepEqual(ids, discord.botMessages("c-game"));
});

test("posting never edits or deletes a message that isn't the bot's", async () => {
  discord = new FakeDiscord();
  // Even a stored id that turns out not to be the bot's: Discord refuses, and the post stops with a clear error.
  await db.query("INSERT INTO discord_guide_posts (channel_key, channel_id, message_ids, content_hash) VALUES ('aboutUs', 'c-about', $1, 'older')", [JSON.stringify(["sapphire-1"])]);
  await assert.rejects(postGuideChannel(owner, "aboutUs", deps()), code("GUIDE_POST_FAILED"));
  assert.ok(discord.messages.has("sapphire-1"));
  assert.ok(!discord.calls.some((call) => call.method === "DELETE"));
});

test("channels are matched by name ignoring the emoji, with a clear error for none or several, and an id can be set instead", async () => {
  const channels = [
    { id: "1", name: "📜・about-us", type: 0 },
    { id: "2", name: "about-us-old", type: 0 },
    { id: "3", name: "Forge Guide", type: 5 },
    { id: "4", name: "game-guide", type: 0 },
    { id: "5", name: "🎮 game-guide", type: 0 },
  ];
  assert.equal(findGuideChannel(channels, guideChannel("aboutUs")!).id, "1");
  assert.equal(findGuideChannel(channels, guideChannel("forge")!).id, "3");
  assert.throws(() => findGuideChannel(channels, guideChannel("game")!), code("GUIDE_CHANNEL_AMBIGUOUS"));
  assert.throws(() => findGuideChannel(channels, guideChannel("rewards")!), code("GUIDE_CHANNEL_NOT_FOUND"));

  discord = new FakeDiscord();
  process.env.DISCORD_ABOUT_US_CHANNEL_ID = "c-chat";
  await postGuideChannel(owner, "aboutUs", deps());
  assert.ok(discord.messageCalls().every((call) => call.path.startsWith("/channels/c-chat/")));
  assert.ok(!discord.calls.some((call) => call.path.endsWith("/channels")));
});

test("demo mode never sends anything to Discord", async () => {
  discord = new FakeDiscord();
  process.env.DEMO_MODE = "true";
  const state = await loadGuidePosts(owner, deps());
  assert.equal(state.demo, true);
  await assert.rejects(postGuideChannel(owner, "aboutUs", deps()), code("DEMO_MODE"));
  assert.equal(discord.calls.length, 0);
});

test("the content hash changes when a post's text or pictures change", () => {
  const about = guideChannel("aboutUs")!;
  const changed = { ...about, messages: [[...about.messages[0].slice(0, 5), { ...about.messages[0][5], description: "👑 Clan Leader - Someone" }]] };
  assert.equal(guideHash(about), guideHash(about));
  assert.notEqual(guideHash(about), guideHash(changed));
});

test("when Discord says to slow down, the post waits and tries once more, then stops with an error", async () => {
  discord = new FakeDiscord();
  discord.rateLimited = true;
  await assert.rejects(postGuideChannel(owner, "aboutUs", deps()), code("GUIDE_POST_FAILED"));
  assert.equal(discord.messageCalls().filter((call) => call.method === "POST").length, 2);
  assert.equal(await status(owner, "aboutUs"), "new");
});

test("a failed post is written to the server log with its reason, so it never fails silently", async () => {
  discord = new FakeDiscord();
  const logged: string[] = [];
  const original = console.warn;
  console.warn = (...parts: unknown[]) => { logged.push(parts.join(" ")); };
  try {
    await assert.rejects(postGuideChannel(leader, "aboutUs", deps()), code("OWNER_REQUIRED"));
  } finally { console.warn = original; }
  assert.equal(logged.length, 1);
  assert.match(logged[0], /aboutUs/);
  assert.match(logged[0], /OWNER_REQUIRED/);
  assert.match(logged[0], /Only the clan owner can post these/);
});
