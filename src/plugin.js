// Entry de Kawaii: catálogo offline (kino.catalog) + servidores embed resueltos por el resolutor de xuper. La pantalla propia es
// la de MegaVideo (src/ui/*), alimentada por el archivo home del generador (src/catalog/home.js) antes de que llegue el catálogo.
import { step, status, getCatalogKey, markRefreshDue, readIndex, fetchIndexNow, getFacets, checkForUpdate, updateNow, getPartTitles, titlesAt } from "./catalog/sync.js";
import { ensureHomeFile, readHomeFile, homeCard } from "./catalog/home.js";
import { readHome, loadHome, homeStale } from "./data/home.js";
import { img, isTitleRec, card, cards, homeFileCard, browseIds } from "./data/rows.js";
import { isSection, navSection } from "./ui/shell.js";
import { isHomeTick, HOME_RETRY, nextHomeGen } from "./ui/home.js";
import { sectionTree } from "./ui/section.js";
import { menuView, fromOf } from "./ui/menu.js";
import { exOf, results, exploreTree, EX_EVENTS, EX_MAX, PAGE_N } from "./explore.js";
import { noteSeen } from "./data/seen.js";
import { tmdbIdOf, seasonEpisodes } from "./tmdb.js";

const TMDB_BUDGET_MS = 6000; // what an episode list may spend asking TMDB (Kino caches its answers)
import { isSupporter, enter, paywallView, isEs, KOFI, CAFECITO } from "./paywall.js";
import { GENRES } from "./data/rows.js";
import { nameOf } from "./genres.js";
/** A title's genre names (the catalog keeps slugs: "ciencia-ficcion" → "Ciencia ficción"). */
const genreNames = (g) => (Array.isArray(g) && g.length ? g.map((x) => nameOf(x, true)) : undefined);
import { shell } from "./ui/shell.js";
import { tgOpen, tgPlainHome, tgDecorate, tgHandle } from "./telegram.js";

const PAGE = 20;

/** The anime id of any kawaii ref: "s:<id>", "s:<id>:s1e5", "s:<id>:s1e5:alt2". */
const animeIdOf = (ref) => String(ref).split(":")[1] ?? "";

/** Kino's Home: the rows of the screen's data (home file, else catalog), without the sections' own. */
export async function home() {
  if (!isSupporter()) return [];
  // Kino's own Home never waits on the network (GlitchTip: 44 s): the look for a new catalog and the TMDB logos are the screen's
  let d = readHome();
  if ((!d || homeStale()) && (readHomeFile() || status().usable)) d = await loadHome({ network: false });
  if (!d) return [];
  return d.rows.filter((r) => !r.id.startsWith("sec.") && r.items.length).map((r) => ({ id: r.id, title: r.title, titleEn: r.titleEn, ...(r.ref ? { ref: r.ref } : {}), items: r.items }));
}

/** The cards of a home-file row (by its file id), or null when the file has no such row. */
function fileRow(id) {
  const r = readHomeFile()?.rows.find((x) => x.id === id);
  return r ? r.items.map(homeFileCard) : null;
}

export async function browse(ref, cursor) {
  const offset = cursor ? parseInt(cursor, 10) || 0 : 0;
  const page = (list) => ({ items: list.slice(offset, offset + PAGE), next: offset + PAGE < list.length ? String(offset + PAGE) : undefined });
  if (ref === "browse:new" || ref === "browse:premieres") return page(fileRow(ref === "browse:new" ? "new" : "premieres") ?? []);
  const kind = /^browse:kind:(movie|series)$/.exec(ref);
  if (kind) {
    const k = kind[1] === "movie" ? "m" : "s";
    const facets = getFacets();
    const ids = Object.keys(facets).filter((id) => facets[id][0] === k).sort((a, b) => Number(b) - Number(a));
    if (!ids.length) return page(fileRow(`kind.${kind[1]}.trend`) ?? []);
    const items = await cards(ids.slice(offset, offset + PAGE));
    return { items, next: offset + PAGE < ids.length ? String(offset + PAGE) : undefined };
  }
  const ids = browseIds(ref) ?? [];
  // before the catalog is in, a genre (or Recientes) lists the home file's row of it
  if (!ids.length) {
    const g = /^browse:genre:(.+)$/.exec(ref);
    const row = g ? fileRow("genre." + g[1]) : ref === "browse:recent" ? fileRow("new") : null;
    if (row) return page(row);
  }
  const items = await cards(ids.slice(offset, offset + PAGE));
  return { items, next: offset + PAGE < ids.length ? String(offset + PAGE) : undefined };
}

