// Open from IndexedDB first (~/notes/board-plan/board-in-cocalc.md): a
// store for a document kept elsewhere (CoCalc's, synced; here a remote
// with a delay in the tests) that keeps a copy in this browser, shows that
// copy at once, and then asks the remote whether it still has the same
// document (its hash):
//
//   the same              nothing changes (edits the copy holds, made
//                         offline, go to the remote)
//   another               the remote's replaces the copy; or, with edits
//                         here meanwhile, the two are merged by records
//                         (merge3: a change on one side is taken, on both
//                         sides ours, and the board says so)
//   unreachable           the copy stays, and edits are kept in it
//
// No copy yet: load() waits for the remote.  Edits go to the copy at once
// and to the remote once it has answered, in order.  A document from
// elsewhere reaches the board through subscribe().

import { canonical, cleanDoc, type BoardDoc } from "./doc";
import { adopted, identified, merge3 } from "./merge3";
import type { BoardStore } from "./mount";
import { openDb } from "./idb-open";

/** A document kept elsewhere: CoCalc's syncdb (later); a fake one in the tests. */
export interface RemoteBoard {
  /** The SHA-256 (hex) of the canonical JSON of the document it has now; null: none yet.  Rejects: unreachable. */
  hash(): Promise<string | null>;
  /** The document it has now; null: none yet. */
  load(): Promise<BoardDoc | null>;
  /** Keep the document, only if the document it has now is `expected` (its
   * hash; null: it has none), checked and written as one step: true if
   * kept, false if not.  Always a precondition: null is "none", never "any"
   * (CORR-6B0-1). */
  save(doc: BoardDoc, expected: string | null): Promise<boolean>;
  /** save(doc, ifHash) is a compare-and-swap: required (a hash asked just
   * before a save is not one, CORR-DAF-2); cachedStore refuses a remote
   * without it. */
  cas: true;
  /** Its changes made elsewhere (another person, another tab): the document then. */
  subscribe?(f: (doc: BoardDoc) => void): () => void;
}

/** A copy kept in this browser: the canonical JSON shown, its hash, and the
 * remote version it is based on (its hash; while it holds edits the remote
 * has not seen, the version itself); `v`, how many times it was written
 * (the cache's: put() sets it). */
export interface CachedDoc { key: string; json: string; hash: string; remoteHash: string | null; base?: string; at: number; v?: number }
/** A copy's version as put() compares it: null, none; else how many times it was written. */
export const versionOf = (c: CachedDoc | null | undefined) => (c ? c.v ?? 0 : null);
export interface DocCache {
  get(key: string): Promise<CachedDoc | null>;
  /** Keep `c`, only if the copy kept now is version `expected` (null: none),
   * checked and written as one step (one transaction): its version is then
   * `expected + 1`.  False if another (a store of this tab's or another's)
   * wrote it since (CORR-67E-1). */
  put(c: CachedDoc, expected: number | null): Promise<boolean>;
}

/** The SHA-256 of a document's canonical JSON, in hex ("" where there is no crypto.subtle: never the same as a remote's). */
export async function docHash(d: BoardDoc): Promise<string> {
  if (!globalThis.crypto?.subtle) return "";
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonical(d))));
  return [...h].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// ---- the copies: IndexedDB --------------------------------------------------

const req = <T>(r: IDBRequest<T>) => new Promise<T>((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });

// (after an open of the copies' database that failed, how long before one is tried again)
const DOC_OPEN_RETRY_MS = 30_000;

/** The caption's words when this browser's copy couldn't be opened, and the saved document is shown instead. */
export const COPY_UNAVAILABLE = "**This browser's copy of the board couldn't be opened**, so the saved board is shown: edits made here and not saved yet aren't in it. Edits now go to the saved board.";

/** Copies of documents in this browser's IndexedDB (database
 * sagebrush-board-docs-2), the least recently opened dropped beyond `max`.
 * (-2: copies whose pages have ids.  The first database's copies, from
 * development builds before pages had ids, are never read: one holding
 * edits the remote has not seen loses them, CORR-DAF-1.  The store has not
 * shipped with it.) */
