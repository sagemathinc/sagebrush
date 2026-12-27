"""del2, corrcoef, sprand, normest, invhilb, magic and the few-point cases of
spline, for the MATLAB modules that register them.

Written from public sources, all of them read: MathWorks' documentation pages
(del2, corrcoef, cov, sprand, rand, normest, invhilb, magic, spline, mkpp);
https://hbiostat.org/bbr/corr.html section 8.2; https://dlmf.nist.gov/8.17,
/3.10 and /5.11; MathWorld's "Hilbert Matrix" and "Magic Square"; Wikipedia's
"Strachey method for magic squares".  Not consulted, and the basis of no step:
the books and papers those pages cite (Fornberg 1988, Fisher, Numerical Recipes,
Golub and Van Loan, Choi 1983, Kraitchik 1942, Rouse Ball 1911, de Boor); our
own derivations stand in the docstrings.  Where a page is silent the function
follows a rule of our own (design/matlab.md lists them) or raises
MatrixFunctionError.
"""
from collections import namedtuple
from statistics import NormalDist
import math

import numpy as np

from _matlab_linspace import MatrixFunctionError, _fail, _floating, _is_single, _times2, _to_single


#: Sparse matrix as triplets: 0-based rows and cols (column-major order, no
#: duplicates), values, and shape (m, n).
Sparse = namedtuple("Sparse", "rows cols vals shape")


def _count(n, name):
    """A nonnegative integer scalar."""
    a = np.asarray(n)
    if a.size != 1 or a.dtype.kind not in "biuf":
        _fail(f"{name} must be a real integer scalar")
    v = a.reshape(-1)[0].item()
    if not math.isfinite(v) or v != math.floor(v) or v < 0:
        _fail(f"{name} must be a nonnegative integer")
    return int(v)


def _power_scale(x):
    """The exponent e with max(|re|, |im|) of x in [2**(e-1), 2**e)."""
    top = np.abs(x.real).max()
    if np.iscomplexobj(x):
        top = max(top, np.abs(x.imag).max())
    return int(math.frexp(top)[1])


def _ldexp(x, e):
    if np.iscomplexobj(x):
        return _times2(x.real, e) + 1j * _times2(x.imag, e)
    return _times2(x, e)


# ------------------------------------------------------------------ del2

def _second_difference(u, spacing):
    """Second derivative along axis 0: three-point formula inside, linear
    extrapolation (in the coordinate) of those values to the two ends.
    3 points have one interior value, which then holds at the ends too; with 1
    or 2 points there is no second difference and the direction adds 0."""
    n = u.shape[0]
    s = np.asarray(spacing)
    if s.dtype.kind not in "biuf":
        _fail("del2: spacing must be real")
    s = s.astype(float)
    out = np.empty_like(u)
    if s.size == 1:
        h = float(s.reshape(-1)[0])
        if not math.isfinite(h) or h == 0:
            _fail("del2: spacing must be finite and nonzero")
        if n > 2:
            out[1:-1] = ((u[2:] + u[:-2]) - 2 * u[1:-1]) / h / h
        left = right = 1.0
    else:
        if s.size != max(s.shape) or s.size != n:
            _fail(f"del2: a coordinate vector here needs {n} elements")
        s = s.reshape(-1)
        h = np.diff(s)
        if not np.all(np.isfinite(h)) or not (np.all(h > 0) or np.all(h < 0)):
            _fail("del2: coordinates must be finite and strictly monotonic")
        if n > 2:
            hh = h.reshape((-1,) + (1,) * (u.ndim - 1))
            slope = np.diff(u, axis=0) / hh
            out[1:-1] = 2 * np.diff(slope, axis=0) / (hh[1:] + hh[:-1])
            left, right = h[0] / h[1], h[-1] / h[-2]
    if n < 3:
        return np.zeros_like(u)
    if n == 3:
        out[0] = out[2] = out[1]
        return out
    out[0] = out[1] + left * (out[1] - out[2])
    out[-1] = out[-2] + right * (out[-2] - out[-3])
    return out


