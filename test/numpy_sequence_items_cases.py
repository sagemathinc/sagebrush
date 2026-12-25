"""What NumPy makes of the items of sequences that aren't lists or tuples: Fractions and Decimals (an object array, whose
loops are Python's operators), 64-bit and character array.arrays, sequences that convert to a number, those whose items
can't be read, and how often and when each is read. numpy-sequences.test.ts runs this with Sagebrush and with NumPy and
compares the lines. (float_power of objects, a TypeError in NumPy, isn't here: NotImplementedError yet.)"""
import warnings
from array import array as A
from collections import UserDict, UserList as U, deque as D
from decimal import Decimal
from fractions import Fraction as F
from types import MappingProxyType
import operator as o
import re
import numpy as np

warnings.simplefilter("ignore")


def T(name, f):
    try:
        v = f()
        print(name, type(v).__name__, getattr(v, "dtype", ""), getattr(v, "shape", ""), repr(v).replace("\n", " ")[:120])
    except Exception as e:
        print(name, type(e).__name__, re.sub(r"\b(collections|array|numpy|decimal)\.", "", str(e))[:90])


class NoLen:
    def __len__(s): raise TypeError("x")
    def __getitem__(s, i): return 1
class Num(U):
    def __float__(s): return 9.0
    def __int__(s): return 8
    def __complex__(s): return 7j
class NumList(list):
    def __float__(s): return 9.0
    def __int__(s): return 8
class Raises(U):
    def __iter__(s): raise ValueError("read")
class Counted(U):
    n = 0
    def __iter__(s):
        Counted.n += 1
        return iter(s.data)
class Unrelated(U):
    def leading_coefficient(s): return 1


def store(dt, v, key=0, shape=2):
    a = np.zeros(shape, dt)
    a[key] = v
    return a
def fill(dt, v):
    a = np.zeros(2, dt)
    a.fill(v)
    return a


# items that can't be read, and numbers that are sequences
T("no length", lambda: np.array([1, NoLen()]).shape)
T("no length ==", lambda: type(np.float64(1) == NoLen()) is bool)
for n, v in (("Num", Num([1, 2])), ("NumList", NumList([1, 2])), ("deque", D([1, 2])), ("array i", A("i", [1, 2])), ("array d", A("d", [1.5])), ("bytearray", bytearray(b"ab")), ("digits", bytearray(b"12")), ("strings", D(["1", "2"]))):
    for dt in (float, int, complex, bool, "uint8", "U3"):
        T("%s set %s" % (n, dt), lambda: store(dt, v))
        T("%s fill %s" % (n, dt), lambda: fill(dt, v))
        T("%s slice %s" % (n, dt), lambda: store(dt, v, slice(None)))
        T("%s full %s" % (n, dt), lambda: np.full(2, v, dtype=dt))
T("index first", lambda: store(float, Raises([1, 2]), 4))
T("index then value", lambda: store(float, Raises([1, 2]), 1))
T("overflow nested", lambda: store("uint8", [D([256, -1])], slice(None), (1, 2)))
T("float index", lambda: np.take(np.arange(3), A("d", [1.5])))
T("float repeats", lambda: np.repeat([9], A("d", [1.5])))
for n, v in (("proxy", MappingProxyType({0: 1, 1: 2})), ("UserDict", UserDict({0: 1, 1: 2})), ("dict", {0: 1}), ("class proxy", type.__dict__["__dict__"].__get__(Counted))):
    if n == "class proxy":
        T(n, lambda: (np.array(v).shape, np.array([v, v]).shape))
    else:
        T(n, lambda: np.array(v)); T(n + " list", lambda: np.array([v, v]).shape); T(n + " float", lambda: np.array(v, dtype=float)); T(n + " ==", lambda: np.array([0, 1]) == v)
T("ragged buffer", lambda: np.array([None, A("i", [1, 2])]))
T("unrelated class", lambda: np.array(Unrelated([1, 2])))
# 64-bit and character arrays
T("wide ==", lambda: np.array(["x"]) == A("q", [2**62 + 1]))
for tc in "qQlLiIhHbBfd":
    T("typecode " + tc, lambda: np.array(A(tc, [1])).dtype.char)
for v in (A("u"), A("u", "ab"), [A("u", "a")], [A("u", "a"), A("u", "b")]):
    T("characters", lambda: np.array(v)); T("characters str", lambda: np.array(v, dtype=str)); T("characters object", lambda: np.array(v, dtype=object))
