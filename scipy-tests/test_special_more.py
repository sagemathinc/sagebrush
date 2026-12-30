"""SciPy 1.18.1 numerical Examples and edge cases. run.py compares the
live oracle, including all components of tuple outputs and weights."""
import math
import numpy as np
import scipy.special as sc
from _special_check import out


def row(name, label, *args, **kwargs):
    out(name + " " + label, lambda: getattr(sc, name)(*args, **kwargs))


for name in ("iv", "ive", "kv", "kve", "struve", "hankel1", "hankel2"):
    row(name, "scalar", 1, 2.)
    row(name, "orders", [0, 1, 1.5], 1.)
    row(name, "outer", [[0], [1], [2]], [-2., 0., 3.])
    row(name, "reflected", [-2, -1.5, -.5, .5, 3], 1.)
    if name != "struve":
        row(name, "large", 3, 1000.)
    row(name, "0d", np.array(2), np.array(1.))
    row(name, "empty", 1, np.empty((2, 0)))
    row(name, "float32", 1, np.array([.25, 2., 4.], dtype="f"))
    # (H_0 is 0 at infinity, where SciPy has nan: test/packs/cylinder_kelvin_struve.py)
    row(name, "limits", 0, [-0., math.nan] if name == "struve" else [-math.inf, -0., math.inf, math.nan])
    row(name, "shape", [1, 2], [1, 2, 3])

row("iv", "orders at one", 0, 1.)
row("ive", "scaled", 0, [-2., 0., 3.])
row("kve", "scaled", [[0], [1], [2]], [1., 3., 10.])
row("struve", "example", [[1], [2], [3]], [2., 5., 8.])
row("struve", "complex", 1, 2j)
for i in range(4):
    for name in ("iv", "ive"):
        row(name, "curve%d" % i, i, np.linspace(-5., 5., 1000))
    row("kve", "curve%d" % i, i, np.linspace(0., 5., 1000))
    row("struve", "curve%d" % i, i, np.linspace(-10., 10., 1000))
for v in [0., 1.5, 3., 4.5, 6.]:
    row("kv", "curve", v, np.linspace(0., 5., 1000))

grid = np.linspace(-15, 5, 201)
row("airy", "oscillatory", grid[:50])
row("airy", "example", grid[50:])
row("airye", "example", np.linspace(0, 50, 500))
row("airy", "unscaled", np.linspace(0, 50, 500))
row("fresnel", "example", [.1, 1, 10, 100, math.inf])
row("fresnel", "spiral", np.linspace(-10, 10, 1000))
for name in ("airy", "airye", "fresnel"):
    # (beyond x = 103 SciPy's airy has 0 and nan where Sagebrush has the values)
    row(name, "scalar", 20 if name == "airy" else 200)
    row(name, "0d", np.array(1.))
    row(name, "empty", np.empty((0, 2)))
    row(name, "float32", np.array([-1, 0, 3], dtype="f"))
    row(name, "limits", [-math.inf, -1, -0., 0, math.inf, math.nan])
    row(name, "integer", [[2, -2], [3, -3]])

row("expn", "zero", [0, 1, 2, 3, 4], 0)
row("expn", "negative", [-1, 1], [1., -1.])
for n in (0, 1, 5, 50, 51, 1000):
    # (750: 0 in both; from 709.8 to 745 SciPy has 0 for a subnormal value, test/packs/expint_expint.py)
    row("expn", "n%d" % n, n, [.125, 1., 2., 3., 4., 50., 750.])
