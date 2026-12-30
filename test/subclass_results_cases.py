# A conversion hook returning an instance of a strict subclass of int or float
# (bool among them): the value, with CPython 3.14's DeprecationWarning, so
# that under an "error" filter it raises; any other type is a TypeError. One
# check (ops.ts intResult/floatResult) for __index__ wherever an index is
# taken, __int__ in int(), and __float__ in float(), math, cmath and complex().
import cmath
import math
import operator
import warnings


class FS(float):
    pass


class IS(int):
    pass


class RF:
    def __float__(self):
        return FS(2.5)


class RI:
    def __int__(self):
        return True


class RX:
    def __index__(self):
        return True


class RXS:
    def __index__(self):
        return IS(3)


class RFS:
    def __float__(self):
        return 'x'


class J(int):
    def __float__(self):
        return 3.0


class FO(float):
    def __float__(self):
        return 9.5


cases = ["float(RF())", "math.sqrt(RF())", "cmath.rect(RF(), 0)", "complex(RF())", "int(RI())", "int(RX())", "operator.index(RX())",
         "operator.index(RXS())", "float(RX())", "math.sqrt(RX())", "[1, 2][RX()]", "list(range(RXS()))", "hex(RX())", "'ab'[RX()]",
         "float(RFS())", "math.sqrt(RFS())", "float(J(2))", "math.sqrt(J(4))", "float(FO(1.5))", "math.floor(FO(1.5))", "float(FS(1.5))"]


def show(c):
    try:
        r = eval(c)
        return repr(r)
    except Exception as e:
        return '%s: %s' % (type(e).__name__, e)


for mode in ('error', 'record'):
    for c in cases:
        with warnings.catch_warnings(record=True) as w:
            warnings.simplefilter(mode if mode == 'error' else 'always')
            out = show(c)
        print(mode, c, '->', out, [str(x.message)[:60] for x in w])
for c in ("bytes([RX()])", "bytearray(RXS())", "(1, 2)[RXS()]"):
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter('always')
        out = show(c)
    print(c, '->', out, [str(x.message)[:40] for x in w])
# NumPy's scalars are no int subclasses, nor float subclasses but float64:
# their results are refused (CORR-CA8-2); an int subclass's int value in
# the math log family and floor/ceil/trunc, not its __float__ (CORR-CA8-1)
import numpy as np


class NA:
    def __index__(self):
        return np.int64(3)


class NB:
    def __int__(self):
        return np.int32(3)


class NC:
    def __float__(self):
        return np.float32(2.5)


class ND:
    def __float__(self):
        return np.float64(2.5)


class NS(np.float64):
    pass


class NE:
    def __float__(self):
        return NS(1.5)


class J35(int):
    def __float__(self):
        return 3.5


class JF(int):
    def __float__(self):
        return 3.5

    def __floor__(self):
        return 7


for c in ("operator.index(NA())", "int(NB())", "float(NC())", "math.sqrt(NC())", "float(ND())", "float(NE())", "[1, 2, 3, 4][NA()]",
          "math.log(J35(2))", "math.log2(J35(8))", "math.log10(J35(100))", "math.log(J35(8), 2)", "math.log(8, J35(2))", "math.floor(J35(2))",
          "math.ceil(J35(2))", "math.trunc(J35(2))", "math.sqrt(J35(4))", "math.floor(JF(2))", "math.exp(J35(0))", "math.log(np.int64(8))"):
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter('always')
        out = show(c)
    print(c, '->', out, [str(x.message)[:50] for x in w])


# attributes of a list or tuple subclass named as an array's own: length, 0
import copy
import pickle
class V(list):
    def __init__(self, *a):
        super().__init__(a)
        self.length = 10
        self.name = "v"
    def grow(self): self.length += 1; return self.length
class P(tuple): pass
v = V(1, 2, 3)
print(v.length, len(v), v, v.grow(), vars(v), sorted(k for k in dir(v) if not k.startswith("_") and k in ("length", "name", "grow")))
v.append(4); print(v.length, len(v), hasattr(v, "length"), getattr(v, "length"))
v.__dict__["length"] = 5; print(v.length, "length" in v.__dict__, len(v.__dict__), list(v.__dict__.items()))
for c in (copy.copy(v), copy.deepcopy(v), pickle.loads(pickle.dumps(v))): print(type(c).__name__, c, c.length, c.name, len(c))
v.length = lambda: "called"; print(v.length(), [v.length() for _ in range(3)])
del v.length
print(hasattr(v, "length"), vars(v))
try: v.length
except AttributeError as e: print(e)
try: del v.length
except AttributeError as e: print(e)
v.__dict__ = {"length": 1, "0": 2, "b": 3}; print(v.length, getattr(v, "0"), v.b, vars(v), v[0], len(v)); v.__dict__.clear(); print(vars(v), v)
p = P((1, 2)); p.length = 7; p.x = 1; print(p.length, p, len(p), vars(p))
class W(list): length = 3
w = W("ab"); print(w.length, len(w)); w.length = 4; print(w.length, W.length); del w.length; print(w.length)
class X(list):
    @property
    def length(self): return len(self) * 2
