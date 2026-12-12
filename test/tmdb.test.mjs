import test from "node:test";
import assert from "node:assert/strict";
import { kinoWith, withHomeFile, homeDoc, nodes } from "./fixtures.mjs";
import { pickTitle, tmdbIdOf, resetTmdbCache } from "../src/tmdb.js";
import { ensureHomeFile, resetHomeFile } from "../src/catalog/home.js";
import { loadHome, resetHome } from "../src/data/home.js";
import { homeView } from "../src/ui/home.js";
import * as P from "../src/plugin.js";

test.beforeEach(() => { resetTmdbCache(); resetHome(); resetHomeFile(); });
test.after(() => { delete globalThis.kino; });

const tv = (id, name, year, extra = {}) => ({ id, name, original_name: name, first_air_date: `${year}-04-01`, genre_ids: [16], popularity: 10, ...extra });

test("pickTitle: an exact name wins; else, for anime, the only animation series of that year; never a guess", () => {
  assert.equal(pickTitle({ results: [tv(1, "Spy x Family", 2022), tv(2, "Spy Kids", 2022, { genre_ids: [] })] }, "Spy x Family", 2022, "series"), 1);
  assert.equal(pickTitle({ results: [tv(7, "Los diarios de la boticaria", 2023), tv(8, "Otra cosa", 2019)] }, "Kusuriya no Hitorigoto", 2023, "series"), 7,
    "romaji: the one animation series of the same year");
  assert.equal(pickTitle({ results: [tv(7, "A", 2023), tv(9, "B", 2023)] }, "Kusuriya no Hitorigoto", 2023, "series"), 0, "two of that year: no guess");
  assert.equal(pickTitle({ results: [tv(7, "A", 2023)] }, "Kusuriya no Hitorigoto", 0, "series"), 0, "no year: only an exact name");
  assert.equal(pickTitle({ results: [tv(7, "A", 2023, { genre_ids: [18] })] }, "Kusuriya", 2023, "series"), 0, "not animation");
});

/** A kino whose TMDB door answers from `routes` (path -> body); `asked` lists the paths. */
function withTmdb(routes) {
  const env = kinoWith();
  const asked = [];
  globalThis.kino.tmdb = async (path) => { asked.push(path); if (!(path in routes)) throw Object.assign(new Error("nf"), { code: "not_found" }); return routes[path]; };
  return { env, asked };
}

test("tmdbIdOf asks TMDB once per title and remembers the answer (a match or none)", async () => {
  const { asked } = withTmdb({ "/search/tv": { results: [tv(100, "T1", 2020)] } });
  assert.equal(await tmdbIdOf({ id: "1", title: "T1", year: 2020, kind: "series" }), 100);
  assert.equal(await tmdbIdOf({ id: "1", title: "T1", year: 2020, kind: "series" }), 100);
  assert.equal(asked.length, 1);
});

test("episodes: TMDB's stills and names when its season has the same number of episodes; the series is pinned by its TMDB id", async () => {
  const { env } = withTmdb({
    "/search/tv": { results: [tv(100, "Chitose", 2025)] },
    "/tv/100/season/1": { episodes: [
      { episode_number: 1, name: "El rey", still_path: "/s1.jpg", overview: "Uno" },
      { episode_number: 2, name: "Episodio 2", still_path: "/s2.jpg", overview: "" }] },
  });
  await env.kino.catalog.upsert([
    { id: "t:78", title: "Chitose", sort: 78, data: { kind: "series", kp: 1, year: 2025, backdrop: "/b.jpg" } },
    { id: "t:78:k0", title: "", sort: 78, data: { e: "s1e1,s1e2" } },
  ]);
  const r = await P.episodes("s:78");
  assert.equal(r.series.ids.tmdb, 100);
  assert.equal(r.episodes[0].still, "https://image.tmdb.org/t/p/w300/s1.jpg");
  assert.equal(r.episodes[0].title, "El rey");
  assert.equal(r.episodes[0].overview, "Uno");
  assert.equal(r.episodes[1].still, "https://image.tmdb.org/t/p/w300/s2.jpg");
  assert.equal(r.episodes[1].title, undefined, "a generic name is not a name");
});

