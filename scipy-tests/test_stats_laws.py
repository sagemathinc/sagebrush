"""The laws of scipy.stats in lib/_scipy_laws.py against SciPy (scipy-tests/run.py): each law at one or more shapes, its
functions at ordinary points, its quantiles, support, moments and entropy, with loc and scale, and fit().  What is far out
in the tails, where SciPy's own values lose digits, is in test/scipy-laws.test.ts, against 30-digit integrals.
Some of the shapes are those of SciPy's own tests (scipy/stats/_distr_params.py, BSD 3-clause)."""
import warnings
import numpy as np
import scipy.stats as st
from _check import check

warnings.simplefilter("ignore")
np.seterr(all="ignore")
LAWS = dict(alpha=[(1.5,),(3.6,)], anglit=[()], arcsine=[()], bradford=[(0.3,),(8.0,)], burr=[(10.5,4.3),(2.5,0.7)],
    burr12=[(10.0,4.0),(1.3,2.2)], dweibull=[(2.07,),(0.8,)], exponpow=[(2.7,),(0.6,)],
    exponweib=[(2.9,1.95),(0.4,0.8)], fatiguelife=[(29.0,),(0.5,)], fisk=[(3.1,),(5.5,)], foldcauchy=[(4.7,),(0.0,)],
    genhalflogistic=[(0.77,),(0.1,)], genlogistic=[(0.412,),(3.0,)], gibrat=[()], gompertz=[(0.95,),(20.0,)],
    halfcauchy=[()], halflogistic=[()], hypsecant=[()], invweibull=[(10.6,),(4.5,)], johnsonsb=[(4.3,3.2),(-1.0,0.5)],
    johnsonsu=[(2.55,2.25),(-1.0,1.0)], kappa3=[(1.0,),(4.5,)],
    kappa4=[(0.0,0.0),(-0.1,0.1),(0.0,0.1),(0.1,0.0),(-0.5,-0.2),(1.0,1.0)], laplace=[()],
    laplace_asymmetric=[(2.0,),(0.4,)], levy_l=[()], loglaplace=[(3.25,),(0.8,)], loguniform=[(0.01,1.25)],
    reciprocal=[(2.0,30.0)], lomax=[(1.88,),(5.5,)], maxwell=[()], mielke=[(10.4,4.6),(1.2,6.0)],
    pareto=[(2.62,),(6.0,)], powerlaw=[(1.66,),(0.65,)], powerlognorm=[(2.14,0.446),(0.6,1.2)],
    powernorm=[(4.45,),(0.5,)], rdist=[(1.6,),(5.0,)], semicircular=[()], skewcauchy=[(0.5,),(-0.3,)],
    trapezoid=[(0.2,0.8),(0.0,0.5),(0.5,1.0)], triang=[(0.158,),(0.0,),(1.0,)], truncexpon=[(4.69,),(0.5,)],
    truncpareto=[(1.8,5.3),(2.0,5.3),(-1.3,3.0)], truncweibull_min=[(2.5,0.25,1.75),(0.7,0.0,3.0)],
    weibull_max=[(1.79,),(2.87,)], wrapcauchy=[(0.0311,),(0.7,)], invgamma=[(4.07,),(1.2,)], dgamma=[(1.1,),(3.0,)],
    loggamma=[(0.414,),(6.0,)], gennorm=[(1.3,),(4.0,)], halfgennorm=[(0.675,),(3.0,)], chi=[(78.0,),(2.5,)],
    erlang=[(10.0,)], gengamma=[(4.42,3.12),(4.42,-3.12)], foldnorm=[(1.95,),(0.0,)], moyal=[()],
    betaprime=[(5.0,6.0),(0.8,9.0)])
# (SciPy's moments of these come from integrals of its own, good to fewer digits than the tolerance: its kurtosis of
# powerlognorm(0.6, 1.2) is 11754.1, the true one, by a 40-digit integral, 12308.8; chi's cancel for many degrees)
ROUGH = {"powerlognorm", "powernorm", "kappa4", "chi"}
# (these too are SciPy's integrals or cancelling raw moments, off by 1e-8 to 1e-6; near them the exact values are compared, by mpmath from the
# documented densities at 40 digits)
EXACT = {"exponpow(2.7,) stats": {2: -0.348239084485477997, 3: -0.420248517239963008}, "gompertz(20.0,) stats": {3: 4.27948475344118253},
         "johnsonsb(4.3, 3.2) stats": {3: 0.334604451838247471}, "exponweib(0.4, 0.8) entropy": {0: -0.413853376899308542}}

