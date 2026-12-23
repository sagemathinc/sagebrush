"""aggregate() (design/rill.md §4), in rill-more: imported at its first call.  What it returns, prints and refuses
is R 4.5.3's (rill-tests/df/test_11.R), not its source; its whole peak is reserved before anything is built (§8.5),
in two steps: the groups, then FUN's results.

aggregate(x, ...) dispatches on x as R's generic does, its other arguments reaching it unevaluated (eval.LAZY_DOTS):

- a formula, aggregate.formula(x, data, FUN, ..., subset, na.action = na.omit): its left side is one variable
  (which the right side doesn't repeat), or cbind() of several or `.` (data's columns not on the right), one matrix
  variable: its columns of one type, a factor as its codes, named by tag, symbol or V<i>; its right side is variables
  joined by +, :, * or - (R groups by each variable, whatever the operator), or `.` (data's columns not on the left).
  The variables are
  evaluated as model.frame() evaluates them, data's columns in front of the global variables, and with na.omit (or
  na.exclude) a row missing any of them is dropped.  The left side's variables are aggregated by the right's.
- a data frame, aggregate.data.frame(x, by, FUN, ..., simplify = TRUE, drop = TRUE): each column is aggregated by
  `by`, a list of grouping vectors each as long as x, named by its tag or "Group.<i>".
- an atomic vector or a factor, aggregate.default: as a data frame of one column, "x".

The groups are the combinations of the grouping values present, rows with a missing grouping value left out; they
are ordered as R orders them, the first grouping vector varying fastest, each in factor()'s order (a factor's level
order; numbers by value; strings by R's collation; FALSE before TRUE), numbers that print alike (15 significant
digits) one value.  A group's grouping value is its first row's.  A factor stays a factor with all its levels.

FUN is a builtin, by name or as a string (match.fun).  It is called on each column's rows of each group in turn,
columns outermost, with the extra arguments; each result must be one value, and a column's results are combined as
unlist() combines them.  Its errors and warnings are R's under FUN(X[[i]], ...), the call R's lapply() makes.  A
string result is reserved while it is kept, by its length.

Refused: FUN returning other than one value, a factor column with a FUN other than length or paste (Rill's
summaries don't give a factor R's result yet), simplify or drop FALSE, subset =, zero groups, a formula without
grouping variables (the `~ 1` form) or without response columns.
"""

from . import mem
from .eval import LazyArg, NotSupported, RError, Shortened, force_arg
from .values import MISSING, NULL, Lang, RList, RVector, Sym, sym

# unlist()'s order of types: a column's results take the highest
_RANK = {"logical": 0, "integer": 1, "double": 2, "complex": 3, "character": 4}
# builtins that read their arguments as language, which R's FUN(X[[i]], ...) hands them as X[[i]]: refused
_LANGUAGE = {"rm", "with", "outer", "%o%", "aggregate"}
# operators R calls with the group's values alone, where each needs another operand (R: an argument error): refused
_OPERANDS = {"!=", "$", "$<-", "%%", "%*%", "%/%", "%in%", "&", "*", "/", ":", "<", "<=", "==", ">", ">=", "[<-",
             "[[", "[[<-", "^", "names<-", "dim<-", "|"}
_NA_ACTIONS = ("na.omit", "na.exclude", "na.pass")
# FUNs that give a factor R's result: any other is refused on a factor column for now
_FACTOR_FUNS = {"length", "paste", "paste0"}
# a kept string's bytes per character (UCS-4, its widest storage)
STRING_CHAR_BYTES = 4
# (a distinct value's entries in a grouping vector's tables of them, as factor() builds them: bounded per row,
# measured on the CLI's engine (its heap after full collections) and CPython's tracemalloc; test/rill.test.ts pins
# aggregate()'s two steps within their reservations)
TABLE_ROW_BYTES = 64


def _factors():
    from . import factors
    return factors


def _sig(*formals):
    from .args import Closure
    return Closure(*formals)


def _matched(call, rest, sig, method):
    """The arguments after x, matched to the method's formals as R matches them: {formal: argument}, and the
    extra ones (for FUN) in order."""
    from .args import match
    probe = Lang(sym(method), [(None, sym("x"))] + [(n, v.expr if isinstance(v, LazyArg) else v) for n, v in rest])
    plan = match(probe, sig, method)
    got, extra = {}, []
    for (n, v), formal in zip(rest, plan[1:]):
        if formal is None:
            extra.append((n, v))
        else:
            got[formal] = v
    return got, extra


