"""null(A, 'rational'): the null space's basis from the reduced row echelon form (lib/_matlab_linalg.py calls it).

Written from public sources, MathWorks' pages null (the basis, and null(ones(3),'r') = [-1 -1; 1 0; 0 1]) and rref
(partial pivoting; default tolerance max(size(A))*eps*norm(A,inf), a column whose largest element is below it is zeroed),
www.mathworks.com/help/matlab/ref/.  The rest is derived here.  Sagebrush's own rules: a matrix of integers, all above
that tolerance, is reduced exactly; eps is that of A's class; an exactly zero column is always negligible.

Why the exact elimination stays in the integers: let B be the block of A in the pivot rows and columns so far, d = +-det(B)
and R the matrix after the Gauss-Jordan steps on them.  The pivot rows of d*R are d*inv(B) = +-adj(B), an integer matrix,
times those rows of A, and its other rows are integer minors.  A step with pivot p and factor f gives
(p*row_i - f*row_r)/d, a row of the next such matrix, so the division leaves no remainder.  The same holds for Gaussian
integers.
"""

import numpy as np

import _matlab_pow2 as _pow2


def _floating(value, name, allow_complex=True):
    a = np.asarray(value)
    kinds = (np.float32, np.float64)
    if allow_complex:
        kinds += (np.complex64, np.complex128)
    if a.dtype.type not in kinds:
        wanted = "real or complex" if allow_complex else "real"
        raise ValueError(f"{name} must be a {wanted} single or double array")
    return a


def _is_single(a):
    return a.dtype.type in (np.float32, np.complex64)


# Most scalar updates (m*n*min(m,n)) spent on exact integer elimination.
_EXACT_WORK = 200_000


