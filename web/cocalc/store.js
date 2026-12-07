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

/** Sagebrush's own limit on a notebook it opens from a project (the service reads any size). */
export const MAX_NOTEBOOK_BYTES = 50 * 1024 * 1024;
/** How often the open file's version is checked: visible, hidden (ms). */
export const CHECK_VISIBLE_MS = 10_000;
export const CHECK_HIDDEN_MS = 60_000;
/** The longest wait between checks after transport errors (ms): 1, 2, 4 ... s, then this. */
export const BACKOFF_MAX_MS = 30_000;
/** At most one write per file in this long (ms): the notebook asks 500 ms after each change; the store coalesces. */
export const MIN_WRITE_GAP_MS = 5_000;

const versionKey = (v) => (v && !v.missing ? `${v.size}:${v.mtime_ns}:${v.ino}` : null);
const decode = (bytes) => (typeof bytes === "string" ? bytes : new TextDecoder().decode(bytes));

export class CocalcProjectStore {
  /**
   * @param o.files the file-sync client; o.session the session (events, caps); o.path the notebook's project path;
   * o.env {setTimeout, clearTimeout, hidden(): bool, onVisibility(cb) -> off}, injectable for tests
   */
  constructor({ files, session, path, env = browserEnv(), drafts = null, isLive = async () => false }) {
    this.files = files; this.session = session; this.path = path; this.env = env;
    // (this tab's drafts and recovery copies, web/cocalc/drafts.js; null: none kept, as in tests of the save path alone)
    this.drafts = drafts; this.isLive = isLive; this.offerListeners = new Set();
    this.name = path.split("/").pop();
    this.label = path;
    // (the file as last read: its exact text, its version's key, and the placement it was read on)
    this.diskText = null; this.diskKey = null; this.readPlacement = null;
    // (edits since the last save: the notebook's "dirty" event raises editGen; nothing is saved in M1)
    this.editGen = 0; this.savedGen = 0; this.running = 0;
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
    this.writeTimer = null; this.writeBackoff = 0; this.lastError = null; this.lastFail = 0;
  }

  // ---- the notebook's store interface (as TextFileStore's, web/index.html)