# (a third moment and a mean that are infinite: inf here, nan in SciPy)
INFINITE = {"burr(2.5, 0.7) stats", "fisk(3.1,) stats", "burr12(1.3, 2.2) stats", "kappa3(1.0,) stats"}


def near(lab, values):
    values = [float(v) for v in np.ravel(values)]
    if lab in INFINITE:
        values = [np.nan if v == np.inf else v for v in values]
    for i, exact in EXACT.get(lab, {}).items():
        if abs(values[i] - exact) < 2e-6:
            values[i] = exact
    return values


q = np.array([1e-3, 0.03, 0.2, 0.45, 0.7, 0.9, 0.999])

for name, shapes in LAWS.items():
    law = getattr(st, name)
    print(name, law.name, law.shapes, law.numargs)
    for p in shapes:
        lab = name + repr(p)
        a, b = law.support(*p)
        # (the points: between the quantiles, rounded, so that both programs use the same)
        x = np.array([float("%.5g" % v) for v in law.ppf(q, *p)])
        check(lab + " ppf", law.ppf(q, *p), 1e-9, 1e-14)
        check(lab + " isf", law.isf(q, *p), 1e-9, 1e-14)
        for f in ("pdf", "logpdf", "cdf", "logcdf", "sf", "logsf"):
            check(lab + " " + f, getattr(law, f)(x, *p), 1e-9, 1e-14)
        check(lab + " support", [a, b], 1e-14)
        check(lab + " cdf, loc and scale", law.cdf(2 * x + 1, *p, loc=1, scale=2), 1e-9)
        check(lab + " outside", [law.cdf(-np.inf, *p), law.sf(np.inf, *p), law.pdf(np.nan, *p)], 0)
        if name not in ROUGH:
            check(lab + " stats", near(lab + " stats", law.stats(*p, moments="mvsk")), 1e-7, 1e-10)
        check(lab + " entropy", near(lab + " entropy", law.entropy(*p)), 1e-8, 1e-10)

u = np.sort(np.random.default_rng(7).random(40))
FITS = [
    ("laplace", (), [{}, {"floc": 0}, {"fscale": 1.5}, {"method": "MM"}]), ("halfcauchy", (), [{}, {"floc": 0}, {"fscale": 1.5}]),
    ("halflogistic", (), [{}, {"floc": 0}, {"fscale": 1.5}, {"method": "MM"}]),
    ("pareto", (2.5,), [{}, {"floc": 0}, {"fscale": 0.7}, {"f0": 2.5}, {"floc": 0, "fscale": 0.9}]),
    ("powerlaw", (2.5,), [{}, {"floc": 0}, {"fscale": 3}, {"f0": 3}, {"floc": 0, "fscale": 2}]), ("powerlaw", (0.6,), [{}, {"f0": 0.6}]),
    ("truncpareto", (2., 5.), [{}, {"floc": 0}, {"f0": 2.}, {"f1": 6.}, {"floc": 0, "fscale": 0.9}, {"f0": 2., "floc": 0}]),
    ("loglaplace", (3.,), [{}, {"floc": 0}, {"floc": 0, "f0": 2}, {"floc": 0, "fscale": 1.1}, {"floc": 1}, {"f0": 3, "fc": 3}]),
    ("reciprocal", (1., 9.), [{}]), ("erlang", (3,), [{}, {"floc": 0}]), ("invweibull", (3.,), [{}]), ("skewcauchy", (0.3,), [{}]),
    ("wrapcauchy", (0.4,), [{}]), ("trapezoid", (0.3, 0.6), [{}]), ("truncweibull_min", (1.5, 0.2, 2.), [{}]), ("maxwell", (), [{}, {"floc": 0}]),
    ("halfcauchy", (), [{"method": "MM"}]), ("laplace", (), [{"floc": 0, "fscale": 1}, {"shape": 1}]), ("pareto", (2.5,), [{"floc": 5}])]
for name, p, ways in FITS:
    law = getattr(st, name)
    x = law.ppf(u, *p)
    for k in ways:
        lab = "%s%r.fit %r" % (name, p, k)
        try:
            r = law.fit(x, **k)
        except Exception as e:
            print(lab, type(e).__name__, str(e)[:40])
        else:
            check(lab, r, 1e-5, 1e-6)
