"""Magma's Polynomial(Q) and Polynomial(R, Q), loaded on the first call.
An outer polynomial keeps its polynomial or number field coefficients in
their own ring.  Also the square roots of polynomials (IsSquare, Sqrt)."""

import math as _math

import _magma as _m
from _magma import (MRange, MSeq, MagmaError, Parent, PolynomialRing, _MFFPoly, _MFFPolyRing,
                    _MFinField, _MNFElt, _MNumberField, _MPolyRingZQ, _MPolyVariable, _NOCOERCE,
                    _QQ, _ZZ, _Fraction, _MFunRatElt, _admit_poly_ranges, _arg_error, _coefficient_ring, _coerce,
                    _coerce_struct, _ff_sqrt, _global_name, _int, _sa, _smod, _sp)


def polynomial_seq(Q):
    """Constant term first. Only a null sequence lacks a coefficient ring."""
    R = _coefficient_ring(Q)
    if R is None:
        raise _arg_error("Polynomial", "Argument 1 must be non-null")
    return polynomial_ring(R, Q)


def polynomial_ring(R, Q):
    """Polynomial(R, Q) uses R as the coefficient ring, even for R = Z[y]."""
    if R is _ZZ or R is _QQ or isinstance(R, _MFinField):
        P = PolynomialRing(R)
    elif isinstance(R, (_MNumberField, _MPolyRingZQ, _MFFPolyRing)):
        P = coefficient_parent(R)
    else:
        raise MagmaError("Polynomial over this coefficient ring is not supported yet", "'Polynomial'")
    try:
        return _coerce(P, Q)
    except MagmaError as e:
        if e.where != "'!'" or "not supported yet" in str(e):
            raise
        raise _arg_error("Polynomial", "Argument 2 is not coercible to a polynomial over argument 1")


def coefficient_parent(R):
    """Share the one ring on the base with ext<R | >."""
    P = getattr(R, "_polyring", None)
    if P is None:
        P = R._polyring = _MCoeffPolyRing(R)
    return P


# Only these intrinsics know the representation of an outer polynomial.
# Refuse others before a generic scalar or polynomial fallback can run.
_COEFF_COMMON = frozenset("Type Sprint Sprintf BaseRing CoefficientRing".split())


class _MCoeffPolyRing(_MPolyVariable):
    """A univariate parent for coefficients which are themselves polynomials
    or number field elements. Keep them in their own ring, without converting
    through the integer or rational polynomial backend."""

    _intrinsics = _COEFF_COMMON | {"AssignNames"}

    def __init__(self, base):
        self.base, self.name = base, None

    def __repr__(self):
        var = "" if self.name is None else " in " + self.name
        return "Univariate Polynomial Ring%s over %s" % (var, _global_name(self.base) or repr(self.base))

    def _magma_gen(self, i):
        if i != 1:
            raise MagmaError("Value for name index (%d) should be in the range [1..1]" % i, "'.'", True)
        return self._magma_coerce(MSeq([0, 1]))

    def _accepts(self, x):
        return (_int(x) or (isinstance(x, _MCoeffPoly) and x.R is self) or
                (isinstance(x, (_MNFElt, _sp.Polynomial, _MFFPoly)) and Parent(x) is self.base))

    def _magma_contains(self, x):
        if self._accepts(x):
            return True
        raise MagmaError("membership of this value in this polynomial ring is not supported yet", "'in'")

    def _magma_coerce(self, x):
        if isinstance(x, _MCoeffPoly):
            if x.R is self:
                return x
            raise MagmaError("coercion of a polynomial of another ring is not supported yet", "'!'")
        ff = isinstance(self.base, _MFFPolyRing)
        paid = _admit_poly_ranges(x, self.base.F if ff else None)
        cs = []
        for c in x if isinstance(x, (MSeq, MRange)) else [x]:
            if ff:
                v = self.base._magma_coerce(c, paid)
            elif isinstance(self.base, _MPolyRingZQ) and isinstance(c, (MSeq, MRange)):
                v = _coerce(self.base, c)
            else:
                v = _coerce_struct(c, self.base)
            if v is _NOCOERCE or v is None:
                raise MagmaError("Illegal coercion", "'!'")
            cs.append(v)
        while cs and cs[-1] == 0:
            cs.pop()
        return _MCoeffPoly(self, cs)


class _MCoeffPoly:
    _intrinsics = _COEFF_COMMON | frozenset(
        "Parent Degree Coefficients Coefficient LeadingCoefficient Eltseq IsZero IsOne IsMinusOne IsUnit".split())

    def __init__(self, R, cs):
        self.R, self.cs = R, cs

    def _magma_parent(self):
        return self.R

    def _magma_degree(self):
        return len(self.cs) - 1

    def __repr__(self):
        return _smod._poly_repr([repr(c) for c in self.cs], self.R._var(), atomic=False)

    def __eq__(self, other):
        return isinstance(other, _MCoeffPoly) and self.R is other.R and self.cs == other.cs


