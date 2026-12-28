# ufunc.reduceat of every ufunc of two operands, and np.gcd and np.lcm as ufuncs (reduce, accumulate, outer, at, out=, where=,
# dtype=), compared with NumPy by numpy-tests/run.py.
import re
import warnings
import numpy as np

warnings.simplefilter("ignore")
A = np.array


def show(tag, f):
    try:
        r = f()
        r = "%s %s %s" % (type(r).__name__, getattr(r, "dtype", ""), repr(r))
    except Exception as e:
        # (the words of a refused type, argument or shape are not compared)
        r = ("TypeError" if isinstance(e, TypeError) else type(e).__name__) if re.search("not supported for|did not contain a loop|No loop|remapped|out is the wrong size|broadcastable|matching|required .*argument|unexpected keyword|broadcast", str(e)) else "%s: %s" % (type(e).__name__, e)
    print(tag, "->", r.replace("\n", " "))


BINARY = ("add subtract multiply divide floor_divide remainder fmod power maximum minimum fmax fmin arctan2 hypot copysign logaddexp "
          "equal not_equal less greater_equal logical_and logical_or logical_xor bitwise_and bitwise_or bitwise_xor left_shift "
          "right_shift gcd lcm").split()
IN = [A([3, 1, 2, 5, 4, 7]), A([3, 1, 2, 5, 4, 7], "i1"), A([3, 1, 2, 5, 4, 7], "u2"), A([1.5, .25, -2, 3, .5, 7]), A([1.5, .25, -2, 3, .5, 7], "f4"),
      A([True, False, True, True, False, True]), A([1 + 2j, 2, 3j, 1, 0, 1j]), A([3, 1, 2, 5, 4, 7], object)]
INDEX = [[0, 2, 4], [0, 3, 1, 5], [5, 2], [2, 2, 2], [], [0], 3]
for name in BINARY:
    u = getattr(np, name)
    for a in IN:
        if name in ("arctan2", "hypot", "copysign", "logaddexp") and a.dtype.itemsize < 4 or name == "power" and a.dtype.kind in "iu":
            continue  # (half precision and integers past 2**53 are refused)
        for ind in INDEX:
            show((name, a.dtype.char, ind), lambda: u.reduceat(a, ind))
M = np.arange(24).reshape(2, 3, 4)
for u in (np.add, np.maximum, np.gcd):
    for ax in (0, 1, 2, -1, -3, 3, None, (1,), (0, 1), 1.5, True, [0]):
        show((u.__name__, "axis", ax), lambda: u.reduceat(M, [0, 1], axis=ax))
        show((u.__name__, "axis T", ax), lambda: u.reduceat(M.transpose(2, 0, 1), [1, 0, 1], ax))
for ind in (6, [6], [0, -1], [0, 99], A([[0, 1]]), [1.0], A([1.0]), A([0, 1], "u1"), A([0, 1], "u8"), A([], float), [True, False], None, "a", (0, 2), 2 ** 70):
    show(("index", repr(ind)), lambda: np.add.reduceat(np.arange(6), ind))
for kw in (dict(dtype=float), dict(dtype="i1"), dict(dtype="f4"), dict(dtype=bool), dict(dtype=None), dict(dtype=complex)):
    show(("dtype", str(kw)), lambda: np.add.reduceat(A([100, 27, 1, 200]), [0, 2], **kw))
    show(("dtype f", str(kw)), lambda: np.multiply.reduceat(A([1.5, 2, 1, 200]), [0, 2], **kw))


def out(u, a, ind, o, **kw):
    r = u.reduceat(a, ind, out=o, **kw)
    return r is (o[0] if isinstance(o, tuple) else o), o


F = A([1.5, 2.25, 1, 200])
for o in (np.zeros(2), np.zeros(2, int), np.zeros(2, "f4"), (np.zeros(2),), [0, 0], None, np.zeros(2, bool), np.zeros(2, object)):
    show(("out", repr(o)), lambda: out(np.add, F, [0, 2], o))
    show(("out int", repr(o)), lambda: out(np.maximum, A([3, 9, 4, 5]), [0, 2], o, axis=0))
    show(("out less", repr(o)), lambda: out(np.logical_or, A([3, 9, 0, 0]), [0, 2], o))
