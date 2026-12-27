"""table: the class, its display, indexing with () {} and dots, its properties, and the conversions
(lib/_matlab_fn/__init__.py: a file for each area, loaded at its first call).

A Table holds its variables in order, each an ordinary MATLAB value with as many rows as the table (a matrix, a cell array
or another table counts as one variable), their names, the row names (None without) and the metadata of T.Properties.
Rules are those of MathWorks' pages of table, of each function here, and of "Access Data in Tables"; what those leave
open is refused, or said to be not confirmed where it is decided here. lib/_matlab_fn/_table_calls.py has the table's own
versions of functions that exist for arrays."""

import numpy as np

import _matlab as _m
from _matlab import COLON, Cell, Char, Str, StrArr, Struct, ValueObj, _err
import _matlab_fn as _fns
from _matlab_fn import bi, bs

RESERVED = ("Properties", "RowNames", "VariableNames", ":")
PER_VARIABLE = ("VariableDescriptions", "VariableUnits", "VariableContinuity")
PROPS = ("Description", "UserData", "DimensionNames", "VariableNames", "VariableTypes") + PER_VARIABLE + ("RowNames", "CustomProperties")

# ------------------------------------------------------------------ values as variables


def height(v):
    return _m._dims(v)[0]


def width(v):
    """the columns of a variable, all its dimensions but the first together"""
    return _m._prod(_m._dims(v)[1:])


def rows_of(v, k):
    """the rows k (counted from 0; None: all) of a variable"""
    if k is None:
        return _m.cp(v)
    sub = np.asarray(k, dtype=np.float64).reshape((1, -1)) + 1.0
    return _m.index(v, [sub] + [COLON] * (max(len(_m._dims(v)), 2) - 1))


def col_of(v, j):
    """column j (from 0) of a variable with two dimensions"""
    return _m.index(v, [COLON, float(j + 1)])


def filler(v, k):
    """k rows of the value a growth leaves in a variable like v (the table page's list of initial values)"""
    d = (k,) + tuple(_m._dims(v)[1:])
    if type(v) is Table:
        return Table([filler(x, k) for x in v.vars], list(v.names), k, None if v.rows is None else ["Row%d" % (i + 1) for i in range(k)])
    if type(v) in (Str, StrArr):
        return _m._strarr([None] * _m._prod(d), d)
    if type(v) is Cell:
        return Cell([_m._empty_double() for _ in range(_m._prod(d))], d)
    if type(v) is Struct:
        return Struct([{f: _m._empty_double() for f in v.fields} for _ in range(_m._prod(d))], d, list(v.fields))
    if isinstance(v, ValueObj):
        return v._like([v.fill] * _m._prod(d), d)
    a = np.zeros(_m._stored(d), dtype=_m._arr(v).dtype)
    return Char(a) if type(v) is Char else _m._box(a)


def texts(v, what):
    """a string array, a cell array of character vectors, or one text, as Python strings"""
    if type(v) is Char:
        if len(_m._dims(v)) == 2 and _m._dims(v)[0] <= 1:
            return [v.text()]
    elif type(v) is Str or type(v) is StrArr:
        s = [v.s] if type(v) is Str else list(v.a)
        if None not in s:
            return s
    elif type(v) is Cell and all(_m._istext(x) for x in v.a):
        s = [_m._text(x) for x in v.a]
        if None not in s:
            return s
    elif _m._isnumlike(v) and _m._numel(v) == 0:
        return []
    raise _err("table: %s must be a string array or a cell array of character vectors." % what)


def cellstr(s, shape=None):
    return Cell([Char(x) for x in s], shape or (1, len(s)))


def unique_names(names, taken=()):
    """names with _1, _2, ... put to the ones that repeat an earlier one (as repmat's page shows for tables)"""
    out, seen, every = [], set(taken), set(names)
    for n in names:
        m, k = n, 0
        while m in seen or (k and m in every):
            k += 1
            m = "%s_%d" % (n, k)
        seen.add(m)
        out.append(m)
    return out


def check_names(names, count, dims):
    if len(names) != count:
        raise _err("table: the number of variable names (%d) must equal the number of variables (%d)." % (len(names), count),
                   "MATLAB:table:IncorrectNumberOfVarNames")
    seen = set()
    for n in names:
        if not n:
            raise _err("table: a variable name must be nonempty.", "MATLAB:table:ZeroLengthVarname")
        if n in seen:
            raise _err("Duplicate table variable name: '%s'." % n, "MATLAB:table:DuplicateVarNames")
        if n in RESERVED or n in dims:
            raise _err("table: '%s' is %s and can't be the name of a variable." % (n, "a reserved name" if n in RESERVED else "a dimension's name"),
                       "MATLAB:table:ReservedVarname")
        if len(n) > 2048:
            raise _err("table: a variable name has at most 2048 characters.")
        seen.add(n)
    return names


def check_rows(v, count):
    """row names, their outer spaces removed; None for none"""
    s = [x.strip() for x in texts(v, "RowNames")]
    if not s:
        if count and not (_m._numel(v) == 0):
            raise _err("table: a row name must be nonempty.")
        return None
    if len(s) != count:
        raise _err("table: the number of row names (%d) must equal the number of rows (%d)." % (len(s), count),
                   "MATLAB:table:IncorrectNumberOfRowNames")
    if "" in s:
        raise _err("table: a row name must be nonempty.")
    return distinct_rows(s)


def distinct_rows(s):
    if len(set(s)) != len(s):
        seen = set()
        for x in s:
            if x in seen:
                raise _err("Duplicate table row name: '%s'." % x, "MATLAB:table:DuplicateRowNames")
            seen.add(x)
    if ":" in s:
        raise _err("table: ':' can't be a row's name.")
    return s


def check_dims(v, names):
    s = texts(v, "DimensionNames")
    if len(s) != 2 or "" in s or s[0] == s[1]:
        raise _err("table: DimensionNames must be two nonempty, distinct names.")
    for n in s:
        if n in RESERVED or n in names:
            raise _err("table: '%s' is %s and can't be the name of a dimension." % (n, "a reserved name" if n in RESERVED else "a variable's name"))
    return s


def places(sub, n, names, what):
    """a row or variable subscript as positions from 0 (None: all), and the names of rows or variables it adds"""
    if sub is COLON or type(sub) is Char and sub.text() == ":":
        return None, []
    if type(sub) in (Char, Str, StrArr, Cell):
        known = {} if names is None else {x: i for i, x in enumerate(names)}
        new, out = [], []
        for s in texts(sub, "a %s subscript" % what):
            if s not in known:
                known[s] = n + len(new)
                new.append(s)
            out.append(known[s])
        return out, new
    if not _m._isnumlike(sub) or type(sub) is _m.Sparse:
        raise _err("A table's %s subscript must be numbers, logical values, names or ':', not %s." % (what, _m.class_(sub)))
    a = _m._arr(sub).reshape(-1)
    if a.dtype.kind == "b":
        return np.nonzero(a)[0].tolist(), []
    if a.dtype.kind == "c" or np.any(~(a >= 1)) or np.any(a != np.floor(a)):
        raise _err("A table's %s subscript must be a positive integer or a logical value." % what, "MATLAB:badsubscript")
    return [int(x) - 1 for x in a], []


