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
Known from the literature (Berntsen and Espelid, as far as the author remembers), not consulted and the
basis of no step: rules which vanish on polynomials as error estimates (null rules, used in pairs). The
rules, the pairs' use and the factor here are derived and measured by the author.
"""
import math
from collections import namedtuple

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
_KE = np.array([_WK, _WK - _WG]).T      # values @ _KE: K15 and K15 - G7
_EK = _KE.T.copy()
# _ENDS @ values: the polynomial through a cell's 15 values at its two ends.
_ENDS = np.array([[math.prod((e - r) / (p - r) for r in _NODES.tolist() if r != p)
                   for p in _NODES.tolist()] for e in (-1.0, 1.0)])


def _null_rules():
    """Six rules with the integral 0 for polynomials to degree 13, 12, ..., 8.

    On 15 points the first is unique but for a factor, so it is K15 - G7; the others
    are orthogonal to it and to each other, with the same sum of squares.
    """
    basis = []
    for k in range(15):                          # Gram-Schmidt, twice for rounding
        v = basis[-1] * _NODES if k else _NODES * 0 + 1
        for _ in range(2):
            for b in basis:
                v = v - (b @ v) * b
        basis.append(v / (v @ v) ** 0.5)
    size = ((_WK - _WG) @ (_WK - _WG)) ** 0.5
    return np.array([size * b for b in basis[:8:-1]])


_NULL = _null_rules()
_KEN = np.concatenate([_KE, _NULL[:2].T], 1)     # with E1's two rules


_MIN_INTERVALS = 10     # [S] section 5: at least 10 subintervals, 150 samples
_CLOSE = 100            # [S] section 6: arguments closer than 100 eps, relatively
_EPS, _EPS1 = 2.0 ** -52, 2.0 ** -23        # double, single
_INF = float('inf')
_LARGEST, _LARGEST1 = (2 - _EPS) * 2.0 ** 1023, (2 - _EPS1) * 2.0 ** 127

# q: scalar, or array of f's shape with arrayvalued; errbnd: sum of the
# subintervals' |K15 - G7|; status: 'converged', 'intervals', 'minstep',
# 'nonfinite'; calls: calls of f; needed: intervals the next halving wanted
# (status 'intervals' only).
GKResult = namedtuple('GKResult', 'q errbnd status calls needed')
# fcnt: points at which f was evaluated; status: 'converged', 'evaluations',
# 'minstep', 'nonfinite'.
SimpsonResult = namedtuple('SimpsonResult', 'q fcnt status')


def _is_single(v):
    # The exact type: np.float32 may be a subclass of float.
    if type(v) in (float, int, complex):
        return False
    return np.asarray(v).dtype in (np.float32, np.complex64)


def _limit(v, name):
    if type(v) is not float:
        a = np.asarray(v)
        if a.size != 1 or a.dtype.kind not in 'fciu':
            raise ValueError(f'{name} must be a numeric scalar.')
        v = complex(a.reshape(-1)[0])
        if not v.imag:
            v = v.real
    if v != v:
        raise ValueError(f'{name} must not be NaN.')
    return v


def _tolerance(v, name):
    v = float(v)
    if not v >= 0:
        raise ValueError(f'{name} must be a nonnegative real scalar.')
    return v


def _values(v, n):
    """f's answer as a double or complex array, and whether it was single."""
    if type(v) is not np.ndarray:
        v = np.asarray(v)
    if v.size != n:
        raise ValueError('The function must return as many values as it is '
                         'given points.')
    return _numbers(v)


def _numbers(v):
    kind = v.dtype.kind
    if kind == 'f':
        if v.dtype == np.float64:
            return v, False
        return v.astype(float), v.dtype == np.float32
    if kind == 'c':
        return v.astype(complex), v.dtype == np.complex64
    if kind not in 'biu':
        raise ValueError('The function must return numbers.')
    return v.astype(float), False


# ---- powers of two ----------------------------------------------------------
def _times2(x, k):
    """x 2^k for an integer k, without overflow or loss on the way."""
    while abs(k) > 1000:
        step = 1000 if k > 0 else -1000
        x = x * 2.0 ** step
        k -= step
    return x * 2.0 ** k


def _exponent(v):
    """The binary exponent of a number, 0 for 0 and what is not finite."""
    return math.frexp(v)[1] if v - v == 0 else 0


# ---- pieces with few numbers of the class inside (own rule, design/matlab.md) --------
_FEW = 256              # up to so many, all of them are sampled
_THIN = 1e-300          # lengths below this are themselves rounded (denormal)
_WARY = 32.0            # weight of what an unresolved end may hide


def _top(single):
    """The class's largest number, and from where on a mesh must heed it."""
    return (_LARGEST1, 1e30) if single else (_LARGEST, _BIG)


def _gap_up(x, single):
    """The distance from x to the next larger number of the class."""
    m, e = math.frexp(abs(x))
    low, digits = (-125, 24) if single else (-1021, 53)
    e = max(e, low) if x else low
    if x < 0 and m == 0.5 and e > low:
        e -= 1
    return math.ldexp(1.0, e - digits)


def _between(p, q, single):
    """The class's numbers strictly between p < q, or None if more than _FEW."""
    if q - p > (_FEW + 2) * _gap_up(max(abs(p), abs(q)), single):
        return None
    # A limit below the least single would become -Inf, and stay there.
    x = max(float(np.float32(p)), -_LARGEST1) if single else p
    out = []
    while x < q:
        if x > p:
            out.append(x)
            if len(out) > _FEW:
                return None
        x += _gap_up(x, single)
    return out


def _on_line(p, q, single):
    """The same for a piece of a contour: up to 15 different points inside."""
    size = max(abs(p.real), abs(p.imag), abs(q.real), abs(q.imag))
    if max(abs(q.real - p.real), abs(q.imag - p.imag)) > _FEW * _gap_up(size, single):
        return None
    out = []
    for k in range(1, 16):
        z = p + (q - p) * (k / 16)
        if single:
            z = complex(np.complex64(z))
        if z != p and z != q and z not in out:
            out.append(z)
    return out


# ---- mesh and changes of variable ------------------------------------------
# A cell is a row of six numbers: middle and half width in the variable v of
# its map, share of the tolerance, and three numbers of the map:
#   _CUBIC           end point e, length d (negative at a right end), 3/4 |d|;
#                    v is the distance from e in t, 0 < v < 1
#   _SQUARE, _POLE   centre c, side +1 or -1, far; v = t, or 1 - t where far = 1,
#                    which keeps its accuracy as t -> 1
_CUBIC, _SQUARE, _POLE = 0, 1, 2
_GRADE = 100.0
_BIG = 1e290

# row @ _HALVE: the two halves of a cell, side by side.
_HALVE = np.zeros((6, 12))
for _i in range(6):
    _HALVE[_i, _i] = _HALVE[_i, _i + 6] = 0.5 if _i in (1, 2) else 1.0
_HALVE[1, 0], _HALVE[1, 6] = -0.5, 0.5


def _maps(cells, kind, mult=1.0):
    """x at the 15 nodes of each cell, and dx as the product of two factors.

    _CUBIC, finite pieces: [S] section 5's x = (q-p)/4 t(3-t^2) + (q+p)/2.
    From the nearer end, since t(3-t^2) + 2 = (1+t)^2 (2-t): x = e + d v^2
    (3-v)/4, so that the distance from an end, which a singularity there needs,
    keeps its relative accuracy.  _SQUARE, half-infinite: [S] section 4.2's
    x = c + u^2 with u = t/(1-t).  _POLE, whole line: x = c + t/(1-t^2) (own
    derivation: odd, smooth, increasing, with the simple pole of u at the
    infinite end).  The first factor of dx is at most the distance from c, the
    second of the size of 1, so that neither overflows before x does.
    """
    half = cells[:, 1:2]
    if cells.dtype.kind == 'c':
        half = half.real
        v = cells[:, :1].real + half * _NODES
    else:
        v = cells[:, :1] + half * _NODES
    if kind == _CUBIC:
        x = cells[:, 3:4] + cells[:, 4:5] * (v * v * (3.0 - v) * (0.25 * mult))
        return x, v * (2.0 - v) * (half * cells[:, 5:6]), 1.0
    far = cells[:, 5:6]
    turn = (1.0 - 2.0 * far) * v
    t, r = far + turn, (1.0 - far) - turn
    if kind == _SQUARE:
        u = t / r
        return cells[:, 3:4] + cells[:, 4:5] * (u * u), u / r, 2.0 * half / r
    den = r * (1.0 + t)
    return cells[:, 3:4] + cells[:, 4:5] * (t / den), 0.5 * (1.0 + t * t) / den, 2.0 * half / den


def _piece(p, q, mult, more=0.0):
    """The map's numbers at the left and the right end of a finite piece.

    more corrects the length where p or q is the rounded edge of a cell.
    """
    d = q / mult - p / mult if mult != 1.0 else q - p
    d += more
    return (p, d, 0.75 * d), (q, -d, 0.75 * d)


def _place(kind, d):
    """(t, 1-t) at the distance d from the centre of _SQUARE or _POLE."""
    if d == np.inf:
        return 1.0, 0.0
    if kind == _SQUARE:
        u = d ** 0.5
        return u / (1 + u), 1 / (1 + u)
    q = math.hypot(1.0, 2 * d)
    if q == np.inf:
        return 1.0, 0.5 / d                      # d (1-t^2) = t, t -> 1
    return 2 * d / (1 + q), (1 + 1 / (q + 2 * d)) / (1 + q)


