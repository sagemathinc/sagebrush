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

import math as _math
from fractions import Fraction as _F

from _sage_matrix import Matrix, FreeModule_, Vector, _shape, _sa, _norm, _bounded_list, _symbolic_entry, _binary_value, _decimal_parts, _sr_rational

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
    if type(e) is _Tracked:
        e = e.v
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


def _coarser(R, S):
    """The real field of the two where their numbers meet: the less precise one, RDF of RDF and RR."""
    p, q = R.precision(), S.precision()
    return R if p < q or p == q and R is _sa().RDF else S


class _Tracked:
    """An entry of an elimination with decimals: its exact value (a decimal's is the binary fraction it stands for, so an
    entry is zero only when it is), and the real field of the least precise decimal it came from (RDF before RR), None
    when it came from none.  An exact zero times a decimal is exact, as in SR."""

    __slots__ = ("v", "p")

    def __init__(self, v, p=None):
        self.v, self.p = _sr_rational(v), p

    @classmethod
    def of(cls, x):
        parts = _decimal_parts(x)
        if parts is None:
            return cls(x)
        S = _sa()
        v = [_binary_value(a) for a in parts]
        p = None
        for a in parts:
            if not isinstance(a, (int, _F)):
                R = a.parent() if hasattr(a, "parent") else S.RR
                p = R if p is None else _coarser(p, R)
        if not any(v):
            # (SR(3) + SR(0.0) is the exact 3)
            return cls(0)
        return cls(v[0] if len(v) == 1 or not v[1] else S.SR(v[0]) + v[1] * S.SR(S.I), p)

    def entry(self):
        """The entry as an expression: a decimal when it came from one."""
        S = _sa()
        if self.p is None:
            return self.v
        if not hasattr(self.v, "_s"):
            return S.SR(self.p(self.v))
        a, b = self.v.real_part(), self.v.imag_part()
        return S.SR(self.p.complex_field()(a, b)) if bool(b != 0) else S.SR(self.p(a))

    @property
    def _s(self):
        return getattr(self.v, "_s", None)

    def __repr__(self):
        return repr(self.v)

    def __bool__(self):
        return bool(self.v)

    def _with(self, o, v):
        return _Tracked(v, o.p if self.p is None else self.p if o.p is None else _coarser(self.p, o.p))

    def __neg__(self):
        return _Tracked(_norm(-self.v), self.p)

    def __add__(self, o):
        if not hasattr(o.v, "_s") and o.v == 0:
            return self
        return self._with(o, _norm(self.v + o.v))

    def __mul__(self, o):
        for t in (self, o):
            if t.p is None and not hasattr(t.v, "_s") and t.v == 0:
                return t
        return self._with(o, _norm(self.v * o.v))

    def inverse(self):
        return _Tracked(_norm(1 / _entry(self.v)), self.p)


def _all_numbers(rows):
    """Whether the entries are rational numbers and decimals, complex ones too, with a decimal: the elimination is then
    exact on _Tracked entries.  Beside a symbolic entry, a sqrt(2) too, the decimals stay in SR's own arithmetic."""
    found = False
    for r in rows:
        for x in r:
            x = _sr_rational(x)
            if not isinstance(x, (int, _F)):
                if _decimal_parts(x) is None:
                    return False
                found = True
    return found


def _echelon(rows, ncols):
    """Sage's classical Gauss-Jordan on a copy of rows (r x ncols, already
    admitted): (the reduced rows, the pivot columns)."""
    A = [list(r) for r in rows]
    if _all_numbers(A):
        A, pivots = _eliminate([[_Tracked.of(x) for x in r] for r in A], ncols)
        return [[x.entry() for x in r] for r in A], pivots
    return _eliminate(A, ncols)


def _eliminate(A, ncols):
    norm = (lambda x: x) if A and A[0] and type(A[0][0]) is _Tracked else _norm
    nr = len(A)
    pivots = []
    start = 0
    for c in range(ncols):
        for r in range(start, nr):
            if _nonzero(A[r][c]):
                pivots.append(c)
                inv = A[r][c].inverse() if type(A[r][c]) is _Tracked else 1 / _entry(A[r][c])
                A[r] = A[r][:c] + [norm(x * inv) for x in A[r][c:]]
                A[r], A[start] = A[start], A[r]
                _size_check(A)
                for i in range(nr):
                    if i != start and _nonzero(A[i][c]):
                        mb = -A[i][c]
                        A[i] = A[i][:c] + [norm(x + mb * y) for x, y in zip(A[i][c:], A[start][c:])]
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


