"""dplyr's joins (dplyr 1.2.1): left_join(), right_join(), inner_join(), full_join(), semi_join(), anti_join(),
cross_join() and join_by() of equalities, as black boxes on R 4.5.3 give them (rill-tests/dplyr/test_25.R).

- Keys.  Rows match when their key columns' values are equal in the two columns' common type: numbers with numbers,
  factors by their labels, strings with factors.  NA matches NA and NaN matches NaN (na_matches = "never": neither).
- Rows.  x's rows in their order, each with its rows of y in theirs; then, for right_join() and full_join(), y's rows
  that matched none.  semi_join() and anti_join() keep x's rows and their names.
- Columns.  x's, the keys in their common type, then y's others.  A name both have gets its suffix until it is free.
- Arguments.  Read in the order na_matches, keep, by, suffix, unmatched, relationship, multiple, each checked before the
  next is read; copy never, as y is a data frame (arguments-in-order).
- Many rows of x matching many of y is a warning unless relationship = "many-to-many".

Refused: other joins than by equality, the deprecated values of multiple, matrices and data frames as columns, and an
option that isn't one of dplyr's words."""

from .. import mem
from ..args import Closure, match
from ..deparse import deparse, deparse_lines
from ..eval import LazyArg, NotSupported, RError
from ..factors import is_factor
from ..fmt import width
from ..frames import is_df, nrow_of
from ..values import MISSING, NULL, Lang, RList, RVector, Sym
from . import groups
from .cases import _RANK, _cast, _friendly, _Type, _type_name, _unspecified
from .frame import TBL_CLASS, columns, like
from .mask import Quosure, _filled, as_written
from .rlang import RlangError

JOIN_BY = "dplyr_join_by"
_MANY = ("dplyr_warning_join_relationship_many_to_many", "dplyr_warning_join", "dplyr_warning", "rlang_warning", "warning",
         "condition")
_ROWS = 2147483647
_KEEP = ("keep", "na_matches", "multiple", "unmatched", "relationship")
_FORMALS = {
    **dict.fromkeys(("left_join", "right_join", "inner_join"), ("x", "y", "by", "copy", "suffix", "...", *_KEEP)),
    "full_join": ("x", "y", "by", "copy", "suffix", "...", *[k for k in _KEEP if k != "unmatched"]),
    **dict.fromkeys(("semi_join", "anti_join"), ("x", "y", "by", "copy", "...", "na_matches")),
    "cross_join": ("x", "y", "...", "copy", "suffix")}


# ---------------------------------------------------------------- errors

def _wrapped(text, limit, first=None):
    """text's words in lines of at most limit columns, the first of at most `first`."""
    lines = [""]
    for word in text.split(" "):
        if lines[-1] and width(lines[-1]) + 1 + width(word) > (limit if len(lines) > 1 or first is None else first):
            lines.append(word)
        else:
            lines[-1] += (" " if lines[-1] else "") + word
    return lines


class JoinError(RlangError):
    """An error whose first line R fills to the console: its further lines are indented at top level alone."""

    def __init__(self, sess, first, rest, call, fn):
        w = sess.options["width"]
        lines, shown = _wrapped(first, w - 1, w - 8), _wrapped(first, w - 3, w - 10)
        more = "".join("\n" + _filled(sess, line) for line in rest)
        RlangError.__init__(self, "\n".join(lines) + more, call, fn)
        if w < 80:
            self.refusal = NotSupported("an error of a join in a console this narrow")
        self.shown = "\n  ".join(shown) + more

    def top_level(self):
        return "Error in `%s()`:\n! %s" % (self.fn, self.shown)


def _listed(names):
    """`a`, `b`, and `c`."""
    names = ["`%s`" % k for k in names]
    if len(names) < 3:
        return " and ".join(names)
    return ", ".join(names[:-1]) + ", and " + names[-1]


def _described(v):
    if isinstance(v, RVector) and v.type == "logical" and len(v.data) == 1 and not v.attrs and v.data[0] is not None:
        return "`TRUE`" if v.data[0] else "`FALSE`"
    return _friendly(v)


