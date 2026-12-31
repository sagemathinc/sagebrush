// A cell's definitions and references, for the reactive notebook
// (design/reactive-notebook.md): which global names a cell defines, which it
// reads but does not define, and which it deletes.
//
// The semantics are marimo's: this is a port of marimo's ScopedVisitor
// (marimo/_ast/visitor.py, marimo-team/marimo, Apache-2.0, Copyright 2026
// Marimo), over pyparse's AST, which is CPython's (same node types, same
// fields, in the same order).  Only what determines definitions and
// references is ported; marimo's SQL cells and its per-variable metadata
// (annotations, import data, closures' required refs) are not.  The real
// marimo is the oracle: test/dataflow.test.ts compares the two.
import { argumentNames, rawParse } from "./sage-tree";
import { magmaToPython } from "./magma";
import { matlabToPython } from "./matlab";
import { ipythonSyntax, analysisSource, ipythonCleanup } from "./help-syntax";
import { analyzeR } from "./r-names";

/**
 * Whether R cells get the names analysis (src/r-names.ts) when analyzeCell isn't told.  Off: every R cell is opaque
 * (#12615's rule).  The analysis fails safe and its tests set rNames: true; it stays off by default until a conditional
 * reassignment above a literal initializer and dynamic lookup and removal (exists(nm), rm(list = nm)) are handled and
 * the GNU R probes run clean (#14516's review).
 */
export const R_NAMES_DEFAULT = false;
import { expandMagics, codeParser, assignedMagicLines } from "./magic-syntax";
import { isTranslated, type DocumentMode } from "./modes";
import { known, nonEmpty } from "./rename";

type Node = { _type: string; [field: string]: any };

const enum Scope {
  Module,
  Class,
  Function,
  Comprehension,
  Annotation,
}

// (ours) whether the module or a class's body has bound a name where the visit is: surely, maybe (it depends on the run),
// or not
type Bound = boolean | "maybe";
const joinBound = (a: Bound, b: Bound): Bound => (a === b ? a : "maybe");

// (ours) what a part of the module or of a class's body does to its names, for those it binds or unbinds: each one's
// state at the part's end, and `seen`, the join of all its states from the part's start on (an exception may leave the part
// anywhere); `dead`: its end is never reached (it raises, breaks, continues)
interface Part {
  end: Map<string, Bound>;
  seen: Map<string, Bound>;
  dead: boolean;
}
const NOTHING: Part = { end: new Map(), seen: new Map(), dead: false };

// (ours) arms of which at most one runs, tried in turn, each from the state the tests before it leave (a match's cases,
// a try's handlers): each name's state after them.  Linear in the names they change: a name is joined with the state the
// arms before left it in only when an arm or a test changes it.
class Arms {
  live = 0;
  private at = new Map<string, { arms: number; to: Bound | null }>();
  constructor(private b: Block) {}
  // the arms so far that left n alone have it as it is now
  private settle(n: string): { arms: number; to: Bound | null } {
    let e = this.at.get(n);
    if (!e) this.at.set(n, (e = { arms: 0, to: null }));
    if (this.live > e.arms) {
      const now = this.b.bound.get(n) ?? false;
      e.to = e.to === null ? now : joinBound(e.to, now);
      e.arms = this.live;
    }
    return e;
  }
  changes(names: Iterable<string>): void {
    for (const n of names) this.settle(n);
  }
  add(end: Map<string, Bound>): void {
    for (const [n, to] of end) {
      const e = this.settle(n);
      e.to = e.to === null ? to : joinBound(e.to, to);
      e.arms++;
    }
    this.live++;
  }
  end(): Map<string, Bound> {
    return new Map([...this.at.keys()].map((n) => [n, this.settle(n).to ?? this.b.bound.get(n) ?? false]));
  }
}

class Block {
  defs = new Set<string>();
  globalNames = new Set<string>();
  // the kinds of the definitions of each name ("method" matters below)
  kinds = new Map<string, string[]>();
  // (ours) visiting what is evaluated in the enclosing scope: a function's
  // or lambda's signature, a class's header, a comprehension's first iterable
  outside = false;
  // (ours) a class's type parameters, seen from inside it (`class A[T]`)
  typeParams = new Set<string>();
  // (ours) a generator expression's block (its body runs when consumed)
  lazy = false;
  // (ours, the module's and a class's) the names its body has surely or maybe bound where the visit is (absent: not
  // bound).  A read of one not surely bound reads another cell's too: the module's names are the cell's own only once
  // surely bound, and CPython finds a class's in its namespace, else in the module's; `log`: those the innermost
  // open Part changed, with the state each had at its start and the join of those since; `dead`: this point is never reached
  bound = new Map<string, Bound>();
  // (ours, the module's) those bound by more than a `:=` that may be skipped or a function's `global x`
  plain = new Set<string>();
  log: Map<string, { was: Bound; seen: Bound }> | null = null;
  dead = false;
  // (ours) a function's or lambda's own names, bound anywhere in its body: Python makes them local for all of it, so
  // no read of them there is a global's, even one before the binding (functionLocals)
  locals = new Set<string>();
  // (ours) a class body's own names, bound anywhere in it (functionLocals): read there, CPython looks such a name up
  // in the class, then the module, never in the functions around it (classLookup)
  binds = new Set<string>();
  // (ours) those of them it deletes anywhere: an annotation, evaluated when asked for, may find such a name gone
  unbinds = new Set<string>();
  constructor(public scope: Scope = Scope.Module) {}
}

interface RefData {
  deleted: boolean;
  block: Block;
  parents: Block[];
  // (ours: only where the cell itself has maybe bound the name, on some ways there: CellAnalysis.maybeReads)
  maybe?: boolean;
  // (a `global x` statement's, which reads nothing itself)
  global?: boolean;
  // (ours: read in the body of a class that binds it too: the class's or the module's, never a function's around it)
  past?: boolean;
}

/**
 * (ours) The names a function's (or lambda's) body binds in its own scope, as CPython's compiler decides: assigned,
 * augmented, deleted, imported, caught (`except E as x`), matched or defined there, or bound by a `:=` in a
 * comprehension in it; not those it declares `global` or `nonlocal`, nor those only the scopes inside it bind.
 * `dels`: gets those it deletes (`del x`, the end of `except E as x`).
 */
function functionLocals(body: unknown[], dels?: Set<string>): Set<string> {
  const bound = new Set<string>();
  const declared = new Set<string>();
  const walk = (n: any, inComp: boolean): void => {
    if (Array.isArray(n)) return n.forEach((x) => walk(x, inComp));
    if (n === null || typeof n !== "object" || typeof n._type !== "string") return;
    switch (n._type) {
      case "Global":
      case "Nonlocal":
        for (const x of n.names) declared.add(x);
        return;
      case "Name":
        if (!inComp && (n.ctx?._type === "Store" || n.ctx?._type === "Del")) bound.add(n.id);
        if (n.ctx?._type === "Del") dels?.add(n.id);
        return;
      case "NamedExpr":
        if (n.target?._type === "Name") bound.add(n.target.id);
        return walk(n.value, inComp);
      case "FunctionDef":
      case "AsyncFunctionDef":
      case "ClassDef":
        // (its name, and what is evaluated here: decorators, defaults, bases)
        bound.add(n.name);
        walk(n.decorator_list, inComp);
        if (n.args) walk([n.args.defaults, n.args.kw_defaults], inComp);
        return walk([n.bases, n.keywords], inComp);
      case "Lambda":
        return walk([n.args.defaults, n.args.kw_defaults], inComp);
      case "ListComp":
      case "SetComp":
      case "GeneratorExp":
      case "DictComp":
        return walk([n.generators, n.elt, n.key, n.value], true);
      case "AnnAssign":
        // (an annotation alone binds only a simple name: `x: int`, not `(x): int`; it is never evaluated here)
        return walk(n.value || n.simple ? [n.target, n.value] : [], inComp);
      case "ExceptHandler":
        if (n.name != null) {
          bound.add(n.name);
          dels?.add(n.name);
        }
        break;
      case "Import":
      case "ImportFrom":
        for (const a of n.names) bound.add(a.asname ?? a.name.split(".")[0]);
        return;
      case "MatchAs":
      case "MatchStar":
        if (n.name != null) bound.add(n.name);
        break;
      case "MatchMapping":
        if (n.rest != null) bound.add(n.rest);
        break;
    }
    for (const k of Object.keys(n)) if (k !== "_type") walk(n[k], inComp);
  };
  walk(body, false);
  for (const x of declared) bound.delete(x);
  return bound;
}

/** marimo's is_local: `_x` (not `__x`), and `__` itself. */
export const isLocal = (name: string): boolean => name === "__" || (name.startsWith("_") && !name.startsWith("__"));
/** IPython's output names: `_`, `__` and `___`, the last three values shown, and `_N`, the one shown at count N. Read in
 * a cell that doesn't bind them, they are the interpreter's (the history the notebook keeps), never the cell's own. */
export const isOutputName = (name: string): boolean => /^(_{1,3}|_[0-9]+)$/.test(name);
/** The output names a reactive notebook follows: `_`, `__` and `___`, the values shown by the 1st, 2nd and 3rd
 * nearest cells above that showed one. (`_N` is IPython's fixed history: the value shown at count N, which no later
 * run changes.) */
export const OUTPUT_NAMES: string[] = ["_", "__", "___"];

// (names to show in the message's example, for the modules people star-import most)
const STAR_EXAMPLES: Record<string, [string, string]> = {
  pylab: ["import pylab as plt", "plot, show"],
  "matplotlib.pyplot": ["import matplotlib.pyplot as plt", "plot, show"],
  numpy: ["import numpy as np", "array, linspace"],
  math: ["import math", "sqrt, pi"],
  "sage.all": ["import sage.all as sage", "EllipticCurve, QQ"],
  sympy: ["import sympy as sp", "diff, Matrix"],
};

/** Why `from m import *` is refused, and the way forward (Sagebrush's words). */
export function importStarMessage(mod: string): string {
  const m = mod || "m";
  const [whole, names] = STAR_EXAMPLES[mod] ?? [`import ${m}`, "a, b"];
  return `\`from ${m} import *\` can't be used here: Sagebrush reruns the cells that use a cell's names when it changes, so it must know which names each cell defines, and \`import *\` doesn't say. Import the module (\`${whole}\`) or the names you use (\`from ${m} import ${names}\`).`;
}

