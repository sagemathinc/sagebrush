// Module registry, import machinery, and builtin modules written in JS.

import { globalsDict, realGlobals, namespaceOf, instanceDict, NS_DICT, NS_GLOBALS, NS_LAZY, dictMeta, hooks, setattr, putAttr, currentExc, lookupType, isType, checkArity, bindArgs, sig, raiseExc, missingNameObj , classDelete } from "./object";
import { glibcLog, glibcExp, glibcExp2, glibcLog1p, glibcPow } from "./libm";
import { bumpVersion, raiseNameError, unexpectedKeyword, sageLayer } from "./object";
import { T, DONE, markRaised, FloatBox, PyDict, PyBytes, NotImplemented, typeOf, raise, PrimBox, unbox, builtin, tuple, getattr, getattrOpt, NO_ATTR, isinstance, dictSet, dictGet, dictDelete, typeName, callKw, callObj, positionalArray } from "./object";
import * as O from "./ops";
import * as UD from "./unicodedata";
import { codecOf } from "./unicodecs";
import { badArgument, strArg } from "./argconv";
import { INTR, INTR_GRADING } from "./interrupt";
import { fullGc } from "./gc";
import * as Ty from "./types";
import { builtins, stdout, stderr, stdin, sysRef } from "./builtins";
import { readSource } from "./source-coding";
import * as FD from "./fdlibm";
import * as CR from "./crmath";
import * as PG from "./pygamma";
import { floatRepr, intDigits } from "./format";
import { admitHeap, heapLimit } from "./heap";
import { pause } from "./heap";
import { documentBuiltin } from "./builtin-docs";

export const sysModules = new PyDict();
const factories: Record<string, (m: any) => void> = Object.create(null);

// Set by the driver: find and execute a Python source module, or return
// null; compile and run source text for exec/eval/compile; and, while a
// grading allowance is armed, check a module sys.modules already holds
// before an import returns it (raises to refuse: src/compile.ts).
export const loader: {
  // (from: the globals of the code whose import this is; null for an import by name at a program's request, __import__
  // or importlib; undefined for the runtime's own)
  load: (name: string, from?: any) => any | null;
  /** Plain Python: an import by one of the library's files searches the program's folder too, as Python's does. In the
   * other languages it does not (src/compile.ts searched), as their programs never named the library's Python files.
   * False until a Python program or cell runs: what comes before (a warm-up, a completion) is the library's own. */
  plain: boolean;
  /** The program's or session's folder, as given to sys.path; null if there is none. */
  folder: string | null;
  // Notebook import dependencies, including negative searches and sys.modules hits.
  search?: (base: string, isPackage: boolean) => void;
  cached?: (module: any, name?: string) => void;
  // A module file found on sys.path, about to run (raises to refuse it: web/worker.ts, the notebook's import rule).
  admit?: (name: string, file: string, source: string) => void;
  exec: (src: string, g: any, mode: string, filename: string, opts?: { sage?: boolean; warned?: boolean; optimize?: number; future?: number; topAwait?: boolean; noImpliedDedent?: boolean; expression?: boolean }) => any;
  /** The names a class body that begins on a line of a script binds, or those local to (or free in) the functions,
   * lambdas and comprehensions that begin there; null if the script can't be read. */
  localNames: (script: { lines: string[]; sage?: boolean; future?: number }, line: number, inClass: boolean) => Set<string> | null;
  graded: (name: string, m: any) => void;
  astTree: (src: string, filename: string, mode: "exec" | "eval" | "single" | "func_type", featureVersion?: number, barry?: boolean, noImpliedDedent?: boolean) => any;
  resource: (path: string) => string | null;
  resourceNames: (dir: string) => string[] | null;
  nsPath: (m: any) => any;
} = {
  load: () => null,
  plain: false,
  folder: null,
  exec: () => null,
  localNames: () => new Set(),
  graded: () => {},
  astTree: () => null,
  resource: () => null,
  resourceNames: () => null,
  nsPath: (m: any) => m.__path__,
};

export function builtinModuleNames(): string[] {
  return Object.keys(factories).filter((n) => !n.startsWith("_"));
}

// The modules the runtime puts in sys.modules itself, never found on sys.path: builtins (below) and
// __main__ (the namespace code runs in, its driver's).  importModule answers from sys.modules first.
export const SEEDED_MODULES: readonly string[] = ["builtins", "__main__"];
/**
 * Every name an import resolves to without sys.path: the builtin (JavaScript) modules, the runtime's
 * own (_fs, ...) too, and the ones it seeds in sys.modules (#172 r2's review, PY-172-1).  Not the live
 * sys.modules, which also holds the workspace modules a session has imported.
 */
export function resolvedModuleNames(): string[] {
  return [...new Set([...Object.keys(factories), ...SEEDED_MODULES])];
}

/** Is `name` a builtin (JavaScript) module, public or the runtime's own? (src/pkgset.ts reserves these names.) */
export function isBuiltinModule(name: string): boolean {
  return Object.hasOwn(factories, name);
}

export const mathIntrinsics = new WeakMap<object, string>();
// Math's functions as compiled code calls them (src/jit/python-ops.ts): the module's own kernels on plain numbers. A
// result that is not finite means only that the module's function has to answer (an infinite or NaN argument or
// result, and every error). The key is the name and the number of arguments the kernel takes, "hypot/2": a kernel
// would ignore one more.
export const mathKernels = new Map<string, (...xs: number[]) => number>();
export function newBuiltinModule(name: string, fill: (m: any) => void) {
  factories[name] = fill;
}

function fn(m: any, name: string, f: any) {
  builtin(f, name);
  f.__module__ = m.__name__; // (as CPython's: math.isclose.__module__ is 'math')
  m[name] = f;
}

// A builtin module's functions take the positional arguments CPython's do,
// and a call with more or fewer is a TypeError: a JS function ignores extra
// arguments, so math.sqrt(4, 5) was 2.0.  Once a public module is filled,
// each of its plain functions not already checked is wrapped by checkArity,
// with the count from its JS parameters or, where those differ from
// CPython's signature, from ARITY.  (test/module-arity.test.ts compares every
// one with CPython's inspect.signature.)  Modules whose names start with _
// are the runtime's own, called only by its Python-written modules.
export const ARITY: Record<string, Record<string, [number, number]>> = {
  // (os's functions are written (...a) to pass their errors through oserr)
  os: { getcwd: [0, 0], chdir: [1, 1], listdir: [0, 1], mkdir: [1, 2], makedirs: [1, 3], remove: [1, 1], unlink: [1, 1], rmdir: [1, 1], rename: [2, 2], replace: [2, 2], stat: [1, 1], lstat: [1, 1], open: [2, 3], chmod: [2, 2], utime: [1, 2], },
  sys: { audit: [1, Infinity], getsizeof: [1, 2] },
  gc: { set_threshold: [1, 3] },
};

function checkModuleArity(m: any) {
  const mod: string = m.__name__;
  if (mod.startsWith("_")) return;
  const table = ARITY[mod];
  const wrapped = new Map<any, any>(); // (an alias stays the same object)
  for (const k of Object.keys(m)) {
    // (a value got on first read, Python's, from a module imported then: os's lazy part, never read here)
    if (Object.getOwnPropertyDescriptor(m, k)?.get !== undefined) continue;
    const f = m[k];
    // (a function written in Python checks its own arguments)
    if (typeof f !== "function" || isType(f) || f.$argRange !== undefined || (f.$pyfn === true && f.$globals !== undefined)) continue;
    let w = wrapped.get(f);
    if (w === undefined) {
      w = checkArity(f, f.__name__ ?? k, false, table?.[k]);
      wrapped.set(f, w);
    }
    m[k] = w;
  }
}

newBuiltinModule("unicodedata", (m) => {
  function character(name: string, value: any): number {
    const s = unbox(value);
    if (typeof s !== "string") return badArgument(name, "argument", "a unicode character", value);
    const cp = s.codePointAt(0);
    if (cp === undefined || s.length !== (cp > 0xffff ? 2 : 1)) {
      raise(T.TypeError, `${name}(): argument must be a unicode character, not a string of length ${O.len(s)}`);
    }
    return cp;
  }
  m.unidata_version = "16.0.0";
  // (CPython's own argument checks: METH_O for category and east_asian_width, a
  // clinic positional-only pair for normalize, no keywords for any of them)
  function define(name: string, count: number, f: (...a: any[]) => any) {
    const arity = (n: number) => {
      if (n !== count) raise(T.TypeError, count === 1 ? `unicodedata.${name}() takes exactly one argument (${n} given)` : `${name} expected ${count} arguments, got ${n}`);
    };
    const g = (...a: any[]) => {
      arity(a.length);
      return f(...a);
    };
    fn(m, name, g);
    (g as any).$argRange = [count, count];
    (g as any).$arity = arity;
    (g as any).$kw = (pos: any[], names: string[]) => (names.length ? raise(T.TypeError, `unicodedata.${name}() takes no keyword arguments`) : g(...pos));
    (g as any).$kwPos = true;
  }
  define("category", 1, (s: any) => UD.category(character("category", s)));
  define("east_asian_width", 1, (s: any) => UD.eastAsianWidth(character("east_asian_width", s)));
  // (an empty string is returned, or normalized, before the form is checked, as CPython's)
  const normalized = <R>(name: string, form: any, value: any, empty: R, f: (s: string, compatibility: boolean, composed: boolean) => R): R => {
    const which = strArg(name, "argument 1", form);
    const s = strArg(name, "argument 2", value);
    if (s === "") return empty;
    switch (which) {
      case "NFC": return f(s, false, true);
      case "NFD": return f(s, false, false);
      case "NFKC": return f(s, true, true);
      case "NFKD": return f(s, true, false);
      default: return raise(T.ValueError, "invalid normalization form");
    }
  };
  define("normalize", 2, (form: any, value: any) => normalized("normalize", form, value, "", UD.normalize));
  // (false at the first segment that changes, without building the normalized string)
  define("is_normalized", 2, (form: any, value: any) => normalized("is_normalized", form, value, true, UD.isNormalized));
});

// (None in sys.modules stops an import, as CPython's _find_and_load: a way
// to make a module unimportable)
function halted(name: string): never {
  const e = T.ModuleNotFoundError(`import of ${name} halted; None in sys.modules`);
  e.name = name;
  throw e;
}

// A memory guard's refusal (item D): lib's _memguard.memory_guard builds it,
// so a runtime guard raises the same class (SagebrushMemoryError, a
// MemoryError) with the same text and fields as a lib guard: the wording
// lives there once.  Called before anything is allocated; the sizes are
// exact (a bigint past 2^53).
// (fixed: a limit that is the same whatever memory there is)
export function memoryGuard(what: string, needBytes: number | bigint, limitBytes: number | bigint, allowanceFor: string, fixed = false): never {
  const norm = (x: number | bigint) => (typeof x === "bigint" ? O.normBig(x) : x);
  const e = callKw(getattr(importModule("_memguard"), "memory_guard"), [what, norm(needBytes), norm(limitBytes), allowanceFor], ["fixed"], [fixed]);
  throw raiseExc(e);
}

// (Python code written for Sage: said once no folder on sys.path has a sage of the person's own.  In Sage mode
// lib/_sage_shim.py finds the module)
const NO_SAGE = " in Python mode. Sage's names and syntax are in Sage mode: run the file with `sagebrush --sage FILE.py`, or name it FILE.sage; a command with `sagebrush --sage -c '...'`";
export function importModule(name: string, from?: any): any {
  // (a module's name is never one of the runtime's own, checked before the
  // lookup so a pre-seeded sys.modules entry cannot smuggle one in: rule 6)
  // (no `$` anywhere, no empty part; no allocation, as this runs on every import)
  if (typeof name !== "string" || name === "" || name.indexOf("$") >= 0 || name.indexOf("..") >= 0 || name.charCodeAt(0) === 46 || name.charCodeAt(name.length - 1) === 46) {
    const e = T.ModuleNotFoundError(`No module named '${name}'`);
    e.name = name;
    throw e;
  }
  const existing = dictGet(sysModules, name);
  if (existing !== undefined) {
    if (existing === null) halted(name);
    // (an import while a grading allowance is armed: a module already loaded is checked too, not only one
    // being loaded; bit 3 read as src/compile.ts reads it, not an interrupt poll; the hardening review's Q7 ruling on #628)
    if (Atomics.load(INTR, 0) & INTR_GRADING) loader.graded(name, existing);
    loader.cached?.(existing, name);
    return existing;
  }
  const dot = name.lastIndexOf(".");
  if (dot > 0) {
    // (a parent that is None in sys.modules is not imported again: as
    // CPython's _find_and_load_unlocked, it has no __path__, so not a package)
    if (dictGet(sysModules, name.slice(0, dot)) === null) {
      const e = T.ModuleNotFoundError(`No module named '${name}'; '${name.slice(0, dot)}' is not a package`);
      e.name = name;
      throw e;
    }
    importModule(name.slice(0, dot), from);
    // The parent's __init__ may have imported this module already.
    const now = dictGet(sysModules, name);
    if (now !== undefined) return now === null ? halted(name) : now;
  }
  // sys.meta_path finders (find_spec -> loader.create_module/exec_module)
  const mp = dictGet(sysModules, "sys")?.meta_path;
  if (Array.isArray(mp) && mp.length) {
    for (const finder of [...mp]) {
      const spec = callObj(getattr(finder, "find_spec"), [name, null, null]);
      if (spec === null || spec === undefined) continue;
      const ld = getattr(spec, "loader");
      let mod = callObj(getattr(ld, "create_module"), [spec]);
      if (mod === null || mod === undefined) mod = Ty.newModule(name);
      dictSet(sysModules, name, mod);
      try {
        callObj(getattr(ld, "exec_module"), [mod]);
      } catch (e) {
        // (a module whose exec raised, a Stop's KeyboardInterrupt included, leaves sys.modules, as CPython's
        // _load_unlocked deletes the entry, whatever it holds by then: else the next import returns it half-made)
        dictDelete(sysModules, name);
        throw e;
      }
      // (what sys.modules holds once exec_module has run, as CPython's _load_unlocked: a module may replace its entry)
      const now = dictGet(sysModules, name);
      if (now !== undefined && now !== null) mod = now;
      if (dot > 0) bindChild(name, dot, mod);
      return mod;
    }
  }
  const f = factories[name];
  let m: any;
  if (f !== undefined) {
    m = Ty.newModule(name);
    dictSet(sysModules, name, m);
    try {
      f(m);
    } catch (e) {
      // (likewise a builtin whose filling raised: a Stop during the first `import time`, whose factory imports
      // lib/_pytime.py, left a `time` with no sleep for every later import)
      dictDelete(sysModules, name);
      throw e;
    }
    checkModuleArity(m);
    if (name === "math") for (const k of Object.keys(m)) if (typeof m[k] === "function") mathIntrinsics.set(m[k], k);
    // Attach public documentation to the final callable, including functions whose argument checks were
    // installed by the module itself. No private runtime slots or catalog internals become Python attributes.
    for (const k of Object.keys(m)) {
      const value = Object.getOwnPropertyDescriptor(m, k)?.value;
      if (typeof value === "function" && !isType(value)) documentBuiltin(value, name, k);
    }
  } else {
    m = loader.load(name, from);
    if (m === null && name === "sage" && !sageLayer.python) {
      // (no sage of the person's own on sys.path: Sagebrush's, whose finder answers from now on)
      importModule("_sage_python");
      return importModule(name, from);
    }
    if (m === null) {
      const e = T.ModuleNotFoundError(`No module named '${name}'${name === "sage" ? NO_SAGE : ""}`);
      e.name = name;
      throw e;
    }
  }
  if (dot > 0) bindChild(name, dot, m);
  return m;
}
// A submodule becomes its parent's attribute, as CPython does it: setattr
// (sys.modules may hold any object as the parent).
function bindChild(name: string, dot: number, m: any) {
  const parent = dictGet(sysModules, name.slice(0, dot));
  if (parent !== undefined && parent !== null) setattr(parent, name.slice(dot + 1), m);
}

const hasAttr = (o: any, name: string): boolean => getattrOpt(o, name) !== NO_ATTR;
// The name a module's submodules are imported under, where it isn't its __name__: the library's own sagebrush package,
// named "sagebrush" but imported by the library as _sagebrush_lib (src/compile.ts libraryPackage)
export const IMPORT_NAME = Symbol("the name a module's submodules are imported under");
const childBase = (m: any): string => (typeof m?.[IMPORT_NAME] === "string" ? m[IMPORT_NAME] : unbox(getattr(m, "__name__")));
// (a package's fromlist, as CPython's _handle_fromlist: each name it lacks
// imported as its child; a child that does not exist is passed over, for
// the from-import to report, unless it is None in sys.modules; '*' is its
// __all__'s names)
// (each item through the iterator protocol, a list subclass's __iter__
// included, and validated and imported before the next is asked for, as
// CPython's `for x in fromlist`: the correctness review's CORR-C0F-1)
function handleFromlist(m: any, fromlist: any, recursive: boolean): void {
  const it = O.iter(fromlist);
  for (let x = it.$next(); x !== DONE; x = it.$next()) {
    if (!isinstance(x, T.str)) {
      const where = recursive ? `${getattr(m, "__name__")}.__all__` : "``from list''";
      raise(T.TypeError, `Item in ${where} must be str, not ${typeName(x)}`);
    }
    const name: string = unbox(x);
    if (name === "*") {
      if (!recursive && hasAttr(m, "__all__")) handleFromlist(m, getattr(m, "__all__"), true);
    } else if (!hasAttr(m, name)) {
      const from = `${childBase(m)}.${name}`;
      try {
        importModule(from);
      } catch (e: any) {
        if (isinstance(e, T.ModuleNotFoundError) && e.name === from && dictGet(sysModules, from) !== null) continue;
        throw e;
      }
    }
  }
}

// The import operation itself, for importlib.import_module, which (as
// CPython's _bootstrap._gcd_import) does not go through builtins.__import__
// or importlib.__import__, whoever replaced them: a checked absolute name
// to the module itself, from sys.modules or loaded
// (importlib.invalidate_caches()'s generation, as CPython's _NamespacePath._epoch: a namespace package's portions
// are recomputed after it advances even if its parent's path is unchanged; compile.ts's nsRefresh)
export const importEpoch = { n: 0 };
newBuiltinModule("_pyjs_import", (m) => {
  m.find_and_load = builtin((name: any) => importModule(name, null), "find_and_load");
  m.invalidate_caches = builtin(() => {
    importEpoch.n++;
    return null;
  }, "invalidate_caches");
  // (importlib.resources over the library and packages Sagebrush carries, at their virtual paths: a file's text or
  // None; a directory's entry names or None)
  m.resource = builtin((p: any) => (typeof p === "string" ? loader.resource(p) : null), "resource");
  m.resource_names = builtin((p: any) => (typeof p === "string" ? loader.resourceNames(p) : null), "resource_names");
  // (a namespace package's __path__, its portions recomputed first if its parent's path has changed or
  // invalidate_caches() has been called since, as iterating CPython's _NamespacePath does)
  m.namespace_path = builtin((mod: any) => loader.nsPath(mod), "namespace_path");
});

// lib/ast.py's parser: CPython's AST of a str source, each node a tuple (its class name, a dict of its fields and
// positions), or the SyntaxError compile() gives
newBuiltinModule("_pyjs_ast", (m) => {
  m.tree = builtin((src: any, filename: any, mode: any, version: any, barry: any = false, noImpliedDedent: any = false) => {
    if (typeof src !== "string" || typeof filename !== "string" || typeof version !== "number" || !["exec", "eval", "single", "func_type"].includes(mode)) raise(T.TypeError, "tree(source: str, filename: str, mode: 'exec', 'eval', 'single' or 'func_type', feature_version: int, barry_as_FLUFL=False, dont_imply_dedent=False)");
    return loader.astTree(src, filename, mode, version < 0 ? undefined : version, barry === true, noImpliedDedent === true);
  }, "tree");
  // (the str that compile() reads a bytes source as: its BOM, coding declaration or UTF-8, and their SyntaxErrors)
  m.source = builtin((src: any, filename: any) => {
    // (a str subclass is its value, as CPython's compile() takes one)
    const name = typeof filename === "string" ? filename : isinstance(filename, T.str) ? unbox(filename) : undefined;
    if (!(src instanceof PyBytes) || typeof name !== "string") raise(T.TypeError, "source(source: bytes, filename: str)");
    return readSource(src.a.subarray(0, src.n), name, "string");
  }, "source");
});

// builtins.__import__, and the import statements, which call a replaced
// builtins.__import__ the way CPython does.
export function defaultImport(name: any, globals: any = null, _locals: any = null, fromlist: any = null, level: any = 0): any {
  if (typeof name !== "string") raise(T.TypeError, `module name must be str, not ${typeName(name)}`);
  const lv = Number(level);
  let full = name;
  if (lv > 0) {
    const pkg = globals instanceof PyDict ? dictGet(globals, "__package__") ?? dictGet(globals, "__name__") : null;
    full = resolveRelative(name, lv, pkg);
  }
  const m = importModule(full, globals instanceof PyDict ? { __file__: dictGet(globals, "__file__") } : null);
  if (fromlist !== null && O.truth(fromlist)) {
    if (hasAttr(m, "__path__")) handleFromlist(m, fromlist, false);
    return m;
  }
  if (lv === 0) return dictGet(sysModules, name.split(".")[0]);
  const base = full.slice(0, full.length - name.length);
  return dictGet(sysModules, base + name.split(".")[0]);
}
// The builtins code with globals `G` reads, CPython's frame builtins
// (_PyEval_BuiltinsFromGlobals): the globals' own __builtins__, a module's
// namespace or an exact dict's storage, any other object read through its
// __getitem__ (a non-mapping's TypeError then); without one, the builtins
// module
export function builtinsOf(G: any): any {
  const b = G.__builtins__;
  // (exec's default: the builtins module's __dict__, a live view)
  if (b === undefined || b === builtins || b === instanceDict(builtins)) return builtins;
  if (typeOf(b) === T.module) return b;
  if (b instanceof PyDict && typeOf(b) === T.dict) return namespaceOf(b);
  return new Proxy(Object.create(null), {
    get: (_t, k) => {
      if (typeof k !== "string") return k === NS_DICT ? b : undefined;
      try {
        return O.getitem(b, k);
      } catch (e) {
        if (isinstance(e, T.KeyError)) return undefined;
        throw e;
      }
    },
  });
}
// A name the builtins `b` must have: its value, else the NameError
// The builtins `b` as the object a frame's are (exec's default
// __builtins__ for new globals): a dict, a module's __dict__, the mapping
export function builtinsObject(b: any): any {
  if (b === undefined || b === builtins) return instanceDict(builtins);
  // (an exact dict's or a mapping's namespace: that object)
  const d = b[NS_DICT];
  return d !== undefined ? d : instanceDict(b);
}
// (G: the globals the load missed in; a lazy namespace's, NS_LAZY, may still supply the name: Sage mode's session
// loads a domain on the first use of one of its names, lib/_sage_lazy.py)
export function builtinName(b: any, k: string, G?: any): any {
  const v = b === builtins ? (Object.prototype.hasOwnProperty.call(b, k) ? b[k] : undefined) : b[k];
  if (v === undefined) {
    const lazy = G === undefined ? undefined : G[NS_LAZY];
    if (lazy !== undefined) {
      const w = lazyName(G, k);
      if (w !== undefined) return w;
    }
    // (annotationlib's fake-globals run of a function not compiled as an __annotate__ (a hand-written one), whose
    // globals these are, in its own code: its stringifier_dict's __missing__; a compiled one's own code asks for it
    // itself, R.fwdMiss. A function it calls that shares its globals (a helper, a sibling lambda) misses with its own
    // NameError, as CPython runs only the function's code with the fake globals (annotateState.own). In the run that
    // evaluates no name, where CPython's would call no function of its globals (each name a stringifier) but ours
    // finds them, any of these globals' misses is one
    const fake = Ty.annotateState.fake;
    if (fake !== null && !fake.compiled && G !== undefined && fake.G !== null && Ty.globalsOf(G) === fake.G && (!fake.evaluate || Ty.annotateState.own(fake) !== false)) return callObj(getattr(fake.dict, "__missing__"), [k]);
    raiseNameError(k, `name '${k}' is not defined`);
  }
  return v;
}
// A class body's read past its namespace, LOAD_NAME's (src/emit.ts $M): the globals' storage G, then the builtins b.
// In annotationlib's fake-globals run of a hand-written function with these globals it never calls the stringifier
// dict's __missing__ (a LOAD_NAME reads the globals as a dict): the first run's (evaluate) namespace is the
// function's builtins and globals, and a name they don't have a NameError; the second run's (and STRING's) is empty,
// the class body's builtins then the interpreter's, those of annotationlib's frame. (The globals are still read
// first there: what the function stores with `global` is in CPython's fake namespace, and a function it calls, a
// class factory, reads its own globals, which the runtime can't tell apart from the function's)
export function nameLoad(G: any, b: any, k: string): any {
  const fake = Ty.annotateState.fake;
  if (fake !== null && !fake.compiled && fake.G !== null && Ty.globalsOf(G) === fake.G) {
    const v = G[k];
    if (v !== undefined) return v;
    if (fake.evaluate) {
      const w = b === builtins ? (Object.prototype.hasOwnProperty.call(b, k) ? b[k] : undefined) : b[k];
      if (w !== undefined) return w;
    } else if (Object.prototype.hasOwnProperty.call(builtins, k)) return builtins[k];
    raiseNameError(k, `name '${k}' is not defined`);
  }
  const v = G[k];
  return v !== undefined ? v : builtinName(b, k, G);
}
// A lazy namespace's name k, loaded and bound there, or undefined when it has none (a KeyError from _miss); any other
// error, a domain that fails to import, is the load's own
// (the session itself back: not one of its names; any exception, a KeyError included, is the domain's own and
// propagates)
export function lazyName(g: any, k: string): any {
  const v = callObj(getattr(g[NS_LAZY], "_miss"), [k]);
  return v === g[NS_LAZY] ? undefined : (dictMeta(globalsDict(g)).loads++, v);
}
// (the importing code's builtins' __import__, those it started with:
// CPython's IMPORT_NAME, the frame's builtins)
const customImport = (b: any = builtins): any => {
  const f = b.__import__;
  if (f === undefined) raise(T.ImportError, "__import__ not found");
  return f === defaultImport ? null : f;
};
const gdict = (g: any) => (g === undefined || g === null ? null : globalsDict(g));
// `import a.b.c` binds `a`.
export function importTop(name: string, g?: any, b?: any): any {
  const c = customImport(b);
  if (c !== null) return callObj(c, [name, gdict(g), null, null, 0]);
  importModule(name, g);
  return dictGet(sysModules, name.split(".")[0]);
}
// `import a.b.c as x`
export function importAs(name: string, g?: any, b?: any): any {
  const c = customImport(b);
  if (c === null) return importModule(name, g);
  let m = callObj(c, [name, gdict(g), null, null, 0]);
  for (const part of name.split(".").slice(1)) m = getattr(m, part);
  return m;
}
// The module of `from m import names` (relative when level > 0).
export function importFromStmt(module: string, names: string[], level: number, g: any, b?: any): any {
  const c = customImport(b);
  if (c !== null) return callObj(c, [module, gdict(g), null, tuple(names), level]);
  // (the globals' __package__, never exec's locals')
  return importModule(level ? resolveRelative(module, level, realGlobals(g).__package__) : module, g);
}

export function resolveRelative(name: string, level: number, pkg: any): string {
  if (level === 0) return name;
  if (typeof pkg !== "string" || pkg === "") raise(T.ImportError, "attempted relative import with no known parent package");
  const parts = pkg.split(".");
  if (level - 1 > parts.length - 1 && level > 1) raise(T.ImportError, "attempted relative import beyond top-level package");
  const base = parts.slice(0, parts.length - (level - 1)).join(".");
  return name ? `${base}.${name}` : base;
}

// `from m import name`
export function importFrom(m: any, name: string): any {
  if (!isinstance(m, T.module)) {
    // sys.modules entries may be any object.
    const v = getattr(m, name, null);
    if (v !== null || hasattr(m, name)) return v;
    // (one with __path__, a package that replaced itself: its submodule, as CPython's _handle_fromlist imports a
    // name it lacks for any object with __path__)
    if (hasAttr(m, "__path__")) {
      const sub = `${childBase(m)}.${name}`;
      try {
        importModule(sub);
      } catch (e: any) {
        if (!(e?.$cls !== undefined && isinstance(e, T.ModuleNotFoundError) && e.name === sub && dictGet(sysModules, sub) !== null)) throw e;
      }
      const w = getattr(m, name, null);
      if (w !== null || hasattr(m, name)) return w;
      const s = dictGet(sysModules, sub);
      if (s !== undefined && s !== null) return s;
    }
    raise(T.ImportError, `cannot import name '${name}' from '${typeName(m)}' object`);
  }
  const v = m[name];
  if (v !== undefined && Object.prototype.hasOwnProperty.call(m, name)) {
    // A previously imported child can already be bound on the package.
    loader.cached?.(v);
    return v;
  }
  // (a session's module, Sage mode's __main__: a Sage name not loaded yet, `from __main__ import X`)
  if (m[NS_LAZY] !== undefined) {
    const lv = lazyName(m, name);
    if (lv !== undefined) return lv;
  }
  // an attribute from the module's __getattr__ (PEP 562, or a module
  // subclass) comes before a submodule, as in CPython
  if (typeOf(m) !== T.module || m.__getattr__ !== undefined) {
    try {
      return typeOf(m) === T.module ? callObj(m.__getattr__, [name]) : getattr(m, name);
    } catch (e: any) {
      if (!(e?.$cls !== undefined && isinstance(e, T.AttributeError))) throw e;
    }
  }
  // only the submodule itself being missing becomes "cannot import name"; a
  // module the submodule imports being missing, or a None in sys.modules,
  // propagates, as CPython's _handle_fromlist does for a package (and
  // handleFromlist above)
  const sub = `${childBase(m)}.${name}`;
  try {
    return importModule(sub);
  } catch (e: any) {
    if (!(e?.$cls !== undefined && isinstance(e, T.ModuleNotFoundError) && e.name === sub && dictGet(sysModules, sub) !== null)) throw e;
  }
  // (a library module of Sagebrush's: a public name it doesn't have yet says so, as its AttributeError does, from its
  // __sagebrush_missing__, the _not_yet module)
  const h = Object.prototype.hasOwnProperty.call(m, "__sagebrush_missing__") && !name.startsWith("_") ? callObj(m.__sagebrush_missing__, [name]) : "";
  const err = T.ImportError(`cannot import name '${name}' from '${m.__name__}'${typeof h === "string" ? h : ""}`);
  // (as CPython's import_from: name the module's, path its file, name_from the name asked for; None where not a str)
  err.name = typeof m.__name__ === "string" ? m.__name__ : null;
  err.path = typeof m.__file__ === "string" ? m.__file__ : null;
  err.name_from = name;
  throw err;
}
function hasattr(o: any, name: string): boolean {
  return getattrOpt(o, name) !== NO_ATTR;
}

