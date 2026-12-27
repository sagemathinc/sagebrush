# scipy.interpolate's BarycentricInterpolator and KroghInterpolator (engine/algo-chebyshev-barycentric).  The first part is
# compared with SciPy 1.18.1, whose output is in chebyshev_barycentric.expected; the second, where SciPy loses digits or is
# wrong, with rational arithmetic: every row must say True.
import copy, warnings
from fractions import Fraction as F
import numpy as np
from scipy.interpolate import BarycentricInterpolator, KroghInterpolator, barycentric_interpolate, krogh_interpolate


def show(tag, f):
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        try:
            r = f()
            a = np.asarray(r)
            v = [complex(z) for z in a.reshape(-1).tolist()]
            v = " ".join("%.9g" % z.real if a.dtype.kind != "c" else "%.9g%+.9gj" % (z.real, z.imag) for z in v[:8])
            print(f"{tag} {type(r).__name__} {a.dtype} {a.shape} {v}".rstrip())
        except Exception as e:
            print(tag, type(e).__name__, e)
    if tag.startswith("warns"):
        print([(x.category.__name__, str(x.message)) for x in w])


x, y = np.cos(np.pi * np.arange(7) / 6), np.arange(7) % 4 + 0.5
Y = np.stack([y, y * y, -y]).reshape(3, 7, 1) * np.array([1, 2.0])
z = np.zeros(14)
z[::2] = y
still = y.copy()
still.flags.writeable = False
for C in (BarycentricInterpolator, KroghInterpolator):
    t = C.__name__[0]
    P = C(x, y)
    show(t + " scalar", lambda: P(0.3))
    show(t + " grid", lambda: P(np.array([[0.3, x[2]], [-1, 0.9]])))
    show(t + " none", lambda: P([]))
    show(t + " nan", lambda: P([np.nan, 0.3]))
    show(t + " int", lambda: C([0, 1, 2], [1, 3, 9])(1))
    show(t + " bool", lambda: C([0, 1], [True, False])(0.25))
    show(t + " float32", lambda: C(x, np.float32(y))(np.float32([0.25, 0.5])))
    show(t + " strided", lambda: C(x, z[::2])([0.3, 0.4]))
    show(t + " read-only", lambda: C(x, still)([0.3, 0.4]))
    show(t + " complex", lambda: C(x, y * (1 + 2j))([0.3, 0.4]))
    show(t + " complex point", lambda: C(x, y + 0j)([0.3 + 1j, 0.4 - 1j]))
    show(t + " axis", lambda: C(x, Y, axis=1)(np.full((2, 2), 0.3)))
    show(t + " axis -2", lambda: C(x, Y, axis=-2).derivatives([0.3, 0.4], 2))
    show(t + " one", lambda: C([2.0], [5.0])([1.0, 2.0]))
    show(t + " no columns", lambda: C(x, np.ones((7, 0)))([1, 2]))
    show(t + " missing", lambda: C([0, 0.5, 1], [[1, 2], [np.nan, 3], [3, 5]])(0.2))
    show(t + " derivative", lambda: P.derivative([0.3, 0.4]))
    show(t + " second", lambda: P.derivative(0.3, 2))
    show(t + " eighth", lambda: P.derivative([0.3], 8))
    show(t + " derivatives", lambda: P.derivatives(0.3)[:6])
    show(t + " 9 derivatives", lambda: P.derivatives([0.3], 9)[7:])
    show(t + " lengths", lambda: C(x, y[:3]))
    show(t + " equal", lambda: C([0, 1, 0], [1, 2, 3]))
    show(t + " axis?", lambda: C(x, y, axis=None))
    show(t + " text", lambda: P("a"))
    show(t + " der text", lambda: type(C(x, y).derivatives(0.3, 1)).__name__)
show("two in a row", lambda: KroghInterpolator([0, 0, 1], [0, 2, 0])([0.5, 2]))
show("rows", lambda: KroghInterpolator([0, 0, 0], [1, 2, 3]).derivatives([0, 0]))
show("warns", lambda: KroghInterpolator(np.linspace(-1, 1, 31), np.ones(31))(0.5))
for f in (barycentric_interpolate, krogh_interpolate):
    for der in (0, 1, [0, 1], [2], np.int64(1)):
        show(f"{f.__name__} {der}", lambda: f(x, y, [0.3, 0.4], der=der))
