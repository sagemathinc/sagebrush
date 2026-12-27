"""The numerical rank and the solution of A\\B for a dense rectangular A, from
the Householder QR factorization with column pivoting A[:, perm] = Q R
(lib/_matlab.py's _qr_solve makes it).

Written from public sources: MathWorks' pages lsqminnorm, decomposition,
double.mrdivide, double.mldivide, qr (www.mathworks.com/help/matlab/ref/),
systems-of-linear-equations and factorizations (.../help/matlab/math/);
LAPACK Users' Guide, "QR Factorization with Column Pivoting"
(netlib.org/lapack/lug/node42.html); LAPACK Working Note 176 (Drmac and
Bujanovic); Connolly and Higham, "Probabilistic rounding error analysis of
Householder QR factorization".

Rule for the rank (tolerance, rank)
    tol = max(m, n) * eps * |R(1,1)|
    r   = number of leading diagonal entries of R with |R(k,k)| > tol, stopping
          at the first that is not larger.
This is Sagebrush's rule; the printed values are the evidence.  The pages say
that the rank is the number of diagonal entries of R larger than tol and print
values of tol, but no formula.  The formula gives every value printed there
(1.153778e-15 for ones(3), 1.332268e-15 for [1 2 1; 0 0 0]', 1.072041e-14 for
[1 2 3; 4 5 9; 6 7 13]) and the one in Working Note 176, Example 2.4.
Why: the computed R is the exact factor of A + dA, where column j of dA has
about the size sqrt(m*n)*(eps/2)*norm(a_j) (Connolly and Higham, Theorem 1.1),
norm(a_j) <= |R(1,1)| with pivoting, and sqrt(m*n) <= max(m,n).  A diagonal
entry at or below tol can't be told from zero.

Rule for the solution (solve)
    The basic solution x = P [R11^-1 c1; 0] (LAPACK Users' Guide; MathWorks:
    "a basic solution with at most m nonzero components"), not the solution of
    minimum norm.

Sagebrush's own additions: the stop at the first small entry (R(1:r,1:r) would
hold a negligible pivot otherwise), the floor for subnormal R(1,1), where
rounding errors stop shrinking, rank >= 1 for a nonzero matrix, the scaling by
powers of two, and ValueError for NaN and Inf.
"""

import numpy as np

import _matlab_pow2 as _pow2

__all__ = ["tolerance", "rank", "solve"]


def _array(M, name):
    M = np.asarray(M)
    if M.dtype.kind not in "biufc":
        raise ValueError(f"{name} must be a numeric array")
    single = M.dtype in (np.float32, np.complex64)
    M = M.astype(np.complex128 if M.dtype.kind == "c" else np.float64)
    if not np.all(np.isfinite(M)):
        raise ValueError(f"{name} contains NaN or Inf")
    return M, single


def _exponent(M):
    """e with every real and imaginary part of M below 2**e in magnitude."""
    if M.size == 0:
        return 0
    return _pow2.exponent(max(np.abs(M.real).max(), np.abs(M.imag).max()))


def _ldexp(M, e):
    """M * 2**e, for real or complex M, with no intermediate overflow."""
    if M.dtype.kind != "c":
        return _pow2.ldexp(M, e)
    out = np.empty_like(M)
    out.real = _pow2.ldexp(M.real, e)
    out.imag = _pow2.ldexp(M.imag, e)
    return out


def _diagonal(m, n, R, single):
    """|diag(R)| * 2**-e, the exponent e, and whether the class is single."""
    if m < 0 or n < 0:
        raise ValueError("m and n must not be negative")
    k = min(m, n)
    R = np.asarray(R)
    if R.ndim != 2 or R.shape[1] != n or not k <= R.shape[0] <= max(m, k):
        raise ValueError("R must have n columns and from min(m, n) to m rows")
    # Entries below the diagonal belong to no triangular factor.
    R, is_single = _array(np.triu(R), "R")
    d = np.diagonal(R)[:k]
    e = _exponent(d)
    return np.abs(_ldexp(d, -e)), e, single or is_single


