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

class RealDoubleField_:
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
        return _sage_poly.PolynomialRing(self, names)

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
            y = float(e)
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

    def is_integer(self):
        """Whether an integer.

        EXAMPLES::

            sage: RDF(2).is_integer(), RDF(2.5).is_integer()
            (True, False)
        """
        return float(self).is_integer()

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

class ComplexDoubleField_:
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
        return _sage_poly.PolynomialRing(self, names)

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

    def __init__(self, re, im=0.0):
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
        if z == 0:
            return ComplexDoubleElement(0.0, 0.0)
        w = self._c(e)
        # as Sage (GSL's gsl_complex_pow, with its log |z|)
        lr = _logabs(z.real, z.imag)
        th = math.atan2(z.imag, z.real)
        rho = math.exp(lr * w.real - w.imag * th)
        beta = th * w.real + w.imag * lr
        return ComplexDoubleElement(rho * math.cos(beta), rho * math.sin(beta))

    def __rpow__(self, b):
        return CDF(b) ** self

    def __eq__(self, o):
        if getattr(o, "_is_ffmatrix", False):
            return NotImplemented  # (the matrix compares: c == A as A == c)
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

            sage: CDF(0, 1).arg()
            1.5707963267948966
        """
        return RealDoubleElement(cmath.phase(self._z))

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
    # complex, before tolist() or any element is made: daybreak2's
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
    return _elt(M._base, np.linalg.det(_array(M)))


def _inverse(M):
    np = _np()
    if not M.is_square():
        raise ArithmeticError("self must be a square matrix")
    return _from_array(M._base, np.linalg.inv(_array(M)))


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
    other = args[0] if args else kwds.get("other")
    if other is not None:
        import _sage_matrix_more
        _sage_matrix_more.refuse_generalized_numeric()


# Sage's numerical matrices are of two kinds.  Over RDF and CDF they are
# Matrix_double_dense: eigenvalues, SVD, QR, LU, solutions, norms and
# condition numbers by SciPy's LAPACK, which first checks that the entries
# are finite.  Over RR, CC and RealField(p) they are generic matrices:
# solutions by Gaussian elimination in the field's own arithmetic,
# eigenvalues from PARI, and no QR, LU or condition number.

_NONFINITE = "array must not contain infs or NaNs"
_SINGULAR = "A singular matrix detected: slice(s) [0] are singular."


def _dd(M):
    """Whether M is over RDF or CDF (Sage's Matrix_double_dense)."""
    return M._base is RDF or M._base is CDF


def _finite(*arrays):
    # (SciPy's check_finite, which Sage's LAPACK calls have)
    np = _np()
    for a in arrays:
        if a.size and not bool(np.isfinite(a).all()):
            raise ValueError(_NONFINITE)


def _frozen(*ms):
    # (Sage's factors are immutable: they are cached)
    for m in ms:
        m.set_immutable()
    return ms


def _cx(a):
    return a.dtype.kind == "c"


def _embed(a):
    """A complex array a as the real [[Re a, -Im a], [Im a, Re a]]: its
    solutions, inverse and singular values (each twice) are a's, so the
    real kernels answer for complex matrices."""
    np = _np()
    return np.vstack([np.hstack([a.real, -a.imag]), np.hstack([a.imag, a.real])])


def _solve_array(a, b):
    """x with a x = b: an LU solve for a square a (Sage's LinAlgError when
    it is singular), else the minimum-norm least squares solution (SciPy's
    lstsq: singular values below eps times the largest count as zero)."""
    np = _np()
    n = a.shape[1]
    cx = _cx(a) or _cx(b)
    if cx:
        a, b = _embed(a.astype(complex)), np.vstack([b.real, b.imag])
    if a.shape[0] != a.shape[1]:
        x = _lstsq(a, b)
        return x[:n] + 1j * x[n:] if cx else x

    def solve(a, b):
        try:
            return np.linalg.solve(a, b)
        except np.linalg.LinAlgError:
            raise np.linalg.LinAlgError(_SINGULAR)
    x = solve(a, b)
    if not bool(np.isfinite(x).all()):
        # (a nonfinite solution of finite input: the kernels' sums of squares
        # overflowed or underflowed at the ends of the doubles' range; again
        # with a and each column of b scaled by a power of 2 to entries of
        # about 1, which changes no solution's digits)
        ea = _exponent(a) or 0
        cols = []
        for j in range(b.shape[1]):
            c = b[:, j:j + 1]
            ec = _exponent(c) or 0
            cols.append(_ldexp(solve(_ldexp(a, -ea), _ldexp(c, -ec)), ec - ea))
        x = np.hstack(cols)
    return x[:n] + 1j * x[n:] if cx else x


def _lstsq(a, b):
    """The minimum-norm least squares solution of the real a x = b, as
    SciPy's lstsq (singular values not above eps times the largest count
    as 0): numpy.linalg.lstsq's (which scales b with a), and where that
    isn't finite (its intermediates past the doubles' range: [[1e-300],
    [0]] x = [1e-300, 1e300], or [[2], [2]] x = [1.5e308, 1.5e308]) the
    same solution V (U^T b / s) in a wider exponent range (_lstsq_wide).
    numpy's lstsq scales a and b by 2^k (a's largest entry near 1) when
    that entry is outside (2^-500, 2^500): where this brings an entry of b
    within 2^53 of the doubles' smallest normal, a component may be lost
    ([[1e300, 0], [0, 1e285], [0, 0]] x = [0, 1e-30, 0] gave 0 for
    1e-315), and the wide solution's components are taken where numpy's
    differ from them."""
    import math
    np = _np()
    x = np.linalg.lstsq(a, b, rcond=np.finfo(float).eps)[0]
    if not bool(np.isfinite(x).all()):
        return _lstsq_wide(a, b)
    big = float(np.max(np.abs(a))) if a.size else 0.0
    k = 0 if big == 0 or 2.0 ** -500 < big < 2.0 ** 500 else -math.frexp(big)[1]
    small = [abs(t) for r in b.tolist() for t in r if t]
    if small and min(small) < 2.0 ** (-969 - k):
        w = _lstsq_wide(a, b)
        x = np.where(np.abs(x - w) <= 2.0 ** -40 * np.abs(w), x, w)
    return x


def _wide_dot(row, vec):
    """sum row[i] vec[i], vec's entries pairs (m, e) for m 2^e, as such a
    pair: each sum scaled by its largest term's power of 2, so nothing
    overflows; where a term is too far below the largest for that (the
    2^-950 of 2^200 - 2^200 + 2^-950), the exact sum, rounded once."""
    import math
    terms = [(r * m, e + math.frexp(r * m)[1]) for r, (m, e) in zip(row, vec) if r and m]
    if not terms:
        return 0.0, 0
    top, low = max(e for t, e in terms), min(e for t, e in terms)
    if low > top - 1021:
        return math.fsum(math.ldexp(t, e - math.frexp(t)[1] - top) for t, e in terms), top
    from fractions import Fraction
    s = sum(int(math.ldexp(math.frexp(t)[0], 53)) << (e - low) for t, e in terms)
    n = abs(s).bit_length()
    return (float(Fraction(s, 1 << n)), n + low - 53) if s else (0.0, 0)


def _lstsq_wide(a, b):
    """V (U^T b / s) from the SVD of a scaled by a power of 2, each sum
    carried with its own power of 2 (_wide_dot): neither a right-hand side
    of entries of mixed sizes nor one near the doubles' largest loses a
    component or overflows before the solution itself does."""
    import math
    np = _np()
    ea = _exponent(a)
    if ea is None:
        return np.zeros((a.shape[1], b.shape[1]))
    u, s, vh = np.linalg.svd(_ldexp(a, -ea), full_matrices=False)
    s = s.tolist()
    keep = [i for i, t in enumerate(s) if t > np.finfo(float).eps * s[0]]
    U = u[:, keep].T.tolist()
    V = vh[keep, :].T.tolist()
    out = []
    for col in b.T.tolist():
        bv = [math.frexp(t) for t in col]
        y = []
        for k, i in enumerate(keep):
            m, e = _wide_dot(U[k], bv)
            y.append((m / s[i], e))
        xs = []
        for row in V:
            m, e = _wide_dot(row, y)
            try:
                xs.append(math.ldexp(m, e - ea))
            except OverflowError:
                xs.append(math.copysign(float("inf"), m))
        out.append(xs)
    return np.array(out).T.reshape((a.shape[1], b.shape[1]))


def _exponent(a):
    """e with 2^e <= the largest |entry| < 2^(e + 1) of the finite real array a; None when a is 0."""
    import math
    big = max((abs(t) for r in a.tolist() for t in r), default=0.0)
    return math.frexp(big)[1] - 1 if big else None


def _ldexp(a, e):
    # (a times 2^e, in steps that stay in the doubles' range)
    while e:
        s = max(-1000, min(1000, e))
        a = a * (2.0 ** s)
        e -= s
    return a


def _svals(a):
    """The singular values of a, largest first.  Those the SVD kernel gives
    at most 2 max(m, n) eps times the largest (where its deflation test,
    absolute rather than LAPACK's relative one, makes a value 0: the 0.707
    of [[1e100, 1e100], [0, 1]]) are recomputed by Householder
    bidiagonalization and bisection on the bidiagonal
    (_bidiagonal_svals), which, as LAPACK's bidiagonal SVD, keeps their
    relative accuracy, where they are above the bound on the
    bidiagonalization's rounding (else, as [1, 2, 3; 4, 5, 6; 7, 8, 9]'s
    0, the kernel's); the others are the kernel's."""
    np = _np()
    e = _embed(a) if _cx(a) else a
    s = np.linalg.svd(e, compute_uv=False).tolist()
    thr = 2 * max(e.shape) * 2.0 ** -52 * s[0] if s else 0.0
    if s and s[0] > 0 and s[-1] <= thr:
        k = _exponent(e)
        t, err = _bidiagonal_svals(_ldexp(e, -k))  # (for entries of about 1)
        # (a value past the doubles' range, the 2e308 of [[1e308, 1e308], [1e308, 1e308]], as the kernel's +inf)
        s = [_ldexp_inf(y, k) if x <= thr and y > 4 * err else x for x, y in zip(s, t)]
    return s[::2] if _cx(a) else s


def _ldexp_inf(y, k):
    """y 2^k, +-inf past the doubles' range (math.ldexp's OverflowError)."""
    import math
    try:
        return math.ldexp(y, k)
    except OverflowError:
        return math.copysign(float("inf"), y)


def _householder(x):
    """(beta, v, tau) of LAPACK's dlarfg for the real vector x: (I - tau v
    v^T) x = beta e_1 with v[0] = 1; tau = 0 (no reflection) when x[1:] is
    0."""
    import math
    np = _np()
    alpha = float(x[0])
    xnorm = float(np.linalg.norm(x[1:])) if len(x) > 1 else 0.0
    if xnorm == 0:
        return alpha, None, 0.0
    beta = -math.copysign(math.hypot(alpha, xnorm), alpha)
    v = x / (alpha - beta)
    v[0] = 1.0
    return beta, v, (beta - alpha) / beta


def _bidiagonal_svals(a):
    """(the singular values of the real array a (entries at most about 1),
    largest first, and a bound on the error that rounding in reducing a to
    B adds to them, 0 when every reflection was the identity): a reduced to an upper bidiagonal B by Householder
    reflections from the left and the right (as LAPACK's dgebrd; an entry
    already 0 below the diagonal stays exactly 0), then all of B's singular
    values at once by bisection on Sturm counts of the Golub-Kahan matrix
    [[0, B^T], [B, 0]] (zero diagonal; off-diagonals d1, e1, d2, ..., dn),
    which determine them to high relative accuracy (Demmel and Kahan,
    1990): at most about 1100 / 32 + 64 counts, each 2 n vector steps.
    (A reflection of k entries applied to a block S changes S by at most
    4 k eps ||S||_F through rounding: the sum of these bounds the
    singular values' error, Weyl's.)"""
    np = _np()
    A = np.array(a.T if a.shape[0] < a.shape[1] else a, dtype=float)
    m, n = A.shape
    b = []
    err = 0.0
    for i in range(n):
        beta, v, tau = _householder(A[i:, i].copy())
        b.append(abs(beta))
        if tau and i + 1 < n:
            S = A[i:, i + 1:]
            err += 4 * len(v) * 2.0 ** -52 * float(np.linalg.norm(S))
            A[i:, i + 1:] = S - tau * np.outer(v, v @ S)
        if i + 1 < n:
            beta, v, tau = _householder(A[i, i + 1:].copy())
            b.append(abs(beta))
            if tau and i + 1 < m:
                S = A[i + 1:, i + 1:]
                err += 4 * len(v) * 2.0 ** -52 * float(np.linalg.norm(S))
                A[i + 1:, i + 1:] = S - tau * np.outer(S @ v, v)
    tiny, pivmin = 2.0 ** -1040, 2.0 ** -1022  # (below tiny, 0: mid stays a nonzero double)
    lo = np.zeros(n)
    hi = np.full(n, 2 * max(b) * (1 + 2.0 ** -40) + 2.0 ** -1000)
    # (the i-th smallest singular value is at least x when fewer than n + i
    # + 1 of the Golub-Kahan matrix's eigenvalues, +-sigma, are below x)
    target = np.array([float(n + i) for i in range(n)])
    for _ in range(400):
        live = (hi - lo > 2.0 ** -53 * hi) & (hi > tiny)
        if not bool(live.any()):
            break
        # (from 0 down by 2^32 at a time, then geometric to a factor of 2, then halving)
        mid = np.where(lo == 0, hi * 2.0 ** -32, np.where(hi > 2 * lo, np.sqrt(lo) * np.sqrt(hi), (lo + hi) / 2))
        q = -mid
        count = (q < 0).astype(float)
        for t in b[:2 * n - 1]:
            q = np.where(q == 0, -pivmin, q)
            q = -mid - t * (t / q)
            count = count + (q < 0)
        above = count <= target
        lo = np.where(live & above, mid, lo)
        hi = np.where(live & ~above, mid, hi)
    return sorted((0.0 if h <= tiny else (l + h) / 2 for l, h in zip(lo.tolist(), hi.tolist())), reverse=True), err


def _inv_array(a):
    np = _np()
    if not _cx(a):
        return np.linalg.inv(a)
    n = a.shape[0]
    e = np.linalg.inv(_embed(a))
    return e[:n, :n] + 1j * e[n:, :n]


def _eigh_values(a):
    """The eigenvalues of the Hermitian matrix in a's lower triangle (and
    the real parts of its diagonal), ascending, as LAPACK's eigh."""
    np = _np()
    if not _cx(a):
        return np.linalg.eigvalsh(a).tolist()
    low = np.tril(a, -1)
    h = low + low.conj().T + np.diag(a.diagonal().real)
    return np.linalg.eigvalsh(_embed(h)).tolist()[::2]


def _scalar(cls, z):
    z = complex(z)
    return CDF(z.real, z.imag) if cls is CDF else RDF(z.real)


def _zero(base, m, n):
    import _sage_ffmat
    _sage_ffmat._admit_size(base, m, n)
    z = base.zero()
    return _sage_ffmat.FFMatrix(base, [[z] * n for _ in range(m)], n)


def _p_order(p, what, extra=""):
    """Sage's matrix norm order p as NumPy's: +-inf, "fro" for "frob",
    None for "sv" (when extra names it), else an integer among -2, -1, 1, 2."""
    import _sage_ffmat
    s = _sage_ffmat._inf_sign(p)
    if s:
        return s * float("inf")
    if isinstance(p, str) and p == "frob":
        return "fro"
    if extra and isinstance(p, str) and p == "sv":
        return None
    try:
        q = int(_sa().ZZ(p))
    except (TypeError, ValueError, ArithmeticError):
        raise ValueError("%s 'p' must be +/- infinity, 'frob'%s or an integer, not %s" % (what, extra, p))
    if q not in (-2, -1, 1, 2):
        raise ValueError("%s integer values of 'p' must be -2, -1, 1 or 2, not %s" % (what, p))
    return q


def _dd_eigenvalues(M, other=None, *, algorithm="default", tol=None, homogeneous=False):
    """The eigenvalues of a matrix over RDF or CDF, as Sage: in CDF, in
    LAPACK's order (algorithm="default"); in RDF, ascending, of the
    symmetric or Hermitian matrix in the lower triangle
    (algorithm="symmetric" or "hermitian"); (alpha, beta) pairs with
    homogeneous=True; (eigenvalue, multiplicity) pairs, grouped within tol,
    when tol is given.

    EXAMPLES::

        sage: A = matrix(RDF, [[2, 10], [0, 3]])
        sage: A.eigenvalues(algorithm="symmetric"), [e.parent() for e in matrix(RDF, [[2]]).eigenvalues()]
        ([2.0, 3.0], [Complex Double Field])
        sage: matrix(RDF, [[2]]).eigenvalues(homogeneous=True), identity_matrix(RDF, 2).eigenvalues(tol=0.1)
        ([(2.0, 1.0)], [(1.0, 2)])
    """
    np = _np()
    if isinstance(other, str):
        raise TypeError("other should be None or a square matrix")
    if algorithm not in ("default", "symmetric", "hermitian"):
        raise ValueError("algorithm must be 'default', 'symmetric', or 'hermitian', not {0}".format(algorithm))
    if not M.is_square():
        raise ValueError("matrix must be square, not %s x %s" % (M.nrows(), M.ncols()))
    if other is not None and not other.is_square():
        raise ValueError("other matrix must be square, not %s x %s" % (other.nrows(), other.ncols()))
    if algorithm == "symmetric":
        for X in (M, other):
            if X is not None and any(complex(x).imag != 0 for r in X.rows() for x in r):
                raise TypeError("cannot apply symmetric algorithm to matrix with complex entries")
        algorithm = "hermitian"
    if homogeneous:
        tol = None
    if tol is not None:
        try:
            tol = float(tol)
        except (ValueError, TypeError):
            raise TypeError("tolerance parameter must be a real number, not {0}".format(tol))
        if tol < 0:
            raise ValueError("tolerance parameter must be positive, not {0}".format(tol))
    if M.nrows() == 0:
        return []
    a = _array(M)
    if algorithm == "hermitian" and _cx(a) and not any(complex(x).imag != 0 for r in M._rows for x in r):
        a = a.real
    _finite(a)
    if other is not None:
        _finite(_array(other))
        _no_generalized((other,), {})
    if algorithm == "default":
        cls, w = CDF, [complex(x) for x in _eig(np, a)[0].tolist()]
    else:
        cls, w = RDF, _eigh_values(a)
    if homogeneous:
        return [(_scalar(cls, x), _scalar(cls, 1)) for x in w]
    if tol is None:
        return [_scalar(cls, x) for x in w]
    groups = []  # [sum, count, average], as Sage groups them
    for e in w:
        at, best = None, tol
        for i, g in enumerate(groups):
            d = abs(g[2] - e)
            if d < best:
                at, best = i, d
        if at is None:
            groups.append([e, 1, e])
        else:
            g = groups[at]
            g[0] += e
            g[1] += 1
            g[2] = g[0] / g[1]
    return [(_scalar(cls, avg), m) for _, m, avg in groups]


def _scaled_array(rows, R):
    """(a, e): the matrix rows over the numerical field R times 2^-e, as
    doubles (complex over a complex field), its largest entry about 1: R's
    exponent range is wider than the doubles' (RR's 1e310 and 1e-330)."""
    np = _np()
    big = max((abs(x) for r in rows for x in r), default=0)
    e = 0
    if big and big == big and big != big * 2:
        e = int(_sa().RealField(64)(big).log2().floor())
    sc = R(2) ** (-e)
    cx = _is_complex_base(R)
    return np.array([[complex(x * sc) if cx else float(x * sc) for x in r] for r in rows]), e


def _exponents(rows, cx):
    """(wide, E) from 64-bit approximations of the entries, before any exact
    work: whether the nonzero entries' sizes span more than 2^500 (then
    LAPACK in doubles, on the matrix scaled by a power of 2, would lose the
    small ones to underflow, and the exact route answers: Sage's PARI works
    in the field's exponent range), and the largest |binary exponent| of an
    entry (of a real or imaginary part over a complex field), which bounds
    the entries' exact sizes (_bit_bound)."""
    R64 = _sa().RealField(64)
    sizes = []
    for r in rows:
        for x in r:
            for t in ((x.real(), x.imag()) if cx else (x,)):
                if t:
                    a = R64(abs(t))
                    if a == a and a != a * 2:
                        sizes.append(a)
    if not sizes:
        return False, 0
    big, small = max(sizes), min(sizes)
    return small < big * R64(2) ** -500, max(abs(int(t.log2().floor())) for t in (big, small))


def _bit_bound(R, E):
    """An upper bound on the bits of the numerator and denominator of an
    entry's exact value, for entries of R's precision and binary exponents
    at most E in size."""
    return int(R.precision()) + E + 2


# a call's fixed work (conversions, the polynomials' setup), in the units of _spectrum_work
_CALL_WORK = 10 ** 5
# Laguerre's iterations per root at most (cubically convergent on a squarefree factor)
_LAGUERRE_STEPS = 50
# Newton's steps per root at most when a complex polynomial's roots are polished (_polished), and its error bound's
_POLISH_STEPS = 4


def _spectrum_work(n, b, cx=False):
    """An upper bound on the work of _exact_spectrum for n rows of entries of
    at most b bits (bench/sage-charpoly-work measures it): Berkowitz's n^4
    operations on numbers of at most n b bits, and Laguerre's iterations,
    each n operations at a precision of at most 128 + 2 n b bits (twice
    the coefficients' range), for each of the n roots (over a complex
    field, cx, and _polished's Newton steps and error bound, each 2 n);
    in words of 64 bits; and a call's fixed work."""
    w = 1 + n * b // 64
    p = 1 + (128 + 2 * n * b) // 64
    steps = _LAGUERRE_STEPS + (2 * (_POLISH_STEPS + 1) if cx else 0)
    return _CALL_WORK + n ** 4 * w + steps * n * n * p * p


class _G(object):
    """An exact Gaussian rational re + im*i (Fractions), for the
    characteristic polynomial of a complex matrix."""
    __slots__ = ("re", "im")

    def __init__(self, re, im=0):
        from fractions import Fraction
        self.re, self.im = Fraction(re), Fraction(im)

    def __add__(self, o):
        o = o if isinstance(o, _G) else _G(o)
        return _G(self.re + o.re, self.im + o.im)

    __radd__ = __add__

    def __neg__(self):
        return _G(-self.re, -self.im)

    def __sub__(self, o):
        return self + -(o if isinstance(o, _G) else _G(o))

    def __mul__(self, o):
        o = o if isinstance(o, _G) else _G(o)
        return _G(self.re * o.re - self.im * o.im, self.re * o.im + self.im * o.re)

    __rmul__ = __mul__

    def __truediv__(self, o):
        o = o if isinstance(o, _G) else _G(o)
        d = o.re * o.re + o.im * o.im
        return _G((self.re * o.re + self.im * o.im) / d, (self.im * o.re - self.re * o.im) / d)

    def __bool__(self):
        return bool(self.re) or bool(self.im)


def _exact(x, cx):
    """The field element x exactly: a Fraction, or a _G over a complex field."""
    from fractions import Fraction

    def q(t):
        r = t.exact_rational()
        return Fraction(int(r.numerator()), int(r.denominator()))
    return _G(q(x.real()), q(x.imag())) if cx else q(x)


def _yun_work(n, b):
    """An upper bound on the work of Yun's squarefree decomposition of the
    exact characteristic polynomial for n rows of entries of at most b
    bits: about n^2 steps on rationals of at most n^2 b bits, each
    quadratic in their words (their gcds), in the units of _spectrum_work."""
    w = 1 + n * n * b // 64
    return n * n * w * w


def _spectrum_admit(work, what):
    """Charge the exact route's work (in the units of _spectrum_work,
    _square_work and _yun_work: at most 1.5 us each in the CLI, measured by
    bench/sage-charpoly-work) against the limit matrix.charpoly_work
    (unlimited by default), before any of it."""
    import _limits
    limit = _limits.finalize()["matrix.charpoly_work"]
    if work > limit:
        raise NotImplementedError("%s is beyond the limit matrix.charpoly_work (estimated work %d > %d)" % (what, work, limit))


def _charpoly_exact(A):
    """The characteristic polynomial of the square matrix A of exact entries
    by Berkowitz's division-free algorithm, constant term first."""
    zero = A[0][0] * 0 if A else 0
    one = zero + 1
    vect = [one]
    for r in range(len(A)):
        Q = [one, -A[r][r]]
        v = [A[i][r] for i in range(r)]
        for _ in range(r):
            Q.append(-sum((A[r][i] * v[i] for i in range(r)), zero))
            v = [sum((A[i][j] * v[j] for j in range(r)), zero) for i in range(r)]
        vect = [sum((Q[t - j] * vect[j] for j in range(min(t, r) + 1)), zero) for t in range(r + 2)]
    return vect[::-1]


class _GI(object):
    """An exact Gaussian integer re + im*i, for _charpoly_dyadic."""
    __slots__ = ("re", "im")

    def __init__(self, re, im=0):
        self.re, self.im = re, im

    def __add__(self, o):
        return _GI(self.re + o.re, self.im + o.im) if isinstance(o, _GI) else _GI(self.re + o, self.im)

    __radd__ = __add__

    def __neg__(self):
        return _GI(-self.re, -self.im)

    def __mul__(self, o):
        if isinstance(o, _GI):
            return _GI(self.re * o.re - self.im * o.im, self.re * o.im + self.im * o.re)
        return _GI(self.re * o, self.im * o)

    __rmul__ = __mul__


def _charpoly_dyadic(A, cx):
    """The characteristic polynomial (constant term first, exact) of the
    square matrix A of exact dyadic entries (Fractions, or _G over a
    complex field: binary floating-point values), by Berkowitz on the
    integer matrix 2^k A, in Python integers, then scaled back."""
    from fractions import Fraction
    parts = [t for r in A for x in r for t in ((x.re, x.im) if cx else (x,))]
    k = max((t.denominator.bit_length() - 1 for t in parts), default=0)

    def scaled(t):
        return t.numerator << (k - t.denominator.bit_length() + 1)
    N = [[_GI(scaled(x.re), scaled(x.im)) if cx else scaled(x) for x in r] for r in A]
    c = _charpoly_exact(N) if N else [1]
    n = len(A)
    if cx:
        return [_G(Fraction(t.re, 1 << (k * (n - i))), Fraction(t.im, 1 << (k * (n - i)))) if isinstance(t, _GI)
                else _G(Fraction(t, 1 << (k * (n - i)))) for i, t in enumerate(c)]
    return [Fraction(t, 1 << (k * (n - i))) for i, t in enumerate(c)]


# a prime p = 1 mod 4 (so i is in GF(p)), for _coprime_mod
_P = 10 ** 18 + 9


def _coprime_mod(c, cx):
    """Whether the exact polynomial c (constant term first) and its
    derivative are coprime modulo _P, with c's degree kept there: then c is
    squarefree.  False when it can't tell."""
    p = _P
    s = next(x for x in (pow(g, (p - 1) // 4, p) for g in range(2, 50)) if x * x % p == p - 1)

    def red(t):
        def one(f):
            return f.numerator % p * pow(f.denominator % p, p - 2, p) % p if f.denominator % p else None
        if cx:
            a, b = one(t.re), one(t.im)
            return None if a is None or b is None else (a + b * s) % p
        return one(t)
    f = [red(t) for t in c]
    if any(t is None for t in f) or not f or f[-1] == 0:
        return False
    g = [t * i % p for i, t in enumerate(f)][1:]
    while g and not g[-1]:
        g.pop()
    a, b = f, g
    while b:
        inv = pow(b[-1], p - 2, p)
        a = list(a)
        while len(a) >= len(b):
            q = a[-1] * inv % p
            k = len(a) - len(b)
            for i, t in enumerate(b):
                a[k + i] = (a[k + i] - q * t) % p
            a.pop()
            while a and not a[-1]:
                a.pop()
        a, b = b, a
    return len(a) == 1


def _pdiv(a, b):
    """(quotient, remainder) of exact polynomials, constant term first."""
    a = list(a)
    q = [a[0] * 0] * max(len(a) - len(b) + 1, 1)
    while len(a) >= len(b) and any(a):
        c = a[-1] / b[-1]
        k = len(a) - len(b)
        q[k] = c
        for i, t in enumerate(b):
            a[k + i] = a[k + i] - c * t
        a.pop()
        while a and not a[-1]:
            a.pop()
    return q, a


def _pgcd(a, b):
    while b and any(b):
        a, b = b, _pdiv(a, b)[1]
    return [t / a[-1] for t in a]


def _squarefree(p):
    """Yun's squarefree decomposition of the exact polynomial p (constant
    term first): [(factor, multiplicity)]."""
    def der(f):
        return [t * i for i, t in enumerate(f)][1:]
    out = []
    d = der(p)
    g = _pgcd(p, d)
    b, c = _pdiv(p, g)[0], _pdiv(d, g)[0]
    i = 1
    while len(b) > 1:
        e = [x - y for x, y in zip(c + [b[0] * 0] * len(b), der(b) + [b[0] * 0] * len(c))]
        while e and not e[-1]:
            e.pop()
        a = _pgcd(b, e) if e else [t / b[-1] for t in b]
        b = _pdiv(b, a)[0]
        c = _pdiv(e, a)[0] if e else []
        if len(a) > 1:
            out.append((a, i))
        i += 1
    return out


def _laguerre(c, x, C):
    """A root of the polynomial c (highest degree first, over C) by
    Laguerre's iteration from x."""
    n = len(c) - 1
    ulp = _sa().RealField(C.prec())(2) ** (1 - C.prec())
    for _ in range(_LAGUERRE_STEPS):
        b, d, f = c[0], C.zero(), C.zero()
        for a in c[1:]:
            f = f * x + d
            d = d * x + b
            b = b * x + a
        if not b:
            return x
        g = d / b
        h = g * g - 2 * f / b
        sq = ((n - 1) * (n * h - g * g)).sqrt()
        den = g + sq if abs(g + sq) >= abs(g - sq) else g - sq
        dx = n / den if den else 1 + abs(x)
        y = x - dx
        if y == x or abs(dx) <= abs(x) * ulp:
            return y
        x = y
    return x


def _polished(f, x, C):
    """(x', err): the root x of the polynomial f (highest degree first, over
    C) after at most _POLISH_STEPS Newton steps on f, and a bound on its
    error from rounding: 2 deg u sum |f_i| |x'|^i / |f'(x')|, u C's unit
    roundoff (infinite when f'(x') is 0)."""
    R = _sa().RealField(C.prec())
    ulp = R(2) ** (1 - C.prec())
    n = len(f) - 1
    for _ in range(_POLISH_STEPS):
        b, d = f[0], C.zero()
        for a in f[1:]:
            d = d * x + b
            b = b * x + a
        if not b or not d:
            break
        dx = b / d
        y = x - dx
        if y == x or abs(dx) <= abs(x) * ulp:
            x = y
            break
        x = y
    d, size, ax = C.zero(), R.zero(), abs(x)
    b = f[0]
    for a in f[1:]:
        d = d * x + b
        b = b * x + a
    for a in f:
        size = size * ax + abs(a)
    return x, (2 * n * ulp * size / abs(d)) if d else R("inf")


def _poly_roots(c, real, C):
    """The roots of the squarefree polynomial c (highest degree first, over
    C) by Laguerre's iteration from 0 with deflation, smallest first; for a
    real polynomial, a root whose imaginary (or real) part is below C's
    precision is real (imaginary), and complex ones come in conjugate pairs."""
    roots = []
    tiny = _sa().RealField(C.prec())(2) ** (40 - C.prec())
    f = list(c)
    while len(c) > 1:
        z = _laguerre(c, C.zero(), C)
        if real and abs(z.imag()) <= tiny * abs(z):
            z = C(z.real())
        if real and abs(z.real()) <= tiny * abs(z):
            z = C(0, z.imag())
        if not real:
            # (a complex polynomial's root: its real or imaginary part is 0
            # only within the rounding error bound of the root polished on c
            # itself, not below a fixed fraction of it: 1e-30 + I is a root
            # of x - (1e-30 + I))
            z, err = _polished(f, z, C)
            if abs(z.real()) <= 8 * err:
                z = C(0, z.imag())
            if abs(z.imag()) <= 8 * err:
                z = C(z.real())
        if real and z.imag():
            # (the pair: deflated by x^2 - 2 Re(z) x + |z|^2)
            roots += [z, z.conjugate()]
            p, q = -2 * z.real(), z.real() ** 2 + z.imag() ** 2
            d = []
            for a in c[:-2]:
                t = a - (p * d[-1] if d else 0) - (q * d[-2] if len(d) > 1 else 0)
                d.append(t)
            c = d
        else:
            roots.append(z)
            d = [c[0]]
            for a in c[1:-1]:
                d.append(a + z * d[-1])
            c = d
    return roots


def _exact_spectrum(rows, cx, b, what, base, isolate=False):
    """The eigenvalues of the square matrix rows (over RR, CC or
    RealField(p)), from its characteristic polynomial computed exactly from
    the entries' exact values, its squarefree factors' roots by Laguerre's
    iteration at the precision their coefficients' range needs plus 128
    bits: exact zero and repeated roots, and roots of every size in the
    field's exponent range.  Its work is admitted by the caller first
    (base: _spectrum_work, for entries of at most b bits, with what else
    the caller charged), and Yun's decomposition's, when it is needed, here
    before it: base + _yun_work within the limit matrix.charpoly_work (one
    budget for the whole route)."""
    A = [[_exact(x, cx) for x in r] for r in rows]
    roots = []
    c = _charpoly_dyadic(A, cx)
    # (squarefree when it and its derivative are coprime modulo a prime, the
    # usual case, at once; else Yun's decomposition over QQ)
    if _coprime_mod(c, cx):
        parts = [(c, 1)]
    else:
        _spectrum_admit(base + _yun_work(len(rows), b), what + " (with repeated eigenvalues)")
        parts = _squarefree(c)
    # (isolate: a repeated root is flint's ValueError, its eigenvalue balls can't be told apart)
    if isolate and any(m > 1 for f, m in parts):
        raise ValueError("unable to isolate the eigenvalues (multiple eigenvalues?)")
    for f, m in parts:
        sizes = [abs(t.re) + abs(t.im) if cx else abs(t) for t in f if t]
        span = max(abs(t.numerator.bit_length() - t.denominator.bit_length()) for t in sizes) if sizes else 0
        C = _sa().ComplexField(int(128 + 2 * span))
        Q = _sa().QQ
        c = [C(Q(t.re), Q(t.im)) if cx else C(Q(t)) for t in f[::-1]]
        roots += [z for z in _poly_roots(c, not cx, C) for _ in range(m)]
    return roots


def _sorted_spectrum(w):
    """Real ones first and ascending, then the complex ones by the size of
    their imaginary part, then their real part, each pair's negative one
    first (the order of PARI's roots, for Sage), compared as rounded to
    the 64 bits they are returned at (a pair's members, polished apart,
    differ only past them)."""
    C64 = _sa().ComplexField(64)
    real = sorted(z.real() for z in w if not z.imag())
    cplx = sorted((z for z in w if z.imag()), key=lambda z: (abs(C64(z).imag()), C64(z).real(), z.imag()))
    return real, cplx


def _generic_eigenvalues(M, extend=True, algorithm=None):
    """The eigenvalues over RR, CC or RealField(p), as Sage's generic
    matrices: by default PARI's roots of the characteristic polynomial, at
    64 bits (in ComplexField(64) whatever extend says), the real ones first
    and ascending, then the complex ones by the size of their imaginary
    part, then their real part, each pair's negative one first; with
    "flint" or "mpmath" in ComplexField of the field's precision, in the
    order of their QR iterations (LAPACK's here; diag(1e300, 1e-30) keeps
    its diagonal's order).  A nonfinite entry is PARI's ValueError (by
    default).  LAPACK's eigenvalues in doubles, of the matrix scaled by a
    power of 2; by default over RR, when the exact characteristic
    polynomial has a repeated root (_repeated_mod_p: LAPACK made the 4-fold
    1 of [[0,0,0,-1],[1,0,0,4],[0,1,0,-6],[0,0,1,4]] 1 +- 1e-4 +- 1e-4*I,
    PARI's are exact 1s) and its work is admitted (else LAPACK's, as
    before), and when the entries span more than the doubles keep
    (_exponents), over a complex field, or over a field of more than 53
    bits (whose entries the doubles would round), from the exact
    characteristic polynomial
    (_exact_spectrum), within the limit matrix.charpoly_work."""
    mp = int(M._base.precision()) > 53
    if algorithm in ("sage", "pari") or (mp and algorithm in ("flint", "mpmath")):
        # ('pari': PARI's mateigen gives exact eigenvalues, in ZZ or a number field, where it finds them)
        raise NotImplementedError("eigenvalues with algorithm=%r over %r are not available in sagebrush yet" % (algorithm, M._base))
    if algorithm not in (None, "pari_charpoly", "flint", "mpmath"):
        raise ValueError("algorithm value not recognized")
    cx = _is_complex_base(M._base)
    pari = algorithm in (None, "pari_charpoly")
    if pari:
        # (PARI's conversion of the matrix, before anything else)
        _pari_finite(M._rows, cx)
    C = _sa().ComplexField(64 if pari else int(M._base.precision()))
    if M.is_square() and M.nrows() == 0:
        return []
    n = M.nrows()
    route, b, base = _eigen_charge(M, pari) if M.is_square() else ("lapack", 0, 0)
    if route == "exact":
        # (and over CC and ComplexField(p): LAPACK's complex eigenvalues aren't in sagebrush's numpy)
        what = "the eigenvalues of a %d x %d matrix %s" % (n, n, "over %r" % (M._base,) if cx or mp else "whose entries span more than the doubles' range")
        _spectrum_admit(base, what)
        roots = _exact_spectrum(M._rows, cx, b, what, base, isolate=not pari and not cx and algorithm == "flint")
        if not pari and not cx:
            # (flint's and mpmath's order: LAPACK's, of the matrix scaled to
            # entries of about 1, whose tiny eigenvalues are 0 there: each
            # exact root matched to the nearest of them in turn)
            a, e = _scaled_array(M._rows, M._base)
            return _matched(roots, [C(z.real, z.imag) * C(2) ** e for z in _lapack_order(_eig(_np(), a)[0])], C,
                            abs(C(2) ** (e - 45)), [C(M._rows[i][i]) for i in range(n)])
        real, cplx = _sorted_spectrum(roots)
        return [C(x) for x in real] + [C(z) for z in cplx]
    np = _np()
    # (the detector, and the exact route with Yun's step after it, only
    # when all three are admitted together, before any of them: else
    # LAPACK's, as without them)
    a, e = _scaled_array(M._rows, M._base)
    if route == "repeated" and _within_limit(base + _yun_work(n, b)) and _repeated_mod_p(a):
        what = "the eigenvalues of a %d x %d matrix with repeated eigenvalues" % (n, n)
        real, cplx = _sorted_spectrum(_exact_spectrum(M._rows, False, b, what, base))
        return [C(x) for x in real] + [C(z) for z in cplx]
    w = _lapack_order(_eig(np, a)[0]) if not pari else [complex(x) for x in _eig(np, a)[0].tolist()]
    if not pari:
        return [C(z.real, z.imag) * C(2) ** e for z in w]
    s = C(2) ** e
    real, cplx = _sorted_spectrum([C(z.real, z.imag) for z in w])
    return [C(x) * s for x in real] + [z * s for z in cplx]


def _lapack_order(w):
    """LAPACK's eigenvalues w as complex numbers in its order, each
    conjugate pair's negative one first (as flint's and mpmath's)."""
    w = [complex(x) for x in w.tolist()]
    for i in range(len(w) - 1):
        if w[i].imag > 0 and w[i + 1] == w[i].conjugate():
            w[i], w[i + 1] = w[i + 1], w[i]
    return w


def _matched(roots, approx, C, res, diag):
    """The exact roots, in C, in the order of their approximations approx:
    for each of these in turn the nearest root not yet taken; among roots
    the approximation can't tell apart (within res of the nearest: those
    the scaling to doubles made 0, diag(1e300, 2e-30, 1e-30)'s), the one
    nearest, relatively, to the earliest diagonal entry diag not yet taken
    first (the QR iterations' order on a triangular matrix: each entry
    gives one root, so diag(1e300, 2e-30, 1e-30, 2e-30)'s repeated 2e-30
    is placed at its second and fourth entries)."""
    left = [C(z) for z in roots]
    free = list(range(len(diag)))

    def place(r):
        return min(free, key=lambda i: (abs(diag[i] - r) / abs(r) if r else abs(diag[i]), i)) if free else 0
    out = []
    for t in approx:
        d = [abs(z - t) for z in left]
        best = min(d)
        ties = [j for j in range(len(left)) if d[j] <= best + res]
        i = min(ties, key=lambda j: (place(left[j]), d[j]))
        if free:
            free.remove(place(left[i]))
        out.append(left.pop(i))
    return out + left


def _pari_finite(rows, cx):
    """PARI's ValueError for an entry that is infinite or NaN, as Sage's
    conversion of the matrix to PARI gives it."""
    for r in rows:
        for x in r:
            for t in ((x.real(), x.imag()) if cx else (x,)):
                if t != t or (t and t == t * 2):
                    raise ValueError("cannot convert NaN or infinity to Pari float")


def _eigen_charge(M, pari=True):
    """(route, b, work) for the eigenvalues of the square matrix M over RR,
    CC or RealField(p), from its shape and exponents (_exponents) before
    any other work: "exact" (entries spanning more than the doubles keep,
    a complex field, or more than 53 bits: _exact_spectrum, whose work is
    _spectrum_work, Yun's step charged in it on top), "repeated" (RR by
    default: the detector _repeated_mod_p, then the exact route when it
    finds a repeated root; work its _repeated_work and _spectrum_work, Yun's
    charged on top) or "lapack" (no charge); b bounds the entries' bits.
    The production charge, which bench/sage-charpoly-work calibrates."""
    cx = _is_complex_base(M._base)
    n = M.nrows()
    wide, E = _exponents(M._rows, cx)
    b = _bit_bound(M._base, E)
    if cx or wide or int(M._base.precision()) > 53:
        return "exact", b, _spectrum_work(n, b, cx)
    if pari and n > 1:
        return "repeated", b, _repeated_work(n, b) + _spectrum_work(n, b)
    return "lapack", b, 0


def _sv_charge(M):
    """(route, bits, work, wide) for the singular values of M over RR, CC
    or RealField(p), as _eigen_charge: "exact" (_square_work and
    _spectrum_work of A*A^H, whose entries have at most bits bits) or
    "lapack"; wide when the entries span more than the doubles keep."""
    R = M._base
    m, n = M.nrows(), M.ncols()
    cx = _is_complex_base(R)
    wide, E = _exponents(M._rows, cx) if m else (False, 0)
    if not m or (not wide and int(R.precision()) <= 53):
        return "lapack", 0, 0, wide
    bh = _square_bits(R, cx, E, n)
    return "exact", bh, _square_work(m, n, R, cx) + _spectrum_work(m, bh, cx), wide


def _repeated_work(n, b):
    """An upper bound on the work of _repeated_mod_p for n rows of entries
    of at most b bits, in the units of _spectrum_work
    (bench/sage-charpoly-work): each entry read exactly and reduced
    (64 (1 + b / 64) a piece), the scalar steps of the Hessenberg
    reduction, recurrence and gcd (64 n^2), and n^3 integer operations in
    vector steps."""
    return _CALL_WORK + 64 * n * n * (1 + b // 64) + 64 * n * n + n ** 3


def _within_limit(work):
    """Whether work is within the limit matrix.charpoly_work: the
    repeated-root route over RR is taken only then (past it LAPACK's
    eigenvalues, as without the route), never refused."""
    import _limits
    return work <= _limits.finalize()["matrix.charpoly_work"]


# a prime below 2^20, for _repeated_mod_p: products of two residues and sums
# of up to 2^23 of them are exact in 64-bit integers
_Q = 1048573


def _repeated_mod_p(a):
    """Whether the exact characteristic polynomial of the real square
    array a (an RR matrix scaled by a power of 2, _scaled_array: its
    entries exactly, the span of their sizes below 2^500) may have a
    repeated root: False when it is squarefree modulo the prime _Q (then
    it is squarefree over QQ), from its reduction modulo _Q (a's entries
    times a power of 2: integers), by a Hessenberg reduction and
    Hessenberg's recurrence there in 64-bit integers: about n^3 integer
    operations in n vector steps, and n^2 scalar ones.  True when it can't
    tell (a rare unlucky prime: then the exact route decides)."""
    import math
    np = _np()
    p = _Q
    parts = [[math.frexp(x) for x in r] for r in a.tolist()]
    n = len(parts)
    k = max((53 - ex for r in parts for m, ex in r if m), default=0)
    H = np.array([[int(m * 2.0 ** 53) * pow(2, k - 53 + ex, p) % p for m, ex in r] for r in parts], dtype=np.int64)
    for j in range(n - 2):
        nz = np.nonzero(H[j + 1:, j])[0].tolist()
        if not nz:
            continue
        r = j + 1 + nz[0]
        if r != j + 1:
            H[[r, j + 1], :] = H[[j + 1, r], :]
            H[:, [r, j + 1]] = H[:, [j + 1, r]]
        if j + 2 < n:
            u = H[j + 2:, j] * pow(int(H[j + 1, j]), p - 2, p) % p
            # (rows i > j + 1 less u_i times row j + 1; then column j + 1
            # plus the u_i times column i, the similarity's inverse)
            H[j + 2:, :] = (H[j + 2:, :] - np.outer(u, H[j + 1, :]) % p) % p
            H[:, j + 1] = (H[:, j + 1] + (H[:, j + 2:] @ u) % p) % p
    h = H.tolist()
    P = np.zeros((n + 1, n + 1), dtype=np.int64)
    P[0, 0] = 1
    for m in range(1, n + 1):
        pm = np.zeros(n + 1, dtype=np.int64)
        pm[1:] = P[m - 1, :-1]
        pm = (pm - h[m - 1][m - 1] * P[m - 1]) % p
        t, cs = 1, []
        for i in range(1, m):
            t = t * h[m - i][m - i - 1] % p
            cs.append(t * h[m - i - 1][m - 1] % p)
        if cs:
            idx = [m - i - 1 for i in range(1, m)]
            pm = (pm - (P[idx].T @ np.array(cs, dtype=np.int64)) % p) % p
        P[m] = pm
    f = [int(t) for t in P[n].tolist()]
    g = [t * i % p for i, t in enumerate(f)][1:]
    while g and not g[-1]:
        g.pop()
    a, b = f, g
    while b:
        inv = pow(b[-1], p - 2, p)
        a = list(a)
        while len(a) >= len(b):
            q = a[-1] * inv % p
            s = len(a) - len(b)
            for i, t in enumerate(b):
                a[s + i] = (a[s + i] - q * t) % p
            a.pop()
            while a and not a[-1]:
                a.pop()
        a, b = b, a
    return len(a) != 1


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
        # (over RDF and CDF the eigenvalues are in CDF, as Sage's)
        out.append((_scalar(CDF, lam) if _dd(M) else _elt(base, lam), [_sa().vector(base, vec)], 1))
    return out


def _eigenmatrix_right(M, other=None):
    _no_generalized((other,), {})
    np = _np()
    w, v = _eig(np, _array(M))
    base = M._base
    D = _from_array(base, np.diag(w))
    P = _from_array(base, v)
    return D, P


def _SVD(M):
    """(U, S, V), immutable, with self = U*S*V^* (Sage's shapes for an
    empty matrix: U and S of self's, V of its transpose's).

    EXAMPLES::

        sage: U, S, V = matrix(RDF, [[2]]).SVD(); S, U.is_immutable()
        ([2.0], True)
        sage: [(X.nrows(), X.ncols()) for X in matrix(RDF, 0, 1).SVD()]
        [(0, 1), (0, 1), (1, 0)]
    """
    np = _np()
    m, n = M.nrows(), M.ncols()
    if m == 0 or n == 0:
        return _zero(M._base, m, n), _zero(M._base, m, n), _zero(M._base, n, m)
    a = _array(M)
    _finite(a)
    u, s, vh = np.linalg.svd(a)
    S = np.zeros((m, n))
    for i, x in enumerate(s.tolist()):
        S[i][i] = x
    V = vh.conj().T if _cx(a) else vh.T
    return _frozen(_from_array(M._base, u), _from_array(M._base, S), _from_array(M._base, V))


def _dd_singular_values(M, eps=None):
    """The singular values in RDF, largest first; those not above eps (a
    number, or "auto": 2 max(m, n) machine epsilon times the largest) as 0.

    EXAMPLES::

        sage: matrix(RDF, [[1, 1], [1, 1]]).singular_values(eps="auto"), matrix(RDF, [[1]]).singular_values(eps=2)
        ([2.0, 0.0], [0.0])
    """
    np = _np()
    m, n = M.nrows(), M.ncols()
    sv = []
    if m and n:
        a = _array(M)
        _finite(a)
        sv = [RDF(x) for x in _svals(a)]
    if eps is None:
        return sv
    if isinstance(eps, str) and eps == "auto":
        eps = 2 * max(m, n) * float(np.finfo(float).eps) * sv[0]
    eps = RDF(eps)
    rank = 0
    while rank < len(sv) and sv[rank] > eps:
        rank += 1
    return sv[:rank] + [RDF(0)] * (len(sv) - rank)


def _generic_singular_values(M):
    """Over RR, CC and RealField(p), as Sage's generic matrices: the square
    roots of the eigenvalues of A*A^H (PARI's roots of its characteristic
    polynomial, at 64 bits: ascending, one for each row, the negative ones
    0), in RealField(64).  Here LAPACK's singular values of A in doubles,
    scaled by a power of 2 (accurate to about eps times the largest; the
    square roots of A*A^H's eigenvalues in doubles were only to about
    sqrt(eps) times it), with a 0 for each row past the columns; or, when
    A's entries span more than the doubles keep (_exponents) or the field
    has more than 53 bits (the doubles would round them), from the exact
    characteristic polynomial of A*A^H formed in the field
    (_exact_spectrum), within the limit matrix.charpoly_work.  (Where
    PARI's roots are exact zeros for integral entries, the doubles give
    values of about eps times the largest: within rounding, not flushed.)"""
    import _sage_ffmat
    R = M._base
    rows = M._rows
    m, n = len(rows), M.ncols()
    R64 = _sa().RealField(64)
    if not m:
        return []
    cx = _is_complex_base(R)
    # (over a field of more than 53 bits the doubles would round the entries: the exact route)
    route, bh, base, wide = _sv_charge(M)
    if route == "lapack":
        if not n:
            return [R64.zero()] * m
        a, e = _scaled_array(rows, R)
        _finite(a)
        s = R64(2) ** e
        w = sorted(R64(x) * s for x in _svals(a))
        return [R64.zero()] * (m - len(w)) + w
    # (admitted from A's shape and exponents, before A*A^H is formed: its
    # entries have exponents at most 2 E + log2(n) + 1, at 64 bits)
    what = "the singular values of a %d x %d matrix %s" % (m, n, "whose entries span more than the doubles' range" if wide else "over %r" % (R,))
    _spectrum_admit(base, what)
    _sage_ffmat._admit_size(R, m, m)  # (A*A^H's size before it is built)
    w = [R64(z.real()) for z in _exact_spectrum(_hermitian_square(rows, R, cx), cx, bh, what, base)]
    return [max(x, R64.zero()).sqrt() for x in sorted(w)]


def _square_work(m, n, R, cx):
    """The work of reading A's m n entries exactly and of _hermitian_square:
    m^2 n products in the field at its precision p (4 real ones for a
    complex field), each about 64 (1 + p / 64)^2 units of _spectrum_work,
    and each entry's reading (the exponent scan's and the exact one's)
    320 (1 + p / 64)^2 more (bench/sage-charpoly-work: a 1 x 8192 RR matrix
    took 2.1 us a unit at 64 a piece)."""
    w = 1 + int(R.precision()) // 64
    return 64 * w * w * (4 if cx else 1) * (m * m * n + m * n) + 320 * w * w * m * n


def _square_bits(R, cx, E, n):
    """An upper bound on the bits of A*A^H's exact entries from
    _hermitian_square, for A's entries' binary exponents at most E in size:
    exponents at most 2 E + log2(n) + 1, at R's precision, and at least 64
    bits."""
    return _bit_bound(_sa().RealField(max(64, int(R.precision()))), 2 * E + n.bit_length() + 1)


def _hermitian_square(rows, R, cx):
    """A*A^H, computed in the field (a complex one by its real and imaginary
    parts in the real field: its exponent range, as an MPFR complex product
    has), its entries in the complex field of at least 64 bits and R's
    precision (not 64 bits alone: over ComplexField(100), A = [[1, 0],
    [1, 2^-40]] has the entry 1 + 2^-80 in A*A^H, 1 at 64 bits, and a
    smallest singular value of 6.4e-13, not 0)."""
    import _sage_ffmat
    H = []
    if cx:
        Rr = _sage_ffmat._real_field(R)
        C64 = _sa().ComplexField(max(64, int(R.precision())))
        parts = [[(Rr(x.real()), Rr(x.imag())) for x in r] for r in rows]
        for r in parts:
            row = []
            for t in parts:
                re = sum((a * c + b * d for (a, b), (c, d) in zip(r, t)), Rr.zero())
                im = sum((b * c - a * d for (a, b), (c, d) in zip(r, t)), Rr.zero())
                row.append(C64(re, im))
            H.append(row)
    else:
        zero = R.zero()
        for r in rows:
            H.append([sum((x * y for x, y in zip(r, s)), zero) for s in rows])
    return H


def _dd_QR(M):
    """(Q, R), immutable, with self = Q*R (Q unitary, R upper triangular),
    as Sage's (LAPACK's Householder QR).

    EXAMPLES::

        sage: Q, R = matrix(RDF, [[3, 1], [4, 2]]).QR(); (Q*R - matrix(RDF, [[3, 1], [4, 2]])).norm() < 1e-14, R.is_immutable()
        (True, True)
    """
    np = _np()
    m, n = M.nrows(), M.ncols()
    if m == 0 or n == 0:
        return _sa().identity_matrix(M._base, m), _zero(M._base, m, n)
    a = _array(M)
    _finite(a)
    q, r = np.linalg.qr(a, mode="complete")
    return _frozen(_from_array(M._base, q), _from_array(M._base, r))


def _generic_QR(M, full=True):
    raise NotImplementedError("QR decomposition is implemented over exact rings, try CDF for numerical results, not %s" % M._base)


def _dd_LU(M):
    """(P, L, U), immutable, with self = P*L*U: P a permutation matrix, L
    lower triangular with ones on its diagonal, U upper triangular, by
    LAPACK's partial pivoting (getrf), as Sage's (SciPy's lu).  For a tall
    matrix L is square and U has self's shape, as Sage's (L's last columns
    those of the identity, U's last rows zero); a pivot below the smallest
    normal double leaves its column of L unscaled, as Sage's OpenBLAS does.

    EXAMPLES::

        sage: P, L, U = matrix(RDF, [[1, 2], [3, 4]]).LU(); P, L, U
        (
        [0.0 1.0]  [               1.0                0.0]  [               3.0                4.0]
        [1.0 0.0], [0.3333333333333333                1.0], [               0.0 0.6666666666666667]
        )
    """
    np = _np()
    base = M._base
    m, n = M.nrows(), M.ncols()
    if m == 0 or n == 0:
        P = _sa().identity_matrix(base, m)
        U = _zero(base, m, n)
        _frozen(P, U)
        return P, P, U
    a = _array(M)
    _finite(a)
    cx = _cx(a)
    a = a.copy()
    k = min(m, n)
    perm = list(range(m))
    for j in range(k):
        col = a[j:, j]
        # (LAPACK's pivot: the first largest |re| + |im|)
        p = j + int(np.argmax(np.abs(col.real) + np.abs(col.imag) if cx else np.abs(col)))
        if p != j:
            a[[j, p]] = a[[p, j]]
            perm[j], perm[p] = perm[p], perm[j]
        # (scaled by the pivot's inverse when a part of it is normal, as
        # OpenBLAS's getf2 tests each part: t + t*I with t = 1.7e-308 leaves
        # its column unscaled, though its modulus is normal)
        z = complex(a[j, j])
        if max(abs(z.real), abs(z.imag)) >= 2.2250738585072014e-308 and j + 1 < m:
            a[j + 1:, j] = a[j + 1:, j] * (1 / a[j, j])
        if j + 1 < m and j + 1 < n:
            a[j + 1:, j + 1:] = a[j + 1:, j + 1:] - np.outer(a[j + 1:, j], a[j, j + 1:])
    dt = complex if cx else float
    L = np.zeros((m, m), dtype=dt)
    U = np.zeros((m, n), dtype=dt)
    for i in range(m):
        for j in range(min(i, k)):
            L[i, j] = a[i, j]
        L[i, i] = 1
        if i < k:
            for j in range(i, n):
                U[i, j] = a[i, j]
    Pm = np.zeros((m, m), dtype=dt)
    for i, r in enumerate(perm):
        Pm[r, i] = 1
    return _frozen(_from_array(base, Pm), _from_array(base, L), _from_array(base, U))


def _generic_LU(M, pivot=None, format="plu"):
    if pivot not in [None, "partial", "nonzero"]:
        raise ValueError("pivot strategy must be None, 'partial' or 'nonzero', not {0}".format(pivot))
    if format not in ["compact", "plu"]:
        raise ValueError("format must be 'plu' or 'compact', not {0}".format(format))
    raise TypeError("base ring of the matrix must be exact, not {0}".format(M._base))


def _condition(M, p="frob"):
    """The condition number ||A|| ||A^-1|| in the norm p ("frob", the
    default, +-Infinity, -2, -1, 1, 2, or "sv": the ratio of the extreme
    singular values), as Sage's (NumPy's cond): +Infinity for a singular
    matrix.

    EXAMPLES::

        sage: identity_matrix(RDF, 2).condition(), matrix(RDF, [[1, 1], [1, 1]]).condition(1)
        (2.0000000000000004, +Infinity)
    """
    np = _np()
    if not M.is_square() and not (isinstance(p, str) and p == "sv"):
        raise TypeError("matrix must be square if p is not 'sv', not %s x %s" % (M.nrows(), M.ncols()))
    q = _p_order(p, "condition number", ", 'sv'")
    a = _array(M)
    if a.size == 0:
        raise np.linalg.LinAlgError("cond is not defined on empty arrays")
    nan, inf = float("nan"), float("inf")
    if not bool(np.isfinite(a).all()):
        # (NumPy's: a NaN entry is LAPACK's nonconvergence for the
        # singular values, else NaN; an infinite one is +Infinity)
        if any(z != z for r in a.tolist() for z in r):
            if q is None or q == 2 or q == -2:
                raise np.linalg.LinAlgError("SVD did not converge")
            return RDF(nan)
        if q is None or q == 2 or q == -2:
            return _sa().Infinity

    def ratio(x, y):
        return x / y if y else (nan if x == 0 or x != x else inf)
    if q is None or q == 2 or q == -2:
        s = _svals(a)
        c = ratio(s[-1], s[0]) if q == -2 else ratio(s[0], s[-1])
    else:
        try:
            c = float(np.linalg.norm(a, q)) * float(np.linalg.norm(_inv_array(a), q))
        except np.linalg.LinAlgError:
            c = nan
    # (NumPy: NaN as infinity, the matrix being finite here)
    if c != c:
        c = inf
    return _sa().Infinity if c == inf else RDF(c)


def _dd_norm(M, p=2):
    """The matrix norm for p = 2 (the largest singular value), 1, -1, -2,
    +-Infinity or "frob", as Sage's (NumPy's norm).

    EXAMPLES::

        sage: A = matrix(RDF, [[1, 3], [2, 6]]); A.norm(-Infinity), A.norm(1), A.norm("frob")
        (4.0, 9.0, 7.0710678118654755)
    """
    np = _np()
    q = _p_order(p, "matrix norm")
    a = _array(M)
    if not a.size:
        # (Sage's NumPy (2.4) on an empty matrix: the largest of no sums,
        # or of no singular values, is 0; the smallest of none NumPy's
        # ValueError, for -1 when there are no columns, for -Infinity no
        # rows, for -2 always)
        m, n = M.nrows(), M.ncols()
        if q == -2 or (q == -1 and not n) or (q == -float("inf") and not m):
            raise ValueError("zero-size array to reduction operation minimum which has no identity")
        return RDF(0.0)
    if (q == 2 or q == -2) and _cx(a) and not bool(np.isfinite(a).all()):
        # (Sage's (LAPACK's): an entry of NaN modulus is the SVD's nonconvergence, an infinite one (inf + NaN i too) NaN)
        if bool(np.isnan(np.abs(a)).any()):
            raise np.linalg.LinAlgError("SVD did not converge")
        return RDF(float("nan"))
    if (q == 2 or q == -2) and (_cx(a) or bool(np.isfinite(a).all())):
        # (the singular values of _svals: the smallest of [[1e100, 1e100], [0, 1]] is 0.707, not 0)
        s = _svals(a)
        return RDF(s[0] if q == 2 else s[-1])
    return RDF(float(np.linalg.norm(a, q)))


def _generic_norm(M, p=2):
    """Over RR, CC and RealField(p), as Sage's generic norm: in RDF, the
    square root of the largest singular value of A^H A over CDF for p = 2,
    the largest column or row sum for 1 or +Infinity, the Frobenius norm
    for "frob", and None for any other p."""
    import _sage_ffmat
    np = _np()
    m, n = M.nrows(), M.ncols()
    if m == 0 or n == 0:
        return RDF(0)
    if not isinstance(p, str) and _sage_ffmat._inf_sign(p) == 0 and p == 2:
        a = np.array([[complex(x) for x in r] for r in M._rows])
        if not any(complex(x).imag for r in M._rows for x in r):
            a = a.real
        h = (a.conj().T if _cx(a) else a.T) @ a
        _finite(h)
        return RDF(max(_svals(h))).sqrt()
    A = [[RDF(abs(complex(x))) for x in r] for r in M._rows]
    if not isinstance(p, str) and _sage_ffmat._inf_sign(p) == 0 and p == 1:
        return max(sum(A[i][j] for i in range(m)) for j in range(n))
    if _sage_ffmat._inf_sign(p) > 0:
        return max(sum(r) for r in A)
    if isinstance(p, str) and p == "frob":
        return sum(x ** 2 for r in A for x in r).sqrt()
    return None


# ------------------------------------------------------------------ solutions

def _solve_field(K, L):
    """Where a matrix over the numerical field K and a right-hand side over
    L meet, as Sage's coercion (RDF and QQbar in CDF, RDF and CC in CC);
    Sage's TypeError when they have no common parent (RDF and GF(7)); K
    for the Symbolic Ring and what sagebrush's coercion doesn't model."""
    import _sage_ffmat
    if L is K:
        return K
    try:
        P = _sage_ffmat._vector_pushout(K, L)
    except NotImplementedError:
        return K
    if P is None:
        raise TypeError("no common canonical parent for objects with parents: '%r' and '%r'" % (K, L))
    return P if _sage_ffmat._ring_class(P) in ("num", "SR") else K


def _spp_echelon(rows, ncols):
    """(reduced row echelon form, pivot columns) as Sage's echelonize over
    an inexact field (scaled partial pivoting): in each column the pivot is
    the entry largest relative to its row's largest entry at the start; its
    row is scaled by the pivot's inverse, then subtracted from the others,
    from the pivot's column on, in the field's own arithmetic."""
    A = [list(r) for r in rows]
    nr = len(A)
    scale = []
    for r in A:
        s = 0
        for x in r[:ncols]:
            t = abs(x)
            if t > s:
                s = t
        scale.append(s)
    start = 0
    piv = []
    for c in range(ncols):
        best, top = start - 1, 0
        for r in range(start, nr):
            if scale[r]:
                t = abs(A[r][c]) / scale[r]
                if t > top:
                    top, best = t, r
        if not top:
            continue
        piv.append(c)
        inv = 1 / A[best][c]
        A[best] = A[best][:c] + [x * inv for x in A[best][c:]]
        A[best], A[start] = A[start], A[best]
        scale[best], scale[start] = scale[start], scale[best]
        row = A[start]
        for i in range(nr):
            if i != start and A[i][c]:
                f = -A[i][c]
                A[i] = A[i][:c] + [x + f * y for x, y in zip(A[i][c:], row[c:])]
        start += 1
    return A, piv


def _field_solve(A, n, B, k, F, consistent=True):
    """X (n x k rows) with A X = B over an inexact field F, as Sage's
    generic solve_right: for a square A of full rank (by the echelon form)
    the echelon form of [A | B]; else the square system on A's pivot
    columns and their pivot rows, the other unknowns 0.  Sage checks
    nothing over an inexact ring and so solves only some of an
    inconsistent system's equations; here a residual beyond rounding (in
    some equation, more than 2^(8 - prec) (n + 1) times the sum of its
    terms' sizes) is the ValueError Sage gives over QQ (a deliberate
    deviation: sage-tests/test_realfield_matrix.deviations.md)."""
    m = len(A)
    if m == n and len(_spp_echelon(A, n)[1]) == m:
        D = _spp_echelon([a + b for a, b in zip(A, B)], n + k)[0]
        return [r[n:] for r in D]
    pc = _spp_echelon(A, n)[1]
    sub = [[r[c] for c in pc] for r in A]
    pr = _spp_echelon([[sub[i][j] for i in range(m)] for j in range(len(pc))], m)[1]
    X = _field_solve([sub[i] for i in pr], len(pc), [B[i] for i in pr], k, F, False)
    Y = [[F.zero()] * k for _ in range(n)]
    for i, c in enumerate(pc):
        Y[c] = X[i]
    if consistent:
        import _sage_ffmat
        R = _sage_ffmat._real_field(F) if _is_complex_base(F) else F
        u = R(2) ** (8 - int(F.precision())) * (n + 1)
        for a, b in zip(A, B):
            for j in range(k):
                terms = [x * y[j] for x, y in zip(a, Y)]
                if abs(sum(terms, -b[j])) > u * sum((abs(t) for t in terms), abs(b[j])):
                    raise ValueError("matrix equation has no solutions")
    return Y


def _solve_right(M, B, check=True, extend=True):
    """x with M x = B, B a vector or a matrix, as Sage: over RDF and CDF by
    LAPACK (an LU solve for a square matrix, LinAlgError when it is
    singular; otherwise the minimum-norm least squares solution); over RR,
    CC and RealField(p) by Gaussian elimination in the field's own
    arithmetic (an inconsistent system is a ValueError there, where Sage
    returns an unchecked solution).  B moves to the common field first.

    EXAMPLES::

        sage: matrix(RDF, [[1, 0, 0], [0, 1, 0]]).solve_right(vector(RDF, [1, 2]))
        (1.0, 2.0, 0.0)
        sage: matrix(RR, [[RR("1e310")]]).solve_right(vector(RR, [RR("1e310")]))
        (1.00000000000000)
        sage: matrix(RR, [[1, 1], [1, 1]]).solve_right(vector(RR, [1, 1]))
        (1.00000000000000, 0.000000000000000)
    """
    import _sage_ffmat
    try:
        L = B.base_ring()
    except AttributeError:
        raise TypeError("the second argument must be a vector or a matrix")
    is_vec = not callable(getattr(B, "nrows", None))
    m, n = M.nrows(), M.ncols()
    if is_vec:
        if m != B.degree():
            raise ValueError("number of rows of self must equal degree of right-hand side")
        k = 1
    else:
        if m != B.nrows():
            raise ValueError("number of rows of self must equal number of rows of right-hand side")
        k = B.ncols()
    P = _solve_field(M._base, L)
    if P is _sa().SR:
        # (over the Symbolic Ring, as Sage: its matrices solve there)
        # (of M's shape, also with no rows: matrix(F, 0, 2) solves to 2 x k)
        return _sa().matrix(P, m, n, [P(x) for r in M._rows for x in r]).solve_right(B)
    _sage_ffmat._admit_size(P, max(m, n), k)
    e = [P(x) for x in B.list()]
    b = [e[i * k:(i + 1) * k] for i in range(m)]
    A = M._rows if P is M._base else [[P(x) for x in r] for r in M._rows]
    if P is RDF or P is CDF:
        np = _np()
        dt = complex if P is CDF else float
        # (checked first, as SciPy's, also when there is nothing to solve)
        _finite(*[np.array([[dt(x) for x in r] for r in R], dtype=dt) for R in (A, b) if R and R[0]])
        if m == 0 or n == 0 or k == 0:
            X = [[P.zero()] * k for _ in range(n)]
        else:
            a = np.array([[dt(x) for x in r] for r in A], dtype=dt)
            bb = np.array([[dt(x) for x in r] for r in b], dtype=dt)
            X = [[_scalar(P, t) for t in r] for r in _solve_array(a, bb).tolist()]
    else:
        X = None
        if _sage_ffmat._mp_field(P) and m == n:
            # (RealField(p), p > 53: the multiprecision core's LU, None when singular)
            x = _sage_ffmat._mp(_sage_ffmat.FFMatrix(P, A, n), "solve_right", _sage_ffmat.FFMatrix(P, b, k))
            X = None if x is None else x._rows
        if X is None:
            X = _field_solve(A, n, b, k, P)
    if is_vec:
        return _sa().vector(P, [r[0] for r in X])
    return _sage_ffmat.FFMatrix(P, X, k)


def _solve_left(M, B, check=True, extend=True):
    """x with x M = B, as Sage: the transpose's solve_right."""
    if not callable(getattr(B, "nrows", None)) and callable(getattr(B, "base_ring", None)):
        try:
            return _solve_right(M.transpose(), B, check, extend)
        except ValueError as e:
            raise e.__class__(str(e).replace("row", "column"))
    t = B.transpose()
    try:
        return _solve_right(M.transpose(), t, check, extend).transpose()
    except ValueError as e:
        raise e.__class__(str(e).replace("row", "column"))


def _numpy(M, dtype=None):
    return _array(M)


def _is_symmetric(M, tol=0):
    return M.is_square() and all(abs(complex(M._rows[i][j]) - complex(M._rows[j][i])) <= tol for i in range(M.nrows()) for j in range(M.ncols()))


def _diagonal(M):
    return [M._rows[i][i] for i in range(min(M.nrows(), M.ncols()))]


def _by_kind(double, generic):
    # (Sage's method over RDF and CDF, or its generic matrices' over RR, CC and RealField(p))
    return lambda M, *a, **k: (double if _dd(M) else generic)(M, *a, **k)


# (each named as Sage's method, which errors such as an unexpected keyword argument name)
for _name, _f in [("eigenvalues", _dd_eigenvalues), ("eigenvalues", _generic_eigenvalues), ("SVD", _SVD),
                  ("singular_values", _dd_singular_values), ("singular_values", _generic_singular_values),
                  ("QR", _dd_QR), ("QR", _generic_QR), ("LU", _dd_LU), ("LU", _generic_LU), ("condition", _condition),
                  ("norm", _dd_norm), ("norm", _generic_norm), ("solve_right", _solve_right), ("solve_left", _solve_left)]:
    _f.__name__ = _f.__qualname__ = _name
del _name, _f

NUMERIC = {
    "eigenvalues": _by_kind(_dd_eigenvalues, _generic_eigenvalues), "eigenvectors_right": _eigenvectors_right,
    "eigenvectors_left": _eigenvectors_left, "right_eigenvectors": _eigenvectors_right, "left_eigenvectors": _eigenvectors_left,
    "eigenmatrix_right": _eigenmatrix_right, "SVD": _SVD, "singular_values": _by_kind(_dd_singular_values, _generic_singular_values),
    "QR": _by_kind(_dd_QR, _generic_QR), "LU": _by_kind(_dd_LU, _generic_LU), "condition": _condition,
    "norm": _by_kind(_dd_norm, _generic_norm), "numpy": _numpy, "is_symmetric": _is_symmetric,
}

# methods that answer (as Sage) over RealField(p) and ComplexField(p) of any precision
_ANY_PRECISION = frozenset(["QR", "LU", "norm", "eigenvalues", "singular_values"])
# methods only RDF and CDF matrices have in Sage
_DOUBLE_ONLY = frozenset(["condition"])
