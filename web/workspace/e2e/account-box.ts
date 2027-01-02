// This browser's X25519 key as a device of an account, where the browser makes and uses such keys but doesn't give them
// back from IndexedDB: kept sealed there (../sealed-x25519.ts, which says what is weaker about that). Only this key: the
// device's Ed25519 key is kept as its CryptoKey, as everywhere.
// - A box is made only where keepsKem() says "lost": the trial's record was written and read, everything else in it came
//   back, and the X25519 key didn't. An error of IndexedDB's is no such answer.
// - A box is bound to the site, the account, the device's id and its public key: in another's place it doesn't open.
// - One that doesn't open is KeyLost, and stays as it is. Nothing here deletes or replaces a key.
// What a copy of the box adds for a script that ran in this page: the secret of the present epoch it could carry off from a
// kept CryptoKey as well; with the box also those of later epochs sealed to this device, opened elsewhere and with the page
// closed, and the keys of volumes made in them. It can't sign for the device. Removing the browser from the account keeps
// from it what Cloud gives out afterwards.
import { isSealed, openSealed, sealNew, type Sealed } from "../sealed-x25519";

/** Whose key it is: the site's origin, the account's id and the device's. */
export type Whose = Readonly<{ site: string; account: string; device: string }>;
/** The device's X25519 key as it's kept in its record. */
export type KeptKem = CryptoKeyPair | Sealed;
/** A key was kept, and can't be read. */
export class KeyLost extends Error {
  constructor(cause?: unknown) { super("this browser can't read its key", { cause }); this.name = "KeyLost"; }
}

/** Whether a kept key can be read couldn't be tried: this browser can't use such keys at the moment. */
export class KeyUntried extends Error {
  constructor(cause?: unknown) { super("whether this browser can read its key couldn't be tried", { cause }); this.name = "KeyUntried"; }
}

const purpose = ({ site, account, device }: Whose): string => {
  if (![site, account, device].every((x) => typeof x === "string" && x !== "")) throw new Error("whose key?");
  return "account " + JSON.stringify([site, account, device]);
};
const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);
const refusesExport = (k: CryptoKey) => crypto.subtle.exportKey("pkcs8", k).then(() => false, () => true);

/** The private half of `kem`, bound to `bound` where it's a box, if it opens and agrees on a secret as `pub`'s does; null: it
 *  doesn't. Fails where the key made to try it with can't be made or used, which says nothing of this one. */
async function tried(kem: unknown, bound: string, pub: Uint8Array): Promise<CryptoKey | null> {
  let k: CryptoKey | null | undefined;
  if (isSealed(kem)) k = await (async () => (same(Uint8Array.from(kem.pub), pub) ? openSealed(kem, bound) : null))().catch(() => null);
  else k = (kem as CryptoKeyPair | null | undefined)?.privateKey;
  if (!(k instanceof CryptoKey) || k.extractable !== false || pub.length !== 32 || !(await refusesExport(k))) return null;
  const s = crypto.subtle, X = "X25519", bits = async (key: CryptoKey, to: CryptoKey) => new Uint8Array(await s.deriveBits({ name: X, public: to }, key, 256));
  const other = (await s.generateKey({ name: X }, false, ["deriveBits"])) as CryptoKeyPair;
  const theirs = await bits(other.privateKey, await s.importKey("raw", Uint8Array.from(pub), X, true, []));
  const ours = await bits(k, other.publicKey).catch(() => null);
  return ours && ours.length === 32 && ours.some((x) => x !== 0) && same(ours, theirs) ? k : null;
}

/** Whether there's a key in `kem` at all, to be tried. */
export function holdsKey(kem: unknown): boolean {
  if (isSealed(kem)) return kem.under instanceof CryptoKey && [kem.pub, kem.iv, kem.box].every((x) => x instanceof Uint8Array);
  return (kem as CryptoKeyPair | null | undefined)?.privateKey instanceof CryptoKey;
}
/** The private half of the key kept as `kem`, whose public key is `pub` (as the account's key chain has it). KeyLost when
 *  there's none, or none that works: it was tried twice, and between the two a new box here worked. KeyUntried where that
 *  can't be told now. A box's is in memory only: it goes into no record, which would be lost whole. */
