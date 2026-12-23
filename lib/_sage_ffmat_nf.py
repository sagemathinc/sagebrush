"""Vectors and matrices over number fields beside other rings (SR, AA, QQbar, polynomials, other number fields), and
slice assignment to a vector over any exact field, loaded on first use (lib/_sage_ffmat.py's _nf).  Values, errors
and printing are the same whenever this loads."""
import itertools
from fractions import Fraction as _F

from _sage_ffmat import (FFMatrix, FFVector, _coerced_eq, _cross, _cyclo_meet, _entries, _nf_ring, _over, _rel_base,
                         _ring_class, _sa, _scalar_parent, _shape, _sr_entry, _vec_base, _vector_pushout)


def _nf_meet(R, S, a, b):
    """_vector_pushout of the rings R and S of the classes a and b, one of
    them a number field, neither QQ."""
    if a in ("nf", "rel") and b in ("nf", "rel"):
        return _nf_pushout(R, S)
    # (a number field without an embedding, and a relative one, meets
    # nothing else: Sage's TypeError.  With one, it meets SR, and AA (a
    # real field) and QQbar, by its embedding, and the numerical fields,
    # complex when it is)
    import _sage_nf
    K, X, c = (R, S, b) if a in ("nf", "rel") else (S, R, a)
    if not _sage_nf._nf_embedded(K):
        return None
    if c == "SR" or c == "QQbar":
        return X
    if c == "AA":
        return X if _sage_nf._more()._nf_real(K) else None
    from _sage_ffmat import _complexified, _num_kind
    if _num_kind(X) is not None:
        return X if _sage_nf._more()._nf_real(K) else _complexified(X)
    raise NotImplementedError("vectors over %r and %r are not available together in sagebrush yet" % (R, S))


def _nf_pushout(R, S):
    """Where two number fields R and S meet, as Sage: the one of two
    cyclotomic fields the other maps into (R when each does); a relative
    field, for its base field and the cyclotomic fields inside that; None
    for fields of which neither holds the other, or without an embedding;
    NotImplementedError where one holds the other by their embeddings
    (QuadraticField(5) in CyclotomicField(5)): not modelled."""
    import _sage_nf
    for L, K in ((R, S), (S, R)):
        if _rel_base(L):
            B = None if _rel_base(K) else L.base_field()
            if B is None:
                return None
            if K is B or K == B or _sage_nf._cyclo_maps(K, B):
                return L
            if not (_sage_nf._nf_embedded(K) and _sage_nf._nf_embedded(B) and _sage_nf._more()._nf_inside(K, B)):
                return None
            break
    else:
        F = _cyclo_meet(R, S)
        if F is not None:
            return F
        if not (_sage_nf._nf_embedded(R) and _sage_nf._nf_embedded(S)):
            return None
        if not (_sage_nf._more()._nf_inside(R, S) or _sage_nf._more()._nf_inside(S, R)):
            return None
    raise NotImplementedError("vectors over %r and %r are not available together in sagebrush yet" % (R, S))


# Sagebrush keeps some values "over SR" with number field entries as they
# are: matrix([[a, 1], [1, a]]) and its rows, which Sage has over the field.
# Beside a vector or matrix over a number field they are read over it.

def _nf_view(x):
    """x over the number field of its entries when it is a vector or matrix
    over SR of which every entry is rational or in one number field, one of
    them at least in the field (a new vector or matrix); else x."""
    import _sage_matrix as sm
    if isinstance(x, sm.Matrix):
        if x._base is not _sa().SR:
            return x
        K = sm._entries_number_field(map(sm._sr_rational, itertools.chain.from_iterable(x._rows)))
        return x if K is None else FFMatrix(K, [[sm._sr_rational(e) for e in r] for r in x._rows], x.ncols())
    if isinstance(x, sm.Vector) and not isinstance(x, sm.SeriesVector) and x.base_ring() is _sa().SR:
        K = sm._entries_number_field(map(sm._sr_rational, list.__iter__(x)))
        return x if K is None else FFVector(K, [sm._sr_rational(e) for e in x])
    return x


