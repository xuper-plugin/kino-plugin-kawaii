import test from "node:test";
import assert from "node:assert/strict";
import { kinoWith, withHomeFile } from "./fixtures.mjs";
import { ensureHomeFile, resetHomeFile } from "../src/catalog/home.js";
import { loadHome, readHome, homeStale, resetHome } from "../src/data/home.js";

test.beforeEach(() => { resetHome(); resetHomeFile(); });
test.after(() => { delete globalThis.kino; });

const byId = (d) => Object.fromEntries(d.rows.map((r) => [r.id, r]));

test("from the home file: the rows MegaVideo's UI reads, cards Kino can open", async () => {
  const env = kinoWith();
  withHomeFile(env);
  await ensureHomeFile();
  const d = await loadHome();
  const R = byId(d);
  assert.equal(d.src, "file");
  assert.equal(R["home.1"].items.length, 10);
  assert.equal(R["home.1"].items[0].ref, "s:1");
  assert.equal(R["home.1"].items[0].poster, "https://image.tmdb.org/t/p/w342/p1.jpg");
  assert.equal(R["home.1"].items[0].backdrop, "https://image.tmdb.org/t/p/w1280/b1.jpg");
  assert.deepEqual(R["home.4"].items[0].badges, ["Ep 11"]);
  assert.equal(R["home.4"].ref, "browse:new");
  assert.ok(R["home.5"] && R["cat.accion"] && R["sec.m.trend"] && R["sec.m.genre.accion"] && R["sec.s.trend"]);
  assert.equal(d.genre["1"], "accion");
  assert.equal(d.lang["1"], "LS");
  assert.ok(d.fresh.length > 0 && d.fresh.every((c) => c.backdrop));
  assert.equal(readHome(), d);
});

test("without the home file but with a catalog: Recientes and the genre rows", async () => {
  const env = kinoWith();
  await env.kino.catalog.upsert([{ id: "t:5", title: "Cinco", sort: 5, data: { kind: "series", poster: "/p.jpg", backdrop: "/b.jpg", genres: ["accion"] } }]);
  env.kino.storage.set("kawaii:recentS", JSON.stringify(["5"]));
  env.kino.storage.set("kawaii:genres", JSON.stringify({ accion: ["5"] }));
  env.kino.storage.set("kawaii:seq", "7");
  const d = await loadHome();
  const R = byId(d);
  assert.equal(d.src, "catalog");
  assert.equal(R.recent.items[0].title, "Cinco");
  assert.equal(R["cat.accion"].items[0].ref, "s:5");
  assert.equal(d.fresh[0].id, "5");
});

test("stale: none yet, a new home file, or catalog data once a file is there", async () => {
  const env = kinoWith();
  assert.equal(homeStale(), true);
  env.kino.storage.set("kawaii:seq", "7");
  await loadHome();
  assert.equal(homeStale(), false);
  withHomeFile(env);
  await ensureHomeFile();
  assert.equal(homeStale(), true, "a home file arrived: the catalog rows give way");
  await loadHome();
  assert.equal(homeStale(), false);
  env.kino.storage.set("kawaii:homeSha", "other");
  resetHomeFile();
  assert.equal(homeStale(), true);
});
