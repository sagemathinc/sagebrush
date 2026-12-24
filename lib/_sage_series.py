"""Power series and Laurent series in one variable, as in Sage:
R.<t> = PowerSeriesRing(QQ), QQ[['t']], LaurentSeriesRing(GF(7), 'T'),
f = t + 3*t^2 + O(t^4); arithmetic with Sage's precision rules, inverses
(Laurent series when the valuation is positive), exp, log, sqrt,
derivatives, integrals and reversion; printed as Sage prints them.

A series is x^v (c_0 + c_1 x + ...) + O(x^prec), stored as the valuation v,
the coefficients c_i (c_0 nonzero) and the absolute precision prec (None for
an exact element, a polynomial)."""

from fractions import Fraction as _F


def _sa():
    import sage_all
    return sage_all


_RINGS = {}


def _series_ring_from_list(base, names):
    """K[['x']]: the power series ring in x, each name checked as Sage checks
    it (an entry 'x,y' is two names); several names (K[['x', 'y']], K[['x,y']])
    are a multivariate power series ring, not here yet."""
    import _sage_poly
    flat = []
    for t in names:
        flat += [u.strip() for u in str(t).split(",")] if "," in str(t) else [str(t)]
    if not flat:
        raise TypeError("power series rings must have at least one variable")
    names = _sage_poly.ring_names(flat)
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


from _parents import ParentMethods as _ParentMethods  # Sage's generic parent methods (defaults)
def _characteristic(k):
    # (SR and RIF have no such method)
    return k.characteristic() if hasattr(k, "characteristic") else 0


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
            # stay in Zp: a quotient of negative valuation is no coefficient (Sage's refusal)
            b = self._base(b)
            if b.valuation() == 0:
                return a * b.inverse_of_unit()
            q = self._base.fraction_field()(a) / b
            if q.valuation() < 0:
                raise ValueError("negative valuation")
            return self._base(q)
        if type(b).__name__ == "PolynomialInexact" and b.degree() == 0:
            # (a number of the base RR['a']: a coefficient over it times the number's
            # inverse, as Sage's series over RR['a'] divided by RR(1.5))
            return a / b[0]
        return a / b

    def __repr__(self):
        return "%s%s Series Ring in %s over %r" % ("Sparse " if self._sparse else "", "Laurent" if self._laurent else "Power", self._name, self._base)

    def _latex_(self):
        return "%s[[%s]]" % (getattr(self._base, "_latex_", lambda: repr(self._base))(), self._name)

    def __eq__(self, o):
        return isinstance(o, SeriesRing_) and (o._base, o._name, o._laurent, o._sparse) == (self._base, self._name, self._laurent, self._sparse)

    def __hash__(self):
        return hash((repr(self._base), self._name, self._laurent, self._sparse))

    def base_ring(self):
        """The ring of coefficients.

        EXAMPLES::

            sage: QQ[['x']].base_ring()
            Rational Field
        """
        return self._base

    def change_ring(self, R):
        """The series ring over R in the same variable, with the same default precision.

        EXAMPLES::

            sage: PowerSeriesRing(QQ, 't').change_ring(GF(7)), LaurentSeriesRing(QQ, 't', default_prec=7).change_ring(RR).default_prec()
            (Power Series Ring in t over Finite Field of size 7, 7)
        """
        if not callable(R) or isinstance(R, type) or hasattr(R, "parent"):  # (an element or a type)
            raise TypeError("base_ring must be a commutative ring")
        return (LaurentSeriesRing if self._laurent else PowerSeriesRing)(
            R, self._name, default_prec=self._dp, sparse=self._sparse)

    def base_extend(self, R):
        """The series ring over R, a ring the coefficients coerce into.

        EXAMPLES::

            sage: PowerSeriesRing(QQ, 't').base_extend(RR)
            Power Series Ring in t over Real Field with 53 bits of precision
            sage: PowerSeriesRing(QQ, 't').base_extend(ZZ)
            Traceback (most recent call last):
            ...
            TypeError: no base extension defined
        """
        if R is not self._base and not (hasattr(R, "has_coerce_map_from") and R.has_coerce_map_from(self._base)):
            raise TypeError("no base extension defined")
        return self.change_ring(R)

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
        return self._laurent and self._base.is_field()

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
        return self._base.characteristic()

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

        A symbolic expression converts by the ring's own variable, but one with a variable in it
        doesn't mix with a series; a symbolic constant does (Sage refuses that)::

            sage: S.<q> = QQ[[]]; S(SR.var('q')^2 + 1), q == SR.var('q'), q == SR.var('v')
            (1 + q^2, False, False)
            sage: q + SR(3)  # sagebrush only
            3 + q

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
            r = self._element(x, None)
            n = int(n)
            if n:
                r = Series(self, r._v + n, r._c, r._prec + n if r._prec is not None else None)
            return r.add_bigoh(prec) if prec is not None else r
        prec = _power_args(*args, **kwds)
        return self._element(x, prec)

    def _element(self, x, prec):
        """x converted, to precision prec."""
        if isinstance(x, Series):
            if x._R is self:
                r = x
            else:
                if not self._laurent and x._v < 0:
                    raise TypeError("self is not a power series")
                r = Series(self, x._v, [self._base(c) for c in x._c], x._prec)
            return r.add_bigoh(prec) if prec is not None else r
        if isinstance(x, (list, tuple)):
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
        if self._var_poly(x):
            r = Series(self, 0, [self._coefficient(c) for c in x.list()], None)
            return r.add_bigoh(prec) if prec is not None else r
        if type(x).__name__ == "FractionFieldElement":
            num, den = self(x.numerator()), self(x.denominator())
            r = num / den
            return r.add_bigoh(prec) if prec is not None else r
        c = self._base(x)
        r = Series(self, 0, [c], None)
        return r.add_bigoh(prec) if prec is not None else r

    def _coefficient(self, c):
        """c in the base; an element of GF(p) that the base does not take, by its integer lift
        (Sage's S(GF(5)['x'].gen()) over K['x'] is the series x)."""
        if _is_symbolic(c):
            from _sage_series_coerce import from_symbolic
            return from_symbolic(c, self._base)
        try:
            return self._base(c)
        except (TypeError, ValueError):
            if type(c).__name__ == "IntegerMod_int" and hasattr(c, "lift"):
                return self._base(c.lift())
            raise

    def _var_poly(self, x):
        """Whether x is a polynomial in the series variable that is not an element of the base
        (nor of a ring that coerces into it): it converts by its coefficients, not as a scalar."""
        if _poly_elt(x):
            # (a polynomial that does not coerce into the base gives its coefficients, whatever its
            # variable: Sage's S(QQ['y'].gen()) over K['x'] is the series x)
            return not _coerces_into(x, self._base)
        return (hasattr(x, "list") and hasattr(x, "degree") and hasattr(x, "parent") and not isinstance(x, (int, _F))
                and not _coerces_into(x, self._base) and _variable_of(x) in (None, self._name))

    def __contains__(self, x):
        if _foreign_symbol(x, self._base):
            return False  # (a symbolic q converts, but is not equal to the series q)
        try:
            self(x)
            return True
        except (TypeError, ValueError):
            return False


def _is_symbolic(o):
    """Whether o is a symbolic expression, a truncated symbolic series included."""
    return type(o).__name__ in ("Expression", "_SeriesExpr")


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
    """Whether x's parent is B or a polynomial ring that coerces into B (the same variables,
    over a ring that coerces into B's: ZZ['x'] into QQ['x'] or GF(5)['x'], not QQ['x'] into
    ZZ['x'])."""
    try:
        P = x.parent()
    except Exception:
        return False
    if P is B or P == B:
        return True
    try:
        # (its variables among B's: QQ['y'] into QQ['x,y'])
        if not set(_names(P)) <= set(_names(B)):
            return False
        k, K = P.base_ring(), B.base_ring()
    except Exception:
        return False
    return _coef_coerces(k, K)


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


def _inexact_meet(K, o):
    """The real or complex field where the number field K and the inexact number o meet: that of a*o for a
    generator a of K, which is refused so far (and is a TypeError when K has no embedding, as Sage).

    EXAMPLES::

        sage: QuadraticField(2)[['x']].gen() * RDF(0.1)  # sagebrush only (Sage: over RDF)
        Traceback (most recent call last):
        ...
        NotImplementedError: arithmetic with Number Field in a with defining polynomial x^2 - 2 with a = 1.414213562373095? and Real Double Field is not available in sagebrush yet
    """
    return _inexact_parent(K.gen() * (_sa().RDF(o) if isinstance(o, float) else o)) or K


def _names(R):
    """A ring's variable names as a tuple."""
    return tuple(R.variable_names()) if hasattr(R, "variable_names") else (R.variable_name(),)


