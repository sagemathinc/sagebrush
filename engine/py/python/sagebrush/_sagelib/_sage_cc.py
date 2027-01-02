"""The elements of CC, Sage's complex field of 53 bits, as numbers of _sage_cc53().

An element of CC whose parts are doubles is a ComplexNumber (_sage_matrix),
any other a _WideComplex (_sage_real). Both take their arithmetic and their
functions from Element, which hands the parts to _sage_cc53().
"""
from fractions import Fraction as _F


def _cc53():
    # (loaded with the first operation, not with Sage mode)
    import _sage_cc53
    return _sage_cc53


def number(x):
    """The RealNumberMP x (of any precision) as a part, rounded to nearest."""
    from _sage_real import _cc_mp, _log_number
    R = _cc_mp()._R
    # (a decimal literal is rounded from its digits)
    return _cc53().part(_log_number(x if x._R is R else R(x)))


def element(z):
    """The element of CC with the parts z."""
    x, y = z
    if type(x) is float and type(y) is float:
        from _sage_matrix import ComplexNumber
        return ComplexNumber(x, y)
    from _sage_real import _WideComplex, _cc_mp, _log_element
    C = _cc_mp()
    return _WideComplex(C, _log_element(C._R, _cc53().wide(x)), _log_element(C._R, _cc53().wide(y)))


def real_element(x):
    """The element of RR with the part x."""
    if type(x) is float:
        from sage_all import RealNumber
        return RealNumber(x)
    from _sage_lang import _rr_from_mp, _rr_mp
    from _sage_real import _log_element
    return _rr_from_mp(_log_element(_rr_mp(), _cc53().wide(x)))


def _gaussian(o):
    """The parts in CC of a symbolic a + b*I with rational a and b, b != 0, each rounded once; else None. (Sage has
    these numbers outside its symbolic ring.)"""
    s = o._s
    if s[:1] != "z":
        return None
    from _sage_real import _cc_mp
    R = _cc_mp()._R
    a, b = s[1:].split(";")[:2]
    return number(R(_F(a))), number(R(_F(b)))


def algebraic_parts(o):
    """The parts in CC of an algebraic number o (of QQbar, AA or a number field with an embedding), each rounded once,
    whatever its size; None for any other o, and for a rational element of a number field.

    EXAMPLES::

        sage: K.<i> = QuadraticField(-1); CC((1 + 2*i)^1000), CC(1 + QQ(10)^-330*i), CC(QQ(10)^-315*i)
        (7.93311113822324e348 + 2.95013451586842e349*I, 1.00000000000000 + 1.00000000000000e-330*I, 1.00000000000000e-315*I)
        sage: 1/CC((1 + 2*i)^-1000), CC(QQbar(1 + 2*i)^1000) == CC(1)*(1 + 2*i)^1000
        (7.93311113822324e348 + 2.95013451586842e349*I, True)
    """
    import _sage_real
    if type(o).__name__ not in _ALGEBRAIC:
        o = _sage_real._embedded_value(o)
        if o is None:
            return None
    from _sage_qqbar import _double
    z = o._rounded(_double, 53)
    # (a rounding to doubles says enough only where both parts are inside their normal range, or 0)
    if all(not q or -1020 < q.numerator.bit_length() - q.denominator.bit_length() < 1020 for q in z):
        return float(z[0]), float(z[1])
    R = _sage_real._cc_mp()._R
    return tuple(number(R(q)) for q in o._rounded(R, 53))


_ALGEBRAIC = ("AlgebraicNumber", "AlgebraicReal")


def parts(o):
    """The parts of a number o that an element of CC meets in CC, else None:
    o is no number, or its field is coarser than CC or doesn't come into CC."""
    if type(o) is complex or type(o).__name__ == "ComplexNumber":
        o = complex(o)
        return o.real, o.imag
    import _sage_real
    o = getattr(o, "_mp", None) or o  # (an element of RR past the doubles)
    if isinstance(o, _sage_real.ComplexNumberMP):
        return (number(o._re), number(o._im)) if o._C._prec >= 53 else None
    if isinstance(o, _sage_real.RealNumberMP):
        return (number(o), 0.0) if o._R._prec >= 53 else None
    if isinstance(o, (int, _F)):
        # (exact, and rounded once: 10^400 and 1/10^400 are in CC)
        return number(_sage_real._cc_mp()._R(o)), 0.0
    if type(o).__name__ in _ALGEBRAIC:
        return algebraic_parts(o)
    from _sage_matrix import _cc_or_none
    z = _cc_or_none(o)
    return None if z is None else (z.real, z.imag)


