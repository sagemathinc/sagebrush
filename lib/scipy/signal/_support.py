"""NumPy helpers shared by signal processing routines."""

import operator

import numpy as np


def _axis_error(axis, ndim):
    return np.exceptions.AxisError(axis, ndim, None)  # (its axis and ndim attributes, as NumPy's)


def _index_check(axis, kind="tuple"):
    # The errors of indexing a shape: a NumPy scalar's type is named in full,
    # and an integer beyond 64 bits is not an index at all.
    if isinstance(axis, np.generic) and not isinstance(axis, np.integer):
        raise TypeError(f"{kind} indices must be integers or slices, not numpy.{type(axis).__name__}")
    if isinstance(axis, (int, np.integer)) or isinstance(axis, np.ndarray) and axis.ndim == 0 and axis.dtype.kind in "iu":
        if not -(2**63) <= int(axis) < 2**63:
            name = "numpy." * isinstance(axis, (np.generic, np.ndarray)) + type(axis).__name__
            raise IndexError(f"cannot fit '{name}' into an index-sized integer")


def _axis_len(x, axis):
    """x.shape[axis], with Python's errors for what is not an index."""
    shape = x.shape
    _index_check(axis)
    return shape[axis]


def _int_axis(axis, large="Python int too large to convert to C int", small="Python int too large to convert to C int"):
    """An axis read as a C int."""
    axis = int(operator.index(axis))
    if not -(2**63) <= axis < 2**63:
        raise OverflowError("Python int too large to convert to C long")
    if not -(2**31) <= axis < 2**31:
        raise OverflowError(large if axis > 0 else small)
    return axis


def _numpy_axis(axis, ndim):
    """NumPy's normalize_axis_index."""
    if isinstance(axis, np.floating) and not isinstance(axis, np.float64):
        raise TypeError(f"'numpy.{type(axis).__name__}' object cannot be interpreted as an integer")
    if isinstance(axis, float):
        raise TypeError("integer argument expected, got float")
    axis = _int_axis(axis)
    if not -ndim <= axis < ndim:
        raise _axis_error(axis, ndim)
    return axis % ndim


def _unsupported(what):
    raise NotImplementedError(what + " is not in Sagebrush's scipy yet")


def _isdtype(dtype, kind):
    if isinstance(kind, tuple):
        return any(_isdtype(dtype, k) for k in kind)
    return (
        np.dtype(dtype).kind
        in {"integral": "iu", "bool": "b", "numeric": "iufc", "complex floating": "c", "real floating": "f"}[kind]
    )


def _atleast(a, ndim):
    return np.atleast_1d(a) if ndim == 1 else np.atleast_2d(a)


def xp_promote(*args, force_floating=False, broadcast=False):
    # Keep Python scalars weak when combining them with single-precision arrays.
    arrays = [x if isinstance(x, (int, float, complex)) else np.asarray(x) for x in args if x is not None]
    dtype = np.result_type(*arrays)
    if force_floating and dtype.kind in "biu":
        dtype = np.float64
    result = [None if x is None else np.asarray(x, dtype=dtype) for x in args]
    if broadcast:
        result = np.broadcast_arrays(*result)
    return result[0] if len(args) == 1 else result


def _fast_len(target, real=False):
    # PocketFFT's efficient lengths are smooth numbers over these radices.
    if target <= 1:
        return target
    factors = (2, 3, 5) if real else (2, 3, 5, 7, 11)
    best = 1 << (int(target) - 1).bit_length()

    def search(x, j):
        nonlocal best
        if j == 0:
            x <<= ((target - 1) // x).bit_length()
            best = min(best, x)
            return
        while x < best:
            search(x, j - 1)
            x *= factors[j]

    search(1, len(factors) - 1)
    return best


def _unwrap(x, axis=-1):
    y = np.moveaxis(x, axis, -1).copy()
    diff = np.diff(y)
    reduced = (diff + np.pi) % (2 * np.pi) - np.pi
    reduced[(reduced == -np.pi) & (diff > 0)] = np.pi
    y[..., 1:] += np.cumsum(np.where(np.abs(diff) < np.pi, 0.0, reduced - diff), axis=-1)
    return np.moveaxis(y, -1, axis)


def _fft(x, n=None, axis=-1):
    # SciPy uses a real transform and conjugate completion on real inputs.
    # The DC and Nyquist bins are their own conjugates (negative zero).
    if np.iscomplexobj(x):
        return np.fft.fft(x, n, axis=axis)
    if n is None:
        n = x.shape[axis]
    y = np.moveaxis(np.fft.rfft(x, n, axis=axis), axis, -1)
    y[..., 0] = np.conj(y[..., 0])
    if n % 2 == 0:
        y[..., -1] = np.conj(y[..., -1])
    return np.moveaxis(np.concatenate((y, y[..., 1 : (n + 1) // 2][..., ::-1].conj()), axis=-1), -1, axis)


def _check_backend(xp, device):
    if (xp is not None and xp is not np) or device not in (None, "cpu"):
        _unsupported("signal processing with this array backend")
