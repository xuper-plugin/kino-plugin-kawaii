// Kawaii catalog model -> kino.catalog records. Pure: no kino.*, no Node APIs.
//
//   t:<id>       title: searchable title+sort, data { kind, year, poster, backdrop?, genres?, overview?, ids?, kp }
//   t:<id>:k<j>  page j of the episode-key list (data { e: "s1e1,s1e2,..." })
//   e:<id>:<ref> episode servers (data: [{server, lang, url}])
//
// Every record's JSON.stringify stays under LIMIT bytes. Large optional fields are stripped in order
// (backdrop -> overview -> genres -> ids) until it fits.

const LIMIT = 3900;
const KEY_LEN = 3000; // max joined-key bytes per chunk (matches megavideo pattern)
const MAX_TITLE = 300;

function utf8Len(s) {
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c < 0xdc00) { n += 4; i++; }
    else n += 3;
  }
  return n;
}

const cut = (s, n) => String(s ?? "").slice(0, n).replace(/[\uD800-\uDBFF]$/, "");

/** Split keys into pages whose joined length stays under KEY_LEN. */
function chunkKeys(keys) {
  const out = [];
  let cur = [], len = 0;
  for (const k of keys) {
    const add = (cur.length ? 1 : 0) + k.length;
    if (len + add > KEY_LEN && cur.length) { out.push(cur); cur = []; len = 0; }
    len += (cur.length ? 1 : 0) + k.length;
    cur.push(k);
  }
  if (cur.length) out.push(cur);
  return out;
}

const sortOf = (id) => { const n = Math.trunc(Number(id)); return Number.isSafeInteger(n) ? n : 0; };

/** Record principal del título. key: "t:<id>". Searchable: title + sort = anime title. */
export function titleRecord(anime) {
  const id = String(anime.id);
  const title = cut(anime.title ?? "", MAX_TITLE);
  const sort = sortOf(id);
  const keys = Array.isArray(anime.episodeKeys) ? anime.episodeKeys : [];
  const kp = chunkKeys(keys).length;
  const data = {
    kind: anime.kind ?? "series",
    year: anime.year,
    poster: anime.poster ?? "",
    backdrop: anime.backdrop,
    genres: Array.isArray(anime.genres) ? anime.genres.slice(0, 5) : [],
    overview: cut(anime.overview ?? "", 2000),
    ids: anime.ids ?? {},
    kp,
  };
  const rec = () => ({ id: `t:${id}`, title, sort, data });
  const fits = () => utf8Len(JSON.stringify(rec())) <= LIMIT;
  if (!fits()) delete data.backdrop;
  if (!fits()) data.overview = cut(data.overview, 500);
  if (!fits()) data.overview = cut(data.overview, 200);
  if (!fits()) delete data.overview;
  if (!fits()) delete data.genres;
  if (!fits()) delete data.ids;
  return rec();
}

/** Chunks de episodeKeys. key: "t:<id>:k<j>". */
export function episodeKeyRecords(anime) {
  const id = String(anime.id);
  const sort = sortOf(id);
  const keys = Array.isArray(anime.episodeKeys) ? anime.episodeKeys : [];
  return chunkKeys(keys).map((chunk, j) => ({
    id: `t:${id}:k${j}`,
    title: "",
    sort,
    data: { e: chunk.join(",") },
  }));
}

/** Record de servidores para un episodio. key: "e:<animeId>:<epRef>". */
export function episodeServerRecord(animeId, epRef, embedUrls) {
  const id = String(animeId);
  const valid = (Array.isArray(embedUrls) ? embedUrls : []).filter((x) => x && x.url);
  // prioritize es > lat > anything else for trimming
  const rank = (x) => (x.lang === "es" ? 0 : x.lang === "lat" ? 1 : 2);
  const sorted = [...valid].sort((a, b) => rank(a) - rank(b));
  let urls = sorted;
  // trim from the tail (lowest priority) until it fits; keep at least 1 if it fits alone
  const sizeOf = (u) => utf8Len(JSON.stringify({ id: `e:${id}:${epRef}`, title: "", sort: sortOf(id), data: { items: u } }));
  while (urls.length > 1 && sizeOf(urls) > LIMIT) {
    urls = urls.slice(0, urls.length - 1);
  }
  return { id: `e:${id}:${epRef}`, title: "", sort: sortOf(id), data: { items: urls } };
}

/** Todos los records para un anime: title + key pages + episode server records. */
export function animeRecords(anime) {
  const records = [titleRecord(anime), ...episodeKeyRecords(anime)];
  const eps = anime.episodes ?? {};
  for (const [ref, ep] of Object.entries(eps)) {
    if (ep && Array.isArray(ep.embedUrls) && ep.embedUrls.length > 0) {
      records.push(episodeServerRecord(anime.id, ref, ep.embedUrls));
    }
  }
  return records;
}

/** Separa records en batches de máx batchSize para upsert. */
export function batchRecords(records, batchSize = 500) {
  const out = [];
  for (let i = 0; i < records.length; i += batchSize) out.push(records.slice(i, i + batchSize));
  return out;
}
