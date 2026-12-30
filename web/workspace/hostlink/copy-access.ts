// What opens the copies of this browser's hosts' folders saved in Cloud (host/docs/drive.md): each paired host gives its
// folder's volume, password and place over its own encrypted connection (drive.access), and it's kept here so the copy
// opens while that host is off. In IndexedDB, sealed with an AES-GCM key made here that page scripts can use but never
// read (`extractable: false`, as the device key: device-key.ts says what that is worth). Gone with the host, and at a
// sign-out (sign-out.ts deletes the database). A copy opened with the account's keys instead (copy-keys.ts) leaves only how
// new it was here (`mark`), so that an older one is known for what it is on a later visit too. Anything that fails here only means the copy doesn't open.
import { deleteDb, HOST_COPIES_DB, HOSTS_KEY, linkEpoch, undoOnForget } from "./sign-out";

export type CopyAccess = {
  volume: string; password: string;
  /** the saved folder, and the host's home folder: absolute paths there */
  folder: string; home: string;
  /** the newest version of the copy this browser has seen, or the host says it saved */
  generation: number;
  /** …and that version's own time, inside it (an older host doesn't say): a site can put any number on an older one */
  at?: number;
  /** a version of it was opened here that says itself whose it is (host-copy.ts about) */
  about?: true;
};
/** Of a copy that was opened here without its host's word: which, how new, and what the host was called. */
export type Mark = { volume: string; generation: number; at: number; name: string };
type Row = { host: string; iv: Uint8Array; sealed: ArrayBuffer };
export type AccessStore = {
  get(host: string): Promise<CopyAccess | null>;
  put(host: string, a: CopyAccess): Promise<void>;
  /** a version of this copy was seen: kept if it's newer, and only while it's still this copy that's kept */
  saw(host: string, a: CopyAccess): Promise<void>;
  drop(host: string): Promise<void>;
  /** the newest that was seen here of a host's copy opened with the account's keys */
  marked(host: string): Promise<Mark | null>;
  mark(host: string, m: Mark): Promise<void>;
  /** only these hosts' are kept (and the marks) */
  keepOnly(hosts: Set<string>): Promise<void>;
};
const ALG = "AES-GCM", MARK = "seen:";
const isMark = (m: any): m is Mark => !!m && typeof m.volume === "string" && typeof m.name === "string" && Number.isSafeInteger(m.generation) && Number.isSafeInteger(m.at);
const whole = (a: any): a is CopyAccess => !!a && [a.volume, a.password, a.folder, a.home].every((x) => typeof x === "string" && x) && Number.isSafeInteger(a.generation) && (a.at === undefined || Number.isSafeInteger(a.at));

