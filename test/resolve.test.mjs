import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createKino } from "../sdk/kino-shim.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const manifest = JSON.parse(readFileSync(join(root, "kino-plugin.json"), "utf8"));
const mod = await import("../src/plugin.js");

/** A kino whose resolver door answers `answer(url)` (a stream set, or throws). */
async function kinoWith(servers, answer) {
  const { kino } = createKino(manifest);
  const calls = [];
  globalThis.kino = { ...kino, plugins: { call: async (_alias, _call, arg) => { calls.push(arg.url); return answer(arg.url); } } };
  await globalThis.kino.catalog.upsert([{ id: "e:1234:s1e5", title: "", sort: 1234, data: { items: servers } }]);
  return calls;
}
const missing = () => { throw Object.assign(new Error("no resolver"), { code: "provider_missing" }); };
const SERVERS = [
  { server: "Sub", lang: "sub", url: "https://voe.example/e/sub" },
  { server: "Uno", lang: "lat", url: "https://voe.example/e/uno" },
  { server: "Dos", lang: "lat", url: "https://okru.example/e/dos" },
];

test.after(() => { delete globalThis.kino; });

test("parseRef: episodio, episodio con copia y forma season:episode", () => {
  assert.deepEqual(mod.parseRef("s:1234:s1e5"), { animeId: "1234", epRef: "s1e5", alt: 0 });
  assert.deepEqual(mod.parseRef("s:1234:s1e5:alt2"), { animeId: "1234", epRef: "s1e5", alt: 2 });
  assert.deepEqual(mod.parseRef("s:1234:1:5"), { animeId: "1234", epRef: "s1e5", alt: 0 });
  assert.equal(mod.parseRef("s:1234").epRef, null);
});

test("resolve sin servidores → not_found", async () => {
  await kinoWith([], () => ({ streams: [] }));
  await assert.rejects(() => mod.resolve("s:1234:s1e6"), (e) => e.code === "not_found");
});

test("resolve: el mejor idioma primero, url real del resolutor y copias solo del mismo idioma", async () => {
  const calls = await kinoWith(SERVERS, (url) => ({ streams: [{ url: url + ".m3u8", referer: "https://voe.example/" }] }));
  const s = await mod.resolve("s:1234:s1e5");
  assert.equal(calls[0], "https://voe.example/e/uno");
  assert.equal(s.url, "https://voe.example/e/uno.m3u8");
  assert.equal(s.headers.Referer, "https://voe.example/");
  assert.equal(s.mime, undefined);
  assert.deepEqual(s.alternatives.map((a) => a.ref), ["s:1234:s1e5:alt2"]); // "Dos" (index 1 of the sorted list), never the sub
});

test("resolve: si un servidor no da stream prueba el siguiente; el caído queda como copia", async () => {
  await kinoWith(SERVERS, (url) => ({ streams: url.includes("uno") ? [] : [{ url: url + ".mp4" }] }));
  const s = await mod.resolve("s:1234:s1e5");
  assert.equal(s.url, "https://okru.example/e/dos.mp4");
  assert.deepEqual(s.alternatives.map((a) => a.ref), ["s:1234:s1e5:alt1"]);
});

test("resolve de una copia perezosa → ese servidor", async () => {
  const calls = await kinoWith(SERVERS, (url) => ({ streams: [{ url: url + ".mp4" }] }));
  const s = await mod.resolve("s:1234:s1e5:alt2");
  assert.deepEqual(calls, ["https://okru.example/e/dos"]);
  assert.equal(s.url, "https://okru.example/e/dos.mp4");
});

test("resolve sin resolutor instalado → entrega la página como embed", async () => {
  await kinoWith(SERVERS, missing);
  const s = await mod.resolve("s:1234:s1e5");
  assert.deepEqual(s, { embed: "https://voe.example/e/uno", label: "Uno · Latino" });
});

test("resolve: ningún servidor responde → unavailable", async () => {
  await kinoWith(SERVERS, () => ({ streams: [] }));
  await assert.rejects(() => mod.resolve("s:1234:s1e5"), (e) => e.code === "unavailable");
});

test("Delta (its host hangs the resolver) is tried last: Epsilon, then Gamma, within the same language", async () => {
  const servers = [
    { server: "Delta", lang: "lat", url: "https://byseraguci.com/e/1" },
    { server: "Epsilon", lang: "lat", url: "https://lplaygo.com/e/1" },
    { server: "Gamma", lang: "lat", url: "https://juliaeachsomeone.com/e/1" },
  ];
  const calls = await kinoWith(servers, (url) => { if (url.includes("byseraguci")) throw Object.assign(new Error("hung"), { code: "timeout" }); return { streams: [{ url: "https://cdn/ok.m3u8" }] }; });
  const st = await mod.resolve("s:1234:s1e5");
  assert.equal(calls[0], "https://lplaygo.com/e/1");
  assert.equal(st.url, "https://cdn/ok.m3u8");
  assert.deepEqual(st.alternatives.map((a) => a.label), ["Gamma · Latino", "Delta · Latino"]);
});

test("resolve logs each server it tries: its name, language, the URL handed to the resolver, the time and the outcome", async () => {
  const servers = [
    { server: "Gamma", lang: "lat", url: "https://juliaeachsomeone.com/e/2" },
    { server: "Epsilon", lang: "lat", url: "https://lplaygo.com/e/1" },
  ];
  await kinoWith(servers, (url) => { if (url.includes("lplaygo")) throw Object.assign(new Error("boom"), { code: "timeout" }); return { streams: [{ url: "https://cdn/ok.m3u8" }] }; });
  const lines = [];
  globalThis.kino.log = (m) => lines.push(String(m));
  await mod.resolve("s:1234:s1e5");
  const all = lines.join("\n");
  assert.match(all, /s1e5.*2 servers/);
  assert.match(all, /Epsilon · lat .*https:\/\/lplaygo\.com\/e\/1.*timeout/);
  assert.match(all, /Gamma · lat .*https:\/\/juliaeachsomeone\.com\/e\/2.*ok/);
});
