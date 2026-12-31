import { analyze, type Scope } from "../scope";
import { parse } from "../parse";
import type { Expr, Module, Stmt } from "../ast";
import { R, scripts, type ScriptInfo } from "../runtime/index";
import * as Obj from "../runtime/object";
import { NDArray, jitSupport, warnsOnWrite } from "../runtime/numpy";
import { mathIntrinsics } from "../runtime/modules";
import { type Fn, type Ty, rpo, tyKey } from "./ir";
import { SAGE } from "./contract-sage";
import { sageKind } from "./sage";
import { Refusal, plain, refuse } from "./infer";
import { emitJs, invoke, type Hold } from "./emit-js";
import { type Def, type Binding, lower } from "./python";
import { bail, typeOf, unboxValue } from "./rt";
import { unfit } from "./types";
import { always, dispatchers, fast, jitOf, known, withDefaults, type Dispatcher, type Guard, type Spec } from "./state";
import { gain, gains, LONG_COLUMN, LONG_ROW } from "./arrays";
import { settle } from "./wide";

/** A script's own statements, those under its `if`, `for`, `with`, `try`, `match` too, not those of its functions. */
function* statements(body: Stmt[]): Generator<Stmt, void, undefined> {
  for (const s of body) {
    yield s;
    if (s.k === "FunctionDef" || s.k === "ClassDef") continue;
    const x = s as any;
    for (const part of [x, ...x.handlers ?? [], ...x.cases ?? []]) if (Array.isArray(part.body)) yield* statements(part.body);
    for (const more of [x.orelse, x.finalbody]) if (Array.isArray(more)) yield* statements(more);
  }
}
const parsed = new WeakMap<object, { mod: Module; scope: Scope; lines: string[] }>();
function definition(f: any) {
  let found: { def: Def; bound: Set<string>; lines: string[] } | undefined;
  if (f.$isGen || f.$isCoro) return refuse("it is a generator or a coroutine");
  if (f.__qualname__ !== f.__name__ || !f.$globals) return refuse("it is defined inside a function or class: only functions at the top level are compiled");
  // (a name can be defined on the same line of many cells: a person's function knows its script. A library's is looked
  //  for by its namespace)
  for (const info of f.$src ? [f.$src as ScriptInfo] : scripts.values()) {
    if (info.tree) continue;
    if (!f.$src && (info.stamped || info.globals?.deref() !== f.$globals)) continue;
    let entry = parsed.get(info);
    if (!entry) {
      const text = info.lines.join("\n"), mod = parse(text, info.filename, "exec", { sage: info.sage, optimize: info.optimize, future: info.future });
      // (the parser's lines: a CR ends one too)
      entry = { mod, scope: analyze(mod), lines: text.split(/\r\n?|\n/) };
      parsed.set(info, entry);
    }
    for (const s of statements(entry.mod.body)) {
      if (s.k !== "FunctionDef" || s.name !== f.__name__ || s.line !== f.$line) continue;
      if (found) return refuse("two functions of this name are defined on one line");
      found = { def: s, bound: entry.scope.child(s).bound, lines: entry.lines };
    }
  }
  return found ?? refuse("its source text is not available");
}

/** The function's own lines, for a report. */
export function sourceOf(d: Dispatcher): string | null {
  try {
    const { def, lines } = definition(d.py);
    return lines.slice(def.line - 1, def.end).join("\n").trimEnd();
  } catch { return null; }
}

const text = (e: Expr): string => e.k === "Name" ? e.id : e.k === "Attribute" ? text(e.value) + "." + e.attr : "...";
const holds = (s: Spec) => {
  for (const check of s.guards) if (!check()) return false;
  return true;
};
// A compiled call costs a fraction of a microsecond more than one of Python's.
// Without a loop there is nothing to earn it back with.
function flat(d: Dispatcher): boolean {
  let def: Def;
  try { def = definition(d.py).def; } catch { return true; }
  const loops = (x: any): boolean => Array.isArray(x) ? x.some(loops) : x !== null && typeof x === "object" &&
    (["For", "While", "Comp"].includes(x.k) || (x.k === "Call" && x.func.k === "Name" && x.func.id === def.name) || Object.values(x).some(loops));
  return !loops(def.body);
}
const small = (fn: Fn) => rpo(fn).every(b => !b.poll && b.insts.every(i => i.ty?.k !== "arr" && i.op !== "reduce" &&
  (i.op !== "callRuntime" || i.args.every(x => x.ty?.k !== "arr"))));

