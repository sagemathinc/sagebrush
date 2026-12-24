"""The real and complex double fields RDF and CDF, as in Sage (machine
doubles, printed as Python prints floats: 0.3333333333333333, 1.0 + 2.0*I),
and numerical linear algebra for matrices over RDF, CDF, RR and CC
(determinants, inverses, eigenvalues and eigenvectors, SVD, QR) by numpy."""

import cmath
import math
import sys as _sys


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

from _parents import ParentMethods as _ParentMethods  # Sage's generic parent methods (defaults)
class RealDoubleField_(_ParentMethods):
    """RDF: real numbers as machine doubles.

    EXAMPLES::

        sage: RDF, RDF(1/3), RDF(2).sqrt()
        (Real Double Field, 0.3333333333333333, 1.4142135623730951)
    """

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
        try:
            self(x)
            return True
        except (TypeError, ValueError):
            return False


class RealDoubleElement(float):
    """An element of RDF.

    EXAMPLES::

        sage: x = RDF(2); x, x / 3, x.sqrt(), x^0.5
        (2.0, 0.6666666666666666, 1.4142135623730951, 1.414213562373095)
    """

    __slots__ = ()

    def prec(self):
        """Return the precision in bits.

        EXAMPLES::

            sage: RDF(-3).prec()
            53
        """
        return 53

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
        if type(o).__name__ == "MPolynomial":
            # (the polynomials' quotient, 0: self / o is a fraction)
            return NotImplemented
        return self / o

    def __rfloordiv__(self, o):
        return o / self if self._num(o) is not None else NotImplemented

    def __divmod__(self, o):
        if type(o).__name__ in ("RealNumberMP", "_RealLiteralMP"):
            o = RDF(o)
        elif self._num(o) is None:
            return NotImplemented
        return self / o, _sa().ZZ(0)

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
            if type(e).__name__ in ("ComplexDoubleElement", "Expression"):
                # (a symbolic exponent: the symbolic power, as Sage's RDF(1.5)^x is 1.5^x)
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
        return RealDoubleElement(math.log(x) if base is None else math.log(x) / math.log(float(base)))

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
        p = _sage_real._approx_prec(_sage_real.digits_to_prec(digits) if digits is not None else prec, 53)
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
        return _sage_poly._bracket_ring(self, names)

    def __new__(cls):
        if cls._instance is None:
            cls._instance = object.__new__(cls)
        return cls._instance

    def __repr__(self):
        return "Complex Double Field"

    def _latex_(self):
        return "\\Bold{C}"

    def __call__(self, re=0, im=None):
        """A complex double from a number or real and imaginary parts.

        EXAMPLES::

            sage: CDF(1/3, -1), CDF(I), CDF(2)
            (0.3333333333333333 - 1.0*I, 1.0*I, 2.0)
        """
        if im is not None:
            return ComplexDoubleElement(float(re), float(im))
        z = complex(re)
        return ComplexDoubleElement(z.real, z.imag)

    def gen(self, i=0):
        """I.

        EXAMPLES::

            sage: CDF.gen()
            1.0*I
        """
        return ComplexDoubleElement(0.0, 1.0)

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


