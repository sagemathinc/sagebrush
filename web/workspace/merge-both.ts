// A file of My files changed here and in Cloud since both had it alike (cloud-volume.ts): the two put together where that
// is plain, or null, and then both files are kept, one as a conflict copy. Never a guess: what both sides changed in one
// place isn't settled here.
//   - A notebook, by its cells (web/agents/notebook-merge.ts): each cell is the side's that changed it, with its output.
//     One edited on both sides, by its lines, without an output; then this side's own notebook is kept beside it too, as a
//     conflict copy is (`keepCopy`; Cloud's is the volume's version before), and the person told.
//   - Any other text, by its lines (merge-lines.ts), but for JSON: lines put together there can be other data than either
//     side meant, or a key twice.
//   - Anything else, a board or a picture: null.
// Pure: no page, no store.
import { fromFile, toIpynb } from "../notebook/ipynb.js";
import { splitNote } from "../notebook/nbformat.js";
import { withMark } from "../../src/exact-json.ts";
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

/** `keepCopy`: `mine` is to be kept as a file of its own beside these. */
export type Both = { bytes: Bytes; keepCopy?: true };
export function mergeBoth(path: string, base: Bytes, mine: Bytes, theirs: Bytes): Both | null {
  const [b, m, t] = [base, mine, theirs].map(textOf);
  if (b === null || m === null || t === null) return null;
  const kind = kindOf("/" + path);
  let out: string | null = null;
  const texts = { merge: mergeLines, own: (metadata: any) => withMark(splitNote(metadata)[0], "failed", undefined), cells: [] as string[] };
  try {
    if (kind === "notebook") out = mergeNotebookText({ fromFile, toIpynb }, nameOf("/" + path), b, m, t, false, undefined, true, texts);
    else if (kind !== "board" && !/\.(json|geojson|jsonl|ndjson)$/i.test(path) && ![b, m, t].some(isJson)) out = mergeLines(b, m, t);
  } catch { return null; }
  return out === null ? null : { bytes: enc.encode(out), ...(texts.cells.length ? { keepCopy: true as const } : {}) };
}
