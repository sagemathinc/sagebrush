// The second copy's word that it has read all of a folder's store and written it down in the second place (host/docs/drive.md, "Put away").
// It's signed on the copying computer, with a key that neither the site nor Cloudflare has; the site only hands it on, and can't make one.
//   <signature, base64>\n                         Ed25519, over every byte after this line
//   sagebrush-copy-has-folder-v2\nhere\n<site>\n<time>\n<list's number>\n<JSON>
// (The first line that is signed is this word's alone: the same key signs others.)
// It names too what opens the folder there, as the second place has it: the account's sealed row (`sealed`), and the end of the account's key chain
// (`chain`), without which a new recovery code wouldn't open it. An earlier form without them (v1) counts as no word.
// It's believed only of what this computer knows by itself: this folder, this hold, this HEAD, and the sum of the list that it made of the
// store (away-store.ts) while the folder was held. Anything else, and nothing is final: the folder stays.
import { createPublicKey, verify, type KeyObject } from "node:crypto";
import type { StoreList } from "./away-store.ts";
import { isChainEnd, type ChainEnd } from "./signed-proof.ts";

/** What it has to be about. `made`: when this store was made, seconds, where it's known */
export type WordFor = { site: string; folder: string; hold: string; generation: number; made?: number; list: Pick<StoreList, "sum" | "files" | "bytes" | "head"> };
/** form: it isn't one, or no key of ours signed it. other: it's about something else than this. read: it's of this, and what was read isn't what lies there */
export type WordNo = "form" | "other" | "read";
const MOST = 4096, HEX = /^[0-9a-f]{64}$/, SPKI = Buffer.from("302a300506032b6570032100", "hex"), dec = new TextDecoder("utf-8", { fatal: true });
/** An Ed25519 public key's 32 bytes, base64 */
export const wordKey = (raw: string): KeyObject => { const b = Buffer.from(raw, "base64"); if (b.length !== 32) throw new Error("not a public key"); return createPublicKey({ key: Buffer.concat([SPKI, b]), format: "der", type: "spki" }); };

/** What a good word says of the keys there */
export type WordKeys = { sealed: { epoch: number; sum: string }; chain: ChainEnd };
/** The account's key chain as this computer has read and checked it itself: the hash of each entry from number `base` on, and `adds`, the first number after which
 *  every entry only lets one more browser in (link/account-chain.ts) */
export type OwnChain = { base: number; hashes: readonly string[]; adds: number };
/** The end of the key chain in the second place, and the one that the person's browser saw as it opened the folder (`shown`), both looked up in this computer's own
 *  chain (null: it can't be told). A browser let in since changes nothing of what opens the folder, with the recovery code too; anything else may: a removal, a new
 *  code, and whatever this version doesn't know. So both may be behind by such entries alone. `recent`: what the browser showed is new enough to stand for that.
 *  wait: a newer word has to come. again: a browser has to look again. other: the second place has another chain, which no waiting mends. Only "same" lets a folder go */
export function chainSays(word: ChainEnd, shown: ChainEnd, own: OwnChain | null, recent: boolean): "same" | "wait" | "again" | "other" {
  if (!own) return "wait";
  const last = own.base + own.hashes.length - 1, at = (n: number) => own.hashes[n - own.base];
  if (word.seq >= own.base && word.seq <= last && at(word.seq) !== word.head) return "other";
  // (not on this computer's chain at all, or its chain is shorter than what the browser saw or the second place has)
  if (shown.seq > last || word.seq > last || at(shown.seq) !== shown.head) return "again";
  if (shown.seq !== last && (shown.seq < own.adds || !recent)) return "again";
  return word.seq < own.base || word.seq < own.adds ? "wait" : "same";
}
/** Why it isn't believed; or null: it says that all which lies there was read and is in the second place. */
export const wordNo = (word: Uint8Array, keys: KeyObject[], w: WordFor): WordNo | null => { const x = wordSays(word, keys, w); return typeof x === "string" ? x : null; };
export function wordSays(word: Uint8Array, keys: KeyObject[], w: WordFor): WordNo | WordKeys {
  if (word.length > MOST) return "form";
  const nl = word.indexOf(10), body = word.subarray(nl + 1);
  let lines: string[], x: Record<string, unknown> & { read?: Record<string, unknown>; sealed?: { epoch?: unknown; sum?: unknown } };
  try {
    const sig = dec.decode(word.subarray(0, Math.max(0, nl)));
    if (!/^[A-Za-z0-9+/]{86}==$/.test(sig) || !keys.some((k) => verify(null, body, k, Buffer.from(sig, "base64")))) return "form";
    lines = dec.decode(body).split("\n");
    if (lines.length !== 6 || lines[0] !== "sagebrush-copy-has-folder-v2" || lines[1] !== "here") return "form";
    x = JSON.parse(lines[5]);
    if (!x || typeof x !== "object" || !x.read || typeof x.read !== "object") return "form";
    if (!x.sealed || typeof x.sealed !== "object" || !Number.isSafeInteger(x.sealed.epoch) || (x.sealed.epoch as number) < 0 || typeof x.sealed.sum !== "string" || !HEX.test(x.sealed.sum) || !isChainEnd(x.chain)) return "form";
  } catch { return "form"; }
  if (lines[2] !== w.site || x.folder !== w.folder || x.hold !== w.hold || x.head !== w.list.head.sum || x.generation !== w.generation || (w.made !== undefined && x.made !== w.made)) return "other";
  if (x.written !== true || !HEX.test(String(x.read.sum)) || x.read.sum !== w.list.sum || x.read.files !== w.list.files || x.read.bytes !== w.list.bytes) return "read";
  return { sealed: { epoch: x.sealed.epoch as number, sum: x.sealed.sum as string }, chain: { seq: (x.chain as ChainEnd).seq, head: (x.chain as ChainEnd).head } };
}
