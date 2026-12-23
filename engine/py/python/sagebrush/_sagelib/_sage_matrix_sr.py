"""Linear algebra of matrices over SR, as Sage computes it (lane 4b).

Reached only from Matrix's SR branches in _sage_matrix (never imported at
the top of a module), so that Sage mode can load it lazily.  Sage's own
algorithms; the entries are never simplified (only the zero test's proof
stage reduces a copy, for the test):

- echelon form: classical Gauss-Jordan.  The pivot is the first entry at or
  below the current row that is nonzero (_nonzero: bool(e), then for an
  entry with a sine, cosine, sinh or cosh one trig_reduce proof stage;
  undecided counting as nonzero); its row is scaled by the pivot's inverse
  from the pivot column, swapped into place, and every other row with a
  nonzero entry in that column has -entry times the pivot row added;
- inverse: the echelon form of [A | I], ZeroDivisionError unless its left
  half is the identity;
- det: Sage's expansions for n <= 3 (along the first column); larger symbolic
  determinants (Sage's division-free algorithm) are not available yet.

Every workspace and output is admitted before it is built: _shape (the
entry cap) for each, then _sr_guard (at most _SR_MAX rows and columns in a
symbolic workspace), and the total size of the working expressions is
checked after each row operation (_SR_MAX_CHARS).
"""

from fractions import Fraction

from _sage_matrix import Matrix, FreeModule_, Vector, _shape, _sa, _norm, _bounded_list, _symbolic_entry

# the most rows or columns of a workspace the symbolic paths admit (the
# augmented width included: inverse admits n <= 8, its n x 2n workspace)
_SR_MAX = 16
# the most characters of engine strings a workspace may hold after a row
# operation (expression swell is not bounded by the number of operations)
_SR_MAX_CHARS = 4 << 20


def _memory_error(what, need, limit):
    import _memguard
    return _memguard.memory_guard(what, need, limit, "one symbolic matrix", fixed=True)


def _sr_guard(r, w):
    """A symbolic r x w workspace: at most _SR_MAX rows and columns."""
    if max(r, w) > _SR_MAX:
        raise _memory_error("A symbolic %d x %d workspace" % (r, w), max(r, w), _SR_MAX)


def _chars(x):
    """The size of an entry: its engine string's length (a number's digits)."""
    s = getattr(x, "_s", None)
    return len(s) if s is not None else len(repr(x))


def _size_check(rows):
    """The working rows after a row operation: refused past _SR_MAX_CHARS."""
    n = sum(_chars(x) for r in rows for x in r)
    if n > _SR_MAX_CHARS:
        raise _memory_error("The entries of a symbolic elimination", n, _SR_MAX_CHARS)


def _sr(x):
    return _sa().SR(x)


def _entry(x):
    """x in SR; an algebraic number that SR doesn't take as it is.

    TESTS::

        sage: s = AA(3).sqrt(); A = matrix(SR, [[s, 0], [3, s]]); (A + matrix(RR, [[0, 1], [0, 0]])).det(), A.rank()
        (0.000000000000000, 2)
    """
    return _symbolic_entry(x)


_sage_sr = _entry


# (enclosures and algebraic numbers, taken as they are; an infinity is an Expression)
_KEPT = ("AlgebraicNumber", "AlgebraicReal", "RealIntervalElement", "ComplexIntervalElement", "RealBall", "ComplexBall")


def _characteristic(R):
    """The characteristic of the ring R (0 for one that has none to tell)."""
    f = getattr(R, "characteristic", None)
    try:
        return f() if f is not None else 0
    except (NotImplementedError, TypeError, ArithmeticError):
        return 0


