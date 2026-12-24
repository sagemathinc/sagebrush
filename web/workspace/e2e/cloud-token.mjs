// What a device signs to get its cloud token (web/cloud/sync/cloud-route.ts): once an account has a key chain, its
// cloud volumes answer only the chain's current devices, and a session's cookie alone gets no token. The server gives the
// session a challenge that lapses in minutes; the device signs it with the key the chain holds for it. The signed bytes
// name the account, the site (its audience, so a signature made for one site is nothing on another), the challenge, which
// the server made for one session, and the device. Domain-separated, in the fleet protocol's canonical JSON, as sealed-op.mjs.

import { canonText, enc } from "./core/sealed-prims.mjs";

export const CLOUD_TOKEN_DOMAIN = "sagebrush.e2e.cloud-token.v1\n";
/** a challenge: when it lapses (ms) and the server's MAC over it and the session */
export const CLOUD_CHALLENGE = /^\d{1,16}\.[0-9a-f]{64}$/;

/**
 * @param {{ account: string, aud: string, challenge: string, signer: string }} p
 * @returns {Uint8Array}
 */
export function cloudTokenMessage(p) {
  // (never anything but a challenge: what this signs can't be chosen by whoever sent it)
  if (!CLOUD_CHALLENGE.test(p.challenge)) throw new TypeError("not a cloud challenge");
  return enc(CLOUD_TOKEN_DOMAIN + canonText({ account: p.account, aud: p.aud, challenge: p.challenge, signer: p.signer }));
}
