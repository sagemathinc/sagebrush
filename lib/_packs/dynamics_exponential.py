"""e^(tA) b for a sparse or full matrix A, over the kernel of engine/algo-dynamics-exponential.

`multiply` is behind scipy.sparse.linalg.expm_multiply, `apply` behind MATLAB's expmv (lib/_matlab_krylov.py).  engine/algo-dynamics-exponential/SPEC.md has the methods and what they promise.
"""

import numpy as np
import _algos

# up to this order the matrix exponential is an alternative, and what it takes minutes for is left to it
_FULL = 5000
# what the proven error of a result may be: beside its size, and up to that order also beside its smallest entry
_ACCURATE, _EACH = 1e-9, 1e-7


def _u32(a):
    return np.ascontiguousarray(a, dtype=np.uint32)


def _f64(a):
    return np.ascontiguousarray(a, dtype=np.float64)


# ---- e^(tA) b

def _rows(n, r, c, v):
    """compressed rows (values, starts, columns) of entries at (r, c)"""
    order = np.argsort(r, kind="stable")
    starts = np.zeros(n + 1, np.int64)
    starts[1:] = np.cumsum(np.bincount(r, minlength=n))
    return _f64(v[order]), _u32(starts), _u32(c[order])


def _entries(A):
    """the rows, columns and values of a sparse or dense matrix"""
    if hasattr(A, "tocoo"):
        A = A.tocoo()
        return np.asarray(A.row, np.int64), np.asarray(A.col, np.int64), np.asarray(A.data)
    r, c = np.nonzero(A)
    return r, c, A[r, c]


def _action(n, r, c, v, B, times, most, each):
    """e^(tA) B (times x n x k), or None: see `multiply`"""
    if np.iscomplexobj(v) or np.iscomplexobj(B):
        # [[re, -im], [im, re]] acts on (re, im) as the complex matrix does
        v, B = v.astype(np.complex128), B.astype(np.complex128)
        r, c, v = (np.concatenate(x) for x in ((r, r + n, r, r + n), (c, c + n, c + n, c), (v.real, v.real, -v.imag, v.imag)))
        kept = v != 0
        out = _action(2 * n, r[kept], c[kept], v[kept], np.concatenate((B.real, B.imag)), times, most, each)
        return None if out is None else out[:, :n] + 1j * out[:, n:]
    v = np.asarray(v, dtype=np.float64)
    if not (np.isfinite(v).all() and np.isfinite(B).all() and np.isfinite(times).all()):
        return None
    out = np.empty((len(times), n, B.shape[1]))
    A, b = _rows(n, r, c, v), _f64(B.T)
    # each result starts from the one before it, so the times go away from 0, on either side
    for side in (np.unique(times[times >= 0]), np.unique(times[times < 0])[::-1]):
        if not side.size:
            continue
        def act(A, b):
            got = _algos.call("dynamics", "exponential-action", (*A, b, _f64(side)), (n, len(b), 30, most))
            return (None, None) if type(got) is int else got[:2]

        x, off = act(A, b)
        if x is None:
            return None
        if not np.isfinite(x).all():
            # (an infinity made here can have the wrong sign, or stand where the result is finite)
            if n > _FULL:
                raise OverflowError("the matrix exponential's product with the vector is too large for a float")
            return None
        most_of = np.abs(x).max(axis=2, keepdims=True)
        most_of[most_of == 0] = 1
        size = most_of[:, :, 0] * np.sqrt(((x / most_of) ** 2).sum(axis=2))
        if not (off <= _ACCURATE * size).all():
            return None
        if each and not (off <= _EACH * np.abs(x).min(axis=2)).all():
            # Is an entry small because everything that reaches it is, or because large terms cancel?  With M the matrix of
            # the moduli beside the diagonal, y = e^(tM) |b| is the sum of the terms' moduli, and a change of A and b in
            # the last bit changes the entry by about 1e-16 y: an error near that is accepted, a larger one isn't
            moduli = np.where(r == c, v, np.copysign(v, side[-1]))
            y, wrong = act(_rows(n, r, c, moduli), np.abs(b))
            if y is None or not np.isfinite(y).all() or not (off[:, :, None] <= np.maximum(_EACH * np.abs(x), 2e-13 * (y - wrong[:, :, None]))).all():
                return None
        for i in np.nonzero(times >= 0 if side[0] >= 0 else times < 0)[0].tolist():
            out[i] = x[np.nonzero(side == times[i])[0][0]].T
    return out


def apply(n, r, c, v, B, times):
    """e^(tA) B at each of the times, an array (times x n x k), of a matrix with the entries v at (r, c); B has two
    dimensions.

    None: for the matrix exponential itself, if there is room for it.  That is where it takes less time, where a number
    isn't finite, and where the error can't be shown to be below 1e-9 of the result's norm, and up to the order 5000
    below 1e-7 of each entry or near what the last bits of A and b do to it: a Krylov space loses small entries beside
    large ones, the matrix exponential doesn't.  The kernel bounds the error by the largest growth that A allows, which for a
    matrix far from normal may be much more than
    what happens.

    OverflowError: above that order, a result isn't finite."""
    times = np.asarray(times, dtype=np.float64)
    if not (B.size and times.size):
        return None
    most = 0
    if n <= _FULL and v.size:
        # (measured, in seconds: the matrix exponential takes 5e-9 n^3 at least; here a product 1.2e-4 + 1e-7 n + 1e-8 an entry
        # and the bound of the growth 2.5e-7 an entry.  The products are 24 for each time, and 1/4 of the norm of tA
        # for a symmetric matrix up to 9/2 of it for a skew one)
        with np.errstate(over="ignore", invalid="ignore"):
            norm = float(np.bincount(c, np.abs(v), n).max()) * float(np.abs(times).max())
        if not norm < 1e9:
            return None
        products = B.shape[1] * (24 * times.size + 1.5 * norm)
        if products * (1.2e-4 + 1e-7 * n + 1e-8 * v.size) + 2.5e-7 * v.size > 1e-8 * n ** 3 * times.size:
            return None
        most = int(4 * products)
    return _action(n, r, c, v, B, times, most, n <= _FULL)


def multiply(A, B, times):
    """`apply` for a sparse or full matrix"""
    return apply(A.shape[0], *_entries(A), B, times)
