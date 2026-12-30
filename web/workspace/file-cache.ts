// The files of another place (a paired host) this browser read lately, kept in it (IndexedDB), so a file opened again
// shows at once, before the place has answered, or while it can't be reached. What's kept is never taken for what the
// place has: each entry carries the version it was read as, the page asks the place for the version it has now as soon
// as it has shown the kept text, and reads the file again if they differ; and every write is based on the kept version
// (writeIfUnchanged), so text typed over an old copy is a conflict the person is asked about, never written over newer.
//
// The browser's tabs share it: the copies are in the database only, none in a tab's memory, so what one tab read, wrote,
// let go or forgot is so for each. Every step is one transaction, and one that only opens a file never writes its bytes.
//
// Bounded: FILE_MAX a file, TOTAL_MAX and COUNT_MAX in all, the least recently opened let go first. Forgetting the
// place forgets its files here (keepOnly, with the places still known). Anything that fails here (no IndexedDB, a full
// disk) only means the file is read from its place, as it was before. A sign-out deletes the database (sign-out.ts).
// While nobody is signed in here, or it isn't certain who is, none of it is given, in any tab, and none of it deleted.
import { openDb, within } from "../board/idb-open";
import { dropBy, writerOf } from "./hostlink/chat-cache";
import { copyHidden, deleteDb, HOST_FILES_DB, linkEpoch } from "./hostlink/sign-out";

export type Kept = { bytes: Uint8Array; version: string; sha256: string; /** when it was read or written there */ seen?: number };
export interface FileCache {
  get(place: string, path: string): Promise<Kept | null>;
  /** the file as the place has it, as read or written just now */
  put(place: string, path: string, k: Kept): void;
  /** the file, or the folder and everything under it, isn't as it was */
  drop(place: string, path: string): void;
  /** only these places' files are kept: the others' forgotten */
  keepOnly(places: Set<string>): Promise<void>;
}
export const FILE_MAX = 8 << 20, TOTAL_MAX = 64 << 20, COUNT_MAX = 300;
/** how long an open waits for what's kept (then none does, till the database has answered): it never holds a file */
export const READ_WAIT_MS = 1_000;

type Row = Kept & { place: string; path: string };
/** a file kept, without its bytes: when it was last opened, and its size */
type Seen = { place: string; path: string; at: number; size: number };
/** What the cache is kept in, by [place, path]; each of these whole or not at all. Only `put` makes the database. */
export type Rows = {
  /** the file, if it's kept: opened now, at `at` */
  get(place: string, path: string, at: number): Promise<Row | undefined>;
  /** `by`, asked as the write begins: whose it is; null, and nothing is written */
  put(r: Row, at: number, by: () => string | null): Promise<unknown>;
  del(place: string, path: string): Promise<unknown>;
  seen(): Promise<Seen[]>;
  /** what was written with this id gone */
  dropBy(by: string): void;
  /** all of it gone */
  clear(): Promise<unknown>;
};

/** The rows in IndexedDB: the files, and beside them when each was last opened (so listing them reads no file). */
export function idbRows(name = HOST_FILES_DB): Rows {
  let db: IDBDatabase | null = null;
  const STORES = ["files", "seen"];
  /** the database; without `make`, null where there is none, and none is made */
  const open = async (make: boolean) => {
    if (db) return db;
    let none = false;
    try {
      const d: IDBDatabase = await openDb(name, 2, (d, old, t) => {
        if (!old && !make) { none = true; t.abort(); return; }
        for (const s of [...d.objectStoreNames]) d.deleteObjectStore(s);
        for (const s of STORES) d.createObjectStore(s, { keyPath: ["place", "path"] });
      }, () => { if (db === d) db = null; });
      return (db = d);
    } catch (e) { if (none) return null; throw e; }
  };
  const run = async <T>(make: boolean, mode: IDBTransactionMode, f: (files: IDBObjectStore, seen: IDBObjectStore) => IDBRequest<T>): Promise<T | undefined> => {
    const d = await open(make);
    if (!d) return undefined;
    let t: IDBTransaction;
    // (closed by the browser meanwhile: opened again by the next)
    try { t = d.transaction(STORES, mode); } catch (e) { if (db === d) db = null; throw e; }
    const q = f(t.objectStore("files"), t.objectStore("seen"));
    return new Promise((ok, no) => { t.oncomplete = () => ok(q.result); t.onerror = t.onabort = () => no(t.error ?? q.error); });
  };
  return {
    get: (place, path, at) => run(false, "readwrite", (files, seen) => {
      const q = files.get([place, path]) as IDBRequest<Row | undefined>;
      q.onsuccess = () => {
        if (!q.result) return;
        const s = seen.get([place, path]) as IDBRequest<Seen | undefined>;
        s.onsuccess = () => { if (s.result) seen.put({ ...s.result, at }); };
      };
      return q;
    }),
    put: (r, at, by) => run(true, "readwrite", (files, seen) => { const w = by(); if (w === null) throw new Error("signed out"); seen.put({ place: r.place, path: r.path, at, size: r.bytes.length, by: w }); return files.put(r); }),
    del: (place, path) => run(false, "readwrite", (files, seen) => { seen.delete([place, path]); return files.delete([place, path]); }),
    seen: async () => (await run(false, "readonly", (_, seen) => seen.getAll() as IDBRequest<Seen[]>)) ?? [],
    dropBy: (by) => dropBy(name, "files", by),
    clear: () => deleteDb(name),
  };
}

