"""aggregate() (design/rill.md §4), in rill-more: imported at its first call.  What it returns, prints and refuses
is R 4.5.3's (rill-tests/df/test_11.R), not its source; its whole peak is reserved before anything is built (§8.5),
in two steps: the groups, then FUN's results.

aggregate(x, ...) dispatches on x as R's generic does, its other arguments reaching it unevaluated (eval.LAZY_DOTS):

- a formula, aggregate.formula(x, data, FUN, ..., subset, na.action = na.omit): its left side is one variable
  (which the right side doesn't repeat), or cbind() of several or `.` (data's columns not on the right), one matrix
  variable: its columns of one type, a factor as its codes, named by tag, symbol or V<i>; its right side is variables
  joined by +, :, * or - (R groups by each variable, whatever the operator), or `.` (data's columns not on the left).
  In the variables data's
  columns come before the global variables, and with na.omit (or
  na.exclude) a row missing any of them is dropped.  subset = is evaluated as a variable is and takes the rows
  before that, by any index of rows (df/test_91).  The left side's variables are aggregated by the right's.
- a data frame, aggregate.data.frame(x, by, FUN, ..., simplify = TRUE, drop = TRUE): each column is aggregated by
  `by`, a list of grouping vectors each as long as x, named by its tag or "Group.<i>".
- an atomic vector or a factor, aggregate.default: as a data frame of one column, "x".

The groups are the combinations of the grouping values present, rows with a missing grouping value left out; they
are ordered as R orders them, the first grouping vector varying fastest, each in factor()'s order (a factor's level
order; numbers by value; strings by R's collation; FALSE before TRUE), numbers that print alike (15 significant
digits) one value.  A group's grouping value is its first row's.  A factor stays a factor with all its levels.

FUN is a function, by name, as a string or as a symbol.  It is called on each column's rows of each group in turn,
columns outermost, with the extra arguments (a function of the program's own evaluates them where it uses them).  A
column's results of one value each have their common type; of k values each, they are the rows of a matrix column,
headed by the first result's names; of different lengths, or with simplify = FALSE, they are a list column (_combined;
?aggregate, rill-tests/df/test_41.R).  A string result of a builtin is reserved while it is kept, by its length.

A Date or a time difference is a column as any other, and stays one where R keeps it (_TIME_FUNS; test_94.R); dates
that print alike are one group.  x may be a list of named vectors.

Refused: a factor column with a builtin FUN other than length or paste (Rill's summaries don't give a factor R's
result yet), drop FALSE where a combination has no row, zero groups, a formula without grouping variables
(the `~ 1` form) or without response columns.
"""

import math

from . import mem
from .eval import PLAIN, Callback, LazyArg, NotSupported, RError, Shortened, _Promise, force_arg, method_call, plain_error
from .values import MISSING, NULL, Lang, MadeCall, RBuiltin, RClosure, RList, RVector, Sym, sym

# a column's results take the highest of their types
_RANK = {"logical": 0, "integer": 1, "double": 2, "complex": 3, "character": 4}
# builtins that read their arguments as language, which R's FUN(X[[i]], ...) hands them as X[[i]]: refused
_LANGUAGE = set("""rm bquote with outer %o% aggregate Exec callCC conditionCall conditionMessage curve errorCondition
    eval eval.parent invokeRestart local data signalCondition simpleCondition simpleError simpleMessage simpleWarning
    suppressPackageStartupMessages suppressWarnings warningCondition""".split())
# builtins that need a second argument: refused without extra ones
_TWO_ARGUMENTS = {"attr", "vapply"}
# builtins that look at their arguments as written, or bind columns: refused with extra ones
_ALONE = {"attr", "cbind", "cbind.data.frame", "data.frame", "delayedAssign", "evalq", "rbind", "rbind.data.frame",
          "write.csv", "write.csv2"}
# (the arguments these miss first, in R's order: apply.py looks for them as it goes, where the signature names none)
_REQUIRED = {"apply": ("FUN", "X", "MARGIN"), "lapply": ("X", "FUN"), "sapply": ("X", "FUN"),
             "vapply": ("X", "FUN", "FUN.VALUE"), "eapply": ("env", "FUN"), "Reduce": ("f", "x"), "Filter": ("f", "x"),
             "do.call": ("what", "args")}
# the arguments of FUN that R evaluates, when given, before the error that a later one is missing, in this order;
# every function not listed evaluates none (measured with an effect in each argument of the 54 functions that need more
# than one: fun-with-a-missing-argument, the-arguments-before-a-missing-one)
_BEFORE_MISSING = {
    "append": ("after",), "dbinom": ("size",), "df": ("df1",), "difftime": ("tz",), "findInterval": ("checkSorted",),
    "pbinom": ("q", "size"), "pf": ("q", "df1"), "qbinom": ("p", "size"), "qf": ("p", "df1"),
    "qqplot": ("xlab", "ylab"), "substr": ("start",), "sweep": ("MARGIN",)}
# FUNs whose error for more arguments than they take has another text or order in R, or that take them: refused with more
# than one other argument
_ODD_UNUSED = set("Reduce anyNA crossprod file interactive is.name levels prettyNum require strftime substitute tcrossprod".split())
# operators R calls with the group's values alone, where each needs another operand (R: an argument error): refused
_OPERANDS = {"!=", "$", "$<-", "%%", "%*%", "%/%", "%in%", "&", "*", "/", ":", "<", "<=", "==", ">", ">=", "[<-",
             "[[", "[[<-", "^", "names<-", "dim<-", "dimnames<-", "|"}
_NA_ACTIONS = ("na.omit", "na.exclude", "na.pass")
# FUNs that give a factor R's result: any other is refused on a factor column for now
_FACTOR_FUNS = {"length", "paste", "paste0"}
# FUNs a Date or a time difference column is given to: any other is refused on one (rill-tests/df/test_94.R)
_TIME_FUNS = {"max", "min", "range", "mean", "median", "length", "sum", "summary", "unique", "head", "tail", "sd", "var",
              "paste", "paste0", "format", "as.character", "as.numeric", "rev", "sort", "diff", "quantile", "is.na",
              "class", "months", "weekdays", "list", "identity", "c", "anyNA"}
# a kept string's bytes per character (UCS-4, its widest storage)
STRING_CHAR_BYTES = 4
# (a result as it is kept until its column is made, the value around its elements: measured by test/rill.test.ts, §8.5)
RESULT_BYTES = 256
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
            if n == "X":
                # (taken on the way to FUN, R 4.5.3: 'formal argument "X" matched by multiple actual arguments')
                raise NotSupported("aggregate() with an argument X = for FUN")
            extra.append((n, v))
        else:
            got[formal] = v
    return got, extra


class _Path:
    """The method R reached (its frames, and the call its own errors name)."""

    def __init__(self, method, head, depth=0):
        self.method = method      # "aggregate.data.frame", "aggregate.default" or "aggregate.formula"
        self.head = head
        self.depth = depth        # the frames a method that passed the call on adds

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


