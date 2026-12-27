"""stack, unstack, rows2vars, varfun, rowfun, summary, vartype, addprop and rmprop: functions that make another table of a table
(lib/_matlab_fn/tables_reshape.py registers them and loads this file).

Rules: each function's page at MathWorks, and for summary's display and structure also the topic on describing a table's
variables. What those leave open is refused, or said to be not confirmed where it is decided here."""

import numpy as np

import _matlab as _m
from _matlab import Cell, Char, Str, StrArr, ValueObj, _err
from _matlab_fn._table_custom import KEY, Custom, of_table
from _matlab_fn._table_data import call, column, ranks
from _matlab_fn.tables_table import (PROPS, Table, a_table, alike, caller_names, cellstr, check_names, col_of, column as shown_column, flag,
                                     height, options, rows_of, texts, unique_names, width)


def word(v, what, known):
    s = _m._text(v).lower() if _m._istext(v) else None
    if s not in known:
        raise _err("%s must be one of %s." % (what, ", ".join('"%s"' % k for k in known)))
    return s


def variables(name, what, t, sub):
    """the places of the variables an argument names, in its order, each once"""
    if type(sub) in (Char, Str, StrArr, Cell) and t.dims[0] not in t.names and t.dims[0] in texts(sub, what):
        raise _err("%s: the row names as %s are not supported in Sagebrush yet." % (name, what))
    c = t.var_places(sub)
    if len(set(c)) != len(c):
        raise _err("%s: %s names a variable twice." % (name, what))
    return c


def one_variable(name, what, t, sub):
    c = variables(name, what, t, sub)
    if len(c) != 1:
        raise _err("%s: %s must be one variable." % (name, what))
    return c[0]


def picked(name, t, sub):
    """InputVariables: the places, by a function that is true for them too"""
    if not _m._iscallable(sub):
        return variables(name, "InputVariables", t, sub), False
    got = [_m.paren(sub, [_m.cp(v)], 1) for v in t.vars]
    if any(type(g) is not bool for g in got):
        raise _err("%s: the function in InputVariables must return a logical scalar for each variable." % name)
    return [j for j, g in enumerate(got) if g], True


def modified(names, rule, taken):
    """names as variables: with the rule "modify" valid identifiers (with a warning when one changes), then distinct, and
    none that the table keeps for itself"""
    from _matlab_json import make_valid_name
    out = names if rule == "preserve" else [make_valid_name(n) for n in names]
    if "" in out:
        raise _err("An empty variable name with VariableNamingRule \"preserve\" is not supported in Sagebrush.")
    if len(set(out)) < len(set(names)):
        raise _err("Different names that become the same variable name are not supported in Sagebrush: use VariableNamingRule=\"preserve\".")
    if out != names:
        _m.warning_("Names that are not valid MATLAB identifiers were changed to make the table's variable names. "
                    "VariableNamingRule=\"preserve\" keeps them.", "MATLAB:table:ModifiedVarnames")
    return unique_names(out, tuple(taken) + ("Properties", "RowNames", "VariableNames", ":", "Row", "Variables"))


def as_names(v, name):
    """the values of a variable as text"""
    if width(v) != 1 and type(v) is not Char or type(v) in (Table, _m.Struct):
        raise _err("%s: the variable that gives the names must be a vector." % name)
    if type(v) is Cell:
        return texts(v, "the variable that gives the names") if v.a else []
    s = _m._strings_of(_m._B["string"].call(1, [call("cellstr", 1, v) if type(v) is Char else v]))
    if None in s:
        raise _err("%s: missing values in the variable that gives the names are not supported in Sagebrush." % name)
    return s

# ------------------------------------------------------------------ groups of rows


def groups(name, t, c, in_order):
    """the rows of each group, those with equal values in the variables c: in the values' ascending order, or in the order of
    the groups' first rows. Rows with a missing value are in no group"""
    cols = []
    for j in c:
        v = t.vars[j]
        if type(v) is Char:
            v = call("cellstr", 1, v)
        if width(v) != 1 or len(_m._dims(v)) > 2:
            raise _err("%s: the grouping variable '%s' must be a vector." % (name, t.names[j]))
        if type(v) is Cell and any(_m._istext(x) and not _m._numel(x) for x in v.a):
            # (ismissing's page counts '' in a cell array as missing; the pages of these functions don't name it)
            raise _err("%s: an empty text in the cell array '%s', whose values make the groups, is not supported in Sagebrush: whether its rows "
                       "are left out is not confirmed. Use a string array." % (name, t.names[j]))
        (r, gone), = ranks(v, t.names[j])
        if isinstance(v, ValueObj) and t.n:
            # (a class may keep its missing values as something other than NaN)
            more = np.asarray(_m._arr(call("ismissing", 1, v))).reshape(-1).tolist()
            gone = [a or b for a, b in zip(gone, more)]
        cols.append((r, gone))
    at = {}
    for i in range(t.n):
        if not any(gone[i] for _, gone in cols):
            at.setdefault(tuple(r[i] for r, _ in cols), []).append(i)
    return [at[k] for k in (at if in_order else sorted(at))]


