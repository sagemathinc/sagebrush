// A volume's key on a device: sealed under an epoch's K_wrap for the sync server to keep, and opened from the rows the
// server gives back (volume-key.mjs has the format and the signed bytes; the Cloud drive's interfaces, §7).
//
// What a device refuses, whatever the server says:
//   - a key whose number no epoch of the chain has asked for yet (volume-key.mjs keyNumberOf), or sealed for an epoch before
//     the one that did: whoever was removed as that one began has the earlier one's keys;
//   - a commitment other than the first this device saw for the volume and number (FirstSeen keeps it), or two in one answer;
//   - a row of an epoch before the current one, for a key it has never seen: whoever was removed when that epoch
//     ended still has its keys, and with the server could plant a key of their own (not where the chain says that nobody
//     left since: `heldSince`);
//   - a wrap that isn't the one encoding, doesn't open for exactly this row, or holds another key than its commitment's.
// Each is a VolumeKeyError with its own `why`. None of them ever means "this volume is empty".
import { EPOCH_ID, KEYED_VOLUME_ID, VOLUME_ID, VOLUME_KEY_ALG, VOLUME_KEY_COMMIT_LABEL, VOLUME_KEY_GENERATION, SEALED_VOLUME_KEY, keyNumberOf, volumeKeyPutMessage } from "./volume-key.mjs";
import { b64, sha256b64, unb64 } from "./core/sealed-prims.mjs";
import { fleetCore } from "../fleet/install.ts";
import { mintedEpoch, type EpochKeys } from "./keys.ts";
import { concat, name, utf8 } from "./bytes.ts";
import { unwrapKey, wrapKey, type WrapContext } from "../../../host/src/protocol.ts";

/** restic's MasterKey as bytes: encrypt (32), mac.k (16), mac.r (16). For a host's copy: host-secret.ts's, as long. */
export const VOLUME_KEY = 64;

export type VolumeKeyWhy = "bad_input" | "other_generation" | "other_commitment" | "earlier_other" | "no_row_for_epoch" | "older_epoch_unseen" | "unknown_format" | "wont_open" | "wrong_key";
export class VolumeKeyError extends Error {
  /** (`earlier_other`: the keys that this browser saw first for those numbers give way to the volume's own) */
  accept?: () => Promise<void>;
  constructor(readonly why: VolumeKeyWhy, message: string) { super(message); this.name = "VolumeKeyError"; }
}
const no = (why: VolumeKeyWhy, message: string): never => { throw new VolumeKeyError(why, message); };

/** A row as the server gives it. */
export type VolumeKeyRow = Readonly<{ key_gen: number; recipient_kind: string; recipient_id: string; alg: number; commitment: string; sealed: string }>;

/** The commitment this device first saw for each volume and number of its key, kept on the device: only ever that of a stored
 *  row it opened, never of a key it was about to store (another device's may be stored first, and is then the volume's key).
 *  `number`: the volume's first key when it isn't said. */
export interface FirstSeen {
  get(vid: string, number?: number): Promise<string | null>;
  /** Keep `commitment` if there is none yet; answers with the one that is kept, so the first of two calls wins. Nothing is kept,
   *  and it throws, if `may` says no as it is about to be written. */
  keep(vid: string, commitment: string, number?: number, may?: () => boolean): Promise<string>;
  /** `commitment` in place of `was`, which must be the one that is kept (VolumeKeys.known is the only one to ask for it). */
  replace?(vid: string, was: string, commitment: string, number: number, may?: () => boolean): Promise<void>;
}

/** What a volume key's wrap is bound to. */
export const volumeKeyContext = (account: string, vid: string, epoch: number, number = VOLUME_KEY_GENERATION): WrapContext => ({
  purpose: "volume-key", version: 1, account,
  key: { kind: "volume", id: vid, generation: number },
  recipient: { kind: "account-epoch", id: String(epoch) },
});

export async function volumeKeyCommitment(account: string, vid: string, mk: Uint8Array, number = VOLUME_KEY_GENERATION): Promise<string> {
  fleetCore(); // (the hash's backend, installed once)
  const msg = concat(utf8(VOLUME_KEY_COMMIT_LABEL), name(account, "the account"), name(vid, "the volume"), name(String(number), "the key generation"), mk);
  try { return await sha256b64(msg); } finally { msg.fill(0); }
}

