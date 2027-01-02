// The page of test-account-box.mjs.
import * as K from "./account-box";
import { openSealed, sealNew } from "../sealed-x25519";
const run = (f: string, ...a: unknown[]) => new Promise<any>((ok, no) => {
  const r = indexedDB.open("box-test", 1);
  r.onupgradeneeded = () => { r.result.createObjectStore("devices"); };
  r.onerror = () => no(r.error);
  r.onsuccess = () => {
    const tx = r.result.transaction("devices", "readwrite"), q = (tx.objectStore("devices") as any)[f](...a);
    tx.oncomplete = () => { r.result.close(); ok(q.result); };
    tx.onabort = tx.onerror = () => { r.result.close(); no(tx.error); };
  };
});
Object.assign(window, { K, S: { openSealed, sealNew }, row: (k: string) => run("get", k), keep: (k: string, v: unknown) => run("put", v, k), ready: true });
