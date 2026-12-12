// What the Kawaii screen draws (the shape MegaVideo's Cine UI reads): the rows, the newest titles with a backdrop (the hero's
// fallback) and each card's first genre and languages. Read from the home file when there is one (it comes before the
// catalog), else from the local catalog. The screen is a pure view, so the data is loaded by an event (loadHome), kept in
// memory and as a copy in kino.storage, and read back synchronously (readHome).
import { readHomeFile, homeFileSha } from "../catalog/home.js";
import { status } from "../catalog/sync.js";
import { homeFileCard, homeRows as catalogRows, cards } from "./rows.js";
import { homeCard } from "../catalog/home.js";
import { seenList, seenBadge, seenAt } from "./seen.js";
import { logoOf } from "../tmdb.js";

const LOGO_BUDGET_MS = 5000; // what a load may spend asking TMDB for the hero's logos (each is asked once, then kept)
const LOGO_TITLES = 10; // the hero's candidates: the history, the Top 10 and the newest

const SEEN_ROW = 20; // the Home's Seguir viendo row; its section shows the whole history

const KEY = "kawaii:ui:home";
const MAX_AGE_MS = 10 * 60 * 1000; // a copy older than this is read again (the one on show stays until the new one is in)

/** The home file's row ids → the ids MegaVideo's UI modules read (home.1 Top 10, home.4 Nuevos capítulos, home.5 Estrenos). */
export function rowIdOf(id) {
  if (id === "trend") return "home.1";
  if (id === "new") return "home.4";
  if (id === "premieres") return "home.5";
  if (id.startsWith("genre.")) return "cat." + id.slice(6);
  const m = /^kind\.(movie|series)\.(.+)$/.exec(id);
  if (m) return `sec.${m[1] === "movie" ? "m" : "s"}.${m[2]}`;
  return id;
}

/** @typedef {{ id: string, title: string, titleEn?: string, ref?: string, items: any[] }} HomeRow */
/** @typedef {{ at: number, src: "file"|"catalog", sha: string, v: string, seenAt: number, rows: HomeRow[], fresh: any[], genre: Record<string,string>, lang: Record<string,string> }} HomeData */

let memo = /** @type {HomeData | null} */ (null);

/** What catalog-read data depends on: the import's progress (more parts in, more rows). */
const catalogV = () => { const st = status(); return st.ready ? "ready" : String(st.progress); };

/** The home data in memory, else the kept copy, else null. Synchronous: the screen calls it. */
export function readHome() {
  if (memo) return memo;
  try {
    const d = JSON.parse(kino.storage.get(KEY) || "null");
    if (d && Array.isArray(d.rows) && Array.isArray(d.fresh)) memo = d;
  } catch { /* no storage */ }
  return memo;
}

/** The data has to be read again: none yet, too old, a new home file, or catalog rows read at another point of the import. */
export function homeStale() {
  const d = readHome();
  if (!d || d.logosOwed || Date.now() - Number(d.at) > MAX_AGE_MS || (d.seenAt || 0) !== seenAt()) return true;
  const sha = homeFileSha();
  if (d.src === "file") return d.sha !== sha;
  return sha !== "" || d.v !== catalogV();
}

/** Reads the rows (home file, else catalog), keeps them and returns them. */
/** `network: false` (Kino's own Home): only what is kept, no TMDB (the screen's next load asks for the logos). */
export async function loadHome({ network = true } = {}) {
  const file = readHomeFile();
  let rows, src;
  if (file) {
    src = "file";
    rows = file.rows.map((r) => ({ id: rowIdOf(r.id), title: r.title, titleEn: r.titleEn || r.title, ...(r.ref ? { ref: r.ref } : {}), items: r.items.map(homeFileCard) }));
  } else {
    src = "catalog";
    rows = (await catalogRows()).map((r) => ({ ...r, id: r.id === "browse.recent" ? "recent" : r.id.replace(/^browse\.genre\./, "cat.") }));
  }
  // the history: cards from the catalog, else from the home file (a title whose part is not in yet), with the episode as a badge
  const hist = seenList();
  if (hist.length) {
    const have = new Map((await cards(hist.map((x) => x.id))).map((c) => [c.id, c]));
    const items = hist.map((x) => {
      const c = have.get(x.id) || (homeCard(x.id) ? homeFileCard(homeCard(x.id)) : null);
      const b = seenBadge(x);
      return c ? { ...c, ...(b && x.kind === "s" ? { badges: [b] } : {}) } : null;
    }).filter(Boolean);
    if (items.length) rows.unshift({ id: "seen", title: "Seguir viendo", titleEn: "Continue watching", items: items.slice(0, SEEN_ROW) },
      { id: "sec.seen", title: "Seguir viendo", titleEn: "Continue watching", items });
  }
  const first = rows.find((r) => r.id === "home.4") || rows.find((r) => r.id === "recent");
  const fresh = (first ? first.items : []).filter((c) => c.backdrop);
  const genre = {}, lang = {};
  const raw = new Map(file ? file.rows.flatMap((r) => r.items.map((c) => [c.id, c])) : []);
  for (const c of rows.flatMap((r) => r.items)) {
    if (c.genres && c.genres[0]) genre[c.id] = c.genres[0];
    const l = raw.get(c.id)?.langs;
    if (l) lang[c.id] = l;
  }
  // the hero's logos (as Oleada's): TMDB's, for the titles the hero can show; a title without one keeps its name in text
  const logo = {};
  const lead = [...(rows.find((r) => r.id === "seen")?.items ?? []).slice(0, 5), ...(rows.find((r) => r.id === "home.1")?.items ?? []), ...fresh];
  // the first paint never waits for TMDB (only logos already known); the next load, a second later, asks for the rest
  const firstPaint = !readHome() || !network;
  const logoDeadline = firstPaint ? 0 : Date.now() + LOGO_BUDGET_MS;
  for (const c of [...new Map(lead.map((c) => [c.id, c])).values()].slice(0, LOGO_TITLES)) {
    if (!firstPaint && Date.now() > logoDeadline) break;
    const url = await logoOf({ id: c.id, title: c.title, year: c.year, kind: c.kind }, logoDeadline);
    if (url) logo[c.id] = url;
  }
  /** @type {HomeData} */
  const data = { at: Date.now(), logo, ...(firstPaint && lead.length ? { logosOwed: true } : {}), src, sha: homeFileSha(), v: src === "catalog" ? catalogV() : "", seenAt: seenAt(), rows, fresh, genre, lang };
  memo = data;
  try { kino.storage.set(KEY, JSON.stringify(data)); } catch { /* storage refused: the copy in memory is all there is */ }
  return data;
}

/** Forgets what is in memory (tests). */
export function resetHome() { memo = null; }
