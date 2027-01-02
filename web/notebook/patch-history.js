// A document's edit history as patchflow patches on records (TimeTravel),
// shared by the notebook's (history.js) and the board's (web/board/history.ts).
// The document is a set of records keyed by their primary keys (a codec from
// createImmerDbCodec(schema)); each change is a patch with its parents, so
// the history is compact and any version can be rebuilt.  Patches are kept
// by a PatchStore (IdbPatchStore: this browser's IndexedDB, shared by the
// tabs that have the document open).  Patches marked {meta: {journal: true}}
// are not versions (the notebook's execution journal).
import { Session, createImmerDbCodec, decodePatchId, encodePatchId, hashString, makeClientId } from "patchflow";
export { createImmerDbCodec, decodePatchId };

// A patch the store refuses (too large, or too many waiting: notebook/stores.js) breaks the chain: the next patch
// would name it as a parent, and a version built on it would be wrong once the page is reloaded (the correctness review's
// CORR-896-1).  So, the invariant: no stored patch's parents reach a refused one.  After a refusal the history is
// paused for this document, in state of a fixed size whatever is edited meanwhile (the hardening review's LIMIT-D761-1):
// - the session is rebuilt from the store, so the refused version is gone from it (until then the open
//   TimeTravel view passes over it: its one id the only one remembered);
// - while paused, an edit never reaches the session: its document is offered to the store as a new root of its
//   own (no parents; its patch the whole document, from nothing), and is kept nowhere if refused;
// - once one is stored, the edits after it are stored, until the session has caught up, as patches from the
//   last one stored (its document the one thing remembered: `tail`), and the session is rebuilt from the store,
//   one rebuild at a time, again until it holds the tail; one of them refused pauses the history again.  Until
//   then the tail is the document as it is now (what's committed, the base of the journal's records and of the
//   next patch: the correctness review's CORR-BE4-1), and the versions stored by themselves are listed once the rebuild holds
//   them, never before (a short lag, never a wrong version: the coordinator's decision on the hardening review's LIMIT-BE4-1);
// - a rebuild is of one generation of the session: init(), clear() and close() start the next, and a rebuild of
//   an earlier one is let go whole, no session swapped in, nothing subscribed (the correctness review's CORR-BE4-2).
// A synced document's paused history also resumes, without an edit, when the server's acknowledgement frees the
// room (resumeAfterAck) or when another device's change arrives (init(), from journal/store.js's remoteArrived).
// The versions before the refusal stay as they were; the refused ones are never offered, here or after a reload.
/** The base of a history's first version (a version's record(doc, base)): no records at all, not an empty document. */
export const NO_VERSIONS = Object.freeze({ noVersions: true });
/** The most a patch's payload (its envelope less time and parents, as doc-sync sends it) may be with an author: a
 * sealed slice's bound (web/workspace/e2e/doc-payload.ts PATCH_SLICE_MAX, 256 KiB) less room for its seal's prefix,
 * id and tag (web/workspace/test-agent-history.mjs checks it stays under PATCH_PAYLOAD_MAX). */
export const AUTHORED_PAYLOAD_MAX = (256 << 10) - 1024;
// A history of many versions opened from its end (`{ recent: true }`: a text file's, a board's; a notebook's journal needs all
// of it): the session holds the versions since a snapshot (stores.js loadFrom), whose document it begins with, and those
// before are read a stretch between two snapshots at a time (back), each a session of its own, once somebody goes there.
// A version that comes and was made before the snapshot, or on one from before it: the session is made again from the store,
// from as far back as that takes, and with what is made or comes while it's read. Where a snapshot can't be used, or isn't its version's, all is read, as without any.
/** A snapshot after so many versions, and as much text of theirs as the document has: they never come to more than those do.
 *  `least`: so many versions are always read (log.ts looks through the last ones). */
export const SNAPSHOTS = { every: 300, least: 50 };
/** Whether an authored patch's payload is over AUTHORED_PAYLOAD_MAX. */
export function authoredTooLarge(env, margin = 0) {
  const { time: _t, parents: _p, ...payload } = env;
  return new TextEncoder().encode(JSON.stringify(payload)).length > AUTHORED_PAYLOAD_MAX - margin;
}


// (whether a snapshot is what was kept, and every version's document is known by what the session made with it has)
const usable = (s, from, patches) => hashString(patches[0].snapshot) === from.sum && !s.needsMoreHistory() && s.isValueAvailable();
const has = (s, time) => { try { return !!s.getPatch(time); } catch { return false; } };
const lastIndexOf = (l, x) => { for (let i = l.length - 1; i >= 0; i--) if (l[i] === x) return i; return -1; };

