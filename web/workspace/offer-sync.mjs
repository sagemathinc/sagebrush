// (for the suites that turn on the notebook page's own sync, run by node or bun)
/** `b`'s workspace offered sync as a browser that synced before is (sync-pins.ts OFFER_KEY): one that never did isn't. */
export const offerSync = (b) => b.ev(`new Promise((ok) => {
  const r = indexedDB.open("sagebrush-workspace");
  // (no such database yet: not made here)
  r.onupgradeneeded = () => r.transaction.abort();
  r.onerror = () => ok(false);
  r.onsuccess = () => { const db = r.result, tx = db.transaction("meta", "readwrite"); tx.objectStore("meta").put(true, "offer-sync-in-tests"); tx.oncomplete = () => { db.close(); ok(true); }; tx.onabort = () => { db.close(); ok(false); }; };
})`);