def row_space(a):
    """The span of the rows, with the echelon form's nonzero rows as its basis."""
    _sr_guard(a.nrows(), a.ncols())
    E, piv = _echelon(a._rows, a.ncols())
    return FreeModule_(_sa().SR, a.ncols(), E[:len(piv)])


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


# The denominator of a matrix.


def _sr_rational_form(x, names=None, replace=None, restore=None):
    """Return a rational function and substitutions to restore its powers.

    Entries reduced together share names (the variables of all of them),
    replace and restore, so that a power is the same symbol in each."""
    # Polynomial factoring cannot clear coefficients in e.g. sqrt(x)/2 + 1.
    # Replace nonintegral powers by independent symbols, keeping reciprocals
    # on the denominator side. In particular sqrt(x) and x are independent
    # during reduction, even though they combine when the symbols go back.
    names = set(x._names()) if names is None else names
    replace = {} if replace is None else replace
    restore = {} if restore is None else restore
    i = 0
    pending = [x]
    while pending:
        t = pending.pop()
        op = t._op()[0]
        if op in ("add", "mul"):
            pending.extend(t.operands())
            continue
        inverse = False
        if op.startswith("fun:"):
            atom = t
        elif op == "pow":
            b, p = t.operands()
            q = _sr_rational(p)
            if isinstance(q, int):
                pending.append(b)
                continue
            # (1/x)^r is x^(-r), including when r is fractional.
            if isinstance(q, _F) and b._op()[0] == "pow":
                base, exponent = b.operands()
                if _sr_rational(exponent) == -1:
                    b, p, q = base, -p, -q
            inverse = isinstance(q, _F) and q < 0 or p._op()[0] == "float" and float(p) < 0
            if p._op()[0] == "mul" and b._s != _sa().e._s:
                c = _sr_rational(p.operands()[0])
                if isinstance(c, (int, _F)) and c < 0:
                    raise NotImplementedError("matrix denominator with a negative symbolic exponent")
            atom = b ** (-p if inverse else p)
        else:
            continue
        if atom not in replace:
            while "_den%d" % i in names:
                i += 1
            symbol = _sa().SR.var("_den%d" % i)
            names.add("_den%d" % i)
            replace[atom] = symbol
            restore[symbol] = atom
        replace[t] = 1 / replace[atom] if inverse else replace[atom]
    return x.subs(replace), restore


