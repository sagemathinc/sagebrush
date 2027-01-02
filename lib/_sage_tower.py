"""Dense univariate polynomials with polynomial, rational function or
symbolic coefficients. The outer degree and coefficient parent survive
arithmetic. Conversion, polynomial gcd and factorization can use a flat ring.
"""
import re as _re
import operator
from _parents import FactorizationOrder as _FactorizationOrder

import _sage_frac as _frac
import _sage_mpoly as _multi
import _sage_poly as _poly
import _parents
from _sage_rpoly import _admit


_RINGS = {}


def supports(base):
    from _sage_ff import PolynomialRing_ff_
    from _sage_nfpoly import PolynomialRing_nf_
    from _sage_rpoly import PolynomialRingInexact
    from _sage_expr import SR_parent
    if base is SR_parent or isinstance(base, (_frac._FractionField, _multi._FractionField)):
        return True
    if type(base) in (_poly.PolynomialRing_, PolynomialRing_ff_, PolynomialRing_nf_,
                      PolynomialRingInexact, _multi.MPolynomialRing_):
        k = base.base_ring()
        return k is _poly.ZZ or k.is_field()
    return False


def _fits(S, R):
    """Whether S is known to map into R."""
    try:
        return _multi._coerces_into(S, R)
    except NotImplementedError:
        return False


def ring(base, name):
    key = (base, name)
    if key not in _RINGS:
        _RINGS[key] = _TowerRing(base, name)
    return _RINGS[key]


