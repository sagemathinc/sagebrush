"""griddedInterpolant: an interpolant of values on a grid, kept as an object and evaluated by F(...).

The rules are those of MathWorks' pages "griddedInterpolant" and "Interpolating Gridded Data".  The arithmetic is that
of interp1 (one dimension) and interpn (more).  What the pages leave open is refused, or marked "own choice"."""

import numpy as np

import _matlab as m
import _matlab_numeric as nm
from _matlab import Cell, Char, _err, _istext, _text
from _matlab_fn import bs

_ONE = ("linear", "nearest", "next", "previous", "pchip", "cubic", "makima", "spline")
_MORE = ("linear", "nearest", "cubic", "spline")
_PROPERTIES = ("GridVectors", "Values", "Method", "ExtrapolationMethod")


def _refuse(what):
    return _err("griddedInterpolant: %s is not supported in Sagebrush." % what)


def _floats(v, what):
    if m.class_(v) not in ("double", "single"):
        raise _err("griddedInterpolant: %s must be double or single, not %s." % (what, m.class_(v)))
    return v


def _coordinates(v):
    if m._arr(_floats(v, "grid coordinates")).dtype.kind == "c":
        raise _err("griddedInterpolant: grid coordinates must be real.")
    return v


def _name(v, extrapolation=False):
    t = _text(v).lower() if _istext(v) else ""
    if t in _ONE or extrapolation and t == "none":
        return t
    raise nm._err("The %s method must be %s." % ("extrapolation" if extrapolation else "interpolation",
                  ", ".join("'%s'" % k for k in _ONE + ("none",) * extrapolation)), "MATLAB:griddedInterpolant:BadInterpTypeErrId")


def _row(g):
    return m._box(np.array(g, dtype=np.float64).reshape((-1, 1)))