x = X("abc"); print(x.length)
try: x.length = 1
except AttributeError as e: print(e)
class N:
    def __init__(self): self.length = 1
def read(o): return o.length
print([read(o) for o in (N(), V(1), N(), w, V(), P.__new__(P)) if hasattr(o, "length")])
class S(list): __slots__ = ("length",)
s = S("ab"); s.length = 9; print(s.length, len(s))
v = V(1, 2); setattr(v, "0", "zero"); setattr(v, "12", "x"); print(getattr(v, "0"), v[0], vars(v), v, v == [1, 2], sorted(v), v[:], v + [3]); v.clear(); print(vars(v), v)


# ... or as a method of the runtime's arrays (filter, reverse, push), or as a field of another built-in's layout (a
# bytes object's a and n, a complex number's im)
def use(o):
    r = [list(o), len(o), o + type(o)([1]), o[::-1], sorted(o), max(o), [*o], list(map(str, o)), o == [3, 1, 2]]
    a, *b = o
    if isinstance(o, list):
        o.append(5); o.insert(0, 7); o += [4]; o.pop(1); o.sort(); o.reverse(); o[1:2] = [8, 8]; o.remove(8); del o[0]; r += [list(o), o.copy()]
    return repr((r, a, b))
class L(list): pass
class T(tuple): pass
JS = "at concat constructor copyWithin entries every fill filter find findIndex findLast flat flatMap forEach includes indexOf join keys lastIndexOf map push reduce reduceRight shift slice some splice toLocaleString toReversed toSorted toSpliced toString unshift values with hasOwnProperty valueOf".split()
for c in (L, T):
    want = use(c([3, 1, 2]))
    for n in JS:
        o = c([3, 1, 2]); setattr(o, n, n * 2)
        if (getattr(o, n), vars(o), use(o)) != (n * 2, {n: n * 2}, want): print("differs:", c.__name__, n)
        delattr(o, n)
        if hasattr(o, n) or vars(o): print("left:", c.__name__, n)
class Filtered(list):
    kind = "class"
    fill = "class fill"
    def __init__(self, a, filter=None): super().__init__(a); self.filter = filter; self.reverse = False
    def map(self): return "method"
    def shown(self): return self.filter, self.reverse, self.fill, self.map()
f, g = Filtered([1, 2], 7), Filtered([3], 8)
print([x.shown() for x in (f, g, f)])
f.fill = "own fill"; f.map = lambda: "own"; f.pop = lambda: "own pop"
print([(x.shown(), x.pop()) for x in (g, f, Filtered([4]), f)], f, vars(g))
del f.fill, f.map, f.pop; print(f.shown(), f.pop(), f)
def put(o, v): o.filter = v; o.kind = v; return o.filter, o.kind
print([put(x, i) for i, x in enumerate((f, g, V(), f, V()))], f, g)
class By(bytes): pass
class BA(bytearray): pass
class Co(complex): pass
class M(map): pass
for o in (By(b"ab"), BA(b"ab"), Co(2, 1), M(str, [1, 2])):
    o.a = 1; o.n = 2; o.im = 3; o.f = 4; o.b = 5
    print(o.a, o.n, o.im, o.f, [o.a for _ in range(3)], vars(o), list(o) if type(o) is not Co else (o, o + 1, abs(o)))
    del o.n; o.__dict__["im"] = 6; o.a += 1; print(hasattr(o, "n"), vars(o), o.im)
    o.__dict__ = {"a": 0, "f": 1}; print(o.a, o.f, vars(o), hasattr(o, "im"))
print(pickle.loads(pickle.dumps(copy.copy(o := Co(1, 2)))), end=" "); o.im = 9; q = pickle.loads(pickle.dumps(o)); print(q, q.im, copy.deepcopy(o).im)
class K(bytes):
    a = "class a"
    def n(self): return len(self)