  /** The document, read from the project; a placeholder that says why when it can't be opened (nothing is ever
   *  written over such a file). */
  async load() {
    const base = this.name.replace(/\.ipynb$/i, "");
    try {
      const [v] = await this.files.versions([this.path]);
      if (!v || v.missing) return this.refuse(base, "this file isn't in the project (deleted or renamed?)", "missing");
      if (v.size > MAX_NOTEBOOK_BYTES) return this.refuse(base, `this notebook is ${(v.size / 2 ** 20).toFixed(0)} MB, too large for Sagebrush: open it in CoCalc`);
      const r = await this.files.read(this.path);
      const text = decode(r.bytes);
      let doc;
      try { doc = fromFile(this.name, text); } catch (e) { return this.refuse(base, "it can't be read as a notebook: open it in CoCalc", "refused", e?.message ? String(e.message) : null); }
      this.diskText = text; this.diskKey = versionKey(r.version); this.diskSha = r.sha256 ?? null; this.readPlacement = this.placement();
      this.observed(r.sha256, true);
      this.hostChanged = false;
      this.setState(this.session?.caps?.write === false ? "readOnly" : "clean");
      this.start();
      return doc;
    } catch (e) {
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
  save(doc) {
    if (this.state === "refused" || this.state === "readOnly") return Promise.reject(Object.assign(new Error(this.state === "readOnly" ? "not saved: read-only here" : this.problem ?? "not saved"), { refused: true }));
    // (nothing edited since the last save: nothing is sent, so merely opening a notebook never rewrites it: annex D2)
    if (this.editGen <= this.savedGen && !this.pending && !this.inflight) return Promise.resolve("saved");
    this.keepDraft(doc);
    return new Promise((resolve, reject) => {
      this.pending = { doc, gen: this.editGen };
      this.waiters.push({ resolve, reject, gen: this.editGen });
      this.pump();
    });
  }

  /** Whether anything here isn't in the project yet (for sign-out and the indicator). */
  unsynced() { return this.hasUnsaved() || this.inflight !== null || this.pending !== null; }

  /** Clear this origin's drafts, recovery copies and local history (sign-out).  Refuses, with the reason as `code`,
   *  while anything is unsynced (UNSYNCED) or a copy isn't confirmed yet (UNCONFIRMED_RECOVERY: annex §1.11, F3), so
   *  the page can offer Download first. */
  async clearOrigin() {
    if (this.unsynced()) throw Object.assign(new Error("not everything is saved to the project yet"), { code: "UNSYNCED" });
    if (this.drafts && (await this.drafts.unconfirmed(this.placement()))) throw Object.assign(new Error("a recent save isn't confirmed in the project yet"), { code: "UNCONFIRMED_RECOVERY" });
    await this.drafts?.clearAll();
  }

  /** `cb({drafts, recovery})`: unsaved drafts from other tabs (on open), and recovery copies a read didn't find in the
   *  project's file (annex §1.11): the page offers them. */
  onOffer(cb) { this.offerListeners.add(cb); return () => this.offerListeners.delete(cb); }

  // (a draft of `doc` as asked to be saved; kept in IndexedDB; a failure to keep it is said, never silent: a plan review finding)
  keepDraft(doc) {
    this.lastDoc = doc;
    if (!this.drafts) return;
    this.drafts.writeDraft(doc, this.diskSha, this.editGen).then(() => { this.draftProblem = null; }, () => {
      this.draftProblem = "Your unsaved changes can't be kept in this browser: download a copy.";
      this.setState(this.state, this.draftProblem);
    });
  }

  // (a read of the file whose sha is `sha`: recovery copies record or drop; non-matching ones are offered; on open,
  //  other tabs' unsaved drafts too)
  async observed(sha, opening = false) {
    if (!this.drafts || !sha) return;
    try {
      const recovery = await this.drafts.observedRead(sha, this.placement());
      const drafts = opening ? await this.drafts.offers(this.isLive) : [];
      if (recovery.length || drafts.length) for (const cb of [...this.offerListeners]) cb({ drafts, recovery });
    } catch {}
  }

  /** Write what's pending at once (sign-out, a hidden page): resolves when nothing is unsynced, rejects with the
   *  store's error ({code}) otherwise. */
  async push() {
    if (this.pending) { this.env.clearTimeout(this.writeTimer); this.writeTimer = null; this.lastWrite = -Infinity; }
    const p = this.pending || this.inflight ? new Promise((resolve, reject) => this.waiters.push({ resolve, reject, gen: this.editGen })) : null;
    if (p) { this.pump(true); const r = await p; if (r && typeof r === "object" && r.conflict) throw Object.assign(new Error("the file changed on disk"), { code: "CONFLICT" }); }
    if (this.unsynced()) throw this.lastError ?? Object.assign(new Error("not saved yet"), { code: "UNSYNCED" });
  }

  // (sends the pending document when it may: one write on the wire, at most one per MIN_WRITE_GAP_MS)
  pump(now = false) {
    if (!this.pending || this.inflight || this.closed || this.paused) return;
    if (this.state === "diskChanged" || this.state === "missing" || this.state === "held") return; // (the page decides first: S3, F16)
    // (a retry after an error waits its backoff; an ordinary save, the gap since the last write)
    const wait = now ? 0 : this.writeBackoff ? this.writeBackoff - (this.env.now() - this.lastFail) : this.lastWrite + MIN_WRITE_GAP_MS - this.env.now();
    if (wait > 0) {
      if (!this.writeTimer) this.writeTimer = this.env.setTimeout(() => { this.writeTimer = null; this.pump(); }, wait);
      return;
    }
    const { doc, text: queued, gen } = this.pending;
    this.pending = null;
    const text = queued ?? toIpynb(doc);
    if (text === this.diskText) { this.landed(gen, "saved"); return; } // (nothing to send: this text is the file)
    this.write(text, gen);
  }

  async write(text, gen) {
    const epoch = this.epoch;
    this.inflight = { text, gen };
    this.lastWrite = this.env.now();
    this.setState("saving");
    if (this.verifyBeforeRetry || this.hostChanged || !this.diskSha) {
      // (after a transport error or a host change, re-read first: annex §1.8, D3)
      let r;
      try { r = await this.files.read(this.path); } catch (e) { this.inflight = null; return this.writeFailed(e, text, gen); }
      if (this.closed) return;
      const disk = decode(r.bytes);
      this.verifyBeforeRetry = false;
      if (disk === text) { this.inflight = null; this.diskText = text; this.diskSha = r.sha256; this.diskKey = versionKey(r.version); this.hostChanged = false; this.lastError = null; return this.landed(gen, "saved"); }
      if (disk !== this.diskText) { this.inflight = null; return this.writeFailed(Object.assign(new Error("changed"), { code: "CONFLICT" }), text, gen); }
      // (never a compare-and-swap against no checksum: fail closed, keep the edit, and try again later)
      if (!r.sha256) { this.inflight = null; return this.writeFailed(Object.assign(new Error("the project didn't give the file's checksum"), { code: "OFFLINE" }), text, gen); }
      this.diskSha = r.sha256;
      this.hostChanged = false;
    }
    let reply;
    try {
      reply = await this.files.writeIfUnchanged(this.path, new TextEncoder().encode(text), this.diskSha);
    } catch (e) {
      this.inflight = null;
      // (a lapse error from before a reconnect doesn't pause the store again; the edit is retried, re-reading first)
      if (e?.code === "AUTH_LAPSED" && epoch !== this.epoch && !this.paused) { this.requeue(text, gen); this.verifyBeforeRetry = true; return this.pump(true); }
      return this.writeFailed(e, text, gen);
    }
    this.inflight = null;
    if (this.closed) return;
    this.writeBackoff = 0; this.lastError = null;
    this.diskText = text; this.diskSha = reply.sha256; this.diskKey = versionKey(reply.version); this.readPlacement = this.placement();
    this.hostChanged = false;
    this.landed(gen, "saved");
    this.checkSoon(0); // (a check right after our own push: plan §2.6)
  }

  // (a write that didn't land: annex §1.5's table)
  async writeFailed(e, text, gen) {
    if (this.closed) return;
    const code = e?.code;
    this.lastError = e;
    this.lastFail = this.env.now();
    if (code === "CONFLICT" || code === "NOT_FOUND") {
      // (re-read: an earlier attempt may have landed with its reply lost; else the file changed or is gone)
      let r;
      try { r = await this.files.read(this.path); } catch (e2) {
        if (e2?.code === "NOT_FOUND") { this.requeue(text, gen); return this.setState("missing", "This file was deleted or renamed in CoCalc. Your changes are kept here."); }
        this.requeue(text, gen); this.writeBackoff = Math.min(this.writeBackoff ? this.writeBackoff * 2 : 1000, BACKOFF_MAX_MS); return this.pump();
      }
      const disk = decode(r.bytes);
      if (disk === text) {
        this.diskText = text; this.diskSha = r.sha256; this.diskKey = versionKey(r.version); this.lastError = null;
        return this.landed(gen, "saved");
      }
      this.requeue(text, gen);
      let doc = null;
      try { doc = fromFile(this.name, disk); } catch {}
      this.setState("diskChanged", "This file changed on disk since you opened it.", { text: disk, key: versionKey(r.version), sha256: r.sha256, doc });
      return this.resolveWaiters({ conflict: doc, policy: "ask" });
    }
    this.requeue(text, gen);
    if (code === "AUTH_LAPSED") { this.paused = true; this.setState("paused"); return; }
    if (code === "RATE_LIMITED" || code === "PROJECT_MOVING") this.writeBackoff = e.retryMs > 0 ? e.retryMs : 5000;
    else if (code === "DISK_FULL") { this.setState("dirty", "The project's disk is full: free space in CoCalc. Your changes are kept here."); return this.rejectWaiters(e); }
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
   *  kept document is a new unsaved generation, so it's written even from a clean tab (a plan review finding). */
  overwrite(doc) {
    const d = this.diskSeen();
    if (!d) return Promise.reject(new Error("nothing to overwrite"));
    this.adopt(d);
    this.editGen++;
    this.setState("dirty");
    const p = this.save(doc);
    this.pump(true);
    return p;
  }
  /** Reload: the disk version replaces what's here (the page applies the returned document as a replace). */
  reload() {
    const d = this.diskSeen();
    if (!d) return null;
    this.adopt(d);
    this.pending = null; this.savedGen = this.editGen;
    this.resolveWaiters("saved");
    this.setState(this.session?.caps?.write === false ? "readOnly" : "clean");
    return d.doc;
  }
  /** Save as copy: `doc` goes into a new file beside this one, `<name> (my copy <yyyy-mm-dd hhmm>).ipynb`, by an
   *  exclusive create (an existing file is never replaced; a taken name gets " 2", " 3" ...).  Resolves the new path;
   *  the page then opens it (the original file is left as it is on disk). */
  async saveAsCopy(doc, date = new Date(this.env.now())) {
    const dir = this.path.includes("/") ? this.path.slice(0, this.path.lastIndexOf("/") + 1) : "";
    const base = this.name.replace(/\.ipynb$/i, "");
    const p2 = (n) => String(n).padStart(2, "0");
    const stamp = `${date.getFullYear()}-${p2(date.getMonth() + 1)}-${p2(date.getDate())} ${p2(date.getHours())}${p2(date.getMinutes())}`;
    const bytes = new TextEncoder().encode(toIpynb(doc));
    for (let i = 1; i <= 20; i++) {
      const path = `${dir}${base} (my copy ${stamp}${i > 1 ? ` ${i}` : ""}).ipynb`;
      try { await this.files.create(path, bytes); return path; } catch (e) { if (e?.code !== "EEXIST") throw e; }
    }
    throw Object.assign(new Error("no free name for the copy"), { code: "EEXIST" });
  }
  /** Cancel: keep editing, with saving held for this file until Overwrite, Reload or Save as copy. */
  hold() { this.setState("held", "Not saving: this file changed on disk. Choose Overwrite, Reload or Save as copy."); }
  diskSeen() { return this.lastDisk ?? null; }
  adopt(d) { this.diskText = d.text; this.diskSha = d.sha256 ?? null; this.diskKey = d.key; this.readPlacement = this.placement(); this.hostChanged = false; this.lastDisk = null; }

  // (the unsent document goes back as pending, unless a newer one was asked for meanwhile)
  requeue(text, gen) {
    if (!this.pending) this.pending = { text, gen };
  }

  // (the write holding generation `gen` landed: waiters up to it resolve; the state follows)
  landed(gen, result) {
    this.savedGen = Math.max(this.savedGen, gen);
    // (everything asked for is in the project: the draft becomes a recovery copy, kept until confirmed: F3)
    if (this.drafts && this.savedGen >= this.editGen && this.lastDoc) this.drafts.saved(this.lastDoc, this.diskSha, this.placement()).catch(() => {});
    const done = this.waiters.filter((w) => w.gen <= gen);
    this.waiters = this.waiters.filter((w) => w.gen > gen);
    for (const w of done) w.resolve(result);
    this.restoreState();
    if (this.pending) this.pump();
  }
  resolveWaiters(result) { const ws = this.waiters; this.waiters = []; for (const w of ws) w.resolve(result); }
  rejectWaiters(e) { const ws = this.waiters; this.waiters = []; for (const w of ws) w.reject(e); }

  /** `cb(doc)` with each document the store reloads silently (the notebook applies it with applyRemote). */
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
  markEdited() { this.editGen++; if (this.state === "clean") this.setState("dirty"); }
  runStarted() { this.running++; }
  runEnded() { this.running = Math.max(0, this.running - 1); }
  /** Whether anything here isn't in the project's file. */
  hasUnsaved() { return this.editGen > this.savedGen || this.running > 0; }

  close() {
    this.closed = true; this.epoch++;
    this.env.clearTimeout(this.timer); this.timer = null;
    for (const off of this.offs) off();
    this.offs = [];
  }

  // ---- the change check

  /** Starts checking the open file (once, after the first read). */
  start() {
    if (this.offs.length || this.closed) return;
    this.offs.push(this.env.onVisibility(() => { if (!this.env.hidden()) this.checkSoon(0); else this.schedule(); }));
    const s = this.session;
    if (s?.on) {
      this.offs.push(s.on("authLapse", () => { this.epoch++; this.paused = true; this.env.clearTimeout(this.timer); this.setState("paused"); }));
      this.offs.push(s.on("reconnected", () => { this.epoch++; this.paused = false; this.verifyBeforeRetry = true; this.restoreState(); this.checkSoon(0); this.pump(true); }));
      this.offs.push(s.on("placementChanged", () => { this.hostChanged = true; this.drafts?.placementChanged(this.placement()).catch(() => {}); this.checkSoon(0); }));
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
    // (one at a time, within an epoch: a check left over from before a lapse or reconnect doesn't stand in for a new one)
    if (this.checking && this.checkingEpoch === this.epoch) return this.checking;
    const epoch = this.epoch;
    const p = this.checkOnce(epoch).finally(() => { if (this.checking === p) this.checking = null; });
    this.checking = p; this.checkingEpoch = epoch;
    return p;
  }
  async checkOnce(epoch = this.epoch) {
    if (this.closed || this.paused || this.diskText === null) return;
    let v;
    try {
      [v] = await this.files.versions([this.path]);
    } catch (e) {
      return this.stale(epoch) ? undefined : this.failed(e);
    }
    // (closed, or the sign-in lapsed, while the call was out: what it found is no longer acted on)
    if (this.stale(epoch)) return;
    if (!v || v.missing) { this.backoff = 0; return this.setState("missing", "This file was deleted or renamed in CoCalc. Your changes are kept here."); }
    // (already asking about this very version, or held on it: nothing new to read (a review note))
    if ((this.state === "diskChanged" || this.state === "held") && versionKey(v) === this.lastDisk?.key) return;
    if (versionKey(v) === this.diskKey) {
      this.backoff = 0; // (the error streak ends only when a whole check succeeds: Codex review)
      if (this.state === "missing") this.restoreState();
      return;
    }
    let r;
    try { r = await this.files.read(this.path); } catch (e) { return this.stale(epoch) ? undefined : this.failed(e); }
    if (this.stale(epoch)) return;
    this.backoff = 0;
    this.observed(r.sha256);
    return this.changed(decode(r.bytes), versionKey(r.version), r.sha256);
  }

  /** The file on disk is `text` (its version's key `key`), and differs from the version last read. */
  changed(text, key, sha256 = null) {
    // (a touch, or our own echo; the file as we last knew it, on this placement, also ends a host change: review note P3)
    if (text === this.diskText) { this.diskKey = key; this.readPlacement = this.placement(); this.hostChanged = false; return; }
    if (this.inflight && text === this.inflight.text) return; // (our write, seen before its reply: annex §1.5 echo rule)
    // (already asking, or held by Cancel: the newest disk version is kept for the dialog; the state stays)
    if (this.state === "held" || this.state === "diskChanged") {
      let d = null;
      try { d = fromFile(this.name, text); } catch {}
      this.lastDisk = { text, key, sha256, doc: d };
      if (this.state === "diskChanged") this.setState("diskChanged", "This file changed on disk again.", this.lastDisk);
      return;
    }
    let doc;
    try { doc = fromFile(this.name, text); } catch (e) {
      // (never a silent reload of a file that isn't a notebook any more; M2's dialog offers Overwrite or a copy)
      return this.setState("diskChanged", "The file on disk can't be read as a notebook (changed in another program?).", { text, key, sha256, doc: null });
    }
    const hostChanged = this.hostChanged || (this.readPlacement !== null && this.placement() !== this.readPlacement);
    if (!this.hasUnsaved() && !hostChanged) {
      this.diskText = text; this.diskKey = key; this.diskSha = sha256; this.readPlacement = this.placement();
      for (const cb of [...this.listeners]) cb(doc);
      this.restoreState("Reloaded: changed outside Sagebrush");
      return;
    }
    this.setState("diskChanged", hostChanged
      ? "The file in the project isn't the version you last read here (the project was moved or restored)."
      : "This file changed on disk since you opened it.", { text, key, sha256, doc });
  }

  stale(epoch) { return this.closed || this.paused || epoch !== this.epoch; }

  // ---- states

  failed(e) {
    const code = e?.code;
    if (code === "AUTH_LAPSED") { this.paused = true; return this.setState("paused"); }
    // (the server's own delay, as given: the 30 s cap is only for this store's own backoff, Codex review)
    if (code === "RATE_LIMITED" || code === "PROJECT_MOVING") { this.backoff = e.retryMs > 0 ? e.retryMs : 5000; return; }
    if (code === "PROJECT_NOT_RESIDENT" || code === "ARCHIVED") { this.hostChanged = true; this.backoff = BACKOFF_MAX_MS; return; }
    // (OFFLINE, a timeout, anything else: back off 1, 2, 4 ... 30 s, the state as it was)
    this.backoff = Math.min(this.backoff ? this.backoff * 2 : 1000, BACKOFF_MAX_MS);
  }

  restoreState(notice) {
    if (this.state === "diskChanged" || this.state === "refused" || this.state === "held") return;
    this.setState(this.session?.caps?.write === false ? "readOnly" : this.hasUnsaved() ? "dirty" : "clean", notice ?? null);
  }

  setState(state, problem = null, disk) {
    // (a draft that can't be kept stays said, whatever else happens, until one is kept again: a plan review finding)
    this.state = state; this.problem = problem ?? this.draftProblem ?? null;
    if (disk) this.lastDisk = disk;
    for (const cb of [...this.stateListeners]) cb({ state, problem: this.problem, ...(disk ? { disk } : {}) });
  }

  refuse(base, why, state = "refused", detail = null) {
    this.setState(state, `Can't open ${this.label}: ${why}${detail ? ` (${detail})` : ""}.`);
    return { name: base, mode: "python", cells: [{ id: "cocalc-refused", type: "markdown", code: `**Can't open ${this.label.replace(/[*_`\\[\]<>]/g, "\\$&")}: ${why.replace(/[*_`\\[\]<>]/g, "\\$&")}.**\n\nThe file is left as it is: nothing here is saved to it.` }] };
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
