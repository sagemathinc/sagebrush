import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// The laws of scipy.stats in lib/_scipy_laws.py beyond scipy-tests/test_stats_laws.py (which compares them with SciPy at
// ordinary points): far out in both tails, where the complement 1 - cdf has no digits, and at shapes near the ends of
// their ranges; and how the laws are loaded, frozen and fitted.
// test/scipy-laws-mpmath.json: [law, shapes, "cdf" or "sf", x, the value], x where the law has a tail near 1e-20, the
// value by mpmath's integral at 30 digits of the density as it's written in SciPy's documentation (made here; a law whose
// end is a number x can't come near enough to is left out).
const py = (code: string) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", code], { encoding: "utf8", maxBuffer: 1 << 24 });
const table = JSON.stringify(__dirname + "/../../test/scipy-laws-mpmath.json");

test("both tails near 1e-20 against 30-digit integrals", () => {
  assert.equal(py(`
import json, math
import scipy.stats as st
rows = json.load(open(${table}))
bad = []
for law, p, side, x, true in rows:
    d = getattr(st, law)
    v = getattr(d, side)(x, *p)
    w = math.exp(getattr(d, "log" + side)(x, *p))
    if not (abs(v / true - 1) < 2e-12 and abs(w / true - 1) < 1e-11):
        bad.append((law, p, side, x, float(v), w, true))
print(len(rows), bad)
`), "176 []\n");
});

