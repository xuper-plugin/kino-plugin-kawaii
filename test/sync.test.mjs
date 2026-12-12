import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createCipheriv, createHash, randomBytes } from "node:crypto";
import { gzipSync } from "node:zlib";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createKino } from "../sdk/kino-shim.mjs";
import { step, status, getRecentS, getGenres, getFacets } from "../src/catalog/sync.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const manifest = JSON.parse(readFileSync(join(root, "kino-plugin.json"), "utf8"));

/** One sealed part as the catalog release publishes it: gzip → AES-256-GCM (tag appended), base64. */
function sealPart(doc, key) {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key, iv);
  const body = Buffer.concat([c.update(gzipSync(JSON.stringify(doc))), c.final(), c.getAuthTag()]).toString("base64");
  return { body, iv: iv.toString("hex"), sha256: createHash("sha256").update(Buffer.from(body, "base64")).digest("hex") };
}

test.after(() => { delete globalThis.kino; });

test("sin importFile: cada parte se baja, descifra y escribe por tramos hasta terminar", async () => {
  const key = randomBytes(32);
  const ids = ["3", "2", "1"];
  const docs = [
    { upsert: ids.slice(0, 2).map((id) => ({ id: "t:" + id, title: "T" + id, sort: +id, data: { kind: "series" } })) },
    { upsert: [{ id: "t:1", title: "T1", sort: 1, data: { kind: "series" } }] },
  ];
  const sealed = docs.map((d) => sealPart(d, key));
  const parts = sealed.map((s, i) => ({
    url: `https://github.com/x/part-${i}`, sha256: s.sha256, iv: s.iv,
    summary: i === 0 ? [["3", "s", ["accion"], 1, 2026, "L"], ["2", "s", [], 1, 2025, "L"]] : [["1", "s", ["accion"], 1, 2024, "L"]],
  }));
  const { kino } = createKino(manifest);
  const fetched = [];
  globalThis.kino = {
    ...kino,
    catalog: { ...kino.catalog, importFile: undefined },
    fetch: async (url) => {
      fetched.push(url);
      const i = parts.findIndex((p) => p.url === url);
      return { ok: true, status: 200, base64: () => sealed[i].body };
    },
  };
  kino.storage.set("kawaii:index", JSON.stringify({ schema: 2, head: 7, base: { seq: 7, parts } }));
  kino.storage.set("kawaii:indexAt", String(Date.now()));

  const catalogKey = key.toString("hex");
  let r, n = 0;
  do { r = await step({ catalogKey }); n++; } while (!r.done && n < 10);
  assert.equal(r.done, true);
  assert.deepEqual(fetched, parts.map((p) => p.url));
  assert.equal(await globalThis.kino.catalog.count(), 3);
  assert.deepEqual(getRecentS(), ["3", "2", "1"]);
  assert.deepEqual(getGenres().accion, ["3", "1"]);
  assert.equal(status().ready, true);
  assert.deepEqual(getFacets()["3"], ["s", ["accion"], 2026, "L"], "Explorar's facets come from the summaries");
  assert.equal(Object.keys(getFacets()).length, 3);
});

test("titlesAt: how many titles a progress means, from each part's count", async () => {
  const { titlesAt } = await import("../src/catalog/sync.js");
  assert.equal(titlesAt(0, [500, 500, 397]), 0);
  assert.equal(titlesAt(2 / 3, [500, 500, 397]), 1000);
  assert.equal(titlesAt(0.5, [500, 500, 397]), 750, "half of part 1 written");
  assert.equal(titlesAt(1, [500, 500, 397]), 1397);
});
