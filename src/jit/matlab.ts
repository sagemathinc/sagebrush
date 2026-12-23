// MATLAB functions to SSA, from the syntax tree of src/matlab.ts (design/jit.md §2.2), never from the Python it is
// translated to. A variable is a Value in the current environment. An array changes in place, as the interpreter's
// does: an argument the function changes is copied first, and an assignment of a variable copies it.
//
// A name is a variable from its first assignment in the text on, a function before it, as the translator has it. A
// variable that some path leaves without a value is carried with a flag, and reading it there deopts: the
// interpreter then raises MATLAB's error. Those flags cost something in a loop, so only the names that need one get
// it: a read that finds a name dropped at a join notes the name, and the lowering starts over.
import type { Expr as SourceExpr, FuncDef, LValue, Stmt as SourceStmt } from "../matlab";
import { Builder, type Block, type Fn, type Inst, type Op, type Ty, type Value, NONE, tyKey } from "./ir";
import { Refusal, infer, refuse } from "./infer";
import { H, INTR, newCtx } from "./rt";
import {
  BUILTINS, CONSTANTS, TEXT, INLINE, LOGICAL, MATLAB, NUM, NUMS, TESTS, make, type MInst, type Note, type Resolution, builtin, isScalar, matrix, name as typeName,
  lastIn, own, rangeAt, rangeClass, rangeLast, rangeSteps, resolve, transpose,
} from "./matlab-ops";

type Expr = SourceExpr;
type Stmt = SourceStmt;
export type Def = FuncDef;
export interface Scope {
  /** Whether the name is a function of the same file. */
  local(name: string): boolean;
  /** The compiled function for a call of a marked function of the file, or a refusal. */
  callee(name: string, nargout: number, ts: Ty[]): { ty: Ty; run: Function };
  /** Notes that the code relies on the name being the built-in function; a refusal where it isn't. */
  builtin(name: string): void;
}

const ARITH: Record<string, [Op, boolean]> = { "+": ["add", false], "-": ["sub", false], ".*": ["mul", false], "*": ["mul", true], "./": ["div", false], "/": ["div", true] };
const RELATION: Record<string, string> = { "<": "lt", "<=": "le", ">": "gt", ">=": "ge", "==": "eq", "~=": "ne", "!=": "ne" };

/** The names a statement list assigns, those assigned through an index apart: every statement's, also of those the
 * lowering refuses, as in code that never runs they still make their names variables. */
interface Uses { set: Set<string>; indexed: Set<string> }
function assignments(body: Stmt[], out: Uses = { set: new Set(), indexed: new Set() }): Uses {
  for (const s of body) {
    if (s.k === "assign") for (const v of s.lhs) if (v) (v.path.length ? out.indexed : out.set).add(v.name);
    if (s.k === "for") out.set.add(s.v);
    if (s.k === "for" || s.k === "while") assignments(s.body, out);
    if (s.k === "if") { for (const [, b] of s.clauses) assignments(b, out); if (s.els) assignments(s.els, out); }
    if (s.k === "switch") { for (const [, b] of s.cases) assignments(b, out); if (s.otherwise) assignments(s.otherwise, out); }
    if (s.k === "try") { if (s.id) out.set.add(s.id); assignments(s.body, out); assignments(s.handler, out); }
    if (s.k === "global" || s.k === "persistent") for (const n of s.names) out.set.add(n);
  }
  return out;
}

// (the generated code nests a block of JavaScript for each: past this many, engines run out of stack parsing it)
const MOST_BLOCKS = 1000;

interface Slot { v: Value; /** Whether the variable has a value here; null: it surely has. */ set: Value | null }
type Env = Map<string, Slot>;
/** Some reads found a variable dropped at a join: the lowering starts over, with flags for those variables. */
class Restart extends Error {}

export function lowerMatlab(def: Def, types: Ty[], nargout: number, scope: Scope): Fn {
  const tracked = new Set<string>();
  for (;;) {
    const before = tracked.size;
    try {
      const fn = lowerOnce(def, types, nargout, scope, tracked);
      if (tracked.size === before) return fn;
    } catch (e) {
      // (a refusal after a dropped variable may be about its stand-in)
      if (!(e instanceof Restart || e instanceof Refusal) || tracked.size === before) throw e;
    }
  }
}

