// A file of My files changed here and in Cloud since both had it alike (cloud-volume.ts): the two put together where that
// is plain, or null, and then both files are kept, one as a conflict copy. Never a guess: what both sides changed in one
// place isn't settled here.
//   - A notebook, by its cells (web/agents/notebook-merge.ts): each cell is the side's that changed it, with its output.
//     One edited on both sides, by its lines, without an output; then this side's own notebook is kept beside it too, as a
//     conflict copy is (`keepCopy`; Cloud's is the volume's version before), and the person told.
//   - Any other text, by its lines (merge-lines.ts), but for JSON: lines put together there can be other data than either
//     side meant, or a key twice.
//   - Anything else, a board or a picture: null.
//   - The version both were made from isn't known (each came here by another way, as by an earlier sync): only two of a
//     notebook that are the same but for their runs, where no cell has other results on each side.
// Pure: no page, no store.
import { fromFile, toIpynb } from "../notebook/ipynb.js";
import { splitNote } from "../notebook/nbformat.js";
import { withMark } from "../../src/exact-json.ts";
import { joinRuns, mergeNotebookText, withoutRuns } from "../agents/notebook-merge";
import { mergeLines } from "./merge-lines";
import { kindOf, nameOf } from "./paths";
import type { Bytes } from "./cloud-core";

const enc = new TextEncoder();
/** The text these bytes are, exactly, or null: a byte order mark stays part of it. */
function textOf(b: Bytes): string | null {
  try {
    const t = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(b);
    return t.includes("\0") ? null : t;
  } catch { return null; }
}
/** (VolumeOptions.lacking) A notebook here that has no result of its own is an earlier one of Cloud's, `was`, if they are the
 *  same but for that one's results: an earlier sync never carried them. null: no such notebook, nothing to compare. */
export function lacking(path: string, mine: Bytes): ((was: Bytes) => boolean) | null {
  const name = nameOf("/" + path), m = kindOf("/" + path) === "notebook" ? textOf(mine) : null;
  if (m === null || !withoutRuns({ fromFile, toIpynb }, name, m, m)) return null;
  return (was) => { const w = textOf(was); return w !== null && withoutRuns({ fromFile, toIpynb }, name, m, w); };
}
const isJson = (t: string) => { try { JSON.parse(t.replace(/^\ufeff/, "")); return true; } catch { return false; } };

/** `keepCopy`: `mine` is to be kept as a file of its own beside these. */
export type Both = { bytes: Bytes; keepCopy?: true };
export function mergeBoth(path: string, base: Bytes | null, mine: Bytes, theirs: Bytes): Both | null {
  const kind = kindOf("/" + path), [m, t] = [mine, theirs].map(textOf);
  if (m === null || t === null) return null;
  if (!base) {
    const one = kind === "notebook" ? joinRuns({ fromFile, toIpynb }, nameOf("/" + path), m, t) : null;
    return one === null ? null : { bytes: enc.encode(one) };
  }
  const b = textOf(base);
  if (b === null) return null;
  let out: string | null = null;
  const texts = { merge: mergeLines, own: (metadata: any) => withMark(splitNote(metadata)[0], "failed", undefined), cells: [] as string[] };
  try {
    if (kind === "notebook") out = mergeNotebookText({ fromFile, toIpynb }, nameOf("/" + path), b, m, t, false, undefined, true, texts);
    else if (kind !== "board" && !/\.(json|geojson|jsonl|ndjson)$/i.test(path) && ![b, m, t].some(isJson)) out = mergeLines(b, m, t);
  } catch { return null; }
  return out === null ? null : { bytes: enc.encode(out), ...(texts.cells.length ? { keepCopy: true as const } : {}) };
}
/** The same for a file open in an editor, by its texts (`path`: "/a/b.txt"): its two texts since `base` put together, or null. */
export function joinTexts(path: string, base: string, mine: string, theirs: string): string | null {
  if (mine === theirs || theirs === base) return mine;
  if (mine === base) return theirs;
  const b = mergeBoth(path.slice(1), enc.encode(base), enc.encode(mine), enc.encode(theirs));
  return b && !b.keepCopy ? new TextDecoder("utf-8", { ignoreBOM: true }).decode(b.bytes) : null;
}
