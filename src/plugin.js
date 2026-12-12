// Entry de Kawaii: catálogo offline (kino.catalog) + servidores embed resueltos por el resolutor de xuper.
import { step, status, getCatalogKey, markRefreshDue } from "./catalog/sync.js";
import { readHome, loadHome, homeStale } from "./data/home.js";
import { img, isTitleRec, card, cards, homeRows, browseIds } from "./data/rows.js";
import { homeView } from "./ui/home.js";

const PAGE = 20;

/** The anime id of any kawaii ref: "s:<id>", "s:<id>:s1e5", "s:<id>:s1e5:alt2". */
const animeIdOf = (ref) => String(ref).split(":")[1] ?? "";

export async function home() {
  if (!status().usable) return [];
  return homeRows();
}

export async function browse(ref, cursor) {
  const offset = cursor ? parseInt(cursor, 10) || 0 : 0;
  const ids = browseIds(ref) ?? [];
  const items = await cards(ids.slice(offset, offset + PAGE));
  return { items, next: offset + PAGE < ids.length ? String(offset + PAGE) : undefined };
}

export async function search(query) {
  if (!status().usable) return [];
  const offset = query.cursor ? parseInt(query.cursor, 10) || 0 : 0;
  const { items } = await kino.catalog.search({ q: query.q, limit: 50, offset });
  return items.filter(isTitleRec).map(card);
}

export async function details(ref) {
  const [rec] = await kino.catalog.get(["t:" + animeIdOf(ref)]);
  if (!rec) return null;
  const d = rec.data ?? {};
  return {
    title: rec.title,
    poster: img(d.poster, "w500"),
    backdrop: img(d.backdrop, "w1280"),
    genres: d.genres?.length ? d.genres : undefined,
    year: d.year ? Number(d.year) || d.year : undefined,
    ids: d.ids?.mal || d.ids?.anilist ? d.ids : undefined,
    overview: d.overview || undefined,
  };
}

/** Kino reads the seasons from the episodes themselves, so no `seasons` list. */
export async function episodes(ref) {
  const animeId = animeIdOf(ref);
  const [title] = await kino.catalog.get(["t:" + animeId]);
  if (!title) return { episodes: [] };
  const kp = title.data?.kp ?? 0;
  const pageRecs = kp ? await kino.catalog.get(Array.from({ length: kp }, (_, j) => `t:${animeId}:k${j}`)) : [];
  const eps = pageRecs
    .flatMap((r) => (r.data?.e ? r.data.e.split(",") : []))
    .map((epRef) => {
      const m = /^s(\d+)e(\d+)$/.exec(epRef);
      return m ? { season: +m[1], number: +m[2], ref: `s:${animeId}:${epRef}` } : null;
    })
    .filter(Boolean);
  eps.sort((a, b) => a.season - b.season || a.number - b.number);
  return { episodes: eps };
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

/** The episode's servers, best language first (es > lat > sub > rest), stable within a language. */
async function serversOf(animeId, epRef) {
  const [rec] = await kino.catalog.get([`e:${animeId}:${epRef}`]);
  const d = rec?.data;
  const list = Array.isArray(d) ? d : Array.isArray(d?.items) ? d.items : [];
  const rank = (s) => (s.lang === "es" ? 0 : s.lang === "lat" ? 1 : s.lang === "sub" ? 2 : 3);
  return list.filter((s) => s && typeof s.url === "string").sort((a, b) => rank(a) - rank(b));
}

const LANGS = { es: "Español", lat: "Latino", sub: "Subtitulado" };
/** "Server · Latino"; the published catalog also carries numeric lang codes, which say nothing to the person. */
const labelOf = (s) => [s.server || "Servidor", LANGS[s.lang]].filter(Boolean).join(" · ").slice(0, 48);
const RESOLVE_BUDGET_MS = 14_000; // resolve has 20 s; leave room for Kino's own checks

/** The resolver plugin's first stream for an embed page as a KinoStream, or null (no stream, or no resolver). */
async function viaResolver(embed) {
  let res;
  try { res = await kino.plugins.call("resolver", "resolve", { url: embed }); } catch (e) {
    if (e && e.code === "provider_missing") throw e;
    return null;
  }
  const s = (Array.isArray(res?.streams) ? res.streams : []).find((x) => x && x.url);
  if (!s) return null;
  const headers = {};
  if (s.referer) headers.Referer = s.referer;
  for (const h of Array.isArray(s.headers) ? s.headers : []) if (h && h.name) headers[h.name] = String(h.value);
  return { url: s.url, ...(Object.keys(headers).length ? { headers } : {}) };
}

export async function resolve(ref) {
  const { animeId, epRef, alt } = parseRef(ref);
  if (!epRef) throw kino.error("not_found", "not an episode ref");
  const servers = await serversOf(animeId, epRef);
  if (!servers.length) throw kino.error("not_found", `no servers for ${epRef}`);
  const t0 = Date.now();

  // A lazy copy (":alt<n>", n = server index + 1): just that server.
  if (alt) {
    const s = servers[alt - 1];
    if (!s) throw kino.error("not_found", "no such server");
    let st = null;
    try { st = await viaResolver(s.url); } catch { return { embed: s.url, label: labelOf(s) }; }
    if (!st) throw kino.error("unavailable", "server gave no stream");
    return { ...st, label: labelOf(s), expiresInSeconds: 3600 };
  }

  // Same language as the best server only: Kino switches copies on its own, so a dub must never be an alternative.
  const lang = servers[0].lang;
  const same = servers.map((s, i) => ({ s, i })).filter((x) => x.s.lang === lang);
  for (const { s, i } of same) {
    if (Date.now() - t0 > RESOLVE_BUDGET_MS) break;
    let st;
    try { st = await viaResolver(s.url); } catch {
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

  // Catalog is usable (at least part 0 imported). A copy read mid-import is re-read once more parts are in.
  const v = st.ready ? "ready" : String(st.progress);
  let data = readHome();
  if (homeStale(v)) {
    try { data = await loadHome(v); } catch { /* catalog might be empty */ }
  }
  // If no rows yet (catalog importing but content not ready), show progress
  if (!data || !data.rows || !data.rows.length) return progressView(st, timer);
  const tree = homeView(c, data);
  // The sync timer only while the import runs: a ready catalog has nothing to tick for.
  if (st.ready || !tree || typeof tree !== "object") return tree;
  const std = tree.every ? (Array.isArray(tree.every) ? tree.every : [tree.every]) : [];
  return { ...tree, every: [...std, timer] };
}

export async function screenEvent(ev) {
  // normalize event name: Kino uses `name` or `event`; tests may use `type`
  const name = ev && (ev.name != null ? ev.name : ev.event != null ? ev.event : ev.type);
  try {
    switch (name) {
      case "syncTick": {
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

export async function settingsStatus() { return { indexStatus: status().label }; }