class _Path:
    """The method R reached (its frames, and the call its own errors name)."""

    def __init__(self, method, head):
        self.method = method      # "aggregate.data.frame", "aggregate.default" or "aggregate.formula"
        self.head = head

    def frames(self, *tail):
        """R 4.5.3's "Calls:" line for an error raised under aggregate.data.frame (tail: below it): Rscript
        shortens it after aggregate when the default or the formula method is between."""
        if self.method == "aggregate.data.frame":
            return ["aggregate", "aggregate.data.frame"] + list(tail)
        if not tail:
            return ["aggregate", self.method, "aggregate.data.frame"]
        return [Shortened("aggregate ... " + self.method), "aggregate.data.frame"] + list(tail)


def _error(message, call, frames):
    err = RError(message, call)
    err.frames = frames
    return err


def aggregate(sess, call, args):
    """aggregate(x, ...): see the module's docstring."""
    from .formula import is_formula
    from .frames import is_df
    x = MISSING
    rest = []
    for name, v in args:
        if name == "x":
            x = v
        else:
            rest.append((name, v))
    if x is MISSING:
        raise NotSupported("aggregate() without x")
    if is_formula(x):
        return _formula_method(sess, call, x, rest)
    if is_df(x):
        got, extra = _matched(call, rest, _sig("x", "by", "FUN", "...", "simplify", "drop"), "aggregate.data.frame")
        by_expr = got["by"].expr if isinstance(got.get("by"), LazyArg) else None
        if isinstance(by_expr, Lang) and isinstance(by_expr.fn, Sym) and by_expr.fn.name == "~":
            # (a formula written as by, as x |> aggregate(len ~ supp, FUN = mean) passes it: R 4.5.3's
            # aggregate.data.frame takes it to aggregate.formula(x = by, data = x, FUN = FUN, ...).  Only a formula
            # written there is taken, so nothing is forced before FUN, as R forces it; one-sided, R's error in that
            # method; simplify or drop, which R passes on to aggregate.data.frame; and FUN as a string, which R
            # looks up in the caller's frame: none fitted)
            if len(by_expr.args) != 2 or "simplify" in got or "drop" in got:
                raise NotSupported("aggregate() of a data frame by a formula in this form")
            # (FUN is forced first, as R's match.fun forces it; a string, however it is written or computed
            # (fun <- "mean", paste0("me", "an")), R looks up in the caller's frame: refused)
            fun = got.get("FUN")
            if fun is None or fun is MISSING:
                # (no FUN: match.fun's error comes first too, under aggregate.data.frame, and no term runs, R 4.5.3)
                _fun(sess, _Path("aggregate.data.frame", Lang(sym("aggregate.data.frame"), call.args)), MISSING)
            if fun is not None:
                fun_value = force_arg(sess, fun)
                if isinstance(fun_value, RVector) and fun_value.type == "character":
                    raise NotSupported("aggregate() of a data frame by a formula with FUN given as a string")
                # (and matched as aggregate.data.frame's match.fun matches it, before the formula's terms are
                # touched, R 4.5.3: FUN = 1 is "'1' is not a function, character or symbol" though the formula names
                # a column that doesn't exist, and a name bound to a value that isn't a function is looked up as a
                # function, so mean <- 3; FUN = mean is still mean)
                from .values import RBuiltin
                head = Lang(sym("aggregate.data.frame"), call.args)
                resolved = RBuiltin(_fun(sess, _Path("aggregate.data.frame", head), fun, forced=fun_value))
                rest = [(n, resolved if v is fun else v) for n, v in rest]
            by = force_arg(sess, got["by"])
            if is_formula(by):
                return _formula_method(sess, call, by, [("data", x)] + [(n, v) for n, v in rest if v is not got["by"]])
            got["by"] = by
        from .frames import nrow_of
        path = _Path("aggregate.data.frame", Lang(sym("aggregate.data.frame"), call.args))
        return _data_frame(sess, path, list(x.attrs["names"].data), list(x.data), nrow_of(x), got, extra)
    f = _factors()
    if isinstance(x, RVector) and (not x.attrs or set(x.attrs) == {"names"} or f.is_factor(x)):
        # (aggregate.default: aggregate.data.frame(as.data.frame(x), ...), x's names dropped)
        got, extra = _matched(call, rest, _sig("x", "by", "FUN", "...", "simplify", "drop"), "aggregate.data.frame")
        head = Lang(sym("aggregate.data.frame"), [(None, Lang(sym("as.data.frame"), [(None, sym("x"))])),
                                                  (None, sym("..."))])
        attrs = {k: a for k, a in x.attrs.items() if k != "names"} if x.attrs else None
        col = RVector(x.type, x.data, attrs or None)
        return _data_frame(sess, _Path("aggregate.default", head), ["x"], [col], len(x.data), got, extra)
    raise NotSupported("aggregate() of this kind of value")


# ---------------------------------------------------------------- FUN