export class ImportStarError extends Error {
  override name = "ImportStarError";
}

export interface CellAnalysis {
  /** global names the cell defines (not `_`-local ones) */
  defs: Set<string>;
  /** global names it reads but does not define (builtins included, as marimo) */
  refs: Set<string>;
  /** the refs it deletes (`del x`) */
  deleted: Set<string>;
  /**
   * refs whose objects it visibly mutates at its top level (`v[i] = ...`,
   * `z.x = ...`, `del v[i]`, `v.append(...)`, ...): ours, not marimo's
   * (design/reactive-notebook.md, mutation tracking)
   */
  mutations?: Set<string>;
  /**
   * defs bound only by an import, with what is imported ("numpy",
   * "numpy.linalg:norm"): the same import in several cells defines the same
   * thing (ours: not an error)
   */
  imports?: Map<string, string>;
  /**
   * global names it leaves deleted without defining them: `except E as x`
   * at its top level binds x and deletes it at the handler's end, wiping
   * out another cell's x (ours: marimo counts x as local to the handler)
   */
  unbinds?: Set<string>;
  /**
   * the output names (`_`, `__`, `___`: OUTPUT_NAMES) it reads without binding them: in a reactive notebook, the
   * values shown by the cells above it (ours; src/notebook-graph.ts gives the edges)
   */
  outputs?: Set<string>;
  /**
   * whether it may show a value: its last top-level statement is an expression (ours: before a cell has run, the
   * output names' readers run after the cells above that may show one; src/notebook-graph.ts)
   */
  mayShow?: boolean;
  /**
   * the defs only Sage's var() or function() binds (ours): soft definitions, which yield to an ordinary definition in
   * another cell and never conflict with each other (src/notebook-graph.ts)
   */
  injects?: Set<string>;
  /** each of injects' names: "var" or "function", the function whose call binds it (ours, #7564) */
  injectedBy?: Map<string, string>;
  /**
   * the names it defines and also reads where it has only maybe set them (`if c: x = 2`, then `y = x`): what an earlier
   * cell gave the name is read on the way that doesn't set it.  Not in refs: the cell comes after the nearest cell above
   * that defines the name, and conflicts with none for it (src/notebook-graph.ts).  Absent when strict, or none
   */
  maybeReads?: Set<string>;
  /**
   * those of injects' names the cell reads only after its call binds them, its own: when another cell's var or
   * function shadows Sage's and the call binds nothing, they are reads of the name (ours, #7564)
   */
  lateReads?: Set<string>;
  /**
   * that what it defines and reads can't be known (ours): every cell below it on the page is its descendant, so it
   * never leaves one showing a result from before it ran (src/notebook-graph.ts).  An R cell is opaque when its effect
   * can't be read from its text (src/r-names.ts: library(), eval(), ...).
   */
  opaque?: boolean;
  /**
   * an R cell's names (ours; src/r-names.ts), page-ordered: R binds them in one environment in the order cells run, so
   * a name may be defined by several cells.  Not the dataflow's defs and refs (those stay empty for R): the graph
   * gives them invalidation edges, each to the cells below that use the name, down to the next that defines it
   * (src/notebook-graph.ts).  fnRefs: the names read inside its function bodies (read when one is called, by the
   * calling cell).  Absent when the cell is opaque.
   */
  ordered?: { defs: Set<string>; refs: Set<string>; deleted: Set<string>; fnRefs: Set<string>; mutates: Set<string> };
  /**
   * an opaque R cell's kind (src/r-names.ts): "session" binds no name a later cell would read; "dispatch" defines a
   * method later cells may dispatch to; absent: it may bind any name
   */
  opaqueKind?: "session" | "dispatch" | "unknown";
  /** a precise R cell that calls nothing: each statement binds a name to a literal (src/r-names.ts) */
  rLiteral?: boolean;
}

const clone = (x: any): any =>
  Array.isArray(x) ? x.map(clone) : x && typeof x === "object" && typeof x._type === "string" ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, clone(v)])) : x;

class Visitor {
  blocks: Block[] = [new Block()];
  // the names of the `except E as x` handlers being visited, each with the block that binds it
  obscured: { name: string | null; block: Block }[] = [];
  refs = new Map<string, RefData[]>();
  /** the output names read and not bound (OUTPUT_NAMES): the interpreter's */
  outputReads = new Set<string>();
  /** the output names that a call of the tree binds (ours: privateVars) */
  injected: Map<Node, string[]> | null = null;
  constructor(public id: string, public strict = false) {}

  mangle(name: string, ignoreScope = false): string {
    if (!isLocal(name)) return name;
    // (ours: and a name bound in a function or a class that declares it `global`: the cell's, as the declaration is)
    return this.blocks.length === 1 || ignoreScope || this.declares(this.blocks[this.blocks.length - 1], name) ? `_${this.id}${name}` : name;
  }
  // whether block `b` declares `name`, as written, `global` (ours: a private one too, which its statement has renamed)
  declares(b: Block, name: string): boolean {
    return b.globalNames.has(name) || (!this.strict && isLocal(name) && b.globalNames.has(`_${this.id}${name}`));
  }
  // (ours) the index of the class block whose body reads `name` here, when that body binds it anywhere (Block.binds),
  // else -1: the blocks between it and the module are not seen (an annotation scope in the class, `type A = x`, sees it)
  classLookup(name: string): number {
    if (this.strict) return -1;
    let i = this.blocks.length - 1;
    while (i > 0 && (this.blocks[i].outside || this.blocks[i].scope === Scope.Annotation)) i--;
    return i > 0 && this.blocks[i].scope === Scope.Class && this.blocks[i].binds.has(name) ? i : -1;
  }
  isDefined(name: string): boolean {
    // (ours: a class's names are not seen from the bodies of the functions,
    // lambdas, comprehensions and classes inside it, as in Python; marimo's
    // visitor sees them)
    if (this.strict) return this.blocks.some((b) => b.defs.has(name));
    let skipClasses = false;
    let inFunction = false;
    const c = this.classLookup(name);
    for (let i = this.blocks.length - 1; i >= 0; i--) {
      if (i > 0 && i < c) continue;
      const b = this.blocks[i];
      // (a class's only when surely bound: maybe bound, the read may be the module's, #17023; and the module's likewise:
      // maybe bound, the read may be of what another cell gave the name)
      // (nor in an annotation, when the class may delete it before that is asked for)
      if (b.scope === Scope.Class ? (skipClasses ? b.typeParams.has(name) : b.bound.get(name) === true && !(this.annotation && b.unbinds.has(name))) : b.defs.has(name) && (i > 0 || b.bound.get(name) === true)) return true;
      // (ours: a function's own name, even before it is bound; and, in a function inside a class, `__class__`, the
      // class itself, as CPython has it)
      if (!b.outside && b.locals.has(name)) return true;
      if (inFunction && b.scope === Scope.Class && name === "__class__") return true;
      if (!b.outside && i > 0) skipClasses = true;
      if (!b.outside && b.scope === Scope.Function) inFunction = true;
    }
    return false;
  }
  // whether `name` read here is an open handler's (marimo: any open handler's name is; ours: only where its block's
  // binding is seen, by isDefined's rule: not from a function, lambda or comprehension inside a class, which reads the
  // global, nor from a scope that declares it `global`, nor from a class body that binds it, past the functions around
  // it: classLookup)
  isObscured(name: string): boolean {
    for (let k = this.obscured.length - 1; k >= 0; k--) {
      const o = this.obscured[k];
      if (o.name !== name) continue;
      if (this.strict) return true;
      let skipClasses = false;
      const c = this.classLookup(name);
      for (let i = this.blocks.length - 1; i >= 0; i--) {
        if (i > 0 && i < c) continue;
        const b = this.blocks[i];
        if (b === o.block) {
          if (!(skipClasses && b.scope === Scope.Class)) return true;
          break;
        }
        if (b.globalNames.has(name)) {
          if (o.block === this.blocks[0]) return true;
          break;
        }
        if (!b.outside) skipClasses = true;
      }
    }
    return false;
  }
  // visit `nodes` as evaluated in the scope around the innermost block
  outside(nodes: unknown[]): void {
    const b = this.blocks[this.blocks.length - 1];
    const was = b.outside;
    b.outside = true;
    for (const n of nodes) {
      if (Array.isArray(n)) for (const x of n) this.visit(x);
      else this.visit(n);
    }
    b.outside = was;
  }
  addRef(name: string, deleted: boolean, global = false, maybe = false): void {
    let list = this.refs.get(name);
    if (!list) this.refs.set(name, (list = []));
    // (ours: what is evaluated outside a block, as a default, is a read of
    // the block around it)
    let i = this.blocks.length - 1;
    while (!this.strict && i > 0 && this.blocks[i].outside) i--;
    const block = this.blocks[i];
    const found = list.find((r) => r.block === block);
    const past = this.classLookup(name) > 0;
    if (found) {
      if (deleted) found.deleted = true;
      if (!maybe) delete found.maybe;
      // (ours: a read after `global x` there is a read all the same, not only the statement's)
      if (!global && !this.strict) delete found.global;
    } else list.push({ deleted, block, parents: this.blocks.slice(0, i), ...(global ? { global } : {}), ...(maybe ? { maybe } : {}), ...(past ? { past } : {}) });
  }
  removeRef(name: string, block: Block): void {
    // (ours: only the reads that run later, from a function's body; a class
    // body or a comprehension runs at once, before the definition)
    // (and, not strict, at the module's top level, only `global x`'s: a
    // function written before the definition may be called before it too,
    // reading the previous value; in a function, a later assignment makes
    // the name its own, as marimo has it)
    const deferred = (r: RefData) => this.strict || block !== this.blocks[0] || !!r.global;
    const list = (this.refs.get(name) ?? []).filter((r) => !(r.parents.includes(block) && !r.past && deferred(r)));
    if (list.length) this.refs.set(name, list);
    else this.refs.delete(name);
  }
  defineIn(name: string, kind: string, idx: number, lazy = false): void {
    const block = idx < 0 ? this.blocks[this.blocks.length + idx] : this.blocks[idx];
    block.defs.add(name);
    if (block.scope === Scope.Class) this.setBound(block, name, true);
    // (the module's: only maybe, when bound as a function runs (lazy), or by a class's `global x` in a part of its body)
    else if (block === this.blocks[0] && !this.strict) {
      const maybe = lazy || this.blocks.some((b) => b.scope === Scope.Class && !b.outside && b.log !== null);
      this.setBound(block, name, maybe && block.bound.get(name) !== true ? "maybe" : true);
      if (!lazy && !this.guarded) block.plain.add(name);
    }
    let ks = block.kinds.get(name);
    if (!ks) block.kinds.set(name, (ks = []));
    ks.push(kind);
    // a name defined at the top after being captured (def f(): print(x) / x = 0)
    // (ours: not a class's names, which the scopes inside it do not see)
    if (kind !== "method" && (this.strict || block.scope !== Scope.Class) && (this.refs.get(name) ?? []).some((r) => r.parents.includes(block))) this.removeRef(name, block);
  }
  // (ours) in an operand that may be skipped, or a comprehension: a `:=` there
  guarded = 0;
  guard(run: () => void): void {
    this.guarded++;
    run();
    this.guarded--;
  }
  define(name: string, kind: string): void {
    const idx = this.blocks[this.blocks.length - 1].globalNames.has(name) ? 0 : -1;
    if (kind !== "import" && (idx === 0 || this.blocks.length === 1)) this.imported.set(name, null);
    // (ours: `global x` in a function's body defines x only when it is called)
    const lazy = !this.strict && idx === 0 && this.blocks.slice(1).some((b) => (b.scope === Scope.Function && !b.outside) || b.lazy);
    this.defineIn(name, kind, idx, lazy);
  }