export async function kemPrivate(kem: unknown, whose: Whose, pub: Uint8Array): Promise<CryptoKey> {
  const bound = purpose(whose);
  if (!holdsKey(kem)) throw new KeyLost();
  let k = await tried(kem, bound, pub).catch(() => null);
  if (k) return k;
  try {
    await boxed(bound);
    k = await tried(kem, bound, pub);
  } catch (e) { throw new KeyUntried(e); }
  if (!k) throw new KeyLost();
  return k;
}

const boxed = async (bound: string): Promise<{ kem: Sealed; kemRaw: Uint8Array }> => {
  const kem = await sealNew(bound), kemRaw = Uint8Array.from(kem.pub);
  if (!(await tried(kem, bound, kemRaw))) throw new Error("a new box doesn't open");
  return { kem, kemRaw };
};
/** A new key for `whose`, sealed, and opened once. */
export const newBox = async (whose: Whose): Promise<{ kem: Sealed; kemRaw: Uint8Array }> => boxed(purpose(whose));

const asked = <T>(r: IDBRequest<T>) => new Promise<T>((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const ended = (tx: IDBTransaction) => new Promise<void>((ok, no) => { tx.oncomplete = () => ok(); tx.onerror = () => no(tx.error); tx.onabort = () => no(tx.error ?? new Error("aborted")); });

/** Whether this browser gives an X25519 key back from IndexedDB, tried with keys made for this in a database of their own.
 *  "kept": it does, and an Ed25519 pair (whether a box would do isn't asked then).
 *  "lost": it doesn't, and it does give back what a device with a box keeps (an Ed25519 pair, an AES key, bytes), each used.
 *  "unknown": that couldn't be tried, or more is wrong. */
export async function keepsKem(): Promise<"kept" | "lost" | "unknown"> {
  const s = crypto.subtle, name = `sagebrush-e2e-try-${crypto.randomUUID()}`;
  const open = () => { const r = indexedDB.open(name, 1); r.onupgradeneeded = () => { r.result.createObjectStore("keys"); }; return asked(r); };
  let d: IDBDatabase | undefined, found: "kept" | "lost" | "unknown" = "unknown";
  try {
    const kem = (await s.generateKey({ name: "X25519" }, false, ["deriveBits"])) as CryptoKeyPair;
    const sign = (await s.generateKey({ name: "Ed25519" }, false, ["sign", "verify"])) as CryptoKeyPair;
    const whose = { site: "try", account: "try", device: name }, box = await newBox(whose).catch(() => null);
    const pub = new Uint8Array(await s.exportKey("raw", kem.publicKey));
    d = await open();
    let tx = d.transaction("keys", "readwrite", { durability: "strict" });
    tx.objectStore("keys").put({ sign, kem: box?.kem ?? null }, "rest");
    tx.objectStore("keys").put({ kem }, "kem");
    await ended(tx);
    d.close();
    d = await open();
    tx = d.transaction("keys", "readonly");
    const at = tx.objectStore("keys"), [rest, back] = await Promise.all([asked(at.get("rest")), asked(at.get("kem"))]);
    const m = new Uint8Array([1, 2, 3]);
    const works = rest.sign.privateKey.extractable === false && (await s.verify({ name: "Ed25519" }, sign.publicKey, await s.sign({ name: "Ed25519" }, rest.sign.privateKey, m), m));
    // (no record at all is a write that didn't hold, and says nothing of the key)
    if (works && back !== undefined) {
      const kept = await kemPrivate(back?.kem, whose, pub).then(() => true, (e) => { if (e instanceof KeyLost) return false; throw e; });
      if (!kept && box) await kemPrivate(rest.kem, whose, box.kemRaw);
      found = kept ? "kept" : box ? "lost" : "unknown";
    }
  } catch {}
  d?.close();
  try { const gone = indexedDB.deleteDatabase(name); await Promise.race([asked(gone), new Promise<void>((ok) => { gone.onblocked = () => ok(); })]); } catch {}
  return found;
}
