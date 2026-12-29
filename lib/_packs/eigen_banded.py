"""scipy.linalg's banded systems and some of a tridiagonal matrix's eigenvalues, over the kernels of engine/algo-eigen-banded.

The arguments are checked in scipy.linalg, and a band array has a row for each diagonal, as there.  A complex matrix goes to
the real kernels as one of twice the order, each number x + iy the block [x -y; y x]; the Cholesky factor of that matrix is
the factor's in the same form.
"""

import numpy as np
import _algos
from numpy.linalg import LinAlgError

_NOT_FINITE, _SINGULAR, _OVERFLOW, _PIVOT = -10, -11, -12, -13  # (engine/algos-eigen/src/banded.rs, `code`)


class Unsuitable(ArithmeticError):
    """a NaN, an infinity or a result too large for a double: numbers the kernels give no answer for"""


def _call(name, arrays, numbers):
    """the kernel's results; LinAlgError for a singular matrix, and for one not definite its first bad pivot's number as
    the error's one argument, an int"""
    got = _algos.call("eigen", name, arrays, numbers)
    if type(got) is not int:
        return got
    if got <= _PIVOT:
        raise LinAlgError(_PIVOT - got + 1)
    if got in (_NOT_FINITE, _OVERFLOW):
        raise Unsuitable("NaN, infinity or overflow")
    raise LinAlgError("singular matrix")


def _doubles(a):
    return np.ascontiguousarray(a, dtype=np.float64)


def _pairs(ab, above, hermitian=False):
    """the band array of the real matrix of twice the order, `above` rows of ab above the main diagonal: ab has a row more
    below than its last, and two for each other.  hermitian: ab is one triangle, whose diagonal is real."""
    rows, n = ab.shape
    a = np.zeros((2 * rows + 1, 2 * n))
    a[1::2, 0::2] = a[1::2, 1::2] = ab.real
    im = ab.imag
    if hermitian:
        im = im.copy()
        im[above] = 0
    a[2::2, 0::2] = im
    a[:-1:2, 1::2] = -im
    return a


def _rows(b, pairs):
    """b's columns as rows of doubles.  pairs: complex numbers as they are stored, two doubles each; else a complex b
    has first the rows of its real parts, then those of the imaginary ones."""
    t = b.reshape(len(b), -1).T
    if pairs:
        x = np.empty((t.shape[0], 2 * t.shape[1]))
        x[:, 0::2], x[:, 1::2] = t.real, t.imag
        return x
    return np.concatenate([t.real, t.imag]) if b.dtype.kind == "c" else _doubles(t)


def _columns(x, b, pairs):
    """the solution in b's shape"""
    if pairs:
        x = x[:, 0::2] + 1j * x[:, 1::2]
    elif b.dtype.kind == "c":
        k = len(x) // 2
        x = x[:k] + 1j * x[k:]
    return x.T.reshape(b.shape) if b.ndim > 1 else x.reshape(b.shape)


def solve(ab, b, l, u):
    """a x = b for scipy.linalg.solve_banded; n and b's size are not 0"""
    pairs = ab.dtype.kind == "c"
    if pairs:
        ab, l, u = _pairs(ab, u), 2 * l + 1, 2 * u + 1
    x = _rows(b, pairs)
    x, = _call("banded_solve", (_doubles(ab), _doubles(x)), (ab.shape[1], l, u, len(x)))
    return _columns(x, b, pairs)


def _triangle(ab, lower):
    """a triangle of a complex Hermitian matrix as that of the real matrix"""
    w = len(ab) - 1
    return _pairs(ab, 0 if lower else w, True)[1:] if lower else _pairs(ab, w, True)[:-1]


