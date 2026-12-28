"""test/matlab-values.test.ts: a class of values with every hook of _matlab.ValueObj, as a file of lib/_matlab_fn/ has it.
A `grid` holds named columns of numbers: v(rows, cols) is a grid, v{r, c} a value, v.name a column."""
import sys

import numpy as np

import _matlab as m
import _matlab_examples
from _matlab_fn import bi, bs, overload


class Grid(m.ValueObj):
    __slots__ = ("names", "cols")
    mclass = "grid"
    methods = ("total", "counts")

    def __init__(self, names, cols):
        self.names, self.cols = names, cols

    @property
    def shape(self):
        return (len(self.cols[0]) if self.cols else 0, len(self.cols))

    def copy(self):
        return Grid(list(self.names), [list(c) for c in self.cols])

    def blocks(self):
        return ["  %d×%d grid" % self.shape], ["\n".join("    %s: %s" % (n, " ".join("%g" % x for x in c)) for n, c in zip(self.names, self.cols))], False

    def brief(self, in_cell):
        return "%d×%d grid" % self.shape if in_cell else "[%d×%d grid]" % self.shape

    def _places(self, args):
        if len(args) != 2:
            raise m._err("grid: two subscripts.")
        out = []
        for a, n in zip(args, self.shape):
            out.append(list(range(n)) if a is m.COLON else [int(x) - 1 for x in m._farr(a).reshape(-1)])
        return out

    def paren(self, args):
        r, c = self._places(args)
        return Grid([self.names[j] for j in c], [[self.cols[j][i] for i in r] for j in c])

    def braces(self, args):
        r, c = self._places(args)
        return [self.cols[j][i] for j in c for i in r]

    def set_paren(self, args, v):
        if type(v) is not Grid:
            raise m._err("grid: only a grid goes into a grid.")
        r, c = self._places(args)
        for j, col in zip(c, v.cols):
            while len(self.cols) <= j:
                self.cols.append([0.0] * len(self.cols[0]) if self.cols else [])
                self.names.append("c%d" % len(self.cols))
            for i, x in zip(r, col):
                self.cols[j].extend([0.0] * (i + 1 - len(self.cols[j])))
                self.cols[j][i] = x
        return self

    def set_braces(self, args, v):
        r, c = self._places(args)
        for j in c:
            for i in r:
                self.cols[j][i] = m._scalar(v)
        return self

    def delete(self, args):
        r, c = self._places(args)
        if len(r) == self.shape[0]:
            keep = [j for j in range(self.shape[1]) if j not in c]
            self.names, self.cols = [self.names[j] for j in keep], [self.cols[j] for j in keep]
        else:
            self.cols = [[x for i, x in enumerate(col) if i not in r] for col in self.cols]
        return self

    def empty(self):
        return Grid([], [])

    def join(self, vals, dim):
        vals = [v for v in vals if type(v) is Grid]
        if dim == 1:
            return Grid(list(vals[0].names), [sum((list(v.cols[j]) for v in vals), []) for j in range(len(vals[0].cols))])
        return Grid(sum((list(v.names) for v in vals), []), sum(([list(c) for c in v.cols] for v in vals), []))

    def operator(self, name, a, b):
        if name == "colon":
            raise m._err("grid: no range of grids.")
        if name == "uminus":
            return Grid(list(self.names), [[-x for x in c] for c in self.cols])
        if name == "plus":
            other = b if a is self else a
            return Grid(list(self.names), [[x + m._scalar(other) for x in c] for c in self.cols])
        raise m._err("grid: no %s." % name)

    def equal(self, other, nan_equal):
        return type(other) is Grid and self.names == other.names and self.cols == other.cols

    def stored(self, name):
        return name in self.names

    def getprop(self, name):
        if name not in self.names:
            raise m._err("grid: no column %s." % name)
        return m._box(np.array([self.cols[self.names.index(name)]], dtype=float))

    def setprop(self, name, v):
        col = [float(x) for x in m._farr(v).reshape(-1)]
        if name in self.names:
            self.cols[self.names.index(name)] = col
        else:
            self.names.append(name)
            self.cols.append(col)
        return self


