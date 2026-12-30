"""The quadratic programs of MATLAB's quadprog that a special method solves faster than the two for all of them
(quadprog_active_set.py, quadprog_ipm.py):

- with bounds only, a large one: gradient projection and conjugate gradients (quadprog_bound_constrained.py).  They need only products
  with H, so that H can be a function here;
- with rows, a full H that is positive definite: the dual method of Goldfarb and Idnani (quadprog_goldfarb_idnani.py).

`quick` gives an answer only where it is a minimum by its own conditions, looked at here with the data as they were given; for all else, a
problem without a solution among them, it gives None, and one of the general methods decides."""

import numpy as np

# below this many variables (and rows) the active set method takes a few hundredths of a second, and is the more exact one
FEW = 200


class Answer:
    """x, y (the rows' multipliers, >= 0 at a lower side and <= 0 at an upper one), z (the bounds' ones, likewise), fun, violation,
    stationarity, iterations, steps (of conjugate gradients; None for the dual method)"""


def _full(M, m):
    """a matrix by columns as a full one with m rows"""
    v, start, row = M
    F = np.zeros((m, len(start) - 1))
    F[row, np.repeat(np.arange(len(start) - 1), np.diff(start))] = v
    return F


def _both(P):
    """(starts, rows, values) of a symmetric matrix from its upper triangle (values, starts, rows)"""
    v, start, row = P
    n = len(start) - 1
    col = np.repeat(np.arange(n), np.diff(start))
    off = row != col
    i, j = np.concatenate([row, col[off]]), np.concatenate([col, row[off]])
    order = np.argsort(j * n + i, kind="stable")
    return (np.concatenate([[0], np.cumsum(np.bincount(j, minlength=n))]).astype(np.uint32), i[order].astype(np.uint32),
            np.concatenate([v, v[off]])[order])


def quick(H, q, A, rl, ru, l, u, start, tol, sparse=False):
    """`Answer` for: minimize x'Hx/2 + q'x with rl <= Ax <= ru (each row an equation or without a lower side) and l <= x <= u, or
    None.  H: a full matrix, or if `sparse` its upper triangle as (values, starts, rows) by columns, and A likewise."""
    n, m = q.size, rl.size
    if m == 0:
        if n < FEW:
            return None
        # (a badly conditioned H takes more products than this, and then a general method gives the better x)
        h, most = (_both(H), 20000) if sparse else (np.ascontiguousarray(H), max(500, 3 * n))
        a, convex = bounded(h, q, l, u, start, min(tol, 1e-10), most) or (None, False)
        if not convex or a.status > CONVERGED:
            return None
        # (`gap` is a proved bound for what the objective can still fall by; a sparse factor to know more would cost what a general method does)
        return a if (a.gap <= 1e-6 * (1.0 + abs(a.fun)) if sparse else _near(H, a)) else None
    # (its steps are as many as constraints become active: with bounds for most of 1000 and more variables the interior point method is as
    # fast, and faster for 2000)
    if n + m < FEW or sparse and (4 * H[0].size < n * n or 10 * m < n):
        return None
    try:
        return _dual(_symmetric(H, n) if sparse else H, q, _full(A, m) if sparse else A, rl, ru, l, u, tol)
    except (ValueError, MemoryError):
        return None


def _symmetric(P, n):
    F = _full(P, n)
    return np.triu(F) + np.triu(F, 1).T


# ---------------------------------------------------------------- bounds only

CONVERGED = 1  # (of quadprog_bound_constrained.py, where 0 is optimal)


def _near(H, a):
    """whether x is within 1e-7 of the minimum: in units in which the diagonal of H is 1 the distance is at most |g| / w, where g is what is left of
    the gradient and w a number that all eigenvalues of H exceed"""
    d = np.diagonal(H)
    if not np.all(d > 0):
        return False
    unit = 1.0 / np.sqrt(d)
    left = float(np.linalg.norm((a.r - a.z) * unit))
    w = max(1e7 * left / (1.0 + float(np.max(np.abs(a.x) / unit))), 1e-12 * len(d))
    if not w < 1.0:
        return False
    M = H * unit * unit[:, None]
    M[np.arange(len(d)), np.arange(len(d))] = 1.0 - w
    try:
        np.linalg.cholesky(M)
    except np.linalg.LinAlgError:
        return False
    return True


