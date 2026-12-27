"""Everyday intrinsics of Magma mode, the second part: numbers that count, multisets, indexed sets, lists made of other
collections, strings, the booleans, linear congruences.  Loaded on first use.  Each follows its definition (the Handbook of
Magma 2.18) and gives the values and errors of Magma 2.18-5."""

import itertools as _it
import random as _random
import re as _re

import _magma as _m
from _magma import MList, MRange, MReal, MSeq, MSet, MTuple, MagmaError, _COLLECT_MAX, _Fraction, _arg_error, _bad_types, _int, _math, _multi, _sa
from _magma_everyday import _KINDS, _least, _room, _want


# ---- numbers

def _count(name, args, n):
    if len(args) != n or not all(_int(x) for x in args):
        raise _bad_types(name, args)
    for k, x in enumerate(args, 1):
        if x < 0:
            raise _arg_error(name, "Argument %d (%d) should be >= 0" % (k, x))
    return args


def BernoulliNumber(*args):
    if len(args) != 1 or not _int(args[0]):
        raise _bad_types("BernoulliNumber", args)
    n = args[0]
    return 0 if n < 0 or n > 1 and n % 2 else _m._qelt(_m._Fraction(_sa.bernoulli(n)))


def Lucas(*args):
    if len(args) != 1 or not _int(args[0]):
        raise _bad_types("Lucas", args)
    return _m.Fibonacci(args[0] - 1) + _m.Fibonacci(args[0] + 1)


def Catalan(*args):
    n, = _count("Catalan", args, 1)
    return _math.comb(2 * n, n) // (n + 1)


def Bell(*args):
    n, = _count("Bell", args, 1)
    row = [1]  # (Bell's triangle: a row begins with the last number of the one before, and adds the row above)
    for _ in range(n):
        row = list(_it.accumulate(row, initial=row[-1]))
    return row[0]


def _stirling(n, k, step):
    """The k-th coefficient after n steps of a row that begins 1, 0, 0, ...: new[j] = old[j-1] + step(i, j)*old[j]."""
    if k > n:
        return 0
    row = [1] + [0] * k
    for i in range(n):
        for j in range(min(i + 1, k), 0, -1):
            row[j] = row[j - 1] + step(i, j) * row[j]
        row[0] *= step(i, 0)
    return row[k]


def StirlingFirst(*args):
    """The coefficient of x^k in x*(x-1)*...*(x-n+1), with its sign."""
    n, k = _count("StirlingFirst", args, 2)
    return _stirling(n, k, lambda i, j: -i)


def StirlingSecond(*args):
    """The number of ways to divide n things into k parts."""
    n, k = _count("StirlingSecond", args, 2)
    return _stirling(n, k, lambda i, j: j)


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


def AbsoluteValue(*args):
    if len(args) != 1 or not (_KINDS["q"](args[0]) or isinstance(args[0], MReal) or _m._zq_poly(args[0]) and _m.CoefficientRing(args[0]) is _m._ZZ):
        raise _bad_types("AbsoluteValue", args)
    return _m.Abs(args[0])


def RandomBits(*args):
    _want("RandomBits", args, "n")
    if args[0] < 0:
        raise _arg_error("RandomBits", "Argument 0 (%d) should be >= 0" % args[0])  # (Magma's own words)
    if _m._SEEDED:
        raise MagmaError("RandomBits after SetSeed or GetSeed is not supported yet: Sagebrush can't reproduce Magma's random numbers", "'RandomBits'")
    return _random.getrandbits(args[0]) if args[0] else 0


def Facint(*args, name="Facint"):
    if len(args) != 1 or not isinstance(args[0], _m._MIntFact):
        raise _bad_types(name, args)
    return _math.prod(p ** e for p, e in args[0])


def FactorizationToInteger(*args):
    return Facint(*args, name="FactorizationToInteger")


def FactorisationToInteger(*args):
    return Facint(*args, name="FactorisationToInteger")


def IsSquarefree(*args):
    if len(args) != 1:
        raise _bad_types("IsSquarefree", args)
    f = args[0]
    ff = isinstance(f, _m._MFFPoly)
    if not (_int(f) or ff or _m._zq_poly(f)):
        raise _bad_types("IsSquarefree", args)
    if not (f if not ff else f.p):
        raise _arg_error("IsSquarefree", "Argument 1 is not non-zero")
    if ff or not _int(f) and f.parent().base_ring() is _sa.QQ:  # (over a perfect field: no factor in common with f')
        return _m.Degree(_m.Gcd(f, _m.Derivative(f))) == 0
    if not _int(f):
        c = _math.gcd(*(int(x) for x in f.list()))
        return IsSquarefree(c) and _m.Degree(_m.Gcd(f, _m.Derivative(f))) <= 0
    return all(e == 1 for _, e in _m._first(_m.Factorization(f)))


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


# ---- multisets and indexed sets

