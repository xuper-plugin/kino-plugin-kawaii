// Catalog ingestion: downloads a release from GitHub and upserts into kino.catalog.
// Uses kino.catalog.importFile when available; falls back to fetchCatalogFile + manual upsert.
// Vault access (getCatalogKey) is only valid inside a screenEvent call.
import { batchRecords } from "./records.js";
import {
  readStatus, beginImport, updateImportProgress, completeImport, failImport, markStale,
} from "./index.js";

export const INDEX_URL = "https://github.com/kinotvapp/kino-plugin-kawaii/releases/latest/download/index.json";

const BASE_URL = INDEX_URL.replace(/\/[^/]*$/, "/");
const K_INDEX  = "kawaii:catalog:indexCache";
const K_IMPORT = "kawaii:catalog:import";
const K_TOTALS = "kawaii:catalog:importTotals";
const FILE_TIMEOUT_MS  = 15000; // a step must finish before Kino's 20 s screenEvent deadline
const INDEX_TIMEOUT_MS = 8000;

function parse(raw, fallback) {
  if (raw == null) return fallback;
  try { return JSON.parse(raw); } catch { return fallback; }
}

/** Read the catalog key from the vault. Only call from screenEvent. Throws on failure. */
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

/** Download and parse the release index. Throws on HTTP error or wrong schema. */
export async function fetchIndex() {
  const r = await kino.fetch(INDEX_URL, { timeoutMs: INDEX_TIMEOUT_MS });
  if (!r.ok) throw Object.assign(new Error("fetchIndex: HTTP " + r.status), { code: "download_failed", status: r.status });
  const ix = r.json();
  if (!ix || typeof ix.version !== "string" || !Array.isArray(ix.files)) {
    throw Object.assign(new Error("fetchIndex: unexpected schema"), { code: "invalid_response" });
  }
  return ix;
}

/** Download, SHA256-verify, AES-256-GCM decrypt, gunzip and parse one catalog chunk. */
export async function fetchCatalogFile(fileUrl, sha256, key, iv) {
  const r = await kino.fetch(fileUrl, { timeoutMs: FILE_TIMEOUT_MS });
  if (!r.ok) throw Object.assign(new Error("fetchCatalogFile: HTTP " + r.status), { code: "download_failed", status: r.status });
  const body = r.base64();
  if (kino.crypto.hash("sha256", body, { inputEncoding: "base64" }) !== sha256) {
    throw Object.assign(new Error("fetchCatalogFile: bad hash"), { code: "bad_hash" });
  }
  const gz = kino.crypto.decrypt("aes-256-gcm", {
    key, keyEncoding: "hex", iv, ivEncoding: "hex",
    data: body, outputEncoding: "base64",
  });
  const text = kino.crypto.gunzip(gz);
  return JSON.parse(text);
}

/**
 * One bounded step: either one file download (via importFile or manual fetch+upsert) OR an early
 * return when the catalog is already up to date. Resume from storage state; safe to call repeatedly
 * until done:true.
 * @param {{ catalogKey?: string }} [opts]
 * @returns {Promise<{ done: boolean, progress: number, label: string }>}
 */
export async function step(opts = {}) {
  try {
    const st = await readStatus();
    if (st.state === "ready") return { done: true, progress: 1, label: "Catálogo al día" };

    const catalogKey = opts.catalogKey != null ? opts.catalogKey : await getCatalogKey();

    // Fetch and cache the release index on first step of a (re-)import.
    let index = parse(kino.storage.get(K_INDEX), null);
    if (!index) {
      index = await fetchIndex();
      kino.storage.set(K_INDEX, JSON.stringify(index));
      await beginImport({ totalFiles: index.files.length });
      kino.storage.set(K_TOTALS, JSON.stringify({ titles: 0, episodes: 0 }));
    }

    const { files, version } = index;
    const totalFiles = files.length;
    const imp = parse(kino.storage.get(K_IMPORT), {});
    const fileIndex = imp.fileIndex ?? 0;

    // Guard: all files already processed but completeImport was not called yet.
    if (fileIndex >= totalFiles) {
      const totals = parse(kino.storage.get(K_TOTALS), { titles: 0, episodes: 0 });
      await completeImport({ version, totalTitles: totals.titles, totalEpisodes: totals.episodes });
      kino.storage.remove(K_TOTALS);
      kino.storage.remove(K_INDEX);
      return { done: true, progress: 1, label: "Catálogo al día" };
    }

    const file = files[fileIndex];
    const fileUrl = BASE_URL + file.name;
    const phase = `Descargando archivo ${fileIndex + 1} de ${totalFiles}`;

    // Try importFile (native pipeline); fall back to manual fetch+decrypt+upsert.
    if (typeof kino.catalog.importFile === "function") {
      await kino.catalog.importFile({
        url: fileUrl, sha256: file.sha256,
        decrypt: { alg: "aes-256-gcm", key: catalogKey, iv: file.iv, ivEncoding: "hex" },
        gzip: true,
      });
    } else {
      const doc = await fetchCatalogFile(fileUrl, file.sha256, catalogKey, file.iv);
      const items = Array.isArray(doc.upsert) ? doc.upsert : [];
      for (const batch of batchRecords(items, 500)) {
        await kino.catalog.upsert(batch);
      }
      if (Array.isArray(doc.remove) && doc.remove.length) {
        for (let i = 0; i < doc.remove.length; i += 500) {
          await kino.catalog.remove(doc.remove.slice(i, i + 500));
        }
      }
      // Count title records (id "t:<id>", no ":k" key-page suffix) for the meta summary.
      const titleCount = items.filter((r) => r.id && /^t:[^:]+$/.test(r.id)).length;
      const totals = parse(kino.storage.get(K_TOTALS), { titles: 0, episodes: 0 });
      kino.storage.set(K_TOTALS, JSON.stringify({ titles: totals.titles + titleCount, episodes: totals.episodes }));
    }

    await updateImportProgress({ fileIndex: fileIndex + 1, totalFiles, phase });

    if (fileIndex + 1 >= totalFiles) {
      const totals = parse(kino.storage.get(K_TOTALS), { titles: 0, episodes: 0 });
      await completeImport({ version, totalTitles: totals.titles, totalEpisodes: totals.episodes });
      kino.storage.remove(K_TOTALS);
      kino.storage.remove(K_INDEX);
      return { done: true, progress: 1, label: "Catálogo al día" };
    }

    const progress = (fileIndex + 1) / totalFiles;
    return { done: false, progress, label: `Importando: archivo ${fileIndex + 1} de ${totalFiles}` };
  } catch (e) {
    await failImport(String((e && e.message) || e));
    throw e;
  }
}

/** Status snapshot for UI. */
export async function status() {
  const st = await readStatus();
  if (st.state === "ready")     return { ready: true,  importing: false, progress: 1,              label: "Catálogo al día" };
  if (st.state === "importing") return { ready: false, importing: true,  progress: st.progress ?? 0, label: st.phase ?? "Importando..." };
  if (st.state === "error")     return { ready: false, importing: false, progress: 0,              label: "Error", error: st.error };
  return { ready: false, importing: false, progress: 0, label: "Sin catálogo" };
}

/** Force re-import on the next step() call (marks catalog stale). */
export async function markRefreshDue() {
  await markStale();
  kino.storage.remove(K_INDEX);
  kino.storage.remove(K_TOTALS);
}
