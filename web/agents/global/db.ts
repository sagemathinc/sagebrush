// Where the page's copy of the global records is kept: a database of its own (hostlink/sign-out.ts deletes it at a
// sign-out). Opened for each use and closed again, so a deletion never waits for a tab.
import { GLOBAL_DB, linkEpoch } from "../../workspace/hostlink/sign-out";
import { openDb } from "../../board/idb-open";
import { Gone, type Lived, livedAt } from "../../../host/src/global/records";
import type { Db, Row } from "./copy";

const req = <T>(r: IDBRequest<T>) => new Promise<T>((resolve, reject) => { r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
export function browserDb(): Db & { get(ids: string[]): Promise<Row[]> } {
  const epoch = linkEpoch();
  async function use<T>(mode: IDBTransactionMode, run: (s: (n: string) => IDBObjectStore) => Promise<T>): Promise<T> {
    // (signed out since: nothing is written, nor the database made again)
    if (linkEpoch() !== epoch) throw new Error("signed out");
    // (one that's never answered ends: an agent, or the Memory window, waits for this)
    const db = await openDb(GLOBAL_DB, 1, (d) => { d.createObjectStore("records", { keyPath: "id" }); d.createObjectStore("meta"); });
    try {
      if (linkEpoch() !== epoch) throw new Error("signed out");
      // (done once it is on the disk: what takes the place of something else is stored before that goes)
      const t = db.transaction(["records", "meta"], mode, { durability: "strict" }), done = new Promise<void>((ok, no) => { t.oncomplete = () => ok(); t.onabort = t.onerror = () => no(t.error ?? new Error("it couldn't be saved in this browser")); });
      done.catch(() => {});
      const out = await run((n) => t.objectStore(n));
      await done;
      return out;
    } finally { db.close(); }
  }
  const went = async (s: (n: string) => IDBObjectStore, f: (g: Gone) => void) => { const g = new Gone(((await req(s("meta").get("gone"))) as [string, string[]][] | undefined) ?? []); f(g); s("meta").put(g.list(), "gone"); };
  return {
    load: () => use("readwrite", async (s) => {
      let id = (await req(s("meta").get("id"))) as string | undefined;
      if (!id) { id = `page-${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`; await req(s("meta").put(id, "id")); }
      return { id, rows: (await req(s("records").getAll())) as Row[], lived: (await req(s("meta").get("lived"))) as Lived | undefined, gone: (await req(s("meta").get("gone"))) as [string, string[]][] | undefined };
    }),
    put: (rows, back = []) => use("readwrite", async (s) => { for (const r of rows) s("records").put(r); if (back.length) await went(s, (g) => { for (const of of back) g.back(of); }); }),
    remove: (ids, gone = []) => use("readwrite", async (s) => { for (const id of ids) s("records").delete(id); if (gone.length) await went(s, (g) => { for (const [of, l] of gone) g.add(of, l); }); }),
    lived: (now) => use("readwrite", async (s) => { const was = (await req(s("meta").get("lived"))) as Lived | undefined, is = was ? livedAt(was, now) : { lived: 0, wall: now }; s("meta").put(is, "lived"); return is; }),
    told: (next) => use(next === undefined ? "readonly" : "readwrite", async (s) => (next === undefined ? req(s("meta").get("told")) : req(s("meta").put(next, "told")))),
    roomed: () => use("readonly", async (s) => ((await req(s("meta").get("roomed"))) as string[] | undefined) ?? []),
    drop: (ids, roomed) => use("readwrite", async (s) => { for (const id of ids) s("records").delete(id); s("meta").put(roomed, "roomed"); }),
    get: (ids) => use("readonly", async (s) => (await Promise.all(ids.map((id) => req(s("records").get(id))))).filter(Boolean) as Row[]),
  };
}
