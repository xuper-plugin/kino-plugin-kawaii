// Entry de Kawaii. Estructura calcada de Megavideo.
import { step, status, getCatalogKey, markRefreshDue, getRecentS, getGenres } from "./catalog/sync.js";
import { readHome, loadHome, homeStale } from "./data/home.js";
import { homeView } from "./ui/home.js";
const nope = (m) => { throw kino.error("not_found", m || "not_implemented"); };

const PAGE = 20;
/** Solo registros de título ("t:<id>" sin segundo colon): descarta key-pages y server records. */
const isTitleRec = (r) => /^t:[^:]+$/.test(r.id);

const TMDB = "https://image.tmdb.org/t/p/";
/** Convierte path relativo de TMDB a URL completa; pasa URLs absolutas sin cambio. */
function img(path, size) {
  if (!path) return undefined;
  return path.startsWith("http") ? path : TMDB + size + path;
}

function card(record) {
  const d = record.data ?? {};
  return {
    id: record.id.replace(/^t:/, ""),
    ref: "s:" + record.id.replace(/^t:/, ""),
    title: record.title,
    kind: d.kind ?? "series",
    year: d.year ? Number(d.year) || d.year : undefined,
    poster: img(d.poster, "w342"),
    backdrop: img(d.backdrop, "w1280"),
    overview: d.overview || undefined,
    genres: d.genres?.length ? d.genres : undefined,
    rating: undefined,
    ids: d.ids?.mal || d.ids?.anilist ? d.ids : undefined,
  };
}

const GENRE_MAP = { accion: "Acción", comedia: "Comedia", romance: "Romance", fantasia: "Fantasía" };

export async function home() {
  const st = status();
  if (!st.usable) return [];
  const rows = [];

  // Recientes: los primeros 20 de la lista recentS (ya ordenados más nuevos primero)
  const recentIds = getRecentS().slice(0, 20);
  if (recentIds.length) {
    const recs = await kino.catalog.get(recentIds.map(id => `t:${id}`));
    const recent = recs.filter(r => r && isTitleRec(r)).map(card);
    if (recent.length) rows.push({ id: "browse.recent", title: "Recientes", ref: "browse:recent", items: recent });
  }

  // Filas por género desde la lista almacenada (clave = slug, e.g. "accion")
  const genres = getGenres();
  for (const [slug, label] of Object.entries(GENRE_MAP)) {
    const genreIds = (genres[slug] ?? []).slice(0, 10);
    if (!genreIds.length) continue;
    const recs = await kino.catalog.get(genreIds.map(id => `t:${id}`));
    const items = recs.filter(r => r && isTitleRec(r)).map(card);
    if (items.length) rows.push({ id: "browse.genre." + slug, title: label, ref: "browse:genre:" + slug, items });
  }
  return rows;
}

export async function browse(ref, cursor) {
  const offset = cursor ? parseInt(cursor, 10) || 0 : 0;

  if (ref === "browse:recent") {
    const allIds = getRecentS();
    const page = allIds.slice(offset, offset + PAGE);
    if (!page.length) return { items: [], next: undefined };
    const recs = await kino.catalog.get(page.map(id => `t:${id}`));
    const items = recs.filter(r => r && isTitleRec(r)).map(card);
    const next = offset + PAGE < allIds.length ? String(offset + PAGE) : undefined;
    return { items, next };
  }

  if (ref.startsWith("browse:genre:")) {
    const slug = ref.slice("browse:genre:".length);
    // genres list stores ids by slug; paginate using offset into that id list
    const allIds = (getGenres()[slug] ?? []);
    const page = allIds.slice(offset, offset + PAGE);
    if (!page.length) return { items: [], next: undefined };
    const recs = await kino.catalog.get(page.map(id => `t:${id}`));
    const items = recs.filter(r => r && isTitleRec(r)).map(card);
    const next = offset + PAGE < allIds.length ? String(offset + PAGE) : undefined;
    return { items, next };
  }

  return { items: [], next: undefined };
}

