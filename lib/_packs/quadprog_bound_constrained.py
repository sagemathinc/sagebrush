"""Minimize x'Hx/2 + f'x for lb <= x <= ub, over the kernel of engine/algo-quadprog-bound-constrained, for quadprog_quick.py."""

import numpy as np
import _algos

OPTIMAL, CONVERGED, KKT, UNBOUNDED, NEARLY_UNBOUNDED, LIMIT, STALLED, NOT_FINITE = range(8)
_NEGATIVE = 3  # (of the kernel's four kinds of knowledge about convexity: a direction of negative curvature was found)
_ERRORS = {-10: "H, f and the start must be finite",
           -11: "H or f has a number other than 0 below 1e-150 or above 1e150 in size: rescale the problem",
           -12: "a lower bound is above its upper bound",
           -13: "H must be symmetric",
           -14: "the product with H isn't that of a symmetric matrix",
           -15: "an option is out of range",
           -16: "H has too many entries for the address space"}


class Refused(ValueError):
    """the kernel can't take the problem"""


class Answer:
    """x, r = Hx + f, status (above), fun, convex (False: H is known to be indefinite), ray (or None), products, steps, rounds"""


def _call(h, f, lb, ub, x0, tol, convex, products, tol_abs=0.0):
    """one run of the kernel; h: a square C-contiguous array, a tuple (starts, rows, values) or a function of a vector, with its
    diagonal as the attribute `diagonal` if that is known"""
    dense = starts = rows = values = diagonal = None
    functions = ()
    if callable(h):
        diagonal = h.diagonal
        functions = (lambda v: h(v[0]),)
    elif type(h) is tuple:
        starts, rows, values = h
    else:
        dense = h
    # arrays, numbers, function and results: the comment of SOLVE in engine/algos-quadprog/src/bound_constrained.rs
    got = _algos.call("quadprog", "bound_constrained", (dense, starts, rows, values, f, lb, ub, x0, diagonal),
                      (min(tol, 0.1), tol_abs, min(tol, 0.1), convex, products), functions)
    if type(got) is int:
        raise Refused(_ERRORS.get(got, "the kernel refused the problem"))
    a = Answer()
    a.x, a.r, numbers, ray = got
    status, convexity, a.fun, a.gap, a.products, a.steps, a.rounds = numbers.tolist()
    a.status, a.convex, a.ray = int(status), convexity != _NEGATIVE, ray if ray.size else None
    return a


def _columns(h):
    """the column of each entry of a sparse h"""
    return np.repeat(np.arange(h[0].size - 1), np.diff(h[0].astype(np.int64)))


def _diagonal(h, n):
    """h's diagonal; zeros where it isn't known"""
    if callable(h):
        return np.zeros(n) if h.diagonal is None else h.diagonal
    if type(h) is not tuple:
        return np.diagonal(h)
    d, on = np.zeros(n), h[1] == _columns(h)
    d[h[1][on]] = h[2][on]
    return d


def _settled(h, f, lb, ub, a):
    """whether the kernel stalled at a point whose projected gradient is, for each variable, no more than the rounding of the terms
    it is the sum of: x is then exact for a matrix whose entries differ from h's by 1e-14 of their size"""
    if a.status != STALLED or callable(h):
        return False
    x = np.abs(a.x)
    size = np.bincount(_columns(h), np.abs(h[2]) * x[h[1]], f.size) if type(h) is tuple else np.abs(h) @ x
    left = np.where((a.x <= lb) & (a.r > 0) | (a.x >= ub) & (a.r < 0), 0.0, np.abs(a.r))
    return bool(np.all(left <= 1e-14 * (size + np.abs(f))))


def _rounding(h, d):
    """how far below 0 d'hd can come out where it isn't: 1e-14 of the sizes of its terms, 1e-10 of them for a function"""
    a = np.abs(d)
    if callable(h):
        return 1e-10 * float(np.max(np.abs(h(d)), initial=0.0) * np.sum(a))
    if type(h) is tuple:
        return 1e-14 * float(np.sum(a[h[1]] * np.abs(h[2]) * a[_columns(h)]))
    return 1e-14 * float(a @ (np.abs(h) @ a))


