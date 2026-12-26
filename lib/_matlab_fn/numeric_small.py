"""clip, mape, pow2, sech, csch, coth, hex2num and rats (lib/_matlab_fn/__init__.py: a file for each area, loaded at its
first call). Written from the functions' documentation pages; what they leave open is refused.
"""

import math as _math
import struct as _struct

import numpy as np

import _matlab as _m
from _matlab import _arr, _box, _dims, _err, _farr, _finish, _isnumlike, _istext, _numel, _text, class_, Cell, Char, Sparse, Str, StrArr
from _matlab_fn import bs

_FLOATS = ("double", "single")


def _full_floats(name, *vals, real=False):
    """refuse all but full double and single arrays (with real, the real ones)"""
    for v in vals:
        if not _isnumlike(v) or type(v) is Sparse or class_(v) not in _FLOATS:
            raise _err("%s: the inputs must be full double or single arrays, not %s." % (name, "sparse" if type(v) is Sparse else class_(v)))
        if real and _arr(v).dtype.kind == "c":
            raise _err("%s: the inputs must be real." % name)


# ------------------------------------------------------------------ clip

@bs("clip", sparse=True)
def clip_(X, lower, upper, *args):
    """clip(X, lower, upper): X with its values below lower made lower and those above upper made upper, of X's size and
    class; a bound is a scalar, a row (one for each column), a column (one for each row) or as large as X"""
    if args:
        raise _err("clip: name-value arguments are for tables, which are not supported in Sagebrush.")
    for v in (X, lower, upper):
        if not _isnumlike(v) or type(v) is Sparse or type(v) is Char:
            raise _err("clip of %s values is not supported in Sagebrush: X and its bounds must be full numeric or logical arrays."
                       % ("sparse" if type(v) is Sparse else class_(v)))
        if _arr(v).dtype.kind == "c":
            raise _err("clip: X and its bounds must be real.")
    cls, A = class_(X), _arr(X)
    V, bounds, dx = _farr(X), [], _dims(X)
    for v, what in ((lower, "lower"), (upper, "upper")):
        c, d = class_(v), _dims(v)
        if c != cls and c in _m._INTS and cls not in ("double", "logical") or c == "single" and cls in _m._INTS:
            raise _err("clip: %s bounds for %s values are not supported in Sagebrush; give them as double or %s." % (c, cls, cls))
        if len(d) > len(dx) or any(k not in (1, n) for k, n in zip(d, dx)):
            raise _err("clip: the %s bound must be a scalar, a row with an element for each column of X, a column with one for each row, or as large as X." % what)
        B = _farr(v)
        if np.any(np.isnan(B)):
            raise _err("clip: a NaN bound is not supported in Sagebrush; -Inf and Inf stand for no bound.")
        bounds.append((B, _arr(v)))
    if np.any(bounds[0][0] > bounds[1][0]):
        raise _err("clip: a lower bound is greater than its upper bound.")
    # (a NaN of X compares false with both: it stays)
    R = np.array(A)
    for (B, raw), out in zip(bounds, (V < bounds[0][0], V > bounds[1][0])):
        if not np.any(out):
            continue
        at = np.broadcast_to(raw, A.shape)[out]
        if cls not in _FLOATS:
            lo, hi = (0, 1) if cls == "logical" else _m._INTS[cls][1:]
            f = at.astype(np.float64)
            if np.any((f != np.floor(f)) | (f < lo) | (f > hi)):
                raise _err("clip: a bound that class %s doesn't have is not supported in Sagebrush." % cls)
        R[out] = at.astype(A.dtype)
    return _box(R)


# ------------------------------------------------------------------ mape

_m._REDUCE_FLAGS["mape"] = _m._NANFLAG + ("omitzero", "includezero")


