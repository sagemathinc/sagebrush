# A kept a.flat reads its array live, as NumPy's flatiter (#14816): np.asarray, np.array, copy, __array__, base,
# comparisons, ufuncs and other functions on it, and iteration with a write between steps, for C-ordered and other
# layouts, number, string and object dtypes. An item read through .flat with a slice or Ellipsis is a copy on every
# layout (#14818). Item access through a kept .flat of a large non-C array costs what the key touches (#14819).
import time
import numpy as np


def T23():
    return np.arange(1, 7).reshape(2, 3).T


def C23():
    return np.arange(1, 7).reshape(2, 3)


def F23():
    return np.asfortranarray(np.arange(1.0, 7.0).reshape(2, 3))


def str_T():
    return np.array([["a", "bb", "c"], ["dd", "e", "ff"]]).T


def obj_T():
    return np.array([[1, "x", 2.5], [None, 3, "y"]], dtype=object).T


# (one row per case, its result for each layout: a row fails where any layout's does)
ROWS = {}


def row(key, lab, *vals):
    ROWS.setdefault(key, []).append(lab + ": " + " ".join(str(v) for v in vals))


def first(a, v):
    a[(0,) * a.ndim] = v


LAYOUTS = [("T", T23, 99), ("C", C23, 99), ("F", F23, 9.5), ("rev", lambda: C23()[:, ::-1], 99),
           ("step", lambda: np.arange(1, 13)[::2], 99), ("cplx T", lambda: (C23() + 1j).T, 9 - 2j),
           ("bool T", lambda: (C23() % 2 == 0).T, True), ("str T", str_T, "zz"), ("obj T", obj_T, "q")]

# (the issue's repro)
a = np.arange(6).reshape(2, 3).T
f = a.flat
a[0, 0] = 99
print("repro", np.asarray(f).tolist(), repr(np.asarray(f)))

# (whole-object reads after the array is written: each sees the write)
READS = [
    ("asarray", lambda f, a: np.asarray(f).tolist()),
    ("array", lambda f, a: np.array(f).tolist()),
    ("copy", lambda f, a: f.copy().tolist()),
    ("__array__", lambda f, a: f.__array__().tolist()),
    ("asanyarray", lambda f, a: np.asanyarray(f).tolist()),
    ("np.copy", lambda f, a: np.copy(f).tolist()),
    ("base", lambda f, a: f.base is a),
    ("eq first", lambda f, a: (f == a[(0,) * a.ndim]).tolist()),
    ("concatenate", lambda f, a: np.concatenate([f, f]).tolist()),
    ("asarray is f", lambda f, a: np.asarray(f) is f),
]
NUMERIC = [
    ("array of list", lambda f, a: np.array([f]).tolist()),
    ("add", lambda f, a: np.add(f, 1).tolist()),
    ("sum", lambda f, a: str(np.sum(f))),
    ("max", lambda f, a: str(np.max(np.real(f)))),
    ("sort", lambda f, a: np.sort(np.real(f)).tolist()),
    ("cumsum", lambda f, a: np.cumsum(f).tolist()),
    ("dot", lambda f, a: str(np.dot(f, f))),
    ("where", lambda f, a: np.where(f, 1, 0).tolist()),
    ("ravel", lambda f, a: np.ravel(f).tolist()),
    ("tile", lambda f, a: np.tile(f, 2).tolist()),
    ("argsort", lambda f, a: np.argsort(np.real(f), kind="stable").tolist()),
    ("linalg norm", lambda f, a: str(np.linalg.norm(f))),
    ("histogram", lambda f, a: np.histogram(np.real(f) * 1.0, 3)[0].tolist()),
]
for lab, mk, v in LAYOUTS:
    num = not lab.startswith(("str", "obj"))
    for name, op in READS + (NUMERIC if num else []):
        a = mk()
        f = a.flat
        first(a, v)
        try:
            row("read " + name, lab, op(f, a))
        except Exception as e:
            row("read " + name, lab, type(e).__name__)

