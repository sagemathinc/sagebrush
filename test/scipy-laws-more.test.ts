import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// The laws of scipy.stats in lib/_scipy_laws_more.py beyond scipy-tests/test_stats_laws_more.py (which compares them with
// SciPy near their middles).  test/scipy-laws-more-exact.json: [law, shapes, points, [log pdf, log cdf, log sf] at each], at
// extreme shapes and from one tail to the other, the values from integrals of the documented densities by mpmath at 30 digits
// (irwinhall and ksone: exact fractions), made for this test; null where a logarithm is within 1e-10 of 0.
const py = (code: string) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", code], { encoding: "utf8", maxBuffer: 1 << 24 });
const table = JSON.stringify(__dirname + "/../../test/scipy-laws-more-exact.json");

test("densities, both tails and quantiles at extreme shapes against 30-digit integrals", () => {
  assert.equal(py(`
import json
import numpy as np
import scipy.stats as st
rows = json.load(open(${table}))
bad, n = [], 0
np.seterr(all="ignore")
for law, p, x, true in rows:
    d = getattr(st, law)
    x = np.array(x)
    for k, f in enumerate(("logpdf", "logcdf", "logsf")):
        want = np.array([np.nan if t[k] is None else t[k] for t in true])
        off = np.abs(getattr(d, f)(x, *p) - want) / np.maximum(np.abs(want), 1 if k == 0 else 0)
        n += int(np.sum(want == want))
        # (pearson3 at skew 1e-5 is incomplete gamma functions with 4e10 degrees of freedom)
        if not np.nanmax(off) < (1e-9 if law == "pearson3" and p[0] == 1e-5 else 5e-12):
            bad.append((law, p, f, float(np.nanmax(off))))
print(len(rows), n, bad)
`), "47 900 []\n");
});

test("densities at the very end of the support are their limits there", () => {
  // (by the documented formulas: pearson3 is x^(A - 1) e^-x moved, A = 4/skew^2; near the end genhalflogistic is
  // 2 (1 - c x)^(1/c - 1), exponweib a c x^(a c - 1), ncf e^(-nc/2) at dfn = 2, and kappa4 with h, k < 0 (-h)^(1/h - 1) (1 - k x)^(1/(h k) - 1))
  assert.equal(py(`
import warnings
import numpy as np
import scipy.stats as st
warnings.simplefilter("error")
inf = np.inf
ROWS = [("pearson3", (2.,), -1., 1.), ("pearson3", (-2.,), 1., 1.), ("pearson3", (4.,), -.5, inf), ("pearson3", (-8.,), .25, inf), ("pearson3", (1.,), -2., 0.),
        ("pearson3", (2.,), -1.25, 0.), ("pearson3", (0.,), 0., (2 * np.pi) ** -.5),
        ("genhalflogistic", (1.,), 1., 2.), ("genhalflogistic", (.25,), 4., 0.), ("genhalflogistic", (4.,), .25, inf), ("ksone", (1,), 1., 1.), ("ksone", (1,), 0., 1.), ("ksone", (5,), 1., 0.),
        ("exponweib", (.25, 4.), 0., 1.), ("exponweib", (8., .125), 0., 1.), ("exponweib", (.5, 1.5), 0., inf), ("exponweib", (5., .5), 0., 0.),
        ("ncf", (2., 5., 0.), 0., 1.), ("ncf", (2., 5., 3.), 0., np.exp(-1.5)), ("ncf", (1., 5., 1.), 0., inf), ("ncf", (3., 5., 1.), 0., 0.),
        ("kappa4", (-2., -.5), -2., 2 ** -1.5), ("kappa4", (-.5, -.5), -2., 0.), ("kappa4", (-4., -.5), -2., inf), ("kappa4", (0., -.5), -2., 0.)]
bad = []
for law, p, x, want in ROWS:
    d = getattr(st, law)
    got = d.pdf(x, *p), d.pdf([x, x], *p)[1], 2 * d.pdf(3 + 2 * x, *p, loc=3, scale=2)
    with np.errstate(all="ignore"):
        got += (np.exp(d.logpdf(x, *p)),)
    if not all(g == want or abs(g - want) < 1e-14 for g in got):
        bad.append((law, p, x, [float(g) for g in got]))
print(len(ROWS), bad)
`), "25 []\n");
});