def _framed(sess, x):
    """as.data.frame(x) of a list of named vectors."""
    from .eval import settled
    names = x.attrs["names"].data if x.attrs else ()
    if not x.data or len(names) != len(x.data) or not all(names) or not all(isinstance(v, RVector) for v in x.data):
        raise NotSupported("aggregate() of a list without a name for each vector")
    if sess.has_shown("as.data.frame"):
        raise NotSupported("aggregate() of a list with an as.data.frame() method of the program's own")
    call = Lang(sym("as.data.frame"), [(None, sym("x"))])
    try:
        return settled(sess._apply(sess.function("as.data.frame", None), call, [("x", x)]))
    except RError:
        # (vectors of lengths that don't fit: R's error names the call of its own code)
        raise NotSupported("aggregate() of a list that isn't a data frame's columns")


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
        from .frames import nrow_of
        path = _Path("aggregate.data.frame", Lang(sym("aggregate.data.frame"), call.args))
        return _data_frame(sess, call, x, path, list(x.attrs["names"].data), list(x.data), nrow_of(x), got, extra)
    f = _factors()
    if type(x) is RList and set(x.attrs or ()) <= {"names"}:
        # (aggregate.default: as.data.frame(x), its columns' names made syntactic)
        x = _framed(sess, x)
        got, extra = _matched(call, rest, _sig("x", "by", "FUN", "...", "simplify", "drop"), "aggregate.data.frame")
        from .frames import nrow_of
        return _data_frame(sess, call, x, _Path("aggregate.default", PLAIN), list(x.attrs["names"].data), list(x.data),
                           nrow_of(x), got, extra)
    from .dates import is_time_column
    if isinstance(x, RVector) and (not x.attrs or set(x.attrs) == {"names"} or f.is_factor(x) or is_time_column(x)):
        # (aggregate.default: as aggregate.data.frame of x as one column, x's names dropped)
        got, extra = _matched(call, rest, _sig("x", "by", "FUN", "...", "simplify", "drop"), "aggregate.data.frame")
        head = PLAIN
        attrs = {k: a for k, a in x.attrs.items() if k != "names"} if x.attrs else None
        col = RVector(x.type, x.data, attrs or None)
        return _data_frame(sess, call, x, _Path("aggregate.default", head), ["x"], [col], len(x.data), got, extra)
    raise NotSupported("aggregate() of this kind of value")


# ---------------------------------------------------------------- FUN

def _fun(sess, path, v, forced=MISSING):
    """The name of the builtin FUN stands for, or a function of the program's own (forced: FUN's value when the caller has already forced it, so it isn't
    evaluated twice)."""
    name = _fun_name(sess, path, v, forced)
    if name == "eigen":
        # (its result is a list of two, which Rill's aggregate() can't show yet; an error as soon as FUN is known,
        # before any other argument is evaluated; #3593)
        raise RError("object 'eigen' not found (R has it: aggregate(FUN = eigen) is not implemented in Sagebrush yet)")
    return name


def _fun_name(sess, path, v, forced):
    from .errors import _later
    if v is MISSING:
        raise _error('argument "FUN" is missing, with no default', path.head, path.frames("match.fun"))
    val = force_arg(sess, v) if forced is MISSING else forced
    text = isinstance(val, RVector) and val.type == "character" and len(val.data) == 1
    if isinstance(val, (RBuiltin, RClosure)):
        target = val
    else:
        if text or isinstance(val, Sym):
            # (a string or a symbol names the function; a missing string is the name NA)
            name = val.name if isinstance(val, Sym) else "NA" if val.data[0] is None else val.data[0]
        elif path.method == "aggregate.formula":
            # (any other value with a formula: the program's global function FUN, if it has one: fun-is-a-global-FUN)
            name = "FUN"
        elif isinstance(v, LazyArg) and isinstance(v.expr, Sym):
            # (a variable that isn't a function: the function of the variable's name, after mean <- 3 still mean)
            name = v.expr.name
        else:
            raise _error("'%s' is not a function, character or symbol" % _value_text(v, val),
                         PLAIN, path.frames("match.fun"))
        if not name:
            raise _error("invalid first argument", PLAIN, path.frames("match.fun", "get"))
        # (with a data frame a binding where the call is comes first: after mean <- sum, "mean" is sum)
        target = _bound_function(sess, name) if path.method == "aggregate.data.frame" else _own_or_global(sess, name)
        if target is None and name == "force":
            target = RBuiltin("identity")
        if target is None:
            if name == "eigen":
                # (refused where track/r, which lacked eigen, refused it; _fun's error is for eigen given as a function)
                raise NotSupported('aggregate(FUN = "eigen")%s' % (
                    "" if path.method == "aggregate.data.frame" else " through the default or formula method"))
            if name not in sess.builtins:
                if _later(name):
                    raise NotSupported('aggregate(FUN = "%s")' % name)
                raise _error("object '%s' of mode 'function' was not found" % name, PLAIN,
                             path.frames("match.fun", "get"))
            target = RBuiltin(name)
    if _is_force(target):
        # (its groups' values are identity's)
        target = RBuiltin("identity")
    if isinstance(target, RClosure):
        return target
    if target.name in _LANGUAGE or target.name in _OPERANDS:
        raise NotSupported("aggregate(FUN = %s)" % target.name)
    return target.name


def _value_text(v, val):
    """FUN's argument as its error shows it."""
    from . import fmt
    text = fmt.deparse_constant(val) if isinstance(val, RVector) else None
    if text is None:
        raise NotSupported("aggregate(FUN =) of this kind of value")
    return text


# FUN = "mean" with a vector or a formula, where the program has a global function of that name too: R's own function
# is called for every name of base and stats Rill has and for _OWN_TOO, the global one for _GLOBAL_FIRST (group/test_6
# own-functions-first*, global-functions-first).  Any other name both have is refused.
_OWN_TOO = frozenset("head modifyList str tail".split())
_GLOBAL_FIRST = frozenset("""? combn data demo dev.off example find graphics.off help help.search help.start
    nclass.Sturges read.csv stack unstack""".split())


def _own_or_global(sess, name):
    """The function FUN's name stands for with a vector or a formula, None for Rill's own of that name or for none: the
    global variables are looked through, never the caller's."""
    from .r_names import NAMES, PACKAGES
    own = name in sess.builtins
    if name == "force" or own and (name in PACKAGES["base"] or name in PACKAGES["stats"] or name in _OWN_TOO):
        return None
    if not own and name in NAMES:
        raise NotSupported('aggregate(FUN = "%s") through the default or formula method' % name)
    target = _bound_function(sess, name, global_only=True)
    if target is not None and own and name not in _GLOBAL_FIRST:
        raise NotSupported('aggregate(FUN = "%s") through the default or formula method' % name)
    return target


def _is_force(v):
    """Whether v is force (base.py), under any name: what it gives is what identity gives."""
    from .base import FORCE
    from .values import RClosure
    return isinstance(v, RClosure) and v.definition is FORCE.definition


def _bound_function(sess, name, global_only=False):
    """The function bound to name where the call is, data's variables first, then the frames
    outwards, bindings that aren't functions left out, or None; global_only: among the global
    variables only."""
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


