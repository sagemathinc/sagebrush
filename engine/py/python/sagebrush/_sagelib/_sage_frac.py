"""Fraction fields of univariate polynomial rings over a field or ZZ, as in
Sage: (x^3 + 1)/(x^2 - 17), in lowest terms with a monic denominator (over
ZZ: the gcd and the content cancelled, the signs kept); arithmetic,
evaluation, derivatives and partial fractions.  The polynomials only need
gcd, quo_rem (or //), arithmetic and leading_coefficient."""

from fractions import Fraction as _F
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
        return _sa().PolynomialRing(self, names)

    def __call__(self, num, den=None):
        """num/den as an element of the field.

        EXAMPLES::

            sage: R.<x> = QQ[]; F = R.fraction_field(); F(x, x^2)
            1/x
        """
        R = self._R
        if isinstance(num, FractionFieldElement) and den is None:
            if num._num.parent() == R:
                return num
            # from another fraction field: numerator and denominator
            # converted, and a denominator that vanishes refused (QQ(t)'s
            # 1/5 was returned unchanged by GF(5)(t), the systematic
            # review's R2-EXT-F9)
            n, d = R(num._num), R(num._den)
            if not d:
                raise ZeroDivisionError("the denominator of %r is zero in %r" % (num, self))
            return FractionFieldElement(n, d)
        if den is None and _over_zz(R) and (isinstance(num, _F) or type(num).__name__ == "Rational"):
            # (F(1/2) is 1/2 in Frac(ZZ[x]))
            q = _F(num)
            return FractionFieldElement(R(q.numerator), R(q.denominator))
        num = R(num) if not _is_poly(num, R) else num
        den = R(1) if den is None else (R(den) if not _is_poly(den, R) else den)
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


def _pair(a, b, op, reverse=False):
    """Coerce a fraction or quotient and its operand before operating."""
    fraction = isinstance(a, FractionFieldElement)
    if not fraction and type(b) is type(a):
        if b._S is a._S:
            return a, b
        if type(a._S) is QuotientRing_ and type(b._S) is QuotientRing_:
            return _quotient_pair(a, b, op, reverse)
    if _is_vector_or_matrix(b):
        return a, None  # (no polynomial's coefficients: the vector or matrix multiplies its entries, or refuses)
    if op == "==" and isinstance(b, (float, complex)) and not hasattr(b, "parent") and not b:
        # (Python's 0.0 and 0j are equal to the zero of every ring, over GF(p) too, as in Sage)
        return a, None if (a._num if fraction else a._p) else a
    R = a._num.parent() if fraction else a._S._R
    if fraction and type(b).__name__ in ("_RelativeElement", "_TowerElement"):
        K, k = b.parent(), R.base_ring()
        if k is _sa().QQ or k is _sa().ZZ or k is K.base_field():
            # (an element b of K and a fraction over QQ meet in Frac(K[X]): b/X is b*(1/X))
            P = K[R.variable_name()]
            return (FractionFieldElement(P(a._num.list()), P(a._den.list())), FractionFieldElement(P([b]), P(1), False))
    K = _wider_exact_field(R, b)
    if K is not None and (fraction or not _is_number_field(K)):
        S = R.change_ring(K)
        if fraction:
            F = FractionField_(S)
            return F(S(a._num), S(a._den)), F(S(b))
        Q = S.quotient(S(a._S._f), a._S._name)
        return Q(S(a._p)), Q(S(b))
    if fraction:
        return _fraction_pair(a, b, op, reverse)
    wider = _wider_coefficients(R, b)
    if wider is not None:
        # (Sage computes in the quotient ring over b's field, which Sagebrush doesn't have here: == only needs the coefficients)
        if op != "==":
            _not_together(a, b, reverse)
        K, wider = wider
        # (converted first, as Sage: 1/3 in QQ[x]/(f) is RDF(1/3))
        c, f = [K(x) for x in a._p.list()], [K(x) for x in a._S._f.list()]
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
    """(K, the coefficients in K of b), b an inexact number, a number field's element or a polynomial in R's
    variable over such a field K, for R over ZZ or QQ; None for anything else, and for b over RealField(p),
    which has no coercion from a quotient ring (RDF and the complex fields do)."""
    from _sage_poly import ZZ, QQ
    if (R.base_ring() is not ZZ and R.base_ring() is not QQ) or isinstance(b, (int, _F, QuotientElement)):
        return None
    if type(b).__name__.startswith("Polynomial"):
        K = b.parent().base_ring()
        if b.parent().variable_name() != R.variable_name() or K is ZZ or K is QQ or K.characteristic() != 0:
            return None
        coefficients = b.list()
    else:
        if _wider_exact_field(R, b) is None and not _is_inexact(b):
            return None
        # (a Python float or complex, or a NumPy one: in RDF or CDF)
        K = b.parent() if callable(getattr(b, "parent", None)) else _sa().CDF if isinstance(b, complex) else _sa().RDF
        coefficients = [K(b)] if b else []
    return None if repr(K).startswith("Real Field with") else (K, coefficients)


