// Stores for notebook documents (web/notebook/types.ts Store): where a
// notebook is kept, and how changes made elsewhere arrive.
//
//   MemoryStore   a document in memory (embeds, tests)
//   IdbStore      a document in this browser's IndexedDB; other tabs with the
//                 same notebook see each other's changes (BroadcastChannel)
//
// A CoCalc store (the Jupyter syncdb of a .ipynb in a project) has the same
// shape: load() reads the cells, save(doc) writes the changed records,
// subscribe() reports remote changes.
//
// Revisions: a stored document has a revision `rev`, one more at each write.
// A save carries `baseRev`, the revision it was made from, and is written
// only if that is still the stored one (compare and swap): {saved, rev};
// otherwise nothing is written and the result is {conflict: the stored
// document}, which the notebook merges (three ways, from the revision both
// started at) and saves again.  So two tabs editing different cells keep both
// edits, and no write is lost to a stale one (the systematic review's
// R2-DOC-F1).  A save without baseRev is written as it is.
import { fitCells } from "./nbformat.js";
import { noteToken, HIST_STORES } from "../history/tokens";
import { knocking } from "../board/idb-open";

// The record to write for doc over cur (the stored one), or null on a conflict.
function revise(cur, doc) {
  const { baseRev, ...rec } = doc;
  if (baseRev !== undefined && cur && (cur.rev ?? 0) !== baseRev) return null;
  return { ...rec, rev: (cur?.rev ?? 0) + 1 };
}

/** The record a save of `doc` as the notebook `id` writes over the stored `cur` (undefined: none), or null where its
 * `baseRev` isn't cur's revision: IdbStore.save's, with its options `opts`.  Also what a copy's first record will be,
 * before it is made (web/workspace/api.ts copyLength). */
export function nextRecord(cur, doc, id, opts = {}) {
  const jw = opts.journal;
  const { j: _j, hash: _h, unjournaled: _u, at: _a, from: _f, proof: _p, historyAutosaveId: _aId, ...plain } = doc;
  // (whoever saves it: no cell's note of a text it no longer has)
  if (plain.cells) plain.cells = fitCells(plain.cells);
  return revise(cur, { ...plain, id, updated: Date.now(), ...(!jw && opts.autosaveId ? { historyAutosaveId: opts.autosaveId } : {}), ...(jw ? { j: jw.keep ? cur?.j ?? 0 : jw.j, hash: jw.hash, ...(jw.unjournaled ? { unjournaled: jw.unjournaled } : {}), ...(jw.at ? { at: jw.at, proof: jw.proof } : {}), ...(jw.from ? { from: jw.from, proof: jw.proof } : {}) } : {}) });
}

export class MemoryStore {
  constructor(doc = { mode: "python", cells: [] }) { this.doc = doc; this.subs = new Set(); }
  async load() { return structuredClone(this.doc); }
  async save(doc) {
    const rec = revise(this.doc, doc);
    if (!rec) return { conflict: structuredClone(this.doc) };
    this.doc = structuredClone(rec);
    return { saved: "saved", rev: rec.rev };
  }
  /** Simulate a change made elsewhere (a new revision). */
  push(doc) {
    this.doc = { ...structuredClone(doc), rev: (this.doc?.rev ?? 0) + 1 };
    for (const f of this.subs) f(structuredClone(this.doc));
  }
  subscribe(f) { this.subs.add(f); return () => this.subs.delete(f); }
}

// IndexedDB "sagebrush": object stores "notebooks" (by id) and "files" (by
// path); "sagebrush-history": "history" (TimeTravel's patches, by [notebook
// id, patch id]); "sagebrush-blobs" (below).  They are opened at whatever version they have, never
// upgraded: an upgrade waits until every page holding the database closes,
// and a page of an older version of the site (another tab, the installed
// app) would hold it.  New stores go in new databases.  A page lets go of a
// database when a newer page needs it (onVersionChange, e.g. to ask for a
// reload).
// (what refuses every save to the notebooks while it says why: set by the page, design/workspace-durability.md A.3)
let saveGate = null;
/** `f()`: why saves are refused now (a string), or nothing to let them go. */
export function setSaveGate(f) { saveGate = f; }
/** The workspace's fence, a record of its own in the notebooks' store (and in their history's): its identity and
 * whether it is quarantined or being reset, written by the workspace (design/workspace-durability.md A.3).  A
 * notebook's or its history's write reads it in the write's own transaction, and is refused when it says the
 * workspace is quarantined, or names another workspace than the one the store first found: a store opened
 * before a reset (or in a tab whose page knows nothing of it) can't write into the next workspace (the correctness review's
 * CORR-2A4-2).  Every list of notebooks passes it over. */
export const FENCE = "__sagebrush-workspace__";
/** A notebook write's scope: with history's stores when this database has them (web/history/tokens.ts; in layer 1 only
 * the tests' databases do, layer 4 upgrades the rest), so its change token is written in the same transaction. */
export const notebookScope = (db) => ["notebooks", ...(db.objectStoreNames.contains("pendingHistory") ? ["pendingHistory"] : []),
  ...(HIST_STORES.every((s) => db.objectStoreNames.contains(s)) ? HIST_STORES : [])];
const pendingRange = (id, through = Infinity) => IDBKeyRange.bound([id, 0], [id, through]);
/** Delete a notebook's record, with its history token in the same transaction (web/history/tokens.ts): every delete of
 * a notebook's record goes through here.  Resolves when committed; rejects, nothing deleted, if anything fails. */
export function deleteNotebookRecord(db, id) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(notebookScope(db), "readwrite");
    tx.objectStore("notebooks").delete(id);
    if (tx.objectStoreNames.contains("pendingHistory")) tx.objectStore("pendingHistory").delete(pendingRange(id));
    noteToken(tx, { ident: id, rev: 0, kind: "notebook", chain: null }).catch(() => { try { tx.abort(); } catch {} });
    tx.oncomplete = () => resolve(undefined);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error("the delete was stopped"));
  });
}
/** Sync's own rows in the history databases (plan-sync-slice2-client r4 §4, F1; web/notebook/sync-rows.js) are under
 * nb keys that begin with this character, which no document id may: so no document's range ever holds one. */
export const SYNC_KEY_PREFIX = "\u0001";
/** Whether an nb key is one of sync's (F1's one predicate, for every path that reads the history databases whole). */
export const isSyncKey = (nb) => typeof nb === "string" && nb.startsWith(SYNC_KEY_PREFIX);
/** Why a document id can't be a store's (null if it can): empty, or beginning with a control character, the range
 * sync's reserved keys live in (F1's admission, checked at every store opened and every import). */
export function docIdProblem(id) {
  if (typeof id !== "string" || id === "") return "a document id is a non-empty string";
  return /^[\u0000-\u001f\u007f]/.test(id) ? "a document id can't begin with a control character" : null;
}
const admitId = (id) => {
  const why = docIdProblem(id);
  if (why) throw new TypeError(`stores: ${why}: ${JSON.stringify(String(id).slice(0, 40))}`);
  return id;
};
// (the rules, the same for every write (the correctness review's CORR-2A4-2 on 0eefec71): a store is bound to the fence it found
// when it loaded, read in the same transaction as the document; a write is allowed only if the fence now is that
// same workspace and generation, in phase "ok"; a fence that appeared since a store found none, or went since it
// found one, refuses it (the first, but for a notebook whose record is still the one its store knows: IdbStore.bindLate).
// A fence is never deleted.  Which records the workspace owns is decided by
// ownedByWorkspace, never by whether a fence is there.
// `accept`: the one phase a writer writes in.  Every writer here writes as before the journal, in "ok"; once the
// journal is activated the fences say "journal" (plan-sync-slice2-client r4 §1a), which only the journal's
// writers (2c-1d) accept, so a writer from before it, in an old tab or this one, is refused before it changes
// anything)
export const fenceRefusal = (f, seen, accept = "ok") => {
  if (!f) return seen ? "this browser's record of the workspace is missing: reload this page" : null;
  if (f.quarantined) return "this browser's copy of your workspace was lost or is missing changes: choose what to do first";
  if ((f.phase ?? "ok") !== accept) {
    if (f.phase === "quarantined") return "this browser's copy of your workspace was lost or is missing changes: choose what to do first";
    if (f.phase === "journal") return "this browser now saves notebooks through sync's journal, which this page doesn't: reload this page";
    if (accept === "journal" && (f.phase ?? "ok") === "ok") return "this browser's workspace isn't saving through sync's journal yet: reload this page";
    return "this browser's workspace is being reset: wait for it, then reload";
  }
  if (seen === null) return "the workspace was set up after this notebook was opened: reload this page";
  if (seen && (f.workspace !== seen.workspace || f.generation !== seen.generation)) return "the workspace was reset in another tab: reload this page";
  return null;
};
const fenceOf = (f) => (f && typeof f.workspace === "string" ? { workspace: f.workspace, generation: f.generation, primary: typeof f.primary === "string" ? f.primary : undefined } : null);
// (the authority every write to an owned record confirms, besides the fence: the workspace's own meta, in the
// database the fence names (the workspace's, "sagebrush-workspace", where there is no fence yet), read before
// each write.  The write goes only if meta positively says so: the same identity as the fence, nothing
// quarantined, being reset or purged, and this database not marked blocked (its fence couldn't be written, or a
// fence of another generation was found there).  Anything else, an error or a denial included, refuses: a store
// in another copy of this module, another tab, or a page with nothing wired, the same (the correctness review's CORR-2A4-2 and
// CORR-56C-1 on 56c60932))
const PRIMARY = "sagebrush-workspace";
const primaries = new Map();
// (the workspace's database, opened as it is, never made: null if there is none)
function primaryDb(name) {
  let p = primaries.get(name);
  if (!p) {
    p = new Promise((ok, no) => {
      let absent = false;
      const r = knocking(name, indexedDB.open(name));
      r.onupgradeneeded = () => { absent = true; r.transaction.abort(); };
      r.onsuccess = () => {
        const db = r.result;
        db.onversionchange = () => { db.close(); primaries.delete(name); };
        db.onclose = () => primaries.delete(name);
        ok(db);
      };
      r.onerror = (e) => { e.preventDefault?.(); absent ? ok(null) : no(r.error); };
      r.onblocked = () => no(new Error("the workspace's database is being upgraded"));
    });
    primaries.set(name, p);
    p.then((db) => { if (!db) primaries.delete(name); }, () => primaries.delete(name));
  }
  return p;
}
const readMeta = (db) => new Promise((ok, no) => {
  const tx = db.transaction("meta", "readonly"), st = tx.objectStore("meta"), out = {};
  for (const k of ["identity", "quarantine", "resetting", "purgeMain", "fenceBlocked"]) { const g = st.get(k); g.onsuccess = () => { out[k] = g.result; }; }
  tx.oncomplete = () => ok(out);
  tx.onerror = () => no(tx.error);
  tx.onabort = () => no(tx.error ?? new Error("aborted"));
});
const UNREADABLE = "this browser's record of the workspace couldn't be read: reload this page";
// (an owned write holds the workspace's lock, shared, from its reading of meta until its own transaction has
// ended: what decides a quarantine, a reset or the fence's publication holds it exclusively (web/workspace/api.ts
// locked), so none of them falls between the confirming and the write, whether or not its fence could then be
// written (the correctness review's CORR-2A4-2 on 51106cb6).  `lockHeld`: a caller inside the workspace that holds it already, so
// as not to wait on itself.  Without Web Locks there is no workspace to order against: as before)
// A save, a clear or a drop waits for it at most LOCK_WAIT.ms, then is refused, said (BUSY), as the pages give up
// waiting for it (another tab holding it for good never freezes the editors); a history append waits in its
// queue, holding up nothing
const WORKSPACE_LOCK = "sagebrush-workspace";
export const LOCK_WAIT = { ms: 10_000 };
/** For tests: `beforeTx(store)`, awaited in a journal write after the workspace's word and before its transaction. */
export const JOURNAL_TX_HOOK = { beforeTx: undefined };
// (the appends waiting, all history stores together: at most HISTORY_BACKLOG.entries and .bytes, each held as its
// JSON text alone and charged twice its length (UTF-16 code units, 2 bytes each) and ENTRY_OVERHEAD; parsed only at
// its turn, one at a time in a store; one past the bounds is refused, not queued, and said to every
// onHistoryRefused listener, so that a tab stuck holding the lock costs this page bounded memory, never more)
// The contract (design/workspace-durability.md A.3b): the appends waiting hold at most HISTORY_BACKLOG.bytes of
// charge (8 MiB) in at most .entries of them, unconditionally, one entry alone included: an entry larger than
// that (its JSON text past about 4M characters, more than any board, which is at most 5 MiB) is never kept in
// TimeTravel, said; its document is saved all the same, a separate write this never touches (the hardening review's
// LIMIT-C05-1)
export const HISTORY_BACKLOG = { entries: 1000, bytes: 8 * 2 ** 20 };
// (bytes charged for each append beside its JSON text: the queue's closure, its promise, the counters)
export const ENTRY_OVERHEAD = 256;

