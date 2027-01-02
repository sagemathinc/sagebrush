# The zeta family's kernels (engine/algo-zeta-zeta-polylog) where people call them: scipy.special's zetac, spence and
# zeta(x, q), Sage mode's polylog, dilog, hurwitz_zeta and zeta.  The values in zeta_zeta_polylog.expected are mpmath
# 1.3.0's at 40 digits and more, rounded; types, shapes, nan and the sides of the cut are SciPy 1.18.1's.
import sys
import numpy as np
import scipy.special as sc

nan, inf = float("nan"), float("inf")


def show(tag, *values):
    print(tag, *["%.14e" % v if isinstance(v, float) else "%.14e%+.14ej" % (v.real, v.imag) for v in values])


# next to zeros of zetac (zeta(x) - 1 has no right digit there), past SciPy's 0, and many at once
show("zetac", *sc.zetac(np.array([-18.06775073175031, -18.0677, -20.5, -30.5, 3.5, 130.0, inf])).tolist(), float(sc.zetac(-18.06775073175031)))
show("zetac of 3000", *sc.zetac(np.linspace(1.5, 60, 3000))[[0, 100, 2999]].tolist())
# next to 0, where 1 - z loses digits; the cut, by the sign of a zero; outside the domain
show("spence", *sc.spence(np.array([0.0, 1e-300, 1e-9, 0.2, 0.25, 0.5, 1.0, 3.0, 1e300, -1.0, nan, inf])).tolist())
print(repr(float(sc.spence(4.847794614745762e-11))))  # (6 units less without that)
show("spence complex", *sc.spence(np.array([-3, complex(-3, -0.0), complex(-0.1, 0.0), complex(-0.1, -0.0), 1e-8 - 3e-8j, 0.1 + 0.2j, 2 - 5j])).tolist())
print(sc.spence(complex(inf, 0)), sc.spence(complex(1, nan)))
# far below q = 0, one term after another would be too many
show("zeta(x, q)", *sc.zeta([[2.0], [3.0], [20.0]], [-1e7 - 0.25, -1e12 - 0.5, 1.5]).ravel().tolist())
print(sc.zeta([2.0, 2.5, 0.5, 1.0], -1e7 - 0.25).tolist())

g = np.arange(12.0).reshape(3, 4) + 1.5
readonly = np.array([2.0, 3.0])
readonly.flags.writeable = False
for f in (sc.spence, lambda x: sc.zetac(-19 - np.asarray(x))):
    said = []
    for x in (3, [2.0, 3], [], np.empty((2, 0)), [[2.5]], np.float32(2.5), np.array([2.5, 3.5], np.float32), np.arange(2, 4),
              readonly, g[:, ::2], g[::-1], np.asfortranarray(g), g.T):
        y = f(x)
        said.append("%s %s %s %s" % (type(y).__name__, y.dtype, y.shape, ["%.4e" % v for v in np.ravel(y)[:3]]))
    print(*said, sep="; ")
print(sc.spence(np.array([1 + 1j], np.complex64)).dtype, type(sc.spence(1 + 1j)).__name__)
for f, x in ((sc.zetac, 1j), (sc.spence, "a"), (sc.spence, [None])):
    try:
        print(f(x))
    except TypeError as e:
        print("TypeError", e)

# Sage mode, by what its functions ask
import _sage_expr


def sage(name, *a):
    try:
        return _sage_expr._special_value(name, a)
    except NotImplementedError as e:
        return str(e)


show("polylog", *[sage("polylog", s, z) for s, z in ((2.5, 0.5), (0.5, -3.0), (-1.5, 0.3), (-25.0, 0.3), (101.0, -7.0), (3.0, 0.5), (-15.0, 0.3), (0.5, 0.0))])
show("polylog, from below", *[sage("polylog", s, z) for s, z in ((2.5, 2.0), (3.0, 2.0), (-8.25, 404.5), (2.5, 1 + 2j), (2.5, complex(2, 1e-9)))])
show("dilog", sage("dilog", 0.3), sage("dilog", -5.0), sage("dilog", 2.0))
show("hurwitz_zeta", *[sage("hurwitz_zeta", s, a) for s, a in ((-1.5, 0.5), (-201.0, 0.3), (2.0, -0.5), (-0.99, 3.0), (25.5, 852.25))])
show("zeta", sage("zeta", -20.5), sage("zeta", 1.5))
print(sage("polylog", 0.5, 1.0), sage("polylog", 1.0, 1.0), sage("hurwitz_zeta", 1.0, 2.0), sage("hurwitz_zeta", 2.5, -0.5))
print(sage("polylog", -200.5, 0.9), sage("polylog", -400.0, complex(-1, 0.01)) == sage("polylog", -200.5, 0.9), sep="; ")

# Lerch's Phi, which has no public name yet
from _packs import zeta_zeta_polylog as side
show("Phi", *side.lerch_phi([0.25, -1, 0.5j, 1], [2.5, 0.5, -3.0, 2.0], [0.75, 1.25, 2.5, 0.5]).tolist())
try:
    side.lerch_phi([0.25, 0.75], 2.0, 0.5)
except NotImplementedError as e:
    print(e)

# what a kernel says it needs is enough: a call that is let in is not refused halfway
import _algos, _skltree
refused = begun = 0
rng = np.random.default_rng(1)
try:
    for k in range(12):
        name, arrays = [("zetac", 1), ("hurwitz", 2), ("polylog", 3), ("lerch", 4), ("spence", 1), ("spence", 2)][k % 6]
        n = int(rng.integers(1, 400000))
        numbers = (arrays,) if name == "spence" else ()
        a = [np.full(n if i == 0 or rng.random() < 0.5 else 1, nan) for i in range(arrays)]
        _skltree._test_bound(int(rng.integers(8, 30)) * 1024 * 1024)
        try:
            _algos.room("zeta", "zeta-polylog " + name, [len(x) for x in a], numbers)
        except MemoryError:
            continue
        begun += 1
        try:
            _algos.call("zeta", "zeta-polylog " + name, a, numbers)
        except MemoryError:
            refused += 1
finally:
    _skltree._test_bound(None)
print("refused after the start:", refused, "of some:", 3 <= begun < 12)

# without the kernels what worked before them still does, and the rest says why not
sys.modules["_algos"] = sys.modules["_packs"] = None
print("%.10f %.10f %.10f" % (sc.zetac(3.5), sc.zetac(-20.5), sc.spence(3.0)), "%.10f %.10f" % (sage("polylog", 3.0, 0.5), sage("hurwitz_zeta", 2.0, 0.5)))
for f in (lambda: sage("polylog", 2.5, 0.5), lambda: sage("hurwitz_zeta", -1.5, 0.5)):
    try:
        print(f())
    except ImportError:
        print("ImportError")