export async function search(query) {
  if (!isSupporter()) return [];
  if (!status().ready) return []; // searched only once the whole catalog is in (the screen's Search says so, with the percentage)
  const offset = query.cursor ? parseInt(query.cursor, 10) || 0 : 0;
  const { items } = await kino.catalog.search({ q: query.q, limit: 50, offset });
  return items.filter(isTitleRec).map(card);
}

export async function details(ref) {
  const id = animeIdOf(ref);
  const [rec] = await kino.catalog.get(["t:" + id]);
  // A Home title whose catalog part is not in yet: its card from the home file.
  const d = rec ? rec.data ?? {} : homeCard(id);
  if (!d) return null;
  return {
    title: rec ? rec.title : d.title,
    poster: img(d.poster, "w500"),
    backdrop: img(d.backdrop, "w1280"),
    genres: genreNames(d.genres),
    year: d.year ? Number(d.year) || d.year : undefined,
    ids: d.ids?.mal || d.ids?.anilist ? d.ids : undefined,
    overview: d.overview || undefined,
  };
}

/** The title's record data and its episode refs ("s1e5"); null when the catalog does not have the title. */
async function titleEpisodes(animeId) {
  const [title] = await kino.catalog.get(["t:" + animeId]);
  if (!title) return null;
  const kp = title.data?.kp ?? 0;
  const pageRecs = kp ? await kino.catalog.get(Array.from({ length: kp }, (_, j) => `t:${animeId}:k${j}`)) : [];
  return { title: title.title, data: title.data ?? {}, keys: pageRecs.flatMap((r) => (r.data?.e ? r.data.e.split(",") : [])) };
}
/** The episode refs ("s1e5") of a title, in order; null when the catalog does not have the title. */
const episodeKeys = async (animeId) => (await titleEpisodes(animeId))?.keys ?? null;

/** Kino reads the seasons from the episodes themselves, so no `seasons` list. */
export async function episodes(ref) {
  const animeId = animeIdOf(ref);
  const t = await titleEpisodes(animeId);
  const keys = t?.keys;
  if (!keys) {
    if (homeCard(animeId)) throw kino.error("unavailable", "catalog not yet imported", { userMessage: "Preparando el catálogo, intenta en unos segundos." });
    return { episodes: [] };
  }
  // the source has no picture per episode: each one shows the anime's backdrop (else its poster)
  const still = img(t.data.backdrop, "w780") || img(t.data.poster, "w500");
  const eps = keys
    .map((epRef) => {
      const m = /^s(\d+)e(\d+)$/.exec(epRef);
      return m ? { season: +m[1], number: +m[2], ref: `s:${animeId}:${epRef}`, ...(still ? { still } : {}) } : null;
    })
    .filter(Boolean);
  eps.sort((a, b) => a.season - b.season || a.number - b.number);
  // Kino draws a series page's header from this block (it calls details() for movies only)
  const d = t.data;
  // TMDB (as Oleada's): the id pins the page (Kino adds its logo and cast); a season of the same size gives each episode its
  // still, name and synopsis. Any doubt (no match, another size) leaves the list as the catalog gives it.
  const deadline = Date.now() + TMDB_BUDGET_MS;
  const kind = d.kind === "movie" ? "movie" : "series";
  const tmdb = await tmdbIdOf({ id: animeId, title: t.title, year: Number(d.year) || 0, kind }, deadline);
  if (tmdb && kind === "series") {
    const ours = eps.filter((e) => e.season === 1);
    const theirs = ours.length ? await seasonEpisodes(tmdb, 1, deadline) : null;
    // TMDB may list a whole airing season (more than we have yet): a match by number; fewer than ours means another split
    if (theirs && theirs.length >= ours.length) {
      const by = new Map(theirs.map((x) => [x.number, x]));
      for (const e of ours) {
        const x = by.get(e.number);
        if (!x) continue;
        if (x.still) e.still = x.still;
        if (x.title) e.title = x.title;
        if (x.overview) e.overview = x.overview;
      }
    }
  }
  const series = {
    title: t.title,
    ...(d.poster ? { poster: img(d.poster, "w500") } : {}),
    ...(d.backdrop ? { backdrop: img(d.backdrop, "w1280") } : {}),
    ...(d.overview ? { overview: d.overview } : {}),
    ...(Number(d.year) ? { year: Number(d.year) } : {}),
    ...(d.genres?.length ? { genres: genreNames(d.genres) } : {}),
    ...(tmdb ? { ids: { tmdb } } : {}),
  };
  return { episodes: eps, series };
}

