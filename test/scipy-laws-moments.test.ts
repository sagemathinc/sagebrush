import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// Moments, entropies, expectations and fits of scipy.stats' laws where they are hard: high orders, far tails, many terms.
// The values are closed forms, or sums and integrals of the documented densities by mpmath at 50 digits, made for this test; each
// closed form was compared with such a sum or integral too. What SciPy 1.18.1 gave says so.
const py = (code: string) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", code], { encoding: "utf8", maxBuffer: 1 << 24 });

const check = `
import warnings
import numpy as np
import scipy.stats as st
warnings.simplefilter("error")
nan, inf = np.nan, np.inf
def check(rows, rel=1e-10):
    bad = []
    for text, want in rows:
        try:
            got = eval(text)
        except Exception as e:
            bad.append((text, repr(e)[:200]))
            continue
        g, w = np.ravel(np.array(got, dtype=float)).tolist(), np.ravel(np.array(want, dtype=float)).tolist()
        if len(g) != len(w) or not all(a == b or a != a and b != b or abs(a - b) <= rel * abs(b) < inf for a, b in zip(g, w)):
            bad.append((text, g))
    print(len(rows), bad)
`;

test("moments of high order: closed forms, and inf or nan where there is none", () => {
  // (t: the product of (2i - 1) df/(df - 2i), i = 1 .. n/2; f: that of (1 + 2i/dfn) dfd/(dfd - 2i - 2), i = 0 .. n - 1)
  assert.equal(py(check + `
check([("st.t.moment(6, 4.5)", inf), ("st.t.moment(6, [7., 8., 6.])", [343., 160., inf]), ("st.t.moment(5, [7., 5., 4.])", [0., nan, nan]),
       ("st.t.moment(6, 9., 1., 2.)", 1 + 60 * 9 / 7 + 240 * 243 / 35 + 64 * 15 * 729 / 105), ("st.t.moment(6, inf)", 15.),
       ("st.f.moment(5, 5, 9)", inf), ("st.f.moment(5, [5, 10], [12., 20.])", [14.4144 * 64.8, 32]), ("st.f.moment(5, 5, 9, -3.)", inf),
       ("st.cauchy.moment(6)", inf), ("st.cauchy.moment(5, 1., 2.)", nan), ("st.levy.moment(5)", inf), ("st.levy.moment(5, -1., 2.)", inf),
       ("st.pareto.moment(3, 1.5, -3.)", inf), ("st.yulesimon.moment(5, 4.5)", inf), ("st.betanbinom.moment(5, 5, 4.5, 1.)", inf)])
`), "15 []\n");
});

test("a law on one point, and long sums of high powers", () => {
  // (betabinom's: the chances as fractions)
  assert.equal(py(check + `
check([("[st.bernoulli.moment(k, [0, .5, 1]) for k in (3, 4)]", [0, .5, 1] * 2), ("st.poisson_binom.moment(3, [1., 1., 1.])", 27), ("st.zipfian.moment(4, 2., 1)", 1),
       ("st.binom.moment(4, 5, 1., 1)", 1296), ("st.hypergeom.moment(3, 10, 10, 4)", 64), ("st.betabinom.moment(5, 2000, 3., 2.)", 5340953332571486.0)])
`), "6 []\n");
});

