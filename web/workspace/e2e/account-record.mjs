// The account's own record: one sealed page of data that follows the person to each of their browsers (the hosts they use,
// say), kept on the sync server beside the key chain. The server can't read it. What it sees is when it's written, by which
// browser, and which of two sizes it has. Every account whose browsers are approved gets one, so its being there says
// nothing. The smaller size holds what most lists need; the larger one says that this one is long: hundreds of pinned chats,
// say.
//
//   sealed = wrapKey(K_wrap[epoch], context, K)        61 bytes, host/src/protocol.ts: a fresh key K for every write
//            ‖ nonce (12) ‖ AES-256-GCM(K, length (4) ‖ data ‖ zeros) ‖ tag (16)
//
// One row, replaced by each write. A write carries an Ed25519 signature by a browser or an app that is current in the
// account's key chain, over the bytes below: the site and the account, where the key chain stood (its generation and
// head) and the epoch it is sealed for, its version, the hash of the version it replaces, and the sealed bytes' hash. So
// a session alone can't write one, and a version can't be passed off as another, or as another account's.
//
// A record's own hash is that of those signed bytes, so each version names all before it.

import { canonText, enc, sha256b64 } from "./core/sealed-prims.mjs";

export const ACCOUNT_RECORD_DOMAIN = "sagebrush.e2e.account-record.v1\n";
export const ACCOUNT_RECORD_AAD = "sagebrush.e2e.account-record-data.v1\n";
/** What a sealed record weighs: the first of these its data fits in, exactly. */
export const RECORD_SIZES = Object.freeze([64 << 10, 256 << 10]);
/** The wrapped key: its format byte, nonce, the 32-byte key and the tag. */
export const RECORD_WRAP = 1 + 12 + 32 + 16;
/** What isn't data in a sealed record. */
export const RECORD_OVERHEAD = RECORD_WRAP + 12 + 4 + 16;
/** The most data one holds. */
export const RECORD_MAX = RECORD_SIZES[RECORD_SIZES.length - 1] - RECORD_OVERHEAD;
/** The kinds of device that write it, and whose word on it is taken: the ones a person sits at. */
export const RECORD_KINDS = Object.freeze(["browser", "app"]);

/**
 * The bytes a device signs to write one version.
 * @param {{ aud: string, account: string, generation: string, head: string, epoch: number, version: number, prev: string, sealed: Uint8Array, signer: string }} p
 * @returns {Promise<Uint8Array>}
 */
export async function accountRecordMessage(p) {
  return enc(ACCOUNT_RECORD_DOMAIN + canonText({
    aud: p.aud, account: p.account, generation: p.generation, head: p.head, epoch: p.epoch, version: p.version, prev: p.prev, sealed: await sha256b64(p.sealed), signer: p.signer,
  }));
}
/** A version's hash, from its signed bytes: what the next one names. */
export const accountRecordHash = (message) => sha256b64(message);