@bs("grid")
def grid_(x):
    """grid(x): a grid of the columns of the matrix x"""
    a = m._farr(x)
    return Grid(["c%d" % (j + 1) for j in range(a.shape[0])], [[float(v) for v in row] for row in a])


@bs("total")
def total_(g, k=1.0):
    """total(g, k): k times the sum of all"""
    return k * sum(sum(c) for c in g.cols)


@bi("counts")
def counts_(nargout, g):
    """counts(g) shows how many values g has, and gives none"""
    if nargout > 0:
        raise m._err("counts: no outputs allowed.")
    m._write("%d values\n" % sum(map(len, g.cols)))
    return m.NOVAL


@overload(Grid, "sort", "rref", "jsonencode", "plot", "nnz")
def named_(nargout, *args):
    return m.Char("grid's own, %d arguments, %d outputs" % (len(args), nargout))


CASES = [
    ("size, class, copy", "g = grid([1 2; 3 4; 5 6]); h = g; h.c1 = [9; 9; 9]; disp(size(g)); disp(class(g)); disp(numel(g)); disp(g.c1'); disp(isobject(g))",
     "     3     2\ngrid\n     6\n     1     3     5\n   1\n"),
    ("display", "g = grid([1 2])\nc = {g}; s.a = g", "\ng =\n\n  1×2 grid\n\n    c1: 1\n    c2: 2\n\n\ns = \n\n  struct with fields:\n\n    a: [1×2 grid]\n\n"),
    ("indexing and end", "g = grid([1 2; 3 4; 5 6]); disp(g{2, 1}); h = g(2:end, end); disp(h.c2'); [a, b] = g{1, :}; disp([a b]); disp(g.c2(end)); disp(g(3, ':').c1)",
     "     3\n     4     6\n     1     2\n     6\n     5\n"),
    ("assignment", "g = grid([1 2; 3 4]); g{1, 2} = 7; g.c1(2) = 8; g(3, :) = grid([5 6]); g.x = [1; 1; 1]; disp(g.c1'); disp(g.c2'); disp(size(g)); k(2, 1) = grid(4); disp(k.c1')",
     "     1     8     5\n     7     4     6\n     3     3\n     0     4\n"),
    ("deletion", "g = grid([1 2; 3 4; 5 6]); g(2, :) = []; disp(g.c1'); g(:, 1) = []; disp(size(g))", "     1     5\n     2     1\n"),
    ("in cells and structures", "s.g = grid([1 2]); s.g.c1 = 5; s.g{1, 2} = 6; disp(s.g.c1 + s.g.c2); c{2} = s.g; c{2}.c1 = 1; disp(s.g.c1); disp(c{2}.c1); disp(isequal(c{2}, s.g))",
     "    11\n     5\n     1\n   0\n"),
    ("joining", "g = grid([1 2]); h = [g; g]; disp(h.c1'); disp(size([g g])); disp(size([g; g; g])); disp(size(vertcat(g, g)))",
     "     1     1\n     1     4\n     3     2\n     2     2\n"),
    ("operators and equality", "g = grid([1 2]); h = -(g + 1); disp(h.c2); h = 1 + g; disp(h.c1); disp(isequal(g, grid([1 2]))); disp(isequal(g, 5)); disp(isequal(5, g)); try, g < 2, catch e, disp(e.message), end, try, g:3, catch e, disp(e.message), end",
     "    -3\n     2\n   1\n   0\n   0\ngrid: no lt.\ngrid: no range of grids.\n"),
    ("functions and methods", "g = grid([1 2]); disp(total(g)); disp(g.total(2)); f = @(x) x.total; disp(f(g)); disp(cellfun(@total, {g, g + 1}))", "     3\n     6\n     3\n     3     5\n"),
    ("a loop and an argument", "g = grid([1 2; 3 4]); t = 0; for k = 1:size(g, 1), t = t + g{k, 1}; end, disp(t); h = change(g); disp([g{1, 1} h{1, 1}])\nfunction g = change(g)\ng{1, 1} = 50;\nend",
     "     4\n     1    50\n"),
    ("built-ins of its own", "g = grid([1 2]); disp(sort(g)); disp(rref(g, 1)); disp(sort([3 1 2])); disp(rref([2 4])); disp(jsonencode(g)); disp(jsonencode([1 2])); s = sparse([0 1]); disp(nnz(g)); disp(nnz(s)); disp(sort([2 1])); disp(full(sort(s))); f = @sort; disp(f(g)); try, sort(), catch e, disp(e.identifier), end",
     "grid's own, 1 arguments, 1 outputs\ngrid's own, 2 arguments, 1 outputs\n     1     2     3\n     1     2\ngrid's own, 1 arguments, 1 outputs\n[1,2]\ngrid's own, 1 arguments, 1 outputs\n     1\n     1     2\n     0     1\ngrid's own, 1 arguments, 1 outputs\nMATLAB:minrhs\n"),
    ("a list on the left", "g = grid([3; 4]); h = grid([5; 6]); [g{:, 1}] = h{:, 1}; disp(g.c1'); [g{1, :}, x] = deal(7, 8); disp([g.c1' x]); k = grid([1 2; 3 4]); [k{:, ':'}] = deal(1, 2, 3, 4); disp(k.c1'); disp(k.c2'); s.g = g; [s.g{:, 1}] = deal(0, 1); disp(s.g.c1'); g{1, ':'}(1) = 9; disp(g.c1')",
     "     5     6\n     7     6     8\n     1     2\n     3     4\n     0     1\n     9     6\n"),
    ("a stored value before a method, and a method without outputs", "g = grid([3; 4]); g.total = [7; 8]; disp(g.total'); disp(g.total(2)); [a] = g.total; disp(a'); disp(all(isprop(g, 'total'), 'all')); h = grid(3); h.counts; h.counts(); counts(h); h.counts\nh.total\nh.total;",
     "     7     8\n     8\n     7     8\n   1\n1 values\n1 values\n1 values\n1 values\n\nans =\n\n     3\n\n"),
    ("every operator reaches the class", "g = grid(3); f = {@() +g, @() g.', @() g', @() g.^2, @() g^2, @() g.\\2, @() g\\2, @() ~g, @() g & 1, @() 1 | g, @() 2 .^ g, @() sparse(2) .^ g, @() sparse(1) & g, @() g == missing, @() missing .* g, @() power(g, 2), @() not(g)}; for k = 1:numel(f), try, f{k}(), catch e, disp(e.message), end, end",
     "".join("grid: no %s.\n" % n for n in "uplus transpose ctranspose power mpower ldivide mldivide not and or power power and eq times power not".split())),
    ("joining after a missing value or a sparse matrix", "g = grid(3); h = [missing g]; disp(h.c1); h = [sparse(1) g]; disp(h.c1); h = [missing; g]; disp(size(h)); disp(size([missing datetime(2024, 1, 1)]))", "     3\n     3\n     1     1\n     1     2\n"),
    ("argument counts after sparse matrices are loaded", "g = grid(3); s = sparse(1); try, nnz(), catch e, disp(e.identifier), end, try, nnz(1, 2), catch e, disp(e.message), end, disp(nnz(g)); disp(nnz([1 0 2]))",
     "MATLAB:minrhs\nnnz with 2 inputs is not supported in Sagebrush (it takes at most 1 here).\ngrid's own, 1 arguments, 1 outputs\n     2\n"),
    ("dates still go their own way", "d = [datetime(2024, 1, 2); datetime(2024, 1, 5)]; disp(days(d(2) - d(1))); d(3) = datetime(2025, 1, 1); disp(size(d)); disp(isequal(d, d)); disp(size([d; d])); disp(size(d(1):d(2)))",
     "     3\n     3     1\n   1\n     6     1\n     1     4\n"),
]
bad = 0
for name, code, want in CASES:
    got = _matlab_examples.run(code)
    if got != want:
        bad += 1
        print("DIFFERENT %s\n%s\n--- wanted\n%s" % (name, got, want))
    else:
        print("ok", name)
print("%d of %d" % (len(CASES) - bad, len(CASES)))
sys.exit(1 if bad else 0)
