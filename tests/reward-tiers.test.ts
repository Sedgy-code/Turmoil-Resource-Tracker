import assert from "node:assert/strict";
import { test } from "node:test";
import { DEW_ITEMS, openingTier } from "../src/lib/dew";

const tierIds = (cost: number) => DEW_ITEMS.filter((item) => !item.legacy && item.cost === cost).map((item) => item.id);

test("the shop opens on the dearest tier the member can afford that still has something new", () => {
  assert.equal(openingTier(DEW_ITEMS, [], 60), 50);
  assert.equal(openingTier(DEW_ITEMS, [], 100), 100);
  assert.equal(openingTier(DEW_ITEMS, [], 25), 25);
});

test("a tier the member already owns everything in is skipped", () => {
  assert.equal(openingTier(DEW_ITEMS, tierIds(50), 60), 25);
  assert.equal(openingTier(DEW_ITEMS, [...tierIds(50), ...tierIds(25)], 60), 10);
  // Owning only part of a tier still leaves something new there.
  assert.equal(openingTier(DEW_ITEMS, tierIds(50).slice(0, 3), 60), 50);
});

test("with nothing affordable and new, the shop opens on the cheapest tier", () => {
  assert.equal(openingTier(DEW_ITEMS, [], 0), 10);
  assert.equal(openingTier(DEW_ITEMS, [], 9), 10);
  assert.equal(openingTier(DEW_ITEMS, [...tierIds(10), ...tierIds(25)], 30), 10);
});

test("the original (legacy) badges never count as a tier", () => {
  assert.equal(openingTier(DEW_ITEMS.filter((item) => item.legacy), [], 1000), 10);
});
