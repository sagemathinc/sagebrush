"""Magma mode: subspaces of the vector spaces over the rationals and the finite fields, and submodules of the integers' (sub, quo,
sums, intersections, bases, coordinates).  Loaded on first use.

A subspace is kept by its echelon basis: over a field the reduced row echelon form, over the integers the Hermite form."""

import _magma as _m
from _magma import (MagmaError, MSeq, MSet, _arg_error, _bad_types, _Fraction, _int, _MFFVec, _MFFVecSpace, _MSubspace, _MVector,
                    _MVectorSpace, _multi, _sa)
from _magma_forms import _Rows

SPACES = (_MSubspace, _MVectorSpace, _MFFVecSpace)


def full(V):
    return V.A if isinstance(V, _MSubspace) else V


def _finite(V):
    return isinstance(full(V), _MFFVecSpace)


def _over_z(V):
    A = full(V)
    return isinstance(A, _MVectorSpace) and A.base is _sa.ZZ


def _numbers(A, xs):
    """The entries xs as the numbers the elimination uses."""
    return [_Fraction(x) for x in xs] if isinstance(A, _MVectorSpace) and A.base is _sa.QQ else list(xs)


def entries(v):
    return list(v.v) if isinstance(v, _MFFVec) else list(v)


def rows_of(V):
    """The rows of the echelon basis of V."""
    if isinstance(V, _MSubspace):
        return [_numbers(V.A, r) for r in V.rows]
    one, zero = (V.F.K(1), V.F.K(0)) if isinstance(V, _MFFVecSpace) else (1, 0)
    return [_numbers(V, [one if i == j else zero for j in range(V.n)]) for i in range(V.n)]


def echelon(A, rows):
    if _over_z(A):
        rows = [[int(x) for x in r] for r in rows if any(r)]
        if not rows:
            return []
        from _sagebrush_lib import nf
        return [r for r in nf.hermite_form(rows) if any(r)]
    S = _Rows()
    for r in rows:
        S.add(r)
    return S.reduced()


def made(A, rows):
    """The space of the echelon rows, A itself when they are all of it."""
    S = _MSubspace(A, rows)
    return A if S._full() else S


def whole(V):
    return not isinstance(V, _MSubspace) or V._full()


def _meet_check(op, a, b, pos):
    if not (isinstance(a, SPACES) and isinstance(b, SPACES)):
        raise _bad_types(op, (a, b), pos)
    A, B = full(a), full(b)
    if type(A) is not type(B) or A.n != B.n or (A.F is not B.F if isinstance(A, _MFFVecSpace) else A.base is not B.base):
        raise MagmaError("Arguments are not compatible\nArgument types given: %s, %s" % (_m._ext_type(a), _m._ext_type(b)), "'%s'" % op, True, pos)
    return A


def add(a, b, op, pos):
    A = _meet_check(op, a, b, pos)
    for x in (a, b):  # (one of them all of the space: the sum is that one, with its generators)
        if whole(x):
            return x
    return made(A, echelon(A, rows_of(a) + rows_of(b)))


def meet(a, b, op, pos):
    """The rows (0 | w) of the echelon form of (a | a) over (b | 0): w = -(a combination of b's) = one of a's."""
    A = _meet_check(op, a, b, pos)
    for x, y in ((a, b), (b, a)):  # (one of them all of the space: the other, with its generators)
        if whole(x):
            return y
    if a is b:
        return a
    n = A.n
    zero = [A.F.K(0) if isinstance(A, _MFFVecSpace) else 0] * n
    big = [r + r for r in rows_of(a)] + [r + zero for r in rows_of(b)]
    return made(A, echelon(A, [r[n:] for r in echelon(A, big) if not any(r[:n])]))


def subset(a, b, op, pos):
    _meet_check(op, a, b, pos)
    if not isinstance(b, _MSubspace):
        return True
    return all(b._reduce(r) for r in rows_of(a))


def outside(V, gens, where, pos):
    """Magma's error for the first of the generators that isn't in the subspace V of a space over a finite field."""
    for k, g in enumerate(gens, 1):
        written = isinstance(g, (MSeq, _m.MRange))
        vs = [g._magma_gen(i) for i in range(1, (g._gen_count() if isinstance(g, _MSubspace) else g.n) + 1)] if isinstance(g, SPACES) else [
            _m._ffvec_coerce(V.A, g)]
        if not all(V._reduce(v.v) for v in vs):
            return MagmaError("Rhs argument %d is invalid for this constructor" % k if written else
                              "Result is not in the lhs of the constructor", where, True, pos)
    raise AssertionError("no generator outside")