class _TowerRing(_poly.PolynomialRing_):
    def __init__(self, base, name):
        super().__init__(base, name)
        from _sage_expr import SR_parent
        self._symbolic = base is SR_parent
        self._field = isinstance(base, (_frac._FractionField, _multi._FractionField))
        self._inner = base.ring() if self._field else base

    def __hash__(self):
        return hash((self._base, self._name))

    def _latex_(self):
        return "%s[%s]" % (_poly._sa().latex(self._base), _poly._latex_variable_name(self._name))

    def characteristic(self):
        return 0 if self._symbolic else self._inner.characteristic()

    def _coefficient_names(self):
        """The variables of the coefficients, () for fractions and SR."""
        return () if self._symbolic or self._field else tuple(self._inner.variable_names())

    def _flat_ring(self):
        A = self._inner
        names = A.variable_names() + (self._name,)
        if self._name in names[:-1]:
            raise ValueError("flattening needs distinct variable names")
        return _poly.PolynomialRing(A.base_ring(), names, _internal=True)

    def gen(self, i=0):
        if i != 0:
            raise IndexError("generator not defined")
        return self([0, 1])

    def __call__(self, x=0):
        """Coerce a coefficient or collect a flat polynomial by outer degree.

        EXAMPLES::

            sage: A = QQ['s']; T = A['t']; s, t = QQ['s,t'].gens()
            sage: T(s*t + t + s^3)
            (s + 1)*t + s^3
            sage: T(A.gen()).parent() is T
            True
            sage: T('t+s'), QQ['s']['s'](s)(2)
            (t + s, 2)
            sage: y = RR['x']['y'].gen(); f = (3*y + 1)/y.parent()(2); f, y.parent()(f)  # (nothing is cancelled in f)
            ((3.00000000000000*y + 1.00000000000000)/2.00000000000000, 1.50000000000000*y + 0.500000000000000)
        """
        B = self._base
        if isinstance(x, str):
            from _sage_ff import _eval_str, _eval_str_field
            names = {} if self._symbolic else dict(zip(self._inner.variable_names(), B.gens()))
            k = None if self._symbolic else self._inner.base_ring()
            if _multi._ring_kind(k) in ("nf", "ff"):
                names = {k.variable_name(): B(k.gen()), **names}
            if _multi._ring_kind(k) == "ff" and len(self._inner.variable_names()) == 1 and x.strip() != "None":
                import re
                x = re.sub(r"(?<![\w.])None(?!\w)", "(0*%s)" % k.variable_name(), x)  # (None is the zero of GF(p^n), as in Sage)
            if not self._symbolic and not self._field and x.strip() != "None" and (
                    _multi._ring_kind(k) == "ff" or _multi._ring_kind(k) == "mod" and k.is_field()):
                return _eval_str_field(x, self, names)
            # (over a field of fractions x^-1*x is 1, as in Sage; over rounded numbers nothing is cancelled)
            negative = self._field and not self._symbolic and _multi._ring_kind(k) not in ("real", "complex")
            return self(_eval_str(x, self._name, self.gen(), B, names, decimals=_multi._ring_kind(k) == "nf" and "exact", implied=True, negative=negative))
        if isinstance(x, _frac.FractionFieldElement) and (type(x._num).__name__ == "_SeriesPolynomial" or x.parent().ring() == self):
            if x.denominator() != 1:
                f = None
                if not self._symbolic and isinstance(x._num, _TowerPolynomial) and _frac._rounded_ring(x._num.parent()):
                    f = _frac._over_number(x._num, x._den) if x._num else x._num
                if f is None:
                    raise TypeError("fraction must have unit denominator")
                x = f
            else:
                x = x.numerator()
        if isinstance(x, (_frac.FractionFieldElement, _multi.MFraction)) and x.parent() != B and not self._symbolic and x.denominator().degree() == 0:
            # (as its numerator: the z of Frac(QQ['z']) is that of QQ['z'])
            c = x.denominator().constant_coefficient()
            f = _frac._over_number(x._num, x._den) if _frac._tower(x) and _frac._rounded_ring(x._num.parent()) else None
            x = f if f is not None else x.numerator() if c == 1 else x.numerator() / c
            if isinstance(x, _multi.MPolynomial) and x.parent() != self._inner:
                return _TowerPolynomial(self, [B(x)])  # (a coefficient, as Sage)
        if isinstance(x, _frac.FractionFieldElement) and _frac._tower(x) and self._field and x.parent() != B:
            raise TypeError("unable to convert %r to an element of %r" % (x, self))
        if isinstance(x, _TowerPolynomial):
            if x.parent() is self:
                return x
            if not x._ring._symbolic and (self._symbolic or x._ring._name != self._name and _fits(x._ring, self._inner)):
                return _TowerPolynomial(self, [B(x)])
            x = x.list()
        if isinstance(x, dict):
            return _TowerPolynomial(self, _poly._dict_coeffs(B, x))
        if isinstance(x, (list, tuple)):
            _admit(len(x), "Converting coefficients to a polynomial")
            return _TowerPolynomial(self, [B(c) for c in x])
        if not self._symbolic:
            if isinstance(x, _multi.MPolynomial) and x.parent() != self._inner:
                return self._unflatten(x)
            if type(x).__name__ == "Expression":
                from _sage_expr import _ring_element
                return _ring_element(self, x)
            if hasattr(x, "variable_name") and hasattr(x, "list") and x.parent() != self._inner:
                if not _multi._coerces_into(x.parent(), self._inner):
                    # (as Sage: any other ring's polynomial gives its
                    # coefficients, whatever its variable)
                    k = self._inner.base_ring()
                    if k.characteristic() == 0 and x.base_ring().characteristic() and type(k).__name__ not in _multi._ALGEBRAIC:
                        # (an element of GF(49) in the prime field by its residue)
                        return self([_poly.ZZ(c._c[0] if type(c).__name__ == "FiniteFieldElement" and not any(c._c[1:]) else c) for c in x.list()])
                    return self([c if hasattr(c, "variable_name") else k(c) for c in x.list()])
        if type(x).__name__ == "Series":
            return self._series(x)
        return _TowerPolynomial(self, [B(x)])

    def _series(self, s):
        """The power series s in this ring: an element of the coefficient ring
        if it is in one of that ring's variables over its base ring or ZZ,
        else by its coefficients, in this ring's variable, as in Sage.

        EXAMPLES::

            sage: T = GF(7)['x']['y']; T(GF(7)[['x']].gen()), T(GF(7)[['t']].gen()), T(QQ[['x']].gen()/2), T(ZZ[['x']].gen())
            (x, y, 4*y, x)
            sage: T(LaurentSeriesRing(GF(7), 'x').gen())
            Traceback (most recent call last):
            ...
            TypeError: unable to convert x to an element of Univariate Polynomial Ring in y over Univariate Polynomial Ring in x over Finite Field of size 7
        """
        r = None if s.parent()._laurent or self._symbolic else self._series_value(s)
        if r is not None:
            return r
        refused = TypeError("unable to convert %r to an element of %r" % (s, self))
        if s.parent()._laurent or self._symbolic:
            raise refused
        A, B = self._inner, s.parent().base_ring()
        # (whether the coefficients have a way in is the inner ring's rule for a series over them)
        cs = _poly._series_list(s, A)
        if any(s._c) and (type(B).__name__ in ("ComplexField_", "ComplexDoubleField_")
                          or self._field and A.characteristic() and type(B).__name__.startswith("NumberField")):
            raise refused
        if type(B).__name__ == "FiniteField_ext" and not A.characteristic():
            # (an element of the prime field by its residue)
            cs = [_poly.ZZ(c._c[0]) if len(c._c) and not any(c._c[1:]) else c for c in cs]
        return _TowerPolynomial(self, [self._base(c if hasattr(c, "variable_name") else A([c]) if hasattr(A, "_name") else c) for c in cs])

    def _series_value(self, s, op=None):
        """The series s, in a variable of the coefficient ring, as an element
        of this ring, its error term left out; None if it isn't in one. With
        an operator op only where the two have a common parent, which takes
        an extension of a finite prime field too."""
        S, A = s.parent(), self._inner
        k, B = A.base_ring(), S.base_ring()
        names, p = [str(n) for n in A.variable_names()], k.characteristic()
        if str(S.variable_name()) not in names or s._v < 0 and any(s._c) or op and len(names) > 1 and (
                S._laurent or op != "*" and names[0] != str(S.variable_name())):
            return None  # (as Sage: QQ['z,x']['y'] has no sum with a series in x, QQ['x,z']['y'] has, but with no Laurent series)
        if not any(s._c):
            q = B.characteristic()
            if op is None or op == "*" and (type(B).__name__.startswith("pAdic") and p == B.prime()
                                            or q and B.is_field() and not p and (k is _poly.ZZ or k is _poly.QQ or type(k).__name__.startswith("NumberField"))
                                            and type(B).__name__ in ("FiniteField_ext", "IntegerModRing_")):
                return self(0)
        if op is None and not S._laurent and hasattr(A, "gens") and hasattr(B, "variable_name") and not hasattr(B, "_inner") and (
                str(B.variable_name()) in names[:names.index(str(S.variable_name()))]) and _multi._coerces_into(B, A):
            # (the z of QQ['x'][['z']] is that of QQ['x,z'])
            x = A.gens()[names.index(str(S.variable_name()))]
            return _TowerPolynomial(self, [self._base(sum((A(c) * x ** (s._v + i) for i, c in enumerate(s._c)), A(0)))])
        finite = p and B.characteristic() == p and type(B).__name__ in ("FiniteField_ext", "IntegerModRing_")
        if not (B is k or B is _poly.ZZ or B is _poly.QQ and not p and k is not _poly.ZZ
                or finite and (type(B).__name__ == "IntegerModRing_" or op and k.cardinality() == p)):
            return None
        try:
            cs = [k(c) for c in s._c]
        except (TypeError, ValueError):
            return None
        if len(names) == 1:
            return _TowerPolynomial(self, [self._base(A([0] * s._v + cs))])
        x, r = A.gens()[names.index(str(S.variable_name()))], A(0)
        for i, c in enumerate(cs):
            r = r + c * x ** (s._v + i)
        return _TowerPolynomial(self, [self._base(r)])

    def _beside(self, f, s, op=None):
        """An element f of this ring and a series s as two series, where Sage
        has them meet in one: s in this ring's variable over numbers, or over
        polynomials that take f as a coefficient; else None."""
        S, A = s.parent(), self._inner
        k, B, names = A.base_ring(), S.base_ring(), [str(n) for n in A.variable_names()]
        p, x = k.characteristic(), str(S.variable_name())
        if x == self._name and B == self._base:
            return s._R(f.list()), s
        if p:
            import _sage_series
            zero = _sage_series._residue_beside_symbols(S, f, op or "+")
            if zero is not None:
                return (B(0), s) if zero else None
        if type(B).__name__ == "_SymbolicRing":
            # (f is one of its coefficients)
            # (0 as a symbol: 0*O(z^3) is O(z^3), where the series 0 would make it exact)
            return (B(0) if op == "*" and not f else s._R([s._R._symbol(f)]), s)
        F = B.ring() if type(B).__name__ in ("_FractionField", "MFractionField") else B
        tower = type(F).__name__ == "_TowerRing"
        if tower and F._symbolic:
            return None  # (SR[y] takes no polynomial over GF(p); others are its elements, _over_series)
        over = {F._name, *map(str, F._inner.variable_names())} if tower else set(map(str, F.variable_names())) if hasattr(F, "_names") else ()
        if self._name in over and set(names) <= over and self._name not in names and (not self._field or F is not B or tower and F._field):
            # (f is one of its coefficients; an element of GF(p)['x']['y'] multiplies a series over QQ too)
            b = F._inner.base_ring() if tower else F.base_ring()
            Q = _poly.QQ
            if b is k or k is _poly.ZZ or k is Q and type(b).__name__.startswith("NumberField") or p and type(b).__name__ == "FiniteField_ext" and k.cardinality() == p == b.characteristic():
                return s._R([B(f)]), s
            if (F is B or not tower) and (b is _poly.ZZ or b is Q and (type(k).__name__.startswith("NumberField") or op == "*" and p)):
                R = self if tower and B._name == self._name and not B._field else None if tower else F.change_ring(k) if F is B else F.change_ring(k).fraction_field()
                if R is not None:
                    s = s._over(R)
                    return s._R([R(f)]), s
        if x == self._name and type(B).__name__ == "_FractionField" and B.ring() == A:
            return s._R([B(a) for a in f.list()]), s
        poly = type(B).__name__.startswith(("PolynomialRing_", "MPolynomialRing_"))
        if x == self._name in names and hasattr(B, "_names") and _multi._coerces_into(A, B):
            return s._R([B(a) for a in f.list()]), s
        if self._name in names or x in names and not hasattr(B, "_names") and not (S._laurent and poly):
            return None
        if x == self._name and (not S._laurent or poly or type(B).__name__ == "SeriesRing_"):
            # (as Sage: no Laurent series over numbers)
            finite = p and type(B).__name__ in ("FiniteField_ext", "IntegerModRing_") and B.is_field() and B.characteristic() == p
            if (B is k or B is _poly.ZZ or B is _poly.QQ and (self._field or not p and k is not _poly.ZZ)
                    or finite and type(B).__name__ == "IntegerModRing_" or poly and _multi._coerces_into(B, A)):
                s = s._over(self._base)
                return s._R(f.list()), s
            if poly and _multi._coerces_into(A, B) or type(B).__name__ == "SeriesRing_" and B._base is k and names == [B._name]:
                return s._R([B(a) for a in f.list()]), s
            # (numbers that k maps to)
            extends = (type(B).__name__.startswith(("NumberField", "_Algebraic", "RealField", "_RealField", "RealDouble", "ComplexField", "ComplexDouble", "pAdicField"))
                       and (k is _poly.ZZ or k is _poly.QQ)
                       or k is _poly.ZZ and (B is _poly.QQ or type(B).__name__ in ("FiniteField_ext", "IntegerModRing_")))
            if len(names) == 1 and (finite and k.cardinality() == p or extends and not S._laurent):
                # (the coefficients of both in B)
                A = A.change_ring(B)
                lift = lambda a: A([B(c) for c in a.list()])
                if self._field:
                    s = s._over(A.fraction_field())
                    return s._R([lift(a.numerator()) / lift(a.denominator()) for a in f.list()]), s
                s = s._over(A)
                return s._R([lift(a) for a in f.list()]), s
        if not poly or self._name not in [str(n) for n in B.variable_names()]:
            return None
        b, R = B.base_ring(), self
        if hasattr(B, "_names"):
            if b is not k and not (b is _poly.QQ and k is _poly.ZZ):
                return None
            try:
                return s._R([B(f)]), s
            except (TypeError, ValueError):
                return None
        # (polynomials in this ring's variable alone: the series are over this ring)
        if type(B).__name__ == "_TowerRing" or x in names and not S._laurent:
            return None
        if k is _poly.ZZ and b is _poly.QQ and not self._field:
            R = ring(A.change_ring(b), self._name)
        elif b is not k and b is not _poly.ZZ and not (b is _poly.QQ and (self._field or not p or op == "*")):
            return None
        s = s._over(R)
        return s._R([R(f)]), s

    def _from_terms(self, terms, names):
        """The polynomial of _sr_poly_terms' dictionary {monomial: number}."""
        flat = self._flat_ring()
        _multi._admit_conversion(len(terms), flat)
        data = {}
        for m, c in terms.items():
            powers = dict(m)
            data[tuple(powers.get(v, 0) for v in names)] = c
        return self._unflatten(flat(data))

    def _unflatten(self, f):
        """Collect terms by outer exponent, matching variables by name."""
        A = self._inner
        names = f.parent().variable_names()
        inner = A.variable_names()
        # A name shared by two levels binds to the outer variable.
        positions = [names.index(v) if v in names and v != self._name else None for v in inner]
        outer = names.index(self._name) if self._name in names else None
        unused = [j for j, v in enumerate(names) if v != self._name and v not in inner]
        groups = {}
        if isinstance(A, _multi.MPolynomialRing_):
            _multi._admit_conversion(len(f._d), A, len(names))
        for e, c in f.dict().items():
            if any(e[j] for j in unused):
                raise TypeError("cannot convert polynomial into %r" % (self,))
            key = tuple(0 if j is None else e[j] for j in positions)
            if not isinstance(A, _multi.MPolynomialRing_):
                key = key[0]
            groups.setdefault(e[outer] if outer is not None else 0, {})[key] = c
        if not isinstance(A, _multi.MPolynomialRing_):
            # Each occupied outer slot materializes a dense polynomial.
            _admit(sum(max(terms) + 1 for terms in groups.values()), "Collecting polynomial coefficients")
        return self({i: A(terms) for i, terms in groups.items()})

    def lagrange_polynomial(self, points):
        """Newton interpolation, accumulating the product of earlier factors.

        EXAMPLES::

            sage: PolynomialRing(SR, 'u').lagrange_polynomial([(0, 2), (1, 3), (3, 11)])
            u^2 + 2
        """
        f, product, t = self(0), self(1), self.gen()
        for x, y in points:
            x, y = self._base(x), self._base(y)
            d = product(x)
            if not d:
                raise ZeroDivisionError("repeated interpolation point")
            f += product * ((y - f(x)) / d)
            product *= t - x
        return f