export class IdbDocCache implements DocCache {
  private db: Promise<IDBDatabase> | null = null;
  private failedAt = -Infinity;
  /** @param openMs how long an open may take (idb-open.ts): one that doesn't answer fails */
  constructor(private name = "sagebrush-board-docs-2", private max = 200, private openMs = 3000) {}
  private open(): Promise<IDBDatabase> {
    // (bounded, web/board/idb-open.ts: an open can stay unanswered for good,
    // behind another page's upgrade, and the board would never open; one that
    // fails is no copy, as the store's callers take it.  After one that failed,
    // none tried for DOC_OPEN_RETRY_MS: each use fails at once.  Closed when
    // another page asks for a version change: opened again by the next use)
    if (!this.db && Date.now() - this.failedAt < DOC_OPEN_RETRY_MS) return Promise.reject(new Error(`${this.name}: not open (it did not open recently)`));
    if (!this.db) {
      const p: Promise<IDBDatabase> = openDb(this.name, 1, (db) => { db.createObjectStore("docs", { keyPath: "key" }).createIndex("at", "at"); }, () => { if (this.db === p) this.db = null; }, this.openMs);
      this.db = p;
      p.catch(() => { if (this.db === p) { this.db = null; this.failedAt = Date.now(); } });
    }
    return this.db;
  }
  async get(key: string): Promise<CachedDoc | null> {
    const db = await this.open(), st = db.transaction("docs", "readwrite").objectStore("docs");
    const c = (await req(st.get(key))) as CachedDoc | undefined;
    if (!c) return null;
    // (opened now: the last to be dropped; in the same transaction, so never over a newer copy)
    st.put({ ...c, at: Date.now() });
    return c;
  }
  async put(c: CachedDoc, expected: number | null): Promise<boolean> {
    const db = await this.open(), t = db.transaction("docs", "readwrite"), st = t.objectStore("docs");
    const done = new Promise<void>((ok, no) => { t.oncomplete = () => ok(); t.onerror = () => no(t.error); t.onabort = () => no(t.error); });
    if (versionOf((await req(st.get(c.key))) as CachedDoc | undefined) !== expected) { await done; return false; }
    st.put({ ...c, v: (expected ?? 0) + 1 });
    const n = await req(st.count());
    if (n > this.max) {
      // (the least recently opened beyond the limit)
      let extra = n - this.max;
      const cur = st.index("at").openCursor();
      cur.onsuccess = () => { const k = cur.result; if (k && extra-- > 0) { k.delete(); k.continue(); } };
    }
    await done;
    return true;
  }
}

// ---- merging ----------------------------------------------------------------

export { adopted, identified, merge3, records, type Conflict } from "./merge3";

/** The caption's words for a merge with conflicts. */
export const mergedNotice = (n: number) => `**This board was changed elsewhere while you edited it.** The changes are merged; where both changed the same thing (${n}), yours is kept.`;

// ---- the store --------------------------------------------------------------

/** How the store's first load ended, once the remote has answered (or not). */
export type Synced = "fresh" | "same" | "pushed" | "replaced" | "merged" | "offline" | "busy";

/**
 * A BoardStore for `remote`, its copy in `cache` under `key` (see
 * board-in-cocalc.md: the key names one document, scoped to its site,
 * account and project, or an immutable document id).  `synced`: how the
 * first load ended, once the remote has answered.
 *
 * One queue of steps, each finished before the next starts: an edit, the
 * remote's answer to a question, a change made elsewhere.  No step waits on
 * the remote or the screen: what the remote is asked (its hash, its
 * document, a save) is answered by a step of its own, in the order the
 * answers come, so an edit reaches the copy at once, whatever the remote.
 * One save is on its way at a time: whatever the copy holds that the remote
 * has not seen goes next, the copy as it is then, saved only over the
 * remote version the copy is based on (compare-and-swap); a change made
 * elsewhere while a save is on its way refuses it, and is merged with the
 * copy, which goes next (CORR-C06-1).  The documents given the board are given
 * one at a time, each once the one before is shown (CORR-C06-3).
 *
 * Pages have ids (CORR-DB8): the copy is always a document whose pages
 * have them.  With no copy, the store opens by migrating: the remote's
 * document, its pages given ids, saved over it only if the remote still has
 * that document (compare-and-swap); changed meanwhile, from the new one.
 * Only then does anything else begin.  Still changing after ten tries, the
 * newest is opened with ids given here, not saved; `synced` says "busy", and
 * the ids go to the remote with the next save (an edit, a change from
 * elsewhere merged, or the next open), by compare-and-swap like every save
 * (CORR-DAF-4).
 * A document from elsewhere that comes later with pages without ids has
 * them given the ids of the pages they are (adopted()); where which page is
 * which cannot be told, ours is kept, and said.
 */
