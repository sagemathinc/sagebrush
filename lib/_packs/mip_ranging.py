"""The kernel of linprog's sixth output, `sensitivity` (engine/algo-mip-ranging): for each datum of a linear program the
interval on which the optimal basis stays optimal, the optimal value at both ends, and its slope."""

import numpy as np
import _algos

_BASIC, _LOWER, _UPPER, _FREE = 0, 1, 2, 3
_COST, _LO, _UP, _BOTH = 0, 1, 2, 3
_ERRORS = {-10: "the basis is too near to a singular one",
           -11: "the point found satisfies the constraints only up to rounding",
           -12: "the point found is optimal only up to rounding",
           -13: "the numbers are too large or too small"}


class NoAnswer(ValueError):
    """the basis can't be analysed, and why"""


def ranges(c, A, lower, upper, status, kinds, which):
    """For min c'x with (x, A x) between lower and upper, and the statuses of an optimal basis (columns, then rows), a row
    for each question (kind, variable): the ends, the optimal value at each, the slope; and where rounding may have decided."""
    m, n = A.shape
    at = A.T != 0
    starts = np.concatenate([[0], np.cumsum(np.count_nonzero(at, axis=1))]).astype(np.uint32)
    got = _algos.call("mip", "ranging",
                      (np.array(c, dtype=np.float64), starts, np.nonzero(at)[1].astype(np.uint32), A.T[at].astype(np.float64),
                       np.array(lower, dtype=np.float64), np.array(upper, dtype=np.float64), np.array(status, dtype=np.uint8),
                       np.array(kinds, dtype=np.uint8), np.array(which, dtype=np.uint32)),
                      (n, m, int(np.count_nonzero(np.asarray(status[:n]) == _BASIC))))
    if type(got) is int:
        raise NoAnswer(_ERRORS[got])
    return got[0], got[1] != 0


def _statuses(n, rows, me, final):
    """The statuses of x, A x and Aeq x from the last basis of _matlab_optim._simplex: numbers of its standard form's
    columns, first those of x (each counted from a bound, or two for one without), then the slacks of the inequalities with
    a finite right side (`rows`), then those of the bounds that are rows, then one for each equation it left out.  Or `final` is the one array of
    _packs/linprog_dual_simplex.py's `matlab`: the statuses themselves, without the rows whose right side is infinite."""
    if len(final) == 1:
        r = np.full(rows.size, _BASIC)
        count = int(np.count_nonzero(rows))
        r[rows] = final[0][n:n + count]
        return np.concatenate((final[0][:n], r, final[0][n + count:]))
    cols, side, bound_rows, basis = final
    nz, count = len(cols), int(np.count_nonzero(rows))
    basic = set(basis)
    x = [None] * n
    for k, (j, s) in enumerate(cols):
        if k in basic:
            x[j] = _BASIC
        elif x[j] is None:
            x[j] = _LOWER if side[j] > 0 else _UPPER if side[j] < 0 else _FREE
    for k, (j, s) in enumerate(bound_rows):
        if nz + count + k not in basic:
            x[j] = _UPPER if s > 0 else _LOWER
        elif x[j] == _FREE:
            # (at 0, between bounds far out: not a vertex)
            raise NoAnswer("the point found is not a vertex: variable %d is at none of its bounds" % (j + 1))
    left_out = nz + count + len(bound_rows)
    r = np.full(rows.size, _BASIC)
    r[rows] = [_BASIC if nz + i in basic else _UPPER for i in range(count)]
    return x + r.tolist() + [_BASIC if left_out + count + len(bound_rows) + i in basic else _LOWER for i in range(me)]


def sensitivity(c, Ai, bi, Ae, be, lo, hi, final):
    """The tables of MATLAB's SensitivityAnalysis, each as its five columns; `final` as in _statuses."""
    n, mi, me = c.size, bi.size, be.size
    status = _statuses(n, bi != np.inf, me, final)
    x, le, eq = np.arange(n), n + np.arange(mi), n + mi + np.arange(me)
    asked = [("ObjectiveCoefficient", _COST, x), ("LowerBound", _LO, x), ("UpperBound", _UP, x),
             ("InequalityLHS", _LO, le), ("InequalityRHS", _UP, le), ("EqualityRHS", _BOTH, eq)]
    got, unsure = ranges(c, np.vstack([Ai, Ae]), np.concatenate([lo, np.full(mi, -np.inf), be]), np.concatenate([hi, bi, be]),
                         status, np.concatenate([np.full(v.size, k) for _, k, v in asked]), np.concatenate([v for _, _, v in asked]))
    ends = np.cumsum([v.size for _, _, v in asked])
    return {name: got[e - v.size:e] for (name, _, v), e in zip(asked, ends)}, unsure
