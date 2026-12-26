"""What files_hdf5.py (h5read, h5write, ...) and files_hdf5lib.py (H5F, H5D, ...) share: MATLAB values to and from HDF5's
elements, by the tables "Map Between HDF5 Data Types and MATLAB Data Types" of MathWorks' pages on importing and
exporting HDF5 files.

HDF5 lists dimensions slowest first and MATLAB fastest first.  lib/_matlab.py keeps an array with its axes reversed, so an
array's storage has HDF5's shape already, and no data is transposed.
"""

import struct as _struct

import numpy as np

import _matlab as _m
import _matlab_fn as _fn
import _matlab_hdf5 as h5
from _matlab import Cell, Char, Str, StrArr, Struct, _err
from _matlab_hdf5 import (ARRAY, BITFIELD, COMPOUND, ENUM, F16, F32, F64, FLOAT, INT, OPAQUE, REFERENCE, STRING, VLEN,
                          H5Error)


def bi(*names):
    """_matlab_fn's bi, with what the file module finds wrong told as a MATLAB error"""
    def deco(f):
        def g(nargout, *args):
            try:
                try:
                    return f(nargout, *args)
                finally:
                    h5.settle()
            except H5Error as e:
                raise _err("%s: %s" % (names[0], e) if len(names) == 1 else str(e))
            except (_struct.error, IndexError):
                raise _err("%s: the file is damaged, or not as the HDF5 format describes." % names[0])
        g.__doc__ = f.__doc__
        g.__module__ = f.__module__
        _fn._register(names, g, _m._arity(f, 1), False)
        return f
    return deco


def outs(nargout, *vals):
    """a function's outputs, as many as are asked for"""
    return vals[0] if nargout <= 1 else list(vals[:nargout])


# ------------------------------------------------------------------ files


def is_url(name):
    return "://" in name


def find_file(v):
    """the existing file a function names: as given, or on the search path"""
    name = _m._text(v, "for the file name")
    if is_url(name):
        raise _err("Reading or writing HDF5 files over the network is not supported in Sagebrush: download the file first.")
    p = _m._data_file(name)
    if p is None:
        raise _err("Unable to find file or directory '%s'." % name)
    return p


def acquire(path, write=False, create=False):
    if (write or create) and _m._latex[0]:
        raise _err("Code in a LaTeX document can't write files. It works in a .m file or a notebook.")
    return h5.acquire(path, write, create)


class opened:
    """with opened(path) as f: the file, closed at the end"""

    def __init__(self, path, write=False, create=False):
        self.f = acquire(path, write, create)

    def __enter__(self):
        return self.f

    def __exit__(self, *a):
        h5.release(self.f)


# ------------------------------------------------------------------ numbers and shapes


def reals(v, what):
    """a real numeric or logical vector's values as Python floats"""
    if type(v) in (Char, Str) or not _m._isnumlike(v):
        raise _err("%s must be numeric." % what)
    a = _m._arr(v)
    if a.dtype.kind == "c":
        raise _err("%s must be real." % what)
    return [float(x) for x in a.reshape(-1).tolist()]


def whole(v, what, least=None, inf=False):
    """a vector of whole numbers: ints, and None for Inf where that may be"""
    out = []
    for x in reals(v, what):
        if inf and x == float("inf"):
            out.append(None)
        elif x != x or x in (float("inf"), float("-inf")) or x != int(x) or least is not None and x < least:
            raise _err("%s must be %s." % (what, "whole numbers" if least is None else
                                          ("positive whole numbers" if least == 1 else "nonnegative whole numbers") + (" or Inf" if inf else "")))
        else:
            out.append(int(x))
    return out


def row(xs):
    """a row vector of doubles"""
    if not len(xs):
        return np.zeros((0, 0))
    return _m._box(np.array([float(x) for x in xs]).reshape((-1, 1)))


def stored(shape):
    """HDF5's dimensions as the storage shape of a MATLAB array: one dimension is a column"""
    shape = tuple(shape)
    return (1, 1) if not shape else (1, shape[0]) if len(shape) == 1 else shape


def msize(shape):
    """HDF5's dimensions as MATLAB's size: one dimension is a column"""
    return tuple(reversed(stored(shape)))


# ------------------------------------------------------------------ reading


_NATIVE = {INT: "iu", FLOAT: "f"}


