"""Linear algebra for matrices whose entries are symbolic expressions, on
plain lists of rows.  Loaded on first use by _sage_matrix_sr.

Sources: J. Hefferon, Linear Algebra, 4th edition (elimination, kernels,
Laplace's expansion, the adjugate); S. Berkowitz's method for the
characteristic polynomial, as M. Soltys describes it, arXiv math/0201315,
section 2.

Everything that depends on the kind of entry is asked of a context: zero,
one, expand(e), size(e), grew(total), inexact(e), value(e) and is_zero(e).
is_zero answers True, or False (e isn't zero near the points the context
tried), or None where it can't tell.  A pivot is an entry known not to be zero; where no
entry is known and one is undecided, the work stops with NotImplementedError.  The
inputs are never changed.
"""

from fractions import Fraction as _F

# (n*2^(n-1) for n = 10: the products of a determinant by minors)
_MINOR_PRODUCTS = 5120
# the relative size, for each row, below which a computed float is undecided
_GUARD = _F(1, 2**40)


def _undecided(column, rank):
    return NotImplementedError("cannot decide whether an entry in column %s is zero; the rank is at least %s" % (column, rank))


class _Work:
    """The size of the living entries together; ctx.grew refuses too large a one."""

    def __init__(self, ctx):
        self.ctx, self.total = ctx, 0

    def add(self, entries):
        s = sum(map(self.ctx.size, entries))
        self.total += s
        self.ctx.grew(self.total)
        return s


def _unit(n, ctx):
    return [[ctx.one if i == j else ctx.zero for j in range(n)] for i in range(n)]


# ---- floats

_NUL = (0, 0)


def _abs(v):
    """max(|re|, |im|), within a factor sqrt(2) of the absolute value."""
    return max(abs(v[0]), abs(v[1]))


def _mul(v, w):
    return (v[0] * w[0] - v[1] * w[1], v[0] * w[1] + v[1] * w[0])


class _Exact:
    """No float occurs: the context decides alone."""
    active = False

    def __init__(self, ctx):
        self.ctx = ctx

    def given(self, e):
        return None

    def is_zero(self, e, note):
        return self.ctx.is_zero(e)

    def inverse(self, p, note, q):
        return None

    def negated(self, note):
        return None

    def product(self, nx, ny, e):
        return None

    def sum(self, x, nx, nq, nr, y, e):
        return None


class _Floats:
    """A note (exact, guard, inexact) for each entry.

    exact: the value that exact arithmetic gives from the stored input
    numbers, or None when the entry is no plain number or depends on symbolic
    ones; guard: a computed number counts as nonzero only above this size
    (None: never); inexact: whether a float took part.  (The guard is a rule
    of ours against rounding errors as pivots, not a proof.)"""
    active = True

    def __init__(self, ctx, n):
        self.ctx, self.guard = ctx, n * _GUARD

    def given(self, e):
        return (self.ctx.value(e), 0, self.ctx.inexact(e))

    def is_zero(self, e, note):
        v = self.ctx.value(e)
        if v is None:
            return self.ctx.is_zero(e)
        exact, guard, _ = note
        if exact == _NUL or exact is None and v == _NUL:
            return True
        if exact is not None and exact == v:
            return False
        if guard is None or _abs(v) <= guard:
            return None
        if exact is not None and _abs(v) <= _abs((v[0] - exact[0], v[1] - exact[1])):
            return None
        return False

    def inverse(self, p, note, q):
        exact = note[0]
        if exact is not None:
            d = exact[0] * exact[0] + exact[1] * exact[1]
            exact = (exact[0] / d, -exact[1] / d)
        elif not note[2]:
            exact = self.ctx.value(q)
        return (exact, 0, note[2])

    def negated(self, note):
        return note if note[0] is None else ((-note[0][0], -note[0][1]),) + note[1:]

    def _note(self, e, exact, inexact, sizes):
        v = self.ctx.value(e)
        if v is None:
            return (None, 0, inexact)
        if not inexact:
            return (v, 0, False)
        if None in sizes:
            return (exact, None, True)
        return (exact, self.guard * max(map(_abs, sizes)), True)

    def product(self, nx, ny, e):
        """The note of the product e of two entries."""
        exact = _mul(nx[0], ny[0]) if nx[0] is not None and ny[0] is not None else None
        return self._note(e, exact, nx[2] or ny[2], [self.ctx.value(e)])

    def sum(self, x, nx, nq, nr, y, e):
        """The note of e = x + y with y = q*r."""
        exact = None
        if nx[0] is not None and nq[0] is not None and nr[0] is not None:
            p = _mul(nq[0], nr[0])
            exact = (nx[0][0] + p[0], nx[0][1] + p[1])
        return self._note(e, exact, nx[2] or nq[2] or nr[2], [self.ctx.value(x), self.ctx.value(y)])