row("expn", "fractional", [1.5, 2.1, -.5, math.nan], 1.)
row("expn", "float32 orders", np.float32(2), np.float32(1))
row("ellipeinc", "ellipse", np.pi / 2, np.sqrt(1 - 2.1**2 / 3.5**2)**2)
for name in ("ellipj", "ellipkinc", "ellipeinc", "expn"):
    row(name, "scalar", 2, .5)
    row(name, "0d", np.array(1), np.array(.25))
    row(name, "empty", np.empty((0, 1)), [0, 1])
    row(name, "float32", 1, np.array([0., .5, 1.], dtype="f"))
    row(name, "limits", [-math.inf, -0., 0., math.inf, math.nan], .5)
    row(name, "outer", [[-2], [0], [1], [3]], [-1., 0., 1e-11, .5, 1 - 1e-11, 1., 2., math.nan, math.inf])
    row(name, "shape", [1, 2], [1, 2, 3])
    row(name, "complex", 2, 1j)

for name in ("spherical_jn", "spherical_yn"):
    row(name, "complex", 0, 3+5j)
    row(name, "example", 3, np.arange(1., 2., .01), derivative=True)
    for n in range(4):
        row(name, "curve%d" % n, n, np.arange(0., 10., .01))
    for d in (False, True):
        row(name, "limits", [[0], [1], [2]], [-math.inf, -1., -0., 0., 1., math.inf, math.nan], d)
    row(name, "negative", -1, 1.)
    row(name, "empty", 2, np.empty((0, 1)))
    row(name, "0d", np.array(1), np.array(2))
    row(name, "shape", [1, 2], [1, 2, 3])

for name in ("jn_zeros", "jnp_zeros", "yn_zeros"):
    for n in (0, 1, 2, 3, -4):
        row(name, "n%d" % n, n, 4)
    for arg in ([], np.array(1), math.nan, 1j, 1.5, [1, 2]):
        row(name, "bad order", arg, 2)
    row(name, "bad count", 1, 0)

for name in ("eval_chebyt", "eval_laguerre", "eval_hermite", "eval_jacobi"):
    params = (.5, 1.) if name == "eval_jacobi" else ()
    row(name, "scalar", 4, *params, .3)
    # (at an infinity SciPy has nan, mostly; Sagebrush the limit: test/packs/polynomials_orthopoly.py)
    row(name, "outer", [[0], [1], [2], [5]], *params, [-1., -0., 0., .3, 1., math.nan])
    row(name, "0d", np.array(3), *params, np.array(2))
    row(name, "empty", 3, *params, np.empty((0, 2)))
    row(name, "float32", 3, *params, np.float32(.5))
    row(name, "shape", [1, 2], *params, [1, 2, 3])
row("eval_hermite", "complex", 3, 1j)
row("eval_hermite", "degree", 3., 1.)

for family in ("legendre", "sh_legendre", "chebyt", "chebyu", "chebyc", "chebys", "sh_chebyt", "sh_chebyu"):
    name = "roots_" + family
    for n in (1, 4, 7, 9):
        row(name, "n%d" % n, n)
    row(name, "mass", 10, mu=True)
    row(name, "0d", np.array(3))
    for arg in (0, -1, 2.5, [], [1, 2], 1j, math.nan, math.inf):
        row(name, "bad degree", arg)

for family, params in (("jacobi", (.5, .5)), ("jacobi", (.3, .7)), ("sh_jacobi", (1., .5)),
                       ("gegenbauer", (1.5,)), ("hermite", ()), ("hermitenorm", ()),
                       ("laguerre", ()), ("genlaguerre", (.25,))):
    name = "roots_" + family
    for n in (1, 3, 6, 9):
        row(name, "n%d" % n, n, *params, mu=True)
    row(name, "pair", 3, *params)
    row(name, "0d", np.array(3), *params)
    for arg in (0, -1, 2.5, [], [1, 2], 1j, math.nan, math.inf):
        row(name, "bad degree", arg, *params)
row("roots_jacobi", "domain", 2, -1., .5)
row("roots_sh_jacobi", "domain", 2, 2., 0.)
row("roots_genlaguerre", "domain", 2, -2.)
row("roots_gegenbauer", "domain", 2, -.75)

