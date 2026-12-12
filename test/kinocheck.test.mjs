// Every screen the plugin draws, read by the SDK's copy of Kino's screen reader: nothing may be dropped.
import test from "node:test";
import assert from "node:assert/strict";
import { checkScreenTree } from "../sdk/screen.mjs";
import { kinoWith, withHomeFile } from "./fixtures.mjs";
import { ensureHomeFile, resetHomeFile } from "../src/catalog/home.js";
import { loadHome, resetHome } from "../src/data/home.js";
import { clearTreeCache } from "../src/ui/section.js";
import * as P from "../src/plugin.js";

test.after(() => { delete globalThis.kino; });

async function setup() {
  resetHome(); resetHomeFile(); clearTreeCache();
  const env = kinoWith();
  withHomeFile(env);
  await ensureHomeFile();
  await loadHome();
  env.kino.storage.set("kawaii:facets", JSON.stringify({ 3: ["s", ["accion"], 2020, "L"] }));
  return env;
}

const CASES = [
  ["phone home", { device: "phone", caps: ["immersive"], insets: { top: 24 }, state: {} }],
  ["phone degraded", { device: "phone", caps: [], state: {} }],
  ["tv home focusDetails", { device: "tv", caps: ["immersive", "focusDetails"], state: {} }],
  ["tv home plain", { device: "tv", caps: [], state: {} }],
  ["phone películas", { device: "phone", caps: ["immersive"], state: { section: "kind.m" } }],
  ["tv series", { device: "tv", caps: ["focusDetails"], state: { section: "kind.s" } }],
  ["phone seguir viendo", { device: "phone", caps: ["immersive"], state: { section: "seen" } }],
  ["phone menu", { device: "phone", caps: ["immersive"], state: { section: "menu", from: "home" } }],
  ["phone explorar", { device: "phone", caps: ["immersive"], state: {}, route: { name: "explore" } }],
  ["tv explorar", { device: "tv", caps: [], state: {}, route: { name: "explore" } }],
  ["phone ajustes", { device: "phone", caps: ["immersive"], state: {}, route: { name: "settings" } }],
  ["phone importing banner", { device: "phone", caps: ["immersive"], state: { importing: true, importPct: 40 } }],
  ["tv updating banner", { device: "tv", caps: ["focusDetails"], state: { updating: true, importPct: 60 } }],
];

for (const [name, ctx] of CASES) {
  test("Kino keeps every node: " + name, async () => {
    await setup();
    const tree = await P.screen(ctx);
    const { dropped } = checkScreenTree(tree, "es", undefined, { apiVersion: 37 });
    assert.deepEqual(dropped, []);
  });
}

for (const [name, ctx, supporter] of [
  ["paywall phone", { device: "phone", caps: [], state: {} }, false],
  ["paywall tv", { device: "tv", caps: [], state: {} }, false],
  ["gate", { device: "phone", caps: [], state: { progress: 0.4, label: "Importando catálogo: parte 2 de 5…" } }, true],
  ["gate failed", { device: "phone", caps: [], state: { syncFailed: true } }, true],
]) {
  test("Kino keeps every node: " + name, async () => {
    resetHome(); resetHomeFile(); clearTreeCache();
    if (!supporter) globalThis.__realSupporter = true;
    try {
      kinoWith();
      const tree = await P.screen(ctx);
      assert.deepEqual(checkScreenTree(tree, "es", undefined, { apiVersion: 37 }).dropped, []);
    } finally { delete globalThis.__realSupporter; }
  });
}
