"""The table's own versions of the functions for rows, sets, missing data, moving windows and plots
(lib/_matlab_fn/tables_table.py loads this file).

Rules: each function's page at MathWorks, what it says of table input."""

import numpy as np

import _matlab as _m
from _matlab import Cell, Char, Str, StrArr, ValueObj, _err
from _matlab_fn import overload
from _matlab_fn._table_calls import calculates, have
from _matlab_fn._table_custom import KEY, of_table
from _matlab_fn.tables_table import Table, check_names, col_of, height, options, flag, texts, unique_names, vertcat, width


def call(name, nargout, *args):
    return _m._B[name].call(nargout, list(args))


def tabular(name, t):
    if type(t) is not Table:
        raise _err("%s: the first input must be the table." % name)
    return t


def column(xs):
    return _m._box(np.array(xs, dtype=np.float64).reshape(1, -1))


def logical(cols, n):
    """a logical array from a list of flags for each column"""
    return _m._box(np.array(cols, dtype=bool).reshape(len(cols), n))


def flags(v):
    """for each row of a logical variable, whether an element is true"""
    return np.any(np.asarray(_m._arr(v)).astype(bool).reshape(width(v), height(v)), axis=0)


def split_options(name, args, known):
    """(the arguments that aren't these options, {option: value})"""
    low = {k.lower(): k for k in known}
    rest, opts, i = [], {}, 0
    while i < len(args):
        k = low.get(_m._text(args[i]).lower()) if _m._istext(args[i]) and i + 1 < len(args) else None
        if k:
            opts[k] = args[i + 1]
            i += 2
        else:
            rest.append(args[i])
            i += 1
    return rest, opts


def chosen(t, opts):
    """the places of DataVariables (all by default), in the table's order"""
    if "DataVariables" not in opts:
        return list(range(len(t.vars)))
    sub = opts["DataVariables"]
    if _m.class_(sub) == "function_handle":
        got = [_m.paren(sub, [_m.cp(v)], 1) for v in t.vars]
        if any(type(g) is not bool for g in got):
            raise _err("DataVariables: the function must return a logical scalar for each variable.")
        return [j for j, g in enumerate(got) if g]
    return sorted(set(t.var_places(sub)))


def changed(t, c, new, opts, suffix, name):
    """t with the variables c replaced; or, with ReplaceValues=false, the new ones appended, named with the suffix"""
    if "ReplaceValues" in opts and not flag(opts["ReplaceValues"], name + ": ReplaceValues"):
        if suffix is None:
            raise _err("%s: ReplaceValues=false is not supported in Sagebrush yet." % name)
        names = t.names + [t.names[j] + suffix for j in c]
        check_names(names, len(names), t.dims)
        out = t.copy()
        if out.meta.get(KEY) is not None:
            out.meta[KEY] = of_table(t).more(len(new))
        out.vars += new
        out.names = names
        for p in ("VariableUnits", "VariableDescriptions"):
            if out.meta.get(p):
                out.meta[p] = list(out.meta[p]) + [""] * len(new)
        return out
    out = t.copy()
    for j, v in zip(c, new):
        out.vars[j] = v
    return out

# ------------------------------------------------------------------ the order and equality of rows


def values(col, name):
    """(the column's values, comparable with those of a like column; which are missing)"""
    if type(col) in (Str, StrArr) or type(col) is Cell and all(type(x) is Char and len(_m._dims(x)) == 2 and _m._dims(x)[0] <= 1 for x in col.a):
        s = _m._strings_of(col) if type(col) is not Cell else [_m._text(x) for x in col.a]
        # (in the order of the UTF-16 codes, a character's number in MATLAB)
        return ["" if x is None else x.encode("utf-16-be", "surrogatepass") for x in s], [x is None for x in s]
    if isinstance(col, ValueObj) and type(col) is not Table and col.a.ndim == 1:
        xs = col.a.tolist()
        return xs, [x != x for x in xs]
    if _m._isnumlike(col):
        xs = np.asarray(_m._arr(col)).reshape(-1).tolist()
        return xs, [x != x for x in xs]
    raise _err("The table variable '%s' of type %s can't be sorted or compared in Sagebrush." % (name, _m.class_(col)))


def by_size(xs, exact=False):
    """complex numbers by size, then angle (exact: numbers that differ by less than a rounding of these stay different)"""
    xs = [complex(x.real + 0.0, x.imag + 0.0) for x in xs]
    return [(abs(x), float(np.angle(x))) + ((x.real, x.imag) if exact else ()) for x in xs]


def ranks(v, name, how="auto", exact=False):
    """for each column of a variable: (a rank for each row, equal for equal values; which are missing)"""
    if len(_m._dims(v)) > 2:
        raise _err("The table variable '%s' has more than two dimensions: its rows can't be compared in Sagebrush yet." % name)
    out = []
    for j in range(width(v)):
        xs, gone = values(col_of(v, j), name)
        if any(type(x) is complex for x in xs) if how == "auto" else how == "abs" and _m._isnumlike(v):
            xs = by_size(xs, exact)
        elif how == "real":
            xs = [(x.real, x.imag) if type(x) is complex else x for x in xs]
        at = {x: i for i, x in enumerate(sorted({x for x, g in zip(xs, gone) if not g}))}
        out.append(([len(at) if g else at[x] for x, g in zip(xs, gone)], gone))
    return out