def _mape_weights(W, dims, dim):
    """the weights as an array that broadcasts to the stored F - A, dims being the sizes of F, A and F - A"""
    _full_floats("mape", W, real=True)
    w, d = _farr(W), _dims(W)
    if np.any((w < 0) | np.isinf(w)):
        raise _err("mape: the weights must be nonnegative and finite.")
    if dim == "all" or type(dim) is list:
        raise _err("mape: Weights goes with one dimension, not with 'all' or a vector of dimensions.")
    if d == dims[2]:
        return w
    if _m._isvec(W):
        nd = len(dims[2])
        if _numel(W) == (dims[2][dim - 1] if dim <= nd else 1):
            return w.reshape([-1 if k == nd - dim else 1 for k in range(nd)])
    elif d in dims:
        return w
    raise _err("mape: Weights must be as large as F, A or F - A, or a vector as long as the dimension.")


@bs("mape", sparse=True)
def mape_(F, A, *args):
    """mape(F, A), with a dimension, vecdim, 'all', a missing-value flag, 'omitzero' and Weights=W: the (weighted) mean of
    100 abs((A - F)./A), F the forecast and A the actual values"""
    from _matlab_numeric_more import _weighted_spread
    _full_floats("mape", F, A)
    W = None
    if len(args) > 1 and _istext(args[-2]) and _text(args[-2]).lower() == "weights":
        args, W = args[:-2], args[-1]
    E = _m.minus(F, A)
    dim, flags = _m._dim_arg(args, _dims(E), "mape")
    for a, b in (("omitnan", "includenan"), ("omitzero", "includezero")):
        if a in flags and b in flags:
            raise _err("mape: '%s' and '%s' exclude each other." % (a, b))
    single = "single" in [class_(v) for v in (F, A) + (() if W is None else (W,))]
    f, a = _farr(F), _farr(A)
    with np.errstate(all="ignore"):
        R = np.abs(_farr(_m.rdivide(E, A)))
        P = 100 * R
        nan = np.isnan(f) | np.isnan(a)
        U = np.ones(R.shape)
        if W is not None:
            U = U * _mape_weights(W, (_dims(F), _dims(A), _dims(E)), dim)
            nan = nan | np.isnan(U)
        zero = np.broadcast_to(a == 0, R.shape)
        skip = np.zeros(R.shape, dtype=bool)
        if "omitnan" in flags:
            skip = skip | nan
        if "omitzero" in flags:
            if np.any(zero & nan & ~skip):
                raise _err("mape: a NaN where A is zero is not supported with 'omitzero' alone in Sagebrush: whether it is left out is not documented; add 'omitnan'.")
            # (and the values of A so small that the error is infinite)
            top = 3.4028234663852886e38 if class_(E) == "single" else _math.inf
            skip = skip | zero | np.isfinite(f) & np.isfinite(a) & ((P > top) | (P == _math.inf))
        if np.any((f == 0) & zero & ~skip):
            raise _err("mape: an element where F and A are both zero is not supported in Sagebrush: its error, 0/0, is not documented; 'omitzero' leaves it out.")
    # (the elements left out are marked by -1, which no error is, so that they are found again in whatever shape
    # _reduce gives the array; the weights go with one dimension, where it keeps the shape)
    P = np.where(skip, -1.0, P)
    w = np.where(skip, 0.0, U)

    def mean(P, ax):
        if P.shape[ax] == 0:
            return _m._nanfull(P, ax)
        u = np.where(P == -1, 0.0, w.reshape(P.shape) if W is not None else 1.0)
        return _weighted_spread(np.where(P == -1, 0.0, P), u, ax, "mean")
    return _m._reduce(_box(P), args, mean, "mape", empty_value=_math.nan, out_cls="single" if single else "double")


# ------------------------------------------------------------------ pow2

_POWERS = []


def _scaled(X, k):
    """X times 2^k for an array k of whole numbers, rounded once, as C's ldexp"""
    if not _POWERS:
        _POWERS.append(np.array([_math.ldexp(1.0, i) for i in range(-1074, 1024)]))
    p = _POWERS[0]
    # (2^-1074 last: before it a product is exact, or so small that the result is 0 whatever its digits)
    k = np.clip(k, -2148, 2100).astype(np.int64)
    a = np.clip(k, -1074, 1023)
    b = np.clip(k - a, -1074, 1023)
    return X * p[b + 1074] * p[k - a - b + 1074] * p[a + 1074]


