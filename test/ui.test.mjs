import test from "node:test";
import assert from "node:assert/strict";
import { numberArt, scrimDown, scrimRight } from "../src/ui/brand.js";
import { navSection, isSection, SECTIONS } from "../src/ui/shell.js";
import { art } from "../scripts/render-ui-art.mjs";
import { readFileSync } from "node:fs";

test("numberArt: 1..10 are PNGs, 11 is none", () => {
  assert.ok(numberArt(1).url.startsWith("data:image/png;base64,"));
  assert.match(numberArt(10).aspect, /^\d+:\d+$/);
  assert.equal(numberArt(11), null);
  assert.ok(scrimDown().startsWith("data:image/png") && scrimRight().startsWith("data:image/png"));
});

test("src/ui/art.js is what the script renders (Kawaii colours)", () => {
  assert.equal(readFileSync(new URL("../src/ui/art.js", import.meta.url), "utf8"), art());
});

test("sections: Inicio, Películas, Series, Explorar, Seguir viendo", () => {
  assert.deepEqual(SECTIONS.map((s) => s.id), ["home", "kind.m", "kind.s", "explore", "seen"]);
  assert.equal(navSection("nav.kind.m"), "kind.m");
  assert.equal(navSection("nav.menu"), "menu");
  assert.equal(navSection("nav.cat.1"), null);
  assert.ok(isSection("menu") && !isSection("explore"));
});
