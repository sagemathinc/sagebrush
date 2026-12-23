import { analyze, type Scope } from "../scope";
import { parse } from "../parse";
import type { Expr, Module } from "../ast";
import { R, scripts } from "../runtime/index";
import * as Obj from "../runtime/object";
import { NDArray } from "../runtime/numpy";
import { mathIntrinsics } from "../runtime/modules";
import { type Ty, tyKey } from "./ir";
import { PYTHON } from "./contract-python";
import { Refusal, plain, refuse } from "./infer";
import { emitJs, invoke } from "./emit-js";
import { type Def, type Binding, lower } from "./python";
import { bail, typeOf, unboxValue } from "./rt";
import { known, dispatchers, type Dispatcher, type Guard, type Spec } from "./state";
import { withDefaults } from "./defaults";

const parsed = new WeakMap<object, { mod: Module; scope: Scope }>();
function definition(f: any) {
  let found: { def: Def; bound: Set<string>; lines: string[] } | undefined;
  if (f.$isGen || f.$isCoro) return refuse("it is a generator or a coroutine");
  if (f.__qualname__ !== f.__name__ || !f.$globals) return refuse("it is defined inside a function or class: only functions at the top level are compiled");
  for (const info of scripts.values()) {
    if (info.globals?.deref() !== f.$globals) continue;
    let entry = parsed.get(info);
    if (!entry) {
      const mod = parse(info.lines.join("\n"), info.filename, "exec", { sage: info.sage });
      entry = { mod, scope: analyze(mod) };
      parsed.set(info, entry);
    }
    for (const s of entry.mod.body) {
      if (s.k !== "FunctionDef" || s.name !== f.__name__ || s.line !== f.$line) continue;
      if (found) return refuse("two functions of this name are defined on one line");
      found = { def: s, bound: entry.scope.child(s).bound, lines: info.lines };
    }
  }
  return found ?? refuse("its source text is not available");
}

const text = (e: Expr): string => e.k === "Name" ? e.id : e.k === "Attribute" ? text(e.value) + "." + e.attr : "...";
const holds = (s: Spec) => {
  for (const check of s.guards) if (!check()) return false;
  return true;
};
const active = new Set<Dispatcher>();
function specialize(d: Dispatcher, types: Ty[]): Spec {
  const key = types.map(tyKey).join(",");
  const old = d.specs.get(key);
  // A name now bound to something else: compiled again, a few times.
  if (old && (holds(old) || (old.again ?? 0) >= 20)) return old;
  const guards: Guard[] = [], spec: Spec = { types, guards, again: old?.code ? (old.again ?? 0) + 1 : old?.again };
  const dependencies: Guard[] = [];
  const g = d.py.$globals;
  function resolve(e: Expr, guard: boolean): Binding {
    let get: () => any;
    if (e.k === "Name") get = () => g[e.id] === undefined ? R.builtins[e.id] : g[e.id];
    else if (e.k === "Attribute") {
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
    const kind = known.get(value) ?? (math ? "math." + math : dispatchers.has(value) ? "jit" : "unknown");
    return { kind, value };
  }
  const recursive = active.has(d);
  let lines: string[] = [];
  try {
    if (recursive) return refuse("it calls itself through another function: only a function that calls itself directly is compiled");
    active.add(d);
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
        const now = () => e.k === "Name" ? (g[e.id] === undefined ? R.builtins[e.id] : g[e.id]) : value;
        guards.push(() => {
          const v = now();
          if (Object.is(v, last)) return true;
          const t = typeOf(v);
          return t !== null && tyKey(t) === tyKey(ty);
        });
        // Scalar bindings are reloaded. Same type, new value needs no new code.
        return { ty, read() {
          const v = e.k === "Name" ? g[e.id] : value;
          if (!Object.is(last, v)) {
            const t = typeOf(v);
            if (!t || tyKey(t) !== tyKey(ty)) return bail("global changed type");
            last = v;
          }
          return unboxValue(ty, v);
        } };
      },
      self: f => dispatchers.get(f) === d,
      module(e) {
        try {
          return Obj.typeOf(resolve(e, true).value) === Obj.T.module;
        } catch (error) {
          if (error instanceof Refusal) return false;
          throw error;
        }
      },
      complete(f, args, names, none) {
        const py = dispatchers.get(f)!.py, defaults = py.__defaults__;
        guards.push(() => py.__defaults__ === defaults);
        const all = withDefaults(py, args, names.map(x => x[0]), names.map(x => x[1]));
        const given = new Set<any>([...args, ...names.map(x => x[1])]);
        return all && all.map(x => given.has(x) ? x : none(x));
      },
      callee(f, ts) {
        const s = specialize(dispatchers.get(f)!, ts);
        guards.push(...s.guards);
        if (!s.code) return refuse(`it calls ${dispatchers.get(f)!.py.__name__}, which is not compiled itself`);
        return { ty: s.code.fn.ret!, run: s.code.run };
      },
    });
    spec.code = emitJs(fn, PYTHON, true);
    if (typeof process !== "undefined" && process.env.SAGEBRUSH_JIT_DUMP) console.error(spec.code.src);
  } catch (e) {
    guards.push(...dependencies);
    spec.reason = e instanceof Refusal ? e.message : "an error in the compiler: " + (e as Error).message;
    const line = e instanceof Refusal ? e.line : undefined;
    if (line !== undefined) spec.reason = `Line ${line}: ${spec.reason}\n    ${(lines[line - 1] ?? "").trim()}`;
  } finally {
    if (!recursive) active.delete(d);
  }
  if (!recursive) d.specs.set(key, spec);
  return spec;
}

