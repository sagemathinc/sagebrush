// This browser's device key for its hosts (P1): the X25519 static key a host binds this browser's sessions to
// (host/src/sessions.ts), the Noise channel's initiator key (host/src/link/channel.mjs).
//
// - Made by WebCrypto with `extractable: false` and kept as its CryptoKey pair in this origin's IndexedDB. Page scripts
//   can use it but never read or copy its private half: nothing here exports it, and WebCrypto refuses to. (That
//   doesn't protect against someone with this computer's disk, as the Dec 19 encryption decision says.)
// - A browser without WebCrypto X25519 gets no key and no fallback: no JavaScript-library key, nothing in
//   localStorage. x25519Available() says so, and deviceKey() fails with a plain message.
// - Master's Noise core (the fleet channel's noise-core.mjs, reviewed) is synchronous: its key is {raw, dh(peer)}. WebCrypto's
//   X25519 is asynchronous. So a handshake first works out, with WebCrypto, the two shared secrets the initiator's
//   static key takes part in (with the host's static key, known from the pairing link, and with the host's ephemeral
//   key, the first 32 bytes of message 2), and hands the core a key that gives back exactly those: noiseKey(peers).
//   The core itself is unchanged.
// - One key per origin (PROD and DEV are separate origins, so separate keys). Forgetting it (resetDeviceKey) makes
//   this browser a new device to every host: each must pair it again. So does signing out (sign-out.ts), and a key
//   being made when that comes isn't kept.

import { DEVICE_DB, HOSTS_KEY, linkEpoch, undoOnForget } from "./sign-out";

const DB = DEVICE_DB;
const STORE = "keys";
const ID = "x25519";
const ALG = { name: "X25519" } as const;

/** Where the key pair is kept: IndexedDB in a page; a test passes its own (it must keep CryptoKey objects as they are). */
export type KeyStore = { get(): Promise<CryptoKeyPair | undefined>; put(k: CryptoKeyPair): Promise<"put" | "exists">; clear(): Promise<void> };

/** The Noise core's key shape: the public key's 32 bytes, and the shared secret with a peer's public key. */
export type NoiseKey = { readonly raw: Uint8Array; dh(peer: Uint8Array): Uint8Array | null };

export type DeviceKey = {
  /** the public key's 32 raw bytes: what a host knows this browser by. Not a secret. */
  readonly publicRaw: Uint8Array;
  /** The key for one handshake: the shared secrets with `peers` worked out now (WebCrypto), given back by dh(). A peer
   *  not worked out gives null, so the core refuses the handshake. learn(peer) works one more out (the host's
   *  ephemeral key, once message 2 is here), before the core is given that message. */
  noiseKey(peers: Uint8Array[]): Promise<NoiseKey & { learn(peer: Uint8Array): Promise<void> }>;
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

/** Another tab's sign-out was heard after this tab made the key kept as `made`: that key goes, and no other (this tab may
 *  hear it late, when this browser has paired anew), unless a host is remembered, which knows this browser by the key
 *  that's here. Read and deleted in one transaction, so a key kept meanwhile stays; the database isn't made for it. */
function unmake(made: string) {
  const r = indexedDB.open(DB, 1);
  r.onupgradeneeded = () => { r.transaction!.abort(); };
  r.onerror = (e) => { e.preventDefault(); };
  r.onsuccess = () => {
    const db = r.result, t = db.transaction(STORE, "readwrite"), s = t.objectStore(STORE), g = s.get(ID);
    t.oncomplete = t.onabort = () => db.close();
    g.onsuccess = () => {
      if (g.result?.made !== made) return;
      try { if (JSON.parse(localStorage.getItem(HOSTS_KEY) ?? "[]").length) return; } catch {}
      s.delete(ID);
    };
  };
}

function idbStore(epoch = linkEpoch()): KeyStore {
  const open = () => new Promise<IDBDatabase>((resolve, reject) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => { r.result.createObjectStore(STORE); };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error ?? new Error("IndexedDB failed"));
  });
  const req = <T>(r: IDBRequest<T>) => new Promise<T>((resolve, reject) => { r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
  return {
    async get() {
      const db = await open();
      try { return (await req(db.transaction(STORE, "readonly").objectStore(STORE).get(ID))) as CryptoKeyPair | undefined; } finally { db.close(); }
    },
    async put(k) {
      const db = await open();
      try {
        const s = db.transaction(STORE, "readwrite").objectStore(STORE);
        // (in the same transaction as the write: two tabs making a key at once can't both keep one)
        if (await req(s.get(ID))) return "exists";
        // (signed out since: not written. A write already begun is deleted by the sign-out, which waits its turn)
        if (linkEpoch() !== epoch) throw new Error(SIGNED_OUT);
        const made = crypto.randomUUID();
        // (before the write, not after it: another tab's sign-out may be heard while it's under way, its deletion done
        //  before this database was opened here, and then only this takes the key back)
        undoOnForget(() => unmake(made));
        await req(s.put({ publicKey: k.publicKey, privateKey: k.privateKey, made }, ID));
        return "put";
      } finally { db.close(); }
    },
    async clear() {
      const db = await open();
      try { await req(db.transaction(STORE, "readwrite").objectStore(STORE).delete(ID)); } finally { db.close(); }
    },
  };
}

function isKeyPair(k: unknown): k is CryptoKeyPair {
  const p = k as CryptoKeyPair | undefined;
  return !!p && p.privateKey?.algorithm?.name === "X25519" && p.publicKey?.algorithm?.name === "X25519" && p.privateKey.extractable === false;
}

/** This browser's device key: the one kept, else a new one made and kept. Fails plainly where WebCrypto X25519 is
 *  missing, or the key can't be kept (no fallback of any kind), and when a sign-out comes while a new one is made. */
export async function deviceKey(store: KeyStore = idbStore()): Promise<DeviceKey> {
  const epoch = linkEpoch();
  let pair = await store.get();
  if (!isKeyPair(pair)) {
    let made: CryptoKeyPair;
    try { made = (await crypto.subtle.generateKey(ALG, false, ["deriveBits"])) as CryptoKeyPair; } catch { throw new Error(NO_KEY); }
    if (made.privateKey.extractable !== false) throw new Error(NO_KEY);
    if (linkEpoch() !== epoch) throw new Error(SIGNED_OUT);
    if ((await store.put(made)) === "exists") made = (await store.get()) as CryptoKeyPair;
    if (!isKeyPair(made)) throw new Error("this browser's device key couldn't be kept");
    pair = made;
  }
  const privateKey = pair.privateKey;
  const publicRaw = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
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
  });
}

/** Forget this browser's device key: every host must pair this browser again. */
export async function resetDeviceKey(store: KeyStore = idbStore()): Promise<void> { await store.clear(); }

const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
