"""Residues, symbols and ring predicates in Magma mode."""

import math

import _magma as _m
import sage_all as _sa


def _unavailable(name, case):
    # A Sagebrush limitation must pass through a Magma try/catch.
    raise _m.MagmaError("%s %s is not supported yet." % (name, case), "'%s'" % name)


def _integers(name, *args):
    if not all(_m._int(x) for x in args):
        raise _m._bad_types(name, args)


def _modulus(name, n):
    if n < 1:
        _unavailable(name, "with a modulus below 1")
    if n == 1:
        raise _m._arg_error(name, "Use a modulus of at least 2.", _m._Fault)


def Modorder(a, m):
    _integers("Modorder", a, m)
    _modulus("Modorder", m)
    if math.gcd(a, m) != 1:
        return 0
    return int(_sa.Mod(a, m).multiplicative_order())


def Modsqrt(a, m):
    _integers("Modsqrt", a, m)
    if m < 2 or not _m.IsPrime(m):
        _unavailable("Modsqrt", "with a nonprime modulus")
    residue = a % m
    if m == 2 or not residue:
        return residue
    if _sa.jacobi_symbol(residue, m) < 0:
        raise _m._arg_error("Modsqrt", "The residue is not a square modulo this prime.", _m._Fault)
    raise _m._arg_error("Modsqrt", "Choosing between two different roots is not supported yet.")


def IsCoercible(R, x):
    if R is not _m._ZZ or not _m._num(x):
        if _m._num(R):
            raise _m._bad_types("IsCoercible", (R, x))
        _unavailable("IsCoercible", "for this conversion")
    if isinstance(x, _m._Fraction) and x.denominator != 1:
        return _m._multi([False, _m._NOVAL])
    return _m._multi([True, int(x)])


def _ring(name, R):
    if not isinstance(R, _m._MResRing):
        if _m._num(R) or isinstance(R, _m._MResElt):
            raise _m._bad_types(name, (R,))
        _unavailable(name, "for this structure")
    return R.m


def _residue(name, x):
    if not isinstance(x, _m._MResElt):
        _unavailable(name, "for this element")


