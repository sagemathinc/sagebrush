# An item of a list, or a value of one element, that makes an array without dimensions of itself: the array says the dtype,
# and the item is stored by its own float(), int(), complex() or truth (a length in metres refuses float(), and its bare
# number is never taken for it). And an operator of a NumPy number asks the other operand's __array_ufunc__.
import warnings

import numpy as np

warnings.simplefilter("ignore")


def make(value, sequence=False, **methods):
    d = {"__array__": lambda self, dtype=None, copy=None: np.array(value, dtype=dtype), "__repr__": lambda self: "<X>"}
    for name, v in methods.items():
        d["__%s__" % name] = lambda self, v=v: v
    if sequence:
        def length(self):
            raise TypeError("len() of unsized object")
        d["__len__"], d["__getitem__"] = length, lambda self, i: 1 / 0
    return type("X", (), d)()


def element(x, dtype):
    a = np.zeros(2, dtype)
    a[0] = x
    return a


def filled(x):
    a = np.zeros(2)
    a.fill(x)
    return a


def part(x):
    a = np.zeros(2)
    a[:] = [x, x]
    return a


class Refuses:
    def __array__(self, dtype=None, copy=None):
        return np.array(5.0, dtype=dtype)

    def __float__(self):
        raise ArithmeticError("a length is no number")

    __int__ = __float__

    def __repr__(self):
        return "<Refuses>"


def t(name, s, **names):
    try:
        r = eval(s, globals(), names)
        print(name, s, "=", repr(r), type(r).__name__)
    except Exception as e:
        print(name, s, "!", type(e).__name__, str(e)[:200])


ITEMS = {
    "float only": make(5.0), "float": make(5.0, float=7.0), "int": make(5.0, int=7), "index": make(5.0, index=7), "sequence": make(5.0, True),
    "float, sequence": make(5.0, True, float=7.0), "whole": make(5), "whole, int": make(5, int=7), "whole, float": make(5, float=7.5),
    "whole, sequence": make(5, True), "complex only": make(5j), "complex": make(5j, complex=7j), "truth": make(True, bool=False),
    "float32": make(np.float32(5), float=7.0), "int8": make(np.int8(5), int=7), "int8, too large": make(np.int8(5), int=700),
    "uint8, negative": make(np.uint8(5), int=-1), "refuses": Refuses(),
}
for name, x in ITEMS.items():
    for s in ("np.array([x])", "np.array((x, 1.5))", "np.array([1, x])", "np.array([[x], [x]])", "np.array([x], dtype=float)", "np.array([x], dtype=int)",
              "np.array([x], dtype=np.float32)", "np.array([x], dtype=np.int8)", "np.array([x], dtype=bool)", "np.array([x], dtype=complex)",
              "np.array([x], dtype=object)", "np.array(x)", "np.sum([x, x])", "np.max([x, 1])", "np.stack([x, x])", "np.concatenate([[x], [x]])",
              "np.add([x], 1)", "np.array([1.0]) @ [x]", "np.full(2, x)", "element(x, float)", "element(x, int)", "element(x, complex)", "element(x, bool)",
              "filled(x)", "part(x)"):
        t(name, s, x=x)
# (an item that is an array: its value)
a0 = np.array(5.0)
t("array", "np.array([a, a])", a=a0)
t("array and item", "np.array([a, x])", a=a0, x=type("H", (), {"__array__": lambda self, dtype=None, copy=None: a0, "__float__": lambda self: 7.0})())
t("one dimension", "np.array([x, x])", x=make([1.0, 2.0], float=7.0))


# ---- a NumPy number's operators
class Asked:
    def __array_ufunc__(self, ufunc, method, *args, **kwargs):
        return ufunc.__name__, method, [type(x).__name__ for x in args], sorted(kwargs)


class Declines:
    __array_ufunc__ = None

    def __radd__(self, other):
        return "Declines.__radd__"


class Both(Asked):
    def __radd__(self, other):
        return "Both.__radd__"


for n in (np.float64(3), np.float32(3), np.int64(3), np.uint8(3), np.bool_(True), np.complex128(3)):
    for op in ("+", "-", "*", "/", "**", "//", "%"):
        if isinstance(n, np.complexfloating) and op in ("//", "%"):
            continue
        t(type(n).__name__, "n %s x" % op, n=n, x=Asked())
        t(type(n).__name__, "x %s n" % op, n=n, x=Asked())
    t(type(n).__name__, "n + x, n < Asked(), n == Asked()", n=n, x=Both())
    t(type(n).__name__, "n + x", n=n, x=Declines())

# ---- arange of such values
for s in ("np.arange(x)", "np.arange(0, x)", "np.arange(x, 9)"):
    t("arange", s, x=np.array(3))


class Length:
    def __init__(self, v, unit=0):
        self.v, self.unit = v, unit

    def __array__(self, dtype=None, copy=None):
        return np.array(self.v, dtype=dtype)

    def __float__(self):
        if self.unit:
            raise ArithmeticError("a length is no number")
        return float(self.v)

    def __int__(self):
        return int(float(self))

    def _of(self, o):
        return o if isinstance(o, Length) else Length(o)

    def __sub__(self, o):
        return Length(self.v - self._of(o).v, self.unit)

    def __rsub__(self, o):
        return Length(self._of(o).v - self.v, self.unit)

    def __add__(self, o):
        return Length(self.v + self._of(o).v, self.unit)

    __radd__ = __add__

    def __truediv__(self, o):
        return Length(self.v / self._of(o).v, self.unit - self._of(o).unit)

    def __rtruediv__(self, o):
        return Length(self._of(o).v / self.v, self._of(o).unit - self.unit)

    def __bool__(self):
        return bool(self.v)

    def __eq__(self, o):
        return self.v == self._of(o).v and self.unit == self._of(o).unit


for s in ("np.arange(Length(3))", "np.arange(Length(3.5))", "np.arange(1, Length(6), Length(2))", "np.arange(Length(3, 1))", "np.arange(Length(0, 1), Length(3, 1))",
          "np.arange(Length(0, 1), Length(3, 1), Length(1, 1))", "np.arange(Length(0.0, 1), Length(3.0, 1), Length(1.0, 1))"):
    t("arange", s)
