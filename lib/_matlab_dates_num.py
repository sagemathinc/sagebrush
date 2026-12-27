"""MATLAB's numeric functions on datetime and duration arrays (design/matlab-datetime.md): sort, min, max, sums, means,
rounding, remainders and differences.  Loaded by lib/_matlab_datetime.py, so before any such value exists.

Each is the class's own version of a built-in for numbers (_matlab_fn.overload).  The elements are milliseconds, so the
version hands them to that built-in, which knows the dimensions, the options and the missing values (NaN is NaT), and
makes the class's array of the result.  The classes a function takes are those its documentation page lists; for the others,
and for calendar durations, whose months have no fixed length, it is refused as before."""

import numpy as np

import _matlab as _m
import _matlab_datetime as _d
from _matlab import _err, _text, _istext, Cell
from _matlab_fn import overload

Datetime, Duration = _d.Datetime, _d.Duration


def _raw(v, less=0.0):
    """a date value's milliseconds, less a base, as the numeric array of its size"""
    return _m._box((v.a - less if less else v.a).reshape(_m._stored(v.shape)))


def _made(like, r, base=0.0):
    """the numeric result r, in milliseconds, plus a base, as an array of like's class and format"""
    a = np.asarray(_m._arr(r), dtype=np.float64).reshape(-1)
    # (0.0 + : a duration of minus zero is zero)
    return like._like(a + base if base else 0.0 + a, _m._dims(r))


def _elapsed(like, r):
    """the numeric result r, in milliseconds, as durations: in like's format when it is a duration"""
    a = 0.0 + np.asarray(_m._arr(r), dtype=np.float64).reshape(-1)
    return Duration(a, _m._dims(r), like.fmt if type(like) is Duration else None)


def _base(v):
    """a finite element of a datetime array to count from: sums of the differences keep the digits that sums of
    milliseconds since 1970 would lose"""
    fin = v.a[np.isfinite(v.a)]
    return float(fin[0]) if len(fin) else 0.0


def _num(name, nargout, *args):
    return _m._B[name].call(nargout, args)


def _refuse(name, v):
    return _err("%s of a %s array is not supported in Sagebrush." % (name, _m.class_(v)))


_FLAGS = {"omitnan": Duration, "includenan": Duration, "omitnat": Datetime, "includenat": Datetime}


def _options(name, v, rest, numbers=True):
    """the arguments after the array, for the numeric built-in: a NaT flag as the NaN flag it takes; each only for its own
    class, as the pages' tables of missing value conditions say"""
    out = []
    for a in rest:
        if isinstance(a, _m.ValueObj):
            raise _err("%s: a %s value is not a dimension or an option." % (name, _m.class_(a)))
        if _istext(a):
            t = _text(a).lower()
            if t in _FLAGS:
                if type(v) is not _FLAGS[t]:
                    raise _err("%s: '%s' is not for %s arrays: use '%smissing'." % (
                        name, _text(a), v.mclass, t[:-3]))
                a = _m.Char(t[:-3] + "nan")
            elif t == "double":
                raise _err("%s: the output type 'double' is not supported for %s input." % (name, v.mclass))
            elif t == "default" or t == "native":
                continue
            elif t == "comparisonmethod":
                raise _err("%s: 'ComparisonMethod' is for numeric input." % name)
        out.append(a)
    return out


def _first(name, args, *classes):
    """the array a function works on, its first argument, when it is of one of these classes"""
    v = args[0]
    if type(v) not in classes:
        if isinstance(v, _m.ValueObj):
            raise _refuse(name, v)
        raise _err("%s: a datetime or duration must be the first argument." % name)
    return v


# ------------------------------------------------------------------ order

@overload(Datetime, "sort")
@overload(Duration, "sort")
def _sort(nargout, *args):
    v = _first("sort", args, Datetime, Duration)
    r = _num("sort", nargout, _raw(v), *_options("sort", v, args[1:]))
    return [_made(v, r[0])] + list(r[1:]) if nargout > 1 else _made(v, r)


def _extreme(name):
    def f(nargout, *args):
        a = args[0]
        b = args[1] if len(args) > 1 else None
        if len(args) > 1 and not _istext(b) and (isinstance(b, _m.ValueObj) or _m._numel(b) > 0 or len(args) == 2):
            # (two arrays: of one class, or durations with double, numbers of 24-hour days as in the comparisons)
            v = a if type(a) in (Datetime, Duration) else b
            for x in (a, b):
                if type(x) is not type(v) and not (type(v) is Duration and _m._isnumlike(x) and _m.class_(x) == "double"
                                                   and _d._kind(x) == "n"):
                    raise _err("%s: a %s array can't be compared with a %s array in Sagebrush." % (
                        name, v.mclass, _m.class_(x if x is not v else a)))
            if nargout > 1:
                raise _err("%s with two arrays to compare has one output." % name)
            if type(a) is type(b) is Datetime:
                _d._alike(a, b)
            x, y = (_raw(t) if type(t) is type(v) else _m.times(t, _d._MS_DAY) for t in (a, b))
            return _made(v, _num(name, 1, x, y, *_options(name, v, args[2:])))
        v = _first(name, args, Datetime, Duration)
        r = _num(name, nargout, _raw(v), *_options(name, v, args[1:]))
        return [_made(v, r[0])] + list(r[1:]) if nargout > 1 else _made(v, r)
    return overload(Datetime, name)(overload(Duration, name)(f))


_extreme("max")
_extreme("min")


# ------------------------------------------------------------------ rounding

_ROUND_UNITS = {"seconds": "s", "minutes": "m", "hours": "h", "days": "d", "years": "y"}