def _foreign_nf(o, B):
    """Whether o is an element of a number field that doesn't coerce into the
    base B (_foreign_field)."""
    return type(o).__name__ == "NumberFieldElement" and _foreign_field(o.parent(), B)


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


def _embedding_missing(f, g):
    """Whether f and g, one a series over a number field and the other over RR, CC, AA or QQbar (or
    a number or polynomial there), meet only through the field's embedding."""
    P = g._R if isinstance(g, Series) else g.parent() if hasattr(g, "parent") else type(g)
    ks = {_kind(f._R._base), "float" if P in (float, complex) or type(P).__name__ in _MODEL_FLOATS else
          _kind(P._base if isinstance(g, Series) else P.base_ring() if _poly_parent(P) else P)}
    return ks in ({"nf", "float"}, {"nf", "alg"})


def _number_field(K):
    """Whether K is a number field (QuadraticField(2), CyclotomicField(3) ...)."""
    return type(K).__name__.startswith("NumberField")


def _coef_coerces(k, K):
    """Whether the coefficient ring k coerces into K: the same ring, ZZ into any, QQ into a
    number field (QQ['x'] into K['x']). The one rule both _coerces_into and _coef_pushout use."""
    return k is K or k == K or k is _sa().ZZ or (k is _sa().QQ and _number_field(K))


_MODEL_FLOATS = ("_RealField", "RealField_", "RealDoubleField_", "ComplexField_", "ComplexDoubleField_")


def _kind(B):
    """Which family of coefficient rings B belongs to, for _maps and _common_base; None for one
    they don't know (its elements convert as the ring itself decides)."""
    sa = _sa()
    if B is sa.ZZ:
        return "Z"
    if B is sa.QQ:
        return "Q"
    n = type(B).__name__
    if n == "IntegerModRing_":
        return "mod"
    if n == "FiniteField_ext":
        return "gf"
    if n in _MODEL_FLOATS:
        return "float"
    if n in ("_AlgebraicField", "_AlgebraicRealField"):
        return "alg"
    if _number_field(B):
        return "nf"
    if _is_padic(B):
        return "padic"
    return "poly" if _poly_base(B) else None


def _maps(k, S):
    """Whether the coefficient ring k coerces into S, both of known kinds (_kind)."""
    if k is S or k == S:
        return True
    a, b = _kind(k), _kind(S)
    if a == "Z":
        return True
    if b == "poly":
        if a == "poly":
            return set(_names(k)) <= set(_names(S)) and _maps(k.base_ring(), S.base_ring())
        return _maps(k, S.base_ring())
    if a == "Q":
        return b in ("float", "nf", "alg") or (b == "padic" and S._field)
    if a == "mod":
        # Z/n into Z/m and into a field of characteristic m, m dividing n (GF(p) is Z/p)
        return b in ("mod", "gf") and k.order() % S.characteristic() == 0
    if a == "padic":
        from _sage_padic import _coerces
        return b == "padic" and k.prime() == S.prime() and _coerces(k, S)
    if (a, b) in (("gf", "gf"), ("float", "float"), ("nf", "nf"), ("nf", "float"), ("nf", "alg"), ("alg", "alg"), ("alg", "float")):
        try:
            return bool(S.has_coerce_map_from(k))
        except NotImplementedError:
            return False
    return False


def _common_base(k, S):
    """The common ring of two coefficient rings of known kinds (Sage's pushout), None when there
    is none: two floating-point fields meet at the smaller precision (in RDF or CDF only when both
    are double fields), Z/m and Z/n in Z/gcd(m, n), two p-adic rings at the larger cap, QQ and Zp
    in Qp, a polynomial ring and a ring of numbers in the polynomials over their common ring."""
    a, b = _kind(k), _kind(S)
    if a == b == "float":
        sa = _sa()
        n = (type(k).__name__, type(S).__name__)
        cplx = any(t.startswith("Complex") for t in n)
        if all("Double" in t for t in n):
            return sa.CDF if cplx else sa.RDF
        prec = min(53 if "Double" in type(F).__name__ else F.precision() for F in (k, S))
        return sa.ComplexField(prec) if cplx else sa.RealField(prec)
    if _maps(S, k):
        return k
    if _maps(k, S):
        return S
    if (a, b) in (("nf", "float"), ("float", "nf"), ("alg", "float"), ("float", "alg")):
        # (nonreal numbers: QuadraticField(-1) or QQbar, and RR, in CC, as Sage)
        K, F = (S, k) if a == "float" else (k, S)
        C = _sa().CDF if type(F).__name__ == "RealDoubleField_" else _sa().ComplexField(F.precision())
        return C if _maps(K, C) else None
    if a == b == "mod":
        from math import gcd
        g = gcd(int(k.order()), int(S.order()))
        return _sa().Zmod(g) if g > 1 else None
    if a == b == "padic" and k.prime() == S.prime():
        from _sage_padic import _series_pushout
        return _series_pushout(k, S)
    if (a, b) == ("padic", "Q"):
        return k.fraction_field()
    if (a, b) == ("Q", "padic"):
        return S.fraction_field()
    if a == "poly" and b == "poly":
        if set(_names(S)) <= set(_names(k)):
            c = _common_base(k.base_ring(), S.base_ring())
            return None if c is None else k.change_ring(c)
        if set(_names(k)) <= set(_names(S)):
            c = _common_base(k.base_ring(), S.base_ring())
            return None if c is None else S.change_ring(c)
        return None
    if a == "poly":
        c = _common_base(k.base_ring(), S)
        return None if c is None else k.change_ring(c)
    if b == "poly":
        c = _common_base(k, S.base_ring())
        return None if c is None else S.change_ring(c)
    return None


def _into_base(k, S):
    """The common ring when a ring over k is to go into one over S: S if k coerces into it (a
    power series meeting a Laurent series, or substituted into: f(g)), else _common_base."""
    return S if _maps(k, S) else _common_base(k, S)


def _refuse(op, R, S):
    raise TypeError("unsupported operand parent(s) for %s: '%r' and '%r'" % ((op, R, S) if op != "r/" else ("/", S, R)))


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
    if k is sa.QQ and getattr(S, "is_prime_field", lambda: False)():
        return S
    if _kind(k) and _kind(S):
        return _common_base(k, S)
    return None


def _variable_of(x):
    """The variable name of x's parent (a polynomial ring's, or its fraction field's), else None."""
    try:
        P = x.parent()
        W = _names(P.ring() if type(x).__name__ == "FractionFieldElement" else P)
    except Exception:
        return None
    return W[0] if len(W) == 1 else None


def _poly_parent(S):
    """Whether S is a polynomial ring over any base (RR['x'] and Qp(5)['x'] too, which
    _poly_base leaves out as bases of a series ring)."""
    return _poly_base(S) or type(S).__name__ in ("PolynomialRingInexact", "PolynomialRing_padic_")


def _is_padic(B):
    return type(B).__name__ in ("pAdicRingCappedRelative", "pAdicFieldCappedRelative")


def _finite_base(B):
    return type(B).__name__ in ("IntegerModRing_", "FiniteField_ext")


def _integral_domain(B):
    """Whether the coefficient ring B has no zero divisors (Zmod(n) has, for n not a prime, and
    polynomials over it)."""
    while _poly_base(B):
        B = B.base_ring()
    return type(B).__name__ != "IntegerModRing_" or bool(_sa().is_prime(B.characteristic()))


def _frac(B):
    """The fraction field of the base B (QQ for ZZ, Qp for Zp); B itself
    for a field."""
    sa = _sa()
    if B is sa.ZZ:
        return sa.QQ
    if _is_padic(B) and not B._field:
        return B.fraction_field()
    if _poly_base(B):
        # (a ring without one, as polynomials over a number field here: itself; its units
        # divide in it, and a non-unit is refused as before)
        return B.fraction_field() if hasattr(B, "fraction_field") and _is_domain(B.base_ring()) else B
    return B


def _coefficients(o):
    """The coefficient ring of a series, a polynomial or a fraction, or a number's own ring."""
    if isinstance(o, Series):
        return o._R._base
    P = _inexact_parent(o) or o.parent()
    if type(o).__name__ == "FractionFieldElement":
        P = P.ring()
    return P.base_ring() if _poly_parent(P) else P


def _other_char(k, B):
    """Whether the coefficients k have no map to B for their characteristic: QQ
    to GF(5), GF(5) to QQ or GF(7) (ZZ maps to every ring, Z/6 to GF(9);
    QQ meets the fractions of GF(5)[a], as it does GF(5)[a] itself)."""
    if k is _sa().ZZ or k is _sa().QQ and type(B).__name__ == "_FractionField":
        return False
    p, q = _characteristic(k), _characteristic(B)
    return p != q and (p == 0 or q == 0 or p % q != 0)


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
    """Whether the coefficient c is a unit of the base B."""
    if B is _sa().ZZ:
        return c == 1 or c == -1
    if _is_padic(B):
        return not c.is_zero() and (B._field or c.valuation() == 0)
    if _poly_base(B) or type(B).__name__.startswith(("PolynomialRing", "MPolynomialRing")):
        # (over an inexact field too: a + 1 in RR['a'] was taken for a unit, and the division never ended)
        return _poly_unit(c, B)
    if not _is_domain(B) and hasattr(c, "is_unit"):
        return bool(c.is_unit())  # (2 is no unit of Zmod(4))
    return not _is_zero(c)


