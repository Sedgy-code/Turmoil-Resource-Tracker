import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import type { Member } from "../src/lib/types";
import { initializeSchema, openDatabase, type Database } from "../src/lib/server/db";
import { memberFromRow } from "../src/lib/server/mappers";
import { sendWatchMessages, watchMessage } from "../src/lib/server/watch-messages";
import { useTestRates } from "./legacy-rates";

const NOW = new Date("2026-10-13T00:15:00Z");

async function withDatabase(work: (db: Database) => Promise<void>) {
  const db = await openDatabase({ localPath: "memory://" });
  try { await initializeSchema(db); await useTestRates(db); await work(db); } finally { await db.close(); }
}
async function addMember(db: Database, username: string): Promise<Member> {
  const rows = await db.query("INSERT INTO app_members (id,discord_id,username,role) VALUES ($1,$2,$3,'MEMBER') RETURNING *", [randomUUID(), String(Math.floor(Math.random() * 1e15)), username]);
  return memberFromRow(rows[0]);
}

test("the warning names each list the member is on, and says they may be removed", () => {
  const both = watchMessage(["low", "hoarding"], "https://hub.example/standings");
  assert.match(both, /Needs to step up/);
  assert.match(both, /Hoarding/);
  assert.match(both, /may be removed from the clan/);
  assert.match(both, /https:\/\/hub\.example\/standings/);
  assert.doesNotMatch(watchMessage(["low"], "x"), /Hoarding/);
});

test("flagged members get one private message a week, and leaders get the list", async () => {
  await withDatabase(async (db) => {
    const fine = await addMember(db, "Fine");
    const sent: { url: string; body: string }[] = [];
    const fetcher = (async (url: string, init?: RequestInit) => {
      sent.push({ url: String(url), body: String(init?.body ?? "") });
      return new Response(JSON.stringify({ id: "123" }), { status: 200 });
    }) as typeof fetch;
    const flagged = [{ member: fine, reasons: ["low" as const] }];
    const first = await sendWatchMessages({ db, fetcher, now: NOW, token: "t", flagged });
    assert.deepEqual(first.messaged, ["Fine"]);
    assert.ok(sent.some((call) => call.body.includes("Needs to step up")));
    assert.ok(sent.some((call) => call.url.includes("/channels/") && call.body.includes("Fine")));
    // The same week again: nobody is messaged twice.
    const again = await sendWatchMessages({ db, fetcher, now: NOW, token: "t", flagged });
    assert.deepEqual(again.messaged, []);
    // Nobody flagged: nothing is sent.
    sent.length = 0;
    const none = await sendWatchMessages({ db, fetcher, now: new Date("2026-10-20T00:15:00Z"), token: "t", flagged: [] });
    assert.deepEqual([none.messaged, sent.length], [[], 0]);
  });
});
