"""Magma mode: canonical forms of a square matrix over the rationals or a finite field (Jordan, rational, primary rational)
with their transformations and factors, the order of a matrix, its row space; and a few functions of integers,
polynomials and multisets.  Loaded on first use.

The forms come from the primary decomposition of the row space as a module over K[x], x acting as v -> v*A: for each
irreducible factor p of the characteristic polynomial the ranks of p(A)^j give the sizes of the cyclic parts, and vectors
that generate those parts are taken from the kernels of p(A)^j, the longest parts first."""

import itertools as _it

import _magma as _m
from _magma_matrix import _matrix_rows, minimal as _minimal
from _magma import MSeq, MSet, MTuple, MagmaError, _COLLECT_MAX, _MFFMat, _arg_error, _bad_types, _int, _math, _multi, _sa, _smat


# ---- the forms

def _exact(name, A):
    """The field's own objects for the square matrix A: (zero, one, rows)."""
    if isinstance(A, _MFFMat):
        if A.nrows() != A.ncols():
            raise _arg_error(name, "Argument 1 is not square")
        _m._ffm_elim(A, name)
        K = A.F.K
        return K(0), K(1), [list(r) for r in A.M._rows]
    if not isinstance(A, _smat.Matrix):
        raise _bad_types(name, (A,))
    if A.nrows() != A.ncols():
        raise _arg_error(name, "Argument 1 is not square")
    if A._base is _sa.QQ:
        return _m._Fraction(0), _m._Fraction(1), [[_m._Fraction(x) for x in r] for r in A._rows]
    if A._base is _sa.ZZ or "Real" in type(A._base).__name__:
        raise MagmaError("Coefficient ring of argument 1 is not an exact field", "'%s'" % name, True)
    raise MagmaError("%s of a matrix over this ring is not supported yet" % name, "'%s'" % name)


class _Rows:
    """A space of row vectors, kept in echelon form."""

    def __init__(self):
        self.rows = {}  # the column of a leading 1 -> the vector

    def add(self, v):
        """Whether v was outside; it is inside afterwards."""
        v = list(v)
        for c in range(len(v)):
            x = v[c]
            if not x:
                continue
            r = self.rows.get(c)
            if r is None:
                self.rows[c] = [y / x for y in v]
                return True
            v = [a - x * b if b else a for a, b in zip(v, r)]
        return False

    def reduced(self):
        """The rows in reduced echelon form."""
        out = []
        for c in sorted(self.rows, reverse=True):
            v = self.rows[c]
            for d, r in out:
                x = v[d]
                if x:
                    v = [a - x * b if b else a for a, b in zip(v, r)]
            out.append((c, v))
        return [v for _, v in reversed(out)]


