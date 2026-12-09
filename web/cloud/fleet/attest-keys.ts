// The keys GPU control signs pairing attestations with (P1'; attestation.ts), pinned here per environment, by its fleet
// audience (FLEET_AUD): kid to the raw 32-byte Ed25519 public key, base64url (control's public JWK `x`). Public, not
// secret: they live in this reviewed file so that changing one takes a PR and a SEC review, and nothing fetches a key
// at run time. At most 2 per environment (the current key and, during a rotation, the next).
//
// Rotation: (1) add the new kid here and deploy; (2) control switches to the new key; (3) after ATTEST_LIFE_S (10 min)
// remove the old kid here. A compromised key: remove its kid at once, then re-key.
//
// Empty until control's key exists (control's DEV deploy generates it; its public key and kid come here). With no key,
// every attestation is refused "unknown kid" and approve keeps the hand-typed flow.
export const CONTROL_ATTEST_KEYS: Readonly<Record<string, Readonly<Record<string, string>>>> = Object.freeze({
  // (DEV: control's key from its Dec 7 2026 DEV deploy, kid dev-pair-20261207; checked by SEC before this pin)
  "https://dev.sagebrush.space": Object.freeze({ "dev-pair-20261207": "T-zQgQvSJOQ-CM2ED3aZ9spvnZgxOrt0lFWKPZGl6eo" }),
  // (PROD: none yet; it gets its own key, generated for PROD, never DEV's)
  "https://sagebrush.space": Object.freeze({}),
});

/**
 * Whether an attestation must carry aud in this environment. SEC (Dec 7 2026): aud is enforced before any course
 * member's GPU host pairs through P1'; control adds it in its next release. PROD requires it from the start.
 */
export const ATTEST_AUD_REQUIRED: Readonly<Record<string, boolean>> = Object.freeze({
  "https://dev.sagebrush.space": true,
  "https://sagebrush.space": true,
});

/** The pinned keys for `aud` as raw bytes (an unknown audience: none). */
export function attestKeysFor(aud: string): Record<string, Uint8Array> {
  const out: Record<string, Uint8Array> = {};
  for (const [kid, x] of Object.entries(CONTROL_ATTEST_KEYS[aud] ?? {})) {
    const s = x.replace(/-/g, "+").replace(/_/g, "/");
    out[kid] = Uint8Array.from(atob(s + "=".repeat((4 - (s.length % 4)) % 4)), (c) => c.charCodeAt(0));
  }
  return out;
}
