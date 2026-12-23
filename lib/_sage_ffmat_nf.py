"""Vectors and matrices over number fields beside other rings (SR, AA, QQbar, polynomials, other number fields), and
slice assignment to a vector over any exact field, loaded on first use (lib/_sage_ffmat.py's _nf).  Values, errors
and printing are the same whenever this loads."""
import itertools
from fractions import Fraction as _F

from _sage_ffmat import (FFMatrix, FFVector, _algebraic, _coerced_eq, _cross, _cyclo_meet, _entries, _nf_ring, _num_kind, _over,
                         _real_numeric_kind, _real_part_field, _rel_base, _ring_class, _sa, _scalar_parent, _shape, _sr_entry, _vec_base, _vector_pushout)


def _nf_meet(R, S, a, b):
    """_vector_pushout of the rings R and S of the classes a and b, one of
    them a number field, neither QQ."""
    if a in ("nf", "rel") and b in ("nf", "rel"):
        return _nf_pushout(R, S)
    # (a number field without an embedding, and a relative one, meets
    # nothing else: Sage's TypeError.  With one, it meets SR, and AA (a
    # real field) and QQbar, by its embedding, and the numerical fields)
    from _sage_nf_embed import _meeting_ring
    K, X, c = (R, S, b) if a in ("nf", "rel") else (S, R, a)
    return _meeting_ring(K, X) if c in ("SR", "AA", "QQbar", "num") and not _rel_base(K) else None


def _nf_pushout(R, S):
    """Where two number fields R and S meet, as Sage: the one that holds the
    other by their embeddings (R when each does), the cyclotomic field of the
    lcm of the orders of two; a relative field, for its base field and the
    cyclotomic fields inside that; else None."""
    import _sage_nf
    from _sage_nf_embed import _common_field
    for L, K in ((R, S), (S, R)):
        if _rel_base(L):
            B = None if _rel_base(K) else L.base_field()
            if B is None:
                return None
            if K is B or K == B or _sage_nf._cyclo_maps(K, B):
                return L
            common = None if _rel_base(B) else _common_field(B, K)
            if common is None or common[0] is not B:
                return None
            raise NotImplementedError("vectors over %r and %r are not available together in sagebrush yet" % (R, S))
    F = _cyclo_meet(R, S)
    if F is not None:
        return F
    common = _common_field(R, S)
    return common and common[0]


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


def _numerical(R):
    """Whether R is a real or complex numerical field, of any rounding."""
    return _num_kind(R) is not None or _real_numeric_kind(R) is not None


def _solve_meeting(M, b, left=False):
    """x with M*x = b (x*M = b if left), b a vector or a matrix, over the ring
    where M and b meet; None when that is M's own and b lies over it.

    TESTS::

        sage: K.<a> = QuadraticField(2); M = matrix(K, [[a, 1], [0, 2]]); b = vector([1, sqrt(2)])
        sage: M.solve_right(b), M.solve_left(b)
        ((1/2*sqrt(2) - 1/2, 1/2*sqrt(2)), (1/2*sqrt(2), 1/4*sqrt(2)))
        sage: M.solve_right(vector(RDF, [1, 2])).base_ring(), matrix(QQ, [[2]]).solve_right(matrix(K, [[a]]))
        (Real Double Field, [1/2*a])
    """
    import _sage_matrix as sm
    is_mat = isinstance(b, (sm.Matrix, FFMatrix))
    if not is_mat and _vec_base(b) is None:
        return None
    sa = _sa()
    R, S = M.base_ring(), b.base_ring()
    if S is R or S is sa.ZZ or S is sa.QQ and R is not sa.ZZ or _numerical(R) and _numerical(S):
        return None  # (two numerical fields, of any rounding: solve_right's own rules)
    solve = lambda A, c: A.solve_left(c) if left else A.solve_right(c)
    C, d = _nf_view(M), _nf_view(b)
    if C is not M or d is not b:
        return solve(C, d)
    m, n = (M.ncols(), b.ncols() if is_mat else len(b)) if left else (M.nrows(), b.nrows() if is_mat else len(b))
    if m != n:
        s = "columns" if left else "rows"
        raise ValueError("number of %s of self must equal %s of right-hand side" % (s, "number of " + s if is_mat else "degree"))
    try:
        P = _vector_pushout(R, S)
    except NotImplementedError:
        return None  # (rings it does not know: b's entries converted into M's)
    if P == R:
        return solve(M, b.change_ring(R))
    if P is None or _ring_class(P) is None:
        c = _rational_side(R, S, b)
        if c is not None:
            return solve(M, c)
    if P is None:
        raise TypeError("no common canonical parent for objects with parents: '%r' and '%r'" % (M.parent(), b.parent()))
    if _num_kind(P) and (_nf_ring(R) or _algebraic(R) and not (M.is_square() and _vector_pushout(R, _real_part_field(P)) == _real_part_field(P))):
        x = _solve_exactly(M, b, P, solve)
        if x is not None:
            return x
    if (_num_kind(P) or (0,))[0]:
        # (a real matrix stays real beside a complex b: x's two parts apart)
        F = R if _num_kind(R) else _real_part_field(P)
        if not _num_kind(F)[0] and (F is R or _vector_pushout(R, F) == F):
            return solve(M if F is R else M.change_ring(F), b.change_ring(P))
    return solve(M.change_ring(P), b.change_ring(P))


