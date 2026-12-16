// Passwords and one-time passwords for a self-hosted site's built-in sign-in.  Only verifiers are stored: scrypt with
// parameters fixed by the verifier's version, never taken from storage or a request.  A comparison is constant-time,
// and an account without a usable verifier is checked against a fixed dummy one, so every refusal costs the same.
import { randomBytes, randomInt, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { Gate } from "./limits.ts";

/** Version 1: scrypt N = 2^17, r = 8, p = 1, a 32-byte salt and a 32-byte key (OWASP's minimum); maxmem fixed */
export const VERIFIER_V1 = 1;
const V1 = { N: 2 ** 17, r: 8, p: 1, keylen: 32, saltlen: 32, maxmem: 256 * 1024 * 1024 } as const;

export interface Verifier { version: number; salt: Buffer; key: Buffer }

/** A password's bounds: at least 15 Unicode code points, at most 1,024 UTF-8 bytes, used exactly as given */
export const PASSWORD_MIN_CODEPOINTS = 15, PASSWORD_MAX_BYTES = 1024;
export function passwordProblem(p: unknown): string | null {
  if (typeof p !== "string") return "a password is required";
  if (Buffer.byteLength(p, "utf8") > PASSWORD_MAX_BYTES) return `at most ${PASSWORD_MAX_BYTES} bytes`;
  if ([...p].length < PASSWORD_MIN_CODEPOINTS) return `at least ${PASSWORD_MIN_CODEPOINTS} characters`;
  return null;
}

/**
 * The process's one scrypt gate: every derivation a running server makes (sign-in, a password change, an admin's or
 * the host's create and reset, a resumed reset at startup) waits here, so they share one envelope.  Nothing holds it
 * while waiting for anything else, so no caller can deadlock on it; past its queue or its wait, a derivation answers
 * null (busy) before computing.
 */
export const SCRYPT_GATE = new Gate();

const derive = (secret: string, salt: Buffer, gate: Gate): Promise<Buffer | null> =>
  gate.run(() => new Promise<Buffer>((resolve, reject) => scryptCb(Buffer.from(secret, "utf8"), salt, V1.keylen, { N: V1.N, r: V1.r, p: V1.p, maxmem: V1.maxmem }, (e, k) => (e ? reject(e) : resolve(k)))));

/** A new verifier for `secret` (a password, or a one-time password normalized by normalizeOtp), with a fresh salt;
 * null if the gate is busy */
export async function makeVerifier(secret: string, gate: Gate = SCRYPT_GATE): Promise<Verifier | null> {
  const salt = randomBytes(V1.saltlen);
  const key = await derive(secret, salt, gate);
  return key ? { version: VERIFIER_V1, salt, key } : null;
}

// (the dummy: a verifier no secret is known for, checked when the account has none, so the cost is the same)
const DUMMY: Verifier = { version: VERIFIER_V1, salt: randomBytes(V1.saltlen), key: randomBytes(V1.keylen) };

/**
 * Whether `secret` matches `v`; `v` null (no account, no usable verifier) checks the dummy and is false.  A verifier of
 * an unknown version, or of the wrong sizes, is false too: parameters only ever come from the version.  Null if the
 * gate is busy (nothing computed).
 */
export async function verify(secret: string, v: Verifier | null, gate: Gate = SCRYPT_GATE): Promise<boolean | null> {
  const usable = !!v && v.version === VERIFIER_V1 && v.salt.length === V1.saltlen && v.key.length === V1.keylen;
  const target = usable ? v! : DUMMY;
  const k = await derive(secret, target.salt, gate);
  if (!k) return null;
  return timingSafeEqual(k, target.key) && usable;
}

/** Crockford base32's alphabet: no I, L, O or U */
const B32 = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
/**
 * A one-time password: 26 Crockford base32 characters (130 bits, each character an unbiased draw from the CSPRNG),
 * grouped XXXXX-XXXXX-XXXXX-XXXXX-XXXXXX for reading.  Its verifier is made over normalizeOtp's form, so dashes,
 * spaces and case don't matter when it is typed back.
 */
export function makeOtp(): string {
  let s = "";
  for (let i = 0; i < 26; i++) s += B32[randomInt(32)];
  return [s.slice(0, 5), s.slice(5, 10), s.slice(10, 15), s.slice(15, 20), s.slice(20)].join("-");
}
/** A one-time password as typed, in the form its verifier was made over: dashes and spaces dropped, uppercased,
 * Crockford's look-alikes mapped (O to 0, I and L to 1) */
export function normalizeOtp(s: string): string {
  return s.replace(/[\s-]/g, "").toUpperCase().replace(/O/g, "0").replace(/[IL]/g, "1");
}
