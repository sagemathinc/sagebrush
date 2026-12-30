# compile()'s flags and optimize, the __future__ features exec, eval and compile inherit from their caller, and module
# docstrings. The .out is CPython 3.14.10's (python3 -I test/compile_flags_cases.py); test/compile-flags.test.ts runs
# Sagebrush on it.
"""not the docstring: a comment may come before one, but
   the text is cleaned: """
import ast
import warnings

warnings.simplefilter("ignore")
print(repr(__doc__))


def show(label, f):
    try:
        r = f()
        r = ast.dump(r, include_attributes=True) if isinstance(r, ast.AST) else r
    except Exception as e:
        r = f"{type(e).__name__}: {e}"
    print(label, "->", r)


def run(src, mode="exec", **kw):
    d = {}
    exec(compile(src, "x", mode, **kw), d)
    return d


print("== the caller's annotations, whatever calls exec, eval or compile for it")
S = '"def f(x: int): pass", globals()'
CALLERS = {
    "alias": f"e = exec\ne({S})", "name": f"exec({S})", "getattr": f"import builtins\ngetattr(builtins, 'exec')({S})",
    "map": "list(map(exec, ['def f(x: int): pass'], [globals()]))", "argument": f"def g(h, *a): h(*a)\ng(exec, {S})",
    "partial": f"import functools\nfunctools.partial(exec, {S})()", "sort key": f"sorted([1], key=lambda q: exec({S}))",
    "compile": 'c = compile\nexec(c("def f(x: int): pass", "y", "exec"), globals())',
    "dont_inherit": 'c = compile\nexec(c("def f(x: int): pass", "y", "exec", dont_inherit=True), globals())',
    "eval of exec": f"e = eval\ne('exec({S})')", "class": f"class C:\n e = exec\n e({S})",
    "comprehension": f"[e({S}) for e in [exec]]", "keywords": "e = exec\ne('def f(x: int): pass', globals=globals())",
}
for name, src in CALLERS.items():
    for how, d in (("flag", lambda: run(src, flags=0x1000000)), ("import", lambda: run("from __future__ import annotations\n" + src)),
                   ("none", lambda: run(src))):
        show(f"{name}, {how}", lambda: d()["f"].__annotations__)


def plain(src, d):
    # (code with no such import called from code that has it: its own caller is this function)
    e = exec
    e(src, d)


d = {"plain": plain}
exec("from __future__ import annotations\nplain('def f(x: int): pass', globals())", d)
print("a function of a plain module", d["f"].__annotations__)
d = run("from __future__ import annotations, division\ndef f(): 'd'\ng = lambda: 0\ndef h():\n  def i(): pass\n  return i")
print([hex(d[k].__code__.co_flags) for k in "fgh"], hex(d["h"]().__code__.co_flags), hex(plain.__code__.co_flags))

print("== docstrings")
for o in (-1, 0, 1, 2):
    for src in ('"doc"', '"doc"\nx = 1', '"""a\n     b\n   c"""', "'a' 'b'", "x = 1\n'no'", "f'no'", "b'no'", "", "from __future__ import annotations\n'no'",
                "'yes'\nfrom __future__ import annotations", "'a'\n'b'"):
        show(f"{o} {src!r}", lambda: run(src, optimize=o).get("__doc__", "none stored"))
    d = run("def f():\n 'fd'\n return 1\nclass C:\n 'cd'\n def g(self): 'gd'\nd = __debug__\ntry:\n assert 0\nexcept AssertionError: d = 2", optimize=o)
    print(o, d["f"].__doc__, d["C"].__doc__, d["C"].g.__doc__, d["f"](), d["d"])
show("single", lambda: run("'doc'\n", "single").get("__doc__", "none stored"))
exec(compile("'shown'\n", "x", "single", optimize=2))
show("locals", lambda: (lambda g, l: (exec("'doc'", g, l), "__doc__" in g, l))({}, {})[1:])

print("== single, with and without PyCF_DONT_IMPLY_DEDENT")
for src in ("if 1:\n pass", "if 1:\n pass\n", "if 1:\n pass\n\n", "def f():\n return 1", "x = 1", "x = 1\n", "for a in b: pass", "if 1: pass\n",
            "class C:\n def f(self):\n  pass\n", "if 1:\n pass\n#c", "@d\ndef f(): pass\n"):
    for flags in (0, 0x200, 0x600):
        show(f"{src!r} {flags:#x}", lambda: type(compile(src, "x", "single", flags)).__name__)
show("exec takes no notice", lambda: type(compile("if 1:\n pass", "x", "exec", 0x200)).__name__)

print("== barry_as_FLUFL")
for src in ("1 != 2", "1 <> 2", "a = 1 <> 1", "(1 <> 2) == True"):
    show(f"{src!r}", lambda: type(compile(src, "x", "exec", 0x400000)).__name__)
    show(f"{src!r}, imported", lambda: type(compile("from __future__ import barry_as_FLUFL\n" + src, "x", "exec")).__name__)
