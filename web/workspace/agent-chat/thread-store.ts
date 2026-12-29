// Where the Agents page keeps its chats in this browser: one record per chat, in IndexedDB (no 5 MB cap: a long chat
// with big tool outputs fits), written by every open tab of the page, and never written blind.
//
// Every tab holds its own copy of the chats in memory (the session's state). Before the old page wrote all of them as one
// localStorage key, so the last tab to save won: a tab showing another chat, holding an older copy of a host chat, wrote
// it over the copy of the tab the person typed in, and his messages were gone (William, Dec 20). Here:
//   - each chat is its own record ({ id, rev, at, json }), and a tab writes only the chats its copy changed;
//   - a write reads the record in the same transaction (IndexedDB serializes them across tabs): if another tab wrote it
//     since this tab last read or wrote it (its `rev`), the two are merged (thread-merge.ts: every message and turn of
//     both, each turn as far on as either has it), and the merge is what's written, and taken into this tab's memory;
//   - deleting a chat writes a tombstone ({ id, rev, at, deleted: time }): a copy this tab had before that time is never
//     written back, and another tab drops its copy when it sees it;
//   - after a write, the other tabs are told (a BroadcastChannel): each merges what was written into its memory, and the
//     page redraws what changed;
//   - the old single key (a page before this one; one still open in another tab may write it again) is read whenever
//     it's there, merged in, backed up once inside the database, and removed once the merge is written; with keepLegacy
//     (the Agents page while its classic UI is still offered, ?ui=classic, which reads only that key) it's merged in and
//     left as it is, never backed up again and never removed, so going back to the classic page loses nothing; its
//     chats' fields are merged three ways against its copy as last merged (a rename there comes in), but a chat missing
//     from it is never taken as deleted (the classic page saves last-writer-wins: a stale tab's save lacks newer chats),
//     and it never takes an artifact away: deletions made on the classic page aren't carried over;
//   - a tab that goes away with a write still waiting leaves it in a small localStorage journal of its own, merged in by
//     the next page that loads;
//   - a write that fails (storage full) is said by the page, and everything stays in memory, written at the next save.
// A small index (the chats' ids, titles and pins, in order, and the chat shown last) is kept in localStorage, for the
// order at load and for the notebook page's list of chats. Where IndexedDB won't open, the same records go into
// localStorage, one key per chat (and the next page that opens IndexedDB moves them there).
// All of it is in the store of whoever is signed in (chat-space.ts): every name below is that one's.
import { knocking } from "../../board/idb-open";
import { entryKey, FOLDER, mergeSeq, mergeThread, OWN, writtenLast } from "./thread-merge";
import { withoutWithheld, type Thread, type Turn, type UserEntry } from "./events";
import type { Saved } from "./session";
import { inDoubt, named as namedAt } from "./chat-space";
import { named, space, tookEarly } from "./page-space";
import { DRAFTS_KEY, HOST_EARLY } from "../hostlink/sign-out";

/** One chat's record: `json` its thread, or `deleted` the time it was deleted (a tombstone); `times`, when each of its
 *  fields last changed (of the write `at`: a page from before them writes a record without, or its own `at`). */
export interface Rec { id: string; rev: number; at: number; json?: string; deleted?: number; times?: Times & { at: number }; /** written by a page that knows whose store it is */ own?: true }
/** When each piece of a chat (piecesOf) last changed: `by` piece, `all` for one not in it (no later than that). By the
 *  browser's own clock (stamp(): the computer's, but never back), so of two changes, in whatever tabs, the later one has
 *  the later time. */
interface Times { all: number; by: Record<string, number> }

export interface Backend {
  readonly kind: "idb" | "local" | "memory";
  /** what it holds is gone with this page (no storage lets this one keep anything) */
  readonly fleeting?: boolean;
  all(): Promise<Rec[]>;
  get(ids: string[]): Promise<Map<string, Rec>>;
  /** One transaction: the records of `ids` as stored now go to `fn`, which says what to put (and meta records). */
  update(ids: string[], fn: (cur: Map<string, Rec>) => { put: Rec[]; meta?: { key: string; value: unknown }[] }): Promise<void>;
  /** A meta record's value (undefined: none). */
  meta(key: string): Promise<unknown>;
  /** opened now, if it opens at its first use (lazyBackend): ready for a write at the page's leaving */
  warm?(): void;
}

export interface Channel { post(m: unknown): void; listen(f: (m: unknown) => void): void }

type KV = Pick<Storage, "getItem" | "setItem" | "removeItem" | "key" | "length">;

/** What says that a tab is open: a lock it holds, which the browser lets go of the moment the tab is gone, however it went. */
export interface Locks {
  /** takes the lock, and holds it till the function given back is called; `got`: it has it */
  hold(name: string, got: () => void): () => void;
  /** the names of those held now by any tab; null: the browser doesn't say */
  held(): Promise<Set<string> | null>;
}
/** The browser's own, where it has them (not at a plain http address). */
export function pageLocks(): Locks | null {
  const l = typeof navigator === "undefined" ? undefined : navigator.locks;
  return l ? {
    hold(name, got) {
      let free = () => {}, over = false;
      l.request(name, () => over ? undefined : new Promise<void>((r) => { free = r; got(); })).catch(() => {});
      return () => { over = true; free(); };
    },
    held: async () => { try { return new Set((await l.query()).held?.map((x) => x.name ?? "")); } catch { return null; } },
  } : null;
}

export interface StoreEnv {
  backend: Backend;
  channel?: Channel | null;
  /** localStorage: the old key, the journals, the index, records kept there while IndexedDB wouldn't open */
  local?: KV | null;
  locks?: Locks | null;
  /** sessionStorage: the chat this tab showed last (a reload of this tab shows it again) */
  session?: KV | null;
  now?: () => number;
  /** whether the page is hidden: its writes and merges wait a little longer then */
  hidden?: () => boolean;
  /** Chats another tab changed, merged into this tab's memory: `ids` changed or added, `removed` deleted there. */
  changed?(ids: string[], removed: string[]): void;
  /** A write failed (storage full or unavailable): memory keeps it all, written at the next save. */
  failed?(e: unknown): void;
  /** this tab's id, for its journal */
  tab?: string;
  /** the records as read already (an early read the page made, if any), instead of the backend's first read */
  initial?: Rec[];
  /** when that early read began: a chat deleted since is deleted, however late this store starts from it */
  readAt?: number;
  /** the old single key is merged in but never removed or backed up (another page still reads it: see above) */
  keepLegacy?: boolean;
  /** a record that a page from before several stores wrote at `at`, when somebody else may have been in: not taken by itself */
  doubt?(at: number): boolean;
}

export const LEGACY_KEY = named("sagebrush-agents-preview-v1");
export const INDEX_KEY = named("sagebrush-agents-index-v1");
export const JOURNAL_PREFIX = named("sagebrush-agents-pending-v1:");
export const LOCAL_PREFIX = named("sagebrush-agents-thread-v1:");
export const META_PREFIX = named("sagebrush-agents-meta-v1:");
export const CURRENT_KEY = named("sagebrush-agents-current-v1");
const FIRST_DB = "sagebrush-agents-chats";
export const DB_NAME = named(FIRST_DB);
/** The time of the last change made in any tab (stamp()). */
export const CLOCK_KEY = "sagebrush-agents-clock-v1";
/** Each tab's turns running in it now ({ at, turns }), so another tab that opens doesn't end them as interrupted. */
export const LIVE_PREFIX = named("sagebrush-agents-live-v1:");
/** How long a tab's word that a turn runs in it holds without being said again (longer than a hidden tab's timers). */
export const LIVE_MS = 90_000;
/** The longest a change waits to be written while more keep coming (a streaming turn): the person's message just sent
 *  is written within this, not only once the turn is quiet. */
export const MAX_WAIT_MS = 1000;
export const CHANNEL_NAME = named("sagebrush-agents-chats-v1");

const valid = (t: unknown): t is Thread => !!t && typeof t === "object" && typeof (t as Thread).id === "string" && Array.isArray((t as Thread).entries);
/** A copy from elsewhere (the old key, a journal) made safe to merge: entries that aren't a message or a turn, and
 *  lists that aren't lists, left out; null if it isn't a chat at all. One bad copy never stops the store opening. */
function clean(t: unknown): Thread | null {
  if (!valid(t)) return null;
  const x = t as Thread & Record<string, unknown>;
  const entries = x.entries.filter((e) => !!e && typeof e === "object" && ((e as { kind?: unknown }).kind === "user" ? typeof (e as { id?: unknown }).id === "string" : (e as { kind?: unknown }).kind === "turn" && typeof (e as { turn_id?: unknown }).turn_id === "string" && Array.isArray((e as { parts?: unknown }).parts)));
  const out = { ...x, entries } as Thread & Record<string, unknown>;
  if (!Array.isArray(x.artifacts)) out.artifacts = [];
  else out.artifacts = x.artifacts.filter((a) => !!a && typeof a === "object" && typeof (a as { id?: unknown }).id === "string");
  if (x.closed !== undefined && !Array.isArray(x.closed)) delete out.closed;
  return withoutWithheld(out);
}
/** The old key's text without what a tool was given and isn't kept; itself if there's none in it. */
function cleanLegacy(raw: string): string {
  const v = parse(raw) as { threads?: unknown[] } | null;
  if (!v || !Array.isArray(v.threads)) return raw;
  const threads = v.threads.map((t) => (valid(t) ? withoutWithheld(t) : t));
  return threads.some((t, i) => t !== v.threads![i]) ? JSON.stringify({ ...v, threads }) : raw;
}
const parse = (s: string | null | undefined): unknown => { if (!s) return null; try { return JSON.parse(s); } catch { return null; } };

// ---- the backends

/** IndexedDB: the records in "threads", the old key's backup in "meta". Rejects if it won't open in `ms`. */
export function openIdb(name = DB_NAME, ms = 4000): Promise<Backend> {
  return new Promise((res, rej) => {
    let done = false;
    const timer = setTimeout(() => { if (!done) { done = true; rej(new Error("IndexedDB didn't open")); } }, ms);
    let r: IDBOpenDBRequest;
    try { r = knocking(name, indexedDB.open(name, 1), ms); } catch (e) { clearTimeout(timer); return rej(e); }
    r.onupgradeneeded = () => {
      const db = r.result;
      if (!db.objectStoreNames.contains("threads")) db.createObjectStore("threads", { keyPath: "id" });
      if (!db.objectStoreNames.contains("meta")) db.createObjectStore("meta", { keyPath: "key" });
    };
    r.onsuccess = () => {
      const db = r.result;
      if (done) { db.close(); return; }
      done = true; clearTimeout(timer);
      // (another page upgrading the database: this connection closes, and the next use opens a new one)
      res(idbBackend(db, () => openRaw(name, ms)));
    };
    r.onerror = () => { if (!done) { done = true; clearTimeout(timer); rej(r.error ?? new Error("IndexedDB failed")); } };
  });
}

/** The database opened again (after a version change closed it). */
function openRaw(name: string, ms: number): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const timer = setTimeout(() => rej(new Error("IndexedDB didn't open")), ms);
    let r: IDBOpenDBRequest;
    try { r = knocking(name, indexedDB.open(name, 1), ms); } catch (e) { clearTimeout(timer); return rej(e); }
    // (a database deleted meanwhile is made again, as at the first open)
    r.onupgradeneeded = () => {
      const db = r.result;
      if (!db.objectStoreNames.contains("threads")) db.createObjectStore("threads", { keyPath: "id" });
      if (!db.objectStoreNames.contains("meta")) db.createObjectStore("meta", { keyPath: "key" });
    };
    r.onsuccess = () => { clearTimeout(timer); res(r.result); };
    r.onerror = () => { clearTimeout(timer); rej(r.error ?? new Error("IndexedDB failed")); };
  });
}

