"""Less used parts of the finite fields (lib/_sage_ff.py), loaded when they
are first asked for: named moduli, the Frobenius endomorphism, coercion maps
from ZZ and Z/n, the sections and lists of field embeddings, and embeddings
of fields whose modulus is not the Conway polynomial.

    sage: K.<a> = GF(4); K.frobenius_endomorphism()(a)
    a + 1
"""

import _sage_ff as _sff


# ---- moduli given by name

def named_modulus(p, n, name):
    """The coefficients (constant first) of the modulus Sage makes for the
    name: 'conway'; 'primitive' (the Conway polynomial, which is primitive;
    Sage's is a random one); 'random' (an irreducible one);
    'first_lexicographic' (the first irreducible one, the coefficients read
    as the digits of an integer in base p, the constant the lowest).

    EXAMPLES::

        sage: GF(9, 'a', modulus='conway').modulus(), GF(9, 'a', modulus='first_lexicographic').modulus()
        (x^2 + 2*x + 2, x^2 + 1)
        sage: GF(9, 'a', modulus='bogus')
        Traceback (most recent call last):
        ...
        ValueError: no such algorithm for finding an irreducible polynomial: bogus
    """
    if name in ("conway", "primitive"):
        return list(_sff._conway(p, n))
    if name == "random":
        import random as _random  # (on use: its import draws entropy)
    if n == 1 and name in ("random", "first_lexicographic"):
        return [_random.randrange(p) if name == "random" else 0, 1]
    if name == "random":
        while True:
            f = [_random.randrange(p) for _ in range(n)] + [1]
            if _sff._is_irreducible_poly(f, p, n):
                return f
    if name == "first_lexicographic":
        k = 1
        while True:
            f, t = [], k
            for _ in range(n):
                f.append(t % p)
                t //= p
            f.append(1)
            if f[0] and _sff._is_irreducible_poly(f, p, n):
                return f
            k += 1
    if name in ("minimal_weight", "adleman-lenstra", "ffprimroot"):
        raise NotImplementedError("the modulus %r is not available in sagebrush yet (give the polynomial)" % (name,))
    raise ValueError("no such algorithm for finding an irreducible polynomial: %s" % (name,))


# ---- the Frobenius endomorphism