class _SRFractions:
    """Rational forms as reduced fractions over one polynomial ring, over QQ
    or, where I occurs, over QQ(I).

    A value is (c, {p: n}): c * product of p^n, with c a constant, the p
    distinct irreducible polynomials (normalized, with integer coefficients)
    and the n nonzero integers. A common factor of a numerator and a
    denominator is one key, so nothing is left to cancel, and a least common
    multiple has the larger exponents."""

    def __init__(self, forms):
        atoms, pending, gaussian = {}, list(forms), False
        while pending:
            t = pending.pop()
            op = t._op()[0]
            if op in ("add", "mul"):
                pending.extend(t.operands())
            elif op == "pow" and isinstance(_sr_rational(t.operands()[1]), int):
                pending.append(t.operands()[0])
            elif op == "complex":
                gaussian = True
            elif not isinstance(_sr_rational(t), (int, _F)):
                atoms[t._s] = t
        self.atoms = [atoms[k] for k in sorted(atoms)]
        self.field = _sa().QuadraticField(-1, "I") if gaussian else _sa().QQ
        # (over QQ a constant is a Fraction: an int divided by an int is a float)
        self.number = self.field if gaussian else _F
        self.gaussian = gaussian
        # (over QQ(I) a multivariate ring in one variable can't factor yet)
        self.ring = _sa().PolynomialRing(self.field, max(len(atoms), 2), "g")
        self.gens = dict(zip([t._s for t in self.atoms], self.ring.gens()))

    def _parts(self, c):
        """The rational coefficients of a constant c (of 1, and of I)."""
        return [_F(q) for q in c.list()] if self.gaussian else [_F(c)]

    def _normalized(self, p):
        """(q, u) with p = u*q: q has integer coefficients without a common
        factor, and a positive integer as its leading one."""
        u = self.number(p.lc())
        p = p / u
        d = _math.lcm(*[q.denominator for c in p.dict().values() for q in self._parts(c)])
        return p * d, u / d

    def value(self, t, reduced=True):
        """The fraction of the rational form t. If not reduced, only its
        denominator is right: a sum's numerator isn't factored."""
        c = _sr_rational(t)
        if isinstance(c, (int, _F)):
            return self.number(_F(c)), {}
        if t._s in self.gens:
            return self.number(1), {self.gens[t._s]: 1}
        op = t._op()[0]
        if op == "complex":
            re, im = (_sa().QQ(_sr_rational(u)) for u in (t.real_part(), t.imag_part()))
            return self.field(re) + self.field(im) * self.field.gen(), {}
        if op == "pow":
            c, powers = self.value(t.operands()[0])
            n = _sr_rational(t.operands()[1])
            if c == 0 and n < 0:
                raise ZeroDivisionError("division by zero")
            return c ** n, {p: k * n for p, k in powers.items()}
        values = [self.value(u) for u in t.operands()]
        if op == "add":
            return self._sum(values, reduced)
        c, powers = self.number(1), {}
        for d, other in values:
            c *= d
            for p, n in other.items():
                powers[p] = powers.get(p, 0) + n
        return c, {p: n for p, n in powers.items() if n and c != 0}

    def _sum(self, values, reduced):
        # Take out the least power of each factor. A power that only one term
        # has can't cancel, so a denominator needs the sum only on a tie.
        values = [v for v in values if v[0] != 0]
        least = {p: min(v[1].get(p, 0) for v in values) for p in {p for v in values for p in v[1]}}
        if not reduced:
            tied = [p for p, n in least.items() if n < 0 and sum(v[1].get(p, 0) == n for v in values) > 1]
            if not tied and all(q.denominator == 1 for v in values for q in self._parts(v[0])):
                return self.number(1), {p: n for p, n in least.items() if n < 0}
        total = self.ring(0)
        for c, other in values:
            term = self.ring(c)
            for p, n in least.items():
                term *= p ** (other.get(p, 0) - n)
            total += term
        if total == 0:
            return self.number(0), {}
        powers = dict(least)
        if reduced:
            total, content = self._normalized(total)
            for p, n in [] if total.is_constant() else total.factor():
                p, u = self._normalized(p)
                powers[p] = powers.get(p, 0) + n
            # (the product of the normalized factors is normalized)
        else:
            for p in tied:
                while powers[p] < 0:
                    q, r = total.quo_rem(p)
                    if r != 0:
                        break
                    total = q
                    powers[p] += 1
            # (an integer times total has integer coefficients)
            parts = [q for c in total.dict().values() for q in self._parts(c)]
            content = self.number(1) / _math.lcm(*[q.denominator for q in parts])
        return content, {p: n for p, n in powers.items() if n}

    def denominator(self, form):
        """The denominator of a form: an integer and {p: n} with n > 0."""
        c, powers = self.value(form, reduced=False)
        content = _math.lcm(*[q.denominator for q in self._parts(c)])
        return content, {p: -n for p, n in powers.items() if n < 0}

    def expression(self, denominator, restore):
        """A denominator as an integer times a product of powers in SR."""
        content, powers = denominator
        d = _sa().SR(content)
        for p, n in powers.items():
            q = _sa().SR(0)
            for exponents, c in p.dict().items():
                parts = self._parts(c)
                term = _sa().SR(parts[0])
                if len(parts) > 1:
                    term += _sa().SR(parts[1]) * _sa().SR(_sa().I)
                for t, k in zip(self.atoms, exponents):
                    term *= t ** k
                q += term
            if n == 1 and content != 1 and len(powers) == 1:
                q = (q * content).expand()
                d = _sa().SR(1)
            d *= q.subs(restore) ** n
        return d


def _sr_associated(a, b, integral=False):
    """Whether a/b is a constant in QQ or QQ(I) (an integer if integral)."""
    if a._s == b._s:
        return True
    t = _sr_rational_form(a / b)[0]
    fractions = _SRFractions([t])
    c, powers = fractions.value(t)
    return not powers and (not integral or all(q.denominator == 1 for q in fractions._parts(c)))


