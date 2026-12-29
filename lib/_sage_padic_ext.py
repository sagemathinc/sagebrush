"""Totally ramified quadratic extensions of Qp and Zp (Eisenstein
extensions), as Sage's K.extension(x^2 + c1*x + c0, names='alpha') with p
dividing c1 and p exactly dividing c0, and univariate polynomial rings over
Qp and Zp (K[] and PolynomialRing(K, 'x')), including Newton polygons and
Hensel lifting of coprime factors.

An element of L = Qp(alpha), alpha^2 + c1 alpha + c0 = 0, is alpha^v u +
O(alpha^(v + r)) with u = a + b alpha a unit (p not dividing a), known
modulo alpha^r: the ideal alpha^r O_L is {a + b alpha : p^ceil(r/2) | a,
p^floor(r/2) | b}, since v_alpha(a + b alpha) = min(2 v_p(a), 2 v_p(b) + 1)
(the two terms have valuations of different parity).  So u is stored as
a mod p^ceil(r/2) and b mod p^floor(r/2).  Elements print as Sage prints
them, in the digits 0, ..., p-1 of their alpha-adic expansion.  The
relative precision cap of L is 2 times its base's.  Sage serves only as
a black-box oracle.
"""

from fractions import Fraction as _F

import _parents
from _parents import member as _member, parent_of, _is_real
from _padic import Padic as _Padic, _vp as _integer_val_unit
from _sage_padic import (PrecisionError, _prec_arg, _int_exponent, _exact_number,
                         _prime_power_exponent, _check_padic_memory, pAdicCappedRelativeElement)


def _sa():
    import sage_all
    return sage_all


def _vp(x, p):
    """v_p of a nonzero int or Fraction."""
    x = _F(x)
    n, d, v = x.numerator, x.denominator, 0
    while n % p == 0:
        n //= p
        v += 1
    while d % p == 0:
        d //= p
        v -= 1
    return v


def _mod(x, p, k):
    """The p-integral rational x modulo p^k, as an int in [0, p^k)."""
    x = _F(x)
    m = p ** k
    if k <= 0:
        return 0
    return x.numerator * pow(x.denominator, -1, m) % m


# ------------------------------------------------------------------ values

