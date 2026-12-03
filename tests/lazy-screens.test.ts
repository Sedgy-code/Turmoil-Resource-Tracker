import assert from "node:assert/strict";
import { test } from "node:test";
import { backgroundDownloadsAllowed, screenCode } from "../src/lib/screen-code";

/** A stand-in for a screen's code download that the test finishes by hand. */
function download<T>() {
  const calls: { resolve: (value: T) => void; reject: (error: Error) => void }[] = [];
  const start = () => new Promise<T>((resolve, reject) => { calls.push({ resolve, reject }); });
  return { start, calls };
}

test("a screen's code downloads once, even when the screen is opened twice at once", async () => {
  const fake = download<string>();
  const code = screenCode(fake.start);
  assert.equal(code.current(), undefined, "nothing is there before the download");
  const first = code.load();
  const second = code.load();
  assert.equal(fake.calls.length, 1, "one download for both");
  fake.calls[0].resolve("Builds");
  assert.equal(await first, "Builds");
  assert.equal(await second, "Builds");
  // Kept: an opened screen shows straight away, without waiting or downloading again.
  assert.equal(code.current(), "Builds");
  assert.equal(await code.load(), "Builds");
  assert.equal(fake.calls.length, 1);
});

test("a failed download can be tried again", async () => {
  const fake = download<string>();
  const code = screenCode(fake.start);
  const failed = code.load();
  fake.calls[0].reject(new Error("offline"));
  await assert.rejects(failed, /offline/);
  assert.equal(code.current(), undefined);
  const retried = code.load();
  assert.equal(fake.calls.length, 2, "Try again downloads again instead of repeating the old failure");
  fake.calls[1].resolve("Builds");
  assert.equal(await retried, "Builds");
  assert.equal(code.current(), "Builds");
});

test("background downloads wait when the phone saves data or is offline", () => {
  assert.equal(backgroundDownloadsAllowed({ onLine: true }), true);
  assert.equal(backgroundDownloadsAllowed({ onLine: true, connection: { saveData: false } }), true);
  assert.equal(backgroundDownloadsAllowed({ onLine: true, connection: { saveData: true } }), false);
  assert.equal(backgroundDownloadsAllowed({ onLine: false }), false);
  // Browsers that don't say (no connection details) still get the faster screens.
  assert.equal(backgroundDownloadsAllowed({}), true);
});
