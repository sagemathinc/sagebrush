# scipy.special.hyp0f1, complex hyp1f1, and hyp1f1 and hyperu where their first kernel refuses (engine/algo-kummer-hyp1f1).
# Down to "own": SciPy 1.18.1's output.  After it: against mpmath 1.3.0's values, where SciPy is wrong or has none.
import numpy as np
from scipy.special import hyp0f1, hyp1f1, hyperu

inf, nan = float("inf"), float("nan")
f32, c64 = np.float32, np.complex64


def text(v):
    one = lambda x: repr(x) if x != x or x in (inf, -inf) else "%.6g" % (x + 0.0)
    return one(v) if type(v) is float else "(%s, %s)" % (one(v.real), one(v.imag))


def show(tag, f, *args):
    try:
        r = f(*args)
        print(tag, type(r).__name__, np.asarray(r).dtype, np.shape(r), *[text(v) for v in np.asarray(r).ravel().tolist()])
    except (TypeError, ValueError) as e:
        print(tag, type(e).__name__, str(e).strip())


# loops, shapes, wrong arguments
fixed = np.array([1.5, 2.5])
fixed.flags.writeable = False
for z in (2, 2.5, True, f32(1.25), np.int8(2), np.int64(2), [1, 2], (2, 3), np.array([[.5], [1.5]], f32), fixed, np.arange(8.)[6:1:-2],
          [], np.ones((0, 2)), 1 + 2j, c64(1 + 2j), np.complex128(-2 + 1j), np.array([1 + 1j, 2 - 3j], c64), np.array([[1j, 2], [3, 4j]]).T, None, "a", [None]):
    for b in (1, f32(2.5), np.int32(3), fixed):
        show("0F1", hyp0f1, b, z)
    show("1F1", hyp1f1, 2, f32(1.5), z)
    show("1F1", hyp1f1, [[1], [2]], 2.5, z)
show("0F1", hyp0f1, 1j, 2)
show("1F1", hyp1f1, 1, 2j, 1)
show("U", hyperu, 1, 2, 1j)
show("0F1", hyp0f1, 1)
show("0F1", hyp0f1, np.ones(2), np.ones((3, 3)))

# poles, NaN, infinite parameters
for b, z in [(0, 1), (-1, 0), (-2, nan), (nan, 1), (nan, 0), (1, nan), (inf, 3), (-inf, 3), (inf, nan), (-1.5, 2), (1, 0)]:
    show(f"0F1 {b} {z}", hyp0f1, b, float(z))
    show(f"0F1 {b} {z}", hyp0f1, b, complex(z))
    show(f"0F1 {b} {z}+1j", hyp0f1, b, complex(z, 1))
for a, b, z in [(1, 0, 1j), (1.5, -2, 2), (nan, 1, 1j), (1, nan, 1j), (1, 1, complex(nan, 1)), (0, 2.5, 1j), (inf, -1, 1j), (-3, 2, 1 + 1j)]:
    show(f"1F1 {a} {b} {z}", hyp1f1, a, b, complex(z))

# values
b, x, y = np.array([.3, 1.75, 12.5, -3.25, 40.]), np.array([.01, -3., 25., -90., 7.]), np.array([4., -.5, 0., 30., -60.])
show("values", hyp0f1, b, x)
show("values", hyp0f1, b, x + 1j * y)
show("values", hyp0f1, b.astype(f32), x.astype(f32))
show("values", hyp1f1, b[::-1], np.abs(b), x / 3 + 1j * y / 9)

print("own")


def close(tag, got, want):
    got, want = complex(got), complex(want)
    d = 0.0 if got == want else abs(got - want) / abs(want)
    print(tag, "right" if d <= 1.7e-16 else (got, want, d))