def _flag(sess, v, wrong, empty=False, missing=False):
    """drop's or simplify's value, True when not given; wrong: the message for another type (flags-of-other-values);
    empty: a string vector or list of no length has the message of any other value without one (drop-of-no-length);
    missing: None for a missing value or none, whose error depends on what is asked next (simplify: _combined)."""
    if v is MISSING:
        return True
    val = force_arg(sess, v)
    if empty and isinstance(val, (RVector, RList)) and not val.data and "class" not in (val.attrs or ()):
        raise _error("missing value where TRUE/FALSE needed", PLAIN, None)
    if val is NULL or isinstance(val, RList) or isinstance(val, RVector) and val.type == "character":
        raise _error(wrong, PLAIN, None)
    if not isinstance(val, RVector) or val.type not in _RANK or "class" in (val.attrs or ()):
        raise NotSupported("aggregate() with this value of simplify = or drop =")
    if len(val.data) > 1:
        raise _error("'length = %d' in coercion to 'logical(1)'" % len(val.data), PLAIN, None)
    if not val.data or val.data[0] is None or val.data[0] != val.data[0]:
        if missing:
            return None
        raise _error("missing value where TRUE/FALSE needed", PLAIN, None)
    return bool(val.data[0])


# ---------------------------------------------------------------- aggregate.data.frame

def _data_frame(sess, call, x, path, xnames, xcols, n, got, extra):
    from .formula import is_formula
    name = _fun(sess, path, got.get("FUN", MISSING))
    by = got.get("by", MISSING)
    if by is MISSING:
        raise _error('argument "by" is missing, with no default', path.head, path.frames())
    by = force_arg(sess, by)
    if path.method == "aggregate.data.frame" and is_formula(by):
        # (as with the formula first, x its data; FUN, found already, is evaluated before it: df/test_11
        # aggregate-by-formula-fun-matched-first; simplify and drop aren't evaluated: by-a-formula-flags-not-read)
        place = next((j + 1 for j, (k, _) in enumerate(extra) if k == "subset"), 0)
        return _formula_method(sess, call, by, [("data", x), ("FUN", name if isinstance(name, RClosure) else RBuiltin(name))]
                               + [(k, v) for k, v in got.items() if k not in ("by", "FUN", "simplify", "drop")] + extra, 1, place)
    if is_formula(by):
        raise NotSupported("aggregate() of a vector by a formula")
    if not n:
        # (before by is looked at: numeric(0) by 3 has this error too)
        raise _error("no rows to aggregate", path.head, path.frames())
    if not isinstance(by, RList):
        raise _error("'by' must be a list", path.head, path.frames())
    names = by.attrs.get("names") if by.attrs else None
    keys = []
    for j, v in enumerate(by.data):
        tag = names.data[j] if names is not None else None
        if names is not None and tag is None:
            raise NotSupported("aggregate() whose 'by' has a name that is NA")
        keys.append((tag if tag else "Group.%d" % (j + 1), v))
    if not keys:
        raise NotSupported("aggregate() with an empty 'by'")
    for _, v in keys:
        if not isinstance(v, RVector) or len(v.data) != n:
            if isinstance(v, RVector) or v is NULL:
                raise _error("arguments must have same length", path.head, path.frames())
            raise NotSupported("aggregate() by this kind of value")
    return _aggregate(sess, path, name, xnames, xcols, keys, extra, n, got)


def _check_column(v, what, times=False):
    """times: a Date or a time difference too."""
    from .dates import is_time_column
    f = _factors()
    if times and is_time_column(v):
        return
    if not isinstance(v, RVector) or v.type == "complex" or (v.attrs and not f.is_factor(v)
                                                              and set(v.attrs) != {"names"}):
        raise NotSupported("aggregate() of %s of this kind" % what)


def _key_strings(v):
    """A double grouping vector's values as factor() reads them: as strings (15 significant digits), NaN as
    missing; a Date's as the day it prints."""
    from .base import coerce_elt
    from .dates import as_character, is_time
    if is_time(v) and v.attrs["class"].data == ["Date"]:
        if any(e is not None and e - e != 0 for e in v.data):
            raise NotSupported("aggregate() by a date that isn't finite")
        return as_character(v).data
    return [None if e is None or e != e else coerce_elt(e, "double", "character") for e in v.data]


def _codes(v, skey):
    """A grouping vector's 0-based rank of each row's value among its distinct values in factor()'s order, None
    where it is missing; and a factor's number of levels, None for another."""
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
    return [None if s is None else at[s] for s in strs], None


def _groups(keys, n, held=0):
    """The groups, in R's order (the first grouping vector varying fastest): the rows sorted by group, each group's
    in their order, where each group starts (and the last ends) among them, and how many combinations of the
    vectors' values (a factor's levels) there are."""
    from .collate import Sorting
    # (read once, to size their collation keys)
    strings = (s for _, v in keys if v.type == "character" and not _factors().is_factor(v) for s in v.data
               if s is not None)
    k = len(keys)
    doubles = sum(1 for _, v in keys if v.type == "double")
    # (each row's key while one vector is sorted by; the rows sorted and where the groups start, an index each;
    # each vector's codes, a double's values as strings, and its tables of distinct values)
    with Sorting(lambda extra: mem.reserve(n, "double", (2 * n, "integer"), (n * k, "integer"),
                                           (n * doubles, "character"),
                                           extra_bytes=n * k * TABLE_ROW_BYTES + held + extra), strings) as skey:
        codes, levels = zip(*[_codes(v, skey) for _, v in keys])
        rows = [i for i in range(n) if all(c[i] is not None for c in codes)]
        # (sorted by one vector after another, each sort keeping the order of equal rows: the last decides first)
        for c in codes:
            rows.sort(key=c.__getitem__)
        starts = [j for j in range(len(rows)) if not j or any(c[rows[j]] != c[rows[j - 1]] for c in codes)]
        starts.append(len(rows))
        # (the values of the rows kept: drop-false-without-an-empty-group's last)
        cells = math.prod(k if k is not None else len({c[i] for i in rows}) for c, k in zip(codes, levels))
        return rows, starts, cells


# (the frames FUN runs under, R 4.5.3: sys.nframe() in it is 6 for a data frame, 7 for a vector or a formula)
_DEPTH = {"aggregate.data.frame": 5, "aggregate.default": 6, "aggregate.formula": 6}


def _aggregate(sess, path, name, *rest):
    """aggregate.data.frame()'s value; with a function of the program's own, a Callback that gives it."""
    steps = _steps(sess, path, name, *rest)
    if isinstance(name, RClosure):
        between = () if path.method == "aggregate.data.frame" else (path.method,)
        callback = Callback(None, frame_call=PLAIN, frame_names=(
            "aggregate", *between, "aggregate.data.frame", "lapply", "FUN", "lapply"), depth=_DEPTH[path.method] + path.depth)
        callback.steps = steps
        return callback
    try:
        next(steps)
    except StopIteration as end:
        return end.value
    raise AssertionError("aggregate() of a builtin called a function")


