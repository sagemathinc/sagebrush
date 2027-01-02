"""Fraction fields of univariate polynomial rings over a field or ZZ, as in
Sage: (x^3 + 1)/(x^2 - 17), in lowest terms with a monic denominator (over
ZZ: the gcd and the content cancelled, the signs kept); arithmetic,
evaluation, derivatives and partial fractions.  The polynomials only need
gcd, quo_rem (or //), arithmetic and leading_coefficient."""

from fractions import Fraction as _F
import math as _math
import sys as _sys


def _sa():
    import sage_all
    return sage_all


_FIELDS = {}


def FractionField_(R):
    """The fraction field of the polynomial ring R (cached).

    EXAMPLES::

        sage: from _sage_frac import FractionField_  # sagebrush only
        sage: FractionField_(GF(3)['t'])  # sagebrush only
        Fraction Field of Univariate Polynomial Ring in t over Finite Field of size 3
    """
    k = id(R)
    if k not in _FIELDS:
        if R.base_ring() is R:
            # (a ring over itself, QQ or GF(p), isn't a polynomial ring: its own fraction field is not this)
            raise TypeError("%r is not a polynomial ring" % (R,))
        if not _over_domain(R):
            raise TypeError("the fraction field of %r is not defined: its coefficients are not an integral domain" % (R,))
        _FIELDS[k] = _FractionField(R)
    return _FIELDS[k]


import _parents
from _parents import _is_expression, _ring_characteristic, ParentMethods as _ParentMethods, fraction_member as _fraction_member, polynomial_member as _polynomial_member, _layer  # Sage's generic parent methods (defaults)
class _FractionField(_ParentMethods):
    """The field of fractions of a univariate polynomial ring.

    EXAMPLES::

        sage: R.<x> = QQ[]; R.fraction_field()
        Fraction Field of Univariate Polynomial Ring in x over Rational Field
        sage: p = GF(7)['x'].gen()
        sage: R(p), p in R, R.fraction_field().gen() == p
        (x, False, False)
        sage: t = ZZ['x'].gen(); (7/t)*p
        0
    """

    def __init__(self, R):
        self._R = R

    def __repr__(self):
        return "Fraction Field of %r" % (self._R,)

    def __contains__(self, x):
        """Whether x equals an element of the field.

        EXAMPLES::

            sage: F = ZZ['x'].fraction_field(); x = QQ['x'].gen()
            sage: x/2 in F, 1/x in F, QQ['y'].gen() in F, 1/2 in ZZ['x']
            (True, True, False, False)
        """
        return _fraction_member(self, x)

    def __eq__(self, o):
        return isinstance(o, _FractionField) and o._R == self._R

    def __hash__(self):
        return hash(("Frac", repr(self._R)))

    def __getitem__(self, names):
        """The polynomial ring over this ring, and with double brackets the power series ring.

        EXAMPLES::

            sage: Frac(QQ['x'])[['y']]
            Power Series Ring in y over Fraction Field of Univariate Polynomial Ring in x over Rational Field
        """
        import _sage_poly
        return _sage_poly._bracket_ring(self, names)

    def __call__(self, num, den=None):
        """num/den as an element of the field.

        EXAMPLES::

            sage: R.<x> = QQ[]; F = R.fraction_field(); F(x, x^2)
            1/x
            sage: y, w = SR.var('x, w'); F(y - 1/y), F(x)*w, F(1/x) == w
            ((x^2 - 1)/x, w*x, (1/x) == w)
            sage: F(w)
            Traceback (most recent call last):
            ...
            TypeError: w is not a variable of Univariate Polynomial Ring in x over Rational Field
            sage: F(3)*w  # sagebrush only (Sage reads w in F, and refuses it)
            3*w
            sage: F('x(x+1)'), F('2x/3'), F('1/(x+1)'), Frac(GF(5)['x'])('1/2*x')
            (x + 1, 2/3*x, 1/(x + 1), 3*x)
        """
        R = self._R
        if den is not None and hasattr(den, "_num") and hasattr(den, "_den") and not hasattr(num, "_num"):
            den = R(den)  # (a polynomial, as F(x + 1) is; Sage refuses F(1, 1/x))
        if den is not None and hasattr(num, "_num") and hasattr(num, "_den"):
            return self(num) / self(den)
        if type(R).__name__ == "_SeriesPolynomialRing":
            return R.fraction(num) if den is None else R.fraction(num) / R.fraction(den)
        if den is None and type(num).__name__ == "Series":
            return self._series(num)
        if isinstance(num, FractionFieldElement) and den is None:
            if num._num.parent() == R:
                return num
            c = _number_in(num)
            if c is not None:
                return self._quotient(c, R(1))  # (1.5*y/y of RR['z']['y'])
            # from another fraction field: numerator and denominator
            # converted, and a denominator that vanishes refused (QQ(t)'s
            # 1/5 was returned unchanged by GF(5)(t), the systematic
            # review's R2-EXT-F9)
            f = self._quotient(num._num, R(1)), self._quotient(num._den, R(1))
            if not f[1]:
                raise ZeroDivisionError("the denominator of %r is zero in %r" % (num, self))
            if type(f[1]._num).__name__ == "PolynomialInexact":
                # (numerator and denominator are rounded and nothing is divided, as Sage's: a monic denominator
                # rounds again, and RR(x)'s 1/(3*x - 5) then had a number at its pole)
                return FractionFieldElement(f[0]._num, f[1]._num)
            return f[0] / f[1]
        if den is None and hasattr(num, "_num") and hasattr(num, "_den"):
            # (a fraction in several variables, of which it has this one)
            n, d = self(num._num), self(num._den)
            return FractionFieldElement(n._num, d._num) if d and type(d._num).__name__ == "PolynomialInexact" else n / d
        if den is None and type(num).__name__ == "MPolynomial":
            from _sage_poly import _mpoly_coeffs
            # (over ZZ by QQ[x], whose denominators are cleared: x/2)
            P = _sa().PolynomialRing(_sa().QQ, str(R.variable_name())) if _over_zz(R) and not num._ring.characteristic() else R
            return self._quotient(P(_mpoly_coeffs(num, str(R.variable_name()))), R(1))
        if den is None and _over_zz(R) and (isinstance(num, _F) or type(num).__name__ == "Rational"):
            # (F(1/2) is 1/2 in Frac(ZZ[x]))
            q = _F(num)
            return FractionFieldElement(R(q.numerator), R(q.denominator))
        if type(num) is str and den is None:
            try:
                return self._quotient(R(num), R(1))
            except (TypeError, ValueError, SyntaxError):
                import re
                if re.search(r"[\d)]\s*\(", num) or type(R).__name__ == "_SeriesPolynomialRing":
                    raise
                if "//" in num or "%" in num:
                    raise SyntaxError("unable to convert %r: no // and %% in the string of a fraction" % (num,)) from None
                # (what isn't in the ring is read in the field, where a value is a function: as Sage's x(x + 1), and
                # 1/2*x over GF(5))
                from _sage_ff import _eval_str
                names, B = {}, R.base_ring()
                while not getattr(R, "_symbolic", False) and hasattr(B, "variable_names") and hasattr(B, "gens"):
                    names = {**dict(zip(B.variable_names(), [self(R(g)) for g in B.gens()])), **names}
                    B = B.base_ring()
                r = _eval_str(num, R.variable_name(), self(R.gen()), self, names, fractions=True)
                if r is None or isinstance(r, (list, tuple, dict, set)):
                    raise
                return self(r)
        if type(num).__name__ == "Expression" and den is None and R.base_ring() is not _sa().SR:
            # (by the ring's own conversion, where it is a polynomial: 1.5*t, t == 1; else as a quotient)
            try:
                n = R(num)
            except (TypeError, ValueError, ArithmeticError):
                from _sage_expr import _ring_fraction
                return FractionFieldElement(*_ring_fraction(R, num))
            return self._quotient(n, R(1))
        return self._quotient(num, R(1) if den is None else den)

    def _series(self, s):
        """The power or Laurent series s in this field.

        One with an error term becomes a fraction that agrees with it to its
        precision: the terms up to the constant one exactly, and x*N/C for the
        others, C of least degree (_least_recurrence), as Sage's.

        EXAMPLES::

            sage: F = QQ['x'].fraction_field(); G = GF(7)['x'].fraction_field()
            sage: u = LaurentSeriesRing(QQ, 'u').gen(); F(u + 1/u), G(u/2)
            ((x^2 + 1)/x, 4*x)
            sage: F(1 + u + u^2 + u^3 + O(u^4)), F(u^2 + O(u^3)), F(1/u + 2 + O(u^5)), G(u + u^3 + O(u^4))
            (-1/(x - 1), x^2, (2*x + 1)/x, 6*x/(x^2 + 6))

        Coefficients that have no map into the field's are refused, except in
        a series that is constant up to its precision::

            sage: v, w = PowerSeriesRing(RR, 'v').gen(), PowerSeriesRing(GF(5), 'w').gen()
            sage: G(1 + O(w^3)), F(v)
            (1, x)
            sage: for f in (lambda: F(1/v), lambda: F(v + O(v^4)), lambda: G(w + O(w^4))):
            ....:     try: print(f())
            ....:     except TypeError: print("TypeError")
            TypeError
            TypeError
            TypeError
        """
        R, B, v, prec = self._R, s._R._base, s._v, s._prec
        cs = list(s._c)
        while cs and not cs[0]:
            cs, v = cs[1:], v + 1
        while cs and not cs[-1]:
            cs.pop()
        if type(R).__name__ not in ("PolynomialRing_", "PolynomialRing_ff_", "PolynomialRing_nf_"):
            if prec is not None and (len(cs) > 1 or cs and v):
                raise TypeError("unable to convert %r to an element of %r" % (s, self))
            return self._quotient(s, R(1))
        refused = TypeError("unable to convert %r to an element of %r" % (s, self))
        kind, K, S = type(B).__name__, R.base_ring(), _sa()
        ext, algebraic, number_field = type(K).__name__ == "FiniteField_ext", K is S.AA or K is S.QQbar, kind.startswith("NumberField") or kind == "Order"
        if kind.startswith("pAdic") and (ext or algebraic) or number_field and ext:
            raise refused
        if not cs:
            return self(0)
        constant = v == 0 and len(cs) == 1
        if constant and (B == R or B == self):
            return self(cs[0])
        if constant or v >= 0 and prec is None:
            if B == R or B == self or kind == "SeriesRing_":
                raise refused
            from _sage_poly import _series_list
            from _sage_series import Series, PowerSeriesRing
            try:
                return self._quotient(R(_series_list(Series(PowerSeriesRing(B, s._R._name), v, cs, None), R)), R(1))
            except ValueError:
                if algebraic:
                    raise
                raise refused from None
        # (the coefficient rings Sage takes here)
        p, q = K.characteristic(), _ring_characteristic(B)
        base = B.base_ring() if kind.startswith("PolynomialRing_") else None
        exact = B is S.ZZ or B is S.QQ
        if K is S.ZZ:
            fits = exact or number_field
        elif K is S.QQ:
            fits = exact or number_field or base is S.ZZ
        elif p and not ext:
            fits = B is K or exact or number_field or base is S.ZZ
        elif ext:
            own = str(getattr(B, "_name", "")) == str(R.variable_name())
            fits = B is K or q == p and B.is_field() and not base and kind != "FiniteField_ext" and kind != "_FractionField" or exact or (
                base is S.ZZ or q == p and base is not None and not type(base).__name__ == "FiniteField_ext" and p > 2) and own
        else:
            r = B._R if kind == "_FractionField" else B if base is not None else None
            fits = (exact or number_field or r is not None and str(r.variable_name()) == str(R.variable_name()) and (
                r.base_ring() is S.QQ or r is B and base is S.ZZ) or algebraic and (B is S.AA or B is K))
        if not fits and p == 2 and kind == "IntegerModRing_" and q % 2 == 0:
            fits = True
        if not fits:
            raise refused
        P = S.QQ[str(R.variable_name())] if K is S.ZZ else R
        # (c.f. 1/u over ZZ['x'], whose coefficient is a fraction)
        from _sage_poly import _constant_value
        cs = P(cs).list() if base is None and kind != "_FractionField" else [P([_constant_value(c)])[0] for c in cs]
        cs += [P.base_ring()(0)] * (len(s._c) - len(cs))
        if prec is None:
            return self._quotient(P(cs), P([0] * -v + [1]))
        import _sage_rpoly
        _sage_rpoly._admit(prec, "Converting a series of precision %d to a fraction" % prec)
        at = lambda i: cs[i - v] if v <= i < v + len(cs) else P.base_ring()(0)
        low = min(v, 0)
        N, C = _least_recurrence(P.base_ring(), [at(i) for i in range(1, prec)])
        N, C = P([0] + N), P(C)
        head = P([at(i) for i in range(low, 1)])
        return self._quotient(head * C + P([0] * -low + [1]) * N, P([0] * -low + [1]) * C)

    def _quotient(self, num, den):
        """num/den in this field: over ZZ, polynomials with rational coefficients have the denominators cleared."""
        R = self._R
        k = 1
        if _over_zz(R):
            for p in (num, den):
                if hasattr(p, "coefficients") and hasattr(p, "base_ring") and repr(p.base_ring()) == "Rational Field":
                    k *= _math.lcm(*[_F(c).denominator for c in p.coefficients()])
        num, den = (p if _is_poly(p, R) else R(p) for p in (num * k if k != 1 else num, den * k if k != 1 else den))
        return FractionFieldElement(num, den)

    def ring(self):
        """The polynomial ring.

        EXAMPLES::

            sage: QQ['x'].fraction_field().ring()
            Univariate Polynomial Ring in x over Rational Field
        """
        return self._R

    def ngens(self):
        """Number of generators.

        EXAMPLES::

            sage: Frac(QQ['x']).ngens()
            1
        """
        return self._R.ngens()

    def characteristic(self):
        """Characteristic of the coefficient ring.

        EXAMPLES::

            sage: Frac(GF(5)['x']).characteristic()
            5
        """
        return self._R.characteristic()

    def variable_names(self):
        """Its ring's variable names.

        EXAMPLES::

            sage: QQ['x'].fraction_field().variable_names()
            ('x',)
        """
        return self._R.variable_names()

    def base_ring(self):
        """The base field.

        EXAMPLES::

            sage: QQ['x'].fraction_field().base_ring()
            Rational Field
        """
        return self._R.base_ring()

    def gen(self, i=0):
        """The variable.

        EXAMPLES::

            sage: QQ['x'].fraction_field().gen()
            x
        """
        if i != 0:
            raise IndexError("the field has one generator")
        return self(self._R.gen())

    def is_field(self, proof=True):
        """True.

        EXAMPLES::

            sage: QQ['x'].fraction_field().is_field()
            True
        """
        return True


def _least_recurrence(K, s):
    """(N, C), lists over the field K with C[0] = 1 and N/C = s[0] + s[1]*x + ...
    to the length of s, the linear recurrence of least order that s satisfies
    (Berlekamp's and Massey's algorithm; a first nonzero term after zeros
    leaves C = 1).

    EXAMPLES::

        sage: from _sage_frac import _least_recurrence
        sage: _least_recurrence(QQ, [QQ(c) for c in (1, 1, 2, 3, 5, 8)]), _least_recurrence(QQ, [QQ(0), QQ(0), QQ(4)])
        (([1, 0], [1, -1, -1]), ([0, 0, 4], [1]))
    """
    C, B, L, m, b = [K(1)], [K(1)], 0, 1, K(1)
    for i in range(len(s)):
        d = s[i]
        for j in range(1, min(L, len(C) - 1) + 1):
            d = d + C[j] * s[i - j]
        if not d:
            m += 1
        elif not L:
            L, b, m = i + 1, d, 1
        else:
            T, q = C[:], d / b
            C = C + [K(0)] * (len(B) + m - len(C))
            for j, y in enumerate(B):
                C[j + m] = C[j + m] - q * y
            if 2 * L <= i:
                L, B, b, m = i + 1 - L, T, d, 1
            else:
                m += 1
    N = []
    for i in range(L):
        d = K(0)
        for j in range(min(i, len(C) - 1) + 1):
            d = d + C[j] * s[i - j]
        N.append(d)
    return N, C


def _is_poly(x, R):
    try:
        return x.parent() == R
    except AttributeError:
        return False


def _finite_polynomial(R, x):
    """A finite-coefficient polynomial facing a ZZ or QQ polynomial ring."""
    ff = _sys.modules.get("_sage_ff")
    if ff is None or not isinstance(x, ff.Polynomial_ff):
        return False
    from _sage_poly import PolynomialRing_
    return isinstance(R, PolynomialRing_) and ff._is_ff_base(x.base_ring())


def _compatible(R, p):
    # Coefficients map *from* ZZ, never from QQ. An explicit lift of p
    # can also rename the variable, which a coercion cannot do.
    return _over_zz(R) and R.variable_name() == p.parent().variable_name()


# (polynomials in one variable over ZZ and QQ, a finite field or Z/n, a number field)
_UNIVARIATE = ("Polynomial", "Polynomial_ff", "Polynomial_nf")


def _tower(x):
    """Whether x is made of polynomials over a polynomial ring (_sage_tower),
    which have their own coercion."""
    if isinstance(x, FractionFieldElement):
        x = x._num
    elif isinstance(x, QuotientElement):
        x = x._p
    return type(x).__name__ in ("_TowerPolynomial", "_SeriesPolynomial")


def _over_series(a, b):
    """Whether the fraction a and b meet in fractions of polynomials over a ring of series."""
    n, m = a._num, getattr(b, "_num", b)
    kinds = type(n).__name__, type(m).__name__
    if "_SeriesPolynomial" in kinds:
        return n.parent() is not getattr(m, "_ring", None) or m is b
    if kinds == ("_TowerPolynomial", "Series"):
        import _sage_series_poly
        return _sage_series_poly.meets(n, m)
    return False


def _inexact_ring(x):
    """The field of the real or complex number x (RDF or CDF for a Python one), None for anything else."""
    if isinstance(x, (float, complex)) or type(x).__name__ in ("RealNumberMP", "ComplexNumberMP", "ComplexDoubleElement"):
        return x.parent() if hasattr(x, "parent") else _sa().CDF if isinstance(x, complex) else _sa().RDF
    return None


def _approximate_meet(a, b):
    """The fraction a and b (a fraction, a polynomial or a number), one of them over a real or complex field, in
    the fractions over the field where their coefficients meet, a zero too; None if they don't."""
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


def _pair(a, b, op, reverse=False):
    """a (a fraction or an element of a quotient) and b in their common parent, for the operator op: _common_pair, and over a
    real or complex field where one of the two is.
    """
    t = _common_pair(a, b, op, reverse)
    return t if op == "==" or type(a) is not FractionFieldElement or t[0] is a and t[1] is b else _over_reals(t, a, b)


