"""The real and complex double fields RDF and CDF, as in Sage (machine
doubles, printed as Python prints floats: 0.3333333333333333, 1.0 + 2.0*I),
and numerical linear algebra for matrices over RDF, CDF, RR and CC
(determinants, inverses, eigenvalues and eigenvectors, SVD, QR) by numpy."""

import cmath
import math
import operator as _operator
import sys as _sys
from fractions import Fraction as _Fraction


def _sa():
    import sage_all
    return sage_all


def _frepr(x):
    if x != x:
        return "NaN"
    if x == float("inf"):
        return "+infinity"
    if x == float("-inf"):
        return "-infinity"
    return float.__repr__(float(x))


def _double(x):
    """float(x), with an integer or rational past the doubles as an infinity
    of its sign, as Sage converts it to RDF (float() raises OverflowError)."""
    from fractions import Fraction
    if isinstance(x, Fraction):
        import _sage_real
        _sage_real._rational_bits(x)
    try:
        return float(x)
    except TypeError:
        if getattr(type(x), "__float__", None) is not _parents._constant_float:
            raise
        return _double(_parents._constant_number(x, True))
    except OverflowError:
        if isinstance(x, (int, Fraction)):
            return float("inf") if x > 0 else float("-inf")
        raise


_IPOW_BITS = 1 << 20


def _ipow(x, n):
    """x^n for a double x and an integer n as Sage computes it in RDF: binary
    powering from the low bits, of 1/x for a negative n (0.0^-3 is
    +infinity), rounding after each product."""
    if n < 0:
        x = 1 / x if x else math.copysign(float("inf"), x)
        n = -n
    r = 1.0
    while n:
        if n & 1:
            r *= x
        n >>= 1
        if n:
            x2 = x * x
            if x2 == x or x2 != x2:
                # (0, 1, an infinity or NaN: every later product is the
                # same, so one stands for them all: a huge n ends here)
                return r * x2
            x = x2
    return r


# ------------------------------------------------------------------ RDF

import _parents
from _parents import ParentMethods as _ParentMethods, value_member as _member  # Sage's generic parent methods (defaults)
class RealDoubleField_(_ParentMethods):
    """RDF: real numbers as machine doubles.

    EXAMPLES::

        sage: RDF, RDF(1/3), RDF(2).sqrt()
        (Real Double Field, 0.3333333333333333, 1.4142135623730951)
    """
    _machine_double = True

    _is_generic_field = True
    _numeric = True
    _instance = None

    def __getitem__(self, names):
        """The polynomial ring over this field in the given variable(s): RR['t'].

        EXAMPLES::

            sage: RDF['t']
            Univariate Polynomial Ring in t over Real Double Field
        """
        import _sage_poly
        if isinstance(names, list):
            # [['t']]: power series
            import _sage_series
            return _sage_series._series_ring_from_list(self, names)
        return _sage_poly._bracket_ring(self, names)

    def __new__(cls):
        if cls._instance is None:
            cls._instance = object.__new__(cls)
        return cls._instance

    def __repr__(self):
        return "Real Double Field"

    def _latex_(self):
        return "\\Bold{R}"

    def __call__(self, x=0):
        """Convert x to a double.

        EXAMPLES::

            sage: RDF(pi), RDF('1.5'), RDF(10^20)
            (3.141592653589793, 1.5, 1e+20)
        """
        if isinstance(x, (complex, ComplexDoubleElement)) or type(x).__name__ in ("ComplexNumber", "ComplexNumberMP"):
            z = complex(x)
            if z.imag:
                raise TypeError("unable to convert %r to a real number" % (x,))
            x = z.real
        return RealDoubleElement(_double(x))

    def __eq__(self, o):
        return isinstance(o, RealDoubleField_)

    def __hash__(self):
        return hash("RDF")

    def zero(self):
        """0.

        EXAMPLES::

            sage: RDF.zero()
            0.0
        """
        return RealDoubleElement(0.0)

    def one(self):
        """1.

        EXAMPLES::

            sage: RDF.one()
            1.0
        """
        return RealDoubleElement(1.0)

    def is_exact(self):
        """False.

        EXAMPLES::

            sage: RDF.is_exact()
            False
        """
        return False

    def is_field(self, proof=True):
        """True.

        EXAMPLES::

            sage: RDF.is_field()
            True
        """
        return True

    def characteristic(self):
        """0.

        EXAMPLES::

            sage: RDF.characteristic()
            0
        """
        return 0

    def precision(self):
        """53.

        EXAMPLES::

            sage: RDF.precision()
            53
        """
        return 53

    prec = precision

    def pi(self):
        """pi.

        EXAMPLES::

            sage: RDF.pi()
            3.141592653589793
        """
        return RealDoubleElement(math.pi)

    def complex_field(self):
        """CDF.

        EXAMPLES::

            sage: RDF.complex_field()
            Complex Double Field
        """
        return CDF

    def random_element(self, min=-1, max=1):
        """A random element of [min, max].

        EXAMPLES::

            sage: RDF.random_element().parent()
            Real Double Field
        """
        import random as _r
        return RealDoubleElement(_r.uniform(float(min), float(max)))

    def __contains__(self, x):
        return _member(self, x)