def beyond(k, n):
    return k is not None and any(i >= n for i in k)

# ------------------------------------------------------------------ the class


class Table(ValueObj):
    __slots__ = ("vars", "names", "n", "rows", "dims", "meta")
    mclass = "table"

    def __init__(self, vars, names, n=None, rows=None, dims=("Row", "Variables"), meta=None):
        self.vars, self.names, self.rows, self.dims, self.meta = vars, names, rows, list(dims), dict(meta or {})
        self.n = n if n is not None else height(vars[0]) if vars else 0

    @property
    def shape(self):
        return (self.n, len(self.vars))

    @property
    def a(self):
        # (what the functions for arrays of elements ask of a value class)
        raise _err("This operation on a table is not supported in Sagebrush yet.")

    def copy(self):
        return Table([_m.cp(v) for v in self.vars], list(self.names), self.n, None if self.rows is None else list(self.rows),
                     self.dims, {k: _m.cp(v) if k == "UserData" else list(v) if type(v) is list else v for k, v in self.meta.items()})

    def with_vars(self, vars, names=None, n=None, rows=None, c=None):
        """another table with this one's metadata: of the same variables unless names are given"""
        meta = dict(self.meta) if names is None else {k: v for k, v in self.meta.items() if k not in PER_VARIABLE}
        if names is not None and "CustomProperties" in meta:
            meta["CustomProperties"] = meta["CustomProperties"].of(c)
        return Table(vars, list(self.names) if names is None else names, self.n if n is None else n, rows, self.dims, meta)

    def brief(self, in_cell):
        return ("%s table" if in_cell else "[%s table]") % _m._dimstr(self.shape)

    # -------------------------------------------------------------- subscripts

    def row_places(self, sub, new=False):
        k, names = places(sub, self.n, self.rows, "row")
        if names and not new:
            raise _err("Unrecognized row name '%s'." % names[0], "MATLAB:table:UnrecognizedRowName")
        if beyond(k, self.n) and not new:
            raise _err("Row index exceeds table dimensions.", "MATLAB:table:RowIndexOutOfRange")
        return (k, names) if new else k

    def var_places(self, sub, new=False):
        k, names = sub.chosen(self) if hasattr(sub, "chosen") else places(sub, len(self.vars), self.names, "variable")
        if names and not new:
            raise _err("Unrecognized table variable name '%s'." % names[0], "MATLAB:table:UnrecognizedVarName")
        if beyond(k, len(self.vars)) and not new:
            raise _err("Variable index exceeds table dimensions.", "MATLAB:table:VarIndexOutOfRange")
        if k is None:
            k = list(range(len(self.vars)))
        return (k, names) if new else k

    def two(self, args):
        if len(args) != 2:
            raise _err("A table is indexed with two subscripts, t(rows,vars) or t{rows,vars}, or by a variable's name, t.name.",
                       "MATLAB:table:%s" % ("LinearSubscript" if len(args) == 1 else "NDSubscript"))
        return args

    def select(self, k, c):
        """the table of rows k (None: all) and variables c"""
        rows = self.rows
        if rows is not None and k is not None:
            rows = unique_names([rows[i] for i in k])
        t = self.with_vars([rows_of(self.vars[j], k) for j in c], unique_names([self.names[j] for j in c]),
                           self.n if k is None else len(k), None if rows is None else list(rows), c)
        for p in PER_VARIABLE:
            if self.meta.get(p):
                t.meta[p] = [self.meta[p][j] for j in c]
        return t

    def paren(self, args):
        r, c = self.two(args)
        return self.select(self.row_places(r), self.var_places(c))

    def braces(self, args):
        r, c = self.two(args)
        return [self.matrix(self.row_places(r), self.var_places(c))]

    def matrix(self, k, c):
        """rows k of variables c joined into one array"""
        if not c:
            return np.zeros((0, self.n if k is None else len(k)))
        parts = [rows_of(self.vars[j], k) for j in c]
        if len(parts) == 1:
            return parts[0]
        kinds = [_m.class_(v) if type(v) in (Cell, Struct, Table) else "" for v in parts]
        for j, x in zip(c, kinds):
            if x != kinds[0]:
                raise _err("Unable to concatenate the table variables '%s' and '%s', because their types are %s and %s."
                           % (self.names[c[0]], self.names[j], _m.class_(self.vars[c[0]]), _m.class_(self.vars[j])),
                           "MATLAB:table:ExtractDataIncompatibleTypeError")
        return _m.hcat(parts)

    # -------------------------------------------------------------- dots

    def var_index(self, name):
        """the position of a variable named, or numbered as in t.(2)"""
        number = getattr(name, "number", None)
        if number is None:
            return self.names.index(name) if name in self.names else None
        if not (number >= 1 and number == int(number)):
            raise _err("A table's variable subscript must be a positive integer or a logical value.", "MATLAB:badsubscript")
        return int(number) - 1

    def getprop(self, name):
        j = self.var_index(name)
        if j is not None and j < len(self.vars):
            return self.vars[j]
        if j is not None:
            raise _err("Variable index exceeds table dimensions.", "MATLAB:table:VarIndexOutOfRange")
        if name == "Properties":
            return Properties(self)
        if name == self.dims[0]:
            return Cell([], (0, 0)) if self.rows is None else cellstr(self.rows, (self.n, 1))
        if name == self.dims[1]:
            return self.matrix(None, list(range(len(self.vars))))
        raise _err("Unrecognized table variable name '%s'." % name, "MATLAB:table:UnrecognizedVarName")

    def setprop(self, name, v):
        if name == "Properties":
            if type(v) is not Properties:
                raise _err("table: Properties is set from another table's Properties.")
            if v.t is not self:
                raise _err("Assigning all of a table's Properties at once is not supported in Sagebrush yet: assign them one by one.")
            return self
        j = self.var_index(name)
        # (t.name = []: the variable deleted.  A 0-by-0 array that isn't written as [] arrives as the same value: it would
        # have the wrong height in any table with rows)
        if type(v) is _m._NullAssign or _m._isempty_double(v) and (j is not None or self.vars):
            if j is None or j >= len(self.vars):
                raise _err("Unrecognized table variable name '%s'." % name, "MATLAB:table:UnrecognizedVarName")
            return self.drop_vars([j])
        if j is None and name == self.dims[0]:
            self.rows = check_rows(v, self.n)
            return self
        if j is None and name == self.dims[1]:
            return self.set_braces([COLON, COLON], v)
        if not self.vars and self.n == 0:
            self.n = height(v)
        elif height(v) != self.n:
            raise _err("To assign to or create a variable in a table, the number of rows must match the height of the table.",
                       "MATLAB:table:RowDimensionMismatch")
        if j is not None and j < len(self.vars):
            self.vars[j] = v
            return self
        if j is not None:
            if j > len(self.vars):
                raise _err("A new table variable must be the next one: a table can't have gaps between its variables.",
                           "MATLAB:table:DiscontiguousVars")
            name = "Var%d" % (j + 1)
        self.add_var(str(name), v)
        return self

    def add_var(self, name, v):
        check_names(self.names + [name], len(self.names) + 1, self.dims)
        self.vars.append(v)
        self.names.append(name)
        for p in PER_VARIABLE:
            if self.meta.get(p):
                self.meta[p] = self.meta[p] + [""]
        if "CustomProperties" in self.meta:
            self.meta["CustomProperties"] = self.meta["CustomProperties"].more(1)

    def drop_vars(self, c):
        keep = [j for j in range(len(self.vars)) if j not in set(c)]
        self.vars, self.names = [self.vars[j] for j in keep], [self.names[j] for j in keep]
        for p in PER_VARIABLE:
            if self.meta.get(p):
                self.meta[p] = [self.meta[p][j] for j in keep]
        if "CustomProperties" in self.meta:
            self.meta["CustomProperties"] = self.meta["CustomProperties"].of(keep)
        return self

    # -------------------------------------------------------------- assignment

    def empty(self):
        return Table([], [], 0)

    def delete(self, args):
        r, c = self.two(args)
        k, c_all = self.row_places(r), c is COLON or type(c) is Char and c.text() == ":"
        if k is None and not c_all:
            return self.drop_vars(self.var_places(c))
        if k is None:
            raise _err("Deleting all rows and all variables of a table at once, t(:,:) = [], is not supported in Sagebrush.")
        if not c_all:
            raise _err("At least one subscript must be ':' when you delete rows or variables by assigning [].",
                       "MATLAB:table:InvalidEmptyAssignment")
        gone = set(k)
        keep = [i for i in range(self.n) if i not in gone]
        self.vars = [rows_of(v, keep) for v in self.vars]
        self.rows = None if self.rows is None else [self.rows[i] for i in keep]
        self.n = len(keep)
        return self

    def targets(self, args, ncols):
        """the rows and variables an assignment names, with the new rows' and variables' names; ncols: how many
        variables the value has, for ':' in a table without any"""
        r, c = self.two(args)
        k, new_rows = self.row_places(r, True)
        fresh = not self.vars
        if fresh and (c is COLON or type(c) is Char and c.text() == ":"):
            c, new_vars = list(range(ncols)), []
        else:
            c, new_vars = self.var_places(c, True)
        if len(set(c)) != len(c):
            raise _err("table: a variable is assigned twice.")
        top = max(c + [-1]) + 1
        if top > len(self.vars) and sorted(set(c) | set(range(len(self.vars)))) != list(range(top)):
            raise _err("A new table variable must be the next one: a table can't have gaps between its variables.",
                       "MATLAB:table:DiscontiguousVars")
        if new_rows and self.rows is None and self.n:
            raise _err("Unrecognized row name '%s'." % new_rows[0], "MATLAB:table:UnrecognizedRowName")
        names = new_vars or ["Var%d" % (j + 1) for j in range(len(self.vars), top)]
        check_names(self.names + names, max(top, len(self.vars)), self.dims)
        return k, c, new_rows, names

    def put(self, k, c, new_rows, names, parts):
        """the variables c of rows k set to parts, one value for each variable; the table grows as needed"""
        n = self.n if k is None else max([self.n] + [i + 1 for i in k])
        have = len(self.vars)
        out = {}
        for j, v in zip(c, parts):
            whole = k is None or n == len(k) and list(k) == list(range(n))
            if j >= have:
                old = filler(v, n)
            elif n > self.n:
                old = self.grown(self.vars[j], n - self.n)
            else:
                old = _m.cp(self.vars[j])
            if j >= have and whole and height(v) == n:
                out[j] = v
            else:
                out[j] = self.set_rows(old, k, n, v)
        if n > self.n:
            for j in range(have):
                if j not in out:
                    out[j] = self.grown(self.vars[j], n - self.n)
            if have and len([j for j in c if j < have]) < have:
                _m.warning_("The assignment added rows to the table, but did not assign values to all of the table's existing "
                            "variables. Those variables are extended with rows containing default values.", "MATLAB:table:RowsAddedExistingVars")
            if self.rows is not None or new_rows:
                self.rows = distinct_rows((self.rows or []) + (new_rows or ["Row%d" % (i + 1) for i in range(self.n, n)]))
        for j in sorted(out):
            if j < have:
                self.vars[j] = out[j]
            else:
                self.add_var(names[j - have], out[j])
        self.n = n
        return self

    @staticmethod
    def grown(v, k):
        return _m.vcat([v, filler(v, k)]) if height(v) else filler(v, k)

    @staticmethod
    def set_rows(old, k, n, v):
        """old with its rows k (None: all) set to v, whose rows are as many, or one"""
        count = n if k is None else len(k)
        d, e = _m._dims(old)[1:], _m._dims(v)[1:]
        if type(old) is Cell and type(v) is not Cell:
            raise _err("A cell array is needed to assign to a table variable that is a cell array, not %s." % _m.class_(v),
                       "MATLAB:table:InvalidRHS")
        if type(old) in (Str, StrArr) and type(v) is Char:
            v = _m.string_(v)
            e = (1,)
        if height(v) not in (1, count) or (d != e and _m._prod(e) != 1):
            raise _err("Unable to perform assignment because the size of the left side is %d-by-%s and the size of the right side is %s."
                       % (count, "-by-".join("%d" % x for x in d), "-by-".join("%d" % x for x in _m._dims(v))), "MATLAB:subsassigndimmismatch")
        if height(v) == 1 and count != 1 and _m._numel(v) != 1:
            v = rows_of(v, [0] * count)
        if type(old) is Table:
            if type(v) is not Table:
                raise _err("Right hand side of an assignment into a table must be another table or a cell array.", "MATLAB:table:InvalidRHS")
            return old.set_paren([COLON if k is None else np.array([[i + 1.0 for i in k]]).reshape((1, -1)), COLON], v)
        sub = COLON if k is None else np.array([i + 1.0 for i in k]).reshape((1, -1))
        if _m._prod(d) == 0 or count == 0:
            return old
        return _m._assign_paren(old, [sub] + [COLON] * len(d), v)

    def set_paren(self, args, v):
        if type(v) is not Table and type(v) is not Cell:
            raise _err("Right hand side of an assignment into a table must be another table or a cell array.", "MATLAB:table:InvalidRHS")
        d = v.shape
        k, c, new_rows, names = self.targets(args, d[1])
        count = self.n if k is None else len(k)
        if not self.vars and not self.n and k is None:
            count = d[0]
            k = list(range(count))
        one = type(v) is Cell and len(v.a) == 1
        if len(d) > 2 or not one and (d[1] != len(c) or d[0] not in (1, count)):
            raise _err("To assign to a table, the right side must have as many rows and variables as the left: %d-by-%d, not %s."
                       % (count, len(c), "-by-".join("%d" % x for x in d)), "MATLAB:table:assignmentDimensionMismatch")
        if type(v) is Table:
            parts = v.vars
        else:
            parts = []
            for q, j in enumerate(c):
                col = Cell([_m.cp(x) for x in (v.a if one else v.a[q * d[0]:(q + 1) * d[0]])], (1 if one else d[0], 1))
                parts.append(col if j < len(self.vars) and type(self.vars[j]) is Cell else self.unpacked(col, j))
        return self.put(k, c, new_rows, names, [_m.cp(x) for x in parts])

    def unpacked(self, col, j):
        """the contents of a column of cells going into variable j, joined"""
        if j >= len(self.vars):
            return joined_cells(col)
        old = self.vars[j]
        if type(old) in (Str, StrArr):
            col = Cell([_m.string_(x) if type(x) is Char else x for x in col.a], col.shape)
        if any(height(x) != 1 for x in col.a):
            raise _err("table: each cell assigned to a table must hold a value with one row.")
        return _m.vcat(list(col.a)) if col.a else filler(old, 0)

    def set_braces(self, args, v):
        k, c, new_rows, names = self.targets(args, len(self.vars) or 1)
        if type(v) is Table:
            raise _err("Assigning a table with braces is not supported: use parentheses, t(rows,vars) = table.")
        count = self.n if k is None else len(k)
        if type(v) is Char and count and all(j < len(self.vars) and type(self.vars[j]) in (Str, StrArr) for j in c):
            v = _m.string_(v)
        if not self.vars and not self.n and k is None:
            k = list(range(height(v)))
            count = len(k)
        w = [width(self.vars[j]) if j < len(self.vars) else 1 for j in c]
        d = _m._dims(v)
        if _m._numel(v) == 1:
            parts = [v] * len(c)
        else:
            if len(c) == 1 and c[0] >= len(self.vars):
                w = [width(v)]
            if d[0] not in (1, count) or _m._prod(d[1:]) != sum(w) or len(d) > 2 and len(c) > 1:
                raise _err("Unable to perform assignment because the size of the left side is %d-by-%d and the size of the right side is %s."
                           % (count, sum(w), "-by-".join("%d" % x for x in d)), "MATLAB:subsassigndimmismatch")
            if len(c) == 1:
                parts = [v]
            else:
                parts, at = [], 0
                for x in w:
                    parts.append(_m.index(v, [COLON, np.arange(at + 1.0, at + x + 1.0).reshape((-1, 1))]))
                    at += x
        return self.put(k, c, new_rows, names, [_m.cp(x) for x in parts])

    # -------------------------------------------------------------- joining, comparing, operators

    def join(self, vals, dim):
        if dim == 1:
            return vertcat(vals)
        if dim == 2:
            return horzcat(vals)
        raise _err("Tables can be concatenated only along dimension 1 or 2.")

    def equal(self, other, nan_equal):
        if type(other) is not Table or self.shape != other.shape or self.names != other.names or self.rows != other.rows:
            return False
        if not all(_m._isequal2(x, y, nan_equal) for x, y in zip(self.vars, other.vars)):
            return False
        if self.dims != other.dims or {k for k in set(self.meta) | set(other.meta) if not self.same_meta(other, k)}:
            raise _err("isequal of tables that differ only in their properties is not supported in Sagebrush yet.")
        return True

    def same_meta(self, other, k):
        def blank(v):
            return v is None or (not v if type(v) in (list, str) else _m._isempty_double(v))
        x, y = self.meta.get(k), other.meta.get(k)
        if blank(x) or blank(y):
            return blank(x) and blank(y)
        return x == y if type(x) in (list, str) else _m._isequal2(x, y, True)

    def operator(self, name, a, b):
        from _matlab_fn import _table_calls
        return _table_calls.operator(name, a, b)

    # -------------------------------------------------------------- display

    def blocks(self):
        n, c = self.shape
        if not n or not c:
            head = ["  %s empty table" % _m._dimstr(self.shape)]
        else:
            head = ["  table" if n == 1 and c == 1 else "  %s table" % _m._dimstr(self.shape)]
        return head, ["\n".join(self.lines())] if c else [], False

    def lines(self):
        """the names, their underlines and the rows; each variable's block centered under its name, or its name over it"""
        n = self.n
        # (the documentation's layout, the Live Editor's, shows the first 16 rows)
        cut = _m._doc_layout() and n > 16
        t = self.select(list(range(16)), list(range(len(self.vars)))) if cut else self
        cols = [column(v, name) for v, name in zip(t.vars, t.names)]
        side = [""] * t.n if self.rows is None else list(t.rows)
        w = max([len(x) for x in side] + [0])
        lead = " " * (4 + w if self.rows else 0)
        nested = any(c.inner for c in cols)
        gap = [""] if _m._format["spacing"] == "loose" else []
        out = [lead + "".join("    " + c.name for c in cols), lead + "".join("    " + "_" * c.w for c in cols)]
        if nested:
            blank = [" " * c.w for c in cols]
            out += gap + [lead + "".join("    " + (c.inner[q] if c.inner else b) for c, b in zip(cols, blank)) for q in (0, 1)]
            out += [lead + "".join("    " + b for b in blank)] if gap else []
        elif t.n:
            out += gap
        for i in range(t.n):
            out.append(("    " + side[i].ljust(w) if lead else "") + "".join("    " + c.rows[i] for c in cols))
        return out + ["      \u22ee"] if cut else out