def _over_reals(t, a, b):
    """The pair t for the operands a and b of + - * /: where one of the two is over a real or complex field and t is
    not, t over that field, since a rounded number must not come out as an exact one.

    EXAMPLES::

        sage: y = QQ['x']['y'].gen(); z = QQ['x,z']['y'].gen(); a = RR['y,z'].gen(0); b = RR['x,y'].gen(0)
        sage: 1/y + 0.1*a, (0.7*a)/(1/y), 0.1*b*(1/z), 1/z/(0.1*b + 0.7)
        ((0.100000000000000*y^2 + 1.00000000000000)/y, 0.700000000000000*y^2, 0.100000000000000*x/y, 1.00000000000000/((0.100000000000000*x + 0.700000000000000)*y))
    """
    from _sage_mpoly import _common_base, _ring_kind
    if len(t) != 2 or t[1] is None or not any(map(_tower, t)):
        return t
    fields = [k for k in map(_numbers_of, (a, b)) if _ring_kind(k) in ("real", "complex")]
    here = [_numbers_of(v) for v in t]
    if not fields or any(k is None or _ring_kind(k) in ("real", "complex") or getattr(k, "_symbolic_ring", False) or _ring_characteristic(k) for k in here):
        return t
    from _sage_tower import ring
    v = t[0] if _tower(t[0]) else t[1]
    R = getattr(v, "_num", v)._ring
    try:
        C = _common_base(here[0], fields[0])
    except NotImplementedError:
        return t  # (intervals, p-adic numbers)
    A = R._inner.change_ring(C)
    T = ring(A.fraction_field() if R._field else A, R._name)
    one = FractionFieldElement(T(1), T(1), False)
    s = [_converted(one, v) for v in t]
    if None in s:
        raise TypeError("no arithmetic of %s and %s: the quotient over %s is not available" % (a.parent(), b.parent(), C))
    return s[0][1], s[1][1]


def _numbers_of(f):
    """The ring of the numbers in f, a polynomial, a fraction or a number; None for anything else.

    EXAMPLES::

        sage: from _sage_frac import _numbers_of
        sage: _numbers_of(1/QQ['x']['y,z'].gen(0)), _numbers_of(RR['x']['y'].gen()), _numbers_of('x')
        (Rational Field, Real Field with 53 bits of precision, None)
    """
    from _sage_mpoly import _nested, _number_parent, _univariate_ring
    p = f._num if _is_fraction_(f) else f
    kind = type(p).__name__
    if kind not in ("_TowerPolynomial", "MPolynomial", "Polynomial", "PolynomialInexact", "Polynomial_nf", "Polynomial_ff"):
        return _number_parent(p)
    B = (_univariate_ring(p) if kind.startswith("Polynomial") else p._ring).base_ring()
    while _nested(B):
        B = _nested(B)[0].base_ring()
    return B


def _common_pair(a, b, op, reverse=False):
    """_paired, and for a fraction and polynomials or fractions that no rule there has a ring for, _by_names.

    EXAMPLES::

        sage: t = QQ['s']['x'].gen(); y = QQ['x,y'].gen(1); 1/t + y, y/(1/t), (1/t)/(1/y) == y/t
        (y + 1/x, x*y, True)
    """
    if type(a) is FractionFieldElement:
        if type(b) is FractionFieldElement and b._num.parent() is a._num.parent():
            return a, b
        if op != "==" and _tower(a) | _tower(b):
            t = _real_meet(b, a) if reverse else _real_meet(a, b)
            if t:
                return (t[1], t[0]) if reverse else t
        try:
            t = _paired(a, b, op, reverse)
        except (TypeError, ValueError, NotImplementedError) as e:
            t = None if isinstance(e, NotImplementedError) else _met(a, b, op, reverse)
            t = t or _converted(a, b)
            t = t or _rounded_names(a, b, op, reverse)
            if t is None:
                if op == "==":
                    return a, None
                raise
            return t
        if op != "==" and _tower(a) and type(b).__name__ in ("MPolynomial", "MFraction") and t[1] is not None and _fewer_bits(t[0], b):
            return _converted(a, b) or t  # (1/y over RealField(100) beside x of RR['x,y']: over RR)
        if op == "==" and _apart(a._num, getattr(b, "_num", b)):
            return _converted(a, b) or _converted(b, a) or (a, None)
        if t[0] is not a and _tower(t[0]) and _sys.modules["_sage_mpoly"]._twice(t[0]) or t[1] is None and (reverse or op == "==" or type(b) is FractionFieldElement):
            return _met(a, b, op, reverse) or t[1] is None and _converted(a, b) or t
        if t[1] is b and op != "==" and type(b) is FractionFieldElement:
            return _nested_meet(a, b, op, reverse) or t
        return t
    return _paired(a, b, op, reverse)


def _nested_meet(a, b, op, reverse=False):
    """The fractions a and b of two rings, one of them nested, in the field where their denominators meet; None for others,
    and where nothing is to be done: two fractions that aren't 0 meet when they are multiplied.

    The rings decide, not the values: with real or complex coefficients a fraction goes by the names of the variables to
    the field of the other one, if that has them all and its numbers have a place there.  With a 0 the numbers may also
    meet in a third field.

    EXAMPLES::

        sage: x = RR['z']['x'].gen(); y = CC['x,z']['y'].gen(); f = 1/x + 0/y; f, f.parent()
        (1.00000000000000/x, Fraction Field of Univariate Polynomial Ring in y over Multivariate Polynomial Ring in x, z over Complex Field with 53 bits of precision)
        sage: f == 1/x, f - 1/x, 1/x + 1/y, (1/x)/(1/y)
        (True, 0, (y + x)/(x*y), y/x)
        sage: (1/RealField(100)['x,y']['z'].gen()*(0/CC['x']['y'].gen())).parent().base_ring().base_ring()
        Complex Field with 53 bits of precision
        sage: (0/Frac(RR['x'])['y'].gen() + 1/QQ['x'].gen()).parent()
        Fraction Field of Univariate Polynomial Ring in y over Fraction Field of Univariate Polynomial Ring in x over Real Field with 53 bits of precision
    """
    kind = _sys.modules["_sage_mpoly"]._ring_kind
    rounded = lambda v: kind(_numbers_of(v)) in ("real", "complex")
    nested = [v for v in (a, b) if type(v._num).__name__ == "_TowerPolynomial"]
    zero, inexact = not (a and b), rounded(a) or rounded(b)
    if not nested or not (inexact if zero else _tower(a) and _tower(b)):
        return None
    f = nested[0]
    g = b if f is a else a
    try:
        n, m = f._den._pair(g._den, op)
        if not zero or type(n) is not type(m):
            return None
        one = n.parent().one()
        t = FractionFieldElement(f._num * one, n, False), FractionFieldElement(g._num * one, m, False)
    except NotImplementedError:
        return None
    except TypeError:
        t = _rounded_names(a, b, op, reverse)
        if t or not inexact:
            return t
        # (in the field of the one whose ring has all the variables)
        f = max(nested, key=lambda v: len(v._num.parent()._inner.variable_names()))
        t = _converted(f, b if f is a else a)
        if t is None and zero:
            raise
        if t is None or not zero and (t[0] is not f or not rounded(f)):
            return None  # (the multiplication says that they don't meet)
    return t if f is a else t[::-1]


def _rounded_names(a, b, op, reverse=False):
    """_met for + - * / of a fraction a and b with rounded coefficients, where no other rule has a ring for them; else None.

    EXAMPLES::

        sage: x = QQ['t']['x'].gen(); y = QQ['x']['y'].gen(); f = 1/y*(0.5/x); f, f.parent()
        (0.500000000000000/(x*y), Fraction Field of Multivariate Polynomial Ring in t, x, y over Real Field with 53 bits of precision)
        sage: (0.5/x)/(1/y), 1/y - 0.5/x
        (0.500000000000000*y/x, (x - 0.500000000000000*y)/(x*y))
    """
    if op == "==" or type(b).__name__ not in ("FractionFieldElement", "MFraction", "MPolynomial"):
        return None
    from _sage_frac_more import _by_names
    try:
        t = _by_names(b, a, True) if reverse else _by_names(a, b, True)
    except (NotImplementedError, ArithmeticError):
        return None  # (a gcd of rounded denominators)
    return t and (t[1], t[0]) if reverse else t


def _apart(p, q):
    """Whether p and q are nested polynomials in one variable and each one's coefficient ring has a variable that the
    other's hasn't.

    EXAMPLES::

        sage: y = QQ['x,z']['y'].gen(); Y = RR['z,w']['y'].gen(); z = Y.parent()('z'); 1/y == 1/Y, 1/y*z == z/Y, 1/Y == 1/y*z
        (True, True, False)
    """
    if type(p).__name__ != "_TowerPolynomial" or type(q).__name__ != "_TowerPolynomial":
        return False
    R, S = p._ring, q._ring
    if R._name != S._name or R._symbolic or S._symbolic:
        return False
    a, b = set(R._inner.variable_names()), set(S._inner.variable_names())
    return not (a <= b or b <= a)


def _doubled(f):
    """Whether f has a variable of its ring whose name one of the coefficients' has too.

    EXAMPLES::

        sage: from _sage_frac import _doubled
        sage: R = QQ['x,z']['y,z']; y, z = R.gens(); _doubled(z), _doubled(y/z), _doubled(y), _doubled(R(R.base_ring().gen(1)))
        (True, True, False, False)
    """
    p = _sys.modules["_sage_mpoly"]
    f = (f._num, f._den) if type(f).__name__ == "MFraction" else (f,)
    if type(f[0]).__name__ != "MPolynomial":
        return False
    R = f[0]._ring
    q, inner = p._nested(R._base), set()
    while q:
        inner.update(p._own_names(q[0]))
        q = p._nested(q[0].base_ring())
    at = [i for i, n in enumerate(R._names) if n in inner]
    return any(e[i] for g in f for e in g._d for i in at)


def _cancels(a, b):
    """Whether a - b is 0: how == compares two of which neither ring has the other. False where they have no common one.
    Where the difference is not available here, == isn't either.

    EXAMPLES::

        sage: y = QQ['x,z']['y'].gen(); Y = Frac(QQ['z,w'])['y'].gen(); 1/y + Y - Y == 1/y, 1/y == Y, 1/y == 1/QQ['s']['y'].gen()
        (True, False, False)
    """
    if type(b).__name__ not in _MEET:
        return False
    refused = None
    for u, v in (a, b), (b, a):
        try:
            return not u - v
        except (TypeError, ValueError):
            pass
        except NotImplementedError as e:
            refused = e
    if refused:
        raise refused
    return False


def _converted(a, b):
    """The fraction a of nested polynomials and b, a polynomial or fraction in some of a's variables, both in a's
    field, by the names of the variables; None where b has another variable, or a coefficient that a's numbers don't
    have. For rings of which none has all the variables in one order.

    EXAMPLES::

        sage: y = QQ['x,z']['y'].gen(); x = QQ['y,x'].gen(1); z = QQ['y,z'].gen(1); 1/y + z, 1/y + x, 1/y*x*y == x
        ((z*y + 1)/y, (x*y + 1)/y, True)
        sage: w = RR['z,w']['y']('z'); 1/y*w, w*(1/y), 1/y*w == w*(1/y)
        (z/y, z/y, True)
        sage: f = 1/RealField(100)['x']['y'].gen()*CC['t']['x'](1/3); f, f.parent().base_ring()  # sagebrush only
        (0.333333333333333/y, Univariate Polynomial Ring in x over Complex Field with 53 bits of precision)
        sage: 1/y + QQ['y,t'].gen(1)
        Traceback (most recent call last):
        ...
        TypeError: unsupported operand parent(s): 'Univariate Polynomial Ring in y over Multivariate Polynomial Ring in x, z over Rational Field' and 'Multivariate Polynomial Ring in y, t over Rational Field'
    """
    if not _tower(a) or a._num.parent()._symbolic or type(b).__name__ not in _MEET and type(b).__name__ != "PolynomialInexact":
        return None
    from _sage_frac_more import _merge_names
    from _sage_mpoly import _is_fraction, _kind, _name_order, _own_names, _ring_kind, _univariate_ring
    from _sage_tower import ring as ring_over
    T = a._num.parent()
    A, names = T._inner, (*T._inner.variable_names(), T._name)
    B, QQ = A.base_ring(), _sa().QQ
    place = {n: i for i, n in enumerate(names)}
    if b.parent().characteristic() != T.characteristic() or len(place) < len(names):
        return None
    q = getattr(b, "_num", b)
    kinds = [_kind(k) for k in (B, _numbers_of(b))]
    if any(k in ("RIF", "CIF") for k in kinds) and any(k in ("real", "complex") for k in kinds):
        return None  # (an interval is no number of RR, nor the other way round; by the rings, a 0 too)
    own = _name_order(q)
    if (not set(own) <= place.keys() and [n for n in own if n in place] == [n for n in names if n in own] and _merge_names(names, own) is None
            and not _sys.modules["_parents"]._over_symbols(b.parent())):
        return None  # (by the rings, whatever the values: 2 of QQ['t'] is no element here, as its t isn't; all are in SR)
    if type(q).__name__ == "_TowerPolynomial":
        S, inner = q._ring, q._ring._inner.variable_names()
        if S._name == T._name and not place.keys() & set(inner) or S._name != T._name and S._name in place and T._name in inner:
            return None  # (QQ['x']['y'] beside QQ['s']['y'], and QQ['x']['s'] beside QQ['s']['x']: no common ring, as in Sage)

    C = _with_numbers(B, b, names, own)
    if C is not B:
        # (1/x over RealField(100) beside 1/3 of CC['t']['x']: over CC, whose numbers have 53 bits)
        try:
            A = A.change_ring(C)
            T, B = ring_over(A.fraction_field() if T._field else A, T._name), C
            a = FractionFieldElement(T(a._num), T(a._den), False)
        except (TypeError, NotImplementedError):
            return None

    def number(c):
        """The number c in B: itself, or a rational number."""
        P = getattr(c, "parent", _sa().ZZ.one().parent)()
        if P is B or P == B:
            return c
        if _ring_characteristic(B):
            if _ring_kind(P) != "mod" and P is not _sa().ZZ:
                raise TypeError("no element of %s: %s" % (B, c))
            return B(int(c))
        if _ring_kind(P) == "complex" and _ring_kind(B) != "complex":
            if c.imag():
                raise TypeError("no element of %s: %s" % (B, c))
            c = c.real()
        return B(c if _ring_kind(B) in ("real", "complex") else QQ(c))

    def ring(p):
        return p._ring if type(p).__name__ == "MPolynomial" else _univariate_ring(p)

    def terms(p):
        """{exponents of the variables in names: number}, None if a coefficient of p is a fraction."""
        if _is_fraction(p):
            if p.denominator() != 1:
                return None
            p = p.numerator()
        S = ring(p)
        if S is None:
            return {(0,) * len(names): number(p)}
        own, found = _own_names(S), {}
        for e, c in p.dict().items() if hasattr(p, "dict") else enumerate(p.list()):
            if c:
                inner = terms(c)
                if inner is None:
                    return None
                e = [(place[n], int(i)) for n, i in zip(own, e if hasattr(e, "__len__") else (e,)) if i]
                for t, k in inner.items():
                    t = list(t)
                    for n, i in e:
                        t[n] += i
                    t = tuple(t)
                    found[t] = found[t] + k if t in found else k
        return found

    def value(p):
        """p in the field of a."""
        t = terms(p)
        if t is not None:
            rows = {}
            for e, c in t.items():
                rows.setdefault(e[-1], {})[e[:-1] if len(e) > 2 or type(A).__name__ == "MPolynomialRing_" else e[0]] = c
            return FractionFieldElement(T({i: A(r) for i, r in rows.items()}), T(1), False)
        if _is_fraction(p):
            return value(p.numerator()) / value(p.denominator())
        own, r = _own_names(ring(p)), value(0)
        for e, c in p.dict().items() if hasattr(p, "dict") else enumerate(p.list()):
            m = value(c)
            for n, i in zip(own, e if hasattr(e, "__len__") else (e,)):
                if i:
                    m = m * (T.gen() if n == T._name else T(A.gens()[place[n]])) ** int(i)
            r = r + m
        return r
    try:
        return a, value(b)
    except (KeyError, TypeError, ValueError, OverflowError):
        return None  # (another variable, or a number that isn't in B)


def _fewer_bits(f, b):
    """Whether the numbers of b, a polynomial or fraction in several variables, take the fraction f to a field with fewer
    bits, or from a real field to a complex one.

    EXAMPLES::

        sage: from _sage_frac import _fewer_bits
        sage: f = 1/RealField(100)['x']['y'].gen(); [_fewer_bits(f, K['x,y'](1/3)) for K in (RR, QQ, QQbar, RealField(200))]
        [True, False, True, False]
        sage: (f + RR['x,y'](1/3)).numerator(), (f*QQbar['x,y'](1/3)).parent().base_ring()
        (0.333333333333333*y + 1.00000000000000, Univariate Polynomial Ring in x over Complex Field with 100 bits of precision)
    """
    R, B = getattr(f, "_num", f).parent(), _numbers_of(f)
    if B is None or getattr(R, "_symbolic", False) or getattr(R, "_field", False):
        return False
    names = (*R._inner.variable_names(), R._name) if hasattr(R, "_inner") else R.variable_names()
    return _with_numbers(B, b, names, getattr(b, "_num", b)._ring.variable_names()) is not B


def _with_numbers(B, b, names, own):
    """The field for the numbers of B, a real or complex field, and those of b together, where it has fewer bits than B or
    is complex and B is not; else B.  names and own are the variables over B and those of b.

    EXAMPLES::

        sage: from _sage_frac import _with_numbers
        sage: K = RealField(100); [_with_numbers(K, f, ('x', 'y'), ('x',)) for f in (RR['x'](2), CC['x'](2), QQbar['x'](2), QQ['x'](2))]
        [Real Field with 53 bits of precision, Complex Field with 53 bits of precision, Complex Field with 100 bits of precision, Real Field with 100 bits of precision]
        sage: _with_numbers(RR, RDF['x'](2), ('x', 'y'), ('x',)), _with_numbers(QQ, RR['x'](2), ('x', 'y'), ('x',))
        (Real Field with 53 bits of precision, Rational Field)
    """
    from _sage_mpoly import _common_base, _float_base, _ring_kind
    from _sage_rpoly import _info
    P = _numbers_of(b)
    if P is None or P is B or _ring_kind(B) not in ("real", "complex"):
        return B
    try:
        C = _common_base(B, P)
    except NotImplementedError:
        return B  # (intervals, p-adic numbers)
    if _ring_kind(C) not in ("real", "complex") or _info(C)[1:] == _info(B)[1:]:
        return B
    return _float_base(B, P, C, names, own)


