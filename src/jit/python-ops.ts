// Python overloads. The small callRuntime allow-list only takes plain numeric
// arguments. No user callbacks, out=, or warnings before a possible rollback.
import * as Obj from "../runtime/object";
import * as O from "../runtime/ops";
import { mathKernels } from "../runtime/modules";
import { NDArray, empty, admitWork, jitSupport } from "../runtime/numpy";
import { MT19937, maskedBounded, mask32 } from "../runtime/numpy_random";
import { type Ty, type Inst, type Value, type Op, type Block, arr, tyKey } from "./ir";
import { PYTHON, PY_BOOL, PY_FLOAT, PY_INT, NP_BOOL, NP_FLOAT, NP_INT, NP_F32, NP_I32 } from "./contract-python";
import { plain, refuse } from "./infer";
import { arrayFunction, elementwise, select as masked } from "./arrays";
import { asked, type Ctx, bail, bitsOf, box, typeOf, unbox, H, INTR } from "./rt";
import { fast } from "./state";

export type Resolution = { ty: Ty; op?: Op; imm?: unknown };
export function pythonIndex(args: Value[], ts: Ty[], slices: boolean[]): Resolution {
  const [a, index] = ts;
  if (a.k === "tuple") {
    const raw = (args[1] as Inst)?.imm;
    const k = typeof raw === "number" && raw < 0 ? a.els.length + raw : raw;
    if (ts.length !== 2 || (args[1] as Inst).op !== "const" || typeof k !== "number" || tyKey(index) !== "int:py" || !a.els[k])
      return refuse("a tuple can be indexed only by a constant within its length");
    return { op: "item", imm: k, ty: a.els[k] };
  }
  if (a.k !== "arr" || !slices.length || slices.length > a.rank) return refuse(`${plain(a)} is indexed by ${slices.length} indices`);
  if (index.k === "arr" && index.el.rep === "bool" && slices.length === 1 && !slices[0]) return masked(ts)!;
  if (index.k === "arr" && !slices[0]) return { op: "gather", ty: PYTHON.result({ op: "gather" } as Inst, ts) };
  const rank = a.rank - slices.filter(s => !s).length;
  if (!rank) return { op: "load", ty: PYTHON.result({ op: "load" } as Inst, ts) };
  if (rank !== 1 && rank !== 2) return refuse("arrays of more than two dimensions are not supported");
  let j = 1;
  for (const slice of slices) for (let k = 0; k < (slice ? 3 : 1); k++) {
    const t = ts[j++];
    if (!(slice && t.k === "none") && !["int:py", "i64:np", "i32:np"].includes(tyKey(t))) refuse(`an index is ${plain(t)}`);
  }
  // The runtime constructs the actual view, including offsets and negative
  // strides. Nothing in the IR materialises or copies it.
  return { ty: arr(a.el, rank), op: "slice", imm: (_: Ctx, x: NDArray, ...bounds: any[]) => {
    let i = 0;
    const keys = slices.map(s => s ? new O.PySlice(bounds[i++], bounds[i++], bounds[i++]) : bounds[i++]);
    return O.getitem(x, keys.length === 1 ? keys[0] : Obj.tuple(keys));
  } };
}

const NS = jitSupport();
export type Kernel = (...xs: number[]) => number | boolean;
/**
 * A call into the runtime on boxed values. Compiled code tries `kernel` first, the same function on plain numbers. If
 * its result is not finite (with `normal`, or is zero or subnormal, where NumPy can warn) the boxed call answers:
 * it raises, warns or rolls back. `union` permits arguments whose tag does not matter.
 */
export type Direct = ((c: Ctx, ...xs: any[]) => any) & { kernel?: Kernel; normal?: boolean; union?: boolean };
const MATH_INT = new Set(["gcd", "lcm", "isqrt", "factorial", "comb", "perm"]);
// (hypot of any number of arguments: its kernel is for two)
const MATH_FLOAT = new Set(["hypot", "remainder", "nextafter", "ulp", "ldexp", "fma"]);
const UFUNCS: Record<string, string> = { sqrt: "sqrt", abs: "absolute", floor: "floor", ceil: "ceil", exp: "exp", log: "log", sin: "sin",
  cos: "cos", tan: "tan", arcsin: "arcsin", arccos: "arccos", arctan: "arctan", sinh: "sinh", cosh: "cosh", tanh: "tanh",
  log2: "log2", log10: "log10", log1p: "log1p", expm1: "expm1", exp2: "exp2", cbrt: "cbrt" };