const active = new Set<Dispatcher>();
function specialize(d: Dispatcher, types: Ty[]): Spec {
  const key = types.map(tyKey).join(",");
  const old = d.specs.get(key);
  // A name now bound to something else: compiled again, a few times.
  if (old && (holds(old) || (old.again ?? 0) >= 20)) return old;
  const guards: Guard[] = [], spec: Spec = { types, guards, again: old?.code ? (old.again ?? 0) + 1 : old?.again };
  const dependencies: Guard[] = [], used: (() => NDArray)[] = [];
  // (not an exec's own locals, which its functions do not see)
  const g = Obj.realGlobals(d.py.$globals);
  function resolve(e: Expr, guard: boolean): Binding {
    let get: () => any;
    if (e.k === "Name") {
      // (a name of Sage's that this session has not used yet is loaded, as its first use does)
      if (g[e.id] === undefined && R.builtins[e.id] === undefined) try { R.builtinName(R.builtins, e.id, g); } catch { /* no such name */ }
      get = () => g[e.id] === undefined ? R.builtins[e.id] : g[e.id];
    } else if (e.k === "Attribute") {
      const { value } = resolve(e.value, true);
      if (Obj.typeOf(value) !== Obj.T.module) return refuse(`${text(e)} is not a function or number of a module`);
      get = () => value[e.attr];
    } else return refuse("it calls something other than a function by its name");
    const value = get();
    // A successful scalar read reloads its global. A refusal has no such
    // read, so guard even missing and non-numeric bindings in that cache.
    (guard ? guards : dependencies).push(() => Object.is(get(), value));
    if (value === undefined) return refuse(`${text(e)} is not defined`);
    const math = mathIntrinsics.get(value);
    // (an unmarked function is compiled or not as the person's setting is now)
    if (typeof value === "function" && value.$pyfn && !known.has(value) && !dispatchers.has(value)) {
      const d = jitOf(value);
      (guard ? guards : dependencies).push(() => jitOf(value) === d);
    }
    const kind = known.get(value) ?? (math ? "math." + math : sageKind(value) ?? (jitOf(value) ? "jit" : "unknown"));
    return { kind, value };
  }
  const recursive = active.has(d);
  let lines: string[] = [];
  const outer = fast.on;
  try {
    fast.on = d.fast === true;
    if (recursive) return refuse("it calls itself through another function: only a function that calls itself directly is compiled");
    active.add(d);
    // (a dict subclass can have a __getitem__ of its own, which its functions' names go through)
    if (Obj.typeOf(Obj.globalsDict(g)) !== Obj.T.dict) return refuse("its globals are not a plain dict");
    // (as exec leaves them where its globals name some)
    if (R.builtinsOf(g) !== R.builtins) return refuse("its module has builtins of its own (__builtins__)");
    const { def, bound, lines: source } = definition(d.py);
    lines = source;
    const fn = lower(def, types, bound, {
      lookup: e => resolve(e, true),
      global(e) {
        const { value } = resolve(e, e.k !== "Name");
        const ty = typeOf(value);
        // An array is the object itself: its elements are read when they are used.
        if (!ty || (ty.k !== "scalar" && ty.k !== "arr")) return refuse(`the global ${text(e)} is not a number or an array of numbers`);
        let last = value;
        // (the same array can have become read-only, or of another shape)
        const same = (v: any) => Object.is(v, last) && (ty.k !== "arr" || (!v.ro && v.ndim === ty.rank && v.dt === dt));
        const dt = ty.k === "arr" ? value.dt : null;
        const now = () => e.k === "Name" ? (g[e.id] === undefined ? R.builtins[e.id] : g[e.id]) : value;
        guards.push(() => {
          const v = now();
          if (same(v)) return true;
          const t = typeOf(v);
          return t !== null && tyKey(t) === tyKey(ty);
        });
        if (ty.k === "arr") used.push(now);
        // Scalar bindings are reloaded. Same type, new value needs no new code.
        return { ty, read() {
          const v = e.k === "Name" ? g[e.id] : value;
          if (!same(v)) {
            const t = typeOf(v);
            if (!t || tyKey(t) !== tyKey(ty)) return bail("global changed type");
            last = v;
          }
          return unboxValue(ty, v);
        } };
      },
      self: f => jitOf(f) === d,
      module(e) {
        try {
          return Obj.typeOf(resolve(e, true).value) === Obj.T.module;
        } catch (error) {
          if (error instanceof Refusal) return false;
          throw error;
        }
      },
      complete(f, args, names, none) {
        const py = jitOf(f)!.py, defaults = py.__defaults__;
        guards.push(() => py.__defaults__ === defaults);
        const all = withDefaults(py, args, names.map(x => x[0]), names.map(x => x[1]));
        const given = new Set<any>([...args, ...names.map(x => x[1])]);
        return all && all.map(x => given.has(x) ? x : none(x));
      },
      callee(f, ts) {
        const e = jitOf(f)!, { wrong, fast: fastmath } = e;
        // (_njit.fastmath may be called in between)
        guards.push(() => e.wrong === wrong && e.fast === fastmath);
        if (wrong) return refuse(`it calls ${e.py.__name__}, whose compiled form gave another result than Python`);
        const s = specialize(e, ts);
        guards.push(...s.guards);
        if (!s.code) return refuse(`it calls ${jitOf(f)!.py.__name__}, which is not compiled itself`);
        used.push(...(s.code.arrays ?? []));
        return { ty: s.code.fn.ret!, run: s.code.run };
      },
    });
    const gained = gain(fn);
    spec.gain = gained;
    spec.small = small(fn) || !(gained[0] || gained[1]);
    spec.code = emitJs(fn, SAGE, true);
    spec.code.arrays = used;
    if (typeof process !== "undefined" && process.env.SAGEBRUSH_JIT_DUMP) console.error(spec.code.src);
  } catch (e) {
    guards.push(...dependencies);
    spec.reason = e instanceof Refusal ? e.message : "an error in the compiler: " + (e as Error).message;
    const line = e instanceof Refusal ? e.line : undefined;
    if (line !== undefined) spec.reason = `Line ${line}: ${spec.reason}\n    ${(lines[line - 1] ?? "").trim()}`;
  } finally {
    fast.on = outer;
    if (!recursive) active.delete(d);
  }
  if (!recursive) d.specs.set(key, spec);
  return spec;
}

