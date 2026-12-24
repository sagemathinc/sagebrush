"""Sums and other values over an array's margins (R 4.5.3 as a black box, rill-tests/table/): margin.table(),
prop.table() of any array, addmargins(), apply() over an array's or a titled matrix's margins, aperm(), sweep(),
scale(), xtabs(), summary() of a table, as.data.frame.matrix() and append()."""

import math

from . import mem
from .eval import PLAIN, Callback, LazyArg, NotSupported, RError, force_arg, method_call, pipes_only, plain_call
from .tablefns import bare, dim_of, is_array, is_table, marked, titles_of
from .values import MISSING, NULL, Lang, RBuiltin, RClosure, RList, RVector, Sym, chr_, has_class, int_


def _arg(args, formal, default=MISSING):
    for name, v in args:
        if name == formal:
            return v
    return default


def _own(message):
    """An error raised in R's own code: shown without a call."""
    return RError(message, PLAIN)


def _flag(v, what):
    if isinstance(v, RVector) and v.type == "logical" and len(v.data) == 1 and v.data[0] is not None:
        return v.data[0]
    raise NotSupported("%s other than one TRUE or FALSE" % what)


def margin_of(x, margin):
    """The dimensions of x that margin names or numbers, 0-based, in its order."""
    if not isinstance(margin, RVector) or not margin.data or margin.type not in ("integer", "double", "character"):
        raise NotSupported("this kind of margin")
    if any(has_class(margin, c) for c in ("factor", "Date", "POSIXt")):
        # (errors in R: rill-tests/table/, margin-date)
        raise NotSupported("a margin of this class")
    n = len(dim_of(x))
    if margin.type == "character":
        titles = titles_of(x)
        if titles is None:
            raise NotSupported("a margin by name of an array whose dimnames have no names")
        if any(m is None or m not in titles for m in margin.data):
            raise _own("not all elements of 'MARGIN' are names of dimensions")
        out = [titles.index(m) for m in margin.data]
    else:
        if any(m is None or m != m or m > n for m in margin.data):
            raise _own("'MARGIN' does not match dim(X)")
        if any(m < 1 or m != int(m) for m in margin.data):
            raise NotSupported("a margin that isn't one of the dimensions")
        out = [int(m) - 1 for m in margin.data]
    if len(set(out)) != len(out):
        raise NotSupported("a margin given twice")
    return out


def _labels(x):
    dn = x.attrs.get("dimnames")
    return dn.data if dn is not None else [NULL] * len(dim_of(x))


def shaped(kind, data, x, keep):
    """data as an array over the dimensions of x in keep, with their dimnames and titles."""
    attrs = {"dim": int_([dim_of(x)[k] for k in keep])}
    if "dimnames" in x.attrs:
        # (kept even when all of them are NULL: rill-tests/table/test_14.R null-dimnames)
        labels, titles = _labels(x), titles_of(x)
        attrs["dimnames"] = RList([labels[k] for k in keep],
                                  {"names": chr_([titles[k] for k in keep])} if titles is not None else None)
    return RVector(kind, data, attrs)


def _slices(dim, keep):
    """For each combination of the indices along keep (the first fastest), the positions of its cells, in their order."""
    strides, s = [], 1
    for d in dim:
        strides.append(s)
        s *= d

    def offsets(ks):
        if not all(dim[k] for k in ks):
            # (no cell: the product of the other extents isn't built first)
            return []
        out = [0]
        for k in reversed(ks):
            out = [o + i * strides[k] for o in out for i in range(dim[k])]
        return out
    outer = offsets(keep)
    inner = offsets([k for k in range(len(dim)) if k not in keep]) if outer else []
    for o in outer:
        yield [o + i for i in inner]


def _total(sess, kind, data):
    """sum() of these numbers.  Doubles are added inside the caller's reservation: sum()'s own for its one number asks
    the host for its memory, which for each cell of a large table takes longer than adding it up."""
    if kind == "double":
        from .summary import _sum_doubles
        return _sum_doubles([RVector(kind, data)], False)
    return sess.builtins["sum"](sess, plain_call("sum"), [(None, RVector(kind, data))])


def _numbers(x, what):
    if not isinstance(x, RVector) or x.type not in ("logical", "integer", "double"):
        raise NotSupported("%s of this kind of value" % what)
    if x.attrs and not (set(x.attrs) <= {"names", "dim", "dimnames"} or is_table(x)):
        raise NotSupported("%s of a value with a class or attributes of its own" % what)
    return x


def _sums(sess, x, keep):
    """x's sums over keep, as an array over it."""
    dim = dim_of(x)
    n = 1
    for k in keep:
        n *= dim[k]
    with mem.reserve(n, "double", (2 * len(x.data), "integer")):
        parts = [_total(sess, x.type, [x.data[i] for i in at]) for at in _slices(dim, keep)]
        return shaped(_sum_type(x.type, parts), [p.data[0] for p in parts], x, keep)


def _sum_type(kind, parts):
    """The type of sums of numbers of type kind: integer, unless one is past the integers and so a double (?sum)."""
    return "double" if kind == "double" or any(p.type == "double" for p in parts) else "integer"


def margin_table(sess, call, args):
    """margin.table(x, margin = NULL), marginSums(): the total, or the sums over the margin, a table when x is one."""
    x = _numbers(_arg(args, "x"), "margin.table()")
    margin = _arg(args, "margin", NULL)
    b = bare(x)
    if margin is NULL or margin is MISSING:
        if x.type == "logical" and not is_array(b):
            raise RError("'x' is not an array", call)
        return _total(sess, b.type, b.data)
    if not is_array(b):
        raise NotSupported("margin.table() of a vector over a margin")
    out = _sums(sess, b, margin_of(b, margin))
    return RVector(out.type, out.data, {**out.attrs, "class": x.attrs["class"]}) if is_table(x) else out