class Calls:
    """calls of func, with the ErrorHandler's in place of one that fails"""

    def __init__(self, name, func, opts):
        self.name, self.func, self.handler = name, func, opts.get("ErrorHandler")
        if not _m._iscallable(func):
            raise _err("%s: the first input must be a function handle, not %s." % (name, _m.class_(func)))
        if self.handler is not None:
            if not _m._iscallable(self.handler):
                raise _err("%s: ErrorHandler must be a function handle." % name)
            if self.text(self.handler).startswith("@"):
                raise _err("%s: ErrorHandler can't be an anonymous function." % name)

    @staticmethod
    def text(f):
        return _m._text(_m._B["func2str"].call(1, [f]))

    def __call__(self, args, nout, where):
        try:
            return self.outputs(self.func.call(nout, args), nout)
        except _m.MatlabError as e:
            if self.handler is None:
                raise
            s = _m._struct1(dict([("cause", _m.caught(e))] + list(where.items())))
            return self.outputs(self.handler.call(nout, [s] + args), nout)

    def outputs(self, r, nout):
        if nout == 0:
            return []
        r = r if nout > 1 else [r]
        if type(r) is not list or len(r) < nout or any(x is _m.NOVAL or x is None for x in r):
            raise _err("Too many output arguments.", "MATLAB:TooManyOutputs")
        return r[:nout]


def output_format(name, opts):
    f = word(opts.get("OutputFormat", Char("auto")), name + ": OutputFormat", ("auto", "table", "timetable", "uniform", "cell"))
    if f == "timetable":
        raise _err("%s: timetables are not supported in Sagebrush yet." % name)
    return "table" if f == "auto" else f


def collected(name, fmt, cols, count):
    """a cell array or an array with a column for each of cols, lists of count values"""
    vals = [v for col in cols for v in col]
    if fmt == "cell":
        return Cell(vals, (count, len(cols)))
    if any(_m._iscallable(v) or _m._numel(v) != 1 for v in vals):
        raise _err("%s: with OutputFormat=\"uniform\" the function must return a scalar each time." % name, "MATLAB:table:%s:NotAScalarOutput" % name)
    if len({_m.class_(v) for v in vals}) > 1:
        raise _err("%s: with OutputFormat=\"uniform\" the function must return values of one class." % name, "MATLAB:table:%s:MismatchInOutputTypes" % name)
    return _m._uniform_out(vals, (count, len(cols)), "")


def grouped_table(name, t, by, parts, cols, names):
    """the grouping variables, GroupCount, and cols: for each output its value of each group"""
    if not parts:
        raise _err("%s: a result without groups is not supported in Sagebrush: the class of its variables is unknown." % name)
    first = []
    counts = []
    for g, k in enumerate(parts):
        high = {height(col[g]) for col in cols}
        if len(high) > 1:
            raise _err("%s: the results of a group must have the same number of rows." % name)
        for h in high or {1}:
            first += [k[0]] * h
            counts += [float(len(k))] * h
    out = [rows_of(t.vars[j], first) for j in by] + [column(counts)] + [alike(col, n) for col, n in zip(cols, names)]
    names = [t.names[j] for j in by] + ["GroupCount"] + names
    return Table(out, check_names(names, len(names), ("Row", "Variables")), len(first))

# ------------------------------------------------------------------ varfun, rowfun


def varfun_(func, t, *args):
    """varfun(func, A, InputVariables=, GroupingVariables=, OutputFormat=, ErrorHandler=): func of each variable"""
    f = Calls("varfun", func, opts := options("varfun", args, ("InputVariables", "GroupingVariables", "OutputFormat", "ErrorHandler")))
    a_table("varfun", t)
    fmt = output_format("varfun", opts)
    by = variables("varfun", "GroupingVariables", t, opts["GroupingVariables"]) if "GroupingVariables" in opts else []
    if "InputVariables" in opts:
        c, _ = picked("varfun", t, opts["InputVariables"])
        if set(c) & set(by):
            raise _err("varfun: a grouping variable ('%s') that is an input variable too is not supported in Sagebrush: name the others in "
                       "InputVariables." % t.names[min(set(c) & set(by))])
    else:
        c = [j for j in range(len(t.vars)) if j not in by]
    parts = groups("varfun", t, by, False) if by else [None]
    # (index: the variable's place in A, not among InputVariables: not confirmed)
    cols = [[f([rows_of(t.vars[j], k)], 1, {"index": float(j + 1), "name": Char(t.names[j])})[0] for k in parts] for j in c]
    if fmt != "table":
        return collected("varfun", fmt, cols, len(parts))
    said = f.text(func)
    if "." in said and not said.startswith("@"):
        raise _err("varfun: the variable names for the function '%s' of a package are not supported in Sagebrush: use an anonymous function." % said)
    prefix = "Fun" if said.startswith("@") else said
    names = ["%s_%s" % (prefix, t.names[j]) for j in c]
    if by:
        return grouped_table("varfun", t, by, parts, cols, names)
    out = [col[0] for col in cols]
    if len({height(v) for v in out}) > 1:
        raise _err("varfun: the function must return the same number of rows for each variable, or use OutputFormat=\"cell\".",
                   "MATLAB:table:varfun:UnequalVarLengths")
    return Table(out, check_names(names, len(names), ("Row", "Variables")), height(out[0]) if out else t.n)


