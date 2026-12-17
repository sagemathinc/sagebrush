"""colSums, colMeans, rowSums and rowMeans of a matrix or a data frame, and colnames, rownames and their replacement
forms, as R 4.5.3 gives them (black-box: the oracle's outputs only). A first-use module: Rill's start doesn't carry
it (base._lazy).
- The sums are extended-precision (summary._LD, as sum()'s): colSums(m) is sum() of each column; a mean is that
  sum divided by n in extended precision and rounded once, without mean()'s second pass (R 4.5.3: colMeans of
  c(7, -2^66 * 1.36, 2^66 * 1.36) is 8/3, where mean() gives 16/3).
- The result is a double vector named by the columns (or by the rows: a matrix's row names, a data frame's own row
  names; automatic ones name nothing). na.rm drops NA and NaN; with nothing left a sum is 0 and a mean NaN.
- A data frame is taken as as.matrix() takes it: every column logical, integer or double, else "'x' must be
  numeric or complex". Arrays of other than two dimensions, complex values and dims other than 1 are refused."""
from . import mem
from .eval import NotSupported, RError
from .values import NULL, RList, RVector
from .summary import _LD


def _flag(v, what):
    if v is None or v is NULL:
        return False
    if isinstance(v, RVector) and v.type == "logical" and len(v.data) == 1 and v.data[0] is not None and not v.attrs:
        return v.data[0]
    raise NotSupported("%s(na.rm =) other than TRUE or FALSE" % what)


def _table(x, call, what):
    """x as (columns, each a (type, values) pair; row names or None; column names or None; rows)."""
    from .frames import _is_auto_rows, is_df, nrow_of
    if is_df(x):
        n = nrow_of(x)
        cols = []
        for c in x.data:
            if isinstance(c, RVector) and c.attrs and "class" in c.attrs and "factor" in c.attrs["class"].data:
                raise RError("'x' must be numeric or complex", call)
            if not isinstance(c, RVector) or (c.attrs and set(c.attrs) - {"names"}):
                raise NotSupported("%s() of a data frame with a column of this kind" % what)
            if c.type == "complex":
                raise NotSupported("%s() of complex values" % what)
            if c.type not in ("logical", "integer", "double"):
                raise RError("'x' must be numeric or complex", call)
            cols.append((c.type, c.data))
        rn = x.attrs["row.names"]
        rows = None if _is_auto_rows(rn) else [str(r) for r in rn.data]
        return cols, rows, list(x.attrs["names"].data), n
    from .mat import dimnames, dims
    if isinstance(x, RVector) and x.attrs and "dim" in x.attrs and len(x.attrs["dim"].data) != 2:
        raise NotSupported("%s() of an array of other than two dimensions" % what)
    d = dims(x) if isinstance(x, RVector) else None
    if d is None:
        if isinstance(x, (RVector, RList)):
            raise RError("'x' must be an array of at least two dimensions", call)
        raise NotSupported("%s() of this kind of value" % what)
    if x.attrs and set(x.attrs) - {"dim", "dimnames"}:
        raise NotSupported("%s() of a matrix with other attributes" % what)
    if x.type == "complex":
        raise NotSupported("%s() of complex values" % what)
    if x.type not in ("logical", "integer", "double"):
        raise RError("'x' must be numeric or complex", call)
    nr, nc = d
    rn, cn = dimnames(x)
    cols = [(x.type, x.data[j * nr:(j + 1) * nr]) for j in range(nc)]
    return cols, (None if rn is None else list(rn.data)), (None if cn is None else list(cn.data)), nr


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
    a = dict(args)
    x = a.get("x")
    na_rm = _flag(a.get("na.rm"), what)
    dims_arg = a.get("dims")
    if dims_arg is not None and dims_arg is not NULL:
        if not (isinstance(dims_arg, RVector) and dims_arg.type in ("integer", "double") and len(dims_arg.data) == 1
                and dims_arg.data[0] is not None):
            raise NotSupported("%s(dims =) of this kind" % what)
        if dims_arg.data[0] != 1:
            raise RError("invalid 'dims'", call)
    cols, rows, names, n = _table(x, call, what)
    count = n if by_row else len(cols)
    labels = rows if by_row else names
    with mem.reserve(count, "double", *([(count, "character")] if labels is not None else [])):
        if by_row:
            out = [_reduce("double" if any(t == "double" for t, _ in cols) else "integer",
                           [v[i] for _, v in cols], na_rm, mean) for i in range(n)]
        else:
            out = [_reduce(t, v, na_rm, mean) for t, v in cols]
        return RVector("double", out, {"names": RVector("character", list(labels))} if labels is not None else None)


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
    return _names_of(a.get("x"), 1)


def rownames(sess, call, args):
    a = dict(args)
    if any(k in a for k in ("do.NULL", "prefix")):
        raise NotSupported("rownames(do.NULL =, prefix =)")
    return _names_of(a.get("x"), 0)


def _set_names(x, value, which, call):
    from .frames import _auto_rows, is_df, nrow_of
    from .mat import dimnames, dims
    what = "colnames<-" if which == 1 else "rownames<-"
    if value is not NULL and not (isinstance(value, RVector) and value.type == "character" and not value.attrs
                                  and all(v is not None for v in value.data)):
        raise NotSupported("%s with a value other than strings or NULL" % what)
    if is_df(x):
        out = RList(list(x.data), dict(x.attrs))
        if which == 1:
            if value is NULL or len(value.data) != len(x.data):
                raise NotSupported("%s of a data frame with a value of another length" % what)
            out.attrs["names"] = RVector("character", list(value.data))
            return out
        n = nrow_of(x)
        if value is NULL:
            out.attrs["row.names"] = _auto_rows(n)
            return out
        if len(value.data) != n or len(set(value.data)) != n:
            raise NotSupported("%s of a data frame with a value of another length, or repeated" % what)
        out.attrs["row.names"] = RVector("character", list(value.data))
        return out
    d = dims(x) if isinstance(x, RVector) else None
    if d is None:
        raise NotSupported("%s of this kind of value" % what)
    if value is not NULL and len(value.data) != d[which]:
        # (R's own dimnames(x) <- dn inside colnames<- or rownames<- is the call named, R 4.5.3)
        from .parse import parse
        err = RError("length of 'dimnames' [%d] not equal to array extent" % (which + 1), parse("dimnames(x) <- dn")[0])
        err.frames = (what,)
        raise err
    parts = list(dimnames(x))
    parts[which] = None if value is NULL else RVector("character", list(value.data))
    attrs = {k: v for k, v in x.attrs.items() if k != "dimnames"}
    if parts[0] is not None or parts[1] is not None:
        attrs["dimnames"] = RList([NULL if p is None else p for p in parts])
    return RVector(x.type, x.data, attrs)


def colnames_assign(sess, call, args):
    return _set_names(args[0][1], args[-1][1], 1, call)


def rownames_assign(sess, call, args):
    return _set_names(args[0][1], args[-1][1], 0, call)


ENTRIES = {"colSums": col_sums, "colMeans": col_means, "rowSums": row_sums, "rowMeans": row_means,
           "colnames": colnames, "rownames": rownames, "colnames<-": colnames_assign, "rownames<-": rownames_assign}