# (a copy taken from a kept .flat keeps its values after a later write to the array; NumPy's asarray/__array__ of
# a C-ordered array's flatiter are views of it, a non-C one's copies)
for lab, mk, v in LAYOUTS[:6]:
    for name, op in [("asarray", np.asarray), ("copy", lambda f: f.copy()), ("__array__", lambda f: f.__array__()),
                     ("slice", lambda f: f[:]), ("ravel", np.ravel)]:
        a = mk()
        f = a.flat
        first(a, v)
        r = op(f)
        a[...] = 0
        row("after " + name, lab, r.tolist(), r.flags.writeable)

# (iteration reads each item as it reaches it)
for lab, mk, v in LAYOUTS:
    a = mk()
    f = a.flat
    it = iter(f)
    v0 = next(it)
    a[...] = v
    row("iter live", lab, str(v0), str(next(it)), str(next(it)))

# (an item read with a slice or Ellipsis key is a copy, of a C-ordered array too (#14818); list, mask and array keys
# already copy)
for lab, mk, v in LAYOUTS:
    for kl, key in [("slice", slice(0, 2)), ("ellipsis", Ellipsis), ("step", slice(None, None, -2))]:
        a = mk()
        r = a.flat[key]
        r[0] = r[1]
        row("item copy " + kl, lab, a.tolist(), r.tolist())
a = np.arange(12.).reshape(3, 4)
r = a.flat[0:2]
r[0] = r[1]
print("item copy 14818", a[0, 0])

# (#14819: 2,000 int reads and writes through a kept .flat of a 10^6-element transposed array, well under a second)
a = np.arange(10**6, dtype=float).reshape(1000, 1000).T
f = a.flat
t0 = time.perf_counter()
s = 0.0
for i in range(0, a.size, 500):
    s += f[i]
    f[i] = -1.0
dt = time.perf_counter() - t0
print("timing", s, a[0, 0], a[500, 0], dt < 1.0)

# (#14829: a kept .flat read live wherever it is consumed: nested in a list, in an index tuple, as an assigned value or
# a part setter's; stored as itself into an object array; its slice bounds read once; float32 bits kept; the keys
# NumPy's flatiter refuses to assign through refused; np.array/np.asarray(copy=True)/np.copy as its __array__; a NumPy
# integer scalar key costing what an int key does)
HOLD = [
    # (an object array nested in a list is refused here on master too: not this program's)
    ("nested array", lambda f, a: np.array([[f]]).tolist() if a.dtype != object else "-"),
    ("nested concatenate", lambda f, a: np.concatenate([[f], [f]]).tolist() if a.dtype != object else "-"),
    ("index tuple", lambda f, a: np.arange(a.size)[f, ].tolist() if a.dtype.kind in "iu" else "-"),
    ("assign list", lambda f, a: (lambda b: (b.__setitem__(slice(None), [f]), b.tolist())[1])(np.zeros((1, a.size), a.dtype))),
    ("asarray copy=True", lambda f, a: (lambda r: (r.tolist(), r.flags.writeable, r.base is None))(np.asarray(f, copy=True))),
    ("array", lambda f, a: (lambda r: (r.flags.writeable, r.base is None))(np.array(f))),
    ("np.copy flags", lambda f, a: (lambda r: (r.flags.writeable, r.base is None))(np.copy(f))),
    ("array float", lambda f, a: (lambda r: (r.flags.writeable, r.base is None))(np.array(f, dtype=float)) if a.dtype.kind in "iufb" else "-"),
]
for lab, mk, v in LAYOUTS:
    for name, op in HOLD:
        a = mk()
        f = a.flat
        first(a, v)
        try:
            row("hold " + name, lab, op(f, a))
        except Exception as e:
            row("hold " + name, lab, type(e).__name__)
