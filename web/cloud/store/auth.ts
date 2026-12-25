// sb-store's credentials: stateless scoped tokens, owner keys, and AWS SigV4 verification. Web Crypto only.
//
// Nothing is stored per token: a token's claims are verified by recomputing their MAC.

import { b64uDecode, b64uEncode, hex } from "./backend.ts";

const te = new TextEncoder();

export type Mode = "ro" | "rw" | "prune" | "cleanup";

export interface Claims {
  v: string;
  m: Mode;
  e: number;
  /** the store key's id it was minted under */
  k?: string;
  /** the volume's epoch it was minted in (none: 0): a token from before the volume's current epoch writes nothing */
  n?: number;
  h?: string;
  r?: string;
  b?: string;
  p?: string[];
}

export const DEFAULT_BUCKET = "sb";
export const volumePrefix = (v: string) => `vols/${v}/`;
export const claimBucket = (c: Claims) => c.b ?? DEFAULT_BUCKET;
export const claimPrefixes = (c: Claims) => c.p ?? [volumePrefix(c.v)];

/** The store's keys: the current one (minting and verifying) and, during a rotation, the previous one (verifying). */
export interface Keyring {
  current: { id: string; key: Uint8Array };
  prev?: { id: string; key: Uint8Array };
}
export const KEY_ID_RE = /^[A-Za-z0-9]{1,8}$/;
// (a claim with no key id was minted under id "1": the first key's tokens stay as short as they were)
export const ringKey = (ring: Keyring, id: string | undefined) => {
  const k = id ?? "1";
  return k === ring.current.id ? ring.current : ring.prev && k === ring.prev.id ? ring.prev : undefined;
};

// ---------- HMAC / hashing ----------

const keyCache = new Map<string, Promise<CryptoKey>>();
function hmacKey(raw: Uint8Array): Promise<CryptoKey> {
  const id = b64uEncode(raw);
  let k = keyCache.get(id);
  if (!k) {
    k = crypto.subtle.importKey("raw", raw, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    if (keyCache.size > 1000) keyCache.clear();
    keyCache.set(id, k);
  }
  return k;
}

export async function hmac(key: Uint8Array, msg: string | Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.sign("HMAC", await hmacKey(key), typeof msg === "string" ? te.encode(msg) : msg));
}

export async function sha256hex(data: string | Uint8Array): Promise<string> {
  return hex(await crypto.subtle.digest("SHA-256", typeof data === "string" ? te.encode(data) : data));
}

