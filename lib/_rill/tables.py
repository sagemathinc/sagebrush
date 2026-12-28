"""table() and how a table prints (design/rill.md §4), in rill-more: imported at the first table() or the first
table printed.  What each returns, prints and refuses is R 4.5.3's (rill-tests/table/); each result's whole peak
is reserved before it is built (§8.5).

A table is an integer vector of counts with three attributes: "dim", one extent per factor; "dimnames", a list
of each factor's levels as strings (NA as an NA string), named by the factors' names unless dnn = NULL; and
"class", "table".  Its levels are factor()'s: a factor's own levels, else the vector's distinct values in R's
order (numbers by value, strings by R's collation) as strings, values that print alike counted together.

Each builtin is called as f(session, call, args), args being (formal or name, value) after R's matching.
"""

import math

from . import factors, fmt, mem
from .eval import NotSupported, RError
from .values import MISSING, NULL, Lang, RList, RVector, Sym, plain, sym, taken

USE_NA = ("no", "ifany", "always")
# (prop.table's live bytes per group total while it sums, beyond the result's doubles: its list slot, an extended
# accumulator (an object and its integer) and the transient ones each addition and the rounding make.  With a total
# per cell of 20,000, the CLI's engine holds 738,576 bytes in all (its heap after full collections; test/rill.test.ts
# pins it within the reservation) and CPython's tracemalloc 2,724,736; 192 covers both)
GROUP_BYTES = 192


def _arg(args, formal, default=MISSING):
    for name, v in args:
        if name == formal:
            return v
    return default


def _string(v, what):
    if isinstance(v, RVector) and v.type == "character" and len(v.data) == 1 and v.data[0] is not None and plain(v):
        return v.data[0]
    raise NotSupported("%s other than a string" % what)


def _items(call, args):
    """The factors to cross, as (tag, value, expression or None): table's `...` in order, or the columns of one
    list or data frame argument, under its names."""
    exprs = [e for _, e in call.args] if len(call.args) == len(args) else None
    if exprs is not None and any(isinstance(e, Sym) and e.name == "..." for e in exprs):
        exprs = None
    items = []
    for k, (name, v) in enumerate(args):
        if name in ("exclude", "useNA", "dnn", "deparse.level"):
            continue
        items.append((name, v, exprs[k] if exprs is not None else None))
    if len(items) == 1 and isinstance(items[0][1], RList):
        lst = items[0][1]
        if lst.attrs and not set(lst.attrs) <= {"names", "class", "row.names"}:
            raise NotSupported("table() of a list with attributes other than names")
        names = lst.attrs.get("names") if lst.attrs else None
        if names is None:
            raise NotSupported("table() of a list without names")
        items = [(nm, e, None) for nm, e in zip(names.data, lst.data)]
    return items


def _name(tag, expr, level):
    """A factor's name in the dimnames: its tag; else, under deparse.level 1, the argument when it is a symbol, or
    under deparse.level 2 the argument deparsed; else ""."""
    if tag:
        return tag
    if level == 0:
        return ""
    if expr is None:
        raise NotSupported("table() of arguments passed through ... without names")
    if isinstance(expr, Sym):
        return expr.name
    return fmt.deparse(expr) if level == 2 else ""


