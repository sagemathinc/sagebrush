// Project copies of TimeTravel envelopes, history segment format v1. Only the entry with
// writes enabled starts a recorder. Notebook saves never wait for this queue.
import { onHistoryCleared } from "../notebook/stores.js";

const FLUSH_MS = 120_000, SEAL_MS = 300_000;
const MiB = 1024 * 1024;
const SEAL_BYTES = 64 * 1024, MAX_GZIP = 4 * MiB, MAX_JSON = 32 * MiB;
const MAX_FOLDER = 20 * MiB, MAX_FILES = 256, MAX_UNPACKED = 64 * MiB;
const ORPHAN_MS = 10 * 60_000;
const SKIPPED = "An older edit history file couldn't be read and was left unchanged";
const scanBudget = () => ({ left: MAX_UNPACKED, bytes: MAX_FOLDER, files: MAX_FILES });
const FULL = "Edit history isn't being saved to the project: disk full";
const LIMIT = "Edit history isn't being saved to the project: history folder limit reached";
const LARGE = "Edit history isn't being saved to the project: one change exceeds the segment limit";
const enc = new TextEncoder();
const hex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
const sha = async (bytes) => hex(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)));
const ms = (e) => e?.wall ?? e?.at ?? null;
const undated = (e) => e?.meta?.journal === true && ms(e) === null;
const endpoint = (e, value) => value === ms(e) || (undated(e) && Number.isSafeInteger(value));
const sameEnvelope = (a, b) => a?.time === b?.time && JSON.stringify(a) === JSON.stringify(b);
const suffixOf = (part, all) => part.length <= all.length &&
  part.every((e, i) => sameEnvelope(e, all[all.length - part.length + i]));

// Charge even malformed files against the scan budget. Stop inflating before
// parsing if either the per-file or the remaining folder allowance runs out.
async function unpack(bytes, budget) {
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip")).getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let size = 0, text = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return JSON.parse(text + decoder.decode());
      size += value.length;
      budget.left -= value.length;
      if (size > MAX_JSON || budget.left < 0) return null;
      text += decoder.decode(value, { stream: true });
    }
  } finally { await reader.cancel().catch(() => {}); }
}

// Copy only the two public fields, even if the session has more.
export function accountOf({ account }) {
  return { account_id: account?.account_id ?? null, name: account?.name ?? null };
}

// Writers using the same file client can see the same patch ids. Serialize their folder
// checks and remember successful writes for that client. Each chain still has its own head.
const clients = new WeakMap();
function folderQueue(files, path) {
  if (!clients.has(files)) clients.set(files, new Map());
  const folders = clients.get(files);
  if (!folders.has(path)) folders.set(path, { ids: new Set(), done: Promise.resolve() });
  return folders.get(path);
}

// (a save of this store's under way, about to be sent, or queued behind one: #16381)
export const saving = (s) => !!(s?.pending || s?.inflight || s?.queuedDoc != null);

/** Sign-out's refusal over history: the open notebook's, or `left`, [{path, why}], notebooks no longer shown, so named
 *  (as plain text, a long name cut) with what kept the first one's from the project, if known. */
export function historyUnsaved(left = []) {
  let of = "";
  if (left.length) {
    const [{ path, why }] = left, name = [...path.split("/").pop().replace(/\p{C}/gu, "")], more = left.length - 1;
    of = ` of "${name.length > 60 ? name.slice(0, 59).join("") + "…" : name.join("")}"${why ? ` (${why})` : ""}` +
      (more ? ` and ${more} more notebook${more > 1 ? "s" : ""}` : "");
  }
  return unsavedFault(`edit history${of} hasn't been saved to the project yet`);
}
const unsavedFault = (message) => Object.assign(new Error(message), { code: "HISTORY_UNSAVED" });
// (a recorder's notice says why after its colon, when it knows, but is an earlier try's while one is still out; a deleted
//  file is written nothing, and sets no notice)
const whyLeft = ({ store, notice, trying, session }) => (session.caps?.write === false ? "this project is read-only for you" : store?.state === "missing" || store?.diskSeen?.()?.missing ? "the file isn't there any more" : trying ? undefined : notice?.split(": ")[1]);