function idbBackend(first: IDBDatabase, reopen?: () => Promise<IDBDatabase>): Backend {
  const fail = (tx: IDBTransaction, rej: (e: unknown) => void) => { tx.onerror = () => rej(tx.error ?? new Error("write failed")); tx.onabort = () => rej(tx.error ?? new Error("write aborted")); };
  // (the connection: closed when another page asks for a version change, then opened again at the next use, so later
  //  writes don't all fail as if storage were full)
  let db: IDBDatabase | null = null, opening: Promise<IDBDatabase> | null = null;
  const use = (d: IDBDatabase) => { db = d; d.onversionchange = () => { d.close(); if (db === d) db = null; }; return d; };
  use(first);
  const conn = (): Promise<IDBDatabase> => db ? Promise.resolve(db) : (opening ??= (reopen ? reopen() : Promise.reject(new Error("IndexedDB closed"))).then(use).finally(() => { opening = null; }));
  const tx = async <R>(f: (d: IDBDatabase) => Promise<R>): Promise<R> => f(await conn());
  return {
    kind: "idb",
    all: () => tx((db) => new Promise((res, rej) => {
      const tx = db.transaction("threads", "readonly"), q = tx.objectStore("threads").getAll();
      fail(tx, rej);
      tx.oncomplete = () => res(q.result as Rec[]);
    })),
    get: (ids) => tx((db) => new Promise((res, rej) => {
      const out = new Map<string, Rec>();
      if (!ids.length) return res(out);
      const tx = db.transaction("threads", "readonly"), st = tx.objectStore("threads");
      fail(tx, rej);
      for (const id of ids) { const q = st.get(id); q.onsuccess = () => { if (q.result) out.set(id, q.result as Rec); }; }
      tx.oncomplete = () => res(out);
    })),
    meta: (key) => tx((db) => new Promise((res, rej) => {
      const tx = db.transaction("meta", "readonly"), q = tx.objectStore("meta").get(key);
      fail(tx, rej);
      tx.oncomplete = () => res((q.result as { value?: unknown } | undefined)?.value);
    })),
    update: (ids, fn) => tx((db) => new Promise((res, rej) => {
      const tx = db.transaction(["threads", "meta"], "readwrite"), st = tx.objectStore("threads");
      fail(tx, rej);
      tx.oncomplete = () => res();
      const cur = new Map<string, Rec>(), want = [...new Set(ids)];
      let left = want.length;
      const go = () => {
        let r: ReturnType<typeof fn>;
        try { r = fn(cur); } catch (e) { rej(e); try { tx.abort(); } catch {} return; }
        try {
          for (const p of r.put) st.put(p);
          for (const m of r.meta ?? []) tx.objectStore("meta").put({ key: m.key, value: m.value });
        } catch (e) { rej(e); try { tx.abort(); } catch {} }
      };
      if (!left) return go();
      for (const id of want) { const q = st.get(id); q.onsuccess = () => { if (q.result) cur.set(id, q.result as Rec); if (!--left) go(); }; }
    })),
  };
}

/** localStorage, one key per chat: where IndexedDB won't open (5 MB in all). */
export function localBackend(ls: KV): Backend {
  const read = (id: string) => { const v = parse(ls.getItem(LOCAL_PREFIX + id)) as Rec | null; return v && typeof v.id === "string" ? v : undefined; };
  return {
    kind: "local",
    meta: async (key) => parse(ls.getItem(META_PREFIX + key)) ?? undefined,
    all: async () => { const out: Rec[] = []; for (const k of localKeys(ls, LOCAL_PREFIX)) { const v = read(k.slice(LOCAL_PREFIX.length)); if (v) out.push(v); } return out; },
    get: async (ids) => { const out = new Map<string, Rec>(); for (const id of ids) { const v = read(id); if (v) out.set(id, v); } return out; },
    update: async (ids, fn) => {
      const cur = new Map<string, Rec>();
      for (const id of ids) { const v = read(id); if (v) cur.set(id, v); }
      const { put, meta } = fn(cur);
      // (all or nothing: a key refused puts back the ones written before it. Of the meta records, only a tab's mark:
      //  the old key's backup would take the room the chats need)
      const before: [string, string | null][] = [];
      try {
        for (const p of put) { const k = LOCAL_PREFIX + p.id; before.push([k, ls.getItem(k)]); ls.setItem(k, JSON.stringify(p)); }
        for (const m of meta ?? []) if (m.key.startsWith("tab:")) { const k = META_PREFIX + m.key; before.push([k, ls.getItem(k)]); ls.setItem(k, JSON.stringify(m.value)); }
      } catch (e) {
        for (const [k, v] of before.reverse()) { try { if (v === null) ls.removeItem(k); else ls.setItem(k, v); } catch {} }
        throw e;
      }
    },
  };
}

/** In memory (the unit tests): shared by the "tabs" given it, as IndexedDB is; `limit`, a size past which a write fails. */
export function memoryBackend(opts: { limit?: number } = {}): Backend & { recs: Map<string, Rec>; meta: ((key: string) => Promise<unknown>) & { map: Map<string, unknown> } } {
  const recs = new Map<string, Rec>(), meta = new Map<string, unknown>();
  const size = () => [...recs.values()].reduce((n, r) => n + (r.json?.length ?? 0), 0);
  return {
    kind: "memory", recs,
    meta: Object.assign(async (key: string) => meta.get(key), { map: meta }),
    all: async () => [...recs.values()].map((r) => ({ ...r })),
    get: async (ids) => new Map(ids.filter((id) => recs.has(id)).map((id) => [id, { ...recs.get(id)! }])),
    update: async (ids, fn) => {
      await Promise.resolve();
      const cur = new Map(ids.filter((id) => recs.has(id)).map((id) => [id, { ...recs.get(id)! }]));
      const r = fn(cur), was = new Map(recs);
      for (const p of r.put) recs.set(p.id, { ...p });
      if (opts.limit !== undefined && size() > opts.limit) { recs.clear(); for (const [k, v] of was) recs.set(k, v); const e = new Error("quota"); e.name = "QuotaExceededError"; throw e; }
      for (const m of r.meta ?? []) meta.set(m.key, m.value);
    },
  };
}

function localKeys(ls: KV, prefix: string): string[] {
  const out: string[] = [];
  try { for (let i = 0; i < ls.length; i++) { const k = ls.key(i); if (k?.startsWith(prefix)) out.push(k); } } catch {}
  return out;
}

/** The page's channel to its other tabs, or null where there's none. `early`: one the page opened before this, and what it
 *  heard so far, which the listener gets first (nothing said between the early read and this is missed). */
export function broadcastChannel(name = CHANNEL_NAME, early?: { channel: Pick<BroadcastChannel, "postMessage" | "onmessage">; heard: unknown[] }): Channel | null {
  if (!early && typeof BroadcastChannel === "undefined") return null;
  const c = early?.channel ?? new BroadcastChannel(name);
  return { post: (m) => { try { c.postMessage(m); } catch {} }, listen: (f) => { c.onmessage = (e: MessageEvent) => f(e.data); for (const m of early?.heard.splice(0) ?? []) f(m); } };
}

/** A tab's journal: what it hadn't written when it went away (`seq`: its write that would have; `rev`: each chat's record
 *  as that tab last read or wrote it). An item's `thread` is the whole chat, or (`delta`) only what changed in it (Delta);
 *  `times`, the pieces that tab changed, each with when: what else its copy has is as old as its record, and says nothing
 *  (none: from a page that kept no times); `arts`, the artifacts its record had, if they changed (piecesOf). */
type Journal = { at: number; tab: string; seq: number; items: { born: number; rev: number; base?: Partial<Thread>; times?: Record<string, number>; arts?: Record<string, string>; delta?: true; thread: Thread | Delta }[]; deleted: { id: string; at: number }[] };
/** A chat's own fields, without its entries and tabs (a journal's base for them: the merge's three ways, small). */
const fieldsOf = (t: Thread): Partial<Thread> => { const { entries: _e, artifacts: _a, ...rest } = t; return rest; };

type Entry = UserEntry | Turn;
/** The old key's copy's artifacts (`t`, a classic page's save) against this page's copy (`had`): every artifact of
 *  both; of one both have, the old key's, unless this page's is from a later turn (a stale classic tab saves an
 *  artifact as an earlier turn left it: `report` as print(1), after a later turn made it print(2)). */
function legacyArtifacts(t: Thread, had: Thread): Thread["artifacts"] {
  const pos = new Map<string, number>();
  had.entries.forEach((e, i) => { if (e.kind === "turn") pos.set(e.turn_id, i); });
  t.entries.forEach((e, i) => { if (e.kind === "turn" && !pos.has(e.turn_id)) pos.set(e.turn_id, had.entries.length + i); });
  const at = (id: string) => (id ? pos.get(id) ?? -1 : -1);
  return mergeSeq(t.artifacts ?? [], had.artifacts ?? [], (a) => a.id, (old, here) => (at(here.turn_id) > at(old.turn_id) ? here : old));
}
/** A chat as changed since the record this tab last read or wrote (its journal's copy): its own fields; the keys of all
 *  its entries, in order; only the entries that changed or are new (of a turn, only the tool calls that changed, with
 *  `toolsDelta`); its tabs only if they changed. The rest is the record's, put back at load (fromDelta): a chat with a
 *  large tool output, a note added just before the page left, fits in localStorage (its whole copy wouldn't). */
type Delta = Omit<Thread, "entries" | "artifacts"> & { entries: (Entry & { toolsDelta?: true })[]; order: string[]; artifacts?: Thread["artifacts"] };
const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);
function deltaOf(t: Thread, base: Thread, arts: boolean): Delta {
  const by = new Map(base.entries.map((e) => [entryKey(e), e]));
  const entries: Delta["entries"] = [];
  for (const e of t.entries) {
    const b = by.get(entryKey(e));
    if (!b) { entries.push(e); continue; }
    if (same(e, b)) continue;
    if (e.kind === "turn" && b.kind === "turn") {
      // (own keys only, an id like "__proto__" an ordinary one: fromEntries)
      const bt = (b.tools ?? {}) as Record<string, unknown>;
      const tools = Object.fromEntries(Object.entries(e.tools ?? {}).filter(([k, v]) => !(Object.hasOwn(bt, k) && same(v, bt[k]))));
      entries.push({ ...e, tools: tools as Turn["tools"], toolsDelta: true });
    } else entries.push(e);
  }
  const { entries: _e, artifacts, ...rest } = t;
  return { ...rest, entries, order: t.entries.map(entryKey), ...(arts ? { artifacts } : {}) };
}
/** A journal's Delta made a whole chat again, from `had` (the record as stored now, which has every entry the delta
 *  left out, as far on or further). Anything else as it is. */
function fromDelta(d: unknown, had: Thread | undefined): unknown {
  const x = d as Delta | null;
  if (!x || typeof x !== "object" || !Array.isArray(x.entries) || !Array.isArray(x.order)) return d;
  const { order, ...rest } = x;
  // (its record gone (site data partly cleared): whole only if it holds every entry, whole, and its tabs; else
  //  nothing, never a partial chat)
  if (!had && !(Array.isArray(x.artifacts) && !x.entries.some((e) => !e || (e as { toolsDelta?: true }).toolsDelta) && order.every((k) => x.entries.some((e) => entryKey(e) === k)))) return null;
  const hadBy = new Map((had?.entries ?? []).map((e) => [entryKey(e), e]));
  const mine = new Map<string, Entry>();
  for (const e0 of x.entries) {
    if (!e0 || typeof e0 !== "object") continue;
    let e: Entry = e0;
    if (e0.kind === "turn" && e0.toolsDelta) {
      const { toolsDelta: _t, ...t } = e0;
      const h = hadBy.get("t:" + t.turn_id);
      const tools = [...Object.entries(h?.kind === "turn" && h.tools && typeof h.tools === "object" ? h.tools : {}), ...Object.entries(t.tools && typeof t.tools === "object" ? t.tools : {})];
      e = { ...t, tools: Object.fromEntries(tools) as Turn["tools"] };
    }
    mine.set(entryKey(e), e);
  }
  const entries: Entry[] = [], keys = new Set<string>();
  for (const k of order) { if (typeof k !== "string" || keys.has(k)) continue; const e = mine.get(k) ?? hadBy.get(k); if (e) { entries.push(e); keys.add(k); } }
  for (const [k, e] of mine) if (!keys.has(k)) entries.push(e);
  return { ...rest, entries, artifacts: Array.isArray(x.artifacts) ? x.artifacts : had?.artifacts ?? [] };
}