def _levels(v, use_na, drop_nan, exclude):
    """(levels, the level index of each element or None where it isn't counted): factor()'s levels, then NaN
    (unless excluded) and NA (under useNA "always", or "ifany" when there is one) in the order they first appear,
    an NA that doesn't appear last (R 4.5.3)."""
    from .base import coerce_elt
    if factors._is_date(v):
        v = factors.factor(None, None, [("x", v)])
    v = taken(v)
    if factors.is_factor(v):
        if set(v.attrs) - {"names", "levels", "class"}:
            raise NotSupported("table() of a factor with attributes other than names")
        if exclude is not MISSING and exclude is not NULL:
            raise NotSupported("table(exclude =) of a factor")
        levels = list(factors.levels_of(v))
        where = {l: k for k, l in enumerate(levels)}
        keys = [None if s is None else where[s] for s in factors.labels_of(v)]
    else:
        if not isinstance(v, RVector) or v.type == "complex" or (v.attrs and set(v.attrs) != {"names"}):
            raise NotSupported("table() of this kind of value")
        if drop_nan and v.type != "double" and exclude is not MISSING:
            raise NotSupported("table(exclude = NaN) of a %s vector" % v.type)
        levels, where = [], {}
        for s in factors._sorted_unique(v):
            if s != "NaN" or v.type != "double":
                if s not in where:
                    where[s] = len(levels)
                    levels.append(s)
        keys = []
        for e in v.data:
            if e is None:
                keys.append(None)
            elif v.type == "double" and e != e:
                keys.append("NaN")
            else:
                keys.append(where[coerce_elt(e, v.type, "character")])
    # (NaN and NA, levels of their own after the rest, in the order they first appear)
    special = []
    for c in keys:
        if c is None and use_na != "no" and None not in special:
            special.append(None)
        elif c == "NaN" and not drop_nan and "NaN" not in special:
            special.append("NaN")
    if use_na == "always" and None not in special:
        special.append(None)
    at = {}
    for s in special:
        at[s] = len(levels)
        levels.append(s)
    codes = [at.get(c) if c is None or c == "NaN" else c for c in keys]
    return levels, codes


def table(sess, call, args):
    """table(..., exclude = if (useNA == "no") c(NA, NaN), useNA = "no", dnn, deparse.level = 1)."""
    items = _items(call, args)
    if not items:
        raise RError("nothing to tabulate", call)
    exclude = _arg(args, "exclude")
    u = _arg(args, "useNA")
    if u is not MISSING:
        use_na = _string(u, "table(useNA =)")
        if use_na not in USE_NA:
            raise NotSupported("table(useNA =) other than \"no\", \"ifany\" or \"always\"")
    # (what exclude leaves out, R 4.5.3: by default NA and NaN, with useNA "no"; NULL, nothing; else the NA and
    # NaN it holds, each on its own, and useNA "ifany" unless it holds NA)
    if exclude is MISSING:
        use_na = "no" if u is MISSING else use_na
        drop_nan = use_na == "no"
    elif u is not MISSING:
        raise NotSupported("table() with both exclude = and useNA =")
    elif exclude is NULL:
        use_na, drop_nan = "ifany", False
    else:
        if not (isinstance(exclude, RVector) and plain(exclude)
                and exclude.type in ("logical", "double", "character")
                and all(e is None or e != e for e in exclude.data)):
            raise NotSupported("table(exclude =) other than NULL, NA or NaN")
        drop_nan = exclude.type == "double" and any(e is not None for e in exclude.data)
        use_na = "no" if any(e is None for e in exclude.data) else "ifany"
    level = _arg(args, "deparse.level")
    if level is MISSING:
        level = 1
    elif isinstance(level, RVector) and level.type in ("integer", "double") and len(level.data) == 1 \
            and level.data[0] in (0, 1, 2) and plain(level):
        level = int(level.data[0])
    else:
        raise NotSupported("table(deparse.level =) other than 0, 1 or 2")
    dnn = _arg(args, "dnn")
    if dnn is MISSING:
        names = [_name(tag, expr, level) for tag, _, expr in items]
    elif dnn is NULL:
        names = None
    elif isinstance(dnn, RVector) and dnn.type == "character" and len(dnn.data) == len(items) \
            and None not in dnn.data and plain(dnn):
        names = list(dnn.data)
    else:
        raise NotSupported("table(dnn =) other than one name per factor")
    for _, v, _ in items:
        if not isinstance(v, RVector):
            raise NotSupported("table() of this kind of value")
    n = len(items[0][1].data)
    if any(len(v.data) != n for _, v, _ in items):
        raise RError("all arguments must have the same length", call)
    k = len(items)
    # (each factor's level strings and indices, then the counts.  One factor's counts are bounded before its levels
    # are known, one per element or level and NA's, so its whole peak is one reservation; two or more factors'
    # extents are known only once their levels are, so their counts are reserved inside, a peak in two steps)
    bound = (len(factors.levels_of(items[0][1])) if factors.is_factor(items[0][1]) else n) + 1 if k == 1 else 0
    with mem.reserve(bound, "integer", *([(n, "character"), (n, "integer")] * k)):
        parts = [_levels(v, use_na, drop_nan, exclude) for _, v, _ in items]
        extents = [len(levels) for levels, _ in parts]
        total = 1
        for d in extents:
            total *= d
        with mem.reserve(0 if k == 1 else total, "integer"):
            counts = [0] * total
            for i in range(n):
                at, stride = 0, 1
                for levels, codes in parts:
                    c = codes[i]
                    if c is None:
                        break
                    at += c * stride
                    stride *= len(levels)
                else:
                    counts[at] += 1
    # (a factor without levels has NULL in the dimnames, R 4.5.3)
    dimnames = RList([RVector("character", levels) if levels else NULL for levels, _ in parts],
                     {"names": RVector("character", names)} if names is not None else None)
    return RVector("integer", counts, {"dim": RVector("integer", extents), "dimnames": dimnames,
                                       "class": RVector("character", ["table"])})