test("truncweibull_min where b^c is below the floats, and landau's far quantiles", () => {
  // (x^c is uniform between a^c and b^c then: with r = x/b the cdf is (r^c - (a/b)^c)/(1 - (a/b)^c); landau's tail is 2/(pi x) far out)
  assert.equal(py(check + `
W, c, b = st.truncweibull_min, 283., .07
g = lambda x: np.exp(c * np.log(x / b))
G = g(.0698)
check([("W.ppf([.5, 1e-9], c, 0., b)", [b * .5 ** (1 / c), b * 1e-9 ** (1 / c)]), ("W.isf([.5, .999], c, 0., b)", [b * .5 ** (1 / c), b * .001 ** (1 / c)]),
       ("W.pdf([.048, .069], c, 0., b)", [c * g(.048) / .048, c * g(.069) / .069]), ("W.cdf([.048, .069], c, 0., b)", [g(.048), g(.069)]),
       ("W.sf([.048, .069], c, 0., b)", [1, 1 - g(.069)]), ("W.mean(c, 0., b)", b * c / (c + 1)), ("W.cdf([.0699, .06995], c, .0698, b)", [(g(.0699) - G) / (1 - G), (g(.06995) - G) / (1 - G)]),
       ("W.ppf(.25, c, .0698, b)", b * (G + .25 * (1 - G)) ** (1 / c)), ("W.cdf([.069, 1.], [c, 2.], 0., [b, 2.])", [g(.069), np.expm1(-1.) / np.expm1(-4.)]),
       ("[W.moment(k, [10., 2., 10., .5, 2.], [0., 0., .02, .1, 3.], [.03, 1e-6, .03, .9, 5.]) for k in (1, 5)]", [[0.027272727272727271, 6.6666666666659997e-7, 0.02743315968822216, 0.39188832553276051, 3.1586354216049411], [1.6199999999999996e-8, 2.8571428571420628e-31, 1.644824242424242e-8, 0.062644603405041884, 322.34453093348758]]),
       ("st.landau.isf([1e-300, 1e-40])", [2 / np.pi * 1e300, 2 / np.pi * 1e40])], 1e-9)
`), "11 []\n");
});

test("poisson_binom's expectations: the whole sum over the trials", () => {
  assert.equal(py(check + `
P = [.1, .6, .7]
p0, p1, p2, p3 = .9 * .4 * .3, .1 * .4 * .3 + .9 * .6 * .3 + .9 * .4 * .7, .1 * .6 * .3 + .1 * .4 * .7 + .9 * .6 * .7, .1 * .6 * .7
check([("st.poisson_binom.expect(args=(P,))", 1.4), ("st.poisson_binom(P).expect()", 1.4), ("st.poisson_binom(P, 2).expect(lambda k: k * k)", 4 * p0 + 9 * p1 + 16 * p2 + 25 * p3),
       ("st.poisson_binom.expect(args=(P,), lb=1, ub=2)", p1 + 2 * p2), ("st.poisson_binom.expect(args=(P,), lb=1, ub=2, conditional=True)", (p1 + 2 * p2) / (p1 + p2)),
       ("st.poisson_binom.expect(args=([.3],))", .3), ("st.poisson_binom.expect(args=([.1, 1.6],))", nan)])
`), "7 []\n");
});

test("a shape that is nan has no law, and the others beside it have theirs", () => {
  assert.equal(py(check + `
alone = st.kappa4.stats(.1, .2)
check([("st.kappa4.stats(nan, .2)", [nan, nan]), ("st.gengamma.stats(2., nan)", [nan, nan]), ("st.gengamma.stats([2., 2.], [nan, 1.])", [nan, 2., nan, 2.]),
       ("st.kappa4.stats([nan, .1], .2)", [nan, alone[0], nan, alone[1]]), ("st.kappa4.support(nan, .2)", [nan, nan])])
`), "5 []\n");
});

test("kappa3, powernorm and powerlognorm far out", () => {
  // (kappa3's cdf is (1 + a x^-a)^(-1/a); at 1 - u powernorm's quantile is z with P(Z > z) = u^(1/c))
  assert.equal(py(check + `
check([("st.kappa3.cdf([10, 11, 20, 1.02, .5], 300.)", [1., 1., 1., .99806304693725191911, .49058349568361206964]), ("st.kappa3.cdf(1500, 100.)", 1.),
       ("st.kappa3.sf([10, 1.02, .5], 300.)", [1e-300, .0019369530627480808945, .50941650431638793036]),
       ("st.kappa3.logsf([10, 20, 1.02], 300.)", [-300 * np.log(10.), -300 * np.log(20.), np.log(.0019369530627480808945)]),
       ("st.kappa3.pdf([10, 1.02, .5], 300.)", [3e-299, .43153934636169561797, .98116699136722413928]), ("st.kappa3.isf(1e-300, 300.)", 10.),
       ("st.powernorm.ppf([.9999, .999999], .01)", [42.81022720661159819, 52.47230638844868014]), ("st.powerlognorm.ppf(.9999, .01, .1)", 72.31435959099180921)])
`), "8 []\n");
});