export function accessStore(name = HOST_COPIES_DB): AccessStore {
  // (opened for each use and closed after it: a sign-out in another tab waits for nobody to delete it)
  const run = async <T>(mode: IDBTransactionMode, f: (rows: IDBObjectStore, keys: IDBObjectStore) => IDBRequest<T>): Promise<T> => {
    const db = await new Promise<IDBDatabase>((ok, no) => {
      const r = indexedDB.open(name, 1);
      r.onupgradeneeded = () => { r.result.createObjectStore("rows", { keyPath: "host" }); r.result.createObjectStore("keys"); };
      r.onsuccess = () => ok(r.result);
      r.onerror = () => no(r.error);
    });
    try {
      const t = db.transaction(["rows", "keys"], mode), q = f(t.objectStore("rows"), t.objectStore("keys"));
      return await new Promise<T>((ok, no) => { t.oncomplete = () => ok(q.result); t.onerror = t.onabort = () => no(t.error ?? q.error); });
    } finally { db.close(); }
  };
  const theKey = () => run("readonly", (_r, k) => k.get("key") as IDBRequest<CryptoKey | undefined>);
  const makeKey = async (): Promise<CryptoKey> => {
    const had = await theKey();
    if (had) return had;
    const made = await crypto.subtle.generateKey({ name: ALG, length: 256 }, false, ["encrypt", "decrypt"]);
    // (two tabs at once: the first one's stays)
    await run("readwrite", (_r, k) => k.add(made, "key")).catch(() => {});
    return (await theKey())!;
  };
  // (whose row it is goes into the seal: one host's is never read as another's)
  const of = (host: string) => new TextEncoder().encode(host);
  const read = async <T = CopyAccess>(host: string, ok: (a: any) => boolean = whole): Promise<{ a: T; iv: Uint8Array; key: CryptoKey } | null> => {
    try {
      const row = await run("readonly", (r) => r.get(host) as IDBRequest<Row | undefined>), key = row && (await theKey());
      if (!row || !key) return null;
      const a = JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: ALG, iv: row.iv as BufferSource, additionalData: of(host) }, key, row.sealed)));
      return ok(a) ? { a, iv: row.iv, key } : null;
    } catch { return null; }
  };
  const seal = async (host: string, a: CopyAccess | Mark, key: CryptoKey): Promise<Row> => {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    return { host, iv, sealed: await crypto.subtle.encrypt({ name: ALG, iv, additionalData: of(host) }, key, new TextEncoder().encode(JSON.stringify(a))) };
  };
  /** the marks taken back, and all of it where there's no host */
  const unmark = async () => {
    for (const h of await run("readonly", (r) => r.getAllKeys()).catch(() => [])) if (String(h).startsWith(MARK)) await run("readwrite", (r) => r.delete(h));
    if (paired()?.size === 0) await deleteDb(name);
  };
  return {
    get: async (host) => (await read(host))?.a ?? null,
    async put(host, a) {
      // (signed out meanwhile, in this tab or another, or before this began: nothing is kept after it)
      const epoch = linkEpoch(), listed = paired();
      if (listed && !listed.has(host)) return;
      const was = (await read(host))?.a, row = await seal(host, was?.about && was.volume === a.volume ? { ...a, about: true } : a, await makeKey());
      if (linkEpoch() !== epoch) { if (paired()?.size === 0) await deleteDb(name); return; }
      await run("readwrite", (r) => r.put(row));
      const mine = () => { const now = paired(); return now ? this.keepOnly(now) : Promise.resolve(); };
      undoOnForget(() => void mine());
      // (whatever the count says: only a host still in the list keeps its row)
      await mine();
    },
    async saw(host, a) {
      // (written only over the row that was read: another tab, or the host's own word, may come between)
      for (let i = 0; i < 3; i++) {
        const was = await read(host);
        if (!was || was.a.volume !== a.volume || was.a.password !== a.password) return;
        const at = Math.max(was.a.at ?? -Infinity, a.at ?? -Infinity), generation = Math.max(was.a.generation, a.generation), about = was.a.about || a.about;
        if (generation === was.a.generation && at === (was.a.at ?? -Infinity) && about === was.a.about) return;
        const row = await seal(host, { ...was.a, generation, ...(at === -Infinity ? {} : { at }), ...(about ? { about } : {}) }, was.key);
        let done = false;
        await run("readwrite", (r) => {
          const q = r.get(host) as IDBRequest<Row | undefined>;
          q.onsuccess = () => { done = !q.result || q.result.iv.join() === was.iv.join(); if (q.result && done) r.put(row); };
          return q;
        });
        if (done) return;
      }
    },
    async drop(host) { await run("readwrite", (r) => r.delete(host)); await run("readwrite", (r) => r.delete(MARK + host)); },
    marked: async (host) => (await read<Mark>(MARK + host, isMark))?.a ?? null,
    async mark(host, m) {
      const epoch = linkEpoch();
      // (written only over the row that was read: another tab may have seen a later one meanwhile)
      for (let done = false, i = 0; !done && i < 10; i++) {
        const had = await read<Mark>(MARK + host, isMark), was = had?.a;
        const generation = was?.volume === m.volume ? Math.max(m.generation, was.generation) : m.generation;
        if (was && was.at >= m.at && was.volume === m.volume && was.generation === generation && was.name === m.name) return;
        const row = await seal(MARK + host, { ...m, generation, at: Math.max(m.at, was?.at ?? -Infinity) }, await makeKey());
        // (signed out meanwhile: nothing is kept after it)
        if (linkEpoch() !== epoch) { if (paired()?.size === 0) await deleteDb(name); return; }
        await run("readwrite", (r) => {
          const q = r.get(MARK + host) as IDBRequest<Row | undefined>;
          // (one that can't be read is written over, on the last try)
          q.onsuccess = () => { done = q.result?.iv.join() === had?.iv.join() || (!had && i === 9); if (done) r.put(row); };
          return q;
        });
      }
      undoOnForget(() => void unmark());
    },
    async keepOnly(hosts) {
      // (an empty list only if that's what is written: one that can't be read forgets nothing)
      if (!hosts.size && !paired()) return;
      // (none, and nothing of any: no database is made to look)
      const there = hosts.size ? null : await indexedDB.databases?.();
      if (there && !there.some((d) => d.name === name)) return;
      const all = await run("readonly", (r) => r.getAllKeys()).catch(() => []);
      if (!hosts.size && !all.some((h) => String(h).startsWith(MARK))) return void (await deleteDb(name));
      try { for (const h of all) if (!hosts.has(String(h)) && !String(h).startsWith(MARK)) await run("readwrite", (r) => r.delete(h)); } catch {}
    },
  };
}
/** The paired hosts; null: the list can't be read. */
const paired = (): Set<string> | null => { try { return new Set((JSON.parse(localStorage.getItem(HOSTS_KEY) ?? "[]") as ({ id: string } | null)[]).flatMap((x) => (x ? [x.id] : []))); } catch { return null; } };
