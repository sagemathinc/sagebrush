"""Elliptic curves over RR (Real Field with 53 bits of precision): what
E.base_extend(RR) of a curve over QQ gives.  Loaded on first use (by
base_extend(RR) or a real lift_x), so the start doesn't carry it.

The arithmetic is Sage's, in IEEE double precision, which rounds
+ - * / and sqrt as MPFR's 53-bit RNDN does: lift_x (D = b^2 + 4f, its
square roots, the y's sorted), the group law (EllipticCurvePoint_field._add_)
and n*P's addition chain, the same operations in the same order.  A cube in
the invariants is MPFR's power, rounded once from the exact value.
"""


def _RR():
    from _sage_lang import _RealField
    return _RealField()


def _is_RR(R):
    return type(R).__name__ == "_RealField"


_RR_NAME = "Real Field with 53 bits of precision"


def elliptic_curve(ainvs):
    """The curve over RR with a-invariants ainvs ([a1, a2, a3, a4, a6] or
    [a4, a6], converted into RR), refused as in Sage when its discriminant,
    computed in RR, is 0: a curve over QQ can become singular once its
    coefficients are rounded.

    EXAMPLES::

        sage: EllipticCurve(RR, [-1, 0]), EllipticCurve([RR(-1), 0]) == EllipticCurve(RR, [-1, 0])
        (Elliptic Curve defined by y^2 = x^3 - 1.00000000000000*x over Real Field with 53 bits of precision, True)
        sage: EllipticCurve(RR, [0, 0])
        Traceback (most recent call last):
        ...
        ArithmeticError: y^2 = x^3 defines a singular curve
    """
    a = list(ainvs)
    if len(a) == 2:
        a = [0, 0, 0, a[0], a[1]]
    if len(a) != 5:
        raise ValueError("an elliptic curve is [a1, a2, a3, a4, a6] or [a4, a6]")
    return EllipticCurve_real_field(a)


def _cube(x):
    """x^3 in RR, rounded once from the exact cube (as MPFR's power; a
    double's pow need not round correctly)."""
    from sage_all import QQ
    if x != x or x - x != 0:
        # (NaN or an infinity: no exact value, and every rounding agrees)
        return x * x * x
    return _RR()(QQ(x.exact_rational()) ** 3)