class _Module:
    """The row space of A as a K[x]-module."""

    def __init__(self, name, A):
        self.zero, self.one, self.rows = _exact(name, A)
        self.A, self.n = A, len(self.rows)
        self.parts = []  # (p as the user's polynomial, its coefficients, the exponent, a generator), in Magma's order
        for t in _m._first(_m.Factorization(_m.CharacteristicPolynomial(A))) if self.n else ():
            p, m = t[0], t[1]
            c = [self.one * x for x in self.coefficients(p)]
            self.parts += [(p, c, k, v) for k, v in sorted(self.cyclic(c, m), key=lambda t: t[0])]

    def coefficients(self, p):
        return list(p.p._c) if isinstance(p, _m._MFFPoly) else [_m._Fraction(x) for x in p.list()]

    def times(self, v, M=None):
        """v*M, M the matrix itself unless given."""
        out = [self.zero] * self.n
        for x, r in zip(v, self.rows if M is None else M):
            if x:
                out = [a + x * b if b else a for a, b in zip(out, r)]
        return out

    def at(self, c):
        """The rows of c(A), c a list of coefficients."""
        out = []
        for i in range(self.n):
            e = [self.zero] * self.n
            e[i] = self.one
            out.append(self.apply(c, e))
        return out

    def apply(self, c, v):
        """v*c(A)."""
        out = [self.zero] * self.n
        for x in reversed(c):
            out = self.times(out)
            if x:
                out = [a + x * b if b else a for a, b in zip(out, v)]
        return out

    def kernel(self, M):
        """A basis of the v with v*M = 0."""
        rows, out = {}, []
        for i, r in enumerate(M):
            e = [self.zero] * self.n
            e[i] = self.one
            v = list(r) + e
            for c in range(self.n):
                x = v[c]
                if not x:
                    continue
                if c not in rows:
                    rows[c] = [y / x for y in v]
                    break
                v = [a - x * b if b else a for a, b in zip(v, rows[c])]
            else:
                out.append(v[self.n:])
        return out

    def cyclic(self, c, m):
        """[(k, v)]: the primary part of p (its coefficients c, of multiplicity m) is the direct sum of the cyclic
        modules that the v generate, v's of annihilator p^k.  The longest are found first: v of the kernel of p(A)^k
        is taken when v*p(A)^(k-1), in the socle, isn't in what the earlier ones have there."""
        d = len(c) - 1
        B = self.at(c)
        kernels, P = [], B
        while True:
            kernels.append(self.kernel(P))
            if len(kernels[-1]) == m * d:
                break
            P = [self.times(r, B) for r in P]
        out, socle = [], _Rows()
        for k in range(len(kernels), 0, -1):
            for v in kernels[k - 1]:
                u = v
                for _ in range(k - 1):
                    u = self.times(u, B)
                if socle.add(u):
                    for _ in range(d - 1):
                        u = self.times(u)
                        socle.add(u)
                    out.append((k, v))
        return out

    def orbit(self, v, n):
        out = [v]
        while len(out) < n:
            out.append(self.times(out[-1]))
        return out

    def matrix(self, rows):
        return _matrix_rows(self.A.F if isinstance(self.A, _MFFMat) else _sa.QQ, rows, self.n)

    def result(self, blocks, basis, factors):
        """The form of the blocks, T of the rows basis with T*A*T^-1 the form, and the factors."""
        J = [[self.zero] * self.n for _ in range(self.n)]
        at = 0
        for b in blocks:
            for i, r in enumerate(b):
                J[at + i][at:at + len(r)] = r
            at += len(b)
        return _multi([self.matrix(J), self.matrix(basis), factors], show=1)

    def companion(self, c):
        n = len(c) - 1
        return [[self.one if j == i + 1 else self.zero for j in range(n)] for i in range(n - 1)] + [[-x for x in c[:n]]]

    def times_poly(self, a, b):
        out = [self.zero] * (len(a) + len(b) - 1)
        for i, x in enumerate(a):
            for j, y in enumerate(b):
                out[i + j] = out[i + j] + x * y
        return out

    def power(self, c, k):
        out = [self.one]
        for _ in range(k):
            out = self.times_poly(out, c)
        return out

    def primary(self):
        """The sequence of the <p, k>."""
        return _m._seq([MTuple((p, k)) for p, _, k, _ in self.parts])

    def invariant(self):
        """[(f as coefficients, generator, f as the user's polynomial)], each f a divisor of the next."""
        by = {}
        for p, c, k, v in self.parts:
            by.setdefault(tuple(c), []).append((p, c, k, v))
        length = max((len(v) for v in by.values()), default=0)
        out = []
        for i in range(length):
            f, w, g = [self.one], [self.zero] * self.n, None
            for parts in by.values():
                j = i - (length - len(parts))
                if j < 0:
                    continue
                p, c, k, v = parts[j]
                f, w = self.times_poly(f, self.power(c, k)), [a + b for a, b in zip(w, v)]
                q = _m._pow(p, k)
                g = q if g is None else _m._mul(g, q)
            out.append((f, w, g))
        return out


def JordanForm(A):
    return _forms(A, "JordanForm")


def _forms(A, name):
    M = _Module(name, A)
    blocks, basis = [], []
    for _, c, k, v in M.parts:
        d = len(c) - 1
        C, block = M.companion(c), [[M.zero] * (k * d) for _ in range(k * d)]
        for j in range(k):
            for i in range(d):
                block[j * d + i][j * d:j * d + d] = C[i]
            if j < k - 1:
                block[j * d + d - 1][j * d + d] = M.one
            basis += M.orbit(v, d)
            v = M.apply(c, v) if j < k - 1 else v
        blocks.append(block)
    return M.result(blocks, basis, M.primary())


def PrimaryRationalForm(A):
    M = _Module("PrimaryRationalForm", A)
    blocks, basis = [], []
    for _, c, k, v in M.parts:
        blocks.append(M.companion(M.power(c, k)))
        basis += M.orbit(v, k * (len(c) - 1))
    return M.result(blocks, basis, M.primary())


def RationalForm(A):
    M = _Module("RationalForm", A)
    blocks, basis, factors = [], [], []
    for f, w, g in M.invariant():
        blocks.append(M.companion(f))
        basis += M.orbit(w, len(f) - 1)
        factors.append(g)
    return M.result(blocks, basis, _m._seq(factors))


def InvariantFactors(A):
    return _m._seq([g for _, _, g in _Module("InvariantFactors", A).invariant()])


def PrimaryInvariantFactors(A):
    return _Module("PrimaryInvariantFactors", A).primary()


