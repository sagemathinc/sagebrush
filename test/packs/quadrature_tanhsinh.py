# scipy.integrate.tanhsinh and nsum (engine/algo-quadrature-tanhsinh).  The first line is about memory; what
# follows is printed alike by SciPy 1.18.1 (python3 quadrature_tanhsinh.py scipy-only), whose output is in the .expected; the last
# part has known answers that SciPy misses, or what only Sagebrush has.
import sys
import numpy as np
from math import pi, sqrt, erf
from scipy.integrate import tanhsinh, nsum

inf = np.inf
# ---- memory: at the least bound with which a call starts it also ends.  (First, as what a large call leaves stays charged)
gauss = lambda x: np.exp(-x * x)
square = lambda k: 1 / k ** 2
if "scipy-only" not in sys.argv:
    import _skltree
    import _algos
    late, one = 0, np.ones(1)
    # (level 12: tanhsinh itself goes beyond level 10 a level at a time)
    finer = lambda f: _algos.call("quadrature", "tanhsinh", (0 * one, one), (0, 1e-12, 5, 12, 0), (f,))
    # (kinks everywhere, and slow at 0 and far out: all levels are needed, and all points of each)
    rough = lambda x: abs(np.sin(9 * np.log(abs(x)))) ** 0.5 * abs(x) ** np.where(abs(x) < 1, -0.98, -1.02)
    harmonic = lambda k: 1 / k
    # (f is asked once before the kernel is called, but for the direct call)
    for before, call in ((1, lambda f: tanhsinh(f(rough), 0, inf)),
                         (0, lambda f: finer(f(lambda X: rough(X[0])))),
                         (1, lambda f: tanhsinh(f(rough), [-inf, 0, -1, 1], [inf, inf, 1, 2])),
                         (1, lambda f: tanhsinh(f(lambda x: rough(x) * (1 + 1j)), [-inf, 0, -1, 1], [inf, inf, 1, 2])),
                         (1, lambda f: tanhsinh(f(lambda x: -x * x), np.arange(300) / 300, 1, log=True, maxlevel=5)),
                         (1, lambda f: tanhsinh(f(rough), np.arange(600) / 600, 1, maxlevel=6)),
                         (1, lambda f: nsum(f(square), 1, 20)),
                         (1, lambda f: nsum(f(harmonic), 1, inf, maxterms=1e5)),
                         (1, lambda f: nsum(f(harmonic), np.arange(1, 6), inf, maxterms=70000)),
                         (1, lambda f: nsum(f(lambda k: -np.log(k)), [1, 2, 3], [inf, 1e9, 50], log=True, maxterms=70000))):
        for bound in range(8, 100, 2):
            calls = [0]

            def counted(g):
                def f(x):
                    calls[0] += 1
                    return g(x)
                return f
            _skltree._test_bound(bound << 20)
            try:
                call(counted)
                break
            except MemoryError:
                late += calls[0] > before
            finally:
                _skltree._test_bound(None)
        else:
            print("not even with 100 MB")
    print("refused after the start:", late)


def show(name, call, *digits):
    try:
        r = call()
    except Exception as e:
        print(name, type(e).__name__, e)
        return
    v = r["integral"] if "integral" in r else r["sum"]
    shown = np.round(v, *(digits or (6 if v.dtype in (np.float32, np.complex64) else 9,))) + 0.0
    print(name, type(v).__name__, v.dtype, np.shape(v), shown.tolist(), type(r.success).__name__, np.asarray(r.success).tolist(),
          r.status.dtype, r.status.tolist(), r.error.dtype, r.nfev.dtype)


