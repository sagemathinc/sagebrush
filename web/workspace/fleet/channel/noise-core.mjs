// Noise_IK_25519 with SHA256 (Noise spec rev. 34), the browser channel's one handshake pattern (design
// agent-autonomous-browser-channel.md r4 §2; O11 §7.2), in two cipher suites and nothing else: no PSK, no fallback:
//   - ChaChaPoly (Noise_IK_25519_ChaChaPoly_SHA256): the app's net sidecar, as before;
//   - AESGCM (Noise_IK_25519_AESGCM_SHA256): a plain browser, whose WebCrypto has AES-GCM but not ChaCha20-Poly1305.
// The suite is fixed when a handshake object is made, never negotiated in the messages; the protocol name enters h, so
// the two never cross-verify. The responder (the host's broker) takes the suite its caller names.
//
// The rules carried over from the HPKE review:
//   - one role per object: an initiator handshake has only writeMessage1/readMessage2, a responder only
//     readMessage1/writeMessage2; each is single-use, and dead for good after any refusal;
//   - the split gives a sending CipherState (encrypt only) and a receiving one (decrypt only), each frozen;
//   - every operation is synchronous (both adapters' X25519, ChaCha20-Poly1305 and AES-256-GCM are), so no two can
//     overlap;
//   - the nonce is an exact counter, refused at 2^53 - 1, advanced only after success; a decrypt failure is final;
//   - an all-zero DH result is refused here, on every token (es, ss, ee, se), whatever the library returns.

// This module is the state machine only, with no platform import: its primitives come from an adapter (channel-8a
// API §4), crypto-node.mjs (node:crypto) on a host or in the app's sidecar, crypto-noble.mjs (pinned @noble, pure JS)
// in a browser. Both pass the same vectors. An adapter is { sha256(...parts), hmac(key, ...parts),
// aead(suite, encrypt, k, n, ad, data) -> bytes, or null on a failed decrypt, generate() -> key }, and a key is
// { raw (32 bytes), dh(peerRaw) -> 32 bytes or null }.

import { refuse } from "../core/bytes.mjs";

export const PROTOCOL = "Noise_IK_25519_ChaChaPoly_SHA256";
/** The cipher suites, by the name a caller passes, and the protocol name each puts into h. */
export const SUITES = Object.freeze({ chachapoly: PROTOCOL, aesgcm: "Noise_IK_25519_AESGCM_SHA256" });
const suiteOf = (suite) => {
  if (typeof suite !== "string" || !Object.hasOwn(SUITES, suite)) refuse("bad_form", "a Noise suite is chachapoly or aesgcm");
  return suite;
};
export const MAX_MESSAGE = 65535;
const DHLEN = 32, HASHLEN = 32, TAG = 16;
const NONCE_MAX = Number.MAX_SAFE_INTEGER;
const EMPTY = new Uint8Array(0);
export const cat = (...parts) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; } return out; };
/** The nonce of §12.3 and §12.4: 32 zero bits, then the 64-bit counter, little-endian for ChaChaPoly, big-endian for AESGCM. */
export function nonceOf(suite, n) {
  const nonce = new Uint8Array(12);
  new DataView(nonce.buffer).setBigUint64(4, BigInt(n), suite === "chachapoly");
  return nonce;
}

