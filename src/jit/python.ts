// Python statements to SSA. A local is a Value in the current environment. Only
// names defined on every incoming edge are readable at a join. A loop carries
// the entry bindings it can change, with a private induction variable for for.
import type { Expr, Stmt } from "../ast";
import { Builder, type Block, type Fn, type Inst, type Op, type Param, type Ty, type Value, NONE, arr, rpo, successors, tyKey, union } from "./ir";
import { Refusal, atLine, infer, plain, refuse } from "./infer";
import { PYTHON, PY_INT, PY_BOOL, PY_FLOAT, NP_FLOAT, NP_INT, NP_BOOL, NP_F32, NP_I32 } from "./contract-python";
import { bail, typeOf, unboxValue, type Ctx } from "./rt";
import * as O from "../runtime/ops";
import { R } from "../runtime/index";
import { SELF } from "./emit-js";
import { SAGE, QQ_INT, hasRational, inSage, integral } from "./contract-sage";
import { convert, isIntMethod, isList, listed, power, quotient, sageCall } from "./sage";
import { converted, elementwise, storing, wholeArrays, product, norm, alongAxis, extreme } from "./arrays";
import { pythonIndex, runtimeCall, randomDraw, distribution, reseed, wholeArray, makeArray, fillArray, reshaped, flatElement, rounded, copied,
  DRAWS, MAKERS, REDUCTIONS } from "./python-ops";

export type Def = Extract<Stmt, { k: "FunctionDef" }>;
export interface Binding { kind: string; value: any }
export interface Scope {
  lookup(e: Expr): Binding;
  global(e: Expr): { ty: Ty; read: () => any };
  callee(f: any, args: Ty[]): { ty: Ty; run: Function };
  /** Whether `f` is the function being lowered. */
  self(f: any): boolean;
  /** Whether a global name, or its attribute, is a module. */
  module(e: Expr): boolean;
  /** All the arguments of a call of the marked function `f`, defaults made values by `value`. Null: it can't be called so. */
  complete(f: any, args: Value[], names: [string, Value][], value: (x: any) => Value): Value[] | null;
}
const binary: Record<string, Op> = { "+": "add", "-": "sub", "*": "mul", "/": "div", "//": "fdiv", "%": "mod", "**": "pow",
  "sage/": "div", "sage**": "pow", "&": "band", "|": "bor", "^": "bxor", "<<": "shl", ">>": "shr" };
const relations: Record<string, string> = { "<": "lt", "<=": "le", ">": "gt", ">=": "ge", "==": "eq", "!=": "ne" };
const ints = (ts: Ty[]) => {
  if (!ts.every(t => tyKey(t) === "int:py")) refuse(`a size or a bound of a range is ${plain(ts.find(t => tyKey(t) !== "int:py")!)}`);
};
const EXPRESSIONS: Record<string, string> = { List: "lists are", Comp: "comprehensions are", Dict: "dictionaries are", Set: "sets are",
  FString: "f-strings are", Lambda: "a lambda is", Slice: "a slice is", Starred: "* arguments are", NamedExpr: ":= is", Await: "await is" };
const STATEMENTS: Record<string, string> = { Try: "try is", With: "with is", FunctionDef: "a function inside the function is", ClassDef: "a class is",
  Import: "an import is", ImportFrom: "an import is", Delete: "del is", Global: "global is", Nonlocal: "nonlocal is", Match: "match is" };
const spell = (e: Expr): string => e.k === "Name" ? e.id : e.k === "Attribute" ? `${spell(e.value)}.${e.attr}` : "(...)";

function bindings(body: Stmt[], names = new Set<string>()) {
  function bind(x: Expr) {
    if (x.k === "Name") names.add(x.id);
    if (x.k === "Tuple" || x.k === "List") x.elts.forEach(bind);
  }
  for (const s of body) {
    if (s.k === "Assign") s.targets.forEach(bind);
    if (s.k === "AnnAssign" || s.k === "AugAssign" || s.k === "For") bind(s.target);
    if (s.k === "If" || s.k === "While" || s.k === "For") {
      bindings(s.body, names);
      bindings(s.orelse, names);
    }
  }
  return names;
}

// a[i][j] of a 2-D array is a[i, j] where the row a[i] has no other use: no
// view is made. A row kept in a variable outside the inner loop stays a view.
function directElements(fn: Fn) {
  const uses = new Map<Value, (Inst | null)[]>(), home = new Map<Inst, Block>();
  const use = (v: Value, i: Inst | null) => { uses.get(v)?.push(i) ?? uses.set(v, [i]); };
  for (const b of rpo(fn)) {
    for (const i of b.insts) {
      home.set(i, b);
      for (const x of i.args) use(x, i);
    }
    const t = b.term!;
    if (t.k === "ret" && t.value) use(t.value, null);
    if (t.k === "cbr") use(t.cond, null);
    for (const [, args] of successors(b)) for (const x of args) use(x, null);
  }
  for (const [row, b] of home) {
    const [a, index] = row.args;
    if (row.op !== "slice" || row.args.length !== 2 || a.ty?.k !== "arr" || a.ty.rank !== 2) continue;
    const us = uses.get(row) ?? [];
    if (!us.length || !us.every(u => u && (u.op === "load" || u.op === "store") && u.flavor === "py" && u.args[0] === row &&
        u.args.lastIndexOf(row) === 0 && home.get(u) === b)) continue;
    for (const u of new Set(us as Inst[])) u.args.splice(0, 1, a, index);
    b.insts.splice(b.insts.indexOf(row), 1);
  }
}

