"""dplyr's vector functions of cases and ranks (dplyr 1.2.1): case_when(), if_else(), coalesce(), na_if(), lead(),
between(), row_number(), min_rank(), dense_rank(), percent_rank() and cume_dist(), as black boxes on R 4.5.3 give them
(rill-tests/dplyr/test_12.R).

- The values are combined to their common type as vctrs combines them (_common): a logical NA with anything, logical,
  integer, double and complex to the widest, factors to a factor of all their levels, a factor and strings to strings,
  dates with dates; anything else is vctrs' error, or refused where its text isn't known.
- Only a TRUE condition chooses; every argument is evaluated, in R's order for the function (_ORDER).
"""

import math

from .. import mem
from ..deparse import deparse
from ..errors import stop_call
from ..eval import LazyArg, NotSupported, RError, _Promise
from ..factors import is_factor
from ..frames import is_df
from ..values import NULL, Lang, RBuiltin, RClosure, RList, RVector, Sym
from .groups import _sort_key
from .mask import _NO_CALL, CHOOSING, SIZES, mentions
from .rlang import OUTSIDE, RlangError

_RANK = {"logical": 0, "integer": 1, "double": 2, "complex": 3}
_FAQ = "\nℹ Read our FAQ about scalar types (`?vctrs::faq_error_scalar_type`) to learn more."


# ---------------------------------------------------------------- vctrs' types, as its messages name them

def _class_of(v):
    c = (v.attrs or {}).get("class")
    return list(c.data) if c is not None else []


def _is_date(v):
    return isinstance(v, RVector) and v.type == "double" and _class_of(v) == ["Date"]


def _unspecified(v):
    return v.type == "logical" and bool(v.data) and not _class_of(v) and all(x is None for x in v.data)


def _friendly(v):
    """v as rlang's errors describe what was given instead."""
    if v is NULL:
        return "`NULL`"
    if isinstance(v, RBuiltin) or isinstance(v, RClosure):
        raise NotSupported("a function where dplyr wants a vector")
    if not isinstance(v, RVector):
        raise NotSupported("this kind of value where dplyr wants a vector")
    cls = _class_of(v)
    if cls:
        raise NotSupported("a value with a class where dplyr wants another type")
    article = "an" if v.type == "integer" else "a"
    if "dim" in (v.attrs or {}):
        if len(v.attrs["dim"].data) != 2:
            raise NotSupported("an array where dplyr wants a vector")
        return "%s %s matrix" % (article, v.type)
    if not v.data and not v.attrs:
        return "an empty %s vector" % {"double": "numeric"}.get(v.type, v.type)
    if len(v.data) == 1 and not v.attrs:
        x = v.data[0]
        if x is None:
            if v.type == "logical":
                return "`NA`"
            if v.type == "integer":
                return "an integer `NA`"
            raise NotSupported("a missing value where dplyr wants another type")
        if v.type == "character":
            if len(x) > 26:
                # (rlang shortens a long one: where isn't modelled)
                raise NotSupported("a long string where dplyr wants another type")
            return "the %sstring %s" % ("" if x else "empty ", deparse(v))
        if v.type in ("integer", "double") and abs(x) < 1000:
            # (1 and 1.5, as recorded; how rlang shortens a longer number isn't)
            text = "%g" % x
            if float(text) == x:
                return "the number %s" % text
        raise NotSupported("this value where dplyr wants another type")
    return "%s %s vector" % (article, v.type)


def _type_name(v):
    if is_factor(v):
        # (vctrs shows a hash of the levels)
        raise NotSupported("an error naming a factor's type")
    if _is_date(v):
        return "date"
    if _class_of(v):
        raise NotSupported("an error naming the type of a value with a class")
    return v.type


def _vector(v, name, call, fn):
    """v, an argument's value, which must be a vector: vctrs' error for NULL; others than plain vectors, factors and
    dates are refused."""
    if v is NULL:
        raise RlangError("`%s` must be a vector, not `NULL`.%s" % (name, _FAQ), call, fn)
    if not isinstance(v, RVector) or is_df(v):
        raise NotSupported("%s() of something other than vectors" % fn)
    extra = set(v.attrs or ()) - ({"class", "levels"} if is_factor(v) else {"class"} if _is_date(v) else set())
    if extra or v.type not in ("logical", "integer", "double", "complex", "character"):
        raise NotSupported("%s() of a vector with %s" % (fn, "names" if "names" in extra else "these attributes"))
    return v


