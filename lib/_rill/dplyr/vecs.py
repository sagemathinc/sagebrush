"""dplyr's lag() and its set operations on plain vectors (intersect, union, setdiff, setequal), which dplyr exports
and which mask stats' and base's when it is attached.  On plain vectors they give base R's results (R 4.5.3's
help: union is unique(c(x, y)), intersect unique(y[match(x, y, 0)]), setdiff unique(x[match(x, y, 0) == 0])); data
frames and factors are refused.
"""

import math

from ..eval import Callback, LazyArg, NotSupported, RError
from ..values import NULL, RBuiltin, RList, RVector, kept, lgl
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


def _two(args, fn):
    """x and y as R binds them, still unevaluated: x = and y = by name first, then the unnamed arguments in order
    (dplyr 1.2.1: setdiff(y = c(1, 2), x = c(2, 3)) is 3)."""
    named = {n: v for n, v in args if n is not None}
    unnamed = [v for n, v in args if n is None]
    if set(named) - {"x", "y"} or len(named) + len(unnamed) != 2 or len(named) != len([n for n, _ in args if n]):
        raise NotSupported("%s() with these arguments" % fn)
    x = named["x"] if "x" in named else unnamed.pop(0)
    y = named["y"] if "y" in named else unnamed.pop(0)
    return x, y


def _set_operation(op, fn):
    """A set operation that forces x before y, as the generic's dispatch on x forces it (setdiff(y = f(), x = g())
    runs g() before f()).  The arguments are yielded to the evaluator's own loop (a Callback), so a recursive call
    in one of them takes no more of the host's stack than an eagerly evaluated builtin's argument does."""
    def steps(sess, call, args):
        x, y = _two(args, fn)
        x = (yield x.expr) if isinstance(x, LazyArg) else x
        y = (yield y.expr) if isinstance(y, LazyArg) else y
        if kept(x):
            # (values with units: base's own, parts/everyday)
            return (yield Callback.call(RBuiltin(fn), [(None, x), (None, y)]))
        return op(_plain(x, fn), _plain(y, fn))

    def verb(sess, call, args):
        return Callback(steps(sess, call, args))
    verb.unevaluated = True
    verb.__name__ = fn
    return verb


def _union(x, y):
    t = _common(x, y, "union")
    return RVector(t, _unique(_conv(x, t) + _conv(y, t)))


def _intersect(x, y):
    t = _common(x, y, "intersect")
    ys = {_key(a) for a in _conv(y, t)}
    return RVector(t, _unique([a for a in _conv(x, t) if _key(a) in ys]))


def _setdiff(x, y):
    """x's values not in y, compared in the common type, kept in x's own type (R 4.5.3 with dplyr 1.2.1:
    setdiff(1:3, 2) is integer, setdiff(c(TRUE, FALSE), 1L) logical)."""
    t = _common(x, y, "setdiff")
    ys = {_key(a) for a in _conv(y, t)}
    seen, out = set(), []
    for c, a in zip(_conv(x, t), x.data):
        k = _key(c)
        if k not in ys and k not in seen:
            seen.add(k)
            out.append(a)
    return RVector(x.type, out)


def _setequal(x, y):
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
    return RVector(x.type, [None] * k + list(x.data[:len(x.data) - k]))


# ---------------------------------------------------------------- first(), last(), nth()
# (dplyr 1.2.1, observed: an element of x keeping x's class and levels but not its names; out of range, `default`,
# else an NA of x's type; a list gives the element itself; n is a whole number, negative counting from the end)

def _element(x, i, default, call, fn):
    n = len(x.data)
    if i is not None and -n <= i < n:
        k = i % n
        if isinstance(x, RList):
            return x.data[k]
        attrs = {a: v for a, v in (x.attrs or {}).items() if a != "names"} or None
        return RVector(x.type, [x.data[k]], attrs)
    if default is not None:
        return default
    if isinstance(x, RList):
        return NULL
    attrs = {a: v for a, v in (x.attrs or {}).items() if a != "names"} or None
    return RVector(x.type, [None], attrs)


