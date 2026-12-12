// The Kawaii sections (as MegaVideo's): Películas / Series are the home's hero and rows over the titles of that kind, with their
// own Top 10 (the most watched), Nuevos capítulos and genre rows from the home file; Seguir viendo is a grid. Pure views of
// HomeData (src/data/home.js loads it by an event); `sectionTree` keeps the last tree of each section.
import { caps } from "./caps.js";
import { shell, sp } from "./shell.js";
import { homeView, sectionRoot, importingRows } from "./home.js";
import { tvHomeView } from "./tv.js";

export const MIN_ROW = 3; // a filtered row with fewer titles is left out (the history and the curated rows may be shorter)
const KIND = { "kind.m": ["m", "movie"], "kind.s": ["s", "series"] };
const twin = (es, en, k = "text") => ({ [k]: es, [k + "En"]: en });

/** The rows of the data whose id is `prefix` + something, each renamed to `as` + the tail (`sec.m.genre.accion` -> `genre.accion`). */
const tails = (data, prefix, as) => data.rows.filter((r) => r.id.startsWith(prefix) && r.items.length).map((r) => ({ ...r, id: as + r.id.slice(prefix.length) }));

/**
 * What a section draws, in the shape of the home's data. A kind keeps the home's rows of that kind (rows with fewer than
 * MIN_ROW left go; the history and the curated rows need one), takes its own Top 10 (`sec.<k>.trend`, read by the hero) and
 * Nuevos capítulos (`sec.<k>.new`, in place of the home's), and its own genre rows when the home file has them (else the
 * home's genre rows, filtered). `null` while there is no data, or for a key that is no section.
 */
export function sectionData(data, key) {
  if (!data || !Array.isArray(data.rows)) return null;
  if (key === "home") return data;
  const k = KIND[key];
  if (!k) return null;
  const own = (id) => data.rows.find((r) => r.id === id && r.items.length);
  const genres = tails(data, `sec.${k[0]}.genre.`, "genre.");
  const news = own(`sec.${k[0]}.new`);
  const kept = data.rows
    .filter((r) => !r.id.startsWith("sec.") && !(genres.length && r.id.startsWith("cat.")) && !(news && r.id === "home.4"))
    .map((r) => ({ ...r, was: r.items.length, items: r.items.filter((c) => c.kind === k[1]) }))
    .filter((r) => r.items.length > 0 && (r.items.length === r.was || r.items.length >= (/^(seen|home[.])/.test(r.id) ? 1 : MIN_ROW)))
    .map(({ was, ...r }) => r);
  const trend = own(`sec.${k[0]}.trend`);
  const rows = [...(trend ? [trend] : []), ...(news ? [{ ...news, id: "home.4" }] : []), ...kept, ...genres];
  const fresh = data.fresh.filter((c) => c.kind === k[1]);
  return { ...data, rows, fresh: fresh.length ? fresh : (news ? news.items : []).filter((c) => c.backdrop) };
}

const emptyView = (ctx, section) => shell(ctx, { section, root: sectionRoot(ctx && ctx.state, section), body: { type: "Column", key: "sectionEmpty", flex: 1, mainAxisAlignment: "center", crossAxisAlignment: "center", padding: 24, gap: 8, children: [
  { type: "Text", key: "sectionEmptyText", style: "h5", textAlign: "center", ...twin("Todavía no hay títulos aquí.", "No titles here yet.") },
  { type: "Text", key: "sectionEmptyHint", style: "caption", color: "muted", textAlign: "center", ...twin("Vuelve cuando termine de importarse el catálogo.", "Come back when the catalog has finished importing.") }] } });

/** The screen of a kind section ("kind.m", "kind.s") from [data]; the loading view while there is none. */
export function sectionView(ctx, data, key) {
  const d = sectionData(data, key);
  const kind = KIND[key] ? KIND[key][0] : undefined;
  const view = ctx && ctx.device === "tv" ? tvHomeView : homeView;
  if (data && d && !d.rows.length && !d.fresh.length) return emptyView(ctx, key);
  return view(ctx, d, { section: key, kind });
}

/** Seguir viendo: the history as a grid (a series' card says its episode). */
export function seenView(ctx, data) {
  const c = caps(ctx);
  const state = (ctx && ctx.state) || {};
  const row = data && Array.isArray(data.rows) ? data.rows.find((r) => r.id === "sec.seen") || data.rows.find((r) => r.id === "seen") : null;
  const items = row ? row.items : [];
  const tv = ctx && ctx.device === "tv";
  const heading = { type: "Text", key: "seenTitle", style: "h4", bold: true, ...twin("Seguir viendo", "Continue watching") };
  const side = { top: 0, bottom: 0, start: sp(16 + c.insets.left), end: sp(16 + c.insets.right) };
  const content = !data ? [{ type: "Skeleton", key: "seenSkeleton", shape: "block", height: 160 }]
    : !items.length ? [{ type: "Text", key: "seenEmpty", color: "muted", ...twin("Aún no has visto nada. Lo que reproduzcas aparece aquí.", "You have not watched anything yet. What you play shows up here.") }]
      : [{ type: "titleGrid", key: "seenGrid", items, columns: tv ? 6 : 3, flex: 1, done: true }];
  const body = { type: "Column", key: "seenPage", flex: 1, gap: 12, padding: side, children: [...importingRows(state), heading, ...content] };
  return shell(ctx, { section: "seen", body, root: sectionRoot(state, "seen", !data && state.homeFailed !== true) });
}

// ---- the tree cache ----

const CACHE_MAX = 24;
const cache = new Map();
/** What the tree of [data] depends on: the load (at), the home file (sha) and the history (seenAt). */
export const dataVersion = (data) => (data ? JSON.stringify([data.at, data.sha, data.seenAt]) : "none");
const cacheKey = (ctx, section, data) => JSON.stringify([section, (ctx && ctx.device) || "phone", caps(ctx), dataVersion(data)]);
/** Forgets the kept trees (tests start clean). */
export const clearTreeCache = () => cache.clear();

/**
 * The tree of [section] ("home", "kind.m", "kind.s", "seen") for [ctx] from [data], kept per (section, device, caps, data
 * version): a revisit with the same data is the same object. A tree that depends on the state (the load timer, the import
 * line, no data yet) is built each time.
 */
export function sectionTree(ctx, data, section) {
  if (section !== "home" && section !== "seen" && !KIND[section]) section = "home";
  const build = () => (section === "home" ? ((ctx && ctx.device) === "tv" ? tvHomeView(ctx, data) : homeView(ctx, data))
    : section === "seen" ? seenView(ctx, data) : sectionView(ctx, data, section));
  const state = (ctx && ctx.state) || {};
  if (!data || state.homeLoad || state.importing || state.updating || state.homeFailed) return build();
  const key = cacheKey(ctx, section, data);
  const hit = cache.get(key);
  if (hit) return hit;
  const tree = build();
  cache.set(key, tree);
  if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
  return tree;
}
