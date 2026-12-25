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
// Milestone M1 is read-only: the store is given a read-only view of the session (its caps.write false), so a save is
// refused as "not saved: read-only here", never reported saved, until the write path (M2) turns ENTRY_WRITES on.
// With it on (web/cocalc/entry-writes.js): the store keeps this tab's drafts, and once the file is open the notebook's
// edits and runs reach it, with the "changed on disk" dialog and the offers of drafts and recovery copies.
// The tab's storage falls back to this page's memory where the browser refuses it (site data blocked): the landing
// fragment still goes first, and the session lasts as long as the page.
// Tests only: on a loopback page (127.0.0.1, localhost), never an entry's own origin (p-<k>.sagebrushusercontent.com or
// .dev), a test may give the hub's fetch and the host connection as globalThis.__SAGEBRUSH_TEST_COCALC__ = {fetch,
// connect} before the page script runs (web/test-cocalc-entry-page.mjs), as the preview mocks are bound to their hosts.
import { openSession, readFragment } from "./session.js";
import { CocalcProjectStore } from "./store.js";
import { isCocalcEntry, trustBar } from "./trust-bar.js";
import { connect as defaultConnect } from "./connect.js";
import { entryDrafts, wireEntryWrites } from "./entry-writes.js";

/** CoCalc's site: the hub the session exchanges its code with, and where pasted pictures are served from. */
export const COCALC_HUB = "https://cocalc.ai";
/** Whether the entry saves to the project (milestone M2); until then the store sees a read-only session. */
export const ENTRY_WRITES = false;
// (how long a reconnect waits for the editor's edits to be flushed before deciding whether to read the file again)
const RECONNECT_FLUSH_MS = 2000;

const LOOPBACK = /^(127\.0\.0\.1|localhost|\[::1\])$/;
// (the test seam, on a loopback page only)
const testSeam = (win) => {
  try { return LOOPBACK.test(win.location.hostname) ? win.__SAGEBRUSH_TEST_COCALC__ ?? null : null; } catch { return null; }
};
// (the tab's sessionStorage, or this page's memory where the browser refuses it: a value it won't keep (storage full)
//  is kept in memory and its older copy removed from the tab's storage, so a reload never brings back a stale session,
//  and a removal clears both)
export function tabStorage(win) {
  const mem = new Map();
  let s = null;
  try { s = win.sessionStorage; s?.getItem("sb-cocalc-probe"); } catch { s = null; }
  const real = (f) => { if (s) { try { return f(s); } catch {} } return undefined; };
  return {
    getItem: (k) => mem.has(k) ? mem.get(k) : real((x) => x.getItem(k)) ?? null,
    setItem: (k, v) => {
      if (s) { try { s.setItem(k, v); mem.delete(k); return; } catch { real((x) => x.removeItem(k)); } }
      mem.set(k, String(v));
    },
    removeItem: (k) => { mem.delete(k); real((x) => x.removeItem(k)); },
  };
}
// (this origin's storage shared by its tabs (localStorage), where a sign-out is recorded for the project's other tabs,
//  #6318; null where the browser refuses it: the broadcast alone then reaches the tabs that are open)
export function sharedStorage(win) {
  let s = null;
  try { s = win.localStorage; s?.getItem("sb-cocalc-probe"); } catch { return null; }
  if (!s) return null;
  return {
    getItem: (k) => { try { return s.getItem(k); } catch { return null; } },
    // (whether it was written: false when the browser refuses it (a full quota), so a sign-out that can't be recorded
    //  is made one that signs every tab out, web/cocalc/session.js)
    setItem: (k, v) => { try { s.setItem(k, v); return true; } catch { return false; } },
    removeItem: (k) => { try { s.removeItem(k); } catch {} },
  };
}
// (the session as the store sees it in M1: the same object, its caps.write false)
const readOnlyView = (session) => Object.create(session, { caps: { value: Object.freeze({ ...(session.caps ?? {}), write: false }) } });
// (whether leaving the page now would be asked about: its beforeunload listeners, as the browser runs them)
const leaveAsks = (win) => {
  if (typeof win.dispatchEvent !== "function") return false;
  const ev = new Event("beforeunload", { cancelable: true });
  win.dispatchEvent(ev);
  return ev.defaultPrevented;
};

