// The JIT's shared type inference (design/jit.md §3.1): forward dataflow over the IR to a fixed point.  The machinery
// is shared; what each op's result type is comes from the function's contract (src/jit/contract-*.ts), so NumPy's
// promotion, MATLAB's and R's live there and nowhere else.

import { MAX_TUPLE_DEPTH, MAX_TUPLE_WIDTH } from "./types";
import {
  type Block, type Fn, type Inst, type ScalarTy, type Ty, type Value, OPAQUE, rpo, successors, tyKey, union,
} from "./ir";

/** A refusal: the function (at this signature) is not compiled, for this reason; it runs in the interpreter. */
export class Refusal extends Error {
  /** The source line that is refused, once known. */
  line?: number;
}
export const refuse = (why: string): never => {
  throw new Refusal(why);
};
/** `f`, whose refusal is about `line` unless it already names one. */
export function atLine<T>(line: number | undefined, f: () => T): T {
  try {
    return f();
  } catch (e) {
    if (e instanceof Refusal) e.line ??= line;
    throw e;
  }
}

/** A type in plain words, with its article. */
export function plain(t: Ty): string {
  if (t.k === "scalar") {
    const np: Record<string, string> = { i64: "a NumPy int64", f64: "a NumPy float64", f32: "a NumPy float32", i32: "a NumPy int32", bool: "a NumPy bool" };
    const py: Record<string, string> = { int: "an int", f64: "a float", bool: "a bool" };
    if (t.box === "qq") return "a Rational";
    return (t.box === "np" ? np : py)[t.rep] ?? `a value of type ${tyKey(t)}`;
  }
  if (t.k === "arr") return `a ${t.rank}-D array`;
  if (t.k === "tuple") return "a tuple";
  if (t.k === "none") return "None";
  if (t.k === "union") return t.members.map(plain).join(" or ");
  return "a value of a type that isn't supported";
}

const kinds: Record<string, string> = { f64: "float64", i64: "int64", f32: "float32", i32: "int32", bool: "bool" };
export const differ = (a: Ty, b: Ty) => {
  const both = plain(a) === plain(b), name = (t: Ty) => plain(t) + (both && t.k === "arr" ? ` of ${kinds[t.el.rep] ?? t.el.rep}` : "");
  return `${name(a)} in one place and ${name(b)} in another`;
};

/** What a language contributes to inference: each op's result type, and how two types meet at a join. */
export interface Contract {
  readonly name: string;
  /**
   * The result type of `inst` given its arguments' types (all known), or a refusal.  The instruction's `ty`, when the
   * lowering set it (a constant, a cast), is the answer as given.
   */
  result(inst: Inst, args: Ty[]): Ty;
  /** The type of a value that may be either `a` or `b` (a block parameter, a return), or a refusal. */
  join(a: Ty, b: Ty): Ty;
}

/** A contract whose result may be null: not known yet, as a recursive call's is until a return is typed. */
export type Rules = Omit<Contract, "result"> & { result(inst: Inst, args: Ty[]): Ty | null };

// (widening, design/jit.md §3.1: the lattice's only unbounded directions are tuples and unions)
export const MAX_UNION = 8;
/** `t` widened: a tuple nested deeper than 4 or wider than 16, or a union of more than 8 members, is opaque. */
export function widen(t: Ty, depth = 0): Ty {
  if (t.k === "tuple") {
    if (depth >= MAX_TUPLE_DEPTH || t.els.length > MAX_TUPLE_WIDTH) return OPAQUE;
    const els = t.els.map((e) => widen(e, depth + 1));
    return { k: "tuple", els };
  }
  if (t.k === "union" && t.members.length > MAX_UNION) return OPAQUE;
  return t;
}

