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


def _no_map(o, R):
    """Whether o, a series, a polynomial or a fraction, has no canonical map
    into Frac(R) though R(o) converts it: another variable (R(o) renames it),
    or another characteristic, also a scalar's (GF(7)(3), a rational over
    QQbar).  An element of R's base ring has one."""
    if type(o).__name__ == "Series":
        # (the series' own ring decides: a fraction in its variable expands)
        return True
    fraction = isinstance(o, FractionFieldElement)
    if isinstance(o, (int, _F)):
        return False
    if not fraction and not type(o).__name__.startswith(("Polynomial", "MPolynomial")):
        try:
            q = R.base_ring().characteristic()
            if isinstance(o, float) or hasattr(o, "_op"):
                # (no floats and no symbolic expressions in characteristic p)
                return q != 0
            k = o.parent()
            p = 1 if q == 0 or k is _sa().ZZ or k is R.base_ring() else k.characteristic()
        except (AttributeError, TypeError, ValueError):
            return False
        return p == 0 or p > 1 and p % q != 0
    try:
        P = o._num.parent() if fraction else o.parent()
        if P is R:
            return False
        while P.variable_name() != R.variable_name():
            # (1/x of Frac(ZZ[x]) or Frac(QQ[x]) maps into Frac(QQ[x][y]): by the
            # coefficient ring, or the ring that is the fraction field of)
            if o.parent() == R.base_ring():
                return False
            R = R.base_ring()
            R = R.ring() if type(R).__name__ == "_FractionField" else R
            if R is _sa().SR:
                # (X of QQ[X, Y] is a symbol there: X*(1/t) = X/t; SR[u] and characteristic p have no map to SR)
                return P.characteristic() != 0 or P.base_ring() is R
            if not type(R).__name__.startswith(("PolynomialRing", "_TowerRing")):
                return True
        k = P.base_ring()
        p, q = k.characteristic(), R.base_ring().characteristic()
    except (AttributeError, TypeError, ValueError):
        return False
    return q != 0 and k is not _sa().ZZ and (p == 0 or p % q != 0)


def _times_vector(f, v):
    """f*v entry by entry for a fraction f and v, a vector over ZZ, QQ, GF(q),
    Z/n or a number field, over a fraction field (v was read as a polynomial's coefficients); NotImplemented
    over RR, CC, ..., since there are no fractions over them here.

    EXAMPLES::

        sage: x = GF(5)['x'].gen(); v = vector(GF(5), [1, 7])
        sage: (1/x)*v, v*(1/x), v/x
        ((1/x, 2/x), (1/x, 2/x), (1/x, 2/x))
        sage: (1/ZZ['t'].gen())*v
        (1/t, 2/t)
    """
    import _sage_ffmat, sage_all
    B, R = v.base_ring(), f._num.parent()
    if B is _sa().SR and not R.characteristic():
        from _sage_matrix import _sr_operand, _symbolic_entry
        if _sr_operand(v):
            # (over SR, as Sage; a vector of polynomials says SR too, and goes on entry by entry)
            return _symbolic_entry(f) * v
    if B is _sa().SR or _sage_ffmat._inexact_parent_of(B):
        return NotImplemented
    k, lift = R.base_ring(), None
    if B is _sa().ZZ or B is k:
        pass
    elif B.is_field() and (k is _sa().ZZ or k is _sa().QQ and B.characteristic() == 0):
        # (1/x over ZZ or QQ, and v over a larger field: over that field)
        S = lift = sage_all.PolynomialRing(B, R.variable_name())
        f = FractionFieldElement(S(f._num), S(f._den))
    elif not isinstance(f*B(1), type(f)):
        return NotImplemented
    from _sage_vectors import ring_vector
    z = f - f
    if lift is not None:
        # (as constant polynomials: an element of a relative extension meets no fraction itself)
        return ring_vector([f*lift(a) for a in v], z.parent())
    return ring_vector([f*a for a in v], (z + B(0) if B is not _sa().ZZ and B is not _sa().QQ else z).parent())


