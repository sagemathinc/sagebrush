# scipy.special.hyp2f1 for a complex x, and for real rows that need more work than the runtime's own kernel does
# (engine/algo-hypergeo-hyp2f1).  The conventions, types and errors printed are SciPy 1.18.1's: up to "Sagebrush only"
# hypergeo_hyp2f1.expected is this file's output under CPython.  The values are mpmath's, the same at 60 and 220 digits;
# SciPy itself is far off in some.
import math
import warnings
import numpy as np
from scipy.special import hyp2f1 as f

warnings.simplefilter("ignore")
inf, nan = math.inf, math.nan


def show(v):
    return "%.9g" % (0 if abs(v) < 1e-13 else v)


# special points: a or b = 0, a polynomial, poles of c, x = 0 and 1, both sides of the cut, infinite and NaN arguments
for a, b, c in [(0, 2.5, 1.5), (-1, 2.5, 1.5), (-2, 0.5, -3), (-3, 0.5, -2), (1, 2, 0.0), (1, 2, -1), (1, 0.5, 2.5), (2, 1.5, 1.5), (-1, 2, -1),
                (0, inf, 2), (0, 2, inf), (-2, 3, inf), (2, inf, -3), (1, 2, -inf), (nan, 0, 1), (0, 1, nan)]:
    x = np.array([0, 1, 0.25 + 0.5j, -3 + 2j, complex(1.5, 0.0), complex(1.5, -0.0), complex(nan, 0), complex(0.5, nan)])
    if inf in (a, b, c) and a != 0:  # (SciPy: nan beside an infinite c where the limit is 1)
        x = x[2:4]
    if c == 0:
        x = x[1:]  # (SciPy's complex loop: nan at x = 0, its real one 1, as here)
    print(a, b, c, *[show(v.real) + "," + show(v.imag) for v in f(a, b, c, x).tolist()])

F, z = np.float32, np.array([0.25 + 0.5j, -2 + 1j, 0.1 - 0.2j, 3 + 0.5j])
fixed = z.copy()
fixed.flags.writeable = False
for args in [(1, 2, 3, 0.5j), (F(1), F(2), F(3), np.complex64(0.5j)), (F(1), F(2), F(3), 0.5j), (1.0, 2, 3, np.array(0.5j)), (1.5, 2, 3, z.astype("F")),
             (np.array([1, 2]), 2, 3, 0.5j), (np.array([1, 2], dtype="i1"), 2, 3, np.complex64(0.5j)), ([1, 2], 2, 3, [0.5j, 0.25]), ([[1.0], [2]], 2, 3, z[:3]),
             (np.empty((2, 0)), 1, 2, 0.5j), ([1.5], [2.0], [3.0], [0.5j]), (1.5, 2, 3, z[::-2]), (1.5, 2, 3, z.reshape(2, 2).T), (1.5, True, 3, fixed),
             (1j, 2, 3, 0.5), (1, 2, 3, "x"), (1, 2, 3j), (1, 2, [1, 2], np.ones(3) * 1j)]:
    try:
        y = f(*args)
        print(type(y).__name__, y.dtype, y.shape, *["%.6g,%.6g" % (v.real, v.imag) for v in np.ravel(y).tolist()])
    except Exception as e:
        print(type(e).__name__, str(e)[:60])

# (a complex64 x: the parameters are float32s first, and -0.999999999 is the pole -1)
for y in (f(1.0, 1.0, -0.999999999, np.complex64(0.5j)), f(1.0, 1.0, np.array([-0.999999999, 2.5]), np.complex64(0.5j)), f(0.1, 0.2, 0.3, np.complex64([0.5j, 0.25]))):
    print(y.dtype, *["%.6g,%.6g" % (v.real, v.imag) for v in np.ravel(y).tolist()])

print("Sagebrush only")
try:
    import _algos
    import _skltree
except ImportError:
    raise SystemExit

