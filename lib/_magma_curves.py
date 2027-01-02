"""Magma mode's elliptic curves over finite and quadratic fields and their points, loaded at the first use of one.

The curve is y^2 + a1 xy + a3 y = x^3 + a2 x^2 + a4 x + a6.  From Silverman's The Arithmetic of Elliptic Curves (III.1 to
III.3, V.1, appendix A) and Hasse's bound; the values, orders and errors were compared with Magma 2.18-5's.  Points are
listed as Magma lists them: the point at infinity, then by x in the order of the field (0, 1, ... of a prime field; the
powers of the generator, then 0, of another), the two with one x by y (0 first, then by the exponent of the generator, or
in a large field by its coefficients); in words over a field given by another polynomial than GF(q)'s (_ordered)."""

import math as _math
from itertools import chain as _chain

import _magma as _m
from _magma import MRange, MSeq, MSet, MagmaError, _arg_error, _bad_types, _gf_name, _int, _is_ff


# Rational curves share the model and local data used in Sage mode.
def _require_rational(E, name):
    if not isinstance(E, _m._ECurveQ):
        raise _m._Refusal("%s of this is not supported yet: it takes an elliptic curve over the rationals, "
                          "from EllipticCurve with integer coefficients" % name, "'%s'" % name)


def minimal_model(E):
    _require_rational(E, "MinimalModel")
    # Preserve the return slots so that explicitly discarded maps work.
    missing = _m._ValueNotModelled("MinimalModel maps are unavailable. Use M := MinimalModel(E) "
                                   "for the curve alone.", "'MinimalModel'")
    missing.at_assign = True
    return _m._multi([E.minimal_model(), missing, missing], show=1)


def bad_primes(E):
    _require_rational(E, "BadPrimes")
    return MSeq([int(p) for p in E.bad_primes()], _m._ZZ)


def _term(c, mono):
    """c*mono as Magma prints a term: mono alone for c = 1, c alone for a constant."""
    t = _m._str(c)
    if not mono:
        return t
    return mono if t == "1" else "%s*%s" % ("(%s)" % t if " " in t else t, mono)


def _prime_law(a, p):
    import _sage_ec_ff
    return _sage_ec_ff._Curve(a, p)


class _Law:
    """The group law with the coordinates in a field given by its elements' operators; None is the point at infinity
    (Silverman III.2.3).  _sage_ec_ff's _Curve is the same on the integers modulo p."""

    def __init__(self, a):
        self.a = tuple(a)

    def on_curve(self, x, y):
        a1, a2, a3, a4, a6 = self.a
        return y * y + a1 * x * y + a3 * y == ((x + a2) * x + a4) * x + a6

    def neg(self, P):
        if P is None:
            return None
        a1, _, a3, _, _ = self.a
        return (P[0], -P[1] - a1 * P[0] - a3)

    def add(self, P, Q):
        if P is None:
            return Q
        if Q is None:
            return P
        a1, a2, a3, a4, a6 = self.a
        (x1, y1), (x2, y2) = P, Q
        if x1 == x2:
            d = y1 + y2 + a1 * x2 + a3
            if not d:
                return None
            m = (3 * x1 * x1 + 2 * a2 * x1 + a4 - a1 * y1) / d
        else:
            m = (y2 - y1) / (x2 - x1)
        x3 = m * m + a1 * m - a2 - x1 - x2
        return (x3, m * (x1 - x3) - y1 - a1 * x3 - a3)

    def mul(self, n, P):
        if n < 0:
            n, P = -n, self.neg(P)
        R = None
        while n:
            if n & 1:
                R = self.add(R, P)
            n >>= 1
            if n:
                P = self.add(P, P)
        return R


