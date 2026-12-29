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

Rule for single A (near=True in lib/_matlab.py's _qr_solve)
    A's values are single, a[j] = t[j] + e[j] with |e[j]| <= u |a[j]| in each
    entry, u = eps('single')/2, and the elimination is in double. If the exact
    column t[k] is the combination sum c[j] t[j] of the columns chosen before,
    then a[k] - sum c[j] a[j] = e[k] - sum c[j] e[j], so a[k]'s distance from
    their span, its norm below row j here, is at most u (|a[k]| + sum |c[j]|
    |a[j]|), in 2-norms of A's own columns (below 2^-126 an entry's rounding
    is up to 2^-150, half the spacing there, whatever its size): neither the
    number of rows nor the largest column enters. A column within that can't
    be told from a dependent one: it is left out, its variable 0, and the
    others go on. Any other column is independent of them, as the ones of a
    straight-line fit through 10000 points are, however long and large their
    neighbours. Double's own cutoff holds too.

Sagebrush's own additions: the stop at the first small entry (R(1:r,1:r) would
hold a negligible pivot otherwise), the floor for subnormal R(1,1), where
rounding errors stop shrinking, rank >= 1 for a nonzero matrix, the scaling by
powers of two, the substitution in numbers of unbounded range for data of very
wide range, and ValueError for NaN and Inf.
"""

import math

import numpy as np

import _matlab_pow2 as _pow2

__all__ = ["tolerance", "rank", "solve", "by_kernel"]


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


def _parts(M):
    return (M.real, M.imag) if M.dtype.kind == "c" else (M,)


def _within(M, low, high):
    """For each column: is every nonzero real or imaginary part of M between
    2**low and 2**high in magnitude?  False for NaN and Inf."""
    good = np.ones(M.shape[1], bool)
    for P in _parts(M):
        P = np.abs(P)
        good &= np.all((P == 0) | ((P >= 2.0**low) & (P <= 2.0**high)), axis=0)
    return good


def _magnitudes(M):
    """For each column of M, which has rows: the largest magnitude among its
    real and imaginary parts, and the smallest nonzero one (Inf if none)."""
    P = np.concatenate([np.abs(P) for P in _parts(M)])
    return P.max(axis=0), np.where(P == 0, np.inf, P).min(axis=0)


def _spread(high, low):
    """The difference of the binary exponents of two such magnitudes."""
    return _pow2.exponent(high) - _pow2.exponent(np.where(high == 0, 0, low))


def _substitute(T, C, dtype):
    """(Y, good): T Y = C in floating point, T and each column of C scaled near
    1 by a power of two.

    good[j] says that nothing in column j can have been lost by underflow or
    overflow: the factors of every product lie between 2**-400 and 2**400, those
    from T above 2**-301, and sums of such products do not underflow.
    """
    r, k = C.shape
    high, low = _magnitudes(T)
    if _spread(high.max(), low.min()) > 300:
        return np.zeros((r, k), dtype), np.zeros(k, bool)
    high, low = _magnitudes(C)
    good = _spread(high, low) <= 400
    er = _exponent(T)
    T = _ldexp(T, -er)
    ec = _pow2.exponent(high)
    Y = np.empty((r, k), dtype)
    nums = np.empty((r, k), dtype)
    with np.errstate(all="ignore"):
        Y[:] = _ldexp(C, -ec)
        for i in range(r - 1, -1, -1):
            nums[i] = Y[i] - T[i, i + 1:] @ Y[i + 1:]
            Y[i] = nums[i] / T[i, i]
        good &= _within(nums, -400, 400) & _within(Y, -400, 400)
        Y = _ldexp(Y, ec - er)
    return Y, good


# Numbers of unbounded range: pairs (f, e) for f * 2**e, with 1/2 <= |f| < 1 or
# f = 0, e = 0.  Each operation rounds once, to 53 bits, and never under- or
# overflows.

def _wide(f, e=0):
    d = np.asarray(_pow2.exponent(f), dtype=np.int64)
    return _pow2.ldexp(f, -d), np.where(f == 0, 0, d + e)


def _narrow(x):
    # Exponents outside +-5000 give 0 or Inf anyway.
    return _pow2.ldexp(x[0], np.clip(x[1], -5000, 5000))


def _mul(x, y):
    return _wide(x[0] * y[0], x[1] + y[1])


def _div(x, y):
    return _wide(x[0] / y[0], x[1] - y[1])


def _neg(x):
    return -x[0], x[1]


def _add(x, y):
    # A zero must not set the common exponent.
    e = np.where(x[0] == 0, y[1], np.where(y[0] == 0, x[1],
                                           np.maximum(x[1], y[1])))
    # A term more than 100 binary places down cannot change the rounded sum.
    f = sum(_pow2.ldexp(z[0], np.clip(z[1] - e, -100, 0))
            for z in (x, y))
    return _wide(f, e)


def _substitute_wide(T, C, dtype):
    """T Y = C by substitution, column by column of T, in numbers of unbounded
    range; only the final Y is rounded into the range of double.

    Real and imaginary parts have exponents of their own, so that a small part
    beside a large one is kept too.
    """
    Tr, Ti = _wide(T.real), _wide(T.imag)
    Yr, Yi = _wide(C.real), _wide(C.imag)

    def at(x, *index):
        return x[0][index], x[1][index]

    with np.errstate(over="ignore", under="ignore"):
        for i in range(T.shape[0] - 1, -1, -1):
            dr, di = at(Tr, i, i), at(Ti, i, i)
            yr, yi = at(Yr, i), at(Yi, i)
            if di[0] == 0:
                yr, yi = _div(yr, dr), _div(yi, dr)
            else:
                size = _add(_mul(dr, dr), _mul(di, di))
                yr, yi = (
                    _div(_add(_mul(yr, dr), _mul(yi, di)), size),
                    _div(_add(_mul(yi, dr), _neg(_mul(yr, di))), size))
            tr = at(Tr, slice(i), slice(i, i + 1))
            ti = at(Ti, slice(i), slice(i, i + 1))
            above = slice(i)
            nr = _add(_add(at(Yr, above), _neg(_mul(tr, yr))), _mul(ti, yi))
            ni = _add(_add(at(Yi, above), _neg(_mul(tr, yi))),
                      _neg(_mul(ti, yr)))
            for Y, y, new in ((Yr, yr, nr), (Yi, yi, ni)):
                for part in (0, 1):
                    Y[part][i] = y[part]
                    Y[part][above] = new[part]
        out = np.empty(C.shape, dtype)
        out.real = _narrow(Yr)
        if dtype.kind == "c":
            out.imag = _narrow(Yi)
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
    in double and rounded to single if R or C is of single class.  An entry of
    X outside the range of the class overflows to Inf or underflows; nothing
    under- or overflows on the way (_substitute, _substitute_wide).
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
        T, C = R[:r, :r], C[:r]
        if np.any(np.diagonal(T) == 0):
            raise ValueError("R has a zero among its first r diagonal entries")
        Y, good = _substitute(T, C, dtype)
        if not good.all():
            Y[:, ~good] = _substitute_wide(T, C[:, ~good], dtype)
        X[perm[:r]] = Y
    if single_r or single_c:
        with np.errstate(over="ignore", under="ignore"):
            X = X.astype(np.complex64 if dtype.kind == "c" else np.float32)
    return X[:, 0] if vector else X


def by_kernel(A, B, dt, ka):
    """A\\B by the same rules in compiled code, where it saves more than it takes to load; None for a small A, without
    the kernel's file, or for a B that isn't finite: _qr_solve's own loop then. ka: A was scaled by 2**ka, for the
    warning's tol."""
    m, n = A.shape
    if min(m, n) < 25 and m * n * min(m, n) < 100000:
        return None
    try:
        from _packs import leastsq_cod_lstsq as side
        r = side.mldivide(np.asarray(A, dtype=dt), np.asarray(B, dtype=dt))
    except ImportError:
        return None
    if r is None:
        return None
    if r[1] is not None:
        from _matlab import warning_
        warning_("Rank deficient, rank = %d, tol =  %e." % (r[1][0], math.ldexp(r[1][1], -ka)))
    return np.ascontiguousarray(r[0])
