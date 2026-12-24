// A notebook's store when Sagebrush runs inside a cocalc.ai project (plan "Sagebrush inside a cocalc.ai project"
// v3.24 §3, and its document-layer annex §1): the notebook is the project's own `.ipynb`, read and written through the
// project's file-sync service (`files`, plan §2.6), never copied anywhere else.
//
// This is S1's first part, for M1 (read-only end to end): open, and the cheap change check.  It never writes; a save
// says so.  The save path, the "changed on disk" dialog and drafts (M2) build on the same state.
//
//   files   = {read(path) -> {bytes, version, sha256}, versions([paths]) -> [{path, size, mtime_ns, ino} | {path,
//              missing}], ...}: the session's client (web/cocalc/session.js, S2)
//   session = {placementRevision(), on(event, cb), caps: {write}}: its events are "authLapse", "reconnected" and
//             "placementChanged"
//
// The change check (annex §1.6, no watch()): `versions` for the open file every 10 s while the page is visible, every
// 60 s while it is hidden, once when it is shown again, and right after a push.  A version other than the one last
// read means a read; then, with nothing unsaved and no host change since the last read, a silent reload (the
// notebook's applyRemote, through subscribe(), which keeps carets and a running cell's output); otherwise the state
// becomes "diskChanged" and the page asks (S3).  A version is compared only for equality: size, mtime and inode.
import { fromFile, toIpynb } from "../notebook/ipynb.js";
import { parseExact, stringifyExact } from "../../src/exact-json.ts";
import { accountOf, canRecord, historyId, HistoryRecorder, historyUnsaved, saving } from "./history-recorder.js";
import { InputJournal, outsideChange, writeInput } from "./input-journal.js";
import { placeholderShape, RECOVERY_KEEP_MS } from "./drafts.js";

/** Sagebrush's own limit on a notebook it opens from a project (the service reads any size). */
export const MAX_NOTEBOOK_BYTES = 50 * 1024 * 1024;
/** How often the open file's version is checked: visible, hidden (ms). */
export const CHECK_VISIBLE_MS = 10_000;
export const CHECK_HIDDEN_MS = 60_000;
/** The longest wait between checks after transport errors (ms): 1, 2, 4 ... s, then this. */
export const BACKOFF_MAX_MS = 30_000;
/** At most one write per file in this long (ms): the notebook asks 500 ms after each change; the store coalesces. */
export const MIN_WRITE_GAP_MS = 5_000;

const HELD = "Not saving: this file changed on disk. Choose Overwrite, Reload or Save as copy.";
const REFUSED_EDIT = "You made changes here while this file couldn't be opened.";
const CHANGED = "This file changed on disk since you opened it.";
const GONE = "This file was deleted or renamed in CoCalc. Your changes are kept here.";
// (the disk version while asking, once the file is gone: nothing to reload, nothing to overwrite)
const MISSING = Object.freeze({ text: null, key: null, sha256: null, doc: null, missing: true });
const notFound = () => Object.assign(new Error("the file was deleted or renamed in CoCalc"), { code: "NOT_FOUND" });
// (the document refuse() returns: never a document to write anywhere, the file or a copy)
// (its cell's id is this page's own marker, so a real notebook's cell named "cocalc-refused" saves normally. Once a person's
//  text took the note's place (claimNote) the cell is theirs, under that same id in the editor, the draft and the file: true
//  here, and the next refusal's cell gets a new one)
const noteIds = new Map();
const newNoteId = () => {
  const id = "cocalc-refused-" + Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
  noteIds.set(id, false);
  return id;
};
// (the note's own words, either of its sentences: with neither left, a person's text took its place)
const isNote = (code) => /Can't open |nothing here is saved to it\./.test(code ?? "");
const placeholderRefused = () => Object.assign(new Error("not saved: this file couldn't be opened here"), { refused: true });
// A dialog action also respects the displayed lock until the store resumes.
const dialogReadOnly = (store) => store.runOnly || store.state === "readOnly";
const readOnlyRefused = () => Object.assign(new Error("not saved: read-only here"), { refused: true });
const serviceDelay = (code) => code === "RATE_LIMITED" || code === "PROJECT_MOVING";
const versionKey = (v) => (v && !v.missing ? `${v.size}:${v.mtime_ns}:${v.ino}` : null);
// (a document as text, whatever the order of its keys)
const exactText = (doc) => JSON.stringify(doc, (_, v) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v));
const decode = (bytes) => (typeof bytes === "string" ? bytes : new TextDecoder().decode(bytes));

export class CocalcProjectStore {
  /**
   * @param o.files the file-sync client; o.session the session (events, caps); o.path the notebook's project path;
   * o.env {setTimeout, clearTimeout, hidden(): bool, onVisibility(cb) -> off}, injectable for tests
   */
  constructor({ files, session, path, env = browserEnv(), writes = false, drafts = null, isLive = async () => false }) {
    this.files = files; this.session = session; this.path = path; this.env = env; this.writes = writes;
    // (this tab's drafts and recovery copies, web/cocalc/drafts.js; null: none kept, as in tests of the save path alone)
    this.drafts = drafts; this.isLive = isLive; this.offerListeners = new Set(); this.draftListeners = new Set(); this.draftSeq = 0;
    this.name = path.split("/").pop();
    this.label = path;
    // (the file as last read: its exact text, its version's key, and the placement it was read on)
    this.diskText = null; this.diskKey = null; this.readPlacement = null;
    this.outsideFrom = null; this.outsideSeen = []; this.outsideEvents = []; this.sentText = null; this.sentMaybe = []; this.inputJournal = null; // (sawFile)
    // (edits since the last save: the notebook's "dirty" event raises editGen; nothing is saved in M1)
    this.editGen = 0; this.savedGen = 0; this.running = 0; this.refusedDoc = null;
    // (every placeholder this store returned, as its exact text: a document equal to one holds nothing of the user's)
    this.refusedShown = new Set();
    this.noteId = null; // (the id of its cell)
    // (the one shown now, as keepPlaceholder needs it: its text (null: any of them, after kept()); the last edit made
    //  before it was shown; the stamp counter at each edit since, so a snapshot settles only the edits it holds; the
    //  newest snapshot with an edit of it on, null once undone, and the refused document that one replaced, if any; and
    //  the stamp of the newest snapshot of it)
    this.placeholderText = null; this.placeholderGen = 0; this.placeholderEdits = []; this.placeholderEdit = null; this.placeholderOver = null; this.placeholderStamp = 0;
    // (the stamp counter when it was shown, and a real refused document made since that was undone back to it)
    this.placeholderSince = 0; this.refusedUndone = null;
    this.refusal = null; // (its state and problem)
    // (a host change since the last read: after one, a changed file always asks, never reloads silently: annex D3)
    this.hostChanged = false;
    this.state = "clean"; this.problem = null;
    this.listeners = new Set(); this.stateListeners = new Set();
    this.timer = null; this.backoff = 0; this.paused = false; this.closed = false; this.checking = null;
    // (raised on close, auth lapse and reconnect: a check started before one of them applies nothing, Codex review)
    this.epoch = 0;
    this.offs = [];
    // (the save path: the newest document asked for and its generation, the write on the wire, its waiters)
    this.diskSha = null; this.pending = null; this.inflight = null; this.waiters = []; this.lastWrite = -Infinity;
    // (I1: every document the page asks this store to keep or save has a stamp, in the order the page made them, one
    //  sequence for the store's whole life (it outlives the page showing another document and this one again); an older
    //  document never replaces a newer one as the one pending, queued or kept as the draft)
    // The entry with writes off supplies a read-only view and no drafts.
    this.writesEnabled = writes || !!drafts || session?.caps?.write !== false;
    this.docStamps = new WeakMap();
    this.stampSeq = 0; this.newestStamp = 0; this.queuedStamp = 0;
    this.writeTimer = null; this.writeBackoff = 0; this.lastError = null; this.lastFail = 0;
    // (the page is being asked, "diskChanged", or held by Cancel, "held": kept apart from the state shown, so a pause
    //  and reconnect never end it; only Overwrite, Reload or Save as copy do; and whether the file as last known is a
    //  write of ours, so a save of any other document is sent even when no edit was counted since)
    this.asking = null; this.askProblem = null; this.wrote = false;
    // (placement changes seen so far: a read or a write reply that began before one confirms nothing.  pendingMoves:
    //  move events whose new revision isn't seen yet (an event can come first, and a second move can follow before the
    //  first's revision is read on): each new revision seen settles one; until all are, nothing is confirmed, and the
    //  drafts are told of the moves only with the last revision; lastRev, the revision the last settled move (or the
    //  open) was on)
    this.moves = 0; this.pendingMoves = 0; this.lastRev = null;
    // (when this tab's recovery copy can first be confirmed by a read: 24 h after its save, and with no move pending;
    //  a file left unchanged is then read once, so the copy is confirmed without an outside change)
    this.confirmAt = null;
    // (whether the next unchanged check asks the drafts when a matching copy can next be confirmed: after the open read,
    //  copies kept by an earlier opening, and after a confirming read, the next one of several; kept until a scan
    //  completes, so one interrupted (a lapse, reconnect or storage error) is tried again: #5651)
    this.dueScan = false; this.scanning = false;
    // (the page's answers so far (Overwrite, Reload, Cancel): a write whose outcome arrives after one decides nothing)
    this.answers = 0;
    // Exact bytes of a write whose reply was lost. Stamping the next
    // snapshot must not replace this evidence before verification.
    this.lostWrite = null;
    // (writes of ours landed so far: a read during which one landed is older than what we know, even if the text is
    //  the same again)
    this.landedSeq = 0;
    // (reads of the file so far, numbered as they're sent, and the number of the newest one whose finding was taken:
    //  replies can arrive out of order, and a question only ever moves to what a later read found (#5650, Codex reviews))
    this.readSeq = 0; this.seenSeq = 0;
  }