class GriddedInterpolant(m.ValueObj):
    """vectors: the grid vectors, MATLAB values as given; values: the array V; method, beyond: the two methods' names"""
    __slots__ = ("vectors", "values", "method", "beyond")
    mclass = "griddedInterpolant"
    shape = (1, 1)

    def __init__(self, vectors=(), values=None, method="linear", beyond="linear"):
        self.vectors, self.method, self.beyond = tuple(vectors), method, beyond
        self.values = m._filled((0, 0), 0.0, "double") if values is None else values

    def copy(self):
        return GriddedInterpolant(self.vectors, self.values, self.method, self.beyond)

    # ---- display, properties

    def blocks(self):
        def inside(x):
            t = m._brief(x, True)
            return t if t.startswith("[") else "[%s]" % t
        shown = ("{%s}" % "  ".join(inside(g) for g in self.vectors), m._brief(self.values, False), "'%s'" % self.method, "'%s'" % self.beyond)
        # (all of it in the body: disp shows the first line too)
        return [], ["  griddedInterpolant with properties:", "\n".join("%23s: %s" % x for x in zip(_PROPERTIES, shown))], True

    def getprop(self, name):
        if name == "GridVectors":
            return Cell([m.cp(g) for g in self.vectors], (1, len(self.vectors)) if self.vectors else (0, 0))
        if name == "Values":
            return m.cp(self.values)
        if name in ("Method", "ExtrapolationMethod"):
            return Char(self.method if name == "Method" else self.beyond)
        raise _err("Unrecognized method, property, or field '%s' for class 'griddedInterpolant'." % name, "MATLAB:noSuchMethodOrField")

    def setprop(self, name, v):
        if name == "GridVectors":
            if type(v) is not Cell:
                raise _err("griddedInterpolant: GridVectors must be a cell array of grid vectors.")
            self.vectors = tuple(_coordinates(g) for g in v.a)
        elif name == "Values":
            self.values = _floats(v, "values")
        elif name == "Method":
            self.method = _name(v)
        elif name == "ExtrapolationMethod":
            self.beyond = _name(v, True)
        else:
            raise _err("Unrecognized property '%s' for class 'griddedInterpolant'." % name, "MATLAB:noPublicFieldForClass")
        return self

    # ---- one object, no array of them

    def convert(self, v):
        raise _refuse("an array of interpolants")

    def empty(self):
        raise _refuse("an array of interpolants")

    def set_paren(self, args, v):
        raise _refuse("an assignment to F(...)")

    def delete(self, args):
        raise _refuse("deleting elements")

    def braces(self, args):
        raise _err("Brace indexing is not supported for variables of this type.")

    def set_braces(self, args, v):
        raise _err("Brace indexing is not supported for variables of this type.")

    def join(self, vals, dim):
        if len(vals) == 1:
            return self.copy()
        raise _refuse("an array of interpolants")

    def operator(self, name, a, b):
        raise _err("The operation '%s' is not defined for a griddedInterpolant." % name, "MATLAB:UndefinedFunction")

    def equal(self, other, nan_equal):
        return type(other) is GriddedInterpolant and (self.method, self.beyond, len(self.vectors)) == (other.method, other.beyond, len(other.vectors)) and \
            all(m._isequal2(a, b, nan_equal) for a, b in zip(self.vectors + (self.values,), other.vectors + (other.values,)))

    def brief(self, in_cell):
        return "1×1 griddedInterpolant" if in_cell else "[1×1 griddedInterpolant]"

    # ---- evaluation

    def grid(self):
        """the sizes of the grid and of the sets of values after it; an error where the vectors and the values don't fit"""
        n, dims = len(self.vectors), tuple(m._dims(self.values))
        if n == 1 and nm._along(dims) != -1:
            shape, rest = (m._numel(self.values),), ()
        else:
            dims += (1,) * (n - len(dims))
            shape, rest = dims[:n], dims[n:]
        if not n or min(shape) < 2:
            raise _err("Interpolation requires at least two sample points in each dimension.")
        if any(nm._along(m._dims(g)) == -1 for g in self.vectors) or tuple(m._numel(g) for g in self.vectors) != shape:
            raise _err("GridVectors must define a grid whose size is compatible with the Values array.", "MATLAB:griddedInterpolant:MixedGridCoordSizeErrId")
        return shape, rest

    def paren(self, args):
        shape, rest = self.grid()
        n = len(shape)
        if any(_istext(a) for a in args) or not args:
            raise _err("griddedInterpolant: the query points must be numeric.")
        cells = len(args) == 1 and type(args[0]) is Cell
        q = list(args[0].a) if cells else list(args)
        nm._same_query_type(q)
        nm._real_floats(q, "Query coordinates must be of type double or single, and real.")
        sizes = [tuple(m._dims(x)) for x in q]
        flat = [np.array(nm._nd(x).reshape(-1), dtype=np.float64) for x in q]
        grid = cells
        if cells:
            if len(q) != n or any(nm._along(s) == -1 for s in sizes):
                raise _err("griddedInterpolant: the query grid needs one vector for each of the %d dimensions." % n)
        elif n > 1 and len(q) == 1:
            # (F(Xq): one query point in each row)
            if len(sizes[0]) != 2 or sizes[0][1] != n:
                raise _err("griddedInterpolant: a matrix of query points needs %d columns, one for each dimension." % n)
            flat = list(nm._nd(q[0]).reshape(sizes[0]).T.astype(np.float64))
            sizes = [(sizes[0][0], 1)]
        elif len(q) != n:
            raise _err("griddedInterpolant: this interpolant takes %s." % ("one query array" if n == 1 else "%d query arrays, or one matrix with %d columns" % (n, n)))
        elif len(set(sizes)) != 1:
            # (own choice, because interpn does so: vectors of different orientations are a grid's)
            ways = {nm._along(s) for s in sizes}
            if -1 in ways or len(ways - {None}) < 2:
                raise _err("griddedInterpolant: the query arrays must be of one size, or vectors of different orientations for a grid.")
            grid = True
        if grid:
            size = tuple(x.size for x in flat)
            flat = [np.array(x.reshape(-1)) for x in np.meshgrid(*flat, indexing="ij")]
        else:
            size = sizes[0]
            if n == 1 and rest and nm._along(size) != -1:
                size = (flat[0].size,)  # (one column for each set of values, as interp1 gives)
        size += rest
        single = m.class_(self.values) == "single"
        if n == 1 and "single" in (m.class_(self.vectors[0]), m.class_(q[0])):
            # (as interp1: a single result, and no cubic, whose slopes would have to be made in single)
            single = True
            if {self.method, self.beyond} & {"pchip", "cubic", "makima", "spline"}:
                raise _refuse("a cubic method with single points")
        out = self.one(flat[0], shape[0]) if n == 1 else self.more(flat, shape, rest)
        r = nm._un_nd(out.reshape(size if len(size) > 1 else size + (1,)))
        return m._canon(m._arr(r).astype(np.complex64 if out.dtype.kind == "c" else np.float32)) if single else r

    def one(self, q, count):
        """in one dimension: interp1, one column for each set of values"""
        from _matlab_poly import interp1_n
        x, y = self.vectors[0], self.values
        if nm._along(m._dims(y)) != -1:
            y = nm._un_nd(nm._nd(y).reshape((-1, 1)))
        g = np.array(m._farr(x).reshape(-1), dtype=np.float64)
        lo, hi = g.min(), g.max()

        def at(points, method):
            return nm._nd(interp1_n(x, y, nm._un_nd(points.reshape((-1, 1))), Char(method), Char("extrap"))).reshape((points.size, m._prod(m._dims(y)[1:])))
        away = (q < lo) | (q > hi)
        if not np.any(away):
            return at(q, self.method)
        if self.beyond == "previous" and np.any(q < lo) or self.beyond == "next" and np.any(q > hi):
            # (no sample point lies there; the page doesn't say what comes then)
            raise _refuse("extrapolation by '%s' at a point with no %s sample point" % (self.beyond, self.beyond))
        inner = at(np.where(away, lo, q), self.method)
        if self.beyond == "none":
            inner[away] = np.nan
        else:
            inner[away] = at(q[away], self.beyond)
        return inner

    def more(self, qs, shape, rest):
        """in several dimensions: interpn inside the grid, and beyond it the nearest cell's own polynomial"""
        n = len(shape)
        for k in (self.method, self.beyond):
            if k not in _MORE + ("none",):
                raise _refuse("the '%s' method in more than one dimension" % k)
        A = nm._nd(self.values).reshape(shape + (m._prod(rest),))
        grids, A = nm._increasing(A, [np.array(m._farr(g).reshape(-1), dtype=np.float64) for g in self.vectors])
        grids, qs = nm._within_range(grids, qs)
        method = nm._cubic_or_else(grids, self.method)
        beyond = method if self.beyond == self.method else nm._cubic_or_else(grids, self.beyond)
        if method == "linear" and m.class_(self.values) == "single":
            A = A.astype(np.complex64 if A.dtype.kind == "c" else np.float32)
        nan = np.any([np.isnan(q) for q in qs], axis=0)
        away = ~nan & np.any([(q < g[0]) | (q > g[-1]) for g, q in zip(grids, qs)], axis=0)
        # (a query beyond the grid is given a place in it for the method's own pass)
        inner = [np.where(away, g[0], q) for g, q in zip(grids, qs)]
        pages = []
        for p in range(A.shape[-1]):
            W = A[..., p]
            r = nm._interp_axes(grids, W, inner, method, None, range(n))
            if np.any(away):
                r = r.astype(np.complex128 if W.dtype.kind == "c" else np.float64)
                r[away] = np.nan if beyond == "none" else _outside(grids, W, [q[away] for q in qs], beyond)
            pages.append(r)
        return np.stack(pages, axis=-1) if pages else np.zeros((qs[0].size, 0))