def _logabs(x, y):
    """log |x + iy| as GSL computes it."""
    xa, ya = abs(x), abs(y)
    if xa >= ya:
        mx, u = xa, (ya / xa if xa else 0.0)
    else:
        mx, u = ya, xa / ya
    return math.log(mx) + 0.5 * math.log1p(u * u)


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

        sage: z = CDF(1, 2); z^2, z.abs(), z.arg(), z.conjugate()
        (-2.9999999999999987 + 4.0*I, 2.23606797749979, 1.1071487177940904, 1.0 - 2.0*I)
    """

    __slots__ = ("_z",)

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
        z = self._z
        if z == 0 and isinstance(e, int) and not isinstance(e, bool) and e < 0:
            # (Sage's integer powers of 0: 0^-1 is NaN, its inverse; 0^-2 and below are infinite (Codex's
            # final round on #9255), an even power +infinity and an odd one an infinity of the real part's
            # sign: CDF(-0.0)^-3 is -infinity, CDF(0, -0.0)^-3 +infinity (#14213). The parity is the
            # exponent's double's: from 2^53 every double is even, so CDF(-0.0)^-(2^53+1) is +infinity, and
            # an Integer past a double's range is +infinity too (Codex review of #15878). Before the
            # exponent's conversion, which such an Integer would overflow. Sage's Python int there raises
            # OverflowError; Sagebrush's Integer is Python's int, so both give the Integer's +infinity:
            # sage-tests/test_aa_zero_pow_b1876.deviations.md.)
            if e == -1:
                nan = float("nan")
                return ComplexDoubleElement(nan, nan)
            odd = e % 2 and e > -2 ** 53
            return ComplexDoubleElement(math.copysign(math.inf, z.real) if odd else math.inf, 0.0)
        w = self._c(e)
        if w is None:
            # (no number: the other operand's power, M.__rpow__)
            return NotImplemented
        if z == 0:
            # (as Sage: 0^0 is 1.0, also through an algebraic base, QQbar(0)^RDF(0); any power of 0
            # other than a negative integer one, above, is 0.0 (Codex review of #9255))
            if w == 0:
                return ComplexDoubleElement(1.0, 0.0)
            return ComplexDoubleElement(0.0, 0.0)
        # as Sage (GSL's gsl_complex_pow, with its log |z|)
        lr = _logabs(z.real, z.imag)
        th = math.atan2(z.imag, z.real)
        rho = math.exp(lr * w.real - w.imag * th)
        beta = th * w.real + w.imag * lr
        return ComplexDoubleElement(rho * math.cos(beta), rho * math.sin(beta))

    def __rpow__(self, b):
        return CDF(b) ** self

    def __eq__(self, o):
        if type(o).__name__ == "ndarray":
            return NotImplemented  # (the array answers for each of its values)
        if getattr(o, "_is_ffmatrix", False):
            return NotImplemented  # (the matrix compares: c == A as A == c)
        if type(o).__name__ == "Expression":
            return NotImplemented  # (a symbolic relation, CDF(1, 2) == x, not False)
        if type(o).__name__ in ("NumberFieldElement", "_RelativeElement", "_TowerElement"):
            return NotImplemented  # (the element knows its embedding: CDF(3) == K(3) as K(3) == CDF(3))
        if isinstance(o, (str, bytes)):
            return False  # (a string is never a number: CDF(1) == "1" is False, as Sage's, B1931)
        v = self._c(o)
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
        return RealDoubleElement(abs(self._z) ** 2)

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
        p = _sage_real.digits_to_prec(digits) if digits is not None else int(prec)
        return _sage_real.ComplexField(p)(self._z.real, self._z.imag)


CDF = ComplexDoubleField_()


# ------------------------------------------------------------------ numerical linear algebra

def _np():
    import numpy
    return numpy


def _is_complex_base(base):
    return base is CDF or type(base).__name__ in ("ComplexField_",) or repr(base).startswith("Complex")


def _finite_entries(M):
    """The numpy array of M (_array), or for a NaN or an infinity scipy's
    refusal (Sage's ValueError)."""
    return _finite(_array(M))


def _finite(a):
    if not _np().isfinite(a).all():
        raise ValueError("array must not contain infs or NaNs")
    return a


def _doubles_hold(M):
    """Whether the entries of M are far from
    the ends of the doubles' range: RR's exponents go much further, and
    RR(1e310) is an infinity in numpy, RR(1e-330) a zero."""
    if M._base is RDF or M._base is CDF:
        return True
    lo, hi = 2.0 ** -500, 2.0 ** 500
    a = abs(_array(M))
    if ((a > lo) & (a < hi)).all():
        return True
    for r in M._rows:
        for x in r:
            if x:
                a = float(abs(x))
                # (a NaN, or an infinity of the field itself, stays numpy's)
                if not lo < a < hi and a == a and not (a == math.inf and x == x + x):
                    return False
    return True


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
    if M._base is CDF:
        lu, perm, d = _complex_lu([list(c) for c in zip(*_array(M).tolist())], True)
        for i in range(n):
            d *= lu[i][i]
        return CDF(d)
    if _is_complex_base(M._base):
        # (no complex LU in this numpy: the field's own elimination)
        import _sage_ffmat
        piv, d = _sage_ffmat._echelon(M._rows, M._base, n, False)[1:]
        return d if len(piv) == n else M._base.zero()
    return _elt(M._base, np.linalg.det(_array(M)))


def _complex_lu(a, divide=False):
    """(LU, perm, sign) of the square matrix a of Python complex numbers (it
    is overwritten): partial pivoting by |re| + |im|, each column computed
    from dot products and then scaled by the pivot's reciprocal, as LAPACK's
    zgetrf does.  A singular matrix is one whose pivot is exactly 0, so the
    order of the roundings decides whether [[5, 3], [10, 6]] is one: this
    order agrees with Sage on every singular matrix tried.  divide: the
    column divided by the pivot instead (the determinant's LU)."""
    n = len(a)
    perm, sign = list(range(n)), 1.0
    for j in range(n):
        for i in range(n):
            s, r = 0j, a[i]
            for k in range(min(i, j)):
                s += r[k] * a[k][j]
            r[j] -= s
        p = max(range(j, n), key=lambda i: abs(a[i][j].real) + abs(a[i][j].imag))
        if p != j:
            a[p], a[j], perm[p], perm[j], sign = a[j], a[p], perm[j], perm[p], -sign
        t = a[j][j]
        if t:
            if divide or abs(t) < 2.0 ** -1021:
                for i in range(j + 1, n):
                    a[i][j] /= t
            else:
                t = 1 / t
                for i in range(j + 1, n):
                    a[i][j] *= t
    return a, perm, sign


def _complex_solve(a, b):
    """x with a x = b, for lists of rows of Python complex numbers (a is
    overwritten), or None where a pivot is exactly 0."""
    n = len(a)
    a, perm, _ = _complex_lu(a)
    if not all(a[i][i] for i in range(n)):
        return None
    x = [list(b[i]) for i in perm]
    for i in range(n):
        for k in range(i):
            t = a[i][k]
            if t:
                x[i] = [u - t * v for u, v in zip(x[i], x[k])]
    for i in range(n - 1, -1, -1):
        for k in range(i + 1, n):
            t = a[i][k]
            if t:
                x[i] = [u - t * v for u, v in zip(x[i], x[k])]
        x[i] = [u / a[i][i] for u in x[i]]
    return x


def _complex_solve_scaled(a, b):
    """_complex_solve of a and b with entries near the ends of the doubles'
    range (1e-310 x = 1e-310 passed through 1/1e-310): the rows and columns
    of a, and the columns of b, brought near 1 by powers of 2.  None too
    where x itself does not fit the doubles."""
    def top(xs):
        return max((math.frexp(abs(t))[1] for z in xs for t in (z.real, z.imag) if t), default=0)
    def by(z, k):
        return complex(math.ldexp(z.real, k), math.ldexp(z.imag, k))
    try:
        r = [top(row) for row in a]
        a = [[by(z, -e) for z in row] for e, row in zip(r, a)]
        c = [top(col) for col in zip(*a)]
        a = [[by(z, -e) for e, z in zip(c, row)] for row in a]
        g = [max((top([z]) - e for e, z in zip(r, col) if z), default=0) for col in zip(*b)]
        x = _complex_solve(a, [[by(z, -e - k) for k, z in zip(g, row)] for e, row in zip(r, b)])
        return None if x is None else [[by(z, k - e) for k, z in zip(g, row)] for e, row in zip(c, x)]
    except OverflowError:
        return None


# (primes p with a square root of -1 modulo p)
_SPLIT_PRIMES = ((2147483629, 1518275076), (2147483549, 895500278))


def _exactly_singular(a):
    """Whether the square matrix a of finite doubles, taken as the exact
    numbers they are, is singular: its rank modulo two primes near 2^31, with
    i a square root of -1.  Full rank modulo either is a proof that it isn't;
    a nonzero determinant that both divide has odds of about 2^-61."""
    n, cx = len(a), a.dtype.kind == "c"
    for p, i in _SPLIT_PRIMES:
        def mod(x):
            u, d = x.as_integer_ratio()
            return u * pow(d, -1, p)
        F = _sa().GF(p)
        rows = [[F((mod(z.real) + i * mod(z.imag) if cx else mod(z)) % p) for z in r] for r in a.tolist()]
        if _sa().matrix(F, n, n, [z for r in rows for z in r]).rank() == n:
            return False
    return True


def _refuse_singular_inverse(np, a, x):
    """numpy's error where a is exactly singular but the rounding of the
    elimination left no pivot 0, so that x is only rounding errors: the
    inverse of [[1, 2, 3], [4, 5, 6], [7, 8, 9]].  A singular a has
    |a| |x| > 1/(n^3 u) up to the growth in the elimination, so an x that
    is far from it needs no check."""
    if a.size and not len(a) ** 3 * float(abs(a).max()) * float(abs(x).max()) < 2.0 ** 40 and _exactly_singular(a):
        raise np.linalg.LinAlgError("Singular matrix")
    return x


def _refuse_singular_solution(np, a, x, b):
    """The same for a solution x of a x = b (b and x with a column for each
    right-hand side): an exactly singular a is refused unless x solves the
    system, to 2^-20 of the column of b: then b was consistent, and x is right."""
    if not x.size:
        return x
    n, eps = len(a), 2.0 ** -20
    with np.errstate(all="ignore"):
        size = abs(b).max(axis=0)
        slack = n * n * 2.0 ** -52 * abs(a).max() * abs(x).max(axis=0)
        if bool((abs(a @ x - b).max(axis=0) + slack <= eps * size).all()) or not _exactly_singular(a):
            return x
    from fractions import Fraction

    def parts(z):
        return Fraction(z.real), Fraction(z.imag)
    rows = [[parts(z) for z in r] for r in a.tolist()]
    if np.isfinite(x).all():
        for xs, bs, top in zip(x.T.tolist(), b.T.tolist(), size.tolist()):
            xs, bs, most = [parts(z) for z in xs], [parts(z) for z in bs], (Fraction(top) * Fraction(eps)) ** 2
            for r, (br, bi) in zip(rows, bs):
                re = sum((u * s - v * t for (u, v), (s, t) in zip(r, xs)), -br)
                im = sum((u * t + v * s for (u, v), (s, t) in zip(r, xs)), -bi)
                if re * re + im * im > most:
                    break
            else:
                continue
            break
        else:
            return x
    raise np.linalg.LinAlgError("Singular matrix")


def _inverse(M):
    np = _np()
    if not M.is_square():
        raise ArithmeticError("self must be a square matrix")
    if _is_complex_base(M._base):
        n, a, cdf = M.nrows(), _array(M).tolist(), M._base is CDF
        if not n or not cdf and _doubles_hold(M):
            return None
        x = (_complex_solve if cdf else _complex_solve_scaled)(a, [[complex(i == j) for j in range(n)] for i in range(n)])
        if x is None and not cdf:
            return None
        try:
            if x is None:
                raise np.linalg.LinAlgError("Singular matrix")
            return _from_array(M._base, _refuse_singular_inverse(np, _array(M), np.array(x, dtype=complex)))
        except np.linalg.LinAlgError:
            raise ZeroDivisionError("input matrix must be nonsingular") from None
    if not _doubles_hold(M):
        return None
    try:
        a = _array(M)
        return _from_array(M._base, _refuse_singular_inverse(np, a, np.linalg.inv(a)))
    except np.linalg.LinAlgError:
        if M._base is not RDF:
            return None
        raise ZeroDivisionError("input matrix must be nonsingular") from None


def _scalar_over(c, M):
    """c/M: X with X*M = c times the identity, by numpy's solve of M^T X^T =
    c I, as Sage solves it (2/M is exactly -4.0 where 2 times the inverse is
    -3.9999999999999996); numpy's LinAlgError when M is singular."""
    np = _np()
    A, I = _array(M).T, np.eye(M.nrows())
    _refuse_singular_inverse(np, A, np.linalg.solve(A, I))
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
    if _is_complex_base(M._base):
        s = _complex_singular_values(M)
        tol = max(M.nrows(), M.ncols()) * 2.0 ** -52 * s[0]
        return _sa().Integer(sum(1 for x in s if x > tol))
    return _sa().Integer(int(np.linalg.matrix_rank(_array(M))))


def _complex_singular_values(M):
    """The singular values of a complex matrix A + B i, those of the real
    [[A, -B], [B, A]], which has each of them twice."""
    np = _np()
    a = _array(M)
    s = np.linalg.svd(np.block([[a.real, -a.imag], [a.imag, a.real]]), compute_uv=False).tolist()
    return s[::2]


def _eig(np, a):
    """eigenvalues and eigenvectors: real where they are real, as Sagebrush's
    numpy gives them (np.linalg._eig); NumPy's own eig under CPython and for
    complex matrices"""
    if a.dtype.kind == "c":
        return np.linalg.eig(a)
    f = getattr(np.linalg, "_eig", None)
    return f(a) if f is not None else np.linalg.eig(a)


def _no_generalized(args, kwds):
    # A v = lambda B v (Sage: LAPACK's generalized problem) is refused rather
    # than B ignored: eigenmatrix_right(B) gave the eigenvalues of A alone;
    # the refusal in _sage_matrix_more, loaded on first use
    other = args[0] if args else kwds.get("other")
    if other is not None:
        import _sage_matrix_more
        _sage_matrix_more.refuse_generalized_numeric()


def _field_eigenvalues(M, args, kwds):
    """The eigenvalues over an inexact field that is not of doubles: Sage's
    arguments (extend, algorithm), its fields and its order.  By default they
    are in ComplexField(64) at any precision of the matrix; algorithm='flint'
    and 'mpmath' give the matrix's own precision, 'pari' real numbers."""
    names = ("extend", "algorithm")
    if len(args) > 2:
        raise TypeError("eigenvalues() takes at most 2 positional arguments (%d given)" % len(args))
    for k in kwds:
        if k not in names or names.index(k) < len(args):
            raise TypeError("eigenvalues() got an unexpected keyword argument '%s'" % k)
    opts = dict(zip(names, args), **kwds)
    extend, algorithm = opts.get("extend", True), opts.get("algorithm")
    if hasattr(extend, "nrows"):
        _no_generalized((extend,), {})
    if len(args) > 1 or "extend" in kwds:
        if extend is None and algorithm is not None:
            raise TypeError("Argument 'extend' has incorrect type (expected bool, got NoneType)")
        if algorithm is not None and not isinstance(algorithm, str):
            raise TypeError("Argument 'algorithm' has incorrect type (expected str, got %s)" % type(algorithm).__name__)
    if algorithm not in (None, "flint", "mpmath", "pari"):
        raise ValueError("algorithm value not recognized")
    if not M.is_square():
        raise ValueError("matrix must be square, not %s x %s" % (M.nrows(), M.ncols()))
    prec = int(M._base.precision())
    out = _precise_spectrum(M, prec if algorithm in ("flint", "mpmath") else 64 if algorithm is None else -(-prec // 64) * 64)
    if algorithm is None:
        return out
    if _is_complex_base(M._base) and (algorithm != "pari" or any(x.imag() for r in M._rows for x in r)):
        return out  # (all of them are in the field)
    real = [x for x in out if x.is_real()]
    if algorithm == "pari":
        if _is_complex_base(M._base) or extend and len(real) < len(out):
            raise NotImplementedError("eigenvalues(algorithm='pari') of a matrix with complex eigenvalues is not available in sagebrush yet")
        return [x.real() for x in real]
    return out if extend else real


# (seconds in mpmath's Python: past these sizes a 53-bit matrix goes to
# numpy's doubles; a matrix of higher precision takes the time it needs)
_PRECISE_EIG_MAX, _PRECISE_SVD_MAX = 10, 20


def _precise_entries(M):
    """(rows of mpmath numbers, whether all are real, the precision to work
    in): 256 bits beyond the result's 64, or the entries', and beyond the
    entries' spread, so that a small eigenvalue beside a large one has all
    its digits, and so has one of multiplicity 3."""
    from mpmath import mp
    prec = max(64, int(M._base.precision()))
    cx, lo, hi, parts = _is_complex_base(M._base), None, None, []
    for r in M._rows:
        row = []
        for x in r:
            z = []
            for t in ((x.real(), x.imag()) if cx else (x,)):
                if not t:
                    t = mp.zero
                elif t != t or t == t + t:
                    raise ValueError("cannot convert NaN or infinity to Pari float")
                else:
                    raw = getattr(t, "_mpf_", None)
                    with mp.workprec(prec):
                        t = mp.mpf(float(t)) if raw is None else mp.make_mpf(raw)
                    e = int(mp.mag(t))
                    lo, hi = (e, e) if lo is None else (min(lo, e), max(hi, e))
                z.append(t)
            row.append(z)
        parts.append(row)
    spread = (hi - lo) if parts and hi is not None else 0
    if spread > 8192:
        raise NotImplementedError("eigenvalues and singular values of a matrix whose entries' exponents are more than 8192 apart are not available in sagebrush yet")
    real = not any(z[1] for r in parts for z in r) if cx else True
    # (make_mpc keeps every bit: mpc() rounds to mpmath's current precision, 53 bits here)
    rows = [[z[0] if real else mp.make_mpc((z[0]._mpf_, z[1]._mpf_)) for z in r] for r in parts]
    return rows, real, prec + 256 + spread, hi or 0


def _precise_spectrum(M, prec):
    """The eigenvalues in ComplexField(prec), the real ones first."""
    import _sage_real
    n, K = M.nrows(), _sa().ComplexField(prec)
    R = _sa().RealField(prec)
    rows, real, work, top = _precise_entries(M)
    if n > _PRECISE_EIG_MAX and int(M._base.precision()) <= 53:
        out = [K(complex(x)) for x in _eig(_np(), _array(M))[0].tolist()]
    elif not n:
        return []
    else:
        from mpmath import mp
        from mpmath.libmp import mpf_pos
        with mp.workprec(work):
            hermitian = all(rows[i][j] == mp.conj(rows[j][i]) for i in range(n) for j in range(i + 1))
            w = mp.eig(mp.matrix(rows), left=False, right=False) if n > 1 else [rows[0][0]]
            # (what the working precision cannot tell from 0; an imaginary part of a real matrix's eigenvalue also
            # where the eigenvalue is a multiple one, whose error is a root of the unit)
            tiny = mp.ldexp(1, top - work + 60)
            flat = mp.ldexp(1, top - (work - max(0, work - prec - 320)) // 3) if real else tiny
            out = []
            for z in w:
                re, im = mp.re(z), mp.im(z)
                re = mp.zero if abs(re) < tiny else re
                im = mp.zero if hermitian or abs(im) < flat else im
                re, im = (mpf_pos(t._mpf_, prec, "n") for t in (re, im))
                if prec == 53:  # (CC holds doubles)
                    out.append(K(complex(mp.make_mpf(re), mp.make_mpf(im))))
                else:
                    out.append(K(_sage_real._from_mpf(R, re), _sage_real._from_mpf(R, im)))
    return sorted(out, key=lambda z: (not z.is_real(), abs(z.imag()), z.real(), z.imag()))


def _precise_singular_values(M):
    """The singular values over an inexact field that is not of doubles, in
    RealField(64), ascending, one for each row (Sage's; a row more than the
    rank gives 0)."""
    import _sage_real
    m, n, R = M.nrows(), M.ncols(), _sa().RealField(64)
    rows, real, work, top = _precise_entries(M)
    k = min(m, n)
    if not k:
        out = []
    elif k > _PRECISE_SVD_MAX and int(M._base.precision()) <= 53:
        out = [R(x) for x in (_complex_singular_values(M) if _is_complex_base(M._base)
                              else _np().linalg.svd(_array(M), compute_uv=False).tolist())]
    else:
        from mpmath import mp
        from mpmath.libmp import mpf_pos
        with mp.workprec(work):
            if m < n:
                rows = [list(r) for r in zip(*rows)]
            s = (mp.svd_r if real else mp.svd_c)(mp.matrix(rows), compute_uv=False) if k > 1 else [mp.sqrt(mp.fsum(abs(r[0]) ** 2 for r in rows))]
            tiny = mp.ldexp(1, top - work + 60)
            out = [_sage_real._from_mpf(R, mpf_pos((mp.zero if x < tiny else x)._mpf_, 64, "n")) for x in s]
    return sorted([R(0)] * (m - k) + out)


def _eigenvalue_options(M, args, kwds):
    """(algorithm, tol, homogeneous) from the arguments of eigenvalues over
    RDF and CDF, as Sage reads them; they were all ignored."""
    if len(args) > 1:
        raise TypeError("eigenvalues() takes at most 1 positional argument (%d given)" % len(args))
    for k in kwds:
        if k not in ("other", "algorithm", "tol", "homogeneous"):
            raise TypeError("eigenvalues() got an unexpected keyword argument '%s'" % k)
    algorithm, tol = kwds.get("algorithm", "default"), kwds.get("tol")
    if algorithm not in ("default", "symmetric", "hermitian"):
        raise ValueError("algorithm must be 'default', 'symmetric', or 'hermitian', not %s" % (algorithm,))
    if algorithm == "symmetric" and M._base is CDF and M.is_square() and any(complex(x).imag for r in M._rows for x in r):
        raise TypeError("cannot apply symmetric algorithm to matrix with complex entries")
    if tol is not None:
        try:
            t = float(tol)
        except (TypeError, ValueError):
            raise TypeError("tolerance parameter must be a real number, not %s" % (tol,)) from None
        if not t >= 0:
            raise ValueError("tolerance parameter must be positive, not %s" % t)
        tol = t
    return algorithm, tol, bool(kwds.get("homogeneous", False))


def _grouped(ws, tol):
    """[(mean, how many)]: each value in turn joins the first group whose mean
    is less than tol away, else starts one, as Sage groups them."""
    groups = []
    for w in ws:
        for g in groups:
            if abs(sum(g[1:], g[0]) / len(g) - w) < tol:
                g.append(w)
                break
        else:
            groups.append([w])
    Z = _sa().Integer
    return [(sum(g[1:], g[0]) / len(g), Z(len(g))) for g in groups]


def _hermitian_eigenvalues(M, a):
    """The eigenvalues, ascending, of the symmetric or hermitian matrix with
    the lower triangle of a, M's array (the upper one is not read, as
    LAPACK's)."""
    np = _np()
    if a.dtype.kind != "c":
        return np.linalg.eigvalsh(a).tolist()
    # (A + B i hermitian: the real symmetric [[A, -B], [B, A]] has each of its eigenvalues twice)
    a = np.tril(a, -1)
    a = a + a.conj().T + np.diag([complex(M._rows[i][i]).real for i in range(M.nrows())])
    return np.linalg.eigvalsh(np.block([[a.real, -a.imag], [a.imag, a.real]])).tolist()[::2]


def _eigenvalues(M, *args, **kwds):
    """The eigenvalues, in the order LAPACK gives them; over RR, CC and the
    fields of other precisions _field_eigenvalues."""
    if M._base is not RDF and M._base is not CDF:
        return _field_eigenvalues(M, args, kwds)
    algorithm, tol, homogeneous = _eigenvalue_options(M, args, kwds)
    _no_generalized(args, kwds)
    if not M.is_square():
        raise ValueError("matrix must be square, not %s x %s" % (M.nrows(), M.ncols()))
    a = _finite_entries(M)
    if algorithm != "default":
        F = RealDoubleElement if M._base is RDF else CDF
        out = [F(x) for x in (_hermitian_eigenvalues(M, a) if M.nrows() else [])]
    else:
        out = _plain_eigenvalues(M, a)
    if homogeneous:
        return [(x, RDF(1)) for x in out]
    return out if tol is None else _grouped(out, tol)


def _plain_eigenvalues(M, a):
    np = _np()
    w = _eig(np, a)[0]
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
    a = _square_finite(M)
    np = _np()
    w, v = _eig(np, a)
    return _pairs(M, w, v)


def _eigenvectors_left(M, *args, **kwds):
    _no_generalized(args, kwds)
    a = _square_finite(M)
    np = _np()
    w, v = _eig(np, a.T)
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


def _square_finite(M):
    if not M.is_square():
        raise ArithmeticError("self must be a square matrix")
    return _finite_entries(M)


def _eigenmatrix_checks(M):
    """Sage's errors for an eigenmatrix: a non-square matrix, then an empty
    one (its IndexError), then a NaN or an infinity (scipy's ValueError)."""
    if not M.is_square():
        raise ArithmeticError("self must be a square matrix")
    if M.nrows() == 0:
        raise IndexError("list index out of range")
    _finite_entries(M)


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
    u, s, vh = np.linalg.svd(_finite_entries(M))
    m, n = M.nrows(), M.ncols()
    S = np.zeros((m, n))
    for i, x in enumerate(s.tolist()):
        S[i][i] = x
    V = vh.conj().T if _is_complex_base(M._base) else vh.T
    return _from_array(M._base, u), _from_array(M._base, S), _from_array(M._base, V)


def _singular_values(M, *args, **kwds):
    if M._base is not RDF and M._base is not CDF:
        if args or kwds:
            raise TypeError("singular_values() takes no arguments over %r" % (M._base,))
        return _precise_singular_values(M)
    return _double_singular_values(M, *args, **kwds)


def _double_singular_values(M, eps=None):
    """The singular values over RDF and CDF, descending; those of at most eps
    as 0 (Sage's eps='auto': the larger dimension times 2^-52 times the
    largest)."""
    np = _np()
    if eps is not None and eps != "auto":
        eps = float(eps)
    a = _finite_entries(M)
    if _is_complex_base(M._base):
        s = _complex_singular_values(M) if M.nrows() and M.ncols() else []
    else:
        s = np.linalg.svd(a, compute_uv=False).tolist()
    if eps == "auto":
        eps = max(M.nrows(), M.ncols()) * 2.0 ** -52 * s[0] if s else 0.0
    return [RealDoubleElement(0.0 if eps is not None and x <= eps else x) for x in s]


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


def _reflector_dot(x, v):
    # (a plain dot product: LAPACK builds differ in their summation order,
    # so the last bits of a QR are not reproducible across machines anyway)
    return math.fsum(a * b for a, b in zip(x, v))


def _real_qr(M):
    """Unblocked Householder QR (Golub and Van Loan, Matrix Computations).
    Use the LAPACK convention H = I - tau v v^T with v[0] = 1 and
    identity reflectors for columns already zero below the diagonal."""
    from _sage_ffmat import FFMatrix
    m, n = M.dimensions()
    R = [[float(x) for x in row] for row in M._rows]
    Q = [[float(i == j) for j in range(m)] for i in range(m)]
    reflectors = []

    def apply(B, width, k, v, tau):
        for j in range(k + 1, width):
            d = _reflector_dot([B[i][j] for i in range(k, m)], v)
            scale = -tau * d
            for i in range(k, m):
                B[i][j] += v[i-k] * scale

    for k in range(min(m, n)):
        a = R[k][k]
        tail = [R[i][k] for i in range(k + 1, m)]
        # A power of two keeps the reflector unchanged. Scale before
        # taking the norm so even the smallest subnormal retains its
        # direction, and neither a - beta nor its reciprocal overflows.
        peak = max(map(abs, tail), default=0.0)
        if not peak:
            for i in range(k + 1, m):
                Q[i][k] = -0.0 * R[i][k]
            continue
        exponent = math.frexp(max(abs(a), peak))[1]
        a = math.ldexp(a, -exponent)
        tail = [math.ldexp(t, -exponent) for t in tail]
        norm = math.hypot(*tail)
        hi, lo = max(abs(a), norm), min(abs(a), norm)
        ratio = lo / hi
        beta = -math.copysign(hi * math.sqrt(1.0 + ratio * ratio), a)
        tau = (beta - a) / beta
        inv = 1.0 / (a - beta)
        v = [1.0] + [t * inv for t in tail]
        R[k][k] = math.ldexp(beta, exponent)
        for i in range(k + 1, m):
            R[i][k] = 0.0
        reflectors.append((k, v, tau))
        apply(R, n, k, v, tau)
    for k, v, tau in reversed(reflectors):
        apply(Q, m, k, v, tau)
        Q[k][k] = 1.0 - tau
        for i in range(k + 1, m):
            Q[i][k] = -tau * v[i-k]
    return FFMatrix(RDF, Q, m), FFMatrix(RDF, R, n)


def _QR(M):
    _finite_entries(M)
    if M._base is RDF:
        from _sage_ffmat import _admit_size
        from _sage_matrix import _allocation_allowance, _SLOT_BYTES
        m, n = M.dimensions()
        _admit_size(RDF, m, m + n)
        if m * (m + n) * min(m, n) <= _allocation_allowance() // _SLOT_BYTES:
            return _real_qr(M)
    np = _np()
    q, r = np.linalg.qr(_finite_entries(M), mode="complete")
    return _from_array(M._base, q), _from_array(M._base, r)


def _norm(M, p=2):
    np = _np()
    a = _array(M)
    if p == "frob":
        return RealDoubleElement(float(np.linalg.norm(a, "fro")))
    from _sage_ffmat import _inf_sign
    sign = _inf_sign(p)
    if not sign:
        # (a string or a fraction reached numpy, which has names of its own)
        try:
            n = int(p)
            whole = isinstance(p, str) or n == p
        except (TypeError, ValueError):
            whole = False
        if not whole:
            raise ValueError("matrix norm 'p' must be +/- infinity, 'frob' or an integer, not %s" % (p,))
        if n not in (-2, -1, 1, 2):
            raise ValueError("matrix norm integer values of 'p' must be -2, -1, 1 or 2, not %s" % (p,))
        p = n
        if _is_complex_base(M._base) and p in (2, -2) and M.nrows() and M.ncols():
            s = _complex_singular_values(M)
            return RealDoubleElement(s[0] if p == 2 else s[-1])
    return RealDoubleElement(float(np.linalg.norm(a, sign * np.inf if sign else p)))


def _solve_right(M, b):
    """x with M x = b for a square M, None where the caller's own elimination
    has to do it: a system over CC, entries of RR far outside the doubles'
    range, a matrix over RR that numpy calls singular (the system may have
    solutions).  Over RDF and CDF a matrix
    that is not square gives the least squares solution of smallest norm, as
    Sage's."""
    np = _np()
    import _sage_ffmat
    double = M._base is RDF or M._base is CDF
    many = isinstance(b, _sage_ffmat.FFMatrix)
    if not M.is_square():
        return _least_squares(M, b, many)
    if not M.nrows():
        return _sa().matrix(M._base, 0, b.ncols()) if many else _sa().vector(M._base, [])
    if _is_complex_base(M._base):
        rhs = [[complex(t) for t in r] for r in (b._rows if many else zip(b))]
        a = _array(M)
        if double:
            _finite(a)
            _finite(np.array([t for r in rhs for t in r], dtype=complex))
            x = _complex_solve(a.tolist(), rhs)
            if x is None:
                raise np.linalg.LinAlgError("Singular matrix")
        else:
            if _doubles_hold(M) and _doubles_hold(_sage_ffmat.FFMatrix(M._base, [list(r) for r in (b._rows if many else zip(b))], len(rhs[0]))):
                return None
            x = _complex_solve_scaled(a.tolist(), rhs)
            if x is None:
                return None
        x = _refuse_singular_solution(np, a, np.array(x, dtype=complex), np.array(rhs, dtype=complex))
        if many:
            return _from_array(M._base, x)
        return _sa().vector(M._base, [_elt(M._base, t) for (t,) in x.tolist()])
    if double:
        _finite_entries(M)
        _finite(np.array([float(t) for r in (b._rows if many else [b]) for t in r]))
    elif not _doubles_hold(M) or not _doubles_hold(_sa().matrix(M._base, b._rows if many else [list(b)])):
        return None
    try:
        return _solve_square(np, M, b, many)
    except np.linalg.LinAlgError:
        if double:
            raise
        return None


def _least_squares(M, b, many):
    np = _np()
    cx = _is_complex_base(M._base)
    if many:
        rhs = _finite_entries(b)
    else:
        rhs = _finite(np.array([complex(t) if cx else float(t) for t in b], dtype=complex if cx else float))
    a = _finite_entries(M)
    n = M.ncols()
    if not n or not M.nrows():
        x = np.zeros((n, b.ncols()) if many else (n,))
    else:
        # (the cutoff is the rounding unit whatever the dimensions, as Sage's: 5e-16 beside 1 counts)
        x = np.linalg.lstsq(a, rhs, rcond=2.0 ** -52)[0]
    if many:
        return _from_array(M._base, x)
    return _sa().vector(M._base, [_elt(M._base, t) for t in x.tolist()])


def _solve_square(np, M, b, many):
    a = _array(M)
    if many:
        rhs = _array(b)
        return _from_array(M._base, _refuse_singular_solution(np, a, np.linalg.solve(a, rhs), rhs))
    rhs = np.array([[float(t)] for t in b])
    x = _refuse_singular_solution(np, a, np.linalg.solve(a, rhs), rhs)
    return _sa().vector(M._base, [_elt(M._base, t) for (t,) in x.tolist()])


def _numpy(M, dtype=None):
    return _array(M)


def _is_symmetric(M, tol=0):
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
