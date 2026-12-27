"""Adaptive quadrature for integral, quadgk (gauss_kronrod) and quad (simpson), for lib/_matlab_funfun.py.

Written from public sources: published papers and MathWorks' documentation pages.
  [S]  L. F. Shampine, Vectorized adaptive quadrature in MATLAB, J. Comput.
       Appl. Math. 211 (2008) 131-140 (text of the author's preprint)
  [GG] W. Gander, W. Gautschi, Adaptive Quadrature - Revisited, BIT 40 (2000)
       84-101 (the text of sections 2 and 3, not the program listings)
  [I]  www.mathworks.com/help/matlab/ref/integral.html
  [Q]  www.mathworks.com/help/matlab/ref/quadgk.html
  [D]  www.mathworks.com/help/matlab/ref/quad.html
"Own rule" marks what no source settles (design/matlab.md lists these rules).
"""
import math
from typing import Any, NamedTuple

import numpy as np

# The (7,15) Gauss-Kronrod pair, computed from its definition
# (zeros of P7 and of the Stieltjes polynomial, weights from moments, 50 digits): positive nodes, Kronrod weights, Gauss weights.
_PAIR = (
    (0.0, 0.2094821410847278280129992, 0.4179591836734693877551020),
    (0.2077849550078984676006894, 0.2044329400752988924141620, 0.0),
    (0.4058451513773971669066064, 0.1903505780647854099132564, 0.3818300505051189449503698),
    (0.5860872354676911302941448, 0.1690047266392679028265834, 0.0),
    (0.7415311855993944398638648, 0.1406532597155259187451896, 0.2797053914892766679014678),
    (0.8648644233597690727897128, 0.1047900103222501838398763, 0.0),
    (0.9491079123427585245261897, 0.06309209262997855329070066, 0.1294849661688696932706114),
    (0.9914553711208126392068547, 0.02293532201052922496373201, 0.0),
)
_NODES = np.array([-r[0] for r in _PAIR[:0:-1]] + [r[0] for r in _PAIR])
_WK = np.array([r[1] for r in _PAIR[:0:-1]] + [r[1] for r in _PAIR])
_WG = np.array([r[2] for r in _PAIR[:0:-1]] + [r[2] for r in _PAIR])
_WE = _WK - _WG

_MIN_INTERVALS = 10     # [S] section 5: at least 10 subintervals, 150 samples
_CLOSE = 100            # [S] section 6: arguments closer than 100 eps, relatively


class GKResult(NamedTuple):
    q: Any              # scalar, or array of f's shape with arrayvalued
    errbnd: Any         # sum of the subintervals' |K15 - G7|
    status: str         # 'converged', 'intervals', 'minstep', 'nonfinite'
    calls: int          # calls of f
    needed: int         # intervals the next halving wanted ('intervals' only)


class SimpsonResult(NamedTuple):
    q: Any
    fcnt: int           # points at which f was evaluated
    status: str         # 'converged', 'evaluations', 'minstep', 'nonfinite'


def _is_single(*values):
    return any(np.asarray(v).dtype in (np.float32, np.complex64) for v in values)


def _limit(v, name):
    a = np.asarray(v)
    if a.size != 1 or a.dtype.kind not in 'fciu':
        raise ValueError(f'{name} must be a numeric scalar.')
    z = complex(a.reshape(-1)[0])
    if z != z:
        raise ValueError(f'{name} must not be NaN.')
    return z if z.imag else z.real


def _tolerance(v, name):
    v = float(v)
    if not v >= 0:
        raise ValueError(f'{name} must be a nonnegative real scalar.')
    return v


# ---- scaled arithmetic -----------------------------------------------------
# numpy.ldexp and numpy.frexp, which Sagebrush's numpy lacks.
_POW2 = np.array([math.ldexp(1.0, k) for k in range(-1074, 1024)])


