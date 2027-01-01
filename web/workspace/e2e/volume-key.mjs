// A storage volume's key (the Cloud drive's interfaces, §7), stored on the sync server only wrapped, one row for each
// recipient, inserted once and never replaced:
//
//   MK         = encrypt (32) ‖ mac.k (16) ‖ mac.r (16)                    (64 bytes, restic's MasterKey)
//   sealed     = wrapKey(K_wrap[e], context, MK), host/src/protocol.ts:
//                0x01 ‖ nonce (12) ‖ AES-256-GCM ciphertext and tag        (93 bytes)
//   commitment = SHA-256(LABELS.volumeKeyCommit ‖ field(account) ‖ field(vid) ‖ field(key_gen, as decimal text) ‖ MK)
//
// The context (volume-wrap.ts) binds the purpose, the account, the volume, the key generation and the epoch, so a wrap
// copied into another row doesn't open there. The encoding before this one (LABELS.volumeKeyWrap, 92 bytes, no format
// byte) is never accepted.
//
// The commitment is fixed when a volume's key of one number is first stored: every later row of that key carries the same one, and a
// device that opens a wrap checks what it opened against it, so a wrap of another key (a buggy client's, or a
// compromised device's) is caught by the devices themselves, whatever the server stores.
//
// A host's folder saved in Cloud (host/docs/drive.md) is a volume of the store's own, named as HOST_VOLUME_ID says; what
// is sealed for it in MK's place is what opens that copy, in 64 bytes of a form of its own (host-secret.ts). The two
// kinds of names have nothing in common, and a name is in the context: what is sealed for a host's copy, which its host
// knows too, never opens as the key of a volume the person's browsers write to.
//
// The server never sees MK and can't open a wrap. What it checks is who stores one: a PUT carries an Ed25519
// signature, by a device current in the account's key chain, over the bytes below (the sealed-op pattern,
// sealed-op.mjs). They cover every column the device sends and the chain's generation, so a session alone can't store one, and a signature for one
// volume, key generation, recipient, format or wrap can't be moved to another. The
// row's chain position (`seq`) is the server's own note of when it stored the row, and isn't signed. Pinned by
// vectors/volume-key.json.

import { canonText, enc, sha256b64 } from "./core/sealed-prims.mjs";

export const VOLUME_KEY_PUT_DOMAIN = "sagebrush.e2e.volume-key-row.put.v1\n";
export const VOLUME_KEY_COMMIT_LABEL = "sagebrush.e2e.volume.key-commit.v1";
/** a volume's id: 26 lowercase base32 characters, random */
export const VOLUME_ID = /^[a-z2-7]{26}$/;
/** …and that of a host's saved folder, as the store gives it (web/cloud/store) */
export const HOST_VOLUME_ID = /^v_[a-z2-7]{22}$/;
/** either: what a key is stored for */
export const KEYED_VOLUME_ID = /^(?:[a-z2-7]{26}|v_[a-z2-7]{22})$/;
/** The number of the key a volume is made with. Each new epoch of the account's key chain asks for a new one, whose number
 * is the epoch's and one more (epochs count from 0): so which is needed a device reads from the chain's signatures, and
 * never from the server. */
export const VOLUME_KEY_GENERATION = 1;
/** The number of the key that what is written in epoch `n` is under.
 * @param {number} n
 * @returns {number} */
export const keyNumberOf = (n) => n + VOLUME_KEY_GENERATION;
/** the wrap's format (WRAP_ALGS.AES256GCM_V1): the first byte of the sealed key, and a column of its own */
export const VOLUME_KEY_ALG = 1;
/** a sealed volume key: the format byte, the nonce, the 64-byte key and the tag */
export const SEALED_VOLUME_KEY = 1 + 12 + 64 + 16;
/** an epoch as a recipient's id: decimal text, one spelling for each number */
export const EPOCH_ID = /^(?:0|[1-9][0-9]{0,14})$/;

/**
 * The bytes a device signs to store one row.
 * @param {{ account: string, chainGeneration: string, vid: string, keyGen: number, recipientKind: string, recipientId: string, alg: number, sealed: Uint8Array, commitment: string, signer: string }} p
 * @returns {Promise<Uint8Array>}
 */
export async function volumeKeyPutMessage(p) {
  const body = {
    account: p.account, chain_generation: p.chainGeneration, vid: p.vid, key_gen: p.keyGen, recipient_kind: p.recipientKind, recipient_id: p.recipientId,
    alg: p.alg, sealed: await sha256b64(p.sealed), commitment: p.commitment, signer: p.signer,
  };
  return enc(VOLUME_KEY_PUT_DOMAIN + canonText(body));
}