def _scalar(c, M, op, left=False):
    """The scalar c in SR, for M*c, M/c or M + c (c*M, ... if left) with a
    vector or matrix M over SR; an integer, a rational and what is no element
    of a ring as they are.  TypeError for a ring that has no map to SR.

    EXAMPLES::

        sage: v = vector(SR, [x, 2]); t = QQ['t'].gen(); v/3, v*RR(1/2), v/t, (1/t)*v
        ((1/3*x, 2/3), (0.500000000000000*x, 1.00000000000000), (x/t, 2/t), (x/t, 2/t))
        sage: v*GF(5)(2)
        Traceback (most recent call last):
        ...
        TypeError: positive characteristic not allowed in symbolic computations
        sage: QQ[['t']].gen()*v
        Traceback (most recent call last):
        ...
        TypeError: unsupported operand parent(s) for *: 'Power Series Ring in t over Rational Field' and 'Vector space of dimension 2 over Symbolic Ring'
        sage: matrix(SR, [[x, 1], [2, 3]]) + t
        [t + x     1]
        [    2 t + 3]
    """
    if type(c).__name__ == "Expression":
        return c
    if isinstance(c, bool):
        return int(c)
    if type(c) is float or type(c) is complex:
        return _sr(c)
    P = getattr(c, "parent", None)
    if not callable(P) or isinstance(c, (int, Fraction, list, Matrix)) or type(c).__name__ in _KEPT or not hasattr(P(), "characteristic"):
        return c
    P = P()
    if type(c).__name__ == "Series":
        a, b = (P, M.parent()) if left else (M.parent(), P)
        raise TypeError("unsupported operand parent(s) for %s: '%s' and '%s'" % (op, a, b))
    if _characteristic(P):
        raise TypeError("positive characteristic not allowed in symbolic computations")
    return _symbolic_entry(c)


def _entry_in_SR(x, inferred):
    """x as an entry of a vector over SR; TypeError for one that has no map
    to SR (inferred: the ring wasn't given).

    EXAMPLES::

        sage: v = vector([x, 2, RR(1/2), 1/QQ['t'].gen()]); v, v[1].parent()
        ((x, 2, 0.500000000000000, 1/t), Symbolic Ring)
        sage: vector([x, GF(5)(1)])
        Traceback (most recent call last):
        ...
        TypeError: unable to find a common ring for all elements
        sage: vector(SR, [x, GF(5)(1)])
        Traceback (most recent call last):
        ...
        TypeError: positive characteristic not allowed in symbolic computations
    """
    P = getattr(x, "parent", None)
    if callable(P) and not isinstance(x, (int, Fraction)) and type(x).__name__ != "Expression":
        if type(x).__name__ == "Series" and inferred or type(x).__name__ != "Series" and _characteristic(P()):
            raise TypeError("unable to find a common ring for all elements" if inferred else "positive characteristic not allowed in symbolic computations")
    return _symbolic_entry(x)


def _vector_n(v, prec, digits):
    """v.n() for a vector v over ZZ, QQ or SR: over the real or complex field of its values.

    EXAMPLES::

        sage: v = vector(SR, [1, sqrt(2)]).n(); v, v.base_ring()
        ((1.00000000000000, 1.41421356237310), Real Field with 53 bits of precision)
        sage: vector([x, 2]).n()
        Traceback (most recent call last):
        ...
        TypeError: cannot evaluate symbolic expression numerically
    """
    sa = _sa()
    e = [sa.n(a, prec=prec, digits=digits) for a in v]
    if any(type(a).__name__ == "Expression" for a in e):
        raise TypeError("cannot evaluate symbolic expression numerically")
    if not e:
        return sa.vector(sa.n(0, prec=prec, digits=digits).parent(), [])
    fields = [a.parent() for a in e]
    return sa.vector(next((F for F in fields if "Complex" in str(F)), fields[0]), e)


# the functions the zero-proof stage can rewrite
_WAVES = ("sin", "cos", "sinh", "cosh")


def _has_wave(s):
    """Whether the engine encoding s has a sine, cosine, sinh or cosh node.
    A structural scan of the encoding (engine/sym/src/api.rs enc): s<len>:name
    (a symbol), F<len>:name (a function; a user function's name is @name) and
    D<len>:name (a derivative) carry a name payload of len UTF-8 BYTES, which
    is skipped whole, so no part of a name is read as a tag (a function named
    F3:sin1{ is F9:@F3:sin1{); every other token (numbers, floats in hex,
    constants, relations, A, M, P, braces) has none of the letters s, F, D.
    One pass over s, every node at any depth, copying nothing but a name of
    at most 4 characters to compare."""
    i, n = 0, len(s)
    while i < n:
        c = s[i]
        if c == "s" or c == "F" or c == "D":
            j = i + 1
            while j < n and "0" <= s[j] <= "9":
                j += 1
            if j > i + 1 and j < n and s[j] == ":":
                need, k = int(s[i + 1:j]), j + 1
                while need > 0 and k < n:
                    o = ord(s[k])
                    need -= 1 if o < 0x80 else 2 if o < 0x800 else 3 if o < 0x10000 else 4
                    k += 1
                if c == "F" and k - j - 1 <= 4 and s[j + 1:k] in _WAVES:
                    return True
                i = k
                continue
        i += 1
    return False


