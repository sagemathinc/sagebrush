"""Power series and Laurent series in one variable, as in Sage:
R.<t> = PowerSeriesRing(QQ), QQ[['t']], LaurentSeriesRing(GF(7), 'T'),
f = t + 3*t^2 + O(t^4); arithmetic with Sage's precision rules, inverses
(Laurent series when the valuation is positive), exp, log, sqrt,
derivatives, integrals and reversion; printed as Sage prints them.

A series is x^v (c_0 + c_1 x + ...) + O(x^prec), stored as the valuation v,
the coefficients c_i (c_0 nonzero) and the absolute precision prec (None for
an exact element, a polynomial)."""

import math as _math
import _parents
from fractions import Fraction as _F


def _sa():
    import sage_all
    return sage_all


_RINGS = {}


def _series_ring_from_list(base, names):
    """K[['x']]: the power series ring in x, each name checked as Sage checks
    it.  One entry is split at its commas (K[['x,y']] is K[['x', 'y']]) or a
    tuple of names; several entries are one name each (K[['x,y', 'z']] fails
    on 'x,y').  Several names are a multivariate power series ring, not here
    yet."""
    import _sage_poly
    if not names:
        raise TypeError("power series rings must have at least one variable")
    flat = names
    if len(names) == 1:
        if isinstance(names[0], list):
            raise TypeError("unhashable type: 'list'")  # (K[[['x']]])
        flat = names[0] if isinstance(names[0], tuple) else str(names[0]).split(",")
        if not flat:
            raise IndexError("the number of names must equal the number of generators")
    names = _sage_poly.ring_names(list(flat))
    if len(names) > 1:
        raise NotImplementedError("multivariate power series rings are not available in sagebrush yet")
    return PowerSeriesRing(base, names[0])


def _check_generated(name):
    """Sage's check of a name it makes from a count (x0, x1, ...): nonempty, only
    letters, digits and _, a letter first (all digits is "does not start with a
    letter" here: LaurentSeriesRing(QQ, 2, '12') names '120')."""
    if not name:
        raise ValueError("variable name must be nonempty")
    if not name.replace("_", "").isalnum():
        raise ValueError("variable name %r is not alphanumeric" % (name,))
    if not name[0].isalpha():
        raise ValueError("variable name %r does not start with a letter" % (name,))


def _multi_names(names):
    """Several names as Sage reads them, each checked: a string split at its
    commas ('x, y'), a list or tuple entry by entry (['x', 'y,z'] fails on
    'y,z'), no name twice."""
    flat = [t.strip() for t in names.split(",")] if isinstance(names, str) else [str(t) for t in names]
    for t in flat:
        _check_generated(t)
    seen = set()
    for t in flat:
        if t in seen:
            raise ValueError("variable name %r appears more than once" % (t,))
        seen.add(t)
    return flat


def _one_name(v):
    """The one name of a univariate series ring, as Sage reads it: a list or
    tuple must hold exactly one, anything else is read as its string
    (LaurentSeriesRing(QQ, 2) fails on '2')."""
    if isinstance(v, (list, tuple)):
        if len(v) != 1:
            raise IndexError("the number of names must equal the number of generators")
        v = v[0]
    v = str(v)
    _check_generated(v)
    return v


def _first_counted(n, src, laurent):
    """The first name a count n and a string src give a series ring, checked as
    Sage checks it, WITHOUT listing the n names (astra's and daybreak3's
    SERIES-NAME-WORK-3): src + '0', src + '1', ... are all good exactly when
    src + '0' is, the first to fail.  A Laurent series ring is in that name;
    a power series ring with a count is multivariate, refused by the caller."""
    # (as Sage 10.10, probed for counts 0 to 3 and -1 to -100: names after
    # commas are each checked, then a count of 0 or more must match them; a
    # count of 0 checks no other name; a count of 1 or less takes one name, checked,
    # and a Laurent series ring over it then fails to coerce)
    if "," in src:
        parts = _multi_names(src)
        if n >= 0 and len(parts) != n:
            raise IndexError("the number of names must equal the number of generators")
        return parts[0]
    if n == 0:
        # (Sage makes a ring that cannot print itself: L39)
        if laurent:
            raise NotImplementedError("LaurentSeriesRing with a count of 0 is not available in sagebrush yet")
        return src
    if n >= 2:
        if len(src) == n and src.isalpha():
            return src[0]
        _check_generated(src + "0")
        return src + "0"
    _check_generated(src)
    if laurent:
        raise TypeError("Input does not coerce to any of the expected rings.")
    return src


def _series_names(name, arg2, names, default_prec, laurent=False):
    """(first name, multivariate, default_prec): the arguments of a series
    ring read as Sage 10.10 reads them (probed as a black box), every name
    checked before any ring is built.  names= wins over name; several names
    ('x,y', ['x', 'y']) are a multivariate ring, arg2 then its count; a count
    before a string (PowerSeriesRing(QQ, 2, 'x')) is one too, only its first
    name made, never the list; otherwise one name, and a count in name is
    the default precision (LaurentSeriesRing(QQ, 2, names='x'))."""
    if names is None:
        names = name if name is not None else "x"
    if (isinstance(names, (list, tuple)) and len(names) > 1) or (isinstance(names, str) and "," in names):
        flat = _multi_names(names)
        if isinstance(arg2, int) and arg2 >= 0 and len(flat) != arg2:
            raise IndexError("the number of names must equal the number of generators")
        return flat[0], True, (12 if default_prec is None else default_prec)
    if isinstance(arg2, str) and isinstance(names, int):
        return _first_counted(names, arg2, laurent), True, (12 if default_prec is None else default_prec)
    if arg2 is not None:
        default_prec = arg2
    elif default_prec is None:
        default_prec = 20
    if isinstance(name, int):
        default_prec = name
    first = _one_name(names)
    if default_prec < 0:
        raise ValueError("default_prec (= %s) must be nonnegative" % (default_prec,))
    return first, False, default_prec


def PowerSeriesRing(base, name=None, arg2=None, names=None, sparse=False, default_prec=None, **kwds):
    """The ring of power series over base.

    EXAMPLES::

        sage: R.<T> = PowerSeriesRing(GF(7)); R
        Power Series Ring in T over Finite Field of size 7
        sage: f = T + 3*T^2 + T^3 + O(T^4); f^3, 1/f
        (T^3 + 2*T^4 + 2*T^5 + O(T^6), T^-1 + 4 + T + O(T^2))
    """
    name, multi, default_prec = _series_names(name, arg2, names, default_prec)
    if multi:
        # (Sage: a multivariate power series ring, PowerSeriesRing(QQ, 'x,y') or (QQ, 1, 'x'))
        raise NotImplementedError("multivariate power series rings are not available in sagebrush yet")
    _check_implementation(base, kwds.get("implementation"))
    key = ("P", id(base), str(name), int(default_prec), bool(sparse))
    if key not in _RINGS:
        _RINGS[key] = SeriesRing_(base, str(name), int(default_prec), False, bool(sparse))
    return _RINGS[key]


def _check_implementation(base, impl):
    """Sage's implementations of the underlying polynomials: None, 'pari' and 'generic'; another
    name is refused (it was ignored)."""
    if impl is None or impl in ("pari", "generic"):
        return
    if impl == "mpoly":
        raise AssertionError()
    raise ValueError("unknown implementation %r for dense polynomial rings over %r" % (impl, base))


def LaurentSeriesRing(base, name=None, arg2=None, names=None, sparse=False, default_prec=None, **kwds):
    """The ring of Laurent series over base.

    EXAMPLES::

        sage: R.<x> = LaurentSeriesRing(QQ); R
        Laurent Series Ring in x over Rational Field
        sage: 1/(1 - x) + O(x^10)
        1 + x + x^2 + x^3 + x^4 + x^5 + x^6 + x^7 + x^8 + x^9 + O(x^10)
    """
    # (as Sage: every name is checked, and the ring is in the first one,
    # LaurentSeriesRing(QQ, 'x,y') in x and (QQ, 2, 'x') in x0)
    name, multi, default_prec = _series_names(name, arg2, names, default_prec, laurent=True)
    _check_implementation(base, kwds.get("implementation"))
    key = ("L", id(base), str(name), int(default_prec), bool(sparse))
    if key not in _RINGS:
        _RINGS[key] = SeriesRing_(base, str(name), int(default_prec), True, bool(sparse))
    return _RINGS[key]


from _parents import ParentMethods as _ParentMethods, series_member as _series_member  # Sage's generic parent methods (defaults)
class SeriesRing_(_ParentMethods):
    """A power series ring or Laurent series ring.

    EXAMPLES::

        sage: R.<t> = PowerSeriesRing(QQ, default_prec=10); R.default_prec()
        10
    """

    @property
    def cardinality(self):
        # Sage's series rings have no cardinality (AttributeError), so the parent defaults' one is hidden
        raise AttributeError("'%s' object has no attribute 'cardinality'" % type(self).__name__)

    def __init__(self, base, name, default_prec, laurent, sparse=False):
        self._base, self._name, self._dp, self._laurent = base, name, default_prec, laurent
        self._sparse = sparse  # (a sparse ring is another ring, printed so, as Sage's)
        sa = _sa()
        self._exact = base is sa.QQ or base is sa.ZZ
        # (coefficients in an unramified extension of Qp or Zp: 1 or 2, else 0; only there is an O(p^n) left out: _hazy)
        self._unramified = _unramified(base)

    def __setstate__(self, state):
        self.__dict__.update(state)
        if "_unramified" not in state:
            self._unramified = _unramified(self._base)  # (a ring that was saved before it had this)

    def __getitem__(self, names):
        """A ring over this one: QQ[['s']][['w']], power series in w.

        EXAMPLES::

            sage: S.<s> = QQ[[]]; T.<w> = S[[]]; T; 1/(1 - T(s)*w) + O(w^3)
            Power Series Ring in w over Power Series Ring in s over Rational Field
            1 + s*w + s^2*w^2 + O(w^3)
        """
        import _sage_poly
        return _sage_poly._bracket_ring(self, names)

    def _div(self, a, b):
        """a / b in the base ring (exactly for rationals; over ZZ only an
        exact quotient: 1/2 is not a coefficient of ZZ[[x]])."""
        if self._exact:
            from _sage_poly import _norm
            q = _F(a) / _F(b)
            if self._base is _sa().ZZ and q.denominator != 1:
                raise ArithmeticError("%s/%s is not in Integer Ring (use a series ring over QQ)" % (a, b))
            return _norm(q)
        if _is_padic(self._base) and not self._base._field:
            # stay in Zp: b is a unit there (inverse() checks)
            return a * self._base(b).inverse_of_unit()
        if type(b).__name__ == "PolynomialInexact" and b.degree() == 0:
            # (a number of the base RR['a']: a coefficient over it times the number's
            # inverse, as Sage's series over RR['a'] divided by RR(1.5))
            return a / b[0]
        if _series_base(self._base) or type(self._base).__name__ == "_FractionField" or _is_extension(self._base) and not self._base._field:
            # (a may be the number 1; the quotient by a unit is in the ring)
            return self._base(self._base(a) / self._base(b))
        if _poly_base(self._base) or type(self._base).__name__ in ("_TowerRing", "PolynomialRing_padic_"):
            # (1/t over GF(5)['p'] has the polynomial 1, not a fraction, for its coefficient)
            if _is_unit(b, self._base):
                return self._base(a) * _unit_inverse(b, self._base)
            q = a / b
            try:
                return self._base(q)
            except (TypeError, ValueError, ArithmeticError):
                return q
        return a / b

    def __repr__(self):
        return "%s%s Series Ring in %s over %r" % ("Sparse " if self._sparse else "", "Laurent" if self._laurent else "Power", self._name, self._base)

    def _latex_(self):
        return "%s[[%s]]" % (getattr(self._base, "_latex_", lambda: repr(self._base))(), self._name)

    def __eq__(self, o):
        """Equal rings have the same default precision too, as Sage's; elements of rings that differ
        only in it meet and compare (_same_ring).

        EXAMPLES::

            sage: R = PowerSeriesRing(QQ, 't', default_prec=5); S = PowerSeriesRing(QQ, 't')
            sage: R == S, R == PowerSeriesRing(QQ, 't', default_prec=5), R.gen() == S.gen(), R.gen() in S
            (False, True, True, True)
        """
        return isinstance(o, SeriesRing_) and _same_ring(self, o) and self._dp == o._dp and self._base == o._base

    def __hash__(self):
        return hash((repr(self._base), self._name, self._laurent, self._sparse))

    def base_ring(self):
        """The ring of coefficients.

        EXAMPLES::

            sage: QQ[['x']].base_ring()
            Rational Field
        """
        return self._base

    def variable_name(self):
        """The name of the variable.

        EXAMPLES::

            sage: QQ[['x']].variable_name()
            'x'
        """
        return self._name

    def default_prec(self):
        """The default precision.

        EXAMPLES::

            sage: PowerSeriesRing(QQ, 'x', default_prec=5).default_prec()
            5
        """
        return _sa().Integer(self._dp)

    def gen(self, i=0):
        """The variable.

        EXAMPLES::

            sage: QQ[['x']].gen()
            x
        """
        return Series(self, 1, [self._one()], None)

    def gens(self):
        """(the variable,).

        EXAMPLES::

            sage: QQ[['x']].gens()
            (x,)
        """
        return (self.gen(),)

    def _first_ngens(self, k):
        return (self.gen(),)[:k]

    def ngens(self):
        """1.

        EXAMPLES::

            sage: QQ[['x']].ngens()
            1
        """
        return 1

    def is_exact(self):
        """False.

        EXAMPLES::

            sage: QQ[['x']].is_exact()
            False
        """
        return False

    def is_field(self, proof=True):
        """Whether this is a field (Laurent series over a field).

        EXAMPLES::

            sage: QQ[['x']].is_field(), LaurentSeriesRing(QQ, 'x').is_field()
            (False, True)
        """
        return self._laurent and (type(self._base).__name__ == "_SymbolicRing" or self._base.is_field())

    def laurent_series_ring(self):
        """The Laurent series ring with the same variable.

        EXAMPLES::

            sage: QQ[['x']].laurent_series_ring()
            Laurent Series Ring in x over Rational Field
        """
        return LaurentSeriesRing(self._base, self._name, self._dp, sparse=self._sparse)

    def power_series_ring(self):
        """The power series ring with the same variable.

        EXAMPLES::

            sage: LaurentSeriesRing(QQ, 'x').power_series_ring()
            Power Series Ring in x over Rational Field
        """
        return PowerSeriesRing(self._base, self._name, self._dp, sparse=self._sparse)

    def characteristic(self):
        """The characteristic of the base ring.

        EXAMPLES::

            sage: PowerSeriesRing(GF(7), 'T').characteristic()
            7
        """
        return _sa().Integer(self._base.characteristic()) if hasattr(self._base, "characteristic") else 0  # (intervals)

    def zero(self):
        """0.

        EXAMPLES::

            sage: QQ[['x']].zero()
            0
        """
        return Series(self, 0, [], None)

    def one(self):
        """1.

        EXAMPLES::

            sage: QQ[['x']].one()
            1
        """
        return self(1)

    def _one(self):
        return self._base(1)

    def _zero(self):
        return self._base(0)

    def __call__(self, x=0, *args, **kwds):
        """Convert x (a number, polynomial, series, list of coefficients):
        R(x, prec) for a power series ring, L(x, n, prec) = x t^n + O(t^prec)
        for a Laurent series ring (n is where the coefficients start, not a
        precision: Sage's).

        EXAMPLES::

            sage: R.<t> = QQ[[]]; R([1, 2, 3]), R(1/(1 - t)), R(5)
            (1 + 2*t + 3*t^2, 1 + t + t^2 + t^3 + t^4 + t^5 + t^6 + t^7 + t^8 + t^9 + t^10 + t^11 + t^12 + t^13 + t^14 + t^15 + t^16 + t^17 + t^18 + t^19 + O(t^20), 5)
            sage: L.<u> = LaurentSeriesRing(QQ); L([1], -1), L([1, 2], -1), L([1], 3)
            (u^-1, u^-1 + 2, u^3)
            sage: R({1: 1, 3: 2}), L({-1: 1})
            (t + 2*t^3, u^-1)

        A symbolic expression converts by the ring's own variable, but doesn't mix with a series,
        a symbolic constant neither::

            sage: S.<q> = QQ[[]]; S(SR.var('q')^2 + 1), q == SR.var('q'), q == SR.var('v')
            (1 + q^2, False, False)
            sage: S(SR(3)), q + 3 == q + S(SR(3)), S(3) == SR(3)
            (3, True, False)

        Arguments beyond those are refused, as Sage's (they were dropped)::

            sage: for f in (lambda: L([1], 0, 4, 5), lambda: R([1], 2, prec=3)):
            ....:     try:
            ....:         f()
            ....:     except TypeError:
            ....:         print("TypeError")
            TypeError
            TypeError

        A dict's exponent span is admitted before its coefficient list is made::

            sage: try:
            ....:     R({0: 1, 10^12: 1})
            ....: except MemoryError as e:
            ....:     print(type(e).__name__, e.allowance_for)
            SagebrushMemoryError one series
        """
        if self._laurent:
            # (Sage's signatures, (x, n=0, prec=infinity) and (f, prec=infinity, check=True): an
            # extra argument, or one given twice, is a TypeError, not dropped)
            n, prec = _laurent_args(*args, **kwds)
            if prec is not None:
                from _sage_series_coerce import refuse_precision
                refuse_precision(x, self)
            r = self._element(x, None)
            if type(x) is Series and (self._unramified or x._unsaid):
                r = self._in_padic(r, x)
            if self._unramified and type(x) is Series and x._R._base is self._base:
                r._from(x)
            n = int(n)
            if n:
                r = r.shift(n)
            return r.add_bigoh(prec) if prec is not None else r
        prec = _power_args(*args, **kwds)
        r = self._element(x, prec)
        if type(x) is Series and (self._unramified or x._unsaid):
            r = self._in_padic(r, x)
        return r._from(x) if self._unramified and type(x) is Series and x._R._base is self._base else r

    def _in_padic(self, r, x):
        """r, the series x converted, between a ring over Qp or Zp, which writes each O(p^n), and one that does not."""
        A, B = x._R._base, self._base
        if not (x._unsaid and _is_padic(B) or self._unramified and _is_padic(A)):
            return r
        known = {} if x._apart() else r._known()
        lost = {e: B(c) for e, c in x._known().items() if e not in known and (r._prec is None or e < r._prec)}
        return Series(self, r._v, r._c, _minp(r._prec, x._prec), type(x._unsaid or r._unsaid or {})({**(r._unsaid or {}), **lost}), r._whole) if lost or x._unsaid else r

    def _element(self, x, prec):
        """x converted, to precision prec."""
        if getattr(type(x), "_is_vector", False) and _over_number_field(self._base):
            return Series(self, 0, [self._base(x)], prec)
        if type(x) is _F and _symbols_in_x(self):
            raise TypeError("unable to convert the fraction %s to an element of %r" % (x, self))
        if type(x) is not Series and (zero := _residue_beside_symbols(self, x, "+")) is not None:
            if not zero:
                raise TypeError("no conversion of %r into %r: symbols and residues don't meet" % (x.parent(), self))
            x = 0
        if type(x).__name__ == "_SeriesPolynomial":
            from _sage_series_coerce import polynomial_over_series
            r = polynomial_over_series(x, self)
            if r is not None:
                return r.add_bigoh(prec) if prec is not None else r
        if type(x) is Series or type(x).__name__ in ("MPolynomial", "MFraction", "FractionFieldElement", "_TowerPolynomial") or _poly_elt(x):
            from _sage_series_coerce import converted
            r = converted(x, self, prec) if getattr(x, "_R", None) is not self else None
            if r is not None:
                return r
        if isinstance(x, Series):
            from _sage_series_coerce import _holds_series
            if x._R is self:
                r = x
            elif x._R is self._base or _inner_variable(self, x._R) and _holds_series(self._base, x._R):
                # (a coefficient, in the other variable: S(s) over QQ[[s]] is s, not y)
                r = Series(self, 0, [self._base(x)], None)
            elif x._prec is None and _inner_variable(self, x._R) and (c := self._attempt(x)) is not None:
                r = Series(self, 0, [c], None)
            else:
                if not self._laurent and (x._v < 0 or x._R._laurent and _over_number_field(self._base)):
                    raise TypeError("self is not a power series")
                if x._R._laurent and any(x._c) and type(x._R._base).__name__ == "SeriesRing_" and type(self._base).__name__.startswith("PolynomialRing_"):
                    # (Laurent series over QQ[[x]] give none over QQ['x'], though QQ['x'](QQ[[x]].gen()) is x)
                    raise TypeError("unable to convert %r to an element of %r" % (x, self))
                r = Series(self, x._v, [self._symbol(c) for c in x._c], x._prec, x._unsaid and {e: self._symbol(c) for e, c in x._unsaid.items()})
            return r.add_bigoh(prec) if prec is not None else r
        if isinstance(x, (list, tuple)):
            if type(x).__name__ == "_ContinuedFraction":
                return x._element_of(self)
            r = Series(self, 0, [self._coefficient(c) for c in x], None)
            return r.add_bigoh(prec) if prec is not None else r
        if isinstance(x, dict):
            # (exponent: coefficient, as Sage's R({1: 1}), x; it was converted as a scalar)
            if not x:
                r = Series(self, 0, [], None)
            else:
                lo = min(int(e) for e in x)
                if lo < 0 and not self._laurent:
                    raise ValueError("series has negative valuation")
                span = max(int(e) for e in x) - lo + 1
                # (the dense coefficient list spans the exponents, admitted first: R({10^9: 1}) is a
                # 10^9-slot list from a one-entry dict)
                _admit_slots(span, "a series from a dict of exponents")
                c = [self._base(0)] * span
                for e, a in x.items():
                    c[int(e) - lo] = self._coefficient(a)
                r = Series(self, lo, c, None)
            return r.add_bigoh(prec) if prec is not None else r
        if _is_symbolic(x):
            from _sage_series_coerce import from_symbolic
            r = from_symbolic(x, self)
            return r.add_bigoh(prec) if prec is not None else r
        # an element of the base (or of a ring that coerces into it) is a constant, whatever its
        # variable is called (a in QQ['a'][[x]], and x in QQ['x'][[x]]: Sage's a*x, x*x); another
        # polynomial in the series variable gives its coefficients, one in another variable is
        # converted by the base
        from _sage_common_ring import beside_symbols, value_beside_symbols
        if beside_symbols(self, x):
            r = value_beside_symbols(self, x)
            return r.add_bigoh(prec) if prec is not None else r
        if type(x).__name__ == "MPolynomial" and not _coerces_base(x, self._base):
            r = self._by_variables(x)
            return r.add_bigoh(prec) if prec is not None else r
        if hasattr(x, "list") and self._by_coefficients(x):
            r = Series(self, 0, [self._coefficient(c) for c in x.list()], None)
            return r.add_bigoh(prec) if prec is not None else r
        if type(x).__name__ == "_SeriesPolynomial":
            if not x.is_constant():
                raise TypeError("%s is not a constant polynomial" % (x,))
            try:
                x = Series(self, 0, [self._base(x[0])], None)
            except (TypeError, ValueError):
                x = x[0]
            return self._element(x, prec)
        if (type(x).__name__ == "MFraction" and (_symbolic_base(self._base) or not _coerces_base(x, self._base))
                or type(x).__name__ == "FractionFieldElement" and not (type(x.numerator()).__name__ == "_TowerPolynomial" and self._in_base(x))):
            n = x.numerator()
            if type(n).__name__ == "_SeriesPolynomial":
                from _sage_series_coerce import refuse_pole
                refuse_pole(x, self)
            try:
                # (0/y of polynomials in several variables converts where 1/y does)
                r = None
                if n or type(x).__name__ == "MFraction" and not _series_base(self._base):
                    num, den = self(n if n else 1), self(x.denominator())
                    if prec is not None and not _infinite(prec) and num._c and len(den._c) > 1:
                        # (the quotient to the precision asked, more than the default one too)
                        den = den.add_bigoh(den._v + max(1, _whole(prec) + den._v - num._v))
                    r = self._own(num if x.denominator() == 1 else num / den, x)
                r = r if n else Series(self, 0, [], None)
            except (ArithmeticError, ValueError, NotImplementedError) as e:
                # (1/x over RR['x'], whose field of fractions isn't there, is no series over it in any case)
                if type(n).__name__ not in ("MPolynomial", "_SeriesPolynomial") and type(e) is not ArithmeticError and not (isinstance(e, NotImplementedError) and _rounded_polynomials(self._base)):
                    raise
                raise TypeError("unable to convert %s to an element of %r" % (x, self)) from None
            if _residue_fraction(x) and not self.characteristic() and (r._v < 0 or r._v + len(r._c) > 1):
                # (a polynomial over GF(7) has its coefficients lifted, a fraction not)
                raise TypeError("unable to convert %s to an element of %r" % (x, self))
            return r.add_bigoh(prec) if prec is not None else r
        c = self._symbol(x)
        r = Series(self, 0, [c], None)
        return r.add_bigoh(prec) if prec is not None else r

    def _symbol(self, x):
        """x in the base; over SR, or polynomials and series over it, polynomials, fractions and series over numbers are
        symbolic constants."""
        if type(x).__name__ in ("MFraction", "FractionFieldElement", "_TowerPolynomial") and type(self._base).__name__ == "_SymbolicRing":
            from _sage_series_coerce import symbols
            return symbols(x)
        from _sage_series_coerce import constant_beside_symbols
        c = constant_beside_symbols(self._base, x)
        return self._base(x) if c is None else c

    def _attempt(self, x):
        """x in the base, or None."""
        try:
            return self._base(x)
        except (TypeError, ValueError, ArithmeticError):
            return None

    def _own(self, r, x):
        """The quotient r, to which x converts, as an element of this ring: division may lead to Laurent series
        or to fractions of the coefficients, and what doesn't lie in this ring is refused.

        rewritten from public sources: printed answers of Sage 10.10.

        EXAMPLES::

            sage: t = QQ['t'].gen(); S = QQ[['t']]; f = S((t + t^2)/(2*t)); f, f.parent() is S
            (1/2 + 1/2*t, True)
            sage: try: S(1/t)
            ....: except TypeError as e: print(e)
            unable to convert 1/t to an element of Power Series Ring in t over Rational Field
        """
        # (Sage has 1/x as t^-1 only where the coefficients of the polynomials are this ring's own, as QQ['x'] for
        # Laurent series over QQ, Q[y][x] for those over Q[y])
        n = x.numerator()
        poles = self._laurent and _same_ring(n.parent().base_ring(), self._base)
        if poles or (r._v >= 0 if any(not _is_zero(c) for c in r._c) else r._prec is None or r._prec >= 0):
            if r._R is self and not any(type(c).__name__ == "FractionFieldElement" for c in (() if type(self._base).__name__ == "_FractionField" else r._c)):
                return r
            try:
                return Series(self, r._v, r._c if r._R is not self and _same_ring(r._R._base, self._base) else [self._base(c) for c in r._c], r._prec, r._unsaid and {e: self._base(c) for e, c in r._unsaid.items()})
            except (TypeError, ValueError, ArithmeticError):
                pass
        raise TypeError("unable to convert %s to an element of %r" % (x, self))

    def _coefficient(self, c):
        """c in the base; an element of GF(p) that the base does not take, by its integer lift
        (Sage's S(GF(5)['x'].gen()) over K['x'] is the series x) unless Sage refuses it too
        (_takes_lifts: 3 of GF(5) is no element of GF(4))."""
        if _is_symbolic(c):
            from _sage_series_coerce import from_symbolic
            return from_symbolic(c, self._base)
        if not isinstance(c, int) and _symbolic_base(self._base):
            return self._symbol(c)
        if type(c).__name__ in ("FractionFieldElement", "MFraction") and hasattr(c.numerator(), "degree") and c.numerator().degree() > 0 and (
                type(self._base).__name__ == "MPolynomialRing_" and _rounded(self._base) and not _same_ring(c.numerator().parent(), self._base)
                or _residue_fraction(c) and c.denominator() == 1 and not self.characteristic()
                and type(self._base).__name__ not in ("_FractionField", "MPolynomialRing_")):
            # (x of Frac(QQ['x']) is no coefficient over RR['x,y'], nor that of Frac(GF(7)['x']) one over QQ['x'])
            raise TypeError("unable to convert %s to an element of %r" % (c, self._base))
        if type(c).__name__ == "FractionFieldElement" and type(self._base).__name__ != "_FractionField" and c.denominator() == 1:
            c = c.numerator()  # (y of Frac(QQ['y']) is the polynomial y for QQ['x']['y'])
        try:
            return self._base(c)
        except (TypeError, ValueError):
            if type(c).__name__ == "IntegerMod_int" and hasattr(c, "lift") and _takes_lifts(_bottom_ring(self)):
                return self._base(c.lift())
            raise

    def _in_base(self, x):
        """Whether x, over polynomials in two levels, lies in the base with its variables in their order."""
        from _sage_common_ring import lies_in
        P = x.parent()
        if _symbolic_base(P):
            # (SR['t'] is no part of SR: its polynomials are series by their coefficients)
            return lies_in(P.ring() if type(P).__name__ == "_FractionField" else P, self._base)
        if type(P).__name__ == "_TowerRing" and _polynomials_lie_in(P, self._base):
            return True
        return _symbolic_base(self._base) or lies_in(P, self._base)  # (symbolic coefficients take every variable)

    def _by_coefficients(self, x):
        """Whether S(x) has the coefficients of the polynomial x in one variable as its own: when x doesn't lie in
        the base, whatever its variable is called.

        rewritten from public sources: printed answers of Sage 10.10.

        EXAMPLES::

            sage: t = SR['t'].gen(); a = var('a'); S = PowerSeriesRing(SR, 't', default_prec=3); S((a + t)/(1 - t))
            a + (a + 1)*t + (a + 1)*t^2 + O(t^3)
            sage: y = QQ['y'].gen(); QQ['x']['y'][['t']](y), QQ['x'][['t']](y)
            (y, t)
        """
        if type(x).__name__ == "_TowerPolynomial":
            return not self._in_base(x)
        if not self._var_poly(x):
            return False
        from _sage_common_ring import lies_in
        B = self._base
        return not (_poly_elt(x) and _tower_under(B) and lies_in(x.parent(), B.ring() if type(B).__name__ == "_FractionField" else B))

    def _by_variables(self, x):
        """The polynomial x in several variables, which doesn't lie in the base: the variable called as the series is
        the series variable, the others are those of the base with their names.  Only where the base has all the
        variables, and that one as its outer variable, are they all of the base: y in Frac(QQ['x']['y'])[['y']].

        rewritten from public sources: printed answers of Sage 10.10.

        EXAMPLES::

            sage: x, y = QQ['x,y'].gens(); S = PowerSeriesRing(Frac(QQ['y']), 'x', default_prec=2); S(x/y), S(1/(x + y))
            (1/y*x, 1/y - 1/y^2*x + O(x^2))
            sage: S = PowerSeriesRing(PowerSeriesRing(QQ['x'], 'y'), 'x'); S(x*y)[1], S(x)[1], S(y)[0]
            (y, 1, y)
        """
        from _sage_series_coerce import _under, base_variables, constant_in_series, holds_polynomials, in_one_variable, is_number_ring
        names = [str(n) for n in _names(x.parent())]
        own = None if holds_polynomials(self._base, names, x.parent().base_ring()) else self._name
        if self._name in names and _series_base(self._base):
            own = None if constant_in_series(self._base, names, self._name, x.parent().base_ring()) else self._name
        elif own is None and _tower_under(self._base) and self._name in names:
            B = self._base.ring() if type(self._base).__name__ == "_FractionField" else self._base
            own = None if self._name in [str(n) for n in _names(B)] else self._name
        symbols = _symbolic_base(x.parent()) and _symbolic_base(self._base)
        if own in names and len(names) == 2 and (is_number_ring(x.parent().base_ring()) or symbols and type(self._base).__name__ != "_SymbolicRing"):
            return Series(self, 0, in_one_variable(x, self, names.index(own)), None)
        if own not in names and not symbols:
            try:
                return Series(self, 0, [self._base(x)], None)
            except (TypeError, ValueError):
                pass  # (by the names, below)
        terms, gens = x.dict(), {}
        K, last = x.parent().base_ring(), _under(self._base)[-1]
        if not is_number_ring(K) and _finite(last) and int(last.order()) != int(last.characteristic()) and not _ring_coerces(K, self._base):
            raise TypeError("unable to convert %s to an element of %r" % (x, self))  # (GF(9) takes no variable)
        if any(k for e in terms for n, k in zip(names, e) if n != own):
            gens = base_variables(self._base)
        c = {}
        for e, a in terms.items():
            a, at = self._coefficient(a), 0
            for n, k in zip(names, e):
                if n == own:
                    at = int(k)
                elif k:
                    if n not in gens:
                        raise TypeError("unable to convert %s to an element of %r" % (x, self))
                    a = a * gens[n] ** k
            c[at] = c[at] + a if at in c else a
        n = max(c, default=-1) + 1
        _admit_slots(n, "a polynomial as a series")
        return Series(self, 0, [c.get(k, self._base(0)) for k in range(n)], None)

    def _var_poly(self, x):
        """Whether x is a polynomial in the series variable that is not an element of the base
        (nor of a ring that coerces into it): it converts by its coefficients, not as a scalar."""
        if type(x).__name__ == "_TowerPolynomial" and not x.parent()._symbolic:
            return not self._in_base(x)
        if _polynomial(x):
            # (a polynomial that does not coerce into the base gives its coefficients, whatever its
            # variable: Sage's S(QQ['y'].gen()) over K['x'] is the series x; one that coerces into
            # SR or Frac(QQ['x']) is a constant, _coerces_base)
            return not _coerces_base(x, self._base)
        return (hasattr(x, "list") and hasattr(x, "degree") and hasattr(x, "parent") and not isinstance(x, (int, _F))
                and not _coerces_into(x, self._base) and _variable_of(x) in (None, self._name))

    def __contains__(self, x):
        """Whether x is an element of this ring.  A Laurent series is no element of a ring of power series, one
        without negative powers neither, but where the coefficients hold it.

        rewritten from public sources: printed answers of Sage 10.10.

        EXAMPLES::

            sage: z = LaurentSeriesRing(QQ, 'z').gen(); R = QQ[['z']]
            sage: 1 + z + O(z^3) in R, 1 + z in R, R(1 + z + O(z^3)) in R, R.gen() in z.parent()
            (False, False, True, True)
            sage: 1 + I in CC[['z']], 1 + I in QuadraticField(-1, 'j')[['z']], 1 + I in R
            (True, True, False)
        """
        z = _gaussian_number(self, x)
        if z is not x:
            from _sage_series_coerce import converter, embeds
            K, i = _numbers_under(self), z.parent().gen()
            try:
                if embeds(K) and converter(i.parent(), K)(i) is not None:
                    return True  # (a + b*I, where the coefficients have the number I)
            except NotImplementedError:
                pass
        if _foreign_symbol(x, self._base):
            return False  # (a symbolic q converts, but is not equal to the series q)
        if not self._laurent and not _is_extension(self._base) and (_is_extension(x._R._base) if isinstance(x, Series) else type(x).__name__ in _PADIC[1:]):
            return False  # (as Sage: an extension's elements and series convert, but none is in a power series ring over ZZ, QQ, Zp or Qp)
        if isinstance(x, Series) and not self._laurent and _is_extension(self._base) and (_poly_base(x._R._base) or _series_base(x._R._base)):
            return False  # (as Sage: the series 1 over QQ['a'] converts, but is in the ring of Laurent series alone)
        if isinstance(x, Series) and not self._laurent:
            if x._R._laurent:
                from _sage_series_coerce import _holds_series
                if not _holds_series(self._base, x._R):
                    return False
            B, S = _bottom_ring(self), _bottom_ring(x._R)
            T = _residue_ring(B, S) if _residues(S) else False
            if T is not False and T != B:
                return False  # (nor is a series over GF(2), which converts by its lift, one over ZZ or Z/4)
        if (type(x).__name__ in ("FractionFieldElement", "MFraction", "_TowerPolynomial") or _polynomial(x)) and _over_fractions(x.parent()):
            r = self._has_fraction(x)
            if r is not None:
                return r
        elif _polynomial(x) or type(x).__name__ == "_TowerPolynomial":
            r = _polynomials_lie_in(x.parent(), self._base)
            if r or r is False and _names(x.parent()) != (self._name,) and x.degree() > 0:
                return r  # (beside rounded numbers the ring of x alone decides, but for a constant)
        return _series_member(self, x)

    def _has_fraction(self, x):
        """Whether the fraction x of polynomials, or the polynomial x over such fractions, is an element of this ring,
        None where its value decides.  Power series have those whose ring lies in the coefficients, Laurent series the
        polynomials among the fractions too, and by their value those in the series variable over numbers.

        rewritten from public sources: printed answers of Sage 10.10.

        EXAMPLES::

            sage: L = LaurentSeriesRing(RR['x,y'], 't'); F = Frac(QQ['x']); x = F.gen(); y = F['y'].gen()
            sage: [p in L for p in (x, 1/x, y, F['y'](x), F['y'](2))]
            [True, False, False, False, True]
            sage: [p in RR['x,y'][['t']] for p in (x, y, F['y'](x), QQ['x'].gen())]
            [False, False, False, True]
            sage: t = Frac(QQ['t']).gen(); [p in LaurentSeriesRing(QQ, 't') for p in (t, 1/t, 1/(1 + t))], t in QQ[['t']]
            ([True, True, True], False)
        """
        from _sage_series_coerce import _bottom, _is_fraction_field
        P, B, one = x.parent(), self._base, hasattr(x, "denominator") and _is_fraction_field(x.parent())
        name = self._name in map(str, _names(P.ring() if one else P))
        if name and (not one or self._laurent and not (_poly_base(B) or _rounded_polynomials(B) or type(B).__name__ == "_TowerRing")):
            return None
        if _lies(P, B):
            return True
        if not self._laurent:
            return False
        if one:
            n, d = x.numerator(), x.denominator()
            if d.degree() > 0 or n.degree() > 0 and not _lies(P.ring(), B):
                return False
            return True if d == 1 and n.degree() > 0 else None  # (x/2 of Frac(ZZ['x']) by its value)
        if x.degree() > 0:
            return False
        c, several = x.constant_coefficient(), type(B).__name__ == "MPolynomialRing_"
        levels = _levels(P) if type(P).__name__ == "_TowerRing" else [*map(str, _names(P))]
        over = _levels(B) if type(B).__name__ == "_TowerRing" else [*map(str, _names(B))] if _poly_base(B) else []
        ordered = [n for n in over if n in levels] == [n for n in levels if n in over]
        if not hasattr(c, "denominator") or not hasattr(c.numerator(), "degree") or c.denominator() == 1 and c.numerator().degree() <= 0:
            return several and ordered and set(map(str, _names(P))) <= set(over) and _numbers_lie_in(_bottom(P), _numbers_under(B)) or None
        # (x over QQ['x,y'] by its value, over QQ['x'] and RR['x,y'] not)
        return False if _rounded(B) and (several or not ordered or _is_fraction_field(B)) or _poly_base(B) and not several or _rounded_polynomials(B) else None


