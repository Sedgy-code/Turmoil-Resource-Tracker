import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { test } from "node:test";
import { canRetry, connectionFailure, isReadOnlyStatement, retryingPostgres } from "../src/lib/server/db-retry";

const lost = () => new Error("Connection terminated unexpectedly");
const reset = () => Object.assign(new Error("read ECONNRESET"), { code: "ECONNRESET" });
const connectTimeout = () => new Error("timeout exceeded when trying to connect");
const duplicate = () => Object.assign(new Error('duplicate key value violates unique constraint "app_members_discord_id_key"'), { code: "23505", severity: "ERROR" });

test("a dropped, refused or timed-out connection counts as a connection problem; a query mistake doesn't", () => {
  for (const error of [
    lost(),
    reset(),
    connectTimeout(),
    new Error("Client has encountered a connection error and is not queryable"),
    Object.assign(new Error("connect ECONNREFUSED 127.0.0.1:5432"), { code: "ECONNREFUSED" }),
    Object.assign(new Error("terminating connection due to administrator command"), { code: "57P01", severity: "FATAL" }),
    Object.assign(new Error("connection failure"), { code: "08006", severity: "FATAL" }),
  ]) assert.ok(connectionFailure(error), String(error));
  assert.equal(connectionFailure(connectTimeout())?.kind, "timeout");
  for (const error of [duplicate(), new TypeError("Cannot read properties of undefined"), Object.assign(new Error("relation does not exist"), { code: "42P01" }), "text", null, undefined])
    assert.equal(connectionFailure(error), undefined, String(error));
});

test("only plain reads count as safe to run twice", () => {
  for (const sql of [
    "SELECT * FROM app_members WHERE id = $1",
    "  select role from app_members",
    "-- the live week\nSELECT 1",
    "/* totals */ SELECT SUM(amount) FROM banks",
    "WITH week AS (SELECT 1 AS n) SELECT n FROM week",
    "SELECT updated_at, last_update FROM app_settings",
  ]) assert.equal(isReadOnlyStatement(sql), true, sql);
  for (const sql of [
    "INSERT INTO app_members (id) VALUES ($1)",
    "UPDATE app_members SET role = $1",
    "DELETE FROM auth_sessions WHERE expires_at < NOW()",
    "WITH gone AS (DELETE FROM auth_sessions RETURNING *) SELECT COUNT(*) FROM gone",
    "SELECT * FROM app_members WHERE id = $1 FOR UPDATE",
    "SELECT * FROM snipe_plans FOR SHARE",
    "SELECT * INTO members_copy FROM app_members",
    "SELECT nextval('ids')",
    "SELECT pg_advisory_xact_lock(74190318)",
    "SELECT set_config('app.user', $1, false)",
    "BEGIN",
    "CREATE TABLE IF NOT EXISTS t (id INTEGER)",
  ]) assert.equal(isReadOnlyStatement(sql), false, sql);
});

test("the retry rules: once, for connection problems, and a change only if it was never sent", () => {
  const insert = "INSERT INTO banks (member_id) VALUES ($1)";
  const read = "SELECT * FROM banks";
  // Nothing was sent yet: safe for anything.
  assert.equal(canRetry(reset(), { phase: "connect" }, 0), true);
  assert.equal(canRetry(lost(), { phase: "begin" }, 0), true);
  // Sent: only a read may run again.
  assert.equal(canRetry(lost(), { phase: "query", sql: read }, 0), true);
  assert.equal(canRetry(lost(), { phase: "query", sql: insert }, 0), false);
  // Never twice, never for a mistake in the query, never after waiting out a timeout.
  assert.equal(canRetry(lost(), { phase: "query", sql: read }, 1), false);
  assert.equal(canRetry(duplicate(), { phase: "query", sql: read }, 0), false);
  assert.equal(canRetry(connectTimeout(), { phase: "connect" }, 0), false);
});

type Script = (sql: string, client: FakeClient) => Promise<Record<string, unknown>[]> | Record<string, unknown>[];
const fine: Script = () => [{ ok: 1 }];