// What the notebooks left in a session still have to put in the project, for its sign-out, which holds only the open
// notebook's store. Kept by session: a notebook's store is dropped when it is left, and the session is what sign-out
// ends. running: the recorders retiring now (each at most its two limits), with their ends. left: by folder, the
// versions a retirement ended without saving, as data with no recorder, and the store only weakly, until they are saved.
const sessions = new WeakMap();
// A project notebook's id in this browser's history: its project's and account's own while it may be saved there, so no
// account's versions are shown or saved as another's (#22721). A view's, never saved, is `VIEW` and the path.
const VIEW = "cocalc:";
export const historyId = ({ projectId, account }, path) => `cocalc/${projectId}/${account?.account_id ?? ""}:${path}`;
// (the path of either id, null for any other document's)
const pathIn = (id) => /^cocalc(?::|\/[^/:]*\/[^/:]*:)([^]*)$/.exec(id)?.[1] ?? null;
function keptOf(session) {
  if (sessions.has(session)) return sessions.get(session);
  const kept = { running: new Map(), left: new Map() };
  sessions.set(session, kept);
  // (TimeTravel cleared on purpose: what is still held of it here is never saved after all. The recorders: clearedNow)
  onHistoryCleared((id) => {
    for (const [queue, o] of kept.left) if (id === (o.id ?? historyId(session, o.path))) kept.left.delete(queue);
  });
  return kept;
}
function retiring(recorder) {
  const { session, env, queue } = recorder;
  const kept = keptOf(session);
  let ended;
  kept.env = env;
  kept.running.set(recorder, new Promise((resolve) => { ended = resolve; }));
  return () => {
    kept.running.delete(recorder);
    const prev = kept.left.get(queue), envs = new Map(prev?.envs);
    for (const e of recorder.fresh()) envs.set(e.time, e);
    const { files, path, store } = recorder;
    // (an earlier reason stands only while these versions haven't been tried again)
    const tried = recorder.trying !== undefined && recorder.fresh().length > 0;
    kept.left.set(queue, { files, path, env, envs, why: whyLeft(recorder) ?? (tried ? undefined : prev?.why), store: store && new WeakRef(store) });
    unsavedIn(kept);
    ended();
  };
}
// (a version another recorder of the folder saved since, the same file opened again, say, is no longer left)
// (gives each folder with versions not saved, once: [{path, why}])
function unsavedIn({ running, left }) {
  for (const [queue, { envs }] of left) {
    for (const id of [...envs.keys()]) if (queue.ids.has(id)) envs.delete(id);
    if (!envs.size) left.delete(queue);
  }
  const found = new Map(left);
  for (const r of running.keys()) if (r.fresh().length) found.set(r.queue, { path: r.path, why: "still being saved" });
  return [...found.values()];
}
const dropForeign = ({ left }) => { for (const [key, o] of left) if (o.foreign) left.delete(key); };
// What this browser has of the project's notebooks and no recorder does (`local`, web/notebook/stores.js
// readUnsavedHistories: left before their history opened, or by an earlier page): each is left as a retirement's would
// be, for the same retry (#22262). Another account's or project's is never written: only refused.
async function leaveLocal(kept, session, store, files, local) {
  const { left, env } = kept, account = session.account?.account_id, found = [];
  let timer;
  const late = new Promise((_, reject) => { timer = env.setTimeout(reject, env.historyReadyMs ?? 3000); });
  const all = await Promise.race([local(), late]).finally(() => env.clearTimeout(timer));
  dropForeign(kept);
  for (const { id, marks, envs } of all) {
    const path = pathIn(id);
    if (path === null) continue;
    const queue = folderQueue(files, path);
    // (the open notebook's recorder has its own)
    if ((store?.recorder && id === historyId(session, store.path)) || marks.every((m) => queue.ids.has(m.time))) continue;
    const foreign = !account || marks.some(({ owner }) => owner?.project !== session.projectId || owner.account !== account);
    // (beside this account's own of the same folder, never with them)
    const key = foreign ? { ids: queue.ids } : queue;
    // (every version, not only those marked: they build on each other, and the retry skips what the project has)
    const o = { files, path, env, id, foreign, why: foreign ? "kept by another account" : undefined,
      envs: new Map([...envs.map((e) => [e.time, e]), ...(left.get(key)?.envs ?? [])]) };
    left.set(key, o);
    if (!foreign) found.push(o);
  }
  // (a file that is gone is written nothing, as when it was open; nor one that can't be looked at now)
  const at = (o, state) => { o.store = state ? { deref: () => ({ state }) } : null; };
  for (const o of found) at(o, "refused");
  for (let i = 0; i < found.length; i += 64) {
    const some = found.slice(i, i + 64), versions = await files.versions(some.map((o) => o.path)).catch(() => []);
    versions.forEach((v, j) => at(some[j], v.missing ? "missing" : null));
  }
}
// What is typed while a notebook's history is cleared is no version before that has ended (web/notebook/history.js holding):
// waited for, within the seal's limit. One that hasn't ended with something typed by then: not saved.
const clears = globalThis[Symbol.for("sagebrush.historyClears")] ??= new Set(), clearsRunning = () => [...clears].filter((c) => !c.over);
async function clearsEnded(env, strict) {
  if (!clears.size) return;
  let timer;
  const limit = new Promise((resolve) => { timer = env.setTimeout(() => resolve(true), strict ? env.historySealMs ?? 10_000 : env.historyDiscardMs ?? 3000); });
  try { while (clearsRunning().length) if (await Promise.race([Promise.all(clearsRunning().map((c) => c.done)), limit]) === true) break; }
  finally { env.clearTimeout(timer); }
  if (strict && [...clears].some((c) => c.again || c.edits.length)) throw historyUnsaved();
}
/** Sign-out's seal of the open notebook's history (`store`'s, or null) and, beside it and within the same limits, its
 *  wait for the notebooks left earlier in this session. What an earlier retirement left is tried once more, as the open
 *  history is on each sign-out. `strict` rejects HISTORY_UNSAVED if any version still isn't in the project; else it only
 *  waits. `local()` and the project's `files`: what else this browser has is looked for first (leaveLocal). */
export async function sealHistories(session, store, { strict = false, files = null, local = null } = {}) {
  await clearsEnded(store?.env ?? globalThis, strict);
  const kept = keptOf(session);
  const open = () => (store?.historyReady ? store.sealHistory({ strict }) : null);
  if (!local && !unsavedIn(kept).length && !kept.running.size) return open();
  const { running, left } = kept, env = kept.env ??= store?.env ?? globalThis;
  let unread = !!local;
  const retry = () => {
    for (const o of left.values()) {
      // (a try still under way from an earlier sign-out isn't begun again; its end takes this entry's place)
      if (o.trying || o.foreign) continue;
      o.trying = true;
      const { files, path, env, envs } = o, patches = [...envs.values()], s = o.store?.deref();
      // (its store still decides, a save under way or a deleted file, unless it's closed or gone)
      new HistoryRecorder({ files, path, env, session, store: s && !s.closed ? s : null, history: { patches: () => patches, on: () => () => {} } }).retire();
    }
  };
  const others = async () => {
    if (local) await leaveLocal(kept, session, store, files, local).then(() => { unread = false; }, () => {});
    retry();
    await ended();
  };
  let timer;
  const limit = new Promise((resolve) => {
    timer = env.setTimeout(resolve, strict ? (env.historyReadyMs ?? 3000) + (env.historySealMs ?? 10_000) : env.historyDiscardMs ?? 3000);
  });
  // (a notebook left during the wait is waited for too)
  const ended = async () => { while (running.size) await Promise.all(running.values()); };
  let done = false;
  const work = async () => {
    await Promise.all([others(), open()]);
    // (the open history may have got versions while the others were waited for)
    await open(); await ended();
    done = true;
  };
  try { await Promise.race([work(), limit]); }
  finally { env.clearTimeout(timer); }
  if (!strict) return;
  const unsaved = unsavedIn(kept);
  if (unsaved.length) throw historyUnsaved(unsaved);
  if (unread) throw unsavedFault("this browser's edit history couldn't be read (another Sagebrush tab of this project may be holding it), so some may not be in the project yet");
  if (store?.historyReady && (store.recorder ? store.recorder.hasUnsealed() : !done)) throw historyUnsaved();
}