# ---------------------------------------------------------------- the common type and size

class _Type:
    """A common type: of a kind (a vector type, "factor" or "date"), with a factor's levels; name is the argument
    whose type it is, None when it is no single argument's."""

    def __init__(self, v, name):
        self.kind = "factor" if is_factor(v) else "date" if _is_date(v) else v.type
        self.levels = list(v.attrs["levels"].data) if self.kind == "factor" else None
        self.ordered = "ordered" in _class_of(v)
        self.name, self.shown = name, v


def _common(values, call, fn, unnamed_last=False):
    """The _Type of [(argument, value)]; an NA alone has none (None when all are).  unnamed_last: the last is combined
    with the type of all the others, which vctrs then doesn't name (case_when()'s .default)."""
    have = None
    for i, (name, v) in enumerate(values):
        if _unspecified(v):
            continue
        new = _Type(v, name)
        if have is None:
            have = new
            continue
        a, b = have.kind, new.kind
        if a in _RANK and b in _RANK and {a, b} != {"logical", "complex"}:
            if _RANK[b] > _RANK[a]:
                have = new
        elif a == b == "factor":
            if have.ordered != new.ordered or have.ordered and have.levels != new.levels:
                # (vctrs' error, which shows a hash of the levels)
                raise NotSupported("an error naming an ordered factor's type")
            if have.levels != new.levels:
                have.levels = have.levels + [x for x in new.levels if x not in have.levels]
        elif {a, b} == {"factor", "character"}:
            have = new if b == "character" else have
        elif a != b:
            last = unnamed_last and i == len(values) - 1
            raise RlangError("Can't combine %s<%s> and `%s` <%s>." % (
                "" if last else "`%s` " % have.name, _type_name(have.shown), name, _type_name(v)), call, fn)
    return have


def _cast(v, t, n):
    """v's n elements in type t (None: every value NA)."""
    vals = v.data
    if t is None or _unspecified(v):
        vals = [None] * len(vals)
    elif t.kind == "factor":
        at = {x: i + 1 for i, x in enumerate(t.levels)}
        own = v.attrs["levels"].data
        vals = [None if c is None else at[own[c - 1]] for c in vals]
    elif is_factor(v):
        own = v.attrs["levels"].data
        vals = [None if c is None else own[c - 1] for c in vals]
    elif t.kind != v.type and t.kind in _RANK:
        to = {"integer": int, "double": float, "complex": complex}[t.kind]
        vals = [None if x is None else to(x) for x in vals]
    return list(vals) * n if len(vals) == 1 and n != 1 else vals


def _made(data, t):
    if t is None:
        return RVector("logical", data)
    if t.kind == "factor":
        return RVector("integer", data, {"levels": RVector("character", list(t.levels)),
                                         "class": RVector("character", ["ordered"] * t.ordered + ["factor"])})
    if t.kind == "date":
        return RVector("double", data, {"class": RVector("character", ["Date"])})
    return RVector(t.kind, data)


def _size(values, call, fn):
    """The size [(argument, value)] recycle to: one, or the others' common size."""
    size, name = 1, None
    for k, v in values:
        n = len(v.data)
        if n == 1:
            continue
        if name is None:
            size, name = n, k
        elif n != size:
            raise RlangError("Can't recycle `%s` (size %d) to match `%s` (size %d)." % (name, size, k, n), call, fn)
    return size


def _fits(v, name, n, call, fn):
    if len(v.data) not in (1, n):
        raise RlangError("Can't recycle `%s` (size %d) to size %d." % (name, len(v.data), n), call, fn)


def _condition(v, name, call, fn):
    if not isinstance(v, RVector) or v.type != "logical" or set(v.attrs or ()) - {"names"}:
        raise RlangError("`%s` must be a logical vector, not %s." % (name, _friendly(v)), call, fn)
    return v


def _reserved(n, count):
    # (the result, the elements still to fill, and each of count values cast)
    return mem.reserve(n, "character", (n, "integer"), (n * (count + 1), "character"))


# ---------------------------------------------------------------- case_when()

def _is_formula(e):
    return isinstance(e, Lang) and isinstance(e.fn, Sym) and e.fn.name == "~"


