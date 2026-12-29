"""Symmetric indefinite factorizations for Sagebrush, over the kernels of engine/algo-linear-ldl-bk: what
scipy.linalg.ldl, scipy.linalg.solve(assume_a="sym" or "her") and MATLAB's ldl call.

The arguments, messages and results of ldl are those of SciPy 1.18.1's scipy.linalg.ldl; engine/algo-linear-ldl-bk/SPEC.md
lists where the two part.
"""

import warnings

import numpy as np
from numpy.linalg import LinAlgError

import _algos

# (the kernels' own errors)
_NOT_FINITE, _SINGULAR, _OVERFLOW = -10, -11, -12


def _columns(a):
    """a matrix as the kernels take it: its columns one after the other, a complex entry as two numbers"""
    if a.dtype.kind != "c":
        return np.ascontiguousarray(a.T, dtype=np.float64)
    c = np.empty(a.T.shape + (2,))
    c[..., 0], c[..., 1] = a.T.real, a.T.imag
    return c


def _matrix(c, complex_):
    """a kernel's result as a matrix in rows"""
    if not complex_:
        return np.ascontiguousarray(c.T)
    a = np.empty((c.shape[1], c.shape[0]), dtype=np.complex128)
    a.real, a.imag = c[..., 0].T, c[..., 1].T
    return a


def _call(name, arrays, numbers):
    r = _algos.call("linear", name, arrays, numbers)
    if r == _NOT_FINITE:
        raise ValueError("array must not contain infs or NaNs")
    if r == _OVERFLOW:
        raise LinAlgError("the factorization or the solution has an entry beyond the largest floating-point number")
    return r


def ldl(a, lower, hermitian, single):
    """(lu, d, perm) of one square matrix, of which only the triangle that lower says is read; in single precision if
    `single`: computed in double, then rounded"""
    n, complex_ = len(a), a.dtype.kind == "c"
    if not np.isfinite(a).all():
        # (check_finite=False: the triangle that isn't read may hold anything)
        a = np.tril(a) if lower else np.triu(a)
    r = _call("ldl-bk", (_columns(a),), (n, complex_, 0, lower, hermitian))
    lu, d = _matrix(r[0], complex_), _matrix(r[1], complex_)
    if complex_:
        d.imag += 0.0  # (the conjugate of a zero that isn't stored: +0, as SciPy's)
    if r[3][0]:
        from scipy.linalg import LinAlgWarning
        warnings.warn("scipy.linalg.ldl: the entries of the matrix are so far apart that the smallest were lost: this is the "
                      "factorization without them.", LinAlgWarning, stacklevel=3)
    if single:
        with np.errstate(over="ignore"):
            lu, d = (x.astype(np.complex64 if complex_ else np.float32) for x in (lu, d))
        if not (np.isfinite(lu).all() and np.isfinite(d).all()):
            raise LinAlgError("the factorization has an entry beyond the largest single precision number")
    return lu, d, r[2].astype(np.int64)


def matlab_ldl(a, lower):
    """(L, D, p) with a[p][:, p] = L D L^H, p from 0; from the upper triangle a[p][:, p] = L^H D L"""
    complex_ = a.dtype.kind == "c"
    L, D, p = _call("ldl-bk", (_columns(a),), (len(a), complex_, 1, lower, 1))
    return _matrix(L, complex_), _matrix(D, complex_), p.astype(np.int64) - 1


def solve(a, b, lower, hermitian):
    """(x, rcond) with a x = b for a matrix b, in double precision; LinAlgError if a pivot is exactly zero, None if the
    triangle read or b has a NaN or an infinity, or x an entry that is out of range"""
    complex_, columns = a.dtype.kind == "c", b.shape[1]
    if b.dtype.kind == "c" and not complex_:
        # (a real matrix: the real and the imaginary parts are systems of their own)
        b = np.hstack([b.real, b.imag])
        got = solve(a, b, lower, hermitian)
        return got and (got[0][:, :columns] + 1j * got[0][:, columns:], got[1])
    r = _algos.call("linear", "ldl-bk-solve", (_columns(a), _columns(b.astype(np.complex128) if complex_ else b)),
                    (len(a), columns, complex_, lower, hermitian))
    if r == _SINGULAR:
        raise LinAlgError("A singular matrix detected.")
    if r in (_NOT_FINITE, _OVERFLOW):
        return None
    return _matrix(r[0], complex_), float(r[1][0])