def _rounding(name):
    def f(nargout, *args):
        v = _first(name, args, Duration)
        if len(args) > 2:
            raise _err("Too many input arguments." if name != "round" else
                       "round of a duration takes a unit of time only.", "MATLAB:TooManyInputs")
        unit = "seconds"
        if len(args) == 2:
            unit = _text(args[1]) if _istext(args[1]) else None
            if unit not in _ROUND_UNITS:
                raise _err("%s: the unit of a duration must be 'seconds', 'minutes', 'hours', 'days' or 'years'." % name)
        size = _d._UNITS[_ROUND_UNITS[unit]][0]
        x = v.a
        ok = np.isfinite(x)
        # (x is whole + rem, exactly: whole is 0 or within a factor 2 of x.  A quotient just below a whole number can round
        # up to it: rem then has the other sign, and the cases below still hold)
        y = np.where(ok, x, 0.0)
        whole = np.trunc(y / size) * size
        rem = y - whole
        if name == "floor":
            whole = whole - size * (rem < 0)
        elif name == "ceil":
            whole = whole + size * (rem > 0)
        else:
            whole = whole + size * np.sign(rem) * (np.abs(rem) >= size / 2)  # (halves away from zero)
        return Duration(np.where(ok, 0.0 + whole, x), v.shape, v.fmt)
    return overload(Duration, name)(f)


_rounding("round")
_rounding("floor")
_rounding("ceil")


# ------------------------------------------------------------------ durations alone

def _one(name, nargout, args):
    v = _first(name, args, Duration)
    if len(args) > 1:
        raise _err("Too many input arguments.", "MATLAB:TooManyInputs")
    return v


@overload(Duration, "abs")
def _abs(nargout, *args):
    v = _one("abs", nargout, args)
    return Duration(np.abs(v.a), v.shape, v.fmt)


@overload(Duration, "sign")
def _sign(nargout, *args):
    return _num("sign", 1, _raw(_one("sign", nargout, args)))


def _remainder(name):
    def f(nargout, *args):
        if len(args) != 2:
            raise _err("Not enough input arguments." if len(args) < 2 else "Too many input arguments.",
                       "MATLAB:minrhs" if len(args) < 2 else "MATLAB:TooManyInputs")
        v = args[0] if type(args[0]) is Duration else args[1]
        for x in args:
            if _d._kind(x) not in "dn":
                raise _err("%s of a duration and a %s array is not supported in Sagebrush." % (name, _m.class_(x)))
        # (a number is a count of 24-hour days, as mod's and rem's pages say)
        a, b = (_m._box(x.reshape(_m._stored(s))) for x, s in map(_d._vals, args))
        return _made(v, _num(name, 1, a, b))
    return overload(Duration, name)(f)


_remainder("mod")
_remainder("rem")


def _running(name):
    def f(nargout, *args):
        v = _first(name, args, Duration)
        return _made(v, _num(name, 1, _raw(v), *_options(name, v, args[1:])))
    return overload(Duration, name)(f)


for _n in ("sum", "cumsum", "cummax", "cummin"):
    _running(_n)


# ------------------------------------------------------------------ both classes

@overload(Datetime, "diff")
@overload(Duration, "diff")
def _diff(nargout, *args):
    v = _first("diff", args, Datetime, Duration)
    if len(args) > 1 and _m._numel(args[1]) and type(v) is Datetime and _d._kind(args[1]) == "n" and _m._scalar(args[1]) == 0:
        raise _err("diff: the order must be a positive integer.")
    return _elapsed(v, _num("diff", 1, _raw(v), *_options("diff", v, args[1:])))


def _centre(name):
    def f(nargout, *args):
        v = _first(name, args, Datetime, Duration)
        base = _base(v) if type(v) is Datetime else 0.0
        return _made(v, _num(name, 1, _raw(v, base), *_options(name, v, args[1:])), base)
    return overload(Datetime, name)(overload(Duration, name)(f))


_centre("mean")
_centre("median")


@overload(Datetime, "std")
@overload(Duration, "std")
def _std(nargout, *args):
    """[S, M] = std(A, ...): S a duration for either class, M the mean, in A's"""
    v = _first("std", args, Datetime, Duration)
    base = _base(v)
    r = _num("std", nargout, _raw(v, base), *_options("std", v, args[1:]))
    return [_elapsed(v, r[0]), _made(v, r[1], base)] if nargout > 1 else _elapsed(v, r)


@overload(Datetime, "mode")
@overload(Duration, "mode")
def _mode(nargout, *args):
    v = _first("mode", args, Datetime, Duration)
    r = _num("mode", nargout, _raw(v), *_options("mode", v, args[1:]))
    if nargout <= 1:
        return _made(v, r)
    r = list(r)
    r[0] = _made(v, r[0])
    if len(r) > 2:
        r[2] = Cell([_made(v, x) for x in r[2].a], r[2].shape)
    return r


@overload(Datetime, "linspace")
@overload(Duration, "linspace")
def _linspace(nargout, *args):
    a, b = args[:2] if len(args) > 1 else (args[0], None)
    if b is None:
        raise _err("Not enough input arguments.", "MATLAB:minrhs")
    if type(a) is not type(b) or type(a) not in (Datetime, Duration):
        raise _err("linspace: the end points must both be datetimes or both durations.")
    if type(a) is Datetime:
        _d._alike(a, b)
    if len(a.a) != 1 or len(b.a) != 1:
        raise _err("linspace: the end points must be scalars.")
    if any(isinstance(x, _m.ValueObj) for x in args[2:]):
        raise _err("linspace: the number of points must be a number.")
    r = _num("linspace", 1, _raw(a), _raw(b), *args[2:])
    v = _made(a, r)
    if type(a) is Datetime:
        v.dateonly = a.dateonly and b.dateonly
    return v
