"""MATLAB array predicates, bit reinterpretation, sorted rows, symmetric difference, repelem and the grids."""

import math as _math

import numpy as np

import _matlab as _m
import _matlab_sets
from _matlab import (Cell, Char, Sparse, Str, StrArr, _arr, _bi, _box, _bs, _ckeys, _dims, _err, _int_arg,
    _isnumlike, _istext, _mat_kept, _stable_order, _strarr, _strings_of, _text, _unmat_like, _utf16_key, class_, cp,
    isequaln_, isnan_, isvector_, sort_)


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
        return isequaln_(_box(a), sortrows_(1, _box(a)))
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


@_bs("repelem")
def repelem_(x, *args):
    """repelem as documented: repelem(v, n) repeats each element of the
    scalar or vector v n times, or v(k) n(k) times for a vector n as long as
    v (the result oriented as v, a row for a scalar); repelem(A, r1, ..., rN)
    repeats the elements of A along dimension k r_k times each, r_k a scalar
    or one count per index of that dimension"""
    if type(x) is _m.Obj or type(x) is _m.ObjArr:
        _m._cd().guard(x.cls, "subsref")  # (here, not in _matlab_classdef's _PICKING: this module is loaded late)
        x = _m.ObjArr(x.cls, [x], (1, 1)) if type(x) is _m.Obj else x
    if not args:
        raise _err("Not enough input arguments.")
    if type(x) is Str:
        x = StrArr([x.s], (1, 1))
    t = type(x)
    d = list(_dims(x))

    def counts(v, size):
        # (integer-valued numeric scalars or vectors, as documented: not
        # char, logical or a matrix)
        if class_(v) not in ("double", "single") and class_(v) not in _m._INTS:
            raise _err("Replication factors must be numeric.")
        if not (_m._numel(v) == 1 or _m._isvec(v)):
            raise _err("Replication factors must be scalars or vectors.")
        c = _m._farr(v).reshape(-1)
        if c.dtype.kind == "c" or not np.all(np.isfinite(c)) or np.any(c < 0) or np.any(c != np.floor(c)):
            raise _err("Replication factors must be nonnegative integers.")
        c = [int(e) for e in c]
        if len(c) == 1:
            return c * size
        if len(c) != size:
            raise _err("A vector of replication factors must have one for each element along its dimension.")
        return c
    if len(args) == 1:
        if not (_m._isvec(x) or _m._numel(x) <= 1):
            raise _err("For two input arguments, the first must be a scalar or a vector.")
        n = _m._numel(x)
        idx = np.repeat(np.arange(n, dtype=np.int64), counts(args[0], n))
        col = len(d) == 2 and d[1] == 1 and d[0] != 1
        shape = (idx.size, 1) if col else (1, idx.size)
    else:
        nd = max(len(d), len(args))
        d = d + [1] * (nd - len(d))
        idx = np.arange(int(np.prod(d)), dtype=np.int64).reshape(tuple(reversed(d)))
        for k in range(nd):
            idx = np.repeat(idx, counts(args[k] if k < len(args) else 1, d[k]), axis=nd - 1 - k)
        shape = tuple(reversed(idx.shape))
    flat = idx.reshape(-1)
    if t is _m.ObjArr:
        _m._cd().admit_copies(x, flat)
    if t is Cell or t is _m.Struct or t is StrArr or t is _m.ObjArr:
        return x._like([_m.cp(x.a[int(k)]) for k in flat], shape)
    out = _arr(x).reshape(-1)[flat].reshape(tuple(reversed(shape)))
    out = _m._canon(_m._contig(out))
    return Char(out) if t is Char else _box(out)


def _grid_vector(v):
    """a grid vector's elements, as they are stored in the classes a grid keeps, single and the integers, else as double"""
    return (_arr(v) if class_(v) == "single" or class_(v) in _m._INTS else _m._farr(v)).reshape(-1)


@_bi("meshgrid")
def meshgrid_n(nargout, x, y=None, z=None):
    # (each grid is copies of its own coordinate vector, so of that vector's class, single or
    # an integer class, as MathWorks' meshgrid page has it: meshgrid(uint8(255)) + 1 saturates)
    if nargout > 2 and y is not None and z is None:
        # (the page's three-output forms are meshgrid(x) and meshgrid(x, y, z))
        raise _err("Not enough input arguments.", "MATLAB:minrhs")
    y = y if y is not None else x
    xv, yv = _grid_vector(x), _grid_vector(y)
    if nargout <= 2 and z is None:
        X = _m._unmat(np.tile(xv.reshape((1, -1)), (yv.size, 1)))
        Y = _m._unmat(np.tile(yv.reshape((-1, 1)), (1, xv.size)))
        return X if nargout <= 1 else [X, Y]
    z = z if z is not None else x
    zv = _grid_vector(z)
    # MATLAB size: numel(y)-by-numel(x)-by-numel(z); stored with the axes reversed
    shape = (zv.size, xv.size, yv.size)
    X = np.broadcast_to(xv.reshape((1, -1, 1)), shape)
    Y = np.broadcast_to(yv.reshape((1, 1, -1)), shape)
    Z = np.broadcast_to(zv.reshape((-1, 1, 1)), shape)
    return [_box(np.array(X)), _box(np.array(Y)), _box(np.array(Z))][:max(1, nargout)]


