"""MATLAB array predicates, bit reinterpretation and symmetric difference."""

import math as _math

import numpy as np

import _matlab as _m
import _matlab_sets
from _matlab import (Cell, Char, Sparse, Str, StrArr, _arr, _bi, _box, _bs, _dims, _err, _int_arg,
    _isnumlike, _istext, _text, class_, isequaln_, isnan_, sort_)


@_bs("anynan")
def anynan_(x):
    if type(x) is Sparse:
        x = x.pr
    if getattr(x, "mclass", None) in ("duration", "calendarDuration"):
        return bool(np.any(np.isnan(x.a)))
    if not _isnumlike(x):
        raise _m._optype("anynan", x)
    return bool(np.any(isnan_(x)))


def _ordinals(x):
    """x as a numeric array in its own order, NaN where an element is missing: text by its rank, dates and durations
    by their milliseconds"""
    if type(x) in (Cell, StrArr, Str):
        texts = [x.s] if type(x) is Str else list(x.a)
        if type(x) is Cell:
            if any(type(t) is not Char for t in texts):
                raise _err("issorted: a cell array's elements must be character vectors.")
            texts = [_text(t) for t in texts]
        rank = {t: float(i) for i, t in enumerate(sorted(set(texts) - {None}))}
        a, shape = np.array([rank.get(t, _math.nan) for t in texts], dtype=np.float64), _dims(x)
    elif getattr(x, "mclass", None) in ("datetime", "duration"):
        a, shape = x.a, x.shape
    elif _isnumlike(x):
        return _arr(x)
    else:
        raise _m._optype("issorted", x)
    return a.reshape(_m._stored(shape))


def _missing(a):
    return np.isnan(a.real) | np.isnan(a.imag) if a.dtype.kind == "c" else np.isnan(a.astype(np.float64))


_DIRECTIONS = ("ascend", "descend", "monotonic", "strictascend", "strictdescend", "strictmonotonic")


@_bs("issorted")
def issorted_(x, *args):
    dim, direction, rows, opts = None, "ascend", False, []
    args = list(args)
    while args:
        arg = args.pop(0)
        if not _istext(arg):
            dim = _int_arg(arg, "dimension")
            if dim < 1:
                raise _err("issorted: dimension must be a positive integer.")
            continue
        word = _text(arg).lower()
        if word in _DIRECTIONS:
            direction = word
        elif word == "rows":
            rows = True
        elif word in ("missingplacement", "comparisonmethod") and args:
            opts += [arg, args.pop(0)]
        else:
            raise _err("issorted: the option '%s' is not supported in Sagebrush." % _text(arg))
    a = _ordinals(x)
    if rows:
        if type(x) is Cell or a.ndim != 2 or a.dtype.kind == "c" or dim is not None or opts or direction != "ascend":
            raise _err("issorted: 'rows' is supported in Sagebrush for real or text matrices in ascending order only.")
        return isequaln_(_box(a), _m.sortrows_(1, _box(a)))
    if dim is None:
        dim = _m._default_dim(_dims(x))
    strict = direction.startswith("strict")
    gone = _missing(a)
    if strict and np.any(gone):
        return False
    if dim > a.ndim or a.size == 0:
        return True
    axis = a.ndim - dim
    if strict:
        lo, hi = [slice(None)] * a.ndim, [slice(None)] * a.ndim
        lo[axis], hi[axis] = slice(None, -1), slice(1, None)
        ties = a[tuple(lo)] == a[tuple(hi)]

    def ordered(way):
        # (whether each slice along dim is in this order)
        s = _arr(sort_(1, _box(a), float(dim), *opts, Char(way)))
        return np.all((a == s) | (gone & _missing(s)), axis=axis)
    way = direction[len("strict"):] if strict else direction
    if strict and np.any(ties):
        return False
    if way != "monotonic":
        return bool(np.all(ordered(way)))
    up, down = ordered("ascend"), ordered("descend")
    if np.all(up) or np.all(down):
        return True
    if np.all(up | down):
        raise _err("issorted: '%s' for slices sorted in different directions is not supported in Sagebrush yet." % direction)
    return False


@_bs("typecast")
def typecast_(x, newtype, prototype=None):
    """Reinterpret the bytes of a full vector, retaining its orientation."""
    if type(x) is Sparse or not _isnumlike(x) or not (_m._isvec(x) or _dims(x) == (0, 0)):
        raise _err("typecast: X must be a full numeric, logical or character vector.")
    cls = _text(newtype).lower()
    if prototype is not None:
        if cls != "like" or not _isnumlike(prototype) or type(prototype) is Sparse or not _m._isvec(prototype):
            raise _err("typecast: expected 'like' and a full numeric, logical or character prototype.")
        cls = class_(prototype)
    if cls in _m._INTS:
        dtype = _m._INTS[cls][0]
    elif cls in ("single", "double"):
        dtype = np.float32 if cls == "single" else np.float64
        if prototype is not None and _arr(prototype).dtype.kind == "c":
            dtype = np.complex64 if cls == "single" else np.complex128
    elif cls in ("char", "logical"):
        dtype = np.uint16 if cls == "char" else bool
    else:
        raise _err("typecast: invalid output type.")
    a = _arr(x)
    _m._admit_bytes(a.size * a.dtype.itemsize * 4, "typecast")
    if type(x) is Char:
        if np.any(a > 65535):
            raise _err("typecast: characters beyond the BMP are not supported in Sagebrush yet.")
        a = a.astype(np.uint16)
    raw = np.ascontiguousarray(a).tobytes()
    if len(raw) % np.dtype(dtype).itemsize:
        raise _err("typecast: the number of input bytes must be a multiple of the output element size.")
    if cls in ("uint64", "int64"):
        for i in range(0, len(raw), 8):
            value = int.from_bytes(raw[i:i + 8], "little", signed=cls == "int64")
            if float(value) != value:
                raise _err("typecast: inexact 64-bit integers are not supported in Sagebrush yet.")
    if cls == "logical" and any(b > 1 for b in raw):
        raise _err("typecast: bytes other than 0 and 1 as logical are not supported in Sagebrush yet.")
    out = np.frombuffer(raw, dtype=dtype).copy()
    shape = a.shape if not raw else (out.size, 1) if _dims(x)[0] == 1 else (1, out.size)
    out = out.reshape(shape)
    return Char(out) if cls == "char" else _box(out) if cls == "double" else out


@_bi("setxor")
def setxor_(nargout, a, b, *opts):
    if any(_istext(o) and _text(o).lower() == "rows" for o in opts):
        if any(type(x) in (Str, StrArr, Cell) or _arr(x).dtype.kind == "c" for x in (a, b)):
            raise _err("setxor: 'rows' for text containers or complex data is not supported in Sagebrush yet.")
        if _dims(a)[1] != _dims(b)[1]:
            raise _err("setxor: 'rows' requires matrices with the same number of columns.")
    return _matlab_sets._setfn(nargout, "setxor", a, b, opts)


@_bs("height")
def height_(x):
    return _m.size_(1, x, 1.0)


@_bs("width")
def width_(x):
    return _m.size_(1, x, 2.0)


_m._lazy_loaded("_matlab_arrays")
