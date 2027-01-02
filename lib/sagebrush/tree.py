"""The Bruhat-Tits tree of PGL(2, Q_p), in exact rational coordinates.

A vertex (k, a) is the ball a + p**k Z_p and also the homothety class
of the lattice spanned by (p**k, 0) and (a, 1). Enlarging the ball by
one step goes towards infinity. Its p smaller neighbors give the next
base-p digit. The level k can be negative. Depth is a distance from
the chosen root and is always nonnegative.

    >>> from sagebrush.tree import tree
    >>> T = tree(3, depth=2)
    >>> len(T.vertices), len(T.edges)
    (17, 16)
    >>> T.path((1, 1), (1, 2))
    [(1, 1), (0, 0), (1, 2)]
    >>> g = [[3, 0], [0, 1]]
    >>> T.act(g, T.root), T.translation_length(g)
    ((1, 0), 1)
    >>> T.axis(g)
    [(-2, 0), (-1, 0), (0, 0), (1, 0), (2, 0)]
"""

from fractions import Fraction
from math import inf, isqrt
from operator import index

__all__ = ["tree"]


def _rational(x):
    if isinstance(x, Fraction):
        return Fraction(int(x.numerator), int(x.denominator))
    return index(x)


def _power(p, k):
    return p**k if k >= 0 else Fraction(1, p**(-k))


def _valuation(p, x):
    if not x:
        return inf
    if isinstance(x, Fraction):
        return _valuation(p, x.numerator) - _valuation(p, x.denominator)
    n = 0
    while x % p == 0:
        n += 1
        x //= p
    return n


