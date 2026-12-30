"""Submodules of R^m over a polynomial ring R in several variables, syzygies
and free resolutions: design/polynomial-modules.md has each step's proof."""

from _sage_free_module import _AmbientOther
from _sage_mpoly import MPolynomial, MPolynomialRing, MPolynomialRing_, _coerced, _normalize_unit, _sa


def _ready(R, what):
    if not R._base.is_field():
        raise ValueError("Coefficient ring must be a field for function '%s'." % what)
    if not getattr(R._base, "is_exact", lambda: True)():
        raise NotImplementedError("%s over %r is not available in sagebrush yet: its coefficients are rounded" % (what, R._base))
    if not R._order.is_global():
        raise NotImplementedError("%s in the local term order %s is not available in sagebrush yet" % (what, R._order._given))
    return R


# ---- vectors (lists of elements of R) as polynomials (section 1) ----

def _larger(R, k):
    return MPolynomialRing(R._base, R._n + k, "v", order="degrevlex")


def _parts(v, S, w=None, shifts=None):
    """The terms of the vector v in S = K[x, t, u, v] (t with shifts), with x_i^w_i for x_i (section 7)."""
    N, d = len(v) - 1, {}
    for i, f in enumerate(v):
        end = (N - i, i) if shifts is None else (shifts[i], N - i, i)
        for e, c in f._d.items():
            d[(e if w is None else tuple([a * b for a, b in zip(e, w)])) + end] = c
    return d