/** Stands in for a pg client: it emits "error" when its connection drops, like pg does. */
class FakeClient extends EventEmitter {
  ran: string[] = [];
  released: (boolean | undefined)[] = [];
  /** An "error" event nobody listened to: in pg that crashes the server. */
  unheard = 0;
  queryable = true;
  constructor(private pool: FakePool, private script: Script) { super(); }
  drop(error: Error = lost()) {
    this.queryable = false;
    if (this.listenerCount("error") === 0) this.unheard++;
    else this.emit("error", error);
  }
  async query(sql: string) {
    if (!this.queryable) throw new Error("Client has encountered a connection error and is not queryable");
    this.ran.push(sql);
    return { rows: await this.script(sql, this) };
  }
  release(destroy?: boolean) {
    this.released.push(destroy);
    if (!destroy) this.pool.idle.push(this);
  }
}

/** Stands in for pg's Pool: hands out the most recent idle client, else a new one. */
class FakePool {
  idle: FakeClient[] = [];
  created: FakeClient[] = [];
  connectErrors: Error[] = [];
  constructor(private scripts: Script[] = []) {}
  async connect() {
    const error = this.connectErrors.shift();
    if (error) throw error;
    const reused = this.idle.pop();
    if (reused) return reused;
    const client = new FakeClient(this, this.scripts.shift() ?? fine);
    this.created.push(client);
    return client;
  }
}
/** A query that loses its connection: pg reports the drop as an "error" event and fails the query. */
const dropsOn = (statement: string, then: Script = fine): Script => (sql, client) => {
  if (sql.startsWith(statement)) {
    client.drop();
    throw lost();
  }
  return then(sql, client);
};

function setup(scripts: Script[] = []) {
  const pool = new FakePool(scripts);
  const logs: string[] = [];
  let clock = 1_000_000;
  const db = retryingPostgres(pool, { idleTimeoutMs: 10_000, maxConnections: 5, now: () => clock, log: (line) => logs.push(line) });
  return { pool, logs, db, wait: (ms: number) => { clock += ms; } };
}
const statements = (pool: FakePool) => pool.created.flatMap((client) => client.ran);

test("a read whose connection drops runs once more on a new connection", async () => {
  const { pool, logs, db } = setup([dropsOn("SELECT")]);
  assert.deepEqual(await db.query("SELECT * FROM banks"), [{ ok: 1 }]);
  assert.deepEqual(statements(pool), ["SELECT * FROM banks", "SELECT * FROM banks"]);
  assert.deepEqual(pool.created[0].released, [true], "the broken connection is thrown away");
  assert.equal(pool.created[0].unheard, 0, "the drop was listened to, so it can't crash the server");
  assert.match(logs.join("\n"), /^Trying once more on a new connection: database connection lost$/);
});

test("a change whose connection drops after it was sent is not run again", async () => {
  const { pool, db } = setup([dropsOn("INSERT")]);
  await assert.rejects(db.query("INSERT INTO banks (member_id) VALUES ($1)", ["m1"]), /Connection terminated unexpectedly/);
  assert.deepEqual(statements(pool), ["INSERT INTO banks (member_id) VALUES ($1)"]);
  assert.deepEqual(pool.created[0].released, [true]);
});

test("anything is retried when the connection failed before the query was sent", async () => {
  const { pool, db } = setup();
  pool.connectErrors.push(reset());
  await db.query("INSERT INTO banks (member_id) VALUES ($1)", ["m1"]);
  assert.deepEqual(statements(pool), ["INSERT INTO banks (member_id) VALUES ($1)"]);
});

test("a timed-out connection isn't retried, so nobody waits twice as long", async () => {
  const { pool, db } = setup();
  pool.connectErrors.push(connectTimeout());
  await assert.rejects(db.query("SELECT 1"), /timeout exceeded/);
  assert.equal(pool.created.length, 0);
});

test("it tries once more at most", async () => {
  const { pool, db } = setup([dropsOn("SELECT"), dropsOn("SELECT"), fine]);
  await assert.rejects(db.query("SELECT 1"), /Connection terminated unexpectedly/);
  assert.equal(statements(pool).length, 2);
});