class RealDoubleElement(float):
    """An element of RDF.

    EXAMPLES::

        sage: x = RDF(2); x, x / 3, x.sqrt(), x^0.5
        (2.0, 0.6666666666666666, 1.4142135623730951, 1.414213562373095)
    """
    _decline_fraction_comparison = True

    __slots__ = ()

    def __round__(self, ndigits=None):
        # (round(x, 0) is an integer too, as in Sage)
        return float.__round__(self, ndigits) if ndigits is not None and _operator.index(ndigits) else round(float(self))

    def prec(self):
        """Return the precision in bits.

        EXAMPLES::

            sage: RDF(-3).prec()
            53
        """
        return 53

    def _comparison(name):
        compare = getattr(float, name)

        def test(self, other):
            if isinstance(other, int):
                other = _double(other)
            return compare(self, other)
        return test

    __eq__ = _comparison("__eq__")
    __ne__ = _comparison("__ne__")
    __lt__ = _comparison("__lt__")
    __le__ = _comparison("__le__")
    __gt__ = _comparison("__gt__")
    __ge__ = _comparison("__ge__")
    __hash__ = float.__hash__

    def __repr__(self):
        return _frepr(self)

    __str__ = __repr__

    def _latex_(self):
        import _sage_real
        return _sage_real._sci_latex(repr(self))

    def parent(self):
        """RDF.

        EXAMPLES::

            sage: RDF(1).parent()
            Real Double Field
        """
        return RDF

    def _w(f):
        def g(self, *a):
            r = f(float(self), *(float(x) if isinstance(x, float) else x for x in a))
            if isinstance(r, float):
                return RealDoubleElement(r)
            return r
        g.__name__ = f.__name__
        return g

    def _num(self, o):
        if isinstance(o, (int, float)) or type(o).__name__ in ("Integer", "Rational", "RealNumber"):
            try:
                return _double(o)
            except (TypeError, ValueError, OverflowError):
                return None
        from fractions import Fraction
        if isinstance(o, Fraction):
            return _double(o)
        return None

    def __add__(self, o):
        v = self._num(o)
        return NotImplemented if v is None else RealDoubleElement(float(self) + v)

    __radd__ = __add__

    def __sub__(self, o):
        v = self._num(o)
        return NotImplemented if v is None else RealDoubleElement(float(self) - v)

    def __rsub__(self, o):
        v = self._num(o)
        return NotImplemented if v is None else RealDoubleElement(v - float(self))

    def __mul__(self, o):
        v = self._num(o)
        return NotImplemented if v is None else RealDoubleElement(float(self) * v)

    __rmul__ = __mul__

    def __truediv__(self, o):
        v = self._num(o)
        if v is None:
            return NotImplemented
        if v == 0:
            # (IEEE's: the zero's sign counts; NaN for 0/0 and NaN/0)
            x = float(self)
            return RealDoubleElement(float("nan") if x == 0 or x != x else math.copysign(float("inf"), x) * math.copysign(1.0, v))
        return RealDoubleElement(float(self) / v)

    def __rtruediv__(self, o):
        v = self._num(o)
        if v is None:
            return NotImplemented
        d = float(self)
        if d:
            return RealDoubleElement(v / d)
        # (IEEE's, as __truediv__)
        return RealDoubleElement(float("nan") if v == 0 or v != v else math.copysign(float("inf"), v) * math.copysign(1.0, d))

    # %, // and divmod, as Sage's RDF: no %; // is the division; divmod is
    # (x / y, 0).  (A coarser RealField(p) has its own %; a Python float's
    # % is refused by type)
    _NO_MOD = "unsupported operand parent(s) for %: 'Real Double Field' and 'Real Double Field'"
    _GSL = "'sage.rings.real_double_element_gsl.RealDoubleElement_gsl'"

    def __mod__(self, o):
        if type(o).__name__ in ("RealNumberMP", "_RealLiteralMP") and o.parent().precision() < 53:
            return NotImplemented
        if type(o) in (float, bool):
            raise TypeError("unsupported operand type(s) for %%: %s and '%s'" % (self._GSL, type(o).__name__))
        if type(o).__name__ in ("RealNumberMP", "_RealLiteralMP") or self._num(o) is not None:
            raise TypeError(self._NO_MOD)
        return NotImplemented

    def __rmod__(self, o):
        if type(o) in (float, bool):
            raise TypeError("unsupported operand type(s) for %%: '%s' and %s" % (type(o).__name__, self._GSL))
        if self._num(o) is not None:
            raise TypeError(self._NO_MOD)
        return NotImplemented

    def __floordiv__(self, o):
        if type(o).__name__ in ("RealNumberMP", "_RealLiteralMP") and o.parent().precision() < 53:
            return NotImplemented
        import _parents
        if type(o).__name__ in ("MPolynomial", "PolynomialInexact", "Polynomial_nf"):
            # (the polynomials' quotient, 0: self / o is a fraction)
            return NotImplemented
        if _parents._is_a(o, _parents._POLYNOMIALS):
            if not o:
                raise ZeroDivisionError("division by zero polynomial")
            if type(o.base_ring()).__name__ == "_FractionField":
                return NotImplemented
            c = o
            while _parents._is_a(c, _parents._POLYNOMIALS) and c.degree() <= 0:
                c = c.constant_coefficient()
                if not _parents._is_a(c, _parents._OF_POLYNOMIALS + _parents._SERIES):
                    try:
                        c = RDF(c)
                    except (TypeError, ValueError):
                        pass  # (a complex number)
                    return o * RDF(0) + self * (1 / c)
            return o * RDF(0) if o.degree() > 0 else NotImplemented
        return self / o

    def __rfloordiv__(self, o):
        return o / self if self._num(o) is not None else NotImplemented

    def __divmod__(self, o):
        if type(o).__name__ in ("RealNumberMP", "_RealLiteralMP"):
            o = RDF(o)
        elif self._num(o) is None:
            return NotImplemented
        return self / o, _sa().ZZ(0)

    def quo_rem(self, o):
        """divmod(self, o).

        EXAMPLES::

            sage: RDF(2).quo_rem(3)
            (0.6666666666666666, 0)
        """
        return divmod(self, o)

    def __rdivmod__(self, o):
        if type(o) in (float, bool):
            raise TypeError("unsupported operand type(s) for %%: '%s' and %s" % (type(o).__name__, self._GSL))
        if self._num(o) is None:
            return NotImplemented
        return o / self, _sa().ZZ(0)

    def __neg__(self):
        return RealDoubleElement(-float(self))

    def __abs__(self):
        """The absolute value.

        EXAMPLES::

            sage: RDF(-2).abs()
            2.0
        """
        return RealDoubleElement(abs(float(self)))

    def __pow__(self, e, mod=None):
        if mod is not None:
            # (as Sage's RDF: never a power that drops the modulus)
            raise TypeError("the 3-argument version of pow() is not supported")
        import _sage_real
        if _sage_real._user_float(e):
            # (a user's float subclass: Python float's power of its value,
            # no __float__ call, as Sage, CORR-3FE-2)
            return _sage_real._cpow(float.__float__(self), float.__float__(e))
        x = float(self)
        inf = float("inf")
        if isinstance(e, int) or type(e).__name__ == "Integer":
            # (HARD-RRQ-3: past 2^20 bits, before int() copies it; any
            # exponent past 2^64 gives 0, +-1, an infinity or NaN anyway)
            if e.bit_length() > _IPOW_BITS:
                raise NotImplementedError("RDF power: an integer exponent of more than %d bits is not available in sagebrush yet" % _IPOW_BITS)
            return RealDoubleElement(_ipow(x, int(e)))
        if type(e).__name__ in ("RealNumberMP", "_RealLiteralMP") and e.parent().precision() < 53:
            # (a coarser field's exponent: the power in that field, as Sage)
            return e.parent()(self) ** e
        y = self._num(e)
        if y is None:
            if isinstance(e, complex) or type(e).__name__ == "ComplexNumberMP":
                # (a complex exponent: the coarser complex field's, not a
                # real power through float(), CORR-726-2)
                import _sage_real
                return _sage_real._real_complex_pow(self, 53, e)
            if type(e).__name__ in ("ComplexDoubleElement", "Expression", "AlgebraicNumber", "NumberFieldElement"):
                # (a symbolic exponent: the symbolic power, as Sage's RDF(1.5)^x is 1.5^x; one in QQbar or a number
                # field: a power in CDF, or in RDF for a real field, by the exponent's __rpow__)
                return NotImplemented
            try:
                y = float(e)
            except TypeError:
                # (no number: the other operand's power, M.__rpow__)
                return NotImplemented
        if x == 0:
            # (0.0 or -0.0 itself for a positive or NaN exponent)
            if y < 0:
                raise ZeroDivisionError("0.0 cannot be raised to a negative power")
            return RealDoubleElement(1.0 if y == 0 else x)
        if not x > 0:
            # a negative base (or NaN) to an integral power, as Sage:
            # +-exp(y log|x|)
            if not (-inf < y < inf) or y != math.floor(y):
                raise ValueError("negative number cannot be raised to a fractional power")
            try:
                r = math.exp(y * math.log(-x))
            except OverflowError:
                r = inf
            return RealDoubleElement(-r if math.fmod(y, 2) else r)
        if y == 0 or x == 1:
            return RealDoubleElement(1.0)
        # as Sage: exp(y log x)
        try:
            return RealDoubleElement(math.exp(y * math.log(x)))
        except OverflowError:
            return RealDoubleElement(inf)

    def __rpow__(self, b, mod=None):
        if mod is not None:
            # (RDF's reflected power refuses a modulus, CORR-726-4)
            raise TypeError("the 3-argument version of pow() is not supported")
        if isinstance(b, complex):
            # (a Python complex base: Python's complex power, CORR-3FE-1)
            import _sage_real
            return _sage_real._real_complex_pow(self, 53, b, True)
        return RDF(b) ** self

    def sqrt(self, extend=True, all=False):
        """The square root (in CDF for negative numbers).

        EXAMPLES::

            sage: RDF(2).sqrt(), RDF(-2).sqrt()
            (1.4142135623730951, 1.4142135623730951*I)
        """
        x = float(self)
        if x < 0:
            r = ComplexDoubleElement(0.0, math.sqrt(-x))
        else:
            r = RealDoubleElement(math.sqrt(x))
        return [r, -r] if all else r

    def exp(self):
        """e^self.

        EXAMPLES::

            sage: RDF(1).exp()
            2.718281828459045
        """
        return RealDoubleElement(math.exp(float(self)))

    def log(self, base=None):
        """The natural logarithm (or to the given base).

        EXAMPLES::

            sage: RDF(2).log(), RDF(8).log(2)
            (0.6931471805599453, 3.0)
        """
        x = float(self)
        if x < 0:
            z = cmath.log(complex(x))
            if base is None:
                return ComplexDoubleElement._of(z)
            b = complex(base)
            if not b:
                return CDF(float("nan"), float("nan"))
            return ComplexDoubleElement._of(_cdiv(z, cmath.log(b)))
        if x == 0:
            return RealDoubleElement(float("-inf"))
        if base is None:
            return RealDoubleElement(math.log(x))
        b = float(base)
        if not b > 0 or x != x:
            return RealDoubleElement(math.nan)  # (GSL's log is NaN there)
        if b == 1:
            return RealDoubleElement(math.nan if x == 1 else math.inf if x > 1 else -math.inf)
        if math.isinf(x) and math.isinf(b):
            return RealDoubleElement(math.nan)
        return RealDoubleElement(math.log(x) / math.log(b))

    def sin(self):
        """The sine.

        EXAMPLES::

            sage: RDF(1).sin()
            0.8414709848078965
        """
        return RealDoubleElement(math.sin(float(self)))

    def cos(self):
        """The cosine.

        EXAMPLES::

            sage: RDF(1).cos()
            0.5403023058681398
        """
        return RealDoubleElement(math.cos(float(self)))

    def tan(self):
        """The tangent.

        EXAMPLES::

            sage: RDF(1).tan()
            1.557407724654902
        """
        x = float(self)
        return RealDoubleElement(math.sin(x) / math.cos(x))

    def arctan(self):
        """The arctangent.

        EXAMPLES::

            sage: RDF(1).arctan()
            0.7853981633974483
        """
        return RealDoubleElement(math.atan(float(self)))

    def arcsin(self):
        """The arcsine.

        EXAMPLES::

            sage: RDF(1/2).arcsin()
            0.5235987755982989
        """
        return RealDoubleElement(math.asin(float(self)))

    def arccos(self):
        """The arccosine.

        EXAMPLES::

            sage: RDF(1/2).arccos()
            1.0471975511965979
        """
        return RealDoubleElement(math.acos(float(self)))

    def sinh(self):
        """The hyperbolic sine.

        EXAMPLES::

            sage: RDF(1).sinh()
            1.1752011936438014
        """
        return RealDoubleElement(math.sinh(float(self)))

    def cosh(self):
        """The hyperbolic cosine.

        EXAMPLES::

            sage: RDF(1).cosh()
            1.5430806348152437
        """
        return RealDoubleElement(math.cosh(float(self)))

    def tanh(self):
        """The hyperbolic tangent.

        EXAMPLES::

            sage: RDF(1).tanh()
            0.7615941559557649
        """
        return RealDoubleElement(math.tanh(float(self)))

    abs = __abs__

    def floor(self):
        """The greatest integer at most self.

        EXAMPLES::

            sage: RDF(2.5).floor()
            2
        """
        return _sa().Integer(math.floor(float(self)))

    def ceil(self):
        """The least integer at least self.

        EXAMPLES::

            sage: RDF(2.5).ceil()
            3
        """
        return _sa().Integer(math.ceil(float(self)))

    def round(self):
        """The nearest integer.

        EXAMPLES::

            sage: RDF(2.6).round()
            3
        """
        return _sa().Integer(round(float(self)))

    def factor(self):
        """The factorization: a nonzero element of a field is a unit, so it has
        no prime factors and is its own unit, however integral its value.

        EXAMPLES::

            sage: RDF(12).factor(), list(RDF(12).factor()), RDF(-6).factor().unit()
            (12.0, [], -6.0)
        """
        return _sa()._unit_factorization(self)

    def is_integer(self):
        """Whether an integer.

        EXAMPLES::

            sage: RDF(2).is_integer(), RDF(2.5).is_integer()
            (True, False)
        """
        return float(self).is_integer()

    def is_infinity(self):
        """Whether +infinity or -infinity.

        EXAMPLES::

            sage: RDF(1).is_infinity(), RDF(-oo).is_infinity(), RDF(float('nan')).is_infinity()
            (False, True, False)
        """
        return math.isinf(self)

    def is_positive_infinity(self):
        """Whether +infinity.

        EXAMPLES::

            sage: RDF(oo).is_positive_infinity(), RDF(-oo).is_positive_infinity()
            (True, False)
        """
        return float(self) == math.inf

    def is_negative_infinity(self):
        """Whether -infinity.

        EXAMPLES::

            sage: RDF(-oo).is_negative_infinity(), RDF(oo).is_negative_infinity()
            (True, False)
        """
        return float(self) == -math.inf

    def is_NaN(self):
        """Whether NaN.

        EXAMPLES::

            sage: RDF(float('nan')).is_NaN(), RDF(1).is_NaN()
            (True, False)
        """
        return math.isnan(self)

    def real(self):
        """The number itself.

        EXAMPLES::

            sage: RDF(2).real()
            2.0
        """
        return self

    def imag(self):
        """0.

        EXAMPLES::

            sage: RDF(2).imag()
            0.0
        """
        return RealDoubleElement(0.0)

    def conjugate(self):
        """The number itself.

        EXAMPLES::

            sage: RDF(2).conjugate()
            2.0
        """
        return self

    def n(self, prec=None, digits=None):
        """A numerical approximation in RR or RealField(prec).

        EXAMPLES::

            sage: RDF(1/3).n(), RDF(1/3).n(10)
            (0.333333333333333, 0.33)
        """
        if prec is None and digits is None:
            return _sa().RR(float(self))
        import _sage_real
        p = _sage_real._approx_prec(_sage_real._asked_prec(prec, digits), 53)
        return _sage_real.N(float(self), p)

    numerical_approx = N = n

    def str(self):
        """The number as printed.

        EXAMPLES::

            sage: RDF(2).str(), RDF(1/3).str()
            ('2.0', '0.3333333333333333')
        """
        return repr(self)

    def __hash__(self):
        return float.__hash__(self)