# SciPy: off in the eighth digit and earlier, 0, or NaN
close("1F1", hyp1f1(0.6387974574539588, -0.0445162654408202, (-22.257012866714987-35.80987520020586j)), (0.40581622259622335-0.32200245237465264j))
close("1F1", hyp1f1(0.1688674, 0.12397993, (-295.18+143.98j)), (-0.12441485863165667-0.009582864268074141j))
close("1F1", hyp1f1(1.93, -1.88, (-125.5-109.5j)), (0.00012226014433228054-0.0008188689986679131j))
close("1F1", hyp1f1(-0.0396, 0.4045, (49.38-249.24j)), (1.827950220933245e+19-8.642849437983052e+18j))
close("1F1", hyp1f1(1.5, 2.5, 1e+25j), (-4.578867002029926e-26-1.428404623969216e-25j))
close("1F1", hyp1f1(1.5, 2.5, (-1000000000000+1000000000j)), (1.3293378956691806e-18+1.994007674340205e-21j))
close("1F1", hyp1f1(26.5, -30.25, (-13.2-4e-05j)), (580384.7033702909-277.7879867898768j))
close("1F1", hyp1f1(22426.642441533328, -26412.502413344468, 457.15775833471173), 1.0903084950936376e-166)
close("0F1", hyp0f1(1000.5, -3000.0), 0.049637557596300064)
close("0F1", hyp0f1(33475.0, -36.38), 0.9989138091351862)
close("0F1", hyp0f1(19.81, 300.0), 167377.72738634516)
close("0F1", hyp0f1(-5.972, 559.0), 2.3550246636308436e+27)
close("0F1", hyp0f1(70.98, -216000000.0), -1.091162911583495e-194)
close("0F1", hyp0f1(0.5, -1e+30), -0.4556551958648791)
close("0F1", hyp0f1(-6.5, (-40000+30000j)), (-3.028634412270023e+74+1.549727835155738e+74j))
close("0F1", hyp0f1(12.25, (10000+10000j)), (2.0205460736264326e+77-1.7976732196789569e+78j))

# limits; the finite sum a = -m, b = -n (SciPy: nan, 0 or inf)
print(hyp0f1(1, inf), hyp0f1(-.5, inf), hyp0f1(1, -inf), hyp0f1(.25, -inf), hyp0f1(1, 1e6), hyp1f1(-1, -2, 1j), hyp1f1(0, -2, 1j), hyp1f1(2, inf, 1j))
# far elements among ordinary ones, in both loops: each in its place, the others as alone
hard = 22426.642441533328, -26412.502413344468, 457.15775833471173
a, b, x = np.array([(1., 2., 2.), hard, (2., 3., 3.), hard, (3., 3., 3.)]).T
got = hyp1f1(a, b, x)
print(got[::2].tolist() == [float(hyp1f1(*v)) for v in ((1, 2, 2), (2, 3, 3), (3, 3, 3))], got[1] == got[3] == 1.0903084950936376e-166)
a, b, x = np.array([(1, 2, 2), (3916, -6278.5, 989), (3, 3, 3)], f32).T
print(hyp1f1(a, b, x), hyp1f1(a, b, x).dtype)
# an element that needs more work than the first limits allow (here lower ones): once more with larger ones, it alone
import _algos
from _packs import kummer_hyp1f1
kernel, passes, first = _algos.call, [], kummer_hyp1f1._FIRST
try:
    _algos.call = lambda *a: (passes.append((a[2][1].size, *a[3][1:])), kernel(*a))[1]
    kummer_hyp1f1._FIRST = 500, 150
    got = hyp1f1([1, -2000.5, 2], [2, 3.25, 3], [1j, 40 + 1e-300j, 2j]).tolist()
finally:
    _algos.call, kummer_hyp1f1._FIRST = kernel, first
print(passes, got == [complex(hyp1f1(1, 2, 1j)), complex(hyp1f1(-2000.5, 3.25, 40 + 1e-300j)), complex(hyp1f1(2, 3, 2j))])
close("1F1", got[1], (-52.09105610202866-8.373245055249635e-298j))
# out of reach: said in words, with the element
try:
    print(hyp1f1([1, 1.5], 2.5, [1, 1e19 + 1e19j]))
except NotImplementedError as e:
    print(e)

# a call that starts has the memory it needs: at the least bound that lets it start none is refused later
import _skltree
rng, refused, page = np.random.RandomState(4), 0, 65536
for which, n, size, im, more in [(0, 1, 3e3, 0, 1), (1, 3, 40., 0, 1), (2, 5, 100., 0, 1), (0, 20000, 5., 1, 1), (1, 3000, 9., 1, 1), (2, 1000, 9., 0, 1), (1, 1, 2e3, 0, 1),
                                 (0, 60000, 3., 0, 1), (1, 20, 100., 1, 4), (2, 5, 300., 0, 4)]:
    a, b, x, y = (rng.rand(4, n) - .4) * size
    call = [None if which == 0 else a, b, abs(x) if which == 2 else x, y if im else None], (which, 200000 * more, 12000 * more)
    lengths = [0 if v is None else n for v in call[0]]

    def fits(pages):
        _skltree._test_bound(pages * page)
        try:
            return _algos.room("kummer", "hyp1f1", lengths, call[1]) is None
        except MemoryError:
            return False

    lo, hi = 1, 4096
    while lo < hi:
        mid = (lo + hi) // 2
        lo, hi = (lo, mid) if fits(mid) else (mid + 1, hi)
    fits(hi)
    try:
        _algos.call("kummer", "hyp1f1", *call)
    except MemoryError:
        refused += 1
    finally:
        _skltree._test_bound(None)
print("refused after the start:", refused)
