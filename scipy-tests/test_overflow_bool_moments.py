"""Binomials past the doubles, Legendre polynomials outside [-1, 1], Booleans beside a Python int, and the moments of gamma and
truncnorm."""
import warnings
import numpy as np
import scipy.special as sp
from scipy import stats

warnings.simplefilter("ignore")


def show(name, r, digits=None):
    r = [r] if not isinstance(r, tuple) else r
    print(name, *[(str(np.asarray(x).dtype), np.asarray(x).tolist() if digits is None else
                   ["%.*g" % (digits, v) for v in np.ravel(x)]) for x in r])


for n, k in ((2000, 1000), (1100, 550), (-2075.5, 255), (-2075.5, 256), (2000.5, 1000), (10, 5)):
    show("binom %s %s" % (n, k), sp.binom(n, k))
show("comb", sp.comb([10, 2000], [5, 1000]))
show("comb repetition", sp.comb(3000, 1500, repetition=True))
for v in (0, 1, 2, 3, 7, -1, -3):
    show("lpmv %d" % v, sp.lpmv(0, v, np.array([-3., -1.5, -1., .5, 1., 2., 50.])), 13)
show("lpmv far", (sp.lpmv(0, np.array([0, 1, 2]), -np.inf), sp.lpmv(0, np.array([0, 1, 3]), np.array([[-1e200], [1e200]]))))
show("lpmv order 1", sp.lpmv(1, 3, np.array([-2., .5, 2.])), 13)
show("lpmv infinite degree", (sp.lpmv(np.array([[0], [1], [-2], [.5]]), np.inf, np.array([-np.inf, -1.5, -1., -.5, .5, 1., 1.5, np.inf])),
                              sp.lpmv(0, -np.inf, np.array([-2., -1., 2.]))))
flags = np.array([True, False, True])
for name in ("beta", "betaln", "binom", "poch", "gammainc", "gammaincc", "gammaincinv", "gammainccinv", "jv", "yv", "iv", "kv",
             "xlogy", "xlog1py", "rel_entr", "kl_div"):
    f = getattr(sp, name)
    show(name, (f(flags, 2), f(3, flags), f(3, True), f(np.True_, 2), f(flags, np.int8(2)), f(flags, 2.), f(flags, flags)), 6)
for case in (([35, 49], 1), ([16, 18, 16], 2), ([2, 2], 1), ([35, 49], 0), ([[1, 2], [3, 4]], 1)):
    show("chisquare %s %s" % case, tuple(stats.chisquare(case[0], ddof=case[1])), 13)
for a in (1e-5, .01, 1., 2.5, 30.):
    show("gamma %s" % a, tuple(stats.gamma.moment(n, a) for n in range(1, 9)), 12)
    show("gamma scaled %s" % a, tuple(stats.gamma.moment(n, a, loc=1, scale=2) for n in range(1, 9)), 12)
for a, b in ((-.5, 6), (10, 11), (-1, 1), (0, np.inf), (-np.inf, 1), (-2, 3), (5, np.inf), (.5, 1.5)):
    show("truncnorm %s %s" % (a, b), stats.truncnorm.stats(a, b, moments="mvsk"), 6)
    show("truncnorm moments", tuple(stats.truncnorm.moment(n, a, b) for n in (1, 3, 4, 5, 7)), 10)
for n, a, b in ((200, 0, np.inf), (7, -1, 1), (150, 5, np.inf), (300, 0, np.inf), (400, 0, np.inf), (0, 1, 2)):
    show("truncnorm moment %s %s %s" % (n, a, b), (stats.truncnorm.moment(n, a, b), stats.truncnorm.moment(n, a, b, scale=.5)), 10)
show("truncnorm shifted", tuple(stats.truncnorm.moment(n, -1, 2.5, loc=l, scale=2) for n in (1, 2, 3, 4, 5) for l in (3, -3)), 10)
show("truncnorm moment arrays", stats.truncnorm.moment(3, [-1, 0, 2], [1, 2, 1], loc=[0, 1, 2]), 10)
show("truncnorm arrays", stats.truncnorm.stats([-1, 0], [1, 2], moments="mvsk"), 6)
x = np.array([1., 0, 1, 1, 0, 0, 1, 0, 1, 1])
show("skew", (stats.skew(x), stats.kurtosis(x), *stats.skewtest(x)), 12)
