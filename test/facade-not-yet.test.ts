import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

// A public name of numpy, scipy, sympy, matplotlib (mpl_toolkits too) or plotly that Sagebrush
// lacks (the _not_yet module, src/runtime/modules.ts): the AttributeError, a
// subclass of the builtin, says it is not in Sagebrush yet and where to search;
// hasattr() and getattr() with a default are CPython's; `from m import name`'s
// ImportError carries the hint; a private name keeps CPython's plain message.
// Every module of those libraries is walked, from the library's files (lib/,
// packages/*/py/): a new module is checked without being listed here, and a
// new top-level library must be placed in FACADES or OTHER before this passes.
// (pandas, an optional package, is optional/pandas/tests/test_name_errors.py's.)
const ROOT = join(__dirname, "../..");
const run = (code: string) => execFileSync(process.execPath, [join(__dirname, "../src/cli.js"), "-c", code], { encoding: "utf8" });

const FACADES = ["matplotlib", "mpl_toolkits", "numpy", "plotly", "scipy", "seaborn", "sympy"];
// (a facade module whose own __getattr__ answers every name it lacks, as before the hook: seaborn's NotImplementedError
// naming what it has; its classes have the hook)
// scipy.constants.codata and scipy.constants.constants: SciPy's deprecated namespaces, whose own __getattr__ answers
// a miss with SciPy's message ("`scipy.constants.codata` has no attribute `x`; furthermore, ... deprecated"),
// pinned against SciPy 1.18.1 in test/scipy_constants_cases.py
const OWN_MISS = ["seaborn", "scipy.constants.codata", "scipy.constants.constants"];
const OTHER: Record<string, string[]> = {
  // (CPython's standard library, written or kept for Sagebrush: not a library it stands in for)
  stdlib: ["abc", "annotationlib", "ast", "base64", "bisect", "bz2", "calendar", "codecs", "collections", "colorsys", "compression", "configparser", "contextlib", "copy", "copyreg", "csv", "ctypes",
    "dataclasses", "datetime", "decimal", "difflib", "encodings", "enum", "errno", "fnmatch", "fractions", "functools", "genericpath", "glob", "gzip", "hashlib",
    "heapq", "hmac", "html", "importlib", "inspect", "io", "ipaddress", "itertools", "json", "keyword", "locale", "logging", "ntpath", "numbers",
    "operator", "pathlib", "pickle", "platform", "posixpath", "pprint", "pyexpat", "queue", "random", "reprlib", "shutil", "ssl", "stat",
    "statistics", "string", "tempfile", "textwrap", "threading", "token", "tokenize", "typing", "unittest", "urllib", "uuid", "warnings", "weakref", "xml", "zoneinfo"],
  // (Sagebrush's own modules, and the notebook's display and widgets)
  sagebrush: ["sagebrush", "sage_all", "sage_permgroup", "sage_plot", "sage_plot3d", "sage_plot_fields", "board_checks", "IPython", "ipywidgets", "k3d", "marimo"],
  // (the live-data clients, which refuse by design, and data)
  data: ["fredapi", "yfinance", "tzdata"],
  // (PyPI packages vendored as their authors wrote them)
  vendored: ["flexcache", "flexparser", "mpmath", "networkx", "pint", "platformdirs", "sortedcontainers", "tabulate", "typing_extensions"],
};

// the library's roots: lib/ and each package's Python files
const roots = [join(ROOT, "lib"), ...readdirSync(join(ROOT, "packages")).map((d) => join(ROOT, "packages", d, "py")).filter((d) => existsSync(d))];
const isPkg = (d: string) => existsSync(join(d, "__init__.py"));

// every public module under `dir` (the package `name`), dotted
function walk(dir: string, name: string, out: Set<string>): void {
  out.add(name);
  for (const f of readdirSync(dir).sort()) {
    if (f.startsWith("_")) continue;
    const p = join(dir, f);
    if (f.endsWith(".py")) out.add(`${name}.${f.slice(0, -3)}`);
    else if (statSync(p).isDirectory() && isPkg(p)) walk(p, `${name}.${f}`, out);
  }
}

