"""Matrices over polynomial rings, from lib/_sage_ffmat.py: over GF(p)[x],
QQ[x, y, ...] and their fraction fields the echelon forms, solving, random
entries and the sparse rows; and == between different rings of polynomials.
They load on first use, so that a session with
matrices over finite fields only does not hold them."""
import itertools
import math
import random as _random
import sys as _sys
from fractions import Fraction as _F

import _sage_ff as _ff
from _sage_ffmat import (FFMatrix, FFVector, _admit_size, _admitted_rows, _by_inverse, _characteristic, _common_field, _echelon, _entries, _entries_meet,
                         _fraction_entry, _has_variables, _poly_base, _poly_fraction, _qq_mpoly, _reciprocal, _rhs_entries, _ring_class, _rows_ring, _sa,
                         _vec_base, _vector_pushout, _wider)


def _ff_poly_work(work):
    from _sage_ffsub import WORK
    if work > WORK:
        raise NotImplementedError("polynomial matrix operation exceeds the ff.work budget")


def _check_poly_rhs(A, b):
    """Validate dimensions before checking the original right-hand side parent."""
    from _sage_matrix import Matrix
    if _vec_base(b) is not None:
        if len(b) != A.nrows():
            raise ValueError("number of rows of self must equal degree of right-hand side")
    elif isinstance(b, (Matrix, FFMatrix)):
        if b.nrows() != A.nrows():
            raise ValueError("number of rows of self must equal number of rows of right-hand side")
    else:
        raise TypeError("the second argument must be a vector or a matrix")
    R, B = A._base, b.base_ring()
    if _poly_fraction(R) and B is _sa().QQ:
        return
    if _common_field(R, B) is None:
        raise TypeError("no common canonical parent for objects with parents: '%s' and '%s'" % (R, B))


def _poly_solve_right(A, b, check=True):
    """Solve all right-hand sides together in GF(p)(x), including free columns."""
    m, n = A.dimensions()
    R = A._base
    F = R.fraction_field()
    vector_rhs = _vec_base(b) is not None
    k = 1 if vector_rhs else b.ncols()

    _admit_size(F, m, n + k, 2)
    _admit_size(F, n, k)
    _ff_poly_work(m * (n + k))  # Include the degree scan even with no unknowns.
    rhs = [[v] for v in _rhs_entries(b, m, "rows")] if vector_rhs else b._rows
    # Reduced entries are ratios of minors. Bound their degrees before
    # making the augmented matrix, including the extra column of a minor.
    d = max((int(x.degree()) for rows in (A._rows, rhs) for row in rows
             for x in row if isinstance(x, _ff.Polynomial_ff)), default=0)
    width = 1 + (min(m, n) + 1) * max(0, d)
    # With no rows there are no denominators, regardless of RHS width.
    if m and b.base_ring() == F:
        # Clearing each RHS column's denominators adds at most the sum
        # of their degrees and the largest numerator degree.
        width += max((sum(int(row[j].denominator().degree()) for row in rhs)
                      + max((max(0, int(row[j].numerator().degree())) for row in rhs), default=0)
                      for j in range(k)), default=0)
    _admit_size(R.base_ring(), m, n + k, 4 * width)
    _ff_poly_work(m * (n + k) * min(m, n) * width ** 2)
    aug = [[F(x) for x in itertools.chain(row, br)] for row, br in zip(A._rows, rhs)]
    rows, pivots, _ = _echelon(aug, F, n + k, lim=n)
    if any(any(row[n:]) for row in rows[len(pivots):]):
        if not check:
            raise NotImplementedError("solve_right(check=False) of a system over %r without a solution is not available in sagebrush yet" % (R,))
        raise ValueError("matrix equation has no solutions")
    zero = F.zero()
    out = [[zero] * k for _ in range(n)]
    for i, j in enumerate(pivots):
        out[j] = rows[i][n:]
    if vector_rhs:
        return FFVector(F, [row[0] for row in out])
    return FFMatrix(F, out, k)


def _mpoly_ring(*lines):
    """The ring K[x, y, ...], K an exact field or ZZ, whose elements, fractions and coefficients the entries of the
    lines are; None when there is none, or no polynomial."""
    mp = _sys.modules.get("_sage_mpoly")
    R, rest = None, []
    for row in itertools.chain(*lines):
        for x in row:
            if isinstance(x, (mp.MPolynomial, mp.MFraction)):
                S = x._ring if isinstance(x, mp.MPolynomial) else x._num._ring
                if R is None:
                    R = S
                elif S is not R:
                    return None
            else:
                rest.append(x)
    B = R and R.base_ring()
    if not R or B is not _sa().ZZ and (not B.is_field() or not getattr(B, "is_exact", lambda: True)()):
        return None
    for x in rest:
        if not (isinstance(x, int) or isinstance(x, _F) and not B.characteristic() or getattr(x, "parent", lambda: None)() is B):
            return None
    return R


def _mpoly_lines(M):
    """_mpoly_ring of a matrix: the one it is over, or that of the entries of one over SR."""
    if isinstance(M, FFMatrix):
        return M._base if _qq_mpoly(M._base) else None
    return _mpoly_ring(M._rows)


def _mpoly_out(M, F, rows, ncols):
    """A result over the fraction field F: a matrix over it for one over QQ[x, y, ...], else as M is kept, the
    polynomials among the entries as such."""
    if isinstance(M, FFMatrix) or not rows or not ncols:
        return FFMatrix(F, rows, ncols)
    return _sa().matrix([[x._num if x._den.is_one() else x for x in row] for row in rows])


def _mpoly_reduce(rows, ncols, R):
    """(F, reduced row echelon form, pivots) of the rows over R's fraction field F."""
    F = R.fraction_field()
    rows = [[F(x) for x in row] for row in rows]
    _mpoly_admit([[y for x in row for y in (x._num, x._den)] for row in rows], len(rows), ncols, R, True)
    if not rows:
        return F, [], []
    return (F,) + tuple(_echelon(rows, F, ncols)[:2])


def _mpoly_inverse(M, R):
    n = M.nrows()
    F, rows, pivots = _mpoly_reduce([list(row) + [int(i == j) for j in range(n)] for i, row in enumerate(M._rows)], 2 * n, R)
    if list(pivots) != list(range(n)):
        raise ZeroDivisionError("input matrix must be nonsingular")
    return _mpoly_out(M, F, [row[n:] for row in rows], n)


def _mpoly_solve(M, b, check=True):
    """The X with M X = b over the fraction field, the free variables zero; None when the entries of M and b
    have no ring of polynomials in common."""
    m, n = M.dimensions()
    vector = _vec_base(b) is not None or type(b).__name__ == "Vector"
    if len(b) != m if vector else b.nrows() != m:
        raise ValueError("number of rows of self must equal %s" % (
            "degree of right-hand side" if vector else "number of rows of right-hand side"))
    rhs = [[x] for x in b] if vector else b._rows
    k = 1 if vector else b.ncols()
    A, R = M._rows, _mpoly_ring(M._rows, rhs)
    if R is None or isinstance(M, FFMatrix) and R is not M._base:
        # (polynomials of two rings, as over QQ[x, y] and ZZ[x, y]: over the one where these meet)
        S, T = _entries_meet(A), _entries_meet(rhs)
        met = (_has_variables(S) or _has_variables(T)) and S != T and _meeting(S, T)
        if not met or met[0] is None or met[0] is _sa().SR:
            return None
        A, rhs = ([[g(x) for x in r] for r in rows] for g, rows in zip(met[1:], (A, rhs)))
        R = _mpoly_ring(A, rhs)
        if R is None or isinstance(M, FFMatrix) and R is not M._base:
            return None
    F, rows, pivots = _mpoly_reduce([list(row) + list(br) for row, br in zip(A, rhs)], n + k, R)
    if any(p >= n for p in pivots):
        if not check:
            raise NotImplementedError("solve_right(check=False) of a system over %r without a solution is not available in sagebrush yet" % (R,))
        raise ValueError("matrix equation has no solutions")
    out = [[F.zero()] * k for _ in range(n)]
    for i, j in enumerate(pivots):
        out[j] = rows[i][n:]
    if not vector:
        return _mpoly_out(M, F, out, k)
    if isinstance(M, FFMatrix):
        return FFVector(F, [row[0] for row in out])
    return _sa().vector([x._num if x._den.is_one() else x for row in out for x in row])


