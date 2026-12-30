# scipy.fft.fht, ifht and fhtoffset (engine/algo-transforms-hankel-abel) against SciPy 1.18.1: under CPython this program prints
# the reference's side of each row, and that is transforms_hankel_abel.expected.
import math, sys, warnings
import numpy as np
from scipy.fft import fht, ifht, fhtoffset

try:
    from _packs import transforms_hankel_abel
    ours = True
except ImportError:
    ours = False


def text(x):
    x = np.asarray(x, dtype=float).ravel()
    small = 1e-9 * max([abs(v) for v in x if v == v], default=0)
    return " ".join("nan" if v != v else "0" if abs(v) <= small else "%.5e" % v for v in x)


def row(name, f, reference=None):
    """What f gives, or under CPython the reference if it isn't SciPy's own answer."""
    with warnings.catch_warnings(record=True) as seen:
        warnings.simplefilter("always")
        try:
            r = f() if ours or reference is None else reference()
        except Exception as e:
            print(name, type(e).__name__, e)
            return
    print(name, getattr(r, "dtype", ""), np.shape(r), text(r) or "nothing", *[f"{w.category.__name__}: {w.message}" for w in seen])


a = np.array([1.0, 2.0, 3.0, 4.0, 5.0, 2.5])
for args in [(0.1, 0.5), (0.3, 2, 0.4, 0.3), (0.1, 0, 0, -0.2), (-0.2, 1.5, 0.3, 0.2), (0.1, -2.0), (0.1, -2.3, 0.1, 0.4), (3.0, 700.0, -1.0, 0.1)]:
    row(f"fht{args}", lambda: fht(a, *args))
    row(f"ifht{args}", lambda: ifht(a, *args))
    row(f"fht{args} of five", lambda: fht(a[:5], *args))
    row(f"fhtoffset{args}", lambda: fhtoffset(*args))
# J of order -1 is minus that of order 1 (SciPy 1.18.1 has the wrong sign in the mean)
for mu in (-1.0, -3):
    row(f"order {mu}", lambda: fht(a, 0.1, mu, 0.2, 0.1), lambda: -fht(a, 0.1, -mu, 0.2, 0.1))
# a pole at frequency 0, and a zero there
row("pole", lambda: fht(a, 0.1, 0.0, 0.2, -1.0))
row("pole, inverse", lambda: ifht(a, 0.1, 0.0, 0.2, -1.0))
row("zero", lambda: fht(a, 0.1, 0.0, 0.2, 1.0))
row("zero, inverse", lambda: ifht(a, 0.1, 0.0, 0.2, 1.0))
for name, x in [("float32", a.astype("f4")), ("int", a.astype(int)), ("list", a.tolist()), ("rows", np.outer([1, 2], a)), ("columns", np.asfortranarray(np.outer([1, 2], a))),
                ("strided", a[::2]), ("backwards", a[::-1]), ("one", [2.0]), ("nan", [[1.0, np.nan, 2.0], [1.0, 2.0, 3.0]]), ("no rows", np.zeros((0, 3)))]:
    row(name, lambda: fht(x, 0.1, 1.0))
    row(name + ", bias", lambda: ifht(x, 0.1, 1.0, 0.1, 0.2))
r = a.copy()
r.flags.writeable = False
row("read-only", lambda: fht(r, 0.1, 1.0))
row("nan as order", lambda: fht(a, 0.1, np.nan))
row("offsets", lambda: fhtoffset(np.array([0.1, 0.2]), np.array([[1.0], [2.5]]), 0.3, bias=0.1))
for name, f in [("scalar", lambda: fht(1.0, 0.1, 1.0)), ("empty", lambda: fht([], 0.1, 1.0)), ("dln 0", lambda: fht(a, 0, 1.0)), ("offset, dln 0", lambda: fhtoffset(0.0, 1.0)),
                ("complex", lambda: fht(a + 1j, 0.1, 1.0)), ("no order", lambda: fht(a, 0.1, None)), ("text", lambda: fht(a, "x", 1.0)), ("no bias", lambda: ifht(a, 0.1, 1.0, 0.0, None)),
                ("keyword", lambda: ifht(a=a, dln=0.1, mu=1.0))]:
    row(name, f)
# multipliers whose squares are over or under the range of a double
for args in [(0.1, 2000, 0.0, 48), (0.1, 300.5, 0.0, 60), (0.1, 2000, 0.0, -60)]:
    row(f"ifht{args}", lambda: ifht(a[:4], *args))
    row(f"back{args}", lambda: ifht(fht(a[:4], *args), *args))
for n in (4096, 5000):
    x = np.exp((np.arange(n) - (n - 1) / 2) * 0.01)
    row(f"{n} points", lambda: fht(x**2 * np.exp(-x * x / 2), 0.01, 1.0)[n // 2:n // 2 + 200:40])

# memory: each call with the smallest bound that `_algos.room` admits it with; none may be refused after its start
if ours:
    import _algos, _skltree

    call = _algos.call

    def within(bound, f):
        """What f gives with no more memory than this beside what earlier instances still hold, or None without enough."""
        _skltree._test_bound(int(bound) + _algos._state()[0])
        try:
            return f()
        except MemoryError:
            return None
        finally:
            _skltree._test_bound(None)

    def tight(area, kernel, arrays, numbers, functions=(), rng=None):
        sizes = [0 if x is None else x.size for x in arrays]
        low, high = 1e6, 1e8
        while high / low > 1.005:
            middle = math.sqrt(low * high)
            low, high = (low, middle) if within(middle, lambda: _algos.room(area, kernel, sizes, numbers) or True) else (middle, high)
        # (what is refused at the start gives up no instance the second time; what is refused in the middle does every time)
        while (got := within(high, lambda: call(area, kernel, arrays, numbers, functions, rng))) is None:
            lost = _algos._state()[1]
            if within(high, lambda: call(area, kernel, arrays, numbers, functions, rng)) is None and _algos._state()[1] != lost:
                raise SystemExit(f"{kernel}: refused after the start")
            high *= 1.01
        return got

    big = np.ones((1, 65536))
    _algos.call = tight
    try:
        fht(big, 0.01, 1.0), fht(big[:, :40000], 0.01, 1.0, bias=0.1), fhtoffset(np.full(200000, 0.1), 1.0)
    finally:
        _algos.call = call
print("refused after the start: 0")