def _fun(sess, path, v, forced=MISSING):
    """match.fun(FUN): the builtin's name (forced: FUN's value when the caller has already forced it, so it isn't
    evaluated twice)."""
    name = _fun_name(sess, path, v, forced)
    if name == "eigen":
        # (eigen's list result goes through R's per-group simplification and its errors through each group, which
        # Rill doesn't reproduce: as soon as FUN is found, before any extra argument is forced, the error track/r
        # gave when eigen was missing, in its shape: no call, no frame of its own; #3593)
        raise RError("object 'eigen' not found (R has it: aggregate(FUN = eigen) is not implemented in Sagebrush yet)")
    return name


def _fun_name(sess, path, v, forced):
    from .eval import _later
    if v is MISSING:
        raise _error('argument "FUN" is missing, with no default', path.head, path.frames("match.fun"))
    from .values import RBuiltin, RClosure
    val = force_arg(sess, v) if forced is MISSING else forced
    if isinstance(val, RClosure):
        # (a function written in R: aggregate() doesn't call one yet)
        raise NotSupported("aggregate(FUN =) of a function written in R")
    if isinstance(val, RBuiltin):
        name = val.name
    else:
        if isinstance(v, LazyArg) and isinstance(v.expr, Sym) and not (
                isinstance(val, RVector) and val.type == "character"):
            # (a name bound to a value that isn't a function: match.fun looks the name up as a function, skipping
            # that binding, so mean <- 3; FUN = mean is still mean, R 4.5.3; through the formula method the name
            # match.fun looks up is FUN itself, which isn't found)
            if path.method == "aggregate.formula":
                get = Lang(sym("get"), [(None, Lang(sym("as.character"), [(None, sym("FUN"))])),
                                        ("mode", RVector("character", ["function"])), ("envir", sym("envir"))])
                raise _error("object 'FUN' of mode 'function' was not found", get, path.frames("match.fun", "get"))
            if path.method == "aggregate.data.frame":
                target = _bound_function(sess, v.expr.name)
                if isinstance(target, RClosure):
                    raise NotSupported("aggregate(FUN =) of a function written in R")
                name = target.name if isinstance(target, RBuiltin) else v.expr.name
                if target is None and name not in sess.builtins and not _later(name):
                    # (no function of that name anywhere: match.fun's get() error, an R error tryCatch catches,
                    # before any term of a formula runs, R 4.5.3: fun <- 3; FUN = fun)
                    get = Lang(sym("get"), [(None, Lang(sym("as.character"), [(None, sym("FUN"))])),
                                            ("mode", RVector("character", ["function"])), ("envir", sym("envir"))])
                    raise _error("object '%s' of mode 'function' was not found" % name, get,
                                 path.frames("match.fun", "get"))
            else:
                # (through the default method R looks the name up from its own namespace: base's first)
                name = _namespace_lookup(sess, v.expr.name)
            if name not in sess.builtins:
                raise NotSupported("aggregate(FUN =) of a variable that isn't a function's name")
            # (the function found is the one called: its name isn't looked up again)
            if name in _LANGUAGE or name in _OPERANDS:
                raise NotSupported("aggregate(FUN = %s)" % name)
            return name
        if not (isinstance(val, RVector) and val.type == "character" and len(val.data) == 1
                and val.data[0] is not None):
            from . import fmt
            text = fmt.deparse_constant(val) if isinstance(val, RVector) else None
            if text is None:
                raise NotSupported("aggregate(FUN =) of this kind of value")
            raise _error("'%s' is not a function, character or symbol" % text,
                         Lang(sym("match.fun"), [(None, sym("FUN"))]), path.frames("match.fun"))
        name = val.data[0]
        if path.method == "aggregate.data.frame":
            # (called on a data frame directly, R's match.fun looks the name up from the caller: a binding there
            # to a function comes first, a builtin under another name (mean <- sum) or one written in R; through
            # the default or the formula method it finds the builtin, R 4.5.3)
            target = _bound_function(sess, name)
            if isinstance(target, RClosure):
                raise NotSupported("aggregate(FUN =) of a function written in R")
            if isinstance(target, RBuiltin):
                name = target.name
        else:
            name = _namespace_lookup(sess, name)
        if name == "eigen":
            # (a name resolved to eigen itself is refused where track/r, which lacked eigen, refused it; a binding of
            # that name to another function resolved above is called as that function; _fun's error is for eigen
            # given as a function)
            raise NotSupported('aggregate(FUN = "eigen")%s' % (
                "" if path.method == "aggregate.data.frame" else " through the default or formula method"))
        if name not in sess.builtins:
            if _later(name):
                raise NotSupported('aggregate(FUN = "%s")' % name)
            get = Lang(sym("get"), [(None, Lang(sym("as.character"), [(None, sym("FUN"))])),
                                    ("mode", RVector("character", ["function"])), ("envir", sym("envir"))])
            raise _error("object '%s' of mode 'function' was not found" % name, get, path.frames("match.fun", "get"))
    if name in _LANGUAGE or name in _OPERANDS:
        raise NotSupported("aggregate(FUN = %s)" % name)
    return name


