"""Elliptic curves over number fields: the equation and its invariants, points
and the group law, changes of model, and reduction at a prime ideal.  Loaded
on first use.

The coefficients and coordinates are exact elements of the field.  References:
J. H. Silverman, The Arithmetic of Elliptic Curves (2nd edition), chapters III
(the equations) and VII (reduction); no other program's source was consulted.
"""

from _sage_ec_ff import (_ExtensionLaw, _FieldCurve, _is_other_point, _is_point, _is_ring, _one_argument, _point_data,
                         _zero_scalar, point_set)
from _sage_ecpoint import affine_point, points_over
from _sage_nf import NumberField_absolute, NumberFieldElement


def _sa():
    import sage_all
    return sage_all


def common_field(coefficients):
    """The number field in which the coefficients meet, or None when none of
    them is an element of a number field.

    EXAMPLES::

        sage: K.<i> = QuadraticField(-1); EllipticCurve([i, 1]).base_ring() == K
        True
        sage: EllipticCurve([i, CyclotomicField(8).gen()]).base_ring()
        Cyclotomic Field of order 8 and degree 4
        sage: K.<a> = QuadraticField(5); EllipticCurve([i, a])
        Traceback (most recent call last):
        ...
        TypeError: the coefficients have no common number field: give it first, as in EllipticCurve(K, [a4, a6])
    """
    fields = []
    for t in coefficients:
        if isinstance(t, NumberFieldElement) and t._K not in fields:
            fields.append(t._K)
    if not fields:
        return None
    for K in fields:
        if all(F == K or K.has_coerce_map_from(F) for F in fields):
            return K
    raise TypeError("the coefficients have no common number field: give it first, as in EllipticCurve(K, [a4, a6])")


def from_j(K, j):
    """A curve over K with the j-invariant j (Silverman, III.1.4(c)).

    EXAMPLES::

        sage: K.<i> = QuadraticField(-1)
        sage: [EllipticCurve(j=K(t)).j_invariant() for t in (0, 1728, i, 1/(2+i))]
        [0, 1728, i, -1/5*i + 2/5]
    """
    j = K(j)
    if not j:
        return EllipticCurve_number_field(K, (0, 0, 0, 0, 1))
    d = j - 1728
    if not d:
        return EllipticCurve_number_field(K, (0, 0, 0, 1, 0))
    return EllipticCurve_number_field(K, (0, 0, 0, -3*j*d, -2*j*d*d))


class _Law(_ExtensionLaw):
    """The affine group law over K: a point is (x, y) or None."""

    def __init__(self, E):
        self.F, self.a = E._R, E._a

    def ys(self, x):
        """The y in K with (x, y) on the curve: with h = a1 x + a3 and the
        right-hand side f they are (-h +- sqrt(h^2 + 4f)) / 2."""
        a1, a2, a3, a4, a6 = self.a
        h = a1*x + a3
        d = h*h + 4*(((x + a2)*x + a4)*x + a6)
        if not d:
            return [-h/2]
        if not d.is_square():
            return []
        r = self.F(d.sqrt())
        return [(-h - r)/2, (-h + r)/2]