// ---- when each piece of a chat changed: of one that two copies changed, the later change is kept

/** JSON as itself, or a long one as its length and a hash of it: enough to tell whether it changed. */
const brief = (j: string): string => {
  if (j.length <= 100) return j;
  return `${j.length}:${hash(j)}`;
};
const hash = (j: string): string => {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < j.length; i++) { const c = j.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
  return `${(a >>> 0).toString(36)}:${(b >>> 0).toString(36)}`;
};
/** The pieces of a chat that a merge takes from one copy or the other as a whole: its own fields (its title, its pin),
 *  each artifact ("a:" and its id), each closed tab ("c:"), and in the Turns view its view ("r:v"), each star ("r:s:") and
 *  each unread mark ("r:u:"). An open model's working folder is one piece (GROUP): its name and the clear it was
 *  named at; the folders before it (omOld) and the files opened again (omBack) are put together by the merge, whichever is later.
 *  A clone's summary is no piece of its model's: its going, as the context is cleared, is no change of model. */
const GROUP = "omFolder";
function eachPiece(t: Partial<Thread>, f: (k: string, v: unknown) => void) {
  const x = t as Record<string, unknown>, r = t.reader as Record<string, unknown> | null | undefined;
  for (const k in x) if (!OWN.has(k) && !FOLDER.includes(k) && x[k] !== undefined) f(k, k === "openModel" && x[k] ? { ...(x[k] as object), preamble: undefined } : x[k]);
  if (FOLDER.some((k) => (x[k] ?? null) !== null)) f(GROUP, FOLDER.map((k) => x[k] ?? null));
  for (const a of t.artifacts ?? []) f("a:" + a.id, a);
  for (const id of idsIn(t.closed)) f("c:" + id, true);
  if (!r || typeof r !== "object") return;
  if (r.v !== undefined) f("r:v", r.v);
  for (const l of ["s", "u"]) for (const id of idsIn(r[l])) f(`r:${l}:${id}`, true);
}
const idsIn = (l: unknown): string[] => (Array.isArray(l) ? l.filter((x): x is string => typeof x === "string") : []);
/** An artifact's piece, kept with its object for as long as its values are the same ones: a chat with megabytes of them is
 *  saved every second while a reply streams. (One with a value that isn't plain, which may change inside: made anew.) */
const artPieces = new WeakMap<object, { of: [string, unknown][]; v: string }>();
function artOf(a: object): string {
  const of = Object.entries(a), was = artPieces.get(a);
  if (was && was.of.length === of.length && of.every(([k, v], i) => was.of[i][0] === k && was.of[i][1] === v)) return was.v;
  const v = brief(JSON.stringify(a));
  if (of.every(([, x]) => x === null || typeof x !== "object")) artPieces.set(a, { of, v });
  return v;
}
function piecesOf(t: Partial<Thread>): Map<string, string> {
  const m = new Map<string, string>();
  eachPiece(t, (k, v) => m.set(k, k.startsWith("a:") ? artOf(v as object) : brief(JSON.stringify(v))));
  return m;
}
/** What a chat has in each piece, as cheaply told from what it had as can be: a plain value itself, another its JSON, an
 *  artifact its values (looked through at every save, tens in a second while a reply streams: no text is gone through). */
type Look = Map<string, unknown>;
const looked = (k: string, v: unknown) => (k.startsWith("a:") ? { ...(v as object) } : v !== null && typeof v === "object" ? JSON.stringify(v) : v);
function sameLook(k: string, was: unknown, v: unknown): boolean {
  if (!k.startsWith("a:")) return was === looked(k, v);
  const a = was as Record<string, unknown> | undefined, b = v as Record<string, unknown>;
  if (!a) return false;
  for (const x in b) if (a[x] !== b[x]) return false;
  for (const x in a) if (!(x in b)) return false;
  return true;
}
const timesOf = (r: Rec): Times => (r.times && r.times.at === r.at ? r.times : { all: r.at, by: {} });
/** Times from a journal, whatever is in it. */
const timesIn = (t: { all?: unknown; by?: unknown }): Times => ({ all: typeof t.all === "number" ? t.all : 0, by: Object.fromEntries(Object.entries(t.by && typeof t.by === "object" ? t.by : {}).filter((x): x is [string, number] => typeof x[1] === "number")) });
/** When piece `k` is said, itself, to have changed: undefined if it isn't. */
const saidOf = (t: Times, k: string): number | undefined => {
  const of = (x: string | null) => { const v = x !== null && Object.hasOwn(t.by, x) ? t.by[x] : undefined; return typeof v === "number" ? v : undefined; };
  return of(k) ?? of(goneKey(k));
};
/** A tab that's gone (an artifact, a closed tab) keeps only the time it went, by a hash of its name: the name, a file's
 *  path, goes with it (a computer's files go from this browser as the person signs out). */
const goneKey = (k: string): string | null => (/^[ac]:/.test(k) ? `x:${hash(k)}` : null);
/** Times as they are kept with a chat of these pieces. */
function keptBy(by: Record<string, number>, pieces: { has(k: string): boolean }): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [k, at] of Object.entries(by)) { const g = pieces.has(k) ? null : goneKey(k); out[g ?? k] = g && Object.hasOwn(out, g) ? Math.max(out[g], at) : g && Object.hasOwn(by, g) ? Math.max(by[g], at) : at; }
  for (const k of Object.keys(out)) { const g = goneKey(k); if (g) delete out[g]; }
  return out;
}
const timeOf = (t: Times, k: string): number => saidOf(t, k) ?? t.all;
/** mergeThread, of each piece both copies changed the later change, and of one that only one copy changed that change.
 *  `mt`: the pieces mine changed, with their times; any other is theirs, whatever mine has of it (`told` false, a copy that
 *  doesn't say: those that differ from the base, at `mt.all`). `tt`: when theirs changed; a piece with no time of its own
 *  there is unchanged if it is the base's. As the times are in the order the changes were made (stamp()), it is the same in
 *  whatever order copies are merged, and however often; of two changes with one time (that order wasn't known), the greater
 *  by its text. The two copies are given to mergeThread already agreed on every such piece; the working folder's fields stay
 *  each copy's, and it takes them from one, told which was named last. Also: when each piece of the merge changed (`by`),
 *  and which of them mine has the last word on (`mine`). */
function byTime(base: Thread | undefined, mine: Thread, theirs: Thread, mt: Times, tt: Times, told = true): { thread: Thread; by: Record<string, number>; mine: Set<string> } {
  const by = { ...tt.by }, last = new Set<string>();
  // (a copy with neither a base nor any time of its own: nothing to tell by)
  if (!base && !told) return { thread: mergeThread(base, mine, theirs, true), by, mine: last };
  const B = base ? piecesOf(base) : new Map<string, string>(), M = piecesOf(mine), T = piecesOf(theirs), to = new Map<string, "mine" | "theirs">();
  const art = (t: Thread, k: string) => (k.startsWith("a:") ? t.artifacts?.find((a) => a.id === k.slice(2)) : undefined), wrote = writtenLast([...mine.entries, ...theirs.entries]);
  const other = (k: string) => saidOf(tt, k) ?? (T.get(k) === B.get(k) ? -Infinity : tt.all);
  for (const k of new Set([...B.keys(), ...M.keys(), ...T.keys(), ...Object.keys(mt.by)])) {
    const m = M.get(k), t = T.get(k), said = saidOf(mt, k);
    if (said === undefined && told) { if (m !== t) to.set(k, "theirs"); continue; }
    // (without the base's artifacts (an older page's journal), theirs of each both have)
    if (said === undefined && (m === B.get(k) || (base && !base.artifacts && k.startsWith("a:")))) continue;
    // (an artifact an agent wrote in both: the one it wrote last; with the later time, as what comes next is later than both)
    const at = said ?? mt.all, o = other(k), w = m === t ? 0 : wrote(art(mine, k), art(theirs, k));
    const wins = w ? w > 0 : at > o || (at === o && (m ?? "") > (t ?? ""));
    if (m !== t) to.set(k, wins ? "mine" : "theirs");
    if (wins) last.add(k);
    if (wins || w) by[k] = Math.max(at, w ? o : at);
  }
  const out = agreed(base, mine, theirs, to), g = to.get(GROUP);
  const thread = mergeThread(out.base, out.mine, out.theirs, !told, g);
  // (the folder named at the later clear is kept, named last or not)
  if (g) {
    const own = piecesOf(folderOf(thread)).get(GROUP) === M.get(GROUP), said = saidOf(mt, GROUP) ?? (told ? undefined : mt.all);
    if (own && said !== undefined) { last.add(GROUP); by[GROUP] = said; }
    else { last.delete(GROUP); const t = saidOf(tt, GROUP); if (t === undefined) delete by[GROUP]; else by[GROUP] = t; }
  }
  return { thread, by, mine: last };
}
const folderOf = (t: Thread) => Object.fromEntries(FOLDER.map((k) => [k, (t as unknown as Record<string, unknown>)[k]])) as Partial<Thread>;
/** Copies of a merge's three, mine and theirs the same in each piece decided (`to`: whose it is), so the merge has it so. */
function agreed(base: Thread | undefined, mine: Thread, theirs: Thread, to: Map<string, "mine" | "theirs">): { base: Thread | undefined; mine: Thread; theirs: Thread } {
  type R = Record<string, unknown>;
  const out = { base: base && ({ ...base } as unknown as R), mine: { ...mine } as unknown as R, theirs: { ...theirs } as unknown as R };
  const put = (o: R, k: string, v: unknown) => { if (v === undefined) delete o[k]; else o[k] = v; };
  // (of a list: an item in the winning copy alone isn't in the base, so it's new there, and one the losing copy alone has
  //  goes from it)
  const list = <T>(p: string, key: (x: T) => string, get: (o: R) => T[] | undefined, set: (o: R, l: T[]) => void) => {
    if (![...to.keys()].some((k) => k.startsWith(p))) return;
    const of = (o: R | undefined) => (o && get(o)) || [], m = of(out.mine), t = of(out.theirs), side = (x: T) => to.get(p + key(x));
    const settled = (l: T[], from: T[], who: "mine" | "theirs") => { const has = new Map(from.map((x) => [key(x), x])); return l.flatMap((x) => (side(x) !== who ? [x] : has.has(key(x)) ? [has.get(key(x))!] : [])); };
    set(out.mine, settled(m, t, "theirs"));
    set(out.theirs, settled(t, m, "mine"));
    if (out.base && get(out.base)) set(out.base, of(out.base).filter((x) => !side(x)));
  };
  for (const [k, who] of to) if (k !== GROUP && !/^(a|c|r):/.test(k)) { const v = (out[who] as R)[k]; put(out.mine, k, v); put(out.theirs, k, v); }
  list<Thread["artifacts"][number]>("a:", (a) => a.id, (o) => o.artifacts as Thread["artifacts"], (o, l) => { o.artifacts = l; });
  list<string>("c:", (x) => x, (o) => o.closed as string[], (o, l) => { o.closed = l; });
  const reader = (o: R) => (o.reader ?? {}) as R;
  if (to.has("r:v")) { const v = reader(out[to.get("r:v")!]).v; for (const o of [out.mine, out.theirs]) { const r = { ...reader(o) }; put(r, "v", v); o.reader = r; } }
  for (const l of ["s", "u"]) list<string>(`r:${l}:`, (x) => x, (o) => reader(o)[l] as string[], (o, v) => { o.reader = { ...reader(o), [l]: v }; });
  return out as unknown as ReturnType<typeof agreed>;
}