# (builtins R's default and formula methods find as R's own function even when a global variable of the same name
# is a function, operators included: recorded from R 4.5.3 for each builtin, by binding the name globally and calling aggregate() with it;
# for another builtin (nclass.Sturges, read.csv) R finds the global function first)
_NAMESPACE_FIRST = frozenset("""
    .pretty Filter I IQR Im Map Re Reduce abline abs aggregate all all.equal all.vars any apply as.character
    as.complex as.double as.formula as.integer as.logical as.numeric as.raw as.vector attr c cat cbind ceiling
    character chol chol2inv class complex conditionMessage cor cov crossprod cummax cummin cumprod cumsum cut
    data.frame dbinom det dexp df diag diff dim dnorm do.call double dpois droplevels dt dunif duplicated
    eigen endsWith environment exists exp expm1 factor fivenum floor format format.pval formatC formula head inherits
    integer invisible is.character is.complex is.double is.factor is.finite is.function is.infinite is.integer
    is.list is.logical is.na is.nan is.null is.numeric is.ordered is.vector isFALSE isTRUE labels lapply length
    levels lines list lm log log10 log1p log2 logical ls mad mapply match matrix max mean median min model.frame
    model.matrix names nchar ncol nlevels nrow numeric options order ordered outer paste paste0 pbinom pexp pf
    plot pnorm points ppois pretty prettyNum print printCoefmat prod prop.table proportions pt punif qbinom qexp
    qf qnorm qpois qt quantile qunif range rank raw rbind rep rep_len rev rm round sapply sd seq seq_along
    seq_len signif solve sort sprintf sqrt startsWith stop str substr substring sum summary t table tail
    tcrossprod terms tolower toupper trimws trunc typeof unique unlist vapply var which which.max which.min with
    ! != $ $<- %% %*% %/% %in% %o% & * + - / : < <= == > >= [ [<- [[ [[<- ^ names<- |
    array is.array dim<-
""".split())


def _namespace_lookup(sess, name):
    """FUN's name as R's default and formula methods find it, from stats' namespace: a builtin first; a name R
    has in its own packages is refused (R finds its own function or a global one depending on the package); any
    other name among the global variables (h <- sum: sum), R 4.5.3."""
    from .r_names import NAMES
    from .values import RBuiltin, RClosure
    if name in sess.builtins and name in _NAMESPACE_FIRST:
        return name
    if name in sess.builtins:
        target = _bound_function(sess, name, global_only=True)
        if isinstance(target, RClosure):
            raise NotSupported("aggregate(FUN =) of a function written in R")
        return target.name if isinstance(target, RBuiltin) else name
    if name in NAMES:
        raise NotSupported('aggregate(FUN = "%s") through the default or formula method' % name)
    target = _bound_function(sess, name, global_only=True)
    if isinstance(target, RClosure):
        raise NotSupported("aggregate(FUN =) of a function written in R")
    return target.name if isinstance(target, RBuiltin) else name


def _bound_function(sess, name, global_only=False):
    """The function bound to name where the call is, as match.fun finds it (a data binding, then the frames
    outwards, skipping bindings that aren't functions, a promise forced), or None; global_only: among the global
    variables only."""
    from .eval import _Promise
    from .values import RBuiltin, RClosure
    scoped = None if global_only else sess._data_function(name)
    if scoped is not None:
        return scoped
    frame = None if global_only else sess.frame
    while True:
        target, owner = sess._binding(name, frame)
        if isinstance(target, _Promise):
            target = sess.evaluate(target)
        if isinstance(target, (RClosure, RBuiltin)):
            return target
        if owner is None or target is None:
            return None
        frame = owner.parent


def _flag_true(sess, v, what):
    if v is MISSING:
        return
    val = force_arg(sess, v)
    if not (isinstance(val, RVector) and val.type == "logical" and (len(val.data) == 1 and list(val.data) == [True])):
        raise NotSupported("aggregate(%s =) other than TRUE" % what)


# ---------------------------------------------------------------- aggregate.data.frame

