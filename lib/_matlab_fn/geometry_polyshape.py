"""polyshape: regions of the plane with polygons as boundaries, nsidedpoly and polybuffer, which make them, and the functions
of them (the geometry: _polyclip.py; the picture: _polyplot.py).

A well-defined polyshape has its solid boundaries clockwise and its holes counterclockwise.  A boundary begins at the
earliest vertex it has of its source, and the boundaries come in the order of those: so they are in every output that the
documentation prints.  A boundary with new vertices alone comes last and begins at its leftmost, lowest one (Sagebrush's
choice, as is the tolerance in _polyclip)."""
import math

import numpy as np

import _matlab as _m
from _matlab import _box, _dims, _err, _farr, _istext, _numel, _prod, _stored, _text
from _matlab_fn import bi, bs, overload
from _matlab_fn import _polyclip as pc


class Region:
    """one polyshape's value, never changed: its boundaries' vertices, which are holes (None: not known yet), whether
    collinear points were kept, and whether it is well-defined (None: not known yet)"""
    __slots__ = ("rings", "holes", "keep", "simple")

    def __init__(self, rings=(), holes=(), keep=False, simple=True):
        # (lists always: an empty tuple is no equal of an empty list)
        self.rings, self.holes, self.keep, self.simple = list(rings), None if holes is None else list(holes), keep, simple

    def is_simple(self):
        if self.simple is None:
            self.simple = not simplified(self.rings, True)[1]
        return self.simple

    def kinds(self):
        """for each boundary, whether it is a hole"""
        if self.holes is None:
            if len(self.rings) == 1:
                self.holes = [False]
            elif not self.is_simple():
                raise _err("polyshape: which boundaries of this polyshape are holes is not supported in Sagebrush, as they intersect "
                           "or repeat vertices: simplify it first.")
            else:
                self.holes = [depth % 2 == 1 for depth in nesting(self.rings)]
        return self.holes

    def vertices(self):
        rows = []
        for r in self.rings:
            if rows:
                rows.append((math.nan, math.nan))
            rows += r
        return _m._unmat(np.array(rows, dtype=float).reshape(-1, 2))

    def moved(self, f):
        return Region([[f(x, y) for x, y in r] for r in self.rings], self.holes, self.keep, self.simple)


class _Items(list):
    """a polyshape array's elements, which an array of places selects"""

    def __getitem__(self, k):
        return _Items([list.__getitem__(self, int(i)) for i in k.reshape(-1).tolist()]) if type(k) is np.ndarray else list.__getitem__(self, k)


class Polyshape(_m.ValueObj):
    """an array of polyshapes"""
    __slots__ = ("a", "shape")
    mclass = "polyshape"
    fill = Region()
    methods = ("addboundary", "area", "boundary", "boundingbox", "centroid", "convhull", "holes", "intersect", "ishole", "isinterior",
               "issimplified", "nearestvertex", "numboundaries", "numsides", "overlaps", "perimeter", "plot", "polybuffer", "regions",
               "rmboundary", "rmholes", "rmslivers", "rotate", "scale", "simplify", "sortboundaries", "sortregions", "subtract", "translate",
               "triangulation", "turningdist", "union", "xor")

    def __init__(self, items, shape=(1, 1)):
        self.a, self.shape = _Items(items), tuple(_m._canon_dims(shape))

    def _like(self, items, shape):
        return Polyshape(items, shape)

    def copy(self):
        return Polyshape(self.a, self.shape)

    def convert(self, v):
        if type(v) is Polyshape:
            return v
        raise _err("Conversion to polyshape from %s is not possible." % _m.class_(v), "MATLAB:invalidConversion")

    def brief(self, in_cell):
        return "%s polyshape" % _m._dimstr(self.shape) if in_cell else "[%s polyshape]" % _m._dimstr(self.shape)

    def blocks(self):
        names = ["Vertices", "NumRegions", "NumHoles"]
        if len(self.a) == 1:
            n = sum(map(len, self.a[0].rings)) + max(0, len(self.a[0].rings) - 1)
            body = ["      Vertices: [%d×2 double]" % n] + ["%14s: %d" % (k, self.getprop(k)) for k in names[1:]]
            return ["  polyshape with properties:"], ["\n".join(body)], True
        return ["  %s%s polyshape array with properties:" % (_m._dimstr(self.shape), "" if self.a else " empty")], ["\n".join("    " + n for n in names)], True

    def operator(self, name, a, b):
        raise _err("Operator '%s' is not supported for operands of type 'polyshape'." % _SIGNS.get(name, name), "MATLAB:UndefinedFunction")

    def equal(self, other, nan_equal):
        return type(other) is Polyshape and self.shape == other.shape and all(p.rings == q.rings for p, q in zip(self.a, other.a))

    def getprop(self, name):
        if name not in ("Vertices", "NumRegions", "NumHoles"):
            raise _err("Unrecognized method, property, or field '%s' for class 'polyshape'." % name, "MATLAB:noSuchMethodOrField")
        if len(self.a) != 1:
            raise _err("%s of a polyshape array is not supported in Sagebrush: take one element, such as p(1).%s." % (name, name))
        p = self.a[0]
        if name == "Vertices":
            return p.vertices()
        return float(sum(h == (name == "NumHoles") for h in p.kinds()))

    def setprop(self, name, v):
        if name == "Vertices":
            raise _err("Setting the Vertices of a polyshape is not supported in Sagebrush: make a new one with polyshape.")
        self.getprop(name)
        raise _err("The '%s' property of a polyshape is read-only." % name, "MATLAB:class:SetProhibited")


_SIGNS = {"plus": "+", "minus": "-", "times": ".*", "mtimes": "*", "rdivide": "./", "mrdivide": "/", "uminus": "-", "power": ".^", "mpower": "^",
          "colon": ":", "eq": "==", "ne": "~=", "lt": "<", "le": "<=", "gt": ">", "ge": ">="}

_m._DATE_CLASSES.append("polyshape")  # (reshape, permute: by elements)


# ------------------------------------------------------------------ arguments

