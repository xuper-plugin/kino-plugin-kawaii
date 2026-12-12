// Catalog sync: native importFile path (schema 2).
import { ensureHomeFile } from "./home.js";
// Replaces import.js — same external API: step, status, getCatalogKey, markRefreshDue.
//
// State in kino.storage (all keys prefixed "kawaii:"):
//   :seq         last seq applied (0 = never imported)
//   :index       cached index-v2.json (JSON string)
//   :indexAt     epoch ms when index was cached
//   :refreshDue  "1" if stale, cleared once import finishes
//   :importPart  next part index to import (0-based); also = #parts done
//   :job         {job, sha, part} of in-flight importFile
//   :partAt      manual path: upsert items of the current part already written
//   :recentS     JSON [id, ...] newest-first (from summary)
//   :genres      JSON {genre: [id, ...]}
//   :facets      JSON {id: [kind "m"|"s", genres[], year, language letters]} (Explorar)
//   :checkedAt   epoch ms of the last successful look for a new catalog (checkForUpdate)
//   :reimport    "1" while a new catalog is imported over the one on show (it stays usable)
//   :prevIds     JSON [id] the titles before that import; :seenIds the ones it brought (what is left of prevIds goes away)

const K = {
  seq:        "kawaii:seq",
  index:      "kawaii:index",
  indexAt:    "kawaii:indexAt",
  refreshDue: "kawaii:refreshDue",
  importPart: "kawaii:importPart",
  job:        "kawaii:job",
  partAt:     "kawaii:partAt",
  recentS:    "kawaii:recentS",
  genres:     "kawaii:genres",
  facets:     "kawaii:facets",
  checkedAt:  "kawaii:checkedAt",
  reimport:   "kawaii:reimport",
  prevIds:    "kawaii:prevIds",
  seenIds:    "kawaii:seenIds",
  importHead: "kawaii:importHead",
  parts:      "kawaii:parts",
  indexStale: "kawaii:indexStale",
  partTitles: "kawaii:partTitles",
};
const CHECK_EVERY_MS = 4 * 60 * 60 * 1000; // a usable catalog looks for a new one at most this often (the generator publishes every 3 h)

const INDEX_V2_URL = "https://github.com/xuper-plugin/kino-plugin-kawaii/releases/download/catalog/index-v2.json";
const INDEX_V1_URL = INDEX_V2_URL.replace("index-v2.json", "index.json");
const INDEX_TTL_MS = 3 * 60 * 60 * 1000;    // re-fetch index after 3 h
const INDEX_TIMEOUT_MS = 8_000;
const POLL_INTERVAL_MS = 1_500;
const POLL_MAX_ATTEMPTS = 10;
const PART_TIMEOUT_MS = 15_000;
const STEP_BUDGET_MS = 8_000; // a step ends well before Kino's 20 s screenEvent / setupRun deadline (GlitchTip: 20 s timeouts on TVs)
const WATCH_MS = 3_000; // how long a step watches Kino's own import: Kino downloads it by itself, and a long tick makes Kino
                        // stretch the wait before the next one (to twice what it took), so short looks go faster
const START_MIN_MS = 2_000; // less than this left in a step: the next part's import starts on the next tick
const BATCH = 500;             // kino.catalog's most per upsert / remove

function parse(raw, fallback) {
  if (raw == null) return fallback;
  try { return JSON.parse(raw); } catch { return fallback; }
}

// ── Lists ────────────────────────────────────────────────────────────────────

function loadLists() {
  return {
    S: parse(kino.storage.get(K.recentS), []),       // id[]
    G: parse(kino.storage.get(K.genres), {}),         // {genre: id[]}
    F: parse(kino.storage.get(K.facets), {}),         // {id: [kind, genres, year, langs]}
  };
}

function saveLists(L) {
  kino.storage.set(K.recentS, JSON.stringify(L.S));
  kino.storage.set(K.genres,  JSON.stringify(L.G));
  kino.storage.set(K.facets,  JSON.stringify(L.F));
}

