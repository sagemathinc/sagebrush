"""MATLAB's triangulation, delaunayTriangulation and scatteredInterpolant objects and their functions, for lib/_matlab.py, which
loads this file at the first use.

Written from the MathWorks reference pages (R2026b); MATLAB itself wasn't run.  The values are checked against cases worked by hand
(test/matlab-geometry.test.ts) and against the definitions, in fractions, on random points (test/packs/triangles_matlab.py).
Which triangle a point is in, which way it turns, and the Delaunay triangulation itself are exact for the points as given
(lib/_packs/triangles_cdt.py in the plane, scattered_scattered.py in space).  What the pages leave open is Sagebrush's choice:
- the order of triangles and tetrahedra, and which ones points on one circle or sphere make;
- lists of triangles (edgeAttachments, vertexAttachments) ascend; edges ascend; freeBoundary goes around, from the least vertex;
- of equally near points the least number;
- the three classes are values: an assignment copies them.
What the pages don't say and can't be left to a choice is refused in words: vertexNormal, linear and boundary extrapolation."""

import hashlib as _hashlib
import math as _math

import numpy as np

import _matlab as _m
from _matlab import _B, _bi, _dims, _err, _istext, _numel, _text, _unmat

_NONE = 0xFFFFFFFF


# ------------------------------------------------------------------ arguments

def real(name, v, what="the coordinates"):
    """v as a float64 matrix in MATLAB's orientation; refused where that would change a number"""
    if not _m._isnumlike(v) or _istext(v) or type(v) in (bool, _m.Sparse) or _m._arr(v).dtype.kind in "bc":
        raise _err("%s: %s must be real, full numeric arrays." % (name, what))
    a = _m._arr(v)
    if a.dtype.kind in "iu" and a.dtype.itemsize == 8 and a.size and max(-int(a.min()), int(a.max())) > 2 ** 53:
        raise _err("%s: these integers are too large for double precision." % name)
    if a.ndim > 2:
        raise _err("%s: %s must be matrices." % (name, what))
    # (+ 0.0: -0 is 0)
    return np.ascontiguousarray(a.T, dtype=np.float64) + 0.0


def together(name, args, what="x, y and z"):
    """coordinates one array each as rows of points: the arrays have the same number of elements"""
    M = [real(name, a) for a in args]
    if len({m.size for m in M}) > 1:
        raise _err("%s: %s must have the same number of elements." % (name, what))
    return np.stack([m.ravel(order="F") for m in M], axis=1)


def finite(name, P):
    if not np.isfinite(P).all():
        raise _err("%s: the coordinates must be finite." % name)
    return P


def indices(name, v, n, what):
    """whole numbers from 1 to n, as an int64 matrix of numbers from 0"""
    a = real(name, v, what)
    if a.size and not ((a >= 1) & (a <= n) & (a == np.floor(a))).all():
        raise _err("%s: %s must be whole numbers from 1 to %d." % (name, what, n))
    return a.astype(np.int64) - 1


def queries(name, args, d, joined=False):
    """points given as one matrix with d columns, or as d arrays: rows, and the size of these arrays (None for a matrix)"""
    if len(args) == 1 and (d != 1):
        Q = real(name, args[0])
        if Q.shape[1] != d:
            raise _err("%s: the query points must be a matrix with %d columns, or %d arrays." % (name, d, d))
        return Q, None
    if len(args) != d:
        raise _err("%s: the query points must be a matrix with %d columns, or %d arrays." % (name, d, d))
    return together(name, args, "the coordinates of the query points"), _dims(args[0])


def first_of_each(P):
    """for each row of P the number of the first row equal to it"""
    n = len(P)
    first = np.arange(n)
    if n > 1:
        order = np.lexsort(P.T)
        Q = P[order]
        new = np.r_[True, np.any(Q[1:] != Q[:-1], axis=1)]
        # (lexsort keeps the order of equal rows, so that a run starts with its first)
        first[order] = order[new][np.cumsum(new) - 1]
    return first


# ------------------------------------------------------------------ values that are one object

class GeometryValue(_m.ValueObj):
    """a value of the runtime's (_matlab.ValueObj) with functions of its own: `functions`, by name, also written obj.name(...)"""
    __slots__ = ()
    functions = {}
    properties = ()

    @property
    def methods(self):
        return self.functions

    def method(self, name, nargout, args):
        f = self.functions[name]
        lo, hi = _m._arity(f, 2)
        if len(args) < lo:
            raise _err("Not enough input arguments.", "MATLAB:minrhs")
        if hi is not None and len(args) > hi:
            raise _err("Too many input arguments.", "MATLAB:TooManyInputs")
        return f(self, nargout, *args)

    def blocks(self):
        return ["  %s with properties:" % self.mclass], ["\n".join(
            "    %*s: %s" % (max(map(len, self.properties)), k, _m._brief(self.getprop(k), False)) for k in self.properties)], True

    def elem_text(self):
        return "%s %s" % (_m._dimstr(self.shape), self.mclass)

    def getprop(self, name):
        if name in self.properties:
            return self.property(name)
        if name in self.functions:
            return self.method(name, 1, ())
        raise _err("Unrecognized method, property, or field '%s' for class '%s'." % (name, self.mclass), "MATLAB:noSuchMethodOrField")

    def convert(self, v):
        raise _err("Arrays of %s objects are not supported in Sagebrush." % self.mclass)


def function(name):
    """the built-in `name`: that of the object which is its first argument"""
    def g(nargout, *args):
        if not args:
            raise _err("Not enough input arguments.", "MATLAB:minrhs")
        if not isinstance(args[0], GeometryValue) or name not in args[0].functions:
            raise _m._optype(name, args[0])
        return args[0].method(name, nargout, args[1:])
    return g


# ------------------------------------------------------------------ triangles and tetrahedra

def _facets(T):
    """the facet opposite to each corner, corner by corner: (m k, k - 1) numbers of points; counterclockwise from outside for a
    positive tetrahedron, and along the triangle"""
    k = T.shape[1]
    opposite = [[1, 2], [2, 0], [0, 1]] if k == 3 else [[1, 2, 3], [0, 3, 2], [0, 1, 3], [0, 2, 1]]
    return T[:, opposite].reshape(-1, k - 1)


