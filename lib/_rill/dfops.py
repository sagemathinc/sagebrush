"""What functions written for vectors and matrices do with a data frame, and the functions that are about data frames'
rows: as.matrix, data.matrix, t, is.na, anyNA, unique, duplicated, anyDuplicated, complete.cases, na.omit, the
operators and mathematical functions column by column, as.data.frame, expand.grid, stack, unstack, NROW, NCOL and
is.data.frame (R 4.5.3 as a black box, rill-tests/df/).  A first-use module: a builtin given a data frame comes here
through listops.operand() once it has refused it, so a vector's operations never pay for it.

An error or warning that R raises inside one of these functions is shown by its message alone (_plainly).
"""

import contextlib
import itertools

from . import fmt, mem
from .eval import PLAIN, NotSupported, RError, method_call, plain_error
from .factors import is_factor, labels_of, levels_of, make
from .frames import (_auto_rows, _cells, _flag, _is_auto_rows, _is_time_column, _pick, _pick_reservation, _rows_index, _take,
                     class_last, is_df, make_df, make_unique, nrow_of, _repair_names)
from .values import MISSING, NULL, Lang, RList, RVector, Sym, has_class, sym

_NUMBERS = ("logical", "integer", "double")
ARITHMETIC = frozenset(("+", "-", "*", "/", "^", "%%", "%/%"))
COMPARISONS = frozenset(("==", "!=", "<", ">", "<=", ">=", "&", "|"))
# (R's Math group, ?groupGeneric: applied to each column of a data frame)
MATH = frozenset("""abs sign sqrt floor ceiling trunc round signif exp log expm1 log1p log2 log10 cos sin tan cospi sinpi
tanpi acos asin atan cosh sinh tanh acosh asinh atanh lgamma gamma digamma trigamma cumsum cumprod cummax cummin""".split())


# (the attributes na.omit() and expand.grid() give a data frame, which it keeps while its rows are changed, R 4.5.3)
CARRIED = ("na.action", "out.attrs")


def error(message):
    err = RError(message)
    err.bare = True
    return err


@contextlib.contextmanager
def _plainly(sess):
    """An error or warning raised inside, by its message alone: R names a call of its own there."""
    before = len(sess.warnings)
    try:
        yield
    except RError as err:
        raise error(err.message) from None
    finally:
        sess.warnings[before:] = [(None, m) for _, m in sess.warnings[before:]]


def _opts(sess):
    return fmt.Options(sess.options["digits"], sess.options["scipen"], sess.options["width"])


def _arg(args, formal, default=None):
    return next((v for k, v in args if k == formal), default)


def _frame(v):
    return isinstance(v, RList) and is_df(v)


def _names(df):
    return df.attrs["names"].data


def carried(df, what):
    """Refuse a data frame with an attribute that isn't one na.omit() or expand.grid() gives: whether R keeps it here
    isn't known."""
    if set(df.attrs) - {"names", "class", "row.names", *CARRIED}:
        raise NotSupported("%s of a data frame with other attributes" % what)


def renewed(df, cols, names, rn):
    """df with other columns, names and row names, its other attributes kept: names stay where they were, the class
    comes last (R 4.5.3: x[i, j] <- v, rbind(x, y))."""
    attrs = {**df.attrs, "names": RVector("character", names), "row.names": rn}
    attrs["class"] = attrs.pop("class")
    return RList(cols, attrs)


def picked(df, at):
    """df[at], at column positions from 0."""
    index = RVector("integer", [i + 1 for i in at])
    with _pick_reservation(df, nrow_of(df), len(at), (len(at), "integer")):
        return class_last(_pick(df, MISSING, index, False, Lang(sym("["), [(None, sym("x")), (None, sym("ind"))])))


def _columns(df):
    """df's columns as a plain list under their names, what lapply() and unlist() take."""
    return RList(df.data, {"names": df.attrs["names"]})


def _like(df, cols):
    """A plain data frame of these columns under df's names and row names."""
    return make_df(cols, list(_names(df)), df.attrs["row.names"])


# ---------------------------------------------------------------- as a matrix

def _dim_attrs(nr, nc, rows, names):
    attrs = {"dim": RVector("integer", [nr, nc])}
    if rows is not None or names is not None:
        attrs["dimnames"] = RList([NULL if v is None else RVector("character", v) for v in (rows, names)])
    return attrs


def _own_rows(df):
    """df's row names as a matrix takes them: none when df's rows are only numbered, or there are none."""
    rn = df.attrs["row.names"]
    return None if _is_auto_rows(rn) or not rn.data else [str(r) for r in rn.data]


def as_matrix(sess, df, force=None):
    """as.matrix() of a data frame: numbers and logicals as their widest type; with any other column everything as
    strings, a column of numbers formatted together (so "1.5" beside "10.0"), NA and NaN as NA.  force:
    rownames.force =, TRUE or FALSE."""
    nr, nc = nrow_of(df), len(df.data)
    rows = _own_rows(df) if force is None else [str(r) for r in df.attrs["row.names"].data] if force else None
    names = list(_names(df))
    if not nr or not nc:
        attrs = _dim_attrs(nr, nc, rows, names if nc else None)
        # (with no columns the dimnames are there and hold nothing, R 4.5.3)
        attrs.setdefault("dimnames", RList([NULL, NULL]))
        return RVector("logical", [], attrs)
    text = any(is_factor(c) or _is_time_column(c) or c.type == "character" for c in df.data)
    if any(c.type not in _NUMBERS + ("character",) for c in df.data):
        raise NotSupported("as.matrix() of a data frame with a column of this kind")
    from .base import RANK, coerce
    kind = "character" if text else max((c.type for c in df.data), key=RANK.get)
    with mem.reserve(nr * nc, kind, (nr, kind), (nr + nc, "character")):
        out = []
        for c in df.data:
            if is_factor(c):
                out += labels_of(c)
            elif not text:
                out += coerce(c, kind)
            elif c.type == "logical" and not c.attrs:
                out += [None if e is None else "TRUE" if e else "FALSE" for e in c.data]
            elif c.type == "character":
                out += c.data
            else:
                cells = _cells(c, _opts(sess))
                wide = max(len(s) for s in cells)
                out += [None if e is None or e != e else s.rjust(wide) for e, s in zip(c.data, cells)]
        return RVector(kind, out, _dim_attrs(nr, nc, rows, names))