/** Update lists from summary rows. Each row: [id, kind, genres, ok, year, lang]. */
function applySummary(summary, drop = false) {
  const L = loadLists();
  for (const t of Array.isArray(summary) ? summary : []) {
    if (!Array.isArray(t) || !t[0]) continue;
    const id = String(t[0]);
    if (drop) {
      delete L.F[id];
      L.S = L.S.filter(x => x !== id);
      for (const name of Object.keys(L.G)) {
        L.G[name] = L.G[name].filter(x => x !== id);
        if (!L.G[name].length) delete L.G[name];
      }
      continue;
    }
    if (!L.S.includes(id)) L.S.push(id);
    const genres = Array.isArray(t[2]) ? t[2] : [];
    L.F[id] = [t[1] === "m" ? "m" : "s", genres.map(String), Number(t[4]) || 0, typeof t[5] === "string" ? t[5] : ""];
    for (const g of genres) {
      const name = String(g);
      if (!L.G[name]) L.G[name] = [];
      if (!L.G[name].includes(id)) L.G[name].push(id);
    }
  }
  saveLists(L);
}

/** Accessors for plugin.js (home/browse). */
export function getRecentS()  { return parse(kino.storage.get(K.recentS), []); }
export function getGenres()   { return parse(kino.storage.get(K.genres), {}); }
export function getFacets()   { return parse(kino.storage.get(K.facets), {}); }
/** Each part's title count (from the index), for "N de M títulos". */
export function getPartTitles() { const a = parse(kino.storage.get(K.partTitles), []); return Array.isArray(a) ? a.map((n) => Number(n) || 0) : []; }

/** How many titles an import [progress] (0..1, parts done plus a fraction of the next) means, given each part's [counts]. */
export function titlesAt(progress, counts) {
  const n = counts.length;
  if (!n) return 0;
  const at = Math.max(0, Math.min(1, Number(progress) || 0)) * n;
  const whole = Math.floor(at);
  let sum = 0;
  for (let i = 0; i < Math.min(whole, n); i++) sum += counts[i];
  if (whole < n) sum += Math.round((at - whole) * counts[whole]);
  return sum;
}

// ── Index ────────────────────────────────────────────────────────────────────

async function fetchIndex() {
  for (const url of [INDEX_V2_URL, INDEX_V1_URL]) {
    const r = await kino.fetch(url, { timeoutMs: INDEX_TIMEOUT_MS });
    if (!r.ok) continue;
    const ix = r.json();
    if (ix && (ix.schema === 2 || ix.schema === 1) && ix.base?.parts?.length) return ix;
  }
  throw Object.assign(new Error("fetchIndex: no valid index"), { code: "download_failed" });
}

/** The index kept in storage, or null. */
export function readIndex() { return parse(kino.storage.get(K.index), null); }

/** Reads the index now and keeps it. */
export async function fetchIndexNow() {
  const ix = await fetchIndex();
  kino.storage.set(K.index, JSON.stringify(ix));
  kino.storage.set(K.indexAt, String(Date.now()));
  kino.storage.set(K.parts, String(ix.base.parts.length)); // status() reads the count without parsing the whole index
  kino.storage.set(K.partTitles, JSON.stringify(ix.base.parts.map((p) => Number(p.titles) || (Array.isArray(p.summary) ? p.summary.length : 0))));
  return ix;
}

async function ensureIndex(refreshDue) {
  const cached  = kino.storage.get(K.index);
  const cachedAt = Number(kino.storage.get(K.indexAt) ?? 0);
  // an import in flight keeps the index it started with: its parts are numbered by it
  const inFlight = Number(kino.storage.get(K.importPart) ?? "0") > 0 || !!kino.storage.get(K.reimport);
  // a part that failed (its bytes no longer match: the generator published again under the same names) makes the index stale
  const stale = !!kino.storage.get(K.indexStale);
  const fresh = cached && !refreshDue && !stale && (inFlight || Date.now() - cachedAt < INDEX_TTL_MS);
  if (fresh) return parse(cached, null);
  kino.storage.remove(K.indexStale);
  const ix = await fetchIndexNow();
  kino.storage.remove(K.refreshDue);
  return ix;
}

// ── Catalog key ──────────────────────────────────────────────────────────────

/** Returns the AES-256-GCM key for catalog files (sealed secret). */
export function getCatalogKey() { return kino.secret("catalogKey"); }

// ── Import step ───────────────────────────────────────────────────────────────