def centered(s, w):
    left = (w - len(s)) // 2
    return " " * left + s + " " * (w - len(s) - left)


class column:
    """a variable's block in the display: name, w (its width), rows, and inner (a table's own two header lines)"""

    def __init__(self, v, name):
        self.inner = None
        if type(v) is Table and v.vars:
            cols = [column(x, y) for x, y in zip(v.vars, v.names)]
            if any(c.inner for c in cols):
                raise _err("Display of a table in a table in a table is not supported in Sagebrush yet.")
            rows = ["    ".join(c.rows[i] for c in cols) for i in range(v.n)]
            head = ["    ".join(c.name for c in cols), "    ".join("_" * c.w for c in cols)]
        else:
            rows, head = variable_text(v), None
        inside = max([len(s) for s in rows + (head or [])] + [0])
        self.w = max(inside, len(name))
        self.name = centered(name, self.w)
        self.rows = [centered(s.ljust(inside), self.w) for s in rows]
        if head:
            self.inner = [centered(s.ljust(inside), self.w) for s in head]


def number_text(x, single):
    if x != x:
        return "NaN"
    mode = _m._format["num"]
    if mode not in ("short", "shortG", "long", "longG"):
        raise _err("Display of a table with format %s is not supported in Sagebrush yet." % mode)
    s = "%.*g" % (5 if mode.startswith("short") else 7 if single else 15, x + 0.0)
    return s.replace("inf", "Inf")