  visit(node: any): void {
    if (node === null || typeof node !== "object" || typeof node._type !== "string") return;
    const f = (this as any)["visit_" + node._type];
    if (f) f.call(this, node);
    else this.genericVisit(node);
    // (a Sage call binding `_` or `_3`: the cell's own from here on: privateVars)
    for (const n of this.injected?.get(node) ?? []) {
      this.blocks[0].defs.add(this.mangle(n, true));
      if (!this.strict) this.setBound(this.blocks[0], this.mangle(n, true), true), this.blocks[0].plain.add(this.mangle(n, true));
    }
  }
  // Python's ast.NodeVisitor.generic_visit: every child, in field order
  children(node: Node): void {
    for (const key of Object.keys(node)) {
      if (key === "_type") continue;
      const v = node[key];
      if (Array.isArray(v)) for (const x of v) this.visit(x);
      else this.visit(v);
    }
  }
  // a definition's fields as they are visited (ours: its decorators first, as Python evaluates them)
  evaluated(node: Node): string[] {
    const keys = Object.keys(node);
    return !this.strict && node.decorator_list ? ["decorator_list", ...keys.filter((k) => k !== "decorator_list")] : keys;
  }
  genericVisit(node: Node): void {
    const t = node._type;
    // (the same order as marimo's: what differs is only what isDefined sees)
    if (t === "ClassDef" || t === "Lambda") {
      const b = new Block(t === "ClassDef" ? Scope.Class : Scope.Function);
      if (!this.strict && t === "Lambda") b.locals = functionLocals([node.body]);
      if (!this.strict && t === "ClassDef") b.binds = functionLocals(node.body, b.unbinds);
      this.blocks.push(b);
      for (const p of node.type_params ?? []) this.visit(p);
      b.typeParams = new Set(b.defs);
      for (const key of this.evaluated(node)) {
        if (key === "_type" || key === "type_params") continue;
        if (key === "body") {
          for (const x of Array.isArray(node.body) ? node.body : [node.body]) this.visit(x);
        } else this.outside([node[key]]);
      }
      this.blocks.pop();
    } else if (t === "AsyncFunctionDef" || t === "FunctionDef") {
      const b = new Block(Scope.Function);
      if (!this.strict) b.locals = functionLocals(node.body);
      this.blocks.push(b);
      for (const p of node.type_params ?? []) this.visit(p);
      for (const key of this.evaluated(node)) {
        if (key === "_type") continue;
        if (key === "body") for (const x of node.body) this.visit(x);
        else if (key === "returns") this.outside([{ _type: "Returns", value: node.returns }]);
        else this.outside([node[key]]);
      }
      this.blocks.pop();
    } else if (t === "ListComp" || t === "SetComp" || t === "GeneratorExp") {
      const b = new Block(Scope.Comprehension);
      b.lazy = t === "GeneratorExp";
      this.blocks.push(b);
      this.comprehension(node.generators, [node.elt]);
      this.blocks.pop();
    } else if (t === "DictComp") {
      this.blocks.push(new Block(Scope.Comprehension));
      // (ours: the key first, as Python evaluates it)
      this.comprehension(node.generators, this.strict ? [node.value, node.key] : [node.key, node.value]);
      this.blocks.pop();
    } else if (t === "Try" || t === "TryStar") {
      this.visitTry(node);
    } else if (t === "If") {
      this.visit(node.test);
      this.branches([node.body, node.orelse].map((arm: Node[]) => () => arm.forEach((s) => this.visit(s))),
        this.flow() !== this.blocks[0] ? -1 : known(node.test, true) ? 0 : known(node.test, false) ? 1 : -1);
    } else if (t === "Match" && this.flow()) {
      this.visit(node.subject);
      this.visitCases(this.flow()!, node.cases);
    } else if ((t === "For" || t === "AsyncFor" || t === "While") && this.flow()) {
      this.visitLoop(this.flow()!, node);
    } else if ((t === "With" || t === "AsyncWith") && this.flow()) {
      this.visitWith(this.flow()!, node);
    } else if (t === "TypeAlias") {
      this.visit(node.name);
      this.blocks.push(new Block(Scope.Annotation));
      for (const p of node.type_params ?? []) this.visit(p);
      this.visit(node.value);
      this.blocks.pop();
    } else this.children(node);
  }

