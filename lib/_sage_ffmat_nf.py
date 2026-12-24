"""Vectors and matrices over number fields beside other rings (SR, AA, QQbar, polynomials, other number fields), and
slice assignment to a vector over any exact field, loaded on first use (lib/_sage_ffmat.py's _nf).  Values, errors
and printing are the same whenever this loads."""
import itertools
from fractions import Fraction as _F

from _sage_ffmat import (FFMatrix, FFVector, _coerced_eq, _complexified, _cross, _cyclo_meet, _entries, _nf_ring, _num_kind,
                         _over, _rel_base, _ring_class, _sa, _scalar_parent, _shape, _sr_entry, _vec_base, _vector_pushout)


def _nf_meet(R, S, a, b):
    """_vector_pushout of the rings R and S of the classes a and b, one of
    them a number field, neither QQ."""
    if a in ("nf", "rel") and b in ("nf", "rel"):
        return _nf_pushout(R, S)
    # (a number field without an embedding, and a relative one, meets
    # nothing else: Sage's TypeError.  With one, it meets SR, and AA (a
    # real field) and QQbar, by its embedding, and the numerical fields:
    # not modelled)
    import _sage_nf
    K, X, c = (R, S, b) if a in ("nf", "rel") else (S, R, a)
    if not _sage_nf._nf_embedded(K):
        return None
    if c == "SR" or c == "QQbar":
        return X
    if c == "AA":
        return X if _sage_nf._more()._nf_real(K) else None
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


def _beside(A, o):
    """The matrix A over a number field as a plain Matrix that meets o where A's field doesn't hold o: over SR,
    its entries by the embedding, beside a symbolic scalar or matrix; with its entries as they are beside
    polynomials (the field's conversion reads a polynomial at the generator: matrix(K, 1, 1, [1]) +
    matrix(1, 1, [x]) was [a + 1]); None where A's own operators take o.

    EXAMPLES::

        sage: K.<a> = QuadraticField(2); A = matrix([[a, 1], [1, a]]); y = SR.var('y')
        sage: A*y
        [sqrt(2)*y         y]
        [        y sqrt(2)*y]
        sage: A - y == -(y - A), A + matrix([[y, 0], [0, y]]) == A + y
        (True, True)
        sage: t = QQ['t'].gen(); A*t
        [a*t   t]
        [  t a*t]
    """
    import _sage_matrix as sm
    import _sage_nf
    if isinstance(o, sm.Matrix) or _vec_base(o) is not None:
        if _loose(o):
            return sm.Matrix(_sa().SR, A._rows, A._ncols)
        if not isinstance(o, sm.Matrix) or o._base is not _sa().SR or _nf_view(o) is not o:
            return None
    else:
        P = _scalar_parent(o)
        if P is not _sa().SR:
            return None if P is None or _ring_class(P) is not None else sm.Matrix(_sa().SR, A._rows, A._ncols)
    if _sage_nf._nf_embedded(A._base):
        return _sr_matrix(A)
    if isinstance(o, sm.Matrix):
        raise TypeError("no common canonical parent for objects with parents: '%s' and '%s'" % (A.parent(), o.parent()))
    return None


def _beside_scalar(A, o, op, left):
    """A op o (o op A when left) for a scalar o that _beside takes, else None."""
    M = _beside(A, o)
    if M is None:
        return None
    if op == "*":
        return o * M if left else M * o
    if op == "/":
        return M * (1 / o)
    if A.nrows() != A.ncols():
        pair = (_sa().parent(o), A.parent()) if left else (A.parent(), _sa().parent(o))
        raise TypeError("unsupported operand parent(s) for %s: '%s' and '%s'" % ((op,) + pair))
    import _sage_matrix as sm
    d = sm.Matrix(_sa().SR, [[o if i == j else 0 for j in range(A.ncols())] for i in range(A.nrows())], A.ncols())
    return M + d if op == "+" else d - M if left else M - d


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
    return not (_sage_nf._more()._nf_inside(R, S) or _sage_nf._more()._nf_inside(S, R))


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
    K, N = (S, R) if _num_kind(R) else (R, S)
    if _num_kind(N) and _nf_ring(K):
        # (beside numerical entries: by the embedding, in the numerical ring, a complex one for a field
        # that isn't real)
        if not _sage_nf._nf_embedded(K):
            return False
        P = N if _num_kind(N)[0] or _sage_nf._more()._nf_real(K) else _complexified(N)
        # (P converts no element of a field itself, but its symbolic value)
        num = lambda x: P(_sr_entry(x) if type(x).__name__ == "NumberFieldElement" else x)
        return all(bool(num(u) == num(v)) for u, v in zip(_entries(rows), _entries(other)))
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
