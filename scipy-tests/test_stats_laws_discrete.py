"""The laws of scipy.stats in lib/_scipy_laws_discrete.py against SciPy (scipy-tests/run.py): each law at one or more shapes,
its functions near its middle, its quantiles, support, moments and entropy, with loc, frozen, and seeded draws.  What is far
out in the tails, and entropies whose sums SciPy ends early, are in test/scipy-laws-discrete.test.ts, against exact values.
Some of the shapes are those of SciPy's own tests (scipy/stats/_distr_params.py, BSD 3-clause)."""
import warnings
import numpy as np
import scipy.stats as st
from _check import check

warnings.simplefilter("ignore")
np.seterr(all="ignore")
TRIALS = [.1, .5, .7, .03, .9]
LAWS = dict(
    bernoulli=[(.3,)], planck=[(.51,), (2.3,)], boltzmann=[(1.4, 19), (.02, 30)], dlaplace=[(.8,), (2.5,)], logser=[(.6,), (.98,)],
    zipf=[(6.6,), (2.2,)], zipfian=[(1.25, 10), (0.5, 2000), (3., 7), (0., 5), (1., 100000)], yulesimon=[(11.,), (1.5,)],
    betabinom=[(5, 2.3, .63), (200, .4, .7)], betanbinom=[(5, 9.3, 1.), (3, 4.5, 6.)], nhypergeom=[(20, 7, 12), (60, 20, 8), (5, 3, 0)],
    skellam=[(15., 8.), (.3, 40.)], nchypergeom_fisher=[(140, 80, 60, .5), (30, 12, 9, 4.)],
    nchypergeom_wallenius=[(140, 80, 60, .5), (30, 12, 9, 4.)], poisson_binom=[(TRIALS,), ([.2] * 30,)])
# (SciPy's entropies of these are sums ended early: zipfian(1., 100000)'s 1.217, the true one 7.968)
EARLY = {"zipf", "zipfian", "logser", "betanbinom", "yulesimon"}
# (their draws are BiasedUrn's in SciPy)
OTHER_DRAWS = {"nchypergeom_fisher", "nchypergeom_wallenius"}
q = np.array([1e-4, .011, .21, .53, .8, .99, .9999])

for name, shapes in LAWS.items():
    law = getattr(st, name)
    print(name, law.name)
    for p in shapes:
        lab = name + repr(p)[:40]
        # (SciPy's Wallenius probabilities are good to about 1e-8)
        tol = 1e-6 if name == "nchypergeom_wallenius" else 1e-9
        m, s = [float(v) if np.isfinite(v) else 5. for v in (law.mean(*p), law.std(*p))]
        k = np.unique(np.floor(np.array([m - 2 * s, m - s, m, m + 1, m + s, m + 3 * s])))
        for f in ("pmf", "logpmf", "cdf", "logcdf", "sf", "logsf"):
            check(lab + " " + f, getattr(law, f)(k, *p), tol, 1e-13)
        check(lab + " ppf", law.ppf(q, *p), 0)
        check(lab + " isf", law.isf(q[1:-1], *p), 0)
        check(lab + " between points", [law.pmf(1.5, *p), law.sf(2, *p, loc=1)], 1e-9, 1e-13)
        check(lab + " support", law.support(*p), 0)
        check(lab + " stats", law.stats(*p, moments="mvsk"), 1e-4 if tol > 1e-9 else 1e-7, 1e-9)
        check(lab + " moment", law.moment(2, *p), 1e-8)
        check(lab + " frozen", law(*p).cdf(k), tol, 1e-13)
        if name not in EARLY:
            check(lab + " entropy", law.entropy(*p), 1e-8)
        if name not in OTHER_DRAWS:
            check(lab + " rvs", law.rvs(*p, size=(2, 5), random_state=3), 0)
check("many shapes", st.betabinom.pmf([[0], [1], [2]], [4, 6], [1., 2.], 3.), 1e-12)
check("many trials", st.poisson_binom.pmf([[0], [1]], [[.2, .3], [.4, .1]]), 1e-12)
