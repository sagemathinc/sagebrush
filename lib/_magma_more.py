"""Everyday intrinsics of Magma mode, the third part: roots, parts and quotients of a polynomial, congruences, multisets and
lists made of other collections, the booleans, and a few on numbers, strings and groups.  Loaded on first use.  Each follows
its definition (the Handbook of Magma 2.18) and gives the values and errors of Magma 2.18-5."""

import random as _random
import re as _re

import _magma as _m
from _magma import MList, MRange, MReal, MSeq, MSet, MTuple, MagmaError, _Fraction, _NOVAL, _arg_error, _bad_types, _int, _math, _multi
from _magma_everyday import _KINDS, _least, _room, _want
from _magma_families import _univariate


# ---- polynomials in one variable

def _nonzero(name, f):
    if f == 0:
        raise _arg_error(name, "Argument 1 is not non-zero")
    return f


def _univ(name, args):
    if len(args) != 1 or not _univariate(args[0]):
        raise _bad_types(name, args)
    return args[0]


def _with(f, cs):
    """The polynomial of f's ring with the coefficients cs, from the constant one up."""
    return _m._coerce(_m.Parent(f), MSeq(cs, _m.CoefficientRing(f)))


def _coeffs(f):
    return list(_m.Coefficients(f))


def HasRoot(*args):
    """Whether f has a root, in its coefficient ring or in the ring given, and one."""
    if not 1 <= len(args) <= 2 or not _univariate(args[0]) or len(args) == 2 and not _m._is_ring(args[1]):
        raise _bad_types("HasRoot", args)
    f, R = args[0], args[1] if len(args) == 2 else _m.CoefficientRing(args[0])
    if f == 0:
        return _multi([True, _m._coerce(R, 0)])
    try:
        rs = _m.Roots(f, R)
    except MagmaError as e:
        if "cannot be coerced to be over" not in str(e):
            raise
        # (over the rationals, asked for in the integers)
        rs = [r for r in _m.Roots(f) if _Fraction(r[0]).denominator == 1]
        return _multi([True, int(rs[0][0])]) if rs else _multi([False, _NOVAL])
    return _multi([True, rs[0][0]]) if len(rs) else _multi([False, _NOVAL])


def IsMonic(*args):
    f = _univ("IsMonic", args)
    return _m.LeadingCoefficient(f) == 1


def Reductum(*args):
    """A polynomial without its leading term."""
    if len(args) == 1 and isinstance(args[0], _m._MMPoly):
        return _nonzero("Reductum", args[0]) - args[0].leading_term()
    f = _nonzero("Reductum", _univ("Reductum", args))
    return _with(f, _coeffs(f)[:-1])


def _trailing(name, args):
    if len(args) == 1 and isinstance(args[0], _m._MMPoly):
        return _nonzero(name, args[0]).terms()[-1]
    f = _nonzero(name, _univ(name, args))
    cs = _coeffs(f)
    k = next(i for i, c in enumerate(cs) if c != 0)
    return _with(f, cs[:k + 1])


def TrailingTerm(*args):
    return _trailing("TrailingTerm", args)


def TrailingCoefficient(*args):
    t = _trailing("TrailingCoefficient", args)
    return t.coefficients()[0] if isinstance(t, _m._MMPoly) else _m.LeadingCoefficient(t)


def _one_term(name, args):
    if len(args) == 1 and isinstance(args[0], _m._MMPoly):
        d = args[0].p._d
        if len(d) != 1:
            raise _arg_error(name, "Argument must be a term (polynomial with one term)")
        return next(iter(d))
    return None


def Exponents(*args):
    """Of a term in several variables, its exponents; in one variable, the range from the lowest exponent to the highest."""
    e = _one_term("Exponents", args)
    if e is not None:
        return MSeq([int(x) for x in e], _m._ZZ)
    cs = _coeffs(_univ("Exponents", args))
    k = next((i for i, c in enumerate(cs) if c != 0), None)
    return MSeq([], _m._ZZ) if k is None else MRange(k, len(cs) - 1)


def Support(f):
    """The exponents of a polynomial's terms, or the numbers of the variables in a term."""
    e = _one_term("Support", (f,))
    if e is not None:
        return MSeq([i for i, x in enumerate(e, 1) if x], _m._ZZ)
    return MSeq([i for i, c in enumerate(_coeffs(_univ("Support", (f,)))) if c != 0], _m._ZZ)


