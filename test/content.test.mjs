import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createKino } from "../sdk/kino-shim.mjs";
import { resetHome } from "../src/data/home.js";
import { resetHomeFile } from "../src/catalog/home.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const manifest = JSON.parse(readFileSync(join(root, "kino-plugin.json"), "utf8"));

function freshKino() {
  const { kino } = createKino(manifest);
  globalThis.kino = kino;
  resetHome(); resetHomeFile(); // a fresh kino is a fresh plugin: nothing kept in memory
}

/** freshKino + simula catálogo con parte 0 importada. */
async function seededKino(records, { recentS = [], genres = {} } = {}) {
  freshKino();
  kino.storage.set("kawaii:importPart", "1");
  if (recentS.length) kino.storage.set("kawaii:recentS", JSON.stringify(recentS));
  if (Object.keys(genres).length) kino.storage.set("kawaii:genres", JSON.stringify(genres));
  await kino.catalog.upsert(records);
}

test.after(() => { delete globalThis.kino; });

const mod = await import("../src/plugin.js");

function titleRec(animeId, title, extra = {}) {
  return {
    id: `t:${animeId}`,
    title,
    sort: parseInt(animeId) || 0,
    data: { kind: "series", year: 2020, poster: "https://example.com/p.jpg", genres: ["Acción"], kp: 0, ...extra },
  };
}

// --- search ---

test("search en catálogo vacío → []", async () => {
  freshKino();
  const result = await mod.search({ q: "Naruto", cursor: null });
  assert.ok(Array.isArray(result));
  assert.equal(result.length, 0);
});

test("search encuentra título → KinoItem con id/ref/title/kind", async () => {
  await seededKino([titleRec("123", "Naruto")]);
  kino.storage.set("kawaii:seq", "7"); // search answers once the whole catalog is in
  const result = await mod.search({ q: "Naruto", cursor: null });
  assert.ok(result.length > 0);
  const item = result[0];
  assert.equal(item.id, "123");
  assert.equal(item.ref, "s:123");
  assert.equal(item.title, "Naruto");
  assert.equal(item.kind, "series");
});

// --- details ---

test("details con ref inexistente → null", async () => {
  freshKino();
  const result = await mod.details("s:999");
  assert.equal(result, null);
});

test("details con record en catálogo → { title, poster, year }", async () => {
  freshKino();
  await kino.catalog.upsert([titleRec("123", "Naruto", { poster: "https://example.com/poster.jpg", year: 2002 })]);
  const result = await mod.details("s:123");
  assert.ok(result !== null);
  assert.equal(result.title, "Naruto");
  assert.equal(result.poster, "https://example.com/poster.jpg");
  assert.equal(result.year, 2002);
});

// --- episodes ---

test("episodes con kp=0 → episodios vacíos", async () => {
  freshKino();
  await kino.catalog.upsert([titleRec("123", "Naruto", { kp: 0 })]);
  const result = await mod.episodes("s:123");
  assert.ok(Array.isArray(result.episodes));
  assert.equal(result.episodes.length, 0);
});

test("episodes con kp=1 y una página de keys → episodios parseados correctamente", async () => {
  freshKino();
  await kino.catalog.upsert([
    titleRec("123", "Naruto", { kp: 1 }),
    { id: "t:123:k0", title: "", sort: 123, data: { e: "s1e1,s1e2,s1e3" } },
  ]);
  const result = await mod.episodes("s:123");
  assert.equal(result.episodes.length, 3);
  assert.equal(result.episodes[0].season, 1);
  assert.equal(result.episodes[0].number, 1);
  assert.equal(result.episodes[0].ref, "s:123:s1e1");
  assert.equal(result.episodes[1].number, 2);
  assert.equal(result.episodes[2].number, 3);
});

test("episodes con múltiples seasons → todas las temporadas en episodes, sin seasons", async () => {
  freshKino();
  await kino.catalog.upsert([
    titleRec("456", "Bleach", { kp: 1 }),
    { id: "t:456:k0", title: "", sort: 456, data: { e: "s1e1,s1e2,s2e1,s2e2" } },
  ]);
  const result = await mod.episodes("s:456");
  assert.equal(result.seasons, undefined); // Kino reads the seasons from the episodes
  assert.equal(result.episodes.length, 4);
  // Ordenados por season, number
  assert.equal(result.episodes[0].season, 1);
  assert.equal(result.episodes[2].season, 2);
});

