"""colSums, colMeans, rowSums and rowMeans of a matrix or a data frame, and colnames, rownames, their replacement
forms and dimnames<-, as R 4.5.3 gives them (black-box: the oracle's outputs only). A first-use module: Rill's start doesn't carry
it (base._lazy).
- The sums are extended-precision (summary._LD, as sum()'s): colSums(m) is sum() of each column; a mean is that
  sum divided by n in extended precision and rounded once, not mean()'s (R 4.5.3: colMeans of
  c(7, -2^66 * 1.36, 2^66 * 1.36) is 8/3; mean() is 16/3 there and 7/3 here, design/rill.md 14).
- The result is a double vector named by the columns (or by the rows: a matrix's row names, a data frame's own row
  names; automatic ones name nothing). na.rm drops NA and NaN; with nothing left a sum is 0 and a mean NaN.
- A data frame is taken as as.matrix() takes it: every column logical, integer or double, else "'x' must be
  numeric or complex". Arrays of other than two dimensions, complex values and dims other than 1 are refused."""
from . import mem
from .eval import PLAIN, Callback, LazyArg, NotSupported, RError, plain_error
from .values import INNER, NULL, Lang, RList, RVector, Sym, sym
from .summary import _LD


def _err(message, call, what):
    """R's error inside colSums and the rest: a closure, so a "Calls:" line inside a function names it."""
    err = RError(message, call)
    err.frames = (what,)
    return err


def _forced(v):
    return (yield v.expr) if isinstance(v, LazyArg) else v


def _table(sess, x, call, what):
    """x as (columns, each a (type, values) pair, read lazily from a matrix; row names or None; column names or
    None; rows)."""
    from .frames import _is_auto_rows, is_df, nrow_of
    if is_df(x):
        from .dfops import refuse_own_format
        refuse_own_format(sess, x)
        n = nrow_of(x)
        cols = []
        for c in x.data:
            factor = isinstance(c, RVector) and c.attrs and "class" in c.attrs and "factor" in c.attrs["class"].data
            if not factor and (not isinstance(c, RVector) or (c.attrs and set(c.attrs) - {"names"})):
                raise NotSupported("%s() of a data frame with a column of this kind" % what)
            if c.type == "complex":
                raise NotSupported("%s() of complex values" % what)
            if factor or c.type not in ("logical", "integer", "double"):
                if n:
                    raise _err("'x' must be numeric or complex", call, what)
                # (no rows: R's as.matrix() gives a matrix of nothing, summed as numbers)
            cols.append(("double" if factor or c.type == "character" else c.type, c.data))
        rn = x.attrs["row.names"]
        rows = None if _is_auto_rows(rn) else [str(r) for r in rn.data]
        return cols, rows, list(x.attrs["names"].data) or None, n
    from .mat import dimnames, dims
    if isinstance(x, RVector) and x.attrs and ("class" in x.attrs or "scaled:center" in x.attrs or "scaled:scale" in x.attrs):
        from .tablefns import bare, unscaled
        x = unscaled(bare(x))
    if isinstance(x, RVector) and x.attrs and "dim" in x.attrs and len(x.attrs["dim"].data) == 1:
        raise _err("'x' must be an array of at least two dimensions", call, what)
    if isinstance(x, RVector) and x.attrs and "dim" in x.attrs and len(x.attrs["dim"].data) != 2:
        raise NotSupported("%s() of an array of other than two dimensions" % what)
    d = dims(x) if isinstance(x, RVector) else None
    if d is None:
        if isinstance(x, (RVector, RList)):
            raise _err("'x' must be an array of at least two dimensions", call, what)
        raise NotSupported("%s() of this kind of value" % what)
    if x.attrs and set(x.attrs) - {"dim", "dimnames"}:
        raise NotSupported("%s() of a matrix with other attributes" % what)
    if x.type == "complex":
        raise NotSupported("%s() of complex values" % what)
    if x.type not in ("logical", "integer", "double"):
        raise _err("'x' must be numeric or complex", call, what)
    nr, nc = d
    rn, cn = dimnames(x, named=True)
    cols = _MatrixColumns(x.type, x.data, nr, nc)
    return cols, (None if rn is None else list(rn.data)), (None if cn is None else list(cn.data)), nr