def row_keys(t):
    """(a key for each row, in the rows' ascending order with missing values last; which rows hold a missing value)"""
    cols = [r for v, n in zip(t.vars, t.names) for r in ranks(v, n, "auto", True)]
    keys = list(zip(*[c for c, _ in cols])) if cols else [()] * t.n
    return keys, [any(g) for g in zip(*[g for _, g in cols])] if cols else [False] * t.n


def sortrows(nargout, t, *args):
    """[B, index] = sortrows(T, vars, direction, MissingPlacement=, ComparisonMethod=)"""
    tabular("sortrows", t)
    known = ("MissingPlacement", "ComparisonMethod")
    rest, opts = list(args), {}
    while len(rest) >= 2 and _m._istext(rest[-2]) and _m._text(rest[-2]).lower() in [k.lower() for k in known]:
        opts.update(options("sortrows", rest[-2:], known))
        rest = rest[:-2]
    if len(rest) > 2:
        raise _err("Too many input arguments.", "MATLAB:maxrhs")
    place = _m._text(opts["MissingPlacement"]).lower() if "MissingPlacement" in opts else "auto"
    how = _m._text(opts["ComparisonMethod"]).lower() if "ComparisonMethod" in opts else "auto"
    if place not in ("auto", "first", "last") or how not in ("auto", "real", "abs"):
        raise _err("sortrows: MissingPlacement is 'auto', 'first' or 'last', and ComparisonMethod 'auto', 'real' or 'abs'.")
    down = []
    if not rest or _m._isempty_double(rest[0]):
        by = list(range(len(t.vars)))
    elif type(rest[0]) in (Char, Str, StrArr, Cell):
        said = texts(rest[0], "sortrows: vars")
        # (the first dimension's name, or RowNames, for the names of the rows)
        by = [-1 if s not in t.names and s in (t.dims[0], "RowNames") else t.var_places(Str(s))[0] for s in said]
        if -1 in by and t.rows is None:
            if said != ["RowNames"]:
                raise _err("sortrows: the table has no row names.")
            by = []
    else:
        sub = rest[0]
        if _m.class_(sub) != "logical":
            a = np.asarray(_m._arr(sub)).reshape(-1)
            down = [bool(x < 0) for x in a]
            sub = np.abs(_m._arr(sub)) if _m._numel(sub) != 1 else abs(_m._scalar(sub))
        by = t.var_places(sub)
    if len(rest) > 1:
        said = [s.lower() for s in texts(rest[1], "sortrows: direction")]
        if any(s not in ("ascend", "descend") for s in said):
            raise _err("sortrows: the direction must be 'ascend' or 'descend'.")
        if len(said) not in (1, len(by)):
            raise _err("sortrows: give one direction, or one for each variable.")
        if any(down):
            raise _err("sortrows: use negative variable numbers or a direction, not both.")
        down = [s == "descend" for s in (said * len(by) if len(said) == 1 else said)]
    down = down or [False] * len(by)
    k = list(range(t.n))
    for j, d in reversed(list(zip(by, down))):
        v, name = (_m._strarr(list(t.rows), (t.n, 1)), "Row") if j < 0 else (t.vars[j], t.names[j])
        if type(v) is Cell and width(v) > 1:
            raise _err("sortrows: the variable '%s' is a cell array of several columns." % name)
        for r, gone in reversed(ranks(v, name, how)):
            last, some = place == "last" or place == "auto" and not d, any(gone)
            k.sort(key=lambda i: ((gone[i] == last) if some else 0, 0 if gone[i] else -r[i] if d else r[i]))
    out = t.select(k, list(range(len(t.vars))))
    return [out, column([i + 1 for i in k])] if nargout > 1 else out


def set_options(name, args, known=("sorted", "stable")):
    out = []
    for a in args:
        s = _m._text(a).lower() if _m._istext(a) else None
        if s == "rows":
            continue
        if s not in known:
            raise _err("%s of tables: %s is not an option in Sagebrush." % (name, "'%s'" % s if s else "a " + _m.class_(a)))
        out.append(s)
    return out


def bare(t, names=None):
    """t without row names, its variables in the order of names"""
    c = range(len(t.vars)) if names is None else [t.names.index(x) for x in names]
    return Table([t.vars[j] for j in c], [t.names[j] for j in c], t.n)