# the generics R calls on a Date's or a time difference's grouping vector and column, whose method of the program's own it
# finds (measured with a method for each of 47 generics: a-method-of-its-own-*; R has its own as.character.Date,
# format.Date, `[.Date`, mean.Date, ..., which come first there), and those the functions named call on a column
_GROUP_GENERICS = ("unique", "as.character", "as.vector", "length", "names", "dim", "is.na")
_COLUMN_GENERICS = ("length", "names", "dim", "is.na", "split")
_CALLED_BY = {"range": ("min", "max"), "anyNA": ("is.na",), "paste": ("as.character", "as.vector"),
              "paste0": ("as.character", "as.vector"), "as.character": ("as.vector",),
              **dict.fromkeys(("sd", "as.numeric", "sort"), ("as.double", "as.numeric", "as.vector")),
              **dict.fromkeys(("median", "quantile"), ("sort", "anyNA", "as.double", "as.numeric", "as.vector"))}
_FIRST_IN_R = {"Date": ("as.character", "split", "months", "weekdays"), "difftime": ("as.double",)}


def _refuse_time_methods(sess, name, xcols, keys):
    """Refuse methods of the program's own that R's aggregate() finds for a Date or a time difference: only one among
    the global variables, for R's code doesn't see the caller's."""
    from .dates import is_time
    fun = () if isinstance(name, RClosure) else (name, *_CALLED_BY.get(name, ()))
    for values, generics in ((keys, _GROUP_GENERICS), (xcols, _COLUMN_GENERICS + fun)):
        for v in values:
            if not is_time(v):
                continue
            for c in v.attrs["class"].data:
                for g in generics:
                    if g not in _FIRST_IN_R.get(c, ()) and g not in ("mean", "format", "summary", "diff", "c") and \
                            _bound_function(sess, "%s.%s" % (g, c), global_only=True) is not None:
                        raise NotSupported("aggregate() of a %s with the program's own %s.%s()" % (c, g, c))


def _steps(sess, path, name, xnames, xcols, keys, extra, n, flags, held=0):
    """flags: drop and simplify where given, drop evaluated before FUN's extra arguments, simplify after the first
    variable's results (flags-order); held: the bytes of the caller's copies of the variables, kept until the result is
    made."""
    from .framecol import frame_of
    from .frames import _auto_rows, class_last, make_df
    for col in xcols:
        _check_column(col, "a column", isinstance(name, RClosure) or name in _TIME_FUNS and "names" not in (col.attrs or ()))
    for _, v in keys:
        _check_column(v, "a grouping vector", True)
    _refuse_time_methods(sess, name, xcols, [v for _, v in keys])
    # (not asked for without a variable to aggregate: flags-without-columns)
    drop = not xcols or _flag(sess, flags.get("drop", MISSING), "invalid argument type", True)
    rows, starts, cells = _groups(keys, n, held)
    g = len(starts) - 1
    if not drop and cells != g:
        # (without one the result is the same either way: drop-false-without-an-empty-group)
        raise NotSupported("aggregate(drop = FALSE) where a combination of the grouping values has no row")
    if not g:
        raise NotSupported("aggregate() with no group")
    m = len(xcols)
    widest = max((c.type for c in xcols), key=mem.ELEMENT_BYTES.get, default="logical")
    # (the rows sorted by group and where the groups start, still held; one group's rows of a column at a time; each
    # result's value (at most a string) and type, and its cell in the column they make, a copy if it is coerced; the
    # grouping columns)
    with mem.reserve(g * m, "character", (g * m, "double"), (3 * g * m, "list"), (2 * n, "integer"),
                     (n, widest), *[(n, "character")] * any(c.attrs and "names" in c.attrs for c in xcols),
                     *[(g, v.type) for _, v in keys], extra_bytes=held + g * m * RESULT_BYTES):
        out = []
        for _, v in keys:
            attrs = {a: w for a, w in (v.attrs or {}).items() if a != "names"} or None
            out.append(RVector(v.type, [v.data[rows[starts[j]]] for j in range(g)], attrs))
        def simplified():
            return _flag(sess, flags.get("simplify", MISSING), "invalid 'x' type in 'x && y'", missing=True)
        if isinstance(name, RClosure):
            results = yield from _own_results(sess, name, xcols, rows, starts, extra, simplified)
        else:
            results = _apply_fun(sess, path, name, xcols, rows, starts, extra, simplified)
        sess.visible = True
        df = class_last(make_df(out + results, [t for t, _ in keys] + xnames, _auto_rows(g)))
        return frame_of(df.data, df.attrs)


def _own_results(sess, fun, xcols, rows, starts, extra, simplified):
    """fun, a function of the program's own, called on each column's rows of each group; each column's values combined."""
    from .apply import FUN_ARGS, FUN_CALL, _invoke
    extra = [(tag, sess._argument(v.expr) if isinstance(v, LazyArg) else v) for tag, v in extra]
    columns = []
    # (every value is kept until the last one: long-values-of-its-own; one the values share, once)
    with mem.Held() as held:
        seen = set()
        for col in xcols:
            attrs = {a: w for a, w in (col.attrs or {}).items() if a != "names"}
            names = col.attrs.get("names") if col.attrs else None
            values = []
            for j in range(len(starts) - 1):
                at = rows[starts[j]:starts[j + 1]]
                own = dict(attrs, names=RVector("character", [names.data[i] for i in at])) if names is not None else attrs
                part = RVector(col.type, [col.data[i] for i in at], own or None)
                v = yield _invoke(fun, [(None, part)], extra, FUN_CALL, FUN_ARGS)
                size = _kept_bytes(v, seen)
                if size:
                    held.add(mem.reserve(0, "list", extra_bytes=size))
                values.append(v)
            if not columns:
                simplify = simplified()
            columns.append(_combined(sess, values, simplify))
        return columns


def _kept_bytes(v, seen):
    """The bytes a value of FUN's holds beyond RESULT_BYTES, its elements', attributes' and strings'; seen: the lists
    of elements counted before, all still kept."""
    if type(v) is RVector and len(v.data) == 1 and not v.attrs and v.type != "character":
        return 0
    total, todo = 0, [v]
    while todo:
        x = todo.pop()
        if not isinstance(x, (RVector, RList)) or id(x.data) in seen:
            continue
        seen.add(id(x.data))
        if isinstance(x, RList):
            total += len(x.data) * mem.PART_BYTES
            todo += x.data
        else:
            total += len(x.data) * mem.ELEMENT_BYTES.get(x.type, 8)
            if x.type == "character":
                total += STRING_CHAR_BYTES * sum(len(e) for e in x.data if e is not None and len(e) > 16)
        if x.attrs:
            todo += x.attrs.values()
    return total


