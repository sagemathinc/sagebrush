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


def _polynomials(b):
    """The ring of the polynomials (or fractions) in a vector over SR like
    vector([t, 1]) or vector([1/t, 1/2]), of them and of rational numbers;
    else None."""
    import _sage_matrix as sm
    from _sage_frac import _FractionField
    sa = _sa()
    if b.base_ring() is not sa.SR:
        return None
    P = {sa.parent(x) for x in b if not isinstance(x, (int, _F))}
    if not P or not all(sm._poly_base(p) for p in P):
        return None
    F = [p for p in P if isinstance(p, _FractionField)]
    T = [p for p in P if p not in F] or [F[0].ring()]
    if len(T) > 1 or len(F) > 1 or F and F[0].ring() is not T[0]:
        return None
    if T[0].base_ring() is sa.ZZ and any(isinstance(x, _F) and x.denominator != 1 for x in b):
        # (vector([z, 1/2]) for z in ZZ['z'] is over QQ['z'])
        T = [sa.QQ[T[0].variable_name()]]
        F = F and [T[0].fraction_field()]
    return F[0] if F else T[0]


def _solve_poly_side(M, b, check=True, extend=True):
    """M.solve_right(b, check) for M over a ring of numbers and a vector b of
    polynomials or fractions in one variable; None for the others.  With b
    the sum of b_j*u^j over d, the solution is the sum of x_j*u^j over d for
    M*x_j = b_j: the systems are solved where M and the coefficients meet.
    With extend=False and polynomials in b, it is over the ring of polynomials
    and not its fraction field; for M and b over ZZ, each x_j is integral.

    TESTS::

        sage: R.<t> = QQ[]; matrix(QQ, [[1, 2], [3, 1/3]]).solve_right(vector(R, [1, t]))
        (6/17*t - 1/17, -3/17*t + 9/17)
        sage: K.<a> = QuadraticField(2); x = matrix(K, [[a + 1]]).solve_right(vector(R, [t])); x, x.base_ring()
        (((a - 1)*t), Fraction Field of Univariate Polynomial Ring in t over Number Field in a with defining polynomial x^2 - 2 with a = 1.414213562373095?)
        sage: matrix(K, [[a]]).solve_right(vector(R.fraction_field(), [1/t]))
        (1/2*a/t)
        sage: vector([t, 1]) / matrix(QQ, [[1, 2], [3, 4]]), matrix(GF(7), [[2]]).solve_right(vector(R, [1]))
        ((-2*t + 3/2, t - 1/2), (4))
        sage: matrix(RDF, [[1, 2], [2, 4]]).solve_right(vector(R, [t, 2*t]))
        (t, 0)
        sage: z = ZZ['z'].gen(); x = matrix(ZZ, [[2]]).solve_right(vector([2*z]), extend=False); x, x.base_ring()
        ((z), Univariate Polynomial Ring in z over Integer Ring)
        sage: matrix(ZZ, [[2]]).solve_right(vector([z]), extend=False)
        Traceback (most recent call last):
        ...
        ValueError: matrix equation has no solutions
        sage: matrix(QQ, [[1], [1]]).solve_right(vector(R, [t, t + 1]))
        Traceback (most recent call last):
        ...
        ValueError: matrix equation has no solutions
    """
    import _sage_matrix as sm
    if not isinstance(b, sm.Vector) or isinstance(b, sm.SeriesVector):
        return None
    sa = _sa()
    R, S = M.base_ring(), b.base_ring()
    S = _polynomials(b) or S
    if S is R or not sm._poly_base(S) or sm._poly_base(R) or not (R is sa.ZZ or R is sa.QQ or _ring_class(R) or _real_numeric_kind(R)):
        return None
    from _sage_frac import _FractionField
    T = S.ring() if isinstance(S, _FractionField) else S
    C = T.base_ring()
    if C is sa.SR or sm._poly_base(C):
        return None
    if len(b) != M.nrows():
        raise ValueError("number of rows of self must equal degree of right-hand side")
    d, nums = T(1), list(b)
    if T is not S:
        nums = [S(x) for x in nums]
        for x in {repr(x.denominator()): x.denominator() for x in nums}.values():
            if x != 1:
                d = d.lcm(x)
        nums = [T((x * d).numerator()) for x in nums]
    rows = [T(x).list() for x in nums]
    n = max([len(r) for r in rows] + [1])
    whole = not extend and T is S  # (the solution in polynomials)
    integral = whole and R is sa.ZZ and C is sa.ZZ
    try:
        xs = [M.solve_right(sa.vector(C, [r[j] if j < len(r) else 0 for r in rows]), check, **({"extend": False} if integral else {})) for j in range(n)]
    except (ValueError, NotImplementedError) as e:
        if type(e) is ValueError or n == 1 or not _num_kind(R):
            raise
        # (numpy's refusal of a singular or complex system: by elimination)
        import _sage_ffmat_more as more
        return more._solve_over(M, b, sa.SR, check)
    except TypeError:
        if n > 1 or d.degree() > 0:
            raise
        # (constants that no common ring holds: the rational ones go to R)
        try:
            c = [R(sa.QQ(r[0] if r else 0) / sa.QQ(d.list()[0])) for r in rows]
        except (TypeError, ValueError, ArithmeticError):
            c = None
        if c is None:
            raise
        return M.solve_right(sa.vector(R, c), check)
    F = xs[0].base_ring()
    if F is sa.SR:
        u = sa.SR(T.gen())
        at = lambda cs: sum((c * u ** j for j, c in enumerate(cs)), sa.SR(0))
        return _sr_vector([at(cs) / at(map(sa.SR, d.list())) for cs in zip(*xs)])
    if whole:
        A = F[T.variable_name()]
        x = [A(list(cs)) for cs in zip(*xs)]
        return sa.vector(A, x) if sm._poly_base(A) else sa.vector(x)
    d0 = d.list()[0] if d.degree() <= 0 else None
    try:
        A = F[T.variable_name()]
        P = A.fraction_field()
    except (TypeError, NotImplementedError):
        # (no field of fractions here: constants over F, or polynomials)
        if d0 is None:
            raise NotImplementedError("solving a system over %r and %r is not available in sagebrush yet" % (R, S)) from None
        xs = [[x / F(d0) for x in v] if d0 != 1 else list(v) for v in xs]
        return sa.vector(F, xs[0]) if n == 1 else sa.vector([A(list(cs)) for cs in zip(*xs)])
    if R is sa.ZZ and C is sa.ZZ:
        # (over Frac(ZZ[u]), as Sage)
        P = T.fraction_field()
        e = sa.lcm([1] + [sa.QQ(c).denominator() for x in xs for c in x])
        return sa.vector(P, [P(T([sa.ZZ(c * e) for c in cs])) / P(e * d) for cs in zip(*xs)])
    D = A([F(c) for c in d.list()])
    return sa.vector(P, [P(A(list(cs))) / P(D) for cs in zip(*xs)])


