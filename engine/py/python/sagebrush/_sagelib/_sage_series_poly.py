"""Univariate polynomials whose coefficients are series, QQ[['x']]['y'], and
their fractions: where an element of QQ['x']['y'] and a series in x meet.
"""
import operator
import re as _re

import _parents
import _sage_frac as _frac
import _sage_poly as _poly
import _sage_series as _series
from _sage_rpoly import _admit
from _sage_tower import _Factorization, _TowerPolynomial, _several

_RINGS = {}


def ring(base, name):
    """The polynomials in name over the ring of series base (cached).

    EXAMPLES::

        sage: R = QQ[['x']]['y']; R, R is PolynomialRing(QQ[['x']], 'y'), LaurentSeriesRing(GF(7), 'x')['y']
        (Univariate Polynomial Ring in y over Power Series Ring in x over Rational Field, True, Univariate Polynomial Ring in y over Laurent Series Ring in x over Finite Field of size 7)
    """
    key = (base, name)
    if key not in _RINGS:
        _RINGS[key] = _SeriesPolynomialRing(base, name)
    return _RINGS[key]


def _series_parent(s, name):
    """The parent of s, which must be a ring of series in the variable name."""
    R = s.parent() if isinstance(s, _series.Series) else None
    if R is None or R._name != name:
        raise TypeError("no common ring of series in %s" % name)
    return R


def _join(S, g, op):
    """The ring of series where S's variable and g, the variable of a ring over
    x or a series ring's, meet (a finite field acts on QQ by * and /)."""
    try:
        return _series_parent(S.gen() + g, S._name)
    except (TypeError, NotImplementedError):
        R = g.parent()
        k, B = S._base, R.base_ring()
        if type(k).__name__.startswith("PolynomialRing_") and not isinstance(R, _series.SeriesRing_) and str(R.variable_name()) == S._name:
            # (GF(7)['z'] and the field GF(49) meet in GF(49)['z'])
            k = _parents.parent_of(k.gen() + B(1))
            if k is not S._base:
                return (_series.LaurentSeriesRing if S._laurent else _series.PowerSeriesRing)(k, S._name, S._dp)
        if op not in ("*", "/") or _poly.QQ not in (k, B):
            raise
        F = B if k is _poly.QQ else k
        if not (F.characteristic() and F.is_field()):
            raise
        laurent = S._laurent or getattr(R, "_laurent", False)
        return (_series.LaurentSeriesRing if laurent else _series.PowerSeriesRing)(F, S._name, S._dp)


def _over_field(S):
    """The Laurent series over the field of fractions of S's coefficients."""
    B = S._base
    if isinstance(B, _series.SeriesRing_):
        F = _over_field(B)
    elif not B.is_field() and not B.is_integral_domain():
        raise TypeError("%r has no field of fractions" % (B,))
    else:
        F = B if B.is_field() else B.fraction_field()
    return _series.LaurentSeriesRing(F, S._name, S._dp)