k = K(b"xyz"); print([(x.a, x.n()) for x in (k, K(b"p"), k)]); k.a = 1; k.n = lambda: "own"; print([(x.a, x.n()) for x in (k, K(b"p"), k)], k)

# a function's attributes are deleted; a list subclass's instance has weak references, a tuple subclass's none
import weakref
def fn(): pass
fn.calls = 1; fn.name = "x"; del fn.calls; print(hasattr(fn, "calls"), vars(fn), fn.name)
try: del fn.calls
except AttributeError as e: print(e)
o = L([1]); print(weakref.ref(o)() is o, len(weakref.WeakValueDictionary({1: o})))
try: weakref.ref(T())
except TypeError as e: print(e)


# A class made from property: a copy by @x.setter is one of the same class, the docstring and attributes of any name are
# in its instance's __dict__, and property's arguments may be given by name.
def fdoc(self):
    "fdoc"
    return 5
def nodoc(self): return 6
def kdoc(self):
    "kdoc"
    return 7
class PropA(property): pass
class PropL(property):
    "class docs"
    def __init__(self, fget=None, fset=None, fdel=None, doc=None, log=None):
        super().__init__(fget, fset, fdel, doc); self.log = log
    def __get__(self, o, t=None):
        if o is None: return self
        return ("L", super().__get__(o, t))
    def __set_name__(self, owner, name):
        super().__set_name__(owner, name); self.seen = name
class HasProp:
    _v = 1
    @PropL
    def v(self): "vd"; return self._v
    @v.setter
    def v(self, x): self._v = x
    @v.deleter
    def v(self): self._v = 0
o = HasProp(); print(o.v); o.v = 3; print(o.v); del o.v
print(o.v, type(HasProp.v).__name__, HasProp.v.__name__, HasProp.v.__doc__, vars(HasProp.v))
q = PropA(fdoc); q.doc = 7; q.name = 3; q.get = 4; q.fgetter = 5
print(vars(q), q.doc, q.name, q.__get__(1), q.__doc__, q.fget is fdoc); del q.doc; print(sorted(vars(q)))
for c in (property, PropA):
    for v in (c(fdoc), c(fdoc, doc="dd"), c(nodoc), c(None, nodoc), c(fdoc, None, None, "")):
        print(c.__name__, *(repr(w.__doc__) for w in (v, v.getter(kdoc), v.getter(nodoc), v.setter(nodoc), v.setter(nodoc).getter(kdoc), v.deleter(nodoc))))
    a = c(fdoc); a.__doc__ = "changed"; print(a.__doc__, a.setter(nodoc).__doc__, a.getter(kdoc).__doc__); del a.__doc__; print(a.__doc__)
    a = c(fdoc); fdoc.__doc__ = "later"; print(a.__doc__, c(fdoc).__doc__); fdoc.__doc__ = "fdoc"
    print(a.getter(None).fget is fdoc, a.setter(None).fset, c(fget=fdoc, fset=nodoc).fset is nodoc)
class PropOne(property):
    def __init__(self, fget): super().__init__(fget)
try: PropOne(fdoc).setter(nodoc)
except TypeError as e: print(e)
class PropNew(property):
    def __new__(cls, *a, **k): r = super().__new__(cls); r.made = len(a); return r
m = PropNew(fdoc); print(m.made, m.setter(nodoc).made, m.setter(nodoc).fget is fdoc, vars(m)); m.__init__(nodoc); print(vars(m), m.fget is nodoc)
class PropSet(property):
    def __setattr__(self, n, v): print("set", n, v); super().__setattr__(n, v)
PropSet(fdoc); PropSet(nodoc)
class DynDoc:
    @property
    def __doc__(self): return "dyn"
    def __call__(self, s): return 1
print(property(DynDoc()).__doc__, PropA(DynDoc()).__doc__)
class BadDoc:
    @property
    def __doc__(self): raise ValueError("bad")
for c in (property, PropA):
    try: c(BadDoc())
    except ValueError as e: print(e)
print(staticmethod(kdoc).__get__(1)(2), classmethod(kdoc).__get__(1)())

# The runtime calls an array's own methods: an attribute of such a name on an instance is the program's.
import array
class ArrA(array.array): pass
z = ArrA("d", [1, 2]); z.get = 5; z.set = 4; print(list(z), z.get, len(z), z[1], sorted(vars(z)))

# staticmethod(f) and classmethod(f) have f's name and docstring, its annotations, f as __wrapped__, and a __dict__; a
# class made from one gives its __init__ its own arguments.
import functools
def ann(a: int = 1) -> int:
    "annd"
    return a