def _reduce_trig(x):
    """The zero-proof stage's one call (the engine's reduce_trig, which
    refuses floating arguments and products past 1024 projected terms with
    NotImplementedError, before expanding)."""
    return x.trig_reduce()


def _nonzero(e):
    """Sage's pivot test: nonzero unless it can be shown zero (Sage's shows
    sin(2*x) - 2*sin(x)*cos(x) zero: the counted oracle, out6 lines 93-94).

    First bool(e), the engine's zero test.  For an entry with a sine,
    cosine, sinh or cosh (detected structurally), one optional proof stage:
    bool(e.trig_reduce()), whose input is admitted and whose result is
    checked against _SR_MAX_CHARS before it is tested.  The entry itself is
    never changed.  Only the reducer's NotImplementedError is undecided,
    so nonzero (as in Sage); any other error propagates.  This bounds the
    size of what is tested, not the time or peak memory of the reduction:
    no such bound is claimed."""
    if not bool(e):
        return False
    s = getattr(e, "_s", None)
    if s is None or not _has_wave(s):
        return True
    if len(s) > _SR_MAX_CHARS:
        raise _memory_error("An entry to reduce", len(s), _SR_MAX_CHARS)
    try:
        r = _reduce_trig(e)
    except NotImplementedError:
        return True
    n = _chars(r)
    if n > _SR_MAX_CHARS:
        raise _memory_error("A reduced entry", n, _SR_MAX_CHARS)
    return bool(r)


def _identity_rows(n):
    return [[1 if i == j else 0 for j in range(n)] for i in range(n)]


def _echelon(rows, ncols):
    """Sage's classical Gauss-Jordan on a copy of rows (r x ncols, already
    admitted): (the reduced rows, the pivot columns)."""
    A = [list(r) for r in rows]
    nr = len(A)
    pivots = []
    start = 0
    for c in range(ncols):
        for r in range(start, nr):
            if _nonzero(A[r][c]):
                pivots.append(c)
                inv = 1 / _entry(A[r][c])
                A[r] = A[r][:c] + [_norm(x * inv) for x in A[r][c:]]
                A[r], A[start] = A[start], A[r]
                _size_check(A)
                for i in range(nr):
                    if i != start and _nonzero(A[i][c]):
                        mb = -A[i][c]
                        A[i] = A[i][:c] + [_norm(x + mb * y) for x, y in zip(A[i][c:], A[start][c:])]
                        _size_check(A)
                start += 1
                break
    return A, pivots


def _sr_matrix(rows, ncols):
    return Matrix(_sa().SR, rows, ncols)


# ---- the Matrix methods' SR paths

def echelon_form(a):
    """The reduced echelon form (Sage's classical Gauss-Jordan).

    EXAMPLES::

        sage: matrix([[x, 1], [x^2, x]]).echelon_form()
        [  1 1/x]
        [  0   0]
    """
    r, w = _shape(a.nrows(), a.ncols())
    _sr_guard(r, w)
    E = _sr_matrix(_echelon(a._rows, w)[0], w)
    E.set_immutable()   # (as Sage's: a change needs a copy)
    return E


def pivots(a):
    r, w = _shape(a.nrows(), a.ncols())
    _sr_guard(r, w)
    return tuple(_echelon(a._rows, w)[1])


def rank(a):
    """The number of pivots.

    EXAMPLES::

        sage: var('y')
        y
        sage: matrix([[x, 1], [1, y]]).rank(), matrix([[x, 1], [x^2, x]]).rank()
        (2, 1)
    """
    return len(pivots(a))


