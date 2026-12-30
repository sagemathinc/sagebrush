# Values, layouts and refusals of the real zeta kernel (src/runtime/zeta.ts).
#
# Every row printed here is compared with scipy_zeta_fast.out, which does not
# come from Sagebrush: notes/zeta/reference.py wrote its last column. For
# a finite x, q in the domain that is the exact value to 60 digits rounded
# once to a double. For nan, infinities, poles and x < 1 it is SciPy 1.18.1's
# convention. To add a row, extend r or h and run
#     node dist/src/cli.js test/scipy_zeta_fast.py | python notes/zeta/reference.py > new.out
# The test allows 1 ulp, 4 where x < 0 (the reflection), and what
# scipy-zeta-fast.test.ts lists for some rows with odd x and q < 0.
import math
import numpy as np
import scipy.special as sc

inf, nan = float('inf'), float('nan')
pole = [1 + sign * 10.**-k for k in range(1, 16) for sign in (-1, 1)]
r = [nan, -inf, inf, 0., -0., 1., 1.0000000000000002, 0.9999999999999999,
     5e-324, -5e-324, 1e-17, -1e-16, 0.049999, -0.05, 0.5, 2., 4., 60.,
     61., 1100., 1e308, -1e308, -1., -2., -4., -180., -260., -259., -261.,
     -262.00000000000006, -263., -265., -301., -1.9999999999999998,
     1.938829846123791, 37.603099187665705, 628.6876174164844,
     0.07072394602589327, -23.999999999999996, -23.394522133526518,
     -110.75340260234609, -139.40053374451975] + pole
# Around the linear expansion at 0, and Stirling's lower end.
r += [s * x for x in (9.993e-05, 1.3e-05, 1.1e-07, 1.7e-08, 1.1e-09, 9e-10) for s in (1, -1)]
r += [-5.9, -6.3, -6.9, -7.2, -7.7, -8.1]
# Adjacent doubles about overflow, on both sides of trivial zeros.
r += [-260.1697555144036, -260.1697555144037, -261.9998176087763, -261.99981760877637,
      -262.00018214323467, -262.0001821432347, -263.9999998963645, -263.99999989636456,
      -264.0000001036354, -264.00000010363544, -265.9999999999419, -265.99999999994196,
      -266.00000000005804, -266.0000000000581, -267.99999999999994, -268.]
h = [(x, q) for x in (nan, -inf, 0.9, 1., 2., 3., 2.5, inf)
     for q in (nan, -inf, -3., -2.25, -0., 0., 5e-324, 0.5, 1., 2., 1e8, 1e8+1, inf)]
h += [(1e308, 0.75), (1e308, 1.), (1e308, 1.25), (2., 1e300),
      (11.471079304023563, 0.7747767209378201), (11.616587557872315, 79.52880181548262),
      (31.931314906724978, 7801271204.535879), (1.1, 39.691066284838904),
      (1.0000005845745534, 3.272129199902562e+301)]
h += [(x, 0.75) for x in pole]
# x next to 1 and a tiny q: the pole term outweighs q^-x or is near it.
h += [(1.0000000000000004, 5.013916512673628e-18), (1.0000000000000002, 2.786460679483225e-16),
      (1.0000000000004077, 1.2014595033241407e-12)]
# Odd x at and next to half-integers, where the terms at negative and
# positive bases cancel, down to q = -1/2 + 2^-54.
h += [(x, q) for x in (3., 9., 35., 65., 1099.) for q in (-0.5, -1.5, -10.5)]
h += [(11., -12.500001449681722), (7., -51.49999374043123), (3., -1.4),
      (3., -1.498777893295415), (15., -34.497960683650554), (1031., -5.50000000358814),
      (3., -0.49999999999999994), (21., -0.49999999999999994), (33., -0.49999999999999994),
      (300., -0.49999999999999994), (21., -91.50000031246147),
      (15., -34.4), (3., -0.3), (3., -0.7), (5., -7.9), (13., -20.1),
      (889., -0.4999699455059587), (12., -36.16445203410122), (2., -0.5), (4., -51.68664211075554)]
# Next to real zeros in q: whatever the sums drop is all of the result.
h += [(3., -36.49999625122338), (7., -10.499999999974134), (5., -38.49999999983124)]
# A long head, close to the work limit (the array's rows share it).
h += [(2., -906887.7149017528), (3., -9954.469778341867)]
# Overflow at a pole, signed for odd x, and a finite difference of two
# overflowing powers.
h += [(3., -1e-200), (3., -5e-324), (4., -1e-200), (345., -5.050369244230005), (345., -5.949630755769995),
      (27., -1.0000000000005036), (27., -0.9999999999999999), (1075., -0.4999830706541702),
      (1031., -5.500000004), (1018., -65.49950356417375), (1101., -2.4999999999999996), (1101., -2.5)]
