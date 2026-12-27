// A whiteboard's versions merged (tt-history.ts mergeEdits, and patchflow's own of two tabs' versions): its records, by the
// board's own rule (board/merge.ts boardMerge3), which keeps every note and group in reach: one whose group the other side
// deleted, or two groups each moved into the other, go to the top of the page.
//
// Where both changed one text that rule keeps one and gives the other to the person to choose. A history has no one to ask, so
// texts are merged as in any history of these logs (tt-records.ts): by lines, or both are there. Pure code.
import { createImmerDbCodec, type DocCodec } from "patchflow";
import { alignParallelEdges } from "../board/parallel-edges";
import { boardMerge3, canon } from "../board/merge";
import { SCHEMA } from "../board/history";
import { byKey, docOf, fields, recordsOf, same, type Codec, type Rec } from "./tt-records";

const plain: DocCodec = createImmerDbCodec(SCHEMA), texts = new Set(SCHEMA.stringCols);
// (no limit: a merge here is never given up for its length)
const o = { work: Number.MAX_SAFE_INTEGER };
/** What says which record it is, where it is, or what it is: the board's rule alone decides these. */
const PLACE = ["type", "page", "id", "parent", "pos", "kind", "from", "to", "paged", "anon"];
/** The board's rule refuses where one side gave the board pages, or took them away. A history still has to show what two tabs
 *  did: all three with pages then, so that every record is in reach, on a page of its own if need be. */
const paged = (rs: Rec[]): Rec[] => [...rs.filter((r) => r.type !== "doc"), { ...(rs.find((r) => r.type === "doc") ?? { type: "doc", page: "", id: "" }), paged: true }];

function merged(base: Rec[], a: Rec[], b: Rec[]): Iterable<Rec> {
  let r = boardMerge3(base, a, b, o);
  if ("refused" in r) r = boardMerge3(paged(base), paged(a), paged(b), o);
  // (records of a kind that rule doesn't know: all there are)
  const out = "refused" in r ? new Map([...byKey(a), ...byKey(b)]) : byKey(r.records), [B, A, C] = [base, a, b].map(byKey);
  // Merge text at the same arrow keys as boardMerge3, or an edit can also
  // be applied to the arrow now occupying its old slot.
  alignParallelEdges(B, A, C, canon);
  for (const [k, to] of out) {
    const was = B.get(k), x = A.get(k), y = C.get(k);
    // (two edges added between the same notes: both are there, each as it was made)
    if (x && y && (was || to.type !== "edge") && !same(x, y)) out.set(k, fields(was ?? {}, x, y, texts, PLACE, to));
  }
  return out.values();
}
export const boardCodec: Codec = {
  ...plain,
  lines: true,
  merge3(base, a, b) { const [x, y, z] = [base, a, b].map((d) => recordsOf(plain, d)); return docOf(merged(x, y, z), plain); },
  refuses(base, a, b) { const [x, y, z] = [base, a, b].map((d) => recordsOf(plain, d)); return "refused" in boardMerge3(x, y, z, o); },
};