def _loose(x):
    """Whether the vector or matrix x, over SR for want of the ring Sage
    has, holds entries of other rings (polynomials over a number field):
    it is computed with entry by entry, as it is."""
    import _sage_matrix as sm
    if isinstance(x, sm.Matrix):
        rows = x._rows if x._base is _sa().SR else ()
    elif isinstance(x, sm.Vector) and not isinstance(x, sm.SeriesVector):
        rows = (x,)
    else:
        return False
    return any(not isinstance(e, (int, _F, float, complex)) and type(e).__name__ != "NumberFieldElement"
               and not sm._is_sr_scalar(e) and sm._inexact_parent(e) is None for r in rows for e in list.__iter__(r))


def _plain(v):
    """The vector v, or a list of entries, as a Vector whose ring its entries tell."""
    import _sage_matrix
    return _sage_matrix.Vector(list(v))


def _sr_vector(entries):
    """The vector over SR of entries."""
    import _sage_matrix
    w = _sage_matrix.Vector(entries)
    w._ring = _sa().SR
    return w


def _sr_matrix(M):
    """The matrix M over SR, its number field entries by their embedding."""
    import _sage_matrix
    return _sage_matrix.Matrix(_sa().SR, [[_sr_entry(x) for x in r] for r in M._rows], M.ncols())


def _scalar_op(M, c, op, left, P):
    """M op c (c op M when left) for a scalar c over P and a matrix M over a number field with an embedding, where
    the two rings meet by it: SR, AA, QQbar or a field of real or complex numbers; None for any other."""
    import operator
    import _sage_nf
    K = M._base
    if op == "*" and not _rel_base(K) and _ring_class(P) is None:
        # (a polynomial or a fraction: the products, in the ring where it meets the entries)
        import _sage_matrix
        return _sage_matrix.Matrix(_sa().SR, [[c * x for x in r] for r in M._rows], M.ncols())
    if left and op == "/" or P is K or _rel_base(K) or not _sage_nf._nf_embedded(K) or _ring_class(P) in (None, "nf", "rel"):
        return None
    X = _vector_pushout(K, P)
    if X is None:
        return None
    A = _sr_matrix(M) if X is _sa().SR else FFMatrix(X, M._rows, M.ncols())
    f = {"+": operator.add, "-": operator.sub, "*": operator.mul, "/": operator.truediv}[op]
    c = X(c)
    return f(c, A) if left else f(A, c)


def _matrix_op(M, o, op, left):
    """M op o (o op M when left) for a matrix M over a number field and a matrix o held over SR: over the number
    field of o's entries, over SR, or, where o holds polynomials, entry by entry in the rings where they meet."""
    import operator
    import _sage_matrix
    f = {"+": operator.add, "-": operator.sub, "*": operator.mul}[op]
    v = _nf_view(o)
    if v is o:
        M = _sage_matrix.Matrix(_sa().SR, M._rows, M.ncols()) if _loose(o) else _sr_matrix(M)
    return f(v, M) if left else f(M, v)


def _solve_operands(M, b):
    """(M, b) for M.solve_right(b), M over a number field and b over another ring, in the ring where they meet;
    None where b is over M's field already; ("x", x) with the solution x where the exact inverse of M gives it."""
    b = _nf_view(b)
    B = b._base if isinstance(b, (FFMatrix, FFVector)) else b.base_ring() if hasattr(b, "base_ring") else None
    if B is None or B is M._base or B is _sa().ZZ or B is _sa().QQ:
        return (M, b) if isinstance(b, FFMatrix) else None
    from _sage_ffmat import _num_kind
    if (_loose(b) or _num_kind(B)) and M.is_square() and M.is_invertible() and (len(b) if _vec_base(b) is not None else b.nrows()) == M.nrows():
        return "x", M.inverse() * b
    if _loose(b):
        raise NotImplementedError("solving over %r with entries of another ring than its elements is not available in sagebrush yet" % (M._base,))
    P = _vector_pushout(M._base, B)
    if P is None:
        raise TypeError("no common canonical parent for objects with parents: '%r' and '%r'" % (M.parent(), b.parent()))
    if P is _sa().SR:
        return _sr_matrix(M), b
    if P is not M._base:
        M = FFMatrix(P, M._rows, M.ncols())
    return M, FFMatrix(P, b._rows, b.ncols()) if hasattr(b, "_rows") else FFVector(P, list(b))


