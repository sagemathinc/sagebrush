"""What a protocol 5 pickle of an array names: _frombuffer (NumPy 2.5.1, numpy/_core/numeric.py)."""

from numpy import frombuffer
from numpy._core.multiarray import _array_from


def _frombuffer(buf, dtype, shape, order, axis_order=None):
    fortran = order == "F"
    if isinstance(buf, (bytes, bytearray)) or dtype.kind == "U":
        # (the pickle's own bytes, which nothing else holds; strings aren't held as their bytes here)
        with memoryview(buf) as m:
            readonly = m.readonly
        a = _array_from(shape, dtype, fortran, buf if isinstance(buf, (bytes, bytearray)) else bytes(buf))
        if readonly:
            a.flags.writeable = False
    else:
        # (a buffer given beside the pickle: its memory is the array's, as NumPy's)
        a = frombuffer(buf, dtype=dtype).reshape(shape, order="F" if fortran else "C")
    return a.transpose(axis_order) if order == "K" and axis_order is not None else a