class EllipticCurve_real_field:
    """An elliptic curve over RR (Real Field with 53 bits of precision), as
    E.base_extend(RR) gives: its points, the group law, lift_x and plot,
    by Sage's formulas in floating point.

    EXAMPLES::

        sage: E = EllipticCurve([-1, 0]).base_extend(RR); E
        Elliptic Curve defined by y^2 = x^3 - 1.00000000000000*x over Real Field with 53 bits of precision
        sage: E.lift_x(RR(-0.5), all=True)
        [(-0.500000000000000 : -0.612372435695794 : 1.00000000000000), (-0.500000000000000 : 0.612372435695794 : 1.00000000000000)]
        sage: P = E.lift_x(RR(-0.5)); -P, P.xy()
        ((-0.500000000000000 : 0.612372435695794 : 1.00000000000000), (-0.500000000000000, -0.612372435695794))
    """

    # the curve over QQ this one is rounded from (_rounded)
    _exact = None

    def __init__(self, ainvs):
        R = _RR()
        self._a = tuple(R(a) for a in ainvs)
        if self.discriminant() == 0:
            raise ArithmeticError("%s defines a singular curve" % self._equation())

    def _equation(self):
        R = _RR()
        a1, a2, a3, a4, a6 = self._a

        def terms(head, cs):
            s = head
            for c, mon in cs:
                if c == 0:
                    continue
                # (the RR value itself: a coefficient past the doubles
                # stays finite)
                m = repr(abs(c))
                s += (" - " if c < 0 else " + ") + (m + "*" + mon if mon else m)
            return s
        return terms("y^2", [(a1, "x*y"), (a3, "y")]) + " = " + terms("x^3", [(a2, "x^2"), (a4, "x"), (a6, "")])

    def __repr__(self):
        return "Elliptic Curve defined by %s over Real Field with 53 bits of precision" % self._equation()

    def __eq__(self, other):
        return isinstance(other, EllipticCurve_real_field) and other._a == self._a

    def __ne__(self, other):
        return not self.__eq__(other)

    def __hash__(self):
        return hash(("EllipticCurve_RR", self._a))

    def base_ring(self):
        return _RR()

    def a_invariants(self):
        return self._a

    ainvs = a_invariants

    def b_invariants(self):
        """Sage's formulas, in RR, in its order of operations (a square is
        one rounding: x^2 = x*x).

        EXAMPLES::

            sage: EllipticCurve([1, 2, 3, 4, 5]).base_extend(RR).b_invariants()
            (9.00000000000000, 11.0000000000000, 29.0000000000000, 35.0000000000000)
        """
        a1, a2, a3, a4, a6 = self._a
        return (a1 * a1 + 4 * a2, 2 * a4 + a1 * a3, a3 * a3 + 4 * a6,
                a1 * a1 * a6 + 4 * a2 * a6 - a1 * a3 * a4 + a2 * (a3 * a3) - a4 * a4)

    def c_invariants(self):
        E = self._lost()
        if E:
            return tuple(map(_RR(), E.c_invariants()))
        b2, b4, b6, b8 = self.b_invariants()
        return (b2 * b2 - 24 * b4, -_cube(b2) + 36 * b2 * b4 - 216 * b6)

    def _exact_model(self):
        """Use the exact binary coefficients for changes of variables and roots."""
        from _sage_modular import EllipticCurve_rational_field
        return self._lost() or EllipticCurve_rational_field(tuple(c.exact_rational() for c in self._a))

    def period_lattice(self):
        """The period lattice (its omega() from the exact values of the
        coefficients).

        EXAMPLES::

            sage: EllipticCurve([-1, 0]).base_extend(RR).period_lattice()
            Period lattice associated to Elliptic Curve defined by y^2 = x^3 - 1.00000000000000*x over Real Field with 53 bits of precision
        """
        from _sage_ec_qq import _PeriodLattice
        return _PeriodLattice(self)

    def real_components(self):
        return 2 if self.discriminant() > 0 else 1

    @classmethod
    def _rounded(cls, exact):
        """The curve over QQ with each coefficient rounded once to RR.  It isn't singular, so it isn't refused when
        the discriminant computed from the rounded coefficients is 0: its invariants and models are then the exact
        curve's (_lost)."""
        self = object.__new__(cls)
        self._a = tuple(map(_RR(), exact.ainvs()))
        self._exact = exact
        return self

    def _lost(self):
        """The exact curve, where the rounded coefficients are those of a singular one, else None."""
        return self._exact if self._exact and self._discriminant() == 0 else None

    def short_weierstrass_model(self, complete_cube=True):
        """The curve over QQ's model (from the exact values of the coefficients), rounded once.

        EXAMPLES::

            sage: EllipticCurve(RR, [0, 0, 1, -1, 0]).short_weierstrass_model().ainvs()[3:]
            (-16.0000000000000, 16.0000000000000)
        """
        exact = self._exact_model()
        model = exact.short_weierstrass_model(complete_cube)
        return self if model is exact else self._rounded(model)

    def change_weierstrass_model(self, u, r=None, s=None, t=None):
        """Substitute x = u^2 X + r, y = u^3 Y + s u^2 X + t in the exact values of the coefficients, and round once.
        The four numbers may come as one list.

        EXAMPLES::

            sage: E = EllipticCurve(RR, [1, 1]); E.change_weierstrass_model(2, 2^53 + 1, 0, 0).ainvs()[1:4:2]
            (6.75539944105574e15, 1.52118072027388e31)
            sage: E.change_weierstrass_model([1, 1, 1, 1]) == E.change_weierstrass_model(1, 1, 1, 1)
            True
            sage: E.change_weierstrass_model(2, 2^53 + 1, 0, 0).discriminant() == E.discriminant()/2^12
            True
        """
        if r is s is t is None:
            u, r, s, t = u
        return self._rounded(self._exact_model().change_weierstrass_model(u, r, s, t))

    def is_isomorphic(self, other):
        if not isinstance(other, EllipticCurve_real_field):
            return False
        c4, c6 = self.c_invariants()
        d4, d6 = other.c_invariants()
        # A half-unit relative tolerance at 53 bits. Wider thresholds
        # conflate neighbours that the real field distinguishes. Round
        # each cube once, including those in the discriminant.
        j, k = self.j_invariant(), other.j_invariant()
        return (abs(j-k) <= max(abs(j), abs(k)) * 2.0**-54
                and (c4 == d4 or c4*d4 > 0) and (c6 == d6 or c6*d6 > 0))

    def discriminant(self):
        """-b2^2 b8 - 8 b4^3 - 27 b6^2 + 9 b2 b4 b6 in RR, each power rounded
        once, as Sage computes it.

        EXAMPLES::

            sage: E = EllipticCurve([-1, 0]).base_extend(RR); E.discriminant(), E.j_invariant()
            (64.0000000000000, 1728.00000000000)
            sage: E = EllipticCurve([0, -1821, 0, 1105347, -223648542]).base_extend(RR)
            sage: E.discriminant(), E.j_invariant()
            (16384.0000000000, 0.000000000000000)
        """
        E = self._lost()
        return _RR()(E.discriminant()) if E else self._discriminant()

    def _discriminant(self):
        b2, b4, b6, b8 = self.b_invariants()
        return -b2 * b2 * b8 - 8 * _cube(b4) - 27 * (b6 * b6) + 9 * b2 * b4 * b6

    def j_invariant(self):
        E = self._lost()
        return _RR()(E.j_invariant()) if E else _cube(self.c_invariants()[0]) / self._discriminant()

    def base_extend(self, R):
        """The curve itself over RR; over QQ (or ZZ) the rational curve with
        the coefficients QQ(a_i), when they are integers.

        EXAMPLES::

            sage: E = EllipticCurve([-1, 0]).base_extend(RR); E.base_extend(RR) is E, E.change_ring(QQ)
            (True, Elliptic Curve defined by y^2 = x^3 - x over Rational Field)
        """
        if _is_RR(R):
            return self
        from _sage_poly import QQ, ZZ
        if R is QQ or R is ZZ:
            a = [QQ(c) for c in self._a]
            if all(c.denominator == 1 for c in a):
                from _sage_modular import EllipticCurve
                return EllipticCurve([int(c) for c in a])
            raise NotImplementedError("elliptic curves over QQ with non-integral coefficients are not available in Sagebrush yet")
        raise NotImplementedError("elliptic curves over %s are not available in Sagebrush yet" % (R,))

    def change_ring(self, R):
        import _sage_ec_ff
        if _sage_ec_ff._is_modp_ring(R):
            return _sage_ec_ff.elliptic_curve(R, [R(c) for c in self._a])
        if isinstance(R, _sage_ec_ff._ff().FiniteField_ext):
            raise TypeError("cannot convert real coefficients to an extension field")
        return self.base_extend(R)

    def __call__(self, *args):
        """E(0), E(x, y), E((x, y)), E((x, y, z)) or a point; E(RR) is the group
        of points; coordinates not on the curve are a TypeError, checked exactly, as in Sage: even a
        computed point's rounded coordinates, given as numbers, may be refused
        (the point itself is accepted).  Projective coordinates are scaled
        by their last nonzero entry first, as Sage scales them, and all
        zeros is a ValueError.

        EXAMPLES::

            sage: E = EllipticCurve([-1, 0]).base_extend(RR); E(0), E(1, 0), E([2, 0, 2]), E([0, 2, 0])
            ((0.000000000000000 : 1.00000000000000 : 0.000000000000000), (1.00000000000000 : 0.000000000000000 : 1.00000000000000), (1.00000000000000 : 0.000000000000000 : 1.00000000000000), (0.000000000000000 : 1.00000000000000 : 0.000000000000000))
            sage: E([0, 0, 0])
            Traceback (most recent call last):
            ...
            ValueError: [0.000000000000000, 0.000000000000000, 0.000000000000000] does not define a valid projective point since all entries are zero
            sage: E(RR), E(EllipticCurve(ZZ, [-1, 0])(1, 0))
            (Abelian group of points on Elliptic Curve defined by y^2 = x^3 - 1.00000000000000*x over Real Field with 53 bits of precision, (1.00000000000000 : 0.000000000000000 : 1.00000000000000))
        """
        R = _RR()
        if len(args) == 1:
            t = args[0]
            if isinstance(t, EllipticCurvePoint_real_field) and t._E == self:
                return t
            import _sage_ec_ff as ff
            if ff._is_point(t):
                args = ff.projective_coordinates(t)
            elif not isinstance(t, (list, tuple)) and ff._is_ring(t):
                # (RR maps to the real fields of less precision and to the complex ones)
                return ff.points_over(t, R, lambda K: repr(K).startswith(("Real ", "Complex ")),
                                      lambda: ff.point_set(self), self)
            else:
                t = ff._one_argument(t)
                if isinstance(t, (list, tuple)):
                    args = t
                elif hasattr(t, "__len__") or t != 0:
                    raise TypeError("v (=(%r,)) must have 3 components" % (t,))
                else:
                    return EllipticCurvePoint_real_field(self, (R(0), R(1), R(0)))
        if len(args) not in (2, 3):
            raise TypeError("v (=%r) must have 3 components" % (args,))
        c = [R(t) for t in args]
        if len(c) == 2:
            c.append(R(1))
        k = max((i for i in range(3) if c[i] != 0), default=None)
        if k is None:
            raise ValueError("%s does not define a valid projective point since all entries are zero" % (c,))
        if c[k] != 1:
            # (the entries before the last nonzero one divided by it, that
            # one 1; a NaN is nonzero)
            c = [c[i] / c[k] for i in range(k)] + [R(1)] + c[k + 1:]
        x, y, z = c
        a1, a2, a3, a4, a6 = self._a
        if z == 0:
            if x != 0:
                raise TypeError("Coordinates %s do not define a point on %r" % (c, self))
            return EllipticCurvePoint_real_field(self, (R(0), R(1), R(0)))
        # (Sage's check: the terms summed in this order, from the left, with
        # x^3 rounded once, so a point (x, 0) of y^2 = x^3 - x**3 is
        # accepted; measured on 9,735 points of random curves)
        if a1 * (x * y) + a3 * y + y * y - _cube(x) - a2 * (x * x) - a4 * x - a6 != 0:
            raise TypeError("Coordinates %s do not define a point on %r" % (c, self))
        return EllipticCurvePoint_real_field(self, (x, y, z))

    def zero(self):
        return self(0)

    def point(self, P, check=True):
        """The point P, as E(P); it is checked whatever ``check`` says."""
        return self(P)

    def __contains__(self, t):
        """Whether t is a point of this curve, or its coordinates.

        EXAMPLES::

            sage: E = EllipticCurve(RR, [1, 1]); E(0, 1) in E, (0, 1) in E, 0 in E, (0, 2) in E, E(0, 1) in EllipticCurve(RR, [1, 2])
            (True, True, True, False, False)
        """
        if isinstance(t, EllipticCurvePoint_real_field):
            return t._E == self
        import _sage_ec_ff as ff
        if ff._is_other_point(t) or not isinstance(t, (list, tuple)) and ff._is_ring(t):
            return False
        try:
            self(t)
            return True
        except (TypeError, ValueError, ZeroDivisionError):
            return False

    def lift_x(self, x, all=False):
        """The points with x-coordinate x (Sage's: the y's from
        D = b^2 + 4f, sorted; one point when D = 0, none when D < 0, two
        with y NaN when D is NaN).  D and its square root are RR's, past the
        doubles too.

        EXAMPLES::

            sage: E = EllipticCurve([-1, 0]).base_extend(RR)
            sage: E.lift_x(RR(0.5), all=True), E.lift_x(1)
            ([], (1.00000000000000 : 0.000000000000000 : 1.00000000000000))
            sage: E.lift_x(RR(2)^341)[1], len(E.lift_x(-RR(2)^-1077, all=True))
            (-9.48075190810918e153, 2)
            sage: E.lift_x(RR(0.5))
            Traceback (most recent call last):
            ...
            ValueError: No point with x-coordinate 0.500000000000000 on Elliptic Curve defined by y^2 = x^3 - 1.00000000000000*x over Real Field with 53 bits of precision
            sage: E.lift_x(GF(5)(1))
            Traceback (most recent call last):
            ...
            TypeError: Unable to construct a point with x in Finite Field of size 5 over Real Field with 53 bits of precision
            sage: E.lift_x(CC(2))  # sagebrush only (Sage: a point over CC)
            Traceback (most recent call last):
            ...
            NotImplementedError: elliptic curves over Complex Field with 53 bits of precision are not available in Sagebrush yet
            sage: E.lift_x(CDF(2))  # sagebrush only (Sage: a point over CDF)
            Traceback (most recent call last):
            ...
            NotImplementedError: elliptic curves over Complex Double Field are not available in Sagebrush yet
        """
        import _sage_ff
        if isinstance(x, str):
            raise AttributeError("'str' object has no attribute 'parent'")
        if isinstance(x, (_sage_ff.IntegerMod, _sage_ff.FiniteFieldElement)):
            raise TypeError("Unable to construct a point with x in %s over %s" % (x.parent(), _RR_NAME))
        if isinstance(x, complex) or type(x).__name__ in ("ComplexNumberMP", "ComplexDoubleElement"):
            # (Sage: the points over x's field, on the curve extended to it)
            F = x.parent() if hasattr(x, "parent") else "Complex Field with 53 bits of precision"
            raise NotImplementedError("elliptic curves over %s are not available in Sagebrush yet" % (F,))
        R = _RR()
        x = R(x)
        a1, a2, a3, a4, a6 = self._a
        b = a1 * x + a3
        f = ((x + a2) * x + a4) * x + a6
        D = b * b + 4 * f
        ys = []
        if D != D:
            nan = R(float("nan"))
            ys = [nan, nan]
        elif D >= 0:
            d = D.sqrt()
            ds = [d] if d == 0 else [d, -d]
            ys = sorted((-b + t) / 2 for t in ds)
        one = R(1)
        if ys:
            if all:
                return [EllipticCurvePoint_real_field(self, (x, y, one)) for y in ys]
            return EllipticCurvePoint_real_field(self, (x, ys[0], one))
        if all:
            return []
        raise ValueError("No point with x-coordinate %s on %s" % (x, self))

    def plot(self, *args, **kwds):
        """The real points, drawn as for a curve over QQ (Sage's ranges)."""
        from _sage_modular import EllipticCurve_rational_field
        return EllipticCurve_rational_field.plot(self, *args, **kwds)


