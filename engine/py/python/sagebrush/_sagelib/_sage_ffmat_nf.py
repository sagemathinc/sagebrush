"""Vectors and matrices over number fields beside other rings (SR, AA, QQbar, polynomials, other number fields), and
slice assignment to a vector over any exact field, loaded on first use (lib/_sage_ffmat.py's _nf).  Values, errors
and printing are the same whenever this loads."""
import itertools
import math
from fractions import Fraction as _F

from _sage_ffmat import (FFMatrix, FFVector, _coerced_eq, _complexified, _cross, _cyclo_meet, _entries, _nf_base, _nf_ring, _over, _rel_base,
                         _ring_class, _sa, _scalar_parent, _shape, _sr_entry, _tower_over, _vec_base, _vector_pushout)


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


def _i_of(K):
    """The square root of -1 above the real axis in the number field K, by K's embedding; None where K has none.
    Found once for a field."""
    try:
        return K._own_i
    except AttributeError:
        i = K._own_i = _find_i(K)
        return i


def _find_i(K):
    import _sage_nf
    if _rel_base(K):
        i = _i_of(K.base_field())
        return None if i is None else K(i)
    if not _sage_nf._nf_embedded(K):
        return None
    n = _sage_nf._cyclo_order(K)
    if n is not None:
        return None if n % 4 else K.gen() ** (n // 4)
    if K.degree() == 2:
        p, q, D = _sage_nf._more()._quadratic_parts(K.gen())
        if D >= 0 or not _sa().QQ(-D).is_square():
            return None
        return (K.gen() - p) / (q * _sa().QQ(-D).sqrt())
    if K.degree() % 2 or _sage_nf._more()._nf_real(K):
        return None
    # (with i in K, every residue degree at a prime 3 mod 4 is even: a factor of odd degree modulo one, where the
    # polynomial stays squarefree, shows that K has no i, without factoring over K)
    for p in (3, 7, 11, 19, 23, 31, 43, 47, 59, 67, 71, 79, 83, 103, 107, 127):
        if K._f[-1] % p:
            fs = list(_sa().PolynomialRing(_sa().GF(p), "y")([int(c) for c in K._f]).factor())
            if all(e == 1 for _, e in fs) and any(g.degree() % 2 for g, _ in fs):
                return None
    roots = _sa().PolynomialRing(K, "y")([1, 0, 1]).roots(multiplicities=False)
    if not roots:
        return None
    # (i or -i: a double tells the two apart)
    try:
        g = complex(str(K._emb).replace("?", "").replace(" ", "").replace("*I", "j"))
        z = sum(float(c) * g ** k for k, c in enumerate(roots[0].list()))
    except (ValueError, OverflowError):
        z = 0
    if abs(z * z + 1) > 0.01:
        raise NotImplementedError("the square root of -1 in %r is not available in sagebrush yet" % (K,))
    return roots[0] if z.imag > 0 else -roots[0]


def _i_scalar(K, o):
    """The scalar o beside a vector or matrix over the number field K. The built-in I is an element of its own field,
    Q(I): it is K's own square root of -1 where K has one, as in Sage, else the symbolic I (Sage has no product there)."""
    import _sage_nf
    if o is not _sa().I or not (_rel_base(K) or _sage_nf._nf_embedded(K)):
        return o
    i = _i_of(K)
    return _sa().SR(o) if i is None else i


def _nf_pushout(R, S):
    """Where two number fields R and S meet, as Sage: the one of two
    cyclotomic fields the other maps into (R when each does); a relative
    field, for its base fields at any depth and, over an absolute field, the
    cyclotomic fields inside that; None
    for fields of which neither holds the other, or without an embedding;
    NotImplementedError where one holds the other by their embeddings
    (QuadraticField(5) in CyclotomicField(5)): not modelled."""
    import _sage_nf
    for L, K in ((R, S), (S, R)):
        if _rel_base(L):
            if _tower_over(L, K):
                return L
            if _rel_base(K):
                if _tower_over(K, L):
                    return K
                return None
            B = L.base_field()
            if _rel_base(B):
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


def _symbolic(x):
    """x in SR when it is an element of a number field, AA or QQbar or a
    decimal (which stays one there: beside the integers of a matrix over SR
    0.1 was taken for its exact value), else x."""
    from _sage_matrix import _algebraic_element, _inexact_parent, _sr_entry as entry
    return entry(x) if _algebraic_element(x) or _inexact_parent(x) is not None else x


def _sr_matrix(M):
    """The matrix M over SR, its number field entries by their embedding."""
    import _sage_matrix
    return _sage_matrix.Matrix(_sa().SR, [[_sr_entry(x) for x in r] for r in M._rows], M.ncols())


def _matrix_ring(R, S, op):
    """The ring where matrices over R and S meet for op, as Sage; None where
    it has none.  A sum or difference needs one of two cyclotomic fields in
    the other; a product, a quotient, a solution and a stack are over the
    field of both.  A number field with an embedding meets a numerical field
    in it, or in its complex one."""
    if R is S or R == S:
        return R
    a, b = _ring_class(R), _ring_class(S)
    # (a ring _vector_pushout does not model holds ZZ and QQ)
    if a is None and b in ("ZZ", "QQ"):
        return R
    if b is None and a in ("ZZ", "QQ"):
        return S
    if a == b == "nf" and op not in ("+", "-"):
        import _sage_matrix
        K = _sage_matrix._entries_number_field([R.gen(), S.gen()])
        if K is not None:
            return K
    if a == b == "nf":
        import _sage_nf
        if _sage_nf._nf_embedded(R) and _sage_nf._nf_embedded(S) and _cyclo_meet(R, S) is None:
            # (QuadraticField(5) in CyclotomicField(5), by their embeddings)
            inside = _sage_nf._more()._nf_inside
            return S if inside(R, S) else R if inside(S, R) else None
    if {a, b} == {"nf", "num"}:
        import _sage_nf
        K, N = (R, S) if a == "nf" else (S, R)
        if not _sage_nf._nf_embedded(K):
            return None
        return N if _sage_nf._more()._nf_real(K) else _complexified(N)
    return _vector_pushout(R, S)


def _sqrt_in_cyclotomic(D, K):
    """sqrt(D), positive or i times a positive number, in the cyclotomic
    field K, for a rational D whose root is in K, by Gauss's sums: the sum of
    (a/p) zeta_p^a is sqrt(p) for p = 1 mod 4 and i sqrt(p) for p = 3 mod 4,
    and zeta_8 + 1/zeta_8 is sqrt(2).

    EXAMPLES::

        sage: from _sage_ffmat_nf import _sqrt_in_cyclotomic  # sagebrush only
        sage: [_sqrt_in_cyclotomic(QQ(d), CyclotomicField(n))^2 for d, n in [(5, 5), (-3, 3), (3/4, 12), (-10, 40), (21, 21)]]  # sagebrush only
        [5, -3, 3/4, -10, 21]
        sage: _sqrt_in_cyclotomic(QQ(5), CyclotomicField(5)), _sqrt_in_cyclotomic(QQ(-3), CyclotomicField(3))  # sagebrush only
        (-2*zeta5^3 - 2*zeta5^2 - 1, 2*zeta3 + 1)
    """
    import _sage_nf
    n, z = int(_sage_nf._cyclo_order(K)), K.gen()
    if n % 2:
        n, z = 2 * n, -z ** ((n + 1) // 2)  # (e^(2 pi i/(2 n)))
    D = _F(D)
    m, scale, primes = abs(D.numerator * D.denominator), _F(1, D.denominator), []
    for p in _sage_nf._prime_divisors(m):
        while m % (p * p) == 0:
            m //= p * p
            scale *= p
        if m % p == 0:
            primes.append(p)
    y, turns = K(1), 0  # (y = i^turns sqrt(m))
    for p in primes:
        if p == 2:
            w = z ** (n // 8)
            y = y * (w + w ** 7)
            continue
        w, g = z ** (n // p), K(0)
        for a in range(1, p):
            g = g + (w ** a if pow(a, (p - 1) // 2, p) == 1 else -(w ** a))
        y, turns = y * g, turns + (p % 4 == 3)
    turns = ((D < 0) - turns) % 4
    if turns % 2:
        y = y * z ** (n // 4)
    return y * _sa().QQ(scale) * (-1 if turns >= 2 else 1)


def _in_matrix_ring(P, x):
    """x in P, the ring _matrix_ring gives: an irrational element of a number
    field in a numerical field by its embedding."""
    if type(x).__name__ == "NumberFieldElement" and _ring_class(P) == "num":
        try:
            return P(x._rational_())
        except TypeError:
            from _sage_rpoly import image, _embedded
            return image(x, P) if _embedded(x._K) else P(_sa().SR(x))
    if type(x).__name__ == "NumberFieldElement" and x.parent() is not P and _ring_class(P) == "nf" and _cyclo_meet(P, x.parent()) is None:
        import _sage_nf
        q = _sage_nf._more()._quadratic_parts(x)
        if _sage_nf._cyclo_order(P) and q is not None:
            return P(_sa().QQ(q[0])) + _sqrt_in_cyclotomic(_F(q[2]), P) * _sa().QQ(q[1])
        return P(_sa().SR(x))
    return P(x)


def _matrices_meet(A, B, op):
    """The matrices A and B over the ring where they meet for op, as Sage:
    one over SR beside one over a number field with an embedding is one over
    SR, unless its own entries are in number fields (_nf_view).  Sage's
    TypeError where there is none."""
    if _nf_ring(A._base) or _nf_ring(B._base):
        A, B = _nf_view(A), _nf_view(B)
        if _loose(A) or _loose(B):
            import _sage_matrix as sm
            return tuple(M if isinstance(M, sm.Matrix) else sm._loose_matrix(M._rows, M.ncols()) for M in (A, B))
    P = _matrix_ring(A._base, B._base, op)
    if P is None:
        if op in ("+", "-", "*"):
            raise TypeError("unsupported operand parent(s) for %s: '%r' and '%r'" % (op, A.parent(), B.parent()))
        raise TypeError("no common canonical parent for objects with parents: '%r' and '%r'" % (A.parent(), B.parent()))
    if P is _sa().SR:
        return _sr_matrix(A), _sr_matrix(B)
    if P in (_sa().ZZ, _sa().QQ):
        return A, B
    return tuple(M if M._base is P else FFMatrix(P, [[_in_matrix_ring(P, x) for x in r] for r in M._rows], M.ncols()) for M in (A, B))


def _beside_scalar(A, o):
    """The matrix A over a number field, AA or QQbar in the ring where it
    meets the symbolic or numerical scalar o, as Sage; None for any other o,
    or where they do not meet."""
    sa = _sa()
    S = sa.RDF if type(o) is float else sa.CDF if type(o) is complex else _scalar_parent(o)
    import _sage_matrix as sm
    if sm._polynomial_scalar(o) and _nf_ring(A._base):
        return sm._loose_matrix(A._rows, A.ncols())
    if S is None or _ring_class(S) not in ("SR", "num"):
        return None
    P = _matrix_ring(A._base, S, "*")
    if P is None:
        return None
    return _sr_matrix(A) if P is sa.SR else FFMatrix(P, [[_in_matrix_ring(P, x) for x in r] for r in A._rows], A.ncols())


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
        if M._base is _sa().SR and _vector_pushout(B, M._base) is M._base:
            w, A = _over(M._base, [_symbolic(x) for x in v._e]), _sr_matrix(M)
            return w * A if left else A * w
    raise TypeError("unsupported operand parent(s) for *: '%s' and '%s'" % ((v.parent(), M.parent()) if left else (M.parent(), v.parent())))


def _complex_solve(A, b):
    """x with A x = b for a square matrix A over a complex numerical field C
    and b a matrix over C or a list of entries: numpy here solves real
    systems, so the real one of twice the size, [Re A, -Im A; Im A, Re A]
    times (Re x, Im x) = (Re b, Im b)."""
    C, n = A._base, A.ncols()
    N = C(1).real().parent()
    cols = [[C(x) for x in r] for r in (b._rows if isinstance(b, FFMatrix) else [[x] for x in b])]
    k = b.ncols() if isinstance(b, FFMatrix) else 1
    rows = [[x.real() for x in r] + [-x.imag() for x in r] for r in A._rows] + [[x.imag() for x in r] + [x.real() for x in r] for r in A._rows]
    rhs = [[x.real() for x in r] for r in cols] + [[x.imag() for x in r] for r in cols]
    X = FFMatrix(N, rows, 2 * n).solve_right(FFMatrix(N, rhs, k))._rows
    out = [[C(X[i][j], X[n + i][j]) for j in range(k)] for i in range(n)]
    return FFMatrix(C, out, k) if isinstance(b, FFMatrix) else FFVector(C, [r[0] for r in out])


def _polynomials(b, entries):
    """The ring of the polynomials (or fractions) among the entries of a
    vector or matrix b over SR like vector([t, 1]) or vector([1/t, 1/2]), of
    them and of rational numbers; else None."""
    import _sage_matrix as sm
    from _sage_frac import _FractionField
    sa = _sa()
    if b.base_ring() is not sa.SR:
        return None
    P = {sa.parent(x) for x in entries if not isinstance(x, (int, _F))}
    if not P or not all(sm._poly_base(p) for p in P):
        return None
    F = [p for p in P if isinstance(p, _FractionField)]
    T = [p for p in P if p not in F] or [F[0].ring()]
    if len(T) > 1 or len(F) > 1 or F and F[0].ring() is not T[0]:
        return None
    if T[0].base_ring() is sa.ZZ and any(isinstance(x, _F) and x.denominator != 1 for x in entries):
        # (vector([z, 1/2]) for z in ZZ['z'] is over QQ['z'])
        T = [sa.QQ[T[0].variable_name()]]
        F = F and [T[0].fraction_field()]
    return F[0] if F else T[0]


def _pivot_columns(F, rows, n):
    """Column operations on the matrix over the field F with these rows of
    length n that clear each row in turn, a later nonzero entry taking the
    pivot's place; the solutions _by_pivots reads from them are Sage's
    solutions in polynomials.  So the pivots are the last columns, as far as
    the zeros allow::

        sage: M = matrix(QQ, [[1, 1], [1, 1]]); z = QQ['z'].gen()
        sage: M.solve_right(vector([z, z])), M.solve_right(vector([z, z]), extend=False)
        ((z, 0), (0, z))
        sage: matrix(QQ, [[1, 0, 1, 2], [0, 1, 1, 0]]).solve_right(vector([z, 2*z]), extend=False)
        (0, 0, 2*z, -1/2*z)

    The result has for each row None or its pivot: the column from that row
    on, last row first, and the nonzero entries by index of the vector that
    the matrix takes to that column.  Over QQ both are integers, without a
    common factor."""
    whole = F is _sa().QQ
    live = []
    for j in range(n):
        A = [F(r[j]) for r in reversed(rows)]
        d = 1
        if whole:
            A = [_F(x) for x in A]
            d = math.lcm(*(x.denominator for x in A))
            A = [x.numerator * (d // x.denominator) for x in A]
        live.append((A, {j: d if whole else F(1)}))
    out = []
    for _ in rows:
        pivot, rest = None, []
        # (a column that is zero so far waits for the pivot's place)
        for A, V in live:
            q = A.pop()
            if pivot is None:
                pivot = (q, A, V)
                continue
            p, B, W = pivot
            if not q:
                rest.append((A, V))
                continue
            if p:
                C = [p * y - q * x for x, y in zip(B, A)]
                U = {i: p * y for i, y in V.items()}
                for i, x in W.items():
                    U[i] = U[i] - q * x if i in U else -q * x
                U = {i: y for i, y in U.items() if y}
            else:
                C, U = B, W
            if whole:
                g = math.gcd(*C, *U.values())
                if g > 1:
                    C, U = [x // g for x in C], {i: y // g for i, y in U.items()}
                pivot = (q, A, V)
            else:
                pivot = (F(1), [y / q for y in A], {i: y / q for i, y in V.items()})
            rest.append((C, U))
        if pivot is not None and not pivot[0]:
            rest.insert(0, pivot[1:])
            pivot = None
        out.append(pivot and (pivot[1] + [pivot[0]], pivot[2]))
        live = rest
    return out


def _by_pivots(F, pivots, b):
    """The nonzero entries by index of the solution x of M x = b, a list over
    F, by _pivot_columns(F, M's rows, ...); ValueError if there is none."""
    b, x = [F(c) for c in reversed(b)], {}
    if F is _sa().QQ:
        b = [_F(c) for c in b]
    for pivot in pivots:
        c = b.pop()
        if not c:
            continue
        if pivot is None:
            raise ValueError("matrix equation has no solutions")
        A, V = pivot
        c = c / A[-1]
        b = [u - c * v for u, v in zip(b, A)]
        for i, v in V.items():
            x[i] = x[i] + c * v if i in x else c * v
    if hasattr(F, "one") and hasattr(F.one(), "_exactified"):
        # (over QQbar and AA rational entries print as rationals, as after _echelon)
        x = {i: c._exactified() for i, c in x.items()}
    return x


def _solve_inexact_side(M, b, S):
    """M.solve_right(b, extend=False) for a vector b of polynomials over S,
    where M or S is over a real or complex field: for one equation the last
    variable that occurs is used, as Sage does; for more (where Sage raises
    NotImplementedError) the solution over the fraction field, in polynomials
    if it is one.  None if S isn't a ring of polynomials in one variable, or
    has none in common with M.

    TESTS::

        sage: t = polygen(QQ, 't'); x = matrix(RR, [[2]]).solve_right(vector([t]), extend=False); x, x.base_ring()
        ((0.500000000000000*t), Univariate Polynomial Ring in t over Real Field with 53 bits of precision)
        sage: matrix(RR, [[0]]).solve_right(vector([t]), extend=False)
        Traceback (most recent call last):
        ...
        ValueError: matrix equation has no solutions
        sage: x = matrix(RR, [[1, 2], [3, 4]]).solve_right(vector([t, 1]), extend=False); x[0], x.base_ring()  # sagebrush only
        (-2.00000000000000*t + 1.00000000000000, Univariate Polynomial Ring in t over Real Field with 53 bits of precision)
    """
    import _sage_ffmat
    from _sage_frac import _FractionField
    if isinstance(S, _FractionField) or not hasattr(S, "variable_name") or len(b) != M.nrows():
        return None
    P = _sage_ffmat._meet_ring(M.base_ring(), S)
    if P is None:
        return None
    if M.nrows() == 1:
        row, c, x = [P.base_ring()(a) for a in M.rows()[0]], P(b[0]), [P(0)] * M.ncols()
        j = max((j for j, a in enumerate(row) if a), default=None)
        if j is not None:
            x[j] = c * (1 / row[j])
        elif c:
            raise ValueError("matrix equation has no solutions")
        return _sa().vector(P, x)
    x = M.solve_right(b)
    if all(getattr(c, "_den", 1) == 1 for c in x):
        return _sa().vector(P, [P(getattr(c, "_num", c)) for c in x])
    return x


def _solve_poly_side(M, b, check=True, extend=True):
    """M.solve_right(b, check) for a vector b of polynomials or fractions in
    one variable and exact numbers or residues, in the two cases that
    elimination over the fraction field doesn't cover: over AA or QQbar, and
    with extend=False, for a solution in polynomials.  None for all others.
    With b the sum of b_j*u^j over d, the solution is the sum of x_j*u^j over
    d for M*x_j = b_j; with extend=False and M and b over ZZ, each x_j is
    integral, the one on the first independent columns if that is.  The
    columns of a matrix b, with extend=False only, and the powers of u are
    solved together, and an x_j is 0 where b_j is.  With extend=False and
    polynomials on the right a system without a solution is a ValueError
    whatever check is, as in Sage.

    TESTS::

        sage: z = ZZ['z'].gen(); matrix(ZZ, [[1, 1]]).solve_right(vector([z]), extend=False)
        (z, 0)
        sage: matrix(ZZ, [[1, 2], [3, 4]]).solve_right(matrix([[z, 0], [3*z, 2]]), extend=False)
        [ z  2]
        [ 0 -1]
        sage: matrix(GF(7), [[0]]).solve_right(vector([7*z]), extend=False)
        (0)
        sage: matrix(QQ, [[1], [1]]).solve_right(vector([z, 2*z]), check=False, extend=False)
        Traceback (most recent call last):
        ...
        ValueError: matrix equation has no solutions
        sage: matrix(RR, [[2, 2]]).solve_right(vector([z]), extend=False)
        (0, 0.500000000000000*z)
        sage: w = RR['w'].gen(); matrix([[1, w]]).solve_right(vector([w]), extend=False)
        (w, 0)

        sage: R.<t> = QQ[]; matrix(AA, [[1, 2], [3, 1/3]]).solve_right(vector(R, [1, t]))
        (6/17*t - 1/17, -3/17*t + 9/17)
        sage: z = ZZ['z'].gen(); x = matrix(ZZ, [[2]]).solve_right(vector([2*z]), extend=False); x, x.base_ring()
        ((z), Univariate Polynomial Ring in z over Integer Ring)
        sage: matrix(ZZ, [[2]]).solve_right(vector([z]), extend=False)
        Traceback (most recent call last):
        ...
        ValueError: matrix equation has no solutions
        sage: x = matrix(GF(7), [[2, 0]]).solve_right(vector([z]), extend=False); x, x.base_ring()
        ((4*z, 0), Univariate Polynomial Ring in z over Finite Field of size 7)
    """
    import _sage_matrix as sm
    import _sage_ffmat
    from _sage_frac import _FractionField
    several = not extend and isinstance(b, sm.Matrix) and b.ncols() and b.nrows() == M.nrows()
    if not several and (not isinstance(b, sm.Vector) or isinstance(b, sm.SeriesVector)):
        return None
    sa, exact, closed = _sa(), ("ZZ", "QQ", "nf", "AA", "QQbar"), ("AA", "QQbar")
    columns = [list(c) for c in zip(*b.rows())] if several else [list(b)]
    R, S = M.base_ring(), _polynomials(b, [x for c in columns for x in c]) or b.base_ring()

    def beside(xs):
        # (the solutions of the columns, as a matrix if b is one)
        if not several or xs[0] is None:
            return xs[0]
        from _sage_matrix_poly import _in_ring
        return _in_ring(xs[0].base_ring(), sm._loose_matrix([list(r) for r in zip(*xs)], len(xs)))

    if not extend:
        exact = exact + ("mod",)
        if "num" in (_ring_class(R), _ring_class(getattr(S, "base_ring", lambda: None)())):
            if _ring_class(R) not in exact + ("num",):
                return None  # (a matrix of polynomials, or over SR)
            return beside([_solve_inexact_side(M, sa.vector(S, c), S) for c in columns])
    if _ring_class(R) not in exact or not (sm._poly_base(S) or _sage_ffmat._poly_ring(S)):
        return None
    T = S.ring() if isinstance(S, _FractionField) else S
    C = T.base_ring()
    whole = not extend and T is S
    if _ring_class(C) not in exact or not hasattr(T, "variable_name") or not (whole or _ring_class(R) in closed or _ring_class(C) in closed):
        return None
    if len(columns[0]) != M.nrows():
        raise ValueError("number of rows of self must equal degree of right-hand side")
    dens, parts, at = [], [], []
    for k, nums in enumerate(columns):
        d = T(1)
        if T is not S:
            nums = [S(x) for x in nums]
            for x in nums:
                d = d.lcm(x.denominator())
            nums = [(x * d).numerator() for x in nums]
        dens.append(d)
        # (the b_j that aren't 0, each at its column and power)
        by = {}
        for i, x in enumerate(nums):
            for j, c in enumerate(T(x).list()):
                if c:
                    by.setdefault(j, {})[i] = c
        for j in sorted(by):
            parts.append([by[j].get(i, 0) for i in range(M.nrows())])
            at.append((k, j))
    if whole and not (R is sa.ZZ and C is sa.ZZ):
        from _sage_ffmat_more import _solve_ring
        try:
            P = _solve_ring(R, C)
        except TypeError:
            return None  # (the caller's refusal names the rings of polynomials)
        if not P.is_field():
            return None
        pivots = _pivot_columns(P, [list(r) for r in M.rows()], M.ncols())
        xs = [_by_pivots(P, pivots, p) for p in parts]
    else:
        def side(ps):
            return sa.matrix(C, M.nrows(), len(ps), [p[i] for i in range(M.nrows()) for p in ps])

        B = side(parts or [[0] * M.nrows()])
        if whole:
            P, X = sa.ZZ, M.change_ring(sa.QQ).solve_right(B.change_ring(sa.QQ)).columns()
            bad = {k for (k, _), x in zip(at, X) if any(c.denominator() != 1 for c in x)}
            again = [t for t, (k, _) in enumerate(at) if k in bad]
            if again:
                Y = M.solve_right(side([parts[t] for t in again]), extend=False).columns()
                for t, y in zip(again, Y):
                    X[t] = y
        else:
            X = M.solve_right(B, check)
            P, X = X.base_ring(), X.columns()
        xs = [{i: P(c) for i, c in enumerate(x) if c} for x in X[:len(parts)]]
    A = P[T.variable_name()]
    out = [[[] for _ in range(M.ncols())] for _ in columns]
    for (k, j), x in zip(at, xs):
        for i, c in x.items():
            f = out[k][i]
            f.extend([0] * (j - len(f)))
            f.append(c)
    out = [[A(f) for f in x] for x in out]
    if whole:
        return beside([sa.vector(A, x) for x in out])
    P = A.fraction_field()
    return beside([sa.vector(P, [P(f) / P(A(d.list())) for f in x]) for x, d in zip(out, dens)])


def _solve_right(M, v, check=True):
    """x with M x = v, for a matrix M over ZZ, QQ or SR and an FFVector v,
    over the ring where they meet."""
    if isinstance(v, FFMatrix):
        if v.nrows() != M.nrows():
            raise ValueError("number of rows of self must equal number of rows of right-hand side")
        M, v = _matrices_meet(M, v, "solve")
        return M.solve_right(v, check)
    M = _nf_view(M)
    if isinstance(M, FFMatrix):
        return M.solve_right(v, check)
    P = _vector_pushout(M._base, v._base)
    if P is None:
        raise TypeError("no common canonical parent for objects with parents: '%r' and '%r'" % (M.parent(), v.parent()))
    if P is _sa().SR:
        return _sr_matrix(M).solve_right(_over(P, [_symbolic(x) for x in v._e]), check)
    return FFMatrix(P, M._rows, M.ncols()).solve_right(v, check)


def _unequal(pairs, eq):
    """False when one of pairs (u, v) is unequal by eq; True when all are
    equal; otherwise the refusal of the first pair eq cannot decide."""
    undecided = None
    for u, v in pairs:
        try:
            if not eq(u, v):
                return False
        except NotImplementedError as e:
            undecided = undecided or e
    if undecided is not None:
        raise undecided
    return True


def _nf_num_eq(R, S):
    """The equality of an element of the number field and one of the
    numerical field among R and S, for _unequal: exact for a rational
    element; by its embedding when they are apart; else undecided (the
    rounding of the embedding is not modelled)."""
    import _sage_nf
    K, N = (R, S) if _nf_ring(R) else (S, R)

    def eq(u, v):
        x, y = (u, v) if K is R else (v, u)
        try:
            return bool(N(x._rational_()) == N(y))
        except TypeError:
            pass
        CC = _sa().CC
        a, b = complex(CC(_sa().SR(x))), complex(CC(y))
        if abs(a - b) > 1e-6 * (1 + abs(a)):
            return False
        raise NotImplementedError("vectors over %r and %r are not available together in sagebrush yet" % (R, S))
    return eq if _nf_base(K) and _sage_nf._nf_embedded(K) else None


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
    if "num" in (_ring_class(R), _ring_class(S)):
        eq = _nf_num_eq(R, S)
        return None if eq is None else _unequal(zip(_entries(rows), _entries(other)), eq)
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