class EllipticCurve_number_field(_FieldCurve):
    """An elliptic curve over a number field K.

    EXAMPLES::

        sage: K.<i> = QuadraticField(-1)
        sage: E = EllipticCurve(K, [0, 0, 0, i, 1]); E
        Elliptic Curve defined by y^2 = x^3 + i*x + 1 over Number Field in i with defining polynomial x^2 + 1 with i = 1*I
        sage: E.discriminant(), E.j_invariant()
        (64*i - 432, -186624/745*i + 27648/745)
        sage: EllipticCurve(K, [i, 1/2, 0, 1+i, 3]).a_invariants()
        (i, 1/2, 0, i + 1, 3)
        sage: EllipticCurve(K, [0, 0])
        Traceback (most recent call last):
        ...
        ArithmeticError: y^2 = x^3 defines a singular curve
    """

    def __init__(self, K, a):
        super().__init__(K, a)
        self._law = _Law(self)

    def __reduce__(self):
        return (EllipticCurve_number_field, (self._R, self._a))

    # ---- other models and other fields
    def change_ring(self, R):
        """The curve with its coefficients mapped into R: another number field
        with a natural map from this one, or the residue field of a prime
        ideal.

        EXAMPLES::

            sage: K.<i> = QuadraticField(-1); E = EllipticCurve(K, [i, 1])
            sage: E.change_ring(CyclotomicField(8, 'z')).a4()
            z^2
            sage: E.change_ring(K.prime_above(3).residue_field()).order()
            13
            sage: E.change_ring(QuadraticField(5))
            Traceback (most recent call last):
            ...
            TypeError: no natural map from Number Field in i with defining polynomial x^2 + 1 with i = 1*I to Number Field in a with defining polynomial x^2 - 5 with a = 2.236067977499790?
        """
        K = self._R
        if R == K:
            return self
        if isinstance(R, NumberField_absolute):
            if not R.has_coerce_map_from(K):
                raise TypeError("no natural map from %s to %s" % (K, R))
            return EllipticCurve_number_field(R, self._a)
        P = getattr(R, "_P", None)
        if P is not None and getattr(P, "_K", None) == K:
            from _sage_modular import EllipticCurve
            return EllipticCurve(R, [R(c) for c in self._a])
        raise NotImplementedError("change_ring of an elliptic curve over %s to %s is not available in Sagebrush yet" % (K, R))

    base_extend = change_ring

    def change_weierstrass_model(self, u, r=0, s=0, t=0):
        """The model for x = u^2 X + r, y = u^3 Y + s u^2 X + t.

        EXAMPLES::

            sage: K.<i> = QuadraticField(-1); E = EllipticCurve(K, [i, 1])
            sage: F = E.change_weierstrass_model(1+i, i, 1, 2); F.discriminant() * (1+i)^12 == E.discriminant()
            True
            sage: F.j_invariant() == E.j_invariant()
            True
        """
        import _sage_ec as ec
        if isinstance(u, (list, tuple)):
            u, r, s, t = u
        u, r, s, t = map(self._R, (u, r, s, t))
        if not u:
            raise ValueError("u must be nonzero")
        a = ec._change(self._a, r, s, t)
        return EllipticCurve_number_field(self._R, [c / u**k for c, k in zip(a, (1, 2, 3, 4, 6))])

    def short_weierstrass_model(self, complete_cube=True):
        """A model y^2 = x^3 + A x + B; with complete_cube=False the square
        alone is completed.

        EXAMPLES::

            sage: K.<i> = QuadraticField(-1); E = EllipticCurve(K, [i, 1, 0, 1, 1])
            sage: E.short_weierstrass_model().is_isomorphic(E), E.short_weierstrass_model(complete_cube=False).a_invariants()
            (True, (0, 3, 0, 16, 64))
        """
        a1, a2, a3, a4, a6 = self._a
        if not (a1 or a3 or (complete_cube and a2)):
            return self
        b2, b4, b6, _ = self.b_invariants()
        if not complete_cube or not b2:
            return EllipticCurve_number_field(self._R, (0, b2, 0, 8*b4, 16*b6))
        c4, c6 = self.c_invariants()
        return EllipticCurve_number_field(self._R, (0, 0, 0, -27*c4, -54*c6))

    def is_isomorphic(self, other):
        """Whether the two curves are isomorphic over K: whether a u in K has
        u^4 c4' = c4 and u^6 c6' = c6 (Silverman, III.1).

        EXAMPLES::

            sage: K.<i> = QuadraticField(-1); E = EllipticCurve(K, [1, 0])
            sage: E.is_isomorphic(EllipticCurve(K, [16, 0])), E.is_isomorphic(EllipticCurve(K, [-4, 0])), E.is_isomorphic(EllipticCurve(K, [-1, 0]))
            (True, True, False)
            sage: E = EllipticCurve(K, [1, 1]); E.is_isomorphic(EllipticCurve(K, [1, -1])), E.is_isomorphic(EllipticCurve(K, [4, 8]))
            (True, False)
        """
        if not isinstance(other, EllipticCurve_number_field) or self._R != other._R:
            return False
        (c4, c6), (d4, d6) = self.c_invariants(), other.c_invariants()
        if c4**3 * d6**2 != d4**3 * c6**2:
            return False  # (the j-invariants differ)
        if c4 and c6:
            return bool((c6*d4 / (c4*d6)).is_square())
        n, q = (6, c6/d6) if c6 else (4, c4/d4)
        X = _sa().PolynomialRing(self._R, "X").gen()
        return bool((X**n - q).roots())

    # ---- complex multiplication
    def has_cm(self):
        """Whether the curve has complex multiplication over the algebraic
        closure.

        A j-invariant that isn't integral has none (Silverman, Advanced
        Topics, II.6.1), and a rational one is among thirteen.  Otherwise the
        endomorphism ring over the closure embeds in that of each ordinary
        reduction, an order of the field of its Frobenius: two different
        fields leave only the integers.  When the primes tried agree on one
        field, nothing is proved, and that is a NotImplementedError.

        EXAMPLES::

            sage: K.<i> = QuadraticField(-1); EllipticCurve(K, [1, 0]).has_cm(), EllipticCurve(K, [i, 1]).has_cm()
            (True, False)
            sage: K.<a> = QuadraticField(2); EllipticCurve(j=a).has_cm()
            False
            sage: K.<a> = QuadraticField(5); EllipticCurve(j=(-191025-85995*a)/2).has_cm()  # sagebrush only
            Traceback (most recent call last):
            ...
            NotImplementedError: complex multiplication is likely, by QQ(sqrt(-15)), but proving it is not available in Sagebrush yet
        """
        from _sage_modular import EllipticCurve_rational_field
        j = self.j_invariant()
        if not j.is_integral():
            return False
        if j._is_rational():
            q = j._rational_()

            class _J:
                def j_invariant(self):
                    return q
            return EllipticCurve_rational_field.has_cm(_J())
        sa = _sa()
        found = None
        tried = 0
        for P, C in self._good_reductions():
            q, t = int(P.norm()), int(C.trace_of_frobenius())
            if t % P._p:
                D = int(sa.squarefree_part(t*t - 4*q))
                if found is not None and D != found:
                    return False
                found = D
            tried += 1
            if tried >= 60 and found is not None:
                break
        raise NotImplementedError("complex multiplication is likely, by QQ(sqrt(%d)), but proving it is not available in Sagebrush yet" % found)

    # ---- reduction
    def _prime(self, P):
        """P as a prime ideal of K: an ideal, or an element that generates one."""
        P = self._R.ideal(P)
        if not P or not P.is_prime():
            raise ValueError("%s is not a prime ideal" % (P,))
        return P._prime()

    def _reduced(self, P):
        """This equation modulo P, or None when it isn't integral or not
        smooth there."""
        if any(c and c.valuation(P) < 0 for c in self._a) or self.discriminant().valuation(P):
            return None
        return self.change_ring(P.residue_field())

    def _good_reductions(self):
        """(P, the curve modulo P) for the primes P where this equation is
        integral and smooth, by the rational primes p > e + 1 below them.
        Those with a residue field of degree 2 and more and over 4096 elements
        are left out (points over them aren't counted here); infinitely many of
        degree 1 remain."""
        p = 2
        while True:
            p = int(_sa().next_prime(p))
            for P in self._R.primes_above(p):
                if p > P._e + 1 and (P._f == 1 or p**P._f <= 4096):
                    C = self._reduced(P)
                    if C is not None:
                        yield P, C

    def reduction(self, P):
        """The curve modulo a prime ideal P of good reduction, over the
        residue field.

        This equation is reduced where it is smooth modulo P, else one that is
        minimal at P.

        EXAMPLES::

            sage: K.<i> = QuadraticField(-1); E = EllipticCurve(K, [i, 1])
            sage: E.reduction(K.prime_above(3))
            Elliptic Curve defined by y^2 = x^3 + ibar*x + 1 over Residue field in ibar of Fractional ideal (3)
            sage: E.reduction(K.prime_above(2))
            Traceback (most recent call last):
            ...
            ValueError: the curve has bad reduction at Fractional ideal (...)
            sage: E.reduction(5)
            Traceback (most recent call last):
            ...
            ValueError: Fractional ideal (5) is not a prime ideal
        """
        P = self._prime(P)
        C = self._reduced(P)
        if C is not None:
            return C
        d = self.local_data(P)
        if d.has_good_reduction():
            return d.minimal_model().change_ring(P.residue_field())
        raise ValueError("the curve has bad reduction at %s" % (P,))

    def _bad(self):
        """The primes where this equation isn't integral and smooth."""
        K = self._R
        primes = K.ideal(self.discriminant()).prime_factors()
        for c in self._a:
            if c and not c.is_integral():
                primes += [P for P in K.ideal(1, c).prime_factors() if P not in primes]
        return primes

    def local_data(self, P=None):
        """The reduction at a prime ideal P: its Kodaira symbol, the exponent
        of the conductor, the Tamagawa number and an equation minimal at P;
        without P, the list for all primes of bad reduction.

        Any prime will do, above 2 and 3 and ramified ones too, and the
        equation needn't be integral. Without P, as in Sage: every prime
        where this equation isn't integral and smooth, so also the primes
        where it isn't minimal and the curve has good reduction. That list
        belongs to the equation; the conductor and the primes of bad
        reduction don't depend on it.

        EXAMPLES::

            sage: K.<i> = QuadraticField(-1); E = EllipticCurve(K, [i, 1])
            sage: d = E.local_data(1+i); d.kodaira_symbol(), d.conductor_valuation(), d.tamagawa_number()
            (II, 8, 1)
            sage: K.<b> = NumberField(x^3 - 2); d = EllipticCurve(K, [3*b, 3]).local_data(K.prime_above(3))
            sage: d.kodaira_symbol(), d.conductor_valuation(), d.tamagawa_number()
            (IV*, 3, 1)
            sage: E = EllipticCurve(K, [0, 1/b]); [(d.prime().norm(), d.kodaira_symbol()) for d in E.local_data()]
            [(2, II*), (3, II)]
            sage: K.<i> = QuadraticField(-1); E = EllipticCurve(K, [0, 0, 0, 16*(1+i)^4, 64*(1+i)^6])
            sage: [(d.prime().norm(), d.kodaira_symbol()) for d in E.local_data()]
            [(2, I1*), (961, I1)]
            sage: E = EllipticCurve(K, [3*i - 3, -18*i + 18, 288*i + 216, -64*i - 128, -648*i - 1296])
            sage: d = E.local_data()[0]; d.prime(), d.kodaira_symbol(), d.has_good_reduction()
            (Fractional ideal (...), I0, True)
        """
        if P is None:
            return [self.local_data(Q) for Q in self._bad()]
        P = self._prime(P)
        known = self.__dict__.setdefault("_local", {})
        if P not in known:
            from _sage_ec_nf_local import LocalData
            known[P] = LocalData(self, P)
        return known[P]

    def conductor(self):
        """The conductor, an ideal: the product of the P^f for the primes P
        of bad reduction, f from local_data.

        EXAMPLES::

            sage: K.<i> = QuadraticField(-1); EllipticCurve(K, [i, 1]).conductor().norm()
            190720
            sage: EllipticCurve('11a1').change_ring(K).conductor()
            Fractional ideal (11)
            sage: K.<a> = QuadraticField(5); EllipticCurve(K, [1, a, 0, 2, 3]).conductor().norm()
            16152209
        """
        N = self._R.ideal(1)
        for d in self.local_data():
            N *= d.prime() ** int(d.conductor_valuation())
        return N

    def has_good_reduction(self, P):
        """Whether the curve has good reduction at the prime ideal P.

        EXAMPLES::

            sage: K.<i> = QuadraticField(-1); E = EllipticCurve(K, [i, 1])
            sage: [E.has_good_reduction(K.prime_above(p)) for p in [3, 5, 7, 13]]
            [True, False, True, True]
        """
        return self.local_data(P).has_good_reduction()

    def has_bad_reduction(self, P):
        return not self.has_good_reduction(P)

    def kodaira_symbol(self, P):
        return self.local_data(P).kodaira_symbol()

    def tamagawa_number(self, P):
        return self.local_data(P).tamagawa_number()

    def local_minimal_model(self, P):
        """An equation minimal at P, and integral wherever this one is.

        EXAMPLES::

            sage: K.<a> = QuadraticField(-5); P = K.prime_above(2); E = EllipticCurve(K, [64, 64*a])
            sage: F = E.local_minimal_model(P); E.discriminant().valuation(P), F.discriminant().valuation(P)
            (32, 8)
            sage: all(c.is_integral() for c in F.a_invariants()), F.is_isomorphic(E)
            (True, True)
        """
        return self.local_data(P).minimal_model()

    # ---- points
    def zero(self):
        return EllipticCurvePoint_number_field(self, None)

    point_at_infinity = zero

    def __call__(self, *args):
        """A point from its coordinates, from 0, or from a point of another
        curve; for the field itself, the group of points.

        EXAMPLES::

            sage: K.<i> = QuadraticField(-1); E = EllipticCurve(K, [-1, 0])
            sage: P = E(i, 1-i); P, E([i, 1-i]), E(2*i, 2-2*i, 2), E(0)
            ((i : -i + 1 : 1), (i : -i + 1 : 1), (i : -i + 1 : 1), (0 : 1 : 0))
            sage: P + P, 2*P == P + P, 4*P
            ((0 : 0 : 1), True, (0 : 1 : 0))
            sage: E(1, i)
            Traceback (most recent call last):
            ...
            TypeError: Coordinates [1, i, 1] do not define a point on Elliptic Curve defined by y^2 = x^3 - x over Number Field in i with defining polynomial x^2 + 1 with i = 1*I
        """
        if len(args) == 1:
            t = args[0]
            if isinstance(t, EllipticCurvePoint_number_field) and t._E == self:
                return t
            if not isinstance(t, (tuple, list)) and _is_ring(t):
                return points_over(t, self._R, lambda S: S.has_coerce_map_from(self._R), lambda: point_set(self), self)
            args = (_one_argument(t),)
        return EllipticCurvePoint_number_field(self, affine_point(args, self._R, self._law.on_curve, _point_data, self))

    def point(self, P, check=True):
        """The point with the coordinates P, a list or tuple, or 0.  Points
        are always checked here.

        EXAMPLES::

            sage: K.<i> = QuadraticField(-1); EllipticCurve(K, [-1, 0]).point([i, 1-i])
            (i : -i + 1 : 1)
        """
        return self(P)

    def __contains__(self, t):
        if isinstance(t, EllipticCurvePoint_number_field):
            return t._E == self
        if _is_other_point(t) or not isinstance(t, (tuple, list)) and _is_ring(t):
            return False
        try:
            self(t)
            return True
        except (TypeError, ValueError, ZeroDivisionError):
            return False

    def is_on_curve(self, x, y):
        """Whether (x, y) satisfies the equation.

        EXAMPLES::

            sage: K.<i> = QuadraticField(-1); E = EllipticCurve(K, [-1, 0]); E.is_on_curve(i, 1-i), E.is_on_curve(i, 1)
            (True, False)
        """
        return bool(self._law.on_curve(self._R(x), self._R(y)))

    def is_x_coord(self, x):
        """Whether a point over K has the x-coordinate x.

        EXAMPLES::

            sage: K.<i> = QuadraticField(-1); E = EllipticCurve(K, [-1, 0]); E.is_x_coord(i), E.is_x_coord(2)
            (True, False)
        """
        return bool(self._law.ys(self._R(x)))

    def lift_x(self, x, all=False):
        """A point over K with the x-coordinate x, or with all=True the list of
        them.

        EXAMPLES::

            sage: K.<i> = QuadraticField(-1); E = EllipticCurve(K, [-1, 0]); len(E.lift_x(i, all=True)), E.lift_x(2, all=True)
            (2, [])
            sage: E.lift_x(1)
            (1 : 0 : 1)
            sage: E.lift_x(2)
            Traceback (most recent call last):
            ...
            ValueError: No point with x-coordinate 2 on Elliptic Curve defined by y^2 = x^3 - x over Number Field in i with defining polynomial x^2 + 1 with i = 1*I
        """
        x = self._R(x)
        points = [EllipticCurvePoint_number_field(self, (x, y)) for y in self._law.ys(x)]
        if all:
            return points
        if not points:
            raise ValueError("No point with x-coordinate %s on %s" % (x, self))
        return points[0]