print(eval(compile("1 <> 2", "x", "eval", 0x400000)), eval(compile("1 <> 1", "x", "eval", 0x400000)))
print(run("from __future__ import barry_as_FLUFL\na = eval('1 <> 2')\nexec('b = 2 <> 2')\nc = eval(compile('3 <> 2', 'x', 'eval'))")["a"])
show("tree", lambda: compile("1 <> 2", "x", "eval", 0x400400))
show("inherited error", lambda: run("from __future__ import barry_as_FLUFL, annotations\neval('1 != 2')"))

print("== trees")
FORMATS = ['"%s" % (a,)', '"%s" % a', '"%d" % (a,)', '"x%%y" % ()', '"%s%r%a" % (a, b, c)', '"%5s|%-5r|%.3s|%5.2a" % (a, b, c, d)', '"%s" % (a, b)', '"%s %s" % (a,)',
           '"%s" % (*a,)', '"%(x)s" % (a,)', '"%+s %05s % s %#s" % (a, b, c, d)', '"%" % (a,)', '"%*s" % (a, b)', '"" % ()', '"%s" % ()', 'b"%s" % (a,)', '"%s" % (__debug__,)',
           '"%s" % ("%s" % (a,),)', '"%99s" % (a,)', '"%123s" % (a,)', '"%.123s" % (a,)', '"%.s" % (a,)', '"%-s" % (a,)', '"%ls" % (a,)', '"%s{x}" % (a,)', '"é%s" % (a,)', '"%0s" % (a,)']
for src in FORMATS:
    show(repr(src), lambda: compile(src, "x", "eval", 0x8400))
SOURCES = ['"m"', '"m"\n"n"\n"o"', '"a" "b"', 'def f(): """d\n  e"""', 'def f():\n "a"\n "b"\n return 1', 'def f():\n "abc" % ()', 'async def f():\n "d"\n async for x in __debug__: pass',
           'class C(__debug__, metaclass=__debug__):\n "c"\n def g(self): "g"', "assert __debug__, __debug__", "x = not __debug__", "x = -1; y = 1 + 2j", "__debug__ = 1", "x.__debug__",
           'f"{__debug__}{x:{__debug__}}"', "[__debug__ for x in y if __debug__]", "def f[T: __debug__ = __debug__](a=__debug__) -> __debug__:\n x: __debug__ = __debug__",
           "from __future__ import annotations\ndef f(a: __debug__, *b: __debug__) -> __debug__:\n x: __debug__ = __debug__", "print(*a, **{__debug__: 1})",
           "match x:\n case -1 | 1 + 2j | -1.5 - 2j: pass\n case {-1: y, 1 - 2j: z}: pass\n case [-1, C(-2, a=-3)] as q if __debug__: \"%s\" % (a,)"]
for src in SOURCES:
    for optimize, flags in ((0, 0x8400), (1, 0x400), (1, 0x8400), (2, 0x400), (2, 0x8400)):
        show(f"{src!r} {optimize} {flags:#x}", lambda: compile(src, "x", "exec", flags, optimize=optimize))
    show(f"{src!r} from a tree", lambda: compile(ast.parse(src), "x", "exec", 0x8400, optimize=2))
show("single", lambda: compile('"a"\n', "x", "single", 0x8400, optimize=2))
show("func_type", lambda: compile("(__debug__) -> __debug__", "x", "func_type", 0x8400, optimize=2))
show("ast.parse optimize=1", lambda: ast.parse("'d'\nassert __debug__", optimize=1))
show("ast.parse optimize=2", lambda: ast.parse("'d'", optimize=2))
show("ast.parse optimize=0", lambda: ast.parse("__debug__", optimize=0))
tree = ast.parse("def f(): 'x'\n__debug__")
new = ast.parse(tree, optimize=2)
print(new is tree, new.body[0] is tree.body[0], ast.dump(tree) == ast.dump(ast.parse("def f(): 'x'\n__debug__")), ast.PyCF_OPTIMIZED_AST)

# -- called by C code (Python files here), and where what they run is written
import bisect
import collections
import functools
import heapq
import itertools
import operator

