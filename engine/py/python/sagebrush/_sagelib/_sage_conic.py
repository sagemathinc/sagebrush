"""Plane conics (Conic): points, parametrizations and local obstructions.

Names, arguments and printed forms follow the reference manual of Sage 10.10
("Projective plane conics"), which is all of Sage that was read for this. The
examples and the messages are our own.

Over QQ the method is that of
  [CR] J. E. Cremona and D. Rusin, Efficient solution of rational conics,
       Math. Comp. 72 (2003), 1417-1441 (page numbers: the authors' copy).
Squares are completed, the equation becomes a x^2 + b y^2 + c z^2 = 0 with
abc squarefree and a, b > 0 > c ([CR] 2.1), and the square roots of
Legendre's theorem give a lattice of index 2|abc| on which the form is
divisible by 2abc ([CR] 2.6). One of 13 short combinations of its reduced
basis is a solution ([CR] Lemma 2.7). It is then made small by reducing the
parametrization it gives ([CR] 2.4.2) and by Mordell's step ([CR] 2.4.1),
until Holzer's bound holds.

No answer rests on the search: a point is put into the first equation before
it's returned, and "no point" needs both a missing square root and a place
where the Hilbert symbol (-ac, -bc) is -1.

Over a finite field of odd order random lines through one point of the plane
are tried; about every second one meets the conic. In characteristic 2 no search is needed: see _nucleus.
"""
from fractions import Fraction
from math import gcd, lcm

from _sage_mpoly import MPolynomial, MPolynomialRing as _MPolyRing, _AffinePlane, _ProjectiveSpace

__all__ = ["Conic"]

_EXPONENTS = [(2, 0, 0), (1, 1, 0), (1, 0, 1), (0, 2, 0), (0, 1, 1), (0, 0, 2)]  # (lexicographic order)
_PLACES = {(0, 0): 0, (0, 1): 1, (0, 2): 2, (1, 1): 3, (1, 2): 4, (2, 2): 5}



def _sa():  # (not at import: loading one name must not load all of them)
    import sage_all
    return sage_all


# ------------------------------------------------- linear algebra over a field

def _mul(A, B):
    return [[sum((x * y for x, y in zip(r[1:], c[1:])), r[0] * c[0]) for c in zip(*B)] for r in A]


def _apply(A, v):
    return [r[0] * v[0] + r[1] * v[1] + r[2] * v[2] for r in A]


def _kernel(A, n, one):
    """A basis of the v with A v = 0 (n columns)."""
    A, pivots, r = [list(row) for row in A], [], 0
    for c in range(n):
        p = next((i for i in range(r, len(A)) if A[i][c]), None)
        if p is None:
            continue
        A[r], A[p] = A[p], A[r]
        k = one / A[r][c]
        A[r] = [x * k for x in A[r]]
        for i in range(len(A)):
            if i != r and A[i][c]:
                k = A[i][c]
                A[i] = [x - k * y for x, y in zip(A[i], A[r])]
        pivots.append(c)
        r += 1
    basis = []
    for c in range(n):
        if c not in pivots:
            v = [one - one] * n
            v[c] = one
            for i, q in enumerate(pivots):
                v[q] = -A[i][c]
            basis.append(v)
    return basis


def _det(A):
    (a, b, c), (d, e, f), (g, h, i) = A
    return a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g)


def _inverse(A):
    (a, b, c), (d, e, f), (g, h, i) = A
    k = _det(A)
    return [[x / k for x in r] for r in ((e * i - f * h, c * h - b * i, b * f - c * e),
                                         (f * g - d * i, a * i - c * g, c * d - a * f),
                                         (d * h - e * g, b * g - a * h, a * e - b * d))]


def _complete_squares(M, one):
    """d and P with P^t M P = diag(d), for a symmetric M; not in characteristic 2."""
    zero = one - one
    M = [list(r) for r in M]
    P = [[one if i == j else zero for j in range(3)] for i in range(3)]

    def add(j, i, k):  # column j += k column i of M and P, and the same for the rows of M
        for r in M:
            r[j] += k * r[i]
        M[j] = [x + k * y for x, y in zip(M[j], M[i])]
        for r in P:
            r[j] += k * r[i]

    for i in range(3):
        if not M[i][i]:
            j = next((j for j in range(i + 1, 3) if M[i][j]), None)
            if j is None:
                continue
            # (M_ij isn't 0, so one of x_i + x_j and x_i - x_j has a nonzero square)
            add(i, j, one if M[j][j] + M[i][j] + M[i][j] else -one)
        for j in range(i + 1, 3):
            if M[i][j]:
                add(j, i, -M[i][j] / M[i][i])
    return [M[i][i] for i in range(3)], P


# --------------------------------- a x^2 + b y^2 + c z^2 = 0 in integers, [CR]
# Here a, b > 0 > c and abc is squarefree, so a, b, c are pairwise coprime.

def _form(q, v):
    return sum(k * x * x for k, x in zip(q, v))