def paired(name, a, b):
    """the rows of a and then b's: (table, keys, which hold a missing value)"""
    if type(a) is not Table or type(b) is not Table:
        raise _err("%s: both inputs must be tables." % name)
    if sorted(a.names) != sorted(b.names):
        raise _err("%s: the tables must have the same variable names." % name)
    b = bare(b, a.names)
    for x, y, n in zip(a.vars, b.vars, a.names):
        p, q = ("text" if type(v) in (Str, StrArr, Cell) else "number" if _m._isnumlike(v) and type(v) is not Char else _m.class_(v) for v in (x, y))
        if p != q:
            raise _err("%s: the variable '%s' is %s in one table and %s in the other." % (name, n, _m.class_(x), _m.class_(y)))
        if p == "number" and _m.class_(x) != _m.class_(y) and "int64" in _m.class_(x) + _m.class_(y):
            raise _err("%s: comparing the variable '%s' of type %s with %s is not supported in Sagebrush yet." % (name, n, _m.class_(x), _m.class_(y)))
    # (values compared as they are: joined, an integer class would round the other's)
    cols, gone = [], [False] * (a.n + b.n)
    for x, y, n in zip(a.vars, b.vars, a.names):
        if width(x) != width(y):
            raise _err("%s: the variable '%s' has a different number of columns in the two tables." % (name, n))
        if isinstance(x, ValueObj) or type(x) is Char:
            pairs = [values(col_of(_m.vcat([x, y]), j), n) for j in range(width(x))]
        else:
            pairs = [[p + q for p, q in zip(values(col_of(x, j), n), values(col_of(y, j), n))] for j in range(width(x))]
        for xs, g in pairs:
            if any(type(v) is complex for v in xs):
                xs = by_size(xs, True)
            at = {v: i for i, v in enumerate(sorted({v for v, h in zip(xs, g) if not h}))}
            cols.append([len(at) if h else at[v] for v, h in zip(xs, g)])
            gone = [p or h for p, h in zip(gone, g)]
    return list(zip(*cols)) if cols else [()] * (a.n + b.n), gone


def firsts(keys, gone, last=False, distinct=True):
    """the places of the distinct keys, and for each key the number of its own; a key with a missing value is one alone"""
    at, own, of = {}, [], []
    for i, k in enumerate(keys):
        k = (k, i) if gone[i] and distinct else k
        if k not in at:
            at[k] = len(own)
            own.append(i)
        elif last:
            own[at[k]] = i
        of.append(at[k])
    return own, of


def unique(nargout, t, *args):
    """[C, ia, ic] = unique(T, setOrder or occurrence, TreatMissingAsDistinct=)"""
    tabular("unique", t)
    rest, opts = split_options("unique", args, ("TreatMissingAsDistinct",))
    said = set_options("unique", rest, ("sorted", "stable", "first", "last"))
    if len(said) > 1:
        raise _err("unique of a table with both an order and an occurrence is not supported in Sagebrush yet.")
    distinct = "TreatMissingAsDistinct" not in opts or flag(opts["TreatMissingAsDistinct"], "unique: TreatMissingAsDistinct")
    keys, gone = row_keys(t)
    own, of = firsts(keys, gone, "last" in said, distinct)
    order = list(range(len(own)))
    if "stable" not in said:
        order.sort(key=lambda g: keys[own[g]])
    ia = [own[g] for g in order]
    out = [t.select(ia, list(range(len(t.vars))))]
    if nargout > 1:
        new = {g: i for i, g in enumerate(order)}
        out += [column([i + 1 for i in ia]), column([new[g] + 1 for g in of])]
    return out[:nargout] if nargout > 1 else out[0]


def set_of(name):
    def f(nargout, a, b, *args):
        said = set_options(name, args)
        if len(said) > 1:
            raise _err("%s: give one order, 'sorted' or 'stable'." % name)
        if nargout > (2 if name == "setdiff" else 3):
            raise _err("Too many output arguments.", "MATLAB:maxlhs")
        keys, gone = paired(name, a, b)
        own, of = firsts(keys, gone)
        n = a.n
        in_a, in_b = set(of[:n]), set(of[n:])
        want = {"union": lambda g: True, "intersect": lambda g: g in in_a and g in in_b, "setdiff": lambda g: g not in in_b,
                "setxor": lambda g: (g in in_a) != (g in in_b)}[name]
        got = [g for g in range(len(own)) if want(g)]
        if "stable" not in said:
            got.sort(key=lambda g: keys[own[g]])
        at = [own[g] for g in got]
        every = list(range(len(a.vars)))
        if name in ("intersect", "setdiff"):
            out = [a.select(at, every)]
            if name == "intersect":
                ib = {}
                for i, g in enumerate(of[n:]):
                    ib.setdefault(g, i + 1)
                out += [column([i + 1 for i in at]), column([ib[g] for g in got])]
            else:
                out += [column([i + 1 for i in at])]
        else:
            both = vertcat([bare(a), bare(b, a.names)])
            both = a.with_vars(both.vars, None, both.n, None)
            rows = None
            if a.rows is not None or b.rows is not None:
                every_row = (a.rows or [None] * n) + (b.rows or [None] * b.n)
                rows = [every_row[i] for i in at]
                if None in rows or len(set(rows)) != len(rows):
                    raise _err("%s of tables where some of the rows have no name, or two the same, is not supported in Sagebrush yet: "
                               "clear the row names first." % name)
            C = both.select(at, every)
            C.rows = rows
            out = [C, column([i + 1 for i in at if i < n]), column([i - n + 1 for i in at if i >= n])]
        return out[:nargout] if nargout > 1 else out[0]
    return f


