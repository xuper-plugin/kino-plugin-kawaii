import test from "node:test";
import assert from "node:assert/strict";
import { kinoWith, withHomeFile, homeDoc, nodes } from "./fixtures.mjs";
import { ensureHomeFile, resetHomeFile } from "../src/catalog/home.js";
import { loadHome, resetHome } from "../src/data/home.js";
import { tvHomeView } from "../src/ui/tv.js";
import { sectionTree, clearTreeCache } from "../src/ui/section.js";
import { menuView } from "../src/ui/menu.js";
import { exOf, results, exploreTree, EX_EVENTS } from "../src/explore.js";

test.beforeEach(() => { resetHome(); resetHomeFile(); clearTreeCache(); });
test.after(() => { delete globalThis.kino; });

const find = (tree, key) => nodes(tree).find((n) => n.key === key);
async function data() {
  const env = kinoWith();
  withHomeFile(env, homeDoc());
  await ensureHomeFile();
  return loadHome();
}

test("TV with focusDetails: the focused card drives the backdrop, cards carry focusData", async () => {
  const tree = tvHomeView({ device: "tv", caps: ["focusDetails", "immersive"], state: {} }, await data());
  assert.equal(find(tree, "tvBackdrop").focusSlot, "backdrop");
  const cards = nodes(tree).filter((n) => n.type === "titleCard");
  assert.ok(cards.length > 0 && cards.every((c) => c.focusData && c.focusData.ref));
  assert.equal(find(tree, "tvTitle").focusSlot, "title");
});

test("TV without focusDetails: the first slide's title, fixed", async () => {
  const tree = tvHomeView({ device: "tv", caps: [], state: {} }, await data());
  assert.equal(find(tree, "tvTitle").text, "T1");
  assert.equal(find(tree, "tvTitle").focusSlot, undefined);
});

test("Películas: only movie cards, its own Top 10 (the most watched) and genre rows", async () => {
  const tree = sectionTree({ device: "phone", caps: ["immersive"], state: { section: "kind.m" } }, await data(), "kind.m");
  const cards = nodes(tree).filter((n) => n.type === "titleRail").flatMap((r) => r.items);
  assert.ok(cards.length > 0 && cards.every((c) => c.kind === "movie"));
  assert.equal(find(tree, "slideTag-31").text, "POPULAR #1");
  assert.ok(find(tree, "rail-genre_accion"));
});

test("the menu lists the five sections and Ajustes, the current one checked", () => {
  const tree = menuView({ device: "phone", caps: ["immersive"], state: { section: "menu", from: "kind.s" } });
  const tiles = nodes(tree).filter((n) => n.type === "ListTile").map((n) => n.key);
  assert.deepEqual(tiles, ["menu-home", "menu-kind.m", "menu-kind.s", "menu-explore", "menu-seen", "menu-settings"]);
  assert.ok(find(tree, "menu-kind.s-here"));
});

test("Explorar: filters over the facets (genre, kind, year, language), newest first", () => {
  const facets = { 1: ["s", ["accion", "isekai"], 2024, "LS"], 2: ["m", ["isekai"], 2019, "S"], 3: ["s", ["romance"], 2024, "L"], 4: ["s", ["isekai"], 2024, "E"] };
  assert.deepEqual(results(facets, exOf({ g: "isekai" }, ["isekai", "romance", "accion"])), ["4", "2", "1"]);
  assert.deepEqual(results(facets, exOf({ g: "isekai", k: "s" }, ["isekai"])), ["4", "1"]);
  assert.deepEqual(results(facets, exOf({ y: "2010s" }, [])), ["2"]);
  assert.deepEqual(results(facets, exOf({ l: "L" }, [])), ["3", "1"]);
  assert.deepEqual(results(facets, exOf({ o: "year" }, [])), ["4", "3", "1", "2"]);
  assert.equal(exOf({ g: "nope" }, ["isekai"]).g, "");
  assert.deepEqual(EX_EVENTS.exGenre(exOf({}), "isekai").g, "isekai");
});

test("Explorar's page: the filters, the count and a grid; no category, no verified switch", () => {
  const ex = exOf({}, ["accion"]);
  const tree = exploreTree({ ex, genres: ["accion"], items: [{ id: "1", ref: "s:1", title: "T1" }], total: 1, ctx: { device: "phone", caps: ["immersive"], state: {} } });
  assert.ok(find(tree, "exGrid") && find(tree, "exGenre") && find(tree, "exYear") && find(tree, "exLang"));
  assert.equal(find(tree, "exCat"), undefined);
  assert.equal(find(tree, "exOk"), undefined);
  assert.equal(find(tree, "exGenre").options.find((o) => o.value === "accion").label, "Acción");
});