test("the quantiles lead back, down to 1e-100 and at extreme shapes", () => {
  assert.equal(py(`
import numpy as np
import scipy.stats as st
np.seterr(all="ignore")
LAWS = dict(alpha=[(0.001,),(0.05,),(30.0,),(1000.0,)], bradford=[(0.001,),(0.05,),(30.0,),(1000.0,)],
    dweibull=[(0.001,),(0.05,),(30.0,),(1000.0,)], exponpow=[(0.001,),(0.05,),(30.0,),(1000.0,)],
    fatiguelife=[(0.001,),(0.05,),(30.0,),(1000.0,)], fisk=[(0.001,),(0.05,),(30.0,),(1000.0,)],
    foldcauchy=[(0.001,),(0.05,),(30.0,),(1000.0,)], genhalflogistic=[(0.001,),(0.05,),(30.0,),(1000.0,)],
    genlogistic=[(0.001,),(0.05,),(30.0,),(1000.0,)], gompertz=[(0.001,),(0.05,),(30.0,),(1000.0,)],
    invweibull=[(0.001,),(0.05,),(30.0,),(1000.0,)], kappa3=[(0.001,),(0.05,),(30.0,),(1000.0,)],
    laplace_asymmetric=[(0.001,),(0.05,),(30.0,),(1000.0,)], loglaplace=[(0.001,),(0.05,),(30.0,),(1000.0,)],
    lomax=[(0.001,),(0.05,),(30.0,),(1000.0,)], pareto=[(0.001,),(0.05,),(30.0,),(1000.0,)],
    powerlaw=[(0.001,),(0.05,),(30.0,),(1000.0,)], powernorm=[(0.001,),(0.05,),(30.0,),(1000.0,)],
    rdist=[(0.001,),(0.05,),(30.0,),(1000.0,)], truncexpon=[(0.001,),(0.05,),(30.0,),(1000.0,)],
    weibull_max=[(0.001,),(0.05,),(30.0,),(1000.0,)], invgamma=[(0.001,),(0.05,),(30.0,),(1000.0,)],
    dgamma=[(0.001,),(0.05,),(30.0,),(1000.0,)], loggamma=[(0.001,),(0.05,),(30.0,),(1000.0,)],
    gennorm=[(0.001,),(0.05,),(30.0,),(1000.0,)], halfgennorm=[(0.001,),(0.05,),(30.0,),(1000.0,)],
    chi=[(0.001,),(0.05,),(30.0,),(1000.0,)], foldnorm=[(0.001,),(0.05,),(30.0,),(1000.0,)],
    burr=[(0.05,0.05),(0.05,30.0),(30.0,0.05),(30.0,30.0)], burr12=[(0.05,0.05),(0.05,30.0),(30.0,0.05),(30.0,30.0)],
    exponweib=[(0.05,0.05),(0.05,30.0),(30.0,0.05),(30.0,30.0)],
    johnsonsb=[(0.05,0.05),(0.05,30.0),(30.0,0.05),(30.0,30.0)],
    johnsonsu=[(0.05,0.05),(0.05,30.0),(30.0,0.05),(30.0,30.0)],
    mielke=[(0.05,0.05),(0.05,30.0),(30.0,0.05),(30.0,30.0)],
    powerlognorm=[(0.05,0.05),(0.05,30.0),(30.0,0.05),(30.0,30.0)],
    gengamma=[(0.05,0.05),(0.05,30.0),(30.0,0.05),(30.0,30.0)],
    betaprime=[(0.05,0.05),(0.05,30.0),(30.0,0.05),(30.0,30.0)],
    kappa4=[(5.0,5.0),(-5.0,-0.9),(1e-08,1e-08),(-1e-08,0.5),(30.0,0.01)], wrapcauchy=[(1e-06,),(0.9999,)],
    trapezoid=[(0.0,0.0),(1.0,1.0),(0.0,1.0),(0.5,0.5)], skewcauchy=[(0.999,),(-0.999,)],
    truncpareto=[(1e-06,2.0),(50.0,10000000000.0),(0.01,1e+300),(-30.0,5.0)],
    truncweibull_min=[(0.1,0.001,1000.0),(50.0,0.5,3.0),(2.0,30.0,31.0)],
    loguniform=[(1e-300,1e+300),(1.0,1.000000001)])
q = np.array([1e-100, 1e-30, 1e-17, 1e-9, 1e-4, 0.3])
bad, n = [], 0
for name, shapes in LAWS.items():
    law = getattr(st, name)
    for p in shapes:
        a, b = law.support(*p)
        x = law.ppf([1e-9, 1e-4, 0.3, 0.6, 0.999], *p)
        x = x[(x > a) & (x < b) & (x != 0)]
        f, g = law.pdf(x, *p), np.exp(law.logpdf(x, *p))
        if not np.all((np.abs(f - g) <= 1e-11 * g) | (f == g)):
            bad.append((name, p, "pdf", x.tolist(), f.tolist(), g.tolist()))
        for inverse, side in (("ppf", "cdf"), ("isf", "sf")):
            x = getattr(law, inverse)(q, *p)
            y = getattr(law, side)(x, *p)
            # (room: what a rounding of x changes, its density times it.  Beside an end of the support that isn't 0, x can
            # be that end, and beyond the floats 0 or inf)
            room = 1e-12 + 1e-15 * np.abs(x) * law.pdf(x, *p) / q
            at_end = (np.abs(x - a) <= 1e-15 * np.abs(x)) | (np.abs(x - b) <= 1e-15 * np.abs(x)) | (np.abs(x) < 1e-300) | np.isinf(x)
            n += int(np.sum(~at_end))
            if np.any(np.isnan(x)) or not np.all((np.abs(y - q) / q < room) | at_end) or np.any(np.diff(x) * (1 if side == "cdf" else -1) < 0):
                bad.append((name, p, inverse, x.tolist(), y.tolist()))
print(n > 1500, bad)
`), "True []\n");
});

test("loaded by name, by a star import, frozen and pickled; listed by dir", () => {
  assert.equal(py(`
import pickle, sys, warnings
import scipy.stats as st
print("_scipy_laws" in sys.modules, all(n in dir(st) for n in ("laplace", "burr12", "norm")), "_scipy_laws" in sys.modules)
law = st.burr12(2, 3, loc=1)
print(law.sf(3), pickle.loads(pickle.dumps(law)).sf(3), pickle.loads(pickle.dumps(st.moyal)).name, pickle.loads(pickle.dumps(st.norm(1, 2))).cdf(1))
print(st.reciprocal.name, st.loguniform.name, st.gompertz.shapes, "_scipy_laws_fit" in sys.modules)
ns = {}
exec("from scipy.stats import *", ns)
print("gibrat" in ns, "betaprime" in ns, "norm" in ns)
print(st.triang.rvs(0.3, size=3, random_state=1).shape, st.burr12.pdf(1, -1, 2), st.laplace.cdf(0, scale=-1))
with warnings.catch_warnings(record=True) as w:
    warnings.simplefilter("always")
    st.erlang.cdf(1, 2.5)
print(w[0].category.__name__, w[0].message)
try:
    st.halfcauchy.fit([1, 2, 4], method="MM")
except st.FitError as e:
    print(e)
`), [
    "False True False",
    "0.008000000000000004 0.008000000000000004 moyal 0.5",
    "reciprocal loguniform c False",
    "True True True",
    "(3,) nan nan",
    "RuntimeWarning The shape parameter of the erlang distribution has been given a non-integer value array(2.5).",
    "Optimization failed: either a data moment or fitted distribution moment is non-finite.",
    ""].join("\n"));
});

