"""Stores through .flat, casting='same_value', string add's widths and TypeErrors, take's integer modes, matmul's axes=
with __array_wrap__ and out=..., bounds broader than size, np.True_'s identity, array-likes that share memory in place,
__array__ giving strings, and np.full with bytes: each line as NumPy 2.5.1 prints it."""
import operator
import warnings

import numpy as np


def show(name, f):
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        try:
            r = repr(f())
        except Exception as e:
            r = type(e).__name__ + ": " + str(e)
    print(name, "|", r, "|", [x.category.__name__ for x in w])


def put(dt, key, v):
    a = np.ones(3, dt)
    if key == "attr":
        a.flat = v
    else:
        a.flat[key] = v
    return a.tolist()


VALUES = [np.int64(300), np.int64(-1), np.float64(300.7), np.float64("nan"), np.float32(2.5), np.complex128(3 + 2j),
          np.complex128(300), 300, 2.5, float("nan"), "7", b"7", np.str_("7"), "x", b"x", [np.int64(300)],
          [np.int64(300), 5], [np.complex128(3 + 2j)], [300], [1.5, 2], (1, 2), np.array(300), np.array([300, 2]), []]
for dt in ("i1", "i4", "i8", "u1", "u2", "f4", "f8", "c8", "?"):
    for v in VALUES:
        for key in (0, slice(None), [0, 1], "attr"):
            show(f"flat {dt} {key} {v!r}", lambda: put(dt, key, v))


def keep(a, dt, **kw):
    return np.array(a).astype(dt, casting="same_value", **kw)


for a in ([1], [300], [-1], [1.5], [2.0], [np.nan], [np.inf], [True], [1 + 0j], [1 + 2j], [1.5 + 2j], [1 + 2j, 1.5],
          [], [2 ** 31], [1e300], 1, 300, [0.1], [16777217], [-0.0], [1e-50], [2.0 ** 63], [None], ["a"]):
    for dt in ("i1", "u1", "i2", "i4", "i8", "u8", "f4", "f8", "c8", "c16", "?", "U3"):
        show(f"same_value {a} {dt}", lambda: keep(a, dt))
show("same_value scalar", lambda: (np.int64(1).astype("i1", casting="same_value"), np.float64(2).astype("i4", casting=b"same_value")))
show("same_value scalar lost", lambda: np.int64(300).astype("i1", casting="same_value"))
show("same_value order", lambda: keep(np.ones((2, 2)), "i4", order="F").flags.f_contiguous)
show("same_value elsewhere", lambda: np.can_cast("i8", "i1", "same_value"))


def widths(x, y, shape):
    r = np.add(x, y, out=...)
    kind, dt = type(r).__name__, r.dtype
    r[...] = "abcdefghijkl"
    o = np.full(shape, "#########")
    np.add(x, y, out=o)
    return kind, dt, r.tolist(), o.tolist()


X = np.array("x", dtype="U4")
show("add 0-d", lambda: widths(X, X, ()))
show("add 0-d str", lambda: widths(X, "yy", (2,)))
show("add 1-d", lambda: widths(np.array(["x", "yz"], "U4"), X, (2,)))
TEXT = np.array(["a"])
for o in (None, 1, 1.5, 1j, [1], [None], object, {}, b"a", np.int64(1), np.array([1]), True):
    show(f"text + {o!r}", lambda: TEXT + o)
    show(f"{o!r} + text", lambda: o + TEXT)
for method in ("reduce", "accumulate"):
    for a in (TEXT, X):
        f = getattr(np.add, method)
        show(f"add.{method} {a.ndim}", lambda: f(a))
        show(f"add.{method} {a.ndim} ...", lambda: f(a, out=...))
        show(f"add.{method} {a.ndim} out", lambda: f(a, out=np.array("", "U3")))

for m in (0, 1, 2, 3, -1, True, np.int64(0), np.int64(1), "wrap", "clip", None, 1.0):
    show(f"take {m!r}", lambda: np.arange(4).take([4, -5], mode=m))
    show(f"take out {m!r}", lambda: np.take([1, 2, 3], [4, 0], mode=m, out=np.zeros(2, int)))
    show(f"take text {m!r}", lambda: np.array(["a", "b"]).take([3], mode=m))


class Wrap:
    def __array__(self, dtype=None, copy=None):
        return np.array([[2]])

    def __array_wrap__(self, arr, context=None, return_scalar=False):
        return "wrapped", type(arr).__name__, arr.shape, return_scalar, context is None


AXES = [(0, 1)] * 3
show("matmul axes wrap", lambda: np.matmul(Wrap(), [[3]], axes=AXES))
show("matmul axes wrap right", lambda: np.matmul([[3]], Wrap(), axes=AXES))
show("matmul axes wrap 1-d", lambda: np.matmul(Wrap(), [3], axes=[(0, 1), 0, 0]))
show("matmul axes wrap ...", lambda: np.matmul(Wrap(), [[3]], axes=AXES, out=...))
show("matmul axes wrap out", lambda: np.matmul(Wrap(), [[3]], axes=AXES, out=np.zeros((1, 1), int)))
show("matmul axes subok", lambda: np.matmul(Wrap(), [[3]], axes=AXES, subok=False))
for out in (None, ...):
    show(f"matmul axes scalar {out}", lambda: type(np.matmul([1, 2], [2, 1], axes=[0, 0, ()], out=out)).__name__)