b = np.arange(6.)
show("own out", lambda: (np.add.reduceat(b, [0, 2, 4], out=b[:3]), b))
show("scalar", lambda: np.add.reduceat(5, [0])); show("list", lambda: np.add.reduceat([1, 2, 3], [0, 1])); show("empty", lambda: np.add.reduceat([], [0]))
show("empty both", lambda: np.add.reduceat([], [])); show("unary", lambda: np.negative.reduceat([1, 2], [0]))
show("empty rows", lambda: np.add.reduceat(np.zeros((3, 0)), [0, 1])); show("strings", lambda: np.add.reduceat(A(["a", "b", "c"]), [0, 2]))
show("matrix", lambda: np.add.reduceat(np.matrix([[1, 2], [3, 4]]), [0], axis=1)); show("few", lambda: np.add.reduceat([1])); show("kw", lambda: np.add.reduceat([1], [0], where=True))
show("names", lambda: np.add.reduceat(array=[1, 2], indices=[0], axis=0, dtype=None, out=None))
R = np.cumsum(np.arange(4000) % 7 * .1) - 100
for ind in (np.arange(0, 4000, 3), [0, 1000, 1010, 3999], np.arange(0, 4000, 40)):
    for a in (R, R.astype("f4"), np.arange(4000)):
        show(("long", a.dtype.char, len(ind)), lambda: [float(x).hex() for x in np.add.reduceat(a, ind)][:60])
show("wide", lambda: np.add.reduceat(A([2 ** 52, 2 ** 52, 1, 2]), [0, 2]))


class Over:
    def __array_ufunc__(self, u, method, *a, **k):
        return u.__name__, method, len(a), sorted(k)


show("override", lambda: np.add.reduceat(Over(), [0], axis=0)); show("override index", lambda: np.add.reduceat([1], Over()))

# gcd and lcm
T = ("i1", "u1", "i4", "u4", "i8", "u8", "?", "f8", "O")
V = [0, 1, 12, 18, 100, 127]
for u in (np.gcd, np.lcm):
    n = u.__name__
    print(n, isinstance(u, np.ufunc), u.nin, u.nout, u.identity, repr(u))
    for s in T:
        for t in T:
            # (NumPy divides by zero for the lcm of two objects 0)
            v = V[1:] if "O" in (s, t) else V
            show((n, s, t), lambda: u(A(v, s)[:, None], A(v, t)))
    for x in (6, -6, True, 2.5, np.int8(6), np.uint8(200), [6, 4], 300, -1, 2 ** 40, 2 ** 63, "a", None, np.float32(3), 2 + 0j):
        for y in (A([4, -9, 0], "i1"), A([4, 9, 0], "u1"), 4, np.int64(-4), A(10)):
            show((n, repr(x), repr(y)), lambda: u(x, y)); show((n, repr(y), repr(x)), lambda: u(y, x))
    B = A([[18, 24], [12, 9]])
    for kw in ({}, dict(axis=1), dict(axis=None), dict(axis=(0, 1)), dict(keepdims=True), dict(initial=6), dict(where=[True, False]),
               dict(where=[True, False], initial=1), dict(dtype="i2"), dict(dtype=float), dict(out=np.zeros(2, int)), dict(out=np.zeros(2))):
        show((n, "reduce", str(kw)), lambda: u.reduce(B, **kw))
    for kw in ({}, dict(axis=1), dict(dtype="i2"), dict(out=np.zeros((2, 2), int))):
        show((n, "accumulate", str(kw)), lambda: u.accumulate(B, **kw))
    show((n, "empty"), lambda: u.reduce(A([], int))); show((n, "empty rows"), lambda: u.reduce(np.zeros((0, 2), "i1")))
    show((n, "outer"), lambda: u.outer([4, 6], [6, 9])); show((n, "0-d"), lambda: u.reduce(A(6), axis=None))
    c = A([12, 18, 5]); show((n, "at"), lambda: (u.at(c, [0, 1, 0], [8, 12, 3]), c))
    for kw in (dict(out=np.zeros(2, "i2")), dict(out=np.zeros(2)), dict(out=np.zeros(2, bool)), dict(where=[True, False], out=np.full(2, 7)), dict(dtype="i2"),
               dict(dtype="f8"), dict(casting="no"), dict(signature="ll->l"), dict(out=(np.zeros(2, int),)), dict(out=np.zeros(3, int)), dict(axis=0)):
        show((n, "kw", str(kw)), lambda: u(A([12, -18], "i1"), A([8, 12], "i1"), **kw))
    show((n, "matrix"), lambda: u(np.matrix([[4, 6]]), 6)); show((n, "override"), lambda: u(Over(), 3))
    show((n, "wide"), lambda: u(A([2 ** 31 - 1, -2 ** 31], "i4"), A([2 ** 31 - 2, 3], "i4"))); show((n, "wide u"), lambda: u(A([2 ** 32 - 1, 2 ** 31], "u4"), A([2 ** 32 - 2, 3], "u4")))
    show((n, "wide 64"), lambda: u(2 ** 52, A([2 ** 50, 3]))); show((n, "lowest"), lambda: u(A([-128], "i1"), A([-128, 0], "i1")))
    show((n, "scalars"), lambda: u(np.int64(2 ** 62), np.int64(2 ** 61 * 3))); show((n, "big"), lambda: u(2 ** 70, 2 ** 65))