def det(a):
    """Sage's expansion (n <= 3).

    EXAMPLES::

        sage: var('a b y')
        (a, b, y)
        sage: matrix([[x, 1], [1, y]]).det(), matrix([[a, b], [b, a]]).det()
        (x*y - 1, a^2 - b^2)
        sage: matrix(SR, [[sqrt(2), 1], [1, sqrt(2)]]).det()
        1
    """
    from _sage_ffmat import _loose
    # (polynomials and elements of a tower stay what they are)
    _sr = (lambda t: t) if _loose(a) else _sage_sr
    n = a.nrows()
    if n >= 4:
        raise NotImplementedError("the determinant of a symbolic matrix larger than 3 x 3 is not available in sagebrush yet")
    g = a._rows
    if n == 0:
        return _sr(1)
    if n == 1:
        return _sr(g[0][0])
    if n == 2:
        return _sr(g[0][0] * g[1][1] - g[1][0] * g[0][1])
    # (along the first column, Sage's formula: the counted oracle, out6 line 10)
    return _sr(g[0][0] * (g[1][1] * g[2][2] - g[1][2] * g[2][1])
               - g[1][0] * (g[0][1] * g[2][2] - g[0][2] * g[2][1])
               + g[2][0] * (g[0][1] * g[1][2] - g[0][2] * g[1][1]))


def inverse(a):
    """The echelon form of [A | I]'s right half.

    EXAMPLES::

        sage: matrix(SR, [[1, 2], [3, 4]]).inverse()
        [  -2    1]
        [ 3/2 -1/2]
        sage: matrix(SR, [[sqrt(2), 1], [1, sqrt(2)]]).inverse()
        [sqrt(2)      -1]
        [     -1 sqrt(2)]
        sage: matrix([[x, 1], [x^2, x]]).inverse()
        Traceback (most recent call last):
        ...
        ZeroDivisionError: input matrix must be nonsingular
    """
    n = a.nrows()
    _shape(n, 2 * n)
    _sr_guard(n, 2 * n)
    I = _identity_rows(n)
    E, _ = _echelon([list(r) + i for r, i in zip(a._rows, I)], 2 * n)
    if any(bool(E[i][j] != (1 if i == j else 0)) for i in range(n) for j in range(n)):
        raise ZeroDivisionError("input matrix must be nonsingular")
    return _sr_matrix([row[n:] for row in E], n)


def solve_right(a, B, check=True):
    """X with a X = B (B a matrix or a vector): Sage's particular solution
    (free variables zero); no solution is a ValueError, or with check=False
    the solution of a's first independent rows."""
    is_vec = not isinstance(B, Matrix)
    m, n = a.nrows(), a.ncols()
    if is_vec:
        b = _bounded_list(B, m)
        if len(b) != m:
            raise ValueError("number of rows of self must equal number of rows of right-hand side")
        Brows, k = [[x] for x in b], 1
    else:
        if B.nrows() != m:
            raise ValueError("number of rows of self must equal number of rows of right-hand side")
        Brows, k = B._rows, B.ncols()
    _shape(m, n + k)
    _shape(n, k)
    _sr_guard(m, n + k)
    aug = [list(r) + list(s) for r, s in zip(a._rows, Brows)]
    E, piv = _echelon(aug, n + k)
    if any(p >= n for p in piv):
        if check:
            raise ValueError("matrix equation has no solutions")
        keep = _echelon([list(c) for c in zip(*a._rows)], m)[1] if n else []
        E, piv = _echelon([aug[i] for i in keep], n + k) if keep else ([], [])
    X = [[0] * k for _ in range(n)]
    for i, p in enumerate(piv):
        X[p] = E[i][n:]
    if is_vec:
        v = Vector(_entry(r[0]) for r in X)
        v._ring = _sa().SR
        return v
    return _sr_matrix(X, k)


def right_kernel(a):
    """{v : a v = 0}, with Sage's echelon basis.

    EXAMPLES::

        sage: matrix([[x, x^2], [1, x]]).right_kernel()
        Vector space of degree 2 and dimension 1 over Symbolic Ring
        Basis matrix:
        [   1 -1/x]
    """
    m, n = a.nrows(), a.ncols()
    SR = _sa().SR
    if n == 0:
        return FreeModule_(SR, 0, [])
    _shape(n, n)
    if m == 0:
        # (no elimination: the identity basis, admitted by _shape alone)
        return FreeModule_(SR, n, _identity_rows(n))
    _sr_guard(m, n)
    E, piv = _echelon(a._rows, n)
    free = [j for j in range(n) if j not in piv]
    basis = []
    for f in free:
        v = [0] * n
        v[f] = 1
        for i, p in enumerate(piv):
            v[p] = _norm(-E[i][f])
        basis.append(v)
    if not basis:
        return FreeModule_(SR, n, [])
    B, _ = _echelon(basis, n)
    return FreeModule_(SR, n, [r for r in B if any(_nonzero(x) for x in r)])