def variable_text(v):
    """the rows of a variable's block, of one width: numbers right-aligned, five significant digits in format short;
    text and logical values left-aligned; a matrix's columns four spaces apart"""
    d = _m._dims(v)
    n, c = d[0], _m._prod(d[1:])
    if type(v) is Char and len(d) == 2:
        return v.rows()
    if len(d) > 2 or c == 0 or type(v) is Struct or not (_m._isnumlike(v) or type(v) in (Cell, Str, StrArr) or hasattr(v, "texts")):
        # (its size and class, as an element of a cell array shows: not confirmed)
        return ["%s %s" % (_m._dimstr((1,) + tuple(d[1:])), _m.class_(v))] * n
    if type(v) is Cell:
        cols = [[s[4:] for s in _m._cell_blocks(Cell(v.a[j * n:(j + 1) * n], (n, 1)))[1][0].split("\n")] if n else [] for j in range(c)]
    elif type(v) in (Str, StrArr):
        flat = [v.s] if type(v) is Str else v.a
        flat = ["<missing>" if s is None else '"%s"' % _m._newlines_shown(s) for s in flat]
        cols = [flat[j * n:(j + 1) * n] for j in range(c)]
    elif isinstance(v, ValueObj):
        # (NaT stands at the right of its column, as the pages show it; durations of different lengths at the left, as
        # a timetable's row times: not confirmed for a variable)
        flat = v.texts()
        w = max([len(s) for s in flat] + [0])
        flat = [s.rjust(w) if s == "NaT" else s for s in flat]
        cols = [flat[j * n:(j + 1) * n] for j in range(c)]
    else:
        a = _m._arr(v)
        if a.dtype.kind == "c":
            raise _err("Display of a table with complex numbers is not supported in Sagebrush yet.")
        flat = a.reshape(-1)
        if a.dtype.kind == "b":
            flat = ["true" if x else "false" for x in flat.tolist()]
        elif a.dtype.kind in "iu":
            flat = ["%d" % x for x in flat.tolist()]
        else:
            flat = [number_text(x, a.dtype.itemsize == 4) for x in flat.tolist()]
        # (a logical column is as wide as "false" also when all of it is true)
        w = 5 if a.dtype.kind == "b" else max([len(s) for s in flat] + [0])
        flat = [s.ljust(w) if a.dtype.kind == "b" else s.rjust(w) for s in flat]
        cols = [flat[j * n:(j + 1) * n] for j in range(c)]
    widths = [max([len(s) for s in col] + [0]) for col in cols]
    rows = ["    ".join(col[i].ljust(w) for col, w in zip(cols, widths)) for i in range(n)]
    cut = min([len(s) - len(s.lstrip(" ")) for s in rows] + [len(rows[0]) if rows else 0])
    return [s[cut:] for s in rows]