def _ldexp(v, e):
    """v 2^e, rounded once."""
    e = np.asarray(e)
    if not e.any():
        return np.asarray(v) * 1.0
    low, high = int(e.min()), int(e.max())
    if low >= -1022 and high <= 1023:
        return v * _POW2[e + 1074]
    v = v * 1.0
    e = np.where(v == 0, 0, e)                   # (a zero, often with the exponent _NONE)
    if e.min() >= -1022 and e.max() <= 1023:
        return v * _POW2[e + 1074]
    for _ in range(3):                           # a subnormal is reached by the last product alone
        s = np.clip(e, -969, 1023)
        s = np.where((e >= -1022) & (e < -969), 0, s)
        v = v * _POW2[s + 1074]
        e = e - s
    return v * _POW2[np.clip(e, -1074, 1023) + 1074]


def _frexp(v):
    """(m, e) with v = m 2^e and 0.5 <= |m| < 1; e = 0 for 0, Inf and NaN."""
    v = np.asarray(v, dtype=float)
    size = np.abs(v)
    plain = (size > 0) & (size < np.inf)
    small = size < 2.0 ** -1000
    w = np.where(small, size * 2.0 ** 1000, size)
    e = np.floor(np.log2(np.where(plain, w, 1.0))).astype(np.int64) + 1
    m = _ldexp(w, -e)
    e = e + (m >= 1.0) - (m < 0.5)               # (log2 is rounded)
    m = _ldexp(w, -e)
    return np.where(plain, np.copysign(m, v), v), np.where(plain, np.where(small, e - 1000, e), 0)


# Own rule: no product or sum may overflow, or lose a tiny part, while the
# result itself can be represented.  Real and imaginary parts are kept apart
# (last axis, length 2), and each running sum has a power of two of its own.
_NONE = -100000         # the exponent of "nothing but zeros so far"
_BIG = 1e300


def _parts(v):
    return np.stack([v.real, v.imag if v.dtype.kind == 'c' else np.zeros(v.shape)], -1)


def _split(v):
    """Mantissa and exponent, zeros with the exponent _NONE."""
    m, e = _frexp(v)
    return m, np.where(m == 0, _NONE, e.astype(np.int64))


def _raise(shift, e, *sums):
    """New exponents fit for terms 2^e (along axis 0), and the sums in them."""
    need = e.max(0)
    new = np.where(need > shift + 900, need, shift)
    return (new, *[_ldexp(v, shift - new) for v in sums])


def _magnitude(v, shift):
    """|v| of parts scaled by 2^shift, as (number, its common exponent)."""
    top = shift.max(-1)
    v = _ldexp(v, shift - top[..., None])
    return np.hypot(v[..., 0], v[..., 1]), top


def _unscale(v, shift, cplx, single):
    v = _ldexp(v, shift)
    out = np.empty(v.shape[:-1], complex if cplx else float)
    out.real = v[..., 0]
    if cplx:
        out.imag = v[..., 1]
    return out.astype(np.complex64 if cplx else np.float32) if single else out


def _length(p, q):
    """(d, m) with q - p = d m and no overflow."""
    m = np.where(np.maximum(np.abs(p), np.abs(q)) > _BIG, 4.0, 1.0)
    return q / m - p / m, m


def _middle(p, q):
    return np.where(np.maximum(np.abs(p), np.abs(q)) > _BIG, p / 2 + q / 2, p + (q - p) / 2)


# ---- mesh and changes of variable ------------------------------------------
_CUBIC, _SQUARE, _POLE = 0, 1, 2
_GRADE = 100.0


class _Cells:
    """Subintervals, one array element each.

    kind, p, q: the map; for _CUBIC the ends of its piece, else p is the centre
    and q = +1 or -1 the side.  lo, hi: the range of the map's variable t, or,
    where far is set, of 1 - t, which keeps its accuracy as t -> 1.
    """
    names = ('kind', 'p', 'q', 'far', 'lo', 'hi', 'share')

    def __init__(self, *columns):
        for name, c in zip(self.names, columns):
            setattr(self, name, c)

    def take(self, index):
        return _Cells(*[getattr(self, n)[index] for n in self.names])

    def halves(self):
        mid = (self.lo + self.hi) / 2
        c = [np.concatenate([getattr(self, n)] * 2) for n in self.names]
        n = len(mid)
        c[5][:n] = mid
        c[4][n:] = mid
        c[6] = c[6] / 2
        return _Cells(*c)

    def join(self, other):
        return _Cells(*[np.concatenate([getattr(self, n), getattr(other, n)])
                        for n in self.names])