# (what sees the environment it runs in: R evaluates each side of a formula in one of its own)
_OF_THE_FRAME = {"<-", "=", "for", "assign", "delayedAssign", "makeActiveBinding", "rm", "return", "break", "next", "missing",
                 "nargs", "environment", "parent.frame", "match.arg", "ls", "exists", "on.exit"}


def _side(sess, e, side, i, call):
    if any(mentions(e, k) for k in _OF_THE_FRAME):
        raise NotSupported("case_when() with an assignment, return() or another use of the function's frame in a formula")
    try:
        return sess.evaluate(e)
    except RlangError as err:
        raise NotSupported("a dplyr error inside case_when()")
    except RError as err:
        own = err.call is None or err.call is stop_call(sess)
        if not own:
            from .mask import _call_text
            where = " in `%s`" % _call_text(err.call)
        else:
            where = ""
        raise RlangError("Failed to evaluate the %s-hand side of formula %d.\nCaused by error%s:\n! %s"
                         % (side, i, where, err.message), call, "case_when")


def case_when_(sess, call, args):
    fn = "case_when"
    cases, default = [], None
    for name, a in args:
        e = a.expr if isinstance(a, LazyArg) else a
        if name == ".default":
            if default is not None:
                raise RError('formal argument ".default" matched by multiple actual arguments', call)
            default = e
        elif name in (".ptype", ".size", ".unmatched"):
            raise NotSupported("case_when(%s =)" % name)
        else:
            cases.append(e)
    if not cases:
        raise RlangError("`...` can't be empty.", call, fn)
    if "~" in sess.shadowed:
        raise NotSupported("case_when() where ~ is redefined")
    lefts, rights = [], []
    for i, e in enumerate(cases):
        k = i + 1
        while isinstance(e, Lang) and isinstance(e.fn, Sym) and e.fn.name == "(" and len(e.args) == 1:
            e = e.args[0][1]
        if isinstance(e, _Promise) or not _is_formula(e):
            if e is NULL or isinstance(e, Sym) and e.name == "NULL":
                continue
            if isinstance(e, RVector):
                raise RlangError("Case %d (`%s`) must be a two-sided formula, not %s."
                                 % (k, deparse(e), "`TRUE`" if e.type == "logical" and e.data == [True] else _friendly(e)),
                                 call, fn)
            raise NotSupported("case_when() of a formula from a variable")
        if len(e.args) != 2:
            raise RlangError("Case %d (`%s`) must be a two-sided formula, not a one-sided formula." % (k, deparse(e)),
                             call, fn)
        lefts.append(("..%d (left)" % k, _side(sess, e.args[0][1], "left", k, call)))
        rights.append(("..%d (right)" % k, _side(sess, e.args[1][1], "right", k, call)))
    seen = len(sess.warnings)
    other = NULL if default is None else sess.evaluate(default)
    # (in a verb, R names an inner function for a warning of this argument's: dplyr 1.2.1)
    sess.warnings[seen:] = [(Lang(Sym("vec_case_when"), []) if c is _NO_CALL else c, m) for c, m in sess.warnings[seen:]]
    if not lefts:
        raise NotSupported("case_when() of NULL alone")
    for name, v in lefts:
        _condition(v, name, call, fn)
    for name, v in rights:
        _vector(v, name, call, fn)
    n = _size(lefts, call, fn)
    if n == 1 and any(len(v.data) != 1 for _, v in rights):
        raise NotSupported("case_when() with conditions of size 1 and longer values (deprecated in dplyr 1.2.0)")
    m = _size(rights, call, fn)
    if n != 1 and m not in (1, n):
        _size([next(x for x in side if len(x[1].data) != 1) for side in (lefts, rights)], call, fn)
    if other is not NULL:
        _vector(other, ".default", call, fn)
    t = _common(rights + ([(".default", other)] if other is not NULL else []), call, fn, other is not NULL)
    if other is not NULL:
        _fits(other, ".default", n, call, fn)
    with _reserved(n, 1):
        out = list(_cast(other, t, n)) if other is not NULL else [None] * n
        left = list(range(n))
        for (_, c), (_, v) in zip(lefts, rights):
            if len(c.data) == 1:
                chosen, left = (left, []) if c.data[0] is True else ([], left)
            else:
                chosen, left = [i for i in left if c.data[i] is True], [i for i in left if c.data[i] is not True]
            if chosen:
                vals = _cast(v, t, n)
                for i in chosen:
                    out[i] = vals[i]
        return _made(out, t)


