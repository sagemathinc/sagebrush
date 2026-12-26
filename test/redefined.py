# A function `f` defined again and again on lines another `f` was defined on, called directly and from a compiled caller:
# each call must run the newest one. `redefined.py off|marked|unmarked` (test/njit.test.ts) prints each case's
# answers, divided by the 5000 elements, and whether compiled code ran.
import functools, importlib, os, sys, tempfile, _njit, numpy as np
mode = sys.argv[1]
mark = _njit.dispatcher if mode != "unmarked" else lambda f: f
if mode == "unmarked": _njit.auto(True)
def njit(f):
    # (each marked function is called through one place, compiled or not)
    d = mark(f); made.append(d); return d
def second(f):
    def g(*args): return f(*args) + 10000
    return g
def wrapped(f):
    @functools.wraps(f)
    def f_(a):
        s = 0
        for x in a: s += 7
        return s
    return f_
made, a = [], np.ones(5000)
D = """def f(a):
%(i)s    s = 0
%(i)s    for x in a: s += %(n)d
%(i)s    return s
"""
def body(n, i=""): return "@njit\n" + i + D % {"n": n, "i": i}
def cell(src, ns=None):
    if mode == "unmarked": src = src.replace("@njit\n", "#\n")  # (a decorated function is not compiled without a mark)
    # (first another f, defined at the top on that very line and compiled)
    if "def f(a)" in src and ns is None:
        line = src[:src.index("def f(a)")].count("\n")
        cell("\n" * (line - 1) + "@njit\n" + (D % {"i": "", "n": 100 + line}) + "f(a)\n" if line else "\n" + "", globals())
    exec(compile(src, "<cell>", "exec"), globals() if ns is None else ns)
CALL = "@njit\ndef g(a):\n    for i in range(1): y = f(a)\n    return y\n"
def compiled():
    n = 0
    for d in made:
        try: n += _njit.stats(d)[0]
        except TypeError: pass  # (not marked, and not tried)
    return n
def show(name):
    if mode == "unmarked": made.append(f)
    was = compiled()
    r = [f(a), f(a), f(a)]
    now = compiled()
    if "g" in globals(): r += [g(a), g(a), g(a)]
    print(name, *sorted({float(x) / 5000 for x in r}), now > was, sep="|")
_njit.enable(mode != "off")
cell("#\n" + body(1)); show("first")
cell(CALL); show("caller")
cell("if len(a):\n    " + body(2, "    ")); show("if")
cell("if not len(a): pass\nelse:\n    " + body(3, "    ")); show("else")
cell("\n" + body(4)); show("again, edited")
cell("\n" + body(5)); show("again, edited twice")
cell("try:\n    " + body(6, "    ") + "finally: pass\n"); show("try")
cell("try: 1/0\nexcept ZeroDivisionError:\n    " + body(7, "    ")); show("except")
cell("try: pass\nfinally:\n    " + body(8, "    ")); show("finally")
cell("for k in range(3):\n    " + body(9, "    ")); show("for")
cell("while True:\n    " + body(10, "    ") + "    break\n"); show("while")
cell("with np.errstate():\n    " + body(11, "    ")); show("with")
cell("match 1:\n    case 1:\n        " + body(12, "        ")); show("match")
cell("\n" + body(1)); show("before a function")
cell("def make():\n    " + body(13, "    ") + "    return f\nf = make()\n"); show("in a function")
cell("\n" + body(1)); show("before global")
cell("def make():\n    global f\n    " + body(14, "    ") + "make()\n"); show("global in a function")
cell("\n" + body(1)); show("before a class")
cell("class C:\n    " + body(15, "    ") + "f = C.f\n"); show("in a class")
cell("#\n" + body(16)); show("before decorators")
cell("@second\n" + body(17)); show("a second decorator outside")
cell("#\n" + body(16)); show("before the inner decorator")
cell("@njit\n@second\n" + D % {"i": "", "n": 18}); show("a second decorator inside")
cell("#\n" + body(16)); show("before wraps")
cell("@njit\n@wrapped\n" + D % {"i": "", "n": 19}); show("functools.wraps")
cell("k = 1; m = 2\n" + body(20)); cell("f.__name__")
cell("@njit\ndef h(a):\n    s = 0\n    for x in a: s += 21\n    return s\np = getattr(h, 'py_func', h); p.__name__ = p.__qualname__ = 'f'\nf = njit(p)\n"); show("renamed")
cell("exec('''" + body(22) + "''')"); show("exec in a cell")
cell("ns = dict(globals()); exec('''" + body(23) + "''', ns); f = ns['f']"); show("exec with its own globals")
c = compile(body(24), "<c>", "exec"); exec(c); exec(c); show("one code object, twice")
cell("\n".join(body(25 + i) for i in range(3))); show("three in one cell")
# (an exec with its own locals: the functions it defines read the globals, whatever the locals hold)
MARK = "@njit\n" if mode != "unmarked" else "#\n"
def ran(name, h, *more):
    # (as `show`, for a function of another name)
    if mode == "unmarked": made.append(h)
    b, was = np.ones(5000), compiled()
    r = {float(h(b)) / 5000 for k in range(3)}
    print(name, *more, *sorted(r), b[0], compiled() > was, sep="|")
n, own = 28, {"n": 5}
exec(MARK + "def k(a):\n    s = 0\n    for x in a: s += n\n    return s\n", globals(), own); ran("exec with its own locals", own["k"])
# (globals of a dict subclass: its own __getitem__ gives the names, and nothing is compiled)
class G(dict):
    def __getitem__(self, key): return 7 if key == "n" else super().__getitem__(key)
    def __missing__(self, key): return 9
for name in ("n", "nowhere"):
    ns = G(njit=njit, n=2)
    exec(MARK + "def k(a):\n    s = 0\n    for x in a: s += %s\n    return s\n" % name, ns); ran("globals of a dict subclass", ns["k"], name)
def inside():
    n = 7
    ns = dict(locals())
    exec(MARK + "def k(a):\n    s = 0\n    for x in a: s += n\n    return s\n", globals(), ns)
    return ns["k"]
ran("exec with a function's locals", inside())
cell("\n" + body(29)); own = {"f": f}
cell("if len(a):\n    " + body(30, "    "))
exec("if True:\n    " + MARK + "    def k(a):\n        for i in range(1): y = f(a)\n        return y\n", globals(), own); ran("a caller with an earlier one in its locals", own["k"])
@njit
def touch(a):
    a[0] += 1
    return True
for level in (0, 1, 2):
    cell("\n" + body(100))
    exec(compile("\n" + MARK + "def f(a):\n    assert touch(a)\n    s = 0\n    for x in a: s += 31\n    return s\n", "<cell>", "exec", optimize=level))
    ran("compile's optimize", f, level)
def two(n): cell("if len(a):\n    " + body(n, "    ")); return f
x, y = two(30), two(31); f = x; show("both alive, the first"); f = y; show("both alive, the second")
with tempfile.TemporaryDirectory() as d:
    # (a module edited and loaded again: in one namespace, on one line)
    sys.path.insert(0, d); sys.dont_write_bytecode = True
    for n in (32, 3333, 44444):
        with open(os.path.join(d, "redefined_mod.py"), "w") as out: out.write("if True:\n    " + D % {"i": "    ", "n": n})
        import redefined_mod
        importlib.reload(redefined_mod)
        f = mark(redefined_mod.f); made.append(f); show("a module loaded again")
