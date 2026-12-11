// The Kawaii frame every catalog screen sits in: a floating pill "KAWAII ▾" on phone (immersive),
// a merged AppBar when degraded, a top text nav on TV. Calca Megavideo's Cine; accent: #FF5C9E.
import { caps } from "./caps.js";

const PILL_TOP = 8;
const PILL_H = 48;
const SEARCH_RIGHT = 56;
const TV_RIGHT = 96;
const SIZES = [16, 24, 32, 40, 48, 64, 80, 96, 120, 160, 200, 240, 320, 400, 480, 560, 640];
const SPACES = [0, 4, 8, 12, 16, 24, 32, 48];
/** The smallest size on Kino's scale that is at least `n` dp. */
export const snap = (n) => SIZES.find((x) => x >= n) || SIZES[SIZES.length - 1];
/** The smallest step on Kino's spacing scale that is at least `n` dp. */
export const sp = (n) => { const v = SPACES.find((x) => x >= n); return v === undefined ? SPACES[SPACES.length - 1] : v; };

/** The menu's destinations; `id` is the section (state.section) and the event is "nav." + id. */
export const SECTIONS = [
  { id: "home", label: "Inicio", labelEn: "Home" },
  { id: "kind.s", label: "Series", labelEn: "Series" },
];

const NAV_RE = /^nav\.(home|kind\.s)$/;
export const navSection = (name) => { const m = typeof name === "string" ? NAV_RE.exec(name) : null; return m ? m[1] : null; };
export const isSection = (id) => SECTIONS.some((s) => s.id === id);

const twin = (es, en, k = "labelText") => ({ [k]: es, [k + "En"]: en });
const mark = () => ({ type: "Text", key: "wordmark", style: "h5", bold: true, color: "primary", text: "KAWAII", textEn: "KAWAII" });
const iconButton = (key, icon, es, en, onPressed) => ({ type: "IconButton", key, icon, ...twin(es, en), ...twin(es, en, "tooltip"), onPressed });
const refreshButton = () => iconButton("refreshButton", "refresh", "Recargar", "Reload", "refreshCatalog");

function pill(top, left) {
  return { type: "Row", key: "menuPill", gap: 4, crossAxisAlignment: "center",
    padding: { top: 0, bottom: 0, start: 12, end: 8 }, h: PILL_H,
    radius: "full", background: "surface", onTap: "nav.menu", ...twin("Menú", "Menu", "tooltip"),
    positioned: { top, left },
    children: [mark(), { type: "Icon", key: "pillChevron", name: "expand_more" }] };
}

function searchHolder(top, right, SEARCH) {
  return { type: "Stack", key: "searchHolder", w: PILL_H, h: PILL_H, radius: "full", background: "surface",
    positioned: { top, right },
    children: [iconButton("searchButton", "search", "Buscar", "Search", SEARCH)] };
}

function tvNav(section) {
  const s = (id) => SECTIONS.find((x) => x.id === id) || { label: id, labelEn: id };
  const tab = (id) => ({ value: id, ...twin(s(id).label, s(id).labelEn, "label") });
  const tabs = SECTIONS.map((sec) => tab(sec.id));
  const value = tabs.some((t) => t.value === section) ? { value: section } : {};
  return { type: "Row", key: "tvNav", gap: 8, crossAxisAlignment: "center", children: [
    { ...mark(), key: "tvWordmark" },
    { type: "tabs", key: "tvTabs", flex: 1, divider: false, onChange: "nav", tabs, ...value },
    iconButton("nav-search", "search", "Buscar", "Search", { go: { searchScreen: true } }),
    refreshButton(),
  ] };
}

/**
 * The frame around `body` for [section].
 * `root` adds fields to the root Scaffold (timers, onBack).
 * `inset: false` lets the body run under the floating controls.
 */
export function shell(ctx, { section = "home", body, root = {}, inset = true, back = [], leading } = {}) {
  const c = caps(ctx);
  const tv = ctx && ctx.device === "tv";
  const nodes = Array.isArray(body) ? body : [body];
  const { insets } = c;
  const top = insets.top + PILL_TOP;
  const fill = { top: 0, left: 0, right: 0, bottom: 0 };
  const SEARCH = { go: { searchScreen: true } };

  if (c.immersive || (tv && !inset)) {
    const head = tv ? PILL_TOP + 56 : top + PILL_H + PILL_TOP;
    const content = inset
      ? [{ type: "Column", key: "kawaiiBody", positioned: fill, children: [
          { type: "Spacer", key: "kawaiiTop", h: snap(head) },
          { type: "Column", key: "kawaiiContent", flex: 1, padding: { start: sp(insets.left), end: sp(insets.right), bottom: sp(insets.bottom) }, children: nodes },
        ] }]
      : nodes;
    const floating = tv
      ? [{ ...tvNav(section), positioned: { top: PILL_TOP + insets.top, left: 48 + insets.left, right: TV_RIGHT + insets.right } }]
      : [pill(top, insets.left + 12), searchHolder(top, insets.right + SEARCH_RIGHT, SEARCH)];
    return { type: "Scaffold", ...(c.immersive ? { immersive: true } : {}), ...root,
      body: { type: "Stack", key: "kawaii", children: [...back, ...content, ...floating] } };
  }

  if (tv) {
    return { type: "Scaffold", ...root,
      body: { type: "Column", key: "kawaii", children: [tvNav(section), { type: "Column", key: "kawaiiContent", flex: 1, children: nodes }] } };
  }

  const appBar = { type: "AppBar", mergeWithKinoBar: true, dense: true, divider: false,
    leading: { type: "IconButton", key: "close", icon: "arrow_back", ...twin("Atrás", "Back"), onPressed: leading || root.onBack || { go: { close: true } } },
    title: mark(),
    actions: [refreshButton(), iconButton("searchButton", "search", "Buscar", "Search", SEARCH)] };
  return { type: "Scaffold", ...root, appBar, body: { type: "Column", key: "kawaii", children: nodes } };
}