def _alike(F):
    """rows with the same numbers in any order get the same number: (group of each row, sorted rows of the groups)"""
    S = np.sort(F, axis=1)
    if not len(S):
        return np.zeros(0, np.int64), S
    order = np.lexsort(S.T[::-1])
    Q = S[order]
    new = np.r_[True, np.any(Q[1:] != Q[:-1], axis=1)]
    group = np.empty(len(S), np.int64)
    group[order] = np.cumsum(new) - 1
    return group, Q[new]


def _exact(rows):
    from fractions import Fraction
    return [[Fraction(v) for v in r] for r in rows]


def _double(q):
    try:
        return float(q)
    except OverflowError:
        return _math.inf if q > 0 else -_math.inf


def _solve(M, r):
    """x with sum x[i] M[i] = r, M square, exactly; None if M is singular"""
    n = len(M)
    A = [[M[j][i] for j in range(n)] + [r[i]] for i in range(n)]
    for c in range(n):
        p = next((i for i in range(c, n) if A[i][c]), None)
        if p is None:
            return None
        A[c], A[p] = A[p], A[c]
        A[c] = [v / A[c][c] for v in A[c]]
        for i in range(n):
            if i != c and A[i][c]:
                A[i] = [u - A[i][c] * v for u, v in zip(A[i], A[c])]
    return [row[-1] for row in A]


def _cross(u, v):
    if u.shape[-1] == 2:
        return u[..., 0] * v[..., 1] - u[..., 1] * v[..., 0]
    return np.stack([u[..., 1] * v[..., 2] - u[..., 2] * v[..., 1], u[..., 2] * v[..., 0] - u[..., 0] * v[..., 2],
                     u[..., 0] * v[..., 1] - u[..., 1] * v[..., 0]], axis=-1)


def _length(v):
    return np.sqrt((v * v).sum(axis=-1))


def turn(*p):
    """the exact sign of the area of triangles (of the volume of tetrahedra): 1 where the corners go counterclockwise (where the
    first three do, seen from the fourth's other side)"""
    from _packs import triangles_predicates as side
    if len(p) == 3:
        return side.orient2d(*p)
    return -side.orient3d(*p)


def _size(corners):
    """twice the area, or six times the volume, signed: corners (m, d + 1, d)"""
    e = corners[:, 1:] - corners[:, :1]
    if e.shape[1] == 2:
        return _cross(e[:, 0], e[:, 1])
    return (_cross(e[:, 0], e[:, 1]) * e[:, 2]).sum(axis=1)


def _weights(corners, x, located):
    """the barycentric coordinates of the points x (m, d) in simplices with the corners (m, d + 1, d); located: x is in them, so
    that no weight is negative and those of sides that x is on are 0"""
    m, k, d = corners.shape
    with np.errstate(all="ignore"):
        whole = _size(corners)
        parts = []
        for j in range(k):
            c = corners.copy()
            c[:, j] = x
            parts.append(_size(c))
        W = np.stack(parts, axis=1)
        scale = np.abs(corners[:, 1:] - corners[:, :1]).max(axis=(1, 2)) ** d
        # (a simplex this thin loses the digits of its size)
        thin = ~(np.abs(whole) > 1e-6 * scale) | ~np.isfinite(W).all(axis=1)
        W = W / whole[:, None]
    if located:
        sure = np.zeros((m, k), np.int8)
        size = turn(*corners.transpose(1, 0, 2)) if m else np.zeros(0, np.int8)
        for j in range(k):
            c = corners.copy()
            c[:, j] = x
            sure[:, j] = turn(*c.transpose(1, 0, 2)) * size if m else 0
        thin |= ((W <= 0) & (sure > 0)).any(axis=1)
    for i in np.flatnonzero(thin).tolist():
        if np.isfinite(x[i]).all():
            c = _exact(corners[i].tolist())
            w = _solve([v + [1] for v in c], _exact([x[i].tolist()])[0] + [1])
            W[i] = _math.nan if w is None else [_double(v) for v in w]
    if located:
        W[sure == 0] = 0.0
        one = (sure != 0).sum(axis=1) == 1
        W[one] = (sure[one] != 0) * 1.0
    return W


def loops(T, across):
    """the sides without a neighbour, one after another around each piece of the boundary: (sides (b, 2), whether they close)

    From a side the next one is found by turning about its end through the triangles there, so that pieces which only touch
    in a point stay apart.  Each piece starts at its least point, the pieces in the order of these.  Triangles that don't all
    turn the same way, or a side of three or more of them, leave no such order: then a side is followed by one that starts,
    or else ends, where it ends.  Every side goes as in its triangle."""
    m = len(T)
    rim = np.flatnonzero(across.reshape(-1) == -1)
    if not len(rim):
        return np.zeros((0, 2), np.int64)
    ends = np.stack([T.reshape(-1), T[:, [1, 2, 0]].reshape(-1), T[:, [2, 0, 1]].reshape(-1)], axis=1)  # (corner, side from, to)
    t, k = np.nonzero(across >= 0)
    # the place in the neighbour of the corner opposite to the common side, and whether the two turn alike there
    o = across[t, k]
    side = np.stack([T[t, (k + 1) % 3], T[t, (k + 2) % 3]], axis=1)
    alike = np.zeros(len(t), bool)
    place = np.zeros(len(t), np.int64)
    for j in range(3):
        same = (T[o, (j + 1) % 3] == side[:, 1]) & (T[o, (j + 2) % 3] == side[:, 0])
        alike |= same
        place[same] = j
    if alike.all() and not (across < -1).any():
        beyond = np.full(3 * m, -1, np.int64)
        beyond[3 * t + k] = 3 * o + place
        beyond = beyond.tolist()
        after = {}
        for h in rim.tolist():
            # (side h is opposite to corner h % 3 and ends at corner (h + 2) % 3; the next side of the triangle, opposite to
            # (h + 1) % 3, starts there)
            g = h - h % 3 + (h + 1) % 3
            while beyond[g] >= 0:
                g = beyond[g]
                g = g - g % 3 + (g + 1) % 3
            after[h] = g
        pieces, seen = [], set()
        start = ends[rim, 1]
        for h in rim[np.argsort(start, kind="stable")].tolist():
            piece = []
            while h not in seen:
                seen.add(h)
                piece.append(h)
                h = after[h]
            if piece:
                pieces.append(piece)
        return ends[[h for p in pieces for h in p], 1:]
    left = {}
    sides = ends[rim, 1:].tolist()
    for i, (a, b) in enumerate(sides):
        left.setdefault(a, []).append(i)
        left.setdefault(b, []).append(i)
    used, out = [False] * len(sides), []
    for i in sorted(range(len(sides)), key=lambda i: sides[i]):
        end = sides[i][1]
        while i is not None and not used[i]:
            used[i] = True
            out.append(sides[i])
            free = [j for j in left[end] if not used[j]]
            i = min(free, key=lambda j: (sides[j][0] != end, j), default=None)
            if i is not None:
                end = sides[i][1] if sides[i][0] == end else sides[i][0]
    return np.array(out, np.int64)