def contents(v, k, name):
    """the contents of the rows k of a variable of cells"""
    if width(v) != 1:
        raise _err("rowfun: ExtractCellContents of the variable '%s' with several columns is not supported in Sagebrush yet." % name)
    x = [_m.cp(v.a[i]) for i in k]
    return x[0] if len(x) == 1 else _m.vcat(x)


def rowfun_(func, t, *args):
    """rowfun(func, A, InputVariables=, GroupingVariables=, OutputVariableNames=, ...): func of each row, or group of rows"""
    opts = options("rowfun", args, ("InputVariables", "GroupingVariables", "SeparateInputs", "ExtractCellContents", "OutputVariableNames",
                                    "NumOutputs", "OutputFormat", "ErrorHandler"))
    f = Calls("rowfun", func, opts)
    a_table("rowfun", t)
    fmt = output_format("rowfun", opts)
    by = variables("rowfun", "GroupingVariables", t, opts["GroupingVariables"]) if "GroupingVariables" in opts else []
    if "InputVariables" in opts:
        c, _ = picked("rowfun", t, opts["InputVariables"])
        if set(c) & set(by):
            raise _err("rowfun: a grouping variable ('%s') that is an input variable too is not supported in Sagebrush: name the others in "
                       "InputVariables." % t.names[min(set(c) & set(by))])
    else:
        c = [j for j in range(len(t.vars)) if j not in by]
    separate = flag(opts.get("SeparateInputs", True), "rowfun: SeparateInputs")
    extract = flag(opts.get("ExtractCellContents", False), "rowfun: ExtractCellContents") and any(type(t.vars[j]) is Cell for j in c)
    names = texts(opts["OutputVariableNames"], "OutputVariableNames") if "OutputVariableNames" in opts else None
    nout = 1 if names is None else len(names)
    if "NumOutputs" in opts:
        n = opts["NumOutputs"]
        if not _m._isnumlike(n) or _m._numel(n) != 1 or not (0 <= _m._scalar(n) < np.inf) or _m._scalar(n) != int(_m._scalar(n)):
            raise _err("rowfun: NumOutputs must be a nonnegative integer.")
        if names is not None and len(names) != _m._scalar(n):
            raise _err("rowfun: OutputVariableNames must have a name for each of the NumOutputs outputs.")
        nout = int(_m._scalar(n))
    if fmt == "table":
        if by and names is None and nout:
            raise _err("rowfun: the default names of a grouped calculation's outputs are not supported in Sagebrush: give OutputVariableNames.")
        if not by and t.rows is not None:
            raise _err("rowfun of a table with row names is not supported in Sagebrush with a table as the output: use OutputFormat=\"cell\" or "
                       "\"uniform\", or remove the row names.")
        names = ["Var%d" % (j + 1) for j in range(nout)] if names is None else names
        check_names(names, nout, ("Row", "Variables"))
    if not separate and extract:
        raise _err("rowfun: ExtractCellContents with SeparateInputs=false is not supported in Sagebrush yet.")
    whole = None if separate else t.matrix(None, c)
    parts = groups("rowfun", t, by, False) if by else [[i] for i in range(t.n)]
    if not parts and nout:
        raise _err("rowfun: a table without rows or groups is not supported in Sagebrush: the class of the outputs is unknown.")
    rows = []
    for g, k in enumerate(parts):
        if separate:
            argv = [contents(t.vars[j], k, t.names[j]) if extract and type(t.vars[j]) is Cell else rows_of(t.vars[j], k) for j in c]
        else:
            argv = [rows_of(whole, k)]
        rows.append(f(argv, nout, {"index": float(g + 1)}))
    cols = [[r[q] for r in rows] for q in range(nout)]
    if fmt != "table":
        return collected("rowfun", fmt, cols, len(parts))
    if by:
        return grouped_table("rowfun", t, by, parts, cols, names)
    if any(height(v) != 1 for col in cols for v in col):
        raise _err("rowfun: each output must have one row, or use OutputFormat=\"cell\".", "MATLAB:table:rowfun:UnequalRows")
    return Table([alike(col, n) for col, n in zip(cols, names)], names, t.n)

# ------------------------------------------------------------------ stack, unstack, rows2vars