  // (ours) the class whose body evaluates what is being visited, if any: its own statements, and the defaults,
  // decorators and bases of what they define (not strict)
  classBody(): Block | null {
    if (this.strict) return null;
    let i = this.blocks.length - 1;
    while (i > 0 && this.blocks[i].outside) i--;
    return this.blocks[i].scope === Scope.Class ? this.blocks[i] : null;
  }
  // (ours) the block whose names are followed (Block.bound) as what is being visited runs: that class, or the module, whose
  // comprehensions bind there too with `:=`; none in a function, whose names are its own wherever it binds them
  flow(): Block | null {
    if (this.strict) return null;
    let i = this.blocks.length - 1;
    while (i > 0 && (this.blocks[i].outside || this.blocks[i].scope === Scope.Comprehension)) i--;
    return i === 0 ? this.blocks[0] : this.classBody();
  }
  setBound(b: Block, name: string, to: Bound, seen: Bound = to): void {
    const was = b.bound.get(name) ?? false;
    const e = b.log?.get(name);
    if (e) e.seen = joinBound(e.seen, seen);
    else b.log?.set(name, { was, seen: joinBound(was, seen) });
    if (to === false) b.bound.delete(name);
    else b.bound.set(name, to);
  }
  load(b: Block | null, states: Map<string, Bound>): void {
    if (b) for (const [n, to] of states) this.setBound(b, n, to);
  }
  // visit a part of the body of `b` (the module or a class), and leave its names as they were before it: what it did is in the Part.  Only
  // the names it changes cost anything, so a body of many ifs stays linear.  (No block: just the visit.)
  part(b: Block | null, run: () => void): Part {
    if (!b) {
      run();
      return NOTHING;
    }
    const { log: outer, dead: was } = b;
    const log: NonNullable<Block["log"]> = (b.log = new Map());
    b.dead = false;
    run();
    const p: Part = { end: new Map(), seen: new Map(), dead: b.dead };
    for (const [n, e] of log) {
      p.end.set(n, b.bound.get(n) ?? false);
      p.seen.set(n, e.seen);
      if (e.was === false) b.bound.delete(n);
      else b.bound.set(n, e.was);
    }
    b.log = outer;
    b.dead = was;
    return p;
  }
  // one of `parts`, all from here, has run
  meet(b: Block | null, parts: Part[]): void {
    if (!b) return;
    const live = parts.filter((p) => !p.dead);
    for (const n of new Set(parts.flatMap((p) => [...p.end.keys()]))) {
      const was = b.bound.get(n) ?? false;
      const at = (ps: Part[], m: "end" | "seen") => ps.map((p) => p[m].get(n) ?? was).reduce(joinBound);
      this.setBound(b, n, live.length ? at(live, "end") : was, at(parts, "seen"));
    }
    if (!live.length) b.dead = true;
  }
  // (`sure`: the arm that surely runs, its test a constant)
  branches(arms: (() => void)[], sure = -1): void {
    const b = this.flow();
    this.meet(b, arms.map((run, i) => {
      const p = this.part(b, run);
      return sure < 0 || i === sure ? p : { ...p, dead: true };
    }));
  }
  visitTry(node: Node): void {
    const b = this.flow();
    const all = (list: Node[]) => list.forEach((s) => this.visit(s));
    const whole = this.part(b, () => {
      const body = this.part(b, () => all(node.body));
      const handler = (h: Node) => {
        // (ours: a private one is the cell's at its top level, or where declared `global`: renamed, as its reads are)
        const own = h.name != null && !this.declares(this.blocks[this.blocks.length - 1], h.name);
        if (h.name != null && !this.strict) h.name = this.mangle(h.name);
        // (a class's x is followed as its other names are: bound here, deleted at the handler's end)
        if (b?.scope === Scope.Class) {
          if (own) this.setBound(b, h.name, true);
          all(h.body);
          if (own) this.setBound(b, h.name, false);
          return;
        }
        this.obscured.push({ name: h.name ?? null, block: this.blocks[this.blocks.length - 1] });
        if (b) all(h.body); // (its type is read below, before it binds the name)
        else this.visit(h);
        this.obscured.pop();
      };
      // (a handler may run after any part of the body)
      const handlers = !node.handlers.length ? [] : [this.part(b, () => {
        if (!b) return node.handlers.forEach(handler);
        this.load(b, body.seen);
        if (node._type === "Try") {
          // (each handler's type is evaluated after the ones before it; none matches: the exception goes on)
          this.oneOf(b, (arm, head) => {
            for (const h of node.handlers) {
              head(() => this.visit(h.type), true);
              arm(() => handler(h));
            }
          });
        } else for (const h of node.handlers) {
          // (`except*`'s may all run, in turn, each also after one before it that raised, from anywhere in it)
          const p = this.part(b, () => {
            this.visit(h.type);
            handler(h);
          });
          for (const [n, seen] of p.seen) this.setBound(b, n, joinBound(b.bound.get(n) ?? false, seen), seen);
        }
      })];
      const orelse = this.part(b, () => {
        // (its states on the way are seen by what is around the try, whatever the handlers)
        this.load(b, body.seen);
        this.load(b, body.end);
        all(node.orelse);
        if (b && body.dead) b.dead = true;
      });
      this.meet(b, [...handlers, orelse]);
    });
    // (the finally also runs while an exception propagates, from anywhere; after it, what it didn't change is as the
    // rest left it)
    let last = NOTHING;
    const final = this.part(b, () => {
      this.load(b, whole.seen);
      last = this.part(b, () => all(node.finalbody));
    });
    if (!b) return;
    this.meet(b, [{ ...whole, seen: final.seen }]);
    for (const [n, to] of last.end) this.setBound(b, n, to, last.seen.get(n));
    if (last.dead) b.dead = true;
  }
  // one arm at most of those `run` makes is run: `head` a test that comes before the arms after it (`sure`: evaluated
  // whole, else maybe in part), `arm` what runs from there and then leaves
  oneOf(b: Block, run: (arm: (f: () => void) => void, head: (f: () => void, sure: boolean) => Part) => void): void {
    const arms = new Arms(b), seen = new Map<string, Bound>();
    run((f) => {
      const p = this.part(b, f);
      for (const [n, to] of p.seen) seen.set(n, seen.has(n) ? joinBound(seen.get(n)!, to) : to);
      if (!p.dead) arms.add(p.end);
    }, (f, sure) => {
      const p = this.part(b, f);
      arms.changes(p.end.keys());
      if (sure) for (const [n, to] of p.end) this.setBound(b, n, to, p.seen.get(n));
      else this.meet(b, [NOTHING, p]);
      return p;
    });
    for (const [n, to] of arms.end()) this.setBound(b, n, to);
    for (const [n, to] of seen) this.setBound(b, n, b.bound.get(n) ?? false, to);
    if (!arms.live) b.dead = true;
  }
  visitCases(b: Block, cases: Node[]): void {
    this.oneOf(b, (arm, head) => {
      for (const c of cases) {
        // (a pattern that matches binds its names, whether its guard is then true or not)
        const any = c.pattern._type === "MatchAs" && c.pattern.pattern == null;
        const test = () => {
          this.visitPattern(c.pattern);
          this.visit(c.guard);
        };
        const matched = this.part(b, test);
        arm(() => {
          this.load(b, matched.end);
          c.body.forEach((s: Node) => this.visit(s));
        });
        if (any && !c.guard) return;
        head(() => { for (const [n, to] of matched.end) this.setBound(b, n, to, matched.seen.get(n)); }, any);
      }
      arm(() => {});
    });
  }
  // (ours: a pattern's values are looked up before it binds any of its names)
  captures: (() => void)[] | null = null;
  visitPattern(node: Node): void {
    const outer = this.captures, mine: (() => void)[] = (this.captures = []);
    this.visit(node);
    this.captures = outer;
    for (const f of mine) f();
  }
  capture(f: () => void): void {
    if (this.captures) this.captures.push(f);
    else f();
  }
  visit_match_case(node: Node): void {
    if (this.strict) return this.children(node);
    this.visitPattern(node.pattern);
    this.visit(node.guard);
    for (const s of node.body) this.visit(s);
  }
  // (a loop's body may run after itself, from any `continue`, or not at all; after it, a `break` may come from anywhere)
  visitLoop(b: Block, node: Node): void {
    if (node._type !== "While") this.visit(node.iter);
    if (b === this.blocks[0]) return this.moduleLoop(b, node);
    const outer = this.exits;
    this.exits = null;
    this.classLoop(b, node);
    this.exits = outer;
  }
  classLoop(b: Block, node: Node): void {
    const dels = new Set<string>();
    for (const n of functionLocals([node.target, node.test, node.body], dels)) if (!b.bound.has(n) || dels.has(n)) this.setBound(b, n, "maybe");
    if (node._type === "While") this.visit(node.test);
    const body = this.part(b, () => {
      this.visit(node.target);
      for (const s of node.body) this.visit(s);
    });
    this.load(b, body.seen);
    this.meet(b, [NOTHING, this.part(b, () => node.orelse.forEach((s: Node) => this.visit(s)))]);
  }
  // (ours) in a loop of the module that surely runs its body: the names it binds, and those of them surely bound
  // at every `break`, and at every `continue`, so far (null: at none yet)
  exits: { names: Set<string>; break: Set<string> | null; continue: Set<string> | null } | null = null;
  // (what the module deletes is not another cell's again, so an earlier turn of the body changes nothing for a read there;
  // `while True` ends only by a `break`, and a loop over a list that isn't empty runs its body once at least)
  moduleLoop(b: Block, node: Node): void {
    const forever = node._type === "While" && known(node.test, true);
    const runs = forever || (node._type !== "While" && nonEmpty(node.iter));
    if (node._type === "While") this.visit(node.test);
    const exits: Visitor["exits"] = runs ? { names: functionLocals([node.target, node.body]), break: null, continue: null } : null;
    const outer = this.exits;
    this.exits = exits;
    const body = this.part(b, () => {
      this.visit(node.target);
      for (const s of node.body) this.visit(s);
    });
    // (a `break` in its `else` is the loop's around it)
    this.exits = outer;
    const orelse = () => node.orelse.forEach((s: Node) => this.visit(s));
    if (!exits) {
      this.load(b, body.seen);
      return this.meet(b, [NOTHING, this.part(b, orelse)]);
    }
    const left = (sure: Set<string> | null): Part[] => {
      if (!sure) return [];
      const at = new Map([...exits.names].map((n): [string, Bound] => [n, sure.has(n) || "maybe"]));
      return [{ end: at, seen: at, dead: false }];
    };
    const ended = this.part(b, () => {
      this.meet(b, forever ? [{ ...body, dead: true }] : [body, ...left(exits.continue)]);
      orelse();
    });
    this.meet(b, [...left(exits.break), forever ? { ...ended, dead: true } : ended]);
  }
  // (a context manager may suppress an exception from anywhere in the body, or in the items after it)
  visitWith(b: Block, node: Node): void {
    // (%time's own, around the code it times, suppresses none)
    if (node.items[0].context_expr.func?.func?.id === "__pyjs_magic_api__") return this.children(node);
    const [first, ...rest] = node.items;
    this.visit(first.context_expr);
    const sure = first.optional_vars?._type === "Name";
    if (sure) this.visit(first.optional_vars);
    const body = this.part(b, () => {
      if (!sure) this.visit(first.optional_vars);
      for (const x of [...rest, ...node.body]) this.visit(x);
    });
    this.load(b, body.seen);
  }
  // (what comes after one of these in its block never runs)
  leaves(node: Node): void {
    this.children(node);
    const b = this.flow();
    if (b && b === this.blocks[0] && !b.dead && this.exits && node._type !== "Raise") {
      const how = node._type === "Break" ? "break" : "continue";
      this.exits[how] = new Set([...(this.exits[how] ?? this.exits.names)].filter((n) => b.bound.get(n) === true));
    }
    if (b) b.dead = true;
  }
  visit_Raise(node: Node): void {
    this.leaves(node);
  }
  visit_Break(node: Node): void {
    this.leaves(node);
  }
  visit_Continue(node: Node): void {
    this.leaves(node);
  }
  // (the message is evaluated only when the assertion fails)
  visit_Assert(node: Node): void {
    this.visit(node.test);
    const b = this.flow();
    this.meet(b, [NOTHING, { ...this.part(b, () => this.visit(node.msg)), dead: true }]);
  }