class _MatrixColumns:
    """A matrix's columns as (type, values) pairs, each sliced only when read: no copy of them all at once."""

    def __init__(self, type, data, nr, nc):
        self.type, self.data, self.nr, self.nc = type, data, nr, nc

    def __len__(self):
        return self.nc

    def __iter__(self):
        for j in range(self.nc):
            yield self.type, self.data[j * self.nr:(j + 1) * self.nr]

    def row(self, i):
        return [self.data[j * self.nr + i] for j in range(self.nc)]


def _reduce(kind, values, na_rm, mean):
    """The extended-precision sum (or mean) of one row's or column's values, as a double (None for NA)."""
    acc, n = _LD(), 0
    for e in values:
        if na_rm and (e is None or (kind == "double" and e != e)):
            continue
        acc = acc.add(_LD.of(None if e is None else float(e)))
        n += 1
    if not mean:
        return acc.to_double()
    if n == 0:
        return float("nan")
    return acc.div_int(n).to_double()


def _sums(sess, call, args, what, by_row, mean):
    callback = Callback(None, jump_call=call)
    steps = callback.steps = _sum_steps(sess, callback, call, args, what, by_row, mean)
    if any(isinstance(v, LazyArg) for _, v in args):
        return callback
    # (outer() and aggregate() give it values, and take its own)
    try:
        next(steps)
    except StopIteration as end:
        return end.value


def _sum_steps(sess, callback, call, args, what, by_row, mean):
    """x forced first, then (once x is an array) dims, then na.rm, as R's closures force them, on the evaluator's own
    stack (Callback)."""
    a = dict(args)
    # (an error in x keeps its own call; without one it is a plain "Error: ", since the call R 4.5.3 names there isn't the
    # program's: rill-tests/lang, conditions)
    callback.frame_call, callback.frame_names, callback.depth = PLAIN, (getattr(call, "alias", None) or what, INNER), 2
    x = yield from _forced(a.get("x"))
    if isinstance(x, RVector) and x.attrs and "dim" in x.attrs and len(x.attrs["dim"].data) > 2:
        callback.frame_call, callback.frame_names, callback.depth = call, (what,), 1
        given = {}
        for k in ("dims", "na.rm"):
            if k in a:
                given[k] = yield from _forced(a[k])
        return _array_sums(sess, x, given, what, by_row, mean)
    cols, rows, names, n = _table(sess, x, call, what)
    callback.frame_call, callback.frame_names, callback.depth = call, (what,), 1
    dims_arg = (yield from _forced(a["dims"])) if "dims" in a else None
    if dims_arg is NULL:
        raise _err("invalid 'dims'", call, what)
    if dims_arg is not None:
        if not (isinstance(dims_arg, RVector) and dims_arg.type in ("integer", "double", "logical")
                and not dims_arg.attrs):
            raise NotSupported("%s(dims =) of this kind" % what)
        if len(dims_arg.data) != 1 or dims_arg.data[0] is None or dims_arg.data[0] != 1:
            raise _err("invalid 'dims'", call, what)
    na_rm = False
    if "na.rm" in a:
        v = yield from _forced(a["na.rm"])
        if v is NULL or (isinstance(v, RVector) and v.type == "logical" and len(v.data) == 1 and v.data[0] is None):
            raise _err("invalid 'na.rm' argument", call, what)
        if not (isinstance(v, RVector) and v.type == "logical" and len(v.data) == 1 and not v.attrs):
            raise NotSupported("%s(na.rm =) other than TRUE or FALSE" % what)
        na_rm = v.data[0]
    count = n if by_row else len(cols)
    labels = rows if by_row else names
    with mem.reserve(count, "double", *([(count, "character")] if labels is not None else [])):
        if by_row:
            kind = "double" if any(t == "double" for t, _ in cols) else "integer"
            if isinstance(cols, _MatrixColumns):
                out = [_reduce(kind, cols.row(i), na_rm, mean) for i in range(n)]
            else:
                out = [_reduce(kind, [v[i] for _, v in cols], na_rm, mean) for i in range(n)]
        else:
            out = [_reduce(t, v, na_rm, mean) for t, v in cols]
        return RVector("double", out, {"names": RVector("character", list(labels))} if labels else None)


