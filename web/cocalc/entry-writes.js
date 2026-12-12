// The CoCalc entry's write wiring (milestone M2; the plan's document-layer annex §1.5–§1.11): what the page needs, on
// top of the store (web/cocalc/store.js), for a notebook opened from a cocalc.ai project to save to it.  Off until
// ENTRY_WRITES (web/cocalc/entry-boot.js) turns it on.
//   entryDrafts   this tab's drafts and recovery copies (web/cocalc/drafts.js), under a tab id of this page load, and
//                 whether another tab of the project is open (so its unsaved draft is never offered as a crashed one)
//   wireEntryWrites  the notebook's edits and runs reach the store (without them a save writes nothing: the store
//                 sends only after an edit), the "changed on disk" dialog (web/cocalc/dialog.js) and the offers of
//                 drafts and recovery copies the store finds
// Every text shown is set as text (textContent), never as HTML.
// The "open?" answers are a courtesy between this origin's own tabs, not proof of anything: the origin is the project's
// own (p-<k>), and any of its tabs could answer for any tab id; a wrong answer only hides or shows a draft offer.
import { Drafts, idbKv, keepableAccount, tabOfKey } from "./drafts.js";
import { watchDiskChanged } from "./dialog.js";

/** How long a tab waits for another tab of the project to answer "are you open?" (ms). */
export const LIVE_WAIT_MS = 300;

