"""Number fields in Magma mode: Magma's names and printing over _sage_nf,
loaded with the first field."""

import _magma as _m
import _sage_nf as _snf
from _magma import (MagmaError, _CYCLO_CLASS_MAX, _Fraction, _MOrder, _MOrderField, _cyc_elt, _global_name, _m_num,
                    _math, _num, _order_coords, _qelt, _rational, _sp, _type_of, _zz_poly_ring_named)


class _MNFElt(_snf.NumberFieldElement):
    __slots__ = ()

    def __repr__(self):
        # Magma: a common denominator in front, 1/2*(b^2 + b) (on the generator's powers)
        c = self._K._to_user(self._c)
        d = 1
        for x in c:
            d = d * x.denominator // _math.gcd(d, x.denominator)
        v = self._K._magma_var()
        if d == 1 or sum(1 for x in c if x) <= 1:
            return _snf._repr_poly(c, v)
        num = [x * d for x in c]
        return "1/%d*(%s)" % (d, _snf._repr_poly(num, v))

    def _magma_parent(self):
        return self._K


class _MNumberField(_snf.NumberField_absolute):
    _element_class = _MNFElt
    # (not a block: after other values it prints on their line, print 1, K; is "1 Quadratic Field with ...", as
    # Magma 2.18-5 prints it; a value after it starts a new line, as after any structure)

    def __init__(self, f, quadratic=False, irreducible=False):
        super().__init__(f, "$.1", irreducible=irreducible)
        # (as Magma 2.18-5 has it: a polynomial over the rationals defines the field made monic, NumberField(3*x^2
        # + 1) is x^2 + 1/3; one over the integers made primitive with a positive leading coefficient, 2*y^2 - 3
        # as given, 6*y^2 + 2 as 3*y^2 + 1 (below); either way the generator is its root, which the core's
        # coordinates are on)
        over_z = getattr(getattr(f, "parent", lambda: None)(), "base_ring", lambda: None)() is _sp.ZZ
        if not over_z and self._uf[-1] != 1:
            self._uf = tuple(_Fraction(a) / _Fraction(self._uf[-1]) for a in self._uf)
        if over_z:
            # (made primitive with a positive leading coefficient: 6*y^2 + 2 is 3*y^2 + 1, -2*y^2 + 3 is 2*y^2 - 3)
            g = 0
            for a in self._uf:
                g = _math.gcd(g, int(a))
            g = -g if self._uf[-1] < 0 else g
            self._uf = tuple(int(a) // g for a in self._uf)
        # (the primitive integral polynomial of the field's: its equation order's, whose discriminant is
        # Discriminant(K); 3*x^2 + 1 for x^2 + 1/3)
        L = 1
        for a in self._uf:
            L = L * _Fraction(a).denominator // _math.gcd(L, _Fraction(a).denominator)
        zf = [int(_Fraction(a) * L) for a in self._uf]
        g = 0
        for a in zf:
            g = _math.gcd(g, a)
        self._zf = [a // g for a in zf] if not over_z else [int(a) for a in self._uf]
        self._quadratic = quadratic
        self._order = None
        self._fractions = _MOrderField(self)
        self._fring = getattr(f, "_ring", None)  # the defining polynomial's ring

    def _fvar(self):
        # the defining polynomial's variable as its ring prints it now (P.1
        # for the global P holding an unnamed ring, as Magma prints it)
        r = _zz_poly_ring_named() if isinstance(self._fring, str) else self._fring
        return r._repr_name() if hasattr(r, "_repr_name") else self._var

    def _magma_names(self, names):
        self._name = names[0]

    def _magma_var(self):
        # (its generator unnamed: K.1 for the variable K holding the field,
        # as Magma prints it, $.1 when none does)
        if self._name != "$.1":
            return self._name
        v = _global_name(self)
        return "%s.1" % v if v is not None else "$.1"

    def _magma_gen(self, i):
        # A linear NumberField has the rational field's generator (see DefiningPolynomial).
        return _qelt(1) if self.degree() == 1 else self.gen()

    def _magma_contains(self, x):
        return x in self or _num(_rational(x))

    def _magma_degree(self):
        return self.degree()

    def _magma_discriminant(self):
        # Magma's Discriminant(K) is its defining polynomial's (its equation
        # order's), not the maximal order's: 729 for x^3 - 9*x - 9, whose
        # maximal order's is 81; but a field made by QuadraticField (FldQuad)
        # gives the field's, 5 for QuadraticField(5) (checked against Magma
        # 2.18)
        if self._quadratic:
            # Q(sqrt(s)), s squarefree: s or 4s, without the general route
            # (which could factor s again)
            s = -int(self._f[0])
            return s if s % 4 == 1 else 4 * s
        return _m_num(_sp.PolynomialRing_(_sp.QQ, "x")(self._zf).discriminant())

    def _magma_coerce(self, x):
        if isinstance(x, (_MOrderElt, _MOrderFraction)) and x.parent() is self:
            return self._from_model(x._c)
        try:
            return self(x)
        except TypeError as e:
            if isinstance(x, _MNFElt) and x.parent() is not self:
                # (an element of another number field: Magma's words)
                raise MagmaError("Arguments are not compatible\nLHS: %s\nRHS: %s" % (_type_of(self), _type_of(x)), "'!'", False)
            raise MagmaError("coercion of a %s into this number field is not supported yet" % _type_of(x), "'!'", False)

    def _parts(self):
        kind = "Quadratic Field" if self._quadratic else "Number Field"
        return kind + " with defining polynomial", _snf._repr_poly(self._uf, self._fvar()), "over the Rational Field"

    def __repr__(self):
        return "%s %s %s" % self._parts()

    def _maximal_order(self):
        if self._order is None:
            self._order = _MOrder(self)
        return self._order


class _MCycField(_MNumberField):
    """CyclotomicField(n): Q(zeta_n), defined by the n-th cyclotomic
    polynomial, its generator printed zeta_n until named; one field for
    each n, as Magma's (a name given to one is the generator's of every
    CyclotomicField(n)).  Checked against Magma 2.18."""

    def __init__(self, n, f):
        super().__init__(f, irreducible=True)
        self._cyclotomic_order = n
        self._name = "zeta_%d" % n

    def _magma_gen(self, i):
        # (of degree 1, n = 1 or 2, the generator is the root, 1 or -1)
        return self(-self._f[0]) if self._n == 1 else self.gen()

    def __repr__(self):
        return "Cyclotomic Field of order %d and degree %d" % (self._cyclotomic_order, self._n)

    def _magma_contains(self, x):
        if not _cyc_elt(x) or x in self:
            return super()._magma_contains(x)
        # Q(zeta_m) intersects Q(zeta_n) in Q(zeta_g), g = gcd(m,n).
        # Test the element itself: it must be fixed by every automorphism
        # zeta_m -> zeta_m^k with k = 1 mod g, even for a proper subfield.
        K = x.parent()
        m = K._cyclotomic_order
        g = _math.gcd(m, self._cyclotomic_order)
        for k in range(1 + g, m, g):
            if _math.gcd(k, m) == 1:
                c = [0] * m
                for i, a in enumerate(x._c):
                    c[i * k % m] = a
                if _snf._reduce(c, K._f) != list(x._c):
                    return False
        return True

    def _class_admit(self):
        if self._n > _CYCLO_CLASS_MAX:
            raise MagmaError("the class group or units of a cyclotomic field of degree more than %d are not supported yet" % _CYCLO_CLASS_MAX)

    def _bnfdata(self):
        self._class_admit()
        return super()._bnfdata()

    def _proven_bnf(self, what):
        self._class_admit()
        return super()._proven_bnf(what)

    def _magma_coerce(self, x):
        if isinstance(x, _MNFElt) and x.parent() is not self:
            if isinstance(x.parent(), _MCycField):
                # (Magma's has it where zeta_m is in Q(zeta_n))
                raise MagmaError("coercion of an element of another cyclotomic field is not supported yet", "'!'", False)
            raise MagmaError("Illegal coercion\nLHS: FldCyc\nRHS: %s" % _type_of(x), "'!'", False)
        return super()._magma_coerce(x)


class _MOrderFraction(_MNFElt):
    __slots__ = ()

    def _magma_parent(self):
        return self._K._fractions

    @property
    def coords(self):
        return _order_coords(self, self._K._maximal_order()._integral_basis(), integral=False)

    def __repr__(self):
        name = _global_name(self._magma_parent()) or _global_name(self._K._maximal_order()) or "$"
        coords = self.coords
        integral = all(q.denominator == 1 for q in coords)
        terms = []
        for i, q in enumerate(coords):
            if q:
                sign = (" - " if terms else "-") if q < 0 else (" + " if terms else "")
                coeff = "" if integral and abs(q) == 1 else "%d/%d*" % (abs(q.numerator), q.denominator)
                terms.append("%s%s%s.%d" % (sign, coeff, name, i + 1))
        return "".join(terms) or "0"


class _MOrderElt(_MNFElt):
    """Keep the order coordinates for Eltseq, the field value for arithmetic."""
    __slots__ = ()

    @property
    def coords(self):
        return _order_coords(self, self._magma_parent()._integral_basis())

    def _magma_parent(self):
        return self._K._maximal_order()

    def _magma_norm(self):
        return int(self.norm())

    def __repr__(self):
        if self._K._quadratic:
            # (2*$.2 - 1, on [1, w]: a quadratic order's, as Magma 2.18-5)
            return _snf._repr_poly(self.coords, "$.2")
        return "[" + ", ".join(str(x) for x in self.coords) + "]"


_m._MNFElt, _m._MNumberField, _m._MCycField = _MNFElt, _MNumberField, _MCycField
_m._MOrderElt, _m._MOrderFraction = _MOrderElt, _MOrderFraction