def _exact(f):
    """f, a nested polynomial over a real field, over QQ: each coefficient is the simplest rational that rounds to it.

    EXAMPLES::

        sage: from _sage_tower import _exact
        sage: x = QQ['t']['x'].gen(); _exact(0.5*x + 0.1), _exact(0.5*x).parent()
        (1/2*x + 1/10, Univariate Polynomial Ring in x over Univariate Polynomial Ring in t over Rational Field)
    """
    Q = _poly.QQ
    if type(f).__name__ == "PolynomialInexact":
        return Q[f.parent().variable_name()]([Q(c) for c in f.list()])
    R = f._ring
    A = R._inner.change_ring(Q)

    def exact(a):
        return exact(a.numerator()) / exact(a.denominator()) if _multi._is_fraction(a) else A({e: Q(c) for e, c in a.dict().items()})
    return ring(A.fraction_field() if R._field else A, R._name)([exact(a) for a in f._c])


def _over_exact(x):
    """Whether x is a nested polynomial over an exact ring.

    EXAMPLES::

        sage: from _sage_tower import _over_exact
        sage: x = QQ['t']['x'].gen(); y = RR['x']['y'].gen(); _over_exact(x), _over_exact(y), _over_exact(0.5*x), (0.5*x)/x
        (True, False, False, 0.500000000000000*x/x)
        sage: 1/y, (0.5*y + 1)/y, 1.5/x, x/(0.5*x + 1), 3*((0.1*x)/x) == 3*0.1, CC(0, 1)/x
        (1.00000000000000/y, (0.500000000000000*y + 1.00000000000000)/y, 1.50000000000000/x, x/(0.500000000000000*x + 1.00000000000000), True, I/x)
    """
    return isinstance(x, _TowerPolynomial) and not x._ring._symbolic and getattr(x._ring._inner.base_ring(), "is_exact", bool)()  # (SR has none)


def _apart(x):
    """Whether x is a string or a polynomial over an inexact ring, which has no quotient with a nested polynomial."""
    return isinstance(x, str) or type(x).__name__ == "PolynomialInexact" or type(getattr(x, "_num", None)).__name__ == "PolynomialInexact"


def _several(x):
    """Whether x is a list, a tuple, a vector or a matrix: no element of a ring."""
    return isinstance(x, (list, tuple)) or hasattr(x, "nrows") or getattr(x, "_is_ffvector", False) or type(x).__name__ == "FFVector"


def _with_series(op, f, s):
    """op(f, s) for an element f of a two-level ring and a series s that meet
    in a ring of series; None if s is no such series.

    EXAMPLES::

        sage: y = GF(7)['x']['y'].gen(); a = GF(7)[['x']].gen()
        sage: y + a, y*a, a - y, y*GF(7)['x,y'][['t']].gen(), y + GF(7)[['y']].gen()^2, y^2 + ZZ[['y']]([3], 2)
        (y + x, x*y, 6*y + x, y*t, y + y^2, 3 + O(y^2))
        sage: y + GF(5)[['x']].gen()
        Traceback (most recent call last):
        ...
        TypeError: no arithmetic of Univariate Polynomial Ring in y over Univariate Polynomial Ring in x over Finite Field of size 7 with x
    """
    if not _is_series(s) or f._ring._symbolic:
        return None
    import _sage_series_poly
    times = op is operator.mul
    if _sage_series_poly.meets(f, s):
        try:
            return op(*_sage_series_poly.pair(f, s, "*" if times else "+"))
        except TypeError:
            # (0 over GF(p) or Qp times f over a number field: their common ring is not available, its 0 is)
            zero = f._ring._series_value(s, "*") if times and type(s).__name__ == "Series" and not any(s._c) else None
            if zero is None:
                raise
            return zero
    t = f._ring._beside(f, s, "*" if times else "+")
    if t is None and s._prec is None and len(s._c) <= 1 and not s._v:
        # (their common ring is not available; with a number the answer is)
        t = f._ring._series_value(s, "*" if times else "+")
        t = t if t is None else (f, t)
    return None if t is None else op(*t)


def _over_series(f, s):
    """Whether s is a series that takes the polynomial f as a coefficient, y*t over QQ['x']['y']: its own
    operators decide then. (y and a series in x meet in QQ[['x']]['y'] instead.)"""
    if type(s).__name__ != "Series":
        return False
    import _sage_series
    import _sage_common_ring
    from _sage_series_coerce import other_order
    return _sage_common_ring.beside_symbols(s._R, f) or not _sage_series._defers(s, f) or other_order(f, s, f.parent(), s._R) is not None


def _is_series(x):
    """Whether x is a series, or a polynomial with series coefficients."""
    return type(x).__name__ in ("Series", "_SeriesPolynomial")


def _agree(f, b, s):
    """Whether f, over a ring in several variables, equals the series s in
    one of them to its precision; b is what is known of s. As in Sage a
    series without a known coefficient equals 0 alone.

    EXAMPLES::

        sage: T = QQ['x,z']['y']; x, z = QQ['x,z'].gens(); a = QQ[['x']].gen()
        sage: T(1) == 1 + O(a^2), T(1 + x) == 1 + O(a^2), T(1 + x^5) == 1 + O(a^2), T(1 + z*x^5) == 1 + O(a^2), T(x^2) == O(a^2), T(0) == O(a^2)
        (True, False, True, False, False, True)
    """
    d = f - b
    if not any(s._c) or d.degree() > 0 or not d:
        return not (d if any(s._c) else f)
    c = d[0]
    if type(c).__name__ == "MFraction":
        if c.denominator() != 1:
            return False
        c = c.numerator()
    i = [str(n) for n in c.parent().variable_names()].index(str(s.parent().variable_name()))
    return all(e[i] >= s._prec and not any(e[:i] + e[i + 1:]) for e in (tuple(e) if hasattr(e, "__len__") else (e,) for e in c.exponents()))