// ---- the store

export class ChatStore {
  /** the chats as kept, for the session's load(), or null: none */
  loaded: Saved | null = null;
  private state: Saved | null = null;
  /** each chat as this tab last read or wrote it (its record's rev, json and times) */
  private readonly base = new Map<string, { rev: number; json: string; times: Times; pieces?: Map<string, string> }>();
  /** when this tab changed each piece of a chat (at its save, note()), until that is stored: one changed back too */
  private readonly notes = new Map<string, Map<string, { at: number }>>();
  /** what each chat had in each piece at the last save, or as last merged */
  private readonly looks = new Map<string, Look>();
  /** the chats being written now, as they were as that write began */
  private flying: Map<string, string> | null = null;
  /** when this tab's copy of each chat began (loaded, made, or taken from another tab): a tombstone after it wins */
  private readonly born = new Map<string, number>();
  /** the chats in this tab's memory at its last write: one gone since was deleted here */
  private present = new Set<string>();
  /** tombstones seen, by id: their time */
  private readonly dead = new Map<string, number>();
  /** …and their records' revs, where they have one: which came after which, whatever the clock said */
  private readonly deadRev = new Map<string, number>();
  /** the chats left out for that: only said, until the person takes them */
  readonly held = new Set<string>();
  private doubtful(r: Rec): boolean { const d = !r.own && r.deleted === undefined && !!this.env.doubt?.(r.at); if (d) this.held.add(r.id); return d; }
  /** They are the person's, who says so. */
  async takeHeld(): Promise<void> {
    const ids = [...this.held];
    await this.env.backend.update(ids, (cur) => ({ put: [...cur.values()].map((r) => ({ ...r, rev: r.rev + 1, own: true })) }));
    this.held.clear();
    for (const id of ids) this.remote.add(id);
    this.env.channel?.post({ chats: ids, from: this.tab });
    await this.takeRemote();
  }
  /** Chats that have been put in another store go from this one, unless they changed since they were looked at (`at`). */
  async went(at: Map<string, number>): Promise<string[]> {
    const gone: string[] = [], now = this.stamp();
    await this.env.backend.update([...at.keys()], (cur) => { gone.length = 0; const put: Rec[] = []; for (const r of cur.values()) if (r.at === at.get(r.id) && r.deleted === undefined) { gone.push(r.id); put.push({ id: r.id, rev: r.rev + 1, at: now, deleted: now, own: true }); } return { put }; });
    for (const id of gone) this.remote.add(id);
    this.env.channel?.post({ chats: gone, from: this.tab });
    await this.takeRemote();
    return gone;
  }
  /** Chats of the same account from another store of it (`recs`, as they are there): those not here, and what's newer in
   *  one that is. One deleted here stays deleted. */
  async join(recs: Rec[]): Promise<void> {
    const p = this.queue.then(() => {
      const changed: string[] = [], dead = new Set(recs.filter((r) => r.deleted !== undefined).map((r) => r.id));
      if (this.over || !this.state) return;
      for (const r of recs) {
        const t = clean(parse(r.json));
        if (!t || dead.has(r.id) || this.dead.has(r.id)) continue;
        if (!this.state.threads.some((x) => x.id === r.id) && this.present.has(r.id)) continue;
        try { this.absorb(r.id, undefined, t, timesOf(r), false, r.at); changed.push(r.id); } catch {}
      }
      if (changed.length) this.env.changed?.(changed, []);
    });
    this.queue = p.catch(() => {});
    await p;
    await this.flush();
  }
  /** Whether it was deleted, as far as is known here. */
  wasDeleted(id: string): boolean { return this.dead.has(id); }
  private died(r: Rec) { this.dead.set(r.id, r.deleted!); this.deadRev.set(r.id, r.rev); }
  /** copies from elsewhere merged at load (the old key, journals, records left in localStorage): removed once written */
  private extras: { legacy: string | null; keys: string[]; raws: Map<string, string | null> } = { legacy: null, keys: [], raws: new Map() };
  /** the old key as this store last merged it and wrote what came of it (meta "classic-seen"): what the classic page
   *  changed since (a rename, a closed tab, a deleted chat) is told apart from what it never had */
  private legacySeen: string | null = null;
  private waitSince = 0;
  private queue: Promise<unknown> = Promise.resolve();
  private timer: ReturnType<typeof setTimeout> | 0 = 0;
  private remoteTimer: ReturnType<typeof setTimeout> | 0 = 0;
  private readonly remote = new Set<string>();
  private readonly tab: string;
  private journaled = false;
  /** this tab's journal's number: its write that follows marks it done (meta "tab:<id>"), so a journal whose write
   *  finished isn't merged again over what other tabs wrote since */
  private seq = 0;
  private indexWritten = "";
  /** writes that failed since the last that worked */
  failures = 0;

  /** the page went into the back/forward cache (cached()): when; its journal as written, if it needed one; whether it had
   *  anything waiting; the chats it had (`state` then has a copy of the ones waiting alone) */
  private over: { at: number; raw: string | null; waited: boolean; ids: Set<string> } | null = null;

  /** the latest time of a change this tab knows of */
  private last = 0;
  private knows(...ts: Times[]) { for (const t of ts) for (const at of [t.all, ...Object.values(t.by)]) if (at > this.last && Number.isSafeInteger(at)) this.last = at; }
  private lastSaid(): number { try { const v = Number(this.env.local?.getItem(CLOCK_KEY)); return Number.isSafeInteger(v) ? v : 0; } catch { return 0; } }
  private say() { try { this.env.local?.setItem(CLOCK_KEY, String(this.last)); } catch {} }
  /** The time of a change made now: the computer's, but later than that of every change made before it in any tab of this
   *  browser (its times are kept in localStorage as they are given), and of every one this tab has read. So a clock set
   *  back makes no change older than one made before it: till the clock is past those again, each is a millisecond later
   *  than the last. (Where localStorage takes nothing: later than those this tab knows of.) */
  private stamp(): number {
    this.last = Math.max(this.now(), this.last + 1, this.lastSaid() + 1);
    this.say();
    return this.last;
  }

  private constructor(private readonly env: StoreEnv) {
    this.tab = env.tab ?? Math.random().toString(36).slice(2, 10);
  }
  private now() { return (this.env.now ?? Date.now)(); }
  /** The page's own callbacks (the store opens before the page has them). */
  handlers(h: Pick<StoreEnv, "hidden" | "changed" | "failed">) { Object.assign(this.env, h); }
  get kind() { return this.env.backend.kind; }

  /** The store at once, from records read already, if nothing else must be read first (no journal, whose tab's mark
   *  is in the database): else null. */
  static openNow(env: StoreEnv, recs: Rec[]): ChatStore | null {
    if (env.local && localKeys(env.local, JOURNAL_PREFIX).length) return null;
    // (the old key kept for the classic page: its last merged copy is in the database, read first)
    if (env.keepLegacy && env.local && (() => { try { return env.local!.getItem(LEGACY_KEY) !== null; } catch { return false; } })()) return null;
    const s = new ChatStore(env);
    s.loadFrom(recs, new Map(), env.readAt ?? s.now());
    env.channel?.listen((m) => s.heard(m));
    return s;
  }

  static async open(env: StoreEnv): Promise<ChatStore> {
    const s = new ChatStore(env);
    // (heard from the start: what another tab writes while the chats are read is taken once they are attached)
    env.channel?.listen((m) => s.heard(m));
    await s.load();
    return s;
  }

  private async load() {
    const early = this.env.initial;
    let recs: Rec[] = early ?? [], at = (early && this.env.readAt) || this.now();
    if (!early) try { recs = await this.env.backend.all(); } catch {}
    delete this.env.initial;
    // (each journal's tab: whether its write finished after all)
    const done = new Map<string, unknown>();
    if (this.env.keepLegacy) { const v = await this.env.backend.meta("classic-seen").catch(() => undefined); if (typeof v === "string") this.legacySeen = v; }
    if (this.env.local) for (const k of localKeys(this.env.local, JOURNAL_PREFIX)) {
      const j = parse(this.env.local.getItem(k)) as Journal | null;
      if (j && typeof j.tab === "string") done.set(j.tab, await this.env.backend.meta("tab:" + j.tab).catch(() => undefined));
    }
    // (a tab that left: its write, marked done, may have come after the early read, and it was gone before it could say so)
    if (early && done.size) { const again = this.now(); try { recs = await this.env.backend.all(); at = again; } catch {} }
    this.loadFrom(recs, done, at);
  }