type Env = Map<string, Value>;
type Rule = (args: Ty[]) => { ty: Ty | null; op?: Op; imm?: unknown };
class Unset extends Refusal {
  constructor(readonly variable: string) { super(`${variable} may have no value here`); }
}
/**
 * The function as typed SSA. A variable read where some path gives it no value is lowered again with a flag that says
 * whether it has one: compiled code rolls back where it has none, and Python raises.
 */
export function lower(def: Def, types: Ty[], bound: Set<string>, scope: Scope) {
  const flagged = new Set<string>();
  for (;;) try {
    return lowerWith(def, types, bound, scope, flagged);
  } catch (e) {
    if (!(e instanceof Unset) || flagged.has(e.variable) || flagged.size >= 16) throw e;
    flagged.add(e.variable);
  }
}
function lowerWith(def: Def, types: Ty[], bound: Set<string>, scope: Scope, flagged: Set<string>) {
  const p = def.args;
  if (def.isAsync || p.vararg || p.kwarg || p.kwonly.length || types.length !== p.args.length)
    refuse("its parameters include *args, **kwargs or keyword-only ones, or the number of arguments is wrong");
  const b = new Builder(def.name, PYTHON.name, p.args.map(({ name }, i) => ({ name, ty: types[i] })));
  let env: Env = new Map(b.fn.params.map(v => [v.name, v]));
  const locals = new Set([...bound, ...env.keys()]);
  const slots = new Map<string, Param[]>();
  const slot = (p: Param) => {
    env.set(p.name, p);
    if (flagged.has(p.name)) slots.set(p.name, [...slots.get(p.name) ?? [], p]);
  };
  const constant = (n: number) => b.const(n, PY_INT);
  const none = () => b.const(null, NONE);
  const checkGlobal = (e: Expr) => {
    let x = e;
    while (x.k === "Attribute") x = x.value;
    if (x.k !== "Name" || locals.has(x.id)) return refuse(`${spell(e)} is not supported`);
    return e;
  };
  const resolve = (e: Expr) => scope.lookup(checkGlobal(e));
  // A subscript might be an item, a load, a view or a gather. Resolve these
  // overloads and callee signatures by the same fixed point as arithmetic.
  const rules = new Map<Inst, Rule>();
  const defer = (args: Value[], rule: Rule, op: Op = "callRuntime") => {
    const i = b.emit(op, args, { deopt: op });
    rules.set(i, rule);
    return i;
  };
  const len = (x: Value) => b.emit("len", [x, constant(0)]);
  // (operators of Sage source beside a literal, which is no smaller NumPy type's: runtime/index.ts, besideNumPy)
  const bin = (op: string, x: Value, y: Value, sage = 0) => {
    if (op === "@") return defer([x, y], ts => product(ts, null));
    const i = b.emit(binary[op] ?? refuse(`the operator ${op} is not supported`), [x, y], { flavor: op.startsWith("sage") ? "sage" : "py", deopt: op });
    if (sage) i.sage = sage;
    return i;
  };
  const kindsOf = (t: Ty) => (t.k === "union" ? t.members : [t.k === "arr" ? t.el : t]).map(tyKey);
  const besideNumPy = (side: number, ts: Ty[]) => {
    const [x, y] = ts.map(kindsOf), small = (k: string) => k === "f32:np" || k === "i32:np", number = (k: string) => k === "int:py" || k === "f64:py";
    if ((side & 2 && x.some(small) && y.some(number)) || (side & 1 && x.some(number) && y.some(small))) refuse("a Sage number beside float32 or int32");
  };
  // (these take a whole Rational: what does not say so is not compiled for one)
  const takesQ = new Set<Inst>();
  const deferQ = (args: Value[], rule: Rule, op?: Op) => {
    const i = defer(args, rule, op);
    takesQ.add(i);
    return i;
  };
  const cmp = (op: string, x: Value, y: Value) => {
    if (op === "is" || op === "is not") return deferQ([x, y], ([a, d]) => {
      if (a.k !== "none" && d.k !== "none") return refuse(`"${op}" is supported only with None`);
      return { ty: PY_BOOL, imm: (_: Ctx, left: any, right: any) => (left === right) === (op === "is") };
    });
    return b.emit("cmp", [x, y], { imm: relations[op] ?? refuse(`"${op}" is not supported`) });
  };
  function choose(test: Value, yes: () => Value, no: () => Value) {
    const l = b.newBlock(), r = b.newBlock(), end = b.newBlock(["result"]);
    b.cbr(test, l, r);
    // (what one side finds out about a variable is not known on the other)
    const before = env;
    env = new Map(before); b.at(l); const a = yes(); b.br(end, [a]);
    env = new Map(before); b.at(r); const d = no(); b.br(end, [d]);
    env = before; b.at(end);
    return end.params[0];
  }
  // The name a chain of attributes starts from, if it is a global one.
  const rootName = (e: Expr): string | null => {
    while (e.k === "Attribute") e = e.value;
    return e.k === "Name" && !locals.has(e.id) ? e.id : null;
  };
  // A call of a method of a value, not of a module's function.
  const isMethod = (f: Expr): f is Extract<Expr, { k: "Attribute" }> => f.k === "Attribute" && !(rootName(f) !== null && scope.module(f.value));
  function expr(e: Expr): Value {
    const outer = b.line;
    b.line = e.line;
    const v = atLine(e.line, () => value(e));
    b.line = outer;
    return v;
  }
  const flag = (n: string) => n + "?";
  // The value a flagged variable has before it has one: any of its type.
  for (const n of flagged) {
    env.set(n, defer([], () => ({ ty: slots.get(n)?.find(p => p.ty)?.ty ?? null, imm: () => 0 })));
    env.set(flag(n), b.const(false, PY_BOOL));
  }
  function read(n: string): Value {
    const v = env.get(n);
    if (!v) throw new Unset(n);
    const set = flagged.has(n) ? env.get(flag(n)) as Inst : undefined;
    if (set && set.imm !== true) {
      const ok = b.newBlock(), fail = b.newBlock();
      b.cbr(set, ok, fail);
      b.at(fail).deopt("a variable without a value");
      b.at(ok);
      env.set(flag(n), b.const(true, PY_BOOL));
    }
    return v;
  }
  function value(e: Expr): Value {
    switch (e.k) {
      case "Name":
        if (locals.has(e.id)) return read(e.id);
        return global(e);
      case "Attribute": {
        if (e.attr === "shape" || e.attr === "size" || e.attr === "ndim") {
          const x = expr(e.value);
          if (e.attr === "shape") return b.emit("shape", [x], { flavor: "py" });
          return defer([x], ([a]) => {
            if (a.k !== "arr") refuse(`.${e.attr} of ${plain(a)} is not supported`);
            return { ty: PY_INT, imm: (_: Ctx, v: any) => v[e.attr] };
          });
        }
        if (e.attr === "T" && !(rootName(e) !== null && scope.module(e.value))) return defer([expr(e.value)], ts => reshaped("T", ts));
        return global(e);
      }
      case "Const": {
        const v = e.value;
        if (v.t === "int") return Number.isSafeInteger(Number(v.v)) ? constant(Number(v.v)) : b.const(v.v, PY_INT);
        if (v.t === "float") return b.const(v.v, PY_FLOAT);
        if (v.t === "bool") return b.const(v.v, PY_BOOL);
        if (v.t === "None") return none();
        return refuse(`${({ str: "strings are", bytes: "bytes are", complex: "complex numbers are" } as Record<string, string>)[v.t] ?? "this constant is"} not supported`);
      }
      case "Tuple": return b.emit("tuple", e.elts.map(expr), { flavor: "py" });
      case "BinOp": return bin(e.op, expr(e.left), expr(e.right), e.sage);
      case "UnaryOp": {
        const x = expr(e.operand);
        // (+x of a float is x itself)
        if (e.op === "+") return deferQ([x], ([t]) => t.k === "arr" && t.el.rep !== "bool" ? { ty: t, imm: (_: Ctx, a: any) => O.pos(a) } : t.k === "scalar" && !(t.rep === "bool" && t.box === "np") ?
          { op: "cast", ty: t.rep === "bool" ? PY_INT : t } : refuse("+ of this value"));
        // ("sage~", Sage's ~x, is 1/x for a number and flips the bits of an array: left to the interpreter)
        if (e.op !== "not" && e.op !== "~" && e.op !== "-") return refuse("the operator " + e.op);
        return b.emit(e.op === "not" ? "not" : e.op === "~" ? "inv" : "neg", [x]);
      }
      case "IfExp": return choose(expr(e.test), () => expr(e.body), () => expr(e.orelse));
      case "BoolOp": {
        const next = (k: number): Value => {
          const x = expr(e.values[k]);
          if (k + 1 === e.values.length) return x;
          return e.op === "and" ? choose(x, () => next(k + 1), () => x) : choose(x, () => x, () => next(k + 1));
        };
        return next(0);
      }
      case "Compare": {
        const next = (x: Value, k: number): Value => {
          const y = expr(e.comparators[k]), c = cmp(e.ops[k], x, y);
          return k + 1 === e.ops.length ? c : choose(c, () => next(y, k + 1), () => c);
        };
        return next(expr(e.left), 0);
      }
      case "Call": return call(e);
      case "Subscript": {
        const a = expr(e.value);
        const axes = e.index.k === "Tuple" ? e.index.elts : [e.index];
        const args = [a], slices = keys(axes, args);
        return defer(args, ts => {
          if (ts[0].k === "tuple" && e.index.k === "Tuple") return refuse("a tuple is indexed by several indices");
          return pythonIndex(args, ts, slices);
        });
      }
      default: return refuse(`${EXPRESSIONS[e.k] ?? `the expression ${e.k} is`} not supported`);
    }
  }
  // The parts of a subscript, a slice as its three bounds: which are slices.
  const keys = (axes: Expr[], args: Value[]) => axes.map(x => {
    if (x.k === "Slice") args.push(...[x.lower, x.upper, x.step].map(v => v ? expr(v) : none()));
    else args.push(expr(x));
    return x.k === "Slice";
  });
  function global(e: Expr) {
    const { ty, read } = scope.global(checkGlobal(e));
    return b.emit("callRuntime", [], { ty, imm: read });
  }
  function call(e: Extract<Expr, { k: "Call" }>): Value {
    const f = e.func;
    const method = isMethod(f);
    const { kind, value } = method ? { kind: "method." + f.attr, value: null } : resolve(f);
    if (e.args.some(x => x.k === "Starred")) refuse("* arguments are not supported");
    if (kind === "jit") return marked(value, e);
    if (kind === "unknown") refuse(typeof value === "function" && value.$pyfn && f.k === "Name" ?
      `it calls ${spell(f)}, which is not marked with @njit` : `it calls ${spell(f)}, which is not supported`);
    const kw = e.keywords[0];
    if (e.keywords.length > 1 || (kw && (!kw.arg || kw.arg !== (kind.startsWith("np.random.") ? "size" : /\.(sum|mean|max|min|amax|amin)$/.test(kind) ? "axis" : "dtype"))))
      refuse(`a keyword argument of ${spell(f)} is not supported`);
    if (kind === "np.array") {
      const list = e.args[0];
      if (e.args.length !== 1 || (list.k !== "List" && list.k !== "Tuple")) refuse("np.array is supported only for a list of numbers");
      const el = kw ? dtype(kw.value) : null;
      return defer((list as { elts: Expr[] }).elts.map(expr), ts => fillArray(value, ts, el, 0), "alloc");
    }
    if (kind === "np.full") {
      if (e.args.length !== 2) refuse("np.full is supported with a shape and a number");
      const shape = e.args[0];
      if (shape.k === "Tuple" && !shape.elts.length) refuse("an array without dimensions is not supported");
      const dims = (shape.k === "Tuple" ? shape.elts.map(expr) : [expr(shape)]).map(whole);
      const el = kw ? dtype(kw.value) : null;
      return defer([...dims, expr(e.args[1])], ts => { ints(ts.slice(0, -1)); return fillArray(value, ts, el, dims.length); }, "alloc");
    }
    if (["np.empty", "np.zeros", "np.ones"].includes(kind)) {
      if (!e.args.length || e.args.length + e.keywords.length > 2) refuse(`these arguments of ${kind} are not supported`);
      const dt = e.args[1] ?? kw?.value;
      const el = dt ? dtype(dt) : NP_FLOAT;
      const shape = e.args[0];
      const dims = shape.k === "Tuple" ? shape.elts.map(x => whole(expr(x))) : [whole(expr(shape))];
      if (dims.length !== 1 && dims.length !== 2) refuse("arrays of more than two dimensions are not supported");
      return defer(dims, ts => {
        const ds = shape.k !== "Tuple" && ts[0].k === "tuple" ? ts[0].els : ts;
        ints(ds);
        if (ds.length !== 1 && ds.length !== 2) return refuse("arrays of more than two dimensions are not supported");
        return { ty: arr(el, ds.length), imm: kind };
      }, "alloc");
    }
    const sage = kind.startsWith("sage.") ? kind.slice(5) : "";
    // floor(a/b), ceil(a/b) and int(a/b) round the quotient: it need not be whole.
    const inner = e.args.length === 1 && !kw ? e.args[0] : null;
    if (["sage.floor", "sage.ceil", "int"].includes(kind) && inner?.k === "BinOp" && inner.op === "sage/")
      return deferQ([expr(inner.left), expr(inner.right)], ts => quotient(sage || "int", ts));
    const ofInt = method && !kw && isIntMethod(f.attr);
    const xs = method ? [f.value, ...(ofInt ? e.args : [])].map(expr) : e.args.map(expr);
    if (sage) {
      if (kw) refuse(`a keyword argument of ${sage} is not supported`);
      if (sage === "pow" && xs.length === 2) return bin("sage**", xs[0], xs[1]);
      if (["ZZ", "Integer", "QQ", "floor", "ceil"].includes(sage)) return deferQ(xs, ts => convert(sage, ts));
      return deferQ(xs, ts => sageCall(sage, value, ts));
    }
    if (ofInt) return defer(xs, ts =>
      tyKey(ts[0]) === "int:py" ? sageCall(f.attr, null, ts) : e.args.length ? refuse(`these arguments of ${spell(f)} are not supported`) : runtimeCall(kind, value, ts));
    if (kind === "np.random.seed" || DRAWS.includes(kind.slice(10))) {
      if (kw && kind === "np.random.seed") refuse("a keyword argument of np.random.seed is not supported");
      if (kw) xs.push(expr(kw.value));
      const i = defer(xs, ts => kind === "np.random.seed" ? reseed(value, ts) : distribution(kind, value, ts, !!kw));
      i.effect = "rng";
      return i;
    }
    if (kind.startsWith("np.random.")) {
      if (kw && (kind === "np.random.rand" || xs.length >= (kind === "np.random.randint" ? 3 : 1))) refuse(`these arguments of ${kind} are not supported`);
      if (kind === "np.random.randint" && xs.length === 1) xs.unshift(constant(0));
      if (kw) xs.push(expr(kw.value));
      const i = defer(xs, ts => { ints(ts); return randomDraw(kind, value, ts.length); }, "rng");
      i.effect = "rng";
      return i;
    }
    if (kind === "method.amax" || kind === "method.amin") refuse(`an array has no method ${kind.slice(7)}`);
    const full = kind.replace(/^(np|method)\./, "").replace(/^a(max|min)$/, "$1");
    if (kw?.arg === "axis" || (method && xs.length === 1 && e.args.length === 1 && ["sum", "mean", "max", "min"].includes(full))) {
      const at = kw?.value ?? e.args[0], n = at.k === "UnaryOp" && at.op === "-" ? at.operand : at;
      if (n.k !== "Const" || n.value.t !== "int" || xs.length !== 1) return refuse("the axis is not a constant");
      if (kw && method && e.args.length) refuse(`these arguments of ${spell(f)} are not supported`);
      return defer(xs, ts => alongAxis(full, value, ts, Number((n.value as { v: bigint }).v) * (n === at ? 1 : -1)));
    }
    if (kind === "method.astype" && e.args.length === 1 && !kw) {
      const el = dtype(e.args[0]);
      return defer(xs, ts => ts[0].k === "arr" ? converted(ts[0], el) : refuse(`.astype of ${plain(ts[0])} is not supported`));
    }
    if (kw) refuse(`a keyword argument of ${spell(f)} is not supported`);
    if (kind === "np.where" && xs.length === 3) return defer(xs, ts => elementwise("where", ts));
    if ((kind === "np.maximum" || kind === "np.minimum") && xs.length === 2) return defer(xs, ts => extreme(kind.slice(3), ts));
    if (kind === "method.dot" && e.args.length === 1) return defer([...xs, expr(e.args[0])], ts => product(ts, null, true));
    if (kind === "np.dot" && xs.length === 2) return defer(xs, ts => product(ts, value));
    if (kind === "np.linalg.norm") return defer(xs, ts => norm(value, ts));
    if (method && e.args.length) refuse(`these arguments of ${spell(f)} are not supported`);
    if (/^(np|method)\./.test(kind) && REDUCTIONS.includes(kind.replace(/^(np|method)\./, "")) && xs.length === 1) return defer(xs, ts => wholeArray(kind, value, ts));
    if (MAKERS.includes(kind.slice(3))) return defer(xs, ts => makeArray(kind, value, ts), "alloc");
    if (["np.ravel", "method.ravel", "method.flatten"].includes(kind) && xs.length === 1) return defer(xs, ts => reshaped(kind.split(".")[1], ts));
    if (kind === "round") return defer(xs, ts => rounded(value, ts));
    if (kind === "pow" && xs.length === 2) return bin("**", xs[0], xs[1]);
    if (kind === "divmod" && xs.length === 2) return b.emit("tuple", [bin("//", xs[0], xs[1]), bin("%", xs[0], xs[1])], { flavor: "py" });
    if (kind === "min" || kind === "max") {
      if (xs.length < 2) refuse(`${kind} of one argument is not supported`);
      return xs.reduce((x, y) => choose(cmp(kind === "min" ? "<" : ">", y, x), () => y, () => x));
    }
    if (xs.length === 1) {
      const [x] = xs;
      if (kind === "len") return len(x);
      if (kind === "abs") return b.emit("abs", xs);
      if (kind === "int" || kind === "float" || kind === "bool")
        return b.emit("cast", xs, { ty: kind === "int" ? PY_INT : kind === "float" ? PY_FLOAT : PY_BOOL });
      if (kind === "np.float64" || kind === "np.int64" || kind === "np.bool_")
        return b.emit("cast", xs, { ty: kind === "np.float64" ? NP_FLOAT : kind === "np.int64" ? NP_INT : NP_BOOL });
      if (kind === "np.float32" || kind === "np.int32") return b.emit("cast", xs, { ty: kind === "np.float32" ? NP_F32 : NP_I32 });
      if (kind === "method.copy") return b.emit("copy", xs);
      if (kind === "np.copy") return defer(xs, ([t]) => copied(value, t));
      if (["np.median", "np.sum", "np.mean", "method.mean", "method.sum"].includes(kind))
        return b.emit("reduce", xs, { imm: kind.split(".")[1], deopt: kind });
      if (["math.sqrt", "math.floor", "math.ceil", "math.trunc", "math.fabs"].includes(kind))
        return b.emit("math", xs, { imm: kind.slice(5), deopt: kind });
    }
    return defer(xs, ts => runtimeCall(kind, value, ts));
  }

  function dtype(e: Expr) {
    const key = resolve(e).kind;
    return ["float", "np.float64"].includes(key) ? NP_FLOAT : ["int", "np.int64"].includes(key) ? NP_INT :
      ["bool", "np.bool_"].includes(key) ? NP_BOOL : key === "np.float32" ? NP_F32 : key === "np.int32" ? NP_I32 : refuse(`the dtype ${spell(e)} is not supported`);
  }
  // A size or bound that may be an np.int64, as Python's int.
  const whole = (v: Value) => (v as Inst).op === "const" && tyKey(v.ty!) === "int:py" ? v : defer([v], ([t]) =>
    ["int:py", "i64:np", "i32:np"].includes(tyKey(t)) ? { op: "cast", ty: PY_INT } : refuse(`a size or a bound of a range is ${plain(t)}`));
  // A call of a function marked with @njit, this one included.
  function marked(f: any, e: Extract<Expr, { k: "Call" }>): Value {
    const args = e.args.map(expr);
    const names = e.keywords.map(k => [k.arg ?? refuse("** arguments are not supported"), expr(k.value)] as [string, Value]);
    const fixed = (x: any) => {
      const ty = typeOf(x);
      if (!ty || (ty.k !== "scalar" && ty.k !== "none")) return refuse(`a default argument of ${spell(e.func)} is not a number`);
      return ty.k === "none" ? none() : b.emit("callRuntime", [], { ty, imm: () => unboxValue(ty, x) });
    };
    const xs = scope.complete(f, args, names, fixed) ?? refuse(`${spell(e.func)} can't be called with these arguments`);
    if (scope.self(f)) {
      // The result has the type of the returns inferred so far. A recursion
      // without a loop is still interruptible.
      b.fn.entry.poll = true;
      return deferQ(xs, ts => {
        ts.forEach((t, k) => { if (tyKey(t) !== tyKey(types[k]))
          refuse(`it calls itself with ${plain(t)} for ${p.args[k].name}, which was ${plain(types[k])}`); });
        return { ty: b.fn.ret, imm: SELF };
      }, "call");
    }
    return deferQ(xs, ts => {
      const sub = scope.callee(f, ts);
      return { ty: sub.ty, imm: sub.run };
    }, "call");
  }

  function address(e: Extract<Expr, { k: "Subscript" }>) {
    const args = [expr(e.value)];
    return { args, slices: keys(e.index.k === "Tuple" ? e.index.elts : [e.index], args) };
  }
  function put({ args, slices }: ReturnType<typeof address>, v: Value) {
    const i = defer([...args, v], ts => storing(ts, slices), "store");
    i.effect = "store";
    i.flavor = "py";
  }
  function assign(t: Expr, v: Value) {
    if (t.k === "Name") {
      env.set(t.id, v);
      if (flagged.has(t.id)) env.set(flag(t.id), b.const(true, PY_BOOL));
    }
    else if (t.k === "Subscript") put(address(t), v);
    else if ((t.k === "Tuple" || t.k === "List") && !t.elts.length) refuse("unpacking into no variables is not supported");
    else if (t.k === "Tuple" || t.k === "List") t.elts.forEach((x, k) => {
      if (x.k === "Starred") refuse("* in an assignment is not supported");
      assign(x, defer([v], ([ty]) => ty.k === "tuple" && ty.els.length === t.elts.length ?
        { op: "item", imm: k, ty: ty.els[k] } : refuse(`${plain(ty)} can't be unpacked into ${t.elts.length} variables here`)));
    });
    else refuse(`an assignment to ${spell(t)} is not supported`);
  }

  type Exit = { block: Block; env: Env };
  const here = (): Exit => ({ block: b.block, env });
  function merge(edges: Exit[]) {
    const open = edges.filter(e => !e.block.term);
    if (!open.length) return;
    const first = open[0].env;
    const names = [...first.keys()].filter(n => open.every(e => e.env.has(n)));
    const diff = names.filter(n => open.some(e => e.env.get(n) !== first.get(n)));
    const join = b.newBlock(diff);
    for (const e of open) b.at(e.block).br(join, diff.map(n => e.env.get(n)!));
    b.at(join);
    env = new Map(names.map(n => [n, first.get(n)!]));
    for (const p of join.params) slot(p);
  }

  // What a for loop goes over: the number of items and the k-th, which is a
  // value or, for enumerate and zip, its parts.
  type Item = Value | Item[];
  interface Items { count: Value; at(k: Value): Item }
  const one = (x: Expr | undefined, what: string) => x ?? refuse(`${what} without an argument`);
  const iterator = (e: Expr | undefined) => !!e && ((e.k === "Attribute" && e.attr === "flat") || (e.k === "Call" && e.func.k === "Name" &&
    !locals.has(e.func.id) && ["enumerate", "zip", "reversed"].includes(resolve(e.func).kind)));
  function items(e: Expr): Items {
    const kind = e.k === "Call" && e.func.k === "Name" && !locals.has(e.func.id) ? resolve(e.func).kind : "";
    if (e.k === "Call" && ["range", "enumerate", "zip", "reversed"].includes(kind)) {
      const kw = e.keywords[0];
      if (e.keywords.length > (kind === "enumerate" ? 1 : 0) || (kw && kw.arg !== "start")) refuse(`a keyword argument of ${kind} is not supported`);
      if (kind === "range") {
        const { start, stop, step, zero } = bounds(e), n = (step as Inst).op === "const" && Number((step as Inst).imm);
        if (!n) return refuse("the step of a range inside enumerate, zip or reversed is not a constant");
        if (!Number.isSafeInteger(n)) return refuse("the step of a range inside enumerate, zip or reversed is past 2**53");
        const count = zero && n === 1 ? stop : bin("//", bin("+", bin("-", stop, start), constant(n - Math.sign(n))), step);
        return { count, at: k => zero && n === 1 ? k : bin("+", start, n === 1 ? k : bin("*", k, step)) };
      }
      if (kind === "zip") {
        const all = e.args.map(items);
        one(e.args[0], "zip");
        return { count: all.map(x => x.count).reduce((x, y) => choose(cmp("<", y, x), () => y, () => x)), at: k => all.map(x => x.at(k)) };
      }
      if (kind === "reversed" && iterator(e.args[0])) return refuse("reversed of an iterator is not supported");
      const from = items(one(e.args[0], kind));
      if (e.args.length > (kind === "enumerate" && !kw ? 2 : 1)) refuse(`these arguments of ${kind} are not supported`);
      if (kind === "reversed") return { count: from.count, at: k => from.at(bin("-", bin("-", from.count, constant(1)), k)) };
      const first = kw?.value ?? e.args[1], start = first && whole(expr(first));
      return { count: from.count, at: k => [start ? bin("+", start, k) : k, from.at(k)] };
    }
    if (e.k === "Attribute" && e.attr === "flat" && !(rootName(e) !== null && scope.module(e.value))) {
      const a = expr(e.value);
      return { count: defer([a], ([t]) => t.k === "arr" ? { ty: PY_INT, imm: (_: Ctx, v: any) => v.size } : refuse(`.flat of ${plain(t)} is not supported`)),
        at: k => defer([a, k], flatElement) };
    }
    const a = expr(e);
    return { count: len(a), at: k => defer([a, k], ts => pythonIndex([a, k], ts, [false])) };
  }
  const pack = (x: Item): Value => Array.isArray(x) ? b.emit("tuple", x.map(pack), { flavor: "py" }) : x;
  function bind(t: Expr, x: Item) {
    if (Array.isArray(x) && (t.k === "Tuple" || t.k === "List") && t.elts.length === x.length && !t.elts.some(y => y.k === "Starred")) t.elts.forEach((y, k) => bind(y, x[k]));
    else assign(t, pack(x));
  }
  function bounds(e: Extract<Expr, { k: "Call" }>) {
    if (e.keywords.length || !e.args.length || e.args.length > 3) refuse("these arguments of range are not supported");
    const xs = e.args.map(x => whole(expr(x)));
    return { xs, start: xs.length === 1 ? constant(0) : xs[0], stop: xs.length === 1 ? xs[0] : xs[1], step: xs[2] ?? constant(1), zero: xs.length === 1 };
  }

  // A loop over a tuple or list written out, or over a tuple whose length is
  // known: the body once for each item, as the items may have different types.
  let copies = 0;
  function unrolled(e: Expr): Value[] | null {
    if (e.k === "Tuple" || e.k === "List") return e.elts.some(x => x.k === "Starred") ? null : e.elts.map(expr);
    const v = e.k === "Name" && locals.has(e.id) ? env.get(e.id) : undefined;
    if (!v) return null;
    if ((v as Inst).op === "tuple") return (v as Inst).args;
    const ty = v.ty;
    return ty?.k === "tuple" ? ty.els.map((el, k) => defer([v], () => ({ op: "item", imm: k, ty: el }))) : null;
  }
  function unroll(s: Extract<Stmt, { k: "For" }>, values: Value[]) {
    const outer = loop, breaks: Exit[] = [];
    for (const v of values) {
      if ((copies += s.body.length) > 400) refuse("a loop over a tuple is too long to write out");
      const nexts: Exit[] = [], leave = (to: Exit[]) => () => {
        const end = b.newBlock();
        b.br(end);
        to.push({ block: end, env });
      };
      loop = { next: leave(nexts), stop: leave(breaks) };
      env = new Map(env);
      assign(s.target, v);
      statements(s.body);
      nexts.push(here());
      merge(nexts);
      if (b.block.term) break;
    }
    loop = outer;
    if (!b.block.term) statements(s.orelse);
    merge([here(), ...breaks]);
  }

  // What Sage's srange, [a..b] and lists of integers give a for loop: the bounds of a range, or a list.
  function source_(e: Extract<Expr, { k: "Call" }>): { bounds?: [Value, Value, Value]; list?: Value } | null {
    const f = e.func;
    const method = isMethod(f);
    const { kind, value } = method ? { kind: "sage." + f.attr, value: null } : resolve(f);
    if (!kind.startsWith("sage.") || e.keywords.length) return null;
    const name = kind.slice(5);
    if (isList(name, method)) {
      const xs = [...(method ? [f.value] : []), ...e.args].map(expr);
      return { list: defer(xs, ts => listed(name, value, ts)) };
    }
    if (method) return null;
    if ((name === "srange" || name === "xsrange") && e.args.length >= 1 && e.args.length <= 3) {
      const xs = e.args.map(expr);
      return { bounds: xs.length === 1 ? [constant(0), xs[0], constant(1)] : [xs[0], xs[1], xs[2] ?? constant(1)] };
    }
    if (name !== "ellipsis_range" && name !== "ellipsis_iter") return null;
    // [a..b] and [a, b..c]
    const at = e.args.length - 2, dots = e.args[at];
    if ((at !== 1 && at !== 2) || !(dots.k === "Const" && dots.value.t === "Ellipsis") && !(dots.k === "Name" && dots.id === "Ellipsis" && resolve(dots).value === R.builtins.Ellipsis)) return refuse("this list of integers is not supported");
    const xs = [...e.args.slice(0, at), e.args[at + 1]].map(expr);
    const last = xs[at];
    if (at === 1) return { bounds: [xs[0], bin("+", last, constant(1)), constant(1)] };
    const step = bin("-", xs[1], xs[0]);
    return { bounds: [xs[0], choose(cmp(">", step, constant(0)), () => bin("+", last, constant(1)), () => bin("-", last, constant(1))), step] };
  }
  let loop: { next(): void; stop(): void } | undefined;
  function repeat(s: Extract<Stmt, { k: "For" | "While" }>) {
    const values = s.k === "For" ? unrolled(s.iter) : null;
    if (values) return unroll(s as Extract<Stmt, { k: "For" }>, values);
    const outer = loop;
    let source: Items | undefined, start: Value, stop: Value, step: Value;
    const writes = bindings([{ ...s, orelse: [] }]);
    const names = [...env.keys()].filter(n => writes.has(n.replace("?", "")));
    const inputs = names.map(n => env.get(n)!);
    if (s.k === "For") {
      const e = s.iter;
      const of = e.k === "Call" ? source_(e) : null;
      if (of?.bounds) {
        [start, stop, step] = of.bounds;
        defer([start, stop, step], ts => {
          ints(ts);
          return { ty: NONE, imm: (_: Ctx, a: number, z: number, d: number) => d === 0 ? bail("zero range step") : null };
        });
      } else if (of) {
        const list = of.list!;
        source = { count: len(list), at: k => defer([list, k], ts => pythonIndex([list, k], ts, [false])) };
        start = constant(0); stop = source.count; step = constant(1);
      } else if (e.k === "Call" && e.func.k === "Name" && !locals.has(e.func.id) && resolve(e.func).kind === "range") {
        const r = bounds(e), xs = r.xs;
        ({ start, stop, step } = r);
        defer(xs, ts => {
          ints(ts);
          return { ty: NONE, imm: (_: Ctx, a: number, z: number, d: number) => d === 0 ? bail("zero range step") : null };
        });
      } else {
        source = items(e); start = constant(0); stop = source.count; step = constant(1);
      }
      inputs.push(start);
    }
    const head = b.newBlock(s.k === "For" ? [...names, "$i"] : names, true);
    b.br(head, inputs);
    b.at(head);
    env = new Map(env);
    head.params.forEach(slot);
    const index = head.params[names.length];
    const test = s.k === "While" ? expr(s.test) : (step! as Inst).op === "const" ?
      cmp(Number((step! as Inst).imm) < 0 ? ">" : "<", index, stop!) : choose(cmp(">", step!, constant(0)), () => cmp("<", index, stop), () => cmp(">", index, stop));
    const body = b.newBlock(), done = b.newBlock();
    b.cbr(test, body, done);
    const breaks: Exit[] = [];
    loop = {
      next() {
        const args = names.map(n => env.get(n)!);
        if (index) args.push(bin("+", index, step));
        b.br(head, args);
      },
      stop() {
        const end = b.newBlock();
        b.br(end);
        breaks.push({ block: end, env });
      },
    };
    const before = new Map(env);
    b.at(body);
    if (s.k === "For") bind(s.target, source ? source.at(index) : index);
    statements(s.body);
    if (!b.block.term) loop.next();
    loop = outer;
    env = before;
    b.at(done);
    statements(s.orelse);
    merge([here(), ...breaks]);
  }
  function statements(body: Stmt[]) {
    for (const s of body) {
      if (b.block.term) break;
      b.line = s.line;
      atLine(s.line, () => statement(s));
    }
  }
  function statement(s: Stmt) {
    switch (s.k) {
      case "Pass": break;
      case "Expr":
        if (s.value.k !== "Const") expr(s.value);
        break;
      case "Return": b.ret(s.value ? expr(s.value) : null); break;
      case "Raise": b.deopt("raise"); break;
      case "Assert": {
        if (s.dropped) break;
        const x = expr(s.test), ok = b.newBlock(), fail = b.newBlock();
        b.cbr(x, ok, fail);
        b.at(fail).deopt("a failed assertion");
        b.at(ok);
        break;
      }
      case "Break": loop!.stop(); break;
      case "Continue": loop!.next(); break;
      case "For": case "While": repeat(s); break;
      case "If": {
        const x = expr(s.test), yes = b.newBlock(), no = b.newBlock(), old = new Map(env);
        b.cbr(x, yes, no);
        b.at(yes); statements(s.body); const left = here();
        env = old; b.at(no); statements(s.orelse);
        merge([left, here()]);
        break;
      }
      case "Assign": {
        const x = expr(s.value);
        for (const t of s.targets) assign(t, x);
        break;
      }
      case "AnnAssign": if (s.value) assign(s.target, expr(s.value)); break;
      case "AugAssign": {
        const t = s.target;
        if (s.op === "@") return refuse("@= is not supported");
        if (t.k === "Name") {
          const v = bin(s.op, expr(t), expr(s.value), s.sage);
          v.flavor = inSage(v) ? "sage inplace" : "inplace";
          assign(t, v);
        }
        else if (t.k === "Subscript") {
          const addr = address(t);
          const x = defer(addr.args, ts => pythonIndex(addr.args, ts, addr.slices));
          put(addr, bin(s.op, x, expr(s.value), s.sage));
        } else refuse(`${s.op.replace("sage", "")}= on ${spell(t)} is not supported`);
        break;
      }
      default: refuse(`${STATEMENTS[s.k] ?? `the statement ${s.k} is`} not supported`);
    }
  }
  statements(def.body);
  if (!b.block.term) b.ret(null);
  infer(b.fn, { ...SAGE, deferred: rules, result(i, ts) {
    const rule = rules.get(i);
    if (i.sage && !(ts[0].k === "arr" && i.flavor?.endsWith("inplace"))) besideNumPy(i.sage, ts);
    if (rule && !takesQ.has(i) && ts.some(hasRational)) return refuse("a Rational is used where compiled code takes none");
    if (!rule && ts.some(t => t.k === "arr") &&
        ["neg", "abs", "inv", "cmp", "add", "sub", "mul", "div", "fdiv", "mod", "pow", "band", "bor", "bxor", "shl", "shr"].includes(i.op)) {
      if (ts.some(hasRational)) return refuse("a Rational and an array in one operation");
      const op = i.op === "cmp" ? String(i.imm) : i.op;
      const inplace = i.flavor?.endsWith("inplace"), number = inSage(i) ? "sage" : "py";
      const resolve = (args: Ty[]) => {
        const r = elementwise(op, args), a = args[0];
        if (!inplace) return r;
        // b += a changes b itself, for everyone who has it. A number that
        // becomes an array is a new one.
        i.flavor = a.k === "arr" ? "inplace" : number;
        if (a.k !== "arr") return r;
        if (r.ty.k !== "arr" || tyKey(r.ty) !== tyKey(a)) return refuse(`${plain(a)} can't hold the result of the operation in place`);
        return r;
      };
      rules.set(i, resolve);
      const r = resolve(ts);
      i.op = r.op;
      i.imm = r.imm;
      return r.ty;
    }
    if (i.op === "pow" && inSage(i) && integral(ts[0]) && ts[0].k === "scalar" && tyKey(ts[1]) === "int:py" &&
        !((i.args[1] as Inst).op === "const" && Number((i.args[1] as Inst).imm) >= 0)) {
      const q = ts[0].box === "qq";
      const resolve: Rule = ([a]) => tyKey(a) === tyKey(ts[0]) ? { op: "callRuntime", ty: q ? QQ_INT : PY_INT, imm: power } : refuse("the type of an operand of ^ changes");
      rules.set(i, resolve);
      takesQ.add(i);
      const r = resolve(ts);
      i.op = r.op!;
      i.imm = r.imm;
      return r.ty;
    }
    if (i.op === "pow" && ts.every(t => tyKey(t) === "int:py")) {
      const exponent = i.args[1] as Inst;
      if (exponent.op !== "const" || Number(exponent.imm) < 0) {
        // Dynamic powers need the runtime: the result can be an int or float.
        rules.set(i, args => {
          if (!args.every(t => tyKey(t) === "int:py")) return refuse("the type of an operand of ** changes");
          return { op: "callRuntime", imm: "power", ty: union([PY_INT, PY_FLOAT]) };
        });
        i.op = "callRuntime";
        i.imm = "power";
        return union([PY_INT, PY_FLOAT]);
      }
    }
    if (!rule) return SAGE.result(i, ts);
    const r = rule(ts);
    if (r.op) i.op = r.op;
    i.imm = r.imm;
    if (i.op === "load" || i.op === "store") i.flavor = "py";
    return r.ty;
  } });
  for (const i of rules.keys()) if (i.op === "item") i.args.length = 1;
  directElements(b.fn);
  wholeArrays(b.fn, typeof process !== "undefined" && !!process.env.SAGEBRUSH_JIT_DUMP);
  return b.fn;
}
