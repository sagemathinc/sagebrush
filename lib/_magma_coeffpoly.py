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


def _root_newton(P, c, r0):
    """_root_coeffs for F = c over a prime field, by products of the engine:
    the reversed root is that of the reversed F as a power series, from
    y -> y (3 - F y^2) / 2, which doubles the terms of F^(-1/2) known."""
    m = (len(c) - 1) // 2
    F = P(c[::-1])
    y, half, n = P([1 / r0]), P([1 / P.base_ring()(2)]), 1
    three = P([P.base_ring()(3)])
    while n <= m:
        n = min(2 * n, m + 1)
        y = (y * (three - ((y * y).truncate(n) * F.truncate(n)).truncate(n))).truncate(n) * half
    r = (y * F.truncate(m + 1)).truncate(m + 1)
    if r * r != F:
        return None
    r = list(r._c)
    return ([P.base_ring()(0)] * (m + 1 - len(r)) + r[::-1])


# The most bits of the integer F(2^B) below (its root takes about 2 s).
_ROOT_BITS = 1 << 25


def _root_integers(F):
    """_root_coeffs over the integers by one integer square root, F(2^B)'s.
    With S the sum of F's absolute values and F = r^2, the squares of r's
    coefficients add up to at most S (Parseval: |r|^2 = |F| on the unit
    circle).  So they are the balanced digits of r(2^B), 2^B > 4 S; and
    digits whose squares add up to at most S have a square with coefficients
    of at most S (Cauchy-Schwarz), F itself when it agrees at 2^B."""
    m = (len(F) - 1) // 2
    S = sum(abs(a) for a in F)
    w = (S.bit_length() + 2 + 3) // 4  # (hexadecimal digits of a slot)
    if len(F) * 4 * w > _ROOT_BITS:
        import _memguard
        raise _memguard.memory_guard("The square root of a polynomial of degree %d" % (2 * m), len(F) * w // 2, _ROOT_BITS // 8,
                                     "one polynomial", fixed=True)
    half = 1 << (4 * w - 1)

    def offset(n):
        return int(("8" + "0" * (w - 1)) * n, 16)

    N = int("".join("%0*x" % (w, a + half) for a in reversed(F)), 16) - offset(len(F))
    if N < 0:
        return None
    R = _math.isqrt(N)
    if R * R != N:
        return None
    h = "%x" % (R + offset(m + 1))
    if len(h) > w * (m + 1):
        return None
    h = h.zfill(w * (m + 1))
    r = [int(h[i:i + w], 16) - half for i in range(0, len(h), w)]
    return r[::-1] if sum(a * a for a in r) <= S else None


def square_root(f, where):
    """A square root of f, a polynomial over the integers, the rationals or
    a finite field or a rational function, in f's own ring, or None if it
    has none there.  Of the two, Magma 2.18-5's: over Z and Q its leading
    coefficient is positive; of a rational function over Z or Q the
    numerator's is negative, over GF(p) it is the smaller of the two residues
    when the denominator is monic.  A polynomial's over a finite field is
    Sqrt's of its leading coefficient, for p = 1 mod 4 not always the one of
    the two that Magma takes."""
    if isinstance(f, _MFunRatElt):
        n, d = f.v.numerator(), f.v.denominator()
        if not n:
            return f
        if isinstance(f.F._ground, _MFinField):
            # (n and d have no common factor: a square exactly when both are, d monic)
            R, c = _MFFPolyRing(f.F._ground), 1 / d.leading_coefficient()
            r = square_root(_MFFPoly(R, R.P([a * c for a in n._c])), where)
            s = None if r is None else square_root(_MFFPoly(R, R.P([a * c for a in d._c])), where)
            if s is None:
                return None
            # (of r and -r the one whose leading coefficient is the smaller residue, unlike a polynomial's root)
            if 2 * int(r.p._c[-1]) > R.F.p:
                r = _MFFPoly(R, -r.p)
            return _MFunRatElt(f.F, f.F._frac(r.p)) / _MFunRatElt(f.F, f.F._frac(s.p))
        # (n/d = nd/d^2)
        r = square_root(n * d, where)
        if r is None:
            return None
        if d.leading_coefficient() > 0:
            r = -r
        return _MFunRatElt(f.F, f.F._frac(r)) / _MFunRatElt(f.F, f.F._frac(d))
    if isinstance(f, _m._sfrac.FractionFieldElement):
        # (a quotient of polynomials over Z or Q: the same rule)
        n, d = f.numerator(), f.denominator()
        if not n:
            return f
        r = square_root(n * d, where)
        return None if r is None else (-r if d.leading_coefficient() > 0 else r) / d
    ff = isinstance(f, _MFFPoly)
    c = f.p._c if ff else f._c
    if not c:
        return f
    v = next(i for i, a in enumerate(c) if a)
    if v % 2 or len(c) % 2 == 0:
        return None
    c, low = c[v:], v // 2
    if not (ff and f.R.F.p == 2):
        # (a polynomial in x^k with a constant term: its roots are too, as power series)
        k = _math.gcd(*(i for i, a in enumerate(c) if a))
        if k > 1:
            if (len(c) - 1) // k % 2:
                return None
            r = square_root(_MFFPoly(f.R, f.R.P(c[::k])) if ff else f._make(c[::k]), where)
            if r is None:
                return None
            spread = [0] * (low + ((len(c) - 1) // 2 + 1))
            spread[low::k] = (r.p if ff else r)._c
            return _MFFPoly(f.R, f.R.P([f.R.F.K(a) for a in spread])) if ff else f._make(spread)
    if ff:
        K = f.R.F.K
        if f.R.F.p == 2:
            # (the squares are the polynomials in x^2: the Frobenius map)
            return None if any(c[1::2]) else _MFFPoly(f.R, f.R.P([K(0)] * low + [_ff_sqrt(a) if a else a for a in c[::2]]))
        if not c[-1].is_square():
            return None
        r0, m = _ff_sqrt(c[-1]), len(c) // 2
        engine = _m._ffp_engine(f.p, _m._sff._ENGINE_POLY_MUL_MAX, len(c))
        if not engine:
            _m._ffp_admit(m * m, f.R, "a square root", where)
        if engine and m > 64:
            r = _root_newton(f.R.P, list(c), r0)
        elif f.R.F.n == 1:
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

    r = _root_integers(F) if len(F) > 128 else _root_coeffs(F, r0, div, lambda a: a == 0)
    if r is None:
        return None
    if f._ring._base is _sp.ZZ:
        return f._make([0] * low + [a * s for a in r])
    return f._make([0] * low + [_sa._q(_Fraction(a * s, L)) for a in r])


# Publish both types for the prelude's isinstance checks.
_m._MCoeffPoly = _MCoeffPoly
_m._MCoeffPolyRing = _MCoeffPolyRing
