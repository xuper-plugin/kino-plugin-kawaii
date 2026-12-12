// Cards and rows for kawaii catalog data, shared by home(), browse(), search(), section() and the own screen.
// Title records: t:<id> → { title, data: { kind, year, poster, backdrop?, genres?, overview?, ids?, kp } }
import { getRecentS, getGenres } from "../catalog/sync.js";

const TMDB = "https://image.tmdb.org/t/p/";
/** Full TMDB URL for a relative path; absolute URLs pass unchanged. */
export function img(path, size) {
  if (!path) return undefined;
  return path.startsWith("http") ? path : TMDB + size + path;
}

/** Only title records ("t:<id>", no second colon): drops key pages and server records. */
export const isTitleRec = (r) => !!r && /^t:[^:]+$/.test(r.id);

/** A Kino card from a title record. */
export function card(record) {
  const d = record.data ?? {};
  const id = record.id.replace(/^t:/, "");
  return {
    id,
    ref: "s:" + id,
    title: record.title,
    kind: d.kind ?? "series",
    year: d.year ? Number(d.year) || d.year : undefined,
    poster: img(d.poster, "w342"),
    backdrop: img(d.backdrop, "w1280"),
    overview: d.overview || undefined,
    genres: d.genres?.length ? d.genres : undefined,
    ids: d.ids?.mal || d.ids?.anilist ? d.ids : undefined,
  };
}

/** A Kino card from a home-file card (the generator's: TMDB paths, `badge`). */
export function homeFileCard(c) {
  return {
    id: c.id,
    ref: "s:" + c.id,
    title: c.title,
    kind: c.kind === "movie" ? "movie" : "series",
    year: Number(c.year) || undefined,
    poster: img(c.poster, "w342"),
    backdrop: img(c.backdrop, "w1280"),
    overview: c.overview || undefined,
    genres: Array.isArray(c.genres) && c.genres.length ? c.genres : undefined,
    ...(c.badge ? { badges: [c.badge] } : {}),
  };
}

/** Cards for these title ids, in order (at most 500: one kino.catalog.get). */
export async function cards(ids) {
  if (!ids.length) return [];
  const recs = await kino.catalog.get(ids.map((id) => "t:" + id));
  return recs.filter(isTitleRec).map(card);
}

/** Genre rows of the home, in this order: [slug from the catalog summary, label]. */
export const GENRES = [
  ["accion", "Acción", "Action"], ["fantasia", "Fantasía", "Fantasy"], ["comedia", "Comedia", "Comedy"],
  ["isekai", "Isekai", "Isekai"], ["romance", "Romance", "Romance"], ["aventura", "Aventura", "Adventure"],
  ["shounen", "Shounen", "Shounen"], ["escolar", "Escolar", "School"], ["drama", "Drama", "Drama"],
  ["sobrenatural", "Sobrenatural", "Supernatural"], ["misterio", "Misterio", "Mystery"],
  ["ciencia-ficcion", "Ciencia ficción", "Sci-fi"], ["deportes", "Deportes", "Sports"],
  ["seinen", "Seinen", "Seinen"], ["psicologico", "Psicológico", "Psychological"],
];
const ROW_ITEMS = 20;

/** The home rows: recent titles, then one row per genre. */
export async function homeRows() {
  const rows = [];
  const recent = await cards(getRecentS().slice(0, ROW_ITEMS));
  if (recent.length) rows.push({ id: "browse.recent", title: "Recientes", titleEn: "Recent", ref: "browse:recent", items: recent });
  const genres = getGenres();
  for (const [slug, label, labelEn] of GENRES) {
    const items = await cards((genres[slug] ?? []).slice(0, ROW_ITEMS));
    if (items.length) rows.push({ id: "browse.genre." + slug, title: label, titleEn: labelEn, ref: "browse:genre:" + slug, items });
  }
  return rows;
}

/** The ids a browse ref lists, or null for an unknown ref. */
export function browseIds(ref) {
  if (ref === "browse:recent") return getRecentS();
  if (ref.startsWith("browse:genre:")) return getGenres()[ref.slice("browse:genre:".length)] ?? [];
  return null;
}
