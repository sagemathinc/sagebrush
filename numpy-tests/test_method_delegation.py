# NumPy's delegation to an operand's own method (fromnumeric's _wrapreduction and _wrapfunc): np.sum, prod, max/amax,
# min/amin, any, all, mean, std, var, argmax, argmin, cumsum, cumprod and round/around hand anything that isn't exactly
# an ndarray to its method of that name, if it has one: axis= and out= always, dtype= unless None (mean, std and var:
# always), ddof= for std and var, every other keyword only if it was given. A reduction's TypeError (a method that
# takes other keywords) is the call's; argmax, argmin, cumsum, cumprod and round fall back to the array's on one. Lists,
# numbers and NumPy scalars have no such method, or answer as the array would. Every printed line is one t() case.
from decimal import Decimal

import numpy as np


def t(label, f):
    try:
        print(label, repr(f()))
    except Exception as e:
        # (the type only: a method's own TypeError message is its implementation's)
        print(label, type(e).__name__)


class Probe:
    """answers every method with what it was given"""

    def __getattr__(self, name):
        if name.startswith("_"):
            raise AttributeError(name)
        return lambda *a, **kw: (name, a, sorted(kw.items(), key=str))


class Narrow:
    """an array-like whose methods take no arguments"""

    def __array__(self, dtype=None, copy=None):
        return np.array([3, 1, 2])

    def sum(self):
        return "Narrow.sum"

    def mean(self):
        return "Narrow.mean"

    def argmax(self):
        return "Narrow.argmax"

    def cumsum(self):
        return "Narrow.cumsum"

    def round(self):
        return "Narrow.round"


class Probe2(Narrow):
    """a cumsum that answers: NumPy's cumulative_sum doesn't ask it"""

    def cumsum(self, *a, **kw):
        return "Probe2.cumsum"


class Gone:
    """a property that raises AttributeError: no method"""

    def __array__(self, dtype=None, copy=None):
        return np.array([1.0, 2.0])

    @property
    def sum(self):
        raise AttributeError("sum")


# (each function: the keywords it hands the method)
t("sum", lambda: np.sum(Probe()))
t("sum-positional", lambda: np.sum(Probe(), 0, float, None, True, 1, True))
t("sum-keepdims-false", lambda: np.sum(Probe(), keepdims=False))
t("sum-dtype-none", lambda: np.sum(Probe(), dtype=None))
t("prod", lambda: np.prod(Probe(), dtype=int))
t("max", lambda: np.max(Probe(), initial=3))
t("amax", lambda: np.amax(Probe(), axis=0, keepdims=True))
t("min-where", lambda: np.min(Probe(), where=True))
t("amin", lambda: np.amin(Probe(), axis=1))
t("any", lambda: np.any(Probe(), keepdims=True, where=True))
t("all", lambda: np.all(Probe()))
t("mean", lambda: np.mean(Probe()))
t("mean-where", lambda: np.mean(Probe(), where=False, keepdims=False))
t("std", lambda: np.std(Probe(), ddof=1))
t("std-correction", lambda: np.std(Probe(), correction=1))
t("std-both", lambda: np.std(Probe(), ddof=1, correction=1))
t("var-correction-none", lambda: np.var(Probe(), correction=None))
t("std-ddof-and-correction-none", lambda: np.std(Probe(), ddof=1, correction=None))
t("var-mean", lambda: np.var(Probe(), mean=2))
t("var-where", lambda: np.var(Probe(), where=True))
t("argmax", lambda: np.argmax(Probe()))
t("argmin-keepdims", lambda: np.argmin(Probe(), keepdims=True))
t("cumsum", lambda: np.cumsum(Probe(), 0))
t("cumprod", lambda: np.cumprod(Probe(), dtype=int))
t("round", lambda: np.round(Probe(), 2))
t("around", lambda: np.around(Probe()))
# (a method taking other keywords: a reduction's TypeError is the call's; the others fall back to the array's)
t("narrow-sum", lambda: np.sum(Narrow()))
t("narrow-mean", lambda: np.mean(Narrow()))
t("narrow-argmax", lambda: np.argmax(Narrow()))
t("narrow-cumsum", lambda: np.cumsum(Narrow()))
t("narrow-round", lambda: np.round(Narrow()))
t("narrow-max", lambda: np.max(Narrow()))
t("decimal-max", lambda: np.max(Decimal(1)))
t("gone-sum", lambda: np.sum(Gone()))
t("cumulative_sum-asks-no-method", lambda: np.cumulative_sum(Probe2()))
# (no method: as before)
t("list-sum", lambda: np.sum([1, 2]))
t("list-mean", lambda: np.mean([[1.0, 2.0], [3.0, 5.0]], axis=0))
t("tuple-cumsum", lambda: np.cumsum((1, 2, 3)))
t("int-sum", lambda: np.sum(3))
t("float-round", lambda: np.round(2.675, 2))
t("list-argmax", lambda: np.argmax([1, 3, 2]))
# (NumPy scalars and 0-d arrays: the same answers)
t("generic-sum", lambda: np.sum(np.float64(1.5)))
t("generic-round", lambda: np.round(np.float64(1.25), 1))
t("generic-cumsum", lambda: np.cumsum(np.int64(3)))
t("generic-argmax", lambda: np.argmax(np.float32(2.5)))
t("generic-std", lambda: np.std(np.float64(2.0)))
t("zero-d-sum", lambda: np.sum(np.array(4.5)))
t("zero-d-mean", lambda: np.mean(np.array(4)))
# (plain arrays: unchanged)
t("array-sum", lambda: np.sum(np.array([1.0, np.nan, 2.0])))
t("array-sum-keepdims", lambda: np.sum(np.arange(6).reshape(2, 3), axis=1, keepdims=True))
t("array-max-initial", lambda: np.max(np.array([1, 5]), initial=7))
t("array-std", lambda: np.std(np.array([1.0, 2.0, 4.0]), ddof=1))
t("array-var-mean", lambda: np.var(np.array([1.0, 3.0]), mean=np.array(2.0)))
t("array-any-where", lambda: np.any(np.array([0, 1]), where=np.array([True, False])))
t("array-argmax-keepdims", lambda: np.argmax(np.array([[1, 3], [4, 2]]), axis=0, keepdims=True))
t("array-round", lambda: np.round(np.array([0.5, 1.5, 2.675]), 2))


