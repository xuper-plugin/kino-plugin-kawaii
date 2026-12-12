// The Explorar screen (as MegaVideo's): filters, their options, the match rules, the order and the tree. Pure: no `kino`
// (plugin.js reads the facets and the catalog and holds the results).
//
// Filter state (in the screen's state, `ex`): { k: "all" | "m" | "s", g: genre slug, y: year or decade, l: L | E | S,
// o: "new" | "year", n: how many results are shown }. "" is "any". Kawaii has no categories and every title is verified, so
// MegaVideo's Categoría and "Solo verificados" are left out; the summary carries no names, so there is no A-Z order.
// A facet is the catalog summary's [kind "m"|"s", genres[], year, language letters] of a title (src/catalog/sync.js getFacets).
import { nameOf } from "./genres.js";
import { shell } from "./ui/shell.js";
import { importingRows } from "./ui/home.js";

export const PAGE_N = 60; // results per page ("Más" adds this many)
export const EX_MAX = 500; // the most Kino draws and keeps in a grid (its MAX_LIST_ITEMS): the list never grows past it
export const DEFAULT = { k: "all", g: "", y: "", l: "", o: "new", n: PAGE_N };
export const YEARS_BACK = 8;
export const DECADES = ["2020s", "2010s", "2000s", "1990s", "older"];

const KINDS = ["all", "m", "s"];
const ORDERS = ["new", "year"];
export const decadeOf = (n) => (n >= 2020 ? "2020s" : n >= 2010 ? "2010s" : n >= 2000 ? "2000s" : n >= 1990 ? "1990s" : "older");
/** The single years offered (this year and the YEARS_BACK - 1 before it), newest first. */
export const recentYears = (now = Date.now()) => { const y = new Date(now).getFullYear(); return Array.from({ length: YEARS_BACK }, (_, i) => y - i); };
const yearNum = (y) => { const n = Math.trunc(Number(y)); return Number.isFinite(n) && n > 0 ? n : 0; };

/** A filter state read from whatever the screen state holds: every field valid, the rest the default. */
export function exOf(raw, genres = [], now = Date.now()) {
  const r = raw && typeof raw === "object" ? raw : {};
  const years = [...recentYears(now).map(String), ...DECADES];
  return {
    k: KINDS.includes(r.k) ? r.k : "all",
    g: typeof r.g === "string" && r.g && (genres.length === 0 || genres.includes(r.g)) ? r.g : "",
    y: years.includes(String(r.y)) ? String(r.y) : "",
    l: ["L", "E", "S"].includes(r.l) ? r.l : "",
    o: ORDERS.includes(r.o) ? r.o : "new",
    n: Math.max(PAGE_N, Math.min(EX_MAX, Math.trunc(Number(r.n)) || PAGE_N)),
  };
}

/** Does a facet ([kind, genres, year, langs]) pass the filters? */
export function matches(f, ex) {
  const [k, g, y, l] = Array.isArray(f) ? f : [];
  if (ex.k !== "all" && k !== ex.k) return false;
  if (ex.g && !(Array.isArray(g) && g.includes(ex.g))) return false;
  if (ex.y) {
    const n = yearNum(y);
    if (!n || (/^\d{4}$/.test(ex.y) ? n !== Number(ex.y) : decadeOf(n) !== ex.y)) return false;
  }
  if (ex.l && !(typeof l === "string" && l.includes(ex.l))) return false;
  return true;
}

/** The ids of the titles that pass, in the order: "new" the newest (highest id) first, "year" the newest year first. */
export function results(facets, ex) {
  const ids = Object.keys(facets || {}).filter((id) => matches(facets[id], ex));
  const byNew = (a, b) => (Number(b) || 0) - (Number(a) || 0);
  return ids.sort(ex.o === "year" ? (a, b) => yearNum(facets[b][2]) - yearNum(facets[a][2]) || byNew(a, b) : byNew);
}

/** What each filter event does to the state (`v` is the picked value, "all" for any). */
export const EX_EVENTS = {
  exKind: (ex, v) => ({ ...ex, k: v }), exGenre: (ex, v) => ({ ...ex, g: v === "all" ? "" : v }),
  exYear: (ex, v) => ({ ...ex, y: v === "all" ? "" : v }), exLang: (ex, v) => ({ ...ex, l: v === "all" ? "" : v }),
  exOrder: (ex, v) => ({ ...ex, o: v }), exClear: (ex) => ({ ...DEFAULT, o: ex.o }),
};

// ---- the tree ----