def _lifted(a, b, op):
    """The fraction a and b, a number, polynomial or fraction over another ring than a's, as
    fractions over the common ring of their coefficients (1/x over ZZ and RR(2) over RR,
    QQbar(2) over QQbar), as Sage; None when the rules below (_coerce) decide."""
    from _sage_series import _common_base, _embedded, _kind, _names, _poly_parent
    if isinstance(b, int) or type(b).__name__ in ("Series", "Rational") or isinstance(b, _F):
        return None
    sa, R = _sa(), a._num.parent()
    k = R.base_ring()
    fraction = isinstance(b, FractionFieldElement)
    if type(b) in (float, complex):
        S = sa.RDF if type(b) is float else sa.CDF
    else:
        try:
            S = b._num.parent() if fraction else b.parent()
        except Exception:
            return None
        if fraction or _poly_parent(S):
            if _names(S) != (R.variable_name(),):
                return None
            b = b if fraction else FractionFieldElement(b, S(1), False)
            fraction, S = True, S.base_ring()
    kinds = (_kind(k), _kind(S))
    if S is k or None in kinds or "poly" in kinds or (kinds[1] in ("Z", "Q") and kinds[0] in ("Z", "Q", "alg")):
        return None
    if fraction and kinds[0] in ("Z", "Q", "mod", "gf") and kinds[1] in ("Z", "Q", "mod", "gf"):
        return None
    T = _common_base(k, S)
    if T is None or not _base_is_domain(T):
        return None
    P = sa.PolynomialRing(T, R.variable_name())

    def over(p):
        return p if p.parent() is P else P([_embedded(c, T) for c in p.list()])
    try:
        u = over(a._num), over(a._den)
        v = (over(b._num), over(b._den)) if fraction else (P(_embedded(b, T)), P(1))
    except NotImplementedError:
        # (irrational numbers of a number field and floating-point ones: 0 is a factor in any
        # ring, and == is decided where the two sides are clearly apart)
        if op in ("*", "/") and not (b._num if fraction else b):
            return FractionFieldElement(P(1), P(1), False), FractionFieldElement(P(0), P(1), False)
        if op == "==" and _clearly_apart(a, b if fraction else FractionFieldElement(sa.PolynomialRing(S, R.variable_name())(b), 1, False), T):
            return a, None
        raise
    if op != "==" and _kind(T) == "padic":
        raise NotImplementedError("the fraction field of %r is not available in sagebrush yet" % (P,))
    if op == "==":
        # (compared by the cross products, whether or not a fraction field over T is available)
        return FractionFieldElement(u[0] * v[1], P(1), False), FractionFieldElement(v[0] * u[1], P(1), False)
    exact = _kind(T) != "float"
    return FractionFieldElement(*u, exact), FractionFieldElement(*v, exact)


def _clearly_apart(a, b, F):
    """Whether the cross products of two fractions, over a number field and the floating-point
    field F, differ by more than any rounding on the way."""
    from _sage_series import _algebraic
    p = 53 if "Double" in type(F).__name__ else F.precision()
    C = _sa().ComplexField(p + 64)

    def values(f):
        f = f if hasattr(f, "list") else [f]
        return [C(_algebraic(c) if type(c).__name__ == "NumberFieldElement" else c) for c in (f if type(f) is list else f.list())]

    def times(f, g):
        out = [C(0)] * (len(f) + len(g))
        for i, s in enumerate(f):
            for j, t in enumerate(g):
                out[i + j] += s * t
        return out
    an, ad, bn, bd = map(values, (a._num, a._den, b._num, b._den))
    u, v = times(an, bd), times(bn, ad)
    m = max(len(u), len(v))
    u, v = u + [C(0)] * (m - len(u)), v + [C(0)] * (m - len(v))
    size = (1 + max(map(abs, an + ad))) * (1 + max(map(abs, bn + bd))) * m
    return any(abs(s - t) > size / 2 ** (p - 8) for s, t in zip(u, v))


