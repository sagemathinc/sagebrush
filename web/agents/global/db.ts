// Where the page's copy of the global records is kept: a database of its own (hostlink/sign-out.ts deletes it at a
// sign-out). Opened for each use and closed again, so a deletion never waits for a tab.
import { GLOBAL_DB, linkEpoch } from "../../workspace/hostlink/sign-out";
import { openDb } from "../../board/idb-open";
import type { Db, Row } from "./copy";

const req = <T>(r: IDBRequest<T>) => new Promise<T>((resolve, reject) => { r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
/** When a look found nothing written here (index.ts): by the clock, by the page's own, and which page. */
export type Settled = { at: number; own: number; page: string };
export function browserDb(): Db & { get(ids: string[]): Promise<Row[]>; settled(next?: Settled): Promise<Settled | undefined> } {
  const epoch = linkEpoch();
  async function use<T>(mode: IDBTransactionMode, run: (s: (n: string) => IDBObjectStore) => Promise<T>): Promise<T> {
    // (signed out since: nothing is written, nor the database made again)
    if (linkEpoch() !== epoch) throw new Error("signed out");
    // (one that's never answered ends: an agent, or the Memory window, waits for this)
    const db = await openDb(GLOBAL_DB, 1, (d) => { d.createObjectStore("records", { keyPath: "id" }); d.createObjectStore("meta"); });
    try {
      if (linkEpoch() !== epoch) throw new Error("signed out");
      const t = db.transaction(["records", "meta"], mode), done = new Promise<void>((ok, no) => { t.oncomplete = () => ok(); t.onabort = t.onerror = () => no(t.error ?? new Error("it couldn't be saved in this browser")); });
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
      return { id, rows: (await req(s("records").getAll())) as Row[], back: (await req(s("meta").get("back"))) as number | undefined };
    }),
    setBack: (ms) => use("readwrite", async (s) => { s("meta").put(ms, "back"); }),
    put: (rows, edit) => use("readwrite", async (s) => {
      const next = edit?.(await req(s("meta").get("gone")));
      for (const r of rows) s("records").put(r);
      if (next) s("meta").put(next, "gone");
    }),
    told: (next) => use(next === undefined ? "readonly" : "readwrite", async (s) => (next === undefined ? req(s("meta").get("told")) : req(s("meta").put(next, "told")))),
    settled: (next) => use(next ? "readwrite" : "readonly", async (s) => { if (!next) return req(s("meta").get("settled")); s("meta").put(next, "settled"); }),
    gone: () => use("readonly", async (s) => req(s("meta").get("gone"))),
    drop: (ids, edit) => use("readwrite", async (s) => {
      const next = edit(await req(s("meta").get("gone")));
      for (const id of ids) s("records").delete(id);
      s("meta").put(next, "gone");
    }),
    get: (ids) => use("readonly", async (s) => (await Promise.all(ids.map((id) => req(s("records").get(id))))).filter(Boolean) as Row[]),
  };
}