// (an inert copy of `v` and the length of its JSON text, exactly, if `v` is plain JSON data whose text is at most
// `max` characters; else null.  Plain: null, booleans, finite numbers, strings, arrays and plain objects (an
// object's prototype Object.prototype or null); a property that is undefined too, which JSON leaves out
// (patchflow's envelopes have `file: undefined`), and non-enumerable ones, which JSON passes over.  Read through
// property descriptors alone, so no getter or hook ever runs: a getter or a setter, or a function among an
// object's own values (a toJSON, enumerable or not), or a hole in an array, is refused; the copy is what is
// measured and written, never the caller's object (the correctness review's CORR-C05-2).  Walked without recursion, each object
// once: met again on the path being walked, a cycle, refused; met again after its walk (shared, in a DAG), its
// copy and size reused, so the walk is linear in the distinct objects and a DAG is refused before any of it is
// written once its text would pass `max` (the hardening review's LIMIT-7865-1, the correctness review's CORR-786-1))
// (one walk's answer: { ok, size, snap }, or why not: too large (it stopped as soon as the text passed `max`, the
// rest unread, so refusing costs no more than `max`: the hardening review's LIMIT-896-1), or not plain JSON data)
const TOO_LARGE = { ok: false, reason: "too-large" }, SHAPE = { ok: false, reason: "shape" };
// (a string as JSON text, written here rather than by JSON.stringify, so that the text and its measured length come
// from this one code, and nothing of the page's can run while it is written (the correctness review's CORR-C05-2): ", \\ and the
// control characters below 0x20 escaped (\\b \\t \\n \\f \\r, else \\u00xx), a lone surrogate as \\udxxx, as
// well-formed JSON.stringify does; everything else as it is)
function jsonString(s) {
  let out = '"', start = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    let esc = null;
    if (c === 0x22) esc = '\\"';
    else if (c === 0x5c) esc = "\\\\";
    else if (c < 0x20) esc = c === 8 ? "\\b" : c === 9 ? "\\t" : c === 10 ? "\\n" : c === 12 ? "\\f" : c === 13 ? "\\r" : "\\u" + c.toString(16).padStart(4, "0");
    else if (c >= 0xd800 && c <= 0xdfff) {
      if (c <= 0xdbff && i + 1 < s.length && (s.charCodeAt(i + 1) & 0xfc00) === 0xdc00) { i++; continue; }
      esc = "\\u" + c.toString(16);
    }
    if (esc !== null) { out += s.slice(start, i) + esc; start = i + 1; }
  }
  return out + s.slice(start) + '"';
}
// (a number as JSON text: finite only, by String, the language's own conversion, never a prototype's; -0 is "0")
const jsonNumber = (n) => String(n);
// (an inert copy (inertJson's: null-prototype objects, plain arrays, strings, finite numbers, booleans, null) as
// JSON text, without recursion, by jsonString and jsonNumber: the same text inertJson measured.  A frame per open
// array or object, walked by index, and the pieces folded into one string every CHUNK of them, so that what it
// holds beside the text is a few frames and a short list, not an entry per element (the hardening review, on d761fdec))
function writeJson(v) {
  const CHUNK = 4096;
  let done = "", parts = [];
  const emit = (t) => { parts.push(t); if (parts.length >= CHUNK) { done += parts.join(""); parts = []; } };
  const scalar = (x) => (x === null ? "null" : typeof x === "string" ? jsonString(x) : typeof x === "number" ? jsonNumber(x) : x ? "true" : "false");
  const open = (x) => {
    if (Array.isArray(x)) { emit("["); return { x, keys: null, n: x.length, i: 0 }; }
    emit("{");
    const keys = Object.keys(x);
    return { x, keys, n: keys.length, i: 0 };
  };
  if (v === null || typeof v !== "object") return scalar(v);
  const stack = [open(v)];
  while (stack.length) {
    const f = stack[stack.length - 1];
    if (f.i === f.n) { emit(f.keys ? "}" : "]"); stack.pop(); continue; }
    if (f.i) emit(",");
    const c = f.keys ? f.x[f.keys[f.i]] : f.x[f.i];
    if (f.keys) emit(jsonString(f.keys[f.i]) + ":");
    f.i++;
    if (c !== null && typeof c === "object") stack.push(open(c));
    else emit(scalar(c));
  }
  return done + parts.join("");
}
function inertJson(v, max) {
  // (whatever runs while it is read (a Proxy's traps) and throws: refused, never thrown on)
  try { return inertWalk(v, max); } catch { return SHAPE; }
}
function inertWalk(v, max) {
  const leaf = (x) => {
    if (x === null) return 4;
    if (typeof x === "string") return jsonString(x).length;
    if (typeof x === "boolean") return x ? 4 : 5;
    if (typeof x === "number") return Number.isFinite(x) ? jsonNumber(x).length : -1;
    return typeof x === "object" ? null : -1;
  };
  const first = leaf(v);
  if (first !== null) return first < 0 ? SHAPE : first <= max ? { ok: true, size: first, snap: v } : TOO_LARGE;
  const done = new WeakMap(), active = new WeakSet();
  // (a frame: the object, read a property at a time through its descriptors, never a getter or a direct read:
  // an array by its own "length" descriptor and its indices, an object by its own names; its copy, and its
  // text's length so far, an array's commas and brackets counted from the start, so that one too long is refused
  // before any of it is read: the hardening review's LIMIT-896-1, the correctness review's on 89685b0c)
  const open = (x) => {
    if (Array.isArray(x)) {
      if (Object.getPrototypeOf(x) !== Array.prototype || Object.getOwnPropertyDescriptor(x, "toJSON")) return SHAPE;
      const ld = Object.getOwnPropertyDescriptor(x, "length");
      if (!ld || !("value" in ld) || !Number.isInteger(ld.value) || ld.value < 0 || ld.value > 2 ** 32 - 1) return SHAPE;
      const n = ld.value;
      return { x, isArray: true, n, i: 0, copy: [], sum: 2 + Math.max(0, n - 1), least: 2 + Math.max(0, 2 * n - 1) };
    }
    const proto = Object.getPrototypeOf(x);
    if (proto !== Object.prototype && proto !== null) return SHAPE;
    const names = Object.getOwnPropertyNames(x);
    return { x, isArray: false, names, n: names.length, i: 0, kept: 0, copy: Object.create(null), sum: 2, least: 2 };
  };
  // (the frame's next [key, value]; SKIP for a property JSON leaves out; SHAPE for one that can't be read inertly)
  const SKIP = {};
  const next = (f) => {
    const k = f.isArray ? String(f.i) : f.names[f.i];
    f.i++;
    const d = Object.getOwnPropertyDescriptor(f.x, k);
    if (f.isArray) {
      if (!d || d.get || d.set || !("value" in d) || d.value === undefined || typeof d.value === "function") return SHAPE;
      return [k, d.value];
    }
    if (!d || d.get || d.set || typeof d.value === "function") return SHAPE;
    if (!d.enumerable || d.value === undefined) return SKIP;
    f.sum += jsonString(k).length + 1 + (f.kept++ ? 1 : 0);
    return [k, d.value];
  };
  const put = (f, k, value) => { if (f.isArray) f.copy.push(value); else Object.defineProperty(f.copy, k, { value, enumerable: true, writable: true, configurable: true }); };
  const root = open(v);
  if (root === SHAPE) return SHAPE;
  if (root.least > max) return TOO_LARGE;
  active.add(v);
  const stack = [root];
  while (stack.length) {
    const f = stack[stack.length - 1];
    if (f.i === f.n) {
      stack.pop();
      active.delete(f.x);
      done.set(f.x, f);
      if (stack.length) {
        const p = stack[stack.length - 1];
        put(p, p.pending, f.copy);
        if ((p.sum += f.sum) > max) return TOO_LARGE;
      }
      continue;
    }
    const e = next(f);
    if (e === SHAPE) return SHAPE;
    if (e === SKIP) continue;
    if (f.sum > max) return TOO_LARGE;
    const [k, c] = /** @type {[string, object]} */ (e);
    const l = leaf(c);
    if (l === -1) return SHAPE;
    if (l !== null) { put(f, k, c); if ((f.sum += l) > max) return TOO_LARGE; continue; }
    if (active.has(c)) return SHAPE;
    const d = done.get(c);
    if (d) { put(f, k, d.copy); if ((f.sum += d.sum) > max) return TOO_LARGE; continue; }
    const g = open(c);
    if (g === SHAPE) return SHAPE;
    if (f.sum + g.least > max) return TOO_LARGE;
    f.pending = k;
    active.add(c);
    stack.push(g);
  }
  return { ok: true, size: root.sum, snap: root.copy };
}
/** The length of `v`'s JSON text if it is plain JSON data (inertJson) of at most `max` characters, else -1: for tests. */
export function jsonTextSize(v, max) { const r = inertJson(v, max); return r.ok ? r.size : -1; }
/** `v`'s JSON text as this module writes it (inertJson's copy, by writeJson), or null: for tests. */
export function jsonText(v, max = Infinity) { const r = inertJson(v, max); return r.ok ? writeJson(r.snap) : null; }
// (no toJSON anywhere JSON.stringify would look for one on the copy, arrays and objects alike: a page that put
// one on Object.prototype or Array.prototype gets no history kept, rather than its hook run)
const prototypesClean = () => !("toJSON" in Object.prototype) && !("toJSON" in Array.prototype);
const backlog = { entries: 0, bytes: 0 };
const refusedSubs = new Set();
/** `f(message)`: called when an append is refused because too many wait (a stuck tab holding the lock). */
export function onHistoryRefused(f) { refusedSubs.add(f); return () => refusedSubs.delete(f); }
/** The appends waiting now: for tests and metrics. */
export const historyBacklog = () => ({ ...backlog });
// (a refusal pauses the document's TimeTravel until a version can be kept whole: notebook/patch-history.js)
export const HISTORY_REFUSED = "your files are busy (another tab is changing them), so TimeTravel paused for this document: it resumes from the next version that can be saved in full. The document itself is saved";
export const HISTORY_TOO_LARGE = "this version is too large to keep in TimeTravel, so TimeTravel paused for this document: it resumes from the next version that can be saved in full. The document itself is saved";
// (said once by a phase-following store whose append the fence refuses for its phase: a board tab open across the
// journal's activation keeps saving the board but no longer its versions (board's note on #227))
export const HISTORY_STOPPED = "TimeTravel stopped recording in this tab: reload the board to keep its versions";
const BUSY = "your files are busy (another tab is changing them): not saved yet, tried again with your next change";
const BUSY_DELETE = "your files are busy (another tab is changing them)";
// (a deadline: LOCK_WAIT from when it is made, its signal aborted then unless the lock was had first; made when a
// save, clear or drop is asked for, so the time it spends queued counts too: the hardening review's LIMIT-9D7-1)
function deadlineOf() {
  const d = { ctl: new AbortController(), granted: false, timer: null };
  d.timer = setTimeout(() => { if (!d.granted) d.ctl.abort(); }, LOCK_WAIT.ms);
  return d;
}
// (`wait`: false, as long as it takes; true, a deadline from now; or a deadline made earlier)
function underLock(lockHeld, f, wait = false) {
  const locks = globalThis.navigator?.locks;
  if (lockHeld || !locks || typeof locks.request !== "function") return f();
  if (!wait) return locks.request(WORKSPACE_LOCK, { mode: "shared" }, f);
  const d = wait === true ? deadlineOf() : wait;
  // (had: the deadline stops; aborted first: the request withdrawn, never had, f never run)
  return locks.request(WORKSPACE_LOCK, { mode: "shared", signal: d.ctl.signal }, (l) => { d.granted = true; clearTimeout(d.timer); return f(l); })
    .catch((e) => { if (e?.name === "AbortError") throw Object.assign(new Error(BUSY), { busy: true }); throw e; })
    .finally(() => clearTimeout(d.timer));
}
async function primaryRefusal(db, fence) {
  if (!fence && !["sagebrush", "sagebrush-history", "sagebrush-board-history"].includes(db.name)) return null;
  let m;
  try {
    let pdb = await primaryDb(fence?.primary ?? PRIMARY);
    if (pdb === null) return fence ? "this browser's record of the workspace is missing: reload this page" : null;
    if (!pdb.objectStoreNames.contains("meta")) return UNREADABLE;
    try { m = await readMeta(pdb); }
    catch (e) {
      // (a connection closed under it (an upgrade, a deletion): once more, on a new one)
      if (e?.name !== "InvalidStateError") throw e;
      primaries.delete(fence?.primary ?? PRIMARY);
      pdb = await primaryDb(fence?.primary ?? PRIMARY);
      if (!pdb) return "this browser's record of the workspace is missing: reload this page";
      m = await readMeta(pdb);
    }
  } catch {
    return UNREADABLE;
  }
  const id = m.identity;
  if (!fence) return id ? "the workspace was set up after this was opened: reload this page" : null;
  if (!id || id.workspace !== fence.workspace || id.generation !== fence.generation) return "this browser's record of the workspace doesn't match its notebooks: reload this page";
  if (m.quarantine && (m.quarantine.state === "confirmed" || m.quarantine.state === "suspected")) return "this browser's copy of your workspace was lost or is missing changes: choose what to do first";
  if (m.resetting || m.purgeMain) return "this browser's workspace is being reset: wait for it, then reload";
  if (Array.isArray(m.fenceBlocked) && m.fenceBlocked.includes(db.name)) return "this browser's record of the workspace couldn't be written: reload this page";
  return null;
}
/** Whether the record `id` of the database `name` belongs to the workspace, its fence and its gates governing it
 * (design/workspace-durability.md A.3b): every notebook and its history; of the boards' history only the
 * workspace's own boards' ("local:" and the 12-hex ref): an example's, a board in the address or another site's
 * frame keep theirs whatever the workspace's state, deliberately. */