class _SeriesPolynomialRing(_poly.PolynomialRing_):
    _symbolic = _field = False

    def __hash__(self):
        return hash((self._base, self._name))

    def _latex_(self):
        return "%s[%s]" % (self._base._latex_(), _poly._latex_variable_name(self._name))

    def characteristic(self):
        return _poly._sa().Integer(self._base.characteristic())

    def is_exact(self):
        return False

    def is_integral_domain(self, proof=None):
        return _frac._base_is_domain(self._base._base, proof)

    def gen(self, i=0):
        if i != 0:
            raise IndexError("generator not defined")
        return self([0, 1])

    def __contains__(self, x):
        if x is None or isinstance(x, (str, bytes, list, tuple, dict)):
            return False
        try:
            return bool(self(x) == x)
        except (TypeError, ValueError, ArithmeticError, NotImplementedError):
            return False

    def __call__(self, x=0):
        """The coefficients of x converted, or x as a constant.

        EXAMPLES::

            sage: T = QQ['x']['y']; x, y = QQ['x'].gen(), T.gen(); R = QQ[['x']]['y']; t = QQ[['x']].gen()
            sage: R(x*y + 2), R(t), R([1, t + O(t^2)]), R('x*y + 1'), T(R(y + t)), y + t in T
            (x*y + 2, x, (x + O(x^2))*y + 1, x*y + 1, y + x, True)
            sage: R(1/y)
            Traceback (most recent call last):
            ...
            TypeError: 1/y is not an element of Univariate Polynomial Ring in y over Power Series Ring in x over Rational Field
        """
        S = self._base
        if isinstance(x, str):
            from _sage_ff import _eval_str
            return self(_eval_str(x, self._name, self.gen(), S, {S._name: S.gen()}, implied=True))
        if isinstance(x, _SeriesPolynomial) and x._ring is self:
            return x
        if isinstance(x, _frac.FractionFieldElement) and _outer(x._num, self._name):
            if x._den != 1:
                raise TypeError("%s is not an element of %r" % (x, self))
            x = x._num
        if isinstance(x, _frac.FractionFieldElement) and (_series._polynomial(x._num) or type(x._num) is _TowerPolynomial) and self._is_numerator(x):
            # (x - 1 of Frac(RR['x']) is the polynomial x - 1, and 1/x is none)
            if x._den != 1 or x.parent().characteristic() and not S.characteristic():
                if x.parent().characteristic():
                    self._constant(x)  # (residues may have an error of their own)
                raise TypeError("%s is not an element of %r" % (x, self))
            x = x._num
        if type(x).__name__ == "MPolynomial":
            x = _nested(x, S._name, self._name)
        if isinstance(x, _TowerPolynomial):
            x = x.list()
        elif isinstance(x, dict):
            x = _poly._dict_coeffs(S, x)
        elif _series._polynomial(x) and _series._ring_coerces(x.parent(), S._base):
            pass  # (x of QQ['x'] over RR['x'][['t']]: a coefficient of the coefficients)
        elif (isinstance(x, _series.Series) or _series._polynomial(x) or hasattr(x, "variable_name") and hasattr(x, "list")) and x.parent() is not S and not self._is_coefficient(x):
            # (as Sage: another ring's polynomial or power series gives its coefficients, whatever its variable;
            # the list of a Laurent series says nothing of its powers)
            if getattr(x.parent(), "_laurent", False):
                if x._v == 0 and len(x._c) == 1 and S._laurent or not any(x._c):
                    return self(x._c)
                if not S._laurent:
                    raise TypeError("unable to convert %r to an element of %r" % (x, self))
                return self._constant(x)
            x = x.list()
        if isinstance(x, (list, tuple)):
            _admit(len(x), "Converting coefficients to a polynomial")
            return _SeriesPolynomial(self, [self._coefficient(c) for c in x])
        return self._constant(x)

    def _is_numerator(self, x):
        """Whether the fraction x of polynomials converts as its numerator, by the coefficients: it does
        not lie in the coefficients of the series, nor its variable with its numbers.

        rewritten from public sources: printed answers of Sage 10.10.

        EXAMPLES::

            sage: x = Frac(RR['x']).gen(); RR[['t']]['u'](x - 1), RR['x'][['t']]['u'](x - 1), QQ['x']['y'][['t']]['u'](Frac(QQ['y']).gen())
            (u - 1.00000000000000, x - 1.00000000000000, y)
            sage: try: LaurentSeriesRing(RR, 't')['u'](1/x)
            ....: except TypeError: print("TypeError")
            TypeError
        """
        B, P = self._base._base, x.parent()
        if type(x._num) is _TowerPolynomial:
            return not (P._R._symbolic or x._den == 1 and x._num.degree() <= 0 or _series._lies(P.ring(), B) or _series._polynomials_lie_in(P.ring(), B))
        if type(B).__name__ == "_FractionField" or x._den == 1 and x._num.degree() <= 0 or _series._ring_coerces(P, B):
            return False
        if self._base._name == x._num.parent().variable_name() and _series._ring_coerces(P.ring(), self._base):
            return False
        return not (type(B).__name__ == "_TowerRing" and x._num.parent().variable_name() in _series._levels(B)
                    and _series._numbers_lie_in(P.ring().base_ring(), _series._numbers_under(B)))

    def _constant(self, x):
        """The constant x, by itself 0 when it is O(x^n) (as Sage; R([O(x^n)]) keeps it)."""
        x = self._coefficient(x)
        return _SeriesPolynomial(self, [x] if x or x._c or x._unsaid else [])  # (O(s^2) + 0*t over QQ[['s']] stays, as Sage's)

    def _into(self, x, times=False):
        """x, which meets this ring, in it: by the names of the variables (a factor O(x^n) stays)."""
        S = self._base
        if isinstance(x, (int, _SeriesPolynomial, _TowerPolynomial)) or not hasattr(x, "parent") or self._name == S._name or type(x).__name__ == "MPolynomial":
            return self(x)
        if str(getattr(x.parent(), "variable_name", str)()) == S._name:
            return _SeriesPolynomial(self, [self._coefficient(x)]) if times else self._constant(x)
        return self(x)

    def _is_coefficient(self, x):
        """Whether x, a polynomial or a series, is in a ring that maps to the coefficients' (or in none that gives a list)."""
        S, laurent = self._base, getattr(x.parent(), "_laurent", False)
        if str(x.parent().variable_name()) != S._name:
            return False
        try:
            return laurent and x.parent()._base is S._base or _series_parent(S.gen() + x.parent().gen(), S._name) is S
        except (TypeError, NotImplementedError):
            return False

    def _coefficient(self, c):
        """c in the ring of series."""
        S = self._base
        if c is None:
            return S(0)
        if type(c).__name__.startswith("IntegerMod") and not S.characteristic():
            c = c.lift()
        c = S(c)
        if c.parent() is not S:
            raise TypeError("%s is not an element of %r" % (c, S))
        return c

    def fraction(self, x):
        """x in the field of fractions.

        EXAMPLES::

            sage: t = QQ[['x']].gen(); y = QQ['x']['y'].gen(); F = (y + t).parent().fraction_field()
            sage: F(1 + 1/LaurentSeriesRing(QQ, 'y').gen())
            (y + 1)/y
            sage: L = LaurentSeriesRing(RR, 'x'); F(L.gen()^2 + 2), F(LaurentSeriesRing(ZZ, 'x').gen()^2 + 2)
            (y^2 + 2, 2 + x^2)
            sage: F(1/LaurentSeriesRing(QQ, 'x').gen()), F(1/y), F(QQ['x,y'].gen()), F(t + O(t^3)), 1/t in F, y + t in F
            (1/x, 1/y, x, x + O(x^3), True, True)
        """
        make = _frac.FractionFieldElement
        if hasattr(x, "_den"):
            return self.fraction(x._num) / self.fraction(x._den)
        S = self._base
        if isinstance(x, _series.Series) and x._R._laurent and not S._laurent and S._name != self._name and x._R._base is not S._base:
            v, cs = x._v, list(x._c)
            while cs and not cs[-1]:
                cs.pop()
            coerces = S._base.has_coerce_map_from(x._R._base)
            if not cs or v >= 0 and (x._prec is None or not v and len(cs) == 1) and not (
                    coerces and x._R._name == S._name and (v or len(cs) > 1)):
                # (as Sage: a series over other coefficients is no coefficient here, and gives a polynomial's list)
                _admit(v + len(cs), "Converting coefficients to a polynomial")
                return make(self([0] * v + cs if cs else []), self(1), False)
            if not coerces:
                raise TypeError("unable to convert %r to an element of the fraction field of %r" % (x, self))
            if x._R._name == S._name:
                x = _series.LaurentSeriesRing(S._base, S._name)(x)
        if isinstance(x, _series.Series) and x._R._laurent and x._prec is None and (
                self._name != self._base._name and x.parent().characteristic() == self.characteristic()) and (
                x._R._name == self._name or not x._v and len(x._c) <= 1):
            y = self.gen()
            return make(sum((self(c) * y ** i for i, c in enumerate(x._c)), self(0)) * y ** max(x._v, 0), y ** max(-x._v, 0), False)
        if isinstance(x, _series.Series) and x._v < 0 and any(x._c) and x._R._name == self._base._name and not self._base._laurent:
            return make(self._constant(x.shift(-x._v)), self(self._base.gen() ** -x._v), False)
        return make(self(x), self(1), False)


def _outer(f, name):
    """Whether f is a polynomial in the variable name, over whatever ring."""
    return hasattr(f, "variable_name") and hasattr(f, "list") and str(f.variable_name()) == name


def _nested(f, x, y):
    """The polynomial f of k[x, y] (in either order) in k[x][y]."""
    if not {str(v) for v in f.parent().variable_names()} <= {x, y}:
        raise TypeError("incompatible polynomial variables")
    return _poly.PolynomialRing(_poly.PolynomialRing(f.base_ring(), x), y)(f)


def _in_two(f, P):
    """f of k[x, y, z] in k[x, y] when it has no z, for P over series in x with the variable y; else f."""
    names, two = [str(v) for v in f.parent().variable_names()], [P._base._name, P._name]
    if not set(two) < set(names) or not {str(v) for v in f.variables()} <= set(two) or two[0] == two[1]:
        return f
    i, j = map(names.index, two)
    return _poly.PolynomialRing(f.base_ring(), two)({(e[i], e[j]): c for e, c in f.dict().items()})