# ---------------------------------------------------------------- addmargins

def _given(sess, call, name, formal):
    """The expression call gives formal of the builtin name, as it is written."""
    from .args import match
    from .base import FORMALS
    if any(isinstance(e, Sym) and e.name == "..." for _, e in call.args):
        raise NotSupported("%s() called with `...`" % name)
    plan = match(call, FORMALS[name], name)
    return next(e for (_, e), to in zip(call.args, plan) if to == formal)


def _fun_name(e):
    """What addmargins() names a margin made by a function: the function as it is written, on one line."""
    from . import fmt
    # (lines of 500 characters, deparse()'s widest: test_14.R callback-long-name)
    return e.name if isinstance(e, Sym) else " ".join(fmt.deparse_lines(e, 500))


def _addmargins(sess, call, vals):
    from .apply import _invoke, _target
    x = _numbers(vals["A"], "addmargins()")
    b = bare(x)
    if not is_array(b):
        raise RError("'A' must be an array or table", call)
    dim = dim_of(b)
    if not all(dim):
        raise NotSupported("addmargins() of an empty table")
    margin = vals.get("margin")
    if margin is None:
        over = list(range(len(dim)))
    else:
        if not isinstance(margin, RVector) or margin.type not in ("integer", "double") or not margin.data or any(
                m is None or not 1 <= m <= len(dim) or m != int(m) for m in margin.data) or \
                len(set(margin.data)) != len(margin.data):
            raise NotSupported("addmargins(margin =) other than the table's dimensions")
        over = [int(m) - 1 for m in margin.data]
    quiet = "quiet" in vals and _flag(vals["quiet"], "addmargins(quiet =)")
    # (each margin's functions, with the names their results take)
    if "FUN" not in vals:
        named = [[("Sum", RBuiltin("sum"))]] * len(over)
        quiet = True
    else:
        written, value = _given(sess, call, "addmargins", "FUN"), vals["FUN"]
        if isinstance(value, RList):
            named = _function_lists(value, written, over)
        else:
            named = [[(_fun_name(written), (yield from _target(sess, value, call)))]] * len(over)
    if len(over) > 1 and not quiet:
        titles = titles_of(b) or [""] * len(dim)
        if any(not titles[k] for k in over):
            raise NotSupported("addmargins()' message about dimensions without names")
        sess.write_out("Margins computed over dimensions\nin the following order:\n"
                       + "".join("%d: %s\n" % (i + 1, titles[k]) for i, k in enumerate(over)))
    # (a table of one dimension is what its function gets, else a named vector of the counts: test_14.R callback-values)
    out = x if len(dim) == 1 else b
    for k, functions in zip(over, named):
        out = yield from _with_margin(sess, call, out, k, functions, _invoke)
    kinds = ["matrix", "array"] if len(dim) == 2 else ["array"]
    if not is_table(x):
        return out
    return marked(out, None, chr_(["table"] + kinds))


def _function_lists(value, written, over):
    n = len(over)

    def functions(v, e):
        if isinstance(v, (RClosure, RBuiltin)):
            return [(None, v)]
        if not isinstance(v, RList) or not v.data or not all(isinstance(f, (RClosure, RBuiltin)) for f in v.data):
            raise NotSupported("addmargins(FUN =) with this kind of list")
        return _tagged(v, e, [[(None, f)] for f in v.data])

    def _tagged(v, e, parts):
        inner = [a for _, a in e.args] if isinstance(e, Lang) and isinstance(e.fn, Sym) and e.fn.name == "list" else None
        tags = v.attrs["names"].data if v.attrs and "names" in v.attrs else [""] * len(v.data)
        out = []
        for i, part in enumerate(parts):
            for tag, f in part:
                if tag is None:
                    tag = tags[i]
                    if not tag:
                        if inner is None or len(inner) != len(v.data):
                            raise NotSupported("addmargins(FUN =) with a list of functions without names")
                        if not isinstance(inner[i], Sym):
                            raise NotSupported("addmargins(FUN =) with a list of functions without names")
                        tag = inner[i].name
                out.append((tag, f))
        return out
    args = [a for _, a in written.args] if isinstance(written, Lang) else []
    if len(value.data) != n or value.attrs and set(value.attrs) != {"names"}:
        raise NotSupported("addmargins(FUN =) with a list of another length than the margins")
    if len(args) != n:
        args = [written] * n
        inside = [None] * n
    else:
        inside = args if isinstance(written.fn, Sym) and written.fn.name == "list" else [None] * n
    each = [functions(v, a) for v, a in zip(value.data, args)]
    tags = value.attrs["names"].data if value.attrs else [""] * n
    out = []
    for part, tag, a, k in zip(each, tags, inside, over):
        # (a function's own name in list(...), else the margin's number; a list's functions under the list's tag)
        alone = tag or (a.name if isinstance(a, Sym) else "Margin %d" % (k + 1))
        out.append([(alone if name is None else "%s.%s" % (tag, name) if tag else name, f) for name, f in part])
    return out