def _exact_quo(x, c, B):
    """x / c in the base B when it lies there (over ZZ when c divides x,
    over Zp when v(x) >= v(c)), else None."""
    if B is _sa().ZZ:
        q, r = divmod(int(x), int(c))
        return _sa().Integer(q) if r == 0 else None
    if _is_padic(B):
        if x.valuation() < c.valuation():
            return None
        return B(x / c)
    if _poly_base(B):
        try:
            q, r = x.quo_rem(c)
        except Exception:
            return None
        return q if _is_zero(r) else None
    return x / c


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
    f = getattr(B, "is_integral_domain", None)
    return True if f is None else bool(f())


def _inexact(c):
    """Whether c is a p-adic coefficient of finite precision (O(p^k) too)."""
    return hasattr(c, "_x") and type(c).__name__ in ("pAdicCappedRelativeElement", "EisensteinExtensionElement") and not c._x.is_exact_zero()


def _is_zero(c):
    # (a p-adic coefficient O(p^n) is kept, as Sage prints it: O(5)*T)
    if hasattr(c, "_x") and type(c).__name__ in ("pAdicCappedRelativeElement", "EisensteinExtensionElement"):
        return c._x.is_exact_zero()
    try:
        return not c
    except Exception:
        return c == 0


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
    """

    # (an element of a ring: iterable, as Sage's, but an entry, never a matrix or vector row)
    _sb_ring_element = True
    __slots__ = ("_R", "_v", "_c", "_prec")

    def __init__(self, R, v, c, prec):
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
        while c and _is_zero(c[-1]):
            c.pop()
        if not c:
            v = prec if prec is not None else 0
        self._R, self._v, self._c, self._prec = R, v, c, prec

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
        return _sa().Integer(self._prec - self._v)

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
        """
        if not self._c:
            return _sa().infinity if self._R._laurent else self.prec()
        # (a leading coefficient that is zero to its precision, O(5^2), does not count: Sage's
        # R([O(5^2), 1]).valuation() is 1)
        k = next((i for i, c in enumerate(self._c) if bool(c)), None)
        if k is None:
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
        return Series(self._R, 0, self._c[k:], self._prec - v if self._prec is not None else None)

    def degree(self):
        """The largest exponent of a nonzero term.

        EXAMPLES::

            sage: R.<t> = QQ[[]]; (t + 3*t^4 + O(t^6)).degree()
            4
        """
        if not self._c:
            return _sa().Integer(-1)
        return _sa().Integer(self._v + len(self._c) - 1)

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
        return (L + [_out(self._R._zero())] * n)[:n]

    def coefficients(self):
        """The nonzero coefficients.

        EXAMPLES::

            sage: R.<t> = QQ[[]]; (t + 17/2*t^2 + 15/4*t^4 + O(t^6)).coefficients()
            [1, 17/2, 15/4]
        """
        return [_out(c) for c in self._c if not _is_zero(c)]

    def exponents(self):
        """The exponents of the nonzero terms.

        EXAMPLES::

            sage: R.<t> = QQ[[]]; (t + 2*t^3 + O(t^5)).exponents()
            [1, 3]
        """
        return [self._v + i for i, c in enumerate(self._c) if not _is_zero(c)]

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
        """
        if isinstance(n, slice):
            return self._slice(n)
        if not isinstance(n, int) and type(n).__name__ != "Integer" and not (type(n).__name__ == "Rational" and n.denominator() == 1):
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
        return Series(self._R, self._v, self._c[:k], self._prec)

    def shift(self, n):
        """self times x^n (for a power series, the terms that stay at a nonnegative exponent).

        EXAMPLES::

            sage: R.<t> = QQ[[]]; t.shift(1), (t + O(t^3)).shift(-1), t.shift(-2)
            (t^2, 1 + O(t^2), 0)
        """
        n = int(n)
        p = None if self._prec is None else self._prec + n
        if self._R._laurent:
            return Series(self._R, self._v + n, self._c, p)
        v, c = self._v + n, self._c
        if v < 0:
            c, v = c[-v:], 0
        return Series(self._R, v, c, None if p is None else max(p, 0))

    def _zero_coef(self):
        z = _out(self._R._zero())
        if self._R._base is _sa().QQ:
            from _sage_poly import _qq_coeff
            return _qq_coeff(z)
        return z

    def _coef(self, n):
        # the coefficient of x^n, 0 past the known ones (for the code here)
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
        # (over ZZ['a'] the constant term is a polynomial: int() of it raised TypeError)
        return bool(c) if B.is_field() else _is_unit(B(c), B)

    # ---- printing
    def __repr__(self):
        name = self._R._name
        parts = []
        # a series whose coefficients are all 0 to their precision shows
        # only its O() (Sage: O(T^3), not O(3^2) + O(3)*T + O(T^3))
        cs = [] if self.is_zero() else self._c
        for i, c in enumerate(cs):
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
        name = self._R._name
        lau = self._R._laurent
        terms = []
        e = self._v - 1
        for c in ([] if self.is_zero() else self._c):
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
        if isinstance(o, Series):
            if o._R is self._R:
                return o
            if o._R == self._R:
                # the same ring but another default precision: self's (Sage)
                return Series(self._R, o._v, o._c, o._prec)
            if o._R._laurent and not self._R._laurent and o._R._base == self._R._base:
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
            if _kind(o._R._base) == "nf" and _kind(self._R._base) in ("float", "alg"):
                return o._over(self._R._base, laurent=self._R._laurent)
            return self._R(o)
        f = self._nf_series(o)
        if f is not None:
            return f._over(self._R._base, laurent=self._R._laurent)
        if type(o).__name__ == "NumberFieldElement" and o.parent() is not self._R._base:
            from _sage_series_coerce import convert, embeds
            if embeds(self._R._base):
                return self._R(convert(o, self._R._base))
        if _foreign_nf(o, self._R._base) or _foreign_nf_ring(o, self._R._base) or self._unrelated(o) or _foreign_symbol(o, self._R._base):
            return None
        if type(self._R._base).__name__ == "PolynomialRingInexact" and _polynomial(o) and _names(o.parent()) == _names(self._R._base):
            # (the a of QQ['a'] is a coefficient over RR['a']: it was read as the series variable)
            o = self._R._base(o)
        try:
            # (a polynomial is a symbolic constant for a series over SR)
            return self._R(_sa().SR(o) if self._R._base is _sa().SR and _poly_elt(o) else o)
        except (TypeError, ValueError, ArithmeticError):
            return None

    def _unrelated(self, o):
        """Whether o has no canonical map into this ring, though the ring may
        convert it: a sequence or a matrix (the ring reads a list as
        coefficients), or a polynomial in other
        variables than the series' and its base's (the ring renames them).

        EXAMPLES::

            sage: R.<t> = ZZ[[]]; t * vector(ZZ, [2, 3])
            (2*t, 3*t)
            sage: t == QQ['u'].gen(), t == [0, 1], t == ZZ['t'].gen()
            (False, False, True)
        """
        B = self._R._base
        if type(o).__name__ in ("IntegerMod_int", "IntegerMod", "FiniteFieldElement"):
            # (GF(7) has no map to GF(5), nor to a ring of characteristic 0 but ZZ's own quotient)
            q = _characteristic(B)
            return B is not _sa().SR and (q == 0 or o.parent().characteristic() % q != 0)
        if isinstance(o, (list, tuple, dict, str)) or type(o).__name__ in ("Matrix", "FFVector") or getattr(o, "_is_ffmatrix", False):
            return True
        if type(o).__name__ == "FractionFieldElement" and o.parent() != B:
            # (a fraction in the series variable expands; one in another
            # variable has no map: R(o) composes, renaming the variable)
            P = o.parent()
            return _names(P.ring()) != (self._R._name,) or _other_char(P.base_ring(), B)
        if B is _sa().SR or not _poly_elt(o) or _poly_base(B) or (_coerces_into(o, B) and not _number_field(B)):
            return False
        P = o.parent()
        if type(B).__name__ == "PolynomialRingInexact" and _names(P) == _names(B):
            return False
        if _names(P) != (self._R._name,):
            return True
        # (in the series variable: GF(5)[t] has no map to QQ[[t]], nor QQ[t]
        # to GF(5)[[t]], while ZZ[t] maps to both)
        return _other_char(P.base_ring(), B)

    def _lift_base(self, o, op=None):
        """self, moved to the common parent Sage uses with o when that
        differs, else self: the series ring over _target_base(o), and a
        Laurent series ring if either operand is one (QQ[[z]] meets a
        Laurent series over ZZ in QQ((z)), whichever comes first; the
        review's CORR-078-1)."""
        R = self._R
        if type(o) is int:
            return self
        t = self._common_target(o, op)
        base, laurent = (self._target_base(o, op), R._laurent) if t is None else t
        laurent = laurent or (isinstance(o, Series) and o._R._laurent)
        if type(o).__name__ == "FractionFieldElement" and _variable_of(o) == R._name:
            # (QQ[[x]] and the fraction field of QQ[x] meet in QQ((x)), as Sage)
            laurent = True
        if base is R._base and laurent == R._laurent:
            return self
        # the default precision as Sage: the other operand's parent when it
        # is the common one, the larger of the two when the common parent is
        # new (QQ[[z]], default 5, meets ZZ((z)), default 20, in QQ((z))
        # with 20), self's with a scalar (the review's CORR-6F0-1)
        dp = R._dp
        if isinstance(o, Series):
            S = o._R
            dp = S._dp if (base is S._base and laurent == S._laurent) else max(R._dp, S._dp)
        return self._over(base, laurent=laurent, dp=dp)

    def _common_target(self, o, op=None):
        """(base, laurent) of the common parent with a series over another ring, a polynomial, or a
        number of another field (_sage_series_coerce, which may raise a TypeError); None when
        _target_base decides."""
        B = self._R._base
        if isinstance(o, _F):
            rational = type(o).__name__ == "Rational"
            if _finite_base(B) and (rational or o.denominator != 1):
                # (1/2 converts to GF(7), but QQ does not coerce into it: as for GF(7)(3)*(1/2) and polynomials)
                raise TypeError("unsupported operand parent(s): '%r' and 'Rational Field'" % (self._R,))
            # (an element of QQ, integral or not, moves ZZ to QQ and Zp to Qp)
            return (_frac(B), self._R._laurent) if rational and (B is _sa().ZZ or _is_padic(B)) else None
        if isinstance(o, int) or (isinstance(o, Series) and o._R._base is B and o._R._laurent == self._R._laurent):
            return None
        if _is_symbolic(o) and not _symbolic_base(B):
            return None  # (a constant converts, an expression with a variable does not: _coerce)
        from _sage_series_coerce import Undecided, scalar_kind, target
        k = None if isinstance(o, Series) else scalar_kind(o, B)
        if k == "finite" and B is _sa().QQ and op in ("*", "/", "r/") and o.parent().is_field():
            return o.parent(), self._R._laurent  # (a product of QQ and GF(p) is in GF(p), but no sum, as Sage)
        if k is None and not (isinstance(o, Series) or _polynomial(o) or type(o).__name__ == "FractionFieldElement"):
            return None
        if _is_padic(B) and (k in ("padic", "nf") or isinstance(o, Series) and _is_padic(o._R._base)):
            return None
        if _kind(B) == "float" and _kind(_coefficients(o)) == "float":
            return None  # (two floating-point fields: _known_base has Sage's choice for each order)
        try:
            return target(self._R, o)
        except Undecided:
            return None
        except NotImplementedError:
            # (ZZ['a'][[x]] and Qp(5)(3) meet over Qp(5)['a'])
            if self._known_base(o, op) is None:
                raise
            return None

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
        T = self._known_base(o, op)
        if T is not None:
            return T
        if _is_padic(B):
            if isinstance(o, Series):
                P = o._R._base
            elif type(o).__name__ == "pAdicCappedRelativeElement":
                P = o.parent()
            else:
                return B
            if P is B or not _is_padic(P) or P.prime() != B.prime():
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
        if _number_field(B) and (I is not None or isinstance(o, float)):
            # (B(o) is the simplest fraction that rounds to o, an exact number)
            return _inexact_meet(B, o)
        if I is not None and _poly_base(B) and B.base_ring() in (_sa().ZZ, _sa().QQ):
            return B.change_ring(I)
        if _poly_base(B) and not isinstance(o, Series):
            return self._poly_target(o, op)
        if not isinstance(o, Series):
            if type(o).__name__ in ("IntegerMod_int", "IntegerMod", "FiniteFieldElement") and o.parent() != B:
                # (Z/6 and GF(3) meet in GF(3), as Sage)
                k = o.parent()
                q = _characteristic(B)
                if type(B).__name__ == "IntegerModRing_" and q % k.characteristic() == 0:
                    return k
            if self._unrelated(o) and B is not _sa().ZZ:
                return B
            # an integer mod n moves ZZ to ZZ/n, and a polynomial over a
            # finite field in the series variable ZZ to that field (Sage)
            if B is _sa().ZZ:
                k = None
                if type(o).__name__ in ("IntegerMod_int", "IntegerMod", "FiniteFieldElement"):
                    k = o.parent()
                elif _poly_elt(o) and _names(o.parent()) == (self._R._name,):
                    k = o.parent().base_ring()
                if k is not None and (k is _sa().QQ or k.characteristic() != 0):
                    return k
                if self._unrelated(o):
                    return B
        F = _frac(B)
        if F is B:
            return B
        if isinstance(o, Series):
            return F if o._R._base is F else B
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

    def _known_base(self, o, op=None):
        """The coefficient ring of self's parent with o when both coefficient rings are of known
        kinds (_kind), None when they are not (_target_base's other rules).  Two series: self's
        ring if o's coerces into it, or o's if self's does, else the common ring; a power series
        goes into a Laurent series's ring when it can.  A number, or a polynomial in the series
        variable: self's ring if it coerces into it, else the common ring; and QQ[[x]] is acted on
        by a finite field (* and /), as Sage: (1/2 + 5*x)*GF(5)(2) is 1.  No common ring, and a
        polynomial in another variable, are a TypeError: the operand is never converted into
        self's ring just because a conversion exists."""
        R = self._R
        B = R._base
        kind = _kind(B)
        if kind is None:
            return None
        if isinstance(o, Series):
            S = o._R._base
            if S is B:
                return B
            ks = _kind(S)
            if ks is None:
                return None
            if kind == ks == "nf":
                if not _maps(S, B) and not _maps(B, S):
                    _refuse(op, R, o._R)
                return B if _maps(S, B) else S
            if o._R._laurent != R._laurent:
                T = _into_base(B, S) if o._R._laurent else _into_base(S, B)
            else:
                T = B if _maps(S, B) else S if _maps(B, S) else _common_base(B, S)
            if T is None:
                _refuse(op, R, o._R)
            return T
        if o is None or isinstance(o, str):
            _refuse(op, R, type(o))
        if isinstance(o, int):
            return B
        if type(o) in (float, complex):
            S = _sa().RDF if type(o) is float else _sa().CDF
        elif isinstance(o, _F):
            S = _sa().QQ
        else:
            try:
                S = o.parent()
            except Exception:
                return None
        if type(o).__name__ == "Expression":
            if _symbolic_base(B) or _foreign_symbol(o, B):
                _refuse(op, R, S)
            # (a symbolic constant converts: 1/2 moves ZZ to QQ, and _coerce refuses pi over QQ)
            return _sa().QQ if B is _sa().ZZ and not _sa().QQ(o).is_integer() else B
        fraction = type(o).__name__ == "FractionFieldElement"
        if kind == "poly" and not (fraction and _variable_of(o) == R._name and R._name not in _names(B)):
            if _poly_parent(S) or S is B:
                return None
        elif fraction:
            if _variable_of(o) != R._name or (op == "==" and not _is_domain(B)):
                # (ZZ(x) has no map to Zmod(6)((x)))
                _refuse(op, R, S)
            S = S.base_ring()
        elif _poly_parent(S):
            W = _names(S)
            if W != (R._name,):
                if R._name == W[0] and not R._laurent:
                    raise NotImplementedError("a power series in %s with a polynomial in %s is not available in sagebrush yet" % (R._name, ", ".join(W)))
                _refuse(op, R, S)
            S = S.base_ring()
        ks = _kind(S)
        if ks is None:
            return None
        if kind == ks == "padic" and B.prime() == S.prime():
            # (a number never lowers the series's cap: Zp(5, 6)[[T]] and Qp(5, 3) in Qp(5, 6)[[T]])
            from _sage_padic import _series_pushout
            return _series_pushout(B, S)
        T = B if _maps(S, B) else _common_base(B, S)
        if T is None and op in ("*", "/") and hasattr(o, "parent") and not fraction and not _poly_parent(o.parent()) and (ks == "gf" or (ks == "mod" and S.is_field())):
            k = B.base_ring() if kind == "poly" else B
            if k is _sa().QQ:
                T = B.change_ring(S) if kind == "poly" else S
        if T is None:
            _refuse(op, R, o.parent() if hasattr(o, "parent") else type(o))
        return T

    def _poly_target(self, o, op=None):
        """The base of self's parent with o when the base B is a polynomial ring k[V], as Sage
        finds it: a polynomial over S in V (or in the series variable), or a number of S,
        moves the coefficients to the common ring of k and S. ZZ[x][[x]] with an element of
        QQ[x] is over QQ[x]; with 1/2 or GF(5)(2) over QQ[x] or GF(5)[x]; QQ[x][[x]] with
        GF(5)[x] over GF(5)[x]. A polynomial in another variable, and GF(p)[x][[x]] with QQ,
        are refused (TypeError)."""
        B = self._R._base
        sa = _sa()
        if _poly_elt(o) or (hasattr(o, "parent") and _poly_parent(o.parent())):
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
            S, poly, in_var = sa.QQ, False, False
        elif type(o).__name__ in ("IntegerMod_int", "NumberFieldElement") and hasattr(o, "parent"):
            S, poly, in_var = o.parent(), False, False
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
        qq_gf = k0 is sa.QQ and getattr(k, "is_prime_field", lambda: False)() and getattr(k, "characteristic", lambda: 0)() != 0
        if (qq_gf and op in ("+", "-")) or (in_var and (self._R._laurent or qq_gf)):
            raise TypeError("unsupported operand parent(s): '%r' and '%r'" % (self._R, S))
        if op == "/" and poly and not in_var:
            raise RuntimeError("no common parent of the coefficients for a division")
        return B.change_ring(k)

    def _over(self, base, laurent=None, dp=None):
        """self in the series ring over base (a Laurent series ring if asked;
        default precision dp, else self's)."""
        R = self._R
        lau = R._laurent if laurent is None else laurent
        S = (LaurentSeriesRing if lau else PowerSeriesRing)(base, R._name, R._dp if dp is None else dp)
        if _kind(R._base) == "nf" and _kind(base) in ("float", "alg"):
            if not S._laurent and self._v < 0:
                raise TypeError("self is not a power series")
            return Series(S, self._v, [_embedded(c, base) for c in self._c], self._prec)
        if _number_field(R._base) and base is not R._base:
            from _sage_series_coerce import converter, embeds
            if embeds(base):
                return Series(S, self._v, list(map(converter(R._base, base), self._c)), self._prec)
        return S(self)

    def _nf_series(self, o):
        """o, a number of a number field or a polynomial over one in the series variable, as a
        series over that field, when self's coefficients are in RR, CC, AA or QQbar and the field is
        embedded there; else None."""
        if _kind(self._R._base) not in ("float", "alg") or not hasattr(o, "parent"):
            return None
        K = P = o.parent()
        if type(o).__name__ != "NumberFieldElement":
            if not _poly_parent(P) or _names(P) != (self._R._name,):
                return None
            K = P.base_ring()
        if not _number_field(K) or not _maps(K, self._R._base):
            return None
        return PowerSeriesRing(K, self._R._name, self._R._dp)(o)

    def _ring_for(self, o, v):
        R = self._R
        if isinstance(o, Series) and o._R._laurent and not R._laurent:
            R = o._R
        if v < 0 and not R._laurent:
            R = R.laurent_series_ring()
        return R

    def __add__(self, o):
        self._check_var(o, "+")
        lifted = self._lift_base(o, "+")
        if lifted is not self:
            return lifted.__add__(o)
        o = self._coerce(o)
        if o is None:
            return NotImplemented
        p = _minp(self._prec, o._prec)
        v = min(self._v if self._c else (p if p is not None else 0), o._v if o._c else (p if p is not None else 0))
        n = max(self._v + len(self._c), o._v + len(o._c)) - v
        if p is not None:
            n = min(n, max(0, p - v))
        c = [self._R._zero()] * max(0, n)
        for i, x in enumerate(self._c):
            k = self._v + i - v
            if 0 <= k < len(c):
                c[k] = c[k] + x
        for i, x in enumerate(o._c):
            k = o._v + i - v
            if 0 <= k < len(c):
                c[k] = c[k] + x
        return Series(self._ring_for(o, v), v, c, p)

    def __radd__(self, o):
        return self.__add__(o)

    def __neg__(self):
        return Series(self._R, self._v, [-c for c in self._c], self._prec)

    def __sub__(self, o):
        self._check_var(o, "-")
        lifted = self._lift_base(o, "-")
        if lifted is not self:
            return lifted.__sub__(o)
        o = self._coerce(o)
        if o is None:
            return NotImplemented
        return self + (-o)

    def __rsub__(self, o):
        lifted = self._lift_base(o, "-")
        if lifted is not self:
            return lifted.__rsub__(o)
        o = self._coerce(o)
        if o is None:
            return NotImplemented
        return o + (-self)

    def __mul__(self, o):
        if type(o).__name__ in ("SeriesVector", "FractionVector"):
            return NotImplemented
        if type(o).__name__ == "FFVector" or type(o).__name__ == "Vector" and o.base_ring() is not _sa().SR:
            from _sage_vectors import times
            return times(self, o)
        o = _symbolic_factor(self._R, o)
        self._check_var(o, "*")
        lifted = self._lift_base(o, "*")
        if lifted is not self:
            return lifted.__mul__(o)
        # (a polynomial in the series variable is a series too: 0 of QQ['x'] is the exact zero)
        series = isinstance(o, Series) or self._R._var_poly(o)
        o = self._coerce(o)
        if o is None:
            return NotImplemented
        if (not self._c and self._prec is None) or (series and not o._c and o._prec is None):
            # (an exact zero series factor gives the exact zero, as Sage's: R(0)*(x + O(x^3)) is 0, not
            # O(x^3); a scalar 0 keeps the precision, 0*(x + O(x^3)) is O(x^3))
            return Series(self._ring_for(o, 0), 0, [], None)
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
                    c[i + j] = c[i + j] + x * y
        return Series(self._ring_for(o, v), v, c, p)

    def __rmul__(self, o):
        return self.__mul__(o)

    def _check_var(self, o, op):
        """Series in different variables do not meet (Sage refuses)."""
        if isinstance(o, Series) and o._R._name != self._R._name:
            raise TypeError("unsupported operand parent(s) for %s: '%r' and '%r'" % (op, self._R, o._R))

    def __truediv__(self, o):
        o = _symbolic_factor(self._R, o)
        self._check_var(o, "/")
        B = self._R._base
        if isinstance(o, str):
            return NotImplemented
        if type(o).__name__ == "FractionFieldElement" and _names(o.parent()._R) == (self._R._name,):
            # (1/(1 + p), p in QQ['x'], divides as a series, not as a scalar: x/(1/(1 + p)) over QQ['a'] was (a + 1)*x)
            t = self._common_target(o)
            if t is not None:
                s = self._over(t[0], laurent=t[1])
                return s.__truediv__(s._R(o))
        if type(o) is not int and not (isinstance(o, Series) and o._R is self._R):
            # the common parent first: over GF(7) for a series over ZZ by one over GF(7)
            T = self._known_base(o, "/")
            if T is not None and T is not B:
                return (self._lift_base(o, "/") if isinstance(o, Series) else self._over(T)).__truediv__(o)
        # (a polynomial in the series variable divides as a series, not as a scalar)
        scalar = not isinstance(o, Series) and not self._R._var_poly(o)
        if scalar and (_inexact_parent(o) is not None or isinstance(o, float) and _number_field(B)):
            # by an inexact number: in its field first (Sage: (1 + x)/RR(1.5) over ZZ is over RR)
            T = self._target_base(o, "/")
            if T is not B:
                return self._over(T).__truediv__(o)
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
            return Series(s._R, s._v, [s._R._div(x, c) for x in s._c], s._prec)
        lifted = self._lift_base(o)
        if lifted is not self:
            return lifted.__truediv__(o)
        o2 = self._coerce(o)
        if o2 is None:
            return NotImplemented
        if not isinstance(o, Series) and _poly_elt(o) and type(B).__name__ == "IntegerModRing_" and not B.is_field():
            # (Z/6[t] has no fraction field, where Sage divides by a polynomial)
            raise TypeError("self must be an integral domain")
        if not o2._c:
            raise ZeroDivisionError("Can't divide by something indistinguishable from 0")
        if o2._v == 0 and not _is_unit(o2._c[0], o2._R._base) and not _is_domain(o2._R._base):
            raise ValueError("must be an integral domain")  # (Sage: 0/2 over Zmod(6))
        if o2._R._laurent and not self._R._laurent:
            # by a Laurent series: the quotient is one too (Sage: z/L(1) in L)
            return self._over(self._R._base, laurent=True).__truediv__(o2)
        if F is not B:
            # over ZZ or Zp: Sage's rule for a base that is not a field
            return self._ring_div(o2)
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
            return Series(q._R.power_series_ring(), q._v, q._c, q._prec)
        return q

    def _poly_scalar_div(self, o):
        """self / o over a polynomial base B when o is a unit of B (x/2 over QQ['a']), or a
        number that is a unit of B over the fraction field of B's coefficients (x/2 over
        ZZ['a'] lands in QQ['a'][[x]]), as Sage; else None (the fraction field of B)."""
        B = self._R._base
        try:
            c = B(o)
        except (TypeError, ValueError, ArithmeticError):
            c = None
        if c is not None and _poly_unit(c, B):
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
                # (Sage's refusals: over ZZ, and over Zp)
                if _is_padic(B):
                    raise ValueError("negative valuation")
                if type(B).__name__ == "PolynomialRing_ff_":
                    raise ValueError("not integral")  # (Sage, over GF(p)[a])
                raise ArithmeticError("division not defined")
        else:
            c0 = g._c[0]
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
        if self._R._laurent and not isinstance(o, Series) and not _is_domain(self._R._base):
            raise ValueError("must be an integral domain")  # (Sage: 1/(1 + x) over Zmod(4))
        lifted = self._lift_base(o, "r/")
        if type(o).__name__ == "FractionFieldElement" and not self._R._laurent and lifted._R._base is _sa().ZZ:
            lifted = lifted._over(_sa().QQ)  # (a quotient in ZZ(x) by a power series over ZZ is over QQ, as Sage's)
        if type(o).__name__ == "FractionFieldElement" and _poly_base(lifted._R._base):
            # (and by a series over ZZ[a], over its fraction field)
            n, d = lifted._coerce(o), lifted._over(_frac(lifted._R._base))
            return NotImplemented if n is None else n._over(d._R._base) / d
        if lifted is not self:
            return lifted.__rtruediv__(o)
        o = self._coerce(o)
        if o is None:
            return NotImplemented
        return o / self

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
        """
        R = self._R
        B = R._base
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
        if self._prec is None and len(self._c) == 1:
            # an exact monomial has an exact inverse (Sage: 1/z is z^-1;
            # 1/2 in ZZ[[z]] is the Laurent series 1/2 over QQ)
            v = -self._v
            c = self._c[0]
            if not _is_unit(c, B):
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
        return Series(R, v, b, v + rel)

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

    def _rpow(self, e):
        """self^e, e = a/d not an integer, as Sage's: self = c x^v u with u(0) = 1 gives
        c^e x^(v e) u^e, for v a multiple of d and c a d-th power; exact when u is 1 or the
        root is exact."""
        R = self._R
        e = _F(e)
        if not self._c:
            raise ValueError("power series has no valuation 0 part")
        d = e.denominator
        if self._v % d:
            raise ValueError("power series valuation is not a multiple of %d" % d)
        ve = self._v * e.numerator // d
        c0 = self._c[0]
        if c0 == 1:
            root = R._one()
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
        u = Series(R, 0, [R._div(c, c0) for c in self._c], rel)
        S = R if ve >= 0 or R._laurent else R.laurent_series_ring()
        if rel is None and len(self._c) == 1:
            return Series(S, ve, [cpow], None)  # (a monomial: exact, (x^2)^(1/2) is x)
        P = PowerSeriesRing(R._base, R._name, R._dp) if R._laurent else R
        uP = Series(P, 0, u._c, u._prec)
        p = rel if rel is not None else R._dp - ve
        g = (uP._log_impl(p) * R._base(e))._exp_impl(p)
        r = Series(S, ve, [cpow * c for c in g._c], None if g._prec is None else g._prec + ve)
        if rel is None and e.numerator > 0 and r._prec is not None and r._c:
            # (an exact power: exact, as Sage's ((1 + x)^2)^(1/2) is 1 + x.  A polynomial root has degree
            # D = deg(self) a/d; it is a candidate only when D is an integer below the computed length
            # and the computed terms end at x^D, decided before any power is taken: (1 + x)^(1/64)
            # has a nonzero last term, so no 20-term root is raised to the 64th power.  Then both
            # sides have degree d D, admitted first, and compared)
            D, rem = divmod(int(self.degree()) * e.numerator, d)
            if not rem and D < r._prec and r._v + len(r._c) - 1 == D:
                _admit_slots(d * D + 1, "the exactness check of a rational power")
                t = Series(S, r._v, r._c, None)
                if t ** d == Series(S, self._v, self._c, None) ** e.numerator:
                    return t
        return r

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
            sage: ZZ[['t']].gen() == GF(5)['t'].gen()
            True

        In the common parent, and False when there is none::

            sage: Z.<t> = ZZ[[]]; t == R.gen(), t == R.gen()/2, t == QQ['y'].gen()
            (True, False, False)
        """
        if type(o).__name__ == "ndarray":
            return NotImplemented  # (the array answers for each of its values)
        if o is None or isinstance(o, str):
            return False
        if not isinstance(o, (int, Series)) and not _is_symbolic(o) or isinstance(o, Series) and o._R != self._R:
            from _sage_series_coerce import equal
            eq = equal(self, o)
            if eq is not None:
                return eq
        if isinstance(o, Series) and o._R._name != self._R._name:
            return False
        if _inexact_parent(o) is not None or isinstance(o, float) and _number_field(self._R._base):
            # (in the field of o, where several fractions round to it)
            if _number_field(self._R._base):
                es = [self._v + i for i, c in enumerate(self._c) if not _is_zero(c)]
                try:
                    return not any(es) and bool((self._coef(0) if es else self._R._base(0)) == o or self._prec is not None and self._prec <= 0)
                except TypeError:
                    return False  # (a field without an embedding has no map to the reals)
        try:
            s = self._as_series(o)
            if s is not o:
                return self._over(s._R._base) == s
            # in the common parent, as arithmetic; without one, unequal
            lifted = self if isinstance(o, Series) and o._R is self._R else self._lift_base(o, "==")
        except TypeError:
            return False
        except NotImplementedError:
            if not _embedding_missing(self, o):
                raise
            return _eq_embedded(self, o)
        if lifted is not self:
            return lifted == o
        try:
            o = self._coerce(o)
        except TypeError:
            return False
        except NotImplementedError:
            if not _embedding_missing(self, o):
                raise
            return _eq_embedded(self, o)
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
        es = sorted({t._v + i for t in (self, o) for i in range(len(t._c))})
        for e in es:
            if p is not None and e >= p:
                break
            a, b = self._coef(e), o._coef(e)
            if not (a == b) and bool(a - b):
                return False
        return True

    def _as_series(self, o):
        """o itself, or for a polynomial in several variables, one of them self's: QQ[[x]] and
        QQ['x, y'] meet in QQ[[x]][y], where o equals self when it has no other variable
        and its polynomial in x does.  A TypeError when it cannot equal self: a Laurent
        series has no common parent with it, nor has a power series in y with QQ['x, y'], whose
        first variable is another."""
        if isinstance(o, (int, _F, Series)) or not hasattr(o, "parent"):
            return o
        P = o.parent()
        if not _poly_parent(P) or len(_names(P)) < 2 or self._R._name not in _names(P) or _kind(self._R._base) is None:
            return o
        if _kind(self._R._base) == "poly" and set(_names(self._R._base)) & set(_names(P)):
            return o
        T = None if self._R._laurent or _kind(P.base_ring()) is None else _common_base(self._R._base, P.base_ring())
        if T is None or _names(P)[0] != self._R._name:
            _refuse("==", self._R, P)
        cs = {}
        for e, c in o.dict().items():
            c = _embedded(c, T)
            if _is_zero(c):
                continue
            if any(tuple(e)[1:]):
                raise TypeError("a term in another variable")
            cs[int(e[0])] = c
        if cs and not self._c:
            # (O(x^2) is the zero polynomial over QQ[[x]], and x^2 is not)
            raise TypeError("zero and a nonzero polynomial")
        return PowerSeriesRing(T, self._R._name, self._R._dp)(cs)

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
        """
        if str(prec) in ("+Infinity", "Infinity", "inf") or prec == float("inf"):
            return self  # (O(x^oo) is nothing: Sage's x.add_bigoh(oo) is x)
        if not self._R._laurent and int(prec) < 0:
            raise ValueError("prec (= %s) must be nonnegative" % prec)
        p = _minp(self._prec, int(prec))
        return Series(self._R, self._v, self._c, p)

    O = add_bigoh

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
            return Series(self._R, self._v, list(self._c[:k]), None)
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

    def change_ring(self, R):
        """The series with its coefficients converted into R, to the same precision.

        EXAMPLES::

            sage: R.<w> = ZZ[[]]; f = 1 + 5*w + 7*w^2 + O(w^4); f.change_ring(GF(5))
            1 + 2*w^2 + O(w^4)
            sage: (1 + w/2).change_ring(ZZ)
            Traceback (most recent call last):
            ...
            TypeError: no conversion of this rational to integer
        """
        S = self._R.change_ring(R)
        return Series(S, self._v, [R(c) for c in self._c], self._prec)

    def base_extend(self, R):
        """The series over R, a ring its coefficients coerce into.

        EXAMPLES::

            sage: R.<w> = QQ[[]]; (1 + 2*w + O(w^3)).base_extend(RR)
            1.00000000000000 + 2.00000000000000*w + O(w^3)
        """
        self._R.base_extend(R)
        return self.change_ring(R)

    # ---- calculus
    def derivative(self, *args):
        """The derivative.

        EXAMPLES::

            sage: R.<w> = QQ[[]]; (w + 17/2*w^2 + 15/4*w^4 + O(w^6)).derivative()
            1 + 17*w + 15*w^3 + O(w^5)
            sage: f = 1 + w + w^2 + w^3 + O(w^5); f.derivative(w, 2), f.derivative([w, w]), f.derivative(w, 0) == f
            (2 + 6*w + O(w^3), 2 + 6*w + O(w^3), True)

        The precision drops by the number of derivatives, below 0 too; a
        Laurent O-term's derivative is the exact 0, as Sage's::

            sage: L.<z> = LaurentSeriesRing(QQ); O(z^3).derivative(), (z^-3 + O(z^-1)).derivative()
            (0, -3*z^-4 + O(z^-2))
            sage: O(w^0).derivative(), (w^3).derivative(2)
            (O(w^-1), 6*w)
        """
        R = self._R
        if len(args) == 1 and isinstance(args[0], (list, tuple)):
            if not args[0]:
                return self  # no variables: no differentiation, as Sage (CORR-EC3-1)
            args = tuple(args[0])
        # the number of differentiations: the series variable, each
        # optionally followed by a count (derivative(w, 2) was the first
        # derivative: its count was ignored)
        n, have = 0, False
        for a in args:
            if not isinstance(a, (int, Series)) and str(a) != R._name and "/" in str(a) and str(a).replace("/", "").lstrip("-").isdigit():
                raise ValueError("cannot differentiate with respect to %s" % a)  # a fractional count (CORR-EC3-2)
            if isinstance(a, int) or (not isinstance(a, Series) and str(a).lstrip("-").isdigit()):
                k = int(str(a)) if not isinstance(a, int) else int(a)
                if k < 0:
                    raise ValueError("the number of derivatives must be nonnegative")
                # (after a variable, its count; alone, a count of the series variable, as Sage's
                # (x^3).derivative(2), 6*x, and derivative(2, x), 6)
                n += k - 1 if have else k
                have = False
            else:
                if str(a) != R._name:
                    raise NotImplementedError("the derivative of a series in %s with respect to %s" % (R._name, a))
                n += 1
                have = True
        if not args:
            n = 1
        if n == 0:
            return self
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
        # O(x^p) holds every sum of c_k x^k with k >= p; each derivative
        # lowers p by one, except that O(1)' is O(1) (the x^0 term's is 0)
        p = self._prec
        if p is not None:
            if R._laurent and not self._c:
                return Series(R, 0, [], None)  # (Sage's Laurent series: O(x^p)' is the exact 0)
            p = p - n  # (as Sage's: O(x^0)' is O(x^-1), (x^-1 + O(1))' is -x^-2 + O(x^-1))
        return Series(R, self._v - n, c, p)

    diff = differentiate = derivative

    def integral(self, var=None):
        """The integral with constant term 0.

        EXAMPLES::

            sage: R.<w> = QQ[[]]; (w + 17/2*w^2 + 15/4*w^4 + O(w^6)).integral()
            1/2*w^2 + 17/6*w^3 + 3/4*w^5 + O(w^7)
        """
        R = self._R
        if any(self._v + i == -1 and not _is_zero(c) for i, c in enumerate(self._c)):
            raise ArithmeticError("the integral of a series with a 1/x term")
        B = R._base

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

        c = [R._zero() if self._v + i + 1 == 0 else div(self._c[i], self._v + i + 1) for i in range(len(self._c))]
        return Series(R, self._v + 1, c, self._prec + 1 if self._prec is not None else None)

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
        # exp needs positive valuation: a constant term, or negative powers
        # (exp(1/x) is not a Laurent series), are refused
        c0 = self._coef(0) if self._c and self._v == 0 else None
        if c0 is not None and not _is_zero(c0) and p > 0 and _kind(R._base) in ("float", "padic"):
            # exp(c0 + g) = exp(c0) exp(g) where the base has an exponential (a p-adic c0 outside its
            # domain is c0.exp()'s ValueError)
            e0 = R._base(c0.exp())
            return Series(R, 0, [e0], None) * Series(R, 1, self._c[1:], self._prec)._exp_impl(prec)
        if any(self._v + i <= 0 and not _is_zero(c) for i, c in enumerate(self._c)):
            if not R._laurent:
                raise ArithmeticError("constant term of power series does not support exponentiation")
            raise ValueError("can only take the exponential of a series with constant term 0 and no negative powers")
        if p <= 0:
            return Series(R, 0, [], 0)
        # f' = g' f, f(0) = 1
        g = [self._coef(i) for i in range(p)]
        f = [R._zero()] * p
        f[0] = R._one()
        for n in range(1, p):
            s = R._zero()
            for k in range(1, n + 1):
                if not _is_zero(g[k]):
                    s = s + R._base(k) * R._base(g[k]) * f[n - k]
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
        c0 = self._coef(0) if self._c and self._v == 0 else None
        if c0 is not None and c0 != 1 and type(self._R._base).__name__ in ("_RealField", "RealField_", "RealDoubleField_") and c0 > 0:
            # log(c0 g) = log(c0) + log(g) for a positive real c0
            f = Series(self._R, 0, [self._R._base(1)] + [c / c0 for c in self._c[1:]], self._prec)
            return f._log_impl(prec) + self._R._base(c0.log())
        if self._v != 0 or not self._c or self._c[0] != 1:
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
        # (to the precision asked: self truncated first, so log(1 + O(q^p)) is O(q^p))
        f = Series(self._R, self._v, self._c, p)
        return (f.derivative() / f).integral()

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
            if int(B.order()) == c:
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
        per = (p * p.bit_length() if not c else int(B.order()).bit_length()) // 8 + 64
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

    def sqrt(self, prec=None, extend=False, all=False, name=None):
        """The square root, for a series with constant term a square; with all, the list of the
        square roots, r and -r (refused over a ring with zero divisors, which can have more: 1, 3, 5
        and 7 over Zmod(8)).  (extend is accepted; the extension ring by a root that is not a series is
        not available.)

        EXAMPLES::

            sage: R.<q> = QQ[[]]; (1 + q + O(q^5)).sqrt()
            1 + 1/2*q - 1/8*q^2 + 1/16*q^3 - 5/128*q^4 + O(q^5)
            sage: R(0).sqrt(), O(q^4).sqrt()
            (0, O(q^2))
            sage: ((1 + q)^2).sqrt(), (4*q^2).sqrt(), (1 + q).sqrt(prec=3)
            (1 + q, 2*q, 1 + 1/2*q - 1/8*q^2 + O(q^3))
            sage: Z.<z> = ZZ[[]]; (1 - 3*z + O(z^2)).sqrt(), ((1 + z)^2).sqrt().parent()
            (1 - 3/2*z + O(z^2), Power Series Ring in z over Rational Field)
            sage: Z(4).sqrt(4, False), (1 + z).sqrt(3, all=True)
            (2, [1 + 1/2*z - 1/8*z^2 + O(z^3), -1 - 1/2*z + 1/8*z^2 + O(z^3)])
        """
        if (extend or all) and self._R._laurent:
            raise NotImplementedError("sqrt of a Laurent series with extend or all")
        if all and not _integral_domain(self._R._base):
            raise NotImplementedError("all roots not implemented over a non-integral domain")
        try:
            r = self._sqrt(prec)
        except ValueError as e:
            if not extend or "square root" not in str(e):
                raise
            if name is None:
                raise ValueError("the square root generates an extension, so you must specify the name of the square root") from None
            raise NotImplementedError("the extension of %s by a square root" % (self._R,)) from None
        if not all:
            return r
        return [r] if not r._c or -r == r else [r, -r]

    def _sqrt(self, prec=None, root=None):
        """sqrt() to precision prec, with leading coefficient root if given."""
        R = self._R
        if not self._c:
            # (zero is its own root, exactly; in a power series ring O(q^p) has
            # O(q^(p/2)), for p even, and in a Laurent series ring O(q^p), as
            # Sage's)
            if self._prec is None or R._laurent:
                return Series(R, 0, [], self._prec)
            if self._prec % 2:
                raise TypeError("no conversion of this rational to integer")
            return Series(R, 0, [], self._prec // 2)
        if self._v % 2:
            if not R._laurent:
                raise ValueError("power series does not have a square root since it has odd valuation.")
            raise ValueError("the valuation must be even")
        exact = self._prec is None
        c0 = self._c[0]
        F = _frac(R._base)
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
        if exact:
            # (Sage's exact answer: the root's terms, exactly, when only the
            # leading one was asked for, or when their square is the series'
            # terms below q^rel)
            t = Series(R, self._v // 2, b, None)
            if rel == 1 or t * t == Series(R, self._v, self._c[:max(0, rel - self._v)], None):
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
        """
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
        """self(x) over the common ring T, another one than x's; up moves self's coefficients there.

        x's valuation w in its own ring makes self's O(t^P) an O(y^(P w)).  With k >= 1 the first
        exponent in self over T, x mod y^(w (P - k + 1)) is enough for that, as x^k then has the error
        y^(P w).  So x is cut there, before it moves to T; where its valuation is larger in T, so
        is the precision of x^k (Sage's rule: x^2 + O(x^4) over GF(2) at 2*y + y^2 is y^4 + O(y^5))."""
        P, w = self._prec, x._v
        terms = [(self._v + i, up(c)) for i, c in enumerate(self._c)]
        terms = [(n, c) for n, c in terms if not _is_zero(c)]
        k = min([n for n, _ in terms if n], default=None)
        if P is not None and k is not None:
            x = x.add_bigoh(w * (P - k + 1))
        S = x if T is x._R._base else x._over(T)
        res = Series(S._R, 0, [], P * w if P is not None and k is None else None)
        pw, e = Series(S._R, 0, [S._R._one()], None), 0
        for n, c in terms:
            pw, e = pw * S ** (n - e) if n > e else pw, n
            res = res + pw * c
        return res

    def __call__(self, x):
        """Substitute x (a number, or a series of positive valuation).

        EXAMPLES::

            sage: R.<t> = QQ[[]]; (1 + t + t^2)(2), (1 + t + O(t^3))(t^2)
            (7, 1 + t^2 + O(t^6))
            sage: (1 + t + O(t^5))(t^2 + O(t^5)), O(t^3)(t^2 + O(t^5)), (1 + t + O(t^5))(R(0))
            (1 + t^2 + O(t^5), O(t^6), 1)
        """
        if isinstance(x, Series):
            zero = not x._c and x._prec is None
            # (the precision, the valuations and the terms that count are those of f and y, self and x as
            # given: over a common ring where a coefficient vanishes, 1 + 7*x over ZZ at x + O(x^3) over
            # GF(7), they would be lost)
            f, y, v = self, x, x._v
            if self._prec is not None:
                if self._prec <= 0 and (zero or v >= 1):
                    # (no coefficient of self is known, not even the constant: Sage's IndexError)
                    raise IndexError("coefficient not known")
                if zero:
                    # (a finite series at an exact 0: its constant term, an
                    # element of the base, as Sage's)
                    c = _out(self._coef(0))
                    if isinstance(c, int) and not isinstance(c, bool) and self._R._base is _sa().QQ:
                        from _sage_poly import _qq_coeff
                        return _qq_coeff(c)
                    return c
                if v < 1:
                    raise ValueError("Can only substitute elements of positive valuation")
            elif v < 1 and f._v < 0:
                raise ValueError("Can only substitute elements of positive valuation")
            T, up = x._R._base, x._R._base
            if T is not self._R._base:
                # (over the common ring of the coefficients: x(y) with x over RR and y over QQ is over RR)
                from _sage_series_coerce import argument_base, converter
                T = argument_base(self, x)
                up = converter(self._R._base, T)
            if not self._R._laurent or not self._v or not self._c:
                return self._compose_over(x, T, up)
            if T is not x._R._base:
                # (t^v u(t): u(x) x^v, 1/x being x's in its own ring)
                v = self._v
                u = Series(self._R, 0, self._c, None if self._prec is None else self._prec - v)
                pw = x._over(T) ** v if v > 0 else (x.inverse() ** -v)._over(T)
                return pw * u._compose_over(x, T, up)
            p = None
            w = v
            if self._prec is not None:
                # (self's O(t^P) is O(x^(P w)))
                p = self._prec * w
            if x._prec is not None and w >= 1 and f._v >= 0:
                # (x's O(x^Q) reaches a_k x^k as O(x^(Q + (k - 1) w)), from the
                # first k >= 1 with a_k != 0; the constant term owes x nothing)
                ks = [f._v + i for i, c in enumerate(f._c) if f._v + i >= 1 and not _is_zero(c)]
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
                if not _is_zero(c):
                    res = res + pw * up(c)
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
            elif type(x).__name__ == "pAdicCappedRelativeElement" or (not isinstance(x, bool) and x == 0):
                return self._coef(0) if self._prec > 0 else self[0]
            raise ValueError("Can only substitute elements of positive valuation")
        s = 0
        for i, c in enumerate(self._c):
            s = s + _out(c) * x ** (self._v + i)
        if isinstance(s, int) and not isinstance(s, bool) and self._R._base is _sa().QQ:
            # (an integer value over QQ is an element of QQ, as Sage)
            from _sage_poly import _qq_coeff
            return _qq_coeff(s)
        if isinstance(s, int) and not isinstance(s, bool) and self._R._base is not _sa().ZZ:
            # (the zero series, or one whose terms vanish: 0 of the base, as Sage)
            return self._R._base(s)
        return s


def _embedded(c, F):
    """The number c in F.  A number field's elements go into AA and QQbar by its embedding
    (QuadraticField(D): sqrt(D); CyclotomicField(n): exp(2*pi*I/n)); into RR, CC, RDF or CDF
    only the rational ones, since Sage's rounding of the others is not reproduced."""
    if type(c).__name__ != "NumberFieldElement" or _number_field(F):
        return F(c)
    sa = _sa()
    try:
        return F(sa.QQ(c))
    except (TypeError, ValueError):
        pass
    K = c.parent()
    if _kind(F) != "alg":
        raise NotImplementedError("the coefficients of a series over %r in %r are not available in sagebrush yet" % (K, F))
    return F(_algebraic(c))


def _algebraic(c):
    """The number field element c in QQbar by its field's embedding (_embedded)."""
    K, sa = c.parent(), _sa()
    if getattr(K, "_cyclotomic_order", None):
        z = sa.QQbar.zeta(K._cyclotomic_order)
    elif getattr(K, "_emb", None):
        z = sa.QQbar(-K.polynomial()[0]).sqrt()
    else:
        raise NotImplementedError("%r has no embedding" % (K,))
    s = sa.QQbar(0)
    for t in reversed(list(c.list())):
        s = s * z + sa.QQ(t)
    return s


def _apart(c, d, F):
    """Whether the image of the number field element c in the floating-point field F differs from d
    by more than any rounding on the way."""
    C = _sa().ComplexField((53 if "Double" in type(F).__name__ else F.precision()) + 64)
    size = 1 + sum(abs(C(_sa().QQ(t))) for t in c.list()) * (1 + abs(C(_algebraic(c.parent().gen())))) ** c.parent().degree()
    return bool(abs(C(_algebraic(c)) - C(d)) > size / 2 ** (C.precision() - 72))


def _eq_embedded(f, g):
    """f == g for a series over a number field embedded in the real or complex field of
    the other's coefficients, where they meet (Sage).  Sage's rounding of an irrational
    coefficient there is not reproduced, so one that agrees with the other series's to
    about the working precision is refused; any difference beyond that decides."""
    if not isinstance(g, Series):
        h = f._nf_series(g)
        if h is None:
            F = f._known_base(g, "==")
            h = (LaurentSeriesRing if f._R._laurent else PowerSeriesRing)(F, f._R._name)(g)
        g = h
    if f._R._name != g._R._name:
        return False
    if _kind(f._R._base) in ("float", "alg"):
        f, g = g, f
    K, F = f._R._base, g._R._base
    if _kind(K) != "nf" or _kind(F) not in ("float", "alg") or _common_base(K, F) is None:
        return False
    ends = [s._prec if s._prec is not None else s._v + len(s._c) for s in (f, g)]
    exact = [s._prec for s in (f, g) if s._prec is not None]
    undecided = False
    for n in range(min(f._v, g._v), min(exact) if exact else max(ends)):
        c, d = f[n], g[n]
        try:
            c = _sa().QQ(c)
        except (TypeError, ValueError):
            if not d or _apart(c, d, F):
                return False
            undecided = True
            continue
        if F(c) != d:
            return False
    if undecided:
        raise NotImplementedError("comparing a series over %r with one over %r is not available in sagebrush yet" % (K, F))
    return True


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
    if type(c).__name__ in ("pAdicCappedRelativeElement", "EisensteinExtensionElement"):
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
    compound = " + " in s or " - " in s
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
