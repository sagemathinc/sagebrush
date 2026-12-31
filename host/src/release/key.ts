// The keys a host trusts for its releases: Ed25519 public keys (raw, 32 bytes, base64), with different jobs.
//   - The ACTIVE key signs release manifests (manifest.json + manifest.sig). Its private half lives in the release
//     workflow's protected environment, and nowhere else.
//   - The RECOVERY key signs only key statements (keys.json + keys.sig, served beside the manifest and checked before
//     it): which active keys are accepted from now on, and which are revoked. Its private half is kept offline. A
//     planned rollover is a statement "active: [K2]", after which K1 is no longer accepted; a leaked active key is
//     revoked the same way. (The honest limit: a leaked active key can sign a release until the statement is out, and
//     the statement only helps hosts that haven't installed that release yet. The environment's protection is the
//     real guard. docs/install.md says so.)
// A build gets its keys at build time (host/build.ts defines SB_ACTIVE_KEY, SB_RECOVERY_KEY). A release
// build uses PRODUCTION's, and refuses to build while they're unset or if either is the prototype's key: the prototype's
// key must never be trusted by a released host. Test and dev builds pass their own keys.
export const PROTOTYPE_KEY = "9GTex2OUVtEBADw0Kcq+A4evYVh3YQ+TYNVBQray53Q=";
/** The production keys (Dec 21 2026): the active key's private half is the release environment's secret; the recovery
 *  key's is kept offline by the project owner. Set here and, by the release workflow, in install.sh. */
export const PRODUCTION = { active: "URAt5m1LRoI3G9fglm/DMwfSrseleYPAN+8g+O6q2u0=", recovery: "v0x4HiTdQhI9Z2c3epitHltjIm71Kle9IP74QA2VVQQ=" } as const;
/** The release channels. One build serves both: which one a host follows is its install's (service.ts: install.sh gives
 *  the signed manifest's channel to `install --channel`, which keeps it in config.json), never the build's. */
export const CHANNELS = ["dev", "stable"] as const;
export type Channel = (typeof CHANNELS)[number];
/** The channel of a host whose install named none (one from before installs did). */
export const DEFAULT_CHANNEL: Channel = "dev";
export const isChannel = (c: unknown): c is Channel => (CHANNELS as readonly unknown[]).includes(c);
const KEY_RE = /^[A-Za-z0-9+/]{43}=$/;
export const isKey = (k: unknown): k is string => typeof k === "string" && KEY_RE.test(k);

/** Why these keys can't go into a release build, or null. */
export function releaseKeysProblem(k: { active: string; recovery: string }): string | null {
  if (!k.active || !k.recovery) return "the production release keys aren't set (host/src/release/key.ts PRODUCTION)";
  if (!isKey(k.active) || !isKey(k.recovery)) return "a production release key isn't an Ed25519 public key";
  if (k.active === PROTOTYPE_KEY || k.recovery === PROTOTYPE_KEY) return "the prototype's key can never be trusted by a released sagebrush-host";
  if (k.active === k.recovery) return "the active and the recovery key must be different keys";
  return null;
}

declare const SB_ACTIVE_KEY: string | undefined;
declare const SB_RECOVERY_KEY: string | undefined;
/** The keys built into this host. A build defines both (SB_ACTIVE_KEY, SB_RECOVERY_KEY), and exactly what it
 *  defined is used: an explicitly empty recovery key (a developer's `--keys ACTIVE,`) stays empty, so such a host
 *  trusts no key statement, never the production recovery key. Only a source run (nothing defined) has PRODUCTION's. */
export const builtInKeys = (): { active: string; recovery: string } =>
  typeof SB_ACTIVE_KEY === "string"
    ? { active: SB_ACTIVE_KEY, recovery: typeof SB_RECOVERY_KEY === "string" ? SB_RECOVERY_KEY : "" }
    : { active: PRODUCTION.active, recovery: PRODUCTION.recovery };
