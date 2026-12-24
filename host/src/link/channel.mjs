// The encrypted channel between a client (a browser, the terminal client, the app) and a host, over any byte pipe (the
// relay, loopback, later an ssh tunnel): Noise_IK_25519_AESGCM_SHA256 on master's reviewed Noise core
// (web/workspace/fleet/channel/noise-core.mjs; AES-GCM, which a browser's WebCrypto has), the client the initiator,
// the host the responder. The client already knows the host's static key (from the pairing link the host printed),
// so nothing in the path can stand in for the host; the host learns the client's static key, its device key, in
// message 1, and decides itself what that key may do (sessions.ts). Protocol version 1's framing (the prototype's):
//   - the prologue binds the handshake to this protocol and to the host's relay id;
//   - after the handshake, every pipe message is one Noise transport message, whose plaintext is a flag byte (1: the
//     last piece of a text, 0: more follows) and up to CHUNK bytes of UTF-8; a text is at most MAX_TEXT bytes, or the
//     channel's own lower limit (setLimit: the host's, before a client has paired).
// The Noise nonces are exact counters, so a dropped, reordered, replayed or forged message kills the channel for good.
// Platform-neutral (no node: import): the caller passes makeNoise(adapter), so a page can take this file as it is.

export const CHUNK = 60_000;
export const SUITE = "aesgcm";
export const MAX_TEXT = 16 << 20;
const te = new TextEncoder(), td = new TextDecoder("utf-8", { fatal: true });
const EMPTY = new Uint8Array(0);

/** The handshake's prologue: the protocol and the host's relay id. */
export const prologue = (hostId) => te.encode(`sagebrush-host-channel/1 ${hostId}`);

function transport(send, receive) {
  let parts = [], size = 0, dead = false, limit = MAX_TEXT;
  return Object.freeze({
    /** A text as the pipe messages to send, in order. */
    seal(text) {
      const b = te.encode(text);
      if (b.length > MAX_TEXT) throw new Error("a message over 16 MiB");
      const out = [];
      for (let at = 0; at === 0 || at < b.length; at += CHUNK) {
        const piece = b.subarray(at, at + CHUNK), last = at + CHUNK >= b.length;
        const pt = new Uint8Array(piece.length + 1);
        pt[0] = last ? 1 : 0; pt.set(piece, 1);
        out.push(send.encrypt(EMPTY, pt));
      }
      return out;
    },
    /** One pipe message in: the whole text once its last piece is here, else null. Throws (for good) on anything bad. */
    open(msg) {
      if (dead) throw new Error("this channel failed");
      try {
        const pt = receive.decrypt(EMPTY, msg);
        if (pt.length < 1 || pt[0] > 1) throw new Error("a bad piece");
        size += pt.length - 1;
        if (size > limit) throw new Error(`a message over ${limit} bytes`);
        parts.push(pt.slice(1));
        if (pt[0] === 0) return null;
        const all = new Uint8Array(size);
        let at = 0; for (const p of parts) { all.set(p, at); at += p.length; }
        parts = []; size = 0;
        return td.decode(all);
      } catch (e) { dead = true; throw e; }
    },
    /** The largest text this side takes from now on (at most MAX_TEXT). */
    setLimit(n) { limit = Math.min(MAX_TEXT, n); },
  });
}

/** The client's side: message 1 now, then finish(message 2) gives the channel. `s`: the client's static key; `rs`: the
 *  host's static public key (32 bytes); `hostId`: the host's relay id. */
export function initiate(noise, { s, rs, hostId }) {
  const hs = noise.initiator({ s, rs, prologue: prologue(hostId), suite: SUITE });
  const message = hs.writeMessage1(EMPTY);
  return { message, finish: (m2) => { const r = hs.readMessage2(m2); return transport(r.send, r.receive); } };
}

/** The host's side, given message 1: the client's static key (rs), message 2 to send back, and the channel. */
export function respond(noise, { s, hostId }, m1) {
  const hs = noise.responder({ s, prologue: prologue(hostId), suite: SUITE });
  const { rs } = hs.readMessage1(m1);
  const r = hs.writeMessage2(EMPTY);
  return { rs, message: r.message, channel: transport(r.send, r.receive) };
}
