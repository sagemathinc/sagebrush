// The worker reply after rendering: pieces and the agent report share one source of truth.
// Pure: exercised without a Worker or DOM by test-latex-tools-unit.mjs.
import { split, tooLargeProblem, type Split } from "./split";
import { applyChanges, asWords, changes } from "./diff";
import { itemKey } from "./engine/sagetex.mjs";

/** What the page has: the last reply it was given (worker.ts), its revision, its chunks, and what was said of each as it was
 *  cut in pieces (not the pieces: of a long document they are as much again as all of it). */
export type Sent = { rev: number; chunks: string[]; splits: Pick<Split, "told">[] };

/** The reply for the render `r`. `items`: every piece in order, with its chunk's number and its UTF-8 size. Or, for a page that
 *  keeps what it was given (`last`; null: nothing yet), `diff`: what is new since then, `base` the revision it changes, and
 *  `sent` for the next one. A chunk not changed isn't cut in pieces again. */
export function previewResult(r: any, text: string, last?: Sent | null, rev = 0) {
  const chunks = r.chunks as string[], cs = changes(last?.chunks ?? [], chunks);
  const splits = applyChanges((last?.splits ?? []) as Split[], cs.map((c) => ({ from: c.from, drop: c.drop, add: chunks.slice(c.at, c.at + c.n) })), split);
  // (a chunk shown as a placeholder: latex_check's warning at its place, check.ts)
  const tooLarge: { kind: string; name: string; at: number }[] = [];
  splits.forEach((s, g) => { for (const [why, size] of s.told) tooLarge.push(tooLargeProblem(why, size, r.chunkPos?.[g])); });
  return { ok: true, groups: chunks.length, pos: r.chunkPos || [], imageRefs: r.imageRefs || [], inputRefs: r.inputRefs || [], stats: r.stats,
    ...(last === undefined ? { items: splits.flatMap((s, g) => s.ps.map((h, j) => ({ g, h, b: s.bs[j] }))) }
      : { base: last?.rev ?? null, diff: cs.map((c) => ({ from: c.from, drop: c.drop, add: splits.slice(c.at, c.at + c.n).map((s, k): Fresh => ({ ps: s.ps, bs: s.bs, ...asWords(chunks[c.at + k]) })) })), sent: { rev, chunks, splits: splits.map(({ told }) => ({ told })) } as Sent }),
    // (the document's page: paper and margins in mm, text width and font size in pt, engine/page.mjs; null for beamer)
    page: r.page ?? null,
    // (what latex_check reports, check.ts: small, the problems bounded by the renderer)
    check: { outcome: String(r.stats.outcome), beamer: !!r.beamer, problems: (r.problems || []).concat(tooLarge), frames: r.frames || [], sage: (r.sageItems || []).map((it: any, k: number) => ({ mode: String(it.mode), err: it.err ?? null, at: typeof it.at === "number" ? it.at : -1, ...(r.sageStates?.[k] ? { s: r.sageStates[k].s, msg: r.sageStates[k].msg } : {}),
      // (and what the editor's Run needs, run-core.mjs: the item's key, its code, a refused one's name; the code
      //  is the document's own, so all of it is at most the text sent)
      key: itemKey(it), ...(typeof it.code === "string" && !it.err ? { code: it.code } : {}), ...(it.name ? { name: String(it.name) } : {}) })) } };
}
/** A chunk as the page is given it: its pieces and their sizes, its words and about how high it is (diff.ts asWords). */
export type Fresh = { ps: (string | Uint8Array)[]; bs: number[]; t: string; px: number };
/** A reply's pieces as UTF-8, for the message to the page, which keeps them all and reads one as it draws it: a formula's
 *  characters make a string of its piece twice as large. What is handed over with the message is given back. */
export function packed(diff: { add: Fresh[] }[]): ArrayBuffer[] {
  const enc = new TextEncoder(), over: ArrayBuffer[] = [];
  for (const d of diff) for (const f of d.add) f.ps = f.ps.map((p) => { const b = typeof p === "string" ? enc.encode(p) : p; over.push(b.buffer as ArrayBuffer); return b; });
  return over;
}
