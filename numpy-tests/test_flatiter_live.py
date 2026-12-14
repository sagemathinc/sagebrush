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
for k, vals in ROWS.items():
    print(k, "|", "; ".join(vals))