# ---- elimination

class Elimination:
    """The Gauss-Jordan reduction of rows with pivots in the first ncols
    columns: M, the reduced rows, and pivots, the pivot columns."""

    def __init__(self, rows, ncols, ctx, notes=None, marks=None):
        self.ctx, self.work, self.ncols = ctx, _Work(ctx), ncols
        self.M, self.m = [list(r) for r in rows], len(rows)
        self.width = len(rows[0]) if rows else ncols
        self.notes = notes or (_Floats(ctx, max(self.m, self.width, 1)) if any(ctx.inexact(e) for r in rows for e in r) else _Exact(ctx))
        self.N = marks or [[self.notes.given(e) for e in r] for r in rows]
        self.sizes, self.pivots = [self.work.add(r) for r in self.M], []

    def zero(self, i, j):
        return self.notes.is_zero(self.M[i][j], self.N[i][j])

    def _changed(self, i):
        self.work.total -= self.sizes[i]
        self.sizes[i] = 0
        self.sizes[i] = self.work.add(self.M[i])

    def scale(self, r, j):
        """Divide row r by its entry in column j."""
        ctx, M, N, notes = self.ctx, self.M[r], self.N[r], self.notes
        p = M[j]
        q = ctx.one / p
        nq = notes.inverse(p, N[j], q)
        # (what is left of the pivot is known to be zero, though not always written as 0: it stays)
        for l in range(j, self.width):
            e = M[l] * q
            if l == j:
                M[l], N[l] = e if notes.active and ctx.value(e) == (1, 0) else ctx.one, notes.given(ctx.one)
            else:
                M[l], N[l] = e, notes.product(N[l], nq, e)
        self._changed(r)

    def clear(self, i, r, j):
        """Subtract a multiple of row r from row i: its entry in column j becomes 0."""
        ctx, notes = self.ctx, self.notes
        M, N, P, NP = self.M[i], self.N[i], self.M[r], self.N[r]
        q, nq = -M[j], notes.negated(N[j])
        for l in range(j, self.width):
            x, y = M[l], q * P[l]
            e = x + y
            if l == j:
                M[l], N[l] = e if notes.active and ctx.value(e) == _NUL else ctx.zero, notes.given(ctx.zero)
            else:
                note = notes.sum(x, N[l], nq, NP[l], y, e)
                if notes.active and note[0] == _NUL and note[2] and ctx.value(e) != _NUL:
                    e = ctx.zero   # (only rounding errors were left)
                M[l], N[l] = e, note
        self._changed(i)

    def swap(self, r, k):
        for L in (self.M, self.N, self.sizes):
            L[r], L[k] = L[k], L[r]

    def lift(self, r, k):
        """Move row k up to place r; the others keep their order."""
        for L in (self.M, self.N, self.sizes):
            L.insert(r, L.pop(k))

    def run(self, place=swap):
        r = 0
        for j in range(self.ncols):
            if r == self.m:
                break
            found, doubt = None, False
            for i in range(r, self.m):
                z = self.zero(i, j)
                if z is False:
                    found = i
                    break
                doubt = doubt or z is None
            if found is None:
                if doubt:
                    raise _undecided(j, r)
                continue
            place(self, r, found)
            self.scale(r, j)
            for i in range(self.m):
                if i != r and self.zero(i, j) is not True:
                    self.clear(i, r, j)
            self.pivots.append(j)
            r += 1
        return self


