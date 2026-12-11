import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createKino } from "../sdk/kino-shim.mjs";
import { screen, screenEvent, setupStatus } from "../src/plugin.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const manifest = JSON.parse(readFileSync(join(root, "kino-plugin.json"), "utf8"));

function freshKino() {
  const { kino } = createKino(manifest);
  globalThis.kino = kino;
}

test.after(() => { delete globalThis.kino; });

// screen() en estado vacío → Scaffold (no crash)
test("screen() en estado vacío → Scaffold (no crash)", async () => {
  freshKino();
  const result = await screen({});
  assert.ok(result && typeof result === "object", "must return an object");
  assert.equal(result.type, "Scaffold", "root must be a Scaffold");
});

// screen() tiene timer.ms > 0 (el tick syncTick está activo)
test("screen() tiene timer syncTick activo (ms > 0)", async () => {
  freshKino();
  const result = await screen({});
  // `every` is { ms, event } or an array of them
  const timers = Array.isArray(result.every) ? result.every : (result.every ? [result.every] : []);
  const syncTimer = timers.find((t) => t && t.event === "syncTick");
  assert.ok(syncTimer, "must have a syncTick timer in `every`");
  assert.ok(typeof syncTimer.ms === "number" && syncTimer.ms > 0, "timer.ms must be > 0");
});

// screenEvent(syncTick) → no crash, devuelve objeto
test("screenEvent(syncTick) → no crash, devuelve objeto", async () => {
  freshKino();
  // vault.get() returns null in a fresh kino → getCatalogKey throws → screenEvent handles gracefully
  const result = await screenEvent({ name: "syncTick", state: {} });
  assert.ok(result && typeof result === "object", "must return an object");
  // when vault is not configured the result signals failure without throwing
  assert.ok("state" in result, "result must have a state key");
});

// screenEvent(syncTick) with type field (brief's test format)
test("screenEvent({ type:'syncTick', state:{} }) → no crash", async () => {
  freshKino();
  const result = await screenEvent({ type: "syncTick", state: {} });
  assert.ok(result && typeof result === "object");
});

// screenEvent(refreshCatalog) → no crash
test("screenEvent(refreshCatalog) → no crash", async () => {
  freshKino();
  const result = await screenEvent({ name: "refreshCatalog" });
  assert.ok(result !== undefined && typeof result === "object");
});

// setupStatus() → { ready: boolean, label: string }
test("setupStatus() → { ready: boolean, label: string }", async () => {
  freshKino();
  const s = await setupStatus();
  assert.ok(typeof s === "object" && s !== null, "must return an object");
  assert.ok(typeof s.ready === "boolean", "ready must be a boolean");
  assert.ok(typeof s.label === "string", "label must be a string");
});
