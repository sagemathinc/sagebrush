"""scipy.sparse.linalg.spsolve for larger real systems, over the kernel of engine/algo-linprog-basis-lu.

It takes singletons first, then the pivots that fill in least, and refines and tests each solution, where
SuperLU orders the columns beforehand and tests nothing.  So the last digits can differ from SciPy's."""

import numpy as np
import _algos

_TOO_LARGE = -11


def solve(starts, rows, values, b, trans, any_pivot=False):
    """The solution of A x = b, or of A' x = b if `trans`, for A by columns and b of shape (n,) or (n, k).

    None where the kernel gives none: a pivot that is 0 or can be all rounding, a number that isn't finite, a residual that
    stays too large, or no memory.  Its caller decides then.  any_pivot: only an exact 0 is no pivot, for a matrix that is known not
    to be singular."""
    n, nnz = len(starts) - 1, len(values)
    rhs = np.ascontiguousarray(b.T, dtype=np.float64)
    if not (np.isfinite(values).all() and np.isfinite(rhs).all()):
        return None
    arrays = (np.ascontiguousarray(starts, dtype=np.uint32), np.ascontiguousarray(rows, dtype=np.uint32),
              np.ascontiguousarray(values, dtype=np.float64), rhs.reshape(-1))
    # How much the factors fill in is known only afterwards, but memory is asked for before: a guess, and twice as much
    # each time that wasn't enough.  All places of the matrix are always enough.
    least = min(n * n, 4 * nnz)
    entries = min(n * n, max(least, min(32 * nnz, 4_000_000)))
    refused = False
    while True:
        try:
            got = _algos.call("linprog", "basis-lu", arrays, (n, 1 if b.ndim == 1 else b.shape[1], bool(trans), entries, bool(any_pivot)))
        except MemoryError:
            # (only the first guess may have been too much)
            if refused or entries == least:
                return None
            refused, entries = True, least
            continue
        if type(got) is not int:
            return got[0].reshape(-1) if b.ndim == 1 else got[0].T
        if got != _TOO_LARGE or entries == n * n:
            return None
        entries = min(n * n, 2 * entries)
