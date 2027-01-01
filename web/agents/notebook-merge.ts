// A notebook's file changed by another tab or program (or by this page itself, a moment before it was loaded again)
// while something here isn't saved: the two put together where that is plain, as text; null: the person has to choose.
//   - A cell is one side's whole, its code with what a run of it left (outputs, count, time): the side that changed it.
//     Changed or removed on one side and changed on the other, by hand or by a run: asked, but for the same change on both.
//     (`texts`: edited on both sides, its text put together by its lines, without results: neither side ran that)
//   - Each side has results of cells the other didn't run: asked. They are of two interpreters. (`runs`: each kept with its
//     cell, as for a notebook shown again from its file, where no result is of the interpreter there. One cell run on both
//     sides, its code the same: `mine`, the one that is sent later; the other stays in the file's earlier versions. And a
//     notebook that has none of its cells any more on one side is another notebook: asked.)
//     A run can leave the output and the count as they were (`x = 2` prints nothing, and a reactive notebook's counts are
//     its cells' places), so the file says which code was run: a cell edited and not run since has no time (notebook.js timeOf).
//   - …but not if what's in the file is known to be this page's own save from before it was loaded again (`own`): its runs
//     were of the same interpreter, and earlier than this page's.
//   - Cells moved on one side: its order. Moved on both, or moved on one and added on the other: asked.
// What it doesn't know as a run's or as Sagebrush's mark is an edit, so at worst it asks once too often.
// Pure: no page, no store.
type Cell = { id: string; outputs?: any[]; n?: unknown; ms?: unknown; metadata?: unknown; [k: string]: unknown };
/** What the notebook component's module gives (web/notebook/ipynb.js). */
export type NotebookText = { fromFile(name: string, text: string): any; toIpynb(doc: any): string };

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b); // (no such field isn't one that is null)
const markOf = (c: Cell) => (isObj(c.metadata) && isObj(c.metadata.sagebrush) ? c.metadata.sagebrush : {});

/** The cell as its person has it: without what a run left, nor Sagebrush's marks (`hostOutputs`, put on every cell as a
 *  place's notebook is opened, says nothing of a run). */
function words(c: Cell): string {
  const { outputs: _o, n: _n, ms: _t, metadata, ...rest } = c;
  const { ms: _m, hostOutputs: _h, failed: _f, ...sagebrush } = markOf(c);
  const md: Record<string, unknown> = isObj(metadata) ? { ...metadata } : {};
  if (isObj(md.sagebrush)) { if (Object.keys(sagebrush).length) md.sagebrush = sagebrush; else delete md.sagebrush; }
  return JSON.stringify([Object.entries(rest).sort(([a], [b]) => (a < b ? -1 : 1)), md]);
}
const wrote = (c?: Cell) => JSON.stringify([c?.outputs ?? [], !!c && markOf(c).failed === true]), count = (c?: Cell) => String(c?.n ?? "");
/** What a run left, for telling two results apart: neither its number nor the order of an object's fields makes another. ""
 *  where there's none (one that failed without a word is one). */