row("legendre_p", "example", 3, .5)
row("legendre_p", "derivative", 3, .5, diff_n=1)
row("legendre_p", "second", [[1], [2], [3]], [-1., 0., 1.], diff_n=2)
for norm in (True, False):
    row("assoc_legendre_p", "example", 2, 1, np.linspace(-1, 1, 11), norm=norm)
    row("assoc_legendre_p", "negative order", 4, [-2, -1, 0, 1, 2], .3, norm=norm)
row("sph_harm_y", "orders", 3, [-2, -1, 0, 1, 2], .7, .3)
for name in ("legendre_p", "assoc_legendre_p", "sph_harm_y"):
    m = () if name == "legendre_p" else (1,)
    phi = (.5,) if name == "sph_harm_y" else ()
    row(name, "scalar", 2, *m, 1, *phi)
    row(name, "0d", np.array(2), *m, np.array(.25), *phi)
    row(name, "empty", 3, *m, np.empty((0, 2)), *phi)
    # (assoc_legendre_p at 0 is 0. here and -0. in SciPy)
    row(name, "limits", 2, *m, [-math.inf, -1., .5 if name == "assoc_legendre_p" else 0., 1., math.inf, math.nan], *phi)
    row(name, "degree", 1.5, *m, .25, *phi)
    row(name, "bad derivative", 2, *m, .25, *phi, diff_n=-1)
    if name != "assoc_legendre_p":
        row(name, "complex", 2, *m, 1j, *phi)

# Regressions from the differential sweep. Negative Airy inputs use
# absolute error near zeros (see _special_check), never on the small
# positive-axis tail of Ai.
row("airy", "oscillatory", [-43.43678196499942, -10.1])
row("airye", "oscillatory", [-6.785693547378301, -5.512324284570593])
row("airy", "tail", [10.064183312182143, 50., 99.00200062956576, 100., 102.])
row("hankel2", "cut", -4.32451493235016, -14.200664360707043)
row("roots_legendre", "endpoints", 19)
row("roots_sh_legendre", "endpoints", 19)
row("roots_jacobi", "endpoints", 20, .7, .2)
row("roots_sh_jacobi", "endpoints", 19, 1.5, .5)
for name in ("jn_zeros", "jnp_zeros", "yn_zeros"):
    row(name, "infinite", math.inf, 1)
# (struve is 0 at 0 for the orders -1.5, -2.5, .., where SciPy has inf and nan)
row("struve", "origin", [math.nan, math.inf, -math.inf, .5, 1.], 0.)
# (and only where SciPy's I and K are right; test/packs/ has the other ends: at 0 the wrong sign or nan for negative
# orders and nan for ive's, inf and 0 for finite values near the largest and the smallest double)
row("iv", "origin", [math.nan, math.inf, .5, 1.], 0.)
row("ive", "origin", [math.nan, .5, 1.], 0.)
for name in ("kv", "kve"):
    row(name, "origin", [math.inf, -math.inf, .5, 1., -1.5, -2.5], 0.)
row("iv", "tiny", [1., 2., 4.], 1e-100)
row("ive", "tiny", [1., 2., 3., 4.], 1e-100)
row("kv", "scaled intermediate", 500, [710., 750., 800.])
row("ellipj", "hyperbolic overflow", [356., 710.], 1.)
for name in ("iv", "ive", "kv", "kve", "hankel1", "hankel2", "struve", "ellipj", "ellipkinc", "ellipeinc"):
    row(name, "weak float", np.int16(1), .5)
row("expn", "weak float", 1., np.int16(2))
row("ellipj", "weak complex", np.float32(1), 1j)

# Fixed samples of the Hankel point-source plot and drumhead tutorial.
axis = np.linspace(-3, 3, 300)[::100]
for source in (.5, -.5):
    row("hankel1", "point source", 0, 10 * np.abs(axis[:, None] + 1j * axis - source))