# a, b, c, Re x, Im x, Re F, Im F: each part within an ulp.  Between them: the ring around exp(i pi/3), both sides of the
# cut, c - a - b next to an integer, cancelling polynomials, a tiny part beside a large one
ROWS = [
    (2.680518, -1.864078, -1.924252, 0.010362, -0.399866, 0.6439783583431791, -0.45015688127390485),
    (-6.46701, 4.090698, -9.238095, 0.238913, -0.320812, 0.9750737639629438, -1.657537107337441),
    (2.148783, -2.983038, 0.248797, -0.309901, 0.252906, 9.899183560123017, -18.816907147829053),
    (-5.809081, -1.994495, -1.113213, -0.304885, -0.25893, 9.794740037554385, 37.50412135312713),
    (2.5651, -1.447373, -1.872659, 0.882506, -0.176589, -247.8077821063022, 9.631808535641897),
    (10.718849, 10.147461, 9.126, 0.442209, 0.783869, 0.529098973061547, -1.6290304118718733),
    (2.620177, 0.895442, 2.229335, -0.814047, -0.383832, 0.5170936700275149, -0.11031279003218819),
    (-6.734642, 7.031282, 3.879227, 0.757813, -0.485509, -0.17545665352547443, -0.26987417400372804),
    (-1.791932, -2.19389, 1.581751, -0.165223, 1.036919, 0.11147436239739598, 2.4229186852094897),
    (10.694416, -8.757891, 2.402647, -1.03539, -0.174547, 84123.08575481026, 132547.31394486694),
    (-1.05663, -1.978522, 1.682297, 0.920374, -0.505383, 2.151329807144945, -0.6400037208770493),
    (5.492913, 2.406835, 5.074893, -0.883122, 0.567975, 0.12838894020450242, 0.1184439448584493),
    (0.349592, 2.436503, -1.304158, 1.852638, 0.421585, 11.247461318383676, -26.00227034904643),
    (10.727237, 10.6348, -0.576069, -0.286708, -1.878243, 1.8956575082925142, 6.03462676626498),
    (1.4595, 2.695597, -2.50978, -0.550637, 1.818461, -6.206757805151747, -0.9906693691977138),
    (0.002972, -1.224879, 4.482243, -1.485693, 1.184363, 1.0012222697269444, -0.0010137862176695222),
    (-0.380782, -1.253357, 2.511984, 6.003057, 5.288034, 2.2554670396529715, 0.770549687443538),
    (-9.540874, -2.292652, 6.321652, -3.158245, 7.350203, 67.96870179218696, -1.8677185495841906),
    (2.773377, -1.555675, 2.350421, -5.62266, 5.690843, 15.79409372931478, -32.589100103916444),
    (-10.363124, -6.944908, -7.471392, 2.837642, 7.479825, -102596143.08729225, -37857440.075109735),
    (1.12446, -1.139156, 1.15064, -260.134752, -149.43196, 538.7167292965072, 362.29988077752427),
    (8.909037, 4.693755, 6.771923, -256.041471, -156.341821, -2.145700896340098e-13, -1.3792333449999428e-13),
    (-0.253646, -1.841897, 2.654177, 237.001881, 183.929629, 139.63931838629162, -830.4498109114426),
    (0.512199, -9.085605, -9.398549, -176.125753, -242.857405, 1.5775007651473565e+21, -1.796477010248434e+21),
    (0.5, 0.5, 1.0, 0.5, -0.8, 0.9987457117637752, -0.2562786165983066),
    (2.25, 0.5, 1.0, 0.5, -0.8, 0.3507903361784177, -0.8100285685113373),
    (-0.5, 0.5, 1.0, 0.5, -0.8, 0.9098986425590271, 0.2296782265605174),
    (0.5, 0.25, 1.75, 1.5, 0.0, 1.1788027455661678, 0.1528683389622225),
    (1.0, 2.0, 2.5, 1.5, 0.0, -1.7603459963009465, 1.8137993642342178),
    (0.5, 0.25, 1.75, 1.5, -0.0, 1.1788027455661678, -0.1528683389622225),
    (1.0, 2.0, 2.5, 1.5, -0.0, -1.7603459963009465, -1.8137993642342178),
    (0.5, 0.25, 1.75, 40.0, 0.0, 0.5939566157812264, 0.377753118237357),
    (1.0, 2.0, 2.5, 40.0, 0.0, -0.03990330408708668, 0.0014913818229521363),
    (0.5, 0.25, 1.75, 40.0, -0.0, 0.5939566157812264, -0.377753118237357),
    (1.0, 2.0, 2.5, 40.0, -0.0, -0.03990330408708668, -0.0014913818229521363),
    (1.25, 0.5, 2.75, 0.9, 0.05, 1.4023835896133632, 0.05672157697234459),
    (1.25, 0.5, 2.75000000000001, 0.9, 0.05, 1.4023835896133607, 0.056721576972343986),
    (1.5, 2.5, 3.1, -40.0, 3.0, 0.006538062183856865, 0.000696467592482023),
    (-20.0, 21.0, 1.0, 0.3, 0.2, 98.05192627499612, 447.27966325448756),
    (-7.5, 8.25, 1.0, 0.45, -0.3, -0.050585263890754614, -11.196935930158682),
    (30.5, -28.25, 3.5, 0.5, 0.8, 259662090114.76633, 190606539650.986),
    (0.5, 0.5, 1.0, 0.5, 0.8660254037844386, 0.9827414334916412, 0.2633247734726892),
    (1.0, 3.5, 1e-200, -1e+30, 1e-300, None, -1.2249999999999999e-234),
]
off = [r for r in ROWS for y in [complex(f(*r[:3], complex(r[3], r[4])))]
       if not all(v is None or abs(p - v) <= math.ulp(v) for p, v in zip((y.real, y.imag), r[5:]))]
