# scipy.special's elliprc, elliprd, elliprf, elliprg and elliprj (engine/algo-elliptic-carlson), and ellipkinc and ellipeinc
# where they ask the same kernel.  elliptic_carlson.expected is SciPy 1.18.1's output for the first part, and
# for the second, where SciPy is wrong or has no value, mpmath's values rounded to double (1200 bits).
import numpy as np
from scipy import special

FUNCTIONS = [("elliprc", 2), ("elliprd", 3), ("elliprf", 3), ("elliprg", 3), ("elliprj", 4)]
inf, nan = float("inf"), float("nan")

# The kernel's `need`: at the least memory with which a call may start, it must also end.  Before all else, and each
# call larger than those before, so that no memory of theirs is there to take.
import _algos, _skltree
late = 0
for trial, n in enumerate([1, 2] + [25000 * i for i in range(1, 11)]):
    which = trial % 5 if n > 2 else 4
    k, wide = FUNCTIONS[which][1], trial % 2 == 0 or n <= 2
    if n <= 2:  # (the most digits: one argument far below the others, next to the cut)
        arrays = [np.array([v] * n) for v in (3.0, 1.0, 2.0, 1e-150, 1e-200, 1.0, -1e-9, 1e-150)]
    else:
        arrays = [np.full(n, nan if wide else j + 1.0) for j in range(k * (2 if wide else 1))]
    low, high = 0, 1 << 28
    while high - low > 4096:
        middle = (low + high) // 2
        _skltree._test_bound(middle)
        try:
            _algos.room("elliptic", "carlson", [a.size for a in arrays], (which, wide, n))
            high = middle
        except MemoryError:
            low = middle
    _skltree._test_bound(high)
    try:
        _algos.call("elliptic", "carlson", arrays, (which, wide, n))
    except MemoryError:
        late += 1
    finally:
        _skltree._test_bound(None)


def text(x):
    a = np.asarray(x)
    one = lambda v: "%.11g" % (float(v) + 0.0)
    if a.dtype.kind == "c":
        values = [one(z.real) + "," + one(z.imag) for z in a.ravel()]
    else:
        values = [one(v) for v in a.ravel()]
    return " ".join([type(x).__name__, str(a.dtype), str(a.shape)] + values)


def show(tag, f):
    try:
        print(tag, text(f()))
    except Exception as e:
        print(tag, type(e).__name__, str(e).rstrip())


for name, k in FUNCTIONS:
    f = getattr(special, name)
    base = np.array([0.5, 1.0, 2.0, 3.5, 7.0, 1000.0])
    A = [base * (j + 1) for j in range(k)]
    C = [np.array([1 + 2j, 0.5 - 1j, 3j]) * (j + 1) for j in range(k)]
    fixed = [a.copy() for a in A]
    for a in fixed:
        a.setflags(write=False)
    show(name, lambda: f(*A))
    show(name + " complex", lambda: f(*C) if name != "elliprj" else f(*[abs(c.real) + 1j * c.imag for c in C]))
    show(name + " numbers", lambda: f(*range(1, k + 1)))
    show(name + " lists", lambda: f(*[a.tolist() for a in A]))
    show(name + " integers", lambda: f(*[np.arange(1, 4)] * k))
    show(name + " int16", lambda: f(*[np.array([1, 2], np.int16)] * k))
    show(name + " float32", lambda: f(*[a.astype(np.float32) for a in A]))
    show(name + " complex64", lambda: f(np.complex64(1 + 1j), *[0.3] * (k - 1)))
    show(name + " booleans", lambda: f(*[np.array([True])] * k))
    show(name + " read-only", lambda: f(*fixed))
    show(name + " steps", lambda: f(*[a[::-2] for a in A]))
    show(name + " broadcast", lambda: f(A[0][:3, None], *[A[1][:2]] * (k - 1)))
    show(name + " empty", lambda: f(*[[]] * k))
    show(name + " one row", lambda: f(*[[1.5]] * k))
    show(name + " zero", lambda: f(0.0, *[2.0] * (k - 1)))
    show(name + " two zeros", lambda: f(0.0, 0.0, *[2.0] * (k - 2)))
    show(name + " last zero", lambda: f(*[2.0] * (k - 1), 0.0))
    show(name + " negative", lambda: f(-1.0, *[2.0] * (k - 1)))
    show(name + " last negative", lambda: f(*[2.0] * (k - 1), -1.0))
    show(name + " nan", lambda: f(nan, *[2.0] * (k - 1)))
    show(name + " infinite", lambda: f(inf, *[2.0] * (k - 1)))
    show(name + " last infinite", lambda: f(*[2.0] * (k - 1), inf))
    show(name + " complex infinite", lambda: f(*[1 + 1j] * (k - 1), complex(0, inf)))
    show(name + " complex on the cut", lambda: f(-1 + 0j, *[2.0] * (k - 1)))
    show(name + " complex two zeros", lambda: f(0j, 0j, *[2 + 0j] * (k - 2)))
    show(name + " complex last zero", lambda: f(*[2j] * (k - 1), 0j))
    show(name + " out", lambda: f(*A, out=np.zeros(6, np.float32)))
    out = np.zeros(6)
    show(name + " out itself", lambda: np.array([f(*A, out) is out, bool(out.all())]) + 0)
    show(name + " where", lambda: f(*A, where=base > 2, out=np.full(6, 9.0)))
    show(name + " dtype", lambda: f(*A, dtype=np.float32))
    show(name + " out of integers", lambda: f(*A, out=np.zeros(6, int)))
    show(name + " out of another shape", lambda: f(*A, out=np.zeros(3)))
    show(name + " shapes", lambda: f(A[0], *[A[1][:4]] * (k - 1)))
    show(name + " text", lambda: f("a", *[1] * (k - 1)))
    show(name + " too few", lambda: f(1.0))
    show(name + " no such option", lambda: f(*A, foo=1))