function lowerOnce(def: Def, types: Ty[], nargout: number, scope: Scope, tracked: Set<string>): Fn {
  if (def.nested) refuse("a function with nested functions");
  if (def.args.length || def.outArgs) refuse("an arguments block");
  if (def.params.includes("varargin") || def.outs.includes("varargout")) refuse("varargin or varargout");
  if (def.params.includes("~")) refuse("an ignored argument");
  if (types.length > def.params.length) refuse("too many arguments");
  if (!def.outs.length) refuse("a function without outputs");
  if (nargout > def.outs.length) refuse("too many outputs");
  const written = assignments(def.body), own_ = [...def.params, ...def.outs, ...written.set, ...written.indexed];
  // (a statement that is a value alone sets ans)
  if (own_.includes("ans")) refuse("a variable named ans");
  const b = new Builder(def.name, MATLAB.name, types.map((ty, i) => ({ name: def.params[i], ty })));
  // (the names that are variables at this point of the text)
  const vars = new Set([...def.params, ...def.outs]);
  let env: Env = new Map();

  const before = tracked.size, ctx = newCtx();
  // (Stop, while a long function is compiled)
  const poll = () => { if (INTR[0] & 17) H.intr(ctx); };
  const emit = (op: Op, args: Value[], note: Note = {}, extra: Partial<Inst> = {}) => b.emit(op, args, { flavor: "ml", deopt: op, note, ...extra } as Partial<MInst>);
  const call = (args: Value[], rule: (ts: Ty[]) => Resolution) => emit("callRuntime", args, { rule });
  const number = (x: number) => b.const(x, NUM);
  const flag = (x: boolean) => b.const(x, LOGICAL);
  const copy = (v: Value) => emit("copy", [v]);
  const changed = (n: string) => written.indexed.has(n);

  for (const p of b.fn.params) env.set(p.name, { v: changed(p.name) ? copy(p) : p, set: null });

  // (a variable only ever assigned through an index starts as [], without a value until then)
  for (const n of written.indexed) if (!written.set.has(n) && !def.params.includes(n)) env.set(n, { v: call([], () => ({ ty: NUMS, imm: () => make(0, 0) })), set: flag(false) });

  function read(n: string): Value {
    const s = env.get(n);
    if (!s) {
      if (tracked.has(n)) return refuse(`${n} is used before it has a value`);
      // (noted, and the rest read too, so that one more pass knows every such variable)
      tracked.add(n);
      return b.const(null, NONE);
    }
    if (s.set) {
      const ok = b.newBlock(), no = b.newBlock();
      b.cbr(s.set, ok, no);
      b.at(no).deopt(`${n} has no value`);
      b.at(ok);
      env.set(n, { v: s.v, set: null });
    }
    return s.v;
  }

  // ---------------------------------------------------------------- expressions
  // (the enclosing indexed variables, for `end`: innermost last)
  const indexed: { a: Value; k: number; n: number }[] = [];
  const isVar = (e: Expr) => e.k === "id" && vars.has(e.name);

  function constant(e: Expr): number | undefined {
    if (e.k === "un" && e.op === "-") { const x = constant(e.e); return x === undefined ? undefined : -x; }
    if (e.k !== "num" || !/^[\d.]+([eEdD][-+]?\d+)?$/.test(e.v)) return undefined;
    const x = Number(e.v.replace(/[dD]/, "e"));
    return Number.isNaN(x) ? undefined : x;
  }

  function expr(e: Expr): Value {
    const c = constant(e);
    if (c !== undefined) return number(c);
    switch (e.k) {
      case "num": return refuse(`the number ${e.v}`);
      // (nargin alone is the count, whatever function has the name; nargin(...) is that function)
      case "id": return isVar(e) ? read(e.name) : e.name === "nargin" ? number(types.length) : apply(e.name, [], 1);
      case "end": {
        const x = indexed[indexed.length - 1] ?? refuse("end outside an index");
        return emit("len", [x.a, number(x.k)], {}, { imm: x.n });
      }
      case "un": {
        if (e.op === "+") return emit("neg", [expr(e.e)], { fn: "plus" });
        return emit(e.op === "-" ? "neg" : "not", [expr(e.e)]);
      }
      case "post": return call([expr(e.e)], ([t]) => (t.k === "arr" ? { ty: t, imm: transpose } : t.k === "scalar" ? { ty: t, imm: (_, x) => x } : refuse(`the transpose of a ${typeName(t)}`)));
      case "bin": return binary(e);
      case "index": {
        if (e.brace) return refuse("a cell array");
        if (e.e.k !== "id") return refuse("an index of a computed value");
        return isVar(e.e) ? emit("load", [read(e.e.name), ...subscripts(read(e.e.name), e.args)]) : apply(e.e.name, e.args, 1);
      }
      case "matrix": {
        if (e.cell) return refuse("a cell array");
        const cols = e.rows[0]?.length ?? 0;
        if (e.rows.some((r) => r.length !== cols)) return refuse("a matrix of unequal rows");
        if (!cols) return call([], () => ({ ...builtin("zeros", [NUM, NUM], []), imm: (c2) => builtin("zeros", [NUM, NUM], []).imm!(c2, 0, 0) }));
        return call(e.rows.flat().map(expr), (ts) => matrix(e.rows.length, cols, ts));
      }
      // (a class's name, or an option, of a built-in: any other use refuses it)
      case "str": return b.const(e.v, TEXT);
      case "range": return refuse("a range outside a for loop");
      case "colon": return refuse("an index of a whole row or column");
      case "anon": case "handle": return refuse("a function handle");
      default: return refuse("a structure");
    }
  }

  function binary(e: Extract<Expr, { k: "bin" }>): Value {
    if (e.op === "&&" || e.op === "||") {
      const yes = b.newBlock(), no = b.newBlock(), end = b.newBlock(["test"]);
      branch(e, yes, no, false);
      b.at(yes).br(end, [flag(true)]);
      b.at(no).br(end, [flag(false)]);
      b.at(end);
      return end.params[0];
    }
    const l = expr(e.l), r = expr(e.r);
    const a = ARITH[e.op];
    if (a) return emit(a[0], [l, r], { matrix: a[1] });
    const rel = RELATION[e.op];
    if (rel) return emit("cmp", [l, r], { rel });
    if (e.op === "^" || e.op === ".^") return emit("pow", [l, r]);
    if (e.op === "&" || e.op === "|") {
      const x = truth(l), y = truth(r), next = b.newBlock(), end = b.newBlock(["test"]);
      if (e.op === "&") b.cbr(x, next, end, [], [x]); else b.cbr(x, end, next, [x]);
      b.at(next).br(end, [y]);
      b.at(end);
      return end.params[0];
    }
    return refuse(`the operator ${e.op}`);
  }
  const truth = (v: Value, whole = false) => emit("math", [v], { fn: "truth", whole });

  /** Goes to `yes` or to `no` as e says. cond: in an if's or while's condition, where & and | short-circuit too;
   * whole: e is all of it. */
  function branch(e: Expr, yes: Block, no: Block, cond: boolean, whole = false): void {
    const before = env;
    env = new Map(env);
    if (e.k === "bin" && (e.op === "&&" || e.op === "||" || (cond && (e.op === "&" || e.op === "|")))) {
      const next = b.newBlock();
      if (e.op[0] === "&") branch(e.l, next, no, cond); else branch(e.l, yes, next, cond);
      b.at(next);
      branch(e.r, yes, no, cond);
    } else if (e.k === "un" && (e.op === "~" || e.op === "!")) branch(e.e, no, yes, cond);
    else b.cbr(truth(expr(e), whole), yes, no);
    env = before;
  }

  function subscripts(a: Value, args: Expr[]): Value[] {
    if (!args.length || args.length > 2) return refuse(`${args.length} indices`);
    return args.map((x, k) => {
      indexed.push({ a, k, n: args.length });
      const v = expr(x);
      indexed.pop();
      return v;
    });
  }

  /** A call of a function: one of the file's own marked ones, or a built-in it knows. */
  function apply(f: string, args: Expr[], outs: number): Value {
    if (f === "nargin" || f === "nargout" || f === "ans") return refuse(f);
    if (scope.local(f)) {
      // (in the translated function its name is that variable everywhere, unset here)
      if (own_.includes(f)) return refuse(`${f}, a function of the file and a variable here`);
      const xs = args.map(expr);
      return emit("call", xs, { rule: (ts) => { const s = scope.callee(f, outs, ts); return { ty: s.ty, imm: s.run as any }; } });
    }
    if (outs !== 1 && f !== "size") return refuse(`${outs} outputs of ${f}`);
    if (!args.length && CONSTANTS[f]) {
      scope.builtin(f);
      return b.const(CONSTANTS[f][1], CONSTANTS[f][0]);
    }
    const inline = INLINE[f] || TESTS[f];
    if (!inline && !BUILTINS[f]) return refuse(`a call of ${f}`);
    scope.builtin(f);
    if (inline) return args.length === 1 ? emit("math", [expr(args[0])], { fn: f }) : refuse(`${f} with ${args.length} arguments`);
    // (zeros(size(A)), an array of A's size)
    const a0 = args[0];
    if (["zeros", "ones", "true", "false"].includes(f) && args.length === 1 && a0.k === "index" && !a0.brace && a0.e.k === "id" && a0.e.name === "size" && !vars.has("size") && !scope.local("size") && a0.args.length === 1) {
      scope.builtin("size");
      const x = expr(a0.args[0]), dim = (k: number) => emit("len", [x, number(k)], {}, { imm: 2 });
      const m = dim(0), n = dim(1);
      return call([m, n], (ts) => builtin(f, ts, []));
    }
    const xs = args.map(expr);
    return call(xs, (ts) => builtin(f, ts, xs as Inst[]));
  }

  // ---------------------------------------------------------------- statements
  type Exit = { block: Block; env: Env };
  const here = (): Exit => ({ block: b.block, env });
  function merge(edges: Exit[]) {
    const open = edges.filter((e) => !e.block.term);
    if (!open.length) return;
    if (open.length === 1) { b.at(open[0].block); env = open[0].env; return; }
    const names = [...new Set(open.flatMap((e) => [...e.env.keys()]))].filter((n) => tracked.has(n) || open.every((e) => e.env.has(n)));
    const first = open[0].env;
    const differs = (n: string, f: (s: Slot | undefined) => unknown) => open.some((e) => f(e.env.get(n)) !== f(first.get(n)));
    const values = names.filter((n) => differs(n, (s) => s?.v));
    const flags = names.filter((n) => differs(n, (s) => (s ? s.set : undefined)));
    const join = b.newBlock([...values, ...flags.map((n) => n + "$set")]);
    for (const e of open) {
      b.at(e.block);
      b.br(join, [...values.map((n) => value(e.env, n)), ...flags.map((n) => isSet(e.env, n))]);
    }
    b.at(join);
    const next: Env = new Map();
    for (const n of names) {
      const v = values.indexOf(n), f = flags.indexOf(n);
      next.set(n, { v: v < 0 ? first.get(n)!.v : join.params[v], set: f < 0 ? first.get(n)!.set : join.params[values.length + f] });
    }
    env = next;
  }
  const value = (e: Env, n: string) => e.get(n)?.v ?? b.const(null, NONE);
  const isSet = (e: Env, n: string) => { const s = e.get(n); return s ? (s.set ?? flag(true)) : flag(false); };

  let loop: { next(): void; stop(): void } | undefined;
  function repeat(s: Extract<Stmt, { k: "for" | "while" }>) {
    const outer = loop, { set: sets, indexed: parts } = assignments(s.body);
    // what the loop counts: the value of the loop variable, or the number of the element of a range or a row
    let from: Value | undefined, to: Value, step: Value, down = false, item: (k: Value) => Value = (k) => k;
    if (s.k === "for") {
      const e = s.e, whole = e.k === "range" ? (e.step ? constant(e.step) : 1) : undefined;
      if (e.k === "range" && whole !== undefined && Number.isInteger(whole) && whole !== 0) {
        const xs = [expr(e.a), expr(e.b)];
        from = xs[0];
        const by = number(whole);
        to = call([...xs, by], (ts) => ({ ty: NUM, imm: lastIn(rangeClass(ts.slice(0, 2))) }));
        step = by;
        down = whole < 0;
        // (the loop counts in doubles; the variable has the range's class)
        const ends = [from, xs[1]];
        from = emit("callRuntime", [from], { rule: () => ({ ty: NUM }) });
        item = (k) => emit("callRuntime", [k, ...ends], { rule: (ts) => ({ ty: rangeClass(ts.slice(1)) }) });
      } else if (e.k === "range") {
        const xs = [expr(e.a), expr(e.step!), expr(e.b)];
        const part = (imm: any) => call(xs, (ts) => (tyKey(rangeClass(ts)) === tyKey(NUM) ? { ty: NUM, imm } : refuse("a range of integers with this step")));
        to = part(rangeSteps);
        const last = part(rangeLast), n = to;
        from = number(0);
        step = number(1);
        item = (k) => call([xs[0], xs[1], n, last, k], () => ({ ty: NUM, imm: rangeAt }));
      } else {
        // (the columns of a value: the elements of a row, read from a copy where the body may change it)
        const v = expr(e), row = e.k === "id" && changed(e.name) ? copy(v) : v;
        const n = emit("len", [row, number(1)], {}, { imm: 2 });
        const ok = b.newBlock(), no = b.newBlock();
        b.cbr(emit("cmp", [emit("len", [row, number(0)], {}, { imm: 2 }), number(1)], { rel: "eq" }), ok, no);
        b.at(no).deopt("a loop over a matrix's columns");
        b.at(ok);
        from = number(1);
        to = n;
        step = from;
        item = (k) => emit("load", [row, k]);
      }
      sets.add(s.v);
    }
    for (const n of [...sets, ...parts]) vars.add(n);
    // (a loop that never runs leaves its variable empty: without a value here, so a read of it deopts)
    if (s.k === "for") { env = new Map(env); env.delete(s.v); }
    for (const n of assignments(s.body).indexed) if (env.get(n)?.set) sets.add(n);
    const names = [...sets].filter((n) => env.has(n) || tracked.has(n)), flags = names.filter((n) => tracked.has(n) || env.get(n)?.set);
    const args = () => [...names.map((n) => value(env, n)), ...flags.map((n) => isSet(env, n))];
    const enter = args();
    const head = b.newBlock([...names, ...flags.map((n) => n + "$set"), ...(from ? ["$k"] : [])], true);
    b.br(head, from ? [...enter, from] : enter);
    b.at(head);
    env = new Map(env);
    names.forEach((n, k) => { const f = flags.indexOf(n); env.set(n, { v: head.params[k], set: f < 0 ? null : head.params[names.length + f] }); });
    const k = head.params[names.length + flags.length];
    const body = b.newBlock(), done = b.newBlock(), top = env, breaks: Exit[] = [];
    if (s.k === "while") branch(s.cond, body, done, true, true);
    else b.cbr(emit("cmp", [k, to!], { rel: down ? "ge" : "le" }), body, done);
    loop = {
      next() {
        // (a variable without a flag is assigned on every way round, or it would have one)
        for (const n of names) if (!flags.includes(n) && (!env.has(n) || env.get(n)!.set)) { tracked.add(n); throw new Restart(); }
        const xs = args();
        b.br(head, from ? [...xs, emit("add", [k, step])] : xs);
      },
      stop() {
        const end = b.newBlock();
        b.br(end);
        breaks.push({ block: end, env });
      },
    };
    b.at(body);
    env = new Map(top);
    if (s.k === "for") env.set(s.v, { v: item(k), set: null });
    statements(s.body);
    if (!b.block.term) loop.next();
    loop = outer;
    b.at(done);
    env = new Map(top);
    merge([here(), ...breaks]);
  }

  function store(lv: LValue, v: Value) {
    if (!lv.path.length) {
      env.set(lv.name, { v, set: null });
      vars.add(lv.name);
      return;
    }
    const p = lv.path[0];
    if (lv.path.length > 1 || p.k !== "index" || p.brace) return refuse("a structure or a cell array");
    const slot = env.get(lv.name), a = slot && !written.set.has(lv.name) && slot.set ? slot.v : read(lv.name);
    // (the subscripts first: a variable without a value yet has none in them either)
    const ix = subscripts(a, p.args);
    vars.add(lv.name);
    env.set(lv.name, { v: a, set: null });
    emit("store", [a, ...ix, v], {}, { effect: "store" });
  }

  function leave() {
    const outs = def.outs.slice(0, Math.max(1, nargout));
    const arrays: Value[] = b.fn.params.filter((p) => p.ty!.k === "arr"), values: Value[] = [];
    for (const n of outs) {
      // (an output without a value: an error, or none where no output was asked for)
      if (!env.has(n)) {
        if (written.set.has(n)) tracked.add(n);
        return b.deopt(`${n} has no value`);
      }
      const v = read(n), held = [...arrays, ...values];
      values.push(held.length ? call([v, ...held], ([t]) => (t.k === "union" ? refuse(`an output that is a ${typeName(t)}`) : { ty: t, imm: own })) : v);
    }
    b.ret(values.length === 1 ? values[0] : emit("tuple", values));
  }

  function statement(s: Stmt): void {
    switch (s.k) {
      case "expr": {
        const e = s.e, f = e.k === "id" ? e.name : e.k === "index" && e.e.k === "id" && !e.brace ? e.e.name : null;
        // (an error: the interpreter raises it, from the call's start)
        if (f === "error" && !vars.has(f) && !scope.local(f)) { scope.builtin(f); return b.deopt("error()"); }
        if (s.print) refuse("a statement that prints (it has no semicolon)");
        if (e.k === "id" && e.name === "nargin" && !vars.has(e.name)) refuse("a call of nargin");
        // (its value would be ans, which this function does not have: refused above)
        expr(e);
        return;
      }
      case "assign": {
        if (s.print) refuse("a statement that prints (it has no semicolon)");
        if (s.multi && s.lhs.length > 1) {
          const e = s.rhs, f = e.k === "index" && !e.brace && e.e.k === "id" ? e.e.name : e.k === "id" ? e.name : null;
          if (f === null || vars.has(f)) return refuse("several outputs of something that is not a call");
          const n = s.lhs.length, args = e.k === "index" ? e.args : [];
          let xs: Value[];
          if (scope.local(f)) {
            const t = apply(f, args, n);
            xs = s.lhs.map((_, k) => emit("item", [t], { rule: ([ty]) => ({ ty: ty.k === "tuple" ? ty.els[k] : refuse("these outputs") }) }, { imm: k }));
          } else if (f === "size" && args.length === 1 && n <= 3) {
            scope.builtin("size");
            const a = expr(args[0]);
            xs = s.lhs.map((_, k) => (k === 2 ? number(1) : emit("len", [a, number(k)], {}, { imm: 2 })));
          } else return refuse(`${n} outputs of ${f}`);
          s.lhs.forEach((lv, k) => { if (lv) store(lv, xs[k]); });
          return;
        }
        const lv = s.lhs[0];
        const v = expr(s.rhs);
        // (a copy only where one of the two is changed in place later)
        const from = s.rhs.k === "id" && isVar(s.rhs) ? s.rhs.name : null;
        if (lv) store(lv, from !== null && !lv.path.length && (changed(from) || changed(lv.name)) ? copy(v) : v);
        return;
      }
      case "if": {
        const exits: Exit[] = [];
        for (const [c, body] of s.clauses) {
          const yes = b.newBlock(), no = b.newBlock();
          branch(c, yes, no, true, true);
          const before = env;
          b.at(yes);
          env = new Map(before);
          statements(body);
          exits.push(here());
          b.at(no);
          env = before;
        }
        env = new Map(env);
        if (s.els) statements(s.els);
        merge([...exits, here()]);
        return;
      }
      case "for": case "while": return repeat(s);
      case "break": return loop ? loop.stop() : refuse("break outside a loop");
      case "continue": return loop ? loop.next() : refuse("continue outside a loop");
      case "return": return leave();
      case "global": case "persistent": return refuse(`a ${s.k} variable`);
      default: return refuse(({ switch: "a switch statement", try: "a try statement", cmd: "a command" } as Record<string, string>)[s.k] ?? s.k);
    }
  }
  function statements(body: Stmt[]) {
    for (const [k, s] of body.entries()) {
      if (b.block.term) {
        // (never run, but its assignments make their names variables from here on)
        const rest = assignments(body.slice(k));
        for (const n of [...rest.set, ...rest.indexed]) vars.add(n);
        break;
      }
      poll();
      statement(s);
    }
  }
  statements(def.body);
  if (!b.block.term) leave();
  if (tracked.size > before) throw new Restart();
  if (b.fn.blocks.length > MOST_BLOCKS) refuse("it is too long");

  infer(b.fn, { ...MATLAB, result(i, ts) {
    poll();
    const r = resolve(i, ts);
    if (r.imm) i.imm = r.imm;
    if (r.ty.k !== "none" && !(i as MInst).note?.rule && ts.some((t) => tyKey(t) === tyKey(TEXT))) refuse("text");
    return r.ty;
  } });
  // (returns that give different classes, or a text)
  const unknown = (t: Ty | null): boolean => t?.k === "opaque" || (t?.k === "tuple" && t.els.some(unknown));
  if (unknown(b.fn.ret)) refuse("outputs of more than one class, or text");
  for (const bl of b.fn.blocks) for (const i of bl.insts) {
    if (i.ty?.k === "none" && i.op !== "const" && i.op !== "store") refuse("a variable that never has a value");
  }
  return b.fn;
}