export function ownedByWorkspace(name, id) {
  // (sync's rows are the workspace's own in either history database, whatever a board id's pattern says: reset,
  // quarantine and deletion fence and clear them as they do its documents, F1)
  if (isSyncKey(id)) return true;
  if (name === "sagebrush-board-history") return /^(board:)?local:[0-9a-f]{12}(:|$)/.test(String(id));
  return true;
}
// (why a write is refused now by the page: its gate; or by the workspace whose store it is (api.ts nbStore). Asked before a
// write, and again in the write's own transaction, before its first put: what it says may change while the lock is waited for)
const refusal = (store) => saveGate?.() || store?.gate?.() || null;

function open(name, stores, onVersionChange, version = undefined) {
  return new Promise((resolve) => {
    try {
      let blocked = false;
      const r = knocking(name, version === undefined ? indexedDB.open(name) : indexedDB.open(name, version));
      r.onupgradeneeded = () => {
        for (const [store, opts] of Object.entries(stores)) if (!r.result.objectStoreNames.contains(store)) r.result.createObjectStore(store, opts ?? undefined);
      };
      r.onsuccess = () => {
        const db = r.result;
        if (blocked) return db.close();
        // Older notebook databases may already have independent token
        // stores. Upgrade from their actual version without replacing them.
        if (stores.pendingHistory && !db.objectStoreNames.contains("pendingHistory")) {
          db.close();
          resolve(open(name, stores, onVersionChange, db.version + 1));
          return;
        }
        // (a promise it gives is waited for: what must be in place before another tab's deletion goes on)
        db.onversionchange = () => {
          const held = onVersionChange?.(), close = () => db.close();
          if (held?.then) held.then(close, close); else close();
        };
        resolve(db);
      };
      r.onerror = () => resolve(null);
      r.onblocked = () => { blocked = true; resolve(null); };
    } catch { resolve(null); }
  });
}
/** @param {string} [name] @param {{ onVersionChange?: () => void }} [opts] */
export const openDb = (name = "sagebrush", { onVersionChange } = {}) => open(name, { notebooks: { keyPath: "id" }, files: null, pendingHistory: { keyPath: ["nb", "rev"] } }, onVersionChange);
/** @param {{ onVersionChange?: () => void }} [opts] */
export const openHistoryDb = ({ onVersionChange } = {}) => open("sagebrush-history", { history: { keyPath: ["nb", "time"] } }, onVersionChange);
// "sagebrush-board-history": "history", boards' TimeTravel (web/board/history.ts), by [board id, patch id]: apart from notebooks'.
/** @param {{ onVersionChange?: () => void }} [opts] */
export const openBoardHistoryDb = ({ onVersionChange } = {}) => open("sagebrush-board-history", { history: { keyPath: ["nb", "time"] } }, onVersionChange);
// "sagebrush-blobs": "blobs", file contents by their hash.  TimeTravel's
// journal keeps only the hashes of the files a session read; replay and the
// portable bundle find the bytes here.
/** @param {{ onVersionChange?: () => void }} [opts] */
export const openBlobDb = ({ onVersionChange } = {}) => open("sagebrush-blobs", { blobs: null }, onVersionChange);
// "sagebrush-share-sent": "records", this browser's records of first uploads whose share request it sent, by
// account|notebook (web/index.html, shareSent): its own database, so that no other one needs a version change.
/** @param {{ onVersionChange?: () => void }} [opts] */
export const openShareSentDb = ({ onVersionChange } = {}) => open("sagebrush-share-sent", { records: { keyPath: "key" } }, onVersionChange);

// A place's notebook (its id: "place:<place>:<path>") has a history here for each account: "of:<the account's hash>:<id>", and
// "of::<id>" for what was made with nobody signed in. So whatever waits to be written, cleared or renamed is still that
// account's when its turn comes, whoever is signed in by then. Under the id alone is what was kept before this, and what
// can't be told whose it is: nobody is shown that.
const OF = "of:";
/** @param {string} who an account's hash, or "" @param {string} id */
export const historyOfAccount = (who, id) => `${OF}${who}:${id}`;
/** The histories here of the notebook `id` (`under`: also of those in it, a folder): {name, who (null: not known), id}.
 * @param {IDBDatabase} db @param {string} id @returns {Promise<{ name: string, who: string | null, id: string }[]>} */
export function historiesOf(db, id, under = false) {
  return new Promise((ok, no) => {
    /** @type {{ name: string, who: string | null, id: string }[]} */ const out = [];
    const st = db.transaction("history", "readonly").objectStore("history");
    const names = (a, b, done) => {
      const r = st.openKeyCursor(IDBKeyRange.bound([a, ""], [b, "\uffff"]));
      r.onerror = () => no(r.error);
      r.onsuccess = () => {
        const c = r.result;
        if (!c) return done();
        const name = /** @type {[string, string]} */ (c.key)[0], m = /^of:([^:]*):([^]*)$/.exec(name), of = m ? m[2] : name;
        if (of === id || (under && of.startsWith(id + "/"))) out.push({ name, who: m ? m[1] : null, id: of });
        c.continue([name, "\uffff"]);
      };
    };
    names(id, under ? id + "/\uffff" : id, () => names(OF, OF + "\uffff", () => ok(out)));
  });
}
/** The snapshots of the history `id` (under its versions' name, with a number for a version's time). */
const snapsOf = (/** @type {string} */ id) => IDBKeyRange.bound([id, -Infinity], [id, ""], false, true);
/** What is kept here of the notebook `id` with no account named is given to those it's of: each version to the account `made`
 * says (signed-in.ts whoMade: both are asked once what is to be given is read, so for nothing made after); "" is `who`'s, the
 * one that is here now; null stays where nobody is shown it. Nothing is deleted.
 * `parted` (history.js) keeps every version whole as those it was made from go elsewhere.
 * @param {IDBDatabase} db @param {string} id @param {() => string} who @param {() => (at: number, out: boolean) => string | null} made
 * (any: the versions as they are stored, whose shape only history.js knows)
 * @param {(envs: any[], of: Map<string, string | null>, times: string[]) => Promise<Map<string, any>>} parted */
export async function settleHistory(db, id, who, made, parted) {
  const all = (/** @type {string} */ nb) => idb(db, "history", "readonly", (st) => st.getAll(IDBKeyRange.bound([nb, ""], [nb, "\uffff"])));
  const loose = [...(await all(id)).map((r) => ({ r, was: /** @type {string | null} */ (null) })), ...(await all(historyOfAccount("", id))).map((r) => ({ r, was: "" }))];
  if (!loose.length) return;
  /** @type {Map<string, string | null>} */ const of = new Map(), here = who(), by = made();
  for (const { r, was } of loose) { const w = r.env ? by(r.env.wall, was === "") : null; of.set(r.time, w === "" ? here : w); }
  if (!loose.some(({ r, was }) => of.get(r.time) !== was)) return;
  // (a version may be made from one that went to its account before)
  const others = [];
  for (const h of await historiesOf(db, id)) if (h.who) for (const r of await all(h.name)) { others.push(r.env); of.set(r.time, h.who); }
  const envs = await parted([...others, ...loose.map(({ r }) => r.env)].filter(Boolean), of, loose.flatMap(({ r }) => (r.env ? [r.time] : [])));
  /** @type {Set<string>} */ const told = new Set();
  await new IdbPatchStore(db, id).changed((st) => {
    for (const { r, was } of loose) {
      const env = envs.get(r.time) ?? r.env, to = r.env && !envs.has(r.time) ? null : (of.get(r.time) ?? null), nb = to === null ? id : historyOfAccount(to, id);
      if (to === was && env === r.env) continue;
      told.add(r.nb).add(nb);
      // (another tab may have done it meanwhile)
      const g = st.getKey([r.nb, r.time]);
      g.onsuccess = () => { if (g.result === undefined) return; if (nb !== r.nb) st.delete([r.nb, r.time]); st.put({ ...r, nb, env }); };
    }
    // (a snapshot has the text of all that was under its name; each is made anew as its history opens)
    for (const nb of told) st.delete(snapsOf(nb));
  });
  toldAnew(told, true);
}
/** Whether versions of the notebook `id` from before `at` are set aside here: kept with no account named, and shown to nobody.
 * (Once it's settled: settleHistory.)
 * @param {IDBDatabase} db @param {string} id @param {number} at @returns {Promise<boolean>} */
