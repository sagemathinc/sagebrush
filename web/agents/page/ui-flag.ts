// Which Agents page this is: the new one, for everybody, or the one before it, for a while still, where a person asks for
// it. `?ui=old` (or `?ui=classic`, its name until now) asks for the old page and is remembered in this browser
// (localStorage sb-ui=classic); `?ui=next` (or `?ui=new`) goes back to the new one, and so does a host's pairing link, whole
// and with its code, since a paired host is shown only there. The new page's body has the class `ui-next`: its CSS and code
// apply only under it (index.html's shell block; uiNext() in code).
// The same rule is in chats-early.js, which runs before any module and says it to first-paint.js; workspace/ui-next-read.ts
// has it for the pages that take no pairing link.
import { readPairing } from "../../workspace/hostlink/pair-url";

const KEY = "sb-ui";

function decide(): boolean {
  let q: string | null = null;
  let link = false;
  try {
    q = new URLSearchParams(location.search).get("ui");
    const f = readPairing(location.href);
    // (or an agent outside's, page/outside.ts: only the new page has those)
    link = ("pairing" in f && !!f.pairing.code) || /^#(.*&)?outside=/.test(location.hash);
  } catch {}
  const old = q === "old" || q === "classic", now = !old && (link || q === "next" || q === "new");
  try {
    if (old) localStorage.setItem(KEY, "classic");
    else if (now) localStorage.removeItem(KEY);
    // (the address's own choice first: a browser whose storage is full remembers nothing)
    return old ? false : now || localStorage.getItem(KEY) !== "classic";
  } catch {
    // (no storage, a sandboxed frame say, or none left: only this address's own choice)
    return !old;
  }
}

const on = decide();
document.body.classList.toggle("ui-next", on);
// (and `ui-classic` on the old page: what only it shows waits for this, so it never flashes on the new one)
document.body.classList.toggle("ui-classic", !on);

/** Whether this is the new page (decided once, as the page loads). */
export const uiNext = (): boolean => on;

/** The new page from this browser's next load on; this page stays what it is. */
export function chooseNext() { try { localStorage.removeItem(KEY); } catch {} }

/** Whether the scripted stand-in for an agent may answer a chat that has none: on the old page, as always; on the new one
 *  only for the tests, on this device's own address and asked for there (`?speed=`, its pace, or localStorage
 *  sb-agent-demo=1). A person never gets it: nothing on the page would say the answers aren't real. */
export const DEMO = !on || (() => {
  if (!/^(127\.0\.0\.1|localhost)$/.test(location.hostname)) return false;
  if (new URLSearchParams(location.search).has("speed")) return true;
  try { return localStorage.getItem("sb-agent-demo") === "1"; } catch { return false; }
})();
