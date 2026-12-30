# scipy.special's Legendre functions and spherical harmonics, and MATLAB's legendre (engine/algo-legendre-legendre).
# The lines headed "scipy" are what SciPy 1.18.1 prints for the same calls (12 digits); those headed "true" are where SciPy
# is wrong or has nothing, from the definitions with mpmath.
import numpy as np
import scipy.special as sc

np.seterr(all="ignore")


def text(v):
    if isinstance(v, tuple):
        return "(" + ", ".join(text(p) for p in v) + ")"
    a = np.asarray(v)
    digits = 5 if a.dtype.char in "fF" else 12
    def one(z):
        if isinstance(z, complex):
            return one(z.real) + "," + one(z.imag)
        return format(0.0 if abs(z) < 1e-290 else z, f".{digits}g")
    return f"{a.dtype.char}{a.shape} " + " ".join(one(z) for z in a.ravel().tolist())


def show(tag, call):
    try:
        print(tag, call, "=", text(eval(call)))
    except Exception as e:
        print(tag, call, type(e).__name__ + ":", e)


x = np.array([0.1, 0.5, -0.9])
strided = np.arange(-9, 10) / 10
frozen = np.array([[0.2], [0.7]])
frozen.setflags(write=False)
for call in """sc.legendre_p(70, x, diff_n=2)
sc.legendre_p([1, 2, 60], 0.5, diff_n=1)
sc.legendre_p(3, np.float32([0.5, 0.6]), diff_n=1)
sc.legendre_p([2, -1], [0.5, float("nan")], diff_n=2)
sc.assoc_legendre_p(80, -7, strided[::3], norm=True, diff_n=2)
sc.assoc_legendre_p([[3], [4]], 2, [0.5, 1.5, 2], branch_cut=[2, 3, 3], diff_n=1)
sc.assoc_legendre_p(3, 1, [-1.5, 0.5, 1.5], branch_cut=3)
sc.assoc_legendre_p([0, 1, -2, 3], [0, 2, 0, 1], float("nan"), diff_n=1)
sc.sph_legendre_p(12, [3, -3, 13], [0.4, 1.4, 4], diff_n=2)
sc.sph_legendre_p(3, 1, np.float32(0.5))
sc.sph_harm_y(3, [-2, 1], 0.7, 2, diff_n=2)
sc.sph_harm_y(3, 1, np.float32(0.7), np.float32(2), diff_n=1)
sc.sph_harm_y([0, 1, 1, -1], [0, 2, 0, 0], [float("nan"), float("nan"), 1, 1], [1, 1, float("inf"), float("inf")], diff_n=1)
sc.sph_harm_y(4, 2, [], 0.5, diff_n=1)
sc.legendre_p_all(3.0, frozen, diff_n=2)
sc.legendre_p_all(3, float("nan"), diff_n=1)
sc.assoc_legendre_p_all(2, 3, [0.5, 1.5], branch_cut=[2, 3], diff_n=1)
sc.assoc_legendre_p_all(2, 2, [1.5, float("nan")])
sc.assoc_legendre_p_all(3, 1, -1.5, branch_cut=3, norm=True)
sc.sph_legendre_p_all(2, -1, [0.5, 2.5], diff_n=1)
sc.sph_harm_y_all(2, 1, 0.5, [0.6, 2], diff_n=2)
sc.sph_harm_y_all(1, 1, [float("nan"), 0.5], [0.5, float("nan")])
sc.lqmn(2, 3, [0.5, -0.5, 1.5, -2])
sc.lqmn(1.5, 1, 3)
sc.lqn(3, [[0.3, 1.2]])
sc.lqn(0, [])
sc.lpmv(2, [30, 31, -30], 0.3)
sc.lpmv(1, 40, np.float32(0.3))
sc.lpmv([0, 1], 40, 1.01)
sc.lpmv([2, 0, 1, 0], [300, 3, 3, float("nan")], [0.3, 1.5, 2, 0.1])
sc.lpmv(1, 150, 1.0)
sc.lpmv(1, 150, [-1.0, 1.0])
sc.lpmv([[0], [1], [2], [5]], [60, 150, 171, 200, 300], 1.0)
sc.lpmv([[0], [1], [2], [5]], [60, 150, 171, 200, 300], -1.0)
sc.lpmv([[0], [1], [2], [5]], [60, 150, 171, 200, 300], 0.0)
sc.lpmv([[0], [1], [2], [5]], [60, 150, 171, 200, 300], 0.3)
sc.assoc_legendre_p([60, 150, 300], [[1], [-2]], [[[-1.0]], [[1.0]], [[0.0]], [[0.3]]])
sc.assoc_legendre_p([60, 150, 300], [[1], [-2]], [[[-1.0]], [[1.0]], [[0.0]], [[0.3]]], norm=True)
sc.legendre_p([60, 150, 300], [[-1.0], [1.0], [0.0], [0.3]], diff_n=2)
sc.assoc_legendre_p(2, 1, False)
sc.assoc_legendre_p([1, 2], 1, [False, True])
np.signbit(sc.assoc_legendre_p([1, 2, 3], [0, 1, 1], np.int8(0)))
sc.legendre_p([5, 0], [0.3, 1.7], diff_n=2)
sc.assoc_legendre_p(5, [3, -3, 0, 6], strided[4], norm=True)
sc.sph_harm_y(2, [1, -2, 3], [0.5, 2, 1], 0.6)
sc.legendre_p([1, 2], [0.1, 0.2, 0.3], diff_n=1)
sc.legendre_p(2.0, 0.5)
sc.legendre_p(2, 0.5, diff_n=3)
sc.assoc_legendre_p(3, 1, 0.5, norm="x")
sc.assoc_legendre_p(3, 1, 0.5, branch_cut=2.0)
sc.sph_harm_y([1, 2], 1, [0.1, 0.2, 0.3], 0.5)
sc.legendre_p_all(-1, 0.5)
sc.legendre_p_all([3], 0.5)
sc.assoc_legendre_p_all(2.0, 1, 0.5)
sc.assoc_legendre_p_all(2, 1, 0.5, diff_n=-1)
sc.sph_legendre_p_all(2, 1.0, 0.5)
sc.sph_harm_y_all(2, 1, 0.5, 0.6, diff_n=3)
sc.lqmn(-1, 2, 0.5)
sc.lqn(1.5, 0.5)""".split("\n"):
    show("scipy", call)
