// ci: web-runner order=413
// The fallback runtime's Python helper (web/fallback/index.html PY_HELPER), its cell-private names, under the host's
// CPython (no Pyodide, no network): the page's own helper source, read from the page, with Pyodide's CodeRunner stood
// in. Only the module's private names are the cell's: a parameter, a keyword argument, a class's attribute, a
// function's local and a nonlocal stay as written; a nested function's free use of a module name, a global statement,
// imports, except and match bindings are renamed; output names read without being bound (_, __) are the notebook's;
// an error names them as written, without "Did you mean" another cell's spelling; every program of the reactive
// scheduler's fuzz corpus (test/fuzz-cases-*.json), as written and with its names made private, prints and raises as
// plain CPython.  node web/fallback/test-fallback-python.mjs
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const page = readFileSync(new URL("./index.html", import.meta.url), "utf8");
const start = page.indexOf("const PY_HELPER = String.raw`") + "const PY_HELPER = String.raw`".length;
const helper = page.slice(start, page.indexOf("`;", start));
if (start < 40 || !helper.includes("class Rename")) { console.log("FAIL: PY_HELPER not found in web/fallback/index.html"); process.exit(1); }
// (the helper is a String.raw template in the page's script: a backtick or ${ in it (a Python comment's) would end it
//  early or interpolate, and the page's whole script would fail to parse; the frame would never answer)
{
  const bad = [];
  if (/[`]|\$\{/.test(helper)) bad.push("PY_HELPER has a backtick or ${");
  const script = page.slice(page.indexOf("<script>") + "<script>".length, page.lastIndexOf("</script>"));
  try { new Function(script); } catch (e) { bad.push("the page's script doesn't parse: " + e.message); }
  console.log((bad.length ? "FAIL " : "ok   ") + "the page's script parses, and its Python helper is a plain template (no backtick, no ${)" + (bad.length ? ": " + bad.join("; ") : ""));
  if (bad.length) process.exit(1);
}

let pinFails = 0;
// (the pins, read from the page: Pyodide's package list (pyodide-lock.json) is pinned beside its loader and core,
//  fetched through the hash check with them, handed to the worker with the entry, and given to loadPyodide as
//  lockFileContents (never a list Pyodide fetches itself), its packages from the pinned directory)
{
  const bad = [];
  if (!/lock: \["pyodide-lock\.json", "sha384-[A-Za-z0-9+/]{64}"\]/.test(page)) bad.push("no sha384 pin for pyodide-lock.json");
  if (!/checked\(PIN\.pyodide\.base \+ PIN\.pyodide\.lock\[0\], PIN\.pyodide\.lock\[1\]\)/.test(page)) bad.push("the lock isn't fetched through checked()");
  if (!/\.then\(\(\[entry, lock\]\) => w\.postMessage\(\{ op: "init",[^}]*\bentry, lock \}, \[entry, lock\]\)/.test(page)) bad.push("the checked lock isn't handed to the worker");
  if (!/start\(msg\.t0, msg\.entry, msg\.lock\)/.test(page)) bad.push("the worker doesn't start with the lock");
  // (checked() is the pin: the bytes' SHA-384 compared with it, a mismatch refused)
  if (!/const got = "sha384-" \+ b64\(await crypto\.subtle\.digest\("SHA-384", bytes\)\);\s*if \(got !== sri\) throw new Error\(/.test(page)) bad.push("checked() doesn't refuse bytes whose SHA-384 isn't the pin");
  if (!/loadPyodide\(\{ indexURL: PIN\.base, packageBaseUrl: PIN\.base, lockFileContents: new TextDecoder\(\)\.decode\(lock\),/.test(page) || /lockFileURL/.test(page)) bad.push("loadPyodide isn't given the checked list as lockFileContents");
  console.log((bad.length ? "FAIL " : "ok   ") + "Pyodide's package list is pinned, checked and handed to loadPyodide as its contents" + (bad.length ? ": " + bad.join("; ") : ""));
  if (bad.length) pinFails = bad.length;
}

const driver = String.raw`
import ast, asyncio, json, sys, types
code = types.ModuleType("pyodide.code")
code.CodeRunner = object
ffi = types.ModuleType("pyodide.ffi")
ffi.can_run_sync = lambda: True
ffi.run_sync = asyncio.run
sys.modules["pyodide"] = types.ModuleType("pyodide")
sys.modules["pyodide.code"] = code
sys.modules["pyodide.ffi"] = ffi
ns = {}
exec(sys.stdin.read(), ns)

def rename(src, key="k"):
    tree = ast.parse(src)
    v = ns["Names"](); v.visit(tree)
    ren = {n: "_" + key + n for n in v.all if ns["is_local"](n) and not (ns["is_output"](n) and n not in v.bound)}
    ns["Rename"](ren).run(tree)
    ast.fix_missing_locations(tree)
    return tree, {m: n for n, m in ren.items()}

def value(src, key="k", g=None):
    # (the cell run as the helper would: its last expression's value)
    tree, disp = rename(src, key)
    g = {} if g is None else g
    last = tree.body.pop() if tree.body and isinstance(tree.body[-1], ast.Expr) else None
    exec(compile(tree, "<cell>", "exec"), g)
    return eval(compile(ast.Expression(last.value), "<cell>", "eval"), g) if last else None

# Run the helper itself, including the empty sanitized key of cell "_".
class Runner:
    def __init__(self, code, filename, *, flags):
        self.ast = ast.parse(code, filename)
        self.flags = flags
    def compile(self):
        self.code = compile(self.ast, "<cell>", "exec", flags=self.flags)
    async def run_async(self, g):
        pending = eval(self.code, g)
        if pending is not None:
            await pending
ns["CodeRunner"] = Runner
ns["G"] = {}
def reactive_run(code, key):
    return asyncio.run(ns["run"](code, key, bool(key), [], {}, None))
hint = "a reactive notebook has no Out[]/_N"
assert reactive_run("import asyncio; result = await asyncio.sleep(0, result=42)", "c0")[0] == ""
assert ns["G"]["result"] == 42
assert reactive_run("def f(): return _i2", "c1")[0] == ""
kind, text = reactive_run("f()", "c2")
assert kind == "error" and "NameError: name '_i2' is not defined" in text and hint in text and "_c1_i2" not in text, text
kind, text = reactive_run("Out[1]", "")
assert kind == "error" and "NameError: name 'Out' is not defined" in text and hint in text, text
for name in ("Out", "In", "_1", "_i22", "_i", "Other"):
    try:
        value(name)
    except NameError as e:
        disp = rename(name)[1]
        for reactive in (True, False):
            text = ns["error_text"](e, None, disp, reactive)
            assert ("a reactive notebook has no Out[]/_N" in text) == (reactive and name not in ("_i", "Other")), text
    else:
        raise AssertionError(name)
assert reactive_run('_1 = "mine"', "c3")[0] == ""
kind, text = reactive_run("print(_1)", "c4")
assert kind == "error" and "NameError: name '_1' is not defined" in text and hint not in text, text
out = {}
out["kwarg"] = value("def f(_x=0, **kw):\n    return _x\nf(_x=42)")
out["classattr"] = value("class Limits:\n    _default = 42\ngetattr(Limits, '_default', 0)")
out["local"] = value("_g = 5\ndef h():\n    _loc = 1\n    return _g + _loc\nh()")
out["nonlocal"] = value("def outer():\n    _n = 1\n    def inner():\n        nonlocal _n\n        _n += 1\n        return _n\n    return inner()\nouter()")
out["method_global"] = value("_a = 'module'\nclass C:\n    _a = 'class'\n    def m(self):\n        return _a\nC().m()")
out["comprehension"] = value("_k = 3\n[_i * _k for _i in range(3)]")
out["global_stmt"] = value("def g():\n    global _c\n    _c = 7\ng()\n_c")
out["match"] = value("match [1, 2, 3]:\n    case [_first, *_rest]:\n        pass\n(_first, _rest)")
out["except"] = value("try:\n    1/0\nexcept ZeroDivisionError as _e:\n    _m = type(_e).__name__\n_m")
# (the code that runs: the module's private names renamed, each to this cell's spelling)
tree, disp = rename("_tmp = 1\ndef get_tmp():\n    return _tmp\nimport _thread\nfrom os import _exit as _ex\n_ * 2", "c1")
out["unparsed"] = ast.unparse(tree)
out["disp"] = disp
# (two cells: one's private names unseen by the other)
g = {}
value("_tmp = 1\ndef get_tmp():\n    return _tmp", "c1", g)
value("_tmp = 2", "c2", g)
out["two_cells"] = value("get_tmp()", "c3", g)
try:
    value("_tmp", "c4", g)
    out["unseen"] = None
except NameError as e:
    ns["keys"].update({"c1", "c2", "c3", "c4"})
    import traceback
    out["unseen"] = ns["unmangled"]("".join(traceback.format_exception_only(type(e), e)), {"_c4_tmp": "_tmp"})
# (each as plain CPython runs it: the value, or the error's type)
def plain(src):
    t = ast.parse(src)
    last = t.body.pop()
    g = {}
    exec(compile(t, "<cell>", "exec"), g)
    return eval(compile(ast.Expression(last.value), "<cell>", "eval"), g)
def either(f, src):
    try:
        return ["value", f(src)]
    except Exception as e:
        return ["error", type(e).__name__]
SAME = {
    "walrus in a comprehension (binds the module's)": "_last = -1\n[(_last := v) for v in range(3)]\n_last",
    "walrus in a comprehension in a function (binds the function's)": "def f():\n    [(_w := v) for v in range(3)]\n    return _w\nf()",
    "walrus in a nested comprehension": "_n = 0\n[[(_n := a * b) for b in range(2)] for a in range(3)]\n_n",
    "a class's global statement, its body": "_v = 100\ndef f():\n    class C:\n        global _v\n        _v = 42\n        def m(self):\n            return _v\n    return C().m()\nf()",
    "a class's global statement, never its methods'": "_v = 100\ndef f():\n    _v = 7\n    class C:\n        global _v\n        _v = 42\n        def m(self):\n            return _v\n    return C().m()\n(f(), _v)",
    "a class body reading the name it binds (_default = _default)": "_default = 42\nclass C:\n    _default = _default\nC._default",
    "a class body reading its own name after binding it": "_d = 42\nclass C:\n    _d = 1\n    x = _d\n(C.x, _d)",
    "a class body inside a function reading a name it binds": "def f():\n    _q = 5\n    class C:\n        _q = _q + 1\n    return C._q\nf()",
    "a parenthesized annotation binds nothing ((_x): int)": "_x = 5\ndef f():\n    (_x): int\n    return _x\nf()",
    "an annotation binds the function's own (_x: int)": "_x = 5\ndef f():\n    _x: int\n    return _x\nf()",
    "Codex round 3, 1: walrus in a comprehension": "_latest = -1\n[_latest := n for n in range(3)]\n_latest",
    "Codex round 3, 2: a class's global statement and a method": "_value = 100\ndef outer():\n    _value = 42\n    class C:\n        global _value\n        def read(self):\n            return _value\n    return C().read()\nouter()",
    "Codex round 3, 3: a class body's try around reading the name it binds": "_default = 42\nclass Limits:\n    try:\n        _default = _default\n    except NameError:\n        _default = 0\nLimits._default",
    "type parameters (PEP 695): a def's own, in its annotations": "_T = int\ndef identity[_T](x: _T) -> _T:\n    return x\nidentity.__annotations__['x'] is identity.__type_params__[0]",
    "type parameters: a class's own, in its body's annotations": "_T = int\nclass Box[_T]:\n    item: _T\nBox.__annotations__['item'] is Box.__type_params__[0]",
    "type parameters: a bound and a base are the module's": "_T = int\n_B = list\ndef h[_U: _T](x: _U) -> _U:\n    return x\nclass D[_X](_B):\n    pass\n(h.__type_params__[0].__bound__ is int, D.__mro__[1] is list)",
    "Codex 751b, 1: a class-body annotation reads the class's binding (deferred, PEP 649)": "_kind = str\nclass C:\n    _kind = int\n    x: _kind\nC.__annotations__['x'] is int",
    "Codex 751b, 2: a generic method's annotation reads the enclosing class's binding": "_kind = str\nclass C:\n    _kind = int\n    def f[T](self, x: _kind): pass\nC.f.__annotations__['x'] is int",
    "a method's argument and return annotations read the class's binding": "_kind = str\nclass C:\n    _kind = int\n    def f(self, x: _kind) -> _kind: pass\n(C.f.__annotations__['x'] is int, C.f.__annotations__['return'] is int)",
    "a type alias in a class reads the class's binding": "_kind = str\nclass C:\n    _kind = int\n    type Item = _kind\nC.Item.__value__ is int",
    "a class-body annotation of a name the class doesn't bind is the module's": "_kind = str\nclass C:\n    x: _kind\nC.__annotations__['x'] is str",
    "a method's annotation with a type parameter of the class's name: the class's binding wins (as CPython)": "_kind = str\nclass C:\n    _kind = int\n    def f[_kind](self, x: _kind): pass\nC.f.__annotations__['x'] is C.f.__type_params__[0]",
    "a class's annotation with no value binds nothing in its namespace (_x: _x)": "_x = 6\nclass C:\n    _x: _x\nC.__annotations__['_x'] is _x if '_x' in C.__annotations__ else 'renamed'",
    "Codex 85d6, 1: a class binding under if TYPE_CHECKING: falls back to the module's (dataclass field)": "from dataclasses import dataclass, fields\nfrom typing import TYPE_CHECKING\n_kind = str\n@dataclass\nclass C:\n    if TYPE_CHECKING: _kind = int\n    x: _kind\nfields(C)[0].type is str",
    "Codex 85d6, 2: a class's valueless annotation in a function: the module's, never the function's": "from dataclasses import dataclass, fields\n_kind = str\ndef outer():\n    _kind = int\n    @dataclass\n    class C:\n        _kind: str\n        x: _kind\n    return fields(C)[1].type is str\nouter()",
    "a class annotation of a function's name the class doesn't hold: the function's": "_kind = str\ndef outer():\n    _kind = int\n    class C:\n        x: _kind\n    return C.__annotations__['x']\nouter() is int",
    "a cell that rebinds locals: a class body's self-read still works": "locals = None\n_d = 42\nclass C:\n    _d = _d\nC._d",
    "a function's global statement, seen by a function inside it": "_z = 1\ndef f():\n    global _z\n    def g():\n        return _z\n    _z = 9\n    return g()\n(f(), _z)",
}
out["same"] = {k: [either(plain, v), either(value, v)] for k, v in SAME.items()}

# The reactive scheduler's fuzz corpus (test/fuzz-cases-*.json: random notebooks weighted toward scoping: walrus,
# global, del, except ... as, class bodies, lambdas, comprehensions, defaults), each notebook as one cell (where the
# private names can't change what it means): as written, and with every name it binds made private (_x), so the rename
# acts everywhere. Each must print and raise exactly as plain CPython does.
import builtins, contextlib, glob, io
def printed(tree):
    buf, g = io.StringIO(), {"__name__": "__main__"}
    try:
        with contextlib.redirect_stdout(buf):
            exec(compile(tree, "<cell>", "exec"), g)
        return [buf.getvalue(), None]
    except BaseException as e:
        return [buf.getvalue(), type(e).__name__]
class Binds(ast.NodeVisitor):
    def __init__(self):
        self.names = set()
    def visit_Name(self, n):
        if not isinstance(n.ctx, ast.Load):
            self.names.add(n.id)
    def visit_arg(self, n):
        self.names.add(n.arg); self.generic_visit(n)
    def d(self, n):
        self.names.add(n.name); self.generic_visit(n)
    visit_FunctionDef = visit_AsyncFunctionDef = visit_ClassDef = d
    def visit_alias(self, n):
        if n.asname: self.names.add(n.asname)
    def visit_ExceptHandler(self, n):
        if n.name: self.names.add(n.name)
        self.generic_visit(n)
    def visit_MatchAs(self, n):
        if n.name: self.names.add(n.name)
        self.generic_visit(n)
    def visit_MatchStar(self, n):
        if n.name: self.names.add(n.name)
class Private(ast.NodeTransformer):
    def __init__(self, names):
        self.m = {n: "_" + n for n in names if not n.startswith("_") and not hasattr(builtins, n)}
    def r(self, x):
        return self.m.get(x, x)
    def visit_Name(self, n):
        n.id = self.r(n.id); return n
    def visit_arg(self, n):
        n.arg = self.r(n.arg); self.generic_visit(n); return n
    def d(self, n):
        n.name = self.r(n.name); self.generic_visit(n); return n
    visit_FunctionDef = visit_AsyncFunctionDef = visit_ClassDef = d
    def visit_keyword(self, n):
        if n.arg: n.arg = self.r(n.arg)
        self.generic_visit(n); return n
    def visit_alias(self, n):
        if n.asname: n.asname = self.r(n.asname)
        return n
    def visit_ExceptHandler(self, n):
        if n.name: n.name = self.r(n.name)
        self.generic_visit(n); return n
    def visit_Global(self, n):
        n.names = [self.r(x) for x in n.names]; return n
    visit_Nonlocal = visit_Global
    def visit_MatchAs(self, n):
        if n.name: n.name = self.r(n.name)
        self.generic_visit(n); return n
    def visit_MatchStar(self, n):
        if n.name: n.name = self.r(n.name)
        return n
def renamed(text):
    tree, disp = rename(text)
    o, e = printed(tree)
    return [o.replace("_k_", "_"), e]
progs = []
for f in sorted(glob.glob(sys.argv[1])):
    for c in json.load(open(f)):
        codes = list(c.get("codes") or [])
        progs.append("\n".join(codes))
        ch = c.get("change")
        if ch and 0 <= ch[0] < len(codes):
            codes[ch[0]] = ch[1]
            progs.append("\n".join(codes))
fuzz = {"programs": 0, "differ": []}
for text in progs:
    b = Binds(); b.visit(ast.parse(text))
    for t in (text, ast.unparse(ast.fix_missing_locations(Private(b.names).visit(ast.parse(text))))):
        fuzz["programs"] += 1
        a = printed(ast.parse(t))
        a = [a[0].replace("_k_", "_"), a[1]]
        try:
            p = renamed(t)
        except Exception as e:
            p = ["", "helper: " + repr(e)]
        if a != p and len(fuzz["differ"]) < 5:
            fuzz["differ"].append({"program": t[:400], "cpython": a, "page": p})
        elif a != p:
            fuzz["differ"].append(None)
out["fuzz"] = fuzz
print(json.dumps(out))
`;

let r;
try {
  r = JSON.parse(execFileSync("python3", ["-I", "-c", driver, new URL("../../test/fuzz-cases-*.json", import.meta.url).pathname], { input: helper, encoding: "utf8", timeout: 300000, maxBuffer: 64 * 2 ** 20 }));
} catch (e) {
  console.log("FAIL: the helper didn't run under python3: " + String(e?.stderr ?? e).slice(0, 800));
  process.exit(1);
}
let fails = 0;
const check = (ok, what, detail) => { console.log((ok ? "ok   " : "FAIL ") + what); if (!ok) { fails++; console.log("     " + JSON.stringify(detail).slice(0, 400)); } };
check(r.kwarg === 42, "a parameter and its keyword argument stay as written", r.kwarg);
check(r.classattr === 42, "a class's attribute stays as written", r.classattr);
check(r.local === 6, "a function's local stays; its free use of a module name is the module's", r.local);
check(r.nonlocal === 2, "a nonlocal stays as written", r.nonlocal);
check(r.method_global === "module", "a method's free name is the module's, never the class's attribute (as Python resolves it)", r.method_global);
check(JSON.stringify(r.comprehension) === "[0,3,6]", "a comprehension's own name stays; a module name in it is the module's", r.comprehension);
check(r.global_stmt === 7, "a global statement names the module's (renamed) name", r.global_stmt);
check(JSON.stringify(r.match) === "[1,[2,3]]", "names a match pattern binds are the cell's", r.match);
check(r.except === "ZeroDivisionError", "an except name is the cell's", r.except);
check(/^_c1_tmp = 1\n/.test(r.unparsed) && /return _c1_tmp/.test(r.unparsed) && /import _thread as _c1_thread/.test(r.unparsed) && /from os import _exit as _c1_ex/.test(r.unparsed) && /\n_ \* 2$/.test(r.unparsed), "the code that runs: the module's private names renamed (imports by an alias), an output name read unbound left to the notebook", r.unparsed);
check(r.disp?._c1_tmp === "_tmp", "…each renamed name shown as written", r.disp);
check(r.two_cells === 1, "two cells: each one's private _tmp its own", r.two_cells);
check(r.unseen === "NameError: name '_tmp' is not defined\n", "…another cell's private name: a NameError, as written, with no other cell's spelling suggested", r.unseen);
for (const [k, [cpy, pg]] of Object.entries(r.same ?? {})) check(JSON.stringify(cpy) === JSON.stringify(pg), `as CPython: ${k}`, { cpython: cpy, page: pg });
check(Object.keys(r.same ?? {}).length === 28, "…every case run");
check(r.fuzz?.programs >= 3000 && r.fuzz.differ.length === 0, `the reactive scheduler's fuzz corpus: ${r.fuzz?.programs} programs (as written and made private) print and raise as plain CPython`, r.fuzz?.differ?.slice(0, 3));
// (the pin's check counts too: it failing fails the file)
fails += pinFails;
console.log(fails ? `FAIL: ${fails} checks` : "ok: fallback Python helper");
process.exit(fails ? 1 : 0);
