// The pure-JS adapter for noise-core.mjs (channel-8a API §4): pinned @noble (MIT, exact versions in package.json and
// the shrinkwrap) for SHA-256, HMAC, ChaCha20-Poly1305, AES-256-GCM and X25519, so a browser runs the same Noise as a
// host, synchronously (link.mjs stays sync). Every operation is synchronous, as noise-core.mjs requires.
// @noble is a devDependency here: no Node path imports this module, so a package installing sagebrush-agent never
// installs @noble; a browser build bundles its own pinned copy (and this repo's tests use the dev install).
// A key made here keeps its private scalar in JS memory: that is the stated degraded extractability of SEC A's
// condition 3 (§9), recorded by whoever enrolls the key. The WebCrypto adapter, with a non-extractable static key,
// is the follow-up.

import { x25519 } from "@noble/curves/ed25519.js";
import { gcm } from "@noble/ciphers/aes.js";
import { chacha20poly1305 } from "@noble/ciphers/chacha.js";
import { sha256 as nobleSha256 } from "@noble/hashes/sha2.js";
import { hmac as nobleHmac } from "@noble/hashes/hmac.js";
import { cat, nonceOf } from "./noise-core.mjs";

const TAG = 16;
const sha256 = (...parts) => nobleSha256(cat(...parts));
const hmac = (key, ...parts) => nobleHmac(nobleSha256, key, cat(...parts));

const CIPHER = Object.freeze({ chachapoly: chacha20poly1305, aesgcm: gcm });
function aead(suite, encrypt, k, n, ad, data) {
  const c = CIPHER[suite](k, nonceOf(suite, n), ad);
  if (encrypt) return c.encrypt(data);
  if (data.length < TAG) return null;
  try { return c.decrypt(data); } catch { return null; }
}

// ---- X25519 keys: { raw (32 bytes), dh(peerRaw) -> 32 bytes or null }

/** An X25519 key from its 32 private bytes (copied: the caller's buffer may be wiped). */
export function x25519KeyFromPrivateNoble(sk) {
  if (!(sk instanceof Uint8Array) || sk.length !== 32) throw new Error("an X25519 private key is 32 bytes");
  const secret = Uint8Array.from(sk);
  const raw = x25519.getPublicKey(secret);
  return Object.freeze({
    raw,
    dh(peer) {
      try { return x25519.getSharedSecret(secret, peer); } catch { return null; }
    },
  });
}

/**
 * A fresh X25519 key. The generated buffer is wiped once the key is made, but the key keeps its own copy of the scalar
 * in its closure for as long as the key object lives (as any key here does: the degraded extractability above).
 */
export function x25519GenerateNoble() {
  const sk = x25519.utils.randomSecretKey();
  try { return x25519KeyFromPrivateNoble(sk); } finally { sk.fill(0); }
}

export const nobleCrypto = Object.freeze({ sha256, hmac, aead, generate: x25519GenerateNoble });
