// Whether the next UI is on (?ui=next, remembered as localStorage sb-ui=next; web/agents/page/ui-flag.ts decides and
// keeps it): read only, for code shared with pages that don't decide it (the notebook page, the Files preview), so a
// classic page shows only what it always has.
export function uiNextOn(): boolean {
  try {
    const q = new URLSearchParams(location.search).get("ui");
    if (q === "next" || q === "classic") return q === "next";
    return localStorage.getItem("sb-ui") === "next";
  } catch {
    return false;
  }
}