def stack_(nargout, t, vars, *args):
    """[S, iu] = stack(U, vars, ConstantVariables=, NewDataVariableName=, IndexVariableName=): variables interleaved into one"""
    a_table("stack", t)
    if "categorical" not in _m._B:
        raise _err("stack: its indicator variable is a categorical array, which is not supported in Sagebrush yet.")
    known = ("ConstantVariables", "NewDataVariableName", "IndexVariableName")
    opts = options("stack", args, known)
    several = type(vars) is Cell and vars.a and not all(type(x) is Char for x in vars.a)
    if several and all(type(x) is Str for x in vars.a):
        raise _err("stack: a cell array of string scalars is not supported in Sagebrush: use a string array.")
    sets = [variables("stack", "vars", t, x) for x in (vars.a if several else [vars])]
    used = [j for s in sets for j in s]
    m = len(sets[0])
    if not m or any(len(s) != m for s in sets):
        raise _err("stack: each group must name the same number of variables, at least one.")
    if len(set(used)) != len(used):
        raise _err("stack: a variable in two groups is not supported in Sagebrush.")
    if "ConstantVariables" in opts:
        const = variables("stack", "ConstantVariables", t, opts["ConstantVariables"])
        if set(const) & set(used):
            raise _err("stack: ConstantVariables must be other variables than those stacked.")
    else:
        const = [j for j in range(len(t.vars)) if j not in used]
    names = ["_".join(t.names[j] for j in s) for s in sets]
    index = "Indicator" if several else names[0] + "_Indicator"
    if "NewDataVariableName" in opts:
        names = texts(opts["NewDataVariableName"], "NewDataVariableName")
    if "IndexVariableName" in opts:
        index = (texts(opts["IndexVariableName"], "IndexVariableName") + [""])[0]
    if len(names) != len(sets):
        raise _err("stack: NewDataVariableName needs a name for each group of variables.")
    n = t.n
    iu = [i for i in range(n) for _ in range(m)]
    order = [j * n + i for i in range(n) for j in range(m)]
    data = []
    for s, name in zip(sets, names):
        if len({_m.class_(t.vars[j]) for j in s}) > 1:
            raise _err("stack: variables of different classes in one stacked variable ('%s') are not supported in Sagebrush." % name)
        data.append(rows_of(alike([t.vars[j] for j in s], name), order))
    which = ["%d" % (j + 1) for j in range(m)] if several else [t.names[j] for j in sets[0]]
    ind = call("categorical", 1, column([j + 1.0 for _ in range(n) for j in range(m)]), column([j + 1.0 for j in range(m)]), cellstr(which, (m, 1)))
    every = [t.names[j] for j in const] + [index] + names
    out = Table([rows_of(t.vars[j], iu) for j in const] + [ind] + data, check_names(every, len(every), t.dims), n * m, None, t.dims)
    if t.rows is not None:
        # (the page: the row names are replicated; made different as those of a row that is taken twice)
        out.rows = unique_names([t.rows[i] for i in iu])
    return [out, column([i + 1.0 for i in iu])] if nargout > 1 else out


def default_aggregate(v, name):
    """what unstack does with the values of one place without an AggregationFunction"""
    if _m._isnumlike(v) and _m.class_(v) not in ("logical", "char"):
        if _m.class_(v) in _m._INTS:
            raise _err("unstack: the default sum of the integer variable '%s' is not supported in Sagebrush: give AggregationFunction." % name)
        return lambda x: call("sum", 1, x, 1.0)
    return lambda x: call("unique", 1, x)


def gap(v, name):
    """the missing value of v's class, for one row"""
    if type(v) in (Str, StrArr):
        return Str(None)
    if type(v) is Cell:
        return Cell([Char("")], (1, 1))
    if isinstance(v, ValueObj) and type(v) is not Table:
        return v._like([v.fill], (1, 1))
    if _m.class_(v) in ("double", "single"):
        return _m._B[_m.class_(v)].call(1, [float("nan")])
    raise _err("unstack: '%s' has no value for some place, and its class %s has no missing value: this is not supported in Sagebrush."
               % (name, _m.class_(v)))