xx = 42
v = 100
show("call", lambda: operator.call(eval, "xx"))
show("starmap", lambda: next(itertools.starmap(eval, [("xx",)])))
show("methodcaller", lambda: operator.methodcaller("__call__", "xx")(eval))
show("deque", lambda: collections.deque(map(eval, ["xx", "xx+1"])))
show("bisect", lambda: bisect.bisect_left(["1", "xx", "50"], 42, key=eval))
show("partial", lambda: functools.partial(eval, "xx")())
show("reduce", lambda: functools.reduce(lambda a, b: a + eval(b), ["xx"], 1))
show("lru", lambda: functools.lru_cache(eval)("xx"))
show("groupby", lambda: [k for k, _ in itertools.groupby(["xx", "42"], key=eval)])
show("takewhile", lambda: list(itertools.takewhile(eval, ["xx", "0"])))
show("sorted", lambda: sorted(["xx", "7"], key=eval))
show("nlargest", lambda: heapq.nlargest(1, ["7", "9"], key=eval))
show("defaultdict", lambda: collections.defaultdict(functools.partial(eval, "xx"))[1])
show("singledispatch", lambda: functools.singledispatch(eval)("xx"))
import csv, io, statistics
show("reduce over map", lambda: functools.reduce(lambda a, b: a + b, map(eval, ["xx", "v"])))
show("csv.reader", lambda: list(csv.reader(map(eval, ["str(xx)", "str(v)"]))))
out = io.StringIO()
show("csv.writer", lambda: (csv.writer(out).writerow(map(eval, ["xx", "v"])), csv.writer(out).writerows(map(eval, ["[v]"]))))
show("writelines", lambda: (out.writelines(map(eval, ["str(xx)", "str(v)"])), out.getvalue()))
show("mean", lambda: statistics.mean(map(eval, ["xx"])))
show("Counter", lambda: collections.Counter(map(eval, ["xx"])))
print(list(map(eval, ["v", "xx"])), [e("xx") for e in [eval]])
d = {'__doc__': 'old'}; exec(compile("'new'", 'x', 'eval'), d); print(d['__doc__'])
d = {'__doc__': 'old'}; exec("'new'", d); print(d['__doc__'])
d = {'x': 1}; exec("def f():\n e=exec; e('x=2')\nf()", d); print(d['x'])
g, l = {'v': 1}, {'v': 2}; exec("def f():\n e=eval; return e('v')", g, l); print(l['f']())
g, l = {'v': 1}, {'v': 2}; exec("e=eval; w = e('v'); e2=exec; e2('q=5')", g, l); print(l['w'], l.get('q'), g.get('q'))
g, l = {'v': 1}, {'v': 2}; exec("def f():\n return list(map(eval,['v']))\nr=f()", g, l); print(l['r'])
g, l = {}, {}; exec("'doc'\nglobal __doc__", g, l); print(g.get('__doc__'), l.get('__doc__'))
def f(): e = exec; e("zz = 3; print(zz)"); return "zz" in globals()
print(f())
def f(): e = exec; e("def h(): return xx\nprint(h())")
f()
f = lambda: (lambda e: e("xx"))(eval); print(f())
e = exec; e("top = 9"); print(top)
s = '"a"\n("b")'; print(ast.get_source_segment(s, ast.parse(s, optimize=2).body[0].value))
print(ast.dump(ast.parse('from __future__ import annotations; x: __debug__', mode='single', optimize=1).body[-1].annotation))
print(ast.dump(ast.parse('from .__future__ import annotations\nx: __debug__', optimize=1).body[-1].annotation))
print(hex(compile('from __future__ import annotations', 'x', 'exec').co_flags), compile("1", "x", "eval").co_flags)
show("rel", lambda: compile("from .__future__ import barry_as_FLUFL\n1 != 2", 'x', 'exec') and 1)
show("late", lambda: compile("pass\nfrom __future__ import barry_as_FLUFL\n1 <> 2", 'x', 'exec'))
show("ann", lambda: compile("x: await f()", 'x', 'exec', 0x2000))
for text in ("from __future__ import annotations", "pass\nfrom __future__ import annotations", "'d'\n'e'\nfrom __future__ import annotations",
             "def f():\n from __future__ import division", "from __future__ import nope", "from __future__ import braces", "from __future__ import *",
             "from .__future__ import nope", "'d'\nfrom __future__ import annotations as z, division\nx = 1", "def f(a: (await g())): pass"):
    show(repr(text), lambda: hex(compile(text, "x", "exec").co_flags))

# -- class bodies, comprehensions and enclosing functions
src = """
from operator import call
x = 5
class C:
    v = list(map(eval, ["1", "[2, 3]", "x"]))
    w = sorted(["3", "1"], key=eval)
    D = dict(zip("ab", map(eval, ["1", "2"])))
def deco(c): return c
def g():
    @deco
    class K(object):
        "doc"
        w = sorted(["3", "x"], key=eval)
        f = [k for k in map(eval, ["x+1"])]
    return K
print(C.v, C.w, C.D, g().w, g().f)
print([call(fn, s) for fn, s in [(exec, "x=2"), (eval, "x")]], x)
print({call(eval, s) for s in ["x"]}, {s: call(eval, s) for s in ["x"]}, x)
print(list(call(fn, s) for fn, s in [(exec, "x=2"), (eval, "x")]), x)
def outer(x):
    def inner():
        e = eval
        return e("x")
    return inner()
print(outer(9))
def deep(n):
    return [list(map(eval, ["x"])) for i in range(n)]
print(deep(2))
def h():
    e = exec
    e("x = 7; print(x)")
    return x
print(h(), x)
"""
exec(src, {"__name__": "m"})
exec("from operator import call\nprint([call(eval, s) for s in ['x', 'x+1']], call(eval, 'x'))", {"x": 5}, {"x": 11})
exec(compile("def f(y):\n e=eval\n return e('x')\nif 1 <> 2: print(f(9))", "x", "exec", 0x400000), {"x": 5})
print(eval("(lambda e:\n e('xx'))(eval)"))