// Held, shared, by each of the project's tabs with versions that only its memory has, once this browser's history is
// being deleted (#22277): a sign-out asks for it alone before it ends the session. A tab that dies lets go of it.
const HELD = (session) => `sb-cocalc-history:${session.projectId}`;
const HOLD_RETRY_MS = 5000, HOLD_RETRY_MAX_MS = 60_000; // (twice as long after each try, up to a minute)
/** This browser's history is about to be deleted, by another tab's sign-out: the open notebook's is copied into its
 *  recorder now, and saved, as are the notebooks left, for as long as the session lasts. Resolves when the database may
 *  be let go of, at most a second later; `say(saved)` once it is known whether anything is to be saved, and once it is. */
export function holdHistories(session, store, say = () => {}) {
  const kept = keptOf(session), env = store?.env ?? globalThis;
  store?.recorder?.hold();
  // (another account's, found by an earlier sign-out here, are not this tab's to save, so never to be waited for; a later
  //  sign-out here reads what is left of them again)
  dropForeign(kept);
  // (nor what is typed while a history is cleared before that has ended)
  const unsaved = () => clears.size > 0 || !!store?.recorder?.fresh().length || unsavedIn(kept).length > 0;
  if (!unsaved()) { say(true); return Promise.resolve(); }
  say(false);
  const save = async () => {
    let off, over = false;
    const out = new Promise((resolve) => { off = session.on("signedOut", () => { over = true; resolve(); }); });
    try {
      for (let wait = HOLD_RETRY_MS; !over && !store?.closed; wait = Math.min(2 * wait, HOLD_RETRY_MAX_MS)) {
        await Promise.race([sealHistories(session, store, { strict: true }).catch(() => {}), out]);
        if (!unsaved()) return say(true);
        await Promise.race([new Promise((resolve) => env.setTimeout(resolve, wait)), out]);
      }
    } finally { off?.(); }
  };
  const saving = save();
  return new Promise((resolve) => {
    env.setTimeout(resolve, 1000);
    globalThis.navigator?.locks?.request(HELD(session), { mode: "shared" }, () => { void Promise.all(clearsRunning().map((c) => c.done)).then(resolve); return saving; }).catch(() => {});
  });
}
/** Resolves once no other tab holds versions (holdHistories), at once if none does; rejects HISTORY_UNSAVED after `ms`. */
export async function othersSaved(session, ms) {
  const locks = globalThis.navigator?.locks;
  if (!locks) return;
  const stop = new AbortController(), timer = setTimeout(() => stop.abort(), ms);
  try { await locks.request(HELD(session), { signal: stop.signal }, () => {}); }
  catch (e) { if (stop.signal.aborted) throw unsavedFault("edit history in another tab of this project hasn't been saved to the project yet"); }
  finally { clearTimeout(timer); }
}

/** Whether history may be recorded for the project now: its file is there, and this person may write it. */
export const canRecord = (s, session) => !session.lapsed && session.caps?.write !== false &&
  s?.writes !== false && !s?.discardingHistory && !s?.closed && !s?.paused && !s?.diskSeen?.()?.missing &&
  !["readOnly", "refused", "missing"].includes(s?.state);

export class HistoryRecorder {
  constructor({ files, session, path, history, env = globalThis, store = null, onNotice = () => {} }) {
    this.files = files; this.session = session; this.path = path; this.history = history;
    this.env = env; this.store = store; this.onNotice = onNotice;
    this.writer = hex(crypto.getRandomValues(new Uint8Array(4)));
    this.seq = 0; this.prev = null; this.open = []; this.openFile = null;
    this.queue = folderQueue(files, path);
    this.notice = null; this.closed = false; this.sealedRead = new Set();
    this.page = env.page ?? globalThis;
    this.hide = () => this.seal();
    this.page.addEventListener?.("pagehide", this.hide);
    this.off = history.on(() => this.changed());
    this.cleared = new Set(); // (the versions a Clear has forgotten: their ids)
    this.given = new Set(); // (…those a save has been given: fresh)
    this.offCleared = onHistoryCleared((id, at) => { if (id === historyId(session, path)) this.clearedNow(at); });
    if (history.patches().length) this.changed();
  }

