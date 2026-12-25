// The Agents page's next UI (the prototype's, landing slice by slice): OFF by default, so this page behaves as it always
// has until the set is complete enough to flip. `?ui=next` turns it on and is remembered in this browser (localStorage
// sb-ui=next); `?ui=classic` turns it off again. A host's pairing link, whole and with its code, turns it on as `?ui=next`
// does, since a paired host is shown only there. On, the body has the class `ui-next`: each slice's CSS and code apply
// only under it (index.html's shell block; uiNext() in code). chats-early.js decides the same, before this module is there.
import { readPairing } from "../../workspace/hostlink/pair-url";

const KEY = "sb-ui";

function decide(): boolean {
  let q: string | null = null;
  try {
    q = new URLSearchParams(location.search).get("ui");
    if (q !== "classic") { const f = readPairing(location.href); if ("pairing" in f && f.pairing.code) q = "next"; }
  } catch {}
  try {
    if (q === "next") localStorage.setItem(KEY, "next");
    else if (q === "classic") localStorage.removeItem(KEY);
    return localStorage.getItem(KEY) === "next";
  } catch {
    // (no storage, a sandboxed frame say: only this address's own choice)
    return q === "next";
  }
}

const on = decide();
document.body.classList.toggle("ui-next", on);
// (and `ui-classic` when off: what only the classic page shows waits for this, so it never flashes in the next UI)
document.body.classList.toggle("ui-classic", !on);

/** Whether the next UI is on in this page (decided once, as the page loads). */
export const uiNext = (): boolean => on;

/** The next UI from this browser's next load of the page on; this page stays what it is. */
export function chooseNext() { try { localStorage.setItem(KEY, "next"); } catch {} }