columns = [np.array(t) for t in zip(*[r[:5] for r in ROWS])]
x = columns[3].astype("D")
x.imag = columns[4]
together = f(*columns[:3], x).tolist()
print(len(ROWS), "complex values, off:", off, "together as alone:", together == [complex(f(*r[:3], complex(r[3], r[4]))) for r in ROWS])

# more than the first pass allows: a polynomial of 300001 terms (summed directly at 60 digits)
y = complex(f(-300000.0, 0.5, -300000.5, 0.5 + 0.5j))
print("a second pass:", abs(y.real - 1.098684492709873) <= 3e-16 and abs(y.imag - 0.45508894499413277) <= 1e-16)

# beyond the largest double in both parts (mpmath: 4.18e+576 + 9.29e+575j)
print("overflow:", complex(f(1000.5, 900.25, 1.5, 0.5 + 0.8j)))

# real rows the runtime's kernel gives up on, among ordinary ones and at the ends (mpmath's series at 900 digits)
hard = [(208.70856558292144, -1031.9592818051983, -1705.5735539821135, -2.543913026016849, 1.4617320227989813e81),
        (24.4, 26.3, -1500.3, 0.5, -1.2816622624381517e+125), (24.4, 26.3, -1500.3, 0.9, -inf)]
rows = [hard[0]] + [(1.5, 2.25, 3.1, 0.3, None)] * 5000 + [hard[1]] + [(0.5, 0.5, 1.0, -7.0, None)] * 3 + [hard[2]]
y = f(*[np.array(t) for t in list(zip(*rows))[:4]]).tolist()
print("real:", [v == r[4] or abs(v - r[4]) <= math.ulp(r[4]) for v, r in zip(y, rows) if r[4] is not None],
      set(y[1:5001]) == {float(f(1.5, 2.25, 3.1, 0.3))}, set(y[5002:5005]) == {float(f(0.5, 0.5, 1.0, -7.0))}, float(f(*hard[0][:4])) == y[0])

# out of the arithmetic's reach: refused at once, by name
for args in [(1e200, 2.5, 3.5, 0.5), ([1.5, 1e200], 2.5, 3.5, [0.5 + 0.1j, 0.25 + 0.5j])]:
    try:
        print(f(*args))
    except NotImplementedError as e:
        print(e)

# memory: a call that starts under the least bound that admits it is not refused halfway
rng = np.random.default_rng(3)
refused = 0
for n, w, real, k in [(0, 1, 0, 0), (1, 5, 1, 0), (1, 90, 0, 1), (3, 30, 0, 0), (3, 300, 1, 0), (20, 12, 0, 1), (40, 60, 0, 0), (300, 4, 1, 0), (300, 4, 0, 2), (200000, 0, 0, 0)]:
    columns = [np.round(rng.uniform(-w, w, n)) if i == n % 3 else rng.uniform(-w, w, n) for i in range(3)] + [rng.uniform(-2, 2, n), None if real else rng.uniform(-2, 2, n)]
    columns[2] += 0.25
    low, high = 0, 2**30
    while high - low > 65536:
        middle = (low + high) // 2
        _skltree._test_bound(middle)
        try:
            _algos.room("hypergeo", "hyp2f1", [n, n, n, n, 0 if real else n], (real, k))
            high = middle
        except MemoryError:
            low = middle
    _skltree._test_bound(high)
    try:
        _algos.call("hypergeo", "hyp2f1", columns, (real, k))
    except MemoryError:
        refused += 1
    finally:
        _skltree._test_bound(None)
print("refused after the start:", refused)