def _univariate(M, name, b=None, check=True):
    """M.rank(), .pivots(), .inverse(), .rref(), .echelon_form() or .solve_right(b) for a matrix kept over SR
    whose entries (and b's) are polynomials or fractions over QQ[x] or ZZ[x]: computed in the fractions of
    QQ[x] as a ring in one of several variables, whose entries stay in lowest terms, where the symbolic
    elimination leaves zeros written out and takes minutes.  None for other entries, and for the echelon form of
    polynomials alone, which is not the reduced one.

    EXAMPLES::

        sage: x = QQ['x'].gen(); M = matrix([[1/x, 1/(x + 1)], [1, x/(x + 1)]]); M.rref()
        [        1 x/(x + 1)]
        [        0         0]
        sage: A = matrix([[1/x, 1], [x, 1/(x - 1)]]); A * A.solve_right(vector([1, x])) == vector([1, x])
        True
    """
    sa = _sa()
    from _sage_frac import FractionFieldElement
    from _sage_poly import Polynomial
    m, n = M.dimensions()
    vector = b is not None and (_vec_base(b) is not None or type(b).__name__ == "Vector")
    if b is not None and not vector and not hasattr(b, "_rows"):
        return None
    rhs = [] if b is None else [[x] for x in b] if vector else b._rows
    if not m or not n or b is not None and (len(rhs) != m or not rhs[0]):
        return None
    names, integral, fractions = set(), True, False
    for x in itertools.chain(*M._rows, *rhs):
        if type(x) is FractionFieldElement:
            fractions, p = True, x.numerator()
        else:
            p = x
        if type(p) is Polynomial:
            B = p.base_ring()
            if B is not sa.QQ and B is not sa.ZZ:
                return None
            names.add(p.variable_name())
            integral = integral and B is sa.ZZ
        elif isinstance(x, (int, _F)):
            integral = integral and _F(x).denominator == 1
        else:
            return None
    if len(names) != 1 or name == "echelon_form" and not fractions:
        return None
    var, = names
    P = sa.PolynomialRing(sa.QQ, 1, var)
    F, Q = P.fraction_field(), sa.PolynomialRing(sa.ZZ if integral else sa.QQ, var)

    def polynomial(p):
        return P({(i,): c for i, c in enumerate(p.list()) if c}) if type(p) is Polynomial else P(p)

    def into(x):
        return F(polynomial(x.numerator())) / F(polynomial(x.denominator())) if type(x) is FractionFieldElement else F(polynomial(x))

    def back(x):
        u, v = ({e[0]: c for e, c in p.dict().items()} for p in (x._num, x._den))
        k = math.lcm(*(int(c.denominator()) for c in itertools.chain(u.values(), v.values()))) if integral else 1
        u, v = (Q([k * d.get(i, 0) for i in range(max(d, default=-1) + 1)]) for d in (u, v))
        return u if v == 1 else u / v
    A = FFMatrix(F, [[into(x) for x in r] for r in M._rows], n)
    if b is not None:
        X = A.solve_right(FFMatrix(F, [[into(x) for x in r] for r in rhs], len(rhs[0])), check)
    else:
        X = getattr(A, name)()
        if name in ("rank", "pivots"):
            return X
    rows = [[back(x) for x in r] for r in X._rows]
    if vector:
        return sa.vector([r[0] for r in rows])
    X = sa.matrix(rows)
    if name in ("rref", "echelon_form"):
        X._subdiv = M._subdiv
        X.set_immutable()
    return X


def _constant_solve(M, b, check=True):
    """The X with M X = b, the free variables zero, for M over a number field K and b with polynomials over another
    ring: M is brought to echelon form in K, and the result applied to b.  None when b's ring and K don't meet in a
    ring of polynomials.

    EXAMPLES::

        sage: K.<i> = QuadraticField(-1); X, Y = QQ['x,y'].gens()
        sage: matrix([[i, 1], [1, 2]]).solve_right(vector([X, 5*Y]))
        ((-4/5*i - 2/5)*x + (2*i + 1)*y, (2/5*i + 1/5)*x + (-i + 2)*y)
        sage: matrix([[i], [1]]).solve_right(vector([X, Y]))
        Traceback (most recent call last):
        ...
        ValueError: matrix equation has no solutions
    """
    m, n = M.dimensions()
    vector = not hasattr(b, "_rows")
    rhs = [[x] for x in b] if vector else b._rows
    if len(rhs) != m:
        raise ValueError("number of rows of self must equal %s" % (
            "degree of right-hand side" if vector else "number of rows of right-hand side"))
    if not m or not n or not rhs[0]:
        return None
    from _sage_matrix import _ring_of_entries
    from types import SimpleNamespace
    K, S = M._base, _ring_of_entries(SimpleNamespace(_rows=rhs), True)
    met = _meeting(K, S) if S else (None,) * 3
    if met is False:
        raise TypeError("no common canonical parent for objects with parents: '%s' and '%s'" % (K, S))
    P, f, g = met
    if P is _sa().SR:
        return None
    if P is None:
        # (polynomials over K among them, or a ring that isn't recorded: the entries as they are)
        P = f = g = lambda x: x
    rhs = [[g(x) for x in r] for r in rhs]
    E = FFMatrix(K, [list(r) + [K(int(i == j)) for j in range(m)] for i, r in enumerate(M._rows)], n + m).rref()
    X, zero = [[P(0)] * len(rhs[0]) for _ in range(n)], P(0)
    for r in E._rows:
        t = [(f(c), y) for c, y in zip(r[n:], rhs) if c]
        y = [sum((c * z[j] for c, z in t), zero) for j in range(len(rhs[0]))]
        p = next((j for j in range(n) if r[j]), None)
        if p is not None:
            X[p] = y
        elif any(y):
            if not check:
                raise NotImplementedError("solve_right(check=False) of a system over %r without a solution is not available in sagebrush yet" % (K,))
            raise ValueError("matrix equation has no solutions")
    P = P if hasattr(P, "gens") else None
    return _held_vector(P, [r[0] for r in X]) if vector else _held(P, X, len(rhs[0]))


def _symbolic(z):
    """The matrix or vector z over SR."""
    from _sage_matrix import Matrix
    SR = _sa().SR
    if hasattr(z, "_rows"):
        return Matrix(SR, [[SR(x) for x in r] for r in z._rows], z.ncols())
    return _held_vector(SR, [SR(x) for x in z])


def _numeric_solve(M, b, check):
    """M x = b for M over QQ[x, y, ...] or its fractions and b over RR, CC, RDF, CDF, AA or QQbar: by the symbolic
    elimination, or over QQ for algebraic numbers that are rational.  None where the two don't meet.

    EXAMPLES::

        sage: X, Y = QQ['x,y'].gens(); M = matrix([[X, 1], [0, 1]])
        sage: M.solve_right(vector(AA, [2, 1])), M.solve_right(vector(QQ, [2, 1]))
        ((1/x, 1), (1/x, 1))
    """
    import _sage_qqbar as qb
    from _sage_matrix import _inexact_parent
    sa, B = _sa(), b.base_ring()
    if B in (qb.AA, qb.QQbar):
        rows = b._rows if hasattr(b, "_rows") else [list(b)]
        if not all(isinstance(x, (int, _F)) or x._is_rational() for r in rows for x in r):
            raise NotImplementedError("solving a system over %r and %r is not available in sagebrush yet" % (M.base_ring(), B))
        rows = [[sa.QQ(x) for x in r] for r in rows]
        return M.solve_right(sa.matrix(sa.QQ, len(rows), b.ncols(), [x for r in rows for x in r]) if hasattr(b, "_rows") else sa.vector(sa.QQ, rows[0]), check)
    if B is sa.SR or _inexact_parent(B(0)) is None:
        return None
    return _symbolic(M).solve_right(_symbolic(b), check)


def _solve_beside(M, b, check):
    """M x = b where one side is over RR, CC, RDF, CDF, AA or QQbar and the other over polynomials of characteristic 0
    (by the symbolic elimination), or M over fractions and b over another ring that meets theirs; None for the rest.

    EXAMPLES::

        sage: X, Y = QQ['x,y'].gens(); t = QQ['t'].gen()
        sage: matrix([[1, X/Y]]).solve_right(vector([ZZ['x,y'].gen(1)])), matrix(RDF, [[2]]).solve_right(matrix([[t]]))
        ((y, 0), [0.5*t])
    """
    from types import SimpleNamespace
    from _sage_matrix import _ring_of_entries
    R, S = M._base, b.base_ring()
    if S is _sa().SR:
        S = _ring_of_entries(b if hasattr(b, "_rows") else SimpleNamespace(_rows=[list(b)]), True) or S
    if _ring_class(R) in ("num", "AA", "QQbar"):
        if not _of_variables(b) or _characteristic(S) or _ring_class(R) != "num" and not all(x._is_rational() for r in M._rows for x in r):
            return None
        return _symbolic(M).solve_right(_symbolic(b), check)
    if not _poly_fraction(R) or S is _sa().SR or S is b.base_ring() and _common_field(R, S) is not None or _ring_class(S) in ("num", "AA", "QQbar"):
        return None
    met = _meeting(R, S)
    P = met and met is not NotImplemented and met[0]
    if not P or P is _sa().SR or not _is_fraction_ring(P):
        return None
    A = _over_polynomials(P, M._rows, M.ncols())
    if hasattr(b, "_rows"):
        B = _over_polynomials(P, b._rows, b.ncols())
    else:
        B = [P(x) for x in b]
        B = FFVector(P, B) if isinstance(A, FFMatrix) else _held_vector(P, B)
    return A.solve_right(B, check)