RDF = RealDoubleField_()


# ------------------------------------------------------------------ CDF

class ComplexDoubleField_(_ParentMethods):
    """CDF: complex numbers as pairs of doubles.

    EXAMPLES::

        sage: CDF, CDF(1, 2), CDF.0
        (Complex Double Field, 1.0 + 2.0*I, 1.0*I)
    """
    _machine_double = _complex_member = True

    _is_generic_field = True
    _numeric = True
    _instance = None

    def __getitem__(self, names):
        """The polynomial ring over this field in the given variable(s): RR['t'].

        EXAMPLES::

            sage: CDF['t']
            Univariate Polynomial Ring in t over Complex Double Field
        """
        import _sage_poly
        if isinstance(names, list):
            # [['t']]: power series
            import _sage_series
            return _sage_series._series_ring_from_list(self, names)
        return _sage_poly._bracket_ring(self, names)

    def __new__(cls):
        if cls._instance is None:
            cls._instance = object.__new__(cls)
        return cls._instance

    def __repr__(self):
        return "Complex Double Field"

    def __contains__(self, x):
        return _member(self, x)

    def _latex_(self):
        return "\\Bold{C}"

    def __call__(self, re=0, im=None):
        """A complex double from a number or real and imaginary parts.

        EXAMPLES::

            sage: CDF(1/3, -1), CDF(I), CDF(2)
            (0.3333333333333333 - 1.0*I, 1.0*I, 2.0)
        """
        if im is not None:
            return ComplexDoubleElement(_double(re), _double(im))
        if isinstance(re, (int, _parents._Fraction)):
            return ComplexDoubleElement(_double(re), 0.0)
        if getattr(type(re), "__float__", None) is _parents._constant_float:
            return self(_parents._constant_number(re, True))
        z = complex(re)
        return ComplexDoubleElement(z.real, z.imag)

    def gen(self, i=0):
        """I.

        EXAMPLES::

            sage: CDF.gen()
            1.0*I
        """
        return ComplexDoubleElement(0.0, 1.0)

    def __contains__(self, x):
        """Whether x is a complex number.

        EXAMPLES::

            sage: 1 in CDF, 1/2 in CDF, CDF(1, 2) in CDF, QQ['t'](5) in CDF, QQ['t'].0 in CDF, '1' in CDF
            (True, True, True, True, False, False)
        """
        return _member(self, x)

    def __eq__(self, o):
        return isinstance(o, ComplexDoubleField_)

    def __hash__(self):
        return hash("CDF")

    def zero(self):
        """0.

        EXAMPLES::

            sage: CDF.zero()
            0.0
        """
        return ComplexDoubleElement(0.0, 0.0)

    def one(self):
        """1.

        EXAMPLES::

            sage: CDF.one()
            1.0
        """
        return ComplexDoubleElement(1.0, 0.0)

    def is_exact(self):
        """False.

        EXAMPLES::

            sage: CDF.is_exact()
            False
        """
        return False

    def is_field(self, proof=True):
        """True.

        EXAMPLES::

            sage: CDF.is_field()
            True
        """
        return True

    def characteristic(self):
        """0.

        EXAMPLES::

            sage: CDF.characteristic()
            0
        """
        return 0

    def precision(self):
        """53.

        EXAMPLES::

            sage: CDF.precision(), CDF.prec()
            (53, 53)
        """
        return 53

    prec = precision

    def real_double_field(self):
        """RDF.

        EXAMPLES::

            sage: CDF.real_double_field()
            Real Double Field
        """
        return RDF