/** Poll an in-flight importFile job. Returns the status object. */
async function pollJob(jobId, until) {
  const deadline = Math.min(until, Date.now() + WATCH_MS);
  let st = await kino.catalog.importStatus(jobId);
  for (let i = 0; i < POLL_MAX_ATTEMPTS && st.state === "running"; i++) {
    const left = deadline - Date.now();
    if (left <= 0) break; // the next tick asks again: a step never holds Kino past its budget
    await kino.sleep(Math.min(POLL_INTERVAL_MS, left));
    st = await kino.catalog.importStatus(jobId);
  }
  return st;
}

/** Kino 0.9.97+ imports a file itself (kino.catalog.importFile); an older Kino needs the manual path below. */
const nativeImport = () => typeof kino.catalog.importFile === "function";

/** Manual path: the decoded part being written, kept between steps (lost with the sandbox: then read again). */
let open = /** @type {{ part: number, items: any[] } | null} */ (null);

/**
 * Manual path (no importFile): download, verify, decrypt and inflate part `part` once, then upsert its items in
 * batches until the step's time budget ends. Resumes from :partAt (upserts are idempotent). True once fully written.
 */
async function importPartManually(p, part, catalogKey, deadline) {
  if (!open || open.part !== part) {
    const r = await kino.fetch(p.url, { timeoutMs: PART_TIMEOUT_MS });
    if (!r.ok) throw Object.assign(new Error("part HTTP " + r.status), { code: "download_failed" });
    const body = r.base64();
    if (kino.crypto.hash("sha256", body, { inputEncoding: "base64" }) !== p.sha256) {
      throw Object.assign(new Error("part: bad hash"), { code: "bad_hash" });
    }
    const gz = kino.crypto.decrypt("aes-256-gcm", {
      key: catalogKey, keyEncoding: "hex", iv: p.iv, ivEncoding: "hex", data: body, outputEncoding: "base64",
    });
    const doc = JSON.parse(kino.crypto.gunzip(gz));
    const remove = Array.isArray(doc.remove) ? doc.remove : [];
    for (let i = 0; i < remove.length; i += BATCH) await kino.catalog.remove(remove.slice(i, i + BATCH));
    open = { part, items: Array.isArray(doc.upsert) ? doc.upsert : [] };
  }
  let at = Number(kino.storage.get(K.partAt) ?? "0");
  while (at < open.items.length && Date.now() < deadline) {
    await kino.catalog.upsert(open.items.slice(at, at + BATCH));
    at += BATCH;
    kino.storage.set(K.partAt, String(at));
  }
  if (at < open.items.length) return at / open.items.length;
  open = null;
  kino.storage.remove(K.partAt);
  return 1;
}

/** Marks the import finished. */
async function finish(ix) {
  if (kino.storage.get(K.reimport)) await endReimport();
  kino.storage.set(K.seq, String(ix.head ?? ix.base.seq ?? Date.now()));
  kino.storage.remove(K.refreshDue);
  kino.storage.remove(K.job);
  kino.storage.remove(K.partAt);
  kino.storage.remove(K.importHead);
  return { done: true, progress: 1, label: "Catálogo al día" };
}

/** Records part `part` as imported; true when it was the last one. */
function partDone(p, part, total, summary) {
  const rows = summary ?? p.summary ?? [];
  applySummary(rows);
  if (kino.storage.get(K.reimport)) {
    const seen = parse(kino.storage.get(K.seenIds), []);
    for (const t of Array.isArray(rows) ? rows : []) if (Array.isArray(t) && t[0]) seen.push(String(t[0]));
    kino.storage.set(K.seenIds, JSON.stringify(seen));
  }
  kino.storage.set(K.importPart, String(part + 1));
  kino.storage.remove(K.job);
  return part + 1 >= total;
}

const importing = (part, total) => `Importando catálogo: parte ${Math.min(part + 1, total)} de ${total}…`;

/**
 * One bounded step: imports (a slice of) one part, natively or manually, or declares done.
 * @param {{ catalogKey?: string }} [opts]
 * @returns {Promise<{ done: boolean, progress: number, label: string }>}
 */
