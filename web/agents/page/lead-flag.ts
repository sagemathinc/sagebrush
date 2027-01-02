// Whether the Agents page puts a project's coordinator in front (page/lead.ts). Off, until it's ready for everybody: `?lead=on`
// turns it on and is remembered in this browser (localStorage sb-lead), `?lead=off` turns it off again. Only on the new page.
import { uiNext } from "./ui-flag";

const KEY = "sb-lead";
function decide(): boolean {
  if (!uiNext()) return false;
  let q: string | null = null;
  try { q = new URLSearchParams(location.search).get("lead"); } catch {}
  try {
    if (q === "on") localStorage.setItem(KEY, "on");
    else if (q === "off") localStorage.removeItem(KEY);
    return q === "on" || (q !== "off" && localStorage.getItem(KEY) === "on");
  } catch { return q === "on"; } // (no storage, or none left: only this address's own choice)
}
const on = decide();
/** Decided once, as the page loads. */
export const leadOn = (): boolean => on;
