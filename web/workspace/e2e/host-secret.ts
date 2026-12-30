// What opens the saved copy of a host's folder (host/docs/drive.md), as it's sealed under the account's key chain: in the
// place of a volume's key (volume-key.mjs), with the same rows, signatures and commitment, so an epoch that ends, a new
// recovery code and a recovery take it along with the others.
//
//   64 bytes = the copy's password (32) ‖ 0x01, this form ‖ the host's id (26, ASCII) ‖ 0x00 (5)
//
// The password is what the host made for this one volume. The host's id is in it since which volume is which host's is
// only the site's word: a copy is never opened as another host's. A form this version doesn't know is refused.
import { b64, unb64 } from "./core/sealed-prims.mjs";

const FORM = 1, HOST = /^[a-z2-7]{26}$/;
export class HostSecretError extends Error {
  constructor(readonly why: "unknown_format" | "other_host" | "bad_input", message: string) { super(message); this.name = "HostSecretError"; }
}

/** (the caller clears it when done) */
export function hostSecret(password: string, host: string): Uint8Array {
  let raw: Uint8Array | null = null;
  try { raw = unb64(password); } catch {}
  if (raw?.length !== 32 || b64(raw) !== password || !HOST.test(host)) throw new HostSecretError("bad_input", "not a host's password and id");
  const out = new Uint8Array(64);
  out.set(raw); raw.fill(0);
  out[32] = FORM;
  out.set(new TextEncoder().encode(host), 33);
  return out;
}

/** The copy's password, from what is sealed for `host`'s. */
export function openHostSecret(secret: Uint8Array, host: string): string {
  if (secret.length !== 64 || secret[32] !== FORM || secret.subarray(59).some((x) => x !== 0)) throw new HostSecretError("unknown_format", "what opens this copy is in a form this version of Sagebrush doesn't know");
  if (new TextDecoder().decode(secret.subarray(33, 59)) !== host) throw new HostSecretError("other_host", "this copy is another host's");
  return b64(secret.subarray(0, 32));
}