  /** The chats from the records, read at `now`, and the copies from elsewhere merged in (`done`: each journal's tab's mark). */
  private loadFrom(recs: Rec[], done: Map<string, unknown>, now: number) {
    const { local } = this.env;
    const threads = new Map<string, Thread>();
    for (const r of recs) {
      if (r.deleted !== undefined) { this.died(r); continue; }
      if (this.doubtful(r)) continue;
      const t = parse(r.json);
      if (!valid(t)) continue;
      threads.set(r.id, t);
      this.base.set(r.id, { rev: r.rev, json: r.json!, times: timesOf(r) });
      this.born.set(r.id, now);
    }
    const revs = new Map(recs.map((r) => [r.id, r.rev])), stored = new Map(threads); // (as read: what each journal's changes are over, whatever another journal brought in before it)
    const times = new Map(recs.map((r) => { const t = timesOf(r); this.knows(t); return [r.id, { all: t.all, by: { ...t.by } }]; }));
    // (a copy from elsewhere: merged into the stored one, unless a tombstone after `born` says it was deleted. Where
    //  the two differ and can't be ranked, the stored one's; but a journal's copy of a chat no other tab wrote since
    //  (`rev`, the record it began from): its changes over that record, which is its base)
    const take = (raw: unknown, born: number, rev?: number, fields?: Partial<Thread>, seen?: Thread, mt?: Times, arts?: Record<string, string>, told = true) => {
      const t = clean(raw);
      if (!t) return;
      const d = this.dead.get(t.id);
      // (one that was stored is older than any tombstone)
      if (d !== undefined && (d >= born || (rev ?? 0) > 0)) return;
      const had = threads.get(t.id);
      // (its base: the stored copy, if no other tab wrote since (as stored: not with an earlier journal's changes, which
      //  this one lacks and would undo); else the journal's tab's own copy's fields as it had them, so what it changed (a
      //  rename just before it left) is kept, and what it didn't is the stored copy's)
      // (the old key's copy: against the copy of it last merged, so the classic page's changes since win, and what it
      //  never changed doesn't undo this page's)
      // (its artifacts then: this copy's or the stored one's where that is what it had, else only that it had one)
      const had1 = (id: string, v: string) => [t, had].map((x) => x?.artifacts?.find((a) => a.id === id)).find((a) => a && artOf(a) === v) ?? ({ id } as Thread["artifacts"][number]);
      const base = seen ?? (rev !== undefined && revs.get(t.id) === rev ? stored.get(t.id) : fields ? ({ ...fields, entries: [], artifacts: arts && Object.entries(arts).map(([id, v]) => had1(id, v)) } as unknown as Thread) : undefined);
      // (the old key's copy never takes an artifact away, nor back to an earlier turn's content: a stale classic tab's
      //  save lacks the ones made since, and has older copies of the ones updated since)
      // (a journal's: of a piece changed in both, the later change)
      const tt = times.get(t.id) ?? { all: 0, by: {} };
      let out = t, by = tt.by, last: Iterable<string> = Object.keys(mt?.by ?? {});
      try {
        if (had && !seen && mt) ({ thread: out, by, mine: last } = byTime(base, t, had, mt, tt, told));
        else if (!had && mt) by = { ...mt.by };
        else if (had) out = mergeThread(base, seen ? { ...t, artifacts: legacyArtifacts(t, had) } : t, had, true);
      } catch { return; }
      threads.set(t.id, out);
      // (and when: for the next journal, and for the record this is written in)
      if (mt) {
        times.set(t.id, { all: tt.all, by });
        for (const k of last) this.notesOf(t.id).set(k, { at: by[k] });
      }
      if (!this.born.has(t.id)) this.born.set(t.id, Math.max(born, d === undefined ? 0 : d + 1));
    };
    type Legacy = { threads?: unknown[]; current?: unknown };
    let legacy: Legacy | null = null;
    if (local) {
      // (the old single key: a page before this one wrote it, maybe one still open)
      const raw = (() => { try { return local.getItem(LEGACY_KEY); } catch { return null; } })();
      const v = parse(raw) as Legacy | null;
      if (raw !== null) this.extras.legacy = raw;
      if (v && Array.isArray(v.threads)) {
        legacy = v;
        // (a chat missing from the old key is never taken as deleted: the classic page saves it last-writer-wins, so a
        //  classic tab loaded before a chat was made writes it without that chat. Its deletions aren't carried over)
        const seen = this.seenThreads();
        for (const t of v.threads) take(t, 0, undefined, undefined, seen?.get((t as Thread | null)?.id ?? ""));
      }
      // (records kept in localStorage while IndexedDB wouldn't open: before the journals, whose changes may be over
      //  them (a journal's delta is made whole from its chat's record, wherever that is))
      if (this.env.backend.kind !== "local") for (const k of localKeys(local, LOCAL_PREFIX)) {
        const rraw = local.getItem(k), r = parse(rraw) as Rec | null;
        this.extras.keys.push(k); this.extras.raws.set(k, rraw);
        if (!r || typeof r.id !== "string") continue;
        if (r.deleted !== undefined) { if ((this.dead.get(r.id) ?? -1) < r.deleted) { this.dead.set(r.id, r.deleted); threads.delete(r.id); this.present.add(r.id); } continue; }
        take(parse(r.json), 0);
      }
      // (journals: tabs that went away with a write still waiting)
      for (const k of localKeys(local, JOURNAL_PREFIX)) {
        const jraw = local.getItem(k), j = parse(jraw) as Journal | null;
        // (removed once what it holds is written: unless a change in it can't be made whole here (below))
        let keep = false;
        const done1 = () => { if (!keep) { this.extras.keys.push(k); this.extras.raws.set(k, jraw); } };
        if (!j || !Array.isArray(j.items)) { done1(); continue; }
        // (its write finished after all: nothing in it that isn't stored)
        const mark = done.get(j.tab);
        if (typeof mark === "number" && mark >= j.seq) { done1(); continue; }
        for (const d of Array.isArray(j.deleted) ? j.deleted : []) {
          if (typeof d?.id !== "string" || typeof d.at !== "number") continue;
          if ((this.dead.get(d.id) ?? -1) < d.at) this.dead.set(d.id, d.at);
          threads.delete(d.id);
          // (a tombstone not written yet: written with the next write)
          this.present.add(d.id);
        }
        // (an item of only what changed: made whole from the stored copy first. One whose chat's record this page
        //  can't read (it's in the other backend: written with IndexedDB, opened now on the localStorage fallback, or
        //  site data partly cleared) is left out, never restored partial, and its journal is kept: removed only by a
        //  page that reads that record and writes what the journal adds to it)
        for (const it of j.items) {
          let raw: unknown = it?.thread;
          if (it?.delta) {
            const id = (it.thread as { id?: unknown } | null)?.id;
            // (as stored: with an earlier journal's changes in it, those would pass for this tab's own)
            raw = fromDelta(it.thread, typeof id === "string" ? stored.get(id) ?? threads.get(id) : undefined);
            if (raw === null) { if (typeof id === "string" && !this.dead.has(id)) keep = true; continue; }
          }
          const told = !!it?.times && typeof it.times === "object", mt = timesIn({ all: typeof j.at === "number" ? j.at : now, by: told ? it.times : {} });
          this.knows({ all: 0, by: mt.by });
          take(raw, typeof it?.born === "number" ? it.born : 0, typeof it?.rev === "number" ? it.rev : -1, it?.base && typeof it.base === "object" ? it.base : undefined, undefined, mt, it?.arts && typeof it.arts === "object" ? it.arts : undefined, told);
        }
        done1();
      }
    }
    // (the clock's record made now: with storage full later, it can still be written over)
    if (this.lastSaid() < this.last) this.say();
    const index = this.readIndex();
    const order = [...(index?.threads.map((x) => x.id) ?? []), ...((legacy?.threads ?? []) as Thread[]).map((t) => t?.id), ...threads.keys()];
    const list: Thread[] = [], seen = new Set<string>();
    for (const id of order) { const t = typeof id === "string" ? threads.get(id) : undefined; if (t && !seen.has(id)) { seen.add(id); list.push(t); } }
    for (const t of list) this.present.add(t.id);
    const mine = (() => { try { return this.env.session?.getItem(CURRENT_KEY) ?? null; } catch { return null; } })();
    const current = [mine, index?.current, legacy?.current].find((c) => typeof c === "string" && threads.has(c)) as string | undefined;
    this.loaded = list.length ? { threads: list, current: current ?? list[list.length - 1].id } : null;
  }

  /** The old key's chats as last merged (see legacySeen), by id, or null. */
  private seenThreads(): Map<string, Thread> | null {
    const v = parse(this.legacySeen) as { threads?: unknown[] } | null;
    if (!v || !Array.isArray(v.threads)) return null;
    const m = new Map<string, Thread>();
    for (const t of v.threads) { const c = clean(t); if (c) m.set(c.id, c); }
    return m;
  }

  private readIndex(): { threads: { id: string; title: string; pinned?: boolean }[]; current?: string } | null {
    const v = parse((() => { try { return this.env.local?.getItem(INDEX_KEY); } catch { return null; } })()) as { threads?: unknown; current?: unknown } | null;
    if (!v || !Array.isArray(v.threads)) return null;
    return { threads: v.threads.filter((x): x is { id: string; title: string; pinned?: boolean } => !!x && typeof (x as { id?: unknown }).id === "string"), current: typeof v.current === "string" ? v.current : undefined };
  }

  /** The chats the session keeps (its state, the object it changes): written from now on as they change. Copies taken
   *  from elsewhere at load are written now. */
  attach(state: Saved) {
    this.state = state;
    // (one that is only in a journal too: a change to it here is later than what the journal says)
    for (const t of state.threads) if (!this.looks.has(t.id)) this.look(t);
    if (this.remote.size) void this.takeRemote();
    if (this.extras.legacy !== null || this.extras.keys.length || [...this.present].some((id) => !state.threads.some((t) => t.id === id))) this.later(0);
  }

  /** The session saved (after any change): written in a moment (the copies that changed, merged with the store's). */
  save(s: Saved) {
    if (this.over) return;
    this.state = s;
    for (const t of s.threads) this.note(t);
    // (its connection open from the first save: a write started as the page is left then has no open to wait for)
    this.env.backend.warm?.();
    this.later(this.env.hidden?.() ? 2000 : 300);
  }

  private later(ms: number) {
    if (this.over) return;
    if (this.timer) clearTimeout(this.timer);
    // (a change waits for the next, but never more than MAX_WAIT_MS in all: a turn that streams for a minute doesn't
    //  hold back the message that started it)
    const t = Date.now();
    if (!this.waitSince) this.waitSince = t;
    const due = Math.max(0, Math.min(ms, this.waitSince + (this.env.hidden?.() ? 3 * MAX_WAIT_MS : MAX_WAIT_MS) - t));
    this.timer = setTimeout(() => { this.timer = 0; this.waitSince = 0; void this.flush(); }, due);
  }

  /** Writes what changed now (after any write or merge under way). */
  flush(): Promise<void> {
    if (this.timer) { clearTimeout(this.timer); this.timer = 0; }
    this.waitSince = 0;
    const p = this.queue.then(() => this.write());
    this.queue = p.catch(() => {});
    return p;
  }

  /** The ids this tab knows to be stored (read or written by it), and those the index lists. */
  storedIds(): Set<string> {
    const s = new Set(this.base.keys());
    for (const t of this.readIndex()?.threads ?? []) if (!this.dead.has(t.id)) s.add(t.id);
    return s;
  }

  private notesOf(id: string) { let n = this.notes.get(id); if (!n) this.notes.set(id, (n = new Map())); return n; }
  private look(t: Thread) { const l: Look = new Map(); eachPiece(t, (k, v) => l.set(k, looked(k, v))); this.looks.set(t.id, l); }
  /** What changed in a chat since its last save, noted with the time: at once, so each change has its own, whenever it is
   *  written, and one undone before that is a change too. */
  private note(t: Thread) {
    const was = this.looks.get(t.id);
    let at = 0; // (one for all that this save changed)
    const now = () => (at ||= this.stamp());
    // (as stored, and never saved here: from now on)
    if (!was && this.base.has(t.id)) return this.look(t);
    if (!was) { this.look(t); const n = this.notesOf(t.id); for (const k of this.looks.get(t.id)!.keys()) if (!n.has(k)) n.set(k, { at: now() }); return; }
    let found = 0;
    eachPiece(t, (k, v) => {
      if (was.has(k)) { found++; if (sameLook(k, was.get(k), v)) return; } else found++;
      was.set(k, looked(k, v));
      this.notesOf(t.id).set(k, { at: now() });
    });
    if (found === was.size) return;
    const has = new Set<string>();
    eachPiece(t, (k) => has.add(k));
    for (const k of [...was.keys()]) if (!has.has(k)) { was.delete(k); this.notesOf(t.id).set(k, { at: now() }); }
  }
  /** Pieces that differ from what this tab had read (`had`), changed by no save (the old key's copy merged in): changed now. */
  private unnoted(id: string, had: Map<string, string>, has: Map<string, string>) {
    const notes = this.notesOf(id);
    let at = 0;
    for (const k of new Set([...had.keys(), ...has.keys()])) if (had.get(k) !== has.get(k) && !notes.has(k)) notes.set(k, { at: (at ||= this.stamp()) });
  }
  private forget(id: string) { this.notes.delete(id); this.looks.delete(id); }

  /** What's waiting: the chats whose copy here differs from what this tab last wrote or read, or from what it is writing
   *  now, or that had a change since, undone or not; and those deleted here. */
  private pending(s: Saved) {
    const snaps = new Map<string, string>(), now = this.now();
    for (const t of s.threads) {
      if (!this.born.has(t.id)) this.born.set(t.id, now);
      const j = JSON.stringify(t);
      if (this.base.get(t.id)?.json !== j || (this.flying?.get(t.id) ?? j) !== j || this.notes.get(t.id)?.size) snaps.set(t.id, j);
    }
    const ids = this.over?.ids ?? new Set(s.threads.map((t) => t.id));
    const gone = [...this.present].filter((id) => !ids.has(id));
    return { snaps, gone, ids };
  }

  /** What this tab changed in a chat waiting (`t`) since it last read or wrote it: when each piece changed (one that no save
   *  noted: now), its notes, and all its pieces. */
  private changes(t: Thread): { by: Record<string, number>; pieces: Map<string, string>; notes: Map<string, { at: number }> } {
    if (!this.over) this.note(t);
    const b = this.base.get(t.id), pieces = piecesOf(t), notes = this.notesOf(t.id);
    this.unnoted(t.id, b ? (b.pieces ??= piecesOf(JSON.parse(b.json) as Thread)) : new Map<string, string>(), pieces);
    return { by: Object.fromEntries([...notes].map(([k, x]) => [k, x.at])), pieces, notes: new Map(notes) };
  }

  private async write() {
    this.writing++;
    // (what runs as this write is taken: what ended by then is in it)
    const live = this.liveNow;
    try { await this.writeNow(); } finally { this.writing--; this.flying = null; if (live === this.liveNow && this.liveSaid.length > live.length) this.sayLive(live); }
  }
  private writing = 0;