const gcd = (a: number, b: number) => {
  a = Math.abs(a);
  b = Math.abs(b);
  while (b) [a, b] = [b, a % b];
  return a;
};
// np.copy keeps the order of a transposed array, a.copy() does not.
export function copied(value: any, t: Ty): Resolution {
  if (t.k !== "arr") return refuse("np.copy of a number");
  return t.rank === 1 ? { op: "copy", ty: t, imm: undefined } :
    { ty: t, imm: (_: Ctx, a: NDArray) => a.isC() ? H.copy(a) : Obj.callObj(value, [a]) };
}
// fastmath=True: these are faster in the browser, and mostly give the same float or the one beside it. (What they can't
// answer, they answer with NaN or an infinity, so the boxed call follows as always.)
const FAST: Record<string, Kernel> = { exp: Math.exp, log: Math.log, sin: Math.sin, cos: Math.cos, tan: Math.tan, asin: Math.asin,
  acos: Math.acos, atan: Math.atan, arcsin: Math.asin, arccos: Math.acos, arctan: Math.atan, sinh: Math.sinh, cosh: Math.cosh,
  tanh: Math.tanh, log2: Math.log2, log10: Math.log10, log1p: Math.log1p, expm1: Math.expm1, cbrt: Math.cbrt };
const FAST2: Record<string, Kernel> = { atan2: Math.atan2, pow: Math.pow };
export function runtimeCall(kind: string, value: any, ts: Ty[]): Resolution {
  if (ts[0]?.k === "arr" && (kind === "np.sqrt" || kind === "np.abs") && ts.length === 1) return elementwise(kind.slice(3), ts);
  if (ts[0]?.k === "arr" && kind.startsWith("np.") && ["isnan", "isinf", "isfinite", ...Object.keys(UFUNCS)].includes(kind.slice(3)))
    return arrayFunction(kind, value, ts);
  if (kind === "np.sort" && ts.length === 1 && ts[0].k === "arr" && ts[0].rank === 1)
    return { ty: ts[0], imm: (_: Ctx, a: NDArray) => Obj.callObj(value, [a]) };
  // (a float has no method sqrt)
  if (kind.startsWith("method.")) return refuse("the method " + kind.slice(7));
  const math = kind.startsWith("math.");
  const fn = kind.split(".")[1];
  const key = `${fn}/${ts.length}`;
  const tests: Record<string, Kernel> = { isnan: x => x !== x, isinf: x => x === Infinity || x === -Infinity, isfinite: x => x - x === 0 };
  const test = Object.hasOwn(tests, fn);
  const int = math && MATH_INT.has(fn);
  if (math ? !test && !int && !mathKernels.has(key) && !MATH_FLOAT.has(fn) : !test && !Object.hasOwn(UFUNCS, fn))
    return refuse(`it calls ${kind}, which is not supported`);
  // (a NumPy bool is no index)
  if (int && ts.some(t => tyKey(t) === "bool:np")) return refuse(`${kind} of a NumPy bool is not supported`);
  // A union's members are all numbers here (or all bools), and these
  // functions take each as a float: its tag does not matter.
  const single = !math && ts[0]?.k === "scalar" && ts[0].rep === "f32", small = ts[0]?.k === "scalar" && ts[0].rep === "i32";
  const real = (m: { rep: string }) => m.rep === "f64" || ((math || single) && m.rep === "f32");
  const float = (t: Ty) => t.k === "scalar" ? real(t) : t.k === "union" && t.members.every(real);
  const exact = ["abs", "floor", "ceil"].includes(fn);
  const bool = (t: Ty) => (t.k === "union" ? t.members : [t]).some(m => m.k === "scalar" && m.rep === "bool");
  // (its result depends on which of the two the number is)
  if (!math && ts[0]?.k === "union" && ts[0].members.some(m => m.rep === "f32")) return refuse(`${kind} of a number that can be Python's or an np.float32 is not supported`);
  if (!ts.every(t => t.k === "scalar" || (t.k === "union" && !int && (math || !bool(t)) && (!exact || float(t)))) || (!math && ts.length !== 1))
    return refuse(`${kind} of ${ts.map(plain).join(" and ")} is not supported`);
  const ty = test ? (math ? PY_BOOL : NP_BOOL) : int ? PY_INT : math ? PY_FLOAT :
    exact && !float(ts[0]) ? (small ? NP_I32 : NP_INT) : single ? NP_F32 : NP_FLOAT;
  const as = ts.map(t => t.k !== "union" ? t : math ? PY_FLOAT : NP_FLOAT);
  const call: Direct = (_: Ctx, ...xs: any[]) => {
    xs.forEach((x, k) => { if (ts[k].k === "union" && typeof x === "bigint") bail("a wide integer argument"); });
    if (!math) {
      const x = xs[0];
      if (!Number.isFinite(x) || (fn.startsWith("log") && x <= 0) || (fn === "sqrt" && x < 0) ||
          (fn === "exp" && !Number.isFinite(Math.exp(x)))) bail("possible ufunc warning");
    }
    const r = Obj.callObj(value, xs.map((x, k) => box(as[k], x)));
    if (int && typeof r === "bigint") return r;
    const actual = typeOf(r);
    if (!actual || tyKey(actual) !== tyKey(ty)) return bail("unexpected runtime result");
    const v = unbox(tyKey(ty), r);
    return single && !test && !Number.isFinite(v) ? bail("possible ufunc warning") : v;
  };
  call.union = true;
  if (test) call.kernel = ts.length === 1 ? tests[fn] : undefined;
  else if (math) call.kernel = fn === "gcd" && ts.length === 2 && ts.every(t => t.k === "scalar" && t.rep !== "f64" && t.rep !== "f32") ? gcd : int ? undefined : mathKernels.get(key);
  // An integer argument goes through NumPy's casts first, except to sqrt.
  else if (ts.every(float) || (fn === "sqrt" && !ts.some(bool))) {
    call.kernel = fn === "sqrt" ? (single ? x => Math.fround(Math.sqrt(x)) : Math.sqrt) : fn === "abs" ? Math.abs : single ? undefined : NS.unary(UFUNCS[fn]);
    call.normal = true;
  }
  const quick = (ts.length === 1 ? FAST : ts.length === 2 ? FAST2 : {})[fn];
  if (fast.on && quick && call.kernel && !single) call.kernel = quick;
  return { ty, imm: call };
}

