"""Dense SciPy linear algebra backed by Sagebrush's NumPy kernels."""

import warnings as _warnings

import numpy as _np
import _nplinalg as _L
from numpy.linalg import LinAlgError

__all__ = ["LinAlgError", "LinAlgWarning", "lstsq", "solve", "cholesky", "cho_factor", "cho_solve"]


class LinAlgWarning(RuntimeWarning):
    """Warning when a linear algebra operation loses accuracy."""


def _array(a, check_finite):
    a = _np.asarray(a)
    if check_finite and not _np.all(_np.isfinite(a)):
        raise ValueError("array must not contain infs or NaNs")
    if a.dtype.kind == "c":
        raise NotImplementedError("complex scipy.linalg inputs are not supported in Sagebrush")
    return a


def _dtype(*arrays):
    dtype = _np.result_type(*arrays)
    if dtype.kind == "f" and dtype.itemsize <= 4:
        return _np.float32
    return _np.float64


def _rhs(b):
    return b[:, None] if b.ndim == 1 else b


def _indices(shape):
    if 0 in shape:
        return
    index = [0] * len(shape)
    while True:
        yield tuple(index)
        for axis in range(len(shape) - 1, -1, -1):
            index[axis] += 1
            if index[axis] < shape[axis]:
                break
            index[axis] = 0
        else:
            return


def _batch(a, b):
    shape = _np.broadcast_shapes(a.shape[:-2], b.shape[:-2])
    return shape, _np.broadcast_to(a, shape + a.shape[-2:]), _np.broadcast_to(b, shape + b.shape[-2:])


def lstsq(a, b, cond=None, overwrite_a=False, overwrite_b=False, check_finite=True, lapack_driver=None):
    """Return the least-squares solution, squared residuals, rank and singular values (GELSD)."""
    if lapack_driver is None:
        lapack_driver = lstsq.default_lapack_driver
    if lapack_driver in ("gelsy", "gelss"):
        raise NotImplementedError("scipy.linalg.lstsq supports only the gelsd LAPACK driver in Sagebrush")
    if lapack_driver != "gelsd":
        raise ValueError(f'LAPACK driver "{lapack_driver}" is not found')
    if len(a.shape) < 2:
        raise ValueError("Input array a should be at least 2D, got {a.shape = }")
    a = _array(a, check_finite)
    b = _np.atleast_1d(_array(b, check_finite))
    dtype = _dtype(a, b)
    m, n = a.shape[-2:]
    if m == 0 or n == 0:
        residual = _np.linalg.norm(b.astype(dtype), axis=0) ** 2 if n == 0 else _np.empty(0)
        return _np.zeros((n,) + b.shape[1:], dtype=dtype), residual, 0, _np.empty(0)

    vector = b.ndim == 1
    b = _rhs(b)
    if b.shape[-2] != m:
        raise ValueError(f"Shape mismatch: a and b should have the same number of rows ({m} != {b.shape[-2]}).")
    shape, a, b = _batch(a, b)
    cond = float(_np.finfo(dtype).eps if cond is None else cond)
    k = b.shape[-1]
    x = _np.empty(shape + (n, k), dtype=dtype)
    s = _np.empty(shape + (min(m, n),), dtype=dtype)
    rank = _np.empty(shape, dtype=_np.int64)
    residual = _np.zeros(shape + (k if m > n else 0,), dtype=dtype)
    for index in _indices(shape):
        if k == 0:
            raise ValueError("Internal LAPACK errors: slice 0 emits lapack info=-4.")
        solution, squares, r, singular = _L.gelsd(a[index], b[index], cond)
        x[index], s[index], rank[index] = solution, singular, r
        if m > n:
            residual[index] = squares if r == n else _np.nan
    if vector:
        x = x[..., 0]
        if residual.size and m > n:
            residual = residual[..., 0] if shape else residual.reshape(())
    return x, residual, rank if shape else rank[()], s


lstsq.default_lapack_driver = "gelsd"


def _factor(a, lower):
    # The kernel factors a lower triangle and can return the first failed pivot.
    c, info = _L.cholesky(a if lower else a.T, True, True)
    if not lower:
        c = c.T
    return c, info


def _cholesky(a, lower, check_finite):
    a = _np.atleast_2d(_array(a, check_finite))
    if a.shape[-2] != a.shape[-1]:
        raise ValueError(f"Expected a square matrix or batch thereof, got a1.shape={a.shape}")
    single = (a.dtype.kind in "biuf" and a.dtype.itemsize <= 2) or a.dtype == _np.float32
    dtype = _np.float32 if single else _np.float64
    c = _np.empty(a.shape, dtype=dtype)
    for i, index in enumerate(_indices(a.shape[:-2])):
        factor, info = _factor(a[index], lower)
        if info:
            raise LinAlgError(f"Internal potrf return info = [{info}] for slices [{i}].")
        c[index] = factor
    return c