def bounded(h, q, l, u, start, tol, products=10 ** 7):
    """(`Answer` with `status`, whether H counts as convex) without rows, or None where the kernel refuses the numbers or has no room.  h: as
    in quadprog_bound_constrained.solve; a function too"""
    from _packs import quadprog_bound_constrained as side
    try:
        a, convex = side.solve(h, q, l, u, start, tol, products)
    except (side.Refused, MemoryError):
        if callable(h):
            raise
        return None
    a.y, a.iterations, a.violation = np.zeros(0), a.rounds, 0.0
    a.z = np.where((a.x <= l) & (a.r > 0) | (a.x >= u) & (a.r < 0), a.r, 0.0)
    a.stationarity = float(np.max(np.abs(a.r - a.z), initial=0.0))
    return a, convex


# ---------------------------------------------------------------- rows, and a positive definite H

def _dual(H, q, A, rl, ru, l, u, tol):
    from _packs import quadprog_goldfarb_idnani as side
    d = np.diagonal(H)
    if not np.all(d > 0):
        return None
    tiny = (np.abs(H) < 1e-100) & (H != 0)
    if tiny.any():
        # (exp(-d^2) of a kernel matrix: entries this far below sqrt(h_ii h_jj) are 0 for every H that the kernel accepts, and it takes no
        # number below 1e-100)
        root = np.sqrt(d)
        H = np.where(tiny & (np.abs(H) <= 2.0 ** -200 * np.outer(root, root)), 0.0, H)
    # equations first: rows, and variables whose bounds agree; then -Ax >= -ru, x >= l and -x >= -u.  An infinite side is no constraint
    n = q.size
    even, less = np.flatnonzero(rl == ru), np.flatnonzero((rl != ru) & (ru < np.inf))
    fixed, below, above = np.flatnonzero(l == u), np.flatnonzero((l > -np.inf) & (l != u)), np.flatnonzero((u < np.inf) & (l != u))
    ends = np.cumsum([0, even.size, fixed.size, less.size, below.size, above.size]).tolist()
    single = lambda at, sign: (np.ones(at.size, dtype=np.int64), at, np.full(at.size, sign))
    C = tuple(np.concatenate(v) for v in zip(side._entries(A[even]), single(fixed, 1.0), side._entries(-A[less]), single(below, 1.0),
                                             single(above, -1.0)))
    if not side._mostly_zero(C, n):
        full = np.zeros((ends[-1], n))
        full[np.repeat(np.arange(ends[-1]), C[0]), C[1]] = C[2]
        C = full
    s = side.solve(H, -q, C, np.concatenate([ru[even], l[fixed], -ru[less], l[below], -u[above]]), ends[2])
    if s["status"] != side.OPTIMAL:
        return None
    a = Answer()
    a.x, a.y, a.z, a.steps = np.clip(s["x"], l, u), np.zeros(rl.size), np.zeros(n), None
    parts = [s["u"][i:j] for i, j in zip(ends, ends[1:])]
    a.y[even], a.z[fixed], a.y[less] = parts[0], parts[1], -parts[2]
    a.z[below] = parts[3]
    a.z[above] -= parts[4]
    a.fun, a.iterations = s["objective"], int(s["added"] + s["dropped"])
    if np.any(a.x != s["x"]):
        a.fun = float(a.x @ (H @ a.x) / 2 + q @ a.x)
    # the conditions of a minimum of a convex problem, each against the size of its own terms
    ax, off = A @ a.x, H @ a.x + q - A.T @ a.y - a.z
    a.violation = float(np.max(np.maximum(rl - ax, ax - ru), initial=0.0))
    a.stationarity = float(np.max(np.abs(off), initial=0.0))
    x, y = np.abs(a.x), np.abs(a.y)
    row, column = np.abs(A) @ x, np.abs(A).T @ y + np.abs(a.z) + np.abs(q)
    side_ = np.where(np.isfinite(ru), np.abs(ru), 0.0)
    good = (np.all(np.maximum(rl - ax, ax - ru) <= 1e-10 * (row + side_)) and np.all(np.abs(off) <= 1e-10 * (np.abs(H) @ x + column))
            and np.all(y * np.abs(ax - np.where(np.isfinite(ru), ru, 0.0)) <= 1e-10 * y * (row + side_))
            and np.all((a.z <= 0) | (a.x - l <= 1e-10 * x)) and np.all((a.z >= 0) | (u - a.x <= 1e-10 * x)))
    # (and the rows as the caller counts, too: where terms of 1e16 cancel, their rounding hides a row that is missed by 1)
    missed = np.maximum(rl - ax, ax - ru) > tol * (1.0 + side_)
    return a if good and not np.any(missed) else None