def unstack_(nargout, t, vars, ivar, *args):
    """[U, is] = unstack(S, vars, ivar, GroupingVariables=, ConstantVariables=, NewDataVariableNames=, AggregationFunction=,
    VariableNamingRule=): a variable's values distributed over new variables, one for each value of ivar
    Not confirmed, as the page leaves them open: the new variables are in ascending order of the indicator's values; the
    constant variables come after the grouping variables; without GroupingVariables the row names are left out; with them, the
    variables named in no argument are; the units of the variables and the table's description are left out."""
    a_table("unstack", t)
    opts = options("unstack", args, ("GroupingVariables", "ConstantVariables", "NewDataVariableNames", "AggregationFunction", "VariableNamingRule"))
    c = variables("unstack", "vars", t, vars)
    if len(c) != 1:
        raise _err("unstack: several variables at once are not supported in Sagebrush yet: unstack them one by one.")
    d, i = c[0], one_variable("unstack", "ivar", t, ivar)
    const = variables("unstack", "ConstantVariables", t, opts["ConstantVariables"]) if "ConstantVariables" in opts else []
    by = variables("unstack", "GroupingVariables", t, opts["GroupingVariables"]) if "GroupingVariables" in opts else [
        j for j in range(len(t.vars)) if j not in (d, i) and j not in const]
    if d == i or {d, i} & set(by + const) or set(by) & set(const):
        raise _err("unstack: a variable can be only one of vars, ivar, a grouping variable and a constant variable.")
    v, name = t.vars[d], t.names[d]
    if width(v) != 1 or type(v) in (Table, _m.Struct) or type(v) is Char:
        raise _err("unstack: a variable '%s' that isn't a vector, or that is a character array, structure or table, is not supported in Sagebrush "
                   "yet." % name)
    if not t.n:
        raise _err("unstack: a table without rows is not supported in Sagebrush.")
    kinds = groups("unstack", t, [i], False)
    if sum(map(len, kinds)) != t.n:
        raise _err("unstack: missing values in the indicator variable are not supported in Sagebrush.")
    parts = groups("unstack", t, by, True)
    if not parts:
        raise _err("unstack: every row has a missing value in a grouping variable; a result without rows is not supported in Sagebrush.")
    rule = word(opts.get("VariableNamingRule", Char("modify")), "unstack: VariableNamingRule", ("modify", "preserve"))
    if "NewDataVariableNames" in opts:
        names = texts(opts["NewDataVariableNames"], "NewDataVariableNames")
        if len(names) != len(kinds):
            raise _err("unstack: NewDataVariableNames must have %d names, one for each value of the indicator variable." % len(kinds))
    else:
        names = modified(as_names(rows_of(t.vars[i], [k[0] for k in kinds]), "unstack"), rule, [t.names[j] for j in by + const])
    given = "AggregationFunction" in opts
    f = Calls("unstack", opts["AggregationFunction"], {}) if given else None
    aggregate = (lambda x: f([x], 1, {})[0]) if given else default_aggregate(v, name)
    row = {k: g for g, rows in enumerate(parts) for k in rows}
    empty = None
    out = []
    for q in kinds:
        cells = [[] for _ in parts]
        for k in q:
            if k in row:
                cells[row[k]].append(k)
        got = []
        for k in cells:
            if k:
                x = aggregate(rows_of(v, k))
                if _m._numel(x) != 1:
                    raise _err("unstack: the aggregation of '%s' must give one value for each place, not a %s array%s."
                               % (name, _m._dimstr(_m._dims(x)), "" if given else " of different values: give AggregationFunction"),
                               "MATLAB:table:unstack:NonscalarAggregationResult")
            else:
                if empty is None:
                    empty = aggregate(rows_of(v, [])) if given else gap(v, name)
                    if _m._numel(empty) == 0:
                        empty = gap(v, name)
                    elif _m._numel(empty) != 1:
                        raise _err("unstack: the aggregation function must give one value, or an empty array, for an empty array.",
                                   "MATLAB:table:unstack:NonscalarAggregationResult")
                x = empty
            got.append(x)
        if len({_m.class_(x) for x in got}) > 1:
            raise _err("unstack: aggregated values of different classes are not supported in Sagebrush.")
        out.append(alike(got, name))
    first = [k[0] for k in parts]
    # (the grouping variables, the constant ones, then the new ones: the constant ones' place is not confirmed)
    every = [t.names[j] for j in by + const] + names
    u = Table([rows_of(t.vars[j], first) for j in by + const] + out, check_names(every, len(every), t.dims), len(first), None, t.dims)
    return [u, column([k + 1.0 for k in first])] if nargout > 1 else u


def rows2vars_(t, *args):
    """rows2vars(T1, VariableNamesSource=, DataVariables=, VariableNamingRule=): a table whose variables are T1's rows"""
    a_table("rows2vars", t)
    opts = options("rows2vars", args, ("VariableNamesSource", "DataVariables", "VariableNamingRule"))
    rule = word(opts.get("VariableNamingRule", Char("modify")), "rows2vars: VariableNamingRule", ("modify", "preserve"))
    source = one_variable("rows2vars", "VariableNamesSource", t, opts["VariableNamesSource"]) if "VariableNamesSource" in opts else None
    c = variables("rows2vars", "DataVariables", t, opts["DataVariables"]) if "DataVariables" in opts else [
        j for j in range(len(t.vars)) if j != source]
    if source in c:
        raise _err("rows2vars: DataVariables can't have the variable of VariableNamesSource.")
    if not c:
        raise _err("rows2vars: a table without variables to reorient is not supported in Sagebrush.")
    head = "OriginalVariableNames"
    if source is None and t.rows is None:
        names = ["Var%d" % (i + 1) for i in range(t.n)]
    else:
        names = modified(list(t.rows) if source is None else as_names(t.vars[source], "rows2vars"), rule, [head])
    vals = [t.vars[j] for j in c]
    if any(type(v) in (Table, Char, _m.Struct) or len(_m._dims(v)) > 2 for v in vals):
        raise _err("rows2vars: variables that are tables, structures, character arrays or have more than two dimensions are not supported in "
                   "Sagebrush yet.")
    numbers = all(_m._isnumlike(v) for v in vals)
    alike_ = numbers or len({_m.class_(v) for v in vals}) == 1
    if not alike_ and not (any(type(v) is Cell for v in vals) and all(type(v) is Cell or _m._isnumlike(v) for v in vals)):
        raise _err("rows2vars: variables of the classes %s together are not supported in Sagebrush yet." % ", ".join(sorted({_m.class_(v) for v in vals})))
    if any(type(v) is Cell and width(v) != 1 for v in vals):
        raise _err("rows2vars: a cell array with several columns is not supported in Sagebrush yet.")
    out = []
    if alike_ and len({width(v) for v in vals}) == 1:
        joined = _m.vcat([_m.cp(v) for v in vals]) if len(vals) > 1 else vals[0]
        out = [rows_of(joined, [q * t.n + i for q in range(len(vals))]) for i in range(t.n)]
    else:
        out = [Cell([_m.cp(v.a[i]) if type(v) is Cell else rows_of(v, [i]) for v in vals], (len(vals), 1)) for i in range(t.n)]
    return Table([cellstr([t.names[j] for j in c], (len(c), 1))] + out, [head] + names, len(c))