# ---------------------------------------------------------------- if_else(), coalesce(), na_if()

# (the formals, and the order R evaluates their arguments in, dplyr 1.2.1)
_ORDER = {"if_else": (("condition", "true", "false", "missing"), (0, 1, 2, 3)),
          "between": (("x", "left", "right"), (0, 1, 2)),
          "na_if": (("x", "y"), (1, 0)),
          "lag": (("x", "n", "default", "order_by"), (0, 1, 3, 2)),
          "lead": (("x", "n", "default", "order_by"), (2, 0, 3, 1)),
          "coalesce": ((".ptype", ".size"), ())}


def order(fn, call):
    """The order in which call's arguments are evaluated."""
    names = [name for name, _ in call.args]
    formals, places = _ORDER.get(fn, (("x",), ()))
    for name in names:
        if name in formals and names.count(name) > 1:
            raise RError('formal argument "%s" matched by multiple actual arguments' % name, call)
    out = list(range(len(names)))
    free = iter([f for f in formals if f not in names])
    names = [next(free, None) if name is None else name for name in names]
    if places and all(name in formals for name in names):
        out.sort(key=lambda i: places[formals.index(names[i])])
    return out


def _bound(args, formals, call, fn, required):
    """{formal: value}: the named ones by their whole names, the others in order.  The first missing of required (a
    number of formals, or their names in the order R misses them) is R's error."""
    out, rest = {}, []
    for name, v in args:
        if name is None:
            rest.append(v)
        elif name in formals and name not in out:
            out[name] = v
        else:
            raise NotSupported("%s(%s =)" % (fn, name))
    free = [f for f in formals if f not in out]
    if len(rest) > len(free):
        raise NotSupported("%s() with these arguments" % fn)
    out.update(zip(free, rest))
    for f in formals[:required] if isinstance(required, int) else required:
        if f not in out:
            # (the function by its name: the evaluator's call may name it as the package's)
            raise RError('argument "%s" is missing, with no default' % f, Lang(Sym(fn), call.args))
    return out


def if_else_(sess, call, args):
    fn = "if_else"
    given = _bound(args, ("condition", "true", "false", "missing"), call, fn, 3)
    test = given["condition"]
    if test is NULL:
        _vector(test, "condition", call, fn)
    _condition(test, "condition", call, fn)
    values = [(k, given[k]) for k in ("true", "false", "missing") if k in given and (k != "missing" or given[k] is not NULL)]
    for k, v in values:
        _vector(v, k, call, fn)
    t = _common(values, call, fn)
    n = len(test.data)
    for k, v in values:
        _fits(v, k, n, call, fn)
    with _reserved(n, len(values)):
        got = [_cast(v, t, n) for _, v in values]
        yes, no, na = got[0], got[1], got[2] if len(got) > 2 else [None] * n
        return _made([yes[i] if c is True else no[i] if c is False else na[i] for i, c in enumerate(test.data)], t)


def _null_in_verb(fn, *values):
    """A verb's error names an inner function of vctrs, or none, for these functions' NULL."""
    if SIZES and any(v is NULL for v in values):
        raise NotSupported("%s() of NULL in a verb" % fn)


def _missing(v):
    return v is None or v != v


def coalesce_(sess, call, args):
    fn = "coalesce"
    if any(name in (".ptype", ".size") for name, _ in args):
        raise NotSupported("coalesce() with .ptype or .size")
    if not args:
        raise RlangError("`...` can't be empty.", call, fn)
    values = [(name or "..%d" % (i + 1), v) for i, (name, v) in enumerate(args) if v is not NULL]
    if not values:
        raise RlangError("`...` must contain at least 1 non-`NULL` value.", call, fn)
    for k, v in values:
        _vector(v, k, call, fn)
    t = _common(values, call, fn)
    n = _size(values, call, fn)
    with _reserved(n, 1):
        out = [None] * n
        left = range(n)
        for _, v in values:
            vals = _cast(v, t, n)
            rest = []
            for i in left:
                if _missing(vals[i]):
                    rest.append(i)
                else:
                    out[i] = vals[i]
            left = rest
        return _made(out, t)


