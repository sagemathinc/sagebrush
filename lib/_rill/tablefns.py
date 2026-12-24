"""What R's functions make of a table, and of an array of three dimensions and more: its parts and its cells replaced
(x[i], x[i, j], x[i, j, k] <- v), its order, comparisons, sums over a margin.  All checked on R 4.5.3 as a black box
(rill-tests/table/).

A table reaches the builtin itself where that knows tables (base.TABLE_BUILTINS); any other call comes here
(tables.check_builtin).  Most of R's functions see the array its counts are, so theirs is the builtin's answer for that
array; those that keep a table make the answer one again.  What isn't checked is refused."""

from . import mem
from .access import _dim_bound, _dim_positions, _FRAME_BYTES, _has_negative
from .eval import NotSupported, RError, method_call
from .group import is_by, one_extent, one_extent_call, without_dim
from .values import MISSING, NULL, Lang, RBuiltin, RClosure, REnv, RList, RVector, Sym, chr_, int_

TABLE = chr_(["table"])
_SHAPE = ("names", "dim", "dimnames")


def is_table(v):
    """Whether v is a table: table()'s, xtabs()'s and addmargins()'s value, or one that has lost its dim (t["new"] <- 1L)
    and has only names; never a summary's, whose class ends the same way."""
    c = v.attrs.get("class") if type(v) is RVector and v.attrs else None
    return c is not None and "table" in c.data and c.data[0] != "summaryDefault"


def is_array(v):
    return isinstance(v, RVector) and bool(v.attrs) and "dim" in v.attrs


def bare(v):
    """v, a table, as the array or the named vector it is without its class; any other value as it is."""
    if not is_table(v):
        return v
    if set(v.attrs) - {"names", "dim", "dimnames", "class", "call"}:
        raise NotSupported("a table with other attributes")
    return RVector(v.type, v.data, {k: a for k, a in v.attrs.items() if k in _SHAPE} or None)


def standard(v):
    """A table with its counts, dim, dimnames and the class "table" alone."""
    return RVector(v.type, v.data, {**(bare(v).attrs or {}), "class": TABLE})


def marked(out, attrs, cls=TABLE):
    """out with the class and the call attrs has, after its own attributes."""
    more = {"class": cls if attrs is None else attrs["class"]}
    if attrs is not None and "call" in attrs:
        more["call"] = attrs["call"]
    return RVector(out.type, out.data, {**(out.attrs or {}), **more})


# (what is checked on an array with names beside its dimnames, rill-tests/table/test_14.R own-names)
_WITH_NAMES = frozenset((
    "[", "[[", "names", "names<-", "dim", "length", "nrow", "ncol", "class", "typeof", "attributes", "inherits", "is.table",
    "sum", "max", "min", "mean", "as.vector", "as.numeric", "is.numeric", "invisible", "identity", "sort", "rev", "unname"))


def _known(sess, f):
    return {name for name, g in sess.builtins.items() if g is f}


def dim_of(v):
    return v.attrs["dim"].data if is_array(v) else None


def titles_of(v):
    """The names of v's dimnames, or None."""
    dn = v.attrs.get("dimnames") if v.attrs else None
    return dn.attrs["names"].data if dn is not None and dn.attrs and "names" in dn.attrs else None


# ---------------------------------------------------------------- one call

def refuse_any_method(sess, v):
    """Refuse a call here with table v where the program defines a method for one of its classes: which of them R's
    own function would run isn't known for these (tables.CONSULTED has those of the others)."""
    from .dispatch import refuse_own_method
    from .s3 import DISPATCHES, GROUP
    generics = None if sess.scopes or sess.attached else set()
    if generics is not None:
        frame = sess.frame
        while frame is not None:
            generics.update(n.rpartition(".")[0] for n in frame.bindings if "." in n)
            frame = frame.parent
        generics.update(n.rpartition(".")[0] for n in sess.globals if "." in n)
    for g in DISPATCHES | set(GROUP.values()) if generics is None else generics:
        if g in DISPATCHES or g in GROUP.values() or g in sess.builtins:
            refuse_own_method(sess, g, [*v.attrs["class"].data, "default"])


# (what R gives for a table without a dim as for the named vector it is, and what Rill's own functions don't give as R
# does, checked on reversed summaries of text and with missing values: "r8-rev-uses")
REVERSED_BARE = frozenset(("mode", "nchar", "quantile", "scale", "storage.mode", "strsplit", "as.vector", "attr",
                           "duplicated", "table", "unique", "$", "gsub", "sub", "grepl", "regexpr", "regmatches",
                           "lengths", "as.name"))
REVERSED_BARE_TEXT = frozenset(("+", "-", "*", "/", "^", "%%", "%/%", "median", "crossprod"))
# (what gives a table without a dim its class back, and what sees the named vector it is, whatever its values:
# "r9-rev-kept", "r9-rev-bare")
_DIMLESS_KEPT = frozenset(("diff", "pmin", "pmax", "quantile", "setNames", "unname", "names<-", "zapsmall", "na.omit",
                           "t", "tail", "median"))
_DIMLESS_BARE = frozenset(("all.equal", "complete.cases", "cor", "duplicated", "findInterval", "mode", "storage.mode",
                           "nchar", "scale", "table", "unique"))
_REVERSED_NOT = frozenset(("median", "crossprod", "tcrossprod"))
_REVERSED_NOT_TEXT = frozenset(("tolower", "toupper", "trimws", "substr", "substring", "casefold", "gsub",
                                "sub"))


def refuse_reversed(name, v):
    """Refuses a function known to differ from R's on a table of text or with missing values that has no dim."""
    if name in (_REVERSED_NOT_TEXT if v.type == "character" else _REVERSED_NOT) or name == "median" and len(v.data) % 2:
        raise NotSupported("%s() of a table without its dim" % name)


