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
# (an instance of a cleared class: "__dict__" is then an ordinary attribute name, stored, read and deleted as any
# other, with no check that it is a dict)
class Cd:
    __slots__ = ("s", "__dict__", "__weakref__")
sys._clear_type_descriptors(Cd)
cd = Cd(); cd.own = 1
cd.__dict__ = {"q": 1}; print(vars(cd), hasattr(cd, "q"), cd.own)
cd.__dict__ = 5; print(cd.__dict__)
del cd.__dict__; print(hasattr(cd, "__dict__"), cd.own)
try:
    del cd.__dict__
except AttributeError:
    print("AttributeError")
# (still not an attribute through super(), which reaches no descriptor of its own; and a class's descriptor saved
# before its class was cleared reads and replaces the instance's attributes, "__dict__" among them)
class Sd:
    pass
sd = Sd(); sd.tag = 7
saved_sd = vars(Sd)["__dict__"]
vars(sd)["__dict__"] = 42
sys._clear_type_descriptors(Sd)
try:
    super(Sd, sd).__dict__
except AttributeError:
    print("AttributeError")
print(sd.__dict__, saved_sd.__get__(sd, Sd))
print(saved_sd.__set__(sd, {"new": 3}), hasattr(sd, "tag"), getattr(sd, "new", None), hasattr(sd, "__dict__"))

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

# ---- review round 1: eval and exec's argument order, None namespaces, closure=None (in a class body and a function)
cases = ['eval(foo=1)', 'exec(foo=1)', 'exec("pass", {}, foo=1, globals={})', 'exec(1, {}, {}, {}, closure=None)', 'eval("1", {}, {}, {}, foo=1)', 'exec(compile("pass", "", "exec"), closure=())', 'exec("pass", globals=[], closure=())', 'exec("pass", {}, [], closure=())', 'exec("pass", closure=5)', 'eval("1", globals=None, foo=1)', 'exec("x=1", {}, {}, {})', 'eval("1", {}, {}, {})', 'exec("pass", [], [])']
for c in cases:
    try:
        eval(c); print(c, '-> ok')
    except Exception as e:
        print(c, '->', type(e).__name__, e)
def f():
    a = 7
    return eval('a', globals=None), eval('a', locals=None), eval('a', None, None), eval('a', None)
print(f())
class C:
    x = 4
    exec('y=x+1', closure=None)
print(C.y)
def g():
    exec('result=5', closure=None)
    return 'result' in globals()
print(g())
def h():
    loc = {}
    exec('z = 3', globals(), loc, closure=None)
    return loc
print(h())

# ---- class-body exec and locals(): the class's own namespace
class LC:
    x = 4
    exec("y=x+1")
    exec("w=x*2", closure=None)
    locals()["v"] = 9
    ll = locals()
    zz = 1
    print(sorted(k for k in ll if not k.startswith("__")))
print(LC.y, LC.w, LC.v)

# ---- __bases__: CPython's layout rules (deallocator, added slots), the tuple kept, a metaclass's mro()
def t(label, f):
    try:
        f(); print(label, "ok")
    except Exception as e:
        print(label, type(e).__name__, e)
class A: pass
class B: pass
t("plain A<-B", lambda: setattr(A, "__bases__", (B,)))
class AL(list): pass
class CL(AL): pass
t("CL<-list", lambda: setattr(CL, "__bases__", (list,)))
t("CL<-(AL,dict)", lambda: setattr(CL, "__bases__", (AL, dict)))
class S0:
    __slots__ = ()
class D0: pass
class CS(S0): pass
t("CS<-D0", lambda: setattr(CS, "__bases__", (D0,)))
class SA:
    __slots__ = ("x",)
class SB:
    __slots__ = ("x",)
class CA(SA): pass
c = CA(); c.x = 7
t("CA<-SB", lambda: setattr(CA, "__bases__", (SB,)))
print(c.x, isinstance(c, SB))
class P1: pass
class P2: pass
class Q(P1): pass
class T(tuple): pass
tt = T((P2,))
t("tuple subclass", lambda: setattr(Q, "__bases__", tt))
print(Q.__bases__ is tt, Q.__bases__ is Q.__bases__)
e = (P1,); Q.__bases__ = e; print(Q.__bases__ is e)
class MM(type):
    def mro(cls):
        if any(b.__name__ == "R2" for b in cls.__bases__):
            raise RuntimeError("reject new base")
        return super().mro()