@bs("pow2", sparse=True)
def pow2_(X, E=None):
    """pow2(E): 2.^E; pow2(X, E): X.*2.^fix(E), for X and E of one size, by adding to the exponents of X"""
    if E is None:
        _full_floats("pow2", X, real=True)
        return _m._B["power"].call(1, [2.0, X])
    _full_floats("pow2", X, E, real=True)
    if _dims(X) != _dims(E):
        raise _err("pow2: X and E must have the same size.")
    x, e = _farr(X), np.trunc(_farr(E))
    fin = np.isfinite(e)
    with np.errstate(all="ignore"):
        r = _scaled(x, np.where(fin, e, 0.0))
        if not np.all(fin):
            r = np.where(fin, r, x * np.where(e == -_math.inf, 0.0, e))
        return _finish(r, "single" if "single" in (class_(X), class_(E)) else "double")


# ------------------------------------------------------------------ sech, csch, coth

def _hyperbolic(name, x, f):
    if type(x) is Sparse:
        # (kept sparse, though most values are nonzero, as sec and cosh are: _matlab_sparse.py's _SPARSE_FULL)
        from _matlab_sparse import from_full, full_arr
        return from_full(_arr(_hyperbolic(name, _box(full_arr(x)), f)))
    cls = class_(x)
    if not _isnumlike(x) or cls not in _FLOATS + ("logical",):
        raise _err("Undefined function '%s' for input arguments of type '%s'." % (name, cls), "MATLAB:UndefinedFunction")
    with np.errstate(all="ignore"):
        return _finish(f(_farr(x)), "single" if cls == "single" else "double")


def _pole(A, R):
    """R with a complex 0's element as the real 0 gives it, Inf"""
    return np.where(A == 0, _math.inf, R) if A.dtype.kind == "c" else R


def _turned(A):
    """i A"""
    return _m._cplx(-A.imag, A.real)


def _reciprocal(A, f):
    """1 ./ f(A) for a real A and f cosh or sinh, which pass the largest double before the reciprocal passes the
    smallest: 2 e^-|x| there"""
    h = np.exp(-np.abs(A) / 2)
    return np.where(np.abs(A) > 700, (np.sign(A) if f is np.sinh else 1.0) * (2 * h) * h, 1 / f(A))


@bs("sech", sparse=True)
def sech_(X):
    """the hyperbolic secant of each element, 1./cosh(X); sec(i X) for complex X"""
    return _hyperbolic("sech", X, lambda A: _m._sec_csc(_turned(A), False) if A.dtype.kind == "c" else _reciprocal(A, np.cosh))


@bs("csch", sparse=True)
def csch_(X):
    """the hyperbolic cosecant of each element, 1./sinh(X); i csc(i X) for complex X"""
    return _hyperbolic("csch", X, lambda A: _pole(A, _turned(_m._sec_csc(_turned(A), True))) if A.dtype.kind == "c" else _reciprocal(A, np.sinh))


@bs("coth", sparse=True)
def coth_(X):
    """the hyperbolic cotangent of each element, 1./tanh(X)"""
    # (a complex tanh is MATLAB mode's own: the runtime's numpy has the real one)
    return _hyperbolic("coth", X, lambda A: _pole(A, _m._div(np.ones((1, 1)), _farr(_m._B["tanh"].call(1, [A])))))


# ------------------------------------------------------------------ hex2num

def _hex_bits(s):
    if s is None or s == "" or len(s) > 16 or s.strip("0123456789abcdefABCDEF"):
        raise _err("hex2num: the text must be 1 to 16 hexadecimal digits%s." % ("" if s is None else ", not '%s'" % s))
    w = int(s.ljust(16, "0"), 16)
    # (MATLAB's NaN has its sign bit set, this runtime's doesn't: _matlab_extra.py's num2hex turns it, and so does this)
    return w ^ (1 << 63) if w & 0x7FFFFFFFFFFFFFFF == 0x7FF8000000000000 else w


