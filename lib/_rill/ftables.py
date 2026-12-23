"""ftable(): a flat contingency table and its print (R 4.5.3 as a black box, rill-tests/table/)."""

from . import mem
from .eval import PLAIN, NotSupported, RError
from .margins import _slices, _sums, margin_of
from .tablefns import bare, dim_of, is_array, is_table, titles_of
from .values import MISSING, NULL, Lang, RList, RVector, Sym, chr_, int_

FTABLE = chr_(["ftable"])


def is_ftable(v):
    return type(v) is RVector and bool(v.attrs) and "row.vars" in v.attrs


def _arg(args, formal, default=NULL):
    return next((v for name, v in args if name == formal), default)


def ftable(sess, call, args):
    """ftable(x, ..., row.vars = NULL, col.vars = NULL): x, a table, a data frame or the factors to count, with the
    last of its variables as columns by default; or ftable(columns ~ rows, data)."""
    from .formula import is_formula
    from .frames import is_df
    rows, cols = _arg(args, "row.vars"), _arg(args, "col.vars")
    rest = [(name, v) for name, v in args if name not in ("row.vars", "col.vars")]
    if not rest or any(name == "subset" for name, _ in args):
        raise NotSupported("ftable() without a table or with subset =")
    x = rest[0][1]
    from .dispatch import refuse_own_default
    refuse_own_default(sess, "ftable", x)
    if is_formula(x):
        if rows is not NULL or cols is not NULL:
            raise NotSupported("ftable() of a formula with row.vars = or col.vars =")
        return _of_formula(sess, call, x, rest[1:])
    if not is_table(x) and not is_array(x) or len(rest) > 1:
        if is_df(x) and len(rest) == 1:
            x = sess.builtins["table"](sess, Lang(call.fn, [call.args[0]]), [(None, x)])
        elif any(name in ("exclude", "useNA", "dnn", "deparse.level") for name, _ in rest):
            raise NotSupported("ftable() with an option of table()'s")
        elif all(isinstance(v, RVector) and not is_array(v) for _, v in rest):
            given = [(name, e) for name, e in call.args if name not in ("row.vars", "col.vars")]
            if len(rest) != len(given) or len(rest) != len(args) and len(call.args) != len(args):
                raise NotSupported("ftable() of vectors in this call")
            if any(name is None and not isinstance(e, Sym) for name, e in given) and any(name is not None for name, _ in given):
                x = _untitled_beside_names(sess, call, given, rest)
            else:
                x = sess.builtins["table"](sess, Lang(call.fn, given), rest)
        else:
            raise NotSupported("ftable() of this kind of value")
    b = _counted(x)
    n = len(dim_of(b))
    if rows is NULL and cols is NULL:
        by_col = [n - 1]
        by_row = list(range(n - 1))
    elif cols is NULL:
        by_row = _vars_of(b, rows, "row.vars")
        by_col = [k for k in range(n) if k not in by_row]
    else:
        by_col = _vars_of(b, cols, "col.vars")
        by_row = [k for k in range(n) if k not in by_col] if rows is NULL else _vars_of(b, rows, "row.vars")
        if set(by_row) & set(by_col):
            raise NotSupported("ftable() with a variable as row and column")
    return _flat(sess, b, by_row, by_col)


def _untitled_beside_names(sess, call, given, rest):
    """The table of vectors, some under a name: the others have none (R 4.5.3: rill-tests/table/test_14.R ftable-names)."""
    titles = chr_([name or (e.name if isinstance(e, Sym) else "") for name, e in given])
    return sess.builtins["table"](sess, call, [("dnn", titles)] + [(None, v) for _, v in rest])


def _vars_of(b, given, what):
    """The dimensions row.vars or col.vars names or numbers."""
    dim, titles = dim_of(b), titles_of(b)
    if not isinstance(given, RVector) or given.type not in ("integer", "double", "character") or not given.data or \
            any(m is None or m != m for m in given.data):
        raise NotSupported("ftable(%s =) of this kind" % what)
    if any((m not in (titles or ())) if given.type == "character" else not 1 <= m <= len(dim) for m in given.data):
        raise RError("incorrect specification for '%s'" % what, PLAIN)
    return margin_of(b, given)


def _counted(x):
    b = bare(x)
    if not is_array(b) or len(dim_of(b)) < 2 or not all(dim_of(b)) or b.type not in ("integer", "double") or \
            any(v is NULL for v in getattr(b.attrs.get("dimnames"), "data", [NULL])):
        raise NotSupported("ftable() of this kind of table")
    return RVector(b.type, b.data, {k: b.attrs[k] for k in ("dim", "dimnames")})


