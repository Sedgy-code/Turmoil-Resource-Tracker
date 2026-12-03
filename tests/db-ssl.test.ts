import assert from "node:assert/strict";
import { test } from "node:test";
import { explicitSslMode } from "../src/lib/server/db";

const neon = "postgresql://clan:p%40ss@ep-calm-sea-123.ap-southeast-2.aws.neon.tech/neondb";

test("Neon's sslmode=require becomes verify-full, which is what pg already does, so the warning stops", () => {
  assert.equal(
    explicitSslMode(`${neon}?sslmode=require&channel_binding=require`),
    `${neon}?sslmode=verify-full&channel_binding=require`,
  );
});

test("prefer and verify-ca, the other modes pg treats as verify-full, are written out too", () => {
  assert.equal(explicitSslMode(`${neon}?sslmode=prefer`), `${neon}?sslmode=verify-full`);
  assert.equal(explicitSslMode(`${neon}?channel_binding=require&sslmode=verify-ca`), `${neon}?channel_binding=require&sslmode=verify-full`);
});

test("other connection strings are left exactly as they are", () => {
  for (const url of [
    neon,
    `${neon}?sslmode=verify-full`,
    `${neon}?sslmode=disable`,
    `${neon}?uselibpqcompat=true&sslmode=require`,
    `${neon}?channel_binding=require`,
  ]) assert.equal(explicitSslMode(url), url);
});