def _takes_lifts(B):
    """Whether an element of GF(p) goes to the ring B by its integer lift where B has no map of its
    own: not to AA, QQbar, a finite field that isn't prime, or the p-adic numbers of another prime."""
    sa = _sa()
    return not (B is sa.AA or B is sa.QQbar or _is_padic(B) or type(B).__name__ == "FiniteField_ext")


def _same_ring(A, B):
    """Whether two coefficient or series rings have the same elements: they are equal, or series rings
    that differ in their default precisions alone."""
    if A is B:
        return True
    if isinstance(A, SeriesRing_) and isinstance(B, SeriesRing_):
        return (A._name, A._laurent, A._sparse) == (B._name, B._laurent, B._sparse) and _same_ring(A._base, B._base)
    return A == B


def _series_base(B):
    """Whether the coefficient ring B is itself a ring of series."""
    return isinstance(B, SeriesRing_)


def _inner_variable(R, P):
    """Whether the series ring P is in the variable of a ring of series under R's coefficients, not in R's."""
    import _sage_common_ring as _r
    B = R._base
    while P._name != R._name and (_series_base(B) or _r.layered(B)):
        if P._name in [str(n) for n in _names(B)]:
            # (P's own coefficients must be under it: y of k[z][[y]] is no coefficient over k[[y]])
            try:
                return set(_r._all_names(P._base)) <= {n for _, names in _r.describe(B, _r.layered)[1] for n in names}
            except NotImplementedError:
                return True
        B = B.base_ring()
    return False


def _nested(R, c):
    """The series c as an element of R, when its ring is R or a ring under R's coefficients, but for the
    default precision, which is then R's (as Sage's coercion has it); else None."""
    if _same_ring(R, c._R):
        return Series(R, c._v, c._c, c._prec, c._unsaid)
    c = _nested(R._base, c) if _series_base(R._base) else None
    return None if c is None else Series(R, 0, [c], None)


def _constant_in(R, c):
    """The series c as a constant of R, or of a ring in R's variable over c's own ring."""
    k = _nested(R, c)
    if k is not None:
        return k
    return Series((LaurentSeriesRing if R._laurent else PowerSeriesRing)(c._R, R._name, R._dp, sparse=R._sparse), 0, [c], None)


def _reject_pole(R, o):
    """Fractions over ZZ in the series variable need a denominator nonzero at zero."""
    return (type(o).__name__ == "FractionFieldElement" and o._den.base_ring() is _sa().ZZ
            and o._den.variable_name() == R._name and not o._den[0])


def _defers(s, o):
    """Whether o is a polynomial in two levels, or a fraction of such ones,
    and no coefficient of the series s: its own operators decide.

    EXAMPLES::

        sage: T = QQ['x']['y']; t = QQ[['x']].gen(); w = T[['w']].gen(); (t + T(3)).parent(), T.gen()*w, t/T.gen()
        (Univariate Polynomial Ring in y over Power Series Ring in x over Rational Field, y*w, x/y)
    """
    f = getattr(o, "_num", o)
    if type(f).__name__ not in ("_TowerPolynomial", "_SeriesPolynomial") or f._ring._symbolic:
        return False
    B = s._R._base
    import _sage_common_ring
    if _sage_common_ring.over_symbols(s._R, o.parent()):
        return False
    known = type(f).__name__ == "_TowerPolynomial" and _knows(s._R, f._ring._name)
    if known and (_sage_common_ring.involved(B) or _sage_common_ring.outer_variable(s._R, o.parent())):
        # (coefficients with fractions; x of k[y][x] beside a series in x over k[x,y] or k[x][y], the series
        # variable: the common ring, by the names of the variables)
        return False
    if type(f).__name__ == "_TowerPolynomial" and (f._ring._name == s._R._name and (_series_base(B) or f._ring._field or f is not o)
                                                   or type(B).__name__ == "_TowerRing" and sorted(_levels(B)) == sorted(_levels(f._ring))):
        # (y of k[x][y] beside a series in y over k[[x]], y/x beside one in y over k[x] or one over k[x][y]: a ring of
        # series holds both; not z of k[x][z] beside a series in x over k[[y]], a polynomial over the series)
        return False
    if known and (
            type(B).__name__ == "_FractionField"
            or f is not o and type(B).__name__.startswith("PolynomialRing_") and str(B.variable_name()) in _levels(f._ring)):
        # (y of k[x][y] beside a series over Frac(k[y]), x/y beside one over k[y]: the common ring decides)
        return False
    return f._ring is not B and not _same_ring(o.parent(), B)


def _knows(R, name):
    """Whether name is the variable of the ring R of series or one of its coefficients'.  An outer variable that isn't
    stays outside: z of k[x][z] beside a series in x is in a ring of polynomials in z over the series.

    EXAMPLES::

        sage: f = Frac(QQ['y'])[['x']].gen(); z = QQ['x']['z'].gen(); f + z, f*z
        (z + x, x*z)
    """
    from _sage_common_ring import describe
    if name == R._name:
        return True
    try:
        return any(name in names for _, names in describe(R._base)[1])
    except NotImplementedError:
        return True


def _levels(T):
    """The variables of the ring T of polynomials in two levels, the inner ones first."""
    return [T._name] if T._symbolic else [*map(str, T._inner.variable_names()), T._name]


def _is_symbolic(o):
    """Whether o is a symbolic expression, a truncated symbolic series included."""
    return type(o).__name__ in ("Expression", "_SeriesExpr")


def _tower_under(B):
    """Whether B is a ring of polynomials over one of polynomials or series, or the fractions of such a ring."""
    from _sage_common_ring import layered
    B = B.ring() if type(B).__name__ == "_FractionField" else B
    return layered(B) and (layered(B.base_ring()) or _series_base(B.base_ring()))


def _gaussian_number(R, o):
    """The operand o beside series in R: a number a + b*I, a and b rational, that was made from I and rational numbers
    is an element of the number field Q(I), I the imaginary unit, though it is written as a symbolic expression.  Any
    other o, and every o beside symbolic coefficients, is returned as it is: SR(2)*I, sqrt(-4) and pi are symbolic.

    rewritten from public sources: printed answers of Sage 10.10.

    EXAMPLES::

        sage: q = CC[['q']].gen(); q + 2*I, (1 + I)*q - 1, q == 2*I
        (2.00000000000000*I + 1.00000000000000*q, -1.00000000000000 + (1.00000000000000 + 1.00000000000000*I)*q, False)
        sage: t = QQ[['t']].gen(); t/(2*I), (t + I^2).parent()
        (-1/2*I*t, Power Series Ring in t over Number Field in I with defining polynomial x^2 + 1 with I = 1*I)
        sage: vector([t, 1])*(1 + I), (1 + I)/(1 - t + O(t^3))
        (((I + 1)*t, I + 1), I + 1 + (I + 1)*t + (I + 1)*t^2 + O(t^3))
        sage: i = QuadraticField(-1, 'i').gen(); CC[['t']].gen() + i/2, (QQbar[['t']].gen()*(1 - i))[1]
        (0.500000000000000*I + 1.00000000000000*t, -I + 1)
        sage: for c in (pi, SR(2)*I, sqrt(-4)):
        ....:     try: t + c
        ....:     except TypeError: print("TypeError")
        TypeError
        TypeError
        TypeError
    """
    if type(o).__name__ != "Expression" or not getattr(o, "_gaussian", False) or _symbolic_base(R._base):
        return o
    from _sage_series_coerce import _quadratic
    K, (a, b) = _numbers_under(R), o._gaussian_value().list()
    q = _quadratic(K) if _number_field(K) else None
    if q is not None and q[:3] == (1, 0, -4):
        return K([a, b*q[3]])  # (Q(I) itself, whatever its generator, I or -I, is called)
    return _sa().QuadraticField(-1, "I")([a, b])


def _refuses_gaussian(R, z, op):
    """Whether series in R have no operation op with the number z = a + b*I (_gaussian_number) though z*x is defined for
    x in a larger ring: with polynomials over ZZ or QQ for coefficients z/x ("r/"), with their fractions z/x, and
    everything but == when b is not 0.

    rewritten from public sources: printed answers of Sage 10.10.

    EXAMPLES::

        sage: q = QQ['a'][['q']].gen(); (1 + q)/I
        -I - I*q
        sage: for f in (lambda: I/(1 + q), lambda: I + PowerSeriesRing(Frac(QQ['a']), 'q').gen()):
        ....:     try: f()
        ....:     except TypeError: print("TypeError")
        TypeError
        TypeError
    """
    B = R._base
    fractions = type(B).__name__ == "_FractionField"
    if not (fractions or _poly_base(B)) or _numbers_under(B) not in (_sa().ZZ, _sa().QQ):
        return False
    return op == "r/" or fractions and op != "==" and not z._is_rational()


def _symbolic_factor(R, o):
    """o as a factor or divisor of a series in R: over the symbolic ring a truncated symbolic series
    is one coefficient there (Sage's action), where R(o) and a sum expand it."""
    if type(o).__name__ == "_SeriesExpr" and _symbolic_base(R._base):
        return Series(R, 0, [R._coefficient(o)], None)
    return o


def _symbolic_base(B):
    """Whether B is the symbolic ring or a ring of polynomials or series over it: symbolic
    variables are among its elements."""
    while type(B).__name__ != "_SymbolicRing":
        if not hasattr(B, "base_ring"):
            return False
        k = B.base_ring()
        if k is B or k is None:
            return False
        B = k
    return True


def _foreign_symbol(o, B):
    """Whether o is a symbolic expression in some variable, and series over B take no such
    coefficient: it doesn't mix with them, whatever the variable is called (Sage: the series q and
    the symbolic q have no common parent, and are not equal)."""
    return _is_symbolic(o) and not _symbolic_base(B) and (type(o).__name__ == "_SeriesExpr" or bool(o._names()))


def _coerces_into(x, B):
    """Whether the ring of x is one that the ring B contains by coercion, with the variables of a
    polynomial taken by name: QQ['a'] in QQ['a,b'], in QQ['a'][[s]] and in K['a'], ZZ['s'] in QQ[[s]].

    rewritten from public sources: Sage's reference manual (Coercion), printed answers of Sage 10.10."""
    try:
        P = _inexact_parent(x) or _parents.parent_of(x)
    except Exception:
        return False
    return not isinstance(P, type) and _ring_coerces(P, B)


def _rounded_polynomials(B):
    """Whether B is a ring of polynomials over rounded numbers, RR['x'] or Qp(5)['x']."""
    return type(B).__name__ in ("PolynomialRingInexact", "PolynomialRing_padic_")


def _over_fractions(P):
    """Whether P is a field of fractions of polynomials or a ring of polynomials over one, over numbers that are no symbols.

    EXAMPLES::

        sage: from _sage_series import _over_fractions  # sagebrush only
        sage: F = Frac(QQ['x']); [_over_fractions(P) for P in (F, F['y'], F['y,z'], QQ['x'], QQ['x']['y'])]  # sagebrush only
        [True, True, True, False, False]
    """
    from _sage_series_coerce import _is_fraction_field, _polynomials
    if _symbolic_base(P):
        return False
    while not _is_fraction_field(P):
        if not (_polynomials(P) or type(P).__name__ == "_TowerRing"):
            return False
        P = P.base_ring()
    return True


def _rounded(B):
    """Whether the numbers under B are rounded ones.

    EXAMPLES::

        sage: from _sage_series import _rounded  # sagebrush only
        sage: [_rounded(B) for B in (RR['x,y'], Frac(CC['x']), Qp(5)['x'], QQ['x'], AA['x'])]  # sagebrush only
        [True, True, True, False, False]
    """
    from _sage_series_coerce import _kind
    return _kind(_numbers_under(B)) in ("inexact", "padic")


def _residue_fraction(x):
    """Whether x is a fraction of polynomials in one variable over GF(p): it has no lift, though its numerator has one.

    rewritten from public sources: printed answers of Sage 10.10.

    EXAMPLES::

        sage: x = GF(7)['x'].gen(); RR[['t']](x + 6)
        6.00000000000000 + 1.00000000000000*t
        sage: try: RR[['t']](Frac(GF(7)['x'])(x))
        ....: except TypeError: print("TypeError")
        TypeError
    """
    if type(x).__name__ != "FractionFieldElement" or not _polynomial(x.numerator()):
        return False
    K = x.numerator().parent().base_ring()
    return _finite(K) and int(K.order()) == int(K.characteristic())


def _lies(P, B):
    """Whether the ring P of polynomials or their fractions lies in B, with its variables in B's order.

    EXAMPLES::

        sage: from _sage_series import _lies  # sagebrush only
        sage: F = Frac(QQ['x']); [_lies(P, RR['x,y']) for P in (QQ['x'], QQ['x,y'], QQ['y,x'], F, F['y'])]  # sagebrush only
        [True, True, False, False, False]
        sage: [_lies(P, Frac(QQ['x,y'])) for P in (QQ['x'], F, F['y'])]  # sagebrush only
        [True, True, False]
        sage: y = F['y'].gen(); K = Frac(F['y']); y in F['y,z'][['t']], K.gen() in LaurentSeriesRing(K, 't')
        (True, True)
    """
    from _sage_common_ring import lies_in
    from _sage_series_coerce import _bottom, _is_fraction_field
    Q = P.ring() if _is_fraction_field(P) else P
    tower = type(Q).__name__ == "_TowerRing"
    over = tower and _over_fractions(Q)
    if _same_ring(P, B):
        return True
    if over and type(B).__name__ == "_FractionField":
        return _over_fractions(B.ring()) and _lies(Q, B.ring())
    names = _levels(Q) if tower else [str(n) for n in _names(Q)]
    if len(names) > 1 and type(B).__name__ == "MPolynomialRing_":
        inner = [str(n) for n in _names(B)]
        if over and _numbers_lie_in(_bottom(Q), _numbers_under(B)):
            names = [n for n in names if n in inner]  # (F['y'] in F['y,z']: the x of F = QQ(x) is no name of B)
        if [n for n in inner if n in names] != names:
            return False
    return _ring_coerces(P, B) or (Q is not P or _polynomials_lie_in(P, B) is None) and lies_in(P, B)


def _numbers_lie_in(k, K):
    """Whether the numbers k lie in the numbers K: rounded real or complex numbers in those with as many bits or fewer,
    RDF and CDF having 53, real ones in complex ones; Zp in Zp and Qp in Qp with as many digits or more, Zp in every Qp
    of the same prime; exact numbers by their own rules.

    rewritten from public sources: Sage's reference manual (Coercion), printed answers of Sage 10.10.

    EXAMPLES::

        sage: from _sage_series import _numbers_lie_in  # sagebrush only
        sage: [_numbers_lie_in(k, RR) for k in (QQ, RDF, RealField(100), RealField(24), CC)]  # sagebrush only
        [True, True, True, False, False]
        sage: [_numbers_lie_in(k, Qp(5, 4)) for k in (ZZ, Zp(5, 8), Qp(5, 4), Qp(5, 8), Qp(7, 4))]  # sagebrush only
        [True, True, True, False, False]
    """
    from _sage_series_coerce import _INEXACT, coerces
    if type(k).__name__ in _INEXACT and type(K).__name__ in _INEXACT:
        return k.precision() >= K.precision() and (type(K).__name__.startswith("Complex") or not type(k).__name__.startswith("Complex"))
    if _is_padic(k) and _is_padic(K):
        from _sage_padic import _coerces
        return k.prime() == K.prime() and _coerces(k, K)
    return coerces(k, K)


def _polynomials_lie_in(P, B):
    """Whether the ring P of polynomials lies in the ring B, where one of the two has rounded numbers or B is sparse:
    B has the variables of P by their names and in their order, and the numbers (_numbers_lie_in); a dense ring lies in
    no sparse one.  None where neither is so, or B has symbolic numbers: _ring_coerces has the rule.

    rewritten from public sources: Sage's reference manual (Coercion), printed answers of Sage 10.10.

    EXAMPLES::

        sage: x = QQ['x'].gen(); RR['x'][['t']](x), CC['x,y'][['t']](RR['x'].gen()), RR['y']['x'][['t']](x)
        (x, x, x)
        sage: RealField(100)['x'][['t']](RR['x'].gen()), PolynomialRing(RR, 'x', sparse=True)[['t']](x)
        (1.0000000000000000000000000000*t, 1.00000000000000*t)
        sage: Qp(5, 4)['x'][['t']](Zp(5, 8)['x'].gen()), Qp(5, 4)['x'][['t']](Qp(5, 8)['x'].gen())
        ((1 + O(5^4))*x, (1 + O(5^4))*t)
    """
    known = _facts(B, P)
    if "polynomials" not in known:
        from _sage_common_ring import lies_in
        from _sage_series_coerce import _bottom, _is_fraction_field, _kind, _polynomials
        r, T, thin, level = None, B, False, len(_names(P)) == 1
        while _polynomials(T) or _series_base(T) or type(T).__name__ == "_TowerRing":
            if type(T).__name__ == "_FractionField":
                T = T.ring()
            thin = thin or not _series_base(T) and getattr(T, "_sparse", False) and _names(T) == _names(P)
            level = level or set(_names(P)) <= set(_names(T))  # (RR['x,y'] is no part of RR['x']['y'])
            T = T.base_ring()
        if thin and not P._sparse:
            r = False
        elif type(P).__name__ == "_TowerRing" and not _is_fraction_field(P.base_ring()) and type(B).__name__ == "MPolynomialRing_" and _kind(T) == "inexact" and set(_levels(P)) == set(map(str, _names(B))):
            r = _numbers_lie_in(_bottom(P), T)  # (RR['y']['x'] in RR['x,y'], where QQ['y']['x'] is no part of QQ['x,y'])
        elif level and {_kind(T), _kind(_bottom(P))} & {"inexact", "padic"} and not _symbolic_base(B) and not _symbolic_base(P):
            r = lies_in(P, B)
        known["polynomials"] = r
    return known["polynomials"]


def _ring_coerces(P, B):
    if _same_ring(P, B):
        return True
    if _poly_base(P) or _rounded_polynomials(P) or type(P).__name__ == "_TowerRing":
        r = _polynomials_lie_in(P, B)
        if r is not None:
            return r
    if type(B).__name__ == "_FractionField" and _poly_base(P) and _ring_coerces(P, B.ring()):
        return True
    if _poly_base(P) or type(P).__name__ == "_TowerRing":
        names, over = _names(P), _names(B) if _poly_base(B) else (B._name,) if _series_base(B) else ()
        if over and set(names) <= set(over) and _ring_coerces(P.base_ring(), B.base_ring()):
            return True
    elif not (_poly_base(B) or _series_base(B) or type(B).__name__ == "_TowerRing"):
        from _sage_series_coerce import coerces
        return not isinstance(P, SeriesRing_) and (_coef_coerces(P, B) or coerces(P, B))
    elif isinstance(P, SeriesRing_) and _series_base(B) and P._name == B._name and (B._laurent or not P._laurent):
        return _ring_coerces(P._base, B._base)
    return (_poly_base(B) or _series_base(B) or type(B).__name__ == "_TowerRing") and _ring_coerces(P, B.base_ring())


def _dense_beside(R, P):
    """The ring R of series, over the dense ring of polynomials for a sparse one where the ring P of polynomials is a
    dense one in the same variable: the two meet in a dense one.

    rewritten from public sources: printed answers of Sage 10.10.

    EXAMPLES::

        sage: t = PolynomialRing(RR, 'x', sparse=True)[['t']].gen(); (QQ['x'].gen()*t).parent()
        Power Series Ring in t over Univariate Polynomial Ring in x over Real Field with 53 bits of precision
    """
    B = R._base
    if _series_base(B) or not getattr(B, "_sparse", False) or getattr(P, "_sparse", True) or _names(P) != _names(B):
        return R
    B = _sa().PolynomialRing(B.base_ring(), B.variable_name())
    return (LaurentSeriesRing if R._laurent else PowerSeriesRing)(B, R._name, R._dp, sparse=R._sparse)


def _is_coefficient(P, B):
    """Whether the polynomials of the ring P, another one than B, are coefficients in B (_ring_coerces), with their
    variables in B's order: the x of QQ['y,x'] beside a series over RR['x,y'] is left to the common ring.

    EXAMPLES::

        sage: from _sage_series import _is_coefficient  # sagebrush only
        sage: [_is_coefficient(P, RR['x,y']) for P in (QQ['x'], QQ['x,y'], QQ['y,x'], CC['x'])]  # sagebrush only
        [True, True, False, False]
        sage: x, y = QQ['x,y'].gens(); t = PowerSeriesRing(Frac(QQ['x,y']), 't').gen(); x*t, y - t, matrix([[x, y]])*t
        (x*t, y - t, [x*t y*t])
    """
    if _same_ring(P, B) or _symbolic_base(B) or not _ring_coerces(P, B):
        return False
    names, over = _names(P), B.ring() if type(B).__name__ == "_FractionField" else B
    return len(names) == 1 or [n for n in _names(over) if n in names] == list(names)


def _coerces_base(o, B):
    """Whether the polynomial (or quotient) o coerces into the base B: _coerces_into, and into SR,
    and into the fraction field of a ring it coerces into (QQ['x'] into Frac(QQ['x']), as Sage)."""
    if _coerces_into(o, B):
        return True
    n = type(B).__name__
    if n == "_SymbolicRing":
        return True
    if n == "_FractionField":
        try:
            return _coerces_into(o, B.ring())
        except Exception:
            return False
    return False


def _inexact_parent(o):
    """The field of o when o is an inexact real or complex number (RR, RDF, CC, CDF, RealField(p),
    ComplexField(p), a float literal), else None."""
    if type(o) in (float, complex):
        return _sa().RDF if type(o) is float else _sa().CDF  # (Python's own, as Sage's coercion)
    if isinstance(o, bool) or not hasattr(o, "parent"):
        return None
    try:
        P = o.parent()
    except Exception:
        return None
    return P if type(P).__name__ in ("_RealField", "RealField_", "RealDoubleField_", "ComplexField_", "ComplexDoubleField_") else None


def _is_container(o):
    """Whether o is a vector, a matrix, a list, a tuple, a dict or a string: R([1, 2]) converts one,
    but no arithmetic or comparison takes it for a series; a vector or matrix multiplies each of its
    entries itself."""
    return isinstance(o, (list, tuple, dict, str)) or type(o).__name__ in ("FFVector", "Matrix", "FFMatrix", "PadicMatrix")


def _no_operand(o, B):
    """Whether o is nothing that arithmetic with series over B takes: None, a container or a string, or a
    symbolic expression with a variable (_foreign_symbol)."""
    return o is None or _is_container(o) or _foreign_symbol(o, B)


def _finite_scalar_ring(o, name=None):
    """The parent of o when o is an element of Z/nZ or of a finite field, else None.  Given the series
    variable, the ring of coefficients of a series, or a polynomial in it, over such a ring too."""
    if type(o).__name__.startswith("IntegerMod_") or type(o).__name__ in ("IntegerMod", "FiniteFieldElement"):
        return o.parent()
    if name is not None:
        if isinstance(o, Series):
            B = o._R._base
        elif type(o).__name__ == "Polynomial_ff" and o.parent().variable_name() == name:
            B = o.parent().base_ring()
        else:
            return None
        if _finite(B):
            return B
    return None


def _characteristic_zero(o, name):
    """The ring of o, or of the coefficients of o when it is a series or a polynomial in the variable
    called name, if that has characteristic 0 and is not ZZ: nothing in it but the integers has an image
    in a ring of residues.  Else None."""
    if o is None or isinstance(o, int) or _is_symbolic(o):
        return None
    if isinstance(o, _F):
        return _sa().QQ
    try:
        P = _inexact_parent(o) or _parents.parent_of(o)
        if isinstance(P, SeriesRing_) or _polynomial(o) and _names(P) == (name,):
            P = P.base_ring()
        if isinstance(P, type) or P.characteristic() != 0:
            return None
        from _sage_series_coerce import _bottom as numbers
        return None if numbers(P) is _sa().ZZ else P
    except (TypeError, AttributeError, NotImplementedError):
        return None


def _finite(B):
    return type(B).__name__ in ("IntegerModRing_", "FiniteField_ext", "ResidueField")


def _hazy_vector(v, c, left=False, divide=False):
    """v*c, or c*v if left, or v/c, for a vector v of series one of which has a cancelled coefficient O(p^n), and a number c:
    times the constant series c, as in Sage; None for all others.

    EXAMPLES::

        sage: R.<t> = Zq(9, 4); z = PowerSeriesRing(R, 'z').gen(); v = vector([1 + z - 1])
        sage: v, v*2, 2*v, v/2
        ((O(3^4) + (1 + O(3^4))*z), ((2 + O(3^4))*z), (O(3^4) + (2 + O(3^4))*z), ((2 + 3 + 3^2 + 3^3 + O(3^4))*z))
    """
    from _sage_matrix import SeriesVector
    kind = type(c).__name__
    if kind not in ("int", "Integer", "Rational", "UnramifiedExtensionElement") or not any(type(a) is Series and (a._unsaid or any(map(_hazy, a._c))) for a in v):
        return None
    if divide:
        if c == 0:
            return None  # (its error)
        c = _sa().QQ(1) / c
        kind = type(c).__name__
    R = v.base_ring()
    B = R._base
    if not B._field and (kind == "Rational" or kind == "UnramifiedExtensionElement" and c.parent()._field):
        R = (LaurentSeriesRing if R._laurent else PowerSeriesRing)(B.fraction_field(), R._name, R._dp, sparse=R._sparse)
    c = R(c)
    return SeriesVector(R, [c * a if left else a * c for a in map(R, v)])


def _series_multiple(v, s, left):
    """s*v or v*s for a series s and a vector v over a ring: a vector over the common ring of v's base
    ring and the ring of s, which the two parents decide, never the entries.

    rewritten from public sources: Sage's reference manual (Coercion), printed answers of Sage 10.10.

    EXAMPLES::

        sage: t = ZZ[['t']].gen(); (t*vector(QQ, [1, 2])).base_ring(), (t*vector(GF(5), [])).base_ring()
        (Power Series Ring in t over Rational Field, Power Series Ring in t over Finite Field of size 5)
        sage: try: QQ[['t']].gen()*vector(GF(5), [1, 2])
        ....: except TypeError: print("TypeError")
        TypeError
    """
    from _sage_matrix import SeriesVector
    if any(_defers(s, a) for a in v) and not _crosses(s._R, _entry_ring(v)):
        # (polynomials over a ring of series, in which s is taken first: O(x^2) is the exact 0 there)
        T = sum(s * a for a in v).parent()
        return _sa().vector(T, [T(s) * a for a in v])
    if type(v).__name__ == "FFVector" and _residues(s.base_ring()):
        from _sage_ffmat import _residue_product
        product = _residue_product(v, s)
        if product is not None:
            return product
    F = _entry_ring(v)
    P = _vector_ring(s._R, _acted_on(F, s._R), "r*")
    if P is False:
        a, b = (s._R, v.parent()) if left else (v.parent(), s._R)
        raise TypeError("unsupported operand parent(s) for *: '%r' and '%r'" % (a, b))
    if P is not None:
        c = _entry(P, s, s._R)
        return SeriesVector(P, [c * a if left else a * c for a in (_entry(P, a, F) for a in v)])  # (a zero entry gives the exact 0, as Sage)
    # (rings whose common ring the parents do not tell here, p-adic and symbolic ones: by the entries)
    r = [s * a if left else a * s for a in v]
    if not r:
        return SeriesVector(s._R, r)
    t = r[0]
    for a in r[1:]:
        t = t + a
    return SeriesVector(t._R, [t._R(a) for a in r])


def _crosses(R, F):
    """Whether F is a ring of polynomials in levels, k['y']['x'], and the coefficients of the ring R of series are
    polynomials in its variables in another order, k['x,y']: a vector over F has no product with a series in R, though
    over rounded numbers its entries have.

    rewritten from public sources: printed answers of Sage 10.10.

    EXAMPLES::

        sage: t = RR['x,y'][['t']].gen(); x = RR['y']['x'].gen(); y = RR['x']['y'].gen(); x*t, vector([y, 1])*t
        (x*t, (y*t, 1.00000000000000*t))
        sage: try: vector([x, 1])*t
        ....: except TypeError: print("TypeError")
        TypeError
    """
    if type(F).__name__ != "_TowerRing" or type(R._base).__name__ != "MPolynomialRing_":
        return False
    levels = _levels(F)
    names = [str(n) for n in _names(R._base) if str(n) in levels]
    return len(names) == len(levels) and names != levels


def _entry_ring(v):
    """The ring of the vector v; of the sum of its entries for a plain vector of polynomials or fractions,
    which does not know it."""
    F = v.base_ring()
    if (F is _sa().ZZ or F is _sa().QQ or type(F).__name__ == "_SymbolicRing") and any(not isinstance(a, (int, _F)) for a in v):
        return _sa().parent(sum(v[1:], v[0]))
    return F


def _vector_ring(R, F, op=None):
    """The common ring of a ring of series and a ring of entries or scalars, False when there is none, None
    where the parents alone do not tell.  op is "*" for a vector over R times one number of F, "r*" for a vector
    over F times one series of R, None for two vectors."""
    import _sage_common_ring
    from _sage_series_coerce import Undecided, beside_quotient, common_ring, interval_base, target
    if isinstance(F, SeriesRing_) and _inner_variable(R, F):
        return R if _same_ring(_constant_in(R, F.zero())._R, R) else None
    R = _dense_beside(R, F)
    if getattr(F, "_sparse", False) and not _series_base(F) and not getattr(R._base, "_sparse", False):
        F = _sa().PolynomialRing(F.base_ring(), F.variable_name())  # (as _dense_beside, the vector over the sparse ring)
    if _crosses(R, F):
        return False
    SR = _sa().SR
    if F is SR and _numbers_under(R) is not SR:
        return False  # (no vector of numbers or series becomes a symbolic one, as Sage)
    if isinstance(F, SeriesRing_) and SR in (F._base, R._base) and F._base is not R._base:
        v, c = (F, R) if op == "r*" else (R, F)
        if op and _numbers_under(c) is SR and _numbers_under(v) is not SR:
            return False  # (nor by a symbolic scalar; two vectors meet, and a symbolic one takes other scalars)
        if any(A._base is SR and A._laurent and not B._laurent and _numbers_under(B) is SR for A, B in ((R, F), (F, R))):
            return False  # (Laurent series over SR and power series over a ring above SR)
        return _ring_of_sum(R, F)
    if beside_quotient(R, F) or _sage_common_ring.apart(R, F):
        return False
    p, q = _numbers_under(R), _numbers_under(F)
    # (QQ and GF(p), or residues of coprime characteristics)
    apart = _math.gcd(p.characteristic(), q.characteristic()) == 1 if _finite(p) and _finite(q) else _sa().QQ in (p, q)
    # (QQ meets a fraction field over GF(p) all the same: its fractions are quotients there)
    if apart and (_finite(p) or _finite(q)) and not (_sage_common_ring.involved(R) or _sage_common_ring.involved(F)):
        return False
    try:
        if _sage_common_ring.outer_variable(R, F):
            try:
                P = _sage_common_ring.common_parent(R, F)
            except _sage_common_ring.NoCommonRing:
                P = None
        elif _sage_common_ring.involved(R) or _sage_common_ring.involved(F) or isinstance(F, SeriesRing_):
            P = common_ring(R, F)
        else:
            if _is_scalar_ring(F):
                T = interval_base(R._base, F, op) if type(F).__name__ == "RealIntervalField_" else common_ring(R._base, F)
                t = None if T is None else (T, R._laurent)
            else:
                t = target(R, F.gens()[0] if hasattr(F, "gens") else F.gen())
            P = None if t is None else (LaurentSeriesRing if t[1] else PowerSeriesRing)(t[0], R._name, R._dp, sparse=R._sparse)
    except Undecided:
        return None
    if P is None:
        return False
    return P if isinstance(P, SeriesRing_) else None


def _ring_of_sum(R, F):
    """The ring in which a series of R and one of F are added, SR below one of them; False when there is none.
    Vectors meet in the same ring.

    rewritten from public sources: printed answers of Sage 10.10.

    EXAMPLES::

        sage: q = ZZ[['q']].gen(); s = vector(ZZ[['q']], [2 + q, 0]); Q = SR[['q']].gen(); k = vector([0, 1 + Q])
        sage: (s + k)[1], (k - s)[1], (s + k).base_ring()
        (1 + q, 1 + q, Power Series Ring in q over Symbolic Ring)
        sage: s*k, (s*k).parent(), vector(QQ[['q']], [0, 1])*k
        (0, Power Series Ring in q over Symbolic Ring, 1 + q)
        sage: try: s*(1 + Q)
        ....: except TypeError: print("TypeError")
        TypeError
    """
    known = _facts(R, F)
    if "vectors" not in known:
        try:
            known["vectors"] = (R.gen() + F.gen()).parent()
        except TypeError:
            known["vectors"] = False
    return known["vectors"]


def _numbers_under(B):
    from _sage_series_coerce import _bottom
    return _bottom(B)


def _acted_on(F, C):
    """The ring F of a vector's entries, beside a scalar of the ring C: when the scalar is over GF(p) and
    the vector over QQ, F with the integers for QQ, because Sage multiplies those (vectors over GF(p) and
    scalars over QQ it does not)."""
    p = _numbers_under(C)
    return _integral(F) if _finite(p) and p.is_field() and _numbers_under(F) is _sa().QQ else F


def _integral(F):
    """The ring F over QQ with the integers for QQ."""
    from _sage_series_coerce import _is_fraction_field
    if F is _sa().QQ:
        return _sa().ZZ
    if _is_fraction_field(F):
        return _integral(F.ring()).fraction_field()
    if isinstance(F, SeriesRing_):
        return (LaurentSeriesRing if F._laurent else PowerSeriesRing)(_integral(F._base), F._name, F._dp, sparse=F._sparse)
    n = [str(a) for a in _names(F)]
    return _sa().PolynomialRing(_integral(F.base_ring()), n[0] if len(n) == 1 else n)


def _is_scalar_ring(F):
    return not (_poly_base(F) or _rounded_polynomials(F) or type(F).__name__ == "_TowerRing")


def _entry(P, a, F):
    """The entry a, of the ring F, in the ring of series P."""
    import _sage_common_ring
    if isinstance(F, SeriesRing_) and _sa().SR in (P._base, F._base) and F._base is not P._base:
        return P.zero() + a  # (_ring_of_sum: by the rule for one series beside another)
    if _sage_common_ring.involved(P) or type(a).__name__ == "_TowerPolynomial":
        # (by the names of the variables; P(a) could give a's coefficients to the series variable)
        return _sage_common_ring.convert(a, F, P)
    if isinstance(a, Series) and a._R._name != P._name:
        return _constant_in(P, a)
    return P(a)


def _vector_scaled(v, c, left, divide):
    """c*v, v*c, or v/c, for a vector v over a ring of series: over the common ring of that ring and c's, for a
    quotient c's inverse as a Laurent series, or in the field of fractions of its own ring."""
    from _sage_matrix import SeriesVector
    import _sage_common_ring
    R = v.base_ring()
    c = _gaussian_number(R, c)
    C = _sage_common_ring._parent(c)
    if C is None:
        return NotImplemented
    if divide:
        if isinstance(c, Series):
            power = not C._laurent
            if power and not c._c:
                c = c.inverse()  # (O(t^0), or the error of a power series that is 0 to its precision)
            else:
                c = _sage_common_ring.inverse(c, C._dp) if C._base.is_field() else c._over(C._base, laurent=True).inverse()
            if power and c._v >= 0:
                # (as Sage: 1/(1 + t) is a power series, 1/t a Laurent series)
                c = Series(PowerSeriesRing(c._R._base, C._name, C._dp, sparse=C._sparse), c._v, c._c, c._prec, c._unsaid)
        else:
            if _is_zero(c):
                raise ZeroDivisionError("division by zero")
            c = _frac(C)(1) / _frac(C)(c) if not _finite(C) else C(1) / c
        C = _sage_common_ring._parent(c)
    P = _vector_ring(_acted_on(R, C), C, "*")
    if P is False:
        a, b = (C, v.parent()) if left else (v.parent(), C)
        raise TypeError("unsupported operand parent(s) for *: '%r' and '%r'" % (a, b))
    if P is None:
        return SeriesVector(R, [c * a if left else a * c for a in v]) if len(v) == 0 else _by_entries([c * a if left else a * c for a in v])
    c = _entry(P, c, C)
    v = [_entry(P, a, R) for a in v]
    return SeriesVector(P, [c * a if left else a * c for a in v])


def _by_entries(r):
    """The vector of the series r, over the ring of their sum."""
    from _sage_matrix import SeriesVector
    t = r[0]
    for a in r[1:]:
        t = t + a
    return SeriesVector(t._R, [t._R(a) for a in r])


def _vectors_equal(u, v):
    """Whether two vectors, one of them over a ring of series, are equal in the common ring of the two; False
    when there is none.

    EXAMPLES::

        sage: q = QQ[['t']].gen(); g = GF(5)[['t']].gen()
        sage: vector([q, 1])/q*q == vector([q, 1]), vector([q, 1]) == vector([g, 1]), vector([q, 1]) != vector([q, 2])
        (True, False, True)
    """
    if len(u) != len(v):
        return False
    A, B = _entry_ring(u), _entry_ring(v)
    try:
        # (intervals are compared one by one, Series.__eq__)
        P = None if "RealIntervalField_" in (type(A).__name__, type(B).__name__) else _vector_ring(A, B) if isinstance(A, SeriesRing_) else _vector_ring(B, A)
    except NotImplementedError:
        P = None  # (a common ring that has no name here, QQ[[t]]['u'] for QQ[[t]] and QQ['t,u']: the entries know how to compare in it)
    if P is False:
        return False
    if P is None:
        return all(bool(a == b) for a, b in zip(u, v))
    return all(bool(_entry(P, a, A) == _entry(P, b, B)) for a, b in zip(u, v))


def _vector_series_op(u, v, op):
    """u + v, u - v, their dot product, u == v or u != v for two vectors, one of them over a ring of series: over
    the common ring of the two."""
    from _sage_matrix import SeriesVector
    if op in ("==", "!="):
        return _vectors_equal(u, v) == (op == "==")
    if len(u) != len(v):
        if op == "dot":
            raise ArithmeticError("the vectors have different lengths, %d and %d" % (len(u), len(v)))
        raise TypeError("unsupported operand parent(s) for %s: '%r' and '%r'" % ({"dot": "*"}.get(op, op), u.parent(), v.parent()))
    A, B = _entry_ring(u), _entry_ring(v)
    P = _vector_ring(A, B) if isinstance(A, SeriesRing_) else _vector_ring(B, A)
    if P is False:
        raise TypeError("unsupported operand parent(s) for %s: '%r' and '%r'" % ({"dot": "*"}.get(op, op), u.parent(), v.parent()))
    if P is None:
        x, y = list(u), list(v)
    else:
        x, y = [_entry(P, a, A) for a in u], [_entry(P, a, B) for a in v]
    if op in ("+", "-"):
        r = [a + b if op == "+" else a - b for a, b in zip(x, y)]
        return SeriesVector(P, r) if P is not None else _by_entries(r) if r else SeriesVector(A if isinstance(A, SeriesRing_) else B, r)
    if op not in ("dot", "*"):
        raise NotImplementedError("the operation %s of vectors of series is not available in sagebrush yet" % op)
    r = (P or (A if isinstance(A, SeriesRing_) else B)).zero()
    for a, b in zip(x, y):
        r = r + a * b
    return r