/**
 * Step 1: the session started at once (its landing fragment read and removed synchronously, in this call), or null
 * off the entry.
 * @param o.doc the document; o.win the window (location, history, sessionStorage, fetch, BroadcastChannel, open);
 * o.connect the host connection (default web/cocalc/connect.js); o.hub CoCalc's site
 * @returns {{hub: string, ready: Promise<{files, session} | {handedOff: true}>} | null}
 */
export function startCocalcEntry({ doc = globalThis.document, win = globalThis.window, connect = defaultConnect, hub = COCALC_HUB } = {}) {
  if (!isCocalcEntry(doc)) return null;
  const seam = testSeam(win);
  const fetch = typeof seam?.fetch === "function" ? seam.fetch : (...a) => win.fetch(...a);
  const shared = sharedStorage(win);
  const ready = openSession({
    hub, location: win.location, history: win.history, storage: tabStorage(win),
    fetch, channel: (name) => new win.BroadcastChannel(name), connect: typeof seam?.connect === "function" ? seam.connect : connect,
    openWindow: (url) => win.open(url, "_blank"),
    shared,
  });
  // (handled by finishCocalcEntry; never an unhandled rejection while the page loads)
  ready.catch(() => {});
  const entry = { hub, ready, shared, channel: (name) => new win.BroadcastChannel(name), atRisk: null, signingOut: null, signedOut: false };
  // (a landing link opened in this tab while the page is already open (pasted into the address bar, #6243): only the
  //  fragment changes, so the page is loaded again and lands as from any link: the code read, removed and exchanged at
  //  load, and nowhere else. With something here that would be lost, the page asks first; to stay, the link goes from
  //  the address bar. A re-auth's link is for the tab that waits for it, never this one's to open. A sign-out under way
  //  ends first: done, it loads the page again itself, once it has cleared what it must; refused, the link is next)
  let asked = 0, asking = true;
  // (once accepted here, the browser asks nothing more. Listening before the page's own listeners are added: Chromium runs
  //  the window's in that order, capturing or not)
  win.addEventListener?.("beforeunload", (e) => { if (!asking) e.stopImmediatePropagation(); });
  win.addEventListener?.("hashchange", async () => {
    const link = readFragment(win.location.hash), n = ++asked;
    if (!link || link.reauth) return;
    let risk = false;
    do {
      await entry.signingOut?.();
      if (n === asked && !entry.signedOut) risk = await entry.atRisk?.();
      // (a later fragment meanwhile decides)
      if (n !== asked || entry.signedOut) return;
    } while (entry.signingOut?.());
    // (what the browser itself would ask about counts too, and is asked here, once: its own prompt, cancelled, would
    //  leave the link in the address bar, where the same link again changes nothing)
    risk = leaveAsks(win) || risk;
    if (!risk || win.confirm("Open the notebook from this link here? What you changed or ran on this page and isn't saved will be lost. To keep it, cancel and download the notebook first.")) {
      asking = false;
      win.location.reload();
    } else win.history.replaceState(null, "", win.location.pathname + win.location.search);
  });
  return entry;
}

/**
 * Step 2: the session's file opened, and the trust bar shown.
 * @param entry what startCocalcEntry returned; o.open(store, path) the page's own open of a store in its notebook;
 * o.shown(path) whether the page still shows that file (a reopen on reconnect is skipped once another notebook is shown,
 * #6278; the page's open is then given {reopen: true} to check it again holding its navigation lease);
 * o.other(path) whether another notebook is shown than that file ("" when the session names none, or before it is known);
 * o.root the trust bar's element; o.doc the document; o.status(text) the page's status line; o.onDownload, o.flushEdits, o.lockEdits,
 * o.onSignedOut the trust bar's (web/cocalc/trust-bar.js); o.flushWait how long a reconnect waits for o.flushEdits (ms, tests); o.createStore(opts) the store (tests); with writes on
 * (o.writes, ENTRY_WRITES by default): o.notebook the page's notebook (on, snapshot, applyRemote), o.dialogRoot where the
 * "changed on disk" dialog and the offers go (o.root by default), o.kv the drafts' storage (tests),
 * o.historyAfter the TimeTravel menu item, o.hostLog the optional source of history records
 * @returns {{files, session, store, bar} | {handedOff: true} | {failed: Error}}
 */