def call_of(sess, f, e, args, table):
    """The function and arguments eval._apply() calls for f and args, one of which is a table (table) or an array of
    three dimensions or more."""
    known = _known(sess, f)
    if table:
        for _, v in args:
            if is_table(v):
                refuse_any_method(sess, v)
        # (attr(x, "class") is the table's own)
        first = next((v for _, v in args if is_table(v) and "dim" not in v.attrs), None)
        if first is not None:
            holes = any(e is None or e != e for e in first.data)
            if known & _DIMLESS_KEPT and args[0][1] is first and not (
                    "median" in known and (holes or first.type == "character")):
                return (lambda sess, call, args: _dimless(sess, f, call, args, known)), args
            if known & _DIMLESS_BARE or known & {"pmin", "pmax"} and not args[0][1].attrs and not holes or \
                    "attr<-" in known and args[-1][1] is NULL and getattr(args[1][1], "data", None) == ["class"]:
                return f, [(k, bare(v)) for k, v in args]
        if first is not None and (
                known & REVERSED_BARE or first.type == "character" and known & REVERSED_BARE_TEXT) and (
                first.type == "character" or None in first.data or any(x != x for x in first.data)) and not (
                "attr" in known and getattr(args[-1][1], "data", None) == ["class"]):
            return f, [(k, bare(v)) for k, v in args]
    if not known & _WITH_NAMES and any(is_array(v) and "names" in v.attrs and len(dim_of(v)) != 1 for _, v in args):
        # (names(x) <- v of two dimensions or more: names beside the dimnames, which some of R's functions keep)
        raise NotSupported("this call of an array with names of its own")
    from .frames import is_df
    if known & {"$<-", "[[<-", "assign"} and isinstance(args[0][1], (RList, REnv)) and not is_df(args[0][1]) or "assign" in known:
        # (a table stored in a list or an environment)
        return f, args
    handler = None
    for name in known:
        handler = _HANDLERS.get(name) or handler
    if handler is None and known & _BARE:
        handler = _plain
    if handler is None or not table and known & _MATH:
        from .base import TABLE_BUILTINS
        if not table and known & _ELEMENTWISE:
            handler = _plain
        elif table and known & TABLE_BUILTINS:
            if any(odd(v) for _, v in args):
                return odd_call(sess, f, e, args)
            return f, args
    if handler is None:
        name = e.fn.name if isinstance(e.fn, Sym) else None
        raise NotSupported("%s of %s" % ("%s()" % name if name else "this call", "a table" if table else "an array"))
    return (lambda sess, call, args: _guarded(handler, sess, f, call, args, known)), args


def _dimless(sess, f, call, args, known):
    """What _DIMLESS_KEPT's functions give for a table without a dim: the named vector's result, a table again.  tail()
    gives all of it, whatever its n ("r9-rev-tail"), median() a table where one element is the median."""
    x = args[0][1]
    if "tail" in known:
        return x
    if "quantile" in known and any(name == "names" for name, _ in args):
        raise NotSupported("quantile(names =) of a table")
    out = _on(sess, f, call, [(k, bare(v)) for k, v in args])
    if "median" in known and len(x.data) % 2 == 0:
        return out
    attrs = dict(out.attrs or {})
    action = {k: attrs.pop(k) for k in ("na.action",) if k in attrs}
    lead = {"class": TABLE} if known & {"pmin", "pmax"} else {}
    return RVector(out.type, out.data, {**lead, **attrs, "class": TABLE, **action})


_running = []


def _guarded(handler, sess, f, call, args, known):
    """The handler's call; refused when the handler has handed the same arrays on to the same builtin, which would come
    back here without end."""
    key = (f, [id(v) for _, v in args if is_array(v)])
    if key in _running:
        raise NotSupported("%s of an array" % ("%s()" % call.fn.name if isinstance(call.fn, Sym) else "this call"))
    _running.append(key)
    try:
        return handler(sess, f, call, args, known)
    finally:
        _running.pop()


def _on(sess, f, call, args):
    """f(args), its own way: the arrays among them go through the array checks."""
    return sess._apply(f, call, args)


def vector_of(v):
    """v, a table, as the named vector (one dimension) or the vector its counts are."""
    b = bare(v)
    if one_extent(b):
        return _named(b)
    return RVector(b.type, b.data) if is_array(b) else b


def _untitled(v):
    """A matrix without the names of its dimnames, which these results don't keep."""
    if titles_of(v) is None:
        return v
    return RVector(v.type, v.data, {**v.attrs, "dimnames": RList(v.attrs["dimnames"].data)})


def _plain(sess, f, call, args, known=frozenset()):
    if known & {"cbind", "rbind"}:
        from .frames import is_df
        if any(is_df(v) for _, v in args):
            # (beside a data frame a table is the data frame of its counts, Var1 and Freq; one row for rbind() when it
            # has one dimension, R 4.5.3: rill-tests/table/test_11.R)
            from .dfops import table_frame
            args = [(name, table_frame(standard(v)) if is_table(v) and v.attrs.get("dim") is not None and (
                "cbind" in known or len(dim_of(v)) > 1) else v) for name, v in args]
    args = [(name, bare(v)) for name, v in args]
    if known & {"NROW", "NCOL"} and is_array(args[0][1]):
        dim = dim_of(args[0][1])
        return int_([dim[0] if "NROW" in known else dim[1] if len(dim) > 1 else 1])
    if known & _TESTS and is_array(args[0][1]):
        return _elementwise(sess, f, call, args)
    if "c" in known:
        args = [(name, RVector(v.type, v.data) if is_array(v) and len(dim_of(v)) == 2 else v) for name, v in args]
    if known & _VECTOR:
        args = [(name, _named(v) if one_extent(v) else RVector(v.type, v.data) if is_array(v) and (
            len(dim_of(v)) > 2 or known & _NAMELESS) else v) for name, v in args]
    elif known & _UNTITLED:
        args = [(name, _named(v) if one_extent(v) and known & {"cbind", "rbind"} else _untitled(v)
                 if is_array(v) and len(dim_of(v)) == 2 else v) for name, v in args]
    if any(is_array(v) and len(dim_of(v)) > 2 for _, v in args):
        if known & _ELEMENTWISE:
            return _elementwise(sess, f, call, args)
        from .base import ARRAY_BUILTINS
        if not any(sess.builtins.get(name) is f for name in ARRAY_BUILTINS):
            raise NotSupported("%s of an array" % ("%s()" % call.fn.name if isinstance(call.fn, Sym) else "this call"))
    return _on(sess, f, call, args)


# R's functions that see a table's array, or its named counts: the builtin's own answer for that
# (those that take a table's counts as a vector, under their names when it has one dimension)
_VECTOR = frozenset((
    "[[", "c", "cumsum", "cumprod", "cummax", "cummin", "rank", "median", "var", "sd", "range", "which", "as.list", "rep",
    "append", "factor", "as.factor", "matrix", "array", "sprintf", "cut", "tabulate", "fivenum", "mad", "strrep",
    "message", "stack", "cat", "isTRUE", "isFALSE", "anyNA", "union", "setdiff", "intersect", "is.element", "toString"))
