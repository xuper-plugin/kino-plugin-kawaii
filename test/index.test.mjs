import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createKino } from "../sdk/kino-shim.mjs";
import {
  readStatus, readMeta, beginImport, completeImport, needsImport, clearAll,
} from "../src/catalog/index.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const manifest = JSON.parse(readFileSync(join(root, "kino-plugin.json"), "utf8"));

// Instala un kino con storage en memoria (sin storageFile) antes de cada prueba.
function freshKino() {
  const { kino } = createKino(manifest);
  globalThis.kino = kino;
}

test.after(() => { delete globalThis.kino; });

test("readStatus() sin datos -> { state: 'empty', updatedAt: 0 }", async () => {
  freshKino();
  const s = await readStatus();
  assert.equal(s.state, "empty");
  assert.equal(s.updatedAt, 0);
});

test("beginImport + readStatus -> state='importing'", async () => {
  freshKino();
  await beginImport({ totalFiles: 5 });
  const s = await readStatus();
  assert.equal(s.state, "importing");
});

test("completeImport + readMeta -> meta con los campos correctos", async () => {
  freshKino();
  await beginImport({ totalFiles: 2 });
  await completeImport({ version: "v1.0", totalTitles: 100, totalEpisodes: 500 });
  const m = await readMeta();
  assert.equal(m.version, "v1.0");
  assert.equal(m.totalTitles, 100);
  assert.equal(m.totalEpisodes, 500);
  assert.ok(typeof m.fetchedAt === "number" && m.fetchedAt > 0);
});

test("needsImport() en estado 'empty' -> true", async () => {
  freshKino();
  assert.equal(await needsImport(), true);
});

test("needsImport() en estado 'ready' -> false", async () => {
  freshKino();
  await beginImport({ totalFiles: 1 });
  await completeImport({ version: "v1", totalTitles: 10, totalEpisodes: 50 });
  assert.equal(await needsImport(), false);
});

test("clearAll + readStatus -> state='empty', updatedAt=0", async () => {
  freshKino();
  await beginImport({ totalFiles: 3 });
  await completeImport({ version: "v2", totalTitles: 20, totalEpisodes: 100 });
  await clearAll();
  const s = await readStatus();
  assert.equal(s.state, "empty");
  assert.equal(s.updatedAt, 0);
});