class FrobeniusEndomorphism:
    """x |--> x^(p^k) on GF(p^n), 0 <= k < n.

    EXAMPLES::

        sage: K = GF(16); f = K.frobenius_endomorphism(); f
        Frobenius endomorphism z4 |--> z4^2 on Finite Field in z4 of size 2^4
        sage: f(K.gen()), f^2, (f^4).is_identity(), f.order()
        (z4^2, Frobenius endomorphism z4 |--> z4^(2^2) on Finite Field in z4 of size 2^4, True, 4)
        sage: any(f == g for g in Hom(K, K)), f.inverse() * f == f^0
        (True, True)
    """

    def __init__(self, K, k):
        self._K, self._k = K, k % _sff._ff_degree(K)

    def domain(self):
        return self._K

    codomain = domain

    def power(self):
        """k, for x |--> x^(p^k), 0 <= k < n."""
        return _sff._Integer(self._k)

    def order(self):
        """The order of this automorphism."""
        n = _sff._ff_degree(self._K)
        return _sff._Integer(n // _sff._m.gcd(n, self._k))

    def __call__(self, x):
        P = x.parent() if hasattr(x, "parent") else None
        if _sff._is_finite_field(P) and P is not self._K and not _sff._ff_embeds(P, self._K):
            raise TypeError("%r fails to convert into the map's domain %r" % (x, self._K))
        x = self._K(x)
        return x if self._k == 0 else x.frobenius(self._k)

    def im_gens(self):
        return [self(self._K.gen())]

    def is_identity(self):
        return self._k == 0

    def is_injective(self):
        return True

    is_surjective = is_injective

    def inverse(self):
        return FrobeniusEndomorphism(self._K, -self._k)

    __invert__ = inverse

    def __pow__(self, e):
        return FrobeniusEndomorphism(self._K, self._k * int(_sff._Integer(e)))

    def __mul__(self, other):
        """The composition (these automorphisms commute)."""
        if isinstance(other, FrobeniusEndomorphism) and other._K is self._K:
            return FrobeniusEndomorphism(self._K, self._k + other._k)
        return NotImplemented

    def fixed_field(self):
        """(F, embedding of F) for the field of the elements this map fixes."""
        # (a field of its own, with no coercion into this one, and the first embedding in Hom's order, as
        # Sage's, for the identity too)
        K, d = self._K, _sff._m.gcd(self._k, _sff._ff_degree(self._K)) or _sff._ff_degree(self._K)
        F = _sff.GF(_sff._ff_char(K)) if d == 1 else _sff.GF(_sff._ff_char(K) ** d, K._name + "_fixed")
        return F, _sff.Hom(F, K)[0]

    def __eq__(self, other):
        if isinstance(other, FrobeniusEndomorphism):
            return self._K is other._K and self._k == other._k
        if isinstance(other, _sff.FiniteFieldHomomorphism):
            return other._domain is self._K and other._codomain is self._K and other._img == self.im_gens()[0]
        return NotImplemented

    def __ne__(self, other):
        r = self.__eq__(other)
        return r if r is NotImplemented else not r

    def __hash__(self):
        # (as an equal FiniteFieldHomomorphism's)
        return hash((id(self._K), id(self._K)))

    def __repr__(self):
        if self._k == 0:
            return "Identity endomorphism of %r" % self._K
        a, p = self._K._name, self._K._p
        return "Frobenius endomorphism %s |--> %s^%s on %r" % (a, a, p if self._k == 1 else "(%d^%d)" % (p, self._k), self._K)


def frobenius_endomorphism(K, n=1):
    try:
        k = int(_sff._Integer(n))
    except (TypeError, ValueError):
        raise TypeError("n (=%s) is not an integer" % (n,))
    return FrobeniusEndomorphism(K, k)


# ---- coercion maps that are not maps of fields

class CoercionMap:
    """The coercion of ZZ, int or Z/mZ into a finite field or Z/nZ.

    EXAMPLES::

        sage: f = GF(4).coerce_map_from(ZZ); f
        Coercion map:
          From: Integer Ring
          To:   Finite Field in z2 of size 2^2
        sage: f(3)
        1
        sage: GF(4).coerce_map_from(QQ) is None
        True
    """

    def __init__(self, domain, codomain):
        self._domain, self._codomain = domain, codomain

    def domain(self):
        return self._domain

    def codomain(self):
        return self._codomain

    def __call__(self, x):
        # (int(3/2) is 1, as Sage's map from Python's int)
        D = self._domain
        return self._codomain(int(x) if D is int else D(x))

    def __eq__(self, other):
        return isinstance(other, CoercionMap) and self._domain == other._domain and self._codomain is other._codomain

    def __ne__(self, other):
        return not self == other

    def __hash__(self):
        return hash(("CoercionMap", id(self._codomain)))

    def __repr__(self):
        D, C = self._domain, self._codomain
        if D is int:
            return "Coercion map:\n  From: Set of Python objects of class 'int'\n  To:   %r" % C
        if isinstance(C, _sff.FiniteField_ext):
            if isinstance(D, _sff.IntegerModRing_):
                return "Ring morphism:\n  From: %r\n  To:   %r\n  Defn: 1 |--> 1" % (D, C)
            return "Coercion map:\n  From: %r\n  To:   %r" % (D, C)
        return "Natural morphism:\n  From: %r\n  To:   %r" % (D, C)


# ---- embeddings of any two finite fields

def roots_of_modulus(D, C):
    """The images in C of D's generator under the field embeddings D -> C
    (deg D | deg C), whatever the two moduli: the roots in C of D's modulus,
    in Hom's order (the integer representations of their negatives)."""
    R = _sff.PolynomialRing_ff(C, "x")
    r = R([C(c) for c in D._f]).roots()[0][0]
    out = [r]
    for _ in range(D._n - 1):
        out.append(out[-1] ** D._p)
    return sorted(out, key=lambda a: int((-a).to_integer()))


def subfield(K, m, name):
    """(F, its embedding) for the subfield F of degree m of a field K whose
    modulus is not the Conway polynomial: its generator is the power of K's
    that generates it (the norm down to F, as for Conway fields), with that
    element's own minimal polynomial as F's modulus, as Sage's.

    EXAMPLES::

        sage: K = GF(16, 'd', modulus=[1, 0, 0, 1, 1]); K.subfield(2, map=True)[1]
        Ring morphism:
          From: Finite Field in d2 of size 2^2
          To:   Finite Field in d of size 2^4
          Defn: d2 |--> d^3 + d + 1
    """
    p, n = K._p, K._n
    if m == n:
        return K, _sff._ff_coerce_map_from(K, K)
    if m == 1:
        P = K._prime_field
        return P, _sff.FiniteFieldHomomorphism(P, K, K(1))
    S, e = _sff._ffsub(), (K._q - 1) // (p ** m - 1)
    S.charge([S.WORK], 2 * e.bit_length() * S.mn(p, n), _sff._ff_bounded("a subfield", K, K))
    g = K.gen() ** e
    f = [int(c) for c in g.minpoly().list()]
    if len(f) == m + 1:
        F = _sff._restore_field(p, m, name, f, None)
        return F, _sff.FiniteFieldHomomorphism(F, K, g)
    # (that power lies in a smaller field: the Conway polynomial's)
    F = _sff.GF(p ** m, name)
    return F, _sff.Hom(F, K)[0]


class Section:
    """The section of an embedding f: F -> K, defined on f(F).

    EXAMPLES::

        sage: f = GF(16).coerce_map_from(GF(4)); s = f.section(); z = GF(16).gen()
        sage: s(z^5), s(1), f(s(z^10)) == z^10
        (z2, 1, True)
        sage: s(z)
        Traceback (most recent call last):
        ...
        ValueError: z4 is not in the image of Ring morphism:
          From: Finite Field in z2 of size 2^2
          To:   Finite Field in z4 of size 2^4
          Defn: z2 |--> z4^2 + z4
    """

    def __init__(self, f):
        self._f = f

    def domain(self):
        return self._f.codomain()

    def codomain(self):
        return self._f.domain()

    def __call__(self, y):
        F, K = self.codomain(), self.domain()
        y = K(y)
        x = preimage(self._f, y)
        if x is None:
            raise ValueError("%r is not in the image of %r" % (y, self._f))
        return x

    def __repr__(self):
        return "Section of %r" % self._f


def preimage(f, y):
    """The x with f(x) = y for the embedding f, or None: the coordinates of
    y in the basis 1, b, b^2, ... of f's image (b the generator's image), by
    elimination over GF(p)."""
    F, K = f.domain(), f.codomain()
    p, m = _sff._ff_char(F), _sff._ff_degree(F)
    if m == 1:
        v = _sff._ffsub().prime_value(y)
        return None if v is None else F(v)
    vec = lambda a: [int(c) for c in a.list()]
    cols, b = [K(1)], f.im_gens()[0]
    for _ in range(m - 1):
        cols.append(cols[-1] * b)
    # (one row per coordinate of K: the powers' coordinates, then y's)
    rows = [list(r) for r in zip(*[vec(c) for c in cols], vec(y))]
    for j in range(m):
        i = next(i for i in range(j, len(rows)) if rows[i][j])  # (the powers are independent)
        rows[j], rows[i] = rows[i], rows[j]
        inv = pow(rows[j][j], -1, p)
        rows[j] = [c * inv % p for c in rows[j]]
        for i, r in enumerate(rows):
            if i != j and r[j]:
                c = r[j]
                rows[i] = [(u - c * v) % p for u, v in zip(r, rows[j])]
    if any(r[m] for r in rows[m:]):
        return None
    return F._make([rows[j][m] for j in range(m)])