const result = (c: Cell): string => !c.outputs?.length && markOf(c).failed !== true ? "" : JSON.stringify([(c.outputs ?? []).map((o: unknown) => {
  if (!isObj(o) || o.output_type !== "execute_result") return o;
  const { execution_count: _n, ...rest } = o;
  return rest;
}), markOf(c).failed === true], (_k, v) => (isObj(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v));

/** One of the three texts: its cells, in their order; `ended`: those known to have been run. */
type Side = { head: unknown; ids: string[]; by: Map<string, Cell>; place: Map<string, string>; ended?: ReadonlySet<string> };
/** Whether cell `id` was run in `x` since `b`: another output; another count, but for one that is only the cell's place
 *  (a reactive notebook numbers its cells so, run or not); another time; or other code with a time (another
 *  program that edits a cell leaves the time there: taken for a run, as it may be one). `runs`: a count is the cell's
 *  place only where it was that before too, or where there was none: a notebook only opened is numbered so. A run that
 *  leaves nothing else looks the same; edited on the other side, the number beside the old code is all that goes). */
function ran(b: Side, x: Side, id: string, runs = false): boolean {
  const c = x.by.get(id), was = b.by.get(id);
  if (!c) return false;
  return wrote(c) !== wrote(was) || (count(c) !== count(was) && count(c) !== x.place.get(id)) || (runs && count(c) !== count(was) && count(was) !== "" && count(was) !== b.place.get(id)) || (c.ms != null && (c.ms !== was?.ms || c.code !== was?.code)) || !!x.ended?.has(id);
}
const ASK = Symbol("the person chooses");
/** How a cell's text edited on both sides is put together, or null; `own`: a cell's metadata without what was
 *  noted of its text's line ends (nbformat.js) and of a run that failed; and `cells`, the ids of those that were. */
export type Texts = { merge(base: string, mine: string, theirs: string): string | null; own(metadata: unknown): unknown; cells: string[] };
/** The cell `was`, its text edited on both sides, as one: with no result. Whatever else of it changed on both: asked. */
function joined(was: Cell, mine: Cell, there: Cell, texts: Texts): Cell | typeof ASK {
  const [b, m, t] = [was, mine, there].map((c) => c.code), rest = (c: Cell) => words({ ...c, code: "", metadata: texts.own(c.metadata) });
  if (typeof b !== "string" || typeof m !== "string" || typeof t !== "string" || m === b || t === b || m === t) return ASK;
  const from = rest(there) === rest(was) || rest(there) === rest(mine) ? mine : rest(mine) === rest(was) ? there : null;
  const code = from && texts.merge(b, m, t);
  if (!from || code === null) return ASK;
  texts.cells.push(was.id);
  const { ms: _t, metadata, ...cell } = from, own = texts.own(metadata);
  return { ...cell, code, outputs: [], n: null, ...(isObj(own) && Object.keys(own).length ? { metadata: own } : {}) };
}
/** Cell `id` as both sides leave it (undefined: gone). */
function one(b: Side, m: Side, t: Side, id: string, own: boolean, runs: boolean, texts?: Texts): Cell | undefined | typeof ASK {
  const [was, mine, there] = [b, m, t].map((x) => x.by.get(id)), ranHere = ran(b, m, id, runs), ranThere = ran(b, t, id, runs);
  const edited = (c?: Cell) => (c && was ? words(c) !== words(was) : c !== was);
  const here = ranHere || edited(mine), elsewhere = ranThere || edited(there);
  if (!here && !elsewhere) return count(mine) === count(was) ? there : mine;
  if (!here) return there;
  if (!elsewhere) return mine;
  if (!mine && !there) return undefined;
  if (texts && was && mine && there && words(mine) !== words(there)) return joined(was, mine, there, texts);
  if (!mine || !there || words(mine) !== words(there)) return ASK;
  // (the same code on both)
  if (!ranThere || (ranHere && wrote(mine) === wrote(there) && count(mine) === count(there))) return mine;
  return !ranHere ? there : own || runs ? mine : ASK;
}
/** The notebook's own fields: each the side's that changed it, as deep as they are objects. The seed of its random
 *  numbers, which each page makes at its first run, is the file's (`runs`: one of the two, the same whichever side is
 *  `mine`, as is all of this). */
function fields(b: unknown, m: unknown, t: unknown, runs: boolean, at = ""): unknown {
  if (same(m, t) || same(t, b)) return m;
  if (same(m, b)) return t;
  if (at === "/metadata/sagebrush/seed") return runs && JSON.stringify(m ?? null) < JSON.stringify(t ?? null) ? m : t;
  if (!isObj(m) || !isObj(t)) return ASK;
  const out: Record<string, unknown> = {};
  for (const k of new Set([...Object.keys(isObj(b) ? b : {}), ...[...Object.keys(t), ...Object.keys(m)].sort()])) {
    const of = (x: unknown) => (isObj(x) && Object.hasOwn(x, k) ? x[k] : undefined), v = fields(of(b), of(m), of(t), runs, `${at}/${k}`);
    if (v === ASK) return ASK;
    if (v !== undefined) Object.defineProperty(out, k, { value: v, writable: true, enumerable: true, configurable: true });
  }
  return out;
}

/** The cell without what Jupyter and Colab note of a run in its metadata: when it was, and which output is its. */
const untimed = (c: Cell): Cell => {
  if (!isObj(c.metadata)) return c;
  const { execution: _e, ExecuteTime: _t, executionInfo: _i, outputId: _o, ...metadata } = c.metadata;
  return { ...c, metadata };
};
/** Two of a notebook that are the same but for their runs, as one, though what they were made from isn't known: each cell
 *  with the results of the side that has any, of two the same the one with the higher number. null: not the same cells, in their order, or one that has other results on
 *  each side: which are the newer isn't known. */
export function joinRuns(mod: NotebookText, name: string, mine: string, theirs: string): string | null {
  try {
    const [m, t] = [mine, theirs].map((text) => mod.fromFile(name, text) as { cells: Cell[] }), { cells: a, ...M } = m, { cells: b, ...T } = t;
    const head = fields({}, M, T, true);
    if (head === ASK || a.length !== b.length || a.some((c, i) => !c.id || c.id !== b[i].id || words(untimed(c)) !== words(untimed(b[i])) || (result(c) && result(b[i]) && result(c) !== result(b[i])))) return null;
    return mod.toIpynb({ ...(head as object), cells: a.map((c, i) => (result(c) === result(b[i]) ? Number(b[i].n ?? 0) > Number(c.n ?? 0) : !result(c)) ? b[i] : c) });
  } catch { return null; }
}

/** Whether the notebook `mine` is `was` without its results: the same but for what runs left, and none has left anything in
 *  `mine`. */
export function withoutRuns(mod: NotebookText, name: string, mine: string, was: string): boolean {
  try {
    const [m, w] = [mine, was].map((text) => mod.fromFile(name, text) as { cells: Cell[] }), { cells: a, ...M } = m, { cells: b, ...W } = w;
    return same(M, W) && a.length === b.length && a.every((c, i) => !!c.id && c.id === b[i].id && words(c) === words(b[i]) && !c.outputs?.length && markOf(c).failed !== true);
  } catch { return false; }
}

/** `ended`: with `own`, the cells whose runs ended on this page: later than the save that came, whatever they wrote. */
export function mergeNotebookText(mod: NotebookText, name: string, base: string, mine: string, theirs: string, own = false, ended?: ReadonlySet<string>, runs = false, texts?: Texts): string | null {
  try {
    // (cells are told apart by their ids: with one missing, or there twice, which is which isn't known)
    for (const text of [base, mine, theirs]) {
      const cells: unknown = JSON.parse(text)?.cells, ids = Array.isArray(cells) ? cells.map((c) => c?.id) : [undefined];
      if (ids.some((id) => typeof id !== "string" || !id) || new Set(ids).size < ids.length) return null;
    }
    const [B, M, T] = [base, mine, theirs].map((text): Side => {
      const { cells, ...head } = mod.fromFile(name, text) as { cells: Cell[] };
      return { head, ids: cells.map((c) => c.id), by: new Map(cells.map((c) => [c.id, c])), place: new Map(cells.filter((c) => (c.type ?? "code") === "code").map((c, i) => [c.id, String(i + 1)])) };
    });
    if (own) M.ended = ended;
    const head = fields(B.head, M.head, T.head, runs);
    if (head === ASK) return null;
    if (runs && B.ids.length && [M, T].some((x) => !B.ids.some((id) => x.by.has(id)))) return null;
    const cells = new Map<string, Cell>();
    let ranHere = false, ranThere = false;
    for (const id of new Set([...B.ids, ...M.ids, ...T.ids])) {
      const c = one(B, M, T, id, own, runs, texts), here = ran(B, M, id, runs), there = ran(B, T, id, runs);
      if (c === ASK) return null;
      if (!c) continue;
      cells.set(id, c);
      if (here && !there) ranHere = true;
      if (there && !here) ranThere = true;
    }
    if (ranHere && ranThere && !own && !runs) return null;
    // (the order: of the cells all three have; then the other side's new ones, each after the one it follows there)
    const order = (x: Side) => x.ids.filter((id) => cells.has(id) && [B, M, T].every((y) => y.by.has(id))).join("\n");
    const movedHere = order(M) !== order(B), movedThere = order(T) !== order(B);
    if (movedHere && movedThere && order(M) !== order(T)) return null;
    const [first, other] = movedThere && !movedHere ? [T, M] : [M, T];
    const more = other.ids.filter((id) => cells.has(id) && !first.by.has(id));
    if (more.length && movedHere !== movedThere) return null;
    const ids = first.ids.filter((id) => cells.has(id));
    for (const id of more) ids.splice(ids.indexOf(other.ids.slice(0, other.ids.indexOf(id)).findLast((x) => cells.has(x)) ?? "") + 1, 0, id);
    return mod.toIpynb({ ...(head as object), cells: ids.map((id) => cells.get(id)!) });
  } catch { return null; }
}