def _offset(p, k, a):
    # Remove the p-part of the denominator before inverting its unit.
    if not a:
        return 0
    if isinstance(a, int):
        return a % p**k if k > 0 else 0
    d = a.denominator
    s = _valuation(p, d)
    if k + s <= 0:
        return 0
    den = p**s
    modulus = p**(k+s)
    x = (a.numerator * pow(d//den, -1, modulus)) % modulus
    return Fraction(x, den) if s and x else x


def _matrix(g):
    if hasattr(g, "rows"):
        g = g.rows()
    (a, b), (c, d) = g
    a, b, c, d = map(_rational, (a, b, c, d))
    det = a*d - b*c
    if not det:
        raise ValueError("the matrix must be invertible")
    return a, b, c, d, det


def _depth(n):
    n = index(n)
    if n < 0:
        raise ValueError("depth must be nonnegative")
    return n


def tree(p, depth=0, center=(0, 0)):
    """Take the closed ball of radius depth around center in the tree at p.

    The center is first in vertices and has parent None. Both endpoints
    in each edge are vertex keys, the parent first. Use ball to recenter.

        >>> T = tree(2, depth=1)
        >>> T.vertices
        [(0, 0), (-1, 0), (1, 0), (1, 1)]
        >>> T.ball(1, center=(1, 1)).parent[T.root]
        (1, 1)
    """
    p = index(p)
    # Trial division suffices for small branching factors. Use Sagebrush's
    # primality test with proof for larger p, even for a depth-zero view.
    if p < 10000:
        prime = p > 1 and all(p % d for d in range(2, isqrt(p) + 1))
    else:
        import sys
        if sys.implementation.name == "cpython" and "_sagebrush_lib" in sys.modules:
            from . import sage
        from sage_all import is_prime
        prime = is_prime(p, proof=True)
    if not prime:
        raise ValueError("p must be prime")
    return _Tree(p, _depth(depth), center)


class _Tree:
    def __init__(self, p, depth, center):
        self.p, self.depth = p, depth
        self.root = self.vertex(*center)
        self.vertices = [self.root]
        self.edges = []
        self.parent = {self.root: None}
        start = 0
        for _ in range(depth):
            stop = len(self.vertices)
            for j in range(start, stop):
                u = self.vertices[j]
                for v in self._neighbors(u):
                    if v != self.parent[u]:
                        self.parent[v] = u
                        self.vertices.append(v)
                        self.edges.append((u, v))
            start = stop

    def vertex(self, k, a=0):
        """Reduce a modulo p**k Z_p to its unique value in Z[1/p] in [0, p**k).

            >>> tree(3).vertex(2, -1)
            (2, 8)
            >>> tree(3).vertex(-1, Fraction(1, 18))
            (-1, Fraction(2, 9))
        """
        k = index(k)
        return k, _offset(self.p, k, _rational(a))

    def lattice(self, v):
        """Two rows of a representative matrix whose columns span the lattice."""
        k, a = self.vertex(*v)
        return ((_power(self.p, k), a), (0, 1))

    def ball(self, depth, center=None):
        """Make another view, keeping the current root unless center is given."""
        return _Tree(self.p, _depth(depth), self.root if center is None else center)

    def _up(self, v):
        k, a = v
        return k-1, _offset(self.p, k-1, a)

    def _neighbors(self, v):
        yield self._up(v)
        k, a = v
        step = _power(self.p, k)
        yield k+1, a
        for i in range(1, self.p):
            yield k+1, a + i*step

    def neighbors(self, v):
        """All p+1 neighbors, starting in the direction of infinity."""
        return list(self._neighbors(self.vertex(*v)))

    def distance(self, u, v):
        """Number of edges, via the smallest ball containing both balls."""
        i, a = self.vertex(*u)
        j, b = self.vertex(*v)
        return i + j - 2*min(i, j, _valuation(self.p, a-b))

    def path(self, u, v):
        """The unique simple path, including both endpoints."""
        u, v = self.vertex(*u), self.vertex(*v)
        left, right = [], []
        while u != v:
            if u[0] >= v[0]:
                left.append(u)
                u = self._up(u)
            else:
                right.append(v)
                v = self._up(v)
        return left + [u] + right[::-1]

    def ray(self, end, depth, start=None):
        """First depth edges towards a rational end, or None for infinity.

        A general p-adic end can be given one finite prefix at a time.
        Any rational representative agreeing through the last requested
        digit gives the same initial path.

            >>> tree(3).ray(7, 3)
            [(0, 0), (1, 1), (2, 7), (3, 7)]
        """
        v = self.root if start is None else self.vertex(*start)
        a = None if end is None else _rational(end)
        ray = [v]
        for _ in range(_depth(depth)):
            k, b = v
            if a is None or _valuation(self.p, a-b) < k:
                v = self._up(v)
            else:
                v = self.vertex(k+1, a)
            ray.append(v)
        return ray

    def _act(self, g, v):
        a, b, c, d, det = g
        k, t = v
        # In g times the two columns, choose a column with bottom entry
        # of least valuation m. After scaling by this entry's inverse,
        # clearing the other bottom entry gives level v(det) + k - 2m.
        m = _valuation(self.p, c*t+d)
        if _valuation(self.p, c) + k < m:
            m = _valuation(self.p, c) + k
            x = Fraction(a) / c
        else:
            x = Fraction(a*t+b) / (c*t+d)
        return self.vertex(_valuation(self.p, det) + k - 2*m, x)

    def act(self, g, v):
        """Apply an invertible rational matrix by left multiplication."""
        return self._act(_matrix(g), self.vertex(*v))

    def act_end(self, g, end):
        """The same action on rational slopes, with None for infinity."""
        a, b, c, d, _ = _matrix(g)
        if end is not None:
            x = _rational(end)
            a, c = a*x+b, c*x+d
        return Fraction(a)/c if c else None

    def _length(self, g):
        a, _, _, d, det = g
        return max(0, _valuation(self.p, det) - 2*_valuation(self.p, a+d))

    def translation_length(self, g):
        """Geometric translation length, including 0 for a fixed edge midpoint.

        This is max(0, v_p(det g) - 2 v_p(trace g)), with v_p(0) infinite.
        An edge inversion moves every vertex at least one step.
        """
        return self._length(_matrix(g))

    def fixed_vertices(self, g):
        """List all vertices fixed by g in this view."""
        g = _matrix(g)
        return [v for v in self.vertices if self._act(g, v) == v]

    def fixed_edge(self, g):
        """Endpoints of the edge exchanged by g, or None if there is none.

        This searches the whole tree, even when the edge is outside the view.

            >>> tree(3).fixed_edge([[0, 3], [1, 0]])
            ((0, 0), (1, 0))
        """
        g = _matrix(g)
        if self._length(g) or _valuation(self.p, g[4]) % 2 == 0:
            return None
        way = self.path(self.root, self._act(g, self.root))
        i = len(way)//2
        return way[i-1], way[i]

    def axis(self, g):
        """Part of the translation axis in this view, ordered towards g.

        Empty if g fixes a point or if the axis misses the ball.
        """
        g = _matrix(g)
        length = self._length(g)
        if length == 0:
            return []
        # The path to g(root) goes to the axis, along it by length,
        # then away from it by the same distance it approached.
        way = self.path(self.root, self._act(g, self.root))
        off = (len(way)-1-length)//2
        radius = self.depth-off
        if radius < 0:
            return []
        foot = way[off]

        def follow(h):
            v, part = foot, []
            while len(part) < radius:
                w = self._act(h, v)
                part.extend(self.path(v, w)[1:1+radius-len(part)])
                v = w
            return part

        a, b, c, d, det = g
        return follow((d, -b, -c, a, det))[::-1] + [foot] + follow(g)
