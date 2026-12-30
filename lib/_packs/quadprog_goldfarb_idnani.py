"""Strictly convex quadratic programs with a full H over the kernel of engine/algo-quadprog-goldfarb-idnani, for
quadprog_quick.py.
"""

import numpy as np
import _algos

OPTIMAL, TOLERABLE, INFEASIBLE, INACCURATE, LIMIT = range(5)
_NUMBERS = ("objective", "added", "dropped", "violation", "stationarity", "gap", "gap_ratio", "sensitivity", "radius")
_ERRORS = {-10: "the input contains NaN or an infinity",
           -11: "a number that isn't 0 is outside 1e-100 to 1e100 in size, the sizes in the linear term and the right sides are more "
                "than 1e140 apart, or a result is outside the range of a double",
           -12: "the matrix isn't symmetric",
           -13: "the matrix isn't positive definite beyond rounding",
           -14: "more than 45000 unknowns"}


def _entries(M):
    """the entries of a matrix that aren't 0, by rows: how many each has, their columns, their values"""
    held = M != 0
    return np.count_nonzero(held, axis=1) if M.size else np.zeros(len(M), dtype=np.int64), np.nonzero(held)[1], M[held]


def _mostly_zero(entries, n):
    # (each constraint is looked at once a step, so rows of zeros, as bounds have, cost most of the time; for full ones
    # the kernel's dense products are faster)
    return 2 * entries[2].size < n * entries[0].size


def solve(G, a, C, b, meq=0, max_changes=None):
    """Minimise x'Gx/2 - a'x with C[i] @ x == b[i] for the first meq rows of C and C[i] @ x >= b[i] for the others.  C: a
    matrix, or for one with many zeros a tuple of how many entries each row has, their columns and their values.

    Gives a dict: status, x, u (Gx - a = C'u), active, dependent, w and the numbers of SPEC.md's `Solution`.  Read status
    before x.  max_changes: the most constraints to add or drop, by default 1000 + 20 (n + m)."""
    G, a, b = (np.ascontiguousarray(v, dtype=np.float64) for v in (G, a, b))
    n, m = a.size, b.size
    if type(C) is not tuple:
        C = np.ascontiguousarray(C, dtype=np.float64)
        if C.shape != (m, n):
            raise ValueError(f"C has the shape {C.shape}, not {(m, n)}")
        entries = _entries(C)
        C = entries if _mostly_zero(entries, n) else C
    if G.shape != (n, n) or a.ndim != 1 or b.ndim != 1 or not 0 <= meq <= m:
        raise ValueError(f"shapes {G.shape}, {a.shape}, {b.shape} and meq={meq} don't fit together")
    starts = rows = None
    if type(C) is tuple:
        counts, rows, values = C
        starts = np.zeros(m + 1, dtype=np.uint32)
        starts[1:] = np.cumsum(counts)
        rows, values = np.ascontiguousarray(rows, dtype=np.uint32), np.ascontiguousarray(values, dtype=np.float64)
    else:
        values = C.reshape(-1)
    got = _algos.call("quadprog", "goldfarb-idnani", (G, a, values, starts, rows, b),
                      (n, meq, -1 if max_changes is None else max_changes))
    if type(got) is int:
        raise ValueError(_ERRORS.get(got, "the kernel refused the problem"))
    x, u, active, dependent, w, numbers = got
    status, *numbers = numbers.tolist()
    return dict(zip(_NUMBERS, numbers), status=int(status), x=x, u=u, active=active, dependent=dependent, w=w)