// `from m import *`
export function importStar(m: any, g: any) {
  const all = getattr(m, "__all__", null);
  let names: any[];
  // (__all__ indexed, as CPython's import_all_from reads it with PySequence_GetItem: a list's stored items, a
  // subclass's own __iter__ not called)
  if (all !== null) names = Array.isArray(all) ? all.slice() : O.toArray(all);
  else {
    const d = getattr(m, "__dict__", null);
    if (d === null) raise(T.ImportError, "from-import-* object has no __dict__ and no __all__");
    names = O.toArray(d).filter((k: any) => typeof k === "string" && !k.startsWith("_") && !k.startsWith("$"));
    // (a session's names not loaded yet too, each loaded here; into the session itself, nothing to do)
    if (realGlobals(g) !== m) names.push(...Ty.lazyUnloaded(m).filter((k) => !k.startsWith("_")));
  }
  for (const k of names) {
    if (typeof k !== "string") raise(T.TypeError, `Item in ${m.__name__}.__all__ must be str, not ${typeName(k)}`);
    // (getattr refuses a `$` name; putAttr stores `__proto__` as data)
    putAttr(g, k, getattr(m, k));
  }
}

// ------------------------------------------------------------------ sys

export { heapLimit } from "./heap";

export const sysExtras: Record<string, any> = Object.create(null);
newBuiltinModule("sys", (m) => {
  m.argv = [];
  let warningsEnv: string | undefined;
  try {
    if (typeof process !== "undefined" && !isConfined()) warningsEnv = process.env?.PYTHONWARNINGS;
  } catch {} // (a host without environment access)
  m._sagebrush_warnoptions = warningsEnv ? [...new Set(warningsEnv.split(",").filter((s) => s !== ""))] : [];
  // (the CPython release Sagebrush matches, as CPython reports it: "<version> (<build>) [<compiler>]", here the
  // build "main" and, in the compiler's place, Sagebrush; which implementation it is, sys.implementation)
  m.version = "3.14.10 (main) [Sagebrush]";
  m.hash_info = Ty.structseq("sys.hash_info", ["width", "modulus", "inf", "nan", "imag", "algorithm", "hash_bits", "seed_bits", "cutoff"], [64, 2305843009213693951n, 314159, 0, 1000003, "siphash13", 64, 128, 0]);
  // (default_max_str_digits: Sagebrush's default, 0, where CPython's is
  // 4300: format.ts's intDigits)
  m.int_info = Ty.structseq("sys.int_info", ["bits_per_digit", "sizeof_digit", "default_max_str_digits", "str_digits_check_threshold"], [30, 4, 0, 640]);
  m.version_info = Ty.structseq("sys.version_info", ["major", "minor", "micro", "releaselevel", "serial"], [3, 14, 10, "final", 0], [], [], true);
  m.hexversion = 0x30e0af0;
  m.implementation = Ty.simpleNamespace({ name: "pyjs", cache_tag: null, version: m.version_info, hexversion: m.hexversion, _multiarch: "js" });
  m.maxsize = 9223372036854775807n;
  m.maxunicode = 0x10ffff;
  m.byteorder = "little";
  m.platform = process.platform === "win32" ? "win32" : process.platform;
  // the old generation this process can grow to, in bytes, for size
  // budgets that must scale with it (a matrix over a field is refused
  // before it is built, not by the heap running out): heapLimit()
  m._sagebrush_heap_limit = heapLimit();
  // the live heap now, in bytes: V8's used_heap_size after two full
  // collections (before one it counts garbage too, and varied by 25 MB from
  // run to run; after one it still held 0.7 to 2.1 MB that a second frees,
  // and its run-to-run spread was 1.3 MB against 0.3 MB after two, with
  // rare 7-8 MB outliers: a load heap over its budget in CI), for a budget
  // taken from what is free rather than from the whole limit (lib/_magma.py's
  // comprehension limit, which calls it once).  None where the host has no
  // V8 heap statistics or can't collect (the browser, Bun, Deno)
  //
  // Near the heap's limit no more collections are forced than one: V8 ends the process ("Ineffective mark-compacts
  // near heap limit") after four mark-compacts in a row that each leave the old generation at 80% or more of its
  // limit while the program gets under 40% of the time (its heap.cc), which is what forced collections back to back
  // are there; two refusals in a row, two collections each, were a fatal error (#14669).  So once a collection
  // leaves the heap three quarters full, the second is skipped, and later calls collect nothing while the heap, read
  // as it is, is still that full: that figure counts garbage too, more than is live, so a guard taking what is free
  // from it refuses in words, at worst something that a collection would have made fit.
  //
  // _sagebrush_heap_live() makes one collection there too, for a loop that drops what it makes. The program's share of
  // the time is what V8 looks at, so this one first pauses for twice the last collection's time, also right after one
  // of V8's own, whose times aren't known here.
  //
  // _sagebrush_heap_rest() is for the steps of such a loop between those readings and before the first: once four
  // collections' time has passed, it pauses likewise where the last reading found the heap that full, or where it was
  // that full at each step since, as V8's own collections didn't empty it. Up to eight of those were seen between two
  // readings, 30 ms apart; one that follows a pause makes V8 count from 0 again.
  let live = false, rested = 0, took = 0;
  let low = Infinity, steps = 0;
  const host = (globalThis as any).process;
  const nodeV8 = host?.versions?.v8 && !host.versions.bun && !host.versions.deno ? (host.getBuiltinModule?.("node:v8") ?? null) : null;
  let nearLimit = false;
  m._sagebrush_heap_used = builtin(() => {
    try {
      const v8 = (globalThis as any).process?.getBuiltinModule?.("node:v8");
      if (!v8) return null;
      const band = 0.75 * heapLimit();
      if (nearLimit || (live && nodeV8 !== null)) {
        const now = v8.getHeapStatistics().used_heap_size;
        if (typeof now === "number" && now >= band) {
          if (!live) return Math.floor(now);
          rested = pause(2 * (took || 25));
        }
        nearLimit = false;
      }
      // (Node only, and only where the collections ran: gc.ts)
      const start = performance.now();
      if (!fullGc()) return null;
      took = performance.now() - start;
      let n = v8.getHeapStatistics().used_heap_size;
      if (!(typeof n === "number" && n >= band)) {
        if (!fullGc()) return null;
        n = v8.getHeapStatistics().used_heap_size;
      }
      // (after either collection: a heap the second leaves three quarters full is near the limit too)
      nearLimit = typeof n === "number" && n >= band;
      return typeof n === "number" && n > 0 ? Math.floor(n) : null;
    } catch {
      return null;
    }
  }, "_sagebrush_heap_used");
  m._sagebrush_heap_live = builtin(() => {
    live = true;
    try {
      return m._sagebrush_heap_used();
    } finally {
      live = false;
    }
  }, "_sagebrush_heap_live");
  m._sagebrush_heap_rest = builtin(() => {
    // (0.4 microseconds a call in Node; where it isn't Node there is nothing to do, and Bun takes up to 73 ms)
    if (nodeV8 === null) return null;
    low = Math.min(low, nodeV8.getHeapStatistics().used_heap_size);
    steps++;
    if (performance.now() - rested < 4 * (took || 25)) return null;
    // (at one or two steps the heap may be full of what a collection would free)
    if (nearLimit || (steps > 2 && low >= 0.75 * heapLimit())) rested = pause(2 * (took || 25));
    else rested = performance.now();
    low = Infinity;
    steps = 0;
    return null;
  }, "_sagebrush_heap_rest");
  // the external memory now (ArrayBuffer backing stores: bytes, typed arrays), in bytes, read
  // without a collection of its own: right after _sagebrush_heap_used() (its full collections),
  // the two are the live total (the interrupt matrix's leak measure, web/test-interrupt-matrix.mjs).
  // None where the host has neither figure (the browser, Bun, Deno)
  m._sagebrush_heap_external = builtin(() => {
    try {
      const v8 = (globalThis as any).process.getBuiltinModule("node:v8");
      const n = v8.getHeapStatistics().external_memory;
      return typeof n === "number" && n >= 0 ? Math.floor(n) : null;
    } catch {
      return null;
    }
  }, "_sagebrush_heap_external");
  // the function catalog the CLI bundle carries (scripts/build-cli.mjs,
  // catalog.gen.js: JSON text), for lib/_catalog.py away from a source tree;
  // None in the browser, whose search reads the built indexes
  m._sagebrush_catalog = (globalThis as any).__SAGEBRUSH_CATALOG__ ?? null;
  // the commit the CLI bundle was built from (a clean tree's; else None),
  // and its library's own files by their path in lib/, for the catalog's
  // links to the source (lib/_catalog.py source_url)
  m._sagebrush_commit = (globalThis as any).__SAGEBRUSH_COMMIT__ ?? null;
  m._sagebrush_lib_file = builtin((rel: any) => {
    const lib = (globalThis as any).__PYJS_LIB__;
    return lib !== undefined && typeof rel === "string" && Object.prototype.hasOwnProperty.call(lib, rel) ? lib[rel] : null;
  }, "_sagebrush_lib_file");
  // a function's class cell (types.CellType), the one its __class__ and zero-argument super() read, or None:
  // CPython's free __class__ in co_freevars and __closure__, which Sagebrush's functions don't list
  // (lib/dataclasses.py, slots=True)
  // an __annotate__ called for FORWARDREF or STRING as annotationlib calls it: a compiled one then gives them itself
  // (src/emit.ts annotateFn), where called directly it refuses them, as CPython's does
  // (its result, and whether a compiled __annotate__ gave that format itself)
  // (annotationlib's fake-globals run, CPython's types.FunctionType(annotate.__code__, fake_globals, closure=...) called
  // with VALUE_WITH_FAKE_GLOBALS: f called with fmt, a name its globals and builtins don't have the stringifier_dict's
  // __missing__'s (builtinName); a compiled __annotate__'s closure names, and when evaluate is false every name,
  // stringifiers too (R.fwdName). Returns (result, the compiled one's dict of closure cells or None, whether it was one))
  m._sagebrush_fake_annotate = builtin((f: any, dict: any, evaluate: any, fmt: any) => {
    const was = Ty.annotateState.fake;
    const run: Ty.FakeRun = { fn: f, G: typeof f === "function" && f.$globals !== undefined ? Ty.globalsOf(f.$globals) : null, dict, evaluate: O.truth(evaluate), compiled: false, cells: null, outer: was, scripts: null };
    Ty.annotateState.fake = run;
    try {
      const r = Ty.fakeRunCall(f, [fmt]);
      return tuple([r, run.cells, run.compiled]);
    } finally {
      Ty.annotateState.fake = was;
    }
  }, "_sagebrush_fake_annotate");
  // (lib/_typing.py's C types' descriptors: types.ts's cTypeMember)
  m._sagebrush_c_member = builtin(Ty.cTypeMember, "_sagebrush_c_member");
  m._sagebrush_c_getset = builtin(Ty.cTypeGetset, "_sagebrush_c_getset");
  // (a __slots__ member made a CPython T_OBJECT member: unset, it reads None and deletes quietly; the member, or a
  // TypeError for anything else)
  m._sagebrush_member_none = builtin((d: any) => {
    if (!(d instanceof Ty.PyMember)) raise(T.TypeError, "_sagebrush_member_none() argument must be a member_descriptor");
    d.noneUnset = true;
    return d;
  }, "_sagebrush_member_none");
  m._sagebrush_class_cell = builtin((f: any) => (typeof f === "function" && f.$classCell instanceof Object ? f.$classCell : null), "_sagebrush_class_cell");
  sysRef.m = m;
  m.stdout = stdout;
  m.stderr = stderr;
  m.stdin = stdin;
  m.__stdout__ = stdout;
  m.__stderr__ = stderr;
  m.__stdin__ = stdin;
  m.modules = sysModules;
  m.path = [];
  m.meta_path = [];
  // (CPython 3.14's sys.flags: a struct sequence of its 18 fields, plus gil, thread_inherit_context and
  // context_aware_warnings beyond them, with the values of a script run with no options; locale and io read
  // utf8_mode and warn_default_encoding.  set_int_max_str_digits installs a new one, as CPython 3.14.8's does:
  // the old object keeps its values, so a hash taken of it stays right)
  const newFlags: () => any = () =>
    Ty.structseq(
      "sys.flags",
      ["debug", "inspect", "interactive", "optimize", "dont_write_bytecode", "no_user_site", "no_site", "ignore_environment", "verbose", "bytes_warning", "quiet", "hash_randomization", "isolated", "dev_mode", "utf8_mode", "warn_default_encoding", "safe_path", "int_max_str_digits"],
      [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, false, 0, 0, false, intDigits.max],
      ["gil", "thread_inherit_context", "context_aware_warnings"],
      [1, 0, 0],
      true,
    );
  m.flags = newFlags();
  fn(m, "get_int_max_str_digits", () => intDigits.max);
  // (as CPython's: the exact integer, in C int range, checked before
  // anything is changed, CORR-606-2)
  const setDigits = (maxdigits: any) => {
    const i = O.index(maxdigits);
    const b = typeof i === "bigint" ? i : BigInt(i);
    if (b > 2147483647n || b < -2147483648n) raise(T.OverflowError, "Python int too large to convert to C int");
    const n = Number(b);
    if (n !== 0 && n < 640) raise(T.ValueError, "maxdigits must be >= 640 or 0 for unlimited");
    intDigits.max = n;
    m.flags = newFlags();
    return null;
  };
  fn(m, "set_int_max_str_digits", setDigits);
  // (lib/_pydecimal.py's conversions, which the C decimal module makes without
  // the digit limit: convert(value) with the limit lifted for that one call;
  // sys.flags is left as it is, as no limit is set)
  m._sagebrush_unlimited_digits = builtin((convert: any, value: any) => {
    const saved = intDigits.max;
    intDigits.max = 0;
    try {
      return callObj(convert, [value]);
    } finally {
      intDigits.max = saved;
    }
  }, "_sagebrush_unlimited_digits");
  m.set_int_max_str_digits.$kw = (pos: any[], names: string[], values: any[]) => {
    if (names.length !== 1 || names[0] !== "maxdigits" || pos.length !== 0)
      raise(T.TypeError, names.find((k) => k !== "maxdigits") !== undefined ? `set_int_max_str_digits() got an unexpected keyword argument '${names.find((k) => k !== "maxdigits")}'` : "set_int_max_str_digits() takes exactly one argument");
    return setDigits(values[0]);
  };
  let limit = 1000;
  fn(m, "getrecursionlimit", () => limit);
  fn(m, "setrecursionlimit", (n: any) => ((limit = Number(n)), null));
  fn(m, "exit", (code: any = undefined) => {
    // (as CPython's PyErr_SetObject(SystemExit, code), by code's own type and not a __class__ it claims: a SystemExit
    // instance, or a subclass's, is raised as it is; None is no argument; a tuple, or a tuple subclass's instance, is
    // itself the exception's args; anything else, another exception too, is its one argument. Raised as `raise`
    // raises: its context the exception being handled, its traceback from here)
    const mro = code === undefined || code === null ? [] : typeOf(code).$mro;
    if (mro.includes(T.SystemExit)) throw raiseExc(code);
    const e = code === undefined || code === null || mro.includes(T.tuple) ? T.SystemExit() : T.SystemExit(code);
    if (mro.includes(T.tuple)) {
      // (set, not spread into a call: a long tuple is past the JavaScript engine's argument limit)
      e.args = code;
      e.$code = code.length === 0 ? null : code.length === 1 ? code[0] : code;
    }
    throw raiseExc(e);
  });
  // (sys._getframe and _getframemodulename: index.ts)
  Object.assign(m, sysExtras);
  fn(m, "intern", (s: string) => s);
  // (CPython 3.14's: a class's __dict__ and __weakref__ descriptors taken out of its dict, as dataclasses' slots=True
  // does before it makes the class again with __slots__)
  fn(m, "_clear_type_descriptors", (t: any) => {
    if (!isType(t)) raise(T.TypeError, `_clear_type_descriptors() argument must be type, not ${typeName(t)}`);
    // (a builtin type, object's among them, as CPython's: immutable)
    if ((t as any).$heap !== true) raise(T.TypeError, "argument is immutable");
    classDelete(t, "__dict__");
    classDelete(t, "__weakref__");
    // (and the __dict__ descriptor the class's __dict__ view shows for the first class giving a __dict__: types.ts)
    (t as any).$dictDescrCleared = true;
    bumpVersion(t);
    return null;
  });
  fn(m, "audit", (..._a: any[]) => null);
  fn(m, "addaudithook", (_f: any) => null);
  fn(m, "getsizeof", (_x: any) => 64);
  // (the exception being handled, innermost; None outside any)
  const handled = currentExc;
  fn(m, "exception", () => handled());
  fn(m, "exc_info", () => {
    const e = handled();
    return e === null ? tuple([null, null, null]) : tuple([typeOf(e), e, e.__traceback__ ?? null]);
  });
  m.float_info = Ty.structseq("sys.float_info", ["max", "max_exp", "max_10_exp", "min", "min_exp", "min_10_exp", "dig", "mant_dig", "epsilon", "radix", "rounds"], [new FloatBox(1.7976931348623157e308), 1024, 308, 2.2250738585072014e-308, -1021, -307, 15, 53, 2.220446049250313e-16, 2, 1]);
});
dictSet(sysModules, "builtins", builtins);

// ------------------------------------------------------------------ time

// A function written in Python as one of CPython's C functions: the same code, called as it is, but a
// builtin_function_or_method, which binds to nothing as a class attribute (_pyjs_types.as_builtin, and time's)
// (textSig: CPython's __text_signature__ for it, which inspect.signature reads, "($module, x, /)"; none, as for a C
// function without one, makes signature() a ValueError, as CPython's)
function asBuiltin(f: any, module: any, textSig?: string): any {
  const w: any = (...a: any[]) => callObj(f, a);
  w.$kw = (pos: any[], names: string[], values: any[]) => callKw(f, pos, names, values);
  builtin(w, String(getattr(f, "__name__")));
  w.__module__ = module;
  w.__doc__ = getattr(f, "__doc__");
  // (its positional counts are the Python function's, checked as a builtin's: test/module-arity.test.ts)
  const s = f.$sig, nd = f.__defaults__ ? f.__defaults__.length : 0;
  const r = s ? checkArity(w, w.__name__, false, [s.args.length - nd, s.vararg !== null ? Infinity : s.args.length]) : w;
  if (textSig !== undefined) r.__text_signature__ = textSig;
  return r;
}

// CPython 3.14's __text_signature__ of time's functions (Modules/timemodule.c's, "$self" as its METH_NOARGS and
// METH_O functions have it); the others (asctime, ctime, gmtime, localtime, strftime, strptime) have none there
const TIME_SIGS: Record<string, string> = {
  mktime: "($self, object, /)",
  sleep: "($self, object, /)",
  tzset: "($self, /)",
  ...Object.fromEntries(["monotonic", "perf_counter", "process_time", "thread_time", "time"].flatMap((k) => [[k, "($self, /)"], [k + "_ns", "($self, /)"]])),
  clock_gettime: "($module, clk_id, /)",
  clock_gettime_ns: "($module, clk_id, /)",
};

// The time module is builtin, as CPython's: made from lib/_pytime.py's
// public names (struct_time, gmtime, localtime, mktime, strftime and the
// rest), so a script named time.py does not hide it; its functions are
// builtins, as CPython's C functions are, binding to nothing as a class
// attribute (logging's Formatter.converter = time.localtime)
newBuiltinModule("time", (m) => {
  Ty.nativeSlotsOK.depth++;
  let py: any;
  try {
    py = importModule("_pytime");
  } finally {
    Ty.nativeSlotsOK.depth--;
  }
  for (const k of Object.keys(py)) {
    if (k.startsWith("_") && k !== "__doc__" && k !== "__getattr__") continue;
    m[k] = k !== "__getattr__" && typeOf(py[k]) === T.function ? asBuiltin(py[k], "time", Object.hasOwn(TIME_SIGS, k) ? TIME_SIGS[k] : undefined) : py[k];
    // (the clocks, _time's own builtins, carry theirs too)
    if (typeOf(m[k]) === T.builtin_function_or_method && Object.hasOwn(TIME_SIGS, k)) m[k].__text_signature__ = TIME_SIGS[k];
  }
});

// The atexit module is builtin, as CPython's (Modules/atexitmodule.c): made from lib/_atexit.py, its functions
// builtins with CPython's text signatures, so a script named atexit.py hides it from no one (logging registers its
// shutdown with it); the CLI calls its _run_exitfuncs at a program's end (src/cli.ts)
const ATEXIT_SIGS: Record<string, string> = {
  register: "($module, func, /, *args, **kwargs)",
  unregister: "($module, func, /)",
  _run_exitfuncs: "($module, /)",
  _clear: "($module, /)",
  _ncallbacks: "($module, /)",
};
newBuiltinModule("atexit", (m) => {
  const py = importModule("_atexit");
  m.__doc__ = py.__doc__;
  for (const k of Object.keys(ATEXIT_SIGS)) m[k] = asBuiltin(py[k], "atexit", ATEXIT_SIGS[k]);
});

// (the clocks, and the host's zone, for lib/_pytime.py)
newBuiltinModule("_time", (m) => {
  const t0 = performance.now();
  const epochOffset = Date.now() / 1000 - t0 / 1000;
  fn(m, "perf_counter", () => performance.now() / 1000);
  fn(m, "perf_counter_ns", () => O.normBig(BigInt(Math.round(performance.now() * 1e6))));
  fn(m, "monotonic", () => performance.now() / 1000);
  fn(m, "monotonic_ns", () => O.normBig(BigInt(Math.round(performance.now() * 1e6))));
  fn(m, "time", () => epochOffset + performance.now() / 1000);
  fn(m, "time_ns", () => O.normBig(BigInt(Date.now()) * 1000000n));
  fn(m, "process_time", () => {
    const u = process.cpuUsage();
    return (u.user + u.system) / 1e6;
  });
  fn(m, "process_time_ns", () => {
    const u = process.cpuUsage();
    return O.normBig(BigInt(u.user + u.system) * 1000n);
  });
  // (the clocks' docstrings, CPython 3.14's: time shows them)
  const docs: Record<string, string> = {
    monotonic: "monotonic() -> float\n\nMonotonic clock, cannot go backward.",
    monotonic_ns: "monotonic_ns() -> int\n\nMonotonic clock, cannot go backward, as nanoseconds.",
    perf_counter: "perf_counter() -> float\n\nPerformance counter for benchmarking.",
    perf_counter_ns: "perf_counter_ns() -> int\n\nPerformance counter for benchmarking as nanoseconds.",
    process_time: "process_time() -> float\n\nProcess time for profiling: sum of the kernel and user-space CPU time.",
    process_time_ns: "process_time() -> int\n\nProcess time for profiling as nanoseconds:\nsum of the kernel and user-space CPU time.",
    time: "time() -> floating-point number\n\nReturn the current time in seconds since the Epoch.\nFractions of a second may be present if the system clock provides them.",
    time_ns: "time_ns() -> int\n\nReturn the current time in nanoseconds since the Epoch.",
  };
  for (const [k, d] of Object.entries(docs)) m[k].__doc__ = d;
  // (the host's zone, as lib/_tzrules.py resolves it: (the TZ variable as
  // given or None, TZDIR or None, whether this is Node, where glibc's files
  // are read, Intl's IANA name or None, for a browser))
  fn(m, "_zone", () => {
    const env = typeof process !== "undefined" ? process.env : undefined;
    // (SAGEBRUSH_TIME_NO_ZONE_FILES=1: as a browser, without zone files, for
    // the tests of that way under Node, whose Intl follows TZ)
    const node = typeof process !== "undefined" && !!process.versions?.node && env?.SAGEBRUSH_TIME_NO_ZONE_FILES !== "1";
    let z: unknown;
    if (!node) {
      try {
        z = Intl.DateTimeFormat().resolvedOptions().timeZone;
      } catch {
        z = undefined;
      }
    }
    const str = (v: unknown) => (typeof v === "string" ? v : null);
    return tuple([str(env?.TZ), str(env?.TZDIR), node, typeof z === "string" && z !== "" ? z : null]);
  });
  // (the most a zone file read may ask for: _tzrules.MAX_FILE + 1, the most
  // any caller needs. _read and _tzfile are importable, so a limit is an
  // int in 0..ZONE_READ_MAX, checked before anything is opened or allocated:
  // the hardening review's HARD-ZI-1)
  const ZONE_READ_MAX = (1 << 20) + 1;
  const zoneReadLimit = (fname: string, limit: any, most: number = ZONE_READ_MAX): number => {
    if (!O.isPyInt(limit) || typeof limit === "boolean") raise(T.TypeError, `_time.${fname}: the limit must be an int, not ${typeName(limit)}`);
    const n = typeof limit === "bigint" ? limit : BigInt(limit);
    if (n < 0n || n > BigInt(most)) raise(T.ValueError, `_time.${fname}: the limit must be in 0..${most}, not ${n}`);
    return Number(n);
  };
  // (zoneinfo's available_timezones walks TZPATH, which a user may set: one
  // directory's names, at most limit of them, read one by one, so that a
  // directory of millions of names is never listed whole. limit is an int
  // in 0..ZONE_DIR_MAX (zoneinfo/_tzpath.py's bound + 1), checked first;
  // os.listdir's OSError for what cannot be listed)
  const ZONE_DIR_MAX = (1 << 16) + 1;
  // (and at most chars characters of names in all: past them, None, before
  // the name that would cross them is kept (the hardening review's HARD-TZB-1: names
  // near NAME_MAX each). chars is an int in 0..ZONE_DIR_CHARS_MAX, zoneinfo/
  // _tzpath.py's bound)
  const ZONE_DIR_CHARS_MAX = 1 << 21;
  fn(m, "_zonedir", (path: any, limit: any, chars: any) => {
    const fs = require("fs");
    const max = zoneReadLimit("_zonedir", limit, ZONE_DIR_MAX);
    const maxChars = zoneReadLimit("_zonedir", chars, ZONE_DIR_CHARS_MAX);
    const name = String(path);
    let dir: any;
    try {
      dir = fs.opendirSync(at(name));
      const out: string[] = [];
      let used = 0;
      while (out.length < max) {
        const e = dir.readSync();
        if (e === null) break;
        used += e.name.length;
        if (used > maxChars) return null;
        out.push(e.name);
      }
      return out;
    } catch (e: any) {
      if (e?.$cls !== undefined) throw e;
      if (e?.name === "NotCapable" || e?.name === "PermissionDenied" || e?.code === "ERR_ACCESS_DENIED") throw markRaised(callObj(T.PermissionError, [13, String(e.message).split("\n")[0], path]));
      const cls = e?.code === "ENOENT" ? T.FileNotFoundError : e?.code === "EACCES" || e?.code === "EPERM" ? T.PermissionError : e?.code === "ENOTDIR" ? T.NotADirectoryError ?? T.OSError : T.OSError;
      throw markRaised(callObj(cls, [errnoOf(e), String(e?.message ?? e), path]));
    } finally {
      if (dir !== undefined) {
        try {
          dir.closeSync();
        } catch {}
      }
    }
  });
  // (a zone file's bytes, at most limit of them, as glibc reads one: None
  // where it cannot be read (missing, not permitted, a directory: glibc then
  // reads the TZ value as a rule), PermissionError where a sandbox refuses
  // the read outright, OSError for anything else)
  fn(m, "_read", (path: any, limit: any) => {
    const fs = require("fs");
    const max = zoneReadLimit("_read", limit);
    const p = at(String(path));
    let fd: number | undefined;
    try {
      // (never blocking: a FIFO or another special file named by TZ or TZDIR
      // would hang a plain open or read. A symbolic link is followed, as
      // glibc follows it, and its target checked: a directory is as glibc
      // reads one (None); anything but a regular file is refused)
      fd = fs.openSync(p, fs.constants.O_RDONLY | fs.constants.O_NONBLOCK);
      const st = fs.fstatSync(fd);
      if (st.isDirectory()) return null;
      if (!st.isFile()) throw markRaised(callObj(T.OSError, [0, "not a regular file", String(path)]));
      const buf = new Uint8Array(max);
      let n = 0;
      while (n < max) {
        const k = fs.readSync(fd, buf, n, max - n, null);
        if (k === 0) break;
        n += k;
      }
      return new PyBytes(buf.slice(0, n));
    } catch (e: any) {
      if (e?.$cls !== undefined) throw e;
      if (e?.name === "NotCapable" || e?.name === "PermissionDenied" || e?.code === "ERR_ACCESS_DENIED") throw markRaised(callObj(T.PermissionError, [13, String(e.message).split("\n")[0], String(path)]));
      if (["ENOENT", "ENOTDIR", "EISDIR", "EACCES", "EPERM", "ELOOP", "ENAMETOOLONG"].includes(e?.code)) return null;
      throw markRaised(callObj(T.OSError, [errnoOf(e), String(e?.message ?? e), String(path)]));
    } finally {
      if (fd !== undefined) fs.closeSync(fd);
    }
  });
  // (zoneinfo's io.open(path, "rb") of a zone file on TZPATH, as bytes: at
  // most limit of them, never blocking (a FIFO), a symbolic link followed;
  // open()'s errors, CPython's words: FileNotFoundError, PermissionError,
  // IsADirectoryError for a directory, ...; NotImplementedError for a file
  // that is not a regular one, which CPython would block on or read without
  // end)
  fn(m, "_tzfile", (path: any, limit: any) => {
    const fs = require("fs");
    const max = zoneReadLimit("_tzfile", limit);
    const name = String(path);
    // (errno, strerror and the OSError subclass CPython's OSError makes of
    // that errno, named here: Sagebrush's OSError(errno, ...) stays OSError)
    const STRERROR: Record<string, [number, string, any]> = {
      ENOENT: [2, "No such file or directory", T.FileNotFoundError],
      EACCES: [13, "Permission denied", T.PermissionError],
      EPERM: [1, "Operation not permitted", T.PermissionError],
      EISDIR: [21, "Is a directory", T.IsADirectoryError],
      ENOTDIR: [20, "Not a directory", T.NotADirectoryError ?? T.OSError],
      ELOOP: [40, "Too many levels of symbolic links", T.OSError],
      ENAMETOOLONG: [36, "File name too long", T.OSError],
      EMFILE: [24, "Too many open files", T.OSError],
      EIO: [5, "Input/output error", T.OSError],
    };
    let fd: number | undefined;
    try {
      fd = fs.openSync(at(name), fs.constants.O_RDONLY | fs.constants.O_NONBLOCK);
      const st = fs.fstatSync(fd);
      if (st.isDirectory()) throw markRaised(callObj(T.IsADirectoryError, [21, "Is a directory", path]));
      if (!st.isFile()) throw markRaised(callObj(T.NotImplementedError, [`zoneinfo: ${JSON.stringify(name)} is not a regular file, which Sagebrush does not read as a zone file`]));
      const buf = new Uint8Array(max);
      let n = 0;
      while (n < max) {
        const k = fs.readSync(fd, buf, n, max - n, null);
        if (k === 0) break;
        n += k;
      }
      return new PyBytes(buf.slice(0, n));
    } catch (e: any) {
      if (e?.$cls !== undefined) throw e;
      if (e?.name === "NotCapable" || e?.name === "PermissionDenied" || e?.code === "ERR_ACCESS_DENIED") throw markRaised(callObj(T.PermissionError, [13, String(e.message).split("\n")[0], path]));
      const known = STRERROR[e?.code];
      // (OSError(errno, strerror, filename) is the subclass the errno names)
      if (known) throw markRaised(callObj(known[2], [known[0], known[1], path]));
      throw markRaised(callObj(T.OSError, [errnoOf(e), String(e?.message ?? e), path]));
    } finally {
      if (fd !== undefined) fs.closeSync(fd);
    }
  });
  // (the pinned zone data's zone names, as tzdata's zones file lists them:
  // web/lib-lazy.ts's __SAGEBRUSH_TZDATA_ZONES__ in a browser, the files under
  // SAGEBRUSH_TIME_PINNED_DIR in the tests of that way under Node)
  fn(m, "_pinned_zones", () => {
    const hook = (globalThis as any).__SAGEBRUSH_TZDATA_ZONES__;
    // (a host test hook, read with raw fs: never while confined, `notebook run --confine`, whose program may use no
    //  folder but its own)
    const dir = typeof process !== "undefined" && !isConfined() ? process.env?.SAGEBRUSH_TIME_PINNED_DIR : undefined;
    try {
      if (typeof hook === "function") return tuple((hook() as string[]).map((z) => z));
      if (typeof dir === "string") {
        const fs = require("fs");
        const out: string[] = [];
        const walk = (rel: string) => {
          for (const f of fs.readdirSync(rel ? dir + "/" + rel : dir).sort()) {
            const r = rel ? rel + "/" + f : f;
            // (a symbolic link is not followed: no cycle; a test hook's)
            const st = fs.lstatSync(dir + "/" + r);
            if (st.isDirectory()) walk(r);
            else if (st.isFile()) out.push(r);
          }
        };
        walk("");
        return tuple(out);
      }
    } catch (e: any) {
      throw markRaised(callObj(T.OSError, [0, String(e?.message ?? e)]));
    }
    throw markRaised(callObj(T.OSError, [0, "there is no pinned zone data here"]));
  });
  // (in a browser, which has no zone files: the pinned zone data's file for
  // a zone (web/lib-lazy.ts's __SAGEBRUSH_TZDATA__, each file checked against
  // its SHA-256), or None where the pinned data has no such zone; OSError
  // where it cannot be had. Under Node as a browser, for the tests of that
  // way: SAGEBRUSH_TIME_PINNED_DIR's file, a tzdata/zoneinfo directory)
  fn(m, "_pinned", (zone: any) => {
    const name = String(zone);
    const hook = (globalThis as any).__SAGEBRUSH_TZDATA__;
    // (a host test hook, read with raw fs: never while confined, `notebook run --confine`, whose program may use no
    //  folder but its own)
    const dir = typeof process !== "undefined" && !isConfined() ? process.env?.SAGEBRUSH_TIME_PINNED_DIR : undefined;
    try {
      if (typeof hook === "function") {
        const b = hook(name);
        return b === null ? null : new PyBytes(new Uint8Array(b));
      }
      if (typeof dir === "string" && /^[A-Za-z0-9_+-]+(\/[A-Za-z0-9_+-]+)*$/.test(name)) {
        const fs = require("fs");
        try {
          return new PyBytes(new Uint8Array(fs.readFileSync(dir + "/" + name)));
        } catch (e: any) {
          if (e?.code === "ENOENT") return null;
          throw e;
        }
      }
    } catch (e: any) {
      throw markRaised(callObj(T.OSError, [0, String(e?.message ?? e)]));
    }
    throw markRaised(callObj(T.OSError, [0, "there is no pinned zone data here"]));
  });
  // (the host zone's UTC offset at a UTC second, from JS's Date (ICU's
  // tzdata): (year, month, day, hour, minute, second, utcoffset), the offset
  // in whole seconds from the fields themselves, as Date's own offset is in
  // minutes; None outside the instants a Date holds)
  fn(m, "_local", (s: any) => {
    const n = Number(s);
    if (!Number.isSafeInteger(n) || Math.abs(n) > 8.64e12) return null;
    const d = new Date(n * 1000);
    const f = [d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds()];
    const u = new Date(0);
    u.setUTCFullYear(f[0], f[1], f[2]);
    u.setUTCHours(f[3], f[4], f[5], 0);
    return tuple([f[0], f[1] + 1, f[2], f[3], f[4], f[5], Math.round((u.getTime() - n * 1000) / 1000)]);
  });
  // (time.sleep checks its argument as CPython's does; this, which anyone
  // can import, still waits only a finite time a PyTime_t can hold)
  fn(m, "sleep", (s: any) => {
    const v = O.fv(s);
    if (v === undefined) raise(T.TypeError, `'${typeName(s)}' object cannot be interpreted as an integer or float`);
    if (!(Math.abs(v) <= 9223372036)) raise(T.OverflowError, "timestamp out of range for C PyTime_t");
    if (v < 0) raise(T.ValueError, "sleep length must be non-negative");
    // (waiting on the interrupt flag, when it is shared memory: Ctrl-C, which
    // sets it and notifies, ends the sleep with KeyboardInterrupt at once, as
    // in CPython)
    if (v > 0) {
      const flag = INTR.buffer instanceof SharedArrayBuffer ? INTR : new Int32Array(new SharedArrayBuffer(8));
      for (const end = Date.now() + v * 1000; ; ) {
        O.pollInterrupt();
        const left = end - Date.now();
        if (left <= 0) break;
        // (on the word's present value: another bit set, a frame request or
        // a persistent armed allowance, must not turn the wait into a spin;
        // a producer's notify wakes it, and only bit 0 ends it)
        Atomics.wait(flag, 0, Atomics.load(flag, 0) & ~1, left);
      }
    }
    return null;
  });
});