function facadeModules(): string[] {
  const out = new Set<string>();
  const unplaced: string[] = [];
  const other = new Set(Object.values(OTHER).flat());
  for (const r of roots) {
    for (const f of readdirSync(r)) {
      const p = join(r, f);
      if (f.startsWith("_") || !(f.endsWith(".py") || (statSync(p).isDirectory() && isPkg(p)))) continue;
      const top = f.replace(/\.py$/, "");
      if (!FACADES.includes(top)) {
        if (!other.has(top)) unplaced.push(top);
        continue;
      }
      if (f.endsWith(".py")) out.add(top);
      else walk(p, top, out);
    }
    // (a package's subpackage kept apart, as scipy.io in packages/scipy-io/py/scipy/io/)
    for (const top of FACADES) {
      const d = join(r, top);
      if (existsSync(d) && statSync(d).isDirectory() && !isPkg(d)) {
        for (const f of readdirSync(d)) if (!f.startsWith("_") && isPkg(join(d, f))) walk(join(d, f), `${top}.${f}`, out);
      }
    }
  }
  assert.deepEqual(unplaced, [], "a top-level module of the library that is neither a facade (FACADES) nor placed in OTHER");
  return [...out].sort();
}

const MODULES = facadeModules();

test("the walk finds each library's modules, scipy.io's package among them", () => {
  for (const m of ["numpy", "numpy.linalg", "numpy.polynomial.chebyshev", "scipy", "scipy.stats", "scipy.io", "scipy.io.matlab", "sympy", "sympy.abc",
    "matplotlib", "matplotlib.pyplot", "matplotlib.style", "mpl_toolkits", "mpl_toolkits.mplot3d", "mpl_toolkits.mplot3d.axes3d",
    "mpl_toolkits.mplot3d.art3d", "plotly", "plotly.express"]) assert.ok(MODULES.includes(m), m);
});

test("each facade module: a missing public name says it is not in Sagebrush yet; hasattr, getattr's default, from-import and private names as CPython's", () => {
  const out = run(`
import builtins, importlib
N = "sagebrush_no_such_name"
for mod in ${JSON.stringify(MODULES.filter((m) => !OWN_MISS.includes(m)))}:
    m = importlib.import_module(mod)
    hint = "%s.%s is not in Sagebrush yet (to find what is: sagebrush --search %s --mode python, or the search box)" % (mod, N, N)
    try:
        getattr(m, N)
        print(mod, "has", N)
    except AttributeError as e:
        if not (type(e) is not builtins.AttributeError and str(e) == "module '%s' has no attribute '%s': %s" % (mod, N, hint)
                and repr(e) == "AttributeError(%r)" % str(e) and e.name == N and e.obj is m):
            print(mod, "attribute:", type(e), repr(str(e)))
    if hasattr(m, N) or getattr(m, N, "d") != "d":
        print(mod, "hasattr/getattr default")
    try:
        exec("from %s import %s" % (mod, N), {})
        print(mod, "from-import worked")
    except ImportError as e:
        if str(e) != "cannot import name '%s' from '%s': %s" % (N, mod, hint):
            print(mod, "from-import:", repr(str(e)))
    try:
        getattr(m, "_" + N)
    except AttributeError as e:
        if type(e) is not builtins.AttributeError or str(e) != "module '%s' has no attribute '_%s'" % (mod, N) or e.name != "_" + N or e.obj is not m:
            print(mod, "private:", type(e), repr(str(e)))
    if hasattr(m, "_" + N) or getattr(m, "_" + N, "d") != "d":
        print(mod, "private hasattr/getattr default")
print("done", len(${JSON.stringify(MODULES.filter((m) => !OWN_MISS.includes(m)))}))
`);
  assert.equal(out, `done ${MODULES.filter((m) => !OWN_MISS.includes(m)).length}\n`);
});

test("seaborn: a name the module lacks is its NotImplementedError, as before; a FacetGrid's or JointGrid's missing attribute has the hint", () => {
  const out = run(`
import builtins
import seaborn as sns
for n in ("sagebrush_no_such_name", "_sagebrush_no_such_name"):
    try:
        getattr(sns, n)
    except NotImplementedError as e:
        print(str(e).split(" (")[0])
try:
    sns.__sagebrush_no_such_name__
except AttributeError as e:
    print(type(e) is builtins.AttributeError, e)
try:
    from seaborn import sagebrush_no_such_name
except NotImplementedError as e:
    print(str(e).split(" (")[0])
for c in (sns.FacetGrid, sns.JointGrid):
    print(c.__sagebrush_missing__("sagebrush_no_such_name"))
`);
  const hint = (p: string) => `: ${p}.sagebrush_no_such_name is not in Sagebrush yet (to find what is: sagebrush --search sagebrush_no_such_name --mode python, or the search box)`;
  assert.equal(out, ["seaborn.sagebrush_no_such_name is not in Sagebrush yet", "seaborn._sagebrush_no_such_name is not in Sagebrush yet",
    "True __sagebrush_no_such_name__", "seaborn.sagebrush_no_such_name is not in Sagebrush yet",
    hint("seaborn.FacetGrid"), hint("seaborn.JointGrid"), ""].join("\n"));
});

