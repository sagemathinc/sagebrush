// The opaque collection-blob URL, FILES_ORIGIN/p/x/<token> (LTI amendment 5
// r5 §4.3, sha 179f022f): a 5-minute bearer capability for one immutable R2
// object version (its key plus etag), issued by an LTI course's `Course`
// object, which alone counts and caps issuance per key (`url_issued`), and
// redeemed by the files Worker (server.ts handleSyncFiles).  Unlike the
// device form /p/<key>?exp&sig, nothing per-member or per-collection is in
// clear.
//
//   token = base64url(header ‖ nonce ‖ ciphertext ‖ tag), always 305 B (407 characters)
//   header (21 B, in clear) = version (1, 0x01) ‖ day (4, UTC YYYYMMDD as a big-endian uint32) ‖ course_key (16)
//   k = HKDF-SHA256(ikm = SYNC_URL_KEY, salt = 32 zero bytes, info = "sync-blob-url-v1|" ‖ course_key ‖ "|" ‖ day, L = 32)
//   AES-256-GCM, a random 96-bit nonce, a 128-bit tag, AAD = "sync-blob-url" ‖ version ‖ day ‖ course_key
//   plaintext (256 B) = purpose (1) ‖ exp (8, big-endian ms) ‖ cid (32) ‖ sha256 (32) ‖ etag_len (1) ‖ etag (≤ 64)
//                       ‖ key_len (2) ‖ R2 key, zero-padded

export const TOKEN_VERSION = 1;
export const PURPOSE_COLLECTION_BLOB = 1;
export const TOKEN_BYTES = 305;
export const TOKEN_CHARS = 407;
export const TOKEN_MS = 5 * 60_000;
const HEADER = 21;
const NONCE = 12;
const PLAIN = 256;
const TAG = 16;
const MAX_ETAG = 64;
const enc = new TextEncoder();

export interface BlobGrant {
  /** ms since the epoch: issuance sets now + TOKEN_MS exactly */
  exp: number;
  /** 64 lowercase hex characters each */
  cid: string;
  sha256: string;
  /** the object's R2 etag, ≤ 64 ASCII bytes */
  etag: string;
  /** the R2 key, ASCII */
  key: string;
}

/** The UTC date of `ms` as YYYYMMDD. */
export function utcDay(ms: number): number {
  const d = new Date(ms);
  return d.getUTCFullYear() * 10_000 + (d.getUTCMonth() + 1) * 100 + d.getUTCDate();
}

// Derived keys, cached per (secret, course, day): the secret enters the cache
// key only as its SHA-256 (computed per call; nothing keyed by the secret
// itself is kept), so a key derived under one SYNC_URL_KEY is never
// used under another, in either direction, whichever warmed the module first.
// Bounded: at most 256 entries, cleared whole when full.
const keys = new Map<string, Promise<CryptoKey>>();
async function dayKey(secret: string, courseKey: Uint8Array, day: number): Promise<CryptoKey> {
  const print = hex(new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(secret))));
  const name = `${print}:${hex(courseKey)}:${day}`;
  let k = keys.get(name);
  if (!k) {
    if (keys.size >= 256) keys.clear();
    k = (async () => {
      const ikm = await crypto.subtle.importKey("raw", enc.encode(secret), "HKDF", false, ["deriveKey"]);
      const info = concat(enc.encode("sync-blob-url-v1|"), courseKey, enc.encode("|"), u32(day));
      return crypto.subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt: new Uint8Array(32), info }, ikm, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
    })();
    keys.set(name, k);
  }
  return k;
}

function aad(day: number, courseKey: Uint8Array): Uint8Array {
  return concat(enc.encode("sync-blob-url"), Uint8Array.of(TOKEN_VERSION), u32(day), courseKey);
}

/**
 * Seals a grant under (course, day).  The caller (Course) has already
 * counted this issuance durably for exactly this `day`, before calling.
 * Throws on any field outside its width: nothing is issued then.
 */