def _with_margin(sess, call, x, k, functions, invoke):
    """x with one more level of dimension k for each function: its value on the cells that differ only in k."""
    dim = dim_of(x)
    rest = [i for i in range(len(dim)) if i != k]
    inner = 1
    for d in dim[:k]:
        inner *= d
    outer = len(x.data) // (inner * dim[k])
    with mem.reserve(len(x.data) + inner * outer * len(functions), "double", (2 * len(x.data), "integer")):
        added, names = [], _labels(x)[k]
        for _, f in functions:
            values = []
            for at in _slices(dim, rest):
                part = RVector(x.type, [x.data[i] for i in at], None if names is NULL else {"names": names})
                if not rest:
                    part = x
                v = _total(sess, x.type, part.data) if isinstance(f, RBuiltin) and f.name == "sum" else \
                    (yield invoke(f, [(None, part)], (), plain_call("FUN")))
                if not isinstance(v, RVector) or len(v.data) != 1 or v.type not in ("logical", "integer", "double"):
                    raise NotSupported("addmargins() with a function that gives anything but one number")
                values.append(None if v.data[0] is None else float(v.data[0]))
            added.append(values)
        data = []
        for j in range(outer):
            start = j * inner * dim[k]
            data.extend([None if e is None else float(e) for e in x.data[start:start + inner * dim[k]]])
            for values in added:
                data.extend(values[j * inner:(j + 1) * inner])
        labels, titles = list(_labels(x)), titles_of(x)
        had = "dimnames" in x.attrs
        labels[k] = chr_(([""] * dim[k] if labels[k] is NULL else list(labels[k].data)) + [name for name, _ in functions])
        new = list(dim)
        new[k] += len(functions)
        return RVector("double", data, {"dim": int_(new), "dimnames": RList(
            labels, {"names": chr_(titles)} if had and titles is not None else None)})


def addmargins(sess, call, args):
    """addmargins(A, margin = seq_along(dim(A)), FUN = sum, quiet = FALSE)."""
    callback = Callback(None, frame_call=call)
    callback.steps = _addmargins(sess, call, dict(args))
    return callback


# ---------------------------------------------------------------- apply

def _rows_title(x, rest, row):
    """The title over the rows of apply()'s result, whose names are row (None where the results have none, or not all the
    same: apply/test_42.R apply-titles-names-differ).  Of the extents left out (rest) only the first can give its title
    (apply-titles-three-extents)."""
    if not rest:
        return ""
    first = rest[0]
    if _labels(x)[first] is NULL:
        # (an extent without labels heads rows without names, however many: apply-titles-no-labels)
        shown = row is None
    else:
        # (one with labels heads rows with names, any names, if there is a row for each label: apply-titles)
        shown = row is not None and len(row) == dim_of(x)[first]
    return titles_of(x)[first] if shown else ""


def apply_array(sess, call, x, margin, target, extra, simplify, shown, written):
    """apply(x, margin, FUN) for an array, or a matrix whose dimnames have names (R 4.5.3): FUN of each slice, a vector
    with its names or an array with its dimnames; one value each gives a vector (one margin) or an array over the
    margins, k values each a first dimension of k more, anything else a list."""
    from .apply import _invoke, names_of
    dim, titles = dim_of(x), titles_of(x)
    try:
        keep = margin_of(x, margin)
    except RError as err:
        err.call = call
        raise
    rest = [k for k in range(len(dim)) if k not in keep]
    labels = _labels(x)
    n = 1
    for k in keep:
        n *= dim[k]
    if not n:
        from .apply import apply_to_nothing
        return (yield from apply_to_nothing(sess, x, target, extra, keep))
    with mem.reserve(n, "list", (2 * len(x.data), "integer"), (len(x.data), x.type)):
        out = []
        for at in _slices(dim, keep):
            data = [x.data[i] for i in at]
            if len(rest) > 1:
                part = shaped(x.type, data, x, rest)
            else:
                nm = labels[rest[0]] if rest else NULL
                part = RVector(x.type, data, None if nm is NULL else {"names": nm})
            out.append((yield _invoke(target, [(None, part)], extra, shown, written)))
        from .apply import _merged, _simplify_apply
        sizes = {len(v.data) if isinstance(v, RVector) else -1 for v in out}
        if not simplify or len(sizes) > 1 or sizes <= {0, -1}:
            # (nothing to lay out as an array: a list of the results, or all of them without elements, or a single value
            # each, some in lists, joined: apply/test_43.R apply-array-list-results)
            names = labels[keep[0]] if len(keep) == 1 else NULL
            result = RList(out, {"names": names} if names is not NULL else None)
            result = _simplify_apply(sess, result) if simplify else result
            if len(keep) == 1 or result is NULL or len(result) < n:
                return result
            if not isinstance(result, RList):
                raise NotSupported("apply over several margins with expression results")
            return RList(result.data, shaped(x.type, [], x, keep).attrs)
        size, = sizes
        from .base import coerce_elt
        from .lists import RANK
        kind = "character" if all(has_class(v, "factor") for v in out) else max((v.type for v in out), key=RANK.__getitem__)
        with mem.reserve(n * size, kind):
            if size == 1 and len(keep) == 1 and all(has_class(v, "factor") for v in out):
                return _simplify_apply(sess, RList(out, None if labels[keep[0]] is NULL else {"names": labels[keep[0]]}))
            out = _merged(out)
            data = [coerce_elt(e, v.type, kind) for v in out for e in v.data]
            if size == 1:
                if len(keep) == 1:
                    names = labels[keep[0]]
                    return RVector(kind, data, {"names": names} if names is not NULL else None)
                return shaped(kind, data, x, keep)
            given = [names_of(v) for v in out]
            row = given[0]
            if row is not None and any(g is None or g.data != row.data for g in given):
                row = None
            attrs = {"dim": int_([size] + [dim[k] for k in keep])}
            if titles is not None or row is not None or any(labels[k] is not NULL for k in keep):
                heads = [_rows_title(x, rest, row)] + [titles[k] for k in keep] if titles is not None else None
                attrs["dimnames"] = RList([NULL if row is None else row] + [labels[k] for k in keep],
                                          {"names": chr_(heads)} if heads is not None else None)
            return RVector(kind, data, attrs)