class R1: pass
class R2: pass
class RC(R1, metaclass=MM): pass
t("meta reject", lambda: setattr(RC, "__bases__", (R2,)))
print(RC.__bases__, RC.__mro__)
class X1: pass
class X2(X1): pass
class X3(X2): pass
t("X2<-object", lambda: setattr(X2, "__bases__", (object,)))
print(X3.__mro__)
class I1(int): pass
class I2(int): pass
class IC(I1): pass
t("IC<-I2", lambda: setattr(IC, "__bases__", (I2,)))
t("IC<-int", lambda: setattr(IC, "__bases__", (int,)))

# ---- exception members set in their slots, reset on __init__; a slot wrapper's errors; the hint over UTF-8
def t(label, f):
    try:
        print(label, f())
    except Exception as e:
        print(label, type(e).__name__, e)
class NS(NameError):
    def __setattr__(self, k, v):
        raise RuntimeError("no setattr")
t("setattr bypass", lambda: NS("m", name="x").name)
class E(AttributeError):
    name = "class-name"
    obj = "class-obj"
t("shadow", lambda: (lambda e: (e.name, e.obj))(E("m", name="keyword-name", obj=5)))
def reinit():
    e = AttributeError("old", name="original", obj=3); e.__init__("new"); return (e.args, e.name, e.obj)
t("reinit", reinit)
def badinit():
    e = NameError("old", name="x")
    try:
        e.__init__("new", nme=1)
    except TypeError as er:
        print(" ", er)
    return (e.args, e.name)
t("bad reinit", badinit)
t("wrong receiver", lambda: NameError.__init__(ValueError(), "msg", name="x"))
t("self by name", lambda: NameError.__init__(self=NameError(), name="x"))
t("no args", lambda: NameError.__init__())
t("wrong receiver pos", lambda: AttributeError.__init__(KeyError(), "m"))
t("unicode kw", lambda: AttributeError(**{"oḃj": 3}))
t("kw ok", lambda: (lambda e: (e.args, e.name, e.obj))(AttributeError("m", obj=1)))
t("nm", lambda: NameError("m", nm=1))
t("nam", lambda: NameError("m", nam=1))

# ---- round 3: __bases__ assignment as CPython's type_set_bases (mro_hierarchy, mro_check, reentrance, rollback),
# compatible_for_assignment by CPython's layouts (__bases__ and __class__), eval and exec in CPython's order, a class
# body's namespace (one dict, copied into the class)
def show(label, f):
    try:
        print(label, repr(f()))
    except Exception as e:
        print(label, type(e).__name__, str(e)[:120])
# 1
class P: pass
class Q: pass
class A(P): pass
class M(type):
    def mro(cls):
        if len(cls.__bases__) == 2: return [cls, P, object]
        return type.mro(cls)
class B(A, metaclass=M): pass
B.__bases__ = (A, Q)
def f1(): A.__bases__ = (B,)
show(1, f1); print(1, [k.__name__ for k in A.__bases__], [k.__name__ for k in B.__bases__]); A.x = 3; print(1, A.x)
# 2
class A2: x = 1
class B2: x = 2
class C2(A2): pass
c = C2()
def read(o): return o.x
seen = []
armed = []
class M2(type):
    def mro(cls):
        if armed:
            seen.append(read(c))
            raise RuntimeError("no")
        return type.mro(cls)
class D2(C2, metaclass=M2): pass
armed.append(1)
def f2(): C2.__bases__ = (B2,)
show(2, f2); print(2, seen, (read(c), getattr(c, "x")), [k.__name__ for k in C2.__bases__])
# 3
class A3: x = "A"
class B3: x = "B"
class M3(type):
    def mro(cls): return super().mro()
class C3(A3, metaclass=M3): pass
class D3(C3): pass
C3.__bases__ = (B3,)
print(3, D3().x, [k.__name__ for k in C3.__mro__], [k.__name__ for k in D3.__mro__])
class C3b(A3, metaclass=M3):
    mro = None