def _over_qqbar(M):
    """The matrix M, over a number field with an embedding, over QQbar, and [(eigenvalue, multiplicity)] there in
    the order of their real and imaginary parts; M and None when its eigenvalues are in the field."""
    factors = [(g, int(e)) for g, e in M.charpoly().factor()]
    if all(g.degree() == 1 for g, _ in factors):
        return M, None
    QQbar = _sa().QQbar
    if sum(g.degree() for g, _ in factors) * M._base._n > 40:
        raise NotImplementedError("the eigenvalues in QQbar of a %d x %d matrix over a number field of degree %d are not available in sagebrush yet" % (M.nrows(), M.ncols(), M._base._n))
    ev = [(QQbar(r), e) for g, e in factors for r in ([-g[0] / g[1]] if g.degree() == 1 else _algebraic_roots(g, M._base))]
    C = _sa().ComplexField(100)
    return FFMatrix(QQbar, M._rows, M.ncols()), sorted(ev, key=lambda t: (C(t[0]).real(), C(t[0]).imag()))


def _algebraic_roots(g, K):
    """The roots in QQbar of g, irreducible of degree m over K.  They are roots of its norm to QQ, which is the
    characteristic polynomial of g's companion matrix with its entries as matrices over QQ; those that are g's are
    the m at which g is 0 within the error of its value, once only m are."""
    sa = _sa()
    m, d = g.degree(), K._n
    c = [K(x) / K(g[m]) for x in g.list()]
    rows = [[sa.QQ(0)] * (m * d) for _ in range(m * d)]
    for i in range(m):
        for j, x in (((i - 1, K(1)),) if i else ()) + ((m - 1, -c[i]),):
            for k, r in enumerate(x.matrix().rows()):
                for h, y in enumerate(r):
                    rows[i * d + k][j * d + h] += y
    roots = sa.matrix(sa.QQ, rows).charpoly().roots(sa.QQbar, multiplicities=False)
    p = 100
    while p <= 1 << 14:
        C, R = sa.ComplexField(p), sa.RealField(p)
        cs, near = [C(x) for x in c], []
        for r in roots:
            z, v, bound = C(r), C(0), R(0)
            for x in reversed(cs):
                v, bound = v * z + x, bound * (abs(z) + 1) + abs(x) + 1
            if abs(v) <= bound * R(2) ** (16 - p):
                near.append(r)
        if len(near) == m:
            return near
        p *= 2
    raise NotImplementedError("the roots of %r are too close to other roots of its norm to tell them apart in sagebrush" % (g,))