def JordanBlock(*args):
    """The block of <f, n> as it stands in the Jordan form, f monic and not constant."""
    f = args[0] if args else None
    ff = isinstance(f, _m._MFFPoly)
    if len(args) != 2 or not (ff or _m._zq_poly(f)) or not _int(args[1]):
        raise _bad_types("JordanBlock", args)
    C = _m.CompanionMatrix(f)
    d, k = C.nrows(), args[1]
    if k < 1:
        raise MagmaError("JordanBlock of these arguments is not supported yet", "'JordanBlock'")
    rows = [[0] * (d * k) for _ in range(d * k)]
    for i in range(d * k):
        rows[i][i - i % d:i - i % d + d] = _m._first(_m.Eltseq(C))[i % d * d:i % d * d + d]
        if i % d == d - 1 and i < d * k - 1:
            rows[i][i + 1] = 1
    return _m.Matrix(_m.BaseRing(C), d * k, d * k, _m._seq([x for r in rows for x in r]))


# ---- nilpotent, unipotent, the order

def _square(name, A):
    if not isinstance(A, (_MFFMat, _smat.Matrix)) or A.nrows() != A.ncols():
        raise _bad_types(name, (A,))
    return A


def _nilpotent(name, A):
    f = _minimal(A, name)
    c = list(f.p._c) if isinstance(f, _m._MFFPoly) else f.list()
    return _multi([False, _m._NOVAL]) if any(c[:-1]) else _multi([True, len(c) - 1])


def IsNilpotent(A):
    return _nilpotent("IsNilpotent", _square("IsNilpotent", A))


def IsUnipotent(A):
    A = _square("IsUnipotent", A)
    return _nilpotent("IsUnipotent", _m._sub(A, _m._pow(A, 0)))