def _poly(v, name, scalar=False):
    if type(v) is not Polyshape:
        raise _err("%s: the first input must be a polyshape." % name)
    if scalar and len(v.a) != 1:
        raise _err("%s: the polyshape must be a scalar." % name)
    return v


def _real(v, name, what):
    """a real numeric array's values as doubles, in MATLAB's order"""
    if type(v) is _m.Sparse or _istext(v) or not _m._isnumlike(v) or type(v) is bool or type(v) is np.ndarray and v.dtype.kind == "b":
        raise _err("%s: %s must be numeric." % (name, what))
    a = _farr(v)
    if a.dtype.kind == "c":
        raise _err("%s: %s must be real." % (name, what))
    return a.reshape(-1)


def _number(v, name, what, positive=False):
    a = _real(v, name, what)
    if a.size != 1 or not math.isfinite(a[0]) or positive and a[0] <= 0:
        raise _err("%s: %s must be a %sfinite scalar." % (name, what, "positive " if positive else ""))
    return float(a[0])


def _pair(v, name, what):
    a = _real(v, name, what)
    if tuple(_dims(v)) != (1, 2) or not np.isfinite(a).all():
        raise _err("%s: %s must be a row of two finite numbers." % (name, what))
    return float(a[0]), float(a[1])


def _word(v, name, what, choices):
    t = _text(v).lower() if _istext(v) else None
    if t not in choices:
        raise _err("%s: %s must be %s." % (name, what, ", ".join('"%s"' % c for c in choices)))
    return t


def _flag(v, name, what):
    if type(v) is bool or type(v) is float and v in (0.0, 1.0):
        return bool(v)
    raise _err("%s: %s must be true or false." % (name, what))


def _split(args, name, allowed):
    """(the arguments before the first text, {name: value} of the rest)"""
    k = next((i for i, a in enumerate(args) if _istext(a)), len(args))
    rest = args[k:]
    out = {}
    for i in range(0, len(rest), 2):
        key = _text(rest[i]).lower() if _istext(rest[i]) else ""
        n = next((a for a in allowed if a.lower() == key), None)
        if n is None:
            raise _err("%s: there is no option %s." % (name, _text(rest[i]) if _istext(rest[i]) else "that isn't text"))
        if i + 1 == len(rest):
            raise _err("%s: the option %s has no value." % (name, n))
        out[n] = rest[i + 1]
    return list(args[:k]), out


def _xy(args, name, finite=True):
    """the points of (x, y), (P) or ({x1, ...}, {y1, ...}) as rows of points, parted where NaN is (finite) or as they are"""
    if len(args) == 2 and type(args[0]) is _m.Cell and type(args[1]) is _m.Cell and finite:
        if len(args[0].a) != len(args[1].a):
            raise _err("%s: the cell arrays of x- and y-coordinates must have the same length." % name)
        return [r for x, y in zip(args[0].a, args[1].a) for r in _xy([x, y], name)]
    if len(args) == 1:
        d = _dims(args[0])
        if len(d) != 2 or d[1] != 2:
            raise _err("%s: the points must be a matrix with two columns." % name)
        v = _real(args[0], name, "the points")
        x, y = v[:d[0]], v[d[0]:]
    elif len(args) == 2:
        for a in args:
            if _numel(a) and not _m._isvec(a):
                raise _err("%s: x and y must be vectors." % name)
        x, y = _real(args[0], name, "x"), _real(args[1], name, "y")
        if x.size != y.size:
            raise _err("%s: x and y must have the same length." % name)
    else:
        raise _err("Not enough input arguments." if not args else "%s: too many inputs." % name, "" if args else "MATLAB:minrhs")
    if not finite:
        return np.array(x), np.array(y)
    if np.isinf(x).any() or np.isinf(y).any():
        raise _err("%s: the coordinates must be finite." % name)
    if (np.isnan(x) != np.isnan(y)).any():
        raise _err("%s: NaN must be in both coordinates of a point." % name)
    rows = [[]]
    for p in zip(x.tolist(), y.tolist()):
        if p[0] != p[0]:
            rows.append([])
        else:
            rows[-1].append((p[0] + 0.0, p[1] + 0.0))
    return [r for r in rows if r]


def _rings(args, name):
    """a boundary's rows of points, without the last where it is the first again"""
    if len(args) == 2 and type(args[0]) is not _m.Cell and _numel(args[0]) == _numel(args[1]) < 3 or len(args) == 1 and _dims(args[0])[0] < 3:
        raise _err("%s: a boundary needs at least three points." % name)
    out = []
    for r in _xy(args, name):
        while len(r) > 1 and r[-1] == r[0]:
            r = r[:-1]
        if r:
            out.append(r)
    return out


def _which(v, n, name):
    """boundary numbers, from 0"""
    a = _real(v, name, "the boundary numbers")
    if _numel(v) and not _m._isvec(v):
        raise _err("%s: the boundary numbers must be a scalar or a vector." % name)
    out = []
    for k in a.tolist():
        if not (k == k and k >= 1 and k <= n and k == int(k)):
            raise _err("%s: the boundary numbers must be whole numbers from 1 to the number of boundaries, %d." % (name, n))
        out.append(int(k) - 1)
    return out


def _out(vals, shape, dtype=float):
    return _box(np.array(vals, dtype=dtype).reshape(_stored(shape)))


def _column(vals, dtype=float):
    return _out(vals, (len(vals), 1), dtype)


def _outs(nargout, vals):
    """the outputs: a list where more than one is asked for"""
    return vals if nargout > 1 else vals[0]


def _each(p, args, name, f, whole):
    """f of each boundary numbered, a column, or whole of each polyshape, in the array's size"""
    _poly(p, name, bool(args))
    if args:
        rs = p.a[0].rings
        return _column([f(p.a[0], k) for k in _which(args[0], len(rs), name)])
    return _out([whole(q) for q in p.a], p.shape)