# ---------------------------------------------------------------- aperm

def _of_method(name, call, message):
    """An error of the default method of a generic: under the method's call, both listed (R 4.5.3)."""
    err = RError(message, method_call(call, name + ".default"))
    err.frames = [name, name + ".default"]
    return err


def aperm(sess, call, args):
    """aperm(a, perm = NULL): the dimensions in perm's order (reversed by default), with their dimnames; a table stays
    one."""
    x, perm = _arg(args, "a"), _arg(args, "perm", NULL)
    if _arg(args, "resize") is not MISSING:
        raise NotSupported("aperm(resize =)")
    from .dispatch import refuse_own_default
    refuse_own_default(sess, "aperm", x)
    b = bare(x)

    def _fail(message):
        if is_table(x):
            raise NotSupported("aperm() of a table with this perm")
        return _of_method("aperm", call, message)
    if not isinstance(b, RVector) or not is_array(b) or set(b.attrs) - {"names", "dim", "dimnames"}:
        if isinstance(b, RVector) and not is_array(b) or isinstance(b, RList) and not b.attrs:
            raise _fail("invalid first argument, must be an array")
        raise NotSupported("aperm() of this kind of value")
    dim = dim_of(b)
    n = len(dim)
    if perm is NULL or perm is MISSING or isinstance(perm, RVector) and not perm.data and perm.type != "logical":
        order = list(range(n))[::-1]
    else:
        if not isinstance(perm, RVector) or perm.type not in ("integer", "double", "character"):
            raise NotSupported("aperm(perm =) of this kind")
        if len(perm.data) != n:
            raise _fail("'perm' is of wrong length %d (!= %d)" % (len(perm.data), n))
        if perm.type == "character":
            titles = titles_of(b)
            if titles is None or any(p not in titles for p in perm.data):
                raise NotSupported("aperm(perm =) with a name that isn't a dimension's")
            order = [titles.index(p) for p in perm.data]
        else:
            if any(p is not None and abs(p) >= 2147483648 for p in perm.data):
                # (past the integers R warns first)
                raise NotSupported("aperm(perm =) past the integers")
            if any(p is None or p != p or not 1 <= p < n + 1 for p in perm.data):
                raise _fail("value out of range in 'perm'")
            order = [int(p) - 1 for p in perm.data]
        if len(set(order)) != n:
            raise _fail("invalid 'perm' argument")
    with mem.reserve(len(b.data), b.type, (2 * len(b.data), "integer")):
        data = [b.data[at[0]] for at in _slices(dim, order)] if b.data else []
        out = shaped(b.type, data, b, order)
        return RVector(out.type, out.data, {**out.attrs, "class": x.attrs["class"]}) if is_table(x) else out


# ---------------------------------------------------------------- sweep and scale

def _sweep(sess, call, vals):
    from .apply import _invoke, _target
    x, margin, stats = vals["x"], vals["MARGIN"], vals["STATS"]
    target = (yield from _target(sess, vals["FUN"], call)) if "FUN" in vals else RBuiltin("-")
    check = _flag(vals["check.margin"], "sweep(check.margin =)") if "check.margin" in vals else True
    from .frames import is_df
    frame = is_df(x)
    if frame:
        from .dfops import as_matrix
        # (its dimensions only: R formats nothing here, df/test_92.R)
        b = as_matrix(sess, x, shown=False)
    else:
        b = bare(x)
    if not is_array(b) or set(b.attrs) - {"names", "dim", "dimnames"}:
        raise NotSupported("sweep() of a value that isn't an array")
    if is_table(x) and not x.data:
        raise NotSupported("sweep() of an empty table")
    if isinstance(margin, RVector) and margin.type != "character" and any(
            m is None or not m <= len(dim_of(b)) for m in margin.data):
        raise NotSupported("sweep(MARGIN =) of a dimension x doesn't have")
    keep = margin_of(b, margin)
    dim = dim_of(b)
    stats = bare(stats)
    if not isinstance(stats, RVector) or not stats.data or stats.attrs and set(stats.attrs) - {"names", "dim", "dimnames"}:
        raise NotSupported("sweep(STATS =) of this kind")
    m = len(stats.data)
    size = 1
    for k in keep:
        size *= dim[k]
    if check:
        if is_array(stats) and len(dim_of(stats)) > 1:
            if [d for d in dim_of(stats) if d > 1] != [dim[k] for k in keep if dim[k] > 1]:
                raise NotSupported("sweep(STATS =) of another shape than the margin")
        elif m > size:
            sess.warn("STATS is longer than the extent of 'dim(x)[MARGIN]'", call)
        elif len(keep) > 1 and m != size and m != 1:
            raise NotSupported("sweep(STATS =) shorter than several margins")
        elif size % m:
            sess.warn("STATS does not recycle exactly across MARGIN", call)
    with mem.reserve(len(b.data), stats.type, (2 * len(b.data), "integer")):
        data = [None] * len(b.data)
        for i, at in enumerate(_slices(dim, keep)):
            for j, o in enumerate(at):
                data[o] = stats.data[(i + size * j) % m]
        spread = RVector(stats.type, data, {"dim": b.attrs["dim"]})
        if is_table(x) and isinstance(target, RBuiltin):
            out = yield _invoke(target, [(None, b), (None, spread)], vals["_extra"], plain_call("FUN"))
            if not is_array(out) or "class" in out.attrs:
                raise NotSupported("sweep() of a table with this function")
            known = {n for n in _KEEPS | _COMPARES | {"pmin", "pmax"} if sess.builtins.get(n) is target} or {target.name}
            if known & _COMPARES:
                # (a comparison keeps the shape alone: test_14.R sweep-comparison)
                return out
            if known & {"pmin", "pmax"}:
                return RVector(out.type, out.data, {**{k: x.attrs[k] for k in ("class", "call") if k in x.attrs}, **out.attrs})
            if not known & _KEEPS:
                raise NotSupported("sweep() of a table with this function")
            return marked(RVector(out.type, out.data, {"dim": out.attrs["dim"]}), x.attrs) if "dimnames" not in out.attrs \
                else _swept(out, x, stats.type)
        return (yield _invoke(target, [(None, x), (None, spread)], vals["_extra"], plain_call("FUN")))