@_bi("ndgrid")
def ndgrid_(nargout, *vs):
    """[X1,...,Xn] = ndgrid(x1,...,xn): Xk varies along dimension k (one vector: used n times)"""
    if not vs:
        raise _err("Not enough input arguments.")
    # (each grid is copies of its own vector, so of that vector's class, as meshgrid's)
    if len(vs) == 1:
        if nargout <= 1:
            # (one grid vector and one output: a 1-D grid, numel(x1)-by-1)
            return _m._unmat(_grid_vector(vs[0]).reshape((-1, 1)))
        vs = vs * nargout
    vecs = [_grid_vector(v) for v in vs]
    if len(vecs) == 2:
        xv, yv = vecs
        X = np.tile(xv.reshape((-1, 1)), (1, yv.size))
        Y = np.tile(yv.reshape((1, -1)), (xv.size, 1))
        return _m._unmat(X) if nargout <= 1 else [_m._unmat(X), _m._unmat(Y)]
    dims = [v.size for v in vecs]
    nd = len(dims)
    shape = tuple(reversed(dims))
    out = []
    for k, v in enumerate(vecs):
        # (MATLAB's dimension k is the stored array's axis nd-1-k)
        ax = nd - 1 - k
        a = v.reshape(tuple(dims[k] if i == ax else 1 for i in range(nd)))
        out.append(_box(np.tile(a, tuple(1 if i == ax else shape[i] for i in range(nd)))))
    return out[0] if nargout <= 1 else out[:nargout]


class _text_rows:
    """the rows of a 2-D string array, or of a cell column of character vectors, as lists of _utf16_key's keys"""

    def __init__(self, name, x):
        d = tuple(_dims(x))
        if len(d) != 2 or type(x) is Cell and (d[1] != 1 or not all(type(e) is Char for e in x.a)):
            raise _err("%s: expected a matrix, a 2-D string array or a cell column of character vectors." % name)
        vals = [_text(e) for e in x.a] if type(x) is Cell else list(x.a) if type(x) is StrArr else [x.s]
        vals = [_utf16_key(v) for v in vals]
        self.shape = d
        self.rows = [[vals[i + j * d[0]] for j in range(d[1])] for i in range(d[0])]


@_bi("sortrows")
def sortrows_(nargout, x, col=None, direction=None, *opts):
    text = type(x) in (Cell, StrArr, Str)
    M = _text_rows("sortrows", x) if text else _mat_kept(x)
    place = by = None
    if opts or direction is not None and any(_istext(a) and _text(a).lower() not in ("ascend", "descend") for a in (col, direction)):
        import _matlab_numeric_more as more
        col, direction, place, by = more.sortrows_options(x, [col, direction, *opts])
    if _istext(col) or type(col) in (StrArr, Cell):
        if direction is not None:
            raise _err("sortrows: the column indices must come before the direction.")
        direction, col = col, None
    if col is None:
        cols = list(range(1, M.shape[1] + 1))
    else:
        v = _arr(col).reshape(-1)
        if (not isvector_(col) or v.dtype.kind == "c"
                or not all(0 < abs(float(c)) <= M.shape[1] and c == int(c) for c in v)):
            raise _err("sortrows: expected a vector of nonzero integer column indices within the matrix.")
        cols = [int(c) for c in v]
    if direction is not None:
        # (an explicit direction overrides the signs of the column indices)
        if type(direction) is Cell:
            dirs = [_text(d) for d in direction.a]
        else:
            dirs = _strings_of(direction)
        if any(d is None or d.lower() not in ("ascend", "descend") for d in dirs):
            raise _err("sortrows: direction must be 'ascend' or 'descend'.")
        if _istext(direction):
            dirs *= len(cols)
        if len(dirs) != len(cols):
            raise _err("sortrows: expected 'ascend' or 'descend' for each sort column.")
        cols = [-abs(c) if d.lower() == "descend" else abs(c) for c, d in zip(cols, dirs)]
    # (stable passes, the last sort column first, through argsort's radix path; each key as sort orders it:
    # NaN after every number, first when descending, NaNs equal so later columns decide; complex by magnitude,
    # then phase angle; ties in their original order)
    if text:
        idx = list(range(M.shape[0]))
        for c in reversed(cols):
            j = abs(c) - 1
            lost = [i for i in idx if M.rows[i][j] is None]
            idx = sorted((i for i in idx if M.rows[i][j] is not None), key=lambda i: M.rows[i][j], reverse=c < 0)
            idx = lost + idx if (place == "first" if place else c < 0) else idx + lost
        nr = M.shape[0]
        vals = x.a if type(x) is not Str else [x.s]
        new = [cp(vals[i + j * nr]) for j in range(M.shape[1]) for i in idx]
        out = Cell(new, M.shape) if type(x) is Cell else _strarr(new, M.shape)
        return out if nargout <= 1 else [out, (np.array(idx, dtype=np.float64) + 1).reshape((1, -1))]
    idx = np.arange(M.shape[0], dtype=np.intp)
    keys = by or (_ckeys() if M.dtype.kind == "c" else (lambda v: v,))
    for c in reversed(cols if M.shape[0] else ()):
        j = abs(c) - 1
        for key in keys:
            idx = idx[_stable_order(key(M[idx, j]), c < 0)]
        if place and M.dtype.kind in "fc":
            idx = idx[_stable_order(np.isnan(M[idx, j]).astype(np.float64), place == "first")]
    out = _unmat_like(M[idx], x)
    if nargout <= 1:
        return out
    return [out, (idx + 1).astype(np.float64).reshape((1, -1))]


_m._lazy_loaded("_matlab_arrays")