def Multisets(*args):
    if len(args) != 2 or not isinstance(args[0], MSet) or args[0].kind != "set" or not _int(args[1]):
        raise _bad_types("Multisets", args)
    S, k = args
    if k < 0:
        raise _arg_error("Multisets", "Argument 2 (%d) should be >= 0" % k)
    n = len(S)
    if (_math.comb(n + k - 1, k) if n else not k) > _COLLECT_MAX:
        raise MagmaError("a collection of more than %d elements is not supported yet" % _COLLECT_MAX, "'Multisets'")
    return _m._set([MSet(c, "multi") for c in _it.combinations_with_replacement(S.ordered(), k)])


def _to_multiset(name, args, kinds):
    if len(args) != 1 or not isinstance(args[0], kinds) or isinstance(args[0], MSet) and args[0].kind == "multi":
        raise _bad_types(name, args)
    return _m._mset(list(args[0]))


def SetToMultiset(*args):
    return _to_multiset("SetToMultiset", args, (MSet, MSeq, MRange))  # (Magma takes a sequence too)


def SequenceToMultiset(*args):
    return _to_multiset("SequenceToMultiset", args, (MSeq, _m.MRange))


def MultisetToSet(*args):
    if len(args) != 1 or not isinstance(args[0], MSet) or args[0].kind != "multi":
        raise _bad_types("MultisetToSet", args)
    return _m.Set(args[0])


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


def _indexed(name, args, kind):
    if len(args) != 1 or not isinstance(args[0], MSet) or args[0].kind != kind:
        raise _bad_types(name, args)
    return args[0]


def IndexedSetToSequence(*args):
    if len(args) != 1 or not isinstance(args[0], MSet) or args[0].kind != "indexed":
        raise _bad_types("IndexedSetToSequence", args)
    return _m.Setseq(args[0])


def Isetseq(*args):
    return _m.Setseq(_indexed("Isetseq", args, "indexed"))


def IndexedSetToSet(*args, name="IndexedSetToSet"):
    s = _indexed(name, args, "indexed")
    return _m._carry(MSet(s.items, universe=_m._declared(s)), s)


def Isetset(*args):
    return IndexedSetToSet(*args, name="Isetset")


def SetToIndexedSet(*args):
    s = _indexed("SetToIndexedSet", args, "set")
    return _m._carry(MSet(list(s), kind="indexed", universe=_m._declared(s)), s)


# ---- sequences, lists and tuples

def Explode(*args):
    """The entries of a sequence, a list or a tuple as so many values."""
    if len(args) != 1 or not isinstance(args[0], (MSeq, MRange, MList, MTuple)):
        raise MagmaError("Bad argument types", "'Explode'", True)
    s = args[0]
    _room("Explode", s.size() if isinstance(s, MRange) else len(s))
    items = list(s)
    if not items:
        raise _arg_error("Explode", "Tuple has length 0" if isinstance(s, MTuple) else "Sequence argument 1 must be non-empty")
    if any(x is _m._UNDEF for x in items):
        raise _arg_error("Explode", "Sequence argument(s) must be complete")
    return items[0] if len(items) == 1 else _multi(items)


def IsComplete(*args):
    _want("IsComplete", args, "S")
    return not isinstance(args[0], MSeq) or all(x is not _m._UNDEF for x in args[0])


def ChangeUniverse(*args):
    if len(args) != 2 or not isinstance(args[0], (MSeq, MRange, MSet)) or isinstance(args[1], (int, _Fraction, _m.MReal, str)):
        raise _bad_types("ChangeUniverse", args)
    s, U = args
    kind = s.kind if isinstance(s, MSet) else "seq"
    try:
        items = [x if x is _m._UNDEF else _m._coerce(U, x) for x in s]
    except MagmaError as e:
        if "not supported yet" in str(e):
            raise
        items = [_m._NOCOERCE]
    if any(x is _m._NOCOERCE for x in items):
        raise _arg_error("ChangeUniverse", "Cannot coerce element into the universe")
    out = MSeq(items, U) if kind == "seq" else MSet(items, kind=kind, universe=U)
    return out


def subset(a, b, op, pos):
    """A sequence or a set in a sequence, a sequence in a set: whether each element is there."""
    if not (isinstance(a, (MSeq, MRange)) or isinstance(a, MSet) and a.kind == "set" and isinstance(b, (MSeq, MRange))) or not isinstance(
            b, (MSeq, MRange, MSet)):
        raise _bad_types(op, (a, b), pos)
    xs, w = [x for x in a if x is not _m._UNDEF], _m._universe(a)
    if not xs and w is not None:
        xs = [w[1]] if w[0] == "elt" else [0] if w[1] in (_m._ZZ, _m._QQ) else []
    held = _m._witness_elt(b)
    if held is not None and _m._is_ff(held) and all(map(_int, xs)):
        xs = []  # (integers go into the field)
    if any(_m._meets(x, b) == "U" or held is not None and isinstance(x, str) != isinstance(held, str) for x in xs):
        raise MagmaError("Bad argument types", "'%s'" % op, True, pos)
    try:
        return all(_m._in(x, b) for x in a)
    except MagmaError as e:
        if "not supported yet" in str(e):
            raise
        raise MagmaError("Bad argument types", "'%s'" % op, True, pos)


