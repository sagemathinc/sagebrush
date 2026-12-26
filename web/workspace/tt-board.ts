// A whiteboard's versions merged (tt-history.ts mergeEdits, and patchflow's own of two tabs' versions): its records, by the
// board's own rule (board/merge.ts boardMerge3), which keeps every note and group in reach: one whose group the other side
// deleted, or two groups each moved into the other, go to the top of the page. Where both changed a text on the same lines
// that rule keeps one and gives the other to the person to choose. A history has no one to ask, so here both are in the text,
// as in a notebook's cell (notebook/db-merge3.ts). Pure code.
import { createImmerDbCodec, type DocCodec, type Document as Doc } from "patchflow";
import { dbMerge3, mergeDbStrings } from "../notebook/db-merge3";
import { boardMerge3, keyOf, type Rec } from "../board/merge";
import { SCHEMA } from "../board/history";
import type { Codec } from "./tt-history";

const plain: DocCodec = createImmerDbCodec(SCHEMA);
const records = (d: Doc): Rec[] => plain.toString(d).split("\n").filter((l) => l !== "").map((l) => JSON.parse(l));
const lines = (rs: Rec[]) => rs.map((r) => JSON.stringify(r)).join("\n");
const loose = dbMerge3((s) => plain.fromString(s), (d) => plain.toString(d), SCHEMA);
// (no limit: a merge here is never given up for its length)
const o = { work: Number.MAX_SAFE_INTEGER };
/** What says where a record is, or what it is: the board's rule alone decides these. */
const PLACE = ["parent", "pos", "kind", "from", "to", "paged", "anon"];

function merged(base: Rec[], a: Rec[], b: Rec[], ancestors: Rec[][]): Rec[] | null {
  const r = boardMerge3(base, a, b, o);
  if ("refused" in r) return null;
  const by = (rs: Rec[]) => new Map(rs.map((x) => [keyOf(x), x])), out = by(r.records), sides = [base, a, b, ...ancestors].map(by);
  for (const c of r.reports) {
    const was = out.get(c.key);
    if ((c.kind !== "text-overlap" && c.kind !== "conflict") || !was || PLACE.includes(c.field)) continue;
    const [r0, ra, rb, ...anc] = sides.map((m) => (m.has(c.key) ? lines([m.get(c.key)!]) : ""));
    const value = JSON.parse(mergeDbStrings({ ...SCHEMA, base: r0, a: ra, b: rb, ancestors: anc.length ? anc : undefined }))[c.field];
    if (value !== undefined) out.set(c.key, { ...was, [c.field]: value });
  }
  return [...out.values()];
}
/** …of two edits that rule refuses (one side gave the board pages, or took them away): what a history shows where two tabs did
 *  that. Every record is in reach, on a page of its own if need be. */
function anyhow(base: Doc, a: Doc, b: Doc, ancestors?: Doc[]): Rec[] {
  const got = records(loose(base, a, b, ancestors)), doc = got.find((r) => r.type === "doc");
  if (!doc) return got;
  if (got.some((r) => r.page !== "")) doc.paged = true;
  const r = boardMerge3([...records(base).filter((x) => x.type !== "doc"), doc], got, got, o);
  return "refused" in r ? got : r.records;
}
export const boardCodec: Codec = {
  ...plain,
  merge3: (base, a, b, ancestors) => plain.fromString(lines(merged(records(base), records(a), records(b), (ancestors ?? []).map(records)) ?? anyhow(base, a, b, ancestors))),
  refuses: (base, a, b) => "refused" in boardMerge3(records(base), records(a), records(b), o),
};
