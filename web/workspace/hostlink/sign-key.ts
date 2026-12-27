// This browser's signing key, beside its device key (device-key.ts), which is for the channel only (X25519) and can't sign:
// ECDSA P-256, made by WebCrypto with `extractable: false`, kept in the same database, so it goes when that does (a
// sign-out). What the person writes for every host is signed with it (host/src/global/records.ts); a host learns it over
// this browser's own channel (global.hello).
import { openDb } from "../../board/idb-open";
import { DEVICE_DB, linkEpoch, undoOnForget } from "./sign-out";

const STORE = "keys", ID = "p256-sign", ALG = { name: "ECDSA", namedCurve: "P-256" } as const;
export type SignKey = { /** the public half, uncompressed, base64url */ key: string; /** a text's signature, base64url */ sign(text: string): Promise<string> };
type Kept = CryptoKeyPair & { made?: string };

export const b64url = (b: Uint8Array) => { let s = ""; for (const x of b) s += String.fromCharCode(x); return btoa(s).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, ""); };
const unb64url = (s: string) => Uint8Array.from(atob(s.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));
const req = <T>(r: IDBRequest<T>) => new Promise<T>((resolve, reject) => { r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
async function inKeys<T>(run: (s: IDBObjectStore) => Promise<T>): Promise<T> {
  const db = await openDb(DEVICE_DB, 1, (d) => { d.createObjectStore(STORE); });
  try { return await run(db.transaction(STORE, "readwrite").objectStore(STORE)); } finally { db.close(); }
}

/** The key kept here, else a new one, made and kept. Fails when a sign-out comes meanwhile. */
export async function signKey(): Promise<SignKey> {
  const epoch = linkEpoch(), over = () => { if (linkEpoch() !== epoch) throw new Error("signed out"); };
  let pair = (await inKeys((s) => req(s.get(ID)))) as Kept | undefined;
  if (!pair) {
    const made: Kept = Object.assign((await crypto.subtle.generateKey(ALG, false, ["sign", "verify"])) as CryptoKeyPair), id = crypto.randomUUID();
    // (in one transaction: two tabs making one at once can't both keep theirs)
    pair = await inKeys(async (s) => {
      const there = (await req(s.get(ID))) as Kept | undefined;
      if (there) return there;
      over();
      await req(s.put({ publicKey: made.publicKey, privateKey: made.privateKey, made: id }, ID));
      return made;
    });
    if (pair === made) undoOnForget(() => void inKeys(async (s) => { if (((await req(s.get(ID))) as Kept | undefined)?.made === id) await req(s.delete(ID)); }).catch(() => {}));
  }
  over();
  const { privateKey, publicKey } = pair, key = b64url(new Uint8Array(await crypto.subtle.exportKey("raw", publicKey)));
  return { key, sign: async (text) => { over(); return b64url(new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, privateKey, new TextEncoder().encode(text)))); } };
}
/** The key kept here goes: the next use makes another. (What it signed and the person said to delete is nobody's then, should
 *  a host still have it.) */
export const dropSignKey = () => inKeys((s) => req(s.delete(ID)));
/** Whether `sig` is `key`'s over `text`. */
export async function signedBy(key: string, sig: string, text: string): Promise<boolean> {
  try {
    const k = await crypto.subtle.importKey("raw", unb64url(key), ALG, false, ["verify"]);
    return await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, k, unb64url(sig), new TextEncoder().encode(text));
  } catch { return false; }
}