// --- resolve ---

/** Parses an episode ref → { animeId, epRef, alt } ("s:<id>:s1e5[:alt<n>]" or "s:<id>:<season>:<episode>"). */
export function parseRef(ref) {
  const [, animeId, third, fourth] = String(ref).split(":");
  if (/^s\d+e\d+$/.test(third ?? "")) {
    const alt = /^alt(\d+)$/.exec(fourth ?? "");
    return { animeId, epRef: third, alt: alt ? +alt[1] : 0 };
  }
  if (/^\d+$/.test(third ?? "") && /^\d+$/.test(fourth ?? "")) return { animeId, epRef: `s${third}e${fourth}`, alt: 0 };
  return { animeId, epRef: null, alt: 0 };
}

// Within a language, the servers the resolver opens fastest first (seen on device, 2026-12-12): Epsilon (lplaygo) in ~2 s, Gamma
// next; Delta's host (byseraguci) hangs the resolver past Kino's 10 s per call and keeps it busy, so the next call times out too.
const SERVER_ORDER = { Epsilon: 0, Gamma: 1, Delta: 9 };
const serverRank = (s) => SERVER_ORDER[s.server] ?? 5;

/** The episode's servers, best language first (es > lat > sub > rest), stable within a language. */
async function serversOf(animeId, epRef) {
  const [rec] = await kino.catalog.get([`e:${animeId}:${epRef}`]);
  const d = rec?.data;
  const list = Array.isArray(d) ? d : Array.isArray(d?.items) ? d.items : [];
  const rank = (s) => (s.lang === "es" ? 0 : s.lang === "lat" ? 1 : s.lang === "sub" ? 2 : 3);
  return list.filter((s) => s && typeof s.url === "string").sort((a, b) => rank(a) - rank(b) || serverRank(a) - serverRank(b));
}

const LANGS = { es: "Español", lat: "Latino", sub: "Subtitulado" };
/** "Server · Latino"; the published catalog also carries numeric lang codes, which say nothing to the person. */
const labelOf = (s) => [s.server || "Servidor", LANGS[s.lang]].filter(Boolean).join(" · ").slice(0, 48);
const RESOLVE_BUDGET_MS = 14_000; // resolve has 20 s; leave room for Kino's own checks

/** The resolver plugin's first stream for an embed page as a KinoStream, or null (no stream, or no resolver). */
const log = (m) => { try { kino.log(m); } catch { /* no log */ } };
/** "Epsilon · lat https://lplaygo.com/e/xyz": a server as the logs name it. */
const who = (s) => `${s.server || "?"} · ${s.lang || "?"} ${s.url}`;

