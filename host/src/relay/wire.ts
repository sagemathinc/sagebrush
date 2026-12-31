// What the relay (relay.ts) and a host's link to it (link/relaylink.ts) agree on: a host's relay id, the relay's origin,
// and the exact texts a host signs. Ed25519 through pinned @noble (the same library the page's Noise adapter uses),
// verified strictly: RFC 8032's encoding rules (not ZIP-215's), and no small-order public key. No Node or Bun module:
// the hosted relay (web/cloud/hostrelay, a Worker) uses this file as the self-hosted one (relay.ts) does.
import { ed25519 } from "@noble/curves/ed25519.js";
import { sha256 } from "@noble/hashes/sha2.js";

const te = new TextEncoder();
const B32 = "abcdefghijklmnopqrstuvwxyz234567";
export const b32lower = (b: Uint8Array) => { let bits = 0, v = 0, out = ""; for (const x of b) { v = ((v << 8) | x) & 0xffff; bits += 8; while (bits >= 5) { out += B32[(v >>> (bits - 5)) & 31]; bits -= 5; } } if (bits) out += B32[(v << (5 - bits)) & 31]; return out; };

/** A host's relay id: 26 base32 letters from its Ed25519 public key, so only that key's holder can register it. */
export const idOf = (pub: Uint8Array) => { const pre = te.encode("sb-relay/1 id "), b = new Uint8Array(pre.length + pub.length); b.set(pre); b.set(pub, pre.length); return b32lower(sha256(b)).slice(0, 26); };
export const ID_RE = /^[a-z2-7]{26}$/;
/** A pipe's id: 16 random bytes, base64url. */
export const PIPE_RE = /^[A-Za-z0-9_-]{22}$/;

/** A relay's origin, as both sides name it: ws: or wss:, the host in lower case, no default port, no path.
 *  (http: and https: are taken as ws: and wss:, so a relay URL may be written either way.) */
export function relayOrigin(url: string): string {
  const u = new URL(url);
  const scheme = { "ws:": "ws:", "http:": "ws:", "wss:": "wss:", "https:": "wss:" }[u.protocol];
  if (!scheme) throw new Error(`a relay URL is ws:, wss:, http: or https:, not ${u.protocol}`);
  const port = u.port && !((scheme === "ws:" && u.port === "80") || (scheme === "wss:" && u.port === "443")) ? `:${u.port}` : "";
  return `${scheme}//${u.hostname.toLowerCase()}${port}`;
}

/** Which run of a host's program registers ("run" in its register message): a number it makes as it starts, never kept or
 *  signed. It gives no right; it only tells a host that comes again from a second computer with the same key. */
export const RUN_RE = /^[A-Za-z0-9_-]{16,64}$/;
/** Said to that second one, which is kept out (4410) while the first one answers */
export const TWICE = "another computer is running as this host";

/** What a host signs to register: bound to the relay's own origin and the fresh nonce of this one connection, so a
 *  signature made for one relay, or for an earlier connection, proves nothing at another or later. */
export const registerText = (origin: string, nonce: string) => `sb-relay/1 register ${origin} ${nonce}`;
/** What a host signs to take one pipe (a pipe id is random and used once). */
export const acceptText = (origin: string, pipe: string) => `sb-relay/1 accept ${origin} ${pipe}`;

/** What an agent outside signs to be let in as a client, by its key and with no token (docs/outside.md): bound to the relay,
 *  the host it asks for and the fresh nonce of this one connection. */
export const connectText = (origin: string, host: string, nonce: string) => `sb-relay/1 connect ${origin} ${host} ${nonce}`;
/** What a host signs that reaches another host as a client, by its token with its key named beside it: bound to the relay, the
 *  host it dials and the fresh nonce of this one connection. The word after the version is this text's alone, as in each of
 *  the others, and an origin has no space in it: so no signature made for one of them is good for another. */
export const reachText = (origin: string, host: string, nonce: string) => `sb-relay/1 reach ${origin} ${host} ${nonce}`;
/** What a client may send between a connect that names its key ("key", beside its token) and the signature it's asked for, in
 *  bytes and in messages: held for the pipe. That is one message of 96 bytes,
 *  always: the channel's first (Noise IK: a key of 32, a sealed key of 48, a tag of 16), and no other can be made before the
 *  host has answered it (channel.mjs), so requests wait on the client's side, however many. It needn't wait for the challenge, so it can speak to a relay that asks for none. */
export const UNSIGNED_BYTES = 1024, UNSIGNED_FRAMES = 4;
/** What it signs for the link it shows the person: that this key asks to be let in at this relay, until then (ms). Without
 *  it nobody can put a key they only saw under an account of theirs. */
export const joinText = (origin: string, until: number) => `sb-relay/1 join ${origin} ${until}`;

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
/** bytes as unpadded base64url */
export const b64u = (b: Uint8Array) => { let out = ""; for (let i = 0; i < b.length; i += 3) { const n = (b[i] << 16) | ((b[i + 1] ?? 0) << 8) | (b[i + 2] ?? 0); out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + (i + 1 < b.length ? B64[(n >> 6) & 63] : "") + (i + 2 < b.length ? B64[n & 63] : ""); } return out; };
/** base64url text to bytes, or null when it isn't exactly canonical unpadded base64url of `len` bytes. */
export function unb64u(s: unknown, len: number): Uint8Array | null {
  if (typeof s !== "string" || !/^[A-Za-z0-9_-]*$/.test(s) || s.length % 4 === 1) return null;
  const b = new Uint8Array(Math.floor((s.length * 3) / 4));
  let bits = 0, v = 0, j = 0;
  for (const c of s) { v = (v << 6) | B64.indexOf(c); bits += 6; if (bits >= 8) { b[j++] = (v >> (bits - 8)) & 255; bits -= 8; } }
  return b.length === len && b64u(b) === s ? b : null;
}

/** An Ed25519 signing key from its 32-byte seed. */
export function signer(seed: Uint8Array) {
  if (seed.length !== 32) throw new Error("an Ed25519 seed is 32 bytes");
  const sk = Uint8Array.from(seed);
  const pub = ed25519.getPublicKey(sk);
  return Object.freeze({ pub, sign: (text: string) => b64u(ed25519.sign(te.encode(text), sk)) });
}

/** A strict check of a signature over `text`; false (never a throw) for anything malformed. */
// (written for the pinned @noble/curves 1.x (package.json): under 2.x, Point.fromHex takes other input, so this check
// returns false for every signature (it fails closed, and nothing registers). Port it before bumping the pin; the relay
// suite's valid-signature rows catch a bump that wasn't.)
export function verifySig(pub: Uint8Array, text: string, sig: unknown): boolean {
  const s = unb64u(sig, 64);
  if (!s || pub.length !== 32) return false;
  try {
    if (ed25519.Point.fromHex(pub).isSmallOrder()) return false;
    return ed25519.verify(s, te.encode(text), pub, { zip215: false });
  } catch { return false; }
}
