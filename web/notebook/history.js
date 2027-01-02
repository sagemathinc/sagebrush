// TimeTravel: a notebook's edit history, as patchflow patches on records in
// the format of CoCalc's Jupyter documents (cocalc-ai: jupyter/redux/sync.ts,
// primary keys type and id, string column input):
//
//   {type: "settings", kernel: "python3" | "sagemath" | "magma" | "matlab" | "ir" | "cpython" | "gnur" | "octave"}
//   {type: "cell", id, pos, input, cell_type: "code" | "markdown" | "raw"}
//
// Outputs are not kept: only what was typed.  Each change is a patch with its
// parents (diff-match-patch for the text of a cell), so the history is
// compact, any version can be rebuilt, and the patches could be sent to CoCalc
// as they are.  Patches are kept by a PatchStore (IdbPatchStore: this
// browser's IndexedDB, shared by the tabs that have the notebook open); the
// history itself is patch-history.js's, shared with boards.
//
// The execution journal (design/timetravel-replay.md) is in the same history,
// in patches marked {meta: {journal: true}}, which are not versions:
//
//   {type: "session", id: sid, t, seed?, startup: [clock values], files:
//    [[path, sha256]], ms (to start), kernel: "browser" | "local", version,
//    incomplete?}    an interpreter started (seed: its entropy, absent when
//                    reproducible randomness is off)
//   {type: "run", id: sid:n, sid, n, kind: "code" | "interact", at (the
//    version when it was asked for), atAutosave?, cell?, code?, src (hash of the code),
//    mode, repl?, iid?, values?, unkept?, t, ms, out (hash of its output), clock?,
//    overflow?, status?: "interrupted", foreign?, reads?}   (foreign: another
//    notebook's run in the same interpreter, its code inline; reads: the
//    versions of the page's files whose own bytes it read, web/shims/fs.ts
//    origins ("s:<path>": one its session started with; else a file
//    record's tok): a bundle carries only those, notebook/bundle-blobs.mjs)
//                    (unkept: an interact's controls not journaled in full,
//                    {name: "password" (kept as "") | "upload" (each file's
//                    content kept as "")})
//   {type: "file", id: sid:n, sid, n, t, path, hash | null, tok?}   a file put or deleted (tok: that version's)
//
// A run's code is the cell's input at version `at` (or `code`, for the
// console's).  Only hashes of files are kept; their bytes are elsewhere.
import { NO_VERSIONS, PatchHistory, createImmerDbCodec, decodePatchId, authoredTooLarge, AUTHORED_PAYLOAD_MAX } from "./patch-history.js";
export { authoredTooLarge, AUTHORED_PAYLOAD_MAX };
import { dbMerge3, mergeDbStrings } from "./db-merge3.ts";
import { attachmentNotes, mergeRecord, mergedRecord } from "../../src/exact-json.ts";
import { diffMain, encodePatchId, makeClientId, mergeStrings3, MemoryPatchStore } from "patchflow";
import { BUNDLE } from "./bundle.js";
export { NO_VERSIONS, decodePatchId };
// (this module is the sagebrush-history.js bundle: boards load the shared history from it)
export { PatchHistory, createImmerDbCodec };
// (and the notebook journal's, loaded with it: notebook/journal.js, given the page's stores)
export { journalClasses, pageControls, switchJournal, TAKEOVER, TAKEOVER_FAILED, DOC_SYNC, arrivingSay, STILL_ARRIVING } from "./journal.js";
// (the journal's store for any kind, for a board page, which loads this bundle lazily: web/journal/store.js)
export { journalStoreClasses, hashOf } from "../journal/store.js";

export const SCHEMA = { primaryKeys: ["type", "id"], stringCols: ["input"] };
// (every notebook's history merges concurrent heads exactly, as CoCalc's Jupyter does: cocalc-ai's dbMerge3
// (db-merge3.ts) as the codec's merge3 (plan-exact-only r1: no mode, no other rule).  patchflow reads it each time it
// computes a value; a linear history (one writer) reads the same with or without it (test-merge-mode-chain.mjs))
const plain = createImmerDbCodec(SCHEMA);
const records3 = dbMerge3((s) => plain.fromString(s), (d) => plain.toString(d), SCHEMA);
// (a cell's attachments and the notes of their numbers (cellRecord) are two fields: merged as one, so that no note is ever
//  put on another side's number)
const noted = (d) => d.get({ type: "cell" }).some((c) => c.numbers);
/** The lines to merge of each of `sides` (the base first; each its records), a number that one says nothing of as another has it. */
const linesOf = (sides) => {
  const known = new Map();
  for (const r of sides.flat()) if (r.type === "cell" && r.numbers && r.attachments) known.set(r.id, [...(known.get(r.id) ?? []), mergeRecord(r)]);
  return sides.map((rs) => rs.map((r) => JSON.stringify(mergeRecord(r, r.type === "cell" ? known.get(r.id) : undefined))).join("\n"));
};
const recordsIn = (lines) => lines.split("\n").filter((l) => l !== "").map((l) => JSON.parse(l));
const codec = {
  ...plain,
  merge3(base, a, b, ancestors) {
    if (![base, a, b].some(noted)) return records3(base, a, b, ancestors);
    const [l0, la, lb, ...more] = linesOf([base, a, b, ...(ancestors ?? [])].map((d) => recordsIn(plain.toString(d))));
    return plain.fromString(recordsIn(mergeDbStrings({ ...SCHEMA, base: l0, a: la, b: lb, ...(ancestors ? { ancestors: more } : {}) })).map((r) => JSON.stringify(mergedRecord(r))).join("\n"));
  },
};
/** The notebook histories' codec (for tests: test-merge-mode-chain.mjs). */
export const notebookCodec = codec;
// (the merges outside the patch graph, CoCalc's way (plan-exact-only r1): the store's and the editor's)
/** The store's merge of a notebook's records (journal.js notebookKind.apply): db-merge3.ts's own mergeDbStrings over
 * them, `b` the later side.  Never a clash. */
export function exactRecords3(base, a, b) {
  const [l0, la, lb] = linesOf([base, a, b]);
  return recordsIn(mergeDbStrings({ ...SCHEMA, base: l0, a: la, b: lb })).map(mergedRecord);
}
/** An edit of a text (base -> local) merged into a newer version of it (base -> remote), as cocalc-ai's mergeText
 * (sync/editor/generic/string-merge3.ts at 0b8b7547, written here from its rules, not copied): nothing either side
 * added is lost. */
export function mergeText({ base, local, remote }) {
  if (local === remote || base === remote) return local;
  if (base === local) return remote;
  return mergeStrings3({ base, a: remote, b: local });
}
// (a position in `from` as a position in `to`, by their diff (UTF-16 units, as a textarea's): kept within text both
// have; at the start of a deleted run for a position inside it; for text inserted exactly at it, before that text if
// `before`, else after it)
function mapPos(diffs, pos, before) {
  let x = 0, y = 0;
  for (const [op, text] of diffs) {
    if (op === 0) {
      if (pos < x + text.length || (pos === x + text.length && before)) return y + pos - x;
      x += text.length; y += text.length;
    } else if (op === -1) {
      if (pos < x + text.length) return y;
      x += text.length;
    } else {
      if (pos === x && before) return y;
      y += text.length;
    }
  }
  return y + pos - x;
}
/** The editor's merge of an unsaved edit (notebook.js applyRemote, through the store's mergeText): mergeText's text,
 * and the selection [start, end] in `local` mapped onto it.  Insertion affinity: a caret stays after the text it
 * follows, with text inserted exactly at it after it; a selection's ends keep text inserted exactly at them outside
 * it. */
