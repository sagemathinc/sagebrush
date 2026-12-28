# scipy.special's real Bessel functions and MATLAB's (engine/algo-bessel-bessel-int).  The values are mpmath 1.3.0's, rounded
# once; types, shapes, warnings and errors are SciPy 1.18.1's: under it this program prints bessel_bessel_int.expected too
# (what only Sagebrush has, or where SciPy is wrong, is then left out).
import math, sys, warnings
from math import inf, nan
import numpy as np
from scipy import special as sc

OURS = sys.implementation.name != "cpython"

# function, order, argument, value: each method of the pack, and then values where SciPy is off, 0, infinite or NaN
VALUES = [
    ('jv', 1.35714, 0.635515, 0.16723067045428341),
    ('jv', 14.0, 4.31915, 4.021359183143522e-07),
    ('jv', 87.9327, 39.7805, 1.1815622869115177e-22),
    ('jv', -16.9615, 8.97604, 23.601851867841738),
    ('jv', 3.5, 30.7775, 0.1303290783703303),
    ('jv', 0.0, 5.2444, -0.09501262896530026),
    ('jv', 1.0, 1.25822, 0.5125621084120872),
    ('jv', 237.613, 341.573, -0.03742207365110073),
    ('jv', 12.5446, 34.4682, -0.11823555725582618),
    ('yv', 0.139794, 1.406, 0.21389878560255499),
    ('yv', 3.0, 5.67999, 0.2943010017541069),
    ('yv', 90.0889, 62.8243, -1598635.8286513393),
    ('yv', -14.7273, 12.4244, 0.5547520701213351),
    ('yv', 2.5, 53.5578, -0.10675984635996764),
    ('yv', 0.0, 24.8339, -0.14188901510362106),
    ('yv', 1.0, 0.56933, -1.3179598256146081),
    ('yv', 638.449, 799.834, -0.02710695826946316),
    ('yv', 2.79585, 49.7929, 0.07371606015932977),
    ('iv', 0.671768, 2.67324, 3.34843482289491),
    ('iv', 22.0, 22.8674, 29454.377472452004),
    ('iv', 71.3075, 60.5832, 176520760.0606193),
    ('iv', -1.81187, 10.7701, 4989.763414071635),
    ('iv', 8.5, 32.5301, 3069719681766.928),
    ('iv', 0.0, 27.1259, 46439374206.46635),
    ('iv', 1.0, 1.00266, 0.5670250368864892),
    ('iv', 715.112, 835.89, 9.971162766658621e+234),
    ('iv', 8.94922, 34.8229, 28253848906645.316),
    ('kv', 0.291048, 0.1515, 2.253223751200638),
    ('kv', 8.0, 24.0435, 3.351831011101096e-11),
    ('kv', 68.8967, 36.0945, 21195254.634108074),
    ('kv', -10.3, 18.8521, 2.7358836176400935e-08),
    ('kv', 6.5, 12.8063, 4.543180199075861e-06),
    ('kv', 0.0, 29.9967, 2.1396430303021528e-14),
    ('kv', 1.0, 1.10461, 0.5059560708313696),
    ('kv', 484.591, 667.819, 1.1161535982843466e-218),
    ('kv', 12.6313, 39.8994, 6.596445783702695e-18),
    ('ive', 2.05299, 1.0258, 0.0471767574200948),
    ('ive', 6.0, 34.8618, 0.04021213293780995),
    ('ive', 98.9068, 82.6485, 1.1994471116030827e-25),
    ('ive', -4.86478, 1.18004, 9.423711387356175),
    ('ive', 5.5, 48.234, 0.04196612593413478),
    ('ive', 0.0, 11.7086, 0.11789966395193689),
    ('ive', 1.0, 1.39102, 0.21842871668656336),
    ('ive', 498.492, 779.675, 1.0506107835069543e-69),
    ('ive', 19.5149, 55.0602, 0.0017046522147656034),
    ('kve', 2.43556, 2.43253, 2.091159797318112),
    ('kve', 6.0, 22.2975, 0.5791700638510481),
    ('kve', 111.923, 97.8957, 3.5007153258521106e+24),
    ('kve', -7.57289, 9.95745, 5.577047411186964),
    ('kve', 0.5, 30.7623, 0.22596987060773124),
    ('kve', 0.0, 26.0147, 0.24456952725525313),
    ('kve', 1.0, 0.323008, 3.8794900944147206),
    ('kve', 461.156, 640.165, 1.1597112450550003e+68),
    ('kve', 8.67907, 31.3568, 0.7224462370944311),
    ('iv', -1.5, 1e-300, -inf),
    ('jv', 80.5, 0.01, 9.094633182301688e-306),
    ('jv', 2.5, 100000.0, -9.012330916662912e-05),
    ('kv', 150.0, 1.0, 2.7135812385642483e+305),
    ('kve', 150.0, 1.0, 7.376278570836585e+305),
    ('ive', 2.0, 1e-152, 1.2500000000000002e-305),
    ('iv', 3.0, 1e-100, 2.0833333333333334e-302),
    ('iv', 100.0, 720.0, 7.098312758841151e+307),
    ('kv', 170.0, 720.0, 4.4424992047619914e-306),
    ('iv', 300.0, 1.0, 0.0),
    ('iv', 1.0000000000000002, 2.0, 1.5906368546373288),
    ('ive', -3.00001, 0.1, -0.14458004949380704),
    ('iv', 500.0, 710.0, 6.203049317094308e+232),
    ('jv', 0.5, 22.0, -0.0015056923282148614),
    ('yv', 3.0, 1000000.0, 0.00033104628059561726),
]
off = []
for i, (name, v, x, right) in enumerate(VALUES):
    got = float(getattr(sc, name)(v, x))
    # (next to a zero of J or Y the error is relative to the size of the function, which is above 1e-3 at these points)
    size = max(abs(right), 1e-3) if name in ("jv", "yv") and x > v else abs(right)
    if OURS and not (got == right or abs(got - right) <= 1.5 * math.ulp(size)):
        off.append((name, v, x, got, right))
