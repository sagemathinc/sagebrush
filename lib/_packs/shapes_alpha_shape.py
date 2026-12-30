"""MATLAB's alphaShape object and its functions, over the kernels of engine/algo-shapes-alpha-shape.

Written from the MathWorks reference pages (R2026b); MATLAB itself wasn't run.  The values are checked against shapes worked
by hand and against the definitions on random points (test/packs/shapes_alpha_shape.py).  Every decision (which triangles belong to a shape, equal radii, a point on the boundary) is exact for the points as
given.  What the pages leave open is Sagebrush's choice:
- alphaShape is a value class: an assignment copies it.  Alpha keeps its value when Points changes;
- repeated points are left out with a warning, and the others keep their order;
- a hole or region of exactly the threshold's size is filled or left out;
- a point on the boundary of several regions, and equally near points, give the smallest number;
- points on a line (in space: in a plane) have an empty shape for every Alpha, which is then Inf by default.
"""

import hashlib as _hashlib
import math as _math

import numpy as np

import _algos
import _matlab as _m
from _matlab import _B, _bi, _dims, _err, _istext, _numel, _scalar, _text, _unmat
from _matlab_geometry_classes import GeometryValue, function

_AREA = "shapes"
_NONE = 0xFFFFFFFF
_THRESHOLDS = ("HoleThreshold", "RegionThreshold")
_PROPERTIES = ("Points", "Alpha") + _THRESHOLDS


def _real(name, v):
    """v's numbers as float64, in the order they are stored in; refused where that would change one"""
    if not _m._isnumlike(v) or _istext(v) or type(v) in (bool, _m.Sparse) or _m._arr(v).dtype.kind in "bc":
        raise _err("%s: the coordinates must be real, full numeric arrays." % name)
    a = _m._arr(v)
    x = a.astype(np.float64)
    if a.dtype.kind in "iu" and a.dtype.itemsize == 8 and a.size and max(-int(a.min()), int(a.max())) > 2 ** 53:
        raise _err("%s: these integers are too large for double precision." % name)
    return x


def _matrix(name, v):
    a = _real(name, v)
    if a.ndim != 2:
        raise _err("%s: the points must be a matrix with two or three columns." % name)
    return np.ascontiguousarray(a.T)


def _number(name, v, finite):
    if not _m._isnumlike(v) or _istext(v) or _numel(v) != 1 or _m._arr(v).dtype.kind == "c" or not _scalar(v) >= 0 or (
            finite and _scalar(v) == float("inf")):
        raise _err("%s must be a %snonnegative scalar." % (name, "finite, " if finite else ""))
    return _scalar(v) + 0.0


def _points(P):
    """the rows of P, finite, without repeated ones"""
    if P.shape[1] not in (2, 3):
        raise _err("alphaShape: the points must have two or three coordinates.")
    if not np.isfinite(P).all():
        raise _err("alphaShape: the coordinates must be finite.")
    P = P + 0.0  # (-0 is 0)
    if len(P) > 1:
        order = np.lexsort(P.T)
        Q = P[order]
        again = np.all(Q[1:] == Q[:-1], axis=1)
        if again.any():
            # (the first of each: lexsort keeps the order of equal rows)
            P = P[np.sort(order[np.r_[True, ~again]])]
            _m.warning_("Duplicate points were removed: the numbers of points refer to the rows of the alphaShape's Points.",
                        "MATLAB:alphaShape:DupPtsWarnId")
    return P