  now() { return this.env.now?.() ?? Date.now(); }
  writable() { return !this.closed && canRecord(this.store, this.session); }
  // Size checks run off the editor's change stack. Activity never pushes either deadline back.
  changed() {
    if (this.closed || this.finalPatches || this.overLimit) return;
    this.schedule();
    if (this.checkTimer == null && (!this.notice || this.notice === SKIPPED)) this.checkTimer = this.env.setTimeout(() => {
      this.checkTimer = null;
      if (!this.notice || this.notice === SKIPPED) return this.run("size");
    }, 0);
  }
  schedule() {
    if (this.flushTimer == null) this.flushTimer = this.env.setTimeout(() => {
      this.flushTimer = null;
      return this.flush();
    }, FLUSH_MS);
    if (this.started == null) {
      this.started = this.now();
      this.sealTimer = this.env.setTimeout(() => this.seal(), SEAL_MS);
    }
  }
  reset() {
    for (const timer of [this.flushTimer, this.sealTimer, this.checkTimer]) this.env.clearTimeout(timer);
    this.started = this.flushTimer = this.sealTimer = this.checkTimer = null;
  }
  close() {
    if (this.closed) return;
    this.closed = true;
    this.input?.close();
    this.reset();
    this.off?.();
    this.offCleared();
    this.afterSave?.();
    this.page.removeEventListener?.("pagehide", this.hide);
  }
  flush() { return this.run("flush"); }
  seal() { this.input?.flush(); return this.run("seal"); }
  hasUnsealed() { return !!this.input?.rec || !!this.history.waiting?.() || this.open.length > 0 || this.fresh().length > 0; }
  // Discard supplies its existing deadline. A switch has its own save allowance.
  // (a save queued behind another (the store's queuedDoc, web/notebook/notebook.js queueSave) is still outstanding: the
  //  moment between the first landing and the queued one starting is no settling, #16381)
  async waitForSave(deadline) {
    const s = this.store;
    let off, timer;
    const settled = new Promise((resolve) => {
      off = s.onState?.(() => { if (!saving(s) || !this.writable()) resolve(); });
    });
    deadline ??= new Promise((resolve) => { timer = this.env.setTimeout(resolve, this.env.retireWaitMs ?? 10_000); });
    try { await Promise.race([settled, deadline]); }
    finally { off?.(); this.env.clearTimeout(timer); }
  }
  // Stop listening at the switch. Give a coalesced or in-flight save time to
  // land before the final seal, without keeping a stuck store alive forever.
  async retire() {
    if (this.closed) return;
    if (!this.writable()) {
      // (nothing can be saved now, the sign-in lapsed, say: what isn't is left for sign-out, the last edit's version,
      //  made right after this, included)
      const end = retiring(this);
      this.finalPatches ??= [...this.history.patches()];
      this.close();
      try { await null; this.takeFlushed(); } finally { end(); }
      return;
    }
    this.input?.flush();
    this.input?.close();
    this.off?.(); this.off = null;
    this.page.removeEventListener?.("pagehide", this.hide);
    this.reset();
    this.finalPatches ??= [...this.history.patches()]; // (held already, its history closed: hold)
    const s = this.store;
    let sealTimer, waitTimer, finish;
    // (the page detaches the notebook right after this, and that flushes its last edit into a save, queued if another
    //  is out, synchronously: the store is looked at once that has happened, never before it (a Codex review). The
    //  save allowance starts now, and the folder queue's end is this retirement's, the final seal included, so what
    //  waits on the queue still sees that seal)
    const saveDeadline = new Promise((resolve) => { waitTimer = this.env.setTimeout(resolve, this.env.retireWaitMs ?? 10_000); });
    const prior = this.queue.done;
    this.queue.done = new Promise((resolve) => { finish = resolve; });
    const end = retiring(this);
    try {
      await null;
      // (that flush also made the last edit's version, after the copy above: it's this retirement's too. What the
      //  history gets later isn't, #18293)
      this.takeFlushed();
      if (saving(s)) await this.waitForSave(saveDeadline);
      this.env.clearTimeout(waitTimer);
      if (this.writable() && !saving(s)) {
        const deadline = new Promise((resolve) => {
          sealTimer = this.env.setTimeout(resolve, this.env.historySealMs ?? 10_000);
        });
        this.sealAfter = prior;
        const sealing = this.seal();
        finish(sealing);
        await Promise.race([sealing, deadline]);
      }
    } finally { finish(prior); this.env.clearTimeout(waitTimer); this.env.clearTimeout(sealTimer); this.close(); end(); }
  }
  // The history is about to close under an open notebook: its versions stay here, and are sealed from here on.
  hold() {
    if (this.finalPatches) return;
    this.input?.flush();
    this.off?.(); this.off = null;
    this.finalPatches = [...this.history.patches()];
    // (the tab signing out may have saved some of them: the folder's new files are read before the next write begins; one
    //  under way goes on in its folder)
    this.reseed = true;
  }
  // The history was cleared on purpose, here or in another tab: none of its versions so far is saved from now on, not by a
  // save under way either that hasn't sent them yet (publish). By their ids: whether this tab's history is empty by now
  // isn't known, and one that opens again has none for a moment, though it wasn't cleared.
  // `at`: the version it starts again from. What was made from that on, and from nothing older, is after the Clear (its
  // word can come late, once a version refused for it has been made again): that is saved.
  clearedNow(at) {
    const before = new Set(), of = (e) => at === undefined || e.time < at || (e.parents ?? []).some((p) => p < at || before.has(p) || this.cleared.has(p));
    const made = new Map([...this.history.patches(), ...(this.finalPatches ?? [])].map((e) => [e.time, e]));
    for (const t of [...made.keys()].sort()) if (of(made.get(t))) before.add(t);
    for (const t of this.given) if (at === undefined || t < at) before.add(t);
    for (const t of before) this.cleared.add(t);
    this.input?.drop(); // (typed before it too)
    if (this.finalPatches) this.finalPatches = this.finalPatches.filter((e) => !before.has(e.time));
  }
  // (what waited for a Clear, or was made again after one, is a version now: this one's too, once its list is taken)
  async waited() {
    await this.history.settled?.(this.env.historySealMs ?? 10_000);
    for (const e of this.finalPatches ? this.history.recovered?.values() ?? [] : []) if (!this.finalPatches.some((x) => x.time === e.time)) this.finalPatches.push(e);
  }
  takeFlushed() {
    const made = this.history.patches();
    if (made.length > this.finalPatches.length) this.finalPatches = [...made];
  }