def _pairs(a, b, name):
    """the elements of two arrays of compatible sizes together, and the size"""
    if type(a) is not Polyshape or type(b) is not Polyshape:
        raise _err("%s: the inputs must be polyshapes." % name)
    n = max(len(a.shape), len(b.shape))
    da, db = [tuple(v.shape) + (1,) * (n - len(v.shape)) for v in (a, b)]
    if any(x != y and x != 1 and y != 1 for x, y in zip(da, db)):
        raise _err("%s: the polyshape arrays have incompatible sizes." % name)
    d = tuple(y if x == 1 else x for x, y in zip(da, db))
    ia, ib = [np.broadcast_to(np.arange(_prod(s)).reshape(tuple(reversed(s))), tuple(reversed(d))).reshape(-1).tolist() for s in (da, db)]
    return [(a.a[i], b.a[j]) for i, j in zip(ia, ib)], d


def _vector(p, name):
    _poly(p, name)
    if not _m._isvec(p):
        raise _err("%s: a single input must be a vector of polyshapes." % name)
    return p.a


@overload(Polyshape, "repmat")
def repmat_(nargout, p, *args):
    _poly(p, "repmat")
    k = _farr(_m._B["repmat"].call(1, [_out(range(len(p.a)), p.shape)] + list(args)))
    return Polyshape([p.a[int(i)] for i in k.reshape(-1).tolist()], tuple(reversed(k.shape)))


@overload(Polyshape, "arrayfun")
def arrayfun_(nargout, f, *args):
    # (over the elements' numbers instead)
    if type(f) is Polyshape:
        raise _err("arrayfun: the first input must be a function.")
    ps = {i: a for i, a in enumerate(args) if type(a) is Polyshape}

    def g(n, *vals):
        return _m._call(f, [Polyshape([ps[i].a[int(v)]]) if i in ps else v for i, v in enumerate(vals)], n)
    return _m._B["arrayfun"].call(nargout, [_m.Builtin(g, "arrayfun", (0, None))] + [_out(range(len(a.a)), a.shape) if i in ps else a for i, a in enumerate(args)])


# ------------------------------------------------------------------ making well-defined ones

def nesting(rings):
    """how many of the others go around each of the rings, which don't cross"""
    A = [np.array(r, dtype=float) for r in rings]
    boxes = [(a[:, 0].min(), a[:, 0].max(), a[:, 1].min(), a[:, 1].max()) for a in A]
    out = []
    for i, a in enumerate(A):
        tol = 16 * pc.TOL * max(map(abs, boxes[i]))
        n = 0
        for j, q in enumerate(A):
            b, c = boxes[i], boxes[j]
            if i == j or b[0] < c[0] - tol or b[1] > c[1] + tol or b[2] < c[2] - tol or b[3] > c[3] + tol:
                continue
            x, y = _apart(a, q, tol)
            n += bool(pc.locate([rings[j]], np.array([x]), np.array([y]))[0][0])
        out.append(n)
    return out


def _apart(r, q, tol):
    """a vertex or the middle of a side of the ring r that is farther than tol from the ring q: where they touch, a point
    can be at the wrong side of q by its rounding"""
    p = np.roll(q, 1, axis=0)
    d = q - p
    L2 = (d * d).sum(axis=1)
    best, far = None, -1.0
    for pts in (r, (r + np.roll(r, 1, axis=0)) / 2):
        for x, y in pts.tolist():
            wx, wy = x - p[:, 0], y - p[:, 1]
            t = np.clip((wx * d[:, 0] + wy * d[:, 1]) / L2, 0, 1)
            h = float(np.hypot(wx - t * d[:, 0], wy - t * d[:, 1]).min())
            if h > tol:
                return x, y
            if h > far:
                best, far = (x, y), h
    return best


def collected(arr, wanted, sources, keep):
    """(rings, holes, rows): the boundaries of the wanted faces; rows says for each vertex which shape and which row of its
    Vertices it comes from, (0, 0) for a new one"""
    from_ = {}
    for s, (at, rows) in enumerate(sources):
        n = 0
        for ids in rows:
            for i, k in enumerate(ids):
                from_.setdefault(k, (s + 1, at + n + i + 1))
            n += len(ids) + 1
    P = arr.points
    new = (math.inf, math.inf)
    found = []
    for row in arr.boundaries(wanted):
        hole = not arr.clockwise(row)
        if not keep:
            row = arr.straightened(row)
        if len(row) < 3:
            continue
        key, i = min((from_.get(k, new) + (P.x[k], P.y[k]), i) for i, k in enumerate(row))
        found.append((key, row[i:] + row[:i], hole))
    found.sort(key=lambda t: t[0])
    return [[arr.point(k) for k in r] for _, r, _ in found], [h for _, _, h in found], [[from_.get(k, (0, 0)) for k in r] for _, r, _ in found], [r for _, r, _ in found]


def simplified(rings, keep, side="auto", name="polyshape"):
    """(the well-defined Region of the rings, whether that changed more than directions, starts and collinear points)"""
    if not rings:
        return Region(keep=keep), False
    if side == "auto":
        # (what an odd number of boundaries goes around: solid, hole, solid, ... from the outermost inward)
        arr = pc.Arrangement([(r, 1) for r in rings], True)

        def wanted(w):
            return w
    else:
        arr = pc.Arrangement([(r, -1 if side == "cw" else 1) for r in rings], False)
        if not arr.numbers() <= {0, 1}:
            raise _err("%s: boundaries whose orientations don't alternate between solid and hole from the outermost inward are not supported "
                       "in Sagebrush with SolidBoundaryOrientation \"%s\"." % (name, side))

        def wanted(w):
            return w > 0
    out, holes, _, ids = collected(arr, wanted, [(0, arr.ids)], keep)
    # (each boundary as it was, but for collinear points: the same ones?)
    before = []
    for r, k in zip(rings, arr.ids):
        k = arr.straightened(k) if len(set(k)) == len(k) else None
        before.append(pc.cycle(k) if k and len(k) > 2 else None)
    after = [pc.cycle(arr.straightened(k)) for k in ids]
    return Region(out, holes, keep), None in before or sorted(before) != sorted(after)


_WARNING = ("Polyshape has nearly duplicate vertices, intersections, or other inconsistencies that may produce inaccurate or unexpected results. "
            "The resulting polyshape has been simplified.")