// (a test for each side, as each takes seconds)
for (const side of ['("ppf", "logcdf")', '("isf", "logsf")']) test(`quantiles lead back to their probabilities, from 1e-60 on, together or one by one: ${side}`, () => {
  assert.equal(py(`
import numpy as np
import scipy.stats as st
np.seterr(all="ignore")
LAWS = dict(argus=(30.,), cosine=(), crystalball=(3., 1.5), exponnorm=(1000.,), gausshyper=(.05, 30., 3., 1e4), genexpon=(1e-6, 1., 1e-3),
            genhyperbolic=(-.5, 50., -49.), geninvgauss=(-30., 1e-3), invgauss=(1e-4,), irwinhall=(9,), jf_skew_t=(.2, .3), ksone=(50,),
            landau=(), ncf=(50., 4., 1e4), nct=(3., -1e3), norminvgauss=(200., 190.), pearson3=(-.01,), recipinvgauss=(1e-3,),
            rel_breitwigner=(1e-3,), skewnorm=(.01,), vonmises=(1e4,), wald=(), dpareto_lognorm=(0., 2., 1.5, 1e3))
q = np.array([1e-60, 1e-9, .02, .5, .7])
bad = []
for name, p in LAWS.items():
    law = getattr(st, name)
    for inv, f in (${side},):
        x = getattr(law, inv)(q, *p)
        if name in ("argus", "gausshyper", "irwinhall", "ksone", "cosine", "pearson3", "vonmises"):
            keep = (q > 1e-10) if name != "cosine" else q > .01             # (closer to an end of the support than floats are)
        else:
            keep = x == x
        off = np.abs(getattr(law, f)(x, *p) / np.log(q) - 1)[keep]
        if not np.all(off < 1e-7) or not abs(getattr(law, inv)(.02, *p) - x[2]) <= 1e-9 * abs(x[2]):
            bad.append((name, inv, off.tolist()))
print(bad)
`), "[]\n");
});

test("wide and steep laws, far tails and a law's ends in one array: each entry is what it is alone", () => {
  // (the values from integrals of the documented densities by mpmath at 25 to 40 digits, made for this test; ksone with n = 1 is
  // uniform, and its P(X <= x) = x (1 + x)^(n - 1) up to 1/n; truncweibull_min and its quantiles, and ncf with nc = 0 at the far ends,
  // are closed forms)
  assert.equal(py(`
import warnings
import numpy as np
import scipy.stats as st
warnings.simplefilter("error")
inf = np.inf
S, T = .5 ** 100, .51 ** 100
ROWS = [("genhyperbolic", "ppf", [.6, 1e-9], (3., .05, .049), [3075.1424172207828, -118.57326261631932]),
        ("genhyperbolic", "ppf", [.2, .05, .8], (1., 1e-3, 0.), [-916.29417753921512, -2302.5886928962922, 916.29417753921512]),
        ("ncf", "isf", [1e-100, .5], (520., .5, 0.), [inf, 5.71552195875392116]), ("ncf", "ppf", [1e-100, .5], (.5, .5, 0.), [0., 1.]),
        ("truncweibull_min", "sf", [1e-4, .9, 1.02], (100., [0., 1e-4, 1e-4], 1.2), [1., .99997343895386324, .00071398677496633337]),
        ("truncweibull_min", "logsf", [1e-3, 1.01], (110., 0., 1.2), [0., -2.9877972010972282]),
        ("truncweibull_min", "ppf", [.5, .1], (100., 1e-4, 1.2), [.99634157918202571, .97774764565259074]),
        ("truncweibull_min", "isf", [1e-100, .5, .999], (100., .5, .51), [.51, (S + (T - S) / 2) ** .01, (S + (T - S) / 1000) ** .01]),
        ("truncweibull_min", "isf", [1e-160, .5], (1., 0., 1000.), [368.413614879047309, .693147180559945309]),
        ("truncweibull_min", "logpdf", [1e-8, .5], (50., 1e-20, 1.), [-898.24265830285068, -29.5935136966220931]),
        ("crystalball", "logcdf", [-9., -6.5, -20., -41., -39.5, -1., 2.], ([10., 7., 40., 40., 40., 8., 8.], [3., 3., 2., 2., 2., 2., 2.]),
         [-43.628114362162001, -23.921417072837502, -203.91715537109726, -806.95919324448209, -784.72087910200826, -1.8410216450092601, -.023012909328963474]),
        ("ksone", "ppf", [1e-100, .25, 1e-300], (1,), [1e-100, .25, 1e-300]), ("ksone", "ppf", [1e-300, 1e-300], ([5, 40],), [1e-300, 1e-300]),
        ("landau", "logcdf", [0., -1., -5.5, -7., -20.], (), [-1.0072041624030191, -2.3417318140622388, -1327.6983207986501, -13966.252253615565, -10312148999624.209]),
        ("vonmises", "logsf", [3., -4., 2.5], (60.,), [-120.61178442455661, 0., -110.48057019652566])]
same = lambda got, want: all(g == w or abs(g - w) <= 1e-10 * abs(w) < inf for g, w in zip(got, want, strict=True))
bad = []
for law, f, x, p, want in ROWS:
    f = getattr(getattr(st, law), f)
    got = f(x, *p)
    one = [f(v, *[np.broadcast_to(a, len(x))[i] for a in p]) for i, v in enumerate(x)]
    if not (same(got, want) and same(one, want)):
        bad.append((law, np.asarray(got).tolist(), np.asarray(one).tolist()))
print(len(ROWS), bad)
with np.errstate(all="ignore"):
    print(st.vonmises.logsf([3., 4.], 60.)[0] == st.vonmises.logsf(3., 60.), st.landau.logcdf(-9.) < -323064)
`), "15 []\nTrue True\n");
});