export async function search(query) {
  if (!status().usable) return [];
  const offset = query.cursor ? parseInt(query.cursor, 10) || 0 : 0;
  const { items } = await kino.catalog.search({ q: query.q, limit: 50, offset });
  return items.filter(isTitleRec).map(card);
}

export async function details(ref) {
  const animeId = ref.replace(/^s:/, "");
  const recs = await kino.catalog.get(["t:" + animeId]);
  if (!recs.length) return null;
  const { title, data: d = {} } = recs[0];
  return {
    title,
    poster: img(d.poster, "w500"),
    backdrop: img(d.backdrop, "w1280"),
    genres: d.genres?.length ? d.genres : undefined,
    year: d.year ? Number(d.year) || d.year : undefined,
    ids: d.ids?.mal || d.ids?.anilist ? d.ids : undefined,
    overview: d.overview || undefined,
  };
}

export async function episodes(ref) {
  const animeId = ref.replace(/^s:/, "");
  const title = (await kino.catalog.get(["t:" + animeId]))[0];
  if (!title) return { episodes: [] };
  const kp = title.data?.kp ?? 0;

  const pageKeys = Array.from({ length: kp }, (_, j) => `t:${animeId}:k${j}`);
  const pageRecs = pageKeys.length ? await kino.catalog.get(pageKeys) : [];
  const epRefs = pageRecs.flatMap(r => r.data?.e ? r.data.e.split(",").filter(Boolean) : []);

  const eps = epRefs.map(epRef => {
    const m = /^s(\d+)e(\d+)$/.exec(epRef);
    return m ? { season: +m[1], number: +m[2], ref: `s:${animeId}:${epRef}` } : null;
  }).filter(Boolean);

  eps.sort((a, b) => a.season - b.season || a.number - b.number);

  const seasonNums = [...new Set(eps.map(e => e.season))];
  const seasons = seasonNums.length > 1
    ? seasonNums.map((n, i) => ({ id: `${animeId}s${n}`, ref: `s:${animeId}:season${n}`, title: `Temporada ${n}`, number: n, current: i === 0 }))
    : undefined;

  return { episodes: eps, ...(seasons ? { seasons } : {}) };
}

// --- resolve helpers ---

/** Parsea un ref kawaii → { kind, animeId, epRef? } */
function parseRef(ref) {
  const parts = ref.split(":");
  if (parts[0] === "m") return { kind: "movie", animeId: parts[1] };
  const animeId = parts[1];
  const third = parts[2];
  // s<n>e<n> → already an epRef (also handles "s:a:s1e5:alt0" — third matches, ignore parts[3])
  if (/^s\d+e\d+$/.test(third)) return { kind: "series", animeId, epRef: third };
  // s:<animeId>:<season>:<episode>
  return { kind: "series", animeId, epRef: `s${third}e${parts[3]}` };
}

/** Lee los servers de un episodio desde kino.catalog.
 * shortcut: data es {items:[...]}; si el app acepta arrays directos habría que añadir ese branch */
async function serversOf(animeId, epRef) {
  const items = await kino.catalog.get([`e:${animeId}:${epRef}`]);
  if (!items.length) return [];
  const d = items[0].data;
  if (Array.isArray(d)) return d;                       // app real (si permite arrays)
  return Array.isArray(d?.items) ? d.items : [];        // wrapper {items:[...]} del shim/catalog
}

/** Prioriza servers: es > lat > sub > otros; orden estable dentro de cada lang. */
function rankServers(servers) {
  const rank = (s) => s.lang === "es" ? 0 : s.lang === "lat" ? 1 : s.lang === "sub" ? 2 : 3;
  return [...servers].sort((a, b) => rank(a) - rank(b));
}

/** Construye un KinoStream desde el primer server + alternatives para el resto. */
function buildStream(animeId, epRef, servers) {
  const ranked = rankServers(servers);
  const [first, ...rest] = ranked;
  const alternatives = rest.map((s, i) => ({
    label: `${s.server} (${s.lang})`,
    ref: `s:${animeId}:${epRef}:alt${i + 1}`,
  }));
  return {
    url: first.url,
    mime: "text/html",
    label: `${first.server} (${first.lang})`,
    expiresInSeconds: 3600,
    alternatives,
  };
}