test("matplotlib's Axes, Figure and pyplot, and the 3-D Axes: a name of lib/matplotlib/_names.py keeps the wording its hint had before; another has the new one", () => {
  const out = run(`
import matplotlib.pyplot as plt
fig, ax = plt.subplots()
ax3 = plt.figure().add_subplot(projection="3d")
for f in (lambda: ax.lines, lambda: fig.ginput, lambda: plt.xkcd, lambda: ax.sagebrush_no_such_name, lambda: plt.sagebrush_no_such_name,
          lambda: ax3.lines, lambda: ax3.sagebrush_no_such_name):
    try:
        f()
    except AttributeError as e:
        print(e)
`);
  const tail = (n: string) => ` is not in Sagebrush yet (to find what is: sagebrush --search ${n} --mode python, or the search box)`;
  assert.equal(out, [`'Axes' object has no attribute 'lines': matplotlib's Axes.lines${tail("lines")}`,
    `'Figure' object has no attribute 'ginput': matplotlib's Figure.ginput${tail("ginput")}`,
    `module 'matplotlib.pyplot' has no attribute 'xkcd': matplotlib's pyplot.xkcd${tail("xkcd")}`,
    `'Axes' object has no attribute 'sagebrush_no_such_name': matplotlib.axes.Axes.sagebrush_no_such_name${tail("sagebrush_no_such_name")}`,
    `module 'matplotlib.pyplot' has no attribute 'sagebrush_no_such_name': matplotlib.pyplot.sagebrush_no_such_name${tail("sagebrush_no_such_name")}`,
    `'Axes3D' object has no attribute 'lines': matplotlib's Axes.lines${tail("lines")}`,
    `'Axes3D' object has no attribute 'sagebrush_no_such_name': mpl_toolkits.mplot3d.axes3d.Axes3D.sagebrush_no_such_name${tail("sagebrush_no_such_name")}`,
    ""].join("\n"));
});

test("a facade error keeps an attribute set on it and its notes through pickle, copy.copy and copy.deepcopy", () => {
  const out = run(`
import builtins, copy, pickle
import numpy as np
try:
    np.sagebrush_no_such_name
except AttributeError as e:
    err = e
err.extra = 1
err.add_note("n")
for r in (pickle.loads(pickle.dumps(err)), copy.copy(err), copy.deepcopy(err)):
    print(type(r) is builtins.AttributeError, r.args == (str(err),), r.extra, r.__notes__, r.name, sorted(r.__dict__))
`);
  const row = "True True 1 ['n'] sagebrush_no_such_name ['__notes__', 'extra']";
  assert.equal(out, [row, row, row, ""].join("\n"));
});

test("an AttributeError subclass pickles and copies as before the hook: a slotted one, one with its own __init__, a pickle the build before wrote", () => {
  const out = run(`
import copy, pickle
class E(AttributeError):
    __slots__ = ("code",)
e = E("missing")
e.code = 42
for p in (2, 3, 4, 5):
    r = pickle.loads(pickle.dumps(e, protocol=p))
    print(p, type(r).__name__, r.args, r.code)
print(copy.copy(e).code, copy.deepcopy(e).code)
class F(AttributeError):
    def __init__(self, code, field):
        super().__init__(f"{code}: {field}")
        self.code = code
        self.field = field
f = F(1, "x")
for r in (pickle.loads(pickle.dumps(f)), copy.copy(f), copy.deepcopy(f)):
    print(type(r).__name__, r.args, r.code, r.field)
# (protocol 4, as the build before the hook wrote E("q") with its name set: the name in the instance dict)
r = pickle.loads(b'\\x80\\x04\\x953\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x8c\\x08__main__\\x94\\x8c\\x01E\\x94\\x93\\x94)\\x81\\x94}\\x94(\\x8c\\x04args\\x94\\x8c\\x01q\\x94\\x85\\x94\\x8c\\x04name\\x94\\x8c\\x02nm\\x94ub.')
print(type(r).__name__, r.args, r.name)
`);
  assert.equal(out, ["2 E ('missing',) 42", "3 E ('missing',) 42", "4 E ('missing',) 42", "5 E ('missing',) 42", "42 42",
    "F ('1: x',) 1 x", "F ('1: x',) 1 x", "F ('1: x',) 1 x", "E ('q',) nm", ""].join("\n"));
});