def _combined(sess, values, simplify):
    """A column of FUN's values, one for each group (R 4.5.3): a vector of single values, as unlist() makes it; a matrix
    whose rows are values of one length; else, and with simplify FALSE, a list column."""
    from .base import coerce_elt
    from .dates import is_time
    if any(v is not NULL and type(v) not in (RVector, RList) for v in values):
        raise NotSupported("aggregate() whose FUN returns this kind of value")
    if any(getattr(v, "attrs", None) and "class" in v.attrs for v in values) and (
            sess.has_shown("length") or sess.has_shown("names")):
        # (R asks these methods for the values' lengths and the matrix's headings)
        raise NotSupported("aggregate() whose FUN returns values of a class with a length() or names() method")
    lengths = {0 if v is NULL else len(v) for v in values}
    if simplify is None and len(lengths) == 1:
        # (asked only of values of one length: simplify-missing)
        raise _error("missing value where TRUE/FALSE needed", PLAIN, None)
    k = lengths.pop() if len(lengths) == 1 else 0
    if not simplify or not k:
        return RList(list(values))
    lists = [isinstance(v, RList) for v in values]
    own = {tuple(v.attrs["class"].data) if v.attrs and "class" in v.attrs else None for v in values}
    classed = len(own) == 1 and None not in own
    if classed and ("noquote" in next(iter(own)) or sess.has_shown("c")):
        # (R joins values of one class by c()'s method for it, which keeps the class)
        raise NotSupported("aggregate() whose FUN returns values of this class")
    if any(lists):
        if k > 1 or not all(lists):
            raise NotSupported("aggregate() whose FUN returns lists of several values")
        # (c() keeps the names of lists of one class, a data frame's too)
        heads = [_value_names(v) for v in values] if classed else [None]
        if any(h is not None for h in heads) and (None in heads or any(h[0] is None for h in heads)):
            raise NotSupported("aggregate() whose FUN returns lists some of which have names")
        return RList([v.data[0] for v in values],
                     None if heads[0] is None else {"names": RVector("character", [h[0] for h in heads])})
    f = _factors()
    kinds = {"factor" if f.is_factor(v) else tuple(v.attrs["class"].data) if is_time(v) else None for v in values}
    if any(v.type not in _RANK for v in values):
        raise NotSupported("aggregate() whose FUN returns this kind of value")
    if len(kinds) > 1 or "factor" in kinds and k > 1:
        raise NotSupported("aggregate() whose FUN returns factors or dates of this kind")
    t = max((v.type for v in values), key=_RANK.get)
    kind = kinds.pop()
    if k == 1:
        if kind == "factor":
            if any(v.attrs["class"].data != ["factor"] for v in values):
                raise NotSupported("aggregate() whose FUN returns ordered factors")
            levels = list(dict.fromkeys(e for v in values for e in f.levels_of(v)))
            code = {e: i + 1 for i, e in enumerate(levels)}
            return RVector("integer", [None if v.data[0] is None else code[f.levels_of(v)[v.data[0] - 1]] for v in values],
                           {"levels": RVector("character", levels), "class": RVector("character", ["factor"])})
        attrs = None
        if kind is not None:
            attrs = {a: w for a, w in values[0].attrs.items() if a in ("units", "class", "tzone")}
            if any(a not in ("class", "names", "units") for v in values for a in v.attrs) or \
                    len({tuple(v.attrs["units"].data) for v in values if "units" in v.attrs}) > 1:
                raise NotSupported("aggregate() whose FUN returns times of this kind")
        return RVector(t, [coerce_elt(v.data[0], v.type, t) for v in values], attrs)
    attrs = {"dim": RVector("integer", [len(values), k])}
    heads = _value_names(values[0])
    if heads is not None:
        if None in heads:
            raise NotSupported("aggregate() whose FUN returns values with a missing name")
        attrs["dimnames"] = RList([NULL, RVector("character", list(heads))])
    with mem.reserve(len(values) * k, t):
        return RVector(t, [coerce_elt(v.data[j], v.type, t) for j in range(k) for v in values], attrs)


def _value_names(v):
    """names(v)'s strings, those of an array of one dimension its dimnames', or None."""
    attrs = v.attrs or {}
    if "dim" in attrs:
        dn = attrs.get("dimnames")
        return None if len(attrs["dim"].data) != 1 or dn is None or dn.data[0] is NULL else dn.data[0].data
    return attrs["names"].data if "names" in attrs else None


def _apply_fun(sess, path, name, xcols, rows, starts, extra, simplified):
    """FUN on each column's rows of each group; each column's results combined.  simplified() is called after the
    first column, of cbind() or `.` too (simplify-after-the-first-column)."""
    from .args import Closure, check_required, match
    from .callfns import Unused
    if not xcols:
        # (FUN isn't called, nor its arguments looked at: flags-without-columns)
        return []
    if name in _TWO_ARGUMENTS and not extra:
        raise NotSupported("aggregate(FUN = %s) without its other arguments" % name)
    if name in _ALONE and extra:
        raise NotSupported("aggregate(FUN = %s) with other arguments" % name)
    f = sess.function(name, None)
    sig = sess.formals.get(name)
    if name in _REQUIRED:
        sig = Closure(*sig.formals, required=_REQUIRED[name])
    xi = Lang(sym("[["), [(None, sym("X")), (None, sym("i"))])
    fun_call = Lang(sym("FUN"), [(None, xi), (None, sym("..."))])
    as_call = MadeCall(sym(name), fun_call.args)
    runs, given = range(len(extra)) if name != "warning" else (), ()
    early = False
    if sig is not None and name != "warning":
        # (before an error in the arguments' names or number R evaluates those without a place alone, or, for a function
        # not written in R, all: fun-with-arguments-too-many)
        try:
            given = match(Lang(sym(name), [(None, xi)] + extra), sig, name)
        except Unused as err:
            if name in _ODD_UNUSED and len(extra) > 1:
                raise NotSupported("aggregate(FUN = %s) with these arguments" % name)
            if name not in ("log", "round", "signif"):
                # (those three aren't written in R, and all their arguments run)
                runs = [i - 1 for i in err.unused if i]
        except RError:
            if name in _ODD_UNUSED and len(extra) > 1:
                raise NotSupported("aggregate(FUN = %s) with these arguments" % name)
            if isinstance(sig, Closure) and name not in ("log", "round", "signif"):
                runs = ()
        else:
            early = any(r not in given for r in getattr(sig, "required", ()))
            if early:
                try:
                    runs = _missing(sess, name, sig, given, "factor" if _factors().is_factor(xcols[0]) else xcols[0].type, starts[1] - starts[0], xcols[0].data[rows[0]])
                except RError as err:
                    if err.call is None and not getattr(err, "callless", False):
                        err.call = fun_call
                        err.frames = [Shortened("aggregate ... aggregate.data.frame"), "lapply", "FUN", "lapply", "FUN"]
                    raise
            else:
                from .eval import READ_ORDER, _argument_order
                first = [j - 1 for j in _argument_order(name, sig, given, len(given)) if j]
                if name in READ_ORDER:
                    # (what falls to its `...` is never read)
                    read = sorted(first)
                    extra, runs = [extra[j] for j in read], [read.index(j) for j in first]
                else:
                    runs = first + [j for j in runs if j not in first]
    for i in runs:
        extra[i] = v = (extra[i][0], force_arg(sess, extra[i][1]))
        if early and not (isinstance(v[1], RVector) and len(v[1].data) == 1 and not v[1].attrs and
                          (name != "sweep" or v[1].type in ("integer", "double"))):
            # (R may look at its value before it misses the other one)
            raise NotSupported("aggregate(FUN = %s) without all its arguments" % name)
        if name == "substr" and given and "stop" not in given and getattr(extra[i][1], "type", None) == "character":
            # (it makes the start a number before the error: the-arguments-before-a-missing-one)
            _whole(sess, extra[i][1], fun_call)
    plan = None
    if sig is not None:
        probe = Lang(sym(name), [(None, xi)] + [(n, v) for n, v in extra])
        try:
            plan = match(probe, sig, name)
        except RError as err:
            err.call = fun_call
            err.frames = path.frames("lapply", "FUN", "lapply")
            raise
        try:
            # (as FUN's own call would, from inside it, a function written in R: fun-without-its-other-arguments)
            check_required(probe, sig, plan)
        except RError as err:
            err.call = method_call(fun_call, "merge.default") if name == "merge" else fun_call
            err.frames = [Shortened("aggregate ... aggregate.data.frame"), "lapply", "FUN", "lapply", "FUN"]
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
    if name in ("print", "format", "summary") and sess.has_shown(name):
        from .s3 import refuse_fun
        refuse_fun(sess, "aggregate", name, xcols)
    held = []
    try:
        return _results(sess, path, name, f, plan, fun_call, as_call, xcols, rows, starts, extra, held, simplified)
    finally:
        for r in reversed(held):
            r.__exit__(None, None, None)


