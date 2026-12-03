import assert from "node:assert/strict";
import { test } from "node:test";
import type { ZodType } from "zod";
import {
  addScreenshotsSchema,
  ascensionSchema,
  clanDayVoteSchema,
  createSnipeSchema,
  updateWarSchema,
} from "../src/lib/server/validation";

// Anyone can send the server a list far longer than the site's forms allow. The list's size
// limit must turn it away straight away: checking every item first lets one oversized request
// use up the server's memory (zod advisory GHSA-mrhx-c7xc-m3w5, fixed in zod 4.6.6).
test("oversized lists are refused by their size limit before any item is checked", () => {
  const many = 50_000;
  const oversized: [name: string, schema: ZodType, input: unknown, field: string][] = [
    ["ascension pillars", ascensionSchema, { pillars: Array(many).fill("gear") }, "pillars"],
    ["clan day vote", clanDayVoteSchema, { days: Array(many).fill(9) }, "days"],
    ["screenshots", addScreenshotsSchema, { images: Array(many).fill({}) }, "images"],
    ["war result rows", updateWarSchema, { label: "War", clanTotal: null, rows: Array(many).fill({}) }, "rows"],
    ["snipe activities", createSnipeSchema, { title: "Snipe", startsAt: "2026-10-15T20:00:00Z", activities: Array(many).fill("dancing") }, "activities"],
  ];
  for (const [name, schema, input, field] of oversized) {
    const result = schema.safeParse(input);
    assert.equal(result.success, false, name);
    const issues = result.error!.issues;
    assert.equal(issues.length, 1, `${name}: expected only the size-limit error, got ${issues.length} errors`);
    assert.equal(issues[0].code, "too_big", name);
    assert.deepEqual(issues[0].path, [field], name);
  }
});
