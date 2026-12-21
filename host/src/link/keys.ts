// The host's own keys, in a versioned state file (state-file.ts) at mode 0600 in its state folder (0700), never synced:
// a host restored elsewhere gets new keys, and its devices pair again.
//   - sign: Ed25519, which proves this host's relay id to a relay (relay/wire.ts);
//   - noise: X25519, the Noise static key a client pins from the pairing link.
// Version 1 keeps each private key as its 32 bytes, base64url. Version 0 is the prototype's file (each key as PKCS #8
// DER, base64), migrated with the same keys, so the host keeps its id and its pairing links.
import { createHmac } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { ed25519, x25519 } from "@noble/curves/ed25519.js";
import { x25519KeyFromPrivateNoble } from "../../../web/workspace/fleet/channel/crypto-noble.mjs";
import { readState, writeState, type StateFormat } from "../state-file.ts";
import { b64u, idOf, signer, unb64u } from "../relay/wire.ts";

type KeyFile = { sign: string; noise: string; created: number };

// (PKCS #8 v1 with no public key: 16 bytes of header, then the 32 private bytes; the OIDs 1.3.101.112 and .110)
const PKCS8 = { ed25519: "302e020100300506032b657004220420", x25519: "302e020100300506032b656e04220420" };
function fromPkcs8(b64: unknown, kind: keyof typeof PKCS8): string {
  const der = typeof b64 === "string" ? Buffer.from(b64, "base64") : Buffer.alloc(0);
  if (der.length !== 48 || der.subarray(0, 16).toString("hex") !== PKCS8[kind]) throw new Error(`the ${kind} key isn't the prototype's PKCS #8 form`);
  return b64u(der.subarray(16));
}

export const HOST_KEYS: StateFormat<KeyFile> = {
  name: "host keys",
  version: 1,
  initial: () => ({ sign: b64u(ed25519.utils.randomSecretKey()), noise: b64u(x25519.utils.randomSecretKey()), created: Date.now() }),
  migrations: { 0: (d) => ({ sign: fromPkcs8((d as any)?.sign, "ed25519"), noise: fromPkcs8((d as any)?.noise, "x25519"), created: 0 }) },
  check(d) {
    const k = d as KeyFile;
    if (!unb64u(k?.sign, 32) || !unb64u(k?.noise, 32) || !Number.isSafeInteger(k.created)) throw new Error("sign and noise: 32 bytes each, base64url; created: a time");
    return k;
  },
};

export type HostKeys = {
  /** the host's relay id (from its signing key) */
  id: string;
  signPub: Uint8Array;
  sign(text: string): string;
  /** the Noise static key: { raw (public), dh(peer) } */
  noise: { raw: Uint8Array; dh(peer: Uint8Array): Uint8Array | null };
  /** a key for one purpose (an HMAC key, e.g. memory's notes), derived from the signing key, never the key itself */
  derive(purpose: string): Uint8Array;
};

/** This host's keys, made the first time (and written before they're used). */
export function loadKeys(stateDir: string, log: (s: string) => void = () => {}): HostKeys {
  mkdirSync(stateDir, { recursive: true, mode: 0o700 });
  const path = join(stateDir, "host-keys.json");
  if (!existsSync(path)) writeState(path, HOST_KEYS, HOST_KEYS.initial());
  // (a copy left readable by others, say by a restore: made 0600 again, and said)
  if (statSync(path).mode & 0o077) { chmodSync(path, 0o600); log(`${path} was readable by others: made private (0600)`); }
  const k = readState(path, HOST_KEYS);
  const s = signer(unb64u(k.sign, 32)!);
  const secret = unb64u(k.sign, 32)!;
  const derive = (purpose: string) => new Uint8Array(createHmac("sha256", Buffer.from(secret)).update(`sagebrush host derived key v1\0${purpose}`).digest());
  return Object.freeze({ id: idOf(s.pub), signPub: s.pub, sign: s.sign, noise: x25519KeyFromPrivateNoble(unb64u(k.noise, 32)!), derive });
}
