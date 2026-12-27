"""Plane polygons: the arrangement of closed rings, and the regions of it that a rule picks (geometry_polyshape.py).

The method (derived here): every edge of every ring is cut where it meets another edge or a vertex, until the edges meet
only at common ends.  An intersection is computed in exact rational arithmetic and rounded to doubles; a point within a
tolerance of a vertex is that vertex, and a vertex within it of an edge lies on the edge.  Each pass so works on doubles
alone, whatever the rounding of the one before did, and since every pass that isn't the last cuts an edge at a point
farther than the tolerance from its ends, there is a last one.  After it the edges' order around each vertex gives the
faces.  A number that each edge adds from its right side to its left (a winding number, or a set of shapes as bits) is
carried from face to face, starting for each connected part from a ray to infinity, and the edges with a wanted face on
one side only are the result's boundaries.

The tolerance is 2^-46 of the largest coordinate, 64 units in its last place: the rounding of a few operations before
these, such as a translation or cos(2*pi).  It is Sagebrush's choice."""
import math
from bisect import bisect_right
from fractions import Fraction

import numpy as np

TOL = 2.0 ** -46
_ERR = 4e-16  # (more than the 3.34e-16 that three roundings of a difference of two products can add up to, relative to their sum)


def orient(a, b, c):
    """the sign of the area of the triangle a, b, c (1: counterclockwise), exactly"""
    l = (a[0] - c[0]) * (b[1] - c[1])
    r = (a[1] - c[1]) * (b[0] - c[0])
    d = l - r
    if abs(d) > _ERR * (abs(l) + abs(r)) and abs(d) > 1e-290 and abs(d) < math.inf:
        return 1 if d > 0 else -1
    ax, ay, bx, by, cx, cy = map(Fraction, (a[0], a[1], b[0], b[1], c[0], c[1]))
    d = (ax - cx) * (by - cy) - (ay - cy) * (bx - cx)
    return (d > 0) - (d < 0)