def _array_sums(sess, x, a, what, by_row, mean):
    """The same of an array of three dimensions and more: over its first dims for the rows, over the others for the
    columns (?rowSums)."""
    from .margins import _slices, shaped
    from .tablefns import bare
    x = bare(x)
    n = len(x.attrs["dim"].data)

    def one(v, kinds):
        return isinstance(v, RVector) and v.type in kinds and len(v.data) == 1 and v.data[0] is not None and not v.attrs
    k, na_rm = a.get("dims", RVector("integer", [1])), a.get("na.rm", RVector("logical", [False]))
    if not one(k, ("integer", "double")) or not 1 <= k.data[0] < n or k.data[0] != int(k.data[0]) or \
            not one(na_rm, ("logical",)) or x.type not in ("logical", "integer", "double") or \
            set(x.attrs) - {"dim", "dimnames"} or not x.data:
        raise NotSupported("%s() of an array with these arguments" % what)
    k = int(k.data[0])
    keep = list(range(k)) if by_row else list(range(k, n))
    with mem.reserve(2 * len(x.data), "integer"):
        kind = "double" if x.type == "double" else "integer"
        out = [_reduce(kind, [x.data[i] for i in at], na_rm.data[0], mean) for at in _slices(x.attrs["dim"].data, keep)]
        out = shaped("double", out, x, keep)
    if len(keep) == 1 and out.attrs:
        dn = out.attrs.get("dimnames")
        return RVector("double", out.data, {"names": dn.data[0]} if dn is not None and dn.data[0] is not NULL else None)
    return out


def col_sums(sess, call, args):
    return _sums(sess, call, args, "colSums", False, False)


def col_means(sess, call, args):
    return _sums(sess, call, args, "colMeans", False, True)


def row_sums(sess, call, args):
    return _sums(sess, call, args, "rowSums", True, False)


def row_means(sess, call, args):
    return _sums(sess, call, args, "rowMeans", True, True)


# ---------------------------------------------------------------- colnames, rownames

def _names_of(x, which):
    from .frames import is_df
    from .mat import dimnames, dims
    if is_df(x):
        if which == 1:
            return RVector("character", list(x.attrs["names"].data))
        return RVector("character", [str(r) for r in x.attrs["row.names"].data])
    if isinstance(x, RVector) and dims(x) is not None:
        part = dimnames(x)[which]
        return NULL if part is None else RVector("character", list(part.data))
    if isinstance(x, (RVector, RList)) and not (x.attrs and "dim" in x.attrs):
        return NULL
    raise NotSupported("colnames()/rownames() of this kind of value")


def colnames(sess, call, args):
    a = dict(args)
    if any(k in a for k in ("do.NULL", "prefix")):
        raise NotSupported("colnames(do.NULL =, prefix =)")
    return _names_of(a["x"] if "x" in a else a.get(None), 1)


def rownames(sess, call, args):
    a = dict(args)
    if any(k in a for k in ("do.NULL", "prefix")):
        raise NotSupported("rownames(do.NULL =, prefix =)")
    return _names_of(a["x"] if "x" in a else a.get(None), 0)


def _is_label(v):
    """Whether v is a factor, or numbers or logicals without a class: what names are made of by as.character()."""
    from .factors import is_factor
    return is_factor(v) or v.type in ("logical", "integer", "double") and not (v.attrs and set(v.attrs) - {"names"})


def _labels(v):
    """as.character(v) of such a value or of strings."""
    from .base import coerce
    from .factors import is_factor, labels_of
    if v.type == "character":
        return list(v.data)
    return list(labels_of(v) if is_factor(v) else coerce(RVector(v.type, v.data), "character"))


def _written(v):
    """v as a call shows it, a vector, NULL or a list of them; None for anything else."""
    from .apply import vector_expr
    if v is NULL:
        return NULL
    if type(v) is RList and not v.attrs:
        parts = [_written(e) for e in v.data]
        return None if None in parts else Lang(sym("list"), [(None, e) for e in parts])
    return vector_expr(v) if isinstance(v, RVector) and not v.attrs else None


def _tmp_error(message, call, name, value, *frames):
    """The error R names by the replacement's own call, `rownames<-`(`*tmp*`, value = ...) for rownames(x) <- ... (R
    Language Definition 3.4.4), or by its method's."""
    direct = isinstance(call.fn, Sym) and call.fn.name.endswith("<-") and call.fn.name not in ("<-", "<<-")
    args = call.args if direct else [(None, sym("*tmp*")), ("value", _written(value))]
    if args[-1][1] is None:
        return plain_error(message)
    err = RError(message, Lang(sym(name), args))
    err.frames = frames
    return err


