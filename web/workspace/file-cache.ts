// The files of another place (a paired host) this browser read lately, kept in it (IndexedDB), so a file opened again
// shows at once, before the place has answered, or while it can't be reached. What's kept is never taken for what the
// place has: each entry carries the version it was read as, the page asks the place for the version it has now as soon
// as it has shown the kept text, and reads the file again if they differ; and every write is based on the kept version
// (writeIfUnchanged), so text typed over an old copy is a conflict the person is asked about, never written over newer.
//
// Bounded: FILE_MAX a file, TOTAL_MAX and COUNT_MAX in all, the least recently opened let go first. Forgetting the
// place forgets its files here (keepOnly, with the places still known). Anything that fails here (no IndexedDB, a full
// disk) only means the file is read from its place, as it was before.
export type Kept = { bytes: Uint8Array; version: string; sha256: string };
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
/** how long an open waits for what's kept to be read (once a page): a database that doesn't answer never holds a file */
export const READ_WAIT_MS = 1_000;

type Row = Kept & { place: string; path: string; at: number };
/** what the cache is kept in: rows by [place, path] */
export type Rows = { all(): Promise<Row[]>; put(r: Row): Promise<void>; del(place: string, path: string): Promise<void> };

/** The rows in IndexedDB. */
export function idbRows(name = "sagebrush-place-files-v1"): Rows {
  let db: Promise<IDBDatabase> | null = null;
  const open = () => (db ??= new Promise<IDBDatabase>((ok, no) => {
    const r = indexedDB.open(name, 1);
    r.onupgradeneeded = () => void r.result.createObjectStore("files", { keyPath: ["place", "path"] });
    r.onsuccess = () => { r.result.onversionchange = () => { r.result.close(); db = null; }; ok(r.result); };
    r.onerror = () => no(r.error);
  }).catch((e) => { db = null; throw e; }));
  const run = async <T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> => {
    const t = (await open()).transaction("files", mode), q = f(t.objectStore("files"));
    return new Promise((ok, no) => { t.oncomplete = () => ok(q.result); t.onerror = t.onabort = () => no(t.error ?? q.error); });
  };
  return {
    all: () => run("readonly", (s) => s.getAll() as IDBRequest<Row[]>),
    put: async (r) => void (await run("readwrite", (s) => s.put(r))),
    del: async (place, path) => void (await run("readwrite", (s) => s.delete([place, path]))),
  };
}

export function fileCache(rows: Rows = idbRows(), now: () => number = Date.now): FileCache {
  const mem = new Map<string, Row>(); // (oldest first)
  const key = (place: string, path: string) => JSON.stringify([place, path]);
  let total = 0;
  const out = (k: string) => { const r = mem.get(k); if (r) { mem.delete(k); total -= r.bytes.length; } return r; };
  const into = (r: Row) => { const k = key(r.place, r.path); out(k); mem.set(k, r); total += r.bytes.length; };
  const quiet = (p: Promise<unknown>) => void p.catch(() => {});
  const trim = () => { while (mem.size > COUNT_MAX || total > TOTAL_MAX) { const r = out(mem.keys().next().value!)!; quiet(rows.del(r.place, r.path)); } };
  // (what's kept, read once; a file read from its place meanwhile is newer than what this finds. `gone`: dropped before
  //  this had read it)
  const gone: ((r: Row) => boolean)[] = [];
  let read = false;
  const ready = (async () => {
    let all: Row[] = [];
    let t: ReturnType<typeof setTimeout> | undefined;
    try { all = await Promise.race([rows.all(), new Promise<Row[]>((ok) => { t = setTimeout(() => ok([]), READ_WAIT_MS); })]); } catch {}
    clearTimeout(t);
    const newer = [...mem.values()];
    mem.clear(); total = 0;
    for (const r of all.sort((a, b) => a.at - b.at)) if (r?.bytes instanceof Uint8Array && typeof r.version === "string" && !gone.some((f) => f(r))) into(r);
    for (const r of newer) into(r);
    read = true;
    trim();
  })();
  const dropAll = (which: (r: Row) => boolean) => {
    if (!read) gone.push(which);
    const del: Promise<void>[] = [];
    for (const [k, r] of [...mem]) if (which(r)) { out(k); del.push(rows.del(r.place, r.path)); }
    return del;
  };
  return {
    async get(place, path) {
      await ready;
      const r = mem.get(key(place, path));
      if (!r) return null;
      r.at = now();
      into(r);
      quiet(rows.put(r));
      // (a copy: what the page does with its bytes never changes what's kept)
      return { bytes: r.bytes.slice(), version: r.version, sha256: r.sha256 };
    },
    put(place, path, k) {
      if (k.bytes.length > FILE_MAX) { this.drop(place, path); return; }
      const r: Row = { place, path, at: now(), bytes: k.bytes.slice(), version: k.version, sha256: k.sha256 };
      into(r);
      quiet(rows.put(r));
      if (read) trim();
    },
    drop(place, path) {
      const under = path === "/" ? "/" : path + "/", which = (r: Row) => r.place === place && (r.path === path || r.path.startsWith(under));
      for (const p of dropAll(which)) quiet(p);
      // (kept, but not read yet: taken out of the rows once they are)
      if (!read) quiet(ready.then(async () => { for (const r of await rows.all()) if (which(r) && !mem.has(key(r.place, r.path))) await rows.del(r.place, r.path); }));
    },
    async keepOnly(places) {
      await ready;
      await Promise.all(dropAll((r) => !places.has(r.place))).catch(() => {});
    },
  };
}