# Fractions and Decimals: Python's operators, never a float
x, m, b, f = np.array([3, 4]), np.array([[1, 2], [3, 4]]), np.array([True, False]), np.array([1.5, 2.5])
S = dict(fraction=lambda: D([F(1, 3), 2]), decimal=lambda: D([Decimal("1.0000000000000001"), Decimal(2)]), mixed=lambda: U([F(1, 2), 1.5]))
for n, s in S.items():
    for on in "add sub mul truediv floordiv mod pow lt eq ne matmul".split():
        op = getattr(o, on)
        for an, a in (("ints", x), ("matrix", m), ("bools", b), ("floats", f), ("0-d", np.array(3)), ("np.float64", np.float64(2))):
            if n == "mixed" and an != "ints" and on == "mul":
                continue  # (a UserList times an array is its list times the array: a list's own difference)
            T("%s %s %s" % (n, on, an), lambda: op(s(), a) if n != "mixed" or on != "mul" else None)
            T("%s %s %s" % (an, on, n), lambda: op(a, s()))
    for fn in "negative absolute reciprocal floor ceil trunc sqrt exp isnan isfinite signbit".split():
        T("%s %s" % (fn, n), lambda: getattr(np, fn)(s()))
    for fn in "add maximum minimum fmax gcd lcm hypot arctan2 copysign heaviside logaddexp".split():
        T("%s x %s" % (fn, n), lambda: getattr(np, fn)(x, s())); T("%s %s x" % (fn, n), lambda: getattr(np, fn)(s(), x))
    for an, a in (("ints", x), ("np.float64", np.float64(2)), ("0-d", np.array(3))):
        T("divmod %s %s" % (an, n), lambda: divmod(a, s())); T("divmod %s %s" % (n, an), lambda: divmod(s(), a))
    T("iadd " + n, lambda: x.copy().__iadd__(s()))
T("precision", lambda: np.array([-1]) + D([Decimal("1.0000000000000001")]))
T("matmul stack", lambda: np.ones((2, 1, 2), int) @ D([F(1, 3), 2]))
T("matmul matrix", lambda: D([D([F(1, 3), 2]), D([1, 1])]) @ m)
T("matmul mismatch", lambda: x @ D([F(1, 3)]))
T("divmod deque", lambda: divmod(x, D([1, 2])))
for a in (np.float64(2), np.int64(2), x, np.array(2)):
    T("deque + %r" % a, lambda: D([1, 2]) + a)
T("deque + list", lambda: D([1]) + [1])
# (a list beside objects is the array NumPy makes of it: one of numbers gives Python's numbers, one holding an object its items)
u = np.array([1, 2], dtype=np.uint8)
for i, l in enumerate((list(u), tuple(u), [u[0], 2], [2, u[1]], u, u[0], np.int8(127), [np.int8(127)]*2, [[u[0], u[1]]], [[u[0]], [u[1]]], D(u), U(u), [np.float32(.1), np.float32(.2)], np.float32(.1),
                       [np.True_, np.False_], [True, 2], [1, 2.5], [1, 2j], [np.uint8(1), np.int8(-3)], [np.uint8(1), F(1, 3)], [2**70, np.uint8(1)], [2**60, 1], [2**63, 1], np.uint64(2**53), [np.uint8(200), None])):
    for on, r in (("ints", D([2, F(1, 2)])), ("typed", D([F(1, 2), np.uint8(3)]))):
        for fn in "subtract add multiply divide maximum minimum".split():
            T("%s list %d %s" % (fn, i, on), lambda: getattr(np, fn)(l, r)); T("%s %s list %d" % (fn, on, i), lambda: getattr(np, fn)(r, l))
# each sequence is read once
R = lambda: Counted([1, 2])
for n, g in dict(add=lambda: [R()] + x, radd=lambda: x + [R()], own=lambda: R() + x, sqrt=lambda: np.sqrt(R()), maximum=lambda: np.maximum(R(), [1, 1]),
                 less=lambda: np.float64(1) < R(), full=lambda: np.full(2, R(), float), take=lambda: np.take([1, 2, 3], R()), repeat=lambda: np.repeat([1, 2], R()),
                 store=lambda: store("uint8", [R()], slice(None), (1, 2)), divmod=lambda: divmod(x, R()), matmul=lambda: x @ R(), array=lambda: np.array([R(), R()])).items():
    Counted.n = 0
    T("reads " + n, g)
    print("reads", n, Counted.n)
# one element, a whole view and fill: a flat iterator is an object with a text and no value, a buffer a sequence
SRC = dict(flat=lambda: np.arange(3).flat, deque=lambda: D([1, 2, 3]), ints=lambda: A("i", [1, 2, 3]), float=lambda: A("d", [2.5]), chars=lambda: A("u", "abc"),
           bytearray=lambda: bytearray(b"abc"), view=lambda: memoryview(b"abc"), intview=lambda: memoryview(A("i", [4, 5, 6])))
def put(dt, k, v):
    a = np.zeros(3, dt)
    if k is None: a.fill(v)
    else: a[k] = v
    return str(a.tolist()).split(" object at")[0]
for dt in ("U5", "f8", "i8", "i1", "?", "c16", "f4"):
    for n, v in SRC.items():
        for k in (0, slice(None), [0, 1, 2], None): T("put %s %s %s" % (dt, n, k), lambda: put(dt, k, v()))
# an array over an array.array shares its memory
def shared(t, items, new):
    b = A(t, items); a = np.asarray(b); a[0] = new
    return b[0], a.dtype
for t in "bBhHiIlLfd": T("shared " + t, lambda: shared(t, [1, 2], 9))
for c in (True, None, False):
    for dt in (None, "f4", "U3", object):
        T("copy %s %s" % (c, dt), lambda: np.array(A("i", [1, 2]), dtype=dt, copy=c))
        if c is not False or dt: T("copy chars %s %s" % (c, dt), lambda: np.array(A("u", "ab"), dtype=dt, copy=c))
# a 64-bit item into objects is its integer, exact
for t in "qQlL": T("wide " + t, lambda: np.array(A(t, [2**62 + 1, 3]), dtype=object)); T("wide view " + t, lambda: np.asarray(memoryview(A(t, [2**62 + 1, 3, 5]))[::-2], object))