def _abscissas(c):
    """x and dx = j1 j2 direction at the 15 nodes of each cell.

    _CUBIC, finite pieces: [S] section 5's x = (q-p)/4 t(3-t^2) + (q+p)/2,
    written from the nearer end, since t(3-t^2) + 2 = (1+t)^2 (2-t): the
    distance from an end then keeps its relative accuracy, which a singularity
    there needs.  _SQUARE, half-infinite: [S] section 4.2's x = p + u^2 with
    u = t/(1-t).  _POLE, whole line: x = p + t/(1-t^2) (own derivation: odd,
    smooth, increasing, with the simple pole of u at the infinite end).
    """
    half = ((c.hi - c.lo) / 2)[:, None]
    v = ((c.lo + c.hi) / 2)[:, None] + half * _NODES
    x = np.empty(v.shape, c.p.dtype)
    j1, j2 = np.empty(v.shape), np.empty(v.shape)
    direction = np.ones(len(v), complex)
    k = c.kind == _CUBIC
    if k.all() and c.p.dtype.kind != 'c':        # (the usual case, without the masks)
        p, q, t = c.p[:, None], c.q[:, None], v
        d, m = _length(p, q)
        s, r = 1 + t, 1 - t
        return (np.where(t < 0, p + d * (s * s * (3 - s) / 4) * m,
                         q - d * (r * r * (3 - r) / 4) * m),
                0.75 * s * r * d, np.broadcast_to(half * m, v.shape), direction)
    if k.any():
        p, q, t = c.p[k][:, None], c.q[k][:, None], v[k]
        d, m = _length(p, q)
        s, r = 1 + t, 1 - t
        x[k] = np.where(t < 0, p + d * (s * s * (3 - s) / 4) * m,
                        q - d * (r * r * (3 - r) / 4) * m)
        j1[k], j2[k] = 0.75 * s * r, half[k] * m
        if d.dtype.kind == 'c':
            direction[k] = d[:, 0]
        else:
            j1[k] *= d
    if not k.all():
        k = ~k
        w, h, far = v[k], half[k], c.far[k][:, None]
        t, r = np.where(far, 1 - w, w), np.where(far, w, 1 - w)
        square = c.kind[k][:, None] == _SQUARE
        den = r * (1 + t)
        x[k] = c.p[k][:, None] + c.q[k][:, None] * np.where(square, (t / r) ** 2, t / den)
        j1[k] = np.where(square, 2 * (t / r) / r, (1 + t * t) / den)
        j2[k] = np.where(square, h / r, h / den)
    return x, j1, j2, direction


def _place(kind, d):
    """(t, 1-t) at the distance d from the centre of _SQUARE or _POLE."""
    if d == np.inf:
        return 1.0, 0.0
    if kind == _SQUARE:
        u = d ** 0.5
        return u / (1 + u), 1 / (1 + u)
    q = float(np.hypot(1.0, 2 * d))
    if q == np.inf:
        return 1.0, 0.0
    return 2 * d / (1 + q), (1 + 1 / (q + 2 * d)) / (1 + q)


def _graded(short, limit):
    """Distances 100, 100^2, ... times a short neighbour's length, below limit.

    Own rule: a short piece shows the scale of what the user has marked.  The
    quadratic crowding of the nodes at an end reaches some 100 times below a
    piece's length, so lengths side by side differ by no more than that.
    """
    out = []
    d = short * _GRADE
    while 0 < d < limit:
        out.append(d)
        d *= _GRADE
    return out


