// One recovery code per site (notes fleet-key-app-flows-d2 §6; William, Nov 30 2026: "We definitely should do one
// code per site, from which both keys are derived."): the code, its one reader, and the one derivation every recovery
// key comes from, for the agent fleet's chain and the E2E key chain alike. Pure: no Node built-ins and no DOM; HKDF
// goes through the fleet core's installed backend. Beside both cores, not in either (fleet/ is a byte-pinned mirror).
//
// - The code: 32 bytes from the CSPRNG, shown once as 52 lowercase base32 characters (the last one carries 1 bit and 4
//   zero bits), in groups of four.
// - siteRecoveryKey(seed, aud, purpose, context, after) = HKDF-SHA256(ikm = seed, salt = "sagebrush.site-recovery.v1\n" + aud,
//   info = purpose + "\n" + context, and for the purposes "after" + "\n" + after, 32 bytes): one 32-byte key seed per purpose. The salt binds the site (a DEV code
//   gives unrelated keys on PROD); the info binds the purpose and the fleet or account the key is for.
// - `aud` is exactly one of the E2E core's AUDIENCES, never normalized (a trailing slash is refused, not trimmed), so
//   a typo can't give another site's keys. Purposes are a closed list; a context is a fleet or account id, 1 to 64
//   ASCII letters, digits, "-" or "_".
// - Every refusal of a typed code is the same `recovery_failed`, with no hint of which check failed.
// The fixtures (site-recovery-fixtures.json) pin it for every implementation (the app's site_recovery.rs, later).

import { enc, random } from "./fleet/core/bytes.mjs";
import { crypto } from "./fleet/core/crypto.mjs";
import { AUDIENCES } from "./e2e/core/base.mjs";

export const SITE_LABEL = "sagebrush.site-recovery.v1";
/** The keys a site code derives, each for its own context: the fleet id, or the E2E account id; the two "after"
 * also for the entry of the account's key chain that a recovery follows, by its hash. */
export const PURPOSES = Object.freeze(["fleet-recovery", "e2e-recovery-sign", "e2e-recovery-kem", "e2e-recovery-sign-after", "e2e-recovery-kem-after"]);
export const SEED_BYTES = 32;
export const CODE_LENGTH = 52; // (256 bits in 5-bit characters: 51 full characters, then 1 bit and 4 zero bits)
const B32 = "abcdefghijklmnopqrstuvwxyz234567";
const CONTEXT = /^[A-Za-z0-9_-]{1,64}$/;
/** a SHA-256 in base64url, in its one spelling */
const ENTRY = /^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/;
const FAILED = "that recovery code doesn't open this account";

export class SiteRecoveryError extends Error {
  constructor(code, message = code) { super(message); this.name = "SiteRecoveryError"; this.code = code; }
}
const fail = (code, message) => { throw new SiteRecoveryError(code, message); };

/** A new site seed: 32 bytes from the CSPRNG. The caller shows its code once and then zeroes it. */
export const newSiteSeed = () => random(SEED_BYTES);

/** The code for a seed: 52 lowercase base32 characters. */
export function codeOfSeed(seed) {
  if (!(seed instanceof Uint8Array) || seed.length !== SEED_BYTES) fail("bad_form", "a seed is 32 bytes");
  let bits = 0, acc = 0, out = "";
  for (const x of seed) {
    acc = (acc << 8) | x; bits += 8;
    while (bits >= 5) { out += B32[(acc >>> (bits - 5)) & 31]; bits -= 5; }
    acc &= (1 << bits) - 1;
  }
  return out + B32[(acc << (5 - bits)) & 31];
}

/** The code as a person reads it: groups of four, separated by hyphens. */
export const showCode = (code) => code.match(/.{1,4}/g).join("-");

/** What a person typed of a code, all of it or a part, as every reader of one takes it; null: not of a code.
 *  Separators are dropped first: any whitespace, Unicode's too (a pasted code's no-break or thin spaces), and hyphens. What is
 *  left must be ASCII, checked before case folding: "\u212a" (KELVIN SIGN) lower-cases to "k". A non-string is refused the same
 *  way, never coerced. */
export function plainCode(typed) {
  const bare = typeof typed === "string" ? typed.replace(/[\s-]/g, "") : null;
  return bare === null || /[^\x00-\x7f]/.test(bare) ? null : bare.toLowerCase();
}

/** The seed a typed code stands for: spaces and hyphens dropped, case ignored (plainCode), exactly 52 base32 characters whose
 * last 4 spare bits are zero (one spelling per code); anything else fails uniformly. */
export function readSiteCode(typed) {
  const c = plainCode(typed);
  if (c?.length !== CODE_LENGTH) fail("recovery_failed", FAILED);
  const out = new Uint8Array(SEED_BYTES);
  let bits = 0, acc = 0, n = 0;
  for (const ch of c) {
    const v = B32.indexOf(ch);
    if (v < 0) { out.fill(0); fail("recovery_failed", FAILED); }
    acc = (acc << 5) | v; bits += 5;
    if (bits >= 8) { if (n < SEED_BYTES) out[n++] = (acc >>> (bits - 8)) & 255; bits -= 8; acc &= (1 << bits) - 1; }
  }
  if (acc !== 0) { out.fill(0); fail("recovery_failed", FAILED); }
  return out;
}

/** The 32-byte key seed for one purpose of a site code. The caller makes its key from it and zeroes it. `after`: the entry's hash,
 * for the purposes "after" and no other. */
export async function siteRecoveryKey(seed, aud, purpose, context, after) {
  if (!(seed instanceof Uint8Array) || seed.length !== SEED_BYTES) fail("bad_form", "a seed is 32 bytes");
  if (!AUDIENCES.includes(aud)) fail("bad_form", "not a site's audience");
  if (!PURPOSES.includes(purpose)) fail("bad_form", "not a recovery purpose");
  // (the context is a fleet or account id: 1 to 64 ASCII letters, digits, "-" or "_", and an entry's hash is 43 of them: purpose +
  //  "\n" + context, and "\n" + after where there is one, reads back one way, in every implementation)
  if (typeof context !== "string" || !CONTEXT.test(context)) fail("bad_form", "not a recovery context");
  if (purpose.endsWith("-after") ? typeof after !== "string" || !ENTRY.test(after) : after !== undefined) fail("bad_form", "not the entry a recovery follows");
  return crypto().hkdf(seed, enc(`${SITE_LABEL}\n${aud}`), enc(`${purpose}\n${context}${after === undefined ? "" : `\n${after}`}`), 32);
}