for lab, mk in [("T", lambda: np.arange(4).reshape(2, 2).T), ("C", lambda: np.arange(4).reshape(2, 2))]:
    a = mk()
    f = a.flat
    a[0, 0] = 3
    row("hold index tuple small", lab, np.arange(10, 14)[f, ].tolist())
    b = np.zeros((1, a.size), int)
    b[:, f] = 5
    z = np.zeros(a.size, complex)
    z.imag = f
    w = np.zeros(a.size, complex)
    w.real = f
    row("hold part setters", lab, b.tolist(), z.tolist(), w.tolist())
    o = np.array([None], object)
    o[0] = f
    p = np.array([None], object)
    p.fill(f)
    q = np.array([None], object)
    q.flat[0] = f
    row("hold object identity", lab, o[0] is f, p[0] is f, q[0] is f)
    o = np.array([None, None], object)
    s = o[1:]
    o[0] = s
    row("hold object view element", lab, o.flat[0] is s, o.flat[(0,)] is s)
    it = iter([1, 2])
    I = type("I", (), {"__index__": lambda self: next(it)})
    row("hold slice bounds once", lab, f[I():].tolist())
    x = np.arange(4)
    r = np.asarray(x.flat, copy=True)
    x[0] = 8
    row("hold asarray copy=True aliasing", lab, r.tolist())
    for key in [True, False, None, (), (Ellipsis,), (None,), np.True_, (True,), [True, False]]:
        a = mk()
        try:
            a.flat[key] = 9
            out = a.tolist()
        except Exception as e:
            out = type(e).__name__ + " " + str(e)
        row("hold set key " + repr(key), lab, out)
x = np.frombuffer(bytes.fromhex("0100807f" * 2), np.float32)[::-1]
print("hold float32 bits", x.flat[:].tobytes().hex(), x.flat[...].tobytes().hex(), x.flat[np.array([0, 1])].tobytes().hex(),
      x.flat[[0, 1]].tobytes().hex(), np.asarray(x.flat).tobytes().hex(), x.flat[1:].tobytes().hex())
# (a NumPy integer scalar key, alone or in a list, reads one element of a large non-C array: 200 reads well under 0.2 s)
f = np.arange(250000, dtype=float)[::-1].flat
t0 = time.perf_counter()
s = 0.0
for i in range(100):
    s += f[np.int64(i)] + f[[np.int64(i)]][0]
    f[np.int64(i)] = 1.0
print("hold int64 key timing", s, time.perf_counter() - t0 < 0.2)
for k, vals in ROWS.items():
    print(k, "|", "; ".join(vals))

# (#14831: a write through a kept .flat takes the array's writeable flag as it is now; #14832: a sequence into one
# item through a C-ordered array's .flat refused as through any other; #14839: an ndmin no C int holds refused)
for src in ["a = np.arange(4); f = a.flat; a.flags.writeable = False; f[0] = 9",
            "a = np.arange(4).reshape(2, 2).T; f = a.flat; a.flags.writeable = False; f[1:3] = 9",
            "a = np.arange(4); a.flags.writeable = False; f = a.flat; a.flags.writeable = True; f[0] = 9",
            "a = np.arange(4); a.flat[0] = [7]", "a = np.arange(4); a.flat[0] = np.array([7])", "a = np.arange(4); a.flat[0] = (7,)",
            "a = np.array(['a', 'b']); a.flat[0] = ['x']", "a = np.arange(4.); a.flat[[0]] = [7]",
            "a = np.array([1], ndmin=-(2**32))", "a = np.array([1], ndmin=2**31)", "a = np.array([1], ndmin=2**63)", "a = np.array([1], ndmin=-1)"]:
    ns = dict(np=np)
    try:
        exec(src, ns)
        out = ns["a"].tolist()
    except Exception as e:
        out = type(e).__name__ + " " + str(e)
    print("backlog", src, "|", out)