  // The page opens TimeTravel asynchronously. A switch or sign-out can win that race.
  attachHistory(ready, root) {
    if (!this.writes || this.closed) return;
    const from = this.outsideFrom;
    this.detachHistory();
    this.outsideFrom = from; // (the file as this opening read it)
    this.historyReady = ready;
    // (the input journal starts at once, and the notice with it: what is typed while the history opens waits in `early`,
    //  and no save comes before the notice: #16227)
    const early = { env: this.env, now: () => this.env.now(), writable: () => canRecord(this, this.session), history: null, waiting: [] };
    const journal = () => {
      const by = this.recorder ?? early, active = by.writable();
      if (active === !!this.inputJournal) return;
      if (active) {
        this.inputJournal = new InputJournal(by, root);
        if (this.recorder) this.recorder.input = this.inputJournal;
        this.journalOutside();
        this.historyStatus?.(true, this.recorder?.notice);
      } else this.endInput();
    };
    if (root) { this.offInput = this.onState(journal); journal(); }
    ready.then((history) => {
      if (this.historyReady !== ready) return;
      // (a file gone meanwhile may come back: its history waits for it)
      if (!history || this.session.caps?.write === false || ["readOnly", "refused"].includes(this.state) || (this.state === "missing" && this.placeholderShown)) return this.noHistory();
      const recorder = new HistoryRecorder({
        files: this.files, session: this.session, path: this.path, history, store: this, env: this.env,
        onNotice: (notice) => { if (this.recorder === recorder) this.historyStatus?.(true, notice); },
      });
      this.recorder = recorder;
      for (const rec of early.waiting.splice(0)) writeInput(history, rec);
      // (a lapse while the history opened: the journal starts, with the notice, once this notebook is writable again)
      if (this.inputJournal) { this.inputJournal.recorder = recorder; recorder.input = this.inputJournal; }
      this.historyStatus?.(true);
    }).catch(() => { if (this.historyReady === ready) this.noHistory(); });
  }
  endInput() {
    this.inputJournal?.flush();
    this.inputJournal?.close();
    this.inputJournal = null;
    if (this.recorder) this.recorder.input = null;
  }
  // (no history to put anything in: nothing is recorded, and nothing says it is)
  noHistory() {
    this.offInput?.(); this.offInput = null;
    this.endInput();
    this.outsideEvents = [];
    this.historyStatus?.(false);
  }
  detachHistory() {
    // (what was seen under a write still out is worked out now: its reply may come after)
    if (this.outsideSeen.length) this.answered(false);
    this.historyReady = null;
    // (what changes while the notebook is closed isn't recorded: the first read after counts as where it starts. A write
    // of this tab's that is out, or whose reply was lost, is still its own then)
    this.outsideFrom = null;
    // A switch never waits for the background seal.
    this.offInput?.(); this.offInput = null;
    this.recorder?.retire();
    this.endInput();
    this.recorder = null;
    this.historyStatus?.(false);
  }
  // Outside changes, for the input journal. `outsideFrom`: the file as last known here (read, or written by this tab; null:
  // not known); `sentText`: this tab's write whose reply is out: what is read meanwhile waits in `outsideSeen`, since only
  // the reply says what it was made over (refused: never over that write, #16221); `sentMaybe`: writes whose reply was
  // lost, which may have landed. Each change is worked out as it is found, whichever read finds it, and waits in
  // `outsideEvents` until the journal may record it (#16222).
  sawFile(text) {
    if (text === this.sentText || this.sentMaybe.includes(text)) {
      const held = this.outsideSeen.length;
      this.wroteFile(text);
      if (!held) return; // (else that write changed by others, and changed back)
    }
    if (!this.offInput) { // (the notebook closed, or nothing recorded for it)
      if (this.outsideFrom !== null) this.outsideFrom = text;
      if (text !== this.diskText) { this.sentText = null; this.sentMaybe = []; } // (changed over any write there was)
      return;
    }
    if (this.outsideFrom === null) { // (opened again: counted from here)
      try { fromFile(this.name, text); } catch { return; }
      this.outsideFrom = text;
      if (text !== this.diskText) { this.sentText = null; this.sentMaybe = []; }
      return this.journalOutside();
    }
    if (text !== (this.outsideSeen.at(-1) ?? this.outsideFrom)) this.outsideSeen.push(text);
    this.journalOutside();
  }
  journalOutside() {
    if (this.sentText === null) for (const text of this.outsideSeen.splice(0)) {
      // (not a notebook this app opens, half written or of another version: the next one read is compared)
      try { fromFile(this.name, text); } catch { continue; }
      const change = outsideChange([this.outsideFrom, ...this.sentMaybe], text, this.recorder?.history);
      if (change) this.outsideEvents.push(change);
      this.outsideFrom = text; this.sentMaybe = [];
    }
    while (this.outsideEvents.length && this.inputJournal?.outside(this.outsideEvents[0])) this.outsideEvents.shift();
  }
  // (this tab's own write, landed: not an outside change)
  wroteFile(text) {
    this.sentText = null; this.sentMaybe = [];
    if (this.offInput || this.outsideFrom !== null) this.outsideFrom = text;
    this.journalOutside();
  }
  // (the write's reply, when it isn't that it landed. `refused`: it didn't)
  answered(refused) {
    const text = this.sentText;
    this.sentText = null;
    if (!refused && text !== null && !this.sentMaybe.includes(text)) this.sentMaybe = [...this.sentMaybe, text].slice(-3);
    this.journalOutside();
  }
  /** The notebook's id in this browser's history; undefined: the page's own, for a view. */
  get historyId() { return this.writes ? historyId(this.session, this.path) : undefined; }
  /** Whose a version made now is until it is in the project (web/notebook/stores.js UNSAVED); null: one never saved
   *  there, a read-only view's or the placeholder's. */
  historyOwner() {
    if (!this.writes || this.runOnly || this.placeholderShown) return null;
    return { project: this.session.projectId, account: this.session.account?.account_id ?? null };
  }
  async sealHistory({ strict = false } = {}) {
    if (!this.historyReady) return;
    const unsaved = () => { if (strict) throw historyUnsaved(); };
    if (this.session.lapsed || this.session.caps?.write === false) {
      if (this.recorder?.hasUnsealed()) unsaved();
      return;
    }
    let timer, recorder;
    const deadline = (ms) => new Promise((_, reject) => { timer = this.env.setTimeout(reject, ms); });
    try {
      // Opening history, waiting for the notebook and sealing share one discard deadline.
      let timeout = deadline((strict ? this.env.historyReadyMs : this.env.historyDiscardMs) ?? 3000);
      await Promise.race([this.historyReady, timeout]);
      recorder = this.recorder;
      if (!recorder) return;
      if (strict) {
        this.env.clearTimeout(timer);
        timeout = deadline(this.env.historySealMs ?? 10_000);
      } else if (saving(this)) {
        if (!recorder.writable()) return;
        await recorder.waitForSave(timeout);
        if (!recorder.writable() || saving(this)) return;
      }
      await Promise.race([recorder.seal(), timeout]);
    } catch { return unsaved(); }
    finally { this.env.clearTimeout(timer); }
    if (strict && recorder.hasUnsealed()) unsaved();
  }

  // ---- the notebook's store interface (as TextFileStore's, web/index.html)

  /** The document, read from the project; a placeholder that says why when it can't be opened (nothing is ever
   *  written over such a file). */
  load() {
    // (one load at a time: the page asking again while a load is out (it showed another document, then this one, before
    //  the first answered) shares that load, so an older read never lands over a newer one's state: a randomized
    //  switching test)
    // (each showing of this file is a visit: a check's read begun on an earlier one never stands for this one, I2)
    this.visit = (this.visit ?? 0) + 1;
    if (this.loading) return this.loading.then((d) => this.shown(d));
    const p = this.loadOnce();
    this.loading = p;
    p.then(() => { if (this.loading === p) this.loading = null; }, () => { if (this.loading === p) this.loading = null; });
    return p.then((d) => this.shown(d));
  }
  // (a copy of what was read, for the page to show. A one-shot `loadGuard` (set by the CoCalc entry before a reconnect's
  //  read, web/cocalc/entry-boot.js) runs after the read and before anything is taken from it: when it answers with a
  //  document (the placeholder, edited here meanwhile), that is what the load gives. The store stays refused, nothing of
  //  what was read is kept, and the page's edits are its refused document: the page attaches it again (it detached the
  //  notebook for the read), and sign-out asks before dropping it (#13713; a Codex review: a refused load left the editor
  //  detached, its later edits untracked))
  kept() {
    const guard = this.loadGuard;
    this.loadGuard = null;
    const doc = guard?.();
    if (!doc) return null;
    // (what was edited during the read is this document, unless a real one was refused meanwhile)
    if (!this.refusedDoc || this.isPlaceholder(this.refusedDoc)) this.placeholderGen = this.savedGen;
    this.refusedDoc = this.placeholderEdit = structuredClone(doc); this.placeholderText = this.placeholderOver = null;
    this.placeholderStamp = this.stamp();
    return doc;
  }
  shown(d) {
    // (only while nothing read was taken (refused again, or the file gone): a store that took the read never gives the
    //  page's document in its place, or its next save would write that over the file)
    if (this.state === "refused" || this.state === "missing") return structuredClone(this.kept() ?? d);
    this.loadGuard = null;
    return structuredClone(d);
  }
  async loadOnce() {
    const base = this.name.replace(/\.ipynb$/i, "");
    // (closed (signed out) while the read was out: what it read is discarded, never shown, and no check is scheduled)
    const gone = () => Object.assign(new Error("signed out of Sagebrush: not opened"), { code: "CLOSED" });
    if (this.closed) throw gone();
    // (attached again (the page showed another document, then this one) while this file's own edits aren't saved: a
    //  question open, or a write pending or on the wire. Its document is the user's, as last asked to be saved, never the
    //  disk's read over it; the state and the question stay as they were (a Codex review: A, then B, then A again, then
    //  Save as copy or Overwrite wrote the disk's version and dropped the draft))
    //  "Unsaved" is the store's own record (a question open, a write pending or on the wire, edits not yet saved, a save
    //  refused), never the transient typing flag. A failed open is tried again, but ARCHIVED refused a write:
    //  its text is still pending and a later edit may have been refused too.
    //  While asking, the file is checked again first, so the question is about the disk as it is now (deleted, or
    //  changed again while another document was shown), never the version seen before: a Codex review, a stale Reload
    //  While the refusal is shown, the file is always read again: its newest edit is shown once that succeeds, and asked about
    if (this.opened && !this.onRefusal && (this.state !== "refused" || this.pending) && this.ownUnsaved()) {
      if (this.newestOwn() && this.asking) {
        await this.recheck();
        if (this.closed) throw gone();
        // (the file read by this opening: outside changes are counted from here, whether it is attached yet or not)
        if (this.lastDisk && !this.lastDisk.unknown) this.outsideFrom ??= this.lastDisk.text ?? null;
      }
      // (what was typed, or answered, during that check too)
      this.handOver?.();
      const d = this.newestOwn();
      if (d) {
        if (!this.isPlaceholder(d)) this.placeholderShown = false;
        return structuredClone(d);
      }
    }
    // (what this page made, and what of ours landed, so far: either can overtake the read below)
    const newest = this.newestStamp, landed = this.landedSeq;
    if (this.drafts && !this.session?.lapsed) await this.drafts.startSession(this.session?.since ?? 0).catch(() => {});
    try {
      const [v] = await this.files.versions([this.path]);
      if (!v || v.missing) return this.refuse(base, "this file isn't in the project (deleted or renamed?)", "missing");
      if (v.size > MAX_NOTEBOOK_BYTES) return this.refuse(base, `this notebook is ${(v.size / 2 ** 20).toFixed(0)} MB, too large for Sagebrush: open it in CoCalc`);
      const at = this.placement();
      if (this.lastRev === null) this.lastRev = at;
      const r = await this.files.read(this.path);
      if (this.closed) throw gone();
      const text = decode(r.bytes);
      let doc;
      try { doc = fromFile(this.name, text); } catch (e) { return this.refuse(base, "it can't be read as a notebook: open it in CoCalc", "refused", e?.message ? String(e.message) : null); }
      // (a page still showing this file hands over what was typed and not saved yet: nothing it has is newer than what is
      //  compared and shown below)
      this.handOver?.();
      // (the page's own document kept instead: nothing read is taken, the store stays as it was (refused))
      if (this.state === "refused" && this.placeholderShown) { const keep = this.kept(); if (keep) return keep; }
      // (edited while this read was out, the notebook still shown: that edit stays shown, as when it's opened with one
      //  unsaved, above, be it saved, refused or on its way by now; the next check compares the file with it)
      if (this.writesEnabled && this.opened && !this.placeholderShown && (this.newestStamp > newest || this.pending || this.queuedDoc || this.inflight)) {
        const d = this.newestOwn();
        if (d && !this.isPlaceholder(d)) { this.checkSoon(0); return d; }
      }
      // (a write of ours landed since: what was read may be older)
      if (this.writesEnabled && this.landedSeq !== landed) return this.loadOnce();
      // (a real document refused meanwhile is the newest one here: it is shown, never the file over it, and the page asked)
      //  (read-only too: Overwrite and Save as copy work once access is back, and nothing is resumed over the file before)
      const own = this.onRefusal ? this.refusedOwn() : null;
      this.diskText = text; this.diskKey = versionKey(r.version); this.diskSha = r.sha256 ?? null; this.readPlacement = this.placement();
      this.outsideFrom = text; this.outsideSeen = []; this.sentMaybe = []; // (opened: outside changes are counted from here)
      this.observed(r.sha256, true, at);
      this.dueScan = true;
      this.hostChanged = false;
      // (a question asked under the refusal was about an earlier read)
      this.asking = null; this.askProblem = null; this.lastDisk = null;
      this.setState(this.session?.caps?.write === false ? "readOnly" : "clean");
      this.start();
      this.opened = true;
      this.placeholderShown = false;
      // (what the page shows, as the store knows it: a re-attach with the question open and nothing saved since shows
      //  this, never the disk's version read over it, nor a placeholder)
      this.lastDoc = own ?? doc;
      if (own) {
        this.ask("diskChanged", REFUSED_EDIT, { text, key: this.diskKey, sha256: this.diskSha, doc });
        return own;
      }
      return doc;
    } catch (e) {
      if (this.closed) throw gone();
      // (a service error's message is remote text: it goes only into the state's problem, shown as plain text by the
      //  page, never into the notebook's Markdown: a security review's condition on the S2 contract)
      return this.refuse(base, "it couldn't be read from the project", "refused", e?.message ? String(e.message) : null);
    }
  }