# ------------------------------------------------------------------ vartype


class VarType(ValueObj):
    """a subscript that chooses a table's variables by their class"""
    __slots__ = ("kind",)
    mclass = "vartype"
    shape = (1, 1)

    def __init__(self, kind):
        self.kind = kind

    @property
    def a(self):
        raise _err("A vartype is a subscript for a table's variables, T(:, vartype(\"numeric\")), and has no other use.")

    def copy(self):
        return self

    def brief(self, in_cell):
        return "1×1 vartype" if in_cell else "[1×1 vartype]"

    def blocks(self):
        raise _err("Display of a vartype subscript is not supported in Sagebrush.")

    def getprop(self, name):
        raise _err("Dot indexing into a vartype subscript is not supported.")

    def setprop(self, name, v):
        raise _err("Assignment into a vartype subscript is not supported.")

    def equal(self, other, nan_equal):
        return type(other) is VarType and self.kind == other.kind

    def has(self, v):
        if self.kind == "cellstr":
            return call("iscellstr", 1, v) is True
        return bool(_m._B["isa"].call(1, [v, Char(self.kind)]))

    def chosen(self, t):
        """(what Table.var_places asks: the places, and the names of variables to add)"""
        return [j for j, v in enumerate(t.vars) if self.has(v)], []


def vartype_(kind):
    """vartype(type): a subscript for the variables of a class, or of isa's "numeric", "float" or "integer", or "cellstr\""""
    s = _m._text(kind) if _m._istext(kind) else None
    if not s:
        raise _err("vartype: the type must be a string scalar or a character vector.")
    return VarType(s)

# ------------------------------------------------------------------ addprop, rmprop


def addprop_(t, names, types):
    """addprop(T, names, types): a table with custom properties, each "table" or "variable" """
    if type(t) is not Table:
        raise _err("addprop of a value of class %s is not supported in Sagebrush: only a table's custom properties are." % _m.class_(t))
    names, types = texts(names, "addprop: propertyNames"), texts(types, "addprop: propertyTypes")
    if len(names) != len(types):
        raise _err("addprop: the number of property types must equal the number of property names.")
    old = of_table(t)
    props = dict(old.props)
    for n, k in zip(names, types):
        if k not in ("table", "variable"):
            raise _err("addprop: a property's type must be \"table\" or \"variable\".")
        if not _m._B["isvarname"].call(1, [Char(n)]):
            raise _err("addprop: '%s' is not a valid name for a property." % n)
        if n in props or n in PROPS:
            raise _err("addprop: the table has a property '%s' already." % n)
        props[n] = (k == "variable", _m._empty_double())
    out = t.copy()
    out.meta[KEY] = Custom(props, len(t.vars))
    return out


def rmprop_(t, names):
    """rmprop(T, names): a table without these custom properties"""
    a_table("rmprop", t)
    names = texts(names, "rmprop: propertyNames")
    old = of_table(t)
    for n in names:
        if n not in old.props:
            raise _err("rmprop: '%s' is not a custom property of the table." % n)
    out = t.copy()
    props = {k: v for k, v in old.props.items() if k not in names}
    out.meta.pop(KEY, None)
    if props:
        out.meta[KEY] = Custom(props, old.count)
    return out

# ------------------------------------------------------------------ summary

BASIC = ("nummissing", "min", "median", "max", "mean", "std")
TITLES = {"nummissing": "NumMissing", "min": "Min", "median": "Median", "max": "Max", "q1": "Q1", "q3": "Q3", "mean": "Mean", "std": "Std",
          "var": "Var", "mode": "Mode", "range": "Range", "sum": "Sum", "numunique": "NumUnique"}


def is_time(v):
    return _m.class_(v) in ("datetime", "duration")


def is_cellstr(v):
    return type(v) is Cell and call("iscellstr", 1, v) is True


def applicable(v, stats):
    """the statistics of those asked for that a value of v's class has, in their order"""
    kind = _m.class_(v)
    if type(v) in (Str, StrArr) or is_cellstr(v):
        return [s for s in stats if s in ("nummissing", "numunique")]
    if kind == "logical":
        if "asked" in stats:
            raise _err("summary: statistics other than the default ones of logical values are not supported in Sagebrush yet.")
        return [s for s in stats if s == "counts"]
    if is_time(v):
        if set(stats) - set(BASIC) - {"asked", "counts"}:
            raise _err("summary: statistics other than the default ones of %s values are not supported in Sagebrush yet." % kind)
        return [s for s in stats if s in BASIC]
    if kind in ("int64", "uint64"):
        return [s for s in stats if s in TITLES and s not in ("std", "var")]
    return [s for s in stats if s in TITLES] if _m._isnumlike(v) else []


