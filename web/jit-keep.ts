// Where the browser keeps the report of a check that found a wrong result (src/jit/auto.ts): in this browser's own
// storage. Nothing goes to the page or over the network, and no Python can read it back: a report has a function's
// source, and a notebook from someone else must not see another's. Where there is no storage (a sandboxed frame, a
// private window), the report is only in the session.
import { keep } from "../src/jit/auto";

const DB = "sagebrush-jit-reports";
/** The newest are kept, each cut to this many characters. */
const MOST = 20, LONGEST = 1 << 16;
type Report = { at: number; text: string };

/** Adds the report to the list, one record that a single transaction reads and writes. */
function store(text: string, at: number): Promise<void> {
  return new Promise((done, failed) => {
    const open = indexedDB.open(DB, 1);
    open.onupgradeneeded = () => { open.result.createObjectStore("reports"); };
    open.onerror = failed;
    open.onsuccess = () => {
      const db = open.result, tx = db.transaction("reports", "readwrite"), reports = tx.objectStore("reports");
      tx.oncomplete = tx.onabort = () => { db.close(); done(); };
      const before = reports.get("newest");
      before.onsuccess = () => {
        // (the same fault met again is one report)
        // (by their time, not their order here: another tab's cell can end, and store its older ones, after this one)
        const old = ((before.result ?? []) as Report[]).filter(r => r.text !== text || (at = Math.max(at, r.at), false));
        reports.put([...old, { at, text }].sort((a, b) => a.at - b.at).slice(-MOST), "newest");
      };
    };
  });
}

let last: Promise<void> = Promise.resolve();
keep.report = text => {
  if (typeof indexedDB === "undefined") return "_njit.report() shows the details";
  // (one after another, in their order; no event of the storage arrives before the running cell has ended)
  const at = Date.now();
  last = last.then(() => store(text.slice(0, LONGEST), at)).catch(() => {});
  return "_njit.report() shows the details, and this browser keeps a copy where its settings allow";
};