export function setAside(db, id, at) {
  return new Promise((ok, no) => {
    const r = db.transaction("history", "readonly").objectStore("history").openCursor(IDBKeyRange.bound([id, ""], [id, "\uffff"]));
    r.onerror = () => no(r.error);
    r.onsuccess = () => { const c = r.result; if (!c) ok(false); else if (c.value.env?.wall < at) ok(true); else c.continue(); };
  });
}
/** What the versions kept under a name are of, by the file's ending: a notebook's cells, or a text. */
const recordsOf = (/** @type {string} */ id) => (/\.ipynb$/i.test(id) ? ".ipynb" : ".text");
/** A history's name `id` once `from` has the name `to`. Where that makes a notebook a text file, or a text file a notebook, what
 * was kept can't be read as the other's: it stays beside the file, goes along with it, and is the file's again once it is what
 * it was. (A name no file has: nothing in a folder is called so.)
 * @param {string} id @param {string} from @param {string} to */
export function renamedHistory(id, from, to) {
  const was = recordsOf(from), is = recordsOf(to), own = id.slice(from.length), kept = own ? /^\/\u0001as(\.\w+)$/.exec(own)?.[1] : was;
  return !kept || was === is ? to + own : kept === is ? to : `${to}/\u0001as${kept}`;
}
/** The histories of `from`, and of what is in it if it's a folder, go on as those of `to`; those named in `open` have
 * gone there already, with the notebooks that a page has open: what is still here of them joins them. `who`'s, whose doing it is, go over what an earlier notebook of that name left;
 * any other account's go too where it has none of that name, and else both stay as they are.
 * @param {IDBDatabase} db @param {string} from @param {string} to @param {number} at when @param {string | undefined} who @param {Set<string>} open
 * @param {(id: string) => Promise<unknown>} settle settleHistory, of one notebook @param {boolean} first by who knows that it wasn't done before:
 * then what was typed just before, and written only since, goes over what was there too */
export async function renameHistories(db, from, to, at, who, open, settle, first = false) {
  const now = (/** @type {string} */ id) => renamedHistory(id, from, to);
  // (what is under the new name of one that has gone there is its own: given to whom it's of as it's opened, once theirs are there)
  const gone = new Set([...open].map((name) => now(name.replace(/^of:[^:]*:/, ""))));
  for (const id of new Set((await historiesOf(db, from, true)).flatMap((h) => [h.id, now(h.id)]))) if (!gone.has(id)) await settle(id);
  for (const h of await historiesOf(db, from, true)) await new IdbPatchStore(db, h.name).renameTo(h.who === null ? now(h.id) : historyOfAccount(h.who, now(h.id)), h.who !== who ? "free" : open.has(h.name) ? "beside" : first ? "over" : "again", at);
}

/** The SHA-256 of bytes, in hex (a 53-bit hash, "c53:...", where there is no crypto.subtle: not a secure context). */
export async function bytesHash(data) {
  if (globalThis.crypto?.subtle) {
    const d = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
    return [...d].map((b) => b.toString(16).padStart(2, "0")).join("");
  }
  let h1 = 0xdeadbeef ^ data.length, h2 = 0x41c6ce57 ^ data.length;
  for (let i = 0; i < data.length; i++) { h1 = Math.imul(h1 ^ data[i], 2654435761); h2 = Math.imul(h2 ^ data[i], 1597334677); }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return "c53:" + (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}
/** Keep bytes by their hash; resolves to the hash. */
export async function putBlob(db, data) {
  const hash = await bytesHash(data);
  if (db) {
    const have = await idb(db, "blobs", "readonly", (st) => st.getKey(hash)).catch(() => undefined);
    if (have === undefined) await idb(db, "blobs", "readwrite", (st) => st.put(data, hash)).catch((e) => console.warn("blobs:", e));
  }
  return hash;
}
export const getBlob = (db, hash) => idb(db, "blobs", "readonly", (st) => st.get(hash)).catch(() => undefined);
export function idb(db, store, mode, f) {
  return new Promise((resolve, reject) => {
    if (!db) return resolve(undefined);
    const tx = db.transaction(store, mode);
    const r = f(tx.objectStore(store));
    tx.oncomplete = () => resolve(r?.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error("transaction aborted"));
  });
}

// A detached journal's recovery and save already hold the workspace lock. Neither the history
// transaction nor the record write may queue behind an exclusive request waiting for that lock.
const lockedUpdates = new WeakSet();
/** `f()` with `stores` (IdbStore and IdbPatchStore instances: a JournalStore and its `patches`, say) writing as if their
 * caller holds the workspace's lock, for a caller that does hold it (the workspace's own verbs, inside lockedFor): their
 * saves, T1s and appends then never ask for it again, which would wait on that caller (a deadlock, or BUSY after
 * LOCK_WAIT).  Await every write's outcome inside `f`: one that runs on after `f` ends asks for the lock as usual.
 * The stores are let go when `f` settles, whatever it does; one already held by an enclosing heldFor stays held. */
export async function heldFor(stores, f) {
  const added = [];
  for (const s of stores) if (s && !lockedUpdates.has(s)) { lockedUpdates.add(s); added.push(s); }
  try {
    return await f();
  } finally {
    for (const s of added) lockedUpdates.delete(s);
  }
}

const tabId = Math.random().toString(36).slice(2);
let channel = null;
const channelSubs = new Set();
function getChannel() {
  if (!channel && typeof BroadcastChannel === "function") {
    channel = new BroadcastChannel("sagebrush-notebooks");
    channel.onmessage = (ev) => { if (ev.data?.from !== tabId) for (const f of channelSubs) f(ev.data); };
  }
  return channel;
}

const retiredConnections = new WeakSet();
export class IdbStore {
  /** A save that lands is told to every store of the notebook (subscribe), this page's too, and checked by revision. */
  get appliesSaves() { return true; }
  /** @param db an IndexedDB database from openDb(); @param id the notebook's id; @param initial its document if it is new;
   * `opts.journal`: the journal's store (web/notebook/journal.js), whose every save carries the journal's {j, hash}
   * and is written only in the phase "journal" (plan-sync-slice2-client r4 §1a, r9 §3.1a's T2) */
  constructor(db, id, initial = null, opts = {}) {
    this.db = db; this.id = admitId(id); this.initial = initial; this.journal = !!opts.journal;
    /** @type {null | (() => Promise<void>)} */
    this.onHistoryCommit = null;
    /** @type {{ rev?: number, updated?: number } | null} of the record last read, written or told of (bindLate) */
    this.last = null;
    // An editor may have been handed a pre-workspace connection directly.
    // Let the schema upgrade proceed and refuse writes from the old editor.
    if (db?.objectStoreNames && !db.objectStoreNames.contains("pendingHistory") && !db.onversionchange) {
      db.onversionchange = () => { retiredConnections.add(db); db.close(); };
    }
  }
  /** The stored record (undefined if none), the store bound to the fence read with it. */
  async loadRecord() {
    // (the document and the fence it belongs with, read in one transaction: the workspace this store writes into)
    const both = this.db ? await new Promise((ok, no) => {
      const tx = this.db.transaction("notebooks", "readonly"), st = tx.objectStore("notebooks"), d = st.get(this.id), f = st.get(FENCE);
      tx.oncomplete = () => ok({ doc: d.result, fence: f.result });
      tx.onerror = () => no(tx.error);
    }) : { doc: undefined, fence: undefined };
    if (this.fence === undefined) this.fence = fenceOf(both.fence);
    if (both.doc) this.last = { rev: both.doc.rev, updated: both.doc.updated };
    return both.doc;
  }
  /** A store that loaded before the workspace was set up (a first visit whose workspace came late, or in another tab),
   * bound to it now, so that what is typed in it is saved: only if the record is still the very one this store last
   * read, wrote or was told of, or it never had one and there is none.  (After a reset the records are gone: a store
   * that had one stays refused; one that never had any brings only what is new.)  Resolves whether it was bound. */
  async bindLate() {
    if (this.fence !== null || this.journal) return false;
    const now = await new Promise((ok, no) => {
      const tx = this.db.transaction("notebooks", "readonly"), st = tx.objectStore("notebooks"), d = st.get(this.id), f = st.get(FENCE);
      tx.oncomplete = () => ok({ doc: d.result, fence: f.result });
      tx.onerror = () => no(tx.error);
    }).catch(() => ({}));
    if (!fenceOf(now.fence) || !now.doc !== !this.last || now.doc?.rev !== this.last?.rev || now.doc?.updated !== this.last?.updated) return false;
    this.fence = fenceOf(now.fence);
    return true;
  }
  async load() {
    const doc = await this.loadRecord();
    if (doc) return doc;
    const fresh = { ...(this.initial ?? { name: "Untitled", mode: "python", cells: [] }), id: this.id };
    await this.save(fresh);
    return fresh;
  }
  /** Empty Trash takes the workspace lock exclusively. Keep it shared from the existence check
   * through the update, including a detached writer's recovery. Other writers can share it, so
   * still compare and swap against the revision that supplied the document. `turn`: the save's, if it was queued
   * (the journal store's queued). */
  updateExisting(change, { patches = null, recover = null, turn = null } = {}) {
    return underLock(false, async () => {
      let current = await this.loadRecord();
      if (!current) return { removed: true };
      if (patches) {
        lockedUpdates.add(this);
        lockedUpdates.add(patches);
      }
      try {
        if (recover) current = await recover();
        const doc = change(current);
        if (!doc) return { conflict: current };
        return await this.save({ ...doc, baseRev: current.rev ?? 0 }, { lockHeld: true, ...(turn ? { turn } : {}) });
      } finally {
        lockedUpdates.delete(this);
        if (patches) lockedUpdates.delete(patches);
      }
    }, true);
  }
  /** `opts.lockHeld`: the caller holds the workspace's lock already (the workspace's own verbs).  `opts.journal`
   * ({j, hash}, a journal store's only): T2, written only over a stored j no later than `j`; `{keep: true, hash}`
   * instead of j: the stored j kept (a save whose T1 was refused, 2c-1d-iii §1); `unjournaled`: the record's mark
   * (true or "too-large"), written with it, or none; `at` with `proof`: the versions the record's value is (its base's
   * proof, web/journal/store.js), written with it, or none (a value no version holds); `from` with `proof`, a marked
   * record's: the versions its value was merged with (its base's proof).  `opts.committed(rev)`: called as the write
   * commits, before any other store or tab is told of it and before any read that finds it resolves. */
  async save(doc, opts = {}) {
    if (!this.db) return "not saved: this browser has no storage";
    if (retiredConnections.has(this.db)) return "not saved: notebook storage changed, reload this page";
    // (a journal store writes nothing without the journal's word; any other store, nothing with it)
    const jw = opts.journal;
    if (this.journal !== !!jw || (jw && !((jw.keep === true || (Number.isSafeInteger(jw.j) && jw.j >= 0)) && typeof jw.hash === "string" && [undefined, false, true, "too-large"].includes(jw.unjournaled) && (!jw.markOnly || (jw.keep === true && jw.unjournaled === true)) && [jw.at, jw.from].every((a) => a === undefined || (Array.isArray(a) && a.length >= 1 && a.length <= 64 && a.every((t) => typeof t === "string" && t.length <= 200) && typeof jw.proof === "string"))))) return "not saved: this notebook's save didn't come through sync's journal: reload this page";
    // (refused while the page says so: the workspace quarantined, design/workspace-durability.md A.3)
    const gate = refusal(this);
    if (gate) return `not saved: ${gate}`;
    // (bound first, if it saves before it loaded; then the workspace's own word: CORR-56C-1; the word and the
    // write in one hold of the workspace's lock)
    if (this.fence === undefined) this.fence = fenceOf(await idb(this.db, "notebooks", "readonly", (st) => st.get(FENCE)).catch(() => undefined));
    let out;
    try {
    out = await underLock(opts.lockHeld || lockedUpdates.has(this), async () => {
    const why = await primaryRefusal(this.db, this.fence);
    if (why) return { refused: why };
    // read and write in one transaction: the compare and swap is atomic, and so is the fence's check
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction(notebookScope(this.db), "readwrite"), st = tx.objectStore("notebooks");
      let result = null;
      const fence = st.get(FENCE);
      fence.onsuccess = () => {
        // (a store saving before it loaded binds to the fence it finds now)
        if (this.fence === undefined) this.fence = fenceOf(fence.result);
        const why = refusal(this) || fenceRefusal(fence.result, this.fence, jw ? "journal" : "ok");
        if (why) result = { refused: why };
      };
      const get = st.get(this.id);
      get.onsuccess = () => {
        if (result?.refused) return;
        // (T2: never over a value the journal has later than this one's, so the store never moves back)
        // (the record marked alone, its value and revision kept (journal.js markRecord): no new revision, nothing told)
        if (jw?.markOnly) {
          if (get.result && !get.result.unjournaled) st.put({ ...get.result, unjournaled: jw.unjournaled });
          result = { marked: true };
          return;
        }
        const rec = (jw && !jw.keep && (get.result?.j ?? 0) > jw.j) ? null : nextRecord(get.result, doc, this.id, opts);
        if (!rec) result = { conflict: get.result };
        else {
          // The record and its full replay input survive or abort together.
          if (!jw && opts.autosaveId && opts.base) {
            tx.objectStore("pendingHistory").put({
              nb: this.id, rev: rec.rev, autosaveId: opts.autosaveId, base: { ...opts.base, cells: fitCells(opts.base.cells) }, doc: rec,
              // (a save of an agent's change: whose, {author, step}, for the version made of it)
              ...(opts.by ? { by: opts.by } : {}),
            });
          }
          st.put(rec);
          result = { rec };
          // (history's change token, in this transaction (web/history/tokens.ts): with no chain, the router resolves a
          // notebook's place through the index.  Any failure aborts the save, never a change left unrecorded)
          noteToken(tx, { ident: this.id, rev: rec.rev, kind: "notebook", chain: null }).catch(() => { try { tx.abort(); } catch {} });
        }
      };
      tx.oncomplete = () => { resolve(result); if (result?.rec) opts.committed?.(result.rec.rev); };
      tx.onerror = () => reject(tx.error);
      // (stopped without a request's error (out of room at its commit, or a handler that threw): not saved, said, never
      // a save left waiting (2c-1d-iii D1))
      tx.onabort = () => reject(tx.error ?? new Error("the write was stopped"));
    });
    }, true);
    } catch (e) {
      // (busy: rejected, so the editor keeps the change as not saved, says so, and sends it again with its next
      // flush; nothing was written, and the request for the lock was withdrawn, so nothing will be)
      if (e?.busy) throw Object.assign(new Error(e.message), { busy: true });
      throw e;
    }
    // (bound at most once, so this comes back here at most once)
    if (out.refused && (await this.bindLate())) return this.save(doc, opts);
    if (out.refused) return `not saved: ${out.refused}`;
    if (out.marked) return { marked: true };
    if (out.conflict) return { conflict: out.conflict };
    this.last = { rev: out.rec.rev, updated: out.rec.updated };
    getChannel()?.postMessage({ from: tabId, id: this.id, doc: out.rec });
    // (and to this tab's other stores of the notebook: a write through the workspace (an agent paired with this page,
    // workspace.write) reaches the notebook shown here as another tab's would; never the store that saved it)
    // (each on its own: one that throws is said and the rest still told; the save, already committed, still succeeds)
    for (const f of channelSubs) if (f.store !== this) try { f({ from: tabId, id: this.id, doc: out.rec }); } catch (e) { console.warn("notebook store:", e); }
    // History is a second database. Failure leaves the pending entry for
    // the next writer without changing the outcome of this record save.
    if (!jw && opts.autosaveId && this.onHistoryCommit) {
      try { await this.onHistoryCommit(); } catch (e) { console.warn("history: queued for retry", e); }
    }
    return { saved: "saved in this browser", rev: out.rec.rev };
  }
  subscribe(f) {
    if (!getChannel()) return () => {};
    const g = (m) => { if (m.id !== this.id) return; if (m.doc?.rev) this.last = { rev: m.doc.rev, updated: m.doc.updated }; f(m.doc); };
    g.store = this;
    channelSubs.add(g);
    return () => channelSubs.delete(g);
  }
}

