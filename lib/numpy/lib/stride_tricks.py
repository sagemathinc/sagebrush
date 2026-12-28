"""numpy.lib.stride_tricks: views of an array with another shape and other strides (after NumPy 2.5.1,
lib/_stride_tricks_impl.py, BSD-3-Clause, see NOTICE.md)."""
import operator as _operator

import numpy as _np

from numpy.lib import array_utils as _utils


def _base(x, subok):
    if subok and isinstance(x, _np._matrix_type):
        raise NotImplementedError("a view of a matrix with subok=True is not supported yet")
    return _np.asarray(x)


def _sizes(x):
    # (as NumPy's C code reads a shape or strides)
    sizes = []
    for n in tuple(x):
        if isinstance(n, (bool, _np.bool_)):
            raise TypeError("an integer is required")
        n = _operator.index(n)
        if not -2 ** 63 <= n < 2 ** 63:
            raise OverflowError("Python int too large to convert to C long")
        sizes.append(n)
    return tuple(sizes)


class _View:
    """the base of a view that as_strided made: the array it is a view of is this object's own base"""

    def __init__(self, base):
        self.base = base

    @property
    def __array_interface__(self):
        return self.base.__array_interface__


_View.__name__ = _View.__qualname__ = "DummyArray"


def as_strided(x, shape=None, strides=None, subok=False, writeable=True, *, check_bounds=None):
    x = _base(x, subok)
    shape = x.shape if shape is None else _sizes(shape)
    if strides is not None:
        strides = tuple(strides)
    elif x.flags.c_contiguous:
        strides, step = [], x.dtype.itemsize
        for n in reversed(shape):
            strides.append(step)
            step *= n or 1
        strides.reverse()
    else:
        strides = x.strides
    if len(strides) != len(shape):
        raise ValueError("mismatch in length of strides and shape")
    strides, size = _sizes(strides), x.dtype.itemsize
    for n, s in zip(shape, strides):
        # (along an axis of one element, or with no element at all, a stride may be anything)
        if size and s % size and n > 1 and 0 not in shape or int(float(s)) != s:
            raise NotImplementedError("as_strided: a stride that isn't a multiple of the element's size is not supported yet")
    # (one that would leave the array's memory is always an error here: NumPy, without check_bounds, reads what lies there)
    view = _np._np.strided(x, shape, strides, _View(x))
    if not writeable and view.flags.writeable:
        view.flags.writeable = False
    return view


def sliding_window_view(x, window_shape, axis=None, *, subok=False, writeable=False):
    window_shape = tuple(window_shape) if _np.iterable(window_shape) else (window_shape,)
    x = _base(x, subok)
    if _np.any(_np.array(window_shape) < 0):
        raise ValueError("`window_shape` cannot contain negative values")
    if axis is None:
        axis = tuple(range(x.ndim))
        if len(window_shape) != len(axis):
            raise ValueError(f"Since axis is `None`, must provide window_shape for all dimensions of `x`; got {len(window_shape)} "
                             f"window_shape elements and `x.ndim` is {x.ndim}.")
    else:
        axis = _utils.normalize_axis_tuple(axis, x.ndim, allow_duplicate=True)
        if len(window_shape) != len(axis):
            raise ValueError(f"Must provide matching length window_shape and axis; got {len(window_shape)} window_shape elements "
                             f"and {len(axis)} axes elements.")
    left = list(x.shape)
    for ax, dim in zip(axis, window_shape):
        if left[ax] < dim:
            raise ValueError("window shape cannot be larger than input array shape")
        left[ax] -= dim - 1
    return as_strided(x, strides=x.strides + tuple(x.strides[ax] for ax in axis), shape=tuple(left) + window_shape, subok=subok,
                      writeable=writeable)


try:
    __import__("_not_yet").install(__name__)
except ImportError:  # (this file under CPython, loaded by path: no hook to install)
    pass