_NAMELESS = _VECTOR - {"[[", "c", "which", "var", "sd", "range", "matrix", "array", "as.list", "stack"}
# (those that take a matrix without its dimnames' own names)
_UNTITLED = frozenset(("rowSums", "colSums", "rowMeans", "colMeans", "rownames", "colnames", "cbind", "rbind", "solve",
                       "diag", "det", "NROW", "NCOL"))
_BARE = _VECTOR | _UNTITLED | frozenset((
    "==", "!=", "<", ">", "<=", ">=", "&", "|", "is.na", "is.nan", "is.finite", "is.infinite", "xor", "%*%", "crossprod",
    "tcrossprod", "format", "formatC"))
# those an array of three dimensions or more reaches: cell by cell, its shape kept
_ELEMENTWISE = frozenset(("round", "signif", "abs", "sqrt", "exp", "log", "log2", "log10", "log1p", "expm1", "floor",
                          "ceiling", "trunc", "is.na", "is.nan", "is.finite", "is.infinite", "format", "formatC"))


_TESTS = frozenset(("is.nan", "is.finite", "is.infinite"))


def _elementwise(sess, f, call, args):
    x = args[0][1]
    if not is_array(x) or any(getattr(v, "attrs", None) for _, v in args[1:]):
        raise NotSupported("this call of an array")
    out = _on(sess, f, call, [(args[0][0], RVector(x.type, x.data))] + args[1:])
    return RVector(out.type, out.data, {k: a for k, a in x.attrs.items() if k != "names"})


# ---------------------------------------------------------------- a table that isn't table()'s own

# (what works on a table's class, or on it as it is)
_AS_IT_IS = frozenset(("print", "invisible", "class", "inherits", "identity", "list", "length", "typeof", "is.numeric",
                       "is.integer", "is.double", "is.character", "is.factor", "is.null", "is.list", "is.logical",
                       "is.complex", "is.ordered", "is.vector", "as.table", "is.array", "dim", "nrow", "ncol", "names", "dimnames", "is.matrix"))
_ARITHMETIC = frozenset(("+", "-", "*", "/", "^", "%%", "%/%"))
_MATH = frozenset(("sqrt", "exp", "expm1", "log", "log10", "log2", "log1p", "floor", "ceiling", "trunc", "round",
                   "signif", "abs", "sign", "sin", "cos", "tan", "asin", "acos", "atan", "sinh", "cosh", "tanh", "asinh",
                   "acosh", "atanh", "sinpi", "cospi", "tanpi", "gamma", "lgamma", "digamma", "trigamma"))


def odd(v):
    """Whether v is a table without its dim or its dimnames, or of another class too (xtabs()'s, addmargins()'s)."""
    return is_table(v) and (v.attrs.keys() != {"dim", "dimnames", "class"} or len(v.attrs["class"].data) != 1)


def odd_call(sess, f, e, args):
    """The call of a builtin that knows tables, for one that is odd()."""
    known = _known(sess, f)
    if known & _AS_IT_IS:
        return f, args
    if known & _ARITHMETIC:
        return (lambda sess, call, args: _arithmetic(sess, f, call, args)), args
    if known & _MATH:
        return (lambda sess, call, args: _math(sess, f, call, args)), args
    if known & {"prop.table", "proportions"}:
        return (lambda sess, call, args: _shared(sess, f, call, args)), args
    if known & {"as.data.frame", "data.frame"}:
        if any(is_table(v) and "dim" not in v.attrs for _, v in args):
            raise NotSupported("a data frame of a table without its dim")
        return f, [(name, standard(v) if is_table(v) else v) for name, v in args]
    if known & {"unique", "duplicated", "str", "attr", "table", "unlist", "$", "barplot"}:
        raise NotSupported("%s() of this kind of table" % sorted(known)[0])
    return (lambda sess, call, args: _plain(sess, f, call, args)), args


def _arithmetic(sess, f, call, args):
    """An operator's result: its class (and xtabs()'s call), then its shape; after a unary one, its attributes in the
    order they were."""
    out = _plain(sess, f, call, args, frozenset())
    first = next(v for _, v in args if is_table(v))
    if len(args) == 1:
        return RVector(out.type, out.data, dict(first.attrs))
    lead = {k: first.attrs[k] for k in ("class", "call") if k in first.attrs}
    return RVector(out.type, out.data, {**lead, **(out.attrs or {})})


def _math(sess, f, call, args):
    x = args[0][1]
    if not is_table(x) or any(is_table(v) for _, v in args[1:]):
        raise NotSupported("this function of a table")
    out = _on(sess, f, call, [(args[0][0], RVector(x.type, x.data))] + args[1:])
    return RVector(out.type, out.data, dict(x.attrs))


def _shared(sess, f, call, args, known=()):
    """prop.table() and proportions() of a table with other parts, or of an array: prop_table's own."""
    if any(is_table(v) for name, v in args if name == "margin"):
        raise NotSupported("prop.table() by a table")
    return f(sess, call, args)


def _which(sess, f, call, args, known=()):
    """which(x): by the positions in the array with arr.ind = TRUE."""
    flags = [v for name, v in args[1:] if name == "arr.ind"]
    if flags and flags[0].data == [True] and is_array(args[0][1]) and len(dim_of(args[0][1])) > 1:
        return f(sess, call, [(args[0][0], bare(args[0][1]))] + args[1:])
    return _plain(sess, f, call, args, known)


# (what scale()'s value gives without the centers and scales it was made with)
_UNSCALED = frozenset(("as.vector", "as.numeric", "as.double", "as.integer", "as.character", "cor", "cov", "cbind", "rbind",
                       "as.data.frame", "data.frame", "%*%", "crossprod", "tcrossprod", "apply", "mean", "sd", "var", "median",
                       "quantile", "sum", "min", "max", "range", "c", "order", "head", "tail", "is.na", "summary", "matrix",
                       "paste", "cat", "==", "!=", "<", ">", "<=", ">="))
_SCALES = ("scaled:center", "scaled:scale")


def unscaled(v):
    """v without scale()'s attributes."""
    if type(v) is not RVector or not v.attrs or not any(k in v.attrs for k in _SCALES):
        return v
    return RVector(v.type, v.data, {k: a for k, a in v.attrs.items() if k not in _SCALES} or None)


