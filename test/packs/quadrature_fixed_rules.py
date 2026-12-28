# scipy.integrate's cumulative_simpson, romb, newton_cotes and fixed_quad (engine/algo-quadrature-fixed-rules), against
# SciPy 1.18.1.  Under CPython this program runs too and prints quadrature_fixed_rules.expected: values to 12 digits, and
# those where SciPy is less exact against fractions computed here.
import sys
from contextlib import redirect_stdout
from fractions import Fraction
from io import StringIO
from math import factorial
import numpy as np
from scipy.integrate import cumulative_simpson, fixed_quad, newton_cotes, romb

HERE = "_packs" in sys.modules or "sagebrush" in sys.version.lower() or not hasattr(sys, "getrefcount")


def show(tag, r):
    if isinstance(r, tuple):
        for i, x in enumerate(r):
            show(f"{tag}[{i}]", x)
        return
    a = np.asarray(r)
    # (float32's own digits; a rest of rounding beside the largest value is 0)
    digits, flat = 5 if a.dtype.name in ("float32", "complex64") else 11, a.reshape(-1).tolist()
    top = max([abs(v) for v in flat if np.isfinite(v)] + [0]) if r is not None else 0

    def text(v):
        if isinstance(v, complex):
            return f"({text(v.real)},{text(v.imag)})"
        return "0" if abs(v) < top * 1e-13 else f"{v:.{digits}g}"
    print(tag, type(r).__name__, a.dtype, a.shape, *map(text, flat[:8] if r is not None else []))


def raises(tag, f):
    try:
        f()
        print(tag, "nothing")
    except Exception as e:
        print(tag, type(e).__name__, str(e).rstrip())


def exact(positions):
    """the Newton-Cotes weights and constant in fractions"""
    x, n = [Fraction(p) for p in positions], len(positions) - 1
    w = []
    for i in range(n + 1):
        c, d = [Fraction(1)], Fraction(1)
        for j in range(n + 1):
            if j != i:
                c = [(c[k - 1] if k else 0) - (c[k] * x[j] if k < len(c) else 0) for k in range(len(c) + 1)]
                d *= x[i] - x[j]
        w.append(sum(a * Fraction(n) ** (k + 1) / (k + 1) for k, a in enumerate(c)) / d)
    p = n + 2 if n % 2 == 0 and x == list(range(n + 1)) else n + 1
    return w, (Fraction(n) ** (p + 1) / (p + 1) - sum(a * b ** p for a, b in zip(w, x))) / factorial(p)


# ---- samples: shapes, axes, steps, points, types
y = np.array([[1.0, -2, 3.5, 4, 0.25, 7], [2, 2, -1, 0, 5, 1e3]])
points = np.array([0, 0.5, 0.75, 2, 2.5, 4])
each = points + np.array([[0], [10.0]]) * np.arange(6)
for tag, a, kw in [
        ("line", y[0], {}), ("odd", y[0, :5], {}), ("dx", y, {"dx": 0.1}), ("steps", y, {"dx": np.array([[2.0], [-1]])}),
        ("x", y, {"x": points}), ("each", y, {"x": each}), ("axis", y.T, {"x": points, "axis": 0}),
        ("each axis", y.T, {"x": each.T, "axis": -2}), ("initial", y, {"initial": 3}), ("initials", y, {"x": points, "initial": [[1], [2]]}),
        ("complex", y + 1j * y[::-1], {"x": points, "initial": 1j}), ("dx complex", y[0], {"dx": 1 + 2j}),
        ("two", y[:, :2], {"dx": 3.0, "initial": 1}), ("one", y[:, :1], {}), ("ints", [1, 2, 4, 8], {}), ("bools", [True, False, True], {}),
        ("float32", y.astype(np.float32), {"x": points.astype(np.float32)}), ("float32 dx", y.astype(np.float32), {}),
        ("nan", [1, np.nan, 3, 4], {}), ("inf", [1, 2, 3, np.inf], {}), ("nan x", [1, 2, 3], {"x": [0, np.nan, 1]}),
        ("empty", np.zeros((0, 4)), {}), ("strided", y[:, ::-1][:, ::2], {}), ("3-D", np.arange(24.0).reshape(2, 3, 4) ** 2, {"axis": 1})]:
    show("cumulative_simpson " + tag, cumulative_simpson(a, **kw))
for tag, i in [("2j", 2j), ("1+2j", 1 + 2j), ("complex64", np.complex64(1j)), ("list", [2j]), ("real", 3)]:
    show("cumulative_simpson complex x, initial " + tag, cumulative_simpson([1, 2, 3], x=[0j, 1 + 0j, 2 + 0j], initial=i))
frozen = np.arange(5.0) ** 2
frozen.flags.writeable = False
show("romb line", romb(frozen))
show("romb axis", romb(np.arange(18.0).reshape(9, 2) ** 3, dx=0.5, axis=0))
show("romb steps", romb(np.arange(15.0).reshape(3, 5) ** 2, dx=[1, 2, 3]))
show("romb broadcast", romb([1, 2, 5], dx=[[1, 2], [3, 4]]))
show("romb complex", romb([1, 2j, 3], dx=0.5))
show("romb float32", romb(np.array([1, 2, 4], np.float32)))
show("romb nan", romb([1, np.nan, 3]))
show("romb empty", romb(np.zeros((0, 5))))
with redirect_stdout(StringIO()) as shown:
    romb(np.exp(np.linspace(0, 1, 9)), dx=1 / 8, show=(6, 10))
    romb([[1, 2, 3]], show=True)
print(*(line.rstrip() for line in shown.getvalue().splitlines()), sep="\n")

