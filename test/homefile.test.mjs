import test from "node:test";
import assert from "node:assert/strict";
import { kinoWith, withHomeFile, homeDoc, hcard, seal } from "./fixtures.mjs";
import { ensureHomeFile, readHomeFile, validHomeFile, homeCard, resetHomeFile } from "../src/catalog/home.js";

test.beforeEach(() => resetHomeFile());
test.after(() => { delete globalThis.kino; });

test("a valid home file is downloaded, checked, decrypted and kept", async () => {
  const env = kinoWith();
  withHomeFile(env);
  assert.equal(await ensureHomeFile(), true);
  assert.equal(readHomeFile().rows.length, homeDoc().rows.length);
  assert.equal(homeCard("3").title, "T3");
  resetHomeFile();
  assert.equal(readHomeFile().rows[0].id, "trend", "kept in storage, read back after a restart");
});

test("the same sha is not downloaded again", async () => {
  const env = kinoWith();
  withHomeFile(env);
  await ensureHomeFile();
  assert.equal(await ensureHomeFile(), false);
  assert.equal(env.calls.length, 1);
});

test("a bad sha leaves what was kept", async () => {
  const env = kinoWith();
  withHomeFile(env);
  await ensureHomeFile();
  const ix = JSON.parse(env.kino.storage.get("kawaii:index"));
  ix.home.sha256 = "00".repeat(32);
  env.kino.storage.set("kawaii:index", JSON.stringify(ix));
  assert.equal(await ensureHomeFile(), false);
  assert.equal(readHomeFile().rows[0].id, "trend");
});

test("garbage inside the file is refused and the old copy stays", async () => {
  const env = kinoWith();
  withHomeFile(env);
  await ensureHomeFile();
  withHomeFile(env, { v: 1, rows: "nope" }, "https://github.com/x/home2.enc");
  assert.equal(await ensureHomeFile(), false);
  assert.equal(readHomeFile().rows[0].id, "trend");
});

test("no network, no index or no home in the index: false, nothing thrown", async () => {
  const env = kinoWith();
  assert.equal(await ensureHomeFile(), false);
  withHomeFile(env);
  for (const k of Object.keys(env.files)) delete env.files[k];
  assert.equal(await ensureHomeFile(), false);
  assert.equal(readHomeFile(), null);
});

test("validHomeFile drops bad cards and empty rows; null when nothing is left", () => {
  const doc = { v: 1, at: 1, rows: [
    { id: "trend", title: "Top", items: [hcard(1), { id: "2", title: "Sin póster" }, { title: "sin id", poster: "/x" }] },
    { id: "empty", title: "Vacía", items: [{ id: "9", title: "x" }] },
    { title: "sin id", items: [hcard(3)] },
  ] };
  const v = validHomeFile(doc);
  assert.deepEqual(v.rows.map((r) => r.id), ["trend"]);
  assert.deepEqual(v.rows[0].items.map((c) => c.id), ["1"]);
  assert.equal(validHomeFile({ v: 2, rows: [] }), null);
  assert.equal(validHomeFile({ v: 1, rows: [{ id: "x", title: "x", items: [] }] }), null);
  assert.equal(validHomeFile(null), null);
});