def _real_meet(a, b):
    """The operands a and b of + - * /, a fraction or nested polynomials among them, in their common ring where one is
    over a real or complex field and one is nested, QQ['x']['y']; None for any others, which have their own rules.

    The rings alone decide, not the variables that a and b happen to have: the common field, and the coefficient
    variables of both, by their names, in the one order that both lists fix.  A TypeError where they fix none, or where
    the term orders differ.  Nothing is cancelled, and no rounded number comes out as an exact one.

    EXAMPLES::

        sage: y = QQ['x,z']['y'].gen(); x = y.parent()('x'); w = RR['z,w']['y']('w'); w*(1/y), 1/y - w, w*(x/y), x/y/w
        (w/y, (-w*y + 1.00000000000000)/y, x*w/y, x/(w*y))
        sage: (w.parent()('z')*(1/y)).parent()
        Fraction Field of Univariate Polynomial Ring in y over Multivariate Polynomial Ring in x, z, w over Real Field with 53 bits of precision
        sage: 1/y - 1/(w.parent().gen() + w), 1/y*(2*RR['y'].gen() + 0.7), 3*((0.1*w)*(1/y)) == 3*0.1*w*(1/y)
        (w/(y^2 + w*y), (2.00000000000000*y + 0.700000000000000)/y, True)
        sage: 1/y + RR['x,w']['y']('x')
        Traceback (most recent call last):
        ...
        TypeError: no common ring of Multivariate Polynomial Ring in x, z over Rational Field and Multivariate Polynomial Ring in x, w over Real Field with 53 bits of precision: their variables have no one order
        sage: 1/PolynomialRing(QQ, 'x,z', order='lex')['y'].gen()*w
        Traceback (most recent call last):
        ...
        TypeError: no common ring of Multivariate Polynomial Ring in x, z over Rational Field and Multivariate Polynomial Ring in z, w over Real Field with 53 bits of precision: their term orders differ
    """
    from _sage_mpoly import _common_base, _float_base, _ring_kind
    s, t = _shape(a), _shape(b)
    if s is None or t is None or not (s[0] or t[0]):
        return None
    real = [_ring_kind(v[2]) in ("real", "complex") for v in (s, t)]
    if not any(real):
        return None
    y = s[0] or t[0]
    if s[0] and t[0] and s[0] != t[0] or any(not v[0] and _is_fraction_(f) for v, f in ((s, a), (t, b))) and not (
            _is_fraction_(a) and _is_fraction_(b)):
        return None  # (another main variable; or a fraction in the coefficients' variables beside a polynomial, which stays one)
    if not (s[0] and t[0]) and (t if s[0] else s)[1] == (y,):
        s, t = [v if v[0] else (y, (), *v[2:]) for v in (s, t)]  # (a polynomial in y alone: over the field)
    try:
        C = _common_base(s[2], t[2])
    except NotImplementedError:
        return None
    if C is None:
        return None
    C = _float_base(s[2], t[2], C, *((*v[1], y) if v[0] else v[1] for v in (s, t)))
    R = _real_ring(s, t, C, y, _is_fraction_(a), _is_fraction_(b))
    if R is None:
        return None
    one = FractionFieldElement(R(1), R(1), False)
    out = []
    for v in (a, b):
        if getattr(getattr(v, "_num", None), "_ring", None) is R:
            out.append(v)
            continue
        if isinstance(v, _F) or type(v).__name__ == "Rational":
            v = _F(v)  # (as in Sage 1/2 is 1.0/2.0: y/(1/2) is 2.0*y)
            out.append(FractionFieldElement(R(v.numerator), R(v.denominator), False))
            continue
        v = _converted(one, v if _is_fraction_(v) or hasattr(v, "list") or hasattr(v, "dict") else R(C(v)))
        if v is None:
            return None
        out.append(v[1])
    return tuple(out)


def _is_fraction_(f):
    return type(f).__name__ in ("FractionFieldElement", "MFraction")


def _shape(f):
    """(y, names, field, coefficients' ring, whether it is a field) of a polynomial or fraction f over nested
    polynomials in y; y is None for polynomials over numbers and for numbers; None for anything else.

    EXAMPLES::

        sage: from _sage_frac import _shape
        sage: [_shape(f)[:3] for f in (1/QQ['x,z']['y'].gen(), RR['x'].gen(), 0.5)]
        [('y', ('x', 'z'), Rational Field), (None, ('x',), Real Field with 53 bits of precision), (None, (), Real Field with 53 bits of precision)]
    """
    from _sage_mpoly import _ALGEBRAIC, _nested, _number_parent, _ring_kind, _univariate_ring
    symbolic = lambda B: getattr(B, "_symbolic_ring", False)  # (SR takes any variable as a number: not matched by names)
    p = f._num if _is_fraction_(f) else f
    kind = type(p).__name__
    if kind == "_TowerPolynomial":
        R = p._ring
        A = R._inner
        if R._symbolic or R.characteristic() or _nested(A.base_ring()) or R._name in A.variable_names() or symbolic(A.base_ring()):
            return None
        return R._name, tuple(A.variable_names()), A.base_ring(), A, R._field
    if kind in ("Polynomial", "PolynomialInexact", "MPolynomial", "Polynomial_ff", "Polynomial_nf"):
        R = p._ring if kind == "MPolynomial" else _univariate_ring(p)
        if R.characteristic() or _nested(R.base_ring()) or symbolic(R.base_ring()):
            return None
        if kind[-3:] in ("_ff", "_nf") and _ring_kind(R.base_ring()) is None and type(R.base_ring()).__name__ not in _ALGEBRAIC:
            return None  # (over a field of fractions; the others are over numbers: a number field, AA, QQbar)
        return None, tuple(R.variable_names()), R.base_ring(), R, False
    P = _number_parent(p)
    return None if P is None or symbolic(P) else (None, (), P, P, False)


def _real_ring(s, t, C, y, f, g):
    """The ring of _real_meet over the field C, for the shapes s and t; None where another rule has it.  f and g say
    whether the two are fractions."""
    from _sage_frac_more import _merge_names
    from _sage_poly import PolynomialRing
    from _sage_tower import ring
    a, b = s[1], t[1]
    if y in a or y in b:
        return None  # (polynomials in x and y beside QQ['x']['y'])
    order = lambda v: v[3].term_order() if len(v[1]) > 1 else None
    S = _sa()
    doubles = {S.RR, S.RDF}, {S.CC, S.CDF}  # (each converts into the other)
    if s[0] and t[0]:
        # (a field of fractions takes the others in its variables by their names, whatever the orders are)
        for u, v, h in (s, t, f), (t, s, g):
            if h and (u[2] == C or {u[2], C} in doubles) and set(v[1]) <= set(u[1]) and not (u[4] or v[4]):
                return ring(u[3], y)
    elif len(a) > 1 and a == b and (g if s[0] else f):
        return None  # (1/x of RR['x,z']: over that ring's own fractions)
    names = _merge_names(a, b) if a and b else a or b
    if not (s[0] and t[0]) and names != (a if s[0] else b):
        names = None  # (a coefficient has no other variables)
    if names is None:
        raise TypeError("no common ring of %s and %s: their variables have no one order" % (s[3], t[3]))
    p, q = order(s), order(t)
    if p is not None and q is not None and p != q:
        raise TypeError("no common ring of %s and %s: their term orders differ" % (s[3], t[3]))
    if s[4] or t[4]:
        return None
    for v in s, t:
        if v[0] and v[1] == names and v[2] == C:
            return ring(v[3], y)
    if len(names) == 1 and not any(v[0] and type(v[3]).__name__ == "MPolynomialRing_" for v in (s, t)):
        return ring(C[names[0]], y)
    return ring(PolynomialRing(C, list(names), order=p or q or "degrevlex"), y)


_MEET = frozenset(("MPolynomial", "MFraction", "_TowerPolynomial", "FractionFieldElement", "Polynomial", "Polynomial_ff", "Polynomial_nf"))


def _met(a, b, op, reverse=False):
    """_by_names for the operands a op b (b op a when reverse), as (a, b); None if they have no common parent by it."""
    if op not in ("+", "-", "*", "/", "==") or type(a).__name__ not in _MEET or type(b).__name__ not in _MEET:
        return None
    from _sage_frac_more import _by_names
    t = _by_names(b, a) if reverse else _by_names(a, b)
    return t and (t[1], t[0]) if reverse else t


def _paired(a, b, op, reverse=False):
    """a (a fraction or an element of a quotient) and b in their common
    parent, for the operator op; (a, None) if b is nothing they can meet.
    No common parent is Sage's TypeError, except that == is then False."""
    if isinstance(a, FractionFieldElement) and _tower(a) and _sys.modules["_sage_tower"]._several(b):
        # (a vector or a list isn't a polynomial's coefficients)
        return a, None
    if isinstance(a, FractionFieldElement) and op != "==" and _tower(a) and type(b) is QuotientElement and b._S._R.base_ring() is _sa().SR:
        return a, None  # (a is a constant of the symbolic ring: the quotient's own arithmetic)
    if isinstance(a, FractionFieldElement) and _over_series(a, b):
        if type(b).__name__ == "_SeriesPolynomial" and not _tower(a):
            return a, None  # (1/x is one of its coefficients: its own arithmetic)
        try:
            return _sys.modules["_sage_series_poly"].fractions(a, b, op)
        except TypeError:
            if op == "==":
                return a, None
            raise
    if type(b) is type(a) and (b._S is a._S if isinstance(a, QuotientElement) else b._num.parent() is a._num.parent()):
        return a, b
    if isinstance(a, QuotientElement) and type(b).__name__ == "Series":
        return a, None  # (its own operators decide)
    if isinstance(a, FractionFieldElement):
        R = a._num.parent()
        if any(type(getattr(t, "_num", t)).__name__ in ("PolynomialInexact", "_TowerPolynomial") for t in (a, b)):
            p = b._num if isinstance(b, FractionFieldElement) else b
            kind = type(p).__name__
            if type(a._num).__name__ == "PolynomialInexact" and (
                    kind in _UNIVARIATE + ("PolynomialInexact",) and (p.parent().variable_name() != R.variable_name() or p.parent().characteristic())
                    or kind == "FiniteFieldElement" or kind.startswith("IntegerMod")):
                return a, None
            m = _approximate_meet(a, b)
            if m is not None:
                return m
        if type(a._num).__name__ == "Polynomial":
            F = _inexact_ring(b)
            if F is not None:
                # (a real or complex number and a fraction over ZZ or QQ meet in the fractions over its field)
                P = F[R.variable_name()]
                return (FractionFieldElement(P(a._num.list()), P(a._den.list())), FractionFieldElement(P([b]), P(1), False))
    if isinstance(a, FractionFieldElement) and type(b).__name__ in ("NumberFieldElement", "_RelativeElement", "_TowerElement"):
        R = a._num.parent()
        K, k = getattr(b, "_K", None) or b.parent(), R.base_ring()
        if k is K:
            return a, FractionFieldElement(R([b]), R(1), False)
        if (k is _sa().QQ or k is _sa().ZZ) and type(b).__name__ != "_TowerElement" and b._is_rational():
            return _meet_fraction(a, b._rational_())  # (over QQ, as Sage: K(2)/X is 2/X)
        if k is _sa().QQ or k is _sa().ZZ or type(b).__name__ in ("_RelativeElement", "_TowerElement") and k is K.base_field():
            # (an element b of K and a fraction over QQ meet in Frac(K[X]): b/X is b*(1/X))
            P = K[R.variable_name()]
            return (FractionFieldElement(P(a._num.list()), P(a._den.list())), FractionFieldElement(P([b]), P(1), False))
    if isinstance(a, FractionFieldElement) and (
            op == "/" and not reverse and type(b).__name__ in ("Polynomial", "Polynomial_ff") and not b.parent().is_integral_domain()
            or type(b).__name__ == "Series"  # (its own operators decide)
            or type(b).__name__ == "PolynomialInexact" and not _tower(a) and b.parent().variable_name() != a._num.parent().variable_name()):
        return a, None
    if op == "/" and not reverse and isinstance(a, QuotientElement) and _finite_polynomial(a._S._R, b) and not b.parent().is_integral_domain():
        raise TypeError("self must be an integral domain")
    if isinstance(a, FractionFieldElement) and _tower(a) and not isinstance(b, FractionFieldElement) and not a._num.parent()._symbolic and (
            b is not None and type(b).__name__ not in ("Expression", "str")):
        # (where the numerator and b meet: (1/x)*t is t/x for x in ZZ['t']['x'] and t in QQ['t'])
        if isinstance(b, _F) or type(b).__name__ == "Rational":
            T, q = a._num.parent(), _F(b)
            return a, FractionFieldElement(T(q.numerator), T(q.denominator))
        if type(b).__name__ == "MFraction" and b._den.is_constant():
            b = b._num if b._den == 1 else b._num / b._den.constant_coefficient()
        try:
            n, m = a._num._pair(b, op, True) if type(a._num).__name__ == "_TowerPolynomial" else a._num._pair(b, op)
        except ValueError:
            return a, None  # (an irrational algebraic number)
        except TypeError:
            if type(b).__name__ == "MFraction":
                try:  # (a and b's numerator and denominator meet: 1/x + 1/y + 1/x for x of QQ['s,t']['x'] and y over Frac(QQ['x']))
                    (n, m), (d, _), (_, q) = a._num._pair(b._num, op), a._den._pair(b._num, op), a._num._pair(b._den, op)
                    if not any(map(_doubled, (n, d, m, q))):  # (else by the names of the variables: _pair)
                        return n / d, m / q
                except TypeError:
                    pass
            if op == "==" or type(b).__name__ in ("AlgebraicReal", "AlgebraicNumber"):
                return a, None  # (its own sum with a: over ZZ['x,z'] the conversion's error is this one)
            raise
        except NotImplementedError:
            if a._num.parent().characteristic() or b.parent().characteristic():
                raise
            # (no fractions of RDF[s] here: the sum stays in a's field)
            if type(b).__name__ in ("PolynomialInexact", "_TowerPolynomial") and _sys.modules["_sage_tower"]._over_exact(a._num):
                return _beside_real(a, b, op, reverse)
            return a, a._coerce(b)
        T = n.parent()
        if type(n).__name__ == type(m).__name__ == "_TowerPolynomial" and (T._field or getattr(T._inner, "is_integral_domain", bool)()):
            return (a if T is a._num.parent() else FractionFieldElement(n, T(a._den))), FractionFieldElement(m, T(1), False)
        t = _met(a, b, op, reverse)
        if t is not None:
            return t
        if type(n).__name__ == type(m).__name__ == "_TowerPolynomial":
            if T.characteristic() != a._num.parent().characteristic():
                if op == "==":
                    return a, None
                from _sage_ff import _no_coercion
                _no_coercion(op, b, a) if reverse else _no_coercion(op, a, b)
            kind = _sys.modules["_sage_mpoly"]._ring_kind
            if kind(T._inner.base_ring()) in ("real", "complex") and kind(a._num.parent()._inner.base_ring()) not in ("real", "complex"):
                return _beside_real(a, b if type(b).__name__ == "PolynomialInexact" else m, op, reverse)
        elif type(b).__name__ in _MEET:
            # (n and m are in a ring of another kind, with a's variables and b's: not b with its variable renamed;
            # if that has two of one name, b is read in a's field)
            t, d = _sys.modules["_sage_mpoly"]._twice(n) and _converted(a, b), a._den._pair(b, op)[0]
            if not t and op == "==" and type(n.parent().base_ring()).__name__ == "PolynomialRing_padic_":
                return n, m * d  # (a domain without fractions here)
            return t or (n / d, m)
    if _tower(a) or _tower(b):
        # (a fraction and a nested polynomial: that one's own arithmetic)
        return a, None if isinstance(a, FractionFieldElement) and type(b).__name__ == "_TowerPolynomial" and not _tower(a) else a._coerce(b)
    try:
        t = _meet_fraction(a, b) if isinstance(a, FractionFieldElement) else _meet_quotient(a, b)
    except NotImplementedError:
        t = a, a._coerce(b)
    if t is None:
        return a, None
    if not t:
        if op == "==":
            return a, None
        from _sage_ff import _no_coercion
        if reverse:
            _no_coercion(op, b, a)
        _no_coercion(op, a, b)
    if op == "/" and isinstance(a, FractionFieldElement) and not (t[0] if reverse else t[1]):
        # The specialized odd prime fraction field gives no message.
        from _sage_ff import IntegerMod_int
        B = t[0]._num.parent().base_ring()
        if isinstance(B.one(), IntegerMod_int) and B.characteristic() != 2:
            raise ZeroDivisionError
    return t


def _rounded(a, b):
    """Whether the fraction a = n/d of nested polynomials is b, a real or complex number or a polynomial with such
    coefficients: n == b*d with rounded coefficients, as Sage; None where b is something else or they don't meet.

    EXAMPLES::

        sage: y = AA['x']['y'].gen(); (1.5/y)*y == 1.5, (1/y + 0.1) - 1/y != 0.1, AA(2).sqrt()*y/y == RR(2).sqrt()
        (True, False, True)
        sage: y = QQ['x']['y'].gen(); a = 1/3 + 2^-70; a*y/y == RR(1/3), y/y == 1.5, 1/y == 0.1
        (True, False, False)
    """
    from _sage_mpoly import _number_parent, _ring_kind
    R = a._num.parent()
    if type(b).__name__ == "_TowerPolynomial":
        if b.parent()._symbolic or _ring_kind(b.parent()._inner.base_ring()) not in ("real", "complex"):
            return None
    elif type(b).__name__ != "PolynomialInexact" and _ring_kind(_number_parent(b)) not in ("real", "complex"):
        return None
    try:
        n, m = a._num._pair(b, "+")
        T = n.parent()
        if type(n).__name__ != "_TowerPolynomial" or (T._name, T._inner.variable_names()) != (R._name, R._inner.variable_names()):
            return None
        return n == m * T(a._den)
    except (TypeError, ValueError, NotImplementedError):
        return None


def _beside_real(a, b, op, reverse):
    """The fraction a and b, a polynomial over a real field whose fractions are not available here (RR[x][y]), in a's
    field, with b's exact value: _pair puts both over the real field.

    EXAMPLES::

        sage: y = QQ['x']['y'].gen(); x = RR['x'].gen(); x + 1/y, 1/y*x, x*y/y == x, 1/y + RDF['x']['y'].gen()
        ((x*y + 1)/y, x/y, True, (y^2 + 1)/y)
    """
    from _sage_tower import _exact
    try:
        t = _exact(b)
    except (TypeError, ValueError):
        return a, None  # (complex coefficients)
    return _pair(a, t, op, reverse)


def _within(a, b, op):
    """(a, b) as polynomials for a fraction a over a nested ring that is a coefficient beside the nested polynomial b,
    or None: 1/x of QQ[t][x] beside y of QQ[x][y].

    EXAMPLES::

        sage: x = QQ['t']['x'].gen(); y = Frac(QQ['x'])['y'].gen(); a = 1/x; b = (x + 1)/x.parent()(QQ['t'].gen())
        sage: a + y, a*y, y - a, b + y/QQ['x'].gen(), a == y, a == y - y + 1/QQ['x'].gen()
        (y + 1/x, 1/x*y, y - 1/x, 1/x*y + (x + 1)/t, False, True)
    """
    if type(b).__name__ != "_TowerPolynomial" or type(a._num).__name__ != "_TowerPolynomial":
        return None
    R, S = a._num._ring, b._ring
    if S._symbolic and not R._symbolic and not R.characteristic():
        SR = _sa().SR
        return S([SR(a._num) / SR(a._den)]), b  # (a constant beside x of SR[x])
    if R._name == S._name or R._symbolic or S._symbolic or S._name in R._inner.variable_names() or R._name not in S._inner.variable_names():
        return None
    b, a = b._pair(a, op)
    return a, b


def _exact_meet(B, P, fields=None):
    """The common ring of the base rings B and P (None: there is none);
    NotImplementedError for an inexact one, over which there are no
    quotients here.  For fractions, which there are over a real or complex
    field too, fields says what comes from P: a "fraction", or a "number" or
    a polynomial, which meet a fraction alike."""
    from _sage_mpoly import _common_base
    C = _common_base(B, P)
    if fields and C is not None:
        from _sage_rpoly import _info, _meet_rings, _meet_scalar, is_inexact_field
        if is_inexact_field(C):
            if is_inexact_field(B) and is_inexact_field(P):
                # (where the polynomials meet: RealField(100)[x] and an element of RDF over RR)
                C = _meet_rings(B, P) if fields == "fraction" else _meet_scalar(B, _info(P), P)
                for F in (B, P) if fields == "fraction" else (B,):
                    if _info(F) == _info(C):
                        return F  # (with its rounding)
            return C
    if C is not None and C is not B and (C is _sa().SR or not getattr(C, "is_exact", getattr(getattr(C, "base_ring", bool)(), "is_exact", bool))()):
        raise NotImplementedError("fractions and quotients over %s are not available in sagebrush yet" % (C,))
    return C