def solve_definite(ab, b, lower):
    """a x = b for scipy.linalg.solveh_banded"""
    pairs = ab.dtype.kind == "c"
    a = _triangle(ab, lower) if pairs else ab
    x = _rows(b, pairs)
    try:
        x, = _call("banded_solve_definite", (_doubles(a), _doubles(x)), (a.shape[1], len(a) - 1, bool(lower), len(x)))
    except LinAlgError as e:
        raise _minor(e, pairs) from None
    return _columns(x, b, pairs)


def _minor(e, pairs):
    """the number of the leading minor, for the real matrix one of a pair"""
    k = e.args[0]
    return LinAlgError((k + 1) // 2 if pairs and type(k) is int else k)


def cholesky(ab, lower):
    """scipy.linalg.cholesky_banded: the factor in ab's places, the unused ones as they were"""
    n = ab.shape[1]
    if ab.dtype.kind != "c":
        return _call("banded_cholesky", (_doubles(ab),), (n, len(ab) - 1, bool(lower)))[0]
    a = _triangle(ab, lower)
    try:
        a, = _call("banded_cholesky", (_doubles(a),), (2 * n, len(a) - 1, bool(lower)))
    except LinAlgError as e:
        raise _minor(e, True) from None
    # (the pairs' first columns: x, and y a row below it; an upper triangle has -y in the second, a row above)
    c = np.array(ab, dtype=np.complex128)
    if lower:
        real, imag = a[0::2, 0::2], a[1::2, 0::2]
    else:
        real, imag = a[1::2, 1::2], -a[0::2, 1::2]
    for d in range(min(len(ab), n)):
        r, used = (d, slice(0, n - d)) if lower else (len(ab) - 1 - d, slice(d, n))
        c.real[r, used] = real[r, used]
        c.imag[r, used] = imag[r, used] if d else 0
    return c


def cho_solve(cb, b, lower):
    """scipy.linalg.cho_solve_banded.  A factor given is trusted, as LAPACK's pbtrs does: a zero on its diagonal gives
    infinities, and NaN stay NaN."""
    try:
        return _cho_solve(cb, b, lower)
    except (Unsuitable, LinAlgError):
        pass
    w, n = len(cb) - 1, cb.shape[1]
    x = np.array(b, dtype=np.result_type(cb, b, np.float64)).reshape(n, -1)
    # l[j:, j] of the lower factor
    if lower:
        columns = [cb[:min(w + 1, n - j), j] for j in range(n)]
    else:
        columns = [np.array([cb[w - d, j + d] for d in range(min(w + 1, n - j))]).conj() for j in range(n)]
    with np.errstate(all="ignore"):
        for j, c in enumerate(columns):
            x[j] = x[j] / c[0]
            x[j + 1:j + len(c)] -= c[1:, None] * x[j]
        for j, c in reversed(list(enumerate(columns))):
            x[j] = (x[j] - c[1:].conj() @ x[j + 1:j + len(c)]) / c[0].conjugate()
    return x.reshape(b.shape)


def _cho_solve(cb, b, lower):
    pairs, below = cb.dtype.kind == "c", 0
    if pairs and lower:
        # (u = l^H, the upper factor: its place [w - d, j] has l's [d, j - d])
        up, w, n = np.zeros(cb.shape, np.complex128), len(cb) - 1, cb.shape[1]
        for d in range(min(w + 1, n)):
            up[w - d, d:] = cb[d, :n - d].conj()
        cb, lower = up, False
    if pairs:
        w, below = len(cb) - 1, int(cb[-1].imag.any())
        cb = _pairs(cb, w)
        cb = cb if below else cb[:-1]
    x = _rows(b, pairs)
    x, = _call("banded_cho_solve", (_doubles(cb), _doubles(x)), (cb.shape[1], below, len(cb) - 1 - below, bool(lower), len(x)))
    return _columns(x, b, pairs)


def eigenvalues(d, e, by_number, first, last):
    """those in (first, last], or by_number from the first to the last one, of a symmetric tridiagonal matrix"""
    return _call("tridiagonal_eigenvalues", (_doubles(d), _doubles(e)), (by_number, first, last))[0]