class EllipticCurvePoint_number_field:
    """A point of an elliptic curve over a number field.

    EXAMPLES::

        sage: K.<a> = QuadraticField(2); E = EllipticCurve(K, [0, 0, 1, -1, 0]); P = E(0, 0)
        sage: P + P, 5*P, -P, P - P, 3*P - P == 2*P
        ((1 : 0 : 1), (1/4 : -5/8 : 1), (0 : -1 : 1), (0 : 1 : 0), True)
        sage: P.curve() == E, P.parent() == E(K), P in E
        (True, True, True)
    """

    __slots__ = ("_E", "_P")

    def __init__(self, E, P):
        self._E = E
        self._P = P

    def __reduce__(self):
        return (EllipticCurvePoint_number_field, (self._E, self._P))

    def curve(self):
        return self._E

    def parent(self):
        return point_set(self._E)

    def change_ring(self, R):
        """The point on the curve over R; over a residue field, its reduction.

        EXAMPLES::

            sage: K.<i> = QuadraticField(-1); E = EllipticCurve(K, [-1, 0]); k = K.prime_above(3).residue_field()
            sage: E(i, 1-i).change_ring(k).order()
            4
        """
        return self._E.change_ring(R)(self)

    def _coords(self):
        K = self._E._R
        return (K(0), K(1), K(0)) if self._P is None else self._P + (K(1),)

    def __iter__(self):
        return iter(self._coords())

    def __getitem__(self, i):
        return self._coords()[i]

    def __len__(self):
        return 3

    def __repr__(self):
        return "(%s : %s : %s)" % self._coords()

    def xy(self):
        """The affine coordinates.

        EXAMPLES::

            sage: K.<i> = QuadraticField(-1); EllipticCurve(K, [-1, 0])(i, 1-i).xy()
            (i, -i + 1)
        """
        if self._P is None:
            raise ZeroDivisionError("the point at infinity has no affine coordinates")
        return self._P

    def is_zero(self):
        return self._P is None

    def __bool__(self):
        return self._P is not None

    def __eq__(self, other):
        if isinstance(other, EllipticCurvePoint_number_field):
            return other._E == self._E and other._P == self._P
        return _zero_scalar(other) and self._P is None

    def __hash__(self):
        return hash(("ecnfpt", self._E, self._P))

    def __neg__(self):
        return EllipticCurvePoint_number_field(self._E, self._E._law.neg(self._P))

    def __pos__(self):
        return self

    def __add__(self, other):
        if _zero_scalar(other):
            return self
        if not isinstance(other, EllipticCurvePoint_number_field):
            if _is_point(other):
                raise TypeError("points on different curves cannot be added")
            return NotImplemented
        if other._E != self._E:
            raise TypeError("points on different curves cannot be added")
        return EllipticCurvePoint_number_field(self._E, self._E._law.add(self._P, other._P))

    def __radd__(self, other):
        return self if _zero_scalar(other) else NotImplemented

    def __sub__(self, other):
        if _zero_scalar(other):
            return self
        return self + (-other) if _is_point(other) else NotImplemented

    def __rsub__(self, other):
        return -self if _zero_scalar(other) else NotImplemented

    def __mul__(self, n):
        from _sage_modular import _exact_int
        return EllipticCurvePoint_number_field(self._E, self._E._law.mul(_exact_int(n, "a multiplier"), self._P))

    __rmul__ = __mul__

    def order(self):
        """The order of the point, +Infinity for one of infinite order.

        At a prime P of good reduction over p with p > e + 1, e the
        ramification index, no torsion point but 0 reduces to 0 (Silverman,
        IV.6.4 and VII.3.1).  So a torsion point has the order n of its
        reduction, and n times the point decides.

        EXAMPLES::

            sage: K.<i> = QuadraticField(-1); E = EllipticCurve(K, [-1, 0]); E(i, 1-i).order(), E(0).order()
            (4, 1)
            sage: K.<a> = QuadraticField(2); EllipticCurve(K, [0, 0, 1, -1, 0])(0, 0).order()
            +Infinity
        """
        sa = _sa()
        if self._P is None:
            return sa.Integer(1)
        orders = []
        for P, C in self._E._good_reductions():
            if self._P[0].valuation(P) < 0 if self._P[0] else False:
                return sa.infinity  # (it reduces to 0)
            k = C.base_ring()
            orders.append(int(C([k(c) for c in self._P]).order()))
            if orders[-1] != orders[0]:
                return sa.infinity
            if len(orders) == 4:
                break
        return sa.Integer(orders[0]) if not self * orders[0] else sa.infinity

    additive_order = order

    def has_finite_order(self):
        """Whether the point is a torsion point.

        EXAMPLES::

            sage: K.<i> = QuadraticField(-1); EllipticCurve(K, [-1, 0])(i, 1-i).has_finite_order()
            True
        """
        return self.order() != _sa().infinity
