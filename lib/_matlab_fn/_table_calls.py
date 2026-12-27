"""The table's own versions of operators and of functions that exist for arrays (lib/_matlab_fn/tables_table.py loads this file).

Rules: MathWorks' pages "Rules for Table and Timetable Mathematics" and "Direct Calculations on Tables and Timetables", and
each function's page."""

import numpy as np

import _matlab as _m
from _matlab import COLON, Cell, Str, StrArr, ValueObj, _err
from _matlab_fn import overload
from _matlab_fn.tables_table import PER_VARIABLE, Table, col_of, height, options, flag, rows_of, texts, unique_names, width

COMPARE = ("eq", "ne", "lt", "le", "gt", "ge")
LOGIC = ("and", "or", "not", "xor")
OPERATORS = ("plus", "minus", "times", "rdivide", "ldivide", "power", "mtimes", "mrdivide", "mldivide", "uminus", "uplus") + COMPARE + LOGIC[:3]
SIGN = {"mtimes": "times", "mrdivide": "rdivide", "mldivide": "ldivide"}


def calculates(name, v, var):
    """refuses a variable whose class has no calculations"""
    if _m._isnumlike(v) and type(v) is not _m.Char:
        return
    if isinstance(v, ValueObj) and type(v) is not Table and hasattr(v, "texts"):
        return
    if name in ("eq", "ne") and type(v) in (Str, StrArr):
        return
    raise _err("'%s' is not supported for the table variable '%s' of type %s." % (name, var, _m.class_(v)), "MATLAB:table:math:FunFailed")


def units_after(name, a, b):
    """the units of a's variables after an operator on two tables, by the rules' table"""
    if name in COMPARE + LOGIC:
        return []
    ua, ub = ([t.meta.get("VariableUnits") or [""] * len(t.vars), t.names] for t in (a, b))
    x, y = ua[0], [ub[0][ub[1].index(n)] for n in ua[1]]
    if not any(x) and not any(y):
        return []
    if name in ("plus", "minus", "mod", "rem"):
        for p, q in zip(x, y):
            if p and q and p != q:
                raise _err("Tables whose variables have different units (%s and %s) can't be combined with '%s'." % (p, q, name))
        if x == y:
            return x
    elif name != "power" and all(bool(p) == bool(q) for p, q in zip(x, y)):
        return []
    raise _err("'%s' of tables with these variable units is not supported in Sagebrush yet." % name)


def apply(name, x, y, f=None):
    f = f or _m._B[name].call
    return f(1, [x] if y is None else [x, y])


def lined_up(a, b):
    """b with its variables in a's order, and its rows in the order of a's row names"""
    if a.n != b.n and 1 not in (a.n, b.n) or len(a.vars) != len(b.vars):
        raise _err("Tables in a calculation must have the same size, or one of them must have one row.", "MATLAB:table:math:DimensionMismatch")
    if sorted(a.names) != sorted(b.names):
        raise _err("Tables in a calculation must have variables with the same names.", "MATLAB:table:math:VariableNameMismatch")
    k = None
    if a.rows is not None and b.rows is not None and a.n == b.n and a.rows != b.rows:
        at = {r: i for i, r in enumerate(b.rows)}
        if set(at) != set(a.rows):
            raise _err("Tables in a calculation must have the same row names.", "MATLAB:table:math:RowNameMismatch")
        k = [at[r] for r in a.rows]
    return [rows_of(b.vars[b.names.index(n)], k) for n in a.names]


