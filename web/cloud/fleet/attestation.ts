// The pairing attestation (P1', Open in Sagebrush on a GPU machine): GPU control signs, for the machine's own member, that
// a pairing code and host fingerprint are that member's machine's, and the person's approve page carries it to the
// approve route in the request body (never in a URL a server logs). This file verifies one, as control signs it
// (sagebrush-gpu packages/api src/jws.ts and tokens.ts, kind "pair-attestation"):
//
//   token     = base64url(header) "." base64url(payload) "." base64url(signature), at most TOKEN_MAX_CHARS
//   header    = exactly {"alg":"EdDSA","kid":"<kid>"}, these bytes
//   payload   = the claims' one JSON serialization: exactly v (1), kind ("pair-attestation"), jti, iat, exp, mch, inc,
//               code, hfp, sub, and aud (the environment's exact Sagebrush origin) once control sends it
//   signature = Ed25519 over the ASCII bytes of base64url(header) "." base64url(payload), under the key pinned for kid
//
// Checked in that order, and no claim is read before the signature holds over the exact received text. Then the
// claims, against what the approve route knows: the pairing's code and fingerprint, the approving session's own
// person (sub, exact; never an email), this environment (aud, exact: required when `requireAud`, and checked whenever
// present; SEC: required before any course member's host pairs through P1'), and the clock (exp at most ATTEST_LIFE_S
// after iat; ATTEST_SKEW_S of skew).
// The caller spends jti once (store.ts) and keeps mch/inc with the host. No key is ever taken from the token or
// fetched: `keys` is the reviewed pin, kid to the raw 32-byte public key.

export const TOKEN_MAX_CHARS = 4096;
/** An attestation lives at most this long (s): control signs exp <= iat + 600, never past the code's own expiry. */
export const ATTEST_LIFE_S = 600;
/** The clock skew allowed against iat and exp (s). */
export const ATTEST_SKEW_S = 60;
const KEYS = ["v", "kind", "jti", "iat", "exp", "mch", "inc", "code", "hfp", "sub"] as const;
const JTI = /^[A-Za-z0-9_-]{22}$/;
const B64URL = /^[A-Za-z0-9_-]*$/;

export type Attestation = Readonly<{ v: 1; kind: "pair-attestation"; jti: string; iat: number; exp: number; mch: string; inc: number | string; code: string; hfp: string; sub: string; aud?: string }>;
export type AttestCheck = { ok: true; claims: Attestation; kid: string } | { ok: false; reason: string };

const enc = new TextEncoder();
const dec = new TextDecoder("utf-8", { fatal: true });

/** The bytes of canonical base64url (no padding, no other characters, no set trailing bits), or null. */
export function b64urlDecode(s: string): Uint8Array | null {
  if (!B64URL.test(s) || s.length % 4 === 1) return null;
  let bin: string;
  try { bin = atob(s.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (s.length % 4)) % 4)); } catch { return null; }
  const out = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  let back = "";
  for (const b of out) back += String.fromCharCode(b);
  return btoa(back).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "") === s ? out : null;
}

/**
 * Verify `token` against the pinned `keys` (kid to raw 32-byte Ed25519 public key) and what the approve route expects:
 * the pairing's `code` and `hfp`, the approving session's `sub`, at `nowS` (seconds).
 */
export async function verifyAttestation(token: unknown, keys: Readonly<Record<string, Uint8Array>>,
  expect: { code?: string; hfp: string; sub: string; aud: string; requireAud: boolean; nowS: number }): Promise<AttestCheck> {
  const fail = (reason: string): AttestCheck => ({ ok: false, reason });
  // ---- size and shape, before anything is decoded
  if (typeof token !== "string") return fail("not a string");
  if (token.length > TOKEN_MAX_CHARS) return fail("too long");
  const parts = token.split(".");
  if (parts.length !== 3) return fail("shape");
  const [h, p, s] = parts as [string, string, string];
  // ---- the header: exactly the one header text, a pinned kid
  const hb = b64urlDecode(h);
  let ht: string;
  try { if (!hb) return fail("header encoding"); ht = dec.decode(hb); } catch { return fail("header encoding"); }
  const m = /^\{"alg":"EdDSA","kid":"([A-Za-z0-9_-]{1,64})"\}$/.exec(ht);
  if (!m) return fail("header");
  const raw = Object.hasOwn(keys, m[1]!) ? keys[m[1]!] : undefined;
  if (!(raw instanceof Uint8Array) || raw.length !== 32) return fail("unknown kid");
  // ---- the signature, over the exact received signing input
  const pb = b64urlDecode(p), sb = b64urlDecode(s);
  if (!pb) return fail("payload encoding");
  if (!sb || sb.length !== 64) return fail("signature encoding");
  let good = false;
  try {
    const key = await crypto.subtle.importKey("raw", Uint8Array.from(raw), { name: "Ed25519" }, false, ["verify"]);
    good = await crypto.subtle.verify("Ed25519", key, Uint8Array.from(sb), enc.encode(`${h}.${p}`));
  } catch { return fail("signature"); }
  if (!good) return fail("signature");
  // ---- only now the payload: JSON, its one serialization, exactly the claim keys
  let text: string, c: Record<string, unknown>;
  try { text = dec.decode(pb); c = JSON.parse(text); } catch { return fail("payload"); }
  if (!c || typeof c !== "object" || Array.isArray(c) || JSON.stringify(c) !== text) return fail("payload");
  const ks = Object.keys(c), hasAud = Object.hasOwn(c, "aud");
  if (ks.length !== KEYS.length + (hasAud ? 1 : 0) || !KEYS.every((k) => Object.hasOwn(c, k))) return fail("claims");
  if (c.v !== 1 || c.kind !== "pair-attestation") return fail("kind");
  if (typeof c.jti !== "string" || !JTI.test(c.jti)) return fail("jti");
  const iat = c.iat, exp = c.exp;
  if (!Number.isSafeInteger(iat) || !Number.isSafeInteger(exp) || (exp as number) <= (iat as number) || (exp as number) - (iat as number) > ATTEST_LIFE_S) return fail("lifetime");
  if ((iat as number) > expect.nowS + ATTEST_SKEW_S) return fail("issued in the future");
  if ((exp as number) + ATTEST_SKEW_S <= expect.nowS) return fail("expired");
  if (typeof c.mch !== "string" || !c.mch || (typeof c.inc !== "number" && typeof c.inc !== "string")) return fail("machine");
  // ---- which environment it's for, then what this approve is: the pairing's code and fingerprint, the approving person
  if (hasAud ? c.aud !== expect.aud : expect.requireAud) return fail("aud");
  // (the code: exactly, when the caller has it; approve has only the code's hash, and compares the hash of this one)
  if (typeof c.code !== "string" || (expect.code !== undefined && c.code !== expect.code)) return fail("code");
  if (c.hfp !== expect.hfp) return fail("hfp");
  if (typeof c.sub !== "string" || c.sub !== expect.sub) return fail("sub");
  return { ok: true, claims: c as unknown as Attestation, kid: m[1]! };
}