test("moments: exact ones of high order, and nan or inf where there is none", () => {
  assert.equal(py(`
import numpy as np
import scipy.stats as st
# (sums and integrals at 30 digits; crystalball has its power on the left only: a mean of -inf)
for name, p, k, want in (("ncf", (5., 13., 2.), 6, 114369.832770684367), ("ksone", (7,), 1, 0.215581335765103), ("ksone", (7,), 6, 0.00147241467221852),
                         ("norminvgauss", (1.5, .4), 5, 11.6335928089654), ("norminvgauss", (1.5, .4), 6, 56.5145272799426), ("invgauss", (.5,), 3, .5 ** 3 * (1 + 3 * .5 + 3 * .25)),
                         ("exponnorm", (2.,), 5, 5 * 3 * 2 + 10 * 48 + 3840.), ("irwinhall", (2,), 5, 3.)):
    v = getattr(st, name).moment(k, *p)
    print(name, k, bool(abs(v - want) < 1e-9 * abs(want)) or float(v))
print([float(v) for v in (st.nct.moment(5, 4.5, 1.), st.nct.mean(1., 0.), st.ncf.var(5, 4, 1.), st.landau.mean(), st.genhyperbolic.mean(-.5, 1., 1.),
                          st.rel_breitwigner.moment(3, 2.), st.rel_breitwigner.moment(4, 2.), st.dpareto_lognorm.moment(3, 0., 1., 2., 5.), st.crystalball.mean(1., 1.5))])
print(abs(st.ksone.entropy(1000) + 3.205323022003) < 1e-11)
# (mean, variance, skewness, excess kurtosis from the pieces' polynomials, integrated exactly in 60 digits)
for n, want in ((7, (0.21558133576510273, 0.014687481204729145, 0.57793660623794237, 0.061962856663140914)),
                (40, (0.095113913085686182, 0.0026607275951478166, 0.62356026356225306, 0.21321583305603251))):
    print(np.max(np.abs(np.array(st.ksone.stats(n, moments="mvsk")) / want - 1)) < 1e-11)
`), [
    ...["ncf 6", "ksone 1", "ksone 6", "norminvgauss 5", "norminvgauss 6", "invgauss 3", "exponnorm 5", "irwinhall 5"].map((s) => s + " True"),
    "[nan, nan, nan, nan, nan, inf, inf, nan, -inf]",
    "True",
    "True",
    "True",
    ""].join("\n"));
});

test("loaded by name, frozen, pickled, listed; what isn't fitted or drawn says so", () => {
  assert.equal(py(`
import pickle, sys
import numpy as np
import scipy.stats as st
print("_scipy_laws_more" in sys.modules, "nct" in dir(st), "nct" in st.__all__)
z = st.skewnorm(4., loc=1, scale=2)
print(z.pdf(1) == pickle.loads(pickle.dumps(z)).pdf(1), "_scipy_laws" in sys.modules, "_scipy_laws_more_fit" in sys.modules)
print(st.nct.pdf([0, 1], -1, 2.), st.vonmises.cdf(7., 2.) > 1, st.vonmises_line.cdf(7., 2.), st.skewnorm.pdf(0, 0.) == st.norm.pdf(0))
try:
    st.irwinhall.fit([1., 2.])
except NotImplementedError as e:
    print(str(e)[:45])
try:
    st.nct.rvs(4., 1., size=2, random_state=np.random.default_rng(1))
except Exception as e:
    print(type(e).__name__, "standard_gamma" in str(e))
`), [
    "False True True",
    "True False False",
    "[nan nan] True 1.0 True",
    "The generic `fit` implementation is unreliabl",
    "AttributeError True",
    ""].join("\n"));
});