show("line", lambda: tanhsinh(gauss, -inf, inf))
show("back", lambda: tanhsinh(gauss, 2, 0))
show("equal", lambda: tanhsinh(gauss, 1, 1))
show("nan limit", lambda: tanhsinh(gauss, [np.nan, 0], 1))
show("nan inside", lambda: tanhsinh(lambda x: x * np.nan, 0, 1))
show("zero", lambda: tanhsinh(lambda x: 0 * x, 0, 1))
show("ends", lambda: tanhsinh(lambda x: np.log(x) / np.sqrt(x), 0, 1))
show("overflow", lambda: tanhsinh(lambda x: x ** 2 * np.exp(-x), 0, inf))
show("broadcast", lambda: tanhsinh(lambda x, c, k: c * x ** k, [[0], [1]], [1, 2, 3], args=(2,), kwargs={"k": [1, 2, 3]}))
show("float32", lambda: tanhsinh(gauss, np.float32(0), 1))
show("float32 args", lambda: tanhsinh(lambda x, c: c * x, np.zeros(2, "f4"), np.float32(1), args=(np.float64(2),)))
show("int", lambda: tanhsinh(lambda x: np.ones(x.shape, int), [0, 1], 3))
show("empty", lambda: tanhsinh(gauss, [], 1))
show("complex", lambda: tanhsinh(lambda x: np.exp((2j - 1) * x), 0, [1, inf]))
show("complex64", lambda: tanhsinh(lambda x: (1j * x).astype("c8"), np.float32(0), np.float32(1)))
show("log", lambda: tanhsinh(lambda x: 5000 - x, [0, 1], inf, log=True))
show("log back", lambda: tanhsinh(lambda x: 5000 - x, 1, 0, log=True))
show("log negative", lambda: tanhsinh(lambda x: 5000 - x + pi * 1j, 0, 1, log=True))
show("log tolerances", lambda: tanhsinh(lambda x: -x * x, 0, 1, log=True, atol=-30, rtol=-40.0))
show("log equal", lambda: tanhsinh(lambda x: -x, 1, 1, log=True))
shapes = []
show("whole", lambda: tanhsinh(lambda x: [shapes.append(x.shape[:1]), x[0], np.sin(9 * x[1])][1:], [0, 0], 1, preserve_shape=True))
print(set(shapes))
show("more of one", lambda: tanhsinh(lambda x: np.stack([x, np.cos(20 * x), x ** 2]), 0, 1, preserve_shape=True))
seen = []
show("callback", lambda: tanhsinh(gauss, 0, 1, callback=lambda r: seen.append((r.status.item(), r.success.item(), r.maxlevel < 0))))
print(seen[0], seen[-1], repr(tanhsinh(gauss, 0, 0)).split("nfev")[0].rstrip())


def enough(r):
    raise StopIteration


show("stopped", lambda: tanhsinh(gauss, 0, [0, 1], callback=enough))
for wrong in ({"maxlevel": -1}, {"maxlevel": 2.5}, {"minlevel": "a"}, {"atol": -1}, {"rtol": inf}, {"rtol": "a"}, {"atol": 1j},
              {"log": "a"}, {"log": True, "atol": inf}, {"callback": 3}, {"args": [[1, 2, 3]], "b": [1, 2]}, {"a": 1j}, {"f": 3},
              {"f": lambda x: np.zeros(3)}, {"f": lambda x: 1 / 0}, {"f": lambda x: None}):
    given = {"f": lambda x, *c: x, "a": 0, "b": 1, **wrong}
    show(", ".join(wrong), lambda: tanhsinh(given.pop("f"), given.pop("a"), given.pop("b"), **given))

