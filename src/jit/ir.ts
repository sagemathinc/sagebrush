// The JIT's typed IR (design/jit.md §2): what every language's lowering produces and what the shared type inference,
// rollback and code generation consume.  SSA over a control-flow graph of basic blocks, with block parameters in place
// of phi nodes: a branch passes one value per parameter of its target.
//
// Types are plain objects with a canonical key (`tyKey`), so two equal types compare equal by key; a value's type is
// null until inference (src/jit/infer.ts) fills it.  Indexing in the IR is 0-based: each lowering converts its
// language's base and emits the bounds checks its language requires (design/jit.md §2.1).

// ------------------------------------------------------------------ types

/** A scalar's machine representation. */
export type Rep =
  | "int" // an unbounded integer: a JS number within ±(2^53−1), a BigInt past it (design/jit.md §4.4)
  | "f64" | "f32" | "c128" | "bool"
  | "i8" | "i16" | "i32" | "i64" | "u8" | "u16" | "u32" | "u64";

/**
 * A scalar: its representation, the language-level class it boxes back to (`box`: "py" for a Python int, float or
 * bool, "np" for a NumPy scalar, and so on: the contract's to name), and whether it may be the language's NA
 * (R, design/jit.md §4.3).
 */
export interface ScalarTy { k: "scalar"; rep: Rep; box: string; na?: true }
/** A dense array of rank 1-3, C or Fortran order, of scalars of one type. */
export interface ArrTy { k: "arr"; el: ScalarTy; rank: 1 | 2 | 3; layout: "C" | "F" }
export interface TupleTy { k: "tuple"; els: Ty[] }
/** A value of one of several scalar types, its current one carried in a tag at run time. */
export interface UnionTy { k: "union"; members: ScalarTy[] }
export interface NoneTy { k: "none" }
/** Any other value: boxed, as the runtime holds it; reached only through `callRuntime`. */
export interface OpaqueTy { k: "opaque" }
export type Ty = ScalarTy | ArrTy | TupleTy | UnionTy | NoneTy | OpaqueTy;

// (a box name is a plain identifier, so the key "rep:box" with "?" for NA names one type: Codex review of #6544)
const BOX = /^[a-z][a-z0-9_]*$/;
export const scalar = (rep: Rep, box: string, na = false): ScalarTy => {
  if (!BOX.test(box)) throw new Error(`a scalar's box is an identifier, not ${JSON.stringify(box)}`);
  return na ? { k: "scalar", rep, box, na: true } : { k: "scalar", rep, box };
};
export const arr = (el: ScalarTy, rank: 1 | 2 | 3, layout: "C" | "F" = "C"): ArrTy => ({ k: "arr", el, rank, layout });
export const tuple = (els: Ty[]): TupleTy => ({ k: "tuple", els });
export const NONE: NoneTy = { k: "none" };
export const OPAQUE: OpaqueTy = { k: "opaque" };

/** A type's canonical key: equal types, equal keys. */
export function tyKey(t: Ty): string {
  switch (t.k) {
    case "scalar":
      if (!BOX.test(t.box)) throw new Error(`a scalar's box is an identifier, not ${JSON.stringify(t.box)}`);
      return `${t.rep}:${t.box}${t.na ? "?" : ""}`;
    case "arr": return `arr<${tyKey(t.el)},${t.rank},${t.layout}>`;
    case "tuple": return `(${t.els.map(tyKey).join(",")})`;
    case "union": return `U<${t.members.map(tyKey).sort().join("|")}>`;
    case "none": return "none";
    case "opaque": return "opaque";
  }
}
export const tyEq = (a: Ty, b: Ty) => tyKey(a) === tyKey(b);

/** A union of scalars, flattened and sorted; one member is that member. */
export function union(members: ScalarTy[]): ScalarTy | UnionTy {
  const by = new Map<string, ScalarTy>();
  for (const m of members) by.set(tyKey(m), m);
  const ms = [...by.keys()].sort().map((k) => by.get(k)!);
  return ms.length === 1 ? ms[0] : { k: "union", members: ms };
}

