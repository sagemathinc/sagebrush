"""Elliptic curves over a commutative ring that is not a field: ZZ, and
Zmod(n) for composite n.  Loaded on first use.

Such a curve has its equation, invariants, points and negation, and maps to
the curves over other rings by change_ring.  What needs a field (the order,
the conductor, the general group law) is found on those curves."""

import operator as _operator
from fractions import Fraction
from math import gcd as _gcd

from _sage_ec_ff import (_FieldCurve, _coerces, _ff, _is_modp_ring, _is_other_point, _is_point, _is_ring, _one_argument,
                         common_ring, point_set, projective_coordinates)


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
        sage: E(ZZ) == E(0).parent(), E(GF(5))
        (True, Abelian group of points on Elliptic Curve defined by y^2 = x^3 + 4*x over Finite Field of size 5)
        sage: EllipticCurve(Zmod(15), [1, 1])(0, 1)
        (0 : 1 : 1)
    """

    def __eq__(self, other):
        return isinstance(other, EllipticCurve_generic_with_category) and self._R == other._R and self._a == other._a

    __hash__ = _FieldCurve.__hash__

    def __reduce__(self):
        return (EllipticCurve_generic_with_category, (self._R, self._a))

    def _rational(self):
        # (the same equation over QQ; for Zmod(n) with the residues' lifts
        # to 0, ..., n - 1, whose discriminant is nonzero modulo n)
        from _sage_modular import EllipticCurve_rational_field
        return EllipticCurve_rational_field([int(c) for c in self._a])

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
        """The curve with its coefficients converted to R.  As in Sage, a
        residue modulo n converts through its lift to 0, ..., n - 1 (R need
        not have a map from Zmod(n)), and ZZ gives the curve over QQ.

        EXAMPLES::

            sage: EllipticCurve(ZZ, [-1, 0]).change_ring(GF(5))
            Elliptic Curve defined by y^2 = x^3 + 4*x over Finite Field of size 5
            sage: EllipticCurve(Zmod(15), [1, 1]).change_ring(GF(5))
            Elliptic Curve defined by y^2 = x^3 + x + 1 over Finite Field of size 5
            sage: EllipticCurve(ZZ, [-1, 0]).change_ring(ZZ).base_ring()
            Rational Field
            sage: EllipticCurve(Zmod(15), [1, -2]).change_ring(QQ)
            Elliptic Curve defined by y^2 = x^3 + x + 13 over Rational Field
        """
        if R == self._R and _is_modp_ring(R):
            return self
        return self._rational().change_ring(R)

    base_extend = change_ring

    def _maps_to(self, S):
        # (whether there is a natural map from the base ring to S)
        return not _is_modp_ring(self._R) or _coerces(S, self._R(1))

    # ---- points
    def zero(self):
        return EllipticCurvePoint(self, None)

    point_at_infinity = zero

    def is_on_curve(self, x, y):
        """Whether (x, y) satisfies the equation, in the ring where x, y and
        the coefficients meet: rational coordinates on a curve over ZZ are
        rational, and residues are residues.

        EXAMPLES::

            sage: E = EllipticCurve(ZZ, [0, 0, 1, -1, 0]); E.is_on_curve(1/4, -5/8), E.is_on_curve(GF(5)(1), 4)
            (True, True)
            sage: EllipticCurve(Zmod(15), [1, 1]).is_on_curve(QQ(0), 1)
            Traceback (most recent call last):
            ...
            TypeError: unsupported operand parent(s) for *: 'Ring of integers modulo 15' and 'Rational Field'
        """
        return is_on_curve(self._R, self._a, x, y)

    def _projective(self, c):
        """The coordinates c = [x, y, z] of a point, scaled: z = 1 when z is a
        unit; else over ZZ without a common factor and with the last nonzero
        one positive, and over Zmod(n) with the last nonzero one dividing n.
        An error when they are not those of a point."""
        n = self._R._n if _is_modp_ring(self._R) else 0
        x, y, z = v = [int(t) for t in c]
        g = _gcd(*v, n)
        if g == 0:
            raise ValueError("%s does not define a valid projective point since all entries are zero" % (c,))
        if n and g != 1:
            raise ValueError("%s does not define a valid projective point since it is a multiple of a zero divisor" % (c,))
        a1, a2, a3, a4, a6 = map(int, self._a)
        d = y * z * (y + a1 * x + a3 * z) - (x ** 3 + z * (a2 * x * x + z * (a4 * x + a6 * z)))
        if d % n if n else d:
            raise TypeError("Coordinates %s do not define a point on %s" % (c, self))
        last = z or y
        if n:
            h = _gcd(last, n)
            u = last // h
            while _gcd(u, n) != 1:
                # (last = h u for each u in this class modulo n / h, which
                # holds a unit)
                u += n // h
            g = pow(u, -1, n)
            return tuple(self._R(t * g) for t in v)
        g = g if last > 0 else -g
        return tuple(self._R(t // g) for t in v)

    def __call__(self, *args):
        """E(0), E(x, y), E([x, y]) or E([x, y, z]); E(S) for a ring S is the
        group of points over S.

        EXAMPLES::

            sage: E = EllipticCurve(ZZ, [0, 0, 1, -1, 0]); E([2, 0, 2]), E([4, -10, 16]), E([0, 3, 0])
            ((1 : 0 : 1), (2 : -5 : 8), (0 : 1 : 0))
            sage: E = EllipticCurve(Zmod(15), [1, 1]); E([0, 2, 2]), E([0, 2, 5])
            ((0 : 1 : 1), (0 : 2 : 5))
            sage: E([0, 3, 3])
            Traceback (most recent call last):
            ...
            ValueError: [0, 3, 3] does not define a valid projective point since it is a multiple of a zero divisor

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
            if _is_point(t):
                args = projective_coordinates(t)
            else:
                t = _one_argument(t)
            if isinstance(t, (list, tuple)):
                args = tuple(t)
            elif _is_ring(t):
                if t == R:
                    return point_set(self)
                if not self._maps_to(t):
                    raise ValueError("There must be a natural map S --> R, but S = %s and R = %s" % (R, t))
                return self.change_ring(t)(0).parent()
            elif t == 0:
                return self.zero()
        if len(args) not in (2, 3):
            raise TypeError("v (=%s) must have 3 components" % (args,))
        c = [R(t) for t in args]
        if len(c) == 2:
            c.append(R(1))
        x, y, z = c = self._projective(c)
        return EllipticCurvePoint(self, (x, y) if z == 1 else None if not (x or z) else c)

    def point(self, P, check=True):
        return self(P)

    def __contains__(self, t):
        if isinstance(t, EllipticCurvePoint):
            return t._E == self
        if _is_other_point(t):
            # (a point of another curve, equal coordinates or not, is not
            # one of this curve, as in Sage)
            return False
        if _is_ring(t):
            # (E(S) is a group, not a point; Sage raises an error)
            return False
        try:
            self(t)
            return True
        except (TypeError, ValueError, ZeroDivisionError):
            return False

    def lift_x(self, x, all=False):
        """A point (all=True: all of them) with x-coordinate x: over ZZ for
        an integer x, else over the ring x is in.

        EXAMPLES::

            sage: E = EllipticCurve(ZZ, [0, 17]); E.lift_x(-2), E.lift_x(-1, all=True)
            ((-2 : -3 : 1), [(-1 : -4 : 1), (-1 : 4 : 1)])
            sage: P = EllipticCurve(ZZ, [0, 0, 1, -1, 0]).lift_x(1/4); P, P.curve().base_ring()
            ((1/4 : -5/8 : 1), Rational Field)
        """
        if isinstance(x, int) or type(x).__module__ == "numpy" and hasattr(x, "__index__"):
            x = self._R(x)
        S = _sa().parent(x)
        if not callable(S) or isinstance(S, type) and not isinstance(x, (int, float, Fraction)):
            raise TypeError("%r is not an x-coordinate" % (x,))
        S = _sa().RR if isinstance(x, float) else _sa().QQ if isinstance(x, Fraction) else S
        if S == self._R:
            # (y is a root of a monic polynomial over ZZ: rational is integral)
            pts = [self(P[0], P[1]) for P in self._only_ZZ("lift_x").lift_x(x, all=True)]
        elif self._maps_to(S):
            E = self.change_ring(S)
            if not hasattr(E, "lift_x"):
                raise NotImplementedError("lift_x of an elliptic curve over %s is not available in Sagebrush yet" % (S,))
            pts = E.lift_x(x, all=True)
        else:
            raise TypeError("Unable to construct a point with x in %s over %s" % (S, self._R))
        if all:
            return pts
        if not pts:
            raise ValueError("No point with x-coordinate %s on %s" % (x, self))
        return pts[0]

    # ---- the curve over ZZ through the same equation over QQ
    def division_polynomial(self, m, x=None, two_torsion_multiplicity=2):
        """The m-th division polynomial, over ZZ, or its value at x: in the
        ring x is in, for a pair (x, y) and even m in the ring they share.

        EXAMPLES::

            sage: E = EllipticCurve(ZZ, [-1, 0]); E.division_polynomial(3), parent(E.division_polynomial(3, 2))
            (3*x^4 - 6*x^2 - 1, Integer Ring)
            sage: E.division_polynomial(2, two_torsion_multiplicity=1).base_ring(), E.division_polynomial(3, GF(5)(2))
            (Integer Ring, 3)
            sage: E.division_polynomial(2, (GF(5)(2), 5), 1)
            0
        """
        self._only_ZZ("the division polynomial")
        from _sage_ec_qq import division_polynomial
        if hasattr(x, "xy"):
            x = x.xy()
        f = division_polynomial(self, m, x, two_torsion_multiplicity, self._R)
        return self._R(f) if isinstance(f, int) else f

    def two_division_polynomial(self, x=None):
        return self.division_polynomial(2, x)

    def short_weierstrass_model(self, complete_cube=True):
        """The short Weierstrass model over QQ; the curve itself when it is
        short already.

        EXAMPLES::

            sage: EllipticCurve(ZZ, [0, 0, 1, -1, 0]).short_weierstrass_model()
            Elliptic Curve defined by y^2 = x^3 - 16*x + 16 over Rational Field
            sage: EllipticCurve(ZZ, [-1, 0]).short_weierstrass_model()
            Elliptic Curve defined by y^2 = x^3 - x over Integer Ring
        """
        E = self._only_ZZ("short_weierstrass_model")
        a1, a2, a3 = self._a[:3]
        return self if a1 == a3 == 0 and (a2 == 0 or not complete_cube) else E.short_weierstrass_model(complete_cube)

    def change_weierstrass_model(self, *urst):
        """The curve over QQ under the change of variables u, r, s, t.

        EXAMPLES::

            sage: EllipticCurve(ZZ, [-1, 0]).change_weierstrass_model(1, 1, 0, 0)
            Elliptic Curve defined by y^2 = x^3 + 3*x^2 + 2*x over Rational Field
        """
        return self._only_ZZ("change_weierstrass_model").change_weierstrass_model(*urst)

    def is_isomorphic(self, other):
        """Whether two curves over ZZ are isomorphic over the fraction field
        QQ, as in Sage: not necessarily by a change of variables over ZZ.

        EXAMPLES::

            sage: E = EllipticCurve(ZZ, [-1, 0]); E.is_isomorphic(EllipticCurve(ZZ, [-16, 0])), E.is_isomorphic(EllipticCurve(ZZ, [-4, 0]))
            (True, False)
        """
        if not isinstance(other, EllipticCurve_generic_with_category) or other._R != self._R:
            return False
        return self._only_ZZ("is_isomorphic").is_isomorphic(other._rational())

    def plot(self, *args, **kwds):
        return self._only_ZZ("plot").plot(*args, **kwds)

    def _latex_(self):
        return self._only_ZZ("latex")._latex_()