inf = float("inf")
for call in """sc.assoc_legendre_p(3, 2, [-1, 1], diff_n=2)
sc.assoc_legendre_p(1, 0, 1, norm=True, diff_n=1)
sc.assoc_legendre_p_all(3, 2, -1.0, diff_n=2)
sc.legendre_p([2, 3, 60], [inf, -1e200, 1e10], diff_n=2)
sc.legendre_p(3, [-inf, 1e200], diff_n=1)
sc.lqmn(1, 2, [1, -1])
sc.lqmn(1, 1, [-1.05, 1e8])
sc.lqn(2, [-5, inf])
sc.lpmv(200, [300, 210], [0.5, 0.01])
sc.lpmv(230, 240, 0.1)
sc.assoc_legendre_p(21, -9, 0.9999999956399274)
sc.assoc_legendre_p(21, -9, [0.9999999956399274] * 5000)[0, 4999]
sc.legendre_p(60, 0.9999999956399274)
sc.sph_legendre_p(3600, 330, 0.1)""".split("\n"):
    show("true", call)

# one value and many are the same doubles (a short call is exact in integers, a long one is the kernel's)
grid = np.concatenate([np.linspace(-1, 1, 41), 1 - 10.0 ** -np.arange(3, 17), 10.0 ** -np.arange(3, 17) - 1, [1e-300, -0.0]])
for name, orders in ("legendre_p", [()]), ("assoc_legendre_p", [(0,), (1,), (-2,), (9,), (-9,)]), ("lpmv", [(0,), (1,), (2,), (9,)]):
    f, differ = getattr(sc, name), 0
    for m in orders:
        for n in (0, 1, 2, 3, 7, 21, 60):
            order = (lambda t: f(m[0], n, t)) if name == "lpmv" else (lambda t: f(n, *m, t))
            many = np.ravel(order(np.tile(grid, 150)))[:grid.size]
            one = np.array([np.ravel(order(float(t)))[0] for t in grid])
            differ += int(((many != one) & ~(np.isnan(many) & np.isnan(one)) | (np.signbit(many) != np.signbit(one))).sum())
    print("one and many", name, "differ:", differ)