function place(keys: EpochKeys, vid: string): { account: string; epoch: number } {
  // (the bundle as deriveEpochKeys made it: a copy naming another account or epoch is refused there)
  const m = mintedEpoch(keys);
  if (typeof vid !== "string" || !KEYED_VOLUME_ID.test(vid)) no("bad_input", "a volume id is 26 lowercase base32 characters, or a host copy's");
  if (!EPOCH_ID.test(String(m.n))) no("bad_input", "an epoch of at most 15 digits, as the server takes them");
  return { account: m.account, epoch: m.n };
}

/** A key's number, for a row of `epoch`: one that this epoch or an earlier one has asked for. */
function numbered(vid: string, number: number, epoch: number): number {
  if (!Number.isSafeInteger(number) || number < VOLUME_KEY_GENERATION) no("other_generation", "a volume key's number is a whole number from 1 on");
  if (number > VOLUME_KEY_GENERATION && !VOLUME_ID.test(vid)) no("other_generation", "A computer's saved copy has one key.");
  if (number > keyNumberOf(epoch)) no("other_generation", `The volume's key ${number} belongs to an epoch after ${epoch}.`);
  return number;
}

async function sameAsFirst(seen: FirstSeen, vid: string, commitment: string, number: number): Promise<void> {
  const first = await seen.get(vid, number);
  if (first !== null && first !== commitment) no("other_commitment", "This volume's key isn't the one this device saw first.");
}
async function keepFirst(seen: FirstSeen, vid: string, commitment: string, number: number): Promise<void> {
  if (await seen.keep(vid, commitment, number) !== commitment) no("other_commitment", "This volume's key isn't the one this device saw first.");
}

/** The body of the PUT that stores `mk` for one epoch (storeVolumeKey sends it). Nothing is kept as seen here. */
export async function volumeKeyPut(p: {
  keys: EpochKeys; vid: string; mk: Uint8Array; number?: number; seen: FirstSeen; chainGeneration: string; signer: { id: string; sign(msg: Uint8Array): Promise<Uint8Array> };
}): Promise<{ key_gen: number; recipient_kind: "account-epoch"; recipient_id: string; alg: number; sealed: string; commitment: string; signer: string; sig: string }> {
  const { account, epoch } = place(p.keys, p.vid), number = numbered(p.vid, p.number ?? VOLUME_KEY_GENERATION, epoch);
  if (!(p.mk instanceof Uint8Array) || p.mk.length !== VOLUME_KEY) no("bad_input", `a volume key is ${VOLUME_KEY} bytes`);
  // (one copy, taken before anything is awaited, for the commitment and the wrap both: a caller that clears or reuses
  // its buffer meanwhile would have them made of different keys, and a stored row is never replaced. Not slice(): a Node
  // Buffer's shares its memory)
  const mk = new Uint8Array(p.mk);
  let commitment: string, sealed: Uint8Array;
  try {
    commitment = await volumeKeyCommitment(account, p.vid, mk, number);
    await sameAsFirst(p.seen, p.vid, commitment, number);
    sealed = await wrapKey(p.keys.wrap, volumeKeyContext(account, p.vid, epoch, number), mk);
  } finally { mk.fill(0); }
  const row = { key_gen: number, recipient_kind: "account-epoch" as const, recipient_id: String(epoch), alg: VOLUME_KEY_ALG, commitment, signer: p.signer.id };
  const msg = await volumeKeyPutMessage({ account, chainGeneration: p.chainGeneration, vid: p.vid, keyGen: row.key_gen, recipientKind: row.recipient_kind, recipientId: row.recipient_id, alg: row.alg, sealed, commitment, signer: row.signer });
  return { ...row, sealed: b64(sealed), sig: b64(await p.signer.sign(msg)) };
}

/** The server's two calls, for storeVolumeKey. */
export interface VolumeKeyServer {
  /** "stored" (new, or the same again), or "exists" (409 key_exists or commit_mismatch: another row was first); throws for anything else */
  put(vid: string, body: Awaited<ReturnType<typeof volumeKeyPut>>): Promise<"stored" | "exists">;
  rows(vid: string): Promise<readonly VolumeKeyRow[]>;
}

/**
 * Store `mk` for the current epoch (`keys`), at a volume's creation and again by a current device after each new epoch,
 * then read the stored row back and open it. Answers with the key that is stored, which is the volume's: another's if
 * another device stored first. Nothing may be written to the volume before this returns, and only with that key: a row
 * is never replaced, so a bad one must be found while the volume is still empty.
 */