def _eigen_kernels(M):
    """[(eigenvalue, multiplicity, echelonized basis of {v : M v = eigenvalue v})] over QQbar for M over a number
    field K with an embedding, in the order of _over_qqbar; None when the eigenvalues are in K.  For a factor g of the
    characteristic polynomial and a root r of it, K(r) is QQ(t) for some t = r + k a (a generates K): the kernel is
    computed there, with polynomials in t, and read at each value of t in QQbar."""
    import _sage_qqbar as q
    A, ev = _over_qqbar(M)
    if ev is None:
        return None
    sa, K, n = _sa(), M._base, M.nrows()
    out = []
    for g, e in M.charpoly().factor():
        if g.degree() == 1:
            r = -g[0] / g[1]
            D = FFMatrix(K, [[x - r if i == j else x for j, x in enumerate(row)] for i, row in enumerate(M._rows)], n)
            out.append((sa.QQbar(r), int(e), [[sa.QQbar(x) for x in v] for v in D._kernel_basis()]))
            continue
        m, d = g.degree(), K._n
        N = m * d
        # (the products of r and of a with the basis r^i a^j of K(r), as rows over QQ)
        R, S = ([[sa.QQ(0)] * N for _ in range(N)] for _ in range(2))
        for i in range(m):
            for B, blocks in ((S, [(i, K.gen())]), (R, [(i + 1, K(1))] if i + 1 < m else [(j, -K(g[j]) / K(g[m])) for j in range(m)])):
                for j, x in blocks:
                    for s, row in enumerate(x.matrix().rows()):
                        B[i * d + s][j * d:j * d + d] = list(row)
        R, S = sa.matrix(sa.QQ, R), sa.matrix(sa.QQ, S)
        for k in itertools.count():
            T = R + k * S
            f = T.charpoly()
            if f.is_squarefree():
                break
        powers = [[sa.QQ(1)] + [sa.QQ(0)] * (N - 1)]
        while len(powers) < N:
            powers.append(list(sa.vector(sa.QQ, powers[-1]) * T))
        inverse = sa.matrix(sa.QQ, powers).inverse()
        f = q._primitive(f.list())

        def poly(x):
            # (x of K as a polynomial in t)
            v = sa.vector(sa.QQ, list(x.matrix().rows()[0]) + [0] * (N - d)) * inverse
            return q._pmod([_F(c) for c in v], f)
        a = poly(K.gen())
        r = q._psub([0, 1], [k * c for c in a])
        D = [[q._psub(poly(x), r) if i == j else poly(x) for j, x in enumerate(row)] for i, row in enumerate(M._rows)]
        basis = q._nf_rref(q._nf_kernel(D, f, n), f, n)[0]
        for t in _values_over(q._roots_of(f), a, K, m):
            out.append((q._embed_nf(r, t), int(e), [[q._embed_nf(c, t) for c in v] for v in basis]))
    C = sa.ComplexField(100)
    return sorted(out, key=lambda t: (C(t[0]).real(), C(t[0]).imag()))


def _values_over(ts, a, K, m):
    """The m of the numbers ts at which the polynomial a is the generator of K by its embedding."""
    p = 100
    while p <= 1 << 14:
        C = _sa().ComplexField(p)
        w, near = C(K.gen()), []
        for t in ts:
            z, v, bound = C(t), C(0), 0
            for c in reversed(a):
                v, bound = v * z + C(c), bound * (abs(z) + 1) + abs(C(c)) + 1
            if abs(v - w) <= (bound + abs(w)) * _sa().RealField(p)(2) ** (16 - p):
                near.append(t)
        if len(near) == m:
            return near
        p *= 2
    raise NotImplementedError("the conjugates of %r are too close to tell apart in sagebrush" % (K.gen(),))


def _matrix_times_vector(M, v, left):
    """_sage_ffmat._matrix_times_vector for a matrix M over SR, or a TypeError."""
    if _nf_ring(v._base):
        M = _nf_view(M)
    n = M.nrows() if left else M.ncols()
    if n == len(v._e):
        if isinstance(M, FFMatrix):
            return M._vecmat(v) if left else M * v
        B = v._base
        if M._base is _sa().SR and _nf_ring(B) and _loose(M):
            return _plain(v) * M if left else M * _plain(v)
        if M._base is _sa().SR and _nf_ring(B) and _vector_pushout(B, M._base) is not None:
            w, A = _over(M._base, [_sr_entry(x) for x in v._e]), _sr_matrix(M)
            return w * A if left else A * w
    raise TypeError("unsupported operand parent(s) for *: '%s' and '%s'" % ((v.parent(), M.parent()) if left else (M.parent(), v.parent())))


def _solve_right(M, v, check=True):
    """x with M x = v, for a matrix M over ZZ, QQ or SR and an FFVector v,
    over the ring where they meet."""
    M = _nf_view(M)
    if isinstance(M, FFMatrix):
        return M.solve_right(v, check)
    P = _vector_pushout(M._base, v._base)
    if P is None:
        raise TypeError("no common canonical parent for objects with parents: '%r' and '%r'" % (M.parent(), v.parent()))
    if P is _sa().SR:
        return _sr_matrix(M).solve_right(_over(P, [_sr_entry(x) for x in v._e]), check)
    return FFMatrix(P, M._rows, M.ncols()).solve_right(v, check)