def dtype_of(t):
    """the numpy dtype whose values an integer or floating-point type's are"""
    if t.offset == 0 and t.prec == 8 * t.size and t.order in ("<", ">"):
        if t.cls in (INT, BITFIELD) and t.size in (1, 2, 4, 8):
            return np.dtype((t.order if t.size > 1 else "|") + ("i" if t.signed else "u") + str(t.size))
        if t.cls == FLOAT and t.norm == 2 and (t.size, t.fl) in ((8, F64), (4, F32)):
            return np.dtype(t.order + "f" + str(t.size))
    raise _err("Numbers stored as this HDF5 type (%d bytes, %d of its bits used) are not supported in Sagebrush." % (t.size, t.prec))


def numbers(t, raw):
    """an integer or floating-point type's elements as a flat array of the MATLAB class's dtype"""
    if t.cls == FLOAT and t.fl == F16 and t.prec == 16 and t.order in ("<", ">"):
        u = np.frombuffer(raw, dtype=t.order + "u2").astype(np.float64)
        s, u = np.floor(u / 32768), u % 32768
        e, m = np.floor(u / 1024), u % 1024
        x = np.where(e == 0, m * 2.0 ** -24, (1 + m / 1024) * 2.0 ** (e - 15))
        x = np.where(e == 31, np.where(m == 0, np.inf, np.nan), x)
        return np.where(s == 1, -x, x).astype(np.float32)
    dt = dtype_of(t)
    try:
        a = np.frombuffer(raw, dtype=dt)
        return a.astype(dt.newbyteorder("=")) if t.order == ">" else a
    except NotImplementedError:
        raise _err("64-bit integers beyond 2^53 in magnitude are not supported: Sagebrush's 64-bit integers are not exact there.")


def text_of(raw, t):
    """a stored string, up to its end: padding isn't part of it"""
    if t.strpad == 0 or t.cls == VLEN:
        raw = raw.split(b"\0")[0]
    else:
        raw = raw.rstrip(b"\0" if t.strpad == 1 else b" ")
    try:
        return raw.decode("utf-8")
    except UnicodeDecodeError:
        return raw.decode("latin-1")


def split(raw, n):
    return [raw[i:i + n] for i in range(0, len(raw), n)]


def strings(f, t, raw):
    return [text_of(f.vlen_get(e) if t.cls == VLEN else e, t) for e in split(raw, t.size)]


def is_text(t):
    return t.cls == STRING or t.cls == VLEN and t.vstr


