import test from "node:test";
import assert from "node:assert/strict";
// records.js was rewritten; tests are now in records.test.mjs
test("placeholder — plugin imports without error", async () => {
  const mod = await import("../src/catalog/records.js");
  assert.ok(typeof mod.titleRecord === "function");
  assert.ok(typeof mod.animeRecords === "function");
});