def _approximate_monic(f):
    """f, a result of arithmetic, with a monic denominator if its
    coefficients are approximate or symbolic (no factor is cancelled; a
    fraction made from two polynomials keeps them as given)."""
    kind = type(f._num).__name__
    if kind == "PolynomialInexact":
        for _ in range(2):
            # (over CDF the first quotient's leading coefficient can be 0.9999999999999999, as in Sage)
            lc = f._den.leading_coefficient()
            if lc != 1:
                f._num, f._den = f._num / lc, f._den / lc
    elif kind == "_TowerPolynomial" and f._num.parent()._symbolic:
        lc = f._den.leading_coefficient()
        if lc != 1:
            f._num, f._den = f._num * (1 / lc), f._den * (1 / lc)
    return f


# (polynomials in one variable over ZZ and QQ, a finite field or Z/n, a number field)
_UNIVARIATE = ("Polynomial", "Polynomial_ff", "Polynomial_nf")


def _fraction_meet(a, b, R, op, reverse):
    """The fraction a over the ring R and b in the fraction field where Sage's coercion has them meet, (a,
    None) where there is none, or None for a b left to _pair's other rules.  R's own conversion takes much
    more: it read GF(5)['x']'s x, or QQ['x']'s, as y, and GF(7)(3) as 3 in GF(5)."""
    fraction = isinstance(b, FractionFieldElement)
    p = b._num if fraction else b
    kind = type(p).__name__
    if not fraction and _finite_polynomial(R, b):
        return None
    if kind in _UNIVARIATE:
        S = p.parent()
        if S == R:
            return (a, b) if fraction else None
        if op == "/" and not reverse and not fraction and not S.is_integral_domain():
            return a, None
        other = S.gen()
    elif fraction:
        return (a, None) if kind == "PolynomialInexact" and R.characteristic() else None
    elif kind == "PolynomialInexact" and (p.parent().variable_name() != R.variable_name() or R.characteristic()):
        return a, None
    elif kind == "FiniteFieldElement" or kind.startswith("IntegerMod"):
        if R.base_ring() is _sa().ZZ:
            return None  # (1/x over ZZ and GF(7)(2) meet over GF(7): _lifted)
        other = b
    elif kind == "str" or R.characteristic() and not isinstance(b, (int, _F)) and not (kind == "float" and not b) and kind not in ("MPolynomial", "MFraction", "_TowerPolynomial"):
        return a, None  # (a number, a series or a symbol of characteristic 0)
    else:
        return None
    try:
        P = (R.gen() + other).parent()
        if P.variable_name() != R.variable_name() or type(P.gen()).__name__ not in _UNIVARIATE:
            return a, None
        F = P.fraction_field()
        lift = lambda q: F(P(q._num), P(q._den))
        return lift(a), lift(b) if fraction else F(P(b))
    except (TypeError, ValueError, AttributeError):
        return a, None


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
    """Coerce a fraction or quotient and a polynomial before operating."""
    fraction = isinstance(a, FractionFieldElement)
    R = a._num.parent() if fraction else a._S._R
    if fraction and type(b) is not int and type(a._num).__name__ in _UNIVARIATE:
        m = _fraction_meet(a, b, R, op, reverse)
        if m is not None:
            return m
    if fraction and type(b).__name__ in ("NumberFieldElement", "_RelativeElement", "_TowerElement"):
        K, k = b.parent(), R.base_ring()
        if k is _sa().QQ or k is _sa().ZZ or type(b).__name__ in ("_RelativeElement", "_TowerElement") and k is K.base_field():
            # (an element b of K and a fraction over QQ meet in Frac(K[X]): b/X is b*(1/X))
            P = K[R.variable_name()]
            return (FractionFieldElement(P(a._num.list()), P(a._den.list())), FractionFieldElement(P([b]), P(1), False))
    if fraction and type(a._num).__name__ == "PolynomialInexact":
        p = b._num if isinstance(b, FractionFieldElement) else b
        kind = type(p).__name__
        if kind in _UNIVARIATE + ("PolynomialInexact",) and (p.parent().variable_name() != R.variable_name() or p.parent().characteristic()) \
                or kind == "FiniteFieldElement" or kind.startswith("IntegerMod"):
            return a, None
    if fraction:
        m = _approximate_meet(a, b)
        if m is not None:
            return m
    if fraction and not (reverse and op != "/"):
        t = _lifted(a, b, op)
        if t is not None:
            return t
    if not _finite_polynomial(R, b):
        # Reflected sums, differences and products delegate to the
        # forward operation, which does its own coercion.
        if reverse and op != "/":
            return a, b
        return a, a._coerce(b)
    P, B = b.parent(), b.base_ring()
    if op == "/" and not reverse and not P.is_integral_domain():
        raise TypeError("self must be an integral domain")
    # A quotient needs a nonzero modulus after reduction. A fraction
    # needs a domain as well, even if its denominator happens to be 1.
    allowed = P.is_integral_domain() if fraction else B.characteristic() != 1
    if not allowed or not _compatible(R, b):
        if op == "==":
            return a, None
        from _sage_ff import _no_coercion
        if reverse:
            _no_coercion(op, b, a)
        _no_coercion(op, a, b)
    if fraction:
        F = P.fraction_field()
        u = F(a._num.change_ring(B), a._den.change_ring(B))
        v = F(b)
        if op == "/" and not (u if reverse else v):
            # The specialized odd prime fraction field gives no message.
            from _sage_ff import IntegerMod_int
            if isinstance(B.one(), IntegerMod_int) and B.characteristic() != 2:
                raise ZeroDivisionError
        return u, v
    S = P.quotient(a._S._f.change_ring(B), a._S._name)
    return S(a._p.change_ring(B)), S(b)