export function mergeTextAt({ base, local, remote, sel }) {
  const text = mergeText({ base, local, remote });
  if (!sel || text === local) return { text, sel };
  const d = diffMain(local, text);
  const [s, e] = sel;
  return { text, sel: s === e ? [mapPos(d, s, true), mapPos(d, s, true)] : [mapPos(d, s, false), mapPos(d, e, true)] };
}
// (one kernel name per mode, both ways: a fallback runtime's mode (CPython, GNU R, GNU Octave) has its own, so a
// journaled notebook in it reads back in it; without one it was kept as Python, and the store refused its first save,
// #18342)
const KERNEL = { python: "python3", sage: "sagemath", magma: "magma", matlab: "matlab", r: "ir", cpython: "cpython", gnur: "gnur", octave: "octave" };
const MODE = { python3: "python", sagemath: "sage", magma: "magma", matlab: "matlab", ir: "r", cpython: "cpython", gnur: "gnur", octave: "octave" };

function cellRecord(c, i) {
  // (a Markdown or raw cell's attachments are part of its content: restored with it (raw: #21909))
  // (and the notes of its numbers that JSON doesn't keep (src/exact-json.ts), which are in its metadata otherwise)
  const own = (c.type === "markdown" || c.type === "raw") && !!c.attachments, numbers = own ? "numbers" in c ? c.numbers : attachmentNotes(c) : null;
  return { type: "cell", id: c.id, pos: i, input: c.code ?? "", cell_type: c.type === "markdown" || c.type === "raw" ? c.type : "code",
           ...(own ? { attachments: c.attachments } : {}), ...(numbers ? { numbers } : {}) };
}
/** A notebook document (web/notebook/types.ts) as records. */
export function toRecords(doc) {
  let d = codec.fromString("");
  d = d.set({ type: "settings", kernel: KERNEL[doc.mode] ?? "python3" });
  (doc.cells ?? []).forEach((c, i) => (d = d.set(cellRecord(c, i))));
  return d;
}
/** A notebook document's records as a plain array (settings, then cells): what exactRecords3 merges. */
export const recordsOf = (doc) => [...toRecords(doc).get({ type: "settings" }), ...toRecords(doc).get({ type: "cell" })];
/** A plain array of records as a notebook document (no outputs). */
export function docOfRecords(records) {
  let d = codec.fromString("");
  for (const r of records) d = d.set(r);
  return fromRecords(d);
}
/** Records as a notebook document (no outputs). */
export function fromRecords(d) {
  const kernel = d.getOne({ type: "settings" })?.kernel;
  // (by position, then id: cells at one position (two devices' inserts) in one order on every device)
  const cells = d.get({ type: "cell" }).slice().sort((a, b) => (a.pos ?? 0) - (b.pos ?? 0) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map((r) => (r.cell_type === "markdown" || r.cell_type === "raw"
      ? { id: r.id, type: r.cell_type, code: r.input ?? "", ...(r.attachments ? { attachments: r.attachments, ...(r.numbers || attachmentNotes(r) ? { numbers: r.numbers ?? null } : {}) } : {}) }
      : { id: r.id, code: r.input ?? "" }));
  return { mode: MODE[kernel] ?? "python", cells };
}
// (a record's canonical text: keys sorted at every depth, arrays in order, so any change anywhere in it is a change. A
//  replacer list of the top-level keys applies at every depth, so it dropped every nested key: a Markdown cell's
//  attachments (their names and MIME types) all compared equal, and an attachment-only edit kept the old bytes)
//  (a value with toJSON, a Date's, is taken as JSON.stringify takes it, so nothing it would keep is lost)
const sortedDeep = (v) => {
  if (v && typeof v.toJSON === "function") v = v.toJSON();
  return Array.isArray(v) ? v.map(sortedDeep)
    : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sortedDeep(v[k])])) : v;
};
const canon = (r) => JSON.stringify(sortedDeep(r ?? null));