def _factors(h, n):
    """whether a Cholesky factorization shows that h, a matrix, has no eigenvalue below 0: rows of zeros aside, h goes through in units
    in which its diagonal is 1, with 4e-16 (n + 10) less there, about what the factorization's own rounding can hide.  False says
    nothing.  A sparse one only where it is small: the factor of a large one can be full"""
    if callable(h) or type(h) is tuple and n > 1000:
        return False
    if type(h) is tuple:
        full = np.zeros((n, n))
        full[_columns(h), h[1]] = h[2]
        h = full
    d = np.diagonal(h)
    if np.any(d < 0):
        return False
    unit = np.where(d > 0, 1.0 / np.sqrt(np.where(d > 0, d, 1.0)), 0.0)
    if np.any(h[d == 0]):
        return False
    M = h * unit * unit[:, None]
    M[np.arange(n), np.arange(n)] = 1.0 - 4e-16 * (n + 10)
    try:
        np.linalg.cholesky(M)
    except np.linalg.LinAlgError:
        return False
    return True


def _descent(h, down, up, products, seed=1):
    """a direction d with d'hd < 0, d_j < 0 only where down and d_j > 0 only where up, or None: from a random start, which has
    a part in every direction of negative curvature, the kernel goes down to 0 only if there is none, where all directions are
    allowed.  Else it can miss one that is there: whether a cone has one is a hard question, and another start may find it"""
    n = down.size
    unit = np.ones(n)
    if callable(h):
        if h.diagonal is not None:
            unit = np.where(h.diagonal > 0, 1.0 / np.sqrt(np.where(h.diagonal > 0, h.diagonal, 1.0)), 1.0)
    else:
        # (in units in which the diagonal is about 1: powers of 2, so that nothing is rounded and H stays symmetric)
        d = _diagonal(h, n)
        most = float(np.max(d, initial=0.0))
        unit = np.exp2(-np.round(0.5 * np.log2(np.where(d > 0, d, most if most > 0 else 1.0))))
        h = (h[0], h[1], h[2] * unit[h[1]] * unit[_columns(h)]) if type(h) is tuple else np.ascontiguousarray(h * unit * unit[:, None])
    start = np.random.default_rng(seed).uniform(-1.0, 1.0, n)
    start = np.where(start < 0, np.where(down, start, -start), np.where(up, start, -start))
    scaled = not callable(h)
    if not scaled:
        start = start * unit
    size = float(np.sqrt(n)) if scaled else float(np.linalg.norm(h(start)))
    end = np.ones(n) if scaled else unit
    a = _call(h, np.zeros(n), np.where(down, -end, 0.0), np.where(up, end, 0.0), start, 1e-10, False, products, 1e-7 * size)
    # (with no linear part a value below 0 is the proof)
    if not 0.5 * _rounding(h, a.x) < -a.fun:
        return None
    return a.x * unit if scaled else a.x


def _falls(h, d, lb, ub):
    """d, or -d, without its parts towards finite bounds if d'hd < 0 for what is left (as a direction: the largest entry is 1): the
    objective falls without limit along it from every point of the box.  Or None"""
    for v in (d, -d):
        v = np.where(((v > 0) & (ub == np.inf)) | ((v < 0) & (lb == -np.inf)), v, 0.0)
        most = np.max(np.abs(v), initial=0.0)
        if not 0 < most < np.inf:
            continue
        v = v / most
        v[np.abs(v) < 1e-9] = 0.0
        if callable(h):
            w = h(v)
        elif type(h) is tuple:
            w = np.bincount(h[1], h[2] * v[_columns(h)], v.size)
        else:
            w = h @ v
        # (a matrix: the product is formed here in plain doubles, with up to n roundings in each sum)
        if v @ w < -(1.0 if callable(h) else 1.0 + 0.02 * v.size) * _rounding(h, v):
            return v
    return None