ann.tag = 3
class StatA(staticmethod): pass
class ClsA(classmethod): "own"
for K in (staticmethod, classmethod, StatA, ClsA):
    w = K(ann); print(K.__name__, w.__doc__, w.__name__, w.__qualname__, w.__module__, sorted(vars(w)), w.__annotations__, w.__wrapped__ is ann, w.__func__ is ann, hasattr(w, "tag"))
    w.x = 1; w.__name__ = "nn"; w.f = 2; print(w.x, vars(w)["x"], w.__name__, ann.__name__, w.f, w.__func__ is ann)
    try: K(5).__name__
    except AttributeError as e: print(e)
@functools.wraps(staticmethod(ann))
def wrapped(): pass
print(wrapped.__name__, wrapped.__doc__, staticmethod(len), StatA(len))
class StatX(staticmethod):
    def __init__(self, f, unit): super().__init__(f); self.unit = unit
    def __call__(self, *a): return (self.unit, super().__call__(*a))
class ClsX(classmethod):
    def __init__(self, f, unit="u"): super().__init__(f); self.unit = unit
    def __get__(self, o, t=None): return (self.unit, super().__get__(o, t)(3))
class Users:
    a = StatX(ann, "m"); b = ClsX(lambda c, x: (c.__name__, x), unit="k")
    @ClsX
    def c(cls, x): return x
    @staticmethod
    @functools.lru_cache
    def q(x): "qd"; return x
    t = q(4)
print(Users.a(2), Users.b, Users.c, Users().b, Users.t, Users.__dict__["a"](5), Users.__dict__["a"].unit, Users.__dict__["q"].__name__, Users.__dict__["q"].__doc__)
o = staticmethod(ann); o.__init__(len); print(o.__func__ is len, o.__name__); del o.__name__; print(hasattr(o, "__name__"))
o.__dict__ = {"m": 1}; print(vars(o), o.m, o.__func__ is len)
class SlotS(staticmethod): __slots__ = ()
class SlotC(classmethod): __slots__ = ("unit",)
class SlotP(property): __slots__ = ()
for K in (SlotS, SlotC):
    w = K(ann); w.x = 1; print(K.__name__, w.__name__, w.__doc__, sorted(vars(w)), w.x, "__dict__" in vars(K), "__dict__" in vars(StatA))
w.unit = "m"; print(w.unit, "unit" in vars(w), w.__get__(None, int)() is int)
class SlotUser:
    s = SlotS(ann)
    @SlotC
    def c(cls, x): return cls.__name__, x
print(SlotUser.s(1), SlotUser().c(2))
def tried(f):
    try: return f()
    except Exception as e: return "%s: %s" % (type(e).__name__, e)
class SlotD(property): "class doc"; __slots__ = ()
class Marked(property): pass
print(tried(lambda: SlotP(ann)), tried(lambda: SlotD(ann)), SlotP(ann, doc="abc").__doc__, SlotD(ann, None, None, "abc").__doc__, tried(lambda: setattr(SlotP(None), "__doc__", 1)))
p = SlotP(lambda s: 1); print(p.__doc__, p.fget(0))
q = Marked(ann); del q.__doc__; print(q.__doc__, tried(lambda: delattr(q, "__doc__")))
q = property(ann); del q.__doc__; del q.__doc__; print(q.__doc__)
class Called:
    def __call__(self, cls): return cls
for K in (staticmethod, classmethod):
    w = K(ann)
    print(tried(lambda: K(ann).__get__(None)), tried(lambda: K(ann).__get__(None, None)), tried(lambda: delattr(w, "__dict__")), len(vars(w)), "__dict__" in vars(K))
    print(tried(lambda: type("W", (K,), {"__slots__": ("__dict__",)})), K(Called()).__doc__, tried(lambda: K(Called()).__name__))
    def old(): "old"
    print(functools.wraps(K(Called()))(old).__doc__)
print(classmethod(functools.partial(ann)).__get__(1)(), classmethod(staticmethod(ann)).__get__(1, bool)(), classmethod(None).__get__(1).__func__, classmethod.__new__(classmethod).__get__(1).__func__)
class Binds:
    a = classmethod(functools.partial(ann)); b = classmethod(Called())
print(Binds.a(), Binds().b())
try: p.x = 1; print("set")
except AttributeError as e: print(type(e).__name__)
class SlotSub(SlotS): __slots__ = ("k",)
z = SlotSub(ann); z.k = 5; z.j = 6; print(z.k, vars(z)["j"], "k" in vars(z), z.__name__)