export async function storeVolumeKey(p: Parameters<typeof volumeKeyPut>[0] & { server: VolumeKeyServer }): Promise<Uint8Array> {
  await p.server.put(p.vid, await volumeKeyPut(p));
  return openVolumeKey({ keys: p.keys, currentEpoch: p.keys.n, vid: p.vid, rows: await p.server.rows(p.vid), number: p.number, seen: p.seen });
}

/** A row's wrap, in the one format there is. */
function sealedOf(r: VolumeKeyRow): Uint8Array {
  let sealed: Uint8Array;
  try { sealed = unb64(r.sealed); } catch { return no("unknown_format", "a sealed volume key is base64url"); }
  if (r.alg !== VOLUME_KEY_ALG || sealed.length !== SEALED_VOLUME_KEY || sealed[0] !== VOLUME_KEY_ALG) no("unknown_format", "This volume's key is in a format this app doesn't open.");
  return sealed;
}

/**
 * The volume's key `number` (its first when that isn't said), from the server's rows for it, opened with one epoch's keys. `currentEpoch` is the verified key
 * chain's. `no_row_for_epoch`: the volume isn't sealed for this epoch (yet); a device that has opened the volume before
 * tries the epoch before, and then stores a row for the current one. One that hasn't gets `older_epoch_unseen` there.
 * `heldSince`: the first epoch whose keys nobody has who left the account since; from there on a row is as good as the
 * current epoch's. The caller clears the 64 bytes when done.
 */
export async function openVolumeKey(p: { keys: EpochKeys; currentEpoch: number; vid: string; rows: readonly VolumeKeyRow[]; number?: number; seen: FirstSeen; heldSince?: number }): Promise<Uint8Array> {
  const { account, epoch } = place(p.keys, p.vid), number = numbered(p.vid, p.number ?? VOLUME_KEY_GENERATION, epoch);
  if (!Number.isSafeInteger(p.currentEpoch) || epoch > p.currentEpoch) no("bad_input", "the current epoch is the key chain's, and no later one has keys");
  // (every row first, not only the one that will be opened: an answer holding a row this device must refuse is refused)
  const said = new Map<number, string>();
  for (const r of p.rows) {
    const its = r.recipient_kind === "account-epoch" && EPOCH_ID.test(r.recipient_id) ? Math.min(Number(r.recipient_id), p.currentEpoch) : p.currentEpoch;
    numbered(p.vid, r.key_gen, its);
    if ((said.get(r.key_gen) ?? r.commitment) !== r.commitment) no("other_commitment", "The server has two different keys for this volume.");
    said.set(r.key_gen, r.commitment);
    // (opening the key that the chain asks for now: an earlier one that isn't as this browser first saw it doesn't keep it from
    //  that, or no later key could ever put right what one wrong answer began. What the volume holds under the earlier one is
    //  read by its own list only, and `known` looks at that first)
    if (!(r.key_gen < number && number === keyNumberOf(p.currentEpoch))) await sameAsFirst(p.seen, p.vid, r.commitment, r.key_gen);
    // (the format of a row for another kind of recipient isn't this device's to judge: it never opens one)
    if (r.recipient_kind === "account-epoch") sealedOf(r);
  }
  if (epoch < Math.min(p.currentEpoch, p.heldSince ?? Infinity) && await p.seen.get(p.vid, number) === null)
    no("older_epoch_unseen", "This volume isn't sealed for the current epoch yet. A device that has opened it before must do that.");
  const row = p.rows.find((r) => r.key_gen === number && r.recipient_kind === "account-epoch" && r.recipient_id === String(epoch));
  if (!row) return no("no_row_for_epoch", `This volume's key isn't sealed for epoch ${epoch}.`);
  const sealed = sealedOf(row);
  let mk: Uint8Array;
  try { mk = await unwrapKey(p.keys.wrap, volumeKeyContext(account, p.vid, epoch, number), sealed); }
  catch { return no("wont_open", "This volume's stored key doesn't open for this volume and epoch."); }
  try {
    if (await volumeKeyCommitment(account, p.vid, mk, number) !== row.commitment) no("wrong_key", "This volume's stored key isn't the one it was created with.");
    await keepFirst(p.seen, p.vid, row.commitment, number);
    return mk;
  } catch (e) { mk.fill(0); throw e; }
}