class Triangulation(GeometryValue):
    """triangulation: points P (n, d), triangles or tetrahedra T (m, 3 or 4), numbers from 0; both are never changed in place.
    memo, shared by the copies: what is known of them.  As a value of the runtime's it has the elements of its
    ConnectivityList, so that size, end and TR(ID, :) work on that; their imaginary parts are a number for the points,
    so that isequal compares these too."""
    __slots__ = ("P", "T", "memo")
    mclass = "triangulation"
    properties = ("Points", "ConnectivityList")

    def __init__(self, P, T):
        self.P, self.T, self.memo = P, T, {}

    @property
    def shape(self):
        return self.T.shape

    def extra(self):
        return b""

    @property
    def a(self):
        if "a" not in self.memo:
            h = _hashlib.sha256(repr(self.P.shape).encode() + self.P.tobytes() + self.extra()).hexdigest()
            self.memo["a"] = self.T.ravel(order="F") + 1.0 + 1j * float(int(h[:12], 16))
        return self.memo["a"]

    def _like(self, items, shape):
        return _m._box(np.ascontiguousarray(np.asarray(items).real, dtype=np.float64).reshape(tuple(reversed(shape))))

    def copy(self):
        # (nothing in it changes)
        return self

    def property(self, name):
        return _unmat(self.P.copy()) if name == "Points" else _unmat(self.T + 1.0)

    def setprop(self, name, v):
        self.getprop(name)
        raise _err("The property '%s' of a triangulation can't be set in Sagebrush: make a new triangulation." % name)

    # ---- for the functions

    def simplices(self, name, ID):
        """the simplices asked for, all without ID"""
        if ID is None:
            return self.T
        return self.T[indices(name, ID, len(self.T), "ID").ravel(order="F")]

    def across(self):
        """the simplex opposite to each corner, -1 for none, -2 where there are several"""
        if "across" not in self.memo:
            m, k = self.T.shape
            group, facets = _alike(_facets(self.T))
            order = np.argsort(group, kind="stable")
            starts = np.r_[0, np.cumsum(np.bincount(group, minlength=len(facets)))] if m else np.zeros(1, np.int64)
            count = np.diff(starts)
            who = np.where(count > 2, -2, -1)[group] if m else np.zeros(0, np.int64)
            pairs = np.flatnonzero(count == 2)
            one, two = order[starts[pairs]], order[starts[pairs] + 1]
            who[one], who[two] = two // k, one // k
            self.memo["across"] = who.reshape(m, k)
        return self.memo["across"]

    def edges(self):
        """(the edge number of each simplex's pairs of corners, the edges, sorted)"""
        if "edges" not in self.memo:
            pairs = [(i, j) for i in range(self.T.shape[1]) for j in range(i)]
            self.memo["edges"] = _alike(self.T[:, pairs].reshape(-1, 2))
        return self.memo["edges"]

    def triangles(self, name):
        if self.T.shape[1] != 3:
            raise _err("%s is for triangulations made of triangles; this one is of tetrahedra." % name)
        return self.T


def _circumcenter(s, nargout, ID=None):
    T = s.simplices("circumcenter", ID)
    c = s.P[T]
    a, e = c[:, 0], c[:, 1:] - c[:, :1]
    with np.errstate(all="ignore"):
        q = (e * e).sum(axis=2)
        if e.shape[1] == 3:
            det = 2 * (_cross(e[:, 0], e[:, 1]) * e[:, 2]).sum(axis=1)
            v = q[:, :1] * _cross(e[:, 1], e[:, 2]) + q[:, 1:2] * _cross(e[:, 2], e[:, 0]) + q[:, 2:] * _cross(e[:, 0], e[:, 1])
        elif e.shape[2] == 2:
            det = 2 * _cross(e[:, 0], e[:, 1])
            w = q[:, :1] * e[:, 1] - q[:, 1:] * e[:, 0]
            v = np.stack([w[:, 1], -w[:, 0]], axis=1)
        else:
            n = _cross(e[:, 0], e[:, 1])
            det = 2 * (n * n).sum(axis=1)
            v = _cross(q[:, :1] * e[:, 1] - q[:, 1:] * e[:, 0], n)
        x = v / det[:, None]
        thin = ~(np.abs(det) > 1e-4 * np.sqrt(q).prod(axis=1) ** (2 if e.shape[2] > e.shape[1] else 1)) | ~np.isfinite(x).all(axis=1)
    for i in np.flatnonzero(thin).tolist():
        p = _exact(c[i].tolist())
        E = [[u - v for u, v in zip(r, p[0])] for r in p[1:]]
        # in the plane of the corners: x = sum of t[j] E[j] with 2 x . E[i] = |E[i]|^2
        dot = lambda u, v: sum(a * b for a, b in zip(u, v))
        t = _solve([[2 * dot(u, v) for v in E] for u in E], [dot(u, u) for u in E])
        x[i] = _math.nan if t is None else [_double(sum(a * u[j] for a, u in zip(t, E))) for j in range(c.shape[2])]
    if nargout < 2:
        return _unmat(a + x)
    r = np.hypot(x[:, 0], x[:, 1])
    return [_unmat(a + x), _unmat(r if x.shape[1] == 2 else np.hypot(r, x[:, 2]))]


