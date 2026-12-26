# scipy.special.roots_legendre, numpy.polynomial.legendre.leggauss and scipy.integrate.fixed_quad over the kernel of
# engine/algo-orthogonal-gauss-legendre.  What the libraries give too is printed by both, and pinned from SciPy 1.18.1 and
# NumPy 2.5.1 (fewer digits: their weights are right to 1e-9 or so for long rules); the lines from ours() are what the
# kernel promises beyond that, against numbers computed with 260 bits, and the libraries' run prints the promise.
import sys
import numpy as np
from numpy.polynomial.legendre import leggauss
from scipy.integrate import fixed_quad
from scipy.special import roots_legendre, roots_sh_legendre
try:
    import _algos, _skltree
    from _packs import orthogonal_gauss_legendre as side
except ImportError:
    side = None


def ours(promise, f):
    print(promise if side is None else f())


def short(t):
    return "%s, %s" % (short(t.real), short(t.imag)) if np.iscomplexobj(t) else "%.6g" % (0 if abs(t) < 1e-12 else t)


def show(tag, f):
    try:
        r = f()
        r = r if isinstance(r, tuple) else (r,)
        print(tag, [(type(v).__name__, getattr(v, "dtype", ""), np.shape(v), [short(t) for t in np.ravel(v)[:9]]) if v is not None else None for v in r])
    except Exception as e:
        print(tag, type(e).__name__, str(e).rstrip())


# (n, k, node k, its weight), to 260 bits and then rounded
EXACT = [
    (5, 1, -0.906179845938664, 0.23692688505618908), (5, 2, -0.5384693101056831, 0.47862867049936647),
    (5, 3, 0.0, 0.5688888888888889), (12, 1, -0.9815606342467192, 0.04717533638651183),
    (12, 4, -0.5873179542866175, 0.20316742672306592), (12, 6, -0.1252334085114689, 0.24914704581340277),
    (20, 1, -0.9931285991850949, 0.017614007139152118), (20, 4, -0.8391169718222188, 0.08327674157670475),
    (20, 10, -0.07652652113349734, 0.15275338713072584), (33, 1, -0.9974246942464552, 0.006606227847587378),
    (33, 5, -0.9023167677434336, 0.040401541331669594), (33, 17, 0.0, 0.09376844616021),
    (64, 1, -0.9993050417357722, 0.001783280721696433), (64, 5, -0.973326827789911, 0.011168139460131128),
    (64, 32, -0.024350292663424433, 0.048690957009139724), (100, 1, -0.9997137267734413, 0.0007346344905056717),
    (100, 39, -0.3517885263724217, 0.029261084110638276), (100, 50, -0.015628984421543084, 0.031255423453863354),
    (101, 1, -0.9997193395297703, 0.0007202317064018636), (101, 39, -0.3629344017783816, 0.02884080085919535),
    (101, 51, 0.0, 0.030951276239756548), (200, 1, -0.99992807128507, 0.00018459009747129744),
    (200, 40, -0.8122257467132833, 0.009140199975351947), (200, 100, -0.00783429114230637, 0.015668261715832254),
    (1000, 1, -0.9999971112980756, 7.413338416432072e-06), (1000, 40, -0.9922204791307051, 0.00039090786282155413),
    (1000, 500, -0.0015700104800831938, 0.003140018380182868), (2000, 1, -0.9999992774631703, 1.8542626102132728e-06),
    (2000, 40, -0.9980522517443072, 9.796651623961478e-05), (2000, 1000, -0.0007852017577214472, 0.001570403192702991),
    (100001, 1, -0.9999999997108494, 7.420538752809681e-10), (100001, 16341, -0.8711031878067356, 1.5428130936804e-05),
    (100001, 50001, 0.0, 3.141545530367569e-05), (1000000, 1, -0.9999999999971084, 7.420753950655386e-12),
    (1000000, 69333, -0.9763719188715314, 6.788881365774305e-07), (1000000, 500000, -1.5707955413962836e-06, 3.1415910827899833e-06)]


def exact():
    off = 0
    for f in (roots_legendre, leggauss):
        for n, k, node, weight in EXACT:
            x, w = f(n)
            for at, sign in ((k - 1, 1), (n - k, -1)):
                off += abs(x[at] - sign * node) > np.spacing(abs(node)) or abs(w[at] - weight) > np.spacing(weight)
    return "nodes and weights off by more than a unit in the last place: %d" % off


def bits():
    bad = 0
    for n in range(1, 131):
        x, w = roots_legendre(n)
        a, b = _algos.call("orthogonal", "gauss_legendre", (), (n, 1, n))  # (each node computed: no table, no mirror)
        bad += x.tobytes() != a.tobytes() or w.tobytes() != b.tobytes()
    whole = [side.rule(n) for n in (4999, 5000)]
    side._STRETCH, keep = 700, side._STRETCH  # (a long rule, taken in stretches)
    for (x, w), (a, b) in zip(whole, [side.rule(n) for n in (4999, 5000)]):
        bad += x.tobytes() != a.tobytes() or w.tobytes() != b.tobytes()
    side._STRETCH = keep
    return "rules whose table, mirror image or stretches differ from the kernel's nodes: %d" % bad