# x above 64, sums crossing a binade (q + k rounds), subnormal results.
h += [(123.48052956799233, 255.54131149118408), (113.63898243100263, 511.11527275087843),
      (110.30823542955909, 63.0636084176567), (46.46567234644282, 31.091463067079122),
      (51., 31.491693869538683), (64., 27.5), (65., 40.), (300., 98.5), (700., 2.5), (1070.1609073151042, 1.224165066367709), (1101., 1.9),
      (5679.773363875042, 0.8826437346232152), (45563861751.396095, 1.0000000000030258),
      (164.99086533342864, 76.39546498445986), (178.43751767775916, 53.74194720401447),
      (229., 22.), (40.584236129131405, 86952852.29568388), (59.22862539938051, 131.0548927129868)]

# Compare bytes between the scalar, 0-d, length-one, reversed and _real
# forms, including the sign of zero.
for args in [(np.array(r),), tuple(np.array(h).T)]:
    real = (sc._zeta_1 if len(args) == 1 else sc._zeta_2)._real
    values = sc.zeta(*args)
    assert values.tobytes() == sc.zeta(*[a[::-1] for a in args])[::-1].tobytes()
    for row in zip(*args, values):
        inputs = tuple(float(x) for x in row[:-1])
        scalar = sc.zeta(*inputs)
        zero = sc.zeta(*[np.array(x) for x in inputs])
        single = sc.zeta(*[np.array([x]) for x in inputs])[0]
        helper = np.float64(real(*inputs))
        assert type(scalar) is type(zero) is np.float64
        for y in (row[-1], zero, single, helper):
            assert y.tobytes() == scalar.tobytes(), (inputs, y, scalar)
        print(inputs + (float(scalar),))

for q in (0., -0.):
    assert sc.zeta(2., q) == inf and sc.zeta(2., np.array([q]))[0] == inf
    assert sc.zeta(q).tobytes() == np.float64(-0.5).tobytes()
assert sc.zeta(-2.).tobytes() == np.float64(0.).tobytes()

# Include both real loops and integer / boolean inputs. A weak scalar
# with a strong argument may select a different loop, so compare like
# dtypes and check the weak-scalar cast separately below.
for x in (True, False, 2, -259, np.int16(3), np.float32(0.5), np.float64(0.5)):
    for args in [(x,), (x, x)]:
        scalar = sc.zeta(*args)
        zero = sc.zeta(*[np.array(t) for t in args])
        vector = sc.zeta(*[np.array([t]) for t in args])
        assert scalar.dtype == zero.dtype == vector.dtype
        assert scalar.tobytes() == zero.tobytes() == vector.tobytes()
for dtype in (np.float32, np.float64):
    xs = np.array([2., 3., 2.5], dtype=dtype)[::-1]
    qs = np.array([0.5, 1., 2.], dtype=dtype)[::-1]
    matrix = sc.zeta(xs[:, None], qs)
    assert matrix.dtype == dtype
    for i, x in enumerate(xs):
        for j, q in enumerate(qs):
            assert matrix[i, j].tobytes() == sc.zeta(x, q).tobytes()
# mpmath, 50 digits. polygamma(1, q) = zeta(2, q).
assert float(sc.polygamma(1, 0.5)) == 4.934802200544679
assert sc.polygamma(1, [0.5, 2.]).tolist() == [4.934802200544679, 0.6449340668482264]
# n = 0 (psi) beside another order; psi(2) = 1 - Euler's constant.
assert np.allclose(sc.polygamma([0, 1], 2.), [0.42278433509846713, 0.6449340668482264], rtol=1e-15, atol=0)
# A Python int with a boolean is a default integer first, as in SciPy.
for args in [(np.array([True]), 2), (2, np.array([True])), (True, 2), (2, np.bool_(True))]:
    assert sc.zeta(*args).dtype == np.float64
assert sc.zeta(np.array([True]), True).dtype == np.float32

# Borwein's accelerated eta series, using integer weights. Compare on
# both sides away from the ill-conditioned quotient at s = 1.

def borwein(s):
    n = 30
    d = [1]
    for i in range(1, n + 1):
        d.append(d[-1] + n * math.factorial(n + i - 1) * 4**i //
                 (math.factorial(n - i) * math.factorial(2*i)))
    eta = math.fsum((-1)**k * ((d[n] - d[k]) / d[n]) * (k + 1.)**-s for k in range(n))
    return eta / -math.expm1((1 - s) * math.log(2))


