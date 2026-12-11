// Catalog sync: native importFile path (schema 2).
// Replaces import.js — same external API: step, status, getCatalogKey, markRefreshDue.
//
// State in kino.storage (all keys prefixed "kawaii:"):
//   :seq         last seq applied (0 = never imported)
//   :index       cached index-v2.json (JSON string)
//   :indexAt     epoch ms when index was cached
//   :refreshDue  "1" if stale, cleared once import finishes
//   :importPart  next part index to import (0-based); also = #parts done
//   :job         {job, sha, part} of in-flight importFile
//   :recentS     JSON [id, ...] newest-first (from summary)
//   :genres      JSON {genre: [id, ...]}

const K = {
  seq:        "kawaii:seq",
  index:      "kawaii:index",
  indexAt:    "kawaii:indexAt",
  refreshDue: "kawaii:refreshDue",
  importPart: "kawaii:importPart",
  job:        "kawaii:job",
  recentS:    "kawaii:recentS",
  genres:     "kawaii:genres",
};

const INDEX_V2_URL = "https://github.com/xuper-plugin/kino-plugin-kawaii/releases/download/catalog/index-v2.json";
const INDEX_V1_URL = INDEX_V2_URL.replace("index-v2.json", "index.json");
const INDEX_TTL_MS = 3 * 60 * 60 * 1000;    // re-fetch index after 3 h
const INDEX_TIMEOUT_MS = 8_000;
const POLL_INTERVAL_MS = 1_500;
const POLL_MAX_ATTEMPTS = 10;

function parse(raw, fallback) {
  if (raw == null) return fallback;
  try { return JSON.parse(raw); } catch { return fallback; }
}

// ── Lists ────────────────────────────────────────────────────────────────────

function loadLists() {
  return {
    S: parse(kino.storage.get(K.recentS), []),       // id[]
    G: parse(kino.storage.get(K.genres), {}),         // {genre: id[]}
  };
}

function saveLists(L) {
  kino.storage.set(K.recentS, JSON.stringify(L.S));
  kino.storage.set(K.genres,  JSON.stringify(L.G));
}