/** The join shared by every contract for what is not scalar: equal types meet as themselves; otherwise opaque. */
export function joinStructural(a: Ty, b: Ty, scalars: (a: ScalarTy[], b: ScalarTy[]) => Ty): Ty {
  if (tyKey(a) === tyKey(b)) return a;
  // (opaque is the top: what widening made opaque stays opaque, a boxed value)
  if (a.k === "opaque" || b.k === "opaque") return OPAQUE;
  const sc = (t: Ty): ScalarTy[] | null => (t.k === "scalar" ? [t] : t.k === "union" ? t.members : null);
  const sa = sc(a), sb = sc(b);
  if (sa && sb) return scalars(sa, sb);
  if (a.k === "tuple" && b.k === "tuple" && a.els.length === b.els.length) return { k: "tuple", els: a.els.map((e, i) => joinStructural(e, b.els[i], scalars)) };
  // (tuples of different widths meet as a boxed tuple: so a loop that grows one, t = (t, x), settles; Codex review)
  if (a.k === "tuple" && b.k === "tuple") return OPAQUE;
  return refuse(differ(a, b));
}

/** A union of scalar types, for contracts whose joins allow one (`union` flattened). */
export const scalarUnion = (a: ScalarTy[], b: ScalarTy[]): Ty => union([...a, ...b]);

/**
 * A guard against a bug in a contract's rules: with widening the lattice is finite, so this is never reached.  The
 * round cap is MAX_ROUNDS plus the reachable blocks' parameters: a round may move a type across only one back edge, so
 * a loop rotating values through N slots needs about N rounds (#6557), while a value's type may change any number of
 * times within a round (a tuple refined leaf by leaf).
 */
export const MAX_ROUNDS = 1000;

/**
 * Fills every value's type, the function's return type and each block parameter's, in place; throws a Refusal where
 * the contract refuses.  Values the lowering already typed (parameters, constants) keep their types.
 */
export function infer(fn: Fn, contract: Rules & { deferred?: { has(i: Inst): boolean } }): void {
  const order = rpo(fn);
  const known = (v: Value): Ty | null => v.ty;
  let ret: Ty | null = null;
  const meet = (cur: Ty | null, t: Ty): Ty => widen(cur === null ? t : contract.join(cur, t));
  const slots = order.reduce((n, b) => n + b.params.length, 0);
  for (let round = 0, changed = true; changed; round++) {
    if (round >= MAX_ROUNDS + slots) refuse("the types of its variables keep changing");
    changed = false;
    const set = (v: Value, t: Ty) => {
      if (v.ty === null || tyKey(v.ty) !== tyKey(t)) { v.ty = t; changed = true; }
    };
    for (const b of order) {
      // (a block not yet reached with known types waits for a later round)
      if (b !== fn.entry && b.params.some((p) => p.ty === null)) continue;
      for (const inst of b.insts) {
        const args = inst.args.map(known);
        if (args.some((t) => t === null)) continue;
        if (inst.op === "const" || (inst.op === "cast" && !contract.deferred?.has(inst))) {
          if (inst.ty === null) refuse(`a ${inst.op} without its type`);
          continue;
        }
        const t = atLine(inst.line, () => contract.result(inst, args as Ty[]));
        if (t !== null) set(inst, widen(t));
      }
      flow(b, (target, args) => {
        target.params.forEach((p, i) => {
          const t = args[i].ty;
          if (t !== null) set(p, atLine(target.line, () => {
            try {
              return meet(p.ty, t);
            } catch (e) {
              if (e instanceof Refusal) e.message = `the variable ${p.name} is ${e.message}`;
              throw e;
            }
          }));
        });
      });
      const term = b.term;
      if (term?.k === "ret") {
        const t: Ty | null = term.value === null ? { k: "none" } : term.value.ty;
        if (t !== null) {
          const r = meet(ret, t);
          if (ret === null || tyKey(ret) !== tyKey(r)) { fn.ret = ret = r; changed = true; }
        }
      }
    }
  }
  for (const b of order) {
    for (const p of b.params) if (p.ty === null) atLine(b.line, () => refuse(`the type of ${p.name} can't be worked out`));
    for (const i of b.insts) if (i.ty === null) atLine(i.line, () => refuse("the type of a value can't be worked out"));
  }
  fn.ret = ret ?? { k: "none" };
}

function flow(b: Block, each: (target: Block, args: Value[]) => void): void {
  // (overflow edges included: successors has them)
  for (const [s, args] of successors(b)) each(s, args);
}