export async function sealBlobToken(secret: string, courseKey: Uint8Array, day: number, g: BlobGrant): Promise<string> {
  if (!secret) throw new Error("no key");
  if (courseKey.length !== 16) throw new Error("course_key must be 16 bytes");
  if (!Number.isInteger(day) || day < 19_700_101 || day > 99_991_231) throw new Error("bad day");
  if (!Number.isSafeInteger(g.exp) || g.exp < 0) throw new Error("bad exp");
  if (!/^[0-9a-f]{64}$/.test(g.cid) || !/^[0-9a-f]{64}$/.test(g.sha256)) throw new Error("bad cid or sha256");
  const etag = ascii(g.etag);
  const key = ascii(g.key);
  if (etag.length > MAX_ETAG) throw new Error("etag too long");
  if (key.length === 0 || 1 + 8 + 32 + 32 + 1 + etag.length + 2 + key.length > PLAIN) throw new Error("key too long");
  const p = new Uint8Array(PLAIN);
  const v = new DataView(p.buffer);
  let o = 0;
  p[o++] = PURPOSE_COLLECTION_BLOB;
  v.setBigUint64(o, BigInt(g.exp));
  o += 8;
  p.set(unhex(g.cid), o);
  o += 32;
  p.set(unhex(g.sha256), o);
  o += 32;
  p[o++] = etag.length;
  p.set(etag, o);
  o += etag.length;
  v.setUint16(o, key.length);
  o += 2;
  p.set(key, o);
  const nonce = crypto.getRandomValues(new Uint8Array(NONCE));
  const k = await dayKey(secret, courseKey, day);
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce, additionalData: aad(day, courseKey), tagLength: 128 }, k, p));
  const out = concat(Uint8Array.of(TOKEN_VERSION), u32(day), courseKey, nonce, sealed);
  if (out.length !== TOKEN_BYTES) throw new Error("token width");
  return b64url(out);
}

export type Opened = { ok: BlobGrant & { day: number; courseKey: string } } | { error: "invalid" | "expired" };

/**
 * Opens a token at `now`.  Refuses anything that isn't exactly one canonical
 * token: another length or alphabet, another version, a day other than today
 * or yesterday (UTC), an authentication failure, another purpose, a length
 * field past its slot, nonzero padding, or an expiry passed or further than
 * a token's lifetime (plus a minute of skew) ahead.
 */
export async function openBlobToken(secret: string, token: string, now: number): Promise<Opened> {
  if (!secret || token.length !== TOKEN_CHARS || !/^[A-Za-z0-9_-]+$/.test(token)) return { error: "invalid" };
  const b = unb64url(token);
  if (!b || b.length !== TOKEN_BYTES || b64url(b) !== token) return { error: "invalid" };
  if (b[0] !== TOKEN_VERSION) return { error: "invalid" };
  const day = new DataView(b.buffer, b.byteOffset).getUint32(1);
  if (day !== utcDay(now) && day !== utcDay(now - 86_400_000)) return { error: "expired" };
  const courseKey = b.slice(5, HEADER);
  let p: Uint8Array;
  try {
    const k = await dayKey(secret, courseKey, day);
    p = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: b.slice(HEADER, HEADER + NONCE), additionalData: aad(day, courseKey), tagLength: 128 }, k, b.slice(HEADER + NONCE)));
  } catch {
    return { error: "invalid" };
  }
  if (p.length !== PLAIN || p[0] !== PURPOSE_COLLECTION_BLOB) return { error: "invalid" };
  const v = new DataView(p.buffer, p.byteOffset);
  let o = 1;
  const exp = Number(v.getBigUint64(o));
  o += 8;
  const cid = hex(p.subarray(o, o + 32));
  o += 32;
  const sha256 = hex(p.subarray(o, o + 32));
  o += 32;
  const el = p[o++];
  if (el > MAX_ETAG || o + el + 2 > PLAIN) return { error: "invalid" };
  const etag = p.subarray(o, o + el);
  o += el;
  const kl = v.getUint16(o);
  o += 2;
  if (kl === 0 || o + kl > PLAIN) return { error: "invalid" };
  const key = p.subarray(o, o + kl);
  o += kl;
  for (; o < PLAIN; o++) if (p[o] !== 0) return { error: "invalid" };
  if (!isAscii(etag) || !isAscii(key)) return { error: "invalid" };
  if (!Number.isSafeInteger(exp) || exp > now + TOKEN_MS + 60_000) return { error: "invalid" };
  if (exp < now) return { error: "expired" };
  return { ok: { exp, cid, sha256, etag: String.fromCharCode(...etag), key: String.fromCharCode(...key), day, courseKey: hex(courseKey) } };
}

function ascii(s: string): Uint8Array {
  if (typeof s !== "string" || !/^[\x21-\x7e]*$/.test(s)) throw new Error("not printable ASCII");
  return enc.encode(s);
}
function isAscii(b: Uint8Array): boolean {
  for (const c of b) if (c < 0x21 || c > 0x7e) return false;
  return true;
}
function u32(n: number): Uint8Array {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, n);
  return b;
}
function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}
function hex(b: Uint8Array): string {
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}
function unhex(s: string): Uint8Array {
  const b = new Uint8Array(s.length / 2);
  for (let i = 0; i < b.length; i++) b[i] = parseInt(s.slice(2 * i, 2 * i + 2), 16);
  return b;
}
function b64url(b: Uint8Array): string {
  let s = "";
  for (const x of b) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function unb64url(s: string): Uint8Array | null {
  try {
    const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (s.length % 4)) % 4));
    return Uint8Array.from(bin, (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
}
