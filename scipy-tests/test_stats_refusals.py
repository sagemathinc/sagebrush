"""Distributions given text, fits whose data don't suit the fixed parameters, and sums between two bounds."""
import warnings

import numpy as np
from scipy import stats

warnings.simplefilter("ignore")


def show(name, f):
    try:
        print(name, "%.12g" % f())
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
