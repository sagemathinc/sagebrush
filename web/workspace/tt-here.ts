// What the senders of versions share (my-files-versions.ts, web/agents/host-timetravel.ts): this browser's own histories, and
// what is worked out off the page's own thread.
import type { FromWorker, ToWorker } from "../timetravel/worker";
import { openBoardHistoryDb, openHistoryDb } from "../notebook/stores.js";
import type { Histories, SenderOptions } from "./tt-sender";
import type { Opened } from "./tt-snap";

/** A connection to each kept while it can be used (closed for another tab's change of the database, stores.js, it's opened
 *  anew). */
const kept = (open: () => Promise<unknown>) => {
  let db: Promise<IDBDatabase | null> | null = null;
  const usable = (d: IDBDatabase | null) => { try { return !!d && !!d.transaction("history", "readonly"); } catch { return false; } };
  return { async open() { if (!db || !usable(await db)) db = open() as Promise<IDBDatabase | null>; return db; } };
};
export const HISTORIES: Histories = [kept(() => openHistoryDb()), kept(() => openBoardHistoryDb())];
/** Something asked of the worker once (web/timetravel/worker.ts), which is in the bundle at `src` (sagebrush-tt.js). */
function asWorker(src: URL, m: ToWorker, get?: Opened["get"]): Promise<any> {
  const w = new Worker(src, { type: "module" });
  return new Promise((ok, no) => { w.onmessage = (ev) => ("get" in ev.data ? void give(w, ev.data, get!) : "error" in ev.data ? no(new Error(ev.data.error)) : ok(ev.data)); w.onerror = (ev) => no(new Error(ev.message || "the history's worker stopped")); w.postMessage(m); }).finally(() => w.terminate());
}
/** (the files of a history that it asks for: none, if they have changed) */
async function give(w: Worker, { get: names, n }: Extract<FromWorker, { get: string[] }>, get: Opened["get"]) {
  let m: ToWorker;
  try { m = { got: n, files: await get(names) }; } catch (e) { m = { got: n, files: null, why: (e as Error)?.name === "Changed" ? "changed" : String((e as Error)?.message ?? e) }; }
  w.postMessage(m);
}
/** TtSender's `snapshot`. */
export const snapBy = (src: () => URL): NonNullable<SenderOptions["snapshot"]> => async (kind, o, late) => (await asWorker(src(), { snap: { parts: o.parts, snaps: o.snaps }, kind, late }, o.get)).snap;
/** TtSender's `lines`. */
export const linesBy = (src: () => URL): NonNullable<SenderOptions["lines"]> => (kind, all, fresh, since, left, other) => asWorker(src(), { lines: { kind, all, fresh, since, left, other } });