  /**
   * Save `doc` (annex §1.5): resolves "saved" once a write holding it (or a later document) lands, or `{conflict,
   * policy: "ask"}` when the file changed on disk first (the page then asks: Overwrite / Reload / Cancel, S3).  Nothing
   * is sent unless something was edited since the last save, at most one write per 5 s, one on the wire at a time.
   */
  save(doc, opts = null) {
    this.claimNote(doc);
    if (this.isPlaceholder(doc)) {
      // (never written; but in the refused state it is this tab's newest document, the refusal shown with any edit made
      //  on it, so it is kept as the refused one: a reconnect reads the file over it only if it holds no edit (#6279).
      //  Its stamp is the snapshot's first, as any save's (I1); it is never the newest own document a re-attach or a
      //  resumed write takes (newestOwn): a placeholder is never written, nor kept as a draft. Nor does it replace a
      //  refused real edit (with a write pending, an ARCHIVED one, the reconnect resumes it with newestOwn): that edit
      //  stays the one kept and written. Unedited, it isn't kept at all: keepPlaceholder)
      this.keepPlaceholder(doc, opts?.stamp, true);
      return Promise.reject(placeholderRefused());
    }
    this.placeholderGen = this.editGen; // (a real document: what is unsaved so far isn't only edits of a placeholder)
    // (I1: use the first stamp of this snapshot, even on a retry)
    const st = this.documentStamp(doc, Number.isSafeInteger(opts?.stamp) ? opts.stamp : this.stamp());
    if (st < this.newestStamp) return this.older(st);
    this.newestStamp = st;
    // (a session that can't write refuses every save, whatever the state: paused by a lapse or offline too, never "saved")
    const readOnly = this.runOnly;
    // (the edit refused is still unsaved: kept here, so sign-out never drops it unasked (discardUnsaved does, when chosen))
    // (while a refusal is shown, the file gone or back, too: made on the refusal, or on the text shown before it, a
    //  document is never written over the file unasked; the next open shows it with the question)
    if (this.state === "refused" || readOnly || this.onRefusal) {
      this.refusedDoc = doc; this.refusedStamp = st;
      // A refused snapshot can become the next Overwrite even with no write queued.
      if ((readOnly && this.writesEnabled) || this.onRefusal || (this.pending && this.lastError?.code === "ARCHIVED")) {
        this.keepDraft(doc);
        // The previous call may already have been refused, with only its reply still out.
        if (readOnly) this.pump();
      }
      return Promise.reject(readOnly ? readOnlyRefused() : Object.assign(new Error(this.problem ?? "not saved"), { refused: true }));
    }
    // This snapshot supersedes the refusal, including an explicit Overwrite.
    this.refusedDoc = null;
    // (the queued document's save is here, or a newer one's: it isn't held apart any more)
    const dequeued = this.queuedDoc != null && this.queuedStamp <= st;
    if (dequeued) this.queuedDoc = null;
    const text = toIpynb(doc);
    // (nothing edited since the last save: nothing is sent, so merely opening a notebook never rewrites it: annex D2.
    //  After a write of ours, a document other than the one written is sent all the same: the notebook asks for its
    //  saves one after another, so edits made while a write was out are counted before their document is asked for)
    // (a queued duplicate answered so is still news: a listener waiting for the queue to clear hears it (history-recorder
    //  waitForSave, Codex reviews), even while the page is asked about the disk, when the state itself doesn't change)
    if (this.editGen <= this.savedGen && !this.pending && !this.inflight && (!this.wrote || this.matchesDisk(text))) {
      // (nor does it say anything of the file or the sign-in: gone, or lapsed, it stays said, #18377)
      if (dequeued) { if ((this.asking && this.state === this.asking) || this.state === "missing" || this.paused) this.emitState(); else this.restoreState(); }
      return Promise.resolve("saved");
    }
    this.keepDraft(doc);
    this.pending = { doc, text, gen: this.lastDocGen };
    // (already asking or held: the edit is kept, and the answer is at once the same question; the file gone: kept, and
    //  said at once, never a save left waiting)
    if (this.asking) return Promise.resolve(this.askResult());
    if (this.state === "missing") return Promise.reject(notFound());
    return this.waitForWrite();
  }

  // (the page shows a refusal, with writes on: nothing is written until the file opens again, or the person overwrites it)
  get onRefusal() { return this.writesEnabled && this.placeholderShown; }
  // (the newest real document of this tab's that isn't in the project, kept while the refusal is shown)
  refusedOwn() {
    const real = (d) => d && !this.isPlaceholder(d);
    if (!(real(this.refusedDoc) && this.refusedStamp === this.newestStamp) && !real(this.queuedDoc) && !this.pending && !(this.inflight && !this.inflight.dropped)) return null;
    const d = this.newestOwn();
    return real(d) ? d : null;
  }

  // Whether `doc` is exactly a placeholder this store returned: nothing a person can change in it differs.
  uneditedPlaceholder(doc) { return this.refusedShown.has(exactText(doc)); }
  // A placeholder asked to be saved or queued. Unedited it is never kept, wherever it comes from (#14003). With an edit on
  // it (a setting or an attachment too) it becomes the refused document, but never in place of a real one refused here.
  keepPlaceholder(doc, stamp, saved = false) {
    // (its first stamp, as documentStamp's, with writes off too: an older snapshot asked for again, late, never replaces
    //  an edit made since)
    if (!this.docStamps.has(doc)) this.docStamps.set(doc, Number.isSafeInteger(stamp) ? stamp : this.stamp());
    const st = this.docStamps.get(doc);
    if (st < this.placeholderStamp) return;
    if (this.uneditedPlaceholder(doc)) return this.settlePlaceholder(st, exactText(doc), saved);
    if ((this.state !== "refused" && !this.placeholderShown) || st < this.newestStamp) return;
    if (this.refusedDoc && this.refusedDoc !== this.refusedUndone && !this.isPlaceholder(this.refusedDoc)) return;
    if (this.refusedDoc !== this.placeholderEdit) this.placeholderOver = this.refusedDoc;
    this.placeholderStamp = st; this.placeholderEdit = doc;
    // (with writes off, a file that's gone keeps none: nothing asks the page there, so one kept would stop the file, once
    //  back, from being followed. One kept already gives way to the newer one)
    if (this.state !== "refused" && !this.writesEnabled && !this.refusedDoc) return;
    this.refusedDoc = doc; this.refusedStamp = null;
  }
  // The placeholder shown is unedited as of stamp `st`: the edits of it up to there were undone. Only those are settled, and
  // only when nothing else is unsaved; what they alone caused (the state, a question about the disk) goes with them.
  settlePlaceholder(st, text, saved) {
    if (!this.placeholderShown) return; // (a late copy: the page shows a real document now, and the edits are of that)
    // (one shown earlier, for another reason: it undoes no edit of this one)
    if (this.placeholderEdit && this.placeholderText !== null && text !== this.placeholderText) return;
    this.placeholderStamp = st;
    const undone = this.refusedDoc !== null && this.refusedDoc === this.placeholderEdit;
    if (undone) this.refusedDoc = this.placeholderOver;
    this.placeholderEdit = this.placeholderOver = null;
    // (a document typed in its place, then undone: still unsaved here, so sign-out asks, but a reconnect may read the file
    //  (#7736). One from before the placeholder was shown was never undone, nor one newer than this snapshot; one drafted is
    //  shown by the next open)
    if (saved && !this.drafts && this.refusedDoc && !this.pending && this.refusedStamp > this.placeholderSince && this.refusedStamp < st) this.refusedUndone = this.refusedDoc;
    if (this.refusedDoc || this.pending || this.inflight || this.queuedDoc || this.savedGen < this.placeholderGen) return;
    const later = this.placeholderEdits.find((e) => e.at >= st), gen = later ? later.gen - 1 : this.editGen;
    if (!undone && gen <= this.savedGen) return;
    this.savedGen = Math.max(this.savedGen, gen);
    if (this.hasUnsaved()) return;
    // (the next check reads the disk's version again, and follows it or asks, as if nothing had been edited)
    const asked = this.asking;
    if (asked) { this.asking = null; this.askProblem = null; this.lastDisk = null; this.checkSoon(0); }
    if (this.state === "dirty" || (asked && this.state === asked)) this.restoreState();
  }

  // Only wait for a submitted snapshot. A change without a snapshot stays unsynced.
  waitForWrite(now = false) {
    const work = this.pending ?? this.inflight;
    if (!work || work.dropped) return Promise.resolve("saved");
    return new Promise((resolve, reject) => {
      this.waiters.push({ resolve, reject, gen: work.gen });
      this.pump(now);
    });
  }

  /** Whether anything here isn't in the project yet (for sign-out and the indicator). */
  unsynced() { return this.hasUnsaved() || this.inflight !== null || this.pending !== null; }

  /** Clear this origin's drafts, recovery copies and local history (sign-out).  Refuses, with the reason as `code`,
   *  while anything is unsynced (UNSYNCED) or a copy isn't confirmed yet (UNCONFIRMED_RECOVERY: annex §1.11, F3), so
   *  the page can offer Download first. */
  async clearOrigin() {
    if (this.unsynced()) throw Object.assign(new Error("not everything is saved to the project yet"), { code: "UNSYNCED" });
    const unconfirmed = () => Object.assign(new Error("a recent save isn't confirmed in the project yet"), { code: "UNCONFIRMED_RECOVERY" });
    if (this.drafts && (await this.drafts.unconfirmed(this.placement()))) throw unconfirmed();
    // (an entry another tab kept between the check and the clearing survives it, and sign-out is refused)
    if (this.drafts && (await this.drafts.clearAll(this.placement())) > 0) throw unconfirmed();
  }