const element = (t: Ty): t is Ty & { k: "scalar" } => t.k === "scalar" && ["int", "i64", "f64"].includes(t.rep);
const isFloat = (t: Ty) => t.k === "scalar" && t.rep === "f64";
const boxes = (ts: Ty[], xs: any[]) => xs.map((x, k) => box(ts[k], x));

// Reductions of a whole array. max, min and their places are found here and
// left to NumPy for an empty array, a NaN and a zero (which has a sign).
export const REDUCTIONS = ["max", "min", "amax", "amin", "argmax", "argmin", "any", "all", "prod", "std", "var"];
export function wholeArray(kind: string, value: any, ts: Ty[]): Resolution {
  const [t] = ts, fn = kind.split(".")[1].replace("amax", "max").replace("amin", "min");
  if (t.k !== "arr") return refuse(`${kind} of ${plain(t)} is not supported`);
  const place = fn.startsWith("arg"), truth = fn === "any" || fn === "all";
  if (!truth && t.el.rep === "bool") return refuse(`${kind} of an array of bools is not supported`);
  const small = t.el.rep === "f32", deviation = fn === "std" || fn === "var";
  const ty = truth ? NP_BOOL : place ? NP_INT : deviation && !small ? NP_FLOAT : fn === "prod" && t.el.rep === "i32" ? NP_INT : t.el;
  const ask = (a: NDArray) => {
    const r = Obj.callObj(value ?? Obj.getattr(a, fn), value ? [a] : []), actual = typeOf(r);
    return actual && tyKey(actual) === tyKey(ty) ? unbox(tyKey(ty), r) : bail("unexpected runtime result");
  };
  const least = fn.endsWith("min");
  // (single: the runtime's own function, which the interpreter calls as fast)
  return { ty, imm: Object.assign((c: Ctx, a: NDArray) => {
    const n = a.size, d = a.data, wide = a.ndim === 2 ? a.shape[1] : n, step = a.strides[a.ndim - 1], down = a.ndim === 2 ? a.strides[0] : 0;
    if (!n) return truth ? fn === "all" : fn === "prod" ? 1 : bail("a reduction of an empty array");
    if (fn === "prod" || fn === "std" || fn === "var") return asked(() => ask(a));
    let best = d[a.offset], at = 0;
    for (let k = 0, row = 0; k < n; row++) {
      if (INTR[0] & 17) H.intr(c);
      let p = a.offset + row * down;
      for (let j = 0; j < wide; j++, k++, p += step) {
        const v = d[p];
        if (truth) { if ((v !== 0) === (fn === "any")) return fn === "any"; }
        else if (v !== v) return bail("a NaN in a reduction");
        else if (least ? v < best : v > best) { best = v; at = k; }
      }
    }
    if (truth) return fn === "all";
    if (place) return at;
    return best === 0 ? ask(a) : t.el.rep === "i64" ? H.safe(best) : best;
  }, { single: ["prod", "std", "var"].includes(fn) }) };
}