def statistic(s, v, dim):
    """one statistic along dimension dim, missing values left out"""
    d = float(dim)
    if s == "nummissing":
        return call("sum", 1, call("ismissing", 1, v), d)
    if s in ("min", "max"):
        return call(s, 1, v, _m._empty_double(), d)
    if s == "numunique":
        def count(x):
            gone = np.asarray(_m._arr(call("ismissing", 1, x))).reshape(-1)
            rest = rows_of(x, np.nonzero(~gone)[0].tolist())
            return float(_m._numel(call("unique", 1, rest))) if height(rest) else 0.0
        w = v if dim == 1 else _m._B["transpose"].call(1, [v])
        out = column([count(col_of(w, j)) for j in range(width(w))])
        return _m._B["transpose"].call(1, [out]) if dim == 1 else out
    if s == "range":
        return _m._B["minus"].call(1, [statistic("max", v, dim), statistic("min", v, dim)])
    if s in ("q1", "q3"):
        return call("quantile", 1, v, 0.25 if s == "q1" else 0.75, d)
    if s == "mode":
        return call("mode", 1, v, d)
    if _m.class_(v) in _m._INTS and s in ("std", "var"):
        v = _m._B["double"].call(1, [v])
    if s in ("std", "var") and not is_time(v):
        return call(s, 1, v, 0.0, d, Char("omitnan"))
    return call(s, 1, v, d, Char("omitnan")) if not is_time(v) else call(s, 1, v, Char("omitnan"))


def cell_text(x):
    if isinstance(x, ValueObj) and type(x) not in (Str, StrArr):
        return x.texts()[0]
    return _m._disp_text(x).strip()


def elements_of(r):
    """the values of a statistic of columns, one for each"""
    return [col_of(r, j) for j in range(_m._numel(r))] if _m._numel(r) != 1 else [r]


def asked(opts):
    v = opts.get("Statistics", Char("default"))
    if _m._iscallable(v) or type(v) is Cell and any(_m._iscallable(x) for x in v.a):
        raise _err("summary: a function handle in Statistics is not supported in Sagebrush yet.")
    out = []
    for s in texts(v, "summary: Statistics"):
        s = s.lower()
        if s in ("allstats", "nnz"):
            raise _err("summary: Statistics=\"%s\" is not supported in Sagebrush yet." % s)
        if s not in TITLES and s not in ("default", "none", "counts"):
            raise _err("summary: '%s' is not a statistic." % s)
        for x in BASIC + ("counts",) if s == "default" else () if s == "none" else (s,):
            if x not in out:
                out.append(x)
        if s in TITLES:
            # (a logical variable has these only when they are named)
            out.append("asked")
    return out


def aligned(blocks, w):
    """columns of right-aligned text, two spaces on both sides of each block, centered in the width of its title"""
    out = []
    for title, col in blocks:
        inside = max(len(s) for s in col) + 4
        full = max(inside, len(title))

        def middle(s):
            left = (full - len(s)) // 2
            return " " * left + s + " " * (full - len(s) - left)
        out.append((middle(title), [middle((s.rjust(inside - 2) + "  ") if s else "") for s in col]))
    return out


def write_out(parts):
    """parts of the display, a blank line between them"""
    loose = _m._format["spacing"] == "loose"
    gap = "\n\n" if loose else "\n"
    _m._write(("\n" if loose else "") + gap.join(p for p in parts if p) + gap)


def described(v, name, t, j, stats):
    """a variable's line in the display"""
    d = _m._dims(v)
    kind = "cell array of character vectors" if is_cellstr(v) else _m.class_(v)
    notes = []
    if _m.class_(v) == "logical" and "counts" in stats:
        if width(v) != 1:
            raise _err("summary: the counts of a logical variable of several columns are not supported in Sagebrush yet.")
        notes.append("%d true" % np.count_nonzero(_m._arr(v)))
    notes += [x for x in (note(t, "VariableUnits", j), note(t, "VariableDescriptions", j)) if x]
    return "    %s: %s%s%s" % (name, "%d-column " % d[1] if d[1] != 1 else "", kind, " (%s)" % ", ".join(notes) if notes else "")


def note(t, prop, j):
    s = t.meta.get(prop)
    return s[j] if s else ""