def _names(R):
    """A ring's variable names as a tuple."""
    return tuple(R.variable_names()) if hasattr(R, "variable_names") else (R.variable_name(),)


def _foreign_nf(o, B):
    """Whether o is an element of a number field that doesn't coerce into the
    base B (_foreign_field)."""
    return type(o).__name__ == "NumberFieldElement" and _foreign_field(o._K, B)


def _foreign_nf_ring(o, B):
    """Whether o is an element of a ring over a number field (K['x'] and the
    like) that doesn't coerce into the base B (_foreign_field): its
    coefficients convert when rational, but q + K['x'].gen() over QQ[[u]] is a
    TypeError, as Sage and master."""
    try:
        P = o.parent()
        k = P.base_ring()
    except Exception:
        return False
    if k is P or not _number_field(k) or not _foreign_field(k, B):
        return False
    # (a zero series or polynomial converts, as on master: u / L['u'](0) is a
    # ZeroDivisionError; a zero vector is refused, as master: u + vector(L, [0, 0]))
    from _sage_nfpoly import _is_zero_elt
    return not _is_zero_elt(o)


def _foreign_field(K, B):
    """Whether the number field K has no coercion into the base B, where B is
    QQ, ZZ, a p-adic ring or another number field: their conversion takes a
    rational element of K (K2(x), QQ(x), Qp(x)), but mixed arithmetic is
    coercion, which refuses it, as Sage (u + L(3) over K[[u]] or Qp(5)[[u]] is
    a TypeError; over QQ[[u]] or ZZ[[u]] Sage's pushout into L is #3761, a
    TypeError here as on master).  Other bases convert as they did."""
    if K is B:
        return False
    sa = _sa()
    return B is sa.QQ or B is sa.ZZ or _number_field(B) or _is_padic(B)


def _over_number_field(K):
    nf = _parents._modules.get("_sage_nf")
    return nf is not None and (isinstance(K, nf.NumberField_absolute) or nf._is_tower_field(K))


def _number_field(K):
    """Whether K is a number field (QuadraticField(2), CyclotomicField(3) ...)."""
    return type(K).__name__.startswith("NumberField")


def _coef_coerces(k, K):
    """Whether the coefficient ring k coerces into K: the same ring, ZZ into any, QQ into a
    number field (QQ['x'] into K['x']), GF(5) into GF(25). The one rule both _coerces_into and
    _coef_pushout use."""
    return (_same_ring(k, K) or k is _sa().ZZ or (k is _sa().QQ and _number_field(K))
            or _finite(k) and _finite(K) and bool(K.has_coerce_map_from(k)))


def _coef_pushout(k, S):
    """The common coefficient ring of k and S in a series over k[V] meeting S, as Sage finds
    it: whichever of the two the other coerces into (_coef_coerces: ZZ with QQ is QQ, QQ with a
    number field K is K), and QQ with GF(p) is GF(p) (Sage's action, for * and / only); None
    when there is none (GF(p) with QQ)."""
    sa = _sa()
    if _coef_coerces(S, k):
        return k
    if _coef_coerces(k, S):
        return S
    if k is sa.QQ and _finite(S) and S.is_field():
        return S
    if _finite(k) and _finite(S):
        return _residue_ring(k, S) or None  # (Z/6 and Z/4 meet in Z/2)
    return None


def _variable_of(x):
    """The variable name of x's parent (a polynomial ring's), else None."""
    try:
        return x.parent().variable_name()
    except Exception:
        return None


def _residues(B):
    """Whether B is a ring of residues: Z/n, GF(p), GF(p^k) or the residue field of a prime of a number field."""
    return _finite(B)


def _residue_field(B, S):
    """_residue_ring when one of the rings is the residue field of a prime of a number field: nothing but ZZ,
    Z/n with p in n, and the field with p elements goes into it, and it goes into GF(p^k) when it has p elements,
    as printed answers of Sage 10.10 have it."""
    ZZ = _sa().ZZ
    if ZZ in (B, S):
        return S if B is ZZ else B
    k, o = (B, S) if type(B).__name__ == "ResidueField" else (S, B)
    if not _finite(o) or type(o).__name__ == "ResidueField" or o.characteristic() % k.characteristic():
        return None
    if type(o).__name__ != "IntegerModRing_":
        # (a field with p elements goes into every field of characteristic p, in one way; the maps of a larger
        # one into GF(q) are several, and Sage takes none)
        return o if k.order() == k.characteristic() else None
    # (a residue field with p elements and GF(p) go into one another: the left operand's; Z/p goes into it)
    return B if getattr(k, "_is_gf", False) and o._is_gf else k


def _residue_ring(B, S):
    """The common ring of the coefficient rings B and S when at least one is a ring of residues:
    S where ZZ, or B, coerces into S; Z/gcd(m, n) for Z/m and Z/n; None where there is none (QQ, a
    number field, residues of coprime characteristics, GF(49, 'a') and GF(49, 'b')).  False when the
    rule does not apply.

    EXAMPLES::

        sage: from _sage_series import _residue_ring
        sage: _residue_ring(ZZ, GF(7)), _residue_ring(Zmod(12), Zmod(8)), _residue_ring(Zmod(14), GF(49, 'a'))
        (Finite Field of size 7, Ring of integers modulo 4, Finite Field in a of size 7^2)
        sage: _residue_ring(QQ, GF(7)), _residue_ring(Zmod(4), Zmod(9)), _residue_ring(ZZ, QQ)
        (None, None, False)
    """
    sa = _sa()
    rb, rs = _residues(B), _residues(S)
    if not (rb or rs) or not all(r or R is sa.ZZ or R is sa.QQ or _number_field(R) for r, R in ((rb, B), (rs, S))):
        return False
    if S is B:
        return B
    if "ResidueField" in (type(B).__name__, type(S).__name__):
        return _residue_field(B, S)
    if S is sa.ZZ or S == B and not (B._is_gf is False and S._is_gf is True if type(B) is type(S) and hasattr(B, "_is_gf") else False):
        return B
    if B is sa.ZZ:
        return S
    if not (rb and rs):
        return None
    m, n = int(B.characteristic()), int(S.characteristic())
    g = _math.gcd(m, n)
    eb, es = type(B).__name__ == "FiniteField_ext", type(S).__name__ == "FiniteField_ext"
    # (Z/1, the zero ring, takes every Z/n, but no field GF(q), as Sage)
    if g == 1 and (eb or es or B._is_gf or S._is_gf or 1 not in (m, n)):
        return None
    if eb and es:
        # (one field in another only by Sage's own embeddings, between fields given no name (GF(16), GF(4, prefix='w')))
        from _sage_ff import _ff_embeds
        if _ff_embeds(S, B):
            return B
        if _ff_embeds(B, S):
            return S
        if B._prefix is None or B._prefix != S._prefix:
            return None
        return sa.GF(g ** _math.lcm(int(B.degree()), int(S.degree())), prefix=B._prefix)
    if eb or es:
        return B if eb else S
    # (GF(p) before Z/p)
    for R in sorted((B, S), key=lambda R: not R._is_gf):
        if R._n == g:
            return R
    return sa.Zmod(g)


def _check_point(B, x):
    """Refuse the series x as the point of a polynomial over B when the residues of the one don't meet
    the coefficients of the other (Sage's TypeError)."""
    if _residue_ring(B, x._R._base) is None:
        raise TypeError("no common canonical parent for objects with parents: '%r' and '%r'" % (B, x._R))


def _point_ring(B, S):
    """The ring where a series over B and a point with coefficients in S meet, for ZZ, QQ, residues and
    number fields; None where they don't; False for the other rings."""
    T = _residue_ring(B, S)
    if T is not False:
        return T
    sa = _sa()
    if not all(R is sa.ZZ or R is sa.QQ or _number_field(R) for R in (B, S)):
        return False
    return B if _coef_coerces(S, B) else S if _coef_coerces(B, S) else False


def _exact_ring(B):
    """Whether the coefficients in B are exact (not real or p-adic numbers, nor series)."""
    f = getattr(B, "is_exact", None)
    return f is not None and not _is_padic(B) and bool(f())


def _is_padic(B):
    return type(B).__name__ in ("pAdicRingCappedRelative", "pAdicFieldCappedRelative")


_PADIC = ("pAdicCappedRelativeElement", "EisensteinExtensionElement", "UnramifiedExtensionElement")


def _is_extension(B):
    return type(B).__name__.startswith(("Unramified", "Eisenstein"))


def _extension_base(B, o):
    """The extension of Zp or Qp over which a series over B meets o, one of the extension's
    elements or a series over it, for B ZZ, QQ, Zp or Qp; else None.  Zp or Qp with more
    digits than the extension's ground ring does not meet it, and two extensions don't meet
    (as in Sage, a TypeError).  For B the ring of integers of an extension, the extension's
    field when o is of that or of Qp.

    EXAMPLES::

        sage: z = PowerSeriesRing(Qp(5, 3), 'z').gen(); L.<s> = Qq(25, 4)
        sage: z + s, z*s, (z + 1)*L(0, 1), (z + 1) - L(1, 2)
        (s + O(5^4) + (1 + O(5^3))*z, (s + O(5^3))*z, O(5) + O(5)*z, O(5^2) + (1 + O(5^3))*z)
        sage: (z + s).parent(), L(1/5) + z, QQ[['z']].gen()*s
        (Power Series Ring in z over 5-adic Unramified Extension Field in s defined by x^2 + 4*x + 2, 5^-1 + O(5^3) + (1 + O(5^3))*z, (s + O(5^4))*z)
        sage: try: PowerSeriesRing(Qp(5, 6), 'z').gen() + s
        ....: except TypeError: print('refused')
        refused
        sage: B = Qp(5, 4); Z = Zq(25, 4, names='u'); b = PowerSeriesRing(Z, 'z').gen()
        sage: (b + B(1)).base_ring() is Z.fraction_field(), (PowerSeriesRing(Zp(5, 4), 'z')(5)/(1 + b)).base_ring() is Z
        (True, True)
    """
    if isinstance(o, Series):
        L = o._R._base
    elif type(o).__name__ in _PADIC:
        L = o.parent()
    else:
        return None
    if L is B or not (_is_extension(B) or _is_extension(L)):
        return None
    if _is_extension(B) and _is_extension(L):
        if type(B).__name__[:10] == type(L).__name__[:10]:
            return L if L is _frac(B) else None  # (two of a kind convert or don't)
    else:
        sa = _sa()
        E, G = (L, B) if _is_extension(L) else (B, L)
        if G is sa.ZZ or G is sa.QQ:
            T = E if G is sa.ZZ else _frac(E)
            return None if T is B else T
        if not _is_padic(G):
            return None
        # (Zp of any precision coerces into the field; Sage has no common ring for the others of more digits, but a
        # number of G converts, as it always did here)
        fits = B is E or G.precision_cap() <= E.ground_ring().precision_cap() or E._field and not G._field and isinstance(o, Series)
        if G.prime() == E.prime() and fits:
            T = _frac(E) if G._field else E
            return None if T is B else T
    raise TypeError("unsupported operand parent(s): '%r' and '%r'" % (B, L))


def _padic_extension(B):
    """Whether B is an unramified or an Eisenstein extension of Zp or Qp."""
    return type(B).__name__ in ("UnramifiedExtensionRing", "UnramifiedExtensionField",
                                "EisensteinExtensionRingCappedRelative", "EisensteinExtensionFieldCappedRelative")


def _finite_base(B):
    return type(B).__name__ in ("IntegerModRing_", "FiniteField_ext", "ResidueField")


def _integral_domain(B):
    """Whether the coefficient ring B has no zero divisors (Zmod(n) has, for n not a prime, and
    polynomials over it)."""
    while _poly_base(B) or _series_base(B):
        B = B.base_ring()
    return type(B).__name__ != "IntegerModRing_" or bool(_sa().is_prime(B.characteristic()))


def _frac(B):
    """The fraction field of the base B (QQ for ZZ, Qp for Zp); B itself
    for a field."""
    sa = _sa()
    if B is sa.ZZ:
        return sa.QQ
    if (_is_padic(B) or _is_extension(B)) and not B._field:
        return B.fraction_field()
    if _poly_base(B):
        if not _integral_domain(B):
            return B
        # (a ring without one, as polynomials over a number field here: itself; its units
        # divide in it, and a non-unit is refused as before)
        return B.fraction_field() if hasattr(B, "fraction_field") else B
    if type(B).__name__ == "_TowerRing":
        return B.fraction_field()
    if _series_base(B):
        # (QQ[[s]] and ZZ[[s]]: the Laurent series over QQ, as Sage's quotients have)
        F = _frac(B._base)
        if B._laurent and F is B._base or not _integral_domain(B):
            return B
        return LaurentSeriesRing(F, B._name, B._dp, sparse=B._sparse)
    return B


def _variables(B):
    """The names of the variables of B and of the rings of series, polynomials and fractions under it."""
    from _sage_series_coerce import _is_fraction_field
    out = set()
    while _poly_base(B) or _series_base(B) or _is_fraction_field(B) or type(B).__name__ in ("_TowerRing", "PolynomialRingInexact"):
        if _is_fraction_field(B):
            B = B._R
        out, B = out | set(_names(B)), B.base_ring()
    return out


def _bottom(B):
    """The ring under the coefficient ring B's rings of series."""
    while _series_base(B):
        B = B._base
    return B


def _bottom_ring(B):
    """The ring of numbers under a ring of series or polynomials."""
    while _series_base(B) or _poly_base(B):
        B = B.base_ring()
    return B


def _infinite(n):
    """Whether the precision n is infinity, Sage's or a float's."""
    return str(n) in ("+Infinity", "Infinity", "inf") or n == float("inf")


def _whole(n):
    """The integer n, given as one or as a number equal to it; else a TypeError (1/2 was taken for 0)."""
    k = int(n)
    if k != n:
        raise TypeError("%s is not an integer" % (n,))
    return k


def _rational_base(B):
    """The coefficient ring B with ZZ or Zp at the bottom of its rings of series and polynomials
    replaced by its fraction field: QQ[[s]] for ZZ[[s]], QQ['a'] for ZZ['a']; B itself when there is none."""
    if _series_base(B):
        k = _rational_base(B._base)
        if k is B._base:
            return B
        return (LaurentSeriesRing if B._laurent else PowerSeriesRing)(k, B._name, B._dp, sparse=B._sparse)
    if _poly_base(B):
        return B.change_ring(_sa().QQ) if B.base_ring() is _sa().ZZ else B
    return _frac(B)


def _poly_elt(o):
    """Whether o is an element of a polynomial ring (univariate or not)."""
    try:
        return not isinstance(o, (int, _F)) and _poly_base(o.parent())
    except Exception:
        return False


def _polynomial(o):
    """Whether o is a polynomial, over an inexact field too."""
    return _poly_elt(o) or type(o).__name__ in ("PolynomialInexact", "Polynomial_padic")


def _poly_base(B):
    """Whether B is a polynomial ring (QQ['a'], ZZ['a'], GF(5)['a'], QQ['a,b']): not a
    field, so a quotient by a non-unit lands in its fraction field, as in Sage."""
    return type(B).__name__ in ("PolynomialRing_", "MPolynomialRing_", "PolynomialRing_ff_", "PolynomialRing_nf_")


def _coefficient_order(B):
    # A polynomial ring itself has infinite order even in finite characteristic.
    while _poly_base(B) or _series_base(B):
        B = B.base_ring()
    return int(B.order())


def _poly_unit(c, B):
    """Whether c is a unit of the polynomial ring B: a constant unit of its coefficient ring."""
    try:
        if c.degree() > 0:
            return False
        k = B.base_ring()
        c0 = k(c.constant_coefficient() if hasattr(c, "constant_coefficient") else c.list()[0])
    except Exception:
        return False
    if _is_zero(c0):
        return False
    return _is_unit(c0, k)


def _is_unit(c, B):
    """Whether the element c of the coefficient ring B has an inverse in B: a series by its leading
    coefficient (that of the constant term for a power series), a polynomial over a domain when it is a
    constant that has one, an integer when it is 1 or -1, a residue mod n when it is prime to n.

    rewritten from public sources: Sage's reference manual (Power Series: is_unit), and the definition."""
    if _series_base(B):
        c = B(c)
        return bool(c._c) and (B._laurent or c._v == 0) and _is_unit(c._c[0], B._base)
    if _poly_base(B) or type(B).__name__ in ("PolynomialRingInexact", "PolynomialRing_padic_"):
        return _poly_unit(B(c), B)
    if _is_zero(c):
        return False
    if B is _sa().ZZ:
        return c == 1 or c == -1
    if type(B).__name__ == "_TowerRing":
        cs = [] if type(c).__name__ in ("FractionFieldElement", "MFraction") else B(c).list()
        return len(cs) == 1 and _is_unit(cs[0], B.base_ring())
    if type(B).__name__ == "IntegerModRing_":
        return _math.gcd(int(c), int(B.characteristic())) == 1
    if _is_padic(B) or _is_extension(B):
        return not c.is_zero() and (B._field or B(c).valuation() == 0)
    return True


def _unit_inverse(c, B):
    """1/c in B for a unit c of a ring of polynomials, a constant of its innermost ring that is one there."""
    if not (_poly_base(B) or type(B).__name__ in ("_TowerRing", "PolynomialRing_padic_")):
        return c if B is _sa().ZZ else B(1) / B(c)
    c, k = B(c), B.base_ring()
    return B(k(_unit_inverse(c.list()[0] if type(B).__name__ in ("_TowerRing", "PolynomialRing_padic_") else c.constant_coefficient(), k)))


def _exact_quo(x, c, B):
    """x/c when that is an element of B, for x and c != 0 in B; else None."""
    if _is_zero(x):
        return x
    try:
        if B is _sa().ZZ:
            q, r = divmod(int(x), int(c))
            return None if r else B(q)
        if (_is_padic(B) or _is_extension(B)) and not B._field:
            if c.is_zero() or x.valuation() < c.valuation():
                return None
            F = B.fraction_field()
            return B(F(x) / F(c))
        if _is_unit(c, B):
            return x * B(1 / c)
        if _series_base(B) and x._v < c._v and not B._laurent:
            return None
        return B(x / c)  # (a quotient with a denominator does not convert)
    except (TypeError, ValueError, ArithmeticError):
        return None


def _sage_type_name(n):
    """Sage's qualified class name of an index (in its error messages)."""
    t = type(n).__name__
    return {"_RealLiteral": "sage.rings.real_mpfr.RealLiteral", "RealNumber": "sage.rings.real_mpfr.RealNumber",
            "Rational": "sage.rings.rational.Rational"}.get(t, t)



def _laurent_args(n=0, prec=None):
    """A Laurent series ring's arguments after x, as Sage's L(x, n, prec)."""
    return n, prec


def _power_args(prec=None, check=True):
    """A power series ring's arguments after f, as Sage's R(f, prec, check)."""
    return prec


def _sqrt_args(prec=None, extend=False, all=False, name=None):
    """The arguments of sqrt() of a power series."""
    return prec, extend, all, name


def _laurent_sqrt_args(extend=True, all=False, name=None, prec=None):
    """The arguments of sqrt() of a Laurent series (prec, by name, is not Sage's); an extension is made
    only by its name (extend is None without one, False only where it is given)."""
    return prec, bool(extend) and (name is not None or None), all, name


def _admit_slots(n, what):
    """Admit a list of n coefficient slots (8 bytes of reference each, twice over for the
    working copies) against a quarter of the heap, or raise the memory guard's refusal."""
    import _capacity
    need = 16 * n + 64
    limit = _capacity.heap_figure() // 4
    if need > limit:
        import _memguard
        raise _memguard.memory_guard(what, need, limit, "one series")


def _is_domain(B):
    """Whether the base ring is an integral domain (assumed when it does not say)."""
    while type(B).__name__ == "_TowerRing":
        B = B.base_ring()
    f = getattr(B, "is_integral_domain", None)
    return True if f is None else bool(f())


def _inexact(c):
    """Whether c is a p-adic coefficient of finite precision (O(p^k) too), or a series that is."""
    if isinstance(c, Series):
        return c._prec is not None or c._unsaid is not None or any(_inexact(t) for t in c._c)
    return hasattr(c, "_x") and type(c).__name__ in _PADIC and not c._x.is_exact_zero()


def _is_zero(c):
    # (a p-adic coefficient O(p^n) is kept, as Sage prints it: O(5)*T)
    if type(c) is int:
        return not c
    if hasattr(c, "_x") and type(c).__name__ in _PADIC:
        return c._x.is_exact_zero()
    if isinstance(c, Series):
        return not c._c and c._prec is None and not c._unsaid  # (O(s^3) is kept too)
    try:
        return not c
    except Exception:
        return c == 0


def _told(r, terms, prec, whole=False):
    """r, a result as it is written, with what is known of it: the coefficients terms, {exponent: coefficient}, and the
    precision, prec.  A term that r does not write stays unsaid if it is O(p^n).

    EXAMPLES::

        sage: z = PowerSeriesRing(Qq(9, 4, names='a'), 'z').gen(); f = (1 + z - 1)*z; f, f[1], f + z, (f + z)[1]
        ((1 + O(3^4))*z^2, O(3^4), (1 + O(3^4))*z + (1 + O(3^4))*z^2, 1 + O(3^4))
    """
    B, written, unsaid = r._R._base, {r._v + i: c for i, c in enumerate(r._c)}, {}
    for e, c in terms.items():
        if _is_zero(c):
            continue
        if c.parent() is not B and c.valuation() >= 0:
            c = B(c)  # (an integral over Zq can have coefficients that are not in Zq)
        old = written.get(e)
        if _hazy(c) and (old is None or _is_zero(old)):
            unsaid[e] = c
        else:
            written[e] = old + c if old is not None and _hazy(old) and _hazy(c) else c
    if written and all(map(_hazy, written.values())) and any(e not in terms and not _is_zero(c) for e, c in written.items()):
        unsaid = _Apart((e, c if c.parent() is B or c.valuation() < 0 else B(c)) for e, c in terms.items() if not _is_zero(c))
    v = min(written, default=0)
    zero = r._R._zero()
    return Series(r._R, v, [written.get(e, zero) for e in range(v, max(written, default=-1) + 1)], prec, unsaid, whole)


def _known_product(f, g, square=False):
    """The coefficients of f*g, {exponent: coefficient}, and its precision.  An unknown coefficient can be anything, also
    times the first one of the other factor, though that is O(p^n); but over Zq it is O(p^0) (_integral), and times
    O(p^n) it is O(p^n).

    EXAMPLES::

        sage: z = LaurentSeriesRing(Qq(9, 4, names='a'), 'z').gen(); f = 1 + z - 1 + O(z^3); f, f*(z + O(z^3))  # sagebrush only
        ((1 + O(3^4))*z + O(z^3), (1 + O(3^4))*z^2 + O(z^3))
        sage: z = PowerSeriesRing(Qq(9, 4, names='a'), 'z').gen(); ((1 + z - 1 + O(z^5))^2).prec()  # sagebrush only
        5
        sage: z = PowerSeriesRing(Zq(9, 4, names='a'), 'z').gen(); f = 1 + z - 1 + O(z^5); g = f^2; g, g[4], g[5]
        (O(3^4)*z + (1 + O(3^4))*z^2 + O(z^6), 0, O(3^4))
    """
    a, b, whole = f._known(), g._known(), f._integral() and g._integral()
    if not a and f._prec is None or not b and g._prec is None:
        return {}, None
    first = Series._first if whole else Series._low
    n = _minp(None if f._prec is None else f._prec + first(g), None if g._prec is None else g._prec + first(f))
    if whole and n is not None:
        a, b = f._filled(n - g._low()), g._filled(n - f._low())
    return _times_known(a, b, n, square), n


def _times_known(a, b, n, square=False):
    """The product of the coefficients a and b, {exponent: coefficient}, below x^n (all of it for None)."""
    r = {}
    for i, x in a.items():
        for j, y in b.items():
            if n is not None and i + j >= n or square and i > j:
                continue
            t = x * y * 2 if square and i < j else x * y  # (2*O(2^5) is O(2^6))
            r[i + j] = r[i + j] + t if i + j in r else t
    return r


def _unramified(B):
    """1 for an unramified extension of Qp, 2 for one of Zp, else 0."""
    return {"UnramifiedExtensionField": 1, "UnramifiedExtensionRing": 2}.get(type(B).__name__, 0)


def _over_numbers(K, B):
    """The common ring of K, an unramified extension of Zp or Qp, and B, ZZ or QQ.

    EXAMPLES::

        sage: z = PowerSeriesRing(Zq(9, 4, names='a'), 'z').gen(); q = QQ[['z']].gen(); f = z^2 - z^2 + O(z^5)
        sage: q + f, (q - f)[2], q*f, f(q), f(q)[2], (q + f).base_ring().is_field()
        ((1 + O(3^4))*z + O(z^5), O(3^4), O(z^6), O(z^5), O(3^4), True)
    """
    return K if B is _sa().ZZ else _frac(K)


class _Apart(dict):
    """The coefficients of a series that is written as O(p^n) at another place (Series._unsaid)."""


class _Shown(dict):
    """The coefficients of a quotient of O(p^n) terms, that is written as the series form."""
    form = None


def _hazy(c):
    """Whether c is O(p^n) in an unramified extension of Zp or Qp.  Sage prints such a coefficient, but leaves it out at
    the ends of a factor, a divisor or a Laurent series (Series._seen)."""
    return type(c).__name__ == "UnramifiedExtensionElement" and not c


def _root_near_1(c, d):
    """The d-th root next to 1 of a p-adic c = 1 + O(p^n), as far as c fixes it: a root r of c is 1 modulo the prime
    element, and r^p - 1 has the valuation of p (r - 1) where that of r - 1 is more than 1/(p - 1) of p's.

    EXAMPLES::

        sage: K = Qp(3, 4); z = PowerSeriesRing(K, 'z').gen(); [((K(1, n) + z + O(z^2))^e)[0] for n, e in ((4, 1/3), (4, 1/9), (2, 1/9), (2, 1/2))]
        [1 + O(3^3), 1 + O(3^2), 1 + O(3), 1 + O(3^2)]
    """
    B, n = c.parent(), int(c.precision_absolute())
    p, e = int(B.prime()), int(B.absolute_e() if callable(B.absolute_e) else B.absolute_e)
    k = n
    while d % p == 0:
        d //= p
        k -= e
    return B(1).add_bigoh(k if k == n or k * (p - 1) > e else 1)


def _vanishes(c):
    """Whether c is 0, or a series O(s^n), which can't be told from it."""
    return not c if isinstance(c, Series) else _is_zero(c)


def _unseen(c):
    """Whether c is 0 as far as it is known: 0, a series O(s^n), a p-adic number O(p^n)."""
    return _vanishes(c) or _inexact(c) and not c or _hazy(c)


def _latex_number(c):
    """c's latex when it is a plain number (an integer, a rational, an
    element of a prime field, which prints as its digits): 3, -\\frac{1}{2};
    else None."""
    import re
    if isinstance(c, bool):
        return None
    if isinstance(c, _F):
        if c.denominator == 1:
            return str(c.numerator)
        return "%s\\frac{%d}{%d}" % ("-" if c < 0 else "", abs(c.numerator), c.denominator)
    s = repr(c)
    return s if re.fullmatch(r"-?\d+", s) else None


def _latex_coeff(c):
    """(latex, unit, atomic) of a coefficient as Sage typesets it in a series:
    its own latex; unit 1 or -1 for an exact one or minus one (left out before a
    monomial), else 0; atomic when it is no sum (else \\left(...\\right) before a
    monomial: \\left(a + 1\\right) y, but -a y)."""
    lc = _latex_number(c)
    exact = lc is not None or type(c).__name__ in ("Polynomial", "NumberFieldElement", "AlgebraicNumber", "FiniteFieldElement", "MPolynomial")
    if lc is None:
        lc = str(_sa().latex(c))
    r = repr(c)
    body = r[1:] if r.startswith("-") else r
    atomic = " + " not in body and " - " not in body
    unit = 0
    if exact:
        if r == "1":
            unit = 1
        elif r == "-1":
            unit = -1
    return lc, unit, atomic


# (engine-bypass audit #2: the coefficients on a side from which an exact
# product or power over QQ or ZZ takes engine/arith zseries, the report's
# crossover)
_SERIES_ENGINE_MIN = 32


def _newton_reversion_base(B, c):
    """Whether reverse() may use Newton's iteration over coefficients in B, for the linear
    coefficient c: QQ, ZZ when c is 1 or -1, and exact fields (finite fields, number fields);
    False when either is unknown."""
    sa = _sa()
    if B is sa.QQ:
        return True
    if B is sa.ZZ:
        return c == 1 or c == -1
    try:
        if type(B).__name__ in ("IntegerModRing_", "FiniteField_ext"):
            return B.is_field() is True
        return B.is_exact() is True and B.is_field() is True
    except Exception:
        return False