def _common(P, o, op):
    """The ring of polynomials over series in P's variables where o and P
    meet, Sage's TypeError if there is none.

    EXAMPLES::

        sage: y = ZZ['x']['y'].gen(); t = ZZ[['x']].gen(); f = y + t
        sage: for g in (1, 1/2, QQ['x'].gen(), QQ['y'].gen(), GF(5)(2), LaurentSeriesRing(QQ, 'x').gen(), QQ['x,y'].gen(1)):
        ....:     h = f + g; print(h, '|', h.base_ring())
        y + 1 + x | Power Series Ring in x over Integer Ring
        y + 1/2 + x | Power Series Ring in x over Rational Field
        y + 2*x | Power Series Ring in x over Rational Field
        2*y + x | Power Series Ring in x over Rational Field
        y + 2 + x | Power Series Ring in x over Finite Field of size 5
        y + x | Laurent Series Ring in x over Rational Field
        2*y + x | Power Series Ring in x over Rational Field
        sage: f + QQ['z'].gen()
        Traceback (most recent call last):
        ...
        TypeError: no common parent of Univariate Polynomial Ring in y over Power Series Ring in x over Integer Ring and Univariate Polynomial Ring in z over Rational Field
    """
    S, y = P._base, P._name
    x, t, name = S._name, S.gen(), type(o).__name__
    refused = TypeError("no common parent of %r and %r" % (P, _parents.parent_of(o)))
    if o is None or isinstance(o, (str, bytes)) or name == "Expression":
        raise refused
    if isinstance(o, int) or x == y and not (isinstance(o, _series.Series) or isinstance(o, _SeriesPolynomial) and o._ring is P):
        if hasattr(o, "variable_name"):
            raise refused
        return P if isinstance(o, int) else ring(_series_parent(t + o, x), y)
    if name == "MPolynomial":
        o = _nested(o, x, y)
    if isinstance(o, _SeriesPolynomial):
        Q = o._ring
        if Q is P:
            return P
        if Q._name != y or Q._base._name != x:
            raise refused
        g = Q._base.gen()
    elif isinstance(o, _TowerPolynomial):
        R = o._ring
        if R._symbolic or R._name != y or tuple(map(str, R._inner.variable_names())) != (x,):
            raise refused
        g = R._inner.gen()
        if S._base is _poly.QQ and R.characteristic() and op != "==":
            raise refused  # (QQ acts on no polynomial over a finite field)
        if R._field:
            S = _over_field(_join(S, g, op))
            g = S.gen()
    elif isinstance(o, _series.Series):
        g = o.parent().gen()
    elif isinstance(o, _frac.FractionFieldElement):
        if not _outer(o._num, x):
            raise refused
        S = _over_field(_join(S, o._num.parent().gen(), op))
        g = S.gen()
    elif hasattr(o, "variable_name") and hasattr(o, "list"):
        v = str(o.variable_name())
        if v != x and v != y:
            raise refused
        g = o.parent().gen() if v == x else _poly.PolynomialRing(o.base_ring(), x).gen()
    else:
        # (a number of GF(p) acts on a polynomial over QQ)
        return ring(_series_parent(t * o if op == "*" else t + o, x), y)
    try:
        return ring(_join(S, g, op), y)
    except (TypeError, NotImplementedError):
        raise refused


def pair(f, s, op):
    """An element f of A[y] or S[y] and an operand s in their common parent.

    EXAMPLES::

        sage: y = GF(7)['x']['y'].gen(); t = GF(7)[['x']].gen(); f = y + t; f, f.base_ring()
        (y + x, Power Series Ring in x over Finite Field of size 7)
        sage: f(0).parent() is t.parent(), 1/f, f + 1/y, y/f, f/t
        (True, 1/(y + x), (y^2 + x*y + 1)/y, y/(y + x), (x^-1)*y + 1)
        sage: f + GF(7)[['y']].gen()^2 + O(GF(7)[['y']].gen()^3)
        x + y + y^2 + O(y^3)
    """
    P = f._ring
    if op == "==" and type(s).__name__ == "MPolynomial":
        # (a constant of QQ[x,y,z] in the variables that the ring hasn't: equality needs no common one)
        s = _in_two(s, P)
    if not isinstance(f, _SeriesPolynomial):
        S = s._ring._base if isinstance(s, _SeriesPolynomial) else s.parent()
        P = _common(ring(S, P._name), f, op)
        if S._laurent and isinstance(s, _series.Series) and (
                type(S._base).__name__.startswith(("SeriesRing_", "PolynomialRing", "MPolynomialRing", "_FractionField", "_TowerRing"))):
            # (as Sage: such Laurent series take no element of k[x][y])
            raise TypeError("no common parent of %r and %r" % (f._ring, _parents.parent_of(s)))
    elif isinstance(s, _series.Series) and s.parent()._name == P._name != P._base._name:
        # (a series in the polynomial's own variable: they meet in the series over the coefficients)
        B = s.parent()._base
        S = _series_parent(P._base.gen() + (B.gen() if hasattr(B, "variable_name") else _poly.PolynomialRing(B, P._base._name).gen()), P._base._name)
        s = s._over(S)
        return s._R([S(c) for c in f._c]), s
    elif isinstance(s, _frac.FractionFieldElement) and _outer(s._num, P._name) or type(s).__name__ == "MFraction":
        return fractions(_frac.FractionFieldElement(f, P(1), False), s, op)
    else:
        P = _common(P, s, op)
    return P._into(f), P._into(s, op == "*")


def fractions(a, b, op):
    """a and b as fractions of polynomials over one ring of series.

    EXAMPLES::

        sage: y = QQ['x']['y'].gen(); t = QQ[['x']].gen(); g = 1/(y + t)
        sage: g + 1/y, g*t, t - g, g == 1/(t + y), g/2, 1/g, (g - g).parent()
        ((2*y + x)/(y^2 + x*y), x/(y + x), (x*y - 1 + x^2)/(y + x), True, 1/(2*y + 2*x), y + x, Fraction Field of Univariate Polynomial Ring in y over Power Series Ring in x over Rational Field)
    """
    def parts(f):
        if hasattr(f, "_den"):
            return f._num, f._den
        # (1/2 is 1/2, and not the polynomial 1/2 over 1: 1/y + 1/2 is (y + 2)/(2*y))
        return (f.numerator(), f.denominator()) if type(f) is _poly._sa().Rational else (f, 1)
    (n, d), (p, q) = parts(a), parts(b)
    whole = [f for f in (n, d, p, q) if isinstance(f, (_SeriesPolynomial, _series.Series))]
    if not isinstance(whole[0], _SeriesPolynomial):
        y = next((f for f in (n, d, p, q) if isinstance(f, _TowerPolynomial)), None)
        if y is None:
            raise TypeError("no common parent of %r and %r" % (_parents.parent_of(a), _parents.parent_of(b)))
        whole = [ring(whole[0].parent(), y._ring._name).gen()]
    P = whole[0]._ring
    for f in (n, d, p, q):
        P = _common(P, f, op)
    if P._base.is_field():
        # (over the Laurent series the denominators are monic)
        n, d = parts(a) if hasattr(a, "_den") else (a, 1)
        p, q = parts(b) if hasattr(b, "_den") else (b, 1)
    make, into = _frac.FractionFieldElement, P._into
    return make(into(n), into(d), False), make(into(p), into(q), False)


