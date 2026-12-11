// Card and dress helpers for kawaii catalog data.
// Title records: t:<id> → data { kind, year, poster, backdrop?, genres?, overview?, ids? }
export const GET_BATCH = 500;

/** kino.catalog.get for any number of ids (at most GET_BATCH per call). */
export async function getAll(ids) {
  const out = [];
  for (let at = 0; at < ids.length; at += GET_BATCH) {
    out.push(...(await kino.catalog.get(ids.slice(at, at + GET_BATCH))));
  }
  return out;
}

/**
 * A Kino catalog card from a kawaii title record `m` (the `data` field of a "t:<id>" entry, plus `i` = id).
 * Series use ref "s:<id>:s1e1"; movies use ref "m:<id>".
 */
export function card(m) {
  const id = m.i || String(m.id || "");
  const isMovie = m.kind === "movie";
  const ref = isMovie ? `m:${id}` : `s:${id}:s1e1`;
  const c = { id: (isMovie ? "m:" : "s:") + id, ref, kind: m.kind || "series", title: m.title || "", year: m.year };
  if (m.poster) c.poster = m.poster;
  if (m.backdrop) c.backdrop = m.backdrop;
  return c;
}

/**
 * Fetches titles for each spec's ids, builds rows and slides.
 * @param {Array<{ id: string, title: string, titleEn?: string, ref?: string, ids: string[] }>} specs
 * @param {string[]} candidates  ids for slide candidates (need backdrop)
 * @returns {Promise<{ rows: HomeRow[], slides: any[], byId: Map<string, any> }>}
 */
export async function dress(specs, candidates = []) {
  const allIds = [...new Set([
    ...specs.flatMap((s) => (s.ids || []).map(String)),
    ...candidates.map(String),
  ])];
  const fetched = allIds.length ? await getAll(allIds.map((i) => "t:" + i)) : [];
  const byId = new Map();
  for (const it of fetched) {
    if (it && it.data && /^t:[^:]+$/.test(it.id)) byId.set(it.id.slice(2), { ...it.data, i: it.id.slice(2) });
  }
  const rows = specs
    .map((spec) => ({
      id: spec.id, title: spec.title || "", titleEn: spec.titleEn || spec.title || "", ref: spec.ref,
      items: (spec.ids || []).map((id) => byId.get(String(id))).filter(Boolean).map(card),
    }))
    .filter((r) => r.items.length > 0);
  const slides = candidates.map((id) => byId.get(String(id))).filter((m) => m && m.backdrop).slice(0, 8).map(card);
  return { rows, slides, byId };
}
