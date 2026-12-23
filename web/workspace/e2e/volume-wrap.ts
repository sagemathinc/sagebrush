// A volume's key on a device: sealed under an epoch's K_wrap for the sync server to keep, and opened from the rows the
// server gives back (volume-key.mjs has the format and the signed bytes; the Cloud drive's interfaces, §7).
//
// What a device refuses, whatever the server says:
//   - any key generation but 1. A second one needs a signed chain entry naming it, which doesn't exist yet;
//   - a commitment other than the first this device saw for the volume (FirstSeen keeps it), or two in one answer;
//   - a wrap that isn't the one encoding, doesn't open for exactly this row, or holds another key than its commitment's.
// Each is a VolumeKeyError with its own `why`. None of them ever means "this volume is empty".
import { VOLUME_ID, VOLUME_KEY_ALG, VOLUME_KEY_COMMIT_LABEL, VOLUME_KEY_GENERATION, SEALED_VOLUME_KEY, volumeKeyPutMessage } from "./volume-key.mjs";
import { b64, sha256b64, unb64 } from "./core/sealed-prims.mjs";
import { fleetCore } from "../fleet/install.ts";
import { mintedEpoch, type EpochKeys } from "./keys.ts";
import { concat, name, utf8 } from "./bytes.ts";
import { unwrapKey, wrapKey, type WrapContext } from "../../../host/src/protocol.ts";

/** restic's MasterKey as bytes: encrypt (32), mac.k (16), mac.r (16). */
export const VOLUME_KEY = 64;

export type VolumeKeyWhy = "bad_input" | "other_generation" | "other_commitment" | "no_row_for_epoch" | "unknown_format" | "wont_open" | "wrong_key";
export class VolumeKeyError extends Error {
  constructor(readonly why: VolumeKeyWhy, message: string) { super(message); this.name = "VolumeKeyError"; }
}
const no = (why: VolumeKeyWhy, message: string): never => { throw new VolumeKeyError(why, message); };

/** A row as the server gives it. */
export type VolumeKeyRow = Readonly<{ key_gen: number; recipient_kind: string; recipient_id: string; alg: number; commitment: string; sealed: string }>;

/** The commitment this device first saw for each volume, kept on the device. */
export interface FirstSeen {
  get(vid: string): Promise<string | null>;
  /** Keep `commitment` if the volume has none yet; answers with the one that is kept, so the first of two calls wins. */
  keep(vid: string, commitment: string): Promise<string>;
}

/** What a volume key's wrap is bound to. */
export const volumeKeyContext = (account: string, vid: string, epoch: number): WrapContext => ({
  purpose: "volume-key", version: 1, account,
  key: { kind: "volume", id: vid, generation: VOLUME_KEY_GENERATION },
  recipient: { kind: "account-epoch", id: String(epoch) },
});

export async function volumeKeyCommitment(account: string, vid: string, mk: Uint8Array): Promise<string> {
  fleetCore(); // (the hash's backend, installed once)
  const msg = concat(utf8(VOLUME_KEY_COMMIT_LABEL), name(account, "the account"), name(vid, "the volume"), name(String(VOLUME_KEY_GENERATION), "the key generation"), mk);
  try { return await sha256b64(msg); } finally { msg.fill(0); }
}

function place(keys: EpochKeys, vid: string): { account: string; epoch: number } {
  // (the bundle as deriveEpochKeys made it: a copy naming another account or epoch is refused there)
  const m = mintedEpoch(keys);
  if (typeof vid !== "string" || !VOLUME_ID.test(vid)) no("bad_input", "a volume id is 26 lowercase base32 characters");
  return { account: m.account, epoch: m.n };
}

async function sameAsFirst(seen: FirstSeen, vid: string, commitment: string): Promise<void> {
  const first = await seen.get(vid);
  if (first !== null && first !== commitment) no("other_commitment", "This volume's key isn't the one this device saw first.");
}
async function keepFirst(seen: FirstSeen, vid: string, commitment: string): Promise<void> {
  if (await seen.keep(vid, commitment) !== commitment) no("other_commitment", "This volume's key isn't the one this device saw first.");
}