// TimeTravel's patches for one notebook (a patchflow PatchStore): kept in
// IndexedDB, and passed to the other tabs that have the notebook open.
let historyChannel = null;
const historySubs = new Set();
// (the page and the journal may each bundle these stores. Wait for releases across both copies in this
// page, ignoring their later BroadcastChannel echoes. Patches and clears still travel as before)
const releases = globalThis[Symbol.for("sagebrush.historyReleases")] ??= { from: tabId, subs: new Set() };
function getHistoryChannel() {
  if (!historyChannel && typeof BroadcastChannel === "function") {
    historyChannel = new BroadcastChannel("sagebrush-history");
    historyChannel.unref?.(); // (Node's and Bun's: a test's process isn't kept alive by it)
    historyChannel.onmessage = (ev) => { if (ev.data?.from !== (ev.data?.acked ? releases.from : tabId)) for (const f of historySubs) f(ev.data); };
  }
  return historyChannel;
}
/** What is kept of these histories is another now: those open in the other tabs begin again from it (`here`: in this one too). */
function toldAnew(ids, here = false) {
  for (const id of ids) {
    const m = { from: tabId, id, clear: true };
    getHistoryChannel()?.postMessage(m);
    if (here) for (const f of historySubs) try { f(m); } catch (e) { console.warn("history:", e); }
  }
}
/** A patch received from the server and stored (sync 2c-3) told to this notebook's history in every tab, this one's
 * too (the sender may be the writer's tab): `id` is the history key, `env` the patch. */
export function tellHistory(id, env) {
  const m = { from: tabId, id, env };
  getHistoryChannel()?.postMessage(m);
  for (const f of historySubs) try { f(m); } catch (e) { console.warn("history:", e); }
}
// (TimeTravel's Clear, told in this tab too: a copy of the versions held elsewhere, a sign-out's say, goes with them)
const clearedHere = new Set();
/** `f(id, at)` when a history is cleared, in any tab, or when that is found at an append. `at`: the version it starts again
 * from, by which what was made before it and after it is told apart; undefined: not known. Returns off(). */
export function onHistoryCleared(f) {
  const g = (m) => { if (m.clear) f(m.id, m.at); };
  getHistoryChannel();
  historySubs.add(g); clearedHere.add(g);
  return () => { historySubs.delete(g); clearedHere.delete(g); };
}
// A CoCalc project's version is marked, beside its row and in the same transaction, until it is in the project:
// {nb: UNSAVED + id, time, owner: {project, account}}. Sign-out reads only the marks, which are few, to know what it
// would delete (#22262). A mark left behind costs a look at the project, never a version.
const UNSAVED = "unsaved:";
const FILE = "file:";
// How often a history was cleared: {nb: CLEARS + id, time: "", n, at, upTo}, beside its versions, counted up in the clear's own
// transaction. Whoever has read them (IdbPatchStore.mark) adds a version only while the count is still what it was then, in one
// transaction with that: so a tab that hears nothing (it sleeps, or was opened long ago) can't bring back what was forgotten.
// `at`: when; `upTo`: the last version the workspace itself had kept of the file by then (deleteAllowed's check says so).
const CLEARS = "clears:";
/** The histories in `db` with a marked version, all their versions with them: [{id, marks: [{time, owner}], envs}]. */
export function unsavedHistories(db) {
  return new Promise((ok, no) => {
    const tx = db.transaction("history", "readonly"), st = tx.objectStore("history"), found = new Map();
    const marks = st.getAll(IDBKeyRange.bound([UNSAVED, ""], [UNSAVED + "\uffff", ""]));
    marks.onsuccess = () => {
      for (const { nb, time, owner } of marks.result) {
        const id = nb.slice(UNSAVED.length);
        if (!found.has(id)) {
          const h = { id, marks: [], envs: [] }, rows = st.getAll(IDBKeyRange.bound([id, ""], [id, "\uffff"]));
          rows.onsuccess = () => { h.envs = rows.result.map((r) => r.env); };
          found.set(id, h);
        }
        found.get(id).marks.push({ time, owner });
      }
    };
    tx.oncomplete = () => ok([...found.values()]);
    tx.onabort = () => no(tx.error ?? new Error("the history couldn't be read"));
  });
}
/** unsavedHistories of this browser, over a connection of its own (the page's may be closed by now). */
export async function readUnsavedHistories() {
  if (!globalThis.indexedDB) return [];
  const db = await openHistoryDb();
  if (!db) throw new Error("the history couldn't be opened");
  try { return await unsavedHistories(db); } finally { db.close(); }
}
/** Debt released by an ack of history `id` (a drop: null): told to every writer sharing the budget, in every
 * tab.  No `env`: never a patch to the history's subscribers.  Wait for this tab's writers. */