def na_if_(sess, call, args):
    fn = "na_if"
    given = _bound(args, ("x", "y"), call, fn, ("y", "x"))
    x, y = given["x"], given["y"]
    _null_in_verb(fn, x, y)
    if y is NULL:
        raise NotSupported("na_if(y = NULL)")
    names = x.attrs.get("names") if isinstance(x, RVector) and x.attrs and not x.attrs.get("class") else None
    if names is not None:
        x = RVector(x.type, x.data, {k: a for k, a in x.attrs.items() if k != "names"} or None)
    _vector(x, "x", call, fn)
    _vector(y, "y", call, fn)
    if is_factor(x) or is_factor(y):
        raise NotSupported("na_if() of a factor")
    if _is_date(x) != _is_date(y) and not _unspecified(y) or "complex" in (x.type, y.type):
        raise NotSupported("na_if() of these types")
    n = len(x.data)
    if not _unspecified(y) and x.type != y.type:
        if x.type not in _RANK or y.type not in _RANK:
            raise RlangError("Can't convert `y` <%s> to match type of `x` <%s>." % (_type_name(y), _type_name(x)), call, fn)
        # (NaN is any type's missing value: na_if(1:2, NaN) is 1 2)
        lost = [i + 1 for i, v in enumerate(y.data) if not _missing(v) and _RANK[y.type] > _RANK[x.type] and
                not (math.isfinite(v) and v == math.trunc(v) and abs(v) < 2 ** 31)]
        if lost or x.type == "logical":
            # (an integer's range is 32 bits; the text for several positions isn't known)
            if len(lost) == 1 and x.type == "integer":
                raise RlangError("Can't convert from `y` <%s> to `x` <%s> due to loss of precision.\n• Locations: %d"
                                 % (y.type, x.type, lost[0]), call, fn)
            raise NotSupported("na_if() with a value x's type can't hold")
    _fits(y, "y", n, call, fn)

    if x.type != "double" and y.type == "double":
        y = RVector("double", [None if _missing(v) else v for v in y.data])

    def key(v):
        return ("nan",) if v != v else v
    with mem.reserve(n, x.type, (n, "character")):
        ys = [key(v) for v in y.data]
        one = len(ys) == 1
        data = [None if v is None or key(v) == ys[0 if one else i] else v for i, v in enumerate(x.data)]
        attrs = dict(x.attrs or {})
        if names is not None:
            attrs["names"] = names
        return RVector(x.type, data, attrs or None)


# ---------------------------------------------------------------- lag() and lead()

def _shift(fn, sign):
    def run(sess, call, args):
        from .vecs import _cast_default
        given = _bound(args, ("x", "n", "default", "order_by"), call, fn, 1)
        x = given["x"]
        if x is NULL:
            _vector(x, "x", call, fn)
        if not isinstance(x, RVector) or is_df(x) or set(x.attrs or ()) - {"names", "class", "levels"} \
                or _class_of(x) and not (is_factor(x) or _is_date(x)):
            raise NotSupported("%s() of something other than a plain vector" % fn)
        if given.get("order_by", NULL) is not NULL:
            raise NotSupported("%s(order_by =)" % fn)
        k = 1
        if "n" in given:
            v = given["n"]
            if not (isinstance(v, RVector) and v.type in ("double", "integer", "logical") and len(v.data) == 1 and not v.attrs):
                raise NotSupported("%s(n =) other than one number" % fn)
            k = v.data[0]
            if k is None and v.type == "logical":
                raise RlangError("`n` must be a whole number, not `NA`.", call, fn)
            if k == math.inf:
                raise RlangError("`n` must be a whole number, not `Inf`.", call, fn)
            if k is None or v.type == "logical" or not math.isfinite(k):
                raise NotSupported("%s(n =) other than a whole number" % fn)
            if k != math.trunc(k):
                raise RlangError("`n` must be a whole number, not %s." % _friendly(v), call, fn)
            if k < 0:
                raise RlangError("`n` must be positive.", call, fn)
            if k > 1e15:
                raise NotSupported("%s(n =) past the integer range" % fn)
            if k > 2147483647:
                raise RlangError("Can't convert from `n` <double> to <integer> due to loss of precision.\n\u2022 Locations: 1",
                                 call, fn)
        default = given.get("default", NULL)
        fill = None
        if default is not NULL:
            if not isinstance(default, RVector):
                raise NotSupported("%s(default =) of this kind of value" % fn)
            if len(default.data) != 1:
                raise RlangError("`default` must have size 1, not size %d." % len(default.data), call, fn)
            if is_factor(x) and default.data[0] is not None:
                raise NotSupported("%s(default =) of a factor" % fn)
            if default.attrs and "names" in default.attrs:
                raise NotSupported("%s(default =) with a name" % fn)
            fill = _cast_default(default, x, call, fn, fn).data[0]
        n = len(x.data)
        k = min(int(k), n)
        attrs = dict(x.attrs or {})
        names = attrs.get("names")
        with mem.reserve(n, x.type, *([(n, "character")] if names is not None else [])):
            def moved(vals, blank):
                return [blank] * k + list(vals[:n - k]) if sign > 0 else list(vals[k:]) + [blank] * k
            if names is not None:
                attrs["names"] = RVector("character", moved(names.data, ""))
            return RVector(x.type, moved(x.data, fill), attrs or None)
    return run