test("a package's submodule it doesn't import itself, not imported yet: CPython's plain AttributeError, then the module", () => {
  const out = run(`
import builtins
import matplotlib, plotly, sympy
for m, sub in ((matplotlib, "animation"), (plotly, "express"), (sympy, "abc")):
    try:
        getattr(m, sub)
        print("found", sub)
    except AttributeError as e:
        print(type(e) is builtins.AttributeError, e)
for name in ("_can't", "can't"):
    try:
        getattr(plotly, name)
    except AttributeError as e:
        print(type(e) is builtins.AttributeError, e)
import plotly.express as px
for name in ("_can't", '_a"b', "can't"):
    try:
        getattr(px, name)
    except AttributeError as e:
        print(type(e) is builtins.AttributeError, e)
class Alias(str):
    def __str__(self): return "_alias"
class Raises(str):
    def __str__(self): raise RuntimeError("render called")
class ClassRaises:
    @property
    def __class__(self): raise RuntimeError("class read")
    def __repr__(self): return "_from_repr"
for name in (Alias("_missing"), Raises("_missing"), ClassRaises()):
    try:
        px.__getattr__(name)
    except AttributeError as e:
        print(type(e) is builtins.AttributeError, e)
import matplotlib.animation
print(matplotlib.animation.__name__)
`);
  assert.equal(out, ["True module 'matplotlib' has no attribute 'animation'", "True module 'plotly' has no attribute 'express'",
    "True module 'sympy' has no attribute 'abc'", `True module 'plotly' has no attribute "_can't"`,
    `False module 'plotly' has no attribute "can't": plotly.can't is not in Sagebrush yet (to find what is: sagebrush --search can't --mode python, or the search box)`,
    // (plotly.express is a plain module in plotly 7.1.0: CPython's message, the name in single quotes as it is, #4606)
    `True module 'plotly.express' has no attribute '_can't'`, `True module 'plotly.express' has no attribute '_a"b'`,
    `False module 'plotly.express' has no attribute 'can't': plotly.express.can't is not in Sagebrush yet (to find what is: sagebrush --search can't --mode python, or the search box)`,
    // (a str subclass's name: its own characters, never its __str__, as CPython's message)
    "True module 'plotly.express' has no attribute '_missing'", "True module 'plotly.express' has no attribute '_missing'",
    // (not a str, only by calling the hook itself: its repr, as before, and its __class__ never read)
    "True module 'plotly.express' has no attribute _from_repr",
    "matplotlib.animation", ""].join("\n"));
});

test("each miss's name and obj, as CPython's: a submodule not imported yet, private and public names, the plain error and the hinted one", () => {
  // (as CPython 3.14 with SymPy, matplotlib and plotly: name and obj set on every miss; pickled, name kept and obj None)
  const out = run(`
import pickle
import matplotlib, plotly, sympy, numpy
for m, n in ((sympy, "abc"), (matplotlib, "animation"), (plotly, "express"), (sympy, "_nope"), (numpy, "_nope"),
             (numpy, "sagebrush_no_such_name"), (plotly, "sagebrush_no_such_name")):
    try:
        getattr(m, n)
    except AttributeError as e:
        r = pickle.loads(pickle.dumps(e))
        print(n, e.name == n, e.obj is m, r.name == n, getattr(r, "obj", None))
`);
  assert.equal(out, ["abc True True True None", "animation True True True None", "express True True True None", "_nope True True True None",
    "_nope True True True None", "sagebrush_no_such_name True True True None", "sagebrush_no_such_name True True True None", ""].join("\n"));
});

test("a miss's name and obj are AttributeError's slots, never its instance dict, as CPython's", () => {
  // (as CPython 3.14 with SymPy and NumPy: popping obj or name from __dict__ finds nothing and leaves them; a plain
  // AttributeError's name and obj are None until set, and pickle with name kept and obj not)
  const out = run(`
import pickle
import sympy, numpy
for m, n in ((sympy, "abc"), (numpy, "_nope"), (numpy, "sagebrush_no_such_name")):
    try:
        getattr(m, n)
    except AttributeError as e:
        print(n, e.__dict__.pop("obj", None), e.__dict__.pop("name", None), e.obj is m, e.name)
e = AttributeError("m")
print(e.name, e.obj)
e.name, e.obj, e.foo = "n", [1], 3
r = pickle.loads(pickle.dumps(e))
print("name" in e.__dict__, "obj" in e.__dict__, r.args, r.name, r.obj, r.foo)
`);
  assert.equal(out, ["abc None None True abc", "_nope None None True _nope", "sagebrush_no_such_name None None True sagebrush_no_such_name",
    "None None", "False False ('m',) n None 3", ""].join("\n"));
});