// ------------------------------------------------------------------ instructions

/**
 * The operations (design/jit.md §2.1).  Arithmetic carries a `flavor` naming its semantics in the function's contract
 * ("py", "np", "matlab", "r", ...); the contract, not the op, says what the result is.
 */
export const OPS = {
  // constants and arguments
  const: { arity: 0 },
  // arithmetic (binary, then unary)
  add: { arity: 2 }, sub: { arity: 2 }, mul: { arity: 2 }, div: { arity: 2 }, fdiv: { arity: 2 }, mod: { arity: 2 },
  pow: { arity: 2 }, band: { arity: 2 }, bor: { arity: 2 }, bxor: { arity: 2 }, shl: { arity: 2 }, shr: { arity: 2 },
  neg: { arity: 1 }, abs: { arity: 1 }, not: { arity: 1 }, inv: { arity: 1 },
  // checked integer arithmetic: the result, or the instruction's overflow edge (design/jit.md §4.4)
  addc: { arity: 2 }, subc: { arity: 2 }, mulc: { arity: 2 },
  // comparison: `imm` is lt | le | eq | ne | ge | gt
  cmp: { arity: 2 },
  // a conversion to the instruction's type
  cast: { arity: 1 },
  // a math intrinsic: `imm` names it (sqrt, exp, log, sin, floor, ...); the runtime's own kernel is called
  math: { arity: -1, min: 1 },
  // arrays: `imm` of alloc is its element type's key; load/store take one index per dimension
  //  (a variable arity, -1, has a least: `min`)
  alloc: { arity: -1, min: 1 }, len: { arity: 2 }, load: { arity: -1, min: 2 }, store: { arity: -1, min: 3 }, slice: { arity: -1, min: 2 },
  gather: { arity: 2 }, broadcast: { arity: -1, min: 1 }, reduce: { arity: 1 }, copy: { arity: 1 },
  // an array's shape, and the shape two operands broadcast to (a scalar's is ()): tuples of ints
  shape: { arity: 1 }, bshape: { arity: 2 },
  // tuples
  tuple: { arity: -1 }, item: { arity: 1 },
  // random numbers from a named stream (`imm`: the stream), so rollback knows what to snapshot (design/jit.md §3.2)
  rng: { arity: -1 },
  // calls: to another compiled function (`imm`: its key), or the runtime's own operation (`imm`: its name)
  call: { arity: -1 }, callRuntime: { arity: -1 },
} as const satisfies Record<string, { arity: number; min?: number }>;
export type Op = keyof typeof OPS;

export interface Value { id: number; ty: Ty | null }
export interface Inst extends Value {
  op: Op;
  args: Value[];
  /** The op's semantics in the contract (arithmetic, comparison, cast). */
  flavor?: string;
  /** Op-specific data: a constant's value, a comparison's relation, an intrinsic's name, a callee. */
  imm?: unknown;
  /** Where to go when the op cannot give the contract's result: a deopt reason, or an overflow block. */
  deopt?: string;
  overflow?: Block;
  /** The op writes memory or the RNG state (for rollback and commit points). */
  effect?: "store" | "rng" | "io";
  /** Which operand is a literal of Sage source (ast.ts): a NumPy integer on its right comes into ZZ. */
  sage?: number;
  /** The source line it came from, for a refusal's report. */
  line?: number;
}
export interface Param extends Value { name: string }

export type Term = { /** The source line. */ line?: number } & (
  | { k: "br"; to: Block; args: Value[] }
  | { k: "cbr"; cond: Value; then: Block; thenArgs: Value[]; else: Block; elseArgs: Value[] }
  | { k: "ret"; value: Value | null }
  | { k: "deopt"; reason: string });

export interface Block { id: number; params: Param[]; insts: Inst[]; term: Term | null; poll?: true; line?: number }