class EllipticCurvePoint_real_field:
    """A point of an elliptic curve over RR, (x : y : z) with z = 1 or the
    identity (0 : 1 : 0); the group law is Sage's (_add_ of
    EllipticCurvePoint_field), in floating point.

    EXAMPLES::

        sage: E = EllipticCurve([-1, 0]).base_extend(RR)
        sage: P = E.lift_x(RR(-0.5)); Q = E.lift_x(RR(1.1))
        sage: P + Q, 2 * P, P - P
        ((-0.593219728949398 : 0.620048372025317 : 1.00000000000000), (1.04166666666667 : 0.297681045129900 : 1.00000000000000), (0.000000000000000 : 1.00000000000000 : 0.000000000000000))
        sage: E(0).xy()
        (NaN, +infinity)
    """

    def __init__(self, E, coords):
        self._E = E
        self._c = tuple(coords)

    def curve(self):
        return self._E

    def parent(self):
        from _sage_ec_ff import point_set
        return point_set(self._E)

    def __getitem__(self, i):
        return self._c[i]

    def __iter__(self):
        return iter(self._c)

    def __len__(self):
        return 3

    def __repr__(self):
        return "(%r : %r : %r)" % self._c

    def division_points(self, n):
        from _sage_modular import _exact_int
        n = _exact_int(n, "n")
        if n == 0:
            return [self] if self.is_zero() else []
        if abs(n) == 1:
            return [self if n > 0 else -self]
        raise NotImplementedError("division_points over RR supports only multiplication by 0 or a unit")

    def is_zero(self):
        return self._c[2] == 0

    def __bool__(self):
        return not self.is_zero()

    def xy(self):
        x, y, z = self._c
        if z == 1:
            return x, y
        R = _RR()
        if z == 0:
            # (Sage: 0/0 and 1/0 in RR)
            return R(float("nan")), R(float("inf"))
        return x / z, y / z

    def __eq__(self, other):
        if not isinstance(other, EllipticCurvePoint_real_field):
            return other == 0 and self.is_zero() if isinstance(other, int) else False
        return other._E == self._E and other._c == self._c

    def __ne__(self, other):
        return not self.__eq__(other)

    def __hash__(self):
        return hash(("ECpoint_RR", self._c))

    def __neg__(self):
        if self.is_zero():
            return self
        a1, a2, a3, a4, a6 = self._E._a
        x, y, z = self._c
        return EllipticCurvePoint_real_field(self._E, (x, -y - a1 * x - a3, z))

    def _integer_sum(self, n, left, op="+"):
        # (Sage: the integer 0 and float(0) are the identity; any other
        # integer has no common parent with the points)
        if n == 0:
            return self
        names = ("'Integer Ring'", "'%r'" % (self.parent(),))
        raise TypeError("unsupported operand parent(s) for %s: %s and %s" % ((op,) + (names if left else names[::-1])))

    def __radd__(self, other):
        if isinstance(other, int) or type(other) is float and other == 0:
            return self._integer_sum(other, True)
        return NotImplemented

    def __rsub__(self, other):
        # (0 - P is -P)
        if isinstance(other, int) or type(other) is float and other == 0:
            return (-self)._integer_sum(other, True, "-")
        return NotImplemented

    def __add__(self, other):
        """The group law; the integer 0 is the identity, so sum() works.

        EXAMPLES::

            sage: E = EllipticCurve([-1, 0]).base_extend(RR); P = E(1, 0)
            sage: 0 + P, P + 0, sum([P, P])
            ((1.00000000000000 : 0.000000000000000 : 1.00000000000000), (1.00000000000000 : 0.000000000000000 : 1.00000000000000), (0.000000000000000 : 1.00000000000000 : 0.000000000000000))
        """
        if isinstance(other, int) or type(other) is float and other == 0:
            return self._integer_sum(other, False)
        if not isinstance(other, EllipticCurvePoint_real_field) or other._E != self._E:
            return NotImplemented
        if self.is_zero():
            return other
        if other.is_zero():
            return self
        E = self._E
        a1, a2, a3, a4, a6 = E._a
        x1, y1 = self.xy()
        x2, y2 = other.xy()
        if x1 == x2 and y1 == -y2 - a1 * x2 - a3:
            return E(0)
        if x1 == x2 and y1 == y2:
            m = (3 * x1 * x1 + 2 * a2 * x1 + a4 - a1 * y1) / (2 * y1 + a1 * x1 + a3)
        else:
            m = (y1 - y2) / (x1 - x2)
        x3 = -x1 - x2 - a2 + m * (m + a1)
        y3 = -y1 - a3 - a1 * x3 + m * (x1 - x3)
        return EllipticCurvePoint_real_field(E, (x3, y3, _RR()(1)))

    def __sub__(self, other):
        if isinstance(other, int):
            return self._integer_sum(other, False, "-")
        return self + -other

    def __mul__(self, n):
        """n * P for an integer n, as Sage adds: the binary expansion of n
        from its lowest bit, P + 2P + 4P + ..., with 3P = 2P + P.  In
        floating point the chain matters: 7P over RR is (P + 2P) + 4P, which
        need not be 2(2P + P) + P.  An integral rational or a residue is its
        integer; a fraction or a real is refused with Sage's TypeError.

        EXAMPLES::

            sage: E = EllipticCurve([0, 1, 0, -1, 0]).base_extend(RR); P = E.lift_x(RR("1.000000000000001"))
            sage: 7*P, 3*P == (P + P) + P, (-2)*P == (-P)*2
            ((0.000000000000000 : 0.000000000000000 : 1.00000000000000), True, True)
            sage: P * (1/2)
            Traceback (most recent call last):
            ...
            TypeError: unsupported operand type(s) for &: 'sage.rings.rational.Rational' and 'int'
        """
        if isinstance(n, EllipticCurvePoint_real_field):
            return NotImplemented
        n = _multiplier(n)
        if n is None:
            return NotImplemented
        if n < 0:
            # (the chain on -P, as Sage: not always -(|n| P) in floating point)
            return (-self) * -n
        if n == 0:
            return self._E(0)
        if n == 3:
            return (self + self) + self
        acc = None
        Q = self
        while n:
            if n & 1:
                acc = Q if acc is None else acc + Q
            n >>= 1
            if n:
                Q = Q + Q
        return acc

    def __rmul__(self, n):
        if type(n) is float:
            raise TypeError("unsupported operand type(s) for *: 'float' and 'EllipticCurvePoint_field'")
        return self.__mul__(n)