async function viaResolver(embed, s0 = { url: embed }) {
  const t0 = Date.now();
  let res;
  try { res = await kino.plugins.call("resolver", "resolve", { url: embed }); } catch (e) {
    log(`resolve: ${who(s0)} -> ${(e && (e.code || e.message)) || e} after ${Date.now() - t0} ms`);
    if (e && e.code === "provider_missing") throw e;
    return null;
  }
  const s = (Array.isArray(res?.streams) ? res.streams : []).find((x) => x && x.url);
  if (!s) { log(`resolve: ${who(s0)} -> no stream after ${Date.now() - t0} ms`); return null; }
  log(`resolve: ${who(s0)} -> ok after ${Date.now() - t0} ms (${String(s.url).replace(/^https?:\/\/([^/]+).*/, "$1")})`);
  const headers = {};
  if (s.referer) headers.Referer = s.referer;
  for (const h of Array.isArray(s.headers) ? s.headers : []) if (h && h.name) headers[h.name] = String(h.value);
  return { url: s.url, ...(Object.keys(headers).length ? { headers } : {}) };
}

/** Plays [ref] and, when it gave a stream (or a page for the resolver), notes it in the history ("Seguir viendo"). */
export async function resolve(ref) {
  // No welcome gate here: a title opened from Kino's own pages (Continuar viendo, other plugins) plays right away.
  const out = await resolveStream(ref);
  try {
    const { animeId, epRef } = parseRef(ref);
    const m = /^s(\d+)e(\d+)$/.exec(epRef ?? "");
    const [t] = await kino.catalog.get(["t:" + animeId]);
    noteSeen({ id: animeId, kind: t?.data?.kind === "movie" ? "m" : "s", ...(m ? { season: +m[1], number: +m[2] } : {}) });
  } catch { /* the history is a nicety: never fail a play for it */ }
  return out;
}

async function resolveStream(ref) {
  const parsed = parseRef(ref);
  const { animeId, alt } = parsed;
  // A movie played by its own ref ("s:<id>"): its first episode; a Home title whose part is not in yet says so, kindly.
  let epRef = parsed.epRef;
  if (!epRef) {
    const keys = await episodeKeys(animeId);
    if (!keys && homeCard(animeId)) throw kino.error("unavailable", "catalog not yet imported", { userMessage: "Preparando el catálogo, intenta en unos segundos." });
    epRef = (keys ?? [])[0];
  }
  if (!epRef) throw kino.error("not_found", "not an episode ref");
  const servers = await serversOf(animeId, epRef);
  log(`resolve: ${animeId} ${epRef}${alt ? " alt" + alt : ""}: ${servers.length} servers [${servers.map((s) => `${s.server}·${s.lang}`).join(", ")}]`);
  if (!servers.length) throw kino.error("not_found", `no servers for ${epRef}`);
  const t0 = Date.now();

  // A lazy copy (":alt<n>", n = server index + 1): just that server.
  if (alt) {
    const s = servers[alt - 1];
    if (!s) throw kino.error("not_found", "no such server");
    let st = null;
    try { st = await viaResolver(s.url, s); } catch { return { embed: s.url, label: labelOf(s) }; }
    if (!st) throw kino.error("unavailable", "server gave no stream");
    return { ...st, label: labelOf(s), expiresInSeconds: 3600 };
  }

  // Same language as the best server only: Kino switches copies on its own, so a dub must never be an alternative.
  const lang = servers[0].lang;
  const same = servers.map((s, i) => ({ s, i })).filter((x) => x.s.lang === lang);
  for (const { s, i } of same) {
    if (Date.now() - t0 > RESOLVE_BUDGET_MS) break;
    let st;
    try { st = await viaResolver(s.url, s); } catch {
      // No resolver installed: hand the page to Kino, which asks any installed resolver (or says one is needed).
      return { embed: s.url, label: labelOf(s) };
    }
    if (!st) continue;
    const alternatives = same.filter((x) => x.i !== i).slice(0, 8)
      .map((x) => ({ label: labelOf(x.s), ref: `s:${animeId}:${epRef}:alt${x.i + 1}` }));
    return { ...st, label: labelOf(s), expiresInSeconds: 3600, alternatives };
  }
  throw kino.error("unavailable", "no server gave a stream", { userMessage: "Ningún servidor respondió. Prueba más tarde." });
}
// The gate (as MegaVideo's): what the screen shows while there is nothing to draw yet (no home file, no part of the catalog).
const G = {
  es: { intro: "Todo el anime en un solo catálogo: capítulos en latino, castellano y subtitulado.", preparing: (pct) => `Preparando el catálogo… ${pct} %`,
    start: "Preparando el catálogo…", keep: "Solo la primera vez: deja esta pantalla abierta mientras se prepara.", retry: "Reintentar",
    failed: "No se pudo preparar el catálogo; reintenta." },
  en: { intro: "All the anime in a single catalog: episodes in Latin Spanish, Castilian and subtitled.", preparing: (pct) => `Preparing the catalog… ${pct} %`,
    start: "Preparing the catalog…", keep: "Only the first time: keep this screen open while it gets ready.", retry: "Retry",
    failed: "The catalog could not be prepared; try again." },
};
const gen = (state) => { const n = Math.trunc(Number(state && state.syncGen)); return Number.isFinite(n) && n > 0 ? n : 0; };
/** The import timer's event: Retry gives it a new name ("syncTick.<n>"), as Kino switches a timer off by name after failed ticks. */
const syncEvent = (state) => (gen(state) > 0 ? `syncTick.${gen(state)}` : "syncTick");
const isSyncTick = (name) => /^syncTick(\.\d+)?$/.test(String(name));

