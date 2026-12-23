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
from _sage_ffmat import (FFMatrix, FFVector, _admit_size, _admitted_rows, _characteristic, _common_field, _echelon, _entries,
                         _fraction_entry, _has_variables, _poly_fraction, _qq_mpoly, _rhs_entries, _ring_class, _rows_ring, _sa,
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
    R = _mpoly_ring(M._rows, rhs)
    if R is None or isinstance(M, FFMatrix) and R is not M._base:
        return None
    F, rows, pivots = _mpoly_reduce([list(row) + list(br) for row, br in zip(M._rows, rhs)], n + k, R)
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


def _poly_charpoly(A):
    """The coefficients of the characteristic polynomial over GF(p)[x] or QQ[x, y, ...], the leading one first,
    without divisions (Samuelson and Berkowitz: the characteristic polynomials of the leading
    principal submatrices), its work counted by the terms multiplied."""
    import _limits
    R, n = A._base, A.nrows()
    mp = _qq_mpoly(R)
    available = _limits.finalize()["poly.work"] if mp else None
    zero, work = R.zero(), 0

    def dot(u, v):
        nonlocal work
        s = zero
        for a, b in zip(u, v):
            if a and b:
                work += len(a._d) * len(b._d) * R._n if mp else (int(a.degree()) + 1) * (int(b.degree()) + 1)
                if not mp:
                    _ff_poly_work(work)
                elif work > available:
                    raise NotImplementedError("a multivariate determinant exceeds the poly.work budget")
                s = s + a * b
        return s
    rows = A._rows
    c = [R.one()]  # (of the leading k x k submatrix, from the leading coefficient down)
    for k in range(n):
        row, col = rows[k][:k], [rows[i][k] for i in range(k)]
        q = [R.one(), -rows[k][k]]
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


def _names_meet(a, b, ab, ba):
    """Whether polynomials in the variables a and in b meet in a ring, as
    observed in Sage 10.10 (768 pairs); ab and ba: whether a's coefficients
    go into b's, and b's into a's.  Variables that all occur in the larger
    ring do when the coefficients go the same way; else the two lists
    interleave in exactly one way (x, y and y, z do; x, y and x, z don't).

    EXAMPLES::

        sage: from _sage_ffmat_poly import _names_meet  # sagebrush only
        sage: _names_meet("xy", "yz", True, True), _names_meet("xy", "xz", True, True), _names_meet("xyz", "yx", True, False)  # sagebrush only
        (True, False, False)
    """
    if ba and set(b) <= set(a) or ab and set(a) <= set(b):
        return True
    if len(a) == 1 or len(b) == 1:
        return set(a) <= set(b) or set(b) <= set(a)
    i = j = 0
    while i < len(a) or j < len(b):
        p, q = i, j
        while p < len(a) and a[p] not in b[j:]:
            p += 1
        while q < len(b) and b[q] not in a[i:]:
            q += 1
        if p > i and q > j or a[p:p + 1] != b[q:q + 1]:
            return False
        i, j = p + 1, q + 1
    return True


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
    elements, image of S's, equality of images); None where they don't meet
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
            return (bool, bool, lambda u, v: not u and not v) if len(names) > 1 else None

        def symbolic(x):
            return sa.SR(x.numerator()) / sa.SR(x.denominator()) if _fraction_entry(x) else sa.SR(x)
        return symbolic, symbolic, lambda u, v: bool(u == v)
    # (a rational number is a fraction over ZZ, as the other ring's elements)
    if A is sa.QQ and not a and g and _characteristic(B):
        A = sa.ZZ
    if B is sa.QQ and not b and f and _characteristic(A):
        B = sa.ZZ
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
    if C is None or a and b and not _names_meet(a, b, C == B, C == A):
        return None
    if (f or g) and isinstance(C, _ff.IntegerModRing_) and not sa.is_prime(C._n):
        return None  # (no field of fractions)
    names = tuple(dict.fromkeys(a + b))
    unit = {(0,) * len(names): C(1)}
    reduced = _characteristic(C) and (A in (sa.ZZ, sa.QQ) or B in (sa.ZZ, sa.QQ))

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
    return image, image, same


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
            left, right, same = f
            if others is None:
                c, zero = right(scalar), right(S(0))
                return all(same(left(e), c if i == j else zero) for i, r in enumerate(rows) for j, e in enumerate(r)), A, B
            return all(same(left(u), right(v)) for u, v in zip(_entries(rows), _entries(others))), A, B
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
