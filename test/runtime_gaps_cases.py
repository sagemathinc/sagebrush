# type.__bases__ assignment, eval and exec with globals and locals by name, NameError(name=) and
# AttributeError(name=, obj=), a lookup miss's NameError.name, sys._clear_type_descriptors on an explicit __dict__:
# as CPython 3.14.10 prints them (test/runtime-gaps.test.ts; the .out is CPython's, python3 -I).
import sys

# ---- type.__bases__ assignment (NamedTuple's metaclass sets it), as CPython's type_set_bases
class A: pass
class B: pass
class C(A): pass
class D(C): pass
for v in [[A], (), (3,), (D,), (int,)]:
    try:
        C.__bases__ = v
    except TypeError as e:
        print(repr(v), "->", e)
try:
    del C.__bases__
except TypeError as e:
    print("del ->", e)
try:
    int.__bases__ = (object,)
except TypeError as e:
    print("int ->", e)
class S:
    __slots__ = ("a",)
try:
    C.__bases__ = (S,)
except TypeError as e:
    print("S ->", e)
C.__bases__ = (B,)
print(C.__mro__, D.__mro__, A.__subclasses__(), B.__subclasses__(), isinstance(D(), B), isinstance(D(), A))
class X(A, B): pass
try:
    X.__bases__ = (B, B)
except TypeError as e:
    print("dup ->", e)

# ---- eval and exec with globals and locals by name, as CPython 3.13's
G = 10
def evals():
    a = 5
    log = []
    def t(x, v):
        log.append(x)
        return v
    r = (eval("a + 1"), eval("a", locals={"a": 2}), eval("G + 1", locals={}), eval("G", globals={"G": 3}),
         eval("q", locals=t("L", {"q": 7}), globals=t("G", {})), eval("G"))
    exec("z = 4", globals={}, locals=(d := {}))
    return r, log, d
print(evals(), eval("G", locals={}), eval("G * 2", globals={"G": 4}, locals={}))
for code in ['eval("1", {}, globals={})', 'eval("1", {}, {}, locals={})', 'exec("x=1", closure=None)', 'eval("1", source=1)',
             'exec("x=1", {}, globals={})', 'exec("x=1", closure=(1,))', 'exec("x=1", {}, {}, locals={})',
             'exec("x=1", {}, {}, foo=1)', 'exec("x=1", {}, {}, {})', 'eval("1", {}, {}, {})']:
    try:
        print(code, "->", eval(code))
    except TypeError as e:
        print(code, "->", e)

# ---- NameError(name=) and AttributeError(name=, obj=), as CPython 3.10's; a lookup miss's NameError has its name
e = NameError("m", name="n"); print(e.name, e.args, NameError("m").name, repr(e))
a = AttributeError("m", name="x", obj=3); print(a.name, a.obj, a.args, AttributeError().name)
for cls, kw in [(NameError, "nme"), (NameError, "zzz"), (NameError, "obj"), (NameError, "name_"), (AttributeError, "nam"), (AttributeError, "ob"), (AttributeError, "Name")]:
    try:
        cls("m", **{kw: 1})
    except TypeError as e:
        print(e)
try:
    undefined_thing
except NameError as e:
    print(e.name, e)
def f():
    try:
        return later
    except NameError as e:
        return e.name, type(e).__name__
print(f())
try:
    (3).nope
except AttributeError as e:
    print(e.name, e.obj)
class Sub(NameError):
    def __init__(self, *a, **k):
        super().__init__(*a, **k)
        self.extra = 1
s = Sub("x", name="q"); print(s.name, s.extra, s.args)
e2 = NameError("m"); e2.name = "set"; print(e2.name)
import pickle, copy
print(pickle.loads(pickle.dumps(NameError("m", name="n"))).args, copy.copy(AttributeError("m", name="x")).name)

# ---- sys._clear_type_descriptors on a class with an explicit __dict__ in its namespace
Ex = type("Ex", (), {"__dict__": property(lambda self: {"own": 1}), "v": 2})
sys._clear_type_descriptors(Ex)
print("__dict__" in vars(Ex), Ex.v)

# ---- a __bases__ assignment whose new MRO is valid for the class but not for a class below it: refused, everything
# as it was
class MA: pass
class MB: pass
class MX(MA): pass
class MY(MB, MX): pass
try:
    MX.__bases__ = (MB, MA)
except TypeError as e:
    print("TypeError", str(e).split(" for bases")[0])
print(MX.__bases__, MX.__mro__, MY.__mro__, MA.__subclasses__(), MB.__subclasses__(), issubclass(MX, MB))

# ---- del of a name not bound, and exec's lookups: NameError.name
def show(code, g=None, l=None):
    try:
        if g is None:
            exec(code)
        else:
            exec(code, g, l)
    except NameError as e:
        print(repr(code), type(e).__name__, repr(e.name), e)
show("del never_bound_1")
show("del never_bound_2", {}, {})
show("del never_bound_3", {"never_bound_3": 1}, {})
show("print(never_bound_4)", {}, {})
show("class K:\n    del never_bound_5")
show("class K:\n    v = never_bound_6", {}, {})
show("def f():\n    global never_bound_7\n    del never_bound_7\nf()", {}, {})
try:
    del never_bound_8
except NameError as e:
    print("module del", repr(e.name))
class C:
    try:
        del never_bound_9
    except NameError as e:
        print("class del", repr(e.name))
def g():
    global never_bound_10
    try:
        del never_bound_10
    except NameError as e:
        print("global del", repr(e.name))
g()

# ---- the keyword hint at CPython's cutoff (Python/suggestions.c)
for cls, kw in [(NameError, "nm"), (NameError, "nam"), (NameError, "naem"), (NameError, "NAME"), (AttributeError, "ob"), (AttributeError, "o"), (AttributeError, "objct"), (AttributeError, "nme")]:
    try:
        cls("m", **{kw: 1})
    except TypeError as e:
        print(e)