def _data_frame(sess, path, xnames, xcols, n, got, extra):
    name = _fun(sess, path, got.get("FUN", MISSING))
    by = got.get("by", MISSING)
    if by is MISSING:
        raise _error('argument "by" is missing, with no default', path.head, path.frames())
    by = force_arg(sess, by)
    if not isinstance(by, RList):
        raise _error("'by' must be a list", path.head, path.frames())
    names = by.attrs.get("names") if by.attrs else None
    keys = []
    for j, v in enumerate(by.data):
        tag = names.data[j] if names is not None else None
        keys.append((tag if tag else "Group.%d" % (j + 1), v))
    if not keys:
        raise NotSupported("aggregate() with an empty 'by'")
    for _, v in keys:
        if not isinstance(v, RVector) or len(v.data) != n:
            if isinstance(v, RVector) or v is NULL:
                raise _error("arguments must have same length", path.head, path.frames())
            raise NotSupported("aggregate() by this kind of value")
    _flag_true(sess, got.get("simplify", MISSING), "simplify")
    _flag_true(sess, got.get("drop", MISSING), "drop")
    if not n:
        raise _error("no rows to aggregate", path.head, path.frames())
    return _aggregate(sess, path, name, xnames, xcols, keys, extra, n)


def _check_column(v, what):
    f = _factors()
    if not isinstance(v, RVector) or v.type == "complex" or (v.attrs and not f.is_factor(v)
                                                              and set(v.attrs) != {"names"}):
        raise NotSupported("aggregate() of %s of this kind" % what)


def _key_strings(v):
    """A double grouping vector's values as factor() reads them: as strings (15 significant digits), NaN as
    missing."""
    from .base import coerce_elt
    return [None if e is None or e != e else coerce_elt(e, "double", "character") for e in v.data]


def _codes(v, skey):
    """A grouping vector's 0-based rank of each row's value among its distinct values in factor()'s order, None
    where it is missing; and how many distinct values there are."""
    f = _factors()
    if f.is_factor(v):
        return [None if c is None else c - 1 for c in v.data], len(f.levels_of(v))
    if v.type == "double":
        strs = _key_strings(v)
        first = {}
        for s, e in zip(strs, v.data):
            if s is not None and s not in first:
                first[s] = e
        order = sorted(first, key=first.__getitem__)
        first = None
    elif v.type == "character":
        strs = v.data
        order = sorted({s for s in strs if s is not None}, key=skey)
    else:
        strs = v.data
        order = sorted({e for e in strs if e is not None})
    at = {s: k for k, s in enumerate(order)}
    return [None if s is None else at[s] for s in strs], len(order)


def _groups(keys, n, held=0):
    """The groups, in R's order (the first grouping vector varying fastest): the rows sorted by group, each group's
    in their order, and where each group starts (and the last ends) among them."""
    from .collate import Sorting
    # (read once, to size their collation keys)
    strings = (s for _, v in keys if v.type == "character" and not _factors().is_factor(v) for s in v.data
               if s is not None)
    k = len(keys)
    doubles = sum(1 for _, v in keys if v.type == "double")
    # (each row's combined key, at most a double; the rows sorted by it and where the groups start, an index each;
    # each vector's codes, a double's values as strings, and its tables of distinct values)
    with Sorting(lambda extra: mem.reserve(n, "double", (2 * n, "integer"), (n * k, "integer"),
                                           (n * doubles, "character"),
                                           extra_bytes=n * k * TABLE_ROW_BYTES + held + extra), strings) as skey:
        combined = [0] * n
        stride = 1
        for _, v in keys:
            codes, count = _codes(v, skey)
            for i in range(n):
                c = codes[i]
                if c is None or combined[i] is None:
                    combined[i] = None
                else:
                    combined[i] += c * stride
            codes = None
            stride *= max(count, 1)
        rows = sorted((i for i in range(n) if combined[i] is not None), key=combined.__getitem__)
        starts = [j for j in range(len(rows)) if not j or combined[rows[j]] != combined[rows[j - 1]]]
        starts.append(len(rows))
        return rows, starts


def _aggregate(sess, path, name, xnames, xcols, keys, extra, n, held=0):
    """held: the bytes of the caller's copies of the variables, kept until the result is made."""
    from .frames import _auto_rows, make_df
    for col in xcols:
        _check_column(col, "a column")
    for _, v in keys:
        _check_column(v, "a grouping vector")
    rows, starts = _groups(keys, n, held)
    g = len(starts) - 1
    if not g:
        raise NotSupported("aggregate() with no group")
    m = len(xcols)
    widest = max((c.type for c in xcols), key=mem.ELEMENT_BYTES.get, default="logical")
    # (the rows sorted by group and where the groups start, still held; one group's rows of a column at a time; each
    # result's value (at most a string) and type, and its cell in the column they make, a copy if it is coerced; the
    # grouping columns)
    with mem.reserve(g * m, "character", (g * m, "double"), (3 * g * m, "list"), (2 * n, "integer"),
                     (n, widest), *[(g, v.type) for _, v in keys], extra_bytes=held):
        out = []
        for _, v in keys:
            attrs = {a: v.attrs[a] for a in ("levels", "class")} if _factors().is_factor(v) else None
            out.append(RVector(v.type, [v.data[rows[starts[j]]] for j in range(g)], attrs))
        results = _apply_fun(sess, path, name, xcols, rows, starts, extra)
        sess.visible = True
        return make_df(out + results, [t for t, _ in keys] + xnames, _auto_rows(g))


