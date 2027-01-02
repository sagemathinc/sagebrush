"""Lazy helpers for rational elliptic curves and their period lattices."""

from _sage_modular import (EllipticCurve, EllipticCurvePoint, EllipticCurve_rational_field,
                           _cremona, _is_RR, _legendre, _qfrac, _zz_int)


def _isogeny_members(label):
    """Breadth-first order from the chosen curve in its prime-isogeny graph."""
    from _cremona_small import ISOGENIES
    name = label.rstrip("0123456789")
    for line in ISOGENIES.splitlines():
        graph, *classes = line.split()
        if name in classes:
            edges = graph.split(",")
            order = [label[len(name):]]
            for i in order:
                for j in edges[int(i)-1]:
                    if j not in order:
                        order.append(j)
            return [name + i for i in order]
    return [label] + [l for l in (name + "1", name + "2") if l != label and l in _cremona()[0]]


class _IsogenyClass:
    def __init__(self, name, curves):
        self._name = name
        self.curves = tuple(curves)

    def __eq__(self, other):
        return isinstance(other, _IsogenyClass) and set(self.curves) == set(other.curves)

    def __hash__(self):
        return hash(frozenset(self.curves))

    def __repr__(self):
        return self._name

    def __len__(self):
        return len(self.curves)

    def __iter__(self):
        return iter(self.curves)

    def __getitem__(self, i):
        return self.curves[i]


class KodairaSymbol_class:
    def __init__(self, value):
        self._value = value

    def __repr__(self):
        return self._value

    def __eq__(self, other):
        return isinstance(other, KodairaSymbol_class) and self._value == other._value

    def __hash__(self):
        return hash(self._value)


class _LocalData:
    """Tate, Algorithm for Determining the Type of a Singular Fiber in an
    Elliptic Pencil; Cremona, Algorithms for Modular Elliptic Curves.
    """
    def __init__(self, E, p):
        import _sage_ec as ec
        from sage_all import Integer
        self._p = Integer(p)
        self._model = E.minimal_model()
        a = self._model._a
        kod, f, c = self._model._ld().get(p, ("I0", 0, 1))
        self._symbol = KodairaSymbol_class(kod)
        self._f = Integer(f)
        self._c = Integer(c)
        self._v = Integer(ec._v(ec._disc(a), p))

    def __eq__(self, other):
        return isinstance(other, _LocalData) and (self._model, self._p) == (other._model, other._p)

    def __hash__(self):
        return hash((self._model, self._p))

    def prime(self):
        from sage_all import ZZ
        return ZZ.ideal(self._p)

    def minimal_model(self):
        return self._model

    def kodaira_symbol(self):
        return self._symbol

    def conductor_valuation(self):
        return self._f

    def discriminant_valuation(self):
        return self._v

    def tamagawa_number(self):
        return self._c

    def tamagawa_exponent(self):
        if self._c == 4 and str(self._symbol).endswith("*") and int(str(self._symbol)[1:-1]) % 2 == 0:
            return self._c // 2
        return self._c

    def has_good_reduction(self):
        return self._f == 0

    def has_bad_reduction(self):
        return self._f != 0

    def has_additive_reduction(self):
        return self._f >= 2

    def has_multiplicative_reduction(self):
        return self._f == 1

    def bad_reduction_type(self):
        if self.has_good_reduction():
            return None
        if self.has_additive_reduction():
            return 0
        if self._p > 3:
            return _legendre(-int(self._model.c6()), int(self._p))
        return self._model.ap(self._p)

    def has_split_multiplicative_reduction(self):
        return self.bad_reduction_type() == 1

    def has_nonsplit_multiplicative_reduction(self):
        return self.bad_reduction_type() == -1

    def __repr__(self):
        kind = {None: "good", 0: "bad additive", 1: "bad split multiplicative",
                -1: "bad non-split multiplicative"}[self.bad_reduction_type()]
        return ("Local data at %s:\nReduction type: %s\nLocal minimal model: %s\n"
                "Minimal discriminant valuation: %s\nConductor exponent: %s\n"
                "Kodaira Symbol: %s\nTamagawa Number: %s"
                % (self.prime(), kind, self._model, self._v, self._f, self._symbol, self._c))