def scaled_call(sess, f, args):
    """The call of a builtin with scale()'s value, a matrix with its centers and scales as attributes: most of R's
    functions drop them, arithmetic and t() keep them."""
    known = _known(sess, f)
    subs = list(args[1:]) if "[" in known else []
    first = next((k for k, (name, _) in enumerate(subs) if name == "drop"), None)
    if first is not None:
        # (a second drop = is a subscript: drop-forwarded-scaled)
        del subs[first]
    if "[" in known and len(subs) <= 1 and all(v is MISSING for _, v in subs):
        # (x[], x[, drop = FALSE], x[drop = FALSE, drop = ]: x itself)
        return (lambda sess, call, args: args[0][1]), args
    if known & {"[", "[["} or known & _UNSCALED:
        return f, [(name, unscaled(v)) for name, v in args]
    if known & (_ARITHMETIC | {"t", "[<-", "colnames<-", "rownames<-", "dimnames<-"}):
        def run(sess, call, args):
            out = sess._apply(f, call, [(name, unscaled(v)) for name, v in args])
            if not is_array(out) or set(out.attrs) - {"dim", "dimnames"}:
                raise NotSupported("this call of scale()'s value")
            taken = args if known & _ARITHMETIC else args[:1]
            own = next((v for _, v in taken if any(k in (getattr(v, "attrs", None) or {}) for k in _SCALES)), None)
            if own is None:
                # (put into another value: x[] <- scale(y))
                return out
            marks = {k: own.attrs[k] for k in _SCALES if k in own.attrs}
            if known & _ARITHMETIC:
                # (the other operand's are kept too, before these where only it has them)
                marks = {**{k: v.attrs[k] for _, v in taken if v is not own for k in _SCALES
                            if k in (getattr(v, "attrs", None) or {})}, **marks}
            return RVector(out.type, out.data, {**marks, **out.attrs} if known & _ARITHMETIC and len(args) == 2 else
                           {**out.attrs, **marks})
        return run, args
    return f, args


def flat_call(sess, f, e, args):
    """The call of a builtin with ftable()'s value: the few checked on one."""
    known = _known(sess, f)
    if known & {"print", "invisible", "class", "inherits", "dim", "nrow", "ncol", "length", "typeof", "identity", "list",
                "attributes", "attr"}:
        return f, args
    if known & {"sum", "max", "min", "["} and "row.vars" in (args[0][1].attrs or {}):
        return f, [(name, RVector(v.type, v.data, {"dim": v.attrs["dim"]} if known & {"["} else None)
                    if isinstance(v, RVector) and v.attrs and "row.vars" in v.attrs else v) for name, v in args]
    name = e.fn.name if isinstance(e.fn, Sym) else None
    raise NotSupported("%s of a flat table" % ("%s()" % name if name else "this call"))


# ---------------------------------------------------------------- [

def _flag(v):
    if isinstance(v, RVector) and v.type == "logical" and len(v.data) == 1 and v.data[0] is not None:
        return v.data[0]
    raise NotSupported("`[`(drop =) other than one TRUE or FALSE")


def _subscripts(args):
    """The subscripts after x, and drop."""
    drop, subs = None, []
    for name, v in args:
        if name == "drop" and drop is None:
            drop = _flag(v)
        else:
            subs.append(bare(v))
    return subs, True if drop is None else drop


def _index(sess, f, call, args, known=()):
    """x[...] of a table or an array: a table of two dimensions or more, or of one with two elements or more, stays
    one, of the class "table" alone (R 4.5.3)."""
    x = args[0][1]
    table = is_table(x)
    b = bare(x)
    if table and sum(name == "drop" for name, _ in args[1:]) > 1:
        # (a table's drop = is given once, whatever the subscripts: drop-table)
        raise RError('formal argument "drop" matched by multiple actual arguments')
    if not is_array(x) and not table:
        return _on(sess, f, call, [(name, _flat(bare(v))) for name, v in args])
    if table and not is_array(x):
        # (no longer an array: its names, and still a table, even of one element)
        if x.attrs["class"].data != ["table"] or "names" not in x.attrs:
            raise NotSupported("`[` of this kind of table")
        return marked(_on(sess, f, call, [(None, b)] + [(name, bare(v)) for name, v in args[1:]]), None)
    subs, drop = _subscripts(args[1:])
    dim = dim_of(b)
    if len(subs) <= 1:
        i = subs[0] if subs else MISSING
        if i is MISSING:
            return standard(x) if table else x
        if len(dim) > 1:
            return elements(sess, b, i, call)
        if not one_extent(b):
            out = _on(sess, f, call, [(None, RVector(b.type, b.data)), (None, _loose(i))])
            return _unlabelled(out, drop) if table else out
        out = _on(sess, f, call, [(None, b), (None, i)] + ([] if drop else [("drop", RVector("logical", [False]))]))
        if not table:
            return out
        if not out.data:
            if not drop:
                raise NotSupported("`[`(drop = FALSE) of a table that picks nothing")
            return RVector(out.type, [], {"names": chr_([])})
        return marked(out, None) if is_array(out) else out
    if len(subs) != len(dim):
        raise RError("incorrect number of dimensions", call)
    try:
        out = array_part(b, subs, drop, call)
    except RError as err:
        if table and err.call is call:
            # (R 4.5.3 names the default method's call)
            err.call, err.frames = method_call(call, "[.default"), ["[", "[.table", "NextMethod"]
        raise
    return marked(out, None) if table and is_array(out) else out


def _unlabelled(out, drop=True):
    """What is picked from a table of one dimension without dimnames: a table of two elements or more, else a vector."""
    if not drop or not out.data:
        raise NotSupported("`[` of a table without dimnames, of this kind")
    return RVector(out.type, out.data, {"dim": int_([len(out.data)]), "class": TABLE} if len(out.data) > 1 else None)


def _flat(i):
    """A subscript of anything but an array, as its elements: only a matrix's shape could count there."""
    return _loose(i) if is_array(i) and len(dim_of(i)) != 2 else i


def _loose(i):
    """A subscript as its elements, without a shape."""
    if is_array(i) or isinstance(i, RVector) and i.attrs and set(i.attrs) <= {"names", "dim", "dimnames"}:
        return RVector(i.type, i.data)
    return i


def elements(sess, x, i, call):
    """x[i] of an array of two dimensions or more: its elements in their order, without names; by a matrix with a column
    per dimension, those at its rows' coordinates."""
    from .access import index
    dim = dim_of(x)
    names = x.attrs.get("names")
    if is_array(i) and len(dim_of(i)) == 2 and dim_of(i)[1] == len(dim) and i.type != "logical":
        if names is not None:
            raise NotSupported("indexing an array with names of its own by a matrix")
        return by_coordinates(sess, x, i, call)
    return index(sess, call, [(None, RVector(x.type, x.data, {"names": names} if names is not None else None)), (None, _loose(i))])