P = BarycentricInterpolator(x)
show("later", lambda: (P.set_yi(y), P(0.3))[1])
show("other", lambda: (P.set_yi(Y, axis=1), P(0.3))[1])
show("no y", lambda: P.add_xi([3.0]))
show("weights", lambda: BarycentricInterpolator([2, 5, 7, 8]).wi)
show("wi", lambda: BarycentricInterpolator(x, y, wi=np.array([1.0, -2, 2, -2, 2, -2, 1]))([0.3, x[1]]))
show("wi derivative", lambda: BarycentricInterpolator(x, y, wi=np.array([1.0, -2, 2, -2, 2, -2, 1])).derivative([0.3, 0.4], 2))
show("other wi", lambda: BarycentricInterpolator(x, y, wi=np.ones(7))([0.3]))
P = BarycentricInterpolator(x, y)
P.wi[:] = 1
show("wi, numbers changed", lambda: (P([0.3, x[1]]), P.derivative([0.3, 0.4], 2)))
show("both", lambda: BarycentricInterpolator(x, y, rng=1, random_state=2))
show("seed", lambda: BarycentricInterpolator(x, y, random_state="a"))
gen = np.random.default_rng(5)
show("stream", lambda: (BarycentricInterpolator(x, y, rng=gen), gen.random())[1])
np.random.seed(5)
show("global stream", lambda: (BarycentricInterpolator(x, y), np.random.random())[1])
show("copy", lambda: copy.deepcopy(BarycentricInterpolator(x, y))(0.3))


def exact(xs, ys, at, order):
    """the derivative of the polynomial through the data; an x given again has a derivative in ys"""
    xs, n, first = [F(float(v)) for v in xs], len(xs), {}
    for i, v in enumerate(xs):
        first.setdefault(v, i)
    col, c, f = [F(float(ys[first[v]])) for v in xs], [], 1
    for o in range(n):
        if o:
            f *= o
            col = [F(float(ys[first[xs[k]] + o])) / f if xs[k] == xs[k + o] else (col[k + 1] - col[k]) / (xs[k + o] - xs[k]) for k in range(n - o)]
        c.append(col[0])
    t = [F(0)] * (order + 1)
    for k in reversed(range(n)):
        for q in range(order, 0, -1):
            t[q] = t[q] * (F(at) - xs[k]) + t[q - 1]
        t[0] = t[0] * (F(at) - xs[k]) + c[k]
    f = 1
    for q in range(1, order + 1):
        f *= q
    return t[order] * f


def right(tag, got, xs, ys, at, order=0, within=2e-15):
    e = exact(xs, ys, at, order)
    print("exact:", tag, bool(np.isfinite(got)) and abs(F(float(got)) - e) <= F(within) * abs(e))


warnings.simplefilter("ignore")
last = [0.0] * 29 + [1.0]
u = np.linspace(0, 1, 30)
for at in (0.017, 0.52, 0.983):
    right(f"30 equispaced nodes, {at}", BarycentricInterpolator(u, last)(at), u, last, at)
    right(f"30 equispaced nodes, {at}, Krogh", KroghInterpolator(u, last)(at), u, last, at)
    right(f"30 equispaced nodes, {at}, among 300 points", KroghInterpolator(u, last)(np.append(np.zeros(299), at))[-1], u, last, at)
for size in (1e300, 1e-300):
    far, some = [size * v for v in (0.0, 1.0, 2.5, 3.0, 4.0)], [1.0, 3.0, 2.0, 5.0, 4.0]
    right(f"nodes of size {size}", KroghInterpolator(far, some)(1.5 * size), far, some, 1.5 * size)
for k in (1, 2, 3, 4, 7):
    P, g = BarycentricInterpolator(range(k), range(1, k + 1)), lambda v: v * v % 5
    P.add_xi([k], [g(k)])
    P.add_xi([k + 2.0, k + 3.0], [g(k), 7])
    xs, ys = list(range(k + 1)) + [k + 2, k + 3], list(range(1, k + 1)) + [g(k), g(k), 7]
    right(f"nodes added to {k}", P(k + 1.5), xs, ys, k + 1.5)
many = [0.0] * 66 + [1.0]
taylor = [1.0] * 66 + [2.0]
right("66 derivatives at a node", KroghInterpolator(many, taylor)(0.75), many, taylor, 0.75)
many, taylor = many[-41:], taylor[-41:]
right("order 36 of 41", KroghInterpolator(many, taylor).derivative(0.75, 36), many, taylor, 0.75, 36)
cheb = np.cos(np.pi * np.arange(26) / 25)
jumps = [float(k * k % 7) for k in range(26)]
for order in (25,):
    right(f"order {order} of 26 nodes", BarycentricInterpolator(cheb, jumps).derivative([0.3], order)[0], cheb, jumps, 0.3, order, 1e-11)
print("exact: derivatives of 70 nodes", KroghInterpolator(np.cos(np.arange(70)), np.ones(70)).derivatives(0.3).shape == (70,))
print("exact: a constant", (abs(KroghInterpolator(u, np.ones(30)).derivative(np.linspace(0, 1, 9))) < 1e-20).all())
a, b = [0, 1 + 1j, 2], [1.0, 3.0, 2.0]
p = KroghInterpolator(a, b)
print("exact: complex nodes with real data", p([0, 2]).tolist() == [1, 2], p(1 + 1j) == 3, abs(p(1j) - (2.25 + 1.75j)) < 4e-15, p.derivative(1j).dtype)
for bad in (lambda: BarycentricInterpolator([0, 1.0], [1, 2]).add_xi([1.0], [3]), lambda: KroghInterpolator([0, np.nan], [1, 2])):
    try:
        bad()
        print("exact: taken")
    except ValueError as e:
        print("exact:", e)