  // Recheck priority after asynchronous compression and before any project write.
  // A pending save can span the five-second write gap. Resume as soon as it lands.
  available() {
    if (!this.writable()) return false;
    if (!saving(this.store)) return true;
    this.afterSave ??= this.store.onState?.(() => {
      if (saving(this.store)) return;
      this.afterSave?.();
      this.afterSave = null;
      this.changed();
    });
    return false;
  }

  run(reason) {
    const work = async () => {
      if (this.closed || this.overLimit) return;
      const before = this.notice;
      if (reason === "seal") this.sealDue = true;
      try {
        // Leave the notebook's own write first in line, including a coalesced save.
        if (!this.available()) return this.schedule();
        this.trying = true; // (false once it has ended; not set: never tried)
        // (some of it cleared meanwhile: the rest, and what came since, at once)
        const record = async () => { for (;;) try { await this.waited(); return await this.record(reason); } catch (e) { if (e?.code !== "CLEARED") throw e; } };
        try { await record(); }
        catch (e) {
          if (!["EEXIST", "CONFLICT"].includes(e?.code) || !await this.resumeChain()) throw e;
          await record();
        }
        if (this.wrote && !this.checkedOrphans && this.available()) {
          await this.checkOrphans();
          this.checkedOrphans = true;
        }
        this.notice = this.orphanNotice ?? null;
      } catch (e) {
        if (e?.code === "PAUSED") { if (!this.closed) this.schedule(); return; }
        this.notice = ["DISK_FULL", "ENOSPC", "EDQUOT"].includes(e?.code) ? FULL :
          e?.code === "FOLDER_LIMIT" ? LIMIT : e?.code === "SEGMENT_LIMIT" ? LARGE :
          "Edit history couldn't be saved to the project";
        if (this.overLimit) this.reset();
        else if (!this.closed) this.schedule();
      } finally {
        if (this.trying) this.trying = false;
        // (what is in the project is no longer marked as only in this browser)
        const { ids } = this.queue;
        if (this.marked !== ids.size) { this.marked = ids.size; this.history.saved?.(ids); }
      }
      if (!this.closed && before !== this.notice) this.onNotice(this.notice);
    };
    // (a retirement's final seal follows the work queued before it, and is the queue's end itself: retire)
    const after = this.sealAfter;
    this.sealAfter = null;
    if (after) return after.then(work);
    return this.queue.done = this.queue.done.then(work);
  }

  fresh() {
    const found = new Map();
    for (const e of this.finalPatches ?? this.history.patches()) {
      if (this.queue.ids.has(e.time) || this.cleared.has(e.time) || found.has(e.time)) continue;
      // Imported patches may omit wall. Give the project copy a numeric
      // range even when an undated journal starts or ends a segment.
      const copy = { ...e };
      copy.wall ??= this.now();
      if (!e.meta?.journal) Object.assign(copy, { author: accountOf(this.session), at: copy.wall });
      found.set(e.time, copy);
      this.given.add(e.time);
    }
    return [...found.values()];
  }

  // A fresh file client has no knowledge of earlier writers, including their
  // open files. File versions supply the modification times absent from list.
  async seed() {
    const dir = `.local/share/sagebrush/history/v1/${await sha(enc.encode(this.path))}`;
    let entries;
    try { entries = await this.files.list(dir); }
    catch (e) { if (e?.code !== "NOT_FOUND") throw e; entries = []; }
    // (a sealed file never changes: a second look, hold's, reads only the ones new since)
    const candidates = entries.filter((e) => !e.isDir && !e.isSymlink && /^(seg|open)-[^/]+\.json\.gz$/.test(e.name) && !this.sealedRead.has(e.name));
    // Bound version requests even in an overfull folder. Open files have no
    // timestamp in their names, so keep them ahead of dated segments.
    if (candidates.length > 4 * MAX_FILES) {
      const first = (e) => e.name.startsWith("open-") ? Infinity : parseInt(e.name.slice(4), 10) || 0;
      candidates.sort((a, b) => first(b) - first(a));
      candidates.length = 4 * MAX_FILES;
    }
    const paths = candidates.map((e) => `${dir}/${e.name}`);
    const versions = await this.versions(paths);
    const newest = versions.filter((v) => !v.missing).sort((a, b) => Number(BigInt(b.mtime_ns) - BigInt(a.mtime_ns)));
    const budget = scanBudget();
    const remember = async (path, size) => {
      let data;
      try { ({ data } = await this.readHistory(path, size, budget)); }
      catch (e) { if (["NOT_FOUND", "BAD_HISTORY"].includes(e?.code)) return; throw e; }
      for (const e of data.envs) if (typeof e?.time === "string") this.queue.ids.add(e.time);
      const name = path.slice(dir.length + 1);
      if (name.startsWith("seg-")) this.sealedRead.add(name);
    };
    for (const v of newest.slice(0, MAX_FILES)) {
      if (budget.left <= 0 || budget.bytes <= 0) break;
      await remember(v.path, v.size);
    }
    // A seal creates its segment before clearing the open. List again
    // after reading the opens to cover a handoff during this scan.
    if (candidates.some((e) => e.name.startsWith("open-")) && budget.files > 0) {
      if (!this.available()) throw { code: "PAUSED" };
      const known = new Set(candidates.map((e) => e.name));
      for (const e of await this.files.list(dir)) {
        if (budget.files <= 0 || budget.left <= 0 || budget.bytes <= 0) break;
        if (!known.has(e.name) && !e.isDir && !e.isSymlink && /^seg-[^/]+\.json\.gz$/.test(e.name))
          await remember(`${dir}/${e.name}`, e.size);
      }
    }
    this.dir = dir;
  }