const array = (x: NDArray) => x.ro ? "a read-only array" : `a ${x.ndim}-D array of ${x.dt.name}`;
// Plain Python scalars as a small number, so that a call of a function of a
// few of them finds its specialization without making its types. Zero: the
// general way.
function quickKey(args: any[]): number {
  if (args.length > 4) return 0;
  let key = 1;
  for (const x of args) {
    const k = typeof x === "number" ? (Number.isInteger(x) ? 1 : 2) : typeof x === "boolean" ? 3 :
      x === null ? 4 : x instanceof Obj.FloatBox ? 2 : 0;
    if (!k) return 0;
    key = key * 5 + k;
  }
  return key;
}
// A signature that rolls back again and again would run twice each time. Its
// calls go to the interpreter, except one in 2, 4, ... up to 1024.
const PATIENCE = 8;

export function tryCall(d: Dispatcher, args: any[]) {
  const key = quickKey(args);
  let s = key ? d.quick.get(key) : undefined;
  if (!s || !holds(s)) {
    const ts = args.map(typeOf);
    if (!ts.every((t): t is Ty => t !== null)) {
      // For the report: the first such calls say which argument it was.
      if (d.python < 16 && d.unfit.size < 4) {
        const at = ts.indexOf(null), x = args[at], name = d.py.$sig?.args[at] ?? "an argument";
        d.unfit.add(`${name} is ${x instanceof NDArray ? array(x) : `of type ${Obj.typeName(x)}`}, which is not supported`);
      }
      return;
    }
    s = specialize(d, ts);
    if (key) d.quick.set(key, s);
    if (s.code && !holds(s)) return;
  }
  if (!s.code) return;
  if (s.rest) { s.rest--; return; }
  const r = invoke(s.code, args, d);
  if (r.ok) { d.jit++; s.undone = 0; return r; }
  s.undone = (s.undone ?? 0) + 1;
  if (s.undone >= PATIENCE) s.rest = 2 ** Math.min(10, s.undone - PATIENCE + 1) - 1;
  d.deopts++;
  d.why.set(r.why, 1 + (d.why.get(r.why) ?? 0));
}

function describe(t: Ty): string {
  if (t.k === "arr") return `array(${describe(t.el).slice(3)}, ${t.rank}d)`;
  if (t.k === "tuple") return "tuple(" + t.els.map(describe).join(", ") + ")";
  if (t.k === "union") return t.members.map(describe).join(" | ");
  return ({ "int:py": "int", "f64:py": "float", "bool:py": "bool", "i64:np": "np.int64",
    "f64:np": "np.float64", "bool:np": "np.bool_", none: "None" } as Record<string, string>)[tyKey(t)] ?? tyKey(t);
}
export const signatures = (d: Dispatcher) => [...d.specs.values()].map(s =>
  Obj.tuple([s.types.map(describe).join(", "), !!s.code, s.code ? describe(s.code.fn.ret!) : s.reason]));