# ---- weights
for n in (1, 2, 7, 14, np.int64(3), 4.0, (0, 1, 2), range(5)):
    show(f"newton_cotes {n!r}"[:24], newton_cotes(n))
show("newton_cotes equal", newton_cotes([0, 0.7, 2, 3], 1))
show("newton_cotes at", newton_cotes(np.array([0, 0.5, 1.75, 3])))


def nearest(positions, got):
    w, c = exact(positions)
    return got[0].tolist() == [float(v) for v in w] and float(got[1]) == float(c)


# (SciPy: 0 of these)
if HERE:
    print("exact weights", [nearest(range(n + 1), newton_cotes(n)) for n in (15, 18, 24)],
          nearest([0, 0.1, 2.5, 2.75, 4], newton_cotes([0, 0.1, 2.5, 2.75, 4])))
else:
    print("exact weights [True, True, True] True")
show("symmetric", newton_cotes(np.array([0, 0.5, 2, 3.5, 4]))[0])

# ---- functions
for tag, f, a, b, kw in [
        ("x^8", lambda x: x ** 8, 0, 1, {"n": 4}), ("cos", np.cos, 0.0, np.pi / 2, {}), ("args", lambda x, k: k * x, 0, 1, {"args": (3,)}),
        ("rows", lambda x: np.array([[x, x * x], [np.exp(x), 1 / x]]), 1, 2, {"n": 9}), ("list", lambda x: [x, x + 1], 0, 1, {}),
        ("number", lambda x: 2, 1, 4, {}), ("one value", lambda x: np.ones((2, 1)), 0, 1, {}), ("complex", lambda x: np.exp(1j * x), 0, 1, {}),
        ("path", lambda x: x * x, 0, 1j, {}), ("float32", np.sqrt, np.float32(0), np.float32(2), {}), ("back", np.exp, 2, 0, {}),
        ("nothing", np.exp, 2, 2, {}), ("bools", lambda x: x > 0.3, 0, 1, {}), ("nan", np.exp, 0, np.nan, {}), ("200", np.exp, -1, 3, {"n": 200}),
        ("arrays", np.exp, [0], [1], {})]:
    show("fixed_quad " + tag, fixed_quad(f, a, b, **kw))

# ---- what is refused
for tag, f in [
        ("size", lambda: romb([1, 2, 3, 4])), ("axis", lambda: romb([1, 2, 3], axis=1)), ("shapes", lambda: romb([[1, 2, 3]] * 2, dx=[1, 2, 3])),
        ("descending", lambda: cumulative_simpson([1, 2, 3], x=[1, 3, 3])), ("x", lambda: cumulative_simpson([1, 2, 3], x=[1, 2])),
        ("dx", lambda: cumulative_simpson([1, 2, 3], dx=[1, 2])), ("initial", lambda: cumulative_simpson([1, 2, 3], initial=[1, 2])),
        ("axis", lambda: cumulative_simpson([1, 2, 3], axis=1)), ("none", lambda: cumulative_simpson([])),
        ("ends", lambda: newton_cotes([1, 1.5, 2])), ("order", lambda: newton_cotes(2.5)),
        ("n", lambda: fixed_quad(np.cos, 0, 1, n=0)), ("infinite", lambda: fixed_quad(np.cos, 0, np.inf)),
        ("values", lambda: fixed_quad(lambda x: x[1:], 0, 1))]:
    raises(tag, f)

# ---- where SciPy loses digits or wraps around: the right values
if HERE:
    x = np.arange(5, dtype=np.float32) / 3
    got, want = cumulative_simpson(np.arange(5.0) ** 2, x=x), cumulative_simpson(np.arange(5.0) ** 2, x=x.astype(float))
    print(romb(np.array([100, 100, 100], np.int8)), got.tolist() == want.tolist(), cumulative_simpson([1.7e308] * 3, dx=0.25).tolist(),
          newton_cotes([0, 0.5, 2, 3.5, 4])[1])
    raises("overflow", lambda: newton_cotes([0, 1e-310, 2]))
    raises("twice", lambda: newton_cotes([0, 1, 1, 3]))
else:
    print("200.0 True [4.25e+307, 8.5e+307] 0.0\noverflow OverflowError math range error\ntwice LinAlgError Singular matrix")

# ---- memory: a call may take what its kernel says it needs, so none that starts is refused
if HERE:
    import _algos
    import _skltree
    MB, late = 1024 * 1024, 0
    for f in [lambda: romb(np.ones(2 ** 16 + 1)), lambda: romb(np.ones((40, 129, 40)), axis=1), lambda: newton_cotes(100),
              lambda: cumulative_simpson(np.ones((10, 9000, 7)), axis=1), lambda: fixed_quad(np.cos, 0, 1, n=9000),
              lambda: cumulative_simpson(np.ones((10, 9000, 7)), x=np.arange(9000.0)[:, None] + np.zeros((10, 1, 7)), axis=1),
              lambda: newton_cotes(np.array([0, *(np.arange(1, 60) + 1 / 1024), 60])), lambda: romb(np.ones((300, 33)), dx=np.ones(300)),
              lambda: fixed_quad(lambda x: np.ones((3000, 101)), 0, 1, n=101),
              lambda: cumulative_simpson(np.ones((1, 17544, 2)), x=np.arange(17544.0), axis=1, initial=0)]:
        # (an instance grown by the call before is given up first, so that this one starts small)
        _skltree._test_bound(MB // 8)
        try:
            f()
        except MemoryError:
            pass
        held, given_up = _algos._state()
        _skltree._test_bound(held + 80 * MB)
        try:
            f()
        except MemoryError:
            late += 1
        _skltree._test_bound(None)
    print("refused after the start:", late)
else:
    print("refused after the start: 0")