def by_coordinates(sess, x, i, call):
    """The elements of array x at the cells the rows of matrix i name, by number or by dimnames."""
    if i.type in ("integer", "double"):
        # (NA, 0 and negative numbers have rules of their own: access.py)
        from .access import _cells, index
        with mem.reserve(dim_of(i)[0], "integer"):
            return index(sess, call, [(None, RVector(x.type, x.data)), (None, _cells(i, dim_of(x), call))])
    with mem.reserve(dim_of(i)[0], x.type, (dim_of(i)[0], "integer")):
        return RVector(x.type, [x.data[p] for p in coordinates(x, i, call)])


def coordinates(x, i, call):
    """The positions in x of the elements whose coordinates are the rows of i, a matrix with a column per dimension."""
    dim, m = dim_of(x), dim_of(i)[0]
    if i.type not in ("integer", "double", "character"):
        raise NotSupported("indexing an array by this kind of matrix")
    dn = x.attrs.get("dimnames")
    text = i.type == "character"
    with mem.reserve(m, "integer", (sum(dim) if text else 0, "list")):
        # (each label's first position; "" names nothing: rill-tests/table/test_14.R empty-label)
        places = [{} if dn is None or dn.data[k] is NULL else
                  dict(zip(reversed(dn.data[k].data), range(d - 1, -1, -1))) for k, d in enumerate(dim)] if text else ()
        for place in places:
            place.pop("", None)
        out = []
        for r in range(m):
            at, stride = 0, 1
            for k, extent in enumerate(dim):
                e = i.data[r + k * m]
                if text:
                    if e is None:
                        raise NotSupported("indexing an array by NA among its names")
                    p = places[k].get(e)
                    if p is None:
                        raise RError("subscript out of bounds", call)
                else:
                    if e is None or e != e or not 1 <= e < 2147483648:
                        # (NA, 0 and negative coordinates and those past the integers have rules of their own)
                        raise NotSupported("indexing an array by these coordinates")
                    p = int(e) - 1
                    if p >= extent:
                        raise RError("subscript out of bounds", call)
                at += p * stride
                stride *= extent
            out.append(at)
        return out


def _strides(dim):
    out, s = [], 1
    for d in dim:
        out.append(s)
        s *= d
    return out


def _picks(x, subs, call):
    """The positions each subscript of x picks along its dimension."""
    dim, dn = dim_of(x), x.attrs.get("dimnames")
    return [_dim_positions(_loose(s) if s is not MISSING else s, d,
                           None if dn is None or dn.data[k] is NULL else dn.data[k], dn is not None, call)
            for k, (s, d) in enumerate(zip(subs, dim))]


def _pick_bounds(x, subs):
    """How many cells subs pick at most, and what their positions, names and exclusions hold (positions, names)."""
    cells, positions, names = 1, 0, 0
    for s, d in zip(subs, dim_of(x)):
        b = _dim_bound(s if s is not MISSING else MISSING, d)
        cells *= b
        positions += b + (d if s is not MISSING and _has_negative(s) else 0)
        names += b + (d if isinstance(s, RVector) and s.type == "character" else 0)
    return cells, positions, names


def _offsets(picks, dim):
    """Every picked cell's position, the first dimension fastest (None: NA)."""
    if not all(picks):
        # (no cell: the product of the other picks isn't built first)
        return []
    strides = _strides(dim)
    out = [0]
    for picked, s in zip(reversed(picks), reversed(strides)):
        out = [None if o is None or p is None else o + p * s for o in out for p in picked]
    return out


def array_part(x, subs, drop, call):
    """x[i, j, ...] of an array: its dimensions of extent 1 dropped (unless drop is FALSE), with their names; one left is
    a vector under that dimension's names, none left a value without names unless just one dimension has them."""
    dim, dn = dim_of(x), x.attrs.get("dimnames")
    cells, positions, names = _pick_bounds(x, subs)
    with mem.reserve(cells, x.type, (positions, "integer"), (cells, "integer"), (names, "character"),
                     extra_bytes=16 * (positions + cells) + _FRAME_BYTES):
        picks = _picks(x, subs, call)
        data = [None if o is None else x.data[o] for o in _offsets(picks, dim)]
        extents = [len(p) for p in picks]
        labels = [None if dn is None or dn.data[k] is NULL or not picks[k] else
                  chr_([None if p is None else dn.data[k].data[p] for p in picks[k]]) for k in range(len(dim))]
        titles = titles_of(x)
        keep = [k for k, n in enumerate(extents) if n != 1 or not drop]
        if len(keep) <= 1 and drop:
            if keep:
                nm = labels[keep[0]]
            else:
                named = [v for v in labels if v is not None]
                nm = named[0] if len(named) == 1 else None
            return RVector(x.type, data, {"names": nm} if nm is not None else None)
        attrs = {"dim": int_([extents[k] for k in keep])}
        if any(labels[k] is not None for k in keep) or dn is not None and len(keep) == len(dim):
            attrs["dimnames"] = RList([NULL if labels[k] is None else labels[k] for k in keep],
                                      {"names": chr_([titles[k] for k in keep])} if titles is not None else None)
        return RVector(x.type, data, attrs)


def _index2(sess, f, call, args, known=()):
    """x[[...]]: one element of a table or an array."""
    x, subs = bare(args[0][1]), [bare(v) for _, v in args[1:]]
    if any(name is not None for name, _ in args[1:]):
        raise NotSupported("[[ of a table with a named argument")
    if is_array(x) and len(subs) > 1:
        return one_cell(x, subs, call)
    if not is_array(x):
        subs = [_flat(v) for v in subs]
    if is_array(x) and len(subs) == 1 and len(dim_of(x)) > 1:
        x = RVector(x.type, x.data, {"names": x.attrs["names"]} if "names" in x.attrs else None)
    return _on(sess, f, call, [(None, x)] + [(None, v) for v in subs])


def one_cell(x, subs, call):
    """x[[i, j, ...]] of an array: that element alone."""
    if any(not isinstance(s, RVector) or len(s.data) != 1 or s.type == "logical" or s.data[0] is None
           or s.type != "character" and not s.data[0] >= 1 or s.attrs and set(s.attrs) != {"names"} for s in subs):
        raise NotSupported("`[[` of an array with these subscripts")
    if len(subs) != len(dim_of(x)):
        raise RError("incorrect number of subscripts", call)
    out = array_part(x, subs, True, call)
    return RVector(out.type, out.data)