// Python scalars and arrays as a small number, so that a call of a function of
// a few of them finds its specialization without making its types. Zero: the
// general way, also for every array that types.ts classify does not take.
const D = jitSupport().D;
function quickKey(args: any[]): number {
  if (args.length > 8) return 0;
  let key = 1;
  for (const x of args) {
    const k = typeof x === "number" ? (Number.isInteger(x) ? 1 : 2) : typeof x === "boolean" ? 3 :
      x === null ? 4 : x instanceof Obj.FloatBox ? 2 :
      x instanceof NDArray && (x as any).$cls === (NDArray.prototype as any).$cls && !x.ro && !warnsOnWrite(x) && ArrayBuffer.isView(x.data) && (x.ndim === 1 || x.ndim === 2) ?
        (x.dt === D.float64 ? 4 : x.dt === D.int64 ? 6 : x.dt === D.bool ? 8 : x.dt === D.float32 ? 10 : x.dt === D.int32 ? 12 : -x.ndim) + x.ndim : 0;
    if (!k) return 0;
    key = key * 16 + k;
  }
  return key;
}
// A signature that rolls back again and again would run twice each time. Its
// calls go to the interpreter, except one in 2, 4, ... up to 1024.
const PATIENCE = 8;

const number = (x: any) => typeof x === "number" || typeof x === "boolean" || x instanceof Obj.FloatBox;
const pays = (s: Spec, args: any[]) => always.on || (s.gain![0] && s.gain![1] && !s.gain![2]) || gains(s.gain!, args);
export function tryCall(d: Dispatcher, args: any[], hold?: Hold) {
  if (!always.on && (d.flat ??= flat(d)) && args.every(number)) return;
  const key = quickKey(args);
  let s = key ? d.quick.get(key) : undefined;
  // The interpreter is right whatever a name is bound to now.
  if (s && !always.on && (s.small || (s.idle && s.idle--))) return;
  if (s?.code && !pays(s, args)) return;
  if (!s || !holds(s)) {
    const ts = args.map(typeOf);
    if (!ts.every((t): t is Ty => t !== null)) {
      // For the report: the first such calls say which argument it was.
      if (d.python < 16 && d.unfit.size < 4) {
        d.unfit.add(unfit(d, args, ts.indexOf(null)));
      }
      return;
    }
    s = specialize(d, ts);
    if (key) d.quick.set(key, s);
    if (s.code && !holds(s)) return;
  }
  if (!s.code) { s.calls = (s.calls ?? 0) + 1; if (s.calls > 100) s.idle = 100; return; }
  if ((s.small && !always.on) || !pays(s, args) || (d.exact && s.code.shares?.global)) return;
  if (s.rest) { s.rest--; return; }
  if (s.weighing && s.weighing.rest > 0) { d.repeat = s.weighing.rested; return; }
  const r = invoke(s.code, args, d, s, hold);
  if (r.ok) { d.jit++; s.undone = 0; return r; }
  const { repeat } = r;
  if (repeat !== undefined) { d.repeat = ms => settle(s, repeat, ms); return; }
  s.undone = (s.undone ?? 0) + 1;
  if (s.undone >= PATIENCE) s.rest = 2 ** Math.min(10, s.undone - PATIENCE + 1) - 1;
  d.deopts++;
  d.why.set(r.why, 1 + (d.why.get(r.why) ?? 0));
}

