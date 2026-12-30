"""Linear least squares with equalities, inequalities and bounds, over the kernel of engine/algo-linmod-constrained-ls: `fit`, which
MATLAB's lsqlin calls where it has more than bounds (_packs/bounded_nnls_bvls.py; bounds alone are that pack's)."""

from collections import namedtuple

import numpy as np
import _algos

OPTIMAL, INFEASIBLE, LIMIT, UNSURE, RANGE = range(5)

# status: one of the five above (UNSURE: x is the best point found, but it wasn't shown to be the minimum; RANGE: the numbers leave the
# doubles' range).  x and the multipliers are empty where there is no point.  A'(Ax - b) = E'm + G'v + lower - upper; held: which rows
# of G and which lower and upper bounds hold with equality.  Infeasible: the multipliers are those of the proof.
Fit = namedtuple("Fit", "status cost changes unique worst x residuals m v lower upper held")


def _array(a):
    return None if a is None else np.ascontiguousarray(a, dtype=np.float64)


def fit(A, b, E=None, f=None, G=None, h=None, lb=None, ub=None, limit=None):
    """Minimize |A x - b|^2 / 2 subject to E x = f, G x >= h and lb <= x <= ub: a Fit.  Matrices are 2-D; None: no such
    constraint.  Everything must be finite but h and lb (-inf: none) and ub (inf: none).  limit: the most changes of the active set."""
    n, p = A.shape
    # (an array without numbers is no array to the kernel)
    given = [_array(a) if a is not None and np.size(a) else None for a in (A, b, E, f, G, h, lb, ub)]
    got = _algos.call("linmod", "constrained_ls", given, (p, -1 if limit is None else min(limit, 2 ** 31 - 1)))
    if got == -11:
        empty = np.zeros(0)
        return Fit(RANGE, np.nan, 0, False, np.inf, *[empty] * 6, np.zeros((0 if h is None else len(h)) + 2 * p, bool))
    if type(got) is int:
        raise ValueError("the numbers must be finite" if got == -10 else "internal error of the kernel for constrained least squares")
    (status, cost, changes, unique, worst), x, residuals, y, held = got
    e, g = 0 if f is None else len(f), 0 if h is None else len(h)
    m, v, lower, upper = np.split(y, [e, e + g, e + g + p]) if y.size else [y] * 4
    # (+ 0.0: a bound of 0 is met as 0.0, not as -0.0)
    return Fit(int(status), cost, int(changes), unique != 0, worst, x + 0.0, residuals, m, v, lower, upper, held.astype(bool))