def _eigen(a):
    """[(eigenvalue, multiplicity)] of a square matrix over SR.

    Exact rational entries: the QQ matrix's factors of the characteristic
    polynomial, in Sage's order, a factor of degree 2 or more by its roots
    in solve's order (radicals, as Sage gives them over SR, where QQ gives
    QQbar numbers).  Otherwise the roots of det(a - t I) (n <= 3), with
    their multiplicities, in solve's order.  (Sage's own order is its
    symbolic backend's solve order; where the two differ, the values and
    multiplicities still agree: sage-tests/test_matrix_sr_eigen.deviations.md.)"""
    import _sage_matrix
    n = a.nrows()
    if n != a.ncols():
        raise ValueError("matrix must be square")
    SR = _sa().SR
    # the characteristic polynomial's variable: a name no entry uses (a
    # fixed sbEigenT aliased an entry's own sbEigenT: diag(2*t, 2) gave
    # [0, 2], the review's EIGEN-1)
    used = {str(v) for r in a._rows for x in r for v in _sr(x).variables()}
    name, i = "sbEigenT", 0
    while name in used:
        i += 1
        name = "sbEigenT%d" % i
    t = SR.var(name)
    rows = [[_sage_matrix._sr_rational(x) for x in r] for r in a._rows]
    out = []
    if all(isinstance(x, int) or type(x).__name__ == "Rational" for r in rows for x in r):
        q = Matrix(_sa().QQ, rows, n)
        for g, e in q._eigen_factors():
            if len(g) == 2:
                out.append((_sr(g[0]) * -1 / g[1], e))
            else:
                p = sum(_sr(c) * t ** i for i, c in enumerate(g))
                roots = _explicit_roots(p, t, len(g) - 1)
                if roots is None:
                    raise ArithmeticError("could not determine eigenvalues exactly using symbolic matrices; try using a different type of matrix via self.change_ring(), if possible")
                out.extend((r, m * e) for r, m in roots)
        return out
    _sr_guard(n, n)
    cp = det(_sr_matrix([[_sr(x) - (t if i == j else 0) for j, x in enumerate(r)] for i, r in enumerate(a._rows)], n)).expand()
    out = _explicit_roots(cp, t, n)
    if out is None:
        raise NotImplementedError("the eigenvalues of this symbolic matrix are not available in sagebrush yet")
    return out


def _explicit_roots(p, t, degree):
    """[(root, multiplicity)] of the polynomial p in t, when solve's roots
    account for its whole degree; None otherwise.  (An implicit solution,
    0 == t^5 - t - 1, counts once against a degree of at least 2: taken as a
    root, it gave the eigenvalue t^5 - t - 1, the review's YS3/YS4.)"""
    sols, mults = _sa().solve(p == 0, t, multiplicities=True)
    if sum(int(m) for m in mults) != degree:
        return None
    return [(s.rhs(), int(m)) for s, m in zip(sols, mults)]


def eigenvalues(a):
    """The eigenvalues with multiplicity (_eigen).

    EXAMPLES::

        sage: var('a b')
        (a, b)
        sage: matrix(SR, [[a, b], [b, a]]).eigenvalues()
        [a - b, a + b]
        sage: matrix(SR, [[1, 2], [3, 4]]).eigenvalues()
        [-1/2*sqrt(33) + 5/2, 1/2*sqrt(33) + 5/2]
        sage: matrix(SR, [[SR(2), SR(1)], [SR(1), SR(2)]]).eigenvalues()
        [3, 1]

    A symbolic characteristic polynomial whose roots solve doesn't give
    explicitly is refused, not answered with implicit roots (Sage gives this
    cubic's roots by Cardano's formula)::

        sage: matrix(SR, [[a, 1, 0], [0, 0, 1], [1, 1, 0]]).eigenvalues()  # sagebrush only
        Traceback (most recent call last):
        ...
        NotImplementedError: the eigenvalues of this symbolic matrix are not available in sagebrush yet
    """
    return [v for v, m in _eigen(a) for _ in range(m)]