def del2(U, *spacing):
    """Discrete Laplacian: https://www.mathworks.com/help/matlab/ref/del2.html

    L = (second derivative)/4 for a vector, (sum over the dimensions)/(2N) for
    N >= 2 dimensions.  Spacing: none (1), one scalar, or one entry per
    dimension in the order x (dimension 2), y (dimension 1), 3, ..., N; each a
    scalar or a coordinate vector.  Nonuniform points use the second derivative
    of the parabola through three points: the difference of the two slopes
    divided by the distance (h1+h2)/2 of the interval midpoints.
    """
    u = _floating(U, "U")
    if u.size == 0:
        return _to_single(u) if _is_single(U) else u     # the same size as U
    single = _is_single(U)
    shape = u.shape
    if u.size == max(shape, default=1):                     # a vector: 1-D
        if len(spacing) > 1:
            _fail("del2: a vector takes one spacing; the page does not settle more")
        L = _second_difference(u.reshape(-1), spacing[0] if spacing else 1.0) / 4
        L = L.reshape(shape)
    else:
        work = u
        while work.ndim > 2 and work.shape[-1] == 1:
            work = work[..., 0]
        N = work.ndim
        if len(spacing) <= 1:
            h = spacing[0] if spacing else 1.0
            if np.size(h) != 1:
                _fail("del2: a single spacing for a matrix must be a scalar")
            each = [h] * N
        elif len(spacing) == N:
            each = list(spacing)
        else:
            _fail(f"del2: give one spacing or {N} of them")
        axes = [1, 0] + list(range(2, N))
        total = np.zeros_like(work)
        for axis, h in zip(axes, each):
            d = _second_difference(np.moveaxis(work, axis, 0), h)
            total = total + np.moveaxis(d, 0, axis)
        L = (total / (2 * N)).reshape(shape)
    return _to_single(L) if single else L


# -------------------------------------------------------------- corrcoef

def _gamma_ratio(a):
    """Gamma(a + 1/2) / Gamma(a), a > 0."""
    if a < 200:
        return math.exp(math.lgamma(a + 0.5) - math.lgamma(a))
    # DLMF 5.11.13 and .15 with 1/2 and 0; the last two terms follow from
    # R(a) R(a+1/2) = a, which fixes each coefficient in turn.
    t = 1 / a
    return math.sqrt(a) * (1 + t * (-1/8 + t * (1/128 + t * (5/1024 - t * 21/32768))))


def _beta_fraction(x, a, b):
    """The continued fraction 1/(1 + d1/(1 + d2/(1 + ...))) of DLMF 8.17.22-23,
    by Steed's algorithm, DLMF 3.10.16-17, with every b equal to 1."""
    D = step = value = 1.0
    for k in range(1, 100000):
        m = k // 2
        if k % 2:
            t = -(a + m) * (a + b + m) * x / ((a + 2 * m) * (a + 2 * m + 1))
        else:
            t = m * (b - m) * x / ((a + 2 * m - 1) * (a + 2 * m))
        D = 1 / (1 + t * D)
        step *= D - 1
        value += step
        if abs(step) < 1e-17 * abs(value):
            return value
    _fail("corrcoef: the incomplete beta function did not converge")


def correlation_pvalue(r, N):
    """Two-sided p-value of r from N pairs under rho = 0.

    t = r*sqrt((N-2)/(1-r^2)) has Student's distribution with nu = N-2 degrees
    of freedom (https://hbiostat.org/bbr/corr.html, 8.2).  Substituting
    x = nu/(nu+t^2) = 1-r^2 in the integral of its density turns the two tails
    into I_x(nu/2, 1/2) (DLMF 8.17), so t itself is never formed.  NaN for
    N < 3, where no degree of freedom is left.
    """
    if N < 3:
        return math.nan
    r = abs(float(r))
    if math.isnan(r):
        return math.nan
    if r >= 1:
        return 0.0
    if r == 0:
        return 1.0
    a, x = (N - 2) / 2, (1 - r) * (1 + r)
    log_x = math.log(x) if r > 0.5 else math.log1p(-r * r)
    # x^a (1-x)^(1/2) / B(a,1/2), and Gamma(1/2) = sqrt(pi)
    front = math.exp(a * log_x) * r * _gamma_ratio(a) / math.sqrt(math.pi)
    if x < (a + 1) / (a + 2.5):
        p = front / a * _beta_fraction(x, a, 0.5)
    else:
        p = 1 - front / 0.5 * _beta_fraction(r * r, 0.5, a)
    return min(1.0, max(0.0, p))