C3b.__bases__ = (B3,)
print(3, C3b.__mro__[1].__name__)
# 4
class A4: pass
class B4: pass
mode = []
class M4(type):
    def mro(cls):
        if mode == ["empty"]: return []
        if mode == ["list"]: return [cls, B4, list, object]
        return type.mro(cls)
class C4(A4, metaclass=M4): pass
for m in ("empty", "list"):
    mode[:] = [m]
    def f4(): C4.__bases__ = (B4,)
    show(4, f4); print(4, C4.__bases__[0].__name__, [k.__name__ for k in C4.__mro__])
mode[:] = []
# 5
class A5: pass
class B5: pass
class D5: pass
hits = []
class M5(type):
    def mro(cls):
        if B5 in cls.__bases__ and not hits:
            hits.append(1)
            cls.__bases__ = (D5,)
        return type.mro(cls)
class C5(A5, metaclass=M5): pass
C5.__bases__ = (B5,)
print(5, [k.__name__ for k in C5.__bases__], [k.__name__ for k in C5.__mro__], C5 in B5.__subclasses__(), C5 in D5.__subclasses__(), C5 in A5.__subclasses__())
# 8
class A8: __slots__ = ("x", "__dict__")
class B8: __slots__ = ("y", "__dict__")
a = A8(); a.x = 7
def f8(): a.__class__ = B8
show(8, f8); print(8, type(a).__name__, a.x)
# 9
def rebase(A, B, setup=None):
    class C(A): pass
    if setup:
        o = C(); setup(o)
    try:
        C.__bases__ = (B,); return ("ok", setup and (o.x, getattr(o, "y", None)))
    except TypeError as e: return str(e)
class A9: __slots__ = ("x", "y")
class B9: __slots__ = ("y", "x")
def st(o): o.x = 7; o.y = 8
print(9, rebase(A9, B9, st))
class S(str): pass
class A9b: __slots__ = S("xy")
class B9b: __slots__ = ("xy",)
print(9, rebase(A9b, B9b))
class A9c: __slots__ = ("x",)
class B9c: __slots__ = ("x",)
A9c.__slots__ = ["metadata"]
print(9, rebase(A9c, B9c))
# 10
class A10: __slots__ = ("__x",)
class B10: __slots__ = ("__x",)
print(10, rebase(A10, B10))
class A10b: __slots__ = iter(["x"])
class B10b: __slots__ = iter(["y"])
print(10, rebase(A10b, B10b))
class A10c: __slots__ = ("x", "y")
class B10c: __slots__ = ("x",)
A10c.__slots__ = ("x",)
print(10, rebase(A10c, B10c))
# 11
class A11: __slots__ = ("__weakref__",)
class B11: __slots__ = ()
print(11, rebase(A11, B11))
class A11b: __slots__ = ("__dict__",)
class B11b: pass
print(11, rebase(A11b, B11b))
class A11c(ValueError): pass
print(11, rebase(A11c, ValueError))
class A11d(type): pass
print(11, rebase(A11d, type))
print(11, rebase(object, B11b), rebase(B11b, object))
class X: pass
class Y: pass
x = X(); x.v = 1
x.__class__ = Y; print("cls", type(x).__name__, x.v)
show("cls", lambda: setattr(x, "__class__", 5))
show("cls", lambda: setattr(x, "__class__", int))
show("cls", lambda: setattr(5, "__class__", Y))
def f12():
    a = 7
    return eval('a', **{'globals': None})
show(12, f12)
def outer12():
    x = 7
    def inner(): return (x, eval('x', globals=None))
    return inner()
show(12, outer12)
show(13, lambda: eval('1', globals=[], locals=7))
show(13, lambda: eval(1, globals=[]))
show(13, lambda: eval(compile('pass', '', 'exec'), globals=[]))
show(13, lambda: eval('1', globals=5))
show(13, lambda: eval('1', globals={}, locals=[]))
d = {}
show(13, lambda: eval(1, globals=d)); print(13, list(d))
d2 = {}
show(13, lambda: exec(1, d2)); print(13, list(d2))
show(13, lambda: exec('1', [], 5))
show(13, lambda: exec('1', None, 5))
show("t1", lambda: exec("1", None, 5, closure=(1,)))
show("t1", lambda: exec("1", {}, None, closure=(1,)))
show("t1", lambda: exec(compile("1", "", "exec"), {}, None, closure=(1,)))
show(14, lambda: eval(a=1, b=2, c=3, d=4))
show(14, lambda: exec(a=1, b=2, c=3, d=4, e=5))
show(14, lambda: eval(a=1))
show(14, lambda: exec(a=1, b=2))
show(14, lambda: eval('1', a=1))
show(14, lambda: eval('1', globals={}, a=1))
show(15, lambda: NameError(**{'z' * 160000: 1}))
show(15, lambda: NameError(**{'nam': 1}))
show(15, lambda: AttributeError(**{'o' + 'b' * 50: 1}))
show(15, lambda: AttributeError(**{'objj': 1}))
class C:
    x = 1
    ns = locals()