def _series_engine(B, a, b, n, k=None):
    """The first n coefficients of a * b (b None: of a^k) by the engine's
    series_mul (series_pow), coefficients in B; for B QQ or ZZ, n and each
    side's length at least _SERIES_ENGINE_MIN.  Only the first n
    coefficients of each side are sent (and their denominators cleared).
    None otherwise, and when the engine refuses, for memory or past its own
    bounds (4096-bit coefficients, 131072 terms, its exponent and output
    estimates: a ValueError): the caller then computes them in Python, as
    before, so the route refuses nothing."""
    sa = _sa()
    if (B is not sa.QQ and B is not sa.ZZ) or n < _SERIES_ENGINE_MIN or len(a) < _SERIES_ENGINE_MIN:
        return None
    if b is not None and len(b) < _SERIES_ENGINE_MIN:
        return None
    from _sagebrush_lib import linalg, poly
    from math import lcm

    def scaled(cs):
        nd = [linalg._num_den(x) for x in cs]
        d = lcm(*[q for _, q in nd])
        return [x * (d // q) for x, q in nd], d

    try:
        na, da = scaled(a[:n])
        if b is None:
            r = poly.series_pow(na, k, n, da=da)
        else:
            nb, db = scaled(b[:n])
            r = poly.series_mul(na, nb, n, da=da, db=db)
    except (MemoryError, ValueError):
        return None
    return [B(x) for x in r]


_SQRT_NEWTON_MIN = 64
# (the coefficient size, in bits, past which the engine's series_mul refuses: Newton's inverse
# root then has nothing fast to multiply with, and the term-by-term solution is the faster one)
_SQRT_NEWTON_BITS = 4096


def _mul_trunc(R, a, b, n, strict=False):
    """The first n coefficients of a * b (lists of coefficients in R's base), by the engine's
    series_mul when _series_engine takes them, else by the schoolbook product; with strict,
    None instead when the engine refuses a product it was offered (n and both sides of
    _SERIES_ENGINE_MIN terms or more; shorter ones are not offered and go to the schoolbook)."""
    c = _series_engine(R._base, a, b, n)
    if c is None and strict and min(n, len(a), len(b)) >= _SERIES_ENGINE_MIN:
        return None
    if c is None:
        z = R._zero()
        c = [z] * n
        for i, x in enumerate(a[:n]):
            if _is_zero(x):
                continue
            for j, y in enumerate(b[:n - i]):
                c[i + j] = c[i + j] + x * y
    return list(c[:n]) + [R._zero()] * (n - len(c))


def _sqrt_newton(R, a, s0, n):
    """The first n coefficients of the square root of the series with coefficients a (constant
    term a[0] = s0^2, nonzero), with constant term s0: Newton's iteration h <- h + h(1 - a h^2)/2
    for a^(-1/2), which doubles the number of exact coefficients each step (over QQ every step is
    exact), with products by _mul_trunc; then the root is a * h.  None when its coefficients
    would outgrow the engine (the k-th coefficient of a^(-1/2) has about k times the bits of
    a/a[0]'s), judged first from a and then by any product the engine refuses: the caller then
    solves term by term."""
    from fractions import Fraction
    from _sagebrush_lib import linalg
    c0 = Fraction(*linalg._num_den(a[0]))
    bits = 1
    for x in a:
        q = Fraction(*linalg._num_den(x)) / c0
        bits = max(bits, q.numerator.bit_length(), q.denominator.bit_length())
    if n * (bits + 2) > _SQRT_NEWTON_BITS:
        return None
    half = R._div(R._one(), R._base(2))
    h = [R._div(R._one(), s0)]
    k = 1
    while k < n:
        k = min(2 * k, n)
        h2 = _mul_trunc(R, h, h, k, True)
        e = h2 and _mul_trunc(R, a[:k], h2, k, True)
        if e is None:
            return None
        d = [R._zero()] + [-x for x in e[1:]]
        hd = _mul_trunc(R, h, d, k, True)
        if hd is None:
            return None
        h = [(h[i] if i < len(h) else R._zero()) + hd[i] * half for i in range(k)]
    return _mul_trunc(R, a, h, n, True)


class Series:
    """A power series or Laurent series.

    EXAMPLES::

        sage: R.<w> = QQ[[]]; ps = w + 17/2*w^2 + 15/4*w^4 + O(w^6); ps
        w + 17/2*w^2 + 15/4*w^4 + O(w^6)
        sage: ps.exp()
        1 + w + 9*w^2 + 26/3*w^3 + 265/6*w^4 + 413/10*w^5 + O(w^6)
        sage: ps.prec(), ps.valuation(), ps.list()
        (6, 1, [0, 1, 17/2, 0, 15/4])

    Series compare at their common precision, so only exact ones hash:
    a series of finite precision, or with a coefficient of finite
    precision (O(p^k) included), is unhashable (Sage hashes the latter by
    value, though R([B(1, 2)]) == R([B(10, 3)]))::

        sage: B = Qp(3, 5); R = PowerSeriesRing(B, 'T'); a, b = R([B(1, 2)]), R([B(10, 3)])
        sage: a == b, b == a
        (True, True)
        sage: hash(a)  # sagebrush only
        Traceback (most recent call last):
        ...
        TypeError: unhashable: a power series with inexact coefficients [1 + O(3^2)]
        sage: R([B(0, 2)]) == 9, hash(R([B(0)])) == hash(0), hash(w^2 + 1) == hash(w^2 + 1)
        (True, True, True)

    Over an unramified extension of Zp or Qp the O(p^n) of terms that cancelled is asked for and computed with where
    it isn't written (Sage has 0); the coefficients behind O(z^k) are integral over Zq, unknown over Qq::

        sage: z = PowerSeriesRing(Qq(9, 4, names='a'), 'z').gen(); f = z^2 - z^2 + O(z^5); q = QQ[['z']].gen()
        sage: f, f[2], (-f)[2], (f + z)[2], (z - f)[2], (f*z)[3], (f/3)[2], (f/(1 + z))[3]  # sagebrush only
        (O(z^5), O(3^4), O(3^4), O(3^4), O(3^4), O(3^4), O(3^3), O(3^4))
        sage: q + f, (q + f)[2], (q*f)[3], f(q)[2]  # sagebrush only
        ((1 + O(3^4))*z + O(z^5), O(3^4), O(3^4), O(3^4))
        sage: PowerSeriesRing(Qp(3, 4), 'z')(f), LaurentSeriesRing(Qq(9, 4, names='a'), 'z')(f)[2], f.laurent_series()[2], f[:3][2]  # sagebrush only
        (O(z^5), O(3^4), O(3^4), O(3^4))
        sage: PowerSeriesRing(Qp(3, 4), 'z')(f)[2]  # sagebrush only
        O(3^4)
        sage: y = PowerSeriesRing(Zq(9, 4, names='a'), 'z').gen(); e = (1 + z - 1 + O(z^5))^2; d = (1 + y - 1 + O(y^5))^2
        sage: e.prec(), d.prec(), d[5], (d/3)[5]  # sagebrush only
        (5, 6, O(3^4), O(3^3))
        sage: (z + z.base_ring()(0).add_bigoh(1)).cos(4)[0]  # sagebrush only
        1 + O(3^2)
    """

    # (an element of a ring: iterable, as Sage's, but an entry, never a matrix or vector row)
    _sb_ring_element = True
    # (_unsaid: {exponent: O(p^n)}, the coefficients over an unramified extension of Zp or Qp that the written form
    # leaves out, as Sage's does; None nearly always.  Whatever is computed or asked for counts them.  An _Apart
    # has all known ones, and what is written is O(p^n) at another place: Sage writes z^2 - z^2 as O(3^4), at z^0)
    # (_whole: whether the coefficients behind O(x^prec) are known to be integral, over Zq; False where it isn't known)
    __slots__ = ("_R", "_v", "_c", "_prec", "_unsaid", "_whole")

    def __init__(self, R, v, c, prec, unsaid=None, whole=False):
        c = list(c)
        # normalize: strip leading zeros into the valuation, trailing zeros,
        # terms at or beyond the precision
        k = 0
        while k < len(c) and _is_zero(c[k]):
            k += 1
        c = c[k:]
        v += k
        if prec is not None:
            c = c[:max(0, prec - v)]
        if not R._unramified:
            if unsaid and _is_padic(R._base):
                # (Qp and Zp write each O(p^n))
                left = {**({} if type(unsaid) is _Apart else {v + i: x for i, x in enumerate(c)}), **unsaid}
                left = {e: x for e, x in left.items() if (prec is None or e < prec) and (e >= 0 or R._laurent)}
                v = min(left, default=0)
                c = [left.get(e, R._base(0)) for e in range(v, max(left, default=v - 1) + 1)]
            while c and _is_zero(c[-1]):
                c.pop()
            if not c:
                v = prec if prec is not None else 0
            self._R, self._v, self._c, self._prec, self._unsaid, self._whole = R, v, c, prec, None, False
            return
        left, apart = {}, type(unsaid) is _Apart
        while c:
            if _is_zero(c[-1]):
                c.pop()
            elif prec is not None and _hazy(c[-1]):
                x = c.pop()
                left[v + len(c)] = x
            else:
                break
        if not c:
            v = prec if prec is not None else 0
        elif R._laurent and _hazy(c[0]):
            k = next((i for i, x in enumerate(c) if not _hazy(x)), 0)
            left.update((v + i, x) for i, x in enumerate(c[:k]))
            c, v = c[k:], v + k
        if unsaid:
            left = unsaid if apart else {**left, **unsaid}
        if left:
            left = (_Apart if apart and c else dict)((e, x) for e, x in left.items() if _hazy(x) and not _is_zero(x) and (prec is None or e < prec) and (e >= 0 or R._laurent))
        self._R, self._v, self._c, self._prec, self._unsaid, self._whole = R, v, c, prec, left or None, whole

    def __setstate__(self, state):
        self._unsaid, self._whole = None, False  # (a series that was saved before it had these)
        for name, x in (state[1] if isinstance(state, tuple) else state).items():
            setattr(self, name, x)

    def _integral(self):
        """Whether all coefficients, the unknown ones too, are in Zq: so it is for a series over Zq that comes from
        exact ones by sums, products, quotients by units and derivatives, not for an integral or an exponential."""
        if self._whole or self._prec is not None:
            return self._whole
        return self._R._unramified == 2 and all(c.valuation() >= 0 for c in self._known().values())

    def _from(self, *fs):
        """self, a new series, computed from the series fs by an operation that keeps integral coefficients so."""
        if self._prec is not None and self._R._unramified == 2:
            self._whole = all(f._integral() for f in fs)
        return self

    def _first(self):
        """The first exponent of a coefficient that is not O(p^n), else the precision, else _low()."""
        e = min((e for e, c in self._known().items() if not _hazy(c)), default=self._prec)
        return self._low() if e is None else e

    def _filled(self, n):
        """_known() with O(p^0) for the unknown coefficients below x^n."""
        unknown = () if self._prec is None else range(self._prec, n)
        return {**self._known(), **dict.fromkeys(unknown, self._R._base(0).add_bigoh(0))}

    def _led(self):
        """self with the coefficients O(p^n) before its first known term taken as 0, as valuation() does: for what needs a
        first term, that is reversion, roots, and the values of a series with a precision.

        EXAMPLES::

            sage: z = LaurentSeriesRing(Qq(9, 4, names='a'), 'z').gen(); f = 1 + z - 1 + O(z^3)
            sage: f[0], f._led()[0], f.reverse()
            (O(3^4), 0, (1 + O(3^4))*z + O(z^3))
        """
        k = next((i for i, c in enumerate(self._c) if not _hazy(c)), None)
        if self._prec is None and k is None or not k and not self._unsaid:
            return self
        v = self._v + (k or 0)
        return Series(self._R, v, self._c[k or 0:], self._prec, {e: c for e, c in (self._unsaid or {}).items() if e > v}, self._whole)

    def _apart(self):
        """Whether what is written is O(p^n) at another place than what is known."""
        return type(self._unsaid) is _Apart

    def _items(self):
        """(exponent, coefficient) of the known terms, those that are not written too.

        EXAMPLES::

            sage: z = LaurentSeriesRing(Qq(9, 4, names='a'), 'z').gen(); f = z^2 - z^2; f, f._items(), f[0], f[2]  # sagebrush only
            (O(3^4), [(2, O(3^4))], 0, O(3^4))
        """
        if self._unsaid and self._apart():
            return list(self._unsaid.items())
        r = [(self._v + i, c) for i, c in enumerate(self._c)]
        return r + list(self._unsaid.items()) if self._unsaid else r

    def _known(self):
        """{exponent: coefficient}, without the exact zeros.

        EXAMPLES::

            sage: z = LaurentSeriesRing(Qq(9, 4, names='a'), 'z').gen(); f = 1 + z - 1; f, f._known()
            ((1 + O(3^4))*z, {1: 1 + O(3^4), 0: O(3^4)})
        """
        return {e: c for e, c in self._items() if not _is_zero(c)}

    def _low(self):
        """The first exponent of a coefficient that need not be 0, written or not."""
        return (min(self._unsaid) if self._apart() else min(self._v, *self._unsaid)) if self._unsaid else self._v

    def _doubtful(self):
        """Whether the written form of a result may leave out a coefficient O(p^n) of self."""
        return bool(self._unsaid) or bool(self._c) and (_hazy(self._c[0]) or _hazy(self._c[-1]))

    def _plain(self):
        """self as it is written."""
        return Series(self._R, self._v, self._c, self._prec, None, self._whole) if self._unsaid else self

    def _seen(self, first=True):
        """self with its last and (first) its first coefficients that are O(p^n) in an unramified extension unsaid.
        """
        c, n = self._c, len(self._c)
        if not c or not (first and _hazy(c[0]) or _hazy(c[-1])):
            return self
        while n and _hazy(c[n - 1]):
            n -= 1
        k = next((i for i, x in enumerate(c[:n]) if not _hazy(x)), n) if first else 0
        left = {} if self._apart() else {self._v + i: x for i, x in enumerate(c) if not k <= i < n and not _is_zero(x)}
        return Series(self._R, self._v + k, c[k:n], self._prec, {**(self._unsaid or {}), **left}, self._whole)

    def _factors(self, o, series):
        """As the product is written: self and the factor o (a series, else a scalar) without the coefficients O(p^n) of an unramified extension that
        Sage leaves out of a product: those before the last of O(p^n) + c*x^k, in one factor; the last ones of two others."""
        single = [all(map(_hazy, f._c[:-1])) for f in (self, o)]
        if single[0] or single[1]:
            k = 0 if single[0] else 1
            f = (self, o)[k]
            if series and len(f._c) > 1:
                f = Series(f._R, f._v + len(f._c) - 1, f._c[-1:], f._prec)
            return (f, o) if k == 0 else (self, f)
        if self._prec is None and o._prec is None:
            return self._seen(False), o._seen(False)
        return self, o

    # ---- data
    def parent(self):
        """The series ring.

        EXAMPLES::

            sage: R.<t> = QQ[[]]; t.parent()
            Power Series Ring in t over Rational Field
        """
        return self._R

    def base_ring(self):
        """The coefficient ring of the series."""
        return self._R.base_ring()

    def prec(self):
        """The absolute precision (+Infinity for an exact series).

        EXAMPLES::

            sage: R.<t> = QQ[[]]; (t + O(t^5)).prec(), t.prec()
            (5, +Infinity)
        """
        return _sa().Integer(self._prec) if self._prec is not None else _sa().infinity

    def precision_absolute(self):
        """The absolute precision.

        EXAMPLES::

            sage: R.<t> = QQ[[]]; (t + O(t^4)).precision_absolute()
            4
        """
        return self.prec()

    def precision_relative(self):
        """prec - valuation.

        EXAMPLES::

            sage: R.<t> = QQ[[]]; (t^2 + O(t^5)).precision_relative()
            3
            sage: R(0).precision_relative(), R(1).precision_relative()
            (0, +Infinity)
        """
        # (no known term, an exact zero or O(t^p): nothing to be relative to,
        # Sage's Python int 0)
        if not self._c:
            return 0
        if self._prec is None:
            return _sa().infinity
        return _sa().Integer(self._prec - self._seen()._v)

    def valuation(self):
        """The exponent of the first nonzero term.

        EXAMPLES::

            sage: R.<t> = QQ[[]]; (t^2 + t^3 + O(t^5)).valuation()
            2
            sage: O(t^5).valuation()
            5
            sage: L.<u> = LaurentSeriesRing(QQ); O(u^5).valuation()
            +Infinity

        A power series with no known term has its precision as valuation; a
        Laurent series, infinity (Sage's two conventions).

        A coefficient that cancels over an unramified extension of Zp is printed, O(3^4), but is no term::

            sage: R.<t> = Zq(9, 4); z = PowerSeriesRing(R, 'z', default_prec=3).gen(); f = 1 + z - 1
            sage: f, f/f, 1/f, f/z, f*z
            (O(3^4) + (1 + O(3^4))*z, 1 + O(3^4), (1 + O(3^4))*z^-1, 1 + O(3^4), (1 + O(3^4))*z^2)
            sage: f.valuation(), f.is_unit(), (1/(1 + z - z)).prec(), z + z^2 - z^2
            (1, False, +Infinity, (1 + O(3^4))*z + O(3^4)*z^2)
            sage: g = R(0, 1)/(1 + z); g, parent(g), parent((0*z + R(0, 1))/(0*z + 3))
            (O(3) + O(3)*z + O(3)*z^2, Power Series Ring in z over 3-adic Unramified Extension Ring in t defined by x^2 + 2*x + 2, Laurent Series Ring in z over 3-adic Unramified Extension Field in t defined by x^2 + 2*x + 2)
            sage: R(0, 1)/(3*z), (0*z + R(0, 1))/(9*z^2), (R(0, 1)*z)/(3*z)
            (O(3^0), (O(3^-1)), O(3^0)*z)
            sage: try: z/R(0, 1)
            ....: except ArithmeticError as e: print(type(e).__name__)
            PrecisionError
        """
        if not self._c:
            return _sa().infinity if self._R._laurent else self.prec()
        # (a leading coefficient that is zero to its precision, O(5^2), does not count: Sage's
        # R([O(5^2), 1]).valuation() is 1)
        k = next((i for i, c in enumerate(self._c) if bool(c)), None)
        if k is None:
            if self._R._laurent and _hazy(self._c[0]):
                return _sa().Integer(0)  # (as Sage's: of O(3^4) + O(3^4)*z)
            return _sa().infinity if self._prec is None or self._R._laurent else self.prec()
        return _sa().Integer(self._v + k)

    def valuation_zero_part(self):
        """self divided by x^valuation.

        EXAMPLES::

            sage: R.<t> = QQ[[]]; (t^2 + t^3).valuation_zero_part(), (t + O(t^3)).valuation_zero_part()
            (1 + t, 1 + O(t^2))
            sage: R(0).valuation_zero_part()
            Traceback (most recent call last):
            ...
            ValueError: power series has no valuation 0 part
        """
        v = self.valuation()
        if v is _sa().infinity or not self._c:
            raise ValueError("power series has no valuation 0 part")
        v = int(v)
        k = v - self._v
        return Series(self._R, 0, self._c[k:], self._prec - v if self._prec is not None else None, self._unsaid and {e - v: c for e, c in self._unsaid.items() if e > v})

    def degree(self):
        """The largest exponent of a nonzero term.

        EXAMPLES::

            sage: R.<t> = QQ[[]]; (t + 3*t^4 + O(t^6)).degree()
            4

        A coefficient that is a series O(s^3) or a p-adic zero does not count::

            sage: S.<s> = QQ[[]]; R.<y> = PowerSeriesRing(S); f = R([1, O(s^3)]); f, f.degree()
            (1 + O(s^3)*y, 0)
            sage: PowerSeriesRing(Qp(5, 4), 'z')([1, Qp(5, 4)(0, 1)]).degree()
            0

        Nor does a p-adic number O(p^n).  A Laurent series O(x^n) has the degree n - 1, that of the
        terms that would be known::

            sage: K = Qp(5, 4); f = K[['x']]([1, K(0, 2)]); f, f.degree(), f.exponents(), f.coefficients()
            (1 + O(5^4) + O(5^2)*x, 0, [0], [1 + O(5^4)])
            sage: L.<z> = LaurentSeriesRing(QQ); O(z^2).degree(), O(z^-2).degree(), L(0).degree()
            (1, -3, -1)
            sage: L.<z> = LaurentSeriesRing(K); L([0, K(0, 2)]).degree(), L([K(0, 2)], prec=4).degree()
            (-1, 3)
        """
        n = len(self._c)
        while n and _unseen(self._c[n - 1]):
            n -= 1
        if not n:
            return _sa().Integer(self._prec - 1 if self._R._laurent and self._prec is not None else -1)
        return _sa().Integer(self._v + n - 1)

    def __iter__(self):
        """The coefficients, as list() (iteration by index alone would never
        end: a coefficient past the precision is 0).

        EXAMPLES::

            sage: R.<t> = QQ[[]]; list(1 + 2*t + t^3 + O(t^5))
            [1, 2, 0, 1]

        A deliberate divergence (a coordinator ruling): equal series give
        equal lists, the coefficients up to the last nonzero one. Sage 10.10
        lists a p-adic series' explicit trailing zeros, so its two equal
        series below give [1 + O(3^5), 0, 0] and 0 in each is True::

            sage: R.<t> = PowerSeriesRing(Qp(3, 5))  # sagebrush only
            sage: [(list(f), 0 in f) for f in (R([1, 0, 0]), (1 + t^3).add_bigoh(3))]  # sagebrush only
            [([1 + O(3^5)], False), ([1 + O(3^5)], False)]
        """
        if not self._c:
            # (no coefficient known, at any precision, even 0: list()'s own [0] over Qp and Zp,
            # [] otherwise; indexing would read past the precision)
            return iter(self.list())
        if _hazy(self._c[-1]):
            return iter(self.list())
        start = self._v if (self._R._laurent or self._v < 0) else 0
        return (self[start + k] for k in range(len(self.list())))

    def list(self):
        """The coefficients from x^0 (power series) or x^valuation.

        EXAMPLES::

            sage: R.<t> = QQ[[]]; (t + 2*t^3 + O(t^5)).list(), O(t^3).list()
            ([0, 1, 0, 2], [])
        """
        out = self._R._base
        if not self._c:
            # (no coefficients known, as in O(t^3): [] as Sage gives, but
            # [0] over Qp and Zp, whose series list like their polynomials)
            return [_out(self._R._zero())] if _is_padic(self._R._base) else []
        # (a Laurent series lists from its valuation, as Sage: x.list() is [1])
        if self._v >= 0 and not self._R._laurent:
            if self._unsaid:
                return [self._coef(i) for i in range(self._v + len(self._c))]
            return [_out(c) for c in [self._R._zero()] * self._v + self._c]
        return [_out(c) for c in self._c]

    @property
    def padded_list(self):
        """The first n coefficients (zeros beyond the known ones), of a power series: a Laurent
        series has no padded_list, as in Sage (AttributeError).

        EXAMPLES::

            sage: R.<t> = QQ[[]]; (1 + t + O(t^3)).padded_list(5)
            [1, 1, 0, 0, 0]
            sage: L.<z> = LaurentSeriesRing(QQ); hasattr(z^2 + O(z^5), "padded_list")
            False
        """
        if self._R._laurent:
            raise AttributeError("'LaurentSeries' object has no attribute 'padded_list'")
        return self._padded_list

    def _padded_list(self, n=None):
        """padded_list of a power series."""
        L = self.list()
        if n is None:
            n = self._prec if self._prec is not None else len(L)
        else:
            n = _parents.coefficient_index(n)
        if self._unsaid:
            return [self._coef(i) for i in range(n)]
        return (L + [_out(self._R._zero())] * n)[:n]

    def coefficients(self):
        """The nonzero coefficients.

        EXAMPLES::

            sage: R.<t> = QQ[[]]; (t + 17/2*t^2 + 15/4*t^4 + O(t^6)).coefficients()
            [1, 17/2, 15/4]
        """
        return [_out(c) for c in self._c if not _unseen(c)]

    def exponents(self):
        """The exponents of the nonzero terms.

        EXAMPLES::

            sage: R.<t> = QQ[[]]; (t + 2*t^3 + O(t^5)).exponents()
            [1, 3]
        """
        return [self._v + i for i, c in enumerate(self._c) if not _unseen(c)]

    def __getitem__(self, n):
        """The coefficient of x^n, as Sage: in the base ring (over QQ an
        element of QQ), and an IndexError at or past the precision, where it
        is not known.

        EXAMPLES::

            sage: R.<t> = QQ[[]]; f = 1 + 2*t + O(t^3); f[1], f[1].parent(), f[2]
            (2, Rational Field, 0)
            sage: f[3]
            Traceback (most recent call last):
            ...
            IndexError: coefficient not known

        A coefficient that cancelled is known to its precision, also where it is not written (Sage says 0 there)::

            sage: f = 1 + LaurentSeriesRing(Qq(9, 4, names='a'), 'z').gen() - 1; f, f[0], (f/3)[0]  # sagebrush only
            ((1 + O(3^4))*z, O(3^4), O(3^3))
        """
        if isinstance(n, slice):
            return self._slice(n)
        if type(n).__name__ == "Expression":
            try:
                n = n.__index__()
            except TypeError:
                pass  # (no integer: as x[3/2], below)
        if not isinstance(n, int) and type(n).__name__ != "Integer" and not (type(n).__name__ == "Rational" and n.denominator() == 1):
            if hasattr(type(n), "_order"):
                # (a polynomial, an element of a finite field, a complex number: ordered, but no place in the series)
                if hasattr(type(n), "degree") and hasattr(type(n), "leading_coefficient"):
                    raise IndexError("coefficient not known")
                raise TypeError("'%s' object cannot be interpreted as an integer" % _sage_type_name(n))
            # (as Sage: an index past the terms, before the first or after the last, is 0, x[3/2] and
            # x[1.5]; among them it must be an integer; truncated, x[3/2] was the coefficient of x)
            if self._prec is not None and n >= self._prec:
                raise IndexError("coefficient not known")
            if n < (self._v if self._R._laurent else 0) or n > self.degree():
                return self._zero_coef()
            raise TypeError("'%s' object cannot be interpreted as an integer" % _sage_type_name(n))
        n = int(n)
        if self._prec is not None and n >= self._prec:
            raise IndexError("coefficient not known")
        c = self._coef(n)
        if self._R._base is _sa().QQ:
            from _sage_poly import _qq_coeff
            return _qq_coeff(c)
        return c

    def _slice(self, sl):
        """f[:n], the terms below x^n with f's precision, as Sage's (a power series)."""
        if self._R._laurent:
            raise NotImplementedError("slices of Laurent series")
        if sl.step is not None:
            raise IndexError("polynomial slicing with a step is not defined")
        if sl.start is not None:
            raise IndexError("polynomial slicing with a start is not defined")
        if sl.stop is None:
            return self
        k = max(0, int(sl.stop) - self._v)
        return Series(self._R, self._v, self._c[:k], self._prec, self._unsaid and {e: c for e, c in self._unsaid.items() if e < int(sl.stop)})

    def shift(self, n):
        """self times x^n (for a power series, the terms that stay at a nonnegative exponent).

        EXAMPLES::

            sage: R.<t> = QQ[[]]; t.shift(1), (t + O(t^3)).shift(-1), t.shift(-2)
            (t^2, 1 + O(t^2), 0)

        A Laurent series is shifted by the integer part of a fraction, as in Sage::

            sage: L.<z> = LaurentSeriesRing(QQ); z.shift(1/2), z.shift(-3/2), z.add_bigoh(-3/2)
            (z, 1, O(z^-1))

        A coefficient O(p^n) that isn't written counts::

            sage: z = PowerSeriesRing(Qq(9, 4, names='a'), 'z').gen(); f = z^2 - z^2 + O(z^5)
            sage: f.shift(1)[3], f.shift(-1)[1]  # sagebrush only
            (O(3^4), O(3^4))
        """
        n = int(n) if self._R._laurent else _whole(n)
        p = None if self._prec is None else self._prec + n
        unsaid = self._unsaid and type(self._unsaid)({e + n: c for e, c in self._unsaid.items()})
        if self._R._laurent:
            return Series(self._R, self._v + n, self._c, p, unsaid, self._whole)
        v, c = self._v + n, self._c
        if v < 0:
            c, v = c[-v:], 0
        return Series(self._R, v, c, None if p is None else max(p, 0), unsaid and {e: c for e, c in unsaid.items() if e >= 0}, self._whole)

    def _zero_coef(self):
        z = _out(self._R._zero())
        if self._R._base is _sa().QQ:
            from _sage_poly import _qq_coeff
            return _qq_coeff(z)
        return z

    def _coef(self, n):
        # the coefficient of x^n, 0 past the known ones (for the code here)
        if self._unsaid and (n in self._unsaid or self._apart()):
            return self._unsaid[n] if n in self._unsaid else self._zero_coef()
        k = n - self._v
        if 0 <= k < len(self._c):
            return _out(self._c[k])
        return _out(self._R._zero())

    def variable(self):
        """The name of the variable.

        EXAMPLES::

            sage: R.<t> = QQ[[]]; t.variable()
            't'
        """
        return self._R._name

    def is_zero(self):
        """Whether all known coefficients are 0.

        EXAMPLES::

            sage: R.<t> = QQ[[]]; O(t^3).is_zero(), t.is_zero()
            (True, False)
            sage: K = Qp(3, 5)
            sage: S.<T> = K[[]]
            sage: f = K(0, 2) + K(0, 1)*T + O(T^3); f, f.is_zero()
            (O(T^3), True)
        """
        # (p-adic coefficients O(p^k) count as 0, as in Sage)
        return all(not c for c in self._c)

    def __bool__(self):
        """False exactly when is_zero() (p-adic coefficients O(p^k) count as
        0, as in Sage).

        EXAMPLES::

            sage: K = Qp(3, 5)
            sage: S.<T> = K[[]]
            sage: bool(K(0, 2) + K(0, 1)*T + O(T^3)), bool(K(0, 2) + K(1, 1)*T + O(T^3))
            (False, True)
            sage: R.<t> = QQ[[]]; bool(O(t^3)), bool(t)
            (False, True)
        """
        return not self.is_zero()

    def is_unit(self):
        """Whether invertible in the power series ring.

        EXAMPLES::

            sage: R.<t> = QQ[[]]; (1 + t).is_unit(), t.is_unit()
            (True, False)
        """
        # the leading coefficient must be a unit of the base ring (2 is not
        # one in ZZ[[z]]); a Laurent series may have any valuation
        if not self._c or (self._v != 0 and not self._R._laurent):
            return False
        c = self._c[0]
        B = self._R._base
        if _hazy(c):
            return False
        # (over ZZ['a'] the constant term is a polynomial: int() of it raised TypeError)
        return _is_unit(B(c), B)

    # ---- printing
    def _printed(self):
        """The coefficients to print: none when all are p-adic numbers that are 0 to their precision
        (Sage: O(T^3), not O(3^2) + O(3)*T + O(T^3)); a series O(s^3) is always shown, and so is a
        zero of an extension of Qp in an exact series."""
        kept = _PADIC[1:] if self._prec is None else ()
        return [] if self.is_zero() and not any(isinstance(c, Series) or type(c).__name__ in kept for c in self._c) else self._c

    def __repr__(self):
        if type(self._unsaid) is _Shown and self._unsaid.form is not None:
            return repr(self._unsaid.form)
        name = self._R._name
        parts = []
        for i, c in enumerate(self._printed()):
            if _is_zero(c):
                continue
            e = self._v + i
            parts.append(_term(c, e, name, self._R._laurent))
        if self._prec is not None:
            if not parts:
                # (a bare O() shows its exponent: O(t^1), O(t^0), as Sage)
                parts.append((False, "O(%s^%d)" % (name, self._prec)))
            else:
                parts.append((False, "O(%s)" % (_mono(name, self._prec) if self._prec != 0 else "1")))
        if not parts:
            return "0"
        s = ("-" if parts[0][0] else "") + parts[0][1]
        for neg, t in parts[1:]:
            s += (" - " if neg else " + ") + t
        return s

    __str__ = __repr__

    def _latex_(self):
        """As Sage typesets a power series: each term is its coefficient's
        latex, a space and the monomial, a coefficient 1 (or -1) left out
        (hence "1 +  x"); the terms are joined by " + ", and "+ -" becomes
        "- "; a series with no nonzero term to its precision is
        "0 + \\cdots".  (Coefficients that are not plain numbers keep the
        earlier form.)

        EXAMPLES::

            sage: R.<x> = QQ[[]]; latex(1 + x + x^2/2 + O(x^4)), latex(-x/3 + O(x^2))
            (1 +  x + \\frac{1}{2} x^{2} + O(x^{4}), -\\frac{1}{3} x + O(x^{2}))
            sage: latex(2 - x + O(x^3)), latex(O(x^3)), latex(R(0)), latex(3 + O(x))
            (2 -  x + O(x^{3}), 0 + \\cdots, 0, 3 + O(x))

        A Laurent series as Sage writes one: a negative power as a fraction,
        no space before the monomial::

            sage: L.<z> = LaurentSeriesRing(QQ); latex(z^-2 + 1/3 + z + O(z^3)), latex(-z^-1 + 2 - z)
            (\\frac{1}{z^{2}} + \\frac{1}{3} + z + O(z^{3}), \\frac{-1}{z} + 2 - z)

        Coefficients that are not plain numbers keep the earlier form (here
        as Sage writes it)::

            sage: S.<y> = PowerSeriesRing(RR); latex(RR(1/3) + 2*y + O(y^3))
            0.333333333333333 + 2.00000000000000 y + O(y^{3})
        """
        if type(self._unsaid) is _Shown and self._unsaid.form is not None:
            return self._unsaid.form._latex_()
        name = self._R._name
        lau = self._R._laurent
        terms = []
        e = self._v - 1
        for c in self._printed():
            e += 1
            if _is_zero(c):
                continue
            lc, unit, atomic = _latex_coeff(c)
            if lau and e < 0:
                # (Sage: \\frac{c}{z^{k}}, the coefficient's own latex, its sign inside)
                lc = "\\frac{%s}{%s}" % (lc, name if e == -1 else "%s^{%d}" % (name, -e))
            elif e:
                # (Sage: a space between coefficient and monomial in a power
                # series, "2 x", none in a Laurent series, "2z"; a unit left out,
                # a sum in \\left(...\\right))
                sep = "" if lau else " "
                pre = "" if unit == 1 else "-" if unit == -1 else lc if atomic else "\\left(%s\\right)" % lc
                lc = pre + sep + (name if e == 1 else "%s^{%d}" % (name, e))
            terms.append(lc)
        if self._prec is not None:
            if not terms:
                return "0 + \\cdots"
            terms.append("O(%s)" % ("1" if self._prec == 0 else name if self._prec == 1 else "%s^{%d}" % (name, self._prec)))
        if not terms:
            return "0"
        return " + ".join(terms).replace("+ -", "- ").lstrip()

    # ---- arithmetic
    def _coerce(self, o):
        if type(o) is Series and o._R is self._R:
            return o
        if _no_operand(o, self._R._base):
            return None
        if isinstance(o, Series):
            if o._R is self._R:
                return o
            if _same_ring(o._R, self._R):
                # the same ring but another default precision: self's (Sage)
                return Series(self._R, o._v, o._c, o._prec, o._unsaid, o._whole)
            if o._R._laurent and not self._R._laurent and _same_ring(o._R._base, self._R._base):
                return o
            # (a series over another number field: its coefficients convert
            # when rational, but don't coerce: u + S(3), S over L, as Sage)
            # (raised, as master's failed conversion did: Q(3) == S(3) is not
            # silently False; a zero series converts, so u / S(0) is still a
            # ZeroDivisionError)
            if _number_field(o._R._base) and o._R._base is not self._R._base:
                from _sage_series_coerce import embeds
                if embeds(self._R._base):
                    return o._over(self._R._base, laurent=self._R._laurent or o._R._laurent)
            if _number_field(o._R._base) and _foreign_field(o._R._base, self._R._base) and any(not _is_zero(c) for c in o._c):
                raise TypeError("no canonical coercion from %s to %s" % (o._R, self._R))
            if o._R._name == self._R._name and _symbolic_base(self._R._base) and not _symbolic_base(o._R._base):
                return o._over(self._R._base)
            return self._R(o)
        if type(o).__name__ == "NumberFieldElement" and o._K is not self._R._base:
            from _sage_series_coerce import convert, embeds
            if embeds(self._R._base):
                return self._R(convert(o, self._R._base))
        if _residues(self._R._base) and (isinstance(o, float) or _inexact_parent(o) is not None):
            return None
        if _parents.in_no_ring(o):
            return None
        if type(self._R._base).__name__ == "_TowerRing" and _polynomial(o) or type(o).__name__ == "_TowerPolynomial" and not o.parent()._symbolic:
            # (nested polynomials convert by the names of the variables, y of ZZ['y'] in ZZ['x']['y'])
            import _sage_common_ring
            if _sage_common_ring.known(self._R):
                return _sage_common_ring.convert(o, o.parent(), self._R)
        if type(self._R._base).__name__ == "PolynomialRingInexact" and _polynomial(o) and _names(o.parent()) == _names(self._R._base):
            # (the a of QQ['a'] is a coefficient over RR['a']: it was read as the series variable)
            o = self._R._base(o)
        try:
            return self._R(o)
        except (TypeError, ValueError, ArithmeticError):
            return None

    def _lift_base(self, o, op=None):
        """self, moved to the common parent Sage uses with o when that
        differs, else self: the series ring over _target_base(o), and a
        Laurent series ring if either operand is one (QQ[[z]] meets a
        Laurent series over ZZ in QQ((z)), whichever comes first; the
        review's CORR-078-1)."""
        R, t = self._R, type(o)
        if t is Series or t is int:
            # (an integer or a series brings its ring alone, no value of its own, to the question)
            Q = o._R if t is Series else t
            if Q is R:
                return self
            key = "lift", op
            known = _facts(R, Q)
            if key not in known:
                known[key] = self._lift_to(o, op)
            to = known[key]
        else:
            to = self._lift_to(o, op)
        return self if to is None else self._over(to[0], laurent=to[1], dp=to[2], sparse=to[3])

    def _lift_to(self, o, op=None):
        """(coefficients, whether Laurent, default precision, whether sparse) of the common parent, None for self's."""
        R = self._R
        t = self._common_target(o, op)
        base, laurent = (self._target_base(o, op), R._laurent) if t is None else t
        from _sage_series_coerce import _holds_series, _kind
        if not laurent and isinstance(o, Series) and o._R._laurent:
            laurent = base is not R._base or not _holds_series(base, o._R)  # (else its elements are constants)
        if _same_ring(base, R._base) and laurent == R._laurent:
            return None
        if _polynomial(o) and _poly_base(base) and R._name in map(str, _names(base)) and len(_names(base)) > 1 and _kind(_numbers_under(base)) in ("inexact", "algebraic"):
            # (Sage has the series variable x as the x of RR['x,y'] then)
            raise NotImplementedError("a series in %s beside other polynomials in %s is not available in sagebrush yet" % (R._name, R._name))
        # the default precision as Sage: the other operand's parent when it
        # is the common one, the larger of the two when the common parent is
        # new (QQ[[z]], default 5, meets ZZ((z)), default 20, in QQ((z))
        # with 20), self's with a scalar (the review's CORR-6F0-1)
        dp, sparse = R._dp, R._sparse
        if isinstance(o, Series):
            S = o._R
            if base is S._base and laurent == S._laurent:
                dp, sparse = S._dp, S._sparse
            else:
                dp = max(R._dp, S._dp)
        elif base is not R._base and (R._var_poly(o) or laurent and R._base is _sa().QQ and _residues(base)):
            sparse = False
        return base, laurent, dp, sparse

    def _common_target(self, o, op=None):
        """(coefficient ring, Laurent) of the ring where self and o meet, a TypeError when they meet nowhere;
        None where _target_base has the rule (or o is no operand, or in self's ring)."""
        if isinstance(o, Series) and _same_ring(o._R, self._R) or _no_operand(o, self._R._base):
            return None
        L = _extension_base(self._R._base, o)
        if L is not None:
            return L, self._R._laurent
        if type(o).__name__ == "Rational" and _is_extension(self._R._base):
            return _frac(self._R._base), self._R._laurent  # (an element of QQ, integral or not, moves to the field)
        from _sage_series_coerce import Undecided, interval_base, target
        try:
            if type(o).__name__ == "RealIntervalElement":
                T = interval_base(self._R._base, o.parent(), op)
                t = None if T is None else (T, self._R._laurent)
            else:
                t = target(self._R, o)
        except Undecided:
            if type(o).__name__ == "RealIntervalElement" and _series_base(self._R._base):
                raise NotImplementedError("intervals as coefficients of series in the coefficients of %r are not available in sagebrush yet" % (self._R,)) from None
            return None
        if t is None:
            raise self._refusal(o, op or "+", (op or "").startswith("r"))
        return t

    def _refusal(self, o, op, reflected=False):
        """The TypeError for operands without a common ring, in their order."""
        P = _inexact_parent(o) or _parents.parent_of(o)
        a, b = (P, self._R) if reflected else (self._R, P)
        return TypeError("unsupported operand parent(s) for %s: '%r' and '%r'" % (op.removeprefix("r"), a, b))

    def _target_base(self, o, op=None):
        """The coefficient ring of self's parent with o.  p-adic bases: an
        element of Y joins a series over X in X if Y coerces into X, else
        over the p-adics with the larger cap, a field if either is
        (Zp(5, 4)[[T]] times an element of Zp(5) lands in Zp(5, 20)[[T]];
        Zp(5, 20)[[T]] plus one of Qp(5, 4) in Qp(5, 20)[[T]]); two series
        meet in the base that the other coerces into, else in the same
        pushout.  ZZ: the fraction field when o needs it (ZZ[[z]] meets 1/2
        or a series over QQ in QQ[[z]]).  Otherwise the base."""
        B = self._R._base
        if isinstance(o, Series) and o._R is self._R or _no_operand(o, B):
            return B
        S = _finite_scalar_ring(o, self._R._name)
        if S is None and _finite(B):
            S0 = _characteristic_zero(o, self._R._name)
            if S0 is not None:
                raise TypeError("unsupported operand parent(s) for %s: '%r' and '%r'" % ((op or "+").lstrip("r"), self._R, o.parent() if hasattr(o, "parent") else S0))
        if S is not None and S is not B and not _poly_base(B):
            # a residue: the coefficients reduce to its ring where they coerce into it (ZZ[[t]] with
            # GF(5)(3) is over GF(5), Zmod(6)[[t]] with GF(3)(2) over GF(3)); QQ with GF(p) too, for a
            # product or quotient only (Sage's action)
            return self._residue_base(S, op, scalar=not isinstance(o, Series) and not _poly_elt(o))
        if _is_padic(B):
            series = isinstance(o, Series) or type(o).__name__ == "Polynomial_padic"
            if series:
                P = o.parent().base_ring()
            elif type(o).__name__ == "pAdicCappedRelativeElement":
                P = o.parent()
            else:
                return B
            if P is B or not _is_padic(P):
                return B
            if P.prime() != B.prime():
                if type(o).__name__ == "Polynomial_padic":
                    raise TypeError("unsupported operand parent(s): '%r' and '%r'" % (self._R, o.parent()))
                return B
            from _sage_padic import _series_pushout, _coerces
            if isinstance(o, Series) and not _coerces(P, B) and _coerces(B, P):
                return P
            return _series_pushout(B, P)
        # an inexact number (RR, RDF, CC, CDF, RealField(p), ComplexField(p)) moves an exact base
        # to its field: QQ[[y]] times RR(1.5) is over RR, not 3/2 over QQ (Sage)
        I = None if isinstance(o, Series) else _inexact_parent(o)
        if I is not None and (B is _sa().ZZ or B is _sa().QQ):
            return I
        if I is not None and _poly_base(B) and B.base_ring() in (_sa().ZZ, _sa().QQ):
            return B.change_ring(I)
        if _poly_base(B) and not isinstance(o, Series):
            return self._poly_target(o, op)
        if isinstance(o, Series) and _same_ring(o._R._base, B):
            return B
        if isinstance(o, Series) and o._R._unramified and (B is _sa().ZZ or B is _sa().QQ):
            return _over_numbers(o._R._base, B)
        F = _frac(B)
        if F is B or _series_base(B):
            return B  # (for a ring of series, _common_target has found any larger ring)
        if isinstance(o, Series):
            return F if o._R._base is F else B
        if self._R._var_poly(o) and o.parent().base_ring() is F:
            return F
        try:
            B(o)
            return B
        except (TypeError, ValueError, ArithmeticError):
            pass
        try:
            F(o)
        except (TypeError, ValueError, ArithmeticError):
            return B
        return F

    def _residue_target(self, o, op=None):
        """The base of self's parent with o when the coefficients of just one of them, or of
        both, are residues (GF(q), Z/n): the ring that the other coerces into, so ZZ meets
        GF(7) in GF(7), never the residues' integer lifts in ZZ.  Residues don't meet QQ, a
        number field or residues of a coprime characteristic (Sage's TypeError; _residue_ring),
        but a series over QQ times or divided by a number of GF(q) is over GF(q) (Sage's action).
        A polynomial in another variable than the series' is refused too.
        None when this rule does not apply.

        EXAMPLES::

            sage: R.<t> = ZZ[[]]; S.<t> = GF(7)[[]]
            sage: (1 + 10*R.gen()) + (1 + 5*t), (1 + 10*R.gen()) * GF(7)(3)
            (2 + t, 3 + 2*t)
            sage: QQ[['t']].gen() + t
            Traceback (most recent call last):
            ...
            TypeError: unsupported operand parent(s) for +: 'Power Series Ring in t over Rational Field' and 'Power Series Ring in t over Finite Field of size 7'
        """
        R = self._R
        B = R._base
        series, poly = isinstance(o, Series), False
        if o is None or type(o) in (str, list, tuple, dict, set) or type(o).__name__ == "Expression" and (
                _residues(B) or (_number_field(B) or B is _sa().ZZ or B is _sa().QQ) and _foreign_symbol(o, B)):
            # (R("1") and R([1, 2]) convert; no operation does. An expression u was read as a polynomial, u as t)
            raise TypeError("no common parent of %r and a %s" % (R, type(o).__name__))
        if isinstance(o, int) or (series and o._R is R) or (isinstance(o, _F) and not _residues(B)):
            return None
        try:
            P = o.parent()
            t = type(P).__name__
            if series:
                S = P._base
            elif t in ("PolynomialRing_", "PolynomialRing_ff_", "PolynomialRing_nf_", "MPolynomialRing_") and not _poly_base(B):
                S, poly = P.base_ring(), True
            elif P is B:
                return None
            else:
                S = P
        except Exception:
            return None
        def refuse():
            return TypeError("unsupported operand parent(s) for %s: '%r' and '%r'" % (
                (op or "+").lstrip("r"), *((P, R) if (op or "").startswith("r") else (R, P))))
        sa = _sa()
        if poly and (B is sa.ZZ or B is sa.QQ or _residues(B) or _number_field(B)):
            # (a polynomial in another variable is no series in this one)
            if R._name not in _names(P):
                raise refuse()
            if t == "MPolynomialRing_":
                return None  # (_common_target's rule)
        T = _residue_ring(B, S)
        if T and not series and B is not T and (_residues(B) and int(T.characteristic()) == 1 or type(T).__name__ == "ResidueField"):
            # (a number of the zero ring Z/1 and a series over Z/n have no common ring, as Sage: 0 would
            # equal every series; two series meet over Z/1.  So it is with a number of a residue field and a
            # series over a ring that has not all of its elements)
            raise refuse()
        if poly and op == "/" and _residues(S) and not _is_domain(S):
            # (a division by a polynomial is one in the fraction field, which Z/n[t] has not)
            raise refuse()
        if T is False or T is B:
            return None
        if T is None:
            if not series and not poly and B is sa.QQ and (op or "").lstrip("r") in ("*", "/") and op != "r/" and S.is_field() and type(S).__name__ != "ResidueField":
                return S
            raise refuse()
        return T

    def _residue_base(self, S, op, scalar=True):
        """The ring where the base and the finite ring S meet, or Sage's TypeError."""
        B, sa = self._R._base, _sa()
        if B is sa.ZZ and not (scalar and type(S).__name__ == "ResidueField"):
            return S
        if B is sa.QQ:
            # (the residue field of a prime of a number field takes nothing from QQ, in Sage too)
            if scalar and op in ("*", "/") and S.is_field() and type(S).__name__ != "ResidueField":
                return S
        elif _finite(B):
            T = _residue_ring(B, S)
            # (a number of the zero ring Z/1, or of a residue field of more than its p numbers beside GF(p): no
            # common ring, as Sage)
            if T and not (scalar and T is not B and (int(T.characteristic()) == 1 or type(T).__name__ == "ResidueField")):
                return T
        elif type(B).__name__ != "_SymbolicRing" and hasattr(B, "characteristic") and B.characteristic() != 0:
            return B  # (a fraction field over GF(p), ...: its own conversion decides)
        raise TypeError("unsupported operand parent(s) for %s: '%r' and '%r'" % ((op or "+").lstrip("r"), self._R, S))

    def _poly_target(self, o, op=None):
        """The base of self's parent with o when the base B is a polynomial ring k[V], as Sage
        finds it: a polynomial over S in V (or in the series variable), or a number of S,
        moves the coefficients to the common ring of k and S. ZZ[x][[x]] with an element of
        QQ[x] is over QQ[x]; with 1/2 or GF(5)(2) over QQ[x] or GF(5)[x]; QQ[x][[x]] with
        GF(5)[x] over GF(5)[x]. A polynomial in another variable, and GF(p)[x][[x]] with QQ,
        are refused (TypeError)."""
        B = self._R._base
        sa = _sa()
        if _poly_elt(o):
            P = o.parent()
            W, S = _names(P), P.base_ring()
            V = _names(B)
            in_var = W == (self._R._name,) and self._R._name not in V
            poly = True
            if not in_var and not set(W) <= set(V):
                # B's variables among o's: a Laurent series meets o's ring (ZZ['y']((x)) and
                # QQ['x,y'] meet in QQ['x,y']((x))), unless B has the series variable; a power
                # series is refused (Sage, as probed)
                if set(V) < set(W) and self._R._name not in V and self._R._laurent:
                    k0 = B.base_ring()
                    k = _coef_pushout(k0, S)
                    # (Sage, as probed: a field of characteristic 0 with a finite field meets only by
                    # *, so + and - and o/s (r/) are refused, while QQ or ZZ with a number field meets
                    # in it; the test review's r760 U9. s/o is a RuntimeError)
                    char = lambda R: getattr(R, "characteristic", lambda: 0)()
                    action = k is not None and k0 is not sa.ZZ and char(k0) == 0 and char(k) != 0
                    if k is None or (action and op in ("+", "-", "r/")):
                        raise TypeError("unsupported operand parent(s): '%r' and '%r'" % (self._R, P))
                    if op == "/":
                        raise RuntimeError("no common parent of the coefficients for a division")
                    return P if k is S else P.change_ring(k)
                raise TypeError("unsupported operand parent(s): '%r' and '%r'" % (self._R, P))
        elif isinstance(o, int) and not isinstance(o, bool):
            S, poly, in_var = sa.ZZ, False, False
        elif isinstance(o, _F):
            if _symbolic_base(B) and type(o) is not _F:
                return B
            S, poly, in_var = sa.QQ, False, False
        elif type(o).__name__ in ("IntegerMod_int", "FiniteFieldElement", "NumberFieldElement") and hasattr(o, "parent"):
            S, poly, in_var = getattr(o, "_K", None) or o.parent(), False, False
        else:
            return B
        k0 = B.base_ring()
        k = _coef_pushout(k0, S)
        if k is None:
            raise TypeError("unsupported operand parent(s): '%r' and '%r'" % (self._R, S))
        if k is k0:
            return B
        # Sage's refusals (its coercion model, as probed): QQ with GF(p) meets only by an action
        # (* and /, not + or -); a polynomial in the series variable over other coefficients
        # meets a Laurent series not at all, nor QQ with GF(p); a division by a polynomial in
        # the base's variables over other coefficients fails (a RuntimeError in Sage), while
        # such a polynomial divided by a series (r/) is a series over the pushout (the
        # the test review's r760b V5)
        qq_gf = k0 is sa.QQ and _finite(k)
        if (qq_gf and op in ("+", "-")) or (in_var and (self._R._laurent or qq_gf)):
            raise TypeError("unsupported operand parent(s): '%r' and '%r'" % (self._R, S))
        if op == "/" and poly and not in_var:
            raise RuntimeError("no common parent of the coefficients for a division")
        return B.change_ring(k)

    def _over(self, base, laurent=None, dp=None, sparse=None):
        """self in the series ring over base (a Laurent series ring if asked;
        default precision dp, else self's; a sparse ring as self's unless given)."""
        R = self._R
        lau = R._laurent if laurent is None else laurent
        S = (LaurentSeriesRing if lau else PowerSeriesRing)(base, R._name, R._dp if dp is None else dp,
                                                               sparse=R._sparse if sparse is None else sparse)
        if _symbolic_base(base):
            # (variables and numbers are symbols there)
            from _sage_series_coerce import _bottom as numbers
            if self._c and type(numbers(R._base)).__name__ == "RealIntervalField_":
                raise NotImplementedError("intervals as symbols are not available in sagebrush yet")
            return Series(S, self._v, [S._symbol(c) for c in self._c], self._prec)
        if type(base).__name__ == "_TowerRing" or type(R._base).__name__ == "_TowerRing":
            import _sage_common_ring
            f = _sage_common_ring.by_names(R._base, S)
            return Series(S, self._v, [f(c) for c in self._c], self._prec, self._unsaid and type(self._unsaid)({e: f(c) for e, c in self._unsaid.items()}))
        if _number_field(R._base) and base is not R._base:
            from _sage_series_coerce import converter, embeds
            if embeds(base):
                return Series(S, self._v, list(map(converter(R._base, base), self._c)), self._prec)
        return S(self)

    def _ring_for(self, o, v):
        R = self._R
        if isinstance(o, Series) and o._R._laurent and not R._laurent:
            R = o._R
        if v < 0 and not R._laurent:
            R = R.laurent_series_ring()
        return R

    def __add__(self, o):
        if type(o) is not Series and _defers(self, o):
            return NotImplemented
        self, o = self._meet(o, "+")
        lifted = self._lift_base(o, "+")
        if lifted is not self:
            return lifted.__add__(o)
        return self._sum(o)

    def _sum(self, o):
        """self + o for an operand that leaves self in its ring."""
        o = self._coerce(o)
        if o is None:
            return NotImplemented
        p = _minp(self._prec, o._prec)
        if self._R._unramified and (self._unsaid or o._unsaid):
            terms = self._known()
            for e, c in o._known().items():
                terms[e] = terms[e] + c if e in terms else c
            return _told(self._plain()._sum(o._plain()), terms, p)._from(self, o)
        v = min(self._v if self._c else (p if p is not None else 0), o._v if o._c else (p if p is not None else 0))
        n = max(self._v + len(self._c), o._v + len(o._c)) - v
        if p is not None:
            n = min(n, max(0, p - v))
        zero = self._R._zero()
        c = [zero] * max(0, n)
        # (0 + x is x for fractions in lowest terms: no common denominator to find)
        fractions = type(zero).__name__ == "FractionFieldElement"
        for f in (self, o):
            for i, x in enumerate(f._c):
                k = f._v + i - v
                if 0 <= k < len(c):
                    c[k] = x if fractions and c[k] is zero and type(x) is type(zero) and x.parent() is zero.parent() else c[k] + x
        r = Series(self._ring_for(o, v), v, c, p)
        if not r._R._unramified:
            return r
        r._from(self, o)
        if r._R._laurent and r._c and all(map(_hazy, r._c)) and not all(map(_hazy, self._c)) and not all(map(_hazy, o._c)):
            # (as Sage's: z^2 - z^2 is O(3^4), of valuation 0; its own place is kept unsaid)
            if r._v:
                r._unsaid, r._v = _Apart(r._known()), 0
        return r

    def __radd__(self, o):
        f = self._over_quotient(o)
        if f is not None:
            return f.__radd__(f._R([o]))
        self._residue_target(o, "r+")  # (refuses in the operands' order)
        self._check_var(o, "+", True)
        return self.__add__(o)

    def __neg__(self):
        return (self._seen(False) if self._R._unramified else self)._negated()

    def _negated(self):
        return Series(self._R, self._v, [-c for c in self._c], self._prec, self._unsaid, self._whole)

    def __sub__(self, o):
        if type(o) is not Series and _defers(self, o):
            return NotImplemented
        self, o = self._meet(o, "-")
        lifted = self._lift_base(o, "-")
        if lifted is not self:
            return lifted.__sub__(o)
        return self._difference(o)

    def _difference(self, o):
        """self - o for an operand that leaves self in its ring."""
        o = self._coerce(o)
        if o is None:
            return NotImplemented
        if self._R._laurent and not self._c and self._prec is None:
            o = o._seen(False)  # (as Sage's: 0 - f is -f)
        return self + o._negated()

    def __rsub__(self, o):
        f = self._over_quotient(o)
        if f is not None:
            return f.__rsub__(f._R([o]))
        self._residue_target(o, "r-")
        self._check_var(o, "-", True)
        lifted = self._lift_base(o, "-")
        if lifted is not self:
            return lifted.__rsub__(o)
        return self._reflected_difference(o)

    def _reflected_difference(self, o):
        """o - self for an operand that leaves self in its ring."""
        o = self._coerce(o)
        if o is None:
            return NotImplemented
        if self._R._laurent and not o._c and o._prec is None:
            self = self._seen(False)
        return o + self._negated()

    def _residue_product(self, o, divide=False):
        R = self._R
        if not _number_field(R._base) or isinstance(o, (int, _F, Series)):
            return None
        from _sage_nf_more import _residue_action
        action = _residue_action(R._base, o, divide)
        if action is not None:
            Q, scale = action
            S = (LaurentSeriesRing if R._laurent else PowerSeriesRing)(Q, R._name, R._dp, sparse=R._sparse)
            return Series(S, self._v, [scale(c) for c in self._c], self._prec)

    def __mul__(self, o):
        product = self._residue_product(o)
        if product is not None:
            return product
        if type(o) is not Series and _defers(self, o):
            return NotImplemented
        o = _symbolic_factor(self._R, o)
        self, o = self._meet(o, "*")
        lifted = self._lift_base(o, "*")
        if lifted is not self:
            return lifted.__mul__(o)
        return self._product(o)

    def _product(self, o):
        """self * o for an operand that leaves self in its ring."""
        # (a polynomial in the series variable is a series: 0 of ZZ['t'] is the exact zero)
        series = isinstance(o, Series) or (not _no_operand(o, self._R._base) and self._R._var_poly(o))
        o = self._coerce(o)
        if o is None:
            return NotImplemented
        if (not self._c and self._prec is None and not self._unsaid) or (series and not o._c and o._prec is None and not o._unsaid):
            # (an exact zero series factor gives the exact zero, as Sage's: R(0)*(x + O(x^3)) is 0, not
            # O(x^3); a scalar 0 keeps the precision, 0*(x + O(x^3)) is O(x^3))
            return Series(self._ring_for(o, 0), 0, [], None)
        if not self._R._unramified:
            return self._times(o, False)
        square = self is o and self._c and type(self._c[0]).__name__ == "UnramifiedExtensionElement"
        if self._doubtful() or o._doubtful():
            whole = self._integral() and o._integral()
            terms, p = _known_product(self, o, square)
            self, o = self._plain(), o._plain()
            if self._c and o._c and any(_hazy(f._c[0]) or _hazy(f._c[-1]) for f in (self, o)):
                self, o = (f._plain() for f in self._factors(o, series))
            r = self._times(o, square)
            return _told(r, terms, r._prec if p is None else p, whole)  # (f*0 keeps the precision of f)
        return self._times(o, square)._from(self, o)

    def _times(self, o, square):
        """The product of the coefficients that are written."""
        # absolute precision: min(v(a) + prec(b), v(b) + prec(a))
        va = self._v if self._c else (self._prec or 0)
        vb = o._v if o._c else (o._prec or 0)
        p = _minp(None if self._prec is None else self._prec + vb, None if o._prec is None else o._prec + va)
        v = va + vb
        n = len(self._c) + len(o._c) - 1
        if p is not None:
            n = min(n, max(0, p - v))
        # (over QQ or ZZ, from 32 coefficients a side: engine/arith zseries's
        # series_mul, 7x at 32 terms and 265x at 1024, engine-bypass audit #2)
        c = _series_engine(self._R._base, self._c, o._c, n)
        if c is None:
            c = [self._R._zero()] * max(0, n)
            for i, x in enumerate(self._c):
                if i >= n:
                    break
                for j, y in enumerate(o._c):
                    if i + j >= n:
                        break
                    if not square or i == j or len(self._c) != len(o._c):
                        c[i + j] = c[i + j] + x * y
                    elif i < j:
                        c[i + j] = c[i + j] + x * y * 2  # (2*O(2^5) is O(2^6), as in Sage's f^2)
        if self._R._laurent and p is None and c and all(map(_hazy, c)):
            v = sum(f._v for f in (self, o) if all(map(_hazy, f._c)))  # (as Sage's: O(3^4)*z^2 is O(3^4))
        return Series(self._ring_for(o, v), v, c, p)

    def __rmul__(self, o):
        if _number_field(self._R._base):
            product = self._residue_product(o)
            if product is not None:
                return product
        f = self._over_quotient(o)
        if f is not None:
            return f.__rmul__(f._R([o]))
        self._residue_target(o, "r*")
        self._check_var(o, "*", True)
        return self.__mul__(o)

    def _check_var(self, o, op, reflected=False):
        e = self._no_common_poly(o, op, reflected)
        if e is not None:
            raise e

    def _meet(self, o, op, reflected=False):
        """self and o for the operation op: a series in another variable and one whose coefficients it can
        be are taken into the ring of the latter, a polynomial in the series variable and others is collected
        by the powers of the first; a TypeError when they have no common ring.

        EXAMPLES::

            sage: S.<s> = QQ[[]]; y = PowerSeriesRing(S, 'y').gen(); s + y, (s*y).parent() is y.parent()
            (s + y, True)
        """
        if isinstance(o, Series):
            if o._R._name != self._R._name:
                if _inner_variable(self._R, o._R) or o._R._name in _variables(self._R._base):
                    return self._acted(o, op), _constant_in(self._R, o)
                if _inner_variable(o._R, self._R) or self._R._name in _variables(o._R._base):
                    return _constant_in(o._R, self), o._acted(self, op) if op == "*" else o
                raise self._refusal(o, op, reflected)
            return self, o
        if _polynomial(o) or type(o).__name__ == "_TowerPolynomial":
            self._check_var(o, op, reflected)
        f = self._over_quotient(o)
        return (self, o) if f is None else (f, f._R([o]))

    def _over_quotient(self, o):
        """self over the quotient ring of o, where that is a quotient of a
        ring the coefficients map into (as ZZ['x'] and GF(7)['x'] do, for
        one of GF(7)['x']); else None.

        EXAMPLES::

            sage: S = GF(7)['x']; w = S.quotient(S.gen()^2 + 1, 'w').gen(); z = S[['z']].gen()
            sage: w + z, z*w, z - w, w == z.parent()(S.gen()), (w + z).parent()
            (w + z, w*z, 6*w + z, True, Power Series Ring in z over Univariate Quotient Polynomial Ring in w over Finite Field of size 7 with modulus x^2 + 1)
        """
        if type(o).__name__ != "QuotientElement":
            return None
        Q, B = o.parent(), self._R._base
        if type(Q).__name__ != "QuotientRing_" or not type(B).__name__.startswith("PolynomialRing_") or str(B.variable_name()) != str(Q._R.variable_name()):
            return None
        from _sage_mpoly import _coerces_into as into
        return self._over(Q) if into(B, Q._R) else None

    def _acted(self, c, op):
        """self beside the coefficient c for a product or a quotient by c: numbers of QQ reduced to c's
        finite field (Sage's action; a sum has no common ring), any other series as it is."""
        from _sage_series_coerce import _bottom as numbers
        K = numbers(c._R)
        if op not in ("*", "/") or numbers(self._R) is not _sa().QQ or not (_finite(K) and K.is_field()):
            return self

        def reduced(B):
            if isinstance(B, SeriesRing_):
                return (LaurentSeriesRing if B._laurent else PowerSeriesRing)(reduced(B._base), B._name, B._dp, sparse=B._sparse)
            return K if B is _sa().QQ else B.change_ring(K)
        return self._over(reduced(self._R._base))

    def _foreign_poly(self, o, op="+"):
        """Whether o is a polynomial that has no common ring with self."""
        return self._no_common_poly(o, op) is not None

    def _no_common_poly(self, o, op="+", reflected=False):
        """The TypeError for a polynomial o that has no common ring with self; None for other operands."""
        if not (_polynomial(o) or type(o).__name__ == "_TowerPolynomial"):
            return None
        from _sage_series_coerce import Undecided, target
        try:
            return self._refusal(o, op, reflected) if target(self._R, o) is None else None
        except Undecided:
            return None

    def __truediv__(self, o):
        product = self._residue_product(o, True)
        if product is not None:
            return product
        if type(o) is not Series and (_defers(self, o) or _parents.in_no_ring(o)):
            return NotImplemented
        o = _symbolic_factor(self._R, o)
        if isinstance(o, Series) and _inner_variable(self._R, o._R):
            return self._coefficient_div(o)
        if isinstance(o, Series) and o._R._name != self._R._name and o._R._name in _variables(self._R._base):
            # (a series in the variable of polynomials that are the coefficients: over the series there)
            f, g = self._meet(o, "/")
            return f._lift_base(g, "/")._coefficient_div(o)
        self, o = self._meet(o, "/")
        if _no_operand(o, self._R._base):
            return NotImplemented
        if self._residue_target(o, "/") is not None:
            return self._lift_base(o, "/").__truediv__(o)
        B = self._R._base
        L = _extension_base(B, o)
        if L is not None:
            return self._over(L if isinstance(o, Series) else L.fraction_field()).__truediv__(o)
        if type(B).__name__ == "_TowerRing" and B._symbolic and (isinstance(o, (int, _F)) or _is_symbolic(o) or _inexact_parent(o) is not None):
            # (a symbol, not 0, is a unit of SR['x'])
            c = B.base_ring()(_inexact_parent(o)(o) if isinstance(o, float) else o)
            if _is_zero(c):
                raise ZeroDivisionError("symbolic division by zero")
            return Series(self._R, self._v, [x * (1 / c) for x in self._c], self._prec)
        if type(o).__name__ == "FractionFieldElement" and _names(o.parent()._R) == (self._R._name,):
            # (1/(1 + p), p in QQ['x'], divides as a series, not as a scalar: x/(1/(1 + p)) over QQ['a'] was (a + 1)*x)
            t = self._common_target(o)
            if t is not None:
                s = self._over(t[0], laurent=t[1])
                return s.__truediv__(s._R(o))
        S = _finite_scalar_ring(o, self._R._name)
        if S is None and _finite(B):
            self._target_base(o, "/")  # (its TypeError)
        # (a polynomial in the series variable divides as a series, not as a scalar)
        scalar = not isinstance(o, Series) and not self._R._var_poly(o)
        if scalar and _inexact_parent(o) is not None:
            # by an inexact number: in its field first (Sage: (1 + x)/RR(1.5) over ZZ is over RR)
            T = self._target_base(o, "/")
            if T is not B:
                return self._over(T).__truediv__(o)
        if _series_base(B) and scalar:
            return self._series_scalar_div(o)
        if _is_padic(B) and scalar:
            self._common_target(o)  # (a TypeError for RR(2), GF(5)(2): no common ring)
            # by a scalar: over the fraction field (Sage: T/2 and T/Zp(5)(2)
            # are over Qp; the review's CORR-D9E-2), joined with the
            # scalar's own fraction field
            # (not another number field's element, which Qp converts when
            # rational, nor a vector over one: a TypeError, as Sage and master)
            if _foreign_nf(o, B) or _foreign_nf_ring(o, B):
                return NotImplemented
            F = B if B._field else B.fraction_field()
            if type(o).__name__ == "pAdicCappedRelativeElement" and o.parent().prime() == B.prime():
                from _sage_padic import _series_pushout
                F = _series_pushout(F, o.parent().fraction_field())
            s = self if F is B else self._over(F)
            c = F(o)
            if c.is_zero():
                # (Sage's two errors: an exact zero, and a zero known to a precision)
                if _inexact(c):
                    from _sage_padic import PrecisionError
                    raise PrecisionError("cannot divide by something indistinguishable from zero")
                raise ZeroDivisionError("cannot divide by zero")
            return Series(s._R, s._v, [x / c for x in s._c], s._prec)
        if scalar and not isinstance(o, int):
            # by a number of another field, or a fraction: in the common ring first
            lifted = self._lift_base(o, "/")
            if lifted._R._laurent != self._R._laurent or lifted._R._base is not B and lifted._R._base is not _frac(B):
                return lifted.__truediv__(o)
        F = _frac(B)
        if _poly_base(B) and not isinstance(o, Series):
            # the common parent first (Sage: x/(1/2) over ZZ[x] is in QQ[x][[x]]; a
            # polynomial in another variable is refused)
            T = self._poly_target(o, "/")
            if T is not B:
                return self._over(T).__truediv__(o)
        if _poly_base(B) and scalar and _poly_elt(o) and _same_ring(o.parent(), B) and not _is_domain(B) and not (_is_zero(o) or _is_unit(o, B)):
            raise TypeError("%r has zero divisors, so there is no field of fractions to divide by %s in" % (B, o))
        if _poly_base(B) and scalar:
            s = self._poly_scalar_div(o)
            if s is not None:
                return s
        if F is not B and scalar:
            # by a scalar: over the fraction field (Sage: z/2 and z/1 are in
            # QQ[[z]]); not another number field's element, which QQ(x)
            # converts when rational (Sage's pushout into it is #3761)
            if _foreign_nf(o, F):
                return NotImplemented
            s = self._over(F)
            c = F(o)
            if _is_zero(c):
                raise ZeroDivisionError("division by zero")
            if _hazy(c) and self._unsaid and not self._c:
                return Series(s._R, 0, [], self._low())  # (O(p^n)/O(p^n) can be anything)
            return Series(s._R, s._v, [s._R._div(x, c) for x in s._c], s._prec, s._unsaid and type(s._unsaid)({e: s._R._div(x, c) for e, x in s._unsaid.items()}), s._R._unramified and c.valuation() == 0 and self._integral())
        lifted = self._lift_base(o)
        if lifted is not self:
            return lifted.__truediv__(o)
        o2 = self._coerce(o)
        if o2 is None:
            return NotImplemented
        if o2._c and all(map(_hazy, o2._c)):
            if scalar:
                from _sage_padic import PrecisionError
                raise PrecisionError("cannot divide by something indistinguishable from zero")
            raise (ArithmeticError if o2._R._laurent else TypeError)("%s, by which to divide, is 0 to its precision" % (o2,))
        if scalar and type(B).__name__ == "UnramifiedExtensionField" and o2._c and not _hazy(o2._c[0]):
            c = o2._c[0]
            return Series(self._R, self._v, [x / c for x in self._c], self._prec, self._unsaid and type(self._unsaid)({e: x / c for e, x in self._unsaid.items()}), self._whole and c.valuation() == 0)
        if self._R._unramified and (self._doubtful() or o2._doubtful()):
            q, whole = self._plain()._quotient(o2._plain(), scalar, F), self._integral() and o2._integral_inverse()
            if self is not o2:  # (f/f is 1, whatever f is)
                terms, p = _known_product(self, o2._seen()._known_inverse())
                if scalar or not all(map(_hazy, self._c)):
                    q = _told(q, terms, p)
                else:
                    # (O(p^n) terms only: written as Sage does, O(3)/(1 + z) as exact and to the default precision)
                    exact = q._prec is None and self._prec is None and o2._prec is None
                    r = _told(Series(q._R, 0, [], None), terms, None if exact else p)
                    if exact:
                        q = Series(q._R, q._v, q._c, None, _Apart(r._unsaid or {}))
                    else:
                        r._unsaid = _Shown(r._unsaid or {})
                        r._unsaid.form, q = q._plain(), r
            q._whole = whole and q._R._base is B
            return q
        q = self._quotient(o2, scalar, F)
        if q._R._unramified == 2 and q._prec is not None and q._R._base is B:
            q._whole = self._integral() and o2._integral_inverse()
        return q

    def _integral_inverse(self):
        """Whether 1/self has integral coefficients: self has, and the first that is not O(p^n) is a unit."""
        c = self._known().get(self._first())
        return c is not None and not _hazy(c) and c.valuation() == 0 and self._integral()

    def _quotient(self, o2, scalar, F):
        """The quotient of the coefficients that are written; F is the fraction field of the coefficients."""
        B = self._R._base
        o2 = o2._seen()._plain()
        if self._c and not scalar and all(map(_hazy, self._c)):
            # (as Sage's: the last coefficient, at its own place, times the inverse of o without its power of z)
            q = Series(self._R, self._v + len(self._c) - 1, self._c[-1:], None)
            u = Series(o2._R, 0, o2._c, None if o2._prec is None else o2._prec - o2._v)
            if u._c and _is_unit(u._c[0], B):
                u = u.inverse()  # (exact, or its O(z^20) would leave 0 of O(3) + O(3)*z + ...)
                return Series(self._R, q._v, (q * Series(u._R, u._v, u._c, None))._c, None)
            self, o2 = q, u  # (O(3)/(3*z) over Zq is O(3)/3, O(3^0): not an exact 0)
        if self._c and _hazy(self._c[0]):
            if o2._v:
                k = next((i for i, c in enumerate(self._c) if not _hazy(c)), len(self._c))
                self = Series(self._R, self._v + k, self._c[k:], self._prec)
            elif not scalar:
                self = self._factors(o2, True)[0]._plain()
        if not o2._c or _series_base(B) and _vanishes(o2._c[0]):
            raise ZeroDivisionError("Can't divide by something indistinguishable from 0")
        if o2._R._laurent and not self._R._laurent:
            # by a Laurent series: the quotient is one too (Sage: z/L(1) in L)
            return self._over(self._R._base, laurent=True).__truediv__(o2)
        if F is not B:
            # over ZZ or Zp: Sage's rule for a base that is not a field
            return self._ring_div(o2)
        if not _is_domain(B) and not _is_unit(o2._c[0], B):
            raise ValueError("constant term %r is not a unit" % (o2._c[0],))
        if not self._c and self._prec is None:
            # an exact zero stays exact (Sage: 0/(1 + t) is 0)
            return Series(self._R, 0, [], None)
        if o2._prec is None and len(o2._c) == 1 and o2._v == 0 and self._prec is None and not _is_padic(B):
            # exact division by a constant stays exact
            d = o2._c[0]
            if _inexact_parent(d) is not None:
                # (an inexact field multiplies by the inverse, as Sage: (1 + y)/CDF(1, 2) has
                # 0.19999999999999998 - 0.39999999999999997*I)
                inv = self._R._div(self._R._one(), d)
                return Series(self._R, self._v, [c * inv for c in self._c], None)
            return Series(self._R, self._v, [self._R._div(c, d) for c in self._c], None)
        q = self * o2.inverse()
        if not self._R._laurent and not o2._R._laurent and q._R._laurent and (q._v >= 0 if q._c else q._prec is None or q._prec >= 0):
            # (no negative powers: a power series, as Sage's x/x and (x^2 + O(x^5))/x; x/x^2 is a Laurent series)
            return Series(q._R.power_series_ring(), q._v, q._c, q._prec, q._unsaid, q._whole)
        return q

    def _coefficient_div(self, o):
        """self / o for a series o in the variable of a ring of series under the coefficients: that ring
        alone becomes its fraction field.

        EXAMPLES::

            sage: S.<s> = QQ[[]]; R.<y> = PowerSeriesRing(S); (y/s).parent()
            Power Series Ring in y over Laurent Series Ring in s over Rational Field
            sage: (y/s).exp(3)
            1 + (s^-1)*y + (1/2*s^-2)*y^2 + O(y^3)
        """
        f, g = self._meet(o, "/")
        f = f._lift_base(g, "/")

        def over(P):
            # (P with the ring in o's variable replaced by its fraction field, and that field)
            if P._name == o._R._name:
                F = _frac(P)
                return F, F
            k, F = over(P._base)
            return (LaurentSeriesRing if P._laurent else PowerSeriesRing)(k, P._name, P._dp, sparse=P._sparse), F
        T, F = over(f._R._base)
        c = F(o)
        if _vanishes(c) or _series_base(F._base) and _vanishes(c._c[0]):
            raise ZeroDivisionError("Can't divide by something indistinguishable from 0")
        if not F._laurent and not _is_unit(c, F):
            raise ValueError("constant term %r is not a unit" % (c._coef(0),))
        f, inv = f._over(T), _nested(T, F(c.inverse()))
        return Series(f._R, f._v, [x * inv for x in f._c], f._prec)

    def _series_scalar_div(self, o):
        """self / o over a ring of series, o no series: over the common ring (QQ[[s]] for an integer
        and ZZ[[s]]) where o is a unit, else over its fraction field.

        EXAMPLES::

            sage: S.<s> = ZZ[[]]; R.<y> = PowerSeriesRing(S); f = (1 + y)/2; f, f.parent()
            (1/2 + 1/2*y, Power Series Ring in y over Power Series Ring in s over Rational Field)
            sage: g = R([1, 2], 3)/QQ['s'].gen(); g, g.base_ring()
            (s^-1 + (2*s^-1)*y + O(y^3), Laurent Series Ring in s over Rational Field)
        """
        f = self._lift_base(o, "/")
        T = _rational_base(f._R._base)
        if T is not f._R._base and not _poly_base(_bottom(f._R._base)):
            f = f._over(T)
        g = f._coerce(o)
        if g is None:
            return NotImplemented
        c = g._coef(0)
        if not c:
            raise ZeroDivisionError("division by zero")
        for T in (T, _frac(T)):
            if _is_unit(c, f._R._base):
                break
            f, c = f._over(T), T(c)
        inv = f._R._div(f._R._one(), c)
        return Series(f._R, f._v, [x * inv for x in f._c], f._prec)

    def _poly_scalar_div(self, o):
        """self / o over a polynomial base B when o is a unit of B (x/2 over QQ['a']), or a
        number that is a unit of B over the fraction field of B's coefficients (x/2 over
        ZZ['a'] lands in QQ['a'][[x]]), as Sage; else None (the fraction field of B)."""
        B = self._R._base
        try:
            c = B(o)
        except (TypeError, ValueError, ArithmeticError):
            c = None
        if c is not None and _poly_unit(c, B) and not (B.base_ring() is _sa().ZZ and isinstance(o, (int, _F))):
            # (x/1 over ZZ['a'] is over QQ['a'], as Sage)
            inv = B(B.base_ring()(1) / B.base_ring()(c.constant_coefficient() if hasattr(c, "constant_coefficient") else c.list()[0]))
            return Series(self._R, self._v, [x * inv for x in self._c], self._prec)
        k = B.base_ring()
        if k is _sa().ZZ:
            try:
                q = _sa().QQ(o)
            except (TypeError, ValueError, ArithmeticError):
                return None
            if q == 0:
                raise ZeroDivisionError("division by zero")
            return self._over(B.change_ring(_sa().QQ)) / q
        return None

    def _ring_div(self, g):
        """self / g over a base that is not a field (ZZ, Zp), as Sage (whose
        output served as the oracle).  By an exact monomial c z^v: if c is a
        unit, the quotient stays over the base when it is a power series or
        self is a Laurent series; a Laurent series is divided coefficient by
        coefficient when c divides each of them (2 w/2 = w; else Sage's
        refusal); otherwise the quotient is a Laurent series over the
        fraction field (z/(2 z) = 1/2, 1/z).  By anything else the constant
        term of g / z^v must be a unit (else ValueError), and the quotient
        stays over the base unless it needs negative powers in a power
        series ring (then: Laurent over the fraction field).  An exact zero
        stays exact.  (A Laurent divisor made self a Laurent series first.)"""
        R = self._R
        B = R._base
        vg = g._v
        vf = self._v if self._c else (self._prec if self._prec is not None else vg)
        prec = None if self._prec is None else self._prec - vg
        if g._prec is None and len(g._c) == 1:
            c = g._c[0]
            if _is_unit(c, B) and (vf >= vg or R._laurent):
                ci = R._div(1, c)
                return Series(R, self._v - vg, [x * ci for x in self._c], prec)
            if R._laurent:
                q = [_exact_quo(x, c, B) for x in self._c]
                if all(t is not None for t in q):
                    return Series(R, self._v - vg, q, prec)
                if _series_base(B):
                    return self._over(_frac(B)) / g._over(_frac(B))
                # (Sage's refusals: over ZZ, and over Zp)
                if _is_padic(B) or _is_extension(B):
                    raise ValueError("negative valuation")
                if type(B).__name__ == "PolynomialRing_ff_":
                    raise ValueError("not integral")  # (Sage, over GF(p)[a])
                raise ArithmeticError("division not defined")
        else:
            c0 = g._c[0]
            if _series_base(B) and not _is_unit(c0, B) and _frac(B) is not B:
                # (Sage refuses 1/(s + y); it has an inverse over the Laurent series in s.  A quotient over
                # B stays there: (s + y)/(s + y))
                q = self._over(_frac(B)) / g._over(_frac(B))
                try:
                    return Series(R, q._v, [B(c) for c in q._c], q._prec) if q._v >= 0 or R._laurent else q
                except (TypeError, ValueError, ArithmeticError):
                    return q
            if not _is_unit(c0, B):
                raise ValueError("constant term %r is not a unit" % (c0,))
            if vf >= vg or R._laurent:
                if not self._c and self._prec is None:
                    return Series(R, 0, [], None)
                u = Series(g._R, 0, g._c, None if g._prec is None else g._prec - vg)
                return Series(R, self._v - vg, self._c, prec) * u.inverse()
        F = _frac(B)
        return self._over(F, laurent=True) / g._over(F, laurent=True)

    def __rtruediv__(self, o):
        o = _symbolic_factor(self._R, o)
        T = None if isinstance(o, Series) else self._residue_target(o, "r/")
        if T is not None:
            # (its inverse over ZZ would do, so a Laurent series over Z/n is fine here)
            s = self._over(T, sparse=self._R._sparse and not self._R._var_poly(o))
            if s._R._laurent and not _is_domain(T) and s._c and _is_unit(s._c[0], T):
                o = s._coerce(o)
                return o if o._prec is None and not o._c else o * s.inverse()
            return s.__rtruediv__(o)
        if self._R._laurent and not isinstance(o, Series) and not _is_domain(self._R._base):
            raise ValueError("must be an integral domain")  # (Sage: 1/(1 + x) over Zmod(4))
        self._check_var(o, "/", True)
        lifted = self._lift_base(o, "r/")
        if lifted is not self:
            return lifted.__rtruediv__(o)
        o = self._coerce(o)
        if o is None:
            return NotImplemented
        return o / self

    def quo_rem(self, o):
        """The quotient and remainder of series over a field: the
        remainder is 0 where o's valuation allows, else the series itself.

        EXAMPLES::

            sage: R.<t> = QQ[[]]; (t^2 + t^3).quo_rem(2*t), t.quo_rem(t^2), t.quo_rem(1 + t + O(t^3))
            ((1/2*t + 1/2*t^2, 0), (0, t), (t - t^2 + t^3 + O(t^4), 0))
            sage: L.<z> = LaurentSeriesRing(QQ); z.quo_rem(1), z.quo_rem(z^2)
            ((z, 0), (z^-1, 0))
            sage: (z + z^2).quo_rem(QQ[['z']].gen())
            (1 + z, 0)

        A power series stays one: it is divided in its ring by a Laurent series without a pole::

            sage: x = QQ[['z']].gen(); x.quo_rem(z^2), x.quo_rem(z), x.quo_rem(z)[0].parent()
            ((0, z), (1, 0), Power Series Ring in z over Rational Field)
            sage: x.quo_rem(1/z)
            Traceback (most recent call last):
            ...
            TypeError: z^-1 is not a power series
        """
        if isinstance(o, Series) and not _same_ring(self._R, o._R) or _poly_elt(o):
            # (a series of a ring that goes into this one, or the other way)
            S = (self + o).parent()
            if getattr(S, "_name", None) == self._R._name and isinstance(S, SeriesRing_):
                if S._laurent and not self._R._laurent:
                    o = S(o)
                    if o._v < 0 and o._c or o._prec is not None and o._prec < 0:
                        raise TypeError("%s is not a power series" % (o,))
                    S = PowerSeriesRing(S._base, S._name, self._R._dp)
                    o = Series(S, o._v if o._c else 0, o._c, o._prec)
                if not _same_ring(S, self._R):
                    return S(self).quo_rem(S(o))
                o = S(o)
        R, o = self._euclidean(o, "quo_rem", True)
        if not o:
            raise ZeroDivisionError
        if not self._c and self._prec is None:
            return R.zero(), R.zero()
        if R._laurent:
            return self / o, R.zero()
        if (self._v if self._c else self._prec) < o._v:
            return R.zero(), self
        return R(self / o), R.zero()

    def gcd(self, o):
        """The greatest common divisor of power series over a field, a power
        of the variable.

        EXAMPLES::

            sage: R.<t> = GF(5)[[]]; (3*t^2 + t^3).gcd(t^4 + O(t^9)), (1 + t).gcd(t), R(0).gcd(2*t)
            (t^2, 1, t)
        """
        R, o = self._euclidean(o, "gcd")
        vs = [f._v for f in (self, o) if f._c or f._prec is not None]
        return R.gen() ** min(vs) if vs else R.zero()

    def _euclidean(self, o, name, laurent=False):
        R = self._R
        if R._laurent and not laurent or not R._base.is_field():
            raise AttributeError("a series of %r has no %s" % (R, name))
        if not isinstance(o, Series):
            o = self._coerce(o)
        if o is None or not _same_ring(R, o._R):
            raise TypeError("no %s in %r with that" % (name, R))
        return R, o

    def inverse(self):
        """1/self (a Laurent series when the valuation is positive).

        EXAMPLES::

            sage: R.<q> = QQ[[]]; (1 + q + O(q^3)).inverse(), (q^2 + q^3 + O(q^5))^-1
            (1 - q + q^2 + O(q^3), q^-2 - q^-1 + 1 + O(q))

        Over ZZ the constant term must be a unit; an exact monomial is
        inverted in the fraction field::

            sage: Z.<z> = ZZ[[]]; (1 - z + O(z^4))^-1, z^-1, ~Z(2)
            (1 + z + z^2 + z^3 + O(z^4), z^-1, 1/2)
            sage: (2 + z)^-1
            Traceback (most recent call last):
            ...
            ValueError: constant term 2 is not a unit
            sage: z/2, (2*z)/z, z/(2*z), (1/z).parent()
            (1/2*z, 2, 1/2, Laurent Series Ring in z over Rational Field)

        A first coefficient O(p^n) over an unramified extension of Zp counts as 0, as in valuation(); a later one
        goes into the coefficients of the inverse, here those below z^20 (Sage says 0)::

            sage: z = PowerSeriesRing(Qq(9, 4, names='a'), 'z').gen(); f = 1/(1 + z - z); f, f[1], f[2]  # sagebrush only
            (1 + O(3^4), O(3^4), O(3^8))
            sage: g = 1 + (1 + z - 1)*z; g, g.inverse()[1]  # sagebrush only
            (1 + O(3^4) + (1 + O(3^4))*z^2, O(3^4))
        """
        R = self._R
        B = R._base
        if R._laurent and self._c and all(map(_hazy, self._c)):
            raise ArithmeticError("%s is 0 to its precision" % (self,))
        self = self._seen()
        if self._unsaid:
            r, i = self._plain().inverse(), self._known_inverse()
            return _told(r, i._known(), i._prec, i._whole and r._R._base is B)
        if not self._c:
            # (as Sage's: an exact zero, and any Laurent O-term, have no inverse; a power series
            # O(x^0) inverts to O(x^0), and O(x^p), p > 0, has no valuation 0 part)
            if self._prec is None or R._laurent:
                raise ZeroDivisionError()
            if self._prec > 0:
                raise ValueError("power series has no valuation 0 part")
            return Series(R, 0, [], 0)
        if R._laurent and not _is_unit(self._c[0], B) and not _is_domain(B):
            raise ValueError("must be an integral domain")
        if _series_base(B) and _vanishes(self._c[0]):
            # (Sage divides by the first other coefficient, as if O(s^3) were 0)
            raise ZeroDivisionError("Can't divide by something indistinguishable from 0")
        if _series_base(B) and _frac(B) is not B and not _is_unit(self._c[0], B):
            return self._over(_frac(B)).inverse()
        if self._prec is None and len(self._c) == 1:
            # an exact monomial has an exact inverse (Sage: 1/z is z^-1;
            # 1/2 in ZZ[[z]] is the Laurent series 1/2 over QQ)
            v = -self._v
            c = self._c[0]
            if not _is_unit(c, B):
                if type(B).__name__ == "PolynomialRing_padic_":
                    if R._laurent:
                        raise ArithmeticError("%s has no inverse in %r" % (c, B))
                    raise NotImplementedError("the fraction field of %r is not available in sagebrush yet" % (B,))
                if v != 0:
                    raise ValueError("constant term %r is not a unit" % (c,))
                return Series(LaurentSeriesRing(_frac(B), R._name, R._dp), 0, [_frac(B)(1) / _frac(B)(c)], None)
            if v < 0 and not R._laurent:
                R = R.laurent_series_ring()
            return Series(R, v, [R._div(1, c)], None)
        if not _is_unit(self._c[0], B):
            # over ZZ (or Zp) the constant term must be a unit, as Sage
            raise ValueError("constant term %r is not a unit" % (self._c[0],))
        rel = (self._prec - self._v) if self._prec is not None else R._dp
        if rel <= 0 and self._prec is None:
            raise ValueError("the precision must be positive, got %d" % rel)  # (default precision 0)
        c0inv = R._div(1, self._c[0])
        b = self._inverse_terms(c0inv, rel)
        v = -self._v
        if v < 0 and not R._laurent:
            R = R.laurent_series_ring()
        r = Series(R, v, b, v + rel)
        if type(B).__name__ == "UnramifiedExtensionRing":
            r._whole = self._integral_inverse()
        return r

    def _known_inverse(self):
        """1/self over the fraction field with all that is known, for self whose first written coefficient is not
        O(p^n): what comes before it counts as 0.  An exact inverse as it is written, 1 + O(3^4), has infinitely many
        terms O(p^n); they are given to the default precision."""
        T = LaurentSeriesRing(_frac(self._R._base), self._R._name, self._R._dp)
        v, K = self._v, T._base
        a = {e - v: K(c) for e, c in self._known().items() if e >= v}
        exact = self._prec is None and all(_hazy(c) for e, c in a.items() if e)
        rel = self._prec - v if self._prec is not None else max(T._dp, max(a) + 1) if exact else T._dp
        if exact and len(a) == 1:
            return Series(T, -v, [1 / a[0]], None, None, self._integral_inverse())
        b = Series(T, 0, [a.get(i, K(0)) for i in range(max(a) + 1)], None)._inverse_terms(1 / a[0], rel)
        return Series(T, -v, b, None if exact else rel - v, None, self._integral_inverse())

    def _inverse_terms(self, c0inv, rel):
        """The first rel coefficients of the inverse of the valuation-zero part; c0inv the inverse
        of its constant term.  Term by term over self's nonzero terms alone (1/(1 - x) to precision
        100000 is linear), and by Newton's iteration, h <- h + h (1 - a h), for a long series over QQ
        or ZZ while the engine takes the products."""
        R = self._R
        terms = [(k, c) for k, c in enumerate(self._c[:rel]) if k and not _is_zero(c)]
        if rel >= _SQRT_NEWTON_MIN and len(terms) >= _SERIES_ENGINE_MIN and R._base in (_sa().QQ, _sa().ZZ):
            h, k = [c0inv], 1
            while k < rel:
                k = min(2 * k, rel)
                e = _mul_trunc(R, self._c[:k], h, k, True)
                d = e and _mul_trunc(R, h, [R._zero()] + [-c for c in e[1:]], k, True)
                if d is None:
                    break
                h = [x + y for x, y in zip(h + [R._zero()] * (k - len(h)), d)]
            else:
                return h
        b = [R._zero()] * rel
        b[0] = c0inv
        for n in range(1, rel):
            s = R._zero()
            for k, c in terms:
                if k > n:
                    break
                s = s + c * b[n - k]
            b[n] = -s * c0inv
        return b

    __invert__ = inverse

    def __pow__(self, n, mod=None):
        """self^n for an integer or rational n (a real exponent is refused, as Sage's).

        EXAMPLES::

            sage: R.<t> = QQ[[]]; (t^2)^(1/2), ((1 + t)^2)^(1/2), (t^2 + O(t^5))^(1/2)
            (t, 1 + t, t + O(t^4))

        An even root of a negative real leading coefficient is refused, as Sage's (it was the
        positive root, whose square has the other sign)::

            sage: S.<r> = RR[[]]
            sage: try:
            ....:     (-4*r^2)^(1/2)
            ....: except ValueError as e:
            ....:     print(e)
            taking an even root of a negative number

        A large numerator stays a series to the precision: the exactness
        check runs only when the root fits the computed terms::

            sage: ((1 + t)^(200001/2)).prec(), ((1 + t)^(1/1024)).prec(), ((1 + t)^(1000001/1000000)).prec()
            (20, 20, 20)
        """
        if type(n).__name__ == "Rational":
            n = _F(int(n.numerator()), int(n.denominator()))
        if isinstance(n, _F) and n.denominator != 1:
            return self._rpow(n)
        if not isinstance(n, (int, _F)) and type(n).__name__ != "Integer":
            # (a real or complex exponent, 1.5 or RR(2): Sage's refusal; 1.5 was taken as 3/2)
            raise ValueError("exponent must be a rational number or power series")
        n = int(n)
        if n < 0:
            if self._c and all(map(_hazy, self._c)):
                raise ZeroDivisionError("%s is 0 to its precision" % (self,))
            return self.inverse() ** (-n)
        if n >= 2 and self._c:
            # (over QQ or ZZ, from 32 coefficients: series_pow, the power's
            # valuation n v and relative precision self's, as the products
            # below give them)
            rel = None if self._prec is None else self._prec - self._v
            L = rel if rel is not None else n * (len(self._c) - 1) + 1
            c = _series_engine(self._R._base, self._c, None, L, n)
            if c is not None:
                return Series(self._R, n * self._v, c, None if rel is None else n * self._v + rel)
        r = self._R(1)
        b = self
        while n:
            if n & 1:
                r = r * b
            n >>= 1
            if n:
                b = b * b
        return r

    def _root_led(self):
        """self for a root: _led(), but over Zq a power series that is written from an O(p^n) on has none."""
        return self if self._R._unramified == 2 and self._c and _hazy(self._c[0]) else self._led()

    def _doubtful_root(self, e, root):
        """self^e, for self with coefficients that are not written: root(self as it is written), with what is known.

        EXAMPLES::

            sage: z = PowerSeriesRing(Qq(9, 4, names='a'), 'z', default_prec=4).gen(); f = 1 + (1 + z - 1)*z; f
            1 + O(3^4) + (1 + O(3^4))*z^2
            sage: g = f.nth_root(2); g, g[1]  # sagebrush only
            (1 + O(3^4) + (2 + 3 + 3^2 + 3^3 + O(3^4))*z^2 + O(z^4), O(3^4))

        To a precision above the default one, and from a term O(p^n) of a series without O(z^n)::

            sage: K = Qq(9, 4, names='a'); z = LaurentSeriesRing(K, 'z', default_prec=2).gen(); f = 1 + z + K(0, 1)*z^2
            sage: f.nth_root(2, 4)[3], ((z^6*(1 + K(0, 2)*z))^(1/2)).prec()
            (1 + O(3), 5)
        """
        r = root(self._plain())
        if not r._c:
            return r
        B, v = r._R._base, self._v
        c0, first = _frac(B)(self._c[0]), r._c[0]
        # (the root of 1 + O(p^n) x has infinitely many terms O(p^n), so it is not exact where the one written is)
        n = r._prec - r._v if r._prec is not None else max(self._R._dp, max(self._known()) - v + 1)
        P = PowerSeriesRing(_frac(B), self._R._name, max(self._R._dp, n))  # (n can be more than the default: nth_root(2, 4))
        u = Series(P, 0, [x / c0 for x in self._c], None if self._prec is None else self._prec - v, {i - v: x / c0 for i, x in self._unsaid.items()})
        g = u._unit_power(e, n)
        n, known = _minp(n, g._prec), g._known()
        if e.denominator % int(B.prime()):
            # (no division by p: of the two values of a coefficient the one known further)
            for i, x in u._root_by_steps(e, n)._known().items():
                if i in known and x.precision_absolute() > known[i].precision_absolute():
                    known[i] = x
        terms, p = {r._v + i: P._base(first) * x for i, x in known.items()}, r._v + n
        if type(B).__name__ == "UnramifiedExtensionRing":
            # (what is known less than to a digit in Zq ends the root there)
            p = _minp(p, min((i for i, x in terms.items() if x.precision_absolute() < 0 or x.valuation() < 0), default=None))
            terms = {i: B(x) for i, x in terms.items() if p is None or i < p}
        return _told(r, terms, p)

    def _root_by_steps(self, e, n):
        """self^e to O(x^n), for a series with constant term 1, by Newton's steps for t^d = self, e = a/d: they
        divide by d only, where the logarithm and the exponential divide by the numbers up to n.

        EXAMPLES::

            sage: K = Qq(9, 4, names='a'); z = PowerSeriesRing(K, 'z').gen(); f = 1 + z + K(0, 1)*z^2 + O(z^4)
            sage: f._root_by_steps(1/2, 4)[3], f._unit_power(1/2, 4)[3]
            (1 + O(3), O(3^0))
        """
        d, m = int(e.denominator), 1
        f = self.add_bigoh(n)
        t, y = Series(self._R, 0, [self._R._one()], 1), (f * d).inverse()
        while m < n:
            m = min(2 * m, n)
            t = Series(t._R, t._v, t._c, m, t._unsaid)
            t = t - (t ** d - f) * t * y
        return t ** int(e.numerator)

    def _rpow(self, e):
        """self^e, e = a/d not an integer, as Sage's: self = c x^v u with u(0) = 1 gives
        c^e x^(v e) u^e, for v a multiple of d and c a d-th power; exact when u is 1 or the
        root is exact."""
        R = self._R
        e = _F(e)
        self = self._root_led()
        if self._unsaid:
            return self._doubtful_root(e, lambda f: f._rpow(e))
        if not self._c:
            raise ValueError("power series has no valuation 0 part")
        d = e.denominator
        if self._v % d:
            raise ValueError("power series valuation is not a multiple of %d" % d)
        B, p = R._base, int(R._base.characteristic())
        if p and _math.gcd(d, p) != 1:
            if not (_finite_base(B) and B.is_field()):
                raise ArithmeticError("exponent not invertible in base ring")
            q = p
            while d % (q * p) == 0:
                q *= p
            return self._frobenius_root(p, q)._rpow(e * q) if d > q else self._frobenius_root(p, q) ** e.numerator
        ve = self._v * e.numerator // d
        c0 = self._c[0]
        if isinstance(c0, Series) and _is_unit(c0, R._base) and (_inexact(c0) or c0 != 1):
            # (to its precision: 1 + O(s^3) has the root 1 + O(s^3))
            try:
                root = c0 ** _F(1, d)
            except (TypeError, ArithmeticError):
                raise ValueError("no %d-th root of %s is known in %r" % (d, c0, R._base)) from None
        elif c0 == 1 and c0:
            root = _root_near_1(c0, d) if type(c0).__name__ in _PADIC else R._one()
        else:
            try:
                root = R._base(c0).nth_root(d)
            except ValueError as err:
                # (a real field's even root of a negative number keeps Sage's own words, as Sage's
                # (-4*x^2)^(1/2) over RR does)
                if "even root of a negative" in str(err):
                    raise
                raise ValueError("not a perfect %d%s power" % (d, {1: "st", 2: "nd", 3: "rd"}.get(d % 10 if d % 100 not in (11, 12, 13) else 0, "th"))) from None
            except (ArithmeticError, AttributeError):
                raise ValueError("not a perfect %d%s power" % (d, {1: "st", 2: "nd", 3: "rd"}.get(d % 10 if d % 100 not in (11, 12, 13) else 0, "th"))) from None
        cpow = root ** e.numerator if e.numerator > 0 else R._div(1, root ** -e.numerator)
        rel = (self._prec - self._v) if self._prec is not None else None
        if rel is None and e.numerator > 1 and len(self._c) > 1:
            # (the power of an exact root is exact too, though the default precision is less than its degree)
            t = self._rpow(_F(1, d))
            if t._prec is None:
                return t ** e.numerator
        u = Series(R, 0, [R._div(c, c0) for c in self._c], rel)
        S = R if ve >= 0 or R._laurent else R.laurent_series_ring()
        if rel is None and len(self._c) == 1:
            return Series(S, ve, [cpow], None)  # (a monomial: exact, (x^2)^(1/2) is x)
        P = PowerSeriesRing(R._base, R._name, R._dp) if R._laurent else R
        uP = Series(P, 0, u._c, u._prec)
        # (of an exact series, the default precision for u where R is a Laurent series ring, less the root's
        # valuation where it is not, as Sage's: (x^2 + x^3)^(1/2) to O(x^21) and to O(x^20))
        p = rel if rel is not None else max(R._dp - ve, R._dp - (0 if R._laurent else self._v // d))
        g = uP._unit_power(e, p)
        r = Series(S, ve, [cpow * c for c in g._c], None if g._prec is None else g._prec + ve, g._unsaid and {i + ve: cpow * c for i, c in g._unsaid.items()})
        if rel is None and e.numerator > 0 and r._prec is not None and r._c:
            # (an exact power: exact, as Sage's ((1 + x)^2)^(1/2) is 1 + x.  A polynomial root has degree
            # D = deg(self) a/d; it is a candidate only when D is an integer below the computed length
            # and the computed terms end at x^D, decided before any power is taken: (1 + x)^(1/64)
            # has a nonzero last term, so no 20-term root is raised to the 64th power.  Then both
            # sides have degree d D, admitted first, and compared)
            D, rem = divmod(int(self.degree()) * e.numerator, d)
            if r._unsaid or any(_inexact(c) for c in self._c[1:] + r._c[1:]) or isinstance(r._c[0], Series) and _inexact(r._c[0]):
                rem = 1  # (nor is a root known to a precision in the coefficients exact)
            if not rem and D < r._prec and r._v + len(r._c) - 1 == D:
                _admit_slots(d * D + 1, "the exactness check of a rational power")
                t = Series(S, r._v, r._c, None, r._unsaid)
                if t ** d == Series(S, self._v, self._c, None) ** e.numerator:
                    return t
        return r

    def _frobenius_root(self, p, q):
        """The q-th root, q a power of p, over a finite field of characteristic p: of an exact series, whose
        exponents are multiples of q, or of one known to a precision, as far as that shows it."""
        R = self._R
        if self._v % q or any(i % q and not _is_zero(c) for i, c in enumerate(self._c)):
            raise ValueError("not a %d%s power" % (q, {1: "st", 2: "nd", 3: "rd"}.get(q % 10 if q % 100 not in (11, 12, 13) else 0, "th")))
        # (c^(1/q) is c^(n/q), n the least power of the field's order that q divides)
        n = order = _coefficient_order(R._base)
        while n % q:
            n *= order
        return Series(R, self._v // q, [c ** (n // q) for c in self._c[::q]], None if self._prec is None else -(-self._prec // q))

    def _unit_power(self, e, n):
        """self^e to O(x^n), for a series with constant term 1 and e with a denominator prime to the
        characteristic of the coefficients."""
        R = self._R
        B, p = R._base, int(R._base.characteristic())
        prime = p and _sa().is_prime(p)
        if not p or not prime and not _finite_base(B):
            return (self._log_impl(n) * B(e))._exp_impl(n)
        if self._prec is not None:
            n = min(n, self._prec)
        self._admit_terms(n, "a power")
        if not prime:
            # (the binomial coefficients of e have denominators prime to p, though the k of a k-th step isn't:
            # over QQ, then reduced)
            Q = PowerSeriesRing(_sa().QQ, R._name, R._dp)
            g = Series(Q, 0, [_sa().QQ(int(c)) for c in self._c[:n]], n)._unit_power(e, n)
            return Series(R, 0, [B(c) for c in g._c], g._prec)
        # (u^e = u^e0 (u^p)^e1 for e = e0 + p e1, 0 <= e0 < p, and u^p has only the powers of x^p)
        r, u, q = Series(R, 0, [R._one()], n), self, 1
        while q < n and e:
            e0 = e.numerator * pow(e.denominator, -1, p) % p
            w = [R._zero()] * n
            for i, c in enumerate(self._c[:-(-n // q)]):
                w[i * q] = c ** q
            r = r * Series(R, 0, w, n) ** e0
            e, q = (e - e0) / p, q * p
        return r

    def _several_variables(self, o, op):
        from _sage_series_poly import ring
        names = getattr(o, "_num", o).parent().variable_names()
        if self._R._laurent or len(names) != 2 or names[0] != self._R._name:
            return NotImplemented
        return op(ring(self._R, names[1])(self), o)

    def _order(self, o, op):
        from _sage_series_poly import _lists
        if _defers(self, o) or type(o).__name__ == "_TowerPolynomial":
            return NotImplemented
        if _parents._is_a(o, _parents._SEVERAL):
            return self._several_variables(o, op)
        if _reject_pole(self._R, o):
            return NotImplemented
        if not (isinstance(o, (Series, int, _F)) or _parents._is_a(o, _parents._OF_POLYNOMIALS)
                or _parents._is_a(o, _parents._ALGEBRAIC)):
            return NotImplemented
        a, b = self._meet(o, "<")
        a = a._lift_base(b, "+")
        f, b = b, a._coerce(b)
        if b is None:
            return NotImplemented
        u, v = _lists(a, b)
        p = a._R._dp
        while u == v and b._prec is not None and type(f).__name__ == "FractionFieldElement" and _exact_ring(a._R._base) and a != f:
            # (1 and 1/(1 + x^30) are the same to the default precision)
            p = 2 * p + 1
            b = a._R._element(f, p)
            u, v = _lists(a, b)
        return op(u, v)

    __lt__, __le__, __gt__, __ge__ = _parents.order_methods()

    def __eq__(self, o):
        """Whether the difference is zero to the common precision: its
        coefficients are all 0, p-adic ones O(p^k) included, as for p-adic
        elements (so s == s for a series with inexact coefficients).

        EXAMPLES::

            sage: R.<t> = QQ[[]]; 1 + t + O(t^3) == 1 + t + t^3, 1 + t + O(t^3) == 1 + 2*t
            (True, False)
            sage: S.<T> = Qp(3, 5)[[]]; g = S([Qp(3, 5)(1, 2), 3], 4)
            sage: g == g, g == g + 9, g == g + 3, S([Qp(3, 5)(0, 2)], 3) == 0
            (True, True, False, True)
            sage: 1 + 7*ZZ[['t']].gen() == GF(7)[['t']](1), QQ[['t']](1) == GF(7)[['t']](1)
            (True, False)

        In the common parent, and False when there is none::

            sage: Z.<t> = ZZ[[]]; t == R.gen(), t == R.gen()/2, t == QQ['y'].gen()
            (True, False, False)

        So it is with coefficients that are series, where Sage says False::

            sage: S.<s> = QQ[[]]; R.<y> = PowerSeriesRing(S)
            sage: s + O(s^3) == s, R([s + O(s^3), 1]) == R([s, 1])  # sagebrush only
            (True, True)

        A quotient of polynomials is known exactly, whatever the ring's default precision, and two
        Laurent series over intervals are different where the intervals are disjoint, as Sage's::

            sage: D = PowerSeriesRing(GF(5), 'x', default_prec=2); p = GF(5)['x'].gen()
            sage: 1/(1 + p^2) == D(1), 1/(1 + p^2) == D(1) + O(D.gen()^2), 1/(1 + p^2) == 1/(1 + D.gen()^2)
            (False, True, True)
            sage: L = LaurentSeriesRing(RIF, 'x'); L(RIF(1, 2)) == L(RIF(1, 2)), L(RIF(1, 2)) == L(RIF(3, 4))
            (True, False)

        Over p-adic rings and their extensions both orders have one answer, the second time too, and a
        ring of power series over an extension has no series over QQ['a']::

            sage: a = PowerSeriesRing(Zp(3, 4), 'z').gen(); b = LaurentSeriesRing(Qp(3, 4), 'z').gen(); c = LaurentSeriesRing(Zq(9, 4, names='u'), 'z').gen()
            sage: [f + O(f^3) == g + O(g^3) for f in (a, b, c) for g in (a, b, c)] == [True]*9
            True
            sage: d = PowerSeriesRing(Zq(9, 3, names='u'), 'z').gen(); [bool(f == g) for k in range(2) for f, g in ((d, a), (a, d))]
            [False, False, False, False]
            sage: PowerSeriesRing(QQ['a'], 'z').gen() in d.parent(), PowerSeriesRing(GF(3), 'z')(0) == d.parent()(0), d.parent()(0) == PowerSeriesRing(GF(3), 'z')(0)
            (False, False, False)
        """
        if type(o).__name__ == "ndarray" or _parents.in_no_ring(o):
            return NotImplemented  # (the array answers for each of its values)
        if type(o).__name__ == "MFraction":
            return self._several_variables(o, _parents._op.eq)
        if type(o).__name__ == "FractionFieldElement":
            if _reject_pole(self._R, o):
                return False
            if _defers(self, o):
                return NotImplemented
        if type(o).__name__ == "RealIntervalElement":
            from _sage_series_coerce import equal_interval
            return equal_interval(self, o)
        if isinstance(o, Series) and o._R._name != self._R._name:
            # (series in two variables have no common ring, except where one is a coefficient of the other's)
            try:
                f, o = self._meet(o, "==")
            except TypeError:
                return False
            return f == o
        f = self._over_quotient(o)
        if f is not None:
            return f == f._R([o])
        if _defers(self, o):
            return o.__eq__(self)
        try:
            if isinstance(o, Series) and _is_extension(self._R._base) and not _is_extension(o._R._base) and not _finite(o._R._base):
                return o == self  # (one rule for both orders)
            L = _extension_base(self._R._base, o)
            if L is not None:
                return self._over(L) == o  # (in the common ring; Sage finds two exact power series unequal there)
            T = self._residue_target(o)
        except TypeError:
            return False
        if T is not None:
            return self._lift_base(o) == o
        if not (isinstance(o, Series) and o._R is self._R):
            if isinstance(o, Series) and o._R._name != self._R._name:
                return False  # (no common parent, as Sage: the constants 1 of QQ[[t]] and QQ[[u]] too)
            if not _no_operand(o, self._R._base):
                from _sage_series_coerce import equal
                r = equal(self, o)
                if r is not None:
                    return r
            if self._foreign_poly(o) or _finite(self._R._base) and _characteristic_zero(o, self._R._name) is not None:
                return False
            S = _finite_scalar_ring(o, self._R._name)
            if S is not None and S is not self._R._base and not _poly_base(self._R._base):
                # (in the ring where they meet, as Sage: 6 over ZZ[[t]] is GF(5)(1), t over ZZ and over
                # Zmod(6) is t; none: unequal)
                try:
                    T = self._residue_base(S, "==")
                except TypeError:
                    return False
                if T is not self._R._base:
                    return self._over(T) == o
            if isinstance(o, Series):
                # (equal() leaves p-adic series to _lift_base: Zp[[z]] and Qp((z)) meet in Qp((z)))
                try:
                    f = self._lift_base(o)
                except TypeError:
                    return False
                if f is not self:
                    return f == o
        return self._equal(o)

    def _equal(self, o):
        """self == o for an operand that leaves self in its ring."""
        if type(o).__name__ == "FractionFieldElement" and _names(o.parent()._R) == (self._R._name,) and _exact_ring(self._R._base):
            # (f = n/d where f d = n: the series of n/d is cut off)
            try:
                n, d = self._R(o.numerator()), self._R(o.denominator())
            except (TypeError, ValueError, ArithmeticError):
                return False
            return self * d == n
        o = self._coerce(o)
        if o is None:
            return False
        if not self._R._laurent:
            return (self - o).is_zero()
        # a Laurent series, coefficient by coefficient to the common precision: equal, or a
        # difference that is zero to its precision (p-adic O(p^k)); a difference made inf - inf a
        # NaN, so f == f was False for f = +infinity*x (Sage's Laurent series: True; its power
        # series: False, as here)
        p = _minp(self._prec, o._prec)
        vs = [t._v for t in (self, o) if t._c]
        if not vs:
            return True
        # (over the stored terms only: between them both coefficients are 0, so u^-N against u^N is
        # two terms, not 2N)
        es = sorted({e for t in (self, o) for e, _ in t._items()})
        for e in es:
            if p is not None and e >= p:
                break
            a, b = self._coef(e), o._coef(e)
            if type(a).__name__ == "RealIntervalElement":
                if a != b:
                    return False
                continue
            if not (a == b) and bool(a - b):
                return False
        return True

    def __ne__(self, o):
        r = self.__eq__(o)
        return r if r is NotImplemented else not r

    def __hash__(self):
        # equality is at the common precision, so u + O(u^2) equals u + u^2
        # and u + u^3 alike: no hash of a finite-precision series can agree
        # with it (the second review's R2-EXT-F16); an exact series hashes as
        # the polynomial it equals
        if self._prec is not None:
            raise TypeError("unhashable: a power series of finite precision (%s)" % (self,))
        # likewise with a coefficient of finite precision, O(p^k) included:
        # R([Qp(3)(1, 2)]) equals R([Qp(3)(10, 3)]) (Sage hashes them apart)
        if any(_inexact(c) for c in self._c):
            raise TypeError("unhashable: a power series with inexact coefficients %s" % (list(self._c),))
        from _sage_poly import poly_hash
        n = self._R._name
        return poly_hash({((n, self._v + i),) if self._v + i else (): c for i, c in enumerate(self._c)})

    # ---- precision
    def add_bigoh(self, prec):
        """The series truncated to precision O(x^prec).

        EXAMPLES::

            sage: R.<t> = QQ[[]]; (1 + t + O(t^5)).add_bigoh(3)
            1 + t + O(t^3)
            sage: R(1).add_bigoh(-1)
            Traceback (most recent call last):
            ...
            ValueError: prec (= -1) must be nonnegative
            sage: t.add_bigoh(1/2)
            Traceback (most recent call last):
            ...
            TypeError: 1/2 is not an integer

        A coefficient O(p^n) that isn't written counts::

            sage: z = PowerSeriesRing(Qq(9, 4, names='a'), 'z').gen(); f = z^2 - z^2 + O(z^5)
            sage: f.add_bigoh(3)[2]  # sagebrush only
            O(3^4)
        """
        if _infinite(prec):
            return self  # (O(x^oo) is nothing: Sage's x.add_bigoh(oo) is x)
        prec = int(prec) if self._R._laurent and isinstance(prec, _sa().Rational) else _whole(prec)
        if not self._R._laurent and prec < 0:
            raise ValueError("prec (= %s) must be nonnegative" % prec)
        p = _minp(self._prec, prec)
        return Series(self._R, self._v, self._c, p, self._unsaid)._from(self)

    def O(self, prec):
        """add_bigoh(), for an integer.

        EXAMPLES::

            sage: R.<t> = QQ[[]]; (1 + t).O(1)
            1 + O(t)
        """
        return self.add_bigoh(prec if _infinite(prec) else _whole(prec))

    def laurent_series(self):
        """The power series as a Laurent series.

        EXAMPLES::

            sage: t = QQ[['t']].gen(); f = (1 + t + O(t^3)).laurent_series(); f, f.parent()
            (1 + t + O(t^3), Laurent Series Ring in t over Rational Field)
        """
        if self._R._laurent:
            raise AttributeError("a Laurent series has no attribute 'laurent_series'")
        return Series(self._R.laurent_series_ring(), self._v, self._c, self._prec, self._unsaid, self._whole)

    def change_ring(self, R):
        """The series with its coefficients converted to R.

        EXAMPLES::

            sage: t = ZZ[['t']].gen(); f = (1 + 2*t + 3*t^2 + O(t^4)).change_ring(GF(3)); f, f.base_ring()
            (1 + 2*t + O(t^4), Finite Field of size 3)

        A coefficient O(p^n) that isn't written counts::

            sage: z = PowerSeriesRing(Qq(9, 4, names='a'), 'z').gen(); f = z^2 - z^2 + O(z^5)
            sage: f.change_ring(Zq(9, 4, names='a'))[2]  # sagebrush only
            O(3^4)
        """
        return self.map_coefficients(R, R)

    def map_coefficients(self, f, new_base_ring=None):
        """The series with f(c) for each coefficient c that is not 0, over the same ring or a new one.

        EXAMPLES::

            sage: t = QQ[['t']].gen(); (1 + t^2 + O(t^4)).map_coefficients(lambda c: c + 1)
            2 + 2*t^2 + O(t^4)

        A coefficient O(p^n) that is not written counts as 0 here, but where f changes none of the others it stays::

            sage: z = PowerSeriesRing(Qq(9, 4, names='a'), 'z').gen(); f = 1 + z - z + O(z^4)
            sage: f.map_coefficients(lambda c: c + 1)[1], f.map_coefficients(lambda c: c)[1]  # sagebrush only
            (0, O(3^4))
        """
        K = self._R._base if new_base_ring is None else new_base_ring
        S = (LaurentSeriesRing if self._R._laurent else PowerSeriesRing)(K, self._R._name, self._R._dp, sparse=self._R._sparse)
        cs = [K(0) if _is_zero(c) else K(f(c)) for c in self._c]
        kept = S._unramified and self._R._unramified and (f is K or K is self._R._base and all(a == b and a.precision_absolute() == b.precision_absolute() for a, b in zip(cs, self._c)))
        if not kept:
            return Series(S, self._v, cs, self._prec)
        return Series(S, self._v, cs, self._prec, self._unsaid and type(self._unsaid)({e: K(c) for e, c in self._unsaid.items()}), K is self._R._base and self._whole)

    def V(self, n):
        """The series with x^n for its variable x.

        EXAMPLES::

            sage: t = QQ[['t']].gen(); (1 + 2*t + O(t^3)).V(2)
            1 + 2*t^2 + O(t^6)

        A coefficient O(p^n) that isn't written counts::

            sage: z = PowerSeriesRing(Qq(9, 4, names='a'), 'z').gen(); f = z^2 - z^2 + O(z^5)
            sage: f.V(2)[4]  # sagebrush only
            O(3^4)
        """
        n = int(n)
        if n < 1:
            raise ValueError("n must be positive")
        _admit_slots(n * len(self._c), "a series in a power of its variable")
        c = [self._R._base(0)] * (n * (len(self._c) - 1) + 1 if self._c else 0)
        c[::n] = self._c
        return Series(self._R, n * self._v, c, None if self._prec is None else n * self._prec, self._unsaid and type(self._unsaid)({n * e: x for e, x in self._unsaid.items()}), self._whole)

    def nth_root(self, n, prec=None):
        """The n-th root, whose leading coefficient is the root of this one's; that of an exact Laurent series to the
        default precision.

        EXAMPLES::

            sage: t = QQ[['t']].gen(); (1 + 2*t + t^2).nth_root(2), (8 + 12*t + O(t^2)).nth_root(3)
            (1 + t, 2 + t + O(t^2))
            sage: x = SR['x'].gen(); t = PowerSeriesRing(SR['x'], 't').gen(); (1 + x*t + O(t^3)).nth_root(2)
            1 + 1/2*x*t - 1/8*x^2*t^2 + O(t^3)

        A coefficient O(p^n) that isn't written counts::

            sage: z = PowerSeriesRing(Qq(9, 4, names='a'), 'z').gen(); f = z^2 - z^2 + O(z^5); g = 1 + (1 + z - 1)*z
            sage: f.nth_root(1)[2], g.nth_root(1)[1], g.nth_root(2)[1]  # sagebrush only
            (O(3^4), O(3^4), O(3^4))
        """
        n, R = int(n), self._R
        if n < 1:
            raise ValueError("n (=%d) must be positive" % n)
        if n > 1:
            self = self._root_led()
        if n > 1 and self._unsaid:
            return self._doubtful_root(_F(1, n), lambda f: f.nth_root(n, prec))
        if not self._c:
            if R._laurent:
                raise TypeError("no root of a Laurent series without a known term")
            return Series(R, 0, [], None if self._prec is None else self._prec // n, self._unsaid, n == 1 and self._whole)
        from _sage_series_coerce import _bottom as numbers
        if n > 1 and len(self._c) > 1 and numbers(R._base) is _sa().ZZ:
            raise ArithmeticError("exponent not invertible in base ring")
        f = self if prec is None or prec <= R._dp else self._over(R._base, dp=int(prec))
        if n == 1:
            r = f
        elif len(f._c) == 1 and f._prec is not None:
            r = Series(f._R, f._v, f._c, None)._rpow(_F(1, n))
            r = r.add_bigoh(r._v + f._prec - f._v)
        else:
            r = f._rpow(_F(1, n))
        r = Series(R, r._v, r._c, r._prec, r._unsaid, n == 1 and self._integral())
        if R._laurent and r._prec is None:
            r = r.add_bigoh(r._v + R._dp)
        return r if prec is None else r.add_bigoh(prec)

    def truncate(self, prec=None):
        """The polynomial of the terms below prec.

        EXAMPLES::

            sage: R.<t> = QQ[[]]; (1 + 2*t + 3*t^2 + O(t^5)).truncate(2)
            2*t + 1
        """
        from _sage_poly import PolynomialRing
        P = PolynomialRing(self._R._base, self._R._name, _internal=True)
        n = prec if prec is not None else (self._prec if self._prec is not None else self._v + len(self._c))
        if self._R._laurent:
            # a Laurent series: the exact Laurent series of the terms below n
            k = max(0, int(n) - self._v)
            return Series(self._R, self._v, list(self._c[:k]), None, self._unsaid and {e: c for e, c in self._unsaid.items() if e < int(n)})
        L = self.list()[:max(0, int(n))]
        return P(L)

    polynomial = truncate

    def common_prec(self, o):
        """The smaller of the two precisions.

        EXAMPLES::

            sage: R.<t> = QQ[[]]; (t + O(t^3)).common_prec(t + O(t^5)), t.common_prec(t)
            (3, +Infinity)
        """
        p = _minp(self._prec, o._prec)
        return _sa().infinity if p is None else _sa().Integer(p)

    # ---- calculus
    def derivative(self, *args):
        """The derivative.

        EXAMPLES::

            sage: R.<w> = QQ[[]]; (w + 17/2*w^2 + 15/4*w^4 + O(w^6)).derivative()
            1 + 17*w + 15*w^3 + O(w^5)
            sage: f = 1 + w + w^2 + w^3 + O(w^5); f.derivative(w, 2), f.derivative([w, w]), f.derivative(w, 0) == f
            (2 + 6*w + O(w^3), 2 + 6*w + O(w^3), True)

        The precision drops by the number of derivatives, below 0 too (Sage
        says that the derivative of the first is 0)::

            sage: L.<z> = LaurentSeriesRing(QQ); O(z^3).derivative()  # sagebrush only
            O(z^2)
            sage: (z^-3 + O(z^-1)).derivative()
            -3*z^-4 + O(z^-2)
            sage: O(w^0).derivative(), (w^3).derivative(2)
            (O(w^-1), 6*w)

        By a variable of the coefficients, coefficient by coefficient::

            sage: A.<a> = QQ[[]]; B.<u> = A[[]]; f = a^3*u^2 + O(u^4); f.derivative(a), f.derivative(a, 2, u)
            (3*a^2*u^2 + O(u^4), 12*a*u + O(u^3))

        A coefficient O(p^n) that isn't written counts::

            sage: z = PowerSeriesRing(Qq(9, 4, names='a'), 'z').gen(); f = z^2 - z^2 + O(z^5)
            sage: f.derivative()[1]  # sagebrush only
            O(3^4)
        """
        R = self._R
        if len(args) == 1 and isinstance(args[0], (list, tuple)):
            if not args[0]:
                return self  # no variables: no differentiation, as Sage (CORR-EC3-1)
            args = tuple(args[0])
        # the number of differentiations: the series variable, each
        # optionally followed by a count (derivative(w, 2) was the first
        # derivative: its count was ignored)
        n, have, inner = 0, False, []
        for a in args:
            if not isinstance(a, (int, Series)) and str(a) != R._name and "/" in str(a) and str(a).replace("/", "").lstrip("-").isdigit():
                raise ValueError("cannot differentiate with respect to %s" % a)  # a fractional count (CORR-EC3-2)
            if isinstance(a, int) or (not isinstance(a, Series) and str(a).lstrip("-").isdigit()):
                k = int(str(a)) if not isinstance(a, int) else int(a)
                if k < 0:
                    raise ValueError("the number of derivatives must be nonnegative")
                # (after a variable, its count; alone, a count of the series variable, as Sage's
                # (x^3).derivative(2), 6*x, and derivative(2, x), 6)
                if have and inner and inner[-1][1] is None:
                    inner[-1][1] = k
                else:
                    n += k - 1 if have else k
                have = False
            else:
                inner = [[v, 1 if k is None else k] for v, k in inner]
                if self._is_variable(a, "differentiate"):
                    n += 1
                else:
                    inner.append([a, None])
                have = True
        if not args:
            n = 1
        for v, k in inner:
            for _ in range(1 if k is None else k):
                if not self._c:
                    break
                self = Series(R, self._v, [R._base(c.derivative(v)) for c in self._c], self._prec)
        if n == 0:
            return self
        if not R._laurent:
            self = self._seen(False)
        # in closed form: c_e x^e becomes e (e-1) ... (e-n+1) c_e x^(e-n),
        # which is 0 when 0 <= e < n (no loop of n steps: derivative(w, 10^9))
        # the surviving terms, counted before any work: their falling
        # factorials have about n log2(|e| + n) bits each, so the total is
        # bounded before multiplying (one z^-2 term at n = 10^5 took 7 s
        # and 330 MB: HARD-EC3-1)
        surv = [i for i, ci in enumerate(self._c)
                if not (0 <= self._v + i < n) and not _is_zero(ci)]
        if surv:
            bits = sum(n * max(1, (abs(self._v + i) + n).bit_length()) for i in surv)
            if bits > 10**6 or len(surv) * n > 10**6:
                raise NotImplementedError("the %d-th derivative of this series: its coefficients would have about %d bits" % (n, bits))
        keep = set(surv)
        c = []
        for i, ci in enumerate(self._c):
            if i not in keep:
                c.append(R._zero())
                continue
            e = self._v + i
            f = 1
            for j in range(n):
                f *= e - j
            c.append(ci * f)
        unsaid = self._unsaid and type(self._unsaid)({e - n: x * _math.prod(range(e - n + 1, e + 1)) for e, x in self._unsaid.items() if not 0 <= e < n})
        # O(x^p) holds every sum of c_k x^k with k >= p; each derivative
        # lowers p by one, except that O(1)' is O(1) (the x^0 term's is 0)
        p = self._prec
        if p is not None:
            p = p - n  # (as Sage's: O(x^0)' is O(x^-1), (x^-1 + O(1))' is -x^-2 + O(x^-1))
        return Series(R, self._v - n, c, p, unsaid, self._whole)

    diff = differentiate = derivative

    def _is_gen(self):
        return self._prec is None and self._v == 1 and len(self._c) == 1 and bool(self._c[0] == 1)

    def _is_variable(self, a, verb):
        """Whether a is the variable of the series; False for one of its coefficients', and a ValueError
        for anything else."""
        R = self._R
        P = a.parent() if hasattr(a, "parent") else None
        # (the generator itself, however it is written: 1.00000000000000*x over RR, (1 + O(5^4))*x over Qp)
        name = str(a) if not isinstance(a, Series) else a._R._name if a._is_gen() else None
        if name == R._name and P is not R._base:
            return True
        if (isinstance(a, Series) or _poly_elt(a)) and name in _variables(R._base):
            return False
        raise ValueError("cannot %s with respect to %s" % (verb, a))

    def integral(self, var=None):
        """The integral with constant term 0.

        EXAMPLES::

            sage: R.<w> = QQ[[]]; (w + 17/2*w^2 + 15/4*w^4 + O(w^6)).integral()
            1/2*w^2 + 17/6*w^3 + 3/4*w^5 + O(w^7)

        By a variable of the coefficients, coefficient by coefficient; a coefficient 0 is not divided
        by its exponent::

            sage: A.<a> = QQ[[]]; B.<u> = A[[]]; u.integral(a), (a^2*u + O(u^4)).integral(a), u.integral(u)
            (a*u, 1/3*a^3*u + O(u^4), 1/2*u^2)
            sage: v = GF(2)[['x']].gen(); (1 + v^2).integral()
            x + x^3

        A coefficient O(p^n) that isn't written counts::

            sage: z = PowerSeriesRing(Qq(9, 4, names='a'), 'z').gen(); f = z^2 - z^2 + O(z^5)
            sage: f.integral()[3], (z + z^2 + z^3 - z^2).integral()[3]  # sagebrush only
            (O(3^3), O(3^3))
        """
        R = self._R
        if var is not None and not self._is_variable(var, "integrate"):
            cs = [c.integral(var) for c in self._c]
            try:
                return Series(R, self._v, [R._base(c) for c in cs], self._prec)
            except (ValueError, ArithmeticError):
                raise TypeError("the integral of a coefficient is not in %s" % (R._base,)) from None
        if any(self._v + i == -1 and not _is_zero(c) for i, c in enumerate(self._c)):
            raise ArithmeticError("the integral of a series with a 1/x term")
        if not R._laurent:
            self = self._seen()
        B = R._base
        T = _rational_base(B)
        if _series_base(B) and T is not B:
            # (over ZZ[[s]]: over QQ[[s]] unless every coefficient is in ZZ[[s]])
            r = self._over(T).integral()
            try:
                return Series(R, r._v, [B(c) for c in r._c], r._prec)
            except (TypeError, ValueError, ArithmeticError):
                return r

        def div(c, m):
            # c/m in the base ring, or Sage's refusal: over ZZ and ZZ['a'], x.integral() has 1/2,
            # which is not a coefficient there (it was put in ZZ['a'][[x]] anyway)
            try:
                if _poly_base(B) and B.base_ring() is _sa().ZZ:
                    cs = [int(t) for t in c.list()]
                    if any(t % m for t in cs):
                        raise ArithmeticError("%s/%d" % (c, m))
                    return B([t // m for t in cs])
                return R._div(c, m)
            except ZeroDivisionError:
                raise  # (dividing by the characteristic: Sage's inverse of Mod(0, 3) does not exist)
            except ArithmeticError:
                if R._laurent:
                    raise ArithmeticError("Coefficients of integral cannot be coerced into the base ring") from None
                raise TypeError("no conversion of this rational to integer") from None

        c = [R._zero() if self._v + i + 1 == 0 or _is_zero(self._c[i]) or not R._laurent and _hazy(self._c[i]) else div(self._c[i], self._v + i + 1) for i in range(len(self._c))]
        unsaid = {} if R._laurent or self._apart() else {self._v + i + 1: div(x, self._v + i + 1) for i, x in enumerate(self._c) if _hazy(x)}
        # (O(p^n)*x^-1, not written, counts as 0)
        unsaid = type(self._unsaid or {})({**unsaid, **{e + 1: div(x, e + 1) for e, x in (self._unsaid or {}).items() if e != -1}})
        return Series(R, self._v + 1, c, self._prec + 1 if self._prec is not None else None, unsaid)

    def _residue(self):
        """The coefficient of the inverse of the Laurent generator."""
        return self[-1]

    @property
    def residue(self):
        if not self._R._laurent:
            raise AttributeError("'sage.rings.power_series_poly.PowerSeries_poly' object has no attribute 'residue'")
        return self._residue

    def _trig(self, prec, sine):
        name = "sin" if sine else "cos"
        d = self[0]
        if self._R._unramified and _hazy(d) and not _is_zero(d):
            # (x + d, d = O(p^n): sin d = O(p^n) and cos d = 1 + O(p^(2n)/2), if they converge)
            f = _told(Series(self._R, 0, [], None), {e: c for e, c in self._known().items() if e}, self._prec, self._whole)
            if not f._c and f._prec is None:
                f = f.add_bigoh(self._target_prec(prec))
                if not f._prec:
                    return f
            r, n, B = f._trig(prec, sine), int(d.precision_absolute()), self._R._base
            p = B.prime()
            m = 2 * n - (p == 2)
            return r * (B if m >= 0 else _frac(B))(1).add_bigoh(m) + f._trig(prec, not sine) * d
        if not _is_zero(d):
            raise ValueError("can only apply %s to formal power series with zero constant term" % name)
        if not self._c and self._prec is None:
            raise TypeError("unsupported operand parent(s) for //: 'The Infinity Ring' and 'The Infinity Ring'")
        if prec is not None and not isinstance(prec, int):
            # Clamp before conversion. For a truncation at the leading
            # term Sage needs an index, beyond it an exact integer.
            if self._prec is not None and self._prec <= prec:
                prec = self._prec
            elif prec <= (self._v if sine else 0) + 1:
                if not hasattr(prec, "__index__"):
                    raise TypeError("'%s' object cannot be interpreted as an integer" % _sage_type_name(prec))
                prec = prec.__index__()
            else:
                p = _sa()._int_value(prec)
                if _sa()._real_kind(prec) == "rr":
                    raise TypeError("unsupported operand parent(s) for //: '%s' and '%s'" % (prec.parent(), prec.parent()))
                prec = p
        p = self._target_prec(prec)
        x = self.add_bigoh(p)
        term = x if sine else self._R.one().add_bigoh(p)
        if not x._c and not x._unsaid:
            return term
        # Each successive Taylor term gains twice the valuation. Include
        # the term at the precision boundary for factorial invertibility.
        last = p // x._low()
        first = 3 if sine else 2
        if last < first:
            return term
        self._admit_terms(p, name)
        last -= (last - first) % 2
        self._divides_char(last + 1)
        # Over ZZ[a] factorials need not be units. Accumulate in its
        # fraction field from the first division, including the initial term.
        B = self._R._base
        if _poly_base(B) and B.base_ring() is _sa().ZZ:
            x = x._over(_frac(B))
            term = term._over(x._R._base)
        square = (x * x).add_bigoh(p)
        result = term
        n = int(self._R._base.characteristic())
        for k in range(first, last + 1, 2):
            if n and _math.gcd(k * (k - 1), n) != 1:
                raise ZeroDivisionError("inverse of Mod(%d, %d) does not exist" % (k * (k - 1) % n, n))
            term = -(term * square).add_bigoh(p) / (k * (k - 1))
            result += term
        return result

    def _sin(self, prec=None):
        """Sine of a power series with zero constant term."""
        return self._trig(prec, True)

    def _cos(self, prec=None):
        """Cosine of a power series with zero constant term."""
        return self._trig(prec, False)

    @property
    def sin(self):
        if self._R._laurent:
            raise AttributeError("'sage.rings.laurent_series_ring_element.LaurentSeries' object has no attribute 'sin'")
        return self._sin

    @property
    def cos(self):
        if self._R._laurent:
            raise AttributeError("'sage.rings.laurent_series_ring_element.LaurentSeries' object has no attribute 'cos'")
        return self._cos

    def _exp_impl(self, prec=None):
        """exp(self), for a series with constant term 0.

        EXAMPLES::

            sage: R.<q> = QQ[[]]; (q + O(q^5)).exp()
            1 + q + 1/2*q^2 + 1/6*q^3 + 1/24*q^4 + O(q^5)
            sage: (q + O(q^5)).exp(prec=2), q.exp(prec=0)
            (1 + q + O(q^2), O(q^0))
            sage: try:
            ....:     q.exp(prec=10^8)
            ....: except MemoryError as e:
            ....:     print(type(e).__name__, e.allowance_for)
            SagebrushMemoryError one series
        """
        R = self._R
        p = self._target_prec(prec)
        # (in characteristic c < p the series divides by c: Sage's refusal,
        # before its constant term is looked at)
        self._divides_char(p)
        self._admit_terms(p, "exp")
        g = self._reduced("exp", p)
        if g is not None:
            return g
        # exp needs positive valuation: a constant term, or negative powers
        # (exp(1/x) is not a Laurent series), are refused
        c0 = self._c[0] if self._c and self._v == 0 else None
        # (a constant term O(s^3) is allowed: its exponential is 1 + O(s^3))
        small = isinstance(c0, Series) and not c0 and c0._v > 0
        c = self._coef(0)
        if _hazy(c) and c.precision_absolute() * (R._base.prime() - 1) <= 1:
            return Series(R, 0, [], 0)  # (the series of exp(c) need not converge: nothing is known)
        if not small and any(self._v + i <= 0 and not _is_zero(c) and not _hazy(c) for i, c in enumerate(self._c)):
            if not R._laurent:
                raise ArithmeticError("constant term of power series does not support exponentiation")
            raise ValueError("can only take the exponential of a series with constant term 0 and no negative powers")
        if p <= 0:
            return Series(R, 0, [], 0)
        T = _rational_base(R._base)
        if T is not R._base and (_series_base(R._base) or _poly_base(R._base)) and not int(R._base.characteristic()):
            # (1/2 is no coefficient of ZZ['u'][[v]]: over QQ['u'], back when every coefficient is)
            r = self._over(T)._exp_impl(prec)
            try:
                return Series(R, r._v, [R._base(c) for c in r._c], r._prec)
            except (TypeError, ValueError, ArithmeticError):
                return r
        # f' = g' f, f(0) = 1
        g = [self._coef(i) for i in range(p)]
        f = [R._zero()] * p
        f[0] = R._one() if _is_zero(g[0]) else R._one() + g[0]
        for n in range(1, p):
            s = R._zero()
            for k in range(1, n + 1):
                if not _is_zero(g[k]):
                    s = s + R._base(k) * (g[k] if _hazy(g[k]) else R._base(g[k])) * f[n - k]
            f[n] = R._div(s, n)
        return Series(R if not R._laurent else R, 0, f, p)

    def _log_impl(self, prec=None):
        """log(self), for a series with constant term 1.

        EXAMPLES::

            sage: R.<q> = QQ[[]]; (1 + q + O(q^4)).log()
            q - 1/2*q^2 + 1/3*q^3 + O(q^4)
            sage: (1 + q + O(q^5)).log(prec=2), R(1).log(prec=3)
            (q + O(q^2), O(q^3))
        """
        if not self._c and self._prec == 0:
            raise IndexError("coefficient not known")
        if not self._c or self._v != 0 or self._c[0] != 1:
            if not self._R._laurent:
                raise ArithmeticError("constant term of power series is not 1")
            raise ValueError("can only take the logarithm of a series with constant term 1")
        p = self._target_prec(prec)
        if self._prec is None and prec is not None:
            # (an exact series' logarithm is the integral of f'/f with 1/f to the ring's default
            # precision, as Sage computes it: (1 + x).log(prec=20) is O(x^9) at default 8)
            d = self.derivative()
            if d._c:
                p = min(p, self._R._dp + d._v + 1)
        # (in characteristic c < p the integral divides by c: Sage's refusal)
        self._divides_char(p)
        if p <= 0:
            return Series(self._R, 0, [], 0)
        self._admit_terms(p, "log")
        g = self._reduced("log", p)
        if g is not None:
            return g
        # (to the precision asked: self truncated first, so log(1 + O(q^p)) is O(q^p))
        f = Series(self._R, self._v, self._c, p, self._unsaid)
        r = (f.derivative() / f).integral()
        # (the logarithm of a constant term 1 + O(s^3) is O(s^3))
        return r + Series(self._R, 0, [self._c[0] - 1], None) if isinstance(self._c[0], Series) and _inexact(self._c[0]) else r

    def _reduced(self, op, p):
        """exp or log (op) to precision p over Zmod(n), n not a prime: that of an integer lift,
        reduced.  Another lift gives the same, as n^k/k! is 0 mod n for k > 0.  Sage's
        ZeroDivisionError when a denominator is not prime to n; None over other rings.

        EXAMPLES::

            sage: R.<m> = PowerSeriesRing(Zmod(8)); (1 + 4*m).log(4)
            4*m + O(m^4)
            sage: (1 + 4*m^2).log(6)  # sagebrush only
            4*m^2 + O(m^6)
            sage: (1 + m).log(3)
            Traceback (most recent call last):
            ...
            ZeroDivisionError: inverse of Mod(2, 8) does not exist
        """
        B = self._R._base
        if type(B).__name__ != "IntegerModRing_" or _integral_domain(B):
            return None
        n = int(B.characteristic())
        Q = PowerSeriesRing(_sa().QQ, self._R._name, self._R._dp)
        f = Series(Q, self._v, [_F(int(c)) for c in self._c], p)
        g = f._exp_impl(p) if op == "exp" else f._log_impl(p)
        out = []
        for c in g._c:
            c = _F(c)
            d = _math.gcd(c.denominator, n)
            if d != 1:
                raise ZeroDivisionError("inverse of Mod(%d, %d) does not exist" % (c.denominator % n, n))
            out.append(B(c.numerator) / B(c.denominator))
        return Series(self._R, g._v, out, g._prec)

    def _exp_get(self):
        if self._R._laurent:
            # (Sage's Laurent series have no exp or log: L(1).log() is an AttributeError)
            raise AttributeError("'sage.rings.laurent_series_ring_element.LaurentSeries' object has no attribute 'exp'")
        return self._exp_impl

    def _log_get(self):
        if self._R._laurent:
            raise AttributeError("'sage.rings.laurent_series_ring_element.LaurentSeries' object has no attribute 'log'")
        return self._log_impl

    exp = property(_exp_get, doc=_exp_impl.__doc__)
    log = property(_log_get, doc=_log_impl.__doc__)

    def _divides_char(self, p):
        """Sage's ZeroDivisionError when exp or log to precision p divides by
        the characteristic c (c < p)."""
        B = self._R._base
        c = int(B.characteristic())
        if c and c < p:
            # (Sage's two messages: a prime field's residue, an extension's field)
            if _coefficient_order(B) == c:
                raise ZeroDivisionError("inverse of Mod(0, %d) does not exist" % c)
            raise ZeroDivisionError("division by zero in finite field")

    def _admit_terms(self, p, what):
        """Admit exp's or log's p coefficients, or raise the memory guard's
        refusal: an upper estimate of their bytes (over a field of
        characteristic 0 the n-th has about n bits(p) bits, as 1/n! has; over a
        finite field, its order's), twice over for the working lists, against
        a quarter of the heap (_capacity.heap_figure, the guards' figure)."""
        if p <= 0:
            return
        B = self._R._base
        c = int(B.characteristic())
        per = (p * p.bit_length() if not c else _coefficient_order(B).bit_length()) // 8 + 64
        if c and _poly_base(B):
            per *= p  # allow for degree growth in successive powers
        need = 2 * p * per
        import _capacity
        limit = _capacity.heap_figure() // 4
        if need > limit:
            import _memguard
            raise _memguard.memory_guard("%s of a series to precision %d" % (what, p), need, limit, "one series")

    def _target_prec(self, prec):
        """The precision of exp and log: the series' own, or prec if that is
        less; an exact series, prec or the ring's default (Sage's)."""
        if prec is None:
            return self._prec if self._prec is not None else self._R._dp
        prec = int(prec)
        return prec if self._prec is None else min(self._prec, prec)

    def sqrt(self, *args, **kwds):
        """The square root, for a series with constant term a square, exact where it is a polynomial
        that the precision shows, else to that precision; with all, the list of the
        square roots, r and -r (refused over a ring with zero divisors, which can have more: 1, 3, 5
        and 7 over Zmod(8)).  (extend is accepted; the extension ring by a root that is not a series is
        not available.)

        EXAMPLES::

            sage: R.<q> = QQ[[]]; (1 + q + O(q^5)).sqrt()
            1 + 1/2*q - 1/8*q^2 + 1/16*q^3 - 5/128*q^4 + O(q^5)
            sage: R(0).sqrt(), O(q^4).sqrt()
            (0, O(q^2))
            sage: S.<s> = QQ[[]]; T.<y> = PowerSeriesRing(S); T([O(s^4), 1]).sqrt()
            Traceback (most recent call last):
            ...
            ValueError: unable to take the square root of O(s^4)
            sage: ((1 + q)^2).sqrt(), (4*q^2).sqrt(), (1 + q).sqrt(prec=3)
            (1 + q, 2*q, 1 + 1/2*q - 1/8*q^2 + O(q^3))
            sage: Z.<z> = ZZ[[]]; (1 - 3*z + O(z^2)).sqrt(), ((1 + z)^2).sqrt().parent()
            (1 - 3/2*z + O(z^2), Power Series Ring in z over Rational Field)
            sage: Z(4).sqrt(4, False), (1 + z).sqrt(3, all=True)
            (2, [1 + 1/2*z - 1/8*z^2 + O(z^3), -1 - 1/2*z + 1/8*z^2 + O(z^3)])
            sage: r = Zmod(9)[['x']].gen(); (1 + 3*r + r^2).sqrt(2), (1 + 3*r + r^2).sqrt(3), (1 + 3*r).sqrt()
            (1 + 6*x + O(x^2), 1 + 6*x + 5*x^2 + O(x^3), 1 + 6*x)

        Sage gives the first three without their O(), though they are not exact::

            sage: (1 + q).sqrt(1), (1 + 2*q + q^2).sqrt(1), (1 + 2*q + q^2 + q^30).sqrt()  # sagebrush only
            (1 + O(q), 1 + O(q), 1 + q + O(q^20))

        Over a finite field of characteristic 2, where the square of a sum is the sum of the squares, half
        of the coefficients are known (Sage says 1 + O(x^3), though 1 + x^2 is the square of 1 + x)::

            sage: v = GF(2)[['x']].gen(); (1 + O(v^3)).sqrt(), (1 + v^2).sqrt()  # sagebrush only
            (1 + O(x^2), 1 + x)

        The arguments for a Laurent series are extend, all and name, no precision, as Sage's::

            sage: L.<t> = LaurentSeriesRing(QQ, default_prec=3); (1 + t).sqrt(True), (1 + t).sqrt(all=True)
            (1 + 1/2*t - 1/8*t^2 + O(t^3), [1 + 1/2*t - 1/8*t^2 + O(t^3), -1 - 1/2*t + 1/8*t^2 + O(t^3)])
        """
        prec, extend, all, name = (_laurent_sqrt_args if self._R._laurent else _sqrt_args)(*args, **kwds)
        if all and not _integral_domain(self._R._base):
            raise NotImplementedError("all roots not implemented over a non-integral domain")
        try:
            r = self._sqrt(prec)
        except ValueError as e:
            if all and extend is False and self._R._laurent and not _unseen(self._c[0]):
                return []  # (as Sage's; a power series is refused)
            if not extend or "square root" not in str(e) and _integral_domain(self._R._base):
                raise
            if name is None:
                raise ValueError("the square root generates an extension, so you must specify the name of the square root") from None
            raise NotImplementedError("the extension of %s by a square root" % (self._R,)) from None
        if type(self._R._base).__name__ == "_TowerRing" and self._R._base._symbolic and not self._R._laurent and self._v + len(self._c) > 1:
            r = r._over(_frac(self._R._base))  # (as over other polynomials)
        if not all:
            return r
        return [r] if not r._c or -r == r else [r, -r]

    def _binary_sqrt(self):
        """sqrt() over a finite field of characteristic 2: the roots of the coefficients of even exponent."""
        R = self._R
        if any((self._v + i) % 2 and not _is_zero(c) for i, c in enumerate(self._c)):
            raise ValueError("%s is not a square" % (self,))
        p = None if self._prec is None else -(-self._prec // 2)
        return Series(R, self._v // 2, [self._base_sqrt(c) if c else c for c in self._c[::2]], p)

    def _sqrt(self, prec=None, root=None):
        """sqrt() to precision prec, with leading coefficient root if given."""
        R = self._R
        self = self._led()
        if self._unsaid:
            return self._doubtful_root(_F(1, 2), lambda f: f._sqrt(prec, root))
        if not self._c:
            # (zero is its own root, exactly; in a power series ring O(q^p) has
            # O(q^(p/2)), for p even as Sage's, and in a Laurent series ring too, where Sage says
            # O(q^p), though q^p has the root q^(p/2))
            if self._prec is None:
                return Series(R, 0, [], None)
            if R._laurent:
                return Series(R, 0, [], -(-self._prec // 2))
            if self._prec % 2:
                raise TypeError("no conversion of this rational to integer")
            return Series(R, 0, [], self._prec // 2)
        if self._v % 2:
            if not R._laurent:
                raise ValueError("power series does not have a square root since it has odd valuation.")
            raise ValueError("the valuation must be even")
        if _finite_base(R._base) and int(R._base.characteristic()) == 2 and R._base.is_field():
            return self._binary_sqrt()
        exact = self._prec is None
        c0 = self._c[0]
        if _series_base(R._base) and _vanishes(c0):
            # (O(s^4) can be s^4, or -1 times it: no root is known, not even its valuation)
            if any(not _vanishes(c) for c in self._c):
                raise ValueError("unable to take the square root of %s" % c0)
            raise TypeError("the leading coefficient %s is not known" % c0)
        F = _frac(R._base)
        if type(R._base).__name__ == "_TowerRing" and R._base._symbolic:
            # (the root of a polynomial over SR is known here for a number; its halves are in SR['x'])
            k = c0.list()[0] if c0.degree() == 0 else None
            if k is None or k._names():
                raise ValueError("unable to take the square root of %s" % c0)
            root, F = self._base_sqrt(k) if root is None else root, R._base
        if exact and prec is not None and int(prec) == 1 and len(self._c) > 1:
            # (the leading term alone, which needs no halves; there is a root as twice it divides)
            s0 = self._base_sqrt(c0) if root is None else root
            if not _is_unit(F(2 * s0), F):
                raise ZeroDivisionError("inverse of %s does not exist" % (2 * s0,))
            return Series(R, self._v // 2, [s0], self._v // 2 + 1)
        if _series_base(R._base) and F is not R._base and not (self._v == 0 and len(self._c) == 1):
            # (by twice the root of the leading coefficient, which can be a unit: QQ[[s]])
            r0 = self._base_sqrt(c0) if root is None else root
            if _is_unit(2 * r0, R._base):
                root, F = r0, R._base
            elif R._laurent:
                return self._over(F)._sqrt(prec, F(r0))
        if F is not R._base and not R._laurent and not (self._v == 0 and len(self._c) == 1):
            # (halves: over ZZ the root is over QQ, also when its coefficients are integers, as Sage's;
            # not a constant's, 4 + O(x^3))
            return self._over(F)._sqrt(prec, F(self._base_sqrt(c0)))
        s0 = self._base_sqrt(c0) if root is None else root
        if exact and self._v == 0 and len(self._c) == 1:
            # (an exact constant: its root, exactly, whatever prec, as Sage's)
            return Series(R, 0, [s0], None)
        if exact and prec is not None and int(prec) <= 0:
            raise ValueError("N (=%d) must be a positive integer" % int(prec))
        # (an exact series: to relative precision prec, or the ring's default;
        # a finite one keeps its own, whatever prec, as Sage's)
        p = self._prec if not exact else (self._v + (int(prec) if prec is not None else R._dp))
        rel = p - self._v
        self._admit_terms(rel, "sqrt")
        a = self._c + [R._zero()] * rel
        b = _sqrt_newton(R, a[:rel], s0, rel) if R._base is _sa().QQ and rel >= _SQRT_NEWTON_MIN else None
        if b is None:
            b = [R._zero()] * rel
            b[0] = s0
            two_b0 = 2 * b[0]
            for n in range(1, rel):
                s = a[n]
                for k in range(1, n):
                    s = s - b[k] * b[n - k]
                b[n] = R._div(s, two_b0)
        if exact and not any(_inexact(c) for c in b[1:]) and not (isinstance(b[0], Series) and _inexact(b[0])):
            # (exactly, when the square of the root's terms is the series, all of it within q^rel, or when
            # that is one term and only one was asked for.  Sage looks no further than q^rel:
            # (1 + 2*q + q^2 + q^30).sqrt(20) is 1 + q there)
            t = Series(R, self._v // 2, b, None)
            if len(self._c) == rel == 1 or len(self._c) <= rel - (0 if R._laurent else self._v) and t * t == self:
                return t
        return Series(R, self._v // 2, b, self._v // 2 + rel)

    def _base_sqrt(self, c0):
        """The square root of the leading coefficient c0, in the base."""
        R = self._R
        try:
            return R._base(_sa().sqrt(c0) if not hasattr(c0, "sqrt") else c0.sqrt())
        except (TypeError, ValueError):
            # (no root of the leading coefficient in the base: Sage's refusal)
            raise ValueError("unable to take the square root of %s" % c0) from None

    def reverse(self, precision=None):
        """The compositional inverse (for valuation 1).

        EXAMPLES::

            sage: R.<q> = QQ[[]]; (q - q^3 + O(q^6)).reverse()
            q + q^3 + 3*q^5 + O(q^6)

        Over the fraction field of the coefficients when the linear one is no unit::

            sage: S.<s> = QQ[[]]; T.<y> = PowerSeriesRing(S); T([0, s, 1], 3).reverse()
            (s^-1)*y + (-s^-3)*y^2 + O(y^3)

        A constant term O(p^n) over an unramified extension of Qp counts as 0, as in valuation() (_led)::

            sage: z = LaurentSeriesRing(Qq(9, 4, names='a'), 'z', default_prec=3).gen(); (1 + z - 1).reverse()
            (1 + O(3^4))*z + O(z^3)
        """
        self = self._led()._seen()
        R = self._R
        if self._v != 1:
            raise ValueError("the series must have valuation 1")
        # (the requested precision, if less than the series' own: Sage's (x + O(x^3)).reverse(precision=2))
        # (Sage's: a negative precision is refused; a precision of 0 means none, except that an
        # exact series then has no precision to use)
        if precision is not None and int(precision) < 0:
            raise ValueError("prec (= %s) must be nonnegative" % int(precision))
        if precision is not None and int(precision) == 0 and self._prec is None:
            raise TypeError("an integer is required")
        p = self._prec if self._prec is not None else (precision or R._dp)
        if precision:
            p = min(p, int(precision))
        if p <= 1:
            return Series(R, 1, [], p)
        if _series_base(R._base) and _vanishes(self._c[0]):
            raise ValueError("the linear coefficient %s is not known to be nonzero" % self._c[0])
        F = _frac(R._base)
        if F is not R._base and not _is_unit(self._c[0], R._base):
            # (the inverse needs 1 over the linear coefficient: s*y has (s^-1)*y)
            return self._over(F).reverse(precision)
        if not _newton_reversion_base(R._base, self._c[0]):
            return self._reverse_by_terms(p)
        # Newton's iteration g <- g - (f(g) - x)/f'(g), which doubles the number of correct
        # coefficients each step; f(g) and f'(g) by Horner's rule on f's coefficients below the
        # working precision.  Only over exact bases where the linear coefficient is a unit
        # (_newton_reversion_base): over other bases the term-by-term solution below keeps Sage's coefficients, precisions and
        # parents (the division by f'(g) would need a fraction field over a polynomial ring,
        # forming f' can overflow a floating-point coefficient, and it changes p-adic precisions)
        f = self if self._prec is not None and self._prec <= p else self.add_bigoh(p)
        df = f.derivative()
        x = R.gen()
        # (g is kept exact, its coefficients below the working precision k: add_bigoh only
        # lowers a precision, so an approximation carrying O(x^k) could not be refined)
        g = Series(R, 1, [R._div(1, self._c[0])], None)
        k = min(2, p)
        while k < p:
            k = min(2 * k, p)
            new = g - (f._horner(g, k) - x) / df._horner(g, k)
            g = Series(R, 1, [new._c[n - new._v] if 0 <= n - new._v < len(new._c) else R._zero()
                              for n in range(1, k)], None)
        return g.add_bigoh(p)

    def _reverse_by_terms(self, p):
        """reverse() to precision p by solving g(f) = x term by term."""
        R = self._R
        g = Series(R, 1, [R._div(1, self._c[0])], p)
        for n in range(2, p):
            comp = self._compose_into(g, p)
            err = comp - R.gen()
            e = err[n]
            if not _is_zero(e):
                g = g - Series(R, n, [R._div(e, self._c[0])], p)
        return g

    def _compose_into(self, g, p):
        """self(g) to precision p (g of positive valuation)."""
        R = self._R
        res = Series(R, 0, [], p)
        pw = Series(R, 0, [R._one()], p)
        for k in range(0, p):
            if k >= self._v:
                c = self._coef(k)
                if not _is_zero(c):
                    res = res + pw * R._base(c)
            pw = (pw * g).add_bigoh(p)
        return res

    def _horner(self, g, k):
        """self(g) to precision k, by Horner's rule on self's coefficients of degree below k
        (self of valuation at least 0, g of valuation at least 1)."""
        R = self._R
        top = min(self._v + len(self._c), k) - 1
        res = Series(R, 0, [], k)
        for n in range(top, -1, -1):
            res = (res * g).add_bigoh(k)
            i = n - self._v
            c = self._c[i] if 0 <= i < len(self._c) else None
            if c is not None and not _is_zero(c):
                res = res + Series(R, 0, [c], k)
        return res

    def _compose_over(self, x, T, up):
        """self(x) over the common ring T; up moves self's coefficients there.

        x's valuation w in its own ring makes self's O(t^P) an O(y^(P w)).  With k >= 1 the first
        exponent in self over T, x mod y^(w (P - k + 1)) is enough for that, as x^k then has the error
        y^(P w).  So x is cut there, before it moves to T.  (Where T is an exact ring that _point_ring
        knows, __call__ has moved both to T already, so that w is x's valuation in T.)"""
        P, w = self._prec, x._low()
        # (O(p^n) of an unramified extension is written in the constant term of a power series, and at a sum)
        f, most = self._seen(self._R._laurent), not self._R._laurent and len(x._c) > 1
        terms, cut = [(f._v + i, up(c), _hazy(c) and f._v + i and not most) for i, c in enumerate(f._c)], None
        if f._unsaid:
            try:
                terms = sorted(terms + [(n, up(c), True) for n, c in f._unsaid.items()], key=lambda t: t[0])
            except (TypeError, ValueError):
                cut = min(n * w for n in f._unsaid)  # (no O(p^n) in T: O(y^cut) says that too)
        terms = [t for t in terms if not _is_zero(t[1])]
        k = min([t[0] for t in terms if t[0]], default=None)
        if P is not None and k is not None:
            x = x.add_bigoh(w * (P - k + 1))
        S = x if T is x._R._base else x._over(T)
        res = Series(S._R, 0, [], P * w if P is not None and k is None else None)
        pw, e = Series(S._R, 0, [S._R._one()], None), 0
        for n, c, unsaid in terms:
            pw, e = pw * S ** (n - e) if n > e else pw, n
            if unsaid:
                res = res + Series(S._R, 0, [], pw._prec, {e: a * c for e, a in pw._known().items()})
            else:
                res = res + pw * _constant(c, S._R)
        return res if cut is None else res.add_bigoh(cut)

    def _value(self, x):
        """self(x) for a number x or an exact 0: the value of what is written, with the O(p^n) of the other coefficients.
        One with a negative exponent counts as 0 where its value is not known to a digit.

        EXAMPLES::

            sage: K = Qq(9, 4, names='a'); z = LaurentSeriesRing(K, 'z').gen(); f = 1/z + z - 1/z; f(3), f(K(0).add_bigoh(1))  # sagebrush only
            (3 + O(3^3), O(3))
        """
        B, zero = self._R._base, _is_zero(x)
        f = Series(self._R, 0, [], self._prec, None, self._whole) if self._apart() else self._plain()
        r = f(x)
        if type(r) is int:
            r = B(r)
        try:
            y = None if zero else x if hasattr(x, "valuation") and hasattr(x, "precision_absolute") else _frac(B)(x)
        except (TypeError, ValueError, ArithmeticError, NotImplementedError):
            return sum((c * x ** e for e, c in self._unsaid.items()), r)  # (a matrix, a variable)
        n = min((int(c.precision_absolute()) + (e * int(y.valuation()) if e else 0) for e, c in self._unsaid.items() if not e or not zero and (e > 0 or not y.is_zero())), default=None)
        if n is None:
            return r
        if n < 0 and self._R._unramified == 2:
            r = r._over(_frac(B)) if isinstance(r, Series) else _frac(B)(r)  # (O(p^-1) isn't in Zq)
        if isinstance(r, Series):
            return r + Series(r._R, 0, [r._R._base(0).add_bigoh(n)], None)
        return (r if hasattr(r, "add_bigoh") else B(r)).add_bigoh(n)

    def _pole_value(self, x):
        """self(x) for a series x, where the negative powers have coefficients O(p^n) only: they count if 1/x is known."""
        poles = {e: c for e, c in self._unsaid.items() if e < 0}
        r = Series(self._R, self._v, self._c, self._prec, {e: c for e, c in self._unsaid.items() if e >= 0}, self._whole)(x)
        try:
            y = x._over(_frac(r._R._base), laurent=True).inverse()
        except (TypeError, ValueError, ArithmeticError):
            return r
        for e, c in poles.items():
            t = y ** -e * c
            known, p = t._known(), t._prec
            if r._R._unramified == 2 and any(a.precision_absolute() < 0 for a in known.values()):
                r = r._over(_frac(r._R._base))  # (O(p^-1) isn't in Zq)
            if None not in (p, r._prec) and p < r._prec and x._integral_inverse():
                known.update(dict.fromkeys(range(p, r._prec), c))  # (O(p^n) times what is in Zq)
                p = r._prec
            r = r + _told(Series(r._R.laurent_series_ring() if not r._R._laurent else r._R, 0, [], p), known, p, t._whole)
        return r

    def _whole_value(self, x):
        """self(x), where one of the two has a precision and both have integral coefficients over Zq: the unknown ones
        count as O(p^0); None where the general rule serves.

        EXAMPLES::

            sage: z = PowerSeriesRing(Zq(9, 4, names='a'), 'z').gen(); f = z + z^2 - z + O(z^4); g = f(z + O(z^3))
            sage: g, [g[i] for i in range(4)]  # sagebrush only
            ((1 + O(3^4))*z^2 + O(z^4), [0, O(3^4), 1 + O(3^4), O(3^4)])
        """
        P, Q, a = self._prec, x._prec, self._known()
        if P is None and Q is None or self._low() < 0 or x._low() < 0 or not self._integral() or not x._integral() or not any(map(_hazy, (*a.values(), *x._known().values()))):
            return None
        w, k = x._first(), min((e for e, c in a.items() if e and not _hazy(c)), default=P)
        n = _minp(None if P is None else P * w, None if Q is None or k is None else Q + (k - 1) * w)
        if n is None or n > 64:
            return None  # (the general rule is as true, and shorter, but the work here grows as n^3)
        r, s, b, low = self._plain()._compose_over(x._plain(), x._R._base, x._R._base), {}, x._filled(n), x._low()
        a = self._filled(-(-n // low) if low else n)
        for e in range(max(a, default=-1), -1, -1):
            s = _times_known(s, b, n - e * low)
            if e in a:
                s[0] = s[0] + a[e] if 0 in s else a[e]
        return _told(r, s, n, True)

    def _at(self, x, T):
        """self(x) over T, the common ring of the coefficients of both, where both are taken first."""
        f = self if self._R._base is T else self._over(T)
        if isinstance(x, Series):
            x = x if x._R._base is T else x._over(T)
        elif _poly_elt(x):
            P = x.parent()
            P = P if P.base_ring() is T else P.change_ring(T)
            x = P(x)
            if f._prec is not None and x and len(_names(P)) == 1:
                x = PowerSeriesRing(T, _names(P)[0])(x)
        else:
            x = T(x)
        zero = _is_zero(x)
        if zero and f._c and f._v < 0:
            raise ZeroDivisionError("division by zero: a pole at 0")
        if isinstance(x, Series):
            if f._R._laurent and f._v > 0 and f._c and f._prec is not None and not zero:
                # (x^v u(x): where T has nilpotents, x^v may start later than v times x does)
                return x ** f._v * f.shift(-f._v)(x)
            return f(x)
        if f._prec is not None:
            if not zero:
                raise ValueError("Can only substitute elements of positive valuation")
            if f._prec <= 0:
                raise IndexError("coefficient not known")
            return (x.parent() if f._R._laurent and _poly_elt(x) else T)(_out(f._coef(0)))
        if _poly_elt(x):
            v = x.parent()(0)
            for i, c in enumerate(f._c):
                if f._v + i >= 0:
                    v = v + x ** (f._v + i) * c
            for i, c in enumerate(f._c[:max(0, -f._v)]):
                v = v + T(c) / x ** -(f._v + i)
            return v
        if f._v < 0:
            T = _frac(T)
            inv = T(1) / x
        v = T(0)
        for i, c in enumerate(f._c):
            e = f._v + i
            v = v + (x ** e if e >= 0 else inv ** -e) * c
        return T(v)

    def __call__(self, /, *x, **kwds):
        """Substitute x (a number, a polynomial, or a series of positive valuation), over the common ring
        of the coefficients of both.

        EXAMPLES::

            sage: R.<t> = QQ[[]]; (1 + t + t^2)(2), (1 + t + O(t^3))(t^2)
            (7, 1 + t^2 + O(t^6))
            sage: (1 + t + O(t^5))(t^2 + O(t^5)), O(t^3)(t^2 + O(t^5)), (1 + t + O(t^5))(R(0))
            (1 + t^2 + O(t^5), O(t^6), 1)
            sage: S.<s> = QQ[[]]; R.<y> = PowerSeriesRing(S); R([s, 1 + O(s^3)], 3)(y^2)
            s + (1 + O(s^3))*y^2 + O(y^6)

        A series over ZZ at one over GF(7), or the other way around, is over GF(7), where both are taken
        first (Sage refuses the first two and gives O(t^3) and O(t^4) in the others,
        design/sage-deviations.md)::

            sage: r = ZZ[['t']].gen(); s = GF(7)[['t']].gen()
            sage: (1 + s + O(s^3))(7 + r), (s^-1)(7 + r)
            (1 + t + O(t^3), t^-1)
            sage: (1 + s + O(s^3))(7*r + r^2), (1 + 7*r + r^2 + O(r^3))(s)
            (1 + t^2 + O(t^6), 1 + t^2 + O(t^3))
            sage: (1 + s^-1)(3), (1 + s + O(s^3))(7*r), (1 + s^-1 + O(s^3))(ZZ['t'].gen())
            (6, 1, t^-1 + 1 + O(t^3))
            sage: (1 + s^-1)(7*r)
            Traceback (most recent call last):
            ...
            ZeroDivisionError: division by zero: a pole at 0
            sage: v = LaurentSeriesRing(QQ, 't').gen(); (v^-1/2)(7*r), (v^-1/2)(1 + r + O(r^3))
            (1/14*t^-1, 1/2 - 1/2*t + 1/2*t^2 + O(t^3))

        By name too, the variables of the coefficients among them; other names are ignored, as
        Sage's::

            sage: (1 + t)(t=2), (1 + t)(x=2), (1 + t + O(t^3))(t=t^2)
            (3, 1 + t, 1 + t^2 + O(t^6))
            sage: A.<a> = QQ[]; R.<v> = PowerSeriesRing(A); R([a, a])(a=2), R([a, a])(v=2)
            (2 + 2*v, 3*a)

        At an exact 0 only the constant term counts, a coefficient O(s^2) of y does not::

            sage: S.<s> = QQ[[]]; PowerSeriesRing(S, 'y')([s^2, O(s^2)])(0)
            s^2

        A coefficient that cancelled, here O(2^2), counts in each value::

            sage: z = PowerSeriesRing(Zq(4, 2, names='a'), 'z').gen(); f = (5*z + z^2 + O(z^4)) - z; g = f(2*z + z^2)
            sage: f, [g[i] for i in range(4)], f(z.base_ring()(2))
            (O(2^2)*z + (1 + O(2^2))*z^2 + O(z^4), [0, O(2^3), O(2^2), 2^2 + O(2^3)], 2^2 + O(2^3))
            sage: z = PowerSeriesRing(Qq(9, 4, names='a'), 'z').gen(); f = z^2 - z^2; f(3), f(z + z^2)[3], f(1 + z - 1)[2]  # sagebrush only
            (O(3^6), O(3^4), O(3^4))
            sage: w = LaurentSeriesRing(Qq(9, 4, names='a'), 'w').gen(); f = w - w; g = f(LaurentSeriesRing(Qp(3, 4), 'w').gen()); g[0], g[1]  # sagebrush only
            (0, O(3^4))

        One of a negative power too, with a value in the field where it is only known below O(p^0)::

            sage: w = LaurentSeriesRing(Zq(9, 2, names='a'), 'w').gen(); g = 28/w + w - 1/w; g, g[-1]  # sagebrush only
            ((1 + O(3^2))*w, O(3^2))
            sage: h = g(3*w + w^2); g(9), g(27), g(27).parent().is_field(), g(3*w)[-1], h[1], h.base_ring().is_field()  # sagebrush only
            (O(3^0), O(3^-1), True, O(3), O(3^-1), True)

        Over Zq the unknown coefficients are integral, so the value at a series can be known further::

            sage: z = PowerSeriesRing(Zq(9, 4, names='a'), 'z').gen(); f = z + z^2 - z + O(z^4); f(z + O(z^3))
            (1 + O(3^4))*z^2 + O(z^4)
        """
        if kwds or len(x) != 1:
            return self._call_by_name(x, kwds)
        x = _gaussian_number(self._R, x[0])
        if self._unsaid and (not isinstance(x, Series) or _is_zero(x)):
            return self._value(x)
        if self._unsaid and self._apart():
            # (what is written is O(p^n) at another place: the known coefficients count, the others are for the text)
            r = Series(self._R, 0, [], self._prec, dict(self._unsaid), self._whole)(x)
            if not (isinstance(r, Series) and r._R._unramified):
                return r  # (over Qp the O(p^n) are written where they are)
            try:
                w = self._plain()(x)
            except (TypeError, ValueError, ArithmeticError):
                return r
            return _told(w, r._known(), r._prec, r._whole) if w._R is r._R else r
        if isinstance(x, Series) and _series_base(self._R._base):
            if _inner_variable(self._R, x._R):
                return self._at_coefficient(x)
            if not _variables(self._R._base) <= _variables(x._R) and (self._prec is None or x._c or x._prec is not None):
                self._check_valuation(x)
                # (s + y at y = t: the series in t over QQ take no s, Sage's TypeError)
                raise TypeError("Cannot substitute this value: %r is not over %r" % (x, self._R._base))
        S = _point_base(x)
        T = False if S is None else _point_ring(self._R._base, S)
        rational = type(x).__name__ == "FractionFieldElement"
        if rational and _poly_elt(x.numerator()):
            P = x.numerator().parent()
            Q = _point_ring(self._R._base, P.base_ring())
            if Q is None and (self._prec is not None or self._R._base is not _sa().QQ):
                T = None
            elif Q not in (None, False, _sa().QQ) and Q is not P.base_ring():
                P = P.change_ring(Q)
                x = P(x.numerator()) / P(x.denominator())
        if self._prec is not None:
            if (T is None or not self._R._laurent) and (
                    x._prec is None and not x._c if isinstance(x, Series) else
                    (S is not None or rational) and _is_zero(x)):
                # (an exact 0 of any ring is the point 0 of a truncated series, whose value is its
                # constant term, for a power series unreduced: (8 + r + O(r^3))(GF(7)(0)) is 8, as in Sage)
                if _series_base(self._R._base) and not (self._c and self._v < 0):
                    # (_at would take its 0, a series, for a point)
                    if self._prec <= 0:
                        raise IndexError("coefficient not known")
                    return self._coef(0)
                return self._at(self._zero_coef(), self._R._base)
        if T is None:
            raise (TypeError if self._prec is None else ValueError)("Cannot substitute this value: %r is not over %r" % (x, self._R._base))
        if T is not False and not (isinstance(x, Series) and S == self._R._base):
            return self._at(x, T)
        if isinstance(x, Series):
            zero = _is_zero(x)
            if self._prec is not None:
                if zero and self._c and self._v < 0:
                    raise ZeroDivisionError("division by zero: a pole at 0")
                if self._prec <= 0 and (zero or x._v >= 1):
                    # (no coefficient of self is known, not even the constant: Sage's IndexError)
                    raise IndexError("coefficient not known")
                if zero:
                    # (a finite series at an exact 0: its constant term, an
                    # element of the base, as Sage's)
                    c = _out(self._coef(0))
                    if self._R._laurent:
                        return x._R(c)  # (Sage: of a Laurent series, in the ring of the 0)
                    if isinstance(c, int) and not isinstance(c, bool) and self._R._base is _sa().QQ:
                        from _sage_poly import _qq_coeff
                        return _qq_coeff(c)
                    return c
                x = x._led()
                if x._first() < 1:
                    raise ValueError("Can only substitute elements of positive valuation")
            elif zero and self._c and self._v < 0:
                raise ZeroDivisionError("division by zero: a pole at 0")
            if self._unsaid and self._low() < 0 <= self._v:
                return self._pole_value(x)
            T, up = x._R._base, x._R._base
            if T is self._R._base and x._R._unramified == 2 and (r := self._whole_value(x)) is not None:
                return r
            if T is not self._R._base:
                # (over the common ring of the coefficients: x(y) with x over RR and y over QQ is over RR)
                from _sage_series_coerce import argument_base, converter
                T = argument_base(self, x)
                up = converter(self._R._base, T)
            if (not self._R._laurent or not self._v or not self._c) and not (self._unsaid and self._low() < 0):
                return self._compose_over(x, T, up)
            if self._unsaid or x._doubtful() or any(map(_hazy, self._c)):
                v = self._low()
                if not v:
                    return self._compose_over(x, T, up)
                # (x^v times self/t^v at x, where v is the first exponent)
                pw = x ** v if v > 0 else x.inverse() ** -v
                return (pw if T is x._R._base else pw._over(T)) * (self if self._R._laurent else self.laurent_series()).shift(-v)(x)
            if T is not x._R._base:
                # (t^v u(t): u(x) x^v, 1/x being x's in its own ring)
                v = self._v
                u = Series(self._R, 0, self._c, None if self._prec is None else self._prec - v)
                pw = x._over(T) ** v if v > 0 else (x.inverse() ** -v)._over(T)
                return pw * u._compose_over(x, T, up)
            p = None
            w = x._v
            if self._prec is not None:
                # (self's O(t^P) is O(x^(P w)))
                p = self._prec * w
            if x._prec is not None and w >= 1 and self._v >= 0:
                # (x's O(x^Q) reaches a_k x^k as O(x^(Q + (k - 1) w)), from the
                # first k >= 1 with a_k != 0; the constant term owes x nothing)
                ks = [self._v + i for i, c in enumerate(self._c) if self._v + i >= 1 and not _is_zero(c)]
                if ks:
                    q = x._prec + (min(ks) - 1) * w
                    p = q if p is None else min(p, q)
            # (exact inputs give an exact result: no cutoff at the default
            # precision; negative powers use 1/x)
            first = self._v if self._v < 0 else 0
            pw = x.inverse() ** (-first) if first < 0 else Series(x._R, 0, [x._R._one()], None)
            # (the precision and the inverse are x's in its own ring, as Sage's: 1/x at 5*y + y^2 over
            # ZZ is refused, for x over GF(5) too)
            if T is not x._R._base:
                x, pw = x._over(T), pw._over(T)
            res = Series(pw._R, 0, [], p)
            for k in range(first, self._v + len(self._c)):
                c = self._coef(k)
                if not _is_zero(c) and not _hazy(c):
                    res = res + pw * _constant(up(c), pw._R)
                if k + 1 < self._v + len(self._c):
                    pw = pw * x
                if p is not None and pw._v >= p:
                    break
            return res.add_bigoh(p) if p is not None else res
        if self._prec is not None:
            # (as Sage's: a p-adic number of positive valuation w gives the value with O(p^(P w)),
            # x.add_bigoh(3)(Qp(5)(5)) is 5 + O(5^3); an exact 0 gives the constant term; any other
            # number is refused)
            if type(x).__name__ == "pAdicCappedRelativeElement" and not (x.is_zero() and not _inexact(x)):
                w = x.valuation()
                if w >= 1:
                    val = sum((_out(c) * x ** (self._v + i) for i, c in enumerate(self._c)), x.parent()(0))
                    return val + x.parent()(0).add_bigoh(self._prec * int(w))
            elif self._R._unramified == 2 and not _is_zero(x) and self._integral() and getattr(x, "_parent", None) is self._R._base:
                # (coefficients in Zq: those from t^P on are integral too, and give O(p^(P w)))
                if (w := x.valuation()) >= 1:
                    return sum((c * x ** (self._v + i) for i, c in enumerate(self._c)), x.parent()(0)).add_bigoh(self._prec * int(w))
            elif type(x).__name__ == "pAdicCappedRelativeElement" or (not isinstance(x, bool) and x == 0):
                if self._c and self._v < 0:
                    raise ZeroDivisionError("division by zero: a pole at 0")
                return self._coef(0) if self._prec > 0 else self[0]
            raise ValueError("Can only substitute elements of positive valuation")
        if _series_base(self._R._base) and self._v >= 0 and _point_base(x) is not None and _is_zero(x):
            return self._coef(0) + x  # (an exact 0 times a coefficient O(s^n) is 0)
        if self._prec is None and _number_field(_point_base(x)) and (_poly_base(self._R._base) or type(self._R._base).__name__ == "PolynomialRingInexact"):
            K, c = _numbers_under(self._R), self
            if type(K).__name__ in ("_RealField", "RealDoubleField_") and type(self._R._base).__name__ == "PolynomialRingInexact" and self._v >= 0:
                K = K.complex_field()  # (a value over RR['a'] is one over CC['a'])
                c = self._over(self._R._base.change_ring(K))
            if type(K).__name__ in ("ComplexField_", "ComplexDoubleField_"):
                # (a + b*I as an element of CC: the value is one of CC['a'])
                from _sage_series_coerce import converter
                if x == 0 and self._v < 0:
                    raise ZeroDivisionError("division by zero: a pole at 0")
                self, x = c, converter(x.parent(), K)(x)
        s = 0
        if type(x) is int and self._v < 0:
            x = _sa().QQ(x)  # (a negative power of an int is a float)
        for i, c in enumerate(self._c):
            s = s + _out(c) * x ** (self._v + i)
        if isinstance(s, int) and not isinstance(s, bool) and self._R._base is _sa().QQ:
            # (an integer value over QQ is an element of QQ, as Sage)
            from _sage_poly import _qq_coeff
            return _qq_coeff(s)
        return s

    def _check_valuation(self, x):
        """Refuse x, no exact 0, where self(x) needs a positive valuation, and self with no known term."""
        if self._prec is None:
            return
        if (x._v if x._c else 0 if self._v < 0 else x._prec) < 1:
            raise ValueError("Can only substitute elements of positive valuation")
        if self._prec <= 0:
            raise IndexError("coefficient not known")

    def _at_coefficient(self, x):
        """self(x) for a series x in the variable of the coefficients: a value in their ring.

        EXAMPLES::

            sage: S.<s> = QQ[[]]; R.<y> = PowerSeriesRing(S); f = R([s, 1], 3)
            sage: f(s), f(s).parent(), R([s, 1, 1])(1 + s), f(s + O(s^2))
            (2*s + O(s^3), Power Series Ring in s over Rational Field, 2 + 4*s + s^2, 2*s + O(s^2))
            sage: R([s, 1])(S(0)), (1/y)(1 + s + O(s^3))
            (s, 1 - s + s^2 + O(s^3))
        """
        B = self._R._base
        if not x._c and x._prec is None:
            if self._c and self._v < 0:
                raise ZeroDivisionError("division by zero: a pole at 0")
            if self._prec is not None and self._prec <= 0:
                raise IndexError("coefficient not known")
            return self._coef(0) if self._prec is not None else self._coef(0) + x
        w = x._v if x._c else x._prec
        self._check_valuation(x)
        if self._prec is not None:
            if x._R._name != B._name or B._laurent:
                # (y + d + O(d^4) at d = s has an error s^4 in each coefficient of y, which no series in y
                # writes; and over QQ((s)), O(y^3) at y = s can be anything)
                raise TypeError("the precision O(%s^%s) has no value at %s" % (self._R._name, self._prec, x))
        r = B(0) + x._R(0)
        for i, c in enumerate(self._c):
            r = r + c * x ** (self._v + i)
        return r if self._prec is None else r.add_bigoh(self._prec * w)

    def _call_by_name(self, args, kwds):
        """The value with the variables given by name: the series' own first, then in that value those of
        the coefficients, as Sage does; without the series' own the coefficients' values must stay in their ring.

        EXAMPLES::

            sage: S.<s> = QQ[[]]; R.<y> = PowerSeriesRing(S)
            sage: R([s, 1], 3)(y=s, s=s^2), R([s, 1])(y=s, s=2), R([s, 1])(s=2)
            (2*s^2 + O(s^6), 4, 2 + y)
        """
        R, name = self._R, self._R._name
        if len(args) > 1:
            raise TypeError("Wrong number of arguments")
        if name in kwds:
            if args:
                raise ValueError("must not specify %s keyword and positional argument" % name)
            args = (kwds[name],)
        rest = {k: a for k, a in kwds.items() if k != name}
        if args:
            v = self(args[0])
            if not isinstance(v, Series):
                P = v.parent() if hasattr(v, "parent") else None
                names = v._names() if type(v).__name__ == "Expression" else _variables(P)
                rest = {k: a for k, a in rest.items() if k in names}
            return v(**rest) if rest else v
        names = _variables(R._base)
        f, inner = self, {k: a for k, a in rest.items() if k in names}
        if inner:
            from _sage_series_coerce import coerces
            cs = [c(**inner) for c in self._c]
            for c in cs:
                P = _inexact_parent(c) or (c.parent() if hasattr(c, "parent") else None)
                if P is not None and not coerces(P, R._base):
                    raise TypeError("the value %s of a coefficient is not in %s" % (c, R._base))
            f = Series(R, self._v, [R._base(c) for c in cs], self._prec)
        return f


def _constant(c, R):
    """The coefficient c as a factor of a series in R: a series c is no scalar by itself."""
    return Series(R, 0, [c], None) if isinstance(c, Series) else c


_REFUSED = "unsupported operand parent(s)"


def _refused(op, A, B, text):
    """The TypeError for a op b, a in A and b in B, with the reason in brackets at the end of text: a step of the
    operation, a - b as a + (-b) or in a larger ring, names other operands than those that were written."""
    i = text.rfind("' (")
    return TypeError("%s for %s: '%r' and '%r'%s" % (_REFUSED, op, A, B, text[i + 1:] if i >= 0 else ""))


_FACTS = {}


def _facts(R, Q):
    """The table of what is known about the pair of rings R and Q, the ring or the type of the other operand:
    whatever follows from the two alone.  It belongs to the two objects, since rings of one name can differ, and
    holds them, so that no other object can take their place; when there are many pairs it starts anew."""
    key = id(R), id(Q)
    e = _FACTS.get(key)
    if e is None:
        if len(_FACTS) >= 500:
            _FACTS.clear()
        e = _FACTS[key] = R, Q, {}
    return e[2]


# the operations in the series' own ring, when the other operand's ring leaves it there
_WITHIN = {"__add__": "_sum", "__radd__": "_sum", "__sub__": "_difference", "__rsub__": "_reflected_difference",
           "__mul__": "_product", "__rmul__": "_product", "__eq__": "_equal", "__ne__": "_equal"}
_PLAIN = ("int", "Rational", "Series", "Polynomial", "MPolynomial", "RealNumber", "IntegerMod_int")


def _no_fraction(R, t):
    """Whether the ring R of series has no sum with a fraction of the type t: only for Python's own fractions, one with
    residues for numbers and one over SR['x'].

    rewritten from public sources: printed answers of Sage 10.10.

    EXAMPLES::

        sage: from fractions import Fraction
        sage: x = PowerSeriesRing(Frac(GF(5)['a']), 'x').gen(); x + 1/2, 1/2 - x, x*(1/2), x == 1/2
        (3 + x, 3 + 4*x, 3*x, False)
        sage: for f in (x, PowerSeriesRing(SR['a,b'], 'x').gen(), PowerSeriesRing(SR['a'], 'x').gen()):
        ....:     for g in (lambda: f + Fraction(1, 2), lambda: Fraction(1, 2) - f):
        ....:         try: g()
        ....:         except TypeError: print("no common ring")
        no common ring
        no common ring
        no common ring
        no common ring
        no common ring
        no common ring
        sage: try: f.parent()(Fraction(1, 2))
        ....: except TypeError: print("no element")
        no element
    """
    if t is not _F:
        return False
    known = _facts(R, t)
    if "fraction" not in known:
        from _sage_series_coerce import _bottom as numbers
        known["fraction"] = _symbols_in_x(R) or _finite(numbers(R._base))
    return known["fraction"]


def _symbols_in_x(R):
    """Whether the series ring R is one over SR['x']."""
    return type(R._base).__name__ == "_TowerRing" and R._base._symbolic


def _residue_beside_symbols(R, o, op):
    """Whether o, an element with residues for numbers, is a 0 that series over SR, or over polynomials or series
    over SR, take for the operation op, one of + - * and ==; None when o or R is something else.  (No other residue
    meets a symbol.)

    rewritten from public sources: printed answers of Sage 10.10.

    EXAMPLES::

        sage: x = PowerSeriesRing(SR, 'x').gen(); z = PolynomialRing(GF(7), 'x')(0); z + x, x - z, z == 0*x, 0*x == z
        (x, x, True, True)
        sage: for S in (SR, SR['z']):
        ....:     try: PowerSeriesRing(S, 'x').gen() + GF(5)['y'].gen()
        ....:     except TypeError: print("no common ring")
        no common ring
        no common ring
    """
    if type(o) in (Series, int) or not hasattr(o, "parent") or not _symbolic_base(R._base):
        return None
    from _sage_series_coerce import _bottom as numbers
    P = o.parent()
    if not _finite(K := numbers(P)):
        return None
    if op == "/" or type(o).__name__ == "MFraction" or not _is_zero(o):
        return False
    fraction = type(o).__name__ == "FractionFieldElement"
    if fraction and type(K).__name__ != "IntegerModRing_":
        return False
    names = [str(n) for n in _names(P)] if not fraction and P is not K else []

    def taken(R):
        B = R._base
        return not R._laurent or len(names) > 1 or names == [R._name] or fraction and (
            type(B).__name__ in ("_SymbolicRing", "_FractionField")) or type(B) is SeriesRing_ and (fraction or taken(B))

    return taken(R) if op != "*" else len(names) > 1 or type(R._base) is SeriesRing_ and taken(R._base)


def _among_symbols(f, S):
    """The series f as a constant of the ring S of series in another variable, just one of the two over SR: f where S
    is no such ring, or the one over numbers.  A TypeError unless series in f's variable are under S.

    rewritten from public sources: printed answers of Sage 10.10.

    EXAMPLES::

        sage: x = QQ[['x']].gen(); y = PowerSeriesRing(PowerSeriesRing(SR, 'x'), 'y').gen(); x*y - y, y - x*y
        ((-1 + x)*y, (1 - x)*y)
        sage: for g in (lambda: PowerSeriesRing(SR['x'], 'y').gen() + x, lambda: x + PowerSeriesRing(SR, 'y').gen()):
        ....:     try: g()
        ....:     except TypeError: print("no common ring")
        no common ring
        no common ring
    """
    R = f._R
    known = _facts(R, S)
    if "symbols" not in known:
        from _sage_series_coerce import _is_fraction_field, _with_symbols
        way = None
        if R._name != S._name and _symbolic_base(R._base) != _symbolic_base(S._base):
            K, B, way = (R, S, []) if _symbolic_base(S._base) else (S, R, [])
            while not (type(B) is SeriesRing_ and B._name == K._name):
                way.append(B)
                B = B.ring() if _is_fraction_field(B) else None if type(B).__name__ == "_SymbolicRing" else B.base_ring()
                if B is None:
                    break
            if B is None or K._laurent and not B._laurent or _with_symbols(K._base) is None:
                way = False
            else:
                way = [B, *reversed(way)] if K is R else None
        known["symbols"] = way
    way = known["symbols"]
    if way is False:
        raise TypeError("%r and %r have no common ring" % (R, S))
    if way:
        T = way[0]
        g = f._over(T._base, laurent=T._laurent)
        f = Series(T, g._v, g._c, g._prec)
        for T in way[1:]:
            f = Series(T, 0, [f], None) if type(T) is SeriesRing_ else T(f)
    return f


def _stays(f, o, Q, op):
    """Whether o, of the ring or type Q, leaves the series f in its ring for the operation op, whatever the value
    of o: an integer, an element of the coefficients, a series, or a rational number where target() says so."""
    import _sage_common_ring
    from _sage_series_coerce import Undecided, equal, target
    R = f._R
    if Q is R:
        return True
    if _symbolic_base(R._base) or _sage_common_ring.ours(f, o, op) is not None:
        return False
    if _relative_residue_pair(R._base, o):
        return False
    if type(o) is not int and type(o) is not Series and Q is not R._base:
        try:
            if type(o).__name__ != "Rational" or target(R, o) is None:
                return False
        except Undecided:
            return False
    if type(o) is Series and o._R._name != R._name:
        return False
    if op == "==" and type(o) is Series and (_is_extension(R._base) or _is_extension(o._R._base)):
        return False  # (__eq__ has rules of its own there)
    try:
        if f._residue_target(o, op) is not None or f._lift_base(o, op) is not f:
            return False
        return op != "==" or equal(f, o) is None
    except (TypeError, NotImplementedError):
        return False  # (no common ring: == is False there)


def _relative_residue_pair(B, x):
    # rewritten from public sources: Sage 10.10 printed answers
    if isinstance(x, (int, _F)):
        return False
    nf = _parents._modules.get("_sage_nf")
    if nf is None:
        return False
    if nf._is_tower_field(B):
        return nf._residue_operand(x)
    if _residues(B):
        if nf._is_tower_element(x):
            return True
        if _parents._is_a(x, _parents._OF_POLYNOMIALS) or isinstance(x, Series):
            return nf._is_tower_field(x.parent().base_ring())
    return False


def _beside_vector(name, f):
    """The method f of a series beside a vector, whose entries are no
    coefficients (t*vector([1, 2]) was t + 2*t^2): the vector's own
    arithmetic, or that of its entries in a finite or a number field.

    EXAMPLES::

        sage: t = PowerSeriesRing(GF(5), 't').gen()
        sage: t*vector([1, 2]), vector(GF(5), [1, 2])*t, t == vector([0, 1])
        ((t, 2*t), (t, 2*t), False)
    """
    reflected = name in ("__radd__", "__rsub__", "__rmul__", "__rtruediv__")
    op = {"add": "+", "sub": "-", "mul": "*", "truediv": "/", "eq": "==", "ne": "=="}[name.strip("_")[1 if reflected else 0:]]
    within = Series.__dict__[_WITHIN[name]] if name in _WITHIN else None
    asked = "r/" if reflected and op == "/" else op

    def g(self, o):
        R, c = self._R, o
        o = _gaussian_number(R, o)
        if o is not c and _refuses_gaussian(R, o, asked):
            raise self._refusal(o, op, reflected)
        t = type(o)
        if op in "+-" and isinstance(o, _F) and _no_fraction(R, t):
            raise TypeError("unsupported operand parent(s) for %s: '%r' and '%s'" % (op, R, t.__name__))
        # (most operations: with a number, a coefficient or a series that leaves self in its ring)
        Q = o._R if t is Series else t if t is int or t.__name__ == "Rational" else o.parent() if t.__name__ in _PLAIN else None
        known = None
        if Q is not None:
            e = _FACTS.get((id(R), id(Q)))
            known = _facts(R, Q) if e is None else e[2]
            if known.get(name):
                try:
                    r = within(self, o) if within else f(self, o)
                    return not r if name == "__ne__" else r
                except TypeError:
                    pass  # (below, for the text with the operands that were written)
        if t is Series and Q._name != R._name:
            try:
                a, b = _among_symbols(self, Q), _among_symbols(o, R)
            except TypeError:
                if op == "==":
                    return name == "__ne__"
                raise TypeError("%s for %s: '%r' and '%r'" % (_REFUSED, op, *((Q, R) if reflected else (R, Q)))) from None
            if a is not self or b is not o:
                return getattr(a, name)(b)
        kind = t.__name__
        if _relative_residue_pair(self._R._base, o):
            if name in ("__eq__", "__ne__"):
                return name == "__ne__"
            raise TypeError("residues and a relative number field have no common coefficient ring")
        if kind in ("Vector", "FFVector") and name in ("__mul__", "__rmul__"):
            return _series_multiple(o, self, name == "__mul__")
        if kind in ("Vector", "SeriesVector", "FFVector"):
            return NotImplemented
        if t is not Series and (_polynomial(o) or kind == "_TowerPolynomial"):
            D = _dense_beside(R, o.parent())
            if D is not R:
                if name == "__truediv__" and not _integral_domain(_numbers_under(o.parent())):
                    raise TypeError("self must be an integral domain")
                if asked == "r/" and _numbers_under(R) is _sa().QQ and _finite(_numbers_under(o.parent())):
                    raise self._refusal(o, op, reflected)
                try:
                    return getattr(self._over(D._base)._lift_base(o, asked), name)(o)
                except TypeError:
                    if op != "/":
                        raise  # (for a quotient the rings that were written tell the error)
            if op != "/" and _is_coefficient(o.parent(), R._base):
                # (x of QQ['x'] beside a series over RR['x'])
                try:
                    c = R(o) if _series_base(R._base) else R._base(o)
                except (TypeError, ValueError, NotImplementedError):
                    pass  # (by the rules for the common ring)
                else:
                    return getattr(self, name)(c)
        if t is not Series and Q is not int:
            zero = _residue_beside_symbols(R, o, op)
            if zero:
                return getattr(self, name)(0)
            if zero is False:
                if op == "==":
                    return name == "__ne__"
                raise TypeError("unsupported operand parent(s) for %s: '%r' and '%r'" % (op, *((o.parent(), R) if reflected else (R, o.parent()))))
            import _sage_common_ring
            from _sage_common_ring import beside_symbols, value_beside_symbols
            if beside_symbols(R, o):
                return getattr(self, name)(value_beside_symbols(R, o))
            if op != "==" and R._laurent and _series_base(R._base) and kind in ("_TowerPolynomial", "FractionFieldElement"):
                from _sage_series_coerce import other_order
                pair = other_order(*((o, self, o.parent(), R) if reflected else (self, o, R, o.parent())))
                if pair is not None:
                    return _sage_common_ring._apart(op, *pair)
        if (op == "==" or not reflected) and t is not Series and _defers(self, o):
            if op != "==":
                return NotImplemented
            r = o.__eq__(self)
            return r if r is NotImplemented or name == "__eq__" else not r
        if kind in ("FractionFieldElement", "MFraction", "NumberFieldElement") and _padic_extension(_numbers_under(R)):
            from _sage_series_coerce import beside_padic_extension
            # (a number field has no map into the extensions of Qp)
            pair = beside_padic_extension(self, o, asked) if kind != "NumberFieldElement" else None
            if pair is None:
                if op == "==":
                    same = False
                    if kind == "MFraction" and not R._laurent:  # (1/(1 + z) in QQ(z, w))
                        n, d = o.numerator(), o.denominator()
                        if {str(v) for v in n.variables() + d.variables()} <= {R._name}:
                            try:
                                same = self*R(d) == R(n)
                            except (TypeError, ValueError, ArithmeticError):
                                pass
                    return same is (name == "__eq__")
                raise self._refusal(o, op, reflected)
            if asked == "/" and o != 0:
                return pair[0]*pair[1]  # (the second is 1/o)
            if asked == "r/" and self == 0:
                raise ZeroDivisionError("division by a series that is not distinguishable from 0")
            return getattr(pair[0], name)(pair[1])
        # fractions of polynomials beside a series, or in its coefficients: the common ring decides
        import _sage_common_ring
        if name == "__truediv__" and (_polynomial(o) or kind == "_TowerPolynomial") and not _integral_domain(_numbers_under(o.parent())):
            # (as Sage: a division by a polynomial, a constant one too, is one in its ring's fraction field)
            raise TypeError("self must be an integral domain")
        if known is None:
            P = _sage_common_ring.ours(self, o, asked)
        else:
            if ("ours", asked) not in known:
                known["ours", asked] = _sage_common_ring.ours(self, o, asked)
            P = known["ours", asked]
        if P is None:
            try:
                r = f(self, o)
            except TypeError as e:
                Q = None if op == "==" else _sage_common_ring._parent(o)
                if Q is None or not str(e).startswith(_REFUSED):
                    raise
                refusal = _refused(op, *((Q, R) if reflected else (R, Q)), str(e))
            except NotImplementedError:
                d = self if reflected else o
                if op == "/" and type(d) is Series and not d._c and d._prec is None and _symbolic_base(d._R._base):
                    raise ZeroDivisionError("division by zero")  # (1/0, 1 with an interval, which is no symbol here)
                raise
            else:
                if known is not None and name not in known:
                    known[name] = r is not NotImplemented and (_stays(self, o, Q, op) if within else Q is R or Q is int)
                return r
            raise refusal
        try:
            r = _sage_common_ring.operate(op, *((o, self, P, R) if reflected else (self, o, R, P)))
        except NotImplementedError:
            # (x == a/b with a, b in QQ[x, y]: no common ring here, but their numerators compare)
            r = self._several_variables(o, _parents._op.eq) if op == "==" and kind == "MFraction" else NotImplemented
            if r is NotImplemented:
                if op != "==" or kind != "MFraction" or not R._laurent:
                    raise
                r = False  # (Laurent series and fractions in several variables have no common parent, as Sage)
        return not r if name == "__ne__" else r
    def equal(self, o):
        o = _gaussian_number(self._R, o)
        from _sage_series_coerce import _rational, _under, beside_intervals, over_series_polynomials, rests_on_rounding, same_by_names
        if (type(o).__name__ == "NumberFieldElement" and self._prec is not None and self._prec <= 0 and _numbers_under(self._R) in (_sa().QQ, _sa().ZZ)
                and _rational(o) is None and any(type(T).__name__ == "_FractionField" for T in _under(self._R._base))):
            return name == "__ne__"  # (Frac(QQ['t']) and a number field have no common ring: 2*I is not O(q^0) there)
        if type(o) is Series and o._R is not self._R:
            r = beside_intervals(self, o, True)
            if r is not None:
                return r is (name == "__eq__")
        try:
            r = g(self, o)
            if r is not (name == "__ne__") or not _poly_elt(o) or not over_series_polynomials(self._R._base):
                import _sage_common_ring
                if type(o) is Series and r is (name == "__eq__") and _sage_common_ring.by_numbers(self._R, o._R) == "apart":
                    return not r  # (O(x^3) over GF(5) and over QQ)
                if (r is (name == "__eq__") and type(o).__name__ == "FractionFieldElement" and _names(o.parent()._R) == (self._R._name,)
                        and _exact_ring(self._R._base) and _exact_ring(o.parent()._R.base_ring())):
                    # (f = n/d where f d = n: in the common ring the series of n/d is cut off)
                    return (self * o.denominator() == o.numerator()) is (name == "__eq__")
                return r
        except (NotImplementedError, TypeError) as e:
            if type(o).__name__ == "RealIntervalElement" or type(e) is NotImplementedError and rests_on_rounding(self, o):
                raise  # (1.0 as a symbol beside an interval that may contain it: neither equal nor unequal)
            r = beside_intervals(self, o, False) if type(o) is Series else None
            if r is not None:
                return r is (name == "__eq__")
        # (== is False where no common ring is found, and doesn't raise; what is the same by the names is equal)
        return same_by_names(self, o) is (name == "__eq__")

    h = equal if op == "==" else g
    h.__name__, h.__doc__, h.__wrapped__ = f.__name__, f.__doc__, f
    return h


for _k in ("__add__", "__radd__", "__sub__", "__rsub__", "__mul__", "__rmul__", "__truediv__", "__rtruediv__", "__eq__", "__ne__"):
    if _k in Series.__dict__:
        setattr(Series, _k, _beside_vector(_k, Series.__dict__[_k]))


def _point_base(x):
    """The ring of coefficients of the point x of a series: a series', a polynomial's, a number's own
    ring; None for anything else."""
    if isinstance(x, Series):
        return x._R._base
    if isinstance(x, int) and not isinstance(x, bool):
        return _sa().ZZ
    if isinstance(x, _F):
        return _sa().QQ
    if _poly_elt(x):
        return x.parent().base_ring()
    P = x.parent() if hasattr(x, "parent") else None
    return P if P is not None and (_residues(P) or _number_field(P)) else None


def _minp(a, b):
    if a is None:
        return b
    if b is None:
        return a
    return min(a, b)


def _out(c):
    if isinstance(c, _F) or type(c).__name__ == "Rational":
        from _sage_poly import _norm
        return _norm(c)
    return c


def _mono(name, e):
    return name if e == 1 else "%s^%d" % (name, e)


def _term(c, e, name, laurent=False):
    """(negative, text) of the term c*x^e."""
    if type(c).__name__ in _PADIC:
        # (Sage: a p-adic coefficient is not atomic: it is parenthesized
        # whenever it shows a + or a -, as (O(5^-1))*T, and so is the
        # constant term of a Laurent series then)
        s = repr(c)
        compound = "+" in s or "-" in s
        if e == 0 and not (laurent and compound):
            return False, s
        if compound:
            s = "(" + s + ")"
        return False, s if e == 0 else s + "*" + _mono(name, e)
    full = repr(_out(c))
    neg = full.startswith("-")
    s = full[1:] if neg else full
    compound = "+" in s or "-" in s if isinstance(c, Series) else " + " in s or " - " in s or "(-" in s
    if e == 0 and not (laurent and compound):
        # (Sage parenthesizes no constant term of a power series, 5 + O(5^4)
        # + O(5)*T, but a compound one of a Laurent series: t^-1 + (a + 1))
        return neg, s
    if compound:
        # the whole coefficient, sign included: (-a - 1)*s, not -(a - 1)*s
        s, neg = "(" + full + ")", False
        return neg, s if e == 0 else s + "*" + _mono(name, e)
    m = _mono(name, e)
    if s == "1":
        return neg, m
    return neg, s + "*" + m


def O(x):
    """The big-oh term O(x^n), for x^n a power of a series variable.

    EXAMPLES::

        sage: R.<t> = QQ[[]]; O(t^3), t + O(t^3)
        (O(t^3), t + O(t^3))
    """
    if isinstance(x, Series):
        # (any series, as Sage's: O(f) is O(x^deg f) for a power series, O(x^val f) for a Laurent
        # series; it was refused unless f was a monomial)
        if x._R._laurent:
            return x._R(0).add_bigoh(x.valuation())
        return x._R(0).add_bigoh(x.degree())
    if hasattr(x, "degree") and hasattr(x, "list") and hasattr(x, "parent"):
        R = x.parent()
        S = PowerSeriesRing(R.base_ring(), R.variable_name())
        return Series(S, 0, [], int(x.degree()))
    if type(x).__name__ == "EisensteinExtensionElement":
        # O(alpha^n): an inexact zero of the extension
        return x.parent()(0).add_bigoh(x.valuation())
    if isinstance(x, (int, _F)) and not isinstance(x, bool):
        # O(p^n): an inexact zero of Zp(p) (Qp(p) for n < 0)
        from _sage_padic import _bigoh
        return _bigoh(x)
    raise NotImplementedError("O(%r)" % (x,))