def table():
    for name in ("_algos", "_packs.orthogonal_gauss_legendre"):
        sys.modules.pop(name, None)
    sys.modules["_algos"] = None
    got = [fixed_quad(np.exp, 0, 1)[0], leggauss(20)[1].sum(), len(roots_legendre(64)[0]), len(leggauss(64)[0])]
    try:
        roots_legendre(1001)
        got.append("no error")
    except ImportError:
        got.append("ImportError")
    return "without the kernels' files: %.12f %.12f %d %d %s" % tuple(got)


def need():
    rng = np.random.default_rng(1)
    started = late = 0
    _skltree._test_bound(8 << 20)
    try:
        for count in [1, 65000, 130000] + (10 ** rng.uniform(0, 5.7, 12)).astype(int).tolist():
            numbers = (10 ** 6, 1, count)
            try:
                _algos.room("orthogonal", "gauss_legendre", (), numbers)
            except MemoryError:
                continue
            started += 1
            try:
                _algos.call("orthogonal", "gauss_legendre", (), numbers)
            except MemoryError:
                late += 1
    finally:
        _skltree._test_bound(None)
    return "refused after the start: %d (some started: %s, some not: %s)" % (late, started > 0, started < 15)


ours("nodes and weights off by more than a unit in the last place: 0", exact)
ours("rules whose table, mirror image or stretches differ from the kernel's nodes: 0", bits)
ours("refused after the start: 0 (some started: True, some not: True)", need)

for n in (1, 2, 3, 5, 20, 21, 64, 101, 300):
    for f in (roots_legendre, leggauss):
        x, w = f(n)
        print(f.__name__, n, type(x).__name__, x.dtype, w.dtype, x.shape, w.shape, x.flags.writeable, x.flags.c_contiguous, bool((x == -x[::-1]).all()), "%.9f" % x[0], "%.7f" % (w[0] * n * n),
              "%.10f %.10f" % (w.sum(), (w * x ** (2 * n - 2)).sum() * (2 * n - 1)), np.signbit(x[n // 2]))
for n in (0, -1, 2.5, 5.0, np.float64(2), "a", "3", None, float("nan"), float("inf"), True, [2], np.array([2]), 2 + 0j, np.int8(3)):
    show("roots_legendre(%r)" % (n,), lambda: roots_legendre(n))
    show("leggauss(%r)" % (n,), lambda: leggauss(n))
show("mu", lambda: roots_legendre(3, True))
show("shifted", lambda: roots_sh_legendre(3, mu=True))

ident = lambda x: x
def erase(x):
    x[:] = 1
    return x
for tag, args in {
        "x**8": (lambda x: x ** 8, 0, 1), "n=4": (lambda x: x ** 8, 0., 1., (), 4), "n=100": (np.exp, 0, 1, (), 100), "args": (lambda x, p, q: q * x ** p, 0, 1, (3, 2)),
        "list args": (lambda x, p: x ** p, 0, 1, [3]), "reversed": (np.cos, 1, 0), "empty interval": (ident, 1, 1), "nan": (ident, float("nan"), 1),
        "inf": (ident, 0, np.inf), "-inf": (ident, -np.inf, 0), "constant": (lambda x: 3, 0, 2), "list": (lambda x: [1, 2, 3, 4, 5], 0, 1), "bool": (lambda x: x > .5, 0, 1),
        "vector": (lambda x: np.array([x, x ** 2]), 0, 1), "3-d": (lambda x: np.outer([1, 2, 3], x).reshape(3, 1, 5), 0, 1), "none": (lambda x: np.empty((0, 5)), 0, 1),
        "fortran": (lambda x: np.asfortranarray(np.outer([1, 2], x)), 0, 1), "strided": (lambda x: np.repeat(x, 2)[::2], 0, 1), "erased": (erase, 0, 3), "again": (np.exp, 0, 1),
        "wrong length": (lambda x: np.ones(4), 0, 1), "wrong axis": (lambda x: np.ones((5, 2)), 0, 1), "complex": (lambda x: x + 1j, 0, 1), "path": (ident, 1j, 1),
        "float32": (ident, np.float32(0), np.float32(1)), "float32 and int": (ident, np.float32(0), 1), "float32 and float64": (ident, np.float32(0), np.float64(1)),
        "complex64": (ident, np.complex64(1j), np.float32(1)), "int8": (ident, np.int8(0), np.int8(1)), "0-d": (ident, np.array(0.), np.array(1.)), "[0]": (ident, [0], np.array([1])),
        "arrays": (ident, np.array([0, 1]), np.array([1, 2])), "n=0": (ident, 0, 1, (), 0), "n=2.5": (ident, 0, 1, (), 2.5), "n=2.0": (ident, 0, 1, (), 2.0), "n=None": (ident, 0, 1, (), None),
        "huge": (ident, 10 ** 400, 1), "n=0 and inf": (ident, 0, np.inf, (), 0), "no function": (3, 0, 1)}.items():
    show("fixed_quad " + tag, lambda: fixed_quad(*args))
seen = []
fixed_quad(lambda x: seen.append((type(x).__name__, x.dtype, x.shape, x.flags.writeable)) or x, np.float32(0), 1, n=7)
print(seen)
show("keywords", lambda: fixed_quad(func=ident, a=0, b=2, args=(), n=3))

ours("without the kernels' files: 1.718281828458 2.000000000000 64 64 ImportError", table)