def _root_coeffs(F, r0, div, zero):
    """The coefficients of the root, of leading coefficient r0, of the
    polynomial with coefficients F (constant first, an even degree 2m), or
    None if it has none: r's coefficients from the top, each from one of
    F's by div (None where it doesn't divide), then F's lower half checked.
    r is that of a square, up to sign, in a ring without 2 as a zero divisor."""
    m = (len(F) - 1) // 2
    r = [r0]

    def term(t, i):
        # the sum of r[i] r[t-i] over i <= .. <= t-i, each pair once
        s = 0
        while 2 * i < t:
            s = s + r[i] * r[t - i]
            i += 1
        s = s + s
        return s + r[i] * r[i] if 2 * i == t else s

    for k in range(1, m + 1):
        q = div(F[2 * m - k] - term(k, 1))
        if q is None:
            return None
        r.append(q)
    for t in range(m + 1, 2 * m + 1):
        if not zero(F[2 * m - t] - term(t, t - m)):
            return None
    return r[::-1]


def square_root(f, where):
    """A square root of f, a polynomial over the integers, the rationals or
    a finite field or a rational function, in f's own ring, or None if it
    has none there.  Of the two, Magma 2.18-5's: over Z and Q its leading
    coefficient is positive, over a finite field it is Sqrt's of f's; of a
    rational function over Z or Q the numerator's is negative."""
    if isinstance(f, _MFunRatElt):
        n, d = f.v.numerator(), f.v.denominator()
        if not n:
            return f
        if isinstance(f.F._ground, _MFinField):
            if square_root(_MFFPoly(_MFFPolyRing(f.F._ground), n * d), where) is None:
                return None
            # (which of the two Magma takes here is not known)
            raise MagmaError("the square root of a rational function over a finite field is not supported yet", "'%s'" % where)
        # (n/d = nd/d^2)
        r = square_root(n * d, where)
        if r is None:
            return None
        if d.leading_coefficient() > 0:
            r = -r
        return _MFunRatElt(f.F, f.F._frac(r)) / _MFunRatElt(f.F, f.F._frac(d))
    ff = isinstance(f, _MFFPoly)
    c = f.p._c if ff else f._c
    if not c:
        return f
    v = next(i for i, a in enumerate(c) if a)
    if v % 2 or len(c) % 2 == 0:
        return None
    c, low = c[v:], v // 2
    if ff:
        K = f.R.F.K
        if f.R.F.p == 2:
            # (the squares are the polynomials in x^2: the Frobenius map)
            return None if any(c[1::2]) else _MFFPoly(f.R, f.R.P([K(0)] * low + [_ff_sqrt(a) if a else a for a in c[::2]]))
        if not c[-1].is_square():
            return None
        r0 = _ff_sqrt(c[-1])
        if f.R.F.n == 1:
            p = f.R.F.p
            inv = pow(2 * int(r0), -1, p)
            r = _root_coeffs([int(a) for a in c], int(r0), lambda a: a * inv % p, lambda a: a % p == 0)
        else:
            inv = 1 / (r0 + r0)
            r = _root_coeffs(list(c), r0, lambda a: a * inv, lambda a: not a)
        return None if r is None else _MFFPoly(f.R, f.R.P([K(0)] * low + [K(a) for a in r]))
    # f = (g/L) F, F primitive: a square exactly when g/L and F are (Gauss)
    q = [_Fraction(a) for a in c]
    if q[-1] < 0:
        return None
    L = _math.lcm(*(a.denominator for a in q))
    F = [int(a * L) for a in q]
    g = _math.gcd(*F)
    s = _math.isqrt(g * L)
    F = [a // g for a in F]
    r0 = _math.isqrt(F[-1])
    # (a square's values at 0, 1 and -1 are squares: most others stop here)
    if s * s != g * L or r0 * r0 != F[-1] or not all(a >= 0 and _math.isqrt(a) ** 2 == a for a in (
            F[0], sum(F), sum(F[::2]) - sum(F[1::2]))):
        return None

    def div(a):
        b, rem = divmod(a, 2 * r0)
        return None if rem else b

    r = _root_coeffs(F, r0, div, lambda a: a == 0)
    if r is None:
        return None
    if f._ring._base is _sp.ZZ:
        return f._make([0] * low + [a * s for a in r])
    return f._make([0] * low + [_sa._q(_Fraction(a * s, L)) for a in r])


# Publish both types for the prelude's isinstance checks.
_m._MCoeffPoly = _MCoeffPoly
_m._MCoeffPolyRing = _MCoeffPolyRing