def _made(rings, opts, keep, name, warn=True):
    keep = _flag(opts["KeepCollinearPoints"], name, "KeepCollinearPoints") if "KeepCollinearPoints" in opts else keep
    side = _word(opts["SolidBoundaryOrientation"], name, "SolidBoundaryOrientation", ("auto", "cw", "ccw")) if "SolidBoundaryOrientation" in opts else "auto"
    if "Simplify" in opts and not _flag(opts["Simplify"], name, "Simplify"):
        if any(len(r) < 3 for r in rings):
            raise _err("%s: a boundary needs at least three points." % name)
        holes = None
        if side != "auto":
            holes = [(pc.signed_area2(r) < 0) != (side == "cw") for r in rings]
        return Region(rings, holes, keep, None)
    p, changed = simplified(rings, keep, side, name)
    if changed and warn:
        _m.warning_(_WARNING, "MATLAB:polyshape:repairedBySimplify")
    return p


_MAKING = ("SolidBoundaryOrientation", "Simplify", "KeepCollinearPoints")


@bs("polyshape")
def polyshape_(*args):
    """polyshape(), (x, y), (P), ({x1, ...}, {y1, ...}), with SolidBoundaryOrientation, Simplify, KeepCollinearPoints"""
    pos, opts = _split(args, "polyshape", _MAKING)
    if not pos:
        return Polyshape([_made([], opts, False, "polyshape")])
    return Polyshape([_made(_rings(pos, "polyshape"), opts, False, "polyshape")])


@bs("nsidedpoly")
def nsidedpoly_(n, *args):
    """nsidedpoly(n, Center=, Radius=, SideLength=): a regular polygon on a level side, clockwise from that side's left end"""
    n = _number(n, "nsidedpoly", "the number of sides")
    if n != int(n) or n < 3:
        raise _err("nsidedpoly: the number of sides must be a whole number greater than 2.")
    n = int(n)
    pos, o = _split(args, "nsidedpoly", ("Center", "Radius", "SideLength"))
    if pos:
        raise _err("nsidedpoly: after the number of sides come names and values.")
    if "Radius" in o and "SideLength" in o:
        raise _err("nsidedpoly: Radius and SideLength can't be given together.")
    cx, cy = _pair(o["Center"], "nsidedpoly", "Center") if "Center" in o else (0.0, 0.0)
    r = _number(o["Radius"], "nsidedpoly", "Radius", True) if "Radius" in o else 1.0
    if "SideLength" in o:
        s = _number(o["SideLength"], "nsidedpoly", "SideLength", True)
        r = s if n == 6 else s / (2 * float(_m._B["sind"].call(1, [180.0 / n])))
    pts = []
    for k in range(n):
        # (the k-th corner clockwise is at -90 - 180(2k + 1)/n degrees; the left half's mirror image is the right one)
        j = min(k, n - 1 - k)
        t = 180.0 * (2 * j + 1) / n
        x, y = -r * float(_m._B["sind"].call(1, [t])), -r * float(_m._B["cosd"].call(1, [t]))
        if n == 4:
            h = s / 2 if "SideLength" in o else r * math.sqrt(0.5)
            x, y = math.copysign(h, x), math.copysign(h, y)
        pts.append((cx + (x if j == k else -x) + 0.0, cy + y + 0.0))
    return Polyshape([Region([pts], [False])])


@bs("addboundary")
def addboundary_(p, *args):
    """addboundary(p, x, y), (p, P), (p, {x1, ...}, {y1, ...}): p with more boundaries"""
    q = _poly(p, "addboundary", True).a[0]
    pos, opts = _split(args, "addboundary", _MAKING)
    return Polyshape([_made(q.rings + _rings(pos, "addboundary"), opts, q.keep, "addboundary")])


def _simplify(nargout, p, *args):
    """simplify(p, KeepCollinearPoints=): p well-defined"""
    _poly(p, "simplify")
    pos, o = _split(args, "simplify", ("KeepCollinearPoints",))
    if pos:
        raise _err("simplify: after the polyshape come names and values.")
    return Polyshape([_made(q.rings, o, q.keep, "simplify", False) for q in p.a], p.shape)


@bs("issimplified")
def issimplified_(p):
    """whether the boundaries of each polyshape neither intersect nor repeat vertices"""
    return _out([q.is_simple() for q in _poly(p, "issimplified").a], p.shape, bool)


# ------------------------------------------------------------------ boundaries

@bs("numboundaries")
def numboundaries_(p):
    """the number of boundaries of each polyshape"""
    return _out([len(q.rings) for q in _poly(p, "numboundaries").a], p.shape)


@bs("numsides")
def numsides_(p, *I):
    """numsides(p), numsides(p, I): the number of sides, of a boundary"""
    return _each(p, I, "numsides", lambda q, k: len(q.rings[k]), lambda q: sum(map(len, q.rings)))


@bs("ishole")
def ishole_(p, *I):
    """ishole(p), ishole(p, I): whether each boundary is a hole"""
    h = _poly(p, "ishole", True).a[0].kinds()
    return _column([h[k] for k in (_which(I[0], len(h), "ishole") if I else range(len(h)))], bool)


@bs("perimeter")
def perimeter_(p, *I):
    """perimeter(p), perimeter(p, I): the length of all boundaries, of a boundary"""
    return _each(p, I, "perimeter", lambda q, k: pc.length(q.rings[k]), lambda q: math.fsum(pc.length(r) for r in q.rings))


def _moments(q, ks=None):
    """twice the area and six times the first moments of the boundaries ks, a hole's area negative, exact"""
    holes = q.kinds()
    out = []
    for k in range(len(q.rings)) if ks is None else ks:
        a, x, y = pc.moments(q.rings[k])
        out.append((-a, -x, -y) if (a > 0) == holes[k] else (a, x, y))
    return out


def _area(q, ks=None):
    return float(sum(m[0] for m in _moments(q, ks)) / 2) if q.rings else 0.0


@overload(Polyshape, "area")
def area_(nargout, p, *I):
    if len(I) > 1:
        raise _err("area: too many inputs.")
    return _each(p, I, "area", lambda q, k: _area(q, [k]), _area)


def _middle(q, ks=None):
    m = _moments(q, ks)
    a = sum(t[0] for t in m)
    if not a:
        raise _err("centroid: the centroid of a polyshape without area is not supported in Sagebrush.")
    return float(sum(t[1] for t in m) / (3 * a)), float(sum(t[2] for t in m) / (3 * a))