def _over(p, T):
    """The polynomial p in the ring T, in the same variable over a ring that
    p's base ring maps to."""
    if p.parent() is T:
        return p
    C = T.base_ring()
    return T([C(c) for c in p.list()])


def _meet_fraction(a, b):
    """(a, b) in their common field of fractions; False if there is none,
    None if b is something else.

    EXAMPLES::

        sage: x = QQ['x'].gen(); y = GF(7)['x'].gen(); z = ZZ['x'].gen()
        sage: (z + 10)/z + 1/y
        (x + 4)/x
        sage: x/(x + 1) + 1/y
        Traceback (most recent call last):
        ...
        TypeError: unsupported operand parent(s) for +: 'Fraction Field of Univariate Polynomial Ring in x over Rational Field' and 'Fraction Field of Univariate Polynomial Ring in x over Finite Field of size 7'
        sage: 1/x == 1/y
        False

    With a real or complex number it is over that number's field::

        sage: (1/x)/RR(3), RR(3) - 1/z, 0.1*(1/x), (1/x)*CDF(0, 1)
        (0.333333333333333/x, (3.00000000000000*x - 1.00000000000000)/x, 0.100000000000000/x, I/x)
        sage: ((1/x)*RealField(100)(3)).parent()
        Fraction Field of Univariate Polynomial Ring in x over Real Field with 100 bits of precision
    """
    from _sage_poly import PolynomialRing
    from _sage_mpoly import MFraction, MPolynomial, QuotientRingElement, _number_parent, _univariate_ring
    R = a._num.parent()
    B = R.base_ring()
    if isinstance(b, (MPolynomial, MFraction)):
        return None  # (its own arithmetic)
    if isinstance(b, (QuotientElement, QuotientRingElement)):
        return False
    S = b._num.parent() if isinstance(b, FractionFieldElement) else _univariate_ring(b)
    if S is not None:
        C = _exact_meet(B, S.base_ring(), "fraction" if isinstance(b, FractionFieldElement) else "number")
        if C is None or not C.is_integral_domain() or str(S.variable_name()) != str(R.variable_name()):
            return False
        n, d = (b._num, b._den) if isinstance(b, FractionFieldElement) else (b, None)
    else:
        P = _number_parent(b)
        if P is None:
            return None
        if P is _sa().QQ:
            # QQ maps to every field that ZZ maps to, if the denominator is
            # not 0 there: F(x) + 1/2 is (2*x + 1)/2 over ZZ, x + 4 over GF(7)
            b = _F(b)
            return a, FractionFieldElement(R(b.numerator), R(b.denominator))
        C = _exact_meet(B, P, "number")
        if C is None or not C.is_integral_domain() or C is not B and C != B and _foreign_nf_operand(b, R):
            return False
        n, d = b, None
    sparse = R.is_sparse() and (S is None or S.is_sparse())
    T = R if (C is B or C == B) and sparse == R.is_sparse() else PolynomialRing(C, str(R.variable_name()), sparse=sparse)
    if T is not R:
        a = FractionFieldElement(_over(a._num, T), _over(a._den, T))
    n = _over(n, T) if S is not None else T(C(n))
    return a, FractionFieldElement(n, T(1), False) if d is None else FractionFieldElement(n, _over(d, T))


def _meet_quotient(a, b):
    """(a, b) in their common quotient ring, over the common ring of the
    coefficients; False if there is none, None if b is something else.

    EXAMPLES::

        sage: R.<x> = ZZ[]; Q.<w> = R.quotient(x^2 + 1)
        sage: w + 1/2, (w + 10)*GF(7)(1)
        (w + 1/2, w + 3)
        sage: S = GF(7)['x']; v = S.quotient(S.gen()^2 + 1, 'w').gen(); (v + w + 10).parent() is v.parent(), v == w
        (True, True)
        sage: R.<x> = QQ[]; Q.<w> = R.quotient(x^2 + 1); w + GF(7)(1)
        Traceback (most recent call last):
        ...
        TypeError: unsupported operand parent(s) for +: 'Univariate Quotient Polynomial Ring in w over Rational Field with modulus x^2 + 1' and 'Finite Field of size 7'
    """
    from _sage_poly import PolynomialRing
    from _sage_mpoly import MFraction, MPolynomial, _number_parent, _univariate_ring
    Q = a._S
    R = Q._R
    B = R.base_ring()
    if isinstance(b, QuotientElement):
        from _sage_frac_more import _meet_quotients
        return _meet_quotients(a, b)
    if isinstance(b, (FractionFieldElement, MFraction)):
        return False if type(Q) is QuotientRing_ else None  # (an element of a relative number field: b's own arithmetic)
    if isinstance(b, MPolynomial):
        # (a polynomial in the quotient's variable alone, over the common base ring)
        from _sage_poly import _mpoly_coeffs
        x = str(R.variable_name())
        C = _exact_meet(B, b._ring._base)
        try:
            b = None if C is None else PolynomialRing(C, x)(_mpoly_coeffs(b, x))
        except TypeError:
            b = None
        if b is None:
            return False
    S = _univariate_ring(b)
    if S is not None:
        P = S.base_ring()
        if isinstance(P, QuotientRing_):
            return None  # (a is a scalar of S, as in S(a) + b)
        if str(S.variable_name()) != str(R.variable_name()):
            return False
    else:
        P = _number_parent(b)
        if P is None:
            return None
        if type(Q) is QuotientRing_ and _is_absolute_nf_element(b) and b.parent() is not P:
            return False  # (an element of an order: Sage's meeting over its field, for some moduli, is not here)
    C = _exact_meet(B, P)
    if C is None or C.characteristic() == 1 and B.characteristic() != 1:
        return False
    if C is not B and C != B:
        T = PolynomialRing(C, str(R.variable_name()))
        Q = QuotientRing_(T, _over(Q._f, T), Q._name)
        a = Q(_over(a._p, T))
    return a, Q(_over(b, Q._R) if S is not None else Q._R(C(b)))


def _fraction_polynomial(R, x):
    """The polynomial of R, over a finite field, Zmod(n), ZZ, QQ or a number
    field, a fraction x converts to, as Sage: the ring x comes from decides.

    A fraction over GF(p), 2 < p < 2^15.5, converts to its own polynomial
    ring; to another only when constant, by its lift. Over the other fields,
    and over GF(p) in sparse rings and with another implementation, each
    coefficient converts, whatever the variable, never between fields
    with nothing in common::

        sage: f = GF(5)['s'].fraction_field()(GF(5)['s'].gen()); GF(5)['s'](f), Zmod(8)['s'](3*f/f)
        (s, 3)
        sage: for R in (GF(7)['s'], Zmod(8)['s'], GF(5)['t'], GF(25, 'b')['s'], QQ['s']):
        ....:     try: R(f)
        ....:     except (TypeError, ValueError) as e: print(type(e).__name__)
        TypeError
        TypeError
        ValueError
        TypeError
        TypeError
        sage: g = GF(65537)['t'].fraction_field().gen(); GF(7)['s'](g), QQ['s'](g), GF(2^17, 'c')['s'](g)
        (s, s, s)
        sage: b = GF(25, 'b')['s'].fraction_field()(3); GF(7)['s'](b), GF(7)['t'](ZZ['s'].fraction_field()(3))
        (3, 3)
        sage: GF(7)['s'](QQ['t'].fraction_field().gen()/3)
        5*s
        sage: g = RR['s'].fraction_field().gen(); QQ['s'](g/2), GF(5)['s'](2*g + 1)
        (1/2*s, 2*s + 1)
        sage: F = g.parent(); QQ['s'](F(1, 2)), ZZ['s'](F(4*g + 6)/F(2))
        (1/2, 2*s + 3)
        sage: GF(5)['s'](g/2)
        Traceback (most recent call last):
        ...
        TypeError: Attempt to coerce non-integral RealNumber to Integer
        sage: g = PolynomialRing(GF(5), 's', sparse=True).fraction_field().gen(); GF(5)['s'](g), GF(7)['s'](2*g + 1)
        (s, 2*s + 1)
        sage: K.<r> = QuadraticField(2); K['s'](SR['t'].fraction_field()(1/2)), K['s'](AA['t'].fraction_field()(AA(2).sqrt()))
        (1/2, r)
    """
    ff = _sys.modules.get("_sage_ff")
    num, den = x._num, x._den
    S, B = num.parent(), R.base_ring()
    A = S.base_ring()
    refused = TypeError("unable to convert %r to an element of %r" % (x, R))
    whole = den == 1
    prime = ff is not None and isinstance(A, ff.IntegerModRing_)
    small = prime and 2 < A.order() and A.order() ** 2 < 1 << 31 and not S._sparse and S._implementation is None
    if S is R:
        if whole:
            return num
        if den.degree() == 0 and type(A).__name__ in ("_RealField", "RealField_"):
            return num * (A(1) / den[0])
        raise ValueError("%r is not a polynomial" % (x,)) if small else refused
    dest_ext = ff is not None and isinstance(B, ff.FiniteField_ext)
    if small:
        if dest_ext or B.characteristic() == 0 and B is not _sa().ZZ:
            raise refused
        if whole and num.degree() <= 0:
            return R(num[0].lift())
        raise ValueError("%r is not a constant" % (x,)) if B is _sa().ZZ or B is A else refused
    if not whole and den.degree() == 0 and type(A).__name__ in ("_RealField", "RealField_"):
        num, whole = num * (A(1) / den[0]), True
    if not whole:
        raise refused
    kind = type(num).__name__
    if kind == "Polynomial" or A is B:
        return R(num)
    algebraic = ("_AlgebraicRealField", "_AlgebraicField")
    if num and type(B).__name__ in algebraic and (prime or kind == "PolynomialInexact"):
        raise refused
    if not dest_ext and (kind == "_TowerPolynomial" and S._symbolic or type(A).__name__ in algebraic):
        return R([B(c) for c in num.list()])
    if kind not in ("Polynomial_ff", "Polynomial_nf", "PolynomialInexact") or type(A).__name__ in ("ComplexField_", "ComplexDoubleField_"):
        raise refused
    if not num:
        return R.zero()
    if prime:
        if dest_ext and B.characteristic() != A.order() and not (B._p == 2 and B._n >= 16):
            raise refused
        return R([c.lift() for c in num.list()])
    if dest_ext:
        raise refused
    if kind == "Polynomial_ff":
        if B.characteristic() == 0 and B is not _sa().ZZ:
            raise refused
        # (the prime field's own elements are lifted, others refused: with
        # a ValueError by the field's prime field)
        T = B if B.characteristic() else ff.GF(A.characteristic())
        try:
            cs = [T(c) for c in num.list()]
        except ValueError:
            if B.characteristic():
                raise
            raise refused from None
        return R(cs)
    # (a real coefficient is a residue only as an integer: 1/2 is no 3 modulo 5)
    T = _sa().ZZ if kind == "PolynomialInexact" and B.characteristic() else _sa().QQ
    return R([T(c) for c in num.list()])


def _only_converts(o, R):
    """Whether o converts into the polynomial ring R but takes no part in R's
    arithmetic: a list or a string, None (_pair's "no common parent": 1/y - v
    was -1/y with None read as 0), and over ZZ, QQ or a number field a residue,
    a p-adic number or a polynomial over a larger ring.

    TESTS::

        sage: K.<a> = NumberField(polygen(QQ)^2 + 5); s = K['s'].gen(); K['s'](GF(5)(3))
        3
        sage: for o in (GF(5)(3), Qp(5)(2), "3"):
        ....:     try: o/s
        ....:     except TypeError: print("TypeError")
        TypeError
        TypeError
        TypeError
        sage: q = ZZ['x'].quotient(polygen(ZZ)^2 + 1, 'w'); u = QQ[['x']].gen(); q(u), q.gen() == u
        (w, False)
    """
    if o is None or isinstance(o, (list, tuple, dict, str, range)):
        return True
    ring, name = type(R).__name__, type(o).__name__
    if name == "Series":
        return ring in ("PolynomialRing_", "PolynomialRing_nf_", "PolynomialRing_ff_")
    if ring not in ("PolynomialRing_", "PolynomialRing_nf_"):
        return False
    ff = _sys.modules.get("_sage_ff")
    return (name == "pAdicCappedRelativeElement" or ff is not None and isinstance(o, ff.IntegerMod)
            or ring == "PolynomialRing_" and name in ("Polynomial_nf", "PolynomialInexact", "AlgebraicNumber", "AlgebraicReal"))


def _another_variable(o, R):
    """Whether o is a polynomial in a variable that is not the one of R, nor in a ring that R's coefficients come from:
    R(o) would read it as R's.

    EXAMPLES::

        sage: x = QQ['x'].gen(); y = SR['y'].gen(); R = QQ['x']['y']
        sage: from _sage_frac import _another_variable; _another_variable(y, SR['x']), _another_variable(x, R), _another_variable(R.gen(), R)
        (True, False, False)
    """
    from _sage_mpoly import _coerces_into, _univariate_ring
    S = _univariate_ring(o)
    if S is None or str(S.variable_name()) == str(R.variable_name()):
        return False
    if R.base_ring() is _sa().SR:
        return S.base_ring() is _sa().SR  # (y of QQ['y'] is a constant of SR)
    try:
        return not _coerces_into(S, R)
    except NotImplementedError:
        return True


def _foreign_nf_operand(o, R):
    """Whether o is another number field's element, or something nonzero over
    one (a zero series or polynomial converts, as on master), while R is over
    QQ, ZZ or a number field: its rational entries convert (K['t'](z) for a
    vector z over E), but arithmetic doesn't, as Sage and master (z / t)."""
    def nf(k):
        return type(k).__name__.startswith("NumberField")
    try:
        k = R.base_ring()
    except Exception:
        return False
    sa = _sa()
    if not (k is sa.QQ or k is sa.ZZ or nf(k)):
        return False
    import _sage_nf
    if _sage_nf._is_container(o):
        return True
    if isinstance(o, _sage_nf.NumberFieldElement):
        return o._K is not k
    try:
        kb = o.parent().base_ring()
    except Exception:
        return False
    from _sage_nfpoly import _is_zero_elt
    return kb is not k and nf(kb) and not _is_zero_elt(o)


def _over_zz(R):
    from _sage_poly import ZZ
    return getattr(R, "_base", None) is ZZ


def _atomic_num(s):
    # (a leading minus sign is fine: -1/x^2; an exponent's sign too: 1.00000000000000e-10/x)
    s = s[1:].replace("e-", "e").replace("e+", "e") if "e-" in s or "e+" in s else s[1:]
    return "+" not in s and "-" not in s


def _atomic_den(s):
    return not any(c in s[1:] for c in "+-*/")


def _plain_repr(p):
    """A fraction's numerator or denominator, its variable by the ring's own
    name.  Magma mode's polynomial rings print an unnamed variable as P.1 for
    a global P (lib/_magma.py _MPolyRingZQ), but a rational function never
    takes a global's name (Magma: ($.1 + 1)/($.1 - 1), even after
    F := Parent(f)).  In Sage mode the two names are always the same."""
    r = getattr(p, "_ring", None)
    if r is not None and hasattr(p, "_c") and hasattr(r, "_repr_name"):
        # (the name given to the variable, R<x> := ..., else $.1: Magma mode's
        # shared rings keep a given name apart from _name, variable_name())
        name = r.variable_name() if hasattr(r, "variable_name") else r._name
        if r._repr_name() != name:
            from _sage_poly import _poly_repr
            return _poly_repr(p._c, name) if p._c else "0"
    return repr(p)


# The numbers, besides int and QQ's, that may stand for an integer exponent when they equal one
_EXPONENTS = frozenset(["float", "RealNumber", "AlgebraicNumber", "NumberFieldElement", "IntegerMod", "integer", "ndarray"])


def _integer_exponent(n):
    """The int that the exponent n of a fraction equals: 4/2, 2.0, SR(2), GF(7)(2).  Never a truncated one: an
    element of QQ that isn't an integer is given back."""
    v = n
    if type(n).__name__ == "Expression":
        try:
            v = n.pyobject()
        except TypeError:
            v = None
    if isinstance(v, int):
        return int(v)
    if isinstance(v, _F) and type(v) is not _F:  # (QQ's, not Python's own)
        if v.denominator == 1:
            return int(v)
        if v is n:
            return n
    elif any(c.__name__ in _EXPONENTS for c in type(v).__mro__):
        try:
            k = int(v)
            if v == k:
                return k
        except (TypeError, ValueError, OverflowError):
            pass
    raise TypeError("the exponent %r is not an integer" % (n,))


def _residue_order(f):
    """The key of f in GF(p)(x), p an odd prime below 46341, in Sage's order: the numerator, then the monic
    denominator, each by its degree, then its residues from the constant term up.

    EXAMPLES::

        sage: x = GF(5)['x'].gen(); 1/x < 1, 1/x < x, sorted([x/(x + 1), 1/(x + 1), 2*x/x, 1/x, (x + 1)/1, 2*x/1])
        (False, True, [1/x, 1/(x + 1), 2, 2*x, x/(x + 1), x + 1])
    """
    u = 1 / f._den.leading_coefficient()
    return [(len(c), c) for c in ([int(a * u) for a in g.list()] for g in (f._num, f._den))]