class _PeriodLattice:
    def __init__(self, E):
        self._E = E

    def __eq__(self, other):
        return isinstance(other, _PeriodLattice) and self._E == other._E

    def __hash__(self):
        return hash(self._E)

    def basis(self, prec=None):
        """Real period first, second period in the upper half plane."""
        import _sage_ec as ec
        from sage_all import RR, CC
        if prec not in (None, 53):
            raise NotImplementedError("period_lattice().basis supports 53 bits")
        E = self._E._exact_model() if _is_RR(self._E.base_ring()) else self._E
        # Close roots can exhaust the fractional bits when bounding the
        # gaps. Double up to 1600 bits, retaining the same requirement
        # that both endpoints round identically for both periods.
        for bits in (200, 400, 800, 1600):
            try:
                w, im = ec.period_basis(E._a, bits)
                break
            except ArithmeticError:
                if bits == 1600:
                    raise
        return RR(w), CC(w/2 if E.real_components() == 1 else 0, im)

    def real_period(self, prec=None):
        return self.basis(prec)[0]

    def omega(self, prec=None):
        """The least positive real period of this model's invariant
        differential times the number of components of E(R), in
        RealField(prec) (53 bits by default), correctly rounded from the
        engine's balls.  It is of the model itself: a model scaled by u
        (a_i -> u^i a_i) has its period divided by u, as in Sage.

        EXAMPLES::

            sage: EllipticCurve('11a1').period_lattice().omega()
            1.26920930427955
            sage: EllipticCurve('37a1').period_lattice().omega()
            5.98691729246392
            sage: EllipticCurve([-16, 0]).period_lattice().omega(), EllipticCurve([-1, 0]).period_lattice().omega(100)
            (2.62205755429212, 5.2441151085842396209296791798)
            sage: EllipticCurve([-1, 0]).base_extend(RR).period_lattice().omega()
            5.24411510858424

        Two real roots 2^-199 apart (Sage 10.10's value of this model over
        RealField(1024), rounded to RR, is 5.20203938628368e-58)::

            sage: A = 2^400; EllipticCurve([0, A - 2, 0, 1 - 2*A, A - 1]).period_lattice().omega()  # sagebrush only
            5.20203938628368e-58
        """
        import _sage_ec as _ec
        from fractions import Fraction
        # (Sage's int(prec): 53/2 is 26, RR(53.7) is 53; text is refused)
        if isinstance(prec, (str, bytes)):
            raise TypeError("an integer is required")
        p = 53 if prec is None else int(prec)
        if not 1 <= p <= 9223372036854775551:
            raise ValueError("prec (=%s) must be >= 1 and <= 9223372036854775551" % (prec,))
        a, u = self._integral_model()
        return _ec.real_period_rounded(a, p, Fraction(u))

    def _integral_model(self):
        """(a, u): an integral model a_i' = u^i a_i of the curve (exact: the
        coefficients of a curve over RR are dyadic) and u, so that
        Omega_E = u Omega_E'."""
        from fractions import Fraction
        from math import lcm
        a = [Fraction(c) if isinstance(c, (int, Fraction)) else Fraction(c.exact_rational()) for c in self._E._a]
        u = 1
        for i, c in zip((1, 2, 3, 4, 6), a):
            d = c.denominator
            if d & (d - 1) == 0:
                # (d = 2^e is cleared by 2^(i k) once i k >= e)
                u = lcm(u, 1 << -(-(d.bit_length() - 1) // i))
            else:
                u = lcm(u, d)
        return [int(c * u ** i) for i, c in zip((1, 2, 3, 4, 6), a)], u

    def elliptic_exponential(self, z, to_curve=True):
        """The image of z in C/Lambda: the point (x : y : 1) of the curve over
        RR with x = wp(z) - b2/12, y = (wp'(z) - a1 x - a3)/2, or with
        to_curve=False the pair (wp(z), wp'(z)), real or complex, at z's own
        precision. Each value is rounded once from a longer computation.
        A z that is a nonzero lattice point up to its last bits gives the
        point at infinity, as in Sage. Curves over CC and over a RealField(n)
        are not in Sagebrush yet, so those points are refused; their numbers
        are given by to_curve=False.

        EXAMPLES::

            sage: E = EllipticCurve('389a1'); L = E.period_lattice()
            sage: L.elliptic_exponential(0.3)
            (10.8186831262514 : -37.4041658070120 : 1.00000000000000)
            sage: L.elliptic_exponential(0.3, to_curve=False)
            (11.1520164595847, -73.8083316140240)
            sage: L.elliptic_exponential(0), L.elliptic_exponential(L.basis()[0])
            ((0.000000000000000 : 1.00000000000000 : 0.000000000000000), (0.000000000000000 : 1.00000000000000 : 0.000000000000000))
            sage: EllipticCurve([1,2,3,4,5]).period_lattice().elliptic_exponential(CC(0.3, 0.2), to_curve=False)
            (2.92680708728421 - 7.19908952696351*I, 7.74853747059632 + 41.4667611074897*I)
            sage: L.elliptic_exponential(CC(0.3, 0.2))  # sagebrush only
            Traceback (most recent call last):
            ...
            NotImplementedError: elliptic_exponential: points over Complex Field with 53 bits of precision are not available in Sagebrush yet; to_curve=False gives the values of the Weierstrass function and its derivative
        """
        from sage_all import RR, RealField, ComplexField
        z, p, real = _exponent_argument(z)
        F = RealField(p) if real else ComplexField(p)
        E = self._E
        if to_curve and not (real and p == 53):
            raise NotImplementedError("elliptic_exponential: points over %s are not available in Sagebrush yet; "
                                      "to_curve=False gives the values of the Weierstrass function and its derivative" % (F,))
        a = [_exact(c) for c in E._a]
        C = None
        if to_curve:
            C = E if _is_RR(E.base_ring()) else E.base_extend(RR)
        v = _exponential(a, z, p, real, to_curve)
        if v is None:
            if to_curve:
                return C.zero()
            inf = ComplexField(p)(float("inf"))
            return inf, inf
        if to_curve:
            from _sage_ec_rr import EllipticCurvePoint_real_field
            return EllipticCurvePoint_real_field(C, [RR(v[0]), RR(v[1]), RR(1)])
        return v

    def __repr__(self):
        return "Period lattice associated to %r" % (self._E,)


def _exact(c):
    """The coefficient or real number c as an exact Fraction."""
    from fractions import Fraction
    return Fraction(c) if isinstance(c, (int, Fraction)) else Fraction(c.exact_rational())


def _exponent_argument(z):
    """((re, im), p, real): the exact parts of z, its precision (53 bits for
    a number without one, rounded to it as Sage does) and whether it is
    real."""
    from sage_all import RR, CC, RealField, ComplexField, parent
    if isinstance(z, (str, bytes)):
        raise TypeError("elliptic_exponential: %r is not a number" % (z,))
    P = parent(z)
    p = 53
    if hasattr(P, "prec") and not isinstance(z, (int, float, complex)):
        p = int(P.prec())
    real = True
    try:
        w = (RR if p == 53 else RealField(p))(z)
    except (TypeError, ValueError):
        real = False
    if type(z) is complex or type(z).__name__ in ("ComplexNumberMP", "ComplexDoubleElement"):
        real = False
    if not real:
        w = (CC if p == 53 else ComplexField(p))(z)
    parts = (w,) if real else (w.real(), w.imag())
    if any(t != t or t - t != 0 for t in parts):
        raise ValueError("elliptic_exponential: %s is not a finite number" % (z,))
    parts = [_exact(t) for t in parts]
    im = parts[1] if len(parts) == 2 else 0
    return (parts[0], im), p, not im


def _log2(q):
    """An integer e with 2^(e-1) < |q| < 2^(e+1), for a nonzero rational."""
    return abs(q.numerator).bit_length() - q.denominator.bit_length()


def _exponential(a, z, p, real, to_curve):
    """(x, y), or (wp, wp') if not to_curve, at the exact z = (re, im), each
    component rounded to p bits; None at a lattice point.

    wp has the Laurent series z^-2 + sum c_k z^(2k-2) with c_2 = g2/20,
    c_3 = g3/28 and c_k = 3/((2k+1)(k-3)) sum_{m=2}^{k-2} c_m c_{k-m} (DLMF
    23.9.5). If M is at least
    |c_2|^(1/4) and |c_3|^(1/6), then |c_k| <= M^(2k) by induction, so the
    series is summed at z/2^n with |z/2^n| M <= 2^-6, and the duplication
    formula is applied n times.

    Everything is an interval, the series' tail included, so a component is
    given once both ends of its interval round to the same number; until then
    the precision is doubled. A component that is exactly 0 never gets there,
    and is known beforehand: for an imaginary z, wp is real and wp'
    imaginary (wp(conj z) = conj wp(z), wp even and wp' odd); for g3 = 0 and
    z = (1 +- i) t, conj z = -+i z and wp(iz) = -wp(z), so wp is imaginary."""
    from fractions import Fraction
    from sage_all import QQ, RealField, ComplexField, RealIntervalField
    a1, a2, a3, a4, a6 = a
    b2 = a1*a1 + 4*a2
    b4 = 2*a4 + a1*a3
    b6 = a3*a3 + 4*a6
    g2 = Fraction(b2*b2 - 24*b4) / 12
    g3 = Fraction(-b2**3 + 36*b2*b4 - 216*b6) / 216
    size = max(abs(z[0]), abs(z[1]))
    if not size:
        return None
    # (M = 2^m; the coefficients aren't both 0 on a nonsingular curve)
    m = max(-(-(_log2(c / d) + 1) // w) for c, d, w in ((g2, 20, 4), (g3, 28, 6)) if c)
    top = _log2(size) + 2  # (|z| < 2^top)
    n = max(0, top + m + 6)
    small = n - top - m    # (|z/2^n| M < 2^-small)

    def values(wp):
        """The intervals of (wp, x or wp, y or wp') at wp bits."""
        K = RealIntervalField(wp)
        N = _Intervals(K, real)

        def num(q):
            return K(QQ(q))
        t = N.make(num(z[0] / 2**n), num(z[1] / 2**n))
        c = [None, None, num(g2 / 20), num(g3 / 28)]
        while 2 * small * (len(c) - 1) < wp + 8:
            k = len(c)
            c.append(3 * sum((c[i] * c[k-i] for i in range(3, k-1)), c[2] * c[k-2]) / ((2*k + 1) * (k - 3)))
        s = N.mul(t, t)
        u = d = N.make(K(0), K(0))
        for k in range(len(c) - 1, 1, -1):
            u = N.shift(N.mul(u, s), c[k])
            d = N.shift(N.mul(d, s), (2*k - 2) * c[k])
        # The terms from k0 = len(c) on, q = (|t| M)^2 <= 4^-small and r = 1/|t|: the sums of |c_k| |t|^(2k-2) and of
        # (2k-2) |c_k| |t|^(2k-3) are at most r^2 q^k0/(1-q) and 2 r^3 q^k0 (k0-1+q/(1-q))/(1-q), so with q <= 1/4096
        # they are at most 2 r^2 q^k0 and 4 k0 r^3 q^k0
        k0, e = len(c), 2 * small * len(c)
        r = Fraction(2)**(n + 2 - _log2(size))  # (|t| >= size/2^n > 2^(_log2(size) - 1 - n))
        u = N.widen(N.add(N.mul(u, s), N.div(N.one, s)), num(2 * r**2 / Fraction(2)**e))
        d = N.add(N.mul(d, t), N.scale(N.div(N.one, N.mul(s, t)), -2))
        d = N.widen(d, num(4 * k0 * r**3 / Fraction(2)**e))
        G = num(g2)
        for _ in range(n):
            l = N.div(N.shift(N.scale(N.mul(u, u), 12), -G), N.scale(d, 2))
            v = N.add(N.scale(N.mul(l, l), num(Fraction(1, 4))), N.scale(u, -2))
            d = N.add(N.mul(l, N.add(u, N.scale(v, -1))), N.scale(d, -1))
            u = v
        if to_curve:
            x = N.shift(u, -num(Fraction(b2) / 12))
            return u, (x, N.scale(N.shift(N.add(d, N.scale(x, -num(a1))), -num(a3)), num(Fraction(1, 2))))
        return u, (u, d)

    R = RealField(p)
    if real:
        exact = (False,), (False,)
    else:
        exact = (not g3 and abs(z[0]) == abs(z[1]), not z[0]), (not z[0], False)

    def rounded(v, zero):
        """The interval v rounded, or None if its ends round to two numbers."""
        if zero:
            return R(0)
        lo, hi = R(v.lower()), R(v.upper())
        return lo if lo == hi and lo and lo - lo == 0 else None

    # The distance of z from the nearest lattice point is about |wp|^(-1/2)
    # if that is small; the point is at infinity if it is within 4 to 8 units in
    # the last place of z, and the lattice point isn't 0.
    ulp = _log2(size) - p + 1
    close = ulp + 2 + m < -6 and top + m > 0
    wp = p + 40 + 2 * n
    while True:
        try:
            u, pair = values(wp)
        except ZeroDivisionError:  # (a divisor's interval has 0 in it)
            wp *= 2
            continue
        if close and _far(u, Fraction(4)**-(ulp + 2)):
            return None
        now = [[rounded(t, zero) for t, zero in zip(v, zeros)] for v, zeros in zip(pair, exact)]
        if all(t is not None for v in now for t in v):
            break
        wp *= 2
    if real:
        return tuple(v[0] for v in now)
    C = ComplexField(p)
    return tuple(C(*t) for t in now)


def _far(u, bound):
    """Whether |u| >= bound for every u in the intervals of its parts."""
    q = 0
    for t in u:
        lo, hi = t.lower(), t.upper()
        if lo - lo != 0 or hi - hi != 0:
            return False
        if lo > 0 or hi < 0:
            q += min(abs(lo.exact_rational()), abs(hi.exact_rational()))**2
    return q >= bound**2


class _Intervals:
    """Arithmetic on real or complex numbers whose parts, one or two, are intervals of the field K."""

    def __init__(self, K, real):
        self.real, self.unit = real, K(-1, 1)
        self.one = self.make(K(1), K(0))

    def make(self, x, y):
        return (x,) if self.real else (x, y)

    def add(self, a, b):
        return tuple(x + y for x, y in zip(a, b))

    def shift(self, a, c):
        """a + c, c real."""
        return (a[0] + c, *a[1:])

    def scale(self, a, c):
        """a c, c real."""
        return tuple(x * c for x in a)

    def widen(self, a, r):
        """a with the error r in each part."""
        return tuple(x + self.unit * r for x in a)

    def mul(self, a, b):
        if self.real:
            return (a[0] * b[0],)
        return a[0]*b[0] - a[1]*b[1], a[0]*b[1] + a[1]*b[0]

    def div(self, a, b):
        if self.real:
            return (a[0] / b[0],)
        q = b[0]*b[0] + b[1]*b[1]
        x, y = self.mul(a, (b[0], -b[1]))
        return x / q, y / q


def _number_field(coefficients):
    """The number field of a curve given by its coefficients only, when one of them is an element of one (rational
    ones were read as rationals once, and the curve was over QQ), else None.  Relative fields are refused."""
    names = [type(t).__name__ for t in coefficients]
    for t, name in zip(coefficients, names):
        if name in ("_RelativeElement", "_TowerElement"):
            import _sage_ec_ff
            _sage_ec_ff.elliptic_curve(t.parent(), [0, 1])  # (its refusal, in its words)
    if "NumberFieldElement" not in names and "_OrderElement" not in names:
        return None
    from _sage_ec_nf import common_field
    return common_field(coefficients)


# (Sage's classes of complex values, in its TypeError for ZZ: CDF's, else
# ComplexField's)
_COMPLEX_CLASS = {"ComplexDoubleElement": "sage.rings.complex_double.ComplexDoubleElement"}


def _check_coefficients(x, y):
    """Sage's error for the first coefficient in y that the explicit ring x
    (QQ or ZZ) refuses, each coefficient in turn, as Sage converts them: a
    complex one is a TypeError (never a curve over CC), a non-finite float
    QQ's ValueError or ZZ's int() error, and over ZZ a non-integral value
    the error for its kind (EllipticCurve(ZZ, [1/2, RDF(inf)]) is the
    rational's)."""
    import _sage_real
    import _sage_lang
    from fractions import Fraction
    from _sage_poly import QQ, ZZ
    for t in y:
        if isinstance(t, complex) or type(t).__name__ in ("ComplexNumberMP", "ComplexDoubleElement"):
            if x is QQ:
                raise TypeError("unable to convert %s to a rational" % (t,))
            cls = "complex" if type(t) is complex else _COMPLEX_CLASS.get(type(t).__name__, "sage.rings.complex_mpfr.ComplexNumber")
            raise TypeError("unable to coerce <class '%s'> to an integer" % cls)
        if isinstance(t, float) and (t != t or t in (float("inf"), float("-inf"))):
            if x is QQ:
                raise ValueError("cannot convert NaN or infinity to rational number")
            int(t)
        if x is ZZ:
            if isinstance(t, Fraction) and not isinstance(t, int) and t.denominator != 1:
                if type(t) is Fraction:
                    # (Python's own fraction: Sage's coercion message)
                    raise TypeError("unable to coerce <class 'fractions.Fraction'> to an integer")
                raise TypeError("no conversion of this rational to integer")
            if isinstance(t, _sage_real.RealNumberMP):
                # (another precision's real, its infinities and NaN
                # included, is RR's error)
                try:
                    integral = t == int(t)
                except (ValueError, OverflowError):
                    integral = False
                if not integral:
                    raise TypeError("Attempt to coerce non-integral RealNumber to Integer")
            elif isinstance(t, float) and t == t and t != int(t):
                if isinstance(t, _sage_lang.RealNumber):
                    raise TypeError("Attempt to coerce non-integral RealNumber to Integer")
                raise TypeError("cannot convert non-integral float to integer")


def construct(x, y, j, minimal_twist):
    import re as _re
    from fractions import Fraction
    import _sage_ff
    from _sage_modular import _coefficients
    from _sage_poly import QQ, ZZ
    if j is not None:
        if x is None:
            x = _number_field((j,))
        import _sage_ec as ec
        if y is not None:
            raise TypeError("unexpected coefficients with j")
        if x is None and isinstance(j, (_sage_ff.IntegerMod, _sage_ff.FiniteFieldElement, float)):
            from sage_all import RR, parent
            x = RR if isinstance(j, float) else parent(j)
        if x is None or x is QQ or x is ZZ:
            # (QQ of a real number: the simplest fraction that rounds to it)
            real = isinstance(j, float) or type(j).__name__ in ("RealNumberMP", "_RealLiteralMP")
            q = _qfrac(QQ(j) if real else j)
            if x is ZZ and q.denominator != 1:
                raise ValueError("First parameter must be a ring containing %s" % (j,))
            a = ec.from_j(q, minimal_twist)
            return EllipticCurve(ZZ, a) if x is ZZ else EllipticCurve_rational_field(a)
        if type(x).__name__ == "NumberField_absolute":
            from _sage_ec_nf import from_j
            return from_j(x, j)
        if not (_is_RR(x) or isinstance(x, (_sage_ff.IntegerModRing_, _sage_ff.FiniteField_ext))):
            raise NotImplementedError("j construction requires QQ, RR or a finite field")
        if isinstance(x, _sage_ff.IntegerModRing_):
            from sage_all import is_prime
            if not is_prime(x._n):
                raise TypeError("self must be an integral domain")
        try:
            j = x(j)
        except ZeroDivisionError:
            raise ValueError("First parameter must be a ring containing %s" % (j,)) from None
        p = 0 if _is_RR(x) else x.characteristic()
        if p == 2:
            a = [1, 0, 0, 0, 1/j] if j else [0, 0, 1, 0, 0]
        elif p == 3:
            a = [0, j, 0, 0, -j*j] if j else [1, 0]
        elif not j:
            a = [0, 1]
        elif j == x(1728):
            a = [1, 0]
        else:
            a = [-3*j*(j-1728), -2*j*(j-1728)**2]
        return EllipticCurve(x, a)
    if y is not None and isinstance(y, (list, tuple)) and not isinstance(x, (list, tuple, str)):
        # EllipticCurve(R, [a1, ...]): over QQ/ZZ below, over GF(p)/Zmod(p) in _sage_ec_ff
        if _is_RR(x):
            import _sage_ec_rr
            return _sage_ec_rr.elliptic_curve(y)
        if x is QQ or x is ZZ:
            # (the ring given: a real coefficient is converted, as QQ(RR(0.5))
            # is 1/2; Sage's errors first, in the coefficients' order)
            _check_coefficients(x, y)
        if x is ZZ:
            from _sage_ec_ring import EllipticCurve_generic_with_category
            return EllipticCurve_generic_with_category(ZZ, _coefficients(list(map(ZZ, y))))
        if x is QQ:
            x, y = list(map(x, y)), None
        else:
            import _sage_ec_ff
            return _sage_ec_ff.elliptic_curve(x, y)
    if isinstance(y, str) and (x is QQ or x is ZZ):
        E = EllipticCurve(y)
        return EllipticCurve(ZZ, E.a_invariants()) if x is ZZ else E
    one_sequence = y is None and isinstance(x, (list, tuple))
    if y is not None:
        x = [x, y]
    if hasattr(x, "__iter__") and not isinstance(x, str):
        x = list(x)
        K = _number_field(x)
        if K is not None:
            # (as in Sage: the coefficients come as one list or tuple, and a real one among them is a curve over RR,
            # which Sagebrush doesn't make from a number field's elements)
            import _sage_lang
            if not one_sequence:
                raise TypeError("invalid input to EllipticCurve constructor")
            if any(isinstance(t, (float, _sage_lang.RealNumber)) or type(t).__name__ in ("RealNumberMP", "_RealLiteralMP") for t in x):
                raise NotImplementedError("elliptic curves over a real field from elements of %s are not available in Sagebrush yet" % (K,))
            import _sage_ec_ff
            return _sage_ec_ff.elliptic_curve(K, x)
    if isinstance(x, (list, tuple)):
        # coefficients in GF(p) or Zmod(p) (Mod(7, 11), GF(p)(3)): the curve over that ring
        for t in x:
            if isinstance(t, (_sage_ff.IntegerMod, _sage_ff.FiniteFieldElement)):
                import _sage_ec_ff
                return _sage_ec_ff.elliptic_curve(_sage_ec_ff.common_ring(x), x, explicit=False)
        # a real coefficient: the curve over its field, as Sage infers it
        # (RR when any coefficient is in RR, the field the others coerce to;
        # a complex one makes it a curve over CC, not available yet)
        import _sage_lang
        for t in x:
            if isinstance(t, complex) or type(t).__name__ in ("ComplexNumberMP", "ComplexDoubleElement"):
                P = t.parent() if hasattr(t, "parent") else "Complex Field with 53 bits of precision"
                raise NotImplementedError("elliptic curves over %s are not available in Sagebrush yet" % (P,))
        if any(isinstance(t, _sage_lang.RealNumber) for t in x):
            for t in x:
                _rational_or_real(t)
                if type(t).__name__ in ("RealNumberMP", "_RealLiteralMP") and t.parent().precision() < 53:
                    raise NotImplementedError("elliptic curves over %s are not available in Sagebrush yet" % (t.parent(),))
            import _sage_ec_rr
            return _sage_ec_rr.elliptic_curve(x)
        for t in x:
            if type(t) is float:
                raise TypeError("R (=<class 'float'>) must be a commutative ring")
            if isinstance(t, float) or type(t).__name__ in ("RealNumberMP", "_RealLiteralMP"):
                P = t.parent()
                raise NotImplementedError("elliptic curves over %s are not available in Sagebrush yet" % (P,))
    if isinstance(x, str):
        lab = x.strip()
        if _re.fullmatch(r"\d+[a-z]+", lab):
            lab += "1"
        by_label = _cremona()[0]
        if lab not in by_label:
            m = _re.fullmatch(r"(\d+)[a-z]+\d*", lab)
            if m and int(m.group(1)) >= 1000:
                # a curve Sage has (its database goes much further): a
                # refusal, not an error
                raise NotImplementedError("Cremona label %r: sagebrush's table has the curves of conductor < 1000; this one is not available in sagebrush yet" % x)
            raise ValueError("unknown Cremona label %r" % x)
        return EllipticCurve_rational_field(by_label[lab][0], lab)
    from _parents import _is_expression
    if any(_is_expression(t) and t._s in ("c+", "c-") for t in x):
        # (Sage's curve arithmetic meets oo*0 or oo - oo)
        import _sage_expr
        raise _sage_expr.SignError("cannot multiply infinity by zero")
    for t in x:
        _rational_or_real(t, False)
    a = _coefficients(x)
    E = EllipticCurve_rational_field(a)
    if E.discriminant() == 0:
        raise ArithmeticError("%s defines a singular curve" % E._equation())
    return E


def _rational_or_real(t, real=True):
    """An error unless the coefficient t is rational or, with real, a real
    number: an element of another ring, a rational one too, is refused, as
    the curve is over that ring (sqrt(2) in SR was read as a float)."""
    from fractions import Fraction
    if isinstance(t, (int, Fraction)) or type(t).__module__ == "numpy":
        return
    if callable(getattr(t, "parent", None)):
        S = t.parent()
        if not (real and repr(S).startswith(("Real Field", "Real Double Field", "Algebraic Real Field"))):
            raise NotImplementedError("elliptic curves over %s are not available in Sagebrush yet" % (S,))
    elif not (real and isinstance(t, float)):
        raise TypeError("%r is not a coefficient of an elliptic curve" % (t,))


def isogeny_class(self):
    """Curves in the same Cremona class, starting with this minimal model."""
    if hasattr(self, "_isogeny_class"):
        return self._isogeny_class
    m = self.minimal_model()
    label = m._cremona_entry()
    if label is None:
        raise NotImplementedError("isogeny_class requires a curve in the Cremona table")
    name = ("Elliptic curve isogeny class " + label.rstrip("0123456789")
            if self._label else "Isogeny class of %s" % self)
    self._isogeny_class = _IsogenyClass(name, [EllipticCurve(l) for l in _isogeny_members(label)])
    return self._isogeny_class


def integral_points(self, mw_base, both_signs):
    """Integral points on minimal models in Cremona's tables.

    Integral translations between minimal equations preserve integrality.
    On a rank-zero curve every point is torsion, even on a rescaled model.
    """
    # The complete table is independent of the supplied Mordell-Weil basis.
    if mw_base is not None and any(P.curve() != self for P in mw_base):
        raise ValueError("basis points must lie on this curve")
    if not self._integral:
        raise ValueError("integral_points requires an integral equation")
    m = self.minimal_model()
    label = m._cremona_entry()
    if label is None:
        raise NotImplementedError("integral_points requires a curve in the Cremona table")
    if _cremona()[0][label][1] == 0:
        pts = [P for P in self.torsion_points() if P and all(t.denominator == 1 for t in P._P)]
    elif self._is_minimal():
        if m.conductor() >= 1000:
            raise NotImplementedError("integral_points data for Cremona label %s is not bundled" % label)
        from _cremona_small import INTEGRAL_X
        xs = next((line.split()[1] for line in INTEGRAL_X.splitlines()
                   if line.startswith(label + " ")), "")
        pts = [EllipticCurvePoint(self, self._to_min(P)) for x in xs.split(",") if x
               for P in m.lift_x(int(x), all=True)]
    else:
        raise NotImplementedError("integral_points requires a minimal model in positive rank")
    return sorted(P for P in pts if both_signs or P <= -P)


def division_polynomial(E, m, x, multiplicity, R=None):
    """Silverman III.2, exercise 3.7. Strip psi_2 from even indices.
    R is QQ, or ZZ for the curves over ZZ (then a value is in the ring that
    the coordinates it depends on share, a finite field too).

    Evaluate in the requested ring throughout. Memoizing only the needed
    neighbours at each halving avoids constructing degree O(m^2) polynomials
    for point evaluations.
    """
    from sage_all import QQ, PolynomialRing
    from _sage_ff import FiniteFieldElement, IntegerMod
    n = _zz_int(m, "m")
    R = R or QQ
    if n < -2 or not n or multiplicity not in (0, 1, 2):
        raise ValueError("invalid division polynomial index or multiplicity")
    if x is None:
        if multiplicity == 1:
            x, y = PolynomialRing(R, "x,y").gens()
        else:
            x = PolynomialRing(R, "x").gen()
    elif multiplicity == 1:
        if isinstance(x, EllipticCurvePoint):
            x = x.xy()
        if not isinstance(x, (tuple, list)) or len(x) != 2:
            raise ValueError("multiplicity one needs a pair of coordinates")
        x, y = x
    if R is QQ and isinstance(x, (IntegerMod, FiniteFieldElement)):
        if n == 1 or (n == 2 and multiplicity == 0):
            return x.parent()(1)
        raise TypeError("cannot evaluate a rational division polynomial in a finite field")
    if isinstance(x, int):
        x = R(x)
    b2, b4, b6, b8 = E.b_invariants()
    F = ((4*x+b2)*x+2*b4)*x+b6
    one = x**0
    memo = {-2: F**2, -1: F, 1: one, 2: one,
            3: (((3*x+b2)*x+3*b4)*x+3*b6)*x+b8,
            4: (((((2*x+b2)*x+5*b4)*x+10*b6)*x+10*b8)*x+b2*b8-b4*b6)*x+b4*b8-b6*b6}

    def psi(k):
        if k not in memo:
            h = k // 2
            if k % 2:
                a = psi(h+2)*psi(h)**3
                b = psi(h-1)*psi(h+1)**3
                memo[k] = a-b*F**2 if h % 2 else a*F**2-b
            else:
                memo[k] = psi(h)*(psi(h+2)*psi(h-1)**2-psi(h-2)*psi(h+1)**2)
        return memo[k]

    g = psi(n)
    if n % 2 or not multiplicity:
        return g
    return g * (F if multiplicity == 2 else 2*y + E.a1()*x + E.a3())


# Twist tie index derived from John Cremona's ecdata, allcurves.00000-09999
# (Artistic License 2.0). For 1000 <= conductor < 10000. Group by j
# (except 0, 1728), excluding models with p^2 | c4 and p^3 | c6 for
# some prime p >= 5. For ties at the lowest conductor, store the reduced
# equation listed first in the table (z precedes ba).
TWIST_MODELS = """
0,-1,0,-102060000,396888659352
0,-1,0,-76527553,257702035153
0,-1,0,-25625841,49938972705
0,-1,0,-8875520,10180403400
0,-1,0,-6400625,6158314977
0,-1,0,-6378750,6202979352
0,-1,0,-6356880,6247602900
0,-1,0,-4783018,4027708300
0,-1,0,-1711496,667563336
0,-1,0,-1634528,-796336632
0,-1,0,-1601646,780664896
0,-1,0,-1574593,-759977791
0,-1,0,-1492296,891720756
0,-1,0,-1095825,-197048223
0,-1,0,-940920,351576900
0,-1,0,-858605,306509525
0,-1,0,-808225,-279396623
0,-1,0,-620166,188186180
0,-1,0,-620161,188189361
0,-1,0,-556770,157973400
0,-1,0,-422040,-105390076
0,-1,0,-375640,-61016856
0,-1,0,-367440,-81963288
0,-1,0,-324016,71098216
0,-1,0,-317521,-68760575
0,-1,0,-227520,-41682600
0,-1,0,-146032,21528052
0,-1,0,-145729,-21363983
0,-1,0,-117520,15226900
0,-1,0,-107133,12474693
0,-1,0,-104865,13105521
0,-1,0,-93965,11254725
0,-1,0,-93635,11059491
0,-1,0,-93625,11061961
0,-1,0,-84000,-9342648
0,-1,0,-82017,-9013455
0,-1,0,-69968,7146936
0,-1,0,-65576,6485076
0,-1,0,-63690,4544712
0,-1,0,-56545,5176465
0,-1,0,-53350,4861002
0,-1,0,-50520,433980900
0,-1,0,-49280,-4133100
0,-1,0,-48850,-4654748
0,-1,0,-44845,-3640475
0,-1,0,-44166,-3557884
0,-1,0,-44161,-3558735
0,-1,0,-35857,-2601503
0,-1,0,-35424,2578068
0,-1,0,-34129,2438209
0,-1,0,-33216,2341080
0,-1,0,-32285,-2222891
0,-1,0,-29016,67716
0,-1,0,-28481,-1001775
0,-1,0,-26177,-1621551
0,-1,0,-26135,-1617549
0,-1,0,-26125,-1618859
0,-1,0,-24018,-31022280
0,-1,0,-23098,-1122170
0,-1,0,-22296,-786060
0,-1,0,-21201,-1100799
0,-1,0,-20266,1114216
0,-1,0,-19846,-1069280
0,-1,0,-18113,-1185599
0,-1,0,-17985,-922383
0,-1,0,-17416,-1343384
0,-1,0,-16270,-446600
0,-1,0,-15840,772632
0,-1,0,-15264,-720792
0,-1,0,-15057,-146367
0,-1,0,-14488,675924
0,-1,0,-14120,650532
0,-1,0,-13981,640453
0,-1,0,-11761,2048065
0,-1,0,-11569,-475007
0,-1,0,-9872,-374264
0,-1,0,-9142,337480
0,-1,0,-8969,329945
0,-1,0,-8033,-274463
0,-1,0,-7808,-262956
0,-1,0,-7757,265557
0,-1,0,-7493,-247169
0,-1,0,-7233,-161215
0,-1,0,-7165,-93275
0,-1,0,-6680,-207928
0,-1,0,-6593,-203839
0,-1,0,-6493,203557
0,-1,0,-6450,213156
0,-1,0,-6273,-189135
0,-1,0,-6198,-185762
0,-1,0,-6166,-184320
0,-1,0,-6161,-184639
0,-1,0,-5915,-173025
0,-1,0,-5880,-107100
0,-1,0,-5665,167585
0,-1,0,-5640,-161164
0,-1,0,-5473,-1251871
0,-1,0,-5325,112277
0,-1,0,-5250,-144648
0,-1,0,-5122,-139772
0,-1,0,-4625,-181023
0,-1,0,-4560,-117000
0,-1,0,-4381,-110891
0,-1,0,-4358,113544
0,-1,0,-4326,90576
0,-1,0,-4177,-102527
0,-1,0,-3757,459589
0,-1,0,-3606,-73900
0,-1,0,-3472,745720
0,-1,0,-3457,-78191
0,-1,0,-3256,-70444
0,-1,0,-3176,69960
0,-1,0,-3077,-64681
0,-1,0,-3072,-6840
0,-1,0,-3000,-275000
0,-1,0,-2944,7480
0,-1,0,-2830,58900
0,-1,0,-2785,60817
0,-1,0,-2781,-48843
0,-1,0,-2753,56513
0,-1,0,-2624,25080
0,-1,0,-2621,52533
0,-1,0,-2545,-48575
0,-1,0,-2481,-46719
0,-1,0,-2425,-44375
0,-1,0,-2416,46516
0,-1,0,-2242,-40040
0,-1,0,-2240,-26520
0,-1,0,-2214,40824
0,-1,0,-2134,38584
0,-1,0,-2072,-35532
0,-1,0,-1966,41080
0,-1,0,-1937,33345
0,-1,0,-1926,-31900
0,-1,0,-1921,-32079
0,-1,0,-1895,-29725
0,-1,0,-1870,157300
0,-1,0,-1853,-30075
0,-1,0,-1840,29812
0,-1,0,-1824,30600
0,-1,0,-1809,55809
0,-1,0,-1808,30200
0,-1,0,-1741,28549
0,-1,0,-1632,-24840
0,-1,0,-1536,23400
0,-1,0,-1432,-70172
0,-1,0,-1370,-19068
0,-1,0,-1366,-18984
0,-1,0,-1361,-19135
0,-1,0,-1361,-18879
0,-1,0,-1357,19573
0,-1,0,-1345,-19823
0,-1,0,-1344,66708
0,-1,0,-1341,-18459
0,-1,0,-1320,18900
0,-1,0,-1313,-17871
0,-1,0,-1288,18228
0,-1,0,-1265,5217
0,-1,0,-1256,17556
0,-1,0,-1233,16929
0,-1,0,-1224,-3996
0,-1,0,-1149,15381
0,-1,0,-1120,-14060
0,-1,0,-1110,-14508
0,-1,0,-1041,-12159
0,-1,0,-1041,13281
0,-1,0,-993,12385
0,-1,0,-990,12312
0,-1,0,-961,11793
0,-1,0,-954,-11016
0,-1,0,-920,10500
0,-1,0,-911,-10285
0,-1,0,-909,-10251
0,-1,0,-897,-10047
0,-1,0,-890,10200
0,-1,0,-881,-8799
0,-1,0,-861,-11515
0,-1,0,-856,9928
0,-1,0,-824,9384
0,-1,0,-798,13328
0,-1,0,-737,-7327
0,-1,0,-733,-7403
0,-1,0,-720,18900
0,-1,0,-696,-6840
0,-1,0,-689,-17535
0,-1,0,-681,-7655
0,-1,0,-671,14883
0,-1,0,-657,-6399
0,-1,0,-653,6693
0,-1,0,-634,-9176
0,-1,0,-621,-5755
0,-1,0,-577,-14271
0,-1,0,-559,5319
0,-1,0,-552,2772
0,-1,0,-538,-4628
0,-1,0,-536,-4440
0,-1,0,-529,-4511
0,-1,0,-525,-4673
0,-1,0,-525,-4459
0,-1,0,-518,-3432
0,-1,0,-513,-5103
0,-1,0,-467,4575
0,-1,0,-458,-3624
0,-1,0,-449,3585
0,-1,0,-449,3729
0,-1,0,-448,-3800
0,-1,0,-445,-3371
0,-1,0,-430,-2928
0,-1,0,-429,-3355
0,-1,0,-418,3082
0,-1,0,-397,-10619
0,-1,0,-385,3025
0,-1,0,-376,-2684
0,-1,0,-376,2338
0,-1,0,-360,-2508
0,-1,0,-358,-3404
0,-1,0,-353,2673
0,-1,0,-350,-2464
0,-1,0,-342,2552
0,-1,0,-337,2625
0,-1,0,-333,2453
0,-1,0,-321,-2111
0,-1,0,-321,2321
0,-1,0,-317,2389
0,-1,0,-312,-1980
0,-1,0,-310,-1400
0,-1,0,-306,2106
0,-1,0,-305,2145
0,-1,0,-288,1748
0,-1,0,-278,1880
0,-1,0,-272,1800
0,-1,0,-264,-1452
0,-1,0,-263,-1557
0,-1,0,-262,-1548
0,-1,0,-262,-1520
0,-1,0,-257,-1615
0,-1,0,-256,-1400
0,-1,0,-256,1300
0,-1,0,-256,1656
0,-1,0,-253,-1691
0,-1,0,-253,901
0,-1,0,-249,-1431
0,-1,0,-243,243
0,-1,0,-241,1441
0,-1,0,-237,-1339
0,-1,0,-225,625
0,-1,0,-221,645
0,-1,0,-218,1314
0,-1,0,-216,-924
0,-1,0,-210,-900
0,-1,0,-209,-351
0,-1,0,-206,1056
0,-1,0,-193,-815
0,-1,0,-193,705
0,-1,0,-193,913
0,-1,0,-192,468
0,-1,0,-189,-939
0,-1,0,-186,-360
0,-1,0,-183,-765
0,-1,0,-182,0
0,-1,0,-176,-840
0,-1,0,-176,936
0,-1,0,-173,-747
0,-1,0,-173,6597
0,-1,0,-170,-600
0,-1,0,-168,-3384
0,-1,0,-166,616
0,-1,0,-162,-742
0,-1,0,-161,561
0,-1,0,-157,-795
0,-1,0,-150,-183048
0,-1,0,-146,-580
0,-1,0,-145,385
0,-1,0,-145,481
0,-1,0,-144,-824
0,-1,0,-144,-616
0,-1,0,-144,648
0,-1,0,-142,-110
0,-1,0,-141,-603
0,-1,0,-141,341
0,-1,0,-138,-234
0,-1,0,-136,136
0,-1,0,-134,644
0,-1,0,-130,616
0,-1,0,-129,-495
0,-1,0,-129,-127
0,-1,0,-129,641
0,-1,0,-129,689
0,-1,0,-128,504
0,-1,0,-126,-124
0,-1,0,-125,-523
0,-1,0,-125,165
0,-1,0,-121,553
0,-1,0,-120,548
0,-1,0,-118,456
0,-1,0,-114,504
0,-1,0,-113,-415
0,-1,0,-113,321
0,-1,0,-113,497
0,-1,0,-105,-103
0,-1,0,-104,308
0,-1,0,-104,1108
0,-1,0,-102,-360
0,-1,0,-102,288
0,-1,0,-98,-132
0,-1,0,-98,408
0,-1,0,-97,-335
0,-1,0,-97,-143
0,-1,0,-97,225
0,-1,0,-97,401
0,-1,0,-96,-332
0,-1,0,-94,-320
0,-1,0,-94,384
0,-1,0,-93,-305
0,-1,0,-93,261
0,-1,0,-93,357
0,-1,0,-91,-209
0,-1,0,-89,-295
0,-1,0,-89,-231
0,-1,0,-88,340
0,-1,0,-88,484
0,-1,0,-87,-285
0,-1,0,-86,-280
0,-1,0,-86,-264
0,-1,0,-86,240
0,-1,0,-84,-270
0,-1,0,-82,-260
0,-1,0,-81,-319
0,-1,0,-80,-204
0,-1,0,-78,320
0,-1,0,-77,-539
0,-1,0,-77,-363
0,-1,0,-77,-219
0,-1,0,-77,293
0,-1,0,-75,-225
0,-1,0,-73,-271
0,-1,0,-73,153
0,-1,0,-72,-216
0,-1,0,-72,72
0,-1,0,-72,260
0,-1,0,-71,-205
0,-1,0,-70,-200
0,-1,0,-70,250
0,-1,0,-70,400
0,-1,0,-67,235
0,-1,0,-66,-180
0,-1,0,-66,216
0,-1,0,-65,-175
0,-1,0,-65,161
0,-1,0,-65,577
0,-1,0,-64,-72
0,-1,0,-64,-56
0,-1,0,-63,215
0,-1,0,-61,-171
0,-1,0,-61,-155
0,-1,0,-61,133
0,-1,0,-61,213
0,-1,0,-58,-152
0,-1,0,-58,-140
0,-1,0,-57,-135
0,-1,0,-57,105
0,-1,0,-57,297
0,-1,0,-56,200
0,-1,0,-54,-162
0,-1,0,-54,-136
0,-1,0,-54,144
0,-1,0,-49,-671
0,-1,0,-49,-127
0,-1,0,-49,129
0,-1,0,-48,-216
0,-1,0,-48,-108
0,-1,0,-48,56
0,-1,0,-46,-80
0,-1,0,-46,120
0,-1,0,-46,208
0,-1,0,-45,-107
0,-1,0,-45,-91
0,-1,0,-45,-27
0,-1,0,-45,405
0,-1,0,-42,-92
0,-1,0,-42,-90
0,-1,0,-42,72
0,-1,0,-42,120
0,-1,0,-41,-39
0,-1,0,-40,-88
0,-1,0,-40,40
0,-1,0,-38,-72
0,-1,0,-38,90
0,-1,0,-38,104
0,-1,0,-37,-81
0,-1,0,-35,-49
0,-1,0,-34,-66
0,-1,0,-34,-56
0,-1,0,-34,88
0,-1,0,-33,-863
0,-1,0,-33,-95
0,-1,0,-33,-79
0,-1,0,-33,-47
0,-1,0,-33,-15
0,-1,0,-32,84
0,-1,0,-32,168
0,-1,0,-30,-28
0,-1,0,-30,0
0,-1,0,-29,-91
0,-1,0,-29,-43
0,-1,0,-29,85
0,-1,0,-29,117
0,-1,0,-27,-45
0,-1,0,-27,63
0,-1,0,-26,-42
0,-1,0,-26,-24
0,-1,0,-26,20
0,-1,0,-26,60
0,-1,0,-25,-39
0,-1,0,-24,20
0,-1,0,-24,72
0,-1,0,-24,1188
0,-1,0,-23,35
0,-1,0,-22,-32
0,-1,0,-19,-5
0,-1,0,-19,19
0,-1,0,-18,-24
0,-1,0,-18,-18
0,-1,0,-18,36
0,-1,0,-18,60
0,-1,0,-18,648
0,-1,0,-17,-1023
0,-1,0,-17,-159
0,-1,0,-17,-31
0,-1,0,-17,1
0,-1,0,-17,17
0,-1,0,-16,-24
0,-1,0,-16,216
0,-1,0,-14,-16
0,-1,0,-14,-12
0,-1,0,-14,8
0,-1,0,-13,-59
0,-1,0,-13,-27
0,-1,0,-13,-3
0,-1,0,-13,23
0,-1,0,-13,37
0,-1,0,-12,18
0,-1,0,-11,-9
0,-1,0,-11,3
0,-1,0,-11,15
0,-1,0,-10,12
0,-1,0,-10,100
0,-1,0,-8,-188
0,-1,0,-8,-88
0,-1,0,-8,-60
0,-1,0,-8,-24
0,-1,0,-8,-12
0,-1,0,-8,-6
0,-1,0,-8,4
0,-1,0,-8,20
0,-1,0,-7,7
0,-1,0,-6,-24
0,-1,0,-6,-2
0,-1,0,-6,4
0,-1,0,-6,56
0,-1,0,-5,7
0,-1,0,-5,29
0,-1,0,-4,-6
0,-1,0,-2,-12
0,-1,0,-2,-4
0,-1,0,-2,4
0,-1,0,-2,8
0,-1,0,-2,72
0,-1,0,-1,-47
0,-1,0,-1,3
0,-1,0,-1,9
0,-1,0,-1,49
0,-1,0,-1,145
0,-1,0,0,-648
0,-1,0,0,-12
0,-1,0,0,8
0,-1,0,2,-24
0,-1,0,2,-8
0,-1,0,2,16
0,-1,0,3,-315
0,-1,0,3,-1
0,-1,0,3,21
0,-1,0,3,37
0,-1,0,3,165
0,-1,0,5,-2093
0,-1,0,6,-36
0,-1,0,6,8
0,-1,0,6,180
0,-1,0,7,-39
0,-1,0,7,1
0,-1,0,8,-4760
0,-1,0,8,-140
0,-1,0,8,4
0,-1,0,8,8
0,-1,0,9,-9
0,-1,0,10,-24
0,-1,0,10,0
0,-1,0,14,-104
0,-1,0,15,-31
0,-1,0,15,33
0,-1,0,17,19
0,-1,0,18,0
0,-1,0,19,-219
0,-1,0,19,-123
0,-1,0,19,-75
0,-1,0,19,-43
0,-1,0,19,-27
0,-1,0,19,5
0,-1,0,22,-84
0,-1,0,22,24
0,-1,0,23,25
0,-1,0,24,72
0,-1,0,25,-25
0,-1,0,31,-111
0,-1,0,31,-31
0,-1,0,34,0
0,-1,0,35,-75
0,-1,0,35,-25
0,-1,0,35,437
0,-1,0,49,51
0,-1,0,55,25
0,-1,0,56,-380
0,-1,0,63,-735
0,-1,0,63,65
0,-1,0,63,81
0,-1,0,63,449
0,-1,0,64,-1224
0,-1,0,64,136
0,-1,0,64,840
0,-1,0,71,73
0,-1,0,79,-255
0,-1,0,79,545
0,-1,0,83,-219
0,-1,0,95,-303
0,-1,0,99,6885
0,-1,0,104,-620
0,-1,0,111,705
0,-1,0,115,-27
0,-1,0,120,-120
0,-1,0,147,1125
0,-1,0,159,-2959
0,-1,0,179,-3419
0,-1,0,191,-1631
0,-1,0,239,1345
0,-1,0,275,229
0,-1,0,296,676
0,-1,0,303,1665
0,-1,0,307,-4587
0,-1,0,335,34945
0,-1,0,344,5236
0,-1,0,400,-4248
0,-1,0,415,-5775
0,-1,0,464,3640
0,-1,0,479,-1455
0,-1,0,499,357
0,-1,0,575,-13375
0,-1,0,607,45601
0,-1,0,664,-3420
0,-1,0,728,-728
0,-1,0,815,-10175
0,-1,0,839,13273
0,-1,0,967,969
0,-1,0,3120,-7272
0,-1,0,3695,44129
0,-1,0,4675,-27723
0,-1,0,4799,-374799
0,-1,0,5814,-116964
0,-1,0,8904,524520
0,-1,0,18975,852577
0,-1,0,52175,-3280223
0,-1,0,161935,29318337
0,0,0,-68006331,215859979242
0,0,0,-43186905,109238627673
0,0,0,-4718331,3944852010
0,0,0,-3072108,2072539568
0,0,0,-1545723,739681578
0,0,0,-1528443,757027242
0,0,0,-1244172,534156784
0,0,0,-1063395,-422075394
0,0,0,-838971,296558442
0,0,0,-737883,243438858
0,0,0,-524175,146070518
0,0,0,-503247,-144415658
0,0,0,-461403,428072202
0,0,0,-405213,-99282887
0,0,0,-387747,-91146114
0,0,0,-362988,82933524
0,0,0,-340227,75456846
0,0,0,-313119,-67414410
0,0,0,-294651,61745706
0,0,0,-268287,-53485934
0,0,0,-262713,-169989887
0,0,0,-261228,6994352
0,0,0,-231768,-42954192
0,0,0,-192108,32347568
0,0,0,-183707,30306562
0,0,0,-179108,29175568
0,0,0,-166188,-26076112
0,0,0,-155115,23514138
0,0,0,-153711,-21955050
0,0,0,-152955,23024682
0,0,0,-151416,-22677975
0,0,0,-147555,21816162
0,0,0,-143235,20864898
0,0,0,-129784,17996160
0,0,0,-120906,-16104663
0,0,0,-120231,-16047477
0,0,0,-118179,-5423490
0,0,0,-115332,-15075539
0,0,0,-115212,15052016
0,0,0,-114492,-15305951
0,0,0,-110688,14174212
0,0,0,-109728,14432148
0,0,0,-104280,-12025372
0,0,0,-99603,12110094
0,0,0,-88371,-4339602
0,0,0,-77772,8343664
0,0,0,-73548,-7677072
0,0,0,-70203,-7159702
0,0,0,-69303,-7035698
0,0,0,-66960,6673428
0,0,0,-65259,6356502
0,0,0,-63372,11528944
0,0,0,-61776,-5909868
0,0,0,-61344,5847984
0,0,0,-59184,-5541804
0,0,0,-57966,-5371655
0,0,0,-57951,-5374574
0,0,0,-57483,-5304582
0,0,0,-56808,-5251068
0,0,0,-55107,5014494
0,0,0,-53752,-4796688
0,0,0,-50895,-4412394
0,0,0,-49167,4196502
0,0,0,-46143,3771090
0,0,0,-46092,-3808784
0,0,0,-44427,3604282
0,0,0,-43605,-2755431
0,0,0,-42444,-3366144
0,0,0,-39468,2599472
0,0,0,-38043,-2856033
0,0,0,-37887,-2836570
0,0,0,-35640,2589732
0,0,0,-35451,2569158
0,0,0,-32760,2282489
0,0,0,-32412,-2245984
0,0,0,-31617,2163861
0,0,0,-31239,-2125170
0,0,0,-30188,-103888
0,0,0,-30051,2013282
0,0,0,-25083,323882
0,0,0,-24813,1504413
0,0,0,-24624,1487268
0,0,0,-23304,1369280
0,0,0,-22923,1336122
0,0,0,-21164,1185072
0,0,0,-20331,1115802
0,0,0,-20188,1100112
0,0,0,-20168,1102408
0,0,0,-19845,-1076031
0,0,0,-18063,-934362
0,0,0,-17631,-900666
0,0,0,-17332,878256
0,0,0,-17132,-863056
0,0,0,-16935,848254
0,0,0,-16524,-1392363
0,0,0,-16443,-17764758
0,0,0,-16335,911142
0,0,0,-16182,-896831
0,0,0,-14367,-662830
0,0,0,-13095,-576774
0,0,0,-13067,574926
0,0,0,-12771,555390
0,0,0,-12339,580338
0,0,0,-12123,-497178
0,0,0,-12003,487998
0,0,0,-11883,498582
0,0,0,-11038,469212
0,0,0,-10892,-437520
0,0,0,-10668,-384208
0,0,0,-10508,2157168
0,0,0,-10371,-599934
0,0,0,-10287,-732618
0,0,0,-10287,-293598
0,0,0,-10152,-591516
0,0,0,-10023,386222
0,0,0,-9747,370494
0,0,0,-9315,333666
0,0,0,-9099,333882
0,0,0,-9099,334071
0,0,0,-8775,-316386
0,0,0,-8451,-299106
0,0,0,-8429,-297860
0,0,0,-8419,-298602
0,0,0,-8316,291924
0,0,0,-8208,116532
0,0,0,-8163,229038
0,0,0,-8114,281008
0,0,0,-8112,281284
0,0,0,-7980,-274380
0,0,0,-7884,-357264
0,0,0,-7788,264368
0,0,0,-7788,865712
0,0,0,-7371,243578
0,0,0,-7212,234416
0,0,0,-7020,226368
0,0,0,-6939,-1347894
0,0,0,-6777,-455571
0,0,0,-6768,214308
0,0,0,-6723,-219186
0,0,0,-6723,185922
0,0,0,-6663,-208710
0,0,0,-6291,-192050
0,0,0,-6291,192078
0,0,0,-6048,181872
0,0,0,-5877,173413
0,0,0,-5859,164322
0,0,0,-5804,-170192
0,0,0,-5772,78064
0,0,0,-5691,357482
0,0,0,-5612,151216
0,0,0,-5535,-158490
0,0,0,-5535,93798
0,0,0,-5508,-157340
0,0,0,-5443,-155242
0,0,0,-5427,-153882
0,0,0,-5427,51246
0,0,0,-5427,296946
0,0,0,-5319,149310
0,0,0,-5199,142690
0,0,0,-5103,-142398
0,0,0,-4908,-130768
0,0,0,-4779,-126630
0,0,0,-4779,127062
0,0,0,-4728,-124976
0,0,0,-4563,119502
0,0,0,-4536,-117612
0,0,0,-4467,63974
0,0,0,-4428,-129168
0,0,0,-4428,112752
0,0,0,-4347,110214
0,0,0,-4323,109402
0,0,0,-4131,52002
0,0,0,-4128,-42748
0,0,0,-4023,94878
0,0,0,-3915,159354
0,0,0,-3852,92016
0,0,0,-3788,89712
0,0,0,-3723,-393930
0,0,0,-3699,87858
0,0,0,-3699,143154
0,0,0,-3699,186030
0,0,0,-3603,83602
0,0,0,-3483,-88182
0,0,0,-3483,127818
0,0,0,-3467,78574
0,0,0,-3240,-70956
0,0,0,-3135,-40138
0,0,0,-3105,-139239
0,0,0,-3068,65408
0,0,0,-3051,64854
0,0,0,-2892,-59024
0,0,0,-2892,512624
0,0,0,-2862,-57591
0,0,0,-2835,-58158
0,0,0,-2835,-58050
0,0,0,-2835,-9774
0,0,0,-2727,54810
0,0,0,-2727,3164346
0,0,0,-2703,54090
0,0,0,-2699,53970
0,0,0,-2643,-31470
0,0,0,-2619,51462
0,0,0,-2619,54378
0,0,0,-2592,-50787
0,0,0,-2526,48865
0,0,0,-2511,-48330
0,0,0,-2511,24678
0,0,0,-2511,48438
0,0,0,-2511,49474
0,0,0,-2493,47917
0,0,0,-2451,-311726
0,0,0,-2403,45090
0,0,0,-2388,-44912
0,0,0,-2380,-44688
0,0,0,-2376,44172
0,0,0,-2355,10994
0,0,0,-2349,32049
0,0,0,-2331,-43318
0,0,0,-2295,-35478
0,0,0,-2295,33534
0,0,0,-2268,-41580
0,0,0,-2223,40342
0,0,0,-2169,38881
0,0,0,-2160,-113967
0,0,0,-2160,38637
0,0,0,-2151,38398
0,0,0,-2115,-37438
0,0,0,-2064,-36092
0,0,0,-2052,-35775
0,0,0,-2037,-34684
0,0,0,-2031,-35230
0,0,0,-2019,-34882
0,0,0,-1992,-34220
0,0,0,-1971,-33678
0,0,0,-1971,33966
0,0,0,-1964,-1232
0,0,0,-1944,-33507
0,0,0,-1944,36612
0,0,0,-1872,-63415
0,0,0,-1868,-30352
0,0,0,-1863,30942
0,0,0,-1863,53838
0,0,0,-1804,29472
0,0,0,-1773,-28735
0,0,0,-1767,-149501
0,0,0,-1755,36234
0,0,0,-1728,9396
0,0,0,-1728,26352
0,0,0,-1683,-26542
0,0,0,-1648,26528
0,0,0,-1647,-25758
0,0,0,-1647,26811
0,0,0,-1593,-30483
0,0,0,-1587,-24338
0,0,0,-1548,6128
0,0,0,-1539,-19170
0,0,0,-1539,25758
0,0,0,-1539,42498
0,0,0,-1515,46106
0,0,0,-1512,-20844
0,0,0,-1491,22162
0,0,0,-1488,22088
0,0,0,-1467,-21626
0,0,0,-1443,-21098
0,0,0,-1434,22088
0,0,0,-1431,-20898
0,0,0,-1404,-18171
0,0,0,-1403,-21090
0,0,0,-1395,-19918
0,0,0,-1358,7932
0,0,0,-1329,18648
0,0,0,-1324,18480
0,0,0,-1323,-36774
0,0,0,-1323,-19494
0,0,0,-1323,21978
0,0,0,-1308,27632
0,0,0,-1299,19530
0,0,0,-1296,-18576
0,0,0,-1296,-8775
0,0,0,-1296,17712
0,0,0,-1203,-41998
0,0,0,-1188,-12987
0,0,0,-1188,3888
0,0,0,-1188,7236
0,0,0,-1161,-15363
0,0,0,-1132,-11856
0,0,0,-1119,14258
0,0,0,-1108,-11568
0,0,0,-1107,-22194
0,0,0,-1107,-6210
0,0,0,-1107,15822
0,0,0,-1104,964
0,0,0,-1082,13756
0,0,0,-1080,-16956
0,0,0,-1067,3026
0,0,0,-1053,-12879
0,0,0,-1048,13040
0,0,0,-999,12150
0,0,0,-971,-11646
0,0,0,-963,-10738
0,0,0,-948,-11228
0,0,0,-918,10692
0,0,0,-915,10638
0,0,0,-891,-95958
0,0,0,-891,-10233
0,0,0,-891,-9558
0,0,0,-891,6534
0,0,0,-891,9990
0,0,0,-891,11178
0,0,0,-888,-10188
0,0,0,-864,-9936
0,0,0,-864,-9612
0,0,0,-864,5616
0,0,0,-852,9572
0,0,0,-837,-9531
0,0,0,-827,9154
0,0,0,-824,-9104
0,0,0,-817,8976
0,0,0,-816,-6908
0,0,0,-810,-9207
0,0,0,-783,3510
0,0,0,-783,4482
0,0,0,-783,8262
0,0,0,-771,-17662
0,0,0,-770,8224
0,0,0,-764,-8128
0,0,0,-760,8448
0,0,0,-756,-3267
0,0,0,-732,-1456
0,0,0,-732,7616
0,0,0,-723,-5258
0,0,0,-720,-7820
0,0,0,-708,-7251
0,0,0,-675,-6858
0,0,0,-675,-5778
0,0,0,-675,-4050
0,0,0,-675,5886
0,0,0,-675,8802
0,0,0,-663,5630
0,0,0,-652,-7440
0,0,0,-648,-6588
0,0,0,-648,-6372
0,0,0,-648,-4347
0,0,0,-648,-972
0,0,0,-648,5597
0,0,0,-648,6345
0,0,0,-648,12528
0,0,0,-627,-6034
0,0,0,-624,6000
0,0,0,-620,-5712
0,0,0,-588,2288
0,0,0,-588,5497
0,0,0,-587,3282
0,0,0,-587,5474
0,0,0,-572,14464
0,0,0,-567,-5346
0,0,0,-567,-5238
0,0,0,-567,5130
0,0,0,-552,-4984
0,0,0,-552,-4912
0,0,0,-552,4992
0,0,0,-540,-13932
0,0,0,-540,-5103
0,0,0,-540,1269
0,0,0,-517,-4528
0,0,0,-513,4563
0,0,0,-507,-4354
0,0,0,-468,-3888
0,0,0,-459,-3590
0,0,0,-459,-3402
0,0,0,-459,-3078
0,0,0,-459,-2430
0,0,0,-459,-1350
0,0,0,-459,378
0,0,0,-459,2538
0,0,0,-459,3510
0,0,0,-459,7290
0,0,0,-456,-3748
0,0,0,-447,-4509
0,0,0,-444,-3648
0,0,0,-444,3601
0,0,0,-443,-2142
0,0,0,-436,3504
0,0,0,-435,-3490
0,0,0,-433,3468
0,0,0,-432,-4428
0,0,0,-432,432
0,0,0,-428,3552
0,0,0,-423,1342
0,0,0,-420,3313
0,0,0,-411,-2714
0,0,0,-408,3172
0,0,0,-408,3184
0,0,0,-405,4104
0,0,0,-396,3033
0,0,0,-387,-2993
0,0,0,-387,-2930
0,0,0,-384,-2896
0,0,0,-364,-2640
0,0,0,-363,-2666
0,0,0,-363,2338
0,0,0,-360,4884
0,0,0,-351,-2970
0,0,0,-351,-2862
0,0,0,-351,-1998
0,0,0,-351,-486
0,0,0,-351,2538
0,0,0,-348,2497
0,0,0,-347,-414
0,0,0,-336,-2396
0,0,0,-332,2752
0,0,0,-324,-2268
0,0,0,-324,2241
0,0,0,-324,2457
0,0,0,-324,5589
0,0,0,-318,2180
0,0,0,-312,2116
0,0,0,-307,-2070
0,0,0,-297,1971
0,0,0,-291,2542
0,0,0,-288,-1872
0,0,0,-284,-448
0,0,0,-273,1672
0,0,0,-270,-1647
0,0,0,-268,-1808
0,0,0,-268,192
0,0,0,-268,1008
0,0,0,-267,-1674
0,0,0,-264,-1651
0,0,0,-264,-1600
0,0,0,-258,-1991
0,0,0,-252,1296
0,0,0,-248,1472
0,0,0,-243,-2322
0,0,0,-243,-1998
0,0,0,-243,-1890
0,0,0,-243,-1358
0,0,0,-243,-1242
0,0,0,-243,-658
0,0,0,-243,-594
0,0,0,-243,-270
0,0,0,-243,-162
0,0,0,-243,1134
0,0,0,-243,1431
0,0,0,-243,1566
0,0,0,-243,1674
0,0,0,-243,6318
0,0,0,-237,-3967
0,0,0,-232,1360
0,0,0,-228,3440
0,0,0,-225,-1727
0,0,0,-220,-1256
0,0,0,-220,-1248
0,0,0,-219,1098
0,0,0,-219,1226
0,0,0,-217,1224
0,0,0,-216,-7668
0,0,0,-216,-1404
0,0,0,-216,-1188
0,0,0,-216,-972
0,0,0,-216,-432
0,0,0,-216,-135
0,0,0,-216,-108
0,0,0,-216,756
0,0,0,-216,1215
0,0,0,-210,1168
0,0,0,-204,-1120
0,0,0,-204,1136
0,0,0,-200,-1088
0,0,0,-195,-382
0,0,0,-195,14
0,0,0,-193,1008
0,0,0,-193,1032
0,0,0,-189,-1026
0,0,0,-189,972
0,0,0,-189,1161
0,0,0,-188,992
0,0,0,-188,1088
0,0,0,-184,960
0,0,0,-183,-882
0,0,0,-180,432
0,0,0,-180,932
0,0,0,-179,790
0,0,0,-173,-872
0,0,0,-172,864
0,0,0,-171,858
0,0,0,-171,2522
0,0,0,-169,840
0,0,0,-168,833
0,0,0,-168,855
0,0,0,-162,-783
0,0,0,-162,945
0,0,0,-159,310
0,0,0,-159,518
0,0,0,-152,-720
0,0,0,-152,-696
0,0,0,-147,-3186
0,0,0,-147,-882
0,0,0,-147,-690
0,0,0,-144,665
0,0,0,-140,-784
0,0,0,-140,-608
0,0,0,-140,496
0,0,0,-138,-812
0,0,0,-135,-1350
0,0,0,-135,-621
0,0,0,-135,-162
0,0,0,-135,270
0,0,0,-135,350
0,0,0,-135,378
0,0,0,-135,602
0,0,0,-135,675
0,0,0,-133,5582
0,0,0,-131,-570
0,0,0,-131,310
0,0,0,-129,-607
0,0,0,-126,-559
0,0,0,-124,-544
0,0,0,-123,-526
0,0,0,-123,518
0,0,0,-120,388
0,0,0,-120,416
0,0,0,-120,500
0,0,0,-120,506
0,0,0,-120,2176
0,0,0,-118,-496
0,0,0,-117,-487
0,0,0,-115,-474
0,0,0,-115,650
0,0,0,-111,-502
0,0,0,-108,-972
0,0,0,-108,-783
0,0,0,-108,-351
0,0,0,-108,-243
0,0,0,-108,-108
0,0,0,-108,189
0,0,0,-108,405
0,0,0,-108,468
0,0,0,-108,756
0,0,0,-108,3888
0,0,0,-108,4320
0,0,0,-104,-432
0,0,0,-100,-400
0,0,0,-99,-386
0,0,0,-99,190
0,0,0,-99,382
0,0,0,-96,-364
0,0,0,-93,-308
0,0,0,-92,-304
0,0,0,-92,-224
0,0,0,-92,2624
0,0,0,-91,-334
0,0,0,-91,338
0,0,0,-90,-324
0,0,0,-89,660
0,0,0,-88,320
0,0,0,-87,-374
0,0,0,-87,-310
0,0,0,-87,331
0,0,0,-87,334
0,0,0,-84,272
0,0,0,-83,-282
0,0,0,-83,170
0,0,0,-81,-216
0,0,0,-81,-135
0,0,0,-81,189
0,0,0,-81,243
0,0,0,-81,297
0,0,0,-78,265
0,0,0,-77,-260
0,0,0,-76,-272
0,0,0,-76,-256
0,0,0,-76,-96
0,0,0,-76,368
0,0,0,-75,-650
0,0,0,-75,-262
0,0,0,-75,54
0,0,0,-75,142
0,0,0,-75,234
0,0,0,-75,246
0,0,0,-73,228
0,0,0,-73,240
0,0,0,-72,-252
0,0,0,-72,-216
0,0,0,-72,240
0,0,0,-69,221
0,0,0,-69,229
0,0,0,-67,-330
0,0,0,-67,-186
0,0,0,-63,-138
0,0,0,-63,118
0,0,0,-63,370
0,0,0,-63,1862
0,0,0,-62,-188
0,0,0,-61,-180
0,0,0,-61,344
0,0,0,-60,-179
0,0,0,-60,-175
0,0,0,-60,-32
0,0,0,-60,180
0,0,0,-59,-174
0,0,0,-59,1918
0,0,0,-57,-163
0,0,0,-57,56
0,0,0,-57,164
0,0,0,-56,160
0,0,0,-54,-351
0,0,0,-54,81
0,0,0,-54,135
0,0,0,-54,153
0,0,0,-54,162
0,0,0,-54,243
0,0,0,-54,5833
0,0,0,-53,148
0,0,0,-51,-162
0,0,0,-51,-146
0,0,0,-51,158
0,0,0,-49,-132
0,0,0,-49,-120
0,0,0,-48,-272
0,0,0,-48,-144
0,0,0,-48,-92
0,0,0,-48,-88
0,0,0,-48,112
0,0,0,-48,124
0,0,0,-48,132
0,0,0,-48,160
0,0,0,-48,1028
0,0,0,-45,-116
0,0,0,-45,117
0,0,0,-44,-7120
0,0,0,-44,-160
0,0,0,-44,-80
0,0,0,-44,48
0,0,0,-44,560
0,0,0,-43,78
0,0,0,-43,110
0,0,0,-41,100
0,0,0,-39,-98
0,0,0,-39,-34
0,0,0,-39,-2
0,0,0,-39,90
0,0,0,-39,142
0,0,0,-37,84
0,0,0,-36,-124
0,0,0,-36,36
0,0,0,-35,6
0,0,0,-33,-107
0,0,0,-30,-63
0,0,0,-30,-56
0,0,0,-30,65
0,0,0,-29,60
0,0,0,-28,-64
0,0,0,-28,32
0,0,0,-28,56
0,0,0,-28,288
0,0,0,-27,-31158
0,0,0,-27,-5238
0,0,0,-27,-1782
0,0,0,-27,-1242
0,0,0,-27,-730
0,0,0,-27,-297
0,0,0,-27,-154
0,0,0,-27,-118
0,0,0,-27,-90
0,0,0,-27,-81
0,0,0,-27,-26
0,0,0,-27,18
0,0,0,-27,38
0,0,0,-27,55
0,0,0,-27,71
0,0,0,-27,135
0,0,0,-27,378
0,0,0,-27,3402
0,0,0,-27,3942
0,0,0,-27,6858
0,0,0,-26,60
0,0,0,-25,36
0,0,0,-25,48
0,0,0,-24,-76
0,0,0,-24,-23
0,0,0,-24,32
0,0,0,-24,68
0,0,0,-24,132
0,0,0,-21,-37
0,0,0,-21,17
0,0,0,-21,25
0,0,0,-21,29
0,0,0,-20,-48
0,0,0,-20,-32
0,0,0,-19,-26
0,0,0,-19,102
0,0,0,-18,-108
0,0,0,-18,17
0,0,0,-18,28
0,0,0,-18,33
0,0,0,-17,-40
0,0,0,-17,-26
0,0,0,-17,-4
0,0,0,-17,24
0,0,0,-15,-126
0,0,0,-15,-58
0,0,0,-15,-42
0,0,0,-15,-30
0,0,0,-15,-26
0,0,0,-15,-18
0,0,0,-15,2
0,0,0,-15,34
0,0,0,-15,38
0,0,0,-15,54
0,0,0,-14,-606
0,0,0,-14,8
0,0,0,-13,12
0,0,0,-12,-2576
0,0,0,-12,-272
0,0,0,-12,-48
0,0,0,-12,-12
0,0,0,-12,17
0,0,0,-12,25
0,0,0,-12,32
0,0,0,-12,52
0,0,0,-12,128
0,0,0,-12,416
0,0,0,-11,-18
0,0,0,-11,2
0,0,0,-10,-24
0,0,0,-9,-28
0,0,0,-9,-19
0,0,0,-9,-12
0,0,0,-9,-10
0,0,0,-9,1
0,0,0,-9,13
0,0,0,-9,17
0,0,0,-8,-48
0,0,0,-6,-8
0,0,0,-6,-7
0,0,0,-6,1
0,0,0,-5,-44
0,0,0,-5,-12
0,0,0,-5,8
0,0,0,-4,2
0,0,0,-4,8
0,0,0,-3,-106
0,0,0,-3,-98
0,0,0,-3,-62
0,0,0,-3,-50
0,0,0,-3,-10
0,0,0,-3,-9
0,0,0,-3,1
0,0,0,-3,7
0,0,0,-3,30
0,0,0,-3,38
0,0,0,-3,47
0,0,0,-3,142
0,0,0,-2,2
0,0,0,-1,-24
0,0,0,-1,-4
0,0,0,-1,2
0,0,0,-1,6
0,0,0,2,72
0,0,0,3,-7
0,0,0,3,-3
0,0,0,3,2
0,0,0,3,11
0,0,0,3,29
0,0,0,4,-544
0,0,0,4,-32
0,0,0,4,-8
0,0,0,5,-14
0,0,0,6,-88
0,0,0,6,1
0,0,0,6,2
0,0,0,6,9
0,0,0,6,20
0,0,0,7,8
0,0,0,8,-96
0,0,0,8,-32
0,0,0,8,-24
0,0,0,8,8
0,0,0,8,16
0,0,0,8,48
0,0,0,9,-22
0,0,0,9,2
0,0,0,9,18
0,0,0,9,62
0,0,0,9,222
0,0,0,12,-63
0,0,0,12,4
0,0,0,12,13
0,0,0,12,36
0,0,0,12,37
0,0,0,12,112
0,0,0,13,6
0,0,0,13,294
0,0,0,15,-7
0,0,0,15,16
0,0,0,15,25
0,0,0,15,38
0,0,0,16,32
0,0,0,20,-336
0,0,0,20,-144
0,0,0,20,-80
0,0,0,20,-32
0,0,0,20,-16
0,0,0,20,48
0,0,0,20,176
0,0,0,21,-230
0,0,0,21,22
0,0,0,21,86
0,0,0,21,90
0,0,0,21,342
0,0,0,24,-2780
0,0,0,24,-572
0,0,0,24,-272
0,0,0,24,-128
0,0,0,24,-92
0,0,0,24,36
0,0,0,27,-351
0,0,0,27,-243
0,0,0,27,-135
0,0,0,27,-108
0,0,0,27,27
0,0,0,33,-26
0,0,0,33,70
0,0,0,36,37
0,0,0,37,82
0,0,0,37,1630
0,0,0,37,3262
0,0,0,45,-366
0,0,0,45,-50
0,0,0,45,-46
0,0,0,48,240
0,0,0,48,1396
0,0,0,52,112
0,0,0,52,928
0,0,0,54,81
0,0,0,54,297
0,0,0,57,-742
0,0,0,57,122
0,0,0,60,-767
0,0,0,60,484
0,0,0,61,-582
0,0,0,68,-2544
0,0,0,69,-22
0,0,0,69,106
0,0,0,72,-3024
0,0,0,72,20
0,0,0,72,485
0,0,0,77,934
0,0,0,81,-1242
0,0,0,81,-810
0,0,0,81,-378
0,0,0,81,-170
0,0,0,81,27
0,0,0,81,162
0,0,0,81,243
0,0,0,81,270
0,0,0,81,702
0,0,0,81,918
0,0,0,93,-5906
0,0,0,93,-978
0,0,0,93,-194
0,0,0,105,142
0,0,0,108,-540
0,0,0,108,324
0,0,0,116,-528
0,0,0,117,-198
0,0,0,117,6458
0,0,0,132,-1568
0,0,0,132,-592
0,0,0,132,272
0,0,0,132,6208
0,0,0,135,621
0,0,0,142,-1068
0,0,0,147,373
0,0,0,148,-1104
0,0,0,162,-1863
0,0,0,162,513
0,0,0,165,-502
0,0,0,189,-8802
0,0,0,189,-1458
0,0,0,189,-1350
0,0,0,189,-162
0,0,0,189,270
0,0,0,189,1026
0,0,0,189,1566
0,0,0,189,2038
0,0,0,189,3294
0,0,0,189,13122
0,0,0,189,32670
0,0,0,189,68418
0,0,0,192,1328
0,0,0,213,-107134
0,0,0,213,434
0,0,0,216,-540
0,0,0,216,3348
0,0,0,237,-6062
0,0,0,248,848
0,0,0,267,1573
0,0,0,270,-3159
0,0,0,297,-27702
0,0,0,297,-4077
0,0,0,297,-1026
0,0,0,297,-54
0,0,0,303,-1839
0,0,0,324,2484
0,0,0,351,621
0,0,0,357,-2998
0,0,0,372,752
0,0,0,381,-3454
0,0,0,405,-3942
0,0,0,405,-486
0,0,0,405,2646
0,0,0,432,-108
0,0,0,432,21492
0,0,0,459,297
0,0,0,468,7344
0,0,0,477,-9090
0,0,0,513,-185166
0,0,0,513,54
0,0,0,567,155493
0,0,0,573,-8254
0,0,0,621,-17010
0,0,0,723,13429
0,0,0,756,5616
0,0,0,852,-29392
0,0,0,897,4102
0,0,0,909,14642
0,0,0,1053,-8478
0,0,0,1080,10449
0,0,0,1107,16713
0,0,0,1509,-60982
0,0,0,1512,-33588
0,0,0,1668,680756
0,0,0,1701,-10422
0,0,0,1917,25218
0,0,0,2132,12224
0,0,0,2133,-4358826
0,0,0,2868,-11536
0,0,0,3456,-46224
0,0,0,4752,116100
0,0,0,4892,60432
0,0,0,6669,381618
0,0,0,7053,93490
0,0,0,7317,-860841
0,0,0,8493,-375282
0,0,0,10557,984258
0,0,0,20148,586096
0,0,0,21189,2097002
0,0,0,29912,1953488
0,0,0,34908,9108349
0,0,0,35208,-13365324
0,0,0,62181,35520714
0,0,0,97797,2560298
0,0,0,317277,-15813954
0,0,1,-324680493,-2251813448552
0,0,1,-12433203,17479222733
0,0,1,-12339678,16684141104
0,0,1,-4320540,3456648020
0,0,1,-4315140,3465719453
0,0,1,-2907603,-835577242
0,0,1,-2878203,-1878910392
0,0,1,-1103490,-427069591
0,0,1,-414990,-104504830
0,0,1,-399303,-97118521
0,0,1,-395274,95652315
0,0,1,-373971,-88027488
0,0,1,-348408,79155353
0,0,1,-177390,28599392
0,0,1,-177120,28691253
0,0,1,-152178,22937979
0,0,1,-121608,-16175977
0,0,1,-114267,-14867206
0,0,1,-87891,-10029164
0,0,1,-70308,-7800226
0,0,1,-67743,-488302
0,0,1,-64848,6356133
0,0,1,-61668,-5894377
0,0,1,-55971,-5096743
0,0,1,-48708,-4133437
0,0,1,-37638,2810594
0,0,1,-35283,2550917
0,0,1,-28593,-2531986
0,0,1,-25650,1570826
0,0,1,-25164,-1431763
0,0,1,-23679,-1402468
0,0,1,-21573,1231409
0,0,1,-21006,-1828204
0,0,1,-17658,-903076
0,0,1,-17571,-982899
0,0,1,-15951,-876112
0,0,1,-15876,-769426
0,0,1,-15180,-381475
0,0,1,-14553,-675736
0,0,1,-14499,-671983
0,0,1,-13311,591104
0,0,1,-13284,-589309
0,0,1,-11637,-449341
0,0,1,-11178,6660083
0,0,1,-8268,289464
0,0,1,-7218,381889
0,0,1,-6021,-179233
0,0,1,-5328,-149546
0,0,1,-5265,-147049
0,0,1,-4968,137423
0,0,1,-4887,141797
0,0,1,-4884,130980
0,0,1,-4725,-125012
0,0,1,-4353,110554
0,0,1,-4158,-103201
0,0,1,-4050,-99205
0,0,1,-3942,-95263
0,0,1,-3726,-87541
0,0,1,-3618,-83761
0,0,1,-3429,-82681
0,0,1,-3213,-70207
0,0,1,-3099,-66402
0,0,1,-3078,-65671
0,0,1,-2673,-53197
0,0,1,-2646,-52171
0,0,1,-2538,49214
0,0,1,-2448,46623
0,0,1,-2268,35714
0,0,1,-2268,41573
0,0,1,-2253,41158
0,0,1,-2196,39609
0,0,1,-2178,39123
0,0,1,-2154,38465
0,0,1,-2106,37199
0,0,1,-2106,43004
0,0,1,-1998,13547
0,0,1,-1863,-30922
0,0,1,-1863,-17557
0,0,1,-1782,-27763
0,0,1,-1755,-28330
0,0,1,-1743,-28011
0,0,1,-1593,-24361
0,0,1,-1350,-22768
0,0,1,-1215,16301
0,0,1,-1188,15896
0,0,1,-1161,14924
0,0,1,-1080,-13669
0,0,1,-1053,-26521
0,0,1,-918,-10699
0,0,1,-864,-10618
0,0,1,-828,-6586
0,0,1,-810,8876
0,0,1,-798,8778
0,0,1,-783,-8701
0,0,1,-783,-8431
0,0,1,-726,7584
0,0,1,-702,-7540
0,0,1,-666,5439
0,0,1,-648,-6622
0,0,1,-648,-6352
0,0,1,-633,-1551
0,0,1,-567,5231
0,0,1,-513,-4631
0,0,1,-513,-4489
0,0,1,-513,1343
0,0,1,-510,4434
0,0,1,-498,4278
0,0,1,-489,3510
0,0,1,-486,4124
0,0,1,-468,-3952
0,0,1,-468,2073
0,0,1,-459,-3787
0,0,1,-432,-3031
0,0,1,-405,-3139
0,0,1,-378,-6379
0,0,1,-378,3179
0,0,1,-351,-2545
0,0,1,-321,-2361
0,0,1,-318,2178
0,0,1,-297,-1897
0,0,1,-297,-1411
0,0,1,-282,1812
0,0,1,-267,1679
0,0,1,-243,-2761
0,0,1,-243,-1519
0,0,1,-228,-1321
0,0,1,-213,1057
0,0,1,-198,-1197
0,0,1,-189,965
0,0,1,-189,2423
0,0,1,-186,924
0,0,1,-174,882
0,0,1,-165,-833
0,0,1,-162,-817
0,0,1,-162,803
0,0,1,-162,1046
0,0,1,-159,-761
0,0,1,-141,-1182
0,0,1,-138,528
0,0,1,-138,729
0,0,1,-135,-709
0,0,1,-135,605
0,0,1,-135,1019
0,0,1,-129,-546
0,0,1,-126,545
0,0,1,-111,441
0,0,1,-108,-6919
0,0,1,-108,-601
0,0,1,-108,-439
0,0,1,-108,-385
0,0,1,-108,438
0,0,1,-102,252
0,0,1,-102,435
0,0,1,-93,-327
0,0,1,-84,-342
0,0,1,-81,-385
0,0,1,-81,-331
0,0,1,-81,-250
0,0,1,-81,-61
0,0,1,-81,425
0,0,1,-78,78
0,0,1,-75,252
0,0,1,-69,220
0,0,1,-66,-6
0,0,1,-66,213
0,0,1,-63,169
0,0,1,-63,190
0,0,1,-63,2319
0,0,1,-60,183
0,0,1,-54,-871
0,0,1,-54,-61
0,0,1,-54,74
0,0,1,-54,101
0,0,1,-48,128
0,0,1,-48,129
0,0,1,-45,139
0,0,1,-42,-168
0,0,1,-42,-105
0,0,1,-39,-95
0,0,1,-36,8
0,0,1,-33,-76
0,0,1,-33,74
0,0,1,-30,-246
0,0,1,-27,-1087
0,0,1,-27,-358
0,0,1,-27,101
0,0,1,-27,371
0,0,1,-21,-37
0,0,1,-21,36
0,0,1,-21,37
0,0,1,-18,-322
0,0,1,-18,-36
0,0,1,-18,-27
0,0,1,-18,28
0,0,1,-18,98
0,0,1,-15,-23
0,0,1,-15,-21
0,0,1,-15,22
0,0,1,-15,34
0,0,1,-15,35
0,0,1,-12,-16
0,0,1,-12,-14
0,0,1,-12,-9
0,0,1,-12,13
0,0,1,-12,18
0,0,1,-9,-10
0,0,1,-9,-8
0,0,1,-6,-5663
0,0,1,-6,-7
0,0,1,-6,-5
0,0,1,-6,-2
0,0,1,-6,4
0,0,1,-6,5
0,0,1,-6,6
0,0,1,-6,7
0,0,1,-3,-1717
0,0,1,-3,-7
0,0,1,-3,-3
0,0,1,-3,-1
0,0,1,-3,1
0,0,1,-3,3
0,0,1,-3,8
0,0,1,-3,9
0,0,1,-3,10
0,0,1,-3,29
0,0,1,3,-7
0,0,1,3,-5
0,0,1,3,-2
0,0,1,3,-1
0,0,1,3,3
0,0,1,3,4
0,0,1,3,13
0,0,1,6,-32
0,0,1,6,-19
0,0,1,6,-9
0,0,1,6,2
0,0,1,6,9
0,0,1,9,-3
0,0,1,9,35
0,0,1,12,-256
0,0,1,12,-57
0,0,1,12,-7
0,0,1,12,-6
0,0,1,12,25
0,0,1,15,-63
0,0,1,15,27
0,0,1,15,234
0,0,1,27,-547
0,0,1,27,-196
0,0,1,27,-169
0,0,1,27,-61
0,0,1,27,-34
0,0,1,27,-16
0,0,1,27,-7
0,0,1,27,74
0,0,1,27,209
0,0,1,36,318
0,0,1,42,-54
0,0,1,42,-21
0,0,1,48,-15
0,0,1,54,-115
0,0,1,54,128
0,0,1,54,12629
0,0,1,57,-1711
0,0,1,66,15
0,0,1,75,56
0,0,1,81,-61
0,0,1,81,263
0,0,1,81,695
0,0,1,102,1196
0,0,1,117,-395
0,0,1,120,213
0,0,1,132,279
0,0,1,135,-790
0,0,1,135,371
0,0,1,162,-682
0,0,1,162,668
0,0,1,162,14519
0,0,1,162,139394
0,0,1,189,2207
0,0,1,270,20
0,0,1,270,722
0,0,1,270,16355
0,0,1,303,63493
0,0,1,324,668
0,0,1,348,2835
0,0,1,540,34391
0,0,1,567,-601
0,0,1,648,-790
0,0,1,702,-13966
0,0,1,834,16397
0,0,1,1302,3528
0,0,1,1782,-19177
0,0,1,2214,40169
0,0,1,2430,-3004
0,0,1,2580,12123
0,0,1,2580,549326
0,0,1,2862,44219
0,0,1,4104,135236
0,0,1,5292,1111313
0,0,1,5382,11823
0,0,1,14634,-220651
0,0,1,20337,-1330840
0,0,1,937008,-326110462
0,0,1,9739332,23115950498
0,1,0,-24361802,-46290133200
0,1,0,-24361792,-46290173092
0,1,0,-9098765,10560141275
0,1,0,-3329837,-2339853701
0,1,0,-660097,-207241201
0,1,0,-380161,-90346145
0,1,0,-313632,67500540
0,1,0,-304649,-64823033
0,1,0,-304170,64467504
0,1,0,-303360,64828764
0,1,0,-128381,-19482581
0,1,0,-103886,12853060
0,1,0,-99681,13945519
0,1,0,-89069,-2005269
0,1,0,-54774,4888026
0,1,0,-51744,4513212
0,1,0,-39832,-7882648
0,1,0,-38877,1974411
0,1,0,-36401,2660799
0,1,0,-33321,2330055
0,1,0,-29181,-1928501
0,1,0,-29121,-1935457
0,1,0,-20817,911007
0,1,0,-19602,1049760
0,1,0,-19272,-829080
0,1,0,-19039,-1017759
0,1,0,-18392,1186248
0,1,0,-16445,1033067
0,1,0,-15645,748011
0,1,0,-15421,732011
0,1,0,-13600,605948
0,1,0,-12696,-658872
0,1,0,-11693,-490581
0,1,0,-11213,450699
0,1,0,-10590,415188
0,1,0,-7217,-238017
0,1,0,-6945,708975
0,1,0,-6546,-206048
0,1,0,-6481,-210273
0,1,0,-5992,175592
0,1,0,-4481,-129313
0,1,0,-4301,107147
0,1,0,-4225,99375
0,1,0,-4170,102268
0,1,0,-3744,86940
0,1,0,-3729,46431
0,1,0,-3234,69696
0,1,0,-2936,60264
0,1,0,-2902,-61132
0,1,0,-2744,92040
0,1,0,-2621,-82421
0,1,0,-2560,-50692
0,1,0,-2497,-78385
0,1,0,-2464,-47908
0,1,0,-2205,-40597
0,1,0,-2106,47520
0,1,0,-2071,36305
0,1,0,-2016,-36612
0,1,0,-1933,32075
0,1,0,-1761,-29057
0,1,0,-1565,-24501
0,1,0,-1501,29963
0,1,0,-1485,-38725
0,1,0,-1261,-17461
0,1,0,-1176,-15368
0,1,0,-1105,-14513
0,1,0,-1105,2975
0,1,0,-1072,13148
0,1,0,-1040,12540
0,1,0,-945,-11457
0,1,0,-850,9248
0,1,0,-845,9227
0,1,0,-816,-9252
0,1,0,-758,-7254
0,1,0,-712,-7480
0,1,0,-685,-6725
0,1,0,-680,6600
0,1,0,-672,-8388
0,1,0,-656,1148
0,1,0,-602,-1200
0,1,0,-600,15048
0,1,0,-561,-4161
0,1,0,-545,-15025
0,1,0,-545,4719
0,1,0,-541,8555
0,1,0,-512,-4628
0,1,0,-497,4095
0,1,0,-489,-4345
0,1,0,-481,3967
0,1,0,-439,3377
0,1,0,-432,-3588
0,1,0,-413,5739
0,1,0,-400,-3172
0,1,0,-392,2860
0,1,0,-369,-513
0,1,0,-344,-344
0,1,0,-301,1915
0,1,0,-289,1007
0,1,0,-278,15486
0,1,0,-264,360
0,1,0,-257,1551
0,1,0,-254,1476
0,1,0,-241,767
0,1,0,-234,1296
0,1,0,-225,1327
0,1,0,-221,-3669
0,1,0,-201,199
0,1,0,-193,927
0,1,0,-193,1183
0,1,0,-186,864
0,1,0,-185,-1033
0,1,0,-169,7751
0,1,0,-154,-784
0,1,0,-133,547
0,1,0,-130,-1120
0,1,0,-129,-369
0,1,0,-125,-597
0,1,0,-125,-581
0,1,0,-122,480
0,1,0,-118,494
0,1,0,-112,572
0,1,0,-112,956
0,1,0,-109,-2453
0,1,0,-109,107
0,1,0,-106,-448
0,1,0,-104,2856
0,1,0,-96,252
0,1,0,-93,1035
0,1,0,-90,0
0,1,0,-86,84
0,1,0,-85,-333
0,1,0,-82,80
0,1,0,-81,-225
0,1,0,-77,-245
0,1,0,-77,-213
0,1,0,-77,235
0,1,0,-73,71
0,1,0,-65,-337
0,1,0,-65,-177
0,1,0,-65,167
0,1,0,-65,207
0,1,0,-64,-260
0,1,0,-64,156
0,1,0,-63,173
0,1,0,-61,-245
0,1,0,-61,-165
0,1,0,-61,139
0,1,0,-50,48
0,1,0,-49,-1729
0,1,0,-49,111
0,1,0,-45,43
0,1,0,-42,0
0,1,0,-41,-121
0,1,0,-40,136
0,1,0,-38,78
0,1,0,-37,67
0,1,0,-33,-97
0,1,0,-33,-65
0,1,0,-32,-132
0,1,0,-30,84
0,1,0,-29,-5317
0,1,0,-29,-693
0,1,0,-29,-53
0,1,0,-29,59
0,1,0,-26,-48
0,1,0,-24,-56
0,1,0,-24,-52
0,1,0,-24,-24
0,1,0,-24,40
0,1,0,-22,-120
0,1,0,-22,30
0,1,0,-22,48
0,1,0,-18,0
0,1,0,-18,16
0,1,0,-17,23
0,1,0,-16,-36
0,1,0,-16,-24
0,1,0,-14,-26
0,1,0,-13,-53
0,1,0,-13,-5
0,1,0,-13,43
0,1,0,-13,203
0,1,0,-11,-711
0,1,0,-10,-16
0,1,0,-10,-6
0,1,0,-10,0
0,1,0,-8,-24
0,1,0,-7,-3
0,1,0,-6,-6
0,1,0,-5,35
0,1,0,-2,2
0,1,0,-1,7
0,1,0,-1,607
0,1,0,0,-36
0,1,0,0,2
0,1,0,0,8
0,1,0,2,4
0,1,0,3,-53
0,1,0,3,43
0,1,0,3,5067
0,1,0,5,1
0,1,0,6,0
0,1,0,6,4
0,1,0,6,16
0,1,0,7,23
0,1,0,8,12
0,1,0,9,-11
0,1,0,10,-12
0,1,0,10,10
0,1,0,10,26
0,1,0,13,-15
0,1,0,14,-16
0,1,0,14,32
0,1,0,15,-1
0,1,0,15,47
0,1,0,16,-36
0,1,0,17,17
0,1,0,19,-37
0,1,0,19,-21
0,1,0,26,-28
0,1,0,26,26
0,1,0,31,-1
0,1,0,31,127
0,1,0,31,511
0,1,0,34,-848
0,1,0,37,41
0,1,0,40,40
0,1,0,47,159
0,1,0,49,49
0,1,0,64,-228
0,1,0,67,-37
0,1,0,67,363
0,1,0,72,72
0,1,0,86,0
0,1,0,99,-94901
0,1,0,144,3900
0,1,0,159,-2769
0,1,0,168,168
0,1,0,175,543
0,1,0,195,3211
0,1,0,211,-178901
0,1,0,303,927
0,1,0,319,975
0,1,0,319,3743
0,1,0,320,72
0,1,0,360,360
0,1,0,632,-2324
0,1,0,639,-24865
0,1,0,666,9178
0,1,0,1407,-8737
0,1,0,2368,-7140
0,1,0,2598,-76752
0,1,0,30904,1441480
1,-1,0,-123446634,-3363130153612
1,-1,0,-61773369,143897530733
1,-1,0,-50398026,137723601140
1,-1,0,-42334395,-106012978354
1,-1,0,-41586426,103232979108
1,-1,0,-34476660,-44141945904
1,-1,0,-32978841,-72886150099
1,-1,0,-30216312,64197999936
1,-1,0,-30137460,-63673191984
1,-1,0,-26623095,52562527325
1,-1,0,-26578680,52747628976
1,-1,0,-21270078,-37745510252
1,-1,0,-20921910,-36828875575
1,-1,0,-20423328,-95860182016
1,-1,0,-17211084,-27210609712
1,-1,0,-14992383,-22339902131
1,-1,0,-12990012,18023565536
1,-1,0,-9979269,12136277717
1,-1,0,-8624787,-9747082315
1,-1,0,-8534958,10062580436
1,-1,0,-8089269,-8853505867
1,-1,0,-6984510,6773085332
1,-1,0,-6076500,6129857744
1,-1,0,-5736759,-5345216803
1,-1,0,-5501886,-3843622252
1,-1,0,-3871788,-2931378976
1,-1,0,-3686379,2725178885
1,-1,0,-3387030,3167386100
1,-1,0,-3292530,-2314599724
1,-1,0,-2969556,-1968891184
1,-1,0,-2949144,-1948623040
1,-1,0,-2857317,1859741756
1,-1,0,-2605590,-1618310156
1,-1,0,-2283810,-1327854700
1,-1,0,-2059413,1103781365
1,-1,0,-2042133,1123753589
1,-1,0,-2012379,1075014053
1,-1,0,-2000004,1089165528
1,-1,0,-1983354,-1074603340
1,-1,0,-1732092,876862484
1,-1,0,-1731552,877436720
1,-1,0,-1692969,-847126963
1,-1,0,-1661160,824500800
1,-1,0,-1601709,760293413
1,-1,0,-1558488,749254368
1,-1,0,-1558023,749723453
1,-1,0,-1329954,590670260
1,-1,0,-1297851,-568771867
1,-1,0,-1191519,-544471475
1,-1,0,-1078509,-430806235
1,-1,0,-951468,4357206224
1,-1,0,-937023,-348885875
1,-1,0,-860532,-307045936
1,-1,0,-819762,286376404
1,-1,0,-737466,-82987084
1,-1,0,-734496,-242047162
1,-1,0,-673386,46258548
1,-1,0,-662217,203785613
1,-1,0,-658842,206000180
1,-1,0,-636189,195470423
1,-1,0,-633975,1826567261
1,-1,0,-603492,-179993008
1,-1,0,-596634,-177553612
1,-1,0,-585348,-139137680
1,-1,0,-560994,164964500
1,-1,0,-488445,-131270779
1,-1,0,-483720,129611996
1,-1,0,-479724,128009168
1,-1,0,-476406,126684276
1,-1,0,-435876,-110653552
1,-1,0,-435174,-110386252
1,-1,0,-434661,149758613
1,-1,0,-384690,-93758508
1,-1,0,-368835,192619925
1,-1,0,-326769,71978525
1,-1,0,-311406,66964436
1,-1,0,-284379,-34016347
1,-1,0,-279384,-56808640
1,-1,0,-260376,-51085504
1,-1,0,-258675,-50529547
1,-1,0,-244176,-46392256
1,-1,0,-240828,-46218160
1,-1,0,-236697,-44267987
1,-1,0,-235779,-30117547
1,-1,0,-231864,-42915520
1,-1,0,-230379,42631685
1,-1,0,-229371,42339429
1,-1,0,-220767,-39869299
1,-1,0,-220590,-6086700
1,-1,0,-219945,39757665
1,-1,0,-219660,39865616
1,-1,0,-217689,39147821
1,-1,0,-202434,30930452
1,-1,0,-191364,47847248
1,-1,0,-188340,-31409200
1,-1,0,-185193,90733261
1,-1,0,-184344,-30404800
1,-1,0,-184182,-30378124
1,-1,0,-181668,27905104
1,-1,0,-177405,-28999099
1,-1,0,-175140,28255329
1,-1,0,-171789,30891653
1,-1,0,-171060,-37419184
1,-1,0,-152187,16325477
1,-1,0,-147225,323394349
1,-1,0,-146328,-21391552
1,-1,0,-146220,21557456
1,-1,0,-143925,19323125
1,-1,0,-141090,-21224044
1,-1,0,-140610,20329416
1,-1,0,-139692,20130768
1,-1,0,-139452,20203200
1,-1,0,-136338,19496276
1,-1,0,-134757,-18511979
1,-1,0,-133782,-18800684
1,-1,0,-129669,17997525
1,-1,0,-125004,17040528
1,-1,0,-118599,-9168707
1,-1,0,-110067,-14594059
1,-1,0,-99159,-11993635
1,-1,0,-97080,-11711296
1,-1,0,-93435,37261925
1,-1,0,-92220,-10756144
1,-1,0,-88845,-9307675
1,-1,0,-87657,9005453
1,-1,0,-87009,-9855235
1,-1,0,-85182,9590400
1,-1,0,-84849,-9762787
1,-1,0,-81474,9627668
1,-1,0,-80421,-9586234
1,-1,0,-79194,4313908
1,-1,0,-75345,-7929379
1,-1,0,-74346,-1582732
1,-1,0,-74151,7823781
1,-1,0,-70674,-7214014
1,-1,0,-65259,6443013
1,-1,0,-62829,-7673947
1,-1,0,-61668,85828176
1,-1,0,-60957,6006429
1,-1,0,-56013,-5087899
1,-1,0,-55275,5016581
1,-1,0,-54474,-5201164
1,-1,0,-50532,-723376
1,-1,0,-50283,4352517
1,-1,0,-48255,4092101
1,-1,0,-48177,4082193
1,-1,0,-47670,4195700
1,-1,0,-47022,-4056364
1,-1,0,-46635,-2942075
1,-1,0,-45291,3721221
1,-1,0,-44700,-3626416
1,-1,0,-44052,-4058416
1,-1,0,-43728,3165056
1,-1,0,-41757,-3273877
1,-1,0,-41370,2022196
1,-1,0,-40839,-2960515
1,-1,0,-40005,-3069799
1,-1,0,-39759,3062105
1,-1,0,-39570,-4336300
1,-1,0,-38445,-1310454
1,-1,0,-38355,-2881675
1,-1,0,-37410,-2753884
1,-1,0,-37329,-2766115
1,-1,0,-37140,2763728
1,-1,0,-36969,-2578275
1,-1,0,-36843,-2712763
1,-1,0,-35565,-2378619
1,-1,0,-35520,-2567800
1,-1,0,-34701,-2994867
1,-1,0,-33738,-2381068
1,-1,0,-33441,-2345347
1,-1,0,-33048,-2304184
1,-1,0,-33009,-3433987
1,-1,0,-32820,81872
1,-1,0,-32610,-2258284
1,-1,0,-32415,-38944819
1,-1,0,-32226,-2218636
1,-1,0,-31605,-1815499
1,-1,0,-30957,-2088739
1,-1,0,-30525,-2045755
1,-1,0,-30444,1941200
1,-1,0,-30417,-2033443
1,-1,0,-30345,1961229
1,-1,0,-30174,-2371564
1,-1,0,-29697,-1962371
1,-1,0,-29580,-1950256
1,-1,0,-29445,1958075
1,-1,0,-29337,-1926739
1,-1,0,-28770,1860200
1,-1,0,-27906,-1790956
1,-1,0,-27717,-1809883
1,-1,0,-27384,-1737360
1,-1,0,-25383,1562913
1,-1,0,-24723,1502433
1,-1,0,-24204,-1444240
1,-1,0,-23979,-1532715
1,-1,0,-23004,156528
1,-1,0,-22965,1345175
1,-1,0,-22533,-1297963
1,-1,0,-22479,1558853
1,-1,0,-21966,-2200492
1,-1,0,-21753,1240173
1,-1,0,-21459,-1204587
1,-1,0,-20643,-1133803
1,-1,0,-20562,-1014328
1,-1,0,-20454,-1120843
1,-1,0,-20184,1086272
1,-1,0,-19914,-1053964
1,-1,0,-19725,908261
1,-1,0,-19665,-1506083
1,-1,0,-19104,-1013248
1,-1,0,-18834,999764
1,-1,0,-18618,2408948
1,-1,0,-18564,-968752
1,-1,0,-18213,950165
1,-1,0,-17787,-909979
1,-1,0,-17565,900431
1,-1,0,-16944,828800
1,-1,0,-16890,5300
1,-1,0,-16485,-791659
1,-1,0,-16296,-88984
1,-1,0,-16134,430388
1,-1,0,-15972,276272
1,-1,0,-15915,738181
1,-1,0,-15378,-730172
1,-1,0,-15054,715860
1,-1,0,-14844,-692400
1,-1,0,-14622,684215
1,-1,0,-14487,697364
1,-1,0,-14379,-2928763
1,-1,0,-14331,664677
1,-1,0,-14001,574109
1,-1,0,-13812,-258976
1,-1,0,-13677,-612244
1,-1,0,-13650,-707500
1,-1,0,-13290,-586396
1,-1,0,-13245,-559675
1,-1,0,-12894,-697564
1,-1,0,-12489,-534079
1,-1,0,-12462,-532972
1,-1,0,-12396,-1140144
1,-1,0,-12354,531476
1,-1,0,-12273,-452323
1,-1,0,-11922,364940
1,-1,0,-11733,-486235
1,-1,0,-11652,-481456
1,-1,0,-11598,483668
1,-1,0,-11436,414296
1,-1,0,-11382,-483724
1,-1,0,-11382,-464716
1,-1,0,-11193,-533431
1,-1,0,-11193,438893
1,-1,0,-11166,456948
1,-1,0,-11058,450348
1,-1,0,-11031,448703
1,-1,0,-11016,447808
1,-1,0,-10977,445419
1,-1,0,-10950,443780
1,-1,0,-10707,420101
1,-1,0,-10572,-415792
1,-1,0,-10491,416223
1,-1,0,-10410,-400780
1,-1,0,-10278,-400204
1,-1,0,-10221,536741
1,-1,0,-10113,-387523
1,-1,0,-10032,-384256
1,-1,0,-9762,-368812
1,-1,0,-9627,-361171
1,-1,0,-9465,-352531
1,-1,0,-9357,-346051
1,-1,0,-9246,-339898
1,-1,0,-9006,331028
1,-1,0,-8979,328949
1,-1,0,-8790,319140
1,-1,0,-8772,-314032
1,-1,0,-8685,-412507
1,-1,0,-8607,-305203
1,-1,0,-8412,-294832
1,-1,0,-8331,-278011
1,-1,0,-8289,215165
1,-1,0,-8211,288437
1,-1,0,-8145,-488979
1,-1,0,-8019,278309
1,-1,0,-7764,264420
1,-1,0,-7737,-259867
1,-1,0,-7332,-239536
1,-1,0,-7314,-225452
1,-1,0,-7089,-227971
1,-1,0,-7008,-224065
1,-1,0,-6969,175725
1,-1,0,-6846,-356716
1,-1,0,-6792,-213184
1,-1,0,-6789,376533
1,-1,0,-6759,-48987
1,-1,0,-6414,-230572
1,-1,0,-6333,919493
1,-1,0,-6225,-35875
1,-1,0,-5982,179585
1,-1,0,-5928,-174196
1,-1,0,-5820,-163504
1,-1,0,-5739,-165907
1,-1,0,-5685,-111691
1,-1,0,-5658,-190990
1,-1,0,-5523,-156619
1,-1,0,-5469,164357
1,-1,0,-5364,152748
1,-1,0,-5322,150948
1,-1,0,-5226,-145036
1,-1,0,-5199,-160507
1,-1,0,-5199,-142995
1,-1,0,-5199,352493
1,-1,0,-5172,-139312
1,-1,0,-5121,-165999
1,-1,0,-5118,136628
1,-1,0,-5064,-137152
1,-1,0,-4902,-132940
1,-1,0,-4902,47852
1,-1,0,-4902,116324
1,-1,0,-4902,133334
1,-1,0,-4875,-128539
1,-1,0,-4869,4717525
1,-1,0,-4767,38861
1,-1,0,-4719,-123603
1,-1,0,-4713,59597
1,-1,0,-4689,124893
1,-1,0,-4686,124532
1,-1,0,-4524,71288
1,-1,0,-4506,117556
1,-1,0,-4482,116628
1,-1,0,-4470,-113932
1,-1,0,-4446,-122571
1,-1,0,-4443,-112987
1,-1,0,-4443,115109
1,-1,0,-4443,1075877
1,-1,0,-4401,-106595
1,-1,0,-4362,-105292
1,-1,0,-4314,110148
1,-1,0,-4278,-106636
1,-1,0,-4230,106956
1,-1,0,-4209,90653
1,-1,0,-4200,-100000
1,-1,0,-4092,-94384
1,-1,0,-4071,100989
1,-1,0,-4065,-98758
1,-1,0,-4062,100668
1,-1,0,-4041,99891
1,-1,0,-4011,124037
1,-1,0,-3999,98343
1,-1,0,-3978,97572
1,-1,0,-3957,96803
1,-1,0,-3957,106037
1,-1,0,-3930,85500
1,-1,0,-3930,174644
1,-1,0,-3849,48689
1,-1,0,-3843,93397
1,-1,0,-3822,-95788
1,-1,0,-3816,-88000
1,-1,0,-3810,91476
1,-1,0,-3687,-174979
1,-1,0,-3627,91737
1,-1,0,-3474,79668
1,-1,0,-3474,79687
1,-1,0,-3471,-449299
1,-1,0,-3471,75824
1,-1,0,-3309,74069
1,-1,0,-3279,-71059
1,-1,0,-3255,-63523
1,-1,0,-3201,-69571
1,-1,0,-3174,-70732
1,-1,0,-3174,98612
1,-1,0,-3138,68372
1,-1,0,-3129,-31347
1,-1,0,-3123,-57299
1,-1,0,-3039,-344755
1,-1,0,-3012,-52912
1,-1,0,-3000,-62500
1,-1,0,-2958,-61228
1,-1,0,-2904,-59500
1,-1,0,-2826,-57123
1,-1,0,-2799,58193
1,-1,0,-2796,168272
1,-1,0,-2715,-53723
1,-1,0,-2715,12806
1,-1,0,-2709,54965
1,-1,0,-2649,-51795
1,-1,0,-2634,-51724
1,-1,0,-2634,34140
1,-1,0,-2628,-51203
1,-1,0,-2580,-59824
1,-1,0,-2580,33488
1,-1,0,-2526,-49132
1,-1,0,-2505,-47299
1,-1,0,-2499,-54532
1,-1,0,-2472,-46000
1,-1,0,-2433,46805
1,-1,0,-2394,-43052
1,-1,0,-2364,44828
1,-1,0,-2337,44045
1,-1,0,-2310,5300
1,-1,0,-2277,43317
1,-1,0,-2253,-40603
1,-1,0,-2229,-161803
1,-1,0,-2202,-39628
1,-1,0,-2175,38861
1,-1,0,-2148,-50860
1,-1,0,-2121,-37387
1,-1,0,-2094,-33580
1,-1,0,-2094,18908
1,-1,0,-2094,55250
1,-1,0,-2043,-35037
1,-1,0,-2040,-35200
1,-1,0,-2040,-33472
1,-1,0,-2037,36405
1,-1,0,-2013,-31339
1,-1,0,-2010,-33100
1,-1,0,-1986,-35308
1,-1,0,-1986,-33580
1,-1,0,-1974,-35082
1,-1,0,-1959,-33283
1,-1,0,-1932,-32176
1,-1,0,-1932,-14896
1,-1,0,-1932,33542
1,-1,0,-1905,-31555
1,-1,0,-1905,32597
1,-1,0,-1890,-40300
1,-1,0,-1884,31951
1,-1,0,-1863,31421
1,-1,0,-1857,-30275
1,-1,0,-1824,30464
1,-1,0,-1797,30005
1,-1,0,-1794,29700
1,-1,0,-1743,-114067
1,-1,0,-1716,-26992
1,-1,0,-1704,-27072
1,-1,0,-1689,-107155
1,-1,0,-1689,240173
1,-1,0,-1662,-25668
1,-1,0,-1662,-24940
1,-1,0,-1662,-5932
1,-1,0,-1635,-100459
1,-1,0,-1635,-25075
1,-1,0,-1635,23957
1,-1,0,-1605,-24491
1,-1,0,-1581,-23806
1,-1,0,-1581,24605
1,-1,0,-1575,14186
1,-1,0,-1569,24317
1,-1,0,-1554,-23266
1,-1,0,-1554,-23212
1,-1,0,-1527,-22591
1,-1,0,-1527,22877
1,-1,0,-1500,-20539
1,-1,0,-1500,-18352
1,-1,0,-1500,-15625
1,-1,0,-1500,22742
1,-1,0,-1473,-21403
1,-1,0,-1446,212660
1,-1,0,-1419,-34363
1,-1,0,-1407,-19955
1,-1,0,-1392,-19648
1,-1,0,-1392,2816
1,-1,0,-1380,20075
1,-1,0,-1365,20123
1,-1,0,-1338,-67492
1,-1,0,-1338,19124
1,-1,0,-1317,18741
1,-1,0,-1305,22637
1,-1,0,-1284,-14460
1,-1,0,-1284,-11440
1,-1,0,-1275,17845
1,-1,0,-1263,17596
1,-1,0,-1257,-16947
1,-1,0,-1257,7109
1,-1,0,-1224,-15332
1,-1,0,-1197,16245
1,-1,0,-1149,-17083
1,-1,0,-1149,-14545
1,-1,0,-1125,-244843
1,-1,0,-1122,-15004
1,-1,0,-1122,11348
1,-1,0,-1122,14750
1,-1,0,-1095,-14275
1,-1,0,-1095,-13654
1,-1,0,-1095,9917
1,-1,0,-1095,14345
1,-1,0,-1095,15371
1,-1,0,-1092,14166
1,-1,0,-1071,14161
1,-1,0,-1068,-13168
1,-1,0,-1068,13400
1,-1,0,-1053,-12859
1,-1,0,-1047,13305
1,-1,0,-1041,-12671
1,-1,0,-1041,-12628
1,-1,0,-1041,-11683
1,-1,0,-1032,13022
1,-1,0,-1029,-2047
1,-1,0,-1017,12741
1,-1,0,-1014,-11980
1,-1,0,-1014,116
1,-1,0,-1011,12367
1,-1,0,-987,-11683
1,-1,0,-987,-9307
1,-1,0,-987,12185
1,-1,0,-966,-11318
1,-1,0,-960,-11008
1,-1,0,-960,-4096
1,-1,0,-960,11591
1,-1,0,-960,13184
1,-1,0,-960,14048
1,-1,0,-960,22391
1,-1,0,-957,11637
1,-1,0,-945,-10188
1,-1,0,-939,10873
1,-1,0,-936,-10816
1,-1,0,-933,-10603
1,-1,0,-933,-7147
1,-1,0,-933,11213
1,-1,0,-933,20501
1,-1,0,-906,-10252
1,-1,0,-906,-6148
1,-1,0,-900,-10416
1,-1,0,-897,13113
1,-1,0,-891,10597
1,-1,0,-879,-29395
1,-1,0,-879,-9847
1,-1,0,-879,-1747
1,-1,0,-879,4085
1,-1,0,-879,10403
1,-1,0,-864,83520
1,-1,0,-852,-9469
1,-1,0,-852,7136
1,-1,0,-852,9296
1,-1,0,-840,9581
1,-1,0,-837,9525
1,-1,0,-825,-8875
1,-1,0,-825,-8470
1,-1,0,-825,4436
1,-1,0,-810,-8684
1,-1,0,-804,8978
1,-1,0,-798,-8524
1,-1,0,-798,-8428
1,-1,0,-792,8766
1,-1,0,-792,8777
1,-1,0,-786,3636
1,-1,0,-774,8500
1,-1,0,-771,8405
1,-1,0,-771,8486
1,-1,0,-756,-14896
1,-1,0,-747,-7675
1,-1,0,-744,-7552
1,-1,0,-735,-7489
1,-1,0,-729,7853
1,-1,0,-717,-6391
1,-1,0,-717,-2530
1,-1,0,-717,7541
1,-1,0,-717,23741
1,-1,0,-699,-6939
1,-1,0,-699,8493
1,-1,0,-690,-102700
1,-1,0,-690,-12844
1,-1,0,-690,-6796
1,-1,0,-690,-5932
1,-1,0,-687,7065
1,-1,0,-663,-16867
1,-1,0,-663,-6283
1,-1,0,-663,7757
1,-1,0,-660,-6448
1,-1,0,-657,6597
1,-1,0,-642,6420
1,-1,0,-639,423
1,-1,0,-639,6381
1,-1,0,-636,6164
1,-1,0,-633,-3603
1,-1,0,-615,-5719
1,-1,0,-609,-14275
1,-1,0,-609,-5662
1,-1,0,-597,5685
1,-1,0,-591,6381
1,-1,0,-588,-5344
1,-1,0,-585,-6325
1,-1,0,-585,5596
1,-1,0,-582,-5284
1,-1,0,-582,-5257
1,-1,0,-582,-3799
1,-1,0,-579,3029
1,-1,0,-576,-5236
1,-1,0,-555,-11899
1,-1,0,-555,-4987
1,-1,0,-555,-1369
1,-1,0,-555,1925
1,-1,0,-555,4976
1,-1,0,-546,-4716
1,-1,0,-537,301
1,-1,0,-531,4277
1,-1,0,-528,-11008
1,-1,0,-528,-4528
1,-1,0,-528,2303
1,-1,0,-528,5376
1,-1,0,-501,-5851
1,-1,0,-501,-2233
1,-1,0,-501,4437
1,-1,0,-495,-4179
1,-1,0,-495,4365
1,-1,0,-483,-3915
1,-1,0,-480,-3968
1,-1,0,-477,-3893
1,-1,0,-474,-5068
1,-1,0,-474,-3016
1,-1,0,-474,4112
1,-1,0,-474,15668
1,-1,0,-471,-3819
1,-1,0,-465,3978
1,-1,0,-462,-3267
1,-1,0,-459,3909
1,-1,0,-453,-3600
1,-1,0,-447,-7795
1,-1,0,-447,-4339
1,-1,0,-447,-3529
1,-1,0,-447,-3528
1,-1,0,-447,2033
1,-1,0,-447,2573
1,-1,0,-447,3437
1,-1,0,-447,3761
1,-1,0,-447,31733
1,-1,0,-438,-3861
1,-1,0,-438,-3421
1,-1,0,-429,-3315
1,-1,0,-423,-3245
1,-1,0,-420,-3232
1,-1,0,-420,-3223
1,-1,0,-420,-1072
1,-1,0,-420,2546
1,-1,0,-420,3221
1,-1,0,-420,30032
1,-1,0,-417,3141
1,-1,0,-408,-4428
1,-1,0,-399,1805
1,-1,0,-393,-3043
1,-1,0,-393,3113
1,-1,0,-393,3194
1,-1,0,-390,2356
1,-1,0,-387,2745
1,-1,0,-387,3029
1,-1,0,-372,-1952
1,-1,0,-366,-3340
1,-1,0,-366,-2092
1,-1,0,-366,980
1,-1,0,-366,2708
1,-1,0,-366,2789
1,-1,0,-363,11013
1,-1,0,-357,-3179
1,-1,0,-357,2357
1,-1,0,-357,2793
1,-1,0,-351,2621
1,-1,0,-351,2637
1,-1,0,-339,-2827
1,-1,0,-339,-2395
1,-1,0,-339,-1963
1,-1,0,-339,-1747
1,-1,0,-339,2357
1,-1,0,-339,2573
1,-1,0,-339,9269
1,-1,0,-330,2420
1,-1,0,-312,-5824
1,-1,0,-312,-3880
1,-1,0,-312,-2044
1,-1,0,-312,737
1,-1,0,-312,1088
1,-1,0,-312,1790
1,-1,0,-312,2060
1,-1,0,-312,2168
1,-1,0,-312,2195
1,-1,0,-306,-2124
1,-1,0,-306,-1986
1,-1,0,-303,2157
1,-1,0,-294,-8012
1,-1,0,-294,-1868
1,-1,0,-285,-3259
1,-1,0,-285,-2395
1,-1,0,-285,-1963
1,-1,0,-285,-1774
1,-1,0,-285,-1531
1,-1,0,-285,-1342
1,-1,0,-285,116
1,-1,0,-285,1669
1,-1,0,-285,3491
1,-1,0,-285,1184741
1,-1,0,-282,-1754
1,-1,0,-282,-1624
1,-1,0,-279,-1763
1,-1,0,-273,2397
1,-1,0,-267,1773
1,-1,0,-264,-10944
1,-1,0,-264,7920
1,-1,0,-261,-7389
1,-1,0,-261,-1510
1,-1,0,-261,1690
1,-1,0,-258,-1612
1,-1,0,-258,-1504
1,-1,0,-252,-1494
1,-1,0,-252,1062
1,-1,0,-249,1593
1,-1,0,-246,1540
1,-1,0,-243,1525
1,-1,0,-243,8693
1,-1,0,-240,-7804
1,-1,0,-240,1506
1,-1,0,-237,885
1,-1,0,-234,-1332
1,-1,0,-234,-1276
1,-1,0,-231,-1666
1,-1,0,-231,-1288
1,-1,0,-231,-451
1,-1,0,-231,1007
1,-1,0,-231,1277
1,-1,0,-231,1385
1,-1,0,-231,1412
1,-1,0,-231,1421
1,-1,0,-231,1439
1,-1,0,-231,1917
1,-1,0,-225,1357
1,-1,0,-225,1636
1,-1,0,-225,9981
1,-1,0,-222,1330
1,-1,0,-216,5328
1,-1,0,-210,-1123
1,-1,0,-210,1225
1,-1,0,-207,1197
1,-1,0,-204,-1720
1,-1,0,-204,-1504
1,-1,0,-204,-1180
1,-1,0,-204,-640
1,-1,0,-204,-208
1,-1,0,-204,872
1,-1,0,-204,1169
1,-1,0,-195,-1096
1,-1,0,-195,-675
1,-1,0,-195,1101
1,-1,0,-192,4224
1,-1,0,-189,-955
1,-1,0,-189,4095
1,-1,0,-186,1026
1,-1,0,-180,-1024
1,-1,0,-180,-886
1,-1,0,-177,-1315
1,-1,0,-177,-964
1,-1,0,-177,-883
1,-1,0,-177,-856
1,-1,0,-177,-829
1,-1,0,-177,413
1,-1,0,-177,629
1,-1,0,-177,845
1,-1,0,-177,4004
1,-1,0,-177,325277
1,-1,0,-171,-819
1,-1,0,-168,882
1,-1,0,-162,-754
1,-1,0,-159,-515
1,-1,0,-153,-691
1,-1,0,-153,749
1,-1,0,-150,-964
1,-1,0,-150,-775
1,-1,0,-150,-748
1,-1,0,-150,-640
1,-1,0,-150,-532
1,-1,0,-150,116
1,-1,0,-150,500
1,-1,0,-150,548
1,-1,0,-150,575
1,-1,0,-150,700
1,-1,0,-150,737
1,-1,0,-150,746
1,-1,0,-150,764
1,-1,0,-150,1250
1,-1,0,-150,2600
1,-1,0,-150,80036
1,-1,0,-147,-651
1,-1,0,-144,-691
1,-1,0,-144,704
1,-1,0,-141,-335
1,-1,0,-138,-580
1,-1,0,-138,660
1,-1,0,-135,573
1,-1,0,-132,-552
1,-1,0,-132,-298
1,-1,0,-132,592
1,-1,0,-126,585
1,-1,0,-123,-532
1,-1,0,-123,-505
1,-1,0,-123,-478
1,-1,0,-123,-451
1,-1,0,-123,-235
1,-1,0,-123,197
1,-1,0,-123,602
1,-1,0,-123,629
1,-1,0,-123,683
1,-1,0,-120,-704
1,-1,0,-120,90
1,-1,0,-120,544
1,-1,0,-117,441
1,-1,0,-117,517
1,-1,0,-114,-300
1,-1,0,-114,468
1,-1,0,-114,498
1,-1,0,-111,437
1,-1,0,-108,720
1,-1,0,-108,1368
1,-1,0,-105,-389
1,-1,0,-105,-299
1,-1,0,-102,-618
1,-1,0,-102,-396
1,-1,0,-102,-372
1,-1,0,-99,-363
1,-1,0,-96,-4096
1,-1,0,-96,-2881
1,-1,0,-96,-424
1,-1,0,-96,-397
1,-1,0,-96,-343
1,-1,0,-96,-316
1,-1,0,-96,-235
1,-1,0,-96,-208
1,-1,0,-96,35
1,-1,0,-96,62
1,-1,0,-96,72
1,-1,0,-96,224
1,-1,0,-96,305
1,-1,0,-96,332
1,-1,0,-96,440
1,-1,0,-93,5
1,-1,0,-90,-232
1,-1,0,-90,564
1,-1,0,-87,-775
1,-1,0,-87,-355
1,-1,0,-87,-291
1,-1,0,-84,-304
1,-1,0,-84,392
1,-1,0,-81,-261
1,-1,0,-81,301
1,-1,0,-78,-428
1,-1,0,-78,282
1,-1,0,-78,295
1,-1,0,-75,261
1,-1,0,-75,266
1,-1,0,-75,325
1,-1,0,-75,413
1,-1,0,-72,-218
1,-1,0,-72,254
1,-1,0,-72,256
1,-1,0,-72,624
1,-1,0,-69,-1963
1,-1,0,-69,-667
1,-1,0,-69,-181
1,-1,0,-69,-127
1,-1,0,-69,-100
1,-1,0,-69,-19
1,-1,0,-69,116
1,-1,0,-69,197
1,-1,0,-69,224
1,-1,0,-69,233
1,-1,0,-69,251
1,-1,0,-69,305
1,-1,0,-69,575
1,-1,0,-69,2357
1,-1,0,-66,-13068
1,-1,0,-66,-121
1,-1,0,-66,-58
1,-1,0,-66,425
1,-1,0,-63,-179
1,-1,0,-60,-1200
1,-1,0,-60,-176
1,-1,0,-60,2
1,-1,0,-60,186
1,-1,0,-57,-1083
1,-1,0,-57,-152
1,-1,0,-57,-147
1,-1,0,-57,-143
1,-1,0,-57,104
1,-1,0,-57,181
1,-1,0,-54,-148
1,-1,0,-54,-122
1,-1,0,-54,128
1,-1,0,-54,164
1,-1,0,-54,180
1,-1,0,-54,360
1,-1,0,-51,-139
1,-1,0,-51,-127
1,-1,0,-51,141
1,-1,0,-48,36
1,-1,0,-45,121
1,-1,0,-45,128
1,-1,0,-45,157
1,-1,0,-45,200
1,-1,0,-42,-748
1,-1,0,-42,-559
1,-1,0,-42,-370
1,-1,0,-42,-316
1,-1,0,-42,-262
1,-1,0,-42,-245
1,-1,0,-42,-154
1,-1,0,-42,-109
1,-1,0,-42,-95
1,-1,0,-42,-84
1,-1,0,-42,-46
1,-1,0,-42,8
1,-1,0,-42,35
1,-1,0,-42,62
1,-1,0,-42,89
1,-1,0,-42,98
1,-1,0,-42,170
1,-1,0,-42,359
1,-1,0,-42,980
1,-1,0,-42,1331
1,-1,0,-39,-85
1,-1,0,-39,95
1,-1,0,-39,195
1,-1,0,-36,-72
1,-1,0,-36,76
1,-1,0,-36,80
1,-1,0,-36,92
1,-1,0,-36,168
1,-1,0,-33,-118
1,-1,0,-33,-67
1,-1,0,-33,-64
1,-1,0,-33,57
1,-1,0,-33,81
1,-1,0,-33,82
1,-1,0,-33,125
1,-1,0,-33,238
1,-1,0,-30,-56
1,-1,0,-30,-44
1,-1,0,-30,63
1,-1,0,-30,68
1,-1,0,-30,72
1,-1,0,-30,120
1,-1,0,-30,203
1,-1,0,-30,276
1,-1,0,-27,-219
1,-1,0,-27,-43
1,-1,0,-27,37
1,-1,0,-27,38
1,-1,0,-27,61
1,-1,0,-27,63
1,-1,0,-24,-192
1,-1,0,-24,-40
1,-1,0,-24,-32
1,-1,0,-24,0
1,-1,0,-24,52
1,-1,0,-24,64
1,-1,0,-24,224
1,-1,0,-21,-35
1,-1,0,-21,-31
1,-1,0,-21,-27
1,-1,0,-21,-11
1,-1,0,-21,37
1,-1,0,-21,41
1,-1,0,-21,43
1,-1,0,-21,45
1,-1,0,-21,63
1,-1,0,-21,117
1,-1,0,-18,-92
1,-1,0,-18,-44
1,-1,0,-18,-36
1,-1,0,-18,-28
1,-1,0,-18,-25
1,-1,0,-18,20
1,-1,0,-18,34
1,-1,0,-18,40
1,-1,0,-18,46
1,-1,0,-18,48
1,-1,0,-15,-883
1,-1,0,-15,-262
1,-1,0,-15,-235
1,-1,0,-15,-127
1,-1,0,-15,-100
1,-1,0,-15,-73
1,-1,0,-15,-59
1,-1,0,-15,-26
1,-1,0,-15,-20
1,-1,0,-15,-1
1,-1,0,-15,16
1,-1,0,-15,17
1,-1,0,-15,26
1,-1,0,-15,27
1,-1,0,-15,29
1,-1,0,-15,45
1,-1,0,-15,62
1,-1,0,-15,89
1,-1,0,-15,116
1,-1,0,-15,197
1,-1,0,-15,224
1,-1,0,-15,440
1,-1,0,-15,1925
1,-1,0,-15,5300
1,-1,0,-12,-48
1,-1,0,-12,-16
1,-1,0,-12,-14
1,-1,0,-12,-13
1,-1,0,-12,-12
1,-1,0,-12,-8
1,-1,0,-12,-4
1,-1,0,-12,0
1,-1,0,-12,16
1,-1,0,-12,18
1,-1,0,-12,19
1,-1,0,-12,20
1,-1,0,-12,28
1,-1,0,-12,40
1,-1,0,-9,-36
1,-1,0,-9,-11
1,-1,0,-9,-10
1,-1,0,-9,-8
1,-1,0,-9,-7
1,-1,0,-9,-5
1,-1,0,-9,-3
1,-1,0,-9,9
1,-1,0,-9,11
1,-1,0,-9,12
1,-1,0,-9,45
1,-1,0,-6,-12
1,-1,0,-6,-10
1,-1,0,-6,-6
1,-1,0,-6,-5
1,-1,0,-6,-2
1,-1,0,-6,0
1,-1,0,-6,4
1,-1,0,-6,6
1,-1,0,-6,9
1,-1,0,-6,12
1,-1,0,-6,17
1,-1,0,-6,20
1,-1,0,-6,28
1,-1,0,-6,52
1,-1,0,-3,-171
1,-1,0,-3,-76
1,-1,0,-3,-11
1,-1,0,-3,-4
1,-1,0,-3,-3
1,-1,0,-3,-2
1,-1,0,-3,6
1,-1,0,-3,9
1,-1,0,-3,21
1,-1,0,0,-150
1,-1,0,0,-39
1,-1,0,0,-16
1,-1,0,0,-14
1,-1,0,0,-9
1,-1,0,0,-8
1,-1,0,0,-7
1,-1,0,0,-4
1,-1,0,0,-2
1,-1,0,0,3
1,-1,0,0,8
1,-1,0,0,9
1,-1,0,0,11
1,-1,0,0,36
1,-1,0,3,-1675
1,-1,0,3,-87
1,-1,0,3,-27
1,-1,0,3,-19
1,-1,0,3,-11
1,-1,0,3,-7
1,-1,0,3,-5
1,-1,0,3,-4
1,-1,0,3,1
1,-1,0,3,2
1,-1,0,3,3
1,-1,0,3,7
1,-1,0,3,9
1,-1,0,3,52
1,-1,0,3,69
1,-1,0,6,-4792
1,-1,0,6,-76
1,-1,0,6,-12
1,-1,0,6,-8
1,-1,0,6,-4
1,-1,0,6,1
1,-1,0,6,4
1,-1,0,6,8
1,-1,0,6,20
1,-1,0,6,52
1,-1,0,6,180
1,-1,0,6,464
1,-1,0,9,-133
1,-1,0,9,-47
1,-1,0,9,-35
1,-1,0,9,-9
1,-1,0,9,-7
1,-1,0,9,-5
1,-1,0,9,-3
1,-1,0,9,3
1,-1,0,9,9
1,-1,0,9,13
1,-1,0,9,29
1,-1,0,9,210
1,-1,0,9,221
1,-1,0,12,-4690
1,-1,0,12,-316
1,-1,0,12,-127
1,-1,0,12,-118
1,-1,0,12,-48
1,-1,0,12,-46
1,-1,0,12,0
1,-1,0,12,16
1,-1,0,12,44
1,-1,0,12,62
1,-1,0,12,80
1,-1,0,12,89
1,-1,0,12,116
1,-1,0,12,143
1,-1,0,12,170
1,-1,0,12,224
1,-1,0,12,656
1,-1,0,15,-227
1,-1,0,15,-35
1,-1,0,15,15
1,-1,0,15,29
1,-1,0,18,-1818
1,-1,0,18,-124
1,-1,0,18,-44
1,-1,0,18,4
1,-1,0,18,20
1,-1,0,18,24
1,-1,0,21,-147
1,-1,0,21,5
1,-1,0,21,21
1,-1,0,21,35
1,-1,0,24,-4288
1,-1,0,24,-192
1,-1,0,24,-18
1,-1,0,24,0
1,-1,0,24,64
1,-1,0,27,-99
1,-1,0,27,63
1,-1,0,30,-174
1,-1,0,30,0
1,-1,0,30,80
1,-1,0,33,-247
1,-1,0,33,99
1,-1,0,36,-464
1,-1,0,36,80
1,-1,0,39,-883
1,-1,0,39,-451
1,-1,0,39,-343
1,-1,0,39,-235
1,-1,0,39,-199
1,-1,0,39,-127
1,-1,0,39,-73
1,-1,0,39,-46
1,-1,0,39,8
1,-1,0,39,89
1,-1,0,39,169
1,-1,0,39,197
1,-1,0,39,251
1,-1,0,39,278
1,-1,0,39,629
1,-1,0,39,845
1,-1,0,39,1709
1,-1,0,48,-36
1,-1,0,48,224
1,-1,0,51,-155
1,-1,0,51,5
1,-1,0,51,101
1,-1,0,54,288
1,-1,0,57,-67
1,-1,0,60,360
1,-1,0,63,-59
1,-1,0,63,1421
1,-1,0,66,-748
1,-1,0,66,-316
1,-1,0,66,-262
1,-1,0,66,-73
1,-1,0,66,440
1,-1,0,66,899
1,-1,0,66,5732
1,-1,0,72,528
1,-1,0,75,-279
1,-1,0,78,-44
1,-1,0,81,173
1,-1,0,81,433
1,-1,0,84,-294
1,-1,0,90,-332
1,-1,0,93,-2503
1,-1,0,93,-1963
1,-1,0,93,-1099
1,-1,0,93,-424
1,-1,0,93,-307
1,-1,0,93,197
1,-1,0,93,791
1,-1,0,93,20501
1,-1,0,96,-3072
1,-1,0,96,-72
1,-1,0,96,960
1,-1,0,105,1053
1,-1,0,108,1224
1,-1,0,120,-5824
1,-1,0,120,-2368
1,-1,0,120,-1504
1,-1,0,120,440
1,-1,0,120,1088
1,-1,0,123,-2763
1,-1,0,123,213
1,-1,0,126,-41708
1,-1,0,129,-339
1,-1,0,147,-2395
1,-1,0,147,-667
1,-1,0,147,-343
1,-1,0,147,1061
1,-1,0,147,2006
1,-1,0,147,2303
1,-1,0,147,3437
1,-1,0,153,-3015
1,-1,0,156,-604
1,-1,0,156,-144
1,-1,0,171,117
1,-1,0,174,-964
1,-1,0,174,-748
1,-1,0,174,116
1,-1,0,174,980
1,-1,0,174,1682
1,-1,0,180,3480
1,-1,0,186,3720
1,-1,0,189,-988
1,-1,0,192,3968
1,-1,0,201,-1045
1,-1,0,201,-613
1,-1,0,201,-307
1,-1,0,201,413
1,-1,0,201,818
1,-1,0,201,2141
1,-1,0,213,-3495
1,-1,0,216,5040
1,-1,0,222,404
1,-1,0,228,-505
1,-1,0,255,-2179
1,-1,0,255,-451
1,-1,0,273,-147
1,-1,0,276,24272
1,-1,0,282,-56908
1,-1,0,282,-5068
1,-1,0,282,-1612
1,-1,0,282,1844
1,-1,0,282,2708
1,-1,0,309,-17083
1,-1,0,309,-3259
1,-1,0,309,-19
1,-1,0,309,4733
1,-1,0,336,-3880
1,-1,0,336,6272
1,-1,0,336,12320
1,-1,0,336,44288
1,-1,0,363,7541
1,-1,0,363,15371
1,-1,0,363,73205
1,-1,0,366,-15020
1,-1,0,369,8941
1,-1,0,384,16128
1,-1,0,390,3248
1,-1,0,390,5300
1,-1,0,417,-2071
1,-1,0,426,618
1,-1,0,471,-6067
1,-1,0,498,-86716
1,-1,0,513,28899
1,-1,0,522,22644
1,-1,0,525,-1666
1,-1,0,525,4085
1,-1,0,540,32040
1,-1,0,561,-11155
1,-1,0,561,1773
1,-1,0,606,-13060
1,-1,0,606,-4204
1,-1,0,633,-14275
1,-1,0,633,2573
1,-1,0,660,-21808
1,-1,0,660,1331
1,-1,0,714,7028
1,-1,0,735,4189
1,-1,0,741,21797
1,-1,0,765,341
1,-1,0,768,-4096
1,-1,0,795,-24427
1,-1,0,795,7325
1,-1,0,849,-4123
1,-1,0,861,-1259
1,-1,0,876,7568
1,-1,0,930,-16300
1,-1,0,930,-4204
1,-1,0,1038,7892
1,-1,0,1065,-19486
1,-1,0,1092,2384
1,-1,0,1119,-55315
1,-1,0,1308,78416
1,-1,0,1311,21245
1,-1,0,1335,-64819
1,-1,0,1362,7892
1,-1,0,1479,-252307
1,-1,0,1575,-1875
1,-1,0,1713,-107155
1,-1,0,1740,-194608
1,-1,0,1740,-1072
1,-1,0,1848,6272
1,-1,0,2226,-157132
1,-1,0,2289,56301
1,-1,0,2334,299897
1,-1,0,2355,-171675
1,-1,0,2361,-204355
1,-1,0,2415,29789
1,-1,0,2550,-37900
1,-1,0,2550,210392
1,-1,0,3036,9296
1,-1,0,3441,-16435
1,-1,0,3591,-338835
1,-1,0,3600,1437600
1,-1,0,3723,24117
1,-1,0,3954,-23212
1,-1,0,4041,-19285
1,-1,0,4116,119888
1,-1,0,4170,98676
1,-1,0,4851,-236795
1,-1,0,4926,-49132
1,-1,0,5007,-99811
1,-1,0,5628,154448
1,-1,0,6174,-377708
1,-1,0,6600,49472
1,-1,0,6708,-116848
1,-1,0,6843,165869
1,-1,0,7383,698957
1,-1,0,7410,-207660
1,-1,0,7788,171728
1,-1,0,8430,-157329
1,-1,0,8571,-46891
1,-1,0,12540,-439984
1,-1,0,12567,7918029
1,-1,0,12741,-1212987
1,-1,0,15510,16637300
1,-1,0,16107,1500433
1,-1,0,16563,-2164123
1,-1,0,16806,493108
1,-1,0,18642,408788
1,-1,0,24771,3483845
1,-1,0,25068,-187696
1,-1,0,38325,-3742651
1,-1,0,40701,-3188395
1,-1,0,42915,-965134
1,-1,0,52986,3098420
1,-1,0,105366,31318388
1,-1,0,105663,-17536195
1,-1,0,121485,-16895755
1,-1,0,141546,-4655116
1,-1,0,187224,-36205760
1,-1,0,228675,-30626875
1,-1,0,372921,-65890115
1,-1,0,400773,107342693
1,-1,0,439383,221129549
1,-1,0,546795,79045749
1,-1,0,567525,211833125
1,-1,0,615936,-69345280
1,-1,0,868872,-245381824
1,-1,0,2086842,3475956788
1,-1,0,2110251,9008303093
1,-1,0,9005511,14046597485
1,-1,0,13662741,121858987013
1,-1,1,-12027773,16058584234
1,-1,1,-2679428,-1687480694
1,-1,1,-1250003,-537603588
1,-1,1,-752438,250564564
1,-1,1,-371738,-87144524
1,-1,1,-321683,70287356
1,-1,1,-131513,-18226094
1,-1,1,-131318,-18283268
1,-1,1,-78128,-8384838
1,-1,1,-72443,-7487018
1,-1,1,-53378,-4672838
1,-1,1,-49898,-4277636
1,-1,1,-47084,-3920830
1,-1,1,-44951,-3753176
1,-1,1,-42770,-3355154
1,-1,1,-42635,-3377726
1,-1,1,-37343,2716606
1,-1,1,-27785,1772902
1,-1,1,-18974,-969804
1,-1,1,-18809,-988152
1,-1,1,-17822,-912032
1,-1,1,-15284,-445800
1,-1,1,-14393,-661418
1,-1,1,-13718,683182
1,-1,1,-11882,-495530
1,-1,1,-9965,385220
1,-1,1,-9902,-376640
1,-1,1,-8615,-288332
1,-1,1,-8480,-298430
1,-1,1,-8450,505208
1,-1,1,-6833,219106
1,-1,1,-6698,212572
1,-1,1,-6503,89662
1,-1,1,-4808,-127106
1,-1,1,-4160,104302
1,-1,1,-3647,85672
1,-1,1,-1988,-33608
1,-1,1,-1973,-23678
1,-1,1,-1940,-32396
1,-1,1,-1880,-35152
1,-1,1,-1799,-28284
1,-1,1,-1613,23906
1,-1,1,-1568,23356
1,-1,1,-1568,24274
1,-1,1,-1412,-112102
1,-1,1,-1406,20224
1,-1,1,-1133,-12548
1,-1,1,-758,4996
1,-1,1,-743,6826
1,-1,1,-641,-6082
1,-1,1,-623,5536
1,-1,1,-596,1540
1,-1,1,-488,-4022
1,-1,1,-488,-3536
1,-1,1,-488,-296
1,-1,1,-482,4214
1,-1,1,-461,3916
1,-1,1,-455,-27728
1,-1,1,-413,3330
1,-1,1,-353,-2456
1,-1,1,-353,-2294
1,-1,1,-353,4456
1,-1,1,-272,-1754
1,-1,1,-257,1730
1,-1,1,-218,-1214
1,-1,1,-218,13366
1,-1,1,-191,1054
1,-1,1,-188,992
1,-1,1,-185,1012
1,-1,1,-158,-734
1,-1,1,-137,622
1,-1,1,-125,-452
1,-1,1,-113,-608
1,-1,1,-110,-458
1,-1,1,-83,-404
1,-1,1,-83,-296
1,-1,1,-83,-268
1,-1,1,-83,-26
1,-1,1,-83,406
1,-1,1,-83,514
1,-1,1,-77,278
1,-1,1,-56,-80
1,-1,1,-56,136
1,-1,1,-53,160
1,-1,1,-44,20
1,-1,1,-41,110
1,-1,1,-29,-80
1,-1,1,-29,-52
1,-1,1,-29,-26
1,-1,1,-29,66
1,-1,1,-23,22
1,-1,1,-23,56
1,-1,1,-20,-26
1,-1,1,-8,2
1,-1,1,-8,12
1,-1,1,-5,-4
1,-1,1,-5,14
1,-1,1,-2,-350
1,-1,1,1,2
1,-1,1,4,-4
1,-1,1,4,2
1,-1,1,4,4
1,-1,1,7,-18
1,-1,1,7,56
1,-1,1,16,-1422
1,-1,1,25,-242
1,-1,1,31,12
1,-1,1,52,-44
1,-1,1,52,406
1,-1,1,79,-458
1,-1,1,82,106
1,-1,1,82,556
1,-1,1,82,1532
1,-1,1,112,-1094
1,-1,1,187,13042
1,-1,1,322,-2564
1,-1,1,436,9074
1,-1,1,457,-3644
1,-1,1,808,6616
1,-1,1,2347,33562
1,-1,1,8962,8977042
1,-1,1,36853,4841128
"""
