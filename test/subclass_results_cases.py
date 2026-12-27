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