export class PatchHistory {
  /** @param store a patchflow PatchStore, with clear(); @param codec an immer-db codec (createImmerDbCodec); @param {{recent?: boolean}} opts
   *  recent: opened from its last snapshot */
  constructor(store, codec, opts = {}) {
    this.recent = !!opts.recent && typeof store.loadFrom === "function";
    // (the snapshot the session begins with ({n, at}, null: with the first version), the last one there is, the stretches
    // before the session's, oldest first ({from, to, session}), and what is under way)
    this.from = null; this.lastSnap = null; this.olds = []; this.backing = null; this.backTo = 0; this.snapping = null;
    this.store = store; this.codec = codec; this.session = null; this.listeners = new Set(); this.edits = null;
    this.paused = false; this.pausedForDebt = null; this.refusedTime = null; this.tail = null; this.rebuilding = null; this.again = false; this.gen = 0;
    this.clientId = makeClientId(); this.lastMs = 0; this.version = 1;
    // (the versions made or told of here while a session is read that is to take this one's place: what it read may be from before)
    this.meanwhile = null;
    // (the store as the session sees it: its append noting a refusal, what comes noted too, the rest as they are)
    this.guarded = new Proxy(store, { get: (t, k) => (k === "append" ? (env) => this.appendMade(env) : k === "subscribe" ? (f) => t.subscribe((env) => { this.meanwhile?.push(env); f(env); }) : typeof t[k] === "function" ? t[k].bind(t) : t[k]) });
  }
  // (a session's options: a synced document's history adds its slot's client (web/notebook/journal.js, 2c-2))
  sessionOptions() { return { codec: this.codec, patchStore: this.guarded }; }
  // (a patch the session made, refused: the history paused, the session rebuilt without it)
  appendMade(env) {
    const took = this.store.append(env);
    if (took === false) this.refused(env.time);
    return took;
  }
  // (a session of what the store has: of all, or from a snapshot, of `most` versions at most, that its versions can be known by)
  async openSession(most = Infinity) {
    for (let some = this.recent; ; some = false) {
      let from = null, patches = [];
      /** @type {any} */ const o = this.sessionOptions();
      if (this.recent) o.patchStore = new Proxy(this.guarded, { get: (t, k) => (some && k === "loadInitial" ? async () => { const r = await this.store.loadFrom({ least: SNAPSHOTS.least, most }); ({ from, patches } = r); return { patches, hasMore: false }; }
        : k === "subscribe" ? (f) => t.subscribe((env) => (this.fits(session, from, env) ? f(env) : this.rebuild())) : t[k]) });
      const session = new Session(o);
      await session.init();
      if (!from || usable(session, from, patches)) return { session, from };
      session.close();
      this.store.dropSnaps();
    }
  }
  // (whether a version that came can go into the session as it is: made since the snapshot it begins with, and on those it has.
  // One made on a version this tab wasn't told of would be read wrong)
  fits(session, from, env) {
    return (!from || env.time > from.at) && (env.parents ?? []).every((p) => has(session, p));
  }
  // (what was made or came while `got` was read, put into it; false: some of it can't be known by what it has, and all is to
  // be read again)
  catchUp({ session, from }, l) {
    for (const env of l) {
      if (env.time === this.refusedTime || has(session, env.time)) continue;
      if (this.recent && !this.fits(session, from, env)) return false;
      session.applyRemote(env);
    }
    return true;
  }
  // (the session changed; the stretches before it stay, as far as they still are)
  begin({ session, from }) {
    this.session = session;
    this.from = from;
    for (const p of this.olds) if (!from || p.to.n > from.n) p.session.close();
    this.olds = this.olds.filter((p) => from && p.to.n <= from.n);
    if (this.olds.length && this.olds.at(-1).to.n !== from.n) { for (const p of this.olds) p.session.close(); this.olds = []; }
    if (!this.lastSnap || !from || from.n > this.lastSnap.n) this.lastSnap = from;
    this.session.on("change", () => { this.edits = null; this.emit(); });
    this.edits = null;
  }
  forgetOlds() { for (const p of this.olds) p.session.close(); this.olds = []; this.from = this.lastSnap = null; }
  /** How many versions there are before those in versions(). */
  earlier() { const f = this.olds[0] ? this.olds[0].from : this.from; return f ? f.n - 1 : 0; }
  /** Those before too, back to number `n` at least, a stretch between two snapshots at a time. */
  back(n) {
    if (this.earlier() <= n) return Promise.resolve();
    // (asked for further back meanwhile: the one that reads goes on to there)
    this.backTo = this.backing ? Math.min(this.backTo, n) : n;
    return (this.backing ??= (async () => {
      const gen = this.gen;
      try { for (let all = false; this.gen === gen && this.earlier() > this.backTo; ) {
        const to = this.olds[0] ? this.olds[0].from : this.from, { patches, from } = await this.store.loadFrom({ to, most: all ? 0 : this.backTo + 1 });
        const session = new Session({ ...this.sessionOptions(), patchStore: { loadInitial: async () => ({ patches, hasMore: false }), append: () => false, subscribe: () => () => {} } });
        await session.init();
        if (this.gen !== gen || (this.olds[0] ? this.olds[0].from : this.from) !== to) { session.close(); continue; }
        if (from && !usable(session, from, patches)) { session.close(); all = true; continue; }
        this.olds.unshift({ from, to, session, times: null });
        this.edits = null;
      } } finally { this.backing = null; }
    })());
  }
  /** (the session that has a version) */
  holds(time) {
    if (this.olds.length && time < this.from.at) for (const p of this.olds) if (time < p.to.at && (!p.from || time >= p.from.at)) return p.session;
    return this.session;
  }
  // (a snapshot of the last version, if one is due and nothing is beside it; what it is of is checked where it's kept)
  snapshotDue(always = false) {
    if (!this.recent || this.snapping || !this.session || this.paused || this.tail) return;
    const s = this.session, all = s.versions(), last = this.lastSnap, since = last ? all.length - 1 - lastIndexOf(all, last.at) : all.length;
    if (since < SNAPSHOTS.every || (since % 10 && !always)) return;
    const heads = s.getHeads(), at = heads[0];
    if (heads.length !== 1 || at !== all.at(-1) || !s.isCut(at) || s.verifyValue(at) === "mismatch") return;
    const doc = this.codec.toString(s.value({ time: at }));
    let size = 0;
    for (let i = all.length - since; i < all.length && size < doc.length; i++) { const e = s.getPatch(all[i]); size += JSON.stringify(e.patch ?? "").length; }
    if (size < doc.length) return;
    const { patch: _p, mergeParent: _m, mergePatch: _q, isSnapshot: _i, snapshot: _s, ...env } = s.getPatch(at), n = (this.from ? this.from.n - 1 : 0) + all.length, gen = this.gen;
    this.snapping = this.store.putSnap(n, { at, env, doc, sum: hashString(doc) }, last?.n ?? 0).then((is) => { if (is && gen === this.gen) this.lastSnap = is; }, (e) => console.warn("history:", e)).finally(() => { this.snapping = null; });
  }
  /** A version the store didn't keep (refused when asked, or, a journal's, when its transaction ended): the history
   * paused, the session rebuilt without it. */
  refused(time, debt = null) { this.paused = true; this.pausedForDebt = debt; this.refusedTime = time; this.edits = null; this.rebuild(); }
  // (our own ack resumes history after any refusal. Another document's ack or a drop only frees namespace debt.
  // The refusal already rebuilds the session: keep it open for any save still reading the head, and never
  // resume on a refused patch)
  async resumeAfterAck(own) {
    if (!own && this.pausedForDebt !== "namespace") return;
    const gen = this.gen;
    if (this.rebuilding) await this.rebuilding;
    if (this.gen !== gen) return;
    if (this.refusedTime !== null) return this.init();
    this.paused = false; this.pausedForDebt = null;
  }
  // (the next generation of the session: any rebuild of the one before let go; one running no longer joined)
  nextGen() { this.gen++; this.rebuilding = this.meanwhile = null; this.again = false; }
  // (the session made again from what the store keeps, after any append still waiting; one rebuild at a time,
  // run again while asked for meanwhile or while the session lacks the tail; let go whole once of an earlier generation)
  rebuild() {
    if (this.rebuilding) { this.again = true; return this.rebuilding; }
    const gen = this.gen;
    const run = (async () => {
      do {
        if (gen !== this.gen) return;
        this.again = false;
        await this.store.appending;
        if (gen !== this.gen) return;
        const l = (this.meanwhile = []), got = await this.openSession(this.from ? this.from.n : this.recent && this.session ? 0 : Infinity);
        if (gen !== this.gen) { got.session.close(); return; }
        if (!this.catchUp(got, l)) { got.session.close(); this.again = true; continue; }
        this.session?.close();
        this.begin(got);
        this.refusedTime = null;
      } while (this.again || (this.tail && !this.session.versions().includes(this.tail.time)));
      this.tail = null;
    })().catch((e) => console.warn("history:", e)).finally(() => {
      if (this.rebuilding === run) this.rebuilding = this.meanwhile = null;
      if (gen === this.gen) this.emit();
    });
    return (this.rebuilding = run);
  }
  // (an edit while paused, or before the session has caught up: stored by itself, a root if paused, else a patch
  // from the tail; kept, it is the tail; refused, paused (again), nothing kept)
  // (the last id time this history has seen, its own or received: a new id is later than every one, so no version
  // sorts before what it was made after, whatever this device's clock says (as patchflow's Session's own ids))
  seenMs() {
    const s = Math.max(this.lastMs, this.session?.lastTimeMs ?? 0, this.tail ? decodePatchId(this.tail.time).timeMs : 0);
    return Number.isFinite(s) ? s : this.lastMs;
  }
  commitDetached(next, meta) {
    // (a journal's history, paused: no version; a save's intent alone is its T1 (F4; notebook/journal.js), and the
    // history stays paused for this page)
    if (this.paused && this.store.writePending) {
      const timeMs = Math.max(Date.now(), this.seenMs() + 1);
      this.lastMs = timeMs;
      const env = { time: encodePatchId(timeMs, this.clientId), pending: this.store.writePending() };
      this.emit();
      return env;
    }
    if (!this.paused && this.tail && next.isEqual(this.tail.doc)) return null;
    const root = this.paused, timeMs = Math.max(Date.now(), this.seenMs() + 1);
    this.lastMs = timeMs;
    const env = { time: encodePatchId(timeMs, this.clientId), wall: Date.now(), patch: this.codec.makePatch(root ? this.codec.fromString("") : this.tail.doc, next), parents: root ? [] : [this.tail.time], userId: 0, version: this.version++, ...(meta ? { meta } : {}) };
    if (this.store.append(env) !== false) {
      this.paused = false;
      this.tail = { time: env.time, doc: next };
      this.rebuild();
    }
    else { this.paused = true; this.tail = null; }
    this.emit();
    return env;
  }
  /** The pause's state, for tests: paused, a refused version still in the open session, an edit the session hasn't yet, a rebuild running. */
  pauseState() { return { paused: this.paused, refusedTime: this.refusedTime, tail: !!this.tail, rebuilding: !!this.rebuilding }; }
  async init() {
    this.nextGen();
    const gen = this.gen;
    this.session?.close();
    this.session = null;
    this.paused = false; this.pausedForDebt = null; this.refusedTime = null; this.tail = null;
    this.forgetOlds();
    const got = await this.openSession();
    if (gen !== this.gen) { got.session.close(); return this; }
    this.begin(got);
    this.snapshotDue(true);
    this.unclear?.();
    this.unclear = this.store.onClear?.((at) => this.clearedElsewhere(at));
    return this;
  }
  /** Every version stored by now is here as well: another tab's may still be on its way to this one, and a version made before it
   *  comes would have its change a second time. */
  async caughtUp() {
    const s = this.session;
    if (!s || !this.store.others) return;
    const from = this.from, envs = await this.store.others((time) => has(s, time), from);
    // (opened again meanwhile: read from the store since)
    if (this.session !== s || envs?.length === 0) return;
    if (!this.recent) return s.applyRemoteBatch(envs);
    // (a late one, before the snapshot or on a version from before it: all is read again from as far back as that takes)
    if (!envs || !this.catchUp({ session: s, from }, envs)) await this.rebuild();
  }
  on(f) { this.listeners.add(f); return () => this.listeners.delete(f); }
  emit() { for (const f of this.listeners) f(); }
  /** The records as they are now; null while the history is (re)opened (no session yet: nothing to base a version
   *  on, so none is made; the next one, made once it is open, has every change since: the correctness review's CORR-529-1). */
  committed() { return this.tail?.doc ?? (this.session ? this.session.getCommittedDocument() ?? this.codec.fromString("") : null); }
  /** Keep `next` (records) as a version, or, with `meta`, as a patch so marked; null if nothing changed (`also`: kept then
   *  too, where what's committed is several versions put together, and none of them is `next`). */
  commit(next, meta, also = false) {
    if (!this.session) return null;
    // (paused, or the session not yet caught up after a root: stored by itself, never through the session; never
    // with an admission check, which only the session's preview serves)
    if (this.paused || this.tail) return this.admit ? { notAdmitted: { refused: "the history is paused" } } : this.commitDetached(next, meta);
    if (!also && next.isEqual(this.committed())) return null;
    // (an admission check (the journal store's startSynced: the root's size): the envelope previewed, checked, and
    // committed as previewed, or nothing committed or appended: {time, notAdmitted} (the correctness review's A-SA-2 on #353))
    let preview;
    if (this.admit) {
      preview = this.session.previewCommit(next, meta ? { meta } : {});
      const no = this.admit(preview);
      if (no) { this.session.cancelPreview(preview); return { time: preview.time, notAdmitted: no }; }
    }
    this.edits = null;
    const env = this.session.commit(next, { ...(meta ? { meta } : {}), ...(preview ? { preview } : {}) });
    this.meanwhile?.push(env);
    this.snapshotDue();
    this.emit();
    return env;
  }
  // the patch ids that are versions (not the journal's), oldest first
  editTimes() {
    if (!this.session) return [];
    // (a refused one never offered: until the rebuild drops it from the session, passed over here)
    return (this.edits ??= this.session.versions().filter((t) => t !== this.refusedTime && !this.session.getPatch(t)?.meta?.journal));
  }
  /** The versions that are read, oldest first: {time (the patch id), ms, index (among all: from earlier() on)}. */
  versions() {
    const before = this.earlier(), olds = this.olds.flatMap((p) => (p.times ??= p.session.versions().filter((t) => t < p.to.at)));
    return [...olds, ...this.editTimes()].map((time, i) => ({ time, ms: decodePatchId(time).timeMs, index: before + i }));
  }
  /** A patch's meta ({author, step} on an agent's change's versions, S6; {journal: true} on the journal's), or null:
   *  as stored, so a reader checks it before showing any of it (web/workspace/author.ts authorOf). */
  metaOf(time) { try { return this.holds(time)?.getPatch(time)?.meta ?? null; } catch { return null; } }
    /** The newest version's id, or null. */
  head() { const e = this.editTimes(); return e[e.length - 1] ?? null; }
  /** The records at a version. */
  valueAt(time) {
    if (!this.session) throw new Error("history: not available while it is opened");
    return this.holds(time).value({ time });
  }
  /** The heads whose merged value is the committed one ([] while (re)opened or not caught up: nothing to prove). */
  heads() { return this.session && !this.tail && !this.paused ? [...this.session.getHeads()] : []; }
  /** The value of the patch set `times` (one version's, or the merge of several, as the graph merges its heads), or
   * null if any of them isn't here.  The merge is patchflow's with this history's codec: a proof checked with it
   * (journal/store.js `at`) holds only under the same merge rules, so a proof records which rules made it. */
  valueOfHeads(times) {
    if (!this.session || !Array.isArray(times) || !times.length) return null;
    try {
      if (times.length === 1) return this.session.value({ time: times[0] });
      for (const t of times) this.session.getPatch(t);
      return this.session.graph.exactValueOfSet(times) ?? null;
    } catch { return null; }
  }
  /** The patches the session has, for sending elsewhere (CoCalc; a history opened from its end hasn't all). */
  patches() { return this.session?.history() ?? []; }
  /** The versions in `ids` (a Set) are in the project too (CoCalc). */
  saved(ids) { this.store.saved?.(ids); }
  /** Another tab has forgotten every version. */
  async clearedElsewhere() { await this.init(); this.emit(); }
  /** Forget every version; `doc`: the history starts again from it, in the same step. */
  async clear(check, doc = null) {
    this.nextGen();
    const first = (last) => {
      const timeMs = Math.max(Date.now(), this.seenMs() + 1, last ? decodePatchId(last).timeMs + 1 : 0);
      this.lastMs = timeMs;
      return { time: encodePatchId(timeMs, this.clientId), wall: Date.now(), patch: this.codec.makePatch(this.codec.fromString(""), doc), parents: [], userId: 0, version: this.version++ };
    };
    await this.store.clear({ check, ...(doc && { first }) });
    await this.init();
    this.emit();
  }
  close() { this.nextGen(); this.unclear?.(); this.forgetOlds(); this.session?.close(); this.session = null; this.listeners.clear(); }
}
