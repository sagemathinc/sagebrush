"""Magma's Polynomial(Q) and Polynomial(R, Q), loaded on the first call.
An outer polynomial keeps its polynomial or number field coefficients in
their own ring."""

import _magma as _m
from _magma import (MRange, MSeq, MagmaError, Parent, PolynomialRing, _MFFPoly, _MFFPolyRing,
                    _MFinField, _MNFElt, _MNumberField, _MPolyRingZQ, _MPolyVariable, _NOCOERCE,
                    _QQ, _ZZ, _admit_poly_ranges, _arg_error, _coefficient_ring, _coerce,
                    _coerce_struct, _global_name, _int, _smod, _sp)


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


# Publish both types for the prelude's isinstance checks.
_m._MCoeffPoly = _MCoeffPoly
_m._MCoeffPolyRing = _MCoeffPolyRing