show("zeta", lambda: nsum(square, 1, inf), 7)
show("finite", lambda: nsum(square, [1, 2], [[10], [10.5]]))
show("steps", lambda: nsum(square, 1, 10, step=[1, 2, 0.5]))
show("wrong steps", lambda: nsum(square, 1, 10, step=[0, -1, inf, np.nan]))
show("none", lambda: nsum(square, [5, np.nan, 1], [1, 5, np.nan]))
show("whole line", lambda: nsum(gauss, -inf, inf), 7)
show("from below", lambda: nsum(np.exp, -inf, 0), 7)
show("exponents", lambda: nsum(lambda k, p: k ** -p, 1, inf, args=([3, 4, 7],)), 7)
show("float32 sum", lambda: nsum(square, np.float32(1), np.float32(10)), 5)
show("empty sum", lambda: nsum(square, [], 1))
show("log sum", lambda: nsum(lambda k: 3000 - k, 0, [inf, 5], log=True), 6)
show("log none", lambda: nsum(lambda k: -k, 5, 1, log=True))
show("true and false", lambda: nsum(lambda k: k > 3, 1, 10))
show("zeros", lambda: nsum(lambda k: 0 * k, 1, [inf, 10]))
for wrong in ({"maxterms": -1}, {"maxterms": 2.5}, {"tolerances": {"rtol": -1}}, {"tolerances": {"rtol": "a"}},
              {"log": True, "tolerances": {"atol": inf}}, {"step": 1j}, {"f": lambda k: 1j * k}, {"f": 3}, {"b": [1, 2], "a": [1, 2, 3]}):
    given = {"f": square, "a": 1, "b": 10, **wrong}
    show(", ".join(wrong), lambda: nsum(given.pop("f"), given.pop("a"), given.pop("b"), **given))

if "scipy-only" in sys.argv:
    sys.exit()

# ---- known answers
def near(name, r, want, rtol):
    v = r["integral"] if "integral" in r else r["sum"]
    print(name, bool(np.all(abs(v - want) <= rtol * abs(np.asarray(want)))), np.all(r.success), end="; ")


near("a peak at 0 far from the ends", tanhsinh(gauss, -inf, 1000), sqrt(pi), 1e-14)
near("a peak", tanhsinh(lambda x: 1 + np.exp(-((x - 0.3) / 0.02) ** 2), 0, 1), 1 + 0.01 * sqrt(pi) * (erf(35) + erf(15)), 1e-11)
near("|x|^-1/2", tanhsinh(lambda x: abs(x) ** -0.5, -1, 1), 4, 1e-14)
near("negative terms", nsum(lambda k: -square(k), 1, inf), -pi ** 2 / 6, 1e-14)
near("few terms", nsum(square, 1, 1000, maxterms=10), 1.6439345666815598, 1e-10)
near("as many as there are", nsum(square, 1, 1000, maxterms=2 ** 60), 1.6439345666815598, 1e-15)
near("level 13", tanhsinh(lambda x: abs(x - 0.3) ** 0.5, 0, 1, maxlevel=13), (0.3 ** 1.5 + 0.7 ** 1.5) / 1.5, 1e-6)
print(tanhsinh(lambda x: abs(x - 0.3) ** 0.5, 0, 1, maxlevel=13).maxlevel)
# a divergent integral that seems to converge as x*x overflows; a sum whose steps disappear in the f64 beside a
print(tanhsinh(lambda x: x / (1 + x * x), 0, inf, rtol=1e-3).status, nsum(square, 1e17, inf).status, nsum(square, inf, inf).status)
# NaN on half of the interval (SciPy: 1.0, success)
print(tanhsinh(lambda x: np.where(x > 0.5, np.nan, 1), 0, 1).status)
# complex values that come late, and only then
print(np.round(tanhsinh(lambda x: x * 1j if x.ndim else x, 0, 1).integral, 12))
print(tanhsinh(lambda x, c: tanhsinh(lambda y, x: x * y, 0, x, args=(x,)).integral * c, 0, 1, args=([1, 8],)).integral.round(12))
kinds = set()
tanhsinh(lambda x: [kinds.add(x.dtype.name) if x.ndim else None, x][1], np.float32(0), np.float32(1))
print(kinds)
# results of the levels one by one are those of all at once
last = []
r = tanhsinh(lambda x, c: 1 / (c + x * x), -2, 1, args=([1, 1e-3, 1e-5],), callback=last.append)
s = tanhsinh(lambda x, c: 1 / (c + x * x), -2, 1, args=([1, 1e-3, 1e-5],))
print((r.integral == s.integral).all(), (r.maxlevel == s.maxlevel).all(), s.maxlevel.max() + 1 - 5 + 1 >= len(last) > 1)