@bi("centroid")
def centroid_(nargout, p, *I):
    """[x, y] = centroid(p), centroid(p, I): the center of the area, of each boundary numbered"""
    _poly(p, "centroid", bool(I))
    if len(I) > 1:
        raise _err("centroid: too many inputs.")
    if I:
        c = [_middle(p.a[0], [k]) for k in _which(I[0], len(p.a[0].rings), "centroid")]
        return _outs(nargout, [_column([t[i] for t in c]) for i in (0, 1)])
    c = [_middle(q) for q in p.a]
    return _outs(nargout, [_out([t[i] for t in c], p.shape) for i in (0, 1)])


@bi("boundingbox")
def boundingbox_(nargout, p, *I):
    """[xlim, ylim] = boundingbox(p), boundingbox(p, I): the least and greatest coordinates of all, of the boundaries numbered"""
    _poly(p, "boundingbox", bool(I))
    if len(I) > 1:
        raise _err("boundingbox: too many inputs.")
    if I:
        rs = [p.a[0].rings[k] for k in _which(I[0], len(p.a[0].rings), "boundingbox")]
    else:
        rs = [r for q in p.a for r in q.rings]
    if not rs:
        raise _err("boundingbox: the box of a polyshape without boundaries is not supported in Sagebrush.")
    return _outs(nargout, [_out([min(t[i] for r in rs for t in r), max(t[i] for r in rs for t in r)], (1, 2)) for i in (0, 1)])


def _boundary(nargout, p, *I):
    """[x, y] = boundary(p), boundary(p, I): each boundary's vertices, the first again at its end, with NaN between"""
    _poly(p, "boundary", True)
    if len(I) > 1:
        raise _err("boundary: too many inputs.")
    rs = p.a[0].rings
    rows = []
    for k in _which(I[0], len(rs), "boundary") if I else range(len(rs)):
        rows += ([(math.nan, math.nan)] if rows else []) + rs[k] + rs[k][:1]
    return _outs(nargout, [_column([t[i] for t in rows]) for i in (0, 1)])


def _parts(q):
    """each region as the numbers of its boundaries, the solid one first"""
    holes = q.kinds()
    solid = [k for k, h in enumerate(holes) if not h]
    out = {k: [k] for k in solid}
    size = {k: abs(pc.signed_area2(q.rings[k])) for k in solid}
    for k, h in enumerate(holes):
        if h:
            around = [s for s in solid if size[s] > abs(pc.signed_area2(q.rings[k])) and nesting([q.rings[k], q.rings[s]])[0]]
            if not around:
                raise _err("polyshape: a hole outside every solid boundary is not supported in Sagebrush: simplify the polyshape first.")
            out[min(around, key=lambda s: size[s])].append(k)
    return [out[k] for k in solid]


def _some(q, ks):
    return Region([q.rings[k] for k in ks], [q.kinds()[k] for k in ks], q.keep, q.simple)


@bs("regions")
def regions_(p):
    """a column of polyshapes, one for each solid boundary, with its holes"""
    q = _poly(p, "regions", True).a[0]
    ps = [_some(q, sorted(ks)) for ks in _parts(q)]
    return Polyshape(ps, (len(ps), 1))


@bs("holes")
def holes_(p):
    """a column of polyshapes, one for each hole, filled"""
    q = _poly(p, "holes", True).a[0]
    # (clockwise, from the same vertex)
    ps = [Region([r[:1] + r[:0:-1] if pc.signed_area2(r) > 0 else r], [False], q.keep, q.simple) for r, h in zip(q.rings, q.kinds()) if h]
    return Polyshape(ps, (len(ps), 1))


@bs("rmholes")
def rmholes_(p):
    """each polyshape without its holes"""
    out = []
    for q in _poly(p, "rmholes").a:
        s = _some(q, [k for k, h in enumerate(q.kinds()) if not h])
        if len(s.rings) < len(q.rings) and len(s.rings) > 1 and any(nesting(s.rings)):
            raise _err("rmholes: a polyshape with a region inside a hole is not supported in Sagebrush.")
        out.append(s)
    return Polyshape(out, p.shape)


@bs("rmboundary")
def rmboundary_(p, I, *args):
    """rmboundary(p, I, Simplify=): p without the boundaries numbered; what is left is nested anew"""
    q = _poly(p, "rmboundary", True).a[0]
    pos, o = _split(args, "rmboundary", ("Simplify",))
    if pos:
        raise _err("rmboundary: after the boundary numbers come names and values.")
    gone = set(_which(I, len(q.rings), "rmboundary"))
    return Polyshape([_made([r for k, r in enumerate(q.rings) if k not in gone], o, q.keep, "rmboundary", False)])


@bs("rmslivers")
def rmslivers_(p, tol):
    """refused: its page defines the tolerance by a figure alone"""
    raise _err("rmslivers is not supported in Sagebrush: its documentation doesn't say in words which distances its tolerance compares.")


# ------------------------------------------------------------------ order

def _order(name, groups, q, args):
    """the groups of q's boundaries sorted by what args say"""
    if len(args) < 2:
        raise _err("Not enough input arguments.", "MATLAB:minrhs")
    by = _word(args[0], name, "the criterion", ("area", "perimeter", "numsides", "centroid"))
    down = _word(args[1], name, "the direction", ("ascend", "descend")) == "descend"
    pos, o = _split(args[2:], name, ("ReferencePoint",))
    if pos or o and by != "centroid":
        raise _err("%s: after the direction comes a ReferencePoint, for the criterion \"centroid\" only." % name)
    ref = _pair(o["ReferencePoint"], name, "ReferencePoint") if o else (0.0, 0.0)

    def sort(f):
        keys = [f(g) for g in groups]
        return sorted(range(len(groups)), key=lambda i: -keys[i] if down else keys[i])
    if by == "area":
        r = sort(lambda g: sum(m[0] for m in _moments(q, g)))
        if r != sort(lambda g: abs(sum(m[0] for m in _moments(q, g)))):
            raise _err("%s: the order by area of boundaries some of which are holes, whose areas are negative, is not supported in Sagebrush." % name)
    elif by == "perimeter":
        r = sort(lambda g: math.fsum(pc.length(q.rings[k]) for k in g))
    elif by == "numsides":
        r = sort(lambda g: sum(len(q.rings[k]) for k in g))
    else:
        def far(g):
            x, y = _middle(q, g)
            return math.hypot(x - ref[0], y - ref[1])
        r = sort(far)
    return _some(q, [k for i in r for k in groups[i]])


