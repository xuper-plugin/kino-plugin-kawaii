// Shared test helpers: files sealed as the catalog release publishes them, a home file, a kino with a fake network.
import { readFileSync } from "node:fs";
import { createCipheriv, createHash, randomBytes } from "node:crypto";
import { gzipSync } from "node:zlib";
import { createKino } from "../sdk/kino-shim.mjs";

export const manifest = JSON.parse(readFileSync(new URL("../kino-plugin.json", import.meta.url), "utf8"));
export const KEY = randomBytes(32);
export const KEY_HEX = KEY.toString("hex");

/** gzip → AES-256-GCM (tag appended), base64, with its iv and sha256 (of the sealed bytes) as the index names them. */
export function seal(doc, key = KEY) {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key, iv);
  const raw = typeof doc === "string" ? doc : JSON.stringify(doc);
  const body = Buffer.concat([c.update(gzipSync(raw)), c.final(), c.getAuthTag()]).toString("base64");
  return { body, iv: iv.toString("hex"), sha256: createHash("sha256").update(Buffer.from(body, "base64")).digest("hex") };
}

/** A home card as the generator writes it. */
export const hcard = (id, extra = {}) => ({ id: String(id), kind: "series", title: "T" + id, year: 2020, poster: "/p" + id + ".jpg",
  backdrop: "/b" + id + ".jpg", genres: ["accion"], langs: "LS", overview: "Sinopsis " + id, ...extra });

/** A home file: Top 10, Nuevos capítulos (with badges), Estrenos, a genre row, the kind rows. */
export function homeDoc() {
  const ids = (from, n) => Array.from({ length: n }, (_, i) => from + i);
  return { v: 1, at: 1, rows: [
    { id: "trend", title: "Top 10 de la semana", titleEn: "This week's Top 10", items: ids(1, 10).map((i) => hcard(i)) },
    { id: "new", title: "Nuevos capítulos", titleEn: "New episodes", ref: "browse:new", items: ids(11, 6).map((i) => hcard(i, { badge: "Ep " + i })) },
    { id: "premieres", title: "Estrenos", titleEn: "Premieres", ref: "browse:premieres", items: ids(21, 5).map((i) => hcard(i)) },
    { id: "genre.accion", title: "Acción", titleEn: "Action", ref: "browse:genre:accion", items: ids(1, 6).map((i) => hcard(i)) },
    { id: "kind.movie.trend", title: "Populares", titleEn: "Popular", ref: "browse:kind:movie", items: ids(31, 4).map((i) => hcard(i, { kind: "movie" })) },
    { id: "kind.movie.genre.accion", title: "Acción", titleEn: "Action", ref: "browse:genre:accion", items: ids(31, 4).map((i) => hcard(i, { kind: "movie" })) },
    { id: "kind.series.trend", title: "Populares", titleEn: "Popular", ref: "browse:kind:series", items: ids(1, 10).map((i) => hcard(i)) },
  ] };
}

/**
 * A fresh kino whose fetch serves `files` ({ url: { body } } or { url: { status } }); `calls` lists the urls asked for.
 * `importFile: undefined` unless `native` (the manual import path).
 */
export function kinoWith(files = {}, { native = false } = {}) {
  const { kino } = createKino(manifest);
  const calls = [];
  const k = {
    ...kino,
    secret: (name) => (name === "catalogKey" ? KEY_HEX : kino.secret(name)),
    catalog: { ...kino.catalog, ...(native ? {} : { importFile: undefined }) },
    fetch: async (url) => {
      calls.push(url);
      const f = files[url];
      if (!f) throw Object.assign(new Error("offline"), { code: "network" });
      if (f.status) return { ok: false, status: f.status, base64: () => "", json: () => null, text: () => "" };
      return { ok: true, status: 200, base64: () => f.body, json: () => JSON.parse(f.json), text: () => f.json };
    },
  };
  globalThis.kino = k;
  return { kino: globalThis.kino, calls, files }; // the preload wraps what it is given: the global one is the one the plugin sees
}

/** Puts a sealed home file in `files` and an index naming it in storage. */
export function withHomeFile(env, doc = homeDoc(), url = "https://github.com/x/home.json.gz.enc") {
  const s = seal(doc);
  env.files[url] = { body: s.body };
  const ix = { schema: 2, head: 7, base: { seq: 7, parts: [] }, home: { url, sha256: s.sha256, iv: s.iv, bytes: 1, at: 1 } };
  env.kino.storage.set("kawaii:index", JSON.stringify(ix));
  env.kino.storage.set("kawaii:indexAt", String(Date.now()));
  return { ix, sealed: s };
}

/** Every node of a tree, depth first. */
export function nodes(n, out = []) {
  if (!n || typeof n !== "object") return out;
  if (Array.isArray(n)) { for (const x of n) nodes(x, out); return out; }
  if (n.type) out.push(n);
  for (const v of Object.values(n)) if (v && typeof v === "object") nodes(v, out);
  return out;
}