@bs("hex2num")
def hex2num_(x):
    """the double whose IEEE 754 bits the hexadecimal digits are, zeros added on the right up to 16: a column for the rows
    of a char matrix, and for a string array one of its size"""
    t = type(x)
    if t is Char:
        if not _numel(x):
            return _box(np.zeros((0, 0)))
        if len(_dims(x)) > 2:
            raise _err("hex2num: a char array must be a matrix.")
        texts = x.rows()
        dims = (len(texts), 1)
    elif t is Str:
        texts, dims = [x.s], (1, 1)
    elif t is StrArr:
        texts, dims = x.a, x.shape
    elif t is Cell:
        if not all(type(v) is Char and len(_dims(v)) == 2 and _dims(v)[0] == 1 for v in x.a):
            raise _err("hex2num: the elements of a cell array must be character vectors.")
        if x.a and (len(x.shape) > 2 or x.shape[1] != 1):
            raise _err("hex2num of a cell array other than a column is not supported in Sagebrush: the size of its result is not documented; use a string array or C(:).")
        texts, dims = [v.text() for v in x.a], x.shape
    else:
        raise _err("hex2num: the input must be text, a cell array of character vectors or a string array, not %s." % class_(x))
    raw = b"".join([_struct.pack("<Q", _hex_bits(s)) for s in texts])
    return _box(np.frombuffer(raw, dtype=np.float64).copy().reshape(tuple(reversed(dims))))


# ------------------------------------------------------------------ rats

def _rats_field(x, tol, strlen):
    """one element's strlen + 1 characters. Where MATLAB puts the text in them is known from printed results for a
    fraction, its slash in the middle, and for an integer of one digit, there too"""
    try:
        n, d = _m._rat1(x, tol)
    except (OverflowError, ZeroDivisionError):
        n, d = 0, 0
    if not d or max(abs(n), d) >= 2 ** 53 and d != 1:
        raise _err("rats: %.17g has no ratio within the tolerance that Sagebrush can write." % x)
    left = (strlen + 1) // 2
    num, den = str(n), "" if d == 1 else "/%d" % d
    # (each side of the slash has its own half of the field: 0.000999, whose ratio within the tolerance is 999/1000000, is
    # reported to give an asterisk for the 13 characters)
    if len(num + den) > strlen or den and (len(num) > left or left + len(den) > strlen + 1):
        raise _err("rats: %s does not fit into a text of %d characters, for which MATLAB writes an asterisk; that is not supported in Sagebrush. A longer strlen may do." % (num + den, strlen))
    if not den:
        if len(num) > 1:
            raise _err("rats of integers of more than one character, here %s, is not supported in Sagebrush: where they are placed in the text is not documented." % num)
        return (" " * left + num).ljust(strlen + 1)
    return (num.rjust(left) + den).ljust(strlen + 1)


@bs("rats", sparse=True)
def rats_(X, strlen=13.0):
    """rats(X), rats(X, strlen): the elements as text, each a ratio of small integers in strlen + 1 characters, a row for
    each row of X"""
    if not _isnumlike(X) or type(X) is Sparse or class_(X) != "double":
        raise _err("rats of %s values is not supported in Sagebrush; it takes full double arrays." % ("sparse" if type(X) is Sparse else class_(X)))
    A = _farr(X)
    if A.dtype.kind == "c":
        raise _err("rats of complex values is not supported in Sagebrush.")
    if _istext(strlen) or not _isnumlike(strlen) or _numel(strlen) != 1 or not _m.isreal_(strlen) or \
            not 1 <= _m._scalar(strlen) < _math.inf or _m._scalar(strlen) % 1:
        raise _err("rats: strlen must be a positive integer.")
    n = int(_m._scalar(strlen))
    if A.ndim > 2 or not A.size:
        raise _err("rats of %s array is not supported in Sagebrush." % ("an empty" if not A.size else "a multidimensional"))
    if not np.all(np.isfinite(A)):
        raise _err("rats of NaN and Inf is not supported in Sagebrush: their text is not documented.")
    # (the tolerance of its page: relative to the sum of the magnitudes, at most 0.1)
    tol = min(10.0 ** (-(n - 1) / 2) * float(np.sum(np.abs(A))), 0.1)
    return _m._rows_char(["".join([_rats_field(x, tol, n) for x in row]) for row in A.T.tolist()])