export async function resolve(ref, options) {
  if (await kino.catalog.count() === 0) throw kino.error("not_available", "catalog not ready");
  const { kind, animeId, epRef } = parseRef(ref);
  if (kind !== "series" || !epRef) throw kino.error("not_found", "unsupported kind");
  const servers = await serversOf(animeId, epRef);
  if (!servers.length) throw kino.error("not_found", `no servers for ${epRef}`);
  return buildStream(animeId, epRef, servers);
}
/** Progress gate view while the catalog is not ready. */
function progressView(st, timer) {
  const pct = st.progress != null ? Math.round(st.progress * 100) : 0;
  const label = st.label || (st.importing ? `Importando… ${pct} %` : "Preparando catálogo…");
  const body = {
    type: "Column", key: "gate-body", crossAxisAlignment: "center", mainAxisAlignment: "center", gap: 16,
    children: [
      { type: "LinearProgressIndicator", key: "gate-bar", ...(st.importing && st.progress != null ? { value: st.progress } : {}) },
      { type: "Text", key: "gate-label", text: label, textEn: label, style: "p", textAlign: "center" },
    ],
  };
  return { type: "Scaffold", key: "gate-root", body, every: timer };
}

export async function screen(arg) {
  const c = arg && typeof arg === "object" ? arg : {};
  const st = status();
  const timer = { ms: 1000, event: "syncTick" };

  if (!st.usable) {
    return progressView(st, timer);
  }

  // Catalog is usable (at least part 0 imported): try to load home
  let data = readHome();
  if (!data || homeStale()) {
    try { data = await loadHome(); } catch { /* catalog might be empty */ }
  }
  // If no rows yet (catalog importing but content not ready), show progress
  if (!data || !data.rows || !data.rows.length) return progressView(st, timer);
  const tree = homeView(c, data);
  if (tree && typeof tree === "object") {
    const std = tree.every ? (Array.isArray(tree.every) ? tree.every : [tree.every]) : [];
    return { ...tree, every: [...std, timer] };
  }
  return tree;
}

export async function screenEvent(ev) {
  // normalize event name: Kino uses `name` or `event`; tests may use `type`
  const name = ev && (ev.name != null ? ev.name : ev.event != null ? ev.event : ev.type);
  try {
    switch (name) {
      case "syncTick": {
        const st = (ev && ev.state) || {};
        const catalogKey = getCatalogKey();
        let r;
        try { r = await step({ catalogKey }); }
        catch (e) {
          try { kino.log("syncTick step failed: " + ((e && (e.code || e.message)) || e)); } catch { /* no log */ }
          return { state: { syncing: false, syncFailed: true } };
        }
        if (r.done) return { state: { syncing: false, syncFailed: false, ready: true } };
        return { state: { syncing: true, progress: r.progress, label: r.label } };
      }
      case "refreshCatalog":
        try { markRefreshDue(); } catch { /* storage refused */ }
        return { state: { syncing: true } };
      default:
        return {};
    }
  } catch (e) {
    try { kino.log("screenEvent " + name + " failed: " + ((e && (e.code || e.message)) || e)); } catch { /* no log */ }
    return { state: { syncing: false } };
  }
}

/** Cheap status check: ready once catalog has at least one import completed. */
export async function setupStatus() {
  const st = status();
  if (st.ready) return { ready: true, label: "Catálogo al día" };
  const label = st.label || (st.importing ? "Importando catálogo…" : "Sin catálogo");
  const out = { ready: false, label };
  if (st.importing && st.progress != null) out.progress = st.progress;
  return out;
}

/** One bounded step (under 20 s) of catalog ingestion. */
export async function setupRun() {
  let r;
  try { r = await step(); }
  catch (e) {
    throw kino.error("unavailable", "catalog step failed: " + ((e && (e.code || e.message)) || e));
  }
  return r.done ? { done: true, progress: 1 } : { done: false, progress: r.progress, label: r.label };
}

export async function section() {
  const rows = await home();
  const hero = rows.flatMap(r => r.items ?? []).find(it => it.backdrop);
  return { rows, hero };
}

export async function settingsStatus(_key) { return null; }
