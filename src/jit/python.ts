// Python statements to SSA. A local is a Value in the current environment. Only
// names defined on every incoming edge are readable at a join. A loop carries
// the entry bindings it can change, with a private induction variable for for.
import type { Expr, Stmt } from "../ast";
import { Builder, type Block, type Fn, type Inst, type Op, type Ty, type Value, NONE, arr, rpo, successors, tyKey, union } from "./ir";
import { infer, refuse } from "./infer";
import { PYTHON, PY_INT, PY_BOOL, PY_FLOAT, NP_FLOAT, NP_INT, NP_BOOL } from "./contract-python";
import { bail, type Ctx } from "./rt";
import { R } from "../runtime/index";
import { SELF } from "./emit-js";
import { SAGE, QQ_INT, hasRational, inSage, integral } from "./contract-sage";
import { convert, isList, listed, power, quotient, sageCall } from "./sage";
import { arrayOp, pythonIndex, runtimeCall, randomDraw, copied } from "./python-ops";

export type Def = Extract<Stmt, { k: "FunctionDef" }>;
export interface Binding { kind: string; value: any }
export interface Scope {
  lookup(e: Expr): Binding;
  global(e: Expr): { ty: Ty; read: () => any };
  callee(f: any, args: Ty[]): { ty: Ty; run: Function };
  /** Whether `f` is the function being lowered. */
  self(f: any): boolean;
}
const binary: Record<string, Op> = { "+": "add", "-": "sub", "*": "mul", "/": "div", "//": "fdiv", "%": "mod", "**": "pow",
  "sage/": "div", "sage**": "pow", "&": "band", "|": "bor", "^": "bxor", "<<": "shl", ">>": "shr" };
const relations: Record<string, string> = { "<": "lt", "<=": "le", ">": "gt", ">=": "ge", "==": "eq", "!=": "ne" };
const ints = (ts: Ty[]) => {
  if (!ts.every(t => tyKey(t) === "int:py")) refuse("expected integer sizes or range bounds");
};