class _TowerPolynomial:
    """Coefficients in ascending degree, with no trailing zeros."""
    __slots__ = ("_ring", "_c")
    _sb_ring_element = True  # (an entry of a matrix, never one of its rows)

    def __init__(self, R, coeffs):
        self._ring = R
        while coeffs and not coeffs[-1]:
            coeffs.pop()
        self._c = coeffs

    __float__, __int__, __complex__ = _parents._constant_float, _parents._constant_int, _parents._constant_complex

    def parent(self):
        return self._ring

    def base_ring(self):
        return self._ring._base

    def variable_name(self):
        return self._ring._name

    def degree(self, gen=None):
        """Degree in the outer variable.

        EXAMPLES::

            sage: y = QQ['x']['y'].gen()
            sage: (y^3 + 1).degree(y)
            3
        """
        return _poly._sa().Integer(len(self._c) - 1)

    def __bool__(self):
        return bool(self._c)

    def is_zero(self):
        return not self._c

    def is_constant(self):
        return len(self._c) <= 1

    def list(self):
        return list(self._c)

    def __iter__(self):
        return iter(self._c)

    def coefficients(self, sparse=True):
        return [c for c in self._c if c] if sparse else self.list()

    def dict(self):
        return {i: c for i, c in enumerate(self._c) if c}

    def __getitem__(self, i):
        if isinstance(i, slice):
            if i.start is not None or i.step is not None:
                raise IndexError("polynomial slicing with a start or step is not defined")
            return type(self)(self._ring, self._c[:max(0, i.stop)] if i.stop is not None else self.list())
        i = _parents.coefficient_index(i)
        return self._c[i] if 0 <= i < len(self._c) else self.base_ring()(0)

    def leading_coefficient(self):
        return self._c[-1] if self else self.base_ring()(0)

    def constant_coefficient(self):
        return self[0]

    def _latex_(self):
        """
        EXAMPLES::

            sage: s = QQ['s'].gen(); y = QQ['s']['y'].gen(); latex(s*y - 1), latex((s + 1)*y^2 - 2*s*y - s)
            (s y - 1, \\left(s + 1\\right) y^{2} - 2 s y - s)
        """
        from _sage_frac_more import _nested_text
        name = _poly._latex_variable_name(self._ring._name)
        terms = [(name + ("^{%d}" % i if i > 1 else "") if i else "", c) for i, c in enumerate(self._c) if c]
        return _nested_text(self.base_ring(), terms[::-1], True, True) or "0"

    def __repr__(self):
        parts = []
        for i in reversed(range(len(self._c))):
            c = self._c[i]
            if not c:
                continue
            s = str(c)
            if self._ring._symbolic and not (i and (" + " in s or " - " in s)):
                # (a coefficient 1.00000000000000*x prints as x, as Sage)
                m = _re.match(r"(-?)1\.0+\*", s)
                s = s if m is None else m[1] + s[m.end():]
            if i:
                v = self.variable_name() + ("^%d" % i if i > 1 else "")
                if "O(" in s or "^-" in s or "|-->" in s:  # (a series, a p-adic number, or a function)
                    s = "(" + s + ")*" + v
                elif c == 1 or (s.startswith("-") and c == -1):
                    s = ("-" if s.startswith("-") else "") + v
                else:
                    if " + " in s or " - " in s:
                        s = "(" + s + ")"
                    s += "*" + v
            if parts:
                s = " - " + s[1:] if s.startswith("-") else " + " + s
            parts.append(s)
        return "".join(parts) or "0"

    def _pair(self, other, op="+", numerator=False):
        """_paired, and for polynomials and fractions that no rule there has a ring for, _ordered_meet (not when self is
        the numerator of a fraction) and _by_names.

        EXAMPLES::

            sage: t = QQ['s']['x'].gen(); z = QQ['s','x']['y','z'].gen(1); t - 1/(z + 1), (z + z)/t, t*z/t == z
            ((x*z + (x - 1))/(z + 1), 2*z/x, True)
            sage: f = 1/QQ['z,x']['y'].gen(); w = AA['z,w']['y'].gen(); w - f
            (y^2 - 1)/y
            sage: y = ZZ['x']['y'].gen(); f = 1/RR['x'].gen() + 1/y; y*f, y*f == f*y, y/f
            ((y^2 + x*y)/(x*y), True, x*y^2/(y + x))
            sage: Y = RR['y'].gen(); x = y.parent()('x'); x*y + 1/Y, x*y*(1/Y), 1/Y - x
            ((x*y^2 + 1.00000000000000)/y, x*y/y, (-x*y + 1.00000000000000)/y)
            sage: RR['x','y']['z'].gen()/(1/QQ['x','w']['y'].gen())  # (over RR(x, w, y))
            y*z
        """
        if op in ("+", "-", "*", "/") and _frac._is_fraction_(other):
            t = _frac._real_meet(self, other)
            if t:
                return t
        if type(other) is _frac.FractionFieldElement and _frac._apart(self, other._num):
            t = _frac._pair(other, self, op, True)  # (by the names of the variables)
            if t[1] is None:
                raise TypeError("no common parent of %r and %r" % (self._ring, other.parent()))
            return t[1], t[0]
        try:
            t = self._paired(other, op)
        except (TypeError, ValueError):
            t = None if numerator else _multi._frac_more()._ordered_meet(self, other, op == "==")
            t = t or _frac._met(self, other, op)
            if t is None and not numerator and _frac._is_fraction_(other):
                t = _frac._rounded_names(self, other, op)
            if t is None and op != "==" and type(other) is _frac.FractionFieldElement and getattr(other._num.parent(), "_name", None) == self._ring._name:
                t = _frac._pair(other, self, op, True)[::-1]  # (as with the fraction on the left)
                if t[0] is None:
                    raise
            if t is None:
                raise
            return t
        if t[0] is not self and getattr(t[0], "_ring", None) is not self._ring and _multi._twice(t[0]):
            t = _frac._met(self, other, op) or t
        return t

    def _paired(self, other, op="+"):
        """Choose the common parent before converting either operand.

        Explicit univariate conversion can rename generators. Arithmetic
        requires compatible variables and a common coefficient domain.

        EXAMPLES::

            sage: f = 1/QQ['x']['y'].gen() + RealField(100)['y,z'].gen(1); g = f*RR(1/3); g, 3*g == f, 3*(f*CC(1/3)) == f
            (0.333333333333333*z + 0.333333333333333/y, True, True)
            sage: 1/Frac(RealField(100)['x'])['y'].gen()*RR(1/3)
            0.333333333333333/y
        """
        if other is None or isinstance(other, (str, bytes, dict, set, frozenset)):
            # (the ring reads '2', and None as 0, when asked; no operand becomes a number)
            raise TypeError("unsupported operand type(s): %s and %s" % (type(self).__name__.lstrip("_"), type(other).__name__))
        R = self._ring
        if _parents.in_no_ring(other) or other is None or isinstance(other, (str, bytes, list, tuple, dict)):
            # (R converts these: x + 'x' was 2*x)
            raise TypeError("no arithmetic of %r with %r" % (R, other))
        if _is_series(other):
            import _sage_series_poly
            if not _sage_series_poly.meets(self, other):
                raise TypeError("no arithmetic of %r with %r" % (R, other))
            return _sage_series_poly.pair(self, other, op)
        if type(getattr(other, "_num", None)).__name__ == "_SeriesPolynomial":
            import _sage_series_poly
            return _sage_series_poly.fractions(self, other, op)
        if type(other).__name__ == "Expression" and R.characteristic():
            raise TypeError("no common parent of %r and the symbolic %s" % (R, other))
        if isinstance(other, _frac.QuotientElement) and other.parent()._R == R:
            return other.parent()(self), other
        if isinstance(other, _frac.FractionFieldElement) and other.parent().ring() == R:
            return other.parent()(self), other
        if isinstance(other, _TowerPolynomial):
            S = other.parent()
            if S == R:
                return self, other
            if R._name != S._name or R._symbolic or S._symbolic:
                raise TypeError("incompatible polynomial variables")
            a, b = R._inner.base_ring(), S._inner.base_ring()
            A = R._inner
            if A.variable_names() != S._inner.variable_names():
                # (y of QQ['x']['y'] and of QQ['x,z']['y']: one coefficient ring is in the other)
                if _multi._coerces_into(A, S._inner):
                    A = S._inner
                elif not _multi._coerces_into(S._inner, A):
                    raise TypeError("incompatible coefficient variables")
            elif a != b:
                try:
                    C = _multi._common_base(a, b)
                except NotImplementedError:
                    C = None
                if C is None:
                    raise TypeError("incompatible coefficient rings")
                A = A if C == a else S._inner if C == b else A.change_ring(C)
            R = ring(A.fraction_field() if R._field or S._field else A, R._name)
        elif not R._symbolic:
            A = R._inner
            if type(other) is int:
                return self, R(other)
            if getattr(other, "_ring", None) is A and not R._field and R._name not in A.variable_names():
                return self, _TowerPolynomial(R, [other])
            P = None if type(other) is int else _multi._number_parent(other)
            if type(other).__name__ == "RealIntervalElement" and op != "//" and _multi._ring_kind(A.base_ring()) in ("real", "complex"):
                raise TypeError("no arithmetic of %r with %r" % (R, other.parent()))  # (R(other) is the middle of the interval)
            if _multi._ring_kind(P) in ("real", "complex") and op == "//" and P is not None:
                pass  # (the quotient is in this ring, as in Sage: x//0.1 is 10*x)
            elif _multi._ring_kind(P) in ("real", "complex", "mod", "ff") and op != "==":
                # (over the number's field: x/3 + 1.0 is 0.333333333333333*x + 1.00000000000000)
                try:
                    C = _multi._common_base(A.base_ring(), P)
                except NotImplementedError:
                    C = A.base_ring()
                if C is None:
                    raise TypeError("no common parent of %r and %r" % (R, P))
                C = _multi._float_base(A.base_ring(), P, C, tuple(A.variable_names()))
                if C != A.base_ring():
                    B = A.change_ring(C)
                    R = ring(B.fraction_field() if R._field else B, R._name)
                return R(self), R(other)
            if (isinstance(other, (_frac.FractionFieldElement, _multi.MFraction, _multi.MPolynomial)) or _multi._univariate_ring(other) is not None) and (
                    other.parent().ring() if _multi._is_fraction(other) else other.parent()) != A:
                return _multi._frac_more()._tower_meet(self, other)
            from _sage_ff import IntegerMod, FiniteFieldElement, Polynomial_ff
            rational = isinstance(other, _poly._F) or type(other) is _poly._sa().Rational
            if isinstance(other, (_poly.Polynomial, Polynomial_ff, _multi.MPolynomial)):
                base = other.base_ring()
            elif isinstance(other, (IntegerMod, FiniteFieldElement)):
                base = other.parent()
            else:
                base = _poly.QQ if rational else _poly.ZZ
            if base is not _poly.ZZ and base.characteristic() != R.characteristic():
                raise TypeError("incompatible characteristics")
            if isinstance(other, _multi.MPolynomial) and other.parent() != A:
                F = other.parent()
                if R._name in F.variable_names():
                    if A.base_ring() != F.base_ring() and A.base_ring() is not _poly.ZZ:
                        raise TypeError("incompatible coefficient rings")
                    return F(self), other
            if isinstance(other, (_frac.FractionFieldElement, _multi.MFraction)):
                if other.parent().ring() != A:
                    raise TypeError("incompatible fraction field")
                R = ring(other.parent(), R._name)
            elif not R._field and A.base_ring() is _poly.ZZ and base is _poly.QQ:
                R = ring(A.change_ring(_poly.QQ), R._name)
        if (not R._symbolic and not isinstance(other, _TowerPolynomial) and hasattr(other, "variable_name") and hasattr(other, "list")
                and other.variable_name() != R._name and not _multi._coerces_into(other.parent(), R._inner)):
            # (converting is explicit: R(z) gives z's coefficients to R)
            raise TypeError("incompatible polynomial variable")
        return R(self), R(other)

    def _series_pair(self, s, op="/"):
        """self and the series s, to be divided (s by self for the operator \\), in their common parent."""
        import _sage_series_poly
        if not self._ring._symbolic:
            t = _sage_series_poly.pair(self, s, op) if _sage_series_poly.meets(self, s) else self._ring._beside(self, s, "/")
            if t is not None:
                return t
        raise TypeError("no arithmetic of %r with %r" % (self._ring, s))

    def _clear_denominators(self):
        """Return a polynomial with integral coefficients and its multiplier."""
        R = self._ring
        den = R._inner(1)
        if R._field:
            for c in self:
                d = c.denominator()
                if d != 1:
                    den = den.lcm(d) if hasattr(den, "lcm") else den * (d // den.gcd(d))  # (nested ones have a gcd)
        return (self if den == 1 else self * den), den

    def denominator(self):
        """The least common multiple of the coefficients' denominators, 1 if they are polynomials.

        EXAMPLES::

            sage: X = QQ['s']['x,y'].gen(); z = QQ['s,x,y,z'].gen(3); f = (1/X + z)*z + 1/(X + 1); f.denominator(), f.numerator()
            (x^2 + x, (x^2 + x)*z^2 + (x + 1)*z + x)
            sage: y = Frac(ZZ['x'])['y'].gen(); h = y/(2*ZZ['x'].gen()) + 1/3; h.denominator(), h.numerator(), y.denominator()
            (6*x, 3*y + 2*x, 1)
        """
        return self._clear_denominators()[1]

    def numerator(self):
        """The polynomial times its denominator, in the same ring.

        EXAMPLES::

            sage: y = QQ['x']['y'].gen(); (y/2 + 1).numerator(), (y/QQ['x'].gen() + 1).numerator()
            (1/2*y + 1, y + x)
        """
        return self._clear_denominators()[0]

    def _flat_value(self):
        F = self._ring._flat_ring()
        f, d = self._clear_denominators()
        return F(f) if d == 1 else F.fraction_field()(F(f), F(d))

    def __hash__(self):
        R = self._ring
        if self.is_constant():
            return hash(self[0])
        if not R._symbolic and R._name not in R._inner.variable_names():
            return hash(self._flat_value())
        return _poly.poly_hash({((R._name, i),) if i else (): c for i, c in self.dict().items()})

    def _order(self, other, op):
        return _parents.polynomial_order(self, other, op)

    __lt__, __le__, __gt__, __ge__ = _parents.order_methods()

    def __eq__(self, other):
        if _parents.in_no_ring(other):
            return NotImplemented
        if other is None:
            return False
        if type(other).__name__ == "Expression" and not self._ring._symbolic and not self._ring.characteristic() or (
                type(other) is _TowerPolynomial and self._ring._symbolic != other._ring._symbolic):
            return self._order(other, _parents._op.eq)
        if self._ring._symbolic and _parents._is_a(other, _parents._POLYNOMIALS) and (
                not isinstance(other, _TowerPolynomial) or other._ring is self._ring):
            return self._order(other, _parents._op.eq)
        if _several(other):
            return NotImplemented if hasattr(other, "nrows") else False
        if _is_series(other):
            import _sage_series_poly
            R = self._ring
            if R._symbolic:
                return False
            if type(other._R._base).__name__ == "_FractionField" and _over_series(self, other):
                return other == self  # (the common ring decides, as on the other side: _sage_series._defers)
            if _over_series(self, other):
                # (a coefficient of the series, or in its variable: the series decides, as for + and *)
                return NotImplemented
            if _sage_series_poly.meets(self, other):
                try:
                    a, b = _sage_series_poly.pair(self, other, "==")
                except (TypeError, ValueError, ArithmeticError):
                    return False
                return a == b
            b = R._series_value(other, "==")
            if b is None:
                try:
                    b = R._beside(self, other)
                except (TypeError, ValueError):
                    return False
                return False if b is None else b[0] == b[1]
            if other._R._laurent:
                return False
            return self._c == b._c if other._prec is None else _agree(self, b, other)
        if isinstance(other, (str, bytes)):
            return False  # (no number, though the ring reads '2')
        if self._ring._symbolic and isinstance(other, _multi.MFraction):
            return _multi._frac_more()._symbolic_compared(other, self, True)
        try:
            if not self._ring._symbolic and isinstance(other, _multi.MFraction) and other.parent().ring() != self._ring._inner:
                v = self._flat_value()
                # (a zero is the other's zero where the two have a ring: _parents.left_of_several)
                return (other == v if not v else v == other) or _frac._cancels(self, other)
            if isinstance(other, _frac.FractionFieldElement) and isinstance(other.numerator(), _TowerPolynomial):
                return other == self
            # (the rules for == are those of two polynomials; a number is compared where it is added: 2 of QQ['s']['x'] and CC(2))
            a, b = self._pair(other, "==" if _parents._is_a(other, _parents._OF_POLYNOMIALS) else "+")
            if type(a) is not _TowerPolynomial:
                return a == b
            return a._c == b._c
        except (TypeError, ValueError):
            return False

    def __ne__(self, other):
        if type(other).__name__ == "Expression" and not self._ring._symbolic and not self._ring.characteristic():
            return self._order(other, _parents._op.ne)
        if self._ring._symbolic and _parents._is_a(other, _parents._POLYNOMIALS) and (
                not isinstance(other, _TowerPolynomial) or other._ring is self._ring):
            return self._order(other, _parents._op.ne)
        if self._ring._symbolic and isinstance(other, _multi.MFraction):
            return _multi._frac_more()._symbolic_compared(other, self, True, True)
        return not self == other

    def __neg__(self):
        return type(self)(self._ring, [-c for c in self._c])

    def __pos__(self):
        return self

    def __add__(self, other):
        """The sum; a vector or a matrix is no polynomial (it was read as a
        list of coefficients).

        EXAMPLES::

            sage: t = SR['t'].gen(); t + 1, t + SR.var('x')
            (t + 1, t + x)
            sage: t*vector([1, 2]), vector([t, t + 1])*t == vector([t^2, t^2 + t])
            ((t, 2*t), True)
        """
        if _over_series(self, other) or _several(other):
            return NotImplemented
        r = _with_series(operator.add, self, other)
        if r is not None:
            return r
        a, b = self._pair(other)
        if type(a) is not _TowerPolynomial:
            return a + b
        return _TowerPolynomial(a._ring, [a[i] + b[i] for i in range(max(len(a._c), len(b._c)))])

    __radd__ = __add__

    def __sub__(self, other):
        return NotImplemented if _several(other) else self + (-other)

    def __rsub__(self, other):
        return NotImplemented if _several(other) else (-self) + other

    def __mul__(self, other):
        if _over_series(self, other) or _several(other):
            return NotImplemented
        r = _with_series(operator.mul, self, other)
        if r is not None:
            return r
        a, b = self._pair(other, "*")
        if type(a) is not _TowerPolynomial:
            return a * b
        if not a or not b:
            return a._ring(0)
        n = len(a._c) + len(b._c) - 1
        _admit(n, "Multiplying polynomials")
        cs = [a.base_ring()(0)] * n
        terms = b.dict()
        for i, x in a.dict().items():
            for j, y in terms.items():
                cs[i+j] += x * y
        return _TowerPolynomial(a._ring, cs)

    __rmul__ = __mul__

    def __pow__(self, n):
        n = operator.index(n)
        if n < 0:
            return self._ring(1) / (self ** -n)
        _admit(n * (len(self._c) - 1) + 1, "Raising a polynomial to a power")
        r, b = self._ring(1), self
        while n:
            if n & 1:
                r *= b
            n >>= 1
            if n:
                b *= b
        return r

    def subs(self, *args, **kwds):
        """Substitute for the generator, and by keyword for the variables of the coefficients.

        EXAMPLES::

            sage: A = QQ['z']; z = A.gen(); t = A['t'].gen(); f = 4*z*t^3 + 5
            sage: f.subs(z=2), f.subs({t: 2}), f.subs(2, z=1), f.subs(z=t)
            (8*t^3 + 5, 32*z + 5, 37, 4*t^4 + 5)
            sage: f(0*t), f(0*t, z=1), f(None) is f, f(None, z=1), f(t=None, z=1), f.subs({t: None}, z=1)
            (5, 5, True, 4*t^3 + 5, 4*t^3 + 5, 4*t^3 + 5)
        """
        return _poly._univariate_subs(self, args, kwds, strict=True)

    substitute = subs

    def __call__(self, *args, **kwds):
        if len(args) > 1:
            return _poly._call_inner(self, args, kwds)
        # (None is no value, as in Sage: f(None, z=1) is f with z = 1)
        args = () if args and args[0] is None else args
        kwds = {k: v for k, v in kwds.items() if v is not None or k != self.variable_name()}
        if not args and (not kwds or not self and self.variable_name() not in kwds):
            return self
        if args and type(args[0]) in (list, tuple) and len(args[0]) == 1:
            args = tuple(args[0])
        symbolic = self._ring._symbolic or self._ring._field and getattr(self._ring._inner, "_symbolic", False)
        if args and self.variable_name() in kwds:
            raise TypeError("unsupported mix of keyword and positional arguments")
        if symbolic and kwds:
            # (SR would take the variables of the polynomial for symbols)
            if any(isinstance(v, _TowerPolynomial) and len(v._c) > 1 for k, v in kwds.items() if k != self.variable_name()):
                raise TypeError("a polynomial cannot replace a symbol of the coefficients")
        if args:
            x = args[0]
        else:
            if not symbolic and self.variable_name() not in kwds and any(type(v).__name__ == "Expression" for v in kwds.values()):
                from _sage_expr import SR_parent
                x = SR_parent.var(self.variable_name())
            else:
                x = kwds.pop(self.variable_name(), self._ring.gen())
        value = None
        for c in reversed(self._c or [self.base_ring()(0)]):
            c = c(**kwds) if kwds else c
            if symbolic and isinstance(x, _TowerPolynomial) and type(c).__name__ == "Expression":
                c = x.base_ring()(c)
            value = c if value is None else value * x + c
        # (a constant is in the common parent too, its x^0 the identity at a matrix)
        return value if len(self._c) > 1 or symbolic and not isinstance(x, _TowerPolynomial) and not hasattr(x, "nrows") else value * x ** 0

    def change_ring(self, R):
        """The polynomial with its coefficients converted to the ring R.

        EXAMPLES::

            sage: y = QQ['x']['y'].gen(); (2*y + 1).change_ring(GF(3)), y.change_ring(ZZ['t']).base_ring(), (y/2).change_ring(RR)
            (2*y + 1, Univariate Polynomial Ring in t over Integer Ring, 0.500000000000000*y)
        """
        c = self._c
        if _multi._ring_kind(R) in ("real", "complex"):
            # (a constant coefficient as a number)
            number = lambda a: (a if hasattr(a, "_den") and not a._den.is_constant() else number(a._num) / number(a._den) if hasattr(a, "_den")
                                else a.constant_coefficient() if hasattr(a, "constant_coefficient") and a.is_constant() else a)
            c = [number(a) for a in c]
        return _poly._sa().PolynomialRing(R, self._ring._name, _internal=True)([R(a) for a in c])

    def derivative(self, *args):
        """Differentiate with respect to the outer generator by default.

        EXAMPLES::

            sage: A = QQ['s']; s = A.gen(); t = A['t'].gen()
            sage: f = (t + s)^2 + t; f, f.derivative()
            (t^2 + (2*s + 1)*t + s^2, 2*t + 2*s + 1)
            sage: f[0].parent() is A
            True
            sage: (t^3).derivative(1, 1)
            6*t
        """
        f = self
        steps = []
        variable = False
        for a in args or (None,):
            if isinstance(a, int):
                if a < 0:
                    raise ValueError("derivative counts must be nonnegative")
                if variable:
                    steps[-1][1] = a
                else:
                    steps.append([None, a])
                variable = False
            else:
                steps.append([a, 1])
                variable = True
        for v, count in steps:
            for _ in range(count):
                if not f:
                    return f
                if v is None or self._ring.gen() == v:
                    cs = [f._c[i] * i for i in range(1, len(f._c))]
                else:
                    cs = [c.derivative(v) for c in f._c]
                f = type(self)(self._ring, cs)
        return f

    diff = derivative

    def _divide(self, a, b):
        if self._ring._field or self._ring._symbolic:
            return a / b
        if b == 1:
            return a
        if type(a).__name__ == "PolynomialInexact":
            q, r = a._quo_rem(b)
        elif not hasattr(a, "quo_rem"):
            raise NotImplementedError("exact division over %r" % self.base_ring())
        else:
            q, r = a.quo_rem(b)
        if r:
            if self._ring.characteristic():
                raise ValueError("not integral")
            raise ArithmeticError("inexact polynomial division")
        return q

    def quo_rem(self, other):
        a, b = self._pair(other)
        if a is not self:
            return a.quo_rem(b)
        if not b:
            raise ZeroDivisionError("polynomial division by zero")
        r = self.list()
        n = len(b._c)
        q = [self.base_ring()(0)] * (len(r) - n + 1)
        for i in reversed(range(len(q))):
            q[i] = self._divide(r.pop(), b._c[-1])
            for j in range(n - 1):
                r[i+j] -= q[i] * b._c[j]
        return _TowerPolynomial(self._ring, q), _TowerPolynomial(self._ring, r)

    def reverse(self, degree=None):
        """The coefficients in reverse, up to the given degree.

        EXAMPLES::

            sage: a, b, c = QQ['a,b,c'].gens(); f = (a*c^2 + b*c + 1).polynomial(c)
            sage: f.reverse(), f.reverse(degree=3)
            (c^2 + b*c + a, c^3 + b*c^2 + a*c)
        """
        n = len(self._c)
        if degree is not None:
            if degree < 0 or degree != int(degree):
                raise ValueError("degree argument must be a nonnegative integer, got %s" % degree)
            n = _poly._degree_index(degree) + 1
        _poly._admit_terms(n, "Reversing a polynomial")
        return self._ring([self[i] for i in reversed(range(n))])

    def valuation(self, p=None):
        """The exponent of the lowest term; with a polynomial p of this ring, the largest k with p^k dividing self.

        EXAMPLES::

            sage: s = QQ['s'].gen(); x = QQ['s']['x'].gen(); (x^2*(x + s)^3).valuation(x + s), (x^2*(x + s)).valuation(x), x.valuation(x + s)
            (3, 2, 0)
        """
        from _sage_polyops import _valuation

        def quotient(g, h):
            try:
                q, r = g.quo_rem(h)
            except ArithmeticError:
                return None
            return None if r else q
        return _valuation(self, p, "division by zero polynomial", quotient)

    def is_unit(self):
        """Whether the polynomial is a unit: a constant that is one in the
        coefficients.

        EXAMPLES::

            sage: T = QQ['s']['t']; T(2).is_unit(), T(QQ['s'].gen()).is_unit(), T.gen().is_unit()
            (True, False, False)
        """
        if not self or not self.is_constant():
            return False
        c = self[0]
        if self._ring._field or self._ring._symbolic:
            return True
        return c.degree() == 0 and (self._ring._inner.base_ring() is not _poly.ZZ or c == 1 or c == -1)

    def __mod__(self, other):
        return self.quo_rem(other)[1]

    def __floordiv__(self, other):
        """The quotient of the division with remainder, in this ring; by a fraction where that is a number or in this ring.

        EXAMPLES::

            sage: y = QQ['x']['y'].gen(); (y^2 + 1)//(1/2 + 1/y.parent()(4)), y//(0.5 + 1/y.parent()(4)), (y^2 + y)//y
            (4/3*y^2 + 4/3, 4/3*y, y + 1)
            sage: y//(0.5 + 1/y)
            Traceback (most recent call last):
            ...
            TypeError: the quotient by a fraction that is no number is not in Univariate Polynomial Ring in y over Univariate Polynomial Ring in x over Rational Field
        """
        if isinstance(other, _frac.FractionFieldElement) and _frac._tower(other):
            try:
                c = _parents._constant_number(other)
            except TypeError:
                c = None
            if c is not None or other.parent().ring() == self._ring:
                other = self._ring(other if c is None else c)  # (a polynomial, as Sage)
        if isinstance(other, str):
            try:
                other = self.base_ring()(other)  # (as Sage: x//'2' is 1/2*x)
            except (NameError, SyntaxError):
                raise TypeError("no conversion of %r to %r" % (other, self.base_ring())) from None
            if not other:
                raise TypeError("no quotient by a text that is 0")  # (sage-tests/test_poly_operands_none.deviations.md)
        a, b = self._pair(other, "//")
        if _frac._is_fraction_(a):
            raise TypeError("the quotient by a fraction that is no number is not in %r" % (self._ring,))
        return a.quo_rem(b)[0]

    def __divmod__(self, other):
        """
        EXAMPLES::

            sage: s = QQ['s'].gen(); x = Frac(QQ['s'])['x'].gen(); divmod(x^2 + 1, s*x + 1), divmod(x, 2), divmod(3, x)
            ((1/s*x - 1/s^2, (s^2 + 1)/s^2), (1/2*x, 0), (0, 3))
        """
        return self.quo_rem(other)

    def __rdivmod__(self, other):
        b, a = self._pair(other)
        return a.quo_rem(b)

    def __truediv__(self, other):
        if _over_series(self, other):
            return NotImplemented
        if _is_series(other):
            import _sage_series_poly
            if not _sage_series_poly.meets(self, other):
                a, b = self._series_pair(other)
                return a / b
            return _sage_series_poly.pair(self, other, "/")[0] / other
        a, b = self._pair(other)
        if type(a) is not _TowerPolynomial:
            return a / b
        R = a._ring
        if not R._symbolic and not R._field and _multi._ring_kind(R._inner.base_ring()) in ("real", "complex") and not (
                _apart(other) or isinstance(other, _TowerPolynomial)) and b.is_constant():
            c = b[0].constant_coefficient() if b else 0
            if b and b[0].degree() == 0:
                if not c:
                    raise ZeroDivisionError("division by zero")
                if _over_exact(self) or isinstance(R._inner, _multi.MPolynomialRing_):
                    return a * (1 / c)
                try:
                    R = ring(R._base.fraction_field(), R._name)
                except NotImplementedError:
                    return a * (1 / c)  # (no fractions of RDF[x] here)
                return R([v / c for v in R(a)])  # (y/3 of RR[x][y] is over the fraction field of RR[x], as Sage)
        if isinstance(other, _TowerPolynomial) or not b.is_constant():
            return R.fraction_field()(a, b)
        if not (R._field or R._symbolic) and not (
                isinstance(R._inner, _multi.MPolynomialRing_) and R._inner.base_ring().is_field() and b[0].is_constant() and not hasattr(other, "variable_name")):
            R = ring(R._base.fraction_field(), R._name)
        d = R.base_ring()(b[0])
        if not d:
            raise ZeroDivisionError("division by zero")
        return R([c / d for c in R(a)])

    def __rtruediv__(self, other):
        a, b = self._series_pair(other, "\\") if _is_series(other) else self._pair(other)
        if type(a) is _TowerPolynomial and _apart(other) and not a._ring._symbolic and _multi._ring_kind(a._ring._inner.base_ring()) in ("real", "complex"):
            return a._ring.fraction_field()(b, a)
        if isinstance(b, _multi.MPolynomial) and b._ring is getattr(a, "_ring", None):
            return b._ring.fraction_field()(b, a)  # (by a polynomial, also a constant one: y/x for y in QQ[y, z] and x in QQ[x][y])
        return b / a

    def monic(self):
        """The polynomial divided by its leading coefficient.

        EXAMPLES::

            sage: y = QQ['x']['y'].gen(); y.monic().parent() is y.parent(), (2*y + 1).monic()
            (True, y + 1/2)
        """
        c = self.leading_coefficient()
        return self if c == 1 else self / c

    def gcd(self, other):
        """Monic Euclidean gcd over a fraction field or SR.

        EXAMPLES::

            sage: K = Frac(QQ['r']); r = K.gen(); w = K['w'].gen()
            sage: (w^2 - 1/r^2).gcd(w + 1/r)
            w + 1/r
        """
        a, b = self._pair(other)
        if type(a) is not _TowerPolynomial:
            return a.gcd(b)
        if not (a._ring._field or a._ring._symbolic):
            F = a._ring._flat_ring()
            return a._ring(F(a).gcd(F(b)))
        while b:
            a, b = b, a % b
        return a.monic() if a else a

    def resultant(self, other):
        a, b = self._pair(other)
        if a is not self:
            return a.resultant(b)
        if not self or not b:
            if not self and not b or self._ring._field or isinstance(self._ring._inner, _multi.MPolynomialRing_):
                return self.base_ring()(0)
            raise ValueError("The Sylvester matrix is not defined for zero polynomials")
        return _multi._sylvester(self._c[::-1], b._c[::-1], self.base_ring(), self._divide)

    def __invert__(self):
        """1/self, in the field of fractions.

        EXAMPLES::

            sage: y = QQ['x']['y'].gen(); ~y, ~(y + 1)
            (1/y, 1/(y + 1))
        """
        return self.parent().fraction_field()(1) / self

    def nth_root(self, n):
        """The n-th root, a ValueError where there is none.  Its lowest
        coefficient is 1 when self's is, else the root that the ring of coefficients gives.

        EXAMPLES::

            sage: R.<x> = QQ['t'][]; t = QQ['t'].gen(); ((x - t)^2).nth_root(2), ((2*t*x + 1)^3).nth_root(3)
            (-x + t, 2*t*x + 1)
        """
        import _sage_nthroot
        return _sage_nthroot.dense_root(self, n)

    def radical(self):
        """The product of the distinct irreducible factors, with the leading
        coefficient over a field of characteristic 0.

        EXAMPLES::

            sage: R.<x> = Frac(QQ['t'])[]; t = QQ['t'].gen(); (t*x^2*(x + 1/t)^3).radical()
            t*x^2 + x
        """
        import _sage_nthroot
        return _sage_nthroot.dense_radical(self)

    def discriminant(self):
        """Signed resultant with the derivative, divided by the leading coefficient.

        EXAMPLES::

            sage: A = ZZ['a']; a = A.gen(); t = A['t'].gen()
            sage: (a*t^2 + t + 2).discriminant()
            -8*a + 1
        """
        n = self.degree()
        g = self.derivative()
        # The derivative may drop degree in positive characteristic.
        if not self or (not n and self._ring._field):
            return self.base_ring()(0)
        if not g and self._ring._field and not isinstance(self._ring._inner, _multi.MPolynomialRing_):
            raise ValueError("the discriminant of a polynomial with derivative zero")
        d = self.resultant(g)
        if g.degree() == n - 1:
            d = self._divide(d, self.leading_coefficient())
        else:
            d *= self.leading_coefficient() ** (n - 2 - g.degree())
        return -d if n % 4 in (2, 3) else d

    def _flatten(self, target):
        if self._ring._symbolic:
            raise TypeError("cannot flatten symbolic coefficients")
        A = self._ring._inner
        names = A.variable_names() + (self.variable_name(),)
        if len(set(names)) != len(names):
            raise ValueError("flattening needs distinct variable names")
        positions = [names.index(v) if v in names else None for v in target.variable_names()]
        missing = [j for j, v in enumerate(names) if v not in target.variable_names()]
        terms = {}
        for i, c in self.dict().items():
            if self._ring._field:
                if c.denominator() != 1:
                    raise TypeError("fraction must have unit denominator")
                c = c.numerator()
            coeffs = c.dict().items() if isinstance(c, _multi.MPolynomial) else enumerate(c)
            for e, a in coeffs:
                if not a:
                    continue
                powers = (e if isinstance(e, tuple) else (e,)) + (i,)
                if any(powers[j] for j in missing):
                    raise TypeError("cannot convert polynomial into %r" % (target,))
                _multi._admit_conversion(len(terms) + 1, target, len(powers) - 1)
                terms[tuple(0 if j is None else powers[j] for j in positions)] = a
        return target(terms)

    def is_irreducible(self):
        """Test irreducibility over the coefficient field by factoring.

        EXAMPLES::

            sage: K = Frac(QQ['a']); u = K['u'].gen()
            sage: (u^2 - K.gen()).is_irreducible()
            True
        """
        if self.is_constant():
            if self._ring._field or not self:
                return False
            return self[0].is_irreducible()
        factors = self.factor()
        return len(factors) == 1 and factors[0][1] == 1

    def factor(self, proof=None):
        """Gauss's lemma: clear denominators and factor in all variables.
        Over a univariate function field the factors are made monic.
        With several parameters retain primitive factors instead.

        EXAMPLES::

            sage: A = QQ['m']; m = A.gen(); n = A['n'].gen()
            sage: ((n + m)^2 * (n + 3)).factor()
            (n + 3) * (n + m)^2
        """
        R = self._ring
        if R._symbolic:
            raise NotImplementedError("Cannot factor polynomials over the symbolic ring. Substitute exact values and change the coefficient ring first.")
        A = R._inner
        if not self:
            raise ArithmeticError("factorization of 0 is not defined")
        if self.is_constant() and (R._field or A.base_ring() is not _poly.ZZ):
            return _Factorization([], self[0])
        flat = R._flat_ring()
        f, den = self._clear_denominators()
        from _sage_nfpoly import is_number_field
        if is_number_field(A.base_ring()):
            # Rational coefficients can be factored over QQ. Only linear
            # factors are certified irreducible after extending scalars.
            Q = flat.change_ring(_poly.QQ)
            factors = f._flatten(Q).factor(proof=proof)
            if any(h.total_degree() != 1 for h, e in factors):
                raise NotImplementedError("nonlinear factors over a number field")
        else:
            factors = f._flatten(flat).factor(proof=proof)
        # For towers over a field's polynomial ring the factorization
        # keeps its flat unit, so its product also belongs to that ring.
        primitive = R._field and isinstance(A, _multi.MPolynomialRing_)
        if primitive:
            unit = R(R._base(factors.unit(), den))
        elif R._field:
            unit = R(self.leading_coefficient())
        elif A.base_ring() is _poly.ZZ:
            unit = _poly.ZZ(factors.unit())
        else:
            unit = flat(factors.unit())
        items = []
        for factor, e in factors:
            h = R(factor)
            if R._field:
                if h.is_constant():
                    if primitive:
                        unit *= h ** e
                    continue
                if not primitive:
                    h = h.monic()
            items.append((h, e))

        def order(pair):
            h, e = pair
            key = (h.degree(), e)
            if type(A) is _poly.PolynomialRing_:
                def coeff(c):
                    if R._field:
                        n, d = c.numerator(), c.denominator()
                        return (n.degree() - d.degree(), n.list()[::-1], d.list()[::-1])
                    return (c.degree(), c.list()[::-1])
                return key + (tuple(coeff(c) for c in reversed(h._c)),)
            return key
        items.sort(key=order)
        return _Factorization(items, unit)

    def roots(self, ring=None, multiplicities=True):
        """Linear and quadratic roots over SR, negative radical first.

        EXAMPLES::

            sage: r = PolynomialRing(SR, 'r').gen()
            sage: (r^2 + 3*r).roots(multiplicities=False)
            [-3, 0]
        """
        if not self._ring._symbolic or (ring is not None and ring is not self.base_ring()):
            raise NotImplementedError("roots over this coefficient ring")
        if self.is_constant():
            return []
        if self.degree() == 1:
            roots = [(-self[0] / self[1], 1)]
        elif self.degree() == 2:
            c, b, a = self
            d = b*b - 4*a*c
            if not d:
                roots = [(-b / (2*a), 2)]
            elif not c and not b.is_numeric():
                roots = [(-b / a, 1), (c, 1)]
            else:
                s = d.sqrt()
                roots = [((-b - s) / (2*a), 1), ((-b + s) / (2*a), 1)]
        else:
            raise NotImplementedError("symbolic roots above degree two")
        return roots if multiplicities else [x for x, e in roots]


class _Factorization(_FactorizationOrder, list):
    def __init__(self, items, unit):
        super().__init__(items)
        self._unit = unit

    def unit(self):
        return self._unit

    def value(self):
        f = self._unit
        for h, e in self:
            f *= h ** e
        return f

    prod = expand = value

    def __repr__(self):
        if not self:
            return str(self._unit)
        parts = []
        if self._unit != 1:
            parts.append("(-1)" if self._unit == -1 else "(%s)" % self._unit)
        for h, e in self:
            s = str(h)
            if (parts or len(self) > 1 or e > 1) and (" + " in s or " - " in s or s.startswith("-")):
                s = "(" + s + ")"
            parts.append(s + ("^%d" % e if e > 1 else ""))
        return " * ".join(parts)