print(len(VALUES), "values, off:", off)

# the ends: limits (SciPy: inf or nan for many; None where it agrees with neither), orders beyond any recurrence
ENDS = [("yv", -0.5, 0, 0.0), ("yv", -1.5, 0, 0.0), ("yv", -0.75, 0, inf), ("yv", -1, 0, inf), ("yve", 0, 0, -inf), ("jve", -0.5, 0, inf),
        ("iv", -1.5, 0, -inf), ("iv", -0.5, 0, inf), ("ive", inf, 0, 0.0), ("kv", nan, 0, nan), ("jv", 0.5, -1, nan), ("jv", 3, -0.0, -0.0),
        ("jv", 0, inf, nan), ("ive", 0, inf, nan), ("kve", 0, inf, nan), ("kv", 0, inf, 0.0), ("jv", inf, 3, 0.0), ("kv", inf, 3, inf),
        ("jv", 1e300, 1e300, 4.473073183964723e-101), ("yv", 3e6, 1.0, -inf), ("kv", 2e6, 1.0, inf), ("jv", 2e6, 3.0, 0.0)]
ONE = [("i0e", inf, 0.0), ("i1e", -inf, -0.0), ("k0e", inf, 0.0), ("k1e", inf, 0.0), ("k0", inf, 0.0), ("i0", inf, nan), ("j0", inf, nan), ("j1", -0.0, -0.0),
       ("y0", 0.0, -inf), ("y1", -1.0, nan), ("k0", 0.0, inf), ("k1", -1.0, nan), ("k0", 710.0, 2.1e-310), ("i0", 710.0, 3.3e306)]
def same(a, b):
    return a != a and b != b or a == b and math.copysign(1, a) == math.copysign(1, b) or b not in (0, inf, -inf) and abs(a - b) <= 0.03 * abs(b)
if OURS:
    off = [(n, v, x, got) for n, v, x, right in ENDS if not same(got := float(getattr(sc, n)(v, x)), right)]
    off += [(n, x, got) for n, x, right in ONE if not same(got := float(getattr(sc, n)(x)), right)]
print("ends, off:", off)

# the functions of fixed order are those of any order; yn and kn; jve and yve are jv and yv for real arguments
x = np.linspace(0.05, 40, 300)
for n, (f, v) in {"j0": ("jv", 0), "j1": ("jv", 1), "y0": ("yv", 0), "y1": ("yv", 1), "i0": ("iv", 0), "i1": ("iv", 1), "i0e": ("ive", 0),
                  "i1e": ("ive", 1), "k0": ("kv", 0), "k1": ("kv", 1), "k0e": ("kve", 0), "k1e": ("kve", 1)}.items():
    if not np.allclose(getattr(sc, n)(x), getattr(sc, f)(v, x), rtol=1e-12, atol=1e-15):
        print(n, "differs from", f)
print(all(np.allclose(f(3, x), g(3, x), rtol=1e-12, atol=1e-15) for f, g in ((sc.yn, sc.yv), (sc.kn, sc.kv), (sc.jve, sc.jv), (sc.yve, sc.yv))))

# (long arrays of both: each argument with its own order)
v = np.arange(1000) % 7 + 0.5
z = 1 + np.arange(1000) / 100
print(all(np.array_equal(sc.kv(v, z)[k::7], sc.kv(k + 0.5, z[k::7])) for k in range(7)))

def show(name, *args):
    with warnings.catch_warnings(record=True) as caught:
        warnings.simplefilter("always")
        try:
            r = getattr(sc, name)(*args)
            said = "%s %s %s %s" % (type(r).__name__, r.dtype, r.shape, " ".join("%.5g" % t for t in np.ravel(r)[:8]))
        except (TypeError, ValueError) as e:
            said = "%s: %s" % (type(e).__name__, e)
    print(name, said.rstrip(), *["%s: %s" % (w.category.__name__, w.message) for w in caught])

