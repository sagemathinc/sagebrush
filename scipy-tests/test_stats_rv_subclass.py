"""Distribution construction, numerical fallbacks and the probability distributions guide."""
import sys
sys.tracebacklimit = 0
import numpy as np
import scipy
from scipy import stats
from scipy.integrate import quad
from _check import check

print(dir(stats.norm()))


class deterministic_gen(stats.rv_continuous):
    def _cdf(self, x):
        return np.where(x < 0, 0., 1.)

    def _stats(self):
        return 0., 0., 0., 0.


d = deterministic_gen(name="deterministic")
print(d.name, d.shapes, d.numargs, d.stats(moments="mvsk"))
grid = np.arange(-3, 3, .5)
print(d.cdf(grid))
check("step derivative", d.pdf(grid), 1e-14)
for width in (.1, .001):
    check("step integral %s" % width, quad(d.pdf, -width, width), 1e-9, 1e-25)


class rising_gen(stats.rv_continuous):
    def _pdf(self, x):
        return 2*x


r = rising_gen(a=0, b=1, momtype=0, xtol=1e-13, name="rising", seed=31, longname="Rising")
print(r.name, r.a, r.b, r.shapes, r.numargs, r.xtol, r.moment_type)
print(r.pdf([-1, 0, .5, 1, 2]))
check("integrated cdf", r.cdf([0, .25, .5, 1]), 1e-13)
check("inverted cdf", r.ppf([0, .04, .5, 1]), 1e-11)
check("draws", r.rvs(size=3), 1e-11)
check("stats", r.stats(moments="mvsk"), 1e-10)
check("entropy", r.entropy(scale=3), 1e-11)
f = r(loc=2, scale=3)
print(f.a, f.b, f.support())
check("moment", f.moment(3), 1e-11)
check("conditional", f.expect(lambda x: x*x, lb=3, conditional=True), 1e-11)
check("interval", f.interval(.8), 1e-10)
check("nnlf", r.nnlf((2, 3), [3., 4.]), 1e-13)


class power_gen(stats.rv_continuous):
    def _pdf(self, x, alpha):
        return alpha*x**(alpha-1)

    def _cdf(self, x, alpha):
        return x**alpha

    def _ppf(self, q, alpha):
        return q**(1/alpha)


p = power_gen(name="power", a=0, b=1, badvalue=-9.)
print(p.shapes, p.numargs, p.pdf(.5, alpha=[-1, 1, 2]))
check("shape", p(alpha=2, loc=3, scale=2).stats(), 1e-10)
check("ppf draws", p.rvs([1, 2], size=(3, 2), random_state=31), 1e-14)
print(power_gen(shapes="a", a=0, b=1).cdf(.5, a=2))

v = stats.rv_discrete(name="sample", values=([5, -1, 2], [.25, .25, .5]), seed=31)
print(v.name, v.shapes, v.a, v.b, v.support())
print(v.pmf([-2, -1, 0, 2, 5, 6]))
print(v.cdf([-2, -1, .5, 2, 5, 6]))
print(v.sf([-2, -1, 0, 2, 5, 6]))
print(v.ppf([0, .25, .2500001, .75, 1]))
check("discrete stats", v.stats(moments="mvsk"), 1e-13)
print(v.rvs(size=(2, 4)), v.rvs(size=8, random_state=5), v.rvs())
print(v(loc=2).interval(1.))
ties = stats.rv_discrete(values=([2, 4, 8, 10], [.25, 0., .25, .5]))
print(ties.ppf([0, .25, .2500001, .5, .5000001, 1]))
print(ties.rvs(size=6, random_state=np.random.default_rng(42)))
check("discrete moments", [v.moment(3, loc=-2), v.entropy(), v.expect(lambda x: x*x)], 1e-13)

check("fit", r.fit([.1, .2, .4, .8], floc=0), 1e-11)
check("MM", r.fit([.1, .2, .4, .8], method="MM"), 1e-10)
print(stats.expon.mean(scale=3.))
print(stats.uniform.cdf([0, 1, 2, 3, 4, 5], loc=1, scale=4))
print(stats.gamma.numargs, stats.gamma.shapes)
print(stats.gamma(1, scale=2.).stats(), stats.gamma(a=1, scale=2.).stats())
rv = stats.gamma(1, scale=2.)
print(rv.mean(), rv.std())

