// Where the page's copy of the global records is kept: a database of its own (hostlink/sign-out.ts deletes it at a
// sign-out). Opened for each use and closed again, so a deletion never waits for a tab. Whether it may be used is asked
// around each use, and in it (stored.ts, guarded).
import { BEGUN, begunNow, GLOBAL_DB } from "../../workspace/hostlink/sign-out";
import { openDb } from "../../board/idb-open";
import type { Row } from "./copy";
import type { Use } from "./stored";

const req = <T>(r: IDBRequest<T>) => new Promise<T>((resolve, reject) => { r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
export const inBrowser: Use = async (write, run) => {
  // (one that's never answered ends: an agent, or the Memory window, waits for this)
  const db = await openDb(GLOBAL_DB, 1, (d) => { d.createObjectStore("records", { keyPath: "id" }); const who = begunNow(), m = d.createObjectStore("meta"); if (who !== null) m.put(who, BEGUN); });
  try {
    // (done once it's on the disk: a host is told that this browser has what it gave)
    const t = db.transaction(["records", "meta"], write ? "readwrite" : "readonly", { durability: "strict" }), done = new Promise<void>((ok, no) => { t.oncomplete = () => ok(); t.onabort = t.onerror = () => no(t.error ?? new Error("it couldn't be saved in this browser")); });
    done.catch(() => {});
    const of = (n: string) => { const o = t.objectStore(n); return { get: (k: string) => req(o.get(k)), put: (v: unknown, k?: string) => void o.put(v, k), delete: (k: string) => void o.delete(k), all: () => req(o.getAll()) as Promise<Row[]> }; };
    let out: Awaited<ReturnType<typeof run>>;
    // (all of it or nothing)
    try { out = await run({ records: of("records"), meta: of("meta") }); } catch (e) { try { t.abort(); } catch {} throw e; }
    await done;
    return out;
  } finally { db.close(); }
};
export const newPageId = () => `page-${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`;