def _relative_base(k):
    """The field a relative extension k is over, else None."""
    return k.base_field() if type(k).__name__ == "NumberField_relative" else None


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
        return o._K is not k and o._K is not _relative_base(k)
    if type(o).__name__ in ("_RelativeElement", "_TowerElement"):
        return o.parent() is not k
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
        n, d = _plain_repr(self._num), _plain_repr(self._den)
        if not _atomic_num(n) or (n[:1] == "-" and getattr(self._num.parent(), "_complex", False)):
            n = "(" + n + ")"
        if not _atomic_den(d):
            d = "(" + d + ")"
        return n + "/" + d

    __str__ = __repr__

    def _latex_(self):
        from sage_all import latex
        if self._den == 1:
            return str(latex(self._num))
        return "\\frac{%s}{%s}" % (latex(self._num), latex(self._den))

    def _coerce(self, o):
        R = self._num.parent()
        if _no_map(o, R):
            # (Frac(QQ[t]) and QQ[u] have no common parent, as Sage: u was
            # renamed to t)
            if isinstance(o, FractionFieldElement) and not _no_map(self, o._num.parent()):
                return o  # (self is the one that maps: 1/x + 1/y in Frac(QQ[x][y]))
            return None
        if isinstance(o, FractionFieldElement):
            return o
        from _sage_poly import Polynomial, QQ
        if _over_zz(R) and isinstance(o, Polynomial) and o._ring._base is QQ:
            # a polynomial over QQ: the sum is in Frac(QQ[x]), as Sage
            return FractionFieldElement(o, o._ring(1), False)
        if _over_zz(R) and (isinstance(o, _F) or type(o).__name__ == "Rational"):
            # a rational number in Frac(ZZ[x]): F(x) + 1/2 is (2*x + 1)/2
            q = _F(o)
            return FractionFieldElement(R(q.numerator), R(q.denominator), False)
        if (_foreign_nf_operand(o, R) or isinstance(o, (list, tuple, dict, str))
                or type(o).__name__ in ("FFVector", "Matrix") or getattr(o, "_is_ffmatrix", False)
                or (type(o).__name__ == "IntegerMod_int" and R.characteristic() == 0)
                or (_over_zz(R) and not isinstance(o, (int, Polynomial)) and type(o).__name__ != "MPolynomial")):
            # (nor a sequence or a vector, whose entries R(o) takes for coefficients,
            # nor a residue, which R(o) lifts to an integer; ZZ(x) and a number of
            # another ring, QQbar(2), meet elsewhere: _lifted)
            return None
        try:
            return FractionFieldElement(R(o), R(1), False)
        except (TypeError, ValueError, ArithmeticError):
            return None

    def __add__(self, o):
        self, o = _pair(self, o, "+")
        if o is None:
            return NotImplemented
        if not o or not self:
            # (a fraction plus zero is itself, as it was written)
            return self if self else o
        return _approximate_monic(FractionFieldElement(self._num * o._den + o._num * self._den, self._den * o._den))

    def __radd__(self, o):
        self, o = _pair(self, o, "+", True)
        return NotImplemented if o is None else self.__add__(o)

    def __neg__(self):
        return _approximate_monic(FractionFieldElement(-self._num, self._den, False))

    def __sub__(self, o):
        self, o = _pair(self, o, "-")
        if o is None:
            return NotImplemented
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
        if type(o).__name__ in ("FFVector", "Vector"):
            return _times_vector(self, o)
        self, o = _pair(self, o, "*")
        if o is None:
            return NotImplemented
        if self._zero_product(o):
            return self._zero()
        return _approximate_monic(FractionFieldElement(self._num * o._num, self._den * o._den))

    def __rmul__(self, o):
        if type(o).__name__ in ("FFVector", "Vector"):
            return _times_vector(self, o)
        self, o = _pair(self, o, "*", True)
        return NotImplemented if o is None else self.__mul__(o)

    def __truediv__(self, o):
        self, o = _pair(self, o, "/")
        if o is None:
            return NotImplemented
        if o._num and self._zero_product(o):
            return self._zero()
        return _approximate_monic(FractionFieldElement(self._num * o._den, self._den * o._num))

    def __rtruediv__(self, o):
        self, o = _pair(self, o, "/", True)
        return NotImplemented if o is None else o / self

    def __pow__(self, n):
        n = int(n)
        if n < 0:
            return _approximate_monic(FractionFieldElement(self._den ** (-n), self._num ** (-n)))
        return _approximate_monic(FractionFieldElement(self._num ** n, self._den ** n, False))

    def _flat_fraction(self):
        """Canonical comparison with the multivariate representation."""
        F = self._num.parent()._flat_ring()
        n, a = self._num._clear_denominators()
        d, b = self._den._clear_denominators()
        return F.fraction_field()(F(n) * F(b), F(d) * F(a))

    def __eq__(self, o):
        if type(o).__name__ == "Series":
            return NotImplemented  # (the series compares)
        if type(o).__name__ == "ndarray":
            return NotImplemented  # (the array answers for each of its values)
        if isinstance(o, QuotientElement) and type(o).__name__ not in ("_RelativeElement", "_TowerElement"):
            return o == self
        if type(o).__name__ == "_TowerPolynomial" and o.parent()._inner == self._num.parent():
            return o.is_constant() and self == o[0]
        if type(o).__name__ in ("MFraction", "MPolynomial") and type(self._num).__name__ not in ("_TowerPolynomial", "Polynomial_padic"):
            # (in the ring of o's variables over this field's base ring; o meets it as another multivariate fraction)
            from _sage_mpoly import MFraction
            names = (o if type(o).__name__ == "MPolynomial" else o._num)._ring._names
            if self._num.parent().variable_name() not in names and (self._num.degree() > 0 or self._den.degree() > 0):
                return False
            S = _sa().PolynomialRing(self._num.base_ring(), len(names), names)
            try:
                return MFraction(S(self._num), S(self._den), False) == o
            except (TypeError, ValueError):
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
        if not n:
            return hash(n)
        if type(n).__name__ == "PolynomialInexact":
            # (equal fractions hash alike, reduced or not, and as the equal one over QQ)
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
                    return f._zero()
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
            if not B.is_field():
                from _sage_poly import QQ
                inv = _inverse_mod(self._p.change_ring(QQ), self._S._f.change_ring(QQ))
                return a * a._S(inv.change_ring(B))
            return a * ~b
        except ZeroDivisionError:
            raise ArithmeticError("element is non-invertible")

    def __truediv__(self, o):
        return self._divide(o, False)

    def __rtruediv__(self, o):
        return self._divide(o, True)

    def __eq__(self, o):
        if isinstance(o, FractionFieldElement) and type(self).__name__ in ("_RelativeElement", "_TowerElement"):
            return o == self  # (an element r of a relative extension L is one of Frac(L[t]): r/1 == r)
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
