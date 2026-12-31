// The reactive notebook's dependency graph (design/reactive-notebook.md):
// which cells read what others define, the errors that make the graph
// ill-defined, and the order in which cells run.
//
// The semantics are marimo's (marimo/_runtime/dataflow and
// marimo/_lint/validate_graph.py, Apache-2.0, see NOTICE.md), checked
// against marimo itself by test/notebook-graph.test.ts:
//
//   - B is a child of A when B references a name A defines;
//   - a cell that deletes a name (`del x`) runs after every other cell that
//     references it;
//   - a name defined by several cells is a MultipleDefinitionError on each;
//   - the cells on a cycle get a CycleError;
//   - cells run in topological order, ties going to the page order.
//
// Differences, each deliberate:
//
//   - #1477's relaxation (unless `strict`): several cells may define a name
//     that no cell reads.  Such a name has no edges, so the graph is exact.
//     Once a cell reads it, the definers and the readers have the error (the
//     scheduler shows it only on the cells just run: no action at a distance).
//   - Mutation tracking (unless `strict`): a cell visibly mutating another
//     cell's object (src/dataflow.ts `mutations`) is its updater, run after
//     the definer and other updaters above it, and before the readers.
//   - The same import (`import numpy as np`) in several cells is not a
//     multiple definition: it defines the same thing.
//   - A name set only on some ways through a cell and read there (its analysis's
//     maybeReads): the cell runs after the nearest cell above that defines it.
//   - Files (setFiles): a cell that wrote a file in its last run runs before
//     the cells that read it.
//   - Output names (setShown): a cell reading `_`, `__` or `___` runs after
//     the 1st, 2nd or 3rd nearest cell above it (page order) that showed a
//     value in its last run: the value the name has in a reactive notebook.
//     And, in order() only (no edge: nothing cancelled or brought in by it),
//     after the cells above it in the same run not run yet (markRan) that may
//     show one (their analysis's mayShow): the first run of a notebook.
//   - A cycle error goes to every cell in a strongly connected component:
//     every cell on a cycle.  marimo records, for each edge added, one path
//     closing a cycle, and so misses some cells (in 70 of the oracle's 3,198
//     notebooks; never a whole cycle).
// (Analysis is given, or done by `options.analyze`, e.g. src/dataflow.ts's
// analyzeCell: the page asks a worker, so that this module stays small.)
import type { CellAnalysis } from "./dataflow";

export type CellError =
  | { kind: "syntax"; message: string }
  // (the analyzer failed: not the code's fault; analyzed again on the next run)
  | { kind: "analyzer"; message: string }
  | { kind: "import-star"; message: string }
  // (reading: the cell reads a name several cells define, under #1477's relaxation)
  | { kind: "multiple-definition"; name: string; cells: string[]; reading?: true }
  | { kind: "cycle"; cells: string[] };

interface Node {
  id: string;
  code: string;
  // undefined when the cell could not be analyzed (its error says why)
  analysis?: AnalysisView;
  error?: CellError;
}

export interface GraphOptions {
  /** marimo's one-definition rule exactly, without #1477's relaxation */
  strict?: boolean;
  /** analyzes a cell given without its analysis (it throws ImportStarError or a syntax error) */
  analyze?: (code: string, id: string) => CellAnalysis;
}

/** A cell: its analysis (or the error analyzing it), or just its code for `analyze`. */
export interface GraphCell {
  id: string;
  code: string;
  analysis?: CellAnalysis | AnalysisView;
  error?: CellError;
}

/**
 * A read-only view of a set: it can be read and iterated, and has no
 * mutator (calling one is a TypeError).  What it shows is private to it.
 */
