// TMDB through Kino's own door `kino.tmdb(path, params)` (Kino 0.9.53+, Kino's key and cache), as Oleada's: the logo a hero
// draws, the TMDB id a series page is pinned by (Kino adds its logo and cast) and each episode's still and name. Never a
// requirement: with no door, no key or no clear match, everything stays as the catalog gives it. Each anime's answer (its TMDB
// id, or none; its logo, or none) is asked once and kept in storage.
const IMG = "https://image.tmdb.org/t/p";
const LANG = "es-MX";
const KEY = "kawaii:tmdb";
const MAX = 3000; // anime remembered
const MIN_LEFT_MS = 500; // less than this before the caller's deadline: TMDB is skipped

const isObj = (o) => o !== null && typeof o === "object" && !Array.isArray(o);
const text = (v) => (typeof v === "string" ? v : "");
const plain = (t) => String(t).toLowerCase().normalize("NFD").replace(/\p{Mn}+/gu, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const imageUrl = (p, size) => (typeof p === "string" && p.startsWith("/") ? `${IMG}/${size}${p}` : "");
const yearOf = (r) => Number(text(r.first_air_date || r.release_date).slice(0, 4)) || 0;

/**
 * The TMDB id a /search answer clearly means by [title] (0 = none: a wrong id would paint another anime). Exactly one result
 * named (or originally named) the title; else, with a [year], exactly one ANIMATION result of that year (the catalog's names
 * are romaji, TMDB's Spanish or Japanese, so names rarely match).
 */
export function pickTitle(body, title, year, kind) {
  if (!isObj(body) || !Array.isArray(body.results)) return 0;
  const hits = body.results.filter((r) => isObj(r) && Number(r.id) > 0).slice(0, 10);
  const want = plain(title);
  const name = kind === "movie" ? "title" : "name", orig = kind === "movie" ? "original_title" : "original_name";
  let exact = hits.filter((r) => [plain(text(r[name])), plain(text(r[orig]))].includes(want));
  if (exact.length > 1 && year) exact = exact.filter((r) => yearOf(r) === year);
  if (want && exact.length === 1) return Number(exact[0].id);
  if (!year) return 0;
  const sameYear = hits.filter((r) => yearOf(r) === year && Array.isArray(r.genre_ids) && r.genre_ids.includes(16));
  return sameYear.length === 1 ? Number(sameYear[0].id) : 0;
}

let memo = /** @type {Record<string, { t: number, l?: string }> | null} */ (null);
const load = () => {
  if (memo) return memo;
  try { const o = JSON.parse(kino.storage.get(KEY) || "{}"); memo = isObj(o) ? o : {}; } catch { memo = {}; }
  return memo;
};
const save = () => {
  const m = load(), keys = Object.keys(m);
  for (const k of keys.slice(0, Math.max(0, keys.length - MAX))) delete m[k];
  try { kino.storage.set(KEY, JSON.stringify(m)); } catch { /* storage full: kept in memory */ }
};
/** Forgets the copy in memory (tests). */
export const resetTmdbCache = () => { memo = null; };

/** One TMDB read, or null (no door, no key, a slip, or too little time left before [deadline]). */
const log = (m) => { try { kino.log(m); } catch { /* no log */ } };
async function read(path, params, deadline) {
  if (typeof kino.tmdb !== "function") { log("tmdb: this Kino has no kino.tmdb"); return null; }
  if (typeof deadline === "number" && deadline - Date.now() < MIN_LEFT_MS) return null;
  const t0 = Date.now();
  try {
    const body = await kino.tmdb(path, params);
    log(`tmdb: ${path} ok after ${Date.now() - t0} ms`);
    return isObj(body) ? body : null;
  } catch (e) {
    log(`tmdb: ${path} -> ${(e && (e.code || e.message)) || e} after ${Date.now() - t0} ms`);
    return null;
  }
}

/** The TMDB id of an anime ({ id, title, year, kind }), 0 when TMDB names none clearly (or could not be asked). */
export async function tmdbIdOf({ id, title, year, kind }, deadline) {
  const m = load(), k = String(id);
  if (m[k]) return m[k].t;
  if (!title) return 0;
  const movie = kind === "movie";
  const y = Number(year) || 0;
  const body = await read(movie ? "/search/movie" : "/search/tv",
    { query: String(title).trim(), language: LANG, ...(y ? { [movie ? "year" : "first_air_date_year"]: y } : {}) }, deadline);
  if (body === null) return 0; // not asked: the next call tries again
  m[k] = { t: pickTitle(body, title, y, kind) };
  save();
  return m[k].t;
}

/** The anime's TMDB logo url ("" when it has none, no TMDB id, or TMDB could not be asked): Spanish, else English, else none. */
export async function logoOf(card, deadline) {
  const tmdb = await tmdbIdOf(card, deadline);
  if (!tmdb) return "";
  const m = load(), k = String(card.id);
  if (typeof m[k].l === "string") return m[k].l ? `${IMG}/w500${m[k].l}` : "";
  const body = await read(`/${card.kind === "movie" ? "movie" : "tv"}/${tmdb}/images`, { include_image_language: "es,en,null" }, deadline);
  if (body === null) return "";
  const list = (Array.isArray(body.logos) ? body.logos : []).filter((l) => isObj(l) && typeof l.file_path === "string" && l.file_path.startsWith("/"));
  let pick = "";
  for (const lang of ["es", "en", null]) {
    const of = list.filter((l) => (lang === null ? !l.iso_639_1 : l.iso_639_1 === lang));
    const p = of.find((l) => /\.png$/i.test(l.file_path)) || of[0];
    if (p) { pick = p.file_path; break; }
  }
  m[k].l = pick;
  save();
  return pick ? `${IMG}/w500${pick}` : "";
}

/** Whether a TMDB episode name only numbers it ("Episodio 3", "Episode 3", "Capítulo 3"): no better than Kino's own. */
const generic = (s) => !s || /^\s*(episodio|episode|cap[ií]tulo|chapter)\s+\d+\s*$/i.test(s);

/** A TMDB season's episodes `[{ number, still, title, overview }]`, or null (not asked, or no answer). */
export async function seasonEpisodes(tmdbId, season, deadline) {
  const body = await read(`/tv/${tmdbId}/season/${season}`, { language: LANG }, deadline);
  if (body === null || !Array.isArray(body.episodes)) return null;
  return body.episodes.filter(isObj).map((e) => ({
    number: Number(e.episode_number) || 0,
    still: imageUrl(e.still_path, "w300"),
    title: generic(text(e.name)) ? "" : text(e.name),
    overview: text(e.overview).trim(),
  }));
}