def rank(A, m, n, ctx):
    """The rank: any entry of the remaining block known not to be zero may be the pivot."""
    E = Elimination(A, n, ctx)
    r, columns, origin = 0, list(range(n)), list(range(n))   # (origin: the column numbers in A)
    while r < m and columns:
        found = doubt = None
        for j in columns:
            for i in range(r, m):
                z = E.zero(i, j)
                if z is False:
                    found = (i, j)
                    break
                if z is None and doubt is None:
                    doubt = j
            if found:
                break
        if not found:
            if doubt is not None:
                raise _undecided(origin[doubt], r)
            break
        i, j = found
        E.swap(r, i)
        # (the pivot's column to the front of the open ones: scale and clear then treat all of them)
        for L in (E.M, E.N):
            for row in L:
                row[r], row[j] = row[j], row[r]
        origin[r], origin[j] = origin[j], origin[r]
        columns = list(range(r + 1, n))
        if columns and r + 1 < m:
            E.scale(r, r)
            for i in range(r + 1, m):
                if E.zero(i, r) is not True:
                    E.clear(i, r, r)
        r += 1
    return r


# ---- determinant, characteristic polynomial, adjugate

def _signed(e, i):
    return -e if i % 2 else e


def _minors(A, n, ctx, expanded):
    """Laplace's expansion along the first column; equal minors are computed once."""
    work, known = _Work(ctx), {}

    def minor(rows):
        k = len(rows)
        j = n - k
        if k == 1:
            return A[rows[0]][j]
        if rows in known:
            return known[rows]
        s = ctx.zero
        for t, i in enumerate(rows):
            if not ctx.is_plain_zero(A[i][j]):
                # (the sign after the product, in which equal factors meet: -(x + 1)^2)
                s = s + _signed(A[i][j] * minor(rows[:t] + rows[t + 1:]), t)
        if expanded:
            s = ctx.expand(s)
        work.add([s])
        known[rows] = s
        return s

    return ctx.joined(minor(tuple(range(n))))


def determinant(A, n, ctx):
    """By minors up to n = 10, else by the characteristic polynomial: neither
    divides or needs to know whether an entry is zero."""
    if n == 0:
        return ctx.one
    if n * 2 ** (n - 1) <= _MINOR_PRODUCTS:
        return _minors(A, n, ctx, n > 3)
    return _signed(_characteristic(A, n, ctx, True)[n], n)


def _characteristic(A, n, ctx, expanded=False):
    """The coefficients of det(x*I - A), the highest power first, expanded.
    Large products cancel in them: floats are taken as the exact numbers they
    are, and the results are rounded once."""
    if any(ctx.inexact(e) for r in A for e in r):
        A, other, rounded = ctx.unrounded(A)
        return [rounded(e) for e in _berkowitz(A, n, other, True)]
    return [ctx.expand(e) for e in _berkowitz(A, n, ctx, expanded)]


def _berkowitz(A, n, ctx, expanded=False):
    """The coefficients of det(x*I - A), the highest power first."""
    work, f = _Work(ctx), ctx.expand if expanded else (lambda e: e)

    def dot(u, v):
        s = ctx.zero
        for x, y in zip(u, v):
            s = s + x * y
        return s

    q, size = [ctx.one], 0
    for a in range(n - 1, -1, -1):   # (the block of the last k = n - a rows and columns)
        k, used = n - a, 0
        R, w = A[a][a + 1:], [A[i][a] for i in range(a + 1, n)]
        first, block = [ctx.one, -A[a][a]], [r[a + 1:] for r in A[a + 1:]]
        for t in range(k - 1):
            first.append(f(-dot(R, w)))
            if t < k - 2:
                w = [f(dot(r, w)) for r in block]
            used += work.add([first[-1]] + w)
        new = []
        for i in range(k + 1):
            s = ctx.zero
            for j in range(len(q)):
                if 0 <= i - j < len(first):
                    s = s + first[i - j] * q[j]
            new.append(f(s))
        s = work.add(new)
        work.total -= size + used
        q, size = new, s
    return q


def _cleaned(c, ctx):
    c = [ctx.expand(e) for e in c]
    return [ctx.zero if ctx.is_zero(e) else e for e in c]


def charpoly(A, n, ctx):
    """The coefficients of det(x*I - A), the constant term first."""
    A = [[ctx.expand(e) for e in r] for r in A]
    return _cleaned(_characteristic(A, n, ctx), ctx)[::-1]