def _incenter(s, nargout, ID=None):
    T = s.simplices("incenter", ID)
    c = s.P[T]
    if T.shape[1] == 3:
        w = np.stack([_length(c[:, (j + 1) % 3] - c[:, (j + 2) % 3]) for j in range(3)], axis=1)
        n = _cross(c[:, 1] - c[:, 0], c[:, 2] - c[:, 0])
        size = np.abs(n) if n.ndim == 1 else _length(n)
    else:
        w = np.stack([_length(_cross(c[:, f[1]] - c[:, f[0]], c[:, f[2]] - c[:, f[0]])) for f in ([1, 2, 3], [0, 2, 3], [0, 1, 3], [0, 1, 2])], axis=1)
        size = np.abs(_size(c))
    with np.errstate(all="ignore"):
        rim = w.sum(axis=1)
        C = c[:, 0] + (w[:, 1:, None] * (c[:, 1:] - c[:, :1])).sum(axis=1) / rim[:, None]
        r = size / rim
    return [_unmat(C), _unmat(r)] if nargout > 1 else _unmat(C)


def _to_cartesian(s, nargout, ID, B):
    T = s.simplices("barycentricToCartesian", ID)
    b = real("barycentricToCartesian", B, "the barycentric coordinates")
    if b.shape != T.shape:
        raise _err("barycentricToCartesian: B must have a row for each ID, and %d columns." % T.shape[1])
    return _unmat((s.P[T] * b[:, :, None]).sum(axis=1))


def _to_barycentric(s, nargout, ID, C):
    name = "cartesianToBarycentric"
    T = s.simplices(name, ID)
    x = real(name, C)
    if x.shape != (len(T), s.P.shape[1]):
        raise _err("%s: C must have a row for each ID, and %d columns." % (name, s.P.shape[1]))
    c = s.P[T]
    if T.shape[1] == s.P.shape[1] + 1:
        return _unmat(_weights(c, x, False))
    # (a triangle in space: in its plane)
    e, f = c[:, 1:] - c[:, :1], x - c[:, 0]
    with np.errstate(all="ignore"):
        n = _cross(e[:, 0], e[:, 1])
        nn = (n * n).sum(axis=1)
        u, v = (_cross(f, e[:, 1]) * n).sum(axis=1) / nn, (_cross(e[:, 0], f) * n).sum(axis=1) / nn
        far = np.abs((f * n).sum(axis=1)) > 1e-9 * np.sqrt(nn) * np.maximum(_length(f), np.sqrt(np.sqrt(nn)))
    if far.any():
        raise _err("%s: a point is not in the plane of its triangle, a case that MathWorks' page doesn't describe." % name)
    return _unmat(np.stack([1 - u - v, u, v], axis=1))


def _neighbors(s, nargout, ID=None):
    n = s.across()
    if ID is not None:
        n = n[indices("neighbors", ID, len(n), "ID").ravel(order="F")]
    if (n == -2).any():
        raise _err("neighbors: a side belongs to more than two triangles, so there is no one neighbor. Use edgeAttachments.")
    return _unmat(np.where(n < 0, _math.nan, n + 1.0))


def _edges(s, nargout):
    return _unmat(s.edges()[1] + 1.0)


def _pairs_of(s, name, args):
    """edges asked for as two columns, or two arrays: rows of numbers from 0"""
    if len(args) == 1:
        E = indices(name, args[0], len(s.P), "the edges")
        if E.shape[1] != 2:
            raise _err("%s: the edges must be a matrix with two columns." % name)
        return E
    if len(args) != 2:
        raise _err("Not enough input arguments." if not args else "Too many input arguments.", "MATLAB:minrhs" if not args else "MATLAB:TooManyInputs")
    a, b = [indices(name, v, len(s.P), "the vertices").ravel(order="F") for v in args]
    if len(a) != len(b):
        raise _err("%s: the two lists of vertices must have the same length." % name)
    return np.stack([a, b], axis=1)


def _find_edges(s, name, args):
    """the number of each edge asked for, -1 for none"""
    E = np.sort(_pairs_of(s, name, args), axis=1)
    _, edges = s.edges()
    n = len(s.P)
    keys, asked = edges[:, 0] * n + edges[:, 1], E[:, 0] * n + E[:, 1]
    at = np.searchsorted(keys, asked)
    found = np.zeros(len(asked), bool)
    inside = at < len(keys)
    found[inside] = keys[at[inside]] == asked[inside]
    return np.where(found, at, -1), E


def _is_connected(s, nargout, *args):
    at, _ = _find_edges(s, "isConnected", args)
    return _m._box((at >= 0).reshape(1, -1))


def _cells(lists):
    return _m.Cell([_m._box(np.array(v, np.float64).reshape(-1, 1)) for v in lists], (len(lists), 1))


def _attached(numbers, count):
    """for each number 0, 1, ... the simplices whose rows of `numbers` have it: ascending"""
    order = np.argsort(numbers.reshape(-1), kind="stable")
    starts = np.r_[0, np.cumsum(np.bincount(numbers.reshape(-1), minlength=count))]
    return order // numbers.shape[1] + 1, starts


def _edge_attachments(s, nargout, *args):
    at, E = _find_edges(s, "edgeAttachments", args)
    if (at < 0).any():
        raise _err("edgeAttachments: %d and %d are not joined by an edge." % tuple(E[np.argmin(at)] + 1))
    group, edges = s.edges()
    who, starts = _attached(group.reshape(len(s.T), 3 if s.T.shape[1] == 3 else 6), len(edges))
    return _cells([who[starts[i]:starts[i + 1]] for i in at.tolist()])


def _vertex_attachments(s, nargout, ID=None):
    n = len(s.P)
    asked = range(n) if ID is None else indices("vertexAttachments", ID, n, "ID").ravel(order="F").tolist()
    who, starts = _attached(s.T, n)
    return _cells([who[starts[i]:starts[i + 1]] for i in asked])


def _outward(s):
    """the boundary's triangles of tetrahedra, counterclockwise from outside"""
    F = _facets(s.T)
    F = F[s.across().reshape(-1) == -1]
    who = np.flatnonzero(s.across().reshape(-1) == -1) // 4
    if len(F):
        c = s.P[s.T[who]]
        back = turn(*c.transpose(1, 0, 2)) < 0
        F[back] = F[back][:, [0, 2, 1]]
    # (each from its least corner, and sorted)
    F = np.take_along_axis(F, (np.argmin(F, axis=1)[:, None] + np.arange(3)) % 3, axis=1)
    return F[np.lexsort(F.T[::-1])]


