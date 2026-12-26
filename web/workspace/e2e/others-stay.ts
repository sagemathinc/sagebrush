// After a recovery, the person says which of the account's other browsers stay (whoever has a lost one could still open what
// is sent before it is removed). Until then nothing of the account's is opened or sent from this browser: a mark by the E2E
// account's id (e2e-here.ts e2eAccountOf), set before the recovery's request goes out, so that a reload, another tab, or an
// answer that got lost doesn't pass it by. A module of its own, for whatever has to wait on it.
//
// - It is in IndexedDB, as the keys are: a browser that can't keep it can't keep them either, and then there is no recovery
//   (localStorage can be full while the keys are stored). A store that can't be read throws: "said" is only ever an answer.
// - Only the person's choice ends it, or an approval of this browser. Without keys here it does nothing, so it stays when
//   they are forgotten, or a code was wrong: another tab may be in a recovery, or one whose answer was lost may be stored yet.
// - Its own database, not a store of device-keys.ts's: adding one there is an upgrade, which an older open tab blocks.
const DB = "sagebrush-e2e-others-v1", STORE = "unsaid", TOLD = "sagebrush-e2e-others";

/** `f` in a transaction of its own, on the disk once this returns if it wrote. */
async function using<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await new Promise<IDBDatabase>((ok, no) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => { r.result.createObjectStore(STORE); };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
  try {
    const tx = db.transaction(STORE, mode, { durability: "strict" }), r = f(tx.objectStore(STORE));
    await new Promise<void>((ok, no) => { tx.oncomplete = () => ok(); tx.onabort = () => no(tx.error ?? new Error("aborted")); });
    return r.result;
  } finally { db.close(); }
}

/** Whether which of `account`'s other browsers stay is still to be said in this browser. */
export async function othersUnsaid(account: string): Promise<boolean> { return (await using("readonly", (s) => s.count(account))) > 0; }
/** It is to be said from now on (`true`: before a recovery's request is sent), or was said. */
export async function setOthersUnsaid(account: string, unsaid: boolean): Promise<void> {
  await using<unknown>("readwrite", (s) => (unsaid ? s.put(1, account) : s.delete(account)));
  const c = new BroadcastChannel(TOLD);
  c.postMessage(account);
  c.close();
}
/** `f` whenever that was set for `account`, in this tab or another of this browser; returns how to stop. */
export function onOthersUnsaid(account: string, f: (unsaid: boolean) => void): () => void {
  const c = new BroadcastChannel(TOLD);
  let over = false;
  c.onmessage = (e) => { if (e.data === account) othersUnsaid(account).then((x) => { if (!over) f(x); }, (e) => console.warn("e2e: others", e)); };
  return () => { over = true; c.close(); };
}
