// Whether the Agents page is the new one here (it is, but where ?ui=old was asked for: remembered as localStorage
// sb-ui=classic, until ?ui=next), for code shared with pages that don't decide it themselves (the notebook page, the Files
// preview), so beside the old page they show only what they always have. The address is read once, as this module loads:
// before a page takes its query off the address bar (the notebook page's ?nb=…), and remembered as
// web/agents/page/ui-flag.ts remembers it.
const KEY = "sb-ui";
let atLoad: boolean | null = null;
try {
  const q = new URLSearchParams(location.search).get("ui");
  if (q === "old" || q === "classic") { atLoad = false; localStorage.setItem(KEY, "classic"); }
  else if (q === "next" || q === "new") { atLoad = true; localStorage.removeItem(KEY); }
} catch {}
export function uiNextOn(): boolean {
  if (atLoad !== null) return atLoad;
  try { return localStorage.getItem(KEY) !== "classic"; } catch { return true; }
}