  private async writeNow() {
    const s = this.state;
    if (!s || (this.over && !this.over.waited) || this.taken()) return;
    const { snaps, gone, ids } = this.pending(s);
    const changes = new Map(s.threads.filter((t) => snaps.has(t.id)).map((t) => [t.id, this.changes(t)]));
    this.flying = snaps;
    // (this tab's journal as it is now, which this write covers (what it holds is in `snaps`): a journal written after
    //  this point (the page left while this write was under way) holds changes this write lacks, and stays)
    const jseq = this.journaled ? this.seq : 0;
    this.writeIndex(s);
    const extras = this.extras.legacy !== null || this.extras.keys.length > 0;
    if (!snaps.size && !gone.length && !extras) {
      // (a write under way as the journal was written had all of it: stored, so the journal has nothing to add)
      if (jseq) this.dropJournal();
      return;
    }
    const now = this.now();
    const out = new Map<string, { rec: Rec; drop?: true }>();
    // (the copy kept beside the chats, and the old key itself, hold none of it either)
    const was = this.extras.legacy, legacy = was === null ? null : cleanLegacy(was);
    let late = false;
    // (one transaction: each chat read and written in it, merged if another tab wrote it meanwhile)
    const commit = (snapIds: string[], goneIds: string[], backup: boolean) => this.env.backend.update([...snapIds, ...goneIds], (cur) => {
      // (a cached page's journal merged by another, and written, before this began: nothing to add)
      if (this.taken()) { late = true; pendingOut = new Map(); return { put: [] }; }
      const put: Rec[] = [], res = new Map<string, { rec: Rec; drop?: true }>();
      for (const id of snapIds) {
        const j = snaps.get(id)!, c = cur.get(id), b = this.base.get(id);
        // (deleted in another tab after this copy began, as one that was stored did: never written back)
        if (c?.deleted !== undefined && (b || (this.born.get(id) ?? now) <= c.deleted)) { res.set(id, { rec: c, drop: true }); continue; }
        const mt = { all: now, by: changes.get(id)!.by }, live = c && c.deleted === undefined ? c : null, tt = live ? timesOf(live) : { all: 0, by: {} };
        this.knows(tt);
        let json = j, by: Record<string, number> = { ...tt.by }, pieces = changes.get(id)!.pieces;
        const theirs = live && live.rev !== b?.rev ? parse(live.json) : null;
        // (another tab wrote it since this one last read or wrote it: the two merged, of a piece both changed the later)
        if (valid(theirs)) {
          const r = byTime(b ? (JSON.parse(b.json) as Thread) : undefined, JSON.parse(j) as Thread, theirs, mt, tt);
          json = JSON.stringify(r.thread); by = r.by; pieces = piecesOf(r.thread);
        } else Object.assign(by, mt.by); // (over the stored copy, each time as it is: a folder kept for its later clear may be named earlier)
        // (nothing here the stored copy lacks: nothing written, this tab's copy is the stored one)
        if (live && json === live.json && !Object.entries(by).some(([k, at]) => at > timeOf(tt, k))) { res.set(id, { rec: live }); continue; }
        const rec: Rec = { id, rev: (c?.rev ?? 0) + 1, at: now, json, times: { at: now, all: tt.all, by: keptBy(by, pieces) }, own: true };
        put.push(rec);
        res.set(id, { rec });
      }
      for (const id of goneIds) {
        const rec: Rec = { id, rev: (cur.get(id)?.rev ?? 0) + 1, at: now, deleted: Math.max(this.over?.at ?? now, (cur.get(id)?.at ?? 0) + 1, this.born.get(id) ?? 0) };
        put.push(rec);
        res.set(id, { rec });
      }
      // (once committed, these are what was written; a transaction that fails leaves `out` as it was)
      pendingOut = res;
      // (the old key's backup, once; and this tab's journal marked done, if it left one)
      // (kept for the classic page: the copy of the old key merged now, so the next merge tells its later changes apart)
      const seenMeta = backup && legacy !== null && this.env.keepLegacy && legacy !== this.legacySeen ? [{ key: "classic-seen", value: legacy }] : [];
      return { put, meta: [...(backup && legacy !== null && !this.env.keepLegacy ? [{ key: `legacy-${now}`, value: legacy }] : []), ...seenMeta, ...(backup && jseq ? [{ key: "tab:" + this.tab, value: jseq }] : [])] };
    });
    let pendingOut = new Map<string, { rec: Rec; drop?: true }>();
    let failed: unknown = null;
    try {
      await commit([...snaps.keys()], gone, true);
      if (late) return;
      for (const [k, v] of pendingOut) out.set(k, v);
    } catch (e) {
      failed = e;
      // (too much at once, or one chat too big for what's left: each on its own, so the others are kept)
      if (snaps.size + gone.length > 1) {
        for (const id of [...gone, ...snaps.keys()]) {
          try {
            await commit(snaps.has(id) ? [id] : [], snaps.has(id) ? [] : [id], false);
            for (const [k, v] of pendingOut) out.set(k, v);
          } catch {}
        }
      }
    }
    if (failed !== null) {
      // (memory keeps it all: what wasn't written is written at the next save that fits)
      this.failures++;
      this.env.failed?.(failed);
    } else this.failures = 0;
    // (all written: the old key, the journals, the localStorage records merged at load are no longer needed)
    if (failed === null && this.env.keepLegacy && legacy !== null) this.legacySeen = legacy;
    if (failed === null && this.env.local) {
      try { if (this.env.keepLegacy && legacy !== null && legacy !== was && this.env.local.getItem(LEGACY_KEY) === was) this.env.local.setItem(LEGACY_KEY, legacy); } catch {}
      try { if (!this.env.keepLegacy && this.extras.legacy !== null && this.env.local.getItem(LEGACY_KEY) === this.extras.legacy) this.env.local.removeItem(LEGACY_KEY); } catch {}
      // (each only if it's still what was read: one written again since (a tab leaving once more) is merged next time)
      for (const k of this.extras.keys) { try { const was = this.extras.raws.get(k); if (was === undefined || this.env.local.getItem(k) === was) this.env.local.removeItem(k); } catch {} }
      if (jseq && this.seq === jseq) this.dropJournal();
    }
    if (failed === null) this.extras = { legacy: null, keys: [], raws: new Map() };
    const changed: string[] = [], removed: string[] = [];
    // (deleted here and not written yet: still to be)
    const present = new Set([...ids, ...gone.filter((id) => !out.has(id))]);
    for (const [id, r] of out) {
      if (r.drop) {
        this.died(r.rec);
        if (this.drop(id)) removed.push(id);
        present.delete(id);
        continue;
      }
      const rec = r.rec;
      if (rec.deleted !== undefined) { this.base.delete(id); this.forget(id); this.died(rec); continue; }
      const snap = snaps.get(id)!, notes = this.notesOf(id);
      // (stored: but not what changed again since)
      for (const [k, x] of changes.get(id)!.notes) if (notes.get(k) === x) notes.delete(k);
      this.base.set(id, { rev: rec.rev, json: rec.json!, times: timesOf(rec), ...(rec.json === snap ? { pieces: changes.get(id)!.pieces } : {}) });
      // (the merge brought something from another tab: into memory too; not for a chat deleted here while it was
      //  written, whose tombstone is written next)
      if (rec.json !== snap && this.state!.threads.some((t) => t.id === id) && this.absorb(id, snap, JSON.parse(rec.json!) as Thread, timesOf(rec))) {
        changed.push(id);
        // (changed here since the write was taken: written next)
        if (JSON.stringify(this.state!.threads.find((t) => t.id === id)) !== rec.json) this.later(this.env.hidden?.() ? 2000 : 300);
      }
    }
    this.present = present;
    if (out.size) this.env.channel?.post({ chats: [...out.keys()], from: this.tab });
    if ((changed.length || removed.length) && !this.over) {
      this.writeIndex(s);
      this.env.changed?.(changed, removed);
    }
  }
  private dropJournal() {
    if (!this.journaled) return;
    try { this.env.local?.removeItem(JOURNAL_PREFIX + this.tab); } catch {}
    this.journaled = false;
    if (this.over) this.over.raw = null;
  }

  /** Another tab's copy (`theirs`), merged into this tab's memory against `base` (this tab's copy as last synced).
   *  `tt`: when theirs changed each piece: of one both changed, the later change (none: this tab's).
   *  `older`: where the two differ and can't be ranked, this tab's (the old key's copy, from a page before this one).
   *  `born`: for a chat new here, when its copy began (its record's time), else now. */
  private absorb(id: string, base: string | undefined, theirs: Thread, tt: Times | null, older = false, born?: number): boolean {
    const s = this.state!;
    const t = s.threads.find((x) => x.id === id);
    if (!t) {
      s.threads.push(withoutWithheld(theirs));
      this.present.add(id);
      if (!this.born.has(id)) this.born.set(id, born ?? this.now());
      this.look(theirs);
      return true;
    }
    if (!this.over) this.note(t);
    const notes = this.notesOf(id), b = base ? (JSON.parse(base) as Thread) : undefined;
    let merged: Thread;
    if (tt) {
      this.knows(tt);
      if (b) this.unnoted(id, piecesOf(b), piecesOf(t));
      const r = byTime(b, t, theirs, { all: 0, by: Object.fromEntries([...notes].map(([k, x]) => [k, x.at])) }, tt);
      merged = r.thread;
      for (const k of [...notes.keys()]) if (!r.mine.has(k)) notes.delete(k);
      for (const k of r.mine) if (notes.get(k)?.at !== r.by[k]) notes.set(k, { at: r.by[k] });
    } else merged = older ? mergeThread(undefined, theirs, t, true) : mergeThread(b, t, theirs);
    // (in place: the page holds this object; every key again, in the merge's order, so its JSON is the merge's. Its
    //  messages and turns too: the session holds them (a queued message it marks sent, a running turn), so each keeps
    //  its object, given the merged copy's content)
    const mine = new Map<string, object>();
    for (const e of t.entries) mine.set(entryKey(e), e);
    merged.entries = merged.entries.map((e) => {
      const o = mine.get(entryKey(e)) as Record<string, unknown> | undefined;
      if (!o || o === e) return e;
      const c = e as unknown as Record<string, unknown>;
      for (const k of Object.keys(o)) delete o[k];
      Object.assign(o, c);
      return o as unknown as typeof e;
    });
    const T = t as unknown as Record<string, unknown>;
    for (const k of Object.keys(T)) delete T[k];
    Object.assign(T, merged);
    this.look(t);
    return true;
  }

  /** A chat deleted in another tab: out of memory here. */
  private drop(id: string): boolean {
    const s = this.state!;
    this.base.delete(id);
    this.present.delete(id);
    this.born.delete(id);
    this.forget(id);
    const i = s.threads.findIndex((t) => t.id === id);
    if (i < 0) return false;
    s.threads.splice(i, 1);
    return true;
  }

  private heard(m: unknown) {
    const q = m as { chats?: unknown; from?: unknown } | null;
    if (!q || !Array.isArray(q.chats) || q.from === this.tab) return;
    for (const id of q.chats) if (typeof id === "string") this.remote.add(id);
    if (!this.remoteTimer) this.remoteTimer = setTimeout(() => { this.remoteTimer = 0; void this.takeRemote(); }, this.env.hidden?.() ? 1500 : 30);
  }

  /** The chats another tab wrote, now (the page shown again: what was heard while hidden). */
  takeRemote(): Promise<void> {
    if (this.remoteTimer) { clearTimeout(this.remoteTimer); this.remoteTimer = 0; }
    const p = this.queue.then(() => this.readRemote());
    this.queue = p.catch(() => {});
    return p;
  }