  /** `cb({drafts, recovery})`: unsaved drafts from other tabs (on open), and recovery copies a read didn't find in the
   *  project's file (annex §1.11): the page offers them. */
  onOffer(cb) { this.offerListeners.add(cb); return () => this.offerListeners.delete(cb); }

  // The note's text replaced in its own cell: that cell is the person's from here on, and `doc` a document like any other.
  claimNote(doc) {
    if (!this.writesEnabled || !Array.isArray(doc?.cells)) return;
    const note = doc.cells.find((c) => noteIds.get(c?.id) === false);
    if (note && !isNote(note.code) && doc.cells.some((c) => c?.code?.trim())) noteIds.set(note.id, true);
  }

  // The exact marker also protects a placeholder edited on this page. A cell claimed from a note is one again only with the
  // note's words, while that note is shown (an edit of it undone), or as the exact note, saved late.
  isPlaceholder(doc) {
    if (!Array.isArray(doc?.cells)) return false;
    if (this.writesEnabled && placeholderShape(doc, this.path)) return true;
    return doc.cells.some((c) => noteIds.has(c?.id) && (!noteIds.get(c.id) || (this.placeholderShown && c.id === this.noteId && isNote(c.code)) || this.uneditedPlaceholder(doc)));
  }

  // (a draft of `doc` as asked to be saved; kept in IndexedDB; a failure to keep it is said, never silent: a plan review finding)
  keepDraft(doc) {
    if (this.isPlaceholder(doc)) return;
    // A retry of the same snapshot still represents its first generation, even
    // if another change event arrived before the editor supplied its next snapshot.
    if (doc !== this.lastDoc || this.lastDocGen == null) this.lastDocGen = this.editGen;
    this.lastDoc = doc;
    if (!this.drafts) return;
    // (kept again after a failure: no longer said, at once, as a draft event only: no state is re-reported, so the
    //  dialog's own detail (a failed choice's reason) stays and a dialog closed by Save as copy stays closed: a Codex review)
    // (only the latest write decides: one overtaken by a newer write, or by edits discarded (Reload, discardUnsaved),
    //  says nothing when it settles, so a late failure never warns about changes no longer here: a Codex review)
    const seq = ++this.draftSeq;
    this.drafts.writeDraft(doc, this.diskSha, this.lastDocGen).then(() => { if (seq === this.draftSeq) this.setDraftProblem(null); }, () => {
      if (seq !== this.draftSeq) return;
      this.setDraftProblem("Your unsaved changes can't be kept in this browser: download a copy.");
      this.setState(this.state, this.baseProblem);
    });
  }

  /** `cb(draftProblem)` whenever whether a draft can be kept here changes (null: kept, or nothing left to keep). */
  onDraftProblem(cb) { this.draftListeners.add(cb); return () => this.draftListeners.delete(cb); }
  setDraftProblem(p) {
    if ((this.draftProblem ?? null) === p) return;
    this.draftProblem = p;
    this.problem = [this.baseProblem, this.draftProblem].filter(Boolean).join(" ") || null;
    for (const cb of [...this.draftListeners]) cb(p);
  }

  // (a read of the file whose sha is `sha`, started on placement `at`: recovery copies record or drop; non-matching ones
  //  are offered; on open, other tabs' unsaved drafts too.  A read without a checksum confirms nothing (every copy is
  //  offered); nor does one when, as each copy is decided (drafts.js), a move is unsettled or the revision isn't the
  //  read's any more: a Codex review)
  // (`epoch`: the one its read began in; a lapse, reconnect or close since means it confirms nothing and offers nothing)
  // (`moves`: the move events seen when its read began; one since, even if settled at once, means it confirms nothing,
  //  and so does a revision no settled move announced yet (its event still to come): a Codex review of #5559)
  async observed(sha, opening = false, at = this.placement(), epoch = this.epoch, moves = this.moves) {
    // (a write of ours pending or on the wire: the file may be ours already, or about to be; a read now confirms nothing
    //  and offers no copy this tab is replacing: a tests review)
    if (!this.drafts || (!opening && (this.inflight || this.pending))) return;
    try {
      this.settleMove();
      const current = () => (this.settled() && this.moves === moves && !this.stale(epoch) ? this.placement() : null);
      const recovery = await this.drafts.observedRead(sha ?? null, at, current);
      const drafts = opening ? await this.drafts.offers(this.isLive) : [];
      if (this.stale(epoch)) return;
      // (every read, offers or none: what it confirmed leaves the page's kept list, web/cocalc/entry-writes.js)
      for (const cb of [...this.offerListeners]) cb({ drafts, recovery });
    } catch {}
  }

  /** Write what's pending at once (sign-out, a hidden page): resolves when nothing is unsynced, rejects with the
   *  store's error ({code}) otherwise. */
  async push() {
    const conflict = () => Object.assign(new Error("the file changed on disk"), { code: "CONFLICT" });
    if (this.asking && this.unsynced()) throw this.lastDisk?.missing ? notFound() : conflict();
    if (this.state === "missing" && this.unsynced()) throw notFound();
    // A refused write cannot start again before reconnect. Don't enqueue an unreachable waiter.
    if (this.pending && this.lastError?.code === "ARCHIVED" && (this.paused || this.state === "refused")) throw this.lastError;
    if ((this.pending || this.inflight) && this.runOnly) {
      this.pump();
      const error = readOnlyRefused();
      if (this.lastError?.code === "ARCHIVED") error.code = "ARCHIVED";
      throw error;
    }
    if (this.pending) { this.env.clearTimeout(this.writeTimer); this.writeTimer = null; this.lastWrite = -Infinity; }
    if (this.pending || this.inflight) {
      const r = await this.waitForWrite(true);
      if (r?.policy === "ask") throw conflict();
    }
    if (this.unsynced()) throw this.lastError ?? Object.assign(new Error("not saved yet"), { code: "UNSYNCED" });
  }

  // Compare the snapshot the editor supplied, before adding a clock value. Keep the stamped
  // bytes for echo checks and retries, including a write that landed but lost its reply.
  matchesDisk(text) {
    return text === this.diskText || (this.stamped?.text === this.diskText && this.stamped.source === text);
  }
  stampHistory(source, path) {
    if (!this.writes || this.session.caps?.write === false) return source;
    const file = parseExact(source);
    // Keep toIpynb's key order even when the stamp is new. On reopening,
    // kernelspec and language_info already exist, and mode follows the stamp.
    const { sagebrush, ...metadata } = file.metadata;
    const { mode, ...sb } = sagebrush ?? {};
    sb.last_saved = {
      at: new Date(this.env.now()).toISOString().replace(/\.\d{3}Z$/, "Z"),
      // (the name only: this travels inside every copy of the .ipynb a student downloads or hands in; the account id
      //  stays in the project's history envelopes)
      by: { name: accountOf(this.session).name },
      history: { project_id: this.session.projectId, path },
    };
    if (mode !== undefined) sb.mode = mode;
    file.metadata = { ...metadata, sagebrush: sb };
    const stamped = stringifyExact(file, 1);
    return new TextEncoder().encode(stamped).length > MAX_NOTEBOOK_BYTES ? source : stamped;
  }

  // (sends the pending document when it may: one write on the wire, at most one per MIN_WRITE_GAP_MS)
  pump(now = false) {
    if (this.closed) return;
    // Permission may change without a reconnect. Keep the newest snapshot in
    // the queue even when its predecessor is still on the wire.
    if (this.runOnly && (this.pending || this.inflight || this.waiters.length)) {
      // A capability refresh can revoke access without changing the session epoch.
      if (this.writes && this.inflight) this.inflight.accessLost = true;
      this.verifyBeforeRetry = true;
      if (this.pending || this.queuedDoc || this.refusedDoc) {
        this.pending ??= { doc: this.lastDoc, gen: this.lastDocGen };
        this.pending.resume = true;
        this.refusedDoc = this.lastDoc; this.refusedStamp = this.newestStamp;
      }
      if (!this.asking && this.state !== "readOnly") this.restoreState();
      return this.rejectWaiters(readOnlyRefused());
    }
    if (!this.runOnly && this.state === "readOnly") this.restoreState();
    if (this.pending?.resume && !this.asking) {
      const doc = this.newestOwn();
      this.pending = { doc, text: toIpynb(doc), gen: this.lastDocGen };
      this.refusedDoc = null; this.queuedDoc = null;
    }
    if (!this.pending || this.inflight || this.paused) return;
    if (this.asking || this.state === "missing" || this.state === "refused" || this.state === "readOnly") return; // (the page decides first: S3, F16; a file that can't be opened is never written)
    // (a retry after an error waits its backoff, and push() too when the service named the delay; an ordinary save,
    //  the gap since the last write)
    const wait = this.writeBackoff && (this.serverWait || !now) ? this.writeBackoff - (this.env.now() - this.lastFail) : now ? 0 : this.lastWrite + MIN_WRITE_GAP_MS - this.env.now();
    if (wait > 0) {
      if (!this.writeTimer) this.writeTimer = this.env.setTimeout(() => { this.writeTimer = null; this.pump(); }, wait);
      return;
    }
    this.env.clearTimeout(this.writeTimer); this.writeTimer = null;
    const { doc, text, gen } = this.pending;
    this.pending = null;
    if (!this.verifyBeforeRetry && !this.hostChanged && this.matchesDisk(text)) { this.landed(gen, "saved"); return; }
    // A requeued write has its final text already. Only a fresh snapshot gets a stamp.
    if (doc && this.writes) {
      // A second autosave can replace the retry while its lost reply is still unverified.
      if (!this.verifyBeforeRetry || this.stamped?.source !== text)
        this.stamped = { source: text, text: this.stampHistory(text, this.path) };
      this.write(this.stamped.text, gen);
    } else this.write(text, gen);
  }

