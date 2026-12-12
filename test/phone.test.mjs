import test from "node:test";
import assert from "node:assert/strict";
import { kinoWith, withHomeFile, homeDoc, nodes } from "./fixtures.mjs";
import { ensureHomeFile, resetHomeFile } from "../src/catalog/home.js";
import { loadHome, resetHome } from "../src/data/home.js";
import { homeView } from "../src/ui/home.js";

test.beforeEach(() => { resetHome(); resetHomeFile(); });
test.after(() => { delete globalThis.kino; });

const find = (tree, key) => nodes(tree).find((n) => n.key === key);
const PHONE = { device: "phone", caps: ["immersive"], insets: { top: 24 }, state: {} };

async function dataFrom(doc) {
  const env = kinoWith();
  withHomeFile(env, doc);
  await ensureHomeFile();
  return loadHome();
}

test("phone: hero carousel, Top 10 with numbers, mood tiles, rows in MegaVideo's order", async () => {
  const tree = homeView(PHONE, await dataFrom(homeDoc()));
  const hero = find(tree, "hero5");
  assert.equal(hero.type, "PageView");
  assert.equal(find(tree, "slideTag-1").text, "TENDENCIA #1");
  assert.ok(find(tree, "watch-1").onPressed.go.play);
  const top = find(tree, "top10Row");
  assert.equal(top.children.length, 10);
  assert.ok(find(tree, "topN-1").url.startsWith("data:image/png"));
  assert.equal(find(tree, "moodsGrid").children.length, 6);
  const order = find(tree, "homeRows").children.map((n) => n.key);
  const at = (k) => order.indexOf(k);
  assert.ok(at("top10") >= 0 && at("top10") < at("rail-home_4") && at("rail-home_4") < at("moods") && at("moods") < at("rail-home_5"), order.join(","));
  assert.ok(at("rail-cat_accion") > at("rail-home_5"));
  assert.equal(find(tree, "slideSub-1").text, "Serie · 2020 · Acción");
  assert.equal(find(tree, "slideLangs-1").text, "Latino · Subtitulado");
});

test("phone: without the Top 10 row the hero shows the newest, tagged NUEVO, and there is no Top 10", async () => {
  const doc = homeDoc();
  doc.rows = doc.rows.filter((r) => r.id !== "trend");
  const tree = homeView(PHONE, await dataFrom(doc));
  assert.equal(find(tree, "slideTag-11").text, "NUEVO");
  assert.equal(find(tree, "top10"), undefined);
});

test("phone: a mood tile opens the browse of its genre", async () => {
  const tree = homeView(PHONE, await dataFrom(homeDoc()));
  const tile = find(tree, "mood-isekai");
  assert.equal(tile.onTap.go.browse.ref, "browse:genre:isekai");
  assert.equal(tile.onTap.go.browse.title, "Isekai");
});

test("phone: no data yet draws skeletons, never an empty screen", () => {
  const tree = homeView(PHONE, null);
  assert.ok(find(tree, "heroSkeleton"));
});

test("while the catalog downloads, a visible banner: percentage, bar and how many titles are in; gone once it is in", async () => {
  const data = await dataFrom(homeDoc());
  const busy = homeView({ ...PHONE, state: { importing: true, importPct: 40, importTitles: 1000, importTotal: 2397 } }, data);
  const banner = find(busy, "importing");
  assert.equal(banner.type, "Card");
  assert.equal(nodes(banner).find((n) => n.type === "LinearProgressIndicator").value, 0.4);
  const texts = nodes(banner).filter((n) => n.type === "Text").map((n) => n.text);
  assert.ok(texts.includes("Descargando catálogo… 40 %"), texts.join(" | "));
  assert.ok(texts.includes("1.000 de 2.397 títulos"), texts.join(" | "));
  const upd = homeView({ ...PHONE, state: { updating: true, importPct: 60, importTitles: 1500, importTotal: 2397 } }, data);
  assert.ok(nodes(find(upd, "importing")).some((n) => n.type === "Text" && n.text === "Descargando catálogo… 60 %"));
  assert.equal(find(homeView(PHONE, data), "importing"), undefined);
});

test("the banner says the content can be watched while the catalog finishes downloading", async () => {
  const tree = homeView({ ...PHONE, state: { importing: true, importPct: 10, importTitles: 100, importTotal: 1000 } }, await dataFrom(homeDoc()));
  const hint = find(tree, "importingHint");
  assert.equal(hint.text, "Puedes ir viendo el contenido mientras termina de descargarse.");
  assert.equal(hint.textEn, "You can start watching while it finishes downloading.");
});
