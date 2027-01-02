"""Integers, in Magma mode: roots, powers, logarithms, bits, factors, continued fractions.

The intrinsics are named in lib/_magma.py's _PIECES, and each is loaded at its first call.  They get elements
over finite fields too, and refuse in words what they don't take."""

from _magma import (MRange, MSeq, Matrix, MagmaError, PrimeDivisors, _Fault, _MFFMat, _MIntFact, _MMatrix, _NOVAL,
                    _ZZ, _arg_error, _bad_types, _heap_admit, _int, _int_squarefree,
                    _iroot, _math, _multi, _no_root, _num, _pairs, _perfect_power, _qelt, _sa, _type_of)


def _unsupported(name, detail):
    raise MagmaError("%s is not supported yet for %s" % (name, detail), "'%s'" % name)


def _other(name, args):
    # Only confirmed type errors can be caught. An unimplemented overload
    # must propagate, even through a program that catches ordinary errors.
    x = args[0]
    if _num(x) and not _int(x):
        if len(args) == 1 and name in ("IsPower", "IsSquarefree", "Squarefree"):
            return _bad_types(name, args)
        if name in ("Iroot", "Ilog") and _int(args[1]):
            return _bad_types(name, args)
    if name == "IsIntegral" and (isinstance(x, _MFFMat) or isinstance(x, _MMatrix) and x._base is _sa.QQ):
        return _bad_types(name, args)
    kinds = ", ".join(_type_of(a) for a in args)
    return MagmaError("%s is not supported yet for %s" % (name, kinds), "'%s'" % name)


def _integers(name, *args):
    if not all(_int(x) for x in args):
        raise _other(name, args)


def ContinuedFraction(x):
    if not _num(x):
        raise _other("ContinuedFraction", (x,))
    if x < 0:
        _unsupported("ContinuedFraction", "negative arguments")
    return MSeq(int(a) for a in _sa.continued_fraction(x))


def Convergents(q):
    if not isinstance(q, (MSeq, MRange)) or isinstance(q, _MIntFact):
        raise _other("Convergents", (q,))
    # Right multiplication by [a 1; 1 0] appends the quotient a.
    p, r, s, t = 1, 0, 0, 1
    for i, a in enumerate(q):
        if not _int(a):
            raise _other("Convergents", (q,))
        if a < 0 or (i and a == 0):
            _unsupported("Convergents", "negative quotients or a zero after the first quotient")
        p, r, s, t = a * p + r, p, a * s + t, s
    if not s:
        _unsupported("Convergents", "an empty sequence")
    return Matrix(_ZZ, 2, 2, [p, r, s, t])