def prop_table(sess, call, args):
    """prop.table(x, margin = NULL) and proportions() (R 4.5.3, rill-tests/table/): x divided by its sum, or with a
    margin by the sums over the cells that share the margin's levels (a row's for 1, a column's for 2, each cell's
    own for both); a table stays a table, its attributes in the order arithmetic gives them (class, dim, dimnames).
    A vector without a dim is divided by its sum, its names kept.  An empty table, a margin that isn't one or both
    of the dims, and anything but a table or a numeric vector are refused."""
    x, margin = _arg(args, "x"), _arg(args, "margin")
    if not isinstance(x, RVector) or x.type not in ("logical", "integer", "double"):
        raise NotSupported("prop.table() of this kind of value")
    # (a part of a summary is a table without extents: divided as a vector is, its class kept, and R has no margin of it)
    table = is_table(x) and "dim" in x.attrs
    if is_table(x):
        extents = _parts(x)[0]
        if 0 in extents:
            raise NotSupported("prop.table() of an empty table")
    elif x.attrs and set(x.attrs) != {"names"} or factors.is_factor(x):
        raise NotSupported("prop.table() of a value with attributes other than names")
    else:
        extents = [len(x.data)]
    if margin is MISSING or margin is NULL:
        keep = []
    elif is_table(x) and isinstance(margin, RVector) and margin.type in ("logical", "integer", "double") \
            and plain(margin) and len(margin.data) == 1 and (margin.data[0] is None or margin.data[0] != margin.data[0]
                                                               or margin.data[0] > len(extents)):
        # (one margin that is NA, NaN or past the dims: R's error from the apply() inside, R 4.5.3)
        err = RError("'MARGIN' does not match dim(X)", Lang(sym("apply"), [(None, sym("x")), (None, sym("margin")),
                                                                           (None, sym("sum"))]))
        err.frames = ("prop.table", "sweep", "aperm", "array", "marginSums", "apply")
        raise err
    elif table and isinstance(margin, RVector) and margin.type in ("integer", "double") and plain(margin) \
            and 0 < len(margin.data) <= len(extents) and len(set(margin.data)) == len(margin.data) \
            and all(m is not None and m == m and not math.isinf(m) and m == int(m) and 1 <= m <= len(extents)
                    for m in margin.data):
        keep = sorted(int(m) - 1 for m in margin.data)
    else:
        raise NotSupported("prop.table(margin =) other than NULL or the table's dims")
    if any(e is None or (x.type == "double" and e != e) for e in x.data):
        raise NotSupported("prop.table() of a value with NA or NaN")
    n = len(x.data)
    groups = 1
    for k in keep:
        groups *= extents[k]
    # (the result as doubles; and one total per group of cells sharing the margin's levels, kept in one list: an
    # extended accumulator while summing, GROUP_BYTES each with its slot, measured, then its double in its place)
    with mem.reserve(n, "double", extra_bytes=groups * GROUP_BYTES):
        def group(i):
            # (the cell's position among the margin's level combinations: its index along each kept dim)
            at, stride, rest = 0, 1, i
            for k, d in enumerate(extents):
                if k in keep:
                    at += (rest % d) * stride
                    stride *= d
                rest //= d
            return at
        # (each total as R's sum makes it: integers exactly, doubles in an extended accumulator, rounded once)
        from .summary import _LD
        double = x.type == "double"
        sums = [_LD() if double else 0] * groups
        for i, e in enumerate(x.data):
            g = group(i)
            sums[g] = sums[g].add(_LD.of(e)) if double else sums[g] + int(e)
        for g in range(groups):
            sums[g] = sums[g].to_double() if double else float(sums[g])
        out = []
        for i, e in enumerate(x.data):
            s = sums[group(i)]
            out.append(float(e) / s if s else (math.nan if e == 0 else math.copysign(math.inf, e)))
        if table:
            return RVector("double", out, {"class": x.attrs["class"], "dim": x.attrs["dim"],
                                           "dimnames": x.attrs["dimnames"]})
        return RVector("double", out, dict(x.attrs) if x.attrs else None)


