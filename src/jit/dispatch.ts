// Only explicit decorators enter this compiler. Cache successes and refusals
// alike. A direct compiled call borrows the outer invocation's Ctx and guards.
import { analyze, type Scope } from "../scope";
import { parse } from "../parse";
import type { Expr, Module } from "../ast";
import { R, scripts } from "../runtime/index";
import * as Obj from "../runtime/object";
import { truth } from "../runtime/ops";
import { mathIntrinsics, newBuiltinModule, sysExtras } from "../runtime/modules";
import { type Ty, tyKey } from "./ir";
import { PYTHON } from "./contract-python";
import { Refusal, refuse } from "./infer";
import { type Compiled, emitJs, invoke } from "./emit-js";
import { type Def, type Binding, lower } from "./python";
import { bail, typeOf, unboxValue } from "./rt";

// Capture identities at import, before a user can replace a module attribute.
// A function already patched before the first compilation isn't an intrinsic.
const known = new WeakMap<object, string>();
for (const k of ["range", "abs", "len", "min", "max", "int", "float", "bool"]) {
  const v = R.builtins[k];
  if (v) known.set(v, k);
}
export function rememberNumpy(m: any, path: string | null) {
  const random = path === "numpy/random.py";
  if (!random && path !== "numpy/__init__.py") return;
  const prefix = random ? "np.random" : "np";
  known.set(m, prefix);
  const names = random ? "randint random random_sample rand" :
    "float64 int64 bool_ median sum mean copy sort empty zeros ones abs sqrt exp log sin cos floor ceil isnan isinf isfinite";
  for (const n of names.split(" ")) {
    const v = m[n];
    if (v && (!random || v.$self === m._global)) known.set(v, prefix + "." + n);
  }
}

const parsed = new WeakMap<object, { mod: Module; scope: Scope }>();
function definition(f: any) {
  let found: { def: Def; bound: Set<string> } | undefined;
  if (f.$isGen || f.$isCoro) return refuse("generator or coroutine");
  if (f.__qualname__ !== f.__name__ || !f.$globals) return refuse("not a module-level function");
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
      if (found) return refuse("ambiguous function source");
      found = { def: s, bound: entry.scope.child(s).bound };
    }
  }
  return found ?? refuse("function source unavailable");
}