test("entropies and high moments of discrete laws are whole sums", () => {
  // (betanbinom's and yulesimon's entropies: 400 terms or more and the Euler-Maclaurin formula for the rest)
  assert.equal(py(check + `
check([("st.boltzmann.entropy([1e-3, 1.4, 1e-12, 700., 36., 20., 1.01], [2000, 19, 5, 3, 6, 6, 6])", [7.4493065772806123107, .74139009890737945459, 1.6094379124341003746, 6.9116332571755994e-302, 8.5822344719012087e-15, 4.3284226158300977e-8, 1.0149816628304513]),
       ("st.binom.entropy(100000, .5)", 6.4822540851215081), ("st.betanbinom.entropy(5, [3., 1.2], [1., .7])", [2.0227470463351425, 2.8663016646657066]),
       ("st.yulesimon.entropy([.5, 3., 2.5])", [3.483172041701455, .89184095741457322, 1.023288674130561]), ("st.yulesimon.entropy([.05, .01])", [23.463154648638358, 105.03706867873125]),
       ("st.yulesimon.moment(5, 12.)", 10.805194805194805), ("st.betanbinom.moment(5, 5, 14.5, 1.)", 51.096025086871769), ("st.binom.moment(5, 100000, .5)", 3.1253125046874688e23)], 1e-9)
`), "8 []\n");
});

test("at the far ends of the shapes, and in the middle beside them", () => {
  // (sums and integrals by mpmath; at c = 1/2 truncweibull_min's cdf is (x/b)^(1/2) where b^c is below the floats)
  assert.equal(py(check + `
check([("st.boltzmann.entropy([30., 40., 100.], 6)", [2.9008631203407212e-12, 1.7418252446695515e-16, 3.75727673578104432e-42]), ("st.t.moment(6, 1e6)", 15.0001800015000108),
       ("st.f.moment(5, 1e6, 12.)", 64.8012960090720259), ("st.yulesimon.entropy(100.)", .0565281415993224651), ("st.betanbinom.entropy(50, 300., 20.)", 2.07744827686616147),
       ("st.kappa3.cdf(3., .01)", .373732610482271624), ("st.powernorm.ppf([.3, .5, .5], [4.45, 4.45, 1e6])", [-1.42538026615133478, -1.06146916212717777, -4.82696512254378728]),
       ("st.truncweibull_min.ppf([.5, .1], .5, 0., 1e-40)", [2.5e-41, 1e-42]), ("st.poisson_binom.expect(args=([0., 1., 1.],))", 2)], 1e-9)
`), "9 []\n");
});

test("sums that end: chances below the floats, odd powers about 0, and wide laws", () => {
  // (the entropies are sums of the chances from their definition, and an integral for n = 20000, by mpmath)
  assert.equal(py(check + `
import time
rows = [("[st.dlaplace.moment(k, a) for k in (5, 7, 9) for a in (3., 5., 8., 10., 800.)]", [0] * 15), ("st.dlaplace.moment(6, [3., 800.])", [.595859363553647035, 0]),
        ("st.planck.moment(5, [750., 1., 1e-3])", [0, 75.8530933145578986, 119940019995000987]), ("st.yulesimon.entropy([1e4, 1e5])", [.00102112728676953018, .000125130417324226252]),
        ("st.betanbinom.entropy(1000, 300., 200.)", 5.65840670159673414), ("st.betanbinom.entropy(20000, 3., 2.)", 10.8352975419878705),
        ("st.f.moment(4, 5., [8., 20.])", [inf, 18.3333333333333333]), ("st.t.moment(4, [3., 20.], 1., 2.)", [inf, 94.3333333333333333]), ("st.skellam.moment(5, 3., 3.)", 0)]
check(rows, 1e-9)
slow = []
for text, _ in rows:
    start = time.perf_counter()
    eval(text)
    if time.perf_counter() - start > 5:                              # (a second here; a busy machine is slower)
        slow.append(text)
print(slow)
`), "9 []\n[]\n");
});