ENTRIES = {"table": table, "prop.table": prop_table}


# ---------------------------------------------------------------- printing

def is_table(v):
    c = v.attrs.get("class") if isinstance(v, RVector) and v.attrs else None
    return c is not None and "table" in c.data


def _parts(v):
    """A table's (extents, the levels of each factor, the factors' names or None).  One without extents, summary(x)[],
    prints as its named values do, and so as one factor without a name (R 4.5.3)."""
    if set(v.attrs) == {"names", "class"} and list(v.attrs["class"].data) == ["table"] and v.data:
        return [len(v.data)], [v.attrs["names"].data], None
    if set(v.attrs) != {"dim", "dimnames", "class"} or list(v.attrs["class"].data) != ["table"]:
        raise NotSupported("printing a table with attributes other than dim and dimnames")
    d, dn = v.attrs["dim"], v.attrs["dimnames"]
    if not isinstance(dn, RList) or len(dn.data) != len(d.data) or (dn.attrs and set(dn.attrs) != {"names"}):
        raise NotSupported("printing a table whose dimnames aren't a list of the levels")
    levels = []
    for e, x in zip(dn.data, d.data):
        if e is NULL and x == 0:
            e = RVector("character", [])
        if not (isinstance(e, RVector) and e.type == "character" and len(e.data) == x and not e.attrs):
            raise NotSupported("printing a table whose dimnames aren't a list of the levels")
        levels.append(e.data)
    names = dn.attrs.get("names") if dn.attrs else None
    if names is not None and None in names.data:
        raise NotSupported("printing a table with an NA factor name")
    return list(d.data), levels, names.data if names is not None else None


def _cells(v, opts):
    """The counts formatted together, as print() formats a vector, then an NA or NaN cell blanked to the common
    width ("NA" and "NaN" count toward it); when every cell is NA or NaN, they are empty (R 4.5.3)."""
    cells = fmt.format_elements(RVector(v.type, v.data), False, opts)
    missing = [e is None or (v.type == "double" and e != e) for e in v.data]
    if all(missing):
        return [""] * len(cells)
    w = max(fmt.width(s) for s in cells)
    return [" " * w if m else s for m, s in zip(missing, cells)]


