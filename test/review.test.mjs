// Findings of the final review of 0.1.5, each pinned by a test.
import test from "node:test";
import assert from "node:assert/strict";
import { kinoWith, seal, withHomeFile } from "./fixtures.mjs";
import { step, status, checkForUpdate } from "../src/catalog/sync.js";
import { ensureHomeFile, resetHomeFile } from "../src/catalog/home.js";
import { resetHome } from "../src/data/home.js";
import * as P from "../src/plugin.js";

const INDEX_URL = "https://github.com/xuper-plugin/kino-plugin-kawaii/releases/download/catalog/index-v2.json";
const H = 60 * 60 * 1000;
test.beforeEach(() => { resetHome(); resetHomeFile(); });
test.after(() => { delete globalThis.kino; });

const title = (id) => ({ id: "t:" + id, title: "T" + id, sort: +id, data: { kind: "series", kp: 0 } });
/** An index (head) whose parts hold `partsIds` ([[ids of part 0], [ids of part 1], ...]); its files go in env.files. */
function publish(env, head, partsIds) {
  const parts = partsIds.map((ids, i) => {
    const s = seal({ v: 1, remove: [], upsert: ids.map(title) });
    const url = `https://github.com/x/h${head}-p${i}`;
    env.files[url] = { body: s.body };
    return { url, sha256: s.sha256, iv: s.iv, summary: ids.map((id) => [id, "s", [], 1, 2020, "L"]) };
  });
  const ix = { schema: 2, head, base: { seq: head, parts } };
  env.files[INDEX_URL] = { json: JSON.stringify(ix) };
  return ix;
}
async function importAll() { let r, n = 0; do { r = await step(); n++; } while (!r.done && n < 30); return r; }

test("1: during a reimport Kino is told the plugin is set up (the old catalog stays usable)", async () => {
  const env = kinoWith();
  publish(env, 1, [["1", "2"]]);
  await importAll();
  publish(env, 2, [["1", "2", "3"]]);
  assert.equal(await checkForUpdate({ now: Date.now() + 13 * H }), true);
  assert.equal((await P.setupStatus()).ready, true);
});

test("2: a new index read in the middle of a reimport does not mix catalogs nor drop live titles", async () => {
  const env = kinoWith();
  publish(env, 1, [["1"], ["2", "3"]]);
  await importAll();
  publish(env, 2, [["1"], ["2", "3"]]);
  assert.equal(await checkForUpdate({ now: Date.now() + 13 * H }), true);
  await step(); // part 0 of head 2
  publish(env, 3, [["3", "1"], ["2"]]); // title 3 moved into part 0, already done
  env.kino.storage.set("kawaii:indexAt", String(Date.now() - 4 * H)); // the index cache is old: step() would read it again
  await importAll();
  assert.equal((await env.kino.catalog.get(["t:3"])).length, 1, "title 3 is still published: it must stay");
  assert.equal(status().ready, true);
});

test("3: Recargar updates in the background: the catalog stays usable", async () => {
  const env = kinoWith();
  publish(env, 1, [["1"]]);
  await importAll();
  publish(env, 2, [["1", "2"]]);
  const r = await P.screenEvent({ name: "refreshCatalog", state: {} });
  assert.ok(r.toast);
  assert.equal(status().usable, true);
  assert.equal(status().updating, true);
  await importAll();
  assert.equal((await env.kino.catalog.get(["t:2"])).length, 1);
});

test("4: a home file that fails is not downloaded again until the index names another one", async () => {
  const env = kinoWith();
  const { ix } = withHomeFile(env);
  ix.home.sha256 = "00".repeat(32);
  env.kino.storage.set("kawaii:index", JSON.stringify(ix));
  assert.equal(await ensureHomeFile(), false);
  assert.equal(await ensureHomeFile(), false);
  assert.equal(env.calls.length, 1, "one try per published file");
  withHomeFile(env, undefined, "https://github.com/x/home-new.enc");
  assert.equal(await ensureHomeFile(), true, "a new file is tried");
});