function bindings(body: Stmt[], names = new Set<string>()) {
  function bind(x: Expr) {
    if (x.k === "Name") names.add(x.id);
    if (x.k === "Tuple") x.elts.forEach(bind);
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
export function lower(def: Def, types: Ty[], bound: Set<string>, scope: Scope) {
  const p = def.args;
  if (def.isAsync || p.vararg || p.kwarg || p.kwonly.length || types.length !== p.args.length) refuse("this parameter list");
  const b = new Builder(def.name, PYTHON.name, p.args.map(({ name }, i) => ({ name, ty: types[i] })));
  let env: Env = new Map(b.fn.params.map(v => [v.name, v]));
  const locals = new Set([...bound, ...env.keys()]);
  const constant = (n: number) => b.const(n, PY_INT);
  const none = () => b.const(null, NONE);
  const checkGlobal = (e: Expr) => {
    let x = e;
    while (x.k === "Attribute") x = x.value;
    if (x.k !== "Name" || locals.has(x.id)) return refuse("an indirect call");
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
  const bin = (op: string, x: Value, y: Value) =>
    b.emit(binary[op] ?? refuse("operator " + op), [x, y], { flavor: op.startsWith("sage") ? "sage" : "py", deopt: op });
  // (these take a whole Rational: what does not say so is not compiled for one)
  const takesQ = new Set<Inst>();
  const deferQ = (args: Value[], rule: Rule, op?: Op) => {
    const i = defer(args, rule, op);
    takesQ.add(i);
    return i;
  };
  const cmp = (op: string, x: Value, y: Value) => {
    if (op === "is" || op === "is not") return deferQ([x, y], ([a, d]) => {
      if (a.k !== "none" && d.k !== "none") return refuse("identity comparison");
      return { ty: PY_BOOL, imm: (_: Ctx, left: any, right: any) => (left === right) === (op === "is") };
    });
    return b.emit("cmp", [x, y], { imm: relations[op] ?? refuse("comparison " + op) });
  };
  function choose(test: Value, yes: () => Value, no: () => Value) {
    const l = b.newBlock(), r = b.newBlock(), end = b.newBlock(["result"]);
    b.cbr(test, l, r);
    b.at(l); const a = yes(); b.br(end, [a]);
    b.at(r); const d = no(); b.br(end, [d]);
    b.at(end);
    return end.params[0];
  }
  function expr(e: Expr): Value {
    switch (e.k) {
      case "Name":
        if (locals.has(e.id)) return env.get(e.id) ?? refuse("possibly unbound " + e.id);
        return global(e);
      case "Attribute": {
        if (e.attr === "shape" || e.attr === "size" || e.attr === "ndim") {
          const x = expr(e.value);
          if (e.attr === "shape") return b.emit("shape", [x], { flavor: "py" });
          return defer([x], ([a]) => {
            if (a.k !== "arr") refuse("attribute of a non-array");
            return { ty: PY_INT, imm: (_: Ctx, v: any) => v[e.attr] };
          });
        }
        return global(e);
      }
      case "Const": {
        const v = e.value;
        if (v.t === "int") return Number.isSafeInteger(Number(v.v)) ? constant(Number(v.v)) : b.const(v.v, PY_INT);
        if (v.t === "float") return b.const(v.v, PY_FLOAT);
        if (v.t === "bool") return b.const(v.v, PY_BOOL);
        if (v.t === "None") return none();
        return refuse("a " + v.t + " constant");
      }
      case "Tuple": return b.emit("tuple", e.elts.map(expr), { flavor: "py" });
      case "BinOp": return bin(e.op, expr(e.left), expr(e.right));
      case "UnaryOp": {
        const x = expr(e.operand);
        // (+x of a float is x itself)
        if (e.op === "+") return deferQ([x], ([t]) => t.k === "scalar" && !(t.rep === "bool" && t.box === "np") ?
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
        const args = [a];
        const slices = axes.map(x => {
          if (x.k === "Slice") args.push(...[x.lower, x.upper, x.step].map(v => v ? expr(v) : none()));
          else args.push(expr(x));
          return x.k === "Slice";
        });
        return defer(args, ts => {
          if (ts[0].k === "tuple" && e.index.k === "Tuple") return refuse("tuple index");
          return pythonIndex(args, ts, slices);
        });
      }
      default: return refuse("the expression " + e.k);
    }
  }
  function global(e: Expr) {
    const { ty, read } = scope.global(checkGlobal(e));
    return b.emit("callRuntime", [], { ty, imm: read });
  }
  function call(e: Extract<Expr, { k: "Call" }>): Value {
    const f = e.func;
    // (of a local, or of the value of an expression)
    const method = f.k === "Attribute" && (f.value.k === "Name" ? locals.has(f.value.id) : f.value.k !== "Attribute");
    const { kind, value } = method ? { kind: "method." + f.attr, value: null } : resolve(f);
    const kw = e.keywords[0];
    if (e.keywords.length > 1 || (kw && (!kw.arg || kw.arg !== (kind.startsWith("np.random.") ? "size" : "dtype"))))
      refuse("keywords for " + kind);
    if (["np.empty", "np.zeros", "np.ones"].includes(kind)) {
      if (!e.args.length || e.args.length + e.keywords.length > 2) refuse("allocation arguments");
      const dt = e.args[1] ?? kw?.value;
      const key = dt ? resolve(dt).kind : "float";
      const el = ["float", "np.float64"].includes(key) ? NP_FLOAT : ["int", "np.int64"].includes(key) ? NP_INT :
        ["bool", "np.bool_"].includes(key) ? NP_BOOL : refuse("array dtype");
      const shape = e.args[0];
      const dims = shape.k === "Tuple" ? shape.elts.map(expr) : [expr(shape)];
      if (dims.length !== 1 && dims.length !== 2) refuse("array rank");
      return defer(dims, ts => {
        const ds = shape.k !== "Tuple" && ts[0].k === "tuple" ? ts[0].els : ts;
        ints(ds);
        if (ds.length !== 1 && ds.length !== 2) return refuse("shape rank");
        return { ty: arr(el, ds.length), imm: kind };
      }, "alloc");
    }
    const sage = kind.startsWith("sage.") ? kind.slice(5) : "";
    // floor(a/b), ceil(a/b) and int(a/b) round the quotient: it need not be whole.
    const inner = e.args.length === 1 && !kw ? e.args[0] : null;
    if (["sage.floor", "sage.ceil", "int"].includes(kind) && inner?.k === "BinOp" && inner.op === "sage/")
      return deferQ([expr(inner.left), expr(inner.right)], ts => quotient(sage || "int", ts));
    const xs = method ? [expr(f.value), ...e.args.map(expr)] : e.args.map(expr);
    if (sage) {
      if (kw) refuse("keywords for " + sage);
      if (["ZZ", "Integer", "QQ", "floor", "ceil"].includes(sage)) return deferQ(xs, ts => convert(sage, ts));
      return deferQ(xs, ts => sageCall(sage, value, ts));
    }
    if (method && !kw && (e.args.length || !["copy", "sum", "mean"].includes(f.attr))) return defer(xs, ts =>
      tyKey(ts[0]) === "int:py" ? sageCall(f.attr, null, ts) : refuse(e.args.length ? "arguments for " + kind : "the method " + f.attr));
    if (kind.startsWith("np.random.")) {
      if (kw && (kind === "np.random.rand" || xs.length >= (kind === "np.random.randint" ? 3 : 1))) refuse("random size");
      if (kind === "np.random.randint" && xs.length === 1) xs.unshift(constant(0));
      if (kw) xs.push(expr(kw.value));
      const i = defer(xs, ts => { ints(ts); return randomDraw(kind, value, ts.length); }, "rng");
      i.effect = "rng";
      return i;
    }
    if (kw || (method && e.args.length)) refuse("arguments for " + kind);
    if (kind === "jit" && scope.self(value)) {
      // The result has the type of the returns inferred so far. A recursion
      // without a loop is still interruptible.
      b.fn.entry.poll = true;
      return deferQ(xs, ts => {
        if (ts.length !== types.length || ts.some((t, k) => tyKey(t) !== tyKey(types[k])))
          return refuse("a recursive call with arguments of other types");
        return { ty: b.fn.ret, imm: SELF };
      }, "call");
    }
    if (kind === "jit") return deferQ(xs, ts => {
      const sub = scope.callee(value, ts);
      return { ty: sub.ty, imm: sub.run };
    }, "call");
    if (kind === "min" || kind === "max") {
      if (xs.length < 2) refuse("one-argument " + kind);
      return xs.reduce((x, y) => choose(cmp(kind === "min" ? "<" : ">", y, x), () => y, () => x));
    }
    if (xs.length === 1) {
      const [x] = xs;
      if (kind === "len") return len(x);
      if (kind === "abs") return b.emit("abs", xs);
      if (kind === "int" || kind === "float" || kind === "bool")
        return b.emit("cast", xs, { ty: kind === "int" ? PY_INT : kind === "float" ? PY_FLOAT : PY_BOOL });
      if (kind === "method.copy") return b.emit("copy", xs);
      if (kind === "np.copy") return defer(xs, ([t]) => copied(value, t));
      if (["np.median", "np.sum", "np.mean", "method.mean", "method.sum"].includes(kind))
        return b.emit("reduce", xs, { imm: kind.split(".")[1], deopt: kind });
      if (["math.sqrt", "math.floor", "math.ceil", "math.trunc", "math.fabs"].includes(kind))
        return b.emit("math", xs, { imm: kind.slice(5), deopt: kind });
    }
    return defer(xs, ts => runtimeCall(kind, value, ts));
  }

  function address(e: Extract<Expr, { k: "Subscript" }>) {
    return [expr(e.value), ...(e.index.k === "Tuple" ? e.index.elts : [e.index]).map(expr)];
  }
  function assign(t: Expr, v: Value) {
    if (t.k === "Name") env.set(t.id, v);
    else if (t.k === "Subscript") b.emit("store", [...address(t), v], { flavor: "py", effect: "store" });
    else if ((t.k === "Tuple" || t.k === "List") && !t.elts.length) refuse("unpacking into no variables");
    else if (t.k === "Tuple") t.elts.forEach((x, k) => {
      assign(x, defer([v], ([ty]) => ty.k === "tuple" && ty.els.length === t.elts.length ?
        { op: "item", imm: k, ty: ty.els[k] } : refuse("unpacking this value")));
    });
    else refuse("assignment to " + t.k);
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
    for (const p of join.params) env.set(p.name, p);
  }

  // What Sage's srange, [a..b] and lists of integers give a for loop: the bounds of a range, or a list.
  function source_(e: Extract<Expr, { k: "Call" }>): { bounds?: [Value, Value, Value]; list?: Value } | null {
    const f = e.func;
    const method = f.k === "Attribute" && (f.value.k === "Name" ? locals.has(f.value.id) : f.value.k !== "Attribute");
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
    if ((at !== 1 && at !== 2) || dots.k !== "Name" || dots.id !== "Ellipsis" || resolve(dots).value !== R.builtins.Ellipsis) return refuse("this list of integers");
    const xs = [...e.args.slice(0, at), e.args[at + 1]].map(expr);
    const last = xs[at];
    if (at === 1) return { bounds: [xs[0], bin("+", last, constant(1)), constant(1)] };
    const step = bin("-", xs[1], xs[0]);
    return { bounds: [xs[0], choose(cmp(">", step, constant(0)), () => bin("+", last, constant(1)), () => bin("-", last, constant(1))), step] };
  }
  let loop: { next(): void; stop(): void } | undefined;
  function repeat(s: Extract<Stmt, { k: "For" | "While" }>) {
    const outer = loop;
    let source: Value | undefined, start: Value, stop: Value, step: Value;
    const writes = bindings(s.body);
    const names = [...env.keys()].filter(n => writes.has(n) || (s.k === "For" && s.target.k === "Name" && s.target.id === n));
    const inputs = names.map(n => env.get(n)!);
    if (s.k === "For") {
      const e = s.iter;
      if (s.target.k !== "Name") refuse("for target");
      const of = e.k === "Call" ? source_(e) : null;
      if (of?.bounds) {
        [start, stop, step] = of.bounds;
        defer([start, stop, step], ts => {
          ints(ts);
          return { ty: NONE, imm: (_: Ctx, a: number, z: number, d: number) => d === 0 ? bail("zero range step") : null };
        });
      } else if (of) {
        source = of.list!; start = constant(0); stop = len(source); step = constant(1);
      } else if (e.k === "Call" && resolve(e.func).kind === "range") {
        if (e.keywords.length || !e.args.length || e.args.length > 3) refuse("range arguments");
        const xs = e.args.map(expr);
        start = xs.length === 1 ? constant(0) : xs[0];
        stop = xs.length === 1 ? xs[0] : xs[1];
        step = xs[2] ?? constant(1);
        defer(xs, ts => {
          ints(ts);
          return { ty: NONE, imm: (_: Ctx, a: number, z: number, d: number) => d === 0 ? bail("zero range step") : null };
        });
      } else {
        source = expr(e); start = constant(0); stop = len(source); step = constant(1);
      }
      inputs.push(start);
    }
    const head = b.newBlock(s.k === "For" ? [...names, "$i"] : names, true);
    b.br(head, inputs);
    b.at(head);
    env = new Map(env);
    head.params.forEach(p => env.set(p.name, p));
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
    if (s.k === "For") assign(s.target, source ? defer([source, index], ts => pythonIndex([source!, index], ts, [false])) : index);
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
      switch (s.k) {
        case "Pass": break;
        case "Expr":
          if (s.value.k !== "Const") expr(s.value);
          break;
        case "Return": b.ret(s.value ? expr(s.value) : null); break;
        case "Raise": b.deopt("raise"); break;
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
          if (t.k === "Name") {
            const v = bin(s.op, expr(t), expr(s.value));
            v.flavor = inSage(v) ? "sage inplace" : "inplace";
            assign(t, v);
          }
          else if (t.k === "Subscript") {
            const addr = address(t);
            const x = b.emit("load", addr, { flavor: "py" });
            b.emit("store", [...addr, bin(s.op, x, expr(s.value))], { effect: "store", flavor: "py" });
          } else refuse("augmented assignment target");
          break;
        }
        default: refuse("statement " + s.k);
      }
    }
  }
  statements(def.body);
  if (!b.block.term) b.ret(null);
  infer(b.fn, { ...SAGE, deferred: rules, result(i, ts) {
    const rule = rules.get(i);
    if (rule && !takesQ.has(i) && ts.some(hasRational)) return refuse("a Rational here");
    if (!rule && ts.some(t => t.k === "arr") &&
        ["neg", "cmp", "add", "sub", "mul", "div"].includes(i.op)) {
      if (i.flavor?.endsWith("inplace")) return refuse("in-place array arithmetic");
      const op = i.op === "cmp" ? String(i.imm) : i.op;
      const resolve = (args: Ty[]) => arrayOp(op, args);
      rules.set(i, resolve);
      const r = resolve(ts);
      i.op = r.op!;
      i.imm = r.imm;
      return r.ty;
    }
    if (i.op === "pow" && inSage(i) && integral(ts[0]) && ts[0].k === "scalar" && tyKey(ts[1]) === "int:py" &&
        !((i.args[1] as Inst).op === "const" && Number((i.args[1] as Inst).imm) >= 0)) {
      const q = ts[0].box === "qq";
      const resolve: Rule = ([a]) => tyKey(a) === tyKey(ts[0]) ? { op: "callRuntime", ty: q ? QQ_INT : PY_INT, imm: power } : refuse("changing integer power operands");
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
          if (!args.every(t => tyKey(t) === "int:py")) return refuse("changing integer power operands");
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
    if (i.op === "load") i.flavor = "py";
    return r.ty;
  } });
  for (const i of rules.keys()) if (i.op === "item") i.args.length = 1;
  directElements(b.fn);
  return b.fn;
}