def _apply_fun(sess, path, name, xcols, rows, starts, extra):
    """FUN(X[[i]], ...) on each column's rows of each group, as R's lapply() calls it; each column's results
    combined."""
    from .args import match
    f = sess.function(name, None)
    sig = sess.formals.get(name)
    xi = Lang(sym("[["), [(None, sym("X")), (None, sym("i"))])
    fun_call = Lang(sym("FUN"), [(None, xi), (None, sym("..."))])
    as_call = Lang(sym(name), fun_call.args)
    if name != "warning":
        extra = [(n, force_arg(sess, v)) for n, v in extra]
    plan = None
    if sig is not None:
        probe = Lang(sym(name), [(None, xi)] + [(n, v) for n, v in extra])
        try:
            plan = match(probe, sig, name)
        except RError as err:
            err.call = fun_call
            err.frames = path.frames("lapply", "FUN", "lapply")
            raise
    if name == "warning":
        # Check before any extra runs, then force in the same order as a
        # direct call, sharing the values across all groups.
        from .eval import _argument_order
        sess.preflight[name](probe, plan)
        for j in _argument_order(name, sig, plan, len(plan)):
            if j:
                n, arg = extra[j - 1]
                extra[j - 1] = (n, force_arg(sess, arg))
    for col in xcols:
        if _factors().is_factor(col) and name not in _FACTOR_FUNS:
            # (Rill's summaries don't give a factor R's results yet: refused, never its codes' summary)
            raise NotSupported("aggregate() of a factor with FUN = %s" % name)
    held = []
    try:
        return _results(sess, path, name, f, plan, fun_call, as_call, xcols, rows, starts, extra, held)
    finally:
        for r in reversed(held):
            r.__exit__(None, None, None)


def _results(sess, path, name, f, plan, fun_call, as_call, xcols, rows, starts, extra, held):
    from .base import coerce_elt
    from .eval import _named, plain_error, settled
    if name == "warning":
        from .warnings import warning
        from .values import call
        parent = Lang(sym("lapply"), [("X", call("unname", call("split", sym("e"), sym("grp")))),
                                       ("FUN", sym("FUN")), (None, sym("..."))])
    columns = []
    for col in xcols:
        attrs = {a: col.attrs[a] for a in ("levels", "class")} if _factors().is_factor(col) else None
        values, types = [], []
        for j in range(len(starts) - 1):
            part = RVector(col.type, [col.data[i] for i in rows[starts[j]:starts[j + 1]]], attrs)
            actual = _named([(None, part)] + extra, plan)
            seen = len(sess.warnings)
            try:
                if name == "warning":
                    r = warning(sess, as_call, actual, parent=parent)
                else:
                    r = settled(sess._apply(f, as_call, actual))
            except RError as err:
                if name == "stop":
                    # (under a call R's own code makes)
                    raise plain_error(err.message)
                if err.call is as_call or err.call is None:
                    err.call = fun_call
                if err.frames:
                    # (a closure in R, called as FUN: Rscript shortens the line after aggregate)
                    err.frames = ([Shortened("aggregate ... aggregate.data.frame"), "lapply", "FUN", "lapply", "FUN"]
                                  + list(err.frames[1:]))
                else:
                    err.frames = path.frames("lapply", "FUN", "lapply")
                raise
            finally:
                if name != "warning":
                    sess.warnings[seen:] = [(fun_call if c is None or c is as_call else c, w)
                                            for c, w in sess.warnings[seen:]]
            if not (isinstance(r, RVector) and len(r.data) == 1 and not r.attrs and r.type in _RANK):
                raise NotSupported("aggregate() whose FUN returns other than one value")
            if r.type == "character" and r.data[0] is not None:
                # (the string is kept until the column is made: its characters reserved while it is held)
                kept = mem.reserve(0, "list", extra_bytes=STRING_CHAR_BYTES * len(r.data[0]))
                kept.__enter__()
                held.append(kept)
            values.append(r.data[0])
            types.append(r.type)
        t = max(types, key=_RANK.get)
        columns.append(RVector(t, [coerce_elt(e, u, t) for e, u in zip(values, types)]))
    return columns


# ---------------------------------------------------------------- aggregate.formula

def _leaves(e, out):
    """The variables of a formula's right side: each operand of +, :, * and binary -, R grouping by each."""
    if isinstance(e, Lang) and isinstance(e.fn, Sym) and e.fn.name in ("+", ":", "*", "-") and len(e.args) == 2:
        _leaves(e.args[0][1], out)
        _leaves(e.args[1][1], out)
    elif isinstance(e, Lang) and isinstance(e.fn, Sym) and e.fn.name == "(" and len(e.args) == 1:
        _leaves(e.args[0][1], out)
    elif isinstance(e, Sym) or (isinstance(e, Lang) and isinstance(e.fn, Sym) and e.fn.name not in
                                ("~", "+", "-", "*", "/", ":", "^", "|", "%in%")):
        out.append(e)
    else:
        raise NotSupported("aggregate() of a formula with this right side")


