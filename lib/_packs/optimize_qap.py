"""scipy.optimize.quadratic_assignment for Sagebrush, over the kernels of engine/algo-optimize-qap.

The arguments, their checks and messages and the results' types are those of SciPy 1.18.1's scipy/optimize/_qap.py (BSD
3-Clause, see NOTICE.md), and random numbers are drawn from the caller's generator in its order.  Where the two part:

- fun is the exact sum, rounded once.  A sum of integers that wraps around in SciPy (uint8 entries, say) is right here;
  one beyond the result's integer or float type is given as a float64.
- "2opt" exchanges two columns only where that improves the exact sum, SciPy where its rounded one says so.
- partial_match and partial_guess may be in any order; SciPy's results are wrong for some that aren't sorted by row.  A
  guess whose row or column is matched is left out, where SciPy fails or gives no permutation.
- "faq" on matrices with many equal entries (0/1 graphs above all) may give another permutation than SciPy, as often better
  as worse: rounding decides between equal steps in both.
- "faq" refuses tol=nan, and says the same of every infinite or NaN entry it can't use; entries whose products are beyond a
  float64 are no trouble unless fun is, an OverflowError.
"""

from operator import gt, index, lt

import numpy as np
import _algos

from scipy.optimize import OptimizeResult, _check_unknown_options


def method(name):
    name = name.lower()
    methods = {"faq": _quadratic_assignment_faq, "2opt": _quadratic_assignment_2opt}
    if name not in methods:
        raise ValueError(f"method {name} must be in {methods}.")
    return methods[name]


def _pairs(pairs, n, name, many):
    pairs = np.atleast_2d(np.array([[], []]).T if pairs is None else pairs).astype(int)
    msg = None
    if pairs.shape[0] > n:
        msg = f"`{name}` can have only as {many} as there are nodes"
    elif pairs.shape[1] != 2:
        msg = f"`{name}` must have two columns"
    elif pairs.ndim != 2:
        msg = f"`{name}` must have exactly two dimensions"
    elif (pairs < 0).any():
        msg = f"`{name}` must contain only positive indices"
    elif (pairs >= n).any():
        msg = f"`{name}` entries must be less than number of nodes"
    elif len(set(pairs[:, 0].tolist())) != len(pairs) or len(set(pairs[:, 1].tolist())) != len(pairs):
        msg = f"`{name}` column entries must be unique"
    if msg is not None:
        raise ValueError(msg)
    return pairs


def _input(A, B, partial_match):
    A = np.atleast_2d(A)
    B = np.atleast_2d(B)
    if partial_match is not None:  # (what can't be read as integers is said first)
        partial_match = np.atleast_2d(partial_match).astype(int)
    msg = None
    if A.shape[0] != A.shape[1]:
        msg = "`A` must be square"
    elif B.shape[0] != B.shape[1]:
        msg = "`B` must be square"
    elif A.ndim != 2 or B.ndim != 2:
        msg = "`A` and `B` must have exactly two dimensions"
    elif A.shape != B.shape:
        msg = "`A` and `B` matrices must be of equal size"
    if msg is not None:
        raise ValueError(msg)
    return A, B, _pairs(partial_match, len(A), "partial_match", "many seeds")


def _real(a):
    """a as the kernels take it; what isn't real is refused as linear_sum_assignment refuses it"""
    if a.dtype.kind not in "biuf":
        raise TypeError(f"Cannot cast array data from {a.dtype!r} to dtype('float64') according to the rule 'safe'")
    return np.ascontiguousarray(a, dtype=np.float64)


def _exact(A, B, p):
    """the sum in Python's numbers, which for integers don't wrap around"""
    p = p.tolist()
    b = B.tolist()
    return sum(x * b[r][c] for row, r in zip(A.tolist(), p) for x, c in zip(row, p))


def _score(A, B, p):
    if "O" in (A.dtype.kind, B.dtype.kind):
        return _exact(A, B, p)
    return np.sum(A * B[p][:, p])


def _fun(A, B, p, fun):
    """a kernel's value in the type of SciPy's fun"""
    kind = np.sum(A[:0] * B[:0]).dtype
    if kind.kind in "iu":
        # (integers of this NumPy are float64 numbers, so the kernel's sum is right; its rounding shows from 2^53 on)
        fun = int(fun) if abs(fun) < 2 ** 53 else _exact(A, B, p)
        limits = np.iinfo(kind)
        return kind.type(fun) if limits.min <= fun <= limits.max else np.float64(fun)
    if kind == np.float64 or abs(fun) > np.finfo(kind).max:
        return np.float64(fun)
    return kind.type(fun)


def _result(got, A, B):
    """got: the columns and [fun, nit] of a kernel, or its error"""
    if type(got) is int:
        if got == -19:
            raise OverflowError("quadratic_assignment: the objective value is too large for a double")
        raise ValueError(_ERRORS.get(got, "quadratic_assignment: the kernel refused the problem"))
    p, (fun, nit) = got[0].astype(np.int64), got[1].tolist()
    return OptimizeResult(col_ind=p, fun=_fun(A, B, p, fun), nit=int(nit))


def _indices(a):
    return np.ascontiguousarray(a, dtype=np.uint32)


