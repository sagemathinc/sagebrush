"""Adapted from SciPy 1.18.1 signal/_arraytools.py (BSD-3-Clause, see NOTICE.md)."""

import numpy as np


def axis_slice(a, start=None, stop=None, step=None, axis=-1):
    """Take a slice along axis 'axis' from 'a'."""
    a_slice = [slice(None)] * a.ndim
    a_slice[axis] = slice(start, stop, step)
    b = a[tuple(a_slice)]
    return b


def axis_reverse(a, axis=-1):
    """Reverse the 1-D slices of `a` along axis `axis`."""
    return axis_slice(a, step=-1, axis=axis)


def odd_ext(x, n, axis=-1):
    """Odd extension at the boundaries of an array"""
    if n < 1:
        return x
    if n > x.shape[axis] - 1:
        raise ValueError(
            ("The extension length n (%d) is too big. " + "It must not exceed x.shape[axis]-1, which is %d.")
            % (n, x.shape[axis] - 1)
        )
    left_end = axis_slice(x, start=0, stop=1, axis=axis)
    left_ext = axis_slice(x, start=n, stop=0, step=-1, axis=axis)
    right_end = axis_slice(x, start=-1, axis=axis)
    right_ext = axis_slice(x, start=-2, stop=-(n + 2), step=-1, axis=axis)
    ext = np.concatenate((2 * left_end - left_ext, x, 2 * right_end - right_ext), axis=axis)
    return ext


def even_ext(x, n, axis=-1):
    """Even extension at the boundaries of an array"""
    if n < 1:
        return x
    if n > x.shape[axis] - 1:
        raise ValueError(
            ("The extension length n (%d) is too big. " + "It must not exceed x.shape[axis]-1, which is %d.")
            % (n, x.shape[axis] - 1)
        )
    left_ext = axis_slice(x, start=n, stop=0, step=-1, axis=axis)
    right_ext = axis_slice(x, start=-2, stop=-(n + 2), step=-1, axis=axis)
    ext = np.concatenate((left_ext, x, right_ext), axis=axis)
    return ext


def const_ext(x, n, axis=-1):
    """Constant extension at the boundaries of an array"""
    if n < 1:
        return x
    left_end = axis_slice(x, start=0, stop=1, axis=axis)
    ones_shape = [1] * x.ndim
    ones_shape[axis] = n
    ones = np.ones(ones_shape, dtype=x.dtype)
    left_ext = ones * left_end
    right_end = axis_slice(x, start=-1, axis=axis)
    right_ext = ones * right_end
    ext = np.concatenate((left_ext, x, right_ext), axis=axis)
    return ext


def zero_ext(x, n, axis=-1):
    """Zero padding at the boundaries of an array"""
    if n < 1:
        return x
    zeros_shape = list(x.shape)
    zeros_shape[axis] = n
    zeros = np.zeros(zeros_shape, dtype=x.dtype)
    ext = np.concatenate((zeros, x, zeros), axis=axis)
    return ext


def _validate_fs(fs, allow_none=True):
    if fs is None:
        if not allow_none:
            raise ValueError("Sampling frequency can not be none.")
    else:
        if not np.isscalar(fs):
            raise ValueError("Sampling frequency fs must be a single scalar.")
        fs = float(fs)
    return fs
