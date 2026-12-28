"""numpy.lib.array_utils: where an array's elements lie, and axes checked."""
import numpy as np

__all__ = ["byte_bounds", "normalize_axis_tuple", "normalize_axis_index"]


def byte_bounds(a):
    # (no addresses here: numbers that lie to each other as two arrays' addresses do)
    return np._np.byte_bounds(np.asarray(a))


def normalize_axis_index(axis, ndim, msg_prefix=None):
    return np._normalize_axis_index(axis, ndim, msg_prefix)


def normalize_axis_tuple(axis, ndim, argname=None, allow_duplicate=False):
    if type(axis) not in (tuple, list):
        try:
            axis = [np._operator.index(axis)]
        except (AttributeError, TypeError):
            pass
    axis = tuple(np._normalize_axis_index(ax, ndim, argname) for ax in axis)
    if not allow_duplicate and len(set(axis)) != len(axis):
        raise ValueError(f"repeated axis in `{argname}` argument" if argname else "repeated axis")
    return axis


try:
    __import__("_not_yet").install(__name__)
except ImportError:  # (this file under CPython, loaded by path: no hook to install)
    pass