def is_on_curve(R, a, x, y):
    """Whether (x, y) satisfies the equation with coefficients a in R (ZZ,
    QQ or Zmod(n)): in the residue ring or finite field where R, x and y
    meet if one is there, else by their own arithmetic."""
    if _is_modp_ring(R) or _is_residue(x) or _is_residue(y):
        # (a Python float with an integral value is that integer, as in Sage)
        x, y = (int(c) if type(c) is float and c.is_integer() else c for c in (x, y))
        for c in (x, y):
            if not (_is_residue(c) or isinstance(c, int) or type(c).__module__ == "numpy" and hasattr(c, "__index__")):
                raise TypeError("unsupported operand parent(s) for *: '%s' and '%s'" % (R, _sa().parent(c)))
        if R is _sa().QQ:
            raise TypeError("unsupported operand parent(s) for *: '%s' and '%s'" % (R, _sa().parent(x if _is_residue(x) else y)))
        S = common_ring([a[0], x, y])
        x, y = (S(int(c)) if isinstance(c, _ff().IntegerMod) else S(c) for c in (x, y))
        a = [S(int(c)) for c in a]
    a1, a2, a3, a4, a6 = a
    return y * (y + a1 * x + a3) == ((x + a2) * x + a4) * x + a6


def _is_residue(c):
    return isinstance(c, (_ff().IntegerMod, _ff().FiniteFieldElement))