def _of_formula(sess, call, f, rest):
    data = _arg(rest, "data", rest[0][1] if len(rest) == 1 and rest[0][0] is None else MISSING)
    if len(rest) != 1 or len(f.args) != 2:
        raise NotSupported("ftable() of this formula")

    def names(e):
        if isinstance(e, Sym):
            return [e.name]
        if isinstance(e, Lang) and isinstance(e.fn, Sym) and e.fn.name == "+" and len(e.args) == 2:
            return names(e.args[0][1]) + names(e.args[1][1])
        raise NotSupported("ftable() of this formula")
    cols, rows = names(f.args[0][1]), names(f.args[1][1])
    if "." in cols + rows or len(set(cols + rows)) != len(cols + rows):
        raise NotSupported("ftable() of this formula")
    from .frames import is_df
    if is_df(data):
        columns = dict(zip(data.attrs["names"].data, data.data))
        if any(n not in columns for n in rows + cols):
            raise NotSupported("ftable() of a formula with a variable that isn't in the data")
        used = [columns[n] for n in rows + cols]
        if any(not isinstance(v, RVector) or is_array(v) for v in used):
            raise NotSupported("ftable() of a formula with this kind of variable")
        # (only the rows without an NA in one of them)
        keep = [all(e is not None and e == e for e in row) for row in zip(*[v.data for v in used])]
        if not any(keep):
            raise NotSupported("ftable() of a formula without a complete row")
        if not all(keep):
            from .models import _take
            used = [_take(v, keep) for v in used]
        table = sess.builtins["table"](sess, call, [("dnn", chr_(rows + cols))] + list(zip(rows + cols, used)))
        b = _counted(table)
        n = len(rows)
        return _flat(sess, b, list(range(n)), list(range(n, n + len(cols))))
    if not is_table(data):
        raise NotSupported("ftable() of a formula with this data")
    b = _counted(data)
    return _flat(sess, b, margin_of(b, chr_(rows)), margin_of(b, chr_(cols)))


def _flat(sess, b, by_row, by_col):
    """b's counts summed over the other variables, a row for each combination of by_row's levels, the last fastest."""
    over = by_row[::-1] + by_col[::-1]
    if len(over) != len(dim_of(b)):
        b = _sums(sess, b, over)
        order = list(range(len(over)))
    else:
        order = over
    dim, dn, titles = dim_of(b), b.attrs["dimnames"].data, titles_of(b) or [""] * len(dim_of(b))
    k = len(by_row)
    nr = nc = 1
    for i in order[:k]:
        nr *= dim[i]
    for i in order[k:]:
        nc *= dim[i]
    with mem.reserve(len(b.data), b.type, (2 * len(b.data), "integer")):
        data = [b.data[at[0]] for at in _slices(dim, order)]

    def vars_(ks):
        return RList([dn[i] for i in ks], {"names": chr_([titles[i] for i in ks])})
    return RVector(b.type, data, {"dim": int_([nr, nc]), "class": FTABLE, "row.vars": vars_(order[:k][::-1]),
                                  "col.vars": vars_(order[k:][::-1])})


def print_ftable(sess, v, args, opts):
    """print() of a flat table: its columns' variables above, its rows' to the left, a label where it changes."""
    from . import fmt
    from .dispatch import refuse_own_method
    if any(name not in ("x", None, "digits") for name, _ in args or ()):
        raise NotSupported("print() of a flat table with these arguments")
    for g in ("print", "format"):
        refuse_own_method(sess, g, ["ftable"])
    nr, nc = v.attrs["dim"].data
    if nr * nc > sess.options["max.print"]:
        raise NotSupported("printing a flat table longer than max.print")
    rows, cols = v.attrs["row.vars"], v.attrs["col.vars"]
    k, m = len(rows.data), len(cols.data)
    with mem.reserve((nr + m + 1) * (nc + k + 1), "character"):
        # (the counts of every column formatted together, R 4.5.3)
        cells = fmt.format_elements(RVector(v.type, v.data), False, opts)
        width = max(fmt.width(s) for s in cells)
        cells = [s.rjust(width) for s in cells]

        def labels(vars_, n):
            # (for each variable, its level in each of n rows or columns, "" where it is the one before)
            out, step = [], n
            for i, levels in enumerate(vars_.data):
                size = len(levels.data)
                step //= size
                line = []
                for j in range(n):
                    e = levels.data[j // step % size]
                    line.append(("NA" if e is None else e) if j % step == 0 else "")
                out.append(line)
            return out
        left, top = labels(rows, nr), labels(cols, nc)
        grid = [[""] * k + [cols.attrs["names"].data[i]] + top[i] for i in range(m)]
        grid.append(list(rows.attrs["names"].data) + [""] * (nc + 1))
        for i in range(nr):
            grid.append([left[j][i] for j in range(k)] + [""] + [cells[i + nr * j] for j in range(nc)])
        if any("\n" in s or "\t" in s for line in grid for s in line):
            raise NotSupported("printing a flat table with a tab or a newline in a label")
        widths = [max(fmt.width(line[j]) for line in grid) for j in range(k + 1 + nc)]
        for line in grid:
            sess.write_out(" ".join(fmt._pad(s, w, j <= k) for j, (s, w) in enumerate(zip(line, widths))) + "\n")


ENTRIES = {"ftable": ftable}