# ---------------------------------------------------------------- [<-

def _assign(sess, f, call, args, known=()):
    """x[...] <- value and x[[...]] <- value: the array's, then x's class again."""
    x, value = args[0][1], bare(args[-1][1])
    if "[[<-" in known and len(args) > 3:
        if not isinstance(value, RVector) or len(value.data) != 1:
            raise NotSupported("[[<- of an array with this value")
        if len(args) - 2 != len(dim_of(x) or ()):
            raise RError("[[ ]] improper number of subscripts", call)
        one_cell(bare(x), [bare(v) for _, v in args[1:-1]], call)
        f = sess.builtins["[<-"]
    b, subs = bare(x), [(name, bare(v)) for name, v in args[1:-1]]
    if not is_array(b):
        subs = [(name, _flat(v)) for name, v in subs]
        if (b is NULL or isinstance(b, RVector)) and "[<-" in known:
            value = _flat(value)
    if one_extent(b):
        out = assign_one(sess, f, call, [(None, b)] + subs + [("value", value)], "[[<-" in known)
    elif is_array(b) and len(dim_of(b)) > 2 and len(subs) > 1:
        out = _array_assign(sess, b, [v for _, v in subs], value, call)
    elif is_array(b) and len(dim_of(b)) > 1 and len(subs) == 1 and subs[0][1] is not MISSING:
        if "[[<-" in known and (not isinstance(subs[0][1], RVector) or len(_loose(subs[0][1])) != 1):
            # (a matrix of coordinates is taken as its elements: R 4.5.3's error)
            if isinstance(subs[0][1], RVector) and len(subs[0][1].data) > 1 and subs[0][1].type != "logical":
                raise RError("attempt to select more than one element in vectorIndex", call)
            raise NotSupported("[[<- of an array with this subscript")
        i = _loose(subs[0][1]) if "[[<-" in known else _shape_checked(b, subs[0][1], call)
        out = _on(sess, f, call, [(None, RVector(b.type, b.data)), (None, i), ("value", value)])
        if not isinstance(out, RVector) or len(out.data) != len(b.data) or out.attrs:
            raise NotSupported("a replacement that lengthens an array")
        out = RVector(out.type, out.data, b.attrs)
    elif is_array(b) and len(dim_of(b)) > 2:
        # (x[] <- value: every element's)
        if len(subs) > 1 or "[<-" not in known or value is NULL or not isinstance(value, RVector) or \
                value.attrs and "class" in value.attrs:
            raise NotSupported("replacing all of an array")
        out = _on(sess, f, call, [(None, RVector(b.type, b.data))] + subs + [("value", value)])
        out = RVector(out.type, out.data, b.attrs)
    else:
        out = _on(sess, f, call, [(args[0][0], b)] + subs + [(args[-1][0], value)])
    if not is_table(x):
        return out
    if not isinstance(out, RVector) or not out.attrs:
        raise NotSupported("a replacement that leaves a table without names")
    return marked(out, x.attrs)


def assign_one(sess, f, call, args, single):
    """x[i] <- value and x[[i]] <- value (single) of an array of one dimension with names.  An element named in
    x["a"] <- v leaves the names alone, without the dimension; x[["a"]] <- v, x[1] <- v and x[x > 1] <- v keep it, unless
    they add an element (R 4.5.3)."""
    x, value = args[0][1], without_dim(args[-1][1])
    if not one_extent(x) or len(args) > 3 or is_array(value):
        raise NotSupported("replacing in this kind of array")
    if len(args) < 3 or args[1][1] is MISSING:
        if single or not isinstance(value, RVector):
            raise NotSupported("replacing all of an array")
        out = sess._apply(f, call, [(None, _named(x))] + args[1:-1] + [("value", value)])
        return RVector(out.type, out.data, x.attrs)
    i = args[1][1]
    if is_array(i) and not one_extent(i):
        raise NotSupported("replacing in an array by a matrix")
    out = sess._apply(f, call, [(None, _named(x)), (None, _loose(i)), ("value", value)])
    if isinstance(out, RVector) and len(out.data) == len(x.data) and (single or getattr(i, "type", None) != "character"):
        return RVector(out.type, out.data, x.attrs)
    return out


def _shape_checked(x, i, call):
    if is_array(i) and i.type != "logical" and len(dim_of(i)) == 2 and dim_of(i)[1] == len(dim_of(x)):
        return int_([p + 1 for p in coordinates(x, i, call)])
    return _loose(i)


def _array_assign(sess, x, subs, value, call):
    from .assign import _coerce, _higher
    dim = dim_of(x)
    if len(subs) != len(dim):
        raise RError("incorrect number of subscripts%s" % (" on matrix" if len(subs) == 2 else ""), call)
    if not isinstance(value, RVector) or value.attrs and "class" in value.attrs:
        raise NotSupported("replacing in an array with this kind of value")
    cells, positions, names = _pick_bounds(x, subs)
    kind = _higher(x.type, value.type)
    m = len(value.data)
    with mem.reserve(len(x.data), kind, (m, kind), (positions + cells, "integer"), (names, "character"),
                     extra_bytes=16 * (positions + cells) + _FRAME_BYTES):
        at = _offsets(_picks(x, subs, call), dim)
        if at and not m:
            raise RError("replacement has length zero", call)
        if at and len(at) % m:
            raise RError("number of items to replace is not a multiple of replacement length", call)
        if any(p is None for p in at):
            raise NotSupported("replacing in an array at an NA subscript")
        data = list(x.data) if x.type == kind else _coerce(x, kind)
        vals = value.data if value.type == kind else _coerce(value, kind)
        for k, p in enumerate(at):
            data[p] = vals[k % m]
        return RVector(kind, data, x.attrs)


def _renamed(sess, f, call, args, known=()):
    """names(x) <- v, dimnames(x) <- v, rownames(x) <- v, setNames(x, v): the array's, then x's class again."""
    x = args[0][1]
    if is_table(x) and known & {"class<-", "oldClass<-"}:
        if args[1][1] is not NULL:
            raise NotSupported("the class of a table replaced by another")
        return bare(x)
    if is_table(x) and "dim<-" in known:
        if args[1][1] is not NULL:
            raise NotSupported("dim<- of a table")
        return RVector(x.type, x.data, {k: a for k, a in x.attrs.items() if k in ("class", "call")})
    args = [(name, bare(v)) for name, v in args]
    if "setNames" in known:
        if len(args) != 2 or not isinstance(args[1][1], RVector) or is_array(args[1][1]) or not one_extent(args[0][1]):
            raise NotSupported("setNames() of this kind of array")
        f = sess.builtins["names<-"]
        args = [(None, args[0][1]), ("value", args[1][1])]
    out = f(sess, call, args) if "dimnames<-" in known else _on(sess, f, call, args)
    return marked(out, x.attrs) if is_table(x) else out