function gateView(state, timer) {
  const p = Math.min(1, Math.max(0, Number(state.progress ?? status().progress) || 0));
  const pct = Math.floor(p * 100);
  // until the first part is in the bar is indeterminate (a download has no percentage)
  const bar = p > 0
    ? { type: "LinearProgressIndicator", key: "gateBar", value: p, labelText: G.es.preparing(pct), labelTextEn: G.en.preparing(pct) }
    : { type: "LinearProgressIndicator", key: "gateBar", labelText: G.es.start, labelTextEn: G.en.start };
  const t = (key, k, style, extra = {}) => ({ type: "Text", key, text: G.es[k], textEn: G.en[k], style, color: "muted", textAlign: "center", ...extra });
  const children = [
    { type: "Text", key: "gateMark", style: "h3", bold: true, color: "primary", textAlign: "center", text: "KAWAII", textEn: "KAWAII" },
    t("gateIntro", "intro", "p"),
    ...(state.syncFailed
      ? [t("gateFailed", "failed", "p", { color: undefined }), { type: "ElevatedButton", key: "gateRetry", labelText: G.es.retry, labelTextEn: G.en.retry, onPressed: "download" }]
      : [{ type: "Card", key: "gateCard", variant: "filled", children: [{ type: "Column", key: "gateCardIn", padding: 16, gap: 12, children: [
          bar,
          ...(state.label ? [{ type: "Text", key: "gateLabel", text: String(state.label), textEn: String(state.label), style: "caption", color: "muted", textAlign: "center" }] : []),
        ] }] },
        t("gateKeep", "keep", "caption"),
        { type: "TextButton", key: "gateRetry", labelText: G.es.retry, labelTextEn: G.en.retry, onPressed: "download" }]),
  ];
  return { type: "Scaffold", key: "gate-root",
    appBar: { type: "AppBar", title: "Kawaii Animes", mergeWithKinoBar: true, dense: true,
      leading: { type: "IconButton", icon: "close", onPressed: "close_screen", labelText: "Cerrar", labelTextEn: "Close" } },
    body: { type: "Column", key: "gate", mainAxisAlignment: "center", crossAxisAlignment: "center", padding: 32, gap: 32, children },
    ...(state.syncFailed ? {} : { every: timer }) };
}

// --- the screen (MegaVideo's, src/ui/*) ---

