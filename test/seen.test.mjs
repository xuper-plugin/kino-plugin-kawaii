import test from "node:test";
import assert from "node:assert/strict";
import { kinoWith, withHomeFile, nodes } from "./fixtures.mjs";
import { ensureHomeFile, resetHomeFile } from "../src/catalog/home.js";
import { loadHome, resetHome, homeStale } from "../src/data/home.js";
import { noteSeen, seenList } from "../src/data/seen.js";
import { homeView } from "../src/ui/home.js";
import * as P from "../src/plugin.js";

test.beforeEach(() => { resetHome(); resetHomeFile(); });
test.after(() => { delete globalThis.kino; });

test("noteSeen keeps one entry per title, the newest first, with its last episode", () => {
  kinoWith();
  noteSeen({ id: "5", kind: "s", season: 1, number: 2 });
  noteSeen({ id: "6", kind: "s", season: 1, number: 1 });
  noteSeen({ id: "5", kind: "s", season: 1, number: 3 });
  const l = seenList();
  assert.deepEqual(l.map((x) => [x.id, x.e]), [["5", 3], ["6", 1]]);
  for (let i = 0; i < 50; i++) noteSeen({ id: "x" + i, kind: "s", season: 1, number: 1 });
  assert.equal(seenList().length, 40);
});

test("resolve notes the episode it played", async () => {
  const env = kinoWith();
  env.kino.plugins = { call: async () => ({ streams: [{ url: "https://cdn/x.m3u8" }] }) };
  await env.kino.catalog.upsert([{ id: "e:9:s1e4", title: "", sort: 9, data: { items: [{ server: "S", lang: "lat", url: "https://voe/9" }] } }]);
  await P.resolve("s:9:s1e4");
  assert.deepEqual(seenList().map((x) => [x.id, x.s, x.e]), [["9", 1, 4]]);
});

test("the history leads the Home: its row first, the hero says SIGUE VIENDO with the episode", async () => {
  const env = kinoWith();
  withHomeFile(env);
  await ensureHomeFile();
  await loadHome();
  noteSeen({ id: "3", kind: "s", season: 1, number: 7 });
  assert.equal(homeStale(), true, "a play makes the data stale");
  const d = await loadHome();
  assert.equal(d.rows[0].id, "seen");
  assert.deepEqual(d.rows[0].items[0].badges, ["T1 · E7"]);
  assert.ok(d.rows.find((r) => r.id === "sec.seen"));
  const tree = homeView({ device: "phone", caps: ["immersive"], state: {} }, d);
  const tag = nodes(tree).find((n) => n.key === "slideTag-3");
  assert.equal(tag.text, "SIGUE VIENDO");
});
