# The Mathieu functions of scipy.special (engine/algo-mathieu-mathieu).  The lines before "Sagebrush" are SciPy 1.18.1's: this
# program run by CPython writes them.  Those after it are what SciPy gets wrong or hasn't, against values from the differential equation,
# integrated with 360 bits, and LAPACK's eigenvalues; there CPython stops.
import random
import numpy as np
import scipy.special as s

_print = print


def print(*what):  # (no blanks at the ends of lines)
    _print("\n".join(line.rstrip() for line in " ".join(map(str, what)).split("\n")))



def show(tag, v):
    if isinstance(v, tuple):
        for i, a in enumerate(v):
            show("%s[%d]" % (tag, i), a)
    else:
        a = np.asarray(v)
        print(tag, type(v).__name__, a.dtype, a.shape, " ".join("%.9g" % x for x in a.ravel().tolist()))


def said(tag, f):
    try:
        show(tag, f())
    except Exception as e:
        print(tag, type(e).__name__, e)


m, q = np.arange(1, 6), np.array([[0.3], [7.0], [15.0]])
show("a", s.mathieu_a(m, q))
show("b", s.mathieu_b(m, q))
show("a at q < 0", s.mathieu_a([0, 1, 2], -5.0))
show("cem", s.mathieu_cem(m, q, 33.0))
show("sem", s.mathieu_sem(m, -q, 200.0))
for name in ("mathieu_modcem1", "mathieu_modcem2", "mathieu_modsem1", "mathieu_modsem2"):
    show(name, getattr(s, name)(3, [4.0, 9.0], [[-0.7], [0.4], [1.9]]))
show("even_coef", s.mathieu_even_coef(2, 5.0))
show("odd_coef", s.mathieu_odd_coef(7, 5.0)[:20])
print([[f(k, x).shape for x in (0, 0.5, 1.5, 100, 500)] for f in (s.mathieu_even_coef, s.mathieu_odd_coef) for k in (1, 6, 50)])
# types and shapes
show("float32", s.mathieu_a(np.float32([1, 2]), np.float32(2)))
show("int8", s.mathieu_a(np.int8([1, 2]), 2))
show("bools", s.mathieu_a(np.array([True]), 2))
show("ints", s.mathieu_a([1, 2], 2))
show("large int", s.mathieu_a(10 ** 30, np.nan))
show("empty", s.mathieu_cem([], 1.0, 2.0))
show("strided", s.mathieu_a(np.arange(8)[::-3], np.asfortranarray(np.ones((2, 3)))))
r = np.array([1.0, 2.0])
r.flags.writeable = False
show("read-only", s.mathieu_sem(r, 1.0, r))
# outside the domain
show("nan", s.mathieu_a([1.5, -1, np.nan, np.inf, 1, 1], [1, 1, 1, 1, np.nan, np.inf]))
show("b_0", s.mathieu_b(0, 1.0))
show("se_0", s.mathieu_sem(0, 1.0, [20.0, np.nan]))
show("q < 0", s.mathieu_modcem1(1, -1.0, 0.5))
# out=, where=, dtype=
o = np.zeros(3)
print(s.mathieu_a([1, 2, 3], 2.0, out=o, where=[True, False, True]) is o, o.round(9).tolist())
show("out", s.mathieu_cem(1, 2.0, 3.0, out=(np.zeros(2), None)))
show("dtype", s.mathieu_a(1, 2.0, dtype="f4"))
said("out short", lambda: s.mathieu_a([[1], [2]], [1, 2, 3], out=o))
said("out int", lambda: s.mathieu_a(1, 2.0, out=np.zeros(1, int)))
said("one", lambda: s.mathieu_a(1))
said("two", lambda: s.mathieu_cem(1, 2))
said("shapes", lambda: s.mathieu_cem([1, 2], [1, 2, 3], 2))
said("complex", lambda: s.mathieu_a(1j, 1))
said("word", lambda: s.mathieu_a(1, 2, foo=3))
for k, x in [(-1, 1), (1.5, 1), (0, 1), (1, -1), ([1], 1), (1, None), ("a", 1), (np.inf, 1), (1, np.nan)]:
    said("coef %r %r" % (k, x), lambda: (s.mathieu_even_coef if k != 0 else s.mathieu_odd_coef)(k, x))

try:
    import _algos, _skltree
except ImportError:
    raise SystemExit
print("Sagebrush")


def right(tag, got, want):
    # (a value next to 0 beside its derivative: against the larger one)
    got, want = np.atleast_1d(got), np.atleast_1d(want)
    print(tag, bool(np.all(np.abs(got - want) <= 1e-15 * np.maximum(np.abs(want), 1e-3 * np.abs(want).max()))) or (got.tolist(), want.tolist()))