def _set_row_names(sess, x, value):
    """`row.names<-.data.frame`(x, value), value not NULL: integers stay integers, anything else is as.character()'s;
    a wrong length, then repeated names (with a warning naming them, in their order), then NA are errors
    (R 4.5.3, rill-tests/df/)."""
    from .frames import nrow_of
    if "tbl_df" in x.attrs["class"].data:
        # (tibble warns that it is deprecated)
        raise NotSupported("row names of a tibble")
    if not isinstance(value, RVector) or not (_is_label(value) or value.type == "character" and
                                              not (value.attrs and set(value.attrs) - {"names"})):
        raise NotSupported("row names of this kind")
    if value.type == "integer" and value.attrs and "names" in value.attrs and "levels" not in value.attrs:
        # (R keeps the names on the integer row names)
        raise NotSupported("integer row names that have names of their own")
    n = nrow_of(x)
    with mem.reserve(max(n, len(value.data)), "character", (len(value.data), "integer")):
        # (an integer factor's codes aren't its labels)
        if value.type == "integer" and not (value.attrs and "levels" in value.attrs):
            names = RVector("integer", list(value.data))
        else:
            names = RVector("character", _labels(value))
        if len(names.data) != n:
            raise plain_error("invalid 'row.names' length")
        if len(set(names.data)) != n:
            seen, again = set(), {}
            for s in names.data:
                if s in seen and s is not None:
                    again[s] = None
                seen.add(s)
            if not again:
                raise NotSupported("row names missing more than once")
            from . import collate
            # (sorted, R 4.5.3)
            sess.warn("non-unique value%s when setting 'row.names': %s" % (
                "" if len(again) == 1 else "s", ", ".join("\u2018%s\u2019" % s for s in sorted(again, key=collate.key))), None, caller=False)
            raise plain_error("duplicate 'row.names' are not allowed")
        if None in names.data:
            raise plain_error("missing values in 'row.names' are not allowed")
        out = RList(list(x.data), dict(x.attrs))
        out.attrs["row.names"] = names
        return out


def _set_frame_dimnames(sess, call, x, value):
    """dimnames(x) <- value of a data frame: its row and column names."""
    from .frames import nrow_of
    parts = value.data if type(value) is RList else ()
    if len(parts) == 2 and parts[0] is NULL and not nrow_of(x):
        # (no rows: NULL names them, R 4.5.3)
        parts = [RVector("character", []), parts[1]]
    if len(parts) != 2 or any(p is NULL or not isinstance(p, RVector) for p in parts) or \
            len(parts[0].data) != nrow_of(x) or len(parts[1].data) != len(x.data):
        raise _tmp_error("invalid 'dimnames' given for data frame", call, "dimnames<-.data.frame", value,
                         "dimnames<-", "dimnames<-.data.frame")
    if not all(p.type == "character" and not p.attrs or _is_label(p) for p in parts):
        raise NotSupported("dimnames<- with a value of this kind")
    rows, cols = (RVector("character", _labels(p)) for p in parts)
    return _set_names(sess, _set_row_names(sess, x, rows), cols, 1, call)


