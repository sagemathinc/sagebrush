"""test/matlab-fn-piechart.test.ts: piechart of categorical data and of a table's variables, with two small classes that
have only what the chart asks of the real ones: categories() and string() of the one, a variable by its name of the other."""
import numpy as np

import _matlab as m
import _matlab_plot as p


class Cats(m.ValueObj):
    mclass = "categorical"

    def __init__(self, a, cats, shape=None):
        self.a, self.cats, self.shape = a, cats, shape or (1, len(a))

    def copy(self):
        return Cats(list(self.a), list(self.cats), self.shape)

    def missing(self):
        return np.array([t is None for t in self.a])

    def texts(self, fmt=None):
        return [t or "" for t in self.a]


class Tab(m.ValueObj):
    mclass = "table"
    shape = (3, 2)

    def getprop(self, name):
        return {"Size": np.array([[1.0, 2.0, 5.0]]), "Kind": m.StrArr(["x", "y", "x"], (3, 1))}[name]


m._B["categories"] = m.Builtin(lambda nargout, x: m.Cell([m.Char(c) for c in x.cats], (len(x.cats), 1)), "categories")


def chart(*args):
    c = m._B["piechart"].call(1, list(args))
    return c


def show(c):
    for k in ("WedgeDisplayNames", "WedgeDisplayData", "Proportions", "CategoryCounts"):
        v = c.mget(k)
        print(k, list(v.a) if type(v) is m.StrArr else [round(x, 6) for x in p._vec(v)])
    print([m._text(t.props["String"]) for t in c.children if isinstance(t, p.Text)])


def refused(f):
    try:
        f()
        print("no error")
    except m.MatlabError as e:
        print(str(e).split(":")[0])


v = Cats(["b", "a", None, "b", "c", None, "b", "a"], ["c", "b", "a"])
c = chart(v)
show(c)
c.mset("ShowOthers", m.Char("off"))
show(c)
c.mset("ExplodedWedges", m.Str("b"))
print(c.exploded())
refused(lambda: c.mset("ExplodedWedges", m.Str("z")))
refused(lambda: c.mset("Names", m.StrArr(["q", "r", "s"], (1, 3))))
refused(lambda: chart(v, m.StrArr(["q", "r", "s"], (1, 3))))
t = chart(Tab(), m.Str("Size"), m.Str("Kind"))
print(list(t.mget("Labels").a), m._text(t.mget("DataMode")))
refused(lambda: t.mset("Names", m.StrArr(["q", "r", "s"], (1, 3))))
t = chart(Tab(), m.Str("Size"), m.Str("FaceAlpha"), 1.0)
print(list(t.mget("Labels").a), t.mget("FaceAlpha"))
refused(lambda: chart(Tab(), 1.0))
refused(lambda: chart(Tab()))
p._state["figs"] = []
