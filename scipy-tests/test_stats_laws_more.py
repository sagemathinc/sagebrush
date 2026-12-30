"""The laws of scipy.stats in lib/_scipy_laws_more.py against SciPy (scipy-tests/run.py): each law at one or more shapes, its
functions near its middle, its quantiles, support, moments and entropy, with loc and scale, frozen, seeded draws, arrays of
shapes, and the fits that SciPy gives formulas or starting points of their own.  What is far out in the tails and at extreme
shapes is in test/scipy-laws-more.test.ts, against exact values.
Some of the shapes are those of SciPy's own tests (scipy/stats/_distr_params.py, BSD 3-clause)."""
import warnings
import numpy as np
import scipy.stats as st
from _check import check

warnings.simplefilter("ignore")
np.seterr(all="ignore")
LAWS = dict(
    argus=[(.4,), (1.,), (3.,)], cosine=[()], crystalball=[(2., 7.5), (1., 3.)], dpareto_lognorm=[(.1, .5, 8., 2.), (1., 2., 5., 6.)],
    exponnorm=[(1.5,), (.2,)], gausshyper=[(2., 3., 1.5, 2.), (13.76, 3.119, 2.515, 5.181)], genexpon=[(1., 2., 3.), (9.1, 16.2, 3.28)],
    genhyperbolic=[(1.5, 2., .5), (.5, 1.5, -.5)], geninvgauss=[(2.3, 1.5), (-1.2, 2.), (.3, .2)], invgauss=[(.7,), (.145,), (4.,)],
    irwinhall=[(4,), (10,)], jf_skew_t=[(6., 7.), (8., 4.)], ksone=[(7,), (40,)], landau=[()], ncf=[(5., 13., 2.), (27., 27., .4)],
    nct=[(7.5, .7), (14., .24)], norminvgauss=[(1.5, .4), (1.25, -.5)], pearson3=[(.7,), (-2.,), (0.,)], recipinvgauss=[(.6,), (2.,)],
    rel_breitwigner=[(3.,), (36.5,)], skewnorm=[(2.,), (-4.,), (0.,)], vonmises=[(2.,), (.3,)], vonmises_line=[(2.,), (4.,)], wald=[()])
# (SciPy's integrals leave the kurtosis of ksone(40) wrong in the 4th digit: 0.213160, exactly 0.2132158330560; ours is held to
# exact values in test/scipy-laws-more.test.ts)
ROUGH = {"ksone"}
q = np.array([1e-4, .011, .21, .53, .8, .99, .9999])

for name, shapes in LAWS.items():
    law = getattr(st, name)
    print(name, law.name)
    for p in shapes:
        lab = name + repr(p)
        x = law.ppf(np.array([.02, .2, .5, .77, .98]), *p).round(3)
        for f in ("pdf", "logpdf", "cdf", "logcdf", "sf", "logsf"):
            check(lab + " " + f, getattr(law, f)(x, *p), 1e-9, 1e-13)
        check(lab + " ppf", law.ppf(q, *p), 1e-8, 1e-12)
        check(lab + " isf", law.isf(q[1:-1], *p), 1e-8, 1e-12)
        check(lab + " loc, scale", [law.pdf(1.5, *p, loc=1, scale=2), law.sf(2, *p, loc=1, scale=2), *law.interval(.9, *p, loc=-1, scale=3)], 1e-8, 1e-12)
        check(lab + " support", law.support(*p), 1e-14)
        check(lab + " frozen", law(*p).cdf(x), 1e-9, 1e-13)
        check(lab + " rvs", law.rvs(*p, size=(2, 5), random_state=3), 1e-7, 1e-10)
        if name != "landau":
            check(lab + " stats", law.stats(*p, moments="mvsk"), 1e-3 if name in ROUGH else 1e-6, 1e-9)
            check(lab + " moment", law.moment(2, *p), 1e-7)
        check(lab + " entropy", law.entropy(*p), 1e-6 if name in ROUGH else 1e-8, 1e-9)

two = np.array([[.3], [1.2]])
check("arrays of shapes", st.nct.cdf(two, [3., 8.], [.5, -1.]), 1e-9)
check("arrays of shapes, integrals", st.exponnorm.sf(two, [.5, 2.]), 1e-9)
check("arrays of shapes, draws", st.invgauss.rvs([.5, 2.], size=(3, 2), random_state=4), 1e-9)
check("arrays of shapes, draws in blocks", st.argus.rvs([.5, 2.], size=(3, 2), random_state=4), 1e-9)
check("turns", [*st.vonmises.cdf([-7, 4, 10, 100.], 2.), *st.vonmises.sf([-7, 4, 10], 2.)], 1e-9)
check("not allowed", [st.genhyperbolic.pdf(1, 1., 1., 2.), st.ksone.cdf(.2, 2.5), st.norminvgauss.cdf(0, 1., 1.), st.ncf.sf(1, 0, 1, 1)], 0)

r = np.random.RandomState(1)
g = r.gamma(3., 1., 60)
n = r.normal(size=60) * 1.3 + .4
k = n + r.exponential(2, 60)
w = 1 + .7 * r.normal(size=60)
for lab, f in (("invgauss, loc", lambda: st.invgauss.fit(g, floc=0)), ("invgauss, loc and scale", lambda: st.invgauss.fit(g, floc=0, fscale=2)),
               ("invgauss, moments", lambda: st.invgauss.fit(g, method="mm")), ("skewnorm", lambda: st.skewnorm.fit(k)),
               ("skewnorm, moments", lambda: st.skewnorm.fit(k, method="mm")), ("skewnorm, shape", lambda: st.skewnorm.fit(k, fa=2)),
               ("vonmises", lambda: st.vonmises.fit(w)), ("vonmises, loc", lambda: st.vonmises.fit(w, floc=.5)),
               ("vonmises, far loc", lambda: st.vonmises.fit(w, floc=4.)), ("vonmises, shape", lambda: st.vonmises.fit(w, fkappa=3)),
               ("rel_breitwigner, loc", lambda: st.rel_breitwigner.fit(g + 2, floc=0)), ("norminvgauss", lambda: st.norminvgauss.fit(n)),
               ("exponnorm", lambda: st.exponnorm.fit(k))):
    check("fit: " + lab, f(), 1e-3, 1e-3)
for f in (lambda: st.invgauss.fit(n, floc=0), lambda: st.irwinhall.fit(g), lambda: st.vonmises.fit(w, foo=1)):
    try:
        f()
    except Exception as e:
        print(type(e).__name__, str(e)[:60])