export interface Fn {
  name: string;
  params: Param[];
  blocks: Block[];
  entry: Block;
  /** The semantic contract the function's ops follow ("python", "matlab", "r", "sage", "magma"). */
  contract: string;
  /** The return type, filled by inference. */
  ret: Ty | null;
}

// ------------------------------------------------------------------ builder

/** Builds an `Fn` one block at a time; `at(block)` moves the insertion point. */
export class Builder {
  readonly fn: Fn;
  private next = 0;
  private cur: Block;
  /** The source line being lowered: instructions and blocks made now carry it. */
  line: number | undefined;
  constructor(name: string, contract: string, params: { name: string; ty: Ty }[]) {
    const ps = params.map((p) => ({ id: this.next++, name: p.name, ty: p.ty }));
    const entry: Block = { id: 0, params: [], insts: [], term: null };
    this.fn = { name, params: ps, blocks: [entry], entry, contract, ret: null };
    this.cur = entry;
  }
  get block(): Block { return this.cur; }
  /** A new block, with parameters named for readability. */
  newBlock(params: string[] = [], poll = false): Block {
    const b: Block = { id: this.fn.blocks.length, params: params.map((name) => ({ id: this.next++, name, ty: null })), insts: [], term: null };
    if (poll) b.poll = true;
    if (this.line !== undefined) b.line = this.line;
    this.fn.blocks.push(b);
    return b;
  }
  at(b: Block): this { this.cur = b; return this; }
  emit(op: Op, args: Value[], extra: Partial<Omit<Inst, "id" | "op" | "args">> = {}): Inst {
    if (this.cur.term !== null) throw new Error(`block ${this.cur.id} is already terminated`);
    const inst: Inst = { id: this.next++, op, args, ty: extra.ty ?? null, ...extra };
    if (this.line !== undefined) inst.line = this.line;
    this.cur.insts.push(inst);
    return inst;
  }
  const(v: unknown, ty: Ty): Inst { return this.emit("const", [], { imm: v, ty }); }
  br(to: Block, args: Value[] = []): void { this.term({ k: "br", to, args }); }
  cbr(cond: Value, then: Block, el: Block, thenArgs: Value[] = [], elseArgs: Value[] = []): void {
    this.term({ k: "cbr", cond, then, thenArgs, else: el, elseArgs });
  }
  ret(value: Value | null): void { this.term({ k: "ret", value }); }
  deopt(reason: string): void { this.term({ k: "deopt", reason }); }
  private term(t: Term): void {
    if (this.line !== undefined) t.line = this.line;
    if (this.cur.term !== null) throw new Error(`block ${this.cur.id} is already terminated`);
    this.cur.term = t;
  }
}

// ------------------------------------------------------------------ CFG helpers

/** A block's successors: its terminator's targets, and each checked op's overflow block (an edge with no arguments). */
export function successors(b: Block): [Block, Value[]][] {
  const out: [Block, Value[]][] = [];
  for (const inst of b.insts) if (inst.overflow) out.push([inst.overflow, []]);
  const t = b.term;
  if (t?.k === "br") out.push([t.to, t.args]);
  else if (t?.k === "cbr") out.push([t.then, t.thenArgs], [t.else, t.elseArgs]);
  return out;
}

/** The blocks reachable from the entry, in reverse postorder (each block before its successors, loops aside). */
export function rpo(fn: Fn): Block[] {
  const seen = new Set<Block>(), out: Block[] = [];
  // (iterative: a lowering may produce long chains of blocks)
  const stack: [Block, number][] = [[fn.entry, 0]];
  seen.add(fn.entry);
  while (stack.length) {
    const top = stack[stack.length - 1], succ = successors(top[0]);
    if (top[1] < succ.length) {
      const s = succ[top[1]++][0];
      if (!seen.has(s)) { seen.add(s); stack.push([s, 0]); }
    } else { stack.pop(); out.push(top[0]); }
  }
  return out.reverse();
}