export async function step(opts = {}) {
  const t0 = Date.now();
  const deadline = t0 + (Number(opts.budgetMs) || STEP_BUDGET_MS);
  const refreshDue = !!kino.storage.get(K.refreshDue);
  const seq        = Number(kino.storage.get(K.seq) ?? "0");

  const reimport   = !!kino.storage.get(K.reimport);
  if (seq > 0 && !refreshDue && !reimport) {
    return { done: true, progress: 1, label: "Catálogo al día" };
  }

  const catalogKey = opts.catalogKey ?? getCatalogKey();
  const ix         = await ensureIndex(refreshDue);
  const parts      = ix.base.parts;
  const total      = parts.length;
  let   part       = Number(kino.storage.get(K.importPart) ?? "0");

  // The index changed under an import (read again elsewhere): its parts are another catalog's, so the import starts over.
  const head = String(ix.head ?? ix.base.seq);
  const startedOn = kino.storage.get(K.importHead);
  if (!startedOn) kino.storage.set(K.importHead, head);
  else if (startedOn !== head) {
    kino.storage.set(K.importHead, head);
    kino.storage.set(K.importPart, "0");
    kino.storage.remove(K.job);
    kino.storage.remove(K.partAt);
    if (kino.storage.get(K.reimport)) kino.storage.set(K.seenIds, "[]");
    open = null;
    part = 0;
  }

  if (part >= total) return finish(ix);

  if (!nativeImport()) {
    const p = parts[part];
    let frac;
    try { frac = await importPartManually(p, part, catalogKey, deadline); } catch (e) {
      kino.storage.set(K.indexStale, "1"); // read the index again before the next try: the part may have been republished
      throw e;
    }
    if (frac === 1) {
      if (partDone(p, part, total)) return finish(ix);
      part++;
      return { done: false, progress: part / total, label: importing(part, total) };
    }
    return { done: false, progress: (part + frac) / total, label: importing(part, total) };
  }

  // Check for in-flight job from previous step call
  const inflight = parse(kino.storage.get(K.job), null);
  if (inflight && inflight.part === part && inflight.job) {
    const st = await pollJob(inflight.job, deadline);
    if (st.state === "running") {
      return { done: false, progress: part / total, label: importing(part, total) };
    }
    if (st.state === "done" || st.state === "success") {
      if (partDone(parts[part], part, total, inflight.summary)) return finish(ix);
      part++;
    } else {
      // failed: clear job, read the index again (the part may have been republished under its name) and retry next tick
      kino.storage.remove(K.job);
      kino.storage.set(K.indexStale, "1");
      return { done: false, progress: part / total, label: importing(part, total) };
    }
  }

  // too little left in this step to start (and watch) the next part: the next tick does it
  if (deadline - Date.now() < START_MIN_MS) return { done: false, progress: part / total, label: importing(part, total) };
  const p = parts[part];
  const result = await kino.catalog.importFile({
    url: p.url, sha256: p.sha256,
    decrypt: { alg: "aes-256-gcm", key: catalogKey, iv: p.iv, ivEncoding: "hex" },
    gzip: true,
  });

  // Store job info; summary will be applied once the job finishes
  kino.storage.set(K.job, JSON.stringify({ job: result.job, part, summary: p.summary ?? null }));

  // Try to poll once immediately (may already be done)
  const st = await pollJob(result.job, deadline);
  if (st.state === "done" || st.state === "success") {
    if (partDone(p, part, total, p.summary ?? st.summary)) return finish(ix);
    part++;
  }

  return { done: false, progress: part / total, label: importing(part, total) };
}

// ── Status ────────────────────────────────────────────────────────────────────

/**
 * Synchronous snapshot of the catalog state.
 * usable = at least one part has been imported (plugin can show content).
 */
export function status() {
  const seq        = Number(kino.storage.get(K.seq) ?? "0");
  const refreshDue = !!kino.storage.get(K.refreshDue);
  const part       = Number(kino.storage.get(K.importPart) ?? "0");
  const total      = Number(kino.storage.get(K.parts) ?? 0) || (parse(kino.storage.get(K.index), null)?.base?.parts?.length ?? 0);

  const done   = seq > 0 && !refreshDue;
  const usable = done || part > 0;   // at least part 0 imported

  // A new catalog coming in over the one on show: still usable, the line on top says so.
  if (done && kino.storage.get(K.reimport)) {
    return { ready: false, usable: true, importing: true, updating: true, progress: total ? part / total : 0, label: "Actualizando catálogo…" };
  }
  if (done)   return { ready: true,  usable: true,  importing: false, progress: 1,              label: "Catálogo al día" };
  if (usable) return { ready: false, usable: true,  importing: true,  progress: total ? part / total : 0, label: importing(part, total) };
  if (part === 0 && kino.storage.get(K.index)) {
    return { ready: false, usable: false, importing: true, progress: 0, label: "Descargando catálogo…" };
  }
  return { ready: false, usable: false, importing: false, progress: 0, label: "Sin catálogo" };
}