def rd(o): return o.x
c = C()
a = rd(c)
C.ns["x"] = 2
print(6, (a, rd(c), getattr(c, "x")), C.ns["x"], sorted(k for k in C.ns if not k.startswith("__")))
seen = []
class M(type):
    def __new__(m, name, bases, ns):
        seen.append(ns)
        return super().__new__(m, name, bases, ns)
class D(metaclass=M):
    d = locals()
    same = d is locals() is vars() is eval("locals()")
print(7, D.same, seen[0] is D.d)
class E:
    y = 1
    locals()["z"] = 5
print(7, E.z, "z" in vars(E))
def f():
    v = 3
    def g(): return v, locals()
    return g()
print("loc", f())
# the cases of the round's TESTS review
class LA(list): __slots__ = ()
class LC(LA): pass
LC.__bases__ = (list,); print("t2", [k.__name__ for k in LC.__mro__])
class SP: __slots__ = ('x',)
class SQ: __slots__ = ('y',)
class SR(SP): pass
show("t2", lambda: setattr(SR, "__bases__", (SQ,)))
class SA: __slots__ = ('a',)
class SB(SA): __slots__ = ('b',)
o = SB(); o.a = 1; o.b = 2; print("t2", o.a, o.b)
class MB(type):
    bad = False
    def mro(cls): return [cls, 1, object] if MB.bad else type.mro(cls)
class B0: pass
class K3: pass
class K2(B0, metaclass=MB): pass
MB.bad = True
show("t2", lambda: setattr(K2, "__bases__", (K3,)))
print("t2", [k.__name__ for k in K2.__mro__], [k.__name__ for k in K2.__bases__])
MB.bad = False
show("t2", lambda: NameError(nAm=1))
show("t2", lambda: exec(compile("1", "s", "exec"), None, [], closure=(1,)))
# a module's class: ModuleType and its subclasses may trade classes, by compatible_for_assignment
import types as _types
class PM(_types.ModuleType):
    @property
    def q(self): return 5
mm = _types.ModuleType("mm")
mm.__class__ = PM; print("mod", type(mm).__name__, mm.q)
class XM: pass
show("mod", lambda: setattr(mm, "__class__", XM))
class PM2(_types.ModuleType): __slots__ = ("z",)
show("mod", lambda: setattr(mm, "__class__", PM2))
mm.__class__ = _types.ModuleType; print("mod", type(mm).__name__)
# the final round's: a class body's locals() is a plain dict once the class is made (any key), and __bases__
# assignment takes CPython's best base by layout (an exception's OSError), which __base__ then is
class CS:
    saved = locals()
CS.saved[42] = "answer"; CS.saved[(1, 2)] = 3
print("f1", CS.saved[42], CS.saved[(1, 2)], [k for k in CS.saved if not isinstance(k, str)], 42 in CS.__dict__)
class EX(Exception): pass
ex = EX()
show("f2", lambda: setattr(EX, "__bases__", (ValueError, OSError)))
print("f2", EX.__bases__, isinstance(ex, OSError))
show("f2", lambda: setattr(EX, "__bases__", (OSError, SyntaxError)))
class EO(OSError): pass
EO.__bases__ = (ValueError, OSError); print("f2", EO.__base__, EO.__bases__)
class SL: __slots__ = ("q",)
class AL: pass
class ML(AL, SL): pass
print("f2", ML.__base__, AL.__base__, bool.__base__, object.__base__)
# (__bases__ with three or more bases: best_base's winner advanced by a later, more derived layout, and kept when a
# later base's layout is a base of the winner's)
class B3(Exception): pass
for bases in ((ValueError, OSError, Exception), (Exception, ValueError, OSError), (OSError, ValueError, Exception), (ValueError, KeyError, OSError)):
    class E3(Exception): pass
    show("b3", lambda: setattr(E3, "__bases__", bases))
    print("b3", [b.__name__ for b in E3.__bases__], E3.__base__.__name__)
