"""The table that a graph's Edges and Nodes are (graphs_graph.py): named columns with one number of rows.

MATLAB mode's own table, when it has one (a built-in `table`), is used through what its documentation gives: the
constructor with 'VariableNames', T.Name, T.Properties.VariableNames and T(:, k) = [].  Without it, Table here is
enough to show, read and change a graph's properties; it is no general table and refuses the rest.
"""

import _matlab as _m
from _matlab import COLON, Cell, Char, Str, StrArr, ValueObj, _cat, _dims, _err

ROWS = ("To assign to or create a variable in a table, the number of rows must match the height of the table.",
        "MATLAB:table:RowDimensionMismatch")


def rows_of(v, rows):
    """the rows (0-based positions) of a variable"""
    return _m.index(v, [_m.np.array([[float(r) + 1 for r in rows]]).T if len(rows) else _m.np.zeros((1, 0))] + [COLON] * (len(_dims(v)) - 1))


def is_table(v):
    return isinstance(v, ValueObj) and v.mclass == "table"


PER_VARIABLE = ("VariableDescriptions", "VariableUnits")


def notes(t):
    """what a table's Properties say beside the names, for a graph to keep: {property: value}, those of the variables by
    their names; what a graph can't keep is an error, never lost"""
    if isinstance(t, Table):
        return {}
    if t.rows is not None:
        raise _err("Row names in the tables of a graph are not supported in Sagebrush: make them a variable, such as Name for the nodes.")
    out = {}
    for k, v in t.meta.items():
        if k in PER_VARIABLE:
            if v and any(v):
                out[k] = dict(zip(t.names, v))
        elif k in ("Description", "UserData"):
            if v if type(v) is str else not _m._isempty_double(v):
                out[k] = _m.cp(v)
        elif v.props if k == "CustomProperties" else v:
            raise _err("%s in the tables of a graph is not supported in Sagebrush yet." % k)
    if list(t.dims) != ["Row", "Variables"]:
        out["DimensionNames"] = list(t.dims)
    return out


def make(n, names, cols, meta=None):
    """a table of n rows, with the notes of another"""
    t = _plain(n, names, cols)
    for k, v in (meta or {}).items():
        if k == "DimensionNames":
            t.dims = list(v)
        else:
            t.meta[k] = [v.get(x, "") for x in names] if k in PER_VARIABLE else _m.cp(v)
    return t


def _plain(n, names, cols):
    if "table" not in _m._B:
        return Table(n, names, cols)
    tab = _m._B["table"]
    if names:
        return tab.call(1, list(cols) + [Char("VariableNames"), Cell([Char(x) for x in names], (1, len(names)))])
    t = tab.call(1, [_m._box(_m.np.zeros((1, n)))])
    return t.delete([COLON, 1.0])


def parts(t):
    """a table's number of rows, its variables' names and the variables"""
    if type(t) is Table:
        return t.n, list(t.names), list(t.cols)
    names = [_m._text(x) for x in _m.field(_m.field(t, "Properties"), "VariableNames").a]
    return int(_dims(t)[0]), names, [_m.field(t, x) for x in names]


def _number(x, single):
    mode = _m._format["num"]
    if x != x or x in (float("inf"), float("-inf")):
        return "NaN" if x != x else "Inf" if x > 0 else "-Inf"
    if mode in ("short", "long"):
        return "%.*g" % ((7 if single else 15) if mode == "long" else 5, x + 0.0)
    if mode == "rational":
        raise _err("A table's numbers in format rat are not supported in Sagebrush yet.")
    return _m._alt_scalar(x, single).strip()


def _columns(v):
    """the text of a variable, column by column, each padded to one width"""
    d = _dims(v)
    if len(d) > 2:
        raise _err("Showing a table's variable with more than two dimensions is not supported in Sagebrush yet.")
    n, k = d
    t = type(v)
    left = True
    if t is Char:
        return [v.rows()] if n else [[]]
    if t is Cell:
        out = []
        for j in range(k):
            c = v.a[j * n:(j + 1) * n]
            if any(type(x) is not Char for x in c):
                raise _err("Showing a table's cell array with other elements than character vectors is not supported in Sagebrush yet.")
            texts = [_m._brief(x, True) for x in c]
            w = max([len(x) for x in texts], default=0)
            out.append(["{%s}" % x.ljust(w) for x in texts])
        return out
    if t is Str or t is StrArr:
        a = ["<missing>" if x is None else '"%s"' % x for x in ([v.s] if t is Str else v.a)]
        cols = [a[j * n:(j + 1) * n] for j in range(k)]
    elif isinstance(v, ValueObj) and hasattr(v, "texts"):
        a = list(v.texts())
        cols = [a[j * n:(j + 1) * n] for j in range(k)]
    elif _m._isnumlike(v):
        a = _m._arr(v)
        kind = a.dtype.kind
        if kind == "c":
            raise _err("Showing a table's complex variable is not supported in Sagebrush yet.")
        left = kind == "b"
        single = kind == "f" and a.dtype.itemsize == 4
        f = (lambda x: "true" if x else "false") if left else (lambda x: "%d" % x) if kind in "iu" else (lambda x: _number(x, single))
        cols = [[f(x) for x in c] for c in a.reshape((k, n)).tolist()]
    else:
        raise _err("Showing a table's variable of class %s is not supported in Sagebrush yet." % _m.class_(v))
    out = []
    for c in cols:
        w = max([len(x) for x in c], default=0)
        out.append([x.ljust(w) if left else x.rjust(w) for x in c])
    return out