def _from_factors(name, F):
    if not isinstance(F, _MIntFact):
        raise _other(name, (F,))
    value = 1
    for p, e in _pairs(name, F):
        # An assigned pair can have an arbitrarily large exponent.
        _heap_admit((value.bit_length() + e * (p.bit_length() - 1) + 7) // 8, name)
        value *= p ** e
    return value


def FactorizationToInteger(F):
    return _from_factors("FactorizationToInteger", F)


def Facint(F):
    return _from_factors("Facint", F)


def IsPower(n, k=None):
    if not _int(n) or (k is not None and not _int(k)):
        raise _other("IsPower", (n,) if k is None else (n, k))
    if n < 2:
        if k is not None or n >= 0:
            _unsupported("IsPower", "integers below two")
        raise _arg_error("IsPower", "The integer to test must be at least two", _Fault)
    if k is not None:
        if k < 2:
            _unsupported("IsPower", "exponents below two")
        if k >= n.bit_length() or _iroot(n, k) ** k != n:
            return _no_root()
        _unsupported("IsPower", "the extra return values of an exact power with a specified exponent")
    base, exponent = _perfect_power(int(n))
    if exponent == 1:
        return _multi([False, _NOVAL, _NOVAL])
    if not _sa.is_prime(exponent):
        _unsupported("IsPower", "integers with several possible exponents")
    return _multi([True, base, exponent])


def Iroot(n, k):
    _integers("Iroot", n, k)
    if k < 2:
        if k >= 0:
            _unsupported("Iroot", "root degrees zero and one")
        raise _arg_error("Iroot", "The root degree must be at least two", _Fault)
    if n < 0:
        _unsupported("Iroot", "negative radicands")
    if n < 2 or k >= n.bit_length():
        return int(n != 0)
    return _iroot(int(n), int(k))


def IsIntegral(x):
    if not _num(x):
        raise _other("IsIntegral", (x,))
    if not _int(x) and x.denominator == 1:
        _unsupported("IsIntegral", "rational field elements with denominator one")
    return _int(x)


def IsSquarefree(n):
    _integers("IsSquarefree", n)
    return _sa.is_squarefree(int(n))


def Squarefree(n):
    _integers("Squarefree", n)
    if n <= 0:
        _unsupported("Squarefree", "nonpositive integers")
    return _int_squarefree(int(n))


def _radical(n):
    # Group arguments are handled by _of_groups before this fallback.
    if _int(n):
        raise _bad_types("Radical", (n,))
    raise MagmaError("Radical of a %s is not supported yet" % _type_of(n), "'Radical'")


def PrimeBasis(n):
    _integers("PrimeBasis", n)
    if abs(n) < 2:
        _unsupported("PrimeBasis", "zero and units")
    return PrimeDivisors(n)


def ExactQuotient(x, n):
    if not _num(x) or not _int(n):
        raise _other("ExactQuotient", (x, n))
    if n == 0:
        _unsupported("ExactQuotient", "division by zero")
    if not _int(x):
        return _qelt(_qelt(x) / n)
    q, r = divmod(x, n)
    if r:
        if x < 0 or n < 0:
            _unsupported("ExactQuotient", "a negative integer that the other does not divide exactly")
        raise _arg_error("ExactQuotient", "The division leaves a nonzero remainder", _Fault)
    return q


def BestApproximation(x, bound):
    if not _num(x) or not _int(bound):
        raise _other("BestApproximation", (x, bound))
    if bound < 1 or (not _int(x) and x.denominator > bound):
        _unsupported("BestApproximation", "a bound below the reduced denominator")
    return x


def Conjugate(x):
    if not _num(x):
        raise _other("Conjugate", (x,))
    return x


def AbsoluteValue(x):
    if not _num(x):
        raise _other("AbsoluteValue", (x,))
    return abs(x)


def ShiftLeft(n, k):
    _integers("ShiftLeft", n, k)
    if k < 0:
        _unsupported("ShiftLeft", "negative shifts")
    if n == 0:
        return 0
    _heap_admit((n.bit_length() + k + 7) // 8, "ShiftLeft")
    return int(n) << int(k)


def ShiftRight(n, k):
    _integers("ShiftRight", n, k)
    if k < 0:
        _unsupported("ShiftRight", "negative shifts")
    if k >= n.bit_length():
        return -1 if n < 0 else 0
    return int(n) >> int(k)


def BitwiseAnd(a, b):
    _integers("BitwiseAnd", a, b)
    return a & b


def BitwiseOr(a, b):
    _integers("BitwiseOr", a, b)
    return a | b


def BitwiseXor(a, b):
    _integers("BitwiseXor", a, b)
    return a ^ b


def Ilog2(n):
    _integers("Ilog2", n)
    if n < 1:
        _unsupported("Ilog2", "nonpositive integers")
    return n.bit_length() - 1


def Ilog(base, n):
    _integers("Ilog", base, n)
    if base < 2:
        if base >= 0:
            _unsupported("Ilog", "bases zero and one")
        raise _arg_error("Ilog", "The logarithm base must be at least two", _Fault)
    if n < 1:
        _unsupported("Ilog", "nonpositive integers")
    if base > n:
        return 0
    # base >= 2^d bounds the exponent above by floor(log2(n) / d).
    low, high = 1, Ilog2(n) // Ilog2(base) + 1
    while high - low > 1:
        mid = (low + high) // 2
        if base ** mid <= n:
            low = mid
        else:
            high = mid
    return low


def IsCoprime(a, b):
    _integers("IsCoprime", a, b)
    return _math.gcd(a, b) == 1


# name: (summary, example, independent check of the example)
HELP = {
    "ContinuedFraction": (
        "The partial quotients of a nonnegative rational number.",
        "> ContinuedFraction(37/11);\n[ 3, 2, 1, 3 ]",
        "37/11 equals 3 + 1/(2 + 1/(1 + 1/3)).",
    ),
    "Convergents": (
        "The last two convergents as columns of numerators and denominators, most recent first.",
        "> Convergents(ContinuedFraction(8/5));\n[8 3]\n[5 2]",
        "The quotients are 1, 1, 1, 2. Dropping the last leaves 3/2.",
    ),
    "FactorizationToInteger": (
        "The product of the prime powers of an integer factorization, without the sign.",
        "> FactorizationToInteger(Factorization(147));\n147",
        "Three times seven squared is 147.",
    ),
    "Facint": (
        "Reconstruct the absolute value from an integer factorization.",
        "> Facint(Factorization(242));\n242",
        "Two times eleven squared is 242.",
    ),
    "IsPower": (
        "Test an integer at least two for a perfect power and return its base and exponent when unique.",
        "> IsPower(343);\ntrue 7 3",
        "The prime seven occurs exactly three times in the factorization.",
    ),
    "Iroot": (
        "The largest integer whose k-th power is at most n, for n nonnegative and k at least two.",
        "> Iroot(126,3);\n5",
        "Five cubed is 125 and six cubed is 216.",
    ),
    "IsIntegral": (
        "Whether a rational number is an integer.",
        "> IsIntegral(13/8);\nfalse",
        "Eight does not divide thirteen.",
    ),
    "IsSquarefree": (
        "Whether no prime square divides the integer n.",
        "> IsSquarefree(42);\ntrue",
        "The three factors 2, 3 and 7 are distinct primes.",
    ),
    "Squarefree": (
        "Return s and m with n equal to s times m squared, s squarefree and m positive.",
        "> Squarefree(150);\n6 5",
        "150 is 6 times 5 squared, and 6 has distinct prime factors.",
    ),
    "PrimeBasis": (
        "The distinct prime divisors of an integer of absolute value at least two, in increasing order.",
        "> PrimeBasis(539);\n[ 7, 11 ]",
        "539 is seven squared times eleven.",
    ),
    "ExactQuotient": (
        "Divide by an integer, requiring exact divisibility for integer dividends.",
        "> ExactQuotient(391,17);\n23",
        "Seventeen times twenty-three is 391.",
    ),
    "BestApproximation": (
        "Return x when its reduced denominator already meets the bound.",
        "> BestApproximation(18/33,12);\n6/11",
        "The exact value has denominator eleven, so its error is zero.",
    ),
    "Conjugate": (
        "The conjugate of an integer or rational number is the number itself.",
        "> Conjugate(19/8);\n19/8",
        "Complex conjugation fixes the rational numbers.",
    ),
    "AbsoluteValue": (
        "The absolute value of an integer or rational number.",
        "> AbsoluteValue(-23/13);\n23/13",
        "The distance from zero is 23/13.",
    ),
    "ShiftLeft": (
        "Shift n left by k bits, multiplying by two to the power k.",
        "> ShiftLeft(13,5);\n416",
        "Thirteen times 32 is 416.",
    ),
    "ShiftRight": (
        "Shift n right by k bits, rounding toward negative infinity.",
        "> ShiftRight(-37,3);\n-5",
        "The floor of -37/8 is -5.",
    ),
    "BitwiseAnd": (
        "The bitwise intersection of two signed integers.",
        "> BitwiseAnd(43,30);\n10",
        "The common set bits have values 8 and 2.",
    ),
    "BitwiseOr": (
        "The bitwise union of two signed integers.",
        "> BitwiseOr(43,30);\n63",
        "Together these operands set exactly the six low bits.",
    ),
    "BitwiseXor": (
        "The bitwise exclusive or of two signed integers.",
        "> BitwiseXor(43,30);\n53",
        "The differing bits have values 32, 16, 4 and 1.",
    ),
    "Ilog2": (
        "The largest exponent e with two to the power e at most n.",
        "> Ilog2(511);\n8",
        "511 lies between 256 and 512.",
    ),
    "Ilog": (
        "The largest exponent e with base to the power e at most n.",
        "> Ilog(5,624);\n3",
        "Five cubed is 125 and the next power is 625.",
    ),
    "IsCoprime": (
        "Whether the greatest common divisor of a and b is one.",
        "> IsCoprime(35,64);\ntrue",
        "The only prime divisor of 64 is two, which does not divide 35.",
    ),
}

# the areas of the help index that the names belong to
AREAS = ["integers"]

# the named parameters that a function takes: {"Name": {"Parameter": whether a value is of its type}}
PARAMS = {}

# the names that take a string or a boolean, and the places of these arguments: {"Name": {str: {0}, bool: {1}}}; anywhere
# else one is refused before the function is called
TAKES = {}
