// A file of My files changed here and in Cloud since both had it alike (cloud-volume.ts): the two put together where that
// is plain, or null, and then both files are kept, one as a conflict copy. Never a guess: what both sides changed in one
// place isn't settled here.
//   - A notebook, by its cells (web/agents/notebook-merge.ts): each cell is the side's that changed it, with its output.
//   - Any other text, by its lines (merge-lines.ts), but for JSON: lines put together there can be other data than either
//     side meant, or a key twice.
//   - Anything else, a board or a picture: null.
// Pure: no page, no store.
import { fromFile, toIpynb } from "../notebook/ipynb.js";
import { mergeNotebookText } from "../agents/notebook-merge";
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
const isJson = (t: string) => { try { JSON.parse(t.replace(/^\ufeff/, "")); return true; } catch { return false; } };

export function mergeBoth(path: string, base: Bytes, mine: Bytes, theirs: Bytes): Bytes | null {
  const [b, m, t] = [base, mine, theirs].map(textOf);
  if (b === null || m === null || t === null) return null;
  const kind = kindOf("/" + path);
  let out: string | null = null;
  try {
    if (kind === "notebook") out = mergeNotebookText({ fromFile, toIpynb }, nameOf("/" + path), b, m, t, false, undefined, true);
    else if (kind !== "board" && !/\.(json|geojson|jsonl|ndjson)$/i.test(path) && ![b, m, t].some(isJson)) out = mergeLines(b, m, t);
  } catch { return null; }
  return out === null ? null : enc.encode(out);
}
/** The same for a file open in an editor, by its texts (`path`: "/a/b.txt"): its two texts since `base` put together, or null. */
export function joinTexts(path: string, base: string, mine: string, theirs: string): string | null {
  if (mine === theirs || theirs === base) return mine;
  if (mine === base) return theirs;
  const b = mergeBoth(path.slice(1), enc.encode(base), enc.encode(mine), enc.encode(theirs));
  return b && new TextDecoder("utf-8", { ignoreBOM: true }).decode(b);
}
