import assert from "node:assert/strict";
import { test } from "node:test";
import { errorResponse } from "../src/lib/server/errors";

/** What errorResponse writes to the server log (what Vercel shows) for this error. */
function logOf(error: unknown): string {
  const lines: string[] = [];
  const original = console.error;
  console.error = (...parts: unknown[]) => { lines.push(parts.map(String).join(" ")); };
  try {
    errorResponse(error);
  } finally {
    console.error = original;
  }
  return lines.join("\n");
}

test("the error log says what failed instead of just \"Error\"", () => {
  assert.match(logOf(new Error("Connection terminated unexpectedly")), /^Tracker request failed: database connection lost/);
  assert.match(logOf(new Error("timeout exceeded when trying to connect")), /database connection timed out/);
  assert.match(logOf(Object.assign(new Error("terminating connection due to administrator command"), { code: "57P01", severity: "FATAL" })), /database connection lost \(57P01\)/);
  assert.match(logOf(Object.assign(new Error("read ECONNRESET"), { code: "ECONNRESET" })), /connection lost \(ECONNRESET\)/);
  assert.match(logOf(new TypeError("Cannot read properties of undefined")), /TypeError at \S/);
  // A fetch that failed says why, by its code.
  const fetchFailed = Object.assign(new TypeError("fetch failed"), { cause: Object.assign(new Error("Connect Timeout Error"), { code: "UND_ERR_CONNECT_TIMEOUT" }) });
  assert.match(logOf(fetchFailed), /TypeError at .*UND_ERR_CONNECT_TIMEOUT/);
  assert.match(logOf("just text"), /UnknownError/);
});

test("the error log never repeats the database's own words, which can hold members' details", () => {
  const duplicate = Object.assign(
    new Error('duplicate key value violates unique constraint "app_members_discord_id_key"'),
    { code: "23505", severity: "ERROR", detail: "Key (discord_id)=(4815162342) already exists." },
  );
  const line = logOf(duplicate);
  assert.match(line, /database error 23505/);
  assert.doesNotMatch(line, /4815162342|duplicate key|discord_id/);
  assert.doesNotMatch(logOf(new TypeError("Cannot read properties of undefined (reading 'token-abc123')")), /token-abc123/);
});