  async versions(paths) {
    const versions = [];
    for (let i = 0; i < paths.length; i += 64) {
      if (!this.available()) throw { code: "PAUSED" };
      versions.push(...await this.files.versions(paths.slice(i, i + 64)));
    }
    return versions;
  }

  // Walk in sequence order, checking each link against the stored gzip
  // bytes. An uncleared open can be older than the most recent segment.
  async chain(writer, budget, visit, seq = 0, prev = null) {
    const entries = await this.files.list(this.dir);
    if (entries.length > MAX_FILES) throw { code: "FOLDER_LIMIT" };
    const segments = [];
    for (const entry of entries) {
      const match = /^seg-(-?\d+|null)-([a-zA-Z0-9]{8})-(\d+)\.json\.gz$/.exec(entry.name);
      if (match?.[2] === writer && Number(match[3]) >= seq) segments.push({ ...entry, seq: Number(match[3]) });
    }
    for (const entry of segments.sort((a, b) => a.seq - b.seq)) {
      if (entry.isDir || entry.isSymlink || entry.seq !== seq) throw { code: "BAD_HISTORY" };
      const { data, sha256 } = await this.segment(entry.name, entry.size, writer, budget);
      if (data.seq !== seq || data.prev !== prev || !data.envs.length ||
          entry.name !== `seg-${data.from}-${writer}-${seq}.json.gz`) throw { code: "BAD_HISTORY" };
      visit(data);
      seq++;
      prev = sha256;
    }
    return { seq, prev };
  }

  async readHistory(path, size, budget) {
    if (!this.available()) throw { code: "PAUSED" };
    if (size > MAX_GZIP || size > budget.bytes || budget.left <= 0 || budget.files-- <= 0)
      throw { code: "BAD_HISTORY" };
    const file = await this.files.read(path);
    budget.bytes -= file.bytes.length;
    if (file.bytes.length > MAX_GZIP || budget.bytes < 0) throw { code: "BAD_HISTORY" };
    const data = await unpack(file.bytes, budget).catch(() => null);
    if (data?.format !== "sagebrush-history-segment" || data.v !== 1 || data.path !== this.path ||
        data.project_id !== this.session.projectId || !Array.isArray(data.envs)) throw { code: "BAD_HISTORY" };
    return { ...file, data };
  }

  async segment(name, size, writer, budget) {
    const file = await this.readHistory(`${this.dir}/${name}`, size, budget);
    const { data } = file;
    if (data.writer !== writer || !data.envs.every((e) => typeof e?.time === "string" &&
        (Number.isSafeInteger(ms(e)) || undated(e))) ||
        !endpoint(data.envs[0], data.from) || !endpoint(data.envs.at(-1), data.to) ||
        (name.startsWith("open-") && ("seq" in data || "prev" in data))) throw { code: "BAD_HISTORY" };
    return file;
  }

  async currentOpen(writer, budget) {
    const name = `open-${writer}.json.gz`;
    const [v] = await this.versions([`${this.dir}/${name}`]);
    if (v.missing) throw { code: "NOT_FOUND" };
    return this.segment(name, v.size, writer, budget);
  }

  // A sleeping writer may still have the sealed prefix in memory. Only adopt
  // a matching continuation of our chain. Keep edits made since that flush.
  async resumeChain(pending = this.open) {
    const budget = scanBudget();
    let consumed = 0;
    const { seq, prev } = await this.chain(this.writer, budget, (data) => {
      if (!data.sealedLate) throw { code: "BAD_HISTORY" };
      for (const e of data.envs) {
        if (!sameEnvelope(e, pending[consumed++])) throw { code: "BAD_HISTORY" };
      }
    }, this.seq, this.prev);
    if (!consumed) return false;
    // Cleanup may have removed any number of the sealed envelopes. Only
    // accept the exact suffix of the flush we sent (including a lost reply).
    const current = await this.currentOpen(this.writer, budget);
    const disk = current.data.envs;
    // OFFLINE may also mean the append never landed. In that case the
    // earlier open accounts for the entire disk state and the rest is fresh.
    const matches = (batch) => consumed <= batch.length && disk.length >= batch.length - consumed && suffixOf(disk, batch);
    if (!matches(pending)) {
      if (!matches(this.open)) throw { code: "BAD_HISTORY" };
      pending = this.open;
    }
    for (const e of pending) this.queue.ids.add(e.time);
    this.seq = seq;
    this.prev = prev;
    this.open = pending.slice(consumed);
    this.openFile = { sha256: current.sha256, envs: disk };
    this.clearOpen = !this.open.length && disk.length > 0;
    this.uncertain = null;
    this.wrote = true;
    return true;
  }