def _maps_into(R, b):
    """Whether b, an operand of a quotient of the polynomial ring R, may go through
    R(b): not a string or a container, nor a polynomial, residue or number of the
    known families without a coercion into R."""
    from _sage_poly import ZZ, QQ, _is_polynomial
    ff = _sys.modules.get("_sage_ff")
    if isinstance(b, (str, list, tuple, dict)):
        return False
    B = R.base_ring()
    finite = ff is not None and ff._is_ff_base(B)
    if not (finite or B is ZZ or B is QQ):
        return True
    if isinstance(b, FractionFieldElement):
        return False  # (Frac(B[x]) has no map to B[x]/(f): 1/f has no image)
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
    """The polynomial p over the base ring of P, a ring of polynomials in p's variable."""
    C = P.base_ring()
    return p if p.base_ring() is C else P([C(c) for c in p.list()]) if _algebraic_rank(C) else p.change_ring(C)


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
    if C is None or C.characteristic() == 1:
        return _no_common_parent(a, b, op, reverse)
    P = _ring_over(C, S._R, T._R)
    move = lambda p: _over(p, P)
    f, g = move(S._f), move(T._f)
    if not g % f and not (reverse and not f % g):
        Q = S if P is S._R else P.quotient(f, S._name)
    elif not f % g:
        Q = T if P is T._R else P.quotient(g, T._name)
    else:
        return _no_common_parent(a, b, op, reverse)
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
        sage: QQ['x'].fraction_field()(1) + CC(1.5)  # sagebrush only
        Traceback (most recent call last):
        ...
        NotImplementedError: the fraction field of Univariate Polynomial Ring in x over Complex Field with 53 bits of precision is not available in sagebrush yet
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
        return _inexact_pair(a, b, op, reverse)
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
        return _inexact_meet(a, b, op, reverse)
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


def _inexact_meet(a, b, op, reverse):
    """The fraction a and b, a number, a polynomial or a fraction, one of them inexact, in the fraction field of
    the polynomials over the inexact field where they meet, as Sage; refused (NotImplementedError) over CC, RDF
    and CDF, whose fraction field Sagebrush doesn't have.

    EXAMPLES::

        sage: x = QQ['x'].gen(); 1/x + RR(1.5), 1/x - 1/RR['x'].gen(), (RR(1)/x).parent()
        ((1.50000000000000*x + 1.00000000000000)/x, 0, Fraction Field of Univariate Polynomial Ring in x over Real Field with 53 bits of precision)
    """
    R = a._num.parent()
    fraction = isinstance(b, FractionFieldElement)
    n = b._num if fraction else b
    poly = fraction or hasattr(n, "variable_name")
    P = _algebraic_in_inexact(R, n, poly)
    zero = op == "/" and not (a._num if reverse else n)
    if P is None:
        try:
            P = (R.gen() + (n.parent().gen() if poly else n)).parent()
        except TypeError:
            pass
        except NotImplementedError:
            # (they do meet; dividing by zero needs no more than that)
            if not zero:
                raise
            raise ZeroDivisionError("fraction field element division by zero") from None
    if P is None or not _is_inexact_ring(P) or P.variable_name() != R.variable_name():
        return _no_common_parent(a, b, op, reverse)
    if zero:
        raise ZeroDivisionError("fraction field element division by zero")  # (needs no fraction field)
    F = P.fraction_field()
    u = F(P(a._num), P(a._den))
    if op == "/" and not reverse and not poly:
        # (a number divides by its inverse, as in Sage: the denominator stays)
        c = P.base_ring()(n)
        return F(u._num * (1 / c), u._den), F(P(1))
    return u, F(P(n), P(b._den)) if fraction else F(P(n))