  // A function's or class's signature, then all of it (marimo's
  // _visit_and_get_refs; the signature is visited on a copy, as visiting
  // renames `_`-locals).
  visitDefinition(node: Node): void {
    const mock = { ...clone(node), body: [] };
    // (its `:=`s run once: what they bind in the module or a class's body is noted by the visit below)
    this.part(this.flow(), () => this.genericVisit(mock));
    const at = this.blocks[this.blocks.length - 1];
    if ((node._type === "FunctionDef" || node._type === "AsyncFunctionDef") && at.scope !== Scope.Class) {
      at.defs.add(node.name);
      // (its body reads itself, by its name)
      if (at === this.blocks[0] && !this.strict) this.setBound(at, node.name, true);
    }
    this.genericVisit(node);
  }
  visit_ClassDef(node: Node): void {
    node.name = this.mangle(node.name);
    this.visitDefinition(node);
    this.define(node.name, "class");
  }
  visit_FunctionDef(node: Node): void {
    node.name = this.mangle(node.name);
    this.visitDefinition(node);
    this.define(node.name, this.blocks[this.blocks.length - 1].scope === Scope.Class ? "method" : "function");
  }
  visit_AsyncFunctionDef(node: Node): void {
    this.visit_FunctionDef(node);
  }
  // (ours: an annotation runs when asked for)
  annotation = false;
  annotated(node: Node): void {
    const was = this.annotation;
    this.annotation = true;
    this.visit(node);
    this.annotation = was;
  }
  visit_Returns(node: Node): void {
    this.annotated(node.value);
  }
  visit_arg(node: Node): void {
    node.arg = this.mangle(node.arg);
    this.define(node.arg, "variable");
    if (node.annotation) this.annotated(node.annotation);
  }
  visit_arguments(node: Node): void {
    // (ours: the positional ones' first, as Python evaluates them)
    for (const v of this.strict ? [...node.kw_defaults, ...node.defaults] : [...node.defaults, ...node.kw_defaults]) if (v) this.visit(v);
    for (const a of node.posonlyargs) this.visit(a);
    for (const a of node.args) this.visit(a);
    for (const a of node.kwonlyargs) this.visit(a);
    if (node.vararg) this.visit(node.vararg);
    if (node.kwarg) this.visit(node.kwarg);
  }
  visit_Assign(node: Node): void {
    this.visit(node.value);
    for (const t of node.targets) this.visit(t);
  }
  visit_AugAssign(node: Node): void {
    if (this.strict) {
      this.visit(node.value);
      return this.visit(node.target);
    }
    // (ours: `x += 1` reads x first, as Python does, before its right side is evaluated; marimo counts only the
    // definition, so a cell redefining x this way would not depend on the
    // cell it reads x from)
    const t = node.target;
    if (t._type !== "Name") {
      this.visit(t);
      return this.visit(node.value);
    }
    const read = { ...t, ctx: { _type: "Load" } };
    if (!isLocal(t.id)) this.visit(read);
    else if (this.classBody()) {
      // (a class's private name: the cell's, when the class hasn't bound it)
      this.visit(read);
      if (read.alt !== undefined) t.alt = read.alt;
    }
    this.visit(node.value);
    this.visit(t);
  }
  visit_AnnAssign(node: Node): void {
    if (node.value) this.visit(node.value);
    const t = node.target;
    // (ours: the annotation is evaluated only for a simple name at a module's
    // or a class's top level, when asked for (a reference all the same);
    // never in a function, nor for any other target: REACT-3A97-1)
    if (this.strict || (node.simple && t._type === "Name" && this.blocks[this.blocks.length - 1].scope !== Scope.Function)) this.annotated(node.annotation);
    // (ours: an annotation alone binds nothing: `(x): int` nowhere, and
    // `x: int` only makes x a function's local, as CPython does; one of an
    // attribute or an item evaluates the object and the index, REACT-44C5-1)
    if (!this.strict && !node.value) {
      if (t._type === "Name") {
        if (node.simple && this.blocks[this.blocks.length - 1].scope === Scope.Function) this.visit(t);
        return;
      }
      if (t._type === "Attribute") return this.visit(t.value);
      if (t._type === "Subscript") {
        this.visit(t.value);
        return this.visit(t.slice);
      }
    }
    this.visit(t);
  }
  // (the first iterable is evaluated outside; ours: the rest runs only for the items there are)
  comprehension(gens: Node[], elts: Node[]): void {
    this.outside([gens[0].iter]);
    const b = this.flow();
    this.meet(b, [NOTHING, this.part(b, () => this.guard(() => {
      gens.forEach((g, i) => {
        if (i) return this.visit(g);
        this.visit(g.target);
        for (const c of g.ifs) this.comprehensionTest(c);
      });
      for (const e of elts) this.visit(e);
    }))]);
  }
  visit_comprehension(node: Node): void {
    this.visit(node.iter);
    this.visit(node.target);
    for (const c of node.ifs) this.comprehensionTest(c);
  }
  visit_NamedExpr(node: Node): void {
    this.visit(node.value);
    if (this.blocks[this.blocks.length - 1].scope === Scope.Comprehension && node.target._type === "Name") {
      for (let i = this.blocks.length - 1; i >= 0; i--) {
        // (ours: in a default, a decorator or a base, the scope around what it is of)
        if (this.blocks[i].scope !== Scope.Comprehension && (this.strict || !this.blocks[i].outside)) {
          // (ours: `global x` in that function: the module's x, defined when it is called)
          if (!this.strict && i > 0 && this.declares(this.blocks[i], node.target.id)) {
            node.target.id = this.mangle(node.target.id, true);
            this.imported.set(node.target.id, null);
            this.defineIn(node.target.id, "variable", 0, true);
            break;
          }
          node.target.id = this.mangle(node.target.id, i === 0);
          // (ours: at a module's top level it binds for the rest of the element, and only maybe after it, as the element
          // runs only for the items there are, #5479, and a guarded one only when its branch does, #10010: comprehension
          // and branches follow it.  In a function the name is its local all the same, never the module's)
          this.defineIn(node.target.id, "variable", i);
          break;
        }
      }
    } else {
      this.visit(node.target);
    }
  }
  visit_BoolOp(node: Node): void {
    // (`a and (b and c)` runs as `a and b and c`: one part after the first)
    const flat = (n: Node): Node[] => (n._type === "BoolOp" && n.op?._type === node.op?._type ? n.values.flatMap(flat) : [n]);
    const values = node.values.flatMap(flat);
    this.visit(values[0]);
    this.branches([() => {}, () => this.guard(() => values.slice(1).forEach((v: Node) => this.visit(v)))]);
  }
  visit_IfExp(node: Node): void {
    this.visit(node.test);
    this.guard(() => this.branches([() => this.visit(node.body), () => this.visit(node.orelse)]));
  }
  // (ours: a comprehension's `if` runs what comes after it only when true:
  // then all of an `and` ran)
  comprehensionTest(c: Node): void {
    if (!this.strict && c._type === "BoolOp" && c.op?._type === "And") for (const v of c.values) this.comprehensionTest(v);
    else this.visit(c);
  }
  // (ours: a dict display's keys and values in Python's order, k1 v1 k2 v2;
  // a null key is a `**d`)
  visit_Dict(node: Node): void {
    if (this.strict) return this.children(node);
    node.keys.forEach((k: Node | null, i: number) => {
      this.visit(k);
      this.visit(node.values[i]);
    });
  }
  visit_Compare(node: Node): void {
    this.visit(node.left);
    this.visit(node.comparators[0]);
    this.branches([() => {}, () => this.guard(() => node.comparators.slice(1).forEach((v: Node) => this.visit(v)))]);
  }
  visit_Name(node: Node): void {
    if (this.isObscured(node.id)) return;
    const ctx = node.ctx?._type;
    const cls = this.classBody();
    // (ours: a `:=` in what is evaluated outside a block, a default or a
    // base, binds in the scope around it)
    let at = this.blocks.length - 1;
    while (!this.strict && ctx === "Store" && at > 0 && this.blocks[at].outside) at--;
    // (`global x` there: the module's)
    if (at > 0 && at < this.blocks.length - 1 && this.declares(this.blocks[at], node.id)) at = 0;
    if (ctx === "Store" && at < this.blocks.length - 1) {
      node.id = this.mangle(node.id, at === 0);
      if (at === 0) this.imported.set(node.id, null);
      this.defineIn(node.id, "variable", at);
    } else if (ctx === "Store") {
      node.id = this.mangle(node.id);
      this.define(node.id, "variable");
    } else if (ctx === "Load" && !this.isDefined(node.id) && !isLocal(node.id)) {
      // (`___`, not private by marimo's rule: an output name, the interpreter's, never a reference)
      if (node.id === "___") this.outputReads.add(node.id);
      else this.addRef(node.id, false, false, !this.strict && this.blocks[0].plain.has(node.id));
    } else if (ctx === "Del" && cls && !this.declares(cls, node.id)) {
      // (ours: a class body's `del x` unbinds only the class's x, or raises
      // NameError, never the module's: later reads of x are the module's)
      this.setBound(cls, node.id, false);
    } else if (ctx === "Del" && !this.isDefined(node.id) && !isLocal(node.id)) {
      // (ours: of a name the cell maybe bound, a read: the name stays one the cell defines, and once deleted no later read
      // is of another cell's value)
      const own = !this.strict && this.blocks[0].defs.has(node.id);
      this.addRef(node.id, !own, false, own && this.blocks[0].plain.has(node.id));
      if (own && this.flow() === this.blocks[0]) this.setBound(this.blocks[0], node.id, true);
    } else if (isLocal(node.id)) {
      // a local resolves against the top-level block (marimo's mangling)
      const mangled = this.mangle(node.id, true);
      const c = this.classLookup(node.id);
      for (let i = this.blocks.length - 1; i >= 0; i--) {
        if (i > 0 && i < c) continue;
        const b = this.blocks[i];
        if (i === 0) {
          if (b.defs.has(mangled) || (!b.defs.has(node.id) && !isOutputName(node.id))) {
            // (ours: read in the body of a class that binds it too: the class's, else the cell's, as the run has it:
            // the compiler's A.Name)
            if (c > 0) node.alt = mangled;
            else node.id = mangled;
          } else if (ctx === "Load" && !b.defs.has(node.id) && OUTPUT_NAMES.includes(node.id)) this.outputReads.add(node.id);
        } else if (this.strict ? false : !b.outside && (b.scope !== Scope.Class || b === cls) && this.declares(b, node.id)) {
          // (ours: declared `global` there: the cell's, whatever the functions around it bind)
          node.id = mangled;
          break;
        } else if (!this.strict && b.scope === Scope.Class) {
          // (ours: a class's names are seen only from its own body, an output name's read as one only when not surely bound)
          if (i === c ? isOutputName(node.id) && b.bound.get(node.id) === true && !this.annotation : b.typeParams.has(node.id)) break;
        } else if (b.defs.has(node.id) || (!b.outside && b.locals.has(node.id))) break;
      }
    }
  }
  visit_Global(node: Node): void {
    node.names = node.names.map((n: string) => this.mangle(n, true));
    for (const n of node.names) {
      this.blocks[this.blocks.length - 1].globalNames.add(n);
      if (!this.blocks[0].defs.has(n)) this.addRef(n, false, true);
    }
  }
  aliasName(alias: Node): string {
    if (alias.asname == null) {
      const base = alias.name.split(".")[0];
      if (base === "*") throw new ImportStarError(importStarMessage(""));
      return base;
    }
    alias.asname = this.mangle(alias.asname);
    return alias.asname;
  }
  // (what each top-level name was bound to by an import; any other binding clears it)
  imported = new Map<string, string | null>();
  noteImport(name: string, what: string | null): void {
    if (this.blocks.length !== 1 || this.blocks[0].globalNames.has(name)) return;
    this.imported.set(name, this.imported.has(name) && this.imported.get(name) !== what ? null : what);
  }
  visit_Import(node: Node): void {
    for (const a of node.names) {
      const n = this.aliasName(a);
      this.define(n, "import");
      this.noteImport(n, a.asname == null ? a.name.split(".")[0] : a.name);
    }
  }
  visit_ImportFrom(node: Node): void {
    const mod = `${".".repeat(node.level ?? 0)}${node.module ?? ""}`;
    if (node.names.some((a: Node) => a.name === "*")) throw new ImportStarError(importStarMessage(mod));
    for (const a of node.names) {
      const n = this.aliasName(a);
      this.define(n, "import");
      this.noteImport(n, `${".".repeat(node.level ?? 0)}${node.module ?? ""}:${a.name}`);
    }
  }
  visit_MatchAs(node: Node): void {
    if (node.name != null) {
      this.capture(() => {
        node.name = this.mangle(node.name);
        this.define(node.name, "variable");
      });
    }
    if (node.pattern) this.visit(node.pattern);
  }
  visit_MatchMapping(node: Node): void {
    if (node.rest != null) {
      this.capture(() => {
        node.rest = this.mangle(node.rest);
        this.define(node.rest, "variable");
      });
    }
    for (const k of node.keys) this.visit(k);
    for (const p of node.patterns) this.visit(p);
  }
  visit_MatchStar(node: Node): void {
    if (node.name != null) {
      this.capture(() => {
        node.name = this.mangle(node.name);
        this.define(node.name, "variable");
      });
    }
  }
  visit_TypeVar(node: Node): void {
    this.define(node.name, "variable");
    if (Array.isArray(node.bound)) for (const b of node.bound) this.visit(b);
    else if (node.bound) this.visit(node.bound);
  }
  visit_ParamSpec(node: Node): void {
    this.define(node.name, "variable");
  }
  visit_TypeVarTuple(node: Node): void {
    this.define(node.name, "variable");
  }
}