class Table(ValueObj):
    """Its columns are never changed in place: a change puts another one there, so copies share them."""
    __slots__ = ("n", "names", "cols")
    mclass = "table"

    def __init__(self, n, names, cols):
        self.n, self.names, self.cols = n, list(names), list(cols)

    @property
    def shape(self):
        return (self.n, len(self.names))

    def copy(self):
        return Table(self.n, self.names, self.cols)

    def blocks(self):
        size = "%d×%d" % self.shape
        if not self.names:
            return ["  %s empty table" % size], [], False
        heads, bodies = [], []
        for name, v in zip(self.names, self.cols):
            c = _columns(v)
            lines = ["    ".join(row) for row in zip(*c)] if self.n else []
            have = len(lines[0]) if lines else 0
            w = max(have, len(name))
            heads.append((" " * ((w - len(name)) // 2) + name).ljust(w))
            bodies.append([(" " * ((w - have) // 2) + x).ljust(w) for x in lines])
        top = "".join("    " + h for h in heads) + "\n" + "".join("    " + "_" * len(h) for h in heads)
        if not self.n:
            return ["  %s empty table" % size], [top], False
        return ["  %s table" % size], [top, "\n".join("".join("    " + b[i] for b in bodies) for i in range(self.n))], False

    def brief(self, in_cell):
        return "%d×%d table" % self.shape if in_cell else "[%d×%d table]" % self.shape

    # ---- indexing

    def _vars(self, a):
        if type(a) in (Char, Str, StrArr, Cell) and not (type(a) is Char and a.text() == ":"):
            want = [_m._text(x) for x in a.a] if type(a) is Cell else list(a.a) if type(a) is StrArr else [_m._text(a)]
            return [self._place(x) for x in want]
        return self._some(a, len(self.names))

    def _some(self, a, n):
        if a is not COLON and not _m._isnumlike(a):
            raise _err("A table subscript must be numeric, logical, ':' or a variable's name.", "MATLAB:table:InvalidSubscript")
        pos, _ = _m._positions((n, 1), _m._quoted_colons([a]))
        return [int(x) for x in pos.reshape(-1)]

    def _place(self, name):
        if name not in self.names:
            raise _err("Unrecognized table variable name '%s'." % name, "MATLAB:table:UnrecognizedVarName")
        return self.names.index(name)

    def _pick(self, args):
        if len(args) != 2:
            raise _err("A table is indexed with two subscripts, rows and variables: t(rows,vars).", "MATLAB:table:LinearSubscript")
        rows, vs = self._some(args[0], self.n), self._vars(args[1])
        if len(set(vs)) < len(vs):
            raise _err("Selecting a table's variable twice is not supported in Sagebrush yet.")
        return Table(len(rows), [self.names[j] for j in vs], [rows_of(self.cols[j], rows) for j in vs])

    def paren(self, args):
        return self._pick(args) if args else self.copy()

    def braces(self, args):
        t = self._pick(args)
        if not t.cols:
            return [_m._box(_m.np.zeros((0, t.n)))]
        return [t.cols[0] if len(t.cols) == 1 else _cat(t.cols, 2)]

    def set_paren(self, args, v):
        raise _err("Assigning with parentheses to the table of a graph's edges or nodes is not supported in Sagebrush yet: "
                   "assign to a variable, as in G.Edges.Weight(k) = w.")

    def set_braces(self, args, v):
        if len(args) != 2:
            raise _err("A table is indexed with two subscripts, rows and variables: t{rows,vars}.", "MATLAB:table:LinearSubscript")
        rows, vs = self._some(args[0], self.n), self._vars(args[1])
        if len(vs) != 1:
            raise _err("Assigning to several variables of a table at once is not supported in Sagebrush yet.")
        at = _m.np.array([[float(r) + 1 for r in rows]]).reshape((1, len(rows)))
        self.cols[vs[0]] = _m._assign_paren(_m.cp(self.cols[vs[0]]), [at] + [COLON] * (len(_dims(self.cols[vs[0]])) - 1), v)
        return self

    def delete(self, args):
        if len(args) == 2 and (args[0] is COLON or type(args[0]) is Char and args[0].text() == ":"):
            out = self._vars(args[1])
            keep = [j for j in range(len(self.names)) if j not in out]
            return Table(self.n, [self.names[j] for j in keep], [self.cols[j] for j in keep])
        raise _err("Deleting rows of this table is not supported in Sagebrush: use rmedge or rmnode for a graph's edges and nodes.")

    def join(self, vals, dim):
        raise _err("Joining the tables of a graph's edges or nodes is not supported in Sagebrush yet.")

    def operator(self, name, a, b):
        raise _err("Operators on tables are not supported in Sagebrush yet: use the table's variables, as in G.Edges.Weight.")

    def equal(self, other, nan_equal):
        if not is_table(other):
            return False
        n, names, cols = parts(other)
        return n == self.n and names == self.names and all(_m._isequal2(x, y, nan_equal) for x, y in zip(self.cols, cols))

    # ---- T.Name

    def getprop(self, name):
        if name == "Properties" and name not in self.names:
            return _m._struct1({"VariableNames": Cell([Char(x) for x in self.names], (1, len(self.names)))})
        return _m.cp(self.cols[self._place(name)])

    def setprop(self, name, v):
        if name == "Properties":
            raise _err("Setting a table's Properties is not supported in Sagebrush yet.")
        if _m._isempty_double(v) and _dims(v) == (0, 0):
            # (T.Name = [] takes the variable away)
            return self.delete([COLON, Char(name)])
        if _dims(v)[0] != self.n or type(v) is Char and len(v.a) == 0:
            raise _err(*ROWS)
        if name in self.names:
            self.cols[self.names.index(name)] = v
        else:
            self.names.append(name)
            self.cols.append(v)
        return self