def correlation_bounds(r, N, alpha=0.05):
    """Bounds of the 100*(1-alpha)% interval by Fisher's z transformation:
    tanh(atanh(r) -+ z(alpha/2)/sqrt(N-3)) (https://hbiostat.org/bbr/corr.html,
    8.2).  NaN for N < 4, where the standard error 1/sqrt(N-3) is undefined."""
    if N < 4:
        return math.nan, math.nan
    r = float(r)
    if math.isnan(r):
        return math.nan, math.nan
    if alpha == 0:
        return -1.0, 1.0
    if abs(r) >= 1:
        return r, r
    half = -NormalDist().inv_cdf(alpha / 2) / math.sqrt(N - 3)
    z = math.atanh(r)
    return min(r, math.tanh(z - half)), max(r, math.tanh(z + half))


def _unit_deviations(X):
    """Columns minus their means, scaled to 2-norm 1; NaN for a column that is
    constant or holds NaN or Inf."""
    U = np.full(X.shape, np.nan, dtype=X.dtype)
    for j in range(X.shape[1]):
        x = X[:, j]
        if x.size == 0 or not np.all(np.isfinite(x)) or np.all(x == x[0]):
            continue
        y = _ldexp(x, -_power_scale(x))          # exact, and no square overflows
        d = y - y.mean()
        d = d - d.mean()                         # removes the first mean's rounding
        U[:, j] = d / np.linalg.norm(d)
    return U


def _correlate(X):
    U = _unit_deviations(X)
    k = X.shape[1]
    R = np.empty((k, k), dtype=X.dtype)
    for i in range(k):
        for j in range(i, k):
            r = np.vdot(U[:, i], U[:, j])        # conjugates the first, as cov does
            if i == j:
                r = r if np.isnan(r) else 1.0
            elif abs(r) > 1:
                r = r / abs(r)
            R[i, j] = r
            R[j, i] = np.conj(r)
    return R