class _Ext:
    """The arithmetic of one extension: alpha^2 = -c1 alpha - c0."""

    def __init__(self, p, c1, c0):
        self.p, self.c1, self.c0 = p, c1, c0

    def val(self, a, b):
        """v_alpha(a + b alpha) for p-adic rationals a, b, not both 0."""
        va = 2 * _vp(a, self.p) if a else None
        vb = 2 * _vp(b, self.p) + 1 if b else None
        return min(t for t in (va, vb) if t is not None)

    def mul_alpha(self, a, b):
        # alpha (a + b alpha) = -c0 b + (a - c1 b) alpha
        return -self.c0 * b, a - self.c1 * b

    def div_alpha(self, a, b):
        # 1/alpha = -(alpha + c1)/c0: (a + b alpha)/alpha = (b - c1 a/c0) - (a/c0) alpha
        return _F(b) - _F(self.c1 * a, self.c0), -_F(a, self.c0)

    def shift(self, a, b, k):
        """(a + b alpha) alpha^k."""
        while k > 0:
            a, b = self.mul_alpha(a, b)
            k -= 1
        while k < 0:
            a, b = self.div_alpha(a, b)
            k += 1
        return a, b

    def normalize(self, a, b, r=None):
        """(v, unit pair) with a + b alpha = alpha^v (unit); with r, the unit
        is only needed modulo alpha^r, and a large |v| is handled as
        alpha^(2m) = p^m eta^m, eta = alpha^2/p a unit, with eta^-m computed
        modulo p^ceil(r/2) (instead of 2m steps of one alpha)."""
        v = self.val(a, b)
        if r is None or abs(v) < 8:
            a, b = self.shift(a, b, -v)
            return v, a, b
        p = self.p
        m, rest = v // 2, v % 2
        # (a + b alpha)/p^m is p-integral times p^(-m) for m < 0
        a, b = _F(a) / _F(p) ** m, _F(b) / _F(p) ** m
        M = (r + 1) // 2 + 2
        # eta = alpha^2/p = -(c0/p) - (c1/p) alpha
        ea, eb = -_F(self.c0, p), -_F(self.c1, p)
        if m > 0:
            ea, eb = self.inverse(ea, eb)
        ea, eb = _mod(ea, p, M), _mod(eb, p, M)
        k = abs(m)
        ra, rb = 1, 0
        while k:
            if k & 1:
                ra, rb = self.mul(ra, rb, ea, eb)
                ra, rb = _mod(ra, p, M), _mod(rb, p, M)
            k >>= 1
            if k:
                ea, eb = self.mul(ea, eb, ea, eb)
                ea, eb = _mod(ea, p, M), _mod(eb, p, M)
        a, b = self.mul(_mod(a, p, M), _mod(b, p, M), ra, rb)
        a, b = self.shift(a, b, -rest)
        return v, a, b

    def reduce(self, a, b, r):
        """The unit a + b alpha modulo alpha^r, canonically."""
        p = self.p
        return _mod(a, p, (r + 1) // 2), _mod(b, p, r // 2)

    def mul(self, a, b, c, d):
        return a * c - self.c0 * b * d, a * d + b * c - self.c1 * b * d

    def inverse(self, a, b):
        """The inverse of the unit a + b alpha: its conjugate over its norm."""
        n = _F(a) * a - self.c1 * _F(a) * b + self.c0 * _F(b) * b
        return (_F(a) - self.c1 * _F(b)) / n, -_F(b) / n

    def digits(self, a, b, r):
        """The alpha-adic digits d_0, ..., d_(r-1) in [0, p) of the unit."""
        p, out = self.p, []
        for _ in range(r):
            d = _mod(a, p, 1)
            out.append(d)
            a, b = self.div_alpha(_F(a) - d, b)
        return out

    def norm(self, a, b):
        return _F(a) * a - self.c1 * _F(a) * b + self.c0 * _F(b) * b

    def trace(self, a, b):
        # Tr(a + b alpha) = 2a + b (alpha + alpha') = 2a - c1 b
        return 2 * _F(a) - self.c1 * _F(b)


class _Val:
    """alpha^v (a + b alpha) + O(alpha^(v + r)); r = 0: the inexact zero
    O(alpha^v); r = None: the exact zero."""

    __slots__ = ("v", "a", "b", "r")

    def __init__(self, v, a, b, r):
        self.v, self.a, self.b, self.r = v, a, b, r

    def is_exact_zero(self):
        return self.r is None

    def is_zero(self):
        return self.r is None or self.r == 0

    def absprec(self):
        return None if self.r is None else self.v + self.r


def _make(E, a, b, absprec, cap):
    """The value a + b alpha (p-adic rationals) known to absolute precision
    absprec (None: exact, then capped at relative precision cap)."""
    if a == 0 and b == 0:
        if absprec is None:
            return _Val(None, 0, 0, None)
        return _Val(absprec, 0, 0, 0)
    v = E.val(a, b)
    if absprec is not None and v >= absprec:
        return _Val(absprec, 0, 0, 0)
    r = cap if absprec is None else min(cap, absprec - v)
    v, a, b = E.normalize(a, b, r)
    a, b = E.reduce(a, b, r)
    return _Val(v, a, b, r)


# ------------------------------------------------------------------ parents

_EXTS = {}


class EisensteinExtensionGeneric:
    """Qp(alpha) or Zp(alpha), alpha a root of an Eisenstein polynomial
    x^2 + c1*x + c0 (p | c1, p || c0), capped relative precision.

    EXAMPLES::

        sage: R.<x> = Qp(19, 5)[]
        sage: L.<alpha> = Qp(19, 5).extension(x^2 + 19); L
        19-adic Eisenstein Extension Field in alpha defined by x^2 + 19
        sage: alpha^2, L(19), (1 + alpha)^-1
        (alpha^2 + O(alpha^12), 18*alpha^2 + alpha^4 + O(alpha^12), 1 + 18*alpha + alpha^2 + alpha^4 + 18*alpha^5 + alpha^6 + alpha^8 + 18*alpha^9 + O(alpha^10))
    """

    def __init__(self, base, c1, c0, name, varname, k=None):
        self._base, self._p = base, base.prime()
        self._c1, self._c0 = c1, c0
        self._name, self._varname = name, varname
        self._E = _Ext(self._p, c1, c0)
        self._field = base.is_field()
        # k: the absolute precision of the defining coefficients (None:
        # exact); they determine alpha^2 only modulo p^k = alpha^(2k)
        self._k = k
        self._prec = 2 * (base.precision_cap() if k is None else min(base.precision_cap(), k))

    def __repr__(self):
        return "%d-adic Eisenstein Extension %s in %s defined by %s" % (
            self._p, "Field" if self._field else "Ring", self._name, self._poly_str())

    def _poly_str(self):
        x = self._varname
        s = "%s^2" % x
        if self._c1:
            s += " %s %s*%s" % ("+" if self._c1 > 0 else "-", abs(self._c1), x) if abs(self._c1) != 1 else " %s %s" % ("+" if self._c1 > 0 else "-", x)
        s += " %s %s" % ("+" if self._c0 > 0 else "-", abs(self._c0))
        return s

    def _latex_(self):
        from _sage_poly import _latex_variable_name
        return "%s[%s]" % (self._base._latex_(), _latex_variable_name(self._name))

    def __reduce__(self):
        return _extension, (self._base, self._c1, self._c0, self._name, self._varname, self._k)

    def __hash__(self):
        return hash((self._p, self._c1, self._c0, self._name, self._field, self._prec, self._k))

    def __eq__(self, o):
        return self is o

    def __ne__(self, o):
        return self is not o

    def _element(self, x):
        return EisensteinExtensionElement(self, x)

    # ------------------------------------------------------------ queries
    def prime(self):
        """p.

        EXAMPLES::

            sage: R.<x> = Qp(19, 5)[]; L.<alpha> = Qp(19, 5).extension(x^2 + 19)
            sage: L.prime(), L.precision_cap(), L.degree(), L.e(), L.f()
            (19, 10, 2, 2, 1)
        """
        return _sa().Integer(self._p)

    residue_characteristic = prime

    def precision_cap(self):
        """The relative precision cap, in powers of the uniformizer (twice the
        base's).

        EXAMPLES::

            sage: R.<x> = Qp(19, 5)[]; L.<alpha> = Qp(19, 5).extension(x^2 + 19)
            sage: L.precision_cap()
            10
        """
        return _sa().Integer(self._prec)

    def degree(self):
        """The degree over the base, 2.

        EXAMPLES::

            sage: R.<x> = Qp(19, 5)[]; L.<alpha> = Qp(19, 5).extension(x^2 + 19)
            sage: L.degree()
            2
        """
        return _sa().Integer(2)

    absolute_degree = degree

    def e(self):
        """The ramification index, 2.

        EXAMPLES::

            sage: R.<x> = Qp(19, 5)[]; L.<alpha> = Qp(19, 5).extension(x^2 + 19)
            sage: L.e()
            2
        """
        return _sa().Integer(2)

    absolute_e = ramification_index = e

    def f(self):
        """The residue degree, 1.

        EXAMPLES::

            sage: R.<x> = Qp(19, 5)[]; L.<alpha> = Qp(19, 5).extension(x^2 + 19)
            sage: L.f()
            1
        """
        return _sa().Integer(1)

    absolute_f = inertia_degree = f

    def base_ring(self):
        """The p-adic ring or field it extends.

        EXAMPLES::

            sage: R.<x> = Qp(19, 5)[]; L.<alpha> = Qp(19, 5).extension(x^2 + 19)
            sage: L.base_ring()
            19-adic Field with capped relative precision 5
        """
        return self._base

    def ground_ring(self):
        return self._base

    def is_field(self, proof=True):
        """Whether this extends Qp (rather than Zp).

        EXAMPLES::

            sage: R.<x> = Qp(19, 5)[]; L.<alpha> = Qp(19, 5).extension(x^2 + 19)
            sage: L.is_field()
            True
        """
        return self._field

    def is_exact(self):
        return False

    def characteristic(self):
        return _sa().Integer(0)

    def defining_polynomial(self, exact=False):
        """The Eisenstein polynomial, over the base (over ZZ if exact).

        EXAMPLES::

            sage: R.<x> = Qp(19, 5)[]; L.<alpha> = Qp(19, 5).extension(x^2 + 19)
            sage: L.defining_polynomial(exact=True)
            x^2 + 19
        """
        if exact:
            Z = _sa().ZZ if _F(self._c1).denominator == _F(self._c0).denominator == 1 else _sa().QQ
            x = _sa().PolynomialRing(Z, self._varname).gen()
            return x ** 2 + Z(self._c1) * x + Z(self._c0)
        # (the coefficients below the leading one to absolute precision
        # cap + 1, as Sage gives them: x^2 + O(19^6)*x + 19 + O(19^6))
        B = self._base
        ap = self._prec // 2 + 1
        R = PolynomialRing_padic(B, self._varname)
        return R([B(self._c0, absprec=ap), B(self._c1, absprec=ap), B(1) if self._k is None else B(1, absprec=ap)])

    modulus = defining_polynomial

    def uniformizer(self):
        """alpha.

        EXAMPLES::

            sage: R.<x> = Qp(19, 5)[]; L.<alpha> = Qp(19, 5).extension(x^2 + 19)
            sage: L.uniformizer()
            alpha + O(alpha^11)
        """
        return self._element(_Val(1, 1, 0, self._prec))

    def gen(self, n=0):
        """The generator alpha (the uniformizer).

        EXAMPLES::

            sage: R.<x> = Qp(19, 5)[]; L.<alpha> = Qp(19, 5).extension(x^2 + 19)
            sage: L.gen()
            alpha + O(alpha^11)
        """
        if n != 0:
            raise IndexError("only one generator")
        return self.uniformizer()

    def gens(self):
        """(alpha,).

        EXAMPLES::

            sage: R.<x> = Qp(19, 5)[]; L.<alpha> = Qp(19, 5).extension(x^2 + 19)
            sage: L.gens()
            (alpha + O(alpha^11),)
        """
        return (self.gen(),)

    def ngens(self):
        return 1

    def _first_ngens(self, k):
        return self.gens()[:k]

    def zero(self):
        """The exact zero.

        EXAMPLES::

            sage: R.<x> = Qp(19, 5)[]; L.<alpha> = Qp(19, 5).extension(x^2 + 19)
            sage: L.zero()
            0
        """
        return self._element(_Val(None, 0, 0, None))

    def one(self):
        """1.

        EXAMPLES::

            sage: R.<x> = Qp(19, 5)[]; L.<alpha> = Qp(19, 5).extension(x^2 + 19)
            sage: L.one()
            1 + O(alpha^10)
        """
        return self(1)

    def fraction_field(self):
        """The extension of the base's fraction field (itself for a field).

        EXAMPLES::

            sage: R.<x> = Zp(19, 5)[]; A.<a> = Zp(19, 5).extension(x^2 + 19)
            sage: A.fraction_field()
            19-adic Eisenstein Extension Field in a defined by x^2 + 19
        """
        if self._field:
            return self
        return _extension(self._base.fraction_field(), self._c1, self._c0, self._name, self._varname, self._k)

    def integer_ring(self):
        """The extension of the base's ring of integers.

        EXAMPLES::

            sage: R.<x> = Qp(19, 5)[]; L.<alpha> = Qp(19, 5).extension(x^2 + 19)
            sage: L.integer_ring()
            19-adic Eisenstein Extension Ring in alpha defined by x^2 + 19
        """
        if not self._field:
            return self
        return _extension(self._base.integer_ring(), self._c1, self._c0, self._name, self._varname, self._k)

    def residue_field(self):
        """The residue field, F_p.

        EXAMPLES::

            sage: R.<x> = Qp(19, 5)[]; L.<alpha> = Qp(19, 5).extension(x^2 + 19)
            sage: L.residue_field()
            Finite Field of size 19
        """
        return _sa().GF(self._p)

    def __getitem__(self, names):
        if isinstance(names, list):
            import _sage_series
            return _sage_series._series_ring_from_list(self, names)
        raise NotImplementedError("polynomial rings over p-adic extensions are not available in sagebrush yet")

    # --------------------------------------------------------- conversion
    def __call__(self, x=0, absprec=None, relprec=None):
        """Convert an integer, rational, element of the base or of an
        extension by the same polynomial.

        EXAMPLES::

            sage: R.<x> = Qp(19, 5)[]; L.<alpha> = Qp(19, 5).extension(x^2 + 19)
            sage: L(5), L(1/19), L(Qp(19, 3)(2)), L(0)
            (5 + O(alpha^10), 18*alpha^-2 + 1 + O(alpha^8), 2 + O(alpha^6), 0)
        """
        E, cap = self._E, self._prec
        absprec, relprec = _prec_arg(absprec), _prec_arg(relprec)
        if isinstance(x, EisensteinExtensionElement):
            if (x._parent._p, x._parent._c1, x._parent._c0) != (self._p, self._c1, self._c0):
                raise TypeError("no conversion between %r and %r" % (x._parent, self))
            if x._parent._varname != self._varname:
                raise NotImplementedError("extension conversion with different polynomial variables")
            y = x._x
            if not self._field and not y.is_zero() and y.v < 0:
                raise ValueError("element has negative valuation")
            if self is not x._parent and self is not x._parent.fraction_field() and not y.is_zero():
                # The constant coefficient sets the absolute precision after
                # conversion through a different ground ring.
                y = _convert_extension(self, x._parent, y)
            y = _recap(E, y, cap)
        elif type(x).__name__ == "pAdicCappedRelativeElement":
            if x.parent().prime() != self._p:
                raise TypeError("no conversion between %r and %r" % (x.parent(), self))
            y = _from_base(E, x, cap)
            if not self._field and y.v is not None and y.v < 0:
                raise ValueError("element has negative valuation")
        elif isinstance(x, (list, tuple, Polynomial_padic)) or type(x).__name__ == "Polynomial":
            coeffs = x if isinstance(x, (list, tuple)) else x.list()
            if len(coeffs) > 2:
                raise NotImplementedError("extension conversion requires at most two coefficients")
            y = _Val(None, 0, 0, None)
            for i, coefficient in enumerate(coeffs):
                c = _from_base(E, self._base(coefficient), cap)
                if not c.is_exact_zero():
                    c = _Val(c.v + i, c.a, c.b, c.r)
                    # An inexact power-basis coefficient bounds the whole
                    # element at its original absolute precision in base units.
                    if isinstance(coefficient, pAdicCappedRelativeElement):
                        n = coefficient._x.absprec()
                        c = _add_bigoh(c, 2 * n)
                    elif type(coefficient).__name__.startswith("IntegerMod"):
                        n = _prime_power_exponent(coefficient.modulus(), self._p)
                        c = _add_bigoh(c, 2 * n)
                y = _add(E, y, c, cap)
        elif type(x).__name__.startswith("IntegerMod"):
            n = _prime_power_exponent(x.modulus(), self._p)
            y = _make(E, _F(int(x.lift())), 0, n, cap)
        else:
            if _sa()._real_kind(x) is not None:
                raise TypeError("cannot convert a real to a p-adic extension element")
            if isinstance(x, str):
                x = _F(x)
            if hasattr(x, "_rational_") and not isinstance(x, (int, _F)):
                x = x._rational_()
            try:
                q = _F(x)
            except (TypeError, ValueError):
                raise TypeError("unable to convert %r to %r" % (x, self))
            if not self._field and q != 0 and q.denominator % self._p == 0:
                raise ValueError("element has negative valuation")
            y = _make(E, q, 0, None, cap)
        if relprec is not None and y.r:
            # (relative precision <= 0: the inexact zero O(alpha^v), as Sage)
            y = _recap(E, y, relprec) if relprec > 0 else _Val(y.v, 0, 0, 0)
        el = self._element(y)
        if absprec is not None:
            el = el._parent._element(_add_bigoh(el._x, absprec))
        return el

    def __contains__(self, x):
        # (of a ring of polynomials in several variables or over another such ring only the zero, and of a field of
        # fractions nothing, as in Sage)
        if (_parents._is_a(x, _parents._FRACTIONS) or type(x).__name__ == "QuotientRingElement"
                or _parents._is_a(x, _parents._SEVERAL + _parents._TOWER) and x != 0):
            return False
        return not _is_real(x) and _member(self, x)


class EisensteinExtensionFieldCappedRelative(EisensteinExtensionGeneric):
    pass


class EisensteinExtensionRingCappedRelative(EisensteinExtensionGeneric):
    pass


def _extension(base, c1, c0, name, varname, k=None):
    key = (base, c1, c0, name, varname, k)
    if key not in _EXTS:
        cls = EisensteinExtensionFieldCappedRelative if base.is_field() else EisensteinExtensionRingCappedRelative
        _EXTS[key] = cls(base, c1, c0, name, varname, k)
    return _EXTS[key]


def extension(base, modulus, names=None, prec=None, print_mode=None, implementation=None, **kwds):
    """base.extension(f, names='alpha') for a monic Eisenstein quadratic f
    (see Qp(p).extension).

    EXAMPLES::

        sage: R.<x> = Qp(3, 6)[]
        sage: M.<b> = Qp(3, 6).extension(x^2 - 3*x + 3); M
        3-adic Eisenstein Extension Field in b defined by x^2 - 3*x + 3
        sage: M(-1)
        2 + b^2 + b^3 + b^4 + b^5 + b^6 + b^7 + b^8 + b^9 + b^10 + b^11 + O(b^12)

    p-integral rational coefficients are kept exactly; the precision cap is
    limited by that of p-adic coefficients (as in Sage).  A polynomial over
    another prime, or one whose coefficients do not determine that it is
    Eisenstein, is refused (Sage aborts on these)::

        sage: Qp(3, 6).extension(polygen(QQ)^2 + 3/2, names='a')
        3-adic Eisenstein Extension Field in a defined by x^2 + 3/2
        sage: Qp(3, 6).extension(Qp(3, 4)['y'].gen()^2 + 3, names='a').precision_cap()
        8
        sage: Qp(3, 6).extension(Qp(5, 6)['y'].gen()^2 + 3, names='a')  # sagebrush only
        Traceback (most recent call last):
        ...
        TypeError: the modulus (1 + O(5^6))*y^2 + 3 + O(5^6) is not over the 3-adics
        sage: Qp(3, 6).extension(x^2 + Qp(3, 6)(0, 0)*x + 3, names='a')  # sagebrush only
        Traceback (most recent call last):
        ...
        _padic.PrecisionError: not enough precision on the coefficients of (1 + O(3^6))*x^2 + O(3^0)*x + 3 + O(3^7) to define an Eisenstein extension
    """
    if names is None:
        raise TypeError("You must specify the name of the generator.")
    if isinstance(names, (tuple, list)):
        if len(names) != 1:
            raise ValueError("expected one generator name, not %d" % len(names))
        names = names[0]
    name = str(names)
    if prec is not None or print_mode is not None or implementation is not None or kwds:
        raise NotImplementedError("extension options (prec, print_mode, implementation, ...) are not available in sagebrush yet")
    p = base.prime()
    coeffs, varname, k = _poly_coefficients(modulus, p)
    if any(_F(c).denominator % p == 0 for c in coeffs):
        raise ValueError("the modulus must be %d-integral" % p)
    if len(coeffs) > 2 and not (coeffs[-1] == 1 and _eisenstein(coeffs, p)):
        # (loaded on first use: unramified extensions live in their own module)
        import _sage_padic_qq
        if _sage_padic_qq.is_unramified(coeffs, p):
            if k is not None and coeffs[-1] == 1:
                coeffs = _sage_padic_qq.simplest(modulus._c[:len(coeffs)], p)
            return _sage_padic_qq.extension(base, coeffs, name, varname, k)
    if len(coeffs) - 1 != 2 or coeffs[-1] != 1:
        if len(coeffs) - 1 >= 2 and coeffs[-1] == 1 and _eisenstein(coeffs, p):
            raise NotImplementedError("Eisenstein extensions of degree %d are not available in sagebrush yet (degree 2 only)" % (len(coeffs) - 1))
        raise NotImplementedError("p-adic extensions by %s are not available in sagebrush yet (monic Eisenstein polynomials of degree 2 only)" % (modulus,))
    if k is not None:
        # (p | c1 and p || c0 must be determined: c0 known modulo p^2)
        if k < 1 or modulus._c[0] is None or modulus._c[0].precision_absolute() < 2:
            raise PrecisionError("not enough precision on the coefficients of %s to define an Eisenstein extension" % (modulus,))
    if not _eisenstein(coeffs, p):
        raise NotImplementedError("Extensions by general polynomials not yet supported.  Please use an unramified or Eisenstein polynomial.  (In sagebrush: monic Eisenstein polynomials of degree 2 only.)")
    # (p-integral rational coefficients are kept exactly, as Sage does; the
    # precision is limited by that of p-adic coefficients, as Sage's)
    return _extension(base, _exact(coeffs[1]), _exact(coeffs[0]), name, varname, k)


def _exact(c):
    """The rational c, as an int when it is one."""
    c = _F(c)
    return c.numerator if c.denominator == 1 else c


def _eisenstein(coeffs, p):
    c0 = coeffs[0]
    return c0 != 0 and _vp(c0, p) == 1 and all(c == 0 or _vp(c, p) >= 1 for c in coeffs[1:-1]) and all(_F(c).denominator % p != 0 for c in coeffs)


def _poly_coefficients(f, p):
    """(rational coefficients from the constant term, variable name,
    smallest absolute precision of a p-adic coefficient or None) of a
    polynomial over ZZ, QQ or a p-adic ring of the prime p (the p-adic
    coefficients lifted)."""
    if isinstance(f, Polynomial_padic):
        if f._R._base.prime() != p:
            raise TypeError("the modulus %r is not over the %d-adics" % (f, p))
        cs, k = [], None
        for c in f._c[:int(f.degree()) + 1]:  # (without leading coefficients that are 0)
            if c is None or c._x.is_exact_zero():
                cs.append(0)
                continue
            n = int(c.precision_absolute())
            k = n if k is None else min(k, n)
            if c.is_zero():
                cs.append(0)
            else:
                # the centered lift (-3, not 3^7 - 3, for 16 + 18*19 + ...)
                m = _F(p) ** n
                q = _F(c.lift())
                cs.append(q - m if q > m / 2 else q)
        return cs, f._R._name, k
    if hasattr(f, "list") and hasattr(f, "parent"):
        cs = [_F(c) for c in f.list()]
        return cs, str(f.parent().variable_name()), None
    raise TypeError("the modulus must be a polynomial, not %r" % (f,))


def _from_base(E, x, cap):
    """An element of Qp or Zp, in the extension: alpha-valuation 2 v and
    relative precision 2 r."""
    y = x._x
    if y.is_exact_zero():
        return _Val(None, 0, 0, None)
    if y.is_zero():
        return _Val(2 * y.v, 0, 0, 0)
    q = _F(y.u) * _F(E.p) ** y.v
    return _make(E, q, 0, 2 * (y.v + y.r), min(cap, 2 * y.r))


def _convert_extension(P, Q, y):
    """Convert through the source's finite-precision power basis."""
    E, p = P._E, P._p
    j, odd = divmod(y.v, 2)
    r = min(y.r, P._prec - odd)
    if r <= 0:
        return _Val(y.v + r, 0, 0, 0)
    a, b = y.a, y.b
    k = Q._prec // 2
    if r + 2 > 2 * k and (j or odd):
        # The source's defining coefficients in this conversion are
        # their representatives modulo the ground ring's cap.
        c0 = _mod(Q._c0, p, k)
        if j < 0 and not c0:
            if not odd:
                # For an even negative valuation, the power-basis scale is
                # a power of p. Both parents use the same unit alpha^2 / p,
                # so the source and destination factors cancel.
                return _recap(E, y, r)
            # The constant coefficient has valuation one. Retain its first
            # nonzero digit so that alpha^2 / p is invertible.
            c0 = p * _mod(_F(Q._c0, p), p, 1)
        S = _Ext(p, _mod(Q._c1, p, k), c0)
        work = r + odd
        a, b = S.mul(a, b, *_uniformizer_unit_power(S, j, work))
        if odd:
            a, b = S.mul_alpha(a, b)
        a, b = E.mul(a, b, *_uniformizer_unit_power(E, -j, work))
        if odd:
            a, b = E.div_alpha(a, b)
    a, b = E.reduce(a, b, r)
    return _Val(y.v, a, b, r) if a or b else _Val(y.v + r, 0, 0, 0)


def _uniformizer_unit_power(E, n, r):
    """(alpha^2 / p)^n as a unit pair modulo alpha^r."""
    a, b = -_F(E.c0, E.p), -_F(E.c1, E.p)
    if n < 0:
        a, b = E.inverse(a, b)
    a, b = E.reduce(a, b, r)
    x, y = 1, 0
    n = abs(n)
    while n:
        if n & 1:
            x, y = E.reduce(*E.mul(x, y, a, b), r)
        n >>= 1
        if n:
            a, b = E.reduce(*E.mul(a, b, a, b), r)
    return x, y


def _recap(E, y, cap):
    if y.is_zero() or y.r <= cap:
        return y
    a, b = E.reduce(y.a, y.b, cap)
    return _Val(y.v, a, b, cap)


def _add_bigoh(y, n):
    """y known only modulo alpha^n."""
    if y.is_exact_zero():
        return _Val(n, 0, 0, 0)
    if y.absprec() <= n:
        return y
    if y.is_zero() or y.v >= n:
        return _Val(n, 0, 0, 0)
    return _Val(y.v, y.a, y.b, n - y.v)


# ------------------------------------------------------------------ elements

class EisensteinExtensionElement:
    """An element of an Eisenstein extension of Qp or Zp.

    EXAMPLES::

        sage: R.<x> = Qp(19, 5)[]; L.<alpha> = Qp(19, 5).extension(x^2 + 19)
        sage: (3 + 2*alpha)*(5 - alpha), alpha.valuation(), alpha.precision_absolute()
        (15 + 7*alpha + 17*alpha^2 + alpha^4 + O(alpha^10), 1, 11)
    """

    __slots__ = ("_parent", "_x")

    def __init__(self, parent, x):
        if x.r is not None and x.r > 0 and x.v is not None:
            # canonical: the unit reduced modulo alpha^r
            a, b = parent._E.reduce(x.a, x.b, x.r)
            x = _Val(x.v, a, b, x.r)
        self._parent, self._x = parent, x

    def parent(self):
        return self._parent

    # ---------------------------------------------------------- printing
    def __repr__(self):
        return self._repr_()

    def _repr_(self, latex=False):
        P, x = self._parent, self._x
        if x.is_exact_zero():
            return "0"
        if latex:
            from _sage_poly import _latex_variable_name
            name = _latex_variable_name(P._name)
        else:
            name = P._name

        def mono(e):
            if e == 0:
                return "1"
            if e == 1:
                return name
            return ("%s^{%d}" if latex else "%s^%d") % (name, e)

        big = "O(%s)" % mono(x.absprec()) if x.absprec() != 0 else ("O(%s^{0})" % name if latex else "O(%s^0)" % name)
        if x.is_zero():
            return big
        terms = []
        for i, d in enumerate(P._E.digits(x.a, x.b, x.r)):
            if d == 0:
                continue
            e = x.v + i
            if e == 0:
                terms.append(str(d))
            elif d == 1:
                terms.append(mono(e))
            else:
                terms.append("%d%s%s" % (d, " " if latex else "*", mono(e)))
        return " + ".join(terms + [big])

    def _latex_(self):
        return self._repr_(latex=True)

    def str(self):
        return self._repr_()

    # ---------------------------------------------------------- queries
    def valuation(self):
        """The alpha-adic valuation (+Infinity for the exact zero).

        EXAMPLES::

            sage: R.<x> = Qp(19, 5)[]; L.<alpha> = Qp(19, 5).extension(x^2 + 19)
            sage: L(19).valuation(), L(0).valuation()
            (2, +Infinity)
        """
        if self._x.is_exact_zero():
            return _sa().infinity
        return _sa().Integer(self._x.v)

    ordp = valuation

    def precision_absolute(self):
        """The absolute precision, in powers of alpha.

        EXAMPLES::

            sage: R.<x> = Qp(19, 5)[]; L.<alpha> = Qp(19, 5).extension(x^2 + 19)
            sage: L(19).precision_absolute()
            12
        """
        if self._x.is_exact_zero():
            return _sa().infinity
        return _sa().Integer(self._x.absprec())

    def precision_relative(self):
        """The relative precision, in powers of alpha.

        EXAMPLES::

            sage: R.<x> = Qp(19, 5)[]; L.<alpha> = Qp(19, 5).extension(x^2 + 19)
            sage: L(19).precision_relative()
            10
        """
        return _sa().Integer(self._x.r or 0)

    def unit_part(self):
        """alpha^-v times this element.

        EXAMPLES::

            sage: R.<x> = Qp(19, 5)[]; L.<alpha> = Qp(19, 5).extension(x^2 + 19)
            sage: alpha.unit_part()
            1 + O(alpha^10)
        """
        x = self._x
        if x.is_zero():
            return self._parent._element(_Val(0, 0, 0, 0))
        return self._parent._element(_Val(0, x.a, x.b, x.r))

    def is_zero(self, absprec=None):
        """Whether this is 0 (to its precision, or to alpha^absprec).

        EXAMPLES::

            sage: R.<x> = Qp(19, 5)[]; L.<alpha> = Qp(19, 5).extension(x^2 + 19)
            sage: L(19).is_zero(), L(19).is_zero(2), (alpha - alpha).is_zero()
            (False, True, True)
        """
        x = self._x
        if absprec is None:
            return x.is_zero()
        if x.is_exact_zero():
            return True
        n = _prec_arg(absprec)
        if n is None:
            raise TypeError("precision must be an integer")
        if x.is_zero() and n > x.v:
            raise PrecisionError("not enough precision to determine if element is zero")
        return x.v >= n

    def __bool__(self):
        return not self._x.is_zero()

    def expansion(self, n=None, lift_mode="simple"):
        """The digits in the uniformizer, with trailing zeros omitted."""
        P, x = self._parent, self._x
        p = P._p
        if lift_mode not in ("simple", "smallest", "teichmuller"):
            raise ValueError("unknown lift mode")
        if n is not None:
            n = _prec_arg(n)
            if n is None:
                raise TypeError("digit index must be an integer")
            if not x.is_exact_zero() and n >= x.absprec():
                raise PrecisionError("the element is not known to that precision")
            if x.is_zero() or n < x.v:
                return _sa().Integer(0)
        elif x.is_zero():
            return []
        padding = 0 if P._field else max(0, x.v)
        bits = p.bit_length() * (x.r if lift_mode == "teichmuller" else 1)
        count = x.r if n is None else n - x.v + 1
        need = (padding * 8 if n is None else 0) + count * (128 + (bits + 7) // 8)
        _check_padic_memory("A p-adic extension digit expansion", need)
        a, b = P._E.reduce(x.a, x.b, x.r)
        out, last = [], 0
        for i in range(count):
            r = x.r - i
            d = a % p
            if lift_mode == "teichmuller":
                w = _Padic.teichmuller(p, d, (r + 1) // 2)
                digit = P(w, r)
            else:
                w = d - p if lift_mode == "smallest" and d > p // 2 else d
                digit = _sa().Integer(w)
            if n is None:
                out.append(digit)
                if w:
                    last = i + 1
            a, b = P._E.reduce(*P._E.div_alpha(a - w, b), r - 1)
        if n is not None:
            return digit
        return [_sa().Integer(0)] * padding + out[:last]

    def log(self, p_branch=None, pi_branch=None, aprec=None, change_frac=False, algorithm=None):
        """The p-adic logarithm in this quadratic Eisenstein extension."""
        P, x = self._parent, self._x
        if algorithm not in (None, "generic", "binary_splitting"):
            raise ValueError("unknown logarithm algorithm")
        if p_branch is not None and pi_branch is not None:
            raise ValueError("specify only one logarithm branch")
        if x.is_zero():
            raise ValueError("logarithm is not defined at zero")
        if x.v != 0 and p_branch is None and pi_branch is None:
            raise ValueError("you must specify a branch of the logarithm for non-units")
        n = _prec_arg(aprec)
        y = P._element(_log_unit(P, x.a, x.b, x.r))
        if x.v != 0:
            F = P.fraction_field()
            if p_branch is None:
                branch = F(pi_branch)
            else:
                eta = F([-_F(P._c0, P._p), -_F(P._c1, P._p)])
                branch = (F(p_branch) + eta.log()) / 2
            y = y + branch * x.v
            if not P._field and y.valuation() < 0 and not change_frac:
                raise ValueError("logarithm is not integral")
        if change_frac:
            P = P.fraction_field()
        return P._element(y._x if n is None else _add_bigoh(y._x, n))

    def exp(self, aprec=None, algorithm=None):
        """The p-adic exponential where v_alpha(x) > 2/(p - 1)."""
        P, x = self._parent, self._x
        if algorithm not in (None, "generic", "binary_splitting", "newton"):
            raise ValueError("unknown exponential algorithm")
        n = _prec_arg(aprec)
        A = P._prec if n is None else min(n, P._prec)
        if not x.is_exact_zero():
            if x.v * (P._p - 1) <= 2:
                raise ValueError("Exponential does not converge for that input.")
            A = min(A, x.absprec())
            if x.v < A:
                y = _extension_series(P, x.a, x.b, A, x.v, logarithm=False)
                return P._element(y)
        return P(1, A)

    def sqrt(self, *a, **k):
        raise NotImplementedError("extending using the sqrt function not yet implemented")

    square_root = sqrt

    def is_unit(self):
        """Whether this is invertible (a nonzero element of a field, a unit of a ring).

        EXAMPLES::

            sage: R.<x> = Zp(19, 5)[]; A.<a> = Zp(19, 5).extension(x^2 + 19)
            sage: A(a).is_unit(), A(1 + a).is_unit()
            (False, True)
        """
        x = self._x
        return not x.is_zero() and (self._parent._field or x.v == 0)

    def add_bigoh(self, n):
        """This element known only modulo alpha^n.

        EXAMPLES::

            sage: R.<x> = Qp(19, 5)[]; L.<alpha> = Qp(19, 5).extension(x^2 + 19)
            sage: alpha.add_bigoh(3), L(5).add_bigoh(3)
            (alpha + O(alpha^3), 5 + O(alpha^3))
        """
        if _is_plus_infinity(n):
            # (a real +infinity changes nothing, as in Sage's extensions)
            return self
        n = _prec_arg(n)
        if n is None:
            return self
        # (O(alpha^n) for n < 0 holds elements that are not integral)
        P = self._parent if n >= 0 else self._parent.fraction_field()
        return P._element(_add_bigoh(self._x, n))

    def norm(self):
        """The norm to the base: N(alpha)^v N(u), known to relative precision
        ceil(r/2) (a perturbation of u by alpha^r changes N(u) by a trace of
        an element of alpha^r O, which lies in p^ceil(r/2) Zp, plus a
        norm of valuation r).  The norm of O(alpha^n) is O(p^n): v_p(N(y))
        = v_alpha(y), and alpha^n has norm of valuation n.

        EXAMPLES::

            sage: R.<x> = Qp(19, 5)[]; L.<alpha> = Qp(19, 5).extension(x^2 + 19)
            sage: alpha.norm(), (1 + alpha).norm()
            (19 + O(19^6), 1 + 19 + O(19^5))

        The norm of an inexact zero (Sage raises AttributeError) contains
        the norms of the ball's elements of least valuation::

            sage: R.<x> = Qp(3, 6)[]; L.<a> = Qp(3, 6).extension(x^2 + 3)
            sage: [L(0).add_bigoh(n).norm() for n in (-3, -2, 3)]  # sagebrush only
            [O(3^-3), O(3^-2), O(3^3)]
            sage: (a^-3).norm().valuation(), ((1 + a)*a^-2).norm().valuation(), (2*a^3).norm().valuation()
            (-3, -2, 3)
        """
        P, x = self._parent, self._x
        B = P._base
        if x.is_exact_zero():
            return B(0)
        if x.is_zero():
            return B(0, absprec=x.v)
        val = _F(P._c0) ** x.v * P._E.norm(x.a, x.b)
        return B(val, relprec=(x.r + 1) // 2)

    def trace(self):
        """The trace to the base, known to absolute precision ceil(n/2), n the
        absolute precision (Tr maps alpha^n O into p^ceil(n/2) Zp).

        EXAMPLES::

            sage: R.<x> = Qp(19, 5)[]; L.<alpha> = Qp(19, 5).extension(x^2 + 19)
            sage: alpha.trace(), (1 + alpha).trace()
            (O(19^6), 2 + O(19^5))
        """
        P, x = self._parent, self._x
        B = P._base
        if x.is_exact_zero():
            return B(0)
        n = x.absprec()
        ap = -((-n) // 2)
        if x.is_zero() or x.v >= 2 * ap:
            # (alpha^v O lies in p^floor(v/2) O: its trace in p^ap Zp)
            return B(0, absprec=ap)
        a, b = P._E.shift(x.a, x.b, x.v)
        t = P._E.trace(a, b)
        if t == 0:
            return B(0, absprec=ap)
        return B(t, absprec=ap)

    # ------------------------------------------------------- arithmetic
    def _ground(self):
        """The element of the base ring equal to this one, to its precision,
        or None.

        EXAMPLES::

            sage: K = Qp(3, 4); W.<w> = K.extension(K['y'].gen()^2 - 3)
            sage: W(4) in K, K(W(4)), w in K
            (True, 1 + 3 + O(3^4), False)
            sage: K(w^2), K(W(0, 3))  # sagebrush only
            (3 + O(3^5), O(3^2))
        """
        P, x = self._parent, self._x
        B = P._base
        if x.is_exact_zero():
            return B(0)
        # (what is known modulo alpha^n is, in the base, known modulo p^ceil(n/2))
        n = -(-x.absprec() // 2)
        if x.is_zero():
            return B(0, n)
        j, odd = divmod(x.v, 2)
        if odd:
            return None  # (an element of the base has an even valuation)
        # alpha^(2j) = p^j eta^j, eta a unit
        E = P._E
        a, b = E.reduce(*E.mul(x.a, x.b, *_uniformizer_unit_power(E, j, x.r)), x.r)
        return None if b else B(_F(a) * _F(P._p) ** j, n)

    def _coerce(self, o):
        """(parent, self's value, o's value) or None."""
        P = self._parent
        if isinstance(o, EisensteinExtensionElement):
            Q = o._parent
            if P is Q or P is Q.fraction_field():
                return P, self._x, o._x
            if Q is P.fraction_field():
                return Q, self._x, o._x
            raise TypeError("unsupported operand parent(s): '%r' and '%r'" % (P, Q))
        if type(o).__name__ == "pAdicCappedRelativeElement" and o.parent().prime() == P._p:
            B = o.parent()
            R = P
            if B.is_field() and not P._field:
                R = P.fraction_field()
            if B.precision_cap() * 2 > R._prec and not (P._field and not B._field):
                if P._k is None:
                    raise TypeError("unsupported operand parent(s): '%r' and '%r'" % (P, B))
                # A defining polynomial with finite precision still fixes
                # the extension's cap over a more precise ground ring.
                R = _extension(_pushout_base(R._base, B), P._c1, P._c0, P._name, P._varname, P._k)
            return R, self._x, _from_base(R._E, o, R._prec)
        if isinstance(o, (int, _F)):
            q = _F(o)
            R = P.fraction_field() if isinstance(o, _F) else P
            return R, self._x, _make(R._E, q, 0, None, R._prec)
        return None

    def _new(self, R, x):
        if not R._field and not x.is_zero() and x.v < 0:
            R = R.fraction_field()
        return R._element(x)

    def __add__(self, o):
        t = self._coerce(o)
        if t is None:
            return NotImplemented
        R, x, y = t
        return self._new(R, _add(R._E, x, y, R._prec))

    __radd__ = __add__

    def __neg__(self):
        x = self._x
        if x.is_zero():
            return self
        return self._parent._element(_Val(x.v, -x.a, -x.b, x.r))

    def __pos__(self):
        return self

    def __sub__(self, o):
        t = self._coerce(o)
        if t is None:
            return NotImplemented
        R, x, y = t
        return self._new(R, _add(R._E, x, _neg(y), R._prec))

    def __rsub__(self, o):
        t = self._coerce(o)
        if t is None:
            return NotImplemented
        R, x, y = t
        return self._new(R, _add(R._E, y, _neg(x), R._prec))

    def __mul__(self, o):
        t = self._coerce(o)
        if t is None:
            return NotImplemented
        R, x, y = t
        return self._new(R, _mul(R._E, x, y, R._prec))

    __rmul__ = __mul__

    def __invert__(self):
        return self._inverse()

    def _inverse(self):
        P, x = self._parent, self._x
        _check_divisor(x)
        a, b = P._E.inverse(x.a, x.b)
        F = P.fraction_field()
        return F._element(_Val(-x.v, *F._E.reduce(a, b, x.r), x.r))

    def __truediv__(self, o):
        t = self._coerce(o)
        if t is None:
            return NotImplemented
        R, x, y = t
        _check_divisor(y)
        a, b = R._E.inverse(y.a, y.b)
        yi = _Val(-y.v, a, b, y.r)
        return self._new(R.fraction_field(), _mul(R._E, x, yi, R._prec))

    def __rtruediv__(self, o):
        t = self._coerce(o)
        if t is None:
            return NotImplemented
        R, x, y = t
        return R._element(y).__truediv__(R._element(x))

    def inverse_of_unit(self):
        """The inverse of a unit, in the same ring.

        EXAMPLES::

            sage: R.<x> = Zp(19, 5)[]; A.<a> = Zp(19, 5).extension(x^2 + 19)
            sage: A(1 + a).inverse_of_unit()
            1 + 18*a + a^2 + a^4 + 18*a^5 + a^6 + a^8 + 18*a^9 + O(a^10)
        """
        if not self.is_unit():
            raise ValueError("element is not a unit")
        r = self._inverse()
        return r if self._parent._field else self._parent(r)

    def __pow__(self, n):
        """x^n for an integer n (a rational exponent, even 1/1, raises
        NotImplementedError, as in Sage).  The relative precision of u^n is
        min_k (2 v_p(binomial(n, k)) + k r): (u + d)^n - u^n is
        sum_k binomial(n, k) u^(n-k) d^k with v_alpha(d) >= r.

        EXAMPLES::

            sage: R.<x> = Qp(3, 4)[]; L.<a> = Qp(3, 4).extension(x^2 - 3*x + 3)
            sage: L(Qp(3, 4)(-15))^-3
            2*a^-6 + a^-4 + a^-3 + 2*a^-2 + a + O(a^2)
        """
        if isinstance(n, _F) and not isinstance(n, int):
            raise NotImplementedError("p-adic extension elements to rational powers are not available")
        if type(n).__name__ == "pAdicCappedRelativeElement":
            raise NotImplementedError("p-adic exponents are not available in sagebrush yet")
        n = _int_exponent(n)
        P, x = self._parent, self._x
        if x.is_zero() and not x.is_exact_zero():
            return P._element(_Val(n * x.v, 0, 0, 0))
        if n == 0:
            return P.one()
        if n < 0:
            return P._element((self._inverse() ** (-n))._x)
        if x.is_exact_zero():
            return self
        r = None
        for k in range(1, n + 1):
            if r is not None and k * x.r >= r:
                break
            t = 2 * _vbinom(n, k, P._p) + k * x.r
            r = t if r is None else min(r, t)
        r = min(r, P._prec)
        a, b = 1, 0
        ba, bb, m = x.a, x.b, n
        while m:
            if m & 1:
                a, b = P._E.reduce(*P._E.mul(a, b, ba, bb), r)
            m >>= 1
            if m:
                ba, bb = P._E.reduce(*P._E.mul(ba, bb, ba, bb), r)
        return P._element(_Val(n * x.v, a, b, r))

    # ------------------------------------------------------- comparison
    def __eq__(self, o):
        if type(o).__name__ in ("Polynomial_padic", "Polynomial", "MPolynomial"):
            o = constant_value(o, self._parent)
            if o is None:
                return False
        if type(o).__name__ == "Series":
            return NotImplemented  # (its own comparison decides)
        try:
            d = self - o
        except (TypeError, ValueError):
            return False
        if d is NotImplemented:
            return NotImplemented
        return d._x.is_zero()

    def __ne__(self, o):
        r = self.__eq__(o)
        return r if r is NotImplemented else not r

    # (unhashable, as in Sage: equality up to precision is not transitive,
    # so no hash agrees with it and with the hash of the integers)
    __hash__ = None


def constant_value(f, P):
    """The value of the constant polynomial f where f and the elements of the
    extension P have a common parent, else None: f is over ZZ, QQ or the
    p-adics with no more digits than P's ground ring.

    EXAMPLES::

        sage: K.<t> = Qq(9, 2); W.<w> = Qp(3, 2).extension(QQ['y'].gen()^2 - 3)
        sage: K(1) == Zp(3, 2)['x'](1), K(1) == Zp(3, 4)['x'](1), Zp(3, 4)['x'](1) in K
        (True, False, False)
        sage: W(1) == QQ['x'](1), W(1) == QQ['x,y'](1), W(1) == Qp(3, 4)['x'](1), W(1) == ZZ['x'].gen()
        (True, True, False, False)
    """
    if type(f).__name__ == "MPolynomial":
        return f.constant_coefficient() if f.is_constant() and f.parent().base_ring() in (_sa().ZZ, _sa().QQ) else None
    if f.degree() > 0:
        return None
    B = f.base_ring()
    if type(f).__name__ == "Polynomial_padic":
        G = P.ground_ring()
        return B(f[0]) if B.prime() == G.prime() and B.precision_cap() <= G.precision_cap() else None
    return f[0] if B in (_sa().ZZ, _sa().QQ) else None


def _log_unit(P, a, b, A):
    p = P._p
    m = p ** ((A + 1) // 2)
    w = _Padic.teichmuller(p, a, (A + 1) // 2)
    wi = pow(w, -1, m)
    a, b = P._E.reduce(a * wi - 1, b * wi, A)
    if a == b == 0:
        return _Val(A, 0, 0, 0)
    return _extension_series(P, a, b, A, P._E.val(a, b), logarithm=True)


def _extension_series(P, a, b, A, s, logarithm):
    """Sum log(1+z) or exp(z) modulo alpha^A by keeping enough extra
    digits in each power of z to divide its denominator. For exp the input
    pair represents the unit of z, and for log it represents z itself."""
    E, p = P._E, P._p
    if logarithm:
        # For k >= 1, 2 floor(log_2 k) <= k/2 + 2. Thus
        # k*s - 2*v_p(k) >= k*(s - 1/2) - 2.
        end = -(-2 * (A + 2) // (2 * s - 1))
        extra = 2 * max(0, end.bit_length() - 1)
    else:
        # v_p(k!) <= k/(p - 1).
        end = -(-A * (p - 1) // (s * (p - 1) - 2))
        extra = 2 * (end // (p - 1))
    work = A + extra
    bits = work * p.bit_length()
    coeff_bits = max(abs(c.numerator).bit_length() + c.denominator.bit_length()
                     for c in (E.c0, E.c1))
    _check_padic_memory("A p-adic extension series", 64 * ((bits + coeff_bits + 7) // 8))
    if not logarithm:
        for _ in range(s):
            a, b = E.reduce(*E.mul_alpha(a, b), work)
    m = p ** ((A + 1) // 2)
    za, zb, ta, tb = 1, 0, int(not logarithm), 0
    fv, fu = 0, 1
    for k in range(1, end):
        za, zb = E.reduce(*E.mul(za, zb, a, b), work)
        kv, ku = _integer_val_unit(k, p)
        if logarithm:
            dv, du = kv, -ku if k % 2 == 0 else ku
        else:
            fv, fu = fv + kv, fu * ku % m
            dv, du = fv, fu
        if k * s - 2 * dv < A:
            d, inverse = p ** dv, pow(du, -1, m)
            ta, tb = E.reduce(ta + za // d * inverse, tb + zb // d * inverse, A)
    return _make(E, ta, tb, A, P._prec)


def _is_plus_infinity(n):
    """Whether n is a real +infinity (a float or a real of any precision)."""
    if isinstance(n, float):
        return n == float("inf")
    if hasattr(n, "exact_rational") and hasattr(n, "is_infinity"):
        try:
            return bool(n.is_infinity()) and n > 0
        except (TypeError, ValueError):
            return False
    return False


def _vbinom(n, k, p):
    """v_p(binomial(n, k)), by Kummer's theorem (the carries adding k and
    n - k in base p)."""
    carries, c, a, b = 0, 0, k, n - k
    while a or b or c:
        s = a % p + b % p + c
        c = 1 if s >= p else 0
        carries += c
        a //= p
        b //= p
    return carries


def _check_divisor(y):
    if y.is_exact_zero():
        raise ZeroDivisionError("cannot divide by zero")
    if y.is_zero():
        from _padic import PrecisionError
        raise PrecisionError("cannot divide by something indistinguishable from zero")


def _neg(y):
    if y.is_zero():
        return y
    return _Val(y.v, -y.a, -y.b, y.r)


def _add(E, x, y, cap):
    if x.is_exact_zero():
        return y if y.is_exact_zero() or y.is_zero() or y.r <= cap else _recap(E, y, cap)
    if y.is_exact_zero():
        return x
    A = min(x.absprec(), y.absprec())
    if x.is_zero() and y.is_zero():
        return _Val(A, 0, 0, 0)
    if x.is_zero():
        return _Val(y.v, y.a, y.b, min(A - y.v, cap)) if y.v < A else _Val(A, 0, 0, 0)
    if y.is_zero():
        return _Val(x.v, x.a, x.b, min(A - x.v, cap)) if x.v < A else _Val(A, 0, 0, 0)
    if y.v >= A:
        return _Val(x.v, x.a, x.b, min(A - x.v, cap)) if x.v < A else _Val(A, 0, 0, 0)
    if x.v >= A:
        return _Val(y.v, y.a, y.b, min(A - y.v, cap))
    m = min(x.v, y.v)
    a1, b1 = E.shift(x.a, x.b, x.v - m)
    a2, b2 = E.shift(y.a, y.b, y.v - m)
    a, b = _F(a1) + a2, _F(b1) + b2
    if a == 0 and b == 0:
        return _Val(A, 0, 0, 0)
    v = m + E.val(a, b)
    if v >= A:
        return _Val(A, 0, 0, 0)
    a, b = E.shift(a, b, m - v)
    r = min(A - v, cap)
    a, b = E.reduce(a, b, r)
    return _Val(v, a, b, r)


def _mul(E, x, y, cap):
    if x.is_exact_zero() or y.is_exact_zero():
        return _Val(None, 0, 0, None)
    if x.is_zero() or y.is_zero():
        # O(alpha^n) times alpha^w (...): O(alpha^(n + w))
        vx = x.v if x.is_zero() else x.v
        vy = y.v if y.is_zero() else y.v
        return _Val(vx + vy, 0, 0, 0)
    r = min(x.r, y.r, cap)
    a, b = E.mul(x.a, x.b, y.a, y.b)
    a, b = E.reduce(a, b, r)
    return _Val(x.v + y.v, a, b, r)


def _pushout_base(A, B):
    from _sage_padic import _pushout
    return _pushout(A, B)


# ------------------------------------------------------------------ polynomials over Qp and Zp

def _scalar_base(B, o):
    """The base of a polynomial over B combined with the scalar o: B when o's
    p-adic parent coerces into it, else the p-adics of greater precision (a
    field if either is), the fraction field for a rational, and B for an
    integer.

    A scalar of less precision takes no digits from the other coefficients::

        sage: x = Zp(5, 3)['x'].gen(); x + Qp(5, 1)(1)
        (1 + O(5^3))*x + 1 + O(5)
    """
    if type(o).__name__ == "pAdicCappedRelativeElement":
        if o.parent().prime() != B.prime():
            raise TypeError("no common parent for %r and %r" % (B, o.parent()))
        from _sage_padic import _series_pushout
        return _series_pushout(B, o.parent())
    if not B.is_field() and (isinstance(o, _F) or _over_QQ(o)):
        return B.fraction_field()
    return B


def _refuse_foreign_series(f, o):
    """A TypeError for a series o over numbers in another variable than f's."""
    from _sage_ff import _foreign_series
    if _foreign_series(o, f._R._name):
        raise TypeError("unsupported operand parent(s): '%r' and '%r'" % (f._R, o.parent()))


def _over_QQ(o):
    """Whether o is a polynomial with coefficients in QQ."""
    P = o.parent() if callable(getattr(o, "parent", None)) else None
    return type(P).__name__ == "PolynomialRing_" and P.base_ring() is _sa().QQ


def _coerces_to_padic(o, name):
    """Whether o meets a p-adic polynomial in the variable name: a p-adic
    number, an integer, a rational number, a polynomial over ZZ or QQ in that
    variable.  (A series in it does not: the sum is a series.)  The ring's conversion takes much more: a residue lifted, a
    rational algebraic number, a decimal, a list, a string, or a polynomial in
    another variable.

    EXAMPLES::

        sage: y = Qp(5, 4)['y'].gen()
        sage: for c in (GF(5)(2), AA(2), 1.5, '2', QQ['t'].gen(), GF(5)['y'].gen()):
        ....:     try: print(y + c)
        ....:     except TypeError: print('TypeError')
        TypeError
        TypeError
        TypeError
        TypeError
        TypeError
        TypeError
        sage: y + QQ['y'].gen()/2, y == GF(5)['y'].gen()
        ((4 + 2*5 + 2*5^2 + 2*5^3 + O(5^4))*y, False)
    """
    if type(o).__name__ == "pAdicCappedRelativeElement":
        return True
    if not callable(getattr(o, "parent", None)):
        return hasattr(type(o), "__index__")
    P = o.parent()
    if type(P).__name__ == "PolynomialRing_":
        return P.variable_name() == name
    sa = _sa()
    return P is sa.ZZ or P is sa.QQ


def _exact_zero(c):
    """Whether the coefficient c is exactly 0: a residue 0 of GF(p) or
    Integers(p^k) and an O(p^n) are not (they become O(p) and O(p^n)).

    EXAMPLES::

        sage: R = Qp(5, 3)['x']; R(GF(5)['x'].gen()).list(), R(Integers(25)['x']([0, 1])).list()
        ([O(5), 1 + O(5)], [O(5^2), 1 + O(5^2)])
        sage: R(PowerSeriesRing(Qp(5, 3), 'x')([Qp(5, 3)(0, 2), 1])).list()
        [O(5^2), 1 + O(5^3)]
    """
    if isinstance(c, (int, _F)):
        return c == 0
    x = getattr(c, "_x", None)
    if hasattr(x, "is_exact_zero"):
        return x.is_exact_zero()
    P = c.parent() if callable(getattr(c, "parent", None)) else None
    return c == 0 and not (hasattr(P, "characteristic") and P.characteristic())


_PRINGS = {}


def PolynomialRing_padic(base, name="x", sparse=False):
    """The univariate polynomial ring over Qp or Zp (K[] and
    PolynomialRing(K, 'x')): arithmetic, printing, evaluation and
    coefficients, Newton polygons and Hensel lifting.

    EXAMPLES::

        sage: R.<x> = Qp(19, 5)[]; R
        Univariate Polynomial Ring in x over 19-adic Field with capped relative precision 5
        sage: x^2 + 19, (x + 1)*(x - 1)
        ((1 + O(19^5))*x^2 + 19 + O(19^6), (1 + O(19^5))*x^2 + O(19^5)*x + 18 + 18*19 + 18*19^2 + 18*19^3 + 18*19^4 + O(19^5))
    """
    key = (base, name, sparse)
    if key not in _PRINGS:
        _PRINGS[key] = PolynomialRing_padic_(base, name, sparse)
    return _PRINGS[key]


class PolynomialRing_padic_:
    def __getitem__(self, names):
        """A ring over this one: Zp(5)['t'][['w']], power series in w.

        EXAMPLES::

            sage: Zp(5)['t'][['w']]
            Power Series Ring in w over Univariate Polynomial Ring in t over 5-adic Ring with capped relative precision 20
        """
        import _sage_poly
        return _sage_poly._bracket_ring(self, names)

    def __init__(self, base, name, sparse=False):
        self._base, self._name = base, name
        self._sparse = sparse

    def is_sparse(self):
        """Whether this parent was requested as sparse.

        EXAMPLES::

            sage: PolynomialRing(Qp(5), 'v', sparse=True).is_sparse()
            True
        """
        return self._sparse

    def __repr__(self):
        prefix = "Sparse " if self._sparse else ""
        return "%sUnivariate Polynomial Ring in %s over %r" % (prefix, self._name, self._base)

    def _latex_(self):
        from _sage_poly import _latex_variable_name
        return "%s[%s]" % (self._base._latex_(), _latex_variable_name(self._name))

    def __hash__(self):
        return hash(("padicpoly", self._base, self._name, self._sparse))

    def __eq__(self, o):
        return self is o

    def __ne__(self, o):
        return self is not o

    def is_field(self, proof=True):
        """False: a polynomial ring is no field.

        EXAMPLES::

            sage: Qp(5)['v'].is_field(), vector([Zp(5, 4)['x'][['t']].gen(), 1]).parent()
            (False, Ambient free module of rank 2 over the integral domain Power Series Ring in t over Univariate Polynomial Ring in x over 5-adic Ring with capped relative precision 4)
        """
        return False

    def base_ring(self):
        return self._base

    def variable_name(self):
        return self._name

    def variable_names(self):
        return (self._name,)

    def gen(self, n=0):
        """x.

        EXAMPLES::

            sage: R.<x> = Qp(19, 5)[]; R.gen()
            (1 + O(19^5))*x
        """
        if n != 0:
            raise IndexError("generator n not defined")
        return Polynomial_padic(self, [None, self._base(1)])

    def gens(self):
        return (self.gen(),)

    def ngens(self):
        return 1

    def _first_ngens(self, k):
        return self.gens()[:k]

    def __contains__(self, x):
        """Whether x is a p-adic polynomial of this ring, or equal to one: a
        number of the base, or a polynomial or a power series in the variable
        over numbers of the base (a truncated one by its known coefficients,
        as in Sage).

        EXAMPLES::

            sage: R.<x> = Zp(3, 2)[]
            sage: x in R, 1/2 in R, 1/3 in R, QQ['x'].gen() in R, QQ['y'].gen() in R, GF(3)['x'].gen() in R
            (True, True, False, True, False, False)
            sage: O(QQ[['x']].gen()^3) in R, QQ['x,y'].gen() in R, QQ['x,y'].gen(1) in R, QQ['y,z'](1) in R
            (True, True, False, False)
            sage: z = PowerSeriesRing(Zq(9, 2, names='a'), 'x').gen(); z in R, z + O(z^3) in R, z - z in R, 0*z in R
            (False, True, False, True)
        """
        if x is None or isinstance(x, (str, bytes, list, tuple, dict)):
            return False
        if parent_of(x) is self:
            return True
        if type(x).__name__ == "MPolynomial":
            names = [str(n) for n in x.parent().variable_names()]
            if self._name not in names or x.parent().characteristic():
                return False
            i = names.index(self._name)
            return all(not any(e[:i]) and not any(e[i + 1:]) and c in self._base for e, c in x.dict().items())
        P = parent_of(x)
        if callable(getattr(P, "variable_name", None)) and hasattr(x, "list") and type(x).__name__ in ("Polynomial", "Polynomial_padic", "Series"):
            if P.variable_name() != self._name:
                return False
            if type(x).__name__ == "Series" and (P._laurent or P._base.characteristic()):
                return False
            if type(x).__name__ == "Series" and x._prec is None and x._c and type(P._base).__name__.startswith(("Unramified", "Eisenstein")):
                return False  # (as Sage: of the exact series over an extension only 0)
            return all(c in self._base for c in x.list())
        return x in self._base

    def zero(self):
        return Polynomial_padic(self, [])

    def one(self):
        return self(1)

    def __call__(self, x=0):
        if isinstance(x, dict):
            from _sage_poly import _dict_coeffs
            return Polynomial_padic(self, _dict_coeffs(self._base, x, indexed=True, padic=True))
        if isinstance(x, Polynomial_padic):
            if x._R is self:
                return x
            return Polynomial_padic(self, [None if c is None else self._base(c) for c in x._c])
        if isinstance(x, (list, tuple)):
            from _sage_poly import _numbers
            return Polynomial_padic(self, [None if (isinstance(c, int) and c == 0 and not isinstance(c, bool)) else self._base(c) for c in _numbers(x, self._base)])
        from _sage_poly import _symbolic_poly
        p = _symbolic_poly(x, self)
        if p is not None:
            return p
        if hasattr(x, "list") and hasattr(x, "parent") and hasattr(x, "degree"):
            try:
                cs = x.list()
            except ValueError:
                raise TypeError("fraction must have unit denominator") from None
            return Polynomial_padic(self, [None if _exact_zero(c) else self._base(c) for c in cs])
        if isinstance(x, int) and not isinstance(x, bool) and x == 0:
            return self.zero()
        return Polynomial_padic(self, [self._base(x)])


def _lower_hull(points):
    """Lower hull of points in increasing abscissa, omitting collinear points."""
    hull = []
    for i, y in points:
        while len(hull) >= 2:
            a, u = hull[-2]
            b, v = hull[-1]
            if (v - u) * (i - b) < (y - v) * (b - a):
                break
            hull.pop()
        hull.append((i, y))
    return hull


class _NewtonPolygonParent:
    def __repr__(self):
        return "Parent for Newton polygons"

    def __call__(self, data, last_slope=None):
        if isinstance(data, _NewtonPolygon):
            return data
        if isinstance(data, int):
            if data not in (0, 1):
                raise NotImplementedError("only zero and one have a constant Newton polygon here")
            return _NewtonPolygon([(0, 0)] if data else [])
        data = list(data)
        if data and not isinstance(data[0], (list, tuple)):
            points = [(0, 0)]
            for slope in sorted(data):
                points.append((len(points), points[-1][1] + slope))
            data = points
        return _NewtonPolygon(data, last_slope)

    def zero(self):
        return self(0)

    def one(self):
        return self(1)


_NEWTON_PARENT = _NewtonPolygonParent()


def _point(R, x):
    """x, where a polynomial of R is evaluated: a polynomial or a matrix over
    ZZ or QQ over R's base (the field for QQ), anything else as it is."""
    kind = type(x).__name__
    if kind in ("Polynomial", "Matrix"):
        sa, B = _sa(), R._base
        A = x.base_ring()
        if A is not sa.ZZ and A is not sa.QQ:
            return x
        if A is sa.QQ:
            B = B.fraction_field()
        if kind == "Polynomial":
            return PolynomialRing_padic(B, x.parent().variable_name())(x)
        from _sage_padic import padic_matrix
        return padic_matrix(B, x)
    return x


class _NewtonPolygon:
    # A negative power is the reflection of a polygon Q in the origin, whose
    # breakpoints bound it from above, not from below. With _reflected set,
    # _points and _tail are those of Q, and every operation goes through Q;
    # the image of a last slope isn't shown (as in Sage), but comes back with
    # the next negative power.
    _reflected = False

    def __init__(self, points, last_slope=None):
        from _sage_polyops import _lower_hull
        bottom = {}
        for x, y in points:
            x, y = _F(x), _F(y)
            if x not in bottom or y < bottom[x]:
                bottom[x] = y
        hull = _lower_hull(sorted(bottom.items()))
        self._tail = None
        if hull and last_slope is not None and last_slope is not _sa().infinity:
            self._tail = _F(last_slope)
            while len(hull) > 1:
                (a, b), (c, d) = hull[-2:]
                if d - b < (c - a) * self._tail:
                    break
                hull.pop()
        self._points = tuple(hull)

    def _is_point(self):
        return len(self._points) == 1 and self._tail is None

    def _turned(self):
        """The reflection in the origin."""
        if not self:
            return self
        P = _NewtonPolygon(())
        P._points, P._tail, P._reflected = self._points, self._tail, not self._reflected
        return P

    def _of_kind(self, reflected):
        """The same set as a polygon of the given kind, for a single point."""
        return self if self._reflected == reflected else _NewtonPolygon(
            [(-x, -y) for x, y in self._points])._as(reflected)

    def _as(self, reflected):
        self._reflected = reflected
        return self

    def _alike(self, other):
        """Both polygons in one kind (a single point goes with either)."""
        kind = self._reflected
        if kind != other._reflected:
            if self._is_point():
                kind = other._reflected and not other._is_point()
            elif not other._is_point():
                raise NotImplementedError("a negative power of a Newton polygon and an ordinary Newton polygon can't be combined: the one is bounded from above, the other from below")
        return self._of_kind(kind), other._of_kind(kind), kind

    def __repr__(self):
        n = len(self._points)
        if not n:
            return "Empty Newton polygon"
        points = ", ".join(map(str, self.vertices()))
        if self._tail is None or self._reflected:
            return "Finite Newton polygon with %d %s: %s" % (n, "vertex" if n == 1 else "vertices", points)
        if n == 1:
            return "Newton Polygon consisting of a unique infinite line of slope %s starting at %s" % (self._tail, points)
        return "Infinite Newton polygon with %d vertices: %s ending by an infinite line of slope %s" % (
            n, points, self._tail)

    def parent(self):
        return _NEWTON_PARENT

    def __eq__(self, other):
        if isinstance(other, int) and other == 0:
            return not self
        if not isinstance(other, _NewtonPolygon):
            return False
        if self._reflected != other._reflected and self._is_point() and other._is_point():
            other = other._of_kind(self._reflected)
        return (self._points, self._tail, self._reflected) == (other._points, other._tail, other._reflected)

    def __bool__(self):
        return bool(self._points)

    def vertices(self, copy=True):
        Q = _sa().QQ
        if self._reflected:
            return [(Q(-i), Q(-v)) for i, v in reversed(self._points)]
        return [(Q(i), Q(v)) for i, v in self._points]

    def last_slope(self):
        return _sa().infinity if self._tail is None or self._reflected else _sa().QQ(self._tail)

    def _common_tail(self, other):
        return min((s for s in (self._tail, other._tail) if s is not None), default=None)

    def slopes(self, repetition=True):
        from _sage_polyops import _hull_slopes
        result = []
        for slope, width in _hull_slopes(self._points):
            if repetition and width.denominator != 1:
                raise ValueError("repeated slopes require integral widths")
            count = int(width) if repetition else 1
            _check_padic_memory("Listing Newton slopes", 32 * (len(result) + count))
            result.extend([_sa().QQ(slope)] * count)
        return result[::-1] if self._reflected else result

    def __call__(self, x):
        if self._reflected:
            # (-Q(-x) between the first and the last vertex, +Infinity outside)
            if getattr(x, "_s", None) in ("c+", "c-"):
                return _sa().infinity
            x = -_F(x)
            if not self._points[0][0] <= x <= self._points[-1][0]:
                return _sa().infinity
            return -self._turned()(x)
        if getattr(x, "_s", None) in ("c+", "c-"):
            if x._s == "c+" and self._tail is not None:
                if not self._tail:
                    from _sage_expr import SignError
                    raise SignError("a Newton polygon with last slope 0 has no value at infinity")
                if self._tail < 0:
                    return -_sa().infinity
            return _sa().infinity
        x = _F(x)
        pts = self._points
        if not pts or x < pts[0][0]:
            return _sa().infinity
        if x > pts[-1][0]:
            if self._tail is None:
                return _sa().infinity
            a, b = pts[-1]
            return _sa().QQ(b + (x - a) * self._tail)
        for (a, b), (c, d) in zip(pts, pts[1:]):
            if x <= c:
                return _sa().QQ(b + (x - a) * (d - b) / (c - a))
        return _sa().QQ(pts[-1][1])

    def __add__(self, other):
        if isinstance(other, int) and other == 0:
            return self
        if not isinstance(other, _NewtonPolygon):
            raise TypeError("Newton polygon addition requires a polygon or integer zero")
        if not self or not other:
            return self or other
        a, b, reflected = self._alike(other)
        return _NewtonPolygon(a._points + b._points, a._common_tail(b))._as(reflected)

    __radd__ = __add__

    def __mul__(self, other):
        from _sage_polyops import _hull_slopes
        if isinstance(other, int) and other == 0:
            return self.parent().zero()
        if not isinstance(other, _NewtonPolygon):
            raise TypeError("Newton polygon multiplication requires a polygon or integer zero")
        if not self or not other:
            return self.parent().zero()
        P, Q, reflected = self._alike(other)
        a, b = P._points, Q._points
        x, y = a[0][0] + b[0][0], a[0][1] + b[0][1]
        points = [(x, y)]
        for slope, width in sorted(_hull_slopes(a) + _hull_slopes(b)):
            x, y = x + width, y + slope * width
            points.append((x, y))
        return _NewtonPolygon(points, P._common_tail(Q))._as(reflected)

    __rmul__ = __mul__

    def __pow__(self, n):
        if (n is None or isinstance(n, (str, bytes, list, tuple))
                or type(n).__module__ in ("_sage_padic", "_sage_padic_ext")):
            raise TypeError("a Newton polygon exponent must be a rational number")
        factor = _F(_sa().QQ(n))
        if not factor:
            return self.parent().one() if self else self
        if factor < 0:
            return self._turned() ** _sa().QQ(-factor)
        # Dilation preserves the breakpoints and the slopes.
        result = self.parent().zero()
        result._points = tuple((factor * x, factor * y) for x, y in self._points)
        result._tail, result._reflected = self._tail, self._reflected
        return result


class Polynomial_padic:
    """A polynomial over Qp or Zp: coefficients p-adic numbers, or None for
    an exact zero (a coefficient no operation produced, as Sage omits it).

    EXAMPLES::

        sage: R.<x> = Qp(19, 5)[]; f = x^2 + 19
        sage: f.list(), f.degree(), f(2), f.is_eisenstein()
        ([19 + O(19^6), 0, 1 + O(19^5)], 2, 4 + 19 + O(19^5), True)
    """

    # (an element of a ring: iterable, as Sage's, but an entry, never a matrix or vector row)
    _sb_ring_element = True

    def __init__(self, R, c):
        c = list(c)
        while c and c[-1] is None:
            c.pop()
        self._R, self._c = R, c

    def parent(self):
        return self._R

    def base_ring(self):
        """The ring of the coefficients.

        EXAMPLES::

            sage: Qp(3, 2)['x'].gen().base_ring()
            3-adic Field with capped relative precision 2
        """
        return self._R._base

    def _coeff(self, i):
        return self._c[i] if 0 <= i < len(self._c) else None

    def __repr__(self):
        return self._repr_()

    def _repr_(self, latex=False):
        if not self._c:
            return "0"
        from _sage_poly import _latex_variable_name
        name = _latex_variable_name(self._R._name) if latex else self._R._name
        terms = []
        for i in range(len(self._c) - 1, -1, -1):
            c = self._c[i]
            if c is None or (c._x.is_exact_zero() and i < len(self._c) - 1):
                continue
            s = c._latex_() if latex else repr(c)
            if i == 0:
                terms.append(s)
                continue
            mono = name if i == 1 else (("%s^{%d}" if latex else "%s^%d") % (name, i))
            if " + " in s or " - " in s:
                s = ("\\left(%s\\right)" if latex else "(%s)") % s
            terms.append(("%s %s" if latex else "%s*%s") % (s, mono))
        return " + ".join(terms) if terms else "0"

    def _latex_(self):
        return self._repr_(latex=True)

    def list(self):
        """The coefficients from the constant term, zeros included ([0] for
        the zero polynomial, as Sage).

        EXAMPLES::

            sage: R.<x> = Qp(3, 6)[]
            sage: (x^3)[:2].list()
            [0, 0]
            sage: (x^2 + 3).list(), (x - x).list(), R(0).list()
            ([3 + O(3^7), 0, 1 + O(3^6)], [0, O(3^6)], [0])
        """
        z = self._R._base(0)
        return [z if c is None else c for c in self._c] or [z]

    def coefficients(self, sparse=True):
        """The coefficients that are not zero (exact or to their
        precision); with sparse=False, all of them (list()).

        EXAMPLES::

            sage: R.<x> = Qp(3, 6)[]
            sage: (x^2 + 3).coefficients(), (x^2 + 3).coefficients(sparse=False)
            ([3 + O(3^7), 1 + O(3^6)], [3 + O(3^7), 0, 1 + O(3^6)])
        """
        if not sparse:
            return self.list()
        return [c for c in self._c if c is not None and not c.is_zero()]

    def __getitem__(self, i):
        if isinstance(i, slice):
            from _sage_poly import _polynomial_slice_stop
            stop = _polynomial_slice_stop(self, i)
            # A prefix retains its last exact zero (including in the
            # printed polynomial). Slicing an exact zero itself gives [0].
            if not stop or self._is_exact_zero():
                return self._R.zero()
            c = self._c[:stop]
            if c[-1] is None:
                c[-1] = self._R._base(0)
            return Polynomial_padic(self._R, c)
        c = self._coeff(_parents.coefficient_index(i))
        return self._R._base(0) if c is None else c

    def __iter__(self):
        """The coefficients, as list() (iteration by index alone would never
        end: a coefficient past the degree is 0).

        EXAMPLES::

            sage: list(Qp(3, 6)['x'].gen())
            [0, 1 + O(3^6)]
        """
        return iter(self.list())

    def _is_exact_zero(self):
        return all(c is None or c._x.is_exact_zero() for c in self._c)

    def __bool__(self):
        return self._top() >= 0

    def _top(self):
        """The largest i with a coefficient not zero to its precision (-1)."""
        i = len(self._c) - 1
        while i >= 0 and (self._c[i] is None or self._c[i].is_zero()):
            i -= 1
        return i

    def degree(self, secure=False):
        """The largest n whose coefficient is not zero to its precision (-1
        for none); secure=True raises PrecisionError when a stored higher
        coefficient is zero, so the degree is not determined.

        EXAMPLES::

            sage: R.<x> = Qp(3, 6)[]; K = Qp(3, 6)
            sage: (x - x).degree(), R([K(1), K(0, 2)]).degree(), R(0).degree()
            (-1, 0, -1)
        """
        d = self._top()
        if secure and d < len(self._c) - 1 and not self._is_exact_zero():
            from _padic import PrecisionError
            raise PrecisionError("the leading coefficient is indistinguishable from 0")
        return _sa().Integer(d)

    def leading_coefficient(self):
        """The coefficient of x^degree() (0 for degree -1)."""
        return self[self._top()] if self._top() >= 0 else self._R._base(0)

    def newton_polygon(self):
        if self._is_exact_zero():
            raise IndexError("list index out of range")
        points, uncertain = [], []
        for i, c in enumerate(self._c):
            if c is None or c._x.is_exact_zero():
                continue
            if c.is_zero():
                uncertain.append((i, c.precision_absolute()))
            else:
                points.append((i, c.valuation()))
        polygon = _NewtonPolygon(points)
        for i, precision in uncertain:
            if not points or i < points[0][0] or i > points[-1][0] or polygon(i) > precision:
                raise PrecisionError("The coefficient of %s^%d has not enough precision" % (self._R._name, i))
        return polygon

    def newton_slopes(self, repetition=True):
        return [-s for s in self.newton_polygon().slopes(repetition)]

    def is_eisenstein(self, secure=False):
        """Whether the polynomial is Eisenstein: the leading coefficient
        (of degree() >= 1) a unit, the others divisible by p and the
        constant one exactly.  A constant term known only modulo p (or
        less) raises PrecisionError; with secure=True, so do an
        undetermined degree and other coefficients known only modulo 1.

        EXAMPLES::

            sage: R.<x> = Qp(3, 6)[]; K = Qp(3, 6)
            sage: (x^2 + 3*x + 3).is_eisenstein(), (x - x).is_eisenstein(), R([K(3), K(0, 2), K(1)]).is_eisenstein()
            (True, False, True)
        """
        from _padic import PrecisionError
        B = self._R._base
        d = self._top()
        if secure and d < len(self._c) - 1:
            raise PrecisionError("The degree of the polynomial is not determined")
        if d < 1 or self._c[d].valuation() != 0:
            return False
        c0 = self._c[0]
        if c0 is None or c0._x.is_exact_zero():
            return False
        if c0.is_zero():
            if c0.precision_absolute() >= 2:
                return False
            raise PrecisionError("Not enough precision on the constant coefficient")
        if c0.valuation() != 1:
            return False
        for i in range(1, d):
            c = self._c[i]
            if c is None or c._x.is_exact_zero():
                continue
            if c.is_zero():
                if c.precision_absolute() < 1 and secure:
                    name = self._R._name if i == 1 else "%s^%d" % (self._R._name, i)
                    raise PrecisionError("Not enough precision on the coefficient of %s" % name)
            elif c.valuation() < 1:
                return False
        return True

    def __call__(self, x):
        """The value at x (Horner), for a constant polynomial too in the ring
        where the coefficients and x meet.

        EXAMPLES::

            sage: K.<t> = Qq(9, 2); R.<x> = K.ground_ring()[]
            sage: R(1)(t).parent() is K, R(1)(t).trace(), R(0)(t).parent() is K
            (True, 2 + O(3^2), True)
            sage: R(1)(matrix(ZZ, [[1, 2], [3, 4]]))
            [1 + O(3^2)          0]
            [         0 1 + O(3^2)]
            sage: (x^2 + 1)(ZZ['y'].gen()), (x + 1)([1]), R(1)(1/QQ['y'].gen())
            ((1 + O(3^2))*y^2 + 1 + O(3^2), 2 + O(3^2), 1 + O(3^2))
            sage: R(1)(1/QQ['y'].gen()).parent(), Qp(3, 1)['x'](1)(Zp(3, 2)['z'].gen()).parent().base_ring()
            (Fraction Field of Univariate Polynomial Ring in y over 3-adic Field with capped relative precision 2, 3-adic Field with capped relative precision 2)

        A constant's value at a truncated series is exact in the variable::

            sage: s = QQ[['s']].gen(); R(1)(s + O(s^3)), (x + 1)(s + O(s^3))
            (1 + O(3^2), 1 + O(3^2) + (1 + O(3^2))*s + O(s^3))
        """
        if isinstance(x, (list, tuple)):
            # (a sequence of the variables' values, as Sage takes it: none, or one)
            if len(x) > 1:
                raise TypeError("wrong number of arguments: 1 variable, %d values" % len(x))
            return self(x[0]) if x else self
        if self._c and self._c[-1] is not None and self._c[-1]._x.is_exact_zero():
            n = len(self._c)
            while n and (self._c[n - 1] is None or self._c[n - 1]._x.is_exact_zero()):
                n -= 1
            return Polynomial_padic(self._R, self._c[:n])(x)
        from _sage_poly import _common_value
        v = _common_value(self, x)
        if v is not None:
            return v
        x = _point(self._R, x)
        if len(self._c) < 2:
            c = self._c[0] if self._c else self._R._base(0)
            if type(x) is int or x is None or parent_of(x) is self._R._base:
                return c
            if type(x).__name__ == "Series":
                return x._R(0) + c  # (exact: c, whatever x's own precision is)
            if _parents._is_a(x, _parents._FRACTIONS) and not x.parent().characteristic():
                return c
            if isinstance(x, (str, bytes, dict)):
                raise TypeError("unsupported operand parent(s): '%r' and '%s'" % (self._R, type(x).__name__))
            return x * 0 + c
        r = self._c[-1]
        for c in reversed(self._c[:-1]):
            r = r * x
            if c is not None:
                r = r + c
        return r

    def subs(self, *args, **kwds):
        """Substitute a value for the variable.

        EXAMPLES::

            sage: t = polygen(Qp(5, 6), 't'); (t + 1).subs(t=2)
            3 + O(5^6)
            sage: (t + 1).subs(t.parent()(0))
            (1 + O(5^6))*t + 1 + O(5^6)
        """
        from _sage_poly import _univariate_subs
        return _univariate_subs(self, args, kwds)

    substitute = subs

    def _common(self, o):
        """(self, o) in the polynomial ring over the pushout of the bases
        (as Sage: Zp(3)[x] with 1/3 or with Qp(3) gives Qp(3)[x]), or None.

        A series in the same variable decides itself, and keeps its precision::

            sage: x = Zp(5, 4)['x'].gen(); t = PowerSeriesRing(Zp(5, 4), 'x').gen()
            sage: x + (1 + t + O(t^3)), x*(1 + O(t^3))
            (1 + O(5^4) + (2 + O(5^4))*x + O(x^3), (1 + O(5^4))*x + O(x^4))
        """
        R = self._R
        if type(o).__name__ == "Series":
            # (a power series: its own reflected operation decides, as Sage's coercion; Zp[x] and
            # Zp[[u]] have no common parent, not a series read as a scalar)
            return None
        if isinstance(o, Polynomial_padic):
            S = o._R
            if S is R:
                return self, o
            if S._name != R._name or S._base.prime() != R._base.prime():
                raise TypeError("unsupported operand parent(s): '%r' and '%r'" % (R, S))
            T = PolynomialRing_padic(_pushout_base(R._base, S._base), R._name, R._sparse and S._sparse)
            return T(self), T(o)
        _refuse_foreign_series(self, o)
        if not _coerces_to_padic(o, R._name):
            return None
        try:
            T = PolynomialRing_padic(_scalar_base(R._base, o), R._name, R._sparse)
            return T(self), T(o)
        except (TypeError, ValueError):
            return None

    def __add__(self, o):
        t = self._common(o)
        if t is None:
            return NotImplemented
        f, g = t
        n = max(len(f._c), len(g._c))
        out = []
        for i in range(n):
            a, b = f._coeff(i), g._coeff(i)
            out.append(a if b is None else b if a is None else a + b)
        return Polynomial_padic(f._R, out)

    __radd__ = __add__

    def __neg__(self):
        return Polynomial_padic(self._R, [None if c is None else -c for c in self._c])

    def __sub__(self, o):
        t = self._common(o)
        if t is None:
            return NotImplemented
        return t[0] + (-t[1])

    def __rsub__(self, o):
        t = self._common(o)
        if t is None:
            return NotImplemented
        return t[1] + (-t[0])

    def __mul__(self, o):
        t = self._common(o)
        if t is None:
            return NotImplemented
        self, o = t
        if not self._c or not o._c:
            return self._R.zero()
        out = [None] * (len(self._c) + len(o._c) - 1)
        for i, a in enumerate(self._c):
            if a is None:
                continue
            for j, b in enumerate(o._c):
                if b is None:
                    continue
                t = a * b
                out[i + j] = t if out[i + j] is None else out[i + j] + t
        return Polynomial_padic(self._R, out)

    __rmul__ = __mul__

    def __truediv__(self, o):
        """Division by a scalar, over the fraction field of the bases'
        pushout (as Sage, even for a unit).

        EXAMPLES::

            sage: R.<u> = Zp(3, 6)[]
            sage: u/3, (u/3).parent()
            ((3^-1 + O(3^5))*u, Univariate Polynomial Ring in u over 3-adic Field with capped relative precision 6)
        """
        if isinstance(o, Polynomial_padic):
            raise NotImplementedError("division of polynomials over p-adic rings is not available in sagebrush yet")
        if not _coerces_to_padic(o, self._R._name):
            if type(o).__name__ in ("_TowerPolynomial", "FractionFieldElement") or type(o).__name__ == "Series" and o.parent().variable_name() != self._R._name:
                # (their reflected division would read self in their own ring)
                raise TypeError("unsupported operand parent(s) for /: '%r' and '%r'" % (self._R, o.parent()))
            return NotImplemented
        if type(o).__name__ == "Series":
            return NotImplemented
        B = _scalar_base(self._R._base, o).fraction_field()
        c = B(o)
        T = PolynomialRing_padic(B, self._R._name, self._R._sparse)
        return Polynomial_padic(T, [None if a is None else B(a) / c for a in self._c])

    def __pow__(self, n):
        """f^n for an integral n (2.0 or 4/2 too, as Sage); other
        exponents raise TypeError, negative ones NotImplementedError."""
        if type(n).__name__ == "pAdicCappedRelativeElement":
            raise NotImplementedError("p-adic exponents are not available in sagebrush yet")
        try:
            q = _exact_number(n)
        except TypeError:
            raise TypeError("non-integral exponents not supported")
        if q.denominator != 1:
            raise TypeError("non-integral exponents not supported")
        n = q.numerator
        if n < 0:
            raise NotImplementedError("negative powers of polynomials")
        r = self._R.one()
        b = self
        while n:
            if n & 1:
                r = r * b
            n >>= 1
            if n:
                b = b * b
        return r

    def _order(self, o, op):
        if o is None:
            return op(1, 0)
        try:
            pair = self._common(o)
        except TypeError:
            from _sage_order import incompatible
            return incompatible(self, o, op)
        if pair is None:
            return NotImplemented
        return _parents.polynomial_order(pair[0], pair[1], op)

    __lt__, __le__, __gt__, __ge__ = _parents.order_methods()

    def __eq__(self, o):
        if type(o).__name__ == "Series":
            return NotImplemented  # (the series compares, as for +)
        try:
            t = self._common(o)
        except TypeError:
            return False
        if t is None:
            return NotImplemented if type(o).__name__ in ("Series", "UnramifiedExtensionElement", "EisensteinExtensionElement") else False
        d = t[0] - t[1]
        return all(c is None or c.is_zero() for c in d._c)

    def __ne__(self, o):
        r = self.__eq__(o)
        return r if r is NotImplemented else not r

    def __hash__(self):
        # (that of the constant for degree <= 0, so R.zero(), x - x and 0
        # agree, as do R(1), Qp(3)(1) and 1; otherwise the coefficients'
        # up to the degree.  Equality up to precision is not transitive, so
        # values differing in low digits can be equal with different hashes,
        # as for the p-adics themselves.)
        d = self._top()
        if d <= 0:
            return hash(self[0])
        return hash(tuple(hash(self[i]) for i in range(d + 1)))

    def valuation(self, val_of_var=None):
        """The exponent of the lowest term not zero (+Infinity for none);
        with val_of_var, the variable's valuation, the least of v(c_i) +
        i val_of_var over the coefficients (an inexact zero O(p^n) counting n).
        val_of_var is a real number: a polynomial there is a TypeError.

        EXAMPLES::

            sage: P.<y> = Qp(5)[]
            sage: f = 25 + 5*y + y^2
            sage: f.valuation(), f.valuation(5), f.valuation(1/2), (y^3 + 5*y).valuation(), P(0).valuation()
            (0, 2, 1, 1, +Infinity)
            sage: f.valuation(y)
            Traceback (most recent call last):
            ...
            TypeError: the valuation of the variable is a real number, not an element of Univariate Polynomial Ring in y over 5-adic Field with capped relative precision 20
        """
        if val_of_var is None:
            for i, c in enumerate(self._c):
                if c is not None and not c.is_zero():
                    return _sa().Integer(i)
            return _sa().infinity
        I = _sa().Integer
        terms = [(i, c.valuation()) for i, c in enumerate(self._c) if c is not None and not c._x.is_exact_zero()]
        if not terms:
            return _sa().infinity
        # (an allow list: multiples of polynomials, fractions, series, residues and p-adic numbers can be formed and
        # even compared, but they are no valuations)
        T, number = type(val_of_var), True
        if T.__module__ == "numpy":
            if hasattr(T, "__index__"):
                # (as an int: a product in np.int8 overflows)
                val_of_var = val_of_var.__index__()
            number = isinstance(val_of_var, int) or isinstance(val_of_var, float)
        elif isinstance(val_of_var, complex) or T.__name__ in ("ComplexNumberMP", "_WideComplex", "ComplexDoubleElement"):
            number = complex(val_of_var).imag == 0
        elif T.__name__ == "Expression":
            # (x and I can't be compared with a number)
            try:
                float(val_of_var)
            except TypeError:
                number = False
        elif not isinstance(val_of_var, (int, float, _sa()._Fraction)):
            number = T.__name__ in ("RealNumberMP", "_RealLiteralMP", "RealIntervalElement", "AlgebraicReal", "AlgebraicNumber", "NumberFieldElement")
        if not number:
            raise TypeError("the valuation of the variable is a real number, not an element of %s" % (_sa().parent(val_of_var),))
        return min(I(v) + I(i) * val_of_var for i, v in terms)

    def pseudo_quo_rem(self, other):
        """(Q, R) with d^e self = Q other + R, d the leading coefficient of
        other and e = deg self - deg other + 1 (over the fraction field when
        e < 0).

        EXAMPLES::

            sage: P.<t> = Qp(5, 3)[]
            sage: (t + 1).pseudo_quo_rem(t + 1), t.pseudo_quo_rem(5*t^3 + 1)
            ((1 + O(5^3), O(5^3)*t + O(5^3)), (0, (5^-1 + O(5^2))*t))
        """
        from _sage_polyops import _pseudo_quo_rem
        return _pseudo_quo_rem(self, other)

    def _lift_factors(self, roots_only):
        if self.degree(secure=True) < 0:
            raise ArithmeticError("zero polynomial")
        K = self._R._base
        digits = [c._x for c in self._c if c is not None and not c._x.is_exact_zero()]
        v = min(z.v for z in digits if z.u)
        n = min(z.absprec() for z in digits) - v
        if n <= 0:
            raise PrecisionError("no common precision for lifting")
        _admit_lift(K._p, n, len(self._c), max(abs(z.v) for z in digits))
        c = [z._x.lift() if z is not None else 0 for z in self._c]
        return _local_factors(c, K._p, n, roots_only=roots_only), n

    def roots(self, ring=None, multiplicities=True, secure=False):
        """Roots in Qp or Zp, by Panayi's descent through residue classes
        with the coefficients' precision (_root_clusters).  A pair (r, m)
        means that every polynomial within that precision has exactly m
        roots, with multiplicity, within the precision of r; a cluster
        that the precision cannot resolve is listed with its multiplicity
        (secure=True: PrecisionError instead).  Roots that depend on
        coefficients indistinguishable from 0 above the last nonzero one
        are not listed.  Sage 10.10 can claim more than the precision
        determines; these answers differ from its (see
        sage-tests/test_padic_clusters.deviations.md).

        EXAMPLES::

            sage: K = Qp(5, 5); K['t']([K(0, 4), 0, 1]).roots()
            [(O(5^2), 2)]
            sage: Qp(2, 2)['x']([1, 0, 1]).roots()
            []
            sage: x = polygen(QQ)
            sage: Qp(7, 5, print_mode='terse')['x']((x - 10)*(x - 1032)).roots()
            [(1032 + O(7^4), 1), (10 + O(7^4), 1)]
            sage: Zp(2, 5)['x']((x - 4)^2).roots(), Qp(5, 4)['x']((x - 1)^2*(x - 6)).roots()
            ([(2^2 + O(2^4), 2)], [(1 + O(5), 3)])
            sage: Qp(3, 4, print_mode='terse')['x'](2*(x - 18)*(x - 19)).roots()
            [(19 + O(3^4), 1), (18 + O(3^6), 1)]
            sage: Qp(2, 5)['x'](x^2 - 17).roots(), Qp(3, 5)['x'](x*(x - 1)^2).roots()
            ([(1 + 2^3 + O(2^4), 1), (1 + 2 + 2^2 + O(2^4), 1)], [(0, 1), (1 + O(3^2), 2)])
            sage: t = Qp(3, 3)['t'].gen(); (t*(t + 3)).roots()
            [(0, 1), (2*3 + 2*3^2 + 2*3^3 + O(3^4), 1)]

        In a field of smaller precision the roots are found with the
        polynomial's own precision; roots that then print alike are one
        cluster, which counts all the roots within its precision::

            sage: R = Qp(5, 8)['x']; R((x - 1)*(x - 26)).roots(Qp(5, 2)), R((x - 1)*((x - 1)^2 - 1250)).roots(Qp(5, 2))
            ([(1 + O(5^2), 2)], [(1 + O(5^2), 3)])

        Over Zp, a disk around 0 of negative level (all the roots, some
        of them possibly integral) is refused::

            sage: Z = Zp(2, 4); Z['x']([Z(0, 1), 0, 4]).roots()
            Traceback (most recent call last):
            ...
            _padic.PrecisionError: the precision does not separate the roots in Zp from the others
        """
        K = self._R._base if ring is None else ring
        from _sage_padic import _is_padic_ring
        if not _is_padic_ring(K) or K.prime() != self._R._base.prime():
            raise TypeError("roots require the same residue characteristic")
        if not K._field and any(c is not None and c.valuation() < 0 for c in self._c):
            raise ValueError("nonintegral coefficient in a p-adic integer polynomial")
        if self._top() < 0:
            self.degree(secure=True)
            raise ArithmeticError("zero polynomial")
        p = K._p
        i = next(j for j, z in enumerate(self._c) if z is not None and not z._x.is_exact_zero())
        out = []
        cs = [None if z is None or z._x.is_exact_zero() else z for z in self._c[i:]]
        c = [_F(0) if z is None else _F(z._x.lift()) for z in cs]
        N = [None if z is None else int(z.precision_absolute()) for z in cs]
        if len(c) > 1:
            _admit_lift(p, max(n for n in N if n is not None) + 1, len(c), max(abs(_vq(z, p)) for z in c if z))
            for r, k, m in _shorter_clusters(_root_clusters(c, N, p), c, N, p, K._prec):
                if not K._field:
                    # roots of negative valuation for all those polynomials
                    if r and _vp(r, p) < 0:
                        continue
                    if k < 0:
                        raise PrecisionError("the precision does not separate the roots in Zp from the others")
                out.append((K(r, k), m, r, k))
        # Sage lists the roots in the order of its factorization (the
        # linear factors x + a by a) where the precision separates the
        # factors, otherwise by decreasing valuation and then digits.
        try:
            self._lift_factors(True)
            out.sort(key=lambda t: (t[1], (-t[0])._x.cmp_key()))
        except (PrecisionError, NotImplementedError):
            out.sort(key=lambda t: _descent_key(t[2], t[3], p))
        zero = [t for t in out if not t[2]]
        if i and zero:
            # (as Sage) the exact zero roots join the roots around 0
            out.remove(zero[0])
            out.insert(0, (zero[0][0], zero[0][1] + i, 0, 0))
        elif i:
            out.insert(0, (K.zero(), i, 0, 0))
        out = [(r, m) for r, m, a, k in out]
        if secure and any(m > 1 for r, m in out):
            raise PrecisionError("the precision does not separate the roots")
        return out if multiplicities else [r for r, e in out]

    def factor(self):
        """Factor into monic polynomials over the p-adic field."""
        from _sage_poly import PolyFactorization
        K = self._R._base
        unit = self.leading_coefficient()
        factors, n = self._lift_factors(False)
        items, p, shift = [], K._p, 0
        for g in factors:
            t = min(_vp(a, p) for a in g if a)
            if K._field:
                if n + t <= 0:
                    raise PrecisionError("normalizing would erase the leading coefficient")
                h = self._R([K(a, n + t) for a in g])
            else:
                # over Zp a factor is primitive: the monic factor times
                # p^-t when it has nonintegral coefficients, to precision n
                t = min(t, 0)
                h = self._R([K(a / _F(p) ** t, n) for a in g])
                shift -= t
            items.append((h, 1))
        def order(pair):
            g = pair[0]
            return (g.degree(), g.leading_coefficient().precision_absolute(),
                    [a._x.cmp_key() for a in reversed(g.list())])
        items.sort(key=order)
        if not K._field:
            # the content p^c is the factor p with exponent c, and the unit
            # what remains of the leading coefficient
            c = min(z.valuation() for z in self._c if z is not None and not z.is_zero())
            unit = K(_F(unit.lift()) / _F(p) ** (shift + c), unit.precision_absolute() - shift - c)
            F = PolyFactorization(items, unit, field=True, by_exponent=True)
            if c:
                from _parents import _remake_factorization
                F = _remake_factorization(PolyFactorization, [(self._R(K(p)), c)] + list(F), F.__dict__)
            return F
        return PolyFactorization(items, unit, field=True, by_exponent=True)

    def _unsupported(self, *a, **k):
        raise NotImplementedError("this operation on polynomials over p-adic rings is not available in sagebrush yet")

    gcd = quo_rem = derivative = _unsupported


# -------------------------------------------------------- local factorization

def _hensel_root(c, r, p, n):
    """Lift a simple root modulo p of an integral polynomial."""
    k = 1
    while k < n:
        k = min(n, 2 * k)
        m = p ** k
        y = dy = 0
        for a in reversed(c):
            dy = (dy * r + y) % m
            y = (y * r + a) % m
        r = (r - y * pow(dy, -1, m)) % m
    return r


def _hensel_factors(c, f, factors, p, n):
    """Simultaneous monic Hensel lift of pairwise coprime factors of f
    modulo p. The degree bound makes the CRT corrections unique."""
    if not factors:
        return []
    if len(factors) == 1:
        return [c]
    R = f.parent()
    inverses = [(f // g).inverse_mod(g) for g in factors]
    out = [[int(a) for a in g.list()] for g in factors]
    q = p
    for _ in range(1, n):
        prod = [1]
        for h in out:
            t = [0] * (len(prod) + len(h) - 1)
            for i, a in enumerate(prod):
                for j, b in enumerate(h):
                    t[i + j] += a * b
            prod = [a % (q * p) for a in t]
        error = R([((a - b) // q) % p for a, b in zip(c, prod)])
        for h, g, inv in zip(out, factors, inverses):
            for i, a in enumerate(((error * inv) % g).list()):
                h[i] += q * int(a)
        q *= p
    return out


def _quadratic(c, p, n, exact):
    """Monic factors via the discriminant. Keep guard digits through
    division by 2 and through a possible negative root valuation."""
    from _sage_ff import _sqrt_mod_prime
    a, b, _ = c
    D = b*b - 4*a
    if not D:
        raise PrecisionError("a multiple root cannot be separated")
    v = _vp(D, p)
    # D is monic. The discriminant of the primitive input also
    # contains the square of its leading coefficient.
    t = -min(_vp(x, p) for x in c if x)
    if not exact and v + 2*t >= n:
        raise PrecisionError("insufficient precision on the discriminant")
    if v % 2:
        return [c]
    # Compute a square root of the unit part without searching F_p.
    t = v // 2
    k = max(n - t + 2, 4)
    u = _mod(D / _F(p)**v, p, k)
    if p == 2:
        if u % 8 != 1:
            return [c]
        s = _Padic(2, 0, u, k).sqrt(k).u
    else:
        roots = _sqrt_mod_prime(u, p)
        if not roots:
            return [c]
        s = _hensel_root([-u, 0, 1], roots[0], p, k)
    d = s * _F(p)**t
    return [[(b - d) / 2, 1], [(b + d) / 2, 1]]


def _slope_factors(c, p, n, exact, roots_only):
    """Separate simple integral slopes. A side with coprime rise and
    run accounts for a single irreducible factor: every root on it has
    degree divisible by the denominator of its valuation."""
    from math import gcd
    vertices = _lower_hull((i, _vp(x, p)) for i, x in enumerate(c) if x)
    if len(vertices) == 2 and vertices[0][0] == 0:
        d, h = len(c) - 1, vertices[0][1]
        if h % d == 0:
            # All roots have the same integral valuation. Scale them
            # to units, so ordinary simple-root lifting applies again.
            scale = p ** (h // d)
            scaled = [x / scale**(d-i) for i, x in enumerate(c)]
            fs = _local_factors(scaled, p, n, exact, roots_only)
            return [[a * scale**(len(g)-1-j) for j, a in enumerate(g)] for g in fs]
    if not exact and (vertices[0][0] or vertices[0][1] >= n):
        raise PrecisionError("insufficient precision to separate roots")
    parts = [[0, 1]] * vertices[0][0]
    cofactor = c[vertices[0][0]:]
    nonlinear = 0
    for (a, u), (b, v) in zip(vertices, vertices[1:]):
        if b - a > 1:
            if gcd(u - v, b - a) != 1:
                if roots_only and (u - v) % (b - a):
                    continue
                raise NotImplementedError("cannot separate this repeated residual factor")
            nonlinear += 1
            continue
        # Substitute x=p^w*y and remove the content. The reduction has
        # exactly two terms of lowest valuation at consecutive indices.
        w = u - v
        h = u + w*a
        if not exact and h >= n:
            raise PrecisionError("insufficient precision on a Newton polygon side")
        m = max(1, n - w)
        g = [_mod(z * _F(p)**(i*w-h), p, m) for i, z in enumerate(c)]
        r = _hensel_root(g, -g[a] * pow(g[b], -1, p) % p, p, m) * p**w
        parts.append([-r, 1])
        if not roots_only:
            q = [cofactor[-1]]
            for z in reversed(cofactor[1:-1]):
                q.append(z + r*q[-1])
            cofactor = q[::-1]
    if not roots_only:
        if nonlinear > 1:
            raise NotImplementedError("multiple nonlinear Newton polygon sides")
        if nonlinear:
            parts.append(cofactor)
    return parts


def _residual_blocks(c, fs, p, n, roots_only):
    """Group powers of the same residual factor only when irreducible.

    If a block reducing to g^e split further, each piece would be a
    multiple of g modulo p. Reduction of their product modulo a monic
    lift of g would then vanish modulo p^2. A nonzero remainder proves
    irreducibility (the Eisenstein criterion when g = x).
    """
    blocks = []
    for g, e in fs:
        if roots_only and g.degree() > 1:
            continue
        if e == 1:
            blocks.append(g)
            continue
        if n < 2:
            raise PrecisionError("need a second digit to separate residue factors")
        lift = [int(z) for z in g.list()]
        r = list(c)
        for i in range(len(r) - len(lift), -1, -1):
            a = r.pop()
            for j, x in enumerate(lift[:-1]):
                r[i+j] = (r[i+j] - a*x) % (p*p)
        if not any(x % (p*p) for x in r):
            raise NotImplementedError("cannot separate this repeated residue factor")
        if not roots_only:
            blocks.append(g**e)
    return blocks


def _nonintegral_factors(c, p, n, exact, roots_only):
    """Split off the roots of negative valuation. After removing
    content the leading coefficient vanishes mod p. Write F = U*V with
    U(0) = 1, U = 1 mod p and deg V = deg(F mod p). Then U reversed
    is monic. We handle a linear or Eisenstein reversed polynomial."""
    d = len(c) - 1
    t = -min(_vp(x, p) for x in c if x)
    if n <= t:
        raise PrecisionError("leading coefficient lost at common precision")
    m = p**n
    a = [_mod(x * p**t, p, n) for x in c]
    r = max(i for i, x in enumerate(a) if x % p)
    if d - r > 1 and t > 1:
        raise NotImplementedError("unresolved factors of negative root valuation")
    R = _sa().GF(p)["x"]
    f = R([x % p for x in a])
    fs = list(f.factor())
    if not exact and (d-r > 1 or any(e > 1 for _, e in fs)):
        _check_discriminant(a, p, n)
    blocks = _residual_blocks(a, fs, p, n, roots_only)
    if roots_only:
        parts = [[-_hensel_root(a, int(-g[0]), p, n), 1] for g in blocks]
        if d - r == 1:
            s = _hensel_root(a[::-1], 0, p, n)
            parts.append([_F(-1, s), 1])
        return parts
    u, v = [1] + [0]*(d-r), [x % p for x in a[:r+1]]
    q = p
    for _ in range(1, n):
        error = list(a)
        for i, x in enumerate(u):
            for j, y in enumerate(v):
                error[i+j] -= x*y
        # E = du*f + dv, with du(0)=0 and deg(dv) <= r. Divide
        # (E-E(0))/x by f to get du/x and (dv-dv(0))/x.
        rest = R([(x // q) % p for x in error[1:]])
        du, dv = rest.quo_rem(f)
        for i, x in enumerate(du.list()):
            u[i+1] += q*int(x)
        for i, x in enumerate(dv.list()):
            v[i+1] += q*int(x)
        v[0] += q*((error[0] // q) % p)
        q *= p
    # The true leading coefficient of U is p^t / V[r]. Use that
    # identity before normalizing to retain all n digits of its unit.
    h = [_F(x*v[r], p**t) for x in u[:-1]] + [1]
    monic = [x * pow(v[r], -1, m) % m for x in v]
    return [h] + _hensel_factors(monic, f.monic(), blocks, p, n)


def _check_discriminant(c, p, n):
    """The available precision must distinguish the discriminant from zero."""
    disc = _sa().ZZ["x"](c).discriminant()
    if not disc or _vp(disc, p) >= n:
        raise PrecisionError("cannot separate repeated residue factors")


def _local_factors(c, p, n, exact=False, roots_only=False):
    """Monic factors of a polynomial given by rational representatives,
    up to absolute precision n after removing its content."""
    if n <= 0:
        raise PrecisionError("no significant digits for factorization")
    d = len(c) - 1
    if not d:
        return []
    c = [_F(x) / c[-1] for x in c]
    if d == 1:
        return [c]
    if d == 2:
        return _quadratic(c, p, n, exact)
    if any(x.denominator % p == 0 for x in c):
        return _nonintegral_factors(c, p, n, exact, roots_only)
    R = _sa().GF(p)["x"]
    residues = [_mod(x, p, n) for x in c]
    f = R([x % p for x in residues])
    fs = list(f.factor())
    if any(e > 1 and (not roots_only or g.degree() == 1) for g, e in fs):
        if not exact:
            _check_discriminant(residues, p, n)
        if len(fs) == 1 and fs[0][0] == R.gen():
            return _slope_factors(c, p, n, exact, roots_only)
    blocks = _residual_blocks(residues, fs, p, n, roots_only)
    if roots_only:
        return [[-_hensel_root(residues, int(-g[0]), p, n), 1] for g in blocks]
    return _hensel_factors(residues, f, blocks, p, n)


# ------------------------------------------------------------ root clusters

_INF = 1 << 60


def _vq(x, p):
    return _vp(x, p) if x else _INF


def _trunc(x, p, k):
    """The rational whose p-adic digits are those of x below p^k."""
    if not x or _vp(x, p) >= k:
        return _F(0)
    v = _vp(x, p)
    return _F(_mod(_F(x) / _F(p) ** v, p, k - v)) * _F(p) ** v


def _horner(c, x):
    r = _F(0)
    for z in reversed(c):
        r = r * x + z
    return r


def _taylor(c, a):
    """The coefficients of f(a + y), by repeated synthetic division."""
    c, out = list(c), []
    while c:
        q, r = [], _F(0)
        for z in reversed(c):
            r = r * a + z
            q.append(r)
        out.append(q.pop())
        c = q[::-1]
    return out


def _taylor_errors(N, a, p, k):
    """Lower bounds E_j on the valuation of the change in the coefficient
    of y^j of g(a + p^k y), over all g whose coefficients differ from f's
    by p^N_i Z_p (N_i None: exact); each bound is attained by some g."""
    d, va, out = len(N) - 1, _vq(a, p), []
    for j in range(d + 1):
        e = min((N[i] + _vbinom(i, j, p) + (i - j) * va for i in range(j, d + 1)
                 if N[i] is not None and (i == j or a)), default=_INF)
        out.append(e + k * j if e < _INF else _INF)
    return out


def _residue_roots(R, p):
    """The roots in F_p of the polynomial R (ints mod p), with multiplicity."""
    return [(int(r), int(e)) for r, e in _sa().GF(p)["x"](R).roots()]


def _root_clusters(c, N, p, target=None):
    """Panayi's descent through residue classes for f = sum c_i x^i whose
    coefficients are known modulo p^N_i (N_i None: exact), c_0 nonzero.
    Returns triples (r, k, m): every polynomial within those precisions has
    exactly m roots, counted with multiplicity, in the closed disk
    v(x - r) >= k, and these disks hold all its roots in Q_p; for m = 1
    that root is in Q_p.  A cluster stops where the precision leaves its
    residue polynomial undetermined.  With exact coefficients (f
    squarefree) target is the absolute precision of the roots."""
    # Coefficients indistinguishable from 0 above the last one known nonzero
    # (index d) allow roots of arbitrarily small valuation; start from the
    # disk around 0 that holds the roots of the part up to d, if the count
    # of roots in it is the same for all those polynomials.
    d = max((j for j in range(len(c)) if c[j] and (N[j] is None or _vq(c[j], p) < N[j])), default=-1)
    if d < 0:
        raise PrecisionError("the coefficients are indistinguishable from 0")
    if d == 0:
        return []
    vd = _vq(c[d], p)
    lo = min(_F(min(_vq(c[j], p), _INF if N[j] is None else N[j]) - vd, d - j) for j in range(d))
    k = lo.numerator // lo.denominator
    m = _count(*_level(c, N, p, _F(0), k)[1:])
    if m is None:
        raise PrecisionError("the precision does not bound the roots")
    out, stack = [], [(_F(0), k, m)] if m else []
    while stack:
        a, k, m = stack.pop()
        g, v, E = _level(c, N, p, a, k)
        w = v[m]
        if m == 1:
            out.append(_simple_root(c, N, p, a, k, target))
            continue
        if any(E[j] <= w for j in range(m)):
            out.append((_trunc(a, p, k), k, m))
            continue
        s, t = _F(p) ** k, _F(p) ** w
        R = [_mod(z * s ** j / t, p, 1) for j, z in enumerate(g[:m + 1])]
        # a residue class is an open disk: count the roots in the closed
        # disk one level down, which holds all the roots in Q_p of the class
        children = [(a + s * r, _count(*_level(c, N, p, a + s * r, k + 1)[1:])) for r, e in _residue_roots(R, p)]
        if any(n is None for b, n in children):
            # the precision leaves the roots in a residue class to vary
            # between the disk one level down and outside it
            out.append((_trunc(a, p, k), k, m))
            continue
        stack.extend((b, k + 1, n) for b, n in children if n)
    return out


def _shorter_clusters(clusters, c, N, p, digits):
    """The clusters with so many digits each at most: a disk that grows counts
    all the roots in it (conjugate ones too), over all polynomials within
    the precisions N, and takes in the disks that it contains."""
    grown, out = [], []
    for r, k, m in clusters:
        n = _vp(r, p) + digits if r else k
        if k > n:
            while True:
                r, m = _trunc(r, p, n), _count(*_level(c, N, p, r, n)[1:])
                if m is not None:
                    break
                n -= 1
            k = n
        grown.append((r, k, m))
    for r, k, m in sorted(grown, key=lambda t: t[1]):
        if not any(_vq(r - a, p) >= n for a, n, _ in out):
            out.append((r, k, m))
    # (in the clusters' order)
    return [t for i, t in enumerate(grown) if t in out and t not in grown[:i]]


def _level(c, N, p, a, k):
    """For g(a + p^k y): f's coefficients, their valuations, and the
    bounds on the valuations of their changes over the precisions N."""
    g = _taylor(c, a)
    return g, [_vq(z, p) + k * j if z else _INF for j, z in enumerate(g)], _taylor_errors(N, a, p, k)


def _count(v, E):
    """The number of roots with v(y) >= 0 shared by all polynomials within
    the precisions (the last index of the least valuation), or None."""
    low = [min(x, e) for x, e in zip(v, E)]
    w = min(low)
    i = max(j for j, x in enumerate(low) if x == w)
    return i if v[i] < E[i] else None


def _descent_key(r, k, p):
    """Decreasing valuation, then the digits from the lowest."""
    if not r:
        return (-k,)
    v = _vp(r, p)
    u = _mod(r / _F(p) ** v, p, k - v)
    digits = []
    for _ in range(k - v):
        digits.append(u % p)
        u //= p
    return (-v,) + tuple(digits)


def _simple_root(c, N, p, a, k, target):
    """The root of f in the disk v(x - a) >= k, the only one there of every
    polynomial within the precisions N.  The residue polynomial of f there
    is linear, so Newton's iteration from a converges and v(f(x)) -
    v(f'(x)) is the distance to the root.  Its precision over those
    polynomials is min_i(N_i + i v(r)) - v(f'(r)) (the Newton polygon of
    g(r + y)), and at least k."""
    df = [i * z for i, z in enumerate(c)][1:]
    x = a
    while True:
        f0, f1 = _horner(c, x), _horner(df, x)
        dist, v1, vx = _vq(f0, p) - _vq(f1, p) if f0 else _INF, _vq(f1, p), _vq(x, p)
        vr = vx if vx < dist or not f0 else dist if dist < vx else None
        if vr is not None:
            if target is not None:
                t = target
            else:
                E0 = min((N[i] + i * vr for i in range(len(N)) if N[i] is not None and (i == 0 or vr < _INF)), default=_INF)
                E1 = min((N[i] + _vp(i, p) + (i - 1) * vr for i in range(1, len(N)) if N[i] is not None and (i == 1 or vr < _INF)), default=_INF)
                t = max(k, E0 - v1) if v1 < E1 and E0 < _INF else k
            if dist >= t:
                return (_trunc(x, p, t), t, 1)
        x = _trunc(x - f0 / f1, p, 2 * dist - k + 1)


def _admit_lift(p, n, d, height):
    # Dense products, CRT corrections and scaled Newton polynomials.
    width = (n + height + 1) * p.bit_length()
    _check_padic_memory("p-adic polynomial lifting", (d + 1)**2 * (128 + width))


def _padic_roots(parts, K, multiplicities):
    """Sage lists the roots in order of their linear factors x + a."""
    items = []
    for g, e, n in parts:
        if len(g) != 2:
            continue
        a = g[0]
        v = _vp(a, K._p) if a else 0
        if v < 0 and not K._field:
            continue
        # Dividing the constant by the leading coefficient of the
        # normalized linear factor loses another -v places when v<0; where
        # no digit would remain, the exact root keeps K's relative cap.
        r = K(-a, n + 2 * min(0, v)) if n + v > 0 else K(-a)
        items.append((e, (-r)._x.cmp_key(), r._x.cmp_key(), r))
    # by squarefree part, then by the linear factors x + a; roots equal at
    # the precision they are listed with merge into the first of them (Sage
    # merges only adjacent ones, and before a division loses digits), so each
    # pair counts every root in Qp within its precision
    out = {}
    for e, order, key, r in sorted(items, key=lambda t: t[:2]):
        if key in out:
            out[key][1] += e
        else:
            out[key] = [r, e]
    out = [(r, m) for r, m in out.values()]
    return out if multiplicities else [r for r, e in out]


def exact_padic_roots(f, K, multiplicities):
    """Roots of a ZZ or QQ polynomial. Separate exact multiplicities
    before reducing modulo p and retain exact coefficients for lifting.
    A root whose precision (as Sage's) would keep no digit keeps K's
    relative precision instead (Sage 10.10 omits it).

    EXAMPLES::

        sage: x = polygen(QQ)
        sage: ((x + 9/25)^2).roots(Qp(5, 2)), ((x - 1)*(x - 82)*(x - 2)^2).roots(Qp(3, 4))
        ([(5^-2 + 3*5^-1 + O(5^0), 2)], [(1 + O(3^4), 2), (2 + O(3^4), 2)])
        sage: ((x - 2)*(x - 1)*(x - 27)^2).roots(Qp(5, 2))  # sagebrush only
        [(2 + O(5^2), 3), (1 + O(5^2), 1)]
        sage: ((2*x - 1)*(2*x - 5)*(2*x + 3)^2).roots(Qp(2, 3))  # sagebrush only
        [(2^-1 + O(2), 4)]
    """
    if f.degree() < 0:
        raise ZeroDivisionError("zero polynomial")
    p, n = K._p, K._prec
    if not K._field and any(_F(a).denominator % p == 0 for a in f.list()):
        raise ValueError("nonintegral coefficient in a p-adic integer polynomial")
    _admit_lift(p, n, f.degree(), max(abs(_vp(a, p)) for a in f.list() if a))
    parts = []
    for h, e in f.squarefree_decomposition():
        c = [_F(z) for z in h.list()]
        if not c[0]:
            parts.append(([0, 1], e, n))
            c = c[1:]
        if len(c) > 1:
            parts.extend(([-r, 1], e, n) for r, k, m in _root_clusters(c, [None] * len(c), p, n))
    return _padic_roots(parts, K, multiplicities)
