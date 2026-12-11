import test from "node:test";
import assert from "node:assert/strict";
import {
  titleRecord,
  episodeKeyRecords,
  episodeServerRecord,
  animeRecords,
  batchRecords,
} from "../src/catalog/records.js";

const LIMIT = 3900;
const size = (r) => Buffer.byteLength(JSON.stringify(r), "utf8");

const minAnime = {
  id: "123",
  title: "Sakura Card Captor",
  sort: "sakura card captor",
  poster: "https://cdn.kawaii.stream/p/123.jpg",
  year: 1998,
  genres: ["Mahou Shoujo", "Comedia"],
  overview: "Una niña descubre las cartas Clow.",
  ids: { mal: 232, anilist: 232 },
  kind: "series",
  episodeKeys: [],
  episodes: {},
};

test("titleRecord — id correcto y ≤ 3900B", () => {
  const r = titleRecord(minAnime);
  assert.equal(r.id, "t:123");
  assert.equal(r.title, minAnime.title);
  assert.ok(size(r) <= LIMIT, `size=${size(r)}`);
});

test("titleRecord — title/sort = título del anime", () => {
  const r = titleRecord(minAnime);
  assert.equal(r.title, minAnime.title);
  assert.equal(r.sort, Number(minAnime.id)); // sort es entero (patrón Megavideo)
});

test("titleRecord con sinopsis muy larga sigue ≤ 3900B", () => {
  const anime = { ...minAnime, overview: "X".repeat(10000) };
  const r = titleRecord(anime);
  assert.ok(size(r) <= LIMIT, `size=${size(r)}`);
});

test("episodeKeyRecords con 200 episodios — todos los chunks ≤ 3900B", () => {
  const keys = Array.from({ length: 200 }, (_, i) => `s${Math.floor(i / 25) + 1}e${(i % 25) + 1}`);
  const anime = { ...minAnime, episodeKeys: keys };
  const chunks = episodeKeyRecords(anime);
  assert.ok(chunks.length >= 1);
  for (const c of chunks) {
    assert.ok(size(c) <= LIMIT, `chunk ${c.id} size=${size(c)}`);
    assert.match(c.id, /^t:123:k\d+$/);
  }
});

test("episodeKeyRecords con 0 episodios — retorna []", () => {
  assert.deepEqual(episodeKeyRecords(minAnime), []);
});

test("episodeServerRecord con 5 embedUrls — ≤ 3900B y key correcto", () => {
  const urls = Array.from({ length: 5 }, (_, i) => ({
    server: `srv${i}`,
    lang: ["es", "lat", "sub", "es", "lat"][i],
    url: `https://srv${i}.example.com/embed/${i}`,
  }));
  const r = episodeServerRecord("123", "s1e1", urls);
  assert.equal(r.id, "e:123:s1e1");
  assert.ok(size(r) <= LIMIT, `size=${size(r)}`);
  assert.ok(Array.isArray(r.data.items));
});

test("episodeServerRecord filtra entradas sin url", () => {
  const urls = [{ server: "a", lang: "es", url: "https://a.example.com" }, { server: "b", lang: "lat" }];
  const r = episodeServerRecord("1", "s1e1", urls);
  assert.equal(r.data.items.length, 1);
  assert.equal(r.data.items[0].server, "a");
});

test("episodeServerRecord con URLs largas no supera 3900B", () => {
  const longUrl = "https://" + "x".repeat(500) + ".example.com/embed";
  const urls = Array.from({ length: 20 }, (_, i) => ({ server: `s${i}`, lang: "es", url: longUrl + i }));
  const r = episodeServerRecord("1", "s1e1", urls);
  assert.ok(size(r) <= LIMIT, `size=${size(r)}`);
});

test("animeRecords — al menos 1 record, todos ≤ 3900B", () => {
  const anime = {
    ...minAnime,
    id: "42",
    episodeKeys: ["s1e1", "s1e2", "s1e3"],
    episodes: {
      s1e1: { season: 1, number: 1, title: "Ep 1", embedUrls: [{ server: "srv", lang: "es", url: "https://srv.example.com/1" }] },
      s1e2: { season: 1, number: 2, title: "Ep 2", embedUrls: [] },
      s1e3: { season: 1, number: 3, title: "Ep 3", embedUrls: [{ server: "srv", lang: "lat", url: "https://srv.example.com/3" }] },
    },
  };
  const records = animeRecords(anime);
  assert.ok(records.length >= 1);
  for (const r of records) {
    assert.ok(size(r) <= LIMIT, `${r.id} size=${size(r)}`);
  }
  // debe haber exactamente 1 title record
  assert.equal(records.filter((r) => r.id === "t:42").length, 1);
  // episodes sin embedUrls no generan server record
  assert.equal(records.filter((r) => r.id === "e:42:s1e2").length, 0);
});

test("batchRecords divide en batches de máx batchSize", () => {
  const records = Array.from({ length: 1230 }, (_, i) => ({ id: `t:${i}`, title: "", sort: "", data: {} }));
  const batches = batchRecords(records, 500);
  assert.equal(batches.length, 3);
  assert.equal(batches[0].length, 500);
  assert.equal(batches[1].length, 500);
  assert.equal(batches[2].length, 230);
});

test("batchRecords default 500", () => {
  const records = Array.from({ length: 1000 }, (_, i) => ({ id: `x:${i}`, title: "", sort: "", data: {} }));
  const batches = batchRecords(records);
  assert.equal(batches.length, 2);
  assert.ok(batches.every((b) => b.length <= 500));
});