def as_matrix_(sess, call, args):
    x, force = _arg(args, "x"), _arg(args, "rownames.force")
    if _frame(x):
        if force is not None and not (isinstance(force, RVector) and force.type == "logical" and len(force.data) == 1):
            raise NotSupported("as.matrix(rownames.force =) other than TRUE, FALSE or NA")
        return as_matrix(sess, x, None if force is None else force.data[0])
    if force is not None or len(args) > 1:
        raise NotSupported("as.matrix() of something other than a data frame with more arguments")
    if x is NULL:
        raise error("'data' must be of a vector type, was 'NULL'")
    if isinstance(x, RVector) and x.attrs and "dim" in x.attrs and "class" not in x.attrs and \
            len(x.attrs["dim"].data) == 2:
        return x
    if is_factor(x) and set(x.attrs) == {"levels", "class"}:
        with mem.reserve(len(x.data), "character"):
            return RVector("character", labels_of(x), _dim_attrs(len(x.data), 1, None, None))
    if not isinstance(x, RVector) or (x.attrs and set(x.attrs) != {"names"}):
        raise NotSupported("as.matrix() of this kind of value")
    names = x.attrs["names"].data if x.attrs else None
    if names is not None and None in names:
        raise NotSupported("as.matrix() of a vector with a missing name")
    return RVector(x.type, x.data, _dim_attrs(len(x.data), 1, names and list(names), None))


def data_matrix(sess, call, args):
    """data.matrix(): every column as numbers, a factor as its codes, strings as the codes of their factor."""
    x = _arg(args, "frame")
    if len(args) != 1:
        raise NotSupported("data.matrix() with more arguments")
    if not _frame(x):
        if isinstance(x, RVector) and x.type in _NUMBERS and x.attrs and set(x.attrs) <= {"dim", "dimnames"}:
            return x
        raise NotSupported("data.matrix() of something other than a data frame or a matrix")
    nr, nc = nrow_of(x), len(x.data)
    if not nr or not nc:
        raise NotSupported("data.matrix() of an empty data frame")
    cols = []
    with mem.reserve(nr * nc, "double", (nr, "character"), (nr * nc, "double")):
        for c in x.data:
            if c.type == "character":
                from .mkfactor import factor
                c = factor(sess, call, [("x", RVector("character", c.data))])
            if c.type not in _NUMBERS:
                raise NotSupported("data.matrix() of a data frame with a column of this kind")
            cols.append(RVector("integer", [None if e is None else int(e) for e in c.data])
                        if c.type == "logical" else c)
        from .base import coerce
        kind = "double" if any(c.type == "double" for c in cols) else "integer"
        return RVector(kind, [e for c in cols for e in coerce(c, kind)], _dim_attrs(nr, nc, _own_rows(x), list(_names(x))))


# ---------------------------------------------------------------- missing values

def _missing(c):
    return [e is None or e != e for e in c.data]


def _is_na(sess, name, f, e, args):
    df = args[0][1]
    nr, nc = nrow_of(df), len(df.data)
    with mem.reserve(nr * nc, "logical", (nr + nc, "character")):
        return RVector("logical", [m for c in df.data for m in _missing(c)],
                       _dim_attrs(nr, nc, _own_rows(df), list(_names(df)) if nc else None))


def any_na(sess, call, args):
    """anyNA(x, recursive = FALSE): of a list, whether an element of one value is missing; recursive, any value."""
    x, deep = _arg(args, "x"), _arg(args, "recursive")
    deep = _flag(deep, "anyNA(recursive =)") if deep is not None else False
    if x is NULL:
        return RVector("logical", [False])
    if isinstance(x, RVector):
        return RVector("logical", [any(e is None or e != e for e in x.data)])
    if not isinstance(x, RList):
        raise NotSupported("anyNA() of this kind of value")
    whole = deep or _frame(x)
    for v in x.data:
        if isinstance(v, RList) or not isinstance(v, RVector) and v is not NULL:
            raise NotSupported("anyNA() of a list with an element of this kind")
        if v is not NULL and (whole or len(v.data) == 1) and any(e is None or e != e for e in v.data):
            return RVector("logical", [True])
    return RVector("logical", [False])


def complete_cases(sess, call, args):
    """complete.cases(...): the rows of vectors, matrices, data frames and lists of vectors with nothing missing."""
    cols, counts = [], []
    for _, v in args:
        if isinstance(v, RVector) and v.attrs and "dim" in v.attrs:
            d = v.attrs["dim"].data
            if len(d) != 2:
                raise NotSupported("complete.cases() of this kind of value")
            counts.append(d[0])
            cols.extend((v.data, j * d[0]) for j in range(d[1]))
        elif isinstance(v, RVector):
            counts.append(len(v.data))
            cols.append((v.data, 0))
        elif isinstance(v, RList):
            if not _frame(v) and v.attrs and set(v.attrs) != {"names"}:
                raise NotSupported("complete.cases() of this kind of value")
            for c in v.data:
                if not isinstance(c, RVector) or c.attrs and "dim" in c.attrs:
                    raise NotSupported("complete.cases() of a list with an element of this kind")
                counts.append(len(c.data))
                cols.append((c.data, 0))
            if _frame(v):
                counts.append(nrow_of(v))
        else:
            raise NotSupported("complete.cases() of this kind of value")
    if not counts:
        raise error("no input has determined the number of cases")
    if len(set(counts)) != 1:
        raise error("not all arguments have the same length")
    n = counts[0]
    with mem.reserve(n, "logical"):
        ok = [True] * n
        for data, at in cols:
            for i in range(n):
                x = data[at + i]
                if x is None or x != x:
                    ok[i] = False
        return RVector("logical", ok)


def _rows(df, keep):
    """df[keep, ] for 0-based rows (its row names given from then on, as `[` gives them)."""
    index = RVector("integer", [r + 1 for r in keep])
    with _pick_reservation(df, len(keep), len(df.data), (len(keep), "integer")):
        return _pick(df, index, MISSING, False, None)