@bs("sortboundaries")
def sortboundaries_(p, *args):
    """sortboundaries(p, criterion, direction, ReferencePoint=): the boundaries by area, perimeter, numsides or centroid"""
    return Polyshape([_order("sortboundaries", [[k] for k in range(len(q.rings))], q, args) for q in _poly(p, "sortboundaries").a], p.shape)


@bs("sortregions")
def sortregions_(p, *args):
    """sortregions(p, criterion, direction, ReferencePoint=): the regions by area, perimeter, numsides or centroid"""
    return Polyshape([_order("sortregions", _parts(q), q, args) for q in _poly(p, "sortregions").a], p.shape)


# ------------------------------------------------------------------ moving

def _moved(p, f, name):
    out = [q.moved(f) for q in p.a]
    if not all(math.isfinite(v) for q in out for r in q.rings for t in r for v in t):
        raise _err("%s: a coordinate of the result is too large." % name)
    return Polyshape(out, p.shape)


@bs("translate")
def translate_(p, *args):
    """translate(p, [x y]), translate(p, x, y)"""
    _poly(p, "translate")
    if len(args) == 1:
        a, b = _pair(args[0], "translate", "the distances")
    elif len(args) == 2:
        a, b = [_number(v, "translate", "the distances") for v in args]
    else:
        raise _err("translate: after the polyshape come a row of two distances, or two numbers.", "" if args else "MATLAB:minrhs")
    return _moved(p, lambda x, y: (x + a, y + b), "translate")


@bs("scale")
def scale_(p, s, *ref):
    """scale(p, s, [x y]): s a positive factor or a row of two"""
    _poly(p, "scale")
    if len(ref) > 1:
        raise _err("scale: too many inputs.")
    a, b = (_number(s, "scale", "the factor"),) * 2 if _numel(s) == 1 else _pair(s, "scale", "the factor")
    if a <= 0 or b <= 0:
        raise _err("scale: the factors must be positive.")
    u, v = _pair(ref[0], "scale", "the reference point") if ref else (0.0, 0.0)
    return _moved(p, lambda x, y: (u + a * (x - u), v + b * (y - v)), "scale")


def _rotate(nargout, p, theta, *ref):
    """rotate(p, theta, [x y]): theta degrees counterclockwise"""
    _poly(p, "rotate")
    if len(ref) > 1:
        raise _err("rotate: too many inputs.")
    t = _number(theta, "rotate", "the angle")
    c, s = float(_m._B["cosd"].call(1, [t])), float(_m._B["sind"].call(1, [t]))
    u, v = _pair(ref[0], "rotate", "the reference point") if ref else (0.0, 0.0)
    return _moved(p, lambda x, y: (u + (c * (x - u) - s * (y - v)), v + (s * (x - u) + c * (y - v))), "rotate")


# ------------------------------------------------------------------ several polyshapes

def _combined(shapes, wanted, o, name):
    """(the Region of the faces wanted, the source of each vertex): shape k is bit k of a face's number"""
    if "Simplify" in o and not _flag(o["Simplify"], name, "Simplify"):
        raise _err("%s: Simplify=false is not supported in Sagebrush." % name)
    keep = _flag(o["KeepCollinearPoints"], name, "KeepCollinearPoints") if "KeepCollinearPoints" in o else all(q.keep for q in shapes)
    arr = pc.Arrangement([(r, 1 << k) for k, q in enumerate(shapes) for r in q.rings], True)
    src, at = [], 0
    for q in shapes:
        src.append((0, arr.ids[at:at + len(q.rings)]))
        at += len(q.rings)
    rings, holes, rows, _ = collected(arr, wanted, src, keep)
    return Region(rings, holes, keep), rows


def _boolean(nargout, name, args, rule):
    """rule(n): which numbers of faces the result has, for n polyshapes"""
    pos, o = _split(args, name, ("KeepCollinearPoints", "Simplify"))
    if len(pos) == 1 and name in ("union", "intersect"):
        jobs, d = [_vector(pos[0], name)], (1, 1)
    elif len(pos) == 2:
        jobs, d = _pairs(pos[0], pos[1], name)
        if nargout > 1 and len(jobs) != 1:
            raise _err("%s: the vertex mapping is for scalar polyshapes only." % name)
    else:
        raise _err("%s: %s." % (name, "too many inputs" if len(pos) > 2 else "two polyshapes are needed"))
    out = [_combined(j, rule(len(j)), o, name) for j in jobs]
    p = Polyshape([q for q, _ in out], d)
    if nargout < 2:
        return p
    ids = []
    for r in out[0][1]:
        ids += ([(math.nan, math.nan)] if ids else []) + r
    return [p, _column([t[0] for t in ids]), _column([t[1] for t in ids])]


@overload(Polyshape, "union")
def union_(nargout, *args):
    return _boolean(nargout, "union", args, lambda n: lambda w: w != 0)


@overload(Polyshape, "intersect")
def intersect_(nargout, *args):
    if len(args) == 2 and type(args[0]) is Polyshape and type(args[1]) is not Polyshape:
        return _outs(nargout, _line_parts(args[0], args[1]))
    return _boolean(nargout, "intersect", args, lambda n: lambda w: n > 0 and w == (1 << n) - 1)


@overload(Polyshape, "xor")
def xor_(nargout, *args):
    return _boolean(nargout, "xor", args, lambda n: lambda w: w in (1, 2))


@bi("subtract")
def subtract_(nargout, p, q, *args):
    """[r, shapeID, vertexID] = subtract(p, q, KeepCollinearPoints=): p without what q covers"""
    return _boolean(nargout, "subtract", (p, q) + args, lambda n: lambda w: w == 1)