def eigenvectors(a, side):
    """[(eigenvalue, [eigenvectors], multiplicity)]: each eigenspace's echelon
    basis (right_kernel of a - lambda I, or of its transpose for the left).

    EXAMPLES::

        sage: var('a b')
        (a, b)
        sage: matrix(SR, [[a, b], [b, a]]).eigenvectors_right()
        [(a - b, [(1, -1)], 1), (a + b, [(1, 1)], 1)]
        sage: matrix(SR, [[1, 2], [3, 4]]).eigenvectors_right()
        [(-1/2*sqrt(33) + 5/2, [(1, -1/4*sqrt(33) + 3/4)], 1), (1/2*sqrt(33) + 5/2, [(1, 1/4*sqrt(33) + 3/4)], 1)]

    A matrix past the symbolic workspace bound is refused first, before any
    eigenvalue work (that of the companion matrix of x^17 - x - 1 would
    end in an ArithmeticError, as an irreducible factor has no exact
    roots)::

        sage: C = matrix(SR, 17, 17, lambda i, j: 1 if i == j + 1 or (j == 16 and i < 2) else 0)
        sage: try:  # sagebrush only
        ....:     C.eigenvectors_right()
        ....: except Exception as e:
        ....:     print(type(e).__name__)
        SagebrushMemoryError
    """
    n = a.nrows()
    # (each shifted matrix is a symbolic n x n workspace: admitted before
    # any is built, as right_kernel admits its own)
    _sr_guard(n, n)
    rows = a._rows if side == "right" else a._raw_columns()
    out = []
    for lam, m in _eigen(a):
        shifted = _sr_matrix([[_norm(_sr(x) - lam) if i == j else x for j, x in enumerate(r)] for i, r in enumerate(rows)], n)
        basis = []
        for r in right_kernel(shifted)._basis:
            # (a quotient of radicals the elimination left, 2*(1/4*sqrt(33) -
            # 3/4)/(1/2*sqrt(33) - 3/2), as the 1 it is: Sage's entries)
            v = Vector(_sr(x).simplify_rational() if _sr(x)._op()[0] in ("mul", "pow") else _sr(x) for x in r)
            v._ring = _sa().SR
            basis.append(v)
        out.append((lam, basis, m))
    return out


def left_kernel(a):
    """{v : v a = 0} (kernel() is this, as in Sage)."""
    m, n = a.nrows(), a.ncols()
    if m == 0:
        return FreeModule_(_sa().SR, 0, [])
    _shape(m, m)
    return right_kernel(Matrix(_sa().SR, a._raw_columns(), m))


def adjugate(a):
    n = a.nrows()
    _shape(n, n)
    if n >= 5:
        raise NotImplementedError("the adjugate of a symbolic matrix larger than 4 x 4 is not available in sagebrush yet")
    if n == 0:
        # (Sage's adjugate of a 0 x 0 matrix is a TypeError: the counted oracle, out6 line 82)
        raise TypeError("the adjugate of a 0 x 0 matrix is not defined")
    if n == 1:
        return _sr_matrix([[1]], 1)
    g = a._rows
    out = [[None] * n for _ in range(n)]
    for i in range(n):
        for j in range(n):
            minor = [[g[r][c] for c in range(n) if c != i] for r in range(n) if r != j]
            out[i][j] = _norm((-1) ** (i + j) * det(Matrix(_sa().SR, minor, n - 1)))
    return _sr_matrix(out, n)


def entrywise(a, f):
    """The matrix of f(e) for each entry e (over SR)."""
    return _sr_matrix([[_norm(f(_sr(e))) for e in r] for r in a._rows], a.ncols())


def variables(a):
    vs = set()
    for r in a._rows:
        for e in r:
            vs.update(_sr(e).variables())
    return tuple(sorted(vs, key=str))


def _sequence(a):
    """Whether jacobian reads a as a sequence (of functions, or of
    variables) rather than as one: a list, tuple, vector or iterator, not a
    polynomial or a string, which can also be iterated."""
    return isinstance(a, (list, tuple, range)) or hasattr(a, "__next__")


