"""Whole numbers on their way to float64, for the packs."""

import numpy as np


def doubles(x, a):
    """a = np.asarray(x) as a C-contiguous float64 array, and whether x holds whole numbers only (which a list of an int and a
    np.uint64, say, no longer shows: NumPy makes floats of it).  ValueError if one of them is no double, as 2**53 + 1."""
    out = np.ascontiguousarray(a, dtype=np.float64).reshape(a.shape)
    if a.dtype.kind in "biu":
        given, whole = a, a.dtype.itemsize == 8 and bool((np.abs(out) >= 2.0**53).any())
        if not whole:
            return out, True
    elif isinstance(x, np.ndarray) and a.dtype.kind == "f" or a.size == 0:
        return out, False
    elif (np.abs(out) >= 2.0**53).any() or (out == np.floor(out)).all():
        given = np.asarray(x, dtype=object)
    else:
        return out, False
    given = given.ravel().tolist()
    for v, w in zip(given, out.ravel().tolist()):
        if isinstance(v, (int, np.integer)) and abs(w) >= 2.0**53 and int(v) != w:
            raise ValueError("a whole number that is no double: it would be rounded")
    return out, all(isinstance(v, (int, np.integer, np.bool_)) for v in given)