/** Each reachable block's immediate dominator (the entry's is itself): Cooper, Harvey and Kennedy's iteration. */
export function dominators(fn: Fn): Map<Block, Block> {
  const order = rpo(fn), index = new Map(order.map((b, i) => [b, i]));
  const preds = new Map<Block, Block[]>(order.map((b) => [b, []]));
  for (const b of order) for (const [s] of successors(b)) preds.get(s)!.push(b);
  const idom = new Map<Block, Block>([[fn.entry, fn.entry]]);
  const meet = (a: Block, b: Block): Block => {
    while (a !== b) {
      while (index.get(a)! > index.get(b)!) a = idom.get(a)!;
      while (index.get(b)! > index.get(a)!) b = idom.get(b)!;
    }
    return a;
  };
  for (let changed = true; changed;) {
    changed = false;
    for (const b of order.slice(1)) {
      let d: Block | null = null;
      for (const p of preds.get(b)!) if (idom.has(p)) d = d === null ? p : meet(p, d);
      if (d !== null && idom.get(b) !== d) { idom.set(b, d); changed = true; }
    }
  }
  return idom;
}

/** Immediate dominators over a graph of string-named nodes (the verifier's segments): the same iteration. */
function idoms(entry: string, succ: Map<string, string[]>): Map<string, string> {
  const order: string[] = [], seen = new Set<string>([entry]);
  const stack: [string, number][] = [[entry, 0]];
  while (stack.length) {
    const top = stack[stack.length - 1], ss = succ.get(top[0]) ?? [];
    if (top[1] < ss.length) { const n = ss[top[1]++]; if (!seen.has(n)) { seen.add(n); stack.push([n, 0]); } }
    else { stack.pop(); order.push(top[0]); }
  }
  order.reverse();
  const index = new Map(order.map((n, i) => [n, i]));
  const preds = new Map<string, string[]>(order.map((n) => [n, []]));
  for (const n of order) for (const s of succ.get(n) ?? []) preds.get(s)?.push(n);
  const idom = new Map<string, string>([[entry, entry]]);
  const meet = (a: string, b: string): string => {
    while (a !== b) {
      while (index.get(a)! > index.get(b)!) a = idom.get(a)!;
      while (index.get(b)! > index.get(a)!) b = idom.get(b)!;
    }
    return a;
  };
  for (let changed = true; changed;) {
    changed = false;
    for (const n of order.slice(1)) {
      let d: string | null = null;
      for (const p of preds.get(n)!) if (idom.has(p)) d = d === null ? p : meet(p, d);
      if (d !== null && idom.get(n) !== d) { idom.set(n, d); changed = true; }
    }
  }
  return idom;
}

// ------------------------------------------------------------------ verifier

/**
 * The IR's well-formedness, checked before inference and again before code generation: every block terminated;
 * every value defined once, and before each use on every path (in its block earlier, or in a dominating block); each
 * branch passing as many values as its target has parameters; each op given its arity; checked ops and only they
 * having an overflow edge.  Returns the problems found (none: well formed).
 */