def corrcoef(A, B=None, *, alpha=0.05, rows="all", nargout=1, pvalue=None):
    """Correlation coefficients:
    https://www.mathworks.com/help/matlab/ref/corrcoef.html

    nargout 1: R; 2: (R, P); 3: (R, P, RL); 4: (R, P, RL, RU).  Columns are
    variables; two inputs are flattened.  ``pvalue(r, N)`` replaces the built-in
    p-value for N >= 3.  |r| is clipped to 1 and the diagonal is set to 1; a
    constant variable has NaN in its whole row and column, a constant vector
    alone gives NaN.
    """
    if nargout not in (1, 2, 3, 4):
        _fail("corrcoef: between one and four outputs")
    a_level = np.asarray(alpha)
    if a_level.size != 1 or a_level.dtype.kind not in "biuf" \
            or not 0 <= float(a_level.reshape(-1)[0]) <= 1:
        _fail("corrcoef: Alpha must be a number between 0 and 1")
    alpha = float(a_level.reshape(-1)[0])
    if rows not in ("all", "complete", "pairwise"):
        _fail("corrcoef: Rows must be 'all', 'complete' or 'pairwise'")
    X = _floating(A, "A")
    single = _is_single(A) or (B is not None and _is_single(B))
    special = None
    if B is not None:
        Y = _floating(B, "B")
        if X.shape != Y.shape:
            _fail("corrcoef: A and B must be the same size")
        if X.size == 0:
            if X.shape != (0, 0):
                _fail("corrcoef: of empty inputs the page settles only 0-by-0")
            special = np.full((2, 2), np.nan)
        elif X.size == 1:
            u, v = X.reshape(-1)[0], Y.reshape(-1)[0]
            special = math.nan if u == v or np.isnan(u) or np.isnan(v) else 1.0
        else:
            X = np.stack([X.reshape(-1, order="F"), Y.reshape(-1, order="F")], axis=1)
    else:
        if X.size == 0:
            _fail("corrcoef: the page does not define the result for one empty input")
        if X.size == 1:
            special = math.nan
        elif X.size == max(X.shape):
            X = X.reshape(-1, 1)
        elif X.ndim != 2:
            _fail("corrcoef: one input must be a vector or a matrix")
    if special is not None:
        if nargout == 1:
            return special
        # at most one observation: no statistic exists
        return (special,) + (np.full_like(special, np.nan)[()],) * (nargout - 1)

    missing = np.isnan(X)
    if rows == "complete":
        X = X[~missing.any(axis=1)]
    k = X.shape[1]
    counts = np.full((k, k), X.shape[0])
    if rows == "pairwise":
        R = np.empty((k, k), dtype=X.dtype)
        for i in range(k):
            R[i, i] = _correlate(X[~missing[:, i]][:, [i]])[0, 0]
            for j in range(i + 1, k):
                keep = ~(missing[:, i] | missing[:, j])
                r = _correlate(X[keep][:, [i, j]])
                R[i, j], R[j, i] = r[0, 1], r[1, 0]
                counts[i, j] = counts[j, i] = keep.sum()
    else:
        R = _correlate(X)
    if nargout == 1:
        out = [R]
    else:
        if np.iscomplexobj(R):
            if np.any(R.imag != 0):
                _fail("corrcoef: P, RL and RU are invalid for complex R")
            R = R.real
        P, RL, RU = (np.where(np.isnan(R), np.nan, 1.0) for _ in range(3))
        for i in range(k):
            for j in range(i + 1, k):
                r, N = R[i, j], int(counts[i, j])
                if np.isnan(r):
                    continue
                P[i, j] = P[j, i] = (pvalue or correlation_pvalue)(r, N) if N > 2 else np.nan
                if nargout > 2:
                    lo, hi = correlation_bounds(r, N, alpha)
                    RL[i, j] = RL[j, i] = lo
                    RU[i, j] = RU[j, i] = hi
        out = [R, P, RL, RU][:nargout]
    if single:
        out = [_to_single(o) for o in out]
    return out[0] if nargout == 1 else tuple(out)


# ---------------------------------------------------------------- sprand

def _sparse(rows, cols, vals, shape):
    rows, cols = np.asarray(rows, dtype=np.int64), np.asarray(cols, dtype=np.int64)
    order = np.lexsort((rows, cols))
    return Sparse(rows[order], cols[order], np.asarray(vals, dtype=float)[order], shape)


def _typed(S, typename):
    if typename == "double":
        return S
    # rounding may reach 1, which is outside the open interval of rand
    v = S.vals.astype(np.float32)
    v[(np.abs(S.vals) < 1) & (v == 1)] = np.nextafter(np.float32(1), np.float32(0))
    return S._replace(vals=v)


def _entries(source, k):
    """k uniform values in the open interval (0,1)."""
    v = np.array(source.doubles(k), dtype=float).reshape(-1)
    while (bad := np.flatnonzero(~((v > 0) & (v < 1)))).size:
        v[bad] = np.asarray(source.doubles(bad.size), dtype=float)
    return v


def _draw_index(u, n):
    return min(int(u * n), n - 1)


def sprand_pattern(S, source, typename="double"):
    """sprand(S): the pattern of S with uniform values on (0,1).
    S is a dense array or a Sparse.
    https://www.mathworks.com/help/matlab/ref/sprand.html"""
    _check_typename(typename)
    if isinstance(S, Sparse):
        nz = np.asarray(S.vals) != 0
        r, c, shape = np.asarray(S.rows)[nz], np.asarray(S.cols)[nz], tuple(S.shape)
    else:
        S = np.asarray(S)
        if S.ndim != 2:
            _fail("sprand: S must be a matrix")
        (c, r), shape = np.nonzero(S.T), S.shape
    out = _sparse(r, c, np.zeros(len(r)), shape)
    return _typed(out._replace(vals=_entries(source, len(r))), typename)