/** Update lists from summary rows. Each row: [id, kind, genres, ok, year, lang]. */
function applySummary(summary, drop = false) {
  const L = loadLists();
  for (const t of Array.isArray(summary) ? summary : []) {
    if (!Array.isArray(t) || !t[0]) continue;
    const id = String(t[0]);
    if (drop) {
      L.S = L.S.filter(x => x !== id);
      for (const name of Object.keys(L.G)) {
        L.G[name] = L.G[name].filter(x => x !== id);
        if (!L.G[name].length) delete L.G[name];
      }
      continue;
    }
    if (!L.S.includes(id)) L.S.push(id);
    const genres = Array.isArray(t[2]) ? t[2] : [];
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

async function ensureIndex(refreshDue) {
  const cached  = kino.storage.get(K.index);
  const cachedAt = Number(kino.storage.get(K.indexAt) ?? 0);
  const fresh = cached && !refreshDue && (Date.now() - cachedAt < INDEX_TTL_MS);
  if (fresh) return parse(cached, null);
  const ix = await fetchIndex();
  kino.storage.set(K.index, JSON.stringify(ix));
  kino.storage.set(K.indexAt, String(Date.now()));
  kino.storage.remove(K.refreshDue);
  return ix;
}

// ── Vault ────────────────────────────────────────────────────────────────────

/** Read catalogKey from vault (AES-CBC blob). Call only from screenEvent. */
export async function getCatalogKey() {
  const blob = await kino.vault.get();
  if (!blob || typeof blob !== "object") {
    throw Object.assign(new Error("vault: unexpected response"), { code: "unavailable" });
  }
  const json = kino.crypto.decrypt("aes-256-cbc", {
    key: kino.secret("constKey"), iv: blob.iv, ivEncoding: "hex",
    data: blob.data, inputEncoding: "base64", outputEncoding: "utf8",
  });
  const { catalogKey } = JSON.parse(json);
  if (typeof catalogKey !== "string" || !catalogKey) {
    throw Object.assign(new Error("vault: missing catalogKey"), { code: "unavailable" });
  }
  return catalogKey;
}

// ── Import step ───────────────────────────────────────────────────────────────

/** Poll an in-flight importFile job. Returns the status object. */
async function pollJob(jobId) {
  let st = await kino.catalog.importStatus(jobId);
  for (let i = 0; i < POLL_MAX_ATTEMPTS && st.state === "running"; i++) {
    await kino.sleep(POLL_INTERVAL_MS);
    st = await kino.catalog.importStatus(jobId);
  }
  return st;
}

/**
 * One bounded step: downloads one part via native importFile or declares done.
 * @param {{ catalogKey?: string }} [opts]
 * @returns {Promise<{ done: boolean, progress: number, label: string }>}
 */
export async function step(opts = {}) {
  const refreshDue = !!kino.storage.get(K.refreshDue);
  const seq        = Number(kino.storage.get(K.seq) ?? "0");

  if (seq > 0 && !refreshDue) {
    return { done: true, progress: 1, label: "Catálogo al día" };
  }

  const catalogKey = opts.catalogKey != null ? opts.catalogKey : await getCatalogKey();
  const ix         = await ensureIndex(refreshDue);
  const parts      = ix.base.parts;
  const total      = parts.length;
  let   part       = Number(kino.storage.get(K.importPart) ?? "0");

  if (part >= total) {
    kino.storage.set(K.seq, String(ix.head ?? ix.base.seq ?? Date.now()));
    kino.storage.remove(K.refreshDue);
    kino.storage.remove(K.job);
    return { done: true, progress: 1, label: "Catálogo al día" };
  }

  // Check for in-flight job from previous step call
  const inflight = parse(kino.storage.get(K.job), null);
  if (inflight && inflight.part === part && inflight.job) {
    const st = await pollJob(inflight.job);
    if (st.state === "running") {
      return { done: false, progress: part / total, label: `Importando parte ${part + 1} de ${total}…` };
    }
    if (st.state === "done" || st.state === "success") {
      applySummary(inflight.summary ?? []);
      part++;
      kino.storage.set(K.importPart, String(part));
      kino.storage.remove(K.job);
      if (part >= total) {
        kino.storage.set(K.seq, String(ix.head ?? ix.base.seq ?? Date.now()));
        kino.storage.remove(K.refreshDue);
        return { done: true, progress: 1, label: "Catálogo al día" };
      }
    } else {
      // failed: clear job, retry next tick
      kino.storage.remove(K.job);
    }
  }

  if (part >= total) {
    kino.storage.set(K.seq, String(ix.head ?? ix.base.seq ?? Date.now()));
    kino.storage.remove(K.refreshDue);
    return { done: true, progress: 1, label: "Catálogo al día" };
  }

  const p = parts[part];
  const result = await kino.catalog.importFile({
    url: p.url, sha256: p.sha256,
    decrypt: { alg: "aes-256-gcm", key: catalogKey, iv: p.iv, ivEncoding: "hex" },
    gzip: true,
  });

  // Store job info; summary will be applied once the job finishes
  kino.storage.set(K.job, JSON.stringify({ job: result.job, part, summary: p.summary ?? null }));

  // Try to poll once immediately (may already be done)
  const st = await pollJob(result.job);
  if (st.state === "done" || st.state === "success") {
    applySummary(p.summary ?? st.summary ?? []);
    part++;
    kino.storage.set(K.importPart, String(part));
    kino.storage.remove(K.job);
    if (part >= total) {
      kino.storage.set(K.seq, String(ix.head ?? ix.base.seq ?? Date.now()));
      kino.storage.remove(K.refreshDue);
      return { done: true, progress: 1, label: "Catálogo al día" };
    }
  }

  const progress = part / total;
  return { done: false, progress, label: `Importando parte ${part + 1} de ${total}…` };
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
  const ix         = parse(kino.storage.get(K.index), null);
  const total      = ix?.base?.parts?.length ?? 0;

  const done   = seq > 0 && !refreshDue;
  const usable = done || part > 0;   // at least part 0 imported

  if (done)   return { ready: true,  usable: true,  importing: false, progress: 1,              label: "Catálogo al día" };
  if (usable) return { ready: false, usable: true,  importing: true,  progress: total ? part / total : 0, label: `Parte ${part} de ${total} importada…` };
  if (part === 0 && kino.storage.get(K.index)) {
    return { ready: false, usable: false, importing: true, progress: 0, label: "Descargando parte 0…" };
  }
  return { ready: false, usable: false, importing: false, progress: 0, label: "Sin catálogo" };
}

/** Force re-import on the next step() call. */
export function markRefreshDue() {
  kino.storage.set(K.refreshDue, "1");
  kino.storage.remove(K.index);
  kino.storage.remove(K.importPart);
  kino.storage.remove(K.seq);
  kino.storage.remove(K.job);
}
