"""Real functions and complex components for Magma mode.

Use the bundled mpmath.libmp functions on binary values. No decimal text
or machine double intervenes between a field element and its image.
"""

import _magma as m


def _unsupported(name, detail):
    raise m._Refusal("%s %s is not supported yet" % (name, detail), "'%s'" % name)


def _real(name, x):
    if not m._real_ok(x):
        _unsupported(name, "with this argument")
    return m.MReal.of(x)


def _evaluate(name, op, x, y=None, reciprocal=False):
    import _sage_real as sr
    from mpmath import libmp as mp

    args = [mp.from_man_exp(x.m, x.e)]
    if y is not None:
        args.append(mp.from_man_exp(y.m, y.e))
    fn = getattr(mp, "mpf_" + op)
    bits = m._bits(x.prec)
    # For x = 1+d, libmp takes the log of a number near 1+sqrt(2d).
    # Rounding that sum can cost half the input bits in the logarithm:
    # the smallest positive d in this field is 2**(1-bits). Restore
    # those bits before the refinement estimates the rounding error.
    extra = (bits + 1) // 2 if op == "acosh" and 1 < x < 2 else 0

    # Reuse the engine's precision refinement. It repeats the computation
    # with more guard bits when the result is near a rounding midpoint.
    def at(field):
        raw = fn(*args, field._prec + extra, "n")
        if reciprocal:
            raw = mp.mpf_div(mp.fone, raw, field._prec, "n")
        if not raw[1] and raw[2]:
            _unsupported(name, "at this argument")
        if raw[1]:
            m._check_real_exponent(raw[2] + raw[3] - bits)
        return sr._from_mpf(field, raw)

    try:
        value = sr._ziv_eval(sr.RealField_(bits), at)
    except (ArithmeticError, ValueError, NotImplementedError):
        _unsupported(name, "at this argument and precision")
    m._check_real_exponent(value._e)
    return m.MReal(value._m, value._e, x.prec)


def _unary(name, op, argument):
    x = _real(name, argument)
    if name in ("Cot", "Cosec") and not x.m:
        _unsupported(name, "at zero")
    # An exact rational just outside a closed interval can round to its
    # endpoint. For the open interval, the rounded input must be inside too.
    if ((name in ("Arcsin", "Arccos") and abs(argument) > 1)
            or (name == "Argcosh" and argument < 1)
            or (name == "Argtanh" and abs(x) >= 1)):
        _unsupported(name, "outside its real domain")
    # Avoid forming an enormous exponential for a result already outside
    # MReal's exponent range. For x > 1, erfc(x) < exp(-x*x).
    if name in ("Sinh", "Cosh") and abs(x) > m._REAL_EXP_BITS:
        _unsupported(name, "outside the real exponent range")
    if name == "Erfc" and x > 1 and x.frac() ** 2 > m._REAL_EXP_BITS:
        _unsupported(name, "outside the real exponent range")
    return _evaluate(name, op, x, reciprocal=name in ("Sec", "Cosec", "Cot"))


def Sin(x):
    return _unary("Sin", "sin", x)


def Cos(x):
    return _unary("Cos", "cos", x)


def Tan(x):
    return _unary("Tan", "tan", x)


def Sec(x):
    return _unary("Sec", "cos", x)


def Cosec(x):
    return _unary("Cosec", "sin", x)


def Cot(x):
    return _unary("Cot", "tan", x)


def Arcsin(x):
    return _unary("Arcsin", "asin", x)


def Arccos(x):
    return _unary("Arccos", "acos", x)


def Arctan(x):
    return _unary("Arctan", "atan", x)


def Sinh(x):
    return _unary("Sinh", "sinh", x)


def Cosh(x):
    return _unary("Cosh", "cosh", x)


def Tanh(x):
    return _unary("Tanh", "tanh", x)


def Argsinh(x):
    return _unary("Argsinh", "asinh", x)


def Argcosh(x):
    return _unary("Argcosh", "acosh", x)


def Argtanh(x):
    return _unary("Argtanh", "atanh", x)


def Erf(x):
    return _unary("Erf", "erf", x)


def Erfc(x):
    return _unary("Erfc", "erfc", x)


def AGM(x, y):
    a, b = _real("AGM", x), _real("AGM", y)
    if a.prec != b.prec or a.m <= 0 or b.m <= 0:
        _unsupported("AGM", "except for positive arguments of equal precision")
    return _evaluate("AGM", "agm", a, b)


