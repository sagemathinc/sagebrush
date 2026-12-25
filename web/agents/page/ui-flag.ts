// The Agents page's next UI (the prototype's, landing slice by slice): OFF by default, so this page behaves as it always
// has until the set is complete enough to flip. `?ui=next` turns it on and is remembered in this browser (localStorage
// sb-ui=next); `?ui=classic` turns it off again. On, the body has the class `ui-next`: each slice's CSS and code apply
// only under it (index.html's shell block; uiNext() in code).
const KEY = "sb-ui";

function decide(): boolean {
  let q: string | null = null;
  try { q = new URLSearchParams(location.search).get("ui"); } catch {}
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

/** Whether the scripted stand-in for an agent may answer a chat that has none: on the old page, as always; on the new one
 *  only for the tests, on this device's own address and asked for there (`?speed=`, its pace, or localStorage
 *  sb-agent-demo=1). A person never gets it: nothing on the page would say the answers aren't real. */
export const DEMO = !on || (() => {
  if (!/^(127\.0\.0\.1|localhost)$/.test(location.hostname)) return false;
  if (new URLSearchParams(location.search).has("speed")) return true;
  try { return localStorage.getItem("sb-agent-demo") === "1"; } catch { return false; }
})();