def _integers(vals):
    """whole numbers and a power of two D, each value being its number over D, exactly"""
    q = [v.as_integer_ratio() for v in vals]
    D = max([d for _, d in q] or [1])
    return [n * (D // d) for n, d in q], D


def moments(ring):
    """twice the signed area (positive: counterclockwise) and six times the first moments, exact fractions"""
    X, D = _integers([v for p in ring for v in p])
    a = mx = my = 0
    x0, y0 = X[-2], X[-1]
    for i in range(0, len(X), 2):
        x1, y1 = X[i], X[i + 1]
        c = x0 * y1 - x1 * y0
        a += c
        mx += (x0 + x1) * c
        my += (y0 + y1) * c
        x0, y0 = x1, y1
    return Fraction(a, D * D), Fraction(mx, D * D * D), Fraction(my, D * D * D)


def signed_area2(ring):
    X, D = _integers([v for p in ring for v in p])
    a = 0
    x0, y0 = X[-2], X[-1]
    for i in range(0, len(X), 2):
        x1, y1 = X[i], X[i + 1]
        a += x0 * y1 - x1 * y0
        x0, y0 = x1, y1
    return Fraction(a, D * D)


def length(ring):
    return math.fsum(math.hypot(ring[i][0] - ring[i - 1][0], ring[i][1] - ring[i - 1][1]) for i in range(len(ring)))


class _Points:
    """points, each at least tol from the others: add gives a point's number, an earlier one's if it is within tol of it"""

    def __init__(self, tol):
        self.x, self.y, self.exact, self.cells = [], [], {}, {}
        self.tol = tol
        self.size = tol * 1024 or 1.0

    def add(self, x, y):
        k = self.exact.get((x, y))
        if k is not None:
            return k
        s, t = self.size, self.tol
        i0, i1, j0, j1 = math.floor((x - t) / s), math.floor((x + t) / s), math.floor((y - t) / s), math.floor((y + t) / s)
        best = None
        for i in range(i0, i1 + 1):
            for j in range(j0, j1 + 1):
                for k in self.cells.get((i, j), ()):
                    if math.hypot(self.x[k] - x, self.y[k] - y) <= t and (best is None or k < best):
                        best = k
        if best is None:
            best = len(self.x)
            self.x.append(x)
            self.y.append(y)
            self.cells.setdefault((math.floor(x / s), math.floor(y / s)), []).append(best)
        self.exact[(x, y)] = best
        return best


def _runs(cnt):
    """the pairs (i, k), k from 0 to cnt[i] - 1, in blocks"""
    ends = np.cumsum(cnt)
    n, at = len(cnt), 0
    while at < n:
        done = int(ends[at - 1]) if at else 0
        to = max(at + 1, int(np.searchsorted(ends, done + 1000000, side="right")))
        c = cnt[at:to]
        total = int(c.sum())
        if total:
            yield np.repeat(np.arange(at, to), c), np.arange(total) - np.repeat(np.cumsum(c) - c, c)
        at = to


def _near_pairs(x0, x1, y0, y1):
    """the pairs (i, j) of boxes that meet, in blocks: along the axis where fewer overlap"""
    plans = []
    for lo, hi, l2, h2 in ((x0, x1, y0, y1), (y0, y1, x0, x1)):
        o = np.argsort(lo)
        cnt = np.searchsorted(lo[o], hi[o], side="right") - np.arange(len(lo)) - 1
        plans.append((int(cnt.sum()), o, cnt, l2[o], h2[o]))
    _, o, cnt, lo, hi = min(plans, key=lambda p: p[0])
    for i, k in _runs(cnt):
        j = i + 1 + k
        keep = (lo[i] <= hi[j]) & (lo[j] <= hi[i])
        if keep.any():
            yield o[i[keep]], o[j[keep]]


def _crossing(a, b, c, d):
    """the point where the lines a-b and c-d cross, rounded once"""
    ax, ay, bx, by, cx, cy, dx, dy = map(Fraction, (a[0], a[1], b[0], b[1], c[0], c[1], d[0], d[1]))
    ux, uy, vx, vy = bx - ax, by - ay, dx - cx, dy - cy
    t = ((cx - ax) * vy - (cy - ay) * vx) / (ux * vy - uy * vx)
    return float(ax + t * ux), float(ay + t * uy)


class Arrangement:
    """the faces that rings make.  rings: [(points, value, bits)]: value is what crossing an edge of the ring from its right
    to its left adds to a face's number; with bits it is a set of bits, each of them switched instead"""

    def __init__(self, rings, bits):
        self.bits = bits
        big = max([abs(v) for r, _ in rings for p in r for v in p] or [0.0])
        self.scale = e = math.frexp(big)[1]
        P = self.points = _Points(TOL)
        self.back = {}
        self.ids = []  # (each ring's points, by number)
        for r, _ in rings:
            row = []
            for x, y in r:
                k = P.add(math.ldexp(x, -e), math.ldexp(y, -e))
                self.back.setdefault(k, (x, y))
                row.append(k)
            self.ids.append(row)
        edges = {}
        for row, (_, val) in zip(self.ids, rings):
            u = row[-1]
            for v in row:
                self._put(edges, u, v, val)
                u = v
        while True:
            edges = {k: v for k, v in edges.items() if v}
            cuts = self._cuts(edges)
            if not cuts:
                break
            new = {}
            for (u, v), val in edges.items():
                chain = [u]
                at = cuts.get((u, v))
                if at:
                    x, y = P.x[u], P.y[u]
                    dx, dy = P.x[v] - x, P.y[v] - y
                    chain += sorted(at, key=lambda k: (P.x[k] - x) * dx + (P.y[k] - y) * dy)
                chain.append(v)
                for i in range(1, len(chain)):
                    self._put(new, chain[i - 1], chain[i], val)
            edges = new
        self._faces(edges)

    def _put(self, edges, u, v, val):
        if u == v:
            return
        if self.bits:
            k = (u, v) if u < v else (v, u)
            edges[k] = edges.get(k, 0) ^ val
        elif u < v:
            edges[(u, v)] = edges.get((u, v), 0) + val
        else:
            edges[(v, u)] = edges.get((v, u), 0) - val

    def _cuts(self, edges):
        """{edge: the points it must be cut at}: vertices on it, and crossings"""
        cuts = {}
        if len(edges) < 2:
            return cuts
        P = self.points
        keys = list(edges)
        U, V = np.array([k[0] for k in keys]), np.array([k[1] for k in keys])
        X, Y = np.array(P.x), np.array(P.y)
        ux, uy, vx, vy = X[U], Y[U], X[V], Y[V]
        for i, j in _near_pairs(np.minimum(ux, vx) - TOL, np.maximum(ux, vx) + TOL, np.minimum(uy, vy) - TOL, np.maximum(uy, vy) + TOL):
            on, sides = [], []
            for e, f in ((i, j), (j, i)):
                dx, dy = vx[e] - ux[e], vy[e] - uy[e]
                L = np.hypot(dx, dy)
                for W in (U[f], V[f]):
                    wx, wy = X[W] - ux[e], Y[W] - uy[e]
                    d = (dx * wy - dy * wx) / L
                    t = (dx * wx + dy * wy) / L
                    hit = (np.abs(d) <= TOL) & (t > 0) & (t < L) & (W != U[e]) & (W != V[e])
                    on.append(hit)
                    sides.append(d)
                    for k in np.flatnonzero(hit).tolist():
                        cuts.setdefault(keys[int(e[k])], set()).add(int(W[k]))
            apart = (U[i] != U[j]) & (U[i] != V[j]) & (V[i] != U[j]) & (V[i] != V[j])
            x = apart & ~(on[0] | on[1] | on[2] | on[3]) & ((sides[0] > 0) != (sides[1] > 0)) & ((sides[2] > 0) != (sides[3] > 0))
            for k in np.flatnonzero(x).tolist():
                e, f = keys[int(i[k])], keys[int(j[k])]
                p = P.add(*_crossing(*[(P.x[w], P.y[w]) for w in e + f]))
                for g in (e, f):
                    if p not in g:
                        cuts.setdefault(g, set()).add(p)
        return cuts

    def _faces(self, edges):
        """the number of the face at each half-edge's left and right.  Half-edge 2k goes along edge k, 2k + 1 back"""
        P = self.points
        keys = list(edges)
        n = len(keys)
        self.org = org = [w for k in keys for w in k]
        val = []
        for k in keys:
            v = edges[k]
            val += [v, v if self.bits else -v]
        self.left, self.right = left, right = [None] * (2 * n), [None] * (2 * n)
        self.turn = turn = [0] * (2 * n)  # (the next half-edge counterclockwise around the same vertex)
        if not n:
            return
        X, Y = np.array(P.x), np.array(P.y)
        O = np.array(org)
        T = O.reshape(-1, 2)[:, ::-1].reshape(-1)
        ang = np.arctan2(Y[T] - Y[O], X[T] - X[O])
        order = np.lexsort((ang, O)).tolist()
        around = {}
        for h in order:
            around.setdefault(org[h], []).append(h)
        for hs in around.values():
            for i in range(len(hs)):
                turn[hs[i - 1]] = hs[i]
        # (each connected part from its leftmost vertex, the lowest of them, whose edges all go right: the face to its left is
        # the outer one of the part)
        part = {}
        for v in sorted(around, key=lambda k: (P.x[k], P.y[k])):
            if v in part:
                continue
            part[v] = v
            stack = [v]
            while stack:
                u = stack.pop()
                for h in around[u]:
                    w = org[h ^ 1]
                    if w not in part:
                        part[w] = v
                        stack.append(w)
        roots = [v for v in part if part[v] == v]
        A, B = O[0::2], O[1::2]
        of = np.array([part[a] for a in A.tolist()])
        # (each edge from left to right: what is below it has that much less than what is above)
        ax, bx = X[A], X[B]
        flip = ax > bx
        lx, ly, rx, ry = np.where(flip, bx, ax), np.where(flip, Y[B], Y[A]), np.where(flip, ax, bx), np.where(flip, Y[A], Y[B])
        flips = flip.tolist()
        for r in roots:
            w = 0
            if len(roots) > 1:
                px, py = P.x[r], P.y[r]
                m = (lx <= px) & (px < rx) & (of != r)
                m = m & ((rx - lx) * (py - ly) - (ry - ly) * (px - lx) < 0)
                for k in np.flatnonzero(m).tolist():
                    v = val[2 * k + (1 if flips[k] else 0)]
                    w = w ^ v if self.bits else w - v
            self._spread(around, around[r][-1], w, val)

    def _spread(self, around, h, w, val):
        """the numbers of a connected part's faces, from the one at h's left"""
        left, right, turn = self.left, self.right, self.turn
        stack = [(h, w)]
        seen = set()
        while stack:
            h, w = stack.pop()
            u = self.org[h]
            if u in seen:
                continue
            seen.add(u)
            k = h
            while True:
                k = turn[k]
                right[k] = w
                w = w ^ val[k] if self.bits else w + val[k]
                left[k] = w
                t = k ^ 1
                if self.org[t] not in seen:
                    stack.append((t, right[k]))
                if k == h:
                    break

    def numbers(self):
        """the numbers of the faces"""
        return set(self.left) | set(self.right)

    def point(self, k):
        p = self.back.get(k)
        if p is None:
            p = self.back[k] = (math.ldexp(self.points.x[k], self.scale), math.ldexp(self.points.y[k], self.scale))
        return p

    def boundaries(self, wanted):
        """the boundaries of the faces whose number wanted accepts, as closed rows of points' numbers that meet no point
        twice: a region at their right, so solid ones are clockwise and holes counterclockwise.  Regions that share only a
        point are apart"""
        yes = {w: bool(wanted(w)) for w in self.numbers()}
        on = [yes[r] and not yes[l] for l, r in zip(self.left, self.right)]
        used = [False] * len(on)
        out = []
        for h0 in range(len(on)):
            if not on[h0] or used[h0]:
                continue
            path, at = [], {}
            h = h0
            while not used[h]:
                used[h] = True
                u = self.org[h]
                if u in at:
                    # (back at a point: the way since then is a boundary of its own)
                    k = at[u]
                    out.append(path[k:])
                    for v in path[k:]:
                        del at[v]
                    del path[k:]
                at[u] = len(path)
                path.append(u)
                k = self.turn[h ^ 1]
                while not on[k]:
                    k = self.turn[k]
                h = k
            if path:
                out.append(path)
        return out

    def straightened(self, row):
        """the row without the points on the line between their neighbours"""
        P = self.points
        out = list(row)

        def flat(a, b, c):
            ux, uy = P.x[c] - P.x[a], P.y[c] - P.y[a]
            wx, wy = P.x[b] - P.x[a], P.y[b] - P.y[a]
            L = math.hypot(ux, uy)
            return L > 0 and abs(ux * wy - uy * wx) <= TOL * L and 0 < ux * wx + uy * wy < L * L
        keep = []
        n = len(out)
        for i in range(n):
            while len(keep) >= 2 and flat(keep[-2], keep[-1], out[i]):
                keep.pop()
            keep.append(out[i])
        while len(keep) >= 3 and flat(keep[-2], keep[-1], keep[0]):
            keep.pop()
        while len(keep) >= 3 and flat(keep[-1], keep[0], keep[1]):
            keep.pop(0)
        return keep

    def clockwise(self, row):
        """whether a simple row of points turns clockwise: the turn at its leftmost, lowest point"""
        P = self.points
        i = min(range(len(row)), key=lambda k: (P.x[row[k]], P.y[row[k]]))
        a, b, c = [(P.x[k], P.y[k]) for k in (row[i - 1], row[i], row[(i + 1) % len(row)])]
        return orient(a, b, c) < 0


def cycle(row):
    """a closed row in one form for every start and direction"""
    i = min(range(len(row)), key=lambda k: row[k])
    r = tuple(row[i:]) + tuple(row[:i])
    s = r[:1] + r[:0:-1]
    return min(r, s)


def locate(rings, qx, qy):
    """for each query point: whether an odd number of the rings goes around it, and whether it is on one, exactly"""
    a = np.array([p for r in rings for p in r], dtype=float).reshape(-1, 2)
    b = np.array([r[i - 1] for r in rings for i in range(len(r))], dtype=float).reshape(-1, 2)
    crossed, touched = np.zeros(len(qx), dtype=np.int64), np.zeros(len(qx), dtype=np.int64)
    # (only the edges at a point's height matter: the points by height, and for each edge the run of them beside it)
    o = np.argsort(qy)
    # (a point infinitely far away is outside, as one that is NaN)
    o = o[np.isfinite(qx[o]) & np.isfinite(qy[o])]
    if not len(a) or not len(o):
        return crossed > 0, touched > 0
    h = qy[o]
    y0, y1 = np.minimum(a[:, 1], b[:, 1]), np.maximum(a[:, 1], b[:, 1])
    first = np.searchsorted(h, y0, side="left")
    cnt = np.searchsorted(h, y1, side="right") - first
    for e, k in _runs(cnt):
        q = o[first[e] + k]
        x, y = qx[q], qy[q]
        ax, ay, bx, by = a[e, 0], a[e, 1], b[e, 0], b[e, 1]
        l, r = (bx - x) * (ay - y), (by - y) * (ax - x)
        d = l - r
        side = np.sign(d)
        beside = x <= np.maximum(ax, bx)
        sure = (np.abs(d) > _ERR * (np.abs(l) + np.abs(r))) & (np.abs(d) > 1e-290) & (np.abs(d) < np.inf)
        for i in np.flatnonzero(beside & ~sure).tolist():
            side[i] = orient((float(bx[i]), float(by[i])), (float(ax[i]), float(ay[i])), (float(x[i]), float(y[i])))
        np.add.at(touched, q[beside & (side == 0) & (x >= np.minimum(ax, bx))], 1)
        # (a ray to the right: the edges it crosses, each with its lower end and without its upper one)
        np.add.at(crossed, q[beside & (y < np.maximum(ay, by)) & np.where(ay > by, side > 0, side < 0)], 1)
    return crossed % 2 == 1, touched > 0


def hull(pts):
    """the corners of the convex hull, clockwise from the leftmost, lowest one (Andrew's monotone chain, 1979), exactly"""
    pts = sorted(set(pts))
    if len(pts) < 3:
        return pts

    def half(ps, s):
        out = []
        for p in ps:
            while len(out) >= 2 and orient(out[-2], out[-1], p) * s <= 0:
                out.pop()
            out.append(p)
        return out
    upper, lower = half(pts, -1), half(pts, 1)
    return upper[:-1] + lower[:0:-1]


# ------------------------------------------------------------------ buffers

def _arc(n1, n2, ang):
    """unit vectors from n1 to n2, ang apart counterclockwise, at most 2 degrees between neighbours (Sagebrush's choice)"""
    k = max(1, math.ceil(ang * 90 / math.pi - 1e-9))
    s = ang / k
    return [n1] + [(n1[0] * math.cos(i * s) - n1[1] * math.sin(i * s), n1[0] * math.sin(i * s) + n1[1] * math.cos(i * s)) for i in range(1, k)] + [n2]


def circle(c, d):
    """180 points at the distance d of c, counterclockwise; those on the axes exact"""
    first = [(1.0, 0.0)] + [(math.cos(math.radians(2 * i)), math.sin(math.radians(2 * i))) for i in range(1, 45)]
    out = []
    for q in range(4):
        out += first
        first = [(-y, x) for x, y in first]
    return [(c[0] + d * x, c[1] + d * y) for x, y in out]


def _normal(p, q):
    """the unit vector to the right of the way from p to q"""
    dx, dy = q[0] - p[0], q[1] - p[1]
    L = math.hypot(dx, dy)
    return dy / L, -dx / L


def joint(p, n1, n2, d, kind, limit):
    """what a corner p adds between the sides moved by d along n1 and n2, n2 counterclockwise from n1 by less than a half
    turn, or exactly one: a counterclockwise ring.  A miter longer than limit times d is cut square: along the line at the
    distance d of p, across the corner's middle"""
    ang = math.atan2(n1[0] * n2[1] - n1[1] * n2[0], n1[0] * n2[0] + n1[1] * n2[1])
    if ang <= 0:
        ang = math.pi

    def at(v):
        return p[0] + d * v[0], p[1] + d * v[1]
    if kind == "round":
        return [p] + [at(v) for v in _arc(n1, n2, ang)]
    if kind == "miter" and 1 <= limit * math.cos(ang / 2):
        c = 1 + n1[0] * n2[0] + n1[1] * n2[1]
        return [p, at(n1), at(((n1[0] + n2[0]) / c, (n1[1] + n2[1]) / c)), at(n2)]
    t = math.tan(ang / 4)
    return [p, at(n1), at((n1[0] - t * n1[1], n1[1] + t * n1[0])), at((n2[0] + t * n2[1], n2[1] - t * n2[0])), at(n2)]


def _band(p, q, n, d):
    """the rectangle at the right of the way from p to q, d wide, counterclockwise"""
    ox, oy = d * n[0], d * n[1]
    return [p, (p[0] + ox, p[1] + oy), (q[0] + ox, q[1] + oy), q]


def _distinct(row):
    out = []
    for p in row:
        if not out or p != out[-1]:
            out.append(p)
    return out


def line_pieces(pts, d, kind, limit):
    """rings that cover what is within d of the line through pts"""
    pts = _distinct(pts)
    if len(pts) == 1:
        return [circle(pts[0], d)]
    ns = [_normal(pts[i], pts[i + 1]) for i in range(len(pts) - 1)]
    closed = pts[0] == pts[-1]
    # (a line that comes back to its start has no open end: its first point is a corner too)
    out = [] if closed else [circle(pts[0], d), circle(pts[-1], d)]
    for i, n in enumerate(ns):
        m = (-n[0], -n[1])
        out += [_band(pts[i], pts[i + 1], n, d), _band(pts[i + 1], pts[i], m, d)]
        if i or closed:
            o = ns[i - 1]
            s = o[0] * n[1] - o[1] * n[0]
            if s > 0 or s == 0 and o[0] * n[0] + o[1] * n[1] < 0:
                out.append(joint(pts[i], o, n, d, kind, limit))
            elif s < 0:
                out.append(joint(pts[i], m, (-o[0], -o[1]), d, kind, limit))
    return out


def ring_pieces(ring, d, kind, limit):
    """rings that cover what is within d of a closed ring at its right side"""
    n = len(ring)
    ns = [_normal(ring[i], ring[(i + 1) % n]) for i in range(n)]
    out = []
    for i in range(n):
        out.append(_band(ring[i], ring[(i + 1) % n], ns[i], d))
        o, m = ns[i - 1], ns[i]
        s = o[0] * m[1] - o[1] * m[0]
        if s > 0 or s == 0 and o[0] * m[0] + o[1] * m[1] < 0:
            out.append(joint(ring[i], o, m, d, kind, limit))
    return out


# ------------------------------------------------------------------ the turning distance

def turning(ring):
    """a clockwise ring's sides: where each starts, as a part of the whole length, and its direction's angle as the ring
    turns, from the first side on (Arkin et al., 1991, section 2)"""
    n = len(ring)
    v = [(ring[(i + 1) % n][0] - ring[i][0], ring[(i + 1) % n][1] - ring[i][1]) for i in range(n)]
    L = [math.hypot(*w) for w in v]
    total = math.fsum(L)
    s, a, at, ang = [], [], 0.0, 0.0
    for i in range(n):
        if i:
            o, w = v[i - 1], v[i]
            ang += math.atan2(o[0] * w[1] - o[1] * w[0], o[0] * w[0] + o[1] * w[1])
        s.append(at / total)
        a.append(ang)
        at += L[i]
    return s, a


def _spread_at(f, g, t):
    """the least root mean square of the difference of f, begun at t, and g, over every angle added: its standard deviation"""
    sf, af = f
    n = len(sf)
    k = bisect_right(sf, t + 1e-12)
    xf = [0.0] + [sf[i] - t for i in range(k, n)] + [sf[i] + 1 - t for i in range(k)]
    vf = [af[k - 1]] + af[k:] + [v - 2 * math.pi for v in af[:k]]
    xg, vg = g
    cuts = [0.0]
    for x in sorted(xf + xg + [1.0]):
        # (corners at one place but for the rounding of the lengths are at one place)
        if x - cuts[-1] > 1e-12:
            cuts.append(x)
    parts = []
    for u, v in zip(cuts, cuts[1:]):
        at = (u + v) / 2
        parts.append((v - u, vf[bisect_right(xf, at) - 1] - vg[bisect_right(xg, at) - 1]))
    total = math.fsum(w for w, _ in parts)
    mean = math.fsum(w * v for w, v in parts) / total
    return math.sqrt(math.fsum(w * (v - mean) ** 2 for w, v in parts) / total)


def turning_distance(r1, r2):
    """the turning distance of two clockwise rings in the 2-norm (Arkin et al., 1991).  The square of the distance, as a
    function of the place t where the first ring begins, is a linear function between two values of t that bring a corner
    onto a corner, less the square of another one (derived here: the derivatives of both integrals are step functions of
    t), so its least value is at such a t"""
    f, g = turning(r1), turning(r2)
    sf, af = np.array(f[0]), np.array(f[1])
    sg, ag = np.array(g[0]), np.array(g[1])
    # (h(t) = the integral of f(s + t)^2 - 2 f(s + t) g(s), and m(t) that of f(s + t): both at every event)
    t = np.unique(((sf[:, None] - sg[None, :]) % 1.0).reshape(-1))
    nf = len(sf)
    ext = np.concatenate([sf, sf + 1, np.array([2.0])])
    val = np.concatenate([af, af - 2 * math.pi])
    wid = np.diff(ext)
    F1 = np.concatenate([np.zeros(1), np.cumsum(val * wid)])
    F2 = np.concatenate([np.zeros(1), np.cumsum(val * val * wid)])

    def upto(F, slope, x):
        k = np.minimum(np.searchsorted(ext, x, side="right") - 1, 2 * nf - 1)
        return F[k] + slope[k] * (x - ext[k])
    v2 = val * val
    m = upto(F1, val, t + 1) - upto(F1, val, t)
    h = upto(F2, v2, t + 1) - upto(F2, v2, t)
    ends = np.concatenate([sg[1:], np.ones(1)])
    for k in range(len(sg)):
        h = h - 2 * float(ag[k]) * (upto(F1, val, t + float(ends[k])) - upto(F1, val, t + float(sg[k])))
    gm, g2 = float((ag * (ends - sg)).sum()), float((ag * ag * (ends - sg)).sum())
    D = h + g2 - (m - gm) ** 2
    # (the smallest ones again, with the corners that meet taken as one: equal shapes are at exactly 0 so)
    best = np.flatnonzero(D <= D.min() + 1e-9 * (1 + abs(g2)))[:8].tolist()
    r = min(_spread_at(f, g, float(t[k])) for k in best)
    return 0.0 if r < 1e-12 * max(len(f[0]), len(g[0])) else r


def alone(name, f, cls):
    """the built-in name for values of cls alone: as if it didn't exist for others"""
    import _matlab as m

    def g(nargout, *args):
        if not any(type(a) is cls for a in args):
            raise m._undefined(name)
        return f(nargout, *args)
    g.__doc__ = f.__doc__
    return g