class Element:
    """What all elements of CC have in common; _parts() are their parts.

    EXAMPLES::

        sage: z = CC(2^600, 1); z, z * z, ~z
        (4.14951556888099e180 + 1.00000000000000*I, 1.72184794563858e361 + 8.29903113776199e180*I, 2.40991986510288e-181 - 5.80771375621750e-362*I)
    """

    __slots__ = ()

    def _call(self, name, *more):
        return element(getattr(_cc53(), name)(self._parts(), *more))

    def _operate(self, name, o, swap=False):
        """The operation name (add, sub, mul, div) of self and o, or of o and
        self with swap."""
        if getattr(o, "_is_ffmatrix", False):
            return NotImplemented
        a, b = self._parts(), parts(o)
        if b is None and type(o).__name__ == "Expression":
            b = _gaussian(o)
            if b is None and type(self).__name__ == "_WideComplex":
                from _sage_matrix import _cc_of_nonreal_number
                z = _cc_of_nonreal_number(o)
                if z is None:
                    raise NotImplementedError("%s, an element of CC past the double range, has no symbolic form in sagebrush yet" % (self,))
                b = z.real, z.imag
        if b is None:
            return self._coarser(name, o, swap)
        f = getattr(_cc53(), name)
        return element(f(b, a) if swap else f(a, b))

    def _coarser(self, name, o, swap):
        """The same with a number of a coarser field, in that field."""
        import _sage_real
        if not isinstance(o, (_sage_real.ComplexNumberMP, _sage_real.RealNumberMP)):
            return NotImplemented
        x, y = _sage_real.ComplexNumberMP._pair(self._as_mp(), o)
        return y._apply(name, x._numbers()) if swap else x._apply(name, y._numbers())

    def _as_mp(self):
        """self as a number of the 53-bit field of _sage_real."""
        import _sage_real
        C = _sage_real._cc_mp()
        x, y = self._parts()
        return _sage_real.ComplexNumberMP(C, _sage_real._log_element(C._R, _cc53().wide(x)), _sage_real._log_element(C._R, _cc53().wide(y)))

    def __add__(self, o):
        return self._operate("add", o)

    __radd__ = __add__

    def __sub__(self, o):
        return self._operate("sub", o)

    def __rsub__(self, o):
        return self._operate("sub", o, True)

    def __mul__(self, o):
        return self._operate("mul", o)

    __rmul__ = __mul__

    def __truediv__(self, o):
        return self._operate("div", o)

    def __rtruediv__(self, o):
        return self._operate("div", o, True)

    def __neg__(self):
        return self._call("neg")

    def __invert__(self):
        return self._call("inv")

    def __pow__(self, n, mod=None):
        # (pow(z, n, m): Sage's CC ignores the modulus)
        if type(n).__name__ == "Expression" and _gaussian(n) is None:
            # (a symbolic exponent, as Sage: CC(1, 2)^x is e^(log(CC(1, 2))*x))
            import sage_all
            from _sage_expr import _atom
            if self.is_zero() and _atom(n._s) is not None:
                return sage_all.SR(self) ** n  # (0^pi: no logarithm)
            return sage_all.exp(self.log() * n)
        if isinstance(n, _F):
            return self._call("power_ratio", int(n.numerator), int(n.denominator))
        if isinstance(n, int) or type(n).__name__ == "Integer":
            return self._call("power_int", int(n))
        if isinstance(n, str):
            raise TypeError("unsupported operand type(s) for ** or pow(): 'ComplexNumber' and 'str'")
        return self._operate("power", n)

    def __rpow__(self, b):
        return self._operate("power", b, True)

    def n(self, prec=None, digits=None):
        """The number with prec bits, at most 53, or digits decimal digits.

        EXAMPLES::

            sage: CC(1, 2).n(20), CC(2^1200).n(), CC(2^-1200).n()
            (1.0000 + 2.0000*I, 1.72184794563858e361, 5.80771375621750e-362)
        """
        return self._as_mp().n(prec, digits)

    numerical_approx = n

    def conjugate(self):
        """The complex conjugate.

        EXAMPLES::

            sage: CC(1, 2).conjugate()
            1.00000000000000 - 2.00000000000000*I
        """
        return self._call("conjugate")

    def abs(self):
        """The absolute value, rounded once.

        EXAMPLES::

            sage: CC(3, 4).abs(), abs(CC(1, 2)), CC(2^1023, 2^1023).abs()
            (5.00000000000000, 2.23606797749979, 1.27116100615365e308)
        """
        return real_element(_cc53().absolute(self._parts()))

    def __abs__(self):
        """|z| as an element of RR.

        EXAMPLES::

            sage: abs(CC(3, 4))
            5.00000000000000
        """
        return self.abs()

    def norm(self):
        """The square of the absolute value, rounded once, an element of RR.

        EXAMPLES::

            sage: CC(1, 2).norm(), CC(10^200).norm()
            (5.00000000000000, 1.00000000000000e400)
        """
        return real_element(_cc53().norm(self._parts()))

    def arg(self):
        """The argument, from -pi to pi, rounded once, an element of RR.

        EXAMPLES::

            sage: CC(1, 2).arg(), CC(-1, 0).argument()
            (1.10714871779409, 3.14159265358979)
        """
        return real_element(_cc53().arg(self._parts()))

    argument = arg

    def sqrt(self, all=False):
        """The principal square root, each part rounded once; with all, the
        list of both roots ([0] for 0).

        EXAMPLES::

            sage: CC(-4, 0).sqrt(), CC(3, 4).sqrt()
            (2.00000000000000*I, 2.00000000000000 + 1.00000000000000*I)
            sage: CC(-4, 0).sqrt(all=True), CC(0).sqrt(all=True)
            ([2.00000000000000*I, -2.00000000000000*I], [0.000000000000000])
        """
        if not all:
            return self._call("sqrt")
        return [element(z) for z in _cc53().sqrt_all(self._parts())]

    def nth_root(self, n, all=False):
        """The principal n-th root, self^(1/n); with all, the list of the n
        roots, |self|^(1/n) e^((arg(self) + 2 pi k) I/n) for k = 0, ..., n - 1.

        EXAMPLES::

            sage: CC(-8).nth_root(3), CC(2, 11).nth_root(3)
            (1.00000000000000 + 1.73205080756888*I, 2.00000000000000 + 1.00000000000000*I)
            sage: CC(16).nth_root(4, all=True)  # sagebrush only
            [2.00000000000000, 2.00000000000000*I, -2.00000000000000, -2.00000000000000*I]
        """
        from _sage_poly import ZZ
        n = int(ZZ(n))
        if not all:
            return self._call("nth_root", n)
        return [element(z) for z in _cc53().nth_root_all(self._parts(), n)]

    def log(self, base=None):
        """The principal logarithm, log|z| + arg(z) I with -pi < arg(z) <= pi
        (or to a base: the quotient of the two logarithms), each part rounded
        once; a NaN part gives NaN + NaN*I.

        EXAMPLES::

            sage: CC(2, 1).log(), CC(-1).log(), CC(-2).log()
            (0.804718956217050 + 0.463647609000806*I, 3.14159265358979*I, 0.693147180559945 + 3.14159265358979*I)
            sage: CC(-1).log(2), CC(0).log(), CC(2, 1).log(1)
            (4.53236014182719*I, -infinity, +infinity + +infinity*I)
            sage: CC(2).log(1), CC(0).log(2), CC(2).log(SR(2)), CC(-8).log(2)
            (+infinity + NaN*I, -infinity, 1.00000000000000, 3.00000000000000 + 4.53236014182719*I)

        A base past the doubles has its own logarithm, and a symbolic base has
        to be a number, as in Sage::

            sage: CC(2, 3).log(RR('1e400'))
            0.00139242919038355 + 0.00106705472713867*I
            sage: CC(2).log(e)
            Traceback (most recent call last):
            ...
            TypeError: unable to convert 'e' to a real number

        The real part is right to the last digit next to |z| = 1 too, where
        Sage prints 0; and a base may be negative or complex::

            sage: CC(3/5, 4/5).log(), CC(1, 1).log(-2)  # sagebrush only
            (2.22044604925031e-17 + 0.927295218001612*I, 0.261605080886352 - 0.0525984060519826*I)

        A part may lie past the doubles::

            sage: CC(1e100, 1e-300).log()
            230.258509299405 + 1.00000000000000e-400*I
        """
        if base is None:
            x, y = self._parts()
            if type(x) is float and type(y) is float:
                from _sage_log53 import clog
                z = clog(x, y)
                if z is not None:
                    return element(z)
        from _sage_real import _cc_from_mp
        return _cc_from_mp(self._as_mp().log(base))