  async write(text, gen) {
    const epoch = this.epoch, answers = this.answers;
    this.inflight = { text, gen };
    this.lastWrite = this.env.now();
    this.setState("saving");
    // State listeners run synchronously and can change access before dispatch.
    if (this.runOnly || this.paused) {
      this.inflight = null; this.requeue(text, gen); return this.pump();
    }
    if (this.verifyBeforeRetry || this.hostChanged || !this.diskSha) {
      // (after a transport error or a host change, re-read first: annex §1.8, D3)
      const at = this.placement(), moves = this.moves, visit = this.visit;
      let r, ticket = ++this.readSeq;
      try { r = await this.files.read(this.path); } catch (e) { return this.writeFailed(e, text, gen, answers, epoch); }
      if (this.closed) return;
      if (answers !== this.answers) { this.inflight = null; return this.pump(true); }
      if (this.runOnly || epoch !== this.epoch || (!this.writes && (this.asking || this.pending))) {
        this.inflight = null; this.requeue(text, gen); return this.pump(true);
      }
      if (this.movedSince(at, moves)) { this.inflight = null; return this.notVerified(text, gen); }
      if (!this.takeRead(ticket)) {
        // Reuse a newer poll's confirmation of the base or an echo. A slow
        // verification could otherwise be overtaken on every retry.
        const poll = this.inflight.poll;
        if (this.asking || poll?.ticket !== this.seenSeq) return this.retryUnverified(text, gen);
        r = poll.result; ticket = poll.ticket;
      }
      const disk = decode(r.bytes);
      // The previous write may have landed even when the pending snapshot
      // has changed (including an undo back to the old disk text).
      const echo = disk === this.lostWrite;
      // Even with a newer snapshot queued, ask about an outside change.
      // Refresh an older poll's question without sending a CAS under it.
      const outside = !echo && disk !== text && disk !== this.diskText;
      if (this.pending && !this.asking && !outside) return this.retryUnverified(text, gen);
      this.verifyBeforeRetry = false;
      this.lostWrite = null;
      if (echo) this.sawFile(disk);
      if (this.asking || outside) {
        this.inflight = null;
        this.observed(r.sha256, false, at, epoch, moves);
        this.requeue(text, gen);
        this.changed(disk, versionKey(r.version), r.sha256, ticket);
        if (this.asking && visit !== this.visit) { this.markUnknown(); this.checkSoon(0); }
        return;
      }
      if (disk === text) { this.inflight = null; this.wroteFile(text); this.diskText = text; this.diskSha = r.sha256; this.diskKey = versionKey(r.version); this.hostChanged = false; this.lastError = null; this.wrote = true; return this.landed(gen, "saved"); }
      // (never a compare-and-swap against no checksum: fail closed, keep the edit, and try again later)
      if (!r.sha256) return this.writeFailed(Object.assign(new Error("the project didn't give the file's checksum"), { code: "OFFLINE" }), text, gen, answers);
      this.diskText = disk; this.diskKey = versionKey(r.version); this.diskSha = r.sha256;
      this.hostChanged = false;
    }
    const at = this.placement(), moves = this.moves;
    // The write starts with current access, even if verification crossed a refresh.
    if (this.inflight.accessLost) this.inflight.accessLost = false;
    let reply;
    this.sentText = text;
    try {
      reply = await this.files.writeIfUnchanged(this.path, new TextEncoder().encode(text), this.diskSha, { wanted: () => answers === this.answers });
    } catch (e) {
      if (answers === this.answers && e?.code === "OFFLINE") this.lostWrite = text;
      this.answered(!!e?.code && e.code !== "OFFLINE"); // (every other code is a refusal: errors.js)
      return this.writeFailed(e, text, gen, answers, epoch);
    }
    this.inflight = null;
    if (this.closed) return;
    // (what was read meanwhile was made over it; not if a read already found it there, and maybe a later change)
    if (this.sentText === text && !this.hostChanged && !this.movedSince(at, moves)) this.wroteFile(text); else this.answered(false);
    if (answers !== this.answers) return this.pump(true);
    this.writeBackoff = 0; this.serverWait = false; this.lastError = null;
    // (the project moved while the write was out: it landed on the old placement, which may not be the one serving the
    //  file now (an older backup).  Not taken as saved: the edit stays unsynced, its draft kept, the file is re-read,
    //  and a version other than ours asks (annex D3, a Codex review))
    if (this.hostChanged || this.movedSince(at, moves)) return this.notVerified(text, gen);
    this.diskText = text; this.diskSha = reply.sha256; this.diskKey = versionKey(reply.version); this.readPlacement = this.placement();
    this.hostChanged = false; this.wrote = true;
    this.landed(gen, "saved");
    if (this.asking) this.markUnknown(); // (asked about a version this write may have replaced)
    this.checkSoon(0); // (a check right after our own push: plan §2.6)
  }

  // (a new revision seen settles one pending move; the last one settled tells the drafts, with that revision)
  //  (a new revision seen, by a read or a version check, with no move pending isn't taken as settled: its move's event
  //  is still to come (the session emits one for every change of host), and settles at once when it arrives, so a
  //  later matching read confirms: a Codex review, #5559)
  settleMove() {
    const rev = this.placement();
    if (this.pendingMoves > 0 && rev !== this.lastRev) {
      this.pendingMoves--; this.lastRev = rev;
      if (this.pendingMoves === 0) this.drafts?.placementChanged(rev).catch(() => {});
    }
  }

  // (no move pending, and the revision the one the last settled move (or the start of checking) was on)
  settled() { return this.pendingMoves === 0 && this.placement() === this.lastRev; }
  // (whether the project's placement changed since `at` / `moves` were taken)
  movedSince(at, moves) { return this.moves !== moves || this.placement() !== at; }
  // Only a completed observation advances the order. A failed read cannot
  // hide an outside edit. A version alone can establish deletion or no change.
  takeRead(ticket) {
    if (!this.writes) return true;
    if (ticket < this.seenSeq) return false;
    this.seenSeq = ticket;
    return true;
  }
  // A superseded read cannot authorize a write. Keep the latest snapshot;
  // pump waits if the newer observation found a deletion or raised a question.
  retryUnverified(text, gen) {
    this.inflight = null;
    this.requeue(text, gen);
    this.verifyBeforeRetry = true;
    return this.pump(true);
  }
  // (a write, or a read verifying one, that the project answered from before a move: nothing it says is taken as saved;
  //  the edit stays unsynced, its draft kept, and the file is re-read on the new placement first, where a version
  //  other than ours asks)
  notVerified(text, gen) {
    this.hostChanged = true; this.verifyBeforeRetry = true;
    this.requeue(text, gen);
    this.restoreState();
    this.checkSoon(0);
    return this.pump();
  }

  // (a write that didn't land: annex §1.5's table)
  // (`answers`: the page's answers when the write began; one given since (Reload discarded this edit, or Overwrite sent
  //  a newer one) means this outcome decides nothing: a Codex review)
  async writeFailed(e, text, gen, answers, epoch = this.epoch) {
    const accessLost = this.inflight?.accessLost;
    this.inflight = null;
    if (this.closed) return;
    const code = e?.code;
    // A service delay applies even if the snapshot was superseded or access was revoked.
    const delayed = serviceDelay(code);
    if (delayed || this.answers === answers) {
      this.serverWait = delayed; this.lastFail = this.env.now();
      if (delayed) this.writeBackoff = e.retryMs > 0 ? e.retryMs : 5000;
    }
    if (this.answers !== answers) return this.pump(true);
    // A late failure must not pause a new session or replace a poll's question.
    // A conflict re-read can still bring a newer disk version to that question.
    if (this.runOnly || (this.writes && this.state === "missing") || (this.asking && code !== "CONFLICT" && code !== "NOT_FOUND") ||
        ((accessLost || epoch !== this.epoch) && !this.paused && (code === "AUTH_LAPSED" || code === "ARCHIVED"))) {
      this.requeue(text, gen); this.verifyBeforeRetry = true;
      return this.pump(true);
    }
    this.lastError = e;
    if (code === "CONFLICT" || code === "NOT_FOUND") {
      // (re-read: an earlier attempt may have landed with its reply lost; else the file changed or is gone.  The write
      //  counts as on the wire until this read is answered, so a newer save waits for it and an older conflict is never
      //  answered after a newer write: a Codex review)
      this.inflight = { text, gen };
      const at = this.placement(), moves = this.moves, ticket = ++this.readSeq, visit = this.visit;
      let r;
      try { r = await this.files.read(this.path); } catch (e2) {
        this.inflight = null;
        if (this.closed) return;
        if (serviceDelay(e2?.code)) return this.writeFailed(e2, text, gen, answers, epoch);
        // (answered meanwhile (Reload discarded this edit, or Overwrite sent a newer one): this outcome decides nothing)
        if (this.answers !== answers) return this.pump(true);
        // (an answer from before a move, or one overtaken by a question a newer poll asked: it decides nothing)
        if (this.movedSince(at, moves)) return this.notVerified(text, gen);
        if (this.writes && e2?.code === "NOT_FOUND") {
          if (!this.takeRead(ticket)) return this.retryUnverified(text, gen);
          if (this.asking) { this.requeue(text, gen); return this.ask(this.asking, GONE, MISSING); }
        }
        if (this.asking) return this.requeue(text, gen);
        // (gone: the edit kept, and every save waiting is told, never left pending: a Codex review)
        if (e2?.code === "NOT_FOUND") { this.requeue(text, gen); this.setState("missing", GONE); return this.rejectWaiters(notFound()); }
        this.requeue(text, gen); this.writeBackoff = Math.min(this.writeBackoff ? this.writeBackoff * 2 : 1000, BACKOFF_MAX_MS); return this.pump();
      }
      this.inflight = null;
      if (this.closed) return;
      if (this.answers !== answers) return this.pump(true);
      if (this.movedSince(at, moves)) return this.notVerified(text, gen);
      if (!this.takeRead(ticket)) return this.retryUnverified(text, gen);
      this.observed(r.sha256, false, at, this.epoch, moves);
      const disk = decode(r.bytes);
      if (this.writes && this.asking) {
        this.requeue(text, gen);
        this.changed(disk, versionKey(r.version), r.sha256, ticket);
        if (visit !== this.visit) { this.markUnknown(); this.checkSoon(0); }
        return;
      }
      if (disk === text) {
        this.wroteFile(text);
        this.diskText = text; this.diskSha = r.sha256; this.diskKey = versionKey(r.version); this.lastError = null; this.wrote = true;
        return this.landed(gen, "saved");
      }
      this.requeue(text, gen);
      // (a question about what a later read found stands: what this read found is older than the version it offers
      //  (#5650), and a poll reads any newer one.  A question from an earlier read takes what this one found: Codex reviews)
      if (this.asking && ticket < this.seenSeq) return;
      if (disk === this.diskText && r.sha256 && !this.hostChanged) {
        // (the file is again the version this edit was made on (changed and changed back): no question to ask; the
        //  newest edit is written against it, after a backoff)
        this.diskSha = r.sha256; this.diskKey = versionKey(r.version);
        this.writeBackoff = Math.min(this.writeBackoff ? this.writeBackoff * 2 : 1000, BACKOFF_MAX_MS);
        return this.pump();
      }
      let doc = null;
      try { doc = fromFile(this.name, disk); } catch {}
      this.seenSeq = ticket;
      this.sawFile(disk);
      this.ask("diskChanged", CHANGED, { text: disk, key: versionKey(r.version), sha256: r.sha256, doc });
      // (I2: read before this file was shown again: what it asks about isn't known to be the disk now; read again at once)
      if (visit !== this.visit) { this.markUnknown(); this.checkSoon(0); }
      return;
    }
    this.requeue(text, gen);
    if (code === "AUTH_LAPSED") { this.paused = true; this.setState("paused"); return; }
    if (delayed) return this.pump();
    if (code === "DISK_FULL") { this.setState("dirty", "The project's disk is full: free space in CoCalc. Your changes are kept here."); return this.rejectWaiters(e); }
    else if (code === "ARCHIVED") { this.setState("refused", "This project is archived. Open it in CoCalc to restore it; your changes are kept here."); return this.rejectWaiters(e); }
    else {
      // (offline, a timeout, not resident: back off, and re-read before writing again)
      if (code === "PROJECT_NOT_RESIDENT") this.hostChanged = true;
      this.writeBackoff = Math.min(this.writeBackoff ? this.writeBackoff * 2 : 1000, BACKOFF_MAX_MS);
      this.setState("offline", "Not saved: reconnecting");
      this.verifyBeforeRetry = true;
    }
    this.pump();
  }

  // ---- the page's answers to "diskChanged" (S3's dialog; annex §1.7)