def cholesky(a, lower=False, overwrite_a=False, check_finite=True):
    """Return the upper (default) or lower Cholesky factor."""
    return _cholesky(a, lower, check_finite)


def cho_factor(a, lower=False, overwrite_a=False, check_finite=True):
    """Return a Cholesky factor and the flag selecting its factored triangle."""
    c = _cholesky(a, lower, check_finite)
    return c, _np.full(a.shape[:-2], lower, dtype=bool)


def cho_solve(c_and_lower, b, overwrite_b=False, check_finite=True):
    """Solve using a Cholesky factor returned by cho_factor."""
    c, lower = c_and_lower
    b, c = _array(b, check_finite), _array(c, check_finite)
    vector = b.ndim == 1
    if c.ndim < 2 or c.shape[-1] != c.shape[-2]:
        raise ValueError("The factored matrix c is not square.")
    if b.ndim == 0:
        raise IndexError("tuple index out of range")
    if c.shape[-1] != _rhs(b).shape[-2]:
        raise ValueError(f"incompatible dimensions ({c.shape[-2:]} and {b.shape[-min(b.ndim, 2):]})")
    shape, c, b = _batch(c, _rhs(b))
    if 0 in shape:
        raise ValueError("`_cho_solve` does not support zero-size batches.")
    dtype = _dtype(c, b)
    if dtype == _np.float64 and c.dtype.kind in "biu" and b.dtype.kind in "biu":
        if max(c.dtype.itemsize, b.dtype.itemsize) <= 2:
            dtype = _np.float32
    x = _np.empty(b.shape, dtype=dtype)
    # POTRS reads the first flag when cho_factor has returned a batch of flags.
    lower = bool(lower.flat[0]) if isinstance(lower, _np.ndarray) and lower.ndim else bool(lower)
    for index in _indices(shape):
        x[index] = _L.cho_solve(c[index], b[index], lower)
    return x[..., 0] if vector else x


def solve(a, b, lower=False, overwrite_a=False, overwrite_b=False, check_finite=True, assume_a=None,
          transposed=False):
    """Solve a dense square system using LU or the indicated positive-definite triangle."""
    if assume_a not in (None, "gen", "general", "pos", "positive definite"):
        if assume_a in ("diagonal", "tridiagonal", "banded", "upper triangular", "lower triangular",
                        "sym", "symmetric", "her", "hermitian"):
            raise NotImplementedError("scipy.linalg.solve supports only general and positive definite matrices in Sagebrush")
        raise ValueError(f"{assume_a} is not a recognized matrix structure")
    a = _np.atleast_2d(_array(a, check_finite))
    b = _np.atleast_1d(_array(b, check_finite))
    if a.shape[-2] != a.shape[-1]:
        raise ValueError(f"Expected square matrix, got a1.shape={a.shape}")
    dtype = _dtype(a, b)
    vector = b.ndim == 1
    b = _rhs(b)
    scalar = a.size == 1
    if a.shape[-1] != b.shape[-2] and not scalar:
        raise ValueError(f"incompatible shapes: a1.shape={a.shape} and b1.shape={b.shape}")
    value = a.item() if scalar else None
    shape, a, b = _batch(a, b)
    x = _np.empty(b.shape, dtype=dtype)
    if a.size and b.size:
        if scalar:
            if value == 0:
                raise LinAlgError("A singular matrix detected.")
            x = b.astype(dtype) / value
        else:
            positive = assume_a in ("pos", "positive definite")
            singular = []
            ill = []
            eps = _np.finfo(dtype).eps
            for index in _indices(shape):
                lhs, rhs = a[index], b[index]
                try:
                    if positive:
                        c, info = _factor(lhs, lower)
                        if info:
                            raise LinAlgError("Matrix is not positive definite")
                        x[index], rcond = _L.cho_solve(c, rhs, bool(lower), lhs)
                    else:
                        x[index], rcond = _L.solve_with_condition(lhs.T if transposed else lhs, rhs)
                except LinAlgError:
                    singular.append(len(ill) + len(singular))
                    if not positive:
                        break
                else:
                    if rcond < eps:
                        ill.append(f"slice {len(ill) + len(singular)} has rcond = {float(rcond)}")
            if singular:
                raise LinAlgError(f"A singular matrix detected: slice(s) {singular} are singular.")
            if ill:
                details = ",".join(ill)
                _warnings.warn(f"An ill-conditioned matrix detected: {details}.", LinAlgWarning, stacklevel=2)
    return x[..., 0] if vector else x
