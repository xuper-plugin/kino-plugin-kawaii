// The history ("Seguir viendo", as MegaVideo's): what the person played, newest first, one entry per title with its last episode.
const KEY = "kawaii:seen";
export const SEEN_MAX = 40;

/** The history, newest first: [{ id, kind: "m"|"s", s?, e?, at }]. */
export function seenList() {
  try {
    const l = JSON.parse(kino.storage.get(KEY) || "[]");
    return Array.isArray(l) ? l.filter((x) => x && typeof x.id === "string") : [];
  } catch { return []; }
}

/** A play that gave a stream (or a page for the resolver): the title goes first, with the episode that played. */
export function noteSeen({ id, kind, season, number }) {
  try {
    const s = Number(season), e = Number(number);
    const entry = { id: String(id), kind: kind === "m" ? "m" : "s", ...(Number.isFinite(s) && Number.isFinite(e) ? { s, e } : {}), at: Date.now() };
    kino.storage.set(KEY, JSON.stringify([entry, ...seenList().filter((x) => x.id !== entry.id)].slice(0, SEEN_MAX)));
  } catch { /* storage refused: the row just misses it */ }
}

/** "T1 · E7" of an entry, or "" (Kawaii's catalog is Spanish: the Spanish letter). */
export const seenBadge = (x) => (x.s != null && x.e != null ? `T${x.s} · E${x.e}` : "");

/** When the history last changed (0 when empty): what the home data was read with. */
export const seenAt = () => { const l = seenList(); return l.length ? Number(l[0].at) || 0 : 0; };