test("fits where a likelihood has no value on the way, and vonmises by moments", () => {
  // (SciPy 1.18.1's results)
  assert.equal(py(check + `
x, v = [1.2, 2.5, 3.1, 1.9, 4.4, 2.2, 7.5, 3.3], [.15, .3125, .3875, .2375, .55, .275, .9375, .4125]
check([("st.truncpareto.fit(x)", [.143342701630378, 9895.299601301236, 1.1993632697357202, .0006367302642797944]), ("st.halfcauchy.fit([2., 2., 2.])", [2., 0.]),
       ("st.halfcauchy.fit([2., 2., 2.], floc=0)", [0., 2.]), ("np.isfinite(st.pareto.fit([2., 2., 2.]))", [1, 1, 1]),
       ("st.vonmises.fit(v, method='MM')", [.9714764933871078, .40090445665814767, .20219605893184806])], 1e-6)
`), "5 []\n");
});

test("kappa3's cdf and pdf to the last digit where the plain formulas hold", () => {
  // (x (a + x^a)^(-1/a) and a (a + x^a)^(-1/a - 1): x/(1 + x) and 1/(1 + x)^2 at a = 1; 1 far out, where x^a is beyond the floats; and
  //  the others by mpmath at 60 digits)
  assert.equal(py(`
import scipy.stats as st
K = st.kappa3
print(K.cdf([.5, 1e200, 0., 1e300], [2., 2., 2., 400.]).tolist() == [1 / 3, 1., 0., 1.], K.cdf([.5, 3.], 1.).tolist() == [1 / 3, .75], K.pdf([1., 3., 0.], 1.).tolist() == [.25, .0625, 1.])
print([bool(abs(v / w - 1) < 1e-13) for v, w in ((K.cdf(3., .01), .37373261048227163184), (K.pdf(3., .01), .0012200963757199689176), (K.cdf(.5, 1e-12), .36787944117137126672), (K.pdf(.5, 1e-12), 7.3575888234251676375e-13),
       (K.cdf(2., 1e-4), .36792333256194807131), (K.pdf(1e60, 4.), 4e-300), (K.cdf(1.01, 300.), .99076768040574243767), (K.pdf(1.01, 300.), .92025654728413553508),
       (K.cdf(1e-320, .001), .12404428870321149378), (K.cdf(3., 1e-6), .36788002926775900671), (K.cdf(3., 1e-10), .36787944123025198113), (K.cdf(3., 1e-17), .36787944117144232748), (K.pdf(3., 1e-17), 1.2262648039048078203e-18),
       (K.cdf(.5, .0099), .36718096708568766867), (K.cdf(.5, .0101), .36716695859464363928), (K.pdf(.5, .0099), .0072479946177600653263), (K.pdf(.5, .0101), .0073936772158190029585))])
`), "True True True\n[" + Array(17).fill("True").join(", ") + "]\n");
});

test("betanbinom's entropy with a small a and a large b", () => {
  // (by mpmath at 40 digits: 1500 terms or more one by one, the rest by the Euler-Maclaurin formula; the chances are the same with n and b exchanged)
  assert.equal(py(check + `
check([("st.betanbinom.entropy(5, [2., 2., 3., 3.], [1e3, 1e4, 1e5, 1e6])", [9.32372371058737732, 11.6258596484397979, 13.2684989241309625, 15.5710750173285047]),
       ("st.betanbinom.entropy([10000, 3], [2., 1e4], [5., 1e6])", [11.6258596484397979, 6.45791506811546381]), ("st.betanbinom.entropy(1000000, 1e3, 1e3)", 12.1278942922281217)], 1e-9)
`), "3 []\n");
});