def na_omit(sess, call, args):
    """na.omit(x): x without its missing values, or a data frame without the rows that have one; attribute na.action
    says which (none when nothing is missing, and none for dates)."""
    if len(args) != 1:
        raise NotSupported("na.omit() with more arguments")
    x = args[0][1]
    if x is NULL or isinstance(x, RList) and not _frame(x):
        return x
    if isinstance(x, RVector) and x.attrs and "dim" in x.attrs or not isinstance(x, (RVector, RList)):
        raise NotSupported("na.omit() of this kind of value")
    frame = isinstance(x, RList)
    if frame:
        n = nrow_of(x)
        with mem.reserve(n, "logical"):
            gone = [False] * n
            for c in x.data:
                gone = [a or b for a, b in zip(gone, _missing(c))]
    else:
        gone = _missing(x)
    # (a data frame's other attributes stay, between the names and the row names, na.action in its place or last,
    # R 4.5.3)
    others = {k: v for k, v in x.attrs.items() if k not in ("names", "row.names", "class")} if frame else {}
    if True not in gone:
        if not frame:
            return x
        # (automatic row names are given ones from then on: as.matrix() shows them, R 4.5.3)
        rn = x.attrs["row.names"]
        return RList(x.data, {"names": x.attrs["names"], **others, "row.names": RVector(rn.type, rn.data),
                              "class": x.attrs["class"]})
    names = x.attrs["row.names"] if frame else x.attrs.get("names") if x.attrs else None
    with mem.reserve(len(gone), "integer", (len(gone), "character"), (len(gone), "double")):
        omitted = [i for i, g in enumerate(gone) if g]
        kept = [i for i, g in enumerate(gone) if not g]
        action = RVector("integer", [i + 1 for i in omitted], {})
        if names is not None:
            action.attrs["names"] = RVector("character", [str(names.data[i]) for i in omitted])
        action.attrs["class"] = RVector("character", ["omit"])
        if frame:
            out = _rows(x, kept)
            out.attrs = {"names": out.attrs["names"], **others, "row.names": out.attrs["row.names"],
                         "class": x.attrs["class"]}
            out.attrs["na.action"] = action
            return out
        out = _take(x, kept)
        attrs = dict(out.attrs or {})
        if names is not None:
            attrs = {"names": RVector("character", [names.data[i] for i in kept]), **attrs}
        if not _is_time_column(x):
            if set(x.attrs or ()) - {"names"}:
                raise NotSupported("na.omit() of a value of this class")
            attrs["na.action"] = action
        return RVector(out.type, out.data, attrs or None)


# ---------------------------------------------------------------- rows seen before

_NAN = object()


def _key(e):
    # (NaN is one value, apart from NA; 0 and -0 are equal)
    return _NAN if e is not None and e != e else e


def _repeats(df, last):
    """Whether each row of df repeats an earlier one (a later one when last), each value compared exactly."""
    n = nrow_of(df)
    if n and not df.data:
        raise NotSupported("the repeated rows of a data frame without columns")
    seen, out = set(), [False] * n
    rows = range(n - 1, -1, -1) if last else range(n)
    cols = [labels_of(c) if is_factor(c) else c.data for c in df.data]
    for r in rows:
        k = tuple([_key(c[r]) for c in cols])
        if k in seen:
            out[r] = True
        else:
            seen.add(k)
    return out


def _repeats_reservation(df):
    # (a key per row: a tuple of the values, which it shares with the columns, and its place in the set of those seen)
    n = nrow_of(df)
    return mem.reserve(n, "logical", (n * len(df.data), "list"), (n, "character"))


def _last(args, what):
    if any(k not in ("x", None, "fromLast") for k, _ in args) or args[0][0] == "fromLast":
        raise NotSupported("%s() of a data frame with these arguments" % what)
    v = _arg(args, "fromLast")
    return _flag(v, what + "(fromLast =)") if v is not None else False


def _duplicated(sess, name, f, e, args):
    with _repeats_reservation(args[0][1]):
        return RVector("logical", _repeats(args[0][1], _last(args, name)))


def _unique(sess, name, f, e, args):
    df = args[0][1]
    with _repeats_reservation(df):
        flags = _repeats(df, _last(args, name))
        return _rows(df, [i for i, d in enumerate(flags) if not d])


def any_duplicated(sess, call, args):
    """anyDuplicated(x): the first position whose value repeats an earlier one (from the end with fromLast), else 0."""
    x = _arg(args, "x")
    if _frame(x):
        with _repeats_reservation(x):
            flags = _repeats(x, _last(args, "anyDuplicated"))
    elif x is NULL:
        flags = []
    elif isinstance(x, RVector):
        flags = sess.builtins["duplicated"](sess, call, args).data
    else:
        raise NotSupported("anyDuplicated() of this kind of value")
    at = [i for i, d in enumerate(flags) if d]
    return RVector("integer", [0 if not at else (at[-1] if _last(args, "anyDuplicated") else at[0]) + 1])


# ---------------------------------------------------------------- operators, column by column

def _operand_columns(v, nr, nc, op):
    """The other operand of an operator on a data frame of nr rows and nc columns, a vector for each column: a data
    frame's or matrix's columns, a list's elements, or a vector recycled down the columns one after another."""
    if _frame(v):
        if nrow_of(v) != nr or len(v.data) != nc:
            raise error("\u2018%s\u2019 only defined for equally-sized data frames" % op)
        return v.data
    if isinstance(v, RVector) and v.attrs and "dim" in v.attrs:
        if set(v.attrs) - {"dim", "dimnames"} or list(v.attrs["dim"].data) != [nr, nc]:
            raise NotSupported("an operator on a data frame and a matrix of another size")
        return [RVector(v.type, [v.data[j * nr + i] for i in range(nr)]) for j in range(nc)]
    if type(v) is RList and (not v.attrs or set(v.attrs) == {"names"}):
        if len(v.data) != nc or any(not isinstance(c, RVector) or c.attrs or len(c.data) not in (1, nr) for c in v.data):
            raise NotSupported("an operator on a data frame and this list")
        return v.data
    if not isinstance(v, RVector) or (v.attrs and set(v.attrs) != {"names"}) or not v.data:
        raise NotSupported("an operator on a data frame and this kind of value")
    n = len(v.data)
    if n == 1:
        return [RVector(v.type, v.data)] * nc
    data = v.data
    return [RVector(v.type, [data[(j * nr + i) % n] for i in range(nr)]) for j in range(nc)]


def _column_operand(c):
    """A column as an operand: without its names."""
    if is_factor(c) or _is_time_column(c) or not c.attrs:
        return c
    return RVector(c.type, c.data)