def _solve_over_fractions(M, b, check):
    """M x = b for M over QQ or ZZ and b over K[X] or QQ[X], or over K[X, Y, ...], K a number field, or fractions of
    these: over the field of fractions, which is also the solution's; None for any other b.

    EXAMPLES::

        sage: K = QuadraticField(2, 'a'); X, Y = K['X,Y'].gens(); M = matrix(QQ, [[1, 2], [3, 4]])
        sage: S = M.solve_right(matrix([[X, 2], [0, Y]])); S.list(), S.base_ring() == K['X,Y'].fraction_field(), S.is_invertible()
        ([-2*X, Y - 4, 3/2*X, -1/2*Y + 3], True, True)
        sage: M.solve_right(vector([X, Y])), M.solve_right(vector([QQ['t'].gen(), 1])).base_ring()
        ((-2*X + Y, 3/2*X - 1/2*Y), Fraction Field of Univariate Polynomial Ring in t over Rational Field)
    """
    sa = _sa()
    if M._base is not sa.ZZ and M._base is not sa.QQ:
        return None
    matrices = hasattr(b, "_rows")
    rows = b._rows if matrices else [[x] for x in b]
    P = None
    for Q in itertools.chain([b.base_ring()], (getattr(x, "parent", int)() for r in rows for x in r if not isinstance(x, (int, _F)))):
        Q = Q.ring() if type(Q).__name__ == "_FractionField" else Q
        if _has_variables(Q) and (_ring_class(Q.base_ring()) == "nf" or Q.base_ring() is sa.QQ and Q.ngens() == 1):
            P = Q
            break
    if P is None:
        return None
    if len(rows) != M.nrows():
        raise ValueError("number of rows of self must equal %s" % (
            "number of rows of right-hand side" if matrices else "degree of right-hand side"))
    P = P.fraction_field()
    try:
        rows = [[P(x) for x in r] for r in rows]
    except (TypeError, ValueError):
        return None  # (entries of rings that don't meet)
    # (by a square invertible part C of M, in its pivot columns and its first independent rows: C^-1 is rational)
    m, n, width = M.nrows(), M.ncols(), b.ncols() if matrices else 1

    def times(row, columns):
        return [sum((columns[k][t] * c for k, c in enumerate(row) if c), P(0)) for t in range(width)]
    A = sa.matrix(sa.QQ, m, n, [x for r in M._rows for x in r])
    cols, keep = A.pivots(), A.transpose().pivots()
    X = [[P(0)] * width for _ in range(n)]
    if cols:
        for c, r in zip(cols, sa.matrix(sa.QQ, [[A[i, k] for k in cols] for i in keep]).inverse()._rows):
            X[c] = times(r, [rows[i] for i in keep])
    if check and any(times(A._rows[i], X) != rows[i] for i in range(m) if i not in keep):
        raise ValueError("matrix equation has no solutions")
    if matrices:
        return sa.matrix(P, n, width, [P(x) for r in X for x in r])
    return _held_vector(P, [P(r[0]) for r in X])


def _of_variables(b):
    """Whether the matrix or vector b is over polynomials, or fractions of them, or has such an entry; elements of a
    number field are numbers.

    TESTS::

        sage: K = QuadraticField(2, 'a'); matrix(QQbar, [[2, 1], [1, 3]]).solve_right(vector(K, [K.gen(), 1])).base_ring()
        Algebraic Field
    """
    return _has_variables(b.base_ring()) or any(
        _has_variables(getattr(x, "parent", int)()) for r in (b._rows if hasattr(b, "_rows") else [b]) for x in r)


def _refuse_unrelated(M, b):
    """Sage's TypeError when the polynomials in M and in the right side b are of rings that don't meet (QQ[z] and
    QQ[x, y]): the symbolic elimination joined them."""
    from _sage_matrix import _ring_of_entries
    from types import SimpleNamespace
    S = _ring_of_entries(b if hasattr(b, "_rows") else SimpleNamespace(_rows=[list(b)]), True)
    R = S and _ring_of_entries(M, True)
    if R and R != S and _meeting(R, S) is False:
        raise TypeError("no common canonical parent for objects with parents: '%s' and '%s'" % (R, S))


def _solve_in_ring(M, b, check=True, P=None):
    """The X with M X = b and entries in the ring of polynomials where M and b meet (extend=False).  In one
    variable over a field by Euclid's algorithm on the columns; over another ring the solution over the fraction
    field when it is in the ring, and a refusal when there may be another one that is.

    EXAMPLES::

        sage: x = GF(5)['x'].gen(); matrix([[x, 1]]).solve_right(vector([1]), extend=False)
        (0, 1)
        sage: matrix([[x]]).solve_right(vector([1]), extend=False)
        Traceback (most recent call last):
        ...
        ValueError: matrix equation has no solutions
        sage: X, Y = QQ['x,y'].gens(); matrix([[X]]).solve_right(vector([X*Y]), extend=False)
        (y)
    """
    sa = _sa()
    m, n = M.dimensions()
    vector = _vec_base(b) is not None or type(b).__name__ == "Vector"
    if len(b) != m if vector else b.nrows() != m:
        raise ValueError("number of rows of self must equal %s" % (
            "degree of right-hand side" if vector else "number of rows of right-hand side"))
    P = P or M.base_ring()
    S = b.base_ring()
    if S is sa.SR and not isinstance(b, (FFMatrix, FFVector)):
        from _sage_matrix import Matrix, _ring_of_entries
        S = _ring_of_entries(Matrix(S, [list(b)], len(b)) if vector else b) or S
    if S in (sa.AA, sa.QQbar):
        entries = list(b) if vector else [x for r in b._rows for x in r]
        if all(isinstance(x, (int, _F)) or x._is_rational() for x in entries):
            entries, S = [sa.QQ(x) for x in entries], sa.QQ
            b = sa.vector(S, entries) if vector else sa.matrix(S, b.nrows(), b.ncols(), entries)
    if _ring_class(S) == "num":
        raise NotImplementedError("solving a system over %r with extend=False is not available in sagebrush yet for a right side over %r" % (P, S))
    if S is not P:
        met = _meeting(P, S)
        if met is False:
            raise TypeError("no common canonical parent for objects with parents: '%s' and '%s'" % (P, S))
        P = met[0]
        if S is sa.SR:
            return M.solve_right(b, check)
        if P is sa.SR:
            return M.solve_right(_symbolic(b), check)
        if P is None:
            raise NotImplementedError("solving a system over %r and %r is not available in sagebrush yet" % (M.base_ring(), S))
    if not _poly_base(P) and not hasattr(P, "variable_name") or _is_fraction_ring(P):
        return M.solve_right(b, check)
    A = [[P(x) for x in r] for r in M._rows]
    B = [[P(x)] for x in b] if vector else [[P(x) for x in r] for r in b._rows]
    k = 1 if vector else b.ncols()
    if P.ngens() == 1 and P.base_ring().is_field():
        X = _euclid_solve(P, A, B, n, k)
    elif P.ngens() == 1 and P.base_ring() is sa.ZZ:
        # (a solution over ZZ[x] is one over QQ[x], where Euclid's algorithm finds one or shows there is none)
        Q = P.change_ring(sa.QQ)
        S = _euclid_solve(Q, [[Q(x) for x in r] for r in A], [[Q(x) for x in r] for r in B], n, k)
        X = [[_in_polynomials(P, x) for x in r] for r in S]
        if any(x is None for r in X for x in r):
            if M.rank() < n:
                raise NotImplementedError("solving a system over %r with extend=False is not available in sagebrush yet when it has several solutions" % (P,))
            raise ValueError("matrix equation has no solutions")
    else:
        S = M.solve_right(b, check)
        S = [[x] for x in S] if vector else [list(r) for r in S._rows]
        X = [[_in_polynomials(P, x) for x in r] for r in S]
        if any(x is None for r in X for x in r):
            if any(type(x).__name__ == "Expression" for r in S for x in r):
                # (not in lowest terms: it may be in the ring)
                raise NotImplementedError("solving a system over %r with extend=False is not available in sagebrush yet" % (P,))
            if M.rank() < n:
                raise NotImplementedError("solving a system over %r with extend=False is not available in sagebrush yet when it has several solutions" % (P,))
            raise ValueError("matrix equation has no solutions")
    if vector:
        return sa.vector(P, [r[0] for r in X])
    try:
        return sa.matrix(P, n, k, [x for r in X for x in r])
    except NotImplementedError:
        return sa.matrix(n, k, [x for r in X for x in r])


