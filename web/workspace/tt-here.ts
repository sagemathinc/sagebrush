// What the senders of versions share (my-files-versions.ts, web/agents/host-timetravel.ts): this browser's own histories, and
// what is worked out off the page's own thread.
import type { ToWorker } from "../timetravel/worker";
import { openBoardHistoryDb, openHistoryDb } from "../notebook/stores.js";
import type { Histories, SenderOptions } from "./tt-sender";

/** A connection to each kept while it can be used (closed for another tab's change of the database, stores.js, it's opened
 *  anew). */
const kept = (open: () => Promise<unknown>) => {
  let db: Promise<IDBDatabase | null> | null = null;
  const usable = (d: IDBDatabase | null) => { try { return !!d && !!d.transaction("history", "readonly"); } catch { return false; } };
  return { async open() { if (!db || !usable(await db)) db = open() as Promise<IDBDatabase | null>; return db; } };
};
export const HISTORIES: Histories = [kept(() => openHistoryDb()), kept(() => openBoardHistoryDb())];
/** Something asked of the worker once (web/timetravel/worker.ts), which is in the bundle at `src` (sagebrush-tt.js). */
function asWorker(src: URL, m: ToWorker): Promise<any> {
  const w = new Worker(src, { type: "module" });
  return new Promise((ok, no) => { w.onmessage = (ev) => ("error" in ev.data ? no(new Error(ev.data.error)) : ok(ev.data)); w.onerror = (ev) => no(new Error(ev.message || "the history's worker stopped")); w.postMessage(m); }).finally(() => w.terminate());
}
/** TtSender's `lines`. */
export const linesBy = (src: () => URL): NonNullable<SenderOptions["lines"]> => (kind, all, fresh, since, left) => asWorker(src(), { lines: { kind, all, fresh, since, left } });