function describe(t: Ty): string {
  if (t.k === "arr") return `array(${describe(t.el).slice(3)}, ${t.rank}d)`;
  if (t.k === "tuple") return "tuple(" + t.els.map(describe).join(", ") + ")";
  if (t.k === "union") return t.members.map(describe).join(" | ");
  return ({ "int:py": "int", "f64:py": "float", "bool:py": "bool", "i64:np": "np.int64", "f32:np": "np.float32", "i32:np": "np.int32",
    "int:qq": "Rational", "f64:np": "np.float64", "bool:np": "np.bool_", none: "None" } as Record<string, string>)[tyKey(t)] ?? tyKey(t);
}
const WIDE = "Most of its integers are past 2**53, where compiled code is not faster";
const SMALL = "It has no loop, so it would not be faster compiled";
const NEVER = "It would not be faster compiled: it only does array operations, one at a time";
const SHORT = `, except with more than ${LONG_ROW} elements in a row, where it would not be faster`;
const TALL = `, except with arrays of more than ${LONG_COLUMN} rows or ${LONG_ROW} columns, where it would not be faster`;
const LONG = `, only with more than ${LONG_ROW} elements in a row, as it would not be faster with fewer`;
export const signatures = (d: Dispatcher) => [...d.specs.values()].map(s => {
  const runs = !!s.code && (always.on || !(s.small || s.weighing?.worse)), [short, long, stores] = s.gain ?? [];
  return Obj.tuple([s.types.map(describe).join(", "), runs, runs ? describe(s.code!.fn.ret!) + (always.on || (short && long) ? "" : !short ? LONG : stores === "columns" ? TALL : SHORT) :
    s.reason ?? (s.weighing?.worse ? WIDE : short || long ? SMALL : NEVER)]);
});
export { tryMatlab, matlabSignatures } from "./matlab-compiler";
