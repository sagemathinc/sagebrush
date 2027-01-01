// The recovery code (§2): 32 random bytes from the platform's CSPRNG, shown once as 52 base32 characters in groups of
// four, and never stored by the service or a device. It is the SITE's one code (site-recovery.mjs, notes
// fleet-key-app-flows-d2 §6): two of its purposes give the recovery Ed25519 key
// (which alone signs a recovery, §2.1) and the recovery X25519 key (which every epoch is wrapped to). Only their public
// halves go in the key chain.
//
// A recovery puts a new key in the chain, which refuses one it ever had, and the code stays the person's: that key comes from
// the same code and the hash of the entry it follows. So a code gives two keys to look for in a chain: its first, from when it
// was made, and the one after the entry before the recovery that is the last (currentRecovery).
//
// A wrong, truncated or mistyped code fails the same way as any other wrong code: `recovery_failed`, with no hint of
// which check failed (§2, SEC checklist). openRecovery (wrap.mjs) is the one boundary a recovery goes through.

import { keyId } from "../../fleet/core/ed25519.mjs";
import { fail } from "./base.mjs";
import { ed25519FromSeed, kemFromSeed } from "./seeded.mjs";
import * as site from "../../site-recovery.mjs";

export const CODE_LENGTH = site.CODE_LENGTH;

/** A new recovery seed: 32 bytes from the CSPRNG. The caller shows it once (showCode) and then zeroes it. */
export const newRecoverySeed = () => site.newSiteSeed();

/** The code for a seed, as 52 lowercase base32 characters. */
export function codeOfSeed(seed) {
  try { return site.codeOfSeed(seed); } catch { return fail("bad_form", "a seed is 32 bytes"); }
}

/** The code as a person reads it: groups of four, separated by hyphens. */
export const showCode = (code) => site.showCode(code);

/** The seed a typed code stands for (the site's one reader): anything else fails uniformly. */
export function seedOfCode(typed) {
  try { return site.readSiteCode(typed); } catch { return fail("recovery_failed", "that recovery code doesn't open this account"); }
}

/**
 * The recovery key pair for a seed, an account and its site (`aud`, exactly one of AUDIENCES): { sign: { raw, key,
 * sign() }, kem: { publicRaw, privateKey } }, from the site code's e2e-recovery-sign and e2e-recovery-kem purposes.
 * The derived bytes are zeroed before this returns; the keys keep their own (non-extractable) copies.
 * `after`: the hash of the chain's last entry, for the key that a recovery with the same code puts in after it.
 */
export async function recoveryKeys(seed, account, aud, after = null) {
  if (!(seed instanceof Uint8Array) || seed.length !== 32) fail("bad_form", "a seed is 32 bytes");
  let s, k;
  try {
    const of = (purpose) => (after === null ? site.siteRecoveryKey(seed, aud, purpose, account) : site.siteRecoveryKey(seed, aud, purpose + "-after", account, after));
    s = await of("e2e-recovery-sign");
    k = await of("e2e-recovery-kem");
  } catch {
    s?.fill(0);
    return fail("bad_form", "not a site's audience or account");
  }
  try {
    return Object.freeze({ sign: await ed25519FromSeed(s), kem: await kemFromSeed(k) });
  } finally {
    s.fill(0);
    k.fill(0);
  }
}

/** The keys of the code `seed` that the verified chain `state` has in force: its first, or the one of the last recovery with it;
 * null when the code in force is another. */
export async function currentRecovery(seed, state, aud) {
  // (`prev`: of the entry that set the key, as the chain keeps it beside that; a genesis has none)
  const { signKey, kemKey, prev } = state.recovery;
  for (const after of prev ? [null, prev] : [null]) {
    const k = await recoveryKeys(seed, state.account, aud, after);
    if (k.sign.key === signKey && (await keyId("x25519", k.kem.publicRaw)) === kemKey) return k;
  }
  return null;
}