def _function(name, what, value):
    def f(self):
        return self._call(name)
    f.__name__ = f.__qualname__ = name
    f.__doc__ = """%s, each part rounded once.

        EXAMPLES::

            sage: CC(1, 2).%s()
            %s
        """ % (what[0].upper() + what[1:], name, value)
    return f


_TABLE = (
    ("exp", "the exponential", "-1.13120438375681 + 2.47172667200482*I"),
    ("sin", "the sine", "3.16577851321617 + 1.95960104142161*I"),
    ("cos", "the cosine", "2.03272300701967 - 3.05189779915180*I"),
    ("tan", "the tangent", "0.0338128260798967 + 1.01479361614663*I"),
    ("cot", "the cotangent", "0.0327977555337526 - 0.984329226458191*I"),
    ("sec", "the secant", "0.151176298265577 + 0.226973675393722*I"),
    ("csc", "the cosecant", "0.228375065599687 - 0.141363021612408*I"),
    ("sinh", "the hyperbolic sine", "-0.489056259041294 + 1.40311925062204*I"),
    ("cosh", "the hyperbolic cosine", "-0.642148124715520 + 1.06860742138278*I"),
    ("tanh", "the hyperbolic tangent", "1.16673625724092 - 0.243458201185725*I"),
    ("coth", "the hyperbolic cotangent", "0.821329797493852 + 0.171383612909185*I"),
    ("sech", "the hyperbolic secant", "-0.413149344266940 - 0.687527438655479*I"),
    ("csch", "the hyperbolic cosecant", "-0.221500930850509 - 0.635493799253900*I"),
    ("arcsin", "the arcsine", "0.427078586392476 + 1.52857091948100*I"),
    ("arccos", "the arccosine", "1.14371774040242 - 1.52857091948100*I"),
    ("arctan", "the arctangent", "1.33897252229449 + 0.402359478108525*I"),
    ("arcsinh", "the inverse hyperbolic sine", "1.46935174436819 + 1.06344002357775*I"),
    ("arccosh", "the inverse hyperbolic cosine", "1.52857091948100 + 1.14371774040242*I"),
    ("arctanh", "the inverse hyperbolic tangent", "0.173286795139986 + 1.17809724509617*I"),
    ("arccoth", "the inverse hyperbolic cotangent", "0.173286795139986 - 0.392699081698724*I"),
    ("arcsech", "the inverse hyperbolic secant", "0.396568230112329 - 1.38447827268708*I"),
    ("arccsch", "the inverse hyperbolic cosecant", "0.215612418555830 - 0.401586391667806*I"),
)
for _name, _what, _value in _TABLE:
    setattr(Element, _name, _function(_name, _what, _value))