def _is_fraction_ring(P):
    return type(P).__name__ == "_FractionField" or _poly_fraction(P)


def _in_polynomials(P, x):
    """x as an element of P, or None for a fraction that isn't one."""
    try:
        return P(x)
    except (TypeError, ValueError, ArithmeticError):
        return None


def _euclid_solve(P, A, B, n, k):
    """X with A X = B over P = K[x]: column operations bring A to echelon form, and its rows give the unknowns
    one by one."""
    one, zero = P(1), P(0)
    cols = [[r[j] for r in A] + [one if i == j else zero for i in range(n)] for j in range(n)]  # (A over I)
    m, c, pivots, work = len(A), 0, [], 0
    for i in range(m):
        while c < n:
            live = [j for j in range(c, n) if cols[j][i]]
            if not live:
                break
            j = min(live, key=lambda j: cols[j][i].degree())
            cols[c], cols[j] = cols[j], cols[c]
            p = cols[c]
            if len(live) == 1:
                pivots.append((i, c))
                c += 1
                break
            for j in range(c + 1, n):
                if cols[j][i]:
                    q = cols[j][i] // p[i]
                    work += sum((int(x.degree()) + 2) * (int(q.degree()) + 1) for x in p if x)
                    _ff_poly_work(work)
                    cols[j] = [y - q * x if x else y for x, y in zip(p, cols[j])]
    out = []
    for t in range(k):
        r, x = [row[t] for row in B], [zero] * n
        for i, c in pivots:
            if r[i]:
                q, rest = r[i].quo_rem(cols[c][i])
                if rest:
                    break
                r = [u - q * v for u, v in zip(r, cols[c])]
                x = [u + q * v for u, v in zip(x, cols[c][m:])]
        if any(r):
            raise ValueError("matrix equation has no solutions")
        out.append(x)
    return [[x[i] for x in out] for i in range(n)]


def _substituted(entries, args, kwds):
    """The entries after subs(*args, **kwds) of each that has variables."""
    return [e.subs(*args, **kwds) if hasattr(e, "subs") else e for e in entries]


def _after_subs(R, entries):
    """The ring of a matrix or vector over R after a substitution: that of polynomials in several variables stays
    (R's, for fractions of them) while it has the values; else the values say."""
    P = R.ring() if type(R).__name__ == "_FractionField" else R
    if hasattr(P, "ngens") and P.ngens() > 1:
        for T in (P,) if P is R else (P, R):
            try:
                if all(e in T for e in entries):
                    return T
            except NotImplementedError:
                pass
        return None
    if not any(hasattr(e, "subs") for e in entries):
        return None if P is R or entries else R
    return None


def _mpoly_admit(rows, m, n, R, fraction):
    """Charge the elimination of m x n rows of polynomials; (work, terms, the check of a further step)."""
    import _limits
    from _sage_matrix import _check_allocation, _allocation_allowance
    _admit_size(R, m, n, 2)
    available = _limits.finalize()["poly.work"]

    def admit(work):
        if work > available:
            raise NotImplementedError("multivariate echelon form exceeds the poly.work budget")

    work = m * n * min(m, n)
    admit(work)
    terms = sum(len(x._d) for row in rows for x in row)
    term_bytes = 512 + 32 * R._n
    allowance = _allocation_allowance()
    _check_allocation("Multivariate echelon form", terms * term_bytes, allowance, "one matrix")
    if fraction:
        # The reduced entries are ratios of minors. Bound the number of
        # monomials of their total degree in the variables actually used.
        # (Fractions, given as numerators and denominators: over the rows'
        # common denominators.)
        dens = sum(max((int(x.degree()) for x in row[1::2]), default=0) for row in rows) if rows and len(rows[0]) == 2 * n else 0
        degree = min(m, n) * max((int(x.degree()) for row in rows for x in row), default=0) + n * dens
        active = {i for row in rows for x in row for e in x._d for i, a in enumerate(e) if a}
        width = 1
        for k in range(1, len(active) + 1):
            width = width * (degree + k) // k
            _check_allocation("Multivariate row reduction", 4 * m * n * width * term_bytes, allowance, "one matrix")
        admit(work * width ** 2 * R._n)
    return work, terms, admit, lambda t: _check_allocation("Multivariate row elimination", t * term_bytes, allowance, "one matrix")


def _mpoly_echelon(A, fraction=False, R=None):
    """Gauss-Jordan with unit pivots, or over the fraction field for rref."""
    R, B = R or A._base, None if R is None else R.base_ring()
    m, n = A.dimensions()
    rows = A._rows if B is None else [[R(x) for x in row] for row in A._rows]
    work, terms, admit, admit_terms = _mpoly_admit(rows, m, n, R, fraction)
    if fraction:
        return _fraction_rref(A)
    rows = [list(row) for row in rows]
    r = 0
    for c in range(n):
        if r == m:
            break
        p = next((i for i in range(r, m) if rows[i][c] and rows[i][c].is_constant()), None)
        if p is None:
            continue
        rows[r], rows[p] = rows[p], rows[r]
        pivot = rows[r]
        # Scale from the pivot on. A skipped nonunit column stays in
        # place, but participates in subsequent row additions.
        inv = _F(1) / _F(pivot[c].constant_coefficient()) if B is None else B(1) / B(pivot[c].constant_coefficient())
        pivot_terms = sum(len(x._d) for x in pivot)
        work += pivot_terms * R._n
        admit(work)
        pivot[c:] = [x * inv for x in pivot[c:]]
        for i, row in enumerate(rows):
            if i == r or not row[c]:
                continue
            f = row[c]
            products = len(f._d) * pivot_terms
            work += products * R._n
            admit(work)
            admit_terms(terms + products)
            rows[i] = [x - f * y for x, y in zip(row, pivot)]
            terms += sum(len(x._d) for x in rows[i]) - sum(len(x._d) for x in row)
        r += 1
    result = FFMatrix(R, rows, n) if B is None else _sa().matrix(rows)
    result._subdiv = A._subdiv
    result.set_immutable()
    return result


def _fraction_rref(A):
    F = A._base.fraction_field()
    rows = [[F(x) for x in row] for row in A._rows]
    if rows:
        rows, _, _ = _echelon(rows, F, A.ncols())
    result = FFMatrix(F, rows, A.ncols())
    result._subdiv = A._subdiv
    result.set_immutable()
    return result


def _mpoly_echelons(M, R, name):
    """M.rref(), .echelon_form(), .rank() or .pivots() for a matrix over SR with entries of R or its fractions."""
    if name == "echelon_form" and R.base_ring() is not _sa().ZZ and all(type(x).__name__ != "MFraction" for row in M._rows for x in row):
        return _mpoly_echelon(M, R=R)
    F, rows, pivots = _mpoly_reduce(M._rows, M.ncols(), R)
    if name in ("rank", "pivots"):
        return len(pivots) if name == "rank" else tuple(pivots)
    result = _mpoly_out(M, F, rows, M.ncols())
    result._subdiv = M._subdiv
    result.set_immutable()
    return result


def _poly_rref(A):
    """FFMatrix.rref over GF(p)[x] or QQ[x, y, ...]."""
    if _qq_mpoly(A._base):
        return _mpoly_echelon(A, fraction=True)
    m, n = A.dimensions()
    d = max((int(x.degree()) for row in A._rows for x in row), default=0)
    width = 1 + min(m, n) * max(0, d)
    _admit_size(A._base.base_ring(), m, n, 4 * width)
    _ff_poly_work(m * n * min(m, n) * width ** 2)
    return _fraction_rref(A)


def _poly_det(A):
    """The determinant over GF(p)[x] or QQ[x, y, ...]."""
    c = _poly_charpoly(A)
    return c[-1] if len(c) % 2 else -c[-1]


def _entries_charpoly(P, rows, var):
    """The characteristic polynomial, in var, of the square matrix with these rows over the ring P."""
    from types import SimpleNamespace
    A = SimpleNamespace(_base=P, _rows=[[P(x) for x in r] for r in rows], nrows=lambda: len(rows))
    c = _poly_charpoly(A)[::-1]
    try:
        return _sa().PolynomialRing(P, var)(c)
    except (TypeError, NotImplementedError):
        raise NotImplementedError("polynomials in %s over %r are not available in sagebrush yet" % (var, P)) from None