  private async readRemote() {
    const s = this.state;
    if (!s || !this.remote.size) return;
    const ids = [...this.remote];
    this.remote.clear();
    let cur: Map<string, Rec>;
    try { cur = await this.env.backend.get(ids); } catch { return; }
    if (this.over) return;
    const changed: string[] = [], removed: string[] = [];
    let differ = false;
    for (const id of ids) {
      const c = cur.get(id);
      if (!c) continue;
      const b = this.base.get(id);
      if (b && b.rev === c.rev) continue;
      const here = s.threads.some((t) => t.id === id);
      if (!here && this.doubtful(c)) { changed.push(id); continue; }
      this.held.delete(id);
      if (c.deleted !== undefined) {
        this.died(c);
        if (!here || b || (this.born.get(id) ?? Infinity) <= c.deleted) { if (this.drop(id)) removed.push(id); }
        else this.base.delete(id);
        continue;
      }
      // (deleted here, its tombstone not written yet: not taken back)
      if (!here && this.present.has(id)) continue;
      // (a read older than a deletion heard already (a read delayed past it): not taken)
      const d = this.dead.get(id), dr = this.deadRev.get(id);
      if (dr !== undefined ? c.rev < dr : d !== undefined && c.at <= d) continue;
      const theirs = parse(c.json);
      if (!valid(theirs)) continue;
      // (a chat new here: its copy as old as its record, so a deletion made after that record (its notice still to
      //  come) removes it, and a change here never writes it back over the tombstone)
      this.absorb(id, b?.json, theirs, timesOf(c), false, c.at);
      this.base.set(id, { rev: c.rev, json: c.json!, times: timesOf(c) });
      changed.push(id);
      // (this tab had something the stored copy lacks: written back with the next write)
      const t = s.threads.find((x) => x.id === id);
      if (t && JSON.stringify(t) !== c.json) differ = true;
    }
    if (changed.length || removed.length) this.env.changed?.(changed, removed);
    if (differ) this.later(this.env.hidden?.() ? 2000 : 300);
  }

  /** The old single key, written again by a page from before this one still open in another tab: merged in (never over
   *  a chat deleted here), and removed once written. */
  takeLegacy(raw: string): Promise<void> {
    const p = this.queue.then(() => {
      const s = this.state, v = parse(raw) as { threads?: unknown[] } | null;
      if (this.over || !s || !v || !Array.isArray(v.threads)) return;
      const changed: string[] = [];
      const seen = this.seenThreads();
      for (const raw0 of v.threads) {
        const t = clean(raw0);
        if (!t || this.dead.has(t.id)) continue;
        const here = s.threads.some((x) => x.id === t.id);
        if (!here && this.present.has(t.id)) continue;
        if (!here) this.born.set(t.id, 0);
        const base = seen?.get(t.id);
        // (against the copy last merged: the classic page's changes since win; else, as before, this tab's where they
        //  can't be ranked)
        // (and never takes an artifact away, as at load)
        const hereT = here ? s.threads.find((x) => x.id === t.id)! : null;
        const t2 = hereT ? { ...t, artifacts: legacyArtifacts(t, hereT) } : t;
        try { if (base && here) this.absorb(t.id, JSON.stringify(base), t2, null); else this.absorb(t.id, undefined, t2, null, true); } catch { continue; }
        changed.push(t.id);
      }
      this.extras.legacy = raw;
      if (changed.length) this.env.changed?.(changed, []);
      this.later(0);
    });
    this.queue = p.catch(() => {});
    return p;
  }

  /** What's waiting, put in this tab's journal at once (localStorage, which can't wait): true if it's kept there (or
   *  nothing waits), false if it couldn't be (storage full) and only memory has it. */
  private journal(p?: ReturnType<ChatStore["pending"]>): boolean {
    const s = this.state, local = this.env.local;
    // (only a write asked for and not done, or one that failed: a tab left idle writes nothing, and a first visit's
    //  untouched chat isn't stored, as before)
    if (!s || (!this.over && !this.timer && !this.writing && !this.failures)) return true;
    const { snaps, gone } = p ?? this.pending(s);
    if (!snaps.size && !gone.length) return true;
    if (!local) return false;
    // (the index too, at once: a chat new here is listed (the classic page keeps its draft by it) before its write)
    this.writeIndex(s);
    const now = this.now();
    this.seq++;
    // (a chat this tab read or wrote: only what changed since (Delta), the rest being in its record; a new one, whole. Its
    //  artifacts too if one changed, back to what the record had included: another may be stored by a write under way)
    const items = s.threads.filter((t) => snaps.has(t.id)).map((t): Journal["items"][number] => {
      const b = this.base.get(t.id), bt = b ? (JSON.parse(b.json) as Thread) : null, { by: times, pieces } = this.changes(t), of = { born: this.born.get(t.id) ?? now, rev: b?.rev ?? 0, times: keptBy(times, pieces) };
      if (!bt) return { ...of, thread: t };
      const arts = Object.keys(times).some((k) => k.startsWith("a:")) || !same(t.artifacts, bt.artifacts);
      return { ...of, base: fieldsOf(bt), ...(arts ? { arts: Object.fromEntries((bt.artifacts ?? []).map((a) => [a.id, artOf(a)])) } : {}), delta: true, thread: deltaOf(t, bt, arts) };
    });
    const j: Journal = { at: now, tab: this.tab, seq: this.seq, items, deleted: gone.map((id) => ({ id, at: Math.max(this.over?.at ?? now, this.born.get(id) ?? 0) })) };
    try { local.setItem(JOURNAL_PREFIX + this.tab, JSON.stringify(j)); this.journaled = true; return true; } catch { return false; }
  }

  /** The page goes away: what's waiting is put in this tab's journal at once, and written; the next page that loads
   *  merges the journal in, if the write didn't finish. */
  pagehide() {
    if (this.over) return;
    this.left = true;
    this.setLive([]);
    this.left = false;
    if (!this.state || (!this.timer && !this.writing && !this.failures)) return;
    this.journal();
    void this.flush();
  }

  /** The page goes into the back/forward cache, and will load afresh if it's shown again: what's waiting is put in this
   *  tab's journal and written, as at any departure; nothing asked for after, and nothing another tab says, changes what's
   *  stored or this copy. That write may come late, the page frozen before it was done: once it's shown again, this tab is
   *  alive, and finishes it as any other (shownAgain()), merged with what others wrote meanwhile, of each piece the later
   *  change. Not one whose journal another page has merged and written: that page has all of it. */
  cached() {
    if (this.over) return;
    this.left = true;
    this.setLive([]);
    this.left = false;
    const s = this.state, waited = !!s && (!!this.timer || !!this.writing || !!this.failures);
    const p = waited ? this.pending(s!) : null;
    if (waited) this.writeIndex(s!);
    // (what no save noted: changed before it left)
    if (p) for (const t of s!.threads) if (p.snaps.has(t.id)) this.changes(t);
    const raw = p && (p.snaps.size || p.gone.length) && this.journal(p) ? this.journalNow() : null;
    // (the chats as they are now: what the page does to its own after is never written. Of those waiting alone: all of
    //  them, copied, would hold up the leaving)
    if (p) this.state = { ...s!, threads: s!.threads.filter((t) => p.snaps.has(t.id)).map((t) => JSON.parse(p.snaps.get(t.id)!) as Thread) };
    this.over = { at: this.now(), raw, waited, ids: p?.ids ?? new Set() };
    if (this.remoteTimer) { clearTimeout(this.remoteTimer); this.remoteTimer = 0; }
    if (this.timer) { clearTimeout(this.timer); this.timer = 0; }
    if (waited) void this.flush();
  }
  private journalNow(): string | null { try { return this.env.local?.getItem(JOURNAL_PREFIX + this.tab) ?? null; } catch { return null; } }
  /** Whether a cached page's journal is gone: another page has merged it, and removed it once it was written. */
  private taken(): boolean { return !!this.over && this.over.raw !== null && this.journalNow() === null; }
  /** The cached page is shown again: what it had waiting is written now, if it wasn't. True once all of it is stored (or
   *  storage refused it, and the journal has it for the page that loads next); false if it's in this document alone. */
  async shownAgain(): Promise<boolean> {
    if (!this.over) return true;
    await this.queue;
    if (this.waits()) await this.flush().catch(() => {});
    return !this.unkept();
  }
  /** Whether a cached page has changes that aren't stored. */
  private waits(): boolean {
    if (!this.over!.waited || this.taken()) return false;
    const { snaps, gone } = this.pending(this.state!);
    return snaps.size > 0 || gone.length > 0;
  }
  /** Whether a cached page's changes are neither stored nor in its journal; tried once more for the journal. And where no
   *  storage keeps anything, all its chats are in it alone. */
  private unkept(): boolean {
    const o = this.over!, waits = this.waits();
    if (this.env.backend.fleeting && (waits || this.base.size)) return true;
    if (!waits || o.raw !== null) return false;
    if (this.journal()) o.raw = this.journalNow();
    return o.raw === null;
  }

  /** Before the page goes (beforeunload): true when leaving now would lose changes: a write is waiting or failed, and
   *  they can't be kept in the journal either (storage full). The page then asks the person first. */
  leaveAtRisk(): boolean {
    if (this.over) return this.unkept();
    return !this.journal();
  }

  /** This tab's turns running now (its agents' turns, in it; and their chats' ids): said to the other tabs (localStorage),
   *  so one that opens meanwhile doesn't end them as interrupted (see liveElsewhere). Said again at each change while any
   *  runs. One that ended is said until the copy that says how it did is written: till then another tab, whose copy still
   *  has it running, would take it for one left by a tab that is gone. */
  setLive(turns: string[]) {
    const ends = this.liveSaid.filter((x) => !turns.includes(x));
    this.liveNow = turns;
    this.sayLive(ends.length && !this.left ? [...turns, ...ends] : turns);
  }
  private liveSaid: string[] = [];
  private liveNow: string[] = [];
  private lock: { free(): void; got: boolean } | null = null;
  /** Turns whose tab ended without a word, as one does that the browser ended itself (a page that is closed or loaded again
   *  takes its word back first). */
  readonly cutOff = new Set<string>();
  /** the browser doesn't say which locks are held: a tab's word ends by its time alone */
  private unsaid = false;
  private left = false;
  private sayLive(turns: string[]) {
    this.liveSaid = turns;
    const local = this.env.local;
    if (!local || this.over) return;
    const k = LIVE_PREFIX + this.tab;
    // (said with a lock held, it ends with the tab)
    if (turns.length && !this.lock && this.env.locks) {
      const mine: { free(): void; got: boolean } = this.lock = { free() {}, got: false };
      mine.free = this.env.locks.hold(k, () => { mine.got = true; if (this.lock === mine && this.liveSaid.length) this.sayLive(this.liveSaid); });
    }
    try { if (turns.length) local.setItem(k, JSON.stringify({ at: Date.now(), turns, ...(this.lock?.got ? { lock: true } : {}) })); else if (local.getItem(k) !== null) local.removeItem(k); } catch {}
    if (!turns.length) { this.lock?.free(); this.lock = null; }
  }
  /** The words of tabs that are gone, by their locks, taken away: whether there were any (their turns are live no more). */
  async liveGone(): Promise<boolean> {
    const local = this.env.local, said = local ? localKeys(local, LIVE_PREFIX).map((k) => [k, local.getItem(k)] as const) : [];
    const held = said.length ? await this.env.locks?.held() : null;
    if (held === null && said.length) this.unsaid = true;
    let some = false;
    if (held) for (const [k, raw] of said) {
      const v = parse(raw) as { lock?: unknown; turns?: unknown } | null;
      if (k === LIVE_PREFIX + this.tab || v?.lock !== true || held.has(k) || local!.getItem(k) !== raw) continue;
      this.gone(k, v.turns);
      some = true;
    }
    return some;
  }
  private gone(k: string, turns: unknown) {
    if (Array.isArray(turns)) for (const t of turns) if (typeof t === "string") this.cutOff.add(t);
    try { this.env.local!.removeItem(k); } catch {}
  }
  /** The turns another tab of this browser runs now (said within LIVE_MS; or with a lock, which a tab the browser holds still
   *  has, though it says nothing then): never ended here as interrupted. */
  liveElsewhere(): Set<string> {
    const out = new Set<string>(), local = this.env.local;
    if (!local) return out;
    const now = Date.now();
    for (const k of localKeys(local, LIVE_PREFIX)) {
      if (k === LIVE_PREFIX + this.tab) continue;
      const v = parse(local.getItem(k)) as { at?: unknown; turns?: unknown; lock?: unknown } | null;
      if (!v || typeof v.at !== "number" || !Array.isArray(v.turns)) continue;
      if (now - v.at > LIVE_MS) {
        // (whether it's there still, the browser says a moment later: known at the next look)
        if (v.lock === true && this.env.locks && !this.unsaid) void this.liveGone();
        else { this.gone(k, v.turns); continue; }
      }
      for (const t of v.turns) if (typeof t === "string") out.add(t);
    }
    return out;
  }