def _cs(b):
    """GSL's s = 1/|b| in IEEE arithmetic: +infinity for b = 0 (Python's 1.0/0.0 raises)."""
    h = math.hypot(b.real, b.imag)
    return 1.0 / h if h else math.inf


def _cdiv(a, b):
    """a/b for complex doubles as Sage's CDF computes it (GSL's gsl_complex_div: s = 1/|b|, then
    ((a.x b.x s + a.y b.y s) s, (a.y b.x s - a.x b.y s) s)), not Python's complex division: a
    division by 0 is NaN + NaN*I, and CDF(infinity, 1)/2 is +infinity + NaN*I, as Sage."""
    s = _cs(b)
    sbr, sbi = s * b.real, s * b.imag
    return complex((a.real * sbr + a.imag * sbi) * s, (a.imag * sbr - a.real * sbi) * s)


def _cinv(b):
    """~b as Sage's CDF computes it (GSL's gsl_complex_inverse: ((b.x s) s, (-b.y s) s)), not
    1/b's division: ~CDF(infinity, 1) is NaN with imaginary part -0.0, ~CDF(1e-310) is
    +infinity + NaN*I, ~CDF(0) is NaN + NaN*I."""
    s = _cs(b)
    return complex((b.real * s) * s, (-b.imag * s) * s)