  async checkOrphans() {
    // Keep the original cutoff, candidates and eight-writer allowance on
    // pause. A validation write can itself have refreshed the mtime.
    const scan = this.orphans ??= { cutoff: BigInt(Math.trunc(this.now()) - ORPHAN_MS) * 1_000_000n,
      budget: scanBudget(), remaining: 8 };
    if (!scan.todo) {
      const entries = await this.files.list(this.dir);
      if (entries.length > MAX_FILES) throw { code: "FOLDER_LIMIT" };
      const candidates = new Map();
      for (const e of entries) {
        const writer = /^open-([a-zA-Z0-9]{8})\.json\.gz$/.exec(e.name)?.[1];
        if (writer && writer !== this.writer && !e.isDir && !e.isSymlink)
          candidates.set(`${this.dir}/${e.name}`, { ...e, writer });
      }
      scan.todo = (await this.versions([...candidates.keys()])).filter((v) => !v.missing && BigInt(v.mtime_ns) < scan.cutoff)
        .sort((a, b) => Number(BigInt(a.mtime_ns) - BigInt(b.mtime_ns)))
        .map((v) => ({ ...candidates.get(v.path), ...v }));
    }
    while (scan.todo.length && scan.remaining) {
      const v = scan.todo[0];
      try {
        if (v.cleanup) await v.cleanup();
        else await this.recoverOrphan(v, scan.budget);
      } catch (e) {
        if (e?.code === "BAD_HISTORY") this.orphanNotice = SKIPPED;
        else if (!["NOT_FOUND", "CONFLICT", "EEXIST"].includes(e?.code)) throw e;
      }
      if (v.attempted) scan.remaining--;
      scan.todo.shift();
    }
    this.orphans = null;
  }

  async recoverOrphan(v, budget) {
    const open = await this.segment(v.name, v.size, v.writer, budget);
    // Some clients return a stamp in read(), others an opaque list token.
    const unchanged = v.validated ? open.sha256 === v.validated : open.version?.mtime_ns != null ?
      open.version.mtime_ns === v.mtime_ns : open.version === v.version;
    if (!open.data.envs.length || !unchanged) return;
    v.attempted = true;
    const { path, writer } = v, { envs } = open.data;
    const saved = new Map(envs.map((e) => [e.time, e]));
    if (saved.size !== envs.length) throw { code: "BAD_HISTORY" };
    let consumed = 0;
    const { seq, prev } = await this.chain(writer, budget, (data) => {
      for (const e of data.envs) {
        if (saved.has(e.time) && !sameEnvelope(e, envs[consumed++])) throw { code: "BAD_HISTORY" };
      }
    });
    const rest = envs.slice(consumed);
    if (!rest.length) return this.trimOpen(path, open, saved);
    // Legacy journals may have no timestamp. Preserve their envelopes
    // and use the original file time for a missing range endpoint.
    const fallback = Number(BigInt(v.mtime_ns) / 1_000_000n);
    const name = `seg-${ms(rest[0]) ?? fallback}-${writer}-${seq}.json.gz`;
    const sealedLate = { by: this.writer, at: new Date(this.now()).toISOString().replace(/\.\d{3}Z$/, "Z") };
    const bytes = await this.pack(rest, true, { writer, seq, prev, sealedLate, fallback });
    if (!bytes) throw { code: "BAD_HISTORY" };
    await this.preflight(name, bytes, true);
    // Validate the snapshot by CAS immediately before the irreversible create.
    // Keep the original bytes durable until the new file exists.
    await this.files.writeIfUnchanged(path, open.bytes, open.sha256);
    v.validated = open.sha256;
    if (!this.available()) throw { code: "PAUSED" };
    await this.files.create(`${this.dir}/${name}`, bytes);
    for (const id of saved.keys()) this.queue.ids.add(id);
    // If a save interrupts cleanup, resume this CAS even when an append
    // has since changed the open. Never try another create for this item.
    v.cleanup = () => this.finishOrphan(path, open, saved, budget);
    await v.cleanup();
  }

  async finishOrphan(path, open, saved, budget) {
    try { await this.trimOpen(path, open, saved); }
    catch (e) {
      if (e?.code !== "CONFLICT") throw e;
      // A flush landed after validation. Preserve any appended envelopes.
      const current = await this.currentOpen(open.data.writer, budget);
      await this.trimOpen(path, current, saved);
    }
    await this.checkCreated();
  }

  async trimOpen(path, open, saved) {
    const { writer, envs } = open.data;
    const rest = envs.filter((e) => {
      if (!saved.has(e.time)) return true;
      if (!sameEnvelope(e, saved.get(e.time))) throw { code: "BAD_HISTORY" };
      return false;
    });
    if (rest.length === envs.length) return;
    const bytes = await this.pack(rest, false, { writer });
    if (!bytes) throw { code: "BAD_HISTORY" };
    if (!this.available()) throw { code: "PAUSED" };
    await this.files.writeIfUnchanged(path, bytes, open.sha256);
  }

  async pack(envs, sealed, { writer = this.writer, seq = this.seq, prev = this.prev, sealedLate, fallback = null } = {}) {
    const header = {
      format: "sagebrush-history-segment", v: 1, project_id: this.session.projectId,
      path: this.path, writer,
    };
    const range = { from: ms(envs[0]) ?? fallback, to: ms(envs.at(-1)) ?? fallback };
    const chain = { seq, prev, sealedLate };
    // Reserve room for the chain fields even in the open file, so it can always
    // be sealed. Stop encoding at the byte limit, even for a long initial history.
    const prefix = JSON.stringify({ ...header, ...(sealed ? chain : {}), ...range }).slice(0, -1) + ',"envs":[';
    const parts = [prefix];
    let size = enc.encode(prefix).length + 2 + (sealed ? 0 : JSON.stringify(chain).length);
    for (const e of envs) {
      const part = enc.encode((parts.length === 1 ? "" : ",") + JSON.stringify(e));
      size += part.length;
      if (size > MAX_JSON) return null;
      parts.push(part);
    }
    parts.push("]}");
    const blob = new Blob(parts);
    const gzip = blob.stream().pipeThrough(new CompressionStream("gzip"));
    const bytes = new Uint8Array(await new Response(gzip).arrayBuffer());
    return bytes.length <= MAX_GZIP ? bytes : null;
  }