# (#14829 round 2: a kept .flat in an index tuple (or list) of another .flat, the destination not C-contiguous, read
# live before the items the key reads, or assigns and writes back, are picked; read and assigned)
for src in ["a = np.ones((2, 3), int).T; idx = np.array([[1, 2], [3, 4]]).T.flat; r = a.flat[idx,]",
            "a = np.ones((2, 3), int).T; idx = np.array([[1, 2], [3, 4]]).T.flat; a.flat[idx,] = 9; r = a",
            "a = np.arange(6).reshape(2, 3).T; idx = np.array([[0, 5], [3, 1]]).T.flat; r = a.flat[idx,]",
            "a = np.arange(6).reshape(2, 3).T; idx = np.array([[0, 5], [3, 1]]).T.flat; a.flat[idx,] = [7, 8, 9, 10]; r = a",
            "a = np.arange(6.)[::-1]; idx = np.array([[2, 4], [0, 1]]).T.flat; r = a.flat[idx,]",
            "a = np.arange(6.)[::-1]; idx = np.array([[2, 4], [0, 1]]).T.flat; a.flat[idx,] += 100; r = a",
            "a = np.array(['a', 'b', 'c', 'd']).reshape(2, 2).T; idx = np.array([[3, 1], [0, 2]]).T.flat; r = a.flat[idx,]",
            "a = np.array(['a', 'b', 'c', 'd']).reshape(2, 2).T; idx = np.array([[3, 1], [0, 2]]).T.flat; a.flat[idx,] = 'z'; r = a",
            "a = np.arange(6).reshape(2, 3).T; idx = np.array([[0, 5], [3, 1]]).T.flat; r = a.flat[[idx]]",
            "a = np.arange(6).reshape(2, 3).T; idx = np.array([[1, 2], [3, 4]]).T.flat; r = a.flat[idx]",
            "a = np.arange(6).reshape(2, 3).T; idx = np.array([[1, 2], [3, 4]]).T.flat; a.flat[idx] = -1; r = a"]:
    ns = dict(np=np)
    try:
        exec(src, ns)
        out = ns["r"].tolist()
    except Exception as e:
        out = type(e).__name__ + " " + str(e)
    print("flat key tuple", src, "|", out)

# A kept iterator as the source of unpacking, an object scatter and an ordered conversion.
def flat_reads():
    a = np.arange(4).reshape(2, 2).T
    f = a.flat
    a[1, 0] = 8
    w, x, y, z = f
    print("unpack", w, x, y, z)
    b = np.array([["a", "b"], ["c", "d"]], dtype=object).T
    g = b.flat
    b[0, 1] = "e"
    dst = np.empty(4, dtype=object)
    dst[[3, 1, 0, 2]] = g
    print("scatter", dst.tolist())
    print("ordered", np.asarray(g, order="F", copy=None).tolist())


try:
    flat_reads()
except Exception as e:
    print(type(e).__name__, str(e))


# Direct ufuncs pass the iterator itself to an override. Its comparison
# operator passes the live C-order array. Arithmetic has no flatiter slot.
class Override:
    def __array_ufunc__(self, ufunc, method, *args, **kw):
        x = args[1] if args[0] is self else args[0]
        return ufunc.__name__, x is f, np.asarray(x).tolist()


a = np.arange(4).reshape(2, 2).T
f = a.flat
a[1, 0] = 13
o = Override()
for case in (lambda: np.add(f, o), lambda: np.equal(o, f, where=True), lambda: f == o,
             lambda: f + o, lambda: o + f, lambda: np.negative(f).tolist(),
             lambda: np.add(f, 1).tolist(), lambda: np.cumsum(f).tolist()):
    try:
        print("flat dispatch", case())
    except Exception as e:
        print("flat dispatch", type(e).__name__)


# A retained reader and writer share a permuted array. Repetition and partial
# writes before a bad index must be visible through the reader immediately.
a = np.arange(6).reshape(2, 3).T
reader, writer = a.flat, a.flat
a[0, 0] = 42
writer[1::2] = [7, 8]
print("live repeat", reader[:].tolist())
try:
    writer[[2, 6]] = [9, 10]
except IndexError as e:
    print("live partial", type(e).__name__, reader[:].tolist())
