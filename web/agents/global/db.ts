// Where the page's copy of the global records is kept: a database of its own (hostlink/sign-out.ts deletes it at a
// sign-out). Opened for each use and closed again, so a deletion never waits for a tab.
import { GLOBAL_DB, linkEpoch } from "../../workspace/hostlink/sign-out";
import type { Db, Row, Shard } from "./copy";

const req = <T>(r: IDBRequest<T>) => new Promise<T>((resolve, reject) => { r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
export function browserDb(): Db & { get(ids: string[]): Promise<Row[]> } {
  const epoch = linkEpoch();
  async function use<T>(mode: IDBTransactionMode, run: (s: (n: string) => IDBObjectStore) => Promise<T>): Promise<T> {
    // (signed out since: nothing is written, nor the database made again)
    if (linkEpoch() !== epoch) throw new Error("signed out");
    const r = indexedDB.open(GLOBAL_DB, 1);
    r.onupgradeneeded = () => { for (const n of ["records", "shards"]) r.result.createObjectStore(n, { keyPath: n === "records" ? "id" : "name" }); r.result.createObjectStore("meta"); };
    const db = await req(r);
    try {
      if (linkEpoch() !== epoch) throw new Error("signed out");
      const t = db.transaction(["records", "shards", "meta"], mode), done = new Promise<void>((ok, no) => { t.oncomplete = () => ok(); t.onabort = t.onerror = () => no(t.error ?? new Error("it couldn't be saved in this browser")); });
      done.catch(() => {});
      const out = await run((n) => t.objectStore(n));
      await done;
      return out;
    } finally { db.close(); }
  }
  return {
    load: () => use("readwrite", async (s) => {
      let id = (await req(s("meta").get("id"))) as string | undefined;
      if (!id) { id = `page-${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`; await req(s("meta").put(id, "id")); }
      return { id, rows: (await req(s("records").getAll())) as Row[] };
    }),
    put: (rows, shards = [], gone) => use("readwrite", async (s) => { for (const r of rows) s("records").put(r); for (const x of shards) s("shards").put(x); if (gone) s("shards").delete(gone); }),
    shards: () => use("readonly", async (s) => (await req(s("shards").getAll())) as Shard[]),
    told: (next) => use(next === undefined ? "readonly" : "readwrite", async (s) => (next === undefined ? req(s("meta").get("told")) : req(s("meta").put(next, "told")))),
    get: (ids) => use("readonly", async (s) => (await Promise.all(ids.map((id) => req(s("records").get(id))))).filter(Boolean) as Row[]),
  };
}