class ComplexDoubleElement:
    """An element of CDF.

    EXAMPLES::

        sage: z = CDF(1, 2); z*z, z.abs(), z.arg(), z.conjugate()
        (-3.0 + 4.0*I, 2.23606797749979, 1.1071487177940904, 1.0 - 2.0*I)
    """

    __slots__ = ("_z",)

    def quo_rem(self, o):
        """divmod(self, o).

        EXAMPLES::

            sage: CDF(2).quo_rem(CDF['t'].gen())  # sagebrush only (Sage: TypeError)
            (0, 2.0)
        """
        return divmod(self, o)

    def __format__(self, spec):
        from _sage_real import _complex_format
        return _complex_format(self, spec)

    def __init__(self, re, im):
        self._z = complex(float(re), float(im))

    def __repr__(self):
        re, im = self._z.real, self._z.imag
        if im == 0:
            # (a zero prints 0.0 whatever its signs, as Sage: CDF(-0.0) is 0.0,
            # where RDF(-0.0) is -0.0)
            return "0.0" if re == 0 else _frepr(re)
        si = _frepr(abs(im)) + "*I"
        if re == 0:
            return ("-" if im < 0 else "") + si
        return "%s %s %s" % (_frepr(re), "-" if im < 0 else "+", si)

    __str__ = __repr__

    def _latex_(self):
        import _sage_real
        return _sage_real._sci_latex(repr(self).replace("*I", "i"))

    def parent(self):
        """CDF.

        EXAMPLES::

            sage: CDF(1).parent()
            Complex Double Field
        """
        return CDF

    def __complex__(self):
        return self._z

    def __array__(self, dtype=None, copy=None):
        # (a complex128 to NumPy, as Sage's, by its __array_interface__)
        # (a real or integer dtype: its float() or int(), which refuse a value that isn't real)
        import numpy
        kind = "c" if dtype is None else numpy.dtype(dtype).kind
        return numpy.array(float(self) if kind in "fiu" else self._z, dtype=dtype)

    def __float__(self):
        # (as Sage's CDF: its real part when the imaginary part is 0; NaN
        # printed as nan in the message)
        if self._z.imag != 0:
            raise TypeError("unable to convert %s to float; use abs() or real_part() as desired" % repr(self).replace("NaN", "nan"))
        return self._z.real

    def __int__(self):
        raise TypeError("can't convert complex to int; use int(abs(z))")

    def __hash__(self):
        return hash(self._z)

    def _c(self, o):
        if isinstance(o, ComplexDoubleElement):
            return o._z
        m = _sys.modules.get("_sage_ff")
        if m is not None and m.is_exact_algebraic(o):
            # (an element of Zmod(n), a finite field or a number field refuses CDF, as Sage)
            return None
        if type(o).__name__ == "Expression":
            # (a symbolic expression takes the number into SR, as Sage: CDF(1, 2)*SR(0)
            # is the symbolic 0)
            return None
        if type(o).__name__ in ("ComplexNumberMP", "RealNumberMP") and o.prec() < 53:
            # (a coarser field's number: the operation is in that field, its own
            # reflected one, as Sage's coercion: CDF(1) + ComplexField(20)(1))
            return None
        if type(o).__name__ == "RealIntervalElement":
            # (no coercion between CDF and an interval field, as Sage: complex() takes the midpoint)
            return None
        try:
            return complex(o)
        except (TypeError, ValueError):
            return None

    def __add__(self, o):
        v = self._c(o)
        return NotImplemented if v is None else ComplexDoubleElement._of(self._z + v)

    __radd__ = __add__

    def __sub__(self, o):
        v = self._c(o)
        return NotImplemented if v is None else ComplexDoubleElement._of(self._z - v)

    def __rsub__(self, o):
        v = self._c(o)
        return NotImplemented if v is None else ComplexDoubleElement._of(v - self._z)

    def __mul__(self, o):
        v = self._c(o)
        return NotImplemented if v is None else ComplexDoubleElement._of(self._z * v)

    __rmul__ = __mul__

    def __truediv__(self, o):
        # GSL's division, as Sage's CDF (1/CDF(49) is 0.020408163265306117)
        v = self._c(o)
        if v is None:
            return NotImplemented
        return ComplexDoubleElement._of(_cdiv(self._z, v))

    def __rtruediv__(self, o):
        v = self._c(o)
        if v is None:
            return NotImplemented
        return ComplexDoubleElement._of(_cdiv(v, self._z))

    def __invert__(self):
        """1/self, as Sage's CDF computes it.

        EXAMPLES::

            sage: ~CDF(49), ~CDF(1, 2), ~CDF(0)
            (0.020408163265306117, 0.19999999999999998 - 0.39999999999999997*I, NaN + NaN*I)
        """
        return ComplexDoubleElement._of(_cinv(self._z))

    def __neg__(self):
        return ComplexDoubleElement._of(-self._z)

    def __pow__(self, e, mod=None):
        if mod is not None:
            raise TypeError("the 3-argument version of pow() is not supported")
        if type(e).__name__ == "Expression":
            # (a symbolic exponent: the symbolic power, as Sage's CDF(1, 2)^x)
            return NotImplemented
        import _sage_cc53
        z = self._z.real, self._z.imag
        if isinstance(e, _Fraction):
            v = _sage_cc53.cdf_power_ratio(z, int(e.numerator), int(e.denominator))
        elif isinstance(e, int):
            v = _sage_cc53.cdf_power_int(z, int(e)) if self._z or not e else _sage_cc53.cdf_zero_power(*z, int(e))
        else:
            w = self._c(e)
            if w is None:
                # (no number: the other operand's power, M.__rpow__)
                return NotImplemented
            v = _sage_cc53.cdf_power(z, (w.real, w.imag))
        return ComplexDoubleElement(*v)

    def __rpow__(self, b):
        return CDF(b) ** self

    def _order(self, o, op):
        return _parents.complex_order(self, o, op)

    __lt__, __le__, __gt__, __ge__ = _parents.order_methods()

    def __eq__(self, o):
        if (_parents.is_exact_number(o) or isinstance(o, (complex, float))
                or type(o).__name__ in ("ComplexDoubleElement", "ComplexNumberMP", "RealNumberMP", "_WideComplex")):
            return _parents.complex_order(self, o, _parents._op.eq)
        if type(o).__name__ == "ndarray":
            return NotImplemented  # (the array answers for each of its values)
        if getattr(o, "_is_ffmatrix", False) or type(o).__name__ == "Matrix":
            return NotImplemented  # (the matrix compares: c == A as A == c)
        if type(o).__name__ in ("AlgebraicNumber", "AlgebraicReal"):
            return NotImplemented
        if type(o).__name__ == "Expression":
            return NotImplemented  # (a symbolic relation, CDF(1, 2) == x, not False)
        if type(o).__name__ in ("Polynomial", "Polynomial_nf", "PolynomialInexact", "_TowerPolynomial", "FractionFieldElement"):
            return NotImplemented  # the polynomial compares its constant: CDF(1) == R(1) as R(1) == CDF(1)
        if type(o).__name__ in ("MPolynomial", "MFraction"):
            from _sage_mpoly import _equals_double
            return _equals_double(o, self)
        if type(o).__name__ in ("NumberFieldElement", "_RelativeElement", "_TowerElement"):
            return NotImplemented  # (the element knows its embedding: CDF(3) == K(3) as K(3) == CDF(3))
        if isinstance(o, (str, bytes)):
            return False  # (a string is never a number: CDF(1) == "1" is False, as Sage's, B1931)
        m = _sys.modules.get("_sage_ff")
        if m is not None and m.is_generic_polynomial(o):
            return NotImplemented  # (a polynomial over AA or QQbar compares its constant)
        m = _sys.modules.get("_sage_qqbar")
        if m is not None and isinstance(o, m.AlgebraicNumber):
            return m.equals_inexact(o, self)  # (by the exact values: CDF(1/3) == AA(1/3) is False, as RR's)
        if type(o).__name__ in ("ComplexNumberMP", "RealNumberMP") and o.prec() < 53:
            return o == self._z  # (in the coarser field)
        try:
            v = self._c(o)
        except OverflowError:
            # (a rational or an integer past the doubles is an infinity in CDF)
            v = complex(float("inf") if o > 0 else float("-inf"))
        if v is None and type(o).__name__ in ("Polynomial", "MPolynomial", "PolynomialInexact"):
            return NotImplemented  # (a constant polynomial: it compares, CDF(1) == R(1))
        return v is not None and v == self._z

    def __ne__(self, o):
        r = self.__eq__(o)
        return r if r is NotImplemented else not r

    def __bool__(self):
        """Whether self is nonzero: as Sage's CDF, a part that is NaN counts as 0.

        EXAMPLES::

            sage: n = float('nan')
            sage: bool(CDF(n, 0)), bool(CDF(n, n)), bool(CDF(n, 1)), bool(CDF(float('inf'), n)), bool(CDF(1e-320))
            (False, False, True, True, True)
        """
        z = self._z
        return not ((z.real == 0 or z.real != z.real) and (z.imag == 0 or z.imag != z.imag))

    def is_zero(self):
        """Whether self is 0 (a NaN part counts as 0, as Sage's CDF).

        EXAMPLES::

            sage: CDF(0).is_zero(), CDF(float('nan')).is_zero(), CDF(1, 2).is_zero()
            (True, True, False)
        """
        return not self

    def factor(self):
        """The factorization: a nonzero element of a field is a unit, so it has
        no prime factors and is its own unit, however integral its value.

        EXAMPLES::

            sage: CDF(1, -2).factor(), list(CDF(12).factor())
            (1.0 - 2.0*I, [])
        """
        return _sa()._unit_factorization(self)

    def is_infinity(self):
        """Whether a part is infinite, as Sage's.

        EXAMPLES::

            sage: i, n = float('inf'), float('nan')
            sage: CDF(0, -i).is_infinity(), CDF(i, n).is_infinity(), CDF(1, 2).is_infinity()
            (True, True, False)
        """
        return math.isinf(self._z.real) or math.isinf(self._z.imag)

    def is_positive_infinity(self):
        """Whether self is +infinity: the real part +infinity, the imaginary
        part 0, as Sage's.

        EXAMPLES::

            sage: i, n = float('inf'), float('nan')
            sage: CDF(i, 0).is_positive_infinity(), CDF(i, n).is_positive_infinity(), CDF(0, i).is_positive_infinity()
            (True, False, False)
        """
        return self._z.real == math.inf and self._z.imag == 0

    def is_negative_infinity(self):
        """Whether self is -infinity: the real part -infinity, the imaginary
        part 0, as Sage's.

        EXAMPLES::

            sage: CDF(float('-inf'), 0).is_negative_infinity(), CDF(float('inf'), 0).is_negative_infinity()
            (True, False)
        """
        return self._z.real == -math.inf and self._z.imag == 0

    def is_NaN(self):
        """Whether a part is NaN, as Sage's.

        EXAMPLES::

            sage: n = float('nan')
            sage: CDF(1, n).is_NaN(), CDF(float('inf'), n).is_NaN(), CDF(1, 2).is_NaN()
            (True, True, False)
        """
        return math.isnan(self._z.real) or math.isnan(self._z.imag)

    @staticmethod
    def _of(z):
        return ComplexDoubleElement(z.real, z.imag)

    def real(self):
        """The real part.

        EXAMPLES::

            sage: CDF(1, 2).real(), CDF(1, 2).imag()
            (1.0, 2.0)
        """
        return RealDoubleElement(self._z.real)

    real_part = real

    def imag(self):
        """The imaginary part.

        EXAMPLES::

            sage: CDF(1, 2).imag()
            2.0
        """
        return RealDoubleElement(self._z.imag)

    imag_part = imag

    def abs(self):
        """|self|.

        EXAMPLES::

            sage: CDF(3, 4).abs()
            5.0
        """
        return RealDoubleElement(abs(self._z))

    __abs__ = abs

    def norm(self):
        """|self|^2.

        EXAMPLES::

            sage: CDF(3, 4).norm()
            25.0
        """
        return RealDoubleElement(self._z.real * self._z.real + self._z.imag * self._z.imag)

    def arg(self):
        """The argument.

        EXAMPLES::

            sage: CDF(0, 1).arg(), CDF(-0.0, -0.0).arg()
            (1.5707963267948966, 0.0)
        """
        # (zero's argument is 0.0 whatever its signs, as Sage's CDF (GSL's gsl_complex_arg))
        return RealDoubleElement(0.0 if self._z == 0 else cmath.phase(self._z))

    argument = arg

    def conjugate(self):
        """The complex conjugate.

        EXAMPLES::

            sage: CDF(1, 2).conjugate()
            1.0 - 2.0*I
        """
        return ComplexDoubleElement(self._z.real, -self._z.imag)

    def sqrt(self, all=False):
        """The principal square root.

        EXAMPLES::

            sage: CDF(-1).sqrt()
            1.0*I
        """
        r = ComplexDoubleElement._of(cmath.sqrt(self._z))
        return [r, -r] if all else r

    def exp(self):
        """e^self.

        EXAMPLES::

            sage: CDF(1, 1).exp()
            1.4686939399158851 + 2.2873552871788423*I
        """
        return ComplexDoubleElement._of(cmath.exp(self._z))

    def log(self):
        """The principal logarithm.

        EXAMPLES::

            sage: CDF(1, 1).log()
            0.34657359027997264 + 0.7853981633974483*I
        """
        return ComplexDoubleElement._of(cmath.log(self._z))

    def sin(self):
        """The sine.

        EXAMPLES::

            sage: CDF(1, 1).sin()
            1.2984575814159773 + 0.6349639147847361*I
        """
        return ComplexDoubleElement._of(cmath.sin(self._z))

    def cos(self):
        """The cosine.

        EXAMPLES::

            sage: CDF(1, 1).cos()
            0.8337300251311491 - 0.9888977057628651*I
        """
        return ComplexDoubleElement._of(cmath.cos(self._z))

    def n(self, prec=None, digits=None):
        """A numerical approximation in CC or ComplexField(prec).

        EXAMPLES::

            sage: CDF(1, 2).n(), CDF(1, 2).n(10)
            (1.00000000000000 + 2.00000000000000*I, 1.0 + 2.0*I)
        """
        if prec is None and digits is None:
            return _sa().CC(self._z.real, self._z.imag)
        import _sage_real
        p = int(_sage_real._asked_prec(prec, digits))
        return _sage_real.ComplexField(p)(self._z.real, self._z.imag)


CDF = ComplexDoubleField_()


# ------------------------------------------------------------------ numerical linear algebra

def _np():
    import numpy
    return numpy


def _is_complex_base(base):
    return base is CDF or type(base).__name__ in ("ComplexField_",) or repr(base).startswith("Complex")


def _array(M):
    np = _np()
    cx = _is_complex_base(M._base)
    rows = [[complex(x) if cx else float(x) for x in r] for r in M._rows]
    return np.array(rows, dtype=complex if cx else float) if rows else np.zeros((0, M._ncols))


def _elt(base, x):
    """A numpy scalar as an element of base (or CDF/CC when complex)."""
    z = complex(x)
    if abs(z.imag) > 0 and not _is_complex_base(base):
        cb = CDF if base is RDF else _sa().CC
        return cb(z.real, z.imag) if cb is CDF else cb(z.real, z.imag)
    if _is_complex_base(base):
        return base(z.real, z.imag) if base is CDF else base(z)
    return base(z.real)