def _term_key(e):
    """A formula term's identity, as terms() compares terms: a call by its function and arguments (names and
    constants), a function's formals by their names and defaults, a symbol by itself (one object per name), so
    nothing is copied or printed.  Read without recursion, however deep the term: its parts in order, each call and
    list of formals with its length, so two keys are equal only when the terms are."""
    from .values import Formals
    out = []
    todo = [e]
    while todo:
        x = todo.pop()
        if isinstance(x, _Label):
            out.append(("name", x.name))
        elif isinstance(x, Lang):
            out.append(("call", len(x.args)))
            for n, a in reversed(x.args):
                todo.append(a)
                todo.append(_Label(n))
            todo.append(x.fn)
        elif isinstance(x, Formals):
            out.append(("formals", len(x.items)))
            for n, d in reversed(x.items):
                todo.append(d)
                todo.append(_Label(n))
        elif isinstance(x, RVector) and not x.attrs:
            out.append(("value", len(x.data)) + tuple(_constant_key(v, x.type) for v in x.data))
        else:
            out.append(x)
    return tuple(out)


class _Label:
    """An argument's or formal's name, in a term's key."""
    __slots__ = ("name",)

    def __init__(self, name):
        self.name = name


def _constant_key(x, t):
    """A constant as terms() compares it (R 4.5.3): a number by its value whether logical, integer or double (TRUE,
    1L and 1 are one); a logical, integer or double NA, or NaN, equal to nothing, itself included; a string's NA
    equal only to itself."""
    if t in ("logical", "integer", "double"):
        # (a numeric NA or NaN is unequal even to itself: is.na(g + NaN) twice is two terms, the second .1)
        if x is None or x != x:
            return object()
        return ("number", float(x))
    return (t, x)


def _is_dot(e):
    return isinstance(e, Sym) and e.name == "."