/** The sum or mean of a float32 array, in float32 as NumPy's: the runtime's own. */
export const reduce32 = (how: string) => (a: NDArray): number => {
  if (!a.size) return bail("a reduction of an empty array");
  return asked(() => {
    const r = Obj.callObj(Obj.getattr(a, how), []), t = typeOf(r);
    return t && tyKey(t) === "f32:np" ? unbox("f32:np", r) : bail("unexpected runtime result");
  });
};

/** Arrays made whole by the runtime's own function: a new one each time. */
export const MAKERS = ["empty_like", "zeros_like", "ones_like", "arange", "linspace", "eye", "identity"];
export function makeArray(kind: string, value: any, ts: Ty[]): Resolution {
  const fn = kind.split(".")[1], bad = () => refuse(`${kind} of ${ts.map(plain).join(" and ") || "nothing"} is not supported`);
  const make = (ty: Ty) => ({ ty, imm: (_: Ctx, ...xs: any[]) => {
    if (xs.some(x => typeof x === "number" && !Number.isFinite(x))) bail("possible ufunc warning");
    const r = Obj.callObj(value, boxes(ts, xs)), actual = typeOf(r);
    return actual && tyKey(actual) === tyKey(ty) ? r : bail("unexpected runtime result");
  } });
  if (fn.endsWith("_like")) return ts.length === 1 && ts[0].k === "arr" ? make(ts[0]) : bad();
  if (!ts.length || !ts.every(element)) return bad();
  if (fn === "arange") return ts.length > 3 ? bad() : make(arr(ts.some(isFloat) ? NP_FLOAT : NP_INT, 1));
  if (fn === "linspace") return ts.length < 2 || ts.length > 3 || isFloat(ts[2] ?? PY_INT) ? bad() : make(arr(NP_FLOAT, 1));
  return ts.length > 1 || isFloat(ts[0]) ? bad() : make(arr(NP_FLOAT, 2));
}
/** np.array([x, y, ...]) of numbers, and np.full(shape, x): `el` is the dtype asked for, or null. */
export function fillArray(value: any, ts: Ty[], el: Ty | null, shape: number): Resolution {
  const xs = ts.slice(shape);
  if (!xs.length || !xs.every(t => t.k === "scalar")) return refuse("an array can be made here only from numbers");
  const reps = xs.map(t => (t as { rep: string }).rep);
  if (reps.includes("f32") || reps.includes("i32")) return refuse("an array can be made here only from Python's numbers, np.float64 and np.int64");
  const natural = reps.includes("f64") ? NP_FLOAT : reps.every(r => r === "bool") ? NP_BOOL : NP_INT;
  if (el && tyKey(el) !== tyKey(natural) && (natural === NP_BOOL || (tyKey(el) !== "f64:np" && tyKey(el) !== "f32:np" && !(tyKey(el) === "i32:np" && natural === NP_INT)))) return refuse("this dtype for these numbers");
  const to = tyKey(el ?? natural), rank = shape || 1;
  if (rank > 2) return refuse("arrays of more than two dimensions are not supported");
  return { ty: arr((el ?? natural) as typeof NP_FLOAT, rank as 1 | 2), imm: (_: Ctx, ...vs: any[]) => {
    const out = H.alloc(to, shape ? vs.slice(0, shape) : [vs.length]);
    const one = (v: any) => typeof v === "bigint" ? bail("an int past 2**53") : to === "f32:np" ? H.f32(+v) : to === "i32:np" ? H.i32(+v) : +v;
    if (shape) out.data.fill(one(vs[shape]));
    else vs.forEach((v, k) => { out.data[k] = one(v); });
    return out;
  } };
}