/** The flags of the import the screen's line on top shows ("Importando catálogo… N %" / "Actualizando catálogo…"); `progress`: a step's finer one. */
function importFlags(progress) {
  const st = status();
  const p = Number.isFinite(progress) ? progress : st.progress || 0;
  const counts = getPartTitles();
  return { importing: !st.ready && st.usable && !st.updating, importPct: Math.min(99, Math.floor(p * 100)), updating: !!st.updating,
    importTitles: titlesAt(p, counts), importTotal: counts.reduce((a, b) => a + b, 0) };
}

// Explorar: the facets of the catalog, filtered here; the page shows the first `n` as cards.
const exGenres = () => GENRES.map(([slug]) => slug);
const exState = (state) => exOf(state && state.ex, exGenres());
let exMemo = /** @type {{ key: string, ids: string[] } | null} */ (null);
const exKey = (ex) => JSON.stringify([ex.k, ex.g, ex.y, ex.l, ex.o, kino.storage.get("kawaii:seq"), kino.storage.get("kawaii:importPart")]);
function exRun(ex) {
  const key = exKey(ex);
  if (!exMemo || exMemo.key !== key) exMemo = { key, ids: results(getFacets(), ex) };
  return exMemo;
}
async function exView(c) {
  const ex = exState(c.state);
  const r = exRun(ex);
  const items = await cards(r.ids.slice(0, Math.min(ex.n, EX_MAX)));
  return exploreTree({ ex, genres: exGenres(), items, total: r.ids.length, ctx: c });
}

/** Ajustes: the catalog's state and Reload (MegaVideo's comes from its std page, which Kawaii has not). */
function settingsView(c) {
  const t = (key, style, es, en = es) => ({ type: "Text", key, style, text: es, textEn: en });
  const body = { type: "Column", key: "settingsPage", flex: 1, gap: 12, padding: 16, children: [
    t("settingsTitle", "h4", "Ajustes", "Settings"),
    t("settingsStatus", "p", status().label),
    { type: "ElevatedButton", key: "settingsReload", icon: "refresh", labelText: "Recargar catálogo", labelTextEn: "Reload catalog", onPressed: "refreshCatalog" },
  ] };
  return shell(c, { section: "menu", body, root: { onBack: "back" }, leading: "back" });
}

export async function screen(arg) {
  const c = arg && typeof arg === "object" ? arg : {};
  const state = c.state || {};
  const route = c.route && c.route.name;
  // The welcome first (voluntary support, as MegaVideo's); Ajustes always opens.
  if (route !== "settings" && !isSupporter()) return paywallView(c);
  const st = status();
  const timer = { ms: 1000, event: syncEvent(state) };
  // Nothing to draw yet (no home file, no catalog): the gate, whose ticks bring the home file first.
  if (!readHomeFile() && !st.usable) return gateView(state, timer);
  let tree;
  let onHome = false;
  if (route === "settings") tree = settingsView(c);
  else if (route === "explore") tree = await exView(c);
  else {
    const section = isSection(state.section) ? state.section : "home";
    if (section === "menu") tree = menuView(c);
    else {
      const data = readHome();
      // the data is older than what it was read from: the screen asks for it again, once (not after a failed read: its Retry banner is there)
      const stale = !data || (!state.homeLoad && !state.homeFailed && homeStale());
      tree = sectionTree(stale && data ? { ...c, state: { ...state, homeLoad: true } } : c, data, section);
      onHome = section === "home";
    }
  }
  // Telegram (owner's switch, src/telegram.js): the floating button and the welcome pop-up on the home section only
  if (onHome) tree = tgDecorate(tree, c);
  // The import goes on behind the screen: its timer while it runs.
  if (st.ready || !tree || typeof tree !== "object") return tree;
  const std = tree.every ? [].concat(tree.every) : [];
  return { ...tree, every: [...std, timer] };
}

const INDEX_RETRY_MS = 5 * 60 * 1000; // without a home file, the index is read again for one at most this often