def _vector_of(d, R, m, w=None, start=0):
    """The vector of the terms d of a polynomial of S: its places from start on, t = 1."""
    out = [{} for _ in range(m)]
    for e, c in d.items():
        x = e[:R._n]
        if w is not None:
            x = tuple([a // b for a, b in zip(x, w)])
        out[e[-1] - start][x] = c
    return [MPolynomial(R, t) for t in out]


def _module_basis(polys, S, N):
    """The elements of degree N in the last two variables of the reduced basis of the polys and all monomials of
    degree N + 1 in these variables."""
    head, one = (0,) * (S._n - 2), S.one()._leading()[1]
    G = S.ideal([p for p in polys if p._d] + [MPolynomial(S, {head + (N + 1 - i, i): one}) for i in range(N + 2)])._groebner()
    return [g for g in G if sum(g._leading()[0][-2:]) == N]


class _Reducer:
    """A Groebner basis of the module of some vectors with m places: normal forms and membership."""

    def __init__(self, G, R, m):
        self.S, self.R, self.m = _larger(R, 2), R, m
        self.B = _module_basis([self.poly(v) for v in G], self.S, m - 1) if m and any(map(_nonzero, G)) else []

    def poly(self, v):
        return MPolynomial(self.S, _parts(v, self.S))

    def normal(self, v):
        from _sage_mpoly import _divide
        p = self.poly(v)
        return _divide(p, self.B, quotients=False)[1] if self.B and p._d else p

    def contains(self, v):
        return not self.normal(v)._d

    def vectors(self):
        return [_vector_of(g._d, self.R, self.m) for g in self.B]


def _nonzero(v):
    return any(f._d for f in v)


def _degree(v, shifts, w):
    """The degree of the vector v for these shifts and weights of the variables, None if it isn't homogeneous."""
    degrees = {s + (sum(e) if w is None else sum([a * b for a, b in zip(e, w)])) for f, s in zip(v, shifts) for e in f._d}
    return degrees.pop() if len(degrees) == 1 else None


def _tidy(v, R):
    """v times a number: over QQ with integer entries of content 1, else as it is."""
    if R._base is not _sa().QQ:
        return v
    from math import gcd, lcm
    from fractions import Fraction
    cs = [Fraction(int(c.numerator), int(c.denominator)) for f in v for c in map(_rational, f._d.values())]
    a = Fraction(lcm(*[c.denominator for c in cs]), 1)
    a /= gcd(*[int(c * a) for c in cs])
    if a == 1:
        return v
    a = R(_sa().QQ(int(a.numerator)) / int(a.denominator))
    return [f * a for f in v]


def _rational(c):
    from fractions import Fraction
    return Fraction(c) if isinstance(c, int) else c


# ---- syzygies (sections 2, 4 and 7) ----

def _syzygy_basis(G, degrees, shifts, R, w=None):
    """The reduced basis, in K[x, t, u, v], of the relations of the vectors G, not 0 and homogeneous of these degrees."""
    m, k, low = len(shifts), len(G), min([*shifts, *degrees])
    S, one = _larger(R, 3), R.one()._leading()[1]
    zero, N = (0,) * R._n, m + k - 1
    places = [s - low for s in [*shifts, *degrees]]
    polys = []
    for j, (g, d) in enumerate(zip(G, degrees)):
        p = _parts(list(g) + [R.zero()] * k, S, w, places)
        p[zero + (d - low, N - m - j, m + j)] = one
        polys.append(MPolynomial(S, p))
    return [b for b in _module_basis(polys, S, N) if b._leading()[0][-1] >= m]


def _syzygies(G, degrees, shifts, R, w=None):
    """(vectors, degrees): the fewest generators of the relations of the vectors G, by degree, the smallest first."""
    B, m = _syzygy_basis(G, degrees, shifts, R, w), len(shifts)
    kept = _fewest_of_basis(B)
    vectors = [_tidy(_vector_of(b._d, R, len(G), w, m), R) for b in kept]
    return vectors, [_degree(v, degrees, w) for v in vectors]


def _independent(rows, r, S):
    """Whether r is no combination of the rows, which it then joins: polynomials by leading monomial, with coefficient 1 there."""
    while r._d:
        e, c = r._leading()
        if e not in rows:
            rows[e] = _normalize_unit(r)
            return True
        r = r - rows[e] * S(S._dom._out(c))
    return False


def _fewest_of_basis(B):
    """Of the reduced, homogeneous Groebner basis B of a module as few elements as generate it."""
    if not B:
        return []
    from _sage_mpoly import _divide, _divides_e, _lcm_e
    S = B[0]._ring
    levels, places, kept = {}, {}, []
    for b in B:
        e = b._leading()[0]
        levels.setdefault(sum(e), []).append(b)
        places.setdefault(e[-2:], []).append((e, b))
    pairs = {}
    for P in places.values():
        for i, (e, f) in enumerate(P):
            for h, g in P[:i]:
                l = _lcm_e(e, h)
                if sum(l) in levels and not any(k is not e and k is not h and _divides_e(k, l) and _lcm_e(k, e) != l != _lcm_e(k, h) for k, _ in P):
                    pairs.setdefault(sum(l), []).append((l, e, f, h, g))
    lower = []
    for d in sorted(levels):
        rows = {}
        normal = lambda p: _divide(p, lower, quotients=False)[1] if lower and p._d else p
        for l, e, f, h, g in pairs.get(d, ()):
            # (the basis is monic)
            _independent(rows, normal(f._mono(tuple([a - b for a, b in zip(l, e)])) * f - g._mono(tuple([a - b for a, b in zip(l, h)])) * g), S)
        level = sorted(levels[d], key=lambda b: S._key(b._leading()[0]))
        kept += [b for b in level if _independent(rows, normal(b), S)]
        lower += level
    return kept


def _fewest(G, shifts, R, w=None):
    """(vectors, degrees): of the homogeneous vectors G as few as generate the same module, by degree and then by
    leading monomial, the smallest first."""
    S, levels = _larger(R, 2), {}
    for v in G:
        if _nonzero(v):
            levels.setdefault(_degree(v, shifts, w), []).append(v)
    kept, degrees = [], []
    for d in sorted(levels):
        L = _Reducer(kept, R, len(shifts))
        new, rows = [], {}
        key = lambda v: S._key(MPolynomial(S, _parts(v, S))._leading()[0])
        for v in sorted(levels[d], key=key):
            if _independent(rows, L.normal(v), L.S):
                new.append(v)
        kept += new
        degrees += [d] * len(new)
    return kept, degrees


def _homogenized(G, R):
    """The vectors G, each homogenized by a last variable to the largest degree of its entries, their ring and degrees."""
    T, out, degrees = _larger(R, 1), [], []
    for v in G:
        d = max(sum(e) for f in v for e in f._d)
        out.append([MPolynomial(T, {e + (d - sum(e),): c for e, c in f._d.items()}) for f in v])
        degrees.append(d)
    return out, T, degrees


def _at_one(v, R):
    """The vector v of homogeneous polynomials with one variable more than R has, 1 put for the last one (no two
    monomials of the same degree become equal)."""
    return [MPolynomial(R, {e[:-1]: c for e, c in f._d.items()}) for f in v]


def relations(G, m, R):
    """Generators of the relations a_1 G[0] + a_2 G[1] + .. = 0 of vectors G with m places."""
    G = [list(v) for v in G]
    at = [j for j, v in enumerate(G) if _nonzero(v)]
    out = []
    if m == 1 and _koszul([G[j][0] for j in at], R):
        out = [[f if l == i else -g if l == j else R.zero() for l in range(len(at))]
               for j, f in enumerate(G[l][0] for l in at) for i, g in enumerate(G[l][0] for l in at[:j])]
    elif at:
        V, shifts = [G[j] for j in at], [0] * m
        degrees = [_degree(v, shifts, None) for v in V]
        if None not in degrees:
            out = _syzygies(V, degrees, shifts, R)[0]
        else:
            V, T, degrees = _homogenized(V, R)
            out = [_tidy(_at_one(a, R), R) for a in _syzygies(V, degrees, shifts, T)[0]]
    # (a vector 0 is a relation by itself)
    rows = [[R.one() if i == j else R.zero() for i in range(len(G))] for j in range(len(G)) if j not in at]
    for a in out:
        row = [R.zero()] * len(G)
        for j, c in zip(at, a):
            row[j] = c
        rows.append(row)
    return rows


def syzygy_matrix(G, m, R, what="syzygy_module"):
    """The matrix whose rows are relations(G, m, R), one row of zeros if there are none."""
    _ready(R, what)
    rows = relations(G, m, R)
    return _sa().matrix(R, rows or [[R.zero()] * len(G)])


# ---- resolutions (sections 5 and 6) ----

def _koszul(g, R):
    """Whether the Koszul complex of the polynomials g, none 0, is a resolution, by the dimension of their ideal."""
    return 0 < len(g) <= R._n and not any(f.is_constant() for f in g) and R.ideal(g).dimension() == R._n - len(g)


def _koszul_maps(g, degrees, shift):
    """(maps, shifts) of the Koszul complex of the polynomials g of these degrees."""
    from itertools import combinations
    zero, maps, before = g[0]._ring.zero(), [], [()]
    out = [[shift]]
    for i in range(1, len(g) + 1):
        degree = lambda s: shift + sum([degrees[j] for j in s])
        now = sorted(combinations(range(len(g)), i), key=degree)
        at, columns = {s: r for r, s in enumerate(before)}, []
        for s in now:
            v = [zero] * len(before)
            for p, j in enumerate(s):
                v[at[s[:p] + s[p + 1:]]] = -g[j] if p % 2 else g[j]
            columns.append(v)
        maps.append(columns)
        out.append([degree(s) for s in now])
        before = now
    return maps, out

def _graded(G, shifts, R, w=None):
    """(maps, shifts) of the minimal graded resolution of R^m modulo the homogeneous vectors G: each map a list of
    columns, the shifts of F_0, F_1, .."""
    maps, degrees = [], [list(shifts)]
    G, d = _fewest(G, shifts, R, w)
    if len(shifts) == 1 and _koszul([v[0] for v in G], R):
        return _koszul_maps([v[0] for v in G], [a - shifts[0] for a in d], shifts[0])
    while G:
        maps.append(G)
        degrees.append(d)
        G, d = _syzygies(G, d, degrees[-2], R, w)
    return maps, degrees


def _without_units(maps, R):
    """The maps with constants c != 0 cancelled in all but the first one."""
    maps = [[list(v) for v in A] for A in maps]
    for i in range(1, len(maps)):
        while True:
            A = maps[i]
            at = next(((r, s) for s, v in enumerate(A) for r, f in enumerate(v) if f._d and f.is_constant()), None)
            if at is None:
                break
            r, s = at
            unit = A[s]
            c = R(R._dom._out(R._dom._inv(unit[r]._leading()[1])))
            out = []
            for j, v in enumerate(A):
                if j != s:
                    q = v[r] * c
                    out.append([f - q * g if q._d and g._d else f for l, (f, g) in enumerate(zip(v, unit)) if l != r])
            maps[i] = out
            del maps[i - 1][r]
            if i + 1 < len(maps):
                for v in maps[i + 1]:
                    del v[s]
    while maps and not maps[-1]:
        maps.pop()
    return maps


def _affine(G, m, R):
    """The maps of a free resolution of R^m modulo any vectors G."""
    if m == 1:
        g = [v[0] for v in G if v[0]._d]
        if _koszul(g, R):
            return _koszul_maps(g, [0] * len(g), 0)[0]
    B = _Reducer(G, R, m).vectors()
    if all(_degree(v, [0] * m, None) is not None for v in B):
        return _graded([_tidy(v, R) for v in B], [0] * m, R)[0]
    H, T, _ = _homogenized([_tidy(v, R) for v in B], R)
    maps = _graded(H, [0] * m, T)[0]
    return _without_units([[_at_one(v, R) for v in A] for A in maps], R)


_ALGORITHMS = ("heuristic", "minimal", "shreyer", "standard")


class FreeResolution:
    """A finite free resolution 0 <-- R^m/M <-- F_0 <-- F_1 <-- .. of R^m modulo a submodule M.

    EXAMPLES::

        sage: R.<x,y,z> = QQ[]
        sage: F = R.ideal(x*y, x*z, y^3).free_resolution(); F
        S^1 <-- S^3 <-- S^2 <-- 0
        sage: len(F), F[1].rank(), F.matrix(1) * F.matrix(2) == 0
        (2, 3, True)
    """

    def __init__(self, R, m, maps, shifts=None, name="S"):
        self._R, self._m, self._maps, self._shifts, self._name = R, m, maps, shifts, name

    def _ranks(self):
        return [self._m] + [len(A) for A in self._maps]

    def __repr__(self):
        if self._shifts is None:
            F = ["%s^%d" % (self._name, r) for r in self._ranks()]
        else:
            F = ["\u2295".join("%s(%d)" % (self._name, -s) for s in d) or "0" for d in self._shifts]
        return " <-- ".join(F + ["0"])

    def __len__(self):
        return len(self._maps)

    def __iter__(self):
        return (self[i] for i in range(len(self._maps) + 1))

    def _step(self, i, first):
        from operator import index
        i = index(i)
        if i < first:
            raise IndexError("the index must be at least %d" % first)
        return i

    def __getitem__(self, i):
        r = self._ranks()
        i = self._step(i, 0)
        return PolynomialModule(self._R, r[i] if i < len(r) else 0)

    def matrix(self, i):
        """The matrix of the map F_i --> F_(i-1): it multiplies columns.

        EXAMPLES::

            sage: R.<x,y> = QQ[]; F = R.ideal(x^2, x*y).free_resolution()
            sage: F.matrix(1), F.matrix(1) * F.matrix(2)
            ([x*y x^2], [0])
        """
        i = self._step(i, 1)
        r = self._ranks() + [0, 0]
        if i > len(self._maps):
            return _sa().matrix(self._R, r[min(i, len(r)) - 1], 0)
        A = self._maps[i - 1]
        return _sa().matrix(self._R, r[i - 1], r[i], [v[j] for j in range(r[i - 1]) for v in A])

    def ring(self):
        """The polynomial ring.

        EXAMPLES::

            sage: R.<x,y> = GF(5)[]; R.ideal(x, y).free_resolution().ring()
            Multivariate Polynomial Ring in x, y over Finite Field of size 5
        """
        return self._R


class GradedFreeResolution(FreeResolution):
    """The minimal graded free resolution of R^m modulo a homogeneous submodule.

    EXAMPLES::

        sage: R.<a,b,c,d> = QQ[]
        sage: R.ideal(a*c, a*d, b*c, b*d).graded_free_resolution()
        S(0) <-- S(-2)⊕S(-2)⊕S(-2)⊕S(-2) <-- S(-3)⊕S(-3)⊕S(-3)⊕S(-3) <-- S(-4) <-- 0
    """

    def betti(self, i, a=None):
        """How many generators F_i has in each degree, or in degree a.

        EXAMPLES::

            sage: R.<x,y,z> = QQ[]; F = R.ideal(x*y, x*z, y^3).graded_free_resolution()
            sage: F.betti(1), F.betti(2), F.betti(2, 4), F.betti(3)
            ({2: 2, 3: 1}, {3: 1, 4: 1}, 1, {})
        """
        i, Z = self._step(i, 0), _sa().Integer
        d = self._shifts[i] if i < len(self._shifts) else []
        return {Z(s): Z(d.count(s)) for s in sorted(set(d))} if a is None else Z(d.count(a))


def _options(algorithm):
    if algorithm not in _ALGORITHMS:
        raise ValueError("algorithm must be one of %s, not %r" % (", ".join(map(repr, _ALGORITHMS)), algorithm))


def free_resolution(G, m, R, algorithm="heuristic", name="S", graded=False, shifts=None, degrees=None):
    """The resolution of R^m modulo the vectors G, for the methods of ideals and of submodules."""
    _options(algorithm)
    if graded or shifts is not None or degrees is not None:
        return graded_free_resolution(G, m, R, shifts, degrees, algorithm, name)
    _ready(R, "free_resolution")
    return FreeResolution(R, m, _affine(G, m, R), name=name)


def graded_free_resolution(G, m, R, shifts=None, degrees=None, algorithm="heuristic", name="S"):
    """The minimal graded resolution of R^m modulo the vectors G."""
    from operator import index
    _options(algorithm)
    _ready(R, "graded_free_resolution")
    shifts = [0] * m if shifts is None else [index(s) for s in shifts]
    w = None if degrees is None else [index(d) for d in degrees]
    if len(shifts) != m:
        raise ValueError("the length of shifts must be %d" % m)
    if w is not None and (len(w) != R._n or min(w) < 1):
        raise ValueError("degrees must be %d positive integers" % R._n)
    G = [v for v in G if _nonzero(v)]
    if any(_degree(v, shifts, w) is None for v in G):
        raise ValueError("a graded resolution needs homogeneous generators; free_resolution() takes any")
    maps, d = _graded(G, shifts, R, w)
    return GradedFreeResolution(R, m, maps, d, name)


# ---- the modules ----

class PolynomialModule(_AmbientOther):
    """The free module R^m over a polynomial ring R in several variables.

    EXAMPLES::

        sage: R.<x,y> = QQ[]; V = R^2; V
        Ambient free module of rank 2 over the integral domain Multivariate Polynomial Ring in x, y over Rational Field
        sage: V.gens(), V([x, 1]), V == vector([x, y]).parent()
        (((1, 0), (0, 1)), (x, 1), True)
    """

    def _entries(self, v):
        """The entries of v as elements of R; a TypeError if it isn't a vector of this module."""
        if isinstance(v, int) and v == 0:
            return [self._R.zero()] * self._n
        v = list(v)
        if len(v) != self._n:
            raise TypeError("x must be a list of the right length")
        return [_coerced(self._R, c) for c in v]

    def _vector(self, v):
        w = _sa().vector(self._R, v)
        w.set_immutable()
        return w

    def __call__(self, v=0):
        return _sa().vector(self._R, self._entries(v))

    def __eq__(self, other):
        return other == self if isinstance(other, Submodule) else super().__eq__(other)

    __hash__ = _AmbientOther.__hash__

    def __contains__(self, v):
        if not hasattr(v, "base_ring") or not hasattr(v, "__len__"):
            return False
        try:
            self._entries(v)
        except (TypeError, ValueError, ArithmeticError):
            return False
        return True

    def gens(self):
        """The unit vectors.

        EXAMPLES::

            sage: R.<x,y> = GF(3)[]; (R^2).gens()
            ((1, 0), (0, 1))
        """
        R = self._R
        return tuple([self._vector([R.one() if i == j else R.zero() for j in range(self._n)]) for i in range(self._n)])

    def basis(self):
        """The unit vectors, as a list.

        EXAMPLES::

            sage: R.<x,y> = GF(3)[]; len((R^2).basis())
            2
        """
        return list(self.gens())

    def gen(self, i=0):
        """The i-th unit vector.

        EXAMPLES::

            sage: R.<x,y> = GF(3)[]; (R^2).gen(1)
            (0, 1)
        """
        return self.gens()[i]

    def ngens(self):
        """The rank.

        EXAMPLES::

            sage: R.<x,y> = GF(3)[]; (R^2).ngens()
            2
        """
        return self.rank()

    def zero(self):
        """The vector 0.

        EXAMPLES::

            sage: R.<x,y> = GF(3)[]; (R^2).zero()
            (0, 0)
        """
        return self._vector([self._R.zero()] * self._n)

    def submodule(self, gens):
        """The submodule that these vectors generate.

        EXAMPLES::

            sage: R.<x,y> = QQ[]
            sage: M = (R^2).submodule([[x, y], [0, y^2]]); M
            Submodule of Ambient free module of rank 2 over the integral domain Multivariate Polynomial Ring in x, y over Rational Field
            Generated by the rows of the matrix:
            [  x   y]
            [  0 y^2]
            sage: vector([x^2, x*y]) in M, vector(R, [1, 0]) in M
            (True, False)
        """
        return Submodule(self, gens)

    span = submodule


class Submodule:
    """A submodule of R^m, given by generators.

    EXAMPLES::

        sage: R.<x,y> = QQ[]; V = R^2; M = V.submodule([[x, y], [0, y^2]])
        sage: M == V.submodule([[x, y + y^2], [0, y^2], [x^2, x*y]])  # sagebrush only
        True
        sage: M.graded_free_resolution()
        S(0)⊕S(0) <-- S(-1)⊕S(-2) <-- 0
    """

    def __init__(self, ambient, gens):
        self._ambient, self._R, self._m = ambient, ambient._R, ambient._n
        if isinstance(gens, (Submodule, PolynomialModule)):
            gens = gens.gens()
        self._rows = [ambient._entries(v) for v in gens]
        self._reducer = None

    def _basis(self):
        if self._reducer is None:
            self._reducer = _Reducer(self._rows, _ready(self._R, "submodule"), self._m)
        return self._reducer

    def __repr__(self):
        return "Submodule of %r\nGenerated by the rows of the matrix:\n%r" % (self._ambient, self.matrix())

    def ambient_module(self):
        """The free module this one is in.

        EXAMPLES::

            sage: R.<x,y> = QQ[]; (R^2).submodule([[x, y]]).ambient_module() == R^2
            True
        """
        return self._ambient

    def base_ring(self):
        """The polynomial ring.

        EXAMPLES::

            sage: R.<x,y> = QQ[]; (R^2).submodule([[x, y]]).base_ring() is R
            True
        """
        return self._R

    def degree(self):
        """The number of entries of its vectors.

        EXAMPLES::

            sage: R.<x,y> = QQ[]; (R^2).submodule([[x, y]]).degree()
            2
        """
        return self._ambient.rank()

    def matrix(self):
        """The matrix whose rows are the generators.

        EXAMPLES::

            sage: R.<x,y> = QQ[]; (R^2).submodule([[x, y], [y, 0]]).matrix()
            [x y]
            [y 0]
        """
        return _sa().matrix(self._R, len(self._rows), self._m, [f for v in self._rows for f in v])

    def gens(self):
        """The generators, as they were given.

        EXAMPLES::

            sage: R.<x,y> = QQ[]; (R^2).submodule([[x, y], [y, 0]]).gens()[1]
            (y, 0)
        """
        return [self._ambient._vector(v) for v in self._rows]

    def gen(self, i=0):
        """The i-th generator.

        EXAMPLES::

            sage: R.<x,y> = QQ[]; (R^2).submodule([[x, y], [y, 0]]).gen(0)
            (x, y)
        """
        return self.gens()[i]

    def zero(self):
        """The vector 0.

        EXAMPLES::

            sage: R.<x,y> = QQ[]; (R^2).submodule([[x, y]]).zero()
            (0, 0)
        """
        return self._ambient.zero()

    def zero_submodule(self):
        """The submodule 0 of the same free module.

        EXAMPLES::

            sage: R.<x,y> = QQ[]; vector([x, y]) in (R^2).submodule([[x, y]]).zero_submodule()
            False
        """
        return Submodule(self._ambient, [])

    def __call__(self, v):
        w = self._ambient(v)
        if not self._basis().contains(self._ambient._entries(w)):
            raise TypeError("element %r is not in this submodule" % (w,))
        return w

    def __contains__(self, v):
        return v in self._ambient and self._basis().contains(self._ambient._entries(v))

    def is_submodule(self, other):
        """Whether every vector of this module is in the other one.

        EXAMPLES::

            sage: R.<x,y> = QQ[]; M = (R^2).submodule([[x, y]]); N = (R^2).submodule([[x*y, y^2]])
            sage: M.is_submodule(R^2), N.is_submodule(M), M.is_submodule(N)  # sagebrush only
            (True, True, False)
        """
        if isinstance(other, _AmbientOther):
            return self._ambient == other
        return isinstance(other, Submodule) and self._ambient == other._ambient and all(map(other._basis().contains, self._rows))

    def __le__(self, other):
        if not isinstance(other, (Submodule, _AmbientOther)):
            return NotImplemented
        return self.is_submodule(other)

    def __ge__(self, other):
        if isinstance(other, _AmbientOther):
            other = Submodule(self._ambient, self._ambient) if other == self._ambient else None
        return other.is_submodule(self) if isinstance(other, Submodule) else NotImplemented

    def __eq__(self, other):
        if isinstance(other, _AmbientOther):
            return self._ambient == other and self >= other
        return isinstance(other, Submodule) and self.is_submodule(other) and other.is_submodule(self)

    def __hash__(self):
        # (equal modules may have different generators; the free module's own hash, as M can be equal to it)
        return hash(self._ambient)

    def __add__(self, other):
        if not isinstance(other, Submodule) or self._ambient != other._ambient:
            return NotImplemented
        return Submodule(self._ambient, self._rows + other._rows)

    def groebner_basis(self):
        """The reduced Groebner basis: monomials x^a e_i are compared by the degree of x^a, then degrevlex, then the
        smaller i is the larger one.

        EXAMPLES::

            sage: R.<x,y> = QQ[]; (R^2).submodule([[x, y], [x, y + y^2]]).groebner_basis()  # sagebrush only
            [(0, y^2), (x, y)]
        """
        return [self._ambient._vector(v) for v in self._basis().vectors()]

    def syzygy_module(self):
        """A matrix whose rows generate the relations of the generators.

        EXAMPLES::

            sage: R.<x,y> = QQ[]; M = (R^2).submodule([[x, y], [x*y, y^2]])
            sage: M.syzygy_module() * M.matrix()  # sagebrush only
            [0 0]
        """
        return syzygy_matrix(self._rows, self._m, self._R)

    def free_resolution(self, algorithm="heuristic", name="S", graded=False, **kwds):
        """A free resolution of the free module modulo this one.

        EXAMPLES::

            sage: R.<x,y> = QQ[]; (R^2).submodule([[x, y], [y, x], [x + y, x + y]]).free_resolution()
            S^2 <-- S^2 <-- 0
        """
        return free_resolution(self._rows, self._m, self._R, algorithm, name, graded, **kwds)

    def graded_free_resolution(self, shifts=None, degrees=None, algorithm="heuristic", name="S"):
        """The minimal graded resolution of the free module modulo this one, which must have homogeneous generators.

        EXAMPLES::

            sage: R.<x,y> = QQ[]; (R^2).submodule([[x, y^2]]).graded_free_resolution(shifts=[2, 1])
            S(-2)⊕S(-1) <-- S(-3) <-- 0
        """
        return graded_free_resolution(self._rows, self._m, self._R, shifts, degrees, algorithm, name)
