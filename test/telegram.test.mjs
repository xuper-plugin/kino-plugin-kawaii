// The Telegram welcome and floating button (src/telegram.js, golden copy in _standard/src/std) behind the owner's switch, around
// Kawaii's own welcome: the paywall and the gate go first; the Telegram welcome shows over the drawn home on a plain opening.
import test from "node:test";
import assert from "node:assert/strict";
import { kinoWith, withHomeFile, nodes } from "./fixtures.mjs";
import { resetHome } from "../src/data/home.js";
import { resetHomeFile, ensureHomeFile } from "../src/catalog/home.js";
import { checkScreenTree, checkScreenAnswer } from "../sdk/screen.mjs";
import * as P from "../src/plugin.js";

const CONFIG = "https://raw.githubusercontent.com/xuper-plugin/kino-assets/main/config.json";
const TG = "https://t.me/Kinoapptv";
const ON = { enabled: true, welcome: true, button: true, welcomeVersion: 1, url: TG,
  imageTv: "https://raw.githubusercontent.com/xuper-plugin/kino-assets/main/telegram/welcome-tv.jpg",
  imagePhone: "https://raw.githubusercontent.com/xuper-plugin/kino-assets/main/telegram/welcome-phone.jpg", exclude: [] };

test.beforeEach(() => { resetHome(); resetHomeFile(); });
test.after(() => { delete globalThis.kino; delete globalThis.__realSupporter; });

/** A kino with the switch at [telegram] (null: config.json is missing) and a drawable home. */
async function fresh(telegram = ON, { home = true } = {}) {
  const env = kinoWith(telegram ? { [CONFIG]: { json: JSON.stringify({ telegram }) } } : {});
  if (home) { withHomeFile(env); await ensureHomeFile(); }
  return env;
}
const isWelcome = (a) => !!(a && a.state && a.state.tg && a.state.tg.welcome === true);
const open = (device = "phone", extra = {}) => P.screenEvent({ name: "open", state: {}, device, route: { name: "main", params: {} }, ...extra });
const screenOf = (a, device = "phone", route = { name: "main", params: {} }) => P.screen({ state: { ...(a && a.state) }, device, route });
const hasTg = (t) => nodes(t).some((n) => n.type === "FloatingActionButton" || n.key === "tgWelcome");

test("the paywall goes first: no switch read, no welcome, no button over it", async () => {
  globalThis.__realSupporter = true;
  await fresh();
  const a = await open();
  assert.ok(!isWelcome(a));
  assert.equal(a.state && a.state.tg, undefined);
  assert.ok(!hasTg(await screenOf(a)));
  delete globalThis.__realSupporter;
});

test("supporter, drawn home: the welcome IS the home until Close, then the button; join opens the group", async () => {
  await fresh();
  const a = await open();
  assert.ok(isWelcome(a));
  assert.equal(a.ui, undefined, "no pop-up open");
  const w = await screenOf(a);
  assert.equal(w.body.key, "tgWelcome");
  assert.equal(w.floatingActionButton, undefined);
  assert.deepEqual(checkScreenTree(JSON.parse(JSON.stringify(w)), "es", undefined, { apiVersion: 37 }).dropped, []);
  const again = await open();
  assert.ok(isWelcome(again), "not marked seen at open");
  const c = await P.screenEvent({ name: "tgJoin", arg: "close", state: a.state });
  assert.equal(c.state.tg.welcome, false);
  assert.ok(globalThis.kino.storage.get("tgSeen"), "tgSeen stored on close");
  const home = await P.screen({ state: { ...a.state, ...c.state }, device: "phone", route: { name: "main", params: {} } });
  assert.equal(home.floatingActionButton.key, "tgFab");
  assert.ok(!isWelcome(await open()), "never again");
  const j = await P.screenEvent({ name: "tgJoin", arg: "join", state: { tg: { ...a.state.tg, welcome: false } } });
  assert.deepEqual(j.go, { url: { href: TG, title: "Vas a salir al grupo de Telegram oficial de Kino" } });
  assert.deepEqual(checkScreenAnswer(JSON.parse(JSON.stringify(j)), "es", {}).dropped, []);
});

test("TV: 16:9 picture with only Continuar", async () => {
  await fresh();
  const a = await open("tv");
  const w = nodes(await screenOf(a, "tv")).find((n) => n.key === "tgWelcome");
  assert.equal(nodes(w).find((n) => n.type === "Image").aspect, "16:9");
  assert.ok(!nodes(w).some((n) => n.label === "Unirme"));
});

test("no home drawn yet (the gate): the welcome does not start", async () => {
  await fresh(ON, { home: false });
  assert.ok(!isWelcome(await open()));
});

test("a deep link opening gets no welcome", async () => {
  await fresh();
  assert.ok(!isWelcome(await open("phone", { route: { name: "main", params: {}, args: { id: "s:1" } } })));
});

test("switch off or never read: nothing; settings and Explorar never get it", async () => {
  for (const telegram of [{ ...ON, enabled: false }, null]) {
    await fresh(telegram);
    const a = await open();
    assert.ok(!isWelcome(a));
    assert.ok(!hasTg(await screenOf(a)));
  }
  await fresh();
  const a = await open();
  for (const name of ["settings", "explore"]) assert.ok(!hasTg(await screenOf(a, "phone", { name, params: {} })), name);
});
