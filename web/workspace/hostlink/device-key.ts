// This browser's device keys for its hosts (P1), one for each: the X25519 static key a host binds this browser's sessions to
// (host/src/sessions.ts), the Noise channel's initiator key (host/src/link/channel.mjs).
//
// - Made by WebCrypto with `extractable: false` and kept as its CryptoKey pair in this origin's IndexedDB. Page scripts
//   can use it but never read or copy its private half: nothing here exports it, and WebCrypto refuses to. (That
//   doesn't protect against someone with this computer's disk, as the Dec 19 encryption decision says.)
// - A browser without WebCrypto X25519 gets no key and no fallback: no JavaScript-library key, nothing in
//   localStorage. x25519Available() says so, and deviceKey() fails with a plain message.
// - A browser that has X25519 but doesn't give such a key back from IndexedDB keeps it sealed there instead
//   (../sealed-x25519.ts, which says what is weaker about that). That is found by trying: before a new key is made, one
//   made for this is stored, read back and used. A key kept already is never changed over from one form to the other.
//   Either way a new key is read back and used once more before it's given to anyone, so no host hears of one that isn't kept.
// - A key that was kept and can't be read any more is said to be lost (KeyLost), and stays as it is: no new one is made in its
//   place until the person pairs this browser with that host again (hosts.ts).
// - Master's Noise core (the fleet channel's noise-core.mjs, reviewed) is synchronous: its key is {raw, dh(peer)}. WebCrypto's
//   X25519 is asynchronous. So a handshake first works out, with WebCrypto, the two shared secrets the initiator's
//   static key takes part in (with the host's static key, known from the pairing link, and with the host's ephemeral
//   key, the first 32 bytes of message 2), and hands the core a key that gives back exactly those: noiseKey(peers).
//   The core itself is unchanged.
// - A key per host, made as this browser first pairs with it (hostKey), so it ends with that host alone: forgetting the
//   host deletes it, and a host that says it removed this browser is paired again with a new one (hosts.ts). A key a
//   host has removed is never of use again. Hosts paired before each had its own share one key, till they're paired
//   again. PROD and DEV are separate origins, so separate keys.
// - Signing out (sign-out.ts) deletes them all, and a key being made when that comes isn't kept.

import { agrees, isSealed, openSealed, sealNew, type Sealed } from "../sealed-x25519";
import { DEVICE_DB, HOSTS_KEY, linkEpoch, undoOnForget } from "./sign-out";

const DB = DEVICE_DB;
const STORE = "keys";
/** The key that hosts paired before each had its own share; a host's own has the host's id after it. */
const SHARED = "x25519", idOf = (host?: string) => (host === undefined ? SHARED : `${SHARED}:${host}`);
const ALG = { name: "X25519" } as const;

/** A key as it's kept: the pair itself, or sealed. (`made`: which one it is, for a sign-out) */
export type KeptKey = (CryptoKeyPair | Sealed) & { made?: string };
/** Where the key is kept: IndexedDB in a page; a test passes its own (it must keep CryptoKey objects as they are). */
export type KeyStore = {
  /** what's kept; undefined: nothing; null: a key was, and doesn't come back */
  get(): Promise<KeptKey | null | undefined>;
  /** keep it, unless something is there */
  put(k: KeptKey): Promise<"put" | "exists">;
  /** delete it; with `was`: only if it's still that one (another tab may have made a new one) */
  clear(was?: KeptKey | null): Promise<void>;
  /** whether an X25519 pair stored here comes back and works; fails when that can't be tried (left out: it does) */
  keeps?(): Promise<boolean>;
  /** the name it's kept under, which a sealed key is bound to */
  readonly id?: string;
};

/** The Noise core's key shape: the public key's 32 bytes, and the shared secret with a peer's public key. */
export type NoiseKey = { readonly raw: Uint8Array; dh(peer: Uint8Array): Uint8Array | null };

export type DeviceKey = {
  /** the public key's 32 raw bytes: what a host knows this browser by. Not a secret. */
  readonly publicRaw: Uint8Array;
  /** The key for one handshake: the shared secrets with `peers` worked out now (WebCrypto), given back by dh(). A peer
   *  not worked out gives null, so the core refuses the handshake. learn(peer) works one more out (the host's
   *  ephemeral key, once message 2 is here), before the core is given that message. */
  noiseKey(peers: Uint8Array[]): Promise<NoiseKey & { learn(peer: Uint8Array): Promise<void> }>;
  /** Delete this key, and no newer one kept in its place. */
  drop(): Promise<void>;
};

/** Whether this browser can make and use a non-extractable X25519 key. */
export async function x25519Available(): Promise<boolean> {
  try {
    const k = (await crypto.subtle.generateKey(ALG, false, ["deriveBits"])) as CryptoKeyPair;
    await crypto.subtle.exportKey("raw", k.publicKey);
    return true;
  } catch { return false; }
}

