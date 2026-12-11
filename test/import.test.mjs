import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createKino } from "../sdk/kino-shim.mjs";
import { beginImport, completeImport } from "../src/catalog/index.js";
import { INDEX_URL, fetchIndex, getCatalogKey, fetchCatalogFile, step, status } from "../src/catalog/import.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const manifest = JSON.parse(readFileSync(join(root, "kino-plugin.json"), "utf8"));

// Fresh in-memory kino for each test.
function freshBase() {
  const { kino } = createKino(manifest);
  return kino;
}

test.after(() => { delete globalThis.kino; });

// ---- fetchIndex ----

test("fetchIndex() devuelve { version, files } desde kino.fetch", async () => {
  const base = freshBase();
  const fakeIndex = { version: "v1.0.0", files: [{ name: "catalog-000.bin", sha256: "abc123", size: 100, iv: "00".repeat(16) }] };
  globalThis.kino = {
    ...base,
    fetch: async () => ({ ok: true, status: 200, json: () => fakeIndex }),
  };
  const ix = await fetchIndex();
  assert.equal(ix.version, "v1.0.0");
  assert.equal(ix.files.length, 1);
  assert.equal(ix.files[0].name, "catalog-000.bin");
});

test("fetchIndex() lanza si kino.fetch devuelve !ok", async () => {
  const base = freshBase();
  globalThis.kino = {
    ...base,
    fetch: async () => ({ ok: false, status: 404, json: () => null }),
  };
  await assert.rejects(fetchIndex, (e) => e.code === "download_failed");
});

test("fetchIndex() lanza si el schema es inesperado", async () => {
  const base = freshBase();
  globalThis.kino = {
    ...base,
    fetch: async () => ({ ok: true, status: 200, json: () => ({ wrong: true }) }),
  };
  await assert.rejects(fetchIndex, (e) => e.code === "invalid_response");
});

// ---- getCatalogKey ----

test("getCatalogKey() devuelve el hex key desde vault + crypto", async () => {
  const base = freshBase();
  const KEY_HEX = "aabbccdd".repeat(8); // 64 hex chars
  globalThis.kino = {
    ...base,
    secret: () => "__mock_constKey__",
    vault: { get: async () => ({ v: 1, iv: "00".repeat(8), data: "encbase64" }) },
    crypto: { ...base.crypto, decrypt: () => JSON.stringify({ catalogKey: KEY_HEX }) },
  };
  const key = await getCatalogKey();
  assert.equal(key, KEY_HEX);
});

test("getCatalogKey() lanza si vault.get() devuelve null", async () => {
  const base = freshBase();
  globalThis.kino = {
    ...base,
    vault: { get: async () => null },
  };
  await assert.rejects(getCatalogKey, (e) => e.code === "unavailable");
});

test("getCatalogKey() lanza si el payload descifrado no tiene catalogKey", async () => {
  const base = freshBase();
  globalThis.kino = {
    ...base,
    secret: () => "__mock__",
    vault: { get: async () => ({ v: 1, iv: "00".repeat(8), data: "encbase64" }) },
    crypto: { ...base.crypto, decrypt: () => JSON.stringify({ otherField: "nope" }) },
  };
  await assert.rejects(getCatalogKey, (e) => e.code === "unavailable");
});

// ---- status ----

test("status() en estado vacío -> ready:false, importing:false, progress:0", async () => {
  globalThis.kino = freshBase();
  const s = await status();
  assert.equal(s.ready, false);
  assert.equal(s.importing, false);
  assert.equal(s.progress, 0);
});

test("status() en estado 'importing' -> ready:false, importing:true", async () => {
  globalThis.kino = freshBase();
  await beginImport({ totalFiles: 3 });
  const s = await status();
  assert.equal(s.ready, false);
  assert.equal(s.importing, true);
});

test("status() en estado 'ready' -> ready:true, progress:1", async () => {
  globalThis.kino = freshBase();
  await beginImport({ totalFiles: 1 });
  await completeImport({ version: "v1", totalTitles: 10, totalEpisodes: 50 });
  const s = await status();
  assert.equal(s.ready, true);
  assert.equal(s.progress, 1);
});

// ---- step ----

test("step() en estado 'ready' (no stale) -> done:true, progress:1", async () => {
  globalThis.kino = freshBase();
  await beginImport({ totalFiles: 1 });
  await completeImport({ version: "v1", totalTitles: 10, totalEpisodes: 50 });
  const r = await step();
  assert.equal(r.done, true);
  assert.equal(r.progress, 1);
});

test("step() completo con un solo archivo -> llega a done:true", async () => {
  const base = freshBase();
  const KEY_HEX = "aabbccdd".repeat(8);
  const SHA = "deadbeef01deadbeef01deadbeef01deadbeef01deadbeef01deadbeef01dead";
  const fakeIndex = { version: "v2.0.0", files: [{ name: "catalog-000.bin", sha256: SHA, size: 200, iv: "ff".repeat(16) }] };
  const docJson = JSON.stringify({ v: 1, upsert: [{ id: "t:1", title: "Test Anime", sort: 1, data: {} }], remove: [], summary: {} });

  globalThis.kino = {
    ...base,
    secret: () => "__mock__",
    vault: { get: async () => ({ v: 1, iv: "00".repeat(8), data: "enc" }) },
    crypto: {
      ...base.crypto,
      decrypt: (alg) => alg === "aes-256-cbc" ? JSON.stringify({ catalogKey: KEY_HEX }) : "gz_placeholder",
      hash: () => SHA,
      gunzip: () => docJson,
    },
    fetch: async (url) => url.includes("index.json")
      ? { ok: true, status: 200, json: () => fakeIndex }
      : { ok: true, status: 200, base64: () => "filebase64" },
  };

  const r = await step();
  assert.equal(r.done, true);
  assert.equal(r.progress, 1);
});

test("INDEX_URL está exportada y apunta al repo correcto", () => {
  assert.ok(INDEX_URL.includes("kinotvapp/kino-plugin-kawaii"));
  assert.ok(INDEX_URL.endsWith("index.json"));
});