/**
 * A cell's definitions, references and deleted references, as marimo's
 * analysis gives them.  A Sage cell is read in Sage's own syntax: `R.<x> = QQ[]` defines R and x, `f(x) = x^2` f and,
 * as the var("x") in it does, x.  At its top level a call of Sage's
 * `var('x y')` (or `function('f')`) defines its names, as running it does.
 */
export function analyzeCell(source: string, cellId = "c", opts: { mode?: DocumentMode; strict?: boolean; rNames?: boolean; octave?: boolean } = {}): CellAnalysis {
  // (R, lib/_rill: never parsed as Python)
  if (opts.mode === "r") {
    const none = { defs: new Set<string>(), refs: new Set<string>(), deleted: new Set<string>(), mutations: new Set<string>(), imports: new Map<string, string>(), unbinds: new Set<string>(), outputs: new Set<string>() };
    // (the R names analysis, off by default (R_NAMES_DEFAULT), on with opts.rNames: page-ordered names, a cell precise only
    // when its text shows all it does.  Off, every R cell is opaque, as #12615 made them: running one reruns or stales
    // every cell below it)
    if (!(opts.rNames ?? R_NAMES_DEFAULT)) return { ...none, opaque: true };
    const r = analyzeR(source);
    // (an opaque cell keeps the names its text shows, for the graph's read-modify-write rule)
    return r.opaque ? { ...none, opaque: true, ...(r.kind ? { opaqueKind: r.kind } : {}), ...(r.names ? { ordered: r.names } : {}) } : { ...none, ordered: r.names, ...(r.literal ? { rLiteral: true } : {}) };
  }
  // (marimo: some frontends send non-breaking spaces; a Python or Sage cell's: src/help-syntax.ts analysisSource)
  const ipython = !isTranslated(opts.mode);
  // (IPython's cleanup first, as the run does (kernel.ts, notebook-session.ts): a line of only whitespace is made
  //  empty before the common indent is found and removed)
  source = ipython ? analysisSource(ipythonCleanup(source)) : source.replaceAll(" ", " ");
  // (IPython's obj? help lines and magics, as the notebook runs them: the
  // code %time and %timeit run is in the tree, %timeit's in its own function)
  // (the cell as IPython cleans it, analysisSource above: the assigned magics' lines are read from the same text the
  // cell's tree is parsed from)
  const marks = ipython ? assignedMagicLines(source, opts.mode === "sage") : undefined;
  if (ipython) source = ipythonSyntax(source, opts.mode === "sage", false);
  const octaveUpdates = opts.octave ? new Set<string>() : undefined;
  // (the translation's `from _magma import *` brings Magma's functions, not the notebook's names)
  if (opts.mode === "magma") source = magmaToPython(source, "<cell>").replace(/^from _magma import \*\n/, "");
  // (MATLAB's translation, in cell mode: its two first lines are the runtime's,
  // and its own names (_m, _L, temporaries) start with _, the cell's own)
  else if (opts.mode === "matlab") source = matlabToPython(source, "<cell>", { cell: true, octaveUpdates }).replace(/^import _matlab as _m\n_m\.begin\([^\n]*\)\n/, "");
  const tree = rawParse(source, "exec", { sage: opts.mode === "sage" }) as Node;
  if (opts.mode === "magma" && !opts.strict) magmaStatements(tree);
  // (the visit below reshapes the tree: MATLAB's names passed as text are read first)
  const mnames = opts.mode === "matlab" ? matlabNames(tree) : null;
  if (ipython) expandMagics(tree, codeParser(opts.mode === "sage"), opts.mode === "sage", marks);
  // (`f(x) = x^2` calls var() without saying so: known from the tree, that of a %time too)
  const injecting = opts.mode === "sage" && (/\b(var|function)\b/.test(source) || argumentNames(tree).size > 0);
  const handlers = exceptNames(tree);
  // (strict: exactly marimo's analysis, without our corrections for Python's
  // scoping: class scopes, defaults, `x += 1`, `del` in a class body)
  const v = new Visitor("cell_" + cellId, !!opts.strict);
  v.visit(tree);
  const top = v.blocks[0];
  // (a cell that binds var or function itself calls its own, which binds nothing.  Each module-level statement read
  // on its own, as Python scopes it (a comprehension's own u isn't a read): linear)
  const units = injecting ? sageUnits(tree) : [];
  const unitRefs: Set<string>[] = [], unitBinds: Set<string>[] = [];
  for (const u of units) {
    const sv = new Visitor("cell_" + cellId, !!opts.strict);
    sv.visit({ _type: "Module", body: [u.st], type_ignores: [] });
    unitRefs.push(new Set(readSurely(sv)));
    // (a bare annotation, `var: str`, binds nothing; nor a `:=` that may not run)
    const maybe = maybeWalrus(u.st);
    unitBinds.push(u.st._type === "AnnAssign" && !u.st.value ? new Set() : new Set([...sv.blocks[0].defs].filter((n) => !maybe.has(n))));
  }
  // (each name's call in each unit that binds it: its function, and the reads in that unit evaluated before it, #7564)
  const injectCalls = new Map<string, Map<number, Node>>();
  const injectedAt = sageInjected(units, unitBinds, injectCalls);
  const injected = [...injectedAt.keys()];
  const defs = new Set([...top.defs].filter((n) => !isLocal(n)));
  // (the names only var() or function() binds: soft definitions, which yield to an ordinary one in another cell and
  // never conflict with each other: src/notebook-graph.ts)
  const injects = new Set<string>();
  for (const n of injected) {
    // (a private _x of var('_x') is the cell's own: privateVars)
    if (isLocal(n)) continue;
    if (!defs.has(n)) injects.add(n);
    defs.add(n);
  }
  // (an injected name is the cell's own only where its var() has surely run: in a later statement of the same block
  // or of a block inside it (#5466).  In the var() statement itself, only a read evaluated before the call returns
  // is early: its arguments, or left of it, `*u` before a keyword; `a = (var("u"), u)` reads its own u (#7564).  A
  // read anywhere else (before it, in another branch, a handler, after the block) is the earlier provider's)
  const readEarly = new Set<string>();
  units.forEach((u, j) => {
    for (const n of unitRefs[j]) {
      const at = injectedAt.get(n);
      if (!at || at.some((i) => i < j && u.path.startsWith(units[i].path))) continue;
      const call = injectCalls.get(n)!.get(j);
      if (!call || readBefore(u.st, n, call)) readEarly.add(n);
    }
  });
  const read = readSurely(v);
  const refs = new Set(read.filter((n) => !injectedAt.has(n) || readEarly.has(n)));
  const lateReads = new Set(read.filter((n) => injects.has(n) && !refs.has(n)));
  // (the function of the first call that binds it)
  const injectedBy = new Map([...injects].map((n) => [n, injectCalls.get(n)!.values().next().value!.func.id as string]));
  if (opts.mode === "matlab") {
    // (MATLAB's ans is every bare expression's value: no cell's to share; and
    // the translation's own machinery reads globals() and locals(), and no other name of Python's. A variable
    // the cell names globals or locals is _k_globals, below)
    defs.delete("ans");
    for (const n of ["ans", "globals", "locals"]) refs.delete(n);
    const mn = mnames!;
    // (the names the translation spells another way or passes as text: matlabNames, read before the visit)
    for (const n of mn.keywordDefs) defs.add(n);
    // (and read: the translation looks it up by its text, "_k_lambda" in globals())
    for (const n of mn.lookups) if (n.startsWith(KW)) refs.add(n.slice(KW.length));
    if (octaveUpdates) for (const n of octaveUpdates) defs.add(n.startsWith(KW) ? n.slice(KW.length) : n);
  }
  const maybeReads = new Set([...v.refs.keys()].filter((n) => defs.has(n) && !refs.has(n) && !injectedAt.has(n)));
  return {
    defs,
    refs,
    deleted: new Set([...v.refs].filter(([, rs]) => rs.some((r) => r.deleted)).map(([n]) => n)),
    mutations: new Set([...mutated(tree)].filter((n) => refs.has(n) && !defs.has(n))),
    imports: new Map([...v.imported].filter((e): e is [string, string] => e[1] !== null && defs.has(e[0]))),
    unbinds: new Set([...handlers].filter((n) => !defs.has(n) && !isLocal(n))),
    // (Python and Sage: the languages with IPython's output names; MATLAB's and Magma's translations have none)
    outputs: ipython ? new Set(OUTPUT_NAMES.filter((n) => v.outputReads.has(n))) : new Set<string>(),
    mayShow: ipython && tree.body.length > 0 && tree.body[tree.body.length - 1]._type === "Expr",
    ...(injects.size ? { injects, injectedBy } : {}),
    ...(lateReads.size ? { lateReads } : {}),
    ...(maybeReads.size ? { maybeReads } : {}),
  };
}

// The names a visit found read where the cell hasn't itself maybe bound them (the others: CellAnalysis.maybeReads).
const readSurely = (v: Visitor): string[] => [...v.refs].filter(([, rs]) => rs.some((r) => !r.maybe)).map(([n]) => n);

