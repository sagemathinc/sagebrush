// Only explicit decorators enter this compiler. Cache successes and refusals
// alike. A direct compiled call borrows the outer invocation's Ctx and guards.
import { R } from "../runtime/index";
import * as Obj from "../runtime/object";
import { fpWatching, truth } from "../runtime/ops";
import { newBuiltinModule, sysExtras } from "../runtime/modules";
import { always, auto, autos, known, dispatchers, newDispatcher, plain, watch, withDefaults, type Dispatcher } from "./state";
import { problems, setCompiler, watched } from "./auto";
import { compilerAhead, loadCompiler } from "./load";
export { compilerAhead };

// Capture identities at import, before a user can replace a module attribute.
// A function already patched before the first compilation isn't an intrinsic.
for (const k of ["range", "enumerate", "zip", "reversed", "abs", "len", "min", "max", "round", "divmod", "pow", "int", "float", "bool"]) {
  const v = R.builtins[k];
  if (v) known.set(v, k);
}
// NumPy's functions the compiler knows (test/jit-differential.test.ts calls each with every number of arguments).
export const NUMPY: Record<string, string[]> = {};
export function rememberNumpy(m: any, path: string | null) {
  const random = path === "numpy/random.py";
  if (path === "numpy/linalg.py" && m.norm) known.set(m.norm, "np.linalg.norm");
  if (!random && path !== "numpy/__init__.py") return;
  const prefix = random ? "np.random" : "np";
  known.set(m, prefix);
  const names = random ? "randint random random_sample rand randn seed normal standard_normal uniform exponential standard_exponential" :
    "float64 int64 bool_ float32 int32 median sum mean copy sort empty zeros ones empty_like zeros_like ones_like full arange linspace eye identity array " +
    "max min amax amin argmax argmin any all prod std var ravel where maximum minimum dot abs sqrt exp log sin cos floor ceil isnan isinf isfinite " +
    "tan arcsin arccos arctan sinh cosh tanh log2 log10 log1p expm1 exp2 cbrt";
  NUMPY[prefix] = names.split(" ");
  for (const n of NUMPY[prefix]) {
    const v = m[n];
    if (v && (!random || v.$self === m._global)) known.set(v, prefix + "." + n);
  }
}

const number = (x: any) => typeof x === "number" || typeof x === "boolean" || x instanceof Obj.FloatBox;
const all = new Set<WeakRef<Dispatcher>>();
const remove = new FinalizationRegistry<WeakRef<Dispatcher>>(ref => all.delete(ref));

