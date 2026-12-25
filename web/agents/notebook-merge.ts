// A notebook's file changed by another tab or program (or by this page itself, a moment before it was loaded again)
// while something here isn't saved: the two merged by cell, as text, or null where the person has to choose. By
// web/workspace/review/merge3.ts's rules for what the cells say; and what a cell's run left (its outputs, count, time,
// and Sagebrush's marks of them) is no edit: the side that ran the cell since has it, and where both did, this page.
// Pure: no page, no store.
import { type Cell, mergeNotebooks, type Notebook } from "../workspace/review/merge3";

type Doc = Notebook & { metadata?: unknown };
/** What the notebook component's module gives (web/notebook/ipynb.js). */
export type NotebookText = { fromFile(name: string, text: string): any; toIpynb(doc: any): string };

const RUN = ["outputs", "n", "ms"], MARKS = ["ms", "hostOutputs", "failed"];
const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** The cell as its person has it: without Sagebrush's marks of its run, nor what is empty without them. */
function said(c: Cell): Cell {
  const { metadata, ...rest } = c;
  if (!isObj(metadata)) return rest as Cell;
  const { sagebrush, ...md } = metadata;
  if (isObj(sagebrush)) {
    const sb = Object.fromEntries(Object.entries(sagebrush).filter(([k]) => !MARKS.includes(k)));
    if (Object.keys(sb).length) md.sagebrush = sb;
  } else if (sagebrush !== undefined) md.sagebrush = sagebrush;
  return (Object.keys(md).length ? { ...rest, metadata: md } : rest) as Cell;
}
const ran = (c: Cell) => { const sb = isObj(c.metadata) && isObj(c.metadata.sagebrush) ? c.metadata.sagebrush : {}; return [...RUN.map((k) => c[k] ?? null), ...MARKS.map((k) => sb[k] ?? null)]; };
const words = (c: Cell) => JSON.stringify(Object.entries(said(c)).filter(([k]) => !RUN.includes(k)).sort(([a], [b]) => (a < b ? -1 : 1)));

const CLASH = Symbol("both changed it");
/** The notebook's own fields, by the same rule, as deep as they are objects. The seed of its random numbers, which each
 *  page makes at its first run, is the file's. */
function fields(b: unknown, m: unknown, t: unknown, key = ""): unknown {
  if (same(m, t) || same(t, b)) return m;
  if (same(m, b)) return t;
  if (key === "seed") return t;
  if (!isObj(m) || !isObj(t)) return CLASH;
  const out: Record<string, unknown> = {};
  for (const k of new Set([...Object.keys(t), ...Object.keys(m)])) {
    const at = (x: unknown) => (isObj(x) && Object.hasOwn(x, k) ? x[k] : undefined), v = fields(at(b), at(m), at(t), k);
    if (v === CLASH) return CLASH;
    if (v !== undefined) Object.defineProperty(out, k, { value: v, writable: true, enumerable: true, configurable: true });
  }
  return out;
}

export function mergeNotebookText(mod: NotebookText, name: string, base: string, mine: string, theirs: string): string | null {
  try {
    // (cells are told apart by their ids: with one missing, or there twice, which is which isn't known)
    for (const text of [base, mine, theirs]) {
      const cells: unknown = JSON.parse(text)?.cells, ids = Array.isArray(cells) ? cells.map((c) => c?.id) : [undefined];
      if (ids.some((id) => typeof id !== "string" || !id) || new Set(ids).size < ids.length) return null;
    }
    const [B, M, T] = [base, mine, theirs].map((t) => mod.fromFile(name, t) as Doc), whole = new Map<Cell, Cell>();
    const metadata = fields(B.metadata, M.metadata, T.metadata);
    if (metadata === CLASH) return null;
    const plain = ({ metadata: _m, ...d }: Doc): Notebook => ({ ...d, cells: d.cells.map((c) => { const s = said(c); whole.set(s, c); return s; }) } as Notebook);
    const r = mergeNotebooks(plain(B), plain(M), plain(T));
    if (r.conflicts.length) return null;
    const by = (d: Doc) => new Map(d.cells.map((c) => [c.id, c])), b = by(B), t = by(T);
    const cells = r.merged.cells.map((s) => {
      const c = whole.get(s)!, was = b.get(c.id), there = t.get(c.id);
      return was && there && words(c) === words(there) && same(ran(c), ran(was)) ? there : c;
    });
    return mod.toIpynb({ ...r.merged, cells, ...(metadata === undefined ? {} : { metadata }) });
  } catch { return null; }
}