def meets(f, s):
    """Whether the element f of a two-level ring and the operand s meet over a ring of series."""
    R = f._ring
    if R._symbolic or not isinstance(s, (_SeriesPolynomial, _series.Series)):
        return False
    if isinstance(s, _SeriesPolynomial):
        return True
    S = s.parent()
    x, y, B = S._name, R._name, S._base
    if type(B).__name__ == "_SymbolicRing":
        return False
    inner = set()
    while type(B).__name__.startswith(("PolynomialRing", "MPolynomialRing", "_TowerRing", "_FractionField", "SeriesRing_", "QuotientRing_")):
        if type(B).__name__ == "_FractionField":
            B = B.ring()
            continue
        if hasattr(B, "variable_names"):
            inner.update(map(str, B.variable_names()))
        elif hasattr(B, "variable_name"):
            inner.add(str(B.variable_name()))
        B = B.base_ring()
    return x != y and tuple(map(str, R._inner.variable_names())) == (x,) and not inner & {x, y}


def meeting(R, S):
    """The ring where the rings R and S meet, None if there is none; one of
    them has series coefficients, or QQ['x']['y'] meets the series in x.

    EXAMPLES::

        sage: y = QQ['x']['y'].gen(); t = QQ[['x']].gen(); u = y + t
        sage: for m in (matrix([[y, t], [1, 2]]), matrix([[u, 1/y]]), vector([1, y])*u, vector([y, 1]) + vector([t, 1])):
        ....:     print(m.list(), m.base_ring())
        [y, x, 1, 2] Univariate Polynomial Ring in y over Power Series Ring in x over Rational Field
        [y + x, 1/y] Fraction Field of Univariate Polynomial Ring in y over Power Series Ring in x over Rational Field
        [y + x, y^2 + x*y] Univariate Polynomial Ring in y over Power Series Ring in x over Rational Field
        [y + x, 2] Univariate Polynomial Ring in y over Power Series Ring in x over Rational Field
    """
    def some(X):
        if isinstance(X, _frac._FractionField):
            return _frac.FractionFieldElement(X.ring().gen(), X.ring()(1), False)
        return X.gen() if hasattr(X, "variable_name") else X(1)
    try:
        return (some(R) + some(S)).parent()
    except TypeError:
        return None


def involved(R, S):
    """Whether meeting(R, S) is to say where the rings R and S meet."""
    R, S = (X.ring() if isinstance(X, _frac._FractionField) else X for X in (R, S))
    if isinstance(R, _SeriesPolynomialRing) or isinstance(S, _SeriesPolynomialRing):
        return True
    if type(S).__name__ == "_TowerRing":
        R, S = S, R
    return type(R).__name__ == "_TowerRing" and type(S).__name__ == "SeriesRing_" and meets(R.gen(), S.gen())


def _nil(c):
    """Whether c is exactly 0 (O(x^3) isn't)."""
    return not c._c and c._prec is None and not c._unsaid if isinstance(c, _series.Series) else not c


def _dot(u, v):
    return sum(a * b for a, b in zip(u, v) if not _nil(a) and not _nil(b))


def _det(M, S):
    """The determinant of the square matrix M (a list of rows, over the ring of series S) without a
    division, to the precision of its expansion as a sum over the permutations.

    EXAMPLES::

        sage: from _sage_series_poly import _det
        sage: S = QQ[['x']]; x = S.gen(); e = S(1)
        sage: _det([[e, x + O(x^2), S(0)], [S(2), x + O(x^2), S(0)], [S(0), S(2), x + O(x^2)]], S)
        -x^2 + O(x^3)
        sage: _det([[x + O(x^2), O(x^5)], [S(0), x^3]], S), _det([[O(x), x], [S(0), S(0)]], S)
        (x^4 + O(x^5), 0)
    """
    if _series._series_base(S._base) or _series._is_padic(S._base):
        # (the coefficients have a precision too, which the sums below would lower)
        d = _minors(M)
        if d is not None:
            return S(d)
    d = S(_berkowitz(M))
    if _series._series_base(S._base) or d._prec is None:
        return d
    P = _det_precision(M)
    if P is _ZERO:
        return S(0)
    if P is not None and d._prec >= P:
        return d
    # (row i over x^low[i], to the precision that is wanted at the end: then nothing below it is lost)
    low = [min(c._v for c in row if not _nil(c)) for row in M]
    Q = None if P is None else P - sum(low)
    d = S(_berkowitz([[c if _nil(c) else _series.Series(S, c._v - k, c._c, Q, c._unsaid and {e - k: x for e, x in c._unsaid.items()}) for c in row] for row, k in zip(M, low)]))
    return _series.Series(S, d._v + sum(low), d._c, P, d._unsaid and {e + sum(low): x for e, x in d._unsaid.items()})


_MINORS = 1 << 12  # (sets of columns)
_ZERO = object()


def _minors(M):
    """The determinant of M by its minors in the first rows, None where these are too many.

    The rows are taken by their first and last columns that are not 0: then few sets of columns have a
    minor in the matrix of a resultant (20 at most for two polynomials of degree 6, of 924).

    EXAMPLES::

        sage: from _sage_series_poly import _minors
        sage: _minors([[0, 2, 0], [0, 0, 3], [5, 0, 0]])
        30
    """
    n = len(M)
    ends = [[j for j, c in enumerate(row) if not _nil(c)] for row in M]
    if not all(ends):
        return 0
    order = sorted(range(n), key=lambda i: (ends[i][0], ends[i][-1]))
    odd = sum(order[i] > order[j] for i in range(n) for j in range(i + 1, n)) % 2
    last = [0] * n  # (the columns that have no entry from row i on must be used before it)
    for i, r in enumerate(order):
        for j in ends[r]:
            last[j] = i + 1
    d = {0: 1}
    for i, r in enumerate(order):
        due, e = sum(1 << j for j in range(n) if last[j] <= i + 1), {}
        for used, m in d.items():
            for j in ends[r]:
                k = used | 1 << j
                if used >> j & 1 or due & ~k:
                    continue
                t = M[r][j] * m
                t = -t if bin(used >> j).count("1") % 2 else t
                e[k] = e[k] + t if k in e else t
                if len(e) > _MINORS:
                    return None
        d = e
    m = d.get((1 << n) - 1, 0)
    return -m if odd else m