const NO_KEY = "this browser can't hold a Sagebrush device key (it needs WebCrypto X25519): use a current Chrome, Edge, Firefox or Safari";

const SIGNED_OUT = "signed out";

/** This browser had a key and can't read it any more. */
export class KeyLost extends Error {
  /** `drop`: delete what's left of it, and no newer one kept in its place */
  constructor(readonly drop: () => Promise<void>) { super("this browser can't read its key for that computer any more: pair it again, with a new link from there"); }
}

/** Another tab's sign-out was heard after this tab made the key kept as `made`: that key goes, and no other (this tab may
 *  hear it late, when this browser has paired anew), unless a host is remembered that knows this browser by it.
 *  Read and deleted in one transaction, so a key kept meanwhile stays; the database isn't made for it. */
function unmake(made: string, host?: string) {
  const r = indexedDB.open(DB, 1);
  r.onupgradeneeded = () => { r.transaction!.abort(); };
  r.onerror = (e) => { e.preventDefault(); };
  r.onsuccess = () => {
    const db = r.result, t = db.transaction(STORE, "readwrite"), s = t.objectStore(STORE), g = s.get(idOf(host));
    t.oncomplete = t.onabort = () => db.close();
    g.onsuccess = () => {
      if (g.result?.made !== made) return;
      try { if (JSON.parse(localStorage.getItem(HOSTS_KEY) ?? "[]").some((r: { id?: string }) => host === undefined || r?.id === host)) return; } catch {}
      s.delete(idOf(host));
    };
  };
}