def _set_names(sess, x, value, which, call, own=None):
    from . import frames
    if not frames.is_df(x) and isinstance(value, RVector) and not value.data and not value.attrs:
        # (no names at all, on a matrix: as NULL, R 4.5.3; a data frame's is a length error there)
        value = NULL
    from .frames import _auto_rows, is_df, nrow_of
    from .mat import dimnames, dims
    what = "colnames<-" if which == 1 else "rownames<-"
    if which == 0 and is_df(x) and value is not NULL and "groups" not in x.attrs:
        return _set_row_names(sess, x, value)
    if isinstance(value, RVector) and value.type != "character" and _is_label(value):
        value = RVector("character", _labels(value))
    if value is not NULL and not (isinstance(value, RVector) and value.type == "character" and not value.attrs
                                  and all(v is not None for v in value.data)):
        raise NotSupported("%s with a value other than strings or NULL" % what)
    if is_df(x):
        if "groups" in x.attrs:
            # (a grouped tibble's grouping metadata names its columns: not renamed with them here yet)
            raise NotSupported("%s of a grouped tibble" % what)
        out = RList(list(x.data), dict(x.attrs))
        if which == 1:
            if value is NULL or len(value.data) != len(x.data):
                raise NotSupported("%s of a data frame with a value of another length" % what)
            out.attrs["names"] = RVector("character", list(value.data))
            return out
        out.attrs["row.names"] = _auto_rows(nrow_of(x))
        return out
    d = dims(x) if isinstance(x, RVector) else None
    if d is None:
        if value is not NULL and isinstance(x, RVector) and not (x.attrs and "dim" in x.attrs):
            message = "attempt to set '%s' on an object with %s" % (
                what[:-2], "less than two dimensions" if which else "no dimensions")
            raise plain_error(message) if own is None else _tmp_error(message, call, what, own)
        raise NotSupported("%s of this kind of value" % what)
    if value is not NULL and len(value.data) != d[which]:
        err = RError("length of 'dimnames' [%d] not equal to array extent" % (which + 1), PLAIN)
        err.frames = (what,)
        raise err
    parts = list(dimnames(x, named=True))
    parts[which] = None if value is NULL else RVector("character", list(value.data))
    attrs = {k: v for k, v in x.attrs.items() if k != "dimnames"}
    # (a matrix that had dimnames keeps the list, even of two NULLs, R 4.5.3)
    if parts[0] is not None or parts[1] is not None or "dimnames" in x.attrs:
        # (and the names of its dimnames)
        attrs["dimnames"] = RList([NULL if p is None else p for p in parts],
                                  x.attrs["dimnames"].attrs if "dimnames" in x.attrs else None)
    return RVector(x.type, x.data, attrs)


def _assign_args(args, what):
    """`colnames<-`(x, value) and `rownames<-`(x, value): exactly x and value, by name or in that order."""
    named = dict((n, v) for n, v in args if n is not None)
    unnamed = [v for n, v in args if n is None]
    if len(args) != 2 or set(named) - {"x", "value"}:
        raise NotSupported("%s with arguments other than x and value" % what)
    x = named["x"] if "x" in named else unnamed.pop(0)
    value = named["value"] if "value" in named else unnamed.pop(0)
    return x, value


def colnames_assign(sess, call, args):
    x, value = _assign_args(args, "colnames<-")
    return _set_names(sess, x, value, 1, call, value)


def rownames_assign(sess, call, args):
    x, value = _assign_args(args, "rownames<-")
    return _set_names(sess, x, value, 0, call, value)


def row_names(sess, call, args):
    """row.names(x): as rownames(x); of a value without a dim, NULL and not shown (R 4.5.3)."""
    from .frames import is_df
    x = args[0][1]
    if not isinstance(x, (RVector, RList)) and x is not NULL:
        raise NotSupported("row.names() of this kind of value")
    if x is NULL or not is_df(x) and not (x.attrs and "dim" in x.attrs):
        sess.visible = False
        return NULL
    return _names_of(x, 0)


def row_names_assign(sess, call, args):
    x, value = _assign_args(args, "row.names<-")
    return _set_names(sess, x, value, 0, call)


def dimnames_assign(sess, call, args):
    """`dimnames<-`(x, value) of a matrix, an array or a table (R 4.5.3, rill-tests/table/): value is NULL, or a list
    of at most one entry per extent, each NULL or as many names as the extent, as strings; an empty entry is NULL.
    A data frame's are its row and column names. Refused: entries with attributes."""
    if len(args) != 2:
        raise NotSupported("dimnames<- with arguments other than x and value")
    # (by position, whatever their names, R 4.5.3: `dimnames<-`(value = list("a", "b"), x = m) sets the list's)
    (_, x), (_, value) = args
    from .frames import is_df
    if is_df(x):
        x, value = _assign_args(args, "dimnames<-")
        return _set_frame_dimnames(sess, call, x, value)
    try:
        return _set_dimnames(sess, call, x, value)
    except RError as err:
        if not (isinstance(call.fn, Sym) and call.fn.name in ("<-", "=", "<<-")):
            # (`dimnames<-`(1, NULL): its errors are under the call of the function that has it, R 4.5.3,
            # rill-tests/table/test_7.R tab7-direct-error; do.call()'s and lapply()'s are under those)
            if type(call) is not Lang:
                raise NotSupported("an error of `dimnames<-`() called by another function") from err
            from .errors import context_call
            err.call = context_call(sess)
        raise