const TX = {
  title: ["Explorar", "Explore"],
  kind: ["Tipo", "Type"], all: ["Todo", "All"], movies: ["Películas", "Movies"], series: ["Series", "Series"],
  genre: ["Género", "Genre"], year: ["Año", "Year"], lang: ["Idioma", "Language"],
  order: ["Orden", "Order"], clear: ["Limpiar filtros", "Clear filters"],
  newest: ["Más nuevos", "Newest"], byYear: ["Año", "Year"], older: ["Anteriores", "Older"],
  L: ["Latino", "Latin American"], E: ["Castellano", "Castilian"], S: ["Subtitulado", "Subtitled"],
  back: ["Atrás", "Back"],
  empty: ["Ningún título con estos filtros.", "No title matches these filters."], loading: ["Buscando…", "Searching…"],
};
const T = (k) => ({ text: TX[k][0], textEn: TX[k][1] });
const L = (k, n = "labelText") => ({ [n]: TX[k][0], [n + "En"]: TX[k][1] });
const opt = (value, k, label) => ({ value, label: label || TX[k][0], labelEn: label || TX[k][1] });
const named = (slug) => ({ value: slug, label: nameOf(slug, true), labelEn: nameOf(slug, false) });
export const countText = (n, es) => (n > EX_MAX ? (es ? `más de ${EX_MAX} títulos` : `${EX_MAX}+ titles`) : es ? `${n} ${n === 1 ? "título" : "títulos"}` : `${n} ${n === 1 ? "title" : "titles"}`);

/**
 * The Explorar page. `ex`: the filters; `genres`: slugs for the Género list; `items`: the cards shown (null while the results
 * are loading); `total`: how many titles pass. With a screen context `ctx` the page sits in the Kawaii shell, else it has a bar
 * of its own.
 */
export function exploreTree({ ex, genres, items, total, now = Date.now(), ctx }) {
  const dd = (key, label, options, value) => ({ type: "DropdownButton", key, ...L(label), options: [opt("all", "all"), ...options], value: value || "all", onChanged: key, flex: 1 });
  const years = [...recentYears(now).map((y) => opt(String(y), "", String(y))), ...DECADES.map((d) => (d === "older" ? opt(d, "older") : opt(d, "", d)))];
  const filters = {
    type: "Column", key: "exFilters", padding: { compact: 8, expanded: 16 }, gap: 8, children: [
      { type: "Chips", key: "exKind", options: [opt("all", "all"), opt("m", "movies"), opt("s", "series")], value: ex.k, onChanged: "exKind" },
      { type: "Row", key: "exRow1", gap: 8, children: [
        dd("exGenre", "genre", genres.map(named), ex.g),
        dd("exYear", "year", years, ex.y),
      ] },
      { type: "Row", key: "exRow2", gap: 8, children: [
        { type: "DropdownButton", key: "exLang", ...L("lang"), options: [opt("all", "all"), opt("L", "L"), opt("E", "E"), opt("S", "S")], value: ex.l || "all", onChanged: "exLang", flex: 1 },
        { type: "DropdownButton", key: "exOrder", ...L("order"), options: [opt("new", "newest"), opt("year", "byYear")], value: ex.o, onChanged: "exOrder", flex: 1 },
      ] },
      { type: "Row", key: "exRow4", gap: 8, crossAxisAlignment: "center", children: [
        { type: "Text", key: "exCount", style: "label", text: items ? countText(total, true) : TX.loading[0], textEn: items ? countText(total, false) : TX.loading[1], flex: 1 },
        { type: "TextButton", key: "exClear", ...L("clear"), onPressed: "exClear" },
      ] },
    ],
  };
  const shown = items ? items.slice(0, ex.n) : [];
  const body = !items ? { type: "Column", key: "exWait", mainAxisAlignment: "center", children: [{ type: "Text", key: "exWaitText", ...T("loading"), color: "muted" }], flex: 1 }
    : shown.length === 0 ? { type: "Text", key: "exNone", ...T("empty"), color: "muted", padding: 16 }
      : { type: "titleGrid", key: "exGrid", items: shown, flex: 1, onEndReached: { event: "exMore" }, done: shown.length >= Math.min(total, EX_MAX) };
  const every = items ? [] : [{ ms: 1000, event: "exLoad" }];
  if (ctx) return shell(ctx, { section: "explore", body: [...importingRows(ctx.state), filters, body], root: every.length ? { every } : {}, leading: "back" });
  return {
    type: "Scaffold",
    appBar: { type: "AppBar", mergeWithKinoBar: true, dense: true, divider: false,
      leading: { type: "IconButton", key: "exBack", icon: "arrow_back", ...L("back", "labelText"), onPressed: "back" },
      title: { type: "Text", key: "exTitle", style: "h4", maxLines: 1, ...T("title") } },
    body: { type: "Column", key: "exPage", children: [filters, body] },
    ...(items ? {} : { every: [{ ms: 1000, event: "exLoad" }] }),
  };
}