export class SetView<T> {
  readonly #s: Set<T>;
  constructor(items: Iterable<T> = []) {
    this.#s = new Set(items);
    Object.freeze(this);
  }
  get size(): number {
    return this.#s.size;
  }
  has(x: T): boolean {
    return this.#s.has(x);
  }
  keys() {
    return this.#s.keys();
  }
  values() {
    return this.#s.values();
  }
  entries() {
    return this.#s.entries();
  }
  forEach(f: (value: T, key: T, set: SetView<T>) => void, thisArg?: unknown): void {
    for (const x of this.#s) f.call(thisArg, x, x, this);
  }
  [Symbol.iterator]() {
    return this.#s.values();
  }
}

/** A read-only view of a map, as SetView is of a set (its values are frozen by whoever makes it). */
export class MapView<K, V> {
  readonly #m: Map<K, V>;
  /** `live`: instead of a copy of `entries`, a map its owner holds privately and never writes (it replaces it) */
  constructor(entries: Iterable<readonly [K, V]> = [], live?: Map<K, V>) {
    this.#m = live ?? new Map(entries);
    Object.freeze(this);
  }
  get size(): number {
    return this.#m.size;
  }
  has(k: K): boolean {
    return this.#m.has(k);
  }
  get(k: K): V | undefined {
    return this.#m.get(k);
  }
  keys() {
    return this.#m.keys();
  }
  values() {
    return this.#m.values();
  }
  entries() {
    return this.#m.entries();
  }
  forEach(f: (value: V, key: K, map: MapView<K, V>) => void, thisArg?: unknown): void {
    for (const [k, v] of this.#m) f.call(thisArg, v, k, this);
  }
  [Symbol.iterator]() {
    return this.#m.entries();
  }
}

/** A cell's analysis, read-only: its sets and maps are views, and the object is frozen. */
export interface AnalysisView {
  readonly defs: SetView<string>;
  readonly refs: SetView<string>;
  readonly deleted: SetView<string>;
  readonly mutations?: SetView<string>;
  readonly imports?: MapView<string, string>;
  readonly unbinds?: SetView<string>;
  readonly outputs?: SetView<string>;
  readonly mayShow?: boolean;
  readonly injects?: SetView<string>;
  readonly injectedBy?: MapView<string, string>;
  readonly lateReads?: SetView<string>;
  readonly maybeReads?: SetView<string>;
  readonly opaque?: boolean;
  readonly ordered?: { readonly defs: SetView<string>; readonly refs: SetView<string>; readonly deleted: SetView<string>; readonly fnRefs: SetView<string>; readonly mutates: SetView<string> };
  readonly opaqueKind?: "session" | "dispatch" | "unknown";
  readonly rLiteral?: boolean;
}
const analysisViews = new WeakSet<object>();
/** A private, read-only copy of an analysis (one already made is itself). */
export function analysisView(a: CellAnalysis | AnalysisView): AnalysisView {
  if (analysisViews.has(a)) return a as AnalysisView;
  const v: AnalysisView = Object.freeze({
    defs: new SetView(a.defs),
    refs: new SetView(a.refs),
    deleted: new SetView(a.deleted),
    ...(a.mutations ? { mutations: new SetView(a.mutations) } : {}),
    ...(a.imports ? { imports: new MapView<string, string>(a.imports) } : {}),
    ...(a.unbinds ? { unbinds: new SetView(a.unbinds) } : {}),
    ...(a.outputs ? { outputs: new SetView(a.outputs) } : {}),
    ...(a.mayShow !== undefined ? { mayShow: a.mayShow } : {}),
    ...(a.injects ? { injects: new SetView(a.injects) } : {}),
    ...(a.injectedBy ? { injectedBy: new MapView<string, string>(a.injectedBy) } : {}),
    ...(a.lateReads ? { lateReads: new SetView(a.lateReads) } : {}),
    ...(a.maybeReads ? { maybeReads: new SetView(a.maybeReads) } : {}),
    ...(a.opaque ? { opaque: true } : {}),
    ...(a.ordered ? { ordered: Object.freeze({ defs: new SetView(a.ordered.defs), refs: new SetView(a.ordered.refs), deleted: new SetView(a.ordered.deleted), fnRefs: new SetView(a.ordered.fnRefs), mutates: new SetView(a.ordered.mutates) }) } : {}),
    ...(a.opaqueKind ? { opaqueKind: a.opaqueKind } : {}),
    ...(a.rLiteral ? { rLiteral: true } : {}),
  });
  analysisViews.add(v);
  return v;
}
/** An error, copied and frozen (with its list of cells). */
export const frozenError = (e: CellError): CellError => Object.freeze("cells" in e ? { ...e, cells: Object.freeze([...e.cells]) as string[] } : { ...e });
// Lists by key, each frozen, in a view.
const listsView = (m: Map<string, string[]>) => new MapView<string, string[]>([...m].map(([k, l]) => [k, Object.freeze(l) as string[]] as const));

// (no parents, or no children)
const NONE = new SetView<string>();
// Whether `to` is `from` or below it, over build()'s edges.
function reaches(childrenOf: Map<string, Set<string>>, from: string, to: string): boolean {
  const seen = new Set([from]);
  const queue = [from];
  while (queue.length) {
    const id = queue.shift()!;
    if (id === to) return true;
    for (const c of childrenOf.get(id) ?? []) if (!seen.has(c)) {
      seen.add(c);
      queue.push(c);
    }
  }
  return false;
}

export class NotebookGraph {
  private nodes = new Map<string, Node>();
  // (each is replaced, never written, and only in build(): the views have no mutators, their lists are frozen)
  private parentsOf = new Map<string, SetView<string>>();
  private childrenOf = new Map<string, SetView<string>>();
  // (an opaque cell's invalidation edges: the cells below it it makes rerun or stale, not ones that depend on it)
  private invalidatesOf = new Map<string, SetView<string>>();
  private invalidatedByOf = new Map<string, SetView<string>>();
  private errorsOf = new MapView<string, CellError[]>();
  private definersOf = new MapView<string, string[]>();
  private updaters = new MapView<string, string[]>();
  private deleters = new MapView<string, string[]>();
  /** replaced by a new frozen object at the end of every build(): while it is the same object, so is everything in the graph */
  private versionNow: object = Object.freeze({});
  private files = new Map<string, { reads: string[]; writes: string[] }>();
  /** the cells that showed a value in their last run (setShown) */
  private shown: ReadonlySet<string> = new Set<string>();
  // (the cells that have run: order())
  private ranCells = new Set<string>();
  // each reader of an output name: the cells its names come from ("_=c0 ___=c2", one empty when there's none)
  private providers: ReadonlyMap<string, string> = new Map<string, string>();
  // (from the last build(): the cells in page order, and the places of those reading an output name)
  private order_: string[] = [];
  private buildsNow = 0;
  private readerAt: number[] = [];
  private readonly strict: boolean;
  private readonly analyze?: (code: string, id: string) => CellAnalysis;