# ------------------------------------------------------------------ T.Properties


def _custom():
    from _matlab_fn import _table_custom
    return _table_custom


class Properties(ValueObj):
    """T.Properties: a view of its table"""
    __slots__ = ("t",)
    mclass = "matlab.tabular.TableProperties"
    shape = (1, 1)

    def __init__(self, t):
        self.t = t

    @property
    def a(self):
        raise _err("This operation on a table's Properties is not supported in Sagebrush yet.")

    def copy(self):
        return Properties(self.t.copy())

    def brief(self, in_cell):
        return "1×1 %s" % self.mclass if in_cell else "[1×1 %s]" % self.mclass

    def getprop(self, name):
        t = self.t
        if name == "VariableNames":
            return cellstr(t.names, (1, len(t.names)))
        if name == "RowNames":
            return Cell([], (0, 0)) if t.rows is None else cellstr(t.rows, (t.n, 1))
        if name == "DimensionNames":
            return cellstr(t.dims)
        if name == "VariableTypes":
            return _m._strarr([_m.class_(v) for v in t.vars], (1, len(t.vars)))
        if name == "Description":
            return Char(t.meta.get(name, ""))
        if name == "UserData":
            return t.meta.get(name, _m._empty_double())
        if name == "VariableContinuity":
            if t.meta.get(name):
                raise _err("table: reading VariableContinuity is not supported in Sagebrush yet.")
            return _m._empty_double()
        if name in PER_VARIABLE:
            s = t.meta.get(name)
            return cellstr(s) if s else Cell([], (0, 0))
        if name == "CustomProperties":
            return _custom().of_table(t)
        raise self.unknown(name)

    @staticmethod
    def unknown(name):
        return _err("Unrecognized table property '%s'." % name, "MATLAB:table:UnrecognizedProperty")

    def setprop(self, name, v):
        t = self.t
        if type(v) is _m._NullAssign:
            v = v.v
        if name == "VariableNames":
            t.names = check_names(texts(v, name), len(t.vars), t.dims)
        elif name == "RowNames":
            t.rows = check_rows(v, t.n)
        elif name == "DimensionNames":
            t.dims = check_dims(v, t.names)
        elif name == "VariableTypes":
            kinds = texts(v, name)
            if len(kinds) != len(t.vars):
                raise _err("table: VariableTypes needs one type for each variable.")
            t.vars = [x if _m.class_(x) == k else as_type(x, k) for x, k in zip(t.vars, kinds)]
        elif name == "Description":
            t.meta[name] = texts(v, name)[0] if _m._numel(v) or type(v) is Str else ""
        elif name == "UserData":
            t.meta[name] = v
        elif name in ("VariableDescriptions", "VariableUnits"):
            s = texts(v, name)
            if s and len(s) != len(t.vars):
                raise _err("table: %s needs one text for each variable, or none." % name)
            t.meta[name] = s
        elif name == "VariableContinuity":
            raise _err("table: setting VariableContinuity is not supported in Sagebrush yet.")
        elif name == "CustomProperties" and type(v) is _custom().Custom and v.count == len(t.vars):
            t.meta[name] = v
        else:
            raise self.unknown(name)
        return self

    def blocks(self):
        t = self.t
        types = "    ".join('"%s"' % _m.class_(v) for v in t.vars)

        def shown(name):
            v = self.getprop(name)
            if type(v) is Cell:
                if not v.a:
                    return "{}"
                if v.shape[0] == 1:
                    return "{%s}" % "  ".join("'%s'" % x.text() for x in v.a)
            return _m._brief(v, False)
        pairs = [(p, "[%s]" % types if p == "VariableTypes" else shown(p)) for p in PROPS[:-1]]
        custom = self.getprop("CustomProperties")
        if not custom.props:
            pairs.append(("CustomProperties", "No custom properties are set."))
        body = ["%s: %s" % (p.rjust(24), s) for p, s in pairs]
        body += custom.lines() if custom.props else ["      Use addprop and rmprop to modify CustomProperties."]
        return ["  TableProperties with properties:"], ["\n".join(body)], True