def _quadratic_assignment_faq(A, B, maximize=False, partial_match=None, rng=None, P0="barycenter", shuffle_input=False,
                              maxiter=30, tol=0.03, **unknown_options):
    _check_unknown_options(unknown_options)
    maxiter = index(maxiter)
    A, B, partial_match = _input(A, B, partial_match)
    if isinstance(P0, str) and P0 not in {"barycenter", "randomized"}:
        raise ValueError("Invalid 'P0' parameter string")
    if maxiter <= 0:
        raise ValueError("'maxiter' must be a positive integer")
    if tol <= 0 or tol != tol:
        raise ValueError("'tol' must be a positive float")

    rng = np.random.default_rng(rng)
    n = len(A)
    m = n - len(partial_match)
    kind, start = 0, None
    if not isinstance(P0, str):
        P0 = np.atleast_2d(P0)
        if P0.shape != (m, m):
            raise ValueError("`P0` matrix must have shape m' x m', where m'=n-m")
        if (P0 < 0).any() or not np.allclose(np.sum(P0, axis=0), 1) or not np.allclose(np.sum(P0, axis=1), 1):
            raise ValueError("`P0` matrix must be doubly stochastic")
        kind, start = 1, P0
    elif P0 == "randomized":
        kind, start = 2, rng.uniform(size=(m, m))
    if m == 0:
        return _all_matched(A, B, partial_match)
    shuffle = _indices(rng.permutation(np.arange(m))) if shuffle_input else None
    maximize = bool(maximize)

    rows, columns = partial_match.T
    a, b, strange = _real(A), _real(B), False
    if not (np.isfinite(a).all() and np.isfinite(b).all()):
        # (entries between two matched nodes are in fun, but the search never reads them)
        a, b, strange = a.copy(), b.copy(), True
        a[np.ix_(rows, rows)] = 0
        b[np.ix_(columns, columns)] = 0
    # arrays and numbers: FAQ in engine/algos-optimize/src/qap.rs
    got = _algos.call("optimize", "faq", (a, b, _indices(rows), _indices(columns), None if start is None else _real(start), shuffle),
                      (n, maximize, kind, min(maxiter, 2 ** 31), tol))
    r = _result(got, *((a, b) if strange else (A, B)))
    if strange:
        r.fun = _score(A, B, r.col_ind)
    return r


def _all_matched(A, B, partial_match):
    p = np.empty(len(A), dtype=np.int64)
    p[partial_match[:, 0]] = partial_match[:, 1]
    if not len(A) or not _plain(A, B):
        return OptimizeResult(col_ind=p, fun=_score(A, B, p), nit=0)
    rows = _indices(np.arange(len(A)))
    return _result(_algos.call("optimize", "faq", (_real(A), _real(B), rows, _indices(p), None, None), (len(A), 0, 0, 1, 1.0)), A, B)


def _plain(A, B):
    """whether the "2opt" kernel takes A and B: real and finite"""
    return all(a.dtype.kind in "biuf" and np.isfinite(a).all() for a in (A, B))


def _quadratic_assignment_2opt(A, B, maximize=False, rng=None, partial_match=None, partial_guess=None, **unknown_options):
    _check_unknown_options(unknown_options)
    rng = np.random.default_rng(rng)
    A, B, partial_match = _input(A, B, partial_match)
    n = len(A)
    if len(partial_match) == n:
        return _all_matched(A, B, partial_match)
    guess = _pairs(partial_guess, n, "partial_guess", "many entries")
    guess = guess[~(np.isin(guess[:, 0], partial_match[:, 0]) | np.isin(guess[:, 1], partial_match[:, 1]))]
    fill = rng.permutation(np.arange(n - len(partial_match) - len(guess)))
    maximize = bool(maximize)
    if not _plain(A, B):
        return _search(A, B, maximize, partial_match, guess, fill)
    # arrays and numbers: TWO_OPT in engine/algos-optimize/src/qap.rs
    return _result(_algos.call("optimize", "two_opt", (_real(A), _real(B), *map(_indices, (*partial_match.T, *guess.T, fill))),
                               (n, maximize)), A, B)


def _search(A, B, maximize, matched, guess, fill):
    """SciPy's own loop, for what the kernel doesn't take: infinities, NaN, complex numbers, objects"""
    n = len(A)
    p = np.full(n, -1)
    known = np.concatenate([matched, guess])
    p[known[:, 0]] = known[:, 1]
    p[p < 0] = np.setdiff1d(np.arange(n), known[:, 1])[fill]
    free = np.setdiff1d(np.arange(n), matched[:, 0]).tolist()
    better, best, nit, moved = gt if maximize else lt, _score(A, B, p), 0, True
    while moved:
        moved = False
        for i, j in ((i, j) for at, i in enumerate(free) for j in free[at:]):
            nit += 1
            p[i], p[j] = p[j], p[i]
            score = _score(A, B, p)
            if better(score, best):
                best, moved = score, True
                break
            p[i], p[j] = p[j], p[i]
    return OptimizeResult(col_ind=p, fun=best, nit=nit)


# (the kernel's own errors that a call from here can meet: -10 - the number in `code` of qap.rs)
_ERRORS = {-11: "matrix contains invalid numeric entries",
           -16: "`P0` matrix must be doubly stochastic",
           -17: "the random start could not be balanced to a doubly stochastic matrix"}