// Magma's translation, for the visit.  It runs each statement in a `try` of its own, whose handler reports the error: what
// follows is read as after a statement that ran, so one that sets x surely sets it for the statements below.  And it
// takes a loop's values from a call: one over a range or a list written out that isn't empty is read as over such a list.
function magmaStatements(tree: Node): void {
  const ours = (e: any, name: string): any[] | null =>
    e?._type === "Call" && e.func._type === "Attribute" && e.func.attr === name && e.func.value.id === "_m" ? e.args : null;
  const int = (e: any): bigint | null => {
    if (e?._type === "UnaryOp" && e.op._type === "USub") { const v = int(e.operand); return v === null ? null : -v; }
    return e?._type === "Constant" && typeof e.value === "bigint" ? e.value : null;
  };
  const runs = (e: any): boolean => {
    const list = ours(e, "_seq") ?? ours(e, "_set");
    if (list) return nonEmpty(list[0]);
    const [from, to, by] = (ours(e, "_range") ?? ours(e, "_to") ?? []).slice(0, 3).map(int);
    return from != null && to != null && by != null && (by > 0n ? from <= to : by < 0n && from >= to);
  };
  // (a loop's values: its own call, or the one put on _miters just before it)
  const loops = (body: Node[]): void => body.forEach((st, i) => {
    if (st._type === "FunctionDef") return;
    // (a `catch` takes every error, and runs in an `if` after the `try`, whose handler keeps the error: read as in it)
    const next = body[i + 1], kept = st._type === "Try" ? st.handlers.find((h: Node) => ours(h.body[0]?.value, "_caught")) : null;
    if (kept && next?._type === "If" && next.test._type === "Compare" && next.test.left.id === kept.body[0].targets[0].id) {
      kept.type = null;
      kept.body.push(...next.body);
      next.body = [{ _type: "Pass" }];
    }
    if (st._type === "For") {
      const put = body[i - 1]?.value;
      const from = put?._type === "Call" && put.func.attr === "append" && put.func.value.id === "_miters" ? ours(put.args[0], "_loop_iter")?.[0] : st.iter;
      if (runs(from)) st.iter = { _type: "List", elts: [{ _type: "Constant", value: 0n, kind: null }], ctx: { _type: "Load" } };
    }
    for (const k of ["body", "orelse", "finalbody"]) if (Array.isArray(st[k])) loops(st[k]);
    for (const h of st.handlers ?? []) loops(h.body);
  });
  loops(tree.body);
  for (const st of tree.body) for (const h of st._type === "Try" ? st.handlers : [])
    if (h.body.length === 1 && ours(h.body[0].value, "_report")) h.body.push({ _type: "Raise", exc: null, cause: null });
}

// (src/matlab.ts pyName: a MATLAB name that is a Python keyword is spelled _k_ and the name)
const KW = "_k_";
// MATLAB's names the translation spells another way or passes as text, not as Python names (audit B1299): a
// workspace variable named like a Python keyword (_k_lambda), assigned outside the cell's functions; the names a
// read looks up by their text ("x" in globals()). (clear x is no deletion here: backlog #5472)
function matlabNames(tree: Node): { lookups: Set<string>; keywordDefs: Set<string> } {
  const lookups = new Set<string>(), keywordDefs = new Set<string>();
  const str = (n: any): string | undefined => (n && n._type === "Constant" && typeof n.value === "string" ? n.value : undefined);
  const scan = (n: any, inFn = false): void => {
    if (!n || typeof n !== "object") return;
    if (Array.isArray(n)) return n.forEach((e) => scan(e, inFn));
    if (n._type === "FunctionDef") inFn = true;
    if (!inFn && n._type === "Name" && n.ctx?._type === "Store" && typeof n.id === "string" && n.id.startsWith(KW))
      keywordDefs.add(n.id.slice(KW.length));
    if (n._type === "Compare" && n.ops?.length === 1 && n.ops[0]?._type === "In" && n.comparators?.[0]?._type === "Call" && n.comparators[0].func?._type === "Name" && n.comparators[0].func.id === "globals") {
      const t = str(n.left);
      if (t !== undefined) lookups.add(t);
    }
    for (const k of Object.keys(n)) if (k !== "_type") scan(n[k], inFn);
  };
  scan(tree);
  return { lookups, keywordDefs };
}

// The names of `except E as x` handlers at a module's top level (through
// compound statements, not into functions, classes, lambdas or comprehensions).
function exceptNames(tree: Node): Set<string> {
  const out = new Set<string>();
  const scan = (n: any): void => {
    if (!n || typeof n !== "object") return;
    if (Array.isArray(n)) return n.forEach(scan);
    switch (n._type) {
      case "FunctionDef": case "AsyncFunctionDef": case "ClassDef": case "Lambda":
      case "ListComp": case "SetComp": case "DictComp": case "GeneratorExp":
        return;
      case "ExceptHandler":
        if (n.name) out.add(n.name);
        break;
    }
    for (const k of Object.keys(n)) if (k !== "_type") scan(n[k]);
  };
  scan(tree.body);
  return out;
}

// Methods that change their object in place (lists, dicts, sets, bytearrays,
// deques, NumPy arrays, Sage's mutable matrices and vectors).
const MUTATORS = new Set([
  "append", "extend", "insert", "pop", "popitem", "remove", "clear", "update", "add", "discard", "sort", "reverse",
  "setdefault", "appendleft", "extendleft", "popleft", "rotate", "difference_update", "intersection_update",
  "symmetric_difference_update", "fill", "resize", "put", "itemset", "partition", "byteswap", "set_immutable",
  "set_row", "set_column", "set_block", "swap_rows", "swap_columns", "rescale_row", "add_multiple_of_row",
  "add_multiple_of_column", "__setitem__", "__delitem__", "__iadd__", "__isub__", "__imul__",
]);
// Functions that change their first argument in place.
const MUTATING_FUNCTIONS = new Set(["shuffle", "heappush", "heappop", "heapify", "heapreplace", "heappushpop", "copyto", "place", "putmask"]);

// The names whose objects a module's top-level code visibly mutates (not
// inside functions or classes: those mutate when called).
function mutated(tree: Node): Set<string> {
  const out = new Set<string>();
  const root = (e: any): string | null => {
    while (e && (e._type === "Subscript" || e._type === "Attribute")) e = e.value;
    return e?._type === "Name" ? e.id : null;
  };
  const target = (t: any) => {
    if (!t) return;
    if (t._type === "Subscript" || t._type === "Attribute") {
      const n = root(t);
      if (n) out.add(n);
    } else if (t._type === "Tuple" || t._type === "List") for (const x of t.elts) target(x);
    else if (t._type === "Starred") target(t.value);
  };
  const walk = (node: any): void => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) {
      for (const x of node) walk(x);
      return;
    }
    if (typeof node._type !== "string") return;
    switch (node._type) {
      case "FunctionDef": case "AsyncFunctionDef": case "ClassDef": case "Lambda":
        // (their decorators and defaults run now)
        walk(node.decorator_list);
        walk(node.args?.defaults);
        walk(node.args?.kw_defaults);
        return;
      case "Assign": for (const t of node.targets) target(t); break;
      case "AugAssign": target(node.target); break;
      // (an annotation alone stores nothing, and its annotation is not run
      // here; its object and index are evaluated: REACT-3A97-2)
      case "AnnAssign":
        if (node.value) target(node.target);
        walk(node.value);
        walk(node.target);
        return;
      case "Delete": for (const t of node.targets) target(t); break;
      case "For": case "AsyncFor": target(node.target); break;
      case "With": case "AsyncWith": for (const it of node.items) target(it.optional_vars); break;
      case "Call": {
        const f = node.func;
        if (f?._type === "Attribute" && MUTATORS.has(f.attr)) {
          const n = root(f.value);
          if (n) out.add(n);
        }
        const fname = f?._type === "Name" ? f.id : f?._type === "Attribute" ? f.attr : null;
        if (fname && MUTATING_FUNCTIONS.has(fname) && node.args.length) {
          const n = root(node.args[0]);
          if (n) out.add(n);
        }
        break;
      }
    }
    for (const key of Object.keys(node)) if (key !== "_type") walk(node[key]);
  };
  walk(tree.body);
  return out;
}

/**
 * Rename a cell's `_` names as marimo does (`_x` -> `_cell_<id>_x`, where it
 * refers to the cell's global), in place, in pyparse's tree: then each cell's
 * `_` names are its own, though cells share the interpreter's globals.
 * `id` must be alphanumeric.  (`import *`, an error in the graph, is left.)
 */
export function mangleLocals(tree: any, id: string, opts: { sage?: boolean } = {}): void {
  try {
    const v = new Visitor("cell_" + id);
    if (opts.sage) v.injected = privateVars(tree, id);
    v.visit(tree);
  } catch (e) {
    if (!(e instanceof ImportStarError)) throw e;
  }
}
/** The prefix of a cell's renamed `_` names. */
export const localPrefix = (id: string) => `_cell_${id}_`;

// a Python identifier (of any script)
const IDENT = /^[\p{L}_][\p{L}\p{N}\p{Mn}\p{Mc}_]*$/u;

// A Sage cell's calls of var() and function() that may name private names, `var('_x y')`: they would set the global _x,
// shared by every cell.  Each is made as `__import__("_sage_expr")._cell_func("_cell_<id>", var)('_x y')`, which binds the
// cell's own _x instead, when the call returns, as Sage binds it: so an assignment's targets, evaluated after its value,
// can read it, and win over it.  Whether `var` is Sage's there is seen as it runs: one bound by any cell is called as it
// is.  In place, in pyparse's tree.  Returns the output names (`_`, `__`, `_3`) bound by each call that surely runs, a
// top-level statement's value: read after it they are the cell's own, else the interpreter's (so a call elsewhere naming
// only these is left as written).
function privateVars(tree: Node, id: string): Map<Node, string[]> {
  const bound = new Map<Node, string[]>();
  // (its names as written; null if some are only known as it runs)
  const named = (args: any[]): string[] | null => {
    const out: string[] = [];
    for (const a of args) {
      if (a._type === "Constant") { if (typeof a.value === "string") out.push(...a.value.split(/[\s,]+/).filter(Boolean)); }
      else if (a._type === "List" || a._type === "Tuple") { const some = named(a.elts); if (!some) return null; out.push(...some); }
      else return null;
    }
    return out;
  };
  const sure = new Set<Node>();
  for (const st of tree.body) if (st._type === "Expr" || st._type === "Assign" || st._type === "AnnAssign") sure.add(st.value);
  const walk = (node: any): void => {
    if (Array.isArray(node)) { for (const x of node) walk(x); return; }
    if (!node || typeof node !== "object" || typeof node._type !== "string") return;
    for (const key of Object.keys(node)) if (key !== "_type") walk(node[key]);
    if (node._type !== "Call" || node.func._type !== "Name" || (node.func.id !== "var" && node.func.id !== "function")) return;
    const names = named([...node.args, ...node.keywords.filter((k: any) => k.arg === null || k.arg === "name").map((k: any) => k.value)]);
    if (names && !names.some((n) => isLocal(n) && (sure.has(node) || !isOutputName(n)))) return;
    const { lineno, col_offset, end_lineno, end_col_offset } = node.func;
    const pos = { lineno, col_offset, end_lineno, end_col_offset }, ctx = { _type: "Load" };
    const str = (value: string) => ({ _type: "Constant", value, kind: null, ...pos });
    const lib = { _type: "Call", func: { _type: "Name", id: "__import__", ctx, ...pos }, args: [str("_sage_expr")], keywords: [], ...pos };
    node.func = { _type: "Call", func: { _type: "Attribute", value: lib, attr: "_cell_func", ctx, ...pos }, args: [str("_cell_" + id), node.func], keywords: [], ...pos };
    const outputs = (names ?? []).filter((n) => isLocal(n) && isOutputName(n));
    if (outputs.length && sure.has(node)) bound.set(node, outputs);
  };
  walk(tree.body);
  return bound;
}