def _from_array(base, a):
    import _sage_ffmat
    # (the result's size and heap, over the complex field when the array is
    # complex, before tolist() or any element is made: the hardening review's
    # HARD-21A-1)
    cx = getattr(getattr(a, "dtype", None), "kind", "c") == "c"
    _sage_ffmat._admit_size(base if _is_complex_base(base) or not cx else (CDF if base is RDF else _sa().CC),
                            a.shape[0] if len(a.shape) else 0, a.shape[1] if len(a.shape) > 1 else 0)
    rows = [[_elt(base, x) for x in r] for r in a.tolist()]
    b = base
    if not _is_complex_base(base) and any(_is_complex_base(x.parent()) for r in rows for x in r if hasattr(x, "parent")):
        b = CDF if base is RDF else _sa().CC
        rows = [[b(complex(x)) for x in r] for r in rows]
    return _sage_ffmat.FFMatrix(b, rows, a.shape[1] if len(a.shape) > 1 else 0)


def _det(M):
    """The determinant (LU with partial pivoting)."""
    np = _np()
    if not M.is_square():
        raise ValueError("self must be a square matrix")
    n = M.nrows()
    if n == 0:
        return M._base.one()
    if not np.isfinite(_array(M)).all():
        raise ValueError("array must not contain infs or NaNs")
    if n <= 3:
        # small matrices: by the cofactor formula, as Sage
        a = M._rows
        if n == 1:
            return a[0][0]
        if n == 2:
            return a[0][0] * a[1][1] - a[0][1] * a[1][0]
        return (a[0][0] * (a[1][1] * a[2][2] - a[1][2] * a[2][1])
                - a[0][1] * (a[1][0] * a[2][2] - a[1][2] * a[2][0])
                + a[0][2] * (a[1][0] * a[2][1] - a[1][1] * a[2][0]))
    return _elt(M._base, np.linalg.det(_array(M)))


def _inverse(M):
    np = _np()
    if not M.is_square():
        raise ArithmeticError("self must be a square matrix")
    return _from_array(M._base, np.linalg.inv(_array(M)))


def _scalar_over(c, M):
    """c/M: X with X*M = c times the identity, by numpy's solve of M^T X^T =
    c I, as Sage solves it (2/M is exactly -4.0 where 2 times the inverse is
    -3.9999999999999996); numpy's LinAlgError when M is singular."""
    np = _np()
    A, I = _array(M).T, np.eye(M.nrows())
    import _sage_ffmat
    if _sage_ffmat._complex_kind(c) is None:
        return _from_array(M._base, np.linalg.solve(A, float(c) * I).T)
    # (a complex c over a real matrix: its real and imaginary parts solved
    # apart, as a complex solve of a real matrix does, the result in c's
    # field: CDF, or CC for CC(1, 2)/matrix(RDF, ...) as Sage)
    z = complex(c)
    re, im = np.linalg.solve(A, z.real * I).T.tolist(), np.linalg.solve(A, z.imag * I).T.tolist()
    return _from_array(c.parent(), np.array([[complex(a, b) for a, b in zip(r, s)] for r, s in zip(re, im)], dtype=complex))


def _rank(M):
    np = _np()
    if M.nrows() == 0 or M.ncols() == 0:
        return _sa().Integer(0)
    return _sa().Integer(int(np.linalg.matrix_rank(_array(M))))


def _eig(np, a):
    """eigenvalues and eigenvectors: real where they are real, as Sagebrush's
    numpy gives them (np.linalg._eig); NumPy's own eig under CPython"""
    f = getattr(np.linalg, "_eig", None)
    return f(a) if f is not None else np.linalg.eig(a)


def _no_generalized(args, kwds):
    # A v = lambda B v (Sage: LAPACK's generalized problem) is refused rather
    # than B ignored: eigenmatrix_right(B) gave the eigenvalues of A alone;
    # the refusal in _sage_matrix_more, loaded on first use
    if (args and args[0] is not None) or any(kwds.get(k) is not None for k in ("other", "B", "b")):
        from _sage_matrix_more import refuse_generalized_numeric
        refuse_generalized_numeric()


def _eigenvalues(M, *args, **kwds):
    """The eigenvalues, in the order LAPACK gives them."""
    _no_generalized(args, kwds)
    np = _np()
    w = _eig(np, _array(M))[0]
    out = []
    real = all(abs(complex(x).imag) == 0 for x in w.tolist())
    for x in w.tolist():
        z = complex(x)
        if real and not _is_complex_base(M._base):
            out.append(M._base(z.real) if M._base is not RDF else RealDoubleElement(z.real))
        else:
            out.append(CDF(z.real, z.imag) if M._base in (RDF, CDF) else _sa().CC(z.real, z.imag))
    return out


def _eigenvectors_right(M, *args, **kwds):
    """[(eigenvalue, [unit eigenvector], 1)], as LAPACK gives them."""
    _no_generalized(args, kwds)
    np = _np()
    w, v = _eig(np, _array(M))
    return _pairs(M, w, v)


def _eigenvectors_left(M, *args, **kwds):
    _no_generalized(args, kwds)
    np = _np()
    w, v = _eig(np, _array(M).T)
    return _pairs(M, w, v)


def _pairs(M, w, v):
    out = []
    ws = w.tolist()
    vs = v.tolist()
    real = all(abs(complex(x).imag) == 0 for x in ws) and all(abs(complex(x).imag) == 0 for r in vs for x in r)
    base = M._base if real or _is_complex_base(M._base) else (CDF if M._base is RDF else _sa().CC)
    for j, lam in enumerate(ws):
        vec = [_elt(base, r[j]) for r in vs]
        out.append((_elt(base, lam), [_sa().vector(base, vec)], 1))
    return out


def _eigenmatrix_checks(M):
    """Sage's errors for an eigenmatrix: a non-square matrix, then an empty
    one (its IndexError), then a NaN or an infinity (scipy's ValueError)."""
    if not M.is_square():
        raise ArithmeticError("self must be a square matrix")
    if M.nrows() == 0:
        raise IndexError("list index out of range")
    import math
    if not all(math.isfinite(z.real) and math.isfinite(z.imag) for r in M._rows for z in map(complex, r)):
        raise ValueError("array must not contain infs or NaNs")


def _eigenmatrix_right(M, other=None):
    _no_generalized((other,), {})
    _eigenmatrix_checks(M)
    np = _np()
    w, v = _eig(np, _array(M))
    n = len(w.tolist())
    import _sage_ffmat
    base = M._base
    D = _from_array(base, np.diag(w))
    P = _from_array(base, v)
    return D, P


def _eigenmatrix_left(M, other=None):
    """(D, P) with P M = D P: the rows of P left eigenvectors, LAPACK's for M's transpose."""
    _no_generalized((other,), {})
    _eigenmatrix_checks(M)
    np = _np()
    w, v = _eig(np, _array(M).T)
    return _from_array(M._base, np.diag(w)), _from_array(M._base, v.T)


def _LU(M):
    """(P, L, U) with M = P L U: LAPACK's dgetrf (scipy.linalg.lu, as Sage's
    RDF and CDF matrices): partial pivoting, on the first entry of largest
    |a| (|re| + |im| for a complex one) in the column; L unit lower
    triangular, scaled by the pivot's reciprocal; U upper trapezoidal."""
    np = _np()
    m, n = M.nrows(), M.ncols()
    a = _array(M)
    if not np.all(np.isfinite(a)):
        raise ValueError("array must not contain infs or NaNs")
    cx = _is_complex_base(M._base)
    a = a.copy()
    perm = list(range(m))
    tiny = 2.2250738585072014e-308  # (dlamch('S'): below it, a pivot's reciprocal overflows, so dgetf2 divides)
    for c in range(min(m, n)):
        col = a[c:, c]
        mag = (np.abs(col.real) + np.abs(col.imag)) if cx else np.abs(col)
        big, p = -1.0, c
        for i, x in enumerate(mag.tolist()):
            if x > big:
                big, p = x, c + i
        if p != c:
            a[[c, p]] = a[[p, c]]
            perm[c], perm[p] = perm[p], perm[c]
        piv = a[c, c]
        if piv == 0 or c + 1 == m:
            continue
        if abs(piv) >= tiny:
            a[c + 1:, c] = a[c + 1:, c] * (1 / piv)
        else:
            # (the column and the pivot both scaled by 2^600 first, exactly:
            # a complex quotient of subnormals was inf and NaN, CDF's
            # [[1e-310, 0], [1e-310, 1]] had L[1, 0] = +inf + NaN*I; the
            # pivot is the column's largest, so nothing overflows)
            s = 2.0 ** 600
            a[c + 1:, c] = (a[c + 1:, c] * s) / (piv * s)
        if c + 1 < n:
            a[c + 1:, c + 1:] = a[c + 1:, c + 1:] - np.outer(a[c + 1:, c], a[c, c + 1:])
    k = min(m, n)
    P = np.zeros((m, m), dtype=a.dtype)
    for i, r in enumerate(perm):
        P[r, i] = 1
    L = np.eye(m, dtype=a.dtype)
    U = np.zeros((m, n), dtype=a.dtype)
    for i in range(m):
        for j in range(n):
            if j < i and j < k:
                L[i, j] = a[i, j]
            elif j >= i:
                U[i, j] = a[i, j]
    base = M._base
    return _from_array(base, P), _from_array(base, L), _from_array(base, U)