def _nth_args(args, call, fn, takes_n):
    names = ["x", "n"] if takes_n else ["x"]
    vals = {}
    pos = [v for k, v in args if k is None]
    for k, v in args:
        if k is None:
            continue
        if k not in ("x", "n", "default", "na_rm", "order_by") or (k == "n" and not takes_n):
            raise NotSupported("%s(%s =)" % (fn, k))
        vals[k] = v
    for k in names:
        if k not in vals and pos:
            vals[k] = pos.pop(0)
    if pos:
        raise NotSupported("%s() with these arguments" % fn)
    if "order_by" in vals and vals["order_by"] is not NULL:
        raise NotSupported("%s(order_by =)" % fn)
    if "x" not in vals:
        raise RError('argument "x" is missing, with no default', call)
    x = vals["x"]
    from ..frames import is_df
    if is_df(x):
        if vals.get("na_rm") is not None:
            raise NotSupported("%s(na_rm =) of a data frame" % fn)
        default = vals.get("default")
        return x, vals.get("n"), None if default is NULL else default
    if not isinstance(x, (RVector, RList)) or (getattr(x, "attrs", None) or {}).get("dim") is not None:
        raise NotSupported("%s() of something other than a vector" % fn)
    na_rm = vals.get("na_rm")
    if na_rm is not None:
        if not (isinstance(na_rm, RVector) and na_rm.type == "logical" and len(na_rm.data) == 1
                and na_rm.data[0] is not None):
            raise NotSupported("%s(na_rm =) other than TRUE or FALSE" % fn)
        if na_rm.data[0]:
            if isinstance(x, RList):
                raise NotSupported("%s(na_rm = TRUE) of a list" % fn)
            keep = [v for v in x.data if v is not None and not (isinstance(v, float) and v != v)]
            x = RVector(x.type, keep, {a: v for a, v in (x.attrs or {}).items() if a != "names"} or None)
    default = vals.get("default")
    default = None if default is NULL else default
    # (a list x returns its default as it is, of any size; otherwise default's size is checked whether or not
    # it is used, and it is cast to x's type)
    if isinstance(x, RList):
        return x, vals.get("n"), default
    if default is not None and (not isinstance(default, (RVector, RList)) or len(default.data) != 1):
        size = len(default.data) if isinstance(default, (RVector, RList)) else 0
        raise RlangError("`default` must have size 1, not size %d." % size, call, fn)
    if default is not None:
        default = _cast_default(default, x, call, fn)
    return x, vals.get("n"), default


_NUM = {"logical": 0, "integer": 1, "double": 2}


def _same_attrs(a, b):
    if a.keys() != b.keys():
        return False
    for k in a:
        u, v = a[k], b[k]
        if not (type(u) is type(v) and getattr(u, "type", None) == getattr(v, "type", None)
                and list(getattr(u, "data", [u])) == list(getattr(v, "data", [v]))):
            return False
    return True


def _cast_default(d, x, call, fn):
    """default cast to x's type, as vctrs casts it: a widening cast, or a whole double to integer; a lossy one
    is vctrs' error."""
    # (a list x takes any default as it is; x and a default of the same class and type, a Date and a Date, need
    # no cast; a bare logical NA becomes x's missing value)
    if isinstance(d, RList):
        raise NotSupported("%s(default =) with a list" % fn)
    dim = (d.attrs or {}).get("dim")
    if dim is not None:
        # (a matrix default isn't flattened: vctrs refuses the change of dimension)
        if len(dim.data) == 2 and d.type == x.type and not (x.attrs and "dim" in x.attrs):
            raise RlangError("Can't convert `default` <%s[,%d]> to match type of `x` <%s>.\nCan't decrease "
                             "dimensionality from 2 to 1." % (d.type, dim.data[1], x.type), call, fn)
        raise NotSupported("%s(default =) with dimensions" % fn)
    xa = {a: v for a, v in (x.attrs or {}).items() if a != "names"}
    da = {a: v for a, v in (d.attrs or {}).items() if a != "names"}
    if "class" in xa or "class" in da:
        if d.type == x.type and _same_attrs(xa, da):
            return d
        if d.type == "logical" and not da and d.data[0] is None:
            return RVector(x.type, [None], xa or None)
        raise NotSupported("%s(default =) with a classed vector" % fn)
    if d.type == x.type:
        # (x's own type keeps the default's names; a cast drops them)
        return d
    if d.type in _NUM and x.type in _NUM:
        v = d.data[0]
        if v is None:
            return RVector(x.type, [None])
        if _NUM[d.type] <= _NUM[x.type]:
            return RVector(x.type, [float(v) if x.type == "double" else int(v)])
        if x.type == "integer" and isinstance(v, float) and math.isfinite(v) and v == math.trunc(v) \
                and abs(v) < 2 ** 31:
            return RVector("integer", [int(v)])
        if x.type == "logical" and v in (0, 1):
            return RVector("logical", [bool(v)])
        raise RlangError("Can't convert from `default` <%s> to `x` <%s> due to loss of precision.\n\u2022 Locations: 1"
                         % ({"double": "double", "integer": "integer"}[d.type],
                            {"integer": "integer", "logical": "logical"}[x.type]), call, "nth")
    if {d.type, x.type} <= {"logical", "integer", "double", "character"}:
        raise RlangError("Can't convert `default` <%s> to match type of `x` <%s>." % (d.type, x.type), call, "nth")
    raise NotSupported("%s(default =) of another type than x" % fn)