export function tellAcked(id, db = "sagebrush-history", sender = null) {
  const m = { from: releases.from, id, db, acked: true }, waiting = [];
  getHistoryChannel()?.postMessage(m);
  for (const f of releases.subs) try { const p = f(m, sender); if (p) waiting.push(p); } catch (e) { console.warn("history:", e); }
  return Promise.all(waiting);
}
export class IdbPatchStore {
  /** `opts.journal`: the journal's hooks (web/notebook/journal.js): `t1(st, row, intent)`, run in each append's own transaction
   * (the patch's row and the journal's rows written together, T1), and `drop(st)`, in a drop's; with them every write
   * is in the phase "journal" only, and each append's outcome is had from `appended(time)`. */
  constructor(db, id, opts = {}) {
    this.db = db; this.id = admitId(id); this.owned = !db || ownedByWorkspace(db.name, id);
    // (the last Clear, as the versions were read: another object once there was one since; undefined: not read)
    /** @type {{ n: number, at: number, upTo?: number } | undefined} */ this.mark = undefined;
    this.countClears = false;
    this.journal = opts.journal ?? null; this.t1s = new Map();
    // (the versions not kept, their history having been cleared meanwhile; `lost`: told of each)
    this.lost = null;
    // (`whole(env)`: a version whose own were not cleared but went to another name or account: as it's kept then, made from
    //  none; null: it isn't)
    this.whole = null;
    // (`opts.owner()`: the {project, account} a version made now is to be saved for, null for none: UNSAVED above)
    this.owner = opts.owner ?? null;
    // (`opts.followPhase`, for a writer whose saves are the same before and after the journal's activation (boards'
    // TimeTravel until 2c-1b, plan-sync-slice2-client r4 §2): its phase is the fence's when it was first read,
    // "journal" or "ok", and stays that: a store bound before the activation is refused after it, as any other)
    this.followPhase = !!opts.followPhase && !this.journal; this.boundPhase = undefined;
    // (set by the journal's store (web/journal/store.js): the save's intent for the append under way, and whether this
    // tab may write and mutate the notebook now)
    /** @type {unknown} */ this.intent = undefined;
    /** @type {(() => boolean) | undefined} */ this.writerOK = undefined;
    /** @type {(() => boolean) | undefined} */ this.mutateOK = undefined;
  }
  // (the phase this store's writes go in)
  get phase() { return this.journal ? "journal" : this.followPhase ? (this.boundPhase ?? "ok") : "ok"; }
  // (the fence this store is bound to, from the first one read; a phase-following store's phase with it)
  bindFence(f) {
    this.fence = fenceOf(f);
    if (this.followPhase && this.boundPhase === undefined) this.boundPhase = f?.phase === "journal" ? "journal" : "ok";
  }
  // (a phase-following store's append refused because it was bound before the journal's activation, the fence
  // `f` now in "journal": said once, to onHistoryRefused's listeners, never again for this store.  Any other
  // refusal (a reset, a quarantine, storage that couldn't be read) is said by the notices that are for it, not as
  // this one's "reload": board's N1 on 7e4ddd5b)
  stopped(f) {
    if (!this.followPhase || this.stopSaid || this.phase !== "ok" || f?.phase !== "journal") return;
    this.stopSaid = true;
    for (const f of refusedSubs) try { f(HISTORY_STOPPED); } catch {}
  }
  /** An append's outcome, once its transaction has ended: a journal store's {j} or {refused}, any other's {kept: true}
   * or {refused} (the fence, the workspace's word or the database said no, after the append was queued).  Asked for
   * right after the append returned true: an append refused at once (false), or one whose outcome was already had,
   * is {refused}. */
  appended(time) {
    const t = this.t1s.get(time);
    return t ? t.p : Promise.resolve({ refused: "that version wasn't kept" });
  }
  // (the promise of an append's outcome, made when it is asked for, settled when its transaction ends)
  expect(time) {
    let settle;
    const p = new Promise((ok) => { settle = ok; });
    const t = { p, settle: (v) => { if (this.t1s.get(time) === t) this.t1s.delete(time); settle(v); } };
    this.t1s.set(time, t);
    return t;
  }
  // (one queue, in the order they were asked for, for append, clear and drop: none overtakes another, and each
  // tells the other tabs at its turn, so they hear them in that order too: the correctness review's CORR-511-1)
  queue(f) {
    const p = (this.appending ?? Promise.resolve()).then(f);
    this.appending = p.catch(() => {});
    return p;
  }
  // (refused, said, by the page's gate or the fence; a history the workspace doesn't own, never)
  async allowed() {
    if (!this.owned) return;
    if (this.fence === undefined) this.bindFence((await idb(this.db, "history", "readonly", (st) => st.get([FENCE, ""])).catch(() => undefined))?.fence);
    const why = refusal(this) || (await primaryRefusal(this.db, this.fence)) || fenceRefusal((await idb(this.db, "history", "readonly", (st) => st.get([FENCE, ""])).catch(() => undefined))?.fence, this.fence, this.phase);
    if (why) throw new Error(`not done: ${why}`);
  }
  // Read a single revision at a time. A queue of notebooks with outputs
  // and attachments can be much larger than the editor's working set.
  async pending(main, through) {
    return idb(main, "pendingHistory", "readonly", st => st.get(pendingRange(this.id, through)));
  }
  // An opener must observe both the end of replay and the record at
  // that point in one snapshot. Otherwise a newer save can jump the queue.
  // Read the full record only when no unprocessed revision remains.
  pendingOrRecord(main, after) {
    return new Promise((resolve, reject) => {
      const tx = main.transaction(["pendingHistory", "notebooks"], "readonly");
      const range = IDBKeyRange.bound([this.id, after], [this.id, Infinity], true);
      const next = tx.objectStore("pendingHistory").get(range);
      let record;
      next.onsuccess = () => {
        if (!next.result) record = tx.objectStore("notebooks").get(this.id);
      };
      tx.oncomplete = () => resolve({ row: next.result, record: record?.result });
      tx.onabort = () => reject(tx.error ?? new Error("history snapshot stopped"));
    });
  }
  // A crash after the history commit leaves an already-kept id. Delete
  // only the same entry: a recreated notebook can reuse a revision.
  async acknowledge(main, entry) {
    await new Promise((resolve, reject) => {
      const tx = main.transaction("pendingHistory", "readwrite");
      const st = tx.objectStore("pendingHistory"), key = [this.id, entry.rev], r = st.get(key);
      r.onsuccess = () => { if (r.result?.autosaveId === entry.autosaveId) st.delete(key); };
      tx.oncomplete = () => resolve(undefined);
      tx.onabort = () => reject(tx.error ?? new Error("history acknowledgement stopped"));
    });
  }
  range(id = this.id) { return IDBKeyRange.bound([id, ""], [id, "\uffff"]); }
  /** The versions in `ids` (a Set) are in the project: their marks go (after any append still queued). */
  saved(ids) {
    if (!this.db || !this.owner) return;
    this.queue(() => idb(this.db, "history", "readwrite", (st) => {
      const r = st.getAllKeys(this.range(UNSAVED + this.id));
      r.onsuccess = () => { for (const k of r.result) if (ids.has(k[1])) st.delete(k); };
    })).catch(() => {});
  }
  /** The latest version's id stored here (any tab's; the journal's own patches, which aren't versions, passed
   * over), or null (S6: the state before an agent's change, not kept again when it is that version's). */
  async latestVersionTime() {
    if (!this.db) return null;
    return new Promise((ok) => {
      const r = this.db.transaction("history", "readonly").objectStore("history").openCursor(this.range(), "prev");
      r.onsuccess = () => { const c = r.result; if (!c) return ok(null); if (c.value?.env?.meta?.journal) return c.continue(); ok(c.value?.time ?? null); };
      r.onerror = () => ok(null);
    });
  }
  /** The patches stored here that `has(time)` doesn't know, oldest first. `from`, a snapshot (loadFrom): of those after it;
   *  null where the versions up to it aren't the ones it is of any more.
   *  @param {(time: string) => boolean} has @param {{ n: number, at: string } | null} [from] */
  async others(has, from = null) {
    if (!this.db) return [];
    return new Promise((ok, no) => {
      const tx = this.db.transaction("history", "readonly"), st = tx.objectStore("history"), got = [];
      const keys = st.getAllKeys(from ? IDBKeyRange.bound([this.id, from.at], [this.id, "\uffff"], true) : this.range()), upTo = from && st.count(IDBKeyRange.bound([this.id, ""], [this.id, from.at]));
      keys.onsuccess = () => { for (const k of keys.result) if (!has(k[1])) got.push(st.get(k)); };
      tx.oncomplete = () => ok(upTo && upTo.result !== from.n ? null : got.map((r) => r.result.env));
      tx.onabort = () => no(tx.error);
    });
  }
  /** Whether the patch `time` is stored here (S6: a classic append's outcome, read back once `appending` settles: its
   * write is refused, by the fence or the workspace, without an answer). */
  async has(time) {
    if (!this.db) return false;
    return (await idb(this.db, "history", "readonly", (st) => st.getKey([this.id, time])).catch(() => undefined)) !== undefined;
  }
  /** What this browser knows of the file this notebook is (history.js: which of its versions, no text of them), or that kept
   * now (a caller's: in its turn, one page at a time). Apart from the versions: a Clear leaves it. */
  async file(now = undefined) {
    if (!this.db) return undefined;
    const row = await idb(this.db, "history", now ? "readwrite" : "readonly", (st) => (now ? st.put({ nb: FILE + this.id, time: "", file: now }) : st.get([FILE + this.id, ""])));
    return row?.file;
  }
  // (the count of clears as the versions are read with it, or a clear counted here)
  trackClears() { this.countClears = true; }
  marked(row) {
    if (!this.countClears) return;
    const n = row?.n ?? 0;
    if (this.mark?.n !== n) this.mark = { n, at: row?.at ?? 0, upTo: row?.upTo };
  }
  /** A tab asleep during a clear or another tab's edits may have missed every notice. */
  async changedSince(last) {
    if (!this.db || !this.mark) return false;
    return new Promise((ok, no) => {
      const tx = this.db.transaction("history", "readonly"), st = tx.objectStore("history");
      const clears = st.get([CLEARS + this.id, ""]), top = st.openKeyCursor(this.range(), "prev");
      tx.oncomplete = () => ok((clears.result?.n ?? 0) !== this.mark.n || top.result?.primaryKey[1] !== last);
      tx.onabort = () => no(tx.error);
    });
  }
  async loadInitial() {
    // (the rows and the fence they belong with, in one transaction)
    const both = this.db ? await new Promise((ok, no) => {
      const tx = this.db.transaction("history", "readonly"), st = tx.objectStore("history"), r = st.getAll(this.range()), f = st.get([FENCE, ""]), c = this.countClears ? st.get([CLEARS + this.id, ""]) : null;
      tx.oncomplete = () => ok({ rows: r.result, fence: f.result?.fence, clears: c?.result });
      tx.onerror = () => no(tx.error);
    }) : { rows: [], fence: undefined };
    if (this.fence === undefined) this.bindFence(both.fence);
    this.marked(both.clears);
    const rows = both.rows ?? [];
    return { patches: rows.map((r) => r.env), hasMore: false };
  }
  // Snapshots of a history of many versions (patch-history.js: a text's, a board's): the document at one of them, so that
  // a page begins there and not with the first. A row among its versions', {nb, time, snap}, `time` a number, not a text:
  // how many versions there are up to that one, itself too. No range of texts has it, and what deletes a history whole
  // takes it along. Only ever a shortcut: `snap` is {form: 1, at, env, doc, sum} (the version's id, what is kept of it but
  // for its patch, the document and its sum), and it is used only while exactly so many versions are before it.
  snapRange(id = this.id, below = null) { return below === null ? snapsOf(id) : IDBKeyRange.bound([id, -Infinity], [id, below], false, true); }
  /** The versions since the last snapshot that has `least` after it and is of `most` versions at most, or all of them (`from`
   *  null); `to`, a snapshot: those up to that one, and only a snapshot before it. All as it is at one moment.
   *  @param {{ least?: number, most?: number, to?: { n: number, at: string } | null }} [o] */
  async loadFrom({ least = 0, most = Infinity, to = null } = {}) {
    if (!this.db) return { patches: [], from: null };
    const wrap = (r) => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
    const tx = this.db.transaction("history", "readonly"), st = tx.objectStore("history"), end = to ? to.at : "\uffff", bad = [];
    const rowsAfter = (at) => IDBKeyRange.bound([this.id, at], [this.id, end], at !== "");
    const [f, clears, keys] = await Promise.all([wrap(st.get([FENCE, ""])), this.countClears ? wrap(st.get([CLEARS + this.id, ""])) : null, wrap(st.getAllKeys(this.snapRange(this.id, to ? to.n : null)))]);
    if (this.fence === undefined) this.bindFence(f?.fence);
    let got = null;
    for (const k of keys.reverse()) {
      const n = k[1];
      if (typeof n !== "number" || n > most) continue;
      const { snap } = (await wrap(st.get(k))) ?? {};
      if (snap?.form !== 1 || typeof snap.at !== "string" || typeof snap.doc !== "string" || snap.env?.time !== snap.at) { bad.push(k); continue; }
      // (one was put in among those it is of, or some of them are gone)
      if (to && snap.at >= to.at) continue;
      const [upTo, itself, after] = await Promise.all([wrap(st.count(IDBKeyRange.bound([this.id, ""], [this.id, snap.at]))), wrap(st.getKey([this.id, snap.at])), wrap(st.count(rowsAfter(snap.at)))]);
      if (upTo !== n || !itself) { bad.push(k); continue; }
      if (after < least) continue;
      const envs = (await wrap(st.getAll(rowsAfter(snap.at)))).map((r) => r.env), known = new Set([snap.at, ...envs.map((e) => e?.time)]);
      // (one made on a version from before it)
      if (envs.some((e) => (e?.parents ?? []).some((p) => !known.has(p)))) continue;
      got = { patches: [{ ...snap.env, isSnapshot: true, snapshot: snap.doc }, ...envs], from: { n, at: snap.at, sum: snap.sum } };
      break;
    }
    got ??= { patches: (await wrap(st.getAll(rowsAfter("")))).map((r) => r.env), from: null };
    if (bad.length) this.dropSnaps(bad);
    if (!to) this.marked(clears);
    return got;
  }
  /** Snapshots that are of no use any more (all of this history's), taken away. */
  dropSnaps(keys = null) {
    if (this.db) this.queue(() => idb(this.db, "history", "readwrite", (st) => { if (!keys) return st.delete(this.snapRange()); let r; for (const k of keys) r = st.delete(k); return r; })).catch((e) => console.warn("history:", e));
  }
  /** One kept, if the versions up to `at` are the `n` it is of, now too, and none was since `last` (another tab's). The last
   *  one there is then, or null.
   *  @param {number} n @param {{ at: string, env: object, doc: string, sum: string }} snap @param {number} last
   *  @returns {Promise<{ n: number, at: string } | null>} */
  putSnap(n, { at, env, doc, sum }, last = 0) {
    return this.queue(async () => {
      if (!this.db || this.journal || (await this.allowed().then(() => false, () => true))) return null;
      return underLock(!this.owned || lockedUpdates.has(this), async () => {
        if (this.owned && (await primaryRefusal(this.db, this.fence))) return null;
        return new Promise((ok) => {
          const tx = this.db.transaction("history", "readwrite"), st = tx.objectStore("history"), f = st.get([FENCE, ""]);
          let is = null;
          f.onsuccess = () => {
            if (this.owned && fenceRefusal(f.result?.fence, this.fence, this.phase)) return;
            const c = st.count(IDBKeyRange.bound([this.id, ""], [this.id, at])), k = st.getKey([this.id, at]), other = st.openCursor(IDBKeyRange.bound([this.id, last], [this.id, ""], true, true), "prev");
            other.onsuccess = () => {
              const o = other.result?.value;
              if (o?.snap?.form === 1) is = { n: o.time, at: o.snap.at };
              else if (c.result === n && k.result) { is = { n, at }; st.put({ nb: this.id, time: n, snap: { form: 1, at, env, doc, sum } }); }
            };
          };
          tx.oncomplete = () => ok(is);
          tx.onabort = () => ok(null);
        });
      });
    });
  }
  append(env, earliest = "") {
    // (not while the page refuses saves, nor when the fence says no, checked in the write's own transaction)
    if (!this.db || (this.owned && refusal(this))) return false;
    // (a journal store's: one at a time per version)
    if (this.journal && (typeof env?.time !== "string" || this.t1s.has(env.time))) return false;
    // (bounded: past HISTORY_BACKLOG, refused and said, never queued)
    // (kept while it waits as its JSON text alone, made now: what is charged is what is held, however the caller
    // changes the envelope later, and whatever its shape; parsed only at its turn.  Plain JSON data only: one
    // that isn't (a buffer, a Map, a class's object) would be kept as something else, or cost more than its
    // text: refused.  the hardening review's LIMIT-9D7-2 and LIMIT-5B7-1)
    // (its text's length known first, without writing it: no larger than what the backlog can still take; said,
    // as too large for TimeTravel at all, or as the files being busy)
    const alone = Math.floor((HISTORY_BACKLOG.bytes - ENTRY_OVERHEAD) / 2);
    const room = Math.floor((HISTORY_BACKLOG.bytes - backlog.bytes - ENTRY_OVERHEAD) / 2);
    // (one walk, bounded by what the backlog can take; refused too large with something waiting, a second walk,
    // bounded by one entry's limit alone, tells "too large for TimeTravel" from "the files are busy")
    const inert = prototypesClean() ? inertJson(env, this.owned ? room : alone) : SHAPE;
    if (!inert.ok) {
      console.warn("history: an entry that isn't plain JSON data, or too large to wait, not kept");
      if (inert.reason === "too-large") {
        const why = room >= alone || !this.owned || inertJson(env, alone).reason === "too-large" ? HISTORY_TOO_LARGE : HISTORY_REFUSED;
        for (const f of refusedSubs) try { f(why); } catch {}
      }
      return false;
    }
    // (the copy written, which no hook can change; its text as long as measured, or not kept)
    // (the copy written by this module's own writer, not JSON.stringify, so that no hook can run, whatever was put
    // on a prototype while it was read, and the text is what was measured (the correctness review's CORR-C05-2); the prototypes'
    // check before the walk stays as a defence)
    const text = writeJson(inert.snap);
    if (text.length !== inert.size) return false;
    const time = env.time, intent = this.intent, owner = this.owner?.() ?? null, mark = this.mark;
    env = undefined;
    let size = 0;
    if (this.owned) {
      size = 2 * text.length + ENTRY_OVERHEAD;
      if (backlog.entries + 1 > HISTORY_BACKLOG.entries || backlog.bytes + size > HISTORY_BACKLOG.bytes) {
        for (const f of refusedSubs) try { f(HISTORY_REFUSED); } catch {}
        return false;
      }
      backlog.entries++;
      backlog.bytes += size;
    }
    // (a journal store's: its outcome expected only once it is admitted, so every refusal before is said by the
    // return alone, and nothing waits on an outcome that never comes (the hardening review's LIMIT-208, item 1)); its T1
    // in journalTx, with the save's intent ({srev, value}, journal.js: set by the store for the one append a save makes)
    if (this.journal) {
      const t1 = this.expect(time);
      this.queue(async () => {
        const env = JSON.parse(text);
        const out = await this.journalTx((st) => this.journal.t1(st, { nb: this.id, time: env.time, env }, intent));
        t1.settle(out);
        // (told to the other tabs only once its T1 has committed)
        if (out.j !== undefined) getHistoryChannel()?.postMessage({ from: tabId, id: this.id, env });
      }).catch((e) => { t1.settle({ refused: `not kept: ${e?.message ?? e}` }); console.warn("history:", e); }).finally(() => { if (this.owned) { backlog.entries--; backlog.bytes -= size; } });
      return true;
    }
    // (in order, each after the workspace's word on it, for an owned record, the word and the write in one hold
    // of the workspace's lock (held already by a caller inside heldFor); its outcome settled when its transaction
    // ends: {kept: true} once the row is written, else {refused}, never left waiting)
    const t = this.expect(time);
    this.queue(async () => {
      let env = JSON.parse(text);
      if (this.owned && this.fence === undefined) this.bindFence((await idb(this.db, "history", "readonly", (st) => st.get([FENCE, ""])).catch(() => undefined))?.fence);
      await underLock(!this.owned || lockedUpdates.has(this), async () => {
      const why = this.owned ? await primaryRefusal(this.db, this.fence) : null;
      if (why) { t.settle({ refused: why }); return; }
      await new Promise((ok) => {
        const tx = this.db.transaction("history", "readwrite"), st = tx.objectStore("history"), clears = mark && st.get([CLEARS + this.id, ""]), f = st.get([FENCE, ""]);
        let out = null;
        // (what it started again from: its first version)
        const cleared = () => { out = { refused: "the history was cleared meanwhile", cleared: true }; st.openKeyCursor(this.range()).onsuccess = (e) => { out.at = e.target.result?.primaryKey[1]; }; };
        f.onsuccess = () => {
          if (this.fence === undefined) this.bindFence(f.result?.fence);
          const refused = this.owned ? fenceRefusal(f.result?.fence, this.fence, this.phase) : null;
          if (refused) { out = { refused }; return this.stopped(f.result?.fence); }
          // (a version made from none too, which nothing below would stop)
          if (clears && (clears.result?.n ?? 0) !== mark.n) return cleared();
          // (made from versions that are no longer there: the history was cleared meanwhile, in another tab. Kept, it
          //  could never be read again: its author makes it anew from what is there now, NotebookHistory clearedElsewhere)
          const put = () => {
            let left = env.parents?.length ?? 0;
            if (!left) return write();
            for (const p of env.parents) st.getKey([this.id, p]).onsuccess = (e) => {
              if (e.target.result === undefined && !out) {
                const own = this.whole?.(env);
                if (own) { env = own; return write(); }
                cleared();
              }
              if (!--left && !out) write();
            };
          };
          const write = () => {
            // (refused at once, too: said as any other)
            try {
              st.put({ nb: this.id, time: env.time, env });
              if (owner) st.put({ nb: UNSAVED + this.id, time: env.time, owner });
              out = { kept: true };
            } catch (e) { console.warn("history:", e); tx.abort(); }
          };
          // The ready editor and a loader can both offer this save before
          // either hears a broadcast. Claim it inside the append transaction.
          const id = env.meta?.autosaveId;
          if (!id || typeof id !== "string") return put();
          // A generated save cannot precede its creation clock, even
          // when another writer advanced it to follow a later parent.
          // Older callers provide no lower bound, so check the full range.
          const range = IDBKeyRange.bound([this.id, earliest], [this.id, "\uffff"]);
          const r = st.openCursor(range, "prev");
          r.onsuccess = () => {
            const c = r.result;
            if (!c) return put();
            if (c.value.env?.meta?.autosaveId === id) out = { duplicate: c.value.env };
            else c.continue();
          };
        };
        tx.oncomplete = () => {
          t.settle(out ?? { refused: "that version wasn't kept" });
          // (its versions from before are nobody's to save now, whether or not the other tab's word has come yet)
          if (out?.cleared) { for (const f of clearedHere) f({ id: this.id, clear: true, at: out.at }); this.lost?.(out.at); }
          ok(undefined);
          // A subscriber can immediately base its next edit on this patch.
          if (out?.kept) getHistoryChannel()?.postMessage({ from: tabId, id: this.id, env, ...(mark && { clears: mark.n }) });
        };
        tx.onabort = () => { t.settle({ refused: `not kept: ${tx.error?.message ?? "the write was stopped"}` }); ok(undefined); };
        tx.onerror = () => { console.warn("history:", tx.error); };
      });
      });
    }).catch((e) => { t.settle({ refused: `not kept: ${e?.message ?? e}` }); console.warn("history:", e); }).finally(() => { if (this.owned) { backlog.entries--; backlog.bytes -= size; } });
    return true;
  }
  /** A journal store's write (T1: an append's, or a pending value's, web/notebook/journal.js): `fn(st)` in a history
   * transaction of its own, after the workspace's word, the two in one hold of the workspace's lock, and only if the
   * fence, read in that same transaction, is this store's in the phase "journal" (the hardening review's CORR-208, item 2).
   * Resolves `fn`'s outcome once the transaction has committed ({j}), or {refused}/{conflict} with nothing written. */
  async journalTx(fn) {
    if (this.owned && this.fence === undefined) this.bindFence((await idb(this.db, "history", "readonly", (st) => st.get([FENCE, ""])).catch(() => undefined))?.fence);
    return underLock(!this.owned || lockedUpdates.has(this), async () => {
      const why = this.owned ? refusal(this) || (await primaryRefusal(this.db, this.fence)) : null;
      if (why) return { refused: why };
      await JOURNAL_TX_HOOK.beforeTx?.(this);
      let out = null;
      await new Promise((ok) => {
        const tx = this.db.transaction("history", "readwrite"), st = tx.objectStore("history"), f = st.get([FENCE, ""]);
        const stop = () => { try { tx.abort(); } catch {} };
        f.onsuccess = () => {
          if (this.fence === undefined) this.bindFence(f.result?.fence);
          const refused = this.owned ? refusal(this) || fenceRefusal(f.result?.fence, this.fence, this.phase) : null;
          if (refused) { out = { refused }; stop(); return; }
          fn(st).then((r) => { out = r; if (r?.j === undefined) stop(); }, (e) => { out = { refused: e?.refusal ?? `not kept: ${e?.message ?? e}`, ...(e?.debt ? { debt: e.debt } : {}), ...(e?.name === "QuotaExceededError" ? { quota: true } : {}) }; stop(); });
        };
        tx.oncomplete = () => ok(undefined);
        // (stopped, or failed: nothing of it written, whatever `fn` had said)
        // (the history database out of room: said as such, so the save's record is still written, marked (2c-1d-iii §1))
        tx.onabort = () => { if (!out || out.j !== undefined) out = { refused: `not kept: ${tx.error?.message ?? "the write was stopped"}`, ...(tx.error?.name === "QuotaExceededError" ? { quota: true } : {}) }; ok(undefined); };
        tx.onerror = () => {};
      });
      return out ?? { refused: "not kept" };
    });
  }
  subscribe(f) {
    const g = (m) => {
      // A late broadcast from the previous history must not put that patch in the new session.
      if (m.id === this.id && m.env && (!this.mark || (m.clears ?? 0) === this.mark.n)) f(m.env);
    };
    getHistoryChannel();
    historySubs.add(g);
    return () => historySubs.delete(g);
  }
  /** Called on a release in this database (tellAcked), with whether it was this history's own ack. */
  onAcked(f) {
    // (ackedUpTo already resumed the sending store directly)
    const g = (m, sender) => { if (sender !== this && m.acked && (m.db ?? "sagebrush-history") === this.db?.name) return f(m.id === this.id); };
    getHistoryChannel();
    historySubs.add(g);
    releases.subs.add(g);
    return () => { historySubs.delete(g); releases.subs.delete(g); };
  }
  /** Called when another tab clears this notebook's history. */
  onClear(f) {
    const g = (m) => { if (m.id === this.id && m.clear) f(m.at); };
    getHistoryChannel();
    historySubs.add(g);
    return () => historySubs.delete(g);
  }
  /** `opts.lockHeld`: the caller holds the workspace's lock already. `opts.first(last)`: the version the history starts
   * again from, made and stored in the deletion's own transaction (`last`: the last id deleted, or null), so that no
   * version of anyone's is there before it. */
  clear(opts = {}) {
    return this.deleteQueued(opts, true);
  }
  /** The notebook has another name now: its versions are kept under `id` from here on, those so far too, over what an
   *  earlier notebook of that name left (`where` "free": only if nothing is there; "beside": with what is there, as also where
   *  something was made there since it was renamed, `at`; "again": "over", by who can't know if it was done before); all of them, or none (then it rejects, and they stay where they are).
   *  After the appends asked for before it. (No journal store's: its rows are the document's.)
   *  @param {string} id @param {"over" | "again" | "free" | "beside"} [where] @param {number} [at] */
  renameTo(id, where = "over", at = Date.now()) {
    id = admitId(id);
    return this.queue(async () => {
      if (!this.db || this.journal || id === this.id) return;
      let taken = false, clears;
      await this.changed((st) => {
        const go = (over = false) => {
          // (its clears go along, on from those of the other where both were cleared)
          const mine = st.get([CLEARS + this.id, ""]), its = st.get([CLEARS + id, ""]);
          its.onsuccess = () => {
            const a = mine.result, b = its.result;
            clears = [a?.n ?? 0, a && b ? Math.max(a.n, b.n) + 1 : (a ?? b)?.n ?? 0];
            if (a) { st.put({ ...a, nb: CLEARS + id, n: clears[1], at: Math.max(a.at, b?.at ?? 0) }); st.delete([CLEARS + this.id, ""]); }
          };
          // A snapshot only belongs with the history it was taken from. Keep it on a move,
          // discard both sets when the versions of two files are put together.
          st.delete(this.snapRange(id));
          if (over || where === "free") {
            const snaps = st.openCursor(this.snapRange());
            snaps.onsuccess = () => { const c = snaps.result; if (!c) return; st.put({ ...c.value, nb: id }); c.delete(); c.continue(); };
          } else st.delete(this.snapRange());
          for (const mark of ["", UNSAVED]) {
            if (over) st.delete(this.range(mark + id));
            const r = st.openCursor(this.range(mark + this.id));
            r.onsuccess = () => { const c = r.result; if (!c) return; st.put({ ...c.value, nb: mark + id }); c.delete(); c.continue(); };
          }
        };
        if (where === "beside") return go();
        if (where === "free") { const r = st.getKey(this.range(id)); r.onsuccess = () => { if (r.result === undefined) go(); else taken = true; }; return; }
        // (a version's id begins with when it was made. None here from before the rename: a page before did it already, and what
        //  it brought is there)
        const then = at.toString(36).padStart(11, "0"), since = st.getKey(IDBKeyRange.bound([id, then], [id, "\uffff"])), older = st.getKey(IDBKeyRange.bound([this.id, ""], [this.id, then]));
        older.onsuccess = () => go(since.result === undefined && (where === "over" || older.result !== undefined));
      });
      if (taken) return;
      const was = this.id;
      this.id = id;
      // (the same object: nothing was cleared by this. Cleared since it was read: that is still to be found)
      if (this.mark) this.mark.n = this.mark.n === clears?.[0] ? clears[1] : NaN;
      toldAnew([was, id]);
    });
  }
  /** `f(st)` in a transaction of its own, with the workspace's word and lock, and its fence read there; it rejects, with nothing
   *  changed, where one of them says no.
   *  @param {(st: IDBObjectStore) => void} f */
  async changed(f) {
    await this.allowed();
    await underLock(!this.owned || lockedUpdates.has(this), async () => {
      const why = this.owned ? await primaryRefusal(this.db, this.fence) : null;
      if (why) throw new Error(`not done: ${why}`);
      await new Promise((ok, no) => {
        const tx = this.db.transaction("history", "readwrite"), st = tx.objectStore("history"), r = st.get([FENCE, ""]);
        let refused = null;
        r.onsuccess = () => {
          refused = this.owned ? fenceRefusal(r.result?.fence, this.fence, this.phase) : null;
          if (!refused) f(st);
        };
        tx.oncomplete = () => (refused ? no(new Error(`not done: ${refused}`)) : ok(undefined));
        tx.onabort = () => no(new Error(`not done: ${tx.error?.message ?? "the write was stopped"}`));
      });
    });
  }
  /** Forget this notebook's history without telling anyone (the notebook was deleted). */
  drop(opts = {}) {
    return this.deleteQueued(opts, false, true);
  }
  // (in the queue, in the order asked for; its deadline from when it was asked: refused once it passes, even
  // while still queued behind appends waiting for the lock, and its turn then does nothing, so it can never
  // delete afterwards: the hardening review's LIMIT-9D7-1)
  deleteQueued(opts, tell, dropping = false) {
    // (a journal store's history is cleared or dropped only by the notebook's writer here (the hardening review): a read-only tab's
    // never, whatever its page does)
    // (asked when it is asked for, and again at its turn in the queue: it may have changed meanwhile (the hardening review's P2))
    const notWriter = () => this.journal && (this.mutateOK ?? this.writerOK)?.() === false;
    const NOT = "not done: this notebook is open for editing in another tab of this browser";
    if (notWriter()) return Promise.reject(new Error(NOT));
    const timed = !(opts.lockHeld || !this.owned) && typeof globalThis.navigator?.locks?.request === "function";
    const d = timed ? deadlineOf() : null;
    const turn = this.queue(async () => {
      if (d?.ctl.signal.aborted) return;
      if (notWriter()) throw new Error(NOT);
      const began = {};
      const released = await this.deleteAllowed(opts, d ?? false, dropping, began);
      if (tell) {
        const m = { from: tabId, id: this.id, clear: true, at: began.at };
        getHistoryChannel()?.postMessage(m);
        for (const f of clearedHere) f(m);
      }
      return released;
    }).then(async (released) => {
      // (after commit, outside the lock and the queue: a rebuilding history can itself await the queue)
      if (released) await tellAcked(null, this.db.name);
    });
    if (!d) return turn;
    const expired = new Promise((_, no) => d.ctl.signal.addEventListener("abort", () => no(new Error(`not done: ${BUSY_DELETE}`)), { once: true }));
    turn.catch(() => {});
    expired.catch(() => {});
    return Promise.race([turn, expired]).finally(() => clearTimeout(d.timer));
  }
  // (asked first, without the lock; then the workspace's word again and the deletion, in one hold of it)
  async deleteAllowed(opts, wait, dropping, began = {}) {
    await this.allowed();
    return underLock(opts.lockHeld || !this.owned, async () => {
      const why = this.owned ? await primaryRefusal(this.db, this.fence) : null;
      if (why) throw new Error(`not done: ${why}`);
      // A file may have changed names since the question was asked. Check with moves excluded.
      if (opts.check) { const n = await opts.check(); if (typeof n === "number") began.upTo = n; if (wait && wait.ctl.signal.aborted) throw new Error(BUSY_DELETE); }
      return this.deleteChecked(dropping, opts.first, began);
    }, wait).catch((e) => { throw e?.busy ? new Error(`not done: ${BUSY_DELETE}`) : e; });
  }
  // (the rows deleted only if the fence, read in the same transaction, still allows it)
  async deleteChecked(dropping, first, began = {}) {
    if (!this.db) return;
    let released = false;
    const why = await new Promise((ok, no) => {
      const tx = this.db.transaction("history", "readwrite"), st = tx.objectStore("history"), clears = st.get([CLEARS + this.id, ""]), f = st.get([FENCE, ""]);
      let refused = null, row;
      f.onsuccess = () => {
        refused = this.owned ? fenceRefusal(f.result?.fence, this.fence, this.phase) : null;
        if (refused) return;
        if (dropping) st.delete([CLEARS + this.id, ""]);
        else if (this.countClears) st.put((row = { nb: CLEARS + this.id, time: "", n: (clears.result?.n ?? 0) + 1, at: Date.now(), ...(began.upTo !== undefined && { upTo: began.upTo }) }));
        const start = first && ((last) => {
          const plain = inertJson(first(last), Math.floor((HISTORY_BACKLOG.bytes - ENTRY_OVERHEAD) / 2));
          if (!plain.ok) return; // (too large for one: none, as any other version of that size)
          const env = JSON.parse(writeJson(plain.snap)), owner = this.owner?.() ?? null;
          st.put({ nb: this.id, time: env.time, env });
          if (owner) st.put({ nb: UNSAVED + this.id, time: env.time, owner });
          began.at = env.time;
        });
        const remove = () => { st.delete(this.snapRange()); st.delete(this.range()); st.delete(this.range(UNSAVED + this.id)); };
        if (!start) remove();
        else st.openKeyCursor(this.range(), "prev").onsuccess = (e) => { const last = e.target.result?.primaryKey[1] ?? null; remove(); start(last); };
        // (a journal store's drop takes the document's journal rows with it, charges and all, or nothing goes; a clear
        // keeps them: its jseq only ever rises)
        if (this.journal && dropping) this.journal.drop(st).then((freed) => { released = freed; }, (e) => {
          refused = `its journal's rows couldn't be dropped (${e?.message ?? e})`;
          try { tx.abort(); } catch {}
        });
      };
      tx.oncomplete = () => { if (!refused) this.marked(row); ok(refused); };
      // (stopped: nothing of it done, said (the hardening review's CORR-208, item 3))
      tx.onabort = () => ok(refused ?? `the deletion was stopped (${tx.error?.message ?? "aborted"})`);
      tx.onerror = () => {};
    });
    if (why) throw new Error(`not done: ${why}`);
    return released;
  }
}