def _order(e):
    """(t, 1-t) with a key that orders places by the accurate one of the two."""
    return (0, e[0], *e) if e[0] < 0.5 else (1, -e[1], *e)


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


def _half(p, q):
    """Half the distance from p to q, also if the distance overflows."""
    return (q - p) / 2 if q - p < _INF else q / 2 - p / 2


def _mirrored(short, w, single):
    """Whether a waypoint's longer side is to begin with a piece as long as its
    shorter side, short (own rule).

    The samples next to the waypoint w then lie alike on both sides, and what is
    seen of a peak at w on one side is seen on the other.  Not if short holds a few
    numbers only: _graded's first piece already reaches the numbers next to w.
    """
    return short > 2 * _FEW * _gap_up(w, single)


def _place_back(kind, t):
    return (t / (1 - t)) ** 2 if kind == _SQUARE else t / (1 - t * t)


def _real_mesh(a, b, way, mult, tiny=None, single=False):
    """The first cells on the real interval a < b with sorted inner waypoints.

    Own rule, so that a waypoint can only add samples: at every place the
    samples are at least as dense as without waypoints.
    Finite: the cells without waypoints stay.  A cell with waypoints inside or at
    an edge is cut there, and each piece gets the cubic map of its own in two
    halves, so that the samples crowd at the waypoints too, on both sides.  A
    piece next to a much shorter one is graded (_graded), also across an edge.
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
    tiny: a list that gets the pieces with few numbers inside, instead of cells:
    (left, right, correction of the length, numbers inside); see _Integral.direct.
    """
    rows = []
    marked = set(way)

    def few(p, q, more=0.0):
        inside = None if tiny is None else _between(p, q, single)
        if inside is None:
            return False
        tiny.append((p, q, more, inside))
        return True

    def add(lo, hi, numbers):
        rows.append(((lo + hi) / 2, (hi - lo) / 2, 0.0, *numbers))

    n = _MIN_INTERVALS // 2
    if a > -_INF and b < _INF:
        left, right = _piece(a, b, mult)
        v = [k / n for k in range(n + 1)]
        far = [left[1] * (s * s * (3 - s) / 4) * mult for s in v]
        edges = [a + d for d in far] + [b - d for d in far[-2::-1]]
        for k in range(1, 2 * n) if way else ():
            # An edge that is a waypoint but for its rounding becomes the waypoint.
            w = min(way, key=lambda w: abs(w - edges[k]))
            if abs(w - edges[k]) <= 2 * _gap_up(w, single) and edges[k - 1] < w < edges[k + 1]:
                edges[k] = w
        points = sorted({*edges, *way})
        size = [q / mult - p / mult for p, q in zip(points, points[1:])]
        cuts = set(points)
        for i, p in enumerate(points[1:-1] if way else ()):
            for short, long, side, end in ((size[i], size[i + 1], mult, points[i + 2]),
                                           (size[i + 1], size[i], -mult, points[i])):
                steps = _graded(short, long / 2)
                # Beyond the middle a cut could cross that of a waypoint at the end.
                if p in marked and _mirrored(short * mult, p, single) and short < (
                        long / 2 if end in marked else long / 1.01):
                    steps.append(short)
                cuts.update(p + side * g for g in steps)
        cuts = sorted(cuts)
        for k in (*range(n), *range(2 * n - 1, n - 1, -1)):
            x0, x1 = edges[k], edges[k + 1]
            j, numbers = (k, left) if k < n else (2 * n - 1 - k, right)
            points = [x for x in cuts if x0 <= x <= x1]
            if len(points) < 2 or len(points) == 2 and x0 not in marked and x1 not in marked:
                add(v[j], v[j + 1], numbers)
                continue
            # The neighbours end at the exact edges, x0 and x1 are rounded.  In
            # an interval of a few numbers that would be a gap; so the first
            # and the last piece take the difference into their lengths.
            origin = a if k < n else b
            true0, true1 = (far[j], far[j + 1]) if k < n else (-far[j + 1], -far[j])
            first = (x0 / mult - origin / mult) - true0 / mult
            last = true1 / mult - (x1 / mult - origin / mult)
            for i, (p, q) in enumerate(zip(points, points[1:])):
                more = (first if i == 0 else 0.0) + (last if i == len(points) - 2 else 0.0)
                if few(p, q, more):
                    continue
                for ends in _piece(p, q, mult, more):
                    add(0.0, 1.0, ends)
        return _CUBIC, rows
    whole = a == -_INF and b == _INF
    kind = _POLE if whole else _SQUARE
    if not whole:
        n = _MIN_INTERVALS
    centres = {0.0 if whole else a if a > -_INF else b, *way}
    # Own rule: with a centre near the largest number the cells end there, as no
    # sample can lie beyond; tiny gets the point, for the doubt that leaves.
    top, big = _top(single)
    big = max(map(abs, centres)) > big
    if big:
        if a < 0.0 < b:
            centres.add(0.0)                     # no distance then overflows
        if tiny is not None:
            tiny += [(e, e, _INF, []) for e, end in ((-top, a), (top, b)) if abs(end) == _INF]
    centres = sorted(centres)
    first, last = _place_back(kind, 1 / n), _place_back(kind, 1 - 1 / n)
    for i, c in enumerate(centres):
        before = _half(centres[i - 1], c) if i else (_INF if a == -_INF else None)
        skip = 0.0                               # the side whose piece is tiny
        if i and shut:
            skip = -1.0
        shut = i + 1 < len(centres) and few(c, centres[i + 1])
        after = (_half(c, centres[i + 1]) if i + 1 < len(centres)
                 else (_INF if b == _INF else None))
        for side, half, other in ((-1.0, before, after), (1.0, after, before)):
            if half is None or side == skip or (shut and side > 0):
                continue
            if big and half == _INF:
                half = top - side * c
                if half <= 0.0 or few(*sorted((c, side * top))):
                    continue
            cap = _place(kind, half)
            marks = [(k / n, (n - k) / n) for k in range(n)]
            if other is not None:
                near = _graded(2 * other, first)
                if other < half / 2 and _mirrored(2 * other, c, single):
                    near += [other, 2 * other]   # and as far as the neighbour
                if kind == _POLE and 20 * other < first:
                    near.append(20 * other)      # here the nodes don't crowd: 10, not 100
                if kind == _POLE and c in marked and min(other, half) * 2 * _GRADE >= first:
                    # Own rule: this map does not crowd at its centre, as the
                    # others do; one much shorter cell does it here, unless its
                    # nodes would be a few numbers apart.
                    near += [first / g for g in (1000, 100)
                             if first / g > 5e7 * (_EPS1 if single else _EPS) * abs(c)][:1]
                marks += [_place(kind, d) for d in near]
            if len(centres) > 1:
                d = max(c - centres[0], centres[-1] - c) if half == _INF else half
                # Next to a neighbour so close that nodes soon differ by a few
                # numbers only, cells cannot be halved later; there they are
                # made fine enough at once for dx, which f multiplies.
                grade = 2.0 if half < 1e-8 * abs(c) else _GRADE
                while d > last:
                    marks.append(_place(kind, d))
                    d /= grade
            # t tells places apart near the centre, 1 - t far from it; the other
            # one of the two may be rounded to 1.
            marks = sorted({_order(e) for e in marks if _order(e) < _order(cap)})
            marks = [(e[2], e[3]) for e in marks] + [cap]
            # Cells run without gaps from the centre to the cap: consecutive
            # marks, the first at the centre.
            if marks[0][0] != 0.0:
                raise ArithmeticError('The mesh does not cover the interval.')
            for (t0, r0), (t1, r1) in zip(marks, marks[1:]):
                if t0 >= 0.5:
                    add(r1, r0, (c, side, 1.0))
                else:
                    add(t0, t1, (c, side, 0.0))
    return kind, rows


