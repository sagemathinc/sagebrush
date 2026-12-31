"""Best uniform (minimax) approximation of a function on an interval by a polynomial or a rational function, over the
kernels of engine/algo-minimax-remez (its SPEC.md has the method, and what is proved and what is not).

    from _packs.minimax_remez import minimax
    r = minimax(math.exp, 5)              # degree 5 on [-1, 1]
    r = minimax(math.sqrt, (4, 4), (0, 1))  # numerator and denominator of degree 4
    r(0.5), r.lower, r.upper              # its value; no r of this type has a smaller error than r.lower
"""

from math import isfinite
from operator import index

import numpy as np
import _algos

__all__ = ["minimax", "Minimax"]

_ERRORS = {-10: "the interval must be finite, with a < b, no end above 2**1000 in size and no width below 2**-900",
           -11: "the interval holds too few floats for this degree",
           -12: "the degree is above 2**29 - 1",
           -13: "tol must be in [1e-14, 0.5] and f_rel_err in [0, 0.5]",
           -14: "the break points must lie in the interval",
           -15: "the numbers left the range of floats",
           -16: "the function or the weight has no finite value somewhere"}
_STATUS = ("converged", "noise limit", "not converged", "failed")
_MESSAGE = ("The error is within tol of the best possible.",
            "The error is as close to the best possible as the accuracy of f (f_rel_err) allows.",
            "The error was not shown to be close to the best possible; the bounds hold for the approximation returned.",
            "No approximation of this type without a pole was found; the one returned has a lower degree.")


def _call(kernel, arrays, numbers, functions=()):
    got = _algos.call("minimax", kernel, arrays, numbers, functions)
    if type(got) is int:
        raise ValueError("minimax: " + _ERRORS[got])
    return got


def _reals(x, what):
    x = np.asarray(x)
    if x.size and x.dtype.kind not in "biuf":
        raise TypeError(f"minimax: {what} must be real numbers")
    return np.ascontiguousarray(x.astype(np.float64, copy=False))


class _Functions:
    """f and the weight as the kernel calls them, at one point each time"""

    def __init__(self, f, weight):
        self.f, self.weight, self.nfev = f, weight, 0

    def kernel(self):
        f, weight, two, one = self.f, self.weight, np.empty(2), np.empty(1)

        def value(X):
            self.nfev += 1
            x = X.item()
            y = f(x)
            hi, lo = y if type(y) is tuple else (y, 0.0)
            hi, lo = float(hi), float(lo)
            if not (isfinite(hi) and isfinite(lo)):
                raise ValueError(f"minimax: f({x!r}) is {y!r}; f must be finite on the whole interval")
            two[0], two[1] = hi, lo
            return two

        def weigh(X):
            x = X.item()
            w = float(weight(x))
            if not (w > 0 and isfinite(w)):
                raise ValueError(f"minimax: weight({x!r}) is {w!r}; the weight must be positive and finite on the whole interval")
            one[0] = w
            return one

        return value, weigh