// ------------------------------------------------------------------ math

// Installed by engine.ts, which itself imports this module: the engine's gcd,
// or null where Euclid is to do it.
export const mathHooks: { gcd?: (a: bigint, b: bigint) => bigint | null } = {};
// Warm Node 24.21 / wasm, median of five batches over 32 seeded random pairs
// per size, including hex and JSON: Euclid and the engine tie from 256 to 288
// bits (18/17 us at 288); take the clear win at 320 (20/13 us), requiring
// both operands to be at least that wide.
// (After one remainder, and more while they differ much in length: most
// large gcds are settled there, and the engine's time and memory follow
// the longer operand.)
// (An engine not loaded yet is worth loading only later: engine.ts.)
const GCD_MIN = 1n << 319n;
// (below this, no difference in length is worth measuring)
const GCD_NEAR = 1n << 1024n;

newBuiltinModule("math", (m) => {
  // (PyFloat_AsDouble, Ty.asDouble: an int subclass's __float__ too)
  const F = (x: any): number => {
    const v = Ty.asDouble(x);
    return v === undefined ? raise(T.TypeError, `must be real number, not ${typeName(x)}`) : v;
  };
  const domain = () => raise(T.ValueError, "math domain error");
  const range = () => raise(T.OverflowError, "math range error");
  // CPython 3.14's math_1: a NaN from a non-NaN, or (unless the function can
  // overflow) an infinity from a finite input, is a domain error, in the
  // function's own words when it has them (msg, with the input's repr)
  const OVERFLOWS = new Set(["exp", "exp2", "expm1", "sinh", "cosh"]);
  // (a NaN argument quieted with its sign and payload, glibc's x + x under CPython; here, not in the shared
  // kernels, whose NumPy callers keep NumPy's NaN rules)
  const QUIET_NAN = new Set(["acos", "asin", "atan", "acosh", "asinh", "atanh", "log1p"]);
  // (x converted once, as CPython's PyFloat_AsDouble, keeping the bits it gives: a float's own, a __float__ result's
  // as returned, a signaling NaN unchanged; nan() makes a new float of those bits at each call, as frexp and modf
  // return x's NaN, each result its own object)
  const once = (x: any) => {
    const xb = Ty.asDoubleBits(x) ?? raise(T.TypeError, `must be real number, not ${typeName(x)}`);
    return { v: O.fv(xb)! as number, nan: () => O.floatFromBits(O.floatBits(xb, O.fv(xb)!)) };
  };
  const unary = (name: string, f: (x: number) => number, ok: (x: number) => boolean = () => true, msg: string | null = null) => {
    mathKernels.set(name + "/1", f);
    fn(m, name, (x: any) => {
      const v = F(x);
      if (v !== v && QUIET_NAN.has(name)) return O.mkfloat(v + v);
      const bad = () => (msg === null ? domain() : raise(T.ValueError, msg.replace("%s", floatRepr(v))));
      if (!ok(v)) bad();
      const r = f(v);
      if (r !== r && v === v) bad();
      if (!Number.isFinite(r) && Number.isFinite(v)) {
        if (OVERFLOWS.has(name)) range();
        bad();
      }
      return O.mkfloat(r);
    });
  };
  const finite = (x: number, y: number) => x - x === 0 && y - y === 0;
  const K = (name: string, f: (...xs: number[]) => number) => mathKernels.set(name, f);
  K("log2/1", (x) => (x > 0 ? CR.log2(x) : NaN));
  K("log10/1", (x) => (x > 0 ? FD.log10(x) : NaN));
  K("degrees/1", (x) => x * (180 / Math.PI));
  K("radians/1", (x) => x * (Math.PI / 180));
  K("log/1", (x) => (x > 0 ? glibcLog(x) : NaN));
  K("log/2", (x, base) => (x > 0 && base > 0 ? glibcLog(x) / glibcLog(base) : NaN));
  K("pow/2", (x, y) => (finite(x, y) ? glibcPow(x, y) : NaN));
  K("atan2/2", (y, x) => (finite(x, y) ? CR.atan2(y, x) : NaN));
  K("hypot/2", (x, y) => (finite(x, y) ? CR.hypotN([x, y]) : NaN));
  K("fmod/2", (x, y) => (finite(x, y) ? x % y : NaN));
  K("copysign/2", (x, y) => (y !== y ? NaN : y < 0 || Object.is(y, -0) ? -Math.abs(x) : Math.abs(x)));
  K("gamma/1", (x) => (x > 0 ? PG.tgamma(x) : NaN));
  K("lgamma/1", (x) => (x > 0 ? PG.lgamma(x) : NaN));
  m.pi = Math.PI;
  m.e = Math.E;
  m.tau = 2 * Math.PI;
  m.inf = new FloatBox(Infinity);
  m.nan = NaN;
  unary("sqrt", Math.sqrt, (x) => x >= 0 || x !== x, "expected a nonnegative input, got %s");
  unary("exp", glibcExp);
  unary("expm1", FD.expm1);
  unary("sin", CR.sin, (x) => Number.isFinite(x) || x !== x, "expected a finite input, got %s");
  unary("cos", CR.cos, (x) => Number.isFinite(x) || x !== x, "expected a finite input, got %s");
  unary("tan", CR.tan, (x) => Number.isFinite(x) || x !== x, "expected a finite input, got %s");
  unary("asin", CR.asin, (x) => (x >= -1 && x <= 1) || x !== x, "expected a number in range from -1 up to 1, got %s");
  unary("acos", CR.acos, (x) => (x >= -1 && x <= 1) || x !== x, "expected a number in range from -1 up to 1, got %s");
  unary("atan", CR.atan);
  unary("sinh", FD.sinh);
  unary("cosh", FD.cosh);
  unary("tanh", FD.tanh);
  unary("asinh", CR.asinh);
  unary("acosh", CR.acosh, (x) => x >= 1 || x !== x, "expected argument value not less than 1, got %s");
  unary("atanh", CR.atanh, (x) => (x > -1 && x < 1) || x !== x, "expected a number between -1 and 1, got %s");
  unary("fabs", Math.abs);
  unary("log1p", glibcLog1p, (x) => x > -1 || x !== x, "expected argument value > -1, got %s");
  // (x times CPython's constants, so no intermediate overflows, CORR-447-4;
  // an infinite result is CPython's too)
  const radToDeg = 180 / Math.PI, degToRad = Math.PI / 180;
  fn(m, "degrees", (x: any) => O.mkfloat(F(x) * radToDeg));
  fn(m, "radians", (x: any) => O.mkfloat(F(x) * degToRad));
  unary("cbrt", FD.cbrt);
  // CPython's loghelper: an int (huge ones too) by its own path, refused
  // without its value; anything else as a float, refused with it
  const logOf = (v: any, f: (x: number) => number, ln2: number): number => {
    // (an int subclass too, as CPython's: its int value, not its __float__,
    // CORR-CA8-1)
    if (typeof v === "bigint" || typeof v === "boolean" || (typeof v === "number" && Number.isInteger(v)) || O.isPyInt(v) || (v instanceof PrimBox && typeOf(v).$mro.includes(T.int))) {
      const b = BigInt(typeof v === "boolean" ? +v : v instanceof PrimBox ? unbox(v) : O.index(v));
      if (b <= 0n) raise(T.ValueError, "expected a positive input");
      const d = Number(b);
      if (d !== Infinity) return f(d);
      // as CPython: frexp (mantissa rounded to 53 bits) for ints beyond
      // float range, of any size, as CPython has no bound (it was 2^27 bits,
      // HARD-315-1, before the bit length was found with small copies)
      const s = O.bitLengthSmallCopies(b); // (not b.toString(2): HARD-909-1)
      let top = b >> BigInt(s - 64);
      // the sticky bit, for correct rounding: it matters only when the 11
      // bits below the 53 kept are exactly half, so only then is the rest
      // of b examined, a copy of it, admitted against the heap
      if ((top & 0x7ffn) === 0x400n) {
        const bytes = (s - 64) / 8;
        if (bytes > heapLimit() / 2)
          raise(T.MemoryError, `math.log of an int of ${s} bits needs a copy of it (about ${Math.ceil(bytes / 2 ** 20)} MiB) to round correctly, more than half this session's heap`);
        if (BigInt.asUintN(s - 64, b) !== 0n) top |= 1n;
      }
      let x = Number(top) / 18446744073709551616, e = s;
      if (x === 1) {
        x = 0.5;
        e += 1;
      }
      return f(x) + e * ln2;
    }
    const x = F(v);
    // (a NaN: returned as given, a signaling one too, as CPython's m_log and m_log10)
    if (x !== x) return x;
    if (x <= 0) raise(T.ValueError, `expected a positive input, got ${floatRepr(x)}`);
    return f(x);
  };
  fn(m, "log", (x: any, base: any = undefined) => {
    const num = logOf(x, glibcLog, Math.LN2);
    if (base === undefined) return O.mkfloat(num);
    const den = logOf(base, glibcLog, Math.LN2);
    // (a base of 1: float division by zero, CORR-447-2)
    if (den === 0) raise(T.ZeroDivisionError, "division by zero");
    return O.mkfloat(num / den);
  });
  fn(m, "log2", (x: any) => O.mkfloat(logOf(x, CR.log2, 1)));
  fn(m, "log10", (x: any) => O.mkfloat(logOf(x, FD.log10, Math.log10(2))));
  fn(m, "pow", (x: any, y: any) => {
    const a = F(x), b = F(y);
    // (a NaN as CPython's math.pow: x's when y is not 0, y's when x is not 1, unchanged)
    if (a !== a) return O.mkfloat(b === 0 ? 1 : a);
    if (b !== b) return O.mkfloat(a === 1 ? 1 : b);
    // (errors only for finite arguments, as CPython's: 0 to a negative finite power is a pole,
    // pow(0, -inf) is inf (CORR-447-5), pow(-inf, 0.5) inf)
    if (Number.isFinite(a) && Number.isFinite(b)) {
      if (a === 0 && b < 0) domain();
      if (a < 0 && !Number.isInteger(b)) domain();
    }
    const r = glibcPow(a, b);
    if (!Number.isFinite(r) && Number.isFinite(a) && Number.isFinite(b)) range();
    return O.mkfloat(r);
  });
  fn(m, "atan2", (y: any, x: any) => {
    const a = F(y), b = F(x);
    // (a NaN operand, as glibc's y + x under CPython: x's NaN when both are, quieted; chosen here, since the order a
    // JavaScript engine adds two NaNs in is its own, and not in CR.atan2, which NumPy's arctan2 shares)
    if (a !== a || b !== b) return O.mkfloat(b !== b ? b + 0 : a + 0);
    return O.mkfloat(CR.atan2(a, b));
  });
  // (also as an array of its arguments, for hypot(*xs) of any length:
  // BIG_CALL; the call's own temporary array, converted in place with Stop
  // polled, no second array, HARD-592-1)
  const hypotN = (xs: any[]) => {
    for (let i = 0; i < xs.length; i++) {
      if ((i & 1023) === 1023) O.pollInterrupt();
      xs[i] = F(xs[i]);
    }
    return O.mkfloat(CR.hypotN(xs));
  };
  fn(m, "hypot", positionalArray((...xs: any[]) => hypotN(xs), hypotN));
  fn(m, "copysign", (x: any, y: any) => {
    // (through the bits: y's sign bit, a NaN's too, on x's magnitude)
    const B = (v: any) => Ty.asDoubleBits(v) ?? raise(T.TypeError, `must be real number, not ${typeName(v)}`);
    const xb = B(x), yb = B(y);
    const mag = O.floatBits(xb, O.fv(xb)!) & 0x7fffffffffffffffn;
    const sign = O.floatBits(yb, O.fv(yb)!) & 0x8000000000000000n;
    return O.floatFromBits(mag | sign);
  });
  // (CPython's math_fmod_impl: JS's % is C's fmod; a nan from operands
  // that are not is outside the domain)
  fn(m, "fmod", (x: any, y: any) => {
    const a = F(x), b = F(y);
    // (a NaN operand: x's when both are, quieted, as glibc's fmod under CPython)
    if (a !== a || b !== b) return O.mkfloat(a !== a ? a + 0 : b + 0);
    const r = a % b;
    if (Number.isNaN(r) && !Number.isNaN(a) && !Number.isNaN(b)) domain();
    return O.mkfloat(r);
  });
  const toInt = (v: number) => {
    if (v !== v) raise(T.ValueError, "cannot convert float NaN to integer");
    if (!Number.isFinite(v)) raise(T.OverflowError, "cannot convert float infinity to integer");
    return Number.isSafeInteger(v) ? v + 0 : O.normBig(BigInt(v));
  };
  const intOr = (name: string, f: (v: number) => number) => (x: any) => {
    if (O.isPyInt(x)) return typeof x === "boolean" ? +x : x;
    const d = Ty.lookupDunder(x, name);
    if (d !== undefined) return d(x);
    if (x instanceof PrimBox && typeOf(x).$mro.includes(T.int)) return unbox(x); // (an int subclass's value, not its __float__)
    return toInt(f(F(x)));
  };
  fn(m, "floor", intOr("__floor__", Math.floor));
  fn(m, "ceil", intOr("__ceil__", Math.ceil));
  fn(m, "trunc", intOr("__trunc__", Math.trunc));
  fn(m, "isfinite", (x: any) => Number.isFinite(F(x)));
  fn(m, "isinf", (x: any) => Math.abs(F(x)) === Infinity);
  // (x converted once: a __float__ with side effects is called once, as CPython's PyFloat_AsDouble)
  fn(m, "isnan", (x: any) => {
    const v = F(x);
    return v !== v;
  });
  // (CPython's math_isclose_impl: rel_tol and abs_tol keyword-only)
  const isclose = (a: any, b: any, relTol = 1e-9, absTol = 0.0) => {
    if (relTol < 0.0 || absTol < 0.0) raise(T.ValueError, "tolerances must be non-negative");
    if (a === b) return true;
    if (a === Infinity || a === -Infinity || b === Infinity || b === -Infinity) return false;
    const diff = Math.abs(b - a);
    return diff <= Math.abs(relTol * b) || diff <= Math.abs(relTol * a) || diff <= absTol;
  };
  fn(m, "isclose", (a: any, b: any) => isclose(F(a), F(b)));
  // (keywords bound by CPython's signature, isclose(a, b, *, rel_tol, abs_tol):
  // a= and b= too, a duplicate or an unknown name refused)
  m.isclose.$kw = (pos: any[], names: string[], values: any[]) => {
    const [a, b, rel, abs] = bindArgs("isclose", sig(["a", "b"], { kwonly: ["rel_tol", "abs_tol"] }), pos, names, values);
    if (a === undefined) raise(T.TypeError, "isclose() missing required argument 'a' (pos 1)");
    if (b === undefined) raise(T.TypeError, "isclose() missing required argument 'b' (pos 2)");
    return isclose(F(a), F(b), rel === undefined ? 1e-9 : F(rel), abs === undefined ? 0.0 : F(abs));
  };
  // (CPython's math_modf_impl: the parts keep x's sign, an infinity's
  // fractional part is a signed zero)
  fn(m, "modf", (x: any) => {
    const { v, nan } = once(x);
    if (v !== v) return tuple([nan(), nan()]);
    if (v === Infinity || v === -Infinity) return tuple([O.mkfloat(Math.sign(v) * 0), O.mkfloat(v)]);
    const i = Math.trunc(v);
    const f = v - i;
    return tuple([O.mkfloat(f === 0 ? (v < 0 || Object.is(v, -0) ? -0 : 0) : f), O.mkfloat(i)]);
  });
  // (CPython's m_remainder: the IEEE 754 remainder, x - n*y with n the
  // integer nearest x/y, ties to even; exact)
  fn(m, "remainder", (a: any, b: any) => {
    const x = F(a), y = F(b);
    if (Number.isFinite(x) && Number.isFinite(y)) {
      if (y === 0) raise(T.ValueError, "math domain error");
      const ax = Math.abs(x), ay = Math.abs(y);
      const md = ax % ay;
      const c = ay - md;
      let r: number;
      if (md < c) r = md;
      else if (md > c) r = -c;
      else r = md - 2.0 * ((0.5 * (ax - md)) % ay);
      return O.mkfloat((x < 0 || Object.is(x, -0) ? -1 : 1) * r);
    }
    if (Number.isNaN(x)) return O.mkfloat(x);
    if (Number.isNaN(y)) return O.mkfloat(y);
    if (x === Infinity || x === -Infinity) raise(T.ValueError, "math domain error");
    return O.mkfloat(x);
  });
  fn(m, "frexp", (x: any) => {
    let { v, nan } = once(x);
    if (v !== v) return tuple([nan(), 0]);
    if (v === 0 || !Number.isFinite(v)) return tuple([O.mkfloat(v), 0]);
    let e = 0;
    while (Math.abs(v) >= 1) { v /= 2; e++; }
    while (Math.abs(v) < 0.5) { v *= 2; e--; }
    return tuple([O.mkfloat(v), e]);
  });
  // x * 2**i rounded once, as CPython's (C's ldexp): a subnormal result is
  // rounded half to even, an overflow is OverflowError
  fn(m, "ldexp", (x: any, i: any) => {
    const v = F(x);
    if (i instanceof PrimBox && O.isPyInt(i.$v) && lookupType(typeOf(i), "_pyjs_numpy_scalar") !== true) i = i.$v; // (an instance of a subclass of int, not one of NumPy's)
    if (!O.isPyInt(i) && typeof i !== "boolean") raise(T.TypeError, "Expected an int as second argument to ldexp.");
    if (v === 0 || !Number.isFinite(v)) return O.mkfloat(v);
    const big = BigInt(typeof i === "boolean" ? +i : i);
    // |v| = m * 2**ev with 0.5 <= m < 1
    let ev = Math.floor(Math.log2(Math.abs(v))) + 1;
    let mant = v / Math.pow(2, ev);
    if (!(Math.abs(mant) >= 0.5 && Math.abs(mant) < 1)) {
      // (log2's rounding, and subnormal inputs: exact halving and doubling)
      mant = v; ev = 0;
      while (Math.abs(mant) >= 1) { mant /= 2; ev++; }
      while (Math.abs(mant) < 0.5) { mant *= 2; ev--; }
    }
    const total = big + BigInt(ev);
    if (total > 1024n) raise(T.OverflowError, "math range error");
    let r: number;
    if (total >= -1021n) {
      const t = Number(total);
      // (2**1024 is not a double: m * 2 first)
      r = t === 1024 ? mant * 2 * Math.pow(2, 1023) : mant * Math.pow(2, t);
    } else if (total < -1074n - 54n) {
      r = mant < 0 ? -0 : 0;
    } else {
      // exactly into the normal range, then one rounding to the subnormal
      r = mant * Math.pow(2, Number(total) + 1074) * Math.pow(2, -1074);
    }
    if (!Number.isFinite(r)) raise(T.OverflowError, "math range error");
    return O.mkfloat(r);
  });
  const bigOf = (x: any): bigint => {
    // as CPython: anything with __index__ (int subclasses included)
    if (!O.isPyInt(x)) x = O.index(x);
    return BigInt(typeof x === "boolean" ? +x : x);
  };
  // ---- products of many integers, as CPython's math_factorial,
  // perm_comb and math_prod (Modules/mathmodule.c, ported: NOTICE.md):
  // balanced, so its multiplications are of like sizes, not one big
  // integer times a small one n times (factorial(100000) took 4 s)
  const LLONG_MAX = 9223372036854775807n;
  // (V8's largest BigInt has 2**30 bits: a result known to be past it is a
  // MemoryError before anything is computed, from a lower bound on its
  // size, so a value that fits is never refused; one found past it on the
  // way, V8's RangeError, a MemoryError too)
  const MAX_BITS = 2 ** 30;
  const tooBig = (bitsAtLeast: number) => {
    if (bitsAtLeast > MAX_BITS) raise(T.MemoryError);
  };
  const bigMul = (a: bigint, b: bigint): bigint => {
    // (Stop is seen between multiplications)
    O.pollInterrupt();
    try {
      return a * b;
    } catch (e) {
      if (e instanceof RangeError) raise(T.MemoryError);
      throw e;
    }
  };
  // (n below 2**32 here: factorial's n is below 2**26 by then)
  const bitLength = (n: number) => (n <= 0 ? 0 : 32 - Math.clz32(n));
  // (start * (start + 2) * ... * (stop - 2), odd start < stop, each below
  // 2**max_bits: CPython's factorial_partial_product; a product that fits
  // 64 bits multiplied at once, else the two halves; the depth is that of
  // halving, at most 64)
  const partialProduct = (start: number, stop: number, maxBits: number): bigint => {
    const numOperands = Math.floor((stop - start) / 2);
    if (numOperands <= 64 && numOperands * maxBits <= 64) {
      let total = BigInt(start);
      for (let j = start + 2; j < stop; j += 2) total *= BigInt(j);
      return total;
    }
    const midpoint = (start + numOperands) | 1;
    const left = partialProduct(start, midpoint, bitLength(midpoint - 2));
    const right = partialProduct(midpoint, stop, maxBits);
    return bigMul(left, right);
  };
  // (n!'s odd part, CPython's factorial_odd_part: the product over i of
  // the odd numbers in (n >> (i+1), n >> i], each to the power i + 1, as
  // the running products inner and outer)
  const factorialOddPart = (n: number): bigint => {
    let inner = 1n, outer = 1n;
    let upper = 3;
    for (let i = bitLength(n) - 2; i >= 0; i--) {
      const v = Math.floor(n / 2 ** i);
      if (v <= 2) continue;
      const lower = upper;
      upper = (v + 1) | 1;
      inner = bigMul(inner, partialProduct(lower, upper, bitLength(upper - 2)));
      outer = bigMul(outer, inner);
    }
    return outer;
  };
  const SMALL_FACTORIALS: number[] = [1];
  for (let i = 1; i <= 18; i++) SMALL_FACTORIALS.push(SMALL_FACTORIALS[i - 1] * i);
  const factorial = (x: any): any => {
    const n = bigOf(x);
    if (n > LLONG_MAX) raise(T.OverflowError, `factorial() argument should not exceed ${LLONG_MAX}`);
    if (n < 0n) raise(T.ValueError, "factorial() not defined for negative values");
    if (n < BigInt(SMALL_FACTORIALS.length)) return SMALL_FACTORIALS[Number(n)];
    // (n! > (n/e)**n)
    const k = Number(n);
    tooBig(k * Math.log2(k / Math.E));
    let pop = 0;
    for (let v = k; v > 0; v = Math.floor(v / 2)) pop += v % 2;
    // (n! is its odd part times 2**(n - popcount(n)))
    try {
      return O.normBig(factorialOddPart(k) << BigInt(k - pop));
    } catch (e) {
      if (e instanceof RangeError) raise(T.MemoryError);
      throw e;
    }
  };
  fn(m, "factorial", factorial);
  const gcd2 = (a: bigint, b: bigint): bigint => {
    a = a < 0n ? -a : a;
    b = b < 0n ? -b : b;
    for (let k = 1; b; k++) {
      if ((k & 255) === 0) O.pollInterrupt();
      [a, b] = [b, a % b];
    }
    return a;
  };
  const gcdLarge = (a: bigint, b: bigint): bigint => {
    if (a < b) [a, b] = [b, a];
    for (;;) {
      [a, b] = [b, a % b];
      if (b < GCD_MIN) return gcd2(a, b);
      // (as close as 3 to 2)
      if (a < GCD_NEAR || 3 * O.bitLength(b) >= 2 * O.bitLength(a)) break;
    }
    return mathHooks.gcd?.(a, b) ?? gcd2(a, b);
  };
  // (each also as an array of its arguments, for gcd(*xs) of any length: BIG_CALL)
  // (streamed, no mapped copy, and Stop polled over a long list)
  const gcdN = (xs: any[]) => {
    let g = 0n;
    for (let i = 0; i < xs.length; i++) {
      if ((i & 1023) === 1023) O.pollInterrupt();
      const x = bigOf(xs[i]);
      const b = x < 0n ? -x : x;
      g = g >= GCD_MIN && b >= GCD_MIN && g !== b ? gcdLarge(g, b) : gcd2(g, b);
    }
    return O.normBig(g);
  };
  const lcmN = (xs: any[]) => {
    let l = 1n;
    for (let i = 0; i < xs.length; i++) {
      if ((i & 1023) === 1023) O.pollInterrupt();
      const b = bigOf(xs[i]);
      l = l === 0n || b === 0n ? 0n : ((l * b < 0n ? -(l * b) : l * b) / gcd2(l, b));
    }
    return O.normBig(l);
  };
  fn(m, "gcd", positionalArray((...xs: any[]) => gcdN(xs), gcdN));
  fn(m, "lcm", positionalArray((...xs: any[]) => lcmN(xs), lcmN));
  fn(m, "isqrt", (x: any) => {
    const n = bigOf(x);
    if (n < 0n) raise(T.ValueError, "isqrt() argument must be nonnegative");
    if (n < 2n) return Number(n);
    if (n < 2n ** 52n) {
      let r = BigInt(Math.floor(Math.sqrt(Number(n))));
      while (r * r > n) r--;
      while ((r + 1n) * (r + 1n) <= n) r++;
      return O.normBig(r);
    }
    // Newton's method from above (a float start is off by far more than 1 here)
    let g = 1n << BigInt(Math.ceil(n.toString(2).length / 2));
    for (;;) {
      const y = (g + n / g) >> 1n;
      if (y >= g) break;
      g = y;
    }
    return O.normBig(g);
  });
  // (P(n, k), or C(n, k) for comb, as CPython's perm_comb: P(n, k) =
  // P(n, j) * P(n - j, k - j) and C(n, k) = C(n, j) * C(n - j, k - j) //
  // C(k, j) for j = k // 2, so like sizes are multiplied; a few factors
  // one after another; the depth is that of halving k)
  const permComb = (n: bigint, k: number, comb: boolean): bigint => {
    if (k === 0) return 1n;
    if (k === 1) return n;
    if (k <= 16) {
      let r = n;
      for (let i = 1; i < k; i++) r = comb ? (r * (n - BigInt(i))) / BigInt(i + 1) : r * (n - BigInt(i));
      return r;
    }
    const j = Math.floor(k / 2);
    const a = bigMul(permComb(n, j, comb), permComb(n - BigInt(j), k - j, comb));
    return comb ? a / permComb(BigInt(k), j, true) : a;
  };
  // (the product of xs, a balanced tree of pairs, level by level: no
  // recursion; small factors first multiplied as numbers while exact)
  const productOf = (xs: bigint[]): bigint => {
    let level: bigint[] = [];
    let acc = 1;
    for (const x of xs) {
      if (x < 67108864n && acc * Number(x) <= Number.MAX_SAFE_INTEGER) acc *= Number(x);
      else if (x < 67108864n) {
        level.push(BigInt(acc));
        acc = Number(x);
      } else level.push(x);
    }
    level.push(BigInt(acc));
    while (level.length > 1) {
      const next: bigint[] = [];
      for (let i = 0; i + 1 < level.length; i += 2) next.push(bigMul(level[i], level[i + 1]));
      if (level.length % 2) next.push(level[level.length - 1]);
      level = next;
    }
    return level[0];
  };
  // (C(n, k) for n up to 2**25 from its primes, no division: each prime
  // p's exponent the number of carries adding k and n - k in base p, as
  // Kummer's theorem, Legendre's sums; the same value as CPython's
  // perm_comb, whose divisions of big integers V8 does slowly)
  const COMB_SIEVE_MAX = 2 ** 25;
  const combByPrimes = (n: number, k: number): bigint => {
    const composite = new Uint8Array(n + 1);
    const factors: bigint[] = [];
    for (let p = 2; p <= n; p++) {
      if ((p & 65535) === 0) O.pollInterrupt();
      if (composite[p]) continue;
      if (p <= n / p) for (let q = p * p; q <= n; q += p) composite[q] = 1;
      let e = 0;
      for (let pp = p; pp <= n; pp *= p) e += Math.floor(n / pp) - Math.floor(k / pp) - Math.floor((n - k) / pp);
      if (e === 1) factors.push(BigInt(p));
      else if (e > 1) factors.push(BigInt(p) ** BigInt(e));
    }
    return productOf(factors);
  };
  // (a lower bound on log2(n), n >= 1, in bounded space, no digits of n
  // made: n may be near the largest BigInt, the hardening review's LIMIT-AF5-1. Below
  // 2**1024, n as a number, less a margin for its rounding. Above, the
  // largest s, stepping down from V8's 2**30 bits by 1/64 at a time, with
  // n >> s not 0: a shift past n's bits is 0 at once, and the first that is
  // not has fewer bits than the step, under 1/64 of 2**30, so log2(n) is
  // bounded to within 1/64 of itself. A product the bound still admits and
  // V8 cannot hold, V8 refuses before making it, a RangeError, so a
  // MemoryError at once.)
  const log2Big = (n: bigint): number => {
    const v = Number(n);
    if (Number.isFinite(v)) return Math.log2(v) - 1e-9;
    for (let s = MAX_BITS; s > 1023; s -= Math.max(1, s >> 6)) if (n >> BigInt(s) !== 0n) return s;
    return 1023;
  };
  // (the sizes of P and C a lower bound: P(n, k) >= max(n - k + 1, k/e)**k,
  // C(n, k) >= max(n/k, 2)**k for k <= n/2; the bounds on k alone first,
  // so a k past them is refused without reading n's digits)
  const permCombBig = (n: bigint, k: bigint, comb: boolean): any => {
    // (k of 0 or 1: 1 or n itself, before any size bound, which reads n's
    // digits: n may be near the largest BigInt; the hardening review's LIMIT-PTREE-1)
    if (k === 0n) return 1;
    if (k === 1n) return O.normBig(n);
    const kf = Number(k);
    if (comb) {
      tooBig(kf - 1);
      tooBig(kf * (log2Big(n) - Math.log2(kf)) - 1);
    } else {
      tooBig(kf * Math.log2(kf / Math.E) - 1);
      tooBig(kf * log2Big(n - k + 1n) - 1);
    }
    try {
      if (comb && kf > 64 && n <= BigInt(COMB_SIEVE_MAX)) return O.normBig(combByPrimes(Number(n), kf));
      return O.normBig(permComb(n, kf, comb));
    } catch (e) {
      if (e instanceof RangeError) raise(T.MemoryError);
      throw e;
    }
  };
  // (CPython 3.14's math_comb_impl and math_perm_impl: n and k converted,
  // their signs checked, then an n or k past a C long long told apart)
  fn(m, "comb", (nn: any, kk: any) => {
    const n = bigOf(nn);
    let k = bigOf(kk);
    if (n < 0n) raise(T.ValueError, "n must be a non-negative integer");
    if (k < 0n) raise(T.ValueError, "k must be a non-negative integer");
    if (n <= LLONG_MAX) {
      if (k > n) return 0;
      if (n - k < k) k = n - k;
    } else {
      const t = n - k;
      if (t < 0n) return 0;
      if (t < k) k = t;
      if (k > LLONG_MAX) raise(T.OverflowError, `min(n - k, k) must not exceed ${LLONG_MAX}`);
    }
    return permCombBig(n, k, true);
  });
  fn(m, "perm", (nn: any, kk: any = null) => {
    // (perm(n) is factorial(n), its checks and messages)
    if (kk === null) return factorial(nn);
    const n = bigOf(nn);
    const k = bigOf(kk);
    if (n < 0n) raise(T.ValueError, "n must be a non-negative integer");
    if (k < 0n) raise(T.ValueError, "k must be a non-negative integer");
    if (n <= LLONG_MAX) {
      if (k > n) return 0;
    } else if (k > LLONG_MAX) {
      if (k > n) return 0;
      raise(T.OverflowError, `k must not exceed ${LLONG_MAX}`);
    }
    return permCombBig(n, k, false);
  });
  // (positional only, CPython's messages)
  for (const name of ["comb", "perm"]) {
    m[name].$kw = (pos: any[], names: string[]) => {
      if (names.length) raise(T.TypeError, `math.${name}() takes no keyword arguments`);
      return m[name](...pos);
    };
  }
  // CPython's math_fsum_impl (Modules/mathmodule.c, ported: NOTICE.md):
  // Shewchuk's exact partials, infinities and nans summed apart, an
  // intermediate overflow an error, and the partials added from the top with
  // half-even rounding carried across them
  fn(m, "fsum", (it: any) => {
    const p: number[] = [];
    let n = 0, specialSum = 0.0, infSum = 0.0;
    O.forEachIterated(it, (v) => {
      let x = F(v);
      const xsave = x;
      let i = 0;
      for (let j = 0; j < n; j++) {
        let y = p[j];
        if (Math.abs(x) < Math.abs(y)) [x, y] = [y, x];
        const hi = x + y;
        const lo = y - (hi - x);
        if (lo !== 0.0) p[i++] = lo;
        x = hi;
      }
      n = i;
      if (x !== 0.0) {
        if (!Number.isFinite(x)) {
          // (from an infinity or nan among the items, or an overflow)
          if (Number.isFinite(xsave)) raise(T.OverflowError, "intermediate overflow in fsum");
          if (xsave === Infinity || xsave === -Infinity) infSum += xsave;
          specialSum += xsave;
          n = 0;
        } else p[n++] = x;
      }
    });
    if (specialSum !== 0.0) {
      if (Number.isNaN(infSum)) raise(T.ValueError, "-inf + inf in fsum");
      return O.mkfloat(specialSum);
    }
    let hi = 0.0, lo = 0.0;
    if (n > 0) {
      hi = p[--n];
      // (the partials from the top, while their sum is exact)
      while (n > 0) {
        const x = hi, y = p[--n];
        hi = x + y;
        lo = y - (hi - x);
        if (lo !== 0.0) break;
      }
      // (half-even rounding across partials)
      if (n > 0 && ((lo < 0.0 && p[n - 1] < 0.0) || (lo > 0.0 && p[n - 1] > 0.0))) {
        const y = lo * 2.0;
        const x = hi + y;
        if (y === x - hi) hi = x;
      }
    }
    return O.mkfloat(hi);
  });
  // math.sumprod(p, q) as CPython 3.14's math_sumprod_impl (Modules/mathmodule.c, ported: NOTICE.md): p and q
  // iterated in lockstep (unequal lengths a ValueError); an exact int fast path while the items, their products and
  // the running total fit a C long, then a float path summing float*float and float*int products in triple-length
  // arithmetic (Ogita, Rump and Oishi, "Accurate Sum and Dot Product", 2005, Algorithm 5.10 with SumKVert, K = 3),
  // and each item after either path ends through Python's * and +. Each path ends for good at the first item it
  // can't take (or a C long overflow, or a non-finite triple-length total), as CPython's does: the order in which
  // the partial totals join the result is CPython's, so is the result.
  const INT64_MIN = -(2n ** 63n), INT64_MAX = 2n ** 63n - 1n;
  const asLong = (x: any): bigint | null => {
    const b = BigInt(x);
    return b < INT64_MIN || b > INT64_MAX ? null : b;
  };
  const exactInt = (x: any) => typeof x === "bigint" || (typeof x === "number" && Number.isInteger(x));
  const exactFloat = (x: any) => (typeof x === "number" && !Number.isInteger(x)) || (x instanceof FloatBox && x.constructor === FloatBox);
  // (dl_sum: the error-free sum)
  const dlSum = (a: number, b: number): [number, number] => {
    const x = a + b, z = x - a;
    return [x, a - (x - z) + (b - z)];
  };
  // (dl_mul: the product and its rounding error, which CPython takes from fma(x, y, -x*y). Dekker's split, with
  // both factors brought into [2^-250, 2^250] by powers of two so that it neither overflows nor loses bits, then
  // the error scaled back, one rounding as fma's; a subnormal or zero product's error rounds to 0, as fma's does)
  const prodErr = (a: number, b: number, p: number): number => {
    if (!Number.isFinite(p) || p === 0 || Math.abs(p) < 2 ** -1022) return 0;
    let k = 0;
    while (Math.abs(a) > 2 ** 250) (a *= 2 ** -250), (k += 250);
    while (Math.abs(a) < 2 ** -250) (a *= 2 ** 250), (k -= 250);
    while (Math.abs(b) > 2 ** 250) (b *= 2 ** -250), (k += 250);
    while (Math.abs(b) < 2 ** -250) (b *= 2 ** 250), (k -= 250);
    const q = a * b;
    const ca = 134217729 * a, ah = ca - (ca - a), al = a - ah;
    const cb = 134217729 * b, bh = cb - (cb - b), bl = b - bh;
    let e = ah * bh - q + ah * bl + al * bh + al * bl;
    while (k > 0) (e *= 2 ** Math.min(k, 1000)), (k -= Math.min(k, 1000));
    if (k < -1000) (e *= 2 ** (k + 1000)), (k = -1000);
    return e * 2 ** k;
  };
  fn(m, "sumprod", (p: any, q: any) => {
    const pIt = O.iter(p), qIt = O.iter(q);
    const STOP = {};
    let total: any = 0;
    let intPath = true, intInUse = false, intTotal = 0n;
    let fltPath = true, fltInUse = false, hi = 0.0, lo = 0.0, tiny = 0.0;
    for (let count = 1; ; count++) {
      if ((count & 1023) === 0) O.pollInterrupt();
      const pi = O.next(pIt, STOP), qi = O.next(qIt, STOP);
      const pStop = pi === STOP, qStop = qi === STOP;
      if (pStop !== qStop) raise(T.ValueError, "Inputs are not the same length");
      const finished = pStop;
      if (intPath) {
        if (!finished && exactInt(pi) && exactInt(qi)) {
          const ip = asLong(pi), iq = asLong(qi);
          if (ip !== null && iq !== null) {
            const prod = ip * iq;
            if (prod >= INT64_MIN && prod <= INT64_MAX && intTotal + prod >= INT64_MIN && intTotal + prod <= INT64_MAX) {
              intTotal += prod;
              intInUse = true;
              continue;
            }
          }
        }
        // (finished, overflowed, or not two ints)
        intPath = false;
        if (intInUse) {
          total = O.add(total, O.normBig(intTotal));
          intTotal = 0n;
          intInUse = false;
        }
      }
      if (fltPath) {
        if (!finished) {
          let fp = NaN, fq = NaN, ok = true;
          const toD = (x: any): number => (typeof x === "boolean" ? +x : Number(x));
          if (exactFloat(pi) && exactFloat(qi)) (fp = F(pi)), (fq = F(qi));
          else if (exactFloat(pi) && (exactInt(qi) || typeof qi === "boolean")) {
            fp = F(pi);
            fq = toD(qi);
            if (!Number.isFinite(fq)) ok = false; // (an int too large for a float: CPython's OverflowError, cleared)
          } else if (exactFloat(qi) && (exactInt(pi) || typeof pi === "boolean")) {
            fq = F(qi);
            fp = toD(pi);
            if (!Number.isFinite(fp)) ok = false;
          } else ok = false;
          if (ok) {
            // (tl_fma: Algorithm 5.10 with SumKVert for K = 3)
            const z = fp * fq, zz = prodErr(fp, fq, z);
            const [smHi, smLo] = dlSum(hi, z);
            const [r1Hi, r1Lo] = dlSum(lo, zz);
            const [r2Hi, r2Lo] = dlSum(r1Hi, smLo);
            if (Number.isFinite(smHi)) {
              hi = smHi;
              lo = r2Hi;
              tiny = tiny + r1Lo + r2Lo;
              fltInUse = true;
              continue;
            }
          }
        }
        // (finished, overflowed, not a float pair, or a non-finite value)
        fltPath = false;
        if (fltInUse) {
          // (tl_to_d)
          const [lastHi, lastLo] = dlSum(lo, hi);
          total = O.add(total, O.mkfloat(tiny + lastLo + lastHi));
          hi = lo = tiny = 0.0;
          fltInUse = false;
        }
      }
      if (finished) return total;
      total = O.add(total, O.mul(pi, qi));
    }
  });
  // math.prod(iterable, /, *, start=1) as CPython's math_prod_impl: left
  // to right, each item's __mul__ called in turn; while the product and
  // the items are exact ints (bools among the items), CPython's int fast
  // path, here a balanced product of them, the same value: the items
  // multiplied as they come in blocks of like sizes, merged as a binary
  // counter (memory for log2 of their number of blocks); at the first other
  // item, that product, then on one at a time
  const prod = (it: any, start: any) => {
    let r: any = start;
    if (!(typeof r !== "boolean" && O.isPyInt(r))) {
      O.forEach(it, (v) => (r = O.mul(r, v)));
      return r;
    }
    const stack: bigint[] = [], sizes: number[] = [];
    const push = (v: bigint) => {
      let size = 1;
      while (sizes.length && sizes[sizes.length - 1] === size) {
        v = bigMul(stack.pop()!, v);
        sizes.pop();
        size *= 2;
      }
      stack.push(v);
      sizes.push(size);
    };
    // (small items multiplied as numbers while the product is exact)
    let acc = 1, ints = true, count = 0;
    const flush = (): any => {
      push(BigInt(acc));
      acc = 1;
      let p = BigInt(r);
      while (stack.length) {
        sizes.pop();
        p = bigMul(stack.pop()!, p);
      }
      return O.normBig(p);
    };
    O.forEach(it, (v) => {
      if (ints && O.isPyInt(v)) {
        if ((++count & 1023) === 0) O.pollInterrupt();
        const x = typeof v === "boolean" ? +v : v;
        if (typeof x === "number" && Math.abs(acc * x) <= Number.MAX_SAFE_INTEGER) acc *= x;
        else {
          push(BigInt(acc));
          acc = 1;
          if (typeof x === "number" && Math.abs(x) <= 2 ** 26) acc = x;
          else push(BigInt(x));
        }
        return;
      }
      if (ints) {
        ints = false;
        r = flush();
      }
      r = O.mul(r, v);
    });
    return ints ? flush() : r;
  };
  const prodArity = (n: number) => {
    if (n !== 1) raise(T.TypeError, `prod() takes exactly 1 positional argument (${n} given)`);
  };
  fn(m, "prod", (...pos: any[]) => (prodArity(pos.length), prod(pos[0], 1)));
  // (its count checked by itself, with CPython's message: the module's
  // arity wrapper skips it, and reads its range here)
  m.prod.$argRange = [1, 1];
  m.prod.$kw = (pos: any[], names: string[], values: any[]) => {
    prodArity(pos.length);
    let start: any = 1;
    names.forEach((k, i) => {
      if (k !== "start") unexpectedKeyword("prod", k, ["start"]);
      start = values[i];
    });
    return prod(pos[0], start);
  };
  // erf, erfc and exp2 (fdlibm.ts, libm.ts), and gamma and lgamma as
  // CPython computes them (pygamma.ts), raising as CPython's do
  unary("erf", FD.erf);
  unary("erfc", FD.erfc);
  unary("exp2", glibcExp2);
  // (0, the negative integers and -inf are outside their domain; CPython 3.14's message)
  const notInteger = (v: number) => raise(T.ValueError, `expected a noninteger or positive integer, got ${floatRepr(v)}`);
  fn(m, "gamma", (x: any) => {
    const v = F(x);
    if (v === 0 || v === -Infinity || (v < 0 && Math.floor(v) === v)) notInteger(v);
    const r = PG.tgamma(v);
    if (!Number.isFinite(r) && Number.isFinite(v)) range();
    return O.mkfloat(r);
  });
  // (the C library's tgamma and lgamma, musl's and fdlibm's, which MATLAB
  // mode keeps: Octave's are the C library's)
  fn(m, "_libm_gamma", (x: any) => O.mkfloat(FD.tgamma(F(x))));
  fn(m, "_libm_lgamma", (x: any) => O.mkfloat(FD.lgamma(F(x))));
  fn(m, "lgamma", (x: any) => {
    const v = F(x);
    if (v <= 0 && v !== -Infinity && Math.floor(v) === v) notInteger(v);
    const r = PG.lgamma(v);
    if (!Number.isFinite(r) && Number.isFinite(v)) range();
    return O.mkfloat(r);
  });
  // nextafter and ulp: steps through the doubles in order (their bits, as integers ordered with the sign)
  const bitsF = new Float64Array(1), bitsI = new BigInt64Array(bitsF.buffer);
  const toOrd = (v: number): bigint => {
    bitsF[0] = v;
    const b = bitsI[0];
    return b < 0n ? -(b & 0x7fffffffffffffffn) : b;
  };
  const fromOrd = (k: bigint): number => {
    bitsI[0] = k < 0n ? (-k) | -0x8000000000000000n : k;
    return bitsF[0];
  };
  const nextafter = (a: number, b: number, steps = 1n): number => {
    // (no steps: x itself, its zero's sign too, even toward a NaN, CORR-447-3)
    if (steps === 0n) return a;
    if (a !== a || b !== b) return a !== a ? a : b;
    if (a === b) return b;
    const ka = toOrd(a), kb = toOrd(b);
    const r = kb > ka ? (kb - ka <= steps ? kb : ka + steps) : (ka - kb <= steps ? kb : ka - steps);
    if (r === kb) return b;
    // (0 and -0 are one place in this order: a zero has a's sign, as CPython's)
    if (r === 0n) return a < 0 || Object.is(a, -0) ? -0 : 0;
    return fromOrd(r);
  };
  // math.fma(x, y, z), Python 3.13's: x*y + z rounded once. Exact in integers: each float is an integer times a power
  // of two, so is the sum, whose leading bits are then rounded half to even
  const parts = (x: number): [bigint, number] => {
    bitsF[0] = x;
    const b = bitsI[0];
    const e = Number((b >> 52n) & 0x7ffn), f = b & 0xfffffffffffffn;
    const m = e === 0 ? f : f | 0x10000000000000n;
    return [x < 0 ? -m : m, (e === 0 ? 1 : e) - 1075];
  };
  // (a NaN with its sign and payload, quiet)
  const quiet = (x: number): number => {
    bitsF[0] = x;
    bitsI[0] |= 0x8000000000000n;
    return bitsF[0];
  };
  const fmaOf = (x: number, y: number, z: number): number => {
    // (of several NaNs y's, then x's, then z's: what CPython's gives on x86-64, whose instruction chooses so)
    for (const v of [y, x, z]) if (Number.isNaN(v)) return quiet(v);
    // (a zero product or an infinity: no rounding of the product to avoid)
    if (x === 0 || y === 0 || !Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return Number.isFinite(x) && Number.isFinite(y) ? (Number.isFinite(z) ? x * y + z : z) : x * y + z;
    const [mx, ex] = parts(x), [my, ey] = parts(y), [mz, ez] = parts(z);
    const ep = ex + ey, e = z === 0 ? ep : Math.min(ep, ez);
    const s = ((mx * my) << BigInt(ep - e)) + (z === 0 ? 0n : mz << BigInt(ez - e));
    if (s === 0n) return 0;
    const a = s < 0n ? -s : s;
    // (drop: the bits below the last place of the result, a subnormal's 2^-1074 at least)
    const drop = Math.max(a.toString(2).length - 53, -1074 - e);
    let q = a, k = e;
    if (drop > 0) {
      const d = BigInt(drop), half = 1n << (d - 1n), rest = a & ((1n << d) - 1n);
      q = a >> d;
      if (rest > half || (rest === half && (q & 1n) === 1n)) q++;
      k += drop;
    }
    // (q at most 2^53, k at least -1074: exact, in two steps where 2^k is no double)
    let r = Number(q);
    if (k > 1000) (r *= 2 ** 1000), (k -= 1000);
    if (k > 1023) return s < 0n ? -Infinity : Infinity;
    if (k < -1000) (r *= 2 ** -74), (k += 74);
    r *= 2 ** k;
    return s < 0n ? -r : r;
  };
  fn(m, "fma", (...args: any[]) => {
    if (args.length !== 3) raise(T.TypeError, `fma expected 3 arguments, got ${args.length}`);
    const [a, b, c] = args;
    const x = F(a), y = F(b), z = F(c), r = fmaOf(x, y, z);
    if (Number.isNaN(r) && !Number.isNaN(x) && !Number.isNaN(y) && !Number.isNaN(z)) raise(T.ValueError, "invalid operation in fma");
    if (!Number.isFinite(r) && Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) raise(T.OverflowError, "overflow in fma");
    return O.mkfloat(r);
  });
  m.fma.$argRange = [3, 3]; // (its own check, with CPython's message)
  m.fma.$kw = (pos: any[], names: string[]) => (names.length ? raise(T.TypeError, "math.fma() takes no keyword arguments") : m.fma(...pos));
  m.nextafter = builtin((x: any, y: any, steps: any) => {
    let n = 1n;
    if (steps !== undefined && steps !== null) {
      n = BigInt(typeof steps === "boolean" ? +steps : O.index(steps));
      if (n < 0n) raise(T.ValueError, "steps must be a non-negative integer");
    }
    return O.mkfloat(nextafter(F(x), F(y), n));
  }, "nextafter", { args: ["x", "y"], posonly: 2, vararg: null, kwonly: ["steps"], kwarg: null });
  fn(m, "ulp", (x: any) => {
    let v = F(x);
    if (v !== v) return O.mkfloat(v);
    v = Math.abs(v);
    if (v === Infinity) return O.mkfloat(v);
    const up = nextafter(v, Infinity);
    if (up === Infinity) return O.mkfloat(v - nextafter(v, -Infinity));
    return O.mkfloat(up - v);
  });
  fn(m, "dist", (p: any, q: any) => {
    // (as CPython's math_dist: a tuple, a subclass's too, by its stored items; anything else through
    // PySequence_Tuple, which iterates)
    const items = (x: any) => (Array.isArray(x) && (x as any).$t === true ? x.slice() : O.toArray(x));
    const a = items(p).map(F), b = items(q).map(F);
    if (a.length !== b.length) raise(T.ValueError, "both points must have the same number of dimensions");
    return O.mkfloat(CR.hypotN(a.map((v, i) => v - b[i])));
  });
});

// ------------------------------------------------------------------ __future__

// The Python functions standing for CPython's C functions (lib/_operator.py's, warnings.warn's, functools.partial's
// __call__): CPython has no frames for them, so the frame a warning is attributed to skips theirs (index.ts,
// sys._sagebrush_warning_frame).  Each is kept by its own identity, as a frame can know its function: the namespace
// it was defined in (its module's, one object per module run) and its def line there; a frame matches only if it
// runs that module's own code (ScriptInfo.module), so no other code, of whatever filename or line, is one
export const cFunctions = new WeakMap<object, Set<number>>();
// (the modules whose C functions run inside the module's own helpers, lib/numpy's: from such a function inward, the
// frames of that module's code are inside the C function too.  Not functools': partial's __call__ calls back into a
// Python function of functools, singledispatch's wrapper, whose frame CPython has)
export const cHelperModules = new WeakSet<object>();
// (the wrappers of Python functions that NumPy has no frame for, lib/numpy's _keeps_matrix: only their own frame is
// skipped, not those of the function they call)
export const wrapperFunctions = new WeakMap<object, Set<number>>();
export const ownNamespace = (ns: any): any => ns[NS_GLOBALS] ?? ns;
function standsForC(f: any, helpers = false, table = cFunctions): void {
  if (typeof f !== "function" || typeof f.$line !== "number" || f.$globals === undefined) return;
  const ns = ownNamespace(f.$globals);
  if (helpers) cHelperModules.add(ns);
  let lines = table.get(ns);
  if (lines === undefined) table.set(ns, (lines = new Set()));
  lines.add(f.$line);
}
// (a library file just run as a module, `path` its path in lib/: functools.py's own class partial, whose __call__
// stands for C, as CPython's partial is _functools' C type.  Marked by the loader from that run's own namespace, so
// each run of the file, a re-import too, marks its own class, and no file on sys.path, a _functools.py included,
// takes part.  So are its lru_cache wrappers, as CPython's _functools._lru_cache_wrapper is a C type: one of each of
// _lru_cache_wrapper's three (no cache, unbounded, bounded) is made and marked, by its def line)
export function libraryModuleRan(m: any, path: string | null): void {
  if (sageLayer.after !== null && path !== null) callObj(sageLayer.after, [m]);
  if (path !== "functools.py") return;
  const own = (f: any): boolean => typeof f === "function" && f.$globals !== undefined && ownNamespace(f.$globals) === ownNamespace(m);
  const cls = m.partial;
  const call = isType(cls) ? lookupType(cls, "__call__") : undefined;
  if (own(call)) standsForC(call);
  const lru = m._lru_cache_wrapper;
  if (own(lru)) for (const size of [0, null, 1]) standsForC(callObj(lru, [null, size, false, null]));
}

// The missing public names of the libraries Sagebrush stands in for (numpy,
// scipy, sympy, matplotlib, plotly): an AttributeError that says the name is
// not in Sagebrush yet, and where to search for what it has (types.ts
// NotYetError, whose str() makes the hint only when it is shown).  A module
// installs it as its last line, `__import__("_not_yet").install(__name__)`
// (a package also naming the submodules it doesn't import itself, which keep
// CPython's plain message), for itself and the public classes it defines; a
// class named otherwise has `__sagebrush_missing__ = hint("matplotlib.axes.Axes")`;
// a module's own __getattr__ ends with `raise missing(message, name,
// __name__)`, which is CPython's plain AttributeError for a private name or a
// submodule not imported yet, and this module's AttributeError otherwise.
// The runtime raises it for the others (object.ts raiseMissing) and adds the
// hint to `from numpy import fill_diagonal`'s ImportError (importFrom).  A name
// with a leading underscore keeps CPython's plain AttributeError.
// (a hint made before this one, as matplotlib's Axes, Figure and pyplot had (lib/matplotlib/_names.py): those names
// keep its wording, `known` the label they are shown under, so a message pinned then still reads the same)
function notYetHint(what: string, submodules: any[], known?: { label: string; names: Set<any> }): any {
  const h = builtin((name: any) => (submodules.includes(name) ? "" :
    `: ${known !== undefined && known.names.has(name) ? known.label : what}.${name} is not in Sagebrush yet (to find what is: sagebrush --search ${name} --mode python, or the search box)`), "hint");
  // (the error the runtime raises with it; the submodules, whose miss is CPython's plain AttributeError)
  h.$attrs = new Map([["error", Ty.NotYetError]]);
  h.$submodules = submodules;
  h.$notYet = true;
  return h;
}
// (the error for `name`, missing from module `mod`, with CPython's message, name and obj (the module): a plain
// AttributeError for a private name, a submodule not imported yet or a module with no hook, else the one whose str()
// adds the hint)
export function notYetMissing(msg: any, name: any, mod: any): any {
  const h = mod !== undefined && mod !== null && Object.prototype.hasOwnProperty.call(mod, "__sagebrush_missing__") ? mod.__sagebrush_missing__ : undefined;
  const plain = typeof name !== "string" || h === undefined || h === null || name.startsWith("_") || h.$submodules?.includes(name);
  const e = plain ? T.AttributeError(msg) : Ty.NotYetError(msg);
  missingNameObj(e, name, mod ?? null);
  // (the _not_yet module's hook: kept out of the instance dict; another library's error class (pandas') reads its own _sagebrush_hint)
  if (!plain) {
    if (h.$notYet === true) Object.defineProperty(e, "$hint", { value: h, writable: true, enumerable: false, configurable: true });
    else e._sagebrush_hint = h;
  }
  return e;
}
newBuiltinModule("_not_yet", (m) => {
  m.AttributeError = m.NotInSagebrushYet = Ty.NotYetError;
  // (missing(message, name, __name__): the error a module's own __getattr__ raises for `name`)
  m.missing = builtin((msg: any, name: any, mod: any) => notYetMissing(msg, name, typeof mod === "string" ? dictGet(sysModules, mod) : undefined), "missing");
  m.hint = builtin((what: any, ...submodules: any[]) => notYetHint(String(what), submodules), "hint");
  // (hint_known(what, label, names): what's hint, but a name in `names` shown as `label`.name, the wording a hint
  // had before; lib/matplotlib/pyplot.py's Axes, Figure and pyplot)
  m.hint_known = builtin((what: any, label: any, names: any) =>
    notYetHint(String(what), [], { label: String(label), names: new Set(O.toArray(names)) }), "hint_known");
  m.install = builtin((name: any, ...submodules: any[]) => {
    const mod = dictGet(sysModules, name);
    if (mod === undefined || mod === null) raise(T.ImportError, `_not_yet.install: no module ${name}`);
    if (!Object.prototype.hasOwnProperty.call(mod, "__sagebrush_missing__")) setattr(mod, "__sagebrush_missing__", notYetHint(name, submodules));
    // (each public class it defines: its own hook, not inherited, so a user's subclass keeps CPython's message)
    for (const k of Object.keys(mod)) {
      const v = mod[k];
      if (k.startsWith("_") || !isType(v) || v.$name.startsWith("_") || v.$dict.has("__sagebrush_missing__") || getattr(v, "__module__", null) !== name) continue;
      setattr(v, "__sagebrush_missing__", notYetHint(`${name}.${v.$qualname}`, []));
    }
    return null;
  }, "install");
});

// The runtime's Unicode codecs as lib/_codecs.py needs them: the canonical name an encoding names (the codec
// str.encode and bytes.decode use), a LookupError for an unknown one, as CPython's codec lookup.
newBuiltinModule("_unicodecs", (m) => {
  // (what: the function whose argument it is, for the TypeError on a non-str encoding)
  m.codec_name = builtin((encoding: any, what: any = "lookup") => codecOf(encoding, String(what)).name, "codec_name");
});

// A type's attribute as CPython's _PyType_Lookup finds it: from the type's
// own MRO and dicts, raw, with no descriptor, metaclass property or
// __getattribute__ consulted (lib/io.py's special-method lookup).
newBuiltinModule("_pyjs_types", (m) => {
  // (a lib class standing for one of CPython's C types: its messages name
  // it as that type's tp_name does, 'datetime.date', object.ts typeName)
  m.c_name = builtin((tp: any, name: any) => {
    if (typeof name !== "string" || !isType(tp)) raise(T.TypeError, "c_name(type, str)");
    (tp as any).$tpName = name;
    return null;
  }, "c_name");
  // (CPython's Py_TPFLAGS_SEQUENCE / MAPPING for a class, as ABCMeta sets them: 32 a sequence, 64 a mapping, for match
  // statements; recursive marks its subclasses too, as _abc's set_collection_flag_recursive, skipping an immutable
  // (builtin) type and one already marked the same, a class marked the other way switched)
  m.set_collection_flag = builtin((tp: any, flag: any, recursive: any = false) => {
    if (!isType(tp)) raise(T.TypeError, "set_collection_flag(type, flag)");
    const f = Number(flag) === 32 ? "seq" : Number(flag) === 64 ? "map" : null;
    const mark = (c: any) => {
      if ((c.$ctor === null && c.$module === "builtins") || c.$collFlag === f) return;
      c.$collFlag = f;
      if (O.truth(recursive)) for (const s of c.$subclasses) mark(s);
    };
    if (f !== null) {
      if (O.truth(recursive)) mark(tp);
      else (tp as any).$collFlag = f;
    }
    return null;
  }, "set_collection_flag");
  // (whether a class is abstract, CPython's Py_TPFLAGS_IS_ABSTRACT: set by the truth its __abstractmethods__ had when
  // assigned, for inspect.isabstract)
  m.is_abstract = builtin((tp: any) => isType(tp) && (tp as any).$abstract === true, "is_abstract");
  // (a class's mark, 32 or 64, its own or taken from its MRO when made (object.ts's finishType), else 0)
  m.collection_flag = builtin((tp: any) => (isType(tp) ? ((tp as any).$collFlag === "seq" ? 32 : (tp as any).$collFlag === "map" ? 64 : 0) : 0), "collection_flag");
  // (a type's tp_name, as CPython's messages name it: c_name's, else a class statement's name, else a builtin
  // type's module and name, as a static C type's, unless its module is builtins)
  m.tp_name = builtin((t: any) => {
    if (!isType(t)) raise(T.TypeError, "tp_name(type)");
    const tp: any = t;
    return tp.$tpName ?? (tp.$heap === true || tp.$module === "builtins" ? tp.$name : `${tp.$module}.${tp.$name}`);
  }, "tp_name");
  // (a lib class standing for a C type without Py_TPFLAGS_BASETYPE: no class may have it as a base, object.ts)
  m.final = builtin((tp: any) => {
    if (!isType(tp)) raise(T.TypeError, "final(type)");
    (tp as any).$final = true;
    return tp;
  }, "final");
  // (found, value): (False, None) when no class in the MRO has it
  m.lookup = builtin((tp: any, name: any) => {
    if (typeof name !== "string" || !isType(tp)) raise(T.TypeError, "lookup(type, str)");
    const v = lookupType(tp, name);
    return tuple(v === undefined ? [false, null] : [true, v]);
  }, "lookup");
  // (a hook's int result checked as everywhere else, O.intResult: an int; a
  // strict subclass's value with the DeprecationWarning; else TypeError)
  m.int_result = builtin((what: any, r: any) => O.intResult(String(what), r), "int_result");
  // (a Python function standing for one of CPython's C functions, which has no frame there: the frame a
  // warning is attributed to is never its, standsForC; helpers=True: the functions of its module it calls are inside it;
  // helpers=None: a wrapper, only its own frame skipped)
  m.stands_for_c = builtin((f: any, helpers: any = false) => {
    if (helpers === null) standsForC(f, false, wrapperFunctions);
    else standsForC(f, helpers === true);
    return f;
  }, "stands_for_c");
  // (a function written in Python as one of CPython's C functions: the same code, called as it is, but a
  // builtin_function_or_method, which binds to nothing as a class attribute; lib/_operator.py's, as _operator's are;
  // text_sig: its __text_signature__, as lib/hashlib.py's blake2 __new__'s; positional_only: a C function that takes
  // no keywords, as _operator.index)
  m.as_builtin = builtin((f: any, module: any, textSig: any = null, positionalOnly: any = false) => {
    standsForC(f);
    const w = asBuiltin(f, module, typeof textSig === "string" ? textSig : undefined);
    // (a C function that takes no keywords, as _operator.index: METH_O's refusal, by its module and name)
    if (positionalOnly) {
      const name = String(getattr(f, "__name__")), kw = w.$kw;
      w.$kw = (pos: any[], names: string[], values: any[]) => {
        if (names.length) raise(T.TypeError, `${module}.${name}() takes no keyword arguments`);
        return kw(pos, names, values);
      };
    }
    return w;
  }, "as_builtin");
});

newBuiltinModule("types", (m) => {
  m.FunctionType = m.LambdaType = T.function;
  m.MethodType = T.method;
  m.BuiltinFunctionType = m.BuiltinMethodType = T.builtin_function_or_method;
  m.GeneratorType = T.generator;
  m.CoroutineType = T.coroutine;
  m.ModuleType = T.module;
  m.NoneType = T.NoneType;
  m.NotImplementedType = T.NotImplementedType;
  m.EllipsisType = T.ellipsis;
  m.SimpleNamespace = Ty.SimpleNamespace;
  m.UnionType = Ty.unionType;
  m.GenericAlias = Ty.genericAliasType;
  m.CodeType = T.code;
  m.MappingProxyType = Ty.mappingproxy;
  m.GetSetDescriptorType = T.getset_descriptor;
  m.CellType = typeOf(Ty.newCell());
  // (CPython's own Python class, from lib/_pytypes.py; enum.py imports it)
  m.DynamicClassAttribute = importModule("_pytypes").DynamicClassAttribute;
  setattr(m.DynamicClassAttribute, "__module__", "types");
  // (and CPython's class-creation functions, Python there too: dataclasses.make_dataclass uses new_class)
  for (const n of ["new_class", "resolve_bases", "prepare_class", "get_original_bases"]) {
    m[n] = importModule("_pytypes")[n];
    setattr(m[n], "__module__", "types");
  }
  // (the runtime's own descriptor types, so that isinstance with these is true of them, as inspect needs)
  m.WrapperDescriptorType = (T as any).wrapper_descriptor;
  m.MethodDescriptorType = (T as any).method_descriptor;
  m.MemberDescriptorType = (T as any).member_descriptor;
  for (const n of ["MethodWrapperType", "ClassMethodDescriptorType", "FrameType", "TracebackType", "AsyncGeneratorType", "CapsuleType"]) {
    m[n] = Ty.builtinTypeFor(n, class {}, "types", () => raise(T.TypeError, `cannot create '${n}' instances`));
  }
  // A generator function whose generators may be awaited.
  fn(m, "coroutine", (f: any) => {
    if (typeof f !== "function") raise(T.TypeError, "types.coroutine() expects a callable");
    const w: any = (...a: any[]) => mark(f(...a));
    const mark = (g: any) => {
      if (g !== null && typeof g === "object" && g[Symbol.toStringTag] === "Generator") g.$awaitable = true;
      return g;
    };
    w.$kw = (pos: any[], names: string[], values: any[]) => mark(callKw(f, pos, names, values));
    w.$pyfn = true;
    for (const k of ["__name__", "__qualname__", "__module__", "__doc__"]) w[k] = f[k] ?? null;
    return w;
  });
});

// ------------------------------------------------------------------ _random: MT19937 exactly as CPython

// (the ASCII codes of the 16 hex digits, for getrandbits's buffer)
const HEX_DIGITS = Uint8Array.from([48, 49, 50, 51, 52, 53, 54, 55, 56, 57, 97, 98, 99, 100, 101, 102]);
export class MT {
  mt = new Uint32Array(624);
  mti = 625;
  initGenrand(s: number) {
    const mt = this.mt;
    mt[0] = s >>> 0;
    for (let i = 1; i < 624; i++) {
      const prev = mt[i - 1] ^ (mt[i - 1] >>> 30);
      mt[i] = (Math.imul(1812433253, prev) + i) >>> 0;
    }
    this.mti = 624;
  }
  initByArray(key: number[]) {
    this.initGenrand(19650218);
    const mt = this.mt;
    let i = 1, j = 0;
    const n = 624, len = Math.max(1, key.length);
    for (let k = Math.max(n, len); k; k--) {
      const prev = mt[i - 1] ^ (mt[i - 1] >>> 30);
      mt[i] = ((mt[i] ^ Math.imul(prev, 1664525)) + (key[j] ?? 0) + j) >>> 0;
      i++;
      j++;
      if (i >= n) {
        mt[0] = mt[n - 1];
        i = 1;
      }
      if (j >= len) j = 0;
    }
    for (let k = n - 1; k; k--) {
      const prev = mt[i - 1] ^ (mt[i - 1] >>> 30);
      mt[i] = ((mt[i] ^ Math.imul(prev, 1566083941)) - i) >>> 0;
      i++;
      if (i >= n) {
        mt[0] = mt[n - 1];
        i = 1;
      }
    }
    mt[0] = 0x80000000;
    this.mti = 624;
  }
  genrand(): number {
    const mt = this.mt;
    if (this.mti >= 624) {
      let kk = 0;
      const mag = (y: number) => (y & 1 ? 0x9908b0df : 0);
      for (; kk < 624 - 397; kk++) {
        const y = (mt[kk] & 0x80000000) | (mt[kk + 1] & 0x7fffffff);
        mt[kk] = mt[kk + 397] ^ (y >>> 1) ^ mag(y);
      }
      for (; kk < 623; kk++) {
        const y = (mt[kk] & 0x80000000) | (mt[kk + 1] & 0x7fffffff);
        mt[kk] = mt[kk + (397 - 624)] ^ (y >>> 1) ^ mag(y);
      }
      const y = (mt[623] & 0x80000000) | (mt[0] & 0x7fffffff);
      mt[623] = mt[396] ^ (y >>> 1) ^ mag(y);
      this.mti = 0;
    }
    let y = mt[this.mti++];
    y ^= y >>> 11;
    y ^= (y << 7) & 0x9d2c5680;
    y ^= (y << 15) & 0xefc60000;
    y ^= y >>> 18;
    return y >>> 0;
  }
  random(): number {
    const a = this.genrand() >>> 5, b = this.genrand() >>> 6;
    return (a * 67108864.0 + b) * (1.0 / 9007199254740992.0);
  }
  seed(x: any) {
    let v: bigint;
    // (an int subclass, an IntEnum's member say, is its own value, as CPython's PyLong_Check: not its hash, which is
    // another number below 0 and from 2^61 - 1 up; NumPy's integers and bools, ints only here, are hashed as there)
    if (isinstance(x, T.int) && lookupType(typeOf(x), "_pyjs_numpy_scalar") !== true) x = O.index(x);
    // seed(None): 256 bits of os.urandom, as CPython (it was the clock)
    if (x === null || x === undefined) v = [...(require("crypto").randomBytes(32) as Uint8Array)].reduce((a, b) => (a << 8n) | BigInt(b), 0n);
    else if (O.isPyInt(x)) v = BigInt(x);
    // (anything else, a float say: its hash cast to unsigned, as CPython's random_seed; the exact hash, never a
    // double's rounding of it: hash(1.5) is 2^60 + 1)
    else v = BigInt.asUintN(64, BigInt(O.hashExact(x)));
    if (v < 0n) v = -v;
    const key: number[] = [];
    do {
      key.push(Number(v & 0xffffffffn));
      v >>= 32n;
    } while (v > 0n);
    this.initByArray(key);
  }
  getrandbits(k: number, shown: string = String(k)): number | bigint {
    if (k < 0) raise(T.ValueError, "number of bits must be non-negative");
    if (k === 0) return 0;
    if (k <= 32) return this.genrand() >>> (32 - k);
    // (CPython's words, least significant first, the last one's top bits; made one int at once from their hex, not
    // OR-ed in one at a time, which copied the growing int at each word: k = 2^20 took 0.4 s. The hex digits go into
    // one byte buffer, decoded once: no string per word)
    const n = Math.ceil(k / 32);
    // (the buffer, k/4 bytes; its one-byte string, k/4; the int, k/8: 5/8 of a byte per bit at the peak, measured at
    // 0.9 with the buffer counted twice by node's accounting, so 1 byte per bit, admitted before any word is drawn)
    admitHeap(k, `getrandbits(${shown})`);
    const buf = new Uint8Array(2 + 8 * n);
    buf[0] = 48;
    buf[1] = 120;
    for (let i = 0, left = k; i < n; i++, left -= 32) {
      let w = this.genrand();
      if (left < 32) w >>>= 32 - left;
      for (let j = 2 + 8 * (n - 1 - i) + 7, e = j - 8; j > e; j--, w >>>= 4) buf[j] = HEX_DIGITS[w & 15];
    }
    return O.normBig(BigInt(new TextDecoder("latin1").decode(buf)));
  }
}

// _random.Random's instances: the generator behind a `$` name, so an attribute a subclass's instance sets (`mt`,
// `random`) is the instance's own, never the runtime's.
export class PyRandom {
  // (a class over it adds no JS layout: bases together, and __class__ assignment; object.ts's objectType)
  static $joins = true;
  $g = new MT();
}
newBuiltinModule("_random", (m) => {
  // (random_seed's argument: one, positional; none is None)
  const seed = (r: PyRandom, what: string, args: any[]): null => {
    if (args.length > 1) raise(T.TypeError, `${what} expected at most 1 argument, got ${args.length}`);
    r.$g.seed(args.length ? args[0] : null);
    return null;
  };
  // (made with an all-zero state, then seeded by __init__, as CPython's PyType_GenericNew and random_init: a subclass
  // whose __init__ never seeds draws zeros, as there. One word of the zeroed state is index 0, not "never seeded")
  const make = (cls: any): PyRandom => {
    const r = new PyRandom();
    r.$g.mti = 0;
    if (cls !== RandomType) Object.setPrototypeOf(r, cls.$ctor!.prototype);
    return r;
  };
  const RandomType = Ty.builtinTypeFor("Random", PyRandom, "_random", (...args: any[]) => {
    const r = make(RandomType);
    seed(r, "Random", args);
    return r;
  });
  (RandomType as any).$tpName = "_random.Random";
  Ty.subclassable(RandomType, PyRandom);
  Ty.allocator(RandomType, (cls: any, ..._args: any[]) => make(cls), (pos) => make(pos[0]));
  const noKeywords = (names: string[]) => {
    if (names.length) raise(T.TypeError, "Random() takes no keyword arguments");
  };
  (RandomType as any).$kw = (pos: any[], names: string[], _values: any[]) => (noKeywords(names), RandomType(...pos));
  // (the methods' own help, CPython's __doc__ and __text_signature__)
  const documented = (f: any, signature: string, doc: string) => ((f.__text_signature__ = signature), (f.__doc__ = doc), f);
  const init = Ty.method(RandomType, "__init__", (r: PyRandom, ...args: any[]) => seed(r, "Random", args));
  (init as any).$kw = (pos: any[], names: string[], _values: any[]) => (noKeywords(names), init(...pos));
  documented(Ty.method(RandomType, "seed", (r: PyRandom, ...args: any[]) => seed(r, "seed", args)), "($self, n=None, /)",
    "seed([n]) -> None.\n\nDefaults to use urandom and falls back to a combination\nof the current time and the process identifier.");
  // (a wrong count named as CPython's METH_O and METH_NOARGS do, "Random.random() takes no arguments")
  const counted = (name: string, signature: string, doc: string, f: any) => documented(Ty.method(RandomType, name, f, null, undefined, `Random.${name}`), signature, doc);
  counted("random", "($self, /)", "random() -> x in the interval [0, 1).", (r: PyRandom) => O.mkfloat(r.$g.random()));
  // (k an index, as CPython's uint64_t argument: a float or a str a TypeError, a negative one or one past 64 bits a
  // ValueError or OverflowError in its words; a large one a MemoryError, getrandbits's admission)
  counted("getrandbits", "($self, k, /)", "getrandbits(k) -> x.  Generates an int with k random bits.", (r: PyRandom, k: any) => {
    const i = O.index(k);
    if (i < 0) raise(T.ValueError, "Cannot convert negative int");
    if (BigInt(i) >= 1n << 64n) raise(T.OverflowError, "Python int too large for C uint64_t");
    return r.$g.getrandbits(Number(i), String(i));
  });
  // (random_getstate and random_setstate: a flat tuple of the 624 words and the index, checked whole before any of the
  // state changes; a word is a C unsigned long, its low 32 bits kept)
  counted("getstate", "($self, /)", "getstate() -> tuple containing the current state.", (r: PyRandom) => tuple([...r.$g.mt, r.$g.mti]));
  counted("setstate", "($self, state, /)", "setstate(state) -> None.  Restores generator state.", (r: PyRandom, st: any) => {
    if (!isinstance(st, T.tuple)) raise(T.TypeError, "state vector must be a tuple");
    if (st.length !== 625) raise(T.ValueError, "state vector is the wrong size");
    const mt = new Uint32Array(624);
    for (let i = 0; i < 624; i++) {
      const x = unbox(st[i]);
      // (a NumPy integer, an int only here, is refused as there)
      if (!O.isPyInt(x) || lookupType(typeOf(st[i]), "_pyjs_numpy_scalar") === true) raise(T.TypeError, "an integer is required");
      const w = BigInt(x);
      if (w < 0n) raise(T.OverflowError, "can't convert negative value to unsigned int");
      if (w >= 1n << 64n) raise(T.OverflowError, "Python int too large to convert to C unsigned long");
      mt[i] = Number(w & 0xffffffffn);
    }
    const at = BigInt(O.index(st[624]));
    if (at >= 1n << 63n || at < -(1n << 63n)) raise(T.OverflowError, "Python int too large to convert to C long");
    if (at < 0n || at > 624n) raise(T.ValueError, "invalid state");
    r.$g.mt = mt;
    r.$g.mti = Number(at);
    return null;
  });
  RandomType.$dict.set("__doc__", "Random() -> create a random number generator with its own internal state.");
  m.__doc__ = "Module implements the Mersenne Twister random number generator.";
  m.Random = RandomType;
});

// ------------------------------------------------------------------ _weakref, gc

// Weak references use JS WeakRef; callbacks run from a FinalizationRegistry,
// i.e. some time after the referent is collected.
export class PyWeakRef {
  w: WeakRef<any>;
  h: number | undefined;
  constructor(o: any, public cb: any) {
    this.w = new WeakRef(o);
  }
}
const weakable = (o: any) => (o !== null && typeof o === "object" && (hasInstanceDictLocal(o) || o instanceof O.PySet)) || (typeof o === "function");
// (an instance of a class made from list has weak references, one made from tuple has none, as CPython's)
const hasInstanceDictLocal = (o: any): boolean => o.$cls !== undefined && o.$cls.$ctor !== null && !o.$cls.$mro.includes(T.tuple);
const registry = new FinalizationRegistry((r: PyWeakRef) => {
  if (r.cb !== null && r.cb !== undefined) {
    try {
      callObj(r.cb, [r]);
    } catch {
      // ignored, as CPython prints and ignores
    }
  }
});
newBuiltinModule("_weakref", (m) => {
  const ref = Ty.builtinTypeFor("weakref.ReferenceType", PyWeakRef, "weakref", (o: any, cb: any = null) => {
    if (!weakable(o)) raise(T.TypeError, `cannot create weak reference to '${typeName(o)}' object`);
    const r = new PyWeakRef(o, cb);
    // the registry holds r until o dies: without a callback there is nothing
    // to run, and registering would leak every temporary ref to a long-lived
    // object (WeakSet.__contains__ makes one per isinstance check on an ABC)
    if (cb !== null && cb !== undefined) registry.register(o, r);
    return r;
  });
  (ref as any).$name = "ReferenceType";
  Ty.method(ref, "__call__", (r: PyWeakRef) => r.w.deref() ?? null);
  Ty.method(ref, "__repr__", (r: PyWeakRef) => {
    const o = r.w.deref();
    return o === undefined ? `<weakref at 0x${O.id(r).toString(16)}; dead>` : `<weakref at 0x${O.id(r).toString(16)}; to '${typeName(o)}' at 0x${O.id(o).toString(16)}>`;
  });
  Ty.getset(ref, "__callback__", (r: PyWeakRef) => r.cb ?? null);
  // as in CPython: live refs compare (and hash) by their referents, so that
  // WeakSet/WeakKeyDictionary lookups with a fresh ref (abc's caches) hit
  const sameRef = (r: PyWeakRef, o: any) => {
    if (!(o instanceof PyWeakRef)) return NotImplemented;
    const a = r.w.deref(), b = o.w.deref();
    return a === undefined || b === undefined ? r === o : O.eqBool(a, b);
  };
  Ty.method(ref, "__eq__", sameRef);
  Ty.method(ref, "__ne__", (r: PyWeakRef, o: any) => {
    const v = sameRef(r, o);
    return v === NotImplemented ? v : !v;
  });
  Ty.method(ref, "__hash__", (r: PyWeakRef) => {
    if (r.h === undefined) {
      const o = r.w.deref();
      if (o === undefined) raise(T.TypeError, "weak object has gone away");
      r.h = O.hashExact(o);
    }
    return r.h;
  });
  m.ref = ref;
  m.ReferenceType = ref;
  fn(m, "getweakrefcount", (_o: any) => 0);
});
newBuiltinModule("gc", (m) => {
  let enabled = true;
  fn(m, "enable", () => ((enabled = true), null));
  fn(m, "disable", () => ((enabled = false), null));
  fn(m, "isenabled", () => enabled);
  fn(m, "collect", (_gen: any = 2) => {
    const g = (globalThis as any).gc;
    if (typeof g === "function") g();
    return 0;
  });
  fn(m, "get_count", () => tuple([0, 0, 0]));
  fn(m, "get_threshold", () => tuple([700, 10, 10]));
  fn(m, "set_threshold", (..._a: any[]) => null);
  fn(m, "is_tracked", (_o: any) => false);
  fn(m, "get_referrers", (..._a: any[]) => []);
  m.garbage = [];
  m.callbacks = [];
});

// ------------------------------------------------------------------ the working directory
// Node's worker threads (the Jupyter kernel runs Python in one) cannot chdir,
// so there os.chdir keeps a virtual working directory that relative paths
// resolve against.
let virtualCwd: string | null = null;
const cwd = (): string => virtualCwd ?? process.cwd();
/** `p` as seen from the folder `base`, as text only (what the system does with "..", links and a last "/" stays the
 * system's). On Windows a path with a drive (C:\a, C:/a) or a share (\\server\a) is whole as it is; one that begins
 * with a single separator is on base's drive; "C:a" is in base where that is on C:, else in
 * that drive's own current folder, which the system knows. */
export function fromFolder(base: string, p: string, windows: boolean = process.platform === "win32"): string {
  if (windows) {
    // ("C:a" with base on C: is in base)
    if (/^[A-Za-z]:(?![\\/])/.test(p) && /^(?:\\\\\?\\)?([A-Za-z]:)/.exec(base)?.[1].toLowerCase() === p.slice(0, 2).toLowerCase()) return p.length === 2 ? base : fromFolder(base, p.slice(2), true);
    if (/^(?:[A-Za-z]:|[\\/]{2})/.test(p)) return p;
    // (Windows takes a path that begins \\?\ to the letter: no "/" separates there, and no ".." is worked out. Its drive, or its
    //  server and share, stay, whatever p says)
    const top = /^\\\\\?\\(?:UNC\\[^\\]+\\[^\\]+|[^\\]+)/i.exec(base)?.[0];
    if (top !== undefined) return top + require("path").win32.normalize("\\" + (/^[\\/]/.test(p) ? p : base.slice(top.length) + "\\" + p).replace(/^[\\/]+/, ""));
    if (/^[\\/]/.test(p)) return (/^[A-Za-z]:|^[\\/]{2}[^\\/]+[\\/]+[^\\/]+/.exec(base)?.[0] ?? "") + p;
    return base.replace(/[\\/]$/, "") + "/" + p;
  }
  return p.startsWith("/") ? p : base.replace(/\/$/, "") + "/" + p;
}
const atCwd = (p: any): any => (virtualCwd !== null && typeof p === "string" ? (p === "." || p === "" ? virtualCwd : fromFolder(virtualCwd, p)) : p);
const pathAt = (p: any): any => (confineRoots === null ? atCwd(p) : confined(atCwd(p)));
// (a name that isn't UTF-8, its odd bytes as os.fsdecode's surrogates: the bytes themselves, which node would write as
// U+FFFD, one file for all such names. A browser's names are strings)
const ODD_NAME = /[\udc80-\udcff]/u;
const at = (p: any): any => {
  const q = pathAt(p);
  if (typeof q !== "string" || !ODD_NAME.test(q) || typeof require("fs").seekFd === "function") return q;
  const B = (globalThis as any).Buffer;
  return B.concat(q.split(/([\udc80-\udcff]+)/u).map((t: string, i: number) => (i % 2 ? B.from([...t].map((c) => c.charCodeAt(0) - 0xdc00)) : B.from(t))));
};

// ------------------------------------------------------------------ confinement (`notebook run --confine`)
// A run confined to its roots (an agent's Delegate task: its work folder and its run's temporary folder).  Every path
// the program names (open(), os, the importer, file-once writes, zoneinfo's reads: all of them come through at()) is
// walked one component at a time from "/", by lstat, before anything is opened, created or removed:
//   - inside a root, a symbolic link anywhere in the path is refused (the program can't make one, so one there was
//     planted), and so is a last component that is neither a directory nor a regular file (a FIFO, a device), or a
//     regular file with more than one link (a hard link may be the same file as one outside);
//   - outside the roots (the folders above them, as /var is a link on macOS) a link is followed, by realpath;
//   - the path's end, existing or not, must lie within a root, compared by whole components (a root /a/work holds
//     /a/work/x, never /a/work2).
// A path that doesn't exist yet is checked against its deepest existing ancestor.  Refused: a PermissionError.  The
// roots are set once, by the host, before any Python runs (setConfine: the first setting wins, and none can be
// removed); with none set nothing here runs, as everywhere else.  While confined, the per-user compile cache is off
// (src/compile.ts isConfined): it would be a module cache the program can write.
let confineRoots: string[] | null = null;
export function setConfine(roots: string[]): void {
  if (confineRoots !== null) return; // (the first host setting wins)
  const fs = require("fs");
  // (a root that can't be resolved, or "/", confines to nothing: every path refused)
  confineRoots = roots.flatMap((r) => { try { const q = fs.realpathSync(r); return q === "/" ? [] : [q.replace(/\/+$/, "")]; } catch { return []; } });
}
export const isConfined = (): boolean => confineRoots !== null;
const refuse = (p: string): never => { throw Object.assign(new Error(`Requires access to "${p}", outside the folders this run may use`), { code: "ERR_ACCESS_DENIED" }); };
// (the descriptors a confined program may use: the standard three, and those os.open opened here through a checked
// path; one admission for every entry point that takes a descriptor (_fs, open(), os.read and the rest): any other
// number the process holds, inherited or the runtime's own, is refused, and so is anything else that isn't a path)
const checkedFds = new Set<number>();
// (os.open's flags are Linux's numbers, as this os module names them (O_CREAT is 64), CPython's on Linux; a host
// whose own numbers differ (on macOS O_CREAT is 0x200, and 64 is O_ASYNC there) gets its own number for each bit, and a
// bit this module doesn't name is EINVAL, never passed on.  O_CLOEXEC has no number in node's table: node's descriptors
// are close-on-exec already)
const LINUX_OPEN_FLAGS: [number, string][] = [[1, "O_WRONLY"], [2, "O_RDWR"], [64, "O_CREAT"], [128, "O_EXCL"], [512, "O_TRUNC"], [1024, "O_APPEND"], [2048, "O_NONBLOCK"], [65536, "O_DIRECTORY"], [131072, "O_NOFOLLOW"], [524288, "O_CLOEXEC"]];
// (Windows' numbers, as CPython's os has them there. Every file is written as its bytes are, so O_TEXT asks for nothing, as O_BINARY;
// node opens no descriptor that a child inherits, O_NOINHERIT; O_TEMPORARY is asked for where node's numbers are the C library's: tempFiles)
const WINDOWS_OPEN_FLAGS: [number, string][] = [[1, "O_WRONLY"], [2, "O_RDWR"], [8, "O_APPEND"], [16, ""], [32, ""], [64, "O_TEMPORARY"], [128, ""], [256, "O_CREAT"], [512, "O_TRUNC"], [1024, "O_EXCL"], [4096, ""], [16384, ""], [32768, ""]];
export function hostOpenFlags(fl: number, c: Record<string, number | undefined>, windows = false): number {
  let out = 0, rest = fl;
  for (const [bit, name] of windows ? WINDOWS_OPEN_FLAGS : LINUX_OPEN_FLAGS) {
    if (!(fl & bit)) continue;
    rest &= ~bit;
    if (name === "O_CLOEXEC" || name === "") continue;
    if (name === "O_TEMPORARY") {
      if (c.O_CREAT === 256) out |= bit;
      continue;
    }
    const v = c[name];
    if (typeof v !== "number") throw Object.assign(new Error("EINVAL"), { code: "EINVAL", errno: -22 });
    out |= v;
  }
  if (rest) throw Object.assign(new Error("EINVAL"), { code: "EINVAL", errno: -22 });
  return out;
}
export const fdAdmitted = (fd: number): boolean => Number.isInteger(fd) && fd >= 0 && (fd <= 2 || checkedFds.has(fd));
function confined(p: any): any {
  if (typeof p === "number") return fdAdmitted(p) ? p : refuse(`descriptor ${p}`);
  if (typeof p !== "string") return refuse(String(p).slice(0, 80));
  return confinedPath(confineRoots!, cwd(), p);
}
/** `p` (relative to `base`) as the path to use, or a refusal (an Error with code ERR_ACCESS_DENIED), under `roots`
 * (real paths): the check above, also the host's own for the notebook file `notebook run --confine` reads and writes. */
export function confinedPath(roots: string[], base: string, p: string): string {
  const fs = require("fs"), path = require("path");
  const inRoot = (x: string) => roots.some((r) => x === r || x.startsWith(r + "/"));
  const comps = path.resolve(base, p).split("/").filter(Boolean);
  let cur = "", follows = 0;
  for (let i = 0; i < comps.length; i++) {
    const next = cur + "/" + comps[i];
    // (a folder above a root, on the root's own path: real by construction, a root being a realpath; not looked at,
    // since a sandbox around this process may not let it be: Deno allows only the roots themselves)
    if (roots.some((r) => r.startsWith(next + "/"))) { cur = next; continue; }
    let st: any;
    try { st = fs.lstatSync(next); } catch (e: any) {
      if (e?.code !== "ENOENT") return refuse(p);
      // (the rest doesn't exist: no link can be in it; its deepest existing ancestor, cur, was checked)
      const end = [next, ...comps.slice(i + 1)].join("/");
      return inRoot(end) ? end : refuse(p);
    }
    if (st.isSymbolicLink()) {
      if (inRoot(next) || ++follows > 40) return refuse(p);
      let real: string;
      try { real = fs.realpathSync(next); } catch { return refuse(p); }
      cur = real === "/" ? "" : real;
      continue;
    }
    if (inRoot(next) && !st.isDirectory()) {
      if (!st.isFile() || st.nlink > 1) return refuse(p);
      if (i < comps.length - 1) return refuse(p); // (a file in the middle of a path)
    }
    cur = next;
  }
  const end = cur || "/";
  return inRoot(end) ? end : refuse(p);
}
// (open(F, M).write(S)'s native step, file-once.ts, opens the path _fs would)
export const hostPath = (p: string): any => at(p);
// (a path as this working directory resolves it: the importer's too,
// compile.ts, so that sys.path's relative entries follow os.chdir)
export const cwdPath = (p: string): string => pathAt(p);
function chdir(p: string) {
  try {
    process.chdir(pathAt(p));
    if (virtualCwd !== null) virtualCwd = process.cwd();
  } catch (e: any) {
    if (e?.code !== "ERR_WORKER_UNSUPPORTED_OPERATION") throw e;
    const fs = require("fs"), path = require("path");
    const d = path.resolve(cwd(), p);
    if (!fs.statSync(d).isDirectory()) throw Object.assign(new Error(`ENOTDIR: not a directory, chdir '${p}'`), { code: "ENOTDIR", errno: -20 });
    virtualCwd = d;
  }
}

// _fs.read_nofollow's ceiling: the largest read the replay layer makes (one
// entry's cap, lib/_sbdata.py ENTRY_CAP); a fixed native bound, not Python's
const READ_NOFOLLOW_MAX = 50_000_000;

// The data replay layer's root (_fs.data_root): set once by the host before
// any Python runs (the CLI: --data-root DIR, else its starting directory),
// as a realpath; null on a host that sets none.
let dataRoot: string | null = null;
let dataRootSet = false;
export function setDataRoot(dir: string): void {
  if (dataRootSet) return; // (the first host setting wins)
  dataRootSet = true;
  // (a root that can't be resolved, e.g. Deno without --allow-read, is no
  // root: replay then misses with "no data root on this host", and the
  // program still runs)
  try {
    dataRoot = require("fs").realpathSync(dir);
  } catch {
    dataRoot = null;
  }
}

// ------------------------------------------------------------------ _fs (backs open() in lib/_pyjs_open.py)

/** An error's errno, a number of Python's. Node's own are the host's, negative; but on Windows libuv's (-4058 for ENOENT), so there it is
 * the code's: the number lib/errno.py has, and access denied is EACCES, as Windows' C library has it. */
const WINDOWS_ERRNO: Record<string, number> = {
  EPERM: 13, ENOENT: 2, EIO: 5, ENXIO: 6, EBADF: 9, EAGAIN: 11, ENOMEM: 12, EACCES: 13, EBUSY: 13, EEXIST: 17, EXDEV: 18, ENOTDIR: 20, EISDIR: 21,
  EINVAL: 22, EMFILE: 24, EFBIG: 27, ENOSPC: 28, ESPIPE: 29, EROFS: 30, EPIPE: 32, ENAMETOOLONG: 36, ENOTEMPTY: 39, ELOOP: 40,
};
export const errnoOf = (e: any): number => (Ty.WINDOWS ? WINDOWS_ERRNO[e?.code] ?? 0 : e?.errno ? -e.errno : 0);

export const { fileCode } = Ty;
// The Python exception for a failed read or write of a file (_fs's, open()'s), and for the import system's read of a
// module's source (src/compile.ts, as fsOSError): a file it finds but can't read raises what open() raises on it
export const oserr = (e: any, path: string): never => {
  // (an exception the file system raised as Python's own, a Stop's KeyboardInterrupt in a Terminal command: as it is)
  if (e?.$cls !== undefined) throw e;
  if (e?.name === "NotCapable" || e?.name === "PermissionDenied" || e?.code === "ERR_ACCESS_DENIED") throw markRaised(callObj(T.PermissionError, [13, String(e.message).split("\n")[0], path]));
  const code = Ty.fileCode(e.code);
  const cls = code === "ENOENT" ? T.FileNotFoundError : code === "EISDIR" ? T.IsADirectoryError : code === "EACCES" ? T.PermissionError : code === "EEXIST" ? T.FileExistsError : T.OSError;
  // (CPython's strerror, as os's own errors give it: "Is a directory", not node's message)
  throw markRaised(callObj(cls, [code === e.code ? errnoOf(e) : 13, code === "ENOENT" ? "No such file or directory" : STRERROR[code] ?? String(e.message), path]));
};

// (the CLI's descriptors are the host's; their positions are kept here, as node has no lseek: reads and writes at the
// position, an O_APPEND descriptor's writes at the end, as the kernel puts them: os.open's, and open()'s of one of them)
interface FdPos { pos: number; append: boolean }
const cliPos = new Map<number, FdPos>();

// open()'s files that can write (lib/_pyjs_open.py's FileIO): each holds a descriptor from its open to its close, or
// until it is collected, as CPython's do, so a rename, a removal or a change of permissions leaves it its file (#14444).
// A program that drops thousands of them before any is collected would run out of descriptors: past HELD_MAX, the one used
// longest ago is closed while its path still names its file, and opened again at its next use
interface HeldFile {
  fd: number;
  path: any;
  flags: number;
  key: [number, number, number] | null; // (device, inode, permissions; null for what isn't a regular file)
  at: FdPos | null; // (null: a stream, no position)
  seq: boolean; // (a descriptor another program or the host opened: its position is the kernel's until a seek)
  lent: boolean;
  owner: WeakRef<any>;
  own: boolean; // (collected unclosed, it closes its descriptor: false with closefd=False, and once that is closed)
}
// (below the 1024 a system usually gives a program; Node raises its own to the most allowed)
const HELD_MAX = 800;
const heldFiles = new Map<number, HeldFile>();
const heldOpen = new Set<number>(); // (the handles with a descriptor that may be closed and opened again, by last use)
let nextHeld = 1;
const heldLent = new Set<HeldFile>(); // (the files on a descriptor the program gave)
// (nothing is raised here, between cells: no code asked for it)
const heldGone = new FinalizationRegistry<number>((h) => { try { letGo(h, heldFiles.get(h)?.own ?? false); } catch {} });
// (descriptor fd is closed: a file still on it closes nothing when it is collected, as the number may be another file's by
// then)
function fdGone(fd: number): void {
  for (const f of heldLent) if (f.fd === fd) f.own = false;
}
// (Windows' O_TEMPORARY, tempfile's: the system removes the file with its last handle, where node hands it the flag, libuv's
// UV_FS_O_TEMPORARY. Where it doesn't (a program made by Bun may not), the file is removed here after its descriptor is closed, or
// when the program ends, and only while its name is still that very file's, by its number and its volume's: another file made
// under the name since then stays)
interface TempFile { path: string; ino: bigint; dev: bigint }
const tempFiles = new Map<number, TempFile>();
const sameFile = (a: { ino: bigint; dev: bigint }, b: { ino: bigint; dev: bigint }): boolean => a.ino === b.ino && a.dev === b.dev;
let tempAtExit = false;
function tempGone(fd: number): void {
  const t = tempFiles.get(fd), fs = require("fs");
  if (t === undefined) return;
  tempFiles.delete(fd);
  try {
    if (sameFile(fs.lstatSync(t.path, { bigint: true }), t)) fs.unlinkSync(t.path);
  } catch {}
}
function letGo(h: number, close: boolean): any {
  const f = heldFiles.get(h);
  heldFiles.delete(h);
  heldOpen.delete(h);
  if (f !== undefined) heldLent.delete(f);
  if (f === undefined || f.fd < 0 || (f.lent && !close)) return null;
  if (f.lent) fdGone(f.fd);
  cliPos.delete(f.fd);
  checkedFds.delete(f.fd);
  require("fs").closeSync(f.fd);
  tempGone(f.fd);
  return null;
}
// (lib/_pyjs_open.py's _waiting: writes what waits in a file's buffers, before its descriptor is put away and its path may
// come to name another file or none)
let heldWaiting: any = null;
// (lib/_pyjs_open.py's _touching: os cuts a file that a program's unclosed files may have written, as CPython's reference
// counting has closed the dropped ones by then: (its (device, inode), None before and the size it is cut to after, the
// descriptor given, null for os.open's O_TRUNC). What was cut and not told would be written again when the program ends)
let heldTouching: any = null;
function touching<R>(st: any, fd: number | null, size: number, f: () => R): R {
  const key = heldTouching !== null && st?.isFile() ? tuple([st.dev, st.ino]) : null;
  if (key !== null && fd !== null) callObj(heldTouching, [key, null, fd]);
  const r = f();
  if (key !== null) callObj(heldTouching, [key, size, fd]);
  return r;
}
function lendDescriptors(most: number): void {
  const fs = require("fs");
  for (const h of heldOpen) {
    if (heldOpen.size <= most) return;
    const f = heldFiles.get(h)!;
    heldOpen.delete(h);
    let st: any;
    try {
      const o = f.owner.deref();
      if (o !== undefined && heldWaiting !== null) callObj(heldWaiting, [o]);
      st = fs.statSync(f.path);
    } catch { continue; } // (no name for it now, or its bytes can't be written: kept open)
    if (st.dev !== f.key![0] || st.ino !== f.key![1] || st.mode !== f.key![2]) continue;
    fs.closeSync(f.fd);
    f.fd = -1;
  }
}
function openHeld(path: any, flags: number): number {
  const fs = require("fs");
  if (heldOpen.size >= HELD_MAX) lendDescriptors(HELD_MAX - 1);
  try {
    return fs.openSync(path, flags, 0o666);
  } catch (e: any) {
    if ((e?.code !== "EMFILE" && e?.code !== "ENFILE") || heldOpen.size === 0) throw e;
    lendDescriptors(heldOpen.size >> 1);
    return fs.openSync(path, flags, 0o666);
  }
}
function heldFile(h: any): HeldFile {
  const n = Number(h), f = heldFiles.get(n);
  if (f === undefined) throw Object.assign(new Error("EBADF"), { code: "EBADF", errno: -9 });
  if (f.fd < 0) {
    const fs = require("fs"), c = fs.constants;
    const fd = openHeld(f.path, f.flags & ~(c.O_CREAT | c.O_EXCL | c.O_TRUNC));
    const st = fs.fstatSync(fd);
    if (st.dev !== f.key![0] || st.ino !== f.key![1]) {
      fs.closeSync(fd);
      throw Object.assign(new Error("EBADF"), { code: "EBADF", errno: -9 });
    }
    f.fd = fd;
    heldOpen.add(n);
  } else if (heldOpen.size > HELD_MAX / 2 && heldOpen.delete(n)) heldOpen.add(n);
  return f;
}
// (a failed read or write of an open file: no name in it, as CPython's)
const fderr = (e: any): never => {
  if (e?.$cls !== undefined) throw e;
  if (e?.memory) raise(T.MemoryError);
  if (e?.name === "NotCapable" || e?.name === "PermissionDenied" || e?.code === "ERR_ACCESS_DENIED") throw markRaised(callObj(T.PermissionError, [13, String(e.message).split("\n")[0]]));
  if (e?.code === undefined || e.errno === undefined) throw e;
  throw markRaised(callObj(e.code === "EACCES" || e.code === "EPERM" ? T.PermissionError : T.OSError, [errnoOf(e), STRERROR[e.code] ?? String(e.message)]));
};

newBuiltinModule("_fs", (m) => {
  const fs = require("fs");
  const shim = typeof fs.seekFd === "function";
  // (the file a path names, (device, inode), or None)
  fn(m, "ident", (path: any) => {
    try {
      const st = fs.statSync(at(typeof path === "string" ? path : unbox(path)));
      return tuple([st.dev, st.ino]);
    } catch (e: any) {
      if (e?.$cls !== undefined) throw e;
      return null;
    }
  });
  // (a file read whole at its open, as a reader looks at it again, lib/_pyjs_open.py's _renew: its path from the root,
  // so that a later chdir changes nothing, its (device, inode), its size, and what tells that it has been written since:
  // null while it was written so lately that another write may leave it the same time. Null in the browser, whose open()
  // to read asks for no stat, test/open-stream.test.ts: there a reader has what the file held at its open)
  // And when it was made, a file that replaced the replaced one often having the first's inode again (undefined births:
  // not asked yet; false where a stat gives the time of the last change for it, as libuv does without statx)
  let lately: { path: string; st: any } | null = null, births: boolean | undefined;
  const born = (st: any): number => {
    if (births === undefined) {
      try {
        const own = fs.statSync(process.execPath);
        births = own.birthtimeMs !== own.ctimeMs;
      } catch {
        births = false;
      }
    }
    return births ? st.birthtimeMs : 0;
  };
  fn(m, "look", (path: any) => {
    if (typeof fs.seekFd === "function") return null;
    try {
      if (typeof path !== "string") path = unbox(path);
      // (open_stream, just before at an open, has asked the same)
      const st = lately !== null && lately.path === path ? lately.st : fs.statSync(at(path));
      lately = null;
      if (!st.isFile()) return null;
      const { size, mtimeMs: ms } = st, ago = Date.now() - ms;
      const recent = size <= 1 << 20 && ago > -20 && ago < 20;
      return tuple([fromFolder(cwd(), path), `${st.dev}:${st.ino}`, size, recent ? null : `${size}:${ms}`, born(st)]);
    } catch {
      return null;
    }
  });
  // (the bytes of a buffer, asked for as CPython's y* argument is: contiguous, of a class's own __buffer__(0))
  fn(m, "buffer_bytes", (x: any) => {
    const [b, release] = O.bytesHooks.take(x) ?? raise(T.TypeError, `a bytes-like object is required, not '${typeName(x)}'`);
    try {
      return new PyBytes(b.slice());
    } finally {
      release();
    }
  });
  // (s's size in UTF-8; -1 when a lone surrogate leaves it none)
  fn(m, "utf8_size", (s: string) => {
    let n = s.length;
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      if (c < 0x80) continue;
      if (c < 0x800) n += 1;
      else if (c < 0xd800 || c > 0xdfff) n += 2;
      else if (c < 0xdc00 && i + 1 < s.length && (s.charCodeAt(i + 1) & 0xfc00) === 0xdc00) (n += 2), i++;
      else return -1;
    }
    return n;
  });
  const op = (name: string, f: (h: HeldFile, ...a: any[]) => any) =>
    fn(m, name, (h: any, ...a: any[]) => {
      try {
        return f(heldFile(h), ...a);
      } catch (e: any) {
        return fderr(e);
      }
    });
  // (file opened as mode says, owner the Python file that has it, own whether it closes a descriptor given to it: its handle, whether it seeks, whether it is a terminal,
  // and its (device, inode), None for what isn't a regular file)
  fn(m, "hold", (file: any, mode: string, owner: any, own: any) => {
    if (isinstance(file, T.str)) file = unbox(file);
    const lent = typeof file !== "string";
    try {
      const up = mode.includes("+"), k = mode.includes("r") ? "r" : mode.includes("w") ? "w" : mode.includes("a") ? "a" : "x";
      // (the browser's takes Linux's numbers)
      const c = shim ? { O_RDONLY: 0, O_WRONLY: 1, O_RDWR: 2, O_CREAT: 64, O_EXCL: 128, O_TRUNC: 512, O_APPEND: 1024 } : fs.constants;
      const flags = (up ? c.O_RDWR : k === "r" ? c.O_RDONLY : c.O_WRONLY) | (k === "r" ? 0 : c.O_CREAT | (k === "w" ? c.O_TRUNC : k === "a" ? c.O_APPEND : c.O_EXCL));
      const p = at(lent ? Number(O.index(file)) : file), B = (globalThis as any).Buffer;
      // (the path as the program wrote it, from the current folder: "link/../f" is the system's to follow, and "f/" to
      // refuse. A browser's has no links)
      const path = lent ? null : typeof p !== "string" ? (p[0] === 47 ? p : B.concat([B.from(cwd() + "/"), p])) : p === "" ? p : fromFolder(cwd(), p);
      if (shim && !lent && fs.existsSync(path) && fs.statSync(path).isDirectory()) throw Object.assign(new Error("EISDIR"), { code: "EISDIR", errno: -21 });
      // (opening to append or to update changes nothing yet, so a browser's file the document may not change is refused
      // here, as CPython's open is, not at a write that a dropped file never makes)
      if (shim && !lent && (k === "a" || (k === "r" && up)) && fs.existsSync(path)) fs.accessSync(path, 2);
      // (opened to update and not there: what the notebook waits for, as a read of a missing file is, fs.ts's readData)
      if (shim && !lent && k === "r" && !fs.existsSync(path)) fs.existsRead(path);
      const fd: number = lent ? p : openHeld(path, flags);
      if (shim && !lent) fs.holdFd(fd);
      let st: any = null;
      try {
        st = fs.fstatSync(fd);
        // (Windows' C library opens no folder; node does, to update too: as os.open below)
        if (process.platform === "win32" && !shim && !lent && st.isDirectory()) throw Object.assign(new Error("EISDIR"), { code: "EISDIR", errno: -4068 });
      } catch (e: any) {
        if (!shim && !lent) try { fs.closeSync(fd); } catch {}
        if (!shim || fd > 2) throw e; // (the page's standard streams have no stat)
      }
      // (a folder's descriptor is no file: the error names what open() was given, and closes nothing)
      if (lent && st !== null && st.isDirectory()) throw markRaised(callObj(T.IsADirectoryError, [21, "Is a directory", getattr(owner, "name")]));
      // (an os.open descriptor becomes a file's: as those opened here)
      if (shim && lent && st !== null && fd > 2) fs.holdFd(fd);
      const file1 = st !== null && st.isFile(), chr = st !== null && !!st.isCharacterDevice?.();
      const tty = chr && isatty(fd);
      const known = lent ? cliPos.get(fd) : undefined;
      // (opened to append, a descriptor starts at the end, whether its own writes append or not)
      if (known !== undefined && k === "a" && file1) known.pos = st.size;
      const h = nextHeld++;
      heldFiles.set(h, {
        fd, path, flags, lent, owner: new WeakRef(owner), own: O.truth(own), key: file1 ? [st.dev, st.ino, st.mode] : null, seq: lent && known === undefined,
        at: file1 || (chr && !tty) ? known ?? { pos: k === "a" || (lent && !shim) ? st.size : 0, append: k === "a" } : null,
      });
      if (file1 && !lent && !shim) heldOpen.add(h);
      heldGone.register(owner, h, owner);
      const f = heldFiles.get(h)!;
      if (lent) heldLent.add(f);
      if (shim && f.at !== null && k === "a") fs.seekFd(fd, 0, 2);
      return tuple([h, f.at !== null, tty, file1 ? tuple([st.dev, st.ino]) : null]);
    } catch (e: any) {
      return lent ? fderr(e) : oserr(e, file);
    }
  });
  fn(m, "on_put_away", (f: any) => {
    heldWaiting = f;
    return null;
  });
  fn(m, "on_touch", (f: any) => {
    heldTouching = f;
    return null;
  });
  // (a standard stream that is a file, read whole by open(0): closed; a page's stays)
  fn(m, "close_standard", (fd: any) => {
    if (shim) return null;
    try {
      fdGone(fd);
      fs.closeSync(fd);
    } catch (e: any) {
      return fderr(e);
    }
    return null;
  });
  fn(m, "unhold", (h: any, close: any) => {
    try {
      return letGo(Number(h), O.truth(close));
    } catch (e: any) {
      return fderr(e);
    }
  });
  // (its descriptor's number, asked for: the program's to use from now on, so it is never put away, and os's calls on it
  // share this file's position; as a descriptor the program gave, it is not closed again once the program has closed it)
  fn(m, "hfileno", (h: any) => {
    try {
      const f = heldFile(h);
      heldOpen.delete(Number(h));
      f.lent = true;
      heldLent.add(f);
      if (!shim) {
        checkedFds.add(f.fd);
        if (f.at !== null && !f.seq) cliPos.set(f.fd, f.at);
      }
      return f.fd;
    } catch (e: any) {
      return fderr(e);
    }
  });
  // (all of b at pos, or at the file's position; how much was written: less than all only when the rest failed)
  const put = (f: HeldFile, b: Uint8Array, pos: number | null): number => {
    let k = 0;
    while (k < b.length) {
      try {
        const n = fs.writeSync(f.fd, b, k, b.length - k, pos === null ? null : pos + k);
        if (!(n > 0)) throw Object.assign(new Error("EIO"), { code: "EIO", errno: -5 });
        k += n;
      } catch (e: any) {
        // (a pipe or a terminal that is full, its descriptor non-blocking: waited for, as a blocking one is)
        if (e?.code === "EAGAIN" && f.at === null) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 2);
        else if (k > 0) return k;
        else throw e;
      }
    }
    return k;
  };
  op("hwrite", (f, data: any) => {
    const b = O.bufferOf(data)!, c = f.at;
    // (no bytes: an appender's position stays too)
    if (b.length === 0) return 0;
    if (shim) return fs.writeSync(f.fd, b), b.length;
    const n = put(f, b, c === null || c.append || f.seq ? null : c.pos);
    if (c !== null) c.pos = c.append ? fs.fstatSync(f.fd).size : f.key === null ? 0 : c.pos + n;
    return n;
  });
  // (data at pos, the file's position as it was)
  op("hput", (f, data: any, pos: any) => {
    const b = O.bufferOf(data)!, o = Number(pos);
    if (shim) {
      const was = fs.seekFd(f.fd, 0, 1);
      fs.seekFd(f.fd, o, 0);
      try { fs.writeSync(f.fd, b); } finally { fs.seekFd(f.fd, was, 0); }
    } else put(f, b, o);
    return null;
  });
  // (at most n bytes from the position, -1: all that are left)
  op("hread", (f, n: any) => {
    const c = f.at, size = fs.fstatSync(f.fd).size, want = Number(n);
    const pos = shim ? fs.seekFd(f.fd, 0, 1) : c === null ? 0 : c.pos;
    // (a file of size 0 may still have bytes, as /proc's do)
    const most = want < 0 || want > size - pos ? Math.max(size - pos, want < 0 ? 4096 : Math.min(want, 4096)) : want;
    if (shim) return new PyBytes(fs.readFd(f.fd, most));
    const buf = new Uint8Array(most);
    const got = fs.readSync(f.fd, buf, 0, most, c === null || f.seq ? null : c.pos);
    if (c !== null && f.key !== null) c.pos += got;
    return new PyBytes(got === most ? buf : buf.slice(0, got));
  });
  op("hseek", (f, off: any, whence: any) => {
    if (f.at === null) throw Object.assign(new Error("ESPIPE"), { code: "ESPIPE", errno: -29 });
    const o = Number(off), w = Number(whence), c = f.at;
    if (w !== 0 && w !== 1 && w !== 2) throw Object.assign(new Error("EINVAL"), { code: "EINVAL", errno: -22 });
    // (the program may have closed its descriptor)
    if (f.lent && !shim) fs.fstatSync(f.fd);
    if (shim) return fs.seekFd(f.fd, o, w);
    if (f.key === null) return 0; // (a device, always at 0)
    if (w === 1 && o === 0) return c.pos;
    const to = o + (w === 0 ? 0 : w === 1 ? c.pos : fs.fstatSync(f.fd).size);
    if (to < 0 || !Number.isSafeInteger(to)) throw Object.assign(new Error("EINVAL"), { code: "EINVAL", errno: -22 });
    f.seq = false;
    return (c.pos = to);
  });
  op("htruncate", (f, size: any) => {
    const n = Number(size);
    if (n < 0) throw Object.assign(new Error("EINVAL"), { code: "EINVAL", errno: -22 });
    fs.ftruncateSync(f.fd, n);
    return null;
  });
  // (what tells that the file has been written since: its size and time of change. now: as the page has it, in a
  // workspace)
  op("stamp", (f, now: any = false) => {
    if (shim) return fs.stampFd(f.fd, O.truth(now));
    const st = fs.fstatSync(f.fd, { bigint: true });
    return `${st.size}:${st.mtimeNs}`;
  });
  fn(m, "read", (path: string) => {
    try {
      return new PyBytes(new Uint8Array((fs.readData ?? fs.readFileSync)(at(path))));
    } catch (e: any) {
      return oserr(e, path);
    }
  });
  // (open()'s reader for what has no end yet, a FIFO or a character device (a pipe, a terminal, /dev/stdin,
  // /dev/urandom), or such a descriptor (a socket's too): a host descriptor read as the bytes come, as CPython's
  // FileIO, never read whole at open, which waited for the writer to close or never ended (#6547). null for a
  // regular file, a directory, a block device or a path that isn't there, which open() reads whole, and raises for, as
  // before, and always in the browser, whose file system has none of these: no stat added to its open (#10952).
  // Else (fd, seekable, isatty, path): a terminal's descriptor is opened here and kept; a FIFO's here and closed at its
  // end; another device's (/dev/null, /dev/zero) by stream_open at the first read, from its real path as found here,
  // and closed at its end, so that an open() read to its end holds none, with no reference counting to close it
  // (#14002); a descriptor given is the caller's, counted while a file reads it)
  const ownFds = new Set<number>();
  const lentFds = new Map<number, number>();
  const isatty = (fd: number): boolean => { try { return require("tty").isatty(fd); } catch { return false; } };
  fn(m, "open_stream", (path: any) => {
    if (typeof fs.seekFd === "function") return null;
    if (typeof path !== "string" && typeof path !== "number") return null;
    let st: any;
    try {
      st = typeof path === "number" ? fs.fstatSync(at(path)) : fs.statSync(at(path));
    } catch {
      return null;
    }
    lately = typeof path === "string" ? { path, st } : null;
    const chr = !!st.isCharacterDevice?.();
    if (typeof path === "number") {
      if (!(chr || st.isFIFO?.() || st.isSocket?.())) return null;
      lentFds.set(path, (lentFds.get(path) ?? 0) + 1);
      const tty = chr && isatty(path);
      return tuple([path, chr && !tty, tty, null]);
    }
    // (a socket's path is not opened, as before: ENXIO)
    if (!(chr || st.isFIFO?.())) return null;
    try {
      fs.accessSync(at(path), fs.constants.R_OK);
      const fd = fs.openSync(at(path), "r");
      // (a FIFO's descriptor is opened here, waiting for a writer as CPython's open does, and closed at its end (path
      // given: the reader closes it there), as master's read whole at the open did: with no reference counting to close
      // a dropped file's, holding it past the end made a later open() wait (#14002))
      if (!chr) return (ownFds.add(fd), tuple([fd, false, false, path]));
      if (isatty(fd)) return (ownFds.add(fd), tuple([fd, false, true, null]));
      const real = fs.realpathSync(at(path));
      fs.closeSync(fd);
      return tuple([null, true, false, real]);
    } catch (e: any) {
      return oserr(e, path);
    }
  });
  // (nonblock: a FIFO's reopen after its end, for fileno(), returns at once, with no writer to wait for)
  fn(m, "stream_open", (path: string, nonblock: any = false) => {
    try {
      const fd = O.truth(nonblock) ? fs.openSync(at(path), fs.constants.O_RDONLY | fs.constants.O_NONBLOCK) : fs.openSync(at(path), "r");
      ownFds.add(fd);
      return fd;
    } catch (e: any) {
      return oserr(e, path);
    }
  });
  const streamFd = (fd: any): number => {
    if (typeof fd !== "number" || !(ownFds.has(fd) || lentFds.has(fd))) throw markRaised(callObj(T.OSError, [9, "Bad file descriptor"]));
    return fd;
  };
  // (at most n bytes, as they come: b"" only at the end, None when a non-blocking descriptor has none yet)
  fn(m, "read_fd", (fd: any, n: any) => {
    const f = streamFd(fd);
    const buf = new Uint8Array(Math.max(0, Math.min(Number(n), 1 << 26)));
    try {
      return new PyBytes(buf.slice(0, fs.readSync(f, buf, 0, buf.length, null)));
    } catch (e: any) {
      if (e?.$cls !== undefined) throw e;
      if (e?.code === "EAGAIN" || e?.code === "EWOULDBLOCK") return null;
      throw markRaised(callObj(T.OSError, [errnoOf(e), STRERROR[e?.code] ?? String(e?.message)]));
    }
  });
  // (done with a descriptor: an own one (lent false) closed; a lent one's count down, and closed if close
  // (closefd=True); a file of a descriptor another file owns never closes it for that one (#10952, round 2))
  fn(m, "close_fd", (fd: any, lent: any, close: any) => {
    const f = streamFd(fd);
    if (!O.truth(lent)) {
      ownFds.delete(f);
      close = true;
    } else {
      const k = lentFds.get(f)! - 1;
      if (k > 0 && !O.truth(close)) lentFds.set(f, k);
      else lentFds.delete(f);
    }
    if (O.truth(close)) {
      fdGone(f);
      try { fs.closeSync(f); } catch {}
      tempGone(f);
    }
    return null;
  });
  fn(m, "write", (path: string, data: any, append: any) => {
    try {
      const b = O.bufferOf(data)!;
      if (O.truth(append)) fs.appendFileSync(at(path), b);
      else fs.writeFileSync(at(path), b);
    } catch (e: any) {
      return oserr(e, path);
    }
    return null;
  });
  // (importlib.reload's source, about to run in a module's namespace: as an import's, loader.admit may refuse it. Its
  // bytes are read as an import reads them, so both name a source alike)
  fn(m, "admit_module", (name: any, path: any, source: PyBytes) => {
    loader.admit?.(String(name), require("path").resolve(String(at(path))), readSource(source.a.subarray(0, source.n), path, "string"));
    return null;
  });
  // Denied by a sandbox counts as absent, as os.path.exists does for EACCES.
  const quiet = (f: () => boolean) => {
    try {
      return f();
    } catch (e: any) {
      // (a Python exception the file system raised, a Stop's KeyboardInterrupt in a Terminal command, is never a quiet False)
      if (e?.$cls !== undefined) throw e;
      return false;
    }
  };
  fn(m, "exists", (path: string) => quiet(() => (fs.existsRead ?? fs.existsSync)(at(path))));
  // (open()'s "a": whether an existing file may be written, before its first flush writes it; one not there yet is
  // made at that flush, its error raised there)
  fn(m, "may_append", (path: string) => {
    try {
      fs.accessSync(at(path), 2);
    } catch (e: any) {
      if (e?.code !== "ENOENT") return oserr(e, path);
    }
    return null;
  });
  fn(m, "isdir", (path: string) => quiet(() => fs.statSync(at(path)).isDirectory()));
  // (CPython's path_converter, for os.path (lib/posixpath.py): a path argument
  // of stat ("stat", allowFd), lstat ("lstat"), or posix._path_normpath and
  // _path_splitroot_ex (not strict). In its order: a str or bytes, a
  // subclass's payload taken as it is, no method of it called; else an int,
  // or an object with __index__, is a file descriptor where allowFd (the int
  // is returned, _fd_converter's OverflowError past a C int); else
  // __fspath__, looked up on the type and bound to the object as a special
  // method is, whose result must be a str or bytes; anything else is
  // fname's TypeError. Strict: a str must encode to the file system's UTF-8
  // with surrogateescape (UnicodeEncodeError), and a NUL is a ValueError.
  // The result is the exact str or bytes: the correctness review's CORR-9C4-1, -2, -4)
  fn(m, "path", (p: any, fname: any, allowFd: any, strict: any) => {
    const name = String(fname);
    const fdOk = O.truth(allowFd);
    // (a str or bytes, a subclass's too, is a path before anything else: its
    // __index__ is never asked; the correctness review's CORR-E51-1)
    const isPath = isinstance(p, T.str) || isinstance(p, T.bytes);
    if (fdOk && !isPath && (O.isPyInt(p) || lookupType(typeOf(p), "__index__") !== undefined)) {
      const n = O.index(p);
      if (n > 2147483647) raise(T.OverflowError, "fd is greater than maximum");
      if (n < -2147483648) raise(T.OverflowError, "fd is less than minimum");
      return Number(n);
    }
    let o = p;
    if (!isinstance(o, T.str) && !isinstance(o, T.bytes)) {
      const f = O.lookupSpecial(p, "__fspath__");
      if (f === undefined) raise(T.TypeError, `${name}: path should be string, bytes${fdOk ? ", os.PathLike or integer" : " or os.PathLike"}, not ${typeName(p)}`);
      o = f(p);
      if (!isinstance(o, T.str) && !isinstance(o, T.bytes)) raise(T.TypeError, `expected ${typeName(p)}.__fspath__() to return str or bytes, not ${typeName(o)}`);
    }
    if (isinstance(o, T.str)) {
      const s: string = typeof o === "string" ? o : unbox(o);
      if (O.truth(strict)) {
        for (let i = 0; i < s.length; i++) {
          const c = s.charCodeAt(i);
          if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length && (s.charCodeAt(i + 1) & 0xfc00) === 0xdc00) { i++; continue; }
          if (c >= 0xd800 && c <= 0xdfff && !(c >= 0xdc80 && c <= 0xdcff)) throw markRaised(callObj(T.UnicodeEncodeError, ["utf-8", s, i, i + 1, "surrogates not allowed"]));
        }
        if (s.includes("\0")) raise(T.ValueError, `${name}: embedded null character in path`);
      }
      return s;
    }
    const data = new Uint8Array(O.bufferOf(o)!);
    if (O.truth(strict) && data.includes(0)) raise(T.ValueError, `${name}: embedded null character in path`);
    return new PyBytes(data);
  });
  // (posixpath's isfile, islink and lexists, as CPython's stat and lstat
  // answer them: a regular file (a symbolic link followed); a symbolic link;
  // anything there, a dangling link included)
  fn(m, "isfile", (path: string) => quiet(() => fs.statSync(at(path)).isFile()));
  fn(m, "islink", (path: string) => quiet(() => fs.lstatSync(at(path)).isSymbolicLink()));
  fn(m, "lexists", (path: string) => quiet(() => (fs.lstatSync(at(path)), true)));
  // (the data replay layer, lib/_sbdata.py, replay-layer r2 §2.2-2.3: the
  // trusted data root fixed before any Python runs (null where the host set
  // none: replay then fails closed); a no-follow, nonblocking, regular-file-
  // only read of at most max bytes + 1 (the caller compares the length), or
  // a refusal code, never a host path; lstat's kind, device and inode; and
  // realpath, which os lacks (no os.readlink))
  fn(m, "data_root", () => dataRoot);
  fn(m, "read_nofollow", (path: string, max: any) => {
    // (max is checked here, before any open, read or allocation: an integer
    // in 0..READ_NOFOLLOW_MAX, the largest replay read (one entry's 50 MB
    // cap); anything else is refused (the hardening review, LIMIT-M1-1))
    const limit = typeof max === "bigint" || typeof max === "number" ? Number(max) : NaN;
    if (!Number.isInteger(limit) || limit < 0 || limit > READ_NOFOLLOW_MAX) return "bad-max";
    let fd = -1;
    try {
      fd = fs.openSync(at(path), fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
      const st = fs.fstatSync(fd);
      if (!st.isFile()) return "not-regular";
      if (st.size > limit) return "too-large";
      const buf = new Uint8Array(Math.min(limit, st.size) + 1);
      let n = 0;
      while (n < buf.length) {
        let k = 0;
        try {
          k = fs.readSync(fd, buf, n, buf.length - n, null);
        } catch (e: any) {
          if (e?.code === "EAGAIN") break; // (no more bytes now: a nonblocking descriptor)
          throw e;
        }
        if (k <= 0) break;
        n += k;
      }
      return new PyBytes(buf.slice(0, n));
    } catch (e: any) {
      return e?.code === "ELOOP" ? "symlink" : "unreadable";
    } finally {
      if (fd >= 0) try { fs.closeSync(fd); } catch {}
    }
  });
  fn(m, "lstat_kind", (path: string) => {
    try {
      const st = fs.lstatSync(at(path), { bigint: true });
      const kind = st.isSymbolicLink() ? "link" : st.isDirectory() ? "dir" : st.isFile() ? "file" : "other";
      return tuple([kind, String(st.dev), String(st.ino)]);
    } catch (e: any) {
      // (only a missing path is absent: any other error (EACCES, EIO, ELOOP,
      // ENOTDIR...) is "error", which every caller refuses: fail closed)
      return tuple([e?.code === "ENOENT" ? "none" : "error", "", ""]);
    }
  });
  fn(m, "realpath", (path: string) => {
    try {
      return fs.realpathSync(at(path));
    } catch {
      return null;
    }
  });
  // (this process's CPU time, all its threads, user and system apart, in
  // seconds: for tests' diagnostics, sbx's CPU ratio, shard-7 proposal r1;
  // time.process_time() is their sum)
  fn(m, "cpu_times", () => {
    const u = process.cpuUsage();
    return tuple([O.mkfloat(u.user / 1e6), O.mkfloat(u.system / 1e6)]);
  });
});

