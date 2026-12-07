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
import { parse } from "../pyparse/src/index";
import { preparse } from "./sagepre";
import { magmaToPython } from "./magma";
import { matlabToPython } from "./matlab";
import { ipythonSyntax } from "./help-syntax";
import { expandMagics, codeParser } from "./magic-syntax";
import { isTranslated, type DocumentMode } from "./modes";

type Node = { _type: string; [field: string]: any };

const enum Scope {
  Module,
  Class,
  Function,
  Comprehension,
  Annotation,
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
  // (ours) names defined here only by a `:=` in a generator's body, which may
  // never run: a later read is still a read of the previous value
  lazyDefs = new Set<string>();
  // (ours) how many conditional constructs (if, loops, try with handlers, match, `and`/`or`, `a if c else b`) the
  // code being visited is inside, in this block; and, for each open branch, the names it surely assigns
  cond = 0;
  branches: Path[] = [];
  // (ours) for each construct being visited, the paths through it closed so far: what a path unbound (a handler's
  // cleanup) leaves the branch around the construct once the construct ends, not before (Codex round 1 item 6)
  closed: Path[][] = [];
  // (ours) a class body's own names (any it binds anywhere in its body): read before it binds them, they are the
  // class's or the module's, never an enclosing function's (CPython's class-scope lookup)
  classLocals: Set<string> | null = null;
  // (ours) the names a class body surely binds: by its own simple statements, not under a branch (final round 3)
  classSure: Set<string> | null = null;
  // (ours) the names only a comprehension's `:=` binds here (so far): a binding made only if its iterable isn't empty
  byComprehension = new Set<string>();
  constructor(public scope: Scope = Scope.Module) {}
}

// (ours) a path through a conditional construct: the names it surely binds, and those it unbinds and doesn't bind again
class Path extends Set<string> {
  gone = new Set<string>();
}

interface RefData {
  deleted: boolean;
  block: Block;
  parents: Block[];
  // (a `global x` statement's, which reads nothing itself)
  global?: boolean;
  // (ours: a class body's read of one of its own names before it binds it, which is the module's: no definition in an
  // enclosing function changes it)
  classGlobal?: boolean;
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
  /**
   * (ours) the defs it may not bind (only in a branch, a loop or a comprehension that may not run) and also reads:
   * where another cell surely defines one, this cell is its reader, after that cell, not a second definition
   */
  maybeDefs?: Set<string>;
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
}

const clone = (x: any): any =>
  Array.isArray(x) ? x.map(clone) : x && typeof x === "object" && typeof x._type === "string" ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, clone(v)])) : x;

class Visitor {
  blocks: Block[] = [new Block()];
  obscured: (string | null)[] = [];
  refs = new Map<string, RefData[]>();
  /** the output names read and not bound (OUTPUT_NAMES): the interpreter's */
  outputReads = new Set<string>();
  // (ours) `from __future__ import annotations` in the cell; and how deep in a parameter's annotation the visit is
  postponed = false;
  annotating = 0;
  inComprehension = false;
  // (ours) a pattern's capture names, bound only once the whole pattern matched (B1299 review 9)
  captures: string[] | null = null;
  constructor(public id: string, public strict = false) {}