def ismember(nargout, a, b, *args):
    """[Lia, Locb] = ismember(A, B): whether each row of A is one of B's, and where first"""
    set_options("ismember", args, ())
    keys, gone = paired("ismember", a, b)
    at = {}
    for i in range(b.n):
        if not gone[a.n + i]:
            at.setdefault(keys[a.n + i], i + 1)
    loc = [0 if gone[i] else at.get(keys[i], 0) for i in range(a.n)]
    lia = logical([[x > 0 for x in loc]], a.n)
    return [lia, column(loc)] if nargout > 1 else lia


def repmat(nargout, t, *args):
    """repmat(T, m, n): the names of repeated variables and rows with _1, _2, ... added"""
    tabular("repmat", t)
    r = [x for a in args for x in np.asarray(_m._arr(a)).reshape(-1).tolist()] if all(_m._isnumlike(a) for a in args) else []
    if len(r) == 1:
        r *= 2
    if len(r) < 2 or any(x != 1 for x in r[2:]) or any(x != int(x) for x in r if abs(x) < np.inf) or np.inf in r:
        raise _err("repmat: a table is repeated by whole numbers of times down and across.")
    m, n = (max(int(x), 0) for x in r[:2])
    return t.select(list(range(t.n)) * m, list(range(len(t.vars))) * n)

# ------------------------------------------------------------------ missing data


def indicators(ind):
    """the indicators as a list of arrays, by the kinds the page pairs with a variable's class"""
    if type(ind) is Cell and not all(type(x) is Char for x in ind.a):
        return list(ind.a)
    return [ind]


def missing_mask(v, name, inds):
    """a logical value like the variable v: where it has its class's missing value, or, given, one of the indicators"""
    if inds is None:
        if type(v) in (Table, _m.Struct):
            raise _err("ismissing: the table variable '%s' of type %s is not supported in Sagebrush yet." % (name, _m.class_(v)))
        return call("ismissing", 1, v)
    cls, out = _m.class_(v), None
    for x in inds:
        c = _m.class_(x)
        text = type(x) in (Char, Str, StrArr, Cell)
        if type(x) is _m.Missing:
            ok = True
        elif type(v) in (Str, StrArr, Cell):
            ok = text and (type(v) is not Cell or type(x) is not StrArr or None not in x.a) and not (type(v) is Cell and type(x) is Str and x.s is None)
            if ok and type(x) is Char:
                x = Cell([x], (1, 1))
        elif type(v) is Char:
            if text:
                raise _err("Missing-value indicators for the char variable '%s' are not supported in Sagebrush yet." % name)
            ok = False
        elif _m._isnumlike(v):
            ok = not text and _m._isnumlike(x) and (c == cls or c == "double" and cls != "logical" or cls == "double")
        else:
            ok = c == cls
        if ok:
            r = call("ismissing", 1, v, x)
            if type(x) is Cell and len(x.a) == 1 and type(v) in (Str, StrArr) and flags(r).any():
                # (standardizeMissing's page says that a char indicator matches strings, and shows one that doesn't)
                raise _err("A char indicator in a cell array for the string variable '%s' is not supported in Sagebrush: give a string." % name)
            out = r if out is None else call("or", 1, out, r)
    return out if out is not None else call("false", 1, _m._box(np.array(_m._dims(v), dtype=np.float64).reshape(-1, 1)))


def one_flag(t, c, masks, name):
    """a logical array of the table's size; other variables false"""
    if any(width(m) != 1 for m in masks):
        raise _err("%s: a logical array for a table with multicolumn variables is not supported in Sagebrush yet." % name)
    cols = [np.zeros(t.n, dtype=bool)] * len(t.vars)
    for j, m in zip(c, masks):
        cols[j] = flags(m)
    return logical(cols, t.n)


def ismissing(nargout, t, *args):
    """TF = ismissing(T, indicator, OutputFormat=)"""
    tabular("ismissing", t)
    rest, opts = split_options("ismissing", args, ("OutputFormat",)) if len(args) > 1 else (list(args), {})
    if len(rest) > 1:
        raise _err("Too many input arguments.", "MATLAB:maxrhs")
    inds = indicators(rest[0]) if rest else None
    masks = [missing_mask(v, n, inds) for v, n in zip(t.vars, t.names)]
    return as_format("ismissing", t, list(range(len(t.vars))), masks, opts)


def as_format(name, t, c, masks, opts):
    form = _m._text(opts["OutputFormat"]).lower() if "OutputFormat" in opts else "logical"
    if form not in ("logical", "tabular"):
        raise _err("%s: OutputFormat must be 'logical' or 'tabular'." % name)
    if form == "logical":
        return one_flag(t, c, masks, name)
    out = t.select(None, c)
    out.vars = masks
    out.meta.pop("VariableUnits", None)
    return out


def standardize(nargout, t, ind, *args):
    """standardizeMissing(T, indicator, DataVariables=, ReplaceValues=)"""
    tabular("standardizeMissing", t)
    opts = options("standardizeMissing", args, ("DataVariables", "ReplaceValues"))
    c, new = chosen(t, opts), []
    for j in c:
        v = _m.cp(t.vars[j])
        m = missing_mask(v, t.names[j], indicators(ind))
        if flags(m).any():
            if _m.class_(v) not in ("double", "single", "string", "cell") and not hasattr(v, "missing"):
                raise _err("standardizeMissing: the variable '%s' of type %s has no missing value." % (t.names[j], _m.class_(v)))
            v = _m._assign_paren(v, [m], Cell([Char("")], (1, 1)) if type(v) is Cell else _m.Missing((1, 1)))
        new.append(v)
    return changed(t, c, new, opts, None, "standardizeMissing")


