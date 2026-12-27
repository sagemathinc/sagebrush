"""The timetable's own versions of functions that exist for arrays and tables (lib/_matlab_fn/_timetable.py loads
this file): the table's version, applied to the variables, with the row times put back.

Rules: what each function's page says of timetables,
as far as extracts of them in a web search show it (the pages themselves couldn't be opened). A function that isn't here refuses a timetable."""

import numpy as np

import _matlab as _m
from _matlab import Char, _err
from _matlab_datetime import Duration
from _matlab_fn import overload
from _matlab_fn._table_calls import ELEMENTWISE, OPERATORS, have
from _matlab_fn._table_data import RUNNING, bare, chosen, paired, split_options
from _matlab_fn.tables_table import Table, rows_of, texts
from _matlab_fn._timetable import EventTable, Timetable, a_timetable, kind, raw, same_zone, time_first


def call(name, nargout, *args):
    return _m._B[name].call(nargout, list(args))


def first_only(name, t, args):
    a_timetable(name, t)
    if any(isinstance(a, Timetable) for a in args):
        raise _err("%s: only the first input may be a timetable in Sagebrush." % name)


def same_rows(name, prepare=None):
    """name of the variables, a row for each row"""
    def f(nargout, t, *args):
        first_only(name, t, args)
        args = prepare(t, list(args)) if prepare else list(args)
        r = call(name, nargout, t.body(), *args)
        out = r if type(r) is list else [r]
        if type(out[0]) is Table:
            out[0] = t.like(out[0], _m.cp(t.times), t.step)
        return out if type(r) is list else out[0]
    return f


def rows_left(name, prepare=None):
    """name of the variables, which leaves some of the rows out"""
    def f(nargout, t, *args):
        first_only(name, t, args)
        args = prepare(t, list(args)) if prepare else list(args)
        r = call(name, nargout, t.body(True), *args)
        out = r if type(r) is list else [r]
        k = [int(s) for s in out[0].rows]
        out[0].rows = None
        out[0] = t.like(out[0], rows_of(t.times, k))
        return out if type(r) is list else out[0]
    return f


def points(t, name, timed=False):
    """the row times as sample points: from the first on, in milliseconds or numbers; timed: durations rather than milliseconds"""
    x = raw(t.times)
    if not np.isfinite(x).all() or np.any(np.diff(x) <= 0):
        raise _err("%s: the row times of the timetable must increase, without missing ones." % name)
    x = x - x[0] if len(x) else x
    if timed and kind(t.times) != "n":
        return [Char("SamplePoints"), Duration(x, (len(x), 1))]
    return [Char("SamplePoints"), _m._box(x.reshape(1, -1).copy())]


def no_points(name, args):
    if any(_m._istext(a) and (_m._text(a) or "").lower() == "samplepoints" for a in args):
        raise _err("%s: the sample points of a timetable are its row times." % name)


def fill_args(t, args):
    no_points("fillmissing", args)
    how = _m._text(args[0]).lower() if args and _m._istext(args[0]) else ""
    if how in ("constant", "previous", "next", "nearest", "linear", "spline", "pchip", "makima"):
        at = points(t, "fillmissing", True)
        # (these three use the times only for the length of a gap; and 'constant' without one fills text too)
        if how in ("constant", "previous", "next") and not any(_m._istext(a) and (_m._text(a) or "").lower() == "maxgap" for a in args[1:]):
            return args
        return args + at
    raise _err("fillmissing of a timetable is supported in Sagebrush only with 'constant', 'previous', 'next', 'nearest', 'linear', 'spline', "
               "'pchip' and 'makima'.")


def detrend_args(t, args):
    no_points("detrend", args)
    return args + points(t, "detrend")


def outlier_args(t, args):
    if any(_m._istext(a) and (_m._text(a) or "").lower() in ("movmedian", "movmean", "samplepoints") for a in args):
        raise _err("rmoutliers of a timetable with a moving window is not supported in Sagebrush yet.")
    return args


def rmmissing(nargout, t, *args):
    """[R, TF] = rmmissing(TT, ...): also the rows whose times are missing"""
    first_only("rmmissing", t, args)
    gone = np.isnan(raw(t.times))
    r, tf = call("rmmissing", 2, t.body(True), *args)
    k = [int(s) for s in r.rows if not gone[int(s)]]
    out = t.select(k, list(range(len(t.vars))))
    return [out, call("or", 1, tf, _m._box(gone.reshape(1, -1)))] if nargout > 1 else out


def back(t, r):
    """the timetable of a table whose first variable is the row times"""
    return t.like(r.select(None, list(range(1, len(r.vars)))), r.vars[0])


def sortrows(nargout, t, *args):
    """[B, index] = sortrows(TT, vars, direction, ...): by the row times, or the variables named (the row times' name too)"""
    first_only("sortrows", t, args)
    args = list(args)
    name = Char(t.dims[0])
    by = args[0] if args else None
    if by is None or _m._isempty_double(by):
        args[:1] = [name]
    elif _m._istext(by) and (_m._text(by) or "").lower() in ("missingplacement", "comparisonmethod") and len(args) % 2 == 0:
        args.insert(0, name)
    elif type(by) in (Char, _m.Str, _m.StrArr, _m.Cell):
        s = texts(by, "sortrows: vars")
        args[0] = _m._strarr([t.dims[0] if x == "RowTimes" and x not in t.names else x for x in s], (1, len(s)))
    elif _m._isnumlike(by):
        a = _m._arr(by).reshape(-1)
        a = np.nonzero(a)[0] + 1.0 if a.dtype.kind == "b" else a.astype(np.float64)
        # (the variables' numbers don't count the row times)
        args[0] = _m._box((a + np.sign(a)).reshape(-1, 1))
    r = call("sortrows", nargout, time_first(t), *args)
    return [back(t, r[0])] + r[1:] if type(r) is list else back(t, r)


