// Home data for the own screen: the same rows as home(), cached in memory and storage.
// `v` is the import state the copy was read at: a copy read mid-import is re-read once more parts are in.
import { homeRows } from "./rows.js";

const KEY = "kawaii:ui:home";
const MAX_AGE_MS = 10 * 60 * 1000; // 10 min; a copy older than this is re-read

let memo = /** @type {{ at: number, v: string, rows: any[] } | null} */ (null);

/** Home data in memory, or the stored copy, or null. Synchronous. */
export function readHome() {
  if (memo) return memo;
  try {
    const v = kino.storage.get(KEY);
    if (v) {
      const d = JSON.parse(v);
      if (d && Array.isArray(d.rows)) { memo = d; return memo; }
    }
  } catch { /* no storage */ }
  return null;
}

/** True when the home data must be re-read (none, too old, or read at another import state `v`). */
export function homeStale(v) {
  const d = readHome();
  return !d || d.v !== v || Date.now() - Number(d.at) > MAX_AGE_MS;
}

/** Load the home rows from kino.catalog and cache them. */
export async function loadHome(v) {
  const data = { at: Date.now(), v, rows: await homeRows() };
  memo = data;
  try { kino.storage.set(KEY, JSON.stringify(data)); } catch { /* storage refused */ }
  return data;
}

/** Forget in-memory data (for tests / reinstall). */
export function resetHome() { memo = null; }