def _best(h, f, lb, ub, x0, tol, products):
    """(answer, whether H counts as positive semidefinite)"""
    n = f.size
    def run(start, convex):
        a = _call(h, f, lb, ub, start, tol, convex, products)
        if _settled(h, f, lb, ub, a):
            a.status = CONVERGED if a.convex else KKT
        return a

    def without_end(a, d):
        # (a function's products are only taken for right to 1e-10)
        a.status, a.ray, a.convex = NEARLY_UNBOUNDED if callable(h) else UNBOUNDED, d, False
        return a, False

    a = run(x0, False)
    if a.status == OPTIMAL or a.status == UNBOUNDED and not a.convex:
        return a, a.convex
    bend = None
    if a.convex and not _factors(h, n):
        bend = _descent(h, np.full(n, True), np.full(n, True), products)
    if a.convex and bend is None:
        if a.status == UNBOUNDED or a.status == NEARLY_UNBOUNDED:
            return a, True
        # (convex: said so, the kernel goes on until the value is right too, as far as the bounds let that be known)
        b = run(a.x, True)
        best = b if b.status in (OPTIMAL, CONVERGED, UNBOUNDED, NEARLY_UNBOUNDED) or a.status != CONVERGED else a
        best.steps, best.rounds, best.products = a.steps + b.steps, a.rounds + b.rounds, a.products + b.products
        return best, True
    # indefinite.  A direction of negative curvature that no bound ends: there is no least value, whatever point has been found
    down, up = lb == -np.inf, ub == np.inf
    if np.any(down | up) and a.status not in (UNBOUNDED, NEARLY_UNBOUNDED):
        d = None if bend is None else _falls(h, bend, lb, ub)
        for seed in range(1, 21 if n <= 500 and not callable(h) else 3):
            if d is not None:
                return without_end(a, d)
            d = _descent(h, down, up, products, seed)
            d = None if d is None else _falls(h, d, lb, ub)
        if d is not None:
            return without_end(a, d)
    # x must not be a saddle point.  Down from it where a direction that the active bounds allow has negative curvature
    while a.status in (OPTIMAL, CONVERGED, KKT):
        x, size = a.x, 1e-8 * np.max(np.abs(f) + np.abs(a.r), initial=0.0)
        firm = np.abs(a.r) > size
        d = _descent(h, (x > lb) & ~(firm & (x >= ub)), (x < ub) & ~(firm & (x <= lb)), products)
        if d is None:
            break
        ray = _falls(h, d, lb, ub)
        if ray is not None:
            return without_end(a, ray)
        if a.r @ d > 0 and np.all((x > lb) & (x < ub) | (d == 0)):
            d = -d
        with np.errstate(divide="ignore", invalid="ignore"):
            t = np.min(np.where(d > 0, (ub - x) / d, np.where(d < 0, (lb - x) / d, np.inf)))
        if t == np.inf:
            # (down as far as numbers go, to a bound that is finite or along a fall that couldn't be proved: x isn't the answer)
            a.status = NOT_FINITE
            break
        if not t > 0:
            break
        b = run(np.clip(x + t * d, lb, ub), False)
        b.steps, b.rounds, b.products = a.steps + b.steps, a.rounds + b.rounds, a.products + b.products
        if b.status in (UNBOUNDED, NEARLY_UNBOUNDED, NOT_FINITE):
            a = b
            break
        if not b.fun < a.fun:
            break
        a = b
    a.convex = False
    return a, False


def _without_dust(h, f):
    """h without numbers too small for the kernel (below 1e-150) that can't matter beside the others: the far entries of a
    Gaussian kernel matrix"""
    def dust(v):
        return (v != 0) & (np.abs(v) < 1e-150)
    values = h[2] if type(h) is tuple else h
    small = dust(values)
    if small.any():
        d = _diagonal(h, f.size)
        i, j = (h[1][small], _columns(h)[small]) if type(h) is tuple else np.nonzero(small)
        if np.all(np.minimum(d[i], d[j]) >= 1e-100):
            values = np.where(small, 0.0, values)
            h = (h[0], h[1], values) if type(h) is tuple else values
    return h


def solve(h, f, lb, ub, x0=None, tol=1e-8, products=10 ** 7):
    """minimize x'hx/2 + f'x for lb <= x <= ub (infinite where there is no bound), from x0 moved into the box: (Answer, whether h
    counts as positive semidefinite).  h: a symmetric matrix as a C-contiguous float64 array, as a tuple (column starts, row
    indices, values) with both triangles, or a function of a vector.  f, lb, ub and x0 are float64 vectors."""
    n = f.size
    if not callable(h):
        return _best(_without_dust(h, f), f, lb, ub, x0, tol, products)
    if n <= 2000:
        # (few enough products to know the matrix, for which every claim is proved on its entries)
        M = _matrix(h, n)
        return _best(M, f, lb, ub, x0, tol, products)
    if not hasattr(h, "diagonal"):
        h.diagonal = None
    a, convex = _best(h, f, lb, ub, x0, tol, products)
    if h.diagonal is None and a.status not in (OPTIMAL, CONVERGED, KKT):
        # (variables in very different units: that can look like no curvature at all until the diagonal is known)
        d, e = np.zeros(n), np.zeros(n)
        for j in range(n):
            e[j] = 1.0
            d[j] = h(e)[j]
            e[j] = 0.0
        h.diagonal = d
        a, convex = _best(h, f, lb, ub, x0, tol, products)
    return a, convex


def _matrix(h, n):
    M, e = np.zeros((n, n)), np.zeros(n)
    for j in range(n):
        e[j] = 1.0
        M[j] = h(e)
        e[j] = 0.0
    if not np.all(np.isfinite(M)):
        raise Refused(_ERRORS[-10])
    if np.max(np.abs(M - M.T), initial=0.0) > 1e-10 * np.max(np.abs(M), initial=0.0):
        raise Refused(_ERRORS[-14])
    return np.ascontiguousarray((M + M.T) / 2)