/** A short hash of a text (cyrb53), e.g. a run's code. */
export function textHash(s) {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

// (exact: two versions have one key only when their records are the same, character for character)
const keyOfRecords = (records) => textHash(records.map(canon).join("\n"));
// (what a notebook says, whatever its cells' ids: one written by a program may have none, and get others in each tab)
const contentKey = (doc) => keyOfRecords([{ kernel: KERNEL[doc.mode] ?? "python3" }, ...(doc.cells ?? []).map((c, i) => cellRecord({ ...c, id: i }, i))]);
// (a page says by a lock of this name that the versions made here with that client id are of a notebook it still has open)
const OPEN = "sagebrush-history-open:";
// (the content key of the last version an agent's change kept for a notebook, in this browser, any tab: S6's
// "before" not kept again when another tab's history hasn't merged that version yet)
const KEPT = "sb-tt-kept:";
const lastKept = (id) => { try { const v = JSON.parse(localStorage.getItem(KEPT + id) ?? "null"); return v && typeof v.key === "string" && typeof v.time === "string" ? v : null; } catch { return null; } };
const setLastKept = (id, v) => { try { localStorage.setItem(KEPT + id, JSON.stringify(v)); } catch {} };

// (what is typed while a notebook's history is cleared belongs to the notebook, not to the object that shows it: the page
//  can leave the notebook and be back with another one before the Clear has ended. By the store's id)
const opened = new Set(), held = new Map();
// (every one under way in this page, till what was typed meanwhile is stored: a sign-out waits for them, whichever store
//  shows the notebook, and the page's bundles may each have these classes: web/cocalc/history-recorder.js)
const clears = globalThis[Symbol.for("sagebrush.historyClears")] ??= new Set();

export class NotebookHistory extends PatchHistory {
  /** @param store a patchflow PatchStore, with clear() */
  constructor(store) {
    super(store, codec);
    this.unsure = new Map(); // (versions made here whose rows aren't known to be stored: time -> {doc, base, meta, late})
    this.recovered = new Map(); // (versions made again after another tab's Clear, or held during one: time -> patch)
    this.working = 0; this.shut = false; this.since = "";
    this.dated = false; this.when = null; // (dated: when what is made into a version now was typed or read)
    store.lost = (at) => void this.clearedElsewhere(at);
  }
  /** For a history whose versions go to the accounts they're of, by when each was typed, and to the names the notebook has: one
   * made later than it was typed is of that time (`wall`), and one whose own went elsewhere meanwhile is kept, whole. */
  keepDated() {
    this.dated = true;
    this.store.lost = () => void this.clearedElsewhere();
    const append = this.store.append;
    this.store.append = (env, from) => append.call(this.store, this.when === null ? env : { ...env, wall: this.when }, from);
    this.store.whole = (env) => {
      const mine = this.unsure.get(env.time);
      return mine && env.time > this.since ? rooted(env, mine.doc, codec) : null;
    };
    return this;
  }
  get key() { return this.store.id === undefined ? this.store : `${this.store.db?.name}\n${this.store.id}`; }
  /** The Clear under way for this notebook, by whichever object. */
  get clearing() { return held.get(this.key) ?? null; }
  async init() {
    if (!this.shut && this.store.id !== undefined) opened.add(this);
    return super.init();
  }
  saved(ids) { for (const t of ids) this.recovered.delete(t); super.saved(ids); }
  close() {
    opened.delete(this);
    this.shut = true;
    this.leave?.();
    // The page has switched notebooks. Detach its UI now, but keep the old
    // graph for the autosaves already waiting for the authored patch.
    // (a Clear under way: closed once it has ended, and what was typed meanwhile is a version)
    if (this.working) { this.listeners.clear(); return; }
    const pending = this.pendingKeep;
    if (pending && pending.session === this.session && pending.gen === this.gen && pending.edits.length) {
      pending.closing = true;
      this.listeners.clear();
      return;
    }
    super.close();
  }
  // (the versions other tabs have stored, whether or not they were told here yet. The notebook closed meanwhile, and its
  //  database with it: nothing is to be taken any more, and that is no error)
  async takeStored() {
    await this.store.appending;
    try {
      const latest = await this.store.latestVersionTime();
      if (!latest || !this.session || (this.editTimes().includes(latest) && !this.partly())) return;
      const { patches } = await this.store.loadInitial();
      this.session?.applyRemoteBatch(patches);
    } catch (e) { if (!this.shut || e?.name !== "InvalidStateError") throw e; }
  }
  // The editor, an opener and a headless agent can all arrive after
  // the same record put. Serialize their reads of the committed head.
  // Each append also checks the id in its own IndexedDB transaction.
  async drain(main, { through = Infinity, finish, reconcile } = {}) {
    const run = async () => {
      await this.takeStored();
      if (!this.session) throw new Error("TimeTravel closed during replay");
      let seen, after = -1;
      for (;;) {
        const { row, record } = reconcile
          ? await this.store.pendingOrRecord(main, after)
          : { row: await this.store.pending(main, through), record: undefined };
        if (!row) return reconcile ? reconcile(record) : finish?.();
        seen ??= new Set(this.editTimes().map(t => this.metaOf(t)?.autosaveId).filter(Boolean));
        if (!seen.has(row.autosaveId)) {
          if (!this.head()) await this.keepVersion(row.base);
          await this.keepVersion(row.doc, { ...row.by, autosaveId: row.autosaveId });
          seen.add(row.autosaveId);
        }
        // The append is durable. A failed acknowledgement must not
        // prevent the opener from reconciling a later file write. Advance
        // for this pass only. The next drain retries cleanup by ID.
        try { await this.store.acknowledge(main, row); }
        catch (e) {
          if (!reconcile) throw e;
          console.warn("history: acknowledgement queued for retry", e);
        }
        after = row.rev;
      }
    };
    const locks = globalThis.navigator?.locks;
    return locks ? locks.request("sagebrush-history-replay:" + this.store.id, run) : run();
  }
  /** Record what was typed on this page (at `at`, if not now: dated) as a version (nothing if nothing was): `base` is the document the page's
   * `doc` derives from, exactly (what it loaded, or last took from elsewhere or saved).  The version is the three-way
   * merge of `base`, the head and `doc`, so a change the head has and the page doesn't show yet is kept, never
   * recorded back out (William's reverted edit, Nov 13: a lagging device's run recorded its stale text over another's
   * typing); a base older than that is no base (test-record-base.mjs, row 0).  No base: refused. */
  record(doc, base, meta, at) {
    if (!base) throw new Error("history: a version needs the document its edit was made from");
    // (typed while a Clear runs: a version made now would follow one that is about to be forgotten, and go with it. It
    //  is made as soon as the Clear has ended: holding. Not a journal's: a save waits for its answer)
    if (this.clearing && !this.store.journal) {
      if (!this.shut) this.clearing.edits.push({ doc: toRecords(doc), base: base.noVersions ? null : toRecords(base), meta, at: at ?? Date.now() });
      return null;
    }
    return this.recordAt(at, doc, base, meta);
  }
  recordAt(at, doc, base, meta) { return this.dating(at, () => this.recordNow(doc, base, meta)); }
  /** What `f` makes here into versions is of `at`: dated. (One that takes its time is waited for before the next.) */
  dating(at, f) {
    if (!this.dated || at === undefined) return f();
    const was = this.when, back = () => { this.when = was; };
    this.when = at;
    let p;
    try { p = f(); } finally { if (typeof p?.then !== "function") back(); }
    return typeof p?.then === "function" ? p.finally(back) : p;
  }
  recordNow(doc, base, meta) {
    if (!this.session) return null;
    // An authored result can already be displayed while its patch waits for
    // IndexedDB. Keep only the versioned fields of overlapping autosaves.
    const pending = this.pendingKeep;
    if (pending?.session === this.session && pending.gen === this.gen) {
      if (pending.closing) return null;
      const before = base.noVersions ? null : toRecords(base);
      pending.edits.push({ doc: toRecords(doc), before, meta });
      return null;
    }
    const cur = this.committed(), next = this.mergedWith(doc, base);
    if (!meta?.autosaveId || this.paused || this.tail || this.admit) return this.asked(this.commit(next, meta), next, cur, meta);
    if (next.isEqual(this.committed())) return null;
    const { env, earliest } = this.classicEnvelope(next, meta);
    if (this.store.append(env, earliest) === false) { this.refused(env.time); return null; }
    this.asked(env, next, cur, meta);
    this.session.applyRemote(env);
    return env;
  }
  // (kept until its row is: refused because the history was cleared meanwhile, it's made again, clearedElsewhere)
  // (`how`: "as is", not merged with what is there then; "between" two others, where it can't be made again)
  asked(env, doc, base, meta, how) {
    const { store } = this, time = env?.time;
    if (!time || store.journal || !store.t1s?.has(time)) return env;
    const mine = { doc, base, meta, late: false, at: this.when ?? env.wall, how };
    this.unsure.set(time, mine);
    void store.appended(time).then((out) => { if (out?.cleared) mine.late = true; else this.unsure.delete(time); });
    return env;
  }
  // A child queued before IndexedDB settles must name the same parent
  // whichever tab wins. Use the save's creation clock and identity, with
  // the usual logical clock floor above its parents.
  classicEnvelope(next, meta) {
    const preview = this.session.previewCommit(next, { meta });
    this.session.cancelPreview(preview);
    const id = meta?.autosaveId;
    if (!id) return { env: { ...preview, time: encodePatchId(decodePatchId(preview.time).timeMs, makeClientId()) }, earliest: "" };
    const wall = Number(id.split(".")[2]);
    const stamped = Number.isSafeInteger(wall) && wall >= 0;
    const ms = stamped ? wall : preview.wall;
    return {
      earliest: stamped ? encodePatchId(ms, id) : "",
      env: { ...preview, wall: ms, time: encodePatchId(Math.max(ms, this.seenMs() + 1), id) },
    };
  }
  // A notebook that is a file somewhere, open in several tabs, browsers and programs at once: each of its versions is a
  // notebook that was somewhere, the file as read or an editor as typed, and never one put together here.
  // Whether what is read from the file is news is told by the file's own version, never by its text, which may come back:
  // this browser keeps a list of the file's versions it knows, in the order the file had them, and enters a save there before
  // it is sent. So what a page reads that another one read or wrote before, however late, is known; and what isn't known has
  // its place in that order.
  //   seen: {v (the file's version), k (what it said), t (the TimeTravel version that is), on (the one it was written over,
  //          where a page here wrote it), read (t was made as it was read), id (its save's)}
  //   out:  {id, sum (the text's hash), k, t, on, past (what was known after that one)}, what is being written
  //   back: the TimeTravel version made last that isn't the file's newest: as a page took the file's text in place of what was
  //         typed in it, or of a read whose place nothing told
  /** The editor's notebook, as it is now: a version if it isn't what was typed here last, nor the file as `shown` in it now. */
  typed(doc, shown) {
    const now = contentKey(doc);
    if (this.clearing && now !== this.lastHere && !(shown && contentKey(shown) === now)) {
      // (made once the Clear has ended, as record's)
      if (!this.shut) { this.lastHere = now; this.clearing.edits.push({ doc: toRecords(doc), base: null, at: Date.now(), how: "as is" }); }
      return null;
    }
    if (!this.session || now === this.lastHere) return null;
    // (what was typed here gave way to the file's: that's the notebook again)
    if (shown && contentKey(shown) === now) return this.chosen(doc);
    this.lastHere = now;
    const env = this.keepAsIs(doc, now);
    if (env) this.mine = env.time;
    return env;
  }
  /** The file taken in place of what was typed here: a version again after that, if there's none. */
  chosen(doc) {
    const k = (this.lastHere = contentKey(doc));
    return this.withFile((file) => {
      const l = this.editTimes(), i = l.indexOf(this.mine), same = i < 0 ? null : l.slice(i).findLast((t) => this.keyAt(t) === k);
      this.mine = i < 0 || same ? null : this.keepBefore(l[i + 1] ?? null, this.mine, doc);
      file.back = this.mine ?? same ?? file.back;
    });
  }
  /** The file as it is opened here: the newest version, but where that is another open page's, which may be on its way to the
   * file, or where the file is known to have changed since. */
  opened(doc) {
    const k = (this.lastHere = contentKey(doc));
    this.begun = true;
    return this.withFile(async ({ seen }) => {
      const t = this.head();
      if (!t || (this.keyAt(t) !== k && (seen.at(-1)?.k ?? k) === k && !(await this.isOpen(t)))) this.keepAsIs(doc, k);
      for (const s of seen) if (!s.t && s.k === k) s.t = this.head();
    });
  }
  /** The file was read: its version `v` is `text`, the notebook `doc`. A version of its own, if no page here knows that one.
   * As the read was asked: `since`, the file's version this page had, and `asked`, the TimeTravel versions known here.
   * `current()`: the file's version now. */
  read(doc, text, v, since, asked, current) {
    const k = contentKey(doc), sum = textHash(text);
    return this.withFile(async (file) => {
      const { seen, out } = file;
      let s = seen.find((x) => x.v === v);
      if (!s) {
        const mine = out.find((x) => x.sum === sum);
        if (mine) s = this.landed(file, mine, v);
        // (the first that's known of it: opened() sees to it; or it has another name now, and says the same)
        else if (this.at ? k === this.at.k && !seen.some((x) => x.v === this.at.v) : !seen.length && !this.begun) seen.push((s = { v, k, t: this.at?.t ?? null }));
        else s = await this.news(file, { v, k, t: null }, doc, since, asked, current);
      }
      // (this page had `since` before it: one of the two was put in a wrong place, when nothing said which came first)
      const i = seen.indexOf(s), j = seen.findIndex((x) => x.v === since);
      if (i < j) seen.splice(j, 0, ...seen.splice(i, 1));
      this.reached(seen, s);
    });
  }
  /** `doc`, as `text`, is about to be written over the file's version `on`. Resolves, once every page here can know, with
   * what's to be told of the answer: the file's version then, or null where nothing was written. */
  async saving(doc, text, on) {
    const k = contentKey(doc), mine = { k, sum: textHash(text), on, t: null, id: makeClientId() };
    await this.withFile(({ seen, out }) => {
      // (typed after what it goes over; else it's put back over that now, or over something nobody here has read)
      const over = seen.find((x) => x.v === on), from = (over ? over.t : this.head()) ?? "", l = this.editTimes();
      for (let i = l.length - 1; i >= 0 && l[i] >= from && !mine.t; i--) if (this.keyAt(l[i]) === k) mine.t = l[i];
      mine.t ??= this.mine = this.keepAsIs(doc, k)?.time ?? this.head();
      if (over) mine.past = seen.slice(seen.indexOf(over) + 1).map((x) => x.v);
      out.push(mine);
    });
    return (v) => this.withFile((file) => {
      const i = file.out.findIndex((x) => x.id === mine.id), taken = file.seen.find((x) => x.id === mine.id && x.v !== v);
      if (i >= 0) file.out.splice(i, 1);
      // (another's of the very same text was taken for it)
      if (taken) delete taken.on;
      if (v) this.reached(file.seen, file.seen.find((x) => x.v === v) ?? this.landed(file, mine, v));
    });
  }
  // (what was sent is the file's version `v`: right after the one it was written over, where nothing else can be written now)
  landed(file, { k, t, on, id, past }, v) {
    const s = { v, k, t, on, id };
    // (and what was known as it was sent is older than that one, wherever it was put. Its TimeTravel version stays there)
    for (const x of file.seen.filter((x) => past?.includes(x.v))) {
      if (x.t === this.head()) file.back = x.t;
      x.t = null;
      file.seen.splice(file.seen.indexOf(x), 1);
      file.seen.splice(file.seen.findIndex((y) => y.v === on), 0, x);
    }
    const i = file.seen.findIndex((x) => x.v === on);
    file.seen.splice(i < 0 ? file.seen.length : i + 1, 0, s);
    file.out = file.out.filter((x) => x.on !== on);
    return s;
  }
  // (the newest of the file's versions this page has had)
  reached(seen, s) { if (!this.at || seen.indexOf(s) >= seen.findIndex((x) => x.v === this.at.v)) this.at = s; }
  /** A version of the file nobody here knew: put in its place in `seen`, and kept, unless it says what the one before says. */
  async news({ seen, out }, s, doc, since, asked, current) {
    // (it's after what this page had, and what was known, as it was asked; and never between a version and the one
    //  written over that)
    let lo = seen.findIndex((x) => x.v === since), hi = seen.length;
    seen.forEach((x, i) => { if (x.read && asked.includes(x.t)) lo = Math.max(lo, i); });
    while (lo >= 0 && lo + 1 < hi && seen[lo + 1].on === seen[lo].v) lo++;
    const over = seen.findIndex((x) => x.on === s.v);
    if (over >= 0) hi = over;
    else if (lo + 1 < hi) {
      // (more was read here meanwhile: it's newer than all that only if the file is still so)
      const now = await current().catch(() => null);
      if (now !== s.v) {
        const i = seen.findIndex((x) => x.v === now);
        // (changed once more: nothing says which came first. Before what was read since it was asked, but where that isn't known)
        if (i >= 0 || lo >= 0) hi = Math.max(i, lo + 1);
        while (hi > lo + 1 && hi < seen.length && seen[hi].on === seen[hi - 1].v) hi--;
      }
    }
    const before = seen[hi - 1], from = before?.t ?? "", known = this.editTimes(), newest = this.head(), meta = newest ? { elsewhere: true } : undefined;
    // (what is being written over it comes after it, too)
    const mine = out.filter((x) => x.t > from), after = seen[hi] ?? mine.filter((x) => x.on === s.v).sort((a, b) => (a.t < b.t ? -1 : 1))[0];
    // (it says the same as one beside it, or as what's being written here, which may be the one before it)
    const like = [before, after, !after && mine.find((x) => x.k === s.k)].find((x) => x && x.k === s.k);
    if (like) s.t = like.t;
    else if (!after && newest && this.keyAt(newest) === s.k) s.t = newest;
    else { s.t = this.keepBefore(!after ? null : after.t === before?.t ? this.after(after.t) : after.t, from, doc, meta); s.read = !known.includes(s.t); }
    seen.splice(hi, 0, s);
    return s;
  }
  // (TimeTravel has the file's versions in the order the file had them: one that is found to come after another is a version
  //  again after that; so is the newest, after one that a page took meanwhile)
  inOrder({ seen, back }) {
    const l = this.editTimes();
    let last = null;
    for (const s of seen) {
      if (!s.t || !l.includes(s.t)) continue;
      if (last && s.t < last.t) {
        const next = this.after(last.t);
        s.t = s.k === last.k ? last.t : next && this.keyAt(next) === s.k ? next
          : this.keepBefore(next, last.t, this.docAt(s.t), s.on === undefined ? { elsewhere: true } : undefined) ?? s.t;
      }
      last = s;
    }
    const newest = this.head();
    if (last && last === seen.at(-1) && back === newest && last.t < newest && this.keyAt(newest) !== last.k) last.t = this.keepAsIs(this.docAt(last.t), last.k)?.time ?? last.t;
  }
  after(t) { return this.editTimes().find((x) => x > t) ?? null; }
  // (one page at a time, with every version the others have stored)
  async withFile(f) {
    const run = async () => {
      await this.takeStored();
      if (!this.session) return;
      const file = (await this.store.file()) ?? { seen: [], out: [] }, was = JSON.stringify(file);
      await f(file);
      this.inOrder(file);
      await this.store.appending;
      file.seen = file.seen.slice(-200); file.out = file.out.slice(-20);
      if (JSON.stringify(file) !== was) await this.store.file(file);
    };
    const locks = globalThis.navigator?.locks;
    await (locks ? locks.request("sagebrush-history-read:" + this.store.id, run) : run());
  }
  // (what a version says. One that is told here before those it's made from isn't known yet)
  keyAt(t) {
    const keys = (this.keys ??= new Map());
    if (!keys.has(t)) { if (this.partly()) return null; keys.set(t, contentKey(this.docAt(t))); }
    return keys.get(t);
  }
  partly() { return this.session.needsMoreHistory(); }
  keepAsIs(doc, k, meta) {
    const newest = this.head();
    if (newest && this.keyAt(newest) === k) return null;
    const cur = this.committed(), next = this.withRecords(recordsOf(doc)), env = this.asked(this.commit(next, meta, true), next, cur, meta, "as is");
    if (env) this.sayOpen(decodePatchId(env.time).clientId);
    return env;
  }
  /** `doc`, read only now, as a version between two others: right before `next` (null: the newest), or else as near to it
   * as can be, after `from`. The one there, if that says the same. Its id, or null. */
  keepBefore(next, from, doc, meta) {
    const l = this.editTimes(), beside = l[l.indexOf(next) - 1];
    if (beside >= from && this.keyAt(beside) === contentKey(doc)) return beside;
    if (!next) return this.keepAsIs(doc, contentKey(doc), meta)?.time ?? null;
    if (this.paused || this.tail) return null;
    for (let i = l.indexOf(next); i >= 0 && l[i] > from; i--) {
      const was = l[i - 1], { timeMs } = decodePatchId(l[i]);
      const time = [encodePatchId(timeMs - 1, makeClientId()), encodePatchId(timeMs, "-")].find((t) => t < l[i] && (!was || t > was));
      if (!time) continue;
      const base = was ? this.valueAt(was) : codec.fromString(""), next = this.withRecords(recordsOf(doc), base);
      const env = { time, wall: Date.now(), patch: codec.makePatch(base, next), parents: was ? [was] : [], userId: 0, version: i + 1, ...(meta ? { meta } : {}) };
      if (this.store.append(env) === false) return null;
      this.asked(env, next, base, meta, "between");
      this.session.applyRemote(env);
      return time;
    }
    return null;
  }
  sayOpen(client) {
    const locks = globalThis.navigator?.locks;
    if (!locks || this.said === client || this.shut) return;
    this.said = client;
    this.gone ??= new Promise((go) => { this.leave = go; });
    void locks.request(OPEN + client, { mode: "shared" }, () => this.gone).catch(() => {});
  }
  async isOpen(time) {
    const name = OPEN + decodePatchId(time).clientId, all = await globalThis.navigator?.locks?.query().catch(() => null);
    return !!all?.held.some((l) => l.name === name);
  }
  /** The head with what `doc` changed from `base` merged in (record's version, before it is committed). */
  mergedWith(doc, base) {
    // (versioned records only: the journal's records stay as they are)
    const cur = this.committed();
    const head = [...cur.get({ type: "settings" }), ...cur.get({ type: "cell" })];
    // (a history with no versions (new, or cleared: TimeTravel's Clear) has nothing to undo: the document is its first
    // version whatever it was made from)
    return this.withRecords(exactRecords3(base?.noVersions || !head.length ? [] : recordsOf(base), head, recordsOf(doc)));
  }
  /** `cur` (what's committed) with `want` as its settings and cells. */
  withRecords(want, cur = this.committed()) {
    const head = [...cur.get({ type: "settings" }), ...cur.get({ type: "cell" })];
    let next = cur;
    const kept = new Set(want.map((r) => canon({ type: r.type, id: r.id })));
    for (const r of head) if (!kept.has(canon({ type: r.type, id: r.id }))) next = next.delete({ type: r.type, id: r.id });
    for (const r of want) {
      const old = cur.getOne({ type: r.type, id: r.id });
      if (old && canon(old) === canon(r)) continue;
      if (old) next = next.delete({ type: r.type, id: r.id });
      next = next.set(r);
    }
    return next;
  }
  /** An agent's change's version (S6): `doc` kept exactly, as a version from the head (record's merge, from the head
   * itself: nothing of the head undone), its patch marked with `meta` ({author, step}: web/workspace/author.ts).
   * Resolves with its id once its row is stored, or null when the head already is `doc` (nothing to keep); rejects,
   * saying why, when it can't be kept: no session, TimeTravel paused, the store refusing (allowed(): the fence, the
   * page's gate), the patch too large to sync with its author, or its row not stored once the store's queue is done.
   * Classic stores only: a journal's versions are its saves' (web/journal/store.js). */
  async keep(doc, meta, main) {
    if (!main) { while (this.clearing) await this.clearing.done; return this.keepVersion(doc, meta); }
    return this.drain(main, { through: doc.rev, finish: () => this.keepVersion(doc, meta) });
  }
  async keepVersion(doc, meta = undefined) {
    const paused = () => !this.session || this.paused || !!this.tail;
    if (paused()) throw new Error(this.session ? "TimeTravel is paused for this notebook" : "its TimeTravel isn't open");
    await this.store.allowed?.();
    if (paused()) throw new Error("TimeTravel is paused for this notebook");
    if (meta?.step === "before" && doc.historyAutosaveId) {
      if (this.editTimes().some(t => this.metaOf(t)?.autosaveId === doc.historyAutosaveId)) return null;
      meta = { ...meta, autosaveId: doc.historyAutosaveId };
    }
    // (the state before a change, not kept again only when it is the immediately preceding version: this history's
    // head, or the version an agent's change kept last in this browser (any tab's, which this history may not have
    // merged yet) while it is still the latest one stored. An older version with the same content is no reason: a
    // change made again (A to B, back to A, to B again) is kept each time. Told by content keys, before any merge,
    // which costs on a large notebook)
    const key = meta?.step ? this.versionKey(doc) : null;
    if (meta?.step === "before" && (this.headKey() === key || (await this.lastKeptIsLatest(key)))) return null;
    const previous = this.docOfHead();
    const next = this.mergedWith(doc, previous);
    if (next.isEqual(this.committed())) return null;
    // (a classic history isn't synced: no sealed patch's bound; the store's own bound for one version stays)
    // Stage the classic patch outside the live graph. Until IndexedDB commits,
    // no edit in the shown notebook can take it as a parent. A separate client
    // id leaves the session free to issue an edit in the very same millisecond.
    const session = this.session;
    const { env, earliest } = this.classicEnvelope(next, meta);
    if (this.store.append(env, earliest) === false) throw new Error("TimeTravel couldn't keep this version");
    const pending = { session, gen: this.gen, edits: [], closing: false };
    this.pendingKeep = pending;
    let applied = false;
    try {
      // (the append's own outcome, asked for at once (stores.js appended): {kept}, or {refused} with why; a store without
      // it, its row read back once its queue is done)
      const out = typeof this.store.appended === "function"
        ? await this.store.appended(env.time)
        : (await this.store.appending, (await this.store.has?.(env.time)) ? { kept: true } : { refused: "that version wasn't kept" });
      if (this.refusedTime === env.time || (!out?.kept && !out?.duplicate)) throw new Error(`TimeTravel didn't keep it (${String(out?.refused ?? "the version may be too large to keep, or your files are busy").slice(0, 200)})`);
      if (this.session === session && this.gen === pending.gen) {
        session.applyRemote(out.duplicate ?? env);
        applied = true;
      }
      const time = out.duplicate?.time ?? env.time;
      if (meta?.step) setLastKept(this.store.id, { key, time });
      return time;
    } finally {
      if (this.pendingKeep === pending) this.pendingKeep = null;
      // Never replay queued edits into a reopened or cleared history. If the
      // append failed, an edit of the displayed result must include the missing
      // change relative to the preceding version, without a refused parent.
      if (pending.edits.length && this.session === session && this.gen === pending.gen) {
        try {
          const displayed = toRecords(doc);
          let parent = applied ? doc : previous;
          for (const edit of pending.edits) {
            // Several flushes can still report the same synced base while the
            // workspace lock is held. Chain those edits in typing order.
            const base = !edit.before ? NO_VERSIONS : edit.before.isEqual(displayed) ? parent : fromRecords(edit.before);
            parent = fromRecords(edit.doc);
            this.recordNow(parent, base, edit.meta);
          }
        } finally {
          if (pending.closing) {
            super.close();
            // A quick return to this notebook must see the entire queue.
            await this.store.appending;
          }
        }
      }
    }
  }
  // (the head's content key; null while there is none)
  headKey() {
    const c = this.committed();
    if (!c || !this.head()) return null;
    return keyOfRecords([...c.get({ type: "settings" }), ...c.get({ type: "cell" })]);
  }
  // (whether the version an agent's change kept last for this notebook in this browser has content `key` and is
  // still the latest version stored, any tab's)
  async lastKeptIsLatest(key) {
    const k = lastKept(this.store.id);
    if (!k || k.key !== key || typeof this.store.latestVersionTime !== "function") return false;
    return (await this.store.latestVersionTime()) === k.time;
  }
  /** What a version of `doc` holds, as a short key: its versioned records, each as canonical JSON (S6: the state
   * before an agent's change already kept; the result of one whose version was missed, recognised on the next open). */
  versionKey(doc) { return keyOfRecords(recordsOf(doc)); }
  /** A missed result's key (S6b): versionKey's, with line endings read as the page reads them (CRLF or CR as LF, in
   * each record's text), so the result is recognised on the next open whichever its text had. Used for that match
   * only: every other comparison is versionKey's, exact. */
  missedKey(doc) {
    const lf = (r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === "string" ? v.replace(/\r\n?/g, "\n") : v]));
    return keyOfRecords(recordsOf(doc).map(lf));
  }

  /** Whether `doc`'s version after `from`, with `meta`, fits a sealed patch (S6: checked before an agent's write, so
   * one too large to sync with its author is refused before anything is written; keep's own check stays). */
  /** Whether the version a save of `doc` made from `base` would commit now, with `meta`, fits a sealed patch: the
   * session's own preview of that commit, measured as the journal's save measures it, with room to spare for what
   * differs at the save (its time); false while there is no session, or it is paused (S6: the holder of an agent's
   * write checks it before anything is shown or saved). */
  fitsCommit(doc, base, meta) {
    if (!this.session || this.paused || this.tail) return false;
    const next = this.mergedWith(doc, base);
    if (next.isEqual(this.committed())) return true;
    const preview = this.session.previewCommit(next, { meta });
    try { return !authoredTooLarge(preview, 512); } finally { this.session.cancelPreview(preview); }
  }
  fits(from, doc, meta) {
    const patch = this.codec.makePatch(toRecords(from ?? { cells: [] }), toRecords(doc));
    return !authoredTooLarge({ time: "", parents: [], wall: Date.now(), patch, userId: 0, version: this.version, meta });
  }
  /** The head as a document (no outputs): the base of a catch-up of the history to a document that is newer. */
  docOfHead() { const c = this.committed(); return c && (c.get({ type: "settings" }).length || c.get({ type: "cell" }).length) ? fromRecords(c) : NO_VERSIONS; }
  // Count replacements once per changed span, using the same diff and
  // textarea offsets as mergeTextAt. No changed text leaves the history.
  changedChars(from, to) {
    if (!from || !to) return from.length + to.length;
    let n = 0, added = 0, removed = 0;
    for (const [op, text] of diffMain(from, to)) {
      if (op === 0) { n += Math.max(added, removed); added = removed = 0; }
      else if (op > 0) added += text.length;
      else removed += text.length;
    }
    return n + Math.max(added, removed);
  }
  /** Add journal records (one patch, which is not a version). */
  journal(records, meta) {
    if (!this.session || !records.length) return null;
    let next = this.committed();
    for (const r of records) next = next.set(r);
    return this.commit(next, { ...meta, journal: true });
  }
  /** The document at a version. */
  docAt(time) { return fromRecords(this.valueAt(time)); }
  /** The journal's records of a type ("session", "run", "file"). */
  records(type) { return this.session ? this.session.value().get({ type }) : []; }

  /**
   * What resuming at a version replays: the session that was running then
   * (the newest one started before the next version), its runs asked for
   * at this version or before, and its file changes, in order.
   *   {session, events: [{run, code} | {file}], runs, ms (estimated),
   *    blocking: [reasons it cannot be replayed], warnings: [reasons it may differ]}
   */
  replayPlan(time) {
    const ed = this.editTimes(), idx = ed.indexOf(time);
    const plan = { session: null, events: [], runs: 0, ms: 0, blocking: [], warnings: [] };
    if (idx < 0) { plan.blocking.push("unknown version"); return plan; }
    const nextMs = idx + 1 < ed.length ? decodePatchId(ed[idx + 1]).timeMs : Infinity;
    const order = new Map(ed.map((t, i) => [t, i]));
    const sessions = this.records("session").filter((s) => s.t < nextMs).sort((a, b) => a.t - b.t);
    const s = sessions[sessions.length - 1];
    if (!s) return plan; // nothing ran yet: a fresh interpreter
    plan.session = s;
    plan.ms = s.ms ?? 0;
    if (s.kernel && s.kernel !== "browser") plan.blocking.push("the interpreter ran outside this browser");
    if (s.incomplete) plan.blocking.push("some of this interpreter's earlier runs are not in this history (it was cleared, or the runs were another notebook's before Sagebrush recorded those too)");
    if (!s.seed) plan.warnings.push("reproducible randomness was off");
    // A run requested during a classic save can precede its version in
    // the journal. Resolve the ID even after reload. Output-only saves
    // have no version, so they keep the original position.
    let autosaves;
    // A session can only resume at a prefix of its execution order.
    // A later output-only flush may still point at the previous head.
    const runs = [];
    for (const r of this.records("run").filter(r => r.sid === s.id).sort((a, b) => a.n - b.n)) {
      let at = r.at;
      if (r.atAutosave) {
        autosaves ??= new Map(ed.map(t => [this.metaOf(t)?.autosaveId, t]));
        at = autosaves.get(r.atAutosave) ?? at;
      }
      const included = at != null && order.has(at) ? order.get(at) <= idx : r.t < nextMs;
      if (!included) break;
      runs.push(r);
    }
    const files = this.records("file").filter((f) => f.sid === s.id && f.t < nextMs);
    const last = runs.reduce((m, r) => Math.max(m, r.n), -1);
    const evs = [...runs.map((r) => ({ n: r.n, run: r })), ...files.filter((f) => f.n < last || runs.length === 0).map((f) => ({ n: f.n, file: f }))].sort((a, b) => a.n - b.n);
    const docs = new Map();
    const unkept = {}; // (the runs whose password or uploaded files were not kept: one warning each names them)
    for (const e of evs) {
      if (e.file) { plan.events.push(e); continue; }
      const r = e.run;
      let code = r.code;
      if (code === undefined && r.kind === "code") {
        if (!docs.has(r.at)) docs.set(r.at, order.has(r.at) ? this.docAt(r.at) : null);
        code = docs.get(r.at)?.cells.find((c) => c.id === r.cell)?.code;
      }
      if (r.kind === "code" && (code === undefined || (r.src && textHash(code) !== r.src))) plan.blocking.push(`the code of run ${r.n} is not in the history`);
      if (r.status === "interrupted") plan.blocking.push(`run ${r.n} was interrupted`);
      if (r.overflow) plan.warnings.push(`run ${r.n} read the clock too often to be replayed exactly`);
      for (const kind of new Set(Object.values(r.unkept ?? {}))) (unkept[kind] ??= []).push(r.n);
      plan.events.push({ run: r, code });
      plan.runs++;
      plan.ms += r.ms ?? 0;
    }
    const which = (ns) => `${ns.length === 1 ? "run" : "runs"} ${ns.join(", ")} ${ns.length === 1 ? "is" : "are"}`;
    if (unkept.password) plan.warnings.push(`a password typed in a control isn't kept: ${which(unkept.password)} replayed with it empty`);
    if (unkept.upload) plan.warnings.push(`the bytes of an uploaded file aren't kept: ${which(unkept.upload)} replayed with the file empty`);
    plan.blocking = [...new Set(plan.blocking)];
    plan.warnings = [...new Set(plan.warnings)];
    return plan;
  }
  /** Whether something typed isn't a version yet: a Clear is under way, or what one took is being made again. */
  waiting() { const c = this.clearing; return !!c && (c.again || c.edits.length > 0); }
  /** Once nothing typed waits for a Clear, nor for word whether its version is stored; at the latest after `ms`. */
  async settled(ms = 10_000) {
    let timer;
    const over = new Promise((resolve) => { timer = setTimeout(() => resolve(true), ms); });
    try {
      while (this.clearing || this.unsure.size) if (await Promise.race([this.clearing?.done ?? Promise.resolve(this.store.appending).then(() => new Promise((r) => setTimeout(r))), over])) return;
    } finally { clearTimeout(timer); }
  }
  /** `work(hold)`, a Clear, after one under way; what is typed from now on until it has ended is recorded then, in its
   * order, also when it failed. `again`: it makes versions again that a Clear took. */
  async holding(work, again = false) {
    const { key } = this, prior = held.get(key);
    let end;
    const hold = { key, edits: [], again, done: new Promise((resolve) => { end = resolve; }) };
    held.set(key, hold);
    if (!this.store.journal) clears.add(hold);
    this.working++;
    let done = false;
    try {
      if (prior) await prior.done;
      await work(hold);
      done = true;
    } finally {
      let to = this, kept = false;
      try {
        // (the notebook may be shown by another object now, opened while this ran: it reads what is there now, and has
        //  what was typed; none does, it's recorded here all the same)
        const others = [...opened].filter((h) => h !== this && h.key === key);
        if (done) for (const h of others) await h.init();
        to = this.shut ? others.findLast((h) => !h.shut) ?? this : this;
        if (hold.edits.length && !to.session) await to.init();
        if (held.get(key) === hold) held.delete(key);
        for (const e of hold.edits) if (e.how) to.asItWas(e); else to.recordAt(e.at, fromRecords(e.doc), e.base ? fromRecords(e.base) : NO_VERSIONS, e.meta);
        kept = true;
        // (with what they were made from, the version a Clear starts again from above all: a recorder that took its list
        //  before has neither)
        for (const h of new Set([this, to])) for (const env of to.patches()) h.recovered.set(env.time, env);
      } finally {
        if (held.get(key) === hold) held.delete(key);
        if (!--this.working && this.shut) super.close();
        void Promise.resolve(hold.edits.length ? to.store.appending : null).catch(() => {}).then(() => {
          // (what was typed couldn't be recorded, the database closed under it, say: `over`, and a sign-out is told, till
          //  a Clear forgets it or the page goes)
          if (kept || !hold.edits.length) clears.delete(hold); else hold.over = true;
          if (kept && done && !again) for (const c of clears) if (c.over && c.key === key) clears.delete(c);
          end();
        });
      }
    }
    this.emit();
  }
  // (what was typed, as it was)
  asItWas({ doc, meta, at }) {
    const d = fromRecords(doc), env = this.dating(at, () => this.session && this.keepAsIs(d, contentKey(d), meta));
    if (env) this.mine = env.time;
  }
  /** Another tab has forgotten every version (heard, or found at an append), and started again from the version `at`. What
   * was typed here since isn't in the store, for what it was made from is gone (stores.js append): recorded again, from
   * what is there now. Of what was typed before that, and only waited, the last alone: the rest was to be forgotten. */
  async clearedElsewhere(at) {
    if (this.store.journal || !this.store.appended) return super.clearedElsewhere();
    if (at > this.since) this.since = at;
    // (a closed one that has nothing to make again stays closed)
    if (this.shut && !this.unsure.size) return;
    return this.holding(async (hold) => {
      await this.store.appending;
      const all = [...this.unsure].filter(([, v]) => v.late).sort(([a], [b]) => (a < b ? -1 : 1)), late = all.filter(([, v]) => v.how !== "between");
      for (const [t] of all) this.unsure.delete(t);
      await this.init();
      const old = late.filter(([t]) => t < this.since), rest = late.slice(old.length).map(([, v]) => v);
      if (old.length) rest.unshift({ ...old.at(-1)[1], base: old[0][1].base });
      hold.edits.unshift(...rest.map(({ doc, base, meta, at, how }) => ({ doc, base: base?.get({ type: "settings" }).length || base?.get({ type: "cell" }).length ? base : null, meta, at, how })));
    }, true);
  }
  /** Forget every version; the history starts again from `doc`. What is typed while this runs is kept. */
  async clear(doc, main = null) {
    let first = null;
    const reset = async () => {
      this.nextGen();
      await this.store.clear(doc && !this.store.journal ? { first: (last) => (first = this.firstVersion(doc, last)) } : {});
      await this.init();
      this.emit();
      if (doc && !(first && this.editTimes().includes(first.time))) this.recordNow(doc, NO_VERSIONS);
    };
    if (this.store.journal) {
      await (main ? this.drain(main, { finish: reset }) : reset());
      return this.emit();
    }
    // Keep replay and Clear in one turn so an old pending edit cannot
    // reappear after the history has been forgotten.
    return this.holding(() => (main ? this.drain(main, { finish: reset }) : reset()));
  }
  // (`doc` as a history's first version, later than the last id deleted, `last`)
  firstVersion(doc, last) {
    const ms = Math.max(Date.now(), this.seenMs() + 1, last ? decodePatchId(last).timeMs + 1 : 0);
    this.lastMs = ms;
    return { time: encodePatchId(ms, this.clientId), wall: Date.now(), patch: codec.makePatch(codec.fromString(""), toRecords(doc)), parents: [], userId: 0, version: this.version++ };
  }
}

