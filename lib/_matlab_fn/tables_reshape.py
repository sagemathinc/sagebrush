"""stack, unstack, rows2vars, varfun, rowfun, summary, vartype, addprop and rmprop
(lib/_matlab_fn/__init__.py: a file for each area, loaded at its first call).

What they do is in lib/_matlab_fn/_table_reshape.py, imported by a call and not here: it loads tables_table.py, which registers
functions of its own."""

from _matlab_fn import bi, bs


def _do():
    from _matlab_fn import _table_reshape
    return _table_reshape


@bs("varfun")
def varfun_(func, t, *args):
    """varfun(func, A, InputVariables=, GroupingVariables=, OutputFormat=, ErrorHandler=): func of each variable"""
    return _do().varfun_(func, t, *args)


@bs("rowfun")
def rowfun_(func, t, *args):
    """rowfun(func, A, InputVariables=, GroupingVariables=, OutputVariableNames=, ...): func of each row, or group of rows"""
    return _do().rowfun_(func, t, *args)


@bi("stack")
def stack_(nargout, t, vars, *args):
    """[S, iu] = stack(U, vars, ConstantVariables=, NewDataVariableName=, IndexVariableName=): variables interleaved into one"""
    return _do().stack_(nargout, t, vars, *args)


@bi("unstack")
def unstack_(nargout, t, vars, ivar, *args):
    """[U, is] = unstack(S, vars, ivar, GroupingVariables=, ConstantVariables=, NewDataVariableNames=, AggregationFunction=,
    VariableNamingRule=): a variable's values distributed over new variables, one for each value of ivar"""
    return _do().unstack_(nargout, t, vars, ivar, *args)


@bs("rows2vars")
def rows2vars_(t, *args):
    """rows2vars(T1, VariableNamesSource=, DataVariables=, VariableNamingRule=): a table whose variables are T1's rows"""
    return _do().rows2vars_(t, *args)


@bs("vartype")
def vartype_(kind):
    """vartype(type): a subscript for the variables of a class, or of isa's "numeric", "float" or "integer", or "cellstr\""""
    return _do().vartype_(kind)


@bs("addprop")
def addprop_(t, names, types):
    """addprop(T, names, types): a table with custom properties, each "table" or "variable" """
    return _do().addprop_(t, names, types)


@bs("rmprop")
def rmprop_(t, names):
    """rmprop(T, names): a table without these custom properties"""
    return _do().rmprop_(t, names)


@bi("summary")
def summary_(nargout, a, *args):
    """summary(A, dim, Statistics=, Detail=, DataVariables=): shows the statistics of an array or of a table's variables;
    s = summary(A): as a structure"""
    return _do().summary_(nargout, a, *args)
