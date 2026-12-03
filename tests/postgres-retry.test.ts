import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { openDatabase } from "../src/lib/server/db";

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

test("on a real PostgreSQL, dropped connections don't stop the server, reads run again and changes never run twice", {
  skip: !process.env.TEST_DATABASE_URL,
  timeout: 60_000,
}, async () => {
  // Only this test's own connections are closed: they carry their own application name.
  const name = `retry_test_${randomUUID().replaceAll("-", "")}`;
  const url = new URL(process.env.TEST_DATABASE_URL!);
  url.searchParams.set("application_name", name);
  const control = await openDatabase({ url: process.env.TEST_DATABASE_URL! });
  const db = await openDatabase({ url: url.toString() });
  const table = `retry_probe_${name}`;
  /** Closes this test's connections the way the database closing them would (FATAL 57P01). */
  const closeConnections = () => control.query("SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE application_name = $1", [name]);
  const saved = async () => Number((await control.query<{ n: number }>(`SELECT COUNT(*)::int AS n FROM ${table}`))[0].n);
  const warnings = console.warn;
  console.warn = () => {};
  try {
    await control.query(`CREATE TABLE ${table} (id SERIAL PRIMARY KEY, note TEXT)`);

    // A connection waiting in the pool is closed: the next request opens a new one.
    await db.query("SELECT 1");
    await closeConnections();
    await pause(300);
    assert.deepEqual(await db.query("SELECT 1 AS ok"), [{ ok: 1 }]);

    // A read whose connection is closed while it runs is run again.
    const read = db.query("SELECT pg_sleep(1)");
    await pause(300);
    await closeConnections();
    await read;

    // A change whose connection is closed while it runs is not sent again.
    const write = db.query(`INSERT INTO ${table} (note) SELECT 'slow' FROM pg_sleep(1)`);
    await pause(300);
    await closeConnections();
    await assert.rejects(write);
    assert.equal(await saved(), 0);

    // A transaction whose connection is closed between its queries fails cleanly and saves nothing.
    await assert.rejects(db.transaction(async (tx) => {
      await tx.query(`INSERT INTO ${table} (note) VALUES ('in a transaction')`);
      await closeConnections();
      await pause(300);
      await tx.query("SELECT 1");
    }));
    assert.equal(await saved(), 0);
    assert.deepEqual(await db.query("SELECT 1 AS ok"), [{ ok: 1 }]);
  } finally {
    console.warn = warnings;
    await control.query(`DROP TABLE IF EXISTS ${table}`).catch(() => {});
    await db.close();
    await control.close();
  }
});
