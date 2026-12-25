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

# ---- one item through .flat: bytes with NULs, a bytearray; ragged lists of NumPy scalars
for dt in ("i8", "u1", "f8", "c16", "?", "U3"):
    for v in (b"1\0", b"\0", b"", b" 1\0", bytearray(b"12"), bytearray(b"x"), bytearray(b"1.5"), bytearray(b"")):
        show(f"flat item {dt} {v!r}", lambda: put(dt, 0, v))
for v in ([[np.int64(-1)], 1], [1, [np.int64(-1)]], [np.complex128(1 + 2j), [1]], [[np.int64(1)], [2]],
          [np.array([1, 2]), [3]], [[], []], [[[1], [2]], [[np.int64(3)], [4]]]):
    for dt in ("u8", "i8", "f8"):
        show(f"flat nested {dt} {v!r}", lambda: put(dt, "attr", v))


# ---- an object whose __array__ gives strings, asked for a string dtype
class Gives:
    def __init__(s, v): s.v = v
    def __array__(s, dtype=None, copy=None):
        s.asked = (str(dtype) if dtype is not None else None, copy)
        return s.v
class Plain:
    def __init__(s, v): s.v = v
    def __array__(s): return s.v
class Made:
    def __array__(s, dtype=None, copy=None): return np.array([10, 2], dtype=dtype)
text = np.array(["ab", "c"])
for name, f in {"asarray": np.asarray, "asanyarray": np.asanyarray, "copy=None": lambda x, d: np.array(x, d, copy=None),
                "copy=False": lambda x, d: np.array(x, d, copy=False), "array": np.array}.items():
    for v in (text, text[::-1], np.array("ab"), np.array([1, 20])):
        for d in ("U2", "U1", "U5", str, "U", None):
            def run():
                o = Gives(v)
                r = f(o, d)
                return r is v, r.dtype, r.tolist(), o.asked
            show(f"{name} {v.dtype} {v.shape} {d}", run)
            show(f"{name} {v.dtype} {v.shape} {d} plain", lambda: f(Plain(v), d).tolist())
for d in (str, "U", "U3", np.str_, None):
    show(f"made {d}", lambda: np.asarray(Made(), d))
a = np.array(["0", "1", "2", "3"], "U2")
a.flat = Gives(a[::-1])
print(a)


# ---- text += an object: nothing Python's + gives can be stored as text
class Radd:
    def __radd__(s, o): return "radd"
for a in (np.array("x", "U4"), np.array(["x", "y"], "U4"), np.zeros((2, 2), "U2")):
    for name, o in {"radd": Radd(), "None": None, "dict": {}, "bytes": b"a", "int": 1, "text": "q", "list": ["a", "b"][:a.ndim * 2],
                    "with None": [None, "a"], "objects": [Radd(), Radd()], "object": object()}.items():
        if a.ndim == 0 and name == "list":
            continue
        def run():
            b = a.copy()
            b += o
            return b
        show(f"{a.shape} += {name}", run)

# ---- bounds broader than size are checked as they are drawn: a 64-bit dtype's whole parts, the others as given
for low, high, size in (([1, 2], 2.7, ()), ([[2.7]], 2, (1,)), ([1, 2], 2.7, 1), ([1, 2], [3.5, 9.9], ()), ([1.9, 0], 2, ()),
                        ([-1.5, 0], [5, 5], ()), ([-0.5, 0], [5, 5], ()), ([0, 0], [0, 1], ()), ([0, 0], [0, 0], ()),
                        ([1, 300], [5, 500], ()), (0, [0, 6], ()), ([[1, 2]], 5, (2,)), ([[1], [2]], [5, 6, 7], 3)):
    for dt in ("i8", "u8", "i4", "u1", "?"):
        for end in (False, True):
            def run():
                g = np.random.default_rng(3)
                return g.integers(low, high, size=size, dtype=dt, endpoint=end).tolist(), int(g.integers(10**9))
            show(f"integers {low} {high} {size} {dt} {end}", run)
        def run():
            g = np.random.RandomState(3)
            return g.randint(low, high, size=size, dtype=dt).tolist(), int(g.randint(10**9))
        show(f"randint {low} {high} {size} {dt}", run)

# ---- a function of numpy replaced while einsum, block or load is first used is not kept by them
real = np.asarray
np.asarray = lambda *a, **k: real([[9.0, 9.0]])
try:
    np.einsum("ij->i", [[1.0, 2.0]])
    np.block([[np.ones(2)]])
finally:
    np.asarray = real
print(np.einsum("ij->i", [[1.0, 2.0]]), np.block([[np.ones(2)]]))
np.load
del np.load
print(hasattr(np, "load"), hasattr(np, "save"), "load" in dir(np), "save" in dir(np))

# ---- .flat indexed by a sequence that is no list: a range, a deque, an object with the sequence's or the array's methods
import collections
class Seq:
    def __init__(s, v): s.v = v
    def __len__(s): return len(s.v)
    def __getitem__(s, i): return s.v[i]
class Index(Seq):
    def __index__(s): return 2
class Arr:
    def __init__(s, v): s.v = v
    def __array__(s, dtype=None, copy=None): return np.array(s.v)
for name, k in {"range": range(0, 12, 5), "empty range": range(0), "back": range(-1, -4, -1), "past the end": range(10, 14),
                "deque": collections.deque([0, 3]), "UserList": collections.UserList([1, 2]), "bytearray": bytearray(b"\1\2"),
                "memoryview": memoryview(b"\1\2"), "sequence": Seq([1, 2]), "no items": Seq([]), "floats": Seq([1.0, 2.5]),
                "bools": Seq([True, False]), "array": Arr([1, 2]), "0-d": Arr(3), "2-d": Arr([[1, 2], [3, 4]]), "empty": Arr([]),
                "index": Index([0, 1]), "ranges": [range(2), range(2)], "in a tuple": (range(3),), "None": None, "list of floats": [1.0, 2.7],
                "complex": [1j, 2], "0-d float": Arr(1.5), "uint64": [np.uint64(3)]}.items():
    def store():
        a = np.arange(12).reshape(3, 4)
        a.flat[k] = 0
        return a.tolist()
    show(f"flat[{name}]", lambda: np.arange(12).reshape(3, 4).flat[k])
    show(f"flat[{name}] = 0", store)

# ---- a complex array cast by same_value is an array of its own, laid out as any cast
for name, a in {"1-d": np.array([1 + 0j, 2]), "c8": np.array([1 + 0j, 2], "c8"), "0-d": np.array(3 + 0j),
                "F": np.array([[1 + 0j, 2], [3, 4]], order="F"), "back": np.arange(3).astype(complex)[::-1]}.items():
    for dt in (float, "f4", "i8", complex):
        for order in "KACF":
            for copy in (False, True):
                def run():
                    x = a.copy(order="K")
                    r = x.astype(dt, order=order, casting="same_value", copy=copy)
                    r[...] = 7
                    return r is x, x.tolist(), r.dtype, r.flags.c_contiguous, r.flags.f_contiguous
                show(f"same_value {name} {dt} {order} {copy}", run)