def Re(z):
    if not isinstance(z, m._MComplex):
        _unsupported("Re", "for this argument")
    return m.Real(z)


def Im(z):
    if not isinstance(z, m._MComplex):
        _unsupported("Im", "for this argument")
    return m.Imaginary(z)


def GetDefaultRealField():
    return m.RealField()


AREAS = ["rationals and reals"]
PARAMS = {}
TAKES = {}

HELP = {
    "Sin": (
        "Return the sine of x in radians.",
        "> R := RealField(12); Sin(R!0);\n0.000000000000",
        "The sine of zero is zero."),
    "Cos": (
        "Return the cosine of x in radians.",
        "> R := RealField(12); Cos(R!0);\n1.00000000000",
        "The cosine of zero is one."),
    "Tan": (
        "Return the tangent of x in radians.",
        "> R := RealField(12); Tan(R!0);\n0.000000000000",
        "The sine vanishes and the cosine is one."),
    "Sec": (
        "Return the reciprocal of the cosine of x in radians.",
        "> R := RealField(12); Sec(R!0);\n1.00000000000",
        "The cosine of zero is one."),
    "Cosec": (
        "Return the reciprocal of the sine of x in radians.",
        "> R := RealField(12); Cosec(Pi(R)/2);\n1.00000000000",
        "The sine at a quarter turn rounds to one."),
    "Cot": (
        "Return the cotangent of x in radians.",
        "> R := RealField(12); Cot(R!(3/8));\n2.54047887302",
        "Divide cosine by sine before rounding to the given precision."),
    "Arcsin": (
        "Return the inverse sine of x in radians.",
        "> R := RealField(12); Arcsin(R!0);\n0.000000000000",
        "Zero has sine zero on the principal branch."),
    "Arccos": (
        "Return the inverse cosine of x in radians.",
        "> R := RealField(12); Arccos(R!1);\n0.000000000000",
        "Zero has cosine one on the principal branch."),
    "Arctan": (
        "Return the inverse tangent of x in radians.",
        "> R := RealField(12); Arctan(R!0);\n0.000000000000",
        "Zero has tangent zero on the principal branch."),
    "Sinh": (
        "Return the hyperbolic sine of x.",
        "> R := RealField(12); Sinh(R!0);\n0.000000000000",
        "The two exponentials in the difference both equal one."),
    "Cosh": (
        "Return the hyperbolic cosine of x.",
        "> R := RealField(12); Cosh(R!0);\n1.00000000000",
        "The two exponentials in the average both equal one."),
    "Tanh": (
        "Return the hyperbolic tangent of x.",
        "> R := RealField(12); Tanh(R!0);\n0.000000000000",
        "The hyperbolic sine vanishes at zero."),
    "Argsinh": (
        "Return the inverse hyperbolic sine of x.",
        "> R := RealField(12); Argsinh(R!0);\n0.000000000000",
        "The hyperbolic sine of zero is zero."),
    "Argcosh": (
        "Return the nonnegative inverse hyperbolic cosine of x.",
        "> R := RealField(12); Argcosh(R!1);\n0.000000000000",
        "The hyperbolic cosine of zero is one."),
    "Argtanh": (
        "Return the inverse hyperbolic tangent of x.",
        "> R := RealField(12); Argtanh(R!0);\n0.000000000000",
        "The hyperbolic tangent of zero is zero."),
    "Erf": (
        "Return the error function at x.",
        "> R := RealField(12); Erf(R!0);\n0.000000000000",
        "The defining integral has equal endpoints."),
    "Erfc": (
        "Return the complementary error function at x.",
        "> R := RealField(12); Erfc(R!0);\n1.00000000000",
        "The error function vanishes at zero."),
    "AGM": (
        "Return the arithmetic-geometric mean of x and y.",
        "> R := RealField(12); AGM(R!1,R!1);\n1.00000000000",
        "Both means of two ones equal one."),
    "Re": (
        "Return the real component of z at its field precision.",
        "> C<i> := ComplexField(12); Re(1+2*i);\n1.00000000000",
        "The real coefficient is one."),
    "Im": (
        "Return the imaginary component of z at its field precision.",
        "> C<i> := ComplexField(12); Im(1+2*i);\n2.00000000000",
        "The imaginary coefficient is two."),
    "GetDefaultRealField": (
        "Return the current default real field.",
        "> GetDefaultRealField();\nReal field of precision 30",
        "A new session starts at 30 decimal digits."),
}