def _whole(sess, v, call):
    """A value's first element as a whole number or None, with R's warning."""
    from .base import _integer_scalar
    n, warning = _integer_scalar(v)
    if warning:
        sess.warn(warning, call)
    return n


def _missing(sess, name, sig, given, kind, size, first):
    """The places in extra of the arguments R evaluates, in order, before its error that FUN lacks an argument, called
    with the first group's size values of type kind, the first of them first; given: the formal of each argument
    of the call."""
    absent = next(r for r in sig.required if r not in given)
    runs = _BEFORE_MISSING.get(name, ())
    refused = False
    if name in ("arrows", "segments"):
        if "x1" not in given and "y1" not in given:
            raise RError("one of 'x1' and 'y1' must be given")
        refused = any(k in given for k in ("length", "angle", "code"))
    elif name == "gl":
        # (R looks at its number of levels first: gl-without-its-second-argument)
        if kind == "factor":
            raise NotSupported("aggregate(FUN = gl) of a factor")
        if size > 1:
            sess.warn("first element used of 'length.out' argument", PLAIN)
        n = _whole(sess, RVector(kind, [first]), PLAIN)
        if n is None or n < 0:
            raise plain_error("argument must be coercible to non-negative integer")
    elif name == "difftime":
        # (it reads a string as a time first)
        refused = kind not in ("integer", "double")
    elif name == "sweep":
        refused = absent != "MARGIN" and "check.margin" in given
    elif name in ("rect", "regmatches<-"):
        refused = len(given) > 1
    elif name in ("Filter", "units<-", "vapply"):
        if name == "Filter" and kind != "character":
            raise plain_error("'X[[i]]' is not a function, character or symbol")
        if name == "units<-" and kind in ("integer", "double"):
            raise plain_error("no applicable method for 'units<-' applied to an object of class \"c('%s', 'numeric')\"" % kind)
        refused = True
    if refused:
        raise NotSupported("aggregate(FUN = %s) without all its arguments" % name)
    order = [given.index(k) for k in runs if k in given
             and (k not in sig.required or sig.required.index(k) < sig.required.index(absent))]
    return [i - 1 for i in order if i]


def _results(sess, path, name, f, plan, fun_call, as_call, xcols, rows, starts, extra, held, simplified):
    from .dates import is_time
    from .eval import _named, settled
    if name == "warning":
        from .warnings import warning
        parent = PLAIN
    columns, counted = [], set()
    for col in xcols:
        attrs = {a: w for a, w in (col.attrs or {}).items() if a != "names"} or None
        # (a formula's one response keeps its names: names-of-the-response-for-fun)
        names = col.attrs.get("names") if col.attrs else None
        values = []
        for j in range(len(starts) - 1):
            at = rows[starts[j]:starts[j + 1]]
            own = dict(attrs or {}, names=RVector("character", [names.data[i] for i in at])) if names is not None else attrs
            part = RVector(col.type, [col.data[i] for i in at], own)
            at = None
            if extra and name in ("max", "min", "range") and is_time(col) and all(e is None for e in part.data):
                # (R's warning names the call of its own code, max.default(): not modelled)
                raise NotSupported("aggregate(FUN = %s) of a group without a date" % name)
            actual = _named([(None, part)] + extra, plan)
            seen = len(sess.warnings)
            try:
                if name == "warning":
                    r = warning(sess, as_call, actual, parent=parent)
                else:
                    r = settled(sess._apply(f, as_call, actual))
            except RError as err:
                if name == "stop":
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
            if isinstance(r, Callback):
                raise NotSupported("aggregate(FUN = %s)" % name)
            # (it is kept until the column is made: long-values-of-a-builtin)
            size = _kept_bytes(r, counted)
            if size:
                kept = mem.reserve(0, "list", extra_bytes=size)
                kept.__enter__()
                held.append(kept)
            values.append(r)
        if not columns:
            simplify = simplified()
        columns.append(_combined(sess, values, simplify))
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
    """A formula term's identity, for leaving out a term given twice: a call by its function and arguments (names and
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


def _names(e):
    """Every name in e, those of the functions it calls too."""
    out, todo = set(), [e]
    while todo:
        x = todo.pop()
        if isinstance(x, Sym):
            out.add(x.name)
        elif isinstance(x, Lang):
            if isinstance(x.fn, Sym) and x.fn.name == "function":
                raise NotSupported("aggregate() of `.` beside a function written in the formula")
            todo.append(x.fn)
            todo += [a for _, a in x.args]
    return out


class _Label:
    """An argument's or formal's name, in a term's key."""
    __slots__ = ("name",)

    def __init__(self, name):
        self.name = name


def _constant_key(x, t):
    """A constant in a term's key (df/test_11 agg-formula-term-constants): a number by its value whether logical, integer or double (TRUE,
    1L and 1 are one); a logical, integer or double NA, or NaN, equal to nothing, itself included; a string's NA
    equal only to itself."""
    if t in ("logical", "integer", "double"):
        # (a numeric NA or NaN is unequal even to itself: is.na(g + NaN) twice is two terms, the second .1)
        if x is None or x != x:
            return object()
        return ("number", float(x))
    return (t, x)


def _label(e):
    """A variable's name: a symbol's own, `value total` without backticks; any other expression as deparsed in lines
    of 500 characters, these and a `{`'s joined by blanks (long-terms-as-names)."""
    if isinstance(e, Sym):
        return e.name
    from .deparse import deparse_lines
    return " ".join(deparse_lines(e, cutoff=500))


def _all_columns(lhs, rhs, columns):
    """Whether a formula's variables are all columns of data, by their names alone: then the environment it was made in,
    where R looks for the others, makes no difference, as in f <- function(d) aggregate(x ~ g, d, mean)."""
    if columns is None:
        return False
    if isinstance(lhs, Lang) and isinstance(lhs.fn, Sym) and lhs.fn.name == "cbind":
        parts = [e for _, e in lhs.args]
    else:
        parts = [lhs]
    todo = [rhs]
    while todo:
        e = todo.pop()
        if isinstance(e, Lang) and isinstance(e.fn, Sym) and e.fn.name in ("+", ":", "*") and len(e.args) == 2:
            todo += [a for _, a in e.args]
        else:
            parts.append(e)
    return all(isinstance(e, Sym) and (e.name in columns or e.name == ".") for e in parts)