for bases in ((ValueError, OSError, Exception), (Exception, ValueError, OSError), (OSError, ValueError, Exception)):
    class O3(OSError): pass
    show("b3", lambda: setattr(O3, "__bases__", bases))
    print("b3", [b.__name__ for b in O3.__bases__], O3.__base__.__name__)
class S1: __slots__ = ("a",)
class S2(S1): __slots__ = ("b",)
class P1: pass
for bases in ((P1, S1, S2), (S2, P1, S1), (P1, S2)):
    class W3(S1): pass
    show("b3", lambda: setattr(W3, "__bases__", bases))
    print("b3", [b.__name__ for b in W3.__bases__], W3.__base__.__name__)
# (the MRO error names the bases left to merge, as CPython's set_mro_error)
class MA: pass
class MB(MA): pass
class MC(MB): pass
for make in (lambda: type("X", (MA, MB), {}), lambda: type("Y", (MA, MC, MB), {}), lambda: type("Z", (object, MA), {})):
    show("mro", make)
# (... each base by the name its class stores, a str subclass's value; no metaclass code run, so a metaclass's
# __name__, __hash__ or __eq__ can neither raise nor change the hierarchy while a __bases__ assignment is undone)
class Text(str): pass
class NA: pass
class NB(NA): pass
NA.__name__ = Text("Renamed")
show("mro2", lambda: type("Bad", (NA, NB), {}))
calls = []
class Probe(type):
    def __eq__(cls, o): calls.append("eq"); return cls is o
    def __hash__(cls): calls.append("hash"); return 2**60 + len(cls.__qualname__)
class PA(metaclass=Probe): pass
class PBB(PA): pass
show("mro2", lambda: type("Bad", (PA, PBB), {}))
print("mro2", "eq" in calls)
# (a method's locals, and so eval's and exec's, have __class__ when it reads the name or super: the class's cell, or a
# variable a function between binds; an unset cell left out, as CPython's frame locals)
class CC:
    def unpacked(self):
        k = __class__
        return eval(*('__class__.__name__',))
    def plain(self):
        k = __class__
        return eval('__class__.__name__'), sorted(locals()), sorted(vars()), dir()
    def sup(self):
        super()
        exec('print("cc exec", __class__.__name__)')
        return '__class__' in locals()
    def nouse(self):
        return '__class__' in locals()
    def lam(self):
        return (lambda: (__class__, sorted(locals())))()[1]
    def order(self):
        k = __class__
        return list(locals())
    def early():
        if 0: __class__
        return sorted(locals())
    unset = early()
def ccfree():
    __class__ = 5
    def g():
        k = __class__
        return eval('__class__'), locals()
    return g()
print("cc", CC().unpacked(), CC().plain(), CC().sup(), CC().nouse(), CC().lam(), CC().order(), CC.unset, ccfree())
# (the free variables, __class__ among them, in CPython's co_freevars order, by name: what vars().popitem() returns)
def ccorder(z, a, X, _b):
    class C:
        def method(self):
            z; __class__; X; a; _b
            return tuple(locals()), vars().popitem()[0]
        def bindsuper(self):
            super = 3
            return sorted(locals())
        def nested(self):
            __class__
            def g():
                try: return eval('__class__')
                except NameError as e: return 'NameError'
            return g()
    def g():
        z; a; X; _b
        return tuple(locals())
    return C().method(), C().bindsuper(), C().nested(), g()
print("cc2", ccorder(1, 2, 3, 4))
# (by code points, as Python's str order: U+FA0E before U+10400, whose UTF-16 code units sort the other way)
def ccuni(﨎, 𐐀, z):
    def f():
        𐐀; z; 﨎
        return tuple(locals()), vars().popitem()[1], eval('vars().popitem()[1]')
    return f()
print("cc3", ccuni(1, 2, 3))