def _algebraic_in_inexact(R, n, poly):
    """The ring of polynomials over a real or complex field where R meets n, a number or a polynomial (poly), when
    one of them is over AA or QQbar: AA maps to every one of these fields, QQbar to the complex ones.  Else None."""
    import _sage_rpoly
    S = n.parent() if poly else None
    if _is_inexact_ring(R):
        I, A = R, S.base_ring() if poly else n.parent() if hasattr(n, "parent") else None
    elif poly:
        I, A = S, R.base_ring()
    else:
        c = _sage_rpoly._scalar(n)
        I, A = c and _sage_rpoly.PolynomialRing_inexact(_sage_rpoly._field(*c), R.variable_name()), R.base_ring()
    rank = 0 if A is None or not I or poly and S.variable_name() != R.variable_name() else _algebraic_rank(A)
    return I if rank == 2 or rank == 3 and type(I.base_ring()).__name__.startswith(("Complex", "_Complex")) else None


def _is_inexact(b):
    """Whether b is an inexact number (a Python float or complex too) or a polynomial over an inexact field."""
    import _sage_ff
    # (a class derived from float too: numpy's float64)
    if isinstance(b, (float, complex)) or _sage_ff._inexact(b) is not None:
        return True
    rpoly = _sys.modules.get("_sage_rpoly")
    return rpoly is not None and rpoly.is_inexact_polynomial(b)


def _inexact_pair(a, b, op, reverse):
    """_fraction_pair for an inexact number b, or a polynomial over an inexact field.
    Arithmetic is in the fraction field of the polynomials over b's field (_inexact_meet); == only needs both
    sides' polynomials over that field, so it is decided where Sagebrush doesn't have the fraction field too."""
    import _sage_rpoly
    from _sage_poly import ZZ, QQ
    R = a._num.parent()
    B = R.base_ring()
    poly = _sage_rpoly.is_inexact_polynomial(b)
    if poly and b.variable_name() != R.variable_name():
        return _no_common_parent(a, b, op, reverse)
    if _is_inexact_ring(R):
        return _inexact_meet(a, b, op, reverse)
    if B is not ZZ and B is not QQ:
        import _sage_ff
        from _sage_ff_inexact import embedded
        if _sage_ff._exact_base(B) and not embedded(B):
            # (a Python float or complex: Python's own TypeError)
            return (a, None) if not hasattr(b, "parent") else _no_common_parent(a, b, op, reverse)
        if op == "==":
            # (a is in lowest terms: equal to a polynomial only if it is one, and then coefficient by coefficient)
            if a._den.degree() > 0:
                return a, None
            c, d = [x / a._den[0] for x in a._num.list()], b.list() if poly else [b] if b else []
            if len(c) != len(d):
                return a, None
            return a, a if all(_equals_inexact(x, z) for x, z in zip(c, d)) else None
        return _inexact_meet(a, b, op, reverse)
    if op != "==":
        return _inexact_meet(a, b, op, reverse)
    E = b.base_ring() if poly else _sage_rpoly._field(*(_sage_rpoly._scalar(b) or (True, isinstance(b, complex), 53)))
    T = _sage_rpoly.PolynomialRing_inexact(E, R.variable_name())
    return FractionFieldElement(T(a._num), T(a._den), False), FractionFieldElement(b if poly else T(b), T(1), False)