# ---------------------------------------------------------------- the arguments

def _code(e):
    """An argument's code as the error about it shows it."""
    e = as_written(e)
    if not isinstance(e, (Sym, Lang)) and not (e is NULL or isinstance(e, RVector) and len(e.data) == 1 and not e.attrs):
        raise NotSupported("an error about an argument given as a value")
    lines = deparse_lines(e)
    if len(lines) != 1 or "  " in lines[0]:
        raise NotSupported("an error about an argument this long")
    return lines[0]


def _arguments(sess, call, args, fn):
    """(x and y, evaluated by the evaluator (yielded to it); the code of the arguments given beside them, by formals)."""
    args = [(name, a.expr if isinstance(a, LazyArg) else a) for name, a in args]
    try:
        plan = match(Lang(call.fn, args), Closure(*_FORMALS[fn]), fn)
    except RError as err:
        err.call = call
        raise
    given, extra = {}, []
    for (name, e), formal in zip(args, plan):
        if formal is None:
            extra.append((name, e))
        elif e is MISSING:
            raise NotSupported("%s() with an empty argument" % fn)
        else:
            given[formal] = e
    if "x" not in given:
        raise NotSupported("%s() without a data frame" % fn)
    out = {"x": (yield given.pop("x"))}
    _checked(out["x"], fn)
    if extra:
        lines = ["✖ Problematic argument%s:" % "s"[len(extra) == 1:]]
        for i, (name, e) in enumerate(extra):
            lines.append("• %s = %s" % ("..%d" % (i + 1) if name is None else name, _code(e)))
        if any(name is None for name, _ in extra):
            lines.append("ℹ Did you forget to name an argument?")
        raise JoinError(sess, "`...` must be empty.", lines, call, fn)
    if "y" not in given:
        if call.args is None or len(call.args) != len(args) or fn == "cross_join":
            raise NotSupported("%s() without y" % fn)
        raise RError('argument "y" is missing, with no default', Lang(Sym(fn + ".data.frame"), call.args))
    out["y"] = yield given.pop("y")
    _checked(out["y"], fn)
    return out, given


def _checked(df, fn):
    if not is_df(df):
        raise NotSupported("%s() of something other than a data frame" % fn)
    if list(df.attrs["class"].data) not in (["data.frame"], TBL_CLASS, groups.GROUPED_CLASS):
        raise NotSupported("%s() of a data frame of another class" % fn)


def _option(sess, v, words, call, fn, what):
    """_word(), after dplyr's error for a value of another type or length."""
    def wrong(text):
        raise JoinError(sess, "`%s` must be %s." % (what, text), [], call, fn)
    if v is not None and not (isinstance(v, (RVector, RList)) and v.attrs and "class" in v.attrs):
        text = isinstance(v, RVector) and v.type == "character"
        n = 0 if v is NULL else len(v.data) if isinstance(v, (RVector, RList)) else None
        if what == "multiple":
            if not text or n != 1 or v.data == [None]:
                wrong("a string")
        elif what == "unmatched":
            if n != 1 and (text or v is NULL):
                wrong("length 1%s, not %d" % (" or 2" if fn == "inner_join" else "", n))
            if not text and n == 1 and isinstance(v, RVector) and not v.attrs:
                wrong("a character vector, not %s" % _described(v))
        elif not text:
            wrong("a string or character vector")
    return _word(v, words, fn, what, what != "multiple" and what != "unmatched")


def _word(v, words, fn, what, any_order=False):
    """An option's word; any_order: all of them in some order stand for the first."""
    if v is None:
        return words[0]
    if any_order and isinstance(v, RVector) and v.type == "character" and len(v.data) == len(words) and \
            set(v.data) == set(words):
        return v.data[0]
    if not (isinstance(v, RVector) and v.type == "character" and len(v.data) == 1 and v.data[0] in words):
        raise NotSupported("%s(%s =) other than %s" % (fn, what, ", ".join('"%s"' % w for w in words)))
    return v.data[0]