def close(a, b):
    assert math.isclose(float(a), float(b), rel_tol=3e-14), (a, b)


grid = [0.125, 0.375, 0.5, 0.75, 1.125, 1.5, 2., 3.25, 4., 7.5, 10.]
for s, y in zip(grid, sc.zeta(np.array(grid))):
    close(y, borwein(s))
for y, ref in zip(sc.zeta(np.array([2., 4., -1., 0.])),
                  [math.pi**2/6, math.pi**4/90, -1/12, -0.5]):
    close(y, ref)
x = np.array(grid[4:])
for s, z, reflected, h1 in zip(x, sc.zeta(x), sc.zeta(1 - x), sc.zeta(x, 1.)):
    close(z, h1)
    close(reflected, 2 * (2*math.pi)**-s * math.cos(math.pi*s/2) * math.gamma(s) * z)

# For a positive decreasing summand, the tail exceeds its integral by
# at most the first omitted term. Include roundoff in the endpoints.
qs = np.array([0.125, 0.75, 1., 3.5, 100.])[::-1]
for s in (1.125, 1.75, 2.5, 5.):
    for q, y, shift in zip(qs.tolist(), sc.zeta(s, qs), sc.zeta(s, qs + 1)):
        close(y, shift + q**-s)
        n = 256
        lower = math.fsum((q + j)**-s for j in range(n)) + (q + n)**(1-s)/(s-1)
        assert lower * (1-1e-14) <= y <= (lower + (q+n)**-s) * (1+1e-14)

# Cast the weak scalar before computing in double. Reversed input, rank
# expansion and mixed precision must follow the existing ufunc loop.
a = np.array([1.25, 2., 3.], dtype=np.float32)[::-1]
b = np.array([[0.5], [1.5]])
before = sc._zeta_fast[0]
w = sc.zeta(a, 0.123456789)
v = sc.zeta(a, b)
assert sc._zeta_fast[0] == before + 2
assert w.dtype == np.float32 and v.dtype == np.float64 and v.shape == (2, 3)
assert np.array_equal(w, np.array([sc.zeta(float(s), float(np.float32(0.123456789))) for s in a], dtype=np.float32))
assert v.tolist() == [[8.41439832211716, 4.934802200544679, 6.333967529208202],
                      [0.41439832211716, 0.9348022005446793, 3.95555329920276]]
# The smallest double, from a power that underflows before the sum does.
for q in (9e307, 1e308, 1.5e308):
    tiny = float(sc.zeta(2.05, q))
    assert tiny == 5e-324 and sc.zeta(np.array([2.05, 2.05]), q).tolist() == [tiny, tiny], (q, tiny)
assert sc.zeta(2.1, 1e308) == 0 and sc.zeta(40., 1e300) == 0
# Nonzero column offsets, including q on a different slice.
s = np.array([0., 0., 45.249058580262464, 2., 0.])[2:4]
q = np.array([0., 31.026824710004323, 100.])[1:3]
for y, ref in zip(sc.zeta(s, q), [4.171849059852603e-68, 0.010050166663333571]):
    assert abs(float(y) - ref) <= math.ulp(ref), (y, ref)
assert sc.zeta(np.empty((2, 0))).shape == (2, 0)
before = sc._zeta_fast[0]
assert sc.zeta(np.array([2, 4])).shape == (2,)
assert sc._zeta_fast[0] == before + 1
before = sc._zeta_fast[0]
assert sc.zeta(np.array([2+1j])).dtype == np.complex128
assert sc.zeta(2+1j) == sc.zeta(np.array([2+1j]))[0]
assert sc._zeta_fast[0] == before

# The double helper also refuses excess work before the head starts, where
# the kernels are missing that do without it (test/packs/zeta_zeta_polylog.py).
import sys
sys.modules['_packs'] = None
started = sc._work_started[0]
try:
    sc._zeta_2._real(2., -1000000.5)
    assert False
except NotImplementedError as exc:
    assert '1000000' in str(exc)
assert sc._work_started[0] == started

# At the aggregate limit and one term above. No element of a rejected
# call starts, even when the offending value occurs last.
sc.zeta(np.array([2., 3.]), np.array([-499999.5, -499999.5]))
for bad in ([-499999.5, -500000.5], [1., -1000000.5]):
    started = sc._work_started[0]
    try:
        sc.zeta(np.array([2., 3.]), np.array(bad))
        assert False
    except NotImplementedError as exc:
        assert '1000000' in str(exc)
    assert sc._work_started[0] == started