def _rational_side(R, S, b):
    """b over the field R of numbers (or a finite one) when each of its entries
    is a rational number, a float's its simplest one, or a constant of a
    polynomial ring S over QQ or a number field; else None.  Rational numbers
    lie in R (or reduce to it), so M*x = b is solved where Sage finds no ring
    for R and S.

    TESTS::

        sage: K.<a> = QuadraticField(2); L.<b> = QuadraticField(3); M = matrix(K, [[a]]); R.<t> = QQ[]
        sage: M.solve_right(vector(L, [2])), M.solve_right(vector(R, [2])), M.solve_left(matrix(R, [[2]]))
        ((a), (a), [a])
        sage: N.<n> = NumberField(x^2 - 7); matrix(N, [[n]]).solve_right(vector(RDF, [0.5])), matrix(N, [[n]]).solve_right(vector(SR, [7]))
        ((1/14*n), (n))
        sage: b = vector(N, [2]); [matrix(F, [[4]]).solve_right(b) for F in (AA, QQbar, RDF, RR, GF(7))]
        [(1/2), (1/2), (0.5), (0.500000000000000), (4)]
        sage: M.solve_right(vector(R, [t]))
        Traceback (most recent call last):
        ...
        NotImplementedError: matrices over Univariate Polynomial Ring in t over Number Field in a with defining polynomial x^2 - 2 with a = 1.414213562373095? are not available in sagebrush yet
        sage: M.solve_right(vector(L, [b]))
        Traceback (most recent call last):
        ...
        TypeError: no common canonical parent for objects with parents: 'Full MatrixSpace of 1 by 1 dense matrices over Number Field in a with defining polynomial x^2 - 2 with a = 1.414213562373095?' and 'Vector space of dimension 1 over Number Field in b with defining polynomial x^2 - 3 with b = 1.732050807568878?'
    """
    if _ring_class(R) not in ("nf", "rel", "num", "AA", "QQbar", "mod"):
        return None
    sa, known = _sa(), _ring_class(S) in ("nf", "rel", "num", "SR") + (("AA", "QQbar") if _ring_class(R) == "mod" else ())

    def entry(x):
        if not known:
            if not (hasattr(x, "is_constant") and hasattr(x, "constant_coefficient") and x.is_constant()):
                raise TypeError
            x = x.constant_coefficient()
        return R(sa.QQ(x))  # (a TypeError when it is not rational)
    try:
        if hasattr(b, "_rows"):
            return FFMatrix(R, [[entry(x) for x in r] for r in b._rows], b.ncols())
        return FFVector(R, [entry(x) for x in b])
    except (TypeError, ValueError, OverflowError):
        return None


def _solve_exactly(M, b, P, solve):
    """solve(M, b) for M over an exact field and b over a numerical one: b's
    numbers are rational, so the system is solved exactly and the solution
    rounded into P.  None when b has an infinity or a NaN.

    TESTS::

        sage: K.<a> = QuadraticField(2); M = matrix(K, [[2, 3], [1, 1], [3, 4]]); M.solve_right(vector(RDF, [1, 2, 3]))
        (5.0, -3.0)
        sage: J.<i> = QuadraticField(-1); matrix(J, [[i]]).solve_right(vector(RDF, [1])), matrix([[i]]).solve_left(matrix(CDF, [[I]]))
        ((-1.0*I), [1.0])
    """
    K = M._base
    rows = b._rows if hasattr(b, "_rows") else [list(b)]
    z = [x for r in rows for x in r]
    if _num_kind(b.base_ring())[0]:
        parts = [[x.real() for x in z], [x.imag() for x in z]]
    else:
        parts = [z]
    # (exactly: QQ(RDF(0.1)) is 1/10)
    q = lambda x: x.exact_rational() if hasattr(x, "exact_rational") else _F(float(x))
    try:
        parts = [[K(q(x)) for x in p] for p in parts]
    except (ValueError, OverflowError):
        return None
    out = []
    for p in parts:
        if out and not any(p):
            break
        n = b.ncols() if hasattr(b, "_rows") else len(p)
        out.append(solve(M, FFMatrix(K, [p[k * n:(k + 1) * n] for k in range(len(rows))], n) if hasattr(b, "_rows") else FFVector(K, p)))
    f = P if len(out) == 1 else None
    i = None if f else P(0, 1)
    if hasattr(b, "_rows"):
        if f:
            return FFMatrix(P, [[f(x) for x in r] for r in out[0]._rows], out[0].ncols())
        return FFMatrix(P, [[P(x) + i * P(y) for x, y in zip(r, s)] for r, s in zip(out[0]._rows, out[1]._rows)], out[0].ncols())
    return FFVector(P, [f(x) for x in out[0]] if f else [P(x) + i * P(y) for x, y in zip(*out)])


def _solve_right(M, v):
    """x with M x = v, for a matrix M over ZZ, QQ or SR and an FFVector or
    FFMatrix v, over the ring where they meet."""
    x = _solve_meeting(M, v)
    return x if x is not None else FFMatrix(v._base, M._rows, M.ncols()).solve_right(v)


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
        return _nf_pushout(R, S) is not None and all(bool(u == v) for u, v in zip(_entries(rows), _entries(other)))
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
    if K is None or K is not P and _ring_class(K) == "nf":
        # (Sage has no Q(zeta_12) for a vector over Q(zeta_3) times zeta_4)
        raise TypeError("unsupported operand parent(s) for *: '%s' and '%s'" % (self.parent(), P))
    return K, (self if K is B else _over(K, [K(a) for a in self._e])), K(o)