def _unname(sess, f, call, args, known=()):
    x = args[0][1]
    b = bare(x)
    if is_table(x) and not is_array(b):
        raise NotSupported("unname() of a table without its dim")
    # (its other attributes in the order they were, R 4.5.3: rill-tests/table/test_12.R)
    return RVector(b.type, b.data, {k: a for k, a in x.attrs.items() if k not in ("names", "dimnames")})


# ---------------------------------------------------------------- order

def _negated(sess, f, call, args, known=()):
    """!x: a table of logicals stays one (R 4.5.3: rill-tests/table/test_12.R)."""
    x = args[0][1]
    if len(args) != 1 or not is_table(x) or x.type != "logical":
        # (& and | are the same builtin)
        return _plain(sess, f, call, args, known)
    out = f(sess, call, [(args[0][0], RVector(x.type, x.data))])
    return RVector(out.type, out.data, dict(x.attrs))


def _repeated(sess, f, call, args, known=()):
    """rep(x): of an empty table, that table."""
    x = next((v for name, v in args if name == "x"), args[0][1])
    if is_table(x) and not x.data and is_array(x):
        if any(name not in ("times", "x", None) for name, _ in args):
            raise NotSupported("rep(length.out =) or rep(each =) of an empty table")
        return x
    return _plain(sess, f, call, args, known)


def _single(x, what):
    if not (is_table(x) and one_extent(bare(x))):
        raise NotSupported("%s() of this kind of table" % what)
    return bare(x)


def _named(b):
    return RVector(b.type, b.data, {"names": b.attrs["dimnames"].data[0]})


def _ordered(sess, f, call, args, known=()):
    """sort(x) and rev(x): x[order], a table when it has two elements or more; of two dimensions, its counts alone."""
    x = args[0][1]
    b = bare(x)
    if any(is_table(v) for _, v in args[1:]) or not is_table(x):
        raise NotSupported("this call of a table")
    if not is_array(b):
        out = _on(sess, f, call, [(args[0][0], b)] + args[1:])
        return marked(out, None)
    if not one_extent(b):
        if "rev" in known and len(dim_of(b)) == 1 and not b.data:
            return x
        names = {"names": b.attrs["names"]} if "names" in b.attrs else None
        out = _on(sess, f, call, [(args[0][0], RVector(b.type, b.data, names))] + args[1:])
        return _unlabelled(out) if len(dim_of(b)) == 1 and b.data else out
    out = _on(sess, f, call, [(args[0][0], _named(b))] + args[1:])
    return _one(b, out, len(out.data) > 1)


def _one(b, out, dim):
    """out, a named rearrangement or part of b, as a table of one dimension (dim), else as the named vector it is."""
    if not dim:
        return RVector(out.type, out.data, {"names": out.attrs["names"]})
    return RVector(out.type, out.data, {"dim": int_([len(out.data)]),
                                        "dimnames": RList([out.attrs["names"]], b.attrs["dimnames"].attrs), "class": TABLE})


def _keepnums(more):
    """tail(keepnums =) of a matrix, a table or a data frame: by its name, or the first argument after n."""
    given = [v for name, v in more if name == "keepnums"] or [v for name, v in more if name is None]
    if any(name is not None and (name == "addrownums" or "keepnums".startswith(name)) and name != "keepnums" for name, _ in more):
        raise NotSupported("tail() of a matrix with these arguments")
    if not given:
        return True
    v = given[0]
    if not isinstance(v, RVector) or v.type != "logical" or len(v.data) != 1 or v.data[0] is None:
        raise NotSupported("tail(keepnums =) other than one TRUE or FALSE")
    return v.data[0]


def head_rows(x, k, tail, call, more=()):
    """The first (last) k rows of a matrix: under their own names, or tail()'s under their numbers, "[9,]", padded to one
    width, unless more has keepnums = FALSE (R 4.5.3)."""
    keepnums = tail and _keepnums(more)
    nr, _ = dim_of(x)
    with mem.reserve(2 * k, "integer", (k, "character")):
        rows = range(nr - k, nr) if tail else range(k)
        out = array_part(x, [int_([i + 1 for i in rows]), MISSING], False, call)
        dn = out.attrs.get("dimnames")
        if keepnums and (dn is None or dn.data[0] is NULL):
            if not k:
                raise NotSupported("tail() of a matrix that keeps no row")
            labels = ["[%d,]" % (i + 1) for i in rows]
            width = max(map(len, labels))
            out.attrs["dimnames"] = RList([chr_([s.rjust(width) for s in labels]), NULL if dn is None else dn.data[1]],
                                          dn.attrs if dn is not None else None)
        return out


def _head(sess, f, call, args, known=()):
    x = args[0][1]
    if not is_table(x) or any(is_table(v) or name == "x" for name, v in args[1:]):
        raise NotSupported("this call of a table")
    b = bare(x)
    if is_array(b) and len(dim_of(b)) > 2:
        raise NotSupported("head() or tail() of an array")
    if not is_array(b) and "tail" in known:
        raise NotSupported("tail() of a table without its dim")
    if len(args) > 2 and "tail" in known:
        from .frames import _head_n
        _keepnums(_head_n(args, call)[1])
    if is_array(b) and len(dim_of(b)) == 1:
        if not one_extent(b):
            raise NotSupported("head() or tail() of a table without dimnames")
        out = _on(sess, f, call, [(args[0][0], _named(b))] + args[1:])
        if not out.data:
            return RVector(out.type, [], {"dim": int_([0]), "dimnames": RList([NULL], b.attrs["dimnames"].attrs), "class": TABLE})
        return _one(b, out, True)
    if not is_array(b) or b.attrs.get("dimnames") is None or b.attrs["dimnames"].data[0] is NULL:
        return marked(_on(sess, f, call, [(args[0][0], b)] + args[1:]), None)
    from .frames import _head_n
    n = args[1][1] if len(args) == 2 and args[1][0] in ("n", None) else RVector("double", [_head_n(args, call)[0]])
    if not isinstance(n, RVector) or n.attrs or len(n.data) != 1 or n.type not in ("integer", "double") or \
            n.data[0] is None or n.data[0] != n.data[0] or abs(n.data[0]) == float("inf") or n.data[0] != int(n.data[0]):
        raise NotSupported("head() or tail() of a two-way table with this n")
    nr, n = dim_of(b)[0], int(n.data[0])
    n = max(0, min(nr, n if n >= 0 else nr + n))
    if not n:
        raise NotSupported("head() or tail() of a two-way table that keeps no row")
    first = 1 if "head" in known else nr - n + 1
    with mem.reserve(n, "integer"):
        return marked(array_part(b, [int_(range(first, first + n)), MISSING], False, call), None)


