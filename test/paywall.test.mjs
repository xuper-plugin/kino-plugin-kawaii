import test from "node:test";
import assert from "node:assert/strict";
import { kinoWith, nodes } from "./fixtures.mjs";
import { resetHome } from "../src/data/home.js";
import { resetHomeFile } from "../src/catalog/home.js";
import { KOFI, CAFECITO } from "../src/paywall.js";
import * as P from "../src/plugin.js";

const find = (tree, key) => nodes(tree).find((n) => n.key === key);
test.beforeEach(() => { resetHome(); resetHomeFile(); globalThis.__realSupporter = true; });
test.afterEach(() => { delete globalThis.__realSupporter; });
test.after(() => { delete globalThis.kino; });

test("first visit: the welcome (support or enter), nothing else answers until Ingresar", async () => {
  kinoWith();
  const tree = await P.screen({ device: "phone", state: {} });
  assert.ok(find(tree, "pwEnter") && find(tree, "pwKofi") && find(tree, "pwCafecito"));
  for (const k of ["pwMark", "pwTitle", "pwBody"]) assert.equal(find(tree, k), undefined, k + ": the owner asked it out");
  assert.deepEqual(await P.home(), []);
  assert.deepEqual(await P.search({ q: "naruto" }), []);
  await assert.rejects(() => P.resolve("s:1:s1e1"), (e) => e.code === "permission_denied");
  const r = await P.screenEvent({ name: "pwEnter", state: {} });
  assert.ok(r && typeof r === "object");
  assert.equal(find(await P.screen({ device: "phone", state: {} }), "pwEnter"), undefined, "once in, never again");
});

test("the support buttons open Ko-fi and Cafecito", async () => {
  kinoWith();
  assert.equal((await P.screenEvent({ name: "pwKofi", state: {} })).go.url.href, KOFI);
  assert.equal((await P.screenEvent({ name: "pwCafecito", state: {} })).go.url.href, CAFECITO);
});

test("TV: QR codes instead of link buttons, Ingresar focused on open", async () => {
  kinoWith();
  const tree = await P.screen({ device: "tv", state: {} });
  assert.ok(nodes(tree).some((n) => n.type === "QrImage"));
  assert.equal(find(tree, "pwKofi"), undefined);
  assert.equal((await P.screenEvent({ name: "open", state: {} })).focus, "pwEnter");
});

test("search waits for the whole catalog, as MegaVideo's", async () => {
  delete globalThis.__realSupporter;
  const env = kinoWith();
  await env.kino.catalog.upsert([{ id: "t:1", title: "Naruto", sort: 1, data: { kind: "series" } }]);
  env.kino.storage.set("kawaii:importPart", "1");
  assert.deepEqual(await P.search({ q: "Naruto" }), [], "still importing");
  env.kino.storage.set("kawaii:seq", "7");
  assert.equal((await P.search({ q: "Naruto" }))[0].title, "Naruto");
});

test("the gate shows the percentage, as MegaVideo's", async () => {
  delete globalThis.__realSupporter;
  kinoWith();
  const gate = await P.screen({ device: "phone", state: { progress: 0.4 } });
  const bar = find(gate, "gateBar");
  assert.equal(bar.value, 0.4);
  assert.equal(bar.labelText, "Preparando el catálogo… 40 %");
  const start = await P.screen({ device: "phone", state: {} });
  assert.equal(find(start, "gateBar").labelText, "Preparando el catálogo…");
  assert.ok(find(start, "gateKeep"));
});
