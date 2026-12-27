"""T.Properties.CustomProperties of a table (addprop, rmprop: lib/_matlab_fn/_table_reshape.py).

Rules: MathWorks' pages of a table's addprop and rmprop, and the topic on custom properties. Values of a
"variable" property follow the variables when these are moved, removed or added. A Custom never changes: each operation gives a
new one, so tables may share it."""

import numpy as np

import _matlab as _m
from _matlab import Cell, ValueObj, _err

KEY = "CustomProperties"


def _pick(v, c):
    """the values of the variables c, in v's own orientation"""
    if not c:
        return _m._empty_double()
    return _m.index(v, [_m._box(np.array([[j + 1.0] for j in c]).reshape((1, -1) if _m._dims(v)[0] != 1 else (-1, 1)))])


def _default(v, k):
    """k default values for a property like v: what an array grown by indexing is filled with (not confirmed)"""
    from _matlab_fn.tables_table import filler
    d = _m._dims(v)
    return filler(v, k) if d[0] != 1 and d[1] == 1 else [filler(_pick(v, [0]), 1) for _ in range(k)]


def _join(v, more):
    return _m.hcat([v] + more) if type(more) is list else _m.vcat([v, more])


class Custom(ValueObj):
    """props: name -> (whether it has a value for each variable, the value); count: the variables these are for"""
    __slots__ = ("props", "count")
    mclass = "matlab.tabular.CustomProperties"
    shape = (1, 1)

    def __init__(self, props, count):
        self.props, self.count = props, count

    @property
    def a(self):
        raise _err("This operation on a table's CustomProperties is not supported in Sagebrush yet.")

    def copy(self):
        return self

    def brief(self, in_cell):
        return "1×1 %s" % self.mclass if in_cell else "[1×1 %s]" % self.mclass

    def blocks(self):
        raise _err("Display of CustomProperties alone is not supported in Sagebrush yet: display T.Properties, or one property.")

    def equal(self, other, nan_equal):
        return type(other) is Custom and self.count == other.count and set(self.props) == set(other.props) and all(
            each == other.props[k][0] and _m._isequal2(v, other.props[k][1], nan_equal) for k, (each, v) in self.props.items())

    def getprop(self, name):
        if name not in self.props:
            raise _err("Unrecognized custom property '%s'." % name, "MATLAB:table:UnrecognizedProperty")
        return _m.cp(self.props[name][1])

    def setprop(self, name, v):
        if name not in self.props:
            raise _err("Unrecognized custom property '%s': add it with addprop first." % name, "MATLAB:table:UnrecognizedProperty")
        if type(v) is _m._NullAssign:
            v = v.v
        each = self.props[name][0]
        if each and _m._numel(v):
            d = _m._dims(v)
            if _m._numel(v) != self.count or len(d) > 2 or min(d) != 1 or type(v) is _m.Char and self.count != 1:
                raise _err("The custom property '%s' needs an array with one value for each of the %d variables." % (name, self.count))
        return Custom(dict(self.props, **{name: (each, _m.cp(v))}), self.count)

    def _each(self, f, count):
        return Custom({k: (each, f(v) if each and _m._numel(v) else v) for k, (each, v) in self.props.items()}, count)

    def of(self, c):
        """for the variables c (places) of these; None: for variables that have no such places"""
        if c is None:
            if any(each and _m._numel(v) for each, v in self.props.values()):
                raise _err("This operation on a table with custom properties of its variables is not supported in Sagebrush yet.")
            return self
        return self._each(lambda v: _pick(v, list(c)), len(c))

    def more(self, k):
        """with k variables added at the end"""
        return self._each(lambda v: _join(v, _default(v, k)), self.count + k)

    def blank(self, j):
        """with the default for variable j"""
        def f(v):
            d = _default(v, 1)
            return _m._assign_paren(_m.cp(v), [float(j + 1)], d[0] if type(d) is list else d)
        return self._each(f, self.count)

    def lines(self):
        """what T.Properties shows: the table's own properties, then the variables'"""
        out = [""] if _m._format["spacing"] == "loose" else []
        out += ["   Custom Properties (access using t.Properties.CustomProperties.<name>):"]
        for want in (False, True):
            for k, (each, v) in self.props.items():
                if each == want:
                    if type(v) is Cell and v.a and v.shape[0] == 1 and _m._B["iscellstr"].call(1, [v]) is True:
                        s = "{%s}" % "  ".join("'%s'" % x.text() for x in v.a)
                    else:
                        s = _m._brief(v, False)
                    out.append("%s: %s" % (k.rjust(24), s))
        return out


def of_table(t):
    """t's Custom, checked to be for its variables"""
    c = t.meta.get(KEY)
    if c is None:
        return Custom({}, len(t.vars))
    if c.count != len(t.vars):
        c.of(None)
        c = Custom(c.props, len(t.vars))
    return c


def side_by_side(tables, t):
    """t, the tables joined horizontally, with their custom properties: a variable property's missing values are defaults,
    a table property is the first one that isn't empty (not confirmed)"""
    have = [of_table(x) for x in tables]
    names = {}
    for c in have:
        for k, (each, _) in c.props.items():
            if names.setdefault(k, each) != each:
                raise _err("The custom property '%s' is for the variables in one table and for the whole table in another." % k)
    out = {}
    for k, each in names.items():
        vals = [(c.props[k][1] if k in c.props else _m._empty_double()) for c in have]
        full = [v for v in vals if _m._numel(v)]
        if not each or not full:
            out[k] = (each, full[0] if full else _m._empty_double())
            continue
        parts = []
        for v, c in zip(vals, have):
            if _m._numel(v):
                parts.append(v if _m._dims(v)[0] == 1 else _m._B["transpose"].call(1, [v]))
            elif c.count:
                like = _pick(full[0], [0])
                parts += _default(like, c.count)
        out[k] = (True, _m.hcat(parts))
    if out:
        t.meta[KEY] = Custom(out, len(t.vars))
    return t


def stacked(tables):
    """tables joined vertically keep the first one's; what another alone has is refused"""
    first = of_table(tables[0])
    for x in tables[1:]:
        if any(k not in first.props or not _m._numel(first.props[k][1]) and _m._numel(v) for k, (_, v) in of_table(x).props.items()):
            raise _err("Vertical concatenation of tables whose first one lacks another's custom properties is not supported in Sagebrush yet.")
