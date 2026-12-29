"""scipy.linalg.subspace_angles and polar, and MATLAB's subspace, over the kernels of engine/algo-linear-subspace.

The arguments, their checks and messages, and the way SciPy counts a subspace's dimension are those of SciPy 1.18.1's
scipy/linalg/_decomp_svd.py and _decomp_polar.py (BSD 3-Clause, see NOTICE.md).
"""

import numpy as np
import _algos

from scipy.linalg import LinAlgError, _back, _batch, _single, _validated

_ERRORS = {-10: (ValueError, "array must not contain infs or NaNs"),
           -11: (ValueError, "A and B must have the same number of rows"),
           -12: (LinAlgError, "SVD did not converge")}


def _call(kernel, arrays, numbers):
    got = _algos.call("linear", kernel, arrays, numbers)
    if type(got) is int:
        kind, message = _ERRORS[got]
        raise kind(message)
    return got


def _double(a):
    return a.astype(np.complex128 if a.dtype.kind == "c" else np.float64)


def _columns(a, dtype):
    """a column by column, a complex entry as two numbers"""
    a = np.ascontiguousarray(a.T, dtype=dtype).reshape(-1)
    if dtype is np.float64:
        return a
    pairs = np.empty(2 * a.size)
    pairs[::2], pairs[1::2] = a.real, a.imag
    return pairs


def _matrix(x, rows, cols, dtype):
    """the matrix that came so"""
    if dtype is np.complex128:
        pairs, x = x, np.empty(rows * cols, dtype=dtype)
        x.real, x.imag = pairs[::2], pairs[1::2]
    return np.ascontiguousarray(x.reshape(cols, rows).T)


def _angles(a, b, singles):
    """the angles between the columns' spaces, descending, in double precision; singles: which of the two came in single
    precision, whose eps then counts its dimensions"""
    if not (a.size and b.size):
        return np.zeros(0)
    dtype = np.complex128 if "c" in (a.dtype.kind, b.dtype.kind) else np.float64
    return _call("subspace angles", (_columns(a, dtype), _columns(b, dtype)),
                 (len(a), a.shape[1], b.shape[1], dtype is np.complex128, *singles))[0]


def subspace_angles(A, B):
    A, B = np.asarray(A), np.asarray(B)
    if A.ndim > 2 or B.ndim > 2:
        if not all(A.shape[:-2] + B.shape[:-2]):
            raise ValueError("`subspace_angles` does not support zero-size batches.")
        for x in (A, B):
            if x.ndim < 2:
                raise ValueError(f"expected 2D array, got shape {x.shape}")
        return _batch(subspace_angles, (A, 2), (B, 2), wrapped="subspace_angles")
    singles = _single(A), _single(B)
    for x in (A, B):
        _validated(x)
        if x.ndim != 2:
            raise ValueError(f"expected 2D array, got shape {x.shape}")
    A, B = _double(A), _double(B)  # (text is refused here, before the rows are counted)
    if len(A) != len(B):
        raise ValueError(f"A and B must have the same number of rows, got {len(A)} and {len(B)}")
    return _back(_angles(A, B, singles), all(singles))


def polar(a, side):
    a = np.asarray(a)
    if a.ndim > 2:
        return _batch(lambda x: polar(x, side), (a, 2), wrapped="polar")
    if side not in ["right", "left"]:
        raise ValueError("`side` must be either 'right' or 'left'")
    if a.ndim != 2:
        raise ValueError("`a` must be a 2-D array.")
    _validated(a)
    single, a, (m, n) = _single(a), _double(a), a.shape
    order, dtype = m if side == "left" else n, a.dtype.type
    if a.size:
        u, p = _call("polar", (_columns(a, dtype),), (m, n, side == "left", dtype is np.complex128))
        u, p = _matrix(u, m, n, dtype), _matrix(p, order, order, dtype)
    else:
        u, p = np.zeros((m, n), dtype=dtype), np.zeros((order, order), dtype=dtype)
    with np.errstate(over="ignore"):  # (an entry of p over the largest float32 is infinite)
        return _back(u, single), _back(p, single)


def matlab_subspace(a, b):  # (_mat gives doubles)
    import _matlab as m
    A, B = (m._svd_finite(m._mat(x), "subspace") for x in (a, b))
    if len(A) != len(B):
        raise m._err("subspace: A and B must have the same number of rows.")
    theta = _angles(A, B, [m._float_class(x) == "single" for x in (a, b)])
    return m._finish(theta[:1].reshape(1, 1) if len(theta) else np.zeros((1, 1)), m._float_class(a, b))
