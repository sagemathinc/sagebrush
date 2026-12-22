// A storage volume's master key (sb cloud), stored on the sync server only wrapped (design: the volume-key keyring,
// sagebrush-agent docs/keyring-plan.md; the doc-CEK pattern of doc-cek.ts with a 64-byte payload):
//
//   MK      = encrypt (32) ‖ mac.k (16) ‖ mac.r (16)                      (64 bytes, rustic's MasterKey)
//   wrapped = nonce (12) ‖ AES-256-GCM(K_wrap[e], nonce, MK, aad)          (92 bytes)
//   aad     = LABELS.volumeKeyWrap ‖ field(account) ‖ field(volume) ‖ field(keyId) ‖ u64(epoch)
//   commit  = SHA-256(LABELS.volumeKeyCommit ‖ field(account) ‖ field(volume) ‖ field(keyId) ‖ MK)   (32 bytes)
//
// The commitment is fixed when a volume's key is first stored and never changes: every rewrap carries the same one,
// and a device that opens a wrap checks that SHA-256 of what it opened is the commitment, so a wrap of another MK
// (a buggy client's, or a compromised device's) is caught by the devices themselves, whatever the server stores.
//
// The server never sees MK and can't open a wrap. What it checks is who stores one: a PUT carries an Ed25519
// signature, by a device current in the account's key chain, over the bytes below (the sealed-op pattern,
// sealed-op.mjs), so a session alone can't store a wrap, and a signature for one volume, key id, epoch or wrap can't be
// moved to another. Pinned by sagebrush-agent's cloud/vectors (volume-key-wrap.json) and test-volume-keys.mjs.

import { canonText, enc, sha256b64 } from "./core/sealed-prims.mjs";

export const VOLUME_KEY_WRAP_LABEL = "sagebrush.e2e.volume.key-wrap.v1";
export const VOLUME_KEY_PUT_DOMAIN = "sagebrush.e2e.volume-key.put.v1\n";
export const VOLUME_KEY_COMMIT_LABEL = "sagebrush.e2e.volume.key-commit.v1";
/** a wrapped master key: the nonce, the 64-byte key and the tag */
export const WRAPPED_VOLUME_KEY = 12 + 64 + 16;
/** a volume's and a key id's names: what the server stores them under (a volume is a URL path segment, so never only
 * dots, which a URL resolves away) */
export const VOLUME_RE = /^(?!\.+$)[A-Za-z0-9_.-]{1,128}$/;
export const KEY_ID_RE = /^[A-Za-z0-9_.-]{1,64}$/;

/**
 * The bytes a device signs to store one wrapped volume key.
 * @param {{ account: string, chainGeneration: string, volume: string, keyId: string, epoch: number, wrapped: Uint8Array, commit: string, signer: string }} p
 * @returns {Promise<Uint8Array>}
 */
export async function volumeKeyPutMessage(p) {
  const body = { account: p.account, chain_generation: p.chainGeneration, volume: p.volume, key_id: p.keyId, epoch: p.epoch, wrapped: await sha256b64(p.wrapped), commit: p.commit, signer: p.signer };
  return enc(VOLUME_KEY_PUT_DOMAIN + canonText(body));
}