/** Views and copies by a method or attribute of an array. */
export function reshaped(what: string, ts: Ty[]): Resolution {
  const [t] = ts;
  if (t.k !== "arr") return refuse(`.${what} of ${plain(t)} is not supported`);
  if (what === "T") return { ty: t, imm: (_: Ctx, a: NDArray) => Obj.getattr(a, "T") };
  return { ty: arr(t.el, 1), imm: (_: Ctx, a: NDArray) => Obj.callObj(Obj.getattr(a, what), []) };
}
/** The k-th element of a.flat. */
export function flatElement(ts: Ty[]): Resolution {
  const [t] = ts;
  if (t.k !== "arr") return refuse(`.flat of ${plain(t)} is not supported`);
  return { ty: t.el, imm: (_: Ctx, a: NDArray, k: number) => {
    const w = a.ndim === 2 ? a.shape[1] : 1, st = a.strides;
    const v = a.data[a.offset + (a.ndim === 2 ? Math.floor(k / w) * st[0] + k % w * st[1] : k * st[0])];
    return t.el.rep === "bool" ? v !== 0 : t.el.rep === "i64" ? H.safe(v) : v === v || t.el.rep !== "f32" ? v : bail("a float32 NaN that arithmetic would change");
  } };
}

/** round(x) and round(x, digits) of Python's numbers. */
export function rounded(value: any, ts: Ty[]): Resolution {
  if (ts.length < 1 || ts.length > 2 || !ts.every(t => t.k === "scalar" && t.box === "py" && t.rep !== "bool") || (ts[1] && isFloat(ts[1])))
    return refuse(`round of ${ts.map(plain).join(" and ")} is not supported`);
  const ty = ts.length === 1 ? PY_INT : ts[0];
  const call: Direct = (_: Ctx, ...xs: any[]) => {
    const r = Obj.callObj(value, boxes(ts, xs));
    return typeof r === "bigint" ? r : unbox(tyKey(ty), r);
  };
  if (ts.length === 1 && isFloat(ts[0])) call.kernel = x => {
    const f = Math.floor(x), d = x - f;
    return Math.abs(x) < 2 ** 52 ? (d < 0.5 || (d === 0.5 && f % 2 === 0) ? f : f + 1) + 0 : NaN;
  };
  return { ty, imm: call };
}