export function cachedStore(remote: RemoteBoard, key: string, cache: DocCache = new IdbDocCache(),
  retry: { first: number; max: number; tries: number } = { first: 250, max: 8000, tries: 8 }): BoardStore & { synced: Promise<Synced>; busy(): boolean } {
  if (remote.cas !== true) throw new Error("cachedStore: the remote's save must be a compare-and-swap (cas: true)");
  let entry: CachedDoc | null = null;
  // (the remote has answered: edits go to it too)
  let online = false;
  let queue: Promise<unknown> = Promise.resolve();
  const step = <T>(f: () => Promise<T>) => { const p = queue.then(f); queue = p.catch((e) => console.warn("board: the store:", e)); return p; };
  // (closed: its last listener gone; what the remote or a timer answers
  // after that is dropped, never written over a newer store's copy,
  // CORR-67E-1; an edit made before is still kept)
  let closed = false;
  const later = <A extends unknown[]>(f: (...a: A) => Promise<void>) => (...a: A) => { step(async () => { if (!closed) await f(...a); }); };
  let resolveSynced!: (s: Synced) => void;
  const synced = new Promise<Synced>((ok) => (resolveSynced = ok));

  // What the board shows (its edits are made from it): what it loaded, each
  // edit it made (when made), and each document given it, once it says it is
  // shown.  The copy may be ahead of what an edit was made from (documents
  // given and not yet shown, CORR-891-3): the edit is merged with it.
  const listeners = new Set<(d: BoardDoc, notice?: string) => unknown>();
  let view: BoardDoc | null = null;
  const unsent: [BoardDoc, string | undefined][] = [];
  let showing: Promise<unknown> = Promise.resolve();
  function present(d: BoardDoc, notice?: string) {
    if (!listeners.size) { unsent.push([d, notice]); return; }
    const to = [...listeners];
    showing = showing.then(() => Promise.all(to.map((f) => f(d, notice)))).then(() => { view = d; }, (e) => console.warn("board: shown:", e));
  }

  // The copy written, only over the version this store read or wrote last
  // (`ver`): written, true; another store wrote it since (this tab's or
  // another's), false, and that copy is this store's now (CORR-67E-1).
  let ver: number | null = null;
  async function write(next: CachedDoc): Promise<boolean> {
    let ok: boolean;
    try { ok = await cache.put(next, ver); } catch (e) { console.warn("board: the copy:", e); entry = next; return true; }
    if (ok) { entry = { ...next, v: (ver ?? 0) + 1 }; ver = entry.v!; return true; }
    entry = await cache.get(key).catch(() => null);
    ver = versionOf(entry);
    return false;
  }
  // (a newer copy taken: shown, if it is not what the board shows, and pushed)
  function adopt() {
    if (entry && (!view || canonical(view) !== entry.json)) present(parse(entry.json));
    push();
  }
  // the copy as it is now, based on the remote version `remoteHash` (`base` while they differ)
  async function keep(d: BoardDoc, remoteHash: string | null, base?: string): Promise<boolean> {
    const json = canonical(d), hash = await docHash(d);
    return write({ key, json, hash, remoteHash, ...(hash !== remoteHash && base !== undefined ? { base } : {}), at: Date.now() });
  }
  const parse = (json: string) => cleanDoc(JSON.parse(json));
  const dirty = () => !!entry && entry.hash !== entry.remoteHash;
  // the remote version the copy is based on, as a document: kept while
  // they differ; the copy itself, if they do not; none (the remote had no
  // document: an empty board), so a document made here and one made
  // elsewhere meanwhile are merged, not one taken over the other
  const baseOf = (e: CachedDoc) => (e.base !== undefined ? parse(e.base) : e.remoteHash === null ? cleanDoc({}) : parse(e.json));
  // (the remote has `d` now: the copy is based on it)
  async function sent(d: BoardDoc, h: string): Promise<boolean> {
    if (!entry) return true;
    return write(entry.hash === h ? (({ base: _b, v: _v, ...e }) => ({ ...e, remoteHash: h }))(entry) : { ...entry, remoteHash: h, base: canonical(d) });
  }

  // The copy, if it holds what the remote has not seen, to the remote: one
  // save on its way at a time, the next once it is done (from a step); only
  // over the remote version the copy is based on (compare-and-swap: a copy
  // whose ids the remote has not seen, CORR-DAF-4, never written over a
  // change made elsewhere).  Refused: after a wait (doubling, with jitter),
  // the remote's newer document (a change heard meanwhile, or asked for)
  // merged, then pushed; refused `tries` times running, no more: the copy
  // kept, busy, and each edit or change from elsewhere one more try
  // (PERF-6B0-2).
  // While the remote is being asked (`asking`), no save starts: edits are
  // kept in the copy meanwhile, and the latest goes once it has answered;
  // a refusal then is not counted (PERF-67E-2).
  let saving = false, refused = 0, waiting: ReturnType<typeof setTimeout> | null = null, stalled = false, busy = false, asking = 0;
  function push() {
    // (an edit not yet in the copy: the copy is not what to send)
    if (closed || !online || saving || waiting || stalled || asking || pending || !dirty()) return;
    saving = true;
    const d = parse(entry!.json), expected = entry!.remoteHash;
    remote.save(d, expected).then(
      async (ok) => {
        if (ok === false) {
          later(async () => {
            saving = false;
            if (asking) return;
            if (++refused >= retry.tries) { stalled = true; busy = true; resolveSynced("busy"); return; }
            const ms = Math.min(retry.max, retry.first * 2 ** (refused - 1)) * (0.75 + Math.random() / 2);
            waiting = setTimeout(later(async () => {
              waiting = null;
              // (a change heard meanwhile, merged: pushed; else the remote asked)
              if (entry!.remoteHash !== expected) push();
              else ask();
            }), ms);
          })();
          return;
        }
        const h = await docHash(d);
        later(async () => {
          saving = false;
          // (a newer copy, another store's, taken instead: it is what goes next)
          if (!(await sent(d, h))) { adopt(); return; }
          refused = 0; busy = false;
          push();
        })();
      },
      (e) => later(async () => { saving = false; console.warn("board: the remote:", e); })(),
    );
  }
  // (an edit, or a change from elsewhere: once stopped, one more try; true
  // if stopped: the remote's document, then, may be newer than any heard)
  const kick = () => { if (!stalled) return false; stalled = false; refused = retry.tries - 1; return true; };

  // the remote's document `theirs` (from a step)
  async function arrived(theirs: BoardDoc, theirHash: string): Promise<Synced> {
    let s: Synced;
    // (pages without ids, from elsewhere: given those of the pages they are;
    // which is which cannot be told: ours kept, and said, the remote given ours)
    const t = entry && !(theirHash === entry.remoteHash || theirHash === entry.hash) ? adopted(baseOf(entry), theirs) : theirs;
    if (!t) {
      if (!(await write({ ...entry!, remoteHash: theirHash, base: canonical(theirs) }))) { adopt(); return "same"; }
      present(parse(entry!.json), mergedNotice(1));
      push();
      return "merged";
    }
    theirs = t;
    // (what the copy is based on, or shows, already: our own save, come back)
    if (entry && (theirHash === entry.remoteHash || theirHash === entry.hash)) {
      if (theirHash === entry.hash && dirty() && !(await sent(theirs, theirHash))) { adopt(); return "same"; }
      s = "same";
    } else if (!entry || !dirty()) {
      if (!(await keep(theirs, theirHash, canonical(theirs)))) { adopt(); return "same"; }
      present(theirs);
      s = "replaced";
    } else {
      // (edits here the remote has not seen, or a save of them on its way: merged)
      const m = merge3(baseOf(entry), parse(entry.json), theirs), doc = identified(m.doc), conflicts = m.conflicts;
      if (!(await keep(doc, theirHash, canonical(theirs)))) { adopt(); return "same"; }
      present(doc, conflicts.length ? mergedNotice(conflicts.length) : undefined);
      s = "merged";
    }
    // (an edit not yet in the copy: merged into it now, and shown)
    if (pending) await writePending();
    push();
    return s;
  }

  // An edit not yet in the copy (CORR-1EC-1): the latest document, and what
  // the board showed when the first edit not yet in it was made.  Written
  // as any edit is (merged into the copy as it is now), tried ten times at a
  // time; refused each time (another store keeps writing the copy), it is
  // kept here, the store busy and not pushing, and tried again: after a
  // wait, with the next edit, and when the store is closed.
  let pending: { from: BoardDoc | null; doc: BoardDoc } | null = null, pendingTimer: ReturnType<typeof setTimeout> | null = null, pendingWaits = 0;
  async function writePending(): Promise<boolean> {
    for (let tries = 0; tries < 10 && pending; tries++) {
      const { from, doc: d } = pending;
      const doc = identified(from && entry && entry.json !== canonical(from) ? merge3(from, d, parse(entry.json)).doc : d);
      const base = dirty() ? entry!.base ?? (entry!.remoteHash === null ? undefined : entry!.json) : entry?.json;
      if (await keep(doc, entry?.remoteHash ?? null, base)) {
        // (a later edit made meanwhile: it is written next, and shown; else this one, merged, shown)
        if (pending?.doc === d) { pending = null; if (doc !== d) present(doc); }
        pendingWaits = 0;
        return !pending || writePending();
      }
    }
    if (!pending) return true;
    // (still refused: tried again after a wait, doubling, eight times; then with the next edit, or on closing)
    if (!pendingTimer && pendingWaits < 8) pendingTimer = setTimeout(() => { pendingTimer = null; step(async () => { if (pending && (await writePending()) && !closed) push(); }); }, 50 * 2 ** pendingWaits++);
    return false;
  }

  // The remote asked whether it has the copy's version: its answers, each a
  // step.  An answer to a question asked before a change made elsewhere
  // came is older than that change: not taken (it, a step of its own, is
  // the remote's newer document, CORR-EB9-1).
  let heard = 0, lastHeard: Synced = "same";
  function ask() {
    const asked = heard;
    asking++;
    // (answered, however: saves may start again)
    let open = true;
    const answered = () => { if (open) { open = false; asking--; } };
    const stale = () => {
      if (heard === asked) return false;
      answered();
      online = true;
      push();
      resolveSynced(lastHeard);
      return true;
    };
    remote.hash().then(later(async (h: string | null) => {
      if (stale()) return;
      online = true;
      if (h !== null && h === entry!.remoteHash) { answered(); const was = dirty(); push(); resolveSynced(was ? "pushed" : "same"); return; }
      const loading = heard;
      remote.load().then(later(async (t: BoardDoc | null) => {
        if (heard !== loading) { stale(); return; }
        answered();
        // (the remote has none: the copy is its first)
        if (!t) { entry = { ...entry!, remoteHash: null }; push(); resolveSynced("pushed"); return; }
        resolveSynced(await arrived(cleanDoc(t), h ?? (await docHash(t))));
      }), later(async () => { if (!stale()) { answered(); online = false; resolveSynced("offline"); } }));
    }), later(async () => { if (!stale()) { answered(); resolveSynced("offline"); } }));
  }

  // a change made elsewhere: a step (and, as it comes, newer than any answer
  // asked for before it); before the store is open (migrating), none: the
  // migration's save is over the remote's document as it is, and the store,
  // once open, asks again
  let opened = false;
  function changed(d: BoardDoc) {
    heard++;
    if (!opened) return;
    const doc = cleanDoc(d);
    later(async () => { kick(); lastHeard = await arrived(doc, await docHash(doc)); })();
  }

  // The remote's document, its pages given ids, saved over it only if it
  // still has that document (compare-and-swap); changed meanwhile, from the
  // new one (CORR-DB8-1, -2).  Ten refused: the newest, its ids given here
  // only (`busy`, CORR-DAF-4), `hash` the remote's version it is, `at` the
  // changes heard when it was asked for
  async function migrate(): Promise<{ doc: BoardDoc; hash: string; busy?: true; at?: number } | null> {
    for (let tries = 0; ; tries++) {
      const at = heard, r = await remote.load();
      if (!r) return null;
      const R = cleanDoc(r), h = await docHash(R), I = identified(R);
      if (I === R) return { doc: R, hash: h };
      if (tries >= 10) return { doc: I, hash: h, busy: true, at };
      if ((await remote.save(I, h)) === false) continue;
      return { doc: I, hash: await docHash(I) };
    }
  }
  let offRemote: (() => void) | undefined;

  return {
    synced,
    /** Whether the copy holds what the remote has not taken, and it is not
     * trying now: busy (opened busy, or its saves refused `tries` times). */
    busy: () => busy || !!pending,
    async load() {
      // (a copy that couldn't be read, as one whose database never opens: the remote's, and said so)
      let unread = false;
      const c = await step(async () => cache.get(key).catch((e) => { unread = true; console.warn("board: the copy:", e); return null; })), copy = c && parse(c.json);
      const said = () => (unread ? { notice: COPY_UNAVAILABLE } : {});
      await step(async () => { ver = versionOf(c); });
      // (a copy whose pages have ids: shown at once, the remote asked meanwhile)
      if (c && copy && identified(copy) === copy) {
        await step(async () => { entry = c; view = copy; opened = true; });
        ask();
        return { doc: view! };
      }
      // (none, or one from before pages had ids: the remote's, migrated, then open)
      let got: Awaited<ReturnType<typeof migrate>>;
      try { got = await migrate(); } catch (e) { resolveSynced("offline"); throw e; }
      return step(async () => {
        online = true;
        opened = true;
        if (!got) { resolveSynced("fresh"); return null; }
        // (busy: the copy holds the ids the remote has not seen, based on its
        // version given them; they go with the next save, by compare-and-swap)
        if (got.busy) {
          // (another store wrote a copy meanwhile: that one)
          view = (await keep(got.doc, got.hash, canonical(got.doc))) ? got.doc : entry ? parse(entry.json) : got.doc;
          busy = true;
          resolveSynced("busy");
          // (a change heard since it was asked for: as any)
          if (heard !== got.at) ask();
          return { doc: view, ...said() };
        }
        view = (await keep(got.doc, got.hash)) ? got.doc : entry ? parse(entry.json) : got.doc;
        resolveSynced("fresh");
        // (a change since: as any)
        ask();
        return { doc: view, ...said() };
      });
    },
    save(d) {
      // (made from what the board showed when it was made)
      const from = view;
      view = d;
      // (an edit not yet in the copy before this one: this one, made from it, holds it too)
      pending = { from: pending ? pending.from : from, doc: d };
      step(async () => {
        // (a newer copy written by another store meanwhile: the edit merged
        // into that one, as into one shown later, and written again; still
        // refused, kept: never dropped, CORR-1EC-1)
        if (!pending || !(await writePending()) || closed) return;
        // (stopped: the remote asked first, its newer document merged, then pushed)
        if (kick()) ask();
        else push();
      });
    },
    subscribe(f) {
      listeners.add(f);
      for (const [d, n] of unsent.splice(0)) present(d, n);
      offRemote ??= remote.subscribe?.(changed);
      // (none left: no more listening, nor a retry waiting)
      return () => {
        listeners.delete(f);
        if (listeners.size) return;
        closed = true; offRemote?.(); offRemote = undefined;
        if (waiting) { clearTimeout(waiting); waiting = null; }
        // (an edit not yet in the copy: tried once more; still refused, said)
        if (pending) step(async () => { if (pending && !(await writePending())) console.error("board: an edit could not be kept in this browser's copy: another store kept writing it"); });
      };
    },
  };
}