def _poly_charpoly(A):
    """The coefficients of the characteristic polynomial over GF(p)[x] or QQ[x, y, ...], the leading one first,
    without divisions (Samuelson and Berkowitz: the characteristic polynomials of the leading
    principal submatrices), its work counted by the terms multiplied."""
    import _limits
    R, n = A._base, A.nrows()
    mp = _qq_mpoly(R)
    available = _limits.finalize()["poly.work"] if mp else None
    zero, one, work = R(0), R(1), 0

    def terms(x):
        parts = (x.numerator(), x.denominator()) if type(R).__name__ == "_FractionField" else (x,)
        return sum(1 + max(0, int(p.degree())) for p in parts)

    def dot(u, v):
        nonlocal work
        s = zero
        for a, b in zip(u, v):
            if a and b:
                work += len(a._d) * len(b._d) * R._n if mp else terms(a) * terms(b)
                if not mp:
                    _ff_poly_work(work)
                elif work > available:
                    raise NotImplementedError("a multivariate determinant exceeds the poly.work budget")
                s = s + a * b
        return s
    rows = A._rows
    c = [one]  # (of the leading k x k submatrix, from the leading coefficient down)
    for k in range(n):
        row, col = rows[k][:k], [rows[i][k] for i in range(k)]
        q = [one, -rows[k][k]]
        for j in range(k):
            q.append(-dot(row, col))
            if j < k - 1:
                col = [dot(rows[i][:k], col) for i in range(k)]
        c = [dot([q[i - j] for j in range(max(0, i - k - 1), min(i, k) + 1)], c[max(0, i - k - 1):min(i, k) + 1]) for i in range(k + 2)]
    return c


def _random_poly_matrix(S, args, kwds):
    """FFMatrixSpace.random_element over GF(p)[x]."""
    degree = kwds.pop("degree", (-1, 2))
    density = kwds.pop("density", None)
    if isinstance(degree, (tuple, list)):
        if len(degree) != 2:
            raise ValueError("degree must be an integer or a pair of integers")
        low, high = degree
    else:
        low = high = degree
    if not isinstance(low, int) or not isinstance(high, int):
        raise TypeError("degree bounds must be integers")
    low, high = int(low), int(high)
    if high < -1 or low > high:
        raise ValueError("invalid polynomial degree range")
    if density is not None and high >= 0:
        low = max(0, low)
    if args or kwds:
        raise NotImplementedError("unsupported polynomial matrix randomization options")
    R, m, n = S._base, S._nrows, S._ncols
    _admit_size(R, m, n)
    _admit_size(R.base_ring(), m, n, high + 1)
    _ff_poly_work(m * n * max(1, high + 1))

    def entry():
        if density is not None and _random.random() >= density:
            return R.zero()
        if low < 0:
            return R.random_element(high)
        # Uniform coefficients conditional on a nonzero high part.
        K = R.base_ring()
        if low == high:
            top = [_random.randrange(1, int(K.order()))]
        else:
            top = [K.random_element() for _ in range(high - low + 1)]
            while not any(top):
                top = [K.random_element() for _ in range(high - low + 1)]
        return R([K.random_element() for _ in range(low)] + top)
    return FFMatrix(R, [[entry() for j in range(n)] for i in range(m)], n, S._sparse)


def _merged_names(a, b, ab, ba):
    """The variables of the ring where polynomials in the variables a and
    in b meet, None where they don't, as observed in Sage 10.10 (768
    pairs); ab and ba: whether a's coefficients go into b's, and b's into
    a's.  Variables that all occur in the larger ring meet there when the
    coefficients go the same way; else the two lists interleave in exactly
    one way (x, y and y, z do; x, y and x, z don't).

    EXAMPLES::

        sage: from _sage_ffmat_poly import _merged_names  # sagebrush only
        sage: _merged_names("yz", "xy", True, True), _merged_names("xy", "xz", True, True), _merged_names("xyz", "yx", True, False)  # sagebrush only
        (('x', 'y', 'z'), None, None)
    """
    if ba and set(b) <= set(a):
        return tuple(a)
    if ab and set(a) <= set(b):
        return tuple(b)
    if len(a) == 1 or len(b) == 1:
        return tuple(a) if set(b) <= set(a) else tuple(b) if set(a) <= set(b) else None
    out = []
    i = j = 0
    while i < len(a) or j < len(b):
        p, q = i, j
        while p < len(a) and a[p] not in b[j:]:
            p += 1
        while q < len(b) and b[q] not in a[i:]:
            q += 1
        if p > i and q > j or a[p:p + 1] != b[q:q + 1]:
            return None
        out += [*a[i:p], *b[j:q], *a[p:p + 1]]
        i, j = p + 1, q + 1
    return tuple(out)


class _Unknown:
    """The image of an irrational element of a number field in a field its
    embedding goes to: nonzero, and not compared with a number."""

    def __init__(self, *rings):
        self._rings = rings

    def __eq__(self, other):
        raise NotImplementedError("matrices over %r and %r are not available together in sagebrush yet" % self._rings)

    __mul__ = __rmul__ = __eq__


def _ring_parts(R):
    """(coefficient ring, variable names, whether fractions) of a polynomial
    ring or its fraction field; (R, (), False) of another ring."""
    if not _has_variables(R):
        return R, (), False
    f = type(R).__name__ == "_FractionField"
    P = R.ring() if f else R
    return P.base_ring(), tuple(map(str, P.gens())), f