// ------------------------------------------------------------------ os

// (an OSError's strerror, as CPython's os.strerror gives it on Linux: node's messages are its own)
const STRERROR: Record<string, string> = {
  ENOENT: "No such file or directory", EEXIST: "File exists", EACCES: "Permission denied", EPERM: "Operation not permitted",
  EISDIR: "Is a directory", ENOTDIR: "Not a directory", ENOTEMPTY: "Directory not empty", EXDEV: "Invalid cross-device link",
  EBUSY: "Device or resource busy", EINVAL: "Invalid argument", EFBIG: "File too large", ELOOP: "Too many levels of symbolic links",
  ENAMETOOLONG: "File name too long", EROFS: "Read-only file system", ENOSPC: "No space left on device", EMFILE: "Too many open files",
  EBADF: "Bad file descriptor", ESPIPE: "Illegal seek",
};
// (posix, os's C module in CPython (shutil imports it, reading only posix._fcopyfile through hasattr): the same
// function objects os has, for exactly these names, those CPython 3.14's posix has; no other name, and no native
// namespace or binding; P3b-2, the correctness review's design pass)
const POSIX_NAMES = ["stat", "lstat", "open", "close", "read", "write", "lseek", "fstat", "chmod", "utime", "access", "listdir", "mkdir", "rmdir", "unlink", "remove", "rename", "replace", "getcwd", "chdir", "fspath", "scandir", "DirEntry", "get_terminal_size", "terminal_size", "stat_result", "uname", "getpid", "system", "cpu_count", "urandom", "F_OK", "R_OK", "W_OK", "X_OK", "O_RDONLY", "O_WRONLY", "O_RDWR", "O_CREAT", "O_EXCL", "O_TRUNC", "O_APPEND", "O_NONBLOCK", "O_DIRECTORY", "O_NOFOLLOW", "O_CLOEXEC"];
// (os's flags on Windows, the C library's there, _O_BINARY and the others)
const WINDOWS_O = { O_RDONLY: 0, O_WRONLY: 1, O_RDWR: 2, O_APPEND: 8, O_RANDOM: 16, O_SEQUENTIAL: 32, O_TEMPORARY: 64, O_NOINHERIT: 128, O_CREAT: 256, O_TRUNC: 512, O_EXCL: 1024, O_SHORT_LIVED: 4096, O_TEXT: 16384, O_BINARY: 32768 };
if (!Ty.WINDOWS) newBuiltinModule("posix", (m) => {
  const os = importModule("os");
  for (const n of POSIX_NAMES) if (O.truth(callObj(builtins.hasattr, [os, n]))) m[n] = getattr(os, n);
  m.error = T.OSError;
});
else {
  // Windows' own: nt, os's C module there, with what ntpath and shutil ask it for (each a function of ntpath's falls back from, or
  // guesses, where it is missing), and of _winapi what they need. Written from Microsoft's documentation: "File path formats on
  // Windows systems", GetFinalPathNameByHandle, NeedCurrentDirectoryForExePath, LCMapStringEx
  newBuiltinModule("nt", (m) => {
    // (os's own, read from os when they are asked for: ntpath imports this module while os is still being made)
    const os = importModule("os");
    for (const n of [...POSIX_NAMES.filter((k) => !/^(?:uname|O_(?:NONBLOCK|DIRECTORY|NOFOLLOW|CLOEXEC))$/.test(k)), ...Object.keys(WINDOWS_O)]) {
      const settle = (value: any) => Object.defineProperty(m, n, { value, writable: true, enumerable: true, configurable: true });
      Object.defineProperty(m, n, { enumerable: true, configurable: true, get: () => getattr(os, n), set: settle });
    }
    m.error = T.OSError;
    const fs = require("fs");
    // (a str or bytes path as text, and a text as the kind of path it was)
    const text = (name: string, p: any): [string, (s: string) => any] => {
      const r = callObj(importModule("os").fspath, [p]);
      const bytes = isinstance(r, T.bytes);
      const s: string = bytes ? callObj(getattr(r, "decode"), ["utf-8", "surrogateescape"]) : String(unbox(r));
      if (s.includes("\0")) raise(T.ValueError, `${name}: embedded null character in path`);
      return [s, (t) => (bytes ? callObj(getattr(t, "encode"), ["utf-8", "surrogateescape"]) : t)];
    };
    const asked = <R>(name: string, p: any, f: () => R): R => {
      try {
        return f();
      } catch (e: any) {
        if (e?.$cls !== undefined || e?.code === undefined) throw e;
        throw markRaised(windowsError(e, name, p));
      }
    };
    fn(m, "_getfullpathname", (path: any) => {
      const [s, back] = text("_getfullpathname", path);
      return back(windowsFullPath(cwd(), s));
    });
    // (the path itself, its links followed and its names as the disk has them, in the \\?\ form)
    fn(m, "_getfinalpathname", (path: any) => {
      const [s, back] = text("_getfinalpathname", path);
      if (VIRTUAL_PATH.test(s)) return path;
      const r: string = asked("stat", path, () => (fs.realpathSync.native ?? fs.realpathSync)(at(s)));
      return back(/^\\\\[?.]\\/.test(r) ? r : r.startsWith("\\\\") ? "\\\\?\\UNC\\" + r.slice(2) : "\\\\?\\" + r);
    });
    // (the last name of a path as its folder has it, the file itself not touched)
    fn(m, "_findfirstfile", (path: any) => {
      const [s, back] = text("_findfirstfile", path);
      const { dir, base } = require("path").win32.parse(s);
      const names: string[] = asked("listdir", path, () => fs.readdirSync(at(dir === "" ? "." : dir)));
      const name = names.find((n) => n === base) ?? names.find((n) => windowsLower(n) === windowsLower(base));
      if (name === undefined) throw markRaised(winError(2, path));
      return back(name);
    });
    fn(m, "readlink", (path: any) => {
      const [s, back] = text("readlink", path);
      try {
        return back(fs.readlinkSync(at(s)));
      } catch (e: any) {
        // (a file that is no link: ERROR_NOT_A_REPARSE_POINT)
        if (e?.code === undefined) throw e;
        throw markRaised(e.code === "EINVAL" || e.code === "UNKNOWN" ? winError(4390, path) : windowsError(e, "readlink", path));
      }
    });
    if (typeof fs.statfsSync === "function") {
      fn(m, "_getdiskusage", (path: any) => {
        const [s] = text("_getdiskusage", path);
        const st = asked("statfs", path, () => fs.statfsSync(at(s), { bigint: true }));
        return tuple([O.normBig(BigInt(st.blocks) * BigInt(st.bsize)), O.normBig(BigInt(st.bavail) * BigInt(st.bsize))]);
      });
    }
  });
  newBuiltinModule("_winapi", (m) => {
    m.LOCALE_NAME_INVARIANT = "";
    m.LCMAP_LOWERCASE = 0x100;
    fn(m, "LCMapStringEx", (locale: any, flags: any, src: any) => {
      if (locale !== "" || Number(flags) !== 0x100) raise(T.NotImplementedError, "_winapi.LCMapStringEx: only the invariant locale's lower case is supported in Sagebrush");
      return windowsLower(String(unbox(src)));
    });
    // (whether a program is looked for in the current folder first: named with a folder, or unless this variable is set)
    fn(m, "NeedCurrentDirectoryForExePath", (name: any) => String(unbox(name)).includes("\\") || process.env.NoDefaultCurrentDirectoryInExePath === undefined);
  });
}
/** Lower case as Windows compares names: letter for letter, and only a letter that its lower case comes back to (so the ohm sign
 * is no omega, and a capital I with a dot stays). */
