// An X25519 key for a browser that can make and use one but doesn't give it back from IndexedDB: there, a record with an
// X25519 CryptoKey in it, private or public, is read back as null. So nothing here gives such a record one: the private
// key is kept sealed (WebCrypto wrapKey, AES-GCM) under an AES key of its own, which IndexedDB does give back, and the
// public key as its 32 bytes. Only for a browser whose own test shows the loss (device-key.ts): elsewhere the CryptoKeys
// themselves are kept.
//
// What is weaker than a kept non-extractable X25519 CryptoKey:
// - A script running in this origin could open the box with the AES key kept beside it as a key it can export, or as
//   another kind of key, and so copy the private key away. A kept non-extractable key it could only use, while it runs
//   here. (The AES key itself is non-extractable. openSealed() asks for a non-extractable key, but nothing makes another
//   script do so.)
// - While it's being made, the key is extractable, until it's sealed: wrapKey takes no other. That one is never kept or
//   used, and its bytes are never given to a script.
// Someone with this computer's disk can do as much with either.

const X = { name: "X25519" } as const, IV = 12;
/** `pub`: the public key's 32 bytes; `box`: the private key (PKCS #8), sealed under `under` with `iv` */
export type Sealed = { sealed: 1; pub: Uint8Array; iv: Uint8Array; box: Uint8Array; under: CryptoKey };

export const isSealed = (k: unknown): k is Sealed => {
  const s = k as Partial<Sealed> | null | undefined;
  return typeof s === "object" && s !== null && s.sealed === 1;
};

/** What a box is bound to: its purpose (whose key it is, and for what) and its public key. */
const bound = (purpose: string, pub: Uint8Array): Uint8Array<ArrayBuffer> => {
  const p = new TextEncoder().encode(`sagebrush sealed x25519 v1\n${purpose}\n`), out = new Uint8Array(p.length + pub.length);
  out.set(p); out.set(pub, p.length);
  return out;
};

/** A new X25519 key, sealed for `purpose`. */
export async function sealNew(purpose: string): Promise<Sealed> {
  const under = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["wrapKey", "unwrapKey"]);
  const pair = (await crypto.subtle.generateKey(X, true, ["deriveBits"])) as CryptoKeyPair;
  const pub = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey)), iv = crypto.getRandomValues(new Uint8Array(IV));
  const box = new Uint8Array(await crypto.subtle.wrapKey("pkcs8", pair.privateKey, under, { name: "AES-GCM", iv, additionalData: bound(purpose, pub) }));
  return { sealed: 1, pub, iv, box, under };
}

/** The private key in `s`, non-extractable. Fails when the record isn't whole, was changed, or is for another purpose. */
export async function openSealed(s: Sealed, purpose: string): Promise<CryptoKey> {
  const pub = Uint8Array.from(s.pub), iv = Uint8Array.from(s.iv);
  if (pub.length !== 32 || iv.length !== IV) throw new Error("not a sealed key");
  const k = await crypto.subtle.unwrapKey("pkcs8", Uint8Array.from(s.box), s.under, { name: "AES-GCM", iv, additionalData: bound(purpose, pub) }, X, false, ["deriveBits"]);
  if (k.extractable !== false) throw new Error("not a sealed key");
  return k;
}

/** Whether `key` works and is the private half of `pub`: it agrees on a secret with a key made for this. */
export async function agrees(key: CryptoKey, pub: Uint8Array): Promise<boolean> {
  try {
    const other = (await crypto.subtle.generateKey(X, false, ["deriveBits"])) as CryptoKeyPair;
    const mine = await crypto.subtle.importKey("raw", Uint8Array.from(pub), X, true, []);
    const [a, b] = (await Promise.all([crypto.subtle.deriveBits({ name: "X25519", public: other.publicKey }, key, 256), crypto.subtle.deriveBits({ name: "X25519", public: mine }, other.privateKey, 256)])).map((x) => new Uint8Array(x));
    return a.length === 32 && a.some((x) => x !== 0) && a.every((x, i) => x === b[i]);
  } catch { return false; }
}
