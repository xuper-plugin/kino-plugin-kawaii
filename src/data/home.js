// Home data for kawaii: reads recent titles from kino.catalog and builds home rows.
// Pure: does not import plugin.js. Synchronous read (readHome) + async load (loadHome).
import { card } from "./rows.js";

const KEY = "kawaii:ui:home";
const MAX_AGE_MS = 10 * 60 * 1000; // 10 min; a copy older than this is re-read
const RECENT_LIMIT = 50;

let memo = /** @type {{ at: number, rows: any[], fresh: any[] } | null} */ (null);

/** Home data in memory, or the stored copy, or null. Synchronous. */
export function readHome() {
  if (memo) return memo;
  try {
    const v = kino.storage.get(KEY);
    if (v) {
      const d = JSON.parse(v);
      if (d && Array.isArray(d.rows) && Array.isArray(d.fresh)) { memo = d; return memo; }
    }
  } catch { /* no storage */ }
  return null;
}

/** True when the home data must be re-read (none, too old). */
export function homeStale() {
  const d = readHome();
  return !d || Date.now() - Number(d.at) > MAX_AGE_MS;
}

/** Load home rows from kino.catalog (recent titles, newest first). */
export async function loadHome() {
  const { items } = await kino.catalog.search({ q: "", limit: RECENT_LIMIT, order: "newest" });
  const titleItems = items.filter((it) => it && it.id && /^t:[^:]+$/.test(it.id));
  const cards = titleItems.map((it) => card({ ...it.data, i: it.id.slice(2) }));
  const rows = cards.length
    ? [{ id: "recent", title: "Recién agregadas", titleEn: "Recently added", ref: "browse:recent", items: cards }]
    : [];
  const fresh = cards.filter((c) => c.backdrop).slice(0, 8);
  const data = { at: Date.now(), rows, fresh };
  memo = data;
  try { kino.storage.set(KEY, JSON.stringify(data)); } catch { /* storage refused */ }
  return data;
}

/** Forget in-memory data (for tests / reinstall). */
export function resetHome() { memo = null; }