def adjugate(A, n, ctx):
    """The transposed matrix of the cofactors: Horner's rule for the
    characteristic polynomial without its last coefficient, at A."""
    if n == 0:
        return []
    if any(ctx.inexact(e) for r in A for e in r):
        # (no cancellation but that of the cofactors themselves)
        if n * n * (n - 1) * 2 ** n > 4 * _MINOR_PRODUCTS:
            raise NotImplementedError("the adjugate of a %d x %d matrix with floating-point numbers is not available in sagebrush yet" % (n, n))
        H, work = [], _Work(ctx)
        for i in range(n):
            H.append([])
            for j in range(n):
                H[i].append(_signed(determinant([[e for l, e in enumerate(r) if l != i] for k, r in enumerate(A) if k != j], n - 1, ctx), i + j))
                work.add(H[i][-1:])
        return H
    c, work = _cleaned(_berkowitz(A, n, ctx)[:n], ctx), _Work(ctx)
    H, size = _unit(n, ctx), 0
    for k in range(1, n):
        new, s = [], 0
        for i in range(n):
            row = []
            for j in range(n):
                e = ctx.zero
                for l in range(n):
                    e = e + H[i][l] * A[l][j]
                row.append(e + c[k] if i == j else e)
            s += work.add(row)
            new.append(row)
        work.total -= size
        H, size = new, s
    return [[_signed(e, n - 1) for e in r] for r in H]


# ---- inverse, solutions, kernels

def _by_determinant(A, n, B, k, ctx, doubt):
    """adj(A)*B/det(A), or None for a zero determinant, where elimination
    ended with doubt; not for floats."""
    if any(ctx.inexact(e) for r in A for e in r):
        raise doubt
    d = determinant(A, n, ctx)
    z = ctx.is_zero(d)
    if z is None:
        raise doubt
    if z:
        return None
    H, q = adjugate(A, n, ctx), ctx.one / d
    X, work = [[ctx.zero] * k for _ in range(n)], _Work(ctx)
    for i in range(n):
        for j in range(k):
            for l in range(n):
                X[i][j] = X[i][j] + H[i][l] * B[l][j]
            X[i][j] = X[i][j] * q
            work.add([X[i][j]])
    return X


def inverse(A, n, ctx):
    """The inverse, None for a singular matrix."""
    unit = _unit(n, ctx)
    try:
        E = Elimination([r + u for r, u in zip(A, unit)], n, ctx).run()
    except NotImplementedError as doubt:
        return _by_determinant(A, n, unit, n, ctx, doubt)
    return [r[n:] for r in E.M] if len(E.pivots) == n else None


def solutions(A, m, n, B, k, ctx, check=True):
    """X with A*X = B, the free unknowns 0; None when there is none (noticed
    only with check)."""
    try:
        E = Elimination([a + b for a, b in zip(A, B)], n, ctx).run(Elimination.lift)
    except NotImplementedError as doubt:
        X = _by_determinant(A, n, B, k, ctx, doubt) if m == n else None
        if X is None:
            raise doubt
        return X
    r = len(E.pivots)
    if check:
        zeros = [(E.zero(i, j), j) for i in range(r, m) for j in range(n, n + k)]
        if any(z is False for z, _ in zeros):
            return None
        for z, j in zeros:
            if z is None:
                raise _undecided(j, r)
    X = [[ctx.zero] * k for _ in range(n)]
    for i, p in enumerate(E.pivots):
        X[p] = E.M[i][n:]
    return X


def kernel_basis(A, m, n, ctx, basis="echelon", admit=None):
    """A basis of the x with A*x = 0, as rows; basis "pivot": one vector for
    each free unknown, as elimination gives them.  admit(rows, columns) is
    called before the basis is built."""
    if m == 0:
        return _unit(n, ctx)
    E = Elimination(A, n, ctx).run()
    if admit:
        admit(n - len(E.pivots), n)
    notes, W, N = E.notes, [], []
    for f in range(n):
        if f in E.pivots:
            continue
        w = [ctx.zero] * n
        w[f] = ctx.one
        marks = [notes.given(e) for e in w]
        for i, p in enumerate(E.pivots):
            w[p], marks[p] = -E.M[i][f], notes.negated(E.N[i][f])
        W.append(w)
        N.append(marks)
    return Elimination(W, n, ctx, notes, N).run().M if W and basis == "echelon" else W