def _equals_inexact(c, z):
    """Whether c, a number field's element or an algebraic number, is the inexact number z once converted to
    z's field, as in Sage: 1/3 is RR(1/3), and sqrt(2) is RR(2).sqrt().  An irrational element of a number
    field without an embedding has no such conversion, so it is not equal.

    EXAMPLES::

        sage: x = QuadraticField(-1, 'i')['x'].gen(); i = x.base_ring().gen()
        sage: i*x/x == CC(0, 1), i*x/x == CC(1), AA['x'].gen()^2/(10*AA['x'].gen()) == 0.1*RR['x'].gen()
        (True, False, True)
    """
    E = z.parent() if hasattr(z, "parent") else _sa().CDF if isinstance(z, complex) else _sa().RDF
    try:
        return bool(E(_sa().QQ(c)) == z)
    except (TypeError, ValueError):
        pass
    if hasattr(c, "_K"):
        QQbar = _sa().QQbar
        if not QQbar.has_coerce_map_from(c._K):
            return False
        c = QQbar(c)
    if not repr(E).startswith("Complex"):
        # (a number that isn't real has no image there)
        return not c.imag() and bool(E(c.real()) == z)
    return bool(E(c) == z)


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
                type(num).__name__ == "_TowerPolynomial" and num.parent()._symbolic):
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
        elif type(self._num).__name__ == "_TowerPolynomial" and self._num.parent()._symbolic:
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
        if self._den == 1:
            return _plain_repr(self._num)
        if not self._num:
            return "0"  # (0/den over an inexact field, where nothing is cancelled)
        n, d = _plain_repr(self._num), _plain_repr(self._den)
        if not _atomic_num(n):
            n = "(" + n + ")"
        if not _atomic_den(d):
            d = "(" + d + ")"
        return n + "/" + d

    __str__ = __repr__

    def _latex_(self):
        from sage_all import latex
        if self._den == 1:
            return str(latex(self._num))
        if not self._num:
            return "0"
        return "\\frac{%s}{%s}" % (latex(self._num), latex(self._den))

    def _coerce(self, o):
        # (_fraction_pair has decided fractions, residues, polynomials over
        # ZZ, QQ, Zmod(n) and the finite fields, and inexact numbers)
        R = self._num.parent()
        if _over_zz(R) and (isinstance(o, _F) or type(o).__name__ == "Rational"):
            # a rational number in Frac(ZZ[x]): F(x) + 1/2 is (2*x + 1)/2
            q = _F(o)
            return FractionFieldElement(R(q.numerator), R(q.denominator), False)
        if _foreign_nf_operand(o, R):
            return None
        try:
            return FractionFieldElement(R(o), R(1), False)
        except (TypeError, ValueError, ArithmeticError):
            return None

    def __add__(self, o):
        self, o = _pair(self, o, "+")
        if o is None:
            return NotImplemented
        if type(self._num).__name__ == "PolynomialInexact" and not (self._num and o._num):
            return self if self._num else o  # (nothing is cancelled there: the other one as it is, as Sage)
        return FractionFieldElement(self._num * o._den + o._num * self._den, self._den * o._den)

    def __radd__(self, o):
        self, o = _pair(self, o, "+", True)
        return NotImplemented if o is None else self.__add__(o)

    def __neg__(self):
        return FractionFieldElement(-self._num, self._den, False)

    def __sub__(self, o):
        self, o = _pair(self, o, "-")
        if o is None:
            return NotImplemented
        return self + (-o)

    def __rsub__(self, o):
        self, o = _pair(self, o, "-", True)
        return NotImplemented if o is None else (-self) + o

    def __mul__(self, o):
        self, o = _pair(self, o, "*")
        if o is None:
            return NotImplemented
        if type(self._num).__name__ == "PolynomialInexact" and not (self._num and o._num):
            P = self._num.parent()
            return FractionFieldElement(P(0), P(1))  # (0, not 0/den, as Sage)
        return FractionFieldElement(self._num * o._num, self._den * o._den)

    def __rmul__(self, o):
        self, o = _pair(self, o, "*", True)
        return NotImplemented if o is None else self.__mul__(o)

    def __truediv__(self, o):
        self, o = _pair(self, o, "/")
        if o is None:
            return NotImplemented
        if type(self._num).__name__ == "PolynomialInexact":
            return self * FractionFieldElement(o._den, o._num)
        return FractionFieldElement(self._num * o._den, self._den * o._num)

    def __rtruediv__(self, o):
        self, o = _pair(self, o, "/", True)
        return NotImplemented if o is None else o / self

    def __pow__(self, n):
        n = int(n)
        if n < 0:
            return FractionFieldElement(self._den ** (-n), self._num ** (-n))
        return FractionFieldElement(self._num ** n, self._den ** n, False)

    def _flat_fraction(self):
        """Canonical comparison with the multivariate representation."""
        F = self._num.parent()._flat_ring()
        n, a = self._num._clear_denominators()
        d, b = self._den._clear_denominators()
        return F.fraction_field()(F(n) * F(b), F(d) * F(a))

    def __eq__(self, o):
        if type(o).__name__ == "ndarray":
            return NotImplemented  # (the array answers for each of its values)
        if isinstance(o, QuotientElement) and not _is_number_field(o.parent()):
            return o == self
        if type(o).__name__ == "_TowerPolynomial" and o.parent()._inner == self._num.parent():
            return o.is_constant() and self == o[0]
        if type(o).__name__ == "MFraction" and type(self._num).__name__ == "Polynomial":
            R = o.parent().ring()
            if R.base_ring() != self._num.base_ring():
                return False
            try:
                return R(self._num) * o.denominator() == R(self._den) * o.numerator()
            except TypeError:
                return False
        if type(self._num).__name__ == "_TowerPolynomial" and not self._num.parent()._symbolic:
            if type(o).__name__ == "MFraction":
                return self._flat_fraction() == o
            if type(o).__name__ == "_TowerPolynomial" and self._num.parent() != o.parent():
                if o.parent()._symbolic:
                    return False
                return self._flat_fraction() == o._flat_value()
        self, o = _pair(self, o, "==")
        if o is None:
            return NotImplemented
        try:
            return self._num * o._den == o._num * self._den
        except TypeError:
            return False

    def __ne__(self, o):
        r = self.__eq__(o)
        return r if r is NotImplemented else not r

    def __hash__(self):
        n, d = self._num, self._den
        if type(n).__name__ == "_TowerPolynomial" and n.parent()._symbolic:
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
    try:
        self(x)
        return True
    except (TypeError, ValueError, ArithmeticError):
        return False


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
    return _sa().PolynomialRing(self, names)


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
            # the natural map R/(g) -> R/(f) exists when f divides g; the
            # representative is then reduced modulo f
            if x._S._R == self._R and not (x._S._f % self._f):
                return QuotientElement(self, x._p % self._f)
            raise TypeError("no natural map from %r to %r" % (x._S, self))
        return QuotientElement(self, self._R(x) % self._f)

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
            return x._S == self
        if _finite_polynomial(self._R, x) and (not _compatible(self._R, x) or x.base_ring().characteristic() == 1):
            return False
        try:
            self(x)
            return True
        except (TypeError, ValueError):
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
        R = self._S._R
        if R.base_ring() is _sa().ZZ:
            # ZZ[x] division need not lower the degree. For a monic
            # modulus the reduced inverse over QQ is unique and belongs
            # to the integral quotient exactly when it is integral.
            if abs(self._S._f.leading_coefficient()) != 1:
                raise NotImplementedError("inversion requires a unit leading coefficient")
            Q = _sa().QQ[R.variable_name()]
            try:
                inv = _inverse_mod(Q(self._p), Q(self._S._f))
            except ZeroDivisionError:
                raise ArithmeticError("not invertible") from None
            if any(_F(c).denominator != 1 for c in inv.list()):
                raise ArithmeticError("not invertible")
            return self._S(inv.list())
        return type(self)(self._S, _inverse_mod(self._p, self._S._f))

    def _divide(self, o, reverse):
        a, b = _pair(self, o, "/", reverse)
        if b is None:
            return NotImplemented
        if reverse:
            a, b = b, a
        if a._S is self._S:
            return a * ~b
        try:
            # Over a composite modulus a unit can have a nonunit
            # leading coefficient. Invert the integral representative
            # over QQ and reduce the unique inverse if its denominators
            # are units. Only reflected division can reach this case.
            B = a._S.base_ring()
            if reverse and not B.is_field():
                from _sage_poly import QQ
                inv = _inverse_mod(self._p.change_ring(QQ), self._S._f.change_ring(QQ))
                return a * a._S(inv.change_ring(B))
            return a * ~b
        except ZeroDivisionError:
            if repr(B) in ("Algebraic Field", "Algebraic Real Field"):
                raise
            raise ArithmeticError("element is non-invertible")

    def __truediv__(self, o):
        return self._divide(o, False)

    def __rtruediv__(self, o):
        return self._divide(o, True)

    def __eq__(self, o):
        self, o = _pair(self, o, "==")
        if o is None:
            return False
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