def _check_typename(typename):
    if typename not in ("double", "single"):
        _fail('typename must be "double" or "single"')


def sprand(m, n, density, source, rc=None, typename="double"):
    """sprand(m,n,density[,rc]): https://www.mathworks.com/help/matlab/ref/sprand.html

    ``source.doubles(k)`` gives k uniform doubles on (0,1).  Without rc,
    round(density*m*n) positions are drawn with replacement and each position
    hit gets one value, so somewhat fewer entries come out, as the page warns.
    With rc, a diagonal matrix of singular values is mixed by random plane
    rotations until the count is as near density*m*n as they bring it.
    """
    _check_typename(typename)
    m, n = _count(m, "m"), _count(n, "n")
    d = np.asarray(density)
    if d.size != 1 or d.dtype.kind not in "biuf" or not 0 <= float(d.reshape(-1)[0]) <= 1:
        _fail("sprand: density must be a number in [0,1]")
    target = round(float(d.reshape(-1)[0]) * m * n)
    if rc is None:
        rows = np.minimum((np.asarray(source.doubles(target), dtype=float) * m).astype(np.int64), m - 1)
        cols = np.minimum((np.asarray(source.doubles(target), dtype=float) * n).astype(np.int64), n - 1)
        places = np.unique(np.stack([cols, rows], axis=1), axis=0) if target \
            else np.zeros((0, 2), dtype=np.int64)
        out = _sparse(places[:, 1], places[:, 0], _entries(source, len(places)), (m, n))
        return _typed(out, typename)

    rc = np.asarray(rc)
    if rc.dtype.kind not in "biuf" or rc.size == 0 or rc.size != max(rc.shape, default=1):
        _fail("sprand: rc must be a real scalar or vector")
    rc = rc.astype(float).reshape(-1)
    if not np.all((rc >= 0) & (rc <= 1)):
        _fail("sprand: rc must lie in [0,1]")
    p = min(m, n)
    if p == 0:
        _fail("sprand: the page does not say what rc means for an empty matrix")
    if rc.size > p:
        _fail("sprand: rc may have at most min(m,n) values")
    if rc.size > 1:
        sigma = rc
    elif p == 1:
        sigma = np.ones(1)
    else:
        sigma = 1 - (1 - rc[0]) * np.arange(p) / (p - 1)
        sigma[-1] = rc[0]
    return _typed(_rotated_diagonal(m, n, sigma, target, source), typename)


def _rotated_diagonal(m, n, sigma, target, source):
    """Random plane rotations of rows and of columns applied to a scattered
    diagonal.  [c s; -s c] is orthogonal, so the singular values stay."""
    size = (m, n)
    at = [np.argsort(np.asarray(source.doubles(k), dtype=float), kind="stable").tolist()
          for k in size]
    # lines[0][i] is row i as {column: value}; lines[1][j] is column j
    lines = ({}, {})
    for i, j, s in zip(at[0], at[1], sigma.tolist()):
        if s:
            lines[0][i] = {j: s}
            lines[1][j] = {i: s}
    used = [list(lines[0]), list(lines[1])]
    count = len(used[0])
    for _ in range(1000 + 200 * (m + n)):
        if count >= target or count == 0 or m * n == 1:
            break
        u_axis, u_p, u_q, u_angle = (float(v) for v in source.doubles(4))
        axis = 0 if u_axis * (m + n) < m else 1
        if size[axis] == 1:
            axis = 1 - axis
        p = used[axis][_draw_index(u_p, len(used[axis]))]
        q = _draw_index(u_q, size[axis] - 1)
        q += q >= p
        a, b = lines[axis][p], lines[axis].get(q, {})
        both = sorted(a.keys() | b.keys())
        after = count + 2 * len(both) - len(a) - len(b)
        if after == count:
            continue
        if after - target > target - count:
            break
        c, s = math.cos(2 * math.pi * u_angle), math.sin(2 * math.pi * u_angle)
        if q not in lines[axis]:
            used[axis].append(q)
        x = {k: c * a.get(k, 0.0) + s * b.get(k, 0.0) for k in both}
        y = {k: c * b.get(k, 0.0) - s * a.get(k, 0.0) for k in both}
        lines[axis][p], lines[axis][q] = x, y
        for k in both:
            lines[1 - axis][k][p] = x[k]
            lines[1 - axis][k][q] = y[k]
        count = after
    entries = [(i, j, v) for i, row in lines[0].items() for j, v in row.items() if v]
    r, c, v = zip(*entries) if entries else ((), (), ())
    return _sparse(r, c, v, (m, n))


