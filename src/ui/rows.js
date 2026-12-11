// The rows under the Kawaii home: recent rails per kind. No Top 10 or mood tiles (kawaii genre system TBD).
import { snap } from "./shell.js";

const twin = (es, en, k = "text") => ({ [k]: es, [k + "En"]: en });
const slug = (id) => String(id).replace(/[^A-Za-z0-9_-]/g, "_");

/** Strip backdrop from items unless ALL of them have one (a rail is uniform: all wide or all poster). */
export const railItems = (items, wide = false) => {
  const all = wide && items.every((i) => i.backdrop);
  return items.map((i) => (all || !i.backdrop ? i : (({ backdrop, ...rest }) => rest)(i)));
};

/** A `titleRail` node from a data row `{ id, title, titleEn?, ref?, items }`. */
export function railNode(row, { wide = false } = {}) {
  const items = railItems(row.items, wide);
  const key = "rail-" + slug(row.id);
  const titleEn = row.titleEn || row.title;
  return { type: "titleRail", key, title: row.title, titleEn, ...(row.ref ? { ref: row.ref } : {}), items };
}

/** The rows of the home, in order: each data row with items. */
export function homeRows(data) {
  if (!data || !Array.isArray(data.rows)) return [];
  return data.rows.filter((r) => r.items && r.items.length > 0).map((r) => railNode(r));
}