// Whether a statement reads the name n (a Name loaded) before the call `call` in it returns, in Python's order of
// evaluation: an assignment's value before its targets, a dict's keys and values in pairs, a call's positional
// arguments (`*u` too) before its keywords.
function readBefore(st: Node, n: string, call: Node): boolean {
  // (true: read; false: the call returned first; undefined: neither yet)
  const walk = (e: any): boolean | undefined => {
    if (Array.isArray(e)) {
      for (const x of e) { const r = walk(x); if (r !== undefined) return r; }
      return undefined;
    }
    if (!e || typeof e !== "object" || typeof e._type !== "string") return undefined;
    if (e._type === "Name") return e.id === n && e.ctx?._type !== "Store" ? true : undefined;
    let kids: any[];
    if (e._type === "Assign" || e._type === "AnnAssign" || e._type === "AugAssign" || e._type === "NamedExpr") kids = [e.value, ...Object.keys(e).filter((k) => k !== "value" && k !== "_type").map((k) => e[k])];
    else if (e._type === "Dict") kids = e.keys.flatMap((k: any, i: number) => [k, e.values[i]]);
    else kids = Object.keys(e).filter((k) => k !== "_type").map((k) => e[k]);
    const r = walk(kids);
    return r !== undefined ? r : e === call ? false : undefined;
  };
  return walk(st) === true;
}

// A Sage cell's module-level statements in the order they run (#5466): a compound statement (if, for, while, try,
// with, match) as its header (its expressions, a loop's, with's or except's target bound by an assignment from its
// iterable, context or type, a case's pattern), then the statements of its blocks, at any depth; a def's, class's or
// lambda's body is not module level.  Each with its path, the blocks it is in ("/3/7/"): a statement whose path starts
// with an earlier one's runs whenever that one has run (a later statement of its block, or of a block inside it).
interface SageUnit { st: Node; path: string }
function sageUnits(tree: Node): SageUnit[] {
  const out: SageUnit[] = [];
  let blocks = 0;
  const pos = (n: Node) => ({ lineno: n.lineno, col_offset: n.col_offset, end_lineno: n.end_lineno, end_col_offset: n.end_col_offset });
  const expr = (e: Node | null | undefined, path: string) => { if (e) out.push({ st: { _type: "Expr", value: e, ...pos(e) }, path }); };
  const assign = (t: Node, value: Node, path: string) => out.push({ st: { _type: "Assign", targets: [t], value, type_comment: null, ...pos(value) }, path });
  const walk = (body: Node[] | undefined, path: string): void => {
    for (const st of body ?? []) {
      const block = () => `${path}${++blocks}/`;
      switch (st._type) {
        case "If": case "While": expr(st.test, path); walk(st.body, block()); walk(st.orelse, block()); break;
        case "For": case "AsyncFor": { const b = block(); assign(st.target, st.iter, b); walk(st.body, b); walk(st.orelse, block()); break; }
        case "With": case "AsyncWith": {
          const b = block();
          for (const it of st.items) it.optional_vars ? assign(it.optional_vars, it.context_expr, b) : expr(it.context_expr, b);
          walk(st.body, b);
          break;
        }
        case "Try": case "TryStar":
          walk(st.body, block());
          for (const h of st.handlers) {
            const b = block();
            if (h.name && h.type) assign({ _type: "Name", id: h.name, ctx: { _type: "Store" }, ...pos(h) }, h.type, b);
            else expr(h.type, b);
            walk(h.body, b);
          }
          walk(st.orelse, block()); walk(st.finalbody, block());
          break;
        case "Match": {
          expr(st.subject, path);
          for (const c of st.cases) {
            // (the pattern's reads and captures, and the guard, with a case of its own: the subject is read above)
            const b = block(), pass = { _type: "Pass", ...pos(st) };
            out.push({ st: { ...st, subject: { _type: "Constant", value: null, kind: null, ...pos(st) }, cases: [{ ...c, body: [pass] }] }, path: b });
            walk(c.body, b);
          }
          break;
        }
        default: out.push({ st, path });
      }
    }
  };
  walk(tree.body, "/");
  return out;
}

// The names a statement binds with `:=` where it may not be evaluated: a later operand of and/or, a branch of an
// if-expression, a comprehension's (#5466: `if False and (var := str)` binds nothing).  Not in a lambda's body.
function maybeWalrus(st: Node): Set<string> {
  const out = new Set<string>();
  const walk = (n: any, cond: boolean): void => {
    if (!n || typeof n !== "object") return;
    if (Array.isArray(n)) return n.forEach((e) => walk(e, cond));
    if (n._type === "Lambda") return;
    if (n._type === "NamedExpr" && cond && n.target._type === "Name") out.add(n.target.id);
    if (n._type === "BoolOp") return n.values.forEach((v: Node, i: number) => walk(v, cond || i > 0));
    if (n._type === "IfExp") return walk(n.test, cond), walk(n.body, true), walk(n.orelse, true);
    const comp = ["ListComp", "SetComp", "DictComp", "GeneratorExp"].includes(n._type);
    for (const k of Object.keys(n)) if (k !== "_type") walk(n[k], cond || comp);
  };
  walk(st, false);
  return out;
}

// The names a Sage cell's module-level `var("x y")`, `var("x", "y")`, `var(["x", "y"])` or `function("f")` calls
// bind in the notebook's namespace, also inside if, for, while, try, with or match blocks (#5466), with the indices in
// sageUnits of the statements that bind each, and each one's call there in `calls`: the call alone, or its value
// assigned (`a = var("u")`, `a: T = var("u")`, and the var("t") that `f(t) = ...` stands for), or the call inside
// such a statement's larger expression (`a = 1 + var("u")`, #7564); not a var or function the cell has surely bound
// itself (`binds`, each unit's) in an earlier statement or earlier in the statement, nor after a var("var").
function sageInjected(units: SageUnit[], binds: Set<string>[], calls: Map<string, Map<number, Node>>): Map<string, number[]> {
  const out = new Map<string, number[]>();
  // (the statements binding var or function: a later statement they surely ran before calls the cell's own)
  const shadows: { name: string; at: number }[] = [];
  const shadowed = (name: string, k: number) => shadows.some((s) => s.name === name && s.at < k && units[k].path.startsWith(units[s.at].path));
  units.forEach(({ st }, i) => {
    const value = st._type === "Expr" || st._type === "Assign" || st._type === "AnnAssign" ? st.value : null;
    // (var or function bound earlier in this statement, by a walrus or var("var"))
    const was = new Set<string>();
    const own = (f: string) => was.has(f) || shadowed(f, i);
    // (the call anywhere in the statement's value, `a = 1 + var("u")` or `print(var("u"))` too, #5465, where it
    // always runs: not in a lambda or comprehension, which has its own scope and may never run, nor in the operands
    // `and`, `or`, `x if c else y` or a chained comparison may skip (a constant's skips are known), #7564)
    const visit = (e: any): void => {
      if (Array.isArray(e)) return e.forEach(visit);
      if (!e || typeof e !== "object" || typeof e._type !== "string" || NO_INJECT_SCOPES.has(e._type)) return;
      if (e._type === "BoolOp") {
        for (const x of e.values) {
          visit(x);
          const t = constTruth(x);
          if (t === undefined || t === (e.op._type === "Or")) break;
        }
        return;
      }
      if (e._type === "IfExp") {
        const t = constTruth(e.test);
        return visit(t === undefined ? e.test : [e.test, t ? e.body : e.orelse]);
      }
      if (e._type === "Compare") return visit([e.left, e.comparators[0]]);
      // (a walrus binding var or function, once its value is computed: the calls after it in the statement are its;
      // the cell's later statements see it in binds, #7564)
      if (e._type === "NamedExpr") {
        visit(e.value);
        if (e.target.id === "var" || e.target.id === "function") was.add(e.target.id);
        return;
      }
      if (e._type === "Call" && e.func._type === "Name" && (e.func.id === "var" || e.func.id === "function") && !own(e.func.id)) {
        const names: string[] = [];
        let bad = false;
        for (const a of e.args) {
          if (a._type === "List" || a._type === "Tuple") {
            // (each entry of a list is one name: Sage raises ValueError for 'u v', binding nothing, #7564)
            for (const x of a.elts) if (x._type === "Constant" && typeof x.value === "string") (IDENT.test(x.value) ? names.push(x.value) : (bad = true));
          } else if (a._type === "Constant" && typeof a.value === "string") names.push(...a.value.split(/[\s,]+/).filter((n: string) => IDENT.test(n)));
        }
        if (!bad) {
          for (const n of names) {
            const at = out.get(n) ?? out.set(n, []).get(n)!;
            if (at[at.length - 1] !== i) at.push(i);
            const cs = calls.get(n) ?? calls.set(n, new Map()).get(n)!;
            if (!cs.has(i)) cs.set(i, e);
            if (n === "var" || n === "function") was.add(n), shadows.push({ name: n, at: i });
          }
        }
      }
      for (const k in e) if (k !== "_type") visit(e[k]);
    };
    visit(value);
    for (const n of binds[i]) if (n === "var" || n === "function") shadows.push({ name: n, at: i });
  });
  return out;
}
const NO_INJECT_SCOPES = new Set(["Lambda", "ListComp", "SetComp", "DictComp", "GeneratorExp"]);
// A constant's truth in Python, when it's plainly known (a bool, str, int, float, None); else undefined.
function constTruth(e: Node): boolean | undefined {
  if (e._type !== "Constant") return undefined;
  const v = e.value;
  if (typeof v === "boolean" || typeof v === "string" || typeof v === "number" || typeof v === "bigint") return !!v;
  return v && typeof v === "object" && v.name === "None" ? false : undefined;
}
