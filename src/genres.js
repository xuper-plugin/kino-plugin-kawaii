// Genre names for the slugs the catalog uses (src/data/rows.js GENRES), in Spanish and English. Pure: no `kino`.
import { GENRES } from "./data/rows.js";

const NAMES = Object.fromEntries(GENRES.map(([slug, es, en]) => [slug, [es, en]]));

/** The name of genre [slug] in the app's language; an unknown slug reads as its words ("artes-marciales" → "Artes marciales"). */
export function nameOf(slug, es = true) {
  const n = NAMES[slug];
  if (n) return n[es ? 0 : 1];
  const s = String(slug || "").replace(/-/g, " ");
  return s.charAt(0).toUpperCase() + s.slice(1);
}