  /** Overwrite: write `doc` over the disk version just read (a CAS against it, so a third change asks again).  The
   *  kept document gets an unsaved generation even from a clean tab (a plan review finding). */
  overwrite(doc) {
    // Refuse before adopting the outside version or pumping an older ARCHIVED write (#15980).
    if (dialogReadOnly(this)) return Promise.reject(readOnlyRefused());
    this.claimNote(doc);
    if (this.isPlaceholder(doc)) return Promise.reject(placeholderRefused());
    // The dialog takes a fresh snapshot. For a retry of an older snapshot use the newest kept edit.
    const stamp = this.docStamps.get(doc);
    const retry = stamp !== undefined && stamp < this.newestStamp;
    if (retry) doc = this.newestOwn();
    const d = this.diskSeen();
    if (!d || !doc) return Promise.reject(new Error("nothing to overwrite"));
    if (d.missing) return Promise.reject(notFound()); // (the file is gone: nothing to write over; Save as copy remains)
    // (I2: never over a version not read since this file was shown again)
    if (d.unknown) return Promise.reject(Object.assign(new Error("the file is being checked again: try in a moment"), { code: "CHECKING" }));
    this.adopt(d);
    // newestOwn can decode a submitted snapshot from its frozen bytes. Keep
    // its original lastDocGen even though the decoded object has a new identity.
    if (retry) this.lastDoc = doc;
    // Only a clean tab needs a synthetic edit. An older snapshot can't
    // represent a newer change for which the editor hasn't sent a document.
    if (this.editGen <= this.savedGen) { this.editGen++; this.lastDocGen = null; }
    this.setState("dirty");
    const p = this.save(doc);
    this.pump(true);
    // (a write that fails (disk full, archived): the question stands, with every choice still there: a Codex review)
    return p.catch((e) => {
      if (!this.asking && !this.closed) {
        const now = e?.code === "NOT_FOUND" ? MISSING : d;
        this.lastDisk = now; this.ask("diskChanged", now.missing ? GONE : "Not overwritten: the save failed. Your changes are kept here.", now);
      }
      throw e;
    });
  }
  /** Reload: the disk version replaces what's here (the page applies the returned document as a replace). */
  reload() {
    const d = this.diskSeen();
    if (!d || d.doc === null || d.unknown) return null; // (never "reload" a file that isn't a notebook, or a version not read since it was shown again (I2): nothing changes)
    this.adopt(d);
    this.pending = null; this.savedGen = this.editGen; this.refusedDoc = null;
    if (this.writesEnabled) this.newestStamp = this.stamp();
    // (nothing unsaved is left, so no draft is missing: the warning goes, a Codex review)
    this.draftSeq++; this.setDraftProblem(null);
    // (and never brought back by a later re-attach: a Codex review)
    this.lastDoc = null; this.queuedDoc = null;
    // (a write still on the wire holds the discarded edit too: never shown again by a re-attach: a Codex review)
    if (this.inflight) this.inflight.dropped = true;
    // (the changes discarded are no draft to offer or to keep sign-out from clearing: a Codex review)
    this.drafts?.dropDraft().catch(() => {});
    this.resolveWaiters("saved");
    this.setState(this.session?.caps?.write === false ? "readOnly" : "clean");
    return d.doc;
  }
  /** Save as copy: `doc` goes into a new file beside this one, `<name> (my copy <yyyy-mm-dd hhmm>).ipynb`, by an
   *  exclusive create (an existing file is never replaced; a taken name gets " 2", " 3" ...).  Resolves the new path;
   *  the page then opens it (the original file is left as it is on disk). */
  async saveAsCopy(doc, date = new Date(this.env.now()), { userEntry = false } = {}) {
    if (this.asking) this.claimNote(doc); // (the page can still show what was typed over the note)
    // (an offered entry marked as the user's (placeholder: false) is theirs even if its text quotes a refusal; this
    //  page's own placeholder, by its marker, never is)
    if (userEntry ? doc?.cells?.some?.((c) => noteIds.get(c?.id) === false) : this.isPlaceholder(doc)) throw placeholderRefused();
    const dir = this.path.includes("/") ? this.path.slice(0, this.path.lastIndexOf("/") + 1) : "";
    const base = this.name.replace(/\.ipynb$/i, "");
    const p2 = (n) => String(n).padStart(2, "0");
    const stamp = `${date.getFullYear()}-${p2(date.getMonth() + 1)}-${p2(date.getDate())} ${p2(date.getHours())}${p2(date.getMinutes())}`;
    const text = toIpynb(doc);
    for (let i = 1; i <= 20; i++) {
      if (dialogReadOnly(this)) throw readOnlyRefused();
      const path = `${dir}${base} (my copy ${stamp}${i > 1 ? ` ${i}` : ""}).ipynb`;
      const bytes = new TextEncoder().encode(this.stampHistory(text, path));
      try { await this.files.create(path, bytes); return path; } catch (e) { if (e?.code !== "EEXIST") throw e; }
    }
    throw Object.assign(new Error("no free name for the copy"), { code: "EEXIST" });
  }
  /** Cancel: keep editing, with saving held for this file until Overwrite, Reload or Save as copy. */
  hold() { this.answers++; this.asking = "held"; this.askProblem = HELD; this.setState("held", HELD); }
  diskSeen() { return this.lastDisk ?? null; }
  adopt(d) { this.answers++; this.placeholderShown = false; this.lostWrite = null; this.diskText = d.text; this.diskSha = d.sha256 ?? null; this.diskKey = d.key; this.readPlacement = this.placement(); this.hostChanged = false; this.lastDisk = null; this.asking = null; this.wrote = false; }

  // (the page is asked about the disk version `disk`: the state says so, and every save waiting is answered so)
  ask(kind, problem, disk) {
    this.asking = kind; this.askProblem = problem;
    this.setState(kind, problem, disk);
    this.resolveWaiters(this.askResult());
  }
  askResult() { return { conflict: this.lastDisk?.doc ?? null, policy: "ask" }; }

  // (the unsent document goes back as pending, unless a newer one was asked for meanwhile)
  requeue(text, gen) {
    if (!this.pending) this.pending = { text, gen };
  }

  // (the write holding generation `gen` landed: waiters up to it resolve; the state follows)
  landed(gen, result) {
    this.landedSeq++;
    this.savedGen = Math.max(this.savedGen, gen);
    // (everything asked for is in the project: the draft becomes a recovery copy, kept until confirmed: F3)
    if (this.drafts && this.savedGen >= this.editGen && this.lastDoc && !this.pending && this.queuedDoc == null && !this.isPlaceholder(this.lastDoc)) {
      // The confirmed bytes include the save stamp. An editor snapshot can
      // change while the write is out, even before the draft queue runs.
      const saved = fromFile(this.name, this.diskText);
      // (its time is the save's, as the store knows it, so the 24 h a confirming read waits are the copy's own)
      this.drafts.saved(saved, this.diskSha, this.placement(), gen, this.env.now()).catch(() => {});
      this.confirmAt = this.env.now() + RECOVERY_KEEP_MS + 1;
    }
    const done = this.waiters.filter((w) => w.gen <= gen);
    this.waiters = this.waiters.filter((w) => w.gen > gen);
    for (const w of done) w.resolve(result);
    this.restoreState();
    if (this.pending) this.pump();
  }
  resolveWaiters(result) { const ws = this.waiters; this.waiters = []; for (const w of ws) w.resolve(result); }
  rejectWaiters(e) { const ws = this.waiters; this.waiters = []; for (const w of ws) w.reject(e); }