test("episodes con una sola season → sin seasons array", async () => {
  freshKino();
  await kino.catalog.upsert([
    titleRec("789", "OnePiece", { kp: 1 }),
    { id: "t:789:k0", title: "", sort: 789, data: { e: "s1e1,s1e2" } },
  ]);
  const result = await mod.episodes("s:789");
  assert.equal(result.seasons, undefined);
  assert.equal(result.episodes.length, 2);
});

// --- home ---

test("home en catálogo vacío → array (sin crash)", async () => {
  freshKino();
  const result = await mod.home();
  assert.ok(Array.isArray(result));
});

test("home con títulos → al menos fila Recientes", async () => {
  await seededKino(
    [titleRec("1", "Titulo 1"), titleRec("2", "Titulo 2")],
    { recentS: ["1", "2"] },
  );
  const result = await mod.home();
  assert.ok(Array.isArray(result));
  assert.ok(result.length >= 1);
  const recientes = result.find(r => r.ref === "browse:recent");
  assert.ok(recientes, "debe haber fila Recientes");
  assert.ok(recientes.items.length > 0);
});

test("home con títulos de género → fila del género incluida", async () => {
  await seededKino(
    [titleRec("10", "Attack on Titan"), titleRec("11", "Kaguya-sama")],
    { recentS: ["10", "11"], genres: { accion: ["10"], comedia: ["11"] } },
  );
  const result = await mod.home();
  const genreRefs = result.map(r => r.ref);
  assert.ok(genreRefs.includes("browse:genre:accion") || genreRefs.includes("browse:genre:comedia"),
    "debe haber al menos una fila de género");
});

// --- browse ---

test("browse:recent devuelve items y next", async () => {
  await seededKino(
    [titleRec("1", "Titulo 1"), titleRec("2", "Titulo 2")],
    { recentS: ["1", "2"] },
  );
  const result = await mod.browse("browse:recent", null);
  assert.ok(Array.isArray(result.items));
  assert.ok(result.items.length > 0);
  assert.equal(result.items[0].kind, "series");
});

test("browse:genre:accion filtra por género", async () => {
  await seededKino(
    [titleRec("1", "Accion Anime"), titleRec("2", "Comedia Anime")],
    { recentS: ["1", "2"], genres: { accion: ["1"] } },
  );
  const result = await mod.browse("browse:genre:accion", null);
  assert.ok(Array.isArray(result.items));
  // Solo debe haber el de acción
  assert.equal(result.items.length, 1);
  assert.equal(result.items[0].title, "Accion Anime");
});

test("browse ref desconocida → items vacíos", async () => {
  freshKino();
  const result = await mod.browse("browse:unknown", null);
  assert.deepEqual(result.items, []);
  assert.equal(result.next, undefined);
});

test("each episode shows the anime's backdrop as its picture (the source has no stills)", async () => {
  await seededKino([
    titleRec("77", "Beerus", { kp: 1, backdrop: "/b.jpg" }),
    { id: "t:77:k0", title: "", sort: 77, data: { e: "s1e1,s1e2" } },
  ]);
  const { episodes } = await mod.episodes("s:77");
  assert.deepEqual(episodes.map((e) => e.still), ["https://image.tmdb.org/t/p/w780/b.jpg", "https://image.tmdb.org/t/p/w780/b.jpg"]);
});

test("episodes() carries the series block: Kino draws a series page's header from it (details() is for movies)", async () => {
  await seededKino([
    titleRec("78", "Chitose", { kp: 1, backdrop: "/b.jpg", poster: "/p.jpg", overview: "Sinopsis", year: 2025, genres: ["romance"] }),
    { id: "t:78:k0", title: "", sort: 78, data: { e: "s1e1" } },
  ]);
  const { series } = await mod.episodes("s:78");
  assert.equal(series.title, "Chitose");
  assert.equal(series.backdrop, "https://image.tmdb.org/t/p/w1280/b.jpg");
  assert.equal(series.poster, "https://image.tmdb.org/t/p/w500/p.jpg");
  assert.equal(series.overview, "Sinopsis");
  assert.equal(series.year, 2025);
  assert.deepEqual(series.genres, ["Romance"], "names, not slugs");
});

test("details() names its genres too (a movie's page)", async () => {
  await seededKino([titleRec("79", "Peli", { kind: "movie", genres: ["accion", "ciencia-ficcion"] })]);
  assert.deepEqual((await mod.details("s:79")).genres, ["Acción", "Ciencia ficción"]);
});