def _outside(grids, W, qs, method):
    n = len(grids)
    if method == "spline":
        return nm._interp_axes(grids, W, qs, "spline", None, range(n))
    if method == "nearest":
        return nm._interp_axes(grids, W, [np.clip(q, g[0], g[-1]) for g, q in zip(grids, qs)], "nearest", None, range(n))
    if W.dtype.kind == "c":
        return nm._parts(W, lambda V: _outside(grids, V, qs, method))
    # (own choice for 'cubic', because interp1 here does so in one dimension: the polynomial of the cell at the edge goes
    # on beyond it, as a spline's does; 'linear' is the same with a line along each dimension)
    r, reach = W.astype(np.float64), range(-1, 3) if method == "cubic" else range(2)
    if method == "cubic":
        for k in range(n):
            r = nm._keys_extend(r, k)
    cells, weights = [], []
    for g, q in zip(grids, qs):
        i = np.clip(np.searchsorted(g, q, side="right") - 1, 0, g.size - 2)
        t = (q - g[i]) / (g[i + 1] - g[i])
        cells.append(i + 1 if method == "cubic" else i)
        # (Keys's four weights on the cell, as polynomials in t: R. Keys, IEEE Trans. ASSP 29 (1981), a = -1/2)
        weights.append([((2 - t) * t - 1) * t / 2, ((3 * t - 5) * t * t + 2) / 2, ((4 - 3 * t) * t + 1) * t / 2, (t - 1) * t * t / 2]
                       if method == "cubic" else [1 - t, t])
    out = np.zeros(qs[0].size)
    with np.errstate(all="ignore"):
        for corner in np.ndindex(*(len(reach),) * n):
            w = 1.0
            for k, c in enumerate(corner):
                w = w * weights[k][c]
            out = out + np.where(w == 0, 0.0, w * r[tuple(cells[k] + reach[c] for k, c in enumerate(corner))])
    return out