test("the builtin AttributeError as before: a miss's error re-initialised, a subclass's own `name` and an instance's, pickled; a module __getattr__'s error keeps the name and obj it set", () => {
  // (as CPython 3.14: the facade sets name and obj on its own misses only, never on an error user code raises)
  const out = run(`
import pickle, types
import numpy
try:
    numpy._nope
except AttributeError as e:
    err = e
err.__init__("new")
print(err.args, str(err))
class E(AttributeError):
    name = "cls"
e = E("m")
print(e.name, pickle.loads(pickle.dumps(e)).name)
e.__dict__["name"] = "d"
print(e.name, pickle.loads(pickle.dumps(e)).name)
m = types.ModuleType("mm")
def ga(n):
    e = AttributeError("m")
    e.name = None
    e.obj = None
    raise e
m.__getattr__ = ga
try:
    m.x
except AttributeError as e:
    print(e.name, e.obj)
`);
  assert.equal(out, ["('new',) new", "cls cls", "d d", "None None", ""].join("\n"));
});

test("the errors pickle as CPython's: a plain AttributeError with the message shown and its name; the ImportError as itself", () => {
  const out = run(`
import builtins, pickle
import numpy as np
import matplotlib.pyplot as plt
for f in (lambda: np.sagebrush_no_such_name, lambda: np.zeros(2).sagebrush_no_such_name, lambda: plt.gca().sagebrush_no_such_name):
    try:
        f()
    except AttributeError as e:
        r = pickle.loads(pickle.dumps(e))
        print(type(r) is builtins.AttributeError, r.args == (str(e),), r.name)
try:
    from numpy import sagebrush_no_such_name
except ImportError as e:
    r = pickle.loads(pickle.dumps(e))
    print(type(r) is ImportError, str(r) == str(e), r.name)
`);
  assert.equal(out, ["True True sagebrush_no_such_name", "True True sagebrush_no_such_name", "True True sagebrush_no_such_name", "True True numpy", ""].join("\n"));
});

test("the classes: a missing public method says it is not in Sagebrush yet; private names, duck typing and a user's subclass as CPython's", () => {
  const out = run(`
import builtins
import numpy as np
import sympy
import matplotlib.pyplot as plt
fig, ax = plt.subplots()
ax3 = plt.figure().add_subplot(projection="3d")
import numpy
surf = ax3.plot_surface(*numpy.meshgrid([0.0, 1.0], [0.0, 1.0]), numpy.zeros((2, 2)))
wire = ax3.plot_wireframe(*numpy.meshgrid([0.0, 1.0], [0.0, 1.0]), numpy.zeros((2, 2)))
x = sympy.Symbol("x")
N = "sagebrush_no_such_name"
for path, obj in (("numpy.ndarray", np.zeros(2)), ("numpy.int64", np.int64(3)), ("numpy.float64", np.float64(1.5)),
                  ("numpy.bool", np.True_), ("numpy.complex128", np.complex128(1j)),
                  ("matplotlib.axes.Axes", ax), ("matplotlib.figure.Figure", fig),
                  ("mpl_toolkits.mplot3d.axes3d.Axes3D", ax3), ("mpl_toolkits.mplot3d.art3d.Poly3DCollection", surf),
                  ("mpl_toolkits.mplot3d.art3d.Line3DCollection", wire),
                  ("sympy.Symbol", x), ("sympy.Expr", x + 1), ("sympy.matrices.Matrix", sympy.Matrix([[1]]))):
    # (ndarray named by its tp_name, as CPython's NumPy: 'numpy.ndarray' object has no attribute ...)
    t = "numpy.ndarray" if path == "numpy.ndarray" else type(obj).__name__
    try:
        getattr(obj, N)
        print(path, "has", N)
    except AttributeError as e:
        want = "'%s' object has no attribute '%s': %s.%s is not in Sagebrush yet (to find what is: sagebrush --search %s --mode python, or the search box)" % (t, N, path, N, N)
        if type(e) is builtins.AttributeError or str(e) != want or e.name != N or e.obj is not obj:
            print(path, type(e), repr(str(e)))
    if hasattr(obj, N) or getattr(obj, N, 0) != 0:
        print(path, "hasattr/getattr default")
    try:
        getattr(obj, "_" + N)
    except AttributeError as e:
        if type(e) is not builtins.AttributeError or str(e) != "'%s' object has no attribute '_%s'" % (t, N) or e.name != "_" + N or e.obj is not obj:
            print(path, "private:", type(e), repr(str(e)))
    # (the protocols the stack probes for, by hasattr: as before, never the hint)
    for probe in ("__array_priority__", "_repr_html_", "__wrapped__", "_ipython_display_"):
        try:
            getattr(obj, probe)
        except AttributeError as e:
            if type(e) is not builtins.AttributeError or "not in Sagebrush" in str(e):
                print(path, probe, repr(str(e)))
print(hasattr(np.zeros(2), "shape"), hasattr(np.zeros(2), "__array__"), hasattr(np.int64(1), "dtype"), np.int64(3).cumsum().tolist() if hasattr(np.int64(3), "cumsum") else "no cumsum", repr(np.int64(3).sum()) if hasattr(np.int64(3), "sum") else "no sum")
class Mine(sympy.Symbol):
    pass
try:
    Mine("y").sagebrush_no_such_name
except AttributeError as e:
    print(type(e) is builtins.AttributeError, e, e.name)
`);
  assert.equal(out, ["True True True [3] np.int64(3)", "True 'Mine' object has no attribute 'sagebrush_no_such_name' sagebrush_no_such_name", ""].join("\n"));
});