  /** `cb(doc, {clean: true})` with each document the store reloads silently (the notebook applies it with applyRemote);
   *  clean: nothing here was unsaved, so what the notebook shows is what the file held. */
  subscribe(cb) {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  /** `cb({state, problem, disk?})` on every change of state ("clean", "dirty", "diskChanged", "missing", "paused",
   *  "readOnly", "refused"). */
  onState(cb) {
    this.stateListeners.add(cb);
    return () => this.stateListeners.delete(cb);
  }

  /** The page calls these from the notebook's events: "dirty" (an edit, keystrokes included), and runs starting and
   *  ending (a running cell's outputs are about to change the document, so it counts as unsaved). */
  markEdited() {
    this.editGen++;
    if (this.placeholderShown) this.placeholderEdits.push({ gen: this.editGen, at: this.stampSeq });
    if (this.state === "clean") this.setState("dirty");
  }
  runStarted() { this.running++; }
  runEnded() { this.running = Math.max(0, this.running - 1); this.settleDirty(); }
  /** `f()` hands over, now, what the page shows of this file and hasn't saved yet (as its autosave would, 500 ms after the
   *  last change); null: no page. */
  onHandOver(f) { this.handOver = f; }
  /** This file isn't writable here: the page then locks the notebook's edits (its cells, title and language) while its
   *  cells still run as ever, so nothing is offered as an edit only to be refused as a save (#6276). */
  get runOnly() { return this.session?.caps?.write === false; }
  /** Typing not yet handed to a save (the notebook saves 500 ms after the last change): counted as unsaved, so a
   *  change from elsewhere seen meanwhile asks instead of merging over it.  On until the page says otherwise. */
  markTyping(on) { this.typing = !!on; this.settleDirty(); }
  // (typing or a run that ended with nothing to save may be all that kept the state "dirty", as when access returned
  //  after a Reload while either was under way: nothing else would say "clean" then, #17692)
  settleDirty() { if (!this.closed && this.state === "dirty" && !this.hasUnsaved()) this.restoreState(); }
  /** Whether anything here isn't in the project's file. */
  // (this file's own edits not in the project yet, as the store records them; no typing flag, no run under way)
  ownUnsaved() { return !!this.asking || this.queuedDoc != null || this.pending !== null || this.inflight !== null || this.editGen > this.savedGen || this.refusedDoc != null; }
  /** The page's newest document while its save waits behind an earlier one (web/notebook/notebook.js queueSave): kept
   *  now as the draft and as what a re-attach shows; its save() comes when the earlier one is answered. */
  noteQueued(doc, stamp = this.stamp()) {
    if (!Number.isSafeInteger(stamp)) return;
    this.claimNote(doc);
    if (this.isPlaceholder(doc) && (this.writesEnabled || this.placeholderShown || this.uneditedPlaceholder(doc))) return this.keepPlaceholder(doc, stamp);
    this.placeholderGen = this.editGen; // (as save's)
    stamp = this.documentStamp(doc, stamp);
    if (stamp < this.newestStamp) return; // (I1: older than one kept: never over it)
    this.newestStamp = stamp; this.queuedStamp = stamp; this.queuedDoc = doc; this.keepDraft(doc);
  }
  /** The next stamp (I1): the page takes one for each document as it asks to keep or save it. */
  stamp() { return ++this.stampSeq; }
  // saved() retries the same snapshot from a notebook left behind. Its new request number
  // must not move it ahead of a later visit's edit, even while waiting in the queue.
  documentStamp(doc, stamp) {
    if (!this.writesEnabled) return stamp;
    if (!this.docStamps.has(doc)) this.docStamps.set(doc, stamp);
    return this.docStamps.get(doc);
  }
  // (a save of a document older than one this store already keeps (I1): never written, never the draft.  A newer one
  //  queued is sent now in its place; else its answer is the newer one's: the question, the write under way, or saved)
  older(st) {
    if (this.queuedDoc != null && this.queuedStamp >= this.newestStamp) return this.save(this.queuedDoc, { stamp: this.queuedStamp });
    if (this.state === "refused" || this.runOnly) return Promise.reject(Object.assign(new Error(this.problem ?? "not saved"), { refused: true }));
    if (this.asking) return Promise.resolve(this.askResult());
    if (this.state === "missing") return Promise.reject(notFound());
    return this.waitForWrite();
  }
  // (I2: the file shown again with the question open: its disk version is unknown until a read made now succeeds;
  //  meanwhile Reload and Overwrite are off.  A check already out is let finish first, and never counts: it may hold an
  //  older answer.  A read that fails leaves them off (the next check that succeeds brings them back))
  async recheck() {
    const prior = this.checking;
    if (prior) await prior.catch(() => {});
    if (!this.asking || this.closed) return;
    this.markUnknown();
    const epoch = this.epoch;
    const once = async () => {
      const p = this.checkOnce(epoch).catch(() => {});
      this.checking = p; this.checkingEpoch = epoch;
      try { await p; } finally { if (this.checking === p) this.checking = null; }
    };
    await once();
    // (and confirmed: a read's answer can be out of date by the time it lands (the file changed, or went, while it was
    //  out: a Codex review, overlapping rechecks), so the version is asked once more; moved on since, it's read again.
    //  Still moving after a few rounds: left unknown, Reload and Overwrite off, for the next check to decide)
    for (let round = 0; round < 3; round++) {
      if (!this.asking || this.stale(epoch)) return;
      const d = this.lastDisk;
      if (!d || d.unknown) return; // (the read failed: unknown already)
      const answers = this.writes ? this.answers : undefined;
      let v, ticket = this.writes ? ++this.readSeq : undefined;
      try { [v] = await this.files.versions([this.path]); } catch { if (!this.stale(epoch, answers, ticket) && this.asking) this.markUnknown(); return; }
      if (!this.asking || this.stale(epoch, answers, ticket)) return;
      if (!v || v.missing) {
        this.takeRead(ticket);
        if (!d.missing) { this.askProblem = GONE; this.setState(this.asking, GONE, MISSING); }
        return;
      }
      if (!d.missing && versionKey(v) === d.key) { this.takeRead(ticket); return; }
      let r;
      if (this.writes) ticket = ++this.readSeq;
      try { r = await this.files.read(this.path); } catch { if (!this.stale(epoch, answers, ticket) && this.asking) this.markUnknown(); return; }
      if (!this.asking || this.stale(epoch, answers) || !this.takeRead(ticket)) return;
      const text = decode(r.bytes);
      if (!d.missing && text === d.text) return; // (confirmed by content: the same file)
      this.changed(text, versionKey(r.version), r.sha256 ?? null, ticket); // (moved on: the question is about this version; confirmed next round)
    }
    if (this.asking && !this.stale(epoch)) this.markUnknown();
  }
  markUnknown() {
    const d = this.lastDisk;
    if (!d || d.unknown || d.missing) return;
    this.lastDisk = { text: null, key: d.key, sha256: null, doc: null, unknown: true, known: d };
    this.setState(this.asking, this.askProblem, this.lastDisk);
  }
  // (I1: a refused edit can be newer than even the queued or pending write. Once overtaken it never wins again.)
  newestOwn() {
    if (this.refusedDoc && this.refusedStamp === this.newestStamp) return this.refusedDoc;
    if (this.queuedDoc) return this.queuedDoc;
    if (this.pending?.doc) return this.pending.doc;
    for (const text of [this.pending?.text, this.inflight?.dropped ? null : this.inflight?.text]) {
      if (text == null) continue;
      try { return fromFile(this.name, text); } catch { /* (not readable back: the next one) */ }
    }
    return this.lastDoc ?? null;
  }
  hasUnsaved() {
    // Reload discarded this edit. Restoring write access before its reply must leave the page clean.
    const writing = this.inflight !== null && !(this.writes && this.inflight.dropped);
    return this.editGen > this.savedGen || this.running > 0 || !!this.typing || this.pending !== null || writing || this.refusedDoc != null;
  }
  /** Whether an edit refused here differs from the refusal shown (#6279), in anything: a setting or an attachment too; an
   *  edit undone again (the editor as it was opened) holds nothing to keep. */
  refusedEdited() { return this.refusedDoc != null && this.refusedDoc !== this.refusedUndone; }
  /** Whether a reconnect's read of the file would replace anything of this tab's own (#6279): an edit refused here
   *  (refusedEdited), a document queued behind an earlier save (noteQueued) or a save not answered yet; discardUnsaved
   *  drops them all, so a flush that hasn't settled leaves them held, never read over. */
  heldEdits() { return this.refusedEdited() || this.queuedDoc != null || this.pending !== null || this.inflight !== null; }
  /** The edits chosen to be discarded (sign-out and discard): none counts as unsaved any more. */
  //  (the queued and last-asked documents too: a later re-attach never brings back what was chosen to be discarded: a SEC
  //  review)
  discardUnsaved() {
    this.refusedDoc = null; this.pending = null; this.queuedDoc = null; this.lastDoc = null;
    if (this.inflight) { this.answers++; this.inflight.dropped = true; }
    if (this.writes) this.newestStamp = this.stamp();
    this.savedGen = this.editGen; this.running = 0; this.draftSeq++; this.setDraftProblem(null);
    this.resolveWaiters("saved");
  }

  close() {
    if (this.closed) return;
    this.closed = true; this.epoch++;
    if (this.historyReady) this.detachHistory();
    this.env.clearTimeout(this.timer); this.timer = null;
    for (const off of this.offs) off();
    this.offs = [];
    for (const cb of [...(this.closeListeners ?? [])]) { try { cb(); } catch {} }
    this.closeListeners = null;
  }
  /** `cb()` once, when the store closes (sign-out, the page leaving the file); at once if it already has. */
  onClose(cb) {
    if (this.closed) { cb(); return () => {}; }
    (this.closeListeners ??= new Set()).add(cb);
    return () => this.closeListeners?.delete(cb);
  }

  // ---- the change check

  /** Starts checking the open file (once, after the first read). */
  start() {
    if (this.offs.length || this.closed) return;
    this.offs.push(this.env.onVisibility(() => { if (!this.env.hidden()) this.checkSoon(0); else this.schedule(); }));
    const s = this.session;
    if (s?.on) {
      // (a host change before this, as the opening read's retry after PLACEMENT_STALE, was never announced to this store:
      //  the revision now is the one its moves count from, a Codex review of #5559)
      this.lastRev = this.placement();
      this.offs.push(s.on("authLapse", () => { this.epoch++; this.paused = true; this.env.clearTimeout(this.timer); this.setState("paused"); }));
      this.offs.push(s.on("reconnected", () => {
        this.epoch++; this.paused = false; this.verifyBeforeRetry = true;
        // ARCHIVED also resumes the newest snapshot, but only on reconnect.
        if (this.pending && this.lastError?.code === "ARCHIVED" && !this.asking && !this.onRefusal) {
          if (this.refusedDoc || this.queuedDoc) this.pending.resume = true;
          this.setState(this.runOnly ? "readOnly" : "dirty");
        } else this.restoreState();
        this.checkSoon(0); this.pump(true);
      }));
      this.offs.push(s.on("placementChanged", () => { this.moves++; this.hostChanged = true; this.pendingMoves++; this.lastRev ??= this.placement(); this.settleMove(); this.checkSoon(0); }));
    }
    this.schedule();
  }

  /** The next check: now (`ms` 0), or after the visible/hidden interval (or the transport backoff). */
  schedule() {
    if (this.closed || this.paused) return;
    const ms = this.backoff || (this.env.hidden() ? CHECK_HIDDEN_MS : CHECK_VISIBLE_MS);
    this.checkSoon(ms);
  }
  checkSoon(ms) {
    if (this.closed || this.paused) return;
    this.env.clearTimeout(this.timer);
    this.timer = this.env.setTimeout(() => { this.timer = null; this.check().finally(() => this.schedule()); }, ms);
  }

  /** One check of the open file's version, and what follows from it.  One at a time. */
  check() {
    if (this.writes && !this.closed && (this.runOnly || this.state === "readOnly")) this.pump(true);
    // (one at a time, within an epoch: a check left over from before a lapse or reconnect doesn't stand in for a new one)
    if (this.checking && this.checkingEpoch === this.epoch) return this.checking;
    const epoch = this.epoch;
    const p = this.checkOnce(epoch).finally(() => { if (this.checking === p) this.checking = null; });
    this.checking = p; this.checkingEpoch = epoch;
    return p;
  }
  async checkOnce(epoch = this.epoch) {
    // (a file that couldn't be opened again asks nothing until it's opened again: nothing to reload into, or overwrite)
    if (this.closed || this.paused || this.diskText === null || this.state === "refused") return;
    const visit = this.visit, answers = this.answers;
    const versionTicket = this.writes ? ++this.readSeq : 0, landed = this.landedSeq;
    // (an open failed while this check was out: the page shows the refusal, and what was read before it decides nothing)
    const refusal = this.refusal, overtaken = () => this.writesEnabled && this.refusal !== refusal;
    let v;
    try {
      [v] = await this.files.versions([this.path]);
    } catch (e) {
      if (this.stale(epoch, answers, versionTicket)) return;
      if (this.asking) this.markUnknown(); // (I2: a failed check while asking: the disk's version isn't known)
      return this.failed(e);
    }
    // (closed, or the sign-in lapsed, while the call was out: what it found is no longer acted on)
    if (this.stale(epoch, answers, versionTicket) || overtaken() || (this.writes && landed !== this.landedSeq)) return;
    if (!v || v.missing) {
      this.takeRead(versionTicket);
      this.backoff = 0;
      // (asking or held: the question stays, about a file that's gone now: no Reload, no Overwrite; Save as copy remains)
      if (this.asking) { if (!this.lastDisk?.missing) { this.askProblem = GONE; this.setState(this.asking, GONE, MISSING); } return; }
      // (a save waiting its gap is told now, its edit kept: never left pending while the file is gone, a Codex review)
      this.setState("missing", GONE);
      return this.rejectWaiters(notFound());
    }
    // (unchanged: the version last read, or, while asking or held, the one asked about (a review note))
    if (versionKey(v) === (this.asking ? this.lastDisk?.key : this.diskKey)) {
      // A matching version can supersede verification only if the write can
      // use the cached bytes and checksum on this placement.
      const inflight = this.writes && !this.asking && this.inflight;
      if (!inflight || (!this.hostChanged && this.settled() && this.diskSha)) {
        this.takeRead(versionTicket);
        if (inflight) inflight.poll = { ticket: versionTicket, result: { bytes: this.diskText, sha256: this.diskSha, version: v } };
      }
      // (the notebook opened again on a file already read; a change found while nothing could be recorded)
      this.outsideFrom ??= (this.asking ? this.lastDisk?.text ?? this.lastDisk?.known?.text : this.diskText) ?? null;
      this.journalOutside();
      // (I2: read now, unchanged since the version asked about: its choices are back)
      if (this.asking && this.lastDisk?.unknown) { this.lastDisk = this.lastDisk.known; this.setState(this.asking, this.askProblem, this.lastDisk); }
      // (the file back after a deletion: the kept edit is sent again, a compare-and-swap against the version it was
      //  made on, so a different file there asks first)
      this.fileBack();
      this.settleMove(); // (a pending move's new revision is seen here too, with no read)
      if (this.dueScan && this.drafts && !this.scanning) this.scanDue(epoch);
      if (this.confirmAt !== null && this.env.now() >= this.confirmAt && this.settled() && !this.asking && !this.inflight && !this.pending) return this.confirmRead(epoch);
      this.backoff = 0; // (the error streak ends only when a whole check succeeds: Codex review)
      return;
    }
    const at = this.placement(), moves = this.moves, seq = this.landedSeq, ticket = ++this.readSeq;
    let r;
    try { r = await this.files.read(this.path); } catch (e) {
      if (this.stale(epoch, answers, ticket)) return;
      if (this.asking) this.markUnknown();
      return this.failed(e);
    }
    if (this.stale(epoch, answers, ticket) || overtaken()) return;
    this.backoff = 0;
    // (a write of ours landed while this read was out: what it read is older than what we know; the next check reads
    //  again: a Codex review)
    if (this.landedSeq !== seq) return;
    const text = decode(r.bytes);
    if (this.writes && this.inflight) this.inflight.poll = { ticket, result: { ...r, bytes: text } };
    this.observed(r.sha256, false, at, epoch, moves);
    this.changed(text, versionKey(r.version), r.sha256, ticket);
    // (I2: read before this file was shown again: what it asks about isn't known to be the disk now; read again at once)
    if (this.asking && visit !== this.visit) { this.markUnknown(); this.checkSoon(0); }
  }

  // (one read of a file left unchanged, once this tab's recovery copy may be confirmed: it records the confirmation, or
  //  offers the copy if the file lacks it; tried again on the next check if the read fails)
  //  (kept due, and tried again, after a failure (with the check's backoff), a move while it was out, or a write of ours
  //  landing meanwhile: a Codex review)
  async confirmRead(epoch) {
    const answers = this.answers;
    const at = this.placement(), moves = this.moves, seq = this.landedSeq, ticket = ++this.readSeq;
    let r;
    try { r = await this.files.read(this.path); } catch (e) { return this.stale(epoch, answers, ticket) ? undefined : this.failed(e); }
    if (this.stale(epoch, answers)) return;
    this.backoff = 0;
    if (this.landedSeq !== seq || this.movedSince(at, moves) || !this.settled() || !this.takeRead(ticket)) return;
    const text = decode(r.bytes);
    // (a file changed between the version check and this read is handled as any change, at once (no wait between))
    if (text !== this.diskText) { this.observed(r.sha256, false, at, epoch, moves); return this.changed(text, versionKey(r.version), r.sha256, ticket); }
    const due = this.confirmAt;
    this.confirmAt = null;
    await this.observed(r.sha256, false, at, epoch, moves);
    // (a lapse, reconnect or move event while it was decided: it decided nothing, so the confirmation stays due; else a
    //  later copy of the same text, from another tab, is looked for by the next check)
    if ((this.stale(epoch, answers) || this.moves !== moves) && this.confirmAt === null) this.confirmAt = due;
    else this.dueScan = true;
  }

  // (when a copy matching the file can next be confirmed, asked of the drafts beside the checks, never awaited by one: a
  //  slow storage never holds up the polling (a Codex review); one at a time, and done only when it completes in its
  //  epoch, so one interrupted is asked again by a later check)
  async scanDue(epoch) {
    this.scanning = true;
    let due;
    try { due = await this.drafts.confirmDue(this.diskSha); } catch { due = undefined; }
    this.scanning = false;
    if (this.stale(epoch) || due === undefined) return;
    this.dueScan = false;
    if (due !== null && (this.confirmAt === null || due < this.confirmAt)) this.confirmAt = due;
  }

  // (the file is as last read. Under the refusal, with nothing made here meanwhile and nothing asked, it is shown again;
  //  with an edit, that is left for the next open, which shows it, and asks. After a deletion, else, the kept edit is sent
  //  again, a compare-and-swap against the version it was made on, so a different file there asks first)
  fileBack() {
    if (this.onRefusal) {
      if (this.asking || this.hasUnsaved()) return;
      let doc;
      try { doc = fromFile(this.name, this.diskText); } catch { return; }
      this.placeholderShown = false; this.lastDoc = doc;
      for (const cb of [...this.listeners]) cb(doc, { clean: true });
      this.restoreState();
    } else if (this.state === "missing") { this.restoreState(); this.pump(); }
  }

  /** The file on disk is `text` (its version's key `key`), and differs from the version last read. */
  changed(text, key, sha256 = null, ticket = ++this.readSeq) {
    // (already asking, or held by Cancel: the newest disk version, whatever it is (the original again, or not a notebook
    //  any more), is the one the dialog offers, never an older one; the question stays until it's answered)
    // (a reply overtaken by a later read's, already taken: it decides nothing; the next check reads again)
    if (this.asking && ticket < this.seenSeq) return;
    this.seenSeq = Math.max(this.seenSeq, ticket);
    if (this.asking) {
      if (text === this.inflight?.text) this.wroteFile(text); else this.sawFile(text);
      // (our own last write, seen again with everything here in it: nothing left to ask)
      if (this.wrote && text === this.diskText && !this.hasUnsaved() && this.queuedDoc == null) {
        this.diskKey = key; this.readPlacement = this.placement(); this.hostChanged = false;
        this.asking = null; this.askProblem = null; this.lastDisk = null;
        return this.restoreState();
      }
      let d = null;
      try { d = fromFile(this.name, text); } catch {}
      if (text === this.diskText) this.diskKey = key;
      this.lastDisk = { text, key, sha256, doc: d };
      if (this.asking === "diskChanged") this.askProblem = "This file changed on disk again.";
      return this.setState(this.asking, this.askProblem, this.lastDisk);
    }
    // (a touch, or our own echo; the file as we last knew it, on this placement, also ends a host change: review note P3)
    if (text === this.diskText) { this.sawFile(text); this.diskKey = key; this.readPlacement = this.placement(); this.hostChanged = false; this.fileBack(); return; }
    if (this.inflight && text === this.inflight.text) return this.wroteFile(text); // (our write, seen before its reply: annex §1.5 echo rule)
    // A poll can see that same echo during the retry backoff, before verification.
    if (this.verifyBeforeRetry && (this.pending || this.inflight) && text === this.lostWrite) { this.wroteFile(text); this.fileBack(); return; }
    this.sawFile(text);
    let doc;
    try { doc = fromFile(this.name, text); } catch (e) {
      // (never a silent reload of a file that isn't a notebook any more; M2's dialog offers Overwrite or a copy)
      return this.ask("diskChanged", "The file on disk can't be read as a notebook (changed in another program?).", { text, key, sha256, doc: null });
    }
    const hostChanged = this.hostChanged || (this.readPlacement !== null && this.placement() !== this.readPlacement);
    if (!this.hasUnsaved() && !hostChanged) {
      this.diskText = text; this.diskKey = key; this.diskSha = sha256; this.readPlacement = this.placement(); this.wrote = false;
      this.lastDoc = doc; this.placeholderShown = false; // (what the page now shows)
      for (const cb of [...this.listeners]) cb(doc, { clean: true });
      this.restoreState("Reloaded: changed outside Sagebrush");
      return;
    }
    this.ask("diskChanged", hostChanged
      ? "The file in the project isn't the version you last read here (the project was moved or restored)."
      : CHANGED, { text, key, sha256, doc });
  }

  // A poll cannot undo a dialog answer or supersede a more recent read.
  stale(epoch, answers = this.answers, ticket = this.seenSeq) {
    return this.closed || this.paused || epoch !== this.epoch || answers !== this.answers || (this.writes && ticket < this.seenSeq);
  }

  // ---- states

  failed(e) {
    const code = e?.code;
    if (code === "AUTH_LAPSED") { this.paused = true; return this.setState("paused"); }
    // (the server's own delay, as given: the 30 s cap is only for this store's own backoff, Codex review)
    if (serviceDelay(code)) { this.backoff = e.retryMs > 0 ? e.retryMs : 5000; return; }
    if (code === "PROJECT_NOT_RESIDENT" || code === "ARCHIVED") { this.hostChanged = true; this.backoff = BACKOFF_MAX_MS; return; }
    // (OFFLINE, a timeout, anything else: back off 1, 2, 4 ... 30 s, the state as it was)
    this.backoff = Math.min(this.backoff ? this.backoff * 2 : 1000, BACKOFF_MAX_MS);
  }

  restoreState(notice) {
    if (this.state === "refused") return;
    // (after a lapse, say: the refusal as it was, until the file opens again)
    if (this.onRefusal && !this.asking) { if (this.state !== this.refusal.state) this.setState(this.refusal.state, this.refusal.problem); return; }
    // (asking or held: that state again (after a pause, say), never "dirty" or "clean" until the page answers)
    if (this.asking) { if (this.state !== this.asking) this.setState(this.asking, this.askProblem, this.lastDisk ?? undefined); return; }
    this.setState(this.session?.caps?.write === false ? "readOnly" : this.hasUnsaved() ? "dirty" : "clean", notice ?? null);
  }

  // (every state listener told of the state as it stands: a change that moves no state, as a queued save answered)
  emitState() { for (const cb of [...this.stateListeners]) cb({ state: this.state, problem: this.problem }); }

  setState(state, problem = null, disk) {
    // (a draft that can't be kept stays said, beside whatever else is said, until one is kept again: a plan review finding)
    this.state = state; this.baseProblem = problem ?? null;
    this.problem = [this.baseProblem, this.draftProblem].filter(Boolean).join(" ") || null;
    if (disk) this.lastDisk = disk;
    for (const cb of [...this.stateListeners]) cb({ state, problem: this.problem, ...(disk ? { disk } : {}) });
  }

  refuse(base, why, state = "refused", detail = null) {
    // (typed on the refusal shown until now: an edit of that one, held before this one is shown)
    if (this.placeholderShown) this.handOver?.();
    // (what the page shows now is the placeholder, never a document of the user's: the CoCalc entry never reads the file
    //  again over edits made to it (web/cocalc/entry-boot.js, #13713))
    this.placeholderShown = true;
    // (a file that can't be opened now asks nothing: no Overwrite or Reload of it (the placeholder below is never a
    //  document to write: a Codex review))
    this.asking = null; this.askProblem = null; this.lastDisk = null;
    // A change event on the placeholder must not bring back the previous visit's clean snapshot.
    if (this.writesEnabled && !this.ownUnsaved()) this.lastDoc = null;
    this.placeholderGen = this.editGen; this.placeholderEdits = []; this.placeholderEdit = this.placeholderOver = null;
    const problem = `Can't open ${this.label}: ${why}${detail ? ` (${detail})` : ""}.`;
    this.refusal = { state, problem };
    this.setState(state, problem);
    if (noteIds.get(this.noteId) !== false) this.noteId = newNoteId();
    const doc = { name: base, mode: "python", cells: [{ id: this.noteId, type: "markdown", code: `**Can't open ${this.label.replace(/[*_`\\[\]<>]/g, "\\$&")}: ${why.replace(/[*_`\\[\]<>]/g, "\\$&")}.**\n\nThe file is left as it is: nothing here is saved to it.` }] };
    // (typed on the notebook shown until now, and not saved yet: kept as made before the refusal, so undoing an edit of the
    //  refusal never lets go of it)
    if (this.writesEnabled) this.handOver?.();
    this.placeholderSince = this.stampSeq; this.placeholderText = exactText(doc); this.refusedShown.add(this.placeholderText);
    return doc;
  }

  placement() {
    try { return this.session?.placementRevision?.() ?? null; } catch { return null; }
  }
}

/** The page's own timers and visibility. */
function browserEnv() {
  return {
    now: () => Date.now(),
    setTimeout: (f, ms) => setTimeout(f, ms),
    clearTimeout: (t) => clearTimeout(t),
    hidden: () => typeof document !== "undefined" && document.visibilityState === "hidden",
    onVisibility: (cb) => {
      if (typeof document === "undefined") return () => {};
      document.addEventListener("visibilitychange", cb);
      return () => document.removeEventListener("visibilitychange", cb);
    },
  };
}