for size in ((2,), (), (2, 1), (1, 2), (2, 2)):
    for lo, hi in ((0, [[1, 2]]), ([[0, 5]], [[3, 9]]), ([[0, 5]], [[3, 5]]), ([[0, 0]], 7)):
        for dt in ("i1", "i8", "u4", "?") if hi == [[1, 2]] else ("i1", "i8"):
            show(f"integers {lo} {hi} {size} {dt}", lambda: np.random.default_rng(11).integers(lo, hi, size=size, dtype=dt))
            show(f"randint {lo} {hi} {size} {dt}", lambda: np.random.RandomState(11).randint(lo, hi, size=size, dtype=dt))
        show(f"endpoint {lo} {hi} {size}", lambda: np.random.default_rng(11).integers(lo, hi, size=size, endpoint=True))
rng = np.random.default_rng(11)
rng.integers(0, [[4, 9]], size=(2,))
show("integers then", lambda: rng.integers(0, 1000, 3))

for x in (np.True_, np.False_):
    for dt in (bool, "?", np.bool_):
        for copy in (False, True):
            show(f"{x!r} {dt} {copy}", lambda: x.astype(dt, copy=copy) is x)


def in_place(op, view, dt=int, shape=(4,)):
    a = np.arange(1, 1 + int(np.prod(shape)), dtype=dt).reshape(shape)
    like = type("Like", (), {"__array__": lambda self, dtype=None, copy=None: view(a)})()
    b = getattr(operator, op)(a, like)
    return b is a, a.tolist()


for op in ("iadd", "isub", "imul", "ifloordiv", "imod", "ipow", "ior", "ixor"):
    for name, view in (("reversed", lambda a: a[::-1]), ("itself", lambda a: a), ("second", lambda a: a[1:2]), ("copy", lambda a: a.copy())):
        show(f"{op} {name}", lambda: in_place(op, view))
show("iadd transposed", lambda: in_place("iadd", lambda a: a.T, float, (3, 3)))
show("imatmul transposed", lambda: in_place("imatmul", lambda a: a.T, float, (3, 3)))


def gives(v):
    return type("Gives", (), {"__array__": lambda self, dtype=None, copy=None: v})()


for name, v in (("text", np.array(["x"])), ("digits", np.array("7")), ("objects", np.array(["7", None], object))):
    for dt in (None, str, "U1", "U3", object, int, float, bool):
        for make in (np.asarray, np.array):
            show(f"{make.__name__} {name} {dt}", lambda: (lambda r: (r.shape, r.dtype, r.tolist()))(make(gives(v), dt)))
show("add gives text", lambda: np.add(gives(np.array(["x"])), "a"))
show("full gives text", lambda: np.full(2, gives(np.array(["x"]))))

for v in (b"12", b"ab", b"", b"1.5", b"0", b"1\x00", b" 3 ", b"nan", b"300"):
    for dt in ("i4", "i1", "u1", "i8", "f8", "f4", "?", "U2"):
        if v not in (b"ab", b"", b"1.5") or dt not in ("f8", "f4"):
            show(f"full {v!r} {dt}", lambda: np.full(2, v, dtype=dt))

# ---- how often, and with which dtype, the dot family asks an object for its array
log = []
class Asked:
    def __init__(s, name, v): s.name = name; s.v = v; s.n = 0
    @property
    def __array__(s):
        s.n += 1; log.append("read " + s.name); return s.conv
    def conv(s, *a, **k):
        log.append(("call", s.name, [str(x) for x in a], sorted(k.items(), key=str)))
        return np.array(np.array(s.v) + s.n, dtype=a[0] if a else None)
for name, f in {
  "dot2": lambda: np.dot(Asked("a", [[1]]), Asked("b", [[2.5]])),
  "dot1": lambda: np.dot(Asked("a", [[1]]), np.array([[2]])),
  "dot0": lambda: np.dot(Asked("a", 1), Asked("b", 2)),
  "dotout": lambda: np.dot(Asked("a", [[1]]), Asked("b", [[2]]), out=np.zeros((1, 1), int)),
  "dot3d": lambda: np.dot(Asked("a", [[[1]]]), Asked("b", [[[2]]])),
  "method": lambda: np.array([[2]]).dot(Asked("b", [[2]])),
  "vdot": lambda: np.vdot(Asked("a", [1]), Asked("b", [2])),
  "inner": lambda: np.inner(Asked("a", [1]), Asked("b", [2])),
  "outer": lambda: np.outer(Asked("a", [1]), Asked("b", [2])),
  "tensordot": lambda: np.tensordot(Asked("a", [[1]]), Asked("b", [[2]])),
  "multi_dot": lambda: np.linalg.multi_dot([Asked("a", [[1]]), Asked("b", [[2]]), np.array([[1]])]),
}.items():
    del log[:]
    try: r = np.asarray(f()); r = (r.tolist(), str(r.dtype))
    except Exception as e: r = type(e).__name__
    print(name, r)
    for x in log: print("   ", x)
