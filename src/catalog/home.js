// The home file: the Home's rows already put together by the generator (index-v2.json names it as `home`), downloaded before
// the catalog so the screen draws at once. Sealed like the parts (gzip → AES-256-GCM with the catalog key). Kept in storage.
import { readIndex, getCatalogKey } from "./sync.js";

const K = { file: "kawaii:homeFile", sha: "kawaii:homeSha", bad: "kawaii:homeBadSha" };
const TIMEOUT_MS = 4000;

let memo = /** @type {any} */ (null);
let memoSha = ""; // the sha the memo was read at: another sandbox may have kept a newer file
const str = (v) => typeof v === "string" && v.length > 0;

/** The home file checked: rows with an id, a title and cards (each with an id, a title and a poster); null when none is left. */
export function validHomeFile(doc) {
  if (!doc || typeof doc !== "object" || doc.v !== 1 || !Array.isArray(doc.rows)) return null;
  const rows = doc.rows
    .filter((r) => r && str(r.id) && str(r.title) && Array.isArray(r.items))
    .map((r) => ({ ...r, items: r.items.filter((c) => c && str(c.id) && str(c.title) && str(c.poster)) }))
    .filter((r) => r.items.length > 0);
  return rows.length ? { v: 1, at: Number(doc.at) || 0, rows } : null;
}

/** The kept home file, or null. Synchronous. */
export function readHomeFile() {
  let sha = "";
  try { sha = String(kino.storage.get(K.sha) || ""); } catch { /* no storage */ }
  if (memo && memoSha === sha) return memo;
  try { memo = validHomeFile(JSON.parse(kino.storage.get(K.file) || "null")); } catch { memo = null; }
  memoSha = sha;
  return memo;
}

/** The sha of the kept home file ("" when none): what the home data was read from. */
export const homeFileSha = () => (readHomeFile() ? String(kino.storage.get(K.sha) || "") : "");

/** The raw card of title [id] in the home file, or null. */
export function homeCard(id) {
  const f = readHomeFile();
  if (!f) return null;
  for (const r of f.rows) for (const c of r.items) if (c.id === String(id)) return c;
  return null;
}

/**
 * Downloads the home file the index names when its sha is new: checks the sha, decrypts, inflates, validates, keeps it.
 * True when a new one was kept. Any failure keeps what was there and answers false.
 */
export async function ensureHomeFile({ timeoutMs = TIMEOUT_MS } = {}) {
  let bad = "";
  try {
    const h = readIndex()?.home;
    if (!h || !str(h.url) || !str(h.sha256) || !str(h.iv)) return false;
    if (h.sha256 === kino.storage.get(K.sha) && readHomeFile()) return false;
    if (h.sha256 === kino.storage.get(K.bad)) return false; // this one failed already: wait for the index to name another
    const r = await kino.fetch(h.url, { timeoutMs });
    if (!r.ok) throw new Error("HTTP " + r.status);
    bad = h.sha256; // from here a failure is the file's, not the network's
    const body = r.base64();
    if (kino.crypto.hash("sha256", body, { inputEncoding: "base64" }) !== h.sha256) throw new Error("bad hash");
    const gz = kino.crypto.decrypt("aes-256-gcm", { key: getCatalogKey(), keyEncoding: "hex", iv: h.iv, ivEncoding: "hex", data: body, outputEncoding: "base64" });
    const doc = validHomeFile(JSON.parse(kino.crypto.gunzip(gz)));
    if (!doc) throw new Error("not a home file");
    kino.storage.set(K.file, JSON.stringify(doc));
    kino.storage.set(K.sha, h.sha256);
    memo = doc;
    memoSha = h.sha256;
    return true;
  } catch (e) {
    try { if (bad) kino.storage.set(K.bad, bad); } catch { /* storage refused */ }
    try { kino.log("home file: " + ((e && (e.code || e.message)) || e)); } catch { /* no log */ }
    return false;
  }
}

/** Forgets the copy in memory (tests). */
export function resetHomeFile() { memo = null; memoSha = ""; }