export const windowsLower = (s: string): string =>
  /^[\x00-\x7f]*$/.test(s) ? s.toLowerCase() : [...s].map((c) => { const l = c.toLowerCase(); return l.toUpperCase() === c && l.length === c.length ? l : c; }).join("");
// (the runtime's own files, on every system: src/compile.ts VIRTUAL_ROOT)
const VIRTUAL_PATH = /^[\\/]\$pyjs(?=[\\/]|$)/;
/** `p` seen from the folder `base`, as Windows' GetFullPathName writes it: whole, its "." and ".." worked out, "/" as "\\", without
 * the single dot at a name's end or the dots and spaces at the path's; a device's name (NUL, COM1) alone is that device. */
export function windowsFullPath(base: string, p: string): string {
  const path = require("path");
  if (VIRTUAL_PATH.test(p)) return path.posix.normalize(p.replace(/\\/g, "/"));
  if (p.startsWith("\\\\?\\")) return p;
  const device = /^(?:con|prn|aux|nul|(?:com|lpt)[1-9\u00b9\u00b2\u00b3])(?=:?[ .]*$)/i.exec(p);
  if (device) return "\\\\.\\" + device[0];
  // (a base that begins \\\\?\\ is worked out as the drive's or share's own path, whose top ".." doesn't leave, and gets that beginning back)
  const long = /^\\\\\?\\(?:(UNC\\)|(?=[A-Za-z]:))/i.exec(base);
  if (long) {
    const plain = (long[1] ? "\\\\" : "") + base.slice(long[0].length);
    const r = windowsFullPath(plain, p);
    const own = /^[\\/]{2}/.test(p) || (/^[A-Za-z]:/.test(p) && (/^..[\\/]/.test(p) || p.slice(0, 2).toLowerCase() !== plain.slice(0, 2).toLowerCase()));
    return own || r.startsWith("\\\\.\\") ? r : r.startsWith("\\\\") ? long[0] + r.slice(2) : long[0] + r;
  }
  // ("c:x" from a folder on C: is in that folder)
  const full: string = path.win32.resolve(base, /^[A-Za-z]:(?![\\/])/.test(p) && p.slice(0, 2).toLowerCase() === base.slice(0, 2).toLowerCase() ? p.slice(2) || "." : p);
  const { root } = path.win32.parse(full);
  const rest = full.slice(root.length).replace(/([^\\.])\.(?=\\)/g, "$1");
  if (rest === "") return full;
  return /[\\/]$/.test(p) ? `${root}${rest}\\` : root + rest.replace(/[. ]+$/, "");
}
// Windows' errors, by its own numbers: the C errno CPython gives each, and the system's text for it (Microsoft's "System Error Codes")
const WINERROR: Record<number, [number, string]> = {
  2: [2, "The system cannot find the file specified"], 3: [2, "The system cannot find the path specified"],
  4: [24, "The system cannot open the file"], 5: [13, "Access is denied"], 17: [18, "The system cannot move the file to a different disk drive"],
  19: [13, "The media is write protected"], 32: [13, "The process cannot access the file because it is being used by another process"],
  87: [22, "The parameter is incorrect"], 112: [28, "There is not enough space on the disk"], 145: [39, "The directory is not empty"],
  183: [17, "Cannot create a file when that file already exists"], 206: [2, "The filename or extension is too long"],
  267: [20, "The directory name is invalid"], 1921: [22, "The name of the file cannot be resolved by the system"],
  4390: [22, "The file or directory is not a reparse point"],
};
const winError = (n: number, path: any, to?: any): any => {
  const [errno, text] = WINERROR[n];
  return callObj(T.OSError, [errno, text, path, n, ...(to === undefined ? [] : [to])]);
};
/** Windows' number for an error of node's in the os function `name` on `path`, or 0: libuv keeps a code only, so ENOENT is the
 * path's error (3) where its folder isn't there, or a folder was to be listed. */