/**
 * The body of the PUT that stores `mk` for one epoch: at a volume's creation, and again by a current device after each
 * new epoch. The caller keeps `mk` and clears it.
 */
export async function volumeKeyPut(p: {
  keys: EpochKeys; vid: string; mk: Uint8Array; seen: FirstSeen; chainGeneration: string; signer: { id: string; sign(msg: Uint8Array): Promise<Uint8Array> };
}): Promise<{ key_gen: number; recipient_kind: "account-epoch"; recipient_id: string; alg: number; sealed: string; commitment: string; signer: string; sig: string }> {
  const { account, epoch } = place(p.keys, p.vid);
  if (!(p.mk instanceof Uint8Array) || p.mk.length !== VOLUME_KEY) no("bad_input", `a volume key is ${VOLUME_KEY} bytes`);
  const commitment = await volumeKeyCommitment(account, p.vid, p.mk);
  await sameAsFirst(p.seen, p.vid, commitment);
  const sealed = await wrapKey(p.keys.wrap, volumeKeyContext(account, p.vid, epoch), p.mk);
  await keepFirst(p.seen, p.vid, commitment);
  const row = { key_gen: VOLUME_KEY_GENERATION, recipient_kind: "account-epoch" as const, recipient_id: String(epoch), alg: VOLUME_KEY_ALG, commitment, signer: p.signer.id };
  const msg = await volumeKeyPutMessage({ account, chainGeneration: p.chainGeneration, vid: p.vid, keyGen: row.key_gen, recipientKind: row.recipient_kind, recipientId: row.recipient_id, alg: row.alg, sealed, commitment, signer: row.signer });
  return { ...row, sealed: b64(sealed), sig: b64(await p.signer.sign(msg)) };
}

/**
 * The volume's key, from the server's rows for it, opened with one epoch's keys. `no_row_for_epoch`: the volume isn't
 * sealed for this epoch (yet); the caller tries the epoch before, and then stores a row for the current one.
 * The caller clears the 64 bytes when done.
 */
export async function openVolumeKey(p: { keys: EpochKeys; vid: string; rows: readonly VolumeKeyRow[]; seen: FirstSeen }): Promise<Uint8Array> {
  const { account, epoch } = place(p.keys, p.vid);
  // (every row first, not only the one that will be opened: an answer holding a row this device must refuse is refused)
  for (const r of p.rows) {
    if (r.key_gen !== VOLUME_KEY_GENERATION) no("other_generation", `The server has key generation ${r.key_gen} for this volume, which no signed record names.`);
    if (r.commitment !== p.rows[0].commitment) no("other_commitment", "The server has two different keys for this volume.");
    await sameAsFirst(p.seen, p.vid, r.commitment);
  }
  const row = p.rows.find((r) => r.recipient_kind === "account-epoch" && r.recipient_id === String(epoch));
  if (!row) return no("no_row_for_epoch", `This volume's key isn't sealed for epoch ${epoch}.`);
  let sealed: Uint8Array;
  try { sealed = unb64(row.sealed); } catch { return no("unknown_format", "a sealed volume key is base64url"); }
  if (row.alg !== VOLUME_KEY_ALG || sealed.length !== SEALED_VOLUME_KEY || sealed[0] !== VOLUME_KEY_ALG) no("unknown_format", "This volume's key is in a format this app doesn't open.");
  let mk: Uint8Array;
  try { mk = await unwrapKey(p.keys.wrap, volumeKeyContext(account, p.vid, epoch), sealed); }
  catch { return no("wont_open", "This volume's stored key doesn't open for this volume and epoch."); }
  try {
    if (await volumeKeyCommitment(account, p.vid, mk) !== row.commitment) no("wrong_key", "This volume's stored key isn't the one it was created with.");
    await keepFirst(p.seen, p.vid, row.commitment);
    return mk;
  } catch (e) { mk.fill(0); throw e; }
}