/** A history held in memory, from a published notebook's .sbreplay (the share page's player): read-only, never stored. */
export { readBundle } from "./bundle.js";
/** A published history's patches checked to be well formed before any of it is replayed: each an object with a patch
 * id (its time), at most PUBLISHED_MAX_PARENTS parents and a merge parent that are patch ids, a version that is a
 * number if any; throws, saying which, on the first that isn't. */
const PATCH_ID = /^[0-9a-z]{11}_[A-Za-z0-9_-]{1,64}$/;
const PUBLISHED_MAX_PARENTS = 64;
/** A published history's bounds (the share page's player): its file unpacked, its changes, no files of its own.  A
 * published history is versions only (publishedHistory), so its changes are its versions: at most 5,000, refused by
 * readBundle while reading, before any of it is replayed. */
export const PUBLISHED_HISTORY_LIMITS = Object.freeze({ unpacked: 32 * 2 ** 20, history: 5000, blobs: 0, blobBytes: 0, blobsBytes: 0 });
export function checkPublishedHistory(envs) {
  if (!Array.isArray(envs)) throw new Error("not a history");
  envs.forEach((e, i) => {
    const bad = (why) => { throw new Error(`not a well-formed history (change ${i + 1}: ${why})`); };
    if (!e || typeof e !== "object" || Array.isArray(e)) bad("not an object");
    if (typeof e.time !== "string" || !PATCH_ID.test(e.time)) bad("no patch id");
    if (e.parents !== undefined && (!Array.isArray(e.parents) || e.parents.length > PUBLISHED_MAX_PARENTS || !e.parents.every((p) => typeof p === "string" && PATCH_ID.test(p)))) bad("its parents");
    if (e.mergeParent !== undefined && !(typeof e.mergeParent === "string" && PATCH_ID.test(e.mergeParent))) bad("its merge parent");
    if (e.version !== undefined && typeof e.version !== "number") bad("its version");
    if (!("patch" in e) && !e.isSnapshot) bad("no patch");
    // (versions only: a published history has no execution journal)
    if (e.meta?.journal) bad("a journal change");
  });
  return envs;
}
function replayStore(envs) {
  const store = new MemoryPatchStore(envs);
  store.clear = async () => {};
  return store;
}
export const replayHistory = (envs) => new NotebookHistory(replayStore(envs));
/** The change `env` made from none: `doc` is its version. */
function rooted(env, doc, format) {
  const { hash: _h, inexact: _i, mergeParent: _p, mergePatch: _m, ...e } = env;
  return { ...e, patch: format.makePatch(format.fromString(""), doc), parents: [] };
}
/** The changes `envs` are kept in more than one history from now on: `of`, by a change's id, says in which. How each of `times`
 * is kept there: as it is, or, made from one that is in another history (or gone), as a first one, its version the same. One
 * whose version can't be had any more is left out. */
