"""Fraction-field work loaded on first use rather than at Sage's start:
partial fraction decomposition in a univariate fraction field
(FractionFieldElement.partial_fraction_decomposition) and the hash of a
multivariate fraction (MFraction.__hash__) and its normal form (MFraction's
reduction), as Sage."""

from fractions import Fraction as _F

from _sage_frac import FractionFieldElement, _over_zz, _inverse_mod


def partial_fraction_decomposition(self):
    R = self._num.parent()
    zz = _over_zz(R)
    n, d = self._num, self._den
    if zz:
        return _pfd_zz(n, d, R)
    q, r = n.quo_rem(d)
    P = d.parent()
    parts = []
    facs = list(d.factor())
    for k, (g, e) in enumerate(facs):
        pk = g ** e
        other = P(1)
        for j, (h, m) in enumerate(facs):
            if j != k:
                other = other * h ** m
        # r/den = sum a_k / p_k with a_k = r * other^-1 mod p_k
        inv = _inverse_mod(other % pk, pk)
        a = (r * inv) % pk
        parts += _by_powers(a, g, e, lambda c, den: FractionFieldElement(c, den))
    return q, parts


def _by_powers(a, g, e, make):
    # a = sum c_i g^i: the parts c_(e-1)/g, ..., c_0/g^e (zero ones left out)
    cs = []
    for i in range(e):
        a, c = a.quo_rem(g)
        cs.append(c)
    return [make(cs[i], g ** (e - i)) for i in range(e - 1, -1, -1) if cs[i]]


def _pfd_zz(n, d, R):
    # Sage's algorithm in ZZ[x]: its division (x.quo_rem(2*x + 1) is
    # (0, x), so x/(2*x + 1) is its own part), each factor's cofactor
    # inverted modulo the factor's power, which must be possible in ZZ[x]
    # (x + 1 is 2 modulo x - 1: 1/(x^2 - 1) is "element is non-invertible"),
    # a content above 1 refused the same way
    from _sage_poly import PolynomialRing, QQ
    if d.content() != 1:
        raise ArithmeticError("element is non-invertible")
    S = PolynomialRing(QQ, R.variable_name(), _internal=True)
    q, r = n.quo_rem(d)
    F = d.factor()
    facs = list(F)
    # (the factorization's unit, -1 for a negative leading coefficient,
    # moves to the numerator)
    u = d.leading_coefficient()
    for g, e in facs:
        u = u // (g.leading_coefficient() ** e)
    if u == -1:
        r = -r
    parts = []
    for k, (g, e) in enumerate(facs):
        pk = g ** e
        other = R(1)
        for j, (h, m) in enumerate(facs):
            if j != k:
                other = other * h ** m
        inv = _inverse_mod(S(other) % S(pk), S(pk))
        if any(_F(c).denominator != 1 for c in inv._c):
            raise ArithmeticError("element is non-invertible")
        a = (r * R(inv)) % pk
        parts += _by_powers(a, g, e, lambda c, den: FractionFieldElement(c, den))
    return q, parts


def _hash_terms(f):
    """The coefficients of a polynomial in one or more variables by monomial, the variables sorted by name."""
    if type(f).__name__ == "MPolynomial":
        names, out = f._ring._names, f._ring._dom._out
        return {tuple(sorted((names[i], e) for i, e in enumerate(m) if e)): out(c) for m, c in f._d.items()}
    n = f.parent()._name
    return {((n, i),) if i else (): c for i, c in enumerate(f._c) if c}


def _ratio_hash(v):
    """The hash of a coefficient over a nonconstant denominator: of a number by its first digits, as equal fractions
    over RR, monic or not, differ in the last ones, and the equal one over QQ is not rounded."""
    if hasattr(v, "_is_rational") and v._is_rational():
        v = v._c[0]
    elif type(v).__name__.startswith("IntegerMod"):
        # (a residue as its integer 0, ..., n - 1: x/y over ZZ and over GF(5) are equal)
        v = int(v)
    elif type(v).__name__ == "FiniteFieldElement" and v.is_in_prime_field():
        v = int(v._c[0])
    elif type(v).__name__ == "Expression" and v.is_numeric():
        # (x/y over ZZ and over SR are equal here)
        from _sage_expr import _py_number
        v = _py_number(v._s) if v._s.startswith("n") else complex(v)
    if isinstance(v, (int, _F)) or type(v).__name__ in ("Integer", "Rational"):
        try:
            v = float(_F(v))
        except OverflowError:
            return hash(_F(v))
    if isinstance(v, (float, complex)) or type(v).__name__ in ("RealNumber", "RealNumberMP", "RealDoubleElement", "ComplexNumberMP", "ComplexDoubleElement"):
        v = complex(v)
        return hash("%.10e %.10e" % (v.real + 0.0, v.imag + 0.0))
    return hash(v)


