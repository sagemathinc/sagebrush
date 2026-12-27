// Light, dark, or as the system is: one setting for the whole site (localStorage "sagebrush-theme", the notebook page's
// from the start: web/index.html), chosen in Settings (web/agents/page/settings.ts) or at the notebook page's foot. The
// choice is `data-theme` on <html>, none for the system's; `themed` there says that the page has both looks (the Agents
// page's classic form hasn't, and stays light). A choice made in another tab, or in the page around a frame, is followed
// at once (the browser's storage event).
export type Theme = "light" | "dark" | "system";
export const THEME_KEY = "sagebrush-theme";
const root = () => document.documentElement;
const system = () => matchMedia("(prefers-color-scheme: dark)");

let unsaved: Theme | undefined;
export function theme(): Theme {
  if (unsaved) return unsaved;
  try {
    const t = localStorage.getItem(THEME_KEY);
    return t === "light" || t === "dark" ? t : "system";
  } catch { return (root().dataset.theme as Theme) || "system"; }
}
/** What's shown: a page that has no dark look is light. */
export const isDark = (): boolean => root().classList.contains("themed") && (root().dataset.theme ? root().dataset.theme === "dark" : system().matches);

const told = new Set<() => void>();
function show(t: Theme) {
  if (t === "system") delete root().dataset.theme; else root().dataset.theme = t;
  for (const f of told) f();
}
export function setTheme(t: Theme) {
  try { localStorage.setItem(THEME_KEY, t); unsaved = undefined; }
  catch { unsaved = t; }
  show(t);
}

let following = false;
/** This page has both looks: the one chosen, now and as it changes. */
export function followTheme() {
  root().classList.add("themed");
  show(theme());
  if (following) return;
  following = true;
  addEventListener("storage", (e) => { if (e.key === THEME_KEY || e.key === null) { unsaved = undefined; show(theme()); } });
}
/** `f` whenever what's shown may have changed; what stops it. */
export const onTheme = (f: () => void) => { const s = system(); told.add(f); s.addEventListener("change", f); return () => { told.delete(f); s.removeEventListener("change", f); }; };
/** In a frame of the site's own: whether the page around it has both looks. */
export const themedAround = () => { try { return parent !== window && parent.document.documentElement.classList.contains("themed"); } catch { return false; } };
