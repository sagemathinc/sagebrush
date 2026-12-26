# scipy.special's Fresnel integrals of complex argument, the modified ones and the complex zeros (engine/algo-airy-fresnel).
# airy_fresnel.expected has mpmath 1.4.1's values at 60 digits or more, rounded to double, and SciPy 1.18.1's types and errors.
import math
import numpy as np
from scipy.special import fresnel, fresnel_zeros, fresnelc_zeros, fresnels_zeros, modfresnelm, modfresnelp


def show(label, *rows):
    for r in rows:
        print(label, type(r).__name__, r.dtype, r.shape, *["%s %s" % ((v.real + 0.0).hex(), (v.imag + 0.0).hex()) for v in np.ravel(r).tolist()])  # (no signs of zeros)


def raises(f, *a):
    try:
        print(f.__name__, "no error", f(*a))
    except Exception as e:
        print(f.__name__, type(e).__name__, e)


# A call that its need admits is not refused later: each under the lowest bound that lets it start
# (before all else: later the module has grown, and no bound is tight).
refused = 0
try:
    import _algos, _skltree
    from _packs import airy_fresnel as pack
except ImportError:  # (the reference)
    _algos = None
hard = np.array([complex(33.5, 1e-300), complex(1e308, 1e-300), 9.1 + 8.9j, 1e154 + 1e154j, 1 + 5e-324j])
for name, n, numbers, f in [("fresnel", 4096, (), lambda: pack.fresnel(np.zeros(4096, dtype=complex))),
                            ("fresnel", 5, (), lambda: pack.fresnel(hard)), ("fresnel", 1, (), lambda: pack.fresnel(hard[2:3])),
                            ("fresnel_zeros", 0, (0, 1, 9), lambda: pack.fresnels_zeros(9)),
                            ("fresnel_modified", 4096, (), lambda: pack.modfresnelp(np.full(4096, np.inf))),
                            ("fresnel_modified", 3, (), lambda: pack.modfresnelp(np.array([1e308, -87.3, 8.1]))),
                            ("fresnel", 2000, (), lambda: pack.fresnel(np.full(2000, 0j))),
                            ("fresnel_zeros", 0, (1, 1 << 40, 5), lambda: _algos.call("airy", "fresnel_zeros", (), (1, 1 << 40, 5))),
                            ("fresnel", 4096, (), lambda: pack.fresnel(np.zeros(4096, dtype=complex))),
                            ("fresnel_modified", 1, (), lambda: pack.modfresnelp(np.array([-1.0])))] if _algos else []:
    def starts(bound):
        _skltree._test_bound(bound)
        try:
            _algos.room("airy", name, {"fresnel": (n, n), "fresnel_modified": (n,)}.get(name, ()), numbers)
            return True
        except MemoryError:
            return False
    low, high = 0, 1 << 28
    while high - low > 1024:
        mid = (low + high) // 2
        low, high = (low, mid) if starts(mid) else (mid, high)
    try:
        starts(high)
        f()
    except MemoryError:
        refused += 1
    finally:
        _skltree._test_bound(None)
print("refused after the start:", refused)

# each part right, also where the other is far larger; next to a zero; both waves; an overflow
z = [0.5 + 0.25j, -1.3 + 0.7j, 2 - 3j, -4.5 - 0.1j, 3 + 1e-12j, 1e-20 - 2j, 1.7436674862 + 0.3057350636j, 7 + 0.001j, 9 - 8.5j,
     0j, 1.3334270183966663 + 1.0362951416682376j, 0.5 + 1e10j]
for w in z:
    show("fresnel", *fresnel(w))
x = [0.0, 0.3, 1, 2.5, 8, -0.5, -3, -8.5, 60]
show("modfresnelp", *modfresnelp(x))
show("modfresnelm", *modfresnelm(x))
# limits and what has none; beyond SciPy's range
show("limits", *modfresnelp([math.inf, 1e200]), modfresnelp(-math.inf)[0])
print("nan", np.isnan(modfresnelp([math.nan, -math.inf])[1]).tolist(), np.isnan(fresnel([complex(math.nan, 0), complex(math.inf, 1)])[0]).tolist())
print("real", *["%.14g" % v for r in fresnel([0.1, 1.5, -2, 31.7, 99.3, 1234.5678, 76543.21, 9876543.2101, 1e155, 1.7e308, -math.inf]) for v in r])
# zeros in order, those that SciPy has nan for too
s, c = fresnel_zeros(12)
show("zeros", s, c)
show("zero 335", fresnels_zeros(335.0)[-4:])
print(len(fresnelc_zeros(True)))
# types and shapes; an array that is read-only, not contiguous
show("complex64", *fresnel(np.complex64(0.5 + 1j)))
show("float32", *modfresnelp(np.float32(0.5)))
show("int", *modfresnelp(np.array([[1], [2]])))
show("bool", *modfresnelm(True))
a = np.array([[1 + 1j, 5, 2j], [6, 0.5 - 1j, 7]])
a.flags.writeable = False
show("strided", *fresnel(a[:, ::2]), *fresnel(a.T))
show("empty", *fresnel(np.zeros((0, 2), dtype=complex)), *modfresnelp([]))
# more than one block
long = np.zeros(4099, dtype=complex)
long[4095:] = [1, 1j, -1, 2]
show("blocks", *[r[4094:] for r in fresnel(long)])
for f in (fresnel, modfresnelp):
    raises(f, "a")
    raises(f, None)
raises(modfresnelp, 1j)
for bad in (0, -1, 2.5, "a", None, 2 + 0j, math.nan, math.inf, [2, 3], np.array(2)):
    raises(fresnelc_zeros, bad)

# longer rows go to the kernel in blocks: with short ones the same numbers
if _algos:
    pack._BLOCK = 5
print("in blocks:", np.array_equal(fresnels_zeros(12), s), np.array_equal(fresnel(np.array(z))[1], [fresnel(w)[1] for w in z]))
