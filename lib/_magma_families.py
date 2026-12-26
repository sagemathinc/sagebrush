"""Everyday intrinsics of Magma mode, the second part: the classical families of polynomials, content and terms of a polynomial,
rows, columns and cofactors of a matrix, and a few on sequences, strings and groups.  Loaded on first use.  Each follows its
definition (the Handbook of Magma 2.18) and gives the values and errors of Magma 2.18-5."""

import re as _re
from itertools import combinations as _combinations

import _magma as _m
from _magma import MList, MRange, MSeq, MSet, MTuple, MagmaError, _Fraction, _arg_error, _bad_types, _int, _math, _multi, _sa
from _magma_everyday import _data, _made, _room, _want

_SMALL = 2 ** 30


def _poly(cs):
    """The polynomial with the coefficients cs, from the constant one up: over the integers, or the rationals if one is a fraction."""
    return _m._zq_ring(_m._sp.ZZ if all(type(c) is int for c in cs) else _m._sp.QQ)(cs)


def _rational(cs):
    return _m._zq_ring(_m._sp.QQ)([_Fraction(c) for c in cs])


def _degree(name, n, least=0):
    if not least <= n < _SMALL:
        raise _arg_error(name, "Argument 1 (%d) is not small and %s" % (n, "positive" if least else "non-negative"))


def _recur(n, p, q, step):
    """The n-th of the polynomials p, q, ...: step(k, q, p) = (a, b, c) for the next one, (a*X + b)*q + c*p."""
    for k in range(1, n + 1):
        a, b, c = step(k)
        r = [b * x for x in q] + [0]
        for i, x in enumerate(q):
            r[i + 1] += a * x
        for i, x in enumerate(p):
            r[i] += c * x
        p, q = q, r
    return p


# ---- families of polynomials

def ChebyshevT(*args, name="ChebyshevT"):
    _want(name, args, "n")
    _degree(name, args[0])
    return _poly(_recur(args[0], [1], [0, 1], lambda k: (2, 0, -1)))


def ChebyshevFirst(*args):
    return ChebyshevT(*args, name="ChebyshevFirst")


def ChebyshevU(*args, name="ChebyshevU"):
    """Magma's U_n has degree n - 1."""
    _want(name, args, "n")
    _degree(name, args[0])
    return _poly(_recur(args[0], [0], [1], lambda k: (2, 0, -1)))


def ChebyshevSecond(*args):
    return ChebyshevU(*args, name="ChebyshevSecond")


def HermitePolynomial(*args):
    _want("HermitePolynomial", args, "n")
    _degree("HermitePolynomial", args[0])
    return _poly(_recur(args[0], [1], [0, 2], lambda k: (2, 0, -2 * k)))


def LegendrePolynomial(*args):
    _want("LegendrePolynomial", args, "n")
    _degree("LegendrePolynomial", args[0])
    F = _Fraction
    return _rational(_recur(args[0], [F(1)], [F(0), F(1)], lambda k: (F(2 * k + 1, k + 1), 0, F(-k, k + 1))))


def LaguerrePolynomial(*args):
    _want("LaguerrePolynomial", args, "n", "nq", "nr")
    n, a = args[0], args[1] if len(args) == 2 else 0
    _degree("LaguerrePolynomial", n)
    if isinstance(a, _m.MReal):
        raise MagmaError("LaguerrePolynomial with a real parameter is not supported yet", "'LaguerrePolynomial'")
    F = _Fraction
    a = F(a)
    return _rational(_recur(n, [F(1)], [1 + a, F(-1)], lambda k: (F(-1, k + 1), (2 * k + 1 + a) / (k + 1), -(k + a) / (k + 1))))


def GegenbauerPolynomial(*args):
    _want("GegenbauerPolynomial", args, "nq", "nr")
    n, a = args
    _degree("GegenbauerPolynomial", n)
    if isinstance(a, _m.MReal):
        raise MagmaError("GegenbauerPolynomial with a real parameter is not supported yet", "'GegenbauerPolynomial'")
    F = _Fraction
    a = F(a)
    return _rational(_recur(n, [F(1)], [F(0), 2 * a], lambda k: (2 * (k + a) / (k + 1), 0, -(k + 2 * a - 1) / (k + 1))))