_KEEPS = frozenset(("+", "-", "*", "/", "^", "%%", "%/%"))
_COMPARES = frozenset(("==", "!=", "<", ">", "<=", ">=", "&", "|"))


def _swept(out, x, kind):
    """A table swept: its class (and call) first when the result's type is another than STATS', after the dim when it
    is the same, as R 4.5.3 orders them."""
    lead = {k: x.attrs[k] for k in ("class", "call") if k in x.attrs}
    if out.type != kind:
        return RVector(out.type, out.data, {**lead, "dim": out.attrs["dim"], "dimnames": out.attrs["dimnames"]})
    return RVector(out.type, out.data, {"dim": out.attrs["dim"], **lead, "dimnames": out.attrs["dimnames"]})


def sweep(sess, call, args):
    """sweep(x, MARGIN, STATS, FUN = "-", check.margin = TRUE, ...)."""
    from .apply import _args
    vals, extra = _args(args, ("x", "MARGIN", "STATS", "FUN", "check.margin"))
    vals["_extra"] = extra
    callback = Callback(None, frame_call=call)
    callback.steps = _sweep(sess, call, vals)
    return callback


def scale(sess, call, args):
    """scale(x, center = TRUE, scale = TRUE): each column less its mean, divided by its root mean square over n - 1
    (?scale); its centers and scales kept as attributes."""
    x = _arg(args, "x")
    from .dispatch import refuse_own_default
    from .frames import is_df
    refuse_own_default(sess, "scale", x)
    if is_df(x):
        from .dfops import as_matrix
        x = as_matrix(sess, x)
    if is_table(x):
        raise NotSupported("scale() of a table")
    if not isinstance(x, RVector) or x.attrs and set(x.attrs) - {"names", "dim", "dimnames"}:
        raise NotSupported("scale() of this kind of value")
    if x.type == "character":
        center = _arg(args, "center")
        if center is not MISSING and not (isinstance(center, RVector) and center.data == [True]):
            raise NotSupported("scale() of strings without their means")
        raise _own("'x' must be numeric or complex")
    if x.type == "complex" or not x.data:
        raise NotSupported("scale() of this kind of value")
    if not is_array(x):
        nm = x.attrs.get("names") if x.attrs else None
        x = RVector(x.type, x.data, {"dim": int_([len(x.data), 1]), **(
            {"dimnames": RList([nm, NULL])} if nm is not None else {})})
    if len(dim_of(x)) != 2:
        raise NotSupported("scale() of an array")
    nr, nc = dim_of(x)
    names = _labels(x)[1]
    with mem.reserve(4 * len(x.data), "double", (4 * nc, "double")):
        cols = [[None if e is None else float(e) for e in x.data[j * nr:(j + 1) * nr]] for j in range(nc)]
        marks, changed, kind = {}, False, "double"
        center, given = _one_per_column(_arg(args, "center"), "center", nc, call)
        if center is not None:
            if center is True:
                center = [_mean(sess, c) for c in cols]
                kept = names
            else:
                kept = NULL
            cols = [[None if e is None or m is None else e - m for e in c] for c, m in zip(cols, center)]
            if given == "integer" and x.type != "double":
                # (integers less an integer are integers: test_14.R scale-integer)
                kind = "integer"
                if any(e is not None and abs(e) > 2147483647 for c in cols for e in c):
                    raise NotSupported("scale(center =) of integers past the integers")
            marks["scaled:center"] = _as_given(center, given, kept)
            changed = True
        by, given = _one_per_column(_arg(args, "scale"), "scale", nc, call)
        if by is not None:
            if by is True:
                by = [_spread(sess, c) for c in cols]
                kept = names
            else:
                kept = NULL
            cols = [[None if e is None or m is None else _divided(e, m) for e in c] for c, m in zip(cols, by)]
            marks["scaled:scale"] = _as_given(by, given, kept)
            changed, kind = True, "double"
        if not changed:
            return RVector(x.type, x.data, {k: v for k, v in x.attrs.items() if k != "names"})
        return RVector(kind, [e if kind == "double" or e is None else int(e) for c in cols for e in c],
                       {**{k: v for k, v in x.attrs.items() if k != "names"}, **marks})