def _poly_images(R, S):
    """How elements of R and S, one of them a ring of polynomials or of
    their fractions, compare in the ring where the two meet: (image of R's
    elements, image of S's, equality of images, that ring as (coefficients,
    variables, whether fractions)); None where they don't meet
    (Sage's x == y is then False).  An image is (numerator, denominator),
    each the dictionary of its terms over the common coefficient ring, so
    the ring itself, QQbar[x, y] say, needn't exist here.

    EXAMPLES::

        sage: x = GF(5)['x'].gen(); u = GF(5)['x,y'].gen(0); z = Frac(ZZ['x'])(ZZ['x'].gen())
        sage: matrix([[x, 1]]) == matrix([[u, 1]]), matrix([[1/z, 6]]) == matrix([[1/x, 1]]), matrix([[z, 1]]) == matrix([[QQ['x,y'].gen(1), 1]])
        (True, True, False)
        sage: matrix(GF(7), [[1]]) == matrix([[QQ['x'](1)]]), matrix([[QQ['x,y'].gen(1)]]) == matrix([[QQ['y,z'].gen(0)]])
        (False, True)
    """
    sa = _sa()
    (A, a, f), (B, b, g) = _ring_parts(R), _ring_parts(S)
    if sa.SR in (A, B):
        P, names = (B, b) if A is sa.SR else (A, a)
        if _ring_class(P) == "nf":
            return NotImplemented
        if _characteristic(P):
            # (Sage meets several variables over GF(p), not one, with SR,
            # where only the zeros are equal)
            return (bool, bool, lambda u, v: not u and not v, None) if len(names) > 1 else None

        def symbolic(x):
            return sa.SR(x.numerator()) / sa.SR(x.denominator()) if _fraction_entry(x) else sa.SR(x)
        return symbolic, symbolic, lambda u, v: bool(u == v), (sa.SR, (), False)
    # (a rational number is a fraction over ZZ, as the other ring's elements)
    rational = False
    if A is sa.QQ and not a and g and (B is sa.ZZ or _characteristic(B)):
        A, rational = sa.ZZ, True
    if B is sa.QQ and not b and f and (A is sa.ZZ or _characteristic(A)):
        B, rational = sa.ZZ, True
    if not _ring_class(A) or not _ring_class(B):
        return NotImplemented
    import _sage_qqbar as qb
    embedded = False
    try:
        C = _vector_pushout(A, B)
        if C is None and "nf" in (_ring_class(A), _ring_class(B)) and {_ring_class(A), _ring_class(B)} & {"AA", "QQbar", "num"} and getattr(B if _ring_class(B) == "nf" else A, "_cyclotomic_order", None):
            raise NotImplementedError
    except NotImplementedError:
        # (a number field with an embedding, which isn't modelled: its
        # rational numbers only)
        if _ring_class(A) == _ring_class(B) or sa.SR in (A, B):
            raise
        embedded = True
        C, K = (B, A) if _ring_class(A) == "nf" else (A, B)
        if C is qb.AA and getattr(K, "_cyclotomic_order", None):
            return None
    if A is qb.AA and not a and C != B or B is qb.AA and not b and C != A:
        return None  # (as observed; between AA[x] and QQ[x, y] Sage's
        # answer varies with what was asked before: here they meet)
    names = None if C is None else _merged_names(a, b, C == B, C == A) if a and b else a or b
    if names is None:
        return None
    if (f or g) and isinstance(C, _ff.IntegerModRing_) and not sa.is_prime(C._n):
        return None  # (no field of fractions)
    unit = {(0,) * len(names): C(1)}
    reduced = rational or _characteristic(C) and (A in (sa.ZZ, sa.QQ) or B in (sa.ZZ, sa.QQ))

    def terms(p):
        """{exponents in names: coefficient} of a polynomial or a constant."""
        if not getattr(p, "_ring", None) or not _has_variables(p._ring):
            return {(0,) * len(names): p}
        own = tuple(map(str, p._ring.gens()))
        at = [own.index(n) if n in own else None for n in names]
        if hasattr(p, "exponents") and len(own) > 1 or type(p).__name__ == "MPolynomial":
            return {tuple(0 if i is None else int(e[i]) for i in at): c for e, c in p.dict().items()}
        return {tuple(0 if i is None else e for i in at): c for e, c in enumerate(p.list()) if c}

    def image(x):
        if _fraction_entry(x):
            n, d = terms(x.numerator()), terms(x.denominator())
        else:
            n, d = terms(x), None
        if reduced and (d is not None or isinstance(next(iter(n.values()), None), _F)):
            # (to coprime integers first: 1/7*x/(x + 1/7) is x/(7*x + 1))
            d = d or {(0,) * len(names): 1}
            if all(isinstance(c, (int, _F)) for t in (n, d) for c in t.values()):
                q = [_F(c) for t in (n, d) for c in t.values()]
                m = _F(math.lcm(*[c.denominator for c in q]), math.gcd(*[c.numerator * (math.lcm(*[k.denominator for k in q]) // c.denominator) for c in q]) or 1)
                n, d = ({e: int(_F(c) * m) for e, c in t.items()} for t in (n, d))
        return tuple(unit if t is None else {e: c for e, c in ((e, coefficient(c)) for e, c in t.items()) if c} for t in (n, d))

    def coefficient(c):
        if embedded and _ring_class(c.parent() if hasattr(c, "parent") else sa.QQ) == "nf":
            if any(c.list()[1:]):
                return _Unknown(R, S)
            c = c.list()[0]
        return C(c)

    def times(p, q):
        if q is unit:
            return p
        out = {}
        for e, c in p.items():
            for k, d in q.items():
                k = tuple(map(int.__add__, e, k))
                out[k] = out[k] + c * d if k in out else c * d
        return {e: c for e, c in out.items() if c}

    def same(u, v):
        # (a denominator that is 0 in C: the element has no image)
        return bool(u[1] and v[1]) and times(u[0], v[1]) == times(v[0], u[1])
    return image, image, same, None if embedded else (C, names, f or g)


def _meeting(R, S):
    """(P, the map of R's elements into P, that of S's) for P the ring where
    Sage's coercion has R and S meet, one of them of polynomials or of their
    fractions; False where they don't meet.  P is None when it isn't
    available: fractions in some of its variables only (QQ[x, y] and
    Frac(QQ[x]) meet in Frac(QQ[x])[y]) or a field's embedding; the maps
    then go to the polynomials over P's coefficients in the ring's own
    variables, or are the identity.

    EXAMPLES::

        sage: from _sage_ffmat_poly import _meeting  # sagebrush only
        sage: w = GF(5)['x'].gen(); L = PolynomialRing(QQ, 'x,y', order='lex')
        sage: P, f, g = _meeting(ZZ['x'], GF(5)['x,y']); P, f(ZZ['x'].gen() + 7)  # sagebrush only
        (Multivariate Polynomial Ring in x, y over Finite Field of size 5, x + 2)
        sage: _meeting(L, ZZ['x'])[0] is L, _meeting(ZZ['x'], ZZ['z']), _meeting(QQ['x,y'], Frac(QQ['x']))[0]  # sagebrush only
        (True, False, None)
    """
    unknown = None, lambda x: x, lambda x: x
    try:
        found = _poly_images(R, S)
    except NotImplementedError:
        found = NotImplemented
    if found is None:
        return False
    if found is NotImplemented:
        SR = _sa().SR
        if SR in (R, S) and "_TowerRing" not in (type(R).__name__, type(S).__name__):
            return SR, SR, SR  # (polynomials over a number field, by its embedding)
        G, H = _ground(R), _ground(S)
        p, q = (0 if T is _sa().SR else _characteristic(T) for T in (G, H))
        if p != q and (math.gcd(p, q) < 2 or 0 in (p, q) and (G if q else H) is not _sa().ZZ):
            return False  # (GF(5)[x] and QQ[x][y])
        return unknown
    left, right, _, ring = found
    sa = _sa()
    if ring is None:
        return False if sa.SR in (R, S) else unknown
    C, names, fractions = ring
    if C is sa.SR:
        return C, left, right
    parts = [(T, *_ring_parts(T)) for T in (R, S)]
    if fractions and not any(g and set(own) == set(names) for _, _, own, g in parts):
        return None, *(_reducing(T, C) for T in (R, S))
    P = next((T for T, B, own, g in parts if B == C and own == names), None)
    if P is None:
        try:
            P = sa.PolynomialRing(C, names[0]) if len(names) == 1 else sa.PolynomialRing(C, names)
        except (NotImplementedError, TypeError):
            return unknown
    Q = P.ring() if type(P).__name__ == "_FractionField" else P
    try:
        P = (P if P is not Q else Q.fraction_field()) if fractions else Q
    except NotImplementedError:
        return unknown  # (over RDF: the entries' own operations)

    def polynomial(d):
        if len(names) > 1:
            return Q(d)
        c = [C(0)] * (1 + max((e for e, in d), default=0))
        for (e,), v in d.items():
            c[e] = v
        return Q(c)

    def into(image):
        def element(x):
            n, d = image(x)
            if fractions and not d:
                raise ZeroDivisionError("a denominator is zero in %r" % (P,))
            return P(polynomial(n), polynomial(d)) if fractions else polynomial(n)
        return element
    return P, into(left), into(right)


def _ground(R):
    """The ring at the bottom of a tower: QQ for QQ[x][y]."""
    while True:
        B = getattr(R, "base_ring", None)
        B = B() if callable(B) else None
        if B is None or B is R or B == R:
            return R
        R = B


def _reducing(R, C):
    """The map from the polynomials (or fractions) of R to those over C."""
    B, names, fraction = _ring_parts(R)
    if B == C or not names:
        return (lambda x: x) if B == C else C
    Q = _sa().PolynomialRing(C, names[0]) if len(names) == 1 else _sa().PolynomialRing(C, names)
    if fraction:
        Q = Q.fraction_field()
    return _meeting(R, Q)[1]


def _held(P, rows, n, sparse=False):
    """The matrix with the given rows of elements of P."""
    if _poly_base(P):
        return FFMatrix(P, rows, n, sparse)
    from _sage_matrix import Matrix
    return Matrix(_sa().SR, rows, n)


def _constants(rows, R):
    """The rows with their constant polynomials and fractions as elements of the coefficient ring, those over
    GF(p) and Z/n as integers for a ring R of characteristic 0 that takes them (QQ, ZZ and polynomials), as Sage
    converts them; other entries as they are.

    EXAMPLES::

        sage: X, Y = QQ['x,y'].gens(); matrix([[X - X, X/X + 1]]).change_ring(QQ)
        [0 2]
        sage: t = GF(2)['t'].gen(); matrix([[t/t, 0/t]]).change_ring(QQ)
        [1 0]
    """
    lifts = R in (_sa().ZZ, _sa().QQ) or _has_variables(R) and not _characteristic(R)

    def constant(x):
        P = getattr(x, "parent", int)()
        if type(P).__name__ == "_TowerRing":
            return 0 if not x else x if x.degree() > 0 else constant(x[0])
        if not _has_variables(P):
            return x
        if type(P).__name__ == "_FractionField":
            if x.denominator() != 1:
                n, d = constant(x.numerator()), constant(x.denominator())
                # (1/2 in Frac(ZZ[x]))
                return _sa().QQ(n) / d if isinstance(n, (int, _F)) and isinstance(d, (int, _F)) and not _characteristic(P) else x
            x = x.numerator()
        if isinstance(x, (int, _F)) or x and x.degree() > 0:
            return x
        c = x.constant_coefficient() if x else x.parent().base_ring()(0)
        if _characteristic(P):
            # (a constant over GF(p^k) has no representative: the polynomial as it is)
            return c.lift() if lifts and hasattr(c, "lift") else x if lifts else c
        if R in (_sa().ZZ, _sa().QQ) and type(c).__name__ == "NumberFieldElement" and c._is_rational():
            c = c._rational_()
        return int(c) if isinstance(c, _F) and c.denominator == 1 else c
    return [[constant(x) for x in r] for r in rows]


def _polynomial_matrix(R, args):
    """matrix(R, ...) for a ring R of polynomials or fractions that isn't a base of FFMatrix: the arguments after R
    as matrix takes them, their entries converted into R.

    EXAMPLES::

        sage: R.<x> = QQ[]; matrix(R, 2, 2, [1, 2, 3, x]), matrix(R, 2, 1), x*identity_matrix(R, 2)
        (
        [1 2]  [0]  [x 0]
        [3 x], [0], [0 x]
        )
        sage: matrix(R, 2, lambda i, j: x^i + j).det(), matrix(R, [[1/2, x]]).parent().base_ring()
        (-x + 1, Univariate Polynomial Ring in x over Rational Field)
        sage: matrix(ZZ['x'], [[1/2]])
        Traceback (most recent call last):
        ...
        TypeError: no conversion of this rational to integer
    """
    from _sage_matrix import _bounded_list, _is_matrix_row

    def scalar(x):
        # (polynomials are iterable and can be called)
        return getattr(x, "_sb_ring_element", False) or _has_variables(getattr(x, "parent", int)())
    if len(args) == 1 and hasattr(args[0], "change_ring") and hasattr(args[0], "nrows"):
        return args[0].change_ring(R)
    dims, data = args, 0
    if args and not (isinstance(args[-1], int) and len(args) < 3):
        dims, data = args[:-1], args[-1]
    if hasattr(data, "rows") or _vec_base(data) is not None or type(data).__name__ == "Vector":
        data = [list(r) for r in data.rows()] if hasattr(data, "rows") else [list(data)] if not dims else list(data)
    if len(dims) == 1 and (scalar(data) or callable(data) or not hasattr(data, "__iter__")):
        dims = dims * 2
    if scalar(data) or not callable(data) and not hasattr(data, "__iter__"):
        if len(dims) != 2:
            raise TypeError("the dimensions of the matrix must be specified")
        data = R(data)
        entry = lambda i, j: data if i == j else R(0)
        if data and dims[0] != dims[-1]:
            raise TypeError("nonzero scalar matrix must be square")
    elif isinstance(data, dict):
        dims = dims or (1 + max((int(i) for i, j in data), default=-1), 1 + max((int(j) for i, j in data), default=-1))
        values = {(int(i), int(j)): R(x) for (i, j), x in data.items()}
        entry = lambda i, j: values.get((i, j), R(0))
    elif callable(data):
        entry = lambda i, j: R(data(i, j))
    else:
        entry = None
    if entry is not None:
        m, n = _checked_shape(R, *dims)
        return _over_polynomials(R, [[entry(i, j) for j in range(n)] for i in range(m)], n)
    rows = _bounded_list(data, what="rows")
    if any(_is_matrix_row(r) and not scalar(r) for r in rows):
        rows = [_bounded_list(r) for r in rows]
        n = int(dims[1]) if len(dims) > 1 else len(rows[0])
        if any(len(r) != n for r in rows) or dims and int(dims[0]) != len(rows):
            raise ValueError("number of rows and columns doesn't match the entries")
    else:
        m = int(dims[0]) if dims else 1 if rows else 0
        n = int(dims[1]) if len(dims) > 1 else len(rows) // m if m else 0
        _checked_shape(R, m, n)
        if m * n != len(rows):
            raise ValueError("entries do not fill a %d x %d matrix" % (m, n))
        rows = [rows[i * n:(i + 1) * n] for i in range(m)]
    return _over_polynomials(R, rows, n)


def _checked_shape(R, m, n):
    from _sage_matrix import _dimensions
    m, n = _dimensions(m, n)
    _admit_size(R, m, n)
    return m, n


def _over_polynomials(R, rows, n):
    """The matrix of rows converted into R, a ring of polynomials or fractions that isn't a base of FFMatrix; a
    polynomial over GF(p) by the representatives in [0, p) of its coefficients, as Sage."""
    from _sage_ffmat import _prime_poly
    Q = R.ring() if type(R).__name__ == "_FractionField" else R
    B, QQ = Q.base_ring(), _sa().QQ
    rational, p = B is _sa().ZZ or B is QQ, _characteristic(B)

    def rationals(p):
        p = [QQ(c) for c in p.list()]
        return Q(p if Q.ngens() == 1 else QQ[Q.variable_names()[0]](p))

    def into(x):
        if rational and _ring_class(getattr(getattr(x, "parent", int)(), "base_ring", int)()) == "nf" and _has_variables(x.parent()):
            # (from K[x] by the coefficients, which must be rational)
            n, d = (x.numerator(), x.denominator()) if _fraction_entry(x) else (x, None)
            if hasattr(n, "list") and n.parent().ngens() == 1 and n.parent().variable_name() == Q.variable_names()[0]:
                return R(rationals(n)) if d is None else R(rationals(n), rationals(d)) if Q is not R else R(rationals(n) / rationals(d))
        if _prime_poly(getattr(x, "_ring", None)):
            x = Q([c.lift() for c in x.list()])
        elif not isinstance(x, (int, _F)) and hasattr(x, "parent") and not (
                x.parent() is _sa().SR or _has_variables(x.parent()) or type(x.parent()).__name__ in ("_TowerRing", "SeriesRing_")):
            if type(x).__name__ == "NumberFieldElement" and x._is_rational():
                x = x._rational_()
            if rational or p:
                # (a number by the coefficients: the ring took 0.5 for 0 in GF(5)[x, y], and for 1/2 in ZZ[x])
                x = x.lift() if rational and hasattr(x, "lift") and _characteristic(x.parent()) else QQ(x) if rational else B(x)
        if B is _sa().ZZ and Q is R and isinstance(x, _F):
            x = B(x)
        return R(x)
    _admit_size(R, len(rows), n)
    M = _held(R, [[into(x) for x in r] for r in rows], n)
    if not isinstance(M, FFMatrix):
        M._over = R
    return M


def _held_vector(P, v):
    if _poly_base(P):
        return FFVector(P, v)
    from _sage_matrix import Vector
    v = Vector(v)
    if P is not None:
        v._ring = P
    return v


def _met(x, R, y, S, op):
    """x op y for x over R and y over S, matrices, vectors or a scalar and
    one of these, of which R or S is a ring of polynomials or of their
    fractions, and R != S: computed in the ring where the two meet
    (_meeting), or, when that isn't available, entry by entry.  op is "+",
    "-", "*", "/", "dot" or "cross".  Matrices and vectors whose rings don't
    meet are a TypeError; None for a scalar whose ring doesn't.

    EXAMPLES::

        sage: x = GF(5)['x'].gen(); u = GF(5)['x,y'].gen(1); k = GF(25, 'a')['x'].gen()
        sage: matrix([[x, 1]]) + matrix([[u, 1]]), matrix(QQ, [[1/2]]) - matrix([[1/x]]), matrix([[x]]) * matrix([[k]])
        ([x + y     2], [(3*x + 4)/x], [x^2])
        sage: matrix([[x], [1]]) * vector([u]), u * matrix([[x, 1]]), vector([x, 1]) * vector([1, 1/ZZ['x'].gen()])
        ((x*y, y), [x*y   y], (x^2 + 1)/x)
        sage: r = QQ['y,z'].gen(0); q = QQ['x,y'].gen(1); matrix([[r + 1]]) * matrix([[1/q]])
        [(y + 1)/y]
    """
    a, b = _shape(x), _shape(y)
    if not _fit(a, b, op):
        # (before any ring is met: the entries were paired up to the shorter operand, so
        # vector([x, 2, 3]) + vector([4, 5]) was (x + 4, 7))
        if op in ("dot", "cross"):
            if op == "dot":
                raise ArithmeticError("degrees (%d and %d) must be the same" % (a + b))
            raise TypeError("Cross product only defined for vectors of length three or seven, not (%d and %d)" % (a + b))
        raise TypeError("unsupported operand parent(s) for %s: '%s' and '%s'" % (op, *(z.parent() if hasattr(z, "parent") else type(z).__name__ for z in (x, y))))
    met = _meeting(R, S)
    scalar = not a or not b
    if met is False:
        if scalar:
            import _sage_qqbar as qb
            if op in ("*", "/") and (S if a else R) in (qb.AA, qb.QQbar):
                # (no action of the ring, but the entries' own products: those of QQ[p, q] with AA are over AA[p, q])
                try:
                    return _entry_by_entry(x, y, op, R, S, None)
                except NotImplementedError:
                    pass
            return None
        raise TypeError("unsupported operand parent(s) for %s: '%s' and '%s'" % (
            "*" if op in ("dot", "cross") else op, *((R, S) if op in ("dot", "cross") else (x.parent(), y.parent()))))
    P, left, right = met

    def over(z, into):
        if _vec_base(z) is not None:
            return _held_vector(P, [into(e) for e in list.__iter__(z)] if isinstance(z, list) else [into(e) for e in z])
        if not hasattr(z, "_rows"):
            return into(z)
        _admit_size(P, z.nrows(), z.ncols())
        return _held(P, [[into(e) for e in r] for r in z._rows], z.ncols(), isinstance(z, FFMatrix) and z.is_sparse())
    try:
        x, y = over(x, left), over(y, right)
    except TypeError:
        if P is _sa().SR:
            return None  # (held over SR, with polynomials over a number field: not symbolic)
        raise
    if P is not _sa().SR and not _poly_base(P):
        return _entry_by_entry(x, y, op, R, S, P)
    if op == "+":
        return x + y
    if op == "-":
        return x - y
    if op == "/":
        return _by_inverse(x, y)
    return x * y if op == "*" else x.dot_product(y) if op == "dot" else x.cross_product(y)


def _shape(z):
    """(rows, columns) of a matrix, (length,) of a vector, () of a scalar."""
    if hasattr(z, "_rows"):
        return z.nrows(), z.ncols()
    return () if _vec_base(z) is None else (len(z),)


def _fit(a, b, op):
    """Whether x op y is defined for operands of the shapes a and b (_shape); op as for _met.

    EXAMPLES::

        sage: from _sage_ffmat_poly import _fit  # sagebrush only
        sage: _fit((3,), (2,), "+"), _fit((2, 2), (2,), "+"), _fit((2, 3), (3,), "*"), _fit((), (2, 2), "+"), _fit((), (1,), "+")  # sagebrush only
        (False, False, True, True, False)
    """
    if op in ("+", "-"):
        if a and b:
            return a == b
        s = a or b  # (a scalar is its multiple of the identity matrix; there is none of vectors)
        return not s or len(s) == 2 and s[0] == s[1]
    if op in ("dot", "cross"):
        return len(a) == len(b) == 1 and a == b and (op == "dot" or a[0] in (3, 7))
    if op == "/":
        return not b or bool(a) and a[-1] == b[-1]
    return not a or not b or a[-1] == b[0]


def _entry_by_entry(x, y, op, R, S, P):
    """_met's operation on the entries, elements of P, or as they are when P
    is None."""
    def rows(z):
        return z._rows if hasattr(z, "_rows") else None if _vec_base(z) is None else [list(z)]

    def dot(u, v):
        return sum((a * b for a, b in zip(u, v, strict=True)), 0 if P is None else P(0))
    a, b = rows(x), rows(y)
    va, vb = _vec_base(x) is not None, _vec_base(y) is not None
    ma, mb = a is not None and not va, b is not None and not vb
    m, n = (len(a), x.ncols()) if ma else (1, len(a[0])) if va else (0, 0)
    k, l = (len(b), y.ncols()) if mb else (1, len(b[0])) if vb else (0, 0)

    def back(r, vector, n):
        return _held_vector(P, r[0]) if vector else _held(P, r, n)
    c = None
    if op == "/" and P is not None:
        c = _reciprocal(P, y)
        P = c.parent() if getattr(c, "_sb_ring_element", False) else P  # (the fractions, unless y has an inverse in P)
    try:
        if op in ("dot", "cross") or op == "*" and va and vb:
            from _sage_ffmat import _cross
            return _held_vector(P, _cross(a[0], b[0])) if op == "cross" else dot(a[0], b[0])
        if op == "*":
            if b is None:
                return back([[e * y for e in r] for r in a], va, n)
            if a is None:
                return back([[x * e for e in r] for r in b], vb, l)
            if vb:
                return _held_vector(P, [dot(r, b[0]) for r in a])
            _admit_size(_sa().SR if P is None else P, m, l)
            columns = list(zip(*b)) if b else [()] * l
            return back([[dot(r, c) for c in columns] for r in a], va, l)
        if op == "/":
            return back([[e / y if c is None else e * c for e in r] for r in a], va, n)
        if a is None or b is None:  # (a scalar is its multiple of the identity)
            w = l if a is None else n
            zero = 0
            if a is None:
                a, m, n = [[x if i == j else zero for j in range(w)] for i in range(w)], w, w
            else:
                b = [[y if i == j else zero for j in range(w)] for i in range(w)]
        return back([[e + g if op == "+" else e - g for e, g in zip(u, v, strict=True)] for u, v in zip(a, b, strict=True)], va, n)
    except TypeError:
        raise NotImplementedError("matrices over %r and %r are not available together in sagebrush yet" % (R, S)) from None


def _held_ring(R, rows, kinds=("AlgebraicNumber", "AlgebraicReal")):
    """_rows_ring(R, rows), also of the polynomials over a number field or a
    numerical one and the elements of kinds a matrix over SR holds."""
    R = _rows_ring(R, rows)
    if R is _sa().SR:
        P = None
        for x in _entries(rows):
            if not isinstance(x, (int, _F)):
                if not (_has_variables(getattr(x, "_ring", None)) or type(x).__name__ in kinds):
                    return R
                P = x.parent() if P is None else _wider(P, x.parent())
                if P is None:
                    return R
        R = P or R
    return R


def _equal(R, rows, S, others, scalar=None):
    """(whether the entries rows over R and others over S are equal in the
    ring where R and S meet, R, S): others are entries, or None for the
    identity times scalar.  With None for the first, neither is a ring of
    polynomials, or both are the same: the caller compares over the R and S
    given back, the rings of the entries a matrix over SR holds."""
    own = () if others is None else others
    A, B = _held_ring(R, rows), _held_ring(S, own)
    if (_has_variables(A) or _has_variables(B)) and A != B:
        nf = ("NumberFieldElement",)
        f = _poly_images(_held_ring(A, rows, nf), _held_ring(B, own, nf))
        if f is None:
            return False, A, B
        if f is not NotImplemented:
            left, right, same, _ = f
            if others is None:
                c, zero = right(scalar), right(S(0))
                return all(same(left(e), c if i == j else zero) for i, r in enumerate(rows) for j, e in enumerate(r)), A, B
            return all(same(left(u), right(v)) for u, v in zip(_entries(rows), _entries(others), strict=True)), A, B
    if A == B or _sa().SR not in (A, B) and not _has_variables(A) and not _has_variables(B):
        return None, A, B
    return None, R, S


def _matrix_args(base, args, kwds):
    """Normalize positional and keyword entries, preserving an inferred base."""
    from _sage_matrix import Matrix, _dim, _is_matrix_row
    m, n = kwds.pop("nrows", None), kwds.pop("ncols", None)
    if m is None and n is None:
        if args and isinstance(args[0], int):
            m, args = args[0], args[1:]
        if args and isinstance(args[0], int):
            n, args = args[0], args[1:]
    if len(args) > 1 or (args and "entries" in kwds):
        raise TypeError("too many arguments in matrix constructor")
    entries = args[0] if args else kwds.pop("entries", None)
    if set(kwds) - {"sparse"}:
        raise TypeError("unexpected keyword argument in matrix constructor")
    if m is not None:
        m = _dim(m)
    if n is not None:
        n = _dim(n, "columns")
    if isinstance(entries, (Matrix, FFMatrix)):
        if isinstance(entries, FFMatrix):
            kwds.setdefault("sparse", entries.is_sparse())
        if (m is not None and m != entries.nrows()) or (n is not None and n != entries.ncols()):
            raise ValueError("inconsistent matrix dimensions")
        if base is None:
            base = entries.base_ring()
        m, n = entries.dimensions()
        entries = entries._rows
    elif base is None:
        base = _vec_base(entries)
    if m is not None and n is not None:
        return base, m, n, 0 if entries is None else entries
    size = m if n is None else n
    if isinstance(entries, dict):
        return (base, entries) if size is None else (base, size, entries)
    if not _is_matrix_row(entries):
        if size is None:
            if entries is not None and (isinstance(entries, _F) or
                                        getattr(entries, "_sb_ring_element", False) or entries != 0):
                raise TypeError("the dimensions of the matrix must be specified")
            size = 0
        return base, size, size, 0 if entries is None else entries

    # Peek once, including for iterators. A sequence of scalars is one
    # row unless a dimension was given. Keep explicit rows intact.
    if type(entries) in (list, tuple, range):
        first = entries[0] if entries else None
    else:
        it = iter(entries)
        missing = object()
        first = next(it, missing)
        entries = itertools.chain((first,), it) if first is not missing else ()
    if _is_matrix_row(first):
        rows = _admitted_rows(base, entries)
        return base, len(rows) if m is None else m, len(rows[0]) if n is None else n, rows
    flat = entries if type(entries) in (list, tuple, range) else _admitted_rows(base, [entries])[0]
    if m is None and n is None:
        m = 1 if flat else 0
    if m is None:
        m = len(flat) // n if n else 0
    if n is None:
        n = len(flat) // m if m else 0
    return base, m, n, flat


class _SparseRow:
    """Fixed-width row storing only nonzero entries, with list-style indexing."""

    __slots__ = ("_values", "_zero", "_indices")

    def __init__(self, base, row):
        self._indices = range(len(row))
        self._zero = base.zero()
        self._values = {j: x for j, x in enumerate(map(base, row)) if x}

    def __len__(self):
        return len(self._indices)

    def __iter__(self):
        return (self._values.get(j, self._zero) for j in self._indices)

    def __getitem__(self, j):
        if isinstance(j, slice):
            return [self[i] for i in self._indices[j]]
        return self._values.get(self._indices[j], self._zero)

    def __setitem__(self, j, x):
        j = self._indices[j]
        if x:
            self._values[j] = x
        else:
            self._values.pop(j, None)

    def __add__(self, other):
        return list(self) + list(other)

    def __radd__(self, other):
        return list(other) + list(self)