# --------------------------------------------------------------- normest

def normest(S, tol=1e-6):
    """(estimate, count) of the 2-norm by power iteration with S and S':
    https://www.mathworks.com/help/matlab/ref/normest.html

    Each estimate is norm(S*x) for a unit x, hence at most norm(S) up to
    rounding.  The estimates never fall: with y = S*x/norm(S*x) and
    z = S'*y/norm(S'*y), norm(S*z) >= y'*S*z = norm(S'*y) >= y'*S*x = norm(S*x).
    S is a dense matrix or a Sparse.  count is the number of products with S.
    An infinite entry gives Inf, a NaN gives NaN.
    """
    t = np.asarray(tol)
    if t.size != 1 or t.dtype.kind not in "biuf" or not float(t.reshape(-1)[0]) >= 0:
        _fail("normest: tol must be a nonnegative real number")
    tol = float(t.reshape(-1)[0])
    if isinstance(S, Sparse):
        single = _is_single(S.vals)
        vals, (m, n) = _floating(S.vals, "S").reshape(-1), S.shape
        r, c = np.asarray(S.rows), np.asarray(S.cols)
    else:
        single = _is_single(S)
        M = _floating(S, "S")
        if M.ndim < 2:
            M = M.reshape(1, -1)
        if M.ndim != 2:
            _fail("normest: S must be a matrix")
        vals, (m, n) = M.reshape(-1), M.shape

    def give(e, k):
        return (np.float32(e) if single else float(e)), k

    if np.isnan(vals).any():
        return give(math.nan, 0)
    if not np.all(np.isfinite(vals)):
        return give(math.inf, 0)
    if not vals.any():
        return give(0.0, 0)
    e = _power_scale(vals)
    vals = _ldexp(vals, -e)
    if isinstance(S, Sparse):
        def total(index, v, k):
            if np.iscomplexobj(v):
                return (np.bincount(index, v.real, k) + 1j * np.bincount(index, v.imag, k))
            return np.bincount(index, v, k)

        def times(x):
            return total(r, vals * x[c], m)

        def adjoint(y):
            return total(c, vals.conj() * y[r], n)
        square = np.abs(vals) ** 2
        row2, col2 = np.bincount(r, square, m), np.bincount(c, square, n)
    else:
        M = vals.reshape(m, n)
        MH = M.conj().T

        def times(x):
            return M @ x

        def adjoint(y):
            return MH @ y
        square = np.abs(M) ** 2
        row2, col2 = square.sum(axis=1), square.sum(axis=0)

    # Start: S' * w with fixed, unequal, positive weights w (a Weyl sequence).
    x = adjoint(0.5 + np.arange(1, m + 1) * ((math.sqrt(5) - 1) / 2) % 1.0)
    if not x.any():                              # the weights cancelled exactly
        x = adjoint((np.arange(m) == row2.argmax()).astype(float))
    x = x / np.linalg.norm(x)
    previous, count = -1.0, 0
    while True:
        y = times(x)
        count += 1
        estimate = float(np.linalg.norm(y))
        # In exact arithmetic the estimates never fall, so a fall is rounding.
        if previous >= 0 and estimate - previous <= tol * estimate:
            break
        previous = estimate
        x = adjoint(y)
        size = np.linalg.norm(x)
        if size == 0:
            break
        x = x / size
    best = max(estimate, previous, math.sqrt(row2.max()), math.sqrt(col2.max()))
    return give(_times2(best, e), count)


# --------------------------------------------------------------- invhilb