def SquarefreePart(*args):
    """f itself when it has no factor twice; else the product of its different factors that aren't constant."""
    if len(args) == 1 and isinstance(args[0], _m._MMPoly):
        _nonzero("SquarefreePart", args[0])
        raise MagmaError("SquarefreePart of a polynomial in several variables is not supported yet", "'SquarefreePart'")
    f = _univ("SquarefreePart", args)
    if _m.Degree(f) < 1 or _m.Degree(_m.Gcd(f, _m.Derivative(f))) < 1:
        return f
    r = _m._coerce(_m.Parent(f), 1)
    for g, _ in _m._first(_m.Factorization(f)):
        if _m.Degree(g) > 0:
            r = _m._mul(r, g)
    return r


def _same_ring(name, args):
    """Univariate polynomials, and constants among them, in one ring."""
    if any(isinstance(a, _m._MFFPoly) for a in args):
        P = _m.Parent(next(a for a in args if isinstance(a, _m._MFFPoly)))
        out = [a if isinstance(a, _m._MFFPoly) else _m._coerce_struct(a, P) for a in args]
        if any(not isinstance(a, _m._MFFPoly) or _m.Parent(a) != P for a in out):
            raise _bad_types(name, args)
        return out
    return _m._zq_operands(name, args)


def modexp(a, k, f):
    """a^k mod f, for polynomials."""
    if not _univariate(a) or not _int(k) or not _univariate(f):
        raise _bad_types("Modexp", (a, k, f))
    if _m.Parent(a) != _m.Parent(f):
        raise _arg_error("Modexp", "Arguments 1 and 3 are in different algebras")
    if _m.CoefficientRing(a) is _m._ZZ:
        raise _arg_error("Modexp", "Algorithm is not available for this kind of coefficient ring")
    _least("Modexp", 2, k, 0)
    if f == 0:
        raise _arg_error("Modexp", "Division by zero")
    r, a = _m._mod(_m._coerce(_m.Parent(a), 1), f), _m._mod(a, f)
    for bit in bin(k)[2:]:
        r = _m._mod(_m._mul(r, r), f)
        if bit == "1":
            r = _m._mod(_m._mul(r, a), f)
    return r


def IsDivisibleBy(*args):
    """Whether b divides a, and the quotient."""
    name = "IsDivisibleBy"
    if len(args) != 2:
        raise _bad_types(name, args)
    a, b = args
    poly = [_univariate(x) for x in args]
    number = lambda x: _KINDS["q"](x) or isinstance(x, MReal) or _m._is_ff(x)
    if not any(poly) and not (number(a) and number(b)):
        if any(isinstance(x, (_m._MMPoly, _m._MResElt)) for x in args):
            raise MagmaError("IsDivisibleBy of these arguments is not supported yet", "'IsDivisibleBy'")
        raise _bad_types(name, args)
    if b == 0:
        raise _arg_error(name, "Division by zero")
    if not any(poly):
        if _int(a) and _int(b):
            q, r = divmod(a, b)
            return _multi([False, _NOVAL] if r else [True, q], show=1)
        return _multi([True, _m._div(a, b)])
    a, b = _same_ring(name, args)
    if _m.CoefficientRing(a) is _m._ZZ:
        q = _over_integers([int(c) for c in _coeffs(a)], [int(c) for c in _coeffs(b)])
        return _multi([False, _NOVAL]) if q is None else _multi([True, _with(a, q)])
    q, r = _m.Quotrem(a, b)
    return _multi([True, q]) if r == 0 else _multi([False, _NOVAL])


def _over_integers(a, b):
    """The coefficients of a / b, for coefficients from the constant one up; None if it isn't over the integers."""
    q = [0] * max(len(a) - len(b) + 1, 0)
    for k in range(len(q) - 1, -1, -1):
        c, r = divmod(a[k + len(b) - 1], b[-1])
        if r:
            return None
        q[k] = c
        if c:
            for i, x in enumerate(b):
                a[k + i] -= c * x
    return None if any(a) else q


# ---- numbers