def _factor_compared(sess, name, a, b, n):
    """A comparison of two columns, one at least a factor: == and != by the labels, another NA with a warning."""
    sides = [v for v in (a, b) if is_factor(v)]
    if any(_is_time_column(v) for v in (a, b)) or any(None in levels_of(v) for v in sides):
        raise NotSupported("a comparison of a factor and this kind of value")
    if name not in ("==", "!="):
        if any(has_class(v, "ordered") for v in sides) or name not in COMPARISONS or name in ("&", "|"):
            raise NotSupported("%s of a data frame with a factor" % name)
        sess.warn("\u2018%s\u2019 not meaningful for factors" % name)
        return RVector("logical", [None] * n)
    if len(sides) == 2 and set(levels_of(a)) != set(levels_of(b)):
        raise NotSupported("a comparison of factors with different levels")
    from .base import coerce
    x, y = (labels_of(v) if is_factor(v) else coerce(v, "character") for v in (a, b))
    if len(x) != len(y):
        x, y = (v * n if len(v) == 1 else v for v in (x, y))
    return RVector("logical", [None if p is None or q is None else (p == q) == (name == "==") for p, q in zip(x, y)])


def _operator(sess, name, f, e, args):
    first = next(v for _, v in args if _frame(v))
    nr, nc = nrow_of(first), len(first.data)
    if len(first.attrs["class"].data) != 1 and _own_rows(first):
        raise NotSupported("an operator on this kind of data frame")
    with mem.reserve(2 * nr * nc, "character", (nr + nc, "character")), _plainly(sess):
        call = Lang(sym(name), [(None, sym("x")), (None, sym("y"))][:len(args)])
        if len(args) == 1:
            sides = [first.data]
        else:
            sides = [_operand_columns(v, nr, nc, name) for _, v in args]
        out = [_factor_compared(sess, name, sides[0][j], sides[1][j], nr) if len(sides) == 2 and (
                   is_factor(sides[0][j]) or is_factor(sides[1][j])) else
               f(sess, call, [(None, _column_operand(s[j])) for s in sides]) for j in range(nc)]
    if any(not isinstance(c, RVector) or len(c.data) != nr for c in out):
        raise NotSupported("an operator on a data frame with a column of this kind")
    if name in ARITHMETIC:
        return _like(first, out)
    data = [v for c in out for v in c.data]
    return RVector("logical", data, _dim_attrs(nr, nc, _own_rows(first), list(_names(first)) if nc else None))


def _not(sess, name, f, e, args):
    df = args[0][1]
    with mem.reserve(nrow_of(df) * len(df.data), "character"), _plainly(sess):
        if not nrow_of(df) or not df.data:
            raise NotSupported("! of an empty data frame")
        if any(c.attrs and "class" in c.attrs for c in df.data):
            # (R gives a factor's column as NA, with a warning)
            raise NotSupported("! of a data frame with a column of this kind")
        return f(sess, Lang(sym("!"), [(None, sym("x"))]), [(None, as_matrix(sess, df))])


def math_(sess, name, f, e, args):
    df, more = args[0][1], args[1:]
    if not _frame(df):
        raise NotSupported("%s() of this kind of data frame" % name)
    bad = [nm for nm, c in zip(_names(df), df.data) if c.type not in _NUMBERS or is_factor(c) or _is_time_column(c)]
    if bad:
        raise error("non-numeric-alike variable(s) in data frame: %s" % ", ".join(bad))
    with mem.reserve(nrow_of(df) * len(df.data), "double"), _plainly(sess):
        call = Lang(sym(name), [(None, sym("x"))] + [(None, sym("y"))] * len(more))
        out = [f(sess, call, [(args[0][0], RVector(c.type, c.data))] + more) for c in df.data]
        # (the frame with its attributes, so a tibble stays one: sqrt(tibble(a = 4)); an operator gives a plain data
        # frame, R 4.5.3 with tibble 3.3)
        return renewed(df, [RVector(c.type, c.data) for c in out], list(_names(df)), df.attrs["row.names"])


# ---------------------------------------------------------------- one element, and a column that isn't there

def frame_element(df, i, col):
    """df[[i, j]], col being column j: the element of row i, a position or a name (matched as df[i, ] matches it)."""
    if not (type(col) is RVector and isinstance(i, RVector) and not i.attrs and len(i.data) == 1 and i.data[0] is not None
            and i.type in ("character", "integer", "double")):
        raise NotSupported("[[ on a data frame with these subscripts")
    r = _rows_index(df, i, None)
    if len(r) != 1 or r[0] is None:
        raise NotSupported("[[ on a data frame with a row it doesn't have")
    return _take(col, r)


def undefined_columns(call):
    """The error for columns a data frame doesn't have: named, for a call of [, by its method (R 4.5.3)."""
    if not (isinstance(call, Lang) and isinstance(call.fn, Sym) and call.fn.name == "["):
        return plain_error("undefined columns selected")
    err = RError("undefined columns selected", method_call(call, "[.data.frame"))
    err.frames = ("[", "[.data.frame")
    return err


# ---------------------------------------------------------------- as.data.frame()

def as_data_frame(sess, call, args):
    """as.data.frame(x, row.names =, stringsAsFactors =): a matrix's columns V1, V2, ... where it has no names; a list
    as data.frame() takes it; a vector one column named by its expression, or by nm =; a table its cells' levels
    and counts (Freq, or responseName =)."""
    from .dfbind import argument_name
    from .frames import data_frame
    x = _arg(args, "x")
    known = ("x", "row.names", "stringsAsFactors", "nm", "responseName")
    if any(k not in known for k, _ in args):
        raise NotSupported("as.data.frame() with these arguments")
    strings = _arg(args, "stringsAsFactors")
    strings = None if strings is None else _flag(strings, "as.data.frame(stringsAsFactors =)")
    rows, nm, response = _arg(args, "row.names"), _arg(args, "nm"), _arg(args, "responseName")
    given = [("row.names", rows)] if rows is not None else []
    options = [("stringsAsFactors", RVector("logical", [bool(strings)]))]
    unchecked = [("check.names", RVector("logical", [False]))]
    inner = Lang(sym("data.frame"), [(None, sym("x"))])
    table = isinstance(x, RVector) and x.attrs and "class" in x.attrs and list(x.attrs["class"].data) == ["table"]
    if response is not None and not table or nm is not None and (not isinstance(x, RVector) or "dim" in (x.attrs or ())):
        raise NotSupported("as.data.frame() with these arguments")
    if x is NULL:
        return class_last(make_df([], [], _auto_rows(0)))
    if _frame(x):
        if given or strings is not None:
            raise NotSupported("as.data.frame() of a data frame with more arguments")
        if len(x.attrs["class"].data) == 1:
            return x
        if list(x.attrs["class"].data) != ["tbl_df", "tbl", "data.frame"]:
            raise NotSupported("as.data.frame() of this kind of data frame")
        out = make_df(x.data, list(_names(x)), x.attrs["row.names"])
        # (a tibble's order, R 4.5.3 with tibble 3.3)
        return RList(out.data, {k: out.attrs[k] for k in ("row.names", "names", "class")})
    if table:
        if given:
            raise NotSupported("as.data.frame(row.names =) of a table")
        return table_frame(x, "Freq" if response is None else _one_string(response, "responseName"), strings)
    with _plainly(sess):
        if isinstance(x, RVector) and x.attrs and "dim" in x.attrs:
            return _matrix_frame(sess, x, given, options, unchecked, inner, data_frame)
        if type(x) is RList:
            out = data_frame(sess, inner, [(None, x)] + given + options)
            return out if x.data else class_last(out)
        if not isinstance(x, RVector):
            raise NotSupported("as.data.frame() of this kind of value")
        if nm is not None:
            name = _one_string(nm, "nm")
        else:
            name = argument_name(next((a for k, a in call.args if k in ("x", None)), None) or x)
        if given and given[0][1] is NULL:
            # (as if not given: the vector's names are the row names, R 4.5.3)
            given = []
        own = x.attrs.get("names") if x.attrs else None
        if own is not None and None in own.data and not given:
            # (R's row name for it is a missing one)
            raise NotSupported("as.data.frame() of a vector with a missing name")
        if not x.data and not given:
            # (no elements: text row names, none of them, R 4.5.3)
            given = [("row.names", RVector("character", []))]
        return class_last(data_frame(sess, inner, [(name, x)] + given + options + unchecked))