_FUNCTIONS = frozenset(_name for _name, _what, _value in _TABLE) | {"arccot", "arcsec", "arccsc"}


def _function(name, z):
    """The function name of an element z of CC, or None if it isn't one of
    the exponential, the logarithm, (hyperbolic) trigonometric and inverse
    functions, or the argument."""
    if name in ("arg", "log"):
        return getattr(z, name)()
    return z._call(name) if name in _FUNCTIONS else None


def convert(re, im=None):
    """CC(re, im), re + im*I, for numbers (or strings) of any size."""
    import _sage_real
    C = _sage_real._cc_mp()

    def pair(x):
        x = getattr(x, "_mp", None) or x
        if isinstance(x, _sage_real.RealNumberMP):
            return number(x), 0.0
        if isinstance(x, str) and x.strip(" ()")[-1:] in ("j", "J"):
            # (Python's writing: b*I or a + b*I without spaces, b*I last)
            x = x.strip(" ()")[:-1]
            k = max((i for i, c in enumerate(x) if c in "+-" and x[i - 1:i] not in ("e", "E")), default=0)
            y = x[k:] + ("" if x[-1:].isdigit() or x[-1:] == "." else "1")
            return number(C._R(x[:k] or 0)), number(C._R(y))
        if type(x).__name__ == "Expression":
            z = _gaussian(x)
            if z is not None:
                return z
        if not isinstance(x, _sage_real.ComplexNumberMP):
            x = C(x)
        return number(x._re), number(x._im)
    z = pair(re)
    if im is None:
        return element(z)
    w = pair(im)
    if z[1] == 0 and w[1] == 0:
        return element((z[0], w[0]))
    return element(_cc53().add(z, _cc53().mul((0.0, 1.0), w)))