def _jacobian_entry(g, x):
    """The derivative of the function g in the variable x, as Sage's
    jacobian takes it: a callable's in its own ring, a ring element's
    (a polynomial's, a rational function's) in its ring, which refuses a
    variable that is not a generator, anything else's over SR; a vector
    is not a function, and a string is not a variable."""
    from _sage_lang import SymbolicFunction
    if isinstance(g, Vector) or isinstance(g, SymbolicFunction) and g._vec:
        raise TypeError("base_ring (=%s) must be a ring or a semiring" % (g.parent(),))
    if isinstance(g, Matrix):
        # (a matrix that is not a row or a column is no function: refused, as on Sage's
        # 0 x 0 matrix, not differentiated entrywise)
        raise TypeError("a %d x %d matrix is not a function of a Jacobian" % (g.nrows(), g.ncols()))
    if isinstance(g, SymbolicFunction):
        if isinstance(x, str):
            raise TypeError("no canonical coercion from <class 'str'> to %s" % (g.parent(),))
        return g.diff(x)
    if hasattr(g, "derivative") and not hasattr(g, "_s"):
        if isinstance(x, str):
            raise ValueError("cannot differentiate with respect to %s" % (x,))
        return g.derivative(x)
    if isinstance(x, str):
        raise TypeError("no canonical coercion from <class 'str'> to Symbolic Ring")
    return _norm(_sr(g).diff(x))


def _common_args(calls):
    """The arguments of the callable ring that holds all the callables:
    those of one whose arguments include every other's (the first such),
    else None (Sage's matrix of them is then over SR)."""
    for c in calls:
        have = set(c._args)
        if all(set(d._args) <= have for d in calls):
            return c._args
    return None


def jacobian(f, v):
    """The Jacobian matrix of the functions f (one function, a list, or a
    vector, a callable one too) in the variables v (one variable, or a
    list), as Sage's.

    The functions and variables are counted, and the size checked, before
    any derivative is taken. Callables give a matrix of callables in the
    arguments of the one whose arguments include all the others', and of
    plain expressions when there is none; a polynomial or a rational
    function is differentiated in its ring (a variable that is not a
    generator is refused), its derivative then an entry over SR (matrices
    over polynomial rings are not available yet); anything else over SR.
    No functions give the 0 x 0 matrix over ZZ, no variables a matrix of no
    columns over ZZ.

    EXAMPLES::

        sage: x, y = var('x y'); g = vector([x*y, x]).function(y, x)
        sage: jacobian(g, [x])
        [(y, x) |--> y]
        [(y, x) |--> 1]
        sage: jacobian(g, []).dimensions()
        (2, 0)
        sage: f = (x*y).function(y, x); jacobian([x.function(x), f], [y])(2, 3)
        [0]
        [3]
    """
    from _sage_lang import SymbolicFunction
    if isinstance(f, SymbolicFunction) and f._vec:
        # (a callable vector: its components, each callable in its arguments)
        fs = [SymbolicFunction(e, f._args) for e in f._expr]
    elif isinstance(f, Matrix) and (f.nrows() == 1 or f.ncols() == 1):
        # (a row or a column: its entries, as Sage's)
        fs = f.list()
    else:
        fs = _bounded_list(f) if _sequence(f) else [f]
    vs = _bounded_list(v) if _sequence(v) else [v]
    _shape(len(fs), len(vs))
    S = _sa()
    if not fs or not vs:
        return S.matrix(S.ZZ, len(fs), 0)
    rows = [[_jacobian_entry(g, x) for x in vs] for g in fs]
    calls = [e for r in rows for e in r if isinstance(e, SymbolicFunction)]
    if calls:
        args = _common_args(calls)
        out = []
        for r in rows:
            o = []
            for e in r:
                if isinstance(e, SymbolicFunction):
                    o.append(e._expr if args is None else SymbolicFunction(e._expr, args))
                elif hasattr(e, "_s") and args is not None:
                    o.append(SymbolicFunction(e, args))
                else:
                    # (a ring element's derivative is not made callable, but is
                    # an expression, as in Sage; one that can't be is its TypeError)
                    o.append(_norm(_sr(e)))
            out.append(o)
        return Matrix(S.SR, out) if args is not None else S.matrix(out)
    if all(hasattr(e, "_s") for r in rows for e in r):
        return _sr_matrix(rows, len(vs))
    if all(not hasattr(e, "_s") for r in rows for e in r):
        # (ring elements' derivatives only: the matrix's ring found from its entries)
        return S.matrix(rows)
    # (ring elements beside expressions: each one an expression, which a ring element of another
    # kind (GF(5)[x]'s) refuses with Sage's TypeError, rather than kept in a matrix over SR)
    return _sr_matrix([[_norm(_sr(e)) for e in r] for r in rows], len(vs))