def _row(x, i, default, fn):
    """A data frame's row i (a one-row data frame of x's class, its row name 1; out of range, a row of NAs), as
    dplyr takes a data frame's "element"."""
    from ..frames import nrow_of
    from .frame import columns, like, take
    from .groups import _plain_columns, group_vars_of, regroup
    if default is not None:
        raise NotSupported("%s(default =) of a data frame" % fn)
    n = nrow_of(x)
    cols = _plain_columns(x, fn)
    if i is not None and -n <= i < n:
        cols = [(k, take(c, [i % n])) for k, c in cols]
    else:
        cols = [(k, RVector(c.type, [None], {a: v for a, v in (c.attrs or {}).items() if a != "names"} or None))
                for k, c in cols]
    out = like(x, cols, 1, auto=True)
    names = group_vars_of(x)
    return regroup(out, names) if names else out


def _pick(x, i, default, call, fn):
    from ..frames import is_df
    if is_df(x):
        return _row(x, i, default, fn)
    return _element(x, i, default, call, fn)


def first_(sess, call, args):
    x, _, default = _nth_args(args, call, "first", False)
    return _pick(x, 0, default, call, "first")


def last_(sess, call, args):
    x, _, default = _nth_args(args, call, "last", False)
    return _pick(x, -1, default, call, "last")


def _nth_index(n, call):
    """n as vctrs casts it to one integer: a logical or a whole double in integer range; else vctrs' errors."""
    loss = "Can't convert from `n` <double> to <integer> due to loss of precision.\n\u2022 Locations: 1"
    if isinstance(n, RVector) and n.type == "character" and not n.attrs:
        raise RlangError("Can't convert `n` <character> to <integer>.", call, "nth")
    if not (isinstance(n, RVector) and n.type in ("logical", "integer", "double")
            and not (set(n.attrs or {}) - {"names"})):
        raise NotSupported("nth(n =) other than a number")
    if len(n.data) != 1:
        raise RlangError("`n` must have size 1, not size %d." % len(n.data), call, "nth")
    k = n.data[0]
    if k is None or (isinstance(k, float) and k != k):
        raise RlangError("`n` can't be `NA`.", call, "nth")
    if n.type == "double" and (not math.isfinite(k) or k != math.trunc(k) or not -2 ** 31 < k < 2 ** 31):
        raise RlangError(loss, call, "nth")
    return int(k)


def nth_(sess, call, args):
    x, n, default = _nth_args(args, call, "nth", True)
    if n is None:
        raise RError('argument "n" is missing, with no default', call)
    k = _nth_index(n, call)
    return _pick(x, k - 1 if k > 0 else (k if k < 0 else None), default, call, "nth")


union_ = _set_operation(_union, "union")
intersect_ = _set_operation(_intersect, "intersect")
setdiff_ = _set_operation(_setdiff, "setdiff")
setequal_ = _set_operation(_setequal, "setequal")

ENTRIES = {"first": first_, "last": last_, "nth": nth_, "union": union_, "intersect": intersect_, "setdiff": setdiff_, "setequal": setequal_, "lag": lag_}