# (the same for large degrees: at the ends, where the integers are beyond the doubles, at 0, next to them and between)
grid = np.array([1.0, -1.0, 0.0, -0.0, 1 - 2.0 ** -53, 2.0 ** -53 - 1, 1e-300, -1e-9, 0.3, -0.77])
for name, options in ("lpmv", [{}]), ("assoc_legendre_p", [{}, {"norm": True}]), ("legendre_p", [{"diff_n": 2}]):
    f, differ = getattr(sc, name), 0
    for n in (60, 149, 150, 171, 200, 300):
        for m in (0, 1, -1, 2, -3, 5, 1 - n, n) if name != "legendre_p" else (0,):
            order = (m, n) if name == "lpmv" else (n,) if name == "legendre_p" else (n, m)
            for more in options:
                many = np.reshape(f(*order, np.tile(grid, 150), **more), (-1, 150, grid.size))[:, 77]
                few = np.reshape(f(*order, grid, **more), many.shape)
                one = np.stack([np.ravel(f(*order, float(t), **more)) for t in grid], -1)
                differ += sum(int(((v != many) | (np.signbit(v) != np.signbit(many))).sum()) for v in (one, few))
    print("one and many, large degrees", name, "differ:", differ)

# MATLAB's legendre: degree 4 where sqrt(1-x^2) is a fraction (exact, by Rodrigues' formula), and against the lines above (its normalizations leave out the phase)
from _packs import legendre_legendre as side
print("matlab", text(side.column(4, np.array([0.6, -5 / 13, 0.28]), "unnorm")))
z, sign = np.array([-1, -0.3, 0, 0.999]), (-1.0) ** np.arange(31)
P = sc.assoc_legendre_p_all(30, 30, z)[0, 30, :31].T
N = sc.assoc_legendre_p_all(30, 30, z, norm=True)[0, 30, :31].T * sign
S = N * np.sqrt(np.where(np.arange(31) == 0, 1, 2) / 30.5)
for name, want in ("unnorm", P), ("norm", N), ("sch", S):
    got = side.column(30, z, name)
    print("matlab", name, bool(np.all(np.abs(got - want) <= 1e-14 * np.abs(want))))

# What a call takes: the least bound that lets it start must let it end. Each call needs more than those before it, so that
# the memory they left doesn't hide what is missing.
import _algos
import _skltree

refused = 0
for kernel, points, numbers in (
        ("legendre-table", 2, (3, 0, 0, 30, 10)), ("legendre-second", 1, (60, 100)), ("legendre-column", 1, (12000, 1)),
        ("legendre-table", 1, (0, 0, 2, 5000, 0)), ("legendre-table", 2, (3, 0, 1, 60, 60)), ("legendre-second", 1, (0, 21000)),
        ("legendre-points", 60000, (1, 1, 2)), ("legendre-table", 1, (1, 0, 0, 20000, 1)), ("legendre-second", 1, (200, 500)),
        ("legendre-column", 1, (190000, 0)), ("legendre-table", 1, (3, 0, 0, 130, 260)), ("legendre-points", 100000, (3, 0, 2))):
    kind, x = numbers[0], np.where(np.arange(points) % 2, 1e200, 0.3)
    if kernel == "legendre-points":
        arrays = (np.full(points, 3.0), np.full(points, 1.0), x % 1, x % 1 if kind == 3 else None)
    elif kernel == "legendre-table":
        arrays = (x, x[::-1].copy() if kind == 3 else None)
    else:
        arrays = (x,)
    lengths = [0 if a is None else a.size for a in arrays]

    def admitted(bound):
        _skltree._test_bound(bound)
        try:
            _algos.room("legendre", kernel, lengths, numbers)
            return True
        except MemoryError:
            return False

    low, high = 0, 2 ** 28
    while high - low > 4096:
        middle = (low + high) // 2
        low, high = (low, middle) if admitted(middle) else (middle, high)
    try:
        assert admitted(high) and type(_algos.call("legendre", kernel, arrays, numbers)) is tuple
    except MemoryError:
        refused += 1
    finally:
        _skltree._test_bound(None)
print("refused after the start:", refused)