def _sr_written_denominator(x, den):
    """The denominator den of x in the form that Sage prints when the terms
    of x have polynomial denominators. The caller compares the values."""
    fraction, restore = _sr_rational_form(x)
    factored = fraction.factor().denominator()
    if _sr_associated(factored.subs(restore), den, integral=True):
        den = factored
    # Keep a common denominator in its original form, e.g. x^2 - 1.
    if fraction._op()[0] == "add":
        raw = _sa().SR(1)
        for term in fraction.operands():
            raw = _sr_lcm(raw, term.denominator(), entry=True)
        scale = _sr_rational((raw / den).factor())
        if isinstance(scale, (int, _F)):
            if scale == 1:
                den = raw
            else:
                if raw._op()[0] == "add":
                    den = raw / scale
                if isinstance(scale, int):
                    # An integer in a product does not cancel against a sum.
                    numerator = (fraction * raw).factor().expand()
                    if numerator._op()[0] == "add" and raw._op()[0] != "add":
                        den = raw
    else:
        raw = fraction.denominator()
        if raw._s != den._s and raw._op()[0] == "add":
            # A numeric cancellation can change the content of a sum.
            scale = _sr_rational((raw / den).factor())
            if isinstance(scale, int):
                den = raw / scale
        elif raw._op()[0] == den._op()[0] == "mul" and raw.factor()._s == den._s:
            # Preserve products of sums unless factoring extracted content.
            if not isinstance(_sr_rational(den.operands()[0]), int):
                den = raw
    return den.subs(restore)


def _sr_den_factors(d):
    """Integer content and powers of the irreducible factors of d."""
    form, restore = _sr_rational_form(d)
    f = form.factor()
    content, powers = 1, {}
    for t in f.operands() if f._op()[0] == "mul" else [f]:
        t = t.subs(restore)
        n = _sr_rational(t)
        if isinstance(n, int):
            content = n
            continue
        if t._op()[0] == "pow":
            base, p = t.operands()
            exponent = _sr_rational(p)
            if isinstance(exponent, (int, _F)):
                powers[base] = exponent
                continue
        powers[t] = 1
    return content, powers, {restore.get(v, v) for v in form.variables()}


def _sr_sum_content(d, factors, shared, common, entry, initial=None):
    """Content visible when taking a product's factors out of a sum."""
    # In Sage 10.10 probes the first shared variable in descending order
    # determines the coefficient comparison. Dividing a univariate sum
    # leaves a sum, whose scalar is invisible to the integer gcd.
    symbols = [v for v in d.variables() if v in shared]
    if not symbols:
        return common if shared else 1
    v = symbols[-1]
    if not any(t._op()[0] == "add" and set(t.variables()) - {v} for t in factors):
        # Preserve the product content of a previously accumulated
        # independent factor when the remaining sum is univariate.
        return common if initial is not None and len(symbols) > 1 else 1

    # An unexhausted power leaves a product with an exposed integer.
    # Exhausting a higher power leaves a sum. A linear factor instead
    # extracts the coefficient of the lowest power of the other variables.
    if factors[v] > shared[v]:
        return common
    if factors[v] != 1:
        return 1
    if entry:
        return common
    if initial is not None and any(t._op()[0] == "symbol" and t not in shared for t in factors):
        # An independent monomial in the leading entry carries its
        # product content through rescaling. A later expanded sum has
        # already absorbed that scalar.
        return common if isinstance(_sr_rational((d / initial).factor()), (int, _F)) else 1
    coeff = d.coefficient(v)
    for u in coeff.variables():
        terms = coeff.operands() if coeff._op()[0] == "add" else [coeff]
        coeff = coeff.coefficient(u, min(t.degree(u) for t in terms))
    c = _sr_rational(coeff)
    return abs(c) if isinstance(c, int) and c else common


