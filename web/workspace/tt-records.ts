// A document as records (a notebook's cells, a whiteboard's notes), and two edits of it merged record by record. It is how
// every history of these logs is merged, that of two tabs too, whatever rule the document's own codec has (`byLines`).
//
// A text both sides changed is merged by its lines where the changes are apart (tt-lines.ts). Where they aren't, both texts are
// there, one below the other, each as it was written. Never by patchflow's merge of texts, which today's notebooks use: it can
// write inside a line what neither side did. (Two files are merged only where no text has to be there twice: mergeEdits.)
// Pure code.
import type { DocCodec, Document as Doc } from "patchflow";
import { canon } from "./tt-logs";
import { mergeLines } from "./tt-lines";

/** A kind of document: patchflow's codec, with its rule for merging (`merge3`; without one nothing is merged). `lines`: that
 *  rule is by lines already (tt-board.ts). `refuses`: whether it can't merge these two edits of `base`. */
export type Codec = DocCodec & { lines?: true; refuses?(base: Doc, a: Doc, b: Doc): boolean };
export type Rec = Record<string, any>;

/** What names a record, in a notebook (type, id) and in a board (type, page, id). */
export const KEYS = ["type", "page", "id"];
export const recordsOf = (codec: DocCodec, d: Doc): Rec[] => codec.toString(d).split("\n").filter((l) => l !== "").map((l) => JSON.parse(l));
export const docOf = (records: Iterable<Rec>, codec: DocCodec): Doc => codec.fromString([...records].map((r) => JSON.stringify(r)).join("\n"));
export const byKey = (rs: Rec[]) => new Map(rs.map((r) => [canon(KEYS.map((k) => r[k] ?? null)), r]));
/** The fields that are text, as the document's kind says; none if it doesn't. */
export const textsOf = (d: Doc) => (d as { stringCols?: ReadonlySet<string> }).stringCols;

const isMap = (x: unknown): x is Rec => !!x && typeof x === "object" && !Array.isArray(x);
export const same = (x: unknown, y: unknown) => (x === undefined || y === undefined ? x === y : canon(x) === canon(y));
const below = (a: string, b: string) => a + (a === "" || a.endsWith("\n") ? "" : "\n") + b;
/** One field of both sides: the change of the side that made one. Both did: a text as above, a map key by key, a value over
 *  none, and else the later side's, `b`. */
function field(was: unknown, a: unknown, b: unknown, text: boolean): unknown {
  if (same(a, b) || same(was, b)) return a;
  if (same(was, a)) return b;
  if (a === undefined || b === undefined) return a ?? b;
  if (text && typeof a === "string" && typeof b === "string") return mergeLines(typeof was === "string" ? was : "", a, b) ?? (a < b ? below(a, b) : below(b, a));
  return isMap(a) && isMap(b) ? fields(isMap(was) ? was : {}, a, b) : b;
}
/** The fields of a record both sides have. `texts`: those that are text; `but`: those that stay as they are in `to`. */
export function fields(was: Rec, a: Rec, b: Rec, texts: ReadonlySet<string> = new Set(), but: readonly string[] = [], to: Rec = {}): Rec {
  const out = new Map(Object.entries(to));
  for (const f of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (but.includes(f)) continue;
    // (own fields: one named "constructor" isn't there because every object has one)
    const [w, x, y] = [was, a, b].map((r) => (Object.hasOwn(r, f) ? r[f] : undefined)), v = field(w, x, y, texts.has(f));
    if (v === undefined) out.delete(f); else out.set(f, v);
  }
  return Object.fromEntries(out);
}

const done = new WeakMap<DocCodec, Codec>();
/** The codec these logs use for a document of `codec`'s kind: the same, but its records are merged as said above. One deleted on
 *  one side and changed on the other stays deleted, unless its text was changed. */
export function byLines(codec: Codec): Codec {
  if (!codec.merge3 || codec.lines) return codec;
  let c = done.get(codec);
  if (!c) done.set(codec, (c = { ...codec, lines: true, merge3(base, a, b) {
    const texts = textsOf(base) ?? new Set<string>(), [B, A, C] = [base, a, b].map((d) => byKey(recordsOf(codec, d))), out: Rec[] = [];
    for (const k of new Set([...B.keys(), ...A.keys(), ...C.keys()])) {
      const was = B.get(k), x = A.get(k), y = C.get(k), one = x ?? y;
      if (x && y) out.push(fields(was ?? {}, x, y, texts));
      else if (one && (!was || [...texts].some((f) => !same(was[f], one[f])))) out.push(one);
    }
    return docOf(out, codec);
  } }));
  return c!;
}