def locations(t, c, loc, name, what):
    """a table's or array's logical values for the variables c"""
    if type(loc) is Table:
        if any(t.names[j] not in loc.names for j in c) or loc.n != t.n:
            raise _err("%s: the table %s must have the rows and the names of the variables it is for." % (name, what))
        out = [loc.vars[loc.names.index(t.names[j])] for j in c]
    else:
        if any(width(t.vars[j]) != 1 for j in c) or tuple(_m._dims(loc)) != (t.n, len(t.vars)):
            raise _err("%s: %s must be a logical array of the table's size." % (name, what))
        out = [col_of(loc, j) for j in c]
    if any(_m.class_(x) != "logical" or _m._dims(x) != _m._dims(t.vars[j]) for x, j in zip(out, c)):
        raise _err("%s: %s must hold logical values, of its variables' sizes." % (name, what))
    return out


def fillmissing(nargout, t, method, *args):
    """[F, TF] = fillmissing(T, method, ..., DataVariables=, MissingLocations=): each variable by itself"""
    tabular("fillmissing", t)
    if not _m._istext(method):
        raise _err("fillmissing: a function that fills the gaps of a table is not supported in Sagebrush yet.")
    how = _m._text(method).lower()
    if how == "knn":
        raise _err("fillmissing: the method 'knn' is not supported for a table in Sagebrush yet.")
    first = 1 if how in ("constant", "movmean", "movmedian") else 0
    rest, opts = split_options("fillmissing", args[first:], ("DataVariables", "ReplaceValues", "MissingLocations", "SamplePoints"))
    if rest and not _m._istext(rest[0]):
        raise _err("fillmissing: a dimension doesn't apply to a table: each variable is filled by itself.")
    if "SamplePoints" in opts:
        if type(opts["SamplePoints"]) in (Char, Str) or _m._numel(opts["SamplePoints"]) != t.n:
            raise _err("fillmissing: SamplePoints as a table variable is not supported in Sagebrush yet: give the vector.")
        rest += [Char("SamplePoints"), opts["SamplePoints"]]
    c = chosen(t, opts)
    locs = locations(t, c, opts["MissingLocations"], "fillmissing", "MissingLocations") if "MissingLocations" in opts else None
    new, masks = [], []
    for i, j in enumerate(c):
        lead = list(args[:first])
        if how == "constant" and lead and (type(lead[0]) is Cell or _m._numel(lead[0]) != 1 and type(lead[0]) is not Char):
            if _m._numel(lead[0]) != len(c):
                raise _err("fillmissing: give one fill value, or one for each variable.")
            lead[0] = lead[0].a[i] if type(lead[0]) is Cell else _m.index(lead[0], [float(i + 1)])
        if how == "constant" and lead and _m._istext(lead[0]) and not rest and type(t.vars[j]) in (Str, StrArr, Cell):
            tf = locs[i] if locs else missing_mask(t.vars[j], t.names[j], None)
            v = _m.cp(t.vars[j])
            if flags(tf).any():
                x = lead[0] if type(v) is not Cell else Cell([Char(_m._text(lead[0]))], (1, 1))
                v = _m._assign_paren(v, [tf], Str(_m._text(x)) if type(x) is Char else x)
            new.append(v)
            masks.append(tf)
            continue
        v, tf = _m._B["fillmissing"].call(2, [t.vars[j], method] + lead + rest + ([Char("MissingLocations"), locs[i]] if locs else []))
        new.append(v)
        masks.append(tf)
    out = changed(t, c, new, opts, None, "fillmissing")
    return [out, one_flag(t, c, masks, "fillmissing")] if nargout > 1 else out


def whole_number(v, what):
    x = _m._scalar(v) if _m._isnumlike(v) and _m._numel(v) == 1 else -1
    if not (x >= 0 and x == np.floor(x)):
        raise _err("%s must be a nonnegative integer." % what)
    return x


def fewer(name, t, masks, least, nargout):
    """t without the rows that have at least so many true values; and which these are"""
    count = np.zeros(t.n)
    for m in masks:
        count += np.asarray(_m._arr(m)).astype(bool).reshape(width(m), t.n).sum(axis=0) if least > 1 and width(m) > 1 else flags(m)
    gone = count >= least
    out = t.select(np.nonzero(~gone)[0].tolist(), list(range(len(t.vars))))
    return [out, logical([gone], t.n)] if nargout > 1 else out


def rmmissing(nargout, t, *args):
    """[R, TF] = rmmissing(T, MinNumMissing=, MissingLocations=, DataVariables=)"""
    tabular("rmmissing", t)
    if args and not _m._istext(args[0]):
        raise _err("rmmissing: a dimension doesn't apply to a table: rows are removed.")
    opts = options("rmmissing", args, ("MinNumMissing", "MissingLocations", "DataVariables"))
    c = chosen(t, opts)
    if "MissingLocations" in opts:
        masks = locations(t, c, opts["MissingLocations"], "rmmissing", "MissingLocations")
    else:
        masks = [missing_mask(t.vars[j], t.names[j], None) for j in c]
    least = whole_number(opts["MinNumMissing"], "MinNumMissing") if "MinNumMissing" in opts else 1
    return fewer("rmmissing", t, masks, least, nargout)