def to_matlab(f, t, raw, shape, low=False):
    """the elements raw of datatype t, in an extent of HDF5's dimensions shape, as a MATLAB value (low: as the H5D and H5A
    functions give it, not h5read)"""
    n = h5._prod(shape)
    if t.cls in (INT, FLOAT):
        return _m._box(np.array(numbers(t, raw).reshape(stored(shape))))
    if t.cls == BITFIELD:
        if t.size == 1:
            return _m._box(np.array(np.frombuffer(raw, dtype=np.uint8).reshape(stored(shape))))
        raise _err("HDF5 bit fields of more than 8 bits are not supported in Sagebrush.")
    if is_text(t):
        if low:
            raise _err("Reading strings with H5D.read or H5A.read is not supported in Sagebrush: use h5read or h5readatt.")
        return _m._strarr(strings(f, t, raw), msize(shape)) if n else StrArr([], msize(shape))
    if t.cls == ENUM:
        if low:
            return to_matlab(f, t.base, raw, shape)
        names = dict(zip(t.values, t.names))
        out = []
        for e in split(raw, t.size):
            if e not in names:
                raise _err("An element has a value that its enumeration doesn't name.")
            out.append(Char(names[e]))
        return Cell(out, msize(shape))
    if t.cls == OPAQUE:
        if low:
            return _m._box(np.array(np.frombuffer(raw, dtype=np.uint8).reshape(stored(tuple(shape) + (t.size,)))))
        return Cell([_m._box(np.array(np.frombuffer(e, dtype=np.uint8).reshape((1, t.size)))) for e in split(raw, t.size)], msize(shape))
    if t.cls == REFERENCE:
        if low:
            return _m._box(np.array(np.frombuffer(raw, dtype=np.uint8).reshape(stored(tuple(shape) + (t.size,)))))
        if t.ref:
            raise _err("Reading the data that region references point to is not supported in Sagebrush.")
        return Cell([_referenced(f, e) for e in split(raw, t.size)], msize(shape))
    if t.cls == COMPOUND:
        a = np.frombuffer(raw, dtype=np.uint8).reshape((n, t.size))
        d = {name: to_matlab(f, m, np.array(a[:, o:o + m.size]).tobytes(), shape, low) for name, o, m in t.members}
        return Struct([d], (1, 1), list(d))
    if t.cls == ARRAY:
        return to_matlab(f, t.base, raw, tuple(shape) + t.dims, low)
    if t.cls == VLEN:
        es = t.base.size
        parts = [f.vlen_get(e, es) for e in split(raw, t.size)]
        return Cell([to_matlab(f, t.base, p, (len(p) // es,), low) if p else np.zeros((0, 0)) for p in parts], msize(shape))
    raise _err("Data of the HDF5 class %s is not supported in Sagebrush." % h5.CLASS_NAMES[t.cls])


def _referenced(f, e):
    addr = int.from_bytes(e[:f.so], "little")
    if addr in (0, f.undef):
        return np.zeros((0, 0))
    o = f.object(addr)
    if o.kind != "dataset":
        raise _err("Reading a reference to a group or a named datatype is not supported in Sagebrush.")
    if o.type.detect(REFERENCE):
        raise _err("Reading references to datasets that hold references is not supported in Sagebrush.")
    return read_all(f, o)


def empty_of(t):
    """the value of a null dataspace"""
    return StrArr([], (0, 0)) if is_text(t) else np.zeros((0, 0))


def read_all(f, o, low=False):
    sp = o.space
    if sp.dims is None:
        return empty_of(o.type)
    sh = sp.shape()
    return to_matlab(f, o.type, o.read_box((0,) * len(sh), sh).tobytes(), sp.dims, low)


# ------------------------------------------------------------------ writing


_CLASS_TYPES = {"double": lambda: h5.float_type(8), "single": lambda: h5.float_type(4)}
for _n, _s in ((8, 1), (16, 2), (32, 4), (64, 8)):
    _CLASS_TYPES["int%d" % _n] = lambda s=_s: h5.int_type(s, True)
    _CLASS_TYPES["uint%d" % _n] = lambda s=_s: h5.int_type(s, False)


def class_type(name):
    """the file type of a MATLAB numeric class: little-endian"""
    f = _CLASS_TYPES.get(name)
    return f() if f else None


def numeric(v, what="The data"):
    """a real numeric MATLAB value's array"""
    t = type(v)
    if t is bool or t is np.ndarray and v.dtype.kind == "b":
        raise _err("%s is logical, which has no HDF5 type in Sagebrush: convert it, for example with uint8." % what)
    if t is _m.Sparse:
        raise _err("%s must not be sparse." % what)
    if t in (Char, Str, StrArr) or not _m._isnumlike(v):
        raise _err("%s must be numeric for this dataset or attribute, not %s." % (what, _m.class_(v)))
    a = _m._arr(v)
    if a.dtype.kind == "c":
        raise _err("%s is complex, which HDF5 has no type for: write its real and imaginary parts." % what)
    return a


def pack_numbers(t, a):
    """numbers as elements of an integer or floating-point type, by HDF5's conversion rules: to an integer the fraction is
    dropped, and what doesn't fit becomes the nearest value that does"""
    dt = dtype_of(t)
    a = a.reshape(-1)
    if t.cls != FLOAT:
        lo, hi = (-2 ** (8 * t.size - 1), 2 ** (8 * t.size - 1) - 1) if t.signed else (0, 2 ** (8 * t.size) - 1)
        if a.dtype.kind == "f":
            if np.any(a != a):
                raise _err("NaN can't be written as an integer.")
            a = np.trunc(a.astype(np.float64))
        if a.size and (a.min() < lo or a.max() > hi):
            a = np.clip(a.astype(np.float64), lo, hi)
        try:
            return a.astype(dt).tobytes()
        except (NotImplementedError, OverflowError):
            raise _err("64-bit integers beyond 2^53 in magnitude are not supported: Sagebrush's 64-bit integers are not exact there.")
    return a.astype(dt).tobytes()


def texts(v):
    """the strings of a string array, a cell array of text or a char row"""
    t = type(v)
    if t is Char:
        return [v.text()] if len(v.rows()) <= 1 else v.rows()
    if t is Str:
        out = [v.s]
    elif t is StrArr:
        out = list(v.a)
    elif t is Cell and all(_m._istext(x) for x in v.a):
        out = [_m._text(x) for x in v.a]
    else:
        raise _err("The data must be text for this dataset or attribute, not %s." % _m.class_(v))
    if None in out:
        raise _err("A missing string can't be written to an HDF5 file.")
    return out


def pack_text(f, t, items):
    items = [s.encode("utf-8", "surrogatepass") for s in items]
    if t.cls == VLEN:
        return f.vlen_put(items)
    room = t.size - (1 if t.strpad == 0 and t.size > 1 else 0)
    for b in items:
        if len(b) > t.size:
            raise _err("A string of %d bytes doesn't fit into the %d of this HDF5 type." % (len(b), room))
    return b"".join([b + (b" " if t.strpad == 2 else b"\0") * (t.size - len(b)) for b in items])


def from_matlab(f, t, v, n):
    """a MATLAB value as n elements of the datatype t"""
    if t.cls in (INT, FLOAT, BITFIELD) or t.cls == ENUM:
        r = pack_numbers(t.base if t.cls == ENUM else t, numeric(v))
    elif is_text(t):
        if type(v) is Char and t.cls == STRING and v.a.size == n * t.size and n > 1:
            # (one string a column)
            r = bytes(_codes(v))
        else:
            r = pack_text(f, t, texts(v))
    elif t.cls in (OPAQUE, REFERENCE):
        a = numeric(v)
        if a.dtype != np.uint8:
            raise _err("The data for %s elements must be uint8." % ("opaque" if t.cls == OPAQUE else "reference"))
        r = np.array(a, order="C").tobytes()
    elif t.cls == COMPOUND:
        if type(v) is not Struct or len(v.a) != 1:
            raise _err("The data for a compound type must be a scalar structure.")
        if set(v.fields) != set(m[0] for m in t.members):
            raise _err("The structure's fields must be the members of the compound type.")
        a = np.zeros((n, t.size), dtype=np.uint8)
        for name, o, m in t.members:
            a[:, o:o + m.size] = np.frombuffer(from_matlab(f, m, v.a[0][name], n), dtype=np.uint8).reshape((n, m.size))
        r = a.tobytes()
    elif t.cls == ARRAY:
        r = from_matlab(f, t.base, v, n * h5._prod(t.dims))
    elif t.cls == VLEN:
        if type(v) is not Cell:
            raise _err("The data for a variable-length type must be a cell array.")
        r = f.vlen_put([from_matlab(f, t.base, x, _m._numel(x)) if _m._numel(x) else b"" for x in v.a], t.base.size)
    else:
        raise _err("Writing data of the HDF5 class %s is not supported in Sagebrush." % h5.CLASS_NAMES[t.cls])
    if len(r) != n * t.size:
        raise _err("The data has %g elements where the selection has %d." % (len(r) / t.size, n))
    return r


def _codes(v):
    c = [int(x) for x in v.a.reshape(-1).tolist()]
    if any(x > 127 for x in c):
        raise _err("Fixed-length strings from a char matrix must be ASCII.")
    return c


def elements(o, raw, shape):
    """raw bytes as the array write_box takes"""
    dt, k = h5.carrier(o.type)
    return np.frombuffer(raw, dtype=dt).reshape(tuple(shape) + ((k,) if k > 1 else ()))


# ------------------------------------------------------------------ names of types


_STR_PAD = ["H5T_STR_NULLTERM", "H5T_STR_NULLPAD", "H5T_STR_SPACEPAD"]
_CSETS = ["H5T_CSET_ASCII", "H5T_CSET_UTF8"]


def std_name(t):
    """the predefined file type equal to t, or None"""
    e = "BE" if t.order == ">" else "LE"
    if t.cls in (INT, BITFIELD) and t.size in (1, 2, 4, 8) and t.offset == 0 and t.prec == 8 * t.size:
        return "H5T_STD_%s%d%s" % ("B" if t.cls == BITFIELD else "I" if t.signed else "U", 8 * t.size, e)
    if t.cls == FLOAT and (t.size, t.fl) in ((8, F64), (4, F32), (2, F16)) and t.order in ("<", ">"):
        return "H5T_IEEE_F%d%s" % (8 * t.size, e)
    if t.cls == REFERENCE:
        return "H5T_STD_REF_DSETREG" if t.ref else "H5T_STD_REF_OBJ"
    return None


def matlab_class(t):
    """the class of a number's MATLAB value, or None"""
    if t.cls == FLOAT:
        return "double" if t.size == 8 else "single"
    return ("" if t.signed else "u") + "int%d" % (8 * t.size) if t.cls == INT else None
