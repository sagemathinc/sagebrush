"""Isomorphisms, twists and Frobenius of elliptic curves over finite fields.

From Silverman, The Arithmetic of Elliptic Curves: an isomorphism of
Weierstrass equations is x = u^2 X + r, y = u^3 Y + s u^2 X + t (III.1,
table 3.1); its u, r, s, t solve the equations of that table, one unknown
after the other, in characteristic 2 and 3 as in appendix A.
"""

from fractions import Fraction


def _sa():
    import sage_all
    return sage_all


def _is_curve(E):
    from _sage_ec_ff import _FieldCurve, EllipticCurve_finite_field
    from _sage_modular import EllipticCurve_rational_field
    return isinstance(E, (EllipticCurve_finite_field, _FieldCurve, EllipticCurve_rational_field)) or hasattr(E, "a_invariants")


def _is_finite_curve(E):
    from _sage_ec_ff import _ExtensionCurve, EllipticCurve_finite_field
    return isinstance(E, (EllipticCurve_finite_field, _ExtensionCurve))


def _new_curve(R, a):
    from _sage_ec_ff import elliptic_curve
    return elliptic_curve(R, a)


def _roots(R, coeffs):
    """The different roots in the field R (GF(q), or Z/p) of the polynomial with these coefficients, constant first."""
    sa = _sa()
    p = int(R.characteristic())
    F = sa.GF(p) if int(R.order()) == p else R
    f = sa.PolynomialRing(F, "X")([F(c) for c in coeffs])
    return [R(r) for r, _ in f.roots()]


