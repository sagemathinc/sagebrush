"""Integrals with a weight over a finite range, for scipy.integrate.quad(weight=...): the kernel of
engine/algo-transforms-oscillatory-weighted.

scipy/_quadpack.py checks the arguments and has the messages.  `finite` gives back what its own rules in Python do, and None
for the arguments the kernel doesn't take (a NaN or an infinity among them).
"""

from math import isfinite, isnan

import numpy as np
import _algos

_KINDS = {"cos": 0, "sin": 1, "cauchy": 2, "alg": 3, "alg-loga": 4, "alg-logb": 5, "alg-log": 6}
_PHASE = -13  # (own(3) in engine/algos-transforms/src/oscillatory_weighted.rs)


def load():
    """Fetch the kernel: an ImportError or RuntimeError if that fails."""
    _algos.room("transforms", "oscillatory-weighted", (), (0,) * 8 + (1,))


def _run(numbers, f, limit):
    """The kernel's results, or None if it doesn't take the numbers.

    A run is given the memory for all that `limit` allows before it starts.  Few come near a large one, so it is a smaller one
    at first (131,072, millions of values of f), and where that cuts the results short, the integral is made anew with eight
    times as many, up to the caller's."""
    y = np.empty(1)

    def value(x):
        y[0] = f(x.item())
        return y

    most = 1 << 17
    while True:
        got = _algos.call("transforms", "oscillatory-weighted", (), (*numbers, min(limit, most)), (value,))
        if type(got) is int:
            if got == _PHASE and isfinite(numbers[3]):
                raise ValueError("quad: the frequency wvar times the integration limits is too large: a float can't "
                                 "tell the periods of the weight apart")
            return None
        if limit <= most or got[0][3] != 1:
            return got
        most *= 8


def _padded(x, size, dtype=np.float64):
    r = np.zeros(size, dtype)
    r[:len(x)] = x
    return r


def finite(f, a, b, weight, u, v, epsabs, epsrel, limit, full):
    """f times a weight over [a, b]: _quadpack._qaw's results, the subintervals' levels and the moments of each
    level.  Only the first four numbers, and None for the others, unless `full`."""
    # (a NaN tolerance is none, as in C's fmax)
    epsabs, epsrel = (0.0 if isnan(e) else e for e in (epsabs, epsrel))
    got = _run((_KINDS[weight], a, b, u, v, epsabs, epsrel, bool(full)), f, limit)
    if got is None:
        return None
    value, abserr, neval, status = got[0].tolist()
    if not full:
        return (value, abserr, int(neval), int(status), *[None] * 6), None, None
    alist, blist, rlist, elist, iord, level, moments = got[1:]
    last = len(alist)
    if weight in ("cos", "sin") and last == 1:
        last = 0  # (SciPy's number when the first rule was enough)
    # (the caller's lists count from 1)
    n = limit + 1
    lists = [_padded(np.append(0, x), n) for x in (alist, blist, rlist, elist)]
    order, level = (_padded(np.append(0, np.add(x, k, dtype=np.int64)), n, np.int32) for x, k in ((iord, 1), (level, 0)))
    return (value, abserr, int(neval), int(status), last, *lists, order), level, moments