def _real_mesh(a, b, way):
    """The first cells on the real interval a < b with sorted inner waypoints.

    Own rule, so that a waypoint can only add samples: at every place the
    samples are at least as dense as without waypoints.
    Finite: the cells without waypoints stay.  A cell with waypoints inside is
    cut there, and each piece gets the cubic map of its own in two halves, so
    that the samples crowd at the waypoints too.
    Infinite: one map per piece would crowd all samples around the waypoint,
    at a scale of 1, and jump over what lies around 0 or the finite end.  So
    the centre of the map without waypoints stays a centre, each waypoint is one
    more, and each centre has the same map and cells up to half way to the next.
    Spacing grows with the distance from the centre, and the nearest centre is
    never farther than the one without waypoints.
    From a waypoint far out, a slowly falling tail looks flat as far as the
    other centres are away; in the last cell, t -> 1, all of its mass would sit
    in one peak at that distance.  That cell is therefore cut at the distance
    of the farthest centre, or at its end if it has one, and at each 100th part.
    """
    rows = []
    if np.isfinite(a) and np.isfinite(b):
        t = np.linspace(-1, 1, _MIN_INTERVALS + 1)
        d, m = _length(a, b)
        s, r = 1 + t, 1 - t
        edge = np.where(t < 0, a + d * (s * s * (3 - s) / 4) * m,
                        b - d * (r * r * (3 - r) / 4) * m)
        for k in range(_MIN_INTERVALS):
            inside = [w for w in way if edge[k] < w < edge[k + 1]]
            if not inside:
                rows.append((_CUBIC, a, b, False, t[k], t[k + 1]))
                continue
            points = [float(edge[k]), *inside, float(edge[k + 1])]
            size = [q / m - p / m for p, q in zip(points, points[1:])]
            cuts = set(points)
            for i, (p, q) in enumerate(zip(points, points[1:])):
                if i > 0:
                    cuts.update(float(p + g * m) for g in _graded(size[i - 1], size[i] / 2))
                if i + 1 < len(size):
                    cuts.update(float(q - g * m) for g in _graded(size[i + 1], size[i] / 2))
            points = sorted(cuts)
            for p, q in zip(points, points[1:]):
                rows += [(_CUBIC, p, q, False, -1.0, 0.0), (_CUBIC, p, q, False, 0.0, 1.0)]
    else:
        whole = np.isinf(a) and np.isinf(b)
        kind = _POLE if whole else _SQUARE
        n = _MIN_INTERVALS // 2 if whole else _MIN_INTERVALS
        centres = sorted({0.0 if whole else a if np.isfinite(a) else b, *way})
        first, last = _place_back(kind, 1 / n), _place_back(kind, 1 - 1 / n)
        for i, c in enumerate(centres):
            before = c - centres[i - 1] if i else (np.inf if a == -np.inf else None)
            after = (centres[i + 1] - c if i + 1 < len(centres)
                     else (np.inf if b == np.inf else None))
            for side, gap, other in ((-1.0, before, after), (1.0, after, before)):
                if gap is None:
                    continue
                cap = _place(kind, gap / 2)
                marks = [(k / n, (n - k) / n) for k in range(n)]
                if other is not None:
                    marks += [_place(kind, d) for d in _graded(other, first)]
                if len(centres) > 1:
                    d = max(c - centres[0], centres[-1] - c) if gap == np.inf else gap / 2
                    while d > last:
                        marks.append(_place(kind, d))
                        d /= _GRADE
                marks = sorted({e for e in marks if e[1] > cap[1] and e[0] < cap[0]}) + [cap]
                for (t0, r0), (t1, r1) in zip(marks, marks[1:]):
                    rows.append((kind, c, side, True, r1, r0) if t0 >= 0.5 else
                                (kind, c, side, False, t0, t1))
    return rows


def _place_back(kind, t):
    return (t / (1 - t)) ** 2 if kind == _SQUARE else t / (1 - t * t)