function generator(c: Ctx, state: any): MT19937 {
  const g = state._g;
  if (!(g instanceof MT19937)) return bail("expected MT19937");
  H.gen(c, g);
  return g;
}
/** np.random.seed(n): the module's generator is replaced. */
export function reseed(value: any, ts: Ty[]): Resolution {
  const state = value.$self;
  if (!state || ts.length !== 1 || tyKey(ts[0]) !== "int:py") return refuse("np.random.seed takes one int here");
  return { ty: { k: "none" }, imm: (c: Ctx, n: any) => {
    const old = state._g;
    // (one generator to go back to, and none kept of those made and replaced in this call)
    if (c.seeded?.has(state)) c.gens?.delete(old);
    else {
      (c.seeded ??= new Set()).add(state);
      (c.undo ??= []).push(() => { state._g = old; });
    }
    return Obj.callObj(value, [box(PY_INT, n)]);
  } };
}
/** One number, or a 1-D array of them, from a distribution NumPy's own function draws. */
export const DRAWS = ["randn", "normal", "standard_normal", "uniform", "exponential", "standard_exponential"];
export function distribution(kind: string, value: any, ts: Ty[], sized: boolean): Resolution {
  const state = value.$self, fn = kind.split(".")[2];
  const params = sized ? ts.slice(0, -1) : ts;
  const most = fn === "normal" || fn === "uniform" ? 2 : fn === "exponential" ? 1 : 0;
  if (!state || params.length > most || !params.every(element) || (sized && (tyKey(ts[ts.length - 1]) !== "int:py" || fn === "randn")))
    return refuse(`these arguments of ${kind} are not supported`);
  const ty = sized ? arr(NP_FLOAT, 1) : PY_FLOAT;
  return { ty, imm: (c: Ctx, ...xs: any[]) => {
    generator(c, state);
    const args = boxes(ts, xs), n = args.length - 1;
    const r = sized ? Obj.callKw(value, args.slice(0, n), ["size"], [args[n]]) : Obj.callObj(value, args), actual = typeOf(r);
    return actual && tyKey(actual) === tyKey(ty) ? (sized ? r : unbox(tyKey(ty), r)) : bail("unexpected runtime result");
  } };
}
const streams = new WeakMap<Function, any>();
export function randomDraw(kind: string, value: any, n: number): Resolution {
  const state = value.$self;
  const int = kind === "np.random.randint", dims = n - (int ? 2 : 0);
  if (!state || (dims !== 0 && dims !== 1)) return refuse(`these arguments of ${kind} are not supported`);
  const ty = int ? dims ? arr(NP_INT, 1) : PY_INT : dims ? arr(NP_FLOAT, 1) : PY_FLOAT;
  const run = (c: Ctx, ...args: number[]) => {
    const g = generator(c, state);
    const [lo, hi] = args;
    if (int && (!(hi > lo) || !Number.isSafeInteger(hi - lo))) bail("randint bounds");
    const draw = () => int ? lo + maskedBounded(g, hi - lo - 1) : g.nextDouble();
    if (!dims) return draw();
    const size = args[n - 1], a = H.alloc(int ? "i64:np" : "f64:np", [size]);
    for (let k = 0; k < size; k++) {
      if ((k & 0xffff) === 0 && INTR[0] & 17) H.intr(c);
      a.data[k] = draw();
    }
    return a;
  };
  if (int && dims) streams.set(run, state);
  return { ty, imm: run };
}

// Fuse adjacent draws and gathers only if no other instruction or edge
// observes the indices. Refill a temporary across iterations only if it is
// consumed once in this block, by a scalar call or a whole-array median.
// In the latter case selection can also partition the temporary in place.
export function drawPlan(blocks: Block[]) {
  const uses = new Map<Value, (Inst | null)[]>();
  const add = (x: Value, i: Inst | null) => {
    const u = uses.get(x) ?? [];
    u.push(i);
    uses.set(x, u);
  };
  for (const b of blocks) {
    for (const i of b.insts) for (const x of i.args) add(x, i);
    const t = b.term!;
    if (t.k === "br") t.args.forEach(x => add(x, null));
    if (t.k === "cbr") [t.cond, ...t.thenArgs, ...t.elseArgs].forEach(x => add(x, null));
    if (t.k === "ret" && t.value) add(t.value, null);
  }
  const omit = new Set<Inst>(), partition = new Set<Inst>();
  const fused = new Map<Inst, { state: any; reuse: boolean }>();
  for (const b of blocks) b.insts.forEach((i, k) => {
    if (i.op !== "gather") return;
    const rng = b.insts[k - 1];
    if (!rng || rng !== i.args[1] || rng.op !== "rng" || uses.get(rng)?.length !== 1) return;
    const state = streams.get(rng.imm as Function);
    if (!state) return;
    const u = uses.get(i), next = u?.length === 1 && u[0] && b.insts.includes(u[0]) ? u[0] : null;
    const median = next?.op === "reduce" && next.imm === "median";
    if (median) partition.add(next);
    omit.add(rng);
    fused.set(i, { state, reuse: median || (next?.op === "call" && next.ty?.k === "scalar") });
  });
  return { omit, partition, fused, uses };
}