/** A section event: the section in the state; Explorar is a route of its own; the menu remembers where it was opened. */
function navigate(ev, section) {
  const state = (ev && ev.state) || {};
  const route = ev && ev.route && (ev.route.name === "explore" || ev.route.name === "settings") ? ev.route.name : null;
  const under = state.section === "menu" ? fromOf(state) : fromOf({ from: state.section });
  if (section === "explore") return route === "explore" ? { state: {} } : { route: { push: "explore" }, state: { ex: exState(state), section: under } };
  const out = { state: { section, homeLoad: homeStale(), homeFailed: false, ...(section === "menu" ? { from: under } : {}) } };
  return route ? { ...out, route: { pop: true } } : out;
}

export async function screenEvent(ev) {
  // normalize event name: Kino uses `name` or `event`; tests may use `type`
  const raw = ev && (ev.name != null ? ev.name : ev.event != null ? ev.event : ev.type);
  const name = isSyncTick(raw) ? "syncTick" : raw;
  const state = (ev && ev.state) || {};
  try {
    if (isHomeTick(name)) {
      // the reload is also when a usable catalog looks for a new one (at most every 4 h); its import runs behind the screen
      try { await checkForUpdate(); } catch { /* the next reload tries again */ }
      try { await loadHome(); return { state: { homeLoad: false, homeFailed: false, ...importFlags() } }; } catch (e) {
        try { kino.log("home failed: " + ((e && (e.code || e.message)) || e)); } catch { /* no log */ }
        return { state: { homeLoad: false, homeFailed: true } };
      }
    }
    switch (name) {
      case "syncTick": {
        const tickStart = Date.now();
        // The home file first: with it the Home draws at once, before any part of the catalog.
        if (!readHomeFile()) {
          const at = Number(kino.storage.get("kawaii:indexAt") || 0);
          try { if (!readIndex()?.home && Date.now() - at > INDEX_RETRY_MS) await fetchIndexNow(); } catch { /* step() reads it */ }
          if (await ensureHomeFile()) return { state: { homeLoad: true, ...importFlags() } };
        }
        let r;
        // what the home file took comes off this tick's import budget: the whole tick stays well under Kino's 20 s
        try { r = await step({ catalogKey: getCatalogKey(), budgetMs: Math.max(2000, 8000 - (Date.now() - tickStart)) }); }
        catch (e) {
          try { kino.log("syncTick step failed: " + ((e && (e.code || e.message)) || e)); } catch { /* no log */ }
          return { state: { syncing: false, syncFailed: true, ...importFlags() } };
        }
        return { state: { syncing: !r.done, syncFailed: false, progress: r.progress, label: r.label, ...importFlags(r.progress), ...(homeStale() ? { homeLoad: true } : {}) } };
      }
      case "refreshCatalog": {
        // a catalog on hand is imported again behind the screen (it stays usable); with none, the import starts over
        const st = status();
        if (st.ready) {
          try { await updateNow(); } catch {
            return { toast: { text: "No se pudo actualizar el catálogo. Revisa tu conexión.", textEn: "Could not update the catalog. Check your connection.", role: "error" } };
          }
          return { state: { ...importFlags() }, toast: { text: "Actualizando catálogo…", textEn: "Updating the catalog…", role: "info" } };
        }
        if (st.updating) return { toast: { text: "El catálogo ya se está actualizando.", textEn: "The catalog is already being updated.", role: "info" } };
        try { markRefreshDue(); } catch { /* storage refused */ }
        return { state: { syncing: true }, toast: { text: "Recargando el catálogo…", textEn: "Reloading the catalog…", role: "info" } };
      }
      case "searchWait": {
        const pct = Math.min(99, Math.round((status().progress || 0) * 100));
        return { toast: { text: `Espera a que termine de importarse el catálogo (${pct} %). La búsqueda se activa al terminar.`, textEn: `Wait for the catalog to finish importing (${pct} %). Search turns on when it finishes.`, role: "info" } };
      }
      case "pwKofi":
      case "pwCafecito": // voluntary support: the site opens through Kino's link sheet
        return { go: { url: { href: name === "pwKofi" ? KOFI : CAFECITO, title: "Kawaii Animes" } } };
      case "pwEnter":
        if (!isSupporter()) enter();
        return { state: { ready: true, homeLoad: true } };
      case "open": // the TV opens the welcome on Ingresar, not on the Close
        // The owner's Telegram switch: its welcome only over the drawn home on a plain opening (never under the paywall or the gate)
        if (!isSupporter()) return { state: {}, focus: "pwEnter" };
        return tgOpen({}, ev, { id: "kawaii", allowWelcome: (!!readHomeFile() || status().usable) && tgPlainHome(ev) });
      case "tgJoin": // the Telegram welcome's picture or Join
        return tgHandle(ev);
      case "download": // Retry: a new timer name, so a timer Kino switched off ticks again
        return { state: { syncing: true, syncFailed: false, syncGen: gen(state) + 1 } };
      case "openSettings":
        return { route: { push: "settings" } };
      case "back":
        return { route: { pop: true } };
      case HOME_RETRY:
        return { state: { homeLoad: true, homeFailed: false, homeGen: nextHomeGen(state) } };
      case "exLoad":
        return {};
      case "exMore": {
        const ex = exState(state);
        return { state: { ex: { ...ex, n: Math.min(EX_MAX, ex.n + PAGE_N) } } };
      }
      case "close_screen":
        return { close: true };
      default: {
        if (name === "nav" && typeof ev.value === "string") return navigate(ev, navSection("nav." + ev.value) || "home"); // the TV's tabs
        if (navSection(name)) return navigate(ev, navSection(name));
        if (typeof name === "string" && Object.hasOwn(EX_EVENTS, name)) {
          const v = ev && ev.value !== undefined ? ev.value : ev && ev.arg;
          const ex = exOf(EX_EVENTS[name](exState(state), typeof v === "boolean" ? v : String(v == null ? "all" : v)), exGenres());
          return { state: { ex: { ...ex, n: PAGE_N } } };
        }
        return {};
      }
    }
  } catch (e) {
    try { kino.log("screenEvent " + name + " failed: " + ((e && (e.code || e.message)) || e)); } catch { /* no log */ }
    return { state: { syncing: false } };
  }
}

