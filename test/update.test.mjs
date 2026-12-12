import test from "node:test";
import assert from "node:assert/strict";
import { kinoWith, seal } from "./fixtures.mjs";
import { step, status, checkForUpdate, getRecentS, getFacets } from "../src/catalog/sync.js";
import { resetHomeFile } from "../src/catalog/home.js";

const INDEX_URL = "https://github.com/xuper-plugin/kino-plugin-kawaii/releases/download/catalog/index-v2.json";
const H = 60 * 60 * 1000;
test.after(() => { delete globalThis.kino; });
test.beforeEach(() => resetHomeFile());

const title = (id) => ({ id: "t:" + id, title: "T" + id, sort: +id, data: { kind: "series", kp: 1 } });
const keys = (id) => ({ id: `t:${id}:k0`, title: "", sort: +id, data: { e: "s1e1" } });
const server = (id, lang) => ({ id: `e:${id}:s1e1`, title: "", sort: +id, data: { items: [{ server: "S", lang, url: "https://voe/" + id }] } });

/** An index (head `head`) with one part holding `ids`, its servers in `lang`; the files go into env.files. */
function publish(env, head, ids, lang) {
  const doc = { v: 1, remove: [], upsert: ids.flatMap((id) => [title(id), keys(id), server(id, lang)]) };
  const s = seal(doc);
  const url = `https://github.com/x/part-${head}`;
  env.files[url] = { body: s.body };
  const ix = { schema: 2, head, base: { seq: head, parts: [{ url, sha256: s.sha256, iv: s.iv, summary: ids.map((id) => [id, "s", ["accion"], 1, 2020, lang === "lat" ? "L" : ""]) }] } };
  env.files[INDEX_URL] = { json: JSON.stringify(ix) };
  return ix;
}
async function importAll() { let r, n = 0; do { r = await step(); n++; } while (!r.done && n < 20); return r; }

test("a new head after 12 h: the catalog is imported again behind the screen, stays usable, and drops what went away", async () => {
  const env = kinoWith();
  publish(env, 7, ["3", "2", "1"], "0");                 // as 0.1.4 had it: numeric languages
  assert.equal((await importAll()).done, true);
  assert.equal(env.kino.storage.get("kawaii:seq"), "7");
  const t0 = Date.now();
  assert.equal(await checkForUpdate({ now: t0 }), false, "same head: nothing to do");

  publish(env, 8, ["4", "2", "1"], "lat");
  assert.equal(await checkForUpdate({ now: t0 + 1 * H }), false, "checked less than 12 h ago");
  assert.equal(await checkForUpdate({ now: t0 + 13 * H }), true);
  const st = status();
  assert.equal(st.usable, true, "the old catalog stays on show");
  assert.equal(st.updating, true);
  assert.equal(st.label, "Actualizando catálogo…");

  assert.equal((await importAll()).done, true);
  assert.equal(env.kino.storage.get("kawaii:seq"), "8");
  assert.equal(status().ready, true);
  const [e1] = await env.kino.catalog.get(["e:1:s1e1"]);
  assert.equal(e1.data.items[0].lang, "lat");
  assert.deepEqual(await env.kino.catalog.get(["t:3", "t:3:k0", "e:3:s1e1"]), [], "a title no longer published is gone");
  assert.deepEqual(getRecentS(), ["4", "2", "1"]);
  assert.equal(getFacets()["3"], undefined);
  assert.equal(getFacets()["1"][3], "L");
});

test("offline: no update, nothing changes, it tries again next time", async () => {
  const env = kinoWith();
  publish(env, 7, ["1"], "lat");
  await importAll();
  for (const k of Object.keys(env.files)) delete env.files[k];
  const t0 = Date.now();
  assert.equal(await checkForUpdate({ now: t0 + 13 * H }), false);
  assert.equal(status().ready, true);
  publish(env, 9, ["1"], "lat");
  assert.equal(await checkForUpdate({ now: t0 + 13 * H + 1000 }), true, "a failed check does not wait 12 h");
});

test("no catalog yet: checkForUpdate does not start anything (the first import does it all)", async () => {
  const env = kinoWith();
  publish(env, 7, ["1"], "lat");
  assert.equal(await checkForUpdate({ now: Date.now() }), false);
  assert.equal(status().updating, undefined);
});

test("the plugin looks for a new catalog every 4 h (the generator publishes every 3 h)", async () => {
  const env = kinoWith();
  publish(env, 7, ["1"], "lat");
  await importAll();
  publish(env, 8, ["1", "2"], "lat");
  const t0 = Date.now();
  assert.equal(await checkForUpdate({ now: t0 }), true); // a look now: head 8
  await importAll();
  publish(env, 9, ["1", "2", "3"], "lat");
  assert.equal(await checkForUpdate({ now: t0 + 3 * H }), false, "less than 4 h");
  assert.equal(await checkForUpdate({ now: t0 + 5 * H }), true);
});