def unique(nargout, t, *args):
    """[C, ia, ic] = unique(TT, ...): rows with the same time and data once"""
    first_only("unique", t, args)
    r = call("unique", nargout, time_first(t), *args)
    return [back(t, r[0])] + r[1:] if type(r) is list else back(t, r)


def normalize(nargout, t, *args):
    """[N, C, S] = normalize(TT, method, ..., "center", C, "scale", S): C and S also tables, with a value for each variable"""
    first_only("normalize", t, args)
    if not any(type(a) is Table for a in args):
        return same_rows("normalize")(nargout, t, *args)
    if nargout > 1:
        raise _err("normalize with tables of centers or scales and more than one output is not supported in Sagebrush yet.")
    rest, opts = split_options("normalize", args, ("DataVariables", "ReplaceValues"))
    if "ReplaceValues" in opts:
        raise _err("normalize with tables of centers or scales and ReplaceValues is not supported in Sagebrush yet.")
    out = t.copy()
    for j in chosen(t.body(), opts):
        name, own = t.names[j], []
        for a in rest:
            if type(a) is Table:
                if a.n != 1 or name not in a.names:
                    raise _err("normalize: a table of centers or scales must have one row, and the variable '%s'." % name)
                a = _m.cp(a.vars[a.names.index(name)])
            own.append(a)
        out.vars[j] = call("normalize", 1, Table([t.vars[j]], [name], t.n), *own).vars[0]
    return out


def join(nargout, a, b, *args):
    """join(TT1, B): the variables of the row of B with the same time (B a timetable), or the same values of the variables
    whose names are in both (B a table)"""
    a_timetable("join", a)
    if args or nargout > 1 or type(b) not in (Timetable, Table) or type(a) is not Timetable:
        raise _err("join of a timetable is supported in Sagebrush only as T = join(TT, B), with a timetable or table B.")
    if type(b) is Timetable:
        if [n for n in a.names if n in b.names]:
            raise _err("join of timetables with a variable name in common is not supported in Sagebrush yet.")
        if type(a.times) is not type(b.times):
            raise _err("join: the two timetables must have row times of the same type.")
        same_zone(a.times, b.times)
        left, right, keys = raw(a.times).tolist(), raw(b.times).tolist(), []
    else:
        if b.rows is not None:
            raise _err("join with a table that has row names is not supported in Sagebrush yet.")
        keys = [n for n in a.names if n in b.names]
        if not keys:
            raise _err("join: the timetable and the table have no variable name in common.")
        (both, _) = paired("join", a.body().select(None, [a.names.index(n) for n in keys]), bare(b, keys))
        left, right = both[:a.n], both[a.n:]
        if any(call("any", 1, call("reshape", 1, call("ismissing", 1, t.vars[t.names.index(n)]), _m._empty_double(), 1.0)) is True
               for t in (a, b) for n in keys):
            raise _err("join: missing values in the key variables are not supported in Sagebrush.")
    at = {}
    for i, x in enumerate(right):
        if x in at or x != x:
            raise _err("join: the key values of the right table must be distinct, without missing ones.")
        at[x] = i
    if any(x not in at for x in left):
        raise _err("join: each key value of the left timetable must be in the right one.")
    r = b.select([at[x] for x in left], [j for j, n in enumerate(b.names) if n not in keys])
    out = a.copy()
    for v, n in zip(r.vars, r.names):
        out.add_var(n, v)
    for p in ("VariableUnits", "VariableDescriptions"):
        if r.meta.get(p):
            out.meta[p] = (out.meta.get(p) or [""] * len(out.vars))[:len(a.vars)] + list(r.meta[p])
    return out


def _define():
    def put(name, f):
        for c in (Timetable, EventTable):
            overload(c, name)(f)
    for name in OPERATORS:
        def f(nargout, a, b=None, name=name):
            return (a if isinstance(a, Timetable) else b).operator(name, a, b)
        put(name, f)
    # (the operators themselves, as _table_calls does for tables)
    for name, py in (("power", "power"), ("and", "and_"), ("or", "or_"), ("not", "not_"), ("uplus", "uplus"), ("mldivide", "mldivide"),
                     ("ldivide", "ldivide")):
        def g(a, b=None, name=name, old=getattr(_m, py)):
            if isinstance(a, Timetable) or isinstance(b, Timetable):
                return (a if isinstance(a, Timetable) else b).operator(name, a, b)
            return old(a) if name in ("not", "uplus") else old(a, b)
        setattr(_m, py, g)
    for name in have(ELEMENTWISE + RUNNING + ("standardizeMissing", "ismissing", "isbetween", "mergevars", "splitvars")):
        put(name, same_rows(name))
    for name, f in (("fillmissing", same_rows("fillmissing", fill_args)), ("detrend", same_rows("detrend", detrend_args)),
                    ("rmoutliers", rows_left("rmoutliers", outlier_args)), ("rmmissing", rmmissing), ("sortrows", sortrows), ("unique", unique),
                    ("normalize", normalize), ("join", join)):
        put(name, f)


_define()
