"""table() and how a table prints (design/rill.md §4), in rill-more: imported at the first table() or the first
table printed.  What each returns, prints and refuses is R 4.5.3's (rill-tests/table/); each result's whole peak
is reserved before it is built (§8.5).

A table is an integer vector of counts with three attributes: "dim", one extent per factor; "dimnames", a list
of each factor's levels as strings (NA as an NA string), named by the factors' names unless dnn = NULL; and
"class", "table" (as.table() makes one of numbers or of an array).  Its levels are factor()'s: a factor's own levels,
else the vector's distinct values in R's order (numbers by value, strings by R's collation) as strings, values that
print alike counted together.

Each builtin is called as f(session, call, args), args being (formal or name, value) after R's matching.
"""

import math

from . import factors, fmt, frames, mem
from .base import _digits_integer, _is_table_class
from .eval import PLAIN, NotSupported, RError, argument_expr, method_call
from .values import MISSING, NULL, Lang, RBuiltin, RClosure, REnv, RList, RVector, Sym, has_class

USE_NA = ("no", "ifany", "always")
# (prop.table's live bytes per group total while it sums, beyond the result's doubles: its list slot, an extended
# accumulator (an object and its integer) and the transient ones each addition and the rounding make.  With a total
# per cell of 20,000, the CLI's engine holds 738,576 bytes in all (its heap after full collections; test/rill.test.ts
# pins it within the reservation) and CPython's tracemalloc 2,724,736; 192 covers both)
GROUP_BYTES = 192


# The other generics R's own function of each of base.TABLE_BUILTINS runs a program's method of on a table, by the
# argument the table is ("" for any): seen in R 4.5.3 with one method at a time that reports itself, for each generic
# of s3.DISPATCHES and some more, on eight tables and every builtin (the main ones in rill-tests/table/test_7.R,
# tab7-own-*).  Each stands for its group's method too ("/" for Ops); _more() has those that depend on more.
_TEXT = "as.character as.vector "
CONSULTED = {k: {a: g.split() for a, g in v.items()} for ks, v in (
    ("as.character", {"": "as.vector"}), ("as.numeric IQR", {"": "as.double"}), ("rev", {"": "dim length"}),
    ("as.formula formula", {"": "formula"}), ("terms", {"": "terms $"}), ("nrow ncol", {"": "dim"}),
    ("nlevels", {"": "levels"}), ("outer %o%", {"": "dim dimnames"}), ("match %in%", {"": _TEXT + "length mtfrm"}),
    ("order", {"": "is.numeric length xtfrm"}), ("substr", {"start": "as.integer", "stop": "as.integer"}),
    ("substring", {"first": "as.integer length", "last": "as.integer length"}),
    ("pretty", {"x": "as.double", "n": "%/%"}), (".pretty", {"x": "as.double"}), ("seq", {"": "length"}),
    ("nclass.Sturges seq_along", {"": "length"}), ("rep_len", {"x": "rep"}),
    ("mean", {"x": "is.numeric", "trim": "is.numeric length > >="}),
    ("table", {None: _TEXT + "length names unique", "exclude": _TEXT + "c length mtfrm"}),
    ("barplot", {"height": "dim", "names.arg": _TEXT + "length", "space": "* + cumsum length",
                 "width": "is.numeric length mean rep"})) for k in ks.split()}


_FROM_CALL = frozenset(("seq_along", "as.numeric", "formula", "terms"))
_DEPENDS = frozenset(("paste paste0 tolower toupper trimws substr substring mean order table outer %o% prop.table "
                      "proportions seq printCoefmat barplot").split())


def _is_flag(v, flag):
    return isinstance(v, RVector) and v.type == "logical" and v.data == [flag]