def _nf_unrelated(R, S):
    import _sage_nf
    more = _sage_nf._more()
    if more._cyclo_order(R) and more._cyclo_order(S):
        return not (more._nf_inside(R, S) or more._nf_inside(S, R))
    return more._embedded_gen(R, S) is None and more._embedded_gen(S, R) is None


def _nf_eq(x, y, R, S, rows, other):
    """x == y, over R and S of which one is a number field, where they meet
    otherwise than in a field that holds both; None for _coerced_eq's rule.
    rows and other are their entries."""
    if _sa().SR in (R, S):
        x, y = _nf_view(x), _nf_view(y)
        if _sa().SR not in (_shape(x)[1], _shape(y)[1]):
            return _coerced_eq(x, y)
        if _loose(x) or _loose(y):
            return all(bool(u == v) for u, v in zip(_entries(rows), _entries(other)))
    import _sage_nf
    if _sage_nf._nf_embedded(R) and _sage_nf._nf_embedded(S):
        # (numbers, by the two embeddings, whether or not one field holds
        # the other; vectors over fields that don't meet are unequal in Sage)
        if _nf_unrelated(R, S):
            return False
        return all(_sage_nf._more()._embedded_eq(u, v) for u, v in zip(_entries(rows), _entries(other)))
    return None


def _nf_vector_op(u, v, op):
    """(u, v, None) with the vectors u and v of _sage_ffmat._vector_op, one of
    them over a number field, read over the fields of their entries; or their
    sum or product in the third place, entry by entry, where one is _loose."""
    u, v = _nf_view(u), _nf_view(v)
    if (_loose(u) or _loose(v)) and len(u) == len(v):
        if op == "cross":
            return u, v, _plain(_cross(list(u), list(v))) if len(u) in (3, 7) else _plain(u).cross_product(_plain(v))
        return u, v, {"+": _plain(u).__add__, "-": _plain(u).__sub__}.get(op, _plain(u).__mul__)(_plain(v))
    return u, v, None


def _set_slice(self, i, v):
    """self[i] = v for a slice i: every value is converted before any is
    stored, and the degree stays the same."""
    at = range(*i.indices(len(self._e)))
    if not hasattr(v, "__iter__") and not hasattr(v, "__getitem__"):
        raise TypeError("'%s' object is not iterable" % type(v).__name__)
    v = list(v) if hasattr(v, "__len__") else list(itertools.islice(v, len(at) + 1))
    if len(v) != len(at):
        raise IndexError("slice assignment would change dimension")
    # (all converted before any is stored)
    for k, x in zip(at, [self._entry(x) for x in v]):
        self._e[k] = x


def _vector_order(self, o, op):
    """self op o for "<", "<=", ">", ">=", when either is over a number
    field: by the first entries that differ, in the ring where the two
    meet, as Sage; NotImplemented where they do not."""
    o = _nf_view(o)
    S = _vec_base(o)
    P = _vector_pushout(self._base, S)
    if P is None:
        return NotImplemented
    for x, y in zip(self._e, o):
        x, y = P(x), P(y)
        if not bool(x == y):
            return bool(x < y if op[0] == "<" else x > y)
    return len(op) == 2


def _scalar_meet(self, o):
    """FFVector._finite_meet over a number field."""
    B = self._base
    P = _scalar_parent(o)
    if P is None or P is B or _ring_class(P) in (None, "ZZ", "QQ"):
        return None
    K = _vector_pushout(B, P)
    if K is B:
        return None  # (_admit)
    if K is None:
        raise TypeError("unsupported operand parent(s) for *: '%s' and '%s'" % (self.parent(), P))
    return K, (self if K is B else _over(K, [K(a) for a in self._e])), K(o)