// undefined until the first eligible call. A failed load disables compilation
// for the session, including calls through other decorators.
let compiler: ReturnType<typeof loadCompiler> | undefined;
/** The compiler, loaded once: null where it can't be. */
export const theCompiler = () => (compiler === undefined ? (compiler = loadCompiler()) : compiler);
let enabled = typeof process === "undefined" || process.env.SAGEBRUSH_NJIT !== "0";
setCompiler(() => enabled ? compiler === undefined ? (compiler = loadCompiler()) : compiler : null);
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
  const d = newDispatcher(py);
  const ref = new WeakRef(d);
  all.add(ref);
  remove.register(d, ref);
  const call = (args: any[]) => {
    const all = enabled && !d.undoing && !plain.on && !fpWatching.on ? withDefaults(py, args) : null;
    if (all) {
      const before = d.deopts, result = theCompiler()?.tryCall(d, all);
      if (result) return result.value;
      const again = d.repeat;
      if (again) {
        d.repeat = undefined;
        d.python++;
        d.undoing = true;
        const t = performance.now();
        try { return py(...args); } finally {
          d.undoing = false;
          again(performance.now() - t);
        }
      }
      if (d.deopts !== before) {
        // The interpreter repeats this call with the calls it makes of the
        // same function: each compiled again, a recursion would be undone at
        // every level.
        d.python++;
        d.undoing = true;
        try { return py(...args); } finally { d.undoing = false; }
      }
    }
    d.python++;
    return py(...args);
  };
  // A small function of numbers has to cost no more than an unmarked one: no list of its arguments, no search.
  const rest = (args: IArguments) => call(Array.prototype.slice.call(args));
  const f: any = [
    null,
    function (a: any) {
      return arguments.length !== 1 ? rest(arguments) : d.flat && !always.on && number(a) ? (d.python++, py(a)) : call([a]);
    },
    function (a: any, b: any) {
      return arguments.length !== 2 ? rest(arguments) : d.flat && !always.on && number(a) && number(b) ? (d.python++, py(a, b)) : call([a, b]);
    },
    function (a: any, b: any, c: any) {
      return arguments.length !== 3 ? rest(arguments) :
        d.flat && !always.on && number(a) && number(b) && number(c) ? (d.python++, py(a, b, c)) : call([a, b, c]);
    },
    function (a: any, b: any, c: any, e: any) {
      return arguments.length !== 4 ? rest(arguments) :
        d.flat && !always.on && number(a) && number(b) && number(c) && number(e) ? (d.python++, py(a, b, c, e)) : call([a, b, c, e]);
    },
  ][py.$sig?.args.length] ?? ((...args: any[]) => call(args));
  dispatchers.set(f, d);
  for (const k of ["$pyfn", "$sig", "__name__", "__qualname__", "__module__", "__doc__", "$globals", "$line"]) f[k] = py[k];
  // (one set of defaults, set through either)
  for (const k of ["__defaults__", "__kwdefaults__"])
    Object.defineProperty(f, k, { get: () => py[k], set: v => { py[k] = v; }, enumerable: true, configurable: true });
  f.$kwPos = true;
  f.$kw = (p: any[], names: string[], vs: any[]) => {
    const all = enabled && !d.undoing && !plain.on && !fpWatching.on ? withDefaults(py, p, names, vs) : null;
    if (all) return f(...all);
    d.python++;
    return Obj.callKw(py, p, names, vs);
  };
  f.$attrs = new Map([...(py.$attrs ?? []), ["py_func", py], ["__wrapped__", py]]);
  return f;
}
const get = (f: any) => dispatchers.get(f) ?? autos.get(f) ?? Obj.raise(Obj.T.TypeError, "not an njit dispatcher");
const signatures = (d: Dispatcher) => compiler?.signatures(d) ?? [];
const times = (n: number, what: string) => `${n} ${what}${n === 1 ? "" : "s"}`;
function report() {
  const lines: string[] = [];
  for (const ref of all) {
    const d = ref.deref();
    if (!d) continue;
    lines.push(`${d.py.__qualname__}: ${times(d.jit, "compiled call")}, ${times(d.python, "call")} as ordinary Python, ${d.deopts} undone`);
    if (d.fast) lines.push("  fastmath=True: exp, sin, log, ** and others are the browser's, and can differ from Python's in the last digits");
    for (const [sig, ok, why] of signatures(d))
      lines.push(ok ? `  (${sig}) -> ${why}: compiled` : `  (${sig}): runs as ordinary Python. ${why}`);
    if (d.flat && !always.on && !d.specs.size) lines.push("  with numbers: runs as ordinary Python. It has no loop, so it would not be faster compiled");
    for (const why of d.unfit) lines.push(`  runs as ordinary Python where ${why}`);
    for (const [why, n] of d.why) lines.push(`  undone ${n === 1 ? "once" : `${n} times`} and repeated as ordinary Python: ${why}`);
  }
  for (const h of watched()) {
    const { d } = h;
    if (!d.specs.size && !d.unfit.size) continue;
    lines.push(`${d.py.__qualname__} (not marked): ${times(d.jit, "compiled call")}, ${d.deopts} undone, ${times(h.checks, "check")} against ordinary Python`);
    for (const [sig, ok, why] of signatures(d)) lines.push(ok ? `  (${sig}) -> ${why}: compiled` : `  (${sig}): runs as ordinary Python. ${why}`);
    for (const why of d.unfit) lines.push(`  runs as ordinary Python where ${why}`);
    for (const [why, n] of d.why) lines.push(`  undone ${n === 1 ? "once" : `${n} times`} and repeated as ordinary Python: ${why}`);
  }
  return [...lines, ...problems].join("\n");
}
if (auto.on) compilerAhead();
newBuiltinModule("_njit", m => {
  compilerAhead();
  m.jit_module = Obj.builtin((fastmath: any = false) => {
    if (disabled()) return null;
    const ns: Obj.PyDict = Obj.getattr(sysExtras._getframe(1), "f_globals");
    for (const [name, f] of [...ns.$m]) {
      if (typeof f === "function" && f.$pyfn && f.$globals && Obj.globalsDict(f.$globals) === ns && !dispatchers.has(f)) {
        const made = dispatcher(f);
        if (truth(fastmath)) dispatchers.get(made)!.fast = true;
        Obj.dictSet(ns, name, made);
      }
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
  m.always = Obj.builtin((on: any) => { always.on = truth(on); return null; }, "always");
  m.auto = Obj.builtin((on: any) => { const old = auto.on; auto.on = truth(on); return old; }, "auto");
  // (a person's setting, %config Sagebrush.compile_loops: with False it also stops for the functions it has compiled)
  m.unmarked = Obj.builtin((on?: any) => {
    if (on !== undefined) auto.on = watch.on = truth(on);
    return auto.on && watch.on;
  }, "unmarked");
  m.exact = Obj.builtin((f: any, on: any) => { get(f).exact = truth(on); return null; }, "exact");
  m.fastmath = Obj.builtin((f: any, on: any) => {
    const d = get(f);
    d.fast = truth(on);
    d.specs.clear();
    d.quick.clear();
    return null;
  }, "fastmath");
  m.signatures = Obj.builtin((f: any) => signatures(get(f)), "signatures");
  m.bigints = Obj.builtin((f: any) => get(f).bigints, "bigints");
  m.stats = Obj.builtin((f: any) => {
    const d = get(f);
    return Obj.tuple([d.jit, d.python, d.deopts]);
  }, "stats");
  m.report = Obj.builtin(report, "report");
});