def _more(name, at, given, v):
    """The generics of CONSULTED's kind that depend on the call's other arguments (given, by name), or on v's type
    and size; at: the names of the arguments v is."""
    text, two, one = v.type == "character", len(v.attrs["dim"].data) == 2, len(v.data) == 1
    if name in ("paste", "paste0", "tolower", "toupper", "trimws") or \
            name in ("substr", "substring") and at & {"x", "text"}:
        # (a table of strings is taken as it is)
        return ["as.character", "as.vector"] if not text else ["length"] if name == "substring" else []
    if name == "mean" and "na.rm" in at and v.type == "logical":
        return ["length"]
    if name == "mean" and "x" in at and not text:
        if _is_flag(given.get("na.rm"), True):
            # (what is left without NA has the class still where it is more than one of a single extent)
            left = sum(e is not None and e == e for e in v.data) > 1 and not two
            return ["dim", "is.na"] + (["length"] + (["anyNA"] if "trim" in given else []) if left else [])
        return ["length"] + (["anyNA", "is.na"] if "trim" in given else [])
    if name == "order" and v.type in ("character", "logical"):
        return ["dim", "is.na", "names"]
    if name == "table" and None in at:
        use = given.get("useNA")
        nas = "exclude" in given or use is not None and getattr(use, "data", None) != ["no"]
        return (["anyNA", "is.na"] if nas else []) + (["mtfrm"] if text and "exclude" in given else [])
    if name in ("outer", "%o%"):
        fun = given.get("FUN")
        product = fun is None or not (isinstance(fun, RClosure) or isinstance(fun, RVector) and fun.data != ["*"])
        return (["as.vector"] if product else []) + (["length", "rep"] if fun is not None else [])
    if name in ("prop.table", "proportions"):
        if given.get("margin", NULL) is NULL:
            return ["sum", "/"]
        if "x" in at:
            m = getattr(given["margin"], "data", None)
            if m and isinstance(m[0], (int, float)) and m[0] > len(v.attrs["dim"].data):
                # (R's error, before the proportions)
                return ["as.matrix" if two else "as.array", "dim", "dimnames"]
        return ["/", "as.matrix" if two else "as.array", "as.vector", "dim", "dim<-", "dimnames"] if "x" in at else \
            ["%in%", "c", "length", "Ops"]
    if name == "seq":
        if not one:
            return ["dim"] if "length.out" in at else []
        out = ["is.finite"]
        if len(given) > 2 or given.keys() & {"by", "length.out", "along.with"}:
            out += ["Ops", "*", "+", "-", "/", "<", ">", "==", "abs", "ceiling", "as.integer", "as.double", "max", "rep"]
        return out
    if name == "printCoefmat":
        return ["dim"] + (["!=", "abs", "round", "as.matrix", "dimnames", "format", "is.finite", "is.na", "is.nan"]
                          if two else [])
    if name == "barplot" and "height" in at:
        labels, beside = "names.arg" not in given and not _is_flag(given.get("plot"), False), given.get("beside")
        if not two:
            return ["cbind"] + (["names"] if labels else [])
        if beside is None or _is_flag(beside, False):
            return ["as.matrix", "dim<-", "dimnames"]
        return ["*", "+", "range", "c"] + (["dimnames"] if labels else [])
    return []


def refuse_own_methods(sess, name, v, direct=True, at=(), given=None):
    """Refuse builtin name's call with table v among its arguments where the program defines a method R runs: name's
    own, or its group's, when v is the argument R looks at (direct), or one it consults."""
    from .dispatch import refuse_own_method
    from .s3 import DISPATCHES, GROUP
    classes, generics = v.attrs["class"].data, []
    if direct and (name in DISPATCHES or name in ("as.data.frame", "data.frame")):
        for g in ("as.data.frame" if name == "data.frame" else name, GROUP.get(name)):
            if g is not None:
                # (print.table and plot.table come before a print.default or plot.default of the program's own)
                refuse_own_method(sess, g, classes if g in ("print", "plot") else [*classes, "default"])
    if name in CONSULTED:
        generics += [g for a, gs in CONSULTED[name].items() if a == "" or a in at for g in gs]
    if name in _DEPENDS:
        generics += _more(name, set(at), given or {}, v)
    # (the primitives, and the functions that are generics themselves, see a method where they are called)
    outside = name not in _FROM_CALL
    for g in generics:
        refuse_own_method(sess, g, classes, outside)
        if g in GROUP:
            refuse_own_method(sess, GROUP[g], classes, outside)


def check_builtin(sess, f, e, args, v):
    """Whether the call goes through tablefns.call_of().  A table reaches only the builtins whose results on one have
    been checked against R 4.5.3's (base.TABLE_BUILTINS), and those by themselves only as table() makes it; any other
    call is call_of()'s to make or refuse, never a result that drops what R keeps (its names, dim or class)."""
    from .base import TABLE_BUILTINS
    from .s3 import GROUP, position
    name = e.fn.name if isinstance(e.fn, Sym) else None
    # (by the function itself: dimnames(t) <- v calls `dimnames<-`, and names(dimnames(t)) <- v dimnames() too,
    # under the call `<-`)
    if f is sess.builtins.get("dimnames"):
        refuse_own_methods(sess, "dimnames", v)
        return False
    if f is sess.builtins.get("dimnames<-"):
        from .tablefns import odd
        return odd(v)
    known = name in TABLE_BUILTINS and sess.builtins.get(name) is f
    if "names" in v.attrs and "dim" in v.attrs:
        return True
    if "dim" not in v.attrs:
        # (one that has lost its dim: which methods R looks for then isn't recorded, so any is refused)
        from .tablefns import refuse_any_method
        refuse_any_method(sess, v)
        return not known or v.type != "character"
    if len(args) == 1:
        direct = True
    elif GROUP.get(name) == "Ops":
        direct = any(a is v for _, a in args[:2])
    else:
        direct = args[position(name, e) if len(e.args) == len(args) else 0][1] is v
    refuse_own_methods(sess, name, v, direct, [n for n, a in args if a is v], dict(args))
    # (summary.data.frame's character table also reaches rev and is.na, checked on it: rev(summary(df)) is its
    # cells reversed, R 4.5.3)
    if v.type == "character" and name in ("rev", "is.na") and sess.builtins.get(name) is f and \
            len(v.attrs["dim"].data) == 2:
        return False
    if v.type == "logical" and name in ("which", "!"):
        return True
    # (R keeps the class of a table of strings in these; Rill's don't: rill-tests/table/test_5.R
    # tab5-kept-class-refused)
    if v.type == "character" and (
            not known or name in ("tolower", "toupper", "trimws", "substr", "substring")):
        raise NotSupported("%s of a table" % ("%s()" % name if name else "this call"))
    from .tablefns import odd
    return not known or v.type != "character" and odd(v)