def _round_integer(v, bits, top):
    """The integer v rounded to `bits` significant bits, ties to even, as a
    float; infinite from 2**top on, as in IEEE 754."""
    a, shift = abs(v), abs(v).bit_length() - bits
    if shift > 0:
        q, rest = a >> shift, a & ((1 << shift) - 1)
        half = 1 << (shift - 1)
        a = (q + (rest > half or (rest == half and q & 1))) << shift
    f = math.inf if a.bit_length() > top else float(a)
    return -f if v < 0 else f


def invhilb(n, typename="double"):
    """Inverse Hilbert matrix: https://www.mathworks.com/help/matlab/ref/invhilb.html

    Entry (i,j) is (-1)^(i+j) (i+j-1) C(n+i-1,n-j) C(n+j-1,n-i) C(i+j-2,i-1)^2
    (https://mathworld.wolfram.com/HilbertMatrix.html, eq. 5), computed in
    integers and rounded once.
    """
    n = _count(n, "n")
    _check_typename(typename)
    bits, top = (53, 1024) if typename == "double" else (24, 128)
    H = np.zeros((n, n), dtype=np.float64 if typename == "double" else np.float32)
    for i in range(1, n + 1):
        for j in range(i, n + 1):
            v = ((i + j - 1) * math.comb(n + i - 1, n - j) * math.comb(n + j - 1, n - i)
                 * math.comb(i + j - 2, i - 1) ** 2)
            H[i - 1, j - 1] = H[j - 1, i - 1] = _round_integer(-v if (i + j) % 2 else v, bits, top)
    return H


# ----------------------------------------------------------------- magic