def _det_precision(M):
    """The smallest precision of the products of the determinant of M: over the permutations and one entry
    of each known to a precision, that precision plus the valuations of the other entries.  None when
    no product has such an entry, _ZERO when every product has an exact 0.

    The permutation of the least sum of valuations is an assignment problem (the Hungarian method);
    one through a given entry is that one changed along a cycle, a shortest path between rows.

    EXAMPLES::

        sage: from _sage_series_poly import _det_precision
        sage: S = QQ[['x']]; x = S.gen()
        sage: _det_precision([[x + O(x^4), x^2], [S(1), O(x^3)]]), _det_precision([[x + O(x^4), S(0)], [S(1), x^5]]), _det_precision([[x, S(1)], [S(0), x]])
        (4, 9, None)
    """
    n = len(M)
    cost = [[None if _nil(c) else c._v for c in row] for row in M]
    known = [t for row in cost for t in row if t is not None]
    if not known:
        return _ZERO if n else None
    far = (n + 1) * (max(known) - min(known) + 1) + abs(max(known)) + 1  # (more than any sum of n of them can gain)
    w = [[far if t is None else t for t in row] for row in cost]
    # the assignment: match[j] is the row of column j (1-based, 0 is free)
    u, v, match = [0] * (n + 1), [0] * (n + 1), [0] * (n + 1)
    for i in range(1, n + 1):
        match[0], j0 = i, 0
        least, way, used = [None] * (n + 1), [0] * (n + 1), [False] * (n + 1)
        while match[j0]:
            used[j0], i0 = True, match[j0]
            step, j1 = None, 0
            for j in range(1, n + 1):
                if not used[j]:
                    t = w[i0 - 1][j - 1] - u[i0] - v[j]
                    if least[j] is None or t < least[j]:
                        least[j], way[j] = t, j0
                    if step is None or least[j] < step:
                        step, j1 = least[j], j
            for j in range(n + 1):
                if used[j]:
                    u[match[j]] += step
                    v[j] -= step
                elif least[j] is not None:
                    least[j] -= step
            j0 = j1
        while j0:
            match[j0], j0 = match[way[j0]], way[j0]
    col = [0] * n
    for j in range(1, n + 1):
        col[match[j] - 1] = j - 1
    if any(cost[i][col[i]] is None for i in range(n)):
        return _ZERO
    best = sum(cost[i][col[i]] for i in range(n))
    # path[a][b]: the least change when row a takes the column of the next row, and so on to b, which loses its own
    path = [[0 if a == b else None if cost[a][col[b]] is None else cost[a][col[b]] - cost[b][col[b]]
             for b in range(n)] for a in range(n)]
    for k in range(n):
        for a in range(n):
            s = path[a][k]
            if s is not None:
                for b in range(n):
                    t = path[k][b]
                    if t is not None and (path[a][b] is None or s + t < path[a][b]):
                        path[a][b] = s + t
    out = None
    for i in range(n):
        for k in range(n):
            c = M[i][col[k]]
            if c._prec is not None and path[k][i] is not None:
                t = best + c._prec - cost[k][col[k]] + path[k][i]
                out = t if out is None else min(out, t)
    return out


def _berkowitz(M):
    """The determinant of the square matrix M (a list of rows) without a division (Berkowitz)."""
    n = len(M)
    p = [1]
    for r in range(n):
        # the characteristic polynomial of the leading (r+1)-square block from the r-square one's
        row, col = M[r][:r], [M[i][r] for i in range(r)]
        q = [1, -M[r][r]]
        for _ in range(r):
            q.append(-_dot(row, col))
            col = [_dot(M[i], col) for i in range(r)]
        p = [sum(q[i - j] * p[j] for j in range(max(0, i - len(q) + 1), min(i, r) + 1)) for i in range(r + 2)]
    return -p[n] if n % 2 else p[n]


def _values(names, args, kwds):
    """The values by name for the variables names, given by position or by
    name; another name changes nothing."""
    if len(args) > len(names) or set(names[:len(args)]) & set(kwds):
        raise TypeError("expected one value for each of %s" % ", ".join(names))
    return dict(zip(names, args), **{k: v for k, v in kwds.items() if k in names})


def _lists(c, d):
    """The coefficients of the series c and d from the constant one (or a pole)
    on, as far as both are known: exact power series give lists without zeros
    at the end (0 is [], less than every other)."""
    precs = [s._prec for s in (c, d) if s._prec is not None]
    low = min(0, c._v, d._v)
    none = 1 if _series._is_padic(c._R._base) else 0  # (0 is [0] over Qp and Zp, as its list())
    ends = [min(precs)] * 2 if precs else [s._v + len(s._c) if s._c else none for s in (c, d)]
    if c._R._laurent:
        ends = [max(ends)] * 2
    _admit(sum(ends) - 2 * low, "Comparing two series")
    return [[s[i] for i in range(low, n)] for s, n in zip((c, d), ends)]


def _plain(c):
    """The coefficients of the exact series c, which has no pole, from the constant one on."""
    return [0] * c._v + list(c._c)


def _exact(f):
    """f over the polynomials of a finite field, QQ or ZZ, None where a coefficient is no polynomial or for another ring."""
    S, y = f._ring._base, f._ring._name
    k = S._base
    if y == S._name or any(c._prec is not None or c._v < 0 for c in f._c) or not (k is _poly.QQ or k is _poly.ZZ or type(k).__name__ in ("IntegerModRing_", "FiniteField_ext") and k.is_field()):
        return None
    return _poly.PolynomialRing(_poly.PolynomialRing(k, S._name), y)([_plain(c) for c in f._c])


def _refuse(what):
    def refused(self, *args, **kwds):
        raise NotImplementedError("%s of a polynomial over %r is not implemented" % (what, self.base_ring()))
    return refused