def _multiplier(n):
    """n as an int, as Sage takes a point's multiplier: an integer (True is
    1), an integral rational, or a residue's lift; Sage's TypeError for a
    fraction or a real (its binary expansion meets n & 1) and for text or
    a list (its sign test meets n < 0); None for any other operand."""
    import _sage_ff
    from fractions import Fraction
    import _sage_lang
    if isinstance(n, int):
        return int(n)
    if isinstance(n, Fraction):
        if n.denominator == 1:
            return int(n)
        name = "sage.rings.rational.Rational"
    elif isinstance(n, (_sage_ff.IntegerMod, _sage_ff.FiniteFieldElement)):
        # (a residue, or an element of a prime field: its lift; an element
        # of a field of q = p^k elements has none)
        if hasattr(n, "lift"):
            return int(n.lift())
        name = "sage.rings.finite_rings.element_givaro.FiniteField_givaroElement"
    elif isinstance(n, (str, list, tuple)):
        raise TypeError("'<' not supported between instances of '%s' and 'int'" % type(n).__name__)
    elif isinstance(n, _sage_lang._RealLiteral):
        name = "sage.rings.real_mpfr.RealLiteral"
    elif isinstance(n, _sage_lang.RealNumber):
        name = "sage.rings.real_mpfr.RealNumber"
    elif isinstance(n, float):
        # (a Python float is an RDF element here, as in Sage)
        name = "sage.rings.real_double_element_gsl.RealDoubleElement_gsl"
    elif isinstance(n, complex):
        name = "sage.rings.complex_mpfr.ComplexNumber"
    else:
        return None
    raise TypeError("unsupported operand type(s) for &: '%s' and 'int'" % name)