def _keep(sess, v, call, fn):
    if v is None or v is NULL:
        return False
    if isinstance(v, RVector) and v.type == "logical" and len(v.data) == 1 and v.data[0] is not None:
        if v.attrs:
            # (an error of dplyr's own code, once the other arguments are read)
            raise NotSupported("%s(keep =) with a name or another attribute" % fn)
        return v.data[0]
    named_na = isinstance(v, RVector) and v.type == "logical" and v.data == [None] and set(v.attrs or ()) == {"names"}
    raise JoinError(sess, "`keep` must be `TRUE`, `FALSE`, or `NULL`, not %s." % ("`NA`" if named_na else _described(v)),
                    [], call, fn)


def _suffixes(sess, v, call, fn):
    if v is None:
        return ".x", ".y"
    if v is not NULL and isinstance(v, RVector) and v.type == "character" and len(v.data) == 2:
        if None in v.data:
            raise JoinError(sess, "`suffix` can't be `NA`.", [], call, fn)
        return v.data
    text = _described(v)
    raise JoinError(sess, "`suffix` must be a character vector of length 2, not %s of length %d."
                    % (text, 0 if v is NULL else len(v.data)), [], call, fn)


def _unmatched(sess, v, call, fn):
    """Whether x's rows without a match are an error, and y's."""
    if fn == "inner_join" and isinstance(v, RVector) and v.type == "character" and len(v.data) == 2 and \
            set(v.data) <= {"drop", "error"}:
        return v.data[0] == "error", v.data[1] == "error"
    error = _option(sess, v, ("drop", "error"), call, fn, "unmatched") == "error"
    return error and fn != "left_join", error and fn != "right_join"


# ---------------------------------------------------------------- by

def _keys(sess, by, x, y, call, fn):
    """The key columns' names in x and in y."""
    if by is None or by is NULL:
        keys = [k for k in x if k in y]
        if not keys:
            raise JoinError(sess, "`by` must be supplied when `x` and `y` have no common variables.",
                            ["ℹ Use `cross_join()` to perform a cross-join."], call, fn)
        text = "Joining with `by = join_by(%s)`" % ", ".join(deparse(Sym(k)) for k in keys)
        limit = sess.options["width"] - 1
        if width(text) > limit and any(" " in k for k in keys):
            raise NotSupported("a message with these column names")
        sess.write_message("\n".join(_wrapped(text, limit)) + "\n")
        return keys, keys
    if isinstance(by, RList) and not is_df(by):
        names = list(by.attrs["names"].data) if by.attrs and "names" in by.attrs else []
        part = dict(zip(names, by.data))
        own = isinstance(by, JoinBy)
        if not own and (by.attrs or {}).keys() - {"names"} or len(part) != len(names):
            raise NotSupported("%s(by =) with this list" % fn)
        for side in ("x", "y"):
            v = part.get(side, NULL)
            if v is NULL or not isinstance(v, RVector) or v.type != "character":
                raise JoinError(sess, "`by$%s` must evaluate to a character vector." % side, [], call, fn)
        kx, ky = list(part["x"].data), list(part["y"].data)
        if len(kx) != len(ky) or not kx:
            raise NotSupported("%s(by =) with this list" % fn)
    elif isinstance(by, RVector) and by.type == "character" and "class" not in (by.attrs or ()):
        if by.attrs and "dimnames" in by.attrs:
            raise NotSupported("%s(by =) an array with names" % fn)
        ky = list(by.data)
        if not ky:
            raise NotSupported("%s(by = character())" % fn)
        names = by.attrs["names"].data if by.attrs and "names" in by.attrs else ky
        kx = [k if name == "" else name for name, k in zip(names, ky)]
    else:
        raise JoinError(sess, "`by` must be a (named) character vector, list, `join_by()` result, or NULL, not %s."
                        % _described(RVector(by.type, by.data) if isinstance(by, RVector) and
                                     set(by.attrs or ()) == {"names"} else by), [], call, fn)
    for side, keys, have in (("x", kx, x), ("y", ky, y)):
        lost = [i + 1 for i, k in enumerate(keys) if k is None]
        if lost:
            if len(lost) > 1:
                raise NotSupported("%s(by =) with several NA" % fn)
            raise JoinError(sess, "Join columns in `%s` can't be `NA`." % side, ["✖ Problem at position %d." % lost[0]],
                            call, fn)
        twice = list(dict.fromkeys(k for i, k in enumerate(keys) if k in keys[:i]))
        if twice:
            raise JoinError(sess, "Join columns in `%s` must be unique." % side, ["✖ Problem with %s." % _listed(twice)],
                            call, fn)
        lost = [k for k in keys if k not in have]
        if lost:
            raise JoinError(sess, "Join columns in `%s` must be present in the data." % side,
                            ["✖ Problem with %s." % _listed(lost)], call, fn)
    return kx, ky