def _formula_method(sess, call, x, rest):
    from . import fmt
    from .frames import is_df
    from .models import _check_environment, _columns, _eval_variable, _missing_at
    got, extra = _matched(call, rest, _sig("x", "data", "FUN", "...", "subset", "na.action"), "aggregate.formula")
    head = Lang(sym("aggregate.formula"), call.args)
    if len(x.args) != 2:
        raise _error("formula 'x' must have both left and right hand sides", head,
                     ["aggregate", "aggregate.formula"])
    _check_environment(sess, x, "aggregate")
    if "subset" in got:
        raise NotSupported("aggregate(subset =)")
    data_arg = got.get("data", MISSING)
    try:
        data = force_arg(sess, data_arg) if data_arg is not MISSING else NULL
    except RError as err:
        if err.call is None and err.frames is None:
            # (R evaluates data as eval(m$data, parent.frame()))
            err.call = Lang(sym("eval"), [(None, Lang(sym("$"), [(None, sym("m")), (None, sym("data"))])),
                                          (None, Lang(sym("parent.frame"), []))])
            err.frames = ["aggregate", "aggregate.formula", "eval", "eval"]
        raise
    if data is not NULL and not is_df(data):
        raise NotSupported("aggregate() with this data =")
    columns = _columns(data) if data is not NULL else None
    lhs, rhs = x.args[0][1], x.args[1][1]
    # (a variable's name: a symbol's own, `value total` without backticks; any other expression as deparsed)
    label = lambda e: e.name if isinstance(e, Sym) else fmt.deparse(e)
    # (a term as terms() tells terms apart, so `log(g)` the column and log(g) the call are two terms, and g > 1 and
    # g > 0.9999999999999999, printed alike, are two: by structure, nothing deparsed)
    term = _term_key
    if _is_dot(rhs):
        right = None
    else:
        right = []
        _leaves(rhs, right)
        if any(_is_dot(e) for e in right):
            raise NotSupported("aggregate() of a formula with `.` among other variables")
        seen = set()
        right = [e for e in right if not (term(e) in seen or seen.add(term(e)))]
    # (a `.` or cbind() response is one matrix variable: its columns of one type, a factor as its codes; any
    # other response is one variable, which the right side doesn't repeat)
    matrix = True
    if _is_dot(lhs):
        if columns is None or right is None:
            raise NotSupported("aggregate() of this formula with `.`")
        taken = {label(e) for e in right}
        left = [sym(c) for c in data.attrs["names"].data if c not in taken]
        names = [e.name for e in left]
    elif isinstance(lhs, Lang) and isinstance(lhs.fn, Sym) and lhs.fn.name == "cbind":
        if any(n == "deparse.level" for n, _ in lhs.args):
            # (a control argument, not a column: its names are R's V1, ... then; not modelled yet)
            raise NotSupported("aggregate() of a formula with cbind(deparse.level =)")
        left = [e for _, e in lhs.args]
        # (cbind()'s column names: a tag, a symbol's name, else V and the position)
        names = [n if n else e.name if isinstance(e, Sym) else "V%d" % (k + 1) for k, (n, e) in enumerate(lhs.args)]
    else:
        matrix = False
        left = [lhs]
        names = [label(lhs)]
        if right is not None:
            right = [e for e in right if term(e) != term(lhs)]
    if not left:
        raise NotSupported("aggregate() of a formula without response columns")
    if right is None:
        if columns is None:
            raise NotSupported("aggregate() of this formula with `.`")
        taken = {label(e) for e in left}
        right = [sym(c) for c in data.attrs["names"].data if c not in taken]
    if not right:
        raise NotSupported("aggregate() of a formula without grouping variables")
    action = got.get("na.action", MISSING)
    action = _na_action(sess, action)
    values = []
    first = None
    for e in left + right:
        try:
            v = _eval_variable(sess, e, columns)
        except RError as err:
            err.frames = [Shortened("aggregate ... eval"), "<Anonymous>", "model.frame.default", "eval", "eval"]
            raise
        _check_column(v, "a variable")
        if first is None:
            first = len(v.data)
        elif len(v.data) != first:
            mf = [("formula", call.args[0][1])] + ([("data", data_arg.expr)] if isinstance(data_arg, LazyArg) else [])
            raise _error("variable lengths differ (found for '%s')" % label(e), Lang(sym("model.frame.default"), mf),
                         [Shortened("aggregate ... aggregate.formula"), "eval", "eval", "<Anonymous>", "model.frame.default"])
        values.append(v)
    n = first
    m = len(left)
    if matrix:
        t = max(("integer" if _factors().is_factor(v) else v.type for v in values[:m]), key=_RANK.get)
    # (each row's flag; the response's columns as one type; the rows kept, a copy of each variable.  The copies
    # outlive this reservation: their bytes join each of aggregate's own, while the rows are grouped and FUN runs)
    copies = mem.reserve(0, "list", *[(n, t) for _ in range(m if matrix else 0)], *[(n, v.type) for v in values])
    held = 0
    with mem.reserve(n, "logical", *[(n, t) for _ in range(m if matrix else 0)], *[(n, v.type) for v in values]):
        if matrix:
            from .base import coerce_elt
            before = values[:m]
            values[:m] = [v if v.type == t and not v.attrs else
                          RVector(t, [coerce_elt(e, "integer" if _factors().is_factor(v) else v.type, t)
                                      for e in v.data]) for v in values[:m]]
            if any(a is not b for a, b in zip(before, values)):
                held = copies.nbytes
            before = None
        if action != "na.pass":
            keep = [not any(_missing_at(v, i) for v in values) for i in range(n)]
            if not all(keep):
                values = [RVector(v.type, [e for e, k in zip(v.data, keep) if k], v.attrs) for v in values]
                n = sum(keep)
                held = copies.nbytes
            keep = None
    if not n:
        mf1 = Lang(sym("["), [(None, sym("mf")), (None, Lang(sym("-"), [(None, RVector("integer", [1]))]))])
        raise _error("no rows to aggregate", Lang(sym("aggregate.data.frame"), [
            (None, sym("lhs")), (None, mf1), ("FUN", sym("FUN")), (None, sym("..."))]),
            ["aggregate", "aggregate.formula", "aggregate.data.frame"])
    path = _Path("aggregate.formula", head)
    name = _fun(sess, path, got.get("FUN", MISSING))
    xv = values[:m]
    # (the grouping variables' names made unique among themselves: log(g) and `log(g)` are log(g) and log(g).1,
    # R 4.5.3; a response may share one's name)
    from .frames import make_unique
    keys = list(zip(make_unique([label(e) for e in right]), values[m:]))
    return _aggregate(sess, path, name, names, xv, keys, extra, n, held)


def _na_action(sess, v):
    if v is MISSING:
        return "na.omit"
    if isinstance(v, LazyArg) and isinstance(v.expr, Sym) and v.expr.name in _NA_ACTIONS:
        return v.expr.name
    val = force_arg(sess, v)
    if val is NULL:
        return "na.pass"
    if isinstance(val, RVector) and val.type == "character" and len(val.data) == 1 and val.data[0] in _NA_ACTIONS:
        return val.data[0]
    raise NotSupported("aggregate() with this na.action =")


ENTRIES = {"aggregate": aggregate}