def summary_table(nargout, t, said, opts):
    high = word(opts.get("Detail", Char("low")), "summary: Detail", ("low", "high")) == "high"
    stats = asked(opts)
    if "DataVariables" in opts:
        c, _ = picked("summary", t, opts["DataVariables"])
    else:
        c = list(range(len(t.vars)))
    for j in c:
        v = t.vars[j]
        kind = _m.class_(v)
        if len(_m._dims(v)) > 2 or type(v) in (Table, _m.Struct, Char) or type(v) is Cell and not is_cellstr(v) or kind == "categorical":
            raise _err("summary: the variable '%s' of class %s is not supported in Sagebrush yet." % (t.names[j], kind))
        if _m._isnumlike(v) and _m._arr(v).dtype.kind == "c":
            raise _err("summary of complex values is not supported in Sagebrush.")
    if not t.n or not c:
        raise _err("summary of a table without rows or variables is not supported in Sagebrush.")
    have = {j: applicable(t.vars[j], stats) for j in c}
    got = {j: {s: statistic(s, t.vars[j], 1) for s in have[j] if s != "counts"} for j in c}
    if nargout:
        if t.meta.get(KEY):
            raise _err("summary: a structure for a table with custom properties is not supported in Sagebrush yet.")
        from _matlab_json import make_valid_name
        fields = [make_valid_name(t.names[j]) for j in c]
        if len(set(fields)) != len(fields):
            raise _err("summary: variable names that become the same field name are not supported in Sagebrush yet.")
        out = []
        for j in c:
            v = t.vars[j]
            if is_time(v) or "counts" in have[j]:
                raise _err("summary: a structure for the variable '%s' of class %s is not supported in Sagebrush yet." % (t.names[j], _m.class_(v)))
            s = {"Size": _m._box(np.array([[float(x)] for x in _m._dims(v)])), "Type": Char(_m.class_(v)),
                 "Description": Char(note(t, "VariableDescriptions", j)), "Units": Char(note(t, "VariableUnits", j)),
                 "Continuity": _m._empty_double()}
            s.update((TITLES[k], x) for k, x in got[j].items())
            out.append(_m._struct1(s))
        return _m._struct1(dict(zip(fields, out)))
    if high:
        raise _err("summary: the display with Detail=\"high\" is not supported in Sagebrush yet.")
    about = t.meta.get("Description")
    parts = ["%s%s table" % (said + ": " if said else "", _m._dimstr(t.shape)), "Description: " + about if about else "", "Variables:",
             "\n".join(described(t.vars[j], t.names[j], t, j, stats) for j in c)]
    used = [s for s in stats if any(s in got[j] for j in c)]
    if used:
        side, cols = [], [[] for _ in used]
        for j in c:
            if got[j]:
                w = width(t.vars[j])
                side += [t.names[j]] if w == 1 else ["%s(:,%d)" % (t.names[j], q + 1) for q in range(w)]
                for s, col in zip(used, cols):
                    col += [cell_text(x) for x in elements_of(got[j][s])] if s in got[j] else [""] * w
        lead = max(len(s) for s in side)
        blocks = aligned([(TITLES[s], col) for s, col in zip(used, cols)], lead)
        parts += ["Statistics for applicable variables:", " " * (4 + lead) + "".join("    " + h for h, _ in blocks),
                  "\n".join("    " + s.ljust(lead) + "".join("    " + col[i] for _, col in blocks) for i, s in enumerate(side))]
    write_out(parts)
    return _m.NOVAL


def summary_array(nargout, a, said, dim, opts):
    if set(opts) - {"Statistics"}:
        raise _err("summary: %s is only for tables." % sorted(set(opts) - {"Statistics"})[0])
    d = _m._dims(a)
    if type(a) is _m.Sparse or not (_m._isnumlike(a) or type(a) in (Str, StrArr) or is_cellstr(a)) or type(a) is Char or _m.class_(a) == "logical" \
            or _m._isnumlike(a) and _m._arr(a).dtype.kind == "c":
        raise _err("summary of a value of class %s%s is not supported in Sagebrush yet." % (
            _m.class_(a), " (complex)" if _m._isnumlike(a) and type(a) is not _m.Sparse and _m._arr(a).dtype.kind == "c" else ""))
    if len(d) > 2 or 0 in d:
        raise _err("summary of an empty array, or of one with more than two dimensions, is not supported in Sagebrush yet.")
    if dim is None:
        dim = 1 if d[0] != 1 else 2 if d[1] != 1 else 1
    elif not _m._isnumlike(dim) or _m._numel(dim) != 1 or _m._scalar(dim) not in (1, 2):
        raise _err("summary: a dimension other than 1 and 2 is not supported in Sagebrush yet.")
    dim = int(_m._scalar(dim)) if type(dim) is not int else dim
    stats = [s for s in applicable(a, asked(opts)) if s != "counts"]
    got = {s: statistic(s, a, dim) for s in stats}
    if nargout:
        s = {"Size": _m._box(np.array([[float(x)] for x in d])), "Type": Char(_m.class_(a))}
        s.update((TITLES[k], x) for k, x in got.items())
        return _m._struct1(s)
    parts = ["%s%s %s" % (said + ": " if said else "", _m._dimstr(d), "cell array of character vectors" if type(a) is Cell else _m.class_(a))]
    if stats and dim == 1:
        lead = max(len(TITLES[s]) for s in stats)
        rows = [[cell_text(x) for x in elements_of(got[s])] for s in stats]
        blocks = aligned([("", list(col)) for col in zip(*rows)], lead)
        parts.append("\n".join("    " + TITLES[s].ljust(lead) + "".join("    " + col[i] for _, col in blocks) for i, s in enumerate(stats)))
    elif stats:
        cols = [shown_column(got[s], TITLES[s]) for s in stats]
        parts += ["".join("    " + c.name for c in cols), "\n".join("".join("    " + c.rows[i] for c in cols) for i in range(d[0]))]
    write_out(parts)
    return _m.NOVAL


def summary_(nargout, a, *args):
    """summary(A, dim, Statistics=, Detail=, DataVariables=): shows the statistics of an array or of a table's variables;
    s = summary(A): as a structure"""
    said = (caller_names() + [""])[0]
    dim = args[0] if len(args) % 2 else None
    opts = options("summary", args[1:] if len(args) % 2 else args, ("Detail", "Statistics", "DataVariables"))
    if type(a) is Table:
        if dim is not None:
            raise _err("summary: a dimension can't be given for a table.")
        return summary_table(nargout, a, said, opts)
    return summary_array(nargout, a, said, dim, opts)