  mangle(name: string, ignoreScope = false): string {
    return isLocal(name) && (this.blocks.length === 1 || ignoreScope) ? `_${this.id}${name}` : name;
  }
  isDefined(name: string): boolean {
    // (ours: a class's names are not seen from the bodies of the functions,
    // lambdas, comprehensions and classes inside it, as in Python; marimo's
    // visitor sees them)
    if (this.strict) return this.blocks.some((b) => b.defs.has(name));
    let skipClasses = false;
    for (let i = this.blocks.length - 1; i >= 0; i--) {
      const b = this.blocks[i];
      // (ours: a name bound only maybe is bound all the same after its binding in the branch being visited)
      const sure = !b.lazyDefs.has(name) || b.branches.some((r) => r.has(name));
      if (b.defs.has(name) && sure && !(skipClasses && b.scope === Scope.Class && !b.typeParams.has(name))) return true;
      if (!b.outside && i > 0) skipClasses = true;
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
  addRef(name: string, deleted: boolean, global = false, classGlobal = false): void {
    let list = this.refs.get(name);
    if (!list) this.refs.set(name, (list = []));
    // (ours: what is evaluated outside a block, as a default, is a read of
    // the block around it)
    let i = this.blocks.length - 1;
    while (!this.strict && i > 0 && this.blocks[i].outside) i--;
    const block = this.blocks[i];
    const found = list.find((r) => r.block === block);
    if (found && deleted) found.deleted = true;
    else if (!found) list.push({ deleted, block, parents: this.blocks.slice(0, i), ...(global ? { global } : {}), ...(classGlobal ? { classGlobal } : {}) });
  }
  removeRef(name: string, block: Block): void {
    // (ours: only the reads that run later, from a function's body; a class
    // body or a comprehension runs at once, before the definition)
    // (and, not strict, at the module's top level, only `global x`'s: a
    // function written before the definition may be called before it too,
    // reading the previous value; in a function, a later assignment makes
    // the name its own, as marimo has it)
    const deferred = (r: RefData) => this.strict || (block !== this.blocks[0] && !r.classGlobal) || !!r.global;
    const list = (this.refs.get(name) ?? []).filter((r) => !(r.parents.includes(block) && deferred(r)));
    if (list.length) this.refs.set(name, list);
    else this.refs.delete(name);
  }
  defineIn(name: string, kind: string, idx: number, lazy = false): void {
    const block = idx < 0 ? this.blocks[this.blocks.length + idx] : this.blocks[idx];
    // (ours: a module's or a class's name bound in a branch that may not run is not surely bound: a later read of it
    // reads the previous value too; the branch notes it, so that one bound on every path is sure after all)
    if (!this.strict && (block.scope === Scope.Module || block.scope === Scope.Class) && block.cond > 0) {
      if (!lazy) block.branches[block.branches.length - 1]?.add(name);
      lazy = true;
    } else if (!this.strict && block.scope === Scope.Module && this.current() !== block && this.current().scope === Scope.Class && this.current().cond > 0) {
      // (a class's `global x` under an if: the module's x, maybe, B1299 review 10)
      lazy = true;
    }
    // (a lazy definition marks the name lazy unless a sure one came before;
    // a sure one clears it)
    const sure = block.defs.has(name) && !block.lazyDefs.has(name);
    if (this.inComprehension && !block.defs.has(name)) block.byComprehension.add(name);
    else if (!this.inComprehension) block.byComprehension.delete(name);
    block.defs.add(name);
    if (lazy && !sure) block.lazyDefs.add(name);
    else if (!lazy) block.lazyDefs.delete(name);
    let ks = block.kinds.get(name);
    if (!ks) block.kinds.set(name, (ks = []));
    ks.push(kind);
    // a name defined at the top after being captured (def f(): print(x) / x = 0)
    // (ours: not a class's names, which the scopes inside it do not see)
    if (kind !== "method" && (this.strict || block.scope !== Scope.Class) && (this.refs.get(name) ?? []).some((r) => r.parents.includes(block))) this.removeRef(name, block);
  }
  define(name: string, kind: string): void {
    const idx = this.blocks[this.blocks.length - 1].globalNames.has(name) ? 0 : -1;
    if (kind !== "import" && (idx === 0 || this.blocks.length === 1)) this.imported.set(name, null);
    // (ours: `global x` in a function's body defines x only when it is called)
    const lazy = !this.strict && idx === 0 && this.blocks.slice(1).some((b) => (b.scope === Scope.Function && !b.outside) || b.lazy);
    this.defineIn(name, kind, idx, lazy);
  }

  // (ours) the block a statement or expression being visited belongs to: the innermost one, or for what is
  // evaluated outside a block (a default, a base), the one around it
  current(): Block {
    let i = this.blocks.length - 1;
    while (i > 0 && this.blocks[i].outside) i--;
    return this.blocks[i];
  }
  // (ours) visit what runs only if a condition holds, in a branch of its own: the names it surely binds
  branch(block: Block, nodes: unknown[] | (() => void), seed: string[] = []): Path {
    const names = new Path(seed);
    block.cond++;
    block.branches.push(names);
    if (typeof nodes === "function") nodes();
    else
      for (const n of nodes) {
        if (Array.isArray(n)) for (const x of n) this.visit(x);
        else this.visit(n);
      }
    block.branches.pop();
    block.cond--;
    block.closed[block.closed.length - 1]?.push(names);
    return names;
  }
  // (ours) a name a path through a construct just ended unbound and didn't bind again: the branch around it no longer
  // surely binds it; outside any, it is bound only maybe
  settle(block: Block, paths: Path[]): void {
    for (const p of paths)
      for (const n of p.gone) {
        if (p.has(n)) continue;
        const outer = block.branches[block.branches.length - 1];
        if (outer) {
          outer.delete(n);
          outer.gone.add(n);
        } else if (block.defs.has(n)) block.lazyDefs.add(n);
      }
  }
  // (ours) names bound on every path through a construct that goes on after it (a path whose statements end in a
  // raise, return, break or continue does not): sure in the branch around it, or, outside any, sure again
  bound(block: Block, all: Set<string>[], bodies: Node[][] = []): void {
    const paths = all.filter((_, i) => !ends(bodies[i]));
    if (!paths.length) return;
    const both = [...paths[0]].filter((n) => paths.every((p) => p.has(n)));
    const outer = block.branches[block.branches.length - 1];
    for (const n of both) {
      if (outer) outer.add(n);
      else if (block.cond === 0) block.lazyDefs.delete(n);
    }
  }
  visit_If(node: Node): void {
    if (this.strict) return this.children(node);
    const b = this.current();
    this.visit(node.test);
    // (a test `a and (x := f())`: its operands all ran where the body runs, B1299 review 3; only the walruses sure to
    // have run when the test is true, not one in an `or`'s later operand, final round 5)
    const seed = sureWalrus(node.test, true).filter((n) => b.defs.has(n));
    this.bound(b, [this.branch(b, [node.body], seed), this.branch(b, [node.orelse])], [node.body, node.orelse]);
  }
  visit_IfExp(node: Node): void {
    if (this.strict) return this.children(node);
    const b = this.current();
    this.visit(node.test);
    this.bound(b, [this.branch(b, [node.body]), this.branch(b, [node.orelse])]);
  }
  // (a loop's body, and its target, may run no time; its else is skipped by a break)
  visit_For(node: Node): void {
    if (this.strict) return this.children(node);
    const b = this.current();
    this.visit(node.iter);
    this.branch(b, [node.target, node.body]);
    // (an else runs unless a break leaves the loop: with none, its bindings are sure)
    const e = this.branch(b, [node.orelse]);
    if (!breaks(node.body)) this.bound(b, [e], [node.orelse]);
  }
  visit_AsyncFor(node: Node): void {
    this.visit_For(node);
  }
  visit_While(node: Node): void {
    if (this.strict) return this.children(node);
    const b = this.current();
    this.visit(node.test);
    this.branch(b, [node.body]);
    const e = this.branch(b, [node.orelse]);
    if (!breaks(node.body)) this.bound(b, [e], [node.orelse]);
  }
  // (an operand after the first runs only if the ones before let it)
  visit_BoolOp(node: Node): void {
    if (this.strict) return this.children(node);
    const b = this.current();
    this.visit(node.values[0]);
    this.branch(b, [node.values.slice(1)]);
  }
  // (each case runs only if its pattern matches: a name is surely bound only by every case, the last of them one
  // that always matches)
  visit_Match(node: Node): void {
    if (this.strict) return this.children(node);
    const b = this.current();
    this.visit(node.subject);
    // (a pattern that always matches binds its captures whether its guard holds or not, for the cases after it too)
    // (only the first case's: a later one is reached only when the ones before it don't match, final round 6)
    // (a later case is reached past one that always matches only when its guard failed: its captures are bound there,
    // Codex round 1 item 7)
    let seed: string[] = [];
    const paths = node.cases.map((c: Node, i: number) => {
      const path =
        i === 0 && irrefutable(c.pattern)
          ? (this.matchPattern(c.pattern), this.branch(b, () => { this.visit(c.guard); for (const st of c.body) this.visit(st); }))
          : this.branch(b, [c], seed.filter((n) => b.defs.has(n)));
      if (i > 0 && irrefutable(c.pattern)) seed = [...seed, ...captureNames(c.pattern)];
      return path;
    });
    const last = node.cases[node.cases.length - 1];
    if (last && !last.guard && irrefutable(last.pattern)) this.bound(b, paths, node.cases.map((c: Node) => c.body));
  }

  visit(node: any): void {
    if (node === null || typeof node !== "object" || typeof node._type !== "string") return;
    const f = (this as any)["visit_" + node._type];
    const b = this.strict ? null : this.current();
    b?.closed.push([]);
    if (f) f.call(this, node);
    else this.genericVisit(node);
    if (b) this.settle(b, b.closed.pop()!);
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
  genericVisit(node: Node): void {
    const t = node._type;
    // (the same order as marimo's: what differs is only what isDefined sees)
    if (t === "ClassDef" || t === "Lambda") {
      const b = new Block(t === "ClassDef" ? Scope.Class : Scope.Function);
      this.blocks.push(b);
      if (t === "ClassDef" && !this.strict) {
        b.classLocals = classLocals(node.body);
        b.classSure = classSure(node.body);
      }
      for (const p of node.type_params ?? []) this.visit(p);
      b.typeParams = new Set(b.defs);
      for (const key of this.headerKeys(node)) {
        if (key === "_type" || key === "type_params") continue;
        if (key === "body") for (const x of Array.isArray(node.body) ? node.body : [node.body]) this.visit(x);
        else this.outside([node[key]]);
      }
      this.blocks.pop();
    } else if (t === "AsyncFunctionDef" || t === "FunctionDef") {
      this.blocks.push(new Block(Scope.Function));
      for (const p of node.type_params ?? []) this.visit(p);
      for (const key of this.headerKeys(node)) {
        if (key === "_type") continue;
        if (key === "body") for (const x of node.body) this.visit(x);
        else this.outside([node[key]]);
      }
      this.blocks.pop();
    } else if ((t === "ListComp" || t === "SetComp" || t === "GeneratorExp" || t === "DictComp") && !this.strict && !this.inComprehension) {
      // (ours: a comprehension may run its body no time: a `:=` in it binds in the scope around it only maybe, but
      // surely for the rest of the comprehension, B1299 review 2)
      const target = this.current();
      this.inComprehension = true;
      this.branch(target, () => this.genericVisit(node));
      this.inComprehension = false;
    } else if (t === "ListComp" || t === "SetComp" || t === "GeneratorExp") {
      const b = new Block(Scope.Comprehension);
      b.lazy = t === "GeneratorExp";
      this.blocks.push(b);
      this.comprehensionGenerators(node.generators);
      this.visit(node.elt);
      this.blocks.pop();
    } else if (t === "DictComp") {
      this.blocks.push(new Block(Scope.Comprehension));
      this.comprehensionGenerators(node.generators);
      // (ours: the key first, as CPython since 3.8)
      if (this.strict) {
        this.visit(node.value);
        this.visit(node.key);
      } else {
        this.visit(node.key);
        this.visit(node.value);
      }
      this.blocks.pop();
    } else if ((t === "Try" || t === "TryStar") && !this.strict && node.handlers.length) {
      // (ours: the body may stop at any point, and a handler runs only then; a name is surely bound only by the body
      // (with its else) and by every handler. A handler's type is read before its name is bound; `except E as x`
      // unbinds x at the handler's end: in a class body, a later read of x is the module's again)
      const b = this.current();
      const paths = [this.branch(b, [node.body, node.orelse])];
      for (const h of node.handlers) {
        paths.push(
          this.branch(b, () => {
            this.visit(h.type);
            this.obscured.push(h.name ?? null);
            for (const s of h.body) this.visit(s);
            this.obscured.pop();
          }),
        );
      }
      this.bound(b, paths, [[...node.body, ...node.orelse], ...node.handlers.map((h: Node) => h.body)]);
      // (the class's x, if it had one, is gone once a handler binding it has run: a later read may be the module's,
      // and the branch the try is in no longer surely binds it (final round 8), nor, once their constructs end, the
      // branches around it, not a sibling arm (Codex round 1 item 6); in the finally clause after any handler, one
      // that raises too, as the handler's cleanup runs first (final round 7); after the try, not by one that raises,
      // which goes no further, B1299 review 4)
      const unbound: string[] = [];
      for (const h of node.handlers) {
        if (!h.name || b.scope !== Scope.Class || !b.defs.has(h.name)) continue;
        if (!b.lazyDefs.has(h.name)) unbound.push(h.name);
        b.lazyDefs.add(h.name);
        const r = b.branches[b.branches.length - 1];
        if (!ends(h.body) && r) {
          r.delete(h.name);
          r.gone.add(h.name);
        }
      }
      for (const s of node.finalbody) this.visit(s);
      for (const name of unbound)
        if (node.handlers.every((h: Node) => h.name !== name || ends(h.body)) && b.defs.has(name)) b.lazyDefs.delete(name);
    } else if (t === "Try" || t === "TryStar") {
      for (const s of node.body) this.visit(s);
      for (const h of node.handlers) {
        this.obscured.push(h.name ?? null);
        this.visit(h);
        this.obscured.pop();
      }
      for (const s of node.orelse) this.visit(s);
      for (const s of node.finalbody) this.visit(s);
    } else if (t === "TypeAlias") {
      this.visit(node.name);
      this.blocks.push(new Block(Scope.Annotation));
      for (const p of node.type_params ?? []) this.visit(p);
      this.visit(node.value);
      this.blocks.pop();
    } else this.children(node);
  }

  // (ours: a definition's parts in CPython's order: the decorators first, then the defaults or the bases, the return
  // annotation (lazily evaluated) last; marimo's is the fields')
  headerKeys(node: Node): string[] {
    const keys = Object.keys(node);
    if (this.strict) return keys;
    const rank = (k: string) => (k === "decorator_list" ? 0 : k === "returns" ? 3 : 2);
    return keys.sort((a, b) => rank(a) - rank(b));
  }

  // A function's or class's signature, then all of it (marimo's
  // _visit_and_get_refs; the signature is visited on a copy, as visiting
  // renames `_`-locals).
  visitDefinition(node: Node): void {
    const mock = { ...clone(node), body: [] };
    this.genericVisit(mock);
    if ((node._type === "FunctionDef" || node._type === "AsyncFunctionDef") && this.blocks[this.blocks.length - 1].scope !== Scope.Class) {
      this.blocks[this.blocks.length - 1].defs.add(node.name);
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
    // (ours: the name visitDefinition adds for the body's own reads is not a sure binding: a def under an if may not
    // run, B1299 review 10)
    const b = this.blocks[this.blocks.length - 1], had = b.defs.has(node.name);
    this.visitDefinition(node);
    if (!this.strict && !had) b.defs.delete(node.name);
    this.define(node.name, this.blocks[this.blocks.length - 1].scope === Scope.Class ? "method" : "function");
  }
  visit_AsyncFunctionDef(node: Node): void {
    this.visit_FunctionDef(node);
  }
  visit_arg(node: Node): void {
    node.arg = this.mangle(node.arg);
    this.define(node.arg, "variable");
    if (node.annotation) this.visit(node.annotation);
  }
  visit_arguments(node: Node): void {
    if (!this.strict) {
      // (ours: the positional defaults before the keyword-only ones, as CPython evaluates them; the annotations
      // (evaluated lazily, in a scope of their own) before any parameter is bound, as they never see the parameters)
      for (const v of node.defaults) if (v) this.visit(v);
      for (const v of node.kw_defaults) if (v) this.visit(v);
      const all = [...node.posonlyargs, ...node.args, node.vararg, ...node.kwonlyargs, node.kwarg].filter(Boolean);
      // (none evaluated under `from __future__ import annotations`; a method's are evaluated when asked for, after its
      // class is made, so they see any name the class binds, B1299 review 6)
      if (!this.postponed) {
        this.annotating++;
        for (const a of all) if (a.annotation) this.visit(a.annotation);
        this.annotating--;
      }
      for (const a of all) {
        a.arg = this.mangle(a.arg);
        this.define(a.arg, "variable");
      }
      return;
    }
    for (const v of node.kw_defaults) if (v) this.visit(v);
    for (const v of node.defaults) if (v) this.visit(v);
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
    // (ours: `x += 1` reads x first, before the value, as Python does; marimo counts only the definition, so a cell
    // redefining x this way would not depend on the cell it reads x from)
    const t = node.target;
    if (!this.strict && t._type === "Name" && !this.obscured.includes(t.id) && !isLocal(t.id) && this.classOwn(t.id)) {
      // (a class body's own name, read before the class binds it: the module's, B1299 review 13)
      if (!this.blocks[0].defs.has(t.id) || this.blocks[0].lazyDefs.has(t.id)) this.addRef(t.id, false, false, true);
    } else if (!this.strict && t._type === "Name" && !this.obscured.includes(t.id) && !isLocal(t.id) && !this.isDefined(t.id)) this.addRef(t.id, false);
    // (ours: a subscript's or attribute's object, and the subscript's index, are evaluated before the value, B1299
    // review 13)
    if (!this.strict && (t._type === "Subscript" || t._type === "Attribute")) {
      this.visit(t.value);
      if (t._type === "Subscript") this.visit(t.slice);
      // (and not again: the store into an item or an attribute binds no name, and a second visit would mangle a
      // private name the index binds twice, `a[(_i := 1)] += 2`'s `_i` another name than the cell's, final round 2)
      this.visit(node.value);
      return;
    }
    this.visit(node.value);
    this.visit(node.target);
  }
  visit_AnnAssign(node: Node): void {
    if (node.value) this.visit(node.value);
    const t = node.target;
    // (ours: the annotation is evaluated only for a simple name at a module's
    // or a class's top level, when asked for (a reference all the same);
    // never in a function, nor for any other target: REACT-3A97-1)
    if (this.strict || (node.simple && t._type === "Name" && this.blocks[this.blocks.length - 1].scope !== Scope.Function)) this.visit(node.annotation);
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
  // (the first iterable is evaluated outside)
  comprehensionGenerators(gens: Node[]): void {
    gens.forEach((g, i) => {
      if (i) return this.visit(g);
      this.outside([g.iter]);
      this.visit(g.target);
      for (const c of g.ifs) this.visit(c);
    });
  }
  visit_comprehension(node: Node): void {
    this.visit(node.iter);
    this.visit(node.target);
    for (const c of node.ifs) this.visit(c);
  }
  visit_NamedExpr(node: Node): void {
    this.visit(node.value);
    if (this.blocks[this.blocks.length - 1].scope === Scope.Comprehension && node.target._type === "Name") {
      for (let i = this.blocks.length - 1; i >= 0; i--) {
        // (ours: a comprehension in a default or a base binds in the scope that evaluates it, around the block)
        if (!this.strict && i > 0 && this.blocks[i].outside && this.blocks[i].scope !== Scope.Comprehension) continue;
        if (this.blocks[i].scope !== Scope.Comprehension) {
          // (ours: `global x` in that function: the module's x, defined when it is called)
          if (!this.strict && i > 0 && this.blocks[i].globalNames.has(node.target.id)) {
            this.imported.set(node.target.id, null);
            this.defineIn(node.target.id, "variable", 0, true);
            break;
          }
          node.target.id = this.mangle(node.target.id, i === 0);
          // (ours: no longer bound by an import)
          if (i === 0 && !this.strict) this.imported.set(node.target.id, null);
          const lazy = !this.strict && this.blocks.slice(i + 1).some((b) => b.lazy);
          this.defineIn(node.target.id, "variable", i, lazy);
          break;
        }
      }
    } else this.visit(node.target);
  }
  visit_Name(node: Node): void {
    if (this.obscured.includes(node.id)) return;
    const ctx = node.ctx?._type;
    // (ours: a `:=` in what is evaluated outside a block, a default or a
    // base, binds in the scope around it)
    let at = this.blocks.length - 1;
    while (!this.strict && ctx === "Store" && at > 0 && this.blocks[at].outside) at--;
    // (`global x` there: the module's)
    if (at > 0 && at < this.blocks.length - 1 && this.blocks[at].globalNames.has(node.id)) at = 0;
    if (ctx === "Store" && at < this.blocks.length - 1) {
      node.id = this.mangle(node.id, at === 0);
      if (at === 0) this.imported.set(node.id, null);
      this.defineIn(node.id, "variable", at);
    } else if (ctx === "Store") {
      node.id = this.mangle(node.id);
      this.define(node.id, "variable");
    } else if (ctx === "Load" && !this.strict && this.annotating && this.blocks.some((b) => b.scope === Scope.Class && b.classSure?.has(node.id))) {
      // (ours: a method's annotation, evaluated after its class is made: a name the class binds is the class's)
    } else if (ctx === "Load" && !this.strict && !isLocal(node.id) && this.current().globalNames.has(node.id) && this.blocks.length > 1) {
      // (ours: `global x` in this function: the module's x, whatever an enclosing function binds, B1299 review 1)
      if (!this.blocks[0].defs.has(node.id) || this.blocks[0].lazyDefs.has(node.id)) this.addRef(node.id, false);
    } else if (ctx === "Load" && !this.strict && !isLocal(node.id) && this.classOwn(node.id)) {
      // (ours: a class body's own name read before the class binds it: the module's, whatever a function around binds)
      if (!this.blocks[0].defs.has(node.id) || this.blocks[0].lazyDefs.has(node.id)) this.addRef(node.id, false, false, true);
    } else if (ctx === "Load" && !this.isDefined(node.id) && !isLocal(node.id)) {
      // (`___`, not private by marimo's rule: an output name, the interpreter's, never a reference)
      if (node.id === "___") this.outputReads.add(node.id);
      else this.addRef(node.id, false);
    } else if (ctx === "Del" && !this.isDefined(node.id) && !(!this.strict && this.current().defs.has(node.id)) && !isLocal(node.id)) {
      // (ours: `del x` of a name the cell may have bound, as in a branch, is the cell's own, as before)
      this.addRef(node.id, true);
    } else if (!this.strict && ctx === "Del" && this.blocks[this.blocks.length - 1].scope === Scope.Class && !this.blocks[this.blocks.length - 1].outside) {
      // (ours: in a class body, `del x` of the class's x: later reads of x
      // are the global's again; and the branch it is in no longer binds it, nor, once their constructs end, those
      // around it)
      const cb = this.blocks[this.blocks.length - 1];
      cb.defs.delete(node.id);
      const r = cb.branches[cb.branches.length - 1];
      if (r) {
        r.delete(node.id);
        r.gone.add(node.id);
      }
    } else if (isLocal(node.id)) {
      // a local resolves against the top-level block (marimo's mangling)
      const mangled = this.mangle(node.id, true);
      // (ours: a class's names are not seen from the functions inside it, as isDefined)
      let skipClasses = false;
      for (let i = this.blocks.length - 1; i >= 0; i--) {
        const b = this.blocks[i];
        if (i === 0) {
          if (b.defs.has(mangled) || (!b.defs.has(node.id) && !isOutputName(node.id))) node.id = mangled;
          else if (ctx === "Load" && !b.defs.has(node.id) && OUTPUT_NAMES.includes(node.id)) this.outputReads.add(node.id);
        } else if (b.defs.has(node.id) && !(skipClasses && b.scope === Scope.Class && !b.typeParams.has(node.id))) break;
        if (!this.strict && !b.outside && i > 0) skipClasses = true;
      }
    }
  }
  // (ours) whether the class body being visited binds `name` somewhere and has not bound it yet
  classOwn(name: string): boolean {
    const b = this.current();
    const bound = b.defs.has(name) && (!b.lazyDefs.has(name) || b.branches.some((r) => r.has(name)));
    return b.scope === Scope.Class && !!b.classLocals?.has(name) && !bound && !b.typeParams.has(name);
  }
  visit_Global(node: Node): void {
    node.names = node.names.map((n: string) => this.mangle(n, true));
    for (const n of node.names) {
      this.blocks[this.blocks.length - 1].globalNames.add(n);
      // (ours: a declaration reads nothing; a read or an augmented assignment after it is the reference)
      if (this.strict && !this.blocks[0].defs.has(n)) this.addRef(n, false, true);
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
  // (ours: each key, then its value, in order, as CPython evaluates a display; marimo's are the keys, then the values)
  visit_Dict(node: Node): void {
    if (this.strict) return this.children(node);
    node.keys.forEach((k: Node | null, i: number) => {
      if (k) this.visit(k);
      this.visit(node.values[i]);
    });
  }
  // (ours) a capture's name: bound once the whole pattern has matched, after every read it makes
  capture(node: Node, key: string): void {
    node[key] = this.mangle(node[key]);
    if (this.captures) this.captures.push(node[key]);
    else this.define(node[key], "variable");
  }
  // (ours) a pattern: what it reads, then its captures
  matchPattern(pattern: Node): void {
    const outer = this.captures;
    this.captures = [];
    this.visit(pattern);
    const names = this.captures;
    this.captures = outer;
    for (const n of names) this.define(n, "variable");
  }
  visit_match_case(node: Node): void {
    if (this.strict) return this.children(node);
    this.matchPattern(node.pattern);
    this.visit(node.guard);
    for (const st of node.body) this.visit(st);
  }
  visit_MatchAs(node: Node): void {
    // (ours: the pattern is matched, reading what it reads, before the capture binds its name)
    if (!this.strict) {
      if (node.pattern) this.visit(node.pattern);
      if (node.name != null) this.capture(node, "name");
      return;
    }
    if (node.name != null) {
      node.name = this.mangle(node.name);
      this.define(node.name, "variable");
    }
    if (node.pattern) this.visit(node.pattern);
  }
  visit_MatchMapping(node: Node): void {
    // (ours: the keys and the values' patterns before the rest's name is bound)
    if (!this.strict) {
      for (const k of node.keys) this.visit(k);
      for (const p of node.patterns) this.visit(p);
      if (node.rest != null) this.capture(node, "rest");
      return;
    }
    if (node.rest != null) {
      node.rest = this.mangle(node.rest);
      this.define(node.rest, "variable");
    }
    for (const k of node.keys) this.visit(k);
    for (const p of node.patterns) this.visit(p);
  }
  visit_MatchStar(node: Node): void {
    if (!this.strict && node.name != null) return this.capture(node, "name");
    if (node.name != null) {
      node.name = this.mangle(node.name);
      this.define(node.name, "variable");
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
 * compile_cell computes them.  Sage cells are analyzed after preparsing, and
 * Magma cells after translation to Python, as they run.  In Sage, a top-level
 * `var('x y')` (or `function('f')`) defines its names, as running it does.
 */
export function analyzeCell(source: string, cellId = "c", opts: { mode?: DocumentMode; strict?: boolean } = {}): CellAnalysis {
  // (R, lib/_rill: no def/use analysis yet, and R is never parsed as Python: the cell defines and reads nothing the
  // graph sees, so cells run in page order and nothing reruns on its account; an R notebook is not reactive)
  if (opts.mode === "r") return { defs: new Set(), refs: new Set(), deleted: new Set(), mutations: new Set(), imports: new Map(), unbinds: new Set(), outputs: new Set() };
  // (marimo: some frontends send non-breaking spaces)
  source = source.replaceAll(" ", " ");
  // (IPython's obj? help lines and magics, as the notebook runs them: the
  // code %time and %timeit run is in the tree, %timeit's in its own function)
  const ipython = !isTranslated(opts.mode);
  if (ipython) source = ipythonSyntax(source, opts.mode === "sage");
  if (opts.mode === "sage") source = preparse(source);
  // (the translation's `from _magma import *` brings Magma's functions, not the notebook's names)
  else if (opts.mode === "magma") source = magmaToPython(source, "<cell>").replace(/^from _magma import \*\n/, "");
  // (MATLAB's translation, in cell mode: its two first lines are the runtime's,
  // and its own names (_m, _L, temporaries) start with _, the cell's own)
  else if (opts.mode === "matlab") source = matlabToPython(source, "<cell>", { cell: true }).replace(/^import _matlab as _m\n_m\.begin\([^\n]*\)\n/, "");
  const tree = parse(source, "exec") as Node;
  if (ipython) expandMagics(tree, codeParser(opts.mode === "sage"));
  const handlers = exceptNames(tree, !!opts.strict);
  // (strict: exactly marimo's analysis, without our corrections for Python's
  // scoping: class scopes, defaults, `x += 1`, `del` in a class body)
  const v = new Visitor("cell_" + cellId, !!opts.strict);
  v.postponed = !opts.strict && tree.body.some((st: Node) => st._type === "ImportFrom" && st.module === "__future__" && st.names.some((a: Node) => a.name === "annotations"));
  v.visit(tree);
  const top = v.blocks[0];
  // (a cell that binds var or function itself calls its own, which binds nothing)
  const injectedAt = opts.mode === "sage" ? sageInjected(tree) : new Map<string, number>();
  const injected = [...injectedAt.keys()];
  const defs = new Set([...top.defs].filter((n) => !isLocal(n)));
  // (the names only var() or function() binds: soft definitions, which yield to an ordinary one in another cell and
  // never conflict with each other: src/notebook-graph.ts)
  const injects = new Set<string>();
  const maybeDefs = new Set<string>();
  for (const n of injected) {
    // (a private _x of var('_x') is the cell's own: privateVars)
    if (isLocal(n)) continue;
    if (!defs.has(n)) injects.add(n);
    defs.add(n);
  }
  // (an injected name is the cell's own only after its var() runs: a read before it, or in the var() statement
  // itself (its arguments), is the earlier provider's.  Each statement up to the last var() read on its own, as
  // Python scopes it (a comprehension's own u isn't a read): linear)
  const readEarly = new Set<string>();
  if (injectedAt.size) {
    // (a loop, not a spread: a cell may bind any number of names)
    let last = 0;
    const seen = new Set<string>(), at = new Map<number, string[]>();
    for (const [n, i] of injectedAt) { (at.get(i) ?? at.set(i, []).get(i)!).push(n); if (i > last) last = i; }
    for (let i = 0; i <= last; i++) {
      const sv = new Visitor("cell_" + cellId, !!opts.strict);
      sv.visit({ _type: "Module", body: [tree.body[i]], type_ignores: [] });
      for (const n of sv.refs.keys()) seen.add(n);
      for (const n of at.get(i) ?? []) if (seen.has(n)) readEarly.add(n);
    }
  }
  const refs = new Set([...v.refs.keys()].filter((n) => !injectedAt.has(n) || readEarly.has(n)));
  if (opts.mode === "matlab") {
    // (MATLAB's ans is every bare expression's value: no cell's to share; and
    // the translation's own machinery reads globals(), locals(), BaseException)
    defs.delete("ans");
    for (const n of ["ans", "globals", "locals", "BaseException"]) refs.delete(n);
  }
  // (only a comprehension's: a name a branch or a loop may bind stays a definition, scoped in page order as plain
  // Python runs it, Codex round 1 items 1-3)
  if (!opts.strict) for (const n of top.lazyDefs) if (defs.has(n) && refs.has(n) && top.byComprehension.has(n)) maybeDefs.add(n);
  return {
    defs,
    refs,
    deleted: new Set([...v.refs].filter(([, rs]) => rs.some((r) => r.deleted)).map(([n]) => n)),
    mutations: new Set([...mutated(tree)].filter((n) => refs.has(n) && !defs.has(n))),
    imports: new Map([...v.imported].filter((e): e is [string, string] => e[1] !== null && defs.has(e[0]))),
    unbinds: new Set([...handlers].filter((n) => !defs.has(n) && !isLocal(n))),
    // (ours) the defs the cell may not bind (a branch's, an empty loop's or comprehension's) and reads too: where
    // a cell below it surely defines one, this cell reads it from there (final round 1)
    ...(maybeDefs.size ? { maybeDefs } : {}),
    // (Python and Sage: the languages with IPython's output names; MATLAB's and Magma's translations have none)
    outputs: ipython ? new Set(OUTPUT_NAMES.filter((n) => v.outputReads.has(n))) : new Set<string>(),
    mayShow: ipython && tree.body.length > 0 && tree.body[tree.body.length - 1]._type === "Expr",
    ...(injects.size ? { injects } : {}),
  };
}

// Whether a match pattern always matches: a capture or `_`, alone, under `as`, or among an or-pattern's alternatives.
function irrefutable(p: Node | null | undefined): boolean {
  if (!p) return false;
  if (p._type === "MatchAs") return !p.pattern || irrefutable(p.pattern);
  if (p._type === "MatchOr") return p.patterns.some(irrefutable);
  return false;
}
// The names a match pattern captures (an or-pattern's alternatives all bind the same ones).
function captureNames(p: any): string[] {
  if (!p || typeof p !== "object") return [];
  if (Array.isArray(p)) return p.flatMap(captureNames);
  if (p._type === "MatchOr") return captureNames(p.patterns[0]);
  const own = (p._type === "MatchAs" || p._type === "MatchStar") && p.name ? [p.name] : p._type === "MatchMapping" && p.rest ? [p.rest] : [];
  return [...own, ...Object.keys(p).filter((k) => k !== "_type").flatMap((k) => captureNames(p[k]))];
}
// Whether a loop body has a break of its own (not in loops, functions or classes nested in it).
function breaks(body: Node[]): boolean {
  const scan = (n: any): boolean => {
    if (!n || typeof n !== "object") return false;
    if (Array.isArray(n)) return n.some(scan);
    if (n._type === "Break") return true;
    if (["For", "AsyncFor", "While", "FunctionDef", "AsyncFunctionDef", "ClassDef", "Lambda"].includes(n._type)) return n._type === "For" || n._type === "AsyncFor" || n._type === "While" ? scan(n.orelse) : false;
    return Object.keys(n).some((k) => k !== "_type" && scan(n[k]));
  };
  return scan(body);
}
// Whether statements never go on after their end: the last one raises, returns, breaks or continues, or is an if
// whose two arms both end so.
function ends(body: Node[] | undefined): boolean {
  if (!body?.length) return false;
  const last = body[body.length - 1];
  if (["Raise", "Return", "Break", "Continue"].includes(last._type)) return true;
  return last._type === "If" && ends(last.body) && ends(last.orelse);
}
// The names `:=` surely binds when an expression is evaluated (truthy: and its value is true): every operand of an
// `and` that is true, only the first of an `or`'s, an if-expression's test, nothing in lambdas and comprehensions.
function sureWalrus(n: any, truthy = false): string[] {
  if (!n || typeof n !== "object") return [];
  if (Array.isArray(n)) return n.flatMap((m) => sureWalrus(m));
  switch (n._type) {
    case "NamedExpr":
      return [...(n.target?._type === "Name" ? [n.target.id] : []), ...sureWalrus(n.value)];
    case "BoolOp":
      return truthy && n.op._type === "And" ? n.values.flatMap((v: any) => sureWalrus(v, true)) : sureWalrus(n.values[0]);
    case "UnaryOp":
      return sureWalrus(n.operand);
    case "IfExp":
      return sureWalrus(n.test);
    case "Lambda": case "ListComp": case "SetComp": case "DictComp": case "GeneratorExp":
      return [];
  }
  return Object.keys(n).filter((k) => k !== "_type").flatMap((k) => sureWalrus(n[k]));
}
// The names a class body binds (CPython's class locals): what it assigns, deletes, defines, imports or captures, at
// its own level (into the parts of nested definitions evaluated there, not their bodies), less its `global` and
// `nonlocal` names.
// The names a class body surely binds: its own simple statements' (assignments, definitions, imports), at its top
// level or in every arm of an if that goes on after it (Codex round 1 item 5); not a loop's, a try's, a with's (whose
// manager may suppress what stops it) or a match's, which may not run.
function classSure(body: Node[]): Set<string> {
  const out = new Set<string>();
  const target = (t: any): void => {
    if (!t) return;
    if (t._type === "Name") out.add(t.id);
    else if (t._type === "Tuple" || t._type === "List") t.elts.forEach(target);
    else if (t._type === "Starred") target(t.value);
  };
  for (const st of body) {
    if (st._type === "Assign") st.targets.forEach(target);
    else if ((st._type === "AnnAssign" && st.value) || st._type === "AugAssign") target(st.target);
    else if (["FunctionDef", "AsyncFunctionDef", "ClassDef"].includes(st._type)) out.add(st.name);
    else if (st._type === "Import" || st._type === "ImportFrom") {
      for (const a of st.names) if (a.name !== "*") out.add(a.asname ?? a.name.split(".")[0]);
    } else if (st._type === "If") {
      const arms = [st.body, st.orelse].filter((a: Node[]) => !ends(a)).map(classSure);
      if (arms.length) for (const n of arms[0]) if (arms.every((a) => a.has(n))) out.add(n);
    }
  }
  return out;
}
function classLocals(body: Node[]): Set<string> {
  const out = new Set<string>();
  const declared = new Set<string>();
  const scan = (n: any): void => {
    if (!n || typeof n !== "object") return;
    if (Array.isArray(n)) return n.forEach(scan);
    switch (n._type) {
      case "Name":
        if (n.ctx?._type === "Store" || n.ctx?._type === "Del") out.add(n.id);
        return;
      case "FunctionDef": case "AsyncFunctionDef":
        out.add(n.name);
        scan(n.decorator_list);
        scan(n.args?.defaults);
        scan(n.args?.kw_defaults);
        return;
      case "ClassDef":
        out.add(n.name);
        scan(n.decorator_list);
        scan(n.bases);
        scan(n.keywords);
        return;
      case "Lambda":
        scan(n.args?.defaults);
        scan(n.args?.kw_defaults);
        return;
      case "ListComp": case "SetComp": case "DictComp": case "GeneratorExp":
        scan(n.generators?.[0]?.iter);
        return;
      case "Import": case "ImportFrom":
        for (const a of n.names) out.add(a.asname ?? a.name.split(".")[0]);
        return;
      case "ExceptHandler": case "MatchAs": case "MatchStar":
        if (n.name) out.add(n.name);
        break;
      case "MatchMapping":
        if (n.rest) out.add(n.rest);
        break;
      case "Global": case "Nonlocal":
        for (const x of n.names) declared.add(x);
        return;
    }
    for (const k of Object.keys(n)) if (k !== "_type") scan(n[k]);
  };
  scan(body);
  for (const x of declared) out.delete(x);
  return out;
}

// The names of `except E as x` handlers at a module's top level (through
// compound statements, not into functions, classes, lambdas or comprehensions);
// and (ours, not strict) those of a top-level function's handlers whose name it declares `global`, when the cell calls
// it at its top level (`f()`): they unbind the module's name.
function exceptNames(tree: Node, strict = false): Set<string> {
  const out = new Set<string>();
  // (the names the cell's top level calls, outside its functions and classes)
  const called = new Set<string>();
  const calls = (n: any): void => {
    if (!n || typeof n !== "object") return;
    if (Array.isArray(n)) return n.forEach(calls);
    if (["FunctionDef", "AsyncFunctionDef", "ClassDef", "Lambda"].includes(n._type)) return;
    // (nor one that may not run: an `and`'s or `or`'s later operands, an if-expression's arms, a comprehension's body
    // after its first iterable, Codex round 1 item 8)
    if (n._type === "BoolOp") return calls(n.values[0]);
    if (n._type === "IfExp") return calls(n.test);
    if (["ListComp", "SetComp", "DictComp", "GeneratorExp"].includes(n._type)) return calls(n.generators?.[0]?.iter);
    if (n._type === "Call" && n.func?._type === "Name") called.add(n.func.id);
    for (const k of Object.keys(n)) if (k !== "_type") calls(n[k]);
  };
  // (only the calls a simple top-level statement makes, surely: not one under an if, a loop, a try, a with or a
  // match, which may not run, final round 4)
  for (const st of tree.body ?? []) if (!["If", "For", "AsyncFor", "While", "Try", "TryStar", "With", "AsyncWith", "Match"].includes(st._type)) calls(st);
  const scan = (n: any, globals: Set<string> | null): void => {
    if (!n || typeof n !== "object") return;
    if (Array.isArray(n)) return n.forEach((x) => scan(x, globals));
    switch (n._type) {
      case "FunctionDef": case "AsyncFunctionDef": {
        const g = new Set<string>();
        const decl = (m: any): void => {
          if (!m || typeof m !== "object") return;
          if (Array.isArray(m)) return m.forEach(decl);
          if (m._type === "Global") for (const x of m.names) g.add(x);
          else if (["FunctionDef", "AsyncFunctionDef", "ClassDef", "Lambda"].includes(m._type)) return;
          for (const k of Object.keys(m)) if (k !== "_type") decl(m[k]);
        };
        decl(n.body);
        if (!strict && !globals && g.size && called.has(n.name)) scan(n.body, g);
        return;
      }
      case "ClassDef": case "Lambda":
      case "ListComp": case "SetComp": case "DictComp": case "GeneratorExp":
        return;
      case "ExceptHandler":
        if (n.name && (!globals || globals.has(n.name))) out.add(n.name);
        break;
    }
    for (const k of Object.keys(n)) if (k !== "_type") scan(n[k], globals);
  };
  scan(tree.body, null);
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
    if (opts.sage) privateVars(tree);
    const v = new Visitor("cell_" + id);
    v.visit(tree);
  } catch (e) {
    if (!(e instanceof ImportStarError)) throw e;
  }
}
/** The prefix of a cell's renamed `_` names. */
export const localPrefix = (id: string) => `_cell_${id}_`;

// a Python identifier (of any script)
const IDENT = /^[\p{L}_][\p{L}\p{N}\p{Mn}\p{Mc}_]*$/u;

// A Sage cell's top-level `var('_x ...')` naming private names: it would set
// the global _x, shared by every cell; as `_x, ... = SR.var('_x ...')` (which
// sets no global) it binds the cell's own _x, renamed as the cell's other
// private names are.  In place, in pyparse's tree.
function privateVars(tree: Node): void {
  // (a var the cell binds itself, from that statement on, is the cell's own: not rewritten)
  let shadowed = false;
  tree.body = tree.body.flatMap((st: any) => {
    const was = shadowed;
    if (topBinds(st).has("var")) shadowed = true;
    // (the call alone, or its value assigned: the private names bound too, as the cell's own)
    const call = st._type === "Expr" || st._type === "Assign" || (st._type === "AnnAssign" && st.value) ? st.value : null;
    if (was || call?._type !== "Call" || call.func._type !== "Name" || call.func.id !== "var" || !call.args.length) return [st];
    if (!call.args.every((a: any) => a._type === "Constant" && typeof a.value === "string")) return [st];
    const names = call.args.flatMap((a: any) => a.value.split(/[\s,]+/).filter(Boolean));
    if (!names.some(isLocal) || !names.every((n: string) => IDENT.test(n))) return [st];
    const pos = { lineno: st.lineno, col_offset: st.col_offset, end_lineno: st.end_lineno, end_col_offset: st.end_col_offset };
    const name = (id: string) => ({ _type: "Name", id, ctx: { _type: "Store" }, ...pos });
    const target = names.length === 1 ? name(names[0]) : { _type: "Tuple", elts: names.map(name), ctx: { _type: "Store" }, ...pos };
    const func = { _type: "Attribute", value: { _type: "Name", id: "SR", ctx: { _type: "Load" }, ...pos }, attr: "var", ctx: { _type: "Load" }, ...pos };
    // (one string: SR.var('a b') gives a tuple for several names; keywords
    // such as domain= kept)
    const arg = { _type: "Constant", value: names.join(" "), kind: null, ...pos };
    const value = { ...call, func, args: [arg] };
    // (annotated: the names bound first, then the annotated target from them, its annotation kept)
    if (st._type === "AnnAssign") {
      const load = (id: string) => ({ _type: "Name", id, ctx: { _type: "Load" }, ...pos });
      const got = names.length === 1 ? load(names[0]) : { _type: "Tuple", elts: names.map(load), ctx: { _type: "Load" }, ...pos };
      return [{ _type: "Assign", targets: [target], value, type_comment: null, ...pos }, { ...st, value: got }];
    }
    const targets = st._type === "Assign" ? [...st.targets, target] : [target];
    return [{ _type: "Assign", targets, value, type_comment: null, ...pos }];
  });
}

// The names a top-level statement binds itself (assignments, definitions, imports): enough to see a cell's own var
// or function, from the statement that binds it on.
function topBinds(st: Node): Set<string> {
  const out = new Set<string>();
  const target = (t: Node): void => {
    if (!t) return;
    if (t._type === "Name") out.add(t.id);
    else if (t._type === "Tuple" || t._type === "List") t.elts.forEach(target);
    else if (t._type === "Starred") target(t.value);
  };
  if (st._type === "Assign") st.targets.forEach(target);
  else if (st._type === "AnnAssign" || st._type === "AugAssign") target(st.target);
  else if (st._type === "FunctionDef" || st._type === "AsyncFunctionDef" || st._type === "ClassDef") out.add(st.name);
  else if (st._type === "Import" || st._type === "ImportFrom") for (const a of st.names) out.add(a.asname ?? a.name.split(".")[0]);
  else if (st._type === "For" || st._type === "AsyncFor") target(st.target);
  return out;
}

// The names a Sage cell's top-level `var("x y")`, `var("x", "y")`, `var(["x", "y"])` or `function("f")` statements
// bind in the notebook's namespace, with the index of the first statement that binds each: the call alone, or its
// value assigned (`a = var("u")`, `a: T = var("u")`, and f(t) = ...'s preparsed `__tmp__ = var("t")`); not a var or
// function the cell has bound itself in an earlier statement.
function sageInjected(tree: Node): Map<string, number> {
  const out = new Map<string, number>();
  // (a var or function the cell binds itself, from that statement on: its own, binding nothing)
  const shadowed = new Set<string>();
  tree.body.forEach((st: Node, i: number) => {
    const call = st._type === "Expr" || st._type === "Assign" || st._type === "AnnAssign" ? st.value : null;
    const was = new Set(shadowed);
    for (const n of topBinds(st)) if (n === "var" || n === "function") shadowed.add(n);
    if (call?._type !== "Call" || call.func._type !== "Name" || !["var", "function"].includes(call.func.id) || was.has(call.func.id)) return;
    const strs = call.args.flatMap((a: Node) => (a._type === "List" || a._type === "Tuple" ? a.elts : [a]));
    for (const a of strs) {
      if (a._type !== "Constant" || typeof a.value !== "string") continue;
      for (const n of a.value.split(/[\s,]+/)) if (IDENT.test(n) && !out.has(n)) out.set(n, i);
    }
  });
  return out;
}