  constructor(cells: GraphCell[] = [], options: GraphOptions = {}) {
    this.strict = !!options.strict;
    this.analyze = options.analyze;
    this.set(cells);
  }

  /** Replace the notebook's cells (in page order); unchanged code is not analyzed again. */
  set(cells: GraphCell[]): void {
    const old = this.nodes;
    this.nodes = new Map();
    for (const c of cells) {
      const prev = old.get(c.id);
      let node: Node;
      // (the graph keeps its own read-only copies: nothing the caller holds can change them)
      if (c.analysis || c.error) node = { id: c.id, code: c.code, analysis: c.analysis ? analysisView(c.analysis) : undefined, error: c.error ? frozenError(c.error) : undefined };
      else if (prev && prev.code === c.code) node = prev;
      else node = this.analyzeNode(c.id, c.code);
      this.nodes.set(c.id, node);
    }
    this.build();
  }

  private analyzeNode(id: string, code: string): Node {
    if (!this.analyze) throw new Error(`cell ${id}: no analysis`);
    try {
      return { id, code, analysis: analysisView(this.analyze(code, id)) };
    } catch (e: any) {
      const kind = e?.name === "ImportStarError" ? "import-star" : "syntax";
      return { id, code, error: { kind, message: String(e?.message ?? e) } };
    }
  }

  get ids(): string[] {
    return [...this.nodes.keys()];
  }
  /** a cell's analysis: a read-only view */
  analysis(id: string): AnalysisView | undefined {
    return this.nodes.get(id)?.analysis;
  }
  /** a cell's parents (read-only) */
  parents(id: string): SetView<string> {
    return this.parentsOf.get(id) ?? NONE;
  }
  /** a cell's children (read-only) */
  children(id: string): SetView<string> {
    return this.childrenOf.get(id) ?? NONE;
  }
  /** each cell's errors (cells without errors are absent; read-only, the lists frozen) */
  get errors(): MapView<string, CellError[]> {
    return this.errorsOf;
  }
  /** each name's defining cells, in page order (read-only) */
  get definers(): MapView<string, string[]> {
    return this.definersOf;
  }
  /** each name's updaters: the cells mutating its object, in page order (not when strict; read-only) */
  get updatersOf(): MapView<string, string[]> {
    return this.updaters;
  }
  /** each name's deleters: the cells deleting it (`del x`), in page order (read-only) */
  get deletersOf(): MapView<string, string[]> {
    return this.deleters;
  }
  /** how many times the graph has been built (each set, setFiles, and setShown that moved a reader's sources) */
  get builds(): number {
    return this.buildsNow;
  }
  /** a new frozen object whenever anything in the graph changed (every change ends in build()) */
  get version(): object {
    return this.versionNow;
  }