def as_type(v, kind):
    """a variable converted to the class named"""
    if kind == "string" or kind == "cellstr":
        return _m._B[kind].call(1, [v])
    if kind in ("double", "single", "logical") or kind in _m._INTS:
        if _m._isnumlike(v):
            return _m._B[kind].call(1, [v])
    raise _err("Converting a table variable from %s to %s is not supported in Sagebrush yet." % (_m.class_(v), kind))

# ------------------------------------------------------------------ concatenation


def first_meta(tables, t):
    """t with the first nonempty value of each property that isn't the variables' own"""
    for p in ("Description", "UserData"):
        for x in tables:
            v = x.meta.get(p)
            if v is not None and (v if type(v) is str else _m._numel(v)):
                t.meta[p] = v if type(v) is str else _m.cp(v)
                break
    for x in tables:
        if x.dims != ["Row", "Variables"] and not set(x.dims) & set(t.names):
            t.dims = list(x.dims)
            break
    return t


def nothing(v):
    return _m._isempty_double(v) or type(v) is Table and not v.vars and not v.n


def alike(parts, name):
    """vertical concatenation of one variable's parts"""
    if len({type(v) in (Cell, Struct, Table) and type(v) for v in parts}) > 1:
        raise _err("Unable to concatenate the table variable '%s' because it is a cell array, a structure or a table in one table "
                   "and not in another." % name, "MATLAB:table:vertcat:VertcatCellAndNonCell")
    if len({tuple(_m._dims(v)[1:]) for v in parts}) > 1:
        raise _err("Unable to concatenate the table variable '%s' because its sizes differ." % name, "MATLAB:table:vertcat:VertcatMethodFailed")
    full = [v for v in parts if height(v)]
    return _m.vcat(full) if len(full) > 1 else _m.cp(full[0] if full else parts[0])


def vertcat(vals):
    vals = [v for v in vals if not nothing(v)]
    tables = [v for v in vals if type(v) is Table]
    if not tables:
        return Table([], [], 0)
    first = tables[0]
    names = first.names
    parts = [[] for _ in names]
    rows, at, any_rows = [], 0, any(t.rows is not None for t in tables)
    for v in vals:
        if type(v) is Table:
            if sorted(v.names) != sorted(names):
                raise _err("All tables being vertically concatenated must have the same variable names.", "MATLAB:table:vertcat:UnequalVarNames")
            for p, x in zip(parts, names):
                p.append(v.vars[v.names.index(x)])
            k = v.n
        elif type(v) is Cell and len(v.shape) == 2 and v.shape[1] == len(names):
            k = v.shape[0]
            for j, p in enumerate(parts):
                col = Cell(v.a[j * k:(j + 1) * k], (k, 1))
                p.append(col if type(first.vars[j]) is Cell else first.unpacked(col, j))
        else:
            raise _err("Only tables, and cell arrays with a column for each variable, can be concatenated vertically with a table.",
                       "MATLAB:table:vertcat:InvalidInput")
        rows += v.rows if type(v) is Table and v.rows is not None else ["Row%d" % (at + i + 1) for i in range(k)]
        at += k
    t = first.with_vars([alike(p, x) for p, x in zip(parts, names)], None, at, distinct_rows(rows) if any_rows else None)
    for p in PER_VARIABLE:
        for x in tables:
            if x.meta.get(p):
                t.meta[p] = [x.meta[p][x.names.index(n)] for n in names]
                break
    if any("CustomProperties" in x.meta for x in tables):
        _custom().stacked(tables)
    return first_meta(tables, t)


def horzcat(vals):
    vals = [v for v in vals if not nothing(v)]
    if not vals:
        return Table([], [], 0)
    for v in vals:
        if type(v) is not Table:
            raise _err("Only tables can be concatenated horizontally with a table: add an array as t.name = array.", "MATLAB:table:horzcat:InvalidInput")
    base = next((v.rows for v in vals if v.rows is not None), None)
    out, names, n = [], [], vals[0].n
    meta = {p: [] for p in PER_VARIABLE if any(v.meta.get(p) for v in vals)}
    for v in vals:
        if v.n != n:
            raise _err("All tables being horizontally concatenated must have the same number of rows.", "MATLAB:table:horzcat:UnequalRows")
        k = None
        if v.rows is not None and v.rows != base:
            at = {r: i for i, r in enumerate(v.rows)}
            if set(at) != set(base):
                raise _err("All tables being horizontally concatenated must have the same row names.", "MATLAB:table:horzcat:UnequalRowNames")
            k = [at[r] for r in base]
        out += [rows_of(x, k) for x in v.vars]
        names += v.names
        for p in meta:
            meta[p] += v.meta.get(p) or [""] * len(v.vars)
    t = Table(out, check_names(names, len(names), ()), n, None if base is None else list(base), meta=meta)
    t = first_meta(vals, t)
    if any("CustomProperties" in v.meta for v in vals):
        _custom().side_by_side(vals, t)
    check_names(names, len(names), t.dims)
    return t

# ------------------------------------------------------------------ the functions that make tables


def options(name, args, known):
    """name-value arguments as {name: value}, the names in any case"""
    low = {k.lower(): k for k in known}
    out = {}
    if len(args) % 2:
        raise _err("%s: name-value arguments come in pairs." % name)
    for i in range(0, len(args), 2):
        k = low.get((_m._text(args[i]) or "").lower()) if _m._istext(args[i]) else None
        if k is None:
            raise _err("%s: %s is not an argument name (%s)." % (name, "'%s'" % _m._text(args[i]) if _m._istext(args[i]) else "a " + _m.class_(args[i]), ", ".join(known)))
        out[k] = args[i + 1]
    return out


def flag(v, what):
    if type(v) in (bool, float) and v in (0, 1):
        return bool(v)
    raise _err("%s must be true or false." % what)