def _one_string(v, what):
    if isinstance(v, RVector) and v.type == "character" and len(v.data) == 1 and v.data[0]:
        return v.data[0]
    raise NotSupported("as.data.frame(%s =) other than one string" % what)


def _matrix_frame(sess, x, given, options, unchecked, inner, data_frame):
    from .mat import dimnames, dims
    d = dims(x)
    if d is None or set(x.attrs) - {"dim", "dimnames"}:
        raise NotSupported("as.data.frame() of this kind of matrix")
    nr, nc = d
    rn, cn = dimnames(x, named=True)
    if rn is not None and None in rn.data or cn is not None and None in cn.data:
        raise NotSupported("as.data.frame() of a matrix with a missing name")
    names = ["V%d" % (j + 1) if cn is None or not cn.data[j] else cn.data[j] for j in range(nc)]
    with mem.reserve(nr * nc, x.type, (nr, "character")):
        data = list(x.data)
        cols = [RVector(x.type, data[j * nr:(j + 1) * nr]) for j in range(nc)]
        if rn is not None and (not given or given[0][1] is NULL):
            # (row names that repeat are made syntactic and unique, "1", "1" X1 and X1.1; others stay as they are)
            own = list(rn.data)
            if options and options[0][1].data[0] and x.type == "character":
                # (R leaves the row names on the factors)
                raise NotSupported("as.data.frame(stringsAsFactors = TRUE) of a matrix of strings with row names")
            given = [("row.names", RVector("character", own if len(set(own)) == len(own) else _repair_names(own)))]
        if not nc:
            return make_df([], [], given[0][1] if given and isinstance(given[0][1], RVector) else _auto_rows(nr))
        out = data_frame(sess, Lang(inner.fn, inner.args * nc), [("x", c) for c in cols] + given + options + unchecked)
        out.attrs["names"] = RVector("character", names)
        return out


