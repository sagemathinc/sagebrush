"""Regenerate the small LAPACK witness rows printed to stdout."""

import json
import sys

import numpy as np
import scipy
from scipy.linalg import lapack


def row(name, kind, a, b):
    aa = np.array(a, dtype=np.float64)
    bb = np.array(b, dtype=np.float64)
    if kind == "lu":
        factor, pivots, info = lapack.dgetrf(aa)
    else:
        factor, info = lapack.dpotrf(aa, lower=0, clean=0)
        pivots = np.array([], dtype=int)

    solution, rcond = None, None
    if info == 0 and aa.shape[0] == aa.shape[1]:
        anorm = np.linalg.norm(aa, 1)
        if kind == "lu":
            solution, solve_info = lapack.dgetrs(factor, pivots, bb)
            rcond, cond_info = lapack.dgecon(factor, anorm)
        else:
            solution, solve_info = lapack.dpotrs(factor, bb, lower=0)
            rcond, cond_info = lapack.dpocon(factor, anorm, uplo="U")
            factor = np.triu(factor)
        assert solve_info == cond_info == 0
        solution = [[v if np.isfinite(v) else str(v) for v in values] for values in solution.tolist()]
    elif kind == "lu" and info and aa.shape[0] == aa.shape[1]:
        rcond, cond_info = lapack.dgecon(factor, np.linalg.norm(aa, 1))
        assert cond_info == 0

    return {
        "name": name, "kind": kind, "a": a, "b": b, "info": int(info),
        "pivots": pivots.tolist(), "factor": factor.tolist() if kind == "lu" or not info else None,
        "solution": solution, "rcond": rcond,
    }


def main():
    versions = (sys.version.split()[0], np.__version__, scipy.__version__)
    assert versions == ("3.14.10", "2.5.1", "1.18.1"), versions
    rhs = [[1, -2], [2, 0], [4, 3]]
    s = 1e300
    rows = [
        row("pivot-chain", "lu", [[0, 1, 2], [1, 1, 1], [4, 1, 3]], rhs),
        row("spd", "chol", [[4, 2, 2], [2, 5, 1], [2, 1, 5]], rhs),
        row("singular-lu", "lu", [[1, 0], [2, 0]], [[1], [0]]),
        row("singular-chol", "chol", [[1, 1], [1, 1]], [[1], [0]]),
        row("tall-lu", "lu", [[1, 4], [2, 0], [4, 1]], [[], [], []]),
        row("scalar-rcond", "lu", [[3]], [[-2]]),
        row("inexact-rcond", "lu", [[3, -2, 2], [0, 0, -5], [-1, -2, -4]], rhs),
        row("overflow-lu", "lu", [[s, s], [s / 2, s * (0.5 + 2**-38)]], [[s, -s], [0, 2 * s]]),
    ]
    print('{"reference": "CPython %s, NumPy %s, SciPy %s",\n "rows": [' % versions)
    print(",\n".join("  " + json.dumps(item, allow_nan=False) for item in rows))
    print(" ]}")


if __name__ == "__main__":
    sys.tracebacklimit = 0
    try:
        main()
    except Exception as error:
        print(type(error).__name__, str(error), file=sys.stderr)
        sys.exit(1)