def subspace_of(V, gens, where, pos):
    """The subspace of V (over the rationals; over the integers the submodule) that the generators of sub or quo span: vectors,
    sequences of entries, 0, or spaces, for their own generators."""
    if len(gens) == 1 and isinstance(gens[0], MSeq) and (not gens[0] or isinstance(gens[0][0], (_MVector, MSeq))):
        gens = gens[0]
    A = full(V)
    vectors = []

    def inside(g, vs, k):
        if isinstance(V, _MSubspace) and not all(V._reduce(_numbers(A, v)) for v in vs):
            raise MagmaError("Rhs argument %d is invalid for this constructor" % k if isinstance(g, (MSeq, _m.MRange)) else
                             "Result is not in the lhs of the constructor", where, True, pos)
        return vs

    for k, g in enumerate(gens, 1):
        if isinstance(g, SPACES):
            _meet_check(where, A, g, pos)
            vectors += inside(g, [g._magma_gen(i) for i in range(1, (g._gen_count() if isinstance(g, _MSubspace) else g.n) + 1)], k)
            continue
        try:
            if not isinstance(g, (_MVector, MSeq, _m.MRange)) and not (_int(g) and g == 0):
                raise MagmaError("")
            v = A._magma_coerce(g)
        except MagmaError:
            raise MagmaError("Rhs argument %d is invalid for this constructor" % k, where, True, pos)
        vectors += inside(g, [v], k)
    vectors = [v for v in vectors if any(v)]
    return _MSubspace(A, echelon(A, [_numbers(A, v) for v in vectors]), vectors)


def _pivots(rows):
    return [next(i for i, c in enumerate(r) if c) for r in rows]


def quotient(V, gens, pos):
    """V/W, over the rationals: the coordinates at the columns without a pivot, once W's rows have cleared the others."""
    if isinstance(V, _MSubspace) or _over_z(V):
        raise MagmaError("quo< ... > of this structure is not supported yet", "quo< ... >", True, pos)
    W = subspace_of(V, gens, "quo< ... >", pos)
    pivots = _pivots(W.rows)
    free = [i for i in range(V.n) if i not in set(pivots)]
    Q = _MVectorSpace(V.base, len(free))

    def project(x):
        v = _numbers(V, x)
        for i, r in zip(pivots, W.rows):
            if v[i]:
                v = [a - v[i] * b for a, b in zip(v, r)]
        return Q._vector([v[i] for i in free])

    return _multi([Q, _m._MNaturalMap(V, Q, rule=project)])


# ---- intrinsics

def _space(name, args, n=1):
    if len(args) != n or not isinstance(args[0], SPACES):
        raise _bad_types(name, args)
    return args[0]


def _member(name, V, v):
    """The entries of v, a vector of V."""
    if not isinstance(v, (_MVector, _MFFVec)):
        raise _bad_types(name, (V, v))
    try:
        inside = V._magma_contains(v)
    except MagmaError:
        inside = False
    if not inside:
        raise _arg_error(name, "Argument 2 is not in argument 1")
    return _numbers(full(V), entries(v))


def Coordinates(*args):
    V = _space("Coordinates", args, 2)
    v, out = _member("Coordinates", V, args[1]), []
    for r in rows_of(V):
        c = next(i for i, t in enumerate(r) if t)
        q = v[c] // r[c] if _over_z(V) else v[c] / r[c]
        out.append(q)
        if q:
            v = [a - q * b for a, b in zip(v, r)]
    if _finite(V):
        return MSeq(out, full(V).F)
    return MSeq(out, _m._ZZ) if _over_z(V) else MSeq([_m._qelt(x) for x in out], _m._QQ)


def _basis(V):
    if not isinstance(V, _MSubspace):
        return [V._magma_gen(i) for i in range(1, V.n + 1)]
    return V._basis()


def BasisElement(*args):
    V = _space("BasisElement", args, 2)
    if not _int(args[1]):
        raise _bad_types("BasisElement", args)
    d = _m.Dimension(V)
    if not 1 <= args[1] <= d:
        raise _arg_error("BasisElement", "Argument 2 (%d) should be in the range [1 .. %d]" % (args[1], d))
    return _basis(V)[args[1] - 1]


def BasisMatrix(*args):
    V = _space("BasisMatrix", args)
    A, rows = full(V), rows_of(V)
    if not rows:
        raise MagmaError("BasisMatrix of a space of dimension 0 is not supported yet", "'BasisMatrix'")
    if isinstance(A, _MFFVecSpace):
        return _m._MFFMat(A.F, _m._sffmat.FFMatrix(A.F.K, rows, A.n), True)
    return _m._MModMat(A.base, rows, A.n)


def Generic(*args):
    V = _space("Generic", args)
    return V if whole(V) else full(V)