  async record(reason) {
    if ((!this.dir || this.reseed) && (this.finalPatches ?? this.history.patches()).length) {
      this.reseed = false;
      try { await this.seed(); } catch (e) { this.reseed = true; throw e; }
    }
    // A transport failure may have lost just the reply. Resolve that exact write
    // before batching more edits under the same name or advancing the chain.
    if (this.uncertain) {
      const { path, size, digest, landed, retry, created } = this.uncertain;
      const [v] = await this.files.versions([path]);
      if (v && !v.missing && v.size === size && (await this.files.read(path)).sha256 === digest) {
        landed();
        if (created) await this.checkCreated();
      } else if (retry) await retry();
      else if (!await this.resumeChain(this.uncertain.batch)) this.uncertain = null;
    }
    let envs = this.open.concat(this.fresh());
    const due = this.sealDue || (this.started != null && this.now() - this.started >= SEAL_MS);
    let force = due, sealed = false;
    while (envs.length && (force || envs.length > this.open.length)) {
      // Split only between envelopes. Never split a prefix already durable in the open file.
      let batch = envs, bytes;
      for (;;) {
        bytes = await this.pack(batch, force);
        if (bytes && !force && bytes.length >= SEAL_BYTES) {
          force = true;
          // (a seal for size takes the input typed so far too, as every other seal does: #16223)
          if (batch === envs && this.input?.rec) { this.input.flush(); batch = envs = this.open.concat(this.fresh()); }
          continue;
        }
        if (bytes) break;
        // (too big for one file, the same: what was typed goes with the rest of it)
        if (batch === envs && this.input?.rec) { this.input.flush(); batch = envs = this.open.concat(this.fresh()); continue; }
        if (batch.length <= Math.max(1, this.open.length)) throw { code: "SEGMENT_LIMIT" };
        force = true;
        batch = batch.slice(0, Math.max(this.open.length, Math.floor(batch.length / 2)));
      }
      if (!force && !sealed && reason === "size") return;
      await this.publish(batch, bytes, force);
      sealed ||= force;
      envs = envs.slice(batch.length);
      // A hard size split seals the prefix. The remainder gets its own size check.
      force = due;
    }
    this.sealDue = false;
    // Advance the chain before this CAS: a failed cleanup must never reseal those ids.
    if (this.clearOpen) {
      const newer = this.fresh();
      const bytes = await this.pack(newer, false);
      if (bytes && bytes.length < SEAL_BYTES) await this.publish(newer, bytes, false);
      else await this.publish([], await this.pack([], false), false);
    }
    if (this.closed) return;
    if (sealed || !this.open.length) this.reset();
    if (this.open.length) this.schedule();
    if (this.fresh().length) this.changed(); // edits during compression or a file call
  }

  // There is no atomic folder reservation across clients. At most one create
  // per concurrent writer can slip past the limit. Never remove a landed file.
  async checkCreated() {
    const entries = await this.files.list(this.dir);
    if (entries.length > MAX_FILES || entries.reduce((n, e) => n + e.size, 0) > MAX_FOLDER) {
      this.overLimit = true;
      throw { code: "FOLDER_LIMIT" };
    }
  }

  async preflight(name, bytes, creating) {
    const entries = await this.files.list(this.dir);
    const size = entries.reduce((n, e) => n + (e.name === name ? 0 : e.size), 0);
    if (entries.length + (creating ? 1 : 0) > MAX_FILES || size + bytes.length > MAX_FOLDER)
      throw { code: "FOLDER_LIMIT" };
    if (!this.available()) throw { code: "PAUSED" };
  }

  async publish(batch, bytes, sealed) {
    const name = sealed ? `seg-${ms(batch[0])}-${this.writer}-${this.seq}.json.gz` : `open-${this.writer}.json.gz`;
    const base = sealed ? null : this.openFile?.sha256;
    const digest = await sha(bytes);
    const landed = () => {
      this.wrote = true;
      this.uncertain = null;
      for (const e of batch) this.queue.ids.add(e.time);
      if (sealed) {
        this.prev = digest;
        this.seq++;
        this.sealedRead.add(name);
        this.open = [];
        this.clearOpen = this.openFile != null;
      } else {
        this.openFile = { sha256: digest, envs: batch };
        this.open = batch;
        this.clearOpen = false;
      }
    };
    if (!this.createdDir) {
      if (!this.available()) throw { code: "PAUSED" };
      await this.files.mkdir(this.dir);
      this.createdDir = true;
    }
    await this.preflight(name, bytes, base == null);
    // (a history cleared while this was on its way, or before the connection sends it again: `wanted`. What the project has
    //  already isn't new)
    let dropped = false;
    const wanted = () => !(dropped = batch.some((e) => this.cleared.has(e.time) && !this.queue.ids.has(e.time)));
    if (!wanted()) { this.uncertain = null; throw { code: "CLEARED" }; }
    const path = `${this.dir}/${name}`;
    try {
      if (base == null) await this.files.create(path, bytes, { wanted });
      else await this.files.writeIfUnchanged(path, bytes, base, { wanted });
    } catch (e) {
      if (dropped) throw { code: "CLEARED" }; // (refused before, and not sent again: nothing of it is there)
      // The late sealer may have finished clearing the very same prefix.
      if (!sealed && this.clearOpen && e?.code === "CONFLICT") {
        const current = await this.currentOpen(this.writer, scanBudget());
        const disk = current.data.envs;
        if (disk.length < this.openFile.envs.length && suffixOf(disk, this.openFile.envs)) {
          this.openFile = { sha256: current.sha256, envs: disk };
          if (disk.length || batch.length) return this.publish(batch, bytes, false);
          this.clearOpen = false;
          return;
        }
      }
      if (e?.code === "OFFLINE") this.uncertain = {
        path, batch, size: bytes.length, digest, landed, created: base == null,
        retry: sealed ? () => this.publish(batch, bytes, true) : null,
      };
      throw e;
    }
    landed();
    if (base == null) await this.checkCreated();
  }
}