def made(vars, names, opts, n=None):
    """a table of these variables with the names and options given"""
    dims = check_dims(opts["DimensionNames"], []) if "DimensionNames" in opts else ["Row", "Variables"]
    if "VariableNames" in opts:
        names = texts(opts["VariableNames"], "VariableNames")
    check_names(names, len(vars), dims)
    if vars:
        n = height(vars[0])
        if any(height(v) != n for v in vars):
            raise _err("All table variables must have the same number of rows.", "MATLAB:table:UnequalVarLengths")
    t = Table(vars, list(names), n or 0, None, dims)
    if "RowNames" in opts:
        if not vars:
            t.n = len(texts(opts["RowNames"], "RowNames"))
        t.rows = check_rows(opts["RowNames"], t.n)
    return t


def caller_names():
    """the variables the call's arguments were written as, "" for an expression (src/matlab.ts, _matlab_fn.named)"""
    return _fns.NAMES.pop() if _fns.NAMES else []


_INITIAL = {"doublenan": ("double", np.nan), "singlenan": ("single", np.nan)}


def initial(kind, n):
    """n rows of a preallocated variable (the table page's list)"""
    k = _INITIAL.get(kind.lower(), (kind, 0.0)) if kind in ("doublenan", "doubleNaN", "singlenan", "singleNaN") else (kind, 0.0)
    if k[0] in ("double", "single", "logical") or k[0] in _m._INTS:
        return _m._B[k[0]].call(1, [_m._box(np.full((1, n), k[1]))])
    if kind == "string":
        return _m._strarr([None] * n, (n, 1))
    if kind in ("cellstr", "char"):
        return Cell([Char("") for _ in range(n)], (n, 1))
    if kind == "cell":
        return Cell([_m._empty_double() for _ in range(n)], (n, 1))
    if kind == "struct":
        return Struct([{} for _ in range(n)], (n, 1), [])
    if kind in ("datetime", "duration"):
        x = _m._B["NaT" if kind == "datetime" else "seconds"].call(1, [] if kind == "datetime" else [0.0])
        return x._like([x.fill if kind == "datetime" else 0.0] * n, (n, 1))
    raise _err("table: preallocating a variable of type '%s' is not supported in Sagebrush yet." % kind)


@bs("table")
def table_(*args):
    """table(var1, ..., varN, Name=Value): a table of variables with the same number of rows, named as the arguments are"""
    said = caller_names()
    known = ("VariableNames", "RowNames", "DimensionNames", "Size", "VariableTypes")
    low = {k.lower() for k in known}
    at = next((i for i, v in enumerate(args) if _m._istext(v) and (len(args) - i) % 2 == 0 and (_m._text(v) or "").lower() in low), len(args))
    opts = options("table", args[at:], known)
    if ("Size" in opts) != ("VariableTypes" in opts) or "Size" in opts and at:
        raise _err("table: Size and VariableTypes are given together, and without input variables.")
    if "Size" in opts:
        sz = [float(x) for x in _m._farr(opts["Size"]).reshape(-1)]
        kinds = texts(opts["VariableTypes"], "VariableTypes")
        if len(sz) != 2 or any(x < 0 or x != int(x) for x in sz) or len(kinds) != sz[1]:
            raise _err("table: Size must be [rows variables], with a type for each variable in VariableTypes.")
        return made([initial(k, int(sz[0])) for k in kinds], ["Var%d" % (j + 1) for j in range(len(kinds))], opts, int(sz[0]))
    vars = [_m.cp(v) for v in args[:at]]
    names = [(said[j] if j < len(said) else "") or "Var%d" % (j + 1) for j in range(at)]
    return made(vars, names, opts)


def numbered(said, count):
    base = said[0] if said and said[0] else "Var"
    return ["%s%d" % (base, j + 1) for j in range(count)]


@bs("array2table")
def array2table_(a, *args):
    """array2table(A, Name=Value): each column of a matrix a variable, named A1, A2, ... after the argument"""
    said = caller_names()
    opts = options("array2table", args, ("VariableNames", "RowNames", "DimensionNames"))
    d = _m._dims(a)
    if len(d) > 2 or type(a) is Table:
        raise _err("array2table: the input must be a matrix.")
    if type(a) is _m.Sparse:
        raise _err("array2table: a sparse matrix is not supported in Sagebrush yet.")
    return made([col_of(a, j) for j in range(d[1])], numbered(said, d[1]), opts, d[0])


def joined_cells(col):
    """the contents of a column of cells as a table's variable: one array where each has one row and they agree in class
    and size, else the cells (cell2table's page). Character vectors stay in cells"""
    x = col.a
    if not x:
        raise _err("Converting cells without rows to a table is not supported in Sagebrush yet.")
    if any(height(v) != 1 for v in x) or len({tuple(_m._dims(v)[1:]) for v in x}) > 1:
        return col
    kinds = {_m.class_(v) for v in x}
    if "char" in kinds or "function_handle" in kinds or any(isinstance(v, (_m.HandleObj, _m.MapObj)) for v in x):
        return col
    if len(kinds) > 1:
        if not all(_m._isnumlike(v) for v in x):
            raise _err("Converting a column of cells of the classes %s to a table's variable is not supported in Sagebrush yet."
                       % " and ".join(sorted(kinds)))
    if kinds == {"struct"} and len({tuple(v.fields) for v in x}) > 1:
        return col
    return _m.vcat([_m.cp(v) for v in x])


@bs("cell2table")
def cell2table_(c, *args):
    """cell2table(C, Name=Value): the contents of a cell array's columns as variables, named C1, C2, ... after the argument"""
    said = caller_names()
    opts = options("cell2table", args, ("VariableNames", "RowNames", "DimensionNames"))
    if type(c) is not Cell or len(c.shape) > 2:
        raise _err("cell2table: the input must be a 2-D cell array.")
    n, m = c.shape
    return made([joined_cells(Cell([_m.cp(v) for v in c.a[j * n:(j + 1) * n]], (n, 1))) for j in range(m)], numbered(said, m), opts, n)


@bs("struct2table")
def struct2table_(s, *args):
    """struct2table(S, Name=Value): the fields of a structure array as variables"""
    opts = options("struct2table", args, ("RowNames", "DimensionNames", "AsArray"))
    if type(s) is not Struct:
        raise _err("struct2table: the input must be a structure array.")
    n = len(s.a)
    if len(s.shape) > 2 or min(s.shape) != 1:
        raise _err("struct2table: the input must be a scalar structure or a vector of structures.")
    as_array = flag(opts["AsArray"], "struct2table: AsArray") if "AsArray" in opts else n != 1
    if as_array:
        return made([joined_cells(Cell([_m.cp(d[f]) for d in s.a], (n, 1))) for f in s.fields], list(s.fields), opts, n)
    if n != 1:
        raise _err("struct2table: AsArray=false needs a scalar structure.")
    vals = [_m.cp(s.a[0][f]) for f in s.fields]
    if len({height(v) for v in vals}) > 1:
        raise _err("struct2table: the fields of a scalar structure must have the same number of rows, or use AsArray=true.",
                   "MATLAB:struct2table:UnequalFieldLengths")
    return made(vals, list(s.fields), opts, 0)