def _is_square(R, c):
    q = int(R.order())
    return q % 2 == 0 or not c or c ** ((q - 1) // 2) == 1


def _nonsquare(R):
    for c in R:
        if not _is_square(R, c):
            return c


def _digits(R, c):
    """The place of c among the elements of R: 0 <= c < p, or the coefficients of the generator's powers, the highest first."""
    p = int(R.characteristic())
    if int(R.order()) == p:
        return (int(c),)
    v = [int(t) for t in c.polynomial().list()]
    return tuple(reversed(v + [0] * (int(R.degree()) - len(v))))


def _transformations(R, a, b):
    """All (u, r, s, t) over the finite field R that turn the equation a into b (table 3.1)."""
    from _sage_ec import _b, _c
    a, b = [R(c) for c in a], [R(c) for c in b]
    a1, a2, a3, a4, a6 = a
    A1, A2, A3, A4, A6 = b
    p = int(R.characteristic())
    zero, one = R(0), R(1)
    found = []
    if p == 2:
        if bool(a1) != bool(A1):
            return []
        if a1:
            u = a1 / A1
            r = (A3 * u ** 3 + a3) / a1
            for s in _roots(R, [A2 * u ** 2 + a2 + r, a1, one]):
                found.append((u, r, s, (A4 * u ** 4 + a4 + s * a3 + r ** 2) / a1 + r * s))
        else:
            for u in _roots(R, [a3 / A3, zero, zero, one]):
                e = A2 * u ** 2 + a2
                for s in _roots(R, [e ** 2 + a4 + A4 * u ** 4, a3, zero, zero, one]):
                    r = e + s ** 2
                    for t in _roots(R, [a6 + r * a4 + r ** 2 * a2 + r ** 3 + A6 * u ** 6, a3, one]):
                        found.append((u, r, s, t))
    else:
        b2, b4, b6, _ = (R(c) for c in _b(a))
        B2, B4, B6, _ = (R(c) for c in _b(b))
        pairs = []
        if p == 3:
            if bool(b2) != bool(B2):
                return []
            if b2:
                for u in _roots(R, [-b2 / B2, zero, one]):
                    pairs.append((u, (u ** 4 * B4 - b4) / b2))
            else:
                for u in _roots(R, [-b4 / B4, zero, zero, zero, one]):
                    pairs += [(u, r) for r in _roots(R, [b6 - u ** 6 * B6, 2 * b4, zero, one])]
        else:
            c4, c6 = (R(c) for c in _c(a))
            C4, C6 = (R(c) for c in _c(b))
            if bool(c4) != bool(C4) or bool(c6) != bool(C6):
                return []
            if not c4:
                us = _roots(R, [-c6 / C6] + [zero] * 5 + [one])
            elif not c6:
                us = _roots(R, [-c4 / C4] + [zero] * 3 + [one])
            else:
                us = _roots(R, [-(c6 / C6) / (c4 / C4), zero, one])
            pairs = [(u, (u ** 2 * B2 - b2) / 12) for u in us]
        for u, r in pairs:
            s = (u * A1 - a1) / 2
            found.append((u, r, s, (u ** 3 * A3 - a3 - r * a1) / 2))
    found = [v for v in found if _changed(R, a, v) == b]
    # (u and -u together, by the smaller of the two)
    return sorted(found, key=lambda v: (min(_digits(R, v[0]), _digits(R, -v[0])),) + tuple(_digits(R, v[k]) for k in (1, 0, 2, 3)))


def _changed(R, a, urst):
    """The equation in X and Y (table 3.1)."""
    a1, a2, a3, a4, a6 = a
    u, r, s, t = urst
    new = (a1 + 2 * s, a2 - s * a1 + 3 * r - s * s, a3 + r * a1 + 2 * t,
           a4 - s * a3 + 2 * r * a2 - (t + r * s) * a1 + 3 * r * r - 2 * s * t,
           a6 + r * a4 + r * r * a2 + r ** 3 - t * a3 - t * t - r * t * a1)
    return [R(c / u ** i) for c, i in zip(new, (1, 2, 3, 4, 6))]


class WeierstrassIsomorphism:
    """The isomorphism (x, y) -> (X, Y), x = u^2 X + r, y = u^3 Y + s u^2 X + t, of two equations over a finite field.

    EXAMPLES::

        sage: E = EllipticCurve(GF(37), [0, 2]); f = E.automorphisms()[2]; f
        Elliptic-curve endomorphism of Elliptic Curve defined by y^2 = x^3 + 2 over Finite Field of size 37
          Via:  (u,r,s,t) = (10, 0, 0, 0)
        sage: f.order(), (f * f * f).is_identity(), (~f).tuple(), f.degree()
        (3, True, (26, 0, 0, 0), 1)
        sage: P = E.points()[1]; f(P) in E, (~f)(f(P)) == P, f(2*P) == 2*f(P)
        (True, True, True)
    """

    def __init__(self, E, F, urst, R=None):
        self._E, self._F = E, F
        self._field = R or F.base_ring()
        self._urst = tuple(self._field(c) for c in urst)

    def domain(self):
        return self._E

    def codomain(self):
        return self._F

    def tuple(self):
        return self._urst

    u = property(lambda self: self._urst[0])
    r = property(lambda self: self._urst[1])
    s = property(lambda self: self._urst[2])
    t = property(lambda self: self._urst[3])

    def degree(self):
        return _sa().Integer(1)

    def is_identity(self):
        return self._E == self._F and self._urst == (1, 0, 0, 0)

    def order(self):
        """The order of an automorphism: 1, 2, 3, 4 or 6."""
        if self._E != self._F:
            raise ValueError("the domain is different from the codomain")
        n, f = 1, self
        while not f.is_identity():
            n, f = n + 1, f * self
        return _sa().Integer(n)

    def rational_maps(self):
        """X and Y as polynomials in x and y.

        EXAMPLES::

            sage: E = EllipticCurve(GF(37), [1, 2, 3, 4, 5]); (-E.automorphisms()[0]).rational_maps()
            (x, -x - y - 3)
        """
        x, y = _sa().PolynomialRing(self._field, "x,y").gens()
        u, r, s, t = self._urst
        return (x - r) / u ** 2, (y - s * (x - r) - t) / u ** 3

    def __call__(self, P):
        if not hasattr(P, "curve") or P.curve() != self._E:
            try:
                P = self._E(P)
            except (TypeError, ValueError):
                raise TypeError("%s fails to convert into the map's domain %s, but a `pushforward` method is not properly implemented"
                                % (P, self._E)) from None
        if P.is_zero():
            return self._F.zero()
        K = self._field
        u, r, s, t = self._urst
        x, y = (K(c) for c in P.xy())
        return self._F(*((x - r) / u ** 2, (y - s * (x - r) - t) / u ** 3))

    def __mul__(self, other):
        """self after other."""
        if not isinstance(other, WeierstrassIsomorphism):
            return NotImplemented
        if other._F != self._E:
            raise TypeError("the domain of the first isomorphism is not the codomain of the second")
        K = self._field
        u, r, s, t = (K(c) for c in other._urst)
        v, r1, s1, t1 = self._urst
        # (x = u^2 X + r and X = v^2 X1 + r1 put together)
        return WeierstrassIsomorphism(other._E, self._F, (u * v, u ** 2 * r1 + r, u * s1 + s, u ** 3 * t1 + s * u ** 2 * r1 + t), K)

    def __invert__(self):
        if self._E.base_ring() != self._field:
            raise ValueError("no inverse: the first curve is over a smaller field than the second")
        u, r, s, t = self._urst
        return WeierstrassIsomorphism(self._F, self._E, (1 / u, -r / u ** 2, -s / u, (r * s - t) / u ** 3), self._field)

    def __neg__(self):
        u, r, s, t = self._urst
        a1, _, a3, _, _ = (self._field(c) for c in self._E.a_invariants())
        return WeierstrassIsomorphism(self._E, self._F, (-u, r, -s - a1, -t - a3 - a1 * r), self._field)

    def __eq__(self, other):
        return (isinstance(other, WeierstrassIsomorphism) and self._E == other._E and self._F == other._F
                and self._urst == other._urst)

    def __ne__(self, other):
        return not self == other

    def __hash__(self):
        return hash((self._E, self._F, self._urst))

    def __repr__(self):
        via = "\n  Via:  (u,r,s,t) = (%s)" % ", ".join(map(repr, self._urst))
        if self._E == self._F:
            return "Elliptic-curve endomorphism of %r%s" % (self._E, via)
        return "Elliptic-curve morphism:\n  From: %r\n  To:   %r%s" % (self._E, self._F, via)


def _over(E, F, field):
    """E and F over the field, or over the larger of their fields; None where there is no such field."""
    R, S = E.base_ring(), F.base_ring()
    if field is not None:
        return E.change_ring(field), F.change_ring(field)
    if R == S:
        return E, F
    if S.has_coerce_map_from(R):
        return E.change_ring(S), F
    if R.has_coerce_map_from(S):
        return E, F.change_ring(R)
    return None


class FiniteCurveMethods:
    """What a first course asks of a curve over a finite field."""

    def isomorphisms(self, other, field=None):
        """All isomorphisms from this curve to ``other``, over their field or over ``field``.

        EXAMPLES::

            sage: E = EllipticCurve(GF(37), [1, 2, 3, 4, 5]); F = E.short_weierstrass_model()
            sage: [f.tuple() for f in E.isomorphisms(F)], E.isomorphisms(E.quadratic_twist())
            ([(6, 27, 18, 22), (31, 27, 18, 22)], [])

        From a curve over a larger field to one over a smaller field, ``field`` says over which::

            sage: E = EllipticCurve(GF(5), [1, 1]); F = E.change_ring(GF(25, 'a'))
            sage: len(E.isomorphisms(F)), len(F.isomorphisms(E, field=GF(25, 'a')))
            (2, 2)
            sage: F.isomorphisms(E)
            Traceback (most recent call last):
            ...
            ValueError: the second curve is over a smaller field: give the field, for example field=Finite Field in a of size 5^2
        """
        if not _is_finite_curve(other):
            raise ValueError("the second argument must be an elliptic curve over a finite field")
        pair = _over(self, other, field)
        if pair is None:
            return []
        E, F = pair
        R = E.base_ring()
        if field is not None:
            return [WeierstrassIsomorphism(E, F, v, R) for v in _transformations(R, E._a, F._a)]
        if F.base_ring() != other.base_ring():
            raise ValueError("the second curve is over a smaller field: give the field, for example field=%s" % (R,))
        return [WeierstrassIsomorphism(self, other, v, R) for v in _transformations(R, E._a, F._a)]

    def isomorphism_to(self, other):
        """An isomorphism from this curve to ``other``, or ValueError.  (Its negative is another one.)

        EXAMPLES::

            sage: E = EllipticCurve(GF(37), [1, 2, 3, 4, 5]); F = E.short_weierstrass_model()
            sage: f = E.isomorphism_to(F); f.codomain() == F, all(f(P) + f(Q) == f(P + Q) for P in E.points()[:5] for Q in E.points()[:9])
            (True, True)
            sage: E.isomorphism_to(E.quadratic_twist())
            Traceback (most recent call last):
            ...
            ValueError: elliptic curves not isomorphic
        """
        found = self.isomorphisms(other)
        if not found:
            raise ValueError("elliptic curves not isomorphic")
        return found[0]

    def automorphisms(self, field=None):
        """The automorphisms over the curve's field, or over ``field``.

        EXAMPLES::

            sage: [len(EllipticCurve(GF(q, 'a'), v).automorphisms()) for q, v in [(37, [1, 1]), (37, [1, 0]), (37, [0, 1]), (9, [2, 0]), (4, [0, 0, 1, 0, 0])]]
            [2, 4, 6, 12, 24]
        """
        E = self if field is None else self.change_ring(field)
        return [WeierstrassIsomorphism(E, E, v, E.base_ring()) for v in _transformations(E.base_ring(), E._a, E._a)]

    def is_isomorphic(self, other, field=None):
        """Whether the two curves are isomorphic over their common field, or over ``field``.

        EXAMPLES::

            sage: E = EllipticCurve(GF(37), [-2, 1]); F = E.quadratic_twist(); E.is_isomorphic(F), E.is_isomorphic(F, field=GF(37^2, 'a'))
            (False, True)
        """
        if not _is_finite_curve(other):
            return False
        if self == other:
            return True
        if field is None:
            if self.base_ring() != other.base_ring():
                return False
            E, F = self, other
        else:
            E, F = _over(self, other, field)
        return E.j_invariant() == F.j_invariant() and bool(_transformations(E.base_ring(), E._a, F._a))

    def change_weierstrass_model(self, *urst):
        """The curve in X and Y, x = u^2 X + r, y = u^3 Y + s u^2 X + t.

        EXAMPLES::

            sage: EllipticCurve(GF(37), [1, 2, 3, 4, 5]).change_weierstrass_model(2, 1, 3, 4)
            Elliptic Curve defined by y^2 + 22*x*y + 20*y = x^3 + 26*x^2 + 19*x + 2 over Finite Field of size 37

        Those left out are 0, and one in a larger field gives a curve over that field::

            sage: K = GF(25, 'a'); a = K.gen(); E = EllipticCurve(GF(5), [1, 1]); E.change_weierstrass_model(2) == E.change_weierstrass_model(2, 0, 0, 0)
            True
            sage: E.change_weierstrass_model(a).a_invariants(), E.change_weierstrass_model(K(1)).order()
            ((0, 0, 0, 3*a + 4, 3), 27)
        """
        if len(urst) == 1 and isinstance(urst[0], (tuple, list)):
            urst = tuple(urst[0])
        if not 0 < len(urst) < 5:
            raise ValueError("the change of variables is given by u, r, s and t")
        from _sage_ec_ff import common_ring
        from _sage_ff import FiniteFieldElement, IntegerMod
        R = self.base_ring()
        for c in urst:
            if not isinstance(c, (int, FiniteFieldElement, IntegerMod)):
                raise TypeError("u, r, s and t must be in a finite field of characteristic %s: %s is in %s" % (R.characteristic(), c, _sa().parent(c)))
        K = common_ring([R(1)] + list(urst))
        if K.characteristic() != R.characteristic():
            raise TypeError("no common field of %s and u, r, s and t" % (R,))
        a = [K(c) for c in self._a]
        R, urst = K, [K(c) for c in urst] + [K(0)] * (4 - len(urst))
        if not urst[0]:
            raise ValueError("u must be nonzero")
        return _new_curve(R, _changed(R, a, urst))

    def short_weierstrass_model(self, complete_cube=True):
        """y^2 = x^3 + A x + B, or with the square alone completed y^2 = x^3 + a x^2 + A x + B.

        EXAMPLES::

            sage: E = EllipticCurve(GF(37), [1, 2, 3, 4, 5]); E.short_weierstrass_model(), E.short_weierstrass_model(complete_cube=False)
            (Elliptic Curve defined by y^2 = x^3 + 20*x + 18 over Finite Field of size 37, Elliptic Curve defined by y^2 = x^3 + 9*x^2 + 14*x + 20 over Finite Field of size 37)
        """
        from _sage_ec import _b, _c
        R = self.base_ring()
        p = int(R.characteristic())
        a1, a2, a3, _, _ = self._a
        if p != 2:
            if not (a1 or a3 or complete_cube and a2):
                return self
            b2, b4, b6, _ = _b(self._a)
            if not complete_cube or not b2:
                return _new_curve(R, [R(0), R(b2), R(0), R(8 * b4), R(16 * b6)])
            if p != 3:
                c4, c6 = _c(self._a)
                return _new_curve(R, [R(0), R(0), R(0), R(-27 * c4), R(-54 * c6)])
        raise ValueError("short_weierstrass_model(): no short model for %s (characteristic is %d)" % (self, p))

    def quadratic_twist(self, D=None):
        """The quadratic twist by D: isomorphic to this curve over the field of the square root of D (in characteristic
        2, of a root of T^2 + T + D).  Without D, a twist that is not isomorphic to this curve; in characteristic 2 with
        j = 0 there may be none, and the twist by an element of trace 1 is given.

        EXAMPLES::

            sage: E = EllipticCurve(GF(37), [-2, 1]); E.quadratic_twist(2), E.order() + E.quadratic_twist().order() == 2*37 + 2
            (Elliptic Curve defined by y^2 = x^3 + 20*x + 31 over Finite Field of size 37, True)
            sage: p = 18446744073709551629; EllipticCurve(GF(p), [1, 1]).quadratic_twist().order()
            18446744081214686358
            sage: E = EllipticCurve(GF(8, 'c'), [1, 0, 0, 0, 1]); E.quadratic_twist(), E.trace_of_frobenius() + E.quadratic_twist().trace_of_frobenius()
            (Elliptic Curve defined by y^2 + x*y = x^3 + x^2 + 1 over Finite Field in c of size 2^3, 0)
            sage: E = EllipticCurve(GF(7), [1, 0]); E.quadratic_twist()  # the twist by -1 is E again
            Elliptic Curve defined by y^2 = x^3 + 6*x over Finite Field of size 7
        """
        R = self.base_ring()
        sa = _sa()
        given = D is not None
        if given:
            if isinstance(D, Fraction) or isinstance(D, sa.Rational):
                D = R(int(D.numerator)) / R(int(D.denominator)) if not callable(D.numerator) else R(int(D.numerator())) / R(int(D.denominator()))
            else:
                try:
                    D = R(D)
                except (TypeError, ValueError):
                    raise ValueError("twisting parameter D must be in the base field.") from None
        a1, a2, a3, a4, a6 = self._a
        if int(R.characteristic()) == 2:
            if not given:
                D = R(1) if _trace(R, R(1)) else next(c for c in R if _trace(R, c))
            return _new_curve(R, [a1, a2 + D * a1 ** 2, a3, a4, a6 + D * a3 ** 2])
        if given and not D:
            raise ValueError("twisting parameter D must be nonzero when characteristic is not 2")
        from _sage_ec import _b
        b2, b4, b6, _ = (R(c) for c in _b(self._a))
        A, B, C = b2, 8 * b4, 16 * b6
        if not given:
            D = _nonsquare(R)
        F = _new_curve(R, [R(0), D * A, R(0), D ** 2 * B, D ** 3 * C])
        if given or not self.is_isomorphic(F):
            return F
        # (then j = 1728, and -1 is no square: with the root r of the cubic at 0 the curve is y^2 = x^3 + c x, and
        # y^2 = x^3 - c x is its other twist, over the field of the square root of -1)
        A, B, C = b2 / 4, b4 / 2, b6 / 4
        r = _roots(R, [C, B, A, R(1)])[0]
        return _new_curve(R, [R(0), R(0), R(0), -(B + 2 * A * r + 3 * r ** 2), R(0)])

    def division_polynomial(self, m, x=None, two_torsion_multiplicity=2):
        """The m-th division polynomial, or its value at x.

        EXAMPLES::

            sage: E = EllipticCurve(GF(37), [-2, 1]); E.division_polynomial(3), E.division_polynomial(2), E.division_polynomial(3, x=2)
            (3*x^4 + 25*x^2 + 12*x + 33, 4*x^3 + 29*x + 4, 20)
            sage: E.division_polynomial(2, two_torsion_multiplicity=1)
            2*y
            sage: E.division_polynomial(2, x=E(0, 1), two_torsion_multiplicity=1)
            2
            sage: P = E.points()[5]; n = P.order(); n, n == 2 or E.division_polynomial(n, x=P[0]) == 0
            (32, True)
        """
        from _sage_ec_ff import EllipticCurvePoint_finite_field
        from _sage_ec_qq import division_polynomial
        n = _sa().ZZ(m)
        if n < -2 or n == 0:
            raise ValueError("n must be a positive integer (or -1 or -2)")
        if two_torsion_multiplicity not in (0, 1, 2):
            raise ValueError("two_torsion_multiplicity must be 0, 1, or 2")
        if isinstance(x, EllipticCurvePoint_finite_field):  # (x.xy() of the point at infinity: ZeroDivisionError)
            if two_torsion_multiplicity != 1:
                raise TypeError("the value at a point needs two_torsion_multiplicity=1, or x=P[0]")
            x = x.xy()
        return division_polynomial(self, m, x, two_torsion_multiplicity, R=self.base_ring())

    torsion_polynomial = division_polynomial

    def two_division_polynomial(self, x=None):
        return self.division_polynomial(2, x)

    def is_isogenous(self, other, field=None):
        """Whether the curves are isogenous over their common field, or over ``field``: as many points there (Tate).

        EXAMPLES::

            sage: E = EllipticCurve(GF(37), [-2, 1]); F = E.quadratic_twist(); E.is_isogenous(F), E.is_isogenous(F, field=GF(37^2, 'a'))
            (False, True)
        """
        if not _is_curve(other):
            raise ValueError("Second argument is not an Elliptic Curve.")
        if self == other:
            return True
        R, S = self.base_ring(), other.base_ring()
        if R.characteristic() != S.characteristic():
            raise ValueError("The base fields must have the same characteristic.")
        d, e = (1 if int(K.order()) == int(K.characteristic()) else int(K.degree()) for K in (R, S))
        if field is None:
            if d % e and e % d:
                raise ValueError("Curves have different base fields: use the field parameter.")
            n = max(d, e)
        else:
            if not hasattr(field, "characteristic") or field.characteristic() != R.characteristic() or not field.is_finite():
                raise ValueError("field must be a finite field of characteristic %s" % R.characteristic())
            n = 1 if int(field.order()) == int(field.characteristic()) else int(field.degree())
            if n % d or n % e:
                raise ValueError("Field must be an extension of the base fields of both curves")
        return self.order(extension_degree=n // d) == other.order(extension_degree=n // e)

    def frobenius(self):
        """The Frobenius endomorphism (x, y) -> (x^q, y^q) as a number: a root of T^2 - t T + q, or the integer t/2
        where t^2 = 4 q.

        EXAMPLES::

            sage: E = EllipticCurve(GF(37), [-2, 1]); pi = E.frobenius(); pi^2 - 6*pi + 37, pi.parent()
            (0, Order of conductor 4 generated by pi in Number Field in pi with defining polynomial x^2 - 6*x + 37)
            sage: EllipticCurve(GF(49, 'c'), [1, 0]).frobenius()
            -7
        """
        sa = _sa()
        t, q = int(self.trace_of_frobenius()), int(self.base_ring().order())
        if t * t == 4 * q:
            return sa.Integer(t // 2)
        O = self.frobenius_order()
        return O(O.number_field().gen())

    def frobenius_order(self):
        """The ring ZZ[pi] of the Frobenius endomorphism pi: ZZ where pi is an integer.

        EXAMPLES::

            sage: EllipticCurve(GF(37), [-2, 1]).frobenius_order(), EllipticCurve(GF(49, 'c'), [1, 0]).frobenius_order()
            (Order of conductor 4 generated by pi in Number Field in pi with defining polynomial x^2 - 6*x + 37, Integer Ring)
        """
        sa = _sa()
        t, q = int(self.trace_of_frobenius()), int(self.base_ring().order())
        if t * t == 4 * q:
            return sa.ZZ
        K = sa.NumberField(sa.PolynomialRing(sa.QQ, "x")([q, -t, 1]), "pi")
        return K.order(K.gen())

    def hasse_invariant(self):
        """The Hasse invariant of this equation: 0 for a supersingular curve.  For odd p the coefficient of x^(p-1) in
        f^((p-1)/2), y^2 = f(x) = x^3 + b2/4 x^2 + b4/2 x + b6/4 (Silverman V.4); for p = 2 it is a1.

        EXAMPLES::

            sage: EllipticCurve(GF(37), [-2, 1]).hasse_invariant(), EllipticCurve(GF(5), [0, 1]).hasse_invariant()
            (6, 0)
            sage: K = GF(37^2, 'a'); a = K.gen(); EllipticCurve(K, [a, 1]).hasse_invariant() == 20*a + 20
            True
        """
        from _sage_ec import _b
        R = self.base_ring()
        p = int(R.characteristic())
        if p == 2:
            return self._a[0]
        if int(R.order()) == p and p > 3:
            # (it is the trace mod p, Silverman V.4.1)
            return R(int(self.trace_of_frobenius()))
        b2, b4, b6, _ = (R(c) for c in _b(self._a))
        f = [b6 / 4, b4 / 2, b2 / 4, R(1)]
        n, k = (p - 1) // 2, p - 1
        if not f[0]:
            f, k = f[1:], k - n  # (f = x g)
        # h = f^n has f h' = n f' h: f0 k h_k = sum over i > 0 of (n i - (k - i)) f_i h_(k-i)
        h = [f[0] ** n]
        for j in range(1, k + 1):
            total = R(0)
            for i in range(1, min(j, len(f) - 1) + 1):
                total += (n * i - (j - i)) * f[i] * h[-i]
            h.append(total / (f[0] * j))
            if len(h) > 3:
                h.pop(0)
        return h[-1]

    def plot(self, *args, **kwds):
        """The affine points of a curve over GF(p), as dots.

        EXAMPLES::

            sage: EllipticCurve(GF(37), [-2, 1]).plot()
            Graphics object consisting of 1 graphics primitive
        """
        R = self.base_ring()
        if int(R.order()) != int(R.characteristic()):
            raise NotImplementedError("plot: the points over %s have no place in the plane" % (R,))
        dots = [tuple(int(c) for c in P.xy()) for P in self.points() if not P.is_zero()]
        return _sa().plot(_sa().points(dots, *args, **kwds))


def _trace(R, c):
    return R(c) if int(R.order()) == 2 else c.trace()