class AlphaShape(GeometryValue):
    """an alphaShape: points (never changed in place), the radius and the thresholds.  `memo`, shared by the copies with the
    same points: what is known of them"""
    __slots__ = ("P", "Alpha", "HoleThreshold", "RegionThreshold", "memo", "shape")
    mclass = "alphaShape"
    properties = _PROPERTIES

    def __init__(self, P, alpha=float("nan"), hole=0.0, region=0.0, memo=None):
        self.P, self.HoleThreshold, self.RegionThreshold, self.shape = P, hole, region, (1, 1)
        self.memo = {} if memo is None else memo
        self.Alpha = alpha
        if alpha != alpha:
            self.Alpha = float(self.made()["numbers"][0])

    # ---- the kernels

    def run(self, kernel, extra=(), *numbers):
        """a kernel on the points: again with more room when their number of simplices, or their nearly equal radii, turn
        out to take more than usual"""
        n, d = self.P.shape
        memo = self.memo
        if "room" not in memo:
            size = np.abs(self.P[self.P != 0])
            # (the coordinates are integers of at most so many bits times one power of two)
            bits = _math.frexp(size.max())[1] - _math.frexp(size.min())[1] + 53 if size.size else 0
            slots = (5 * n // 2 if d == 2 else 9 * n) + 1000
            memo["room"] = [slots, 2 ** 20 + 8 * slots, bits]
        room = memo["room"]
        while True:
            got = _algos.call(_AREA, kernel, (self.P,) + tuple(extra), (d, *room, *numbers))
            if type(got) is not int:
                return got
            if got == -10 and room[0] < 2 ** 31 - 1:
                room[0] = min(2 * room[0], 2 ** 31 - 1)
            elif got == -11:
                room[1] *= 8
            elif got in (-10, -12):
                raise MemoryError("alphaShape: more points or triangles than 32-bit numbers can count")
            else:
                raise SystemError("alphaShape: the kernel's error %d" % got)

    def options(self):
        return self.Alpha, self.HoleThreshold, self.RegionThreshold

    def made(self):
        """the shape: its simplices, facets and regions, numbered from 0"""
        key = self.options()
        if self.memo.get("key") != key:
            got = self.run("alpha-shape", (), *self.options())
            self.memo["made"] = dict(zip(("simplices", "simplex_region", "facets", "facet_region", "sizes", "numbers"), got))
            # (with the radius it has, where the default was asked for)
            self.memo["key"] = (float(got[5][0]), *key[1:])
        return self.memo["made"]

    # ---- a value of the runtime's (_matlab.ValueObj)

    @property
    def a(self):
        # (its value as a number, which isequal compares)
        key = "value", self.options()
        if key not in self.memo:
            h = _hashlib.sha256(repr((self.P.shape, self.options())).encode() + self.P.tobytes()).hexdigest()
            self.memo[key] = float(int(h[:13], 16))
        return np.array([self.memo[key]])

    def copy(self):
        return AlphaShape(self.P, *self.options(), self.memo)

    def _like(self, items, shape):
        if tuple(shape) != (1, 1):
            raise _err("Arrays of alphaShape objects are not supported in Sagebrush.")
        return self.copy()

    def property(self, name):
        return _unmat(self.P.copy()) if name == "Points" else getattr(self, name)

    def setprop(self, name, v):
        if name == "Points":
            P = _points(_matrix("alphaShape", v))
            if P.shape[1] != self.P.shape[1]:
                raise _err("alphaShape: the points must have %d coordinates." % self.P.shape[1])
            return AlphaShape(P, *self.options())
        if name not in _PROPERTIES:
            raise _err("Unrecognized property '%s' for class 'alphaShape'." % name, "MATLAB:noPublicFieldForClass")
        new = self.copy()
        setattr(new, name, _number(name, v, name != "Alpha"))
        return new

    # ---- for the methods

    def region(self, name, v, several=False):
        """RegionID as numbers from 0"""
        n = len(self.made()["sizes"])
        a = _m._farr(v) if _m._isnumlike(v) and not _istext(v) else None
        if a is None or a.dtype.kind == "c" or (a.size != 1 and not several) or not ((a >= 1) & (a <= n) & (a == np.floor(a))).all():
            raise _err("%s: RegionID must be %s between 1 and the number of regions, %d." % (
                name, "whole numbers" if several else "a whole number", n))
        return a.astype(np.int64) - 1

    def only(self, name, what, of, more):
        """the rows of the simplices or facets, of one region if it is given"""
        if len(more) > 1:
            raise _err("Too many input arguments.", "MATLAB:TooManyInputs")
        made = self.made()
        return made[what][made[of] == self.region(name, more[0]).reshape(-1)[0]] if more else made[what]


# ---- the methods


def _spectrum(s, nargout):
    (r,) = s.run("alpha-spectrum")
    # (radii that differ by less than a double can hold are one number)
    return _unmat(np.unique(r)[::-1])


def _critical(s, nargout, kind):
    k = _text(kind).lower() if _istext(kind) else ""
    if k not in ("all-points", "one-region"):
        raise _err("criticalAlpha: the type must be 'all-points' or 'one-region'.")
    r = float(s.made()["numbers"][1 if k == "all-points" else 2])
    if not len(s.made()["simplices"]) and s.run("alpha-spectrum")[0].size == 0:
        raise _err("criticalAlpha: no alpha shape encloses these points: %s." % (
            "there are none" if len(s.P) == 0 else "they are on a line" if s.P.shape[1] == 2 else "they are in a plane"))
    return r


def _regions(s, nargout):
    return float(len(s.made()["sizes"]))


def _size(name, dim, column):
    def f(s, nargout, *region):
        if s.P.shape[1] != dim:
            raise _err("%s is for %d-D alpha shapes; use %s for this one." % (name, dim, {
                "area": "surfaceArea or volume", "perimeter": "surfaceArea", "surfaceArea": "perimeter", "volume": "area"}[name]))
        if len(region) > 1:
            raise _err("Too many input arguments.", "MATLAB:TooManyInputs")
        if not region:
            return float(s.made()["numbers"][3 + column])
        ids = s.region(name, region[0], True)
        return _m._box(np.ascontiguousarray(s.made()["sizes"][:, column][ids]))
    return f


def _facets(name, what, of):
    def f(s, nargout, *region):
        rows = s.only(name, what, of, region).astype(np.int64)
        if nargout < 2:
            return _unmat(rows + 1.0)
        # (with their points: numbers of these)
        used = np.zeros(len(s.P), bool)
        used[rows.reshape(-1)] = True
        place = np.cumsum(used)
        return [_unmat(place[rows].astype(np.float64)), _unmat(s.P[used])]
    return f


def _queries(name, s, args):
    """(qx, qy[, qz][, RegionID]) or (QP[, RegionID]): the points in rows, the stored shape of the answer, the rest"""
    d = s.P.shape[1]
    if len(args) < 1:
        raise _err("Not enough input arguments.", "MATLAB:minrhs")
    if len(args) >= d and all(_dims(q) == _dims(args[0]) for q in args[1:d]):
        xs = [_real(name, q) for q in args[:d]]
        Q, shape, rest = np.stack([x.reshape(-1) for x in xs], axis=1), xs[0].shape, args[d:]
    elif len(args) <= 2 and len(_dims(args[0])) == 2 and _dims(args[0])[1] == d:
        Q, rest = _matrix(name, args[0]), args[1:]
        shape = (1, len(Q))
    else:
        raise _err("%s: the query points must be %d arrays of the same size, or a matrix with %d columns." % (name, d, d))
    if len(rest) > 1:
        raise _err("Too many input arguments.", "MATLAB:TooManyInputs")
    return np.ascontiguousarray(Q), shape, rest


def _in(s, nargout, *args):
    Q, shape, rest = _queries("inShape", s, args)
    only = int(s.region("inShape", rest[0]).reshape(-1)[0]) if rest else -1
    (r,) = s.run("alpha-regions", (Q,), *s.options(), only)
    tf = _m._box((r != _NONE).reshape(shape))
    if nargout < 2:
        return tf
    return [tf, _m._box(np.where(r == _NONE, np.nan, r + 1.0).reshape(shape))]


def _nearest(s, nargout, *args):
    Q, shape, rest = _queries("nearestNeighbor", s, args)
    used = np.zeros(len(s.P), bool)
    used[s.only("nearestNeighbor", "facets", "facet_region", rest).reshape(-1)] = True
    on = np.flatnonzero(used)
    B = np.ascontiguousarray(s.P[on])
    r = _algos.call(_AREA, "nearest-points", (B, Q), (Q.shape[1],))
    if type(r) is int:
        raise MemoryError("nearestNeighbor: more points than 32-bit numbers can count")
    r = r[0]
    found = r != _NONE
    I, D = np.full(len(Q), np.nan), np.full(len(Q), np.nan)
    I[found] = on[r[found]] + 1.0
    if nargout < 2:
        return _m._box(I.reshape(shape))
    with np.errstate(over="ignore"):
        d = np.abs(Q[found] - B[r[found]])
        far = np.hypot(d[:, 0], d[:, 1])
        D[found] = far if d.shape[1] == 2 else np.hypot(far, d[:, 2])
    return [_m._box(I.reshape(shape)), _m._box(D.reshape(shape))]


def _plot(s, nargout, *args):
    """the triangles in the plane, the surface in space: a patch"""
    import _matlab_plot
    d, C = s.P.shape[1], _m.Char
    ax, args = _matlab_plot._axes_arg(list(args))
    fresh = not ax.holding()
    ax.newplot()
    if d == 3 and fresh:
        ax.props["View"] = np.array([[-37.5], [30.0]])
    rows = s.made()["simplices" if d == 2 else "facets"]
    h = _B["patch"].call(1, [C("Faces"), _unmat(rows + 1.0), C("Vertices"), _unmat(s.P.copy()), C("FaceColor"),
                             _unmat(np.array([[0.35, 0.35, 1.0]])), *args])
    return h if nargout else _m.NOVAL


_METHODS = {
    "alphaSpectrum": _spectrum, "criticalAlpha": _critical, "numRegions": _regions, "inShape": _in,
    "alphaTriangulation": _facets("alphaTriangulation", "simplices", "simplex_region"),
    "boundaryFacets": _facets("boundaryFacets", "facets", "facet_region"),
    "perimeter": _size("perimeter", 2, 1), "area": _size("area", 2, 0), "surfaceArea": _size("surfaceArea", 3, 1),
    "volume": _size("volume", 3, 0), "plot": _plot, "nearestNeighbor": _nearest,
}


AlphaShape.functions = _METHODS

# (area and plot are functions of the graphics too, and nearestNeighbor is a triangulation's: these find their way here by
# themselves, from lib/_matlab.py and lib/_matlab_geometry_classes.py)
for _n in _METHODS:
    if _n not in ("area", "plot", "nearestNeighbor"):
        _bi(_n)(function(_n))


@_bi("alphaShape")
def alphaShape(nargout, *args):
    """alphaShape(x, y), (x, y, z) or (P), then the radius, then HoleThreshold and RegionThreshold as names and values"""
    k = next((i for i, a in enumerate(args) if _istext(a)), len(args))
    pos, rest = args[:k], args[k:]
    given = {}
    if len(rest) % 2:
        raise _err("alphaShape: names and values must come in pairs.")
    for name, v in zip(rest[::2], rest[1::2]):
        full = next((t for t in _THRESHOLDS if _istext(name) and t.lower() == _text(name).lower()), None)
        if full is None:
            raise _err("alphaShape: the names are HoleThreshold and RegionThreshold.")
        given[full] = _number(full, v, True)
    if not pos:
        raise _err("Not enough input arguments.", "MATLAB:minrhs")
    if _dims(pos[0])[1:] in ((2,), (3,)):
        P, alpha = _matrix("alphaShape", pos[0]), pos[1:]
    else:
        # (columns: a third one of the same length is z, else the radius)
        n = 3 if len(pos) == 4 or len(pos) == 3 and _dims(pos[2]) == _dims(pos[0]) else 2
        xs, alpha = [_real("alphaShape", x) for x in pos[:n]], pos[n:]
        if len(xs) < n or any(x.shape != xs[0].shape or x.ndim != 2 or x.size and x.shape[0] != 1 for x in xs):
            raise _err("alphaShape: x, y and z must be column vectors of the same length.")
        P = np.stack([x.reshape(-1) for x in xs], axis=1)
    if len(alpha) > 1:
        raise _err("Too many input arguments.", "MATLAB:TooManyInputs")
    radius = _number("Alpha", alpha[0], False) if alpha else float("nan")
    return AlphaShape(np.ascontiguousarray(_points(P)), radius, *(given.get(t, 0.0) for t in _THRESHOLDS))


_m._lazy_loaded(__name__)