@bs("griddedInterpolant")
def gridded_interpolant(*args):
    """griddedInterpolant(x, v), (X1, ..., Xn, V), (V), ({xg1, ..., xgn}, V), each with a method and an extrapolation method"""
    args = list(args)
    names = []
    while args and _istext(args[-1]):
        names.insert(0, args.pop())
    if len(names) > 2 or any(_istext(a) for a in args):
        raise _err("griddedInterpolant: the interpolation method and the extrapolation method come last.")
    method = _name(names[0]) if names else "linear"
    beyond = _name(names[1], True) if len(names) == 2 else method
    if not args:
        if names:
            raise _err("griddedInterpolant: a method needs values before it.")
        return GriddedInterpolant()
    V = _floats(args.pop(), "values")
    dims = tuple(m._dims(V))
    line = nm._along(dims) != -1
    if not args:
        X = [_row(np.arange(1.0, s + 1)) for s in ((m._numel(V),) if line else dims)]
    elif len(args) == 1 and type(args[0]) is Cell:
        X = [_coordinates(g) for g in args[0].a]
    else:
        X = [_coordinates(g) for g in args]
        n = len(X)
        if any(nm._along(m._dims(g)) == -1 for g in X):
            # (full arrays: kept as grid vectors, as the page says)
            X = [_row(g) for g in nm._grid_vectors(X, (dims + (1,) * (n - len(dims)))[:n])]
    F = GriddedInterpolant(X, V, method, beyond)
    F.grid()
    n = len(X)
    for g in X:
        a = np.array(m._farr(g).reshape(-1), dtype=np.float64)
        d = np.diff(a) if n > 1 else np.diff(np.sort(a))
        if not (np.all(d > 0) or np.all(d < 0)):
            if n == 1 and not np.isnan(a).any():
                raise _err("Sample points must be unique.", "MATLAB:griddedInterpolant:NonUniqueCompVecsPtsErrId")
            raise _err("The grid vectors must be strictly monotonic.", "MATLAB:griddedInterpolant:NonMonotonicCompVecsErrId")
    # (a method these grids don't allow: the one MATLAB takes in its place, with its warning, once)
    grids = [np.sort(m._farr(g).reshape(-1)) for g in X]
    settled = {"none": "none"}
    for k in (method, beyond):
        if k not in settled:
            settled[k] = nm._cubic_or_else(grids, k if n == 1 else nm.interp_method(Char(k), "griddedInterpolant"))
    F.method, F.beyond = settled[method], settled[beyond]
    return F