# (NEP 18's __array_function__, which NumPy asks before any method: not implemented in Sagebrush, so such an operand
# is refused (NotImplementedError, the message below), never answered as its plain array would be. What is compared:
# NumPy's answer, or that refusal)
class W:
    def __init__(self, v):
        self.v = v

    def __array__(self, dtype=None, copy=None):
        return np.array(self.v)


class F(W):
    def __array_function__(self, func, types, args, kwargs):
        return 7


def answered_or_refused(f, expected):
    def run():
        try:
            r = f()
        except NotImplementedError as e:
            ok = str(e) == "__array_function__ (NEP 18) is not supported yet"
            return "NumPy's answer or the NEP 18 refusal" if ok else ("another refusal", str(e))
        return "NumPy's answer or the NEP 18 refusal" if r == expected else ("answered", r)
    return run


t("array-function-sum", answered_or_refused(lambda: np.sum(F([1])), 7))
t("array-function-cumsum", answered_or_refused(lambda: np.cumsum(F([1, 2])), 7))


# (a review's cases: delegation is the public functions' alone, never their uses inside NumPy's own functions; an
# operand without the method is converted as before)
class Extrema(W):
    """an array-like whose max, min and var answer otherwise"""

    def max(self, *a, **kw):
        return 100

    def min(self, *a, **kw):
        return -100

    def var(self, *a, **kw):
        return 81


t("review-ptp-uses-the-array", lambda: np.ptp(Extrema([1.0, np.nan, 2.0])))
t("review-std-without-std", lambda: np.std(Extrema([1.0, 3.0])))
t("review-nanstd-without-std", lambda: np.nanstd(Extrema([1.0, 3.0])))
t("review-argmax-list-keepdims", lambda: np.argmax([1, 3], keepdims=True))
t("review-argmin-tuple-keepdims", lambda: np.argmin((1, 3), keepdims=True))
t("review-argmax-range", lambda: np.argmax(range(4)))
t("review-argmin-int", lambda: np.argmin(5))
t("review-average", lambda: np.average(Extrema([1.0, 3.0])))
t("review-median", lambda: np.median(Extrema([1.0, 3.0, 2.0])))
t("review-cumulative_sum-2d-needs-axis", lambda: np.cumulative_sum(np.ones((2, 2))))
t("review-cumulative_prod-2d-needs-axis", lambda: np.cumulative_prod(np.ones((2, 2))))
t("review-cumulative_sum-axis-1", lambda: np.cumulative_sum(np.ones((2, 2)), axis=1))
t("review-cumulative_sum-0d", lambda: np.cumulative_sum(np.float64(2.0)))
t("review-cumulative_sum-nested-list", lambda: np.cumulative_sum([[1, 2]]))
