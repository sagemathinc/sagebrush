// ci: web-runner order=413
// The fallback runtime's Python helper (web/fallback/index.html PY_HELPER), its cell-private names, under the host's
// CPython (no Pyodide, no network): the page's own helper source, read from the page, with Pyodide's CodeRunner stood
// in. Only the module's private names are the cell's: a parameter, a keyword argument, a class's attribute, a
// function's local and a nonlocal stay as written; a nested function's free use of a module name, a global statement,
// imports, except and match bindings are renamed; output names read without being bound (_, __) are the notebook's;
// an error names them as written, without "Did you mean" another cell's spelling.  node web/fallback/test-fallback-python.mjs
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const page = readFileSync(new URL("./index.html", import.meta.url), "utf8");
const start = page.indexOf("const PY_HELPER = String.raw`") + "const PY_HELPER = String.raw`".length;
const helper = page.slice(start, page.indexOf("`;", start));
if (start < 40 || !helper.includes("class Rename")) { console.log("FAIL: PY_HELPER not found in web/fallback/index.html"); process.exit(1); }

const driver = String.raw`
import ast, json, sys, types
code = types.ModuleType("pyodide.code")
code.CodeRunner = object
sys.modules["pyodide"] = types.ModuleType("pyodide")
sys.modules["pyodide.code"] = code
ns = {}
exec(sys.stdin.read(), ns)

def rename(src, key="k"):
    tree = ast.parse(src)
    v = ns["Names"](); v.visit(tree)
    ren = {n: "_" + key + n for n in v.all if ns["is_local"](n) and not (ns["is_output"](n) and n not in v.bound)}
    ns["Rename"](ren).scope(tree, [])
    ast.fix_missing_locations(tree)
    return tree, {m: n for n, m in ren.items()}

def value(src, key="k", g=None):
    # (the cell run as the helper would: its last expression's value)
    tree, disp = rename(src, key)
    g = {} if g is None else g
    last = tree.body.pop() if tree.body and isinstance(tree.body[-1], ast.Expr) else None
    exec(compile(tree, "<cell>", "exec"), g)
    return eval(compile(ast.Expression(last.value), "<cell>", "eval"), g) if last else None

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
print(json.dumps(out))
`;

let r;
try {
  r = JSON.parse(execFileSync("python3", ["-I", "-c", driver], { input: helper, encoding: "utf8", timeout: 60000 }));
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
console.log(fails ? `FAIL: ${fails} checks` : "ok: fallback Python helper");
process.exit(fails ? 1 : 0);
