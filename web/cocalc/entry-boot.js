// The per-project CoCalc entry's boot (S5; plan v3.25 §0, §2.2, §5): on the notebook page only when it is the entry
// (web/cocalc-entry.mts writes <meta name="sagebrush-entry" content="cocalc">), so sagebrush.space's own boot never
// changes. In order:
//   1. startCocalcEntry, as the page script starts: the session opens (web/cocalc/session.js openSession), which reads
//      the landing fragment (#code=…&project=…&path=…) and removes it before anything else, before the page itself
//      reads location.hash (its share links and handoffs would otherwise see the code);
//   2. finishCocalcEntry, where the page would otherwise open its first notebook: the file the session names (its
//      path) gets a CocalcProjectStore (web/cocalc/store.js), the page opens it in its notebook (the page's own open:
//      nb.attach under its navigation rules), and the trust bar (web/cocalc/trust-bar.js) goes above the page.
// The notebook is created with cocalcBlobs (the hub's origin) so CoCalc's pasted pictures show (#5333, #5859).
// The connection to the project's host is one injected seam, `connect` (web/cocalc/connect.js by default): the real
// conat client is a one-line swap there. A failure to open is said in the page's status as plain text, never thrown on.
import { openSession } from "./session.js";
import { CocalcProjectStore } from "./store.js";
import { isCocalcEntry, trustBar } from "./trust-bar.js";
import { connect as defaultConnect } from "./connect.js";

/** CoCalc's site: the hub the session exchanges its code with, and where pasted pictures are served from. */
export const COCALC_HUB = "https://cocalc.ai";

/**
 * Step 1: the session started at once (its landing fragment read and removed synchronously, in this call), or null
 * off the entry.
 * @param o.doc the document; o.win the window (location, history, sessionStorage, fetch, BroadcastChannel, open);
 * o.connect the host connection (default web/cocalc/connect.js); o.hub CoCalc's site
 * @returns {{hub: string, ready: Promise<{files, session} | {handedOff: true}>} | null}
 */
export function startCocalcEntry({ doc = globalThis.document, win = globalThis.window, connect = defaultConnect, hub = COCALC_HUB } = {}) {
  if (!isCocalcEntry(doc)) return null;
  const ready = openSession({
    hub, location: win.location, history: win.history, storage: win.sessionStorage,
    fetch: (...a) => win.fetch(...a), channel: (name) => new win.BroadcastChannel(name), connect,
    openWindow: (url) => win.open(url, "_blank"),
  });
  // (handled by finishCocalcEntry; never an unhandled rejection while the page loads)
  ready.catch(() => {});
  return { hub, ready };
}

/**
 * Step 2: the session's file opened, and the trust bar shown.
 * @param entry what startCocalcEntry returned; o.open(store, path) the page's own open of a store in its notebook;
 * o.root the trust bar's element; o.doc the document; o.status(text) the page's status line; o.onDownload,
 * o.onSignedOut the trust bar's (web/cocalc/trust-bar.js); o.createStore(opts) the store (tests)
 * @returns {{files, session, store, bar} | {handedOff: true} | {failed: Error}}
 */
export async function finishCocalcEntry(entry, { open, root, doc = globalThis.document, status = () => {}, onDownload = null, onSignedOut = () => {}, createStore = (o) => new CocalcProjectStore(o) }) {
  let r;
  try {
    r = await entry.ready;
  } catch (e) {
    status(`Couldn't open this from CoCalc: ${String(e?.message ?? e).slice(0, 300)}. Open the notebook from CoCalc again.`);
    return { failed: e };
  }
  // (a re-auth's landing tab: its code went to the waiting tab; the page closes this one)
  if (r.handedOff) return { handedOff: true };
  const { files, session } = r;
  const path = session.path;
  const store = path ? createStore({ files, session, path }) : null;
  const bar = trustBar({ session, store, root, doc, path, onDownload, onSignedOut });
  if (store) await open(store, path);
  else status("Open a notebook from CoCalc to see it here.");
  return { files, session, store, bar };
}