def rmoutliers(nargout, t, *args):
    """[B, TFrm] = rmoutliers(T, method, ..., MinNumOutliers=, OutlierLocations=, DataVariables=)"""
    tabular("rmoutliers", t)
    if nargout > 2:
        raise _err("rmoutliers of a table with more than two outputs is not supported in Sagebrush yet.")
    rest, opts = split_options("rmoutliers", args, ("MinNumOutliers", "OutlierLocations", "DataVariables", "SamplePoints"))
    if "SamplePoints" in opts:
        raise _err("rmoutliers: SamplePoints is not supported for a table in Sagebrush yet.")
    c = chosen(t, opts)
    if "OutlierLocations" in opts:
        if rest:
            raise _err("rmoutliers: OutlierLocations is not used with a detection method.")
        masks = locations(t, c, opts["OutlierLocations"], "rmoutliers", "OutlierLocations")
    else:
        masks = [call("isoutlier", 1, t.vars[j], *rest) for j in c]
    least = max(whole_number(opts["MinNumOutliers"], "MinNumOutliers"), 1) if "MinNumOutliers" in opts else 1
    return fewer("rmoutliers", t, masks, least, nargout)


def isbetween(nargout, t, lo, hi, *args):
    """TF = isbetween(T, lower, upper, intervalType, DataVariables=, OutputFormat=)"""
    tabular("isbetween", t)
    rest, opts = split_options("isbetween", args, ("DataVariables", "OutputFormat"))
    if len(rest) > 1:
        raise _err("Too many input arguments.", "MATLAB:maxrhs")
    c = chosen(t, opts)
    bounds = [b for b in (lo, hi) if type(b) is Table]
    for b in bounds:
        if any(x not in t.names for x in b.names) or b.n not in (1, t.n):
            raise _err("isbetween: a table of bounds must have one row or the table's rows, and variables with the table's names.")
        if "DataVariables" not in opts:
            c = [j for j in c if t.names[j] in b.names]
        elif any(t.names[j] not in b.names for j in c):
            raise _err("isbetween: a table of bounds must have the variables of DataVariables.")
    if any(type(b) is not Table and _m._numel(b) != 1 and type(b) is not Char for b in (lo, hi)):
        raise _err("isbetween: the bounds for a table must be scalars or tables.")
    if len(bounds) == 2 and "DataVariables" not in opts and set(lo.names) != set(hi.names):
        raise _err("isbetween: the two tables of bounds must have the same variables.")
    masks = [call("isbetween", 1, t.vars[j], *([b.vars[b.names.index(t.names[j])] if type(b) is Table else b for b in (lo, hi)] + rest)) for j in c]
    return as_format("isbetween", t, c, masks, opts)

# ------------------------------------------------------------------ each variable by itself

MOVING = ("movmax", "movmean", "movmedian", "movmin", "movprod", "movstd", "movsum", "movvar")


def moving(name):
    def f(nargout, t, k, *args):
        tabular(name, t)
        rest, opts = split_options(name, args, ("DataVariables", "ReplaceValues", "SamplePoints", "Endpoints"))
        if any(not _m._istext(a) for a in (rest[1:] if name in ("movstd", "movvar") else rest)):
            raise _err("%s: a dimension doesn't apply to a table: each variable is taken by itself." % name)
        if "SamplePoints" in opts:
            raise _err("%s: SamplePoints is not supported for a table in Sagebrush yet." % name)
        if "Endpoints" in opts:
            if _m._istext(opts["Endpoints"]) and _m._text(opts["Endpoints"]).lower() == "discard":
                raise _err("%s: Endpoints='discard' is not supported for a table in Sagebrush yet." % name)
            rest += [Char("Endpoints"), opts["Endpoints"]]
        c = chosen(t, opts)
        return changed(t, c, [down(name, 1, t.vars[j], k, *rest) for j in c], opts, "_" + name, name)
    return f


def down(name, nargout, v, *args):
    """name(v, ...) along the first dimension: one row is a row of one-element columns, not a vector"""
    if height(v) == 1 and width(v) > 1:
        raise _err("%s of a table with one row and multicolumn variables is not supported in Sagebrush yet." % name)
    return _m._B[name].call(nargout, [v] + list(args))


def normalize(nargout, t, *args):
    """[N, C, S] = normalize(T, method, ..., DataVariables=): C and S tables of the variables normalized"""
    tabular("normalize", t)
    if any(type(a) is Table for a in args):
        raise _err("normalize: tables of centers and scales are not supported in Sagebrush yet.")
    rest, opts = split_options("normalize", args, ("DataVariables", "ReplaceValues"))
    if rest and not _m._istext(rest[0]):
        raise _err("normalize: a dimension doesn't apply to a table: each variable is taken by itself.")
    c, got = chosen(t, opts), []
    for j in c:
        r = down("normalize", max(nargout, 1), t.vars[j], *rest)
        got.append(r if type(r) is list else [r])
    out = [changed(t, c, [g[0] for g in got], opts, None, "normalize")]
    for i in range(1, nargout):
        out.append(Table([g[i] for g in got], [t.names[j] for j in c], 1))
    return out if nargout > 1 else out[0]


