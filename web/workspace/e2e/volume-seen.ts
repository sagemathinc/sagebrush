// The commitment this device first saw for each volume's key (volume-wrap.ts, FirstSeen), kept in this origin's
// IndexedDB: for each number a volume has one key, so an answer with another is refused, on every later visit too.
//
// - Never removed, and replaced only by VolumeKeys.known, once a later key of the volume's says what an earlier one was: the
//   first one kept stays, for whichever tab came first. "Reset this device" leaves
//   it as well: the volume's key doesn't change with the device's own keys, so forgetting it could only let another in.
// - Nothing secret: a commitment is a hash of the key's 64 random bytes, which the server holds as well.
// - A store that can't be read or written throws, and then no volume key opens: "not seen" is only ever an answer.
// - Its own database, not a store of device-keys.ts's: adding one there is an upgrade, which an older open tab blocks.
import type { FirstSeen } from "./volume-wrap.ts";
import { KEYED_VOLUME_ID } from "./volume-key.mjs";

const DB = "sagebrush-volume-seen-v1", STORE = "commitments";
/** an E2E account id (e2e-here.ts, e2eAccountOf) */
const ACCOUNT = /^[a-z2-7]{26}$/;
/** a base64url SHA-256: 43 characters, the last carrying 4 bits and 2 zero ones */
const COMMITMENT = /^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/;

let db: Promise<IDBDatabase> | undefined;
function open(): Promise<IDBDatabase> {
  if (db) return db;
  const mine: Promise<IDBDatabase> = new Promise((ok, no) => {
    const r = indexedDB.open(DB, 1); // (this may throw itself, where storage is blocked)
    r.onupgradeneeded = () => { r.result.createObjectStore(STORE); };
    r.onsuccess = () => {
      // (closed by the browser, or for another tab's newer version: the next call opens it afresh)
      r.result.onversionchange = () => { r.result.close(); db = undefined; };
      r.result.onclose = () => { db = undefined; };
      ok(r.result);
    };
    r.onerror = () => no(r.error);
  });
  // (one that failed isn't kept: the next call tries again)
  mine.catch(() => { if (db === mine) db = undefined; });
  return (db = mine);
}

const checked = (v: unknown): string => {
  if (typeof v !== "string" || !COMMITMENT.test(v)) throw new Error("This browser's record of a volume's key can't be read.");
  return v;
};
/** What is kept under `k`: null if there is no record. A cursor tells that from a damaged record holding `undefined`,
 *  which get() answers alike. `then` runs in the same transaction, and may write. */
function read(s: IDBObjectStore, k: string, then?: (found: { v: unknown } | null) => void): { found: { v: unknown } | null; request: IDBRequest } {
  const request = s.openCursor(IDBKeyRange.only(k)), out = { found: null as { v: unknown } | null, request };
  request.onsuccess = () => {
    const c = request.result;
    out.found = c ? { v: c.value } : null;
    then?.(out.found);
  };
  return out;
}

/** Whether a key of any of the account's volumes was ever seen here. */
export async function seenAny(account: string): Promise<boolean> {
  if (typeof account !== "string" || !ACCOUNT.test(account)) throw new Error("not an account's id");
  const s = (await open()).transaction(STORE, "readonly").objectStore(STORE);
  return new Promise((ok, no) => { const r = s.count(IDBKeyRange.bound(`${account}/`, `${account}0`, false, true)); r.onsuccess = () => ok(r.result > 0); r.onerror = () => no(r.error); });
}

/** The first-seen commitments of one account's volumes. */
export function firstSeen(account: string): FirstSeen {
  if (typeof account !== "string" || !ACCOUNT.test(account)) throw new Error("not an account's id");
  // (the first key's as it was before there were others)
  const slot = (vid: string, number = 1) => {
    if (typeof vid !== "string" || !KEYED_VOLUME_ID.test(vid)) throw new Error("not a volume's id");
    if (!Number.isSafeInteger(number) || number < 1) throw new Error("not a key's number");
    return number === 1 ? `${account}/${vid}` : `${account}/${vid}/${number}`;
  };
  return {
    async get(vid, number) {
      const k = slot(vid, number), s = (await open()).transaction(STORE, "readonly").objectStore(STORE);
      const found = await new Promise<{ v: unknown } | null>((ok, no) => { const r = read(s, k, ok); r.request.onerror = () => no(r.request.error); });
      return found && checked(found.v);
    },
    async keep(vid, commitment, number, may = () => true) {
      const k = slot(vid, number);
      if (typeof commitment !== "string" || !COMMITMENT.test(commitment)) throw new Error("not a commitment");
      // (read and written in one transaction, which no other tab's can come between. "strict": on the disk before the
      // volume is written under this key)
      const tx = (await open()).transaction(STORE, "readwrite", { durability: "strict" }), s = tx.objectStore(STORE), r = read(s, k, (found) => { if (found) return; if (may()) s.put(commitment, k); else tx.abort(); });
      await new Promise<void>((ok, no) => { tx.oncomplete = () => ok(); tx.onabort = () => no(tx.error ?? new Error("aborted")); });
      return r.found ? checked(r.found.v) : commitment;
    },
    async replace(vid, was, commitment, number, may = () => true) {
      const k = slot(vid, number);
      if (typeof commitment !== "string" || !COMMITMENT.test(commitment)) throw new Error("not a commitment");
      const tx = (await open()).transaction(STORE, "readwrite", { durability: "strict" }), s = tx.objectStore(STORE), r = read(s, k, (found) => { if (found?.v !== was) return; if (may()) s.put(commitment, k); else tx.abort(); });
      await new Promise<void>((ok, no) => { tx.oncomplete = () => ok(); tx.onabort = () => no(tx.error ?? new Error("aborted")); });
      if (r.found?.v !== was && r.found?.v !== commitment) throw new Error("this browser's record of a volume's key is another by now");
    },
  };
}