class JoinBy(RList):
    """join_by()'s value, which the joins alone read."""


def _side(e):
    """(side or None, column) of one side of ==."""
    e = e.expr if isinstance(e, Quosure) else e
    if isinstance(e, Sym):
        return None, e.name
    if isinstance(e, RVector) and e.type == "character" and len(e.data) == 1 and e.data[0]:
        return None, e.data[0]
    if isinstance(e, Lang) and isinstance(e.fn, Sym) and e.fn.name == "$" and len(e.args) == 2 and \
            all(isinstance(a, Sym) for _, a in e.args) and e.args[0][1].name in ("x", "y"):
        return e.args[0][1].name, e.args[1][1].name
    raise NotSupported("join_by() of this expression")


def _sides(sess, e, i, call):
    """The columns of x and y that expression i, e, compares."""
    def wrong(first, second):
        raise JoinError(sess, first, ["ℹ Expression %d %s `%s`." % (i, second, _code(e))], call, "join_by")
    if isinstance(e, Lang) and isinstance(e.fn, Sym) and e.fn.name == "==" and len(e.args) == 2:
        (s, left), (t, right) = [_side(a) for _, a in e.args]
        if s == t and s or (s, t) in ((None, "x"), ("y", None)):
            wrong("The left and right-hand sides of a binary expression must reference different tables.", "contains")
        return (right, left) if s == "y" else (left, right)
    side, name = _side(e)
    if side is not None:
        wrong("Can't use `$` when specifying a single column name.", "is")
    return name, name


def _injected(sess, e):
    """e with the values of `!!a`, `!!a == k` (rlang reads it as (!!a) == k) and `k == !!a`."""
    def f(e):
        fn = e.fn.name if isinstance(e, Lang) and isinstance(e.fn, Sym) else None
        if fn == "==" and len(e.args) == 2:
            return Lang(e.fn, [(name, f(a)) for name, a in e.args])
        inner = e.args[0][1] if fn == "!" and len(e.args) == 1 else None
        if not (isinstance(inner, Lang) and isinstance(inner.fn, Sym) and inner.fn.name == "!"):
            return e
        body = inner.args[0][1]
        name = body.fn.name if isinstance(body, Lang) and isinstance(body.fn, Sym) else None
        if name == "==" and len(body.args) == 2:
            (_, left), (_, right) = body.args
            return Lang(body.fn, [(None, f(Lang(e.fn, [(None, Lang(e.fn, [(None, left)]))]))), (None, f(right))])
        if not (isinstance(body, Sym) or name and (name in ("$", "[[") or name[0].isalpha())):
            raise NotSupported("join_by() of this expression")
        v = sess.evaluate(body)
        if not (isinstance(v, Sym) or isinstance(v, RVector) and v.type == "character" and len(v.data) == 1 and not v.attrs):
            raise NotSupported("join_by() of this value by !!")
        return v
    return f(e)


