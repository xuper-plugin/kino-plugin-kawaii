// Kawaii home screen: a scroll of rails (skeleton while loading, retry banner on failure).
import { caps } from "./caps.js";
import { shell, snap, sp } from "./shell.js";
import { homeRows } from "./rows.js";

export const HOME_TICK = "homeTick";
export const HOME_RETRY = "homeRetry";
const LOAD_MS = 1000;

const gen = (state) => { const n = Math.trunc(Number(state && state.homeGen)); return Number.isFinite(n) && n > 0 ? n : 0; };
export const homeTickEvent = (state) => (gen(state) > 0 ? `${HOME_TICK}.${gen(state)}` : HOME_TICK);
export const isHomeTick = (name) => /^homeTick(\.\d+)?$/.test(String(name));
export const nextHomeGen = (state) => gen(state) + 1;
export const loadRoot = (state, waiting = false) =>
  (state && state.homeLoad) || waiting ? { every: { ms: LOAD_MS, event: homeTickEvent(state) } } : {};
export const sectionRoot = (state, section, waiting = false) =>
  ({ ...loadRoot(state, waiting), ...(section === "home" ? {} : { onBack: "nav.home" }) });

const railSkeleton = (n) => ({ type: "Column", key: "skel" + n, gap: 8, children: [
  { type: "Skeleton", key: `skelT${n}`, shape: "line", width: 120 },
  { type: "Row", key: `skelR${n}`, gap: 12, children: [1, 2, 3].map((i) => ({ type: "Skeleton", key: `sk${n}c${i}`, shape: "card", flex: 1 })) },
] });

/** The home screen for [ctx] from [data] (or null while loading). */
export function homeView(ctx, data, { section = "home" } = {}) {
  const c = caps(ctx);
  const state = (ctx && ctx.state) || {};
  const side = { top: 0, bottom: 0, start: sp(16 + c.insets.left), end: sp(16 + c.insets.right) };
  const failed = !data && state.homeFailed === true;
  const rows = data ? homeRows(data)
    : failed ? [{ type: "MaterialBanner", key: "loadFailed", role: "error",
        text: "No se pudo cargar el catálogo.", textEn: "Could not load the catalog.",
        action: { label: "Reintentar", labelEn: "Retry", onTap: HOME_RETRY } }]
    : [railSkeleton(1), railSkeleton(2)];
  const body = { type: "SingleChildScrollView", key: "home-scroll", flex: 1, children: [
    { type: "Spacer", key: "homeTop", h: snap(c.insets.top + 16) },
    { type: "Column", key: "homeRows", gap: 24, padding: side, crossAxisAlignment: "stretch", children: rows },
    { type: "Spacer", key: "homeEnd", h: snap(c.insets.bottom + 16) },
  ] };
  return shell(ctx, { section, body, root: sectionRoot(state, section, !data && !failed) });
}
