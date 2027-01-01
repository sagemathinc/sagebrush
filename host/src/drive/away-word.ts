// The second copy's word that it has read all of a folder's store and written it down in the second place (host/docs/drive.md, "Put away").
// It's signed on the copying computer, with a key that neither the site nor Cloudflare has; the site only hands it on, and can't make one.
//   <signature, base64>\n                         Ed25519, over every byte after this line
//   sagebrush-copy-has-folder-v1\nhere\n<site>\n<time>\n<list's number>\n<JSON>
// (The first line that is signed is this word's alone: the same key signs others.)
// It's believed only of what this computer knows by itself: this folder, this hold, this HEAD, and the sum of the list that it made of the
// store (away-store.ts) while the folder was held. Anything else, and nothing is final: the folder stays.
import { createPublicKey, verify, type KeyObject } from "node:crypto";
import type { StoreList } from "./away-store.ts";

/** What it has to be about. `made`: when this store was made, seconds, where it's known */
export type WordFor = { site: string; folder: string; hold: string; generation: number; made?: number; list: Pick<StoreList, "sum" | "files" | "bytes" | "head"> };
/** form: it isn't one, or no key of ours signed it. other: it's about something else than this. read: it's of this, and what was read isn't what lies there */
export type WordNo = "form" | "other" | "read";
const MOST = 4096, HEX = /^[0-9a-f]{64}$/, SPKI = Buffer.from("302a300506032b6570032100", "hex"), dec = new TextDecoder("utf-8", { fatal: true });
/** An Ed25519 public key's 32 bytes, base64 */
export const wordKey = (raw: string): KeyObject => { const b = Buffer.from(raw, "base64"); if (b.length !== 32) throw new Error("not a public key"); return createPublicKey({ key: Buffer.concat([SPKI, b]), format: "der", type: "spki" }); };

/** null: it says that all which lies there was read and is in the second place. */
export function wordNo(word: Uint8Array, keys: KeyObject[], w: WordFor): WordNo | null {
  if (word.length > MOST) return "form";
  const nl = word.indexOf(10), body = word.subarray(nl + 1);
  let lines: string[], x: Record<string, unknown> & { read?: Record<string, unknown> };
  try {
    const sig = dec.decode(word.subarray(0, Math.max(0, nl)));
    if (!/^[A-Za-z0-9+/]{86}==$/.test(sig) || !keys.some((k) => verify(null, body, k, Buffer.from(sig, "base64")))) return "form";
    lines = dec.decode(body).split("\n");
    if (lines.length !== 6 || lines[0] !== "sagebrush-copy-has-folder-v1" || lines[1] !== "here") return "form";
    x = JSON.parse(lines[5]);
    if (!x || typeof x !== "object" || !x.read || typeof x.read !== "object") return "form";
  } catch { return "form"; }
  if (lines[2] !== w.site || x.folder !== w.folder || x.hold !== w.hold || x.head !== w.list.head.sum || x.generation !== w.generation || (w.made !== undefined && x.made !== w.made)) return "other";
  if (x.written !== true || !HEX.test(String(x.read.sum)) || x.read.sum !== w.list.sum || x.read.files !== w.list.files || x.read.bytes !== w.list.bytes) return "read";
  return null;
}