// (a tab id for this page load: a reload is a new one, so the draft the page left before it is offered back)
const newTabId = (crypto = globalThis.crypto) =>
  crypto?.randomUUID?.() ?? `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;

/**
 * This tab's drafts for `path` in the session's project, and the project's open tabs.
 * @param o.session the session (projectId, since); o.path the notebook's path; o.channel(name) a BroadcastChannel;
 * o.kv the storage (idbKv by default); o.tab this tab's id (tests); o.waitMs how long isLive waits
 * @returns {Promise<{drafts: Drafts, isLive(tab): Promise<boolean>, tab, close()}>}  (the drafts' session marker is
 * written by the store as it loads the file, web/cocalc/store.js)
 */
export async function entryDrafts({ session, path, channel, kv = idbKv(), tab = newTabId(), waitMs = LIVE_WAIT_MS }) {
  // (where the browser refuses site storage (IndexedDB blocked or failing), drafts are kept in this page's memory: they
  //  last as long as the page, as the entry's boot says, and the file still opens for saving)
  let memoryOnly = false;
  try { await kv.keys("sb-cocalc-draft:"); } catch { kv = memoryKv(); memoryOnly = true; }
  // (a session with no account id: drafts in this page's memory only, never on disk under a shared "unknown" account)
  if (!memoryOnly && !keepableAccount(session.account?.account_id)) { kv = memoryKv(); memoryOnly = true; }
  // (the account is the session's own, from the exchange: never the URL's or storage's)
  const drafts = new Drafts({ kv, project: session.projectId, path, tab, account: session.account?.account_id });
  let ch = null;
  try { ch = channel(`sb-cocalc-tabs:${session.projectId}`); } catch { ch = null; }
  const waiting = new Map();
  if (ch) {
    ch.onmessage = (ev) => {
      const m = ev?.data;
      if (!m || typeof m !== "object") return;
      if (m.ask === "open?" && m.tab === tab) ch.postMessage({ open: tab, nonce: m.nonce });
      else if (typeof m.open === "string") waiting.get(m.nonce)?.(m.open);
    };
  }
  // (another tab answers for itself only; with no channel, no tab is known to be open, and its drafts are offered)
  const isLive = (other) => new Promise((resolve) => {
    if (!ch || other === tab) return resolve(other === tab);
    const nonce = newTabId();
    const done = (v) => { clearTimeout(t); waiting.delete(nonce); resolve(v); };
    const t = setTimeout(() => done(false), waitMs);
    waiting.set(nonce, (who) => { if (who === other) done(true); });
    try { ch.postMessage({ ask: "open?", tab: other, nonce }); } catch { done(false); }
  });
  // (closed: this tab stops answering for itself, so its drafts are offered to the project's other tabs as a closed tab's)
  const close = () => { if (ch) { try { ch.close(); } catch {} ch.onmessage = null; ch = null; } };
  return { drafts, isLive, tab, memoryOnly, close };
}

/** Drafts storage in this page's memory, with the same calls as idbKv (web/cocalc/drafts.js). */
export function memoryKv() {
  const m = new Map();
  const copy = (v) => (v === undefined ? undefined : structuredClone(v));
  return {
    get: async (k) => copy(m.get(k)),
    put: async (k, v) => { m.set(k, copy(v)); },
    del: async (k) => { m.delete(k); },
    keys: async (prefix) => [...m.keys()].filter((k) => k.startsWith(prefix)).sort(),
    update: async (k, f) => { const r = f(copy(m.get(k))); if (r === null) m.delete(k); else if (r !== undefined) m.set(k, copy(r)); return r; },
  };
}

const when = (ms) => {
  try { return new Date(ms).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }); } catch { return "an earlier time"; }
};

/**
 * The offers bar: drafts from other tabs (not open now), recovery copies the project's file doesn't have, and what an
 * earlier version of the page kept (its writer unknown).  Every action is explicit, and only what was offered is acted
 * on (web/cocalc/drafts.js discardIf, markHandled: the entry unchanged since the offer):
 *   Save as copy…  a new file beside this one (store.saveAsCopy); the entry is kept, marked saved as a copy
 *   Discard        a draft, deleted; refused when its tab answers that it is open now (checked again at the click)
 *   Hide           a recovery copy, not offered again; kept, listed under "Kept copies", until confirmed or discarded
 * An earlier version's entry asks for a confirm first.  "Kept copies (n)" lists the copies acted on already, each with
 * Save as copy and Discard (a confirm first: it may be the only copy).  Returns off().
 */
export function offersBar({ store, root, doc = globalThis.document, onCopy = () => {}, confirm = (q) => globalThis.confirm?.(q) ?? false }) {
  const box = doc.createElement("div");
  box.className = "sb-offers";
  box.setAttribute?.("role", "status");
  const shown = new Set();
  let attached = false, keptRow = null;
  const drafts = () => store.drafts;
  const stampOf = (e) => (e.kind === "draft" ? { time: e.time, editGen: e.editGen } : { savedAt: e.savedAt });
  const show = () => { if (box.children.length && !attached) { root.append(box); attached = true; } if (!box.children.length && attached) { box.remove(); attached = false; } };
  const row = (label, item, actions) => {
    const r = doc.createElement("div");
    r.className = "sb-offer";
    const text = doc.createElement("span");
    text.textContent = label;
    const out = doc.createElement("span");
    const gone = () => { r.remove(); shown.delete(item.key); show(); void refreshKept(); };
    const btn = (name, f) => {
      const b = doc.createElement("button");
      b.textContent = name;
      b.onclick = async () => {
        b.disabled = true;
        try { if (await f(say)) gone(); else b.disabled = false; } catch (e) { say(`Couldn't do that: ${String(e?.message ?? e).slice(0, 200)}`); b.disabled = false; }
      };
      return b;
    };
    const say = (t) => { out.textContent = ` ${t}`; };
    r.append(text, ...actions.map(([name, f]) => btn(name, f)), out);
    return r;
  };
  const earlier = (item) => !item.legacy || confirm("This was kept by an earlier version of Sagebrush, and who wrote it isn't recorded. Use it anyway?");
  const saveCopy = (item) => async (say) => {
    if (!earlier(item)) return false;
    const p = await store.saveAsCopy(item.entry.doc);
    onCopy(p);
    if (!(await drafts().markHandled(item.key, stampOf(item.entry), "copy"))) { say(`Saved as a copy (${p}); this entry changed since it was offered, so it's still offered.`); return false; }
    return true;
  };
  const discard = (item, { ask = null } = {}) => async (say) => {
    if (ask && !confirm(ask)) return false;
    if (!earlier(item)) return false;
    if (item.entry.kind === "draft" && !item.legacy && (await store.isLive?.(tabOfKey(item.key)))) { say("That tab is open now: its work is still being edited there, so it wasn't discarded."); return false; }
    if (!(await drafts().discardIf(item.key, stampOf(item.entry)))) { say("It changed since it was offered, so it wasn't discarded."); return false; }
    return true;
  };
  const hide = (item) => async (say) => {
    if (!(await drafts().markHandled(item.key, stampOf(item.entry), "hide"))) { say("It changed since it was offered; still offered."); return false; }
    return true;
  };
  const labelOf = (item) => {
    const e = item.entry;
    if (item.legacy) return `${e.kind === "draft" ? "Unsaved work" : "A save"} on this notebook from ${when(e.kind === "draft" ? e.time : e.savedAt)} was kept by an earlier version of Sagebrush in this browser (who wrote it isn't recorded).`;
    if (e.kind === "draft") return `Unsaved work on this notebook from ${when(e.time)} was kept in this browser (a tab that closed before it saved).`;
    return `A save from ${when(e.savedAt)} isn't in the project's file now (the project may have been moved or restored). A copy is kept in this browser.`;
  };
  const offer = (item) => {
    if (shown.has(item.key) || !item.entry?.doc) return;
    shown.add(item.key);
    const second = item.entry.kind === "draft" ? ["Discard", discard(item)] : ["Hide", hide(item)];
    box.append(row(labelOf(item), item, [["Save as copy…", saveCopy(item)], second]));
  };
  // ("Kept copies (n)": the ones acted on already, listed on request)
  async function refreshKept() {
    let kept = [];
    try { kept = (await drafts()?.kept?.()) ?? []; } catch {}
    keptRow?.remove(); keptRow = null;
    if (kept.length) {
      keptRow = doc.createElement("div");
      keptRow.className = "sb-offer sb-kept";
      const b = doc.createElement("button");
      b.textContent = `Kept copies (${kept.length})`;
      b.onclick = () => {
        b.remove();
        for (const k of kept) keptRow.append(row(labelOf(k), k, [["Save as copy…", saveCopy(k)], ["Discard", discard(k, { ask: k.entry.kind === "recovery" ? "This copy may be the only one of that save. Discard it?" : null })]]));
      };
      keptRow.append(b);
      box.append(keptRow);
    }
    show();
  }
  const off = store.onOffer(({ drafts: ds = [], recovery = [] }) => {
    for (const d of ds) offer(d);
    for (const c of recovery) offer(c);
    show();
  });
  void refreshKept();
  return () => { off(); box.remove(); };
}

/**
 * The notebook wired to its store for saving: edits and runs counted, the "changed on disk" dialog, the offers.
 * @param o.store the CocalcProjectStore; o.notebook the page's notebook ({on, snapshot, applyRemote}); o.root where the
 * dialog and offers go; o.doc the document; o.onCopy(path) when a copy was made
 * @returns off()
 */
export function wireEntryWrites({ store, notebook, root, doc = globalThis.document, onCopy = () => {}, confirm = undefined }) {
  const offs = [
    // (an edit: the store sends the notebook's next save; without it, a save is answered "saved" with nothing sent)
    notebook.on("dirty", () => store.markEdited()),
    // (a run under way: its outputs will change the document, so a change from elsewhere asks, never reloads over it)
    notebook.on("running", (on) => (on ? store.runStarted() : store.runEnded())),
    watchDiskChanged({ store, notebook: { snapshot: () => notebook.snapshot(), applyRemote: (d, keep) => notebook.applyRemote(d, keep) }, root, doc, onCopy }),
    offersBar({ store, root, doc, onCopy, ...(confirm ? { confirm } : {}) }),
  ];
  return () => { for (const f of offs.splice(0)) { try { f(); } catch {} } };
}