class FractionFieldElement:
    """A quotient of polynomials, reduced over exact rings. The denominator
    is monic over a field. Over ZZ the gcd includes the content.

    EXAMPLES::

        sage: R.<x> = QQ[]
        sage: h = (x^3 + 1)/(x^2 - 17); h
        (x^3 + 1)/(x^2 - 17)
        sage: h.parent()
        Fraction Field of Univariate Polynomial Ring in x over Rational Field
        sage: h(3), h.numerator(), h.denominator()
        (-7/2, x^3 + 1, x^2 - 17)

    An element b of a number field K and a fraction over QQ meet in Frac(K[x])
    (Sage has b/x and vector([b, 1])*(1/x), but raises a TypeError for b*(1/x))::

        sage: K.<b> = NumberField(x^2 + 3)
        sage: b/x, b*(1/x), 1/x + b, vector([b, 1])/x
        (b/x, b/x, (b*x + 1)/x, (b/x, 1/x))
    """

    __slots__ = ("_num", "_den")

    def __init__(self, num, den, reduce=True):
        if not _over_domain(num.parent()):
            raise TypeError("self must be an integral domain")
        if not den:
            if type(num).__name__ == "Polynomial_ff":
                raise num._zero_denominator()
            raise ZeroDivisionError("fraction field element division by zero")
        # Inexact coefficients retain the supplied numerator and denominator
        # until an explicit reduce(). Never cancel near-equal factors.
        if (type(num).__name__ in ("PolynomialInexact", "_SeriesPolynomial") or
                type(num).__name__ == "_TowerPolynomial" and (num.parent()._symbolic or _rounded_ring(num.parent()))):
            reduce = False
        tower = (type(num).__name__ == "_TowerPolynomial"
                 and not (num.parent()._field or num.parent()._symbolic))
        if reduce and (tower or _over_zz(num.parent())):
            # Over ZZ or a polynomial ring, cancel content too. Do not
            # make the denominator monic: a nonunit cannot be inverted.
            g = num.gcd(den)
            if g != 1:
                num, den = num // g, den // g
            if den == -1:
                num, den = -num, -den
            elif tower and den.is_constant() and den[0].degree() == 0 and den[0].base_ring().is_field():
                k = den[0].constant_coefficient()
                if k != 1:
                    T = num.parent()
                    num, den = num * T(T._inner(1 / k)), den.parent()(1)
        elif reduce:
            num, den = self._monic_pair(num, den)
        self._num, self._den = num, den

    def factor(self):
        """Factor the reduced numerator and denominator with signed powers.

        EXAMPLES::

            sage: v = QQ['v'].gen()
            sage: (5/(v + 4)^3).factor()
            (5) * (v + 4)^-3
        """
        from _sage_poly import _FractionFactorization
        a, b = self._num.factor(), self._den.factor()
        B = self._num.base_ring()
        unit = B(a.unit() * b.unit()) if B is _sa().ZZ else B(a.unit()) / B(b.unit())
        R = self._num.parent()
        if B is _sa().ZZ and self._num.degree() == self._den.degree() == 0:
            # Both factorizations have integer primes, sorted by prime.
            # A lone unit divided by a unit lives in QQ.
            Q = _sa().QQ
            if not a or not b:
                unit = Q(unit)
            items = [(B(p), e) for p, e in a] + [(B(p), -e) for p, e in b]
            return _FractionFactorization(Q, items, unit)
        items = [(R(f), e) for f, e in a] + [(R(f), -e) for f, e in b]
        if B is _sa().ZZ and not b:
            # Division by the denominator unit promotes ZZ[w] to QQ[w].
            Q = R.change_ring(_sa().QQ)
            return _FractionFactorization(Q, items, Q(unit))
        # A product of two nonempty factorizations has a common
        # polynomial universe. A lone factorization keeps its unit.
        if a and b:
            unit = R(unit)
        elif b and B is _sa().ZZ:
            unit = self.parent()(unit)
        parent = self.parent() if b else R if a else B
        return _FractionFactorization(parent, items, unit)

    @staticmethod
    def _made(num, den, reduce=True):
        """num/den as the result of an operation: over a real or complex field, one of Laurent series, or SR, with a
        monic denominator (the common factors stay), as Sage's.  A fraction as it was written, and the value of one at a
        point, keep their denominators.

        EXAMPLES::

            sage: w = RR['w'].gen(); f = 1/(4*w); f, f*1, -f, 1/f, f^2, f + w, f*f - f
            (1.00000000000000/(4.00000000000000*w), 0.250000000000000/w, -0.250000000000000/w, 4.00000000000000*w, 0.0625000000000000/w^2, (w^2 + 0.250000000000000)/w, (-0.250000000000000*w^2 + 0.0625000000000000*w)/w^3)
            sage: t = SR['t'].gen(); T, U = SR['t,u'].gens(); f = 1/(2*t); f, f*1, f + 1, f^2, (T/U)(t, 2), (T/U)(t, 2)*1
            (1/(2*t), 1/2/t, (t + 1/2)/t, 1/4/t^2, t/2, 1/2*t)
        """
        if type(den).__name__ == "MPolynomial":
            return den.parent().fraction_field()(num, den)  # (1/t + 1/T for t of QQ['z']['t'] and T of QQ['t,w']['y'])
        if (type(den).__name__ == "PolynomialInexact" or type(den).__name__ == "_SeriesPolynomial" and den._ring._base.is_field()) and den:
            lc = den.leading_coefficient()
            if lc != 1:
                inv = 1 / lc
                num, den = num * inv, den * inv
        f = FractionFieldElement(num, den, reduce)
        if type(den).__name__ == "_TowerPolynomial" and den.parent()._symbolic:
            # (over SR as well, after what the constructor does)
            lc = f._den.leading_coefficient()
            if lc != 1:
                f._num, f._den = f._num * (1 / lc), f._den * (1 / lc)
        return f

    @staticmethod
    def _monic_pair(num, den):
        # Approximate coefficients do not admit exact gcd cancellation. Still
        # normalize the denominator over a field, including when a
        # substitution converts a rational function from ZZ[x].
        if type(num).__name__ != "Polynomial_padic":
            g = num.gcd(den)
            if g.degree() > 0:
                num, den = num // g, den // g
        elif not num:
            den = num.parent()(1)
        lc = den.leading_coefficient()
        if lc != 1 and (num.parent().base_ring() is _sa().SR or num.parent().base_ring().is_field()):
            inv = 1 / _F(lc) if isinstance(lc, (int, _F)) or type(lc).__name__ in ("Integer", "Rational") else 1 / lc
            num, den = num * inv, den * inv
        return num, den

    def reduce(self):
        """Cancel common factors and normalize the denominator in place.

        EXAMPLES::

            sage: w = RR['w'].gen(); f = (w + 3)/(w^2 - 9)
            sage: f.reduce(); f
            1.00000000000000/(w - 3.00000000000000)
            sage: y = RR['z,w']['y'].gen(); f = (y^2 - 1)/(y - 1); f.reduce(); f
            y + 1.00000000000000
            sage: X = QQ['x']['y']('x'); Y = X.parent().gen(); f = (RR(1)*X*Y^2 - Y)/(X^2*Y^2 + Y + 1); f.reduce(); f  # (no gcd: as it is)
            (x*y^2 - y)/(x^2*y^2 + y + 1.00000000000000)
        """
        if type(self._num).__name__ == "PolynomialInexact":
            # The product was rounded in the real field. Use that same
            # arithmetic for remainders, without a tolerance for near roots.
            n, d = self._num, self._den
            a, b = n, d
            while b:
                a, b = b, a._quo_rem(b)[1]
            if not n:
                d = d.parent()(1)
            elif a.degree() > 0:
                u, r = n._quo_rem(a)
                v, s = d._quo_rem(a)
                if not r and not s:
                    n, d = u, v
            lc = d.leading_coefficient()
            self._num, self._den = n / lc, d / lc
        elif type(self._num).__name__ == "_TowerPolynomial" and self._num.parent()._symbolic:
            self._num, self._den = self._monic_pair(self._num, self._den)
        elif type(self._num).__name__ == "_TowerPolynomial" and _rounded_ring(self._num.parent()):
            f = _over_number(self._num, self._den)  # (over a number: 0.5, not 1.0/2.0)
            if f is not None:
                self._num, self._den = f, self._den.parent()(1)
                return
            try:
                g = self._num.gcd(self._den)
            except NotImplementedError:
                return  # (rounded numbers without a gcd here: the fraction stays as it is, as in Sage)
            if g != 1:
                n, d = self._num // g, self._den // g
                if n * g == self._num and d * g == self._den:
                    f = _over_number(n, d)
                    self._num, self._den = (n, d) if f is None else (f, d.parent()(1))
        elif type(self._num).__name__ == "_SeriesPolynomial":
            g = self._num.gcd(self._den)
            if g != 1:
                self._num, self._den = self._num // g, self._den // g

    def numerator(self):
        """The numerator.

        EXAMPLES::

            sage: R.<x> = QQ[]; ((x + 1)/(2*x)).numerator()
            1/2*x + 1/2
        """
        return self._num

    def denominator(self):
        """The (monic) denominator.

        EXAMPLES::

            sage: R.<x> = QQ[]; ((x + 1)/(2*x)).denominator()
            x
        """
        return self._den

    __float__, __int__, __complex__ = _parents._constant_float, _parents._constant_int, _parents._constant_complex

    def parent(self):
        """The fraction field.

        EXAMPLES::

            sage: R.<x> = GF(5)[]; (1/x).parent()
            Fraction Field of Univariate Polynomial Ring in x over Finite Field of size 5
        """
        return FractionField_(self._num.parent())

    def __repr__(self):
        if self._den == 1 or not self._num:
            return _plain_repr(self._num)
        n, d = _plain_repr(self._num), _plain_repr(self._den)
        if not _atomic_num(n) or n[0] == "-" and (type(self._num).__name__ == "_SeriesPolynomial" or getattr(self._num.parent(), "_complex", False)):
            n = "(" + n + ")"
        if not _atomic_den(d) or d[0] == "-" and type(self._den).__name__ == "_SeriesPolynomial":
            d = "(" + d + ")"
        return n + "/" + d

    __str__ = __repr__

    def _latex_(self):
        from sage_all import latex
        if self._den == 1 or not self._num:
            return str(latex(self._num))
        return "\\frac{%s}{%s}" % (latex(self._num), latex(self._den))

    def _symbolic_(self):
        sa = _sa()
        K = self._num.base_ring()
        if K not in (sa.ZZ, sa.QQ) and not (type(K).__name__.startswith("NumberField") and _sys.modules["_sage_nf"]._nf_embedded(K)):
            raise TypeError("unable to convert fraction field element to the Symbolic Ring")
        return sa.SR(self._num) / sa.SR(self._den)

    def _coerce(self, o):
        if isinstance(o, FractionFieldElement):
            return o
        R = self._num.parent()
        if type(o).__name__ == "Expression" and R.base_ring() is not _sa().SR:
            return None  # (symbolic: the expression takes the fraction)
        from _sage_poly import Polynomial, QQ
        if _over_zz(R) and isinstance(o, Polynomial) and o._ring._base is QQ:
            # a polynomial over QQ: the sum is in Frac(QQ[x]), as Sage
            return FractionFieldElement(o, o._ring(1), False)
        if _over_zz(R) and (isinstance(o, _F) or type(o).__name__ == "Rational"):
            # a rational number in Frac(ZZ[x]): F(x) + 1/2 is (2*x + 1)/2
            q = _F(o)
            return FractionFieldElement(R(q.numerator), R(q.denominator), False)
        if _only_converts(o, R) or _foreign_nf_operand(o, R) or _is_expression(o) and R.base_ring() is not _sa().SR:
            # (a symbolic o is no element of R, whose conversion would read any one symbol as the variable: the
            # two meet in SR, or nowhere; over SR it is a constant)
            return None
        if _another_variable(o, R):
            return None
        if isinstance(o, (list, tuple, dict, str)) or type(o).__name__ in ("FFVector", "Matrix", "FFMatrix"):
            # (R([1, 2]) converts a list to a polynomial; arithmetic does not: a vector or matrix
            # multiplies its entries itself)
            return None
        try:
            return FractionFieldElement(R(o), R(1), False)
        except (TypeError, ValueError, ArithmeticError):
            return None

    def __add__(self, o):
        t = _within(self, o, "+")
        if t:
            return t[0] + t[1]
        self, o = _pair(self, o, "+")
        if type(o) is not FractionFieldElement:
            return NotImplemented if o is None else self + o
        if not o or not self:
            # (a fraction plus zero is itself, as it was written, 1/(3*x) + 0 too)
            return self if self else o
        return FractionFieldElement._made(self._num * o._den + o._num * self._den, self._den * o._den)

    def __radd__(self, o):
        self, o = _pair(self, o, "+", True)
        return NotImplemented if o is None else self.__add__(o)

    def is_zero(self):
        """Whether it is 0.

        EXAMPLES::

            sage: x = QQ['x'].gen(); (1/x - 1/x).is_zero(), (1/x).is_zero()
            (True, False)
        """
        return not self._num

    def inverse(self):
        """1 over the fraction."""
        return self ** -1

    def is_unit(self):
        """Whether it has an inverse: unless it is 0.

        EXAMPLES::

            sage: x = QQ['x'].gen(); (1/x).is_unit(), (1/x - 1/x).is_unit(), (1/x).inverse()
            (True, False, x)
        """
        return bool(self._num)

    def valuation(self, v=None):
        """The valuation at the polynomial v (default: the variable), the numerator's less the denominator's.

        EXAMPLES::

            sage: x = QQ['x'].gen(); (1/x).valuation(x), (x^3/(x + 1)).valuation(x), (x/(x^2 - 1)^2).valuation(x + 1), valuation(1/x^2)
            (-1, 3, -2, -2)
            sage: t = Frac(QQ['x']).gen(); v = QQ['s']['x'].gen(); (1/t).valuation(t), (1/v).valuation(v), (1/RR['x'].gen()).valuation()
            (-1, -1, -1)
            sage: y = QQ['x']['y'].gen(); (1/y + 0.5).valuation(y), (0.5*y^2 + y).valuation(y)
            (-1, 1)
        """
        if isinstance(v, FractionFieldElement) and v._den == 1:
            v = v._num
        return self._num.valuation(v) - self._den.valuation(v)

    def __neg__(self):
        return FractionFieldElement._made(-self._num, self._den, False)

    def __pos__(self):
        return self

    def __invert__(self):
        """The inverse.

        EXAMPLES::

            sage: x = QQ['x'].gen(); ~(x/(x + 1)), +(1/x)
            ((x + 1)/x, 1/x)
        """
        return self ** -1

    def __sub__(self, o):
        t = _within(self, o, "-")
        if t:
            return t[0] - t[1]
        self, o = _pair(self, o, "-")
        if type(o) is not FractionFieldElement:
            return NotImplemented if o is None else self - o
        return self + (-o)

    def __rsub__(self, o):
        self, o = _pair(self, o, "-", True)
        return NotImplemented if o is None else (-self) + o

    def _zero(self):
        P = self._num.parent()
        return FractionFieldElement(P(0), P(1), False)

    def _zero_product(self, o):
        """Whether self*o or self/o is 0/1 over approximate or symbolic coefficients: a factor is zero (a sum that
        vanishes keeps its denominator, as in Sage: it has no value at the denominator's roots)."""
        return not (self._num and o._num) and type(self._num).__name__ in ("PolynomialInexact", "_TowerPolynomial")

    def __mul__(self, o):
        t = _within(self, o, "*")
        if t:
            return t[0] * t[1]
        self, o = _pair(self, o, "*")
        if type(o) is not FractionFieldElement:
            return NotImplemented if o is None else self * o
        if self._zero_product(o):
            return self._zero()
        return FractionFieldElement._made(self._num * o._num, self._den * o._den)

    def __rmul__(self, o):
        self, o = _pair(self, o, "*", True)
        return NotImplemented if o is None else self.__mul__(o)

    def __truediv__(self, o):
        t = _within(self, o, "/")
        if t:
            return t[0] / t[1]
        self, o = _pair(self, o, "/")
        if type(o) is not FractionFieldElement:
            return NotImplemented if o is None else self / o
        if type(o._num).__name__ == "PolynomialInexact":
            if o._num.degree() == 0 and o._den.degree() == 0 and 1 / o._num[0] == 0:
                # (by an infinity: 0 over 1, as Sage, for every numerator)
                Y = self._num.parent()
                return FractionFieldElement(Y.zero(), Y.one())
            return self * FractionFieldElement._made(o._den, o._num)  # (as Sage: its last bits)
        if o._num and self._zero_product(o):
            return self._zero()
        return FractionFieldElement._made(self._num * o._den, self._den * o._num)

    def __rtruediv__(self, o):
        self, o = _pair(self, o, "/", True)
        return NotImplemented if o is None else o / self

    def __floordiv__(self, o):
        """The quotient self/o: in a field nothing remains.  A polynomial on the left stays in its ring, as in Sage.

        EXAMPLES::

            sage: R.<x> = QQ[]; F = R.fraction_field()
            sage: F(1)//x, (1/x)//2, 2//F(x), x//F(x^2), x//F(x + 1), (x//F(2)).parent() is R
            (1/x, 1/2/x, 2/x, 0, 1, True)
            sage: CC['x'].gen()//F(2), RR['x'].gen()//F(x)
            (0.500000000000000*x, x/x)
        """
        t = _within(self, o, "//")
        if t:
            return t[0] // t[1]
        return self.__truediv__(o)

    def __rfloordiv__(self, o):
        if type(o).__name__ in ("Polynomial", "Polynomial_nf", "_TowerPolynomial"):
            return o // o.parent()(self)
        if type(o).__name__ == "PolynomialInexact" and (_sys.modules["_sage_mpoly"]._ring_kind(o.base_ring()) == "complex" or o.base_ring() is _sa().RDF):
            # (over these fields by a constant only)
            kind, c = _layer(self)
            while kind == "constant" and _layer(c)[0]:
                kind, c = _layer(c)
            if kind != "constant":
                raise TypeError("the quotient by a fraction that is no constant is not in %s" % (o.parent(),))
            return o // c
        return self.__rtruediv__(o)

    def __pow__(self, n):
        if type(n) is not int:
            n = _integer_exponent(n)
            if type(n) is not int:
                import _sage_nthroot
                return _sage_nthroot.fraction_power(self, n)
        if n < 0:
            return FractionFieldElement._made(self._den ** (-n), self._num ** (-n))
        return FractionFieldElement._made(self._num ** n, self._den ** n, False)

    def nth_root(self, n):
        """The n-th root, that of the numerator over that of the denominator.

        EXAMPLES::

            sage: x = QQ['x'].gen(); (x^2/(x + 1)^2).nth_root(2), (x^3/(x + 1)^6)^(2/3)
            (x/(x + 1), x^2/(x^4 + 4*x^3 + 6*x^2 + 4*x + 1))
        """
        import _sage_nthroot
        return _sage_nthroot.fraction_root(self, n)

    def _flat_fraction(self):
        """Canonical comparison with the multivariate representation."""
        F = self._num.parent()._flat_ring()
        n, a = self._num._clear_denominators()
        d, b = self._den._clear_denominators()
        return F.fraction_field()(F(n) * F(b), F(d) * F(a))

    def _symbolic_products(self, o):
        """Compare a polynomial over SR with a polynomial or fraction that maps into SR."""
        from _sage_mpoly import _over_symbols
        left = _over_symbols(self)
        if left == _over_symbols(o):
            return None
        f, g = (self, o) if left else (o, self)
        if not (_tower(g) or type(g).__name__ in ("Polynomial", "MPolynomial", "MFraction", "FractionFieldElement")):
            return None
        n = getattr(g, "_num", g)
        if type(n).__name__ == "_SeriesPolynomial" or n.parent().characteristic():
            return None
        SR = _sa().SR
        c = SR(n) / SR(g._den) if n is not g else SR(g)
        a, b = (f._num, f._den) if isinstance(f, FractionFieldElement) else (f, f.parent()(1))
        right = b * b.parent()([c])
        return (a, right) if left else (right, a)

    def __eq__(self, o):
        if type(o).__name__ == "ndarray":
            return NotImplemented  # (the array answers for each of its values)
        if type(o).__name__ == "MFraction" and type(self._num).__name__ == "_TowerPolynomial" and self._num.parent()._symbolic:
            import _sage_frac_more
            return _sage_frac_more._symbolic_compared(o, self, True)
        if type(o).__name__ == "_SeriesPolynomial":
            return NotImplemented
        if _tower(self) and _tower(o):
            products = self._symbolic_products(o)
            if products is not None:
                return products[0] == products[1]
        x = o
        if "_SeriesPolynomial" in (type(self._num).__name__, type(getattr(o, "_num", o)).__name__):
            import _sage_series_poly
            try:
                a, b = _sage_series_poly.fractions(self, o, "==")
            except (TypeError, ValueError, ArithmeticError):
                return False
            return a._num * b._den == b._num * a._den
        if isinstance(o, QuotientElement):
            return o == self
        r = self._relation(o, "==")
        if r is not None:
            return r
        if type(o).__name__ == "_TowerPolynomial" and o.parent()._inner == self._num.parent():
            return o.is_constant() and self == o[0]
        # (a constant of QQ(i), such as I, gives True or False below, no equation)
        if type(o).__name__ == "Expression" and not o._s.startswith("z") and type(self._num).__name__ in _UNIVARIATE + ("PolynomialInexact",):
            f = self._symbolic(o)
            return False if f is None else f == o
        if type(self._num).__name__ == "_TowerPolynomial" and not self._num.parent()._symbolic:
            t = _rounded(self, o)
            if t is not None:
                return t
            try:
                t = _within(self, o, "==")
            except TypeError:
                return _cancels(self, o)
            if t:
                a, b = t
                return a._c == b._c if type(a) is type(b) and hasattr(a, "_c") and a.parent() == b.parent() else _cancels(self, o)
            m = type(o).__name__ == "MFraction"
            if m or type(o).__name__ == "_TowerPolynomial" and self._num.parent() != o.parent():
                if not m and o.parent()._symbolic:
                    return False
                try:
                    if self._flat_fraction() == (o if m else o._flat_value()):
                        return True
                except (TypeError, ValueError, NotImplementedError):  # (these two have no flat ring)
                    pass
                return _cancels(self, o)
        if _is_expression(o) and self._num.base_ring() is not _sa().SR:
            f = self._symbolic(o)
            return f is not None and bool(f == o)  # (None: they meet nowhere)
        try:
            a, b = _pair(self, o, "==")
        except TypeError:
            return (_tower(self) or _tower(o)) and _cancels(self, o)  # (no common parent)
        if b is None and _tower(self) and type(o).__name__ in _MEET:
            return _cancels(self, o)
        if b is None:
            return _parents.left_of_several(self, o)
        self, o = a, b
        if type(o) is not FractionFieldElement:
            return self == o
        try:
            return self._num * o._den == o._num * self._den
        except (TypeError, NotImplementedError) as e:
            if _tower(self) or _tower(o):
                return _cancels(self, o)
            if isinstance(e, TypeError):
                return False
            raise

    def _symbolic(self, o):
        """self in SR, to compare with the expression o; None where it isn't
        there (over GF(7))."""
        SR = _sa().SR
        try:
            return SR(self._num) / SR(self._den)
        except TypeError:
            return None

    def __ne__(self, o):
        if type(o).__name__ == "MFraction" and type(self._num).__name__ == "_TowerPolynomial" and self._num.parent()._symbolic:
            import _sage_frac_more
            return _sage_frac_more._symbolic_compared(o, self, True, True)
        r = self._relation(o, "!=")
        if r is not None:
            return r
        r = self.__eq__(o)
        if type(r).__name__ == "Expression":
            return self._symbolic(o) != o
        return r if r is NotImplemented else not r

    def _relation(self, o, op):
        """The relation self op o with a symbolic o, as written; None for another o.  No fraction of
        positive characteristic, or over a number field without an embedding, equals an expression."""
        if type(o).__name__ != "Expression" or self._num.parent().base_ring() is _sa().SR:
            return None
        if getattr(o, "_gaussian", False) and self._num.base_ring() in (_sa().ZZ, _sa().QQ):
            return o._rel(op, self, left=True)
        if op in ("==", "!=") and getattr(o, "_gaussian", False):
            return None  # (a constant of QQ(i), such as I, gives True or False, no equation)
        if self._num.parent().characteristic():
            return op == "!=" if op in ("==", "!=") else None
        if o._s[:1] == "R":
            return op == "!="  # (an equation)
        from _sage_expr import _expr
        try:
            left = _expr(self)
        except TypeError:
            if op in ("==", "!="):
                return op == "!="
            raise
        return left._rel(op, o)

    def _order(self, o, op):
        r = self._relation(o, op)
        if r is not None:
            return r
        import _parents
        if type(o).__name__ == "_SeriesPolynomial" or type(o).__name__ == "Series" and not _tower(self):
            return NotImplemented
        if not (_parents._is_a(o, _parents._OF_POLYNOMIALS) or type(o).__name__ == "Series"
                or isinstance(o, (int, _F)) or type(o).__name__.startswith("IntegerMod") or _parents._is_a(o, _parents._ALGEBRAIC)):
            return NotImplemented
        from _sage_order import _relations
        test = _relations[op]
        if _over_series(self, o):
            from _sage_series_poly import fractions
            a, b = fractions(self, o, op)
        elif _tower(self) or _tower(o):
            t = _within(self, o, op)
            if t:
                return test(*t)
            products = self._symbolic_products(o)
            if products is not None:
                if not o and not getattr(self._num.parent(), "_symbolic", False) and self._den.degree() > 0:
                    raise TypeError("Give the variable a real value before testing the sign of a symbolic quotient.")
                return test(*products)
            if (_parents._is_a(o, _parents._ALGEBRAIC) and not self._num.parent()._symbolic
                    and self._num.base_ring().base_ring() in (_sa().QQ, _sa().ZZ)):
                R = self._num.parent().change_ring(self._num.base_ring().change_ring(o.parent()))
                return test(R(self._num), R(self._den) * o)
            if _parents._is_a(o, _parents._FRACTIONS):
                return test(self._num * o._den, o._num * self._den)
            return test(self._num, o * self._den)
        else:
            a, b = _pair(self, o, op)
            if b is None:
                return NotImplemented
            B = a._num.base_ring()
            if type(B).__name__ == "IntegerModRing_" and 2 < B.characteristic() < 46341 and B.is_field():
                return test(_residue_order(a), _residue_order(b))
        return test(a._num * b._den, b._num * a._den)

    def __lt__(self, o): return self._order(o, "<")
    def __le__(self, o): return self._order(o, "<=")
    def __gt__(self, o): return self._order(o, ">")
    def __ge__(self, o): return self._order(o, ">=")

    def __hash__(self):
        n, d = self._num, self._den
        if not n:
            return hash(n)
        if type(n).__name__ == "PolynomialInexact":
            # (fractions of one value hash alike, reduced or not, and as the one over QQ)
            if d != 1:
                import _sage_frac_more
                h = _sage_frac_more.inexact_fraction_hash(n, d)
                if h is not None:
                    return h
            f = FractionFieldElement(n, d, False)
            f.reduce()
            n, d = f._num, f._den
        elif type(n).__name__ == "_TowerPolynomial" and n.parent()._symbolic:
            n, d = self._monic_pair(n, d)
        if d == 1:
            # (as Sage: hash(F(x)) == hash(x))
            return hash(n)
        if type(n).__name__ == "_TowerPolynomial":
            if not n.parent()._symbolic:
                if n.is_constant() and d.is_constant():
                    return hash(n[0] / d[0])
                # The printed numerator and denominator can retain a unit.
                return hash(self._flat_fraction())
            return hash((n, d))
        if type(n).__name__ != "Polynomial_padic":
            import _sage_frac_more
            return _sage_frac_more.fraction_hash(n, d)
        return hash((repr(n), repr(d)))

    def __bool__(self):
        return bool(self._num)

    def __call__(self, *args, **kwds):
        """The value at a point.

        EXAMPLES::

            sage: R.<x> = QQ[]; (1/(x + 1))(1)
            1/2
        """
        num, den = self._num, self._den
        if len(args) == 1 and type(args[0]) in (list, tuple) and len(args[0]) == 1:
            args = tuple(args[0])
        if (type(den).__name__ == "Polynomial" and den.base_ring() is _sa().QQ
                and any(type(v).__name__ == "Expression" for v in (*args, *kwds.values()))):
            # In SR the denominator is primitive over ZZ. Clear its
            # rational coefficients before substituting the symbol.
            scale, _ = den._integral()
            if scale != 1:
                num, den = num * scale, den * scale
        a, b = num(*args, **kwds), den(*args, **kwds)
        if hasattr(a, "parent") and hasattr(a, "gcd") and not isinstance(a, int):
            try:
                return FractionField_(a.parent())(a, b)
            except (TypeError, AttributeError):
                pass
        if all(isinstance(v, (int, _F)) or type(v).__name__ in ("Integer", "Rational") for v in (a, b)):
            # a rational number, in QQ (as Sage: (1/x)(1) is 1 in QQ)
            if not b:
                raise ZeroDivisionError("rational division by zero")
            q = _F(a) / _F(b)
            return _sa().Rational._from_coprime_ints(q.numerator, q.denominator)
        return a / b

    def derivative(self, *args):
        """The derivative.

        EXAMPLES::

            sage: R.<x> = QQ[]; (1/x).derivative()
            -1/x^2
            sage: (1/(x + 1)).derivative(2), (1/(x + 1)).derivative(x, 2), (1/x).derivative(x, 0)
            (2/(x^3 + 3*x^2 + 3*x + 1), 2/(x^3 + 3*x^2 + 3*x + 1), 1/x)
        """
        # (one derivative at a time: a count after a variable takes it that
        # many times, a count alone the generator's, as in Sage; the steps
        # kept as (variable, count) pairs, never listed one by one, and none
        # taken once the function is zero: (p/p).derivative(10^6) is 0 at once)
        steps, last = [], None
        for a in args or (None,):
            if isinstance(a, int) and not isinstance(a, bool):
                if a < 0:
                    raise ValueError("derivative counts must be nonnegative")
                if last is not None:
                    steps[-1][1] += a - 1
                elif not steps:
                    steps.append([(), a])
                elif len(steps) == 1 and steps[0][0] == ():
                    steps[0][1] += a  # (counts alone add up: derivative(1, 1) is the second, as Sage's)
                elif a:
                    steps.append([(), a])  # (the generator's: derivative(x, 1, 1) is the second)
                last = None
            else:
                last = () if a is None else (a,)
                steps.append([last, 1])
        f = self
        for v, k in steps:
            for _ in range(k):
                n, d = f._num, f._den
                if not n:
                    return f._zero()
                f = FractionFieldElement._made(n.derivative(*v) * d - n * d.derivative(*v), d * d)
        return f

    diff = derivative

    def partial_fraction_decomposition(self):
        """(polynomial part, [proper fractions]): for each irreducible factor
        p^e of the denominator, c/p, c'/p^2, ..., up to p^e, with
        numerators of degree less than p's (zero ones left out), as Sage.
        Over ZZ the inverses must exist in ZZ[x]/(p^e), else
        ArithmeticError, as Sage.

        EXAMPLES::

            sage: R.<x> = QQ[]; (1/(x^2 - 1)).partial_fraction_decomposition()
            (0, [1/2/(x - 1), -1/2/(x + 1)])
            sage: ((x^2 + 3)/(x + 1)^3).partial_fraction_decomposition()
            (0, [1/(x + 1), -2/(x^2 + 2*x + 1), 4/(x^3 + 3*x^2 + 3*x + 1)])
            sage: S.<t> = ZZ[]; (2/(-t^2 - t)).partial_fraction_decomposition()
            (0, [-2/t, 2/(t + 1)])
            sage: try:
            ....:     (1/(t^2 - 1)).partial_fraction_decomposition()
            ....: except ArithmeticError as e:
            ....:     print(e)
            element is non-invertible
        """
        # (in _sage_frac_more, loaded on first use: not at Sage's start)
        import _sage_frac_more
        return _sage_frac_more.partial_fraction_decomposition(self)