# (the functions subset = may call where the formula's environment isn't at hand, unless the program has its own)
_OPERATORS = set("( ! & | == != < <= > >= + - * / ^ %% %/% %in% :".split())
_PLAIN_CALLS = _OPERATORS | set("""c is.na is.element abs nchar startsWith endsWith
    grepl which seq_len seq_along""".split())


def _builtin(sess, name):
    own = _bound_function(sess, name)
    return own is None or isinstance(own, RBuiltin) and own.name == name


def _of_columns(sess, x, chosen, columns):
    """Whether subset = reads data's columns, constants and R's own functions alone: then where it is evaluated makes
    no difference (as _all_columns)."""
    from .formula import LEXICAL_ENV
    if chosen is MISSING or not isinstance(chosen, LazyArg):
        return True
    # (a function's own c() isn't seen from here; its own `>` is left aside)
    calls = _OPERATORS if x.attrs.get(".Environment") is LEXICAL_ENV else _PLAIN_CALLS
    todo = [chosen.expr]
    while todo:
        e = todo.pop()
        if isinstance(e, Sym):
            if columns is None or e.name not in columns:
                return False
        elif isinstance(e, Lang):
            if not isinstance(e.fn, Sym) or e.fn.name not in calls or not _builtin(sess, e.fn.name):
                return False
            todo += [a for _, a in e.args]
        elif not isinstance(e, RVector):
            return False
    return True


def _chosen(sess, chosen, columns, place=0):
    """The value of subset =, evaluated among data's columns: an index of rows (_index), or NULL for every row."""
    from .models import _eval_variable
    if chosen is MISSING:
        return NULL
    if isinstance(chosen, LazyArg):
        if place and not isinstance(chosen.expr, (RVector, _Promise)):
            # (after by = a formula subset = is read where only a constant is found: by-a-formula-and-a-subset)
            raise _error("..%d used in an incorrect context, no ... to look in" % place, PLAIN,
                         [Shortened("aggregate ... eval"), "<Anonymous>", "model.frame.default", "eval", "eval"])
        if chosen.expr is MISSING:
            return NULL
        try:
            chosen = _eval_variable(sess, chosen.expr, columns)
        except RError as err:
            err.frames = [Shortened("aggregate ... eval"), "<Anonymous>", "model.frame.default", "eval", "eval"]
            raise
    return chosen


def _index(chosen):
    """The value of subset = once it is known to be one R takes."""
    if chosen is NULL:
        return NULL
    if not isinstance(chosen, RVector) or chosen.type not in ("logical", "integer", "double", "character"):
        kind = {"complex": "complex", "list": "list"}.get(getattr(chosen, "type", None))
        if isinstance(chosen, RList):
            kind = "list"
        elif isinstance(chosen, RClosure):
            kind = "closure"
        elif isinstance(chosen, RBuiltin) and chosen.name in ("sum", "max", "min", "length", "c", "range"):
            kind = "builtin"
        if kind is None:
            raise NotSupported("aggregate() with this subset =")
        raise _error("invalid subscript type '%s'" % kind, PLAIN,
                     [Shortened("aggregate ... eval"), "<Anonymous>", "model.frame.default"])
    if chosen.type != "logical" and "dim" in (chosen.attrs or {}):
        raise NotSupported("aggregate() with a matrix as subset =")
    return chosen


def _row_names(data, n, values):
    """What strings as subset = are looked for among, for variables of n values each, values the response's: data's own
    row names where there are n of them; without data the first names among values (subset-strings-*).  Else the number
    of rows named "1", "2", ...: n, but data's own where n is 2 (R 4.5.3)."""
    if data is NULL:
        return next((v.attrs["names"].data for v in values if v.attrs and "names" in v.attrs), n)
    from .frames import _is_auto_rows
    rows = data.attrs["row.names"]
    if _is_auto_rows(rows):
        return len(rows.data) if n == 2 else n
    return [str(r) for r in rows.data] if len(rows.data) == n else n


def _rows_taken(chosen, names, n, matrix):
    """The 0-based rows subset = takes, in its order, None for a row of NAs; names: _row_names(); matrix: the response
    is one, whose rows end at the last (subset-past-the-end-of-a-matrix)."""
    from .access import _positions
    if chosen.type == "character":
        # (row names, a part of one too where it is the only one: not taken here)
        if isinstance(names, int):
            at = [int(s) - 1 if s and len(s) < 11 and s.isascii() and s.isdigit() and s[0] != "0" else n + names
                  for s in chosen.data]
            if matrix and any(n <= i < names for i in at):
                raise _error("subscript out of bounds", PLAIN, [Shortened("aggregate ... eval"), "<Anonymous>", "model.frame.default"])
            return [i if i < min(n, names) else None for i in at]
        where = {}
        for i, s in enumerate(names):
            where.setdefault(s, i)
        for s in chosen.data:
            if s and s not in where and any(m is not None and m.startswith(s) for m in names):
                raise NotSupported("aggregate() with a part of a row's name as subset =")
        return [where.get(s) if s else None for s in chosen.data]
    wrong = None
    if chosen.type == "logical":
        if matrix and len(chosen.data) > n:
            wrong = "(subscript) logical subscript too long"
    else:
        if any(e is not None and abs(e) >= 2147483648 for e in chosen.data):
            if matrix:
                # (R warns too)
                raise NotSupported("aggregate() of several variables with a row number this large as subset =")
            # (no row's: subset-of-large-numbers)
            chosen = RVector("double", [None if e is None or e >= 2147483648 or e == -math.inf else max(e, -2147483647)
                                        for e in chosen.data])
        if matrix and any(e is not None and e >= n + 1 for e in chosen.data):
            wrong = "subscript out of bounds"
    try:
        if wrong:
            raise RError(wrong, PLAIN)
        at = _positions(RVector(chosen.type, chosen.data), RVector("logical", [None] * n), PLAIN)
    except RError as err:
        err.frames = [Shortened("aggregate ... eval"), "<Anonymous>", "model.frame.default"]
        raise
    return [i if i is not None and i < n else None for i in at]


def _made_here(sess, call, x):
    """Whether x, the call's formula, is written in the call itself, at any place and in parentheses too: its
    environment is where aggregate() is called."""
    if sess.scopes or sess.data_columns is not None:
        return False
    for _, a in call.args:
        while isinstance(a, Lang) and isinstance(a.fn, Sym) and a.fn.name == "(" and len(a.args) == 1:
            a = a.args[0][1]
        if isinstance(a, Lang) and a.args is x.args:
            return True
    return False


def _is_dot(e):
    return isinstance(e, Sym) and e.name == "."