def solution(a, b, m):
    """The solutions of a*x = b mod m: the least one x >= 0 and the modulus it is known by, or -1."""
    _least("Solution", 3, m, 1)
    g = _math.gcd(a, m)
    if b % g:
        return -1
    n = m // g
    return _multi([b // g * pow(a // g, -1, n) % n if n > 1 else 0, n])


def solution_system(A, B, M):
    """The least x >= 0 with A[i]*x = B[i] mod M[i] for each i, or -1."""
    if not all(_KINDS["Z"](s) for s in (A, B, M)):
        raise _bad_types("Solution", (A, B, M))
    A, B, M = list(A), list(B), list(M)
    if not A:
        raise _arg_error("Solution", "Sequence argument 1 must be non-empty")
    if not len(A) == len(B) == len(M):
        raise _arg_error("Solution", "Lengths of sequence arguments should be the same")
    if not all(M):
        raise _arg_error("Solution", "Element of third argument (moduli M) is zero")
    x, n = 0, 1
    for a, b, m in zip(A, B, M):
        s = solution(a, b, abs(m))
        if s == -1:
            return -1
        y, k = s
        g = _math.gcd(n, k)
        if (y - x) % g:
            return -1
        x += n * ((y - x) // g * pow(n // g, -1, k // g) % (k // g)) if k > g else 0
        n = n // g * k
        x %= n
    return x


def AbsoluteValue(*args):
    if len(args) != 1 or not (_KINDS["q"](args[0]) or isinstance(args[0], MReal) or _m._zq_poly(args[0]) and _m.CoefficientRing(args[0]) is _m._ZZ):
        raise _bad_types("AbsoluteValue", args)
    return _m.Abs(args[0])


def HarmonicNumber(*args):
    _want("HarmonicNumber", args, "n")
    n = args[0]
    _least("HarmonicNumber", 1, n, 1)

    def part(a, b):
        # (the sum of 1/k for a <= k < b, as a pair that isn't reduced)
        if b - a == 1:
            return 1, a
        c = (a + b) // 2
        (p, q), (r, s) = part(a, c), part(c, b)
        return p * s + r * q, q * s
    return _m._qelt(_Fraction(*part(1, n + 1)))


def EulerianNumber(*args):
    """How many permutations of 1 .. n have k descents."""
    _want("EulerianNumber", args, "nn")
    n, k = args
    if n < 0:
        raise _arg_error("EulerianNumber", "Argument 1 (%d) should be non-negative" % n)
    if not 0 <= k < max(n, 1):
        return 0
    k = min(k, max(n - 1, 0) - k)
    return sum((-1) ** j * _math.comb(n + 1, j) * (k + 1 - j) ** n for j in range(k + 1))


def RandomBits(*args):
    _want("RandomBits", args, "n")
    if args[0] < 0:
        raise _arg_error("RandomBits", "Argument 0 (%d) should be >= 0" % args[0])  # (Magma's own words)
    if _m._SEEDED:
        raise MagmaError("RandomBits after SetSeed or GetSeed is not supported yet: Sagebrush can't reproduce Magma's random numbers", "'RandomBits'")
    return _random.getrandbits(args[0]) if args[0] else 0


def Precision(*args):
    if len(args) != 1 or not isinstance(args[0], (MReal, _m.RealField_)):
        raise _bad_types("Precision", args)
    return args[0].prec


# ---- collections

def Multiset(*args):
    if len(args) != 1 or not isinstance(args[0], (MSeq, MRange, MSet)):
        raise _bad_types("Multiset", args)
    s = args[0]
    if isinstance(s, MSet) and s.kind == "multi":
        return s
    return (_m.SequenceToMultiset if not isinstance(s, MSet) else _m.SetToMultiset)(s if not isinstance(s, MSet) or s.kind == "set" else _m.IndexedSetToSet(s))


def Multiplicities(*args):
    """How often each element of a multiset is in it, in the order of its elements."""
    if len(args) != 1 or not isinstance(args[0], MSet) or args[0].kind != "multi":
        raise _bad_types("Multiplicities", args)
    s = args[0]
    return MSeq([s.keys[_m._key(x)][1] for x in _m.Set(s)], _m._ZZ)


def _to_list(name, args, kinds):
    if len(args) != 1 or not isinstance(args[0], kinds):
        raise _bad_types(name, args)
    s = args[0]
    _room(name, s.size() if isinstance(s, MRange) else len(s))
    _m._complete(s, name, "Sequence 1 must be complete") if isinstance(s, MSeq) else None
    return MList(list(s))


def TupleToList(*args):
    return _to_list("TupleToList", args, MTuple)


def Tuplist(*args):
    return _to_list("Tuplist", args, MTuple)


def SequenceToList(*args):
    return _to_list("SequenceToList", args, (MSeq, MRange))


def Seqlist(*args):
    return _to_list("Seqlist", args, (MSeq, MRange))


# ---- strings

def StringToIntegerSequence(*args):
    """The integers written in a string, blanks between them."""
    _want("StringToIntegerSequence", args, "s")
    s = args[0]
    if not _re.fullmatch(r"\s*(?:[+-]?\s*[0-9]+(?:\s+|$))*", s):
        raise _arg_error("StringToIntegerSequence", 'String "%s" does not consist of a sequence of integers' % s)
    return MSeq([_m.StringToInteger(_re.sub(r"[\s+]", "", x)) for x in _re.findall(r"[+-]?\s*[0-9]+", s)], _m._ZZ)


_LEVELS = ("Default", "Minimal", "Maximal", "Magma")


def sprint(args):
    """Sprint(x, level): x as print x : level writes it."""
    if len(args) != 2 or not isinstance(args[1], str):
        raise _bad_types("Sprint", args)
    x, level = args
    if level not in _LEVELS:
        if level in ("Hex", "Latex", "Debug"):
            raise MagmaError("Sprint at the level %s is not supported yet" % level, "'Sprint'")
        raise _arg_error("Sprint", 'Bad print level "%s"' % level)
    number = isinstance(x, bool) or _KINDS["q"](x) or isinstance(x, MReal)
    if level in ("Maximal", "Magma") and not number:
        if isinstance(x, str):
            if level == "Maximal":
                return x
            if not _re.search(r'["\\\n\t\r]', x):
                return '"%s"' % x
        raise MagmaError("Sprint of a %s at the level %s is not supported yet" % (_m._type(x), level), "'Sprint'")
    if level == "Minimal" and not (number or isinstance(x, (str, MSeq, MRange, MSet, MTuple, MList))):
        raise MagmaError("Sprint of a %s at the level Minimal is not supported yet" % _m._type(x), "'Sprint'")
    return _m.Sprint(x)


# ---- groups

def FactoredOrder(*args):
    if len(args) != 1 or not (_m._is_perm_group(args[0]) or isinstance(args[0], (_m._MSymGroup, _m._MDihedralGroup, _m._AbGroup))):
        raise _bad_types("FactoredOrder", args)
    return _m._first(_m.Factorization(_m._card(args[0])))


def FactoredIndex(*args):
    group = lambda G: _m._is_perm_group(G) or isinstance(G, (_m._MSymGroup, _m._MDihedralGroup))
    if len(args) != 2 or not (group(args[0]) and group(args[1])):
        raise _bad_types("FactoredIndex", args)
    try:
        n = _m.Index(*args)
    except MagmaError as e:
        if e.where == "'Index'":
            e.where, e.pos = "'FactoredIndex'", _m._call_pos("FactoredIndex")
        raise
    return _m._first(_m.Factorization(n))


# ---- the booleans

class _MBooleans:
    """Booleans(): the structure of true and false."""
    _lazy_magma_type = _lazy_ext_type = "Bool"

    def __repr__(self):
        return "Boolean Structure"

    def _cat(self):
        return "Bool"

    def __iter__(self):
        return iter((False, True))

    def _magma_card(self):
        return 2

    def _magma_contains(self, x):
        if not isinstance(x, bool):
            raise MagmaError("Bad argument types", "'in'", True)
        return True

    def _magma_coerce(self, x):
        if not isinstance(x, bool):
            raise MagmaError("Illegal coercion\nLHS: Bool\nRHS: %s" % _m._type_of(x), "'!'", False)
        return x


_BOOLEANS = _MBooleans()


def Booleans(*args):
    if args:
        raise _bad_types("Booleans", args)
    return _BOOLEANS
