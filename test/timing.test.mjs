// GlitchTip (2026-12-12): Kawaii's calls ran past Kino's limits — a screenEvent of 20 s (Philips TV, 0.1.11), Kino's Home
// waiting 44 s (moto g84), a load of 6.5 min (Infinix). No call may hold Kino that long.
import test from "node:test";
import assert from "node:assert/strict";
import { kinoWith, withHomeFile } from "./fixtures.mjs";
import { step } from "../src/catalog/sync.js";
import { ensureHomeFile, resetHomeFile } from "../src/catalog/home.js";
import { loadHome, resetHome } from "../src/data/home.js";
import { resetTmdbCache } from "../src/tmdb.js";
import * as P from "../src/plugin.js";

const INDEX_URL = "https://github.com/xuper-plugin/kino-plugin-kawaii/releases/download/catalog/index-v2.json";
test.beforeEach(() => { resetHome(); resetHomeFile(); resetTmdbCache(); });
test.after(() => { delete globalThis.kino; });

test("a native import step never waits past its budget for Kino's import (it polls again on the next tick)", async () => {
  const env = kinoWith({}, { native: true });
  let started = 0;
  env.kino.catalog.importStatus = async () => ({ state: "running" });
  env.kino.catalog.importFile = async () => { started++; return { job: "j" + started }; };
  env.kino.sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const ix = { schema: 2, head: 1, base: { seq: 1, parts: [{ url: "https://github.com/x/p0", sha256: "a".repeat(64), iv: "00" }, { url: "https://github.com/x/p1", sha256: "b".repeat(64), iv: "00" }] } };
  env.kino.storage.set("kawaii:index", JSON.stringify(ix));
  env.kino.storage.set("kawaii:indexAt", String(Date.now()));
  env.kino.storage.set("kawaii:job", JSON.stringify({ job: "j0", part: 0 }));
  const t0 = Date.now();
  const r = await step({ catalogKey: "00".repeat(32), budgetMs: 300 });
  assert.ok(Date.now() - t0 < 1200, `took ${Date.now() - t0} ms`);
  assert.equal(r.done, false);
  assert.equal(started, 0, "the part already importing is not started again");
});

test("Kino's own Home never waits on the network: no index read, no TMDB", async () => {
  const env = kinoWith();
  withHomeFile(env);
  await ensureHomeFile();
  await loadHome(); // the screen's first load
  env.kino.storage.set("kawaii:seq", "1");
  env.kino.storage.set("kawaii:checkedAt", "1"); // a look for a new catalog is due
  env.kino.storage.set("kawaii:ui:home", "null"); resetHome(); // and the Home's copy is gone: it is read again
  const before = env.calls.length;
  let tmdb = 0;
  globalThis.kino.tmdb = async () => { tmdb++; return { results: [] }; };
  const rows = await P.home();
  assert.ok(rows.length > 0);
  assert.equal(env.calls.length - before, 0, "no download");
  assert.equal(tmdb, 0, "no TMDB");
});