# ------------------------------------------------------------------ and that take them apart


def a_table(name, t):
    if type(t) is not Table:
        raise _err("%s: the input must be a table, not %s." % (name, _m.class_(t)))
    return t


@bs("istable")
def istable_(x):
    """istable(A): whether A is a table"""
    return type(x) is Table


@bs("table2array")
def table2array_(t):
    """table2array(T): the variables joined horizontally, T{:,:}"""
    return a_table("table2array", t).matrix(None, list(range(len(t.vars))))


@bs("table2cell")
def table2cell_(t):
    """table2cell(T): a cell for each row and variable"""
    a_table("table2cell", t)
    return Cell([x for v in t.vars for x in elements(v)], t.shape)


def elements(v):
    """a variable's value in each row; a column of cells gives the cells' contents"""
    if type(v) is Cell and width(v) == 1:
        return [_m.cp(x) for x in v.a]
    return [rows_of(v, [i]) for i in range(height(v))]


@bs("table2struct")
def table2struct_(t, *args):
    """table2struct(T): a structure for each row; table2struct(T, ToScalar=true): one, its fields the variables"""
    a_table("table2struct", t)
    opts = options("table2struct", args, ("ToScalar",))
    from _matlab_json import make_valid_name
    fields = [make_valid_name(n) for n in t.names]
    if len(set(fields)) != len(fields):
        raise _err("table2struct: variable names that become the same field name are not supported in Sagebrush yet.")
    if "ToScalar" in opts and flag(opts["ToScalar"], "table2struct: ToScalar"):
        return Struct([{f: _m.cp(v) for f, v in zip(fields, t.vars)}], (1, 1), fields)
    cols = [elements(v) for v in t.vars]
    return Struct([{f: c[i] for f, c in zip(fields, cols)} for i in range(t.n)], (t.n, 1), fields)

# ------------------------------------------------------------------ head, tail


def _end_rows(name, nargout, x, k, last):
    if type(k) is np.ndarray and k.size == 1:
        k = float(k.reshape(-1)[0])
    if type(k) is not float or not (k >= 1 and (k == np.inf or k == int(k))):
        raise _err("%s: the number of rows must be a positive integer." % name)
    n = height(x)
    k = int(min(k, n))
    r = _m.cp(x) if k == n else rows_of(x, range(n - k, n) if last else range(k))
    if nargout:
        return r
    _m._write(_m._disp_text(r))
    return _m.NOVAL


@bi("head")
def head_(nargout, x, k=8.0):
    """head(A, k): the first k rows (8), shown when no output is asked for"""
    return _end_rows("head", nargout, x, k, False)


@bi("tail")
def tail_(nargout, x, k=8.0):
    """tail(A, k): the last k rows (8), shown when no output is asked for"""
    return _end_rows("tail", nargout, x, k, True)

# ------------------------------------------------------------------ mergevars, splitvars


@bs("mergevars")
def mergevars_(t, which, *args):
    """mergevars(T, vars, NewVariableName=name, MergeAsTable=tf): variables joined into one of several columns"""
    a_table("mergevars", t)
    opts = options("mergevars", args, ("NewVariableName", "MergeAsTable"))
    c = t.var_places(which)
    if not c or len(set(c)) != len(c):
        raise _err("mergevars: name at least one variable, each once.")
    if c != sorted(c):
        raise _err("mergevars: variables in another order than the table's are not supported in Sagebrush yet.")
    if "MergeAsTable" in opts and flag(opts["MergeAsTable"], "mergevars: MergeAsTable"):
        v = Table([_m.cp(t.vars[j]) for j in c], [t.names[j] for j in c], t.n)
    else:
        v = t.matrix(None, c)
    name = texts(opts["NewVariableName"], "NewVariableName")[0] if "NewVariableName" in opts else "Var%d" % (c[0] + 1)
    order = [j for j in range(len(t.vars)) if j not in c or j == c[0]]
    out = t.select(None, order)
    at = order.index(c[0])
    out.vars[at], out.names[at] = v, name
    for p in PER_VARIABLE:
        if out.meta.get(p):
            out.meta[p][at] = ""
    if "CustomProperties" in out.meta:
        out.meta["CustomProperties"] = out.meta["CustomProperties"].blank(at)
    check_names(out.names, len(out.vars), out.dims)
    return out


@bs("splitvars")
def splitvars_(t, which=None, *args):
    """splitvars(T, vars, NewVariableNames=names): variables of several columns split into one for each column"""
    a_table("splitvars", t)
    opts = options("splitvars", args, ("NewVariableNames",))
    c = list(range(len(t.vars))) if which is None else t.var_places(which)
    new = texts(opts["NewVariableNames"], "NewVariableNames") if "NewVariableNames" in opts else None
    if new is not None and len(c) != 1:
        raise _err("splitvars: NewVariableNames for more than one variable is not supported in Sagebrush yet.")
    if any(t.meta.get(p) for p in PER_VARIABLE):
        raise _err("splitvars of a table with variable units or descriptions is not supported in Sagebrush yet.")
    kept = {t.names[j] for j in range(len(t.vars)) if j not in c or width(t.vars[j]) == 1 and type(t.vars[j]) is not Table}
    out, names = [], []
    for j, (v, name) in enumerate(zip(t.vars, t.names)):
        if j not in c or type(v) is not Table and width(v) == 1:
            if new is not None and j in c:
                raise _err("splitvars: the variable '%s' has one column." % name)
            out.append(_m.cp(v))
            names.append(name)
            continue
        if len(_m._dims(v)) > 2:
            raise _err("splitvars: a variable with more than two dimensions is not supported in Sagebrush yet.")
        if type(v) is Table:
            parts = [_m.cp(x) for x in v.vars]
            sub = [x if x not in kept and x not in names else "%s_%s" % (name, x) for x in v.names]
        else:
            parts = [col_of(v, i) for i in range(width(v))]
            sub = ["%s_%d" % (name, i + 1) for i in range(len(parts))]
        if new is not None:
            if len(new) != len(parts):
                raise _err("splitvars: NewVariableNames needs a name for each column.")
            sub = new
        out += parts
        names += sub
    check_names(names, len(names), t.dims)
    return t.with_vars(out, names, t.n, None if t.rows is None else list(t.rows))


import _matlab_fn._table_calls  # noqa: E402,F401  (the table's versions of functions for arrays)
import _matlab_fn._table_data  # noqa: E402,F401  (the table's versions of functions for arrays)
