// Which NumPy numbers, Rationals, tuples and floats (3.0 is an object here, 0.5 is not) in a result can be objects the call did not make, or one object in two places. A
// compiled call makes new ones, so where a function was compiled without a marker (auto.ts) such a call is undone.
import * as Obj from "../runtime/object";
import { type Fn, type Inst, type Ty, type Value, rpo, successors } from "./ir";
import { H, whole } from "./rt";

interface Leaf { path: number[]; from: Set<Value>; given: boolean }
export interface Shares {
  leaves: Leaf[];
  /** The parameters whose objects can be in the result. */
  params: Set<number>;
  /** A global's object, or a default's, can be in it. */
  global: boolean;
}
/** The function compiled code calls carries what its result shares; a call of itself shares all. */
export type Callee = Function & { shares?: Shares | null };

const matters = (t: Ty): boolean => t.k === "tuple" || (t.k === "scalar" ? [t] : t.k === "union" ? t.members : []).some(m => (m.box === "np" && m.rep !== "bool") || m.box === "qq" || m.rep === "f64");

const rational = (t: Ty | null | undefined): boolean => !!t && (t.k === "scalar" ? [t] : t.k === "union" ? t.members : []).some(m => m.box === "qq");

export function sharing(fn: Fn): Shares | null {
  if (!fn.ret || !matters(fn.ret)) return null;
  const blocks = rpo(fn), into = new Map<Value, Value[]>(), results: Value[] = [];
  for (const b of blocks) {
    for (const [to, args] of successors(b)) to.params.forEach((p, k) => { into.get(p)?.push(args[k]) ?? into.set(p, [args[k]]); });
    if (b.term!.k === "ret" && b.term!.value) results.push(b.term!.value);
  }
  let global = false;
  /** The instructions and parameters that made the object at `path` in `v`. */
  function trace(v: Value, path: number[], out: Set<Value>, seen: Set<string>): void {
    const key = v.id + ":" + path.join(".");
    if (seen.has(key)) return;
    seen.add(key);
    const from = into.get(v);
    if (from) { for (const x of from) trace(x, path, out, seen); return; }
    const i = v as Inst;
    if (i.op === "item") return trace(i.args[0], [Number(i.imm), ...path], out, seen);
    if (i.op === "tuple" && path.length) return trace(i.args[path[0]], path.slice(1), out, seen);
    // (float(x) and +x of a float are x)
    if (i.op === "cast" && i.args[0].ty?.k === "scalar" && i.args[0].ty.rep === "f64" && i.args[0].ty.box === "py") trace(i.args[0], path, out, seen);
    // (an operation on a Rational can give one of its operands: abs(x), x^1, QQ(x))
    if (rational(i.ty) && i.args && i.op !== "call") for (const x of i.args) if (rational(x.ty)) trace(x, [], out, seen);
    out.add(v);
    if (i.op === "callRuntime" && !i.args.length) global = true;
    if (i.op === "call") {
      const shares = (i.imm as Callee).shares;
      if (shares?.global) global = true;
      i.args.forEach((x, k) => { if (typeof i.imm !== "function" || shares === undefined || shares?.params.has(k)) every(x, x.ty!, [], out, seen); });
    }
  }
  /** Of `v` and of all in it. */
  function every(v: Value, t: Ty, path: number[], out: Set<Value>, seen: Set<string>): void {
    if (!matters(t)) return;
    trace(v, path, out, seen);
    if (t.k === "tuple") t.els.forEach((e, k) => every(v, e, [...path, k], out, seen));
  }
  const leaves: Leaf[] = [], params = new Set<number>();
  (function visit(t: Ty, path: number[]) {
    if (!matters(t)) return;
    const from = new Set<Value>(), seen = new Set<string>();
    for (const r of results) trace(r, path, from, seen);
    fn.params.forEach((p, k) => { if (from.has(p)) params.add(k); });
    leaves.push({ path, from, given: fn.params.some(p => from.has(p)) });
    if (t.k === "tuple") t.els.forEach((e, k) => visit(e, [...path, k]));
  })(fn.ret, []);
  return { leaves, params, global };
}

const isObject = (x: any) => x !== null && typeof x === "object" && (Array.isArray(x) || "$v" in x || x instanceof Obj.FloatBox || whole(x));
const same = (a: any, b: any): boolean => {
  if (a === b || Object.is(a, b)) return true;
  if (a === null || b === null || typeof a !== "object" || typeof b !== "object" || a.constructor !== b.constructor) return false;
  if (Array.isArray(a)) return a.length === b.length && a.every((x, k) => same(x, b[k]));
  if (whole(a)) return whole(b) && Obj.getattr(a, "_numerator") === Obj.getattr(b, "_numerator");
  return "$v" in a ? same(a.$v, b.$v) : a instanceof Obj.FloatBox && Object.is(a.v, b.v);
};
/** Undoes the call if `value`, its result, holds what may be an argument's object, or one object twice. */
export function exactObjects({ leaves }: Shares, value: any, args: any[]): void {
  const objects = leaves.map(l => l.path.reduce((x, k) => x[k], value));
  const given = (x: any, y: any): boolean => same(x, y) || (Array.isArray(y) && y.some(e => given(x, e)));
  leaves.forEach((l, k) => {
    const x = objects[k];
    if (!isObject(x)) return;
    if (l.given && args.some(a => isObject(a) && given(x, a))) H.bail("a number or tuple that may be an argument itself");
    for (let j = 0; j < k; j++) if (objects[j] !== x && isObject(objects[j]) && same(objects[j], x) && [...l.from].some(v => leaves[j].from.has(v)))
      H.bail("a number or tuple that may be one object in two places");
  });
}