grid = np.arange(1.0, 13.0).reshape(3, 4)
fixed = np.array([0.5, 2.0])
fixed.flags.writeable = False
for a in ((1, 2), (True, True), (1.5, [1, 2, 3]), ([[0], [1.5]], [1, 2, 3]), ([0, 1, 2, 3], grid), (2.5, grid[::-1, ::2]), (0.5, grid.T), (1, []), ([], 1.0),
          (1, np.empty((2, 0))), (0.5, fixed), (1.5, np.arange(1.0, 6.0)[::-2]), (np.float32(0.5), 100000.1), (np.float32(1.5), np.array([1, 2], "f")), (np.int64(1), np.float32(2)), (np.array([1, 2], "i2"), 1.5), ([1, 2], [1, 2, 3]),
          (np.ones(3), grid), (1j, 1.0), (1, "a"), (1,), (1, 2, 3, 4)):
    show("jv", *a)
    show("kn" if len(a) == 2 and type(a[0]) is int else "kve", *a)
for a in ((2.7, 1.0), (nan, 1.0), (1.0, np.float32(1)), (1, np.float32(1)), ([1.5, 2], [1.0, 2.0])):
    show("yn", *a)
for a in ((2,), (np.array([1, 2], "i1"),), (1, 2, 3), (1j,), ([],), (np.float32(2),)):
    show("i1e", *a)
    show("j0", *a)

if OURS:
    from _packs.bessel_bessel_int import matlab, values
    import _algos, _skltree
    # an order beyond 32 bits, which SciPy cuts
    assert sc.kn(2**40, 1.0) == inf and sc.yn(2**40, 1.0) == -inf
    # MATLAB's: above the cut for Z < 0 (order, Z, scaled, the two parts)
    for name, v, z, scaled, re, im in [
    ('besselj', 0.3, -2.0, 0, 0.25021669162115295, 0.3443937305474659),
    ('besselj', 2.0, -3.0, 0, 0.4860912605858911, 0.0),
    ('besselj', -1.7, -4.5, 1, 0.21109217558531157, 0.29054345402854936),
    ('bessely', 0.3, -2.0, 0, 0.21364983390203615, 0.2063696145478742),
    ('bessely', 2.0, -3.0, 0, -0.16040039348492374, 0.9721825211717822),
    ('bessely', -1.7, -4.5, 1, 0.08701079735234694, 0.3024242628090717),
    ('besseli', 0.3, -2.0, 0, 1.2799834950915179, 1.7617461411454682),
    ('besseli', 2.0, -3.0, 0, 2.245212440929951, 0.0),
    ('besseli', -1.7, -4.5, 1, 0.0794670258786681, 0.10937697769301366),
    ('besselk', 0.3, -2.0, 0, 0.06820482224246452, -6.9351273943835485),
    ('besselk', 2.0, -3.0, 0, 0.06151045847174204, -7.053542910173942),
    ('besselk', -1.7, -4.5, 1, 5.5830446845295844e-05, -0.42481193856001853),
    ]:
        got = complex(matlab(name, v, z, scaled))
        if max(abs(got.real - re), abs(got.imag - im)) > 2 * math.ulp(abs(complex(re, im))):
            print(name, v, z, got, re, im)
    assert matlab("besselj", 2, [-3.0, 3.0]).dtype == float and matlab("besseli", [[1], [2]], [1.0, -0.5]).shape == (2, 2)
    # memory: whatever is let in ends with its result, under a bound that refuses some
    after = refused = 0
    for t, n in enumerate((1, 3000, 60000, 90000, 100, 120000, 45000, 200000, 30000, 80000, 150000, 7)):
        v, z, two = np.full(1 if t % 3 == 0 else n, 0.5), np.full(1 if t % 3 == 1 else n, -2.0), t % 2
        _skltree._test_bound(3 * 2**20)
        try:
            _algos.room("bessel", "bessel_int_matlab" if two else "bessel_int", (v.size, z.size), (0, 0) if two else (0,))
        except MemoryError:
            refused += 1
        else:
            try:
                (matlab if two else values)("besselj" if two else "jv", v, z)
            except MemoryError:
                after += 1
        finally:
            _skltree._test_bound(None)
    assert 0 < refused < 12, refused
    print("refused after the start:", after)
    # without the kernels' code what worked before does, and the rest says so
    kept = {m: sys.modules.pop(m) for m in [*sys.modules] if m.startswith("_packs")}
    sys.modules["_packs"] = None
    assert abs(sc.jv(2.5, 3.0) - 0.4127100322097159) < 1e-15 and abs(sc.kv(1, [2.0])[0] - 0.13986588181652243) < 1e-15
    try:
        print("no kernel:", sc.k0(1.0))
    except ImportError:
        pass
    del sys.modules["_packs"]
    sys.modules.update(kept)
else:
    print("refused after the start: 0")
