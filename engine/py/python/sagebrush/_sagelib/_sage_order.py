"""Pairwise order in a common coefficient ring or real embedding.

rewritten from public sources: printed Sage 10.10 answers, Python Data
model §§3.2.2 and 3.3.1, IEEE 754 §5.11.
"""
import operator
import _parents as model


def unsupported(a, b, op):
    """Decline foreign Python objects and diagnose incompatible parents."""
    if type(b).__name__ == "Expression":
        return symbolic(a, b, op)
    if b is None:
        return op(1, 0)
    if model._is_a(b, model._INTERVAL):
        if model._is_a(a, model._NUMBER_FIELD):
            from _sage_nf_more import _algebraic, _nf_real
            from _sage_nf_numeric import interval_place
            if not interval_place(a._K):
                return incompatible(a, b, op)
            if not model._has_embedding(a._K) or _nf_real(a._K):
                return op(b._comparison_interval(a), b)
            a = _algebraic(a)
        elif type(a).__name__ != "AlgebraicNumber":
            return NotImplemented
        re = b.parent()(a.real())
        if re._lo == re._hi == b._lo == b._hi:
            return op(a.imag(), 0)
        return op(re, b) if re != b else False
    if model._is_a(a, model._ALGEBRAIC) and (model._is_a(b, model._SERIES) or model._is_a(b, model._FRACTIONS)):
        return NotImplemented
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


def symbolic(a, b, op):
    """Preserve both sides of a symbolic relation, also for operator.lt etc."""
    symbol = {operator.eq: "==", operator.ne: "!="}.get(op, model.SIGNS.get(op))
    return b._rel(symbol, a, left=True)


_relations = {symbol: op for op, symbol in model.SIGNS.items()}
_relations.update({"==": operator.eq, "!=": operator.ne})


def expression_order(x, y, symbol, left):
    """Numeric exceptions to constructing a symbolic relation."""
    op = _relations[symbol]

    def compare(a, b):
        return op(b, a) if left else op(a, b)

    if type(y).__name__ == "Expression":
        if getattr(x, "_gaussian", False) and getattr(y, "_gaussian", False):
            return compare(x._gaussian_value()._c, y._gaussian_value()._c)
        if x._s.startswith("z") and x._s == y._s:
            from _sage_expr import I
            if x is I or y is I:
                return compare(0, 0)
        return None

    if x._s.startswith(("g", "h", "w")):
        if isinstance(y, (int, model._Fraction)) or model._is_real(y):
            return None
        if model._is_a(y, model._ALGEBRAIC):
            from _sage_expr_atoms import _AlgebraicRelation
            return _AlgebraicRelation(x, y, symbol, left)

        return None if y is None else compare(x.pyobject(), y)

    field = model._is_a(y, model._NUMBER_FIELD)
    if x._s[:1] == "R" or x._s in ("c+", "c-"):
        if (x._s in ("c+", "c-") and not getattr(x, "_sr_infinity", False)
                and (isinstance(y, (int, model._Fraction)) or model._is_real(y) and model._finite(y))):
            return compare(1 if x._s == "c+" else -1, 0)
        if x._s in ("c+", "c-") and not getattr(x, "_sr_infinity", False) and model._is_real(y):
            # (RR(oo) == oo is True, and NaN is on neither side)
            return compare(float("inf") if x._s == "c+" else float("-inf"), float(y))
        if x._s in ("c+", "c-") and not getattr(x, "_sr_infinity", False) and model._is_a(y, model._INTERVAL):
            # (an interval with an infinite end is that infinity, the upper end first)
            inf = float("inf")
            return compare(inf if x._s == "c+" else -inf, inf if y._hi == inf else -inf if y._lo == -inf else 0)
        if field or model._is_a(y, model._ALGEBRAIC):
            if field and not model._has_embedding(y._K):
                return incompatible(x, y, op)
            if x._s.startswith("R"):
                return op is operator.ne
            from _sage_nf_more import _nf_real
            if not getattr(x, "_sr_infinity", False) and (
                    _nf_real(y._K) if field else type(y).__name__ == "AlgebraicReal"):
                return compare(1 if x._s == "c+" else -1, 0)
        return None

    fraction = type(y).__name__ == "FractionFieldElement"
    if not getattr(x, "_gaussian", False) and (not x._s.startswith("z") or field or fraction
            or isinstance(y, (int, model._Fraction)) or model._is_real(y)):
        return None
    if fraction and y._num.base_ring() in (model._ZZ[0], model._parent_QQ()):
        if x._s.startswith("z"):
            return incompatible(x, y, op)
        return compare(x.pyobject(), y)
    if op in (operator.eq, operator.ne) and model._is_a(
            y, (("_sage_matrix", "Matrix"), ("_sage_ffmat", "FFMatrix"))):
        return NotImplemented
    z = x._gaussian_value()
    if type(y) is complex and op in model.SIGNS:
        raise TypeError("Python complex numbers have no order")
    if field and y._K._n == 2 and model._has_embedding(y._K):
        from _sage_nf_more import _quadratic_parts
        a, b, d = _quadratic_parts(y)
        if d == -1:
            return compare(tuple(z._c), (a, b))
    return compare(z, y)