/** Constant-time comparison of two strings of the same alphabet. */
export function safeEq(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

// ---------- tokens ----------

function encodeClaims(c: Claims): string {
  // (a fixed key order, defaults left out: the same claims always encode the same)
  const o: Record<string, unknown> = { v: c.v, m: c.m, e: c.e };
  if (c.k) o.k = c.k;
  if (c.n) o.n = c.n;
  if (c.h) o.h = c.h;
  if (c.r) o.r = c.r;
  if (c.b && c.b !== DEFAULT_BUCKET) o.b = c.b;
  if (c.p && !(c.p.length === 1 && c.p[0] === volumePrefix(c.v))) o.p = c.p;
  return JSON.stringify(o);
}

async function claimsMac(storeKey: Uint8Array, claimsJson: string): Promise<string> {
  return b64uEncode((await hmac(storeKey, "sb-claims\n" + claimsJson)).subarray(0, 16));
}

export async function secretFor(storeKey: Uint8Array, accessKeyId: string): Promise<string> {
  return b64uEncode(await hmac(storeKey, "secret\n" + accessKeyId));
}

export interface Minted {
  accessKeyId: string;
  secretAccessKey: string;
  sessionToken?: string;
}

export async function mintToken(ring: Keyring, claims: Claims): Promise<Minted> {
  const c: Claims = { ...claims, ...(ring.current.id === "1" ? {} : { k: ring.current.id }) };
  const storeKey = ring.current.key;
  const json = encodeClaims(c);
  const mac = await claimsMac(storeKey, json);
  let accessKeyId = "SBT1" + b64uEncode(te.encode(json)) + "." + mac;
  let sessionToken: string | undefined;
  if (accessKeyId.length > 128) {
    accessKeyId = "SBT2" + mac;
    sessionToken = b64uEncode(te.encode(json));
  }
  return { accessKeyId, secretAccessKey: await secretFor(storeKey, accessKeyId), ...(sessionToken ? { sessionToken } : {}) };
}

export type TokenCheck = { ok: true; claims: Claims; key: Uint8Array } | { ok: false; code: "InvalidAccessKeyId" | "ExpiredToken" | "InvalidToken"; msg: string };

/** The claims of a token (accessKeyId and, for SBT2, the session token), if its MAC holds and it hasn't expired. */
export async function checkToken(ring: Keyring, accessKeyId: string, sessionToken: string | null, now: number): Promise<TokenCheck> {
  let json: string, mac: string;
  try {
    if (accessKeyId.startsWith("SBT1")) {
      const dot = accessKeyId.indexOf(".");
      if (dot < 0) throw 0;
      json = new TextDecoder().decode(b64uDecode(accessKeyId.slice(4, dot)));
      mac = accessKeyId.slice(dot + 1);
    } else if (accessKeyId.startsWith("SBT2")) {
      if (!sessionToken) return { ok: false, code: "InvalidToken", msg: "this access key needs its session token" };
      json = new TextDecoder().decode(b64uDecode(sessionToken));
      mac = accessKeyId.slice(4);
    } else throw 0;
  } catch {
    return { ok: false, code: "InvalidAccessKeyId", msg: "not an sb-store access key" };
  }
  let c: Claims;
  try { c = JSON.parse(json); } catch { return { ok: false, code: "InvalidAccessKeyId", msg: "malformed claims" }; }
  if (!c || typeof c !== "object" || (c.k !== undefined && typeof c.k !== "string")) return { ok: false, code: "InvalidAccessKeyId", msg: "malformed claims" };
  const rk = ringKey(ring, c.k);
  if (!rk || !safeEq(mac, await claimsMac(rk.key, json))) return { ok: false, code: "InvalidAccessKeyId", msg: "the access key isn't valid here" };
  if (typeof c.e !== "number" || c.e <= now) return { ok: false, code: "ExpiredToken", msg: "the token has expired; mint a new one" };
  return { ok: true, claims: c, key: rk.key };
}

// ---------- owner keys and the owner's signed requests ----------

/** A volume's owner key, derived from the store key (stateless): base64url of 32 bytes. */
export async function ownerKeyFor(storeKey: Uint8Array, volume: string): Promise<string> {
  return b64uEncode(await hmac(storeKey, "owner\n" + volume));
}

/** Whether a signature is the volume's owner's, under the current store key or (during a rotation) the previous one. */
export async function checkOwnerSigRing(ring: Keyring, volume: string, msg: string, sig: string): Promise<boolean> {
  for (const rk of [ring.current, ...(ring.prev ? [ring.prev] : [])]) {
    if (await checkOwnerSig(await ownerKeyFor(rk.key, volume), msg, sig)) return true;
  }
  return false;
}

/**
 * Checks `Authorization: SBOwner <b64u(HMAC(ownerKey, msg))>`. The HMAC key is the owner key's 32 decoded bytes; the
 * owner key string's own UTF-8 bytes are accepted too (a client that HMACs with the string as it was handed out).
 */
export async function checkOwnerSig(ownerKey: string, msg: string, sig: string): Promise<boolean> {
  for (const k of [b64uDecode(ownerKey), te.encode(ownerKey)]) {
    if (safeEq(sig, b64uEncode(await hmac(k, msg)))) return true;
  }
  return false;
}

// ---------- SigV4 ----------

/** RFC 3986 encoding as SigV4 wants it: everything but A-Z a-z 0-9 - _ . ~ */
export function uriEncode(s: string): string {
  return encodeURIComponent(s).replace(/[!'()*]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase());
}

function decodeQ(s: string): string {
  try { return decodeURIComponent(s); } catch { return s; }
}

/** The canonical query string from a raw query (without "?"), re-encoded the way SigV4 does. */
export function canonicalQuery(rawQuery: string): string {
  if (!rawQuery) return "";
  const pairs = rawQuery.split("&").filter((x) => x.length).map((p) => {
    const i = p.indexOf("=");
    const k = i < 0 ? p : p.slice(0, i), v = i < 0 ? "" : p.slice(i + 1);
    return [uriEncode(decodeQ(k)), uriEncode(decodeQ(v))] as [string, string];
  });
  pairs.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0));
  return pairs.map(([k, v]) => `${k}=${v}`).join("&");
}

export interface ParsedAuth {
  accessKeyId: string;
  date: string;
  region: string;
  service: string;
  signedHeaders: string[];
  signature: string;
}

export function parseAuthorization(h: string): ParsedAuth | null {
  const m = /^AWS4-HMAC-SHA256\s+(.*)$/.exec(h.trim());
  if (!m) return null;
  const parts: Record<string, string> = {};
  for (const kv of m[1].split(",")) {
    const i = kv.indexOf("=");
    if (i > 0) parts[kv.slice(0, i).trim()] = kv.slice(i + 1).trim();
  }
  const cred = parts.Credential?.split("/");
  if (!cred || cred.length !== 5 || cred[4] !== "aws4_request" || !parts.SignedHeaders || !parts.Signature) return null;
  return { accessKeyId: cred[0], date: cred[1], region: cred[2], service: cred[3], signedHeaders: parts.SignedHeaders.split(";"), signature: parts.Signature };
}

/** Parses an x-amz-date (20261218T120000Z) to unix seconds, or NaN. */
export function amzDateSeconds(d: string): number {
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(d);
  if (!m) return NaN;
  return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) / 1000;
}

async function signingKey(secret: string, date: string, region: string, service: string): Promise<Uint8Array> {
  let k = await hmac(te.encode("AWS4" + secret), date);
  k = await hmac(k, region);
  k = await hmac(k, service);
  return hmac(k, "aws4_request");
}

/**
 * The SigV4 signature for a request as seen by the server: `path` is the raw (still percent-encoded) path the client
 * sent, `rawQuery` the raw query, `header(name)` a header's value (Host as the client sent it).
 */
export async function sigV4(o: {
  method: string; path: string; rawQuery: string; header: (n: string) => string | null; signedHeaders: string[];
  payloadHash: string; amzDate: string; region: string; service: string; secret: string;
}): Promise<string> {
  const canonHeaders = o.signedHeaders.map((n) => `${n}:${(o.header(n) ?? "").trim().replace(/\s+/g, " ")}\n`).join("");
  const creq = [o.method, o.path, canonicalQuery(o.rawQuery), canonHeaders, o.signedHeaders.join(";"), o.payloadHash].join("\n");
  const scope = `${o.amzDate.slice(0, 8)}/${o.region}/${o.service}/aws4_request`;
  const sts = ["AWS4-HMAC-SHA256", o.amzDate, scope, await sha256hex(creq)].join("\n");
  return hex(await hmac(await signingKey(o.secret, o.amzDate.slice(0, 8), o.region, o.service), sts));
}