  // Everything is computed in local collections, then published as read-only views, and the version
  // replaced: the one place the graph changes.
  private build(): void {
    this.buildsNow++;
    const ids = this.ids;
    const parentsOf = new Map<string, Set<string>>(ids.map((id) => [id, new Set<string>()]));
    const childrenOf = new Map<string, Set<string>>(ids.map((id) => [id, new Set<string>()]));
    const errorsOf = new Map<string, CellError[]>();
    const definers = new Map<string, string[]>();
    const readers = new Map<string, string[]>();
    const deleters = new Map<string, string[]>();
    const updatersOf = new Map<string, string[]>();
    const addError = (id: string, e: CellError) => {
      const l = errorsOf.get(id);
      if (l) l.push(e);
      else errorsOf.set(id, [e]);
    };
    const push = (m: Map<string, string[]>, k: string, v: string) => {
      const l = m.get(k);
      if (l) l.push(v);
      else m.set(k, [v]);
    };
    // (ours: a cell reading a var or function a cell above it defines calls that one: the names its call would bind
    // are no definitions, and its reads of them after the call are reads, #7564)
    const ownFns = new Map<string, number>();
    if (!this.strict) ids.forEach((id, i) => {
      for (const f of ["var", "function"]) if (!ownFns.has(f) && this.nodes.get(id)!.analysis?.defs.has(f) && !this.nodes.get(id)!.analysis!.injects?.has(f)) ownFns.set(f, i);
    });
    const pageOf = new Map(ids.map((id, i) => [id, i]));
    for (const [id, node] of this.nodes) {
      if (node.error) errorsOf.set(id, [node.error]);
      const a = node.analysis;
      if (!a) continue;
      const unbound = (n: string) => {
        const f = a.injects?.has(n) ? a.injectedBy?.get(n) : undefined;
        return f !== undefined && a.refs.has(f) && ownFns.has(f) && ownFns.get(f)! < pageOf.get(id)!;
      };
      for (const n of a.defs) if (!unbound(n)) push(definers, n, id);
      for (const n of a.lateReads ?? []) if (unbound(n)) push(readers, n, id);
      // (ours: `except E as x` binds x, then deletes it: a definition, after
      // which x is gone, as in plain Python)
      if (!this.strict) for (const n of a.unbinds ?? []) if (!a.defs.has(n)) push(definers, n, id);
      for (const n of a.refs) push(readers, n, id);
      for (const n of a.deleted) push(deleters, n, id);
    }
    const edge = (p: string, c: string) => {
      if (p === c) return;
      childrenOf.get(p)!.add(c);
      parentsOf.get(c)!.add(p);
    };
    // (ours: a name only Sage's var() or function() binds in a cell (its analysis's injects) is a soft definition:
    // with at most one ordinary definition beside it, nothing conflicts, and each reader takes the name from the
    // nearest definer above it on the page, as running the cells in page order rebinds it each time (none above:
    // from the ordinary one, else from all); beside two ordinary ones, it yields to them)
    const soft = (d: string, name: string) => !!this.nodes.get(d)!.analysis?.injects?.has(name);
    const page = new Map(ids.map((id, i) => [id, i]));
    const nearest = new Set<string>(), softReads: { r: string; best?: string; bestSoft: boolean; hard: string[]; ds: string[] }[] = [];
    if (!this.strict) for (const [name, ds] of definers) {
      if (!ds.some((d) => soft(d, name))) continue;
      const hard = ds.filter((d) => !soft(d, name));
      if (hard.length > 1) definers.set(name, hard);
      else nearest.add(name);
    }
    for (const [name, ds] of definers) {
      const rs = readers.get(name);
      if (nearest.has(name)) {
        for (const r of rs ?? []) {
          let best: string | undefined;
          for (const d of ds) if (d !== r && page.get(d)! < page.get(r)! && (best === undefined || page.get(d)! > page.get(best)!)) best = d;
          const hard = ds.filter((d) => !soft(d, name) && d !== r);
          // (a var() cell's edge that would close a cycle is left out (#5466), below: it yields to the ordinary one;
          // none, and none above: run in page order, the reader takes what is there before them)
          softReads.push({ r, best, bestSoft: best !== undefined && soft(best, name), hard, ds });
        }
        continue;
      }
      // (ours: the same import in several cells defines the same thing)
      const what = ds.map((d) => this.nodes.get(d)!.analysis?.imports?.get(name));
      const sameImport = !this.strict && what[0] !== undefined && what.every((w) => w === what[0]);
      if (ds.length > 1 && (this.strict || rs) && !sameImport) {
        for (const d of ds) addError(d, { kind: "multiple-definition", name, cells: ds.filter((x) => x !== d) });
        // #1477: and on the cells reading it, which may be the ones that made it an error
        if (!this.strict) for (const r of rs ?? []) if (!ds.includes(r)) addError(r, { kind: "multiple-definition", name, cells: ds, reading: true });
      }
      for (const r of rs ?? []) for (const d of ds) edge(d, r);
    }
    // a cell deleting a name runs after the others reading it (and, ours,
    // after the cell defining it: there is nothing to delete before)
    for (const [name, xs] of deleters) for (const r of readers.get(name) ?? []) for (const x of xs) edge(r, x);
    if (!this.strict) for (const [name, xs] of deleters) for (const d of definers.get(name) ?? []) for (const x of xs) edge(d, x);
    // Mutation tracking (ours, unless strict): the cells mutating a name's
    // object (its updaters) run after its definer, in page order, and before
    // the cells reading it.
    if (!this.strict) {
      for (const [id, node] of this.nodes) for (const n of node.analysis?.mutations ?? []) if (definers.has(n)) push(updatersOf, n, id);
      for (const [name, us] of updatersOf) {
        for (let i = 0; i + 1 < us.length; i++) edge(us[i], us[i + 1]);
        for (const r of readers.get(name) ?? []) if (!us.includes(r)) for (const u of us) edge(u, r);
      }
    }
    // (a reader of a soft name: from the nearest definer above, a var() cell's only if the reader doesn't already
    // reach it, else from the ordinary one; none: from those below, each only if the reader doesn't reach it)
    for (const { r, best, bestSoft, hard, ds } of softReads) {
      if (best !== undefined && (!bestSoft || !reaches(childrenOf, r, best))) edge(best, r);
      else if (hard.length) for (const d of hard) edge(d, r);
      else for (const d of ds) if (d !== r && !reaches(childrenOf, r, d)) edge(d, r);
    }
    // (ours: a cell that sets a name only on some ways through it, then reads it, comes after the nearest cell above that
    // defines the name, and reruns with it.  Order only: no conflict, which only another reader makes, and no edge that
    // would close a cycle.  From the top of the page down, so that each search is short)
    if (!this.strict) for (const id of ids) for (const n of this.nodes.get(id)!.analysis?.maybeReads ?? []) {
      let best: string | undefined;
      for (const d of definers.get(n) ?? []) if (page.get(d)! < page.get(id)! && (best === undefined || page.get(d)! > page.get(best)!)) best = d;
      if (best !== undefined && !childrenOf.get(best)!.has(id) && !reaches(childrenOf, id, best)) edge(best, id);
    }
    // R cells (ours; src/r-names.ts), failing safe: a named cell is skipped on a rerun only when that is provably safe.
    // Which R cells count as opaque, beyond those the analysis says are:
    //   - an "unknown" cell anywhere (eval, source, load, <<- in a function ...) may read or change any name, in place,
    //     above it too: every R cell on the page (#12615's rule);
    //   - below a tainted cell, every R cell that calls anything: a tainted cell is one the analysis says is opaque (a
    //     function value anywhere in it makes it so: `function`, `\(`), and it may have installed code (a function, a
    //     method, an R6 class, a trace, an attached or shadowing binding ...) that a later cell reaches without naming it,
    //     through an operator, indexing, `$`, a base function, or autoprint's print().  Only a cell that calls nothing
    //     (each statement binds a name to a literal, `x <- 5`) stays precise below one;
    //   - read-modify-write: a cell reading a name it also binds (x <- x + a, for loops), or a name bound again below it,
    //     needs that name's previous binding: the cell that made it (the nearest definer above) counts as opaque, so it
    //     reruns whenever anything above it changes, before the reader;
    //   - a named cell changing in place (x$a <- v) a name not known to hold a plain value (one a named cell made from
    //     plain values: an environment from an opaque cell, or an alias of one, changes elsewhere too) counts as opaque.
    // (A named cell's uses: what it reads, binds and removes.)
    const an = (id: string) => this.nodes.get(id)!.analysis;
    const opaqueSet = new Set(ids.filter((id) => an(id)?.opaque));
    const rCells = ids.filter((id) => an(id)?.opaque || an(id)?.ordered);
    const usesOf = new Map<string, Set<string>>();
    const defsOf = new Map<string, Set<string>>();
    if (rCells.some((id) => an(id)!.opaqueKind === "unknown")) for (const id of rCells) opaqueSet.add(id);
    else if (rCells.length) {
      let tainted = false;
      for (const id of rCells) {
        if (tainted && !an(id)!.rLiteral) opaqueSet.add(id);
        if (an(id)!.opaque) tainted = true;
      }
      const at = new Map(rCells.map((id, k) => [id, k] as const));
      // (each name's binders (defs or removals), in page order, among the R cells)
      const binders = new Map<string, number[]>();
      rCells.forEach((id, k) => {
        const o = an(id)!.ordered;
        if (!o) return;
        for (const n of new Set([...o.defs, ...o.deleted])) (binders.get(n) ?? binders.set(n, []).get(n)!).push(k);
      });
      for (let changed = true; changed;) {
        changed = false;
        const mark = (id: string) => { if (!opaqueSet.has(id)) { opaqueSet.add(id); changed = true; } };
        // read-modify-write
        for (const id of rCells) {
          const o = an(id)!.ordered;
          if (!o) continue;
          const u = at.get(id)!;
          // (an opaque cell may change in place any name it mentions, x %<>% f, set(dt, ...): as if it rebound it)
          const rebinds = (n: string) => o.defs.has(n) || (!!an(id)!.opaque && an(id)!.opaqueKind !== "session");
          for (const n of o.refs) {
            const b = binders.get(n);
            if (!b) continue;
            if (!rebinds(n) && !b.some((k) => k > u)) continue;
            let prev = -1;
            for (const k of b) if (k < u) prev = k;
            if (prev >= 0) mark(rCells[prev]);
          }
        }
        // changes in place to a name not known to hold a plain value
        const plain = new Set<string>();
        // (plain: made by a cell the analysis reads in full, from plain values; one counted opaque only to rerun with a
        // later update still makes plain values)
        for (const id of rCells) {
          const o = an(id)!.ordered;
          if (an(id)!.opaque || !o) { for (const n of o?.defs ?? []) plain.delete(n); continue; }
          if (!opaqueSet.has(id) && [...o.mutates].some((m) => binders.has(m) && !plain.has(m))) { mark(id); for (const n of o.defs) plain.delete(n); continue; }
          const fromPlain = [...o.refs].every((m) => !binders.has(m) || plain.has(m));
          for (const n of o.deleted) plain.delete(n);
          for (const n of o.defs) if (fromPlain) plain.add(n); else plain.delete(n);
        }
      }
      for (const id of rCells) {
        if (opaqueSet.has(id)) continue;
        const o = an(id)!.ordered!;
        usesOf.set(id, new Set([...o.refs, ...o.defs, ...o.deleted]));
        defsOf.set(id, new Set(o.defs));
      }
    }
    // Opaque cells: what an opaque cell defines and reads can't be known, so when it runs every cell below it on the page
    // reruns, or goes stale; nothing below it keeps a result from before it ran.  These are invalidation edges, kept
    // apart from the dependency edges: they count for what reruns (closure), but a cell below is not waiting on the
    // opaque one, so they are not its parents for ordering, for its stale ancestors run first, or for being blocked by
    // a failure above it.  So they close no cycle.  Each opaque cell's go to the cells below it down to the next opaque
    // one, which goes on below: O(n) edges, and a cell between two gets none of its own.
    const invalidates = new Map<string, Set<string>>();
    const opaque = ids.filter((id) => opaqueSet.has(id));
    for (let k = 0; k < opaque.length; k++) {
      const end = k + 1 < opaque.length ? page.get(opaque[k + 1])! : ids.length - 1;
      const below = new Set<string>();
      for (let j = page.get(opaque[k])! + 1; j <= end; j++) below.add(ids[j]);
      invalidates.set(opaque[k], below);
    }
    // Named R cells: R binds names in one environment, in the order cells run, so a cell that defines (or removes) a
    // name invalidates the cells below that use it, down to and including the next that defines or removes it (which,
    // rerun, invalidates those below it in turn), and the next opaque cell below (which reads, and may bind, anything).
    // Edges per name between its definers: about as many as its uses.
    const ordered = ids.filter((id) => !opaqueSet.has(id) && this.nodes.get(id)!.analysis?.ordered);
    if (ordered.length) {
      const users = new Map<string, number[]>();
      for (const id of ordered) {
        const at = page.get(id)!;
        for (const name of usesOf.get(id)!) {
          const l = users.get(name) ?? [];
          if (l[l.length - 1] !== at) l.push(at);
          users.set(name, l);
        }
      }
      // (the next opaque cell below each position)
      const nextOpaque = new Array<number>(ids.length + 1).fill(-1);
      for (let j = ids.length - 1; j >= 0; j--) nextOpaque[j] = j + 1 < ids.length && opaqueSet.has(ids[j + 1]) ? j + 1 : nextOpaque[j + 1];
      for (const id of ordered) {
        const o = this.nodes.get(id)!.analysis!.ordered!;
        const at = page.get(id)!;
        const stop = nextOpaque[at] < 0 ? ids.length : nextOpaque[at];
        const below = invalidates.get(id) ?? new Set<string>();
        for (const name of new Set([...defsOf.get(id)!, ...o.deleted])) {
          const l = users.get(name)!;
          let lo = 0, hi = l.length;
          while (lo < hi) { const m = (lo + hi) >> 1; if (l[m] <= at) lo = m + 1; else hi = m; }
          for (let k = lo; k < l.length && l[k] < stop; k++) {
            below.add(ids[l[k]]);
            const u = this.nodes.get(ids[l[k]])!.analysis!.ordered!;
            if (defsOf.get(ids[l[k]])!.has(name) || u.deleted.has(name)) break;
          }
        }
        if (stop < ids.length) below.add(ids[stop]);
        if (below.size) invalidates.set(id, below);
      }
    }
    for (const scc of this.components((v) => childrenOf.get(v)!)) {
      if (scc.length > 1) for (const id of scc) addError(id, { kind: "cycle", cells: scc });
    }
    // Files (ours): a cell that wrote a file in its last run, before one that
    // read it.  Edges found by running, so never made into cycles: one that
    // would close a cycle is left out.
    const fileReaders = new Map<string, string[]>();
    for (const [id, io] of this.files) if (this.nodes.has(id)) for (const f of io.reads) push(fileReaders, f, id);
    for (const [id, io] of this.files) {
      if (!this.nodes.has(id)) continue;
      for (const f of io.writes) for (const r of fileReaders.get(f) ?? []) {
        if (r !== id && !childrenOf.get(id)!.has(r) && !reaches(childrenOf, r, id)) edge(id, r);
      }
    }
    // Output names (ours): a cell reading `_`, `__` or `___` after the 1st,
    // 2nd or 3rd nearest cell above it that showed a value in its last run.
    // Found by running too, so, as for files, one that would close a cycle is
    // left out.
    const providers = new Map<string, string>();
    const readerAt: number[] = [];
    for (let i = 0; i < ids.length; i++) {
      const outs = this.nodes.get(ids[i])!.analysis?.outputs;
      if (!outs || !outs.size) continue;
      readerAt.push(i);
      const above: string[] = [];
      for (let j = i - 1; j >= 0 && above.length < 3; j--) if (this.shown.has(ids[j])) above.push(ids[j]);
      const from: string[] = [];
      for (const [k, name] of ["_", "__", "___"].entries()) {
        if (!outs.has(name)) continue;
        const p = above[k];
        from.push(`${name}=${p ?? ""}`);
        if (p !== undefined && !childrenOf.get(p)!.has(ids[i]) && !reaches(childrenOf, ids[i], p)) edge(p, ids[i]);
      }
      providers.set(ids[i], from.join(" "));
    }
    this.providers = providers;
    this.order_ = ids;
    this.readerAt = readerAt;
    // published: read-only views, the lists frozen
    this.parentsOf = new Map(ids.map((id) => [id, new SetView(parentsOf.get(id)!)]));
    this.childrenOf = new Map(ids.map((id) => [id, new SetView(childrenOf.get(id)!)]));
    this.invalidatesOf = new Map([...invalidates].map(([id, b]) => [id, new SetView(b)]));
    const by = new Map<string, Set<string>>();
    for (const [o, below] of invalidates) for (const d of below) { if (!by.has(d)) by.set(d, new Set()); by.get(d)!.add(o); }
    this.invalidatedByOf = new Map([...by].map(([id, b]) => [id, new SetView(b)]));
    this.errorsOf = new MapView<string, CellError[]>([...errorsOf].map(([id, es]) => [id, Object.freeze(es.map(frozenError)) as CellError[]] as const));
    this.definersOf = listsView(definers);
    this.updaters = listsView(updatersOf);
    this.deleters = listsView(deleters);
    this.versionNow = Object.freeze({});
  }