def IsIndependent(*args):
    if len(args) != 1 or not isinstance(args[0], (MSeq, MSet)):
        raise _bad_types("IsIndependent", args)
    vs = [v for v in (args[0].items if isinstance(args[0], MSet) else args[0])]
    if not all(isinstance(v, (_MVector, _MFFVec)) for v in vs):
        raise _bad_types("IsIndependent", args)
    S = _Rows()
    return all([S.add(entries(v) if isinstance(v, _MFFVec) else [_Fraction(x) for x in v]) for v in vs])


def _unit_rows(A, rows):
    """The unit vectors at the columns where the echelon rows have no pivot."""
    used = set(_pivots(rows))
    return [r for i, r in enumerate(rows_of(A)) if i not in used]


def _vector(A, r):
    return _MFFVec(A.F, r) if isinstance(A, _MFFVecSpace) else A._vector(r)


def ExtendBasis(*args):
    if len(args) != 2 or not isinstance(args[1], SPACES) or not isinstance(args[0], SPACES + (MSeq,)) or _over_z(args[1]):
        raise _bad_types("ExtendBasis", args)
    U, V = args
    if isinstance(V, _MSubspace):
        raise MagmaError("ExtendBasis in a subspace is not supported yet", "'ExtendBasis'")
    first = _basis(U) if isinstance(U, SPACES) else list(U)
    rows = [_member("ExtendBasis", V, v) for v in first]
    E = echelon(V, rows)
    if len(E) != len(rows):
        raise _arg_error("ExtendBasis", "Argument 1 is not independent")
    return MSeq([V._magma_coerce(v) for v in first] + [_vector(V, r) for r in _unit_rows(V, E)], V)


def Complement(*args):
    if len(args) != 2 or not all(isinstance(V, SPACES) for V in args) or _over_z(args[0]):
        raise _bad_types("Complement", args)
    V, U = args
    A = _meet_check("Complement", V, U, None)
    if isinstance(V, _MSubspace):
        raise MagmaError("Complement in a subspace is not supported yet", "'Complement'")
    return made(A, echelon(A, _unit_rows(A, echelon(A, rows_of(U)))))


def _of_vector(name, args):
    if len(args) != 1 or not isinstance(args[0], (_MVector, _MFFVec)):
        raise _bad_types(name, args)
    return entries(args[0])


def Support(*args):
    if len(args) == 1 and (isinstance(args[0], _m._MMPoly) or isinstance(args[0], (_m._MFFPoly, _m._sp.Polynomial))):
        import _magma_more
        return _magma_more.Support(*args)
    return MSet([i for i, x in enumerate(_of_vector("Support", args), 1) if x], "set", _m._ZZ)


def Weight(*args):
    return sum(1 for x in _of_vector("Weight", args) if x)


def normalised(v, name):
    """v divided by its first entry that isn't 0; over the integers v or -v, that entry positive."""
    xs = _of_vector(name, (v,))
    c = next((x for x in xs if x), None)
    if c is None:
        return v
    if isinstance(v, _MFFVec):
        return _MFFVec(v.F, [x / c for x in xs])
    if v._base is _sa.ZZ:
        return _MVector([-x for x in xs], v._base) if c < 0 else v
    return _MVector([_Fraction(x) / _Fraction(c) for x in xs], v._base)


def product(a, b):
    """(a, b): the inner product of two vectors of one space."""
    return _m.InnerProduct(a, b)


def assigned(v, i, x, pos):
    """The vector v with x at place i (v[i] := x), in the full space."""
    xs = entries(v)
    if not _int(i):
        raise MagmaError("Bad vector index type", ":=", False, pos)
    if not 1 <= i <= len(xs):
        raise MagmaError("Vector index is not in the range [1 .. %d]" % len(xs), ":=", False, pos)
    V = full(_m.Parent(v))
    try:
        y = V.F._magma_coerce(x) if isinstance(v, _MFFVec) else _m._coerce_struct(x, _m._ZZ if _over_z(V) else _m._QQ)
    except MagmaError as e:
        y = None if "not supported yet" in str(e) else _m._NOCOERCE
    if isinstance(x, MSeq) and y is _m._NOCOERCE:
        y = None  # (Magma takes [1] for 1)
    if y is _m._NOCOERCE or y is None and (isinstance(x, (str, bool)) or _m._is_ff(x)):
        raise MagmaError("RHS cannot be coerced into the coefficient ring", ":=", False, pos)
    if y is None:
        raise MagmaError("assigning this entry of a vector is not supported yet", ":=", False, pos)
    xs[i - 1] = y
    return _MFFVec(v.F, xs) if isinstance(v, _MFFVec) else _MVector(xs, v._base)