export async function parted(envs, of, times, schema = undefined) {
  const format = schema ? createImmerDbCodec(schema) : codec;
  const h = await (schema ? new PatchHistory(replayStore(envs), format) : replayHistory(envs)).init(), by = new Map(envs.map((e) => [e.time, e])), out = new Map();
  for (const time of times) {
    const env = by.get(time);
    if ((env.parents ?? []).every((p) => of.has(p) && of.get(p) === of.get(time))) { out.set(time, env); continue; }
    try { out.set(time, rooted(env, h.valueAt(time), format)); } catch {}
  }
  h.close();
  return out;
}

// (a published history's one writer: nobody's id; the length of patchflow's client ids)
const PUBLISHED_CLIENT = "S000000000000000";
class PublishedHistory extends NotebookHistory {
  sessionOptions() { return { ...super.sessionOptions(), clientId: PUBLISHED_CLIENT, clock: () => this.at }; }
}
/** The history `h` as it is published ("Include edit history"): its versions as TimeTravel shows them, recorded
 * again one after another, each at its own time, by anonymous writers (more than one only for versions in the same
 * millisecond).  So nothing of any device's or tab's id is in it, nor the execution journal (whose runs name versions
 * by id); each version's notebook is exactly docAt's.
 * -> {envs (the history's patches), versions (how many)} */