  /** The files each cell read and wrote in its last run (a page's writer-to-reader edges): copied, so the caller's map can't change the graph. */
  setFiles(files: Map<string, { reads: string[]; writes: string[] }>): void {
    this.files = new Map([...files].map(([id, io]) => [id, Object.freeze({ reads: Object.freeze([...io.reads]) as string[], writes: Object.freeze([...io.writes]) as string[] })]));
    this.build();
  }
  /** The cells that showed a value in their last run (the output names' edges): copied. */
  setShown(ids: Iterable<string>): void {
    const next = new Set(ids);
    if (next.size === this.shown.size && [...next].every((id) => this.shown.has(id))) return;
    this.shown = next;
    // (the output names' edges are a function of the rest of the graph and each reader's sources: while no reader's
    // sources change, neither does the graph, and it isn't built again; a run notifies this once per cell, and a full
    // build per cell made a large notebook's run cost its size times its cells)
    const now = this.providersUnder(next);
    if (now.size === this.providers.size && [...now].every(([c, f]) => this.providers.get(c) === f)) return;
    this.build();
  }
  // Each reader's output-name sources under `shown`, exactly as build() records them.
  private providersUnder(shown: ReadonlySet<string>): Map<string, string> {
    const providers = new Map<string, string>();
    for (const i of this.readerAt) {
      const outs = this.nodes.get(this.order_[i])!.analysis!.outputs!;
      const above: string[] = [];
      for (let j = i - 1; j >= 0 && above.length < 3; j--) if (shown.has(this.order_[j])) above.push(this.order_[j]);
      const from: string[] = [];
      for (const [k, name] of ["_", "__", "___"].entries()) if (outs.has(name)) from.push(`${name}=${above[k] ?? ""}`);
      providers.set(this.order_[i], from.join(" "));
    }
    return providers;
  }
  /** The cells reading `_`, `__` or `___`, each with the cells those names come from now (compare two to find the readers whose values moved). */
  outputProviders(): ReadonlyMap<string, string> {
    return this.providers;
  }
  /** Whether a cell showed a value in its last run. */
  showed(id: string): boolean {
    return this.shown.has(id);
  }
  /** The cells that read a file in their last run. */
  readersOf(path: string): string[] {
    return this.ids.filter((id) => this.files.get(id)?.reads.includes(path));
  }

