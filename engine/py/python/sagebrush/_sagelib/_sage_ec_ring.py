"""Elliptic curves over a commutative ring that is not a field: ZZ, and
Zmod(n) for composite n.  Loaded on first use.

Such a curve has its equation, invariants, points and negation, and maps to
the curves over other rings by change_ring.  What needs a field (the order,
the conductor, the general group law) is found on those curves."""

from _sage_ec_ff import _FieldCurve, _is_modp_ring, point_set


def _sa():
    import sage_all
    return sage_all


class EllipticCurve_generic_with_category(_FieldCurve):
    """An elliptic curve over ZZ or Zmod(n), given by its coefficients.

    EXAMPLES::

        sage: E = EllipticCurve(ZZ, [-1, 0]); E
        Elliptic Curve defined by y^2 = x^3 - x over Integer Ring
        sage: E.base_ring(), E == EllipticCurve([-1, 0]), E.change_ring(QQ) == EllipticCurve([-1, 0])
        (Integer Ring, False, True)
        sage: E(1, 0), -E(1, 0), E(0), (0, 0) in E, (2, 1) in E
        ((1 : 0 : 1), (1 : 0 : 1), (0 : 1 : 0), True, False)
        sage: EllipticCurve(Zmod(15), [1, 1])(0, 1)
        (0 : 1 : 1)
    """

    def __eq__(self, other):
        return isinstance(other, EllipticCurve_generic_with_category) and self._R == other._R and self._a == other._a

    __hash__ = _FieldCurve.__hash__

    def __reduce__(self):
        return (EllipticCurve_generic_with_category, (self._R, self._a))

    def _rational(self):
        # (the same equation over QQ; for ZZ only)
        from _sage_modular import EllipticCurve_rational_field
        return EllipticCurve_rational_field(self._a)

    def _only_ZZ(self, what):
        if _is_modp_ring(self._R):
            raise NotImplementedError("%s of an elliptic curve over %s (not a field) is not available in Sagebrush yet" % (what, self._R))
        return self._rational()

    def j_invariant(self):
        """c4^3 / discriminant: in QQ for a curve over ZZ, in the ring when
        the discriminant is a unit there.

        EXAMPLES::

            sage: EllipticCurve(ZZ, [1, 1]).j_invariant(), EllipticCurve(Zmod(4), [1, 0, 1, 1, 1]).j_invariant()
            (6912/31, 1)
        """
        if not _is_modp_ring(self._R):
            return self._rational().j_invariant()
        return self.c4() ** 3 / self.discriminant()

    def dimension(self):
        return _sa().Integer(1)

    def change_ring(self, R):
        """The curve with its coefficients mapped into R.

        EXAMPLES::

            sage: EllipticCurve(ZZ, [-1, 0]).change_ring(GF(5))
            Elliptic Curve defined by y^2 = x^3 + 4*x over Finite Field of size 5
            sage: EllipticCurve(Zmod(15), [1, 1]).change_ring(GF(5))
            Elliptic Curve defined by y^2 = x^3 + x + 1 over Finite Field of size 5
        """
        if R == self._R:
            return self
        if not _is_modp_ring(self._R):
            return self._rational().change_ring(R)
        n = self._R._n
        p = R._n if _is_modp_ring(R) else int(R.characteristic())
        if p == 0 or n % p:
            raise TypeError("there is no natural map from %s to %s" % (self._R, R))
        from _sage_modular import EllipticCurve
        return EllipticCurve(R, [R(int(c)) for c in self._a])

    base_extend = change_ring

    # ---- points
    def zero(self):
        return EllipticCurvePoint(self, None)

    point_at_infinity = zero

    def is_on_curve(self, x, y):
        R = self._R
        x, y = R(x), R(y)
        a1, a2, a3, a4, a6 = self._a
        return bool(y * (y + a1 * x + a3) == ((x + a2) * x + a4) * x + a6)

    def __call__(self, *args):
        """E(0), E(x, y), E([x, y]) or E([x, y, z]) with z = 1 (or the identity).

        EXAMPLES::

            sage: EllipticCurve(ZZ, [-1, 0])(2, 1)
            Traceback (most recent call last):
            ...
            TypeError: Coordinates [2, 1, 1] do not define a point on Elliptic Curve defined by y^2 = x^3 - x over Integer Ring
        """
        R = self._R
        if len(args) == 1:
            t = args[0]
            if isinstance(t, EllipticCurvePoint) and t._E == self:
                return t
            if isinstance(t, (list, tuple)):
                args = tuple(t)
            elif hasattr(t, "curve"):
                args = tuple(t)
            elif t == 0:
                return self.zero()
        if len(args) not in (2, 3):
            raise TypeError("v (=%s) must have 3 components" % (args,))
        c = [R(t) for t in args]
        if len(c) == 2:
            c.append(R(1))
        x, y, z = c
        if not (x or y or z):
            raise ValueError("%s does not define a valid projective point since all entries are zero" % (c,))
        if not z and not x and y in (R(1), R(-1)):
            return self.zero()
        if z != 1:
            if z == -1:
                x, y, z = -x, -y, R(1)
            else:
                raise NotImplementedError("a point with projective coordinates %s over %s (not a field) is not available in Sagebrush yet: give z = 1" % (c, R))
        if not self.is_on_curve(x, y):
            raise TypeError("Coordinates %s do not define a point on %s" % ([x, y, z], self))
        return EllipticCurvePoint(self, (x, y))

    def point(self, P, check=True):
        return self(*P) if isinstance(P, (list, tuple)) else self(P)

    def __contains__(self, t):
        if isinstance(t, EllipticCurvePoint):
            return t._E == self
        try:
            self(t)
            return True
        except (TypeError, ValueError, ZeroDivisionError):
            return False

    def lift_x(self, x, all=False):
        """A point (all=True: all of them) with x-coordinate x, over ZZ.

        EXAMPLES::

            sage: E = EllipticCurve(ZZ, [0, 17]); E.lift_x(-2), E.lift_x(-1, all=True)
            ((-2 : -3 : 1), [(-1 : -4 : 1), (-1 : 4 : 1)])
        """
        E = self._only_ZZ("lift_x")
        x = self._R(x)
        # (y is a root of a monic polynomial over ZZ: rational is integral)
        pts = [self(P[0], P[1]) for P in E.lift_x(x, all=True)]
        if all:
            return pts
        if not pts:
            raise ValueError("No point with x-coordinate %s on %s" % (x, self))
        return pts[0]

    # ---- the curve over ZZ through the same equation over QQ
    def division_polynomial(self, m, x=None, two_torsion_multiplicity=2):
        f = self._only_ZZ("the division polynomial").division_polynomial(m, x, two_torsion_multiplicity)
        return f.change_ring(self._R) if x is None and two_torsion_multiplicity != 1 else f

    def two_division_polynomial(self):
        return self.division_polynomial(2)

    def is_isomorphic(self, other):
        """Whether two curves over ZZ are isomorphic over ZZ: isomorphic over
        QQ with u^12 = 1, that is, of equal discriminant (then r, s and t
        are integral: Silverman, The Arithmetic of Elliptic Curves, VII.1.3).

        EXAMPLES::

            sage: E = EllipticCurve(ZZ, [-1, 0]); E.is_isomorphic(E), E.is_isomorphic(EllipticCurve(ZZ, [-16, 0]))
            (True, False)
        """
        E = self._only_ZZ("is_isomorphic")
        return (isinstance(other, EllipticCurve_generic_with_category) and other._R == self._R
                and self.discriminant() == other.discriminant() and E.is_isomorphic(other._rational()))

    def plot(self, *args, **kwds):
        return self._only_ZZ("plot").plot(*args, **kwds)

    def _latex_(self):
        return self._only_ZZ("latex")._latex_()