class _SeriesPolynomial(_TowerPolynomial):
    """A polynomial with series coefficients. The coefficients O(x^n) after
    the last one known to be nonzero stay in the list; the degree and the
    printed form leave them out, as in Sage.

    EXAMPLES::

        sage: T = QQ['x']['y']; y = T.gen(); t = QQ[['x']].gen(); f = y + t
        sage: f^2, f*(y - t), f(0), f(t), f(y=2), f[1], f.derivative(), y + O(t^3), y + (t + O(t^3))
        (y^2 + 2*x*y + x^2, y^2 - x^2, x, 2*x, 2 + x, 1, 1, y, y + x + O(x^3))
        sage: f == T(QQ['x'].gen()) + y, T(1 + t^2) == 1 + O(t^2), T(t^2) == O(t^2), T(0) == O(t^2)
        (True, True, False, True)
        sage: f.quo_rem(y + 1), (y^2 - t^2).quo_rem(f), f.gcd(y), (y^2 - t^2).gcd(f), f.resultant(y - t), (y^2 - t).discriminant()
        ((1, -1 + x), (y - x, 0), 1, y + x, -2*x, 4*x)
        sage: g = y + O(t^2)*y^2; g, g.degree(), g.list(), g + y^2, g.leading_coefficient(), g - y == 0, (g - y).list()
        (y, 1, [0, 1, O(x^2)], (1 + O(x^2))*y^2 + y, 1, True, [0, 0, O(x^2)])
        sage: sorted([y - t, y + 0*t, y + t]), (y - t)(2, 3)
        ([y, y - x, y + x], -1)
        sage: y // (t*y + 1)
        Traceback (most recent call last):
        ...
        ArithmeticError: 1 is not divisible by x in Power Series Ring in x over Rational Field
    """
    __slots__ = ("_n",)

    def __init__(self, R, coeffs):
        self._ring = R
        while coeffs and _nil(coeffs[-1]):
            coeffs.pop()
        self._c, n = coeffs, len(coeffs)
        while n and not coeffs[n - 1]:
            n -= 1
        self._n = n  # (one more than the degree)

    def __repr__(self):
        """The printed form; a rounded 1 before a power of the series variable is left out, as in Sage.

        rewritten from public sources: printed answers of Sage 10.10.

        EXAMPLES::

            sage: V = RR['x'][['t']]; t = V.gen(); u = V['u'].gen(); t, u + t, t*u - t, u + 11*t
            (1.00000000000000*t, u + t, t*u - t, u + 11.0000000000000*t)
        """
        return _re.sub(r"(^-?| )1\.0+\*", r"\1", super().__repr__())

    def _known(self):
        """The polynomial without the coefficients O(x^n) above its degree."""
        return self if self._n == len(self._c) else type(self)(self._ring, self._c[:self._n])

    def _leading_known(self):
        """Refuse a polynomial with a coefficient O(x^n) above its degree, which that may not be: the
        determinants of a resultant depend on the degree."""
        if self._n < len(self._c):
            raise TypeError("the leading coefficient %s is not known" % (self._c[-1],))

    def _pair(self, other, op="+"):
        return pair(self, other, op)

    def degree(self, gen=None):
        return _poly._sa().Integer(self._n - 1)

    def __bool__(self):
        return self._n > 0

    def is_zero(self):
        return not self._n

    def is_constant(self):
        return self._n <= 1

    def leading_coefficient(self):
        return self._c[self._n - 1] if self._n else self._ring._base(0)

    def _flatten(self, target):
        """In a ring in several variables, by the known coefficients.

        EXAMPLES::

            sage: y = QQ['x']['y'].gen(); t = QQ[['x']].gen(); M = QQ['x,y']; f = M(y + t); f, f.parent() is M, QQ['x,y,z'](y^2*t)
            (x + y, True, x*y^2)
        """
        S = self._ring._base
        if any(c._v < 0 and c for c in self._c) or self.is_constant() and self._c and self._c[0]._prec is not None:
            raise TypeError("cannot convert %s into %r" % (self, target))
        k = _poly.PolynomialRing(S._base, S._name)
        return _poly.PolynomialRing(k, self._ring._name)([k([0] * c._v + list(c._c)) for c in self._c])._flatten(target)

    def _combined(self, other, op):
        if _several(other):
            return NotImplemented
        a, b = pair(self, other, op)
        if not isinstance(a, _SeriesPolynomial):
            return a + b if op == "+" else a * b
        if op == "+":
            return type(a)(a._ring, [a[i] + b[i] for i in range(max(len(a._c), len(b._c)))])
        n = len(a._c) + len(b._c) - 1 if a._c and b._c else 0
        _admit(n, "Multiplying polynomials")
        cs = [a._ring._base(0)] * n
        for i, c in enumerate(a._c):
            for j, d in enumerate(b._c):
                cs[i + j] += c * d
        return type(a)(a._ring, cs)

    def __add__(self, other):
        return self._combined(other, "+")

    def __mul__(self, other):
        return self._combined(other, "*")

    __radd__, __rmul__ = __add__, __mul__

    def __eq__(self, other):
        if _parents.in_no_ring(other):
            return NotImplemented
        if _several(other):
            return NotImplemented if hasattr(other, "nrows") else False
        if _series._reject_pole(self._ring._base, other):
            return False
        try:
            a, b = pair(self, other, "==")
        except (TypeError, ValueError, ArithmeticError, NotImplementedError):
            return False
        if not isinstance(a, _SeriesPolynomial):
            return a == b
        return a._n == b._n and all(c == d for c, d in zip(a._c[:a._n], b._c))

    def __ne__(self, other):
        r = self.__eq__(other)
        return r if r is NotImplemented else not r

    def __hash__(self):
        """As the equal polynomial over k[x], when the coefficients are exact."""
        S = self._ring._base
        if self.is_constant():
            return hash(self[0])
        known = self._c[:self._n]
        if any(c._prec is not None or c._v < 0 for c in known):
            raise TypeError("unhashable: a polynomial with a coefficient of finite precision or a pole")
        return hash(_poly.PolynomialRing(_poly.PolynomialRing(S._base, S._name), self._ring._name)([_plain(c) for c in known]))

    def _order(self, other, op):
        """By degree, then by the coefficients from the leading one down,
        and those by the lists of their own from the constant one up.

        EXAMPLES::

            sage: t = QQ[['x']].gen(); y = QQ[['x']]['y'].gen(); y < y - t, y < y - t^2, y - t < y, y - t < y + t, t*y > 2*t*y, y^2 > y
            (True, True, False, True, False, True)
            sage: t = LaurentSeriesRing(QQ, 'x').gen(); y = LaurentSeriesRing(QQ, 'x')['y'].gen(); y - t < y, y < y + 1/t
            (True, True)
        """
        if _series._reject_pole(self._ring._base, other):
            raise TypeError("Cannot compare this fraction with a polynomial over series at its pole.")
        try:
            a, b = pair(self, other, "<")
        except TypeError:
            return NotImplemented
        if not isinstance(a, _SeriesPolynomial):
            return op(a, b)
        if max(a._n, 1) != max(b._n, 1):
            return op(a._n, b._n)
        zero = a._ring._base(0)
        for i in reversed(range(max(a._n, 1))):
            c, d = (f._c[i] if f._c else zero for f in (a, b))
            if c != d:
                c, d = _lists(c, d)
                return next((op(u, v) for u, v in zip(c, d) if u != v), op(len(c), len(d)))
        return op(0, 0)

    __lt__, __le__, __gt__, __ge__ = _parents.order_methods()

    def subs(self, *args, **kwds):
        """Substitute by position, dictionary or name; a keyword that is None is no value, nor is a zero beside it.

        EXAMPLES::

            sage: t = QQ[['x']].gen(); y = QQ[['x']]['y'].gen(); f = t*y + 1
            sage: f.subs(2, y=None), f.subs(0, y=None, x=1), f.subs(y=None), f.subs(in_dict={y: 2}), f.subs(0, y=3), f.subs({0: 2}, x=None), f.subs(2, 3)
            (1 + 2*x, y + 1, x*y + 1, 1 + 2*x, 1 + 3*x, 1 + 2*x, 7)
        """
        args, kwds = _poly._subs_arguments(self._ring._name, args, kwds)
        if args and isinstance(args[0], dict) and self._ring._name in kwds:
            raise TypeError("unsupported mix of keyword and positional arguments")
        kwds = {k: v for k, v in kwds.items() if v is not None}
        if len(args) > 1 and not isinstance(args[0], dict) and (args[1] or len(args) > 2):
            return self(*args, **kwds)  # (a zero in the second place is no value, as in Sage)
        for d in args:
            if not isinstance(d, dict):
                return self(d, **kwds)
            kwds.update((str(k) if k else self._ring._name, v) for k, v in d.items())
        return self(**{k: v for k, v in kwds.items() if k in (self._ring._name, self._ring._base._name)})

    substitute = subs

    def __call__(self, *args, **kwds):
        """The value, of the coefficients too where their variable is given.

        EXAMPLES::

            sage: t = QQ[['x']].gen(); y = QQ[['x']]['y'].gen(); f = t*y + 1
            sage: f(2), f(y=t), f(x=2), f(3, x=2), f(3, 2), f.subs(x=2), f.subs({y: t}), f(y + 1), f(z=2)
            (1 + 2*x, 1 + x^2, 2*y + 1, 7, 7, 2*y + 1, 1 + x^2, x*y + 1 + x, x*y + 1)

        At an exact 0 the constant coefficient, to its own precision::

            sage: ((1 + O(t^2))*y + t^2)(0), (O(t)*y + (t + O(t^3)))(y=0)
            (x^2, x + O(x^3))
        """
        R, y = self._ring, self._ring._name
        kwds = _values((y, R._base._name), args, {k: v for k, v in kwds.items() if v is not None})
        x = kwds.pop(y, None)
        if type(x).__name__ in ("int", "Integer", "Rational") and not x and not kwds:
            # (no term but the constant one, whatever is known of the others)
            return self[0] if self._c else R._base(0)
        if x is None:
            if not kwds:
                return self
            x = R.gen()
        cs = self._c or [R._base(0)]
        if not isinstance(x, _TowerPolynomial) and _series._point_base(x) is not None and _series._is_zero(x):
            cs = cs[:1]  # (an exact 0 times O(x^n) is 0)
        cs = [f(**kwds) if kwds else f for f in reversed(cs)]
        if isinstance(x, _TowerPolynomial):
            # (as a factor O(x^n) stays, as a term it is 0)
            cs = [f if f else x ** 0 * f for f in cs]
        value = cs[0] if len(cs) > 1 else 0 * cs[0] * x ** 0 + cs[0]  # (the zero is for the parent)
        for f in cs[1:]:
            value = value * x + f
        return value

    def _latex_(self):
        parts = []
        for i in reversed(range(len(self._c))):
            c = self._c[i]
            if not c:
                continue
            v = _poly._latex_variable_name(self._ring._name) + ("^{%d}" % i if i > 1 else "") if i else ""
            s = c._latex_()
            if i and (" + " in s or " - " in s):
                s = "\\left(" + s + "\\right)"
            s = v if i and c == 1 and c._prec is None else "-" + v if i and c == -1 and c._prec is None else (s + " " + v).strip()
            parts.append(" - " + s[1:] if parts and s.startswith("-") else " + " + s if parts else s)
        return "".join(parts) or "0"

    def _divide(self, a, b):
        S = self._ring._base
        q = a / b
        if q._R._laurent and not S._laurent and q._v < 0 and q._c or S._base is _poly.ZZ and q._R._base is not _poly.ZZ and any(c.denominator() != 1 for c in q._c):
            raise ArithmeticError("%s is not divisible by %s in %r" % (a, b, S))
        return S(q)

    def quo_rem(self, other):
        a, b = pair(self, other, "/")
        if not isinstance(a, _SeriesPolynomial):
            raise TypeError("no division with remainder of %s by %s" % (self, other))
        if not b:
            raise ZeroDivisionError("division by zero polynomial")
        if b._n < len(b._c):
            raise ValueError("the leading coefficient of the divisor %s isn't known: %s*%s^%d" % (b, b._c[-1], a._ring._name, len(b._c) - 1))
        r, n = a.list(), b._n
        q = [a._ring._base(0)] * max(0, len(r) - n + 1)
        for i in reversed(range(len(q))):
            c = r.pop()
            if c or c._prec is not None:
                q[i] = self._divide(c, b._c[-1])
                for j in range(n - 1):
                    r[i + j] -= q[i] * b._c[j]
        return _SeriesPolynomial(a._ring, q), _SeriesPolynomial(a._ring, r)

    def __truediv__(self, other):
        if _several(other):
            return NotImplemented
        a, b = pair(self, other, "/")
        if not isinstance(a, _SeriesPolynomial):
            return a / b
        if isinstance(other, _TowerPolynomial) or b.degree() > 0:
            return _frac.FractionFieldElement(a, b, False)
        if not b:
            raise ZeroDivisionError("division by zero")
        u = 1 / b[0]
        S = _series_parent(u, a._ring._base._name)
        if a._ring._base._base is _poly.ZZ and all(c.denominator() == 1 for c in u._c):
            u = u._over(_poly.ZZ)
            S = u.parent()
        P = ring(S, a._ring._name)
        return _SeriesPolynomial(P, [c * u for c in P(a)._c])

    def __rtruediv__(self, other):
        if _several(other):
            return NotImplemented
        a, b = pair(self, other, "/")
        return _frac.FractionFieldElement(b, a, False) if isinstance(a, _SeriesPolynomial) else b / a

    def __pow__(self, n):
        n = operator.index(n)
        if n < 0 and self.degree() == 0 and self[0].is_unit():
            return type(self)(self._ring, [self._ring._base(self[0] ** n)])
        return super().__pow__(n)

    def __invert__(self):
        """1/self, the fraction: over Laurent series 1/(1 + t) keeps its denominator, which has no end."""
        if not self:
            raise ZeroDivisionError("division by zero")
        return _frac.FractionFieldElement(self._ring(1), self, False)

    def monic(self):
        return self / self.leading_coefficient()

    def reverse(self, degree=None):
        """The coefficients in reverse, up to the given degree: from the last one of the list, a coefficient
        O(x^n) too, or over coefficients that are no field from the degree, as Sage's.

        EXAMPLES::

            sage: R = ZZ[['x']]['y']; t = ZZ[['x']].gen(); R([1, O(t)]).reverse(), R([t, 1, O(t^2)]).reverse(), R([1, O(t)]).reverse(2)
            (1, x*y + 1, y^2)
            sage: t = QQ[['x']].gen(); QQ[['x']]['y']([t, 1, O(t^2)]).reverse()
            x*y^2 + y
        """
        whole = degree is not None or self._ring._base._base.is_field()
        return _TowerPolynomial.reverse(self if whole else self._known(), degree)

    def is_unit(self):
        return self.degree() == 0 and self[0].is_unit()

    def gcd(self, other):
        """The last divisor of Euclid's algorithm where that is one of the two
        polynomials, else 1 for coprime ones.

        EXAMPLES::

            sage: R = QQ[['x']]['y']; y = R.gen(); t = QQ[['x']].gen()
            sage: (2*y + 2*t).gcd(y^2 - t^2), (t*y + 1).gcd(y), y.gcd(1 + t)
            (2*y + 2*x, 1, 1 + x)
            sage: y.gcd(1 + O(t^2)), R(1).gcd(y)
            (1 + O(x^2), 1)
            sage: ((y + t)*y).gcd((y + t)*(y + 1))  # sagebrush only (Sage: TypeError)
            Traceback (most recent call last):
            ...
            NotImplementedError: this gcd over Power Series Ring in x over Rational Field is not implemented
            sage: (t*y).gcd(t*y + t)  # sagebrush only (Sage: TypeError)
            Traceback (most recent call last):
            ...
            NotImplementedError: this gcd over Power Series Ring in x over Rational Field is not implemented
        """
        a, b = pair(self, other, "/")
        if not isinstance(a, _SeriesPolynomial):
            raise TypeError("no gcd of %s and %s" % (self, other))
        S, given = a._ring._base, True
        if S.is_field():
            while b:
                a, b = b, a % b._known()
            return a.monic() if a else a
        if not a or not b:
            return a or b
        refused = NotImplementedError("this gcd over %r is not implemented" % S)
        for v in (a, b):
            if v == 1:
                return v
        # (the symbolic ring, too, is a field)
        field = getattr(S._base, "is_field", lambda: S._base is _poly._sa().SR)()
        for v in (b, a):
            if field and v.is_unit():
                return v
        if not field:
            raise refused
        a, b = a._known(), b._known()
        if not a.degree() or not b.degree() or any(min(c._v for c in v._c if c) for v in (a, b)):
            raise refused  # (a common factor x, too, is one)
        if a.degree() < b.degree():
            a, b = b, a
        while True:
            # (a remainder without a division, which would cut an exact series off)
            r, n = a._c[:], len(b._c)
            while len(r) >= n:
                c = r.pop()
                r = [b._c[-1] * d for d in r]
                for j in range(n - 1):
                    r[len(r) - n + 1 + j] -= c * b._c[j]
                while r and not r[-1]:
                    r.pop()
            if not r:
                if not given:
                    raise refused
                return b
            if len(r) == 1:
                return a._ring(1)
            low = min(c._v for c in r if c)
            a, b, given = b, _SeriesPolynomial(a._ring, [c.shift(-low) for c in r]), False

    def resultant(self, other):
        a, b = pair(self, other, "/")
        if not isinstance(a, _SeriesPolynomial):
            raise TypeError("no resultant of %s and %s" % (self, other))
        if not a or not b:
            if not a and not b:
                a._leading_known(), b._leading_known()
                return a._ring._base(0)
            raise ValueError("The Sylvester matrix is not defined for zero polynomials")
        a._leading_known(), b._leading_known()
        exact = _exact(a), _exact(b)
        if None not in exact:
            return a._ring._base(exact[0].resultant(exact[1]))
        m, n = a._n - 1, b._n - 1
        _admit((m + n) ** 2, "The resultant of two polynomials")
        zero = a._ring._base(0)
        return _det([[zero] * i + p._c[::-1] + [zero] * (m + n - len(p._c) - i) for p, k in ((a, n), (b, m)) for i in range(k)], zero._R)

    def discriminant(self):
        """The discriminant, without a division by the leading coefficient.

        EXAMPLES::

            sage: t = GF(2)[['x']].gen(); Y = GF(2)[['x']]['y'].gen(); (Y^2 + t).discriminant(), (Y^3 + t).discriminant()
            (0, x^2)
            sage: t = LaurentSeriesRing(GF(2), 'x').gen(); Y = t.parent()['y'].gen(); (Y^2 + Y + 1/t).discriminant()
            1
            sage: (Y^2 + 1/t).discriminant()
            Traceback (most recent call last):
            ...
            ValueError: The Sylvester matrix is not defined for zero polynomials
        """
        S, n = self._ring._base, self._n - 1
        self._leading_known()
        if n < 0:
            return self._ring(0)
        d = self.derivative()
        if S._laurent and not d:
            # (no coefficient known to be nonzero)
            raise ValueError("The Sylvester matrix is not defined for zero polynomials")
        if n < 1 or not any(c or c._prec is not None for c in d._c):
            return S(0)
        f = _exact(self)
        if f is not None:
            return S(f.discriminant())
        _admit((2 * n) ** 2, "The discriminant of a polynomial")
        zero, f = S(0), self._c[:self._n][::-1]
        g = [c * (n - i) for i, c in enumerate(f[:-1])]
        rows = [[zero] * i + f + [zero] * (n - 2 - i) for i in range(n - 1)] + [[zero] * i + g + [zero] * (n - 1 - i) for i in range(n)]
        for r, one in ((0, 1), (n - 1, n)):
            rows[r][0] = S(one)
        d = _det(rows, S)
        return -d if n % 4 in (2, 3) else d

    def factor(self, proof=None):
        """Of a constant only.

        EXAMPLES::

            sage: R = QQ[['x']]['y']; R(3).factor(), R(0).is_irreducible()
            (3, False)
            sage: R.gen().factor()  # sagebrush only
            Traceback (most recent call last):
            ...
            NotImplementedError: the factorization of a polynomial over Power Series Ring in x over Rational Field is not implemented
        """
        if self.degree() > 0:
            _refuse("the factorization")(self)
        if not self:
            raise ArithmeticError("factorization of 0 is not defined")
        c = self[0]
        return _Factorization([], c) if c.is_unit() else _Factorization([(self, 1)], self._ring._base(1))

    def is_irreducible(self):
        if self.is_unit() or not self:
            return False
        _refuse("the factorization")(self)

    roots = _refuse("the roots")