def ElementToSequence(*args):
    if len(args) != 1:
        raise _bad_types("ElementToSequence", args)
    try:
        return _m.Eltseq(args[0])
    except MagmaError as e:
        if e.where == "'Eltseq'":
            e.where = "'ElementToSequence'"
        raise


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

def Join(*args):
    """The strings of a sequence with a string between them."""
    if len(args) != 2 or not isinstance(args[0], (MSeq, MRange)) or not isinstance(args[1], str):
        raise _bad_types("Join", args)
    s = list(args[0])
    if not s and getattr(args[0], "universe", None) is None and not isinstance(args[0], MRange):
        raise _arg_error("Join", "Illegal null sequence")
    if not all(isinstance(x, str) for x in s):
        raise _bad_types("Join", args)
    return args[1].join(s)


def _pattern(r):
    """The pattern r of Regexp for Python: letters, . * + ? | ( ) [ ] ^ $ and a backslash before a character that means itself."""
    def bad(why):
        return _arg_error("Regexp", "Illegal regular expression: " + why)
    out, i, last, again = [], 0, False, False  # (last: something stands before that * can repeat)
    # Whether what the pattern reads can be empty: of the last item; and for each open bracket, the innermost last, of
    # an alternative before this one, and of this one up to the last item.
    void, open_ = True, [[False, True]]

    def step():
        open_[-1][1] = open_[-1][1] and void
    while i < len(r):
        c = r[i]
        i += 1
        if c in "*+?":
            if again:
                raise bad("nested *?+")
            if not last:
                raise bad("?+* follows nothing")
            if void and c != "?":
                raise bad("*+ operand could be empty")
            void = c != "+"
            out.append(c)
            again = True
            continue
        again, last = False, True
        step()
        void = False
        if c == "\\":
            if i == len(r):
                raise bad("trailing \\")
            out.append(_re.escape(r[i]))
            i += 1
        elif c == "[":
            j = i + (r[i:i + 1] == "^")
            k = r.find("]", j + 1)
            if k < 0:
                raise bad("unmatched []")
            body = r[j:k].replace("\\", "\\\\").replace("[", "\\[").replace("]", "\\]").replace("&", "\\&").replace("~", "\\~").replace("|", "\\|")
            if "--" in body:
                raise MagmaError("Regexp with this set of characters is not supported yet", "'Regexp'")
            out.append("[" + r[i:j] + ("\\" + body if body[:1] == "^" else body) + "]")
            i = k + 1
        elif c == "(":
            open_.append([False, True])
            out.append(c)
            last, void = False, True
        elif c == ")":
            if len(open_) == 1:
                raise bad("unmatched ()")
            void = any(open_.pop())
            out.append(c)
        elif c == "|":
            open_[-1] = [any(open_[-1]), True]
            out.append(c)
            last, void = False, True
        elif c in "^$":
            out.append("\\A" if c == "^" else "\\Z")
            last, void = False, True
        else:
            out.append("." if c == "." else _re.escape(c))
    if len(open_) > 1:
        raise bad("unmatched ()")
    try:
        return _re.compile("".join(out), _re.S)
    except _re.error:
        raise MagmaError("Regexp with this pattern is not supported yet", "'Regexp'")


def Regexp(*args):
    """Whether the pattern R is in S; the first place where it is, and what its brackets matched."""
    _want("Regexp", args, "ss")
    m = _pattern(args[0]).search(args[1])
    if m is None:
        return _multi([False, _m._NOVAL, _m._NOVAL])
    return _multi([True, m.group(0), MSeq([g for g in m.groups() if g is not None], None if m.groups() else _m.Strings())])


def StringToIntegerSequence(*args):
    """The integers written in a string, blanks between them."""
    _want("StringToIntegerSequence", args, "s")
    s = args[0]
    if not _re.fullmatch(r"\s*(?:[+-]?\s*[0-9]+(?:\s+|$))*", s):
        raise _arg_error("StringToIntegerSequence", 'String "%s" does not consist of a sequence of integers' % s)
    return MSeq([_m.StringToInteger(_re.sub(r"[\s+]", "", x)) for x in _re.findall(r"[+-]?\s*[0-9]+", s)], _m._ZZ)


# ---- structures

def Category(*args):
    if len(args) != 1:
        raise _bad_types("Category", args)
    return _m.Type(args[0])


def _one(name, args):
    """The identity of a group, or the 1 of a ring."""
    if len(args) == 1:
        x = args[0]
        if isinstance(x, _m._AbGroup):
            from _magma_constructors import _AbElt
            return _AbElt(x, [0] * len(x.invs))
        if _m._is_perm_group(x):
            return x._identity()
        if _m._is_ring(x) or isinstance(x, (_m._smat.MatrixSpace_, _m._MFFMatSpace)):
            return _m._coerce(x, 1)
    raise _bad_types(name, args)


def Id(*args):
    return _one("Id", args)


def Identity(*args):
    return _one("Identity", args)


def One(*args):
    if len(args) == 1 and isinstance(args[0], _m._AbGroup):
        raise MagmaError("One of an abelian group is not supported yet (Id gives its 0)", "'One'")
    return _one("One", args)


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