class Minimax:
    """An approximation r, found by `minimax`.  r(x) is its value, for a number or an array.

    degree      (m, k), the degrees asked for
    interval    (a, b)
    error       the largest |weight (f - r)| found on the interval
    lower       proved: no approximation of this type has a smaller largest error (0: nothing proved)
    upper       `error` and a margin for rounding; numerical, not proved (see `prove_upper`)
    reference   the points between which the error alternates in sign, and
    errors      weight (f - r) there
    status      "converged", "noise limit", "not converged" or "failed", and in words
    message
    success     whether it is one of the first two
    pole_free   whether the denominator is proved to have no zero in the interval
    defect      r has the degrees (m - defect, k - defect), unless it "failed"
    coef        of a polynomial, its Chebyshev coefficients on the interval, rounded to floats; None for k > 0
    nit, nfev   the exchange steps, and the calls of f
    """

    def __init__(self, functions, degree, f_rel_err, interval, got):
        numbers, self.reference, self.errors, _, _, s, alpha, t, beta, cheb = got
        self.error, self.lower, self.upper, defect, status, proved, nit, self._scale = numbers.tolist()
        self.degree, self.interval = degree, interval
        self.defect, self.nit, self.nfev = int(defect), int(nit), functions.nfev
        self.status, self.message, self.success = _STATUS[int(status)], _MESSAGE[int(status)], status < 2
        self.pole_free = proved == 1
        self.coef = cheb.sum(axis=1) if len(cheb) else None
        self._parts = s, alpha, t, beta, cheb if len(cheb) else None
        self._functions, self._f_rel_err = functions, f_rel_err

    def __repr__(self):
        return (f"<minimax approximation of degree {self.degree[0] if self.degree[1] == 0 else self.degree} on "
                f"{list(self.interval)}: error {self.error:.6g}, {self.status}>")

    def __call__(self, x):
        shape = np.shape(x)  # (_reals makes a row of a number)
        y = _call("remez_eval", (_reals(x, "the points").reshape(-1), *self._parts), (*self.interval, self._scale))[0]
        return y.item() if shape == () else y.reshape(shape)

    def prove_upper(self, slope, target=None, *, cells=2**16):
        """A proved upper bound for the largest |weight (f - r)| on the interval.

        slope(l, r) must return a number that |d/dx (weight (f - r))| doesn't exceed on [l, r]: the proof rests on it, and on
        f_rel_err.  The interval is cut, worst part first, until the bound is at most `target` (1.1 times `upper` by default)
        or there are `cells` parts; the bound reached is returned, inf if nothing is proved."""
        one = np.empty(1)

        def steepest(X):
            one[0] = float(slope(*X[0].tolist()))
            return one

        target = 1.1 * self.upper if target is None else float(target)
        cells = index(cells)
        if cells < 1:
            raise ValueError("minimax: cells must be positive")
        numbers = (*self.interval, self._scale, self._f_rel_err, target, min(cells, 2**32 - 1), self._functions.weight is not None)
        return _call("remez_upper", self._parts, numbers, (*self._functions.kernel(), steepest))[0].item()


def minimax(f, degree, interval=(-1.0, 1.0), *, weight=None, breakpoints=(), tol=1e-10, f_rel_err=2.0**-52, max_iter=60):
    """The polynomial or rational function r whose largest error |weight(x) (f(x) - r(x))| on the interval is smallest.

    f(x) is called with a float and returns a real number, or for more digits a tuple of two floats whose sum is the value.
    degree: m for a polynomial of degree at most m, or (m, k) for p/q with p of degree at most m, q of degree at most k.
    weight(x): a positive function; 1 if None.  1/abs(f) gives the relative error.
    breakpoints: where f or the weight is not smooth.  A narrow peak elsewhere can be missed.
    tol: stop when the error is proved to be within this part of the best.
    f_rel_err: how accurate f is, relative to its value; 0 if f is by definition what it returns.
    max_iter: exchange steps for one start; 20 times as many in all.

    Returns a `Minimax`.  Look at its `success`: the exchange can fail, for rational functions not rarely."""
    if not callable(f) or not (weight is None or callable(weight)):
        raise TypeError("minimax: f and weight must be functions")
    m, k = map(index, degree) if isinstance(degree, (tuple, list, np.ndarray)) and np.ndim(degree) else (index(degree), 0)
    if m < 0 or k < 0:
        raise ValueError("minimax: a degree can't be negative")
    a, b = map(float, interval)
    cuts = _reals([] if breakpoints is None else breakpoints, "the break points").reshape(-1)
    max_iter = index(max_iter)
    if max_iter < 1:
        raise ValueError("minimax: max_iter must be positive")
    f_rel_err = float(f_rel_err)
    functions = _Functions(f, weight)
    # arrays, numbers and results: the rows of BEST in engine/algos-minimax/src/remez.rs
    got = _call("remez", (cuts,), (a, b, min(m, 2**32), min(k, 2**32), float(tol), f_rel_err, min(max_iter, 2**32 - 1),
                                   weight is not None), functions.kernel())
    return Minimax(functions, (m, k), f_rel_err, (a, b), got)