test("a mistake in a query is not retried, and its connection is kept", async () => {
  const { pool, db } = setup([() => { throw duplicate(); }]);
  await assert.rejects(db.query("SELECT 1"), /duplicate key/);
  assert.deepEqual(statements(pool), ["SELECT 1"]);
  assert.deepEqual(pool.created[0].released, [undefined]);
});

test("a transaction whose BEGIN hits a dropped connection starts again, and its work runs once", async () => {
  const { pool, db } = setup([dropsOn("BEGIN")]);
  let runs = 0;
  const result = await db.transaction(async (tx) => {
    runs++;
    await tx.query("INSERT INTO banks (member_id) VALUES ($1)", ["m1"]);
    return "saved";
  });
  assert.equal(result, "saved");
  assert.equal(runs, 1);
  assert.deepEqual(pool.created[1].ran, ["BEGIN", "INSERT INTO banks (member_id) VALUES ($1)", "COMMIT"]);
});

test("a transaction that fails part-way is not run again, and keeps its own error when ROLLBACK can't run", async () => {
  const { pool, db } = setup([dropsOn("INSERT")]);
  let runs = 0;
  await assert.rejects(
    db.transaction(async (tx) => {
      runs++;
      await tx.query("INSERT INTO banks (member_id) VALUES ($1)", ["m1"]);
    }),
    /Connection terminated unexpectedly/,
  );
  assert.equal(runs, 1);
  assert.deepEqual(pool.created[0].released, [true]);
  assert.equal(pool.created.length, 1);
});

test("a transaction that fails for its own reasons is rolled back and its connection kept", async () => {
  const { pool, db } = setup();
  await assert.rejects(db.transaction(async () => { throw new Error("not allowed"); }), /not allowed/);
  assert.deepEqual(pool.created[0].ran, ["BEGIN", "ROLLBACK"]);
  assert.deepEqual(pool.created[0].released, [undefined]);
});

test("a connection that drops while a transaction holds it doesn't crash the server", async () => {
  const { pool, db } = setup();
  await assert.rejects(
    db.transaction(async (tx) => {
      await tx.query("SELECT 1");
      pool.created[0].drop(); // the connection goes while the Hub works on something else
      await tx.query("UPDATE banks SET amount = 1");
    }),
    /not queryable/,
  );
  assert.equal(pool.created[0].unheard, 0);
  assert.deepEqual(pool.created[0].released, [true]);
});

test("a connection left idle past the idle timeout is replaced before use (the server was paused)", async () => {
  const { pool, db, wait } = setup();
  await db.query("SELECT 1");
  wait(5_000);
  await db.query("SELECT 2");
  assert.equal(pool.created.length, 1, "a connection idle for 5 s is reused");
  wait(60_000); // paused: pg's own idle timer couldn't run
  await db.query("INSERT INTO banks (member_id) VALUES ($1)", ["m1"]);
  assert.equal(pool.created.length, 2);
  assert.deepEqual(pool.created[0].ran, ["SELECT 1", "SELECT 2"]);
  assert.deepEqual(pool.created[0].released, [undefined, undefined, true]);
  assert.deepEqual(pool.created[1].ran, ["INSERT INTO banks (member_id) VALUES ($1)"]);
});

test("the retry gets a new connection, not another idle one that may have dropped too", async () => {
  const { pool, db } = setup([fine, fine, fine]);
  // Two connections left idle by two requests at once.
  await Promise.all([db.query("SELECT 1"), db.query("SELECT 2")]);
  assert.equal(pool.idle.length, 2);
  for (const client of pool.created) client.queryable = false; // both dropped quietly
  assert.deepEqual(await db.query("SELECT 3"), [{ ok: 1 }]);
  assert.equal(pool.created.length, 3);
  assert.deepEqual(pool.created[2].ran, ["SELECT 3"]);
  assert.ok(pool.created.slice(0, 2).every((client) => client.released.at(-1) === true));
});