def _element_order(n, power):
    """The order of an element that power(n) sends to 1."""
    for p, _ in _m._first(_m.Factorization(n)):
        while n % p == 0 and power(n // p):
            n //= p
    return n


def order(A):
    """Order of a square matrix: over a finite field from the factors of its minimal polynomial, else a root of unity
    argument: a matrix of finite order over Q has a minimal polynomial that is a product of different cyclotomic ones."""
    if A.nrows() != A.ncols():
        raise _arg_error("Order", "Argument 1 is not square")
    f = _minimal(A, "Order")
    ff = isinstance(f, _m._MFFPoly)
    if not (f.p._c if ff else f.list())[0]:
        raise _arg_error("Order", "Argument 1 is not invertible")
    one = _m._pow(A, 0)
    n = 1
    if ff:
        q, p, e = A.F.q, A.F.p, 1
        for t in _m._first(_m.Factorization(f)):
            n = _math.lcm(n, q ** t[0].p.degree() - 1)
            e = max(e, t[1])
        s = 1
        while s < e:
            s *= p
        # (the part prime to p, then p's: A^s has a squarefree minimal polynomial)
        n = _element_order(n * s, lambda k: _m._eq(_m._pow(A, k), one))
        return n
    for t in _m._first(_m.Factorization(f)):
        k = _cyclotomic_index(t[0])
        if t[1] > 1 or k is None:
            raise _arg_error("Order", "Argument 1 has infinite order")
        n = _math.lcm(n, k)
    return n


def _cyclotomic_index(g):
    """k with g the k-th cyclotomic polynomial, or None: x has order k modulo g, and phi(k) = deg g leaves k <= 2*deg(g)^2."""
    c = g.list()
    d = len(c) - 1
    if any(_m._Fraction(x).denominator != 1 for x in c) or abs(c[0]) != 1:
        return None
    c = [int(x) for x in c]
    if c[-1] != 1:
        return None
    v = [1] + [0] * (d - 1)
    bound = _math.comb(d, d // 2)  # (the coefficients of x^k mod g of a cyclotomic g stay below 2^d times it)
    top = (2 ** d) * bound * d + d
    for k in range(1, 2 * d * d + 3):
        x = v[-1]
        v = [-x * c[0]] + [v[i - 1] - x * c[i] for i in range(1, d)]
        if v[0] == 1 and not any(v[1:]):
            return k
        if max(map(abs, v)) > top:
            return None
    return None


def HasFiniteOrder(A):
    A = _square("HasFiniteOrder", A)
    try:
        return _multi([True, order(A)], show=1)
    except MagmaError as e:
        if "infinite order" in str(e):
            return False
        raise


def RowSpace(A):
    return row_space(A, "RowSpace")


def Rowspace(A):
    return row_space(A, "Rowspace")


def row_space(A, name):
    if isinstance(A, _MFFMat) and A.F.n == 1:
        _m._ffm_elim(A, name)
        rows, V = A.M._rows, _m._MFFVecSpace(A.F, A.ncols())
    elif isinstance(A, _smat.Matrix) and A._base in (_sa.ZZ, _sa.QQ):
        V = _m._MVectorSpace(A._base, A.ncols())
        rows = [[int(x) if A._base is _sa.ZZ else _m._Fraction(x) for x in r] for r in A._rows]
    elif isinstance(A, (_MFFMat, _smat.Matrix)):
        raise MagmaError("%s of a matrix over this ring is not supported yet" % name, "'%s'" % name)
    else:
        raise _bad_types(name, (A,))
    if isinstance(A, _smat.Matrix) and A._base is _sa.ZZ:
        from _sagebrush_lib import nf
        rows = [r for r in nf.hermite_form(rows) if any(r)]
    else:
        S = _Rows()
        for r in rows:
            S.add(r)
        rows = S.reduced()
    K = _m._MSubspace(V, rows)
    return K.A if K._full() else K


# ---- integers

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


def Facint(*args, name="Facint"):
    if len(args) != 1 or not isinstance(args[0], _m._MIntFact):
        raise _bad_types(name, args)
    return _math.prod(p ** e for p, e in args[0])


def FactorizationToInteger(*args):
    return Facint(*args, name="FactorizationToInteger")


def FactorisationToInteger(*args):
    return Facint(*args, name="FactorisationToInteger")


# ---- polynomials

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


def Interpolation(*args):
    """The polynomial of degree less than #I that has the value V[i] at I[i], by divided differences."""
    if len(args) != 2 or not all(isinstance(s, (MSeq, _m.MRange)) for s in args):
        raise _bad_types("Interpolation", args)
    U = [_m.Universe(s) for s in args]
    if any(u is _m._ZZ for u in U):
        raise _arg_error("Interpolation", "Ring is not a field")
    F = U[0]
    if U[1] is not F:
        raise _arg_error("Interpolation", "Arguments have different rings")
    ff = isinstance(F, _m._MFinField)
    if not ff and F is not _m._QQ:
        raise MagmaError("Interpolation over this ring is not supported yet", "'Interpolation'")
    I, V = args
    if len(I) != len(V):
        raise _arg_error("Interpolation", "Arguments have different lengths")
    conv = F.K if ff else _m._Fraction
    x, y = [conv(a) for a in I], [conv(a) for a in V]
    if len(set(x)) != len(x):
        raise _arg_error("Interpolation", "Elements of argument 1 are not distinct")
    n = len(x)
    for k in range(1, n):
        for i in range(n - 1, k - 1, -1):
            y[i] = (y[i] - y[i - 1]) / (x[i] - x[i - k])
    c = []
    for i in range(n - 1, -1, -1):  # (c = c*(X - x[i]) + y[i])
        c = [conv(0)] + c
        for j in range(len(c) - 1):
            c[j] = c[j] - x[i] * c[j + 1]
        c[0] = c[0] + y[i]
    if ff:
        R = _m._ffpoly_ring(F)
        return _m._MFFPoly(R, R.P(c))
    return _m._zq_ring(_m._sp.QQ)(c)


# ---- sets

def Multisets(*args):
    if len(args) != 2 or not isinstance(args[0], MSet) or args[0].kind == "multi" or not _int(args[1]):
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
    return _to_multiset("SetToMultiset", args, MSet)


def SequenceToMultiset(*args):
    return _to_multiset("SequenceToMultiset", args, (MSeq, _m.MRange))


def MultisetToSet(*args):
    if len(args) != 1 or not isinstance(args[0], MSet) or args[0].kind != "multi":
        raise _bad_types("MultisetToSet", args)
    return _m.Set(args[0])


def IsSimilar(*args):
    """Whether A and B are conjugate, with T such that T*A*T^-1 = B."""
    if len(args) != 2 or not all(isinstance(A, (_MFFMat, _smat.Matrix)) for A in args):
        raise _bad_types("IsSimilar", args)
    A, B = args
    if all(isinstance(A, _smat.Matrix) for A in args) and {id(A._base) for A in args} == {id(_sa.ZZ), id(_sa.QQ)}:
        A, B = (_m.ChangeRing(X, _m._QQ) for X in args)  # (over the integers and the rationals: over the rationals)
    ring = lambda A: A.F if isinstance(A, _MFFMat) else A._base
    if ring(A) is not ring(B) or A.nrows() != B.nrows() or A.ncols() != B.ncols():
        raise MagmaError("Arguments are not compatible\nArgument types given: %s, %s" % (_m._ext_type(A), _m._ext_type(B)), "'IsSimilar'", True)
    J, T, _ = _forms(A, "IsSimilar")
    K, S, _ = _forms(B, "IsSimilar")
    if not _m._eq(J, K):
        return False
    return _multi([True, _m._mul(_m._pow(S, -1), T)], show=1)


def ElementToSequence(*args):
    if len(args) != 1:
        raise _bad_types("ElementToSequence", args)
    try:
        return _m.Eltseq(args[0])
    except MagmaError as e:
        if e.where == "'Eltseq'":
            e.where = "'ElementToSequence'"
        raise