# ---------------------------------------------------------------- between() and the ranks

def between_(sess, call, args):
    fn = "between"
    given = _bound(args, ("x", "left", "right"), call, fn, 3)
    values = [(k, given[k]) for k in ("x", "left", "right")]
    _null_in_verb(fn, *given.values())
    for k, v in values:
        # (R's error calls either end y)
        _vector(v, "y" if k != "x" and v is NULL else k, call, fn)
    if any(is_factor(v) or v.type == "complex" for _, v in values):
        raise NotSupported("between() of these types")
    t = _common(values, call, fn)
    n = len(given["x"].data)
    for k, v in values[1:]:
        _fits(v, k, n, call, fn)
    with _reserved(n, 3):
        x, low, high = (_cast(v, t, n) for _, v in values)
        if t is not None and t.kind == "character":
            # (vctrs compares strings by their bytes, the C locale: min_rank(c("b", "a", "B")) is 3 2 1)
            x, low, high = ([None if s is None else s.encode("utf-8") for s in vals] for vals in (x, low, high))
        out = []
        for a, b, c in zip(x, low, high):
            # (each comparison is NA with a missing side; FALSE & NA is FALSE)
            above = None if _missing(a) or _missing(b) else a >= b
            below = None if _missing(a) or _missing(c) else a <= c
            out.append(False if above is False or below is False else None if above is None or below is None else True)
        return RVector("logical", out)


def _ranks(fn, kind, give):
    def run(sess, call, args):
        if fn == "row_number" and not args:
            if not SIZES or SIZES[-1] is None:
                raise RlangError(OUTSIDE, call, fn)
            if SIZES[-1] is CHOOSING:
                raise NotSupported("row_number() in where()'s function")
            return RVector("integer", list(range(1, SIZES[-1] + 1)))
        x = _bound(args, ("x",), call, fn, 1)["x"]
        _null_in_verb(fn, x)
        if isinstance(x, RVector) and x.attrs and "names" in x.attrs and not _class_of(x):
            x = RVector(x.type, x.data, {k: a for k, a in x.attrs.items() if k != "names"} or None)
        _vector(x, "x", call, fn)
        n = len(x.data)
        with mem.reserve(n, "double", (2 * n, "double"), (n, "integer")):
            keys = _sort_key(x)
            order = sorted((i for i in range(n) if keys[i][0] == 0), key=lambda i: keys[i])
            m = len(order)
            out = [None] * n
            i = group = 0
            while i < m:
                j = i
                while j < m and keys[order[j]] == keys[order[i]]:
                    j += 1
                group += 1
                for at in range(i, j):
                    out[order[at]] = give(at, i, j, group, m)
                i = j
            return RVector(kind, out)
    return run


ENTRIES = {
    "if_else": if_else_, "coalesce": coalesce_, "na_if": na_if_, "lag": _shift("lag", 1), "lead": _shift("lead", -1),
    "between": between_, "case_when": case_when_,
    "row_number": _ranks("row_number", "integer", lambda at, i, j, group, m: at + 1),
    "min_rank": _ranks("min_rank", "integer", lambda at, i, j, group, m: i + 1),
    "dense_rank": _ranks("dense_rank", "integer", lambda at, i, j, group, m: group),
    "percent_rank": _ranks("percent_rank", "double", lambda at, i, j, group, m: i / (m - 1) if m > 1 else math.nan),
    "cume_dist": _ranks("cume_dist", "double", lambda at, i, j, group, m: j / m),
}
case_when_.unevaluated = True