// (powerlognorm(0.6, 1.2): SciPy says kurtosis 11754.1; powernorm(0.5) and chi(78): its integrals and differences keep 6 to 9
// digits.  The true values by mpmath's integrals of the density, or gamma functions, at 40 digits, made here)
test("moments where SciPy's are rough, and gompertz's entropy where e^c overflows", () => {
  assert.equal(py(`
import scipy.stats as st
def off(got, true, tol):
    return [(float(g), t) for g, t in zip(got, true) if not abs(g / t - 1) < tol]
print(off(st.powerlognorm.stats(0.6, 1.2, moments="mvsk"), (5.147382709784713, 213.2244990410229, 35.16808309604095, 12308.823803046922), 1e-10))
print(off(st.powernorm.stats(0.5, moments="mvsk"), (0.7043072198110881, 1.5572338047824235, 0.1371685985188355, -0.0168563288469807), 1e-10))
print(off(st.chi.stats(78, moments="mvsk"), (8.803500028524272, 0.49838724777312166, 0.08070540729765846, 0.00012562449471557836), 1e-8))
print(off([st.gompertz.entropy(1000.)], [-5.908754280976161], 1e-14))
`), "[]\n[]\n[]\n[]\n");
});

// (SciPy gives finite numbers for most of these: invweibull(1.5).var() -11.24, gengamma(0.48, -0.312).mean() -0.52,
// pareto.moment(2, 1.5) -3, and nan for kappa4(-0.5, 0.2), whose moments exist up to order 9)
test("a moment that doesn't exist is inf or nan, one that does is a number", () => {
  assert.equal(py(`
import numpy as np
import scipy.stats as st
np.seterr(all="ignore")
# (law, shapes, the order from which on the moments don't exist, from the powers of x in the tails)
bad = []
for name, p, top in [("alpha", (1.5,), 1), ("burr", (2.5, 0.7), 2.5), ("burr12", (1.3, 2.2), 2.86), ("fisk", (1.5,), 1.5), ("foldcauchy", (1.,), 1),
        ("halfcauchy", (), 1), ("invweibull", (1.5,), 1.5), ("invweibull", (0.421,), 0.421), ("kappa3", (1.5,), 1.5), ("kappa4", (0.5, -0.5), 2),
        ("kappa4", (-0.2, -0.3), 3.33), ("kappa4", (-0.5, 0.2), 10), ("kappa4", (-3., 1.), 0.33), ("kappa4", (-3., 0.), 99), ("kappa4", (-3., 0.5), 0.67),
        ("levy_l", (), 0.5), ("loglaplace", (1.5,), 1.5), ("lomax", (1.5,), 1.5), ("mielke", (1.2, 1.5), 1.5), ("pareto", (1.5,), 1.5), ("pareto", (2.5,), 2.5),
        ("skewcauchy", (0.5,), 1), ("invgamma", (1.2,), 1.2), ("gengamma", (0.48, -0.312), 0.15), ("gengamma", (2., -1.5), 3), ("betaprime", (5., 1.5), 1.5)]:
    law = getattr(st, name)
    for k, v in enumerate(law.stats(*p, moments="mvsk"), 1):
        if np.isfinite(v) != (k < top) or np.isfinite(law.moment(k, *p)) != (k < top):
            bad.append((name, p, k, float(v), float(law.moment(k, *p))))
print(bad)
# (30-digit integrals, made here)
print(max(abs(st.kappa4.moment(n, -0.5, 0.2) / t - 1) for n, t in ((1, 0.0883526945603467), (2, 2.03564064954612), (3, -1.2962923059059))) < 1e-12)
print(abs(st.moyal.moment(5) / 3060.77552072644 - 1) < 1e-8)
`), "[]\nTrue\nTrue\n");
});