export function sample(c: Ctx, state: any, a: NDArray, lo: number, hi: number, n: number, reuse: NDArray | null) {
  const width = hi - lo - 1;
  if (!Number.isSafeInteger(hi - lo) || width < 0) return bail("randint bounds");
  if (n < 0 || !Number.isSafeInteger(n)) return bail("negative dimensions");
  const g = generator(c, state);
  const out = reuse && reuse.shape[0] === n ? reuse : empty([n], a.dt);
  const d = a.data, dest = out.data, off = a.offset, stride = a.strides[0], len = a.shape[0];
  // Hoist maskedBounded's mask and the bounds check out of the inner loop.
  // Width zero consumes no draw, so it stays on the general path.
  if (lo >= 0 && hi <= len && width > 0 && width <= 0xffffffff) {
    const mask = mask32(width);
    for (let k = 0; k < n; k++) {
      if ((k & 0xffff) === 0 && INTR[0] & 17) H.intr(c);
      let ix: number;
      do { ix = (g.next32() & mask) >>> 0; } while (ix > width);
      dest[k] = d[off + (lo + ix) * stride];
    }
    return out;
  }
  for (let k = 0; k < n; k++) {
    if ((k & 0xffff) === 0 && INTR[0] & 17) H.intr(c);
    const ix = lo + maskedBounded(g, width);
    dest[k] = d[off + H.wrap(ix, len) * stride];
  }
  return out;
}

export function gather(c: Ctx, a: NDArray, idx: NDArray) {
  const n = idx.size, out = empty([n], a.dt), from = bitsOf(a.data), to = bitsOf(out.data);
  for (let k = 0; k < n; k++) {
    if ((k & 0xffff) === 0 && INTR[0] & 17) H.intr(c);
    const v = idx.data[idx.offset + k * idx.strides[0]];
    to[k] = from[a.offset + H.wrap(v, a.size) * a.strides[0]];
  }
  return out;
}

// Selection as in the resampling prototype. Keep scratch private to the
// reduction and account for it even when it can be reused.
export function median(c: Ctx, a: NDArray, inplace: boolean): number {
  const n = inplace ? a.shape[0] : a.size;
  if (!n || a.dt.kind === "b") return bail("empty or boolean median");
  if (!inplace) admitWork(n * 8, "median scratch");
  const buf = inplace ? a.data : new Float64Array(n);
  const stride = a.strides[0], data = a.data;
  if (inplace) {
    for (let i = 0; i < n; i++) if (buf[i] !== buf[i]) bail("NaN in a median");
  } else for (let k = 0; k < n; k++) {
    if ((k & 0xffff) === 0 && INTR[0] & 17) H.intr(c);
    const p = a.ndim === 1 ? k * stride : Math.floor(k / a.shape[1]) * stride + k % a.shape[1] * a.strides[1];
    const v = data[a.offset + p];
    if (v !== v) bail("NaN in a median");
    buf[k] = v;
  }
  const h = Math.floor(n / 2);
  select(c, buf, 0, n - 1, h);
  const hi = buf[h];
  if (hi === 0) return bail("zero median element");
  if (n % 2) return hi;
  let lo = buf[0];
  for (let i = 1; i < h; i++) lo = Math.max(lo, buf[i]);
  return lo === 0 ? bail("zero median element") : (hi + lo) - (hi + lo) === 0 ? (hi + lo) / 2 : bail("a median that is not finite");
}
function select(ctx: Ctx, buf: Float64Array, lo: number, hi: number, k: number): void {
  while (hi > lo) {
    if (INTR[0] & 17) H.intr(ctx);
    if (hi - lo < 16) {
      for (let i = lo + 1; i <= hi; i++) {
        const v = buf[i];
        let j = i - 1;
        while (j >= lo && buf[j] > v) {
          buf[j + 1] = buf[j];
          j--;
        }
        buf[j + 1] = v;
      }
      return;
    }
    // Put the pivot at lo+1 and order the sentinels. Neither scan
    // needs an end test, even if all the keys compare equal.
    const mid = lo + Math.floor((hi - lo) / 2);
    let a = buf[lo], pivot = buf[mid], b = buf[hi];
    if (a > pivot) { const t = a; a = pivot; pivot = t; }
    if (pivot > b) { const t = b; b = pivot; pivot = t; }
    if (a > pivot) { const t = a; a = pivot; pivot = t; }
    buf[lo] = a;
    buf[hi] = b;
    buf[mid] = buf[lo + 1];
    buf[lo + 1] = pivot;
    let i = lo + 1, j = hi;
    for (;;) {
      while (buf[++i] < pivot);
      while (buf[--j] > pivot);
      if (i >= j) break;
      const t = buf[i];
      buf[i] = buf[j];
      buf[j] = t;
    }
    buf[lo + 1] = buf[j];
    buf[j] = pivot;
    if (k === j) return;
    if (k < j) hi = j - 1;
    else lo = j + 1;
  }
}