grid = np.arange(-10, 12)
limits = grid - .5
probs = np.diff(stats.truncnorm.cdf(limits / 10 * 4, -4.2, 4.2))
check("truncated normal", probs, 1e-11)
grid = grid[:-1]
nd = stats.rv_discrete(name="normdiscrete", values=(grid, np.round(probs, decimals=7)))
print("mean = %6.4f, variance = %6.4f, skew = %6.4f, kurtosis = %6.4f" % nd.stats(moments="mvsk"))
check("standard deviation", np.sqrt(nd.stats(moments="v")), 1e-14)
draws = nd.rvs(size=500, random_state=123)
freq, edges = np.histogram(draws, bins=limits)
check("histogram", np.vstack([grid, freq, probs*500]).T, 1e-11)
f2 = np.hstack([freq[:5].sum(), freq[5:-5], freq[-5:].sum()])
p2 = np.hstack([probs[:5].sum(), probs[5:-5], probs[-5:].sum()])
print(f2)
check("combined", p2, 1e-11)
check("histogram chisquare", stats.chisquare(f2, p2*500), 1e-11)
check("chisquare axis", stats.chisquare([[2, 3, 4], [5, 3, 1]], axis=1), 1e-12)
hg = stats.hypergeom(20, 7, 12)
x = np.arange(4)*2
prb = hg.cdf(x)
check("hypergeometric cdf", prb, 1e-14)
check("hypergeometric stats", hg.stats(moments="mvsk"), 1e-13)
check("hypergeometric pmf", hg.pmf(x), 1e-14)
check("hypergeometric sf", hg.sf(x), 1e-14)
for delta in (0, 1e-8, -1e-8):
    print(hg.ppf(prb + delta))

# Count actual distribution instances within the implemented subset of SciPy.
for cls, names in [(stats.rv_continuous, "cauchy chi2 expon f gamma levy norm t truncnorm uniform"),
                   (stats.rv_discrete, "binom hypergeom")]:
    found = [n for n in dir(stats) if isinstance(getattr(stats, n), cls)]
    shared = [n for n in found if n in names.split()]
    oracle_count = 110 if cls is stats.rv_continuous else 21
    assert len(found) == (len(names.split()) if scipy.__version__.endswith("sagebrush") else oracle_count)
    print(len(shared), shared)


class quantile_gen(stats.rv_continuous):
    def _ppf(self, q):
        return 3*q


q = quantile_gen(a=0, b=3)
check("quantile moments", q.stats(0, 1, "mvsk"), 1e-12, 1e-13)
check("quantile sample", q.rvs(0, 1, 3, random_state=13), 1e-14)


class partial_gen(stats.rv_continuous):
    def _pdf(self, x, a, b):
        return a*x**(a-1)

    def _stats(self, a, b, moments="mv"):
        return a/(a+1), None, None, None


partial = partial_gen(a=0, b=1, momtype=0)
print(partial.shapes, partial.numargs)
check("partial stats", partial.stats([1, 2], b=4), 1e-13)
check("shape order", partial.cdf(.5, b=1, a=2), 1e-13)


class coin_gen(stats.rv_discrete):
    def _pmf(self, k, p):
        return np.where(k == 0, 1-p, p)


coin = coin_gen(a=0, b=1, name="coin")
print(coin.shapes, coin.cdf([-.5, .2, 1], .3), coin.ppf([.2, .7, .9], .3))
check("pmf stats", coin.stats(.3, moments="mvsk"), 1e-12)
check("pmf entropy", coin.entropy(.3), 1e-13)
print(coin.rvs(.3, random_state=5, size=8))

fractional = stats.rv_discrete(values=([-.25, .5, 1.5], [.2, .3, .5]))
print(fractional.pmf([-.25, 0, .5, 1.5]), fractional.cdf([-.25, 0, .5, 1.5]))
print(fractional.rvs(size=5, random_state=1))
print(fractional(loc=2).support())
print(stats.truncnorm.support(-2, 2))
print(stats.uniform.fit([1, 2, 3]), stats.expon.fit([1, 2, 3]))
check("gamma sample", stats.gamma.rvs(2, random_state=2, size=4), 1e-14)
check("normal expectation", stats.norm().expect(lambda x: x*x), 1e-13)
check("normal entropy", stats.norm.entropy(), 1e-13)


def error(f):
    try:
        f()
    except Exception as exc:
        print(type(exc).__name__)
    else:
        print("accepted")


for values in [([1, 2], [.1, .1]), ([1, 1], [.5, .5]), ([1, 2], [-1, 2]), ([1, 2], [1.])]:
    error(lambda: stats.rv_discrete(values=values))
error(lambda: partial.cdf(.3, b=4))
error(lambda: partial.cdf(.3, 1, 2, a=4))
error(lambda: power_gen(shapes="bad-name"))
error(lambda: v.cdf(0, scale=1))
error(lambda: r.moment(-1))
error(lambda: stats.chisquare([2, 3], [1, 1]))