class EllipticCurvePoint:
    """A point (x : y : 1), or the identity, of a curve over ZZ or Zmod(n);
    (x : y : z) when z is not a unit.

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

    def change_ring(self, R):
        """The point on the curve over R.

        EXAMPLES::

            sage: P = EllipticCurve(ZZ, [0, 1])(2, 3); P.change_ring(GF(5)), P.change_ring(QQ)
            ((2 : 3 : 1), (2 : 3 : 1))
        """
        return self._E.change_ring(R)(self)

    def _coords(self):
        R = self._E._R
        P = self._P
        return (R(0), R(1), R(0)) if P is None else P if len(P) == 3 else P + (R(1),)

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
            if other._E != self._E:
                return False
            if self._P is None or other._P is None or len(self._P) != len(other._P) or len(self._P) == 2:
                return other._P == self._P
            # (over Zmod(n), units can act on (x : y : z) and fix z)
            (a, b, c), (x, y, z) = self._P, other._P
            return a * y == b * x and a * z == c * x and b * z == c * y
        return _zero_scalar(other) and self._P is None

    def _ordered(self, other, op):
        # (by the projective coordinates in turn, the identity (0 : 1 : 0) too, as Sage 10.10 over a ring that is
        # no field; 0 is the identity)
        from _sage_ec_ff import _zero_scalar
        if not isinstance(other, EllipticCurvePoint):
            if not _zero_scalar(other):
                return NotImplemented
            other = self._E.zero()
        if other._E != self._E:
            return NotImplemented
        if other == self:
            return op(0, 0)
        return op(tuple(map(int, self._coords())), tuple(map(int, other._coords())))

    def __lt__(self, other):
        """
        EXAMPLES::

            sage: E = EllipticCurve(ZZ, [0, 0, 1, -1, 0]); sorted([E(1, 0), E(0), E(0, 0), E(0, -1)])
            [(0 : -1 : 1), (0 : 0 : 1), (0 : 1 : 0), (1 : 0 : 1)]
        """
        return self._ordered(other, _operator.lt)

    def __le__(self, other):
        return self._ordered(other, _operator.le)

    def __gt__(self, other):
        return self._ordered(other, _operator.gt)

    def __ge__(self, other):
        return self._ordered(other, _operator.ge)

    def __hash__(self):
        P = self._P
        return hash(("ecpt", P if P is None or len(P) == 2 else P[2]))

    def __neg__(self):
        if self._P is None:
            return self
        x, y, z = self._coords()
        a1, _, a3 = self._E._a[:3]
        return EllipticCurvePoint(self._E, (x, -y - a1 * x - a3 * z) + self._P[2:])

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