def operator(name, a, b):
    """a table and a number, array or table; or one table (b None)"""
    if name == "colon":
        raise _err("A range can't be made of tables.")
    if name in SIGN:
        other = b if name != "mldivide" else a
        if type(other) is Table or _m._numel(other) != 1:
            if name != "mtimes" or type(a) is Table and (type(b) is Table or _m._numel(b) != 1) or type(b) is Table and _m._numel(a) != 1:
                raise _err("Matrix operations on a table are not supported in Sagebrush yet: use .*, ./ and .\\ for each element.")
        name = SIGN[name]
    t = a if type(a) is Table else b
    if b is None:
        return each(name, t)
    if type(a) is Table and type(b) is Table:
        for q in (a, b):
            for v, n in zip(q.vars, q.names):
                calculates(name, v, n)
        units = units_after(name, a, b)
        rest = lined_up(a, b)
        # (one row goes with each of the other's, and so with none)
        n = b.n if a.n == 1 else a.n
        # (names of rows: a's, or the only ones there are)
        rows = a.rows if a.rows is not None and a.n == n else b.rows if b.n == n else None
        out = a.with_vars([apply(name, x, y) for x, y in zip(a.vars, rest)], None, n, None if rows is None else list(rows))
        out.meta["VariableUnits"] = list(units)
        return out
    x = b if t is a else a
    if not _m._isnumlike(x) or type(x) is _m.Char:
        raise _err("The other operand of a calculation with a table must be a table, or a numeric or logical array, not %s." % _m.class_(x),
                   "MATLAB:table:math:InvalidInput")
    d = _m._dims(x)
    if len(d) > 2 or d[0] not in (1, t.n) or d[1] not in (1, len(t.vars)):
        raise _err("Arrays have incompatible sizes for this operation.", "MATLAB:sizeDimensionsMustMatch")
    if any(t.meta.get("VariableUnits") or ()) and name not in COMPARE + LOGIC:
        raise _err("'%s' of an array and a table with variable units is not supported in Sagebrush yet." % name)
    if d[1] > 1 and any(width(v) != 1 for v in t.vars):
        raise _err("An array of several columns and a table with multicolumn variables is not supported in Sagebrush yet.")
    out = []
    for j, (v, n) in enumerate(zip(t.vars, t.names)):
        calculates(name, v, n)
        y = x if d[1] == 1 else col_of(x, j)
        out.append(apply(name, v, y) if t is a else apply(name, y, v))
    return same_rows(t, out, False)


def same_rows(t, vars, units):
    out = t.with_vars(vars, None, t.n, None if t.rows is None else list(t.rows))
    if not units:
        out.meta.pop("VariableUnits", None)
    return out


def each(name, t, *more):
    """a function of one array, on each variable"""
    out = []
    for v, n in zip(t.vars, t.names):
        calculates(name, v, n)
        out.append(_m._B[name].call(1, [v] + list(more)))
    return same_rows(t, out, name in KEEP_UNITS)


KEEP_UNITS = ("abs", "ceil", "fix", "floor", "round", "cumsum", "cummax", "cummin", "uminus", "uplus")
ELEMENTWISE = ("abs", "ceil", "fix", "floor", "round", "acos", "acosd", "acosh", "acot", "acotd", "acoth", "acsc", "acscd", "acsch", "asec",
               "asecd", "asech", "asin", "asind", "asinh", "atan", "atand", "atanh", "cos", "cosd", "cosh", "cospi", "cot", "cotd", "coth",
               "csc", "cscd", "csch", "sec", "secd", "sech", "sin", "sind", "sinh", "sinpi", "tan", "tand", "tanh", "exp", "expm1", "log",
               "log10", "log1p", "log2", "nextpow2", "reallog", "realsqrt", "sqrt")


def have(names):
    return [n for n in names if n in _m._B]


def no_more(name, nargout):
    if nargout > 1:
        raise _err("%s of a table with more than one output is not supported in Sagebrush yet." % name)


def _define():
    for name in OPERATORS:
        def f(nargout, a, b=None, name=name):
            return operator(name, a, b)
        overload(Table, name)(f)
    # (the operators themselves, which a program's a.^b calls directly: one more look at the operands' types, only in a
    # program that has a table; the others ask a class of values already)
    for name, py in (("power", "power"), ("and", "and_"), ("or", "or_"), ("not", "not_"), ("uplus", "uplus"), ("mldivide", "mldivide"),
                     ("ldivide", "ldivide")):
        def g(a, b=None, name=name, old=getattr(_m, py)):
            if type(a) is Table or type(b) is Table:
                return operator(name, a, b)
            return old(a) if name in ("not", "uplus") else old(a, b)
        setattr(_m, py, g)
    for name in have(ELEMENTWISE):
        def f(nargout, t, *more, name=name):
            no_more(name, nargout)
            if type(t) is not Table or any(type(x) is Table for x in more):
                raise _err("%s: only the first argument may be a table." % name)
            return each(name, t, *more)
        overload(Table, name)(f)
    for name in have(("xor", "mod", "rem", "atan2", "atan2d", "nthroot", "realpow")):
        def f(nargout, a, b, name=name):
            return operator(name, a, b)
        overload(Table, name)(f)


_define()