def _SVD(M):
    """(U, S, V) with self = U S V^*."""
    np = _np()
    u, s, vh = np.linalg.svd(_array(M))
    m, n = M.nrows(), M.ncols()
    S = np.zeros((m, n))
    for i, x in enumerate(s.tolist()):
        S[i][i] = x
    V = vh.conj().T if _is_complex_base(M._base) else vh.T
    return _from_array(M._base, u), _from_array(M._base, S), _from_array(M._base, V)


def _singular_values(M):
    np = _np()
    return [RealDoubleElement(x) for x in np.linalg.svd(_array(M), compute_uv=False).tolist()]


def _cholesky(M):
    """The lower Cholesky factor of a symmetric positive definite RDF matrix."""
    return _cholesky_checked(M, False)


def _cholesky_checked(M, classify):
    if M._base is not RDF:
        raise NotImplementedError("Cholesky factorization requires an RDF matrix")
    # A NaN difference does not exceed the symmetry tolerance. Reject
    # nonfinite entries separately, after the Hermitian check.
    if not M.is_square() or any(abs(M._rows[i][j] - M._rows[j][i]) > 1e-12
                                for i in range(M.nrows()) for j in range(i)):
        raise ValueError("matrix is not Hermitian")
    if any(not math.isfinite(x) for row in M._rows for x in row):
        if classify:
            return None
        raise ValueError("array must not contain infs or NaNs")
    try:
        np = _np()
    except ImportError:
        np = None
    if np is None:
        # Without NumPy (the CPython engine's minimal wheel), the same
        # Cholesky-Crout recurrence LAPACK's unblocked potrf uses, in doubles.
        L = _cholesky_rows(M._rows)
        if L is None:
            raise ValueError("matrix is not positive definite")
        if classify:
            return True
        import _sage_ffmat
        factor = _sage_ffmat.FFMatrix(M._base, [[_elt(M._base, x) for x in r] for r in L], len(L))
        factor.set_immutable()
        return factor
    try:
        L = np.linalg.cholesky(_array(M))
    except np.linalg.LinAlgError:
        raise ValueError("matrix is not positive definite")
    if classify:
        return True
    factor = _from_array(M._base, L)
    factor.set_immutable()
    return factor


def _cholesky_rows(rows):
    n = len(rows)
    L = [[0.0] * n for _ in range(n)]
    for j in range(n):
        d = float(rows[j][j])
        for k in range(j):
            d -= L[j][k] * L[j][k]
        if not d > 0.0:
            return None
        L[j][j] = math.sqrt(d)
        for i in range(j + 1, n):
            t = float(rows[i][j])
            for k in range(j):
                t -= L[i][k] * L[j][k]
            L[i][j] = t / L[j][j]
    return L


def _is_positive_definite(M):
    try:
        return _cholesky_checked(M, True)
    except ValueError:
        return False


def _shifted(z, e):
    """z*2^e, exact unless it leaves the doubles; OverflowError when it is too large."""
    if type(z) is complex:
        return complex(math.ldexp(z.real, e), math.ldexp(z.imag, e))
    return math.ldexp(z, e)


def _exponent(x):
    """e with 2^(e-1) <= max |entry| < 2^e, for real and imaginary parts; 0 for zeros."""
    return math.frexp(max(max(abs(z.real), abs(z.imag)) for z in x))[1]


def _householder_qr(a, n):
    """(Q, R), lists of rows, with Q R = a for the m x n rows a of finite
    floats or complex numbers: Householder reflections I - tau v v^* (Golub
    and Van Loan 5.1, 5.2), the diagonal of R with the sign opposite to the
    entry it replaces, no reflection where the column is already 0 below, the
    conventions of LAPACK and so of Sage's printed answers.  Each column, and
    the part of it that a reflection comes from, is scaled by a power of 2, so
    that no square leaves the doubles."""
    m = len(a)
    scales = [_exponent([r[j] for r in a]) for j in range(n)]
    a = [[_shifted(z, -e) for z, e in zip(r, scales)] for r in a]
    reflections = []
    for k in range(min(m, n)):
        x = [a[i][k] for i in range(k, m)]
        if not x[0].imag and not any(x[1:]):
            reflections.append((k, 0.0, None))
            continue
        s = _exponent(x)
        x = [_shifted(z, -s) for z in x]
        beta = -math.copysign(math.sqrt(math.fsum([z.real * z.real + z.imag * z.imag for z in x])), x[0].real)
        tau, d = (beta - x[0]) / beta, x[0] - beta
        v = [(i + k, z / d) for i, z in enumerate(x) if i and z]
        reflections.append((k, tau, v))
        for i, _ in v:
            a[i][k] = 0.0
        a[k][k] = _shifted(beta, s)
        _reflect(a, k, k + 1, tau.conjugate(), v)
    q = [[float(i == j) for j in range(m)] for i in range(m)]
    for k, tau, v in reversed(reflections):
        if v is not None:
            _reflect(q, k, k, tau, v)
        elif type(a[0][0]) is float:
            for i in range(k + 1, m):
                q[i][k] = -0.0  # (-tau v_i, as LAPACK writes the column)
    try:
        return q, [[_shifted(z, e) for z, e in zip(r, scales)] for r in a]
    except OverflowError:
        raise OverflowError("QR factors exceed the double precision range") from None


def _reflect(a, k, j, tau, v):
    """The rows a from column j on become (I - tau v v^*) a, v = 1 in row k
    and as listed below it."""
    w = a[k][j:]
    for i, z in v:
        z = z.conjugate()
        w = [p + z * q for p, q in zip(w, a[i][j:])]
    w = [tau * p for p in w]
    a[k][j:] = [p - q for p, q in zip(a[k][j:], w)]
    for i, z in v:
        a[i][j:] = [p - z * q for p, q in zip(a[i][j:], w)]


def _QR(M):
    """(Q, R) with M = Q R, Q orthogonal (unitary) and R upper triangular, both
    immutable.

    EXAMPLES::

        sage: Q, R = matrix(RDF, [[3, 1], [4, 2]]).QR(); R  # abs tol 1e-14
        [-5.0 -2.2]
        [ 0.0  0.4]
        sage: matrix(RDF, [[1.e308], [1.e308]]).QR()[1][0, 0]
        -1.4142135623730951e+308
        sage: Q, R = matrix(CDF, [[I, 1], [1, 2]]).QR(); (Q*R - matrix(CDF, [[I, 1], [1, 2]])).norm() < 1e-14
        True
    """
    from _sage_ffmat import FFMatrix, _admit_size, identity_matrix
    m, n = M.dimensions()
    R = M._base
    _admit_size(R, m, m)
    _admit_size(R, m, n)
    if not m or not n:
        return identity_matrix(R, m), M.__copy__()
    number = complex if _is_complex_base(R) else float
    a = [[number(x) for x in row] for row in M._rows]
    if any(not cmath.isfinite(x) for row in a for x in row):
        raise ValueError("array must not contain infs or NaNs")
    q, r = _householder_qr(a, n)
    Q, T = FFMatrix(R, q, m), FFMatrix(R, r, n)
    Q.set_immutable()
    T.set_immutable()
    return Q, T


