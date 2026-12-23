"""Relative number fields K[b] over an absolute number field K, as in Sage:
NumberField(...).extension(...) builds them. Kept apart from _sage_nf so
that only users of extension() load this code."""

from fractions import Fraction as _F
import sys as _sys

from _sage_frac import QuotientRing_, QuotientElement
from _sage_nf import NumberField_absolute, _ParentMethods, _RationalValue, _inexact_number, _is_expression, _is_nf_polynomial, _more, _sa

class NumberField_relative(QuotientRing_, _ParentMethods):
    """A simple extension K[b] of an absolute number field K."""

    _is_generic_field = True
    _use_generic_polynomials = True

    def __repr__(self):
        return "Number Field in %s with defining polynomial %s over its base field" % (self._name, self._f)

    def variable_name(self):
        return self._name

    __getitem__ = NumberField_absolute.__getitem__

    def __call__(self, x=0):
        if getattr(x, "_is_ffmatrix", False) or type(x).__name__ == "Polynomial_ff":
            raise TypeError("not a scalar in this number field")
        if isinstance(x, (list, tuple)):
            if len(x) != self.relative_degree():
                raise ValueError("Length must be equal to the degree of this number field")
            try:
                x = self._R(x)
            except TypeError as e:
                raise ValueError("coordinates must be in the base field") from e
        if _is_expression(x):
            # (a variable was read as a polynomial in the generator: L(x) was r)
            x = _sa().QQ(x)
        return _RelativeElement(self, super().__call__(x).lift())

    def gen(self, i=0):
        if i == 0:
            return super().gen()
        if i == 1:
            return self(self.base_ring().gen())
        raise IndexError("generator index out of range")

    def gens(self):
        return (self.gen(), self.gen(1))

    def _first_ngens(self, k):
        return self.gens()[:k]

    def zero(self):
        return self(0)

    def one(self):
        return self(1)

    def is_exact(self):
        return True

    def is_field(self, proof=True):
        return True

    def degree(self):
        raise NotImplementedError("For a relative number field you must use relative_degree or absolute_degree as appropriate")

    relative_degree = QuotientRing_.degree
    relative_polynomial = defining_polynomial = QuotientRing_.modulus
    base_field = QuotientRing_.base_ring

    def absolute_degree(self):
        return self.relative_degree() * self.base_field().degree()

    def _split_eigenvalues(self, f):
        # Factor over K if the characteristic polynomial descends to K.
        if any(c.lift().degree() > 0 for c in f.list()):
            raise NotImplementedError("eigenvalues over a relative number field outside the base field")
        roots = self._R([c.lift()[0] for c in f.list()]).roots()
        if sum(m for _, m in roots) != f.degree():
            raise NotImplementedError("eigenvalues over a relative number field outside the base field")
        return [(self(a), m) for a, m in roots]


def _own_i(x, o):
    """The built-in I as the square root of -1 in the field of x where it has one, else o itself."""
    from _sage_ffmat_nf import _i_scalar
    return _i_scalar(x._S, o)


def _relative_op(method, reflected):
    """In mixed arithmetic extend the coefficient field, keeping the variable."""
    def op(self, other):
        from _sage_poly import Polynomial
        if _is_expression(other):
            other = _own_i(self, other)
        if isinstance(other, (str, list, tuple, dict)) or type(other).__name__ == "FFVector" or _is_expression(other):
            return NotImplemented
        if isinstance(other, Polynomial) or _is_nf_polynomial(other):
            f = self._S[other.variable_name()](other.list())
            return getattr(f, reflected)(self)
        m = _sys.modules.get("_sage_mpoly")
        if m is not None and isinstance(other, m.MPolynomial):
            if other.base_ring() in (_sa().ZZ, _sa().QQ, self._S.base_field()):
                return getattr(other.change_ring(self._S), reflected)(self)
            return NotImplemented
        return method(self, other)
    return op


class _RelativeElement(_RationalValue, QuotientElement):
    """Use quotient arithmetic, but coerce as a number field element."""

    __slots__ = ()

    __add__ = __radd__ = _relative_op(QuotientElement.__add__, "__radd__")
    __sub__ = _relative_op(QuotientElement.__sub__, "__rsub__")
    __rsub__ = _relative_op(QuotientElement.__rsub__, "__sub__")
    __mul__ = __rmul__ = _relative_op(QuotientElement.__mul__, "__rmul__")
    __truediv__ = _relative_op(QuotientElement.__truediv__, "__rtruediv__")
    __rtruediv__ = _relative_op(QuotientElement.__rtruediv__, "__truediv__")

    def __eq__(self, other):
        if getattr(other, "_is_ffmatrix", False) or type(other).__name__ == "Polynomial_ff":
            return NotImplemented
        if _is_expression(other):
            other = _own_i(self, other)
        if isinstance(other, (str, list, tuple, dict)) or _is_expression(other) or _inexact_number(other):
            return False  # (no common parent, as Sage)
        from _sage_poly import Polynomial
        if isinstance(other, Polynomial) or _is_nf_polynomial(other):
            return other.degree() <= 0 and self == other[0]
        m = _sys.modules.get("_sage_mpoly")
        if m is not None and isinstance(other, m.MPolynomial):
            # (a multivariate polynomial equals an element only as a constant, (v + p) - p == v)
            return other.is_constant() and self == other.constant_coefficient()
        return super().__eq__(other)

    def __hash__(self):
        # The reduced polynomial hashes a constant as its coefficient.
        return hash(self._p)

    def _rational_(self):
        if self._p.degree() > 0:
            raise TypeError("not a rational number")
        return self._p[0]._rational_()

    def _integer_(self):
        return _sa().ZZ(self._rational_())

    def __pow__(self, n, mod=None):
        e = _F(n)
        if e.denominator == 1:
            return super().__pow__(e.numerator, mod)
        if not isinstance(n, _F):
            raise TypeError("expected an exact rational exponent")
        # Only rationals have a canonical embedding here.
        try:
            q = self._rational_()
        except TypeError:
            raise TypeError("an embedding into RR or CC must be specified") from None
        if q < 0 and e.denominator == 2:
            from _sage_qqbar import _rational_sqrt
            if _rational_sqrt(-q) is not None:
                raise TypeError("Cannot coerce element into this number field")
        r = _sa().QQ(q) ** _sa().QQ(e)
        return self._S(r) if isinstance(r, (int, _F)) else r


# (QuotientElement has methods of its own by some of these names: a relative element has the number field's from the start)
_more()