def join_by_(sess, call, args):
    if not args:
        raise JoinError(sess, "Must supply at least one expression.",
                        ["ℹ If you want a cross join, use `cross_join()`."], call, "join_by")
    if any(name is not None for name, _ in args):
        raise JoinError(sess, "Can't name join expressions.", ["ℹ Did you use `=` instead of `==`?"], call, "join_by")
    from .mask import quosures
    kx, ky, exprs = [], [], []
    args = [(name, a.expr if isinstance(a, LazyArg) else a) for name, a in args]
    for i, (_, e) in enumerate(quosures(sess, [(name, _injected(sess, e)) for name, e in args], "join_by")):
        e = e.expr if isinstance(e, Quosure) else e
        left, right = _sides(sess, e, i + 1, call)
        kx.append(left)
        ky.append(right)
        exprs.append(as_written(e))
    return JoinBy([RList(exprs), *(RVector("character", v) for v in (["=="] * len(kx), ["none"] * len(kx), kx, ky))],
                  {"names": RVector("character", ["exprs", "condition", "filter", "x", "y"]),
                   "class": RVector("character", [JOIN_BY])})


join_by_.unevaluated = True


def join_by_part(sess, call, args):
    raise NotSupported("join_by()'s value other than as a join's by")


# ---------------------------------------------------------------- the columns

def _column(c, fn):
    if not isinstance(c, (RVector, RList)) or is_df(c) or c.attrs and "dim" in c.attrs:
        raise NotSupported("%s() of a data frame with a matrix or a data frame as a column" % fn)
    return c


def _attrs(c):
    return {k: v for k, v in (c.attrs or {}).items() if k != "names"}


def _same(a, b):
    from .vecs import _same_attrs
    return _same_attrs(a, b)


def _key_columns(sess, a, b, name_x, name_y, call, fn):
    """The keys of x's column a and y's b in their common type (NA None), and the attributes of a column of it."""
    for c in (a, b):
        if not isinstance(c, RVector) or c.type not in ("logical", "integer", "double", "character"):
            raise NotSupported("%s() by a column of this type" % fn)
        if is_factor(c) and None in c.attrs["levels"].data:
            raise NotSupported("%s() by a factor with NA as a level" % fn)
    fa, fb, xa, xb = is_factor(a), is_factor(b), _attrs(a), _attrs(b)
    if a.type == b.type and _same(xa, xb):
        return a.data, b.data, a.type, xa
    for c, d, other in ((a, b, xb), (b, a, xa)):
        # (a column of NA alone takes any type)
        if _unspecified(c) and not _attrs(c) and not (d.type == "logical" and not other):
            nas = [None] * len(c.data)
            return (nas, d.data, d.type, other) if c is a else (d.data, nas, d.type, other)
    if fa and fb:
        ordered = "ordered" in a.attrs["class"].data or "ordered" in b.attrs["class"].data
        if ordered or set(xa) | set(xb) != {"levels", "class"}:
            raise NotSupported("%s() by factors of different kinds" % fn)
    elif fa and not xb and b.type == "character" or fb and not xa and a.type == "character":
        pass
    elif xa or xb:
        if _type_name(a) == _type_name(b):
            raise NotSupported("%s() by columns with different attributes" % fn)
        _incompatible(sess, a, b, name_x, name_y, call, fn)
    elif not (a.type in _RANK and b.type in _RANK):
        _incompatible(sess, a, b, name_x, name_y, call, fn)
    t = _Type(a, None)
    if fa and fb:
        t.levels = t.levels + [k for k in _Type(b, None).levels if k not in t.levels]
        attrs = {**xa, "levels": RVector("character", t.levels)}
        return _cast(a, t, len(a.data)), _cast(b, t, len(b.data)), "integer", attrs
    if fa or not fb and _RANK.get(b.type, 0) > _RANK.get(a.type, 0):
        t = _Type(b, None)
    return _cast(a, t, len(a.data)), _cast(b, t, len(b.data)), t.kind, {}