test("every continuous law at -inf and inf: density 0, cdf and sf 0 and 1, by loc and scale too (vonmises has a period: nan)", () => {
  assert.equal(py(`
import numpy as np
import scipy.stats as st
np.seterr(all="ignore")
shapes = dict(argus=(1.,), crystalball=(2.,7.5), dpareto_lognorm=(.1,.5,8.,2.), exponnorm=(1.5,), gausshyper=(2.,3.,1.5,2.),
genexpon=(1.,2.,3.), genhyperbolic=(1.5,2.,.5), geninvgauss=(2.3,1.5), invgauss=(.7,), irwinhall=(4,), jf_skew_t=(6.,7.),
ksone=(7,), ncf=(5.,13.,2.), nct=(7.5,.7), norminvgauss=(1.5,.4), pearson3=(.7,), recipinvgauss=(.6,), rel_breitwigner=(3.,),
skewnorm=(2.,), vonmises=(2.,), vonmises_line=(2.,), studentized_range=(3.,10.), genextreme=(-.1,), truncnorm=(-1.,2.),
truncpareto=(2.,5.), trapezoid=(.2,.8), triang=(.3,), truncweibull_min=(2.,.5,2.), truncexpon=(4.,), kstwo=(10,),
levy_stable=(1.8,-.5), beta=(2.,3.), betaprime=(5.,6.), burr=(2.,3.), burr12=(2.,3.), f=(5.,9.), genhalflogistic=(.7,),
halfgennorm=(.7,), kappa4=(.1,.2), kappa3=(1.,), johnsonsb=(1.,2.), johnsonsu=(1.,2.), loguniform=(.1,2.),
reciprocal=(.1,2.), mielke=(3.,2.), powerlognorm=(2.,.5), powernorm=(2.,), rdist=(1.6,), tukeylambda=(.1,), exponpow=(2.,),
exponweib=(2.,2.), gengamma=(4.,3.), genlogistic=(.5,), gennorm=(1.3,), genpareto=(.1,), gompertz=(1.,), invgamma=(4.,),
invweibull=(3.,), lomax=(2.,), loggamma=(.4,), loglaplace=(3.,), lognorm=(.9,), nakagami=(5.,), ncx2=(5.,1.), pareto=(2.6,),
powerlaw=(1.7,), t=(3.,), wrapcauchy=(.3,), weibull_min=(2.,), weibull_max=(2.,), alpha=(3.,), bradford=(.3,), chi=(4,),
chi2=(4,), dgamma=(1.1,), dweibull=(2.,), skewcauchy=(.5,), erlang=(3,), fatiguelife=(2.,), fisk=(3.,), foldcauchy=(4.,),
foldnorm=(2.,), gamma=(2.,), laplace_asymmetric=(2.,))
ends = dict(pdf=(0, 0), logpdf=(-np.inf, -np.inf), cdf=(0, 1), sf=(1, 0), logcdf=(-np.inf, 0), logsf=(0, -np.inf))
laws = [n for n in sorted(dir(st)) if isinstance(getattr(st, n, None), st.rv_continuous)]
q, bad = np.array([-np.inf, np.inf]), []
for name in laws:
    d, p = getattr(st, name), shapes.get(name, ())
    for f, want in ends.items():
        if name == "vonmises" and "pdf" in f:
            want = (np.nan, np.nan)
        for v in (getattr(d, f)(q, *p), getattr(d, f)(q, *p, loc=1, scale=2), [getattr(d, f)(x, *p) for x in q]):
            if not np.array_equal(v, want, equal_nan=True):
                bad.append((name, f, list(v)))
print(len(laws) >= 94, bad)
print(st.gamma.pdf([1, np.inf, 2], 2), st.f.pdf(np.inf, 3, 7.5), st.norm.pdf(1, scale=[1, 0]))
`), ["True []", "[0.36787944 0.         0.27067057] 0.0 [0.24197072        nan]", ""].join("\n"));
});
