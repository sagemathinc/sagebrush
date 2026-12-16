// A document's history tail and its cap (BH-0 server design r9, 83f3dd5a: §2-§4; a reviewer's and a reviewer's DESIGN CLEAR).
// The tail is the batches after the document's newest checkpoint (or its epoch's start), as `pull` serves them; it is
// kept in meta as two counters, its patches and its charged bytes, raised by every admitted batch in the transaction
// that stores it.  With the cap effective (§2), no batch is admitted that would take the tail past TAIL_PATCHES_CAP
// patches or TAIL_ITEM_CAP bytes: it is refused whole, `busy {checkpoint: "split" | "required"}`, and nothing is stored
// or acknowledged (§4).  The answers use existing codes only (INV-A7, wire.ts): `busy` is transient on every front.
import { LIMITS } from "../../sync-protocol/protocol.ts";
import CHECKPOINT from "./checkpoint-release.json";

/** Patches in the tail at most (§0): a hard cap, checked before admission */
export const TAIL_PATCHES_CAP = 1000;
/** A checkpoint is due from this many patches in the tail (§0: headroom below the cap) */
export const TAIL_DUE_PATCHES = 500;
/** …or from this many charged bytes */
export const TAIL_DUE_BYTES = 2 << 20;
/** What `pull {start: "snapshot"}`'s answer may need besides its items (§3): the descriptor, head, keys, the items'
 * punctuation and the socket's framing, rounded up */
export const MAX_RESPONSE_OVERHEAD = 8 << 10;
/** Charged tail bytes at most (§3): so the whole tail fits one pull answer with its envelope */
export const TAIL_ITEM_CAP = LIMITS.pullBytes - MAX_RESPONSE_OVERHEAD;
/**
 * Whether this build has the checkpoint store (BH-0a-2): until it does, the cap is inert whatever the switches say, so
 * this PR deploys alone with no document able to wedge (the coordinator's condition on BH-0a-1).  BH-0a-2 sets it.
 */
export const CHECKPOINT_STORE_READY = true;

/** UTF-8 bytes of a string, counted without encoding it */
export function utf8Length(s: string): number {
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length && (s.charCodeAt(i + 1) & 0xfc00) === 0xdc00) { n += 4; i++; }
    else n += 3;
  }
  return n;
}

/** The fields of a stored batch that its pull item carries, besides its envelopes and body */
export interface ItemFields { seq: number; author: string; writer: string; device: string; recv: number; chain: string | null }
/**
 * A batch's charged bytes (§3): the UTF-8 length of JSON.stringify of the PullItem `pull` serves for it (doc.ts's
 * item(): seq, author, writer, device, recv, chain, patches, body), computed without building it.  `envsJson` is the
 * envelopes as stored (item() parses them and JSON.stringify writes them back byte for byte); the body is base64.
 */
export function itemBytes(f: ItemFields, envsJson: string, bodyLength: number): number {
  return itemBytesOf(f, utf8Length(envsJson), bodyLength);
}
/** itemBytes, given the envelopes' UTF-8 length (the residual scan's SQL `length(CAST(envs AS BLOB))`, r9 §6.3) */
export function itemBytesOf(f: ItemFields, envsBytes: number, bodyLength: number): number {
  const shell = JSON.stringify({ seq: f.seq, author: f.author, writer: f.writer, device: f.device, recv: f.recv, chain: f.chain, patches: 0, body: "" });
  return utf8Length(shell) - 1 + envsBytes + Math.ceil(bodyLength / 3) * 4;
}

/** The tail's counters, or null for a document that isn't counted (its epoch began before they were kept) */
export type Tail = { patches: number; bytes: number } | null;
export function parseTail(v: string | undefined): Tail {
  if (v === undefined) return null;
  let a: unknown;
  try {
    a = JSON.parse(v);
  } catch {
    return null;
  }
  if (!Array.isArray(a) || a.length !== 2 || !a.every((x) => Number.isSafeInteger(x) && x >= 0)) return null;
  return { patches: a[0] as number, bytes: a[1] as number };
}
export const formatTail = (t: { patches: number; bytes: number }) => JSON.stringify([t.patches, t.bytes]);

/** What decides whether the cap is effective (§2): the switches, the committed minimum release, the release this
 * Worker serves, the registry, and whether the store exists */
export interface CapInputs {
  snapshots: unknown;
  cap: unknown;
  /** checkpoint-release.json's `min_n`: the first release whose core checkpoints (set by that core-bump PR) */
  min: unknown;
  /** the n of the release this Worker serves (floors.ts served(); 0 for any other build) */
  served: number;
  registry: ReadonlyMap<number, string>;
  storeReady: boolean;
}
export type CapWhy = "on" | "switch_off" | "min_missing" | "min_unknown" | "core_too_old" | "store_absent";
/**
 * Whether the cap and the due exception are effective (§2, the coordinator's conditions): both switches "on", the minimum a
 * registered release n, this Worker serving that release or a later one, and the store built.  Anything else is
 * inert, fail closed: a missing or unparseable minimum, an unknown one, an unregistered build (served 0).
 */
export function capState(i: CapInputs): CapWhy {
  if (i.snapshots !== "on" || i.cap !== "on") return "switch_off";
  if (!Number.isSafeInteger(i.min) || (i.min as number) < 1) return "min_missing";
  if (!i.registry.has(i.min as number)) return "min_unknown";
  if (!(i.served >= (i.min as number))) return "core_too_old";
  if (!i.storeReady) return "store_absent";
  return "on";
}
/** checkpoint-release.json's minimum, as committed (null until a core-bump PR sets it) */
export const committedMin = (): unknown => (CHECKPOINT as { min_n?: unknown }).min_n;

/** The refusal of a batch that doesn't fit (§4), or null: `n` new patches of `bytes` charged bytes onto `tail` */
export function overCap(tail: { patches: number; bytes: number }, n: number, bytes: number): Record<string, unknown> | null {
  if (tail.patches + n <= TAIL_PATCHES_CAP && tail.bytes + bytes <= TAIL_ITEM_CAP) return null;
  const room_patches = Math.max(0, TAIL_PATCHES_CAP - tail.patches), room_bytes = Math.max(0, TAIL_ITEM_CAP - tail.bytes);
  return { checkpoint: room_patches > 0 && room_bytes > 0 ? "split" : "required", room_patches, room_bytes, tail_patches: tail.patches, tail_bytes: tail.bytes };
}
/** Whether a checkpoint is due on this tail (§4) */
export const isDue = (t: { patches: number; bytes: number }) => t.patches >= TAIL_DUE_PATCHES || t.bytes >= TAIL_DUE_BYTES;
