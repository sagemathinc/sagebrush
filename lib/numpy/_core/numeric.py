"""numpy._core.numeric's one function that pickles name (protocol 5's arrays)."""
from numpy._core.multiarray import _from_bytes


def _frombuffer(buf, dtype, shape, order, axis_order=None):
    # (ported from NumPy 2.5.1, numpy/_core/numeric.py, BSD 3-Clause; NOTICE.md)
    array = _from_bytes(buf, dtype)
    if order == 'K' and axis_order is not None:
        return array.reshape(shape, order='C').transpose(axis_order)
    return array.reshape(shape, order=order)