def _formula_method(sess, call, x, rest, depth=0, place=0):
    """place: with a formula as by =, where subset = is among the arguments that go to FUN's method, from 1."""
    from .frames import is_df
    from .models import _check_environment, _columns, _eval_variable, _missing_at
    got, extra = _matched(call, rest, _sig("x", "data", "FUN", "...", "subset", "na.action", "simplify", "drop"),
                          "aggregate.formula")
    if any(n in ("b", "by") for n, _ in extra):
        raise NotSupported("aggregate() of a formula with by =")
    head = Lang(sym("aggregate.formula"), call.args)
    if len(x.args) != 2:
        raise _error("formula 'x' must have both left and right hand sides", head,
                     ["aggregate", "aggregate.formula"])
    data_arg = got.get("data", MISSING)
    try:
        data = force_arg(sess, data_arg) if data_arg is not MISSING else NULL
        if data_arg is not MISSING:
            # (a call written there is evaluated twice, R 4.5.3, and its second value is the one read: k <- 0; f <-
            # function() { k <<- k + 1; d }; aggregate(x ~ g, f(), sum) leaves k at 2)
            data = force_arg(sess, data_arg)
    except RError as err:
        if err.call is None and err.frames is None:
            # (R names a call of its own code)
            err.call = PLAIN
            err.frames = ["aggregate", "aggregate.formula", "eval", "eval"]
        raise
    if data is not NULL and not is_df(data):
        raise NotSupported("aggregate() with this data =")
    columns = _columns(data) if data is not NULL else None
    lhs, rhs = x.args[0][1], x.args[1][1]
    chosen = got.get("subset", MISSING)
    if not (_all_columns(lhs, rhs, columns) and _of_columns(sess, x, chosen, columns)) and not _made_here(sess, call, x):
        _check_environment(sess, x, "aggregate")
    label = _label
    # (terms are told apart by structure: `log(g)` the column and log(g) the call are two, and so are g > 1 and
    # g > 0.9999999999999999, printed alike)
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
    if _is_dot(lhs) or isinstance(lhs, Lang) and isinstance(lhs.fn, Sym) and lhs.fn.name == "cbind":
        # (R binds the columns of `.` by cbind() too, the one seen where the formula was made)
        from .formula import LEXICAL_ENV
        own = _bound_function(sess, "cbind")
        if own is not None and not (isinstance(own, RBuiltin) and own.name == "cbind"):
            raise NotSupported("aggregate() of a formula with a cbind() of the program's own")
        if x.attrs.get(".Environment") is LEXICAL_ENV and not _made_here(sess, call, x):
            raise NotSupported("aggregate() of a formula of several variables made in another function")
    if _is_dot(lhs):
        if columns is None or right is None:
            raise NotSupported("aggregate() of this formula with `.`")
        taken = {label(e) for e in right}
        # (the first column of a repeated name: dot-and-repeated-names)
        left = [sym(c) for c in dict.fromkeys(data.attrs["names"].data) if c not in taken]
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
        # (`.` is the columns not named on the left side, as a function neither: log(y) ~ . leaves out y and a column log)
        taken = _names(lhs)
        dnames = data.attrs["names"].data
        seen = set()
        # (y ~ . alone leaves out every y, its first the response: dot-and-the-response-repeated)
        twice = [c for c in dnames if c in seen or seen.add(c)]
        again = next((c for c in twice if c not in taken), twice[0] if twice and not isinstance(lhs, Sym) else None)
        if again is not None:
            if again in taken:
                raise NotSupported("aggregate() of a formula with `.` where a column named on the left is repeated")
            raise _error("duplicated name '%s' in data frame using '.'" % again, PLAIN,
                         [Shortened("aggregate ... eval"), "<Anonymous>", "model.frame.default"])
        right = [sym(c) for c in dnames if c not in taken]
    if not right:
        raise NotSupported("aggregate() of a formula without grouping variables")
    values = []
    first = None
    for e in left + right:
        try:
            v = _eval_variable(sess, e, columns)
        except RError as err:
            err.frames = [Shortened("aggregate ... eval"), "<Anonymous>", "model.frame.default", "eval", "eval"]
            raise
        _check_column(v, "a variable", True)
        values.append(v)
    # (R evaluates it after the variables, then na.action, and before it compares their lengths: subset-is-evaluated-once)
    chosen = _chosen(sess, chosen, columns, place)
    action = _na_action(sess, got.get("na.action", MISSING))
    if matrix and len({len(v.data) for v in values[:len(left)]}) > 1:
        # (cbind() repeats the shorter ones: cbind(y, 1))
        raise NotSupported("aggregate() of a cbind() of variables of different lengths")
    for e, v in zip(left + right, values):
        if first is None:
            first = len(v.data)
        elif len(v.data) != first:
            raise _error("variable lengths differ (found for '%s')" % label(e), PLAIN,
                         [Shortened("aggregate ... aggregate.formula"), "eval", "eval", "<Anonymous>", "model.frame.default"])
    n = first
    m = len(left)
    chosen = _index(chosen)
    if matrix:
        t = max(("integer" if _factors().is_factor(v) else v.type for v in values[:m]), key=_RANK.get)
    picked = []
    if chosen is not NULL:
        # (the rows taken outlive the reservation they are made in: they join the next one, then the copies below)
        with mem.reserve(n + len(chosen.data), "list"):
            at = _rows_taken(chosen, _row_names(data, n, values[:m]) if chosen.type == "character" else None, n, matrix)
            n = len(at)
            picked = [(n, v.type) for v in values]
            with mem.reserve(0, "list", *picked):
                take = lambda v, attrs: RVector(v.type, [None if i is None else v.data[i] for i in at], attrs)
                values = [take(v, {a: take(w, None) if a == "names" else w for a, w in v.attrs.items()}
                               if v.attrs else None) for v in values]
            at = None
    # (each row's flag; the response's columns as one type; the rows kept, a copy of each variable.  The copies
    # outlive this reservation: their bytes join each of aggregate's own, while the rows are grouped and FUN runs)
    copies = mem.reserve(0, "list", *[(n, t) for _ in range(m if matrix else 0)], *[(n, v.type) for v in values])
    held = copies.nbytes if picked else 0
    with mem.reserve(n, "logical", *picked, *[(n, t) for _ in range(m if matrix else 0)], *[(n, v.type) for v in values]):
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
                part = lambda v, attrs: RVector(v.type, [e for e, k in zip(v.data, keep) if k], attrs)
                values = [part(v, {a: part(w, None) if a == "names" else w for a, w in v.attrs.items()} if v.attrs else None)
                          for v in values]
                n = sum(keep)
                held = copies.nbytes
            keep = None
    path = _Path("aggregate.formula", head, depth)
    name = _fun(sess, path, got.get("FUN", MISSING))
    if not n:
        raise _error("no rows to aggregate", PLAIN, path.frames())
    xv = values[:m]
    # (the grouping variables' names made unique among themselves: log(g) and `log(g)` are log(g) and log(g).1,
    # R 4.5.3; a response may share one's name)
    from .frames import make_unique
    keys = list(zip(make_unique([label(e) for e in right]), values[m:]))
    return _aggregate(sess, path, name, names, xv, keys, extra, n, got, held)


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
    if isinstance(val, RBuiltin) and val.name in _NA_ACTIONS:
        return val.name
    raise NotSupported("aggregate() with this na.action =")


ENTRIES = {"aggregate": aggregate}