def _line_parts(p, line):
    """[in, out] = intersect(p, line): the parts of the line through the points inside p, or on its boundary, and outside,
    each a run of points, with NaN between"""
    q = _poly(p, "intersect", True).a[0]
    x, y = _xy([line], "intersect", False)
    pts = list(zip(x.tolist(), y.tolist()))
    if len(pts) < 2 or not np.isfinite(x).all() or not np.isfinite(y).all():
        raise _err("intersect: the line must have at least two points, all finite.")
    big = max([abs(v) for t in pts for v in t] + [abs(v) for r in q.rings for t in r for v in t])
    tol = pc.TOL * big
    sides = [(r[i - 1], r[i]) for r in q.rings for i in range(len(r))]
    runs = ([], [])  # (inside, outside)
    last = None
    for a, b in zip(pts, pts[1:]):
        if a == b:
            continue
        dx, dy = b[0] - a[0], b[1] - a[1]
        L = math.hypot(dx, dy)
        cuts = {0.0: a, 1.0: b}
        for c, d in sides:
            dc, dd = [(dx * (t[1] - a[1]) - dy * (t[0] - a[0])) / L for t in (c, d)]
            near = False
            for t, h in ((c, dc), (d, dd)):
                if abs(h) <= tol:
                    near = True
                    s = (dx * (t[0] - a[0]) + dy * (t[1] - a[1])) / L
                    if tol < s < L - tol:
                        cuts[s / L] = t
            if not near and (dc > 0) != (dd > 0):
                t = pc._crossing(a, b, c, d)
                s = (dx * (t[0] - a[0]) + dy * (t[1] - a[1])) / L
                if tol < s < L - tol:
                    cuts[s / L] = t
        way = []
        for s in sorted(cuts):
            if not way or math.hypot(cuts[s][0] - way[-1][0], cuts[s][1] - way[-1][1]) > tol:
                way.append(cuts[s])
        way[-1] = b
        mx, my = np.array([(u[0] + v[0]) / 2 for u, v in zip(way, way[1:])]), np.array([(u[1] + v[1]) / 2 for u, v in zip(way, way[1:])])
        inside, on = pc.locate(q.rings, mx, my)
        for u, v, i, o, h, k in zip(way, way[1:], inside.tolist(), on.tolist(), mx.tolist(), my.tolist()):
            # (along a side: the middle can be off it by its rounding)
            i = i or o or any(_beside((h, k), c, d, tol) for c, d in sides)
            if i != last:
                runs[0 if i else 1].append([u])
                last = i
            runs[0 if i else 1][-1].append(v)
    out = []
    for rs in runs:
        rows = []
        for r in rs:
            rows += ([(math.nan, math.nan)] if rows else []) + r
        out.append(_m._unmat(np.array(rows, dtype=float).reshape(-1, 2)))
    return out


def _beside(p, a, b, tol):
    dx, dy = b[0] - a[0], b[1] - a[1]
    L = math.hypot(dx, dy)
    if L == 0:
        # (a vertex given twice: a side without length)
        return math.hypot(p[0] - a[0], p[1] - a[1]) <= tol
    return abs(dx * (p[1] - a[1]) - dy * (p[0] - a[0])) <= tol * L and -tol * L <= dx * (p[0] - a[0]) + dy * (p[1] - a[1]) <= L * (L + tol)


def _table(args, name, f, dtype):
    """f of the pairs of two arrays, or of each two elements of a vector"""
    if len(args) == 1:
        v = _vector(args[0], name)
        n = len(v)
        half = {(i, j): f(v[i], v[j]) for i in range(n) for j in range(i, n)}
        return _out([half[min(i, j), max(i, j)] for j in range(n) for i in range(n)], (n, n), dtype)
    if len(args) != 2:
        raise _err("%s: one vector of polyshapes, or two arrays." % name, "" if args else "MATLAB:minrhs")
    jobs, d = _pairs(args[0], args[1], name)
    return _out([f(a, b) for a, b in jobs], d, dtype)


def _box_of(q):
    return [g(t[i] for r in q.rings for t in r) for i in (0, 1) for g in (min, max)]


def _overlap(p, q):
    if not p.rings or not q.rings:
        return False
    a, b = _box_of(p), _box_of(q)
    if a[0] >= b[1] or b[0] >= a[1] or a[2] >= b[3] or b[2] >= a[3]:
        return False
    return 3 in pc.Arrangement([(r, 1) for r in p.rings] + [(r, 2) for r in q.rings], True).numbers()


@bs("overlaps")
def overlaps_(*args):
    """overlaps(p, q), overlaps(v): whether the regions of two polyshapes have a region in common, more than points and sides"""
    return _table(args, "overlaps", _overlap, bool)


def _shape_distance(p, q):
    for r in (p, q):
        if len(r.rings) != 1 or not r.is_simple():
            raise _err("turningdist: a polyshape with several boundaries, with none, or with one that intersects itself is not supported in Sagebrush.")
    a, b = [r.rings[0] if pc.signed_area2(r.rings[0]) < 0 else r.rings[0][::-1] for r in (p, q)]
    return 0.0 if a == b else pc.turning_distance(a, b)


@bs("turningdist")
def turningdist_(*args):
    """turningdist(p, q), turningdist(v): how much the shapes of two boundaries differ, whatever their size and rotation"""
    return _table(args, "turningdist", _shape_distance, float)


# ------------------------------------------------------------------ points

@bi("isinterior")
def isinterior_(nargout, p, *args):
    """[in, on] = isinterior(p, x, y), isinterior(p, P): whether each point is in a region or on a boundary, exactly"""
    q = _poly(p, "isinterior", True).a[0]
    x, y = _xy(args, "isinterior", False)
    inside, on = pc.locate(q.rings, x, y)
    return _outs(nargout, [_out(v, (len(v), 1), bool) for v in (inside | on, on)])