def _incompatible(sess, a, b, name_x, name_y, call, fn):
    raise JoinError(sess, "Can't join `x$%s` with `y$%s` due to incompatible types." % (name_x, name_y),
                    ["ℹ `x$%s` is a <%s>." % (name_x, _type_name(a)), "ℹ `y$%s` is a <%s>." % (name_y, _type_name(b))],
                    call, fn)


def _taken(col, rows):
    """col at rows, NA (NULL in a list) where the row is None."""
    data, attrs = col.data, col.attrs
    if attrs and "names" in attrs:
        names = attrs["names"].data
        attrs = {**attrs, "names": RVector("character", ["" if r is None else names[r] for r in rows])}
    if isinstance(col, RList):
        return RList([NULL if r is None else data[r] for r in rows], attrs or None)
    return RVector(col.type, [None if r is None else data[r] for r in rows], attrs or None)


def _suffixed(names, others, taken, suffix):
    out = []
    for k in names:
        while suffix and (k in others or k in taken):
            k += suffix
        taken.add(k)
        out.append(k)
    return out


def _result(x, cols, n, rows=None):
    """The joined columns ([(name, column)], the last of a name twice in the first's place) as a frame like x."""
    cols = list(dict(cols).items())
    out = like(x, cols, n, rows, auto=rows is None)
    keys = groups.group_vars_of(x)
    if keys:
        have = {k for k, _ in cols}
        out = groups.regroup(out, [k for k in keys if k in have])
    for k, v in x.attrs.items():
        if k not in ("names", "class", "row.names", "groups"):
            out.attrs[k] = v
    return out


# ---------------------------------------------------------------- the matches

def _matches(kx, ky, nx, ny, never):
    """For each row of x, its rows of y, or None."""
    def rows_of(cols, n):
        out = []
        for i in range(n):
            key = tuple([("nan",) if v != v else v for v in [c[i] for c in cols]])
            out.append(None if never and any(v is None or v == ("nan",) for v in key) else key)
        return out
    table = {}
    for j, key in enumerate(rows_of(ky, ny)):
        if key is not None:
            table.setdefault(key, []).append(j)
    return [None if key is None else table.get(key) for key in rows_of(kx, nx)]


def _used(found):
    """y's rows that match (rows of x with one key share their list: each looked at once)."""
    used = set()
    for rows in {id(rows): rows for rows in found if rows}.values():
        used.update(rows)
    return used


def _error(sess, first, second, call, fn):
    raise JoinError(sess, first, [second], call, fn)


def _related(sess, found, ny, relationship, errors, call, fn):
    """The errors and the warning about how many rows match."""
    many_x = next((i for i, rows in enumerate(found) if rows and len(rows) > 1), None)
    seen, many_y, at = bytearray(ny), None, 0
    for at, rows in enumerate(found):
        for j in rows or ():
            if seen[j]:
                many_y = j
                break
            seen[j] = 1
        if many_y is not None:
            break
    text_x = "ℹ Row %d of `x` matches multiple rows in `y`." % (0 if many_x is None else many_x + 1)
    text_y = "ℹ Row %d of `y` matches multiple rows in `x`." % (0 if many_y is None else many_y + 1)
    bad_x = many_x is not None and relationship in ("one-to-one", "many-to-one")
    bad_y = many_y is not None and relationship in ("one-to-one", "one-to-many")
    warns = relationship is None and many_x is not None and many_y is not None
    lost_x = next((i for i, rows in enumerate(found) if not rows), None) if errors[0] else None
    lost_y = None
    if errors[1]:
        matched = _used(found)
        lost_y = next((j for j in range(ny) if j not in matched), None)
    if (lost_x is not None or lost_y is not None) and (bad_x or bad_y or warns):
        # (which of them R reports depends on the rows' order)
        raise NotSupported("%s(unmatched = \"error\") where rows also match several" % fn)
    if bad_x and not (bad_y and at < many_x):
        # (the first one met going down x's rows)
        _error(sess, "Each row in `x` must match at most 1 row in `y`.", text_x, call, fn)
    if bad_y:
        _error(sess, "Each row in `y` must match at most 1 row in `x`.", text_y, call, fn)
    if lost_x is not None:
        _error(sess, "Each row of `x` must have a match in `y`.", "ℹ Row %d of `x` does not have a match."
               % (lost_x + 1), call, fn)
    if lost_y is not None:
        _error(sess, "Each row of `y` must be matched by `x`.", "ℹ Row %d of `y` was not matched." % (lost_y + 1), call, fn)
    if warns:
        _warn(sess, "\n".join([
            *_wrapped("Detected an unexpected many-to-many relationship between `x` and `y`.", sess.options["width"] - 1), text_x, text_y,
            _filled(sess, "ℹ If a many-to-many relationship is expected, set `relationship = \"many-to-many\"` to silence "
                          "this warning.")]), call)