def _siamese(n):
    """Odd n: 1 in the middle of the top row, then up and to the right; below
    the last number when the cell is taken
    (https://mathworld.wolfram.com/MagicSquare.html).  A run of n numbers ends in a taken cell, so
    run q starts 2q rows below and q columns left of the first cell."""
    k = np.arange(n * n)
    run, step = k // n, k % n
    M = np.empty((n, n))
    M[(2 * run - step) % n, (n // 2 - run + step) % n] = np.arange(1, n * n + 1)
    return M


def _diagonal_exchange(n):
    """n = 4k: number the cells by rows and replace a by n^2+1-a on both
    diagonals of every 4-by-4 block (MathWorld, "Magic Square")."""
    M = np.arange(1, n * n + 1, dtype=float).reshape(n, n)
    i, j = np.indices((n, n)) % 4
    marked = (i == j) | (i + j == 3)
    M[marked] = n * n + 1 - M[marked]
    return M


def _strachey(n):
    """n = 4k+2: Strachey's method
    (https://en.wikipedia.org/wiki/Strachey_method_for_magic_squares): quarters A C / D B, then exchanges between upper and lower."""
    h, k = n // 2, (n - 2) // 4
    A = _siamese(h)
    upper = np.hstack([A, A + 2 * h * h])
    lower = np.hstack([A + 3 * h * h, A + h * h])
    change = np.zeros((h, n), dtype=bool)
    change[:, :k] = True
    change[k, 0], change[k, k] = False, k > 0    # the middle row's exception
    if k > 1:
        change[:, n - k + 1:] = True
    return np.vstack([np.where(change, lower, upper), np.where(change, upper, lower)])


def magic(n):
    """Magic square: https://www.mathworks.com/help/matlab/ref/magic.html

    n is reduced to floor(real(double(n(1)))) as the page says.
    """
    a = np.asarray(n)
    if a.dtype.kind in "US" and a.size and len(a.reshape(-1)[0]):
        first = a.reshape(-1)[0]
        v = float(first[0] if isinstance(first, bytes) else ord(first[0]))
    elif a.size and a.dtype.kind in "biufc":
        v = float(a.reshape(-1, order="F")[0].real)
    else:
        _fail("magic: n must be numeric and not empty")
    if not math.isfinite(v):
        _fail("magic: n must be finite")
    n = math.floor(v)
    if n < 0:
        _fail("magic: the page does not say what a negative order gives")
    if n == 0:
        return np.zeros((0, 0))
    if n % 2:
        return _siamese(n)
    return _strachey(n) if n % 4 else _diagonal_exchange(n)


# ------------------------------------------------------------ spline_few

def spline_few(x, y):
    """The piecewise polynomial of spline(x,y) for 2 or 3 points:
    https://www.mathworks.com/help/matlab/ref/spline.html

    Returns the page's pp fields as a dict: form, breaks, coefs (highest power
    first, in powers of the distance from the left break), pieces, order, dim.
    Without slopes: the line, or the parabola as one piece.  With n+2 values
    the first and last are the slopes at min(x) and max(x), and the cubic
    spline with those slopes comes out: one cubic for 2 points, two cubics with
    a continuous second derivative for 3.  With slopes s, steps h and divided
    differences d, the two second derivatives at the middle point are
    2(2 s2 + s1 - 3 d1)/h1 and 2(3 d2 - 2 s2 - s3)/h2; equating them gives s2.
    """
    single = _is_single(x, y)
    x = np.asarray(x)
    if x.dtype.kind not in "biuf" or x.size != max(x.shape, default=0) or x.size not in (2, 3):
        _fail("spline_few: x must be a real vector of 2 or 3 points")
    x = x.astype(float).reshape(-1)
    n = x.size
    Y = _floating(y, "y")
    if Y.size == 0 or Y.ndim == 0:
        _fail("spline_few: y must be a vector or an array")
    if Y.size == max(Y.shape):
        dim, Y = 1, Y.reshape(1, -1)
    else:
        dim = Y.shape[0] if Y.ndim == 2 else list(Y.shape[:-1])
        Y = Y.reshape(-1, Y.shape[-1], order="F")
    if Y.shape[1] not in (n, n + 2):
        _fail(f"spline_few: y needs {n} values, or {n + 2} with end slopes")
    if not np.all(np.isfinite(x)) or not np.all(np.isfinite(Y)):
        _fail("spline_few: x and y must be finite")
    slopes = None
    if Y.shape[1] == n + 2:
        slopes, Y = (Y[:, 0], Y[:, -1]), Y[:, 1:-1]
    order = np.argsort(x, kind="stable")
    x, Y = x[order], Y[:, order]
    h = np.diff(x)
    if not np.all(h > 0):
        _fail("spline_few: the elements of x must be distinct")
    d = np.diff(Y, axis=1) / h                   # first divided differences

    if slopes is None:
        if n == 2:
            pieces = [[d[:, 0], Y[:, 0]]]
        else:                                    # Newton's form, moved to x(1)
            second = (d[:, 1] - d[:, 0]) / (x[2] - x[0])
            pieces = [[second, d[:, 0] - second * h[0], Y[:, 0]]]
        breaks = x[[0, -1]]
    else:
        s = [slopes[0], slopes[1]]
        if n == 3:                               # equal second derivatives at x(2)
            u, v = h[1] / (x[2] - x[0]), h[0] / (x[2] - x[0])
            s.insert(1, (3 * (u * d[:, 0] + v * d[:, 1]) - u * s[0] - v * s[1]) / 2)
        pieces = []
        for i in range(n - 1):                   # cubic Hermite form
            left, right = (d[:, i] - s[i]) / h[i], (s[i + 1] - d[:, i]) / h[i]
            pieces.append([(right - left) / h[i], 2 * left - right, s[i], Y[:, i]])
        breaks = x
    # Our row order: the dim rows of piece 1, then those of piece 2
    coefs = np.vstack([np.stack(piece, axis=1) for piece in pieces])
    if single:
        breaks, coefs = _to_single(breaks), _to_single(coefs)
    return {"form": "pp", "breaks": breaks.reshape(1, -1), "coefs": coefs,
            "pieces": len(pieces), "order": coefs.shape[1], "dim": dim}


def few_slopes(x, y):
    """The derivatives at the points x of spline_few's polynomial, for y a list
    of numbers or of arrays (one per point): a list of the same kind."""
    y = np.asarray(y)
    pp = spline_few(np.asarray(x), y.reshape(len(x), -1).T)
    c, t = pp["coefs"], np.asarray(x, dtype=float) - x[0]
    d = [c[:, -2] + (2 * c[:, 0] * v if pp["order"] == 3 else 0) for v in t]
    return [v.reshape(y.shape[1:]) if y.ndim > 1 else v[0] for v in d]