  /** the strongly connected components (Tarjan), each in page order, over `children` (build()'s edges) */
  private components(children: (id: string) => Set<string>): string[][] {
    const index = new Map<string, number>(), low = new Map<string, number>();
    const stack: string[] = [], on = new Set<string>(), out: string[][] = [];
    const page = new Map(this.ids.map((id, i) => [id, i]));
    let n = 0;
    // iterative, so that a long chain of cells cannot overflow the stack
    for (const start of this.ids) {
      if (index.has(start)) continue;
      const work: [string, Iterator<string>][] = [];
      const open = (v: string) => {
        index.set(v, n);
        low.set(v, n++);
        stack.push(v);
        on.add(v);
        work.push([v, children(v)[Symbol.iterator]()]);
      };
      open(start);
      while (work.length) {
        const [v, it] = work[work.length - 1];
        const next = it.next();
        if (!next.done) {
          const w = next.value;
          if (!index.has(w)) open(w);
          else if (on.has(w)) low.set(v, Math.min(low.get(v)!, index.get(w)!));
          continue;
        }
        work.pop();
        if (work.length) {
          const u = work[work.length - 1][0];
          low.set(u, Math.min(low.get(u)!, low.get(v)!));
        }
        if (low.get(v) === index.get(v)) {
          const scc: string[] = [];
          let w: string;
          do {
            w = stack.pop()!;
            on.delete(w);
            scc.push(w);
          } while (w !== v);
          out.push(scc.sort((x, y) => page.get(x)! - page.get(y)!));
        }
      }
    }
    return out;
  }