def print_table(sess, v, opts, max_print=None, gap=1):
    """print() of a table of one or two factors (R 4.5.3, rill-tests/table/): "< table of extent 0 >" for one
    with no cells; one factor as a named vector of its counts under the factor's name (an empty line for ""); two
    as a matrix of the counts formatted together, the row factor's name over its levels, which are indented by
    two, and the column factor's name over the column heads.  An NA or NaN count prints blank."""
    extents, levels, names = _parts(v)
    if v.type not in ("logical", "integer", "double") and not (v.type == "character" and "dim" not in v.attrs):
        raise NotSupported("printing a table of %s values" % v.type)
    write = sess.write_out
    if 0 in extents:
        write("< table of extent %s >\n" % " x ".join(str(x) for x in extents))
        return
    if len(extents) > 2:
        raise NotSupported("printing a table of more than two factors")
    if len(extents) == 2 and names is None:
        raise NotSupported("printing a two-way table without factor names")
    from .base import _print_need
    view = RVector(v.type, v.data, {"dim": v.attrs["dim"], "dimnames": v.attrs["dimnames"]} if len(extents) == 2
                   else {"names": RVector("character", levels[0])})
    if len(extents) == 2:
        from .mat import print_need
        strings, extra = print_need(view, row_padding=False)
    else:
        strings, extra = _print_need(view)
    # Reserve escaped factor names while computing the layout. Repeated heading/padding output is admitted
    # separately below, using the actual number of blocks, before any output is written.
    head = sum(10 * len(s) + 1 for s in names) if names is not None else 0
    # (the gap's padding is written only for the cells and labels max lets through: count those, not every cell)
    if len(extents) == 2:
        nr, nc = extents
        if max_print is not None and max_print < nr * nc:
            nc = min(nc, max_print)
            nr = max(1, max_print // extents[1])
        shown = nr * nc + nr + nc
    else:
        shown = 2 * (len(v.data) if max_print is None or len(v.data) <= max_print + 1 else max_print)
    with mem.reserve(0, "character", (strings + 2, "character"),
                     extra_bytes=extra + 2 * head + 2 * max(0, gap - 1) * shown):
        cells = _cells(v, opts)
        if len(extents) == 1:
            if names is not None:
                write(fmt.escape_string(names[0], "") + "\n")
            limit = len(cells) if max_print is None or len(cells) <= max_print + 1 else max_print
            if limit:
                fmt._print_named(cells[:limit], levels[0][:limit], write, opts, gap=gap,
                                 value_width=max(fmt.width(s) for s in cells))
            else:
                write("\n")
            if limit < len(cells):
                write(" [ reached 'max' / getOption(\"max.print\") -- omitted %d entries ]\n" % (len(cells) - limit))
            return
        nr, nc = extents
        shown_nr, shown_nc = nr, nc
        if max_print is not None and max_print < nr * nc:
            shown_nc = min(nc, max_print)
            shown_nr = max(1, max_print // nc)
        cw = max(fmt.width(s) for s in cells)
        rlab = ["<NA>" if s is None else fmt.escape_string(s, "") for s in levels[0]]
        heads = ["<NA>" if s is None else fmt.escape_string(s, "") for s in levels[1]]
        rows_name, cols_name = (fmt.escape_string(s, "") for s in names)
        lw = max(fmt.width(s) for s in rlab)
        rw = max(fmt.width(rows_name), lw + 2)
        # (a column whose every count is NA or NaN is as wide as its head, its cells blank; the others take the
        # common width, which "NA" and "NaN" count toward, R 4.5.3)
        empty = [all(e is None or (v.type == "double" and e != e) for e in v.data[j * nr:(j + 1) * nr])
                 for j in range(nc)]
        widths = [fmt.width(h) if empty[j] else max(cw, fmt.width(h)) for j, h in enumerate(heads)]
        cells = ["" if empty[k // nr] else c for k, c in enumerate(cells)]
        # A single column always prints, even when its gap alone exceeds width.
        # Otherwise wrap whole columns into consecutive blocks, repeating labels.
        start, blocks = 0, 0
        while True:
            end, used = start, rw
            while end < shown_nc:
                need = widths[end] + gap
                if end > start and used + need >= opts.width:
                    break
                used += need
                end += 1
            blocks += 1
            if end == shown_nc:
                break
            start = end
        rows = nr if shown_nc == 0 else shown_nr
        # rw is the actual padding width, not the escaped-length upper bound of the row factor's name.
        # The base reservation already holds cell/level layout; this covers every repeated factor heading
        # and row prefix, with output buffered twice. No per-block list is allocated by the sizing pass.
        with mem.reserve(0, "character", extra_bytes=2 * blocks * ((rows + 2) * rw + head)):
            start = 0
            while True:
                end, used = start, rw
                while end < shown_nc:
                    need = widths[end] + gap
                    if end > start and used + need >= opts.width:
                        break
                    used += need
                    end += 1
                write(" " * rw + cols_name + "\n")
                write(fmt._pad(rows_name, rw, True)
                      + "".join(" " * gap + fmt._pad(heads[j], widths[j], False) for j in range(start, end)) + "\n")
                for i in range(rows):
                    write(fmt._pad(fmt._pad(rlab[i], lw, True), rw, False)
                          + "".join(" " * gap + fmt._pad(cells[j * nr + i], widths[j], False)
                                    for j in range(start, end)) + "\n")
                if end == shown_nc:
                    break
                start = end
            omitted = []
            for count, label in ((nr - shown_nr, "row"), (nc - shown_nc, "column")):
                if count:
                    omitted.append("%d %s%s" % (count, label, "s" if count != 1 else ""))
            if omitted:
                write(" [ reached 'max' / getOption(\"max.print\") -- omitted %s ]\n" % " and ".join(omitted))
