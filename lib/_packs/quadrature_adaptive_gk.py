"""scipy.integrate.quad's adaptive loop (QUADPACK's QAGS, QAGI and QAGP) over the kernel of engine/algo-quadrature-adaptive-gk.

lib/scipy/integrate.py runs the loop itself, and comes here with the values of f it has where rounding errors have spoiled its
sums, and with long runs: a call of the kernel costs more than a short run.  The results are SciPy 1.18.1's to the last bit,
except where QUADPACK's running sums lose their digits, and in the other cases that
engine/algo-quadrature-adaptive-gk/SPEC.md lists.
"""

import numpy as np
import _algos

# dqk21's values, kept as the centre's, the 10 below and the 10 above, in the order of its calls: Gauss's nodes first
_ORDER = [0] + [k for j in (1, 3, 5, 7, 9, 0, 2, 4, 6, 8) for k in (1 + j, 11 + j)]


def run(f, a, b, epsabs, epsrel, limit, pts, seen, lists, extra):
    """the integral of f from a to b, a < b, either infinite or not; pts: None, or a, the places to cut at first, and b.

    seen: what scipy.integrate's _qk21 and _qk15i kept of the rules so far; f isn't called there again.
    Returns what scipy.integrate's _qags returns: value, error, neval, ier, last and, if `lists`, QUADPACK's lists of
    limit + 1 numbers counted from 1 (else None), with those for points in `extra`.  Or None if the kernel can't be had or
    doesn't take the numbers (a NaN); f wasn't called then.
    """
    called = False

    def values(X):
        nonlocal called
        called = True
        return np.array([f(x) for x in X[0].tolist()])

    known, ends = [], []
    for first, last, *ys in seen:
        ends += (first, last)
        if len(ys) == 1:
            known += ys[0]
        else:
            known.append(ys[0])
            known += ys[1]
            known += ys[2]
    known = np.array(known, dtype=np.float64)
    if seen and len(ys) == 3:
        known = known.reshape(-1, 21)[:, _ORDER].copy()
    # arrays and numbers: those of QUAD in engine/algos-quadrature/src/adaptive_gk.rs
    try:
        r = _algos.call("quadrature", "adaptive-gk", (None if pts is None else np.array(pts[1:-1], dtype=np.float64), known, np.array(ends)),
                        (a, b, epsabs, epsrel, limit, bool(lists)), (values,))
    except (ImportError, MemoryError, RuntimeError):
        # (not loaded, or no room for `limit` subintervals; an exception of f's own is raised as it is)
        if called:
            raise
        return None
    if type(r) is int:
        return None
    value, abserr, neval, ier, last = r[0].tolist()
    last = int(last)

    def whole(given, more=0):
        return [0] + (given + more).tolist() + [0] * (limit - last)

    made = (None,) * 5
    if lists:
        made = [whole(x) for x in r[1:5]] + [whole(r[5], 1)]
        if pts is not None:
            extra.update(pts=pts, ndin=r[7].tolist() + [0], level=whole(r[6]))
    return value, abserr, int(neval), int(ier), last, *made