def _set_dimnames(sess, call, x, value):
    from .factors import is_factor, labels_of
    attrs = getattr(x, "attrs", None) or {}
    if x is NULL:
        if value is NULL:
            return x
        raise RError("attempt to set an attribute on NULL", call)
    if "dim" not in attrs:
        if value is NULL:
            return x
        raise RError("'dimnames' applied to non-array", call)
    if value is not NULL and not isinstance(value, RList):
        raise RError("'dimnames' must be a list", call)
    if "class" in attrs:
        from .dispatch import refuse_own_method
        refuse_own_method(sess, "dimnames<-", attrs["class"].data)
    if not isinstance(x, RVector) or "class" in attrs and "table" not in attrs["class"].data or set(attrs) - {"dim", "dimnames", "class"}:
        raise NotSupported("dimnames<- of an array with other attributes")
    extents = attrs["dim"].data
    given = [] if value is NULL else value.data
    if len(given) > len(extents):
        raise RError("length of 'dimnames' [%d] must match that of 'dims' [%d]" % (len(given), len(extents)), call)
    out = dict(attrs)
    if not given:
        out.pop("dimnames", None)
        return RVector(x.type, x.data, out)
    if value.attrs and set(value.attrs) - {"names"}:
        raise NotSupported("dimnames<- with this kind of list")
    names = value.attrs.get("names") if value.attrs else None
    if names is not None and None in names.data:
        raise NotSupported("dimnames<- with these names of the dimnames")
    from .base import coerce
    with mem.reserve(sum(len(e.data) for e in given if isinstance(e, RVector)), "character"):
        parts = []
        for k, d in enumerate(extents):
            e = given[k] if k < len(given) else NULL
            if e is not NULL:
                factor = is_factor(e)
                if not isinstance(e, RVector) or e.type not in ("character", "logical", "integer", "double") or \
                        e.attrs and not (factor and set(e.attrs) == {"levels", "class"}):
                    raise NotSupported("dimnames<- with this kind of names")
                if len(e.data) != d and e.data:
                    raise RError("length of 'dimnames' [%d] not equal to array extent" % (k + 1), call)
                e = RVector("character", list(labels_of(e)) if factor else coerce(e, "character")) \
                    if e.data else NULL
            parts.append(e)
        out["dimnames"] = RList(parts, {"names": RVector("character", list(names.data)
                                                         + [""] * (len(extents) - len(given)))} if names is not None else None)
        if len(given) == len(extents) and isinstance(call.fn, Sym) and call.fn.name in ("<-", "=", "<<-") and \
                call.args[0][1].fn == sym("dimnames") and not isinstance(call.args[1][1], Sym) and \
                any(e is not NULL and (p is NULL or is_factor(e) or e.type != "character") for e, p in zip(given, parts)) and \
                _value_used(sess):
            # (r <- (dimnames(x) <- list(1:2, 1:2)) is the strings, where R converts a list nothing else holds in
            # place, and a variable's stays as it was; what holds a call's value isn't known here:
            # rill-tests/table/test_6.R tab6-value-refused)
            raise NotSupported("the value of dimnames(x) <- a list R converts to strings")
        return RVector(x.type, x.data, out)


def _value_used(sess):
    """Whether anything reads the value of the assignment being made: not when more of its { follows, in a loop's
    body, or at top level, where it isn't printed."""
    for k in reversed(sess.stacks[-1]):
        if k[0] == "brace" and k[2] < len(k[1].args) or k[0] in ("for_body", "while_body", "repeat_body"):
            return False
        if k[0] not in ("brace", "if_branch", "branch", "closure", "closure_exit", "environment", "catch_error") and not (
                # (dimnames(y) <- dimnames(x) <- list(...): y's own assignment is asked the same)
                k[0] == "repl" and k[2] is None and k[1].args[0][1].fn == sym("dimnames")):
            return True
    return len(sess.stacks) > 1


ENTRIES = {"colSums": col_sums, "colMeans": col_means, "rowSums": row_sums, "rowMeans": row_means,
           "colnames": colnames, "rownames": rownames, "colnames<-": colnames_assign, "rownames<-": rownames_assign,
           "row.names<-": row_names_assign, "row.names": row_names, "dimnames<-": dimnames_assign}