# another order's value in SciPy: a_5(21) = 14.99, a_4(7175.5) = -13507; NaN: se_30(30 degrees)
right("a_5(21)", s.mathieu_a(5, 21), 37.462613226028196)
right("a_21, a_4", s.mathieu_a([21, 4], [99.344, 7175.51697829248]), [452.4051131483401, -12836.6033008503])
right("ce_5", s.mathieu_cem(5, 21, 30), [0.9497649381548634, -1.52346651569171])
right("se_30", s.mathieu_sem(30, 2500, 30), [0.0007855430447366046, 0.036555065770643935])
right("Mc_5", s.mathieu_modcem1(5, 21, 0) + s.mathieu_modcem2(5, 21, 0), [0.5068903002059089, 0, -0.23684950738550653, 1.2559320470503654])
# no digit left in SciPy: -8.4e-9
right("Ms_10", s.mathieu_modsem1(10, 0.005, 2.5), [5.954151699454498e-11, 5.934038775123841e-10])
right("Ms_3", s.mathieu_modsem1(3, 50, -0.7) + s.mathieu_modsem2(3, 50, -0.7), [-0.076163883712104, -2.95889996085821, 0.18614595217709537, -1.1269451815417209])
# orders and |q| beyond 10,000 and 1e8, the limits of an earlier version
right("b_200001", s.mathieu_b(200_001, 1e8), 40000524999.99415)
right("a_3(1e10)", s.mathieu_a(3, 1e10), -19998600006.250027)
# float32 (SciPy: NaN), zeros by symmetry, the limits at q = 0 (SciPy: -1e300 and 0 for the second kind)
show("float32", s.mathieu_cem(np.float32([1, 5]), 5.0, 1.0))
print("zeros", s.mathieu_cem(1, 5.0, [90, 270])[0].tolist(), s.mathieu_sem(2, 5.0, [180, -90])[0].tolist())
for f in (s.mathieu_modcem1, s.mathieu_modcem2):
    show("q = 0", f([0, 1, 4, 1], 0.0, [0.5, 0.5, -0.5, np.nan]))
near = s.mathieu_modcem2([0, 1], 1e-240, 0.5)
print("near 0", bool(near[0][1] < -1e119 and near[1][1] > 1e119 and abs(near[1][0] - 2 / np.pi) < 1e-15))
# (SciPy ends the program at these two)
show("q nan, inf", s.mathieu_cem(5, [np.nan, np.inf, 1.0], 0.0))
show("x inf", s.mathieu_modcem1(1, 1.0, [np.inf, -np.inf]))
# coefficients beyond SciPy's 251: the sum of their squares is 1 (DLMF 28.4.10), and the function at 0 is their sum
c = s.mathieu_odd_coef(601, 9e4), s.mathieu_even_coef(601, 9e4)
print(c[0].size > 251, abs(float(c[0] @ c[0]) - 1) < 1e-14, abs(float(c[1].sum()) - s.mathieu_cem(601, 9e4, 0)[0]) < 1e-13)
# what can't be right is refused, and not computed where where= leaves it out
for f, a in [(s.mathieu_a, (2 ** 26 + 1, 1.0)), (s.mathieu_a, (1, [1.0, 1e15])), (s.mathieu_modcem1, (0, 1.0, [1.0, 30.0])), (s.mathieu_modsem1, (1, 1e-260, 1.0)),
             (s.mathieu_even_coef, (1e8, 1.0)), (s.mathieu_odd_coef, (1, 1e15))]:
    said("refused", lambda: f(*a))
show("left out", s.mathieu_modcem1(0, 1.0, [1.0, 30.0], out=(np.zeros(2), np.zeros(2)), where=[True, False]))
# 40,000 values of 60 mixed pairs, each pair solved once, are those asked for one by one
rnd = random.Random(1)
n = 40000
M, Q, x = np.array([float(rnd.randrange(12)) for _ in range(n)]), np.array([rnd.randrange(5) * 7.5 for _ in range(n)]), np.array([rnd.uniform(-99, 99) for _ in range(n)])
w = s.mathieu_cem(M, Q, x)
print("grouped", all((w[0][i], w[1][i]) == s.mathieu_cem(M[i], Q[i], x[i]) for i in range(0, n, 997)))

# the kernel's `need`: each call under the least bound that admits it
late = 0
for which, order, param, count in [(0, 90000, 1e7, 9), (1, 3, 1e9, 9), (2, 40000, 1e6, 9), (3, 2, 1e9, 9), (2, 5, 9.0, 20000), (4, 18745, 3048499.93, 4), (7, 3285, 7489953.46, 2),
                                  (6, 10063, 70313182.5, 2), (5, 30, 1e5, 4), (4, 700, 1e4, 40)]:
    m, q, x = np.full(count, float(order)), np.full(count, param), np.linspace(0.1, 1.1, count) if which > 1 else None
    size, numbers = (count, count, count if which > 1 else 0), (which, float(order), param)
    lo, hi = 1 << 16, 1 << 30
    while hi - lo > 1 << 14:
        mid = (lo + hi) // 2
        _skltree._test_bound(mid)
        try:
            _algos.room("mathieu", "mathieu", size, numbers)
            hi = mid
        except MemoryError:
            lo = mid
    _skltree._test_bound(hi)
    try:
        _algos.call("mathieu", "mathieu", (m, q, x), numbers)
    except MemoryError:
        late += 1
_skltree._test_bound(None)
print("refused after the start:", late)