def _diff(sess, f, call, args, known=()):
    """diff() of a table of one factor: its counts' differences, a table again of the later counts' names; one alone has
    only its name and the class, and with nothing left the class is gone too (R 4.5.3, tablediff-one-factor)."""
    x = args[0][1]
    if not is_table(x) or any(is_table(v) for _, v in args[1:]):
        raise NotSupported("this call of a table")
    if "dim" not in x.attrs or odd(x) or len(dim_of(x)) != 1 or not (one_extent(bare(x)) or not x.data):
        raise NotSupported("diff() of this kind of table")
    b = _named(bare(x)) if x.data else RVector(x.type, [])
    out = _on(sess, f, call, [(args[0][0], b)] + args[1:])
    if not out.data:
        return out
    return marked(out, None) if len(out.data) == 1 else _one(x, out, True)


def _quantile(sess, f, call, args, known=()):
    b = _single(args[0][1], "quantile")
    if any(name == "names" and not (isinstance(v, RVector) and v.data == [True]) for name, v in args):
        # (R 4.5.3 names them after the table's elements)
        raise NotSupported("quantile(names = FALSE) of a table")
    out = _on(sess, f, call, [(args[0][0], RVector(b.type, b.data))] + args[1:])
    if len(out.data) < 2 or not out.attrs or "names" not in out.attrs:
        return out
    return RVector(out.type, out.data, {"dim": int_([len(out.data)]), "dimnames": RList([out.attrs["names"]]),
                                        "class": TABLE})


def _transposed(sess, f, call, args, known=()):
    x = args[0][1]
    b = bare(x)
    if not is_array(b) or len(dim_of(b)) > 2:
        raise NotSupported("t() of this kind of table")
    if len(dim_of(b)) == 2:
        nr, nc = dim_of(b)
        with mem.reserve(len(b.data), b.type):
            data = [b.data[i + j * nr] for i in range(nr) for j in range(nc)]
        attrs = {"dim": int_([nc, nr])}
        dn = b.attrs.get("dimnames")
        if dn is not None:
            attrs["dimnames"] = RList(dn.data[::-1], _reversed(titles_of(b)))
        out = RVector(b.type, data, attrs)
    else:
        if not one_extent(b):
            raise NotSupported("t() of a table without dimnames")
        t = titles_of(b)
        out = RVector(b.type, b.data, {"dim": int_([1, len(b.data)]), "dimnames": RList(
            [NULL, b.attrs["dimnames"].data[0]], {"names": chr_(["", t[0]])} if t is not None else None)})
    return marked(out, x.attrs) if is_table(x) else out


def _reversed(titles):
    return None if titles is None else {"names": chr_(titles[::-1])}


# ---------------------------------------------------------------- the array itself

def _as_matrix(sess, f, call, args, known=()):
    x = args[0][1]
    if len(args) != 1:
        raise NotSupported("as.matrix() of a table with other arguments")
    b = bare(x)
    if is_array(b) and len(dim_of(b)) == 2:
        return x
    if is_array(b) and len(dim_of(b)) > 2 or not (one_extent(b) or b.attrs and "names" in b.attrs):
        raise NotSupported("as.matrix() of this kind of table")
    labels = b.attrs["dimnames"].data[0] if is_array(b) else b.attrs["names"]
    return RVector(b.type, b.data, {"dim": int_([len(b.data), 1]), "dimnames": RList([labels, NULL])})


def _unclass(sess, f, call, args, known=()):
    x = args[0][1]
    if is_table(x) and "call" in x.attrs:
        raise NotSupported("unclass() of xtabs()'s value")
    return bare(x)


def _summary(sess, f, call, args, known=()):
    from .margins import summary_table
    if len(args) != 1 or not is_table(args[0][1]):
        raise NotSupported("summary() of a table with other arguments")
    return summary_table(sess, args[0][1])


def _through(sess, f, call, args, known=()):
    return f(sess, call, args)


def _is_matrix(sess, call, args):
    """is.matrix(x): whether it has two dimensions (a data frame has none of its own, R 4.5.3)."""
    x = args[0][1]
    d = x.attrs.get("dim") if isinstance(x, (RVector, RList)) and x.attrs else None
    return RVector("logical", [d is not None and len(d.data) == 2])


def _unnamed(sess, call, args):
    """unname(obj): without its names and dimnames."""
    from .frames import is_df
    x = args[0][1]
    if len(args) != 1 or is_df(x) or not (x is NULL or isinstance(x, (RVector, RList))):
        raise NotSupported("unname() of this kind of value")
    if x is NULL or not x.attrs or not {"names", "dimnames"} & x.attrs.keys():
        return x
    attrs = {k: a for k, a in x.attrs.items() if k not in ("names", "dimnames")} or None
    return RList(x.data, attrs) if isinstance(x, RList) else RVector(x.type, x.data, attrs)


ENTRIES = {"is.matrix": _is_matrix, "unname": _unnamed}


_HANDLERS = {
    "[": _index, "[[": _index2, "[<-": _assign, "[[<-": _assign, "names<-": _renamed, "dimnames<-": _renamed,
    "rownames<-": _renamed, "colnames<-": _renamed, "dim<-": _renamed, "class<-": _renamed,
    "oldClass<-": _renamed, "setNames": _renamed, "unname": _unname, "sort": _ordered,
    "rev": _ordered, "head": _head, "tail": _head, "diff": _diff, "quantile": _quantile, "t": _transposed,
    "as.matrix": _as_matrix, "attributes": _through, "unclass": _unclass, "summary": _summary, "prop.table": _shared, "proportions": _shared, "which": _which,
    "!": _negated, "rep": _repeated}
# (the builtins of margins.py and this file take tables themselves)
for _name in ("is.table", "margin.table", "marginSums", "addmargins", "aperm", "xtabs", "ftable", "sweep",
              "as.data.frame.matrix", "is.matrix"):
    _HANDLERS[_name] = _through