export function idbStore(host?: string, epoch = linkEpoch()): KeyStore {
  const ID = idOf(host);
  // (the database is made for a key to be kept in it, and never once signed out: a look while a sign-out deletes it would
  //  leave an empty one after. Undefined: there is none)
  const open = (make = false) => new Promise<IDBDatabase | undefined>((resolve, reject) => {
    const r = indexedDB.open(DB, 1);
    let none = false;
    r.onupgradeneeded = () => {
      if (make && linkEpoch() === epoch) { r.result.createObjectStore(STORE); return; }
      none = true;
      r.transaction!.abort();
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = (e) => { if (none) { e.preventDefault(); resolve(undefined); } else reject(r.error ?? new Error("IndexedDB failed")); };
  });
  const req = <T>(r: IDBRequest<T>) => new Promise<T>((resolve, reject) => { r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
  /** what's under `id`, in a transaction and over a connection of its own */
  const read = async (id: string) => {
    const db = await open();
    if (!db) return undefined;
    try {
      const s = db.transaction(STORE, "readonly").objectStore(STORE), [k, n] = await Promise.all([req(s.get(id)), req(s.count(id))]);
      return n ? ((k ?? null) as KeptKey | null) : undefined;
    } finally { db.close(); }
  };
  return {
    id: ID,
    get: () => read(ID),
    async keeps() {
      // (with a pair made for this, under a name of its own: nothing uses it, should this page end before it's deleted)
      const pair = (await crypto.subtle.generateKey(ALG, false, ["deriveBits"])) as CryptoKeyPair, id = `try:${crypto.randomUUID()}`;
      const pub = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
      const change = async (db: IDBDatabase | undefined, run: (s: IDBObjectStore) => IDBRequest) => {
        if (!db) return;
        try { await req(run(db.transaction(STORE, "readwrite").objectStore(STORE))); } finally { db.close(); }
      };
      // (only a write that went through and a row that then has no working key say so: an error here is an error)
      const db = await open(true);
      if (!db || linkEpoch() !== epoch) { db?.close(); throw new Error(SIGNED_OUT); }
      try {
        await change(db, (s) => s.put({ publicKey: pair.publicKey, privateKey: pair.privateKey }, id));
        const back = await read(id);
        if (linkEpoch() !== epoch) throw new Error(SIGNED_OUT);
        if (back === undefined) throw new Error("what this browser keeps for this site was deleted meanwhile");
        return isKeyPair(back) && (await agrees(back.privateKey, pub));
      } finally { await open().then((db) => change(db, (s) => s.delete(id))).catch(() => {}); } // (after a sign-out too)
    },
    async put(k) {
      const db = await open(true);
      if (!db) throw new Error(SIGNED_OUT);
      try {
        const s = db.transaction(STORE, "readwrite").objectStore(STORE);
        // (in the same transaction as the write: two tabs making a key at once can't both keep one)
        if (await req(s.count(ID))) return "exists";
        // (signed out since: not written. A write already begun is deleted by the sign-out, which waits its turn)
        if (linkEpoch() !== epoch) throw new Error(SIGNED_OUT);
        const made = crypto.randomUUID();
        // (before the write, not after it: another tab's sign-out may be heard while it's under way, its deletion done
        //  before this database was opened here, and then only this takes the key back)
        undoOnForget(() => unmake(made, host));
        await req(s.put(isSealed(k) ? { sealed: k.sealed, pub: k.pub, iv: k.iv, box: k.box, under: k.under, made } : { publicKey: k.publicKey, privateKey: k.privateKey, made }, ID));
        return "put";
      } finally { db.close(); }
    },
    async clear(was) {
      const db = await open();
      if (!db) return;
      try {
        const s = db.transaction(STORE, "readwrite").objectStore(STORE);
        if (was !== undefined && ((await req(s.get(ID))) as KeptKey | null | undefined)?.made !== was?.made) return;
        await req(s.delete(ID));
      } finally { db.close(); }
    },
  };
}

function isKeyPair(k: unknown): k is CryptoKeyPair {
  const p = k as CryptoKeyPair | undefined;
  return !!p && p.privateKey?.algorithm?.name === "X25519" && p.publicKey?.algorithm?.name === "X25519" && p.privateKey.extractable === false;
}

/** The key `host` knows this browser by: its own; else, for one that's `paired` already, the one shared by those paired
 *  before each had its own; else a new one of its own. (`stores`: a test's) */
export async function hostKey(host: string, paired: boolean, stores: (host?: string) => KeyStore = idbStore): Promise<DeviceKey> {
  const own = stores(host);
  if (paired && (await own.get()) === undefined && (await stores().get()) !== undefined) return deviceKey(stores());
  return deviceKey(own);
}

/** Whether WebCrypto refuses to export `key`. */
const staysIn = (key: CryptoKey) => crypto.subtle.exportKey("pkcs8", key).then(() => false, () => true);

/** The key that `kept` is; fails when it can't be used. */
async function opened(kept: KeptKey | null, purpose: string): Promise<{ publicRaw: Uint8Array; privateKey: CryptoKey }> {
  if (isSealed(kept)) return { publicRaw: Uint8Array.from(kept.pub), privateKey: await openSealed(kept, purpose) };
  if (!isKeyPair(kept)) throw new Error("not a key");
  return { publicRaw: new Uint8Array(await crypto.subtle.exportKey("raw", kept.publicKey)), privateKey: kept.privateKey };
}

/** The device key in `store`: the one kept, else a new one made and kept. Fails plainly where WebCrypto X25519 is
 *  missing, or the key can't be kept, and when a sign-out comes while a new one is made; with KeyLost when one is kept
 *  that can't be read. */
export async function deviceKey(store: KeyStore = idbStore()): Promise<DeviceKey> {
  const epoch = linkEpoch(), purpose = `host device key\n${store.id ?? SHARED}`, over = () => { if (linkEpoch() !== epoch) throw new Error(SIGNED_OUT); };
  let kept = await store.get(), key: Awaited<ReturnType<typeof opened>>;
  if (kept !== undefined) {
    const was = kept;
    try { key = await opened(was, purpose); } catch { over(); throw new KeyLost(() => store.clear(was)); }
  } else {
    let made: KeptKey;
    if (!(await x25519Available())) throw new Error(NO_KEY);
    const whole = (await store.keeps?.()) ?? true;
    try { made = whole ? ((await crypto.subtle.generateKey(ALG, false, ["deriveBits"])) as CryptoKeyPair) : await sealNew(purpose); } catch { throw new Error(NO_KEY); }
    if (!isSealed(made) && made.privateKey.extractable !== false) throw new Error(NO_KEY);
    over();
    await store.put(made);
    // (as it's kept: another tab may have made one first)
    kept = await store.get();
    try {
      key = await opened(kept ?? null, purpose);
      if (!(await agrees(key.privateKey, key.publicRaw)) || !(await staysIn(key.privateKey))) throw new Error("it doesn't work");
    } catch {
      over();
      if (kept !== undefined) await store.clear(kept).catch(() => {});
      throw new Error("this browser's device key couldn't be kept");
    }
  }
  const { publicRaw, privateKey } = key, mine = kept;
  return Object.freeze({
    publicRaw,
    async noiseKey(peers: Uint8Array[]): Promise<NoiseKey & { learn(peer: Uint8Array): Promise<void> }> {
      const known = new Map<string, Uint8Array>();
      const learn = async (peer: Uint8Array) => {
        if (!(peer instanceof Uint8Array) || peer.length !== 32 || known.has(hex(peer))) return;
        try {
          const pub = await crypto.subtle.importKey("raw", Uint8Array.from(peer), ALG, true, []);
          known.set(hex(peer), new Uint8Array(await crypto.subtle.deriveBits({ name: "X25519", public: pub }, privateKey, 256)));
        } catch { /* (a peer key WebCrypto refuses, or a low-order point: no secret, so the core refuses it) */ }
      };
      for (const peer of peers) await learn(peer);
      return Object.freeze({ raw: publicRaw, dh: (peer: Uint8Array) => known.get(hex(peer)) ?? null, learn });
    },
    drop: () => store.clear(mine),
  });
}

/** Forget the key that hosts paired before each had its own share: each of those must pair this browser again. */
export async function resetDeviceKey(store: KeyStore = idbStore()): Promise<void> { await store.clear(); }

const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