def _inverse_mod(a, m):
    """a^-1 modulo m (extended Euclid: s_i a = r_i mod m)."""
    R = a.parent()
    r0, r1 = m, a % m
    s0, s1 = R(0), R(1)
    while r1:
        q, r = r0.quo_rem(r1)
        r0, r1 = r1, r
        s0, s1 = s1, s0 - q * s1
    if r0.degree() > 0:
        raise ZeroDivisionError("not invertible")
    c = r0.leading_coefficient()
    return (s0 * (1 / _F(c) if isinstance(c, (int, _F)) else 1 / c)) % m


def _inverse_in(p, f):
    """p^-1 modulo the monic f over any base ring that has quotients here;
    ArithmeticError if there is none.

    Over ZZ the inverse is unique, so it is the one over QQ if that is
    integral.  Over Z/nZ it is found over GF(q) for the primes q dividing n,
    lifted to q^k by Newton's step u(2 - pu), and combined.

    EXAMPLES::

        sage: from _sage_frac import _inverse_in  # sagebrush only
        sage: R.<x> = ZZ[]; _inverse_in(x + 1, x^3 + 2)  # sagebrush only
        -x^2 + x - 1
        sage: R.<x> = Zmod(12)[]; u = _inverse_in(2*x + 1, x^2 + 2); u, u*(2*x + 1) % (x^2 + 2)  # sagebrush only
        (2*x + 5, 1)
    """
    R = p.parent()
    B = R.base_ring()
    if f.degree() == 0:
        return R(0)  # (the zero ring)
    from _sage_poly import PolynomialRing
    name = str(R.variable_name())
    sa = _sa()
    try:
        if B.is_field():
            return _inverse_mod(p, f)
        if B is sa.ZZ:
            T = PolynomialRing(sa.QQ, name)
            u = _inverse_mod(T(p), T(f))
            if all(_F(c).denominator == 1 for c in u.list()):
                return R(u)
            raise ZeroDivisionError
        n = int(B.characteristic())
        Z = PolynomialRing(sa.ZZ, name)
        out, m = Z(0), 1
        P, G = Z([int(c) for c in p.list()]), Z([int(c) for c in f.list()])
        for q, k in sa.factor(n):
            q, k = int(q), int(k)
            T = PolynomialRing(sa.GF(q), name)
            u = Z([int(c) for c in _inverse_mod(T(P), T(G)).list()])
            t = 1
            while t < k:
                t = min(2 * t, k)
                T = PolynomialRing(sa.Zmod(q ** t), name)
                v = T(u)
                u = Z([int(c) for c in (v * (2 - T(P) * v) % T(G)).list()])
            # (u modulo q^k and out modulo m)
            step = m * pow(m, -1, q ** k)
            out = out + step * (u - out)
            m *= q ** k
        return R(out)
    except ZeroDivisionError:
        raise ArithmeticError("element is non-invertible")


# ------------------------------------------------------------------ univariate ring extras

class PrincipalIdeal:
    """An ideal generated by one integer or one univariate polynomial.

    EXAMPLES::

        sage: P.<y> = GF(5)[]; I = P.ideal(y^3 + 2*y); I
        Principal ideal (y^3 + 2*y) of Univariate Polynomial Ring in y over Finite Field of size 5
        sage: y^4 + 2*y^2 in I, I.gen()
        (True, y^3 + 2*y)
    """

    def __init__(self, R, g):
        self._R, self._g = R, g

    def __repr__(self):
        return "Principal ideal (%r) of %r" % (self._g, self._R)

    def __getattr__(self, name):
        # In ZZ the zero ideal is prime, and only (p) for p prime
        # is maximal. The stored generator is already nonnegative.
        if not name.startswith("_") and isinstance(self._g, int):
            if name == "is_prime":
                return lambda: not self._g or _sa().is_prime(self._g)
            if name == "is_maximal":
                return lambda: _sa().is_prime(self._g)
            if name == "is_principal":
                return lambda: True
            if name == "gens_reduced":
                return self.gens
        raise AttributeError(name)

    def gen(self, i=0):
        """The generator.

        EXAMPLES::

            sage: R.<x> = QQ[]; R.ideal(x^2 - 1).gen()
            x^2 - 1
        """
        if isinstance(self._g, int) and i != 0:
            raise ValueError("i (=%s) must be 0" % i)
        return self._g

    def gens(self):
        """(the generator,).

        EXAMPLES::

            sage: R.<x> = QQ[]; R.ideal(x^2 - 1).gens()
            (x^2 - 1,)
        """
        return (self._g,)

    def ring(self):
        """The ring.

        EXAMPLES::

            sage: R.<x> = QQ[]; R.ideal(x).ring()
            Univariate Polynomial Ring in x over Rational Field
        """
        return self._R

    def __contains__(self, f):
        if isinstance(self._g, int):
            if not self._g:
                return f == 0
            return self._R(f) % self._g == 0
        if _finite_polynomial(self._R, f):
            if not self._g:
                return not f
            if not _compatible(self._R, f):
                raise TypeError("no common canonical parent for objects with parents: '%r' and '%r'" % (self._R, f.parent()))
            g = self._g.change_ring(f.base_ring())
            if not g or not f:
                return not f
            if not g.leading_coefficient().is_unit():
                return _divisible_mod(f, g)
            return not (f % g)
        try:
            f = self._R(f)
        except (TypeError, ValueError):
            return False
        if not self._g:
            return not f  # the zero ideal
        if not self._R.base_ring().is_field() and abs(int(self._g.leading_coefficient())) != 1:
            raise NotImplementedError("membership in (%s) over %r: the generator is not monic" % (self._g, self._R.base_ring()))
        return not (f % self._g)

    def reduce(self, f):
        """The remainder of f modulo the generator.

        EXAMPLES::

            sage: R.<x> = QQ[]; R.ideal(x^2 + 1).reduce(x^3)
            -x
        """
        f = self._R(f)
        return f % self._g if self._g else f

    def __eq__(self, o):
        """Equality of ideals: their generators are associates (over a
        field, equal up to a nonzero constant; over ZZ, up to a sign; over
        Zmod(n), up to a unit of Zmod(n)[t], decided exactly by
        _zmod_ideal_eq).  An element f of the ring (or a scalar of its base
        ring) is compared as the ideal (f), as Sage compares it; anything
        else is unequal.

        EXAMPLES::

            sage: R.<t> = QQ[]; P.<u> = ZZ[]
            sage: R.ideal(2*t) == t, R.ideal(t^2) == t, R.ideal(1) == 3, R.ideal(0) == 0
            (True, False, True, True)
            sage: P.ideal(2*u) == u, P.ideal(-u) == u, P.ideal(2) == -2, R.ideal(t) == u
            (False, True, True, False)
            sage: Z.<z> = Zmod(4)[]
            sage: Z.ideal(z) == z + 1, Z.ideal(z) == 2*z, Z.ideal(1) == 1 + 2*z, Z.ideal(z) == 3*z
            (False, False, True, True)
        """
        if not isinstance(o, PrincipalIdeal):
            if isinstance(self._g, int):
                return isinstance(o, int) and self._g == abs(o)
            # (built by the ring's own ideal(), as R.ideal(f) is: its
            # admission first; then compared as ideals, below)
            f = _ideal_operand(self._R, o)
            if f is None:
                return False
            o = self._R.ideal(f)
        if o._R != self._R:
            return False
        g, h = self._g, o._g
        if isinstance(g, int):
            return g == h
        if not g or not h:
            return not g and not h  # (the zero ideal is (0) only)
        # (over a field and over ZZ: associates, compared coefficient by
        # coefficient, without a division or a new polynomial, stopping at
        # the first difference: (g) = (h) when lc(h) g = lc(g) h over a
        # field, and h = g or -g over ZZ, whose polynomials have the units
        # 1 and -1 only)
        B = self._R.base_ring()
        import _sage_ff
        if isinstance(B, _sage_ff.IntegerModRing_) and not B.is_field():
            # (Zmod(n), n composite: its polynomials have more units, 1 + 2t
            # over Zmod(4), and zero divisors; decided exactly, its stored
            # coefficients read in place, below)
            return _zmod_ideal_eq(g._c, h._c, int(B.order()))
        gc, hc = g.list(), h.list()
        same = len(gc) == len(hc)
        if B.is_field():
            a, b = hc[-1], gc[-1]
            return same and all(a * x == b * y for x, y in zip(gc, hc))
        if B is _sa().ZZ:
            return same and (all(x == y for x, y in zip(gc, hc)) or all(x == -y for x, y in zip(gc, hc)))
        # (another base ring: as before item 1, by the remainders, exact
        # when the divisor's leading coefficient is a unit)
        return o._g % g == 0 and g % o._g == 0

    def __ne__(self, o):
        return not self.__eq__(o)

    def __hash__(self):
        # (one value per ring, consistent with equality of ideals; an ideal
        # equal to an element hashes otherwise, as in Sage: (2t) equals
        # both t and 2t, whose hashes differ)
        return hash(repr(self._R))