def _rim(s):
    if s.T.shape[1] == 4:
        return _outward(s)
    return loops(s.T, s.across())


def _free_boundary(s, nargout):
    F = _rim(s)
    if nargout < 2:
        return _unmat(F + 1.0)
    on = np.zeros(len(s.P), bool)
    on[F.reshape(-1)] = True
    return [_unmat(np.cumsum(on)[F] + 0.0), _unmat(s.P[on])]


def _face_normal(s, nargout, ID=None):
    s.triangles("faceNormal")
    c = s.P[s.simplices("faceNormal", ID)]
    if c.shape[2] == 2:
        c = np.concatenate([c, np.zeros(c.shape[:2] + (1,))], axis=2)
    with np.errstate(all="ignore"):
        n = _cross(c[:, 1] - c[:, 0], c[:, 2] - c[:, 0])
        n = n / np.abs(n).max(axis=1, keepdims=True)
        return _unmat(n / _length(n)[:, None])


def _feature_edges(s, nargout, theta):
    T = s.triangles("featureEdges")
    angle = real("featureEdges", theta, "theta")
    if angle.size != 1 or not 0 <= angle[0, 0] <= _math.pi:
        raise _err("featureEdges: theta must be one angle from 0 to pi.")
    group, edges = _alike(_facets(T))
    count = np.bincount(group, minlength=len(edges))
    feature = count != 2
    if s.P.shape[1] == 3 and len(T):
        order = np.argsort(group, kind="stable")
        starts = np.r_[0, np.cumsum(count)]
        pair = np.flatnonzero(count == 2)
        h, g = order[starts[pair]], order[starts[pair] + 1]
        a, b = s.P[edges[pair, 0]], s.P[edges[pair, 1]]
        along = b - a
        # the two triangles as directions from the edge: they go on straight where these are opposite
        u, v = [_cross(along, _cross(s.P[T.reshape(-1)[x]] - a, along)) for x in (h, g)]
        off = np.arctan2(_length(_cross(u, v)), -(u * v).sum(axis=1))
        feature[pair] = off > angle[0, 0]
    return _unmat(edges[feature] + 1.0)


def nearest(B, Q):
    """for each row of Q the nearest row of B, the least of equally near ones: numbers from 0 and distances"""
    import _algos
    r = _algos.call("shapes", "nearest-points", (np.ascontiguousarray(B), np.ascontiguousarray(Q)), (Q.shape[1],))
    if type(r) is int:
        raise MemoryError("nearestNeighbor: more points than 32-bit numbers can count")
    r = r[0].astype(np.int64)
    r[r == _NONE] = -1
    D = np.full(len(Q), np.nan)
    ok = r >= 0
    with np.errstate(over="ignore"):
        d = np.abs(Q[ok] - B[r[ok]])
        far = np.hypot(d[:, 0], d[:, 1])
        D[ok] = far if d.shape[1] == 2 else np.hypot(far, d[:, 2])
    return r, D


def _nearest_neighbor(s, nargout, *args):
    Q, _ = queries("nearestNeighbor", args, s.P.shape[1])
    if len(s.T):
        i, d = nearest(s.P, Q)
    else:
        i, d = np.full(len(Q), -1), np.full(len(Q), np.nan)
    i = _unmat(np.where(i < 0, np.nan, i + 1.0))
    return [i, _unmat(d)] if nargout > 1 else i


def locate(P, T, Q):
    """the last simplex that holds each row of Q, or -1, exactly"""
    from _packs import contour_tri_interp as side
    if not len(T) or not len(Q):
        return np.full(len(Q), -1)
    at = side.locate(P, T[::-1], Q)
    return np.where(at < 0, -1, len(T) - 1 - at)


def _point_location(s, nargout, *args):
    d = s.P.shape[1]
    if s.T.shape[1] != d + 1:
        raise _err("pointLocation is for triangles in the plane and tetrahedra in space, not for a surface in space.")
    Q, _ = queries("pointLocation", args, d)
    known = np.isfinite(Q).all(axis=1)
    at = np.full(len(Q), -1)
    try:
        at[known] = locate(s.P, s.T, Q[known])
    except ValueError as e:
        raise _err("pointLocation: %s." % e)
    ID = _unmat(np.where(at < 0, np.nan, at + 1.0))
    if nargout < 2:
        return ID
    B = np.full((len(Q), d + 1), np.nan)
    there = np.flatnonzero(at >= 0)
    B[there] = _weights(s.P[s.T[at[there]]], Q[there], True)
    return [ID, _unmat(B)]


def _vertex_normal(s, nargout, *args):
    raise _err("vertexNormal is not supported in Sagebrush: MathWorks' page doesn't say how the normals of the triangles at a vertex are "
               "weighted. faceNormal and vertexAttachments give what an average of your own needs.")


_TRIANGULATION = {
    "barycentricToCartesian": _to_cartesian, "cartesianToBarycentric": _to_barycentric, "circumcenter": _circumcenter,
    "edgeAttachments": _edge_attachments, "edges": _edges, "faceNormal": _face_normal, "featureEdges": _feature_edges,
    "freeBoundary": _free_boundary, "incenter": _incenter, "isConnected": _is_connected, "nearestNeighbor": _nearest_neighbor,
    "neighbors": _neighbors, "pointLocation": _point_location, "vertexAttachments": _vertex_attachments, "vertexNormal": _vertex_normal,
}
Triangulation.functions = _TRIANGULATION


@_bi("triangulation")
def triangulation_(nargout, *args):
    """TR = triangulation(T, P), triangulation(T, x, y), triangulation(T, x, y, z)"""
    name = "triangulation"
    if len(args) < 2:
        raise _err("Not enough input arguments.", "MATLAB:minrhs")
    if len(args) > 4:
        raise _err("Too many input arguments.", "MATLAB:TooManyInputs")
    P = real(name, args[1]) if len(args) == 2 else together(name, args[1:])
    if P.shape[1] not in (2, 3):
        raise _err("triangulation: the points must have two or three coordinates.")
    T = indices(name, args[0], len(P), "the vertices in T")
    if T.shape[1] != 3 and (T.shape[1], P.shape[1]) != (4, 3):
        raise _err("triangulation: T must have three columns, or four with points in space.")
    return Triangulation(finite(name, P), T)


