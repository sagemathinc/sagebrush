import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// The laws of scipy.stats in lib/_scipy_laws_discrete.py beyond scipy-tests/test_stats_laws_discrete.py (which compares them
// with SciPy near their middles).  test/scipy-laws-discrete-exact.json: [law, shapes, function, k, value], the value from the
// law's definition by exact fractions (betabinom, nhypergeom, the two noncentral hypergeometric laws, poisson_binom) or in
// 60 digits by mpmath, made here: both tails, their logarithms next to 0, moments and entropies.
const py = (code: string) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", code], { encoding: "utf8", maxBuffer: 1 << 24 });
const table = JSON.stringify(__dirname + "/../../test/scipy-laws-discrete-exact.json");

test("probabilities, both tails, moments and entropies against exact values", () => {
  assert.equal(py(`
import json
import numpy as np
import scipy.stats as st
rows = json.load(open(${table}))
bad = []
for law, p, f, k, true in rows:
    d = getattr(st, law)
    v = d.stats(*p, moments="mvsk") if f == "stats" else d.entropy(*p) if f == "entropy" else getattr(d, f)(k, *p)
    off = np.max(np.abs(np.asarray(v, dtype=float) - true) / np.abs(true))
    room = 1e-9 if f == "stats" else 3e-12 if f.startswith("log") or f == "entropy" else 2e-13 * max(1, abs(np.log(true)))
    if not off < room:
        bad.append((law, p, f, k, v, true))
print(len(rows), bad)
`), "423 []\n");
});

test("quantiles from both sides: the least k that reaches q, or leaves at most q above it", () => {
  assert.equal(py(`
import numpy as np
import scipy.stats as st
LAWS = dict(bernoulli=[(.3,)], planck=[(1e-3,), (2.3,)], boltzmann=[(1.4, 40), (1e-4, 60)], dlaplace=[(.01,), (30.,)], logser=[(.6,), (.9999,)],
            zipf=[(6.6,), (2.2,)], zipfian=[(1.25, 3000), (0., 50)], yulesimon=[(11.,), (1.5,)], betabinom=[(200, .4, .7)],
            betanbinom=[(5, 9.3, 1.)], nhypergeom=[(500, 120, 300)], skellam=[(15., 8.), (1000., 1e-10)], nchypergeom_fisher=[(400, 150, 120, 3.)],
            nchypergeom_wallenius=[(140, 80, 60, .5)], poisson_binom=[([.1, .5, .7, .03, .9],)])
bad = []
for name, shapes in LAWS.items():
    law = getattr(st, name)
    for p in shapes:
        for q in (1e-20, 1e-9, .013, .37, .81, .9999):
            a, b = law.support(*p)
            k = law.ppf(q, *p)
            if not (law.cdf(k, *p) >= q and (k == a or law.cdf(k - 1, *p) < q)):
                bad.append((name, p, "ppf", q, k))
            if name == "betanbinom" and q < 1e-9:
                continue                                             # (its upper tail is 1 - cdf)
            k = law.isf(q, *p)
            if k > 2 ** 53:
                continue                                             # (k - 1 isn't a float)
            if not (law.sf(k, *p) <= q and (k == a or law.sf(k - 1, *p) > q)):
                bad.append((name, p, "isf", q, k))
print(bad)
`), "[]\n");
});

test("loaded by name, frozen, pickled, listed; one argument for poisson_binom's trials", () => {
  assert.equal(py(`
import pickle, sys
import numpy as np
import scipy.stats as st
print("_scipy_laws_discrete" in sys.modules, "zipf" in dir(st), "zipf" in st.__all__)
z = st.zipfian(1.25, 10)
print(z.pmf(1) == pickle.loads(pickle.dumps(z)).pmf(1), "_scipy_laws" in sys.modules)
d = st.poisson_binom([.5, .5], loc=1)
print(d.pmf([1, 2, 3]).tolist(), d.support(), st.poisson_binom.cdf(0, [[.5, .5], [0., .2]]).tolist())
print(st.bernoulli.pmf([0, 1, 2], 1.5), st.nhypergeom.pmf(1, 5, 3, 3), st.zipf.stats(2.5), st.bernoulli.stats(1., moments="s"))
print(sorted(set(st.nchypergeom_fisher.rvs(5, 2, 4, 3., size=50, random_state=1).tolist())))
`), [
    "False True True",
    "True False",
    "[0.25, 0.5, 0.25] (np.int64(1), np.int64(3)) [0.25, 0.8]",
    "[nan nan nan] nan (np.float64(1.9473724663169567), np.float64(inf)) nan",
    "[1, 2]",
    ""].join("\n"));
});

// (skellam(3000, 3000) was nan; the logarithms by mpmath's Bessel functions at 30 digits, logser's entropies by its sums, made
// here; 2000 draws of zipfian(1.1, 10000) took 37 s, one search each)
test("skellam at large means, entropy near p = 1, long tails, and thousands of draws at once", () => {
  assert.equal(py(`
import time
import numpy as np
import scipy.stats as st
s = st.skellam
print(np.round(s.cdf([0, 100], 3000, 3000), 8).tolist(), np.round(s.cdf([-1000, 0, 1000], 1e6, 1e6), 8).tolist())
def off(got, true, tol):
    return [(float(g), t) for g, t in zip(got, true) if not abs(g / t - 1) < tol]
print(off(s.logpmf([99, 101, 150], 0.01, 0.02), (-815.07605178239646, -833.50668289641768, -1295.8256324231341), 1e-14),
      off(s.logpmf([5, 90, 120], 1e-9, 1e-3), (-108.40482092851393, -2183.2475649463863, -2944.6052884158475), 1e-14),
      off(s.logpmf([700], 100, 0.5), (-766.76037903396139,), 1e-14))
print(off([st.logser.entropy(1 - 1e-5), st.logser.entropy(1 - 1e-7)], (7.789153948067815, 10.38066220145702), 1e-12))
# (P(X > k) for n = 1 is B(a, b + k + 1)/B(a, b): here (0.2)_(k+1)/(3.2)_(k+1))
print(off([st.betanbinom.sf(k, 1, 3, 0.2) for k in (0, 1, 3)], (0.0625, 0.0625 * 1.2 / 4.2, 0.0625 * 1.2 / 4.2 * 2.2 / 5.2 * 3.2 / 6.2), 1e-14))
t = time.time()
print(st.zipfian.rvs(1.1, 10000, size=20000, random_state=1)[:6].tolist(), st.zipfian.ppf([0.3, 0.9], 0.3, 10**8).tolist(), time.time() - t < 20)
`), `[0.50257522, 0.90276529] [0.23985991, 0.50014105, 0.76035979]
[] [] []
[]
[]
[12, 221, 1, 5, 1, 1] [17907406.0, 86026503.0] True
`);
});
