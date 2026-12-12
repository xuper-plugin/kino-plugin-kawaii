import test from "node:test";
import assert from "node:assert/strict";
import { kinoWith, withHomeFile, homeDoc, nodes, seal } from "./fixtures.mjs";
import { ensureHomeFile, resetHomeFile } from "../src/catalog/home.js";
import { resetHome, loadHome } from "../src/data/home.js";
import { clearTreeCache } from "../src/ui/section.js";
import * as P from "../src/plugin.js";

test.beforeEach(() => { resetHome(); resetHomeFile(); clearTreeCache(); });
test.after(() => { delete globalThis.kino; });

const find = (tree, key) => nodes(tree).find((n) => n.key === key);
const PHONE = (state = {}, extra = {}) => ({ device: "phone", caps: ["immersive"], insets: { top: 24 }, state, ...extra });
const INDEX_URL = "https://github.com/xuper-plugin/kino-plugin-kawaii/releases/download/catalog/index-v2.json";

test("first open with a home file but no catalog: the Home, not the progress gate", async () => {
  const env = kinoWith();
  withHomeFile(env);
  await ensureHomeFile();
  await loadHome();
  const tree = await P.screen(PHONE());
  assert.equal(find(tree, "gate-root"), undefined);
  assert.ok(find(tree, "hero5"));
  assert.ok([].concat(tree.every || []).some((t) => t.event === "syncTick"), "the import goes on behind the Home");
});

test("first open with nothing: the gate; its first tick brings the home file and asks for the Home", async () => {
  const env = kinoWith();
  const doc = homeDoc();
  const s = seal(doc);
  const homeUrl = "https://github.com/x/home.json.gz.enc";
  env.files[homeUrl] = { body: s.body };
  env.files[INDEX_URL] = { json: JSON.stringify({ schema: 2, head: 7, base: { seq: 7, parts: [{ url: "https://github.com/x/p0", sha256: "x", iv: "00" }] }, home: { url: homeUrl, sha256: s.sha256, iv: s.iv } }) };
  const gate = await P.screen(PHONE());
  assert.equal(gate.key, "gate-root");
  const r = await P.screenEvent({ name: "syncTick", state: {} });
  assert.equal(r.state.homeLoad, true);
  assert.deepEqual(env.calls, [INDEX_URL, homeUrl], "only the index and the home file: no part yet");
  const tree = await P.screen(PHONE(r.state));
  assert.equal(find(tree, "gate-root"), undefined);
});

test("details and episodes of a Home title before the catalog has it", async () => {
  const env = kinoWith();
  withHomeFile(env);
  await ensureHomeFile();
  const d = await P.details("s:3");
  assert.equal(d.title, "T3");
  assert.equal(d.overview, "Sinopsis 3");
  assert.equal(d.poster, "https://image.tmdb.org/t/p/w500/p3.jpg");
  await assert.rejects(() => P.episodes("s:3"), (e) => e.code === "unavailable" && /Preparando el catálogo/.test(e.userMessage || (e.details && e.details.userMessage) || ""));
  assert.equal(await P.details("s:999"), null);
});

test("navigation: sections by state, Explorar by route, the menu remembers where it came from", async () => {
  kinoWith();
  assert.equal((await P.screenEvent({ name: "nav.kind.m", state: { section: "home" } })).state.section, "kind.m");
  assert.equal((await P.screenEvent({ name: "nav", value: "kind.s", state: {} })).state.section, "kind.s");
  const ex = await P.screenEvent({ name: "nav.explore", state: { section: "home" } });
  assert.equal(ex.route.push, "explore");
  const menu = await P.screenEvent({ name: "nav.menu", state: { section: "kind.s" } });
  assert.equal(menu.state.section, "menu");
  assert.equal(menu.state.from, "kind.s");
});

test("the menu, Explorar and Ajustes screens draw", async () => {
  const env = kinoWith();
  withHomeFile(env);
  await ensureHomeFile();
  assert.ok(find(await P.screen(PHONE({ section: "menu", from: "home" })), "menu-explore"));
  env.kino.storage.set("kawaii:facets", JSON.stringify({ 3: ["s", ["accion"], 2020, "L"] }));
  const r = await P.screenEvent({ name: "exGenre", value: "accion", state: { ex: {} } });
  assert.equal(r.state.ex.g, "accion");
  assert.ok(find(await P.screen(PHONE(r.state, { route: { name: "explore" } })), "exFilters"));
  const s = await P.screenEvent({ name: "openSettings", state: {} });
  assert.equal(s.route.push, "settings");
  assert.ok(find(await P.screen(PHONE({}, { route: { name: "settings" } })), "settingsReload"));
  assert.ok((await P.screenEvent({ name: "searchWait", state: {} })).toast);
});

test("Kino's own Home and browse read the home file's rows", async () => {
  const env = kinoWith();
  withHomeFile(env);
  await ensureHomeFile();
  await loadHome();
  const rows = await P.home();
  assert.ok(rows.some((r) => r.title === "Top 10 de la semana" && r.items.length === 10));
  const b = await P.browse("browse:new");
  assert.equal(b.items[0].id, "11");
  const k = await P.browse("browse:kind:movie");
  assert.ok(k.items.length > 0 && k.items.every((c) => c.kind === "movie"));
});

test("a movie played by its own ref (no episode) plays its first episode", async () => {
  const env = kinoWith();
  env.kino.plugins = { call: async () => ({ streams: [{ url: "https://cdn/x.m3u8" }] }) };
  await env.kino.catalog.upsert([
    { id: "t:77", title: "Peli", sort: 77, data: { kind: "movie", kp: 1 } },
    { id: "t:77:k0", title: "", sort: 77, data: { e: "s1e1" } },
    { id: "e:77:s1e1", title: "", sort: 77, data: { items: [{ server: "Uno", lang: "lat", url: "https://voe/e/1" }] } },
  ]);
  const st = await P.resolve("s:77");
  assert.equal(st.url, "https://cdn/x.m3u8");
});

test("the Home's reload also looks for a new catalog, and its import runs behind the screen", async () => {
  const env = kinoWith();
  const s = seal({ v: 1, remove: [], upsert: [{ id: "t:1", title: "T1", sort: 1, data: { kind: "series", kp: 0 } }] });
  env.files["https://github.com/x/p8"] = { body: s.body };
  env.files[INDEX_URL] = { json: JSON.stringify({ schema: 2, head: 8, base: { seq: 8, parts: [{ url: "https://github.com/x/p8", sha256: s.sha256, iv: s.iv, summary: [["1", "s", [], 1, 2020, "L"]] }] } }) };
  env.kino.storage.set("kawaii:seq", "7");
  env.kino.storage.set("kawaii:importPart", "1");
  const r = await P.screenEvent({ name: "homeTick", state: { homeLoad: true } });
  assert.equal(r.state.updating, true);
  const tree = await P.screen(PHONE(r.state));
  assert.ok([].concat(tree.every || []).some((t) => t.event === "syncTick"));
  assert.ok(find(tree, "importing"), "the banner on top says the catalog is being updated");
});

test("the first seconds' gate says the catalog is being prepared, never 'Sin catálogo'", async () => {
  kinoWith();
  const gate = await P.screen(PHONE());
  assert.equal(find(gate, "gateBar").labelText, "Preparando el catálogo…");
});