def _warn(sess, text, call):
    if sess.handlers is not None:
        from ..conditions import warned
        if sess.handlers[0].suppresses() or warned(sess, text, call, False, _MANY):
            return
    sess.queue_warning(text, call)


# ---------------------------------------------------------------- the verbs

def _frames(sess, given, call, fn):
    """x's and y's columns, each name once."""
    out = []
    for side in ("x", "y"):
        cols = columns(given[side])
        names = [k for k, _ in cols]
        if any(k in ("", None) for k in names):
            raise NotSupported("%s() of a data frame with a column without a name" % fn)
        twice = list(dict.fromkeys(k for i, k in enumerate(names) if k in names[:i]))
        if twice:
            if fn == "cross_join":
                raise NotSupported("cross_join() of a data frame with a column name twice")
            raise JoinError(sess, "Input columns in `%s` must be unique." % side, ["✖ Problem with %s." % _listed(twice)],
                            call, fn)
        out.append(cols)
    return out


def _key_bytes(n, count):
    return n * (groups.GROUP_BYTES + count * mem.ELEMENT_BYTES["double"])


def join(sess, call, args, fn):
    given, code = yield from _arguments(sess, call, args, fn)
    x, y = given["x"], given["y"]
    filtering = fn in ("semi_join", "anti_join")

    def read(formal):
        return (yield code[formal]) if formal in code else None
    never = _option(sess, (yield from read("na_matches")), ("na", "never"), call, fn, "na_matches") == "never"
    keep = False if filtering else _keep(sess, (yield from read("keep")), call, fn)
    by_ = yield from read("by")
    cx, cy = _frames(sess, given, call, fn)
    bx, by = dict(cx), dict(cy)
    kx, ky = _keys(sess, by_, bx, by, call, fn)
    suffix = None if filtering else _suffixes(sess, (yield from read("suffix")), call, fn)
    nx, ny = nrow_of(x), nrow_of(y)
    with mem.reserve((nx + ny) * len(kx), "character", (nx, "list"), extra_bytes=_key_bytes(nx + ny, len(kx))):
        keys = [_key_columns(sess, bx[a], by[b], a, b, call, fn) for a, b in zip(kx, ky)]
        errors, one, relationship = (False, False), "all", "many-to-many"
        if not filtering:
            if fn != "full_join":
                errors = _unmatched(sess, (yield from read("unmatched")), call, fn)
            relationship = yield from read("relationship")
            relationship = None if relationship is None or relationship is NULL else _option(
                sess, relationship, ("one-to-one", "one-to-many", "many-to-one", "many-to-many"), call, fn, "relationship")
            one = _option(sess, (yield from read("multiple")), ("all", "any", "first", "last"), call, fn, "multiple")
        found = _matches([k[0] for k in keys], [k[1] for k in keys], nx, ny, never)
        if filtering:
            rows = [i for i in range(nx) if bool(found[i]) == (fn == "semi_join")]
            with mem.reserve(len(rows) * len(cx), "character"):
                return _result(x, [(k, _taken(_column(c, fn), rows)) for k, c in cx], len(rows), rows)
        if one != "all":
            found = [rows and [rows[-1 if one == "last" else 0]] for rows in found]
        outer_x, outer_y = fn in ("left_join", "full_join"), fn in ("right_join", "full_join")
        rest = []
        if outer_y:
            used = _used(found)
            rest = [j for j in range(ny) if j not in used]
        n = sum(len(rows) if rows else outer_x for rows in found) + len(rest)
        if n > _ROWS:
            raise JoinError(sess, "This join would result in more rows than dplyr can handle.",
                            ["ℹ %d rows would be returned. %d rows is the maximum number allowed." % (n, _ROWS),
                             "ℹ Double check your join keys. This error commonly occurs due to a missing join key, or an "
                             "improperly specified join condition."], call, fn)
        _related(sess, found, ny, relationship, errors, call, fn)
        own = cy if keep else [(k, c) for k, c in cy if k not in ky]
        with mem.reserve(n, "integer", (n, "integer"), (n * (len(cx) + len(own)), "character")):
            ix, iy = [], []
            for i, rows in enumerate(found):
                if rows:
                    ix += [i] * len(rows)
                    iy += rows
                elif outer_x:
                    ix.append(i)
                    iy.append(None)
            matched = len(ix)
            ix += [None] * len(rest)
            iy += rest
            merged = {} if keep else dict(zip(kx, keys))
            taken = set(merged)
            other = {k for k, _ in own}
            names = iter(_suffixed([k for k, _ in cx if k not in merged], other, taken, suffix[0]))
            out = []
            for k, c in cx:
                c = _column(c, fn)
                if k in merged:
                    out.append((k, _merged(c, merged[k], ix, iy, matched, fn)))
                else:
                    out.append((next(names), _taken(c, ix)))
            # (y's keys take part, though they aren't kept: beside a key v, y's v.y is v.y.y)
            named = zip([k for k, _ in cy], _suffixed([k for k, _ in cy], bx, set(), suffix[1]))
            names = [new for k, new in named if keep or k not in ky]
            out += zip(names, [_taken(_column(c, fn), iy) for _, c in own])
            return _result(x, out, n)