class MCurveFF:
    """An elliptic curve over GF(q) (CrvEll[FldFin])."""

    _lazy_magma_type = "CrvEll"
    _applies = _collects = True
    _own_intrinsics = {}

    def __init__(self, F, a):
        self.F, self.a = F, tuple(F._magma_coerce(c) for c in a)
        self._n = self._law = self._gens = None

    def __repr__(self):
        a1, a2, a3, a4, a6 = self.a
        lhs = "y^2" + "".join(" + " + _term(c, m) for c, m in ((a1, "x*y"), (a3, "y")) if c)
        rhs = "x^3" + "".join(" + " + _term(c, m) for c, m in ((a2, "x^2"), (a4, "x"), (a6, "")) if c)
        # (wrapped at 80 columns where it is printed, as any value)
        return "Elliptic Curve defined by %s = %s over %s" % (lhs, rhs, _gf_name(self.F))

    def __eq__(self, other):
        return isinstance(other, MCurveFF) and other.F is self.F and other.a == self.a

    def __hash__(self):
        return hash(("CrvEll", self.F.q, self.a))

    def b(self):
        a1, a2, a3, a4, a6 = self.a
        return (a1 * a1 + 4 * a2, 2 * a4 + a1 * a3, a3 * a3 + 4 * a6,
                a1 * a1 * a6 + 4 * a2 * a6 - a1 * a3 * a4 + a2 * a3 * a3 - a4 * a4)

    def c(self):
        b2, b4, b6, _ = self.b()
        return b2 * b2 - 24 * b4, -b2 * b2 * b2 + 36 * b2 * b4 - 216 * b6

    def discriminant(self):
        b2, b4, b6, b8 = self.b()
        return -b2 * b2 * b8 - 8 * b4 * b4 * b4 - 27 * b6 * b6 + 9 * b2 * b4 * b6

    # ---- points; within a law the coordinates are integers over a prime field, else the field's elements

    def law(self):
        if self._law is None:
            self._law = _prime_law([int(c) for c in self.a], self.F.p) if self.F.n == 1 else _Law(self.a)
        return self._law

    def raw(self, c):
        return int(c) if self.F.n == 1 else c

    def ys(self, x, ordered=True):
        """The y with (x, y) on the curve, in Magma's order (or, not ordered, in any where that one isn't known); x and y
        elements of the field."""
        a1, a2, a3, a4, a6 = self.a
        h, f = a1 * x + a3, ((x + a2) * x + a4) * x + a6
        if self.F.p != 2:
            d = h * h + 4 * f
            r = _root(d)
            out = [] if r is None else [-h / 2] if not d else [(r - h) / 2, (-r - h) / 2]
        elif not h:
            out = [f ** (self.F.q // 2)]
        else:
            z = _artin_schreier(self.F, f / (h * h))
            out = [] if z is None else [z * h, z * h + h]
        if len(out) < 2 or not (ordered or _ordered(self.F)):
            return out
        return sorted(out, key=_place(self.F))

    def all_points(self):
        """Every point, in Magma's order."""
        F = self.F
        _room("Points", max(F.q - 2 * _math.isqrt(F.q), 0))
        out, place = [MPointFF(self, None)], _place(F)
        a1, a2, a3, a4, a6 = self.a
        _need_order(F)
        field = list(F)
        table = _roots(F, field)
        for x in field:
            h, f = a1 * x + a3, ((x + a2) * x + a4) * x + a6
            if F.p != 2:
                d = h * h + 4 * f
                r = table.get(d)
                ys = () if r is None else (-h / 2,) if not d else ((r - h) / 2, (-r - h) / 2)
            elif not h:
                ys = (f ** (F.q // 2),)
            else:
                z = table.get(f / (h * h))
                ys = () if z is None else (z * h, z * h + h)
            out.extend(MPointFF(self, (self.raw(x), self.raw(y))) for y in (sorted(ys, key=place) if len(ys) > 1 else ys))
        return out

    def __iter__(self):
        return iter(self.all_points())

    def random(self, random):
        """A point, each as likely as another: an x of the field or infinity, then one of two places for y."""
        F = self.F
        while True:
            k = random.randrange(F.q + 1)
            if k == F.q:
                ys = [None]
            else:
                x = _m._random_elt(F, random)
                ys = self.ys(x, False)
            i = random.randrange(2)
            if i < len(ys):
                return MPointFF(self, None if ys[i] is None else (self.raw(x), self.raw(ys[i])))

    def _magma_card(self):
        if self._n is None:
            self._n = _count(self)
        return self._n

    def trace(self, k=1):
        """q^k + 1 - #E(GF(q^k)), from the one over GF(q) (Silverman V.2.3.1)."""
        t = self.F.q + 1 - self._magma_card()
        s0, s1 = 2, t
        for _ in range(k - 1):
            s0, s1 = s1, t * s1 - self.F.q * s0
        return s1

    def _magma_coerce(self, x):
        return MPointSet(self, self.F)._magma_coerce(x)

    def _magma_contains(self, x):
        if isinstance(x, MPointFF):
            # (a point of the same equation over a smaller or larger field: if its coordinates lie in this one's; of
            # another curve over this field: if they are a point of this one)
            G = x.E.F
            if G is self.F:
                return x.E == self or x.xy is None or self.law().on_curve(*x.xy)
            if G.p != self.F.p:
                return False
            low, high = (self, x.E) if G.n % self.F.n == 0 else (x.E, self)
            if high.F.n % low.F.n or MCurveFF(high.F, low.a) != high:
                return False
            x = [x[i] for i in range(3)]
            x = MSeq(x)
        if isinstance(x, (MSeq, MRange)):
            try:
                self._magma_coerce(x)
            except MagmaError:
                return False
            return True
        raise MagmaError("Bad argument types", "'in'")

    def _map_element(self, x):
        """x, given to a map with this domain or returned by one with this codomain, as a point; None for no point."""
        return MPointSet(self, self.F)._map_element(x)

    def __call__(self, F):
        if not isinstance(F, _m._MFinField):
            raise _bad_types("@", (F, self))
        if F is not self.F and (F.p != self.F.p or F.n % self.F.n):
            raise MagmaError("Argument 1 is not in the domain of the curve", "'@'")
        return MPointSet(self, F)

    def _point_set(self):
        return MPointSet(self, self.F)


class MPointSet:
    """E(F): the points of E with coordinates in F, its field or a larger one (SetPtEll)."""

    _lazy_magma_type = "SetPtEll"
    _collects = _points = True
    _own_intrinsics = {}

    def __init__(self, E, F):
        self.E, self.F = E, F

    def __repr__(self):
        return "Set of points of %s with coordinates in %s" % (_m._global_name(self.E) or "$", _gf_name(self.F))

    def __eq__(self, other):
        return isinstance(other, MPointSet) and other.E == self.E and other.F is self.F

    def __hash__(self):
        return hash((self.E, self.F.q))

    def _over(self, what):
        if self.F is not self.E.F:
            raise MagmaError("%s of a curve with coordinates in a larger field than the curve's are not supported yet: "
                             "use ChangeRing(E, F)" % what, "'!'")
        return self.E

    def _magma_card(self):
        return self.E._magma_card() if self.F is self.E.F else self.F.q + 1 - self.E.trace(self.F.n // self.E.F.n)

    def __iter__(self):
        return iter(self._over("points").all_points())

    def _magma_contains(self, x):
        return self._over("points")._magma_contains(x)

    def _map_element(self, x):
        self._over("points")
        try:
            return self._magma_coerce(x)
        except MagmaError as e:
            if getattr(e, "_memory_refusal", False) or "supported" in str(e):
                raise
            return None

    def _magma_coerce(self, x):
        E = self._over("points")
        bad = lambda: MagmaError("Illegal coercion", "'!'", False)
        if (type(x) is int or isinstance(x, _m._Fraction)) and x == 0 or _m._is_ff(x) and x.parent() is E.F.K and not x:
            return MPointFF(E, None)
        if isinstance(x, MPointFF):
            if x.E == E:
                return x if x.E is E else MPointFF(E, x.xy)
            v = [x[i] for i in range(3)]
        elif isinstance(x, _m._ECPointQ):
            # (a rational point, reduced modulo p: its coordinates as integers without a common divisor)
            v = [_m._Fraction(c) for c in x]
            d = _math.lcm(*(c.denominator for c in v))
            v = [int(c * d) for c in v]
            g = _math.gcd(*v)
            v = [c // g for c in v]
        elif isinstance(x, (MSeq, MRange)):
            v = _coordinates(x)
        else:
            raise bad()
        if any(isinstance(c, (MSeq, MRange)) and len(c) > E.F.n for c in v):
            raise bad()  # (a coordinate given by more coefficients than an element of the field has)
        # (fewer coefficients: the others are 0)
        v = [_m._seq(list(c) + [0] * (E.F.n - len(c))) if isinstance(c, (MSeq, MRange)) and 1 < len(c) else c for c in v]
        try:
            v = [E.F._magma_coerce(c) for c in v]
        except MagmaError as e:
            if getattr(e, "_memory_refusal", False) or "supported" in str(e):
                raise
            raise bad()
        if len(v) == 3:
            X, Y, Z = v
            if not Z:
                if X or not Y:
                    raise bad()
                return MPointFF(E, None)
            v = [X / Z, Y / Z]
        xy = tuple(E.raw(c) for c in v)
        if not E.law().on_curve(*xy):
            raise bad()
        return MPointFF(E, xy)


class _Point:
    """A point over a finite or quadratic field (PtEll): xy its affine coordinates, None for the point at infinity."""

    _lazy_magma_type = "PtEll"
    __slots__ = ("E", "xy")

    def __init__(self, E, xy):
        self.E, self.xy = E, xy

    def _magma_index(self, i):
        if not _m._int_index(i):
            raise MagmaError("Bad argument types", "'[]'", True)
        if not 1 <= i <= 3:
            raise MagmaError("Index 1 (%d) should be in the range [1 .. 3]" % i, "'[]'", True)
        return self[i - 1]

    def __repr__(self):
        return "(%s : %s : %s)" % tuple(_m._str(self[i]) for i in range(3))

    def __eq__(self, other):
        # (by the coordinates, also of points of two curves over one field, as Magma's)
        return type(other) is type(self) and self.E.F is other.E.F and self.xy == other.xy

    def __hash__(self):
        return hash(("PtEll", self.xy))

    def __bool__(self):
        return self.xy is not None

    def __add__(self, other):
        if type(other) is not type(self):
            return NotImplemented
        if other.E is not self.E and other.E != self.E:
            # (P + Q is refused before this: only the sum of a sequence gets here)
            raise MagmaError("Operation not defined on elements of type Pt", "'&+'", True)
        return type(self)(self.E, self.E.law().add(self.xy, other.xy))

    def __neg__(self):
        return type(self)(self.E, self.E.law().neg(self.xy))

    def __sub__(self, other):
        if type(other) is not type(self):
            return NotImplemented
        return self + -other

    def __mul__(self, n):
        if type(n) is not int:
            return NotImplemented
        return type(self)(self.E, self.E.law().mul(n, self.xy))

    __rmul__ = __mul__

    def _magma_parent(self):
        return self.E._point_set()


class MPointFF(_Point):
    __slots__ = ()
    _own_intrinsics = {}

    def __getitem__(self, i):
        K = self.E.F.K
        if not 0 <= i <= 2:
            raise IndexError(i)
        return (K(0), K(1), K(0))[i] if self.xy is None else K(1) if i == 2 else K(self.xy[i])

    def order(self):
        return _order_from(self.E.law(), self.xy, self.E._magma_card())


class MCurveQuad:
    """A quadratic-field equation with Sagebrush's existing number-field group law."""

    _lazy_magma_type = "CrvEll"
    _lazy_ext_type = "CrvEll[FldQuad]"
    _applies = _collects = True
    _own_intrinsics = {}

    def __init__(self, F, coefficients):
        from _sage_ec_nf import EllipticCurve_number_field
        if len(coefficients) not in (2, 5):
            raise _m._Refusal("EllipticCurve over a quadratic field is not supported yet for %d coefficients: give 2 or 5" % len(coefficients), "'EllipticCurve'")
        self.F = F
        a = list(coefficients)
        if len(a) == 2:
            a = [0, 0, 0] + a
        try:
            self.model = EllipticCurve_number_field(F, a)
        except ArithmeticError as e:
            raise _m._Refusal("EllipticCurve of these coefficients is not supported yet: %s" % e, "'EllipticCurve'") from None

    def __repr__(self):
        return repr(self.model)

    def __eq__(self, other):
        return isinstance(other, MCurveQuad) and self.F is other.F and self.model == other.model

    def __hash__(self):
        return hash(self.model)

    def law(self):
        return self.model._law

    def _point_set(self):
        return MPointSetQuad(self)

    def __call__(self, F):
        if F is not self.F:
            raise _m._Refusal("the points over another field than the quadratic field of the curve are not supported yet", "'@'")
        return self._point_set()

    def _magma_card(self):
        raise _m._Refusal("counting all points over a quadratic field is not supported yet. Use point arithmetic instead.")

    def _magma_coerce(self, x):
        if isinstance(x, MPointQuad) and x.E == self:
            return x
        if _int(x) and not x:
            return MPointQuad(self, None)
        if isinstance(x, (MSeq, MRange)):
            v = _coordinates(x)
            if all(_m._num(c) or isinstance(c, _m._MNFElt) and c.parent() is self.F for c in v):
                try:
                    return MPointQuad(self, self.model(v)._P)
                except (TypeError, ValueError, ZeroDivisionError):
                    pass
        raise _m._Refusal("making a point of this is not supported yet: give coordinates on this curve over its quadratic field, or 0 for the identity", "'!'")

    def _map_element(self, x):
        try:
            return self._magma_coerce(x)
        except MagmaError as e:
            if getattr(e, "_memory_refusal", False):
                raise
            return None

    def _magma_contains(self, x):
        return self._map_element(x) is not None


class MPointSetQuad:
    _lazy_magma_type = "SetPtEll"
    _lazy_ext_type = "SetPtEll[FldQuad]"
    _points = _collects = True
    _own_intrinsics = {}

    def __init__(self, E):
        self.E, self.F = E, E.F

    def __repr__(self):
        return "Set of points of %s over %s" % (_m._global_name(self.E) or repr(self.E), _m._global_name(self.F) or repr(self.F))

    def __eq__(self, other):
        return isinstance(other, MPointSetQuad) and self.E == other.E

    def __hash__(self):
        return hash(self.E)

    def _magma_card(self):
        return self.E._magma_card()

    def _magma_coerce(self, x):
        return self.E._magma_coerce(x)

    def _map_element(self, x):
        return self.E._map_element(x)

    def _magma_contains(self, x):
        return self.E._magma_contains(x)


class MPointQuad(_Point):
    _lazy_ext_type = "PtEll[FldQuad]"
    __slots__ = ()
    _own_intrinsics = {}

    def __getitem__(self, i):
        if not 0 <= i <= 2:
            raise IndexError(i)
        if self.xy is None:
            return self.E.F(1 if i == 1 else 0)
        return self.E.F(1) if i == 2 else self.xy[i]


_m._POINTS = (MPointFF, MPointQuad)


# ---- the field

def member(x, s, P, op, pos):
    """x in s, a sequence or set of points in the set of points P: x is made a point of the curve first (0, and coordinates
    that are on it), and what doesn't go in is Magma's error.  A point of another curve over the same field is compared by
    its coordinates, unless the universe is the curve itself, {E | R}."""
    E = x.E if isinstance(x, _Point) else x.curve() if isinstance(x, _m._ECPointQ) else None
    F = E and (E.F if isinstance(x, _Point) else _m._QQ)
    if E is None or F is not P.F or E != P.E and isinstance(s.universe, (MCurveFF, MCurveQuad, _m._ECurveQ)):
        # (the point at infinity of any curve is E's; so is a zero of the field, or a rational one)
        zero = not x[2] if E is not None else isinstance(x, _m._Fraction) and not x or _m._is_ff(x) and isinstance(P.F, _m._MFinField) and x.parent() is P.F.K and not x
        try:
            x = P._magma_coerce(0 if zero else x)
        except MagmaError as e:
            if getattr(e, "_memory_refusal", False) or "supported" in str(e):
                raise
            raise MagmaError("No valid universe containing all elements", "'%s'" % op, True, pos)
    return x in s if isinstance(s, MSet) else any(_m._cmpeq(x, y) for y in s if y is not _m._UNDEF)


def together(a, b, op, pos):
    """The universe of a and b, two sequences or sets with points among them, for the operation op.  Of points of one curve
    E, it is E when both have E itself for their universe, {E | P}, or one of them is a {} without a universe; else E's set of
    points.  Points of two curves over the rationals are the plane's by now (_m._in_plane), or are compared by their
    coordinates; those of two curves over one finite field are compared so too, diff and meet give those of a, and other
    operations are refused; but points in {E | P} don't meet those of {R}, as Magma."""
    multi = [isinstance(s, MSet) and s.kind == "multi" for s in (a, b)]
    if not isinstance(a, (MSet, MSeq, MRange)) or not isinstance(b, MSet if isinstance(a, MSet) else (MSeq, MRange)) or multi[0] != multi[1] and op not in ("subset", "notsubset"):
        return None  # (refused by the operation)
    where, compares = "'%s'" % op, op in ("eq", "ne", "subset", "notsubset")
    if isinstance(a, (MSeq, MRange)):
        text = "Incompatible sequences"
    elif multi[0] and multi[1] or a.kind == b.kind == "indexed" and (compares or op == "join"):
        text = "Arguments 1 and 2 have incompatible universes"
    else:
        text = "Arguments 1 and 2 have incompatible universal sets" if compares else "No valid universe containing all elements"
    P, Q = _m._points_space(a), _m._points_space(b)
    whole = [getattr(s, "universe", None) for s in (a, b)]  # (E itself, or None)
    whole = [u if isinstance(u, (MCurveFF, MCurveQuad, _m._ECurveQ)) else None for u in whole]
    fields = [p and (p.E.F if isinstance(p, MPointSet) else p.F) for p in (P, Q)]
    if P is None or Q is None:
        s, u = (b, whole[0] or P) if Q is None else (a, whole[1] or Q)
        if not isinstance(s, MRange) and not len(s) and _m._fixed_universe(s) is None and getattr(s, "_wit", None) is None:
            return u
        raise MagmaError(text, where, True, pos)
    if P.E == Q.E and P.F is Q.F:
        if None in whole and isinstance(a.universe, MSet) and isinstance(b.universe, MSet) and _m._cmpeq(a.universe, b.universe):
            return a.universe
        return whole[0] if None not in whole else P if whole[0] is None else Q
    if fields[0] is not fields[1] or (whole[0] is None) != (whole[1] is None):
        raise MagmaError(text, where, True, pos)
    if compares:
        return None
    if op in ("diff", "meet"):
        return P  # (some of a's own points, on a's curve; Magma's are points of the plane)
    raise MagmaError("points of different curves in one sequence or set are not supported yet", where, True, pos)


class MPointSetQ:
    """E(Q): the points of a curve over the rationals (SetPtEll), whose points are Sage mode's."""

    _lazy_magma_type = "SetPtEll"
    _lazy_ext_type = "SetPtEll[FldRat]"
    _collects = _points = True

    def __init__(self, E):
        self.E, self.F = E, _m._QQ

    def __repr__(self):
        return "Set of points of %s with coordinates in Rational Field" % (_m._global_name(self.E) or "$")

    def __eq__(self, other):
        return isinstance(other, MPointSetQ) and other.E == self.E

    def __hash__(self):
        return hash(tuple(self.E.a_invariants()))

    def _magma_card(self):
        raise MagmaError("the number of points of a curve over the rationals is not supported yet", "'#'")

    def __iter__(self):
        raise MagmaError("listing the points of a curve over the rationals is not supported yet", "for")

    def _magma_coerce(self, x):
        """The point with the coordinates x, or 0; Magma's error where that is no point of the curve."""
        E, bad = self.E, MagmaError("Illegal coercion", "'!'", False)
        if (type(x) is int or isinstance(x, _m._Fraction)) and x == 0:
            return E(0)
        if _m._is_rational_point(x):
            if isinstance(x, _m._ECPointQ) and x.curve() == E:
                return x
            v = [x[i] for i in range(3)]
        elif isinstance(x, (MSeq, MRange)):
            v = _coordinates(x)
        else:
            raise bad
        if not all(_int(c) or isinstance(c, _m._Fraction) for c in v):
            raise bad
        x, y, z = [_m._Fraction(c) for c in v + [1] * (3 - len(v))]
        if not z:
            if x or not y:
                raise bad
            return E(0)
        x, y = x / z, y / z
        a1, a2, a3, a4, a6 = [_m._Fraction(c) for c in E.a_invariants()]
        if y * (y + a1 * x + a3) != ((x + a2) * x + a4) * x + a6:
            raise bad
        return E([x, y])

    def _map_element(self, x):
        try:
            return self._magma_coerce(x)
        except MagmaError as e:
            if "supported" in str(e):
                raise
            return None

    def _magma_contains(self, x):
        if not isinstance(x, (_m._ECPointQ, MPlanePoint, MSeq, MRange)):
            raise MagmaError("Bad argument types", "'in'")
        return self._map_element(x) is not None


class MPlanePoint:
    """A point (x : y : z) of the projective plane over the rationals (Pt), which a point of a curve becomes beside those of
    other curves: Magma's knows no curve, so that it isn't added or multiplied."""

    _lazy_magma_type = "Pt"
    _lazy_ext_type = "Pt[FldRat]"
    _plane = True
    _own_intrinsics = {}
    __slots__ = ("v",)

    def __init__(self, v):
        self.v = tuple(v)

    def __getitem__(self, i):
        return self.v[i]

    def _magma_index(self, i):
        if not _m._int_index(i):
            raise MagmaError("Bad argument types", "'[]'", True)
        if not 1 <= i <= 3:
            raise MagmaError("Index 1 (%d) should be in the range [1 .. 3]" % i, "'[]'", True)
        return _m._qelt(self.v[i - 1])

    def __repr__(self):
        return "(%s : %s : %s)" % tuple(map(_m._str, self.v))

    def __eq__(self, other):
        return _m._is_rational_point(other) and _m._key(self) == _m._key(other)

    def __hash__(self):
        return hash(_m._key(self))

    def _magma_parent(self):
        return PLANE


class MPlane:
    """The points of the projective plane over the rationals (SetPt): the universe of points of several curves."""

    _lazy_magma_type = "SetPt"
    _lazy_ext_type = "SetPt[FldRat]"
    _collects = _points = True
    E, F = None, _m._QQ

    def __repr__(self):
        return ("Set of points of Projective Space of dimension 2 over Rational Field\n"
                "Variables: $.1, $.2, $.3 with coordinates in Rational Field")

    def _magma_card(self):
        raise MagmaError("the number of points of the plane is not supported yet", "'#'")

    def __iter__(self):
        raise MagmaError("listing the points of the plane is not supported yet", "for")

    def _magma_coerce(self, x):
        if isinstance(x, MPlanePoint):
            return x
        if isinstance(x, _m._ECPointQ):
            return MPlanePoint(x[i] for i in range(3))
        if isinstance(x, (MSeq, MRange)):
            raise MagmaError("a point of the plane from its coordinates is not supported yet", "'!'")
        raise MagmaError("Illegal coercion", "'!'", False)

    def _map_element(self, x):
        return self._magma_coerce(x) if _m._is_rational_point(x) else None

    def _magma_contains(self, x):
        if not _m._is_rational_point(x):
            raise MagmaError("membership of this in the plane is not supported yet", "'in'")
        return True


PLANE = MPlane()


def in_plane(s):
    """The sequence or set s of points, as points of the plane."""
    items = [x if x is _m._UNDEF else PLANE._magma_coerce(x) for x in (s if isinstance(s, MSeq) or s.kind == "multi" else s.items)]
    return MSeq(items, PLANE) if isinstance(s, MSeq) else MSet(items, s.kind, PLANE)


def _ordered(F):
    """Whether Magma's order of F's elements is known: in a field given by another polynomial than GF(q)'s it is by a
    primitive element that depends on the fields of that size the program has made (one order in a program with
    ext< GF(3) | t^2+t+2 > alone, another with GF(9) beside it).  GF(4) has one polynomial, so one order."""
    return F.n == 1 or F.q == 4 or F.q > _m._FF_POWERS_MAX or not F.free and _m._ffsub.conway_ok(F.K)


def _coordinates(x):
    """The two or three coordinates in the sequence x."""
    if not 2 <= (x.size() if isinstance(x, MRange) else len(x)) <= 3:  # (before a long range is written out)
        raise MagmaError("Illegal coercion\nLHS: CrvEll\nRHS: [%s]" % _m._elt_type(x), "'!'", False)
    return list(x)


def _need_order(F):
    if not _ordered(F):
        raise MagmaError("the order of the points over a field given by this polynomial is not supported yet", "'Points'", True)


def _roots(F, field):
    """{z^2: z}, one root of each square, or in characteristic 2 {z^2 + z: z}."""
    if F.p == 2:
        return {z * z + z: z for z in field}
    table = {}
    for z in field:
        table.setdefault(z * z, z)
    return table


def _place(F):
    """The key by which Magma orders the elements of F with one x."""
    if F.n == 1:
        return int
    if F.q <= _m._FF_POWERS_MAX:
        _need_order(F)
        g = F.K.gen()
        return lambda y: int(y.log(g)) if y else -1
    return lambda y: list(reversed(_m._coefficient_list(y, "'Points'")))


def _root(d):
    """A square root of d in its field of odd order, or None."""
    if not d:
        return d
    q = int(d.parent().order())
    if d ** ((q - 1) // 2) != 1:
        return None
    # Tonelli and Shanks: q - 1 = 2^s m, m odd; z of order 2^s; d^m = w is in the group of z
    m, s = q - 1, 0
    while not m & 1:
        m >>= 1
        s += 1
    r = d ** ((m + 1) // 2)
    w = d ** m
    if w == 1:
        return r
    z = _nonsquare(d.parent()) ** m
    while w != 1:
        i, v = 0, w
        while v != 1:
            v = v * v
            i += 1
        t = z
        for _ in range(s - i - 1):
            t = t * t
        r, z, s = r * t, t * t, i
        w = w * z
    return r


def _nonsquare(K):
    q, p = int(K.order()), int(K.characteristic())
    # (every element of GF(p) is a square in a field of even degree: g + c first)
    g = K.gen() if int(K.degree()) > 1 else K(0)
    for z in _chain((g + c for c in range(p)), _elements(K)):
        if z and z ** ((q - 1) // 2) != 1:
            return z


def _elements(K):
    """The elements of K one after another, every one of them, from the small ones of the prime field on."""
    p, n, g = int(K.characteristic()), int(K.degree()), K.gen() if int(K.degree()) > 1 else None
    basis = [K(1)]
    for _ in range(n - 1):
        basis.append(basis[-1] * g)
    for k in range(p ** n):
        z, i = K(0), 0
        while k:
            k, c = divmod(k, p)
            if c:
                z = z + c * basis[i]
            i += 1
        yield z


def _trace2(F, w):
    """The absolute trace of w in F of characteristic 2, 0 or 1."""
    t, u = w, w
    for _ in range(F.n - 1):
        u = u * u
        t = t + u
    return int(t == 1)


def _of_trace_one(F):
    """A power of the generator of absolute trace 1: the trace is linear and not 0, so one of a basis has it."""
    t = getattr(F, "_trace_one", None)
    if t is None:
        t = F.K(1)
        while not _trace2(F, t):
            t = t * F.K.gen()
        F._trace_one = t  # (of this field: two fields of one size may have two generators)
    return t


def _artin_schreier(F, w):
    """A z with z^2 + z = w in F of characteristic 2, or None: with t of trace 1, z is the sum over i from 0 to n - 2 of
    (t^(2^(i+1)) + ... + t^(2^(n-1))) w^(2^i) (z^2 + z telescopes to w Tr(t) + t Tr(w), and Tr(w) = 0)."""
    if _trace2(F, w):
        return None
    t = _of_trace_one(F)
    powers = [t]
    for _ in range(F.n - 1):
        powers.append(powers[-1] * powers[-1])
    tail, sums = F.K(0), [None] * F.n
    for i in range(F.n - 1, 0, -1):
        tail = tail + powers[i]
        sums[i - 1] = tail
    z = F.K(0)
    for i in range(F.n - 1):
        z = z + sums[i] * w
        w = w * w
    return z


# ---- counting

def _count(E):
    """#E(GF(q)).  With coefficients in the prime field from the count over it; a small field x by x; else by the orders
    of points of E and of its quadratic twist in Hasse's interval (Mestre)."""
    import _sage_ec_ff as ec
    F = E.F
    a = [_m._ffsub.prime_value(c) for c in E.a]
    if None not in a:
        p = F.p
        t = p + 1 - ec._count(ec._Curve([int(c) for c in a], p))
        s0, s1 = 2, t
        for _ in range(F.n - 1):
            s0, s1 = s1, t * s1 - p * s0
        return F.q + 1 - s1
    if F.q < 4096:
        # (1 for infinity, and for each x the number of the y)
        n, field = 1, list(_elements(F.K))
        table = _roots(F, field)
        a1, a2, a3, a4, a6 = E.a
        for x in field:
            h, f = a1 * x + a3, ((x + a2) * x + a4) * x + a6
            if F.p != 2:
                d = h * h + 4 * f
                n += 0 if d not in table else 2 if d else 1
            else:
                n += 1 if not h else 2 * (f / (h * h) in table)
        return n
    q = F.q
    T = _twisted(E, None)
    w = _math.isqrt(4 * q)
    lo, hi = q + 1 - w, q + 1 + w
    # (the baby-step table admitted as Sage mode's count over GF(p) admits its own)
    need = (_math.isqrt(hi - lo) + 1) * (900 + 40 * F.n)
    import _capacity
    if need > max(_capacity.heap_figure() // 4, 10 ** 8):
        import _memguard
        raise _memguard.memory_guard("Counting the points of an elliptic curve over GF(%d^%d) by baby-step giant-step" % (F.p, F.n),
                                     need, _capacity.heap_figure() // 4, "one table")
    M = [1, 1]
    for x in _elements(F.K):
        for k, C in enumerate((E, T)):
            ys = C.ys(x, False)
            if not ys:
                continue
            law, P = C.law(), (x, ys[0])
            m = ec._point_order_multiple(law, P, lo, hi)
            o = _order_from(law, P, m)
            M[k] = M[k] * o // _math.gcd(M[k], o)
            first, unique = ec._crt_count(M[0], M[1], q, lo, hi)
            if unique:
                return first
    raise MagmaError("the number of points of this curve is not supported yet", "'#'")


def _order_from(law, P, m):
    """The order of P, given an m > 0 with m*P the point at infinity."""
    for q, _ in _m._sa.factor(m) if m > 1 else ():
        q = int(q)
        while m % q == 0 and law.mul(m // q, P) is None:
            m //= q
    return m


def _room(name, n):
    if n > _m._COLLECT_MAX:
        raise MagmaError("a collection of more than %d elements is not supported yet" % _m._COLLECT_MAX, "'%s'" % name)


class MHyperelliptic:
    """The Magma parent for a smooth odd-degree model over a finite field."""

    _lazy_magma_type = "CrvHyp"

    def __init__(self, f):
        from _sage_hyperelliptic import HyperellipticCurve
        self.F = f.R.F
        try:
            self.model = HyperellipticCurve(f.p)
        except (ValueError, NotImplementedError) as e:
            raise _m._Refusal("HyperellipticCurve of this polynomial is not supported yet: %s" % e, "'HyperellipticCurve'") from None

    def __repr__(self):
        return "Hyperelliptic Curve defined by y^2 = %s over %s" % (
            _m._ff_poly_terms(self.model._f._c, "x"), _gf_name(self.F))

    def __eq__(self, other):
        return isinstance(other, MHyperelliptic) and self.F is other.F and self.model._f == other.model._f

    def __hash__(self):
        return hash(("CrvHyp", self.F.q, tuple(self.model._f._c)))

    def _magma_card(self):
        return self.model.cardinality()


class MHyperellipticPointSet:
    """Universe of the indexed set of points over the curve's own field."""

    _lazy_magma_type = "SetPtHyp"
    _collects = True

    def __init__(self, C):
        self.C = C

    def __repr__(self):
        return "Set of points of %s over %s" % (_m._global_name(self.C) or self.C, _gf_name(self.C.F))

    def __eq__(self, other):
        return isinstance(other, MHyperellipticPointSet) and self.C == other.C

    def __hash__(self):
        return hash(("SetPtHyp", self.C))

    def __iter__(self):
        for coordinates in self.C.model._points():
            yield MHyperellipticPoint(self, coordinates)

    def _magma_card(self):
        return self.C._magma_card()

    def _magma_contains(self, P):
        return isinstance(P, MHyperellipticPoint) and P.parent == self

    def _magma_coerce(self, P):
        if self._magma_contains(P):
            return P
        raise _m._Refusal("making a point of this is not supported yet: take one from Points(C) of this same curve", "'!'")


class MHyperellipticPoint:
    """A canonical representative with Z=1, or (1 : 0 : 0) at infinity."""

    _lazy_magma_type = "PtHyp"
    __slots__ = ("parent", "coordinates")

    def __init__(self, parent, coordinates):
        self.parent, self.coordinates = parent, coordinates

    def __repr__(self):
        return "(%s : %s : %s)" % tuple(map(_m._str, self.coordinates))

    def __eq__(self, other):
        return (isinstance(other, MHyperellipticPoint) and self.parent == other.parent
                and self.coordinates == other.coordinates)

    def __hash__(self):
        return hash(("PtHyp", self.parent, self.coordinates))

    def _magma_parent(self):
        return self.parent

    def _magma_index(self, i):
        if not _m._int_index(i) or not 1 <= i <= 3:
            raise _m._Refusal("an index of a point that isn't an integer from 1 to 3 is not supported yet", "'[]'")
        return self.coordinates[i - 1]


def hyperelliptic_genus(C):
    if not isinstance(C, MHyperelliptic):
        raise _m._Refusal("Genus is not supported yet for this curve: only for a smooth hyperelliptic model of odd degree "
                         "over a finite field of odd characteristic", "'Genus'")
    return int(C.model.genus())


# ---- making curves

def make(F, a, where="'EllipticCurve'"):
    """The curve with these coefficients (two or five) over F, singular ones refused as Magma does."""
    a = list(a)
    E = MCurveFF(F, [0, 0, 0] + a if len(a) == 2 else a)
    if not E.discriminant():
        raise MagmaError("Curve is singular", where)
    return E


def from_sequence(s):
    if len(s) not in (2, 5):
        raise MagmaError("Sequence length must be two or five", "'EllipticCurve'")
    return make(_m.Universe(s), s)


def from_polynomials(f, h):
    """EllipticCurve(f) and EllipticCurve(f, h) over a finite field: y^2 + h y = f (_magma._curve_from_polys says in
    which order Magma checks them)."""
    if h is not None:
        if not isinstance(h, _m._MFFPoly):
            raise _bad_types("EllipticCurve", (f, h))
        if _m.Degree(h) > 1:
            raise MagmaError("h polynomial must have degree at most 1", "'EllipticCurve'")
    c = list(_m.Coefficients(f))
    if len(c) != 4 or c[3] != 1:
        raise MagmaError("f polynomial must be monic of degree 3" if h is not None else "The given polynomial must be monic of degree 3",
                         "'EllipticCurve'")
    F = f.R.F
    if h is not None and h.R.F is not F:
        raise MagmaError("Polynomials must lie in the same ring", "'EllipticCurve'")
    g = (list(_m.Coefficients(h)) if h is not None else []) + [F.K(0)] * 2
    return make(F, [g[1], c[2], g[0], c[1], c[0]])


def change_ring(E, F, name="ChangeRing"):
    """E over F, a larger field or, for ChangeRing, one inside E's that has E's coefficients."""
    if E.F is F:
        return E
    # (the numbers of the prime field are in every field of that characteristic, also where Magma knows no embedding of
    # E's field: GF(4) given by its polynomial, and GF(16))
    small = E.F.p == F.p and all(a ** F.p == a for a in E.a)
    a = [_m._ffsub.prime_value(a) for a in E.a] if small else E.a
    into = E.F.p == F.p and F.n % E.F.n == 0
    if not into and name == "ChangeRing" and E.F.p == F.p and E.F.n % F.n == 0:
        # (a is in the field of q elements when a^q = a)
        q = F.p ** F.n
        into = small or all(a ** q == a for a in E.a)
    if into:
        try:
            return MCurveFF(F, a)
        except MagmaError as e:
            if not str(e).startswith("No embedding known"):
                raise
    if name != "ChangeRing":
        raise MagmaError("Coercion of equations is not possible", "'%s'" % name)
    raise MagmaError("Argument 1 can not be coerced to scheme over argument 2.", "'ChangeRing'")


def _twisted(E, d):
    """The quadratic twist of E by d, by one that isn't trivial for d = None: d y^2 = f of the square completed (Silverman
    X.5.4), and in characteristic 2 y^2 + h y = f + d h^2, h = a1 x + a3.  In characteristics 2 and 3 the equation is the
    short one of Silverman's Appendix A, Proposition 1.1, as Magma prints it."""
    F = E.F
    a1, a2, a3, a4, a6 = E.a
    if F.p == 2:
        if d is None:
            d = _of_trace_one(F)
        elif not _trace2(F, d):
            d = 0  # (d = s^2 + s, which s x + y for y takes away)
        if a1:
            return MCurveFF(F, (F.K(1), (a1 * a2 + a3) / a1 ** 3 + d, F.K(0), F.K(0), E.discriminant() / a1 ** 12))
        return MCurveFF(F, (0, 0, a3, a4 + a2 * a2, a6 + a2 * a4 + d * a3 * a3))
    if d is None:
        d = _nonsquare(F.K)
    if F.p == 3 or not (a1 or a3):
        # (y^2 = x^3 + b2/4 x^2 + b4/2 x + b6/4, the square completed)
        b2, b4, b6, _ = E.b()
        A, B, C = b2 / 4, b4 / 2, b6 / 4
        if F.p == 3 and A:
            r = B / A  # (x + r for x: 2 r A + B = 0)
            B, C = 0 * B, C + r * (B + r * (A + r))
        return MCurveFF(F, (0, d * A, 0, d * d * B, d * d * d * C))
    c4, c6 = E.c()
    return MCurveFF(F, (0, 0, 0, -d * d * c4 / 48, -d * d * d * c6 / 864))


# ---- the intrinsics

def _curve(name, args, n=1):
    if len(args) != n or not isinstance(args[0], MCurveFF):
        raise _bad_types(name, args)
    return args[0]


def _integral(name, E):
    a = [_m._Fraction(c) for c in E.a_invariants()]
    if any(c.denominator != 1 for c in a):
        raise MagmaError("%s of a curve with a coefficient that isn't integral is not supported yet" % name, "'%s'" % name)
    return [int(c) for c in a]


def _above(E, a, n, e):
    """The points of E over the rationals with first coordinate n/e^2, the larger second one first."""
    a1, a2, a3, a4, a6 = a
    b = a1 * n * e + a3 * e ** 3
    D = b * b + 4 * (n ** 3 + a2 * n * n * e ** 2 + a4 * n * e ** 4 + a6 * e ** 6)
    if D < 0 or D & 15 not in (0, 1, 4, 9):
        return []
    r = _math.isqrt(D)
    if r * r != D:
        return []
    F = _m._Fraction
    return [E((F(n, e * e), F(s - b, 2 * e ** 3))) for s in ((r, -r) if r else (0,))]


def _candidates(a, e, bound):
    """The n from -bound to bound, for a large bound only those for which b^2 + 4*(n^3 + ...), as in _above, is a square modulo 16,
    9, 5, 7 and 11, which depends on n modulo 55440."""
    if bound < 1000:
        return range(-bound, bound + 1)
    a1, a2, a3, a4, a6 = a
    keep, step = [0], 1
    for q in (16, 9, 5, 7, 11):
        squares, good = {x * x % q for x in range(q)}, []
        for n in range(q):
            b = a1 * n * e + a3 * e ** 3
            if (b * b + 4 * (n ** 3 + a2 * n * n * e ** 2 + a4 * n * e ** 4 + a6 * e ** 6)) % q in squares:
                good.append(n)
        inverse = pow(step, -1, q)
        keep = [k + step * ((n - k) * inverse % q) for k in keep for n in good]
        step *= q
    keep.sort()
    return (n for start in range(-bound - (-bound) % step, bound + 1, step) for k in keep for n in (start + k,) if -bound <= n <= bound)


def points_up_to(E, bound, name):
    """Points(E : Bound := b) over the rationals: those whose first coordinate n/d has |n| and d at most b, in the order
    of Magma 2.18-5 (12 curves with b = 60): by the larger of |n| and d, then d, then n.  About 2 b sqrt(b) first coordinates
    are tried, for as long as it takes."""
    if not _int(bound):
        raise _m._Fault("The parameter Bound takes an integer", "'%s'" % name)
    if bound < 1:
        raise MagmaError("Bound must be given and positive", "'%s'" % name)
    a, found = _integral(name, E), []
    for e in range(1, _math.isqrt(bound) + 1):
        d = e * e
        for n in _candidates(a, e, bound):
            if _math.gcd(n, d) == 1:
                P = _above(E, a, n, e)
                if P:
                    found.append((max(abs(n), d), d, n, P))
    found.sort(key=lambda t: t[:3])
    return MSet([E(0)] + [P for t in found for P in t[3]], "indexed", MPointSetQ(E))


def _points_at(E, x, name, args):
    """Points(E, x) over the rationals."""
    if not (_int(x) or isinstance(x, (_m._Fraction, _m.MReal)) or _is_ff(x)):
        raise _bad_types(name, args)
    if not _int(x) and not isinstance(x, _m._Fraction):
        raise _m._Fault("The first coordinate isn't in the curve's field", "'%s'" % name)
    a, x = _integral(name, E), _m._Fraction(x)
    e = _math.isqrt(x.denominator)
    return MSeq(_above(E, a, x.numerator, e) if e * e == x.denominator else [], MPointSetQ(E))


def Points(*args, name="Points"):
    if args and isinstance(args[0], MHyperelliptic):
        if len(args) != 1:
            raise _m._Refusal("%s of a hyperelliptic curve with more arguments is not supported yet. Use %s(C) to list all points over the base field." % (name, name), "'%s'" % name)
        universe = MHyperellipticPointSet(args[0])
        return MSet(universe, "indexed", universe)
    if len(args) == 1 and isinstance(args[0], _m._ECurveQ):
        raise MagmaError("Bound must be given and positive", "'%s'" % name)
    if len(args) == 2 and isinstance(args[0], _m._ECurveQ) and name != "RationalPoints":
        return _points_at(*args, name, args)
    if len(args) == 1 and isinstance(args[0], MPointSet):
        args = (args[0]._over("points"),)
    if len(args) == 2 and isinstance(args[0], MCurveFF):
        E, x = args
        if not (_int(x) or isinstance(x, _m._Fraction) or _is_ff(x)):
            raise _bad_types(name, args)
        try:
            x = E.F._magma_coerce(x)
        except MagmaError:
            raise MagmaError("x cannot be coerced into coefficient ring", "'%s'" % name)
        return MSeq([MPointFF(E, (E.raw(x), E.raw(y))) for y in E.ys(x)], MPointSet(E, E.F))
    E = _curve(name, args)
    return MSet(E.all_points(), "indexed", MPointSet(E, E.F))


def RationalPoints(*args):
    return Points(*args, name="RationalPoints")


def IsPoint(*args):
    over_q = len(args) == 2 and isinstance(args[0], _m._ECurveQ)
    E = MPointSetQ(args[0]) if over_q else _curve("IsPoint", args, 2)
    x = args[1]
    if over_q and isinstance(x, (MSeq, MRange)) and not 2 <= (x.size() if isinstance(x, MRange) else len(x)) <= 3:
        raise _m._Fault("A point is given by 2 or 3 coordinates", "'IsPoint'")
    if isinstance(x, (MSeq, MRange)):
        try:
            return _m._multi([True, E._magma_coerce(x)])
        except MagmaError as e:
            if "supported" in str(e):
                raise
            return _m._multi([False, _m._NOVAL])
    p = Points(args[0], x, name="IsPoint")
    return _m._multi([True, p[0]] if p else [False, _m._NOVAL])


def IsSupersingular(*args):
    if len(args) == 1 and isinstance(args[0], _m._ECurveQ):
        return False
    E = _curve("IsSupersingular", args)
    # (p divides the trace, or in characteristic 2 and 3 the j-invariant is 0: Silverman V.3.1, V.4.1)
    return not _j(E) if E.F.p <= 3 else E.trace() % E.F.p == 0


def IsOrdinary(*args):
    E = _curve("IsOrdinary", args)
    return not IsSupersingular(E)


def _j(E):
    return E.c()[0] ** 3 / E.discriminant()


def _is_isomorphic(A, B):
    """Whether two curves over one field are isomorphic over it (Silverman III.1.4, appendix A.1.1)."""
    if A.F is not B.F:
        raise MagmaError("Curves must be defined over the same base ring", "'IsIsomorphic'")
    if A == B:
        return True
    F, j = A.F, _j(A)
    if j != _j(B):
        return False
    q = F.q
    if F.p > 3:
        (c4, c6), (d4, d6) = A.c(), B.c()
        if c4 and c6:
            u = d6 * c4 / (c6 * d4)  # (u^2 of the change of variables, or its inverse)
            return u ** ((q - 1) // 2) == 1
        r, k = (d6 / c6, 6) if c6 else (d4 / c4, 4)
        return r ** ((q - 1) // _math.gcd(q - 1, k)) == 1
    if j and F.p == 3:
        return (A.b()[0] / B.b()[0]) ** ((q - 1) // 2) == 1
    if j:
        n = lambda E: (E.a[1] + E.a[2] / E.a[0]) / (E.a[0] * E.a[0])
        return _trace2(F, n(A)) == _trace2(F, n(B))
    if A._magma_card() != B._magma_card():
        return False
    raise MagmaError("IsIsomorphic of supersingular curves in characteristic 2 and 3 is not supported yet", "'IsIsomorphic'")


def IsIsomorphic(*args):
    if len(args) != 2 or not isinstance(args[1], MCurveFF) or not isinstance(args[0], MCurveFF):
        raise _bad_types("IsIsomorphic", args)
    return _m._iso_result(_is_isomorphic(*args))


def IsIsogenous(*args):
    """Curves over one finite field are isogenous when they have the same number of points (Tate)."""
    if len(args) != 2 or not all(isinstance(E, MCurveFF) for E in args):
        if len(args) == 2 and all(isinstance(E, (MCurveFF, _m._ECurveQ)) for E in args):
            raise MagmaError("IsIsogenous of these curves is not supported yet", "'IsIsogenous'")
        raise _bad_types("IsIsogenous", args)
    if args[0].F is not args[1].F:
        raise MagmaError("Curves must be defined over the same base ring", "'IsIsogenous'")
    return args[0]._magma_card() == args[1]._magma_card()


def QuadraticTwist(*args):
    if args and isinstance(args[0], _m._ECurveQ):
        raise MagmaError("QuadraticTwist of a curve over the rationals is not supported yet", "'QuadraticTwist'")
    E = _curve("QuadraticTwist", args, 2 if len(args) == 2 else 1)
    if len(args) == 1:
        return _m._multi([_twisted(E, None), True])  # (Magma 2.18-5 returns this true too)
    if not (_int(args[1]) or _is_ff(args[1])):
        raise _bad_types("QuadraticTwist", args)
    d = E.F._magma_coerce(args[1])
    if not d and E.F.p != 2:
        raise MagmaError("Curve is singular", "'QuadraticTwist'")
    return _twisted(E, d)


def IsEllipticCurve(*args):
    if len(args) != 1 or not isinstance(args[0], MSeq) or not isinstance(_m.Universe(args[0]), _m._MFinField):
        if len(args) == 1 and isinstance(args[0], (MSeq, MRange)):
            raise MagmaError("IsEllipticCurve of this sequence is not supported yet", "'IsEllipticCurve'")
        raise _bad_types("IsEllipticCurve", args)
    s = args[0]
    if len(s) not in (2, 5):
        raise MagmaError("Sequence length must be two or five", "'IsEllipticCurve'")
    E = MCurveFF(_m.Universe(s), [0, 0, 0] + list(s) if len(s) == 2 else s)
    return _m._multi([True, E] if E.discriminant() else [False, _m._NOVAL])


def _from_j(name, args):
    """A curve with the j-invariant given: Magma's y^2 + xy = x^3 - 36/(j - 1728) x - 1/(j - 1728), with y^2 + y = x^3 for
    0 and y^2 = x^3 + x for 1728 (Silverman III.1.4)."""
    if len(args) != 1 or not (_int(args[0]) or isinstance(args[0], _m._Fraction) or _is_ff(args[0])):
        raise _bad_types(name, args)
    j = args[0]
    F = _m.Parent(j) if _is_ff(j) else None
    if F is not None and F.p == 3 and not j or j == 1728 and not (F is not None and F.p == 2):
        a = [0, 0, 0, 1, 0]
    elif not j:
        a = [0, 0, 1, 0, 0]
    else:
        k = 1 / (j - 1728) if F is not None else 1 / _m._Fraction(j - 1728)
        a = [1, 0, 0, -36 * k, -k]
    return make(F, a) if F is not None else _m.EllipticCurve(MSeq(a))


def EllipticCurveFromjInvariant(*args):
    return _from_j("EllipticCurveFromjInvariant", args)


def EllipticCurveWithjInvariant(*args):
    return _from_j("EllipticCurveWithjInvariant", args)


def _invariants(name, args, of_q, own):
    if len(args) == 1 and isinstance(args[0], _m._ECurveQ):
        return MSeq([_m._qelt(c) for c in getattr(args[0], of_q)()], _m._QQ)
    E = _curve(name, args)
    return MSeq(own(E), E.F)


def bInvariants(*args):
    return _invariants("bInvariants", args, "b_invariants", MCurveFF.b)


def cInvariants(*args):
    return _invariants("cInvariants", args, "c_invariants", MCurveFF.c)


def _of_point(name, args):
    if len(args) == 1 and isinstance(args[0], MPlanePoint):
        raise MagmaError("No appropriate curve found", "'%s'" % name)
    if len(args) == 1 and isinstance(args[0], _m._ECPointQ):
        return args[0].curve()
    if len(args) != 1 or not isinstance(args[0], (_Point, MPointSet, MPointSetQuad)):
        raise _bad_types(name, args)
    return args[0].E


def _base_change(name, args):
    """BaseChange and BaseExtend of a curve: ChangeRing's."""
    if len(args) != 2 or not isinstance(args[0], (MCurveFF, _m._ECurveQ)):
        raise _bad_types(name, args)
    if isinstance(args[0], _m._ECurveQ) and isinstance(args[1], _m._MFinField):
        raise MagmaError("Coercion of equations is not possible", "'%s'" % name)
    if isinstance(args[0], _m._ECurveQ) and _int(args[1]):
        raise MagmaError("Scheme must be over a finite field\n", "'%s'" % name)
    if isinstance(args[0], MCurveFF):
        F = args[1]
        if _int(F):
            if F < 1:
                raise MagmaError("Extension degree must be small and positive\n", "'%s'" % name)
            K = args[0].F
            # (of a field given by a polynomial: the extension that knows it)
            F = _m._first(_m._ext(K, (F,), None)) if K.tower_base is not None else _m.GF(K.p, K.n * F)
        if isinstance(F, _m._MFinField):
            return change_ring(args[0], F, name)
        raise _bad_types(name, args)
    return _m.ChangeRing(*args)


def BaseChange(*args):
    return _base_change("BaseChange", args)


def BaseExtend(*args):
    return _base_change("BaseExtend", args)


def _is_id(name, args):
    if len(args) == 1:
        x = args[0]
        if isinstance(x, _m._ECPointQ):
            return not x
        if name == "IsIdentity":
            raise MagmaError("IsIdentity of a %s is not supported yet" % _m._type_of(x), "'IsIdentity'")
    raise _bad_types(name, args)


def IsId(*args):
    return _is_id("IsId", args)


def IsIdentity(*args):
    return _is_id("IsIdentity", args)


def Id(*args):
    """The identity of an abelian group or a group of permutations (a curve's: _zero)."""
    if len(args) == 1:
        G = args[0]
        if isinstance(G, _m._AbGroup):
            from _magma_constructors import _AbElt
            return _AbElt(G, [0] * len(G.invs))
        if _m._is_perm_group(G):
            return G._identity()
        if isinstance(G, _m._ECurveQ):
            return G(0)
        raise MagmaError("Id of a %s is not supported yet" % _m._type_of(G), "'Id'")
    raise _bad_types("Id", args)


def _group_invariants(name, args):
    """The invariants d_1 | d_2 | ... of an abelian group."""
    if len(args) != 1 or not (isinstance(args[0], _m._AbGroup) or _m._is_perm_group(args[0])):
        raise _bad_types(name, args)
    if not isinstance(args[0], _m._AbGroup):
        raise MagmaError("%s of a group of permutations is not supported yet" % name, "'%s'" % name)
    from _magma_constructors import _invariants
    return MSeq(_invariants(args[0].invs), _m._ZZ)


def Invariants(*args):
    return _group_invariants("Invariants", args)


def AbelianInvariants(*args):
    return _group_invariants("AbelianInvariants", args)


def IsOrder(*args):
    """Whether the point has this order."""
    if len(args) != 2 or not isinstance(args[0], (MPointFF, _m._ECPointQ)) or not _int(args[1]):
        raise _bad_types("IsOrder", args)
    return _m.Order(args[0]) == args[1]


def Curve(*args):
    return _of_point("Curve", args)


def Scheme(*args):
    return _of_point("Scheme", args)


def _trace(name, *args):
    if len(args) == 2 and _int(args[1]):
        if args[1] < 1:
            raise _arg_error(name, "Argument 2 (%d) should be >= 1" % args[1])
        return args[0].trace(args[1])
    return _curve(name, args).trace()


def _log(P, *rest):
    """Log(P, Q): the k with Q = k*P, 0 <= k < the order of P, or -1 (Pohlig and Hellman; baby steps, giant steps for
    each prime)."""
    if len(rest) != 1 or not isinstance(rest[0], MPointFF):
        raise _bad_types("Log", (P,) + rest)
    Q, law = rest[0], P.E.law()
    if P.E != Q.E:
        raise MagmaError("Points must lie on the same curve", "'Log'")
    n = P.order()
    if law.mul(n, Q.xy) is not None:
        return -1
    if n == 1:
        return 1  # (Q too is the point at infinity)
    k, m = 0, 1
    for q, e in _m._sa.factor(n):
        q, e = int(q), int(e)
        c = n // q ** e
        x = _log_prime_power(law, law.mul(c, P.xy), q, e, law.mul(c, Q.xy))
        if x is None:
            return -1
        qe = q ** e
        k, m = k + m * ((x - k) * pow(m, -1, qe) % qe), m * qe
    return k


def _log_prime_power(law, P, q, e, Q):
    """The x with Q = x*P, 0 <= x < q^e, for P of order q^e (q prime), or None."""
    base = law.mul(q ** (e - 1), P)
    s = _math.isqrt(q) + 1
    baby, R = {}, None
    for i in range(s):
        baby.setdefault(R, i)
        R = law.add(R, base)
    back = law.neg(R)
    # (the digits of x in base q, the lowest first)
    x = 0
    for i in range(e):
        H = law.mul(q ** (e - i - 1), law.add(Q, law.neg(law.mul(x, P))))
        for g in range(s + 1):
            if H in baby:
                x += (g * s + baby[H]) % q * q ** i
                break
            H = law.add(H, back)
        else:
            return None
    return x


# ---- the group and the Weil pairing

def _some_points(E):
    """A point for each x of the field with one, so that these and their negatives are all points but infinity."""
    for x in _elements(E.F.K):
        ys = E.ys(x, False)
        if ys:
            yield E.raw(x), E.raw(ys[0])


def _structure(E):
    """Generators of E(GF(q)), [(P, n)] with the orders n1 | n2 of the cyclic factors, their product #E: for each prime l
    a P of the largest order in the points of l-power order, and an R whose multiples meet those of P in infinity alone
    (E(GF(q)) has two factors at most, and the smaller divides q - 1: Silverman III.8.1.1)."""
    if E._gens is not None:
        return E._gens
    law, N, q = E.law(), E._magma_card(), E.F.q
    P, Q, n1 = None, None, 1
    for l, e in _m._sa.factor(N) if N > 1 else ():
        l, e = int(l), int(e)
        A, a, B = None, 0, None
        found = False
        while not found:
            for xy in _some_points(E):
                R = law.mul(N // l ** e, xy)
                k, T = 0, R
                while T is not None:
                    T = law.mul(l, T)
                    k += 1
                if k > a:
                    A, a = R, k
                if a == e:
                    found = True
                    break
                if e == 1 or (q - 1) % l or not a:
                    continue
                # (l^j R the first multiple in the group of A)
                T = R
                for j in range(e - a + 1):
                    x = _log_prime_power(law, A, l, a, T)
                    if x is not None:
                        break
                    T = law.mul(l, T)
                if x is not None and j + a == e and x % l ** j == 0:
                    B = law.add(R, law.neg(law.mul(x // l ** j, A)))
                    n1 *= l ** j
                    found = True
                    break
        P = law.add(P, A)
        Q = law.add(Q, B)
    E._gens = ([(Q, n1)] if n1 > 1 else []) + ([(P, N // n1)] if N > 1 else [])
    return E._gens


class _GroupMap(_m.MMap):
    """The map from AbelianGroup(E) to the points of E."""

    def __repr__(self):
        return "Mapping from: %s to %s" % (_m._struct_name(self.dom), self.cod)


def _abelian_group(E):
    gens = _structure(E)
    A = _m._invariant_group([n for _, n in gens])
    law = E.law()

    def image(x):
        out = None
        for c, (P, _) in zip(x.v, gens):
            out = law.add(out, law.mul(c, P))
        return MPointFF(E, out)
    return _m._multi([A, _GroupMap(A, MPointSet(E, E.F), image)], show=1)


def _miller(law, P, Q, n):
    """f(Q) for the function f with n-fold zero P and pole at infinity of the same order, n*P infinity, f normalised there
    (Miller, The Weil pairing, and its efficient calculation); None if Q is a multiple of P (a line meets it)."""
    a1, a2, a3, a4, a6 = law.a
    x, y = Q
    one = x - x + 1

    def line(A, B):
        # (the line through A and B over the vertical one through A + B, at Q)
        if A is None or B is None:
            return one, one
        (x1, y1), (x2, y2) = A, B
        if x1 == x2:
            d = y1 + y2 + a1 * x2 + a3
            if not d:
                return x - x1, one
            m = (3 * x1 * x1 + 2 * a2 * x1 + a4 - a1 * y1) / d
        else:
            m = (y2 - y1) / (x2 - x1)
        return y - y1 - m * (x - x1), x - (m * m + a1 * m - a2 - x1 - x2)
    f, g, T = one, one, P
    for bit in bin(n)[3:]:
        u, v = line(T, T)
        f, g, T = f * f * u, g * g * v, law.add(T, T)
        if bit == "1":
            u, v = line(T, P)
            f, g, T = f * u, g * v, law.add(T, P)
    return None if not f or not g else f / g


def WeilPairing(*args):
    if len(args) != 3 or not (isinstance(args[0], MPointFF) and isinstance(args[1], MPointFF) and _int(args[2])):
        raise _bad_types("WeilPairing", args)
    P, Q, n = args
    if P.E != Q.E:
        raise MagmaError("Points must lie on the same curve", "'WeilPairing'")
    if n < 0:
        raise MagmaError("WeilPairing with a negative order is not supported yet", "'WeilPairing'")
    K = P.E.F.K
    one = K(1)
    if not P or not Q:
        return one
    if n * P or n * Q:
        raise MagmaError("Input points are not in E[m]", "'WeilPairing'")
    if n < 2 or P == Q:
        return one
    law, a, b = _Law(P.E.a), (K(P.xy[0]), K(P.xy[1])), (K(Q.xy[0]), K(Q.xy[1]))
    f, g = _miller(law, a, b, n), _miller(law, b, a, n)
    if f is None or g is None:
        return one  # (one is a multiple of the other)
    return -f / g if n & 1 else f / g


def _no_law(name, args):
    raise _bad_types(name, args, _m._call_pos(name))  # (a point of the plane is in no group)


def _entries(P):
    return MSeq([P[0], P[1], P[2]], P.E.F)


def _zero(name, *args):
    if len(args) != 1:
        raise _bad_types(name, args)
    return MPointFF(args[0] if isinstance(args[0], MCurveFF) else args[0]._over("points"), None)


def _random(E, *rest):
    import random
    if rest:
        raise _bad_types("Random", (E,) + rest)
    if _m._SEEDED:
        raise MagmaError("Random after SetSeed or GetSeed is not supported yet: Sagebrush can't reproduce Magma's random numbers", "'Random'")
    return (E if isinstance(E, MCurveFF) else E._over("points")).random(random)


def _one(name, f):
    def intrinsic(*args):
        if len(args) != 1:
            raise _bad_types(name, args)
        return f(args[0])
    return intrinsic


def _quad_unavailable(name, *args):
    hint = "Use IsZero(n*P) to check whether n kills P." if name == "Order" else "Use E![x,y] to construct points over the defining field."
    raise _m._Refusal("%s is not supported yet here over a quadratic field. %s" % (name, hint), "'%s'" % name)


def _named(name, f):
    return lambda *args: f(name, *args)


for _n in ("BaseRing", "BaseField", "CoefficientRing"):
    MCurveFF._own_intrinsics[_n] = _one(_n, lambda E: E.F)
for _n in ("aInvariants", "Coefficients", "Eltseq", "ElementToSequence"):
    MCurveFF._own_intrinsics[_n] = _one(_n, lambda E: MSeq(E.a, E.F))
for _n in ("Id", "Identity", "Zero"):
    MCurveFF._own_intrinsics[_n] = MPointSet._own_intrinsics[_n] = _named(_n, _zero)
for _n in ("Trace", "TraceOfFrobenius"):
    MCurveFF._own_intrinsics[_n] = _named(_n, _trace)
for _n in ("Ngens", "NumberOfGenerators"):
    MCurveFF._own_intrinsics[_n] = _one(_n, lambda E: len(_structure(E)))
MCurveFF._own_intrinsics.update({
    "AbelianGroup": _one("AbelianGroup", _abelian_group),
    "Generators": _one("Generators", lambda E: MSeq([MPointFF(E, P) for P, _ in _structure(E)], MPointSet(E, E.F))),
    "jInvariant": _one("jInvariant", _j), "Discriminant": _one("Discriminant", MCurveFF.discriminant),
    "Order": _one("Order", MCurveFF._magma_card), "IsIsomorphic": IsIsomorphic, "Random": _random})
MPointSet._own_intrinsics["Random"] = _random
for _n in ("IsZero", "IsId", "IsIdentity"):
    MPointFF._own_intrinsics[_n] = _one(_n, lambda P: P.xy is None)
for _n in ("Eltseq", "ElementToSequence"):
    MPointFF._own_intrinsics[_n] = _one(_n, _entries)
    MPlanePoint._own_intrinsics[_n] = _one(_n, lambda P: MSeq(P.v, _m._QQ))
for _n in ("Order", "IsZero"):
    MPlanePoint._own_intrinsics[_n] = lambda *args, _n=_n: _no_law(_n, args)
MPointFF._own_intrinsics.update({"Order": _one("Order", MPointFF.order), "Log": _log})
for _n in ("BaseRing", "BaseField", "CoefficientRing"):
    MCurveQuad._own_intrinsics[_n] = _one(_n, lambda E: E.F)
for _n in ("Id", "Identity", "Zero"):
    MCurveQuad._own_intrinsics[_n] = MPointSetQuad._own_intrinsics[_n] = _one(_n, lambda E: E._magma_coerce(0))
for _n in ("IsZero", "IsId", "IsIdentity", "Eltseq", "ElementToSequence"):
    MPointQuad._own_intrinsics[_n] = MPointFF._own_intrinsics[_n]
for _n in ("TraceOfFrobenius", "ChangeRing", "Points", "RationalPoints", "IsPoint"):
    MCurveQuad._own_intrinsics[_n] = _named(_n, _quad_unavailable)
MPointQuad._own_intrinsics["Order"] = _named("Order", _quad_unavailable)
MCurveQuad._own_intrinsics.update({
    "aInvariants": _one("aInvariants", lambda E: MSeq(list(E.model.a_invariants()), E.F)),
    "jInvariant": _one("jInvariant", lambda E: E.model.j_invariant()),
    "Discriminant": _one("Discriminant", lambda E: E.model.discriminant())})
del _n