def _one_per_column(v, what, nc, call):
    """None where v is FALSE, True where TRUE, else its number for each column; and the type of the numbers."""
    if v is MISSING:
        return True, "double"
    if isinstance(v, RVector) and v.type == "logical" and len(v.data) == 1 and v.data[0] is not None:
        return True if v.data[0] else None, "double"
    if not isinstance(v, RVector) or v.type not in ("integer", "double") or v.attrs or None in v.data:
        raise NotSupported("scale(%s =) of this kind" % what)
    if len(v.data) != nc:
        raise _of_method("scale", call, "length of '%s' must equal the number of columns of 'x'" % what)
    return [float(e) for e in v.data], v.type


def _as_given(numbers, kind, names):
    return RVector(kind, [int(e) for e in numbers] if kind == "integer" else numbers, None if names is NULL else {"names": names})


def _mean(sess, col):
    kept = [e for e in col if e is not None and e == e]
    from .rowcol import _reduce
    return _reduce("double", kept, False, True) if kept else math.nan


def _spread(sess, col):
    kept = [e for e in col if e is not None and e == e]
    total = _total(sess, "double", [e * e for e in kept]).data[0]
    return math.sqrt(total / max(1, len(kept) - 1)) if total == total else math.nan


def _divided(a, b):
    if b:
        return a / b
    return math.nan if a == 0 or a != a else math.copysign(math.inf, a) * math.copysign(1.0, b)


# ---------------------------------------------------------------- xtabs

def _own_variables(sess, call, formula, data):
    """The names and values of y ~ a + b's variables, inside a function or with(): data's columns, else what the call's
    own environment holds, which is the formula's when it is written in the call."""
    from .frames import is_df
    from .models import _columns, _eval_variable
    columns = _columns(data) if is_df(data) else None
    if data is not NULL and columns is None:
        raise NotSupported("xtabs() of this kind of data inside a function or with()")
    written = any(isinstance(e, Lang) and isinstance(e.fn, Sym) and e.fn.name == "~" for _, e in call.args)

    def terms(e):
        if isinstance(e, Lang) and isinstance(e.fn, Sym) and e.fn.name == "+" and len(e.args) == 2:
            return terms(e.args[0][1]) + terms(e.args[1][1])
        if not isinstance(e, Sym) or e.name == ".":
            raise NotSupported("xtabs() of this formula inside a function or with()")
        return [e]
    left = [formula.args[0][1]] if len(formula.args) == 2 else []
    right = terms(formula.args[-1][1])
    if len({e.name for e in right}) != len(right):
        raise NotSupported("xtabs() of this formula inside a function or with()")
    if left and isinstance(left[0], Sym):
        # (the left side isn't a factor too, R 4.5.3: test_14.R response-on-the-right)
        right = [e for e in right if e.name != left[0].name]
        if not right:
            raise NotSupported("xtabs() without a factor")
    if not written and any(not isinstance(e, Sym) or columns is None or e.name not in columns for e in left + right):
        raise NotSupported("xtabs() of a formula made elsewhere inside a function or with()")
    try:
        values = [_eval_variable(sess, e, columns) for e in left + right]
    except RError as err:
        # (R's error is under its own code's call)
        err.call = PLAIN
        raise
    if any(not isinstance(v, RVector) or is_array(v) or len(v.data) != len(values[0].data) for v in values):
        raise NotSupported("xtabs() of variables of this kind inside a function or with()")
    return [e.name for e in right], values[len(left):], values[0] if left else None


