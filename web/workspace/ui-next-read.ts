// Whether the next UI is on (?ui=next, remembered as localStorage sb-ui=next; ?ui=classic forgets it), for code shared
// with pages that don't decide it themselves (the notebook page, the Files preview), so a classic page shows only what
// it always has. The address is read once, as this module loads: before a page takes its query off the address bar
// (the notebook page's ?nb=…), and remembered as web/agents/page/ui-flag.ts remembers it.
const KEY = "sb-ui";
let atLoad: "next" | "classic" | null = null;
try {
  const q = new URLSearchParams(location.search).get("ui");
  if (q === "next" || q === "classic") {
    atLoad = q;
    if (q === "next") localStorage.setItem(KEY, "next");
    else localStorage.removeItem(KEY);
  }
} catch {}
export function uiNextOn(): boolean {
  if (atLoad) return atLoad === "next";
  try { return localStorage.getItem(KEY) === "next"; } catch { return false; }
}
