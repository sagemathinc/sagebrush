"""What a pickle of an array, a dtype's array or a scalar names, in NumPy 2.5.1's format, so that each reads the other's:
_reconstruct makes an empty array, which __setstate__ then fills from (1, shape, dtype, Fortran order, bytes or a list)."""

import operator

import numpy as np
from numpy import ndarray


def _reconstruct(subtype, shape, dtype):
    if isinstance(subtype, type) and issubclass(subtype, ndarray):
        return np.empty(shape, dtype)
    if isinstance(subtype, type) and issubclass(subtype, np.matrix):
        m = np.matrix.__new__(subtype)
        m._a = np.empty((0, 0), dtype)
        m.__array_finalize__(None)
        return m
    raise TypeError("_reconstruct: first argument must be a sub-type of ndarray")


def _strings(data, dtype, count):
    n, coding = dtype.itemsize // 4, "utf-32-be" if dtype.byteorder == ">" else "utf-32-le"
    # (each element by itself: a lone surrogate in one and another in the next aren't a pair)
    return [bytes(data[k:k + 4 * n]).decode(coding, "surrogatepass").rstrip("\0") for k in range(0, 4 * n * count, 4 * n)] if n else [""] * count


def _array_from(shape, dtype, fortran, data):
    """A new array of its own memory with these elements: bytes in its own order, C or Fortran, or a list in C order"""
    shape = tuple([operator.index(n) for n in shape])
    count = 1
    for n in shape:
        if n < 0:
            raise ValueError("negative dimensions are not allowed")
        count *= n
    if dtype.kind == "O":
        if not isinstance(data, list):
            raise TypeError("object pickle not returning list")
        if len(data) != count:
            raise ValueError("object pickle has %d elements for an array of %d" % (len(data), count))
        a = np.empty(count, dtype=object)
        for i, x in enumerate(data):
            a[i] = x
    else:
        if isinstance(data, str):
            # (Python 2's bytes, read with encoding="latin1")
            try:
                data = data.encode("latin1")
            except UnicodeEncodeError:
                raise ValueError("Failed to encode Numpy array data string when unpickling. pickle.load(a, encoding='latin1') is assumed.") from None
        if not isinstance(data, (bytes, bytearray)):
            raise TypeError("pickle not returning string")
        if len(data) != dtype.itemsize * count:
            raise ValueError("buffer size does not match array size")
        if dtype.kind == "U":
            a = np.empty(count, dtype=np.dtype("<U%d" % (dtype.itemsize // 4)))
            for i, s in enumerate(_strings(data, dtype, count)):
                a[i] = s
        else:
            a = np.frombuffer(data, dtype=dtype).copy() if count else np.empty(0, dtype)
    if not count:
        return np.empty(shape, a.dtype)
    if dtype.kind == "O":
        # (a list is in C order whatever the array's own: NumPy's __setstate__ fills it so)
        a = a.reshape(shape)
        return a.copy("F") if fortran else a
    return a.reshape(shape, order="F" if fortran else "C")


def _array_state(a):
    """What ndarray.__reduce__ keeps of a: a view's own elements only, a Fortran array's bytes in its order"""
    fortran = a.flags.f_contiguous and not a.flags.c_contiguous
    if a.dtype.kind == "O":
        flat = a.ravel()
        return 1, a.shape, a.dtype, fortran, [flat[i] for i in range(flat.size)]
    return 1, a.shape, a.dtype, fortran, a.tobytes("F" if fortran else "C")


def _reduce_ex(a, protocol):
    """ndarray.__reduce_ex__: from protocol 5 on, memory without gaps as one buffer, its axes in the order they lie in"""
    if protocol < 5 or a.dtype.kind == "O":
        return a.__reduce__()
    order, axes = "C", None
    if not a.flags.c_contiguous:
        if a.flags.f_contiguous:
            order = "F"
        else:
            perm = sorted(range(a.ndim), key=lambda i: -a.strides[i])
            whole = a.transpose(perm)
            if not whole.flags.c_contiguous:
                return a.__reduce__()
            a, order, axes = whole, "K", tuple(sorted(range(a.ndim), key=lambda i: perm[i]))
    data = a.tobytes(order if order == "F" else "C")
    from numpy._core.numeric import _frombuffer
    args = bytearray(data) if a.flags.writeable else data, a.dtype, a.shape, order
    return _frombuffer, args if axes is None else args + (axes,)


def _state_array(state):
    """The array ndarray.__setstate__(state) makes of itself"""
    if not isinstance(state, tuple):
        raise TypeError("__setstate__() argument 1 must be 4-item tuple, not %s" % type(state).__name__)
    if len(state) == 5:
        version, state = state[0], state[1:]
        if version != 1:
            raise ValueError("can't handle version %s of numpy.ndarray pickle" % (version,))
    if len(state) != 4:
        raise TypeError("__setstate__() argument 1 must be 4-item tuple, not a tuple of %d" % len(state))
    shape, dtype, fortran, data = state
    if not isinstance(shape, tuple):
        raise TypeError("__setstate__() argument 1, item 1 must be tuple, not %s" % type(shape).__name__)
    if not isinstance(dtype, np.dtype):
        raise TypeError("__setstate__() argument 1, item 2 must be numpy.dtype, not %s" % type(dtype).__name__)
    a = _array_from(shape, dtype, bool(fortran), data)
    # (numbers of the other byte order become the machine's here, as NumPy's __setstate__ turns them; a dtype alone, and
    # protocol 5's arrays, keep theirs)
    return a if a.dtype.isnative else a.astype(a.dtype.newbyteorder("="))


def scalar(dtype, obj=None):
    if not isinstance(dtype, np.dtype):
        raise TypeError("scalar() argument 1 must be numpy.dtype, not %s" % type(dtype).__name__)
    if dtype.kind == "O":
        return obj
    if obj is None:
        return np.zeros((), dtype)[()]
    if isinstance(obj, str):
        obj = obj.encode("latin1")
    if not isinstance(obj, bytes):
        raise TypeError("initializing object must be a string")
    if len(obj) < dtype.itemsize:
        raise ValueError("initialization string is too small")
    if dtype.kind == "U":
        return np.str_(_strings(obj, dtype, 1)[0])
    if dtype.kind in "iu":
        # (exactly, past 2**53 too)
        big = dtype.byteorder == ">"
        return dtype.newbyteorder("=").type(int.from_bytes(obj[:dtype.itemsize], "big" if big else "little", signed=dtype.kind == "i"))
    if dtype.kind == "b":
        return np.True_ if obj[0] else np.False_
    return np.frombuffer(obj, dtype, 1)[0]