  /** The localStorage index (ids, titles, pins, in order, and the chat shown), merged with another tab's, and this
   *  tab's chat shown in sessionStorage. */
  private writeIndex(s: Saved) {
    if (this.over) return; // (cached() wrote it; `s` has only the chats waiting)
    try { this.env.session?.setItem(CURRENT_KEY, s.current); } catch {}
    const local = this.env.local;
    if (!local) return;
    const ids = new Set(s.threads.map((t) => t.id));
    const mine = s.threads.map((t) => ({ id: t.id, title: t.title, ...(t.pinned ? { pinned: true } : {}) }));
    const theirs = (this.readIndex()?.threads ?? []).filter((x) => !this.dead.has(x.id) && !(this.present.has(x.id) && !ids.has(x.id)));
    const v = JSON.stringify({ threads: mergeSeq(mine, theirs, (x) => x.id), current: s.current });
    if (v === this.indexWritten) return;
    try { local.setItem(INDEX_KEY, v); this.indexWritten = v; } catch {}
  }

  /** The chats as stored (tests): the live ones in the index's order, the deleted ids. */
  async read(): Promise<{ threads: Thread[]; deleted: string[]; current: string | null; kind: string }> {
    // (after the write under way, if any)
    await this.queue;
    const recs = await this.env.backend.all();
    const live = recs.filter((r) => r.deleted === undefined).map((r) => parse(r.json)).filter(valid);
    const order = (this.readIndex()?.threads ?? []).map((x) => x.id);
    live.sort((a, b) => { const i = order.indexOf(a.id), j = order.indexOf(b.id); return (i < 0 ? 1e9 : i) - (j < 0 ? 1e9 : j); });
    return { threads: live, deleted: recs.filter((r) => r.deleted !== undefined).map((r) => r.id), current: this.readIndex()?.current ?? null, kind: this.kind };
  }

  /** Records written as given, over what's stored, merging nothing (tests: a copy kept by an older page). */
  async overwrite(threads: Thread[]): Promise<void> {
    await this.env.backend.update(threads.map((t) => t.id), (cur) => ({ put: threads.map((t) => ({ id: t.id, rev: (cur.get(t.id)?.rev ?? 0) + 1, at: this.now(), json: JSON.stringify(t) })) }));
  }
}

/** A backend opened at its first use (the chats read already: nothing needs it until the first write or merge, so
 *  the page's start isn't shared with its open); each call waits for it (IndexedDB, as the early read found it; else
 *  what it falls back to). */
function lazyBackend(open: () => Promise<Backend>): Backend {
  let kind: Backend["kind"] = "idb", fleeting = false, p: Promise<Backend> | null = null;
  const b = () => (p ??= open().then((x) => { kind = x.kind; fleeting = !!x.fleeting; return x; }));
  return {
    get kind() { return kind; },
    get fleeting() { return fleeting; },
    all: async () => (await b()).all(),
    get: async (ids) => (await b()).get(ids),
    update: async (ids, fn) => (await b()).update(ids, fn),
    meta: async (key) => (await b()).meta(key),
    warm: () => { void b().catch(() => {}); },
  };
}

let opening: Promise<Backend> | null = null, made: ChatStore | null = null;
const storages = () => {
  let local: KV | null = null, session: KV | null = null;
  // (a browser that lets the site keep nothing: the Agents page has a stand-in there that goes with the page (its first
  //  paint, `onlyHere`), and what's in it isn't kept)
  const kept = (s: Storage) => ((s as { onlyHere?: boolean }).onlyHere ? null : s);
  try { local = kept(localStorage); } catch {}
  try { session = kept(sessionStorage); } catch {}
  return { local, session };
};
/** Whether localStorage keeps nothing past this page. */
export const keepsNothing = () => !storages().local;
/** The page's database opened (once): IndexedDB, else localStorage. */
export function startChatStore(): Promise<Backend> {
  return (opening ??= (async (): Promise<Backend> => {
    try { if (typeof indexedDB !== "undefined") return await openIdb(); } catch {}
    const { local } = storages();
    return local ? localBackend(local) : { ...memoryBackend(), fleeting: true };
  })());
}
/** Another store's records (its name after the first one's: chat-space.ts), only read: also those kept in localStorage, as
 *  the database wouldn't open then. Where it doesn't now, and this page's own did, nothing is said to be known. And what
 *  a tab left in its journal, its last write not finished: a chat may be in the list twice then, as stored and as left. */
export async function recsOf(at: string): Promise<Rec[]> {
  const recs = new Map<string, Rec>(), { local } = storages();
  let b: Backend | null = null;
  try { b = await openIdb(FIRST_DB + at); for (const r of await b.all()) recs.set(r.id, r); } catch (e) { if (made?.kind !== "local") throw e; }
  if (local) for (const k of localKeys(local, namedAt("sagebrush-agents-thread-v1:", at))) {
    const r = parse(local.getItem(k)) as Rec | null, had = typeof r?.id === "string" ? recs.get(r.id) : undefined;
    if (r && typeof r.id === "string" && (!had || (had.deleted === undefined && r.at > had.at))) recs.set(r.id, r);
  }
  const left: Rec[] = [];
  if (local) for (const k of localKeys(local, namedAt("sagebrush-agents-pending-v1:", at))) {
    const j = parse(local.getItem(k)) as Journal | null, done = j && (await b?.meta("tab:" + j.tab).catch(() => undefined));
    if (!j || typeof j.at !== "number" || (typeof done === "number" && done >= j.seq)) continue;
    for (const d of Array.isArray(j.deleted) ? j.deleted : []) if (typeof d?.id === "string") left.push({ id: d.id, rev: 0, at: d.at, deleted: d.at });
    for (const it of Array.isArray(j.items) ? j.items : []) {
      const id = (it?.thread as { id?: unknown } | null)?.id, had = typeof id === "string" ? clean(parse(recs.get(id)?.json)) ?? undefined : undefined, t = clean(it?.delta ? fromDelta(it.thread, had) : it?.thread);
      if (t) left.push({ id: t.id, rev: 0, at: j.at, json: JSON.stringify(t), times: { at: j.at, ...(it.times && typeof it.times === "object" ? timesIn({ all: 0, by: it.times }) : { all: j.at, by: {} }) } });
    }
  }
  return [...recs.values(), ...left];
}
/** Puts records in another store, as they are; true once they're there. One that is there already stays. */
export async function putIn(at: string, recs: Rec[]): Promise<boolean> {
  const b = await openIdb(FIRST_DB + at), ids = recs.map((r) => r.id);
  await b.update(ids, (cur) => ({ put: recs.filter((r) => !cur.has(r.id) || cur.get(r.id)!.deleted !== undefined).map((r) => ({ ...r, rev: (cur.get(r.id)?.rev ?? 0) + r.rev + 1, own: true as const })) }));
  const now = await b.get(ids);
  return recs.every((r) => now.get(r.id)?.json === r.json);
}
/** The chats with words in their box that aren't sent (page/drafts.ts), by their ids. */
export function typedIn(): Set<string> {
  const { local } = storages(), d = parse(local?.getItem(DRAFTS_KEY)), l = parse(local?.getItem(HOST_EARLY)), some = (t: unknown) => typeof t === "string" && !!t.trim();
  return new Set([...(d && typeof d === "object" && !Array.isArray(d) ? Object.entries(d).filter(([, t]) => some(t)).map(([id]) => id) : []), ...(Array.isArray(l) ? l.filter((e) => some(e?.text)).map((e) => String(e.chat)) : [])]);
}
/** The chats from before there were several stores, that have something in them, or in their box: how many, and when they were last changed. */
export async function fromBefore(): Promise<{ n: number; from: number; to: number }> {
  const at = new Map<string, number>(), dead = new Set<string>(), { local } = storages(), typed = typedIn(), some = (t: Thread | null) => !!t && (t.entries.length > 0 || t.artifacts.length > 0 || typed.has(t.id));
  for (const r of await recsOf("")) if (r.deleted !== undefined) dead.add(r.id); else if (some(clean(parse(r.json)))) at.set(r.id, r.at);
  const old = parse(local?.getItem("sagebrush-agents-preview-v1")) as { threads?: unknown[] } | null;
  for (const t of Array.isArray(old?.threads) ? old.threads : []) { const c = clean(t); if (c && some(c) && !dead.has(c.id) && !at.has(c.id)) at.set(c.id, 0); }
  for (const id of dead) at.delete(id);
  const when = [...at.values()].filter((x) => x > 0);
  return { n: at.size, from: when.reduce((a, b) => Math.min(a, b), Infinity), to: when.reduce((a, b) => Math.max(a, b), 0) };
}
const made1 = (s: ChatStore) => {
  made = s;
  // (a page from before this one, open in another tab, wrote the old key again)
  if (typeof addEventListener === "function") addEventListener("storage", (e) => { if (e.key === LEGACY_KEY && e.newValue) void s.takeLegacy(e.newValue); });
  return s;
};

/** What the page's early read (web/agents/chats-early.js) left for the store besides the records: when it began, and the
 *  channel it has listened on since. */
function earlyEnv(): Pick<StoreEnv, "locks" | "channel" | "readAt"> {
  const g = (tookEarly ? globalThis : {}) as { __sbChatsEarlyAt?: number; __sbChatsEarlyChannel?: { channel: BroadcastChannel; heard: unknown[] } };
  return { locks: pageLocks(), channel: broadcastChannel(CHANNEL_NAME, g.__sbChatsEarlyChannel), ...(typeof g.__sbChatsEarlyAt === "number" ? { readAt: g.__sbChatsEarlyAt } : {}) };
}

/** The page's store at once, when the chats were read already (window.__sbChatsEarlyValue: an early read the page made
 *  as its HTML was parsed, if any) and nothing else must be read first: the page's start never waits for them. Else null. */
export function chatStoreNow(opts: Pick<StoreEnv, "keepLegacy"> = {}): ChatStore | null {
  if (made) return made;
  const recs = tookEarly && (globalThis as { __sbChatsEarlyValue?: unknown }).__sbChatsEarlyValue;
  if (!Array.isArray(recs)) return null;
  const s = ChatStore.openNow({ backend: lazyBackend(startChatStore), doubt: (at) => inDoubt(at, space), ...earlyEnv(), ...storages(), ...opts }, recs as Rec[]);
  return s ? made1(s) : null;
}

/** The page's store, once read: from an early read if the page made one (window.__sbChatsEarly), else from the database. */
export async function openChatStore(opts: Pick<StoreEnv, "keepLegacy"> = {}): Promise<ChatStore> {
  if (made) return made;
  // (the chats read as the page's HTML was parsed: the store starts from them, its own connection still opening,
  //  used from its first write; else read here once it's open)
  const early = tookEarly ? (globalThis as { __sbChatsEarly?: Promise<Rec[] | null> }).__sbChatsEarly : undefined;
  // (an early read still waiting (another page holds the database): no longer than this page's own open waits before it
  //  falls back to localStorage)
  const initial = early ? await Promise.race([early, startChatStore().then(() => null)]).catch(() => null) : null;
  if (made) return made;
  const backend = Array.isArray(initial) ? lazyBackend(startChatStore) : await startChatStore();
  const s = await ChatStore.open({ backend, doubt: (at) => inDoubt(at, space), ...earlyEnv(), ...storages(), ...opts, ...(Array.isArray(initial) ? { initial } : {}) });
  return made ?? made1(s);
}
