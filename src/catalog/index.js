// Estado persistente del catálogo en kino.storage.
// Claves con prefijo "kawaii:catalog:" para evitar colisiones.
const K_META   = "kawaii:catalog:meta";
const K_STATUS = "kawaii:catalog:status";
const K_IMPORT = "kawaii:catalog:import";

const sGet = (k) => kino.storage.get(k);
const sSet = (k, v) => kino.storage.set(k, JSON.stringify(v));
const sDel = (k) => kino.storage.remove(k);
function parse(raw, fallback) {
  if (raw == null) return fallback;
  try { return JSON.parse(raw); } catch { return fallback; }
}

/** Lee el estado actual; devuelve default si no hay nada guardado. */
export async function readStatus() {
  return parse(sGet(K_STATUS), { state: "empty", updatedAt: 0 });
}

/** Lee la metadata del catálogo; null si no existe. */
export async function readMeta() {
  return parse(sGet(K_META), null);
}

/** Guarda que empezó una importación. */
export async function beginImport({ totalFiles }) {
  sSet(K_IMPORT, { fileIndex: 0, totalFiles, startedAt: Date.now() });
  sSet(K_STATUS, { state: "importing", phase: "starting", progress: 0, updatedAt: Date.now() });
}

/** Guarda progreso de importación. */
export async function updateImportProgress({ fileIndex, totalFiles, phase }) {
  const imp = parse(sGet(K_IMPORT), {});
  sSet(K_IMPORT, { ...imp, fileIndex, totalFiles });
  sSet(K_STATUS, { state: "importing", phase, progress: totalFiles ? fileIndex / totalFiles : 0, updatedAt: Date.now() });
}

/** Marca la importación como completa. */
export async function completeImport({ version, totalTitles, totalEpisodes }) {
  sSet(K_META, { version, fetchedAt: Date.now(), totalTitles, totalEpisodes });
  sSet(K_STATUS, { state: "ready", updatedAt: Date.now() });
  sDel(K_IMPORT);
}

/** Marca error en importación. */
export async function failImport(errorMsg) {
  sSet(K_STATUS, { state: "error", error: errorMsg, updatedAt: Date.now() });
}

/** Marca que hay una nueva versión disponible (fuerza re-fetch en próximo ciclo). */
export async function markStale() {
  const st = parse(sGet(K_STATUS), { state: "empty", updatedAt: 0 });
  sSet(K_STATUS, { ...st, state: "empty", updatedAt: Date.now() });
}

/** ¿Es necesario re-importar? (estado "empty" o "error", o meta es null). */
export async function needsImport() {
  const st = parse(sGet(K_STATUS), { state: "empty", updatedAt: 0 });
  if (st.state === "empty" || st.state === "error") return true;
  return parse(sGet(K_META), null) === null;
}

/** Limpia todo el estado (para reinstalar). */
export async function clearAll() {
  sDel(K_META);
  sDel(K_STATUS);
  sDel(K_IMPORT);
}