def _primitive(v):
    g = gcd(*v)
    return tuple(x // g for x in v)


def _integral(v):
    """The primitive integer vector on the line of a rational one."""
    v = [Fraction(x) for x in v]
    m = lcm(*(x.denominator for x in v))
    return _primitive([int(x * m) for x in v])


def _lll3(basis, w):
    """An LLL-reduced basis (delta = 3/4) for the norm sum w_i x_i^2. The
    Gram-Schmidt numbers are made anew each time, exactly: there are 3."""
    b = [list(v) for v in basis]

    def dot(u, v):
        return sum(k * x * y for k, x, y in zip(w, u, v))

    def gram_schmidt(k):
        star, n, mu = [], [], [[Fraction(0)] * 3 for _ in range(3)]
        for i in range(k + 1):
            v = [Fraction(x) for x in b[i]]
            for j in range(i):
                mu[i][j] = dot(b[i], star[j]) / n[j]
                v = [x - mu[i][j] * y for x, y in zip(v, star[j])]
            star.append(v)
            n.append(dot(v, v))
        return n, mu

    k = 1
    while k < 3:
        n, mu = gram_schmidt(k)
        for j in range(k - 1, -1, -1):
            r = round(mu[k][j])
            if r:
                b[k] = [x - r * y for x, y in zip(b[k], b[j])]
                n, mu = gram_schmidt(k)
        if n[k] >= (Fraction(3, 4) - mu[k][k - 1] ** 2) * n[k - 1]:
            k += 1
        else:
            b[k], b[k - 1] = b[k - 1], b[k]
            k = max(k - 1, 1)
    return b


def _lattice(q, roots):
    """A basis of L', the index 2 sublattice of [CR] (7) where the form is 0 modulo 2abc ([CR] p. 17)."""
    a, b, c = q
    k1, k2, k3 = roots
    bc = b * c
    u = pow(b, -1, -c) if c != -1 else 0
    v = (1 - u * b) // c
    a1 = pow(a, -1, -bc) if bc != -1 else 0
    b1 = (1 - a * a1) // bc
    alpha, beta, gamma = b1 * c * k1 % a, u * a1 * b * k3 % -bc, v * a1 * c * k2 % -bc
    vs = [(bc, 0, 0), (a * beta, a, 0), (alpha * beta + gamma, alpha, 1)]
    abc = a * bc
    if any(_form(q, w) % abc for w in vs):
        raise ArithmeticError("the lattice of a conic doesn't fit its equation (a bug)")
    odd = [_form(q, w) // abc % 2 for w in vs]
    i = odd.index(1)
    return [tuple(2 * x for x in w) if j == i else tuple(x - y for x, y in zip(w, vs[i])) if odd[j] else w
            for j, w in enumerate(vs)]


def _solve_units(q, roots):
    """[CR] Lemma 2.3: two of the coefficients are 1 or -1."""
    a, b, c = q
    if c == -1 and a == 1:
        return (1, 0, 1)
    if c == -1 and b == 1:
        return (0, 1, 1)
    if a == b == 1:
        # x + iy = gcd(k + i, c) in Z[i] has x^2 + y^2 = |c|
        (x, y), (r, s) = (-c, 0), (roots[2], 1)
        while r or s:
            n = r * r + s * s
            g, h = x * r + y * s, y * r - x * s
            g, h = (2 * g + n) // (2 * n), (2 * h + n) // (2 * n)
            x, y, r, s = r, s, x - (g * r - h * s), y - (g * s + h * r)
        return (x, y, 1)
    return None


def _solve_legendre(q, roots):
    v = _solve_units(q, roots)
    if v is None:
        b = _lll3(_lattice(q, roots), [abs(k) for k in q])
        v = next((w for n1 in (1, 0, -1) for n2 in (1, 0, -1) for n3 in (1, 0, -1)
                  for w in [tuple(n1 * x + n2 * y + n3 * z for x, y, z in zip(*b))]
                  if any(w) and _form(q, w) == 0), None)
    if v is None or _form(q, v):
        raise ArithmeticError("no solution among the 13 vectors of a conic's lattice (a bug)")
    return _primitive(v)


def _quadratics(q, v):
    """The parametrization of [CR] Proposition 3.1 from the solution v, as three
    (r, s, t) for r U^2 + s UV + t V^2, with discriminants -4bc, -4ac, -4ab."""
    a, b, c = q
    x, y, z = v
    m = z * z  # (z isn't 0, as a, b > 0)
    e = x * pow(y, -1, m) % m if m > 1 else 0
    if 2 * e > m:
        e -= m
    return [(a * x, 2 * (e * a * x + b * y) // z, (e * e * a * x + 2 * e * b * y - b * x) // m),
            (-a * y, 2 * (a * x - e * a * y) // z, (-e * e * a * y + 2 * e * a * x + b * y) // m),
            (a * z, 2 * a * e, (a * e * e + b) // z)]


def _reduce_quadratics(qs):
    """Gauss's reduction of the third form, which is definite, made on all three ([CR] Corollary 3.2)."""
    while True:
        r, s, t = qs[2]
        if r < 0:
            r, s, t = -r, -s, -t
        n = (r - s) // (2 * r)
        if n:
            qs = [(r, s + 2 * r * n, r * n * n + s * n + t) for r, s, t in qs]
        elif r > t:
            qs = [(t, -s, r) for r, s, t in qs]
        else:
            return qs


def _mordell(q, v):
    """[CR] (12), one step: a solution with a smaller |z|."""
    a, b, c = q
    x, y, z = v
    g, r, s0, s1, t0, t1 = y, x, 1, 0, 0, 1
    while r:
        k = g // r
        g, r, s0, s1, t0, t1 = r, g - k * r, s1, s0 - k * s1, t1, t0 - k * t1
    k = c if c % 2 else c // 2
    u, w1 = s0 * g * k, -t0 * g * k
    near = Fraction(-(a * u * x + b * w1 * y), c * z)
    if c % 2:
        k *= 2
        parity = (a * u + b * w1) % 2
        w = 2 * round((near - parity) / 2) + parity
    else:
        w = round(near)
    A, B = a * u * u + b * w1 * w1 + c * w * w, a * u * x + b * w1 * y + c * w * z
    return _primitive([(p * A - 2 * r * B) // k for p, r in zip(v, (u, w1, w))])


def _smaller(q, v):
    """From a solution one within Holzer's bound: a x^2, b y^2, |c| z^2 <= |abc|."""
    v = _primitive([p[0] for p in _reduce_quadratics(_quadratics(q, v))])
    while v[2] ** 2 > q[0] * q[1]:
        w = _mordell(q, v)
        if _form(q, w) or not 0 < abs(w[2]) < abs(v[2]):
            raise ArithmeticError("Mordell's step on a conic didn't get smaller (a bug)")
        v = w
    return v


# ---------------------------------------------------------- from any form over QQ

class _Legendre:
    """The equation q = (a, b, c) of a smooth conic with the rational matrix P,
    P^t M P proportional to diag(q), and the primes that divide abc."""

    def __init__(self, M):
        d, P = _complete_squares([[Fraction(x) for x in r] for r in M], Fraction(1))
        self.diagonal = not (M[0][1] or M[0][2] or M[1][2])
        primes = set()

        def squarefree(n):
            """(m, s) with n = m s^2, m squarefree."""
            m, s, rest = 1 if n > 0 else -1, 1, abs(n)
            found = {}
            for p in primes:  # (what divides one minor often divides the next number too: no second factoring)
                while rest % p == 0:
                    rest //= p
                    found[p] = found.get(p, 0) + 1
            if rest > 1:
                for p, e in _sa().factor(rest):
                    found[int(p)] = int(e)
            primes.update(found)
            for p, e in found.items():
                m *= p ** (e % 2)
                s *= p ** (e // 2)
            return m, s

        q, scale = [], []
        for x in d:
            (m, s), (n, t) = squarefree(x.numerator), squarefree(x.denominator)
            # x = (m n) (s / (n t))^2, and gcd(m, n) = 1
            q.append(m * n)
            scale.append(Fraction(n * t, s))
        while True:
            g = gcd(*q)
            q = [x // g for x in q]
            i = next((i for i in range(3) if gcd(q[i], q[(i + 1) % 3]) > 1), None)
            if i is None:
                break
            j, k = (i + 1) % 3, (i + 2) % 3
            g = gcd(q[i], q[j])
            # g (g a x^2 + g b y^2 + c z^2) = a (g x)^2 + b (g y)^2 + g c z^2
            q[i], q[j], q[k] = q[i] // g, q[j] // g, q[k] * g
            scale[i] /= g
            scale[j] /= g
        if sum(x < 0 for x in q) > 1:
            q = [-x for x in q]
        order = sorted(range(3), key=lambda i: q[i] < 0)
        self.q = tuple(q[i] for i in order)
        self.P = [[r[i] * scale[i] for i in order] for r in P]
        self.primes = sorted(p for p in primes if self.q[0] * self.q[1] * self.q[2] % p == 0)

    def real(self):
        return self.q[2] < 0

    def obstructions(self):
        """The primes without a local point ([CR] 2.2): times -c the equation is
        (cz)^2 = -ac x^2 - bc y^2, soluble at p exactly if (-ac, -bc)_p = 1."""
        a, b, c = self.q
        places = [p for p in sorted({2, *self.primes}) if _sa().hilbert_symbol(-a * c, -b * c, p) != 1]
        if (len(places) + (not self.real())) % 2:
            raise ArithmeticError("the Hilbert symbols of a conic break the product formula (a bug)")
        return places

    def roots(self):
        """k1, k2, k3 with k1^2 = -bc mod a, k2^2 = -ca mod b, k3^2 = -ab mod c ([CR] (6)), or None."""
        from _sage_ff import _sqrt_mod_prime
        a, b, c = self.q
        out = []
        for n, m in ((-b * c, a), (-c * a, b), (-a * b, -c)):
            x, k = 0, 1
            for p in self.primes:
                if m % p == 0:
                    r = _sqrt_mod_prime(n % p, p)
                    if not r:
                        return None
                    x += k * ((r[0] - x) * pow(k, -1, p) % p)
                    k *= p
            out.append(x)
        return out

    def point(self):
        """A point of the conic M (a primitive integer vector), or None."""
        roots = self.roots() if self.real() else None
        if (roots is None) != (not self.real() or bool(self.obstructions())):
            raise ArithmeticError("Legendre's theorem and the Hilbert symbols disagree on a conic (a bug)")
        if roots is None:
            return None
        v = _integral(_apply(self.P, _smaller(self.q, _solve_legendre(self.q, roots))))
        return [abs(x) for x in v] if self.diagonal else v


# ------------------------------------------------------------------- points, maps

class ConicPoint:
    """A point (x : y : z) of a conic, its last nonzero coordinate 1.

    EXAMPLES::

        sage: P = Conic(QQ, [-1, 2, 7, 7, 9, -2])([1, -1, 1]); P, P[0], list(P)
        ((1 : -1 : 1), 1, [1, -1, 1])
    """

    def __init__(self, conic, v):
        k = next(x for x in reversed(v) if x)
        self._conic = conic
        self._v = tuple(x / k for x in v)

    def __repr__(self):
        return "(%s)" % " : ".join(map(str, self._v))

    def __getitem__(self, i):
        return self._v[i]

    def __iter__(self):
        return iter(self._v)

    def __len__(self):
        return 3

    def __eq__(self, other):
        if isinstance(other, ConicPoint):
            return self._conic == other._conic and self._v == other._v
        if isinstance(other, (tuple, list)):
            try:
                return self == (self._conic._point(other) if self._conic else ConicPoint(None, other))
            except (TypeError, ValueError, StopIteration):
                return False
        return NotImplemented

    def __hash__(self):
        return hash(self._v)

    def curve(self):
        """The conic the point is on.

        EXAMPLES::

            sage: C = Conic(QQ, [-1, 2, 7, 7, 9, -2]); C([1, -1, 1]).curve() is C
            True
        """
        return self._conic

    scheme = curve


class _ProjectiveLinePoint:
    """A point (x : y) of the line that parametrizes a conic."""

    def __init__(self, v):
        k = next(x for x in reversed(v) if x)
        self._v = tuple(x / k for x in v)

    __repr__ = ConicPoint.__repr__
    __getitem__ = ConicPoint.__getitem__
    __iter__ = ConicPoint.__iter__

    def __len__(self):
        return 2

    def __eq__(self, other):
        if not isinstance(other, (_ProjectiveLinePoint, tuple, list)):
            return NotImplemented
        # (x : y) = (u : v) when xv = yu
        return len(other) == 2 and any(other) and not self[0] * other[1] - self[1] * other[0]

    def __hash__(self):
        return hash(self._v)


class ConicMorphism:
    """A map between a conic, the projective line and the plane, given by
    homogeneous polynomials of one degree.

    EXAMPLES::

        sage: f, g = Conic(QQ, [-1, 2, 7, 7, 9, -2]).parametrization()
        sage: all(g(f(v)) == v for v in [[1, 0], [0, 1], [1, 1], [2, -3], [7, 5]])
        True
    """

    def __init__(self, domain, codomain, polys, other=None):
        self._domain, self._codomain = domain, codomain
        self._polys = tuple(polys)
        self._other = other  # polynomials for the same map where the first are all 0

    def domain(self):
        """Where the map starts.

        EXAMPLES::

            sage: C = Conic(QQ, [-1, 2, 7, 7, 9, -2]); C.parametrization()[1].domain() is C
            True
        """
        return self._domain

    def codomain(self):
        """Where the map leads.

        EXAMPLES::

            sage: C = Conic(QQ, [-1, 2, 7, 7, 9, -2]); C.parametrization()[0].codomain() is C
            True
        """
        return self._codomain

    def defining_polynomials(self):
        """The polynomials of the map.

        EXAMPLES::

            sage: C = Conic(QQ, [-1, 2, 7, 7, 9, -2]); p = C.parametrization()[0].defining_polynomials(); len(p), C.defining_polynomial()(*p)
            (3, 0)
        """
        return self._polys

    def __getitem__(self, i):
        return self._polys[i]

    def __repr__(self):
        R = self._polys[0].parent()
        return ("Scheme morphism:\n  From: %r\n  To:   %r\n  Defn: Defined on coordinates by sending (%s) to\n        (%s)"
                % (self._domain, self._codomain, " : ".join(R.variable_names()), " : ".join(map(str, self._polys))))

    def __call__(self, *v):
        v = v[0] if len(v) == 1 else v
        n = self._polys[0].parent().ngens()
        K = self._polys[0].parent().base_ring()
        if isinstance(self._domain, _Conic):
            v = self._domain._point(v)
        elif len(v) == n - 1:
            v = list(v) + [1]
        v = [K(x) for x in v]
        if len(v) != n or not any(v):
            raise ValueError("%s are not the coordinates of a point" % (v,))
        w = [K(p(*v)) for p in self._polys]
        if not any(w) and self._other:
            w = [K(p(*v)) for p in self._other]
        if not any(w):
            raise ValueError("the map isn't defined at %s by its polynomials" % (v,))
        if isinstance(self._codomain, _Conic):
            return self._codomain._point(w)
        return _ProjectiveLinePoint(w) if len(w) == 2 else ConicPoint(None, w)

    def __eq__(self, other):
        if not isinstance(other, ConicMorphism):
            return NotImplemented
        if (self._domain, self._codomain) != (other._domain, other._codomain) or len(self._polys) != len(other._polys):
            return False
        # equal when all 2 by 2 minors are 0 on the domain
        minors = (a * d - b * c for a, c in zip(self._polys, other._polys) for b, d in zip(self._polys, other._polys))
        f = self._domain.defining_polynomial() if isinstance(self._domain, _Conic) else None
        return all(not m or f is not None and f.divides(m) for m in minors)

    __hash__ = None


# -------------------------------------------------------------------------- conics

class _Conic:
    """A projective plane conic over a field. Conic() makes it."""

    def __init__(self, ring, coefficients):
        K = ring.base_ring()
        self._ring = ring
        self._field = K
        self._c = [K(x) for x in coefficients]
        if not any(self._c):
            raise ValueError("the equation of a conic must not be 0")
        self._f = ring(dict((e, c) for e, c in zip(_EXPONENTS, self._c) if c))
        self._cached = None
        self._char2 = K.characteristic() == 2

    def __repr__(self):
        return "Projective Conic Curve over %r defined by %r" % (self._field, self._f)

    def __eq__(self, other):
        if not isinstance(other, _Conic):
            return NotImplemented
        if self._field != other._field or self.variable_names() != other.variable_names():
            return False
        i = next(i for i, x in enumerate(self._c) if x)
        return bool(other._c[i]) and all(x * other._c[i] == y * self._c[i] for x, y in zip(self._c, other._c))

    def __hash__(self):
        k = next(x for x in self._c if x)
        return hash((self.variable_names(), tuple(x / k for x in self._c)))

    def __contains__(self, v):
        try:
            self._point(v)
            return True
        except (TypeError, ValueError):
            return False

    # -- the equation

    def base_ring(self):
        """The field of the conic.

        EXAMPLES::

            sage: Conic(QQ, [-1, 2, 7, 7, 9, -2]).base_ring()
            Rational Field
        """
        return self._field

    base_field = base_ring

    def ambient_space(self):
        """The plane the conic is in.

        EXAMPLES::

            sage: Conic([9, -5, -9]).ambient_space()
            Projective Space of dimension 2 over Rational Field
        """
        return _ProjectiveSpace._from_ring(self._ring)

    def defining_polynomial(self):
        """The equation.

        EXAMPLES::

            sage: Conic(QQ, [-1, 2, 7, 7, 9, -2]).defining_polynomial()
            -x^2 + 2*x*y + 7*y^2 + 7*x*z + 9*y*z - 2*z^2
        """
        return self._f

    def defining_polynomials(self):
        """The equation, in a tuple.

        EXAMPLES::

            sage: Conic([9, -5, -9]).defining_polynomials()
            (9*x^2 - 5*y^2 - 9*z^2,)
        """
        return (self._f,)

    def defining_ideal(self):
        """The ideal of the equation.

        EXAMPLES::

            sage: Conic([9, -5, -9]).defining_ideal()
            Ideal (9*x^2 - 5*y^2 - 9*z^2) of Multivariate Polynomial Ring in x, y, z over Rational Field
        """
        return self._ring.ideal(self._f)

    def coordinate_ring(self):
        """The polynomials on the conic.

        EXAMPLES::

            sage: x, y, z = Conic([9, -5, -9]).coordinate_ring().gens(); 9*x^2 - 5*y^2 - 9*z^2
            0
        """
        return self._ring.quotient(self._f)

    def gens(self):
        """The coordinates, in the coordinate ring.

        EXAMPLES::

            sage: Conic(QQ, [-1, 2, 7, 7, 9, -2], 'r,s,t').gens()
            (rbar, sbar, tbar)
        """
        return tuple(self.coordinate_ring().gens())

    def variable_names(self):
        """The names of the coordinates.

        EXAMPLES::

            sage: Conic(QQ, [-1, 2, 7, 7, 9, -2], 'r,s,t').variable_names()
            ('r', 's', 't')
        """
        return tuple(self._ring.variable_names())

    def variable_name(self):
        """The name of the first coordinate.

        EXAMPLES::

            sage: Conic(QQ, [-1, 2, 7, 7, 9, -2], 'r,s,t').variable_name()
            'r'
        """
        return self.variable_names()[0]

    def dimension(self):
        """A curve has dimension 1.

        EXAMPLES::

            sage: Conic(QQ, [-1, 2, 7, 7, 9, -2]).dimension()
            1
        """
        return _sa().ZZ(1)

    def degree(self):
        """The degree of the equation.

        EXAMPLES::

            sage: Conic(QQ, [-1, 2, 7, 7, 9, -2]).degree()
            2
        """
        return _sa().ZZ(2)

    def coefficients(self):
        """The coefficients of x^2, xy, xz, y^2, yz, z^2.

        EXAMPLES::

            sage: Conic(QQ, [-1, 2, 7, 7, 9, -2]).coefficients()
            [-1, 2, 7, 7, 9, -2]
        """
        return list(self._c)

    def _value(self, v):
        x, y, z = v
        a, b, c, d, e, f = self._c
        return x * (a * x + b * y + c * z) + y * (d * y + e * z) + f * z * z

    def _polar(self, v, w):
        """f(v + w) - f(v) - f(w)."""
        return sum((x * y for x, y in zip(_apply(self._derivatives(), v), w)), self._field(0))

    def _derivatives(self):
        a, b, c, d, e, f = self._c
        return [[a + a, b, c], [b, d + d, e], [c, e, f + f]]

    def _symmetric(self):
        if self._char2:
            raise ValueError("can't write %s with a symmetric matrix: its field has characteristic 2, where the mixed coefficients can't be halved; an upper triangular matrix of the coefficients works in every characteristic" % self)
        a, b, c, d, e, f = self._c
        h = self._field(1) / self._field(2)
        return [[a, b * h, c * h], [b * h, d, e * h], [c * h, e * h, f]]

    def derivative_matrix(self):
        """The matrix of the derivatives of the equation.

        EXAMPLES::

            sage: Conic(GF(2), [0, 1, 1, 1, 1, 1]).derivative_matrix()
            [0 1 1]
            [1 0 1]
            [1 1 0]
        """
        return _sa().matrix(self._field, self._derivatives())

    def symmetric_matrix(self):
        """The symmetric matrix of the equation; not in characteristic 2.

        EXAMPLES::

            sage: Conic(QQ, [-1, 2, 7, 7, 9, -2]).symmetric_matrix()
            [ -1   1 7/2]
            [  1   7 9/2]
            [7/2 9/2  -2]
        """
        return _sa().matrix(self._field, self._symmetric())

    def upper_triangular_matrix(self):
        """The coefficients as an upper triangular matrix.

        EXAMPLES::

            sage: Conic(QQ, [-1, 2, 7, 7, 9, -2]).upper_triangular_matrix()
            [-1  2  7]
            [ 0  7  9]
            [ 0  0 -2]
        """
        a, b, c, d, e, f = self._c
        o = self._field(0)
        return _sa().matrix(self._field, [[a, b, c], [o, d, e], [o, o, f]])

    def matrix(self):
        """A matrix M with (x, y, z) M (x, y, z)^t the equation: symmetric,
        or upper triangular in characteristic 2.

        EXAMPLES::

            sage: Conic(GF(2), [0, 1, 1, 1, 1, 1]).matrix()
            [0 1 1]
            [0 1 1]
            [0 0 1]
        """
        return self.upper_triangular_matrix() if self._char2 else self.symmetric_matrix()

    def determinant(self):
        """The determinant of the symmetric matrix.

        EXAMPLES::

            sage: Conic(QQ, [-1, 2, 7, 7, 9, -2]).determinant()
            -18
        """
        return _det(self._symmetric())

    det = determinant

    def is_diagonal(self):
        """Has the equation only squares?

        EXAMPLES::

            sage: Conic(GF(7), [0, 5, 4, 5, 5, 6]).is_diagonal(), Conic([9, -5, -9]).is_diagonal()
            (False, True)
        """
        return not (self._c[1] or self._c[2] or self._c[4])

    def diagonal_matrix(self):
        """A diagonal D and an invertible T with T^t A T = D, A the symmetric matrix.

        EXAMPLES::

            sage: C = Conic(GF(7), [0, 5, 4, 5, 5, 6]); D, T = C.diagonal_matrix(); D.is_diagonal(), T.det() != 0, T.transpose() * C.symmetric_matrix() * T == D
            (True, True, True)
        """
        d, T = self._diagonal()
        return _sa().diagonal_matrix(self._field, d), _sa().matrix(self._field, T)

    def _diagonal(self):
        return _complete_squares(self._symmetric(), self._field(1))

    def diagonalization(self, names=None):
        """A diagonal conic C with the maps from C to this one and back.

        EXAMPLES::

            sage: C = Conic(GF(7), [0, 5, 4, 5, 5, 6]); C2, M, N = C.diagonalization(); P = C.rational_point(); C2.is_diagonal(), N(P) in C2, M(N(P)) == P
            (True, True, True)
        """
        d, T = self._diagonal()
        o = self._field(0)
        ring = self._ring if names is None else _plane_ring(self._field, names)
        C = _make(ring, [d[0], o, o, d[1], o, d[2]])
        return C, C._linear(T, self), self._linear(_inverse(T), C)

    def _linear(self, T, other):
        gens = self._ring.gens()
        return ConicMorphism(self, other, [sum((x * g for x, g in zip(r, gens)), self._ring(0)) for r in T])

    def hom(self, x, Y=None):
        """The map given by a 3 by 3 matrix, or by homogeneous polynomials; Y is
        its image, for an invertible matrix the conic it leads to.

        EXAMPLES::

            sage: C = Conic([9, -5, -9]); f = C.hom(matrix(QQ, [[-1, -2, 2], [-1, -3, 3], [1, -1, 0]])); f.codomain()
            Projective Conic Curve over Rational Field defined by -108*x^2 + 168*x*y - 65*y^2 - 102*x*z + 74*y*z - 14*z^2
            sage: f(C([1, 0, -1]))
            (-3 : -4 : 1)
        """
        K = self._field
        if hasattr(x, "nrows"):
            if x.nrows() != 3 or x.ncols() != 3:
                raise ValueError("a map of plane conics needs a 3 by 3 matrix")
            T = [[K(x[i, j]) for j in range(3)] for i in range(3)]
            f = self._linear(T, Y)
            if Y is None:
                if not _det(T):
                    raise ValueError("the matrix isn't invertible: name the codomain Y")
                U = _inverse(T)
                f._codomain = _make(self._ring, self._substituted(U))
                return f
        else:
            f = ConicMorphism(self, Y, [self._ring(p) for p in x])
            degrees = {p.degree() for p in f._polys if p}
            if len(f._polys) not in (2, 3) or len(degrees) != 1 or not all(p.is_homogeneous() for p in f._polys):
                raise ValueError("a map needs 2 or 3 homogeneous polynomials of one degree, not all 0")
            if Y is None:
                names = self.variable_names()[:len(f._polys)]
                f._codomain = _ProjectiveSpace._from_ring(_MPolyRing(K, len(names), list(names)))
                return f
        if isinstance(Y, _Conic):
            if len(f._polys) != 3:
                raise ValueError("a map to %s needs three homogeneous polynomials of the same degree, one for each coordinate, but %s has only two; give three, or a 3 by 3 matrix, or leave out the target for a map to the projective line" % (Y, f._polys))
            image = Y._f(*f._polys)
            if image and not self._f.divides(image):
                raise ValueError("the polynomials %s don't give a map between these conics: they take points of %s to points outside %s" % (f._polys, self, Y))
        return f

    def _substituted(self, U):
        """The coefficients of f(U (x, y, z)^t)."""
        cols = list(zip(*U))
        return [self._value(cols[i]) if i == j else self._polar(cols[i], cols[j]) for i, j in _PLACES]

    def base_extend(self, L):
        """The conic with the same equation over a larger field.

        EXAMPLES::

            sage: K.<w> = QuadraticField(-33); E = Conic(QQ, [11, 3, 11]).base_extend(K); E([w, 11, 0])
            (1/11*w : 1 : 0)
        """
        if L is self._field:
            return self
        C = _make(_plane_ring(L, self.variable_names()), [L(x) for x in self._c])
        if self._cached is not None:
            # (over Q the primitive integer vector, so that a reduction mod p is a point too; left out if it isn't one there)
            v = list(self._cached)
            if self._field is _sa().QQ:
                v = _integral(v)
            try:
                w = [L(x) for x in v]
            except (ArithmeticError, TypeError, ValueError):
                w = None
            if w is not None and any(w) and not C._value(w):
                C._cached = ConicPoint(C, w)
        return C

    change_ring = base_extend

    # -- singular points

    def _nucleus(self):
        """In characteristic 2: N = (e, c, b), where every derivative is 0. A line
        through N and another point Q has f(sN + tQ) = s^2 f(N) + t^2 f(Q),
        so it holds one point of the conic, found by one square root."""
        a, b, c, d, e, f = self._c
        return [e, c, b]

    def is_smooth(self):
        """Is the conic smooth (over the algebraic closure)?

        EXAMPLES::

            sage: Conic(GF(2), [0, 1, 1, 1, 1, 1]).is_smooth(), Conic(GF(2), [1, 1, 0, 1, 1, 1]).is_smooth()
            (True, False)
        """
        if self._char2:
            N = self._nucleus()
            return any(N) and bool(self._value(N))
        return bool(self.determinant())

    def _singular(self):
        """The coordinates of a singular point in the field, or None."""
        K = self._field
        if not self._char2:
            ker = _kernel(self._symmetric(), 3, K(1))
            return ker[0] if ker else None
        N = self._nucleus()
        if any(N):
            return None if self._value(N) else N
        # a double line, over the closure: its points are the zeros of a x^2 + d y^2 + f z^2
        if not _is_finite(K):
            raise NotImplementedError("singular points of a conic without mixed terms over %r" % K)
        return _kernel([[_root2(self._c[i]) for i in (0, 3, 5)]], 3, K(1))[0]

    def has_singular_point(self, point=False):
        """Has the conic a singular point in its field?

        EXAMPLES::

            sage: Conic(GF(2), [1, 1, 0, 1, 1, 1]).has_singular_point(point=True)
            (True, (1 : 0 : 1))
        """
        v = self._singular()
        if point:
            return v is not None, None if v is None else ConicPoint(self, v)
        return v is not None

    def singular_point(self):
        """A singular point; ValueError if there's none.

        EXAMPLES::

            sage: Conic(QQ, [12, 3, -13, -9, -6, 3]).singular_point()
            (4/7 : -5/21 : 1)
        """
        v = self._singular()
        if v is None:
            raise ValueError("there is no singular point to give: %s is smooth everywhere" % self)
        return ConicPoint(self, v)

    # -- points

    def _point(self, v, check=True):
        """The point with 2 (affine) or 3 coordinates v."""
        if isinstance(v, ConicPoint) and v._conic is self:
            return v
        K = self._field
        try:
            v = [K(x) for x in v]
        except TypeError:
            raise TypeError("%s are not the coordinates of a point over %r" % (v, K)) from None
        if len(v) == 2:
            v.append(K(1))
        if len(v) != 3 or not any(v):
            raise ValueError("%s are not the coordinates of a point of the plane" % (v,))
        if check and self._value(v):
            raise TypeError("%s isn't on %s: putting these coordinates into its equation doesn't give 0" % (v, self))
        return ConicPoint(self, v)

    def __call__(self, *v):
        return self._point(v[0] if len(v) == 1 else v)

    def point(self, v, check=True):
        """The point with the coordinates v, kept for rational_point() if none is yet.

        EXAMPLES::

            sage: Conic(QQ, [-1, 2, 7, 7, 9, -2]).point([1, -1, 1])
            (1 : -1 : 1)
        """
        P = self._point(v, check)
        if self._cached is None and not self._value(list(P)):
            self._cached = P
        return P

    def cache_point(self, p):
        """Keep the point p for rational_point() and parametrization().

        EXAMPLES::

            sage: C = Conic(QQ, [-1, 2, 7, 7, 9, -2]); C.cache_point([1, -1, 1]); C.rational_point()
            (1 : -1 : 1)
        """
        self._cached = self._point(p)

    def _find(self):
        """The coordinates of a point of a smooth conic, or None if it has none."""
        raise NotImplementedError("rational points of conics over %r" % self._field)

    def _rational(self, read_cache=True):
        if self._cached is None or not read_cache:
            v = self._singular()
            v = self._find() if v is None else v
            if v is None:
                return None
            self._cached = self._point(v)  # (with the equation checked)
        return self._cached

    def has_rational_point(self, point=False, algorithm='default', read_cache=True):
        """Has the conic a point over its field? With point=True, the pair of the answer and a point.

        EXAMPLES::

            sage: Conic(GF(7), [0, 5, 4, 5, 5, 6]).has_rational_point()
            True
        """
        _algorithm(algorithm)
        P = self._rational(read_cache)
        return (P is not None, P) if point else P is not None

    def rational_point(self, algorithm='default', read_cache=True):
        """A point over the field; ValueError if there's none.

        EXAMPLES::

            sage: C = Conic(QQ, [-1, 2, 7, 7, 9, -2]); C.rational_point() in C
            True
            sage: Conic(QQ, [11, 3, 11]).rational_point()
            Traceback (most recent call last):
            ...
            ValueError: no point of Projective Conic Curve over Rational Field defined by 11*x^2 + 3*y^2 + 11*z^2 has all its coordinates in Rational Field; over a suitable extension of degree 2 there is one
        """
        _algorithm(algorithm)
        P = self._rational(read_cache)
        if P is None:
            raise ValueError("no point of %s has all its coordinates in %s; over a suitable extension of degree 2 there is one" % (self, self._field))
        return P

    def random_rational_point(self, *args, **kwds):
        """A random point; the arguments go to the field's random_element.

        EXAMPLES::

            sage: C = Conic(GF(7), [0, 5, 4, 5, 5, 6]); C.random_rational_point() in C
            True
        """
        f, _ = self.parametrization()
        while True:
            v = [self._field.random_element(*args, **kwds) for _ in range(2)]
            if any(v):
                return f(v)

    # -- parametrization

    def _quadratics(self, P):
        """Three (r, s, t) for r U^2 + s UV + t V^2: the second point of the
        conic on the line through P and D = U e_j + V e_k, which is
        f(D) P - B(P, D) D, with B the polar form."""
        K = self._field
        i = next(i for i in range(3) if P[i])
        j, k = (n for n in range(3) if n != i)
        e = [[K(int(m == n)) for m in range(3)] for n in range(3)]
        fd = (self._value(e[j]), self._polar(e[j], e[k]), self._value(e[k]))
        bj, bk = self._polar(P, e[j]), self._polar(P, e[k])
        out = []
        for n in range(3):
            dj, dk = e[j][n], e[k][n]
            out.append((fd[0] * P[n] - bj * dj, fd[1] * P[n] - bj * dk - bk * dj, fd[2] * P[n] - bk * dk))
        return out

    def _default_quadratics(self):
        return self._quadratics(self.rational_point())

    def parametrization(self, point=None, morphism=True):
        """Maps from the projective line to the conic and back, or their
        polynomials (morphism=False).

        EXAMPLES::

            sage: f, g = Conic(QQ, [-1, 2, 7, 7, 9, -2]).parametrization(); f.domain()
            Projective Space of dimension 1 over Rational Field
            sage: C = Conic(QQ, [-1, 2, 7, 7, 9, -2]); p, q = C.parametrization(morphism=False)
            sage: C.defining_polynomial()(*p), len(q)
            (0, 2)
            sage: Conic(QQ, [12, 3, -13, -9, -6, 3]).parametrization()
            Traceback (most recent call last):
            ...
            ValueError: only a smooth conic can be parametrized here, and Projective Conic Curve over Rational Field defined by 12*x^2 + 3*x*y - 9*y^2 - 13*x*z - 6*y*z + 3*z^2 has a singular point
        """
        if not self.is_smooth():
            raise ValueError("only a smooth conic can be parametrized here, and %s has a singular point" % self)
        A = self._default_quadratics() if point is None else self._quadratics(self._point(point))
        # A (U^2, UV, V^2)^t = (x, y, z)^t, so its inverse gives (U : V) twice, as (U^2 : UV) and as (UV : V^2):
        # no point of the conic has U^2 = UV = V^2 = 0
        L = _MPolyRing(self._field, 2, list(self.variable_names()[:2]))
        u, v = L.gens()
        there = [r * u ** 2 + s * u * v + t * v ** 2 for r, s, t in A]
        if self._f(*there):
            raise ArithmeticError("a parametrization isn't on its conic (a bug)")
        back = self._linear(_inverse(A), None)._polys
        if not morphism:
            return there, list(back[:2])
        line = _ProjectiveSpace._from_ring(L)
        return ConicMorphism(line, self, there), ConicMorphism(self, line, back[:2], back[1:])


class _RationalConic(_Conic):
    """A conic over QQ."""

    _standard = None

    def _legendre(self):
        if self._standard is None:
            self._standard = _Legendre(self._symmetric())
        return self._standard

    def _find(self):
        return self._legendre().point()

    def _default_quadratics(self):
        # The point's own quadratics are reduced as [CR] Corollary 3.2 does, on the diagonal equation, where the
        # third form is definite
        P = self.rational_point()
        if self._standard is None:  # (a point was given: no need to factor the equation)
            return self._quadratics(P)
        E = self._standard
        v = _integral(_apply(_inverse(E.P), [Fraction(x) for x in P]))
        qs = _mul(E.P, _reduce_quadratics(_quadratics(E.q, v)))
        flat = _integral([x for r in qs for x in r])
        return [[_sa().QQ(x) for x in flat[3 * i:3 * i + 3]] for i in range(3)]

    def local_obstructions(self, finite=True, infinite=True, read_cache=True):
        """The places where the conic has no local point: primes, then -1 for
        the real numbers. For the primes the equation is factored.

        EXAMPLES::

            sage: Conic(QQ, [11, 3, 11]).local_obstructions(), Conic(QQ, [-1, 2, 7, 7, 9, -2]).local_obstructions()
            ([2, 3, 11, -1], [])
            sage: Conic(QQ, [-1, 9, 2, 4, -7, -9]).local_obstructions()
            [5, 13]
        """
        out = []
        if not self.is_smooth() or read_cache and self._cached is not None:
            return out
        if finite:
            out += [_sa().ZZ(p) for p in self._legendre().obstructions()]
        if infinite and not self._real():
            out.append(_sa().ZZ(-1))
        return out

    def _real(self):
        """Has a smooth conic real points? (This needs no factoring.)"""
        return len({x > 0 for x in self._diagonal()[0]}) == 2

    def is_locally_solvable(self, p):
        """Has the conic a point over QQ_p, or over the real numbers for p = -1, infinity or RR?

        EXAMPLES::

            sage: C = Conic(QQ, [6, -10, -7]); C.is_locally_solvable(3), C.is_locally_solvable(2), C.is_locally_solvable(-1)
            (False, True, True)
            sage: C.is_locally_solvable(infinity), C.is_locally_solvable(RR)
            (True, True)
        """
        if hasattr(p, "codomain"):
            p = p.codomain()
        real = p is _sa().RR or p is _sa().infinity or type(p).__name__ == "_RealField" or not isinstance(p, int) and p == _sa().infinity
        if not real:
            p = _sa().ZZ(p)
            if p != -1 and not _sa().is_prime(p):
                raise ValueError("p must be a prime, -1, infinity or a real field, not %s" % p)
        if not self.is_smooth():
            return True
        if real or p == -1:
            return self._real()
        # no factoring: the diagonal form times -c is (cz)^2 = -ac x^2 - bc y^2
        a, b, c = self._diagonal()[0]
        return _sa().hilbert_symbol(-a * c, -b * c, p) == 1

    def has_rational_point(self, point=False, obstruction=False, algorithm='default', read_cache=True):
        """Has the conic a rational point? With point=True or obstruction=True
        the answer comes with a point, or with a place that forbids one: -1
        for the real numbers, or a prime.

        EXAMPLES::

            sage: Conic(QQ, [6, -10, -7]).has_rational_point(obstruction=True)
            (False, 3)
            sage: Conic(QQ, [6, -10, -7]).has_rational_point(point=True)[0]
            False
            sage: Conic(QQ, [-1, 2, 7, 7, 9, -2]).has_rational_point()
            True
        """
        _algorithm(algorithm)
        if self._cached is not None and read_cache or not self.is_smooth():
            bad = None
        elif not self._real():
            bad = _sa().ZZ(-1)
        else:
            bad = next(map(_sa().ZZ, self._legendre().obstructions()), None)
        if not (point or obstruction):
            return bad is None
        if bad is not None:
            return False, bad
        return True, self._rational(read_cache) if point else None


class _FiniteFieldConic(_Conic):
    """A conic over a finite field: it always has points."""

    def _find(self):
        K = self._field
        if self._char2:
            N = self._nucleus()
            n = next(i for i in range(3) if N[i])
            Q = [K(int(i == (n + 1) % 3)) for i in range(3)]
            s = _root2(self._value(Q) / self._value(N))
            return [s * x + y for x, y in zip(N, Q)]
        a, b, c, d, e, f = self._c
        if not a:
            return [K(1), K(0), K(0)]
        # The q + 1 lines through (1 : 0 : 0), which isn't on the conic, hold its q + 1 points, 2 at most on each. So
        # (q + 1)/2 lines or more have one, and all but one of these lines are y = const, z = 1: a random one of
        # them does with a chance of (q - 1)/2q or more. There x = (-B + sqrt(B^2 - 4 a C)) / 2a.
        while True:
            y = K.random_element()
            B, C = b * y + c, d * y * y + e * y + f
            D = B * B - K(4) * a * C
            if D.is_square():
                return [(K(D.sqrt(extend=False)) - B) / (a + a), y, K(1)]

    def count_points(self, n):
        """The numbers of points over the extensions of degree 1, ..., n.

        EXAMPLES::

            sage: Conic(GF(2), [0, 1, 1, 1, 1, 1]).count_points(3)
            [3, 5, 9]
        """
        n = int(n)
        if n < 1:
            raise ValueError("n must be a positive integer")
        q = _sa().ZZ(self._field.order())
        split = self._split()
        if split is None:
            return [q ** k + 1 for k in range(1, n + 1)]
        # (two lines, each the other's conjugate unless split)
        return [2 * q ** k + 1 if split or k % 2 == 0 else _sa().ZZ(1) for k in range(1, n + 1)]

    def _split(self):
        """None for a smooth conic or a double line; for two lines, are they over the field itself?"""
        if self.is_smooth():
            return None
        K = self._field
        if not self._char2:
            d = [x for x in self._diagonal()[0] if x]
            return None if len(d) == 1 else bool((-d[0] * d[1]).is_square())
        N = self._nucleus()
        n = next((i for i in range(3) if N[i]), None)
        if n is None:
            return None
        # on the line where coordinate n is 0: A s^2 + N_n s t + C t^2, which splits if the trace of A C / N_n^2 is 0
        A, C = (self._c[_PLACES[i, i]] for i in range(3) if i != n)
        x = t = A * C / (N[n] * N[n])
        for _ in range(int(K.degree()) - 1):
            x = x * x
            t += x
        return not t


# -------------------------------------------------------------------- making a conic

def _algorithm(name):
    if name == "magma":
        raise NotImplementedError("Magma isn't part of Sagebrush")
    if name not in ("default", "qfsolve", "rnfisnorm", "local"):
        raise ValueError("Unknown algorithm: %s" % name)


def _is_finite(K):
    return bool(getattr(K, "is_finite", lambda: False)())


def _root2(x):
    """The square root in a finite field of characteristic 2: x^(q/2)."""
    return x ** (int(x.parent().order()) // 2)


def _plane_ring(K, names):
    from _sage_poly import ring_names
    return _MPolyRing(K, 3, ring_names("x,y,z" if names is None else names, 3))


def _make(ring, coefficients):
    K = ring.base_ring()
    kind = _RationalConic if K is _sa().QQ else _FiniteFieldConic if _is_finite(K) else _Conic
    return kind(ring, coefficients)


def _field_of(K):
    """The fraction field of a ring."""
    if K is _sa().ZZ or K is int:
        return _sa().QQ
    if K.is_field():
        return K
    try:
        return K.fraction_field()
    except (AttributeError, NotImplementedError, TypeError):
        raise TypeError("the base ring of a conic must be a field or have a fraction field, not %r" % (K,)) from None


def _common_field(entries):
    z = _sa().ZZ(0)
    for x in entries:
        z = z + (x - x)
    return _field_of(_sa().parent(z))


def _through(K, points, unique):
    """The coefficients of the conic through five points, their first 1."""
    rows, vs = [], []
    for p in points:
        v = [K(x) for x in p]
        if len(v) == 2:
            v.append(K(1))
        if len(v) != 3 or not any(v):
            raise ValueError("%s are not the coordinates of a point of the plane" % (p,))
        vs.append(v)
        rows.append([v[i] * v[j] for i, j in _PLACES])
    ker = _kernel(rows, 6, K(1))
    if unique and len(ker) > 1:
        raise ValueError("these points don't single out one conic, because several pass through all of them: %s; choose five different points, no four of them on one line" % (points,))
    k = next(x for x in ker[0] if x)
    return [x / k for x in ker[0]], vs[0]


def Conic(base_field, F=None, names=None, unique=True):
    """The plane conic given by F: a polynomial of degree 2 in 2 variables or
    homogeneous in 3, a 3 by 3 matrix or a quadratic form, a list of the 3
    coefficients of x^2, y^2, z^2 or of all 6 (x^2, xy, xz, y^2, yz, z^2),
    or five points it goes through. Conic(F, names) finds the field itself.

    EXAMPLES::

        sage: C = Conic([9, -5, -9]); C
        Projective Conic Curve over Rational Field defined by 9*x^2 - 5*y^2 - 9*z^2
        sage: Conic(QQ, [-1, 2, 7, 7, 9, -2])
        Projective Conic Curve over Rational Field defined by -x^2 + 2*x*y + 7*y^2 + 7*x*z + 9*y*z - 2*z^2
        sage: C = Conic([[-5, 1], [-3, -2], [0, 0], [0, -5], [4, -1]]); C, C.rational_point()
        (Projective Conic Curve over Rational Field defined by x^2 + 142/29*x*y + 115/29*y^2 + 141/29*x*z + 575/29*y*z, (-5 : 1 : 1))
        sage: R.<u,v> = QQ[]; Conic(7*u^2 - 5*u*v + 5*u + 2*v^2 - 9*v + 2)
        Projective Conic Curve over Rational Field defined by 7*u^2 - 5*u*v + 2*v^2 + 5*u*z - 9*v*z + 2*z^2
    """
    # (what F can be is told from a ring by its being a list, a polynomial, a matrix or a form)
    if isinstance(base_field, (list, tuple, MPolynomial)) or hasattr(base_field, "nrows") or \
            type(base_field).__name__ == "QuadraticForm":
        if names is None:
            names = F
        elif F is not None:
            raise TypeError("Conic(F, names) takes no third argument but unique")
        F, K = base_field, None
    else:
        K = _field_or_error(base_field)
        if F is None:
            raise TypeError("Conic(base_field, F) needs the equation F")
    if isinstance(F, MPolynomial):
        R = F.parent()
        n = R.ngens()
        K = K or _field_of(R.base_ring())
        if n not in (2, 3) or not F or F.degree() > 2 or n == 3 and not (F.is_homogeneous() and F.degree() == 2):
            raise TypeError("can't read a conic from %s: give a polynomial in 2 variables of degree at most 2, or one in 3 variables whose terms all have degree 2" % F)
        if names is None:
            names = list(R.variable_names())
            if n == 2:
                names.append(next(x for x in ("z", "h", "z0", "h0") if x not in names))
        c = dict.fromkeys(_EXPONENTS, K(0))
        for e, x in F.dict().items():
            e = tuple(int(i) for i in e)
            c[e if n == 3 else e + (2 - sum(e),)] = K(x)
        return _make(_plane_ring(K, names), [c[e] for e in _EXPONENTS])
    if type(F).__name__ == "QuadraticForm":
        if F._n != 3:
            raise TypeError("a conic needs a quadratic form in 3 variables")
        K = K or _field_of(F._ring)
        c = [F._coeffs[k] for k in _PLACES]
        return _make(_plane_ring(K, names), c)
    if hasattr(F, "nrows"):
        if F.nrows() != 3 or F.ncols() != 3:
            raise TypeError("a conic needs a 3 by 3 matrix")
        K = K or _field_of(F.base_ring())
        return _make(_plane_ring(K, names), [K(F[i, j]) if i == j else K(F[i, j]) + K(F[j, i]) for i, j in _PLACES])
    if not isinstance(F, (list, tuple)):
        raise TypeError("don't know how to make a conic from %r: give a polynomial, a matrix, a quadratic form, or a list of coefficients or points" % (F,))
    F = list(F)
    if len(F) == 5:
        K = K or _common_field([x for p in F for x in p])
        c, v = _through(K, F, unique)
        C = _make(_plane_ring(K, names), c)
        C.point(v)
        return C
    if len(F) not in (3, 6):
        raise TypeError("a list for a conic has 3 or 6 coefficients, or 5 points, and this one has %d entries: %s" % (len(F), F))
    K = K or _common_field(F)
    F = [K(x) for x in F]
    if len(F) == 3:
        F = [F[0], K(0), K(0), F[1], K(0), F[2]]
    return _make(_plane_ring(K, names), F)


def _field_or_error(K):
    if K is _sa().ZZ or not getattr(K, "is_field", lambda: False)():
        raise TypeError("the base of a conic must be a field, not %r" % (K,))
    return K
