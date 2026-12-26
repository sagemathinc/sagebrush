// Where the page's copy of the global records is kept: a database of its own (hostlink/sign-out.ts deletes it at a
// sign-out). Opened for each use and closed again, so a deletion never waits for a tab.
import { copyHidden, GLOBAL_DB, linkEpoch, ownerNow } from "../../workspace/hostlink/sign-out";
import { openDb } from "../../board/idb-open";
import type { Db, Row } from "./copy";
import { type Stores, storedIn } from "./stored";

const req = <T>(r: IDBRequest<T>) => new Promise<T>((resolve, reject) => { r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
export function browserDb(): Db {
  const epoch = linkEpoch();
  let whose = ownerNow();
  /** It's open to nobody now, or somebody else's: nothing is read, written, or made again. Asked of the storage at each use,
   *  as the page hears of it a moment later (page/signed-out.ts), a tab behind much later. One that was nobody's may become
   *  an account's (page/global.ts asks whose it is). */
  function mayUse() {
    const o = ownerNow();
    if (linkEpoch() !== epoch || (whose !== null && o !== whose)) throw new Error("signed out");
    whose = o;
    if (copyHidden()) throw new Error("it isn't certain here who is signed in, or nobody is");
  }
  async function use<T>(write: boolean, run: (s: Stores) => Promise<T>): Promise<T> {
    mayUse();
    // (one that's never answered ends: an agent, or the Memory window, waits for this)
    const db = await openDb(GLOBAL_DB, 1, (d) => { d.createObjectStore("records", { keyPath: "id" }); d.createObjectStore("meta"); });
    try {
      mayUse();
      // (done once it's on the disk: a host is told that this browser has what it gave)
      const t = db.transaction(["records", "meta"], write ? "readwrite" : "readonly", { durability: "strict" }), done = new Promise<void>((ok, no) => { t.oncomplete = () => ok(); t.onabort = t.onerror = () => no(t.error ?? new Error("it couldn't be saved in this browser")); });
      done.catch(() => {});
      const of = (n: string) => { const o = t.objectStore(n); return { get: (k: string) => req(o.get(k)), put: (v: unknown, k?: string) => void o.put(v, k), delete: (k: string) => void o.delete(k), all: () => req(o.getAll()) as Promise<Row[]> }; };
      let out: T;
      // (all of it or nothing)
      try { out = await run({ records: of("records"), meta: of("meta") }); } catch (e) { try { t.abort(); } catch {} throw e; }
      await done;
      // (what was written is there: that is said as it is)
      if (!write) mayUse();
      return out;
    } finally { db.close(); }
  }
  return storedIn(use, () => `page-${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`);
}