# ------------------------------------------------------------------ Delaunay triangulations

DUPLICATES = "Duplicate data points have been detected and removed."


def tetrahedra(P):
    """the Delaunay tetrahedra of different points in space, corners from least to greatest but for the turn (positive), sorted;
    none for points in one plane"""
    from _packs import scattered_scattered as side
    if len(P) < 4:
        return np.zeros((0, 4), np.int64)
    try:
        (vertex, corners, _), count = side._triangulate(P)
    except RuntimeError:
        return np.zeros((0, 4), np.int64)
    # (its vertices are the points in an order of its own)
    point = np.empty(len(P), np.int64)
    point[vertex.astype(np.int64)] = np.arange(len(P))
    T = np.sort(point[corners[:count].astype(np.int64)], axis=1)
    back = turn(*P[T].transpose(1, 0, 2)) < 0
    T[back] = T[back][:, [0, 1, 3, 2]]
    return T[np.lexsort(T.T[::-1])]


def _crossings(P, C):
    """the pairs of constraints (rows of C) that cross inside of both, exactly"""
    found = []
    A, B = P[C[:, 0]], P[C[:, 1]]
    low, high = np.minimum(A, B), np.maximum(A, B)
    for i in range(len(C) - 1):
        j = i + 1 + np.flatnonzero(((low[i + 1:] <= high[i]) & (low[i] <= high[i + 1:])).all(axis=1))
        if not len(j):
            continue
        s = turn(A[i], B[i], A[j]) * turn(A[i], B[i], B[j])
        t = turn(A[j], B[j], A[i]) * turn(A[j], B[j], B[i])
        found += [(i, k) for k in j[(s < 0) & (t < 0)].tolist()]
    return found


def _split(P, C):
    """constraints that cross, cut there: new points at the crossings, rounded, and the constraints between them"""
    n = len(P)
    where = {}
    cuts = {}
    for i, j in _crossings(P, C):
        (ax, ay), (bx, by), (cx, cy), (dx, dy) = _exact(P[[*C[i], *C[j]]].tolist())
        den = (bx - ax) * (dy - cy) - (by - ay) * (dx - cx)
        s = ((cx - ax) * (dy - cy) - (cy - ay) * (dx - cx)) / den
        t = ((cx - ax) * (by - ay) - (cy - ay) * (bx - ax)) / den
        x = (float(ax + s * (bx - ax)) + 0.0, float(ay + s * (by - ay)) + 0.0)
        if not where:
            where = {tuple(p): k for k, p in enumerate(P.tolist())}
        k = where.setdefault(x, len(where))
        cuts.setdefault(i, []).append((s, k))
        cuts.setdefault(j, []).append((t, k))
    if not cuts:
        return P, C
    out = []
    for i, (a, b) in enumerate(C.tolist()):
        chain = [a, *(k for _, k in sorted(cuts.get(i, ()))), b]
        out += [(u, v) for u, v in zip(chain, chain[1:]) if u != v]
    new = [p for p, k in where.items() if k >= n]
    return np.concatenate([P, np.array(new).reshape(-1, 2)]), np.array(out, np.int64)


class DelaunayTriangulation(Triangulation):
    """delaunayTriangulation: also the constraints C (c, 2), and in the plane whether each triangle is inside of the curves they make"""
    __slots__ = ("C", "inside")
    mclass = "delaunayTriangulation"
    properties = ("Points", "ConnectivityList", "Constraints")

    def __init__(self, P, C):
        name = self.mclass
        first = first_of_each(P)
        kept = np.flatnonzero(first == np.arange(len(P)))
        if len(kept) < len(P):
            _m.warning_(DUPLICATES + "\n The Triangulation indices and constraints are defined with respect to the unique set of "
                        "points in delaunayTriangulation.")
            P, C = P[kept], np.searchsorted(kept, first)[C]
        C = C[C[:, 0] != C[:, 1]]
        self.inside = None
        if P.shape[1] == 3:
            if len(C):
                raise _err("%s: constraints are for points in the plane only." % name)
            T, across = tetrahedra(P), None
        else:
            from _packs import triangles_cdt as side
            split = False
            while True:
                try:
                    t = side.triangulate(P, C)
                    break
                except side.Refused as e:
                    if e.what != side._CROSSING:
                        raise
                # (a new point is a rounded one, so that its two halves can cross others)
                P, C = _split(P, C)
                split = True
            if split:
                _m.warning_("Intersecting edge constraints have been split, this may have added new points into the triangulation.")
            T, across = t.triangles.astype(np.int64), t.neighbours.astype(np.int64)
            if t.closed:
                self.inside = t.inside
        Triangulation.__init__(self, P, T)
        self.C = C
        if across is not None:
            self.memo["across"] = across

    def extra(self):
        return self.C.tobytes()

    def property(self, name):
        if name == "Constraints":
            return _unmat(self.C + 1.0) if len(self.C) else np.zeros((0, 0))
        return Triangulation.property(self, name)

    def setprop(self, name, v):
        what = self.mclass
        d = self.P.shape[1]
        if name == "Points":
            P = finite(what, real(what, v))
            if P.shape[1] not in ((d,) if len(self.P) else (2, 3)):
                raise _err("%s: the points must have %d coordinates." % (what, d))
            C = self.C
            if len(P) < len(self.P) and len(C):
                # (points were taken out: the constraints between those that are still there stay)
                where = {}
                for k, p in enumerate(P.tolist()):
                    where.setdefault(tuple(p), k)
                now = np.array([where.get(tuple(p), -1) for p in self.P.tolist()], np.int64)[C]
                C = now[(now >= 0).all(axis=1)]
            return DelaunayTriangulation(P, C)
        if name == "Constraints":
            return DelaunayTriangulation(self.P, _constraints(v, len(self.P)))
        self.getprop(name)
        raise _err("The ConnectivityList of a delaunayTriangulation can't be set: it follows from the points and constraints.")