const writer = writerOf(HOST_FILES_DB);
/** `hidden`: they are out of sight now (sign-out.ts copyHidden), asked as they're asked for and again as they are given. */
export function fileCache(rows: Rows = idbRows(), now: () => number = Date.now, hidden: () => boolean = () => false): FileCache {
  // (the places still known, once said: nothing is kept or given of another, whatever was still on its way)
  let known: Set<string> | null = null;
  const may = (place: string) => known?.has(place) !== false;
  // (one step after another, as they were asked for; `held`: the bytes waiting to be kept, bounded too where the
  //  database doesn't answer; `slow`: it hasn't, so nobody waits for it)
  let last: Promise<unknown> = Promise.resolve(), held = 0, slow = false;
  const next = <T>(f: () => Promise<T>): Promise<T> => { const p = last.then(f); last = p.then(() => { slow = false; }, () => { slow = false; }); return p; };
  const quiet = (p: Promise<unknown>) => void p.catch(() => {});
  const letGo = async (which: (r: Seen) => boolean) => { for (const r of await rows.seen()) if (which(r)) await rows.del(r.place, r.path); };
  const trim = async () => {
    const all = (await rows.seen()).sort((a, b) => b.at - a.at);
    let n = 0, total = 0;
    for (const r of all) if (++n > COUNT_MAX || (total += r.size) > TOTAL_MAX) await rows.del(r.place, r.path);
  };
  return {
    async get(place, path) {
      if (slow || hidden() || !may(place)) return null;
      const asked = next(async () => (may(place) && !hidden() ? await rows.get(place, path, now()) : undefined)).then((r) => r ?? null, () => null);
      const r = await within<Row | null | "late">(asked, READ_WAIT_MS, "late");
      if (r === "late") { slow = true; return null; }
      return r && !hidden() && may(place) && r.bytes instanceof Uint8Array && typeof r.version === "string" ? { bytes: r.bytes, version: r.version, sha256: r.sha256, seen: r.seen } : null;
    },
    put(place, path, k) {
      const size = k.bytes.length;
      if (size > FILE_MAX || held > TOTAL_MAX) { this.drop(place, path); return; }
      // (a sign-out meanwhile, in this tab or another, forgot these copies (sign-out.ts): none is written after it)
      const epoch = linkEpoch(), r: Row = { place, path, bytes: k.bytes.slice(), version: k.version, sha256: k.sha256, seen: now() };
      held += size;
      quiet(next(async () => { if (may(place) && linkEpoch() === epoch) { await rows.put(r, now(), () => (linkEpoch() === epoch && may(place) ? writer(rows, epoch) : null)); await trim(); } }).finally(() => { held -= size; }));
    },
    drop(place, path) {
      const under = path === "/" ? "/" : path + "/";
      quiet(next(() => letGo((r) => r.place === place && (r.path === path || r.path.startsWith(under)))));
    },
    async keepOnly(places) {
      known = places;
      // (all of it at once, nothing waited for; nor is anything made for that)
      if (!places.size) { await rows.clear(); return; }
      await next(() => letGo((r) => !places.has(r.place))).catch(() => {});
    },
  };
}

let hosts: FileCache | null = null;
/** The paired hosts' files, the page's one cache of them (nothing is opened or made for having it). */
export const hostFiles = (): FileCache => (hosts ??= fileCache(idbRows(), Date.now, copyHidden));
