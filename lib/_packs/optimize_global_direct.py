"""scipy.optimize.direct for Sagebrush, over the kernel of engine/algo-optimize-global-direct.

The arguments, their checks and messages and the result are those of SciPy 1.18.1's scipy/optimize/_direct_py.py
(BSD 3-Clause, see NOTICE.md), and so are the rules for when to stop, as its compiled part shows them when it is run.
The search is the algorithm as Jones, Perttunen and Stuckman (1993) and Gablonsky and Kelley (2001) published it, with the
evaluation counts of the first paper; SciPy's chooses other rectangles, so x, fun, nfev and nit are not its numbers.
"""

import numpy as np
import _algos

from scipy.optimize import Bounds, OptimizeResult, old_bound_to_new

_MESSAGES = {
    1: "Number of function evaluations done is larger than maxfun={}",
    2: "Number of iterations is larger than maxiter={}",
    3: "The best function value found is within a relative error={} of the (known) global optimum f_min",
    4: "The volume of the hyperrectangle containing the lowest function value found is below vol_tol={}",
    5: "The side length measure of the hyperrectangle containing the lowest function value found is below len_tol={}",
    -6: "Maximum number of levels has been reached.",
    -9: "Out of memory",
}

# What the first call of the kernel may take, in bytes; a longer search goes on in calls with more.
_FIRST = 1 << 26


def _real(value):
    """a number for the kernel, with the TypeError of SciPy's compiled part (float() would take text)"""
    if not hasattr(type(value), "__float__") and not hasattr(type(value), "__index__"):
        raise TypeError(f"must be real number, not {type(value).__name__}")
    return float(value)


def solve(func, bounds, args, eps, maxfun, maxiter, locally_biased, f_min, f_min_rtol, vol_tol, len_tol, callback):
    if not isinstance(bounds, Bounds):
        if not isinstance(bounds, (list, tuple)):
            raise ValueError("bounds must be a sequence or instance of Bounds class")
        bounds = Bounds(*old_bound_to_new(bounds))
    lb = np.ascontiguousarray(bounds.lb, dtype=np.float64)
    ub = np.ascontiguousarray(bounds.ub, dtype=np.float64)
    if not np.all(lb < ub):
        raise ValueError("Bounds are not consistent min < max")
    if np.any(np.isinf(lb)) or np.any(np.isinf(ub)):
        raise ValueError("Bounds must not be inf.")
    if vol_tol < 0 or vol_tol > 1:
        raise ValueError("vol_tol must be between 0 and 1.")
    if len_tol < 0 or len_tol > 1:
        raise ValueError("len_tol must be between 0 and 1.")
    if f_min_rtol < 0 or f_min_rtol > 1:
        raise ValueError("f_min_rtol must be between 0 and 1.")
    n = lb.shape[0]
    if maxfun is None:
        maxfun = 1000 * n
    if not isinstance(maxfun, int):
        raise ValueError("maxfun must be of type int.")
    if maxfun < 0:
        raise ValueError("maxfun must be > 0.")
    if not isinstance(maxiter, int):
        raise ValueError("maxiter must be of type int.")
    if maxiter < 0:
        raise ValueError("maxiter must be > 0.")
    if not isinstance(locally_biased, bool):
        raise ValueError("locally_biased must be True or False.")
    # (SciPy's compiled part takes the size of eps, and a NaN for 0)
    eps = abs(_real(eps))
    settings = (0.0 if eps != eps else eps, locally_biased, min(maxfun, 2**53), min(maxiter, 2**53), _real(f_min),
                _real(f_min_rtol), _real(vol_tol), _real(len_tol))
    if n == 0:  # (a Bounds that was emptied after it was made)
        raise ValueError("DIRECT requires at least one dimension, got 0")
    args = () if args is None else args
    out = np.empty(1)

    def value(X):
        y = func(X.reshape(n), *args)
        out[0] = y if type(y) is float else _real(np.asarray(y).item())
        return out

    def iteration(X):
        # (a list, as SciPy's)
        callback(X.reshape(n).tolist())
        return out

    # The memory is set aside for a number of evaluations, `room`.  maxfun may be far more than a search makes, and
    # an iteration may pass it, so the first call has room for the usual search; one that needs more is made again with
    # more, and is given the values it has had: func is not called twice for a point.
    room = min((2 * maxfun if maxfun else 2**53) + 4 * n + 100, max(_FIRST // (36 * n + 200), 2 * n + 1))
    known = None
    while True:
        got = _algos.call("optimize", "global-direct", (lb, ub, known), (*settings, room, callback is not None),
                          (value, iteration))
        x, numbers, known = got
        fun, nfev, nit, status = numbers.tolist()
        if status:
            break
        for more in (4, 2, 1.25):
            try:
                _algos.room("optimize", "global-direct", (n, n, len(known)), (*settings, int(room * more) + 1, True))
            except MemoryError:
                continue
            room = int(room * more) + 1
            break
        else:
            # (what was found is worth more than an exception)
            status = -9
            break
    status = int(status)
    value_of = {1: maxfun, 2: maxiter, 3: f_min_rtol, 4: vol_tol, 5: len_tol}
    return OptimizeResult(x=x, fun=fun, status=status, success=status > 2,
                          message=_MESSAGES[status].format(value_of.get(status)), nfev=int(nfev), nit=int(nit))
