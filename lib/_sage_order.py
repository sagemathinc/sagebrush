"""Pairwise order in a common coefficient ring or real embedding.

rewritten from public sources: printed Sage 10.10 answers, Python Data
model §§3.2.2 and 3.3.1, IEEE 754 §5.11.
"""
import operator
import _parents as model


def unsupported(a, b, op):
    """Decline foreign Python objects and diagnose incompatible parents."""
    if b is None:
        return op(1, 0)
    if model._is_a(b, model._POLYNOMIALS):
        from _sage_ff import Polynomial_ff
        if isinstance(b, Polynomial_ff) and model._characteristic(b):
            return incompatible(a, b, op)
        return NotImplemented
    if isinstance(model.parent_of(b), type) and type(b) not in (int, float, complex):
        return NotImplemented
    return incompatible(a, b, op)


def incompatible(a, b, op):
    if op in (operator.eq, operator.ne):
        return op is operator.ne
    raise TypeError("unsupported operand parent(s) for %s: '%s' and '%s'" %
                    (model.SIGNS[op], model.parent_of(a), model.parent_of(b)))


def refuse(what, a, b):
    raise NotImplementedError("No certified rule for %s on %s and %s" %
                              (what, model.parent_of(a), model.parent_of(b)))


def field_pair(a, b):
    """Return two elements in a common real field, or None on incompatibility."""
    from _sage_nf import _real_order
    from _sage_nf_more import _algebraic, _embedded_image
    A, B = a._K, b._K
    if A is B or A == B:
        if not _real_order(A):
            refuse("real order", a, b)
        return a, b
    if not (_real_order(A) and _real_order(B)):
        return None
    if A._embedding_key[0] == B._embedding_key[0] == "AlgebraicReal":
        return _algebraic(a), _algebraic(b)
    v = _embedded_image(b, A)
    if v is not None:
        return a, v
    v = _embedded_image(a, B)
    if v is not None:
        return v, b
    if sorted((A._n, B._n)) in ([2, 2], [2, 3]):
        return None
    refuse("embedding identification", a, b)


def field_order(a, b, op):
    """Order at the chosen real place. Preserve quadratic reflected dispatch.

    EXAMPLES::

        sage: q = QQ['q'].gen()
        sage: a = NumberField(q^2 - 3, 'a', embedding=-AA(3).sqrt()).gen()
        sage: a < 0, -a <= AA(3).sqrt()
        (True, True)
    """
    from _sage_nf import NumberFieldElement, _real_order, _inexact_number, _is_algebraic
    if isinstance(b, NumberFieldElement):
        pair = field_pair(a, b)
        if pair is None:
            if a._K._n != 2 and b._K._n == 2:
                reverse = {operator.lt: operator.gt, operator.le: operator.ge,
                           operator.gt: operator.lt, operator.ge: operator.le}
                return incompatible(b, a, reverse[op])
            return incompatible(a, b, op)
        u, v = pair
        if isinstance(u, NumberFieldElement):
            return op(u._compare(v), 0)
        return op(u, v)
    if not model.is_exact_number(b) and not _inexact_number(b):
        return unsupported(a, b, op)
    if not _real_order(a._K):
        if _is_algebraic(b) and not model._has_embedding(a._K):
            return incompatible(a, b, op)
        refuse("real order", a, b)
    if _is_algebraic(b):
        from _sage_nf_more import _algebraic
        return op(_algebraic(a), b)
    if _inexact_number(b):
        return model.complex_order(a, b, op)
    return op(a._compare(b), 0)


def polynomial_pair(a, b, op):
    """Lift constants and reduce both polynomials before reading degrees."""
    from _sage_mpoly import _common_base
    from _sage_rpoly import PolynomialInexact
    from _sage_nf import NumberField_absolute
    from _sage_ff import Polynomial_ff
    from _sage_poly import Polynomial
    P, Q = model.parent_of(a), model.parent_of(b)
    poly = model._is_a(b, model._POLYNOMIALS)
    if model._is_a(b, model._SEVERAL):
        return NotImplemented
    if isinstance(b, model.FactorizationOrder):
        return NotImplemented
    if isinstance(Q, type) and not isinstance(b, (int, float, complex, model._Fraction)):
        return NotImplemented
    if getattr(P, "_symbolic", False) or getattr(Q, "_symbolic", False):
        if P is not Q:
            refuse("mixed symbolic comparison", a, b)
    try:
        if model._is_a(a, model._TOWER):
            return a._pair(b)
        if model._is_a(b, model._TOWER):
            return b._pair(a)[::-1]
        if poly and P.variable_name() != Q.variable_name():
            raise TypeError
        if isinstance(a, PolynomialInexact) and isinstance(b, (Polynomial, PolynomialInexact, int, model._Fraction, float, complex)):
            pair = a._operands(b, False)
            if pair is not None:
                return pair
        if isinstance(b, PolynomialInexact) and isinstance(a, Polynomial):
            return b._operands(a, True)
        if isinstance(a, Polynomial_ff) and (isinstance(b, (Polynomial, Polynomial_ff, int)) or model._characteristic(b)):
            x, y = a._pair(b, "==")
            if y is not None:
                return x, y
        if isinstance(b, Polynomial_ff) and isinstance(a, Polynomial):
            x, y = b._pair(a, "==")
            if y is not None:
                return y, x
        A, B = a.base_ring(), b.base_ring() if poly else Q
        C = _common_base(A, B)
        if C is None:
            raise TypeError
        R = P if C is A else Q if poly and C is B else C[P.variable_name()]

        def lift(v, base, scalar):
            if model.parent_of(v) is R:
                return v
            coeffs = [v] if scalar else v.list()
            if isinstance(base, NumberField_absolute) and base is not C:
                from _sage_nf_more import _algebraic, _embedded_image
                if isinstance(C, NumberField_absolute):
                    coeffs = [_embedded_image(t, C) for t in coeffs]
                    if any(t is None for t in coeffs):
                        refuse("coefficient embedding", a, b)
                else:
                    coeffs = [_algebraic(t) for t in coeffs]
            return R(coeffs)
        return lift(a, A, False), lift(b, B, not poly)
    except (TypeError, ValueError):
        incompatible(a, b, op)
        return None
    except NotImplementedError:
        refuse("polynomial coercion", a, b)