def _solve_meeting(M, b, check=True, extend=True):
    """M.solve_right(b, check) over the ring where M and b meet, when one of
    them is over a number field, AA, QQbar or SR; None for the others, for
    two over one ring, and for rings whose meeting isn't known.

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
    x = _solve_poly_side(M, b, check, extend)
    if x is not None:
        return x
    sa = _sa()
    R, S = M.base_ring(), b.base_ring()
    if S is R or S is sa.ZZ or S is sa.QQ and R is not sa.ZZ or not {_ring_class(R), _ring_class(S)} & {"nf", "rel", "AA", "QQbar", "SR"}:
        return None
    C, d = _nf_view(M), _nf_view(b)
    if C is not M or d is not b:
        return C.solve_right(d, check)
    m, n = M.nrows(), b.nrows() if is_mat else len(b)
    if m != n:
        raise ValueError("number of rows of self must equal %s of right-hand side" % ("number of rows" if is_mat else "degree"))
    try:
        P = _vector_pushout(R, S)
    except NotImplementedError:
        c = _rational_side(R, S, b)
        return None if c is None else M.solve_right(c, check)
    if P == R:
        return M.solve_right(b.change_ring(R), check)
    if P is None or _ring_class(P) is None:
        c = _rational_side(R, S, b)
        if c is not None:
            return M.solve_right(c, check)
    if P is None:
        if "mod" in (_ring_class(R), _ring_class(S)) and sa.SR in (R, S):
            raise TypeError("positive characteristic not allowed in symbolic computations")
        raise TypeError("no common canonical parent for objects with parents: '%r' and '%r'" % (R, S))
    if _num_kind(P) and (_nf_ring(R) or _algebraic(R) and not (M.is_square() and _vector_pushout(R, _real_part_field(P)) == _real_part_field(P))):
        x = _solve_exactly(M, b, P, check)
        if x is not None:
            return x
    if (_num_kind(P) or (0,))[0]:
        # (a real matrix stays real beside a complex b: x's two parts apart)
        F = R if _num_kind(R) else _real_part_field(P)
        if not _num_kind(F)[0] and (F is R or _vector_pushout(R, F) == F):
            return (M if F is R else M.change_ring(F)).solve_right(b.change_ring(P), check)
    return M.change_ring(P).solve_right(b.change_ring(P), check)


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
        sage: M.solve_right(vector(L, [b]))
        Traceback (most recent call last):
        ...
        TypeError: no common canonical parent for objects with parents: 'Number Field in a with defining polynomial x^2 - 2 with a = 1.414213562373095?' and 'Number Field in b with defining polynomial x^2 - 3 with b = 1.732050807568878?'
    """
    if _ring_class(R) not in ("nf", "rel", "num", "AA", "QQbar", "mod") and not _real_numeric_kind(R):
        return None
    sa, known = _sa(), _ring_class(S) in ("nf", "rel", "num") or _ring_class(R) != "mod" and (_ring_class(S) == "SR" or _real_numeric_kind(S))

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


def _solve_exactly(M, b, P, check):
    """M.solve_right(b, check) for M over an exact field and b over a numerical one: b's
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
        out.append(M.solve_right(FFMatrix(K, [p[k * n:(k + 1) * n] for k in range(len(rows))], n) if hasattr(b, "_rows") else FFVector(K, p), check))
    f = P if len(out) == 1 else None
    i = None if f else P(0, 1)
    if hasattr(b, "_rows"):
        if f:
            return FFMatrix(P, [[f(x) for x in r] for r in out[0]._rows], out[0].ncols())
        return FFMatrix(P, [[P(x) + i * P(y) for x, y in zip(r, s)] for r, s in zip(out[0]._rows, out[1]._rows)], out[0].ncols())
    return FFVector(P, [f(x) for x in out[0]] if f else [P(x) + i * P(y) for x, y in zip(*out)])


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