test("the error shown: a traceback reads AttributeError, with the hint", () => {
  let err = "";
  try {
    run("import numpy as np\nnp.busday_count");
  } catch (e: any) {
    err = String(e.stderr);
  }
  assert.match(err, /\nAttributeError: module 'numpy' has no attribute 'busday_count': numpy\.busday_count is not in Sagebrush yet \(to find what is: sagebrush --search busday_count --mode python, or the search box\)\n$/);
});

test("every name the modules had still resolves: a private helper (scipy.optimize._admit), a module's own __getattr__, a lazy submodule", () => {
  // (the hook acts only on a miss, after the module's dict and its own __getattr__; audited against the build before
  // the hook, numpy, scipy, sympy, matplotlib, plotly and pandas: dir() and each class's dir(), every name resolving
  // there resolving here to the same kind of object)
  const out = run(`
import scipy, scipy.optimize as opt, plotly.express as px, numpy
print(opt._admit.__name__, callable(px.__getattr__), scipy.stats.__name__, numpy.linalg.__name__)
`);
  assert.equal(out, "_admit True scipy.stats numpy.linalg\n");
});

test("each module's _not_yet lines are guarded, so CPython loads the file by path as before (scipy-tests' memory trace of lib/scipy/optimize.py)", () => {
  const bad: string[] = [];
  for (const r of roots) {
    const files: string[] = [];
    const visit = (d: string) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) visit(p); else if (f.endsWith(".py")) files.push(p); } };
    for (const top of FACADES) if (existsSync(join(r, top))) visit(join(r, top));
    for (const p of files) {
      const lines = readFileSync(p, "utf8").split("\n");
      lines.forEach((l, i) => {
        if (/^(__import__\("_not_yet"\)|from _not_yet import)/.test(l)) bad.push(`${p}:${i + 1}`);
        else if (/^ {4}(__import__\("_not_yet"\)|from _not_yet import)/.test(l) && !(lines[i - 1] === "try:" && /^except ImportError\b/.test(lines[i + 1] ?? ""))) bad.push(`${p}:${i + 1}`);
      });
    }
  }
  // (packages/*/py run only under Sagebrush, never loaded by CPython)
  assert.deepEqual(bad.filter((p) => !p.includes("/packages/")), []);
  const py = process.env.PYTHON_ORACLE ?? "python3";
  try {
    execFileSync(py, ["-c", "import numpy"], { stdio: "ignore" });
  } catch {
    return; // (no CPython with NumPy here: the scipy corpus ratchet runs the file so)
  }
  const out = execFileSync(py, ["-I", "-c", `
import importlib.util, sys
spec = importlib.util.spec_from_file_location("sb_optimize", sys.argv[1])
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)
print(m._admit.__name__, hasattr(m, "nope"))
`, join(ROOT, "lib/scipy/optimize.py")], { encoding: "utf8" });
  assert.equal(out, "_admit False\n");
});