def table_frame(x, response="Freq", strings=None):
    """A table as a data frame: a column for each of its factors, the first varying fastest, then its counts."""
    if set(x.attrs) != {"dim", "dimnames", "class"}:
        raise NotSupported("as.data.frame() of a table with other attributes")
    dim, dn = x.attrs["dim"].data, x.attrs["dimnames"]
    if 0 in dim or any(not isinstance(v, RVector) for v in dn.data):
        raise NotSupported("as.data.frame() of an empty table")
    tags = dn.attrs["names"].data if dn.attrs else [""] * len(dim)
    names = [t or "Var%d" % (k + 1) for k, t in enumerate(tags)]
    n = len(x.data)
    with mem.reserve(n * (len(dim) + 1), "character"):
        cols, step = [], 1
        for k, size in enumerate(dim):
            codes = [i // step % size + 1 for i in range(n)]
            labels = list(dn.data[k].data)
            # (a missing level, table(useNA =)'s, is a missing value, R 4.5.3)
            # (a level that repeats is one level, R 4.5.3)
            levels = list(dict.fromkeys(s for s in labels if s is not None))
            if strings is False:
                cols.append(RVector("character", [labels[c - 1] for c in codes]))
            else:
                at = {s: j + 1 for j, s in enumerate(levels)}
                cols.append(make([at.get(labels[c - 1]) for c in codes], levels))
            step *= size
        # (the names are made syntactic and unique together: table(Freq = 1:2)'s are Freq and Freq.1, R 4.5.3)
        return make_df(cols + [RVector(x.type, list(x.data))], _repair_names(names + [response]), _auto_rows(n))


# ---------------------------------------------------------------- expand.grid, stack, unstack

def expand_grid(sess, call, args):
    """expand.grid(..., stringsAsFactors = TRUE): a row for every combination, the first factor varying fastest."""
    items, strings, keep = [], True, True
    for k, v in args:
        if k == "stringsAsFactors":
            strings = _flag(v, "expand.grid(stringsAsFactors =)")
        elif k == "KEEP.OUT.ATTRS":
            keep = _flag(v, "expand.grid(KEEP.OUT.ATTRS =)")
        else:
            items.append((k, v))
    if len(items) == 1 and isinstance(items[0][1], RList) and not is_df(items[0][1]):
        v = items[0][1]
        tags = v.attrs["names"].data if v.attrs and "names" in v.attrs else [None] * len(v.data)
        items = list(zip(tags, v.data))
    if not items:
        return make_df([], [], _auto_rows(0))
    total = 1
    for _, v in items:
        if not isinstance(v, RVector) or v.type not in _NUMBERS + ("character",) or \
                (v.attrs and set(v.attrs) != {"names"} and not is_factor(v) and not has_class(v, "Date")):
            raise NotSupported("expand.grid() of this kind of value")
        if v.attrs and "names" in v.attrs:
            # (R keeps the names on the column, where data.frame(), rbind() and others then find them)
            raise NotSupported("expand.grid() of a vector with element names")
        total *= len(v.data)
    names = [k or "Var%d" % (i + 1) for i, (k, _) in enumerate(items)]
    with mem.reserve(total * len(items), "character", (total, "integer")):
        cols, step = [], 1
        for _, v in items:
            size = len(v.data)
            at = [i // step % size for i in range(total)]
            if strings and v.type == "character":
                levels = list(dict.fromkeys(e for e in v.data if e is not None))
                code = {s: j + 1 for j, s in enumerate(levels)}
                v = make([code.get(e) for e in v.data], levels)
            cols.append(_take(v, at))
            step *= size
        out = make_df(cols, names, _auto_rows(total))
        rows = out.attrs.pop("row.names")
        if keep:
            shown = []
            for nm, (_, v) in zip(names, items):
                if not total:
                    shown.append(NULL)
                    continue
                if is_factor(v) or v.type == "character":
                    text = labels_of(v) if is_factor(v) else v.data
                else:
                    # (numbers to a common width, R 4.5.3: "a= 1.5", "a=10.0"; logicals and dates as they are)
                    text = _cells(v, _opts(sess))
                    wide = max(len(t) for t in text) if v.type in ("integer", "double") and not has_class(v, "Date") else 0
                    text = [t.rjust(wide) for t in text]
                shown.append(RVector("character", ["%s=%s" % (nm, "NA" if s is None else s) for s in text]))
            tags = [k or "" for k, _ in items]
            out.attrs["out.attrs"] = RList(
                [RVector("integer", [len(v.data) for _, v in items],
                         {"names": RVector("character", tags)} if any(tags) else None),
                 RList(shown, {"names": RVector("character", list(names))})],
                {"names": RVector("character", ["dim", "dimnames"])})
            cls = out.attrs.pop("class")
            out.attrs["class"] = cls
        out.attrs["row.names"] = rows
        return out


def _selected(sess, df, expr):
    """stack(select =)'s columns of a data frame: the names stand for the columns' numbers, as in subset()."""
    from .subset import SelectScope, _evaluate
    scope = SelectScope()
    names = _names(df)
    with mem.reserve(len(names), "character", (len(names), "integer")):
        for k, nm in enumerate(names):
            scope.setdefault(nm, RVector("integer", [k + 1]))
        cols = _evaluate(sess, expr, scope)
        return _pick(df, MISSING, cols, False, Lang(sym("["), [(None, sym("x"))]))


def stack(sess, call, args):
    """stack(x, select =, drop =): the vectors of a list or data frame one below another (values), and the name of each
    (ind).  A factor or another value with a class is left out with a warning, NULL too."""
    x = args[0][1]
    more = dict(args[1:])
    if len(more) != len(args) - 1 or set(more) - {"select", "drop"}:
        raise NotSupported("stack() with these arguments")
    drop = "drop" in more and _flag(sess.evaluate(more["drop"].expr), "stack(drop =)")
    frame = isinstance(x, RList) and x.attrs and is_df(x)
    if "select" in more:
        if sess.frame is not None:
            raise NotSupported("stack(select =) inside a function")
        if not frame:
            raise NotSupported("stack(select =) of something other than a data frame")
        x = _selected(sess, x, more["select"].expr)
    if not isinstance(x, (RVector, RList)) or not (x.attrs and "names" in x.attrs) or \
            not frame and set(x.attrs) != {"names"}:
        raise NotSupported("stack() of this kind of value")
    names = list(x.attrs["names"].data)
    if None in names or "" in names:
        raise NotSupported("stack() of this kind of list")
    if frame:
        # (a column's name that repeats is made unique, x and x.1, a list's isn't, R 4.5.3)
        names = make_unique(names)
    parts = [RVector(x.type, [v]) for v in x.data] if isinstance(x, RVector) else x.data
    if any(isinstance(v, RList) for v in parts):
        raise NotSupported("stack() of a list with an element of this kind")
    kept = [(nm, v) for nm, v in zip(names, parts)
            if isinstance(v, RVector) and not (v.attrs and set(v.attrs) - {"names"})]
    method = "stack.data.frame" if frame else "stack.default"
    own = method_call(call, method)
    if len(kept) < len(parts):
        if any(isinstance(v, RVector) and v.attrs and not set(v.attrs) <= {"names"} | {"levels", "class", "units"} for v in parts):
            raise NotSupported("stack() of a list with an element of this kind")
    if not kept:
        err = RError("no vector columns were selected" if frame else "at least one vector element is required", own)
        err.frames = ("stack", method)
        raise err
    if len(kept) < len(parts):
        sess.warn("non-vector %s will be ignored" % ("columns" if frame else "elements"), own)
    if any(v.type not in _NUMBERS + ("character",) for _, v in kept):
        raise NotSupported("stack() of a list with an element of this kind")
    from .base import RANK, coerce
    kind = max((v.type for _, v in kept), key=RANK.get)
    total = sum(len(v.data) for _, v in kept)
    with mem.reserve(total, kind, (total, "integer"), (total, "integer"), (total, "character")):
        values = [e for _, v in kept for e in coerce(v, kind)]
        levels = list(dict.fromkeys(nm for nm, v in kept if v.data or not drop))
        code = {nm: k + 1 for k, nm in enumerate(levels)}
        codes = [code[nm] for nm, v in kept for _ in v.data]
        rn = _auto_rows(total)
        if any(v.attrs for _, v in kept):
            # (the elements' names are the rows', unless one comes twice: R 4.5.3)
            own = [e for _, v in kept for e in (v.attrs["names"].data if v.attrs else [""] * len(v.data))]
            if None in own:
                raise NotSupported("stack() of a vector with a missing name")
            if len(set(own)) == total:
                rn = RVector("character", own)
        return make_df([RVector(kind, values), make(codes, levels)], ["values", "ind"], rn)


def _unstack_sides(sess, x, args):
    """unstack()'s values and groups: the columns its formula names, or of two columns the first by the second."""
    names = list(_names(x))
    form = args[1][1] if len(args) == 2 and args[1][0] in (None, "form") else None
    if form is None:
        if len(args) != 1 or len(names) != 2:
            raise NotSupported("unstack() with these arguments")
        return x.data
    if not isinstance(form, Lang) or getattr(form.fn, "name", None) != "~" or len(form.args) != 2:
        raise NotSupported("unstack() with this formula")
    out = []
    for _, side in form.args:
        if not isinstance(side, Sym) or names.count(side.name) != 1:
            raise NotSupported("unstack() with a formula of something other than two columns")
        out.append(x.data[names.index(side.name)])
    return out


def unstack(sess, call, args):
    """unstack(x, form): the first side's values split by the second's groups, a column for each when they are as long,
    one column res when each has one value, else a list."""
    x = args[0][1]
    if not _frame(x):
        raise NotSupported("unstack() of something other than a data frame")
    values, ind = _unstack_sides(sess, x, args)
    n = nrow_of(x)
    if not is_factor(ind):
        if ind.attrs and set(ind.attrs) != {"names"}:
            raise NotSupported("unstack() of this data frame")
        from .mkfactor import factor
        with _plainly(sess):
            ind = factor(sess, Lang(sym("factor"), [(None, sym("x"))]), [("x", RVector(ind.type, ind.data))])
    levels = list(levels_of(ind))
    if _is_time_column(values):
        # (the columns are the dates' numbers, R 4.5.3)
        values = RVector(values.type, values.data)
    if "" in levels:
        # (R names that column by its values' text)
        raise NotSupported("unstack() with an empty group name")
    if values.attrs and set(values.attrs) != {"names"} or None in levels or not n:
        raise NotSupported("unstack() of this data frame")
    with mem.reserve(n, values.type, (len(levels), "list")):
        groups = [[] for _ in levels]
        for e, c in zip(values.data, ind.data):
            if c is not None:
                groups[c - 1].append(e)
        cols = [RVector(values.type, g) for g in groups]
        sizes = {len(g) for g in groups}
        if sizes <= {0, 1}:
            # (a value or none for each level: one column, NA where a level has none, logical when none has any,
            # R 4.5.3)
            col = RVector(values.type if 1 in sizes else "logical", [g[0] if g else None for g in groups])
            return make_df([col], ["res"], RVector("character", levels))
        if len(sizes) != 1:
            return RList([c if c.data else NULL for c in cols], {"names": RVector("character", levels)})
        return make_df(cols, _repair_names(levels), _auto_rows(sizes.pop()))


# ---------------------------------------------------------------- extents

def is_data_frame(sess, call, args):
    x = _arg(args, "x")
    c = x.attrs.get("class") if isinstance(x, (RList, RVector)) and x.attrs else None
    return RVector("logical", [c is not None and "data.frame" in c.data])


def _extent(which):
    def extent(sess, call, args):
        x = _arg(args, "x")
        d = [nrow_of(x), len(x.data)] if _frame(x) else \
            x.attrs["dim"].data if isinstance(x, (RVector, RList)) and x.attrs and "dim" in x.attrs else None
        if d is None:
            if x is not NULL and not isinstance(x, (RVector, RList)):
                raise NotSupported("NROW() and NCOL() of this kind of value")
            # (a vector is one column; NROW(NULL) and NCOL(NULL) are 0, R 4.5.3)
            d = [0 if x is NULL else len(x.data), 1]
            if which and x is NULL:
                d[1] = 0
        elif len(d) < 2:
            d = [d[0], 1]
        return RVector("integer", [d[which]])
    return extent


# ---------------------------------------------------------------- what a builtin's refusal of a data frame becomes

def _on_matrix(sess, name, f, e, args):
    """A function of a matrix, given the data frame's."""
    return f(sess, e, [(k, as_matrix(sess, v) if _frame(v) else v) for k, v in args])


def _on_list(sess, name, f, e, args):
    if name == "as.list" and set(args[0][1].attrs) - {"names", "row.names", "class"}:
        # (R keeps the attributes on the list)
        raise NotSupported("as.list() of a data frame with other attributes")
    return f(sess, e, [(args[0][0], _columns(args[0][1]))] + args[1:])


def _droplevels(sess, name, f, e, args):
    """droplevels(x, except =, exclude =) of a data frame: each factor's, but the columns except picks."""
    df = args[0][1]
    kept, more = (), []
    for k, v in args[1:]:
        if k == "except" and isinstance(v, RVector) and not v.attrs and None not in v.data and \
                (v.type == "character" or v.type in ("integer", "double") and all(p >= 1 for p in v.data)):
            names = _names(df)
            kept = {names.index(p) for p in v.data if p in names} if v.type == "character" else {int(p) - 1 for p in v.data}
        elif k == "exclude":
            more.append((k, v))
        else:
            raise NotSupported("droplevels() of a data frame with these arguments")
    out = RList([f(sess, e, [("x", c)] + more) if is_factor(c) and j not in kept else c for j, c in enumerate(df.data)],
                dict(df.attrs))
    return class_last(out)


def _index(sess, name, f, e, args):
    """x[m], m a matrix: as.matrix(x)[m]'s values; None for another subscript."""
    df = args[0][1]
    m = args[1][1] if len(args) == 2 else None
    if not isinstance(m, RVector) or not (m.attrs and "dim" in m.attrs and len(m.attrs["dim"].data) == 2) or \
            args[1][0] is not None or set(m.attrs) - {"dim", "dimnames"} or m.type not in _NUMBERS + ("character",):
        return None
    nr, nc = nrow_of(df), len(df.data)
    with mem.reserve(nr * nc, "character", (max(nr * nc, len(m.data)), "integer")), _plainly(sess):
        x = as_matrix(sess, df)
        if m.type == "logical":
            k = len(m.data)
            if not k or k > nr * nc:
                raise NotSupported("selecting from a data frame with a mask of this size")
            at = [None if m.data[i % k] is None else i for i in range(nr * nc) if m.data[i % k] is not False]
        elif m.type in ("integer", "double") and m.attrs["dim"].data[1] == 2:
            half = len(m.data) // 2
            at, bad = [], []
            if any(e is not None and e == e and abs(e) >= 2 ** 31 for e in m.data):
                # (R makes each NA with a warning, "NAs introduced by coercion to integer range")
                raise NotSupported("selecting from a data frame with a matrix past the integer range")
            for pair in zip(m.data[:half], m.data[half:]):
                cell, step = 0, 1
                # (row then column, up to the first that is NA, a NA cell, or 0, no cell: R 4.5.3)
                for e, extent in zip(pair, (nr, nc)):
                    e = None if e is None or e != e else int(e)
                    if not e:
                        cell = e
                        break
                    if e < 0 or e > extent:
                        bad.append("negative values are not allowed in a matrix subscript" if e < 0 else
                                   "subscript out of bounds")
                        break
                    cell, step = cell + (e - 1) * step, nr
                else:
                    cell += 1
                if cell != 0:
                    at.append(None if cell is None else cell - 1)
            if bad:
                if len(set(bad)) > 1:
                    raise NotSupported("selecting from a data frame with a matrix wrong in two ways")
                raise error(bad[0])
        else:
            raise NotSupported("selecting from a data frame with this matrix")
        return RVector(x.type, [None if i is None else x.data[i] for i in at])


def _need_numbers(message):
    def refuse(sess, name, f, e, args):
        raise RError(message, method_call(e, "%s.default" % name))
    return refuse


def _mean(sess, name, f, e, args):
    sess.warn("argument is not numeric or logical: returning NA", method_call(e, "mean.default"))
    return RVector("double", [None])


def _na_rm(args, name):
    from .stats import _var_args
    if any(k == "na.rm" and isinstance(v, RVector) and len(v.data) != 1 for k, v in args):
        raise NotSupported("%s(na.rm =) other than TRUE or FALSE" % name)
    return _var_args(args, name)


def _var(sess, name, f, e, args):
    """var(x, na.rm, use) of a data frame: the covariance matrix of its columns, named by them on both sides, read from
    the matrix as.matrix() makes, so a column that isn't numbers makes strings of all of them, and what isn't a
    number then is NA with R's warning.  use = (?cor): the complete rows, the rows complete in both columns of a pair,
    or every row, a column with a missing value giving NA; fewer than two rows are NA."""
    from .stats import _as_double, _use
    given = dict(args)
    # (na.rm is read only where use isn't given, ?cor: it "is used to determine the default for use when that is
    # unspecified")
    use = _use(given["use"], e) if "use" in given else "na.or.complete" if _na_rm(args, "var") else "everything"
    if given.get("y", NULL) is not NULL:
        raise NotSupported("var() of a data frame and another value")
    df = given["x"]
    nr, nc = nrow_of(df), len(df.data)
    # (the strings and numbers of the columns, a pair's complete rows, and the result)
    with mem.reserve(nc * nc, "double", (nr * nc, "character"), (2 * nr * nc, "double")):
        m = as_matrix(sess, df)
        cells = _as_double(sess, RVector(m.type, m.data), e)
        cols = [cells[j * nr:(j + 1) * nr] for j in range(nc)]
        if use in ("all.obs", "pairwise.complete.obs") and not cells:
            raise RError("'x' is empty", e)
        there = [[v is not None and v == v for v in c] for c in cols]
        whole = [all(t) for t in there]
        if use == "all.obs" and not all(whole):
            raise RError("missing observations in cov/cor", e)
        if use in ("complete.obs", "na.or.complete"):
            rows = [all(t) for t in zip(*there)]
            if use == "complete.obs" and not any(rows):
                raise RError("no complete element pairs", e)
            cols, there = [list(itertools.compress(c, rows)) for c in cols], None
        out = [None] * (nc * nc)
        if cells:
            from .stats import column_covariance, column_variance
            for i, x in enumerate(cols):
                for j in range(i, nc):
                    xs, ys = x, cols[j]
                    if use == "pairwise.complete.obs":
                        both = [a and b for a, b in zip(there[i], there[j])]
                        xs, ys = list(itertools.compress(xs, both)), list(itertools.compress(ys, both))
                    elif use == "everything" and not (whole[i] and whole[j]):
                        continue
                    if len(xs) >= 2:
                        out[i + j * nc] = out[j + i * nc] = column_variance(xs) if i == j else column_covariance(xs, ys)
        names = list(_names(df))
        return RVector("double", out, _dim_attrs(nc, nc, *(names, names) if nc else (None, None)))


def _sd(sess, name, f, e, args):
    """sd(x) of a data frame: as.double() of the list of its columns (?sd), an error unless each is one value; without
    rows or columns NA, R 4.5.3."""
    from .stats import _as_double
    _na_rm(args, "sd")
    df = args[0][1]
    nr = nrow_of(df) if df.data else 0
    if nr > 1:
        raise RError("'list' object cannot be coerced to type 'double'", PLAIN)
    # (a factor is its code and a Date its number: sd(data.frame(a = 5, b = factor("7"))) is sd(c(5, 1)))
    if any(not isinstance(c, RVector) or c.type not in _NUMBERS + ("character",) or
           c.attrs and not (is_factor(c) or _is_time_column(c)) for c in df.data):
        raise NotSupported("sd() of a data frame with a column of this kind")
    with mem.reserve(len(df.data), "double"):
        x = RVector("double", [v for c in df.data for v in _as_double(sess, c, PLAIN)] if nr else [])
    return f(sess, e, [("x", x)] + args[1:])


def _head(sess, name, f, e, args):
    """head(x, c(rows, columns)) of a data frame."""
    from .frames import _head_count
    n = _arg(args[1:], "n", args[1][1] if len(args) == 2 and args[1][0] is None else None)
    df = args[0][1]
    if len(args) != 2 or not isinstance(n, RVector) or n.type not in ("integer", "double") or len(n.data) != 2 or \
            any(v is None or v != v for v in n.data):
        raise NotSupported("%s() of a data frame with these arguments" % name)
    index = []
    for v, total in zip(n.data, (nrow_of(df), len(df.data))):
        k = _head_count(v, total, name == "tail")
        index.append(RVector("integer", [i + 1 for i in (range(total - k, total) if name == "tail" else range(k))]))
    with _pick_reservation(df, len(index[0].data), len(df.data), (len(index[0].data), "integer")):
        return _pick(df, index[0], index[1], False, e)


_HANDLERS = {"t": _on_matrix, "cor": _on_matrix, "cov": _on_matrix, "is.na": _is_na, "duplicated": _duplicated,
             "unique": _unique, "[": _index, "mean": _mean, "var": _var, "sd": _sd,
             "median": _need_numbers("need numeric data"), "as.list": _on_list, "unlist": _on_list, "!": _not, "head": _head, "tail": _head,
             "droplevels": _droplevels}
_HANDLERS.update((k, _operator) for k in ARITHMETIC | COMPARISONS)
_HANDLERS.update((k, math_) for k in MATH)


def handler(name, args):
    """What builtin name does with a data frame among args that it refused, or None: the first argument, or either
    operand of an operator."""
    h = _HANDLERS.get(name)
    if h is None or not args:
        return None
    return h if _frame(args[0][1]) or h is _operator else None


ENTRIES = {"as.matrix": as_matrix_, "data.matrix": data_matrix, "anyNA": any_na, "complete.cases": complete_cases,
           "na.omit": na_omit, "anyDuplicated": any_duplicated, "as.data.frame": as_data_frame,
           "expand.grid": expand_grid, "stack": stack, "unstack": unstack, "is.data.frame": is_data_frame,
           "NROW": _extent(0), "NCOL": _extent(1)}
