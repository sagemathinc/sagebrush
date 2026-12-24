// What a command-line device signs to get its cloud token (web/cloud/sync/cloud-cli.ts). It has no browser session: its
// place in the account's key chain, as a device of kind "cli", is all it shows. The server gives a challenge for that
// account and device, which lapses in minutes and works once; the device signs it with the key the chain holds for it.
// The signed bytes name the account, the site (its audience, so a signature made for one site is nothing on another),
// the challenge, the device and when the challenge lapses. Their label is their own: a browser's proof (cloud-token.mjs)
// is nothing here, nor this one there.

import { canonText, enc } from "./core/sealed-prims.mjs";

export const CLI_TOKEN_DOMAIN = "sagebrush.e2e.cli-token.v1\n";
/** a challenge: when it lapses (ms), a value of its own, and the server's MAC over both, the account and the device */
export const CLI_CHALLENGE = /^([1-9]\d{0,15})\.[a-z2-7]{26}\.[0-9a-f]{64}$/;

/**
 * @param {{ account: string, aud: string, challenge: string, signer: string }} p  `account`: the chain's account id
 * @returns {Uint8Array}
 */
export function cliTokenMessage(p) {
  // (never anything but a challenge: what this signs can't be chosen by whoever sent it)
  const m = typeof p.challenge === "string" ? CLI_CHALLENGE.exec(p.challenge) : null;
  if (!m) throw new TypeError("not a command-line device's challenge");
  return enc(CLI_TOKEN_DOMAIN + canonText({ account: p.account, aud: p.aud, challenge: p.challenge, expires: m[1], signer: p.signer }));
}