def _contour_mesh(path, mult, tiny, single):
    """The first cells on straight lines through complex points ([I], [Q])."""
    size = [abs(q / 4 - p / 4) for p, q in zip(path, path[1:])]
    whole = max(sum(size), 5e-324)
    rows = []
    for p, q, s in zip(path, path[1:], size):
        inside = _on_line(p, q, single)
        if inside is not None:
            tiny.append((p, q, 0.0, inside))
            continue
        n = max(-(-_MIN_INTERVALS // len(size)),
                int(math.ceil(_MIN_INTERVALS * min(s / whole, 1.0) ** 0.5 - 1e-9)))
        n = (n + 1) // 2                         # in each half
        for numbers in _piece(p, q, mult):
            rows += [((k + 0.5) / n, 0.5 / n, 0.0, *numbers) for k in range(n)]
    return _CUBIC, rows


def _with_shares(rows, dtype=float):
    # A cell's share of the tolerance ([S] section 3 takes its length).  Own
    # rule: equal at first, halved with the cell; the shares add up to 1.
    cells = np.array(rows, dtype)
    cells[:, 2] = 1.0 / len(rows)
    return cells


_meshes = {}            # meshes with waypoints, by limits and waypoints


def _mesh(a, b, way, mult, single=False):
    """The first cells, the pieces with few numbers inside, a list for seams."""
    if not way:
        tiny = []
        rows = _real_mesh(a, b, way, mult, tiny, single)[1]
        return _with_shares(rows) if rows else None, tiny, None
    key = (a, b, single, *way)
    if key not in _meshes:
        if len(_meshes) >= 32:
            _meshes.clear()
        tiny = []
        rows = _real_mesh(a, b, way, mult, tiny, single)[1]
        _meshes[key] = _with_shares(rows) if rows else None, tiny, []
    return _meshes[key]


# The first cells without waypoints on a unit interval, on (0, inf) and on the
# whole line: x and dx at their 150 nodes, so that the first round needs no map.
def _table(a, b):
    kind, rows = _real_mesh(a, b, [], 1.0)
    cells = _with_shares(rows)
    if kind == _CUBIC:
        cells[:, 3] = 0.0
    x, j1, j2 = _maps(cells, kind)
    return x.reshape(-1), (j1 * j2).reshape(-1)


_FIRST = {_CUBIC: _table(0.0, 1.0), _SQUARE: _table(0.0, _INF), _POLE: _table(-_INF, _INF)}
_HALF_POINTS = 15 * (_MIN_INTERVALS // 2)


def gauss_kronrod(f, a, b, abstol=None, reltol=None, waypoints=(),
                  maxintervals=650, arrayvalued=False):
    """Integral of f from a to b by the (7,15) Gauss-Kronrod pair, after [S].

    f takes a 1-D array of points and returns as many values; with arrayvalued
    ([I]) it takes one point and returns an array.  Tolerances of None are [Q]'s
    defaults: 1e-10 and 1e-6 in double, 1e-5 and 1e-4 in single.  Accepted when
    errbnd <= max(abstol, reltol*abs(q)) ([Q]), for each element of an array.
    On a status other than 'converged', q and errbnd are the latest finite ones;
    if already the first evaluation was not finite, q is that sum, errbnd inf.
    A piece between limits and waypoints with at most _FEW numbers of the class
    inside is sampled at all of them (_Integral.direct); if they don't settle its
    value, errbnd holds the size of the doubt and the status is 'minstep'.
    """
    single = _is_single(a) or _is_single(b)
    a, b = _limit(a, 'The lower limit'), _limit(b, 'The upper limit')
    if abstol is not None:
        abstol = _tolerance(abstol, 'AbsTol')
    if reltol is not None:
        reltol = _tolerance(reltol, 'RelTol')
    if maxintervals != 650 and not (maxintervals >= 1 and (
            maxintervals == _INF or maxintervals == int(maxintervals))):
        raise ValueError('MaxIntervalCount must be a positive integer.')
    way = ()
    if np.size(waypoints):
        single = single or _is_single(waypoints)
        way = np.asarray(waypoints).reshape(-1)
        if way.dtype.kind in 'fiu':
            way = way.astype(float).tolist()     # _limit is quick for these
        way = [_limit(w, 'Waypoints') for w in way]
    job = _Integral(f, abstol, reltol, maxintervals, arrayvalued, single)
    if isinstance(a, complex) or isinstance(b, complex) or (
            way and any(isinstance(w, complex) for w in way)):
        path = [a, *way, b]
        if not all(z - z == 0 for z in path):
            raise ValueError('With complex limits or waypoints, all limits and '
                             'waypoints must be finite.')
        path = [complex(p) for i, p in enumerate(path) if i == 0 or p != path[i - 1]]
        if len(path) == 1:
            return job.empty(a)
        ends = max(max(abs(z.real), abs(z.imag)) for z in path)
        lengths = [abs(q / 4 - p / 4) * 4 for p, q in zip(path, path[1:]) if _on_line(p, q, single) is None]
        job.contour = True
        if lengths:
            job.measure(ends, min(lengths))
        tiny = []
        job.kind, rows = _contour_mesh(path, job.mult, tiny, single)
        return job.start(_with_shares(rows, complex) if rows else None, tiny)
    if a == b:
        return job.empty(a)
    if a > b:
        a, b, job.sign = b, a, -1.0
    if way:
        # [Q]: points for the initial mesh.  The limits alone fix the value on
        # the real line, so the order means nothing, and a point outside the
        # interval has no place in its mesh and is passed over.
        way = sorted({w for w in way if a < w < b
                      and not (single and abs(w) > _LARGEST1)})      # Inf in single
        if way:
            job.marks = np.array(way)
    if a > -_INF and b < _INF:
        ends = max(abs(a), abs(b))
        shortest = b - a
        if way or shortest < 1e-4 * ends or ends < _THIN:
            points = [a, *way, b]
            inside = [_between(p, q, single) for p, q in zip(points, points[1:])]
            if None not in inside:               # no piece needs a mesh
                return job.start(None, [(p, q, 0.0, x) for p, q, x in zip(points, points[1:], inside)])
            shortest = min(q - p for p, q, x in zip(points, points[1:], inside) if x is None)
        job.measure(ends, shortest)
    else:
        job.kind = _POLE if a == -_INF and b == _INF else _SQUARE
        ends = max([abs(w) for w in (a, b, *way) if abs(w) < _INF], default=0.0)
        job.reach(ends)
    if way or arrayvalued or job.scaled or job.tight or job.may_be_close(1 / _MIN_INTERVALS):
        cells, tiny, job.plan = _mesh(a, b, way, job.mult, single)
        points = [a, *way, b]
        thin = [(p, q, None, [p + (q - p) * (k / 16) for k in range(1, 16)])
                for p, q in zip(points, points[1:]) if q - p < _THIN and _between(p, q, single) is None]
        return job.start(cells, tiny + thin)
    return job.easy(a, b)


class _Integral:
    """One integral on its way: cells still open, and what is done.

    The plain way takes products and sums as they come.  Own rule for when that
    is not enough: every product rounded in the denormal range is off by at most
    2^-1074, all together by less than 1e-317, which is nothing beside a result
    of 1e-300 or more; overflow shows as Inf or NaN in a sum of finite values.
    So a sum (its real and imaginary part apart) is only taken again with
    factors that are powers of two (scale, _scaled) if it is not finite though
    f is, or below 1e-300 though f is not 0.
    """
    sign, kind, mult, lengths = 1.0, _CUBIC, 1.0, 0
    scaled = tight = cplx = False
    many = False            # columns: arrayvalued or scaled
    calls = 0
    shape = ()

    def __init__(self, f, at, rt, limit, arrayvalued, single):
        self.f, self.at, self.rt, self.limit = f, at, rt, limit
        self.arrayvalued, self.single = arrayvalued, single
        self.many = arrayvalued
        self.cast = single                       # f gets single points
        self.extra = []
        self.seen = []

    def measure(self, ends, shortest):
        """Finite pieces: overflow of lengths, and pieces of a few numbers."""
        self.ends, self.shortest = ends, shortest
        if ends > _BIG:
            self.mult = 4.0
        if not 1e-200 < shortest or ends > _BIG:
            self.scaled = self.many = True
            # From the shortest piece, unless the longest would overflow then.
            self.lengths = _exponent(ends) if ends > _BIG else max(
                _exponent(shortest), _exponent(ends) - 900)
        # The first node next to an end is 5e-7 of the piece away from it.
        self.tight = not shortest * 5e-7 > ends * (1.2e-7 if self.single else 3e-16)

    def reach(self, ends):
        self.ends, self.shortest = ends, 1.0
        self.scaled = ends > 1e100
        if ends > _BIG:
            self.lengths = 64                    # room for sums of lengths
        self.many = self.many or self.scaled
        self.tight = ends > (0.1 if self.single else 1e8)

    def tolerance(self, size):
        """max(AbsTol, RelTol |q|); the defaults are [Q]'s for the class."""
        at, rt = self.at, self.rt
        if at is None:
            at = 1e-5 if self.single else 1e-10
        if rt is None:
            rt = 1e-4 if self.single else 1e-6
        elif rt > 0:                             # [Q], [S] section 2
            rt = max(rt, 100 * (_EPS1 if self.single else _EPS))
        if at == _INF or rt == _INF:
            return _INF if not self.many else np.full(size.shape, _INF)
        if self.many:
            if self.scaled:
                at = np.array([_times2(at, -int(k)) for k in self.common])
            return np.maximum(at, rt * size)
        size *= rt
        return at if at > size else size

    def empty(self, a):
        # Empty interval: f only gives shape and class (own rule: the integral
        # is 0 without asking whether f is finite there).
        point = np.array([a])
        if self.single:
            point = point.astype(np.complex64 if point.dtype.kind == 'c' else np.float32)
        v = np.asarray(self.f(point[0] if self.arrayvalued else point))
        q = np.zeros(v.shape if self.arrayvalued else (),
                     v.dtype if v.dtype.kind in 'fc' else float)
        if self.single:
            q = q.astype(np.complex64 if q.dtype.kind == 'c' else np.float32)
        return GKResult(q[()], np.abs(q)[()], 'converged', 1, 0)

    def easy(self, a, b):
        """The first round without waypoints, by the tables; often the last."""
        self.user = np.geterr()
        kind = self.kind
        table, j = _FIRST[kind]
        d = 1.0
        if kind == _CUBIC:
            d = b - a
            x = table * d
            if a:
                x[:_HALF_POINTS] += a
            x[_HALF_POINTS:] += b
        elif kind == _POLE:
            x = table * 1.0
        elif a > -_INF:
            x = table + a
        else:
            x = b - table
        if self.single:
            x = x.astype(np.float32)
        values, single = _values(self.f(x), 150)
        self.calls = 1
        if single:
            self.single = True
        if values.ndim != 1:
            values = values.reshape(-1)
        with np.errstate(all='ignore'):
            pairs = ((values * j).reshape(_MIN_INTERVALS, 15) @ _KE).tolist()
            q = bound = 0.0
            try:
                for v, e in pairs:
                    q += v
                    bound += abs(e)
            except OverflowError:                # |e| of a complex number
                bound = _INF
            q *= d
            bound *= d
            self.cplx = values.dtype.kind == 'c'
            if self.sound(q, bound, values):
                if bound <= self.tolerance(self.size(q)):
                    return self.answer(q, bound, 'converged')
                pairs = np.array(pairs) * d
                return self.rounds(_mesh(a, b, (), 1.0)[0], None, None, None,
                                   (pairs[:, 0], np.abs(pairs[:, 1])))
            cells = _mesh(a, b, (), 1.0)[0]
            return self.rounds(cells, values, *_maps(cells, kind)[1:])

    def size(self, q):
        try:
            return abs(q)
        except OverflowError:
            return _INF

    def sound(self, q, bound, values):
        """Whether plain sums may stand (class docstring)."""
        if self.many:
            if not (bool((np.abs(q) < _INF).all()) and bool((bound < _INF).all())):
                return False
            parts = [(q.real, values.real), (q.imag, values.imag)] if self.cplx else [(q, values)]
            for part, v in parts:
                low = (np.abs(part) < 1e-300).nonzero()[0]
                if len(low) and bool(v.reshape(-1, len(q))[:, low].any()):
                    return False
            return True
        if self.cplx:
            size = min(abs(q.real), abs(q.imag))
            if 1e-300 <= size and self.size(q) + bound < _INF:
                return True
            if not self.size(q) + bound < _INF:
                return False
            return ((abs(q.real) >= 1e-300 or not values.real.any())
                    and (abs(q.imag) >= 1e-300 or not values.imag.any()))
        size = abs(q) + bound
        return 1e-300 <= size < _INF or (size == 0 and not values.any())

    def evaluate(self, cells):
        x, j1, j2 = _maps(cells, self.kind, self.mult)
        if self.kind != _CUBIC and self.ends > _top(self.cast)[1]:
            # The outermost node may be rounded beyond the largest number.
            top = _top(self.cast)[0]
            x = np.minimum(np.maximum(x, -top), top)
            j1 = np.minimum(j1, _LARGEST)
        if self.cast:
            x = x.astype(np.complex64 if x.dtype.kind == 'c' else np.float32)
        if x.dtype.kind != 'c':
            # Own rule: rounding must not carry a point onto an end of its
            # piece; the formula is open so that singular ends are not used.
            # The node next to the end is the first of its cell.
            end = cells[:, 3:4]
            if self.cast:
                end = end.astype(np.float32)
            if self.tight or bool((x[:, :1] == end).any()):
                inner = np.sign(cells[:, 4:5]) * _INF
                other = end + inner
                if self.kind == _CUBIC:
                    other = cells[:, 3:4] + cells[:, 4:5] * self.mult
                inner, other = inner.astype(x.dtype), other.astype(x.dtype)
                x = np.where(x == end, np.nextafter(x, inner), x)
                x = np.where(x == other, np.nextafter(x, end), x)
        self.moved = None
        if self.may_be_close(self.width):
            # How far rounding moves a node, beside its distance from the
            # piece's end, where f may be singular (used in rough).
            away = np.minimum(np.abs(x - cells[:, 3:4]), _LARGEST)
            unit = np.maximum((_EPS1 if self.cast else _EPS) * 2.0 ** np.floor(np.log2(np.abs(x))), 2.0 ** (-149 if self.cast else -1074))
            self.moved = np.where(away > unit, unit / away, 1.0)
            step = np.minimum(np.abs(x[:, 1:] - x[:, :-1]), away[:, :-1])
            # Two nodes farther out, each some four times as far as the one before.
            rows, j, base = np.arange(len(x)), [], away[:, :1] + unit
            for last in (11, 14):
                far = away > 4 * base
                far[:, last] = True
                j.append(far.argmax(1))
                base = away[rows, j[0]][:, None]
            self.beyond = j
            here = away[rows, j[0]][:, None]
            gap = away[rows, j[1]][:, None] - here
            self.inner = (cells[:, :1].real > 1.5 * cells[:, 1:2].real) | (
                self.kind != _CUBIC and cells[:, 5:6].real == 1.0)
            self.farther = 1 + gap[:, 0] / here[:, 0]
            self.trend = np.where(gap > 0, (here - away) / np.where(gap > 0, gap, 1.0), 0.0)
            unit = unit[:, :-1]
            self.slack = np.where(step > unit, unit / step, 1.0)
        values = self.ask(x)
        if cells.dtype.kind == 'c':
            self.cplx = True
        if self.marks is not None:
            self.seen.append((x, values, j1, j2))
        return values, j1, j2

    def ask(self, x):
        """f at the points, as numbers in double."""
        with np.errstate(**self.user):
            if self.arrayvalued:
                got = [np.asarray(self.f(v)) for v in x.reshape(-1)]
            else:
                got = self.f(x.reshape(-1))
        if self.arrayvalued:
            self.calls += len(got)
            shape = got[0].shape
            if any(g.shape != shape for g in got) or (self.shape and shape != self.shape):
                raise ValueError('The function must return arrays of one size.')
            self.shape = shape
            values, single = _numbers(np.array(got))
            values = values.reshape(len(got), -1)
        else:
            self.calls += 1
            values, single = _values(got, x.size)
        if single:
            self.single = True
        if values.dtype.kind == 'c':
            self.cplx = True
        return values

    width, moved, spread = 1.0, None, None

    def rough(self, v, j, err):
        """err with the doubt that rounded nodes leave; keeps the cells' spread.

        v: values, by cell, node and column; j: dx.  Own rule: a node next to the
        end of a piece stands for a place up to one spacing away.  f may change
        there: by the slope to the next node, less that of a straight line through
        nodes farther out, times half the spacing (roots of sums of squares, as the
        nodes are rounded independently; beyond 4096 spacings from the end it is
        common rounding and not counted); and where
        r = spacing / distance from the end is near 1, a singularity up to
        |x-e|^-0.95 may hide _WARY times what f changes up to a node some four
        times as far from the end, less the line's change, taken as _WARY r^6.
        For a smooth f this is of rounding's size, for a constant 0.
        Kept for a cell that is closed though it should be halved: spread, how much
        it may hide; trust, how many times |K15 - G7| the error may be; noise,
        what rounded nodes explain of |K15 - G7| (0 if f grows like a power).
        """
        w = np.abs(j) * _WK
        rows, (near, far) = np.arange(len(v)), self.beyond
        u, o = v[rows, near], v[rows, far]
        # f ~ d^-p between two resolved nodes; below a distance d there is then
        # 1/(1-p) times d f(d), of which the samples show d f(d).  Thrice that is
        # allowed, as the rule misses more than what lies below its first node.
        p = np.log(np.abs(u) / np.abs(o)) / np.log(self.farther)[:, None]
        more = 1 / (1 - np.where(p > 0, np.minimum(p, 1 - 1 / _WARY), 0.0))
        self.trust = np.where(self.inner, _WARY, np.minimum(np.maximum(more * more / 2, 1.0), _WARY))
        self.spread = np.where(self.inner, 1.0, 3 * more) * (
            np.abs(v - v[:, 14:15]) * w[:, :, None]).sum(1)
        u, o = u[:, None], o[:, None]
        line = (u - o) * self.trend[:, :, None]
        bend = v - u - line
        slack = (w[:, :-1] * self.slack)[:, :, None]
        self.noise = np.where(p > 0.25, 0.0, (np.abs(line[:, 1:] - line[:, :-1]) * slack).sum(1))
        near = np.abs(bend[:, 1:] - bend[:, :-1]) * slack * (self.moved[:, :-1] > 1 / 4096)[:, :, None]
        most = near.max(1)
        near = most * ((near / np.where(most > 0, most, 1.0)[:, None]) ** 2).sum(1) ** 0.5
        return err + (np.abs(bend) * (_WARY * w * self.moved ** 6)[:, :, None]).sum(1) + near / 2

    def direct(self, tiny):
        """Pieces with few numbers inside: each is sampled at all of them.

        Own rule.  Three or more numbers inside: trapezoids between them, linear
        extrapolation to the ends, which are not used.  Doubt: a quarter of the
        second differences, and _WARY times the outer ones for the gaps at the
        ends, where f may be singular (nothing in it for a constant or a line).
        Fewer: they and the ends are asked.  The value is the mean of f inside, or
        of both ends if nothing is inside; doubt: twice the largest difference
        from it, or _WARY times the largest value if f is infinite at an end.
        more is None: a piece that has cells, but whose length is of denormal size,
        so that dx is rounded to multiples of 2^-1074: only the doubt from that.
        more is Inf: p = q is the largest number, where an infinite range was cut
        off.  Beyond it a function that falls like x^-2 has the integral q f(q);
        doubt: twice that, no value.
        Leaves (sum, doubt, exponent) per piece in extra; returns False if f is
        not finite inside.
        """
        points = [x if len(x) > 2 and type(p) is float else [p, *x, q] for p, q, _, x in tiny]
        x = np.array([v for part in points for v in part])
        self.asked = len(x)
        if self.cast:
            x = x.astype(np.complex64 if x.dtype.kind == 'c' else np.float32)
        values = self.ask(x).reshape(len(x), -1)
        at, fine = 0, True
        for (p, q, more, inside), part in zip(tiny, points):
            v = values[at:at + len(part)]
            at += len(part)
            if more == _INF:
                fine = fine and bool(np.isfinite(v).all())
                self.extra.append((0.0 * v[0], np.abs(v).max(0), _exponent(p) + 1))
                continue
            if more is None:
                fine = fine and bool(np.isfinite(v).all())
                self.extra.append((0.0 * v[0], 64 * np.abs(v).max(0), -1074))
                continue
            d = q - p + more
            e = _exponent(max(abs(d.real), abs(d.imag)))
            d = _times2(d, -e)
            if len(part) == len(inside):
                g = _times2(np.diff(np.array([p, *inside, q])), -e)[:, None]
                g[-1] += _times2(more, -e)
                bend = np.abs(np.diff(np.diff(v, axis=0), axis=0))
                total = ((v[:-1] / 2 + v[1:] / 2) * g[1:-1]).sum(0)
                total = total + g[0] * (v[0] + (v[0] - v[1]) * (g[0] / g[1] / 2))
                total = total + g[-1] * (v[-1] + (v[-1] - v[-2]) * (g[-1] / g[-2] / 2))
                doubt = (bend * g[1:-2]).sum(0) / 4 + _WARY * (bend[0] * g[0] + bend[-1] * g[-1])
                fine = fine and bool(np.isfinite(v).all())
            else:
                known = np.isfinite(v)
                clean = np.where(known, v, 0.0)
                number = known.sum(0)
                if inside:
                    fine = fine and bool(known[1:-1].all())
                    mean = v[1:-1].sum(0) / len(inside)
                else:
                    mean = clean[0] / np.maximum(number, 1) + clean[1] / np.maximum(number, 1)
                doubt = np.where(number == len(v), 2 * np.abs(v - mean).max(0), _WARY * np.abs(clean).max(0))
                if bool(((np.abs(v) == _INF).any(0) & (np.abs(clean).max(0) == 0)).any()):
                    self.blind = True            # infinite at an end, and no value else
                total, doubt = mean * d, doubt * abs(d)
            self.extra.append((total, doubt, e))
        return fine

    blind = False
    marks = None            # inner waypoints on the real line; with them seams is asked

    plan = None             # of the first mesh: its seams, kept with it

    def seams(self, ids, room):
        """What may hide between neighbouring cells, a row per cell; and the sum.

        Own rule.  A jump or a kink between the last node of one cell and the
        first of the next is seen by neither, and K15 and G7 agree.  But then the
        two cells disagree on f at their common edge: their polynomials (through 15
        values) are taken there.  The difference times the distance of the
        two nodes bounds what a jump between them can hide.  Where both resolve
        f it is of the size of their errors.  A waypoint may be a jump: no
        comparison across it.  To this comes unlucky's doubt.
        ids: rows of the cells in all evaluated so far.
        room: if the sum is below, the rows are not needed and None is given.
        """
        first = len(self.seen) == 1 and self.plan is not None
        x, v, j1, j2 = self.seen[0] if len(self.seen) == 1 else (
            np.concatenate([s[i] if type(s[i]) is not float else np.full((len(s[0]), 1), s[i]) for s in self.seen])
            for i in range(4))
        if len(self.seen) > 1:
            x, j1, j2 = x[ids], j1[ids], j2[ids]
        if first and self.plan:
            left, right, gap = self.plan
        else:
            x = x[:, ::14].astype(float)
            low, high = x.min(1), x.max(1)
            order = low.argsort()
            turned = (x[:, 0] > x[:, 1]).astype(int)
            p, r = order[:-1], order[1:]
            gap = low[r] - high[p]
            fine = ((gap > 0) & (self.marks.searchsorted(high[p]) == self.marks.searchsorted(low[r], 'right'))).nonzero()[0]
            # Places in the list of all cells' ends, two for each cell.
            left, right, gap = 2 * p[fine] + 1 - turned[p[fine]], 2 * r[fine] + turned[r[fine]], gap[fine]
            if first:
                self.plan[:] = left, right, gap
        n = len(j1)
        v = v.reshape(-1, 15, *([v.shape[-1] if v.ndim > 1 else 1] if self.many else []))
        if len(self.seen) > 1:
            v = v[ids]
        if self.lengths:
            j1, gap = _times2(j1, -self.lengths), _times2(gap, -self.lengths)
        j = j1 if type(j2) is float else j1 * j2
        if self.many:
            v = v.transpose(0, 2, 1)
            j, gap = j[:, None, :], gap[:, None]
        ends = v @ _ENDS.T
        ends = ends.transpose(0, 2, 1).reshape(2 * n, -1) if self.many else ends.reshape(-1)
        off = np.abs(ends[left] - ends[right]) * gap
        if not self.many and len(self.seen) == 1:
            # Mostly this is enough: 2 E1 is at most twice the sum of its two parts.
            total = off.sum().item() + 2 * np.abs(self.nulls).sum().item()
            if total <= room:                    # no cell has to be named
                return None, total
        each = self.unlucky(v * j)
        if self.scaled:
            off, each = (np.concatenate([_times2(z[:, i:i + 1], self.lengths - k) for i, k in enumerate(self.common)], 1)
                         for z in (off, each))
        off = np.where(off < _INF, off, 0.0)
        total = off.sum(0) + each.sum(0)
        for side in (left // 2, right // 2):     # no cell twice in one of them
            each[side] = np.maximum(each[side], off)
        if not self.many:
            total = total.item()
            if total <= room:
                return None, total
        return each, total

    def unlucky(self, g):
        """How far a cell's |K15 - G7| may fall short, from the products f dx.

        Own rule.  For an f with a kink inside the cell K15 - G7 has zeros where
        K15 is wrong.  The null rules of lower degree have theirs elsewhere.
        They are taken in pairs, E1 (degrees 13, 12), E2, E3, as even and odd
        ones see different parts of f.  If f is smooth at the scale of the cell, they
        fall quickly, E1 << E2 << E3, and K15 - G7 is ample; if not, they are alike.  With
        r = max(E1/E2, E2/E3), at most 1, 2 r E1 is an estimate that is
        small in the first case and has no such zeros in the second.  The 2 is
        chosen by trial: for a kink at any place in a cell the error was below
        1.7 E1 in 99% of the places.
        """
        e = np.abs(g @ _NULL.T)
        pair = np.hypot(e[..., ::2], e[..., 1::2])
        r = (pair[..., :2] / pair[..., 1:]).max(-1)
        r = np.where(r < 1, r, 1.0)              # 0/0 too
        more = np.maximum(2 * r * pair[..., 0] - e[..., 0], 0.0)
        return np.where(more < _INF, more, 0.0)

    def only_direct(self):
        """The answer when no piece needs a mesh."""
        self.scaled, self.many = False, self.arrayvalued
        q = sum(_times2(t, e) for t, _, e in self.extra)
        bound = sum(_times2(d, e) for _, d, e in self.extra)
        if not self.many:
            q, bound = q.item(), bound.item()
        good = bool(np.all(bound <= self.tolerance(self.magnitude(q))))
        return self.answer(q, bound, 'converged' if good else 'minstep')

    def total(self, q, bound):
        """Sums over cells and those of direct, in the same units."""
        doubts = 0.0
        for t, d, e in self.extra:
            if self.scaled:
                n = len(self.powers) // 2
                parts = [t.real[i] for i in range(n)] + [t.imag[i] if t.dtype.kind == 'c' else 0.0 for i in range(n)]
                q = q + np.array([_times2(v, e - k - self.lengths) for v, k in zip(parts, self.powers)])
                d = np.array([_times2(v, e - k) for v, k in zip(d, self.common)])
            else:
                t, d = _times2(t, e), _times2(d, e)
                if not self.many:
                    t, d = t.item(), d.item()
                q = q + t
            doubts = doubts + d
        return q, bound + doubts, doubts

    def sums(self, cells, values, j1, j2):
        """K15 and |K15 - G7| of each cell, a row per cell."""
        n = len(j1)
        if self.scaled:
            return self.scaled_sums(cells, values, j1, j2)
        j = j1 if type(j2) is float else j1 * j2
        if self.many:
            pairs = _EK @ (values.reshape(n, 15, -1) * j[:, :, None])
        elif self.marks is not None:
            pairs = (values.reshape(n, 15) * j) @ _KEN
            self.nulls = pairs[:, 2:]            # for seams
        else:
            pairs = (values.reshape(n, 15) * j) @ _KE
        err = np.abs(pairs[:, 1])
        if self.moved is not None:
            err = self.rough(values.reshape(n, 15, -1), j, err if self.many else err[:, None])
            if not self.many:
                err, self.spread, self.noise, self.trust = (
                    z[:, 0] for z in (err, self.spread, self.noise, self.trust))
        return pairs[:, 0], err

    # ---- the second way: factors 2^-k for f and for the lengths
    def scale(self, values, sums):
        """Choose the factors from the values, and bring earlier sums to them.

        For each element the real and the imaginary part have a column of their
        own, with a factor of its own; common is the larger exponent of the two,
        in whose unit errors and tolerances are compared.
        """
        m = np.abs(values.reshape(len(values), -1))
        if values.dtype.kind == 'c':
            v = values.reshape(len(values), -1)
            m = np.concatenate([np.abs(v.real), np.abs(v.imag)], 1)
        else:
            m = np.concatenate([m, 0.0 * m], 1)
        m = np.where(m < _INF, m, 0.0).max(0).tolist()
        n = len(m) // 2
        new = [_exponent(v) if v else None for v in m]
        known = self.powers is not None
        old = self.powers if known else [0] * (2 * n)
        if sums is not None:
            val, err = sums
            val, err = val.reshape(len(val), -1), err.reshape(len(err), -1)
            if not known:
                val = np.concatenate([val.real, val.imag if val.dtype.kind == 'c'
                                      else 0.0 * val], 1)
            big = np.abs(val).max(0).tolist()
            new = [e if not v else max(_exponent(v) + o, -5000 if e is None else e)
                   for e, v, o in zip(new, big, old)]
        for t, _, e in self.extra:
            for i, v in enumerate([*t.real.tolist(), *(t.imag if t.dtype.kind == 'c' else 0.0 * t).tolist()]):
                if v:
                    k = _exponent(v) + e - self.lengths
                    new[i] = k if new[i] is None else max(k, new[i])
        for i in range(n):
            k = [new[i], new[n + i]]
            if self.contour:                     # the parts will be mixed
                k = [max([e for e in k if e is not None], default=None)] * 2
            new[i], new[n + i] = k
        was = old if known else [None] * (2 * n)
        # Nothing but zeros so far: as far down as there are numbers.
        new = [(-1074 if o is None else o) if e is None else e if o is None else max(e, o)
               for e, o in zip(new, was)]
        self.powers, self.scaled, self.many = new, True, True
        top = [max(p, q) for p, q in zip(new, new[n:])]
        self.common = [t + self.lengths for t in top]
        self.ratio = np.array([[_times2(1.0, p - t) for p, t in zip(new, top)],
                               [_times2(1.0, q - t) for q, t in zip(new[n:], top)]])
        if sums is None:
            return None
        val = np.concatenate([_times2(val[:, i:i + 1], old[i] - new[i]) for i in range(2 * n)], 1)
        before = [max(p, q) for p, q in zip(old, old[n:])]
        err = np.concatenate([_times2(err[:, i:i + 1], before[i] - top[i]) for i in range(n)], 1)
        return val, err

    def scaled_sums(self, cells, values, j1, j2):
        v = values.reshape(len(cells) * 15, -1)
        n = len(self.powers) // 2
        if self.contour:
            v = np.concatenate([_times2(v[:, i:i + 1], -self.powers[i]) for i in range(n)], 1)
        else:
            im = v.imag if v.dtype.kind == 'c' else 0.0 * v
            v = np.concatenate([_times2(v.real[:, i:i + 1], -self.powers[i]) for i in range(n)]
                               + [_times2(im[:, i:i + 1], -self.powers[n + i]) for i in range(n)], 1)
        j1 = _times2(j1, (2 if self.mult != 1.0 else 0) - self.lengths)
        g = v.reshape(len(cells), 15, -1) * j1[:, :, None]
        if type(j2) is not float:
            g = g * j2[:, :, None]
        pairs = _EK @ g
        if self.contour:
            pairs = np.concatenate([pairs.real, pairs.imag], 2)
        e = pairs[:, 1]
        err = np.hypot(e[:, :n] * self.ratio[0], e[:, n:] * self.ratio[1])
        if self.moved is not None:
            j = j1 if type(j2) is float else j1 * j2
            v = v.reshape(len(cells), 15, -1)
            err = self.rough(v if self.contour else np.concatenate(
                [v[:, :, :n] * self.ratio[0], v[:, :, n:] * self.ratio[1]], 2), j, 0.0) + (
                    err if self.contour else np.concatenate([err, 0.0 * err], 1))
            if not self.contour:
                err, self.spread, self.noise = (z[:, :n] + z[:, n:] for z in (err, self.spread, self.noise))
                self.trust = np.maximum(self.trust[:, :n], self.trust[:, n:])
        return pairs[:, 0], err

    def magnitude(self, q):
        if not self.scaled:
            return np.abs(q) if self.many else self.size(q)
        n = len(self.powers) // 2
        return np.hypot(q[:n] * self.ratio[0], q[n:] * self.ratio[1])

    powers = None
    contour = False

    def start(self, cells, tiny=()):
        self.user = np.geterr()
        with np.errstate(all='ignore'):
            if tiny and not self.direct(tiny):
                self.scaled, self.many = False, self.arrayvalued
                q = sum(_times2(t, e) for t, _, e in self.extra)
                bound = np.full(q.shape, _INF)
                return self.answer(q if self.many else q.item(), bound if self.many else _INF, 'nonfinite')
            if cells is None:
                return self.only_direct()
            self.width = float(np.abs(cells[:, 1]).min())
            return self.rounds(cells, *self.evaluate(cells))

    def rounds(self, cells, values, j1, j2, sums=None):
        """Halve cells until the error bound passes, from an evaluated mesh."""
        done_q = done_e = 0.0
        parked, worst = [], None                 # cells within their share
        previous = None
        ids = None if self.marks is None else np.arange(len(cells))      # rows in seen
        shut_ids, passed = [], None              # passed: by |K15 - G7| alone
        width = float(np.abs(cells[:, 1]).min())
        while True:
            if sums is None:
                if self.scaled and self.powers is None:
                    self.scale(values, None)
                val, err = self.sums(cells, values, j1, j2)
            else:
                val, err = sums
            q, bound = done_q + val.sum(0), done_e + err.sum(0)
            if not self.many:
                q, bound = q.item(), bound.item()
            doubts = 0.0
            if self.extra:
                q, bound, doubts = self.total(q, bound)
            if self.scaled:
                good = bool(np.isfinite(q).all() and np.isfinite(bound).all())
            else:
                good = sums is not None or self.sound(q, bound, values)
            if not good and not bool(np.isfinite(values).all()):
                # [S] section 6: stop; the approximation before stands, if any.
                if previous is None:
                    if self.many:
                        bound = np.full(np.shape(bound), _INF)
                    else:
                        bound = _INF
                    return self.answer(q, bound, 'nonfinite')
                return self.answer(*previous, 'nonfinite')
            if not good:
                # f is finite, so the arithmetic is not enough: put all cells
                # together again and take the sums with (new) factors.
                new = len(cells)
                again = self.scaled
                held = None
                if previous is None:
                    self.scale(values, None)
                else:
                    # What is closed for good goes along as the first row.
                    old = [np.concatenate(p) for p in zip(*parked)] if parked else [
                        cells[:0], val[:0], err[:0]]
                    cells = np.concatenate([old[0], cells])
                    if ids is not None and parked:
                        ids = np.concatenate([old[3], ids])
                    held = self.scale(values, [
                        np.concatenate([self.closed_q + 0.0 * val[:1], old[1]]),
                        np.concatenate([self.closed_e + 0.0 * err[:1], old[2]])])
                    self.closed_q, self.closed_e = held[0][0], held[1][0]
                    held = held[0][1:], held[1][1:]
                val, err = self.sums(cells[-new:], values, j1, j2)
                if held is not None:
                    val, err = np.concatenate([held[0], val]), np.concatenate([held[1], err])
                parked, worst, done_q, done_e = [], None, self.closed_q, self.closed_e
                q, bound = done_q + val.sum(0), done_e + err.sum(0)
                if self.extra:
                    q, bound, doubts = self.total(q, bound)
                if again and not (np.isfinite(q).all() and np.isfinite(bound).all()):
                    return self.answer(q, np.full(bound.shape, _INF), 'nonfinite')
            previous = q, bound
            tol = self.tolerance(self.magnitude(q))
            seam = None
            if bool((bound <= tol).all()) if self.many else bound <= tol:
                if ids is None:
                    return self.answer(q, bound, 'converged')
                seam, hidden = self.seams(np.concatenate([*(p[3] for p in parked), ids, *shut_ids]) if parked or shut_ids else ids,
                                           0.0 if self.many else tol - bound)
                passed = q, bound
                bound = bound + hidden
                if bool((bound <= tol).all()) if self.many else bound <= tol:
                    return self.answer(q, bound, 'converged')
                previous = q, bound
            if self.extra:
                # What is left of the tolerance for the cells, but half at least.
                tol = np.maximum(tol - doubts, tol / 2) if self.many else max(tol - doubts, tol / 2)
            # An earlier cell may exceed its share again when |q| has shrunk.
            if worst is not None and (seam is not None or bool(np.any(worst > tol))):
                old = [np.concatenate(p) for p in zip(*parked)]
                cells = np.concatenate([old[0], cells])
                val, err = np.concatenate([old[1], val]), np.concatenate([old[2], err])
                if ids is not None:
                    ids = np.concatenate([old[3], ids])
                parked, worst = [], None
                done_q, done_e = self.closed_q, self.closed_e
            share = cells[:, 2].real
            if self.many:
                split = (err > share[:, None] * tol).any(1)
            else:
                split = err > share * tol
            if seam is not None:
                # The cells beside a doubtful seam, one pair at least.
                seam = seam[:len(cells)]
                if self.many:
                    split = split | (seam > share[:, None] * tol).any(1)
                    seam = np.where(bound > tol, seam, 0.0).max(1)
                else:
                    split = split | (seam > share * tol)
                if not bool(split.any()):
                    split = (seam == seam.max()) & (seam > 0)
            at = split.nonzero()[0]
            # Own rule: a cell at the limit of precision is not halved but
            # stays in the sum with its error.
            if len(at) and self.may_be_close(width):
                part = cells[at]
                close = self.close(_maps(part, self.kind, self.mult)[0])
                if bool(close.any()):
                    shut = at[close.nonzero()[0]]
                    if self.spread is not None and len(self.spread) == len(cells):
                        # Own rule: f is not resolved in a cell that is closed though
                        # it should be halved; anything between its values is
                        # possible.  (But not where |K15 - G7| is of the size that
                        # rounded nodes explain.)
                        more = np.minimum(self.spread[shut], self.trust[shut] * (err[shut] - 2 * self.noise[shut]))
                        more = np.maximum(more - err[shut], 0.0)
                        err[shut] = err[shut] + more
                        more = more.sum(0)
                        previous = q, bound = q, bound + (more if self.many else more.item())
                    keep = np.ones(len(cells), bool)
                    keep[shut] = False
                    keep = keep.nonzero()[0]
                    self.closed_q = self.closed_q + val[shut].sum(0)
                    self.closed_e = self.closed_e + err[shut].sum(0)
                    done_q = done_q + val[shut].sum(0)
                    done_e = done_e + err[shut].sum(0)
                    cells, val, err, split = cells[keep], val[keep], err[keep], split[keep]
                    if ids is not None:
                        shut_ids.append(ids[shut])
                        ids = ids[keep]
                    share = cells[:, 2].real
                    at = split.nonzero()[0]
            n = len(at)
            if n == 0:
                if seam is not None and bool(np.all(bound - hidden <= tol)):
                    # Nor can the doubt of seams be settled between rounded nodes;
                    # what these leave open is in err already (rough).
                    return self.answer(q, bound - hidden, 'converged')
                return self.answer(q, bound, 'minstep')
            if 2 * n > self.limit:               # [S] section 3, [Q]
                if passed is not None:
                    # Own rule: a jump or kink takes a few cells a round.  So this is
                    # an f with waves or noise, and the doubt of seams cannot be
                    # settled; then [Q]'s test decides, as without that doubt.
                    return self.answer(*passed, 'converged')
                return self.answer(q, self.at_limit(cells[at], val[at], bound), 'intervals', 2 * n)
            if n < len(cells):
                rest = (~split).nonzero()[0]
                v, e = val[rest], err[rest]
                done_q, done_e = done_q + v.sum(0), done_e + e.sum(0)
                old = cells[rest]
                ratio = (e / (old[:, 2:3].real if self.many else old[:, 2].real)).max(0)
                worst = ratio if worst is None else np.maximum(worst, ratio)
                parked.append((old, v, e) if ids is None else (old, v, e, ids[rest]))
                cells = cells[at]
            cells = (cells @ _HALVE).reshape(2 * n, 6)
            width /= 2
            self.width = width
            values, j1, j2 = self.evaluate(cells)
            if ids is not None:
                ids = np.arange(2 * n) + sum(len(s[0]) for s in self.seen[:-1])
            sums = None

    closed_q = closed_e = 0.0

    def may_be_close(self, width):
        """False if no nodes can be within 100 eps, from the width alone.

        In a cell of half width w two neighbouring nodes are at least 1e-4 w^2
        |d| apart (_CUBIC), or 1e-4 w^2 and 1e-3 w of the distance from the
        centre (_SQUARE, _POLE).  On the whole line dx/dt >= 1,
        so that they are at least 0.042 w apart, the least distance of two nodes.
        """
        eps = 4 * _CLOSE * (_EPS1 if self.single else _EPS)
        if self.kind == _CUBIC:
            return not 1e-4 * width * width * self.shortest > eps * self.ends
        least = 0.04 * width if self.kind == _POLE else 1e-4 * width * width
        return not (least > eps * self.ends and 1e-3 * width > eps)

    def close(self, x):
        if self.single:
            x = x.astype(np.complex64 if x.dtype.kind == 'c' else np.float32)
        size = np.abs(x)
        return (np.abs(np.diff(x, axis=1)) <= _CLOSE * (_EPS1 if self.single else _EPS)
                * np.maximum(size[:, 1:], size[:, :-1])).any(1)

    def at_limit(self, cells, val, bound):
        """The error bound when the interval limit stops the work.

        Own rule: if a cell reaching to infinity still has to be halved, f is
        not resolved there.  It has whole waves between two nodes, so that the
        cell's value has no correct digit, and |K15 - G7| can be small by
        chance.  The size of that value is then added to the bound.
        """
        if self.kind == _CUBIC:
            return bound
        last = ((cells[:, 5] == 1.0) & (cells[:, 0] == cells[:, 1])).nonzero()[0]
        size = np.abs(val[last])
        if self.scaled:
            n = len(self.powers) // 2
            size = np.hypot(size[:, :n] * self.ratio[0], size[:, n:] * self.ratio[1])
        size = size.sum(0)
        return bound + (size if self.many else size.item())

    def answer(self, q, bound, status, needed=0):
        if self.scaled:
            n = len(self.powers) // 2
            parts = [_float2(v, p + self.lengths) for v, p in zip(q.tolist(), self.powers)]
            bound = np.array([_float2(v, k) for v, k in zip(np.asarray(bound).tolist(), self.common)])
            q = np.array([complex(*p) for p in zip(parts, parts[n:])] if self.cplx else parts[:n])
        if self.blind:
            bound = 0.0 * bound + _INF
            status = 'minstep' if status == 'converged' else status
        if self.sign < 0:
            q = -q
        if self.arrayvalued:
            q, bound = q.reshape(self.shape), bound.reshape(self.shape)
        elif self.scaled:
            q, bound = q[0], bound[0]
        if self.single or self.many:
            q = np.asarray(q)
            if self.single:
                q = q.astype(np.complex64 if q.dtype.kind == 'c' else np.float32)
                bound = np.asarray(bound).astype(np.float32)[()]
            if status != 'nonfinite' and not np.isfinite(q).all():
                status = 'nonfinite'             # the result itself is too large
            q = q[()]
        else:
            q, bound = (np.complex128 if type(q) is complex else np.float64)(q), np.float64(bound)
        return GKResult(q, bound, status, self.calls, needed)


def _float2(v, k):
    """v 2^k, rounded once; Inf where it is too large."""
    try:
        return math.ldexp(v, k)
    except OverflowError:
        return _INF if v > 0 else -_INF


# Own rule: first cuts of quad at the golden ratio, the number worst
# approximated by fractions (Hurwitz), so that no short period of f falls in
# step with the samples.  [GG] uses five random points against the same danger.
_CUT = (3 - 5 ** 0.5) / 2


# (left, middle, right, two new points) -> a piece's halves; and h times these
# combinations of f: S(h/2) + (S(h/2) - S(h))/15, S(h/2) - S(h).
_INTO = np.array([0, 3, 1, 1, 4, 2])
_MIDDLES = np.array([[0.5, 0.0], [0.5, 0.5], [0.0, 0.5]])
_FINE = np.array([1.0, 2.0, 1.0, 4.0, 4.0]) / 12
_RULE = np.array([_FINE * 16 / 15 - np.array([1.0, 4.0, 1.0, 0.0, 0.0]) / 90,
                  _FINE - np.array([1.0, 4.0, 1.0, 0.0, 0.0]) / 6]).T

# Own rule: the second comparison, before a piece is accepted.  f at two points
# that are not dyadic is compared with the polynomial of degree 4 through the
# piece's five points.  In quarters of the piece they lie at 2 cos(2 pi/7) - 1 =
# 0.247 (in the last) and (2 cos(2 pi/7))^2 - 1 = 0.555 (in the first).  A wave
# with n whole periods in each quarter looks constant to equal steps; it shows
# here unless n times both numbers is close to whole numbers.  The two and 1 are
# independent over the rationals (cos(2 pi/7) has degree 3), and computed, the
# larger distance is above 0.43 n^(-1/2) for all n to 100000.
_C7 = 2 * math.cos(2 * math.pi / 7)
_ASIDE = ((_C7 ** 2 - 1) / 4, (_C7 + 2) / 4)


_ASIDES = len(_ASIDE)


def _guess(u, nodes=(0.0, 0.5, 1.0, 0.25, 0.75)):
    """Lagrange's weights: the polynomial through the five values, at u."""
    return [math.prod((u - q) / (p - q) for q in nodes if q != p) for p in nodes]


_AT = np.array([[1 - u, 0.0, u] for u in _ASIDE]).T
_EXPECT = np.array([_guess(u) for u in _ASIDE]).T


def simpson(f, a, b, tol=None, trace=None, maxevals=100000):
    """Integral of f from a to b by adaptive Simpson quadrature, for quad.

    A subinterval's Simpson values with step h and h/2 are compared ([GG]
    section 3); it is accepted when they differ by at most tol ([D]: "absolute
    error tolerance", for each subinterval, 1e-6 if None or empty), or by no more
    than rounding ([GG] (2.6): eps times the integral of |f|), and then adds
    the extrapolated (16 S(h/2) - S(h))/15.  Own rule: first f at two more points,
    not dyadic, must agree with the polynomial through the five, |difference| times
    length <= tol, as two sums can be equal by coincidence.  It is also closed when no number of
    the class is left between its points ([GG] (2.7)): status 'minstep'.
    Where no more than maxevals evaluations are left the estimates so far are
    summed: 'evaluations'.  All open subintervals are evaluated in one call.
    trace, if given, is called with (fcnt, left end, length, Q) for each one.
    """
    tol = 1e-6 if tol is None or np.size(tol) == 0 else _tolerance(tol, 'tol')
    single = _is_single(a) or _is_single(b)
    a, b = _limit(a, 'The lower limit'), _limit(b, 'The upper limit')
    if abs(a.real) == _INF or abs(b.real) == _INF or abs(a.imag) == _INF or abs(b.imag) == _INF:
        raise ValueError('The limits of quad must be finite.')       # [D]
    if isinstance(a, complex) or isinstance(b, complex):
        # The straight line z = a + s (b - a), s from 0 to 1, as [I] defines
        # the integral between complex limits.
        d, cls = b - a, np.complex64 if single else complex
        return simpson(lambda s: np.asarray(f((a + s * d).astype(cls))) * d,
                       np.float32(0) if single else 0.0, 1.0, tol,
                       None if trace is None else
                       lambda n, s, h, q: trace(n, a + s * d, h * d, q), maxevals)
    inside = None
    if a != b and (
            abs(b / 4 - a / 4) < 1e-4 * max(abs(a), abs(b)) or max(abs(a), abs(b)) < _THIN):
        inside = _between(min(a, b), max(a, b), single)
    if inside is not None:
        # Few numbers between the limits: the same rule as in gauss_kronrod.
        job = _Integral(f, tol, 0.0, 1, False, single)
        job.sign = 1.0 if a < b else -1.0
        r = job.start(None, [(min(a, b), max(a, b), 0.0, inside)])
        level = 128 * (_EPS1 if job.single else _EPS) * abs(r.q)      # rounding
        if trace is not None:
            trace(job.asked, a, b - a, r.q)
        return SimpsonResult(r.q, job.asked, 'converged' if r.status == 'minstep'
                             and r.errbnd <= level else r.status)
    # Lengths: h = (right - left) in units of 2^lengths, so that nothing
    # overflows or vanishes; 1 in all usual cases.
    mult = 4.0 if max(abs(a), abs(b)) > _BIG else 1.0
    span = b / mult - a / mult
    quarter = 2 if mult != 1.0 else 0
    lengths = _exponent(span) + quarter if not 1e-100 < abs(span) < 1e100 else 0
    eps = _EPS1 if single else _EPS
    e = [a, a + _CUT * span * mult, b - _CUT * span * mult, b]
    if single:
        e = np.array(e, np.float32).tolist()
    # Seven points: the four edges and the three midpoints.
    x = np.array([e[0], e[0] / 2 + e[1] / 2, e[1], e[1] / 2 + e[2] / 2, e[2],
                  e[2] / 2 + e[3] / 2, e[3]])
    if single:
        x = x.astype(np.float32)
    y, one = _values(f(x), 7)
    single = single or one
    y = y.reshape(-1)
    fcnt = 7
    for i, inward in ((0, a + eps * span * mult), (6, b - eps * span * mult)):
        # The device described in [S] section 6 for an infinite end value.
        if not np.isfinite(y[i]) and a != b:
            v = _values(f(np.array([inward]).astype(x.dtype)), 1)[0].reshape(-1)
            if v.dtype.kind == 'c':
                y = y.astype(complex)
            y[i] = v[0]
            fcnt += 1
    cplx = y.dtype.kind == 'c'
    # Real and imaginary part apart, each divided by a power of two of its own
    # when its values are far from 1 (own rule), so that the plain sums do.
    parts = [y.real, y.imag] if cplx else [y]
    powers = []
    for v in parts:
        m = float(np.abs(np.where(np.isfinite(v), v, 0.0)).max())
        powers.append(_exponent(m) if m and not 1e-100 < m < 1e100 else 0)
    rows = np.array([[0, 1, 2], [2, 3, 4], [4, 5, 6]])
    x = x[rows]
    vals = [(_times2(v, -k) if k else v)[rows] for v, k in zip(parts, powers)]
    totals, status = [0.0] * len(vals), 'converged'
    weight, watch = [0.0] * len(vals), False
    if a == b:
        x = x[:0]                                # an empty interval: 0
    user = np.geterr()
    with np.errstate(all='ignore'):
        while len(x):
            n = len(x)
            h = ((x[:, 2] - x[:, 0]) if mult == 1.0 else
                 x[:, 2].astype(float) / mult - x[:, 0].astype(float) / mult)
            if single:
                h = h.astype(float)
            if lengths:
                h = _times2(h, quarter - lengths)
            if fcnt + (2 + _ASIDES) * n > maxevals:
                totals = [t + ((v[:, 0] + 4.0 * v[:, 1] + v[:, 2]) * h).sum().item() / 6
                          for t, v in zip(totals, vals)]
                status = 'evaluations'
                break
            q = x @ _MIDDLES
            if x.dtype == np.float32:
                q = q.astype(np.float32)
            points = q.reshape(-1)
            with np.errstate(**user):
                y = f(points)
            y, one = _values(y, 2 * n)
            single = single or one
            fcnt += 2 * n
            y = y.reshape(n, 2)
            if y.dtype.kind == 'c' and len(vals) == 1:
                cplx = True                      # complex from here on
                vals.append(0.0 * vals[0])
                powers.append(0)
                totals.append(0.0)
                weight.append(0.0)
            new = [y.real, y.imag] if len(vals) == 2 and y.dtype.kind == 'c' else (
                [y, 0.0 * y] if len(vals) == 2 else [y])
            pairs, joined = [], []
            for i, v in enumerate(new):
                if powers[i]:
                    v = _times2(v, -powers[i])
                z = np.concatenate([vals[i], v], 1)
                p = z @ _RULE
                if not math.isfinite(p.sum().item()) and bool(np.isfinite(new[i]).all()):
                    # Values far larger than those before: a new factor.
                    k = _exponent(float(np.abs(new[i]).max())) - powers[i] + 4
                    z = np.concatenate([_times2(vals[i], -k), _times2(new[i], -powers[i] - k)], 1)
                    totals[i], weight[i] = _times2(totals[i], -k), _times2(weight[i], -k)
                    powers[i] += k
                    p = z @ _RULE
                joined.append(z)
                pairs.append(p)
            best = [p[:, 0] * h for p in pairs]
            top = max(powers)
            if len(pairs) == 1:
                size = np.abs(pairs[0][:, 1] * h)
            else:
                size = np.hypot(*[_times2(p[:, 1] * h, k - top) if k != top else p[:, 1] * h
                                  for p, k in zip(pairs, powers)])
            limit = tol if not (top or lengths) else _times2(tol, -top - lengths)
            if fcnt > 60:
                same = ((q == x[:, :2]) | (q == x[:, 1:])).any(1)
                if bool(same.any()):
                    # Own rule: a piece whose points fall together is in doubt by
                    # as much as f changes in it.
                    off = [np.abs(z - z[:, :1]).max(1) * np.abs(h) for z in joined]
                    off = [_times2(v, k - top) if k != top else v for v, k in zip(off, powers)]
                    off = off[0] if len(off) == 1 else np.hypot(*off)
                    size = np.where(same, np.maximum(size, off), size)
            good = size <= limit
            sums = [v.sum().item() for v in best]
            if trace is not None:
                shown = [[_float2(v, k + lengths) for v in p.tolist()] for p, k in zip(best, powers)]
                for i in range(n):
                    trace(fcnt, x[i, 0], (float(x[i, 2]) / mult - float(x[i, 0]) / mult) * mult,
                          complex(shown[0][i], shown[1][i]) if cplx else shown[0][i])
            if not all(math.isfinite(s) for s in sums):
                totals, status = [t + s for t, s in zip(totals, sums)], 'nonfinite'
                break
            # [GG] (2.6): is + (i1 - i2) == is.  A difference below eps times
            # the integral of |f| is rounding; no halving makes it smaller.
            # Looked at only where tol is so small that it can matter.
            eps = _EPS1 if single else _EPS
            scale = max(abs(s) + abs(t) for s, t in zip(sums, totals))
            watch = watch or limit < 5000 * eps * scale or fcnt > 500
            if watch:
                part = [(np.abs(z) @ _FINE) * np.abs(h) for z in joined]
                noise = [w + p.sum().item() for w, p in zip(weight, part)]
                noise = math.hypot(*[_times2(v, k - top) for v, k in zip(noise, powers)], 0.0)
                good = size <= max(limit, eps * noise)
            test = good.nonzero()[0]
            m = len(test)
            if m:
                # The second comparison; what fails it is halved.
                some = x if m == n else x[test]
                points = some @ _AT
                if x.dtype == np.float32:
                    points = points.astype(np.float32)
                with np.errstate(**user):
                    y = f(points.reshape(-1))
                y, one = _values(y, _ASIDES * m)
                single = single or one
                fcnt += _ASIDES * m
                y = y.reshape(m, _ASIDES)
                new = [y.real, y.imag] if y.dtype.kind == 'c' else [y, 0.0 * y][:len(joined)]
                off = []
                for i, v in enumerate(new):
                    k = powers[i] if i < len(powers) else 0
                    if k:
                        v = _times2(v, -k)
                    if i < len(joined):
                        v = v - (joined[i] if m == n else joined[i][test]) @ _EXPECT
                    off.append(_times2(v, k - top) if k != top else v)
                off = np.abs(off[0]) if len(off) == 1 else np.hypot(*off)
                off = off.max(1) * np.abs(h if m == n else h[test])
                fine = off <= (max(limit, 4 * eps * noise) if watch else limit)
                if bool(fine.all()):
                    if m == n:
                        totals = [t + s for t, s in zip(totals, sums)]
                        break
                else:
                    good[test[~fine]] = False
            stuck = ((q == x[:, :2]) | (q == x[:, 1:])).any(1) & ~good
            if bool(stuck.any()):
                status = 'minstep'
                good = good | stuck
            at, rest = good.nonzero()[0], (~good).nonzero()[0]
            if len(at):
                totals = [t + v[at].sum().item() for t, v in zip(totals, best)]
                if watch:
                    weight = [w + p[at].sum().item() for w, p in zip(weight, part)]
                x, q = x[rest], q[rest]
                joined = [z[rest] for z in joined]
            x = np.concatenate([x, q], 1)[:, _INTO].reshape(-1, 3)
            vals = [z[:, _INTO].reshape(-1, 3) for z in joined]
    done = [_float2(t, k + lengths) if t - t == 0 else t for t, k in zip(totals, powers)]
    q = complex(*done) if cplx else done[0]
    if q - q != 0:
        status = 'nonfinite'
    q = (np.complex128 if cplx else np.float64)(q)
    if single:
        with np.errstate(over='ignore'):
            q = q.astype(np.complex64 if cplx else np.float32)
    return SimpsonResult(q, fcnt, status)