show("on the cut, two zeros", lambda: special.elliprg([0j, 0j], 0j, [complex(-4, 0.0), complex(-4, -0.0)]))
show("elliprd infinite, last zero", lambda: special.elliprd(complex(0, inf), 1, 0j))
show("elliprj two zeros, infinite", lambda: special.elliprj(0j, 0j, 1, complex(0, inf)))
show("elliprj outside its domain", lambda: special.elliprj(-1 + 2j, 3j, -2 - 1j, 1 - 1j))
show("ellipkinc", lambda: special.ellipkinc([0.5, 1.5, -20.0, inf, 1.0], [0.3, -4.0, 0.99, 0.5, 2.0]))
show("ellipeinc", lambda: special.ellipeinc([0.5, 1.5, -20.0, inf, 1.0], [0.3, -4.0, 0.99, 0.5, 2.0]))
print("--")

# out= and where=: what a refused call leaves in out
for tag, make in [("where int", lambda: dict(where=np.array([1, 0]))), ("where float", lambda: dict(where=np.array([1.0, 0.0]))), ("where int8", lambda: dict(where=np.int8([1, 0]))),
                  ("where bool", lambda: dict(where=np.array([True, False]))), ("where list", lambda: dict(where=[1, 0])), ("where 3", lambda: dict(where=np.array([True] * 3)))]:
    for name, k in FUNCTIONS:
        a = np.array([88.0, 99.0])
        show(name + " " + tag, lambda: getattr(special, name)(*[1.0, 2.0, 3.0, 4.0][:k], out=a, **make()))
        print("left", text(a))
for name, k in FUNCTIONS:
    show(name + " out=...", lambda: getattr(special, name)(*[1.0, 2.0, 3.0, 4.0][:k], out=...))
    show(name + " ... in its place", lambda: getattr(special, name)(*[1.0, 2.0, 3.0, 4.0][:k], ...))
print("--")

# (at the ends of the doubles, on Carlson's conditions, and to the last bit)
ROWS = [
    ("elliprc", 0.0, 5e-324), ("elliprc", 5e-324, -2.0), ("elliprc", 0.3, 0.7), ("elliprc", 1.7, -0.3),
    ("elliprd", 0.0, 1e300, 5e-324), ("elliprd", 1.5, 2.25, 7.0), ("elliprd", 0.1, 30.0, 0.007),
    ("elliprf", 0.0, 1.0, 5e-324), ("elliprf", 0.0, 1e-300, 1e-300), ("elliprf", 1.5, 2.25, 7.0), ("elliprf", 1.0, 1e200, 1e-200),
    ("elliprg", 1.0, 1e300, 1e300), ("elliprg", 0.0, 5e-324, 5e-324), ("elliprg", 1.5, 2.25, 7.0),
    ("elliprj", 0.0, 1.0, 5e-324, 1.0), ("elliprj", 1.0, 1e-300, 1e-300, 1.0), ("elliprj", 1.5, 2.25, 7.0, 3.5),
    ("elliprj", 0j, 1 + 0j, 1 + 0j, 1j), ("elliprj", 0.5 + 0j, 2 + 0j, 3 + 0j, -2 + 1j),
    ("elliprf", -3 + 1j, -1 + 2j, -0.5 + 0.25j), ("elliprg", -3 + 1j, 2.5 + 0j, -1 + 1e-9j),
    ("ellipkinc", 1e300, 0.5), ("ellipkinc", 1.5707963267948966, 1 - 2.0 ** -53), ("ellipkinc", 4.71238898038469, 1 - 2.0 ** -40),
    ("ellipeinc", -1e20, -3.0), ("ellipeinc", 1e20, 1.0),
]
for name, *args in ROWS:
    r = getattr(special, name)(*args)
    print(name, args, r.real.hex(), *([r.imag.hex()] if isinstance(r, complex) else []))

for f in (lambda: special.elliprg([1j, -1 + 0j], 0j, 1 + 0j), lambda: special.elliprf(1.0, 2.0, 3.0, casting="safe")):
    try:
        f()
    except NotImplementedError as e:
        print("NotImplementedError", e)

print("refused after the start:", late)