export function verify(fn: Fn): string[] {
  const errs: string[] = [];
  const order = rpo(fn);
  const defBlock = new Map<number, Block>(), defIndex = new Map<number, number>(), defValue = new Map<number, Value>();
  const define = (v: Value, b: Block, i: number) => {
    if (defBlock.has(v.id)) errs.push(`value %${v.id} defined twice`);
    defBlock.set(v.id, b); defIndex.set(v.id, i); defValue.set(v.id, v);
  };
  // (every block is the function's, listed once, and terminated, reachable or not: Codex review of #6544)
  const mine = new Set(fn.blocks);
  if (!mine.has(fn.entry)) errs.push("the entry block is not in the function's blocks");
  if (mine.size !== fn.blocks.length) errs.push("a block is listed twice");
  for (const b of fn.blocks) if (b.term === null && !order.includes(b)) errs.push(`block ${b.id} is not terminated`);
  for (const p of fn.params) define(p, fn.entry, -2);
  for (const b of order) {
    for (const p of b.params) define(p, b, -1);
    b.insts.forEach((inst, i) => define(inst, b, i));
  }
  // (an overflow block is entered from the middle of its source block, at the checked op, so availability is decided on
  //  segments: each block is cut after each checked op; a segment's successors are the next segment and the op's
  //  overflow block, and the block's last segment has its terminator's targets.  A value is available where its
  //  segment dominates the use's, or earlier in the same segment.  An overflow block has exactly one way in.)
  const preds = new Map<Block, number>();
  for (const b of order) for (const [s] of successors(b)) preds.set(s, (preds.get(s) ?? 0) + 1);
  const cuts = new Map<Block, number[]>();
  const seen = new Set<Block>();
  for (const b of order) {
    const ks: number[] = [];
    b.insts.forEach((inst, i) => {
      if (!inst.overflow) return;
      ks.push(i);
      if (seen.has(inst.overflow) || preds.get(inst.overflow) !== 1) errs.push(`block ${inst.overflow.id}: an overflow block has exactly one way in, its checked op`);
      seen.add(inst.overflow);
    });
    cuts.set(b, ks);
  }
  // (segment k of block b, id "b:k", ends at its kth checked op: a use at index i is in the segment counting the cuts
  //  before i, as the op reads its arguments before it can overflow; a definition at index i is in the one counting
  //  the cuts up to i, as a checked op's result exists only once it did not overflow)
  const count = (b: Block, f: (k: number) => boolean) => (cuts.get(b) ?? []).filter(f).length;
  const useSeg = (b: Block, i: number) => `${b.id}:${count(b, (k) => k < i)}`;
  const defSeg = (b: Block, i: number) => `${b.id}:${count(b, (k) => k <= i)}`;
  const segSucc = new Map<string, string[]>();
  for (const b of order) {
    const ks = cuts.get(b)!;
    ks.forEach((ki, k) => segSucc.set(`${b.id}:${k}`, [`${b.id}:${k + 1}`, `${b.insts[ki].overflow!.id}:0`]));
    segSucc.set(`${b.id}:${ks.length}`, (b.term?.k === "br" ? [b.term.to] : b.term?.k === "cbr" ? [b.term.then, b.term.else] : []).map((t) => `${t.id}:0`));
  }
  const sdom = idoms(`${fn.entry.id}:0`, segSucc);
  const segDominates = (a: string, b: string): boolean => {
    for (let x: string | undefined = b; x !== undefined; ) {
      if (x === a) return true;
      const up = sdom.get(x);
      if (up === undefined || up === x) return false;
      x = up;
    }
    return false;
  };
  const available = (v: Value, b: Block, i: number, what: string) => {
    const db = defBlock.get(v.id);
    if (db === undefined) return errs.push(`${what}: %${v.id} is not defined`);
    // (a value is its definition, not another object with its id)
    if (defValue.get(v.id) !== v) return errs.push(`${what}: %${v.id} is not the value defined with that id`);
    const di = defIndex.get(v.id)!, ds = defSeg(db, di), us = useSeg(b, i);
    // (a use sees its own segment's earlier definitions; a block's parameters (index -1) start its first segment)
    const ok = ds === us ? di < i : segDominates(ds, us);
    if (!ok) errs.push(`${what}: %${v.id} is not available here`);
  };
  if (fn.entry.params.length) errs.push("the entry block takes no parameters (the function's are its own)");
  for (const b of order) {
    b.insts.forEach((inst, i) => {
      const spec: { arity: number; min?: number } | undefined = OPS[inst.op];
      const ar = spec?.arity;
      if (ar === undefined) errs.push(`block ${b.id}: unknown op ${inst.op}`);
      else if (ar >= 0 && inst.args.length !== ar) errs.push(`block ${b.id}: ${inst.op} takes ${ar} arguments, given ${inst.args.length}`);
      else if (ar < 0 && inst.args.length < (spec!.min ?? 0)) errs.push(`block ${b.id}: ${inst.op} takes at least ${spec!.min} arguments, given ${inst.args.length}`);
      const checked = inst.op === "addc" || inst.op === "subc" || inst.op === "mulc";
      if (checked !== (inst.overflow !== undefined)) errs.push(`block ${b.id}: ${inst.op} ${checked ? "needs" : "takes no"} overflow edge`);
      for (const a of inst.args) available(a, b, i, `block ${b.id} ${inst.op}`);
    });
    const t = b.term;
    if (t === null) { errs.push(`block ${b.id} is not terminated`); continue; }
    const n = b.insts.length;
    if (t.k === "cbr") available(t.cond, b, n, `block ${b.id} cbr`);
    if (t.k === "ret" && t.value !== null) available(t.value, b, n, `block ${b.id} ret`);
    for (const [s, args] of successors(b)) {
      if (!mine.has(s)) { errs.push(`block ${b.id} -> ${s.id}: not a block of this function`); continue; }
      if (args.length !== s.params.length) errs.push(`block ${b.id} -> ${s.id}: ${args.length} arguments for ${s.params.length} parameters`);
      for (const a of args) available(a, b, n, `block ${b.id} -> ${s.id}`);
    }
    for (const inst of b.insts) if (inst.overflow && inst.overflow.params.length) errs.push(`block ${b.id}: an overflow block takes no parameters`);
  }
  return errs;
}