def _tolerance(m, n, d, e, single):
    if d.size == 0 or d[0] == 0:
        return 0.0
    info = np.finfo(np.float32 if single else np.float64)
    # The product is formed near 1 and scaled last: |R(1,1)| itself may
    # overflow when R(1,1) is complex, but tol is far below it.
    tol = float(_pow2.ldexp(max(m, n) * float(info.eps) * d[0], e))
    # Below realmin rounding errors stop shrinking with the data.
    return max(tol, max(m, n) * 2.0 ** (-149 if single else -1074))


def tolerance(m, n, R, single=False):
    """max(m, n) * eps * |R(1,1)|, as a float; 0 for a zero or empty matrix.

    eps is 2**-52, or 2**-23 when `single` is true or R is of single class.
    For |R(1,1)| below realmin the value is that at realmin (Sagebrush's rule).
    Raises ValueError if R contains NaN or Inf.
    """
    return _tolerance(m, n, *_diagonal(m, n, R, single))


def rank(m, n, R, single=False):
    """(r, tol): the numerical rank by the rule at the head of this module.

    R is min(m, n) by n or m by n, from QR with column pivoting.
    """
    d, e, single = _diagonal(m, n, R, single)
    tol = _tolerance(m, n, d, e, single)
    if d.size == 0 or d[0] == 0:
        return 0, tol
    small = np.flatnonzero(~(d > _pow2.ldexp(tol, -e)))
    r = int(small[0]) if small.size else d.size
    return max(r, 1), tol


def solve(R, perm, C, r):
    """The basic solution X of min ||A X - B||, given A[:, perm] = Q R, C = Q' B.

    perm is 0-based.  R(1:r,1:r) Y = C(1:r,:) is solved by back substitution;
    X[perm[:r]] = Y and the other n - r rows are exactly zero.  C may be a
    vector (then X is one) or a matrix, with at least r rows.  The work is done
    in double and rounded to single if R or C is of single class.  A solution
    outside the range of the class overflows to Inf.
    """
    R = np.asarray(R)
    if R.ndim != 2:
        raise ValueError("R must be a matrix")
    R, single_r = _array(np.triu(R), "R")
    C, single_c = _array(C, "C")
    n = R.shape[1]
    perm = np.asarray(perm)
    if perm.shape != (n,) or not np.array_equal(np.sort(perm), np.arange(n)):
        raise ValueError("perm must be a permutation of 0, ..., n-1")
    perm = perm.astype(np.intp)
    if not 0 <= r <= min(R.shape):
        raise ValueError("r must be between 0 and the smaller dimension of R")
    if C.ndim not in (1, 2) or C.shape[0] < r:
        raise ValueError("C must be a vector or a matrix with at least r rows")
    vector = C.ndim == 1
    if vector:
        C = C[:, None]

    dtype = np.result_type(R, C)
    X = np.zeros((n, C.shape[1]), dtype)
    if r:
        # Powers of two bring R and each column of C near 1: this changes no
        # digit and keeps the intermediate sums within the range.
        er = _exponent(R[:r])
        T = _ldexp(R[:r, :r], -er)
        if np.any(np.diagonal(T) == 0):
            raise ValueError("R has a zero among its first r diagonal entries")
        ec = [_exponent(C[:r, j]) for j in range(C.shape[1])]
        Y = np.empty((r, C.shape[1]), dtype)
        for j, e in enumerate(ec):
            Y[:, j] = _ldexp(C[:r, j], -e)
        for i in range(r - 1, -1, -1):
            Y[i] = (Y[i] - T[i, i + 1:] @ Y[i + 1:]) / T[i, i]
        with np.errstate(over="ignore", under="ignore"):
            for j, e in enumerate(ec):
                Y[:, j] = _ldexp(Y[:, j], e - er)
        X[perm[:r]] = Y
    if single_r or single_c:
        with np.errstate(over="ignore", under="ignore"):
            X = X.astype(np.complex64 if dtype.kind == "c" else np.float32)
    return X[:, 0] if vector else X