def _trim(c, n):
    c = [x % n for x in c]
    while c and not c[-1]:
        c.pop()
    return c


def _divisible_mod(f, g):
    """Test membership after reducing a ZZ ideal to a composite modulus.

    Remove the common content of g and n. Then multiplication by g is
    injective modulo every divisor of n. Solve for the quotient modulo
    a divisor m where the leading coefficient is a unit, subtract that
    multiple and solve for the remaining digits modulo n/m.
    """
    import math
    import _sage_ffsub as S
    n = int(g.base_ring().characteristic())
    budget = [S.WORK]
    refuse = lambda: NotImplementedError("ideal membership over Zmod(%d) is not supported yet (work)" % n)
    w = S.mn(n, 1)
    S.charge(budget, w * (len(f._c) + len(g._c)) * (n.bit_length() + 2), refuse)
    a, b = [int(x) for x in g._c], [int(x) for x in f._c]
    d = n
    for c in a:
        d = math.gcd(d, c)
    if any(x % d for x in b):
        return False
    n, a, b = n // d, [x // d for x in a], [x // d for x in b]
    while n > 1 and b:
        S.charge(budget, w * (len(a) + len(b)) * (n.bit_length() + 2 * len(a) + 3), refuse)
        m = n
        for c in reversed(a):
            h = math.gcd(c, m)
            if h == 1:
                break
            m = h
        q, r = _divmod_unit_lc(_trim(b, m), _trim(a, m), m)
        if r:
            return False
        if m == n:
            return True
        b += [0] * (len(q) + len(a) - 1 - len(b))
        for i, x in enumerate(q):
            for j, y in enumerate(a):
                b[i + j] -= x * y
        n //= m
        b = _trim([x // m for x in b], n)
    return True


def _zmod_ideal_eq(gc, hc, n, budget=None, ring=None):
    """(g) == (h) in Zmod(n)[t], g and h by their coefficients as stored.

    Precondition: the coefficients are canonical, each in [0, n) (an int, or
    an element whose int() is one) with the last nonzero.  That is the
    invariant of a Polynomial_ff's _c as the ring's supported constructors
    and arithmetic maintain it (Polynomial_ff.__init__ itself only copies
    and trims: it does not reduce raw coefficients), and step 4 keeps it
    (x // d is in [0, n/d), the last nonzero).  So no copy or reduction is
    needed to compare them.  Decided exactly where its work is admitted
    first; else NotImplementedError.

    In order, each sound:
    1. equal, or opposite, coefficient lists: True;
    2. constants: (c) = (d) when gcd(c, n) = gcd(d, n);
    3. different content ideals (the gcd of the coefficients with n, an
       invariant of the ideal): False;
    4. with the common content d > 1, g = d g' and h = d h': (g) = (h) in
       Zmod(n)[t] exactly when (g') = (h') in Zmod(n/d)[t] (d g' q = d h'
       modulo n is g' q = h' modulo n/d), decided there by these steps;
    5. h = c g for a unit c of Zmod(n), c found from a coefficient of g that
       is a unit (known from step 3's scan): True;
    6. a unit leading coefficient on either side (that generator is no zero
       divisor, its division exact): equal when it divides the other and the
       quotient is a unit of Zmod(n)[t] (its constant term a unit, the
       others nilpotent), as g = h r, h = g q give g (1 - q r) = 0.
    Every step is charged to one ff.work budget (_sage_ffsub.WORK, the
    finite-field core's, admin-set: --limits; one per comparison, shared by
    step 4's) before its work, in coefficient operations of Zmod(n)
    (_sage_ffsub.mn(n, 1) cops each; a gcd or an inverse bits(n) of them)."""
    import math
    import _sage_ffsub as S
    if not gc or not hc:
        return not gc and not hc
    ring = n if ring is None else ring  # (the user's modulus, in messages)
    refuse = lambda: NotImplementedError("equality of ideals of a polynomial ring over Zmod(%d) is not supported yet (work)" % ring)
    if budget is None:
        budget = [S.WORK]
    w, bits = S.mn(n, 1), n.bit_length()
    lg, lh = len(gc), len(hc)
    # (1: with equal lengths, the equal scan and the opposite scan read
    # every coefficient once each at worst, and the integer lists read them
    # a third time: 3 operations per coefficient, 1 for the lists alone
    # with different lengths, all admitted before the first read; nothing
    # is allocated before the lists)
    S.charge(budget, w * (3 if lg == lh else 1) * (lg + lh), refuse)
    if lg == lh:
        if all(int(x) == int(y) for x, y in zip(gc, hc)):
            return True
        if all((int(x) + int(y)) % n == 0 for x, y in zip(gc, hc)):
            return True
    gc, hc = [int(x) for x in gc], [int(x) for x in hc]
    # (2 and 3: per coefficient of g its gcd with n and the running
    # content's, per coefficient of h the content's, and the two leading
    # coefficients' gcds with n: 2 lg + lh + 2 gcds (constants: 2); the
    # first unit coefficient of g and the leading-unit flags are kept for 5
    # and 6, which scan nothing)
    S.charge(budget, w * bits * (2 * lg + lh + 2), refuse)
    if lg == 1 and lh == 1:
        return math.gcd(gc[0], n) == math.gcd(hc[0], n)
    cg, ch, unit_i = n, n, None
    for i, x in enumerate(gc):
        cg = math.gcd(cg, x)
        if math.gcd(x, n) == 1 and unit_i is None:
            unit_i = i
    for x in hc:
        ch = math.gcd(ch, x)
    lead_unit = (math.gcd(gc[-1], n) == 1, math.gcd(hc[-1], n) == 1)
    if cg != ch:
        return False
    if cg > 1:
        # (4: the quotients by the content, one division per coefficient)
        S.charge(budget, w * (lg + lh), refuse)
        m = n // cg
        return _zmod_ideal_eq([x // cg for x in gc], [x // cg for x in hc], m, budget, ring)
    if lg == lh and unit_i is not None:
        # (5: one inverse, about bits operations, then one product per term)
        S.charge(budget, w * (bits + lg + lh), refuse)
        x = gc[unit_i]
        c = hc[unit_i] * pow(x, -1, n) % n
        if math.gcd(c, n) == 1 and all(c * y % n == z for y, z in zip(gc, hc)):
            return True
    for (a, b), unit in zip(((gc, hc), (hc, gc)), lead_unit):
        if unit:
            # (6: the division, (len b - len a + 1) len a products, and the
            # unit test, at most 2 bits products per quotient coefficient,
            # admitted together before either starts)
            lq = max(len(b) - len(a) + 1, 0)
            S.charge(budget, w * (lq * len(a) + bits + 2 * bits * lq), refuse)
            q, r = _divmod_unit_lc(b, a, n)
            return not r and _is_unit_poly(q, n)
    raise NotImplementedError("equality of ideals of a polynomial ring over Zmod(%d) generated by polynomials of content 1 without a unit leading coefficient is not supported yet" % ring)


def _divmod_unit_lc(b, a, n):
    """(q, r), b = q a + r in Zmod(n)[t], deg r < deg a, a's leading
    coefficient a unit (trimmed lists)."""
    inv = pow(a[-1], -1, n)
    r, d = list(b), len(a) - 1
    q = [0] * max(len(b) - d, 0)
    for i in range(len(q) - 1, -1, -1):
        c = r[i + d] * inv % n
        q[i] = c
        if c:
            for j, x in enumerate(a):
                r[i + j] = (r[i + j] - c * x) % n
    return _trim(q, n), _trim(r[:d], n)


def _is_unit_poly(q, n):
    """Whether q (a trimmed list) is a unit of Zmod(n)[t]: its constant
    term a unit, the others nilpotent (c^k = 0 for k the bits of n)."""
    import math
    if not q or math.gcd(q[0], n) != 1:
        return False
    k = n.bit_length()
    return all(pow(c, k, n) == 0 for c in q[1:])


def _ideal_operand(R, o):
    """o, when Sage compares an ideal of R with it as with the ideal (o):
    an element of R itself, or a scalar whose ring coerces into R's base
    ring (a Python int, an element of ZZ; of QQ over QQ); None for anything
    else, an element of a polynomial ring in another variable among them.

    EXAMPLES::

        sage: x = QQ['x'].gen(); [QQ['x'].ideal(x) == f for f in (ZZ['x'].gen(), ZZ['y'].gen(), ZZ['x,y'].gen())]
        [True, False, False]
    """
    import _sage_ffmat, _sage_poly, _sage_mpoly
    S = _sage_ffmat._scalar_parent(o)
    if S is None:
        return None
    if S is R or S == R:
        return o
    if isinstance(S, (_sage_poly.PolynomialRing_, _sage_mpoly.MPolynomialRing_)):
        return R(o) if isinstance(S, _sage_poly.PolynomialRing_) and R.base_ring() is _sa().QQ and _over_zz(S) and _compatible(S, R.gen()) else None
    B = R.base_ring()
    P = _sage_ffmat._vector_pushout(B, S)
    return o if P is not None and (P is B or P == B) else None


def _ideal(self, *gens):
    """The ideal generated by the given polynomials (principal: their gcd).

    EXAMPLES::

        sage: R.<x> = QQ[]; R.ideal(x^2 - 1, x^2 - 3*x + 2)
        Principal ideal (x - 1) of Univariate Polynomial Ring in x over Rational Field
    """
    if len(gens) == 1 and isinstance(gens[0], (list, tuple)):
        gens = gens[0]
    # (no generators: the zero ideal, as Sage)
    gens = [self(g) for g in gens] or [self(0)]
    nonzero = [h for h in gens if h]
    field = self.base_ring().is_field()
    if not field and len(nonzero) > 1:
        # (2, z) in ZZ[z] is not principal: a gcd would give the unit ideal
        raise NotImplementedError("ideals with several generators of a polynomial ring over %r (not a field) are not supported" % (self.base_ring(),))
    if not field:
        # (2, 0) in ZZ[z] is (2): no gcd, and no monic normalisation (2 is not a unit)
        return PrincipalIdeal(self, nonzero[0] if nonzero else self(0))
    g = gens[0]
    for h in gens[1:]:
        g = g.gcd(h)
    try:
        if g and g.leading_coefficient() != 1 and len(gens) > 1:
            g = g.monic()
    except (AttributeError, ZeroDivisionError):
        pass
    return PrincipalIdeal(self, g)


def _objgen(self):
    """(the ring, its variable).

    EXAMPLES::

        sage: R, t = QQ['t'].objgen(); R, t^2
        (Univariate Polynomial Ring in t over Rational Field, t^2)
    """
    return self, self.gen()


def _objgens(self):
    """(the ring, (its variable,)).

    EXAMPLES::

        sage: QQ['x'].objgens()
        (Univariate Polynomial Ring in x over Rational Field, (x,))
    """
    return self, (self.gen(),)


def _cyclotomic_polynomial(self, n):
    """The n-th cyclotomic polynomial.

    EXAMPLES::

        sage: R.<t> = QQ[]; R.cyclotomic_polynomial(7)
        t^6 + t^5 + t^4 + t^3 + t^2 + t + 1
    """
    from _sage_nt_more import _cyclotomic_coeffs
    return self(_cyclotomic_coeffs(n))


def _quotient(self, f, names=None):
    """The quotient ring by the polynomial f (or a principal ideal).

    EXAMPLES::

        sage: R.<x> = GF(97)[]; S = R.quotient(x^3 + 7, 'a'); S
        Univariate Quotient Polynomial Ring in a over Finite Field of size 97 with modulus x^3 + 7
        sage: a = S.gen(); a^2006
        4*a^2
        sage: R.<x> = QQ[]; R.quotient(3*x + 1).modulus()
        x + 1/3
        sage: R.quotient([2, 1]).modulus(), R.quotient([x]).modulus()
        (1, x)
        sage: R.quotient(0, ())
        Traceback (most recent call last):
        ...
        IndexError: the number of names must equal the number of generators
        sage: R.<x> = ZZ[]; R.quotient(0) is R
        True
        sage: R.quotient(3*x)
        Traceback (most recent call last):
        ...
        TypeError: polynomial must have unit leading coefficient
    """
    from _sage_poly import ring_names
    if names is None:
        names = self.variable_name() + "bar"
    names = ring_names(names)
    if len(names) != 1:
        raise IndexError("the number of names must equal the number of generators")
    if isinstance(f, (list, tuple)):
        # Several generators over a nonfield give a general quotient,
        # even when only one is nonzero. A zero ideal still gives R.
        if len(f) > 1 and not self.base_ring().is_field():
            if any(self(g) for g in f):
                raise NotImplementedError("quotients by several generators over a nonfield are not available in sagebrush")
            return self
        f = self.ideal(f)
    if isinstance(f, PrincipalIdeal):
        f = f.gen()
    f = self(f)
    if not f:
        return self
    B = self.base_ring()
    if B.is_field():
        f = f.monic()
    else:
        lc = f.leading_coefficient()
        unit = abs(lc) == 1 if B is _sa().ZZ else lc.is_unit()
        if not unit:
            raise TypeError("polynomial must have unit leading coefficient")
    return QuotientRing_(self, f, names[0])


def _fraction_field(self):
    """The field of fractions.

    EXAMPLES::

        sage: QQ['x'].fraction_field()
        Fraction Field of Univariate Polynomial Ring in x over Rational Field
    """
    return FractionField_(self)


def _is_integral_domain(self, proof=None):
    """Whether the coefficient ring is an integral domain (then so is the
    polynomial ring; Integers(4)['x'] is not: 2^2 = 0, the systematic
    review's ASR-F3).

    EXAMPLES::

        sage: QQ['x'].is_integral_domain(), Integers(4)['x'].is_integral_domain()
        (True, False)
    """
    return _over_domain(self, proof)


def _over_domain(R, proof=None):
    """Whether the coefficients of the polynomial ring R are in an integral domain.  RR['x'] is one below one more
    variable; below several the operations that would follow are not in Sage, or guess from rounded numbers.

    EXAMPLES::

        sage: y = RR['x']['y'].gen(); 1/y + 1, y.parent().is_integral_domain(), RR['x']['y,z'].is_integral_domain()  # sagebrush only
        ((y + 1.00000000000000)/y, True, False)
    """
    B = R.base_ring()
    return type(R).__name__ == "_TowerRing" and type(B).__name__ == "PolynomialRingInexact" or _base_is_domain(B, proof)


def _base_is_domain(B, proof=None):
    """Whether the ring B is an integral domain (ZZ, QQ, fields, ...)."""
    sa = _sa()
    if B is sa.ZZ or B is sa.QQ or type(B).__name__ == "pAdicRingCappedRelative":
        return True
    f = getattr(B, "is_integral_domain", None) or getattr(B, "is_field", None)
    if f is None:
        raise NotImplementedError("whether %r is an integral domain" % (B,))
    try:
        return bool(f(proof=proof))
    except TypeError:
        return bool(f())


def _rounded_ring(R):
    """Whether R is a ring of polynomials over polynomials with real or complex coefficients, where a gcd would be
    guessed from rounded numbers: a fraction over it keeps its common factors, as in Sage.

    EXAMPLES::

        sage: w = RR['z,w']['y']('w'); y = w.parent().gen(); y/y, w*y/(y*y), (0.1*y/y).numerator()
        (y/y, w*y/y^2, 0.100000000000000*y)
        sage: f = 1/(y + 0.1*w) + 1/(w*y + 0.3); (f*(w + 0.7*y)/(y + 0.1*w + 1) + w/(y*w - 0.3)).denominator().degree()
        4
    """
    if not hasattr(R, "_inner") or R._field or R._symbolic:
        return False  # (without _inner: polynomials over power series)
    from _sage_mpoly import _nested, _ring_kind
    B = R._inner.base_ring()
    while _nested(B):
        B = _nested(B)[0].base_ring()
    return _ring_kind(B) in ("real", "complex")


def _number_in(f):
    """The number that a fraction f over nested polynomials with rounded coefficients is, 1.5*y/y for instance; else None.

    EXAMPLES::

        sage: from _sage_frac import _number_in
        sage: y = RR['x,z']['y'].gen(); _number_in(1.5*y/y), _number_in(y/2), _number_in(0*y/y), Frac(RR['t'])(1.5*y/y), Frac(RR['x,w'])(1.5*y/y)
        (1.50000000000000, None, 0.000000000000000, 1.50000000000000, 1.50000000000000)
    """
    if not isinstance(f, FractionFieldElement) or not _tower(f) or type(f._num).__name__ != "_TowerPolynomial" or not _rounded_ring(f._num.parent()):
        return None
    kind, c = _layer(f)
    while kind == "constant" and _layer(c)[0] is not None:
        kind, c = _layer(c)
    return c if kind == "constant" else None


def _over_number(n, d):
    """The polynomial n/d of a ring over rounded numbers for a constant d, a number; None for any other d, and for d = 1.

    EXAMPLES::

        sage: from _sage_frac import _over_number
        sage: y = RR['x']['y'].gen(); x = y.parent()('x'); _over_number(3*x*y + 1, 2*y^0), _over_number(y, x), _over_number(y, y)
        (1.50000000000000*x*y + 0.500000000000000, None, None)
    """
    if d.degree() != 0 or d == 1:
        return None
    c = d[0]
    while hasattr(c, "constant_coefficient"):
        if not c.is_constant():
            return None
        c = c.constant_coefficient()
    return n.parent()([b / c for b in n.list()])


def _polynomial_ring(self, names):
    """The polynomial ring over this ring, and with double brackets the power series ring.

    EXAMPLES::

        sage: QQ['x']['y'], QQ['x'][['y']]
        (Univariate Polynomial Ring in y over Univariate Polynomial Ring in x over Rational Field, Power Series Ring in y over Univariate Polynomial Ring in x over Rational Field)
    """
    import _sage_poly
    return _sage_poly._bracket_ring(self, names)


def _install_ring_extras(cls):
    for name, f in (("__getitem__", _polynomial_ring), ("ideal", _ideal), ("objgen", _objgen), ("objgens", _objgens), ("__contains__", _polynomial_member),
                    ("cyclotomic_polynomial", _cyclotomic_polynomial), ("quotient", _quotient),
                    ("quo", _quotient), ("quotient_ring", _quotient), ("fraction_field", _fraction_field),
                    ("is_integral_domain", _is_integral_domain)):
        if name not in cls.__dict__:
            setattr(cls, name, f)


def _is_absolute_nf_element(x):
    """Whether x is an element of an absolute number field (not an ideal or
    an order, which know their field too)."""
    nf = _sys.modules.get("_sage_nf")
    return nf is not None and isinstance(x, nf.NumberFieldElement)


def _same_number_field(S, K):
    """Whether K is an absolute number field that is the quotient ring S,
    QQ[X]/(f): defined by f, up to a constant factor, in the same variable, so
    that generator to generator is the map.

    EXAMPLES::

        sage: X = QQ['X'].gen(); K.<a> = NumberField(2*X^2 - 3); w = X.parent().quotient(X^2 - 3/2, 'w').gen()
        sage: K(w), w == a
        (a, True)
        sage: Y = QQ['Y'].gen(); Y.parent().quotient(Y^2 - 3/2, 'w').gen() == a
        False
    """
    if type(S) is not QuotientRing_:
        return False
    import sage_all
    if S._R.base_ring() not in (sage_all.QQ, sage_all.ZZ):
        return False
    f, g = K.defining_polynomial(), S._f
    c, d = f.list(), g.list()
    return (f.parent().variable_name() == g.parent().variable_name() and len(c) == len(d)
            and all(x * d[-1] == y * c[-1] for x, y in zip(c, d)))


def _nowhere_in_common(S, o):
    """Whether o is an element of SR, AA or QQbar and S a quotient ring over QQ, ZZ or a number field, or a
    relative extension: S(o) may convert, but the two have no ring in common, as in Sage."""
    import _sage_nf
    return (_sage_nf._is_expression(o) or _sage_nf._is_algebraic(o)) and (_nf_base(S) or S.base_ring() in (_sa().QQ, _sa().ZZ))


def _nf_base(S):
    """Whether the quotient ring S is over a number field, whose elements are then its scalars."""
    return type(S._R.base_ring()).__name__.startswith("NumberField")


class QuotientRing_:
    """R/(f) for a univariate polynomial ring R.

    EXAMPLES::

        sage: R.<x> = GF(97)[]; S = R.quotient(x^3 + 7, 'a')
        sage: S.is_field(), S.modulus(), S.degree(), S.polynomial_ring()
        (True, x^3 + 7, 3, Univariate Polynomial Ring in x over Finite Field of size 97)
    """

    def __getitem__(self, names):
        """A ring over this one: S['w'] and S[['w']].

        EXAMPLES::

            sage: R.<x> = QQ[]; S = R.quotient(x^2 + 1, 'i'); S[['w']]
            Power Series Ring in w over Univariate Quotient Polynomial Ring in i over Rational Field with modulus x^2 + 1
        """
        import _sage_poly
        return _sage_poly._bracket_ring(self, names)

    def __init__(self, R, f, name):
        self._R, self._f, self._name = R, f, name
        from _sage_poly import PolynomialRing
        self._display = PolynomialRing(R.base_ring(), name)

    def __repr__(self):
        return "Univariate Quotient Polynomial Ring in %s over %r with modulus %r" % (self._name, self._R.base_ring(), self._f)

    def __eq__(self, o):
        return isinstance(o, QuotientRing_) and o._R == self._R and o._f == self._f and o._name == self._name

    def __hash__(self):
        return hash((repr(self._R), repr(self._f), self._name))

    def __call__(self, x=0):
        """The class of x (a polynomial, a number, an element).

        EXAMPLES::

            sage: R.<x> = QQ[]; S = R.quotient(x^2 + 1, 'i'); S(x^3)
            -i
        """
        if isinstance(x, QuotientElement):
            if x._S is self or x._S == self:
                return QuotientElement(self, x._p)
            # (a conversion lifts the representative, as Sage's; arithmetic
            # and == ask for a natural map, _meet_quotients)
            B, C = self._R.base_ring(), x._S._R.base_ring()
            if type(x._S) is QuotientRing_ and str(x._S._R.variable_name()) == str(self._R.variable_name()) and _exact_meet(B, C) is not None:
                p = self._R(x._p)
                if p.parent() == self._R:
                    return QuotientElement(self, p % self._f)
            raise TypeError("no natural map from %r to %r" % (x._S, self))
        if type(self) is QuotientRing_ and _is_absolute_nf_element(x) and not _nf_base(self):
            # (a number field's element is read as a polynomial in its generator, as Sage's
            # conversion: the isomorphism where the moduli agree)
            B = self._R.base_ring()
            if B is _sa().AA or B is _sa().QQbar:
                # (a number of B by its embedding, as Sage: sqrt(2) isn't the class w, w^2 = -1)
                return QuotientElement(self, self._R(B(x)))
            c = x.list()
            if B is _sa().ZZ and any(_F(y).denominator != 1 for y in c):
                raise TypeError("no conversion of this rational to integer")
            return QuotientElement(self, self._R(c) % self._f)
        if type(x).__name__ == "MPolynomial":
            from _sage_poly import _mpoly_coeffs
            x = _mpoly_coeffs(x, str(self._R.variable_name()))
        p = self._R(x)
        if p.parent() is not self._R and p.parent() != self._R and self._f.degree() > 0:
            # (ZZ['x'](1/2) is in QQ[x]; the zero ring holds all of it)
            raise TypeError("unable to convert %r to an element of %r" % (x, self))
        return QuotientElement(self, p % self._f)

    def gen(self, i=0):
        """The class of the variable.

        EXAMPLES::

            sage: R.<x> = QQ[]; R.quotient(x^2 + 1, 'i').gen()
            i
        """
        return self(self._R.gen())

    def gens(self):
        """(the generator,).

        EXAMPLES::

            sage: R.<x> = QQ[]; R.quotient(x^2 + 1, 'i').gens()
            (i,)
        """
        return (self.gen(),)

    def _first_ngens(self, k):
        return (self.gen(),)[:k]

    def __iter__(self):
        if hasattr(self._R, "polynomials"):
            return (self(p) for p in self._R.polynomials(max_degree=self.degree()-1))
        raise NotImplementedError("not possible to iterate through infinite quotient")

    def random_element(self, *args, **kwds):
        """A random representative of degree below the modulus degree."""
        from _sage_poly import _EACH_MADE, _admit_terms
        n = int(self.degree())
        _admit_terms(n, "Sampling a polynomial residue", _EACH_MADE)
        return self([self.base_ring().random_element(*args, **kwds) for _ in range(n)])

    def modulus(self):
        """The modulus.

        EXAMPLES::

            sage: R.<x> = QQ[]; R.quotient(x^2 + 1).modulus()
            x^2 + 1
        """
        return self._f

    def degree(self):
        """The degree of the modulus.

        EXAMPLES::

            sage: R.<x> = QQ[]; R.quotient(x^2 + 1).degree()
            2
        """
        return _sa().Integer(self._f.degree())

    def polynomial_ring(self):
        """The polynomial ring.

        EXAMPLES::

            sage: R.<x> = QQ[]; R.quotient(x^2 + 1).polynomial_ring()
            Univariate Polynomial Ring in x over Rational Field
        """
        return self._R

    cover_ring = polynomial_ring

    def base_ring(self):
        """The base ring.

        EXAMPLES::

            sage: R.<x> = QQ[]; R.quotient(x^2 + 1).base_ring()
            Rational Field
        """
        return self._R.base_ring()

    def is_field(self, proof=True):
        """Whether the quotient is a field (the modulus irreducible over a
        field).

        EXAMPLES::

            sage: R.<x> = QQ[]; R.quotient(x^2 + 1).is_field(), R.quotient(x^2 - 1).is_field()
            (True, False)
        """
        try:
            return self._R.base_ring().is_field() and self._f.is_irreducible()
        except AttributeError:
            return False

    def is_integral_domain(self, proof=None):
        """Whether the quotient has no zero divisors.

        EXAMPLES::

            sage: x = QQ['x'].gen(); [QQ['x'].quotient(f).is_integral_domain() for f in (x^2 + 1, x^2 - 1, x)]
            [True, False, True]
        """
        B = self._R.base_ring()
        if B is not _sa().ZZ and not B.is_field():
            raise NotImplementedError("whether a quotient over %r is an integral domain" % (B,))
        return bool(self._f.is_irreducible())

    def is_finite(self):
        """Whether the quotient is finite: over a finite ring, or zero.

        EXAMPLES::

            sage: R.<x> = GF(5)[]; R.quotient(x^2 + 2).is_finite(), QQ['t'].quotient(QQ['t'].gen()^2 + 1).is_finite()
            (True, False)
        """
        # (a constant modulus is a unit: others are refused)
        return bool(self._R.base_ring().is_finite()) or self._f.degree() == 0

    def characteristic(self):
        """The characteristic.

        EXAMPLES::

            sage: R.<x> = GF(5)[]; R.quotient(x^2 + 2).characteristic()
            5
        """
        return self._R.characteristic()

    def order(self):
        """The number of elements (over a finite field).

        EXAMPLES::

            sage: R.<x> = GF(5)[]; R.quotient(x^2 + 2).order()
            25
        """
        q = self._R.base_ring().order()
        return q ** self._f.degree()

    cardinality = order

    def __contains__(self, x):
        if isinstance(x, QuotientElement):
            try:
                return x._S == self or bool(self(x) == x)
            except (TypeError, ValueError, ArithmeticError, NotImplementedError):
                return False
        if type(x).__name__ == "Expression" and type(self) is QuotientRing_:
            return False  # (only an explicit conversion takes a symbol)
        if _finite_polynomial(self._R, x) and x.base_ring().characteristic() == 1:
            return False
        if _is_absolute_nf_element(x):
            try:
                return bool(self(x) == x)
            except (TypeError, ValueError):
                return False
        if type(x).__name__ == "Series" and type(self) is QuotientRing_:
            # (a constant series over polynomials in this ring's variable, as Sage, or over RR;
            # not one that the conversion makes an element, its variable being this ring's)
            B, k = x._R._base, self._R.base_ring()
            if type(B).__name__ in ("_RealField", "RealField_") and not x._R._laurent:
                return k is _sa().QQ and _polynomial_member(self._R, x)
            if not any(x._c) and _ring_characteristic(B) in (0, k.characteristic()) and not (
                    type(B).__name__.startswith("PolynomialRing_") and x._prec is not None):
                return _polynomial_member(self._R, x)
            if x._R._laurent or any(x._c) and x._v or any(x._c[1:]):
                return False
            return (type(B).__name__.startswith("PolynomialRing_") and str(B.variable_name()) == str(self._R.variable_name())
                    and (not any(x._c) or x._c[0].degree() == 0) and (k is _sa().ZZ or B.base_ring() is _sa().ZZ or k.characteristic() == _ring_characteristic(B)))
        if type(self) is not QuotientRing_ and type(x).__name__ != "Series":
            kind, c = _layer(x)
            if kind == "constant":
                return c in self  # (a relative extension is a field: a constant polynomial of any ring is its value)
        return _polynomial_member(self._R, x)


class QuotientElement:
    """An element of a quotient R/(f), printed in the quotient's variable.

    EXAMPLES::

        sage: R.<x> = GF(97)[]; a = R.quotient(x^3 + 7, 'a').gen()
        sage: a^20062006, a^2006200620062006
        (80*a, 43*a^2)
        sage: R.<x> = ZZ[]; a = R.quotient(x^2 + 1, 'a').gen()
        sage: p = GF(7)['x'].gen(); 6*a + p, (p - a).parent().characteristic()
        (0, 7)
        sage: R.<x> = ZZ[]; w = R.quotient(x^3 + 2, 'w').gen(); 1/2/w, ~(w + 1)
        (-1/4*w^2, -w^2 + w - 1)
        sage: w*(1/2)*w, (w + w*(1/2)).parent().base_ring()
        (1/2*w^2, Rational Field)
        sage: ~w
        Traceback (most recent call last):
        ...
        ArithmeticError: element is non-invertible
    """

    __slots__ = ("_S", "_p")

    def __init__(self, S, p):
        self._S, self._p = S, p

    def parent(self):
        """The quotient ring.

        EXAMPLES::

            sage: R.<x> = QQ[]; R.quotient(x^2 + 1, 'i').gen().parent()
            Univariate Quotient Polynomial Ring in i over Rational Field with modulus x^2 + 1
        """
        return self._S

    def lift(self):
        """The representative of degree less than the modulus.

        EXAMPLES::

            sage: R.<x> = QQ[]; R.quotient(x^2 + 1, 'i')(x^3).lift()
            -x
        """
        return self._p

    def list(self):
        """The coefficients of the representative.

        EXAMPLES::

            sage: R.<x> = QQ[]; Q = R.quotient(x^2 + 1, 'i'); Q(x + 2).list(), Q(3).list(), Q(0).list()
            ([2, 1], [3, 0], [0, 0])
        """
        # (one coefficient per power below the modulus's degree, as Sage)
        c = self._p.list()
        n = self._S._f.degree()
        z = self._p.parent().base_ring()(0)
        return c + [z] * (n - len(c))

    def __repr__(self):
        return repr(self._S._display(self._p.list()))

    __str__ = __repr__

    def _latex_(self):
        from sage_all import latex
        return latex(self._S._display(self._p.list()))

    def _coerce(self, o):
        if isinstance(o, QuotientElement):
            return o if o._S == self._S else None
        if _only_converts(o, self._S._R):
            return None
        if isinstance(o, (list, tuple)):
            return None  # (S([0, 1]) converts, but a list is no element: w == [0, 1] is False)
        if type(self._S) is QuotientRing_ and _is_absolute_nf_element(o) and not _nf_base(self._S):
            # (Sage computes in K[X]/(f), which is not here: Q(a) or K(w) names the parent)
            return None
        if _nowhere_in_common(self._S, o) or type(o).__name__ == "_TowerPolynomial" and _another_variable(o, self._S._R):
            return None  # (S(o) would read x of QQ['s']['x'] as this ring's variable)
        if type(o).__name__ == "Expression" and type(self) is QuotientElement:
            return None
        if (_parents._is_a(o, _parents._OF_POLYNOMIALS) and type(getattr(o, "_num", o)).__name__ != "MPolynomial"
                and _parents._over_symbols(o.parent()) and not _parents._over_symbols(self._p.parent())):
            return None  # (a constant of SR['x'] converts, but has no common parent with self; one of SR['x,z'] has)
        try:
            return self._S(o)
        except (TypeError, ValueError, ArithmeticError):
            return None

    def __add__(self, o):
        self, o = _pair(self, o, "+")
        if o is None:
            return NotImplemented
        return type(self)(self._S, (self._p + o._p) % self._S._f)

    def __radd__(self, o):
        self, o = _pair(self, o, "+", True)
        return self.__add__(o)

    def __neg__(self):
        return type(self)(self._S, -self._p)

    def __sub__(self, o):
        self, o = _pair(self, o, "-")
        if o is None:
            return NotImplemented
        return type(self)(self._S, (self._p - o._p) % self._S._f)

    def __rsub__(self, o):
        self, o = _pair(self, o, "-", True)
        return (-self) + o

    def __mul__(self, o):
        self, o = _pair(self, o, "*")
        if o is None:
            return NotImplemented
        return type(self)(self._S, (self._p * o._p) % self._S._f)

    def __rmul__(self, o):
        self, o = _pair(self, o, "*", True)
        return self.__mul__(o)

    def __pow__(self, n, mod=None):
        if type(n) is not int:
            if n is None or isinstance(n, str) or type(n).__module__ == "_sage_padic" or _parents._is_a(n, _parents._OF_POLYNOMIALS):
                raise TypeError("unsupported operand type(s) for ** or pow(): '%s' and '%s'" % (type(self).__name__, type(n).__name__))
            try:
                # (an integral value of any kind; int(n) truncated 1/2 to 0)
                n = int(_sa().Integer(n))
            except ValueError:
                raise TypeError("the exponent %s is not an integer" % (n,)) from None
        if n < 0:
            return (~self) ** (-n)
        f = self._S._f
        r = self._S._R(1) % f
        b = self._p % f
        while n:
            if n & 1:
                r = (r * b) % f
            n >>= 1
            if n:
                b = (b * b) % f
        return type(self)(self._S, r)

    def __invert__(self):
        if not self._p and type(self._S) is not QuotientRing_:
            raise ZeroDivisionError("number field element division by zero")
        if self._S._R.base_ring() is _sa().ZZ and abs(self._S._f.leading_coefficient()) != 1:
            # (ZZ[x] division need not lower the degree)
            raise NotImplementedError("inversion requires a unit leading coefficient")
        return type(self)(self._S, _inverse_in(self._p, self._S._f))

    def _divide(self, o, reverse):
        a, b = _pair(self, o, "/", reverse)
        if b is None:
            return NotImplemented
        if reverse:
            a, b = b, a
        try:
            return a * ~b
        except ArithmeticError:
            if type(o) is float:
                # (Sage's, over RDF)
                raise ZeroDivisionError("element %r of quotient polynomial ring not invertible" % (b,))
            raise

    def __truediv__(self, o):
        return self._divide(o, False)

    def __rtruediv__(self, o):
        return self._divide(o, True)

    def __eq__(self, o):
        from _sage_nfpoly import Polynomial_nf
        if isinstance(o, Polynomial_nf):
            return NotImplemented
        if type(self._S) is QuotientRing_ and _is_absolute_nf_element(o) and not _nf_base(self._S):
            # (equal under the map between the same field's two forms; otherwise as rational numbers)
            if self._S.characteristic() != 0:
                return False
            c, d = self._p.list(), o.list()
            if not _same_number_field(self._S, o._K) and (len(c) > 1 or any(d[1:])):
                return False
            n = max(len(c), len(d))
            return all(x == y for x, y in zip(c + [0] * (n - len(c)), list(d) + [0] * (n - len(d))))
        if _nowhere_in_common(self._S, o):
            return False
        x = o
        if type(o).__name__ == "Series":
            return NotImplemented if o._over_quotient(self) is not None else False
        self, o = _pair(self, o, "==")
        if o is None:
            # (a multivariate polynomial or fraction answers itself)
            return NotImplemented if type(x).__name__ in ("MPolynomial", "MFraction", "Series") else False
        return self._p == o._p

    def __ne__(self, o):
        return not self == o

    def __hash__(self):
        # (its reduced representative's hash: equal to the hash of the constant or polynomial it equals)
        return hash(self._p)

    def __bool__(self):
        return bool(self._p)

    def is_zero(self):
        """Whether this is 0.

        EXAMPLES::

            sage: R.<x> = QQ[]; S = R.quotient(x^2 - 2, 'u'); (S.gen()^2 - 2).is_zero()
            True
        """
        return not self._p

    def is_one(self):
        """Whether this is 1.

        EXAMPLES::

            sage: R.<x> = QQ[]; S = R.quotient(x^2 - 2, 'u'); (S.gen()^2/2).is_one()
            True
        """
        return self == 1

    def minpoly(self, var="x"):
        """The minimal polynomial over the base field.

        EXAMPLES::

            sage: R.<x> = QQ[]; (R.quotient(x^2 + 1, 'i').gen() + 1).minpoly()
            x^2 - 2*x + 2
        """
        from _sage_poly import PolynomialRing
        n = self._S._f.degree()
        K = self._S._R.base_ring()
        powers = [self ** k for k in range(n + 1)]
        rows = [[c for c in (p.list() + [0] * n)[:n]] for p in powers]
        # the first linear dependency among 1, a, a^2, ...
        from _sage_matrix import matrix as _m
        import _sage_ffmat
        for d in range(1, n + 1):
            M = _m(K, rows[:d + 1])
            k = M.left_kernel()
            if k.dimension() > 0:
                c = list(k.basis()[0])
                c = [x / c[-1] for x in c]
                return PolynomialRing(K, var)(c)
        return self._S._f.change_ring(K) if hasattr(self._S._f, "change_ring") else self._S._f