def embedded_sign(number, expr):
    """Sign of a real embedded image minus a real symbolic constant."""
    from _sage_expr import _call
    from _sage_real import _cmp_dyadic, _EXACT_BITS
    value = number._coerce(expr)
    if value is not None and value._is_real():
        return number._cmp(value)
    bits = 64
    while bits <= _EXACT_BITS:
        box = _call("enclose_ball", expr._s, str(bits), "proof")
        if box[0] != "retry":
            if len(box) != 8 or int(box[4], 16) or int(box[6], 16):
                break
            mid, _, radius = number._ball(bits // 3)
            lo, hi = mid - radius, mid + radius
            if _cmp_dyadic(int(box[0], 16), int(box[1]), hi.numerator, 0, hi.denominator) > 0:
                return -1
            if _cmp_dyadic(int(box[2], 16), int(box[3]), lo.numerator, 0, lo.denominator) < 0:
                return 1
        bits *= 2
    raise NotImplementedError("Cannot separate these real constants. Give an exact algebraic value instead.")


def field_pair(a, b):
    """Two exact images in a common parent, or None for incompatible fields."""
    from _sage_nf import _cyclo_order, _cyclo_maps
    from _sage_nf_more import _algebraic, _changed, _embedded_image
    A, B = a._K, b._K
    if A is B or A == B:
        return a, b
    if A._embedding_key == ("rational", 0):
        return B(a), b
    if B._embedding_key == ("rational", 0):
        return a, A(b)
    if not model._has_embedding(A) or not model._has_embedding(B):
        c = _changed(a, B)
        if c is not None:
            return c, b
        if B._into_field is not None and B._into_field[0] is A:
            return a, A(b)
        return None
    if _cyclo_order(A) and _cyclo_order(B):
        from _sage_nf_more import _cyclo_pushout
        if _cyclo_maps(B, A):
            return a, A.coerce(b)
        return _cyclo_pushout(a, b)
    if (A._embedding_key and B._embedding_key and
            A._embedding_key[0] == B._embedding_key[0] == "AlgebraicReal"):
        return _algebraic(a), _algebraic(b)
    for x, y in ((a, b), (b, a)):
        S, T = x._K, y._K
        if T._n % S._n:
            continue
        v = _embedded_image(x, T)
        if v is None and T._n > 2 and not _cyclo_order(T):
            # The fast coefficient map does not cover general extensions.
            # Certify an existing field map on the primitive element.
            try:
                g = S.gen()
                for phi in S.embeddings(T):
                    if _algebraic(phi(g)) == _algebraic(g):
                        v = phi(x)
                        break
            except (TypeError, ValueError, NotImplementedError):
                pass
        if v is not None:
            return (v, y) if x is a else (y, v)
    return None


def _apart(a, b):
    """Whether enclosures prove that the elements a and b of two embedded fields are different numbers::

        sage: QuadraticField(1009).gen() == CyclotomicField(1009).gen(), QuadraticField(5).gen() == CyclotomicField(5)(QuadraticField(5).gen())
        (False, True)
    """
    from _sage_nf_more import _algebraic
    (p, q, d), (u, v, e) = _algebraic(a)._ball(20), _algebraic(b)._ball(20)
    return max(abs(p - u), abs(q - v)) > d + e


def field_order(a, b, op):
    """Order at a common place, preserving quadratic reflected dispatch."""
    from _sage_nf import NumberField_absolute, NumberFieldElement, _cyclotomic_coordinates, _inexact_number, _is_algebraic, _is_expression
    from _sage_nf_more import _algebraic
    if isinstance(b, NumberFieldElement):
        if op in (operator.eq, operator.ne) and not (type(a._K) is type(b._K) is NumberField_absolute):
            # Magma mode's fields have no embedding: the same root of unity in
            # two cyclotomic fields is one number, else only rationals meet.
            if hasattr(a._K, "_cyclotomic_order") and hasattr(b._K, "_cyclotomic_order"):
                return op(_cyclotomic_coordinates(a), _cyclotomic_coordinates(b))
            if a._is_rational() and b._is_rational():
                return op(a._c[0], b._c[0])
            return op is operator.ne
        if (a._K is not b._K and a._is_rational() and b._is_rational()
                and model._has_embedding(a._K) and model._has_embedding(b._K)):
            return op(a._c[0], b._c[0])
        if op in (operator.eq, operator.ne):
            from _sage_nf import _cyclo_order, _cyclo_maps
            m, n = _cyclo_order(a._K), _cyclo_order(b._K)
            if m and n and not (_cyclo_maps(a._K, b._K) or _cyclo_maps(b._K, a._K)):
                # Compare in the intersection without building the compositum.
                if not (model._has_embedding(a._K) and model._has_embedding(b._K)):
                    return incompatible(a, b, op)
                from _sage_nf_more import _cyclo_normalized
                return op(_cyclo_normalized(a), _cyclo_normalized(b))
            if not (m and n) and model._has_embedding(a._K) and model._has_embedding(b._K) and _apart(a, b):
                return op is operator.ne
        pair = field_pair(a, b)
        if pair is None:
            if model._has_embedding(a._K) and model._has_embedding(b._K):
                u, v = _algebraic(a), _algebraic(b)
                if op in (operator.eq, operator.ne) or u._is_real() and v._is_real():
                    return op(u, v)
            if a._K._n != 2 and b._K._n == 2 and op in model.SIGNS:
                reverse = {operator.lt: operator.gt, operator.le: operator.ge,
                           operator.gt: operator.lt, operator.ge: operator.le}
                return incompatible(b, a, reverse[op])
            return incompatible(a, b, op)
        u, v = pair
        if isinstance(u, NumberFieldElement):
            if op in (operator.eq, operator.ne):
                return op(u._c, v._c)
            return op(u._compare(v), 0)
        return op(u, v)
    if _is_expression(b) or _is_algebraic(b) or _inexact_number(b):
        if not model._has_embedding(a._K):
            return incompatible(a, b, op)
        if _is_expression(b):
            return symbolic(a, b, op)
        if _is_algebraic(b):
            image = _algebraic(a)
            if type(b).__name__ == "AlgebraicReal" and not image._is_real():
                return incompatible(a, b, op)
            return op(image, b)
        return model.complex_order(a, b, op)
    if not model.is_exact_number(b):
        return unsupported(a, b, op)
    return op(a._compare(b), 0)


def mixed_polynomial(a, b, op):
    """Keep exact coefficients alongside the represented floating values."""
    from _sage_ff import _inexact
    from _sage_rpoly import PolynomialInexact
    from sage_all import AA, QQbar, QQ, ZZ, CDF, RDF
    A = a.base_ring()
    if type(b) in (float, complex) and (A in (AA, QQbar, QQ, ZZ) or model._has_embedding(A)):
        b = CDF(b) if type(b) is complex else RDF(b)
    if A in (AA, QQbar) or model._has_embedding(A) or A in (QQ, ZZ):
        if _inexact(b):
            return op(1, 0) if a.degree() > 0 else op(a[0], b)
    if isinstance(a, PolynomialInexact) and model._is_a(b, model._ALGEBRAIC):
        return op(1, 0) if a.degree() > 0 else op(a[0], b)
    if not model._is_a(b, model._POLYNOMIALS) or a.variable_name() != b.variable_name():
        return None
    if not (A in (AA, QQbar) and isinstance(b, PolynomialInexact)
            or b.base_ring() in (AA, QQbar) and isinstance(a, PolynomialInexact)):
        return None
    return coefficient_order(a, b, op)


def coefficient_order(a, b, op):
    m, n = max(0, a.degree()), max(0, b.degree())
    if m != n:
        return op(m, n)
    for i in range(int(m), -1, -1):
        x, y = a[i], b[i]
        if not model._same_value(x, y):
            return op(x, y)
    return op(0, 0)


def polynomial_pair(a, b, op):
    """Lift constants and reduce both polynomials before reading degrees."""
    from _sage_mpoly import _common_base
    from _sage_rpoly import PolynomialInexact
    from _sage_nf import NumberField_absolute
    from _sage_ff import Polynomial_ff
    from _sage_poly import Polynomial
    if type(b) is bool:
        b = int(b)
    P, Q = model.parent_of(a), model.parent_of(b)
    if type(b).__name__ == "Polynomial_padic":
        pair = b._common(a)
        if pair is None:
            incompatible(a, b, op)
            return None
        return pair[::-1]
    poly = model._is_a(b, model._POLYNOMIALS)
    if isinstance(b, model.FactorizationOrder):
        return NotImplemented
    if isinstance(Q, type) and not isinstance(b, (int, float, complex, model._Fraction)):
        return NotImplemented
    A, B = a.base_ring(), b.base_ring() if poly else Q
    for field, base in ((A, B), (B, A)):
        if isinstance(field, NumberField_absolute) and not model._has_embedding(field):
            if base != field and (base not in (model._ZZ[0], model._parent_QQ())
                                  or field._options != NumberField_absolute._options
                                  or hasattr(field, "_cyclotomic_order")):
                incompatible(a, b, op)
                return None
    try:
        if model._is_a(a, model._TOWER):
            return a._pair(b)
        if model._is_a(b, model._TOWER):
            return b._pair(a)[::-1]
        if poly and P.variable_name() != Q.variable_name():
            raise TypeError
        if isinstance(a, PolynomialInexact) and (isinstance(b, (Polynomial, PolynomialInexact, int, model._Fraction, float, complex))
                                                 or type(b).__name__ in ("RealNumberMP", "_RealLiteralMP", "ComplexNumberMP", "ComplexDoubleElement")):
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
        if isinstance(A, NumberField_absolute) and isinstance(B, NumberField_absolute) and A != B:
            if field_pair(A.gen(), B.gen()) is None:
                raise TypeError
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
                        raise TypeError
                else:
                    coeffs = [_algebraic(t) for t in coeffs]
            return R(coeffs)
        return lift(a, A, False), lift(b, B, not poly)
    except (TypeError, ValueError):
        incompatible(a, b, op)
        return None
    except NotImplementedError:
        raise NotImplementedError("Cannot compare polynomials over %s and %s. Convert both to one coefficient ring first." % (A, B)) from None


def _algebraic_roots(f, alg):
    """Filter conjugate roots of the norm by exact synthetic division."""
    from sage_all import QQ, PolynomialRing
    cs = [alg.QQbar(c) for c in f.list()]
    if not any(cs[1:-1]):
        if not cs[0]:
            return [(cs[0], f.degree())]
        return [(r, 1) for r in (-cs[0] / cs[-1]).nth_root(f.degree(), all=True)]
    gen = next(c._gen for c in cs if c._gen is not None)
    if any(c._gen is not None and c._gen is not gen for c in cs):
        raise NotImplementedError("Cannot factor polynomials whose coefficients use different algebraic generators. Express the coefficients in one number field first.")
    y, t = PolynomialRing(QQ, "y,t").gens()
    def evaluate(row):
        v = y.parent()(0)
        for a in reversed(row):
            v = v * y + QQ(a)
        return v
    F = sum(evaluate(c._c) * t ** i for i, c in enumerate(cs))
    norm = F.resultant(evaluate(gen.g), y).univariate_polynomial()
    roots = []
    for r, _ in norm.roots(alg.QQbar):
        m = 0
        while len(cs) > 1:
            q = [cs[-1]]
            for a in reversed(cs[1:-1]):
                q.append(a + r * q[-1])
            if cs[0] + r * q[-1]:
                break
            cs = q[::-1]
            m += 1
        if m:
            roots.append((r, m))
    return roots


def split_polynomial(f, real):
    """Factor represented Gaussian rationals via exact algebraic roots."""
    from _sage_poly import PolyFactorization
    import _sage_qqbar as alg
    R, K = f.parent(), f.base_ring()
    if not f:
        raise ArithmeticError("factorization of 0 is not defined")
    unit = f.leading_coefficient()
    if f.degree() == 0:
        return PolyFactorization([], unit, field=True)
    if f.degree() == 1 and model._is_a(unit, model._ALGEBRAIC):
        return PolyFactorization([(R([f[0] / unit, 1]), 1)], unit, field=True)

    def exact(x):
        if hasattr(x, "exact_rational"):
            return x.exact_rational()
        return model._Fraction(float(x))

    if model._is_a(unit, model._ALGEBRAIC):
        if real and f.degree() == 2:
            b, c = f[1] / unit, f[0] / unit
            delta = b ** 2 - 4 * c
            if delta < 0:
                return PolyFactorization([(R([c, b, 1]), 1)], unit, field=True)
            if not delta:
                return PolyFactorization([(R([b / 2, 1]), 2)], unit, field=True)
            d = delta.sqrt()
            return PolyFactorization([(R([(b - d) / 2, 1]), 1), (R([(b + d) / 2, 1]), 1)], unit, field=True)
        parts = [alg._rational_parts(c) for c in f.list()]
        if None in parts:
            roots = _algebraic_roots(f, alg)
        else:
            re, im = zip(*parts)
            roots = alg._polynomial_roots(list(re), alg.QQbar, list(im))
    else:
        re = [exact(c.real()) for c in f.list()]
        im = [] if real else [exact(c.imag()) for c in f.list()]
        roots = alg._polynomial_roots(re, alg.QQbar, im)
    items = []
    for z, m in roots:
        if real and not z._is_real():
            if z.imag() < 0:
                continue
            cs = [z.real() ** 2 + z.imag() ** 2, -2 * z.real(), 1]
        else:
            cs = [-z.real() if real else -z, 1]
        items.append((R([K(c) for c in cs]), m))
    if sum(h.degree() * m for h, m in items) != f.degree():
        raise ArithmeticError("could not certify a complete set of roots")
    if model._is_a(unit, model._ALGEBRAIC):
        return PolyFactorization(items, unit, field=True)
    # (over real and complex numbers by degree, then the coefficients from the highest down, whatever the exponents)
    items.sort(key=lambda t: (t[0].degree(), [(exact(c),) if real else (exact(c.real()), exact(c.imag())) for c in reversed(t[0].list())]))
    return PolyFactorization(items, unit, field=True, by_exponent=True)