/** Cheap status check: ready once catalog has at least one import completed. */
export async function setupStatus() {
  const st = status();
  // Kino holds every call to the plugin until this says ready (as MegaVideo's): ready once there is something to show, part 0 of
  // the catalog or the home file; the rest comes in behind the screen (a catalog being updated is still a catalog)
  if (st.usable || readHomeFile()) return { ready: true, label: st.ready ? "Catálogo al día" : st.label };
  const label = st.label || (st.importing ? "Importando catálogo…" : "Sin catálogo");
  const out = { ready: false, label };
  if (st.importing && st.progress != null) out.progress = st.progress;
  return out;
}

/** One bounded step (under 20 s) of catalog ingestion. */
export async function setupRun() {
  // the home file first: with it the screen opens at once and the catalog imports behind its rows
  if (!status().usable && !readHomeFile()) {
    try { if (!readIndex()?.home) await fetchIndexNow(); } catch { /* step() reads it */ }
    if (await ensureHomeFile()) return { done: true, progress: 1 };
  }
  let r;
  try { r = await step(); }
  catch (e) {
    throw kino.error("unavailable", "catalog step failed: " + ((e && (e.code || e.message)) || e));
  }
  return r.done || status().usable ? { done: true, progress: 1 } : { done: false, progress: r.progress, label: r.label };
}

export async function section() {
  const rows = await home();
  const hero = rows.flatMap(r => r.items ?? []).find(it => it.backdrop);
  return { rows, hero };
}

export async function settingsStatus() { return { indexStatus: status().label }; }