  /**
   * The given cells and their descendants (or ancestors).  Descendants follow an opaque cell's invalidation edges too,
   * unless `invalidation` is false (what a failure blocks: only the cells that depend on it); ancestors never do.
   */
  closure(ids: Iterable<string>, { children = true, inclusive = true, invalidation = true } = {}): Set<string> {
    const start = [...ids];
    const seen = new Set(start), out = new Set(inclusive ? start : []);
    const queue = [...start];
    while (queue.length) {
      const id = queue.shift()!;
      const next = children ? (invalidation ? [...this.children(id), ...this.invalidates(id)] : this.children(id)) : this.parents(id);
      for (const r of next) {
        if (seen.has(r)) continue;
        seen.add(r);
        out.add(r);
        queue.push(r);
      }
    }
    return out;
  }

  /** the cells an opaque cell makes rerun or stale directly (read-only; none for another cell) */
  invalidates(id: string): SetView<string> {
    return this.invalidatesOf.get(id) ?? NONE;
  }

  /** the opaque cells that make this cell rerun or stale directly (the reverse of `invalidates`) */
  invalidatedBy(id: string): SetView<string> {
    return this.invalidatedByOf.get(id) ?? NONE;
  }

  /**
   * The given cells in topological order, ties going to the page order
   * (marimo's topological_sort).  Cells on a cycle among them are left out.
   */
  order(ids: Iterable<string>): string[] {
    const set = new Set(ids);
    const page = new Map(this.ids.map((id, i) => [id, i]));
    const degree = new Map<string, number>();
    for (const id of set) degree.set(id, [...this.parents(id)].filter((p) => set.has(p)).length);
    // (an output names' reader waits, in this order only, for the cells above it here not run yet that may show a
    //  value, except its own descendants: holds counts them, holding lists the readers each holds)
    const holds = new Map<string, number>(), holding = new Map<string, string[]>();
    // (none when strict: marimo has no output names)
    const may = this.strict ? [] : [...set].filter((id) => !this.ranCells.has(id) && this.nodes.get(id)?.analysis?.mayShow).sort((a, b) => page.get(a)! - page.get(b)!);
    if (may.length) {
      for (const r of set) {
        if (!this.nodes.get(r)?.analysis?.outputs?.size) continue;
        let below: Set<string> | null = null;
        for (const h of may) {
          if (page.get(h)! >= page.get(r)!) break;
          below ??= this.closure([r]);
          if (below.has(h)) continue;
          holds.set(r, (holds.get(r) ?? 0) + 1);
          (holding.get(h) ?? holding.set(h, []).get(h)!).push(r);
        }
      }
    }
    const ready = (id: string) => degree.get(id) === 0 && !holds.get(id);
    // a binary heap on page position
    const heap: string[] = [];
    const less = (a: string, b: string) => page.get(a)! < page.get(b)!;
    const pushHeap = (x: string) => {
      heap.push(x);
      let i = heap.length - 1;
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (!less(heap[i], heap[p])) break;
        [heap[i], heap[p]] = [heap[p], heap[i]];
        i = p;
      }
    };
    const popHeap = (): string => {
      const top = heap[0], last = heap.pop()!;
      if (heap.length) {
        heap[0] = last;
        let i = 0;
        for (;;) {
          const l = 2 * i + 1, r = l + 1;
          let m = i;
          if (l < heap.length && less(heap[l], heap[m])) m = l;
          if (r < heap.length && less(heap[r], heap[m])) m = r;
          if (m === i) break;
          [heap[i], heap[m]] = [heap[m], heap[i]];
          i = m;
        }
      }
      return top;
    };
    for (const id of set) if (ready(id)) pushHeap(id);
    const out: string[] = [], placed = new Set<string>();
    for (;;) {
      while (heap.length) {
        const id = popHeap();
        out.push(id);
        placed.add(id);
        for (const c of this.children(id)) {
          if (!set.has(c)) continue;
          degree.set(c, degree.get(c)! - 1);
          if (ready(c)) pushHeap(c);
        }
        for (const r of holding.get(id) ?? []) {
          holds.set(r, holds.get(r)! - 1);
          if (ready(r)) pushHeap(r);
        }
      }
      // (holds that, with the edges, close a circle: the first such reader on the page goes)
      let next: string | undefined;
      for (const id of set) if (!placed.has(id) && degree.get(id) === 0 && (next === undefined || page.get(id)! < page.get(next)!)) next = id;
      if (next === undefined) break;
      holds.set(next, 0);
      pushHeap(next);
    }
    return out;
  }

  /** That a cell has run (its showing a value is known now: order()'s holds no longer wait for it). */
  markRan(id: string): void {
    this.ranCells.add(id);
  }

  /** That a cell's code changed: whether it shows a value is unknown again, as before it first ran. */
  forgetRan(id: string): void {
    this.ranCells.delete(id);
  }
}