def xtabs(sess, call, args):
    """xtabs(formula, data, subset, na.action, addNA = FALSE, exclude, drop.unused.levels = FALSE, na.rm = FALSE): the
    counts of the right side's variables' levels, or the left side's sums."""
    from .args import match
    from .base import FORMALS
    from .formula import is_formula
    from .models import _columns, _eval_variable, _take, model_frame
    vals = dict(args)
    formula, data = vals.get("formula", MISSING), vals.get("data", NULL)
    if not is_formula(formula):
        raise NotSupported("xtabs() without a formula")
    if "exclude" in vals or "sparse" in vals:
        raise NotSupported("xtabs(exclude =) or xtabs(sparse =)")
    add_na = _flag(vals["addNA"], "xtabs(addNA =)") if "addNA" in vals else False
    drop = _flag(vals["drop.unused.levels"], "xtabs(drop.unused.levels =)") if "drop.unused.levels" in vals else False
    na_rm = _flag(vals["na.rm"], "xtabs(na.rm =)") if "na.rm" in vals else False
    action = "na.pass"
    if "na.action" in vals:
        f = force_arg(sess, vals["na.action"])
        if not isinstance(f, RBuiltin) or f.name not in ("na.omit", "na.pass"):
            raise NotSupported("xtabs(na.action =) other than na.omit or na.pass")
        action = f.name
    if data is not NULL and is_table(data):
        raise NotSupported("xtabs(data =) a table")
    if len(formula.args) == 2 and isinstance(formula.args[0][1], RVector):
        # (a constant on the left is an error of the model's terms in R)
        raise NotSupported("xtabs() with a constant on the left side")
    if data is MISSING:
        data = NULL
    if not pipes_only(sess.frame) or sess.scopes:
        if action != "na.pass":
            raise NotSupported("xtabs(na.action =) inside a function or with()")
        names, cols, response = _own_variables(sess, call, formula, data)
    else:
        mf = model_frame(sess, call, [("formula", formula), ("data", data), ("na.action", chr_([action]))])
        terms = mf.attrs["terms"].attrs
        names, cols = list(mf.attrs["names"].data), list(mf.data)
        response = None
        if terms["response"].data[0]:
            response = cols.pop(0)
            left = names.pop(0)
        if [n for n in terms["term.labels"].data if response is None or n != left] != names:
            if any(o > 1 for o in terms["order"].data):
                raise RError("interactions are not allowed", call)
            raise NotSupported("xtabs() of this formula")
    if not cols:
        raise NotSupported("xtabs() without a factor")
    if "subset" in vals:
        if action != "na.pass":
            raise NotSupported("xtabs() with both subset = and na.action =")
        s = vals["subset"].expr if isinstance(vals["subset"], LazyArg) else vals["subset"]
        s = _eval_variable(sess, s, _columns(data) if data is not NULL else None)
        if not isinstance(s, RVector) or s.type != "logical" or len(s.data) != len(cols[0].data):
            raise NotSupported("xtabs(subset =) other than a TRUE or FALSE for each row")
        keep = [e is not False for e in s.data]
        if None in s.data:
            # (a row of NAs for each NA)
            if any(not isinstance(c, RVector) for c in cols):
                raise NotSupported("xtabs(subset =) with an NA and this kind of variable")
            with mem.reserve(len(s.data) * (len(cols) + 1), "double"):
                cols, response = [[None if v is None else RVector(v.type, [None if t is None else e for e, t in zip(
                    v.data, s.data)], v.attrs) for v in vs] for vs in (cols, [response])]
                response = response[0]
        cols = [_take(c, keep) for c in cols]
        response = _take(response, keep) if response is not None else None
    from . import factors
    from .tables import _levels
    n = len(cols[0].data)
    if response is not None:
        if not isinstance(response, RVector) or response.type not in ("logical", "integer", "double") or response.attrs:
            raise NotSupported("xtabs() with this kind of left side")
    with mem.reserve(2 * n, "integer", *[(n, "character")] * len(cols)):
        parts = []
        for c in cols:
            levels, codes = _levels(c, "ifany" if add_na else "no", not add_na, MISSING)
            if drop and factors.is_factor(c):
                used = {k for k in codes if k is not None}
                at = {k: i for i, k in enumerate(k for k in range(len(levels)) if k in used)}
                levels = [l for k, l in enumerate(levels) if k in used]
                codes = [None if k is None else at[k] for k in codes]
            parts.append((levels, codes))
        extents = [len(levels) for levels, _ in parts]
        total = 1
        for d in extents:
            total *= d
        if not total:
            raise NotSupported("xtabs() of variables without levels")
        with mem.reserve(total, "list" if response is not None else "integer"):
            cells = [[] for _ in range(total)] if response is not None else [0] * total
            for i in range(n):
                at, stride = 0, 1
                for (_, codes), d in zip(parts, extents):
                    if codes[i] is None:
                        break
                    at += codes[i] * stride
                    stride *= d
                else:
                    if response is None:
                        cells[at] += 1
                    elif not (na_rm and (response.data[i] is None or response.data[i] != response.data[i])):
                        cells[at].append(response.data[i])
            kind = "integer"
            if response is not None:
                sums = [_total(sess, response.type, c) for c in cells]
                kind = _sum_type(response.type, sums)
                cells = [None if t.data[0] is None else float(t.data[0]) if kind == "double" else t.data[0] for t in sums]
    plan = match(call, FORMALS["xtabs"], "xtabs")
    # (the call as R matches it: under its formals' names, in their order)
    order = ("formula", "data", "subset", "sparse", "na.action", "na.rm", "addNA", "exclude", "drop.unused.levels")
    shown = Lang(call.fn, sorted([(formal, e) for (_, e), formal in zip(call.args, plan)],
                                 key=lambda a: order.index(a[0]) if a[0] in order else len(order)))
    return RVector(kind, cells, {
        "dim": int_(extents), "dimnames": RList([chr_(levels) for levels, _ in parts], {"names": chr_(names)}),
        "class": chr_(["xtabs", "table"]), "call": shown})


# ---------------------------------------------------------------- summary of a table

def summary_table(sess, x):
    """summary() of a table: how many cases and factors, and, of two factors or more, Pearson's test that all are
    independent (?summary.table)."""
    b = bare(x)
    if not is_array(b) or x.type not in ("integer", "double"):
        raise NotSupported("summary() of this kind of table")
    dim = dim_of(b)
    cases = _total(sess, b.type, b.data)
    items = [("n.vars", int_([len(dim)])), ("n.cases", cases)]
    if len(dim) > 1:
        if any(e is None or e != e for e in b.data) or not all(dim):
            raise NotSupported("summary() of a table of several factors with a missing count")
        n = float(cases.data[0])
        # (each cell's expected count, n times the product of its margins' shares: Pearson, Phil. Mag. 50 (1900) 157.  The
        # shares are sums of count / n and their product keeps a 64-bit mantissa until its end, as prod()'s does: 0 of 5,397
        # random tables differ from R 4.5.3's statistic in any bit, of 2 or 3 factors, 238 to 388 of 800 with a product
        # in doubles, 594 of 1,498 with sums of counts divided by n)
        from .summary import _LD
        with mem.reserve(3 * len(b.data), "double"):
            shares, parts, least = [], [], True
            if n:
                part = RVector("double", [o / n for o in b.data], b.attrs)
                shares = [[_LD.of(t) for t in _sums(sess, part, [k]).data] for k in range(len(dim))]
            for i, o in enumerate(b.data):
                e, rest = _LD(1, 0), i
                for k, d in enumerate(dim if n else ()):
                    e = e.mul(shares[k][rest % d])
                    rest //= d
                e = n * e.to_double() if n else math.nan
                # (approx.ok: every expected count at least 5.  R 4.5.3 fixes the limit from both sides, in
                # rill-tests/table/test_12.R summary-approx: TRUE at exactly 5, FALSE at 4.9995)
                least = least and e >= 5
                parts.append(_divided((o - e) * (o - e), e))
            stat = _total(sess, "double", parts).data[0]
        df = math.prod(dim) - 1 - sum(d - 1 for d in dim)
        items += [("statistic", RVector("double", [stat])), ("parameter", RVector("double", [float(df)])),
                  ("approx.ok", RVector("logical", [least if n else None])), ("p.value", upper_chisq(sess, stat, df)),
                  ("call", x.attrs.get("call", NULL))]
    elif "call" in x.attrs:
        raise NotSupported("summary() of xtabs()'s value with one factor")
    return RList([v for _, v in items], {"names": chr_([k for k, _ in items]), "class": chr_(["summary.table"])})