row("jn", "drumhead", 1, [0., .5, 1.])
row("roots_sh_jacobi", "endpoints", 11, 1.5, .5)
row("roots_sh_jacobi", "endpoints", 20, 1.5, .5)
row("sph_harm_y", "axes", [[0], [1], [2]], [-1, 0, 1], 0., .5)
row("assoc_legendre_p", "outside", [[0], [2], [3]], [-2, 0, 2], 1.25)
row("legendre_p", "negative", [-2, -1, 0], .25)

# Scalar expressions retain NumPy precision until they meet the
# double-precision k array. Check both arrays and the scalar mass.
row("roots_jacobi", "narrow", 2, np.int8(10), np.int8(1), mu=True)
row("roots_genlaguerre", "single", 2, np.float32(0), mu=True)
row("roots_genlaguerre", "mass int16", 2, np.int16(1), mu=True)
for family, params in (("jacobi", (.7, .2)), ("sh_jacobi", (1.5, .5)), ("gegenbauer", (1.5,))):
    row("roots_" + family, "single", 4, *[np.float32(x) for x in params], mu=True)

row("spherical_jn", "complex derivative", 0, [1e-10+1e-10j, 1e-5+1e-12j, 3+5j], True)
# (at 1e-205 SciPy's is 1 and not 1/3)
row("spherical_jn", "underflow", 1, [3e-203, 1e-10], True)
row("spherical_yn", "complex overflow", 0, [1e-160+1e-160j, 1e-205+1e-205j], True)
for name in ("hankel1", "hankel2"):
    # (beyond 2**51 and just below overflow SciPy gives up: test/packs/cylinder_bessel_complex.py)
    row(name, "argument limit", 0, [2**30, 2**51])
    row(name, "overflow", [200, 1], [1., 1e-310])
row("iv", "overflow", 100, [710., 730.])
for name in ("kv", "kve"):
    row(name, "overflow", 160, 1.)
row("ive", "underflow", 2, [1e-170, 2e-152])
# (iv next to order 1, where SciPy is 5 % off, and ive at -3.00001, 2e-11 off: test/packs/)
row("ellipj", "partial overflow", [-356., 356., 710., 711.], .9999999999)
row("struve", "infinite order", math.inf, [1., 2., 3.])
# (legendre_p's derivatives at infinity, where SciPy has nan: test/packs/legendre_legendre.py)
row("sph_harm_y", "negative degree", -1, 0, .4, math.inf)
row("sph_harm_y", "polar zeros", [1, 2, 3, 4], [1, 1, 3, 3], 0., 0.)
for name in ("iv", "ive", "kv", "kve", "hankel1", "hankel2", "struve", "ellipj", "ellipkinc", "ellipeinc"):
    row(name, "weak int", True, 1)
    row(name, "bool pair", True, True)

for family, degree, params in (("legendre", 32, ()), ("sh_legendre", 64, ()), ("sh_jacobi", 64, (1.5, .5)),
                               ("jacobi", 64, (.7, .2)), ("hermite", 64, ()), ("hermitenorm", 64, ()),
                               ("laguerre", 64, ()), ("genlaguerre", 64, (.25,)), ("gegenbauer", 64, (1.5,))):
    row("roots_" + family, "endpoint weights", degree, *params)
row("roots_legendre", "endpoint weights 64", 64)
row("eval_jacobi", "high degree", [300, 500], .5, .5, 1.)
row("eval_jacobi", "integer parameters", 500, 1., 1., 1.)
row("kv", "underflow threshold", 170, [710., 770.])
row("spherical_jn", "large order expansion", 500, 100., True)
row("roots_genlaguerre", "overflowing mass", 3, np.int16(100), mu=True)
row("roots_gegenbauer", "single mass overflow", 3, np.float32(100), mu=True)
row("struve", "high order", 200, 10.)
row("spherical_jn", "high order", 200, 5., True)
row("iv", "high order", 400, 710.)
row("spherical_jn", "nonfinite origin", [math.inf, -math.inf, math.nan], 0., True)