def fraction_hash(n, d):
    """One hash for equal fractions, whatever ring (one or more variables, ZZ, QQ or RR) and whatever unit n and d,
    which have no common factor, carry: both are divided by the coefficient of the denominator's last monomial."""
    from _sage_poly import poly_hash
    a, b = _hash_terms(n), _hash_terms(d)
    c = b[max(b, key=lambda m: (sum(e for _, e in m), m))]
    if c != 1:
        if isinstance(c, (int, _F)) or type(c).__name__ in ("Integer", "Rational"):
            c = _F(c)
        try:
            a, b = ({m: v / c for m, v in t.items()} for t in (a, b))
        except (TypeError, ArithmeticError, NotImplementedError):
            # (coefficients that cannot be divided: units may differ, the monomials do not)
            return hash((frozenset(a), frozenset(b)))
    if list(b) == [()]:
        # (as Sage: hash(F(x)) == hash(x))
        return hash(n) if c == 1 else poly_hash(a)
    return hash(tuple(frozenset((m, _ratio_hash(v)) for m, v in t.items()) for t in (a, b)))


def mfraction_hash(self):
    return fraction_hash(self._num, self._den)


def mfraction_reduce(num, den):
    from _sage_mpoly import MPolynomial, _sa, _gcd_shown, _exact_div
    # as Sage: the gcd cancelled (over ZZ with its content, over a
    # field without constants: 3*x/(6*x*y) is 3/(6*y) in
    # Frac(QQ[x, y]), 1/(2*y) in Frac(ZZ[x, y])), and a unit
    # denominator moved up (x*y/(-y) is -x); no other constant
    # normalized
    R = num._ring
    dom = R._dom
    zz = R._base is _sa().ZZ
    g = _gcd_shown(num, den)
    if (g != 1) if zz else not g.is_constant():
        num, den = _exact_div(num, g), _exact_div(den, g)
    if den.is_constant():
        c = den._leading()[1]
        if not zz or c == -1:
            il = dom._inv(c)
            num = MPolynomial(R, {e: dom._mul(v, il) for e, v in num._d.items()})
            den = R.one()
    return num, den


def _approximate_meet(a, b):
    """The fraction a and b (a fraction, a polynomial or a number), one of them over a real or complex field, in
    the fractions over the field where their coefficients meet, a zero too; None if they don't."""
    from _sage_mpoly import _sa
    p, q = a._num, b._num if isinstance(b, FractionFieldElement) else b
    for x, y in ((p, q), (q, p)):
        # (polynomials over SR beside a fraction over ZZ or QQ)
        if type(x).__name__ == "_TowerPolynomial" and x.parent()._symbolic and type(y).__name__ == "Polynomial" and isinstance(b, FractionFieldElement):
            F = x.parent().fraction_field()
            return (F(a), F(b)) if x.parent().variable_name() == y.parent().variable_name() else None
    inexact = type(p).__name__ == "PolynomialInexact"
    if not inexact and (type(p).__name__ != "Polynomial" or type(q).__name__ != "PolynomialInexact"):
        return None
    try:
        m = p._operands(q, False) if inexact else q._operands(p, True)
    except (TypeError, ValueError, NotImplementedError):
        return None
    if m is None:
        return None
    P = m[0].parent()
    if q is b and type(q).__name__ == "PolynomialInexact":
        # (a polynomial over RDF beside a fraction over a RealField(p) goes to RR, as in Sage; a fraction doesn't)
        sa = _sa()
        B = {sa.RDF: sa.RR, sa.CDF: sa.CC}.get(P.base_ring())
        if B is not None and inexact and p.parent().base_ring() not in (sa.RDF, sa.CDF):
            P = B[P.variable_name()]
    into = lambda f: f if f._num.parent() is P else FractionFieldElement(P(f._num.list()), P(f._den.list()), False)
    return into(a), into(b) if isinstance(b, FractionFieldElement) else FractionFieldElement(m[1] if m[1].parent() is P else P(m[1].list()), P(1), False)