test("episodes: a TMDB season with FEWER episodes than ours keeps the anime's backdrop (no stills of other episodes)", async () => {
  const { env } = withTmdb({
    "/search/tv": { results: [tv(100, "Chitose", 2025)] },
    "/tv/100/season/1": { episodes: [{ episode_number: 1, still_path: "/s1.jpg" }] },
  });
  await env.kino.catalog.upsert([
    { id: "t:78", title: "Chitose", sort: 78, data: { kind: "series", kp: 1, year: 2025, backdrop: "/b.jpg" } },
    { id: "t:78:k0", title: "", sort: 78, data: { e: "s1e1,s1e2" } },
  ]);
  const r = await P.episodes("s:78");
  assert.deepEqual(r.episodes.map((e) => e.still), ["https://image.tmdb.org/t/p/w780/b.jpg", "https://image.tmdb.org/t/p/w780/b.jpg"]);
});

test("episodes: no TMDB at all (old Kino, no key): the list as before", async () => {
  const env = kinoWith();
  await env.kino.catalog.upsert([
    { id: "t:78", title: "Chitose", sort: 78, data: { kind: "series", kp: 1, year: 2025, backdrop: "/b.jpg" } },
    { id: "t:78:k0", title: "", sort: 78, data: { e: "s1e1" } },
  ]);
  const r = await P.episodes("s:78");
  assert.equal(r.episodes.length, 1);
  assert.equal(r.series.ids, undefined);
});

test("the hero shows the anime's TMDB logo (as Oleada's)", async () => {
  const { env } = withTmdb({
    "/search/tv": { results: [tv(100, "T1", 2020)] },
    "/tv/100/images": { logos: [{ file_path: "/logo-en.png", iso_639_1: "en" }, { file_path: "/logo-es.png", iso_639_1: "es" }] },
  });
  withHomeFile(env, homeDoc());
  await ensureHomeFile();
  await loadHome(); // the first paint: no TMDB yet
  const d = await loadHome();
  assert.equal(d.logo["1"], "https://image.tmdb.org/t/p/w500/logo-es.png");
  const tree = homeView({ device: "phone", caps: ["immersive"], state: {} }, d);
  assert.ok(nodes(tree).find((n) => n.key === "slideLogo-1"));
});

test("the first Home paints at once without asking TMDB; the logos come with the next load, a second later", async () => {
  const { env, asked } = withTmdb({
    "/search/tv": { results: [tv(100, "T1", 2020)] },
    "/tv/100/images": { logos: [{ file_path: "/l.png", iso_639_1: "es" }] },
  });
  withHomeFile(env, homeDoc());
  await ensureHomeFile();
  const { homeStale } = await import("../src/data/home.js");
  const first = await loadHome();
  assert.equal(asked.length, 0, "no TMDB before the first paint");
  assert.deepEqual(first.logo, {});
  assert.equal(homeStale(), true, "the logos are owed: the screen loads again");
  const second = await loadHome();
  assert.equal(second.logo["1"], "https://image.tmdb.org/t/p/w500/l.png");
  assert.equal(homeStale(), false);
});

test("episodes: an airing anime (TMDB lists the whole season, we have the aired ones) gets TMDB's stills for those", async () => {
  const { env } = withTmdb({
    "/search/tv": { results: [tv(100, "Overgeared", 2026)] },
    "/tv/100/season/1": { episodes: [1, 2, 3].map((n) => ({ episode_number: n, still_path: `/s${n}.jpg`, name: `Ep ${n} name` })) },
  });
  await env.kino.catalog.upsert([
    { id: "t:79", title: "Overgeared", sort: 79, data: { kind: "series", kp: 1, year: 2026, backdrop: "/b.jpg" } },
    { id: "t:79:k0", title: "", sort: 79, data: { e: "s1e1,s1e2" } },
  ]);
  const r = await P.episodes("s:79");
  assert.deepEqual(r.episodes.map((e) => e.still), ["https://image.tmdb.org/t/p/w300/s1.jpg", "https://image.tmdb.org/t/p/w300/s2.jpg"]);
});