def _arg(args, formal, default=MISSING):
    for name, v in args:
        if name == formal:
            return v
    return default


def _string(v, what):
    if isinstance(v, RVector) and v.type == "character" and len(v.data) == 1 and v.data[0] is not None and not v.attrs:
        return v.data[0]
    raise NotSupported("%s other than a string" % what)


def _items(call, args):
    """The factors to cross, as (tag, value, expression or None): table's `...` in order, or the columns of one
    list or data frame argument, under its names."""
    exprs = [argument_expr(e) for _, e in call.args] if len(call.args) == len(args) else None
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
    if level == 2 and isinstance(expr, RVector) and fmt.deparse_constant(expr) is None:
        raise NotSupported("table(deparse.level = 2) of a vector passed by do.call()")
    if level == 2 and fmt.warning_call(expr) is None:
        raise NotSupported("table(deparse.level = 2) of a value passed by do.call()")
    return fmt.deparse(expr) if level == 2 else ""


def _levels(v, use_na, drop_nan, exclude):
    """(levels, the level index of each element or None where it isn't counted): factor()'s levels, then NaN
    (unless excluded) and NA (under useNA "always", or "ifany" when there is one) in the order they first appear,
    an NA that doesn't appear last (R 4.5.3)."""
    from .base import coerce_elt
    if factors.is_factor(v):
        if set(v.attrs) - {"names", "levels", "class"}:
            raise NotSupported("table() of a factor with attributes other than names")
        if exclude is not MISSING and exclude is not NULL:
            raise NotSupported("table(exclude =) of a factor")
        levels = list(factors.levels_of(v))
        factors.labels_of(v)    # (R's "malformed factor")
        keys = [None if c is None else c - 1 for c in v.data]
    else:
        if isinstance(v, RVector) and v.attrs and "class" in v.attrs:
            # (a table's counts, table(table(x)): how many of each)
            from .tablefns import vector_of
            v = vector_of(v)
        if not isinstance(v, RVector) or v.type == "complex" or (v.attrs and set(v.attrs) != {"names"}):
            raise NotSupported("table() of this kind of value")
        if drop_nan and v.type != "double" and exclude is not MISSING:
            raise NotSupported("table(exclude = NaN) of a %s vector" % v.type)
        levels, where = [], {}
        # (the default leaves the string "NaN" out as it does the number, R 4.5.3: table(c("NaN", "a")) counts "a")
        text_nan = drop_nan and v.type == "character"
        for s in factors._sorted_unique(v):
            if s != "NaN" or v.type != "double" and not text_nan:
                if s not in where:
                    where[s] = len(levels)
                    levels.append(s)
        keys = []
        for e in v.data:
            if e is None:
                keys.append(None)
            elif v.type == "double" and e != e or text_nan and e == "NaN":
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
    if None in levels:
        # (NA as a level of the factor's own is the one NA counted, R 4.5.3)
        if None in special:
            special.remove(None)
            at[None] = levels.index(None)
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
        if not (isinstance(exclude, RVector) and not exclude.attrs
                and exclude.type in ("logical", "double", "character")
                and all(e is None or e != e for e in exclude.data)):
            raise NotSupported("table(exclude =) other than NULL, NA or NaN")
        drop_nan = exclude.type == "double" and any(e is not None for e in exclude.data)
        use_na = "no" if any(e is None for e in exclude.data) else "ifany"
    level = _arg(args, "deparse.level")
    if level is MISSING:
        level = 1
    elif isinstance(level, RVector) and level.type in ("integer", "double") and len(level.data) == 1 \
            and level.data[0] in (0, 1, 2) and not level.attrs:
        level = int(level.data[0])
    else:
        raise NotSupported("table(deparse.level =) other than 0, 1 or 2")
    dnn = _arg(args, "dnn")
    if dnn is MISSING:
        names = [_name(tag, expr, level) for tag, _, expr in items]
    elif dnn is NULL:
        names = None
    elif isinstance(dnn, RVector) and dnn.type == "character" and len(dnn.data) == len(items) \
            and None not in dnn.data and not dnn.attrs:
        names = list(dnn.data)
    else:
        raise NotSupported("table(dnn =) other than one name per factor")
    if any(has_class(v, "difftime") for _, v, _ in items):
        from .dates import numbers
        items = [(tag, numbers(v) if has_class(v, "difftime") else v, expr) for tag, v, expr in items]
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
    if is_table(x):
        extents = _parts(x)[0]
        if 0 in extents:
            raise NotSupported("prop.table() of an empty table")
    elif x.attrs and "dim" in x.attrs and set(x.attrs) <= {"names", "dim", "dimnames"}:
        extents = list(x.attrs["dim"].data)
        if 0 in extents:
            raise NotSupported("prop.table() of an empty array")
    elif x.attrs and set(x.attrs) != {"names"} or factors.is_factor(x):
        raise NotSupported("prop.table() of a value with attributes other than names")
    else:
        extents = [len(x.data)]
    array = is_table(x) or x.attrs and "dim" in x.attrs
    if array and isinstance(margin, RVector) and margin.type == "character" and not margin.attrs:
        from .margins import margin_of
        margin = RVector("integer", [k + 1 for k in margin_of(x, margin)])
    if margin is MISSING or margin is NULL:
        keep = []
    elif array and isinstance(margin, RVector) and margin.type in ("logical", "integer", "double") \
            and not margin.attrs and len(margin.data) == 1 and (margin.data[0] is None or margin.data[0] != margin.data[0]
                                                               or margin.data[0] > len(extents)):
        # (one margin that is NA, NaN or past the dims: R's error from the apply() inside, R 4.5.3)
        err = RError("'MARGIN' does not match dim(X)", PLAIN)
        err.frames = ("prop.table", "sweep", "aperm", "array", "marginSums", "apply")
        raise err
    elif array and isinstance(margin, RVector) and margin.type in ("integer", "double") and not margin.attrs \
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
        # (each total as sum() gives it, ?proportions: "divided by the appropriate marginal sums"; ?sum: "Where
        # possible extended-precision accumulators are used": doubles rounded once at the end, integers exact;
        # R 4.5.3, rill-tests/table/test_15.R#prop-table-extended-total)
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
        if is_table(x):
            return RVector("double", out, {"class": x.attrs["class"], "dim": x.attrs["dim"],
                                           "dimnames": x.attrs["dimnames"]})
        return RVector("double", out, dict(x.attrs) if x.attrs else None)