@bi("nearestvertex")
def nearestvertex_(nargout, p, *args):
    """[vertexid, boundaryid, ind] = nearestvertex(p, x, y), nearestvertex(p, P): for each point the row of Vertices nearest
    to it, its boundary, and its place there; the first of several as near"""
    q = _poly(p, "nearestvertex", True).a[0]
    x, y = _xy(args, "nearestvertex", False)
    if not np.isfinite(x).all() or not np.isfinite(y).all():
        raise _err("nearestvertex: the points must be finite.")
    if not q.rings:
        raise _err("nearestvertex: the polyshape has no vertices.")
    at = [(k + 1, i + 1) for k, r in enumerate(q.rings) for i in range(len(r))]
    v = np.array([t for r in q.rings for t in r], dtype=float)
    best = []
    step = max(1, 1000000 // len(v))
    for s in range(0, len(x), step):
        best += np.argmin(np.hypot(x[s:s + step][:, None] - v[:, 0][None, :], y[s:s + step][:, None] - v[:, 1][None, :]), axis=1).tolist()
    b = [at[k] for k in best]
    # (a row of NaN before each boundary but the first)
    return _outs(nargout, [_column([k + t[0] for k, t in zip(best, b)]), _column([t[0] for t in b]), _column([t[1] for t in b])])


def _convhull(nargout, p):
    """each polyshape's convex hull"""
    out = []
    for q in _poly(p, "convhull").a:
        h = pc.hull([t for r in q.rings for t in r])
        first = next((t for r in q.rings for t in r if t in set(h)), None) if h else None
        i = h.index(first) if h else 0
        out.append(Region([h[i:] + h[:i]], [False], q.keep) if len(h) > 2 else Region(keep=q.keep))
    return Polyshape(out, p.shape)


# ------------------------------------------------------------------ buffers

def _buffer_options(o, name):
    kind = _word(o["JointType"], name, "JointType", ("round", "square", "miter")) if "JointType" in o else "round"
    limit = 3.0
    if "MiterLimit" in o:
        limit = _number(o["MiterLimit"], name, "MiterLimit")
        if kind != "miter":
            raise _err("polybuffer: MiterLimit goes with the JointType \"miter\".")
        if limit < 2:
            raise _err("polybuffer: MiterLimit must be at least 2.")
    return kind, limit


@bs("polybuffer")
def polybuffer_(p, *args):
    """polybuffer(P, "points", d), polybuffer(P, "lines", d), polybuffer(p, d), with JointType and MiterLimit: what is within d of
    points, of the line through them, or of a polyshape (d negative: a polyshape without what is within -d of its outside)"""
    name = "polybuffer"
    if type(p) is Polyshape:
        if not args:
            raise _err("Not enough input arguments.", "MATLAB:minrhs")
        pos, o = _split(args[1:], name, ("JointType", "MiterLimit"))
        if pos:
            raise _err("polybuffer: after the distance come names and values.")
        d = _number(args[0], name, "the distance")
        kind, limit = _buffer_options(o, name)
        return Polyshape([_grown(q, d, kind, limit) for q in p.a], p.shape)
    pos, o = _split(args, name, ("Points", "Lines", "JointType", "MiterLimit"))
    if pos or ("Points" in o) == ("Lines" in o):
        raise _err("polybuffer: after a matrix of points comes \"points\" or \"lines\" with a distance.")
    x, y = _xy([p], name, False)
    if not x.size or not np.isfinite(x).all() or not np.isfinite(y).all():
        raise _err("polybuffer: the points must be finite, and at least one.")
    pts = list(zip(x.tolist(), y.tolist()))
    if "Points" in o:
        if len(o) > 1:
            raise _err("polybuffer: JointType and MiterLimit are for lines and polyshapes.")
        d = _number(o["Points"], name, "the distance", True)
        rings = [pc.circle(c, d) for c in dict.fromkeys(pts)]
    else:
        d = _number(o.pop("Lines"), name, "the distance", True)
        rings = pc.line_pieces(pts, d, *_buffer_options(o, name))
    arr = pc.Arrangement([(r, 1) for r in rings], False)
    out, holes, _, _ = collected(arr, lambda w: w > 0, [(0, arr.ids)], False)
    return Polyshape([Region(out, holes)])


def _grown(q, d, kind, limit):
    if d == 0 or not q.rings:
        return q
    rings = q.rings
    if not q.is_simple():
        raise _err("polybuffer: the buffer of a polyshape with intersections is not supported in Sagebrush: simplify it first.")
    pieces = []
    for r, hole in zip(rings, q.kinds()):
        r = r if (pc.signed_area2(r) > 0) == hole else r[::-1]
        # (the region is at the right: the sides move left for d > 0)
        more = pc.ring_pieces(r[::-1] if d > 0 else r, abs(d), kind, limit)
        if kind != "round" and hole == (d > 0) and len(more) > len(r):
            raise _err("polybuffer: the JointType \"%s\" at an inner corner, where it isn't documented what it does, is not supported in Sagebrush." % kind)
        pieces += [(t, 4) for t in more]
        pieces.append((r, -1))
    arr = pc.Arrangement(pieces, False)
    # (a face's number: 1 inside q, and 4 for each piece over it)
    grow = d > 0
    n = len(rings)
    own = [arr.ids[k] for k, (_, v) in enumerate(pieces) if v == -1]
    out, holes, _, _ = collected(arr, (lambda w: w != 0) if grow else (lambda w: w == 1), [(0, own[:n])], q.keep)
    return Region(out, holes, q.keep)


# ------------------------------------------------------------------ the picture, and names that other files may have

@overload(Polyshape, "plot")
def plot_(nargout, *args):
    from _matlab_fn import _polyplot
    return _polyplot.plot(nargout, args, Polyshape)


def _triangulation(nargout, p):
    """refused: the triangulation object isn't here"""
    raise _err("triangulation of a polyshape is not supported in Sagebrush yet.")


# (functions of other classes too, whose files are other areas'.  With such a file polyshape's version goes before its
# built-in; without one the name is polyshape's alone, from the first polyshape on, except triangulation's, which stays
# undefined)
for _n, _f in (("boundary", _boundary), ("convhull", _convhull), ("rotate", _rotate), ("simplify", _simplify), ("triangulation", _triangulation)):
    if _n in _m._B:
        overload(Polyshape, _n)(_f)
    elif _f is not _triangulation:
        _m._B[_n] = _m.Builtin(pc.alone(_n, _f, Polyshape), _n, (0, None))