def _largest_singular_value(rows):
    """The 2-norm of a matrix, lists of floats or complex numbers, by one-sided Jacobi rotations of its shorter side."""
    if len(rows) > len(rows[0]):
        rows = list(zip(*rows))
    top = max(abs(x) for r in rows for x in r)
    if top == 0:
        return 0.0
    rows = [[x / top for x in r] for r in rows]
    for _ in range(60):
        turned = False
        for i in range(len(rows)):
            for j in range(i):
                a, b = rows[i], rows[j]
                aa, bb = sum(abs(x) ** 2 for x in a), sum(abs(x) ** 2 for x in b)
                ab = sum(x * y.conjugate() for x, y in zip(a, b))
                size = abs(ab)
                if size <= 1e-17 * math.sqrt(aa * bb):
                    continue
                turned = turned or size > 1e-15 * math.sqrt(aa * bb)
                z = (bb - aa) / (2 * size)
                t = math.copysign(1.0, z) / (abs(z) + math.hypot(1.0, z))
                c = 1 / math.hypot(1.0, t)
                w = ab / size
                rows[i], rows[j] = [c * x - c * t * w * y for x, y in zip(a, b)], [c * t * w.conjugate() * x + c * y for x, y in zip(a, b)]
        if not turned:
            break
    return top * max(math.hypot(*[abs(x) for x in r]) for r in rows)


def _frobenius(np, a):
    """The square root of the sum of the squared absolute values, also where a square leaves the doubles."""
    with np.errstate(all="ignore"):
        r = float(np.linalg.norm(a, "fro"))
    if a.size and not 1e-150 < r < math.inf:
        top = float(np.abs(a).max())
        if 0 < top < math.inf:
            k = max(-1000, min(1000, -math.frexp(top)[1]))
            r = float(np.linalg.norm(a * 2.0 ** k, "fro"))  # (exact: a power of 2)
            return r * 2.0 ** -k
    return r


def _norm(M, p=2):
    """The norm of a matrix over RDF or CDF.

    EXAMPLES::

        sage: matrix(CDF, [[1e200]]).norm(), matrix(CDF, [[1e-200, 0]]).norm()
        (1e+200, 1e-200)
        sage: matrix(RDF, [[3e200, 4e200]]).norm('frob')  # sagebrush only (Sage: +infinity)
        5e+200
    """
    try:
        np = _np()
    except ImportError:  # (CPython without NumPy)
        return _norm_plain(M, p)
    a = _array(M)
    if p == "frob" or p == "fro":
        return RealDoubleElement(_frobenius(np, a))
    from _sage_ffmat import _inf_sign
    sign = _inf_sign(p)
    if p == 2 and not np.isfinite(a).all():
        # (as Sage: a field of precision 53 refuses; over RDF and CDF an infinity gives NaN, a NaN alone no convergence)
        if M._base is not RDF and M._base is not CDF:
            raise ValueError("the 2-norm of a matrix with an infinite or undefined entry")
        if not np.isinf(a).any():
            raise np.linalg.LinAlgError("SVD did not converge")
        return RealDoubleElement(float("nan"))
    if p == 2 and np.iscomplexobj(a):
        if min(a.shape) == 1:
            return RealDoubleElement(_frobenius(np, a))  # (one row or column: its length)
        try:
            return RealDoubleElement(float(np.linalg.norm(a, 2)))
        except NotImplementedError:  # (sagebrush's numpy has no complex singular values)
            # X + iY has the singular values of the real matrix [[X, -Y], [Y, X]], each once more
            a = np.vstack([np.hstack([a.real, -a.imag]), np.hstack([a.imag, a.real])])
    return RealDoubleElement(float(np.linalg.norm(a, sign * np.inf if sign else p)))


def _norm_plain(M, p):
    """_norm without NumPy."""
    from _sage_ffmat import _inf_sign
    number = float if M._base is RDF else complex
    rows = [[number(x) for x in r] for r in M._rows]
    sign = _inf_sign(p)
    if p == "frob" or p == "fro":
        value = math.nan if any(x != x for r in rows for x in r) else math.hypot(*[abs(x) for r in rows for x in r])
    elif p in (1, -1) or sign:
        sums = [sum(abs(x) for x in line) for line in (rows if sign else zip(*rows))]
        value = math.nan if any(x != x for x in sums) else max(sums) if sign == 1 or p == 1 else min(sums)
    elif p != 2:
        raise ModuleNotFoundError("the %s-norm of a matrix needs NumPy" % (p,), name="numpy")
    elif all(math.isfinite(abs(x)) for r in rows for x in r):
        value = _largest_singular_value(rows)
    elif M._base is not RDF and M._base is not CDF:
        raise ValueError("the 2-norm of a matrix with an infinite or undefined entry")
    elif any(math.isinf(abs(x)) for r in rows for x in r):
        value = math.nan
    else:
        raise type("LinAlgError", (ValueError,), {})("SVD did not converge")  # (NumPy's error)
    return RealDoubleElement(value)


def _double_entry(x):
    """x as a real or complex double: a residue as its representative, a constant polynomial as its value, and i as
    1.0*I in the number field of x^2 + 1, embedded or not."""
    kind = type(x).__name__
    if kind.startswith("IntegerMod"):
        x = int(x.lift())
    elif kind in ("Polynomial", "Polynomial_ff", "PolynomialInexact", "Polynomial_nf") and x.degree() < 1:
        return _double_entry(x[0])
    for F in (RDF, CDF):
        try:
            return F(x)
        except (TypeError, ValueError):
            pass
    K = getattr(x, "_K", None)
    if kind == "NumberFieldElement" and K is not None and [str(c) for c in K.polynomial().list()] == ["1", "0", "1"]:
        return CDF(*[float(c) for c in x.list()])
    raise TypeError("unable to convert %r to a number" % (x,))


def _entry_size(x):
    """|x| as a real double, for a matrix norm that is a sum of absolute values."""
    kind = type(x).__name__
    if kind.startswith("IntegerMod"):
        raise ArithmeticError("the absolute value is not defined over %r" % (x.parent(),))
    if kind.startswith("pAdic"):
        return RDF(x.abs())
    if "Polynomial" not in kind:
        try:
            return RDF(abs(_double_entry(x)))
        except TypeError:
            pass
    return RDF(abs(x))


def _matrix_norm(M, p=2):
    """The norm of a matrix over another ring than the inexact fields: for 2 of its image over RDF or CDF, for 1,
    Infinity and 'frob' from the absolute values of its entries."""
    from _sage_ffmat import _inf_sign
    rows = [list(r) for r in M._rows]
    if not rows or not rows[0]:
        return RealDoubleElement(0.0)
    if p == 2:
        rows = [[_double_entry(x) for x in r] for r in rows]
        if not all(math.isfinite(abs(complex(x))) for r in rows for x in r):
            raise ValueError("the 2-norm of a matrix with an infinite or undefined entry")  # (as Sage)
        F = RDF if all(isinstance(x, RealDoubleElement) for r in rows for x in r) else CDF
    else:
        rows, F = [[_entry_size(x) for x in r] for r in rows], RDF
    if not (p in (1, 2) or p == "frob" or _inf_sign(p) == 1):
        raise ValueError("the norm of a matrix is 1, 2, Infinity or 'frob', not %r" % (p,))
    return _norm(_sa().matrix(F, rows), p)


def _solve_right(M, b):
    np = _np()
    import _sage_ffmat
    if isinstance(b, _sage_ffmat.FFMatrix):
        return _from_array(M._base, np.linalg.solve(_array(M), _array(b)))
    x = np.linalg.solve(_array(M), np.array([complex(t) if _is_complex_base(M._base) else float(t) for t in b]))
    return _sa().vector(M._base, [_elt(M._base, t) for t in x.tolist()])


def _numpy(M, dtype=None):
    return _array(M)


def _is_symmetric(M, tol=0):
    tol = float(tol)
    return M.is_square() and all(abs(complex(M._rows[i][j]) - complex(M._rows[j][i])) <= tol for i in range(M.nrows()) for j in range(M.ncols()))


def _diagonal(M):
    return [M._rows[i][i] for i in range(min(M.nrows(), M.ncols()))]


NUMERIC = {
    "eigenvalues": _eigenvalues, "eigenvectors_right": _eigenvectors_right, "eigenvectors_left": _eigenvectors_left,
    "right_eigenvectors": _eigenvectors_right, "left_eigenvectors": _eigenvectors_left,
    "eigenmatrix_right": _eigenmatrix_right, "eigenmatrix_left": _eigenmatrix_left, "SVD": _SVD, "singular_values": _singular_values, "QR": _QR,
    "cholesky": _cholesky, "is_positive_definite": _is_positive_definite,
    "norm": _norm, "numpy": _numpy, "is_symmetric": _is_symmetric,
}
