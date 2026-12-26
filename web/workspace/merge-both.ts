// A file of My files changed here and in Cloud since both had it alike (cloud-volume.ts): the two put together where that
// is plain, or null, and then both files are kept, one as a conflict copy. Never a guess: what both sides changed in one
// place isn't settled here.
//   - A notebook, by its cells (web/agents/notebook-merge.ts): each cell is the side's that changed it, with its output.
//   - A board, by its records (web/board/cached.ts merge3): a card, or a field of one, is the side's that changed it.
//   - Any other text, by its lines (review/merge3.ts). JSON also has to be JSON still.
//   - Anything else, as a picture: null.
// Pure: no page, no store.
import { fromFile, toIpynb } from "../notebook/ipynb.js";
import { mergeNotebookText } from "../agents/notebook-merge";
import { merge3 } from "../board/cached";
import { canonical, type BoardDoc } from "../board/doc";
import { mergeText } from "./review/merge3";
import { boardJson } from "./upload";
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
const isJson = (t: string) => { try { JSON.parse(t); return true; } catch { return false; } };

export function mergeBoth(path: string, base: Bytes, mine: Bytes, theirs: Bytes): Bytes | null {
  const [b, m, t] = [base, mine, theirs].map(textOf);
  if (b === null || m === null || t === null) return null;
  const kind = kindOf("/" + path);
  let out: string | null;
  try {
    if (kind === "notebook") out = mergeNotebookText({ fromFile, toIpynb }, nameOf("/" + path), b, m, t, false, undefined, true);
    else if (kind === "board") {
      const r = merge3(...([b, m, t].map(boardJson) as [BoardDoc, BoardDoc, BoardDoc]));
      out = r.conflicts.length ? null : canonical(r.doc);
    } else {
      const r = mergeText(b, m, t);
      out = r.conflicts ? null : r.parts.map((p) => (p.kind === "same" ? p.text : "")).join("");
      if (out !== null && [b, m, t].every(isJson) && !isJson(out)) out = null;
    }
  } catch { return null; }
  return out === null ? null : enc.encode(out);
}
