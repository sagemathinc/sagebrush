"""Views of an array's memory in another shape: numpy.lib.stride_tricks.
Ported from NumPy 2.5.1 (numpy/lib/_stride_tricks_impl.py, BSD 3-Clause; NOTICE.md). A view never leaves its array's
memory here: where NumPy's as_strided would read past it, unchecked, this one raises the ValueError of its check_bounds."""
import numpy as np

__all__ = ["as_strided", "sliding_window_view"]


def as_strided(x, shape=None, strides=None, subok=False, writeable=True, *, check_bounds=None):
    base = np.asanyarray(x) if subok else np.asarray(x)
    if isinstance(base, np.matrix):
        raise NotImplementedError("as_strided of a numpy.matrix with subok=True is not supported yet")
    if strides is None and shape is not None and tuple(np.atleast_1d(shape)) != base.shape:
        # (as the array interface with a shape and no strides... NumPy keeps the array's own, which must fit)
        strides = base.strides
    return np._np.strided(base, base.shape if shape is None else tuple(shape), base.strides if strides is None else tuple(strides),
                          writeable and base.flags.writeable)


def sliding_window_view(x, window_shape, axis=None, *,
                        subok=False, writeable=False):
    window_shape = (tuple(window_shape)
                    if np.iterable(window_shape)
                    else (window_shape,))
    # first convert input to array, possibly keeping subclass
    x = np.asanyarray(x) if subok else np.asarray(x)

    window_shape_array = np.array(window_shape)
    if np.any(window_shape_array < 0):
        raise ValueError('`window_shape` cannot contain negative values')

    if axis is None:
        axis = tuple(range(x.ndim))
        if len(window_shape) != len(axis):
            raise ValueError(f'Since axis is `None`, must provide '
                             f'window_shape for all dimensions of `x`; '
                             f'got {len(window_shape)} window_shape elements '
                             f'and `x.ndim` is {x.ndim}.')
    else:
        axis = np._normalize_axis_tuple(axis, x.ndim, allow_duplicate=True)
        if len(window_shape) != len(axis):
            raise ValueError(f'Must provide matching length window_shape and '
                             f'axis; got {len(window_shape)} window_shape '
                             f'elements and {len(axis)} axes elements.')

    out_strides = x.strides + tuple(x.strides[ax] for ax in axis)

    # note: same axis can be windowed repeatedly
    x_shape_trimmed = list(x.shape)
    for ax, dim in zip(axis, window_shape):
        if x_shape_trimmed[ax] < dim:
            raise ValueError(
                'window shape cannot be larger than input array shape')
        x_shape_trimmed[ax] -= dim - 1
    out_shape = tuple(x_shape_trimmed) + window_shape
    return as_strided(x, strides=out_strides, shape=out_shape,
                      subok=subok, writeable=writeable)


sliding_window_view = np._public("sliding_window_view", sliding_window_view, {"sliding_window_view": ("x",)},
                                 "numpy.lib.stride_tricks")

try:
    __import__("_not_yet").install(__name__)
except ImportError:  # (this file under CPython, loaded by path: no hook to install)
    pass