def _merged(col, key, ix, iy, matched, fn):
    """A key column of the result: x's values, then those of y's unmatched rows."""
    a, b, kind, attrs = key
    if len(ix) > matched and col.attrs and "names" in col.attrs:
        raise NotSupported("%s() by a column whose elements have names" % fn)
    data = [a[i] for i in ix[:matched]] + [b[j] for j in iy[matched:]]
    if col.attrs and "names" in col.attrs:
        names = col.attrs["names"].data
        attrs = {"names": RVector("character", [names[i] for i in ix]), **attrs}
    return RVector(kind, data, dict(attrs) or None)


def cross_join(sess, call, args):
    fn = "cross_join"
    given, code = yield from _arguments(sess, call, args, fn)
    cx, cy = _frames(sess, given, call, fn)
    suffix = _suffixes(sess, (yield code["suffix"]) if "suffix" in code else None, call, fn)
    nx, ny = nrow_of(given["x"]), nrow_of(given["y"])
    n = nx * ny
    if n > _ROWS:
        raise NotSupported("cross_join() of more rows than an integer counts")
    with mem.reserve(n, "integer", (n, "integer"), (n * (len(cx) + len(cy)), "character")):
        ix, iy = [i for i in range(nx) for _ in range(ny)], list(range(ny)) * nx
        bx, by = {k for k, _ in cx}, {k for k, _ in cy}
        out = list(zip(_suffixed([k for k, _ in cx], by, set(), suffix[0]), [_taken(_column(c, fn), ix) for _, c in cx]))
        out += zip(_suffixed([k for k, _ in cy], bx, set(), suffix[1]), [_taken(_column(c, fn), iy) for _, c in cy])
        return _result(given["x"], out, n)


JOINS = {"cross_join": cross_join,
         **{fn: (lambda sess, call, args, fn=fn: join(sess, call, args, fn))
            for fn in ("left_join", "right_join", "inner_join", "full_join", "semi_join", "anti_join")}}
