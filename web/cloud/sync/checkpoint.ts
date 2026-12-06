// A document's checkpoints (BH-0 server design r9, 83f3dd5a, §5-§8; the implementation map de912fd1): the store's
// bounds, a candidate's lifecycle, and the served-coverage token.  Pure, but for the token's HMAC (WebCrypto).
import { concat, enc as lp, hex, u64, utf8 } from "../../sync-protocol/doc-protocol.ts";

/** The store's hard total (r9 §6.4): retained rows of every epoch, unacknowledged release debt, and the candidate */
export const CHECKPOINT_STORE_BYTES = 96 << 20;
/** One candidate's reserve: a snapshot blob's largest (core doc-protocol.ts's snapshotBytes) */
export const CANDIDATE_RESERVE = 32 << 20;
/** The steady-state line for retained + debt, so the candidate always fits the total */
export const CHECKPOINT_KEEP_BYTES = CHECKPOINT_STORE_BYTES - CANDIDATE_RESERVE;
/** Rows moved from retained to debt by one registration, at most */
export const PRUNE_MAX = 8;
/** A reservation's window from its hold's creation (r9 §6.4 step 0): fixed, never extended */
export const RESERVE_MS = 60_000;
/** Connections whose served coverage a document keeps, at most (the oldest evicted) */
export const SERVED_MAX = 64;
/** A served row's life without a forward from its connection */
export const SERVED_MS = 3_600_000;
/** A coverage token's life */
export const TOKEN_MS = 30 * 86_400_000;
/** Candidates in flight in one account, at most (r9 §6.4: one a document) */
export const MAX_CK_HOLDS = 64;

/** A checkpoint's identity: its epoch, cut, blob digest and size */
export interface CkIdentity { epoch: number; at_seq: number; sha256: string; bytes: number }
/** The document's one candidate slot (meta `ck_slot`): reserved, or releasing until the account acknowledges */
export interface CkSlot { state: "reserved" | "releasing"; cgen: number; hold: string; id: CkIdentity; reserve_deadline: number; expires: number }
/** A committed checkpoint not yet acknowledged (meta `ck_marker`): the row (epoch, at_seq) it marks, wherever it is */
export interface CkMarker { cgen: number; hold: string; id: CkIdentity }
export const sameId = (a: CkIdentity, b: CkIdentity) => a.epoch === b.epoch && a.at_seq === b.at_seq && a.sha256 === b.sha256 && a.bytes === b.bytes;
export const isHold = (s: unknown): s is string => typeof s === "string" && /^[0-9a-f]{32}$/.test(s);
export function checkId(v: unknown): CkIdentity {
  const o = v as Partial<CkIdentity> | null;
  const nat = (n: unknown) => Number.isSafeInteger(n) && (n as number) >= 0;
  if (!o || !nat(o.epoch) || (o.epoch as number) < 1 || !nat(o.at_seq) || (o.at_seq as number) < 1 || typeof o.sha256 !== "string" || !/^[0-9a-f]{64}$/.test(o.sha256) || !nat(o.bytes) || (o.bytes as number) > CANDIDATE_RESERVE)
    throw new Error("checkpoint: an identity");
  return { epoch: o.epoch as number, at_seq: o.at_seq as number, sha256: o.sha256, bytes: o.bytes as number };
}

/** The store as it stands (r9 §6.4): R = retained rows (every epoch), D = unacknowledged debt, C = the slot */
export interface Store { rRows: number; rBytes: number; dRows: number; dBytes: number; cRows: number; cBytes: number }
export const total = (s: Store) => ({ rows: s.rRows + s.dRows + s.cRows, bytes: s.rBytes + s.dBytes + s.cBytes });
/** Whether a candidate of `bytes` may be reserved (step 1), or a snapshot of the old request stored (CK-2): no candidate,
 * retained + debt under the keep line, in rows and bytes, no queued snapshot release whose bytes the store doesn't know
 * (one pruned before the debt was kept: `untracked`), and the candidate within its reserve.  Its refusal's reason, or
 * null. */
export function reserveRefusal(s: Store, k: number, bytes: number, slotTaken: boolean, untracked: boolean): "checkpoint_staging" | "checkpoint_store_draining" | null {
  if (slotTaken) return "checkpoint_staging";
  if (bytes > CANDIDATE_RESERVE || untracked || s.rBytes + s.dBytes > CHECKPOINT_KEEP_BYTES || s.rRows + s.dRows > k) return "checkpoint_store_draining";
  return null;
}

/**
 * A served-coverage token (r9 §5.3; BH-0b-1's grammar `<gen>.<issued>.<64 hex>`): HMAC-SHA256 under the document's key
 * of its generation, over the domain, the owner, the document, the epoch, the device, the seq it covers through, the
 * generation and the issue time, each length-prefixed or 8 bytes big-endian.  The covered seq isn't in the token: the
 * pull that presents it names it as its `after`, and the HMAC binds it.
 */
export interface TokenScope { owner_hash: string; doc: string; epoch: number; device: string }
function tokenBytes(s: TokenScope, through: number, gen: number, issued: number): Uint8Array {
  return concat([lp(utf8("sb-bh0-cursor-v1")), lp(utf8(s.owner_hash)), lp(utf8(s.doc)), u64(s.epoch), lp(utf8(s.device)), u64(through), u64(gen), u64(issued)]);
}
async function mac(key: Uint8Array, data: Uint8Array): Promise<Uint8Array> {
  const k = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, data));
}
export async function issueToken(key: Uint8Array, gen: number, s: TokenScope, through: number, issued: number): Promise<string> {
  return `${gen}.${issued}.${hex(await mac(key, tokenBytes(s, through, gen, issued)))}`;
}
/** Whether `token` covers `through` for this scope under the current key: its generation the current one, not expired,
 * and its HMAC equal (compared in constant time) */
export async function tokenCovers(key: Uint8Array, gen: number, s: TokenScope, through: number, token: string, now: number): Promise<boolean> {
  const m = /^(0|[1-9][0-9]{0,15})\.(0|[1-9][0-9]{0,15})\.([0-9a-f]{64})$/.exec(token);
  if (!m || Number(m[1]) !== gen) return false;
  const issued = Number(m[2]);
  if (!Number.isSafeInteger(issued) || issued > now || now - issued > TOKEN_MS) return false;
  const want = hex(await mac(key, tokenBytes(s, through, gen, issued)));
  let diff = 0;
  for (let i = 0; i < 64; i++) diff |= want.charCodeAt(i) ^ m[3].charCodeAt(i);
  return diff === 0;
}