def detrend(nargout, t, *args):
    """detrend(T, n, DataVariables=, ReplaceValues=, SamplePoints=)"""
    tabular("detrend", t)
    rest, opts = split_options("detrend", args, ("DataVariables", "ReplaceValues", "SamplePoints"))
    c = chosen(t, opts)
    if "SamplePoints" in opts:
        s = opts["SamplePoints"]
        if type(s) in (Char, Str) or _m._numel(s) != t.n:
            at = t.var_places(s)
            if len(at) != 1 or at[0] in c:
                raise _err("detrend: SamplePoints must name one variable, and DataVariables others, in Sagebrush.")
            s = t.vars[at[0]]
        x = np.asarray(_m._arr(s), dtype=np.float64).reshape(-1) if _m._isnumlike(s) else np.zeros(0)
        if x.size != t.n:
            raise _err("detrend: the sample points must be numbers, one for each row, in Sagebrush.")
        gap = np.diff(x)
        if gap.size and (not np.all(gap > 0) or np.ptp(gap) > 1e-10 * np.max(np.abs(x))):
            raise _err("detrend: sample points that aren't increasing and evenly spaced are not supported in Sagebrush yet.")
    return changed(t, c, [down("detrend", 1, t.vars[j], *rest) for j in c], opts, "_detrended", "detrend")

# name: how many arguments may come between the table and the dimension (a weight; the [] of max(T, [], dim))
REDUCING = {"sum": 0, "prod": 0, "mean": 0, "median": 0, "std": 1, "var": 1, "min": 1, "max": 1}
RUNNING = ("cumsum", "cumprod", "cummax", "cummin")


def reducing(name):
    def f(nargout, t, *args):
        """name(T, dim, ...): a one-row table of each variable's; with dim 2, one variable of each row's"""
        tabular(name, t)
        if nargout > 1:
            raise _err("%s of a table with more than one output is not supported in Sagebrush yet." % name)
        args = list(args)
        k = next((i for i, a in enumerate(args) if _m._istext(a)), len(args))
        lead, tail = args[:k], args[k:]
        if len(lead) > REDUCING[name] + 1:
            raise _err("Too many input arguments.", "MATLAB:maxrhs")
        dim = lead.pop() if len(lead) > REDUCING[name] else 1.0
        if name in ("min", "max") and lead and not _m._isempty_double(lead[0]):
            raise _err("%s of a table and another operand is not supported in Sagebrush yet." % name)
        if name in ("min", "max"):
            lead = [_m._empty_double()]
        elif REDUCING[name] and not lead:
            lead = [0.0]
        if not _m._isnumlike(dim) or _m._numel(dim) != 1 or _m._scalar(dim) not in (1, 2):
            raise _err("%s: the dimension for a table must be 1 or 2." % name)
        dim = float(_m._scalar(dim))

        def one(v, n):
            if not _m._isnumlike(v) and not (isinstance(v, ValueObj) and type(v) is not Table) or type(v) is Char:
                raise _err("'%s' is not supported for the table variable '%s' of type %s." % (name, n, _m.class_(v)), "MATLAB:table:math:FunFailed")
            c = _m.class_(v)
            # (the default output type for a table's variables is their own)
            own = [Char("native")] if name in ("sum", "prod", "mean") and (c == "logical" or c in _m._INTS) and not any(
                _m._text(a).lower() in ("default", "double", "native") for a in tail) else []
            return _m._B[name].call(1, [v] + lead + [dim] + tail + own)
        if dim == 1:
            # (one row; none where the least of no rows is taken)
            got = [one(v, n) for v, n in zip(t.vars, t.names)]
            return t.with_vars(got, None, height(got[0]) if got else 1, None)
        if any(width(v) != 1 for v in t.vars) or not t.vars:
            raise _err("%s along the rows of a table without variables, or with multicolumn ones, is not supported in Sagebrush yet." % name)
        for v, n in zip(t.vars, t.names):
            one(v, n)
        kinds = {_m.class_(v) for v in t.vars}
        if len(kinds) > 1 and kinds != {"double", "logical"}:
            raise _err("%s along the rows of a table with variables of different types is not supported in Sagebrush yet." % name)
        return t.with_vars([one(t.matrix(None, list(range(len(t.vars)))), "")], [name], t.n, None if t.rows is None else list(t.rows))
    return f


def running(name):
    def f(nargout, t, *args):
        """name(T, 1, ...): each variable's running values"""
        tabular(name, t)
        args = list(args)
        if args and not _m._istext(args[0]):
            if _m._numel(args[0]) != 1 or _m._scalar(args[0]) != 1:
                raise _err("%s of a table along its rows is not supported in Sagebrush yet." % name)
            args = args[1:]
        for v, n in zip(t.vars, t.names):
            calculates(name, v, n)
        return t.with_vars([_m._B[name].call(1, [v, 1.0] + args) for v in t.vars], None, t.n, None if t.rows is None else list(t.rows))
    return f

