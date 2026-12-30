# scipy.special's exp1, expi, expn, sici and shichi, and MATLAB's expint (engine/algo-expint-expint).  The first part of
# expint_expint.expected is SciPy 1.18.1's output of this program; the second compares with mpmath (50 digits; E_n by its
# continued fraction) where SciPy is off or refuses; the third is about Sagebrush alone.
import sys
import warnings
import numpy as np
from scipy.special import exp1, expi, expn, sici, shichi

inf, nan = np.inf, np.nan
warnings.simplefilter("always")


def number(v):
    if isinstance(v, complex):
        return f"({v.real + 0.0:.11g}, {v.imag + 0.0:.11g})"
    return f"{v:.12g}"


def show(label, f):
    with warnings.catch_warnings(record=True) as said:
        warnings.simplefilter("always")
        try:
            got = f()
        except Exception as e:
            print(label, type(e).__name__, str(e)[:60])
            return
    for v in got if type(got) is tuple else (got,):
        digits = [f"{x:.5g}" for x in np.ravel(v).tolist()] if v.dtype.char in "f" else [number(x) for x in np.ravel(v).tolist()]
        print(label, type(v).__name__, v.dtype, v.shape, *digits, *[w.category.__name__ + ": " + str(w.message) for w in said])


grid = np.array([1e-300, 1e-9, 0.1, 0.25, 0.8, 1.0, 2.5, 4.0, 10.0, 31.9, 32.0, 63.0, 64.5, 300.0, 700.0])
plane = np.array([1 + 1j, -1 + 1j, -2 - 0.5j, 3j, 0.01 - 5j, 6 + 7j, -9 + 4j, -3 + 0j, complex(-3, -0.0), 20 - 1j, 1e-5 + 1e-6j])
for f in (exp1, expi, sici, shichi):
    name = f.__name__
    show(name, lambda: f(grid))
    show(name + " <0", lambda: f(-grid[2:9]))
    show(name + " complex", lambda: f(plane))
    show(name + " ends", lambda: f([0.0, inf, nan]))
    show(name + " scalar", lambda: f(1.5))
    show(name + " int", lambda: f(3))
    show(name + " int8", lambda: f(np.array([1, 2], np.int8)))
    show(name + " float32", lambda: f(np.float32(1.5)))
    show(name + " complex64", lambda: f(np.complex64(1 + 1j)))
    show(name + " list", lambda: f([[1, 2], [3, 4]]))
    show(name + " empty", lambda: f(np.zeros((0, 3))))
    show(name + " strided", lambda: f(np.arange(1.0, 13.0).reshape(3, 4)[::2, ::-1].T))
    fixed = np.array([1.0, 2.0])
    fixed.flags.writeable = False
    show(name + " read-only", lambda: f(fixed))
    show(name + " text", lambda: f("a"))
    show(name + " none", lambda: f())
show("expn", lambda: expn(np.array([[0], [1], [2], [3], [50], [51], [400]]), [0.001, 0.9, 1.0, 1.1, 20.0, 600.0]))
show("expn ends", lambda: expn([0, 1, 2, 5, -1, 2, 3, 0], [0.0, 0.0, 0.0, 0.0, 1.0, -1.0, inf, inf]))
show("expn truncates", lambda: expn([1.5, 2.0], 2.0))
show("expn truncates one", lambda: expn(2.7, 1.5))
show("expn nan", lambda: expn([nan, 2.0], [1.0, nan]))
show("expn float32", lambda: expn(np.float32(2), np.float32(1.5)))
show("expn int32, float32", lambda: expn(np.int32(2), np.float32(1.5)))
show("expn shapes", lambda: expn([1, 2], [1.0, 2.0, 3.0]))
show("expn complex", lambda: expn(2, 1j))
if sys.implementation.name == "cpython" and "_algos" not in sys.builtin_module_names and not hasattr(np, "_ufunc_result"):
    sys.exit()  # (SciPy itself: the end of the first part)

print("-- right where SciPy isn't")


def close(label, got, want):
    same = got == want or (abs(got - want) <= 4.5e-16 * abs(want) if abs(want) > 1e-300 else abs(got - want) <= 1e-323)
    print(label, True if same else (got, want))


close("exp1", exp1(680.7526180380174), 3.305739005451434e-299)
close("exp1 of an array", exp1(np.array([680.7526180380174]))[0], 3.305739005451434e-299)
close("expi", expi(710.0), 3.1509156882062014e+305)
close("expi's zero", expi(0.3725074107813666), -5.1196989365556847e-17)
close("shichi", shichi(712.0)[0], 1.1608400420526057e+306)
close("ci's zero", sici(0.6165054856207162)[1], -9.121512798937272e-17)
close("expn, subnormal", expn(3, 712.0), 8.4727693615e-313)
close("expn", expn(100, 244.54176055273768), 1.8196398058721307e-109)
close("expn 2**40", expn(2**40, 1.5), 2.0293569846064963e-13)
close("exp1 complex", exp1(320.1590786211824 - 316.6880029463986j), complex(-1.979195777144494e-142, -3.306589317481272e-143))
close("expi beside its axis", expi(40 + 0j), complex(6039718263611242.0, 0.0))
close("exp1 below its cut", exp1(complex(-40, -0.0)), complex(-6039718263611242.0, 3.141592653589793))
print("overflow", exp1(-720 + 0j), "ends", sici(-inf), exp1(complex(inf, 1)))

print("-- the kernels")
import _algos
import _skltree
from _packs.expint_expint import matlab_expint

print("matlab", matlab_expint(np.array([[1.0, 0.0]])), matlab_expint(np.array([[-2.6, nan]])), matlab_expint(np.zeros((0, 0))).shape,
      matlab_expint(np.array([complex(-2.6, -0.0), complex(0, -0.0)])))


# `need`: a call that was let in is never refused afterwards (its instance would be given up: _state's second number)
def after_the_start(area_calls):
    late = refused = 0
    for bound, f in area_calls:
        _skltree._test_bound(bound)
        before = _algos._state()[1]
        try:
            f()
        except MemoryError:
            refused += 1
            late += _algos._state()[1] > before
        finally:
            _skltree._test_bound(None)
    return late, refused > 0, refused < len(area_calls)


calls = []
for i, (f, n) in enumerate([(exp1, 90_000), (sici, 60_000), (shichi, 130_000), (expi, 200_000), (sici, 250_000)]):
    x = np.full(n, 0.7)
    for k in (18, 40):
        calls.append((k * n + (3 << 20), lambda f=f, x=x: f(x)))
for n in (30_000, 70_000):
    z, order = np.full(n, 0.01 + 0.01j), np.full(n, 0.0)
    for k in (30, 90):
        calls.append((k * n + (3 << 20), lambda z=z: shichi(z)))
        calls.append((k * n + (3 << 20), lambda x=z.real.copy(), order=order: expn(order, x)))
print("refused after the start, some refused before, some not:", *after_the_start(calls))
