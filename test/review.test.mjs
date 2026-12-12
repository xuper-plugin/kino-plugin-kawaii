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

test("setup is ready as soon as there is something to show (part 0, or the home file), as MegaVideo's", async () => {
  const env = kinoWith();
  assert.equal((await P.setupStatus()).ready, false);
  withHomeFile(env);
  await ensureHomeFile();
  assert.equal((await P.setupStatus()).ready, true, "the home file alone: Kino must not block the plugin");
  resetHomeFile();
  const env2 = kinoWith();
  env2.kino.storage.set("kawaii:importPart", "1");
  env2.kino.storage.set("kawaii:index", JSON.stringify({ schema: 2, head: 1, base: { seq: 1, parts: [{}, {}] } }));
  assert.equal((await P.setupStatus()).ready, true, "part 0 in: usable");
});

test("setupRun brings the home file first and is done with it", async () => {
  const env = kinoWith();
  const s = seal(homeDocLite());
  env.files["https://github.com/x/home.enc"] = { body: s.body };
  env.files[INDEX_URL] = { json: JSON.stringify({ schema: 2, head: 1, base: { seq: 1, parts: [{ url: "https://github.com/x/p", sha256: "x", iv: "00" }] }, home: { url: "https://github.com/x/home.enc", sha256: s.sha256, iv: s.iv } }) };
  assert.deepEqual(await P.setupRun(), { done: true, progress: 1 });
  assert.equal((await P.setupStatus()).ready, true);
});
const homeDocLite = () => ({ v: 1, at: 1, rows: [{ id: "trend", title: "Top", items: [{ id: "1", title: "T1", poster: "/p.jpg" }] }] });

test("minor 5: 'Ver ahora' on a Home movie before its part is in says the catalog is being prepared", async () => {
  const env = kinoWith();
  withHomeFile(env);
  await ensureHomeFile();
  await assert.rejects(() => P.resolve("s:31"), (e) => e.code === "unavailable" && /Preparando el catálogo/.test(e.userMessage || ""));
});

test("minor 6: Kino's own Home looks for a new catalog too (at most every 12 h)", async () => {
  const env = kinoWith();
  publish(env, 1, [["1"]]);
  await importAll();
  publish(env, 2, [["1", "2"]]);
  env.kino.storage.set("kawaii:checkedAt", String(Date.now() - 13 * H));
  await P.home();
  assert.equal(status().updating, true);
});

test("minor 7: a home file kept by another sandbox is read again", async () => {
  const env = kinoWith();
  withHomeFile(env);
  await ensureHomeFile();
  const { readHomeFile } = await import("../src/catalog/home.js");
  assert.equal(readHomeFile().rows[0].items[0].title, "T1");
  const other = { v: 1, at: 2, rows: [{ id: "trend", title: "Top", items: [{ id: "9", title: "Nuevo", poster: "/n.jpg" }] }] };
  env.kino.storage.set("kawaii:homeFile", JSON.stringify(other));
  env.kino.storage.set("kawaii:homeSha", "another");
  assert.equal(readHomeFile().rows[0].items[0].title, "Nuevo");
});

test("minor 8: status() reads the part count without the whole index", async () => {
  const env = kinoWith();
  publish(env, 1, [["1"], ["2"], ["3"], ["4"]]);
  await step();
  env.kino.storage.set("kawaii:index", "not json at all"); // were it parsed, the count would be lost
  assert.equal(status().progress, 0.25);
});

test("minor 9: genre tiles, 'ver todo' and recientes work from the home file before the catalog", async () => {
  const env = kinoWith();
  withHomeFile(env);
  await ensureHomeFile();
  assert.ok((await P.browse("browse:genre:accion")).items.length > 0);
  assert.ok((await P.browse("browse:recent")).items.length > 0);
});

test("a catalog published in the middle of an import (same file names, new content): the import reads the new index and finishes", async () => {
  const env = kinoWith();
  // head 1: two parts at fixed names, as the generator publishes them
  const put = (head, partsIds) => {
    const parts = partsIds.map((ids, i) => {
      const s = seal({ v: 1, remove: [], upsert: ids.map(title) });
      const url = `https://github.com/x/base-1-part-00${i}.json.gz.enc`; // the same name every publish
      env.files[url] = { body: s.body };
      return { url, sha256: s.sha256, iv: s.iv, summary: ids.map((id) => [id, "s", [], 1, 2020, "L"]) };
    });
    env.files[INDEX_URL] = { json: JSON.stringify({ schema: 2, head, base: { seq: head, parts } }) };
  };
  put(1, [["1"], ["2"]]);
  await step(); // part 0 of head 1 is in
  put(2, [["1", "3"], ["2", "4"]]); // the cron published: part 1's bytes changed under the same name
  let r, n = 0;
  do { try { r = await step(); } catch { r = { done: false }; } n++; } while (!r.done && n < 20);
  assert.equal(r.done, true, "it does not loop on a part whose sha changed");
  assert.equal(env.kino.storage.get("kawaii:seq"), "2");
  assert.equal((await env.kino.catalog.get(["t:4"])).length, 1);
});