// ------------------------------------------------------------------ printer

// (NaN, ±Infinity and −0 printed as themselves, which JSON cannot: Codex review of #6544)
const immText = (v: unknown): string =>
  typeof v === "number" ? (Object.is(v, -0) ? "-0" : String(v)) : typeof v === "bigint" ? `${v}n` : JSON.stringify(v) ?? String(v);

/** A readable dump, for tests and `SAGEBRUSH_JIT_DUMP`. */
export function print(fn: Fn): string {
  const ty = (v: Value) => (v.ty === null ? "?" : tyKey(v.ty));
  const val = (v: Value) => `%${v.id}`;
  const lines = [`fn ${fn.name}(${fn.params.map((p) => `${val(p)} ${p.name}: ${ty(p)}`).join(", ")}) -> ${fn.ret === null ? "?" : tyKey(fn.ret)} [${fn.contract}]`];
  for (const b of rpo(fn)) {
    lines.push(`b${b.id}(${b.params.map((p) => `${val(p)} ${p.name}: ${ty(p)}`).join(", ")}):${b.poll ? " poll" : ""}`);
    for (const i of b.insts) {
      const imm = i.imm === undefined ? "" : ` ${immText(i.imm)}`;
      const fl = i.flavor ? `.${i.flavor}` : "";
      const ex = (i.deopt ? ` deopt(${i.deopt})` : "") + (i.overflow ? ` overflow b${i.overflow.id}` : "") + (i.effect ? ` !${i.effect}` : "");
      lines.push(`  ${val(i)} = ${i.op}${fl}${imm}(${i.args.map(val).join(", ")}) : ${ty(i)}${ex}`);
    }
    const t = b.term;
    const args = (a: Value[]) => (a.length ? `(${a.map(val).join(", ")})` : "");
    if (t === null) lines.push("  <unterminated>");
    else if (t.k === "br") lines.push(`  br b${t.to.id}${args(t.args)}`);
    else if (t.k === "cbr") lines.push(`  cbr ${val(t.cond)} b${t.then.id}${args(t.thenArgs)} b${t.else.id}${args(t.elseArgs)}`);
    else if (t.k === "ret") lines.push(`  ret${t.value ? " " + val(t.value) : ""}`);
    else lines.push(`  deopt ${JSON.stringify(t.reason)}`);
  }
  return lines.join("\n");
}