export async function finishCocalcEntry(entry, { open, shown = () => true, other = (path) => path !== "" && !shown(path), root, doc = globalThis.document, status = () => {}, onDownload = null, flushEdits = null, lockEdits = undefined, onSignedOut = () => {}, flushWait = RECONNECT_FLUSH_MS, createStore = (o) => new CocalcProjectStore(o), writes = ENTRY_WRITES, notebook = null, historyAfter = null, hostLog = undefined, dialogRoot = root, kv = undefined, confirm = undefined }) {
  const elsewhere = (path) => { try { return !!other(path); } catch { return false; } };
  // (startCocalcEntry's hashchange: whether loading the page again could lose something. With no file of the project's
  //  open, a landing that named none or failed, that is a notebook opened since (File > New))
  entry.atRisk = async () => elsewhere("");
  let r;
  try {
    r = await entry.ready;
  } catch (e) {
    status(`Couldn't open this from CoCalc: ${String(e?.message ?? e).slice(0, 300)}. Open the notebook from CoCalc again.`);
    return { failed: e };
  }
  // (a re-auth's landing tab: its code went to the waiting tab; the page closes this one)
  if (r.handedOff) return { handedOff: true };
  try {
    const { files, session } = r;
    const path = session.path ?? "";
    if (typeof path !== "string") throw new Error("the answer named no file");
    // (with writes on, this tab's drafts, its session marker written first: web/cocalc/drafts.js)
    const tabs = writes && path ? await entryDrafts({ session, path, channel: entry.channel ?? (() => null), ...(kv ? { kv } : {}) }) : null;
    const store = path ? createStore({ files, session: writes ? session : readOnlyView(session), path, writes, ...(tabs ? { drafts: tabs.drafts, isLive: tabs.isLive } : {}) }) : null;
    const bar = trustBar({ session, store, root, doc, path, shared: entry.shared, files: writes ? files : null, onDownload, flushEdits, lockEdits, onSignedOut: (...a) => { entry.signedOut = true; return onSignedOut(...a); } });
    entry.signingOut = bar.signingOut;
    // (with a file open: another notebook shown than this file's, changes or results not in the project, or edits whose
    //  flush, as sign-out's, failed or didn't end in time)
    if (store) entry.atRisk = async () => {
      let flushed = true, timer;
      if (elsewhere(path)) return true;
      if (flushEdits) flushed = await Promise.race([Promise.resolve().then(flushEdits).then(() => true, () => false), new Promise((r) => { timer = setTimeout(r, flushWait, false); })]);
      clearTimeout(timer);
      return !flushed || store.unsynced();
    };
    if (store) {
      if (writes) store.historyStatus = bar.setHistory;
      // (saving wired before the file opens, so the offers its first read finds are shown: the notebook's edits and
      //  runs (none while it loads), the "changed on disk" dialog, the offers of drafts and recovery copies)
      const unwire = writes && notebook ? wireEntryWrites({ store, notebook, root: dialogRoot, doc, confirm, onCopy: (p, o) => status(o?.kept ? `Saved a copy in the project as ${p}. You kept editing meanwhile, so this notebook still has your newer edits: choose again what to do with them.` : `Saved a copy in the project as ${p}.`) }) : null;
      // (the store closed (sign-out, or the page leaving the file): the wiring off, and this tab stops answering for its
      //  drafts, so no listener is left on a dead store)
      if (unwire || tabs) store.onClose(() => { unwire?.(); tabs?.close(); });
      if (tabs?.memoryOnly) status("This browser blocks site storage: unsaved work is kept only while this page is open.");
      // (signed out while the file was read: the store, closed, discarded what it read; nothing opened, nothing to say)
      // (the "Can't open" placeholder isn't the user's document, but it can be edited: anything typed there, a renamed
      //  notebook or a cell added, would be lost when the file is read again on reconnect (#13713). So the page's view of
      //  the placeholder is noted as it was shown, and a reconnect reads the file again only while it's unchanged; else it
      //  says why, and nothing is replaced. The page's edit lock is never touched)
      const snap = () => { try { return JSON.stringify(notebook?.snapshot?.() ?? null); } catch { return null; } };
      let shownPlaceholder = null;
      const notePlaceholder = () => { shownPlaceholder = store.placeholderShown && notebook ? snap() : null; };
      try { await open(store, path); } catch (e) { unwire?.(); tabs?.close(); if (!store.closed) throw e; return { files, session, store, bar }; }
      notePlaceholder();
      if (writes && notebook && historyAfter && path.endsWith(".ipynb")) {
        const { wireProjectHistory } = await import("./history-view.js");
        wireProjectHistory({ doc, after: historyAfter, files, path, notebook, store, hostLog });
      }
      // (a file that couldn't be read because the sign-in had lapsed is read again once it is back; never once signed out,
      //  and never over edits made here meanwhile: to the placeholder as the page shows it (#13713), or held by the store,
      //  a refused edit of the placeholder (an undone one isn't), a document queued behind a save or a save not answered
      //  yet (#6279). The editor's edits are flushed first, waited for flushWait at most (a refused save keeps its document
      //  in the store). Never over a notebook the person opened meanwhile (#6278): the file no longer shown, nothing is read,
      //  flushed or said, and a reopen is told so ({reopen: true}) for the page's open to check again holding its
      //  navigation lease. The page's edit lock is never touched)
      const edited = () => shownPlaceholder !== null && snap() !== shownPlaceholder;
      const keptEdits = () => status("Reconnected, but this notebook wasn't read again from CoCalc: it has changes made here that would be replaced. Download it to keep them, then open the notebook from CoCalc again.");
      let retrying = false;
      session.on("reconnected", async () => {
        if (store.state !== "refused" || store.closed || retrying) return;
        let here = true;
        try { here = shown(path) !== false; } catch {}
        if (!here) return;
        retrying = true;
        try {
          if (flushEdits) {
            let timer;
            await Promise.race([Promise.resolve().then(flushEdits).catch(() => {}), new Promise((r) => { timer = setTimeout(r, flushWait); })]);
            clearTimeout(timer);
          }
          if (store.state !== "refused" || store.closed) return;
          if (edited() || store.heldEdits()) return keptEdits();
          // (nothing held: the editor shows the refusal as it was read; what its flush refused is that again)
          store.discardUnsaved();
          // (and checked again after the read, just before the page would show it: a cell typed while the file was being
          //  read is kept too, the file's version not shown over it (a TESTS review))
          // (the page's document, not the file's, is then what the load gives: the page attaches it again, the store stays
          //  refused, and the placeholder compared stays the one shown, so a later reconnect doesn't read over it either)
          let kept = false;
          // (another notebook shown by the time the read is back (File → New while it was out): the page's notebook isn't
          //  this file's, so it is never kept as its edit, nor said to be: the store takes what was read, shown nowhere)
          store.loadGuard = () => { if (!shown(path) || !edited()) return null; kept = true; return notebook.snapshot(); };
          await Promise.resolve(open(store, path, { reopen: true })).then(() => { if (kept) keptEdits(); else notePlaceholder(); }, () => {
            store.loadGuard = null;
            if (kept) keptEdits(); else notePlaceholder();
          });
        } catch {} finally { retrying = false; }
      });
    } else status("Open a notebook from CoCalc to see it here.");
    return { files, session, store, bar };
  } catch (e) {
    status(`Couldn't open this from CoCalc: ${String(e?.message ?? e).slice(0, 300)}. Open the notebook from CoCalc again.`);
    return { failed: e };
  }
}