def _sr_lcm(d, den, entry=False, initial=None):
    """Combine denominators, using polynomial cofactors within a sum."""
    one = _sa().SR(1)
    if d._s == one._s:
        return den
    if den._s == one._s or d._s == den._s:
        return d
    a, left, vars_d = _sr_den_factors(d)
    b, right, vars_den = _sr_den_factors(den)
    # An integer does not divide a sum in the symbolic gcd, even when
    # it divides every coefficient. Two sums in the same variables can
    # share content, and proportional sums keep the latter representative.
    add_d = d._op()[0] == "add"
    add_den = den._op()[0] == "add"
    gcd = one
    shared = {}
    for base in left.keys() & right.keys():
        m, n = left[base], right[base]
        # A bare base divides any power of itself, including a root.
        power = 1 if m == 1 or n == 1 else min(m, n)
        shared[base] = power
        gcd *= base ** power
    # Sage 10.10 is nondeterministic and sometimes inconsistent here.
    # Up to rational content the exact LCM D0 is d*den/gcd. Correctness
    # requires D*M polynomial and D/D0 a nonzero rational. Select the
    # modal shape from the input factors where the samples agree up to
    # constants, otherwise keep the canonical factored LCM.
    common = _math.gcd(a, b)
    if any(t._op()[0] != "symbol" for t in vars_d | vars_den):
        # The polynomial coefficient comparison does not apply to
        # restored roots or function calls. Keep their formal factors.
        if (add_d or add_den) and not shared and not (add_d and add_den and vars_d == vars_den):
            common = 1
    elif add_d and add_den:
        # Addition pairs terms symmetrically. In a matrix fold the
        # accumulated sum must already contain the new sum's variables.
        overlap = vars_d == vars_den if entry else vars_d >= vars_den
        if not shared and not overlap:
            common = 1
    elif add_d:
        # Raising a shared variable's power after a multivariate sum
        # can lose that power in the observed ordered fold. Take the
        # maximum multiplicity directly, retaining every other factor.
        if not entry and len(vars_d) > 1 and len(right) == 1 and shared:
            base, power = next(iter(right.items()))
            if base in vars_d and power > shared[base]:
                left[base] = power
                D0 = _sa().SR(_math.lcm(a, b))
                for t, n in left.items():
                    D0 *= t ** n
                return D0
        common = _sr_sum_content(d, left, shared, common, entry, initial)
    elif add_den:
        common = _sr_sum_content(den, right, shared, common, entry)
    elif shared and (not entry or (left != shared and right != shared)):
        # A lone sum left in a product absorbs its scalar. Addition
        # compares both cofactors of incomparable products symmetrically.
        # A matrix fold compares the longer product first (left on ties).
        other = right if len(left) >= len(right) else left
        for factors in (left, right) if entry else (other,):
            rest = [t for t, n in factors.items() if shared.get(t) != n]
            if len(rest) == 1 and rest[0]._op()[0] == "add" and factors[rest[0]] == 1:
                common = 1

    scalar = _sa().SR(a * b) / common
    if not entry:
        # When a sum divides the other expression, keep the original multiple.
        if add_d and left == shared and (add_den or right != shared):
            return den
        if add_den and right == shared:
            return d if add_d else _math.lcm(a, b) * (d / a)

    u, v = d / a, den / b
    if entry and shared and (add_d or add_den):
        # Sage 10.10 is nondeterministic here. Choose the most frequent
        # observed form, breaking ties by smallest integer content. For
        # a multivariate sum paired with a power of one shared variable
        # this keeps the expanded sum and uses the full integer gcd.
        if add_d != add_den:
            if add_den:
                u, v, vars_d, vars_den = v, u, vars_den, vars_d
            if len(vars_d) > 1 and len(vars_den) == 1 and next(iter(vars_den)) in shared:
                return _math.lcm(a, b) * (u * (v / gcd).factor())
        else:
            # Keep a divisible sum intact. For incomparable sums divide
            # the one with fewer variables first. Break remaining ties
            # by primitive form, in reverse order for univariate sums.
            if left == shared or right == shared:
                return scalar * (v if left == shared else u)
            if len(vars_d) != len(vars_den):
                divide_right = len(vars_den) < len(vars_d)
            elif len(vars_d) == 1:
                divide_right = v._s < u._s
            else:
                divide_right = v._s > u._s
            if divide_right:
                u, v, vars_d = v, u, vars_den
        cofactor = (u / gcd).factor()
        if len(vars_d) == 1:
            cofactor = cofactor.expand()
        return scalar * (cofactor * v)
    return scalar * (u * v / gcd)


def common_denominator(entries):
    """The least common denominator of symbolic entries.

    Its value is computed first: the reduced denominators over a polynomial
    ring and their least common multiple. A form read off the entries as they
    are written is printed when it has that value, up to a rational factor;
    otherwise the factored one is."""
    names = {n for x in entries for n in x._names()}
    replace, restore = {}, {}
    forms = [_sr_rational_form(x, names, replace, restore)[0] for x in entries]
    fractions = _SRFractions(forms)
    # sqrt(x) and x are independent generators, so the maximum of exponents
    # is not the least multiple of roots: they keep Sage's rule in _sr_lcm.
    roots = any(t._op()[0] == "pow" for t in restore.values())
    one = d = _sa().SR(1)
    initial = None
    content, powers = 1, {}
    for x, form in zip(entries, forms):
        n, factors = value = fractions.denominator(form)
        den = fractions.expression(value, restore)
        written = _sr_written_denominator(x, den) if factors else den
        if _sr_associated(written, den, integral=True):
            den = written
        content = _math.lcm(content, n)
        for p, k in factors.items():
            powers[p] = max(k, powers.get(p, 0))
        written = _sr_lcm(d, den, initial=initial)
        least = fractions.expression((content, powers), restore)
        d = written if roots or _sr_associated(written, least) else least
        if initial is None and d._s != one._s:
            initial = d
    return d