class _GaussInt:
    """A Gaussian integer: just the operations _exact_basis needs."""

    __slots__ = ("re", "im")

    def __init__(self, re, im):
        self.re, self.im = re, im

    def __bool__(self):
        return bool(self.re or self.im)

    def __mul__(self, o):
        return _GaussInt(self.re * o.re - self.im * o.im,
                         self.re * o.im + self.im * o.re)

    def __sub__(self, o):
        return _GaussInt(self.re - o.re, self.im - o.im)

    def _over(self, o):
        norm = o.re * o.re + o.im * o.im
        return (self.re * o.re + self.im * o.im,
                self.im * o.re - self.re * o.im, norm)

    def __floordiv__(self, o):  # used only where the quotient is exact
        re, im, norm = self._over(o)
        return _GaussInt(re // norm, im // norm)

    def __truediv__(self, o):
        re, im, norm = self._over(o)
        return complex(re / norm, im / norm)


def _exact_basis(a):
    """Basis from the exact reduced echelon form of an integer matrix.

    Kept throughout: rows = last * R, where R is A after Gauss-Jordan steps
    on the pivots so far and last is +-det(B), B the block of A in the pivot
    rows and columns.  A step on pivot p = last*R[r][col] turns R[i] into
    R[i] - R[i][col]/R[r][col]*R[r]; times the new last = p, that is
    (p*rows[i] - f*rows[r])/last, and rows[r] itself does not change.
    The division is exact: the pivot rows of R are inv(B)*A[pivot rows] and the
    others a Schur complement, and det(B)*inv(B) = adj(B) is an integer matrix.
    At the end R = rows/last; each quotient is rounded once.
    """
    m, n = a.shape
    if np.iscomplexobj(a):
        rows = [[_GaussInt(int(v.real), int(v.imag)) for v in row] for row in a]
        last = _GaussInt(1, 0)
    else:
        rows = [[int(v) for v in row] for row in a]
        last = 1
    pivots = []
    for col in range(n):
        r = len(pivots)
        found = next((i for i in range(r, m) if rows[i][col]), None)
        if found is None:
            continue
        rows[r], rows[found] = rows[found], rows[r]
        top = rows[r]
        p = top[col]
        for i in range(m):
            if i != r:
                f = rows[i][col]
                rows[i] = [(p * x - f * y) // last
                           for x, y in zip(rows[i], top)]
        last = p
        pivots.append(col)

    free = [c for c in range(n) if c not in pivots]
    z = np.zeros((n, len(free)), np.result_type(a.dtype, np.float64))
    for k, c in enumerate(free):
        z[c, k] = 1
        for i, pc in enumerate(pivots):
            if rows[i][c]:
                z[pc, k] = -(rows[i][c] / last)
    return z


def _float_basis(a, tol):
    """Echelon form with partial pivoting, then back substitution.

    Only the rows below a pivot are eliminated; row operations keep the null
    space.  In the echelon form U, row i involves only pivots[i] and later
    columns, so U*Z = 0 with the free variables given is solved from the last
    row up, one pivot variable at a time.
    """
    m, n = a.shape
    u = a.copy()
    pivots = []
    for col in range(n):
        r = len(pivots)
        if r == m:
            break
        size = np.abs(u[r:, col])
        k = int(np.argmax(size))
        # An exactly zero column is negligible whatever the tolerance.
        if size[k] == 0 or size[k] < tol:
            u[r:, col] = 0
            continue
        if k:
            u[[r, r + k]] = u[[r + k, r]]
        factors = u[r + 1:, col] / u[r, col]
        u[r + 1:, col + 1:] -= factors[:, None] * u[r, col + 1:]
        u[r + 1:, col] = 0
        pivots.append(col)

    free = [c for c in range(n) if c not in pivots]
    z = np.zeros((n, len(free)), u.dtype)
    z[free, range(len(free))] = 1
    for i in reversed(range(len(pivots))):
        # Row i of U*Z = 0; z[pivots[i]] is still zero and does not contribute.
        z[pivots[i]] = -(u[i] @ z) / u[i, pivots[i]]
    return z


def null_rational(A, tol=None):
    """Basis Z of the null space of A, from its reduced row echelon form.

    Page: www.mathworks.com/help/matlab/ref/null.html ("rational"); default
    tolerance and the test for a negligible column: .../ref/rref.html.

    One column per non-pivot column of A, in order, with 1 in that variable and
    0 in the other free ones, as in the page's ones(3) example.  Without `tol`, a
    matrix of integers that are all above the page's default tolerance is
    reduced exactly.  Otherwise a column is negligible when its largest
    candidate pivot is below tol (default max(size(A))*eps*norm(A,inf), eps of
    A's class).
    """
    A = _floating(A, "A")
    if A.ndim != 2:
        raise ValueError("A must be a matrix")
    if not np.isfinite(A).all():
        raise ValueError("null(A,\"rational\"): A must not contain NaN or Inf")
    if tol is not None:
        tol = np.asarray(tol)
        if tol.size != 1 or tol.dtype.kind not in "iuf" or not tol.item() >= 0:
            raise ValueError("tol must be a real nonnegative scalar")
        tol = float(tol.item())
    m, n = A.shape
    if m == 0 or n == 0:
        return np.eye(n, dtype=A.dtype)

    work = A.astype(np.complex128 if np.iscomplexobj(A) else np.float64)
    # A power of two brings the largest part into [1/2, 1): the basis does not
    # change, and neither the norm nor the elimination can overflow early.
    top = max(np.abs(work.real).max(), np.abs(work.imag).max())
    shift = _pow2.exponent(top)
    scaled = _pow2.ldexp(work.real, -shift)
    if np.iscomplexobj(A):
        scaled = scaled + 1j * _pow2.ldexp(work.imag, -shift)

    eps = float(np.finfo(A.dtype).eps)
    exact = False
    with np.errstate(over="ignore", under="ignore", invalid="ignore"):
        if tol is None:
            limit = max(m, n) * eps * float(np.abs(scaled).sum(axis=1).max())
            exact = (_pow2.ldexp(limit, shift) < 1
                     and m * n * min(m, n) <= _EXACT_WORK
                     and bool((work == np.round(work)).all()))
        else:
            limit = float(_pow2.ldexp(tol, -shift))
            kept = (_pow2.ldexp(scaled.real, shift) == work.real) & (
                _pow2.ldexp(scaled.imag, shift) == work.imag)
            if limit < 1e-290 and not kept.all():
                raise ValueError("null(A,\"rational\"): the entries of A are "
                                 "too far apart in size for this tol")
        try:
            z = _exact_basis(work) if exact else _float_basis(scaled, limit)
        except OverflowError:
            z = np.array([np.inf])
        z = z.astype(A.dtype)
    if not np.isfinite(z).all():
        raise ValueError("null(A,\"rational\"): the basis overflows")
    return z + 0.0  # no negative zeros
