"""Distributions given text, fits whose data don't suit the fixed parameters, and sums between two bounds."""
import warnings
from decimal import Decimal
from fractions import Fraction

import numpy as np
from scipy import stats

warnings.simplefilter("ignore")


def show(name, f):
    try:
        r = f()
        print(name, *["%.12g" % v for v in (r if isinstance(r, tuple) else (r,))])
    except Exception as e:
        # (SciPy's classes for these are its own: the public or built-in ones they are)
        kinds = [k.__name__ for k in type(e).__mro__ if k in (TypeError, ValueError, RuntimeError, stats.FitError)]
        print(name, type(e).__name__ if type(e).__name__.startswith("Fit") else "", kinds)


for dist, args in ((stats.expon, ()), (stats.norm, ()), (stats.gamma, (2,)), (stats.uniform, ())):
    for method in ("pdf", "logpdf", "cdf", "sf"):
        show(f"text {method}", lambda: getattr(dist, method)("1", *args))
        show(f"text array {method}", lambda: getattr(dist, method)(np.array(["1", "2"]), *args)[0])
show("text pmf", lambda: stats.binom.pmf("1", 2, .5))

show("expon data below floc", lambda: stats.expon.fit([-1], floc=0))
show("uniform data below floc", lambda: stats.uniform.fit([0, 2], floc=1))
show("uniform scale too small", lambda: stats.uniform.fit([0, 2], fscale=1))
show("gamma data below floc", lambda: stats.gamma.fit([-1, 1], floc=0))
show("gamma of equal data", lambda: stats.gamma.fit([1, 1]))
for f, message in ((lambda: stats.expon.fit([-1], floc=0), True), (lambda: stats.uniform.fit([0, 2], floc=1.), False)):
    try:
        f()
    except ValueError as e:
        print(str(e) if message else str(e)[:60])

b = stats.binom(2, .5)
for lb, ub in ((1, 2), (1, None), (None, 1), (0, 0), (5, 1)):
    show(f"expect {lb} {ub}", lambda: b.expect(lb=lb, ub=ub))
show("expect shifted", lambda: stats.binom(2, .5, loc=.5).expect(lb=1.5, ub=2.5))
show("expect long", lambda: stats.binom(200, .5).expect(lb=90, ub=110))
for loc, lb, ub in ((.4, None, 1.4), (.4, 1.4, None), (.1, 1.1, 2.1), (-.7, .3, 1.3), (.7, 2.7, 2.7), (2.7, 3.7, 4.7), (1000.1, 1001.1, 1002.1)):
    show(f"expect loc={loc} {lb} {ub}", lambda: stats.binom(3, .5, loc=loc).expect(lb=lb, ub=ub))

for x in ("1", np.array(["1"]), np.array(["1"], object)):
    kind = np.asarray(x).dtype.kind + str(np.ndim(x))
    for name, f in (("pdf", lambda: stats.norm.pdf(x)), ("loc", lambda: stats.norm.pdf(1, loc=x)),
                    ("interval", lambda: stats.uniform.interval(x)), ("interval loc", lambda: stats.uniform.interval(.5, x)),
                    ("support", lambda: stats.gamma.support(x)), ("support loc", lambda: stats.gamma.support(1, x)),
                    ("binom support", lambda: stats.binom.support(x, .5)), ("binom interval", lambda: stats.binom.interval(x, 3, .5)),
                    ("ppf", lambda: stats.norm.ppf(x)), ("moment", lambda: stats.gamma.moment(2, x)), ("pmf", lambda: stats.binom.pmf(x, 3, .5))):
        show(f"text {name} {kind}", f)

for x in (Fraction(1, 2), Decimal("0.5"), np.array(Fraction(1, 2), object)):
    show("exact support", lambda: stats.binom.support(10, x))
