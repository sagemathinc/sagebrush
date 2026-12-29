"""What a pickled array and NumPy number are remade by, and the states they are pickled as: NumPy 2.5.1's, so that a
pickle made here is byte for byte the one NumPy makes (but a byte-swapped array's, whose dtype names its order at once). numpy imports this module when an array is first pickled."""
import numpy as _np


def _reconstruct(subtype, shape, dtype):
    """an array to be given its state (ndarray.__setstate__)"""
    if subtype is not _np.ndarray:
        raise NotImplementedError("unpickling a subclass of numpy.ndarray is not supported yet: %r" % (subtype,))
    return _np.empty(shape, "i1" if dtype in (b"b", "b") else dtype)


def _from_bytes(data, dtype):
    """the 1-D array of dtype in data, its own memory: a bytes-like object of numbers or of UTF-32 text"""
    n = len(data) // dtype.itemsize if dtype.itemsize else 0
    if not n:
        return _np.empty(0, dtype)
    if dtype.kind == "U":
        code, w = "utf-32-be" if dtype.str[0] == ">" else "utf-32-le", dtype.itemsize
        text = bytes(data)
        return _np.array([text[i:i + w].decode(code, "surrogatepass").rstrip("\0") for i in range(0, n * w, w)], dtype)
    return _np.frombuffer(data, dtype)


def scalar(dtype, obj=_np._NoValue):
    """a NumPy number from its bytes"""
    if obj is _np._NoValue:
        return _np.zeros((), dtype)[()]
    if dtype.kind == "O":
        return obj
    if isinstance(obj, str):
        obj = obj.encode("latin1")  # (a pickle of Python 2)
    if len(obj) != dtype.itemsize:
        raise ValueError("initialization string is too small" if len(obj) < dtype.itemsize else "buffer is larger than required")
    return _from_bytes(obj, dtype)[0]


def _reduce(a):
    kind = a.dtype.kind
    f = a.flags.f_contiguous and not a.flags.c_contiguous
    data = a.ravel("F" if f else "C").tolist() if kind == "O" else a.tobytes("F" if f else "C")
    return _reconstruct, (_np.ndarray, (0,), b"b"), (1, a.shape, a.dtype, f, data)


def _reduce_ex(a, protocol):
    # (protocol 5 for a contiguous array of numbers or text: its memory itself, a bytearray where it may be written)
    flags = a.flags
    if protocol < 5 or a.dtype.kind == "O" or not flags.forc:
        return _reduce(a)
    from numpy._core.numeric import _frombuffer
    order = "C" if flags.c_contiguous else "F"
    data = a.tobytes(order)
    return _frombuffer, (bytearray(data) if flags.writeable else data, a.dtype, a.shape, order)


def _setstate(a, state):
    if not isinstance(state, tuple) or len(state) not in (4, 5):
        raise TypeError("__setstate__() takes a state of 5 items")
    version, shape, dtype, f, data = state if len(state) == 5 else (0,) + state
    if version != 1:
        raise ValueError("can't handle version %s of numpy.ndarray pickle" % (version,))
    order = "F" if f else "C"
    if dtype.kind == "O":
        if not isinstance(data, list):
            raise TypeError("object pickle not returning list")
        r = _np.empty(len(data), dtype)
        for i, x in enumerate(data):
            r[i] = x
    else:
        if isinstance(data, str):
            data = data.encode("latin1")  # (a pickle of Python 2)
        n = _np._math.prod(shape)
        if len(data) != n * dtype.itemsize:
            raise ValueError("buffer size does not match array size")
        r = _from_bytes(data, dtype)
    _np._np.become(a, r.reshape(shape, order=order).copy(order))  # (its own memory, writable)


def _dtype_reduce(dt):
    kind, code = dt.kind, dt.str
    text = kind == "U"
    size, align, flags = (dt.itemsize, 4, 8) if text else (-1, -1, 63 if kind == "O" else 0)
    # (a byte-swapped type names its order at once: a dtype here is one object, which no state changes)
    name = "O8" if kind == "O" else code if code[0] == ">" else code[1:]
    return _np.dtype, (name, False, True), (3, "|" if kind == "O" else code[0], None, None, None, size, align, flags)


def _dtype_setstate(dt, state):
    if state[0] in (3, 4, 5) and state[1] == ">" and dt.isnative and dt.itemsize > 1:
        raise NotImplementedError("unpickling a byte-swapped dtype (%s) made by NumPy itself is not supported yet: "
                                  "a.astype(a.dtype.newbyteorder('=')) before pickling it" % dt.newbyteorder(">").str)
    if state[2] is not None or state[3] is not None or state[4] is not None:
        raise NotImplementedError("unpickling a structured dtype is not supported yet")


for _f in (_reconstruct, scalar):
    _f.__module__ = "numpy._core.multiarray"
_reconstruct, scalar = _np._as_builtin(_reconstruct, __name__), _np._as_builtin(scalar, __name__)
del _f