def BernoulliPolynomial(*args):
    _want("BernoulliPolynomial", args, "n")
    n = args[0]
    if n < 0:
        raise _arg_error("BernoulliPolynomial", "Argument 1 (%d) should be non-negative" % n)
    # (B_1 = -1/2 is the constant term of the first one)
    return _rational([_math.comb(n, k) * _Fraction(_m.BernoulliNumber(n - k)) for k in range(n + 1)])


def _dickson(name, args, first):
    if len(args) != 2 or not _int(args[0]):
        raise _bad_types(name, args)
    n, a = args
    _degree(name, n)
    if not isinstance(a, _Fraction) and not _int(a):
        raise MagmaError("%s with this parameter is not supported yet" % name, "'%s'" % name)
    out = _recur(n, [first], [0, 1], lambda k: (1, 0, -a))
    return _poly(out) if _int(a) else _rational(out)


def DicksonFirst(*args):
    return _dickson("DicksonFirst", args, 2)


def DicksonSecond(*args):
    return _dickson("DicksonSecond", args, 1)


def CyclotomicPolynomial(*args):
    """The product of (X^(n/d) - 1)^mu(d) over the squarefree divisors d of n, as power series."""
    _want("CyclotomicPolynomial", args, "n")
    n = args[0]
    _degree("CyclotomicPolynomial", n, 1)
    primes, rad = [int(p) for p in _m.PrimeDivisors(n)], 1
    for p in primes:
        rad *= p
    if rad == 1:
        return _poly([-1, 1])
    phi = 1
    for p in primes:
        phi *= p - 1
    c = [1] + [0] * (phi // 2)  # (it is its own reverse: the lower half is enough; for rad = 2 it is X + 1)
    ds = [(1, 1)]
    for p in primes:
        ds += [(d * p, -s) for d, s in ds]
    # (1 - X^e to the power s: with rad > 1 the signs cancel, one factor -1 for each of an even number)
    for d, s in ds:
        e = rad // d
        if s > 0:
            for i in range(len(c) - 1, e - 1, -1):
                c[i] -= c[i - e]
        else:
            for i in range(e, len(c)):
                c[i] += c[i - e]
    c = [c[min(i, phi - i)] for i in range(phi + 1)]
    out = [0] * (phi * (n // rad) + 1)
    out[::n // rad] = c
    return _poly(out)


def SwinnertonDyerPolynomial(*args):
    """The product of X + s_1*sqrt(2) + s_2*sqrt(3) + ..., over all signs, for the first n primes."""
    _want("SwinnertonDyerPolynomial", args, "n")
    n = args[0]
    if n < 1:
        raise _arg_error("SwinnertonDyerPolynomial", "Argument 1 (%d) should be >= 1" % n)
    X = _m._zq_ring(_m._sp.ZZ)([0, 1])
    f, p = X, 1
    for _ in range(n):
        # f(X + r)*f(X - r) = A^2 - p*B^2, where f(X + r) = A + r*B and r^2 = p
        p = int(_m.NextPrime(p))
        A = B = f.parent()(0)
        for c in reversed(f.list()):
            A, B = A * X + p * B + c, B * X + A
        f = A * A - p * B * B
    return f


# ---- polynomials

def _univariate(f):
    return isinstance(f, (_m._MFFPoly, _m._sp.Polynomial)) and (isinstance(f, _m._MFFPoly) or _m._zq_poly(f))


def Terms(f):
    if not _univariate(f):
        return _m._mpoly_arg("Terms", f).terms()
    P = _m.Parent(f)
    x = P._magma_gen(1) if isinstance(f, _m._MFFPoly) else P.gen()
    cs = list(_m.Coefficients(f))
    return MSeq([_m._mul(c, _m._pow(x, i)) for i, c in enumerate(cs) if c != 0], P)


def Monomials(f):
    if not _univariate(f):
        return _m._mpoly_arg("Monomials", f).monomials()
    P = _m.Parent(f)
    x = P._magma_gen(1) if isinstance(f, _m._MFFPoly) else P.gen()
    return MSeq([_m._pow(x, i) for i in range(len(list(_m.Coefficients(f))))], P)


def LeadingMonomial(*args):
    if len(args) != 1 or not isinstance(args[0], _m._MMPoly):
        raise _bad_types("LeadingMonomial", args)
    if not args[0].p:
        raise _arg_error("LeadingMonomial", "Argument 1 is not non-zero")
    return _m._MMPoly(args[0].R, args[0].p.lm())


def degree_in(f, v):
    """Degree(f, v): of a polynomial in several variables in one of them, given by itself or its number."""
    if not isinstance(f, _m._MMPoly):
        raise _bad_types("Degree", (f, v))
    n = f.R.n
    if isinstance(v, _m._MMPoly) and v.R is f.R:
        if not (v.p.is_monomial() and v.p.degree() == 1):
            raise _arg_error("Degree", "Argument 2 is not a variable")
        v = next(i for i in range(1, n + 1) if v.p == f.R._magma_gen(i).p)
    if not _int(v):
        raise _bad_types("Degree", (f, v))
    if not 1 <= v <= n:
        raise _arg_error("Degree", "Value for variable number (%d) should be in the range [1..%d]" % (v, n))
    return max((e[v - 1] for e in f.p._d), default=-1)


def _content(name, args):
    """The content of a polynomial, and the polynomial without it."""
    if len(args) != 1 or not isinstance(args[0], (_m._MMPoly, _m._MFFPoly)) and not _univariate(args[0]):
        raise _bad_types(name, args)
    f = args[0]
    P = _m.Parent(f)
    several = isinstance(f, _m._MMPoly)
    base = P.base if several else P.F if isinstance(f, _m._MFFPoly) else _m._ZZ if f._ring._base is _m._sp.ZZ else _m._QQ
    if base is _m._ZZ:
        c = 0
        for x in (f.p.coefficients() if several else f.list()):
            c = _math.gcd(c, int(x))
        if c == 0:
            return 0, f
        return c, f if c == 1 else _m._MMPoly(P, f.p._new({e: x // c for e, x in f.p._d.items()})) if several else P([int(x) // c for x in f.list()])
    return _m._coerce(base, 0 if f == 0 else 1), f


def Content(*args):
    return _content("Content", args)[0]


def PrimitivePart(*args):
    return _content("PrimitivePart", args)[1]


def ContentAndPrimitivePart(*args):
    return _multi(list(_content("ContentAndPrimitivePart", args)))


def Contpp(*args):
    return _multi(list(_content("Contpp", args)))


# ---- matrices

def _part(name, columns, args):
    """The first i rows (columns) of a matrix, or k of them from the i-th on."""
    _want(name, args, "Mn", "Mnn")
    A, i = args[:2]
    n = A.ncols() if columns else A.nrows()
    if len(args) == 2:
        if not 0 <= i <= n:
            raise _arg_error(name, "Argument 2 (%d) should be in the range [0 .. %d]" % (i, n))
        i, k = 1, i
    else:
        k = args[2]
        if not 1 <= i <= n + 1:
            raise _arg_error(name, "Argument 2 (%d) should be in the range [1 .. %d]" % (i, n + 1))
        if not 0 <= k <= n + 1 - i:
            raise _arg_error(name, "Argument 3 (%d) should be in the range [0 .. %d]" % (k, n + 1 - i))
    return _cut(name, A, columns, i, k)


def _cut(name, A, columns, i, k):
    base, M = _data(name, A)
    if columns:
        return _made(base, [list(r)[i - 1:i - 1 + k] for r in M._rows], k)
    return _made(base, [list(r) for r in M._rows[i - 1:i - 1 + k]], M.ncols())


def RowSubmatrix(*args):
    return _part("RowSubmatrix", False, args)


def ColumnSubmatrix(*args):
    return _part("ColumnSubmatrix", True, args)


def _range(name, columns, args):
    _want(name, args, "Mnn")
    A, i, j = args
    n = A.ncols() if columns else A.nrows()
    if not 1 <= i <= n + 1:
        raise _arg_error(name, "Argument 2 (%d) should be in the range [1 .. %d]" % (i, n + 1))
    if not i - 1 <= j <= n:
        raise _arg_error(name, "Argument 3 (%d) should be in the range [%d .. %d]" % (j, i - 1, n))
    return _cut(name, A, columns, i, j - i + 1)


def RowSubmatrixRange(*args):
    return _range("RowSubmatrixRange", False, args)


def ColumnSubmatrixRange(*args):
    return _range("ColumnSubmatrixRange", True, args)


def _adjoint(name, A):
    if A.nrows() != A.ncols():
        raise _arg_error(name, "Matrix must be square")
    return _data(name, _m.Adjoint(A))


def Cofactor(*args):
    _want("Cofactor", args, "Mnn")
    A, i, j = args
    base, B = _adjoint("Cofactor", A)
    for k, x in ((2, i), (3, j)):
        if not 1 <= x <= A.nrows():
            raise _arg_error("Cofactor", "Argument %d (%d) should be in the range [1 .. %d]" % (k, x, A.nrows()))
    return _m._index(_m._index(_m.Adjoint(A), j), i)


def Cofactors(*args):
    """The k by k minors with their signs, in the order of Minors; without k those of one row and column less than A."""
    _want("Cofactors", args, "M", "Mn")
    A = args[0]
    if len(args) == 1:
        if A.nrows() != A.ncols():
            raise _arg_error("Cofactors", "Matrix must be square")
        if not A.nrows():
            raise _arg_error("Cofactors", "Cannot take cofactors of zero-dimensional matrix")
    k = args[1] if len(args) == 2 else A.nrows() - 1
    if k < 0:
        raise _arg_error("Cofactors", "Minor dimension must be non-negative")
    minors = _m.Minors(A, k)
    odd = [[sum(c) % 2 for c in _combinations(range(n), k)][::-1] for n in (A.nrows(), A.ncols())]
    values = iter(minors)
    return MSeq([-next(values) if i != j else next(values) for j in odd[1] for i in odd[0]], _m.BaseRing(A))


def _places(name, what, ks, n):
    if any(not 1 <= k <= n for k in ks):
        raise _arg_error(name, "%s index out of range" % what)
    return [k - 1 for k in ks]


def submatrix(A, I, J):
    """Submatrix(A, I, J): the rows I and the columns J of A, in this order."""
    base, M = _data("Submatrix", A)
    I, J = _places("Submatrix", "Row", list(I), A.nrows()), _places("Submatrix", "Column", list(J), A.ncols())
    _room("Submatrix", len(I) * len(J))
    rows = M._rows
    return _made(base, [[rows[i][j] for j in J] for i in I], len(J))


def SubmatrixRange(*args):
    """The rows i to p and the columns j to q."""
    _want("SubmatrixRange", args, "Mnnnn")
    A, i, j, p, q = args
    for k, x, lo, hi in ((2, i, 1, A.nrows()), (3, j, 1, A.ncols()), (4, p, i - 1, A.nrows()), (5, q, j - 1, A.ncols())):
        if not lo <= x <= hi:
            raise _arg_error("SubmatrixRange", "Argument %d (%d) should be in the range [%d .. %d]" % (k, x, lo, hi))
    return submatrix(A, range(i, p + 1), range(j, q + 1))


def Minor(*args):
    """The determinant of A without a row and a column, or of the rows I and columns J."""
    _want("Minor", args, "Mnn", "MZZ")
    A, i, j = args
    m, n = A.nrows(), A.ncols()
    if _int(i):
        if m != n:
            raise _arg_error("Minor", "Matrix must be square")
        for k, x in ((2, i), (3, j)):
            if not 1 <= x <= n:
                raise _arg_error("Minor", "Argument %d (%d) should be in the range [1 .. %d]" % (k, x, n))
        I, J = [x for x in range(n) if x != i - 1], [x for x in range(n) if x != j - 1]
    else:
        I, J = list(i), list(j)
        if len(I) != len(J):
            raise _arg_error("Minor", "Submatrix must be square")
        I, J = _places("Minor", "Row", I, m), _places("Minor", "Column", J, n)
    if not I:
        return _m._coerce(_m.BaseRing(A), 1)
    from _magma_matrix import _minor
    base, M = _data("Minor", A)
    return _minor(base, M, I, J)


# ---- sequences and strings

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
        raise MagmaError("Explode of a sequence with undefined entries is not supported yet", "'Explode'")
    return items[0] if len(items) == 1 else _multi(items)


def IsComplete(*args):
    _want("IsComplete", args, "S")
    return not isinstance(args[0], MSeq) or all(x is not _m._UNDEF for x in args[0])


def IndexedSetToSequence(*args):
    if len(args) != 1 or not isinstance(args[0], MSet) or args[0].kind != "indexed":
        raise _bad_types("IndexedSetToSequence", args)
    return _m.Setseq(args[0])


def _indexed(name, args, kind):
    if len(args) != 1 or not isinstance(args[0], MSet) or args[0].kind != kind:
        raise _bad_types(name, args)
    return args[0]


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


def ParallelSort(*args):
    """ParallelSort(~S, ~T): S sorted, T with it (equal entries of S keep their order)."""
    rc = _m._REFCALL[0]
    refs = rc[1] if rc is not None and rc[0] is _m.ParallelSort else ()
    if len(args) != 2 or refs != (0, 1) or not all(isinstance(s, (MSeq, MRange)) for s in args):
        raise _bad_types("ParallelSort", args)
    s, t = args
    if len(s) != len(t):
        raise _arg_error("ParallelSort", "Lengths of sequence arguments should be the same")
    done, order = _m._sort(s, None, True)
    return _m.RefK([done, _m._carry(MSeq([list(t)[i] for i in order], _m._declared(t)), t)])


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
    out, i, depth, last, again = [], 0, 0, False, False  # (last: something stands before that * can repeat)
    while i < len(r):
        c = r[i]
        i += 1
        if c in "*+?":
            if again:
                raise bad("nested *?+")
            if not last:
                raise bad("?+* follows nothing")
            out.append(c)
            again = True
            continue
        again, last = False, True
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
            depth += 1
            out.append(c)
            last = False
        elif c == ")":
            if not depth:
                raise bad("unmatched ()")
            depth -= 1
            out.append(c)
        elif c == "|":
            out.append(c)
            last = False
        elif c in "^$":
            out.append("\\A" if c == "^" else "\\Z")
            last = False
        else:
            out.append("." if c == "." else _re.escape(c))
    if depth:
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


def _order_of(n, gens):
    from _magma_groups import _call
    return int(_call(["order"], n, gens)["order"])


def _power(g, k):
    """The k-th power of a permutation given by its images."""
    out = [0] * len(g)
    for i in range(len(g)):
        if not out[i]:
            cycle = [i]
            while g[cycle[-1]] - 1 != i:
                cycle.append(g[cycle[-1]] - 1)
            for j, c in enumerate(cycle):
                out[c] = cycle[(j + k) % len(cycle)] + 1
    return tuple(out)


def _abelian_orders(name, args):
    """The invariants d_1 | d_2 | ... of an abelian group, also one of permutations."""
    if len(args) != 1 or not (isinstance(args[0], _m._AbGroup) or _m._is_perm_group(args[0])):
        raise _bad_types(name, args)
    G = args[0]
    from _magma_constructors import _invariants
    if isinstance(G, _m._AbGroup):
        return _invariants(G.invs)
    if not _m.IsAbelian(G):
        raise _arg_error(name, "Argument 1 must be Abelian")
    from _magma_groups import gens_of, order
    gens, out, size = gens_of(G), [], order(G)
    for p, _ in _sa.factor(size):
        p = int(p)
        rest = size
        while rest % p == 0:
            rest //= p
        now = [_power(g, rest) for g in gens]  # (the p-part)
        n, falls = _order_of(G._n, now), []
        while n > 1:
            # (the p-th powers of an abelian p-group: the order falls by p for each cyclic factor)
            now = [_power(g, p) for g in now]
            m = _order_of(G._n, now)
            c, q = 0, n // m
            while q > 1:
                q //= p
                c += 1
            falls.append(c)
            n = m
        out += [p ** sum(c > i for c in falls) for i in range(falls[0])]
    return _invariants(out)


def Invariants(*args):
    return MSeq(_abelian_orders("Invariants", args), _m._ZZ)


def AbelianInvariants(*args):
    return MSeq(_abelian_orders("AbelianInvariants", args), _m._ZZ)


def Exponent(*args):
    """The least e > 0 with g^e = 1 for each g of the group; 0 if there is none."""
    if len(args) != 1 or not (isinstance(args[0], _m._AbGroup) or _m._is_perm_group(args[0])):
        raise _bad_types("Exponent", args)
    G = args[0]
    if isinstance(G, _m._AbGroup):
        return 0 if 0 in G.invs else _math.lcm(*G.invs)
    from _magma_groups import gens_of, order
    n, size, gens = G._n, order(G), gens_of(G)
    full = _math.factorial(n)
    if n > 1 and size in (full, full // 2):
        # (all permutations, or the even ones: a cycle of length p^k, for p = 2 beside another of length 2)
        e = 1
        for p in _m.PrimesUpTo(n):
            q = p
            while q + (2 if p == 2 and size < full else 0) <= n:
                e *= p
                q *= p
        return e
    if _m.IsAbelian(G):
        return _math.lcm(*(_length(g) for g in gens))
    if size > 100000:
        raise MagmaError("Exponent of a group of this order that is neither abelian, symmetric nor alternating is not supported yet",
                         "'Exponent'")
    seen, todo, e = {tuple(range(1, n + 1))}, [tuple(range(1, n + 1))], 1
    _room("Exponent", size * n)
    for x in todo:
        e = _math.lcm(e, _length(x))
        for g in gens:
            y = tuple([g[i - 1] for i in x])
            if y not in seen:
                seen.add(y)
                todo.append(y)
    return e


def _length(g):
    """The order of a permutation given by its images."""
    seen, out = [False] * len(g), 1
    for i in range(len(g)):
        c = 0
        while not seen[i]:
            seen[i] = True
            i = g[i] - 1
            c += 1
        if c:
            out = _math.lcm(out, c)
    return out


# ---- assignments, ranges

def with_row(M, i, val, pos):
    """The matrix M with the vector val (or 0) as its row i: A[i] := v."""
    def bad(text):
        return MagmaError(text, ":=", False, pos)
    n = M.nrows()
    if not 1 <= i <= n:
        raise bad("Matrix row index is not in the range [1 .. %d]" % n)
    finite = isinstance(M, _m._MFFMat)
    if _int(val) and val == 0:
        row = [_m._ffm_scalar(M.F, 0) if finite else M._base(0)] * M.ncols()
    elif not isinstance(val, (_m._MVector, _m._MFFVec)):
        raise bad("RHS is not a vector or zero")
    elif isinstance(val, _m._MFFVec) != finite or (val.F is not M.F if finite else val._base is not M._base) or len(_m.Eltseq(val)) != M.ncols():
        raise bad("RHS vector is incompatible with the LHS matrix")
    else:
        row = list(val.v if finite else val)
    rows = [list(r) for r in (M.M if finite else M)._rows]
    rows[i - 1] = row
    if finite:
        return _m._MFFMat(M.F, _m._sffmat.FFMatrix(M.F.K, rows), M.mod)
    return _m._MMatrix(M._base, [[M._base(x) for x in r] for r in rows])


def part_of_range(s, i):
    """S[i] for two ranges, i within 1 .. #S: a range."""
    return MRange(s.a + (i.a - 1) * s.c, s.a + (i.b - 1) * s.c, s.c * i.c)