# ---------------------------------------------------------------- as.table, is.table

def _labels(n):
    """The names as.table() gives an extent of n without any: A to Z, then A1 to Z1, A2 and so on (R 4.5.3,
    rill-tests/table/test_4.R astable-names-past-26: X26, Y26, Z26, A27 at 700 to 703)."""
    return RVector("character", [chr(65 + i % 26) + (str(i // 26) if i > 25 else "") for i in range(n)]) if n else NULL


def _classes(x):
    """The classes R looks for as.table()'s method under: x's class attribute, or what x is, a matrix's shape first
    (rill-tests/table/test_6.R tab6-method-refused); then default."""
    attrs = getattr(x, "attrs", None) or {}
    if "class" in attrs:
        return attrs["class"].data + ["default"]
    shape = [] if "dim" not in attrs else ["matrix", "array"] if len(attrs["dim"].data) == 2 else ["array"]
    kind = x.type if isinstance(x, RVector) else {RList: "list", RClosure: "function", RBuiltin: "function"}.get(type(x), "NULL")
    return shape + [kind] + (["numeric"] if kind in ("integer", "double") else []) + ["default"]


def as_table(sess, call, args):
    """as.table(x, ...) (R 4.5.3, rill-tests/table/): a table is itself; a numeric vector is a table of one extent
    under its names; an array keeps its dim and dimnames, an extent without names getting _labels'.  Anything else is
    "cannot coerce to a table".  `...` is never evaluated.  Attributes other than these, other classes and complex
    arrays are refused."""
    x = _arg(args, "x")
    from .dispatch import refuse_own_method
    refuse_own_method(sess, "as.table", _classes(x))
    if x is MISSING:
        err = RError('argument "x" is missing, with no default', method_call(call, "as.table.default"))
        err.frames = ("as.table", "as.table.default", "is.table")
        raise err
    attrs = getattr(x, "attrs", None) or {}
    if has_table_class(x):
        return x
    if "dim" in attrs:
        if not isinstance(x, RVector) or set(attrs) - {"dim", "dimnames"} or \
                x.type not in ("logical", "integer", "double", "character"):
            raise NotSupported("as.table() of this kind of array")
        extents = attrs["dim"].data
        given = attrs.get("dimnames")
    else:
        number = isinstance(x, RVector) and x.type in ("integer", "double")
        if not number or factors.is_factor(x) or has_class(x, "Date") or has_class(x, "difftime"):
            raise RError("cannot coerce to a table", call)
        if set(attrs) - {"names"}:
            raise NotSupported("as.table() of a vector with attributes other than names")
        extents = [len(x.data)]
        given = RList([attrs["names"]]) if "names" in attrs and x.data else None
    parts = given.data if given is not None else [NULL] * len(extents)
    with mem.reserve(sum(d for d, p in zip(extents, parts) if p is NULL), "character"):
        dimnames = RList([_labels(d) if p is NULL else p for d, p in zip(extents, parts)],
                         given.attrs if given is not None else None)
    return RVector(x.type, x.data, {"dim": RVector("integer", list(extents)), "dimnames": dimnames,
                                    "class": RVector("character", ["table"])})


def is_table_(sess, call, args):
    """is.table(x): whether x has the class "table"."""
    return RVector("logical", [has_table_class(_arg(args, "x"))])


ENTRIES = {"table": table, "prop.table": prop_table, "as.table": as_table, "is.table": is_table_}


# ---------------------------------------------------------------- printing

def has_table_class(v):
    c = v.attrs.get("class") if getattr(v, "attrs", None) else None
    return c is not None and "table" in c.data


def is_table(v):
    return isinstance(v, RVector) and has_table_class(v)


def _parts(v):
    """A table's (extents, the levels of each factor, the factors' names or None)."""
    if not {"dim", "class"} <= set(v.attrs) <= {"dim", "dimnames", "class", "call"} or \
            "table" not in v.attrs["class"].data:
        raise NotSupported("printing a table with attributes other than dim and dimnames")
    d = v.attrs["dim"]
    dn = v.attrs.get("dimnames") or RList([NULL] * len(d.data))
    if not isinstance(dn, RList) or len(dn.data) != len(d.data) or (dn.attrs and set(dn.attrs) != {"names"}):
        raise NotSupported("printing a table whose dimnames aren't a list of the levels")
    levels = []
    for e, x in zip(dn.data, d.data):
        if e is NULL and x == 0:
            e = RVector("character", [])
        if e is NULL and len(d.data) > 1:
            form = ("[%d,]", "[,%d]", "%d")[min(len(levels), 2)]
            width = len(form % x) if not levels else 0
            e = RVector("character", [(form % (k + 1)).rjust(width) for k in range(x)])
        if not (isinstance(e, RVector) and e.type == "character" and len(e.data) == x and not e.attrs):
            raise NotSupported("printing a table whose dimnames aren't a list of the levels")
        levels.append(e.data)
    names = dn.attrs.get("names") if dn.attrs else None
    if names is not None and None in names.data:
        raise NotSupported("printing a table with an NA factor name")
    return list(d.data), levels, names.data if names is not None else None


def _cells(v, opts, na):
    """(the counts formatted together, as print() formats a vector, an NA or NaN one as the text na; their common
    width, which "NA" and "NaN" count toward, R 4.5.3).  Strings are unquoted, with no common width."""
    if v.type == "character":
        return [na if e is None else fmt.escape_string(e, None) for e in v.data], 0
    cells = fmt.format_elements(RVector(v.type, v.data), False, opts)
    w = max(fmt.width(s) for s in cells)
    return [na if e is None or e != e else s for e, s in zip(v.data, cells)], w


def _na_text(v, na):
    """print(na.print =) as printed: "" by default; only a string is taken, unless the table has no NA to print."""
    if na is None or not any(e is None or e != e for e in v.data):
        return ""
    if not (isinstance(na, RVector) and na.type == "character" and len(na.data) == 1 and na.data[0] is not None):
        raise NotSupported("print(na.print =) other than a string")
    return fmt.escape_string(na.data[0], None)


def _blocks(widths, rw, gap, width):
    """The columns of each block, (start, end): a single column always prints, even when its gap alone exceeds the
    width; otherwise whole columns wrap into consecutive blocks narrower than the line, repeating the row labels."""
    start = 0
    while True:
        end, used = start, rw
        while end < len(widths):
            need = widths[end] + gap
            if end > start and used + need >= width:
                break
            used += need
            end += 1
        yield start, end
        if end == len(widths):
            return
        start = end


def _shown(s):
    return "<NA>" if s is None else fmt.escape_string(s, "")


def _print_named(sess, v, opts, gap):
    if gap != 1 or len(v.data) > sess.options["max.print"] or not v.data:
        raise NotSupported("printing this kind of table")
    from .base import _print_need
    strings, extra = _print_need(RVector(v.type, v.data, {"names": v.attrs["names"]}))
    with mem.reserve(0, "character", (strings + 1, "character"), extra_bytes=extra):
        cells, width = _cells(v, opts, "")
        fmt._print_named([c.rjust(width) for c in cells], v.attrs["names"].data, sess.write_out, opts)


def zeros_as(v, a):
    """print(v, zero.print = a): what prints the table v, its counts of zero as the string a (?print.table)."""
    from .tablefns import is_table
    if not is_table(v) or v.type != "integer" or not (isinstance(a, RVector) and a.type == "character" and len(a.data) == 1
                                                      and a.data[0] is not None and a.data[0].isascii()):
        raise NotSupported("print(zero.print =) of this kind of value")
    if "dim" not in v.attrs or not v.data:
        raise NotSupported("print(zero.print =) of this kind of table")

    def shown(sess, opts):
        with mem.reserve(len(v.data), "character"):
            cells, width = _cells(v, opts, "")
            if len(a.data[0]) > width:
                raise NotSupported("print(zero.print =) with a string wider than the counts")
            # (R 4.5.3 formats the counts together, then gives each column its own width, which a zero's string or an NA
            # doesn't fill: rill-tests/table/test_14.R zero-print-refused)
            nr = v.attrs["dim"].data[0] if len(v.attrs["dim"].data) > 1 else 1
            if width > len(a.data[0]) and any(all(e is None or e == 0 for e in v.data[j:j + nr])
                                              for j in range(0, len(v.data), nr)):
                raise NotSupported("print(zero.print =) of a table with a column of zeros and NAs")
            print_table(sess, v, opts, sess.options["max.print"],
                        cells=([(a.data[0] if e == 0 else c).rjust(width) for e, c in zip(v.data, cells)], width))
    return shown


def print_table(sess, v, opts, max_print=None, gap=1, right=None, na=None, cells=None):
    """print() of a table (R 4.5.3, rill-tests/table/): "< table of extent 0 >" for one with no cells; one factor as
    a named vector of its counts under the factor's name (an empty line for ""); two as a matrix of the counts
    formatted together, the row factor's name over its levels, which are indented by two, and the column factor's
    name over the column heads (without factor names, the levels alone); three or more slice by slice, each under
    ", , third factor = level", the counts of all the slices formatted together.  An NA or NaN count prints blank, or
    as na (na.print), which widens the columns that have one (rill-tests/table/test_5.R tab5-na-print).
    Strings are justified left, each column to its own width.  The heads and counts are justified right, or left
    with print(right = FALSE) and for TRUE and FALSE unless right = TRUE.  cells: _cells' value, already made."""
    if "names" in v.attrs and "dim" not in v.attrs and v.attrs.keys() <= {"names", "class", "call"}:
        # (a table that has lost its dim: its counts under their names, with no line for the factor's name, R 4.5.3)
        if right is not None or na is not None:
            raise NotSupported("printing this kind of table with these arguments")
        _print_named(sess, v, opts, gap)
        return
    if v.attrs.keys() == {"dim", "class"} and len(v.attrs["dim"].data) == 1:
        from .base import print_value
        if v.type == "character" or any(e is None or e != e for e in v.data) or not v.data or gap != 1 or \
                right is not None or na is not None or cells is not None:
            raise NotSupported("printing this kind of table")
        print_value(sess, RVector(v.type, v.data, {"dim": v.attrs["dim"]}), opts.digits)
        return
    text = v.type == "character"
    left = right is False or text or v.type == "logical" and right is None
    extents, levels, names = _parts(v)
    if not text and v.type not in ("logical", "integer", "double"):
        raise NotSupported("printing a table of %s values" % v.type)
    write = sess.write_out
    if 0 in extents:
        write("< table of extent %s >\n" % " x ".join(str(x) for x in extents))
        return
    if (len(extents) > 2 or text) and max_print is not None and len(v.data) > max_print:
        raise NotSupported("printing this table beyond max.print")
    if any(c < " " or "\x7f" <= c <= "\x9f" for x in (names or (), *levels[2:]) for s in x for c in s or ""):
        # (R writes a heading's line breaks and tabs as they are)
        raise NotSupported("printing a table whose headings have control characters")
    from .base import _print_need
    # (a head such as [,1], of a column with no name, is justified left whatever the counts are)
    given = v.attrs.get("dimnames")
    unnamed = len(extents) > 1 and (given is None or given.data[1] is NULL)
    view = RVector(v.type, v.data, {k: v.attrs[k] for k in ("dim", "dimnames") if k in v.attrs} if len(extents) > 1
                   else {"names": RVector("character", levels[0])})
    slices = 1
    na = _na_text(v, na)
    if len(extents) == 2:
        from .mat import print_need
        strings, extra = print_need(view, row_padding=False)
    elif len(extents) > 2:
        from .arrays import print_need
        strings, extra = print_need(view)
        for d in extents[2:]:
            slices *= d
        if names is not None:
            extra += 2 * slices * sum(len(s) + 3 for s in names[2:])
    else:
        strings, extra = _print_need(view)
    # Reserve escaped factor names while computing the layout. Repeated heading/padding output is admitted
    # separately below, using the actual number of blocks, before any output is written.
    head = sum(10 * len(s) + 1 for s in names[:2]) if names is not None else 0
    # (the gap's padding is written only for the cells and labels max lets through: count those, not every cell)
    if len(extents) > 1:
        nr, nc = extents[:2]
        if max_print is not None and max_print < nr * nc:
            nc = min(nc, max_print)
            nr = max(1, max_print // extents[1])
        shown = slices * (nr * nc + nr + nc)
    else:
        shown = 2 * (len(v.data) if max_print is None or len(v.data) <= max_print + 1 else max_print)
    with mem.reserve(0, "character", (strings + 2, "character"),
                     extra_bytes=extra + 2 * head + 2 * max(0, gap - 1) * shown + 2 * len(na) * len(v.data)):
        cells, cw = _cells(v, opts, na) if cells is None else cells
        if len(extents) == 1:
            if names is not None:
                write(names[0] + "\n")
            limit = len(cells) if max_print is None or len(cells) <= max_print + 1 else max_print
            if limit:
                fmt._print_named(cells[:limit], levels[0][:limit], write, opts, gap=gap,
                                 value_width=max(0 if all(e is None or e != e for e in v.data) else cw,
                                                 max(fmt.width(s) for s in cells)))
            else:
                write("\n")
            if limit < len(cells):
                write(" [ reached 'max' / getOption(\"max.print\") -- omitted %d entries ]\n" % (len(cells) - limit))
            return
        nr, nc = extents[:2]
        shown_nr, shown_nc = nr, nc
        if max_print is not None and max_print < nr * nc:
            shown_nc = min(nc, max_print)
            shown_nr = max(1, max_print // nc)
        rlab, heads = [_shown(s) for s in levels[0]], [_shown(s) for s in levels[1]]
        lw = rw = max(fmt.width(s) for s in rlab)
        if names is not None:
            # (as wide as the row factor's name escaped, though it prints as it is, padded by its bytes: R 4.5.3,
            # table("a\\b" = 1, c = 1), table("\u00e9" = 1, c = 1))
            rw = max(fmt.width(fmt.escape_string(names[0], "")), lw + 2)
            rows_name = names[0] + " " * max(0, rw - len(names[0].encode()))
        # (justified left, a count keeps the padding of the table's common width: " 0" under "10", R 4.5.3)
        if left and not text:
            cells = [c if e is None or e != e else c.rjust(cw) for c, e in zip(cells, v.data)]
        size = nr * nc
        rows = nr if shown_nc == 0 else shown_nr

        def widths(at):
            # (a column of NA and NaN alone is as wide as its head or their text; the others take the common width
            # too, R 4.5.3; a column of strings takes its own)
            out = []
            for j in range(shown_nc):
                col = range(at + j * nr, at + (j + 1) * nr)
                w = max(fmt.width(cells[i]) for i in col)
                if not text and not all(v.data[i] is None or v.data[i] != v.data[i] for i in col):
                    w = max(w, cw)
                out.append(max(w, fmt.width(heads[j])))
            return out
        # rw is the actual padding width, not the escaped-length upper bound of the row factor's name.
        # The base reservation already holds cell/level layout; this covers every repeated factor heading
        # and row prefix, with output buffered twice. No per-block list is allocated by the sizing pass.
        blocks = sum(1 for k in range(slices) for _ in _blocks(widths(k * size), rw, gap, opts.width))
        with mem.reserve(0, "character", extra_bytes=2 * blocks * ((rows + 2) * rw + head)):
            for k in range(slices):
                if len(extents) > 2:
                    heading, rest = [], k
                    for q in range(2, len(extents)):
                        rest, i = divmod(rest, extents[q])
                        label = "NA" if levels[q][i] is None else levels[q][i]
                        heading.append(label if names is None else names[q] + " = " + label)
                    write(", , " + ", ".join(heading) + "\n\n")
                w = widths(k * size)
                for start, end in _blocks(w, rw, gap, opts.width):
                    if names is not None:
                        write(" " * rw + names[1] + "\n")
                    write((" " * rw if names is None else rows_name)
                          + "".join(" " * gap + fmt._pad(heads[j], w[j], left or unnamed) for j in range(start, end)) + "\n")
                    for i in range(rows):
                        write(fmt._pad(fmt._pad(rlab[i], lw, True), rw, False)
                              + "".join(" " * gap + fmt._pad(cells[k * size + j * nr + i], w[j], left)
                                        for j in range(start, end)) + "\n")
                if len(extents) > 2:
                    write("\n")
            omitted = []
            for count, label in ((nr - shown_nr, "row"), (nc - shown_nc, "column")):
                if count:
                    omitted.append("%d %s%s" % (count, label, "s" if count != 1 else ""))
            if omitted:
                write(" [ reached 'max' / getOption(\"max.print\") -- omitted %s ]\n" % " and ".join(omitted))


# print()'s quote, right and width, checked here so that Rill's start doesn't carry them: base.print_ asks only when
# one of them is given.


def frame_print_args(call, args):
    """print(<a data frame>)'s arguments that count.  print.data.frame has digits, quote, right, row.names and max after
    its `...`, so only their full names reach them: print(d, dig = 3), print(d, 3) and print(d, qu = TRUE) print as
    print(d) does (R 4.5.3).  What `...` passes on is still checked, print(d, dig = 0) is "invalid printing digits 0":
    a value that isn't valid digits is refused, and so are two such arguments that print.default reads by position."""
    kept, named, unnamed = [], [], 0
    for (name, v), (tag, _) in zip(args, call.args):
        if name not in ("digits", "quote") or tag == name:
            kept.append((name, v))
            continue
        if tag:
            named.append(tag)
        else:
            unnamed += 1
        if name == "digits" or not tag:
            d, warning = _digits_integer(v)
            if v is not NULL and (warning or d is None or not 1 <= d <= 22):
                raise NotSupported("print() of a data frame with this argument")
    if unnamed > 1 or unnamed and any("digits".startswith(t) for t in named):
        # (print.default takes the second by position: R's error is "invalid 'na.print' specification")
        raise NotSupported("print() of a data frame with these arguments")
    return kept


def _list_class(v, name):
    return isinstance(v, RList) and v.attrs and "class" in v.attrs and name in v.attrs["class"].data


def _unjustified(v):
    """Whether print(v, right = TRUE) is print(v): a value without strings to justify (R 4.5.3)."""
    if v is NULL or isinstance(v, (RClosure, RBuiltin, REnv, Lang, Sym)):
        return True
    if isinstance(v, RList):
        return any(_list_class(v, c) for c in ("lm", "summary.lm", "warnings"))
    if not isinstance(v, RVector) or factors.is_factor(v):
        return False
    if _is_table_class(v):
        # (counts and proportions are justified right already; summary("a") is a table of strings under its names)
        return v.type != "character" or "dim" not in v.attrs
    return v.type != "character" and (set(v.attrs or ()) <= {"names", "dim", "dimnames", "origin"}
                                      or any(has_class(v, c) for c in ("AsIs", "difftime")))


def check_factor_width(a):
    # (print.factor's own: the levels line's, any number, print(f, width = 1); R's errors for others come
    # after the labels)
    if not (isinstance(a, RVector) and a.type in ("double", "integer", "logical") and len(a.data) == 1
            and not a.attrs and a.data[0] is not None and a.data[0] == a.data[0]):
        raise NotSupported("print() of a factor with this width")


def check_print_args(v, quote, right, date, table):
    """Refuse the values Rill doesn't print with this quote or right yet (None where it isn't given)."""
    if isinstance(v, RVector) and v.attrs and "class" in v.attrs and list(v.attrs["class"].data) == ["noquote"]:
        return
    factor = factors.is_factor(v)
    summary_lm = _list_class(v, "summary.lm")
    if quote and (table and v.data or factor and (v.data or factors.levels_of(v)) or summary_lm):
        # (R quotes a factor's labels and levels, and a table's and a summary's numbers)
        raise NotSupported("print(quote = TRUE) of this kind of value")
    if quote is False and not date and not table and not frames.is_df(v) and (not isinstance(v, RVector) or v.type == "character" or v.attrs) and not (
            # (a non-character matrix whose element names are empty prints the same either way: R 4.5.3,
            # <0 x 0 matrix>, then attr(,"names") and character(0))
            isinstance(v, RVector) and v.type != "character" and v.attrs and "dim" in v.attrs
            and set(v.attrs) <= {"dim", "dimnames", "names"}
            and isinstance(v.attrs.get("names"), RVector) and not v.attrs["names"].data):
        raise NotSupported("print(quote = FALSE) of this kind of value")
    if right and not frames.is_df(v) and not _unjustified(v) and not (
            factors.is_factor(v) and "dim" not in v.attrs) and not (
            # (strings with a class, more than two extents or other attributes aren't fitted; a list's are justified
            # element by element)
            isinstance(v, (RVector, RList)) and (set(v.attrs or ()) <= {"names"} or isinstance(v, RVector)
            and ("dim" in v.attrs and len(v.attrs["dim"].data) <= 2 and set(v.attrs) <= {"dim", "dimnames"}
                 or has_class(v, "AsIs") and len(v.attrs["class"].data) == 1 and set(v.attrs) <= {"names", "class"}))):
        raise NotSupported("print(right = TRUE) of this kind of value")
    if right is False and summary_lm:
        raise NotSupported("print(right = FALSE) of this kind of value")