def _constraints(C, n):
    name = "delaunayTriangulation"
    if _numel(C) == 0:
        return np.zeros((0, 2), np.int64)
    c = indices(name, C, n, "the constraints")
    if c.shape[1] != 2:
        raise _err("%s: the constraints must be a matrix with two columns." % name)
    return c


def _convex_hull(s, nargout):
    if s.T.shape[1] == 4:
        F = _outward(s)
        if nargout < 2:
            return _unmat(F + 1.0)
        return [_unmat(F + 1.0), _math.fsum(np.abs(_size(s.P[s.T])).tolist()) / 6]
    F = loops(s.T, s.across())
    v = F[:, 0]
    k = _unmat(np.r_[v, v[:1]][:, None] + 1.0) if len(v) else np.zeros((0, 0))
    return [k, _math.fsum(np.abs(_size(s.P[s.T])).tolist()) / 2] if nargout > 1 else k


def _is_interior(s, nargout):
    if not len(s.C):
        raise _err("isInterior: the triangulation has no constraints that could bound an interior.")
    if s.inside is None:
        raise _err("isInterior: the constraints don't form closed curves.")
    return _m._box(s.inside.reshape(1, -1).copy())


def _voronoi_diagram(s, nargout):
    if not len(s.T):
        raise _err("voronoiDiagram: the triangulation is empty.")
    if len(s.C):
        raise _err("voronoiDiagram: a triangulation with constraints has no Voronoi diagram: remove them first.")
    import _matlab_geometry
    return _matlab_geometry.cells("voronoiDiagram", s.P, nargout)


DelaunayTriangulation.functions = {**_TRIANGULATION, "convexHull": _convex_hull, "isInterior": _is_interior, "voronoiDiagram": _voronoi_diagram}


@_bi("delaunayTriangulation")
def delaunay_triangulation_(nargout, *args):
    """DT = delaunayTriangulation(P), (P, C), (x, y), (x, y, C), (x, y, z), or ()"""
    name = "delaunayTriangulation"
    if len(args) > 3:
        raise _err("Too many input arguments.", "MATLAB:TooManyInputs")
    if not args:
        return DelaunayTriangulation(np.zeros((0, 2)), np.zeros((0, 2), np.int64))
    # (P has two or three columns, and x is one)
    if len(args) == 1 or _dims(args[0])[1] in (2, 3):
        P, rest = real(name, args[0]), args[1:]
        if P.shape[1] not in (2, 3):
            raise _err("%s: the matrix of points must have two or three columns." % name)
        if len(rest) > 1:
            raise _err("Too many input arguments.", "MATLAB:TooManyInputs")
    else:
        solid = len(args) == 3 and _numel(args[2]) and _dims(args[2])[1] == 1
        P, rest = together(name, args[:3 if solid else 2], "x, y and z" if solid else "x and y"), args[3 if solid else 2:]
    finite(name, P)
    return DelaunayTriangulation(P, _constraints(rest[0], len(P)) if rest else np.zeros((0, 2), np.int64))


# ------------------------------------------------------------------ interpolation of scattered data

_METHODS = ("linear", "nearest", "natural")
_OUTSIDE = ("linear", "nearest", "boundary", "none")
_NO_NATURAL = "natural neighbor interpolation is not supported in Sagebrush yet. Use 'linear' or 'nearest'."


def _choice(name, v, among, what):
    t = _text(v).lower() if _istext(v) else ""
    if t not in among:
        raise _err("%s: the %s must be %s." % (name, what, ", ".join("'%s'" % m for m in among[:-1]) + " or '%s'" % among[-1]))
    return t


def values(name, v, n, apart=()):
    """the values at n points, float64 or complex128 columns: a vector, a matrix with a row for each point, or a matrix of the same size
    as the matrices of coordinates `apart`, read by columns as they are"""
    if not _m._isnumlike(v) or _istext(v) or type(v) is _m.Sparse:
        raise _err("%s: the values must be a full numeric array." % name)
    V = np.array(_m._farr(v).T)
    if V.ndim == 2 and V.size == n and n and (1 in V.shape or apart and all(_dims(a) == _dims(v) for a in apart)):
        V = V.reshape((n, 1), order="F")
    if V.ndim != 2 or len(V) != n:
        raise _err("%s: there must be a value for each of the %d points." % (name, n))
    return np.ascontiguousarray(V)


def merged(name, P, V):
    """points without repeated ones, the values there averaged"""
    first = first_of_each(P)
    kept = np.flatnonzero(first == np.arange(len(P)))
    if len(kept) == len(P):
        return P, V
    _m.warning_("%s: some points are given more than once. They are taken as one, with the mean of their values." % name)
    at = np.searchsorted(kept, first)
    total = np.zeros((len(kept), V.shape[1]), V.dtype)
    np.add.at(total, at, V)
    return P[kept], total / np.bincount(at)[:, None]


def triangles_of(P):
    """the Delaunay triangles or tetrahedra of different points"""
    if P.shape[1] == 3:
        return tetrahedra(P)
    from _packs import triangles_cdt as side
    return side.triangulate(P).triangles.astype(np.int64)


def linear(P, T, V, Q):
    """(the values (m, k) of the function linear on the simplices, NaN outside; which queries are outside)"""
    from _packs import contour_tri_interp as side
    out = np.full((len(Q), V.shape[1]), np.nan, V.dtype)
    known = np.isfinite(Q).all(axis=1)
    outside = np.ones(len(Q), bool)
    if len(T) and known.any():
        try:
            got, beyond = side.on_mesh(P, T, V, Q[known])
        except ValueError as e:
            raise _err("the interpolation failed: %s." % e)
        out[known] = got
        outside[np.flatnonzero(known)[~beyond]] = False
    return out, outside


def _grid(args):
    """grid vectors {xq, yq[, zq]}: rows of points, the last coordinate slowest, and the size"""
    c = args[0]
    vectors = [real("scatteredInterpolant", v, "the grid vectors").ravel(order="F") for v in c.a]
    size = tuple(len(v) for v in vectors)
    Q = np.stack([g.ravel(order="F") for g in np.meshgrid(*vectors, indexing="ij")], axis=1)
    return Q, size


def near(P, V, Q):
    """the values at the points nearest to those of Q, NaN where Q isn't finite"""
    i, _ = nearest(P, Q)
    out = V[i]
    if (i < 0).any():
        out = out + 0.0
        out[i < 0] = np.nan
    return out


