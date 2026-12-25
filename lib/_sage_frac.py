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
        if not _base_is_domain(R.base_ring()):
            raise TypeError("the fraction field of %r is not defined: its coefficients are not an integral domain" % (R,))
        _FIELDS[k] = _FractionField(R)
    return _FIELDS[k]


from _parents import ParentMethods as _ParentMethods  # Sage's generic parent methods (defaults)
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
        """
        R = self._R
        if isinstance(num, FractionFieldElement) and den is None and num._num.parent() == R:
            return num
        if den is None and type(R).__name__ == "_TowerRing" and R._takes_symbols():
            t = _sys.modules["_sage_mpoly"]._frac_more()._into_symbol_fractions(self, num)
            if t is not None:
                return t
        if isinstance(num, FractionFieldElement) and den is None:
            # from another fraction field: numerator and denominator
            # converted, and a denominator that vanishes refused (QQ(t)'s
            # 1/5 was returned unchanged by GF(5)(t), the systematic
            # review's R2-EXT-F9)
            f = self._quotient(num._num, R(1)), self._quotient(num._den, R(1))
            if not f[1]:
                raise ZeroDivisionError("the denominator of %r is zero in %r" % (num, self))
            return f[0] / f[1]
        if den is None and hasattr(num, "_num") and hasattr(num, "_den"):
            # (a fraction in several variables, of which it has this one)
            return self(num._num) / self(num._den)
        if den is None and type(num).__name__ == "MPolynomial":
            from _sage_poly import _mpoly_coeffs
            # (over ZZ by QQ[x], whose denominators are cleared: x/2)
            P = _sa().PolynomialRing(_sa().QQ, str(R.variable_name())) if _over_zz(R) and not num._ring.characteristic() else R
            return self._quotient(P(_mpoly_coeffs(num, str(R.variable_name()))), R(1))
        if den is None and _over_zz(R) and (isinstance(num, _F) or type(num).__name__ == "Rational"):
            # (F(1/2) is 1/2 in Frac(ZZ[x]))
            q = _F(num)
            return FractionFieldElement(R(q.numerator), R(q.denominator))
        return self._quotient(num, R(1) if den is None else den)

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

    def __contains__(self, x):
        """Whether x equals an element of the field.

        EXAMPLES::

            sage: F = ZZ['x'].fraction_field(); x = QQ['x'].gen()
            sage: x/2 in F, 1/x in F, QQ['y'].gen() in F, 1/2 in ZZ['x']
            (True, True, False, False)
        """
        try:
            return bool(self(x) == x)
        except (TypeError, ValueError, ArithmeticError, NotImplementedError):
            return False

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
        return self(self._R.gen())

    def is_field(self, proof=True):
        """True.

        EXAMPLES::

            sage: QQ['x'].fraction_field().is_field()
            True
        """
        return True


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


def _tower(x):
    """Whether x is made of polynomials over a polynomial ring (_sage_tower),
    which have their own coercion."""
    if isinstance(x, FractionFieldElement):
        x = x._num
    elif isinstance(x, QuotientElement):
        x = x._p
    return type(x).__name__ == "_TowerPolynomial"


def _over_sr(R):
    """Whether R is a ring of polynomials over SR, or over the fractions of one."""
    return R.base_ring() is _sa().SR or type(R).__name__ == "_TowerRing" and R._takes_symbols()


def _pair(a, b, op, reverse=False):
    """Coerce a fraction or quotient and its operand before operating."""
    fraction = isinstance(a, FractionFieldElement)
    if fraction and _tower(a) and _sys.modules["_sage_tower"]._several(b):
        return a, None  # (a vector or a list isn't a polynomial's coefficients)
    if not fraction and type(b) is type(a):
        if b._S is a._S:
            return a, b
        if type(a._S) is QuotientRing_ and type(b._S) is QuotientRing_:
            return _quotient_pair(a, b, op, reverse)
    if _is_vector_or_matrix(b):
        return a, None  # (no polynomial's coefficients: the vector or matrix multiplies its entries, or refuses)
    if not fraction and isinstance(b, FractionFieldElement) and _is_number_field(a.parent()):
        return a, None  # (the fraction decides, over the relative field or its base)
    if op == "==" and isinstance(b, (float, complex)) and not hasattr(b, "parent") and not b:
        # (Python's 0.0 and 0j are equal to the zero of every ring, over GF(p) too, as in Sage)
        return a, None if (a._num if fraction else a._p) else a
    if fraction and type(b).__name__ in ("MPolynomial", "MFraction"):
        P = a._num.parent()
        if type(a._num).__name__ == "_TowerPolynomial" and P._field and P._inner.base_ring() is _sa().SR:
            from _sage_frac_more import _beside_symbols
            return a, _beside_symbols(a.parent(), b)  # (y of SR[x, y] beside a fraction of Frac(SR[x])[y])
        # (x of QQ[x, y] beside a fraction of QQ[x][y] is one of its polynomials; else its own arithmetic)
        return a, a._coerce(b) if _tower(a) and not _sys.modules["_sage_mpoly"]._over_symbols(b) else None
    if not fraction and type(b).__name__ in ("MPolynomial", "MFraction", "QuotientRingElement"):
        # (a polynomial in the quotient's variable alone meets it over their common base ring)
        try:
            t = _meet_quotient(a, b)
        except NotImplementedError:
            t = a, a._coerce(b)
        return (a, None) if t is None else t or _no_common_parent(a, b, op, reverse)
    if not fraction and (_tower(a) or _tower(b)):
        # (polynomials over a polynomial ring: their own coercion)
        return a, a._coerce(b)
    R = a._num.parent() if fraction else a._S._R
    if fraction and (type(R).__name__ == "_TowerRing" or _tower(b)):
        t = _sys.modules["_sage_mpoly"]._frac_more()._one_symbol_parent(a, b)
        if t:
            return t if isinstance(t[0], FractionFieldElement) else (a, None)  # (x beside y: y's own arithmetic)
        if t is False:
            return _no_common_parent(a, b, op, reverse)
    if fraction and type(b).__name__ in ("_RelativeElement", "_TowerElement"):
        K, k = b.parent(), R.base_ring()
        if k is _sa().QQ or k is _sa().ZZ or k is K.base_field():
            # (an element b of K and a fraction over QQ meet in Frac(K[X]): b/X is b*(1/X))
            P = K[R.variable_name()]
            return (FractionFieldElement(P(a._num.list()), P(a._den.list())), FractionFieldElement(P([b]), P(1), False))
    K = _wider_exact_field(R, b)
    if K is not None and fraction:
        S = R.change_ring(K)
        F = FractionField_(S)
        return F(S(a._num), S(a._den)), F(S(b))
    if fraction:
        return _fraction_pair(a, b, op, reverse)
    m = _algebraic_quotient(a, b, op, reverse)
    if m is not None:
        return m
    wider = _wider_coefficients(R, b)
    if wider is not None:
        # (Sage computes in the quotient ring over b's field, which Sagebrush doesn't have here: == only needs the coefficients)
        if op != "==":
            _not_together(a, b, reverse)
        K, wider = wider
        # (converted first, as Sage: 1/3 in QQ[x]/(f) is RDF(1/3))
        try:
            c, f = [K(x) for x in a._p.list()], [K(x) for x in a._S._f.list()]
        except (TypeError, ValueError):
            return a, None  # (a number that isn't real, beside a real field)
        while len(wider) >= len(f):
            # (modulo f, as Sage's quotient ring does)
            q = wider.pop() / f[-1]
            for i, u in enumerate(f[:-1], len(wider) + 1 - len(f)):
                wider[i] -= q * u
        n = max(len(c), len(wider))
        return a, a if all(x == y for x, y in zip(c + [0] * (n - len(c)), wider + [0] * (n - len(wider)))) else None
    ff = _sys.modules.get("_sage_ff")
    if op == "/" and not reverse and ff is not None and isinstance(b, ff.Polynomial_ff) and not _base_is_domain(b.base_ring()):
        raise TypeError("self must be an integral domain")
    C = _wider_base(R, b, op)
    if C is not None:
        P = R.change_ring(C)
        Q = P.quotient(a._S._f.change_ring(C), a._S._name)
        if _is_any_polynomial(b):
            v = b.change_ring(C)
        else:
            # (between two extension fields, by their embedding)
            v = P(ff._ff_pair(C.zero(), b, op)[1] if ff is not None and isinstance(b.parent(), ff.FiniteField_ext) else C(b))
        return Q(a._p.change_ring(C)), Q(v)
    if not isinstance(b, QuotientElement) and not _finite_polynomial(R, b) and not _maps_into(R, b):
        return _no_common_parent(a, b, op, reverse) if hasattr(b, "parent") else (a, None)
    if not _finite_polynomial(R, b):
        # Reflected sums, differences and products delegate to the
        # forward operation, which does its own coercion.
        if reverse and op != "/":
            return a, b
        return a, a._coerce(b)
    P, B = b.parent(), b.base_ring()
    if op == "/" and not reverse and not P.is_integral_domain():
        raise TypeError("self must be an integral domain")
    # A quotient needs a nonzero modulus after reduction.
    if B.characteristic() == 1 or not _compatible(R, b):
        return _no_common_parent(a, b, op, reverse)
    S = P.quotient(a._S._f.change_ring(B), a._S._name)
    return S(a._p.change_ring(B)), S(b)


def _exact_meet(B, P):
    """The common ring of the base rings B and P (None: there is none);
    NotImplementedError for an inexact one, over which there are no
    fractions or quotients here."""
    from _sage_mpoly import _common_base
    C = _common_base(B, P)
    if C is not None and C is not B and (C is _sa().SR or not getattr(C, "is_exact", getattr(getattr(C, "base_ring", bool)(), "is_exact", bool))()):
        raise NotImplementedError("fractions and quotients over %s are not available in sagebrush yet" % (C,))
    return C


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
    C = _exact_meet(B, P)
    if C is None or C.characteristic() == 1 and B.characteristic() != 1:
        return False
    if C is not B and C != B:
        T = PolynomialRing(C, str(R.variable_name()))
        Q = QuotientRing_(T, _over(Q._f, T), Q._name)
        a = Q(_over(a._p, T))
    return a, Q(_over(b, Q._R) if S is not None else Q._R(C(b)))


def _no_common_parent(a, b, op, reverse):
    """Sage's TypeError for a OP b (b OP a when reverse); for ==, (a, None):
    elements without a common parent are unequal."""
    if op == "==":
        return a, None
    from _sage_ff import _no_coercion
    if reverse:
        _no_coercion(op, b, a)
    _no_coercion(op, a, b)


def _is_vector_or_matrix(b):
    t = type(b)
    return t.__module__ in ("_sage_ffmat", "_sage_matrix") and (
        t.__name__ in ("FFVector", "FFMatrix") or (isinstance(b, list) and hasattr(b, "base_ring")) or hasattr(b, "nrows"))


def _not_together(a, b, reverse):
    """Refuse a OP b (b OP a when reverse), which Sage has a common parent for."""
    x, y = repr(a.parent()), repr(b.parent()) if hasattr(b, "parent") else "<class '%s'>" % type(b).__name__
    raise NotImplementedError("arithmetic with %s and %s together is not available in sagebrush yet" % ((y, x) if reverse else (x, y)))


def _wider_exact_field(R, b):
    """The field of b, a number field's element, an algebraic number, or a polynomial in R's
    variable over such a field, for R over ZZ or QQ; None for anything else."""
    from _sage_poly import ZZ, QQ
    if isinstance(b, (int, _F, FractionFieldElement, QuotientElement)) or (R.base_ring() is not ZZ and R.base_ring() is not QQ) \
            or not callable(getattr(type(b), "parent", None)):
        return None
    K = b.parent()
    if type(b).__name__.startswith("Polynomial"):
        if K.variable_name() != R.variable_name():
            return None
        K = K.base_ring()
    return K if _is_number_field(K) or repr(K) in ("Algebraic Field", "Algebraic Real Field") else None


def _is_any_polynomial(b):
    from _sage_poly import _is_polynomial
    ff = _sys.modules.get("_sage_ff")
    return _is_polynomial(b) or (ff is not None and isinstance(b, ff.Polynomial_ff))


def _wider_base(R, b, op):
    """The ring C where the base of R and that of b, a polynomial in R's variable, a residue, a finite
    field's element or a rational number, meet, if it isn't R's own: GF(25) for GF(5) and GF(25), Zmod(5)
    for Zmod(10) and Zmod(5), QQ for ZZ and QQ.  Else None."""
    from _sage_poly import ZZ, QQ
    ff = _sys.modules.get("_sage_ff")
    B = R.base_ring()
    if _is_any_polynomial(b):
        if b.parent().variable_name() != R.variable_name():
            return None
        if _finite_polynomial(R, b):
            return None  # (_pair decides)
        A = b.base_ring()
        z = A(0)
    elif ff is not None and isinstance(b, (ff.IntegerMod, ff.FiniteFieldElement)):
        A, z = b.parent(), b
    elif isinstance(b, _F) and hasattr(b, "parent"):
        A, z = QQ, b
    else:
        return None
    known = lambda K: K is ZZ or K is QQ or (ff is not None and ff._is_ff_base(K))
    if A is B or A is ZZ or not known(A) or not known(B):
        return None
    C = _common_base(B, A, B(0), z, op, False)
    # (no quotient ring over the zero ring)
    return None if C is None or C is B or C.characteristic() == 1 else C


def _wider_coefficients(R, b):
    """(K, the coefficients in K of b), b an inexact number or a polynomial in R's variable over such a field K,
    for R over ZZ, QQ, a number field, AA or QQbar; None for anything else, and for b over RealField(p), which
    has no coercion from a quotient ring (RDF and the complex fields do)."""
    from _sage_poly import ZZ, QQ
    B = R.base_ring()
    if not (B is ZZ or B is QQ or _algebraic_rank(B)) or isinstance(b, (int, _F, QuotientElement)):
        return None
    poly = type(b).__name__.startswith("Polynomial")
    if not _is_inexact(b) and not (poly and "-adic Field" in repr(b.parent().base_ring())):
        return None
    if poly:
        if b.parent().variable_name() != R.variable_name():
            return None
        K, coefficients = b.parent().base_ring(), b.list()
    else:
        # (a Python float or complex, or a NumPy one: in RDF or CDF)
        K = b.parent() if callable(getattr(b, "parent", None)) else _sa().CDF if isinstance(b, complex) else _sa().RDF
        coefficients = [K(b)] if b else []
    return None if repr(K).startswith("Real Field with") else (K, coefficients)


def _algebraic_quotient(a, b, op, reverse):
    """a, in the quotient ring B[x]/(f), and b, a number or a polynomial over A, in C[x]/(f) for the field C where
    A and B meet, one of them a number field, AA or QQbar; None for anything else.

    EXAMPLES::

        sage: x = QQ['x'].gen(); t = QQ['x'].quotient(x^2 + 1, 't').gen(); w = QuadraticField(2, 'w').gen()
        sage: (t + w)*(t - w), 1/(t + w), t + AA(0) == QQ['y'].gen(), ((t + AA(0))*QQbar(I)).parent().base_ring()
        (-3, -1/3*t + 1/3*w, False, Algebraic Field)
    """
    if type(a._S) is not QuotientRing_ or isinstance(b, (int, _F, FractionFieldElement, str, list, tuple, dict)) or not callable(getattr(type(b), "parent", None)):
        return None
    R, S, A = a._S._R, None, b.parent()
    B = R.base_ring()
    if type(b).__name__ in ("Polynomial", "Polynomial_ff", "Polynomial_nf"):
        S, A = A, A.base_ring()
    ff = _sys.modules.get("_sage_ff")
    if not (_algebraic_rank(A) or _algebraic_rank(B) and (S is not None or ff is not None and ff._is_ff_base(A))):
        return None
    C = None if S is not None and S.variable_name() != R.variable_name() else _common_base(B, A, B(0), A(0), op, False)
    if C is None:
        return _no_common_parent(a, b, op, reverse)
    P = _ring_over(C, R, S)
    Q = a._S if P is R else QuotientRing_(P, _over(a._S._f, P), a._S._name)
    return QuotientElement(Q, _over(a._p, P)), QuotientElement(Q, (P(C(b)) if S is None else _over(b, P)) % Q._f)


def _maps_into(R, b):
    """Whether b, an operand of a quotient of the polynomial ring R, may go through
    R(b): not a string or a container, nor a polynomial, residue or number of the
    known families without a coercion into R."""
    from _sage_poly import ZZ, QQ, _is_polynomial
    ff = _sys.modules.get("_sage_ff")
    if isinstance(b, (str, list, tuple, dict)):
        return False
    if isinstance(b, FractionFieldElement):
        return False  # (Frac(B[x]) has no map to B[x]/(f): 1/f has no image)
    B = R.base_ring()
    finite = ff is not None and ff._is_ff_base(B)
    if not (finite or B is ZZ or B is QQ):
        return not _is_inexact(b)
    if _is_inexact(b) or (finite and _is_foreign(b, R, True)):
        return False
    if _is_polynomial(b) or (ff is not None and isinstance(b, ff.Polynomial_ff)):
        if b.parent().variable_name() != R.variable_name():
            return False
        A, z = b.base_ring(), b.base_ring()(0)
    elif ff is not None and isinstance(b, (ff.IntegerMod, ff.FiniteFieldElement)):
        A, z = b.parent(), b
    else:
        # (QQ has no map to Zmod(n)[x]/(f); into ZZ[x]/(f), R(b) decides)
        return not finite or not isinstance(b, _F)
    return A is ZZ or _common_base(B, A, B(0), z, "+", False) is B


def _common_base(A, B, a, b, op, domain=True):
    """The ring where the bases A and B of two polynomial rings (or a base and a
    scalar's parent) meet, each of them ZZ, QQ, Zmod(n) or a finite field, if it
    is an integral domain (or domain is False); else None. a and b are elements of
    A and B. Number fields, QQbar and AA too: with ZZ and QQ, a field in its
    relative extensions, one with an embedding in AA or QQbar, and AA in QQbar."""
    from _sage_poly import ZZ, QQ
    if A is B:
        return A
    x, y = _algebraic_rank(A), _algebraic_rank(B)
    if x or y:
        if x and y:
            if x == y == 1:
                return A if _extends(A, B) else B if _extends(B, A) else None
            if x > 1 and y > 1:
                return A if x > y else B
            # (a number field with its embedding: QuadraticField(2) in AA and QQbar, QuadraticField(-1) in QQbar)
            C, K = (A, B) if x > y else (B, A)
            return C if C.has_coerce_map_from(K) else None
        A, B = (A, B) if x else (B, A)
        return A if B is ZZ or B is QQ else None
    if A is ZZ or B is ZZ:
        C = B if A is ZZ else A
    elif A is QQ or B is QQ:
        # (nothing of positive characteristic meets QQ)
        return None
    else:
        import _sage_ff
        if isinstance(A, _sage_ff.FiniteField_ext) and isinstance(B, _sage_ff.FiniteField_ext):
            try:
                C = _sage_ff._ff_pair(a, b, op)[0].parent()
            except TypeError:
                return None
        else:
            from _sage_ffmat import _mod_pushout
            C = _mod_pushout(A, B)
            if C is None:
                return None
    return C if not domain or _base_is_domain(C) else None


def _over(p, P):
    """The polynomial p in the ring P, in the same variable over a ring that p's base ring maps to."""
    C = P.base_ring()
    return p if p.parent() is P or p.base_ring() is C else P([C(c) for c in p.list()])


def _ring_over(C, R, S=None):
    """The ring of polynomials over C in R's variable: R itself or S, another ring in it, if over C."""
    for T in (R, S):
        if T is not None and T.base_ring() is C:
            return T
    return R.change_ring(C) if hasattr(R, "change_ring") else _sa().PolynomialRing(C, R.variable_name())


def _is_number_field(K):
    """Whether K is a number field: absolute, a relative extension or a tower."""
    return type(K).__name__.startswith(("NumberField", "_TowerField"))


def _extends(L, K):
    """Whether the number field L is a relative extension of K, in one step or more."""
    while type(L).__name__ in ("NumberField_relative", "_TowerField"):
        L = L.base_field()
        if L is K:
            return True
    return False


def _algebraic_rank(K):
    """1 for a number field, 2 for AA, 3 for QQbar, 0 for any other ring."""
    from _sage_poly import ZZ, QQ
    ff = _sys.modules.get("_sage_ff")
    if K is ZZ or K is QQ or (ff is not None and ff._is_ff_base(K)):
        return 0
    return 1 if _is_number_field(K) else {"Algebraic Real Field": 2, "Algebraic Field": 3}.get(repr(K), 0)


def _quotient_pair(a, b, op, reverse):
    """a and b, elements of two quotient rings A[x]/(f) and B[x]/(g), in one of them over the ring C where
    A and B meet: the one whose modulus divides the other's in C[x], and the left operand's if they are equal
    there.  (Sage takes the modulus that divides without looking at the bases: over ZZ for x in ZZ[x]/(f)
    and y in QQ[x]/(f), where y = 1/2 has no image.)

    EXAMPLES::

        sage: R.<x> = QQ[]; t = R.quotient(x^2 + 1, 't').gen(); u = R.quotient(x^4 - 1, 'u').gen()
        sage: t + u, t == u, (u + t).parent()
        (2*t, True, Univariate Quotient Polynomial Ring in t over Rational Field with modulus x^2 + 1)
        sage: s = ZZ['x'].quotient(ZZ['x'].gen()^2 + 1, 's').gen(); (s + 1/2) - s, s == s + QQ(0)
        (1/2, True)
        sage: t + R.quotient(x^2 + 2, 'v').gen()
        Traceback (most recent call last):
        ...
        TypeError: unsupported operand parent(s) for +: 'Univariate Quotient Polynomial Ring in t over Rational Field with modulus x^2 + 1' and 'Univariate Quotient Polynomial Ring in v over Rational Field with modulus x^2 + 2'
    """
    S, T = a._S, b._S
    if S == T:
        return a, QuotientElement(S, b._p)
    A, B = S._R.base_ring(), T._R.base_ring()
    if S._R.variable_name() != T._R.variable_name():
        return _no_common_parent(a, b, op, reverse)
    from _sage_poly import ZZ, QQ
    ff = _sys.modules.get("_sage_ff")
    known = lambda K: K is ZZ or K is QQ or _algebraic_rank(K) or (ff is not None and ff._is_ff_base(K))
    C = A if A is B or S._R == T._R else _common_base(A, B, A(0), B(0), op, False) if known(A) and known(B) else None
    if C is None or C.characteristic() == 1 or C != A and C != B and type(C).__name__ != "IntegerModRing_":
        return _no_common_parent(a, b, op, reverse)  # (GF(4) and GF(8): in no quotient that both map to by themselves)
    P = _ring_over(C, S._R, T._R)
    move = lambda p: _over(p, P)
    f, g = move(S._f), move(T._f)
    if f == g and S._name == T._name and (P is S._R or P is T._R):
        Q = S if P is S._R else T  # (the ring one of them is in already, not another one equal to it)
    elif not g % f and not (reverse and not f % g):
        Q = S if P is S._R else QuotientRing_(P, f, S._name)
    elif not f % g:
        Q = T if P is T._R else QuotientRing_(P, g, T._name)
    else:
        # (modulo the gcd of f and g, for quotients of one name over a field)
        from _sage_frac_more import _meet_quotients
        t = _meet_quotients(a, b)
        return _no_common_parent(a, b, op, reverse) if t[1] is None else t
    return QuotientElement(Q, move(a._p) % Q._f), QuotientElement(Q, move(b._p) % Q._f)


def _fraction_pair(a, b, op, reverse):
    """The fraction a and the other operand b of a OP b (b OP a when reverse), both
    in their common fraction field; (a, None) if b is not classified, or for == if
    there is none; else Sage's TypeError.

    The parents decide, never the values: the conversion R(b) also takes a residue
    of another characteristic (by its lift), a polynomial in another variable (by
    its coefficients) and a real number (as an exact rational), and none of them is
    a coercion.

    EXAMPLES::

        sage: F = GF(5)['x'].fraction_field(); F(1) + Zmod(10)(3), F(1) == GF(7)(1)
        (4, False)
        sage: F(1) + GF(7)(3)
        Traceback (most recent call last):
        ...
        TypeError: unsupported operand parent(s) for +: 'Fraction Field of Univariate Polynomial Ring in x over Finite Field of size 5' and 'Finite Field of size 7'
        sage: QQ['y'].gen() * QQ['x'].fraction_field()(1)
        Traceback (most recent call last):
        ...
        TypeError: unsupported operand parent(s) for *: 'Univariate Polynomial Ring in y over Rational Field' and 'Fraction Field of Univariate Polynomial Ring in x over Rational Field'
        sage: (GF(5)['x'].fraction_field()(1) + GF(25, 'b')['x'].gen()).parent()
        Fraction Field of Univariate Polynomial Ring in x over Finite Field in b of size 5^2
        sage: QQ['x'].fraction_field()(1/3) == RR(1/3)
        True
    """
    R = a._num.parent()
    fraction = isinstance(b, FractionFieldElement)
    if fraction and b._num.parent() is R:
        return a, b
    if any(type(u).__name__ == "_TowerPolynomial" for u in (a._num, b._num if fraction else b)):
        # (polynomials over QQ[x] or Frac(QQ[x]), _sage_tower.py: their own coercion decides, from their side
        # where this one gives None)
        if not fraction and _finite_polynomial(R, b):
            return _no_common_parent(a, b, op, reverse)  # (a residue has no lift to QQ[x])
        if type(b).__name__ == "Expression" and a._num.parent()._takes_symbols():
            return a, a._coerce(b)
        if not fraction and (not _tower(a) or type(b).__name__ == "_TowerPolynomial" and b.parent().base_ring() == a.parent()):
            return a, None  # (a nested polynomial's own arithmetic: R(b) would read its variable as a number)
        return (a, b) if fraction or reverse and op != "/" else (a, a._coerce(b))
    from _sage_poly import ZZ, QQ, _is_polynomial
    ff = _sys.modules.get("_sage_ff")
    B = R.base_ring()
    finite = ff is not None and ff._is_ff_base(B)
    if fraction or _is_polynomial(b) or (ff is not None and isinstance(b, ff.Polynomial_ff)) or type(b).__name__ == "Polynomial_nf":
        S = b._num.parent() if fraction else b.parent()
        if op == "/" and not reverse and not fraction and not _base_is_domain(S.base_ring()):
            raise TypeError("self must be an integral domain")
        if S.variable_name() != R.variable_name():
            return _no_common_parent(a, b, op, reverse)
        A = S.base_ring()
    elif ff is not None and isinstance(b, (ff.IntegerMod, ff.FiniteFieldElement)):
        S, A = None, b.parent()
    elif _is_inexact(b):
        import _sage_rpoly
        return _sage_rpoly.fraction_pair(a, b, op, reverse)
    elif isinstance(b, QuotientElement) and b.parent() is not B and not _is_number_field(b.parent()):
        return _no_common_parent(a, b, op, reverse)
    elif not isinstance(b, (int, _F, str, list, tuple, dict)) and callable(getattr(type(b), "parent", None)) and _algebraic_rank(b.parent()):
        S, A = None, b.parent()
    elif isinstance(b, (str, list, tuple, dict)):
        # (R(b) reads these; only an explicit conversion does)
        return a, None
    elif isinstance(b, (int, _F)):
        if finite and isinstance(b, _F) and b.denominator % int(B.characteristic()) == 0:
            if op == "==" or not hasattr(b, "parent"):
                # (no value, so not equal; a Python Fraction: Python's own TypeError)
                return a, None
            # (QQ maps to Frac(GF(p)[x]) where the denominator allows it; Sage 10.10
            # raises this over GF(p^k) and crashes over GF(p))
            raise ZeroDivisionError("fraction field element division by zero")
        return a, a._coerce(b)
    elif _is_foreign(b, R, finite):
        return _no_common_parent(a, b, op, reverse)
    else:
        return a, a._coerce(b)
    if _is_inexact_ring(R) or S is not None and _is_inexact_ring(S):
        import _sage_rpoly
        return _sage_rpoly.fraction_pair(a, b, op, reverse)
    known = lambda K: K is ZZ or K is QQ or _algebraic_rank(K) or (ff is not None and ff._is_ff_base(K))
    if not known(A) or not known(B):
        if S is None:
            return _no_common_parent(a, b, op, reverse)
        if not fraction:
            return a, a._coerce(b)
        if S == R:
            return a, b
        return _no_common_parent(a, b, op, reverse)
    C = _common_base(B, A, B(0), A(0) if S is not None else b, op)
    if C is None and S is None and _is_number_field(A) and _algebraic_rank(B):
        # (Sage takes the rational elements of any number field into a fraction field of characteristic 0)
        try:
            b, A, C = B(_sa().QQ(b)), B, B
        except (TypeError, ValueError):
            pass
    if C is None:
        return _no_common_parent(a, b, op, reverse)
    P = _ring_over(C, R, S)
    F = FractionField_(P)
    move = lambda n, d: (_over(n, P), _over(d, P))
    u = a if C is B else F(*move(a._num, a._den))
    if fraction:
        v = b if A is C else F(*move(b._num, b._den))
    elif S is not None:
        v = F(_over(b, P))
    else:
        # (between two extension fields, by their embedding)
        v = F(ff._ff_pair(C.zero(), b, op)[1] if ff is not None and isinstance(A, ff.FiniteField_ext) else P(C(b)) if A is not C and _algebraic_rank(C) else b)
    if finite is False and ff is not None and op == "/" and not (u if reverse else v):
        # The specialized odd prime fraction field gives no message.
        if isinstance(C(1), ff.IntegerMod_int) and C.characteristic() != 2:
            raise ZeroDivisionError
    return u, v


def _is_foreign(b, R, finite):
    """Whether b, of none of the families _fraction_pair knows, has no common parent
    with Frac(R) although R(b) may convert it: a polynomial without R's variable, or,
    with R over a finite field, anything of characteristic 0 not over ZZ (a number
    field's element, a p-adic, algebraic or symbolic number)."""
    if not callable(getattr(type(b), "parent", None)):
        return False
    P = b.parent()
    name = type(b).__name__
    if name.startswith("Polynomial"):
        if P.variable_name() != R.variable_name():
            return True
    elif name == "MPolynomial" and R.variable_name() not in P.variable_names():
        return True
    if not finite:
        return False
    if name == "Expression" or type(b).__module__ in ("_sage_padic", "_sage_padic_ext"):
        return True
    try:
        return P.characteristic() == 0 and P.base_ring() is not _sa().ZZ
    except (AttributeError, NotImplementedError):
        return False


def _is_inexact_ring(R):
    """Whether R is a ring of polynomials over an inexact field."""
    rpoly = _sys.modules.get("_sage_rpoly")
    return rpoly is not None and issubclass(type(R), rpoly.PolynomialRingInexact)


def _is_inexact(b):
    """Whether b is an inexact number (a Python float or complex too) or a polynomial over an inexact field."""
    import _sage_ff
    # (a class derived from float too: numpy's float64)
    if isinstance(b, (float, complex)) or _sage_ff._inexact(b) is not None:
        return True
    rpoly = _sys.modules.get("_sage_rpoly")
    return rpoly is not None and rpoly.is_inexact_polynomial(b)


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
    # (a leading minus sign is fine: -1/x^2)
    return "+" not in s[1:] and "-" not in s[1:]


def _unordered(p):
    # (over a number field, QQbar or a complex field a leading minus sign isn't, as in Sage: (-1)/x)
    if type(p).__name__ == "PolynomialInexact":
        return "Complex" in repr(p.base_ring())
    return type(p).__name__ in ("Polynomial", "Polynomial_ff", "Polynomial_nf") and _algebraic_rank(p.base_ring()) in (1, 3)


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


class FractionFieldElement:
    """A quotient of polynomials in lowest terms, the denominator monic
    (over a field; over ZZ the gcd, content included, is cancelled).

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
        if not den:
            raise ZeroDivisionError("fraction field element division by zero")
        # Inexact coefficients retain the supplied numerator and denominator
        # until an explicit reduce(). Never cancel near-equal factors.
        if (type(num).__name__ == "PolynomialInexact" or
                type(num).__name__ == "_TowerPolynomial" and num.parent()._takes_symbols()):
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
                    num, den = num * (1 / k), den.parent()(1)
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
    def _monic_pair(num, den):
        g = num.gcd(den)
        if g.degree() > 0:
            num, den = num // g, den // g
        lc = den.leading_coefficient()
        if lc != 1:
            inv = 1 / _F(lc) if isinstance(lc, (int, _F)) or type(lc).__name__ in ("Integer", "Rational") else 1 / lc
            num, den = num * inv, den * inv
        return num, den

    def reduce(self):
        """Cancel common factors and normalize the denominator in place.

        EXAMPLES::

            sage: w = RR['w'].gen(); f = (w + 3)/(w^2 - 9)
            sage: f.reduce(); f
            1.00000000000000/(w - 3.00000000000000)
        """
        if type(self._num).__name__ == "PolynomialInexact":
            # The product was rounded in the real field. Use that same
            # arithmetic for remainders, without a tolerance for near roots.
            n, d = self._num, self._den
            a, b = n, d
            while b:
                a, b = b, a._quo_rem(b)[1]
            if a.degree() > 0:
                u, r = n._quo_rem(a)
                v, s = d._quo_rem(a)
                if not r and not s:
                    n, d = u, v
            lc = d.leading_coefficient()
            self._num, self._den = n / lc, d / lc
        elif type(self._num).__name__ == "_TowerPolynomial" and self._num.parent()._takes_symbols():
            self._num, self._den = self._monic_pair(self._num, self._den)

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
        if not self._num:
            return "0"  # (0/den over an inexact field, where nothing is cancelled)
        n, d = _plain_repr(self._num), _plain_repr(self._den)
        if not _atomic_num(n) or n[0] == "-" and _unordered(self._num):
            n = "(" + n + ")"
        if not _atomic_den(d):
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
        # (_fraction_pair has decided fractions, residues, polynomials over
        # ZZ, QQ, Zmod(n) and the finite fields, and inexact numbers)
        R = self._num.parent()
        if _over_zz(R) and (isinstance(o, _F) or type(o).__name__ == "Rational"):
            # a rational number in Frac(ZZ[x]): F(x) + 1/2 is (2*x + 1)/2
            q = _F(o)
            return FractionFieldElement(R(q.numerator), R(q.denominator), False)
        if _foreign_nf_operand(o, R) or isinstance(o, _sa()._Expr) and not _over_sr(R):
            # (a symbolic o is no element of R, whose conversion would read any one symbol as the variable: the
            # two meet in SR, or nowhere; over SR it is a constant)
            return None
        try:
            return FractionFieldElement(R(o), R(1), False)
        except (TypeError, ValueError, ArithmeticError):
            return None

    def __add__(self, o):
        self, o = _pair(self, o, "+")
        if o is None:
            return NotImplemented
        if type(self._num).__name__ == "PolynomialInexact":
            return self._num._fraction_op(self, o, "+")
        return FractionFieldElement(self._num * o._den + o._num * self._den, self._den * o._den)

    def __radd__(self, o):
        self, o = _pair(self, o, "+", True)
        return NotImplemented if o is None else o + self if isinstance(o, FractionFieldElement) else self + o

    def __neg__(self):
        if type(self._num).__name__ == "PolynomialInexact":
            return self._num._monic_fraction(-self._num, self._den)
        return FractionFieldElement(-self._num, self._den, False)

    def __sub__(self, o):
        self, o = _pair(self, o, "-")
        if o is None:
            return NotImplemented
        return self + (-o)

    def __rsub__(self, o):
        self, o = _pair(self, o, "-", True)
        return NotImplemented if o is None else o - self if isinstance(o, FractionFieldElement) else -self + o

    def __mul__(self, o):
        self, o = _pair(self, o, "*")
        if o is None:
            return NotImplemented
        if type(self._num).__name__ == "PolynomialInexact":
            return self._num._fraction_op(self, o, "*")
        return FractionFieldElement(self._num * o._num, self._den * o._den)

    def __rmul__(self, o):
        self, o = _pair(self, o, "*", True)
        return NotImplemented if o is None else o * self if isinstance(o, FractionFieldElement) else self * o

    def __truediv__(self, o):
        self, o = _pair(self, o, "/")
        if o is None:
            return NotImplemented
        if type(self._num).__name__ == "PolynomialInexact":
            return self._num._fraction_op(self, o, "/")
        return FractionFieldElement(self._num * o._den, self._den * o._num)

    def __rtruediv__(self, o):
        self, o = _pair(self, o, "/", True)
        return NotImplemented if o is None else o / self

    def __pow__(self, n):
        n = int(n)
        if n and type(self._num).__name__ == "PolynomialInexact":
            a, b = (self._num, self._den) if n > 0 else (self._den, self._num)
            return a._monic_fraction(a ** abs(n), b ** abs(n))
        if n < 0:
            return FractionFieldElement(self._den ** (-n), self._num ** (-n))
        return FractionFieldElement(self._num ** n, self._den ** n, False)

    def __invert__(self):
        return self ** -1

    def _flat_fraction(self):
        """Canonical comparison with the multivariate representation."""
        F = self._num.parent()._flat_ring()
        n, a = self._num._clear_denominators()
        d, b = self._den._clear_denominators()
        return F.fraction_field()(F(n) * F(b), F(d) * F(a))

    def __eq__(self, o):
        if type(o).__name__ == "ndarray":
            return NotImplemented  # (the array answers for each of its values)
        if type(o).__name__ == "MFraction" and type(self._num).__name__ == "_TowerPolynomial" and self._num.parent()._symbolic:
            import _sage_frac_more
            return _sage_frac_more._symbolic_compared(o, self, True)
        if isinstance(o, QuotientElement) and not _is_number_field(o.parent()):
            return o == self
        if _tower(self) or _tower(o):
            t = _sys.modules["_sage_mpoly"]._frac_more()._one_symbol_parent(self, o)
            if t is not None:
                return bool(t) and (t[0] == t[1] if type(t[0]).__name__ == "_TowerPolynomial" else t[0]._num * t[1]._den == t[1]._num * t[0]._den)
        if type(o).__name__ == "_TowerPolynomial" and o.parent()._inner == self._num.parent():
            return o.is_constant() and self == o[0]
        if type(self._num).__name__ == "_TowerPolynomial" and not self._num.parent()._symbolic:
            if self._num.parent()._takes_symbols():
                if self._num.parent()._field and type(o).__name__ in ("MFraction", "MPolynomial"):
                    return _sys.modules["_sage_mpoly"]._frac_more()._equal_symbols(self, o)
            elif type(o).__name__ == "MFraction" and not _sys.modules["_sage_mpoly"]._frac_more()._over_sr(o.parent()):
                return self._flat_fraction() == o
            if type(o).__name__ == "_TowerPolynomial" and self._num.parent() != o.parent():
                if o.parent()._symbolic:
                    return False
                return self._flat_fraction() == o._flat_value()
        if isinstance(o, _sa()._Expr) and not _over_sr(self._num.parent()):
            try:
                return bool(_sa().SR(self) == o)
            except TypeError:
                return False  # (they meet nowhere)
        self, o = _pair(self, o, "==")
        if o is None:
            return NotImplemented
        try:
            return self._num * o._den == o._num * self._den
        except TypeError:
            return False

    def __ne__(self, o):
        if type(o).__name__ == "MFraction" and type(self._num).__name__ == "_TowerPolynomial" and self._num.parent()._symbolic:
            import _sage_frac_more
            return _sage_frac_more._symbolic_compared(o, self, True, True)
        r = self.__eq__(o)
        return r if r is NotImplemented else not r

    def __hash__(self):
        n, d = self._num, self._den
        if type(n).__name__ == "_TowerPolynomial" and n.parent()._takes_symbols():
            n, d = self._monic_pair(n, d)
        if d == 1:
            # (as Sage: hash(F(x)) == hash(x))
            return hash(n)
        if type(n).__name__ == "_TowerPolynomial":
            if not n.parent()._takes_symbols():
                if n.is_constant() and d.is_constant():
                    return hash(n[0] / d[0])
                # The printed numerator and denominator can retain a unit.
                return hash(self._flat_fraction())
            return hash((n, d))
        if _over_zz(n.parent()) and d.leading_coefficient() < 0:
            # x/-2 == -x/2 over ZZ
            n, d = -n, -d
        if type(n).__name__ in ("Polynomial", "Polynomial_nf", "Polynomial_ff"):
            # The polynomial hash is independent of the number of variables.
            return hash((n, d))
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
                    raise ValueError("a derivative count must follow a variable")
                last = None
            else:
                last = () if a is None else (a,)
                steps.append([last, 1])
        f = self
        for v, k in steps:
            for _ in range(k):
                n, d = f._num, f._den
                if not n:
                    return f
                f = FractionFieldElement(n.derivative(*v) * d - n * d.derivative(*v), d * d)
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

def _cyclotomic_coeffs(n):
    """The coefficients (constant first) of the n-th cyclotomic polynomial:
    x^n - 1 divided by the cyclotomic polynomials of the proper divisors."""
    n = int(n)
    num = [-1] + [0] * (n - 1) + [1]
    for d in range(1, n):
        if n % d == 0:
            c = _cyclotomic_coeffs(d)
            # exact division of num by c (both monic, integer)
            q = [0] * (len(num) - len(c) + 1)
            r = list(num)
            for i in range(len(q) - 1, -1, -1):
                q[i] = r[i + len(c) - 1]
                for j, a in enumerate(c):
                    r[i + j] -= q[i] * a
            num = q
    return num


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
        return f if isinstance(self._g, int) and not self._g else f % self._g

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
    else, an element of another polynomial ring among them (unequal, as
    Sage: QQ[t].ideal(t) == ZZ[t].gen() is False)."""
    import _sage_ffmat, _sage_poly, _sage_mpoly
    S = _sage_ffmat._scalar_parent(o)
    if S is None:
        return None
    if S is R or S == R:
        return o
    if isinstance(S, (_sage_poly.PolynomialRing_, _sage_mpoly.MPolynomialRing_)):
        return None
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


def _contains(self, x):
    if _finite_polynomial(self, x) and not _compatible(self, x):
        return False
    if hasattr(x, "parent"):
        try:
            if x.parent() == self:
                return True
        except Exception:
            pass
    symbolic = any(c.__name__ == "Expression" for c in type(x).__mro__)  # (solve's equations, a subclass, too)
    try:
        self(x)
    except (TypeError, ValueError, ArithmeticError):
        return False
    except NotImplementedError:
        if not symbolic:
            raise
        return False  # (another variable, over a number field, AA or QQbar)
    if symbolic and (x.is_relational() or self.characteristic()):
        # (converted, but not equal to it: x == 1 is no polynomial, nor is x one over GF(5))
        return False
    return True


def _cyclotomic_polynomial(self, n):
    """The n-th cyclotomic polynomial.

    EXAMPLES::

        sage: R.<t> = QQ[]; R.cyclotomic_polynomial(7)
        t^6 + t^5 + t^4 + t^3 + t^2 + t + 1
    """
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
    return _base_is_domain(self.base_ring(), proof)


def _base_is_domain(B, proof=None):
    """Whether the ring B is an integral domain (ZZ, QQ, fields, ...)."""
    sa = _sa()
    if B is sa.ZZ or B is sa.QQ:
        return True
    f = getattr(B, "is_integral_domain", None) or getattr(B, "is_field", None)
    if f is None:
        raise NotImplementedError("whether %r is an integral domain" % (B,))
    try:
        return bool(f(proof=proof))
    except TypeError:
        return bool(f())


def _polynomial_ring(self, names):
    """The polynomial ring over this ring, and with double brackets the power series ring.

    EXAMPLES::

        sage: QQ['x']['y'], QQ['x'][['y']]
        (Univariate Polynomial Ring in y over Univariate Polynomial Ring in x over Rational Field, Power Series Ring in y over Univariate Polynomial Ring in x over Rational Field)
    """
    import _sage_poly
    return _sage_poly._bracket_ring(self, names)


def _install_ring_extras(cls):
    for name, f in (("__getitem__", _polynomial_ring), ("ideal", _ideal), ("objgen", _objgen), ("objgens", _objgens), ("__contains__", _contains),
                    ("cyclotomic_polynomial", _cyclotomic_polynomial), ("quotient", _quotient),
                    ("quo", _quotient), ("quotient_ring", _quotient), ("fraction_field", _fraction_field),
                    ("is_integral_domain", _is_integral_domain)):
        if name not in cls.__dict__:
            setattr(cls, name, f)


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
        from _sage_poly import _admit_terms
        n = int(self.degree())
        _admit_terms(n, "Sampling a polynomial residue")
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
        if _finite_polynomial(self._R, x) and (not _compatible(self._R, x) or x.base_ring().characteristic() == 1):
            return False
        try:
            return bool(self(x) == x)
        except (TypeError, ValueError, ArithmeticError):
            return False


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
        return NotImplemented if o is None else self.__add__(o)

    def __neg__(self):
        return type(self)(self._S, -self._p)

    def __sub__(self, o):
        self, o = _pair(self, o, "-")
        if o is None:
            return NotImplemented
        return type(self)(self._S, (self._p - o._p) % self._S._f)

    def __rsub__(self, o):
        self, o = _pair(self, o, "-", True)
        return NotImplemented if o is None else (-self) + o

    def __mul__(self, o):
        self, o = _pair(self, o, "*")
        if o is None:
            return NotImplemented
        return type(self)(self._S, (self._p * o._p) % self._S._f)

    def __rmul__(self, o):
        self, o = _pair(self, o, "*", True)
        return NotImplemented if o is None else self.__mul__(o)

    def __pow__(self, n, mod=None):
        n = int(n)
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
        if _algebraic_rank(self._S._R.base_ring()) > 1:
            return type(self)(self._S, _inverse_mod(self._p, self._S._f))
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
        if type(o).__name__ == "Polynomial_nf" and o.base_ring() == self._S:
            return NotImplemented  # (a constant beside a polynomial over this quotient ring: that one's own comparison)
        x = o
        self, o = _pair(self, o, "==")
        if o is None:
            # (a multivariate polynomial or fraction answers itself)
            return NotImplemented if type(x).__name__ in ("MPolynomial", "MFraction") else False
        return self._p == o._p

    def __ne__(self, o):
        return not self == o

    def __hash__(self):
        return hash(self._p)

    def __bool__(self):
        return bool(self._p)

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