def _contour_mesh(path):
    """The first cells on straight lines through complex points ([I], [Q])."""
    size = [abs(q / 4 - p / 4) for p, q in zip(path, path[1:])]
    rows = []
    for p, q, s in zip(path, path[1:], size):
        n = max(-(-_MIN_INTERVALS // len(size)),
                int(np.ceil(_MIN_INTERVALS * (s / max(sum(size), s)) ** 0.5 - 1e-9)) if s else 1)
        e = np.linspace(-1, 1, n + 1)
        rows += [(_CUBIC, p, q, False, u, v) for u, v in zip(e, e[1:])]
    return rows


_KEPT = {}               # the last first meshes of real intervals


def _first_mesh(a, b, waypoints):
    """(cells or None for an empty interval, whether complex, sign)."""
    way = [_limit(w, 'Waypoints') for w in np.asarray(waypoints).reshape(-1)]
    cplx = any(isinstance(z, complex) for z in [a, b, *way])
    sign = 1.0
    if cplx:
        path = [a, *way, b]
        if not all(np.isfinite(z) for z in path):
            raise ValueError('With complex limits or waypoints, all limits and '
                             'waypoints must be finite.')
        path = [complex(p) for i, p in enumerate(path) if i == 0 or p != path[i - 1]]
        rows = _contour_mesh(path) if len(path) > 1 else []
    elif a == b:
        rows = []
    else:
        # [Q]: points for the initial mesh.  The limits alone fix the value on
        # the real line, so the order means nothing, and a point outside the
        # interval has no place in its mesh and is passed over.
        if a > b:
            a, b, sign = b, a, -1.0
        way = sorted({w for w in way if a < w < b})
        key = (a, b, *way)
        if key in _KEPT:                         # (nothing changes a mesh once it is made)
            return _KEPT[key], cplx, sign
        rows = _real_mesh(a, b, way)
    if not rows:
        return None, cplx, sign
    z = complex if cplx else float
    kind, p, q, far, lo, hi = zip(*rows)
    # A cell's share of the tolerance ([S] section 3 takes its length).  Own
    # rule: equal at first, halved with the cell; the shares add up to 1.
    cells = _Cells(np.array(kind), np.array(p, z), np.array(q, z), np.array(far),
                   np.array(lo, float), np.array(hi, float),
                   np.full(len(rows), 1.0 / len(rows)))
    if not cplx:
        if len(_KEPT) >= 32:
            _KEPT.clear()
        _KEPT[key] = cells
    return cells, cplx, sign


def _plain(got, j1, j2):
    """K15, |K15 - G7| and exponents of real or complex values got (cells, 15,
    components) where no product comes near the ends of the double range, or
    None.  There the scaling by powers of two changes no digit."""
    both = j1 * j2
    parts = [got.real, got.imag] if got.dtype.kind == 'c' else [got]
    for v in (j1, j2, both, *parts):
        size = np.abs(v)
        if not (size.max() < 1e100 and np.where(size == 0, 1.0, size).min() > 1e-100):
            return None
    n, _, k = got.shape
    val, err, top = np.zeros((n, k, 2)), np.zeros((n, k, 2)), np.full((n, k, 2), _NONE)
    for i, v in enumerate(parts):
        g = v * both[:, :, None]
        g = g[:, :, 0] if k == 1 else g.transpose(0, 2, 1)
        val[:, :, i] = (g @ _WK).reshape(n, k)
        err[:, :, i] = np.abs(g @ _WE).reshape(n, k)
        top[:, :, i] = np.where((v != 0).any(1), 0, _NONE)
    return val, err, top


def gauss_kronrod(f, a, b, abstol=None, reltol=None, waypoints=(),
                  maxintervals=650, arrayvalued=False):
    """Integral of f from a to b by the (7,15) Gauss-Kronrod pair, after [S].

    f takes a 1-D array of points and returns as many values; with arrayvalued
    ([I]) it takes one point and returns an array.  Tolerances of None are [Q]'s
    defaults: 1e-10 and 1e-6 in double, 1e-5 and 1e-4 in single.  Accepted when
    errbnd <= max(abstol, reltol*abs(q)) ([Q]), for each element of an array.
    On a status other than 'converged', q and errbnd are the latest finite ones;
    if already the first evaluation was not finite, q is that sum, errbnd inf.
    """
    single = _is_single(a, b) or (np.size(waypoints) > 0 and _is_single(waypoints))
    a, b = _limit(a, 'The lower limit'), _limit(b, 'The upper limit')
    if abstol is not None:
        abstol = _tolerance(abstol, 'AbsTol')
    if reltol is not None:
        reltol = _tolerance(reltol, 'RelTol')
    if not (maxintervals >= 1 and (maxintervals == np.inf or maxintervals == int(maxintervals))):
        raise ValueError('MaxIntervalCount must be a positive integer.')
    cells, contour, sign = _first_mesh(a, b, waypoints)
    if cells is None:
        # Empty interval: f only gives shape and class (own rule: the integral
        # is 0 without asking whether f is finite there).
        point = np.array([a])
        if single:
            point = point.astype(np.complex64 if point.dtype.kind == 'c' else np.float32)
        v = np.asarray(f(point[0] if arrayvalued else point))
        q = np.zeros(v.shape if arrayvalued else (), v.dtype if v.dtype.kind in 'fc' else float)
        if single:
            q = q.astype(np.complex64 if q.dtype.kind == 'c' else np.float32)
        return GKResult(q[()], np.abs(q)[()], 'converged', 1, 0)

    calls = 0
    shape = ()
    cplx = contour

    def evaluate(c):
        """K15 and |K15 - G7| of each part as number and exponent, and whether
        the arguments are too close to be split."""
        nonlocal calls, single, shape, cplx
        x, j1, j2, direction = _abscissas(c)
        if single:
            x = x.astype(np.complex64 if x.dtype.kind == 'c' else np.float32)
        if not contour:
            # Own rule: rounding must not carry a point onto an end of its
            # piece; the formula is open so that singular ends are not used.
            p = c.p.astype(x.dtype)[:, None]
            cubic = c.kind == _CUBIC
            q = np.where(cubic, c.q, np.inf * c.q).astype(x.dtype)[:, None]
            if (x == p).any():
                x = np.where(x == p, np.nextafter(x, q), x)
            if (x == q).any():
                x = np.where(x == q, np.nextafter(x, p), x)
        eps = np.finfo(x.dtype).eps
        size = np.abs(x)
        close = (np.abs(np.diff(x, axis=1)) <=
                 _CLOSE * eps * np.maximum(size[:, 1:], size[:, :-1])).any(1)
        with np.errstate(**user):
            if arrayvalued:
                got = [np.asarray(f(v)) for v in x.reshape(-1)]
            else:
                got = np.asarray(f(x.reshape(-1)))
        if arrayvalued:
            calls += len(got)
            if any(g.shape != got[0].shape for g in got) or (
                    shape and got[0].shape != shape):
                raise ValueError('The function must return arrays of one size.')
            shape = got[0].shape
            got = np.array(got)
        else:
            calls += 1
            if got.size != x.size:
                raise ValueError('The function must return as many values as it '
                                 'is given points.')
        if got.dtype.kind not in 'fcbiu':
            raise ValueError('The function must return numbers.')
        single = single or _is_single(got)
        cplx = cplx or got.dtype.kind == 'c'
        got = got.astype(complex if got.dtype.kind == 'c' else float)
        got = got.reshape(len(x), 15, -1)
        plain = None if contour else _plain(got, j1, j2)
        if plain:
            return (*plain, close)
        m, e = _split(_parts(got))
        m1, e1 = _frexp(j1)
        m2, e2 = _frexp(j2)
        m = m * (m1 * m2)[:, :, None, None]
        e = e + (e1.astype(np.int64) + e2)[:, :, None, None]
        top = e.max(1)
        if contour:                              # the parts will be mixed
            top = np.broadcast_to(top.max(-1, keepdims=True), top.shape)
        g = _ldexp(m, e - top[:, None])
        val = np.einsum('i,kijp->kjp', _WK, g)
        err = np.einsum('i,kijp->kjp', _WE, g)
        if contour:
            m, e = _frexp(np.maximum(abs(direction.real), abs(direction.imag)))
            d = _ldexp(direction.real, -e), _ldexp(direction.imag, -e)
            top = top + e[:, None, None]
            val, err = (np.stack([v[..., 0] * d[0][:, None] - v[..., 1] * d[1][:, None],
                                  v[..., 0] * d[1][:, None] + v[..., 1] * d[0][:, None]], -1)
                        for v in (val, err))
        return val, np.abs(err), top, close

    def answer(q, bound, shift, top, status, needed=0):
        q = np.reshape(_unscale(sign * q, shift, cplx, single), shape)
        bound = _ldexp(bound, top)
        bound = np.reshape(bound.astype(np.float32) if single else bound, shape)
        if status != 'nonfinite' and not np.isfinite(q).all():
            status = 'nonfinite'                 # the result itself is too large
        return GKResult(q[()], bound[()], status, calls, needed)

    # Overflow and the like in this program's own arithmetic are dealt with; f
    # runs under the caller's settings.
    user = np.geterr()
    with np.errstate(all='ignore'):
        val, err, e, close = evaluate(cells)
        shift = _raise(np.full(e.shape[1:], _NONE), e)[0]
        val, err = _ldexp(val, e - shift), _ldexp(err, e - shift)
        previous = None
        while True:
            q = val.sum(0)
            size, top = _magnitude(q, shift)
            each = _magnitude(err, np.broadcast_to(shift, err.shape))[0]
            bound = each.sum(0)
            if not (np.isfinite(q).all() and np.isfinite(bound).all()):
                # [S] section 6: stop; the approximation before stands, if any.
                if previous is None:
                    return answer(q, np.full(bound.shape, np.inf), shift, top, 'nonfinite')
                return answer(*previous, 'nonfinite')
            previous = q, bound, shift, top
            at, rt = abstol, reltol
            if at is None:
                at = 1e-5 if single else 1e-10
            if rt is None:
                rt = 1e-4 if single else 1e-6
            if rt > 0:                           # [Q], [S] section 2
                rt = max(rt, 100 * np.finfo(np.float32 if single else float).eps)
            tol = (np.maximum(_ldexp(at, -top), rt * size)
                   if at < np.inf and rt < np.inf else np.full(size.shape, np.inf))
            if (bound <= tol).all():
                return answer(*previous, 'converged')
            # Halve what exceeds its share.  Own rule: a cell at the limit of
            # precision is not halved but stays in the sum with its error.
            split = (each > cells.share[:, None] * tol).any(1) & ~close
            n = int(split.sum())
            if n == 0:
                return answer(*previous, 'minstep')
            if 2 * n > maxintervals:             # [S] section 3, [Q]
                return answer(*previous, 'intervals', 2 * n)
            new = cells.take(split).halves()
            nval, nerr, e, nclose = evaluate(new)
            cells = cells.take(~split).join(new)
            shift, val, err = _raise(shift, e, val[~split], err[~split])
            val = np.concatenate([val, _ldexp(nval, e - shift)])
            err = np.concatenate([err, _ldexp(nerr, e - shift)])
            close = np.concatenate([close[~split], nclose])


# Own rule: first cuts of quad at the golden ratio, the number worst
# approximated by fractions (Hurwitz), so that no short period of f falls in
# step with the samples.  [GG] uses five random points against the same danger.
_CUT = (3 - 5 ** 0.5) / 2


def simpson(f, a, b, tol=None, trace=None, maxevals=100000):
    """Integral of f from a to b by adaptive Simpson quadrature, for quad.

    A subinterval's Simpson values with step h and h/2 are compared ([GG]
    section 3); it is accepted when they differ by at most tol ([D]: "absolute
    error tolerance", for each subinterval, 1e-6 if None or empty), or by no more
    than rounding ([GG] (2.6): eps times the integral of |f|), and then adds
    the extrapolated (16 S(h/2) - S(h))/15.  It is also closed when no number of
    the class is left between its points ([GG] (2.7)): status 'minstep'.
    Where no more than maxevals evaluations are left the estimates so far are
    summed: 'evaluations'.  All open subintervals are evaluated in one call.
    trace, if given, is called with (fcnt, left end, length, Q) for each one.
    """
    tol = 1e-6 if tol is None or np.size(tol) == 0 else _tolerance(tol, 'tol')
    single = _is_single(a, b)
    a, b = _limit(a, 'The lower limit'), _limit(b, 'The upper limit')
    if np.isinf([a, b]).any():
        raise ValueError('The limits of quad must be finite.')       # [D]
    if isinstance(a, complex) or isinstance(b, complex):
        # The straight line z = a + s (b - a), s from 0 to 1, as [I] defines
        # the integral between complex limits.
        d, cls = b - a, np.complex64 if single else complex
        r = simpson(lambda s: np.asarray(f((a + s * d).astype(cls))) * d,
                    np.float32(0) if single else 0.0, 1.0, tol,
                    None if trace is None else
                    lambda n, s, h, q: trace(n, a + s * d, h * d, q), maxevals)
        return r
    real = np.float32 if single else float
    fcnt, cplx = 0, False

    def evaluate(x):
        nonlocal fcnt, single, cplx
        with np.errstate(**user):
            v = np.asarray(f(x.reshape(-1)))
        if v.size != x.size:
            raise ValueError('The function must return as many values as it is '
                             'given points.')
        if v.dtype.kind not in 'fcbiu':
            raise ValueError('The function must return numbers.')
        single = single or _is_single(v)
        cplx = cplx or v.dtype.kind == 'c'
        fcnt += x.size
        return _parts(v.astype(complex if v.dtype.kind == 'c' else float).reshape(x.shape))

    def rule(weights, values, hm, he):
        """h sum w f and h sum w |f|, as numbers and one exponent per part."""
        m, e = _split(np.stack(values))
        top = e.max(0)
        g = _ldexp(m, e - top) * np.array(weights, float)[:, None, None]
        return g.sum(0) * hm, np.abs(g).sum(0) * hm, top + he

    user = np.geterr()
    with np.errstate(all='ignore'):
        eps = np.finfo(real).eps
        d, m = _length(a, b)
        e = np.array([a, a + _CUT * d * m, b - _CUT * d * m, b], real)
        # Seven points: the four edges and the three midpoints.
        x = np.empty(7, real)
        x[::2] = e
        x[1::2] = _middle(e[:-1], e[1:])
        y = evaluate(x)
        for i, inward in ((0, real(a + eps * d * m)), (6, real(b - eps * d * m))):
            # The device described in [S] section 6 for an infinite end value.
            if not np.isfinite(y[i]).all() and a != b:
                y[i] = evaluate(np.array([inward]))[0]
        left, mid, right = x[:-1:2], x[1::2], x[2::2]
        fl, fm, fr = y[:-1:2], y[1::2], y[2::2]
        shift = np.full(2, _NONE)
        total, weight, status = np.zeros(2), np.zeros(2), 'converged'
        if a == b:
            left = left[:0]                      # an empty interval: 0
        while len(left):
            d, m = _length(left.astype(float), right.astype(float))
            hm, he = _frexp(d)
            hm, he = hm[:, None], (he + _frexp(m)[1] - 1)[:, None]
            s1, _, e1 = rule((1 / 6, 4 / 6, 1 / 6), (fl, fm, fr), hm, he)
            shift, total, weight = _raise(shift, e1, total, weight)
            if fcnt + 2 * len(left) > maxevals:
                total, status = total + _ldexp(s1, e1 - shift).sum(0), 'evaluations'
                break
            q1, q2 = _middle(left, mid), _middle(mid, right)
            y = evaluate(np.stack([q1, q2]))
            s2, w2, e2 = rule((1 / 12, 4 / 12, 2 / 12, 4 / 12, 1 / 12),
                              (fl, y[0], fm, y[1], fr), hm, he)
            shift, total, weight = _raise(shift, e2, total, weight)
            s1, s2, w2 = (_ldexp(v, k - shift) for v, k in ((s1, e1), (s2, e2), (w2, e2)))
            best = s2 + (s2 - s1) / 15           # (16 s2 - s1)/15
            size, top = _magnitude(s2 - s1, np.broadcast_to(shift, s1.shape))
            # [GG] (2.6): is + (i1 - i2) == is.  A difference below eps times
            # the integral of |f| is rounding; no halving makes it smaller.
            noise = _magnitude(weight + w2.sum(0), shift)[0]
            floor = np.finfo(np.float32 if single else float).eps * noise
            good = size <= np.maximum(_ldexp(tol, -top), floor)
            if trace is not None:
                shown = _unscale(best, shift, cplx, single)
                for i in range(len(left)):
                    trace(fcnt, left[i], d[i] * m[i], shown[i])
            if not np.isfinite(best).all():
                total, status = total + best.sum(0), 'nonfinite'
                break
            stuck = ~good & ((q1 == left) | (q1 == mid) | (q2 == mid) | (q2 == right))
            if stuck.any():
                status = 'minstep'
            done = good | stuck
            total = total + best[done].sum(0)
            weight = weight + w2[done].sum(0)
            g = ~done
            left, mid, right, fl, fm, fr = (
                np.concatenate(p) for p in (
                    (left[g], mid[g]), (q1[g], q2[g]), (mid[g], right[g]),
                    (fl[g], fm[g]), (y[0][g], y[1][g]), (fm[g], fr[g])))
        q = _unscale(total, shift, cplx, single)
    if not np.isfinite(q).all():
        status = 'nonfinite'
    return SimpsonResult(q[()], fcnt, status)