# ------------------------------------------------------------------ plots

# name: (coordinates, whether x may be left out)
PLOTS = {"plot": (2, True), "semilogx": (2, True), "semilogy": (2, True), "loglog": (2, True), "stairs": (2, True), "stem": (2, True),
         "bar": (2, True), "barh": (2, True), "area": (2, True), "scatter": (2, False), "plot3": (3, False), "stem3": (3, False), "scatter3": (3, False)}
# (those that take one pair of columns a call; the others take a matrix)
SINGLE = ("scatter", "scatter3", "stem3")


def labelled(ax, which, name):
    """an axis label, unless there is one; special characters as they are"""
    if not _m._text(ax.get_prop(which.upper()[0] + "Label").props["String"]):
        call(which, 1, ax, Char(name), Char("Interpreter"), Char("none"))


def plotted(name):
    dims, short = PLOTS[name]

    def f(nargout, *args):
        import _matlab_plot as mp
        ax = None
        if args and isinstance(args[0], mp.Axes):
            ax, args = args[0], args[1:]
        if not args or type(args[0]) is not Table:
            raise _err("%s: the table must be the first input, or follow the axes." % name)
        t, args = args[0], list(args[1:])
        fill = [a for a in args if name in ("scatter", "scatter3", "stem3") and _m._istext(a) and _m._text(a).lower() == "filled"]
        args = [a for a in args if not any(a is b for b in fill)]
        # (names and values come in pairs, so the number of arguments says how many are variables)
        k = dims if len(args) >= dims and (len(args) - dims) % 2 == 0 else dims - 1 if short and args and len(args) % 2 else 0
        if not k:
            raise _err("%s: after the table come the variables to plot, and then names and values." % name)
        cols, tail = [t.var_places(a) for a in args[:k]], args[k:]
        many = max(len(c) for c in cols)
        if any(len(c) not in (1, many) for c in cols):
            raise _err("%s: the coordinates must have the same number of variables, or one." % name)
        for c in cols:
            for j in c:
                if width(t.vars[j]) != 1:
                    raise _err("%s: the table variable '%s' has several columns, which is not supported in Sagebrush yet." % (name, t.names[j]))
        got = [t.matrix(None, c) for c in cols]
        if k < dims:
            got.insert(0, column([i + 1 for i in range(t.n)]))
        if ax is not None:
            tail = [ax] + tail
        lead, tail = (tail[:1], tail[1:]) if ax is not None else ([], tail)
        if name in SINGLE and many > 1:
            made, held = [], None
            try:
                for i in range(many):
                    one = [col_of(x, i if len(c) > 1 else 0) for x, c in zip(got, cols)]
                    made += _m._handles(call(name, 1, *(lead + one + fill + tail)))
                    if held is None:
                        held = made[0].parent, made[0].parent.props["NextPlot"]
                        held[0].props["NextPlot"] = Char("add")
            finally:
                if held:
                    held[0].props["NextPlot"] = held[1]
        else:
            if len(cols[0]) > 1 and k == dims:
                if name in ("bar", "barh", "area"):
                    raise _err("%s: several variables for x are not supported in Sagebrush yet." % name)
                # (columns by columns: one of a vector's and a matrix's is repeated)
                got = [x if len(c) > 1 else t.matrix(None, c * many) for x, c in zip(got, cols)] if name != "plot3" else got
            made = _m._handles(call(name, 1, *(lead + got + fill + tail)))
        series = max(cols[1:] or cols, key=len) if many > 1 else cols[-1]
        if len(series) == 1 and many > 1:
            series = cols[0]
        if len(made) == len(series):
            for h, j in zip(made, series):
                if not _m._text(h.props["DisplayName"]):
                    h.props["DisplayName"] = Char(t.names[j])
        ax = made[0].parent if made else None
        if ax is not None:
            # (barh's locations are on the vertical axis)
            labels = ("ylabel", "xlabel") if name == "barh" else ("xlabel", "ylabel", "zlabel")
            for which, c in zip(labels[dims - k:], cols):
                if len(c) == 1:
                    labelled(ax, which, t.names[c[0]])
        return mp._harr(made) if nargout else _m.NOVAL
    return f


def _define():
    for n in ("union", "intersect", "setdiff", "setxor"):
        overload(Table, n)(set_of(n))
    for n in have(REDUCING):
        overload(Table, n)(reducing(n))
    for n in have(RUNNING):
        overload(Table, n)(running(n))
    for n in have(MOVING):
        overload(Table, n)(moving(n))
    for n in have(PLOTS):
        overload(Table, n)(plotted(n))
    for n, f in (("sortrows", sortrows), ("unique", unique), ("ismember", ismember), ("repmat", repmat), ("ismissing", ismissing),
                 ("standardizeMissing", standardize), ("fillmissing", fillmissing), ("rmmissing", rmmissing), ("rmoutliers", rmoutliers),
                 ("isbetween", isbetween), ("normalize", normalize), ("detrend", detrend)):
        overload(Table, n)(f)


_define()