// ── Keeping up with the generator ────────────────────────────────────────────

/**
 * At most every 4 h (and only once a catalog is in): reads the index, takes a new home file, and when the index's head moved
 * starts importing the new catalog over the one on show (step() does it; the old one stays usable). True when it started one.
 * A failed read does not count as a look: the next call tries again.
 */
export async function checkForUpdate({ now = Date.now() } = {}) {
  const seq = Number(kino.storage.get(K.seq) ?? "0");
  if (!(seq > 0) || kino.storage.get(K.reimport) || kino.storage.get(K.refreshDue)) return false;
  if (now - Number(kino.storage.get(K.checkedAt) ?? 0) < CHECK_EVERY_MS) return false;
  let ix;
  try { ix = await fetchIndexNow(); } catch (e) {
    try { kino.log("update check failed: " + ((e && (e.code || e.message)) || e)); } catch { /* no log */ }
    return false;
  }
  kino.storage.set(K.checkedAt, String(now));
  await ensureHomeFile();
  if (String(ix.head ?? ix.base.seq) === String(seq)) return false;
  startReimport();
  return true;
}

/** Reload (the screen's button): reads the index and imports the catalog again behind the screen, even when the head is the same. */
export async function updateNow() {
  await fetchIndexNow();
  kino.storage.set(K.checkedAt, String(Date.now()));
  await ensureHomeFile();
  if (!kino.storage.get(K.reimport)) startReimport();
}

/** Starts importing the current index over the catalog on show (step() does it; the catalog stays usable). */
function startReimport() {
  const prev = [...new Set([...Object.keys(getFacets()), ...getRecentS()])];
  kino.storage.set(K.prevIds, JSON.stringify(prev));
  kino.storage.set(K.seenIds, "[]");
  kino.storage.set(K.importPart, "0");
  kino.storage.remove(K.job);
  kino.storage.remove(K.partAt);
  kino.storage.remove(K.importHead);
  open = null;
  kino.storage.set(K.reimport, "1");
}

/** The records of these titles: t:<id>, its key pages and its episodes' servers. */
async function titleRecordIds(ids) {
  const out = [];
  for (let i = 0; i < ids.length; i += BATCH) {
    const recs = await kino.catalog.get(ids.slice(i, i + BATCH).map((id) => "t:" + id));
    for (const r of recs) {
      const id = r.id.slice(2);
      const kp = Number(r.data?.kp) || 0;
      const pages = kp ? await kino.catalog.get(Array.from({ length: kp }, (_, j) => `t:${id}:k${j}`)) : [];
      out.push(r.id, ...pages.map((p) => p.id), ...pages.flatMap((p) => (p.data?.e ? p.data.e.split(",") : []).map((e) => `e:${id}:${e}`)));
    }
  }
  return out;
}

/** The end of an import over the catalog on show: the titles it did not bring go, the lists take its order. */
async function endReimport() {
  const seen = [...new Set(parse(kino.storage.get(K.seenIds), []))];
  const kept = new Set(seen);
  const gone = parse(kino.storage.get(K.prevIds), []).filter((id) => !kept.has(id));
  const recs = await titleRecordIds(gone);
  for (let i = 0; i < recs.length; i += BATCH) await kino.catalog.remove(recs.slice(i, i + BATCH));
  applySummary(gone.map((id) => [id]), true);
  const L = loadLists();
  L.S = seen;
  saveLists(L);
  kino.storage.remove(K.reimport);
  kino.storage.remove(K.prevIds);
  kino.storage.remove(K.seenIds);
}

/** Force re-import on the next step() call. */
export function markRefreshDue() {
  kino.storage.set(K.refreshDue, "1");
  kino.storage.remove(K.index);
  kino.storage.remove(K.importPart);
  kino.storage.remove(K.seq);
  kino.storage.remove(K.job);
  kino.storage.remove(K.partAt);
  open = null;
}