# np.clip's out= as a tuple; an array of no dimensions takes no sequence
show("clip", lambda: np.clip([1, 5], 0, 2, out=(None,))); show("clip two", lambda: np.clip([1, 5], 0, 2, out=(None, None)))
show("clip out", lambda: np.clip([1, 5], 0, 2, out=(np.zeros(2, int),))); show("clip where", lambda: np.clip([1, 5], 0, 2, out=(np.full(2, 9),), where=[True, False]))


def store(a, i, v):
    a[i] = v
    return a


for a in (A(5), A(True), A(2.5), A([1, 2]), A("ab"), A(None)):
    for v in ([0], [[0]], [], [0, 1], (3,), A([4]), A([[4]]), A(4), 7):
        show(("store", repr(a), repr(v)), lambda: store(a.copy(), Ellipsis if a.ndim == 0 else (0, Ellipsis), v))
        show(("store ()", repr(a), repr(v)), lambda: store(a.copy(), () if a.ndim == 0 else (0,), v))


# the first review's: the order of the sums over every axis, the result's order in memory, out= larger than one, errors
def order(f):
    r = f()
    return [s for s, n in zip(r.strides, r.shape) if n > 1], r.ravel(order="K").tolist()


rng = np.random.default_rng(7)
for dt in ("f8", "f4", "c16", "c8"):
    for t in range(12):
        n, m = int(rng.integers(5, 300)), int(rng.integers(1, 4))
        a = (rng.standard_normal((n, m)) * 10.0 ** rng.integers(-3, 16, (n, m))).astype(dt)
        a = a * (1 + 0.5j) if dt[0] == "c" else a
        a = np.asfortranarray(a) if t % 3 == 0 else a[::-1] if t % 3 == 1 else a
        ind = rng.integers(0, n, int(rng.integers(1, 6))).tolist()
        for u in (np.add, np.multiply, np.maximum):
            show("order %s %d %s" % (dt, t, u.__name__), lambda: order(lambda: u.reduceat(a, ind)))
            show("order %s %d %s, axis 1" % (dt, t, u.__name__), lambda: order(lambda: u.reduceat(a.T, ind, 1)))
for ax in (0, 1, 2):
    for o in "CF":
        for perm in ((0, 1, 2), (2, 0, 1), (1, 0, 2)):
            a = A(np.arange(24.0).reshape(2, 3, 4), order=o).transpose(perm)
            show("in memory %d %s %s" % (ax, o, perm), lambda: order(lambda: np.add.reduceat(a, [0, 1], ax)))
