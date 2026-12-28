# scipy.special.roots_*, numpy.polynomial's *gauss and scipy.integrate.fixed_quad, whose larger rules come from the kernel of
# engine/algo-orthogonal-golub-welsch, against SciPy 1.18.1 and NumPy 2.5.1, whose output is orthogonal_golub_welsch.expected
# (python3 of this file) up to the row "Sagebrush only".  The numbers after it are mpmath's (60 digits), where SciPy and
# NumPy give wrong ones or NaN, or have no such function.
import sys, warnings
import numpy as np
from scipy import integrate, special as s
from numpy.polynomial import hermite, hermite_e, laguerre, legendre

warnings.simplefilter("ignore")


def row(tag, f, *args, **kw):
    try:
        r = f(*args, **kw)
    except Exception as e:
        print(tag, args, type(e).__name__, e)
        return
    x, w = r[:2]
    i = [0, len(x) // 3, len(x) - 1]
    print(tag, args, x.dtype, w.dtype, x.shape, w.flags.writeable, *["%.8e" % v for v in x[i]], *["%.3e" % v for v in w[i]],
          *[(type(m).__name__, "%.6e" % m) for m in r[2:]])


# the sizes on both sides of the kernel's first, and what it takes that SciPy takes
for n in (99, 150, 700):
    for f, p in ((s.roots_legendre, ()), (s.roots_sh_legendre, ()), (s.roots_hermite, ()), (s.roots_hermitenorm, ()), (s.roots_jacobi, (.3, 1.7)),
                 (s.roots_gegenbauer, (1.25,)), (s.roots_sh_jacobi, (2.5, 1.25))) + (() if n > 300 else ((s.roots_laguerre, ()), (s.roots_genlaguerre, (.5,)))):
        row(f.__name__, f, n, *p, mu=True)
    if n < 300:
        for f in (legendre.leggauss, laguerre.laggauss, hermite.hermgauss, hermite_e.hermegauss):
            row(f.__name__, f, n)
row("over 1000 nodes", s.roots_legendre, 1100, True)
row("over 1000 nodes", s.roots_hermite, 1100)
row("no mu", s.roots_jacobi, 120, 2, 1)
for n in (np.int64(130), np.array(130), 130.0, 130.5, 0, [130], "a", None):
    row("n", s.roots_genlaguerre, n, .5)
for a in (np.int8(2), np.int64(3), np.array(.5), float("nan"), float("inf"), -2., "a"):
    row("alpha", s.roots_genlaguerre, 120, a, True)
    row("alpha", s.roots_jacobi, 120, a, .25, True)
row("single precision", s.roots_genlaguerre, 120, np.float32(.7), mu=True)
row("large parameters", s.roots_jacobi, 5, 600, 700., mu=True)
row("deg", legendre.leggauss, 150.0)
for n in (5, 120):
    print("fixed_quad", ["%.12f" % integrate.fixed_quad(np.cos, a, b, n=n)[0] for a, b in ((0, 1), (2., -1), (np.float64(0), 3))],
          integrate.fixed_quad(lambda x, k: np.array([x, x ** k]), 0, 1, (3,), n)[0].round(12).tolist())
for a, b in ((np.float32(0), 1), (0, 1j)):
    print("fixed_quad", integrate.fixed_quad(lambda x: x.real, a, b)[0].dtype, integrate.fixed_quad(np.sin, a, 1)[1])
row("largest mass", s.roots_jacobi, 1, 1033.013, 0, mu=True)
row("largest mass", s.roots_jacobi, 120, 1033.013, 0, mu=True)
row("mass", s.roots_jacobi, 5, 1000.5, .3, mu=True)
x, w, m = s.roots_gegenbauer(20, -.5 + 1e-13, mu=True)
print("the weights' sum near -1/2 %.12f %.12e %.12e" % (w.sum() / m, m, s.roots_gegenbauer(1, -0.49999999999999983)[1][0]))
for a, b, n in ((0, np.inf, 5), (0, 1, 0), (0, 1, 2.5)):
    row("fixed_quad", integrate.fixed_quad, np.sin.__call__ and abs, a, b, (), n)

print("Sagebrush only")
if sys.implementation.name == "cpython":
    sys.exit()

import _algos, _skltree
from _packs import orthogonal_golub_welsch as g


def near(tag, r, *want):
    """`want`: some of (i, node, weight); within two units in the last place (of the largest node), or the row says False"""
    e = 2.0 ** -51
    print(tag, len(r[0]), all(abs(r[0][i] - x) <= e * max(abs(r[0][-1]), abs(x)) and abs(r[1][i] - w) <= e * w for i, x, w in want))


def error(tag, f, *args, **kw):
    try:
        print(tag, f(*args, **kw))
    except Exception as e:
        print(tag, type(e).__name__, e)


# both parameters near -1 (SciPy: a node outside [-1, 1], weights off by a factor of 2)
near("near -1", s.roots_jacobi(3, -1 + 1e-12, -1 + 1e-13), (0, -0.9999999999999667, 4998445757351.087), (1, -3.7497782656696103e-13, 1.3333333333328832), (2, 0.9999999999996667, 500011061104.466))
near("near -1/2", s.roots_gegenbauer(20, -.5 + 2e-14), (0, -1.0, 25019997929833.984), (1, -0.9807437048939138, 0.8451917739472993), (2, -0.935934498812665, 0.4610446122376919))
near("near -1/2", s.roots_gegenbauer(20, -.5 + 1e-13), (0, -0.99999999999999947381, 5001221129781.9011653), (1, -0.98074370489391249938, 0.84519177394703990287))
near("near -1/2", s.roots_gegenbauer(20, -0.49999999999999983), (0, -1.0, 3002399751580328.5634), (1, -0.98074370489391416914, 0.84519177394736349007))
near("near -1/2", s.roots_gegenbauer(20, -.499999), (0, -0.99999999473684002784, 499997.89674173743011), (1, -0.98074368816439149631, 0.84518853189184240205))
near("end weights", s.roots_jacobi(130, 2, -.999), (0, -0.9999998833925117, 3965.309656572201), (64, -0.029924660638193913, 0.02621214432959471))
near("end weights", s.roots_legendre(1000), (0, -0.9999971112980756, 7.413338416432072e-06), (300, -0.5862599378030929, 0.002543804098773543))
near("end weights", legendre.leggauss(1000), (0, -0.9999971112980756, 7.413338416432072e-06), (300, -0.5862599378030929, 0.002543804098773543))
near("NaN there", s.roots_jacobi(120, 1e5, 1e5), (0, -0.046688353656513484, 3.4947044185904697e-98), (70, 0.006738506961473909, 6.887479270768515e-06))
for r in (s.roots_laguerre(400), laguerre.laggauss(400)):
    near("NaN there", r, (0, 0.0036099805272481905, 0.009230998813920106), (133, 112.87494531931443, 1.648339936337069e-49))
for r in (s.roots_hermite(400), hermite.hermgauss(400)):
    near("NaN there", r, (150, -5.5300248430856405, 5.923123361995698e-15), (230, 3.3937321611702482, 1.113082463360047e-06))
near("inf there", s.roots_genlaguerre(60, 175.), (0, 64.7073160719741, 4.444477430775076e+289))

# Radau, Lobatto, a recurrence, logarithms
near("Lobatto", g.rule("jacobi", 5, ends=(-1, 1)), (0, -1.0, 0.1), (1, -(3 / 7) ** .5, 49 / 90), (2, 0.0, 32 / 45), (4, 1.0, 0.1))
near("Radau", g.rule("jacobi", 2, ends=[-1]), (0, -1.0, 0.5), (1, 1 / 3, 1.5))
near("Radau", g.rule("laguerre", 2, ends=[0]), (0, 0.0, 0.5), (1, 2.0, 0.5))
near("recurrence", g.rule_from_recurrence([0] * 3, [2, 1 / 3, 4 / 15]), (0, -.6 ** .5, 5 / 9), (1, 0.0, 8 / 9))
near("recurrence", g.rule_from_recurrence(np.arange(6.)[::-2] * 0 + 1, np.array([7, 1, 1]), log_mass=0), (0, 1 - 2 ** .5, 0.25), (1, 1.0, 0.5))
near("Pollaczek", g.rule("meixner-pollaczek", 2, .5, np.pi / 2), (0, -0.5, 0.25), (1, 0.5, 0.25))
r = g.rule("hermite", 700)
print("logarithms", r.out_of_range, bool(np.isfinite(r.log_weights).all()), "%.10f %.10f" % (r.log_weights[0], r.log_mass))
error("no nodes", g.rule, "jacobi", 0)
error("n", g.rule, "jacobi", 2.5)
error("parameter", g.rule, "laguerre", 3, -1)
error("parameter", g.rule, "jacobi", 3, 2e10)
error("inside", g.rule, "jacobi", 3, ends=[.5])
error("three ends", g.rule, "jacobi", 3, ends=[-1, 0, 1])
error("lengths", g.rule_from_recurrence, [1, 2], [1])
error("two axes", g.rule_from_recurrence, [[1, 2]], [[1, 2]])
error("NaN", g.rule_from_recurrence, [1, 2, float("nan")], [1, 1, 1])
error("negative", g.rule_from_recurrence, [1, 2, 3], [1, 1, -1])
error("too close", g.rule_from_recurrence, [0, 0, 1], [1, 1e-70, 1e-70])
error("too wide", g.rule_from_recurrence, [1, 0], [1, 1e-250])

# the kernel only from its size on; without its files the smaller rules are there as before
held = sys.modules.pop("_packs.orthogonal_golub_welsch")
s.roots_legendre(99), s.roots_hermite(149), legendre.leggauss(149), integrate.fixed_quad(np.cos, 0, 1, n=40)
print("small", "_packs.orthogonal_golub_welsch" in sys.modules)
sys.modules["_packs.orthogonal_golub_welsch"] = None
print("without", [len(f(n)[0]) for f, n in ((s.roots_legendre, 120), (s.roots_jacobi, 5), (legendre.leggauss, 160), (s.roots_hermite, 160)) for f in [f if f is not s.roots_jacobi else lambda n: s.roots_jacobi(n, 1, 2)]])
for f in (lambda: s.roots_jacobi(3, -1 + 1e-12, -1 + 1e-13), lambda: s.roots_jacobi(5, 600, 700)):
    try:
        f()
    except ImportError:
        print("ImportError")
sys.modules["_packs.orthogonal_golub_welsch"] = held

# memory: a call that its `need` admits is never refused after it has started, also under the least bound that admits it
def admitted(bound):
    _skltree._test_bound(bound)
    try:
        _algos.room("orthogonal", kernel, [a.size for a in arrays], numbers)
        return True
    except MemoryError:
        return False


late, even = 0, np.full(300, 1e-42)
even[0] = 1
for kernel, arrays, numbers in [("golub-welsch", (), (w, .5, q, n, e, -1.5 * (w == 0), 1., 0, 0.)) for w, q, n, e in (
        (3, 1.5, 20, 0), (0, 1.5, 200, 0), (3, 1.5, 300, 0), (0, 1.5, 300, 2), (2, 0, 900, 0), (0, .5, 1500, 0), (1, 0, 1700, 0), (3, 1.5, 1300, 0))] + [
            ("golub-welsch-recurrence", (np.arange(300) * 1e-19, even), (1, -60., 0., 1, 0.)), ("golub-welsch-recurrence", (np.zeros(700), np.ones(700)), (0, 0., 0., 0, 0.))]:
    low, high = 0, 2 ** 26
    while high - low > 2 ** 14:
        middle = (low + high) // 2
        low, high = (low, middle) if admitted(middle) else (middle, high)
    _skltree._test_bound(high)
    try:
        _algos.call("orthogonal", kernel, arrays, numbers)
    except MemoryError:
        late += 1
_skltree._test_bound(None)
print("memory: refused after the start", late)