def _at_outer_edge(a, m):
    # On failure only, check the next square of candidate fractions.
    # Its sides have denominator k or numerator +/-k. On the latter
    # sides solve a*d = +/-k modulo m after cancelling gcd(a,m).
    k = math.isqrt(m // 2) + 1
    r = a * k % m
    if min(r, m - r) <= k and math.gcd(k, m) == 1:
        return True
    g = math.gcd(a, m)
    if k % g:
        return False
    n = m // g
    d = (k // g) * pow(a // g, -1, n) % n
    return min(d or n, n - d) <= k


def RationalReconstruction(x):
    _residue("RationalReconstruction", x)
    m = x.R.m
    # The rounding convention for integer representatives straddling
    # the reconstruction bound has not been established.
    a = min(x.v, m - x.v)
    if a and 2 * (a - 1)**2 < m < 2 * (a + 1)**2:
        raise _m._arg_error("RationalReconstruction", "Integer residues at the rounding boundary are not supported yet.")
    try:
        q = _sa.rational_reconstruction(x.v, m)
    except ArithmeticError as err:
        if type(err) is not ArithmeticError:
            raise
        if _at_outer_edge(x.v, m):
            _unavailable("RationalReconstruction", "at the outer rounding boundary")
        return _m._multi([False, _m._NOVAL])
    if 2 * max(abs(q.numerator), q.denominator) ** 2 == m:
        raise _m._arg_error("RationalReconstruction", "The exact reconstruction bound is not supported yet.")
    return _m._multi([True, _m._qelt(q)])


def PrimitiveRoot(m):
    _integers("PrimitiveRoot", m)
    _modulus("PrimitiveRoot", m)
    try:
        g = int(_sa.primitive_root(m))
    except ValueError as err:
        if str(err) != "no primitive root":
            raise
        return 0
    if m > 4 and g != 2:
        raise _m._arg_error("PrimitiveRoot", "The choice of generator when 2 does not generate is not supported yet.")
    return g


def LegendreSymbol(a, p):
    _integers("LegendreSymbol", a, p)
    if p <= 2:
        _unavailable("LegendreSymbol", "with a second argument below 3")
    if p % 2 == 0:
        _unavailable("LegendreSymbol", "with an even second argument")
    if not _m.IsPrime(p):
        raise _m._arg_error("LegendreSymbol", "Use an odd prime as the second argument.", _m._Fault)
    return int(_sa.kronecker_symbol(a, p))


def JacobiSymbol(a, n):
    _integers("JacobiSymbol", a, n)
    if n < 0 or n == 1:
        _unavailable("JacobiSymbol", "with the denominator 1 or a negative one")
    if n % 2 == 0:
        raise _m._arg_error("JacobiSymbol", "Use an odd denominator of at least 3.", _m._Fault)
    return int(_sa.jacobi_symbol(a, n))


def KroneckerSymbol(a, n):
    _integers("KroneckerSymbol", a, n)
    return int(_sa.kronecker_symbol(a, n))


def CarmichaelLambda(n):
    _integers("CarmichaelLambda", n)
    _modulus("CarmichaelLambda", n)
    return int(_sa.carmichael_lambda(n))


def Modulus(R):
    return _ring("Modulus", R)


def Category(x):
    cat = _m.Type(x)
    if cat not in ("RngIntElt", "FldRatElt", "MonStgElt", "SeqEnum", "SetEnum", "Tup"):
        _unavailable("Category", "for this type")
    return cat


def IsCommutative(R):
    _ring("IsCommutative", R)
    return True


# In Z/mZ with m >= 2 these properties are all equivalent to
# primality of m: a finite domain is a field, a field is Euclidean,
# and each of the domain properties requires no zero divisors.
def IsField(R):
    return _m.IsPrime(_ring("IsField", R))


def IsEuclideanDomain(R):
    return _m.IsPrime(_ring("IsEuclideanDomain", R))


def IsDomain(R):
    return _m.IsPrime(_ring("IsDomain", R))


def IsPID(R):
    return _m.IsPrime(_ring("IsPID", R))


def IsUFD(R):
    return _m.IsPrime(_ring("IsUFD", R))


def IsZeroDivisor(x):
    _residue("IsZeroDivisor", x)
    if not x.v:
        raise _m._arg_error("IsZeroDivisor", "The convention for zero is not supported yet.")
    return math.gcd(x.v, x.R.m) != 1


def IsFinite(R):
    return _m._multi([True, _ring("IsFinite", R)])


def ModByPowerOf2(a, k):
    _integers("ModByPowerOf2", a, k)
    if k <= 0:
        _unavailable("ModByPowerOf2", "with a nonpositive exponent")
    if a >= 0 and k >= a.bit_length():
        return a
    return a % (1 << k)


AREAS = ["structures"]
PARAMS = {}
TAKES = {"Category": {str: {0}, bool: {0}}, "IsCoercible": {str: {1}, bool: {1}}}

HELP = {
    "Modorder": (
        "The multiplicative order of a modulo m, or zero for a nonunit. Use m >= 2.",
        "> Modorder(3, 10);\n4",
        "The first four powers reduce to 3, 9, 7 and 1."),
    "Modsqrt": (
        "For prime m, return a unique square root modulo m. Multiple roots are not supported yet.",
        "> Modsqrt(15, 2);\n1",
        "The two residues modulo two square to themselves."),
    "IsCoercible": (
        "Whether an integer or rational belongs to Integers(), followed on success by its integer value.",
        "> IsCoercible(Integers(), 45/9);\ntrue 5",
        "The quotient has denominator one and numerator five."),
    "RationalReconstruction": (
        "Return a success flag and, on success, a fraction for x with both parts below the square root of half the modulus in absolute value.",
        "> RationalReconstruction(Integers(43)!15);\ntrue 2/3",
        "Three times 15 is 2 modulo 43 and both parts are below the bound."),
    "PrimitiveRoot": (
        "A generator modulo 2 or 4, or 2 when it generates the unit group. Return zero if the group is not cyclic.",
        "> PrimitiveRoot(5);\n2",
        "The powers of two modulo five visit every nonzero residue."),
    "LegendreSymbol": (
        "The Legendre symbol of a at an odd prime p.",
        "> LegendreSymbol(3, 7);\n-1",
        "The nonzero squares modulo seven are 1, 2 and 4."),
    "JacobiSymbol": (
        "The Jacobi symbol of a with odd denominator n at least three.",
        "> JacobiSymbol(2, 21);\n-1",
        "Two is a nonsquare modulo three and a square modulo seven."),
    "KroneckerSymbol": (
        "The Kronecker symbol of a with integer denominator n.",
        "> KroneckerSymbol(5, 8);\n-1",
        "Five gives minus one at two, taken three times."),
    "CarmichaelLambda": (
        "The exponent of the unit group modulo n for n >= 2.",
        "> CarmichaelLambda(15);\n4",
        "The unit groups modulo three and five have exponents two and four."),
    "Modulus": (
        "The positive modulus of an integer residue ring.",
        "> Modulus(Integers(39));\n39",
        "The kernel of reduction is generated by 39."),
    "Category": (
        "The type category of an integer, rational, string, sequence, ordinary set or tuple.",
        "> Category([12, 19]);\nSeqEnum",
        "The square brackets construct an enumerated sequence."),
    "IsCommutative": (
        "Whether multiplication in an integer residue ring commutes.",
        "> IsCommutative(Integers(18));\ntrue",
        "Commutativity of integer multiplication survives reduction."),
    "IsField": (
        "Whether an integer residue ring is a field.",
        "> IsField(Integers(11));\ntrue",
        "The modulus is prime, so the ring is a field."),
    "IsEuclideanDomain": (
        "Whether an integer residue ring is a Euclidean domain.",
        "> IsEuclideanDomain(Integers(21));\nfalse",
        "The modulus factors into two smaller positive integers above one, giving zero divisors."),
    "IsDomain": (
        "Whether an integer residue ring is an integral domain.",
        "> IsDomain(Integers(35));\nfalse",
        "The modulus factors into two smaller positive integers above one, giving zero divisors."),
    "IsPID": (
        "Whether an integer residue ring is a principal ideal domain.",
        "> IsPID(Integers(13));\ntrue",
        "The modulus is prime, so the ring is a field."),
    "IsUFD": (
        "Whether an integer residue ring is a unique factorization domain.",
        "> IsUFD(Integers(25));\nfalse",
        "The modulus factors into two smaller positive integers above one, giving zero divisors."),
    "IsZeroDivisor": (
        "Whether a nonzero integer residue annihilates some nonzero residue.",
        "> IsZeroDivisor(Integers(14)!4);\ntrue",
        "Four times seven is zero modulo fourteen."),
    "IsFinite": (
        "Whether an integer residue ring is finite, followed by its cardinality.",
        "> IsFinite(Integers(27));\ntrue 27",
        "The distinct remainders are zero through 26."),
    "ModByPowerOf2": (
        "The nonnegative remainder of a modulo 2^k for positive k.",
        "> ModByPowerOf2(-13, 5);\n19",
        "Adding 32 gives the representative between zero and 31."),
}