show("sum of -0.0", lambda: np.signbit(np.add.reduceat(np.full(9, -0.0), [0, 3])))
for a, ind, ax, shapes in ((A([1, 2, 3]), [0], 0, ((2,), (4,))), (A([[3], [6]]), [0], 0, ((1, 2), (2, 1), (2, 3))),
                           (A([[3], [6]]), [0, 1], 0, ((2, 2), (1, 1))), (np.arange(6).reshape(2, 3), [0], 0, ((2, 3),)),
                           (np.arange(6).reshape(2, 3), [0, 1], 1, ((2, 2),))):
    for s in shapes:
        for d in ("i8", "f8", "i4"):
            show("out %s %s %d %s %s" % (a.shape, ind, ax, s, d), lambda: np.add.reduceat(a, ind, ax, out=np.full(s, 9, d)))
for x in ([1.0, 0.0, 6.0, 2.0], [1e308] * 4, [np.inf, -np.inf, 1, 2]):
    for u in (np.divide, np.add, np.multiply):
        o = np.full(2, 77.0)
        with np.errstate(all="raise"):
            show("raise %s %s" % (u.__name__, x), lambda: u.reduceat(A(x), [0, 2], out=o))
        show("  out", lambda: o)
for x in (A([1, 2], object), A([1, 2])):
    for m in (lambda o: np.equal.reduceat(x, [0], out=o), lambda o: np.less.reduceat(x, [0], out=o)):
        show("compare %s" % x.dtype, lambda: m(np.zeros(1, bool)))
for u in (np.gcd, np.lcm, np.left_shift, np.add):
    for a, b in ((A([6]), 1.5), (A([6]), 2), (A([True]), True), (A([6]), A([], "u8"))):
        show("at nothing %s %s %r" % (u.__name__, a.dtype, b), lambda: (u.at(a, [], b), a)[1])
for a, b in ((2**53 + 1, 3), (2**53 + 1, 0), (2**63 - 1, 7), (-2**53 - 1, 6), (2**53 + 1, A([3, 9])), (2**53 + 1, A([3], "u8")),
             (2**63 - 1, A([7, 0], "i1")), (2**64 - 1, A([7], "u1")), (2**60 + 1, A([7], "i4")), (2**64, 3), (2**53 + 1, 2.5)):
    show("large gcd %r %r" % (a, b), lambda: np.gcd(a, b))
    show("large gcd %r %r, turned" % (a, b), lambda: np.gcd(b, a))
    if type(b) is int and b == 0 or isinstance(b, np.ndarray) and b.dtype.itemsize < 8:
        show("large lcm %r %r" % (a, b), lambda: np.lcm(a, b))
for a in (123456789012345678, 2**53 + 1, 2**63 - 1, -2**63, 5):
    for b in (10**20, 2**63, 2**64 - 1, 2**64, -2**63 - 1, -10**20):
        for f in (np.gcd, np.lcm):
            show("too large %s %r %r" % (f.__name__, a, b), lambda: f(a, b))
            show("too large %s %r %r" % (f.__name__, b, a), lambda: f(b, a))
for u in (np.less, np.equal, np.not_equal):
    for d in (bool, object):
        show("compare objects %s %s" % (u.__name__, d.__name__), lambda: u.reduceat(A([1, 2, 3], object), [0, 1], dtype=d))
for u in (np.logical_and, np.less):
    show("longer out %s" % u.__name__, lambda: u.reduceat([1, 2], [0], out=np.full(4, True)))
for x, d in (([2**32, 2**32 - 1, 3], "i8"), ([2**40, 3, 5**20], "i8"), ([2**32, 2**32 - 1, 3], "u8"), ([6, 4], "i4")):
    for i in (1, 3, 2**20):
        show("lcm.reduce from %d %s" % (i, x), lambda: np.lcm.reduce(A(x, d), initial=i))
x = np.zeros(2, int)
for o in ((x,), ((x,),), (...,), (x, x), [x], (None,)):
    for lo, hi in ((None, None), (1, 2)):
        show("clip out %r" % (o,), lambda: np.clip(A([0, 3]), lo, hi, out=o))
        x[:] = 0
import io
for f in (lambda: np.fromfile(io.TextIOWrapper(io.BytesIO(b"abc")), "u1"), lambda: A([1]).tofile(io.TextIOWrapper(io.BytesIO()))):
    show("text wrapper", f)