/** Noise over one adapter's primitives: { initiator, responder, atNonce }. */
export function makeNoise(adapter) {
  const { sha256, hmac, aead, generate } = adapter;
  function hkdf(ck, ikm) {
    const temp = hmac(ck, ikm);
    const o1 = hmac(temp, Uint8Array.of(1));
    return [o1, hmac(temp, o1, Uint8Array.of(2))];
  }

  // ---- CipherState (§5.1), split by role

  /** The transport's sending half: encrypt only. `start` is for the nonce cap's boundary test only. */
  function sender(k, start = 0, suite = "chachapoly") {
    let n = start;
    return Object.freeze({
      encrypt(ad, pt) {
        if (n >= NONCE_MAX) refuse("limit", "this channel's nonce is used up");
        if (pt.length + TAG > MAX_MESSAGE) refuse("limit", "a Noise message over 65,535 bytes");
        const ct = aead(suite, true, k, n, ad, pt);
        n++;
        return ct;
      },
      get nonce() { return n; },
    });
  }

  /** The transport's receiving half: decrypt only. A failure is final: the half refuses everything after it. */
  function receiver(k, start = 0, suite = "chachapoly") {
    let n = start, dead = false;
    return Object.freeze({
      decrypt(ad, ct) {
        if (dead) refuse("bad_form", "this channel failed");
        if (n >= NONCE_MAX) refuse("limit", "this channel's nonce is used up");
        if (ct.length > MAX_MESSAGE) { dead = true; refuse("limit", "a Noise message over 65,535 bytes"); }
        const pt = aead(suite, false, k, n, ad, ct);
        if (pt === null) { dead = true; refuse("bad_signature", "a Noise message that doesn't decrypt (a gap, a reorder or a forgery)"); }
        n++;
        return pt;
      },
      get nonce() { return n; },
    });
  }

  /** For the nonce cap's boundary test only (not exported from an index): transport halves starting at `start`. */
  const atNonce = Object.freeze({ sender, receiver });

  // ---- SymmetricState (§5.2), private to a handshake

  function symmetric(prologue, suite) {
    const name = new TextEncoder().encode(SUITES[suite]);
    let h = name.length <= HASHLEN ? cat(name, new Uint8Array(HASHLEN - name.length)) : sha256(name);
    let ck = h, k = null, n = 0;
    const s = {
      mixHash(data) { h = sha256(h, data); },
      mixKey(ikm) { const [c, t] = hkdf(ck, ikm); ck = c; k = t; n = 0; },
      encryptAndHash(pt) {
        const ct = k === null ? pt : aead(suite, true, k, n++, h, pt);
        s.mixHash(ct);
        return ct;
      },
      decryptAndHash(ct) {
        const pt = k === null ? ct : aead(suite, false, k, n++, h, ct);
        if (pt === null) refuse("bad_signature", "the handshake doesn't decrypt");
        s.mixHash(ct);
        return pt;
      },
      split: () => hkdf(ck, EMPTY),
      get h() { return h; },
    };
    s.mixHash(prologue);
    return s;
  }

  function dh(key, peer) {
    const z = key.dh(peer);
    if (!(z instanceof Uint8Array) || z.length !== DHLEN || z.every((x) => x === 0)) refuse("bad_signature", "an X25519 key that gives no shared secret");
    return z;
  }

  // (a handshake object runs its steps once, in order; any refusal kills it for good)
  function once() {
    let at = 0, dead = false;
    return (i, fn) => {
      if (dead) refuse("bad_form", "this handshake failed");
      try {
        if (i !== at) refuse("bad_form", "a handshake step out of order, or again");
        const r = fn();
        at++;
        return r;
      } catch (e) {
        dead = true; // (every refusal, an order error included)
        throw e;
      }
    };
  }

  /**
   * The initiator (the app's net sidecar). `s`: its static key ({ raw, dh }); `rs`: the responder's static public key
   * (32 bytes, its certified X25519 key); `prologue`: bytes; `suite`: "chachapoly" (the default) or "aesgcm".
   * `ephemeral`: the fixtures and vectors only.
   */
  function initiator({ s, rs, prologue, suite = "chachapoly", ephemeral = null }) {
    suiteOf(suite);
    if (rs?.length !== 32) refuse("bad_form", "a responder key is 32 bytes");
    const ss = symmetric(prologue, suite);
    ss.mixHash(rs);
    const step = once();
    let e = null;
    return Object.freeze({
      writeMessage1: (payload) => step(0, () => {
        e = ephemeral ?? generate();
        ss.mixHash(e.raw);
        ss.mixKey(dh(e, rs));                  // es
        const encS = ss.encryptAndHash(s.raw); // s
        ss.mixKey(dh(s, rs));                  // ss
        const msg = cat(e.raw, encS, ss.encryptAndHash(payload));
        if (msg.length > MAX_MESSAGE) refuse("limit", "message 1 over 65,535 bytes");
        return msg;
      }),
      /** Returns { payload, send, receive, handshakeHash }. */
      readMessage2: (msg) => step(1, () => {
        if (msg.length < DHLEN + TAG || msg.length > MAX_MESSAGE) refuse("bad_form", "message 2's length");
        const re = msg.subarray(0, DHLEN);
        ss.mixHash(re);
        ss.mixKey(dh(e, re));                  // ee
        ss.mixKey(dh(s, re));                  // se
        const payload = ss.decryptAndHash(msg.subarray(DHLEN));
        const [k1, k2] = ss.split();
        return { payload, send: sender(k1, 0, suite), receive: receiver(k2, 0, suite), handshakeHash: ss.h };
      }),
    });
  }

  /**
   * The responder (the host's broker). `s`: its static key, the certified X25519 key; `suite`: "chachapoly" (the
   * default) or "aesgcm", as the caller's authenticated context names it. `ephemeral`: fixtures only.
   */
  function responder({ s, prologue, suite = "chachapoly", ephemeral = null }) {
    suiteOf(suite);
    const ss = symmetric(prologue, suite);
    ss.mixHash(s.raw);
    const step = once();
    let re = null, rs = null;
    return Object.freeze({
      /** Returns { rs (the initiator's static key), payload }. */
      readMessage1: (msg) => step(0, () => {
        if (msg.length < DHLEN + DHLEN + TAG + TAG || msg.length > MAX_MESSAGE) refuse("bad_form", "message 1's length");
        re = msg.subarray(0, DHLEN);
        ss.mixHash(re);
        ss.mixKey(dh(s, re));                                               // es
        rs = ss.decryptAndHash(msg.subarray(DHLEN, DHLEN + DHLEN + TAG)); // s
        ss.mixKey(dh(s, rs));                                               // ss
        const payload = ss.decryptAndHash(msg.subarray(DHLEN + DHLEN + TAG));
        return { rs: Uint8Array.from(rs), payload };
      }),
      /** Returns { message, send, receive, handshakeHash }. */
      writeMessage2: (payload) => step(1, () => {
        const e = ephemeral ?? generate();
        ss.mixHash(e.raw);
        ss.mixKey(dh(e, re));                  // ee
        ss.mixKey(dh(e, rs));                  // se
        const msg = cat(e.raw, ss.encryptAndHash(payload));
        if (msg.length > MAX_MESSAGE) refuse("limit", "message 2 over 65,535 bytes");
        const [k1, k2] = ss.split();
        return { message: msg, send: sender(k2, 0, suite), receive: receiver(k1, 0, suite), handshakeHash: ss.h };
      }),
    });
  }

  return Object.freeze({ initiator, responder, atNonce });
}
