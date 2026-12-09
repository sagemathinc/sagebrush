"""dplyr's lag() and its set operations on plain vectors (intersect, union, setdiff, setequal), which dplyr exports
and which mask stats' and base's when it is attached.  On plain vectors they give base R's results (R 4.5.3's
help: union is unique(c(x, y)), intersect unique(y[match(x, y, 0)]), setdiff unique(x[match(x, y, 0) == 0])); data
frames and factors are refused.
"""

import math

from ..eval import NotSupported, RError, force_arg
from ..values import RVector, lgl
from .rlang import RlangError


def _plain(v, fn):
    if not isinstance(v, RVector) or (v.attrs and set(v.attrs) - {"names"}):
        raise NotSupported("%s() of something other than a plain vector" % fn)
    return v


def _common(x, y, fn):
    if x.type == y.type:
        return x.type
    num = {"logical": 0, "integer": 1, "double": 2}
    if x.type in num and y.type in num:
        return max(x.type, y.type, key=num.get)
    if "character" in (x.type, y.type) and {x.type, y.type} <= {"character", "logical", "integer", "double"}:
        raise NotSupported("%s() of strings and numbers" % fn)
    raise NotSupported("%s() of vectors of these types" % fn)


def _conv(v, t):
    if t == v.type or t in ("logical",):
        return list(v.data)
    if t == "integer":
        return [None if a is None else int(a) for a in v.data]
    return [None if a is None else float(a) for a in v.data]


def _unique(vals):
    seen, out = set(), []
    for a in vals:
        k = ("nan",) if isinstance(a, float) and a != a else a
        if k not in seen:
            seen.add(k)
            out.append(a)
    return out


def _key(a):
    return ("nan",) if isinstance(a, float) and a != a else a


def _two(sess, args, call, fn):
    """x and y as R binds them: x = and y = by name first, then the unnamed arguments in order (dplyr 1.2.1:
    setdiff(y = c(1, 2), x = c(2, 3)) is 3)."""
    named = {n: v for n, v in args if n is not None}
    unnamed = [v for n, v in args if n is None]
    if set(named) - {"x", "y"} or len(named) + len(unnamed) != 2 or len(named) != len([n for n, _ in args if n]):
        raise NotSupported("%s() with these arguments" % fn)
    x = named["x"] if "x" in named else unnamed.pop(0)
    y = named["y"] if "y" in named else unnamed.pop(0)
    # (taken unevaluated and forced x first, as the generic's dispatch on x forces it: setdiff(y = f(), x = g())
    # runs g() before f())
    x = force_arg(sess, x)
    y = force_arg(sess, y)
    return _plain(x, fn), _plain(y, fn)


def union_(sess, call, args):
    x, y = _two(sess, args, call, "union")
    t = _common(x, y, "union")
    return RVector(t, _unique(_conv(x, t) + _conv(y, t)))


def intersect_(sess, call, args):
    x, y = _two(sess, args, call, "intersect")
    t = _common(x, y, "intersect")
    ys = {_key(a) for a in _conv(y, t)}
    return RVector(t, _unique([a for a in _conv(x, t) if _key(a) in ys]))


def setdiff_(sess, call, args):
    """x's values not in y, compared in the common type, kept in x's own type (R 4.5.3 with dplyr 1.2.1:
    setdiff(1:3, 2) is integer, setdiff(c(TRUE, FALSE), 1L) logical)."""
    x, y = _two(sess, args, call, "setdiff")
    t = _common(x, y, "setdiff")
    ys = {_key(a) for a in _conv(y, t)}
    seen, out = set(), []
    for c, a in zip(_conv(x, t), x.data):
        k = _key(c)
        if k not in ys and k not in seen:
            seen.add(k)
            out.append(a)
    return RVector(x.type, out)


def setequal_(sess, call, args):
    x, y = _two(sess, args, call, "setequal")
    t = _common(x, y, "setequal")
    xs, ys = {_key(a) for a in _conv(x, t)}, {_key(a) for a in _conv(y, t)}
    return lgl([xs == ys])


def lag_(sess, call, args):
    """lag(x, n = 1): x shifted down by n, NA first."""
    x, n = None, 1
    for i, (name, v) in enumerate(args):
        if name in (None, "x") and x is None:
            x = v
        elif name in (None, "n"):
            k = v.data[0] if isinstance(v, RVector) and v.type in ("double", "integer") and len(v.data) == 1 else None
            if k is None:
                raise NotSupported("lag(n =) other than one number")
            if k == math.inf:
                raise RlangError("`n` must be a whole number, not `Inf`.", call, "lag")
            if not math.isfinite(k) or k != math.trunc(k):
                # (R's message shows the number as rlang formats it: refused rather than guessed)
                raise NotSupported("lag(n =) other than a whole number")
            if k < 0:
                raise RlangError("`n` must be positive.", call, "lag")
            n = int(k)
        else:
            raise NotSupported("lag(%s =)" % name)
    if x is None:
        raise RError('argument "x" is missing, with no default', call)
    x = _plain(x, "lag")
    if x.attrs:
        raise NotSupported("lag() of a vector with names")
    k = min(n, len(x.data))
    return RVector(x.type, [None] * k + x.data[:len(x.data) - k])


for _f in (union_, intersect_, setdiff_, setequal_):
    _f.unevaluated = True

ENTRIES = {"union": union_, "intersect": intersect_, "setdiff": setdiff_, "setequal": setequal_, "lag": lag_}