export async function publishedHistory(h, { empties = true } = {}) {
  const store = new MemoryPatchStore();
  store.clear = async () => {};
  const out = new PublishedHistory(store);
  out.at = 0;
  await out.init();
  // (each version made from the one before it, which is this replay's head: so each is recorded exactly as it was)
  const vs = h.versions().filter((v) => v.time);
  // (a version that changed nothing from the one before (two writers' same edit) is kept, as a change of nothing, as
  // TimeTravel shows it, only where that costs nothing: the history stays within what the share page reads, and its
  // millisecond is free (after the last version recorded, before the next), so no other version moves for it)
  const keepEmpty = empties && vs.length <= PUBLISHED_HISTORY_LIMITS.history;
  // (the session moves a version past the last one recorded, so of versions in one millisecond (two writers' edits)
  // all but the first would move: each is given back its own millisecond, the tied ones under the next anonymous ids,
  // S000…0, S000…1, ..., in TimeTravel's order)
  const ids = new Map();
  let prev = NO_VERSIONS, lastMs = -Infinity, ties = 0, kept = 0;
  vs.forEach((v, i) => {
    out.at = v.ms;
    const doc = h.docAt(v.time);
    let env = out.record(doc, prev);
    if (env === null && keepEmpty && v.ms > lastMs && v.ms < (vs[i + 1]?.ms ?? Infinity)) { env = out.session.commit(out.committed()); kept++; }
    if (env?.time) {
      ties = v.ms === lastMs ? ties + 1 : 0;
      ids.set(env.time, encodePatchId(v.ms, PUBLISHED_CLIENT.slice(0, -String(ties).length) + ties));
      lastMs = v.ms;
    }
    prev = doc;
  });
  const id = (t) => ids.get(t) ?? t;
  // (no provenance: the session's own user field and source, whatever they hold, left out)
  const envs = (await store.loadInitial()).patches.map(({ userId: _u, source: _s, ...e }) => ({
    ...e, time: id(e.time), ...(e.parents ? { parents: e.parents.map(id) } : {}), ...(e.mergeParent ? { mergeParent: id(e.mergeParent) } : {}),
  }));
  out.close();
  return { envs, versions: envs.length, empties: kept };
}
/** The .sbreplay (notebook/bundle.js's format, not yet gzipped) of `h` published with `notebook` ({name, mode,
 * cells}), no files of its own: versions that changed nothing kept only while it stays within `limit` bytes unpacked
 * (the share page's), else left out, so keeping them never makes the share page refuse it.  -> {json, versions} */
export async function publishedBundle(h, notebook, limit = PUBLISHED_HISTORY_LIMITS.unpacked) {
  const pack = (a) => JSON.stringify({ format: BUNDLE, version: 1, notebook, history: a.envs, blobs: {} });
  let a = await publishedHistory(h);
  let json = pack(a);
  if (a.empties && new TextEncoder().encode(json).length > limit) json = pack((a = await publishedHistory(h, { empties: false })));
  return { json, versions: a.versions };
}