function winerrorOf(e: any, name: string, path: any): number {
  if (e?.code === "ENOENT") {
    if (name === "listdir") return 3;
    try {
      const p = callObj(importModule("os").fspath, [path]);
      return typeof p !== "string" || require("fs").existsSync(at(require("path").win32.dirname(p))) ? 2 : 3;
    } catch {
      return 2;
    }
  }
  const by: Record<string, number> = {
    EMFILE: 4, EACCES: 5, EPERM: 5, EISDIR: 5, EXDEV: 17, EROFS: 19, EBUSY: 32, EINVAL: 87, ENOSPC: 112, ENOTEMPTY: 145, EEXIST: 183, ENAMETOOLONG: 206, ENOTDIR: 267, ELOOP: 1921,
  };
  return by[e?.code] ?? 0;
}
/** The OSError for an error of node's there: Windows' own where its number is known, else errno and text alone. */
const windowsError = (e: any, name: string, path: any, to?: any): any => {
  const n = winerrorOf(e, name, path);
  return n ? winError(n, path, to) : callObj(T.OSError, [errnoOf(e), STRERROR[e.code] ?? (e.code === "EIO" ? "Input/output error" : String(e.message)), path, null, ...(to === undefined ? [] : [to])]);
};
newBuiltinModule("os", (m) => {
  // (Windows' answers, in a program there: as CPython's os on Windows. A browser's platform is "browser", on Windows too)
  const windows = Ty.WINDOWS;
  const fs = require("fs");
  const nodeOs = require("os");
  // (to: the second path, os.rename's and os.replace's, "'a' -> 'b'")
  const oserr = (e: any, path: any, to?: any, name = ""): never => {
    // (an exception the file system raised as Python's own, a Stop's KeyboardInterrupt in a Terminal command: as it is)
    if (e?.$cls !== undefined) throw e;
    if (e?.name === "NotCapable" || e?.name === "PermissionDenied" || e?.code === "ERR_ACCESS_DENIED") throw markRaised(callObj(T.PermissionError, [13, String(e.message).split("\n")[0], path]));
    // (os.open and os.truncate are the C library's there, its errno alone; the others are the system's own calls)
    if (windows && name !== "open" && name !== "truncate") throw markRaised(windowsError(e, name, path, to));
    if (Ty.fileCode(e.code) !== e.code) throw markRaised(callObj(T.PermissionError, [13, STRERROR.EACCES, path]));
    const cls = e.code === "ENOENT" ? T.FileNotFoundError : e.code === "EEXIST" ? T.FileExistsError : e.code === "EACCES" || e.code === "EPERM" ? T.PermissionError : e.code === "EISDIR" ? T.IsADirectoryError : e.code === "ENOTDIR" ? T.NotADirectoryError ?? T.OSError : T.OSError;
    throw markRaised(callObj(cls, [errnoOf(e), windows && e.code === "EIO" ? "Input/output error" : STRERROR[e.code] ?? String(e.message).replace(/^[A-Z]+: /, "").replace(/, .*$/, ""), path, ...(to === undefined ? [] : [null, to])]));
  };
  const wrap = (name: string, f: (...a: any[]) => any) =>
    fn(m, name, (...a: any[]) => {
      try {
        return f(...a);
      } catch (e: any) {
        if (e && e.code && e.errno !== undefined) return oserr(e, a[0], name === "rename" || name === "replace" ? a[1] : undefined, name);
        throw e;
      }
    });
  m.name = windows ? "nt" : "posix";
  m.sep = windows ? "\\" : "/";
  m.altsep = windows ? "/" : null;
  m.extsep = ".";
  m.pathsep = windows ? ";" : ":";
  m.linesep = windows ? "\r\n" : "\n";
  m.curdir = ".";
  m.defpath = windows ? ".;C:\\bin" : "/bin:/usr/bin";
  m.pardir = "..";
  m.devnull = windows ? "nul" : "/dev/null";
  const env = new PyDict();
  try {
    for (const [k, v] of Object.entries(process.env)) if (v !== undefined) dictSet(env, windows ? k.toUpperCase() : k, v);
  } catch {
    // environment access denied (sandboxed runtime): os.environ is empty
  }
  m.environ = env;
  fn(m, "getenv", (k: string, d: any = null) => dictGet(env, k) ?? d);
  if (windows) {
    // (a name there has no case: os.environ's keys are upper case, and it takes one in any)
    const settle = (value: any) => Object.defineProperty(m, "environ", { value, writable: true, enumerable: true, configurable: true });
    Object.defineProperty(m, "environ", {
      enumerable: true,
      configurable: true,
      get: () => {
        const v = callObj(getattr(importModule("_os_lazy"), "_WindowsEnviron"), [env]);
        settle(v);
        return v;
      },
      set: settle,
    });
    fn(m, "getenv", (k: any, d: any = null) => callObj(getattr(m.environ, "get"), [k, d]));
  }
  // (a path argument: a str, bytes or os.PathLike, as CPython's path_converter takes it, as the str the file system
  // is asked with; bytes are UTF-8 with surrogateescape, the file system encoding)
  const pathStr = (p: any): string => {
    const r = m.fspath(p);
    return isinstance(r, T.bytes) ? callObj(getattr(r, "decode"), ["utf-8", "surrogateescape"]) : String(unbox(r));
  };
  const shimFs = typeof fs.seekFd === "function";
  const noDirFd = (dir_fd: any) => {
    if (dir_fd !== null) raise(T.NotImplementedError, "dir_fd unavailable on this platform");
  };
  wrap("getcwd", () => cwd());
  wrap("chdir", (p: any) => (chdir(pathStr(p)), null));
  wrap("listdir", (p: any = ".") => {
    const dir = at(pathStr(p === null ? "." : p));
    fs.listed?.(dir);
    let names: string[] = fs.readdirSync(dir);
    // (a name that isn't UTF-8, which node gives as U+FFFD: its odd bytes as surrogates, os.fsdecode's, so that it names the file)
    if (!shimFs && names.some((n) => n.includes("\ufffd"))) {
      names = fs.readdirSync(dir, "buffer").map((b: Uint8Array) => callObj(getattr(new PyBytes(new Uint8Array(b)), "decode"), ["utf-8", "surrogateescape"]));
    }
    // (a bytes path lists bytes names, as CPython's)
    return p !== null && isinstance(m.fspath(p), T.bytes) ? names.map((n) => callObj(getattr(n, "encode"), ["utf-8", "surrogateescape"])) : names;
  });
  wrap("mkdir", (p: any, mode: any = 0o777, dir_fd: any = null) => {
    noDirFd(dir_fd);
    const q = pathStr(p), md = cInt(mode);
    // (its lowest bits alone, as the system reads them: -1 is all of them)
    fs.mkdirSync(at(q), { mode: md & 0o7777 });
    return null;
  });
  m.mkdir.$sig = { args: ["path", "mode"], posonly: 0, vararg: null, kwonly: ["dir_fd"], kwarg: null, defaults: [0o777], kwdefaults: { dir_fd: null } };
  // (mode is the last folder's, those above it as mkdir makes them: two steps in the CLI, whose recursive one gives it to
  // all. A browser's gives it to the last one only, and must be asked once: whether a document may make a folder is asked
  // for the one it names, never for those above it, which it may not be allowed to change. Windows has no such mode: one step)
  wrap("makedirs", (p: any, mode: any = 0o777, exist_ok: any = false) => {
    const q = at(pathStr(p)), md = cInt(mode);
    const last = typeof q === "string" ? /^(.*?)\/+([^/]+)\/*$/.exec(q) : null;
    if (fs.existsSync(q)) {
      if (!O.truth(exist_ok)) fs.mkdirSync(q);
    } else if (!shimFs && !windows && last !== null && last[2] !== "." && last[2] !== "..") {
      if (last[1] !== "") fs.mkdirSync(last[1], { recursive: true });
      fs.mkdirSync(q, { mode: md });
      return null;
    }
    fs.mkdirSync(q, { recursive: true, mode: md });
    return null;
  });
  m.makedirs.$sig = { args: ["name", "mode", "exist_ok"], posonly: 0, vararg: null, kwonly: [], kwarg: null };
  wrap("remove", (p: any) => (fs.unlinkSync(at(pathStr(p))), null));
  wrap("unlink", (p: any) => (fs.unlinkSync(at(pathStr(p))), null));
  wrap("rmdir", (p: any) => (fs.rmdirSync(at(pathStr(p))), null));
  wrap("rename", (a: any, b: any) => {
    const from = at(pathStr(a)), to = at(pathStr(b));
    if (windows) renameNew(from, to);
    else fs.renameSync(from, to);
    return null;
  });
  // (Windows' os.rename never replaces a file, os.replace does; node's rename always would. So a file gets its new name as a
  // second one, which the system refuses if there is anything of that name, and then loses the old. A folder, a file on a disk
  // without second names (FAT, some shares) and a temporary file still open, which goes with the handle that made its first
  // name, are renamed after a look: there a file that another program makes under the new name between the look and the rename
  // is replaced. Node has no call that moves without replacing)
  const NO_SECOND_NAME = ["ENOTSUP", "EOPNOTSUPP", "ENOSYS", "EMLINK", "EISDIR"]; // (EISDIR: libuv's for ERROR_INVALID_FUNCTION, FAT's answer)
  const renameNew = (from: string, to: string): void => {
    const one = fs.lstatSync(from, { bigint: true });
    const [a, b] = [from, to].map((p) => windowsFullPath(cwd(), p));
    const plain = () => {
      fs.renameSync(from, to);
      for (const t of tempFiles.values()) if (windowsLower(t.path) === windowsLower(a)) t.path = b;
    };
    // (whether a name is still, or already, this very file's)
    const ours = (p: string): boolean => {
      try {
        return sameFile(fs.lstatSync(p, { bigint: true }), one);
      } catch {
        return false;
      }
    };
    if (a === b) return;
    let two: any = null;
    try {
      two = fs.lstatSync(to, { bigint: true });
    } catch (e: any) {
      if (e?.code !== "ENOENT") throw e;
    }
    if (two !== null) {
      // (the same name in another case, where the folder doesn't tell them apart: one file, with one of the two names listed. In a
      // folder that does, "one" and "ONE" are two names)
      const { dir, base } = require("path").win32.parse(b);
      if (windowsLower(a) === windowsLower(b) && sameFile(two, one) && (one.nlink === 1n || !fs.readdirSync(dir).includes(base))) return plain();
      throw Object.assign(new Error("EEXIST"), { code: "EEXIST", errno: -4075 });
    }
    if (one.isDirectory() || [...tempFiles.values()].some((t) => sameFile(t, one))) return plain();
    try {
      fs.linkSync(from, to);
    } catch (e: any) {
      // (a link to a folder can't have a second name either: access denied)
      if (NO_SECOND_NAME.includes(e?.code) || (one.isSymbolicLink() && e?.code === "EPERM")) return plain();
      throw e;
    }
    // (removing a name of a read-only file may take the mark from the file, its other names too: set again on our own file. That it
    // can't be is no error of the rename's, which is done or has its own)
    const mark = (p: string) => {
      if (one.isSymbolicLink() || (Number(one.mode) & 0o200) !== 0) return;
      try {
        const now = fs.lstatSync(p, { bigint: true });
        if (sameFile(now, one) && (Number(now.mode) & 0o200) !== 0) fs.chmodSync(p, Number(one.mode) & 0o777);
      } catch {}
    };
    // (another file under the old name by now isn't ours to remove; ours has its new name. Where the system can't say whose the old
    // name is, both stay, and its error is told)
    let old: any = null;
    try {
      old = fs.lstatSync(from, { bigint: true });
    } catch (e: any) {
      if (e?.code !== "ENOENT") throw e;
    }
    if (old !== null && sameFile(old, one)) {
      try {
        fs.unlinkSync(from);
      } catch (e) {
        // (the old name is held by another program: the new one is taken back, but never the last name of the file, nor another
        // file's; and whatever comes of that, this error is the one to tell)
        if (ours(from) && ours(to)) try { fs.unlinkSync(to); } catch {}
        mark(from);
        mark(to);
        throw e;
      }
    }
    mark(to);
  };
  wrap("replace", (a: any, b: any) => {
    const from = at(pathStr(a)), to = at(pathStr(b));
    fs.renameSync(from, to);
    if (tempFiles.size) for (const t of tempFiles.values()) if (windowsLower(t.path) === windowsLower(windowsFullPath(cwd(), from))) t.path = windowsFullPath(cwd(), to);
    return null;
  });
  // (what shutil.copytree asks of a link there)
  if (windows) wrap("readlink", (p: any) => getattr(importModule("nt"), "readlink")(p));
  // (os.stat_result: CPython's ten fields as the tuple, and the nanosecond times as attributes beyond it)
  // (os.stat_result as CPython's on Linux: ten fields as the tuple, its times whole seconds; the attributes st_atime,
  // st_mtime and st_ctime floats, and the nanosecond times, st_blksize, st_blocks and st_rdev beyond it: 19 fields)
  const STAT_FIELDS = ["st_mode", "st_ino", "st_dev", "st_nlink", "st_uid", "st_gid", "st_size", "st_atime", "st_mtime", "st_ctime"];
  const STAT_EXTRA = ["st_atime", "st_mtime", "st_ctime", "st_atime_ns", "st_mtime_ns", "st_ctime_ns", "st_blksize", "st_blocks", "st_rdev"];
  const ns = (s: any, k: string): any => (typeof s[k + "Ns"] === "bigint" ? O.normBig(s[k + "Ns"]) : O.normBig(BigInt(Math.round(s[k + "Ms"] * 1e6))));
  const secs = (s: any, k: string): number => Math.floor(s[k + "Ms"] / 1000);
  // (Windows': a file's number and its volume's exactly, which a JS number can't hold; when it was made; no blocks)
  const fileStat = (name: "statSync" | "lstatSync" | "fstatSync", p: any): any => (windows ? fs[name](p, { bigint: true }) : fs[name](p));
  const windowsStat = (s: any) => {
    const n = (k: string) => O.normBig(BigInt(s[k]));
    const sec = (k: string) => O.normBig(BigInt(s[k + "Ns"]) / 1000000000n);
    const float = (k: string) => O.mkfloat(Number(s[k + "Ns"]) / 1e9);
    const times = ["atime", "mtime", "ctime", "birthtime"];
    return Ty.structseq("os.stat_result", STAT_FIELDS, [...["mode", "ino", "dev", "nlink", "uid", "gid", "size"].map(n), ...times.slice(0, 3).map(sec)],
      ["st_atime", "st_mtime", "st_ctime", "st_birthtime", "st_atime_ns", "st_mtime_ns", "st_ctime_ns", "st_birthtime_ns"],
      [...times.map(float), ...times.map((k) => O.normBig(BigInt(s[k + "Ns"])))]);
  };
  const statResult = (s: any) =>
    windows ? windowsStat(s) : Ty.structseq("os.stat_result", STAT_FIELDS, [s.mode, s.ino, s.dev, s.nlink, s.uid, s.gid, s.size, secs(s, "atime"), secs(s, "mtime"), secs(s, "ctime")], STAT_EXTRA, [
      O.mkfloat(s.atimeMs / 1000), O.mkfloat(s.mtimeMs / 1000), O.mkfloat(s.ctimeMs / 1000), ns(s, "atime"), ns(s, "mtime"), ns(s, "ctime"),
      s.blksize ?? 4096, s.blocks ?? Math.ceil(s.size / 512), s.rdev ?? 0,
    ]);
  // (follow_symlinks=False: the link itself, where the file system has links; the browser's has none, so its stat)
  const lstatOf = (p: string) => (typeof fs.lstatSync === "function" ? fileStat("lstatSync", at(p)) : fs.statSync(at(p)));
  wrap("stat", (p: any, dir_fd: any = null, follow_symlinks: any = true) => {
    if (dir_fd !== null) raise(T.NotImplementedError, "dir_fd unavailable on this platform");
    const q = pathStr(p);
    return statResult(O.truth(follow_symlinks) ? fileStat("statSync", at(q)) : lstatOf(q));
  });
  m.stat.$sig = { args: ["path"], posonly: 0, vararg: null, kwonly: ["dir_fd", "follow_symlinks"], kwarg: null, defaults: [], kwdefaults: { dir_fd: null, follow_symlinks: true } };
  wrap("lstat", (p: any, dir_fd: any = null) => {
    if (dir_fd !== null) raise(T.NotImplementedError, "dir_fd unavailable on this platform");
    return statResult(lstatOf(pathStr(p)));
  });
  m.lstat.$sig = { args: ["path"], posonly: 0, vararg: null, kwonly: ["dir_fd"], kwarg: null, defaults: [], kwdefaults: { dir_fd: null } };
  m.stat_result = typeOf(statResult({ mode: 0, ino: 0, dev: 0, nlink: 0, uid: 0, gid: 0, size: 0, atimeMs: 0, mtimeMs: 0, ctimeMs: 0, ...(windows ? { atimeNs: 0, mtimeNs: 0, ctimeNs: 0, birthtimeNs: 0 } : {}) }));
  // (the flags pathlib and glob name: Linux's values, as CPython's; this runtime has no os.open, so no call takes them)
  // (and Windows', where a program asks which of them there are: tempfile's O_NOFOLLOW, O_BINARY)
  if (windows) Object.assign(m, WINDOWS_O);
  else Object.assign(m, { O_RDONLY: 0, O_WRONLY: 1, O_RDWR: 2, O_CREAT: 64, O_EXCL: 128, O_TRUNC: 512, O_APPEND: 1024, O_NONBLOCK: 2048, O_DIRECTORY: 65536, O_NOFOLLOW: 131072, O_CLOEXEC: 524288 });
  // (access()'s modes and lseek()'s whences, Linux's values, as CPython's os has them: shutil.which names F_OK | X_OK)
  Object.assign(m, { F_OK: 0, R_OK: 4, W_OK: 2, X_OK: 1, SEEK_SET: 0, SEEK_CUR: 1, SEEK_END: 2 });
  // (the functions that take follow_symlinks=False, of those CPython 3.14 lists on Linux: stat, access and utime)
  // (made at its first read: os.stat is wrapped by checkArity after this module is filled, and the set holds that one)
  const settleFollowSymlinks = (value: any) =>
    Object.defineProperty(m, "supports_follow_symlinks", { value, writable: true, enumerable: true, configurable: true });
  Object.defineProperty(m, "supports_follow_symlinks", {
    enumerable: true,
    configurable: true,
    get: () => {
      const v = callObj(T.set, [[m.stat, m.access, m.utime]]);
      settleFollowSymlinks(v);
      return v;
    },
    set: settleFollowSymlinks,
  });
  // (P3b-2, the design note the correctness and hardening reviews cleared: file descriptors, chmod, utime, access and the terminal's size,
  // which shutil needs. In the browser worker they are web/shims/fs.ts's own (its descriptor table, its live write
  // checks, metadata kept for the session only); in the CLI, node's on the host's files. Only truncate takes a descriptor in
  // place of a path, and none dir_fd: supports_dir_fd is empty, as on a platform without it)
  // (made at its first read, as supports_follow_symlinks)
  const settleFd = (value: any) => Object.defineProperty(m, "supports_fd", { value, writable: true, enumerable: true, configurable: true });
  Object.defineProperty(m, "supports_fd", {
    enumerable: true,
    configurable: true,
    get: () => {
      const v = callObj(T.set, [[m.truncate]]);
      settleFd(v);
      return v;
    },
    set: settleFd,
  });
  m.supports_dir_fd = callObj(T.set, [[]]);
  // (an operation the browser's file system doesn't do: NotImplementedError, raised before any effect)
  const fdCall = <R>(f: () => R): R => {
    try {
      return f();
    } catch (e: any) {
      if (e?.unsupported) raise(T.NotImplementedError, String(e.message));
      if (e?.memory) raise(T.MemoryError);
      // (a write the files permission refuses: PermissionError 13 and why, no file named, as open()'s writes)
      if (e?.name === "PermissionDenied" || e?.name === "NotCapable") throw markRaised(callObj(T.PermissionError, [13, String(e.message).split("\n")[0]]));
      // (a descriptor's errors name no file, as CPython's: "[Errno 9] Bad file descriptor")
      if (e && e.code && e.errno !== undefined && e.name !== "PermissionDenied") throw markRaised(callObj(T.OSError, [errnoOf(e), STRERROR[e.code] ?? String(e.message)]));
      throw e;
    }
  };
  // (CPython's argument converters, so that no value reaches a file system with bits dropped: a descriptor, flags,
  // a mode or `how` is a C int, read's count a ssize_t and an offset a C long, each OverflowError beyond)
  const cInt = (x: any): number => {
    const i = O.index(x);
    if (i > 2147483647 || i < -2147483648) raise(T.OverflowError, "Python int too large to convert to C int");
    return Number(i);
  };
  // (a descriptor converted as a C int with the other arguments, in signature order, then their checks; a negative
  // one is EBADF only then, just before the host call, where the kernel's would be: CPython's order of errors)
  // (confined, `notebook run --confine`: only the standard three and the descriptors os.open opened here, through a
  // checked path; any other number the process has, inherited or the runtime's own, is EBADF, never reached)
  const fdOpen = (fd: number): number => {
    if (fd < 0 || (isConfined() && !fdAdmitted(fd))) throw Object.assign(new Error("EBADF"), { code: "EBADF", errno: -9 });
    return fd;
  };
  const cWide = (x: any, c: string): bigint => {
    const i = BigInt(O.index(x));
    if (i > 9223372036854775807n || i < -9223372036854775808n) raise(T.OverflowError, `Python int too large to convert to C ${c}`);
    return i;
  };
  wrap("open", (p: any, flags: any, mode: any = 0o777, dir_fd: any = null) => {
    noDirFd(dir_fd);
    const q = pathStr(p), fl = cInt(flags), md = cInt(mode);
    let was: any = null;
    if (heldTouching !== null && (fl & 512) !== 0) try { was = fs.statSync(at(q)); } catch {}
    if (shimFs) {
      try {
        return touching(was, null, 0, () => fs.openSync(at(q), fl, md));
      } catch (e: any) {
        if (e?.unsupported) raise(T.NotImplementedError, String(e.message));
        throw e;
      }
    }
    const fd = touching(was, null, 0, () => fs.openSync(at(q), hostOpenFlags(fl, fs.constants, windows), md));
    // (Windows' C library opens no folder; node does. Looked at once, before anything here knows the descriptor: what fails closes it)
    let made: any = null;
    if (windows) {
      try {
        made = fs.fstatSync(fd, { bigint: true });
        if (made.isDirectory()) throw Object.assign(new Error("EISDIR"), { code: "EISDIR", errno: -4068 });
      } catch (e) {
        try { fs.closeSync(fd); } catch {}
        throw e;
      }
    }
    cliPos.set(fd, { pos: 0, append: (fl & (windows ? 8 : 1024)) !== 0 });
    if (windows && (fl & 64) !== 0) {
      if (!tempAtExit) process.once("exit", () => { for (const f of [...tempFiles.keys()]) { try { fs.closeSync(f); } catch {} tempGone(f); } });
      tempAtExit = true;
      tempFiles.set(fd, { path: windowsFullPath(cwd(), q), ino: made.ino, dev: made.dev });
    }
    checkedFds.add(fd);
    return fd;
  });
  m.open.$sig = { args: ["path", "flags", "mode"], posonly: 0, vararg: null, kwonly: ["dir_fd"], kwarg: null, defaults: [0o777], kwdefaults: { dir_fd: null } };
  fn(m, "close", (fd: any) => fdCall(() => {
    const n = cInt(fd);
    fs.closeSync(fdOpen(n));
    tempGone(n);
    fdGone(n);
    cliPos.delete(n);
    checkedFds.delete(n);
    return null;
  }));
  fn(m, "read", (fd: any, n: any) => fdCall(() => {
    const f = cInt(fd), want = cWide(n, "ssize_t");
    if (want < 0n) throw Object.assign(new Error("EINVAL"), { code: "EINVAL", errno: -22 });
    // (a count more than a bytes object can hold (ops.ts's checked 2**32 - 1): MemoryError, as CPython's allocation
    // of the count fails; the browser's result is exactly the bytes read, the CLI's buffer at most 64 MiB a call, a
    // short read as POSIX allows any read to be)
    if (want > 4294967295n) raise(T.MemoryError);
    fdOpen(f);
    if (shimFs) return new PyBytes(fs.readFd(f, Number(want)));
    const buf = new Uint8Array(Math.min(Number(want), 1 << 26));
    const c = cliPos.get(f);
    const got = fs.readSync(f, buf, 0, buf.length, c ? c.pos : null);
    if (c) c.pos += got;
    return new PyBytes(buf.slice(0, got));
  }));
  fn(m, "write", (fd: any, data: any) => fdCall(() => {
    const f = cInt(fd);
    // (its bytes as they lie: a strided memoryview is refused, a class's own __buffer__ asked)
    const [b, release] = O.bytesHooks.take(data) ?? raise(T.TypeError, `a bytes-like object is required, not '${typeName(data)}'`);
    try {
      fdOpen(f);
      if (shimFs) {
        const n = fs.writeSync(f, b);
        return typeof n === "number" ? n : b.length;
      }
      const c = cliPos.get(f);
      const n = fs.writeSync(f, b, 0, b.length, c && !c.append ? c.pos : null);
      if (c) c.pos = c.append ? fs.fstatSync(f).size : c.pos + n;
      return n;
    } finally {
      release();
    }
  }));
  fn(m, "lseek", (fd: any, pos: any, how: any) => fdCall(() => {
    const f = cInt(fd), off = Number(cWide(pos, "long")), wh = cInt(how);
    fdOpen(f);
    if (shimFs) return fs.seekFd(f, off, wh);
    const c = cliPos.get(f);
    // (a descriptor not opened here: a closed or unknown one is EBADF, as fstat says; another, a stream's, ESPIPE)
    if (c === undefined) {
      fs.fstatSync(f);
      throw Object.assign(new Error("ESPIPE"), { code: "ESPIPE", errno: -29 });
    }
    const base = wh === 0 ? 0 : wh === 1 ? c.pos : wh === 2 ? fs.fstatSync(f).size : NaN;
    // (an offset a JS number can't hold exactly is past any file's largest: EINVAL, as a file system's maximum is)
    if (Number.isNaN(base) || !Number.isSafeInteger(off) || base + off < 0 || !Number.isSafeInteger(base + off)) throw Object.assign(new Error("EINVAL"), { code: "EINVAL", errno: -22 });
    c.pos = base + off;
    return c.pos;
  }));
  // (CPython's os.fdopen, Lib/os.py: open() of a descriptor)
  m.fdopen = builtin((fd: any, ...rest: any[]) => m.fdopen.$kw([fd, ...rest], [], []), "fdopen");
  m.fdopen.$kw = (pos: any[], names: string[], values: any[]): any => {
    if (pos.length === 0 && names.includes("fd")) {
      const i = names.indexOf("fd");
      pos = [values[i]];
      names = names.filter((_, k) => k !== i);
      values = values.filter((_, k) => k !== i);
    }
    if (pos.length === 0 || pos[0] === undefined) raise(T.TypeError, "fdopen() missing 1 required positional argument: 'fd'");
    if (!isinstance(pos[0], T.int)) raise(T.TypeError, `invalid fd type (${callObj(T.str, [typeOf(pos[0])])}, expected integer)`);
    return callKw(getattr(importModule("_pyjs_open"), "open"), pos, names, values);
  };
  // (os's function name with CPython's argument parsing: each of args given once, by place or by name)
  const clinic = (name: string, args: string[]) => {
    const f = m[name];
    const call = (pos: any[], names: string[], values: any[]): any => {
      const n = pos.length + names.length;
      if (n > args.length) raise(T.TypeError, `${name}() takes at most ${args.length} argument${args.length === 1 ? "" : "s"} (${n} given)`);
      const a = args.map((k, i) => {
        if (i < pos.length) return pos[i];
        const j = names.indexOf(k);
        return j >= 0 ? values[j] : raise(T.TypeError, `${name}() missing required argument '${k}' (pos ${i + 1})`);
      });
      return f(...a);
    };
    fn(m, name, (...a: any[]) => call(a, [], []));
    m[name].$kw = call;
    m[name].$argRange = [args.length, args.length];
  };
  // (the file cut or extended to n bytes)
  const cutTo = (f: number, n: number): null => {
    if (n < 0) throw Object.assign(new Error("EINVAL"), { code: "EINVAL", errno: -22 });
    touching(fs.fstatSync(f), f, n, () => fs.ftruncateSync(f, n));
    return null;
  };
  wrap("truncate", (p: any, length: any) => {
    // (CPython's path_converter with a descriptor allowed)
    const isPath = isinstance(p, T.str) || isinstance(p, T.bytes);
    if (!isPath && getattr(p, "__index__", null) !== null) {
      const f = BigInt(O.index(p)), n = Number(cWide(length, "long"));
      if (f > 2147483647n) raise(T.OverflowError, "fd is greater than maximum");
      if (f < -2147483648n) raise(T.OverflowError, "fd is less than minimum");
      if (f === -1n) throw markRaised(callObj(T.OSError, [14, "Bad address", p]));
      return fdCall(() => cutTo(fdOpen(Number(f)), n));
    }
    if (!isPath && getattr(p, "__fspath__", null) === null) raise(T.TypeError, `truncate: path should be string, bytes, os.PathLike or integer, not ${typeName(p)}`);
    const q = pathStr(p), n = Number(cWide(length, "long"));
    if (q.includes("\0")) raise(T.ValueError, "truncate: embedded null character in path");
    // (a FIFO's open would wait for its reader: only a regular file can be cut)
    const st = fs.statSync(at(q));
    if (st.isDirectory()) throw Object.assign(new Error("EISDIR"), { code: "EISDIR", errno: -21 });
    if (n < 0 || !st.isFile()) throw Object.assign(new Error("EINVAL"), { code: "EINVAL", errno: -22 });
    const fd = fs.openSync(at(q), shimFs ? 1 : fs.constants.O_WRONLY | (fs.constants.O_NONBLOCK ?? 0));
    try {
      return cutTo(fd, n);
    } finally {
      fs.closeSync(fd);
    }
  });
  clinic("truncate", ["path", "length"]);
  // (written to the disk itself: a browser's file is written when its write returns)
  for (const name of ["fsync", "fdatasync"] as const) {
    const sync = (fd: any) => fdCall(() => {
      // (CPython's PyObject_AsFileDescriptor)
      if (!isinstance(fd, T.int)) {
        const fileno = getattr(fd, "fileno", null);
        if (fileno === null) raise(T.TypeError, "argument must be an int, or have a fileno() method.");
        fd = callObj(fileno, []);
        if (!isinstance(fd, T.int)) raise(T.TypeError, "fileno() returned a non-integer");
      }
      const f = cInt(fd);
      if (f < 0) raise(T.ValueError, `file descriptor cannot be a negative integer (${f})`);
      fdOpen(f);
      if (shimFs) fs.fstatSync(f);
      else fs[`${name}Sync`](f);
      return null;
    });
    fn(m, name, sync);
    clinic(name, ["fd"]);
  }
  fn(m, "ftruncate", (...a: any[]) => {
    if (a.length !== 2) raise(T.TypeError, `ftruncate expected 2 arguments, got ${a.length}`);
    return fdCall(() => {
      const f = cInt(a[0]);
      const n = Number(cWide(a[1], "long"));
      return cutTo(fdOpen(f), n);
    });
  });
  m.ftruncate.$argRange = [2, 2];
  m.ftruncate.$kw = (pos: any[], names: string[]) => (names.length ? raise(T.TypeError, "posix.ftruncate() takes no keyword arguments") : m.ftruncate(...pos));
  fn(m, "fstat", (fd: any) => fdCall(() => statResult(fileStat("fstatSync", fdOpen(cInt(fd))))));
  wrap("chmod", (p: any, mode: any, dir_fd: any = null, _follow_symlinks: any = true) => {
    noDirFd(dir_fd);
    fs.chmodSync(at(pathStr(p)), cInt(mode));
    return null;
  });
  m.chmod.$sig = { args: ["path", "mode"], posonly: 0, vararg: null, kwonly: ["dir_fd", "follow_symlinks"], kwarg: null, defaults: [], kwdefaults: { dir_fd: null, follow_symlinks: true } };
  wrap("utime", (p: any, times: any = null, ns: any = null, dir_fd: any = null, _follow_symlinks: any = true) => {
    noDirFd(dir_fd);
    if (times !== null && ns !== null) raise(T.ValueError, "utime: you may specify either 'times' or 'ns' but not both");
    const pair = (v: any, what: string): [any, any] => {
      if (!isinstance(v, T.tuple) || v.length !== 2) raise(T.TypeError, what === "ns" ? "utime: 'ns' must be a tuple of two ints" : "utime: 'times' must be either a tuple of two ints or None");
      return [v[0], v[1]];
    };
    const secondsOf = (v: any): number => {
      const f = callObj(T.float, [v]);
      return f instanceof FloatBox ? f.v : Number(f);
    };
    let aMs: number, mMs: number;
    if (ns !== null) {
      const [a, b] = pair(ns, "ns");
      aMs = Number(O.index(a)) / 1e6;
      mMs = Number(O.index(b)) / 1e6;
    } else if (times !== null) {
      const [a, b] = pair(times, "times");
      aMs = secondsOf(a) * 1000;
      mMs = secondsOf(b) * 1000;
    } else aMs = mMs = Date.now();
    const q = at(pathStr(p));
    if (shimFs) fs.utimesMs(q, aMs, mMs);
    else fs.utimesSync(q, aMs / 1000, mMs / 1000);
    return null;
  });
  m.utime.$sig = { args: ["path", "times"], posonly: 0, vararg: null, kwonly: ["ns", "dir_fd", "follow_symlinks"], kwarg: null, defaults: [null], kwdefaults: { ns: null, dir_fd: null, follow_symlinks: true } };
  // (os.access asks, it never changes anything: the browser's from the entry's permission bits, the File-writes
  // switch not consulted, as a policy isn't a permission bit)
  fn(m, "access", (p: any, mode: any, dir_fd: any = null, _effective_ids: any = false, _follow_symlinks: any = true) => {
    noDirFd(dir_fd);
    const q = at(pathStr(p)), md = cInt(mode);
    if (shimFs) {
      let st: any;
      try {
        st = fs.statSync(q);
      } catch {
        return false;
      }
      return ((md & 4) === 0 || (st.mode & 0o400) !== 0) && ((md & 2) === 0 || (st.mode & 0o200) !== 0) && ((md & 1) === 0 || (st.mode & 0o100) !== 0);
    }
    try {
      fs.accessSync(q, md);
      return true;
    } catch {
      return false;
    }
  });
  m.access.$sig = { args: ["path", "mode"], posonly: 0, vararg: null, kwonly: ["dir_fd", "effective_ids", "follow_symlinks"], kwarg: null, defaults: [], kwdefaults: { dir_fd: null, effective_ids: false, follow_symlinks: true } };
  // (os.terminal_size, built from a 2-sequence as CPython's struct sequence is; os.get_terminal_size: a terminal's,
  // or ENOTTY for a descriptor that isn't one, as in the browser always)
  const termSize = (c: any, l: any) => Ty.structseq("os.terminal_size", ["columns", "lines"], [c, l]);
  m.terminal_size = typeOf(termSize(0, 0));
  Ty.allocator(m.terminal_size, (_cls: any, seq: any) => {
    const items = callObj(T.list, [seq]);
    if (items.length !== 2) raise(T.TypeError, `os.terminal_size() takes a 2-sequence (${items.length}-sequence given)`);
    return termSize(items[0], items[1]);
  });
  fn(m, "get_terminal_size", (fd: any = 1) => {
    const f = cInt(fd);
    // (a descriptor not open, a negative one among them: EBADF, as the ioctl's; an open one that is no terminal, ENOTTY)
    if (f < 0 || f > 2) fdCall(() => fs.fstatSync(fdOpen(f)));
    const s = !shimFs && f === 1 ? process.stdout : !shimFs && f === 2 ? process.stderr : null;
    if (s && (s as any).isTTY && (s as any).columns) return termSize((s as any).columns, (s as any).rows);
    throw markRaised(callObj(T.OSError, [25, "Inappropriate ioctl for device"]));
  });
  // (the rest, Python, in _os_lazy: imported the first time one of them is read, never at startup)
  for (const name of ["PathLike", "DirEntry", "scandir", "walk", "_walk_symlinks_as_files", "fsencode", "fsdecode"]) {
    const settle = (value: any) => Object.defineProperty(m, name, { value, writable: true, enumerable: true, configurable: true });
    Object.defineProperty(m, name, {
      enumerable: true,
      configurable: true,
      get: () => {
        const v = getattr(importModule("_os_lazy"), name);
        settle(v);
        return v;
      },
      set: settle,
    });
  }
  fn(m, "uname", () => Ty.structseq("posix.uname_result", ["sysname", "nodename", "release", "version", "machine"], [nodeOs.type(), nodeOs.hostname(), nodeOs.release(), String(nodeOs.version?.() ?? ""), nodeOs.machine?.() ?? nodeOs.arch()]));
  // (no shell to run a command in: a refusal, never a pretended exit status)
  fn(m, "system", (command: any) => raise(T.NotImplementedError, "os.system is not supported in Sagebrush: there is no shell to run commands in"));
  m.system.$sig = { args: ["command"], posonly: 0, vararg: null, kwonly: [], kwarg: null };
  fn(m, "getpid", () => process.pid);
  fn(m, "cpu_count", () => nodeOs.cpus().length);
  fn(m, "urandom", (n: any) => {
    const i = BigInt(O.index(n));
    if (i >= 1n << 63n || i < -(1n << 63n)) raise(T.OverflowError, "Python int too large to convert to C ssize_t");
    const size = Number(i);
    if (size < 0) raise(T.ValueError, "negative argument not allowed");
    admitHeap(size, `urandom(${i})`);
    // (in parts: node's randomBytes makes at most 2^31 - 1 at once)
    const { randomBytes } = require("crypto"), most = 2 ** 26;
    if (size <= most) return new PyBytes(new Uint8Array(randomBytes(size)));
    const out = new Uint8Array(size);
    for (let at = 0; at < size; at += most) out.set(randomBytes(Math.min(most, size - at)), at);
    return new PyBytes(out);
  });
  fn(m, "fspath", (p: any) => {
    // (a str or bytes, subclasses included, as it is; a bytearray is neither)
    if (isinstance(p, T.str) || isinstance(p, T.bytes)) return p;
    // (looked up on the type and bound to the object once, as a special
    // method is: the correctness review's CORR-9C4-2)
    const f = O.lookupSpecial(p, "__fspath__");
    if (f === undefined) raise(T.TypeError, `expected str, bytes or os.PathLike object, not ${typeName(p)}`);
    // (what __fspath__ returns must be a str or bytes, subclasses included)
    const r = f(p);
    if (!isinstance(r, T.str) && !isinstance(r, T.bytes)) raise(T.TypeError, `expected ${typeName(p)}.__fspath__() to return str or bytes, not ${typeName(r)}`);
    return r;
  });
  m.path = importModule(windows ? "ntpath" : "posixpath");
  dictSet(sysModules, "os.path", m.path);
});

builtin(defaultImport, "__import__", { args: ["name", "globals", "locals", "fromlist", "level"], posonly: 0, vararg: null, kwonly: [], kwarg: null });
builtins.__import__ = defaultImport;

hooks.importModule = importModule;