type Guard = () => boolean;
interface Spec {
  types: Ty[];
  guards: Guard[];
  code?: Compiled;
  reason?: string;
}
interface Dispatcher {
  py: any;
  specs: Map<string, Spec>;
  jit: number;
  python: number;
  deopts: number;
  bigints: number;
  why: Map<string, number>;
}
const all = new Set<WeakRef<Dispatcher>>();
const remove = new FinalizationRegistry<WeakRef<Dispatcher>>(ref => all.delete(ref));
const active = new Set<Dispatcher>();
const dispatchers = new WeakMap<object, Dispatcher>();
function specialize(d: Dispatcher, types: Ty[]): Spec {
  const key = types.map(tyKey).join(",");
  const old = d.specs.get(key);
  if (old && (old.code || old.guards.every(check => check()))) return old;
  const guards: Guard[] = [], spec: Spec = { types, guards };
  const dependencies: Guard[] = [];
  const g = d.py.$globals;
  function resolve(e: Expr, guard: boolean): Binding {
    let get: () => any;
    if (e.k === "Name") get = () => g[e.id] === undefined ? R.builtins[e.id] : g[e.id];
    else if (e.k === "Attribute") {
      const { value } = resolve(e.value, true);
      if (Obj.typeOf(value) !== Obj.T.module) return refuse("attribute of a non-module");
      get = () => value[e.attr];
    } else return refuse("computed callable");
    const value = get();
    // A successful scalar read reloads its global. A refusal has no such
    // read, so guard even missing and non-numeric bindings in that cache.
    (guard ? guards : dependencies).push(() => Object.is(get(), value));
    if (value === undefined) return refuse("unbound global or attribute");
    const math = mathIntrinsics.get(value);
    const kind = known.get(value) ?? (math ? "math." + math : dispatchers.has(value) ? "jit" : "unknown");
    return { kind, value };
  }
  const recursive = active.has(d);
  try {
    if (recursive) return refuse("recursion");
    active.add(d);
    const { def, bound } = definition(d.py);
    const fn = lower(def, types, bound, {
      lookup: e => resolve(e, true),
      global(e) {
        const { value } = resolve(e, e.k !== "Name");
        const ty = typeOf(value) ?? refuse("non-numeric global");
        if (ty.k !== "scalar") return refuse("non-scalar global");
        let last = value;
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
      callee(f, ts) {
        const s = specialize(dispatchers.get(f)!, ts);
        guards.push(...s.guards);
        if (!s.code) return refuse("callee: " + s.reason);
        return { ty: s.code.fn.ret!, run: s.code.run };
      },
    });
    spec.code = emitJs(fn, PYTHON, true);
    if (typeof process !== "undefined" && process.env.SAGEBRUSH_JIT_DUMP) console.error(spec.code.src);
  } catch (e) {
    guards.push(...dependencies);
    spec.reason = e instanceof Refusal ? e.message : "compiler: " + (e as Error).message;
  } finally {
    if (!recursive) active.delete(d);
  }
  if (!recursive) d.specs.set(key, spec);
  return spec;
}

let enabled = typeof process === "undefined" || process.env.SAGEBRUSH_NJIT !== "0";
// The shim already checks config.DISABLE_JIT. Also observe changes to
// Python's environment between import and decoration, including jit_module.
function disabled() {
  const env = Obj.dictGet(R.sysModules, "os")?.environ;
  const flag = env instanceof Obj.PyDict && Obj.dictGet(env, "NUMBA_DISABLE_JIT");
  return typeof flag === "string" && /^[+-]?\d(?:_?\d)*$/.test(flag.trim()) && /[1-9]/.test(flag);
}
function dispatcher(py: any) {
  if (typeof py !== "function" || !py.$pyfn || py.$self !== undefined)
    return Obj.raise(Obj.T.TypeError, "njit() takes a Python function");
  if (disabled()) return py;
  const d: Dispatcher = { py, specs: new Map(), jit: 0, python: 0, deopts: 0, bigints: 0, why: new Map() };
  const ref = new WeakRef(d);
  all.add(ref);
  remove.register(d, ref);
  const f: any = (...args: any[]) => {
    if (enabled && args.length === py.$sig?.args.length) {
      const ts = args.map(typeOf);
      if (ts.every((t): t is Ty => t !== null)) {
        const s = specialize(d, ts);
        if (s.code && s.guards.every(check => check())) {
          const r = invoke(s.code, args, d);
          if (r.ok) { d.jit++; return r.value; }
          d.deopts++;
          d.why.set(r.why, 1 + (d.why.get(r.why) ?? 0));
        }
      }
    }
    d.python++;
    return py(...args);
  };
  dispatchers.set(f, d);
  for (const k of ["$pyfn", "$sig", "__name__", "__qualname__", "__module__", "__doc__", "__defaults__", "__kwdefaults__", "$globals", "$line"]) f[k] = py[k];
  f.$kwPos = true;
  f.$kw = (p: any[], names: string[], vs: any[]) => { d.python++; return Obj.callKw(py, p, names, vs); };
  f.$attrs = new Map([["py_func", py], ["__wrapped__", py]]);
  return f;
}
function describe(t: Ty): string {
  if (t.k === "arr") return `array(${describe(t.el).slice(3)}, ${t.rank}d)`;
  if (t.k === "tuple") return "tuple(" + t.els.map(describe).join(", ") + ")";
  if (t.k === "union") return t.members.map(describe).join(" | ");
  return ({ "int:py": "int", "f64:py": "float", "bool:py": "bool", "i64:np": "np.int64",
    "f64:np": "np.float64", "bool:np": "np.bool_", none: "None" } as Record<string, string>)[tyKey(t)] ?? tyKey(t);
}
const get = (f: any) => dispatchers.get(f) ?? Obj.raise(Obj.T.TypeError, "not an njit dispatcher");
const signatures = (d: Dispatcher) => [...d.specs.values()].map(s =>
  Obj.tuple([s.types.map(describe).join(", "), !!s.code, s.code ? describe(s.code.fn.ret!) : s.reason]));
function report() {
  const lines: string[] = [];
  for (const ref of all) {
    const d = ref.deref();
    if (!d) continue;
    lines.push(`${d.py.__qualname__}: ${d.jit} specialised calls, ${d.python} Python calls, ${d.deopts} deopts`);
    for (const [sig, ok, why] of signatures(d))
      lines.push(ok ? `  (${sig}) -> ${why}: compiled` : `  (${sig}): unsupported: ${why}`);
    for (const [why, n] of d.why) lines.push(`  deopt x${n}: ${why}`);
  }
  return lines.join("\n");
}
newBuiltinModule("_njit", m => {
  m.jit_module = Obj.builtin(() => {
    if (disabled()) return null;
    const ns: Obj.PyDict = Obj.getattr(sysExtras._getframe(1), "f_globals");
    for (const [name, f] of [...ns.$m]) {
      if (typeof f === "function" && f.$pyfn && f.$globals && Obj.globalsDict(f.$globals) === ns && !dispatchers.has(f))
        Obj.dictSet(ns, name, dispatcher(f));
    }
    return null;
  }, "jit_module");
  m.dispatcher = Obj.builtin(dispatcher, "dispatcher");
  m.enable = Obj.builtin((on: any) => { const old = enabled; enabled = truth(on); return old; }, "enable");
  let registered = false;
  m.register_range = Obj.builtin((r: any) => {
    if (r === R.builtins.range && known.get(r) === "range") return null;
    const mod = Obj.dictGet(R.sysModules, "numba");
    if (registered || !mod || mod.prange !== r || Obj.getattr(sysExtras._getframe(0), "f_globals") !== Obj.globalsDict(mod))
      return Obj.raise(Obj.T.TypeError, "only numba can register prange");
    registered = true;
    known.set(r, "range");
    return null;
  }, "register_range");
  m.signatures = Obj.builtin((f: any) => signatures(get(f)), "signatures");
  m.bigints = Obj.builtin((f: any) => get(f).bigints, "bigints");
  m.stats = Obj.builtin((f: any) => {
    const d = get(f);
    return Obj.tuple([d.jit, d.python, d.deopts]);
  }, "stats");
  m.report = Obj.builtin(report, "report");
});