def upper_chisq(sess, stat, df):
    """P(X > stat) for a chi-squared X with df degrees of freedom."""
    if stat != stat:
        return RVector("double", [math.nan])
    return RVector("double", [_upper_chisq(stat, df)])


def _upper_chisq(stat, df):
    """Q(df/2, stat/2) for a whole df: the finite sums of Abramowitz and Stegun, 26.4.4 and 26.4.5 (all terms positive,
    so nothing cancels)."""
    x = stat / 2
    if df <= 0 or df > 100000:
        # (100,000 terms: the sum's cost is bounded; R's own answer to df = 0 isn't asked for here)
        raise NotSupported("a chi-squared test with %d degrees of freedom" % df)
    if x <= 0:
        # (below 0 too, which negative counts give: P(X > stat) of a positive X)
        return 1.0
    if x == math.inf:
        return 0.0
    half = df % 2 / 2
    first = math.erfc(math.sqrt(x)) if half else 0.0
    steps = df // 2
    if not steps:
        return first
    # (from the largest term both ways, its logarithm first where a factor could leave the doubles: gamma(a) does past
    # a = 171.6 and exp(-x) past x = 745, and up to the limits here, 100 and 500, no factor or product of them does,
    # 500^100 being 8e269: x^a e^-x / gamma(a + 1), a/x and x/a of each to the next)
    top = steps - 1 + half
    peak = min(steps - 1, int(x)) + half
    most = math.exp(peak * math.log(x) - x - math.lgamma(peak + 1)) if x > 500 or peak > 100 else \
        x ** peak * math.exp(-x) / math.gamma(peak + 1)
    total, a, term = [], peak, most
    # (down to a = 0 for an even df, to 1/2 for an odd one: the next, -1 or -1/2, is below any bound between -1/2 and 0)
    while a > -0.25 and term:
        total.append(term)
        term *= a / x
        a -= 1
    a, term = peak + 1, most
    while a <= top and term:
        term *= x / a
        total.append(term)
        a += 1
    return min(1.0, math.fsum(total) + first)


# ---------------------------------------------------------------- as.data.frame.matrix, append

def as_data_frame_matrix(sess, call, args):
    x = _arg(args, "x")
    if any(name != "x" for name, _ in args):
        raise NotSupported("as.data.frame.matrix() with other arguments")
    b = bare(x)
    if not is_array(b) or len(dim_of(b)) != 2:
        raise NotSupported("as.data.frame.matrix() of a value that isn't a matrix")
    dn = b.attrs.get("dimnames")
    m = RVector(b.type, b.data, {"dim": b.attrs["dim"], **({"dimnames": RList(dn.data)} if dn is not None else {})})
    return sess.builtins["as.data.frame"](sess, plain_call("as.data.frame"), [("x", m)])


def append(sess, call, args):
    """append(x, values, after = length(x)): c() of x's first `after` elements, the values, and x's others."""
    x, values, after = bare(_arg(args, "x")), bare(_arg(args, "values")), _arg(args, "after")
    whole = after is MISSING and all(type(v) is RVector for v in (x, values))
    for v in (x, values):
        if not whole and v is not NULL and not (isinstance(v, (RVector, RList)) and (not v.attrs or set(v.attrs) == {"names"})):
            raise NotSupported("append() of this kind of value")
    n = len(x.data) if x is not NULL else 0
    k = n
    if after is not MISSING:
        if not isinstance(after, RVector) or after.type not in ("integer", "double") or len(after.data) != 1 or \
                after.data[0] is None or not after.data[0] >= 0 or after.data[0] != int(min(after.data[0], 2 ** 53)):
            raise NotSupported("append(after =) other than a position")
        k = int(min(after.data[0], n))

    def part(lo, hi):
        attrs = {"names": chr_(x.attrs["names"].data[lo:hi])} if x.attrs else None
        return RList(x.data[lo:hi], attrs) if isinstance(x, RList) else RVector(x.type, x.data[lo:hi], attrs)
    pieces = [(None, x), (None, values)] if k == n else [(None, part(0, k)), (None, values), (None, part(k, n))]
    with mem.reserve(n, "list"):
        return sess._apply(sess.builtins["c"], plain_call("c"), pieces if k else pieces[1:] if k < n else pieces)


ENTRIES = {"margin.table": margin_table, "marginSums": margin_table, "addmargins": addmargins, "aperm": aperm,
           "sweep": sweep, "scale": scale, "xtabs": xtabs, "as.data.frame.matrix": as_data_frame_matrix, "append": append}
