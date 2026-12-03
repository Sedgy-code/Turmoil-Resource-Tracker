import assert from "node:assert/strict";
import { test } from "node:test";
import { RETRY_WAIT_MS, tryTwice } from "../src/lib/try-twice";

/** A failed request as the tracker's api() reports it: no status when the connection itself failed. */
const failure = (message: string, status?: number) => Object.assign(new Error(message), status === undefined ? {} : { status });

test("opening the Hub tries once more, after a short wait, when the connection or the server fails", async () => {
  for (const first of [failure("offline"), failure("server error", 500), failure("unavailable", 503)]) {
    let calls = 0;
    const waits: number[] = [];
    const result = await tryTwice(async () => {
      calls++;
      if (calls === 1) throw first;
      return "session";
    }, async (ms) => { waits.push(ms); });
    assert.equal(result, "session", first.message);
    assert.equal(calls, 2, first.message);
    assert.deepEqual(waits, [RETRY_WAIT_MS]);
  }
  assert.ok(RETRY_WAIT_MS >= 500 && RETRY_WAIT_MS <= 2000, "long enough to help, short enough not to notice");
});

test("sign-in problems and other refusals are not retried", async () => {
  for (const status of [400, 401, 403, 404, 429]) {
    let calls = 0;
    await assert.rejects(tryTwice(async () => { calls++; throw failure("refused", status); }, async () => {}), /refused/);
    assert.equal(calls, 1, String(status));
  }
});

test("when the second try fails too, its error is the one shown", async () => {
  let calls = 0;
  await assert.rejects(
    tryTwice(async () => { calls++; throw failure(calls === 1 ? "first" : "second", 500); }, async () => {}),
    /second/,
  );
  assert.equal(calls, 2);
});