class EllipticCurvePoint:
    """A point (x : y : 1), or the identity, of a curve over ZZ or Zmod(n).

    Sums of two finite points need a field in general, and are refused; on
    ``E.change_ring(QQ)`` or ``E.change_ring(GF(p))`` they are available.

    EXAMPLES::

        sage: P = EllipticCurve(Zmod(15), [1, 1])(0, 1); -P, P - P, P + 0, bool(P - P)
        ((0 : 14 : 1), (0 : 1 : 0), (0 : 1 : 1), False)
    """

    __slots__ = ("_E", "_P")

    def __init__(self, E, P):
        self._E = E
        self._P = P

    def __reduce__(self):
        return (EllipticCurvePoint, (self._E, self._P))

    def curve(self):
        return self._E

    def parent(self):
        return point_set(self._E)

    def _coords(self):
        R = self._E._R
        return (R(0), R(1), R(0)) if self._P is None else (self._P[0], self._P[1], R(1))

    def __iter__(self):
        return iter(self._coords())

    def __getitem__(self, i):
        return self._coords()[i]

    def __len__(self):
        return 3

    def __repr__(self):
        return "(%s : %s : %s)" % self._coords()

    def is_zero(self):
        return self._P is None

    def __bool__(self):
        return self._P is not None

    def __eq__(self, other):
        from _sage_ec_ff import _zero_scalar
        if isinstance(other, EllipticCurvePoint):
            return other._E == self._E and other._P == self._P
        return _zero_scalar(other) and self._P is None

    def __hash__(self):
        return hash(("ecpt", self._P))

    def __neg__(self):
        if self._P is None:
            return self
        x, y = self._P
        a1, _, a3 = self._E._a[:3]
        return EllipticCurvePoint(self._E, (x, -y - a1 * x - a3))

    def __add__(self, other):
        from _sage_ec_ff import _zero_scalar
        if _zero_scalar(other):
            return self
        if not isinstance(other, EllipticCurvePoint):
            return NotImplemented
        if other._E != self._E:
            raise TypeError("points on different curves cannot be added")
        if other._P is None:
            return self
        if self._P is None:
            return other
        if other == -self:
            return self._E.zero()
        raise NotImplementedError("addition of points of an elliptic curve over %s (not a field) is not available in Sagebrush yet" % (self._E._R,))

    def __radd__(self, other):
        from _sage_ec_ff import _zero_scalar
        return self if _zero_scalar(other) else NotImplemented

    def __sub__(self, other):
        from _sage_ec_ff import _zero_scalar
        return self if _zero_scalar(other) else self + (-other)

    def __mul__(self, n):
        from _sage_modular import _exact_int
        n = _exact_int(n, "a multiplier")
        if n == 0 or self._P is None:
            return self._E.zero()
        P = self if n > 0 else -self
        return P if abs(n) == 1 else P + P if abs(n) == 2 else P._refuse()

    __rmul__ = __mul__

    def _refuse(self):
        raise NotImplementedError("multiples of a point of an elliptic curve over %s (not a field) are not available in Sagebrush yet" % (self._E._R,))