class ScatteredInterpolant(GeometryValue):
    """scatteredInterpolant: points P, values V (n, k), the two methods; memo, shared by copies with the same points: their
    triangulation"""
    __slots__ = ("P", "V", "Method", "ExtrapolationMethod", "single", "memo")
    mclass = "scatteredInterpolant"
    properties = ("Points", "Values", "Method", "ExtrapolationMethod")
    shape = (1, 1)

    def __init__(self, P, V, method, outside, memo=None):
        self.P, self.V, self.Method, self.ExtrapolationMethod = P, V, method, outside
        self.memo = {} if memo is None else memo

    @property
    def a(self):
        h = _hashlib.sha256(repr((self.P.shape, self.V.shape, self.Method, self.ExtrapolationMethod)).encode()
                            + self.P.tobytes() + np.ascontiguousarray(self.V, np.complex128).tobytes()).hexdigest()
        return np.array([float(int(h[:12], 16))])

    def _like(self, items, shape):
        if tuple(shape) != (1, 1):
            self.convert(None)
        return self

    def copy(self):
        return self

    def property(self, name):
        if name == "Points":
            return _unmat(self.P.copy())
        if name == "Values":
            return _unmat(self.V.copy())
        return _m.Char(getattr(self, name))

    def setprop(self, name, v):
        self.getprop(name)
        P, V, method, outside, memo = self.P, self.V, self.Method, self.ExtrapolationMethod, self.memo
        if name == "Points":
            P, memo = finite(self.mclass, real(self.mclass, v)), None
            if P.shape[1] not in (2, 3):
                raise _err("scatteredInterpolant: the points must have two or three coordinates.")
        elif name == "Values":
            V = values(self.mclass, v, len(P)) if len(P) else np.array(_m._farr(v).T)
        elif name == "Method":
            method = _choice(self.mclass, v, _METHODS, name)
        else:
            outside = _choice(self.mclass, v, _OUTSIDE, name)
        return ScatteredInterpolant(P, V, method, outside, memo)

    def called(self, args):
        """F(Pq), F(Xq, Yq), F(Xq, Yq, Zq), F({xq, yq}), F({xq, yq, zq})"""
        name, P, V = self.mclass, self.P, self.V
        if len(V) == 1 and V.shape[1] == len(P):
            V = V.reshape(-1, 1)
        if len(P) != len(V):
            raise _err("scatteredInterpolant: there are %d points and %d values." % (len(P), len(V)))
        # (Points and Values can be set one after the other, so that only here both are known)
        if "repeated" not in self.memo:
            self.memo["repeated"] = bool((first_of_each(P) != np.arange(len(P))).any())
        if self.memo["repeated"]:
            P, V = merged(name, P, V)
        d = P.shape[1]
        if len(args) == 1 and type(args[0]) is _m.Cell:
            if len(args[0].a) != d:
                raise _err("scatteredInterpolant: there must be %d grid vectors." % d)
            Q, size = _grid(args)
        else:
            Q, size = queries(name, args, d)
            size = (len(Q), 1) if size is None else size
        if self.Method == "natural":
            raise _err("scatteredInterpolant: " + _NO_NATURAL)
        if not len(P):
            raise _err("scatteredInterpolant: there are no points to interpolate between.")
        inside = "none" if self.Method == "linear" else self.Method
        if inside == "nearest" and self.ExtrapolationMethod == "nearest":
            out = near(P, V, Q)
        else:
            if "T" not in self.memo:
                self.memo["T"] = triangles_of(P)
            if not len(self.memo["T"]):
                raise _err("scatteredInterpolant: the points lie on one line." if d == 2 else "scatteredInterpolant: the points lie in one plane.")
            out, outside = linear(P, self.memo["T"], V, Q)
            if inside == "nearest":
                out[~outside] = near(P, V, Q[~outside])
            beyond = outside & np.isfinite(Q).all(axis=1)
            if beyond.any() and self.ExtrapolationMethod != "none":
                if self.ExtrapolationMethod != "nearest":
                    raise _err("scatteredInterpolant: a query point is outside the convex hull of the points, and '%s' extrapolation is not "
                               "supported in Sagebrush: MathWorks' pages don't give its rule. Set F.ExtrapolationMethod to 'nearest', or to "
                               "'none' for NaN there." % self.ExtrapolationMethod)
                out[beyond] = near(P, V, Q[beyond])
        k = V.shape[1]
        return _m._box(np.ascontiguousarray(out.T).reshape(tuple(reversed(tuple(size) if k == 1 else tuple(size) + (k,) if size[1:] != (1,) else (size[0], k)))))


@_bi("scatteredInterpolant")
def scattered_interpolant_(nargout, *args):
    """F = scatteredInterpolant(x, y, v), (x, y, z, v), (P, v), then Method and ExtrapolationMethod; or ()"""
    name = "scatteredInterpolant"
    k = next((i for i, a in enumerate(args) if _istext(a)), len(args))
    data, words = args[:k], args[k:]
    if len(words) > 2 or len(data) > 4:
        raise _err("Too many input arguments.", "MATLAB:TooManyInputs")
    if len(data) == 1 or words and not data:
        raise _err("Not enough input arguments.", "MATLAB:minrhs")
    method = _choice(name, words[0], _METHODS, "Method") if words else "linear"
    outside = _choice(name, words[1], _OUTSIDE, "ExtrapolationMethod") if len(words) > 1 else "nearest" if method == "nearest" else "linear"
    if not data:
        return ScatteredInterpolant(np.zeros((0, 0)), np.zeros((0, 0)), method, outside)
    P = real(name, data[0]) if len(data) == 2 else together(name, data[:-1], "the coordinates")
    if P.shape[1] not in (2, 3):
        raise _err("scatteredInterpolant: the points must have two or three coordinates.")
    P, V = merged(name, finite(name, P), values(name, data[-1], len(P), data[:-1] if len(data) > 2 else ()))
    return ScatteredInterpolant(P, V, method, outside)


# (nearestNeighbor and the like are an alphaShape's too: lib/_packs/shapes_alpha_shape.py)
for _n in DelaunayTriangulation.functions:
    _bi(_n)(function(_n))

_m._lazy_loaded(__name__)
