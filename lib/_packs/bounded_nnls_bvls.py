"""Linear least squares with bounds on the variables, over the kernel of engine/algo-bounded-nnls-bvls: the bodies of
scipy.optimize.nnls and lsq_linear, and `solve` for the other front ends (MATLAB's lsqnonneg and lsqlin, scikit-learn's
LinearRegression(positive=True)).

The arguments, results, exceptions and messages are SciPy 1.18.1's, from its documentation and from runs of it.  The
answers are the kernel's: the minimiser itself, on its bounds where it is, not a point near it.
"""

import math
import warnings
from operator import index

import numpy as np
import _algos

OPTIMAL, NEARLY, UNSURE, LIMIT, _ROOM = range(5)  # (`NEARLY`: optimal for data that differ in their last digits)
INSIDE, LOWER, UPPER, FIXED = range(4)

_ERRORS = {-10: "array must not contain infs or NaNs",
           -11: "Each lower bound must be at most the upper bound, below inf, and each upper bound above -inf.",
           -12: "the problem is too large for the address space",
           -13: "the numbers of A, b, the bounds or the solution are too large, or too far apart, for double precision"}
_LARGE = 1e140  # (above it the kernel's squares would overflow)


class Result:
    """what `solve` gives: x; residual, b - A x, and its norm; gradient, A'(A x - b); place of each x_j (INSIDE, LOWER,
    UPPER, FIXED); status (OPTIMAL, NEARLY, UNSURE, LIMIT); changes, the variables that were set free; unique, whether
    there is shown to be one minimiser, and then uncertainty: about how far each x_j may be from it"""


def _uint32(v):
    return np.ascontiguousarray(v).astype(np.uint32)


def solve(A, b, l=None, u=None, limit=None):
    """The x that minimises ||A x - b|| with l <= x <= u (None and None: x >= 0).  A: a float64 matrix or a sparse one,
    b, l and u float64 vectors of the right lengths; limit: the most variables to be set free."""
    m, n = A.shape
    if isinstance(A, np.ndarray):
        arrays = [np.ascontiguousarray(A.T), None, None]
    else:
        # (as float64 first: 100 + 100 at one place is -56 in int8)
        A = A.astype(np.float64).tocsc(copy=True)
        A.sum_duplicates()
        arrays = [np.ascontiguousarray(A.data).astype(np.float64), _uint32(A.indptr), _uint32(A.indices)]
    b = np.ascontiguousarray(b)
    top, back = 0.0, 0
    for v in (arrays[0], b):
        if v.size:
            if not np.isfinite(v).all():
                raise ValueError(_ERRORS[-10])
            top = max(top, float(np.abs(v).max()))
    if top > _LARGE:
        # (both by one power of 2: x stays the same)
        back = math.frexp(top)[1] - 460
        arrays[0], b = _shrunk(arrays[0], back), _shrunk(b, back)
    arrays += [b] + [None if v is None else np.ascontiguousarray(v) for v in (l, u)]
    # The kernel's memory goes with the number of variables that may be free at once.  Few are in a large sparse problem, so
    # room for all is asked for only when less wasn't enough.
    most = min(m, n)
    room = max(16, 2 ** 24 // max(m, 1))
    while True:
        room = min(room, most)
        got = _algos.call("bounded", "nnls-bvls", arrays, (m, n, -1 if limit is None else max(0, limit), room))
        if type(got) is int:
            raise ValueError(_ERRORS[got])
        if got[5][1] != _ROOM or room == most:
            break
        room *= 4
    r = Result()
    r.x, r.residual, r.gradient, r.place, r.uncertainty, last = got
    r.norm, status, changes, unique = last.tolist()
    r.status, r.changes, r.unique = int(status), int(changes), unique == 1
    if back:
        # (twice for the gradient: 4 ** back may be too large for a float64)
        with np.errstate(over="ignore"):
            r.norm = float(r.norm * 2.0 ** back)
            r.residual, r.gradient = r.residual * 2.0 ** back, r.gradient * 2.0 ** back * 2.0 ** back
    return r


def _shrunk(v, back):
    w = v * 2.0 ** -back
    if ((np.abs(w) < 2.0 ** -1022) & (v != 0)).any():
        raise ValueError(_ERRORS[-13])
    return w


def _finite(a):
    a = np.asarray(a, dtype=np.float64, order="C")
    if not np.isfinite(a).all():
        raise ValueError(_ERRORS[-10])
    return a


def nnls(A, b, maxiter=None):
    A, b = _finite(A), _finite(b)
    if A.ndim != 2:
        raise ValueError(f"Expected a 2D array, but the shape of A is {A.shape}")
    if b.ndim > 2 or (b.ndim == 2 and b.shape[1] != 1):
        raise ValueError(f"Expected a 1D array,(or 2D with one column), but the, shape of b is {b.shape}")
    b = b.reshape(-1) if b.ndim == 2 else b
    m, n = A.shape
    if m != b.shape[0]:
        raise ValueError(f"Incompatible dimensions. The first dimension of A is {m}, while the shape of b is {b.shape}")
    limit = index(maxiter) if maxiter else None
    r = solve(A, b, limit=limit)
    if r.status == LIMIT and limit is not None:
        raise RuntimeError("Maximum number of iterations reached.")
    _doubt("nnls", r)
    return r.x, r.norm


def _doubt(name, r):
    if r.status > NEARLY:
        warnings.warn(f"{name}: rounding hides whether x is the minimiser: no better point was found, but the conditions "
                      "of optimality aren't met to working precision. Rows or columns of very different size can cause "
                      "this.", RuntimeWarning, stacklevel=4)


_MESSAGES = {-1: "The algorithm was not able to make progress on the last iteration.",
             0: "The maximum number of iterations is exceeded.",
             1: "The first-order optimality measure is less than `tol`.",
             3: "The unconstrained solution is optimal."}


def _bounds(bounds, n):
    from scipy.optimize import Bounds
    if isinstance(bounds, Bounds):
        both = bounds.lb, bounds.ub
        # (as SciPy: a number for all is only taken in a tuple)
        if any(v.shape != (n,) for v in both):
            raise ValueError("Bounds have wrong shape.")
    else:
        if len(bounds) != 2:
            raise ValueError("`bounds` must contain 2 elements.")
        both = [np.asarray(v, dtype=np.float64) for v in bounds]
        both = [np.full(n, v) if v.ndim == 0 else v for v in both]
        if any(v.shape != (n,) for v in both):
            raise ValueError("Bounds have wrong shape.")
    lb, ub = (np.asarray(v, dtype=np.float64) for v in both)
    if np.any(lb >= ub):
        raise ValueError("Each lower bound must be strictly less than each upper bound.")
    if np.isnan(lb).any() or np.isnan(ub).any():
        raise ValueError("`bounds` must not contain NaNs.")
    return lb, ub


def _without_bounds(A, b):
    """NumPy's lstsq.  Its cutoff, relative to the largest singular value, takes a column for a dependent one that is only
    1e15 times smaller than another: where it cuts, once more with the columns brought to one size."""
    got = np.linalg.lstsq(A, b, rcond=None)
    if got[2] == min(A.shape):
        return got
    size = np.abs(A).max(axis=0)
    unit = np.array([2.0 ** -math.frexp(v)[1] if v else 1.0 for v in size.tolist()])
    scaled = np.linalg.lstsq(A * unit, b, rcond=None)
    # (with all columns independent there is one solution; else the shortest one is wanted)
    return (scaled[0] * unit, *scaled[1:3], got[3]) if scaled[2] == A.shape[1] or scaled[2] > got[2] else got


def lsq_linear(A, b, bounds, method, tol, lsq_solver, lsmr_tol, max_iter, verbose, lsmr_maxiter):
    from scipy.optimize import OptimizeResult, _unsupported
    from scipy._lsq import CL_scaling_vector
    if method not in ("trf", "bvls"):
        raise ValueError("`method` must be 'trf' or 'bvls'")
    if lsq_solver not in (None, "exact", "lsmr"):
        raise ValueError("`solver` must be None, 'exact' or 'lsmr'.")
    if verbose not in (0, 1, 2):
        raise ValueError("`verbose` must be in [0, 1, 2].")
    sparse = hasattr(A, "tocsc")
    if not sparse and hasattr(A, "matvec"):
        _unsupported("lsq_linear with a LinearOperator (its columns are needed: pass a matrix or a sparse array)")
    if method == "bvls":
        if lsq_solver == "lsmr":
            raise ValueError("method='bvls' can't be used with lsq_solver='lsmr'")
        if sparse:
            raise ValueError("method='bvls' can't be used with `A` being sparse or LinearOperator.")
    if sparse and lsq_solver == "exact":
        raise ValueError("`exact` solver can't be used when `A` is sparse or LinearOperator.")
    if not sparse:
        A = np.atleast_2d(np.asarray(A))
    if max_iter is not None and max_iter <= 0:
        raise ValueError("`max_iter` must be None or positive integer.")
    if len(A.shape) != 2:
        raise ValueError("`A` must have at most 2 dimensions.")
    b = np.atleast_1d(b)
    if b.ndim != 1:
        raise ValueError("`b` must have at most 1 dimension.")
    m, n = A.shape
    if b.size != m:
        raise ValueError("Inconsistent shapes between `A` and `b`.")
    lb, ub = _bounds(bounds, n)
    if lsmr_maxiter is not None and lsmr_maxiter < 1:
        raise ValueError("`lsmr_maxiter` must be None or positive integer.")
    if not (lsmr_tol is None or isinstance(lsmr_tol, str) and lsmr_tol == "auto"
            or isinstance(lsmr_tol, (int, float, np.integer, np.floating)) and not isinstance(lsmr_tol, bool) and lsmr_tol > 0):
        raise ValueError("`lsmr_tol` must be None, 'auto', or positive float.")
    limit = None if max_iter is None else index(max_iter)
    if np.dtype(A.dtype).kind == "c" or b.dtype.kind == "c":
        raise TypeError("lsq_linear: `A` and `b` must be real")
    if not sparse:
        A = A.astype(np.float64, copy=False)
    b = b.astype(np.float64, copy=False)

    free = None  # (the solution without bounds, as NumPy's lstsq gives it)
    if not sparse and lsq_solver != "lsmr":
        if not (np.isfinite(A).all() and np.isfinite(b).all()):
            raise ValueError(_ERRORS[-10])
        # (not SciPy's rcond=-1: that divides by singular values which are only rounding, where columns are dependent)
        free = _without_bounds(A, b)
        x = free[0]
        r = A @ x - b
        if np.all((x >= lb) & (x <= ub)) and (free[2] == min(m, n) or _as_good(A, b, x, r, lb, ub, limit)):
            return _report(OptimizeResult(
                x=x, fun=r, cost=0.5 * np.dot(r, r), optimality=np.max(np.abs(A.T @ r), initial=0.0),
                active_mask=np.zeros(n), unbounded_sol=free, nit=0, status=3, message=_MESSAGES[3], success=True), verbose)

    s = solve(A, b, lb, ub, limit)
    g, place, r = s.gradient, s.place, -s.residual
    on_bound = np.zeros(n)
    on_bound[place == LOWER], on_bound[place == UPPER] = -1, 1
    # (without an active bound x is a solution without bounds too)
    status = (0 if s.status == LIMIT and limit is not None else -1 if s.status > NEARLY
              else 3 if free is None and not on_bound.any() else 1)
    if status == 3:
        optimality = np.max(np.abs(g), initial=0.0)
    elif method == "bvls":
        optimality = np.max(np.where(on_bound == 0, np.abs(g), g * on_bound), initial=-np.inf)
    else:
        optimality = np.max(np.abs(g * CL_scaling_vector(s.x, g, lb, ub)[0]), initial=0.0)
        on_bound = on_bound.astype(int)
    res = OptimizeResult(
        x=s.x, fun=r, cost=0.5 * np.dot(r, r), optimality=np.float64(optimality), active_mask=on_bound, nit=s.changes,
        status=status, unbounded_sol=free, message=_MESSAGES[status], success=status > 0)
    if verbose and status != 3:
        first = A @ np.clip(0.0, lb, ub) - b  # (where the kernel starts)
        return _report(res, verbose, 0.5 * np.dot(first, first))
    return _report(res, verbose)


def _as_good(A, b, x, r, lb, ub, limit):
    """whether the solver finds no better point than lstsq's x, whose residual is r: in heavy rows columns can look dependent
    that the light ones tell apart"""
    s = solve(A, b, lb, ub, limit)
    if s.status > NEARLY or s.norm > np.linalg.norm(r):
        return True
    return not np.any(np.abs(r) - np.abs(s.residual) > 1e-10 * (np.abs(b) + np.abs(A) @ np.abs(x)))


def _report(res, verbose, initial=None):
    if verbose:
        print(res.message)
        if initial is None:
            print(f"Final cost {res.cost:.4e}, first-order optimality {res.optimality:.2e}")
        else:
            print(f"Number of iterations {res.nit}, initial cost {initial:.4e}, final cost {res.cost:.4e}, "
                  f"first-order optimality {res.optimality:.2e}.")
    return res


# MATLAB's two, by the documentation pages of lsqnonneg and lsqlin (R2026b)

_HIDDEN = "%s stopped: rounding hides whether x is optimal (rows or columns of very different size can cause this)."


def _limit(value):
    """a limit on the variables to be set free, from an option that may be Inf"""
    return None if value is None or not value < 2 ** 31 else int(value)


def lsqnonneg(C, d):
    """an answer as lib/_matlab_nnls.py's, whose iterations are the variables set free, or None where rounding hides whether it
    is optimal"""
    import _matlab_nnls
    r = solve(C, d)
    if r.status > NEARLY:
        return None
    x = r.x + 0.0
    # (lambda in doubles, as the page defines it: the kernel's is more exact than x is, and not 0 where C*x is d in doubles)
    with np.errstate(over="ignore", invalid="ignore"):
        lam = C.T @ (d - C @ x)
    return _matlab_nnls._answer(C, d, x, lam, 1, r.changes,
                                "the optimality conditions hold" + " up to rounding" * (r.status == NEARLY))


_FOUND = ("\nMinimum found that satisfies the constraints.\n\nOptimization completed because the objective function is "
          "non-decreasing in \nfeasible directions, to within the value of the optimality tolerance,\nand constraints are "
          "satisfied to within the value of the constraint tolerance.\n\n<stopping criteria details>\n")


def lsqlin(nargout, C, d, linear, lb, ub, x0, options):
    import _matlab as _m
    import _matlab_optim as _o
    err = _m._err
    if nargout > 6:
        raise err("Too many output arguments.")

    def empty(v):
        return v is None or (not _m._istext(v) and _m._isnumlike(v) and _m._numel(v) == 0)

    def data(v, what, bound=False):
        if type(v) is _m.Sparse:
            v = _m._B["full"].f(1, v)
        if _m._istext(v) or not _m._isnumlike(v) or _m.class_(v) != "double":
            raise err("lsqlin: %s must be numeric, of class double." % what)
        M = _o._md(v)
        if np.iscomplexobj(M):
            if np.any(M.imag != 0):
                raise err("lsqlin: %s must be real." % what)
            M = M.real
        M = M.astype(np.float64)
        if not (~np.isnan(M) if bound else np.isfinite(M)).all():
            raise err("lsqlin: %s must not contain NaN%s." % (what, "" if bound else " or Inf"))
        return M

    def vector(v, n, what, default=None, each="row of C"):
        if default is not None and empty(v):
            return np.full(n, default)
        if default is not None:
            return _o._fill_bound(data(v, what, True).T.reshape(-1), n, default, what)
        M = data(v, what)
        if M.size and min(M.shape) != 1:
            raise err("lsqlin: %s must be a vector." % what)
        v = M.T.reshape(-1)
        if v.size != n:
            raise err("lsqlin: %s must have %d elements, one for each %s." % (what, n, each))
        return v

    A = data(C, "C")
    m, n = A.shape
    b = vector(d, m, "d")
    lo, hi = vector(lb, n, "lb", -np.inf), vector(ub, n, "ub", np.inf)
    rows = []
    for M, v, name, side in ((linear[0], linear[1], "A", "b"), (linear[2], linear[3], "Aeq", "beq")):
        M = np.zeros((0, n)) if empty(M) else data(M, name)
        if M.shape[1] != n:
            raise err("lsqlin: %s must have %d columns, as C has." % (name, n))
        # (b = Inf is no constraint)
        v = np.zeros(0) if empty(v) else data(v, side, side == "b").T.reshape(-1)
        if v.size != len(M):
            raise err("lsqlin: %s must have %d elements, one for each row of %s." % (side, len(M), name))
        rows += [M, v]
    opts = _o._options(options, "lsqlin")
    display = _o._display(opts)
    if display in ("iter", "iter-detailed"):
        raise err("lsqlin: Display 'iter' is not supported; use 'final', 'off' or 'none'.")
    limit = _limit(_o._num(opts, "MaxIterations")) if _o._user_set(options, "MaxIterations") else None

    def column(v):
        return _o._out((v + 0.0).reshape(-1, 1))

    none = _o._empty
    many = len(rows[1]) + len(rows[3]) > 0
    equal, unequal = (column(np.zeros(0)), column(np.zeros(0))) if many else (none(), none())
    if np.any(lo > hi) or np.any(lo == np.inf) or np.any(hi == -np.inf):
        flag, message, changes, off = -2.0, "\nNo feasible point.\n\nA lower bound exceeds its upper bound, or a bound is infinite on the wrong side.\n", 0, none()
        norm = residual = first = lower = upper = none()
        # (as the page says: x is x0, resnorm and residual are [])
        x = none() if empty(x0) else column(vector(x0, n, "x0", each="variable"))
    elif many:
        # A'(C x - d) = E'm + G'v + lower - upper, for G = -A and h = -b
        from . import linmod_constrained_ls as _all
        r = _all.fit(A, b, rows[2], rows[3], -rows[0], -rows[1], lo, hi, limit) if not np.any(rows[1] == -np.inf) else None
        changes, x, residual, norm, lower, upper, off, first = 0 if r is None else r.changes, none(), none(), none(), none(), none(), none(), none()
        if r is None or r.status == _all.INFEASIBLE:
            flag, message, equal, unequal = -2.0, "\nNo feasible point.\n\nNo x satisfies all the constraints.\n", none(), none()
        elif r.status == _all.LIMIT:
            flag, message = 0.0, "\nNot finished.\n\nlsqlin has taken as many iterations as options.MaxIterations allows.\n"
        elif r.status == _all.OPTIMAL or r.status == _all.UNSURE and r.worst <= 1e-10:
            # (second: the conditions of a minimum hold to 1e-10, where the tolerances of lsqlin ask for 1e-8)
            flag, message = 1.0, _FOUND
        else:
            flag, message = -8.0, "\n" + _HIDDEN % "lsqlin" + "\n"
        if flag != -2 and r.x.size:
            rest = A @ r.x - b
            x, residual, norm, lower, upper = column(r.x), column(rest), float(np.sum(rest ** 2)), column(r.lower), column(r.upper)
            equal, unequal = column(-r.m), column(r.v)
            first = float(np.max(np.abs(A.T @ rest + rows[0].T @ r.v - rows[2].T @ r.m - r.lower + r.upper), initial=0.0))
            off = float(np.max(np.concatenate([[0.0], rows[0] @ r.x - rows[1], np.abs(rows[2] @ r.x - rows[3]), lo - r.x, r.x - hi])))
    else:
        r = solve(A, b, lo, hi, limit)
        g, place, changes, off = r.gradient, r.place, r.changes, 0.0
        if r.status <= NEARLY:
            flag, message = 1.0, _FOUND
        elif r.status == LIMIT and limit is not None:
            flag, message = 0.0, "\nNot finished.\n\nlsqlin has taken as many iterations as options.MaxIterations allows.\n"
        else:
            flag, message = -8.0, "\n" + _HIDDEN % "lsqlin" + "\n"
        # (C'*(C*x - d) - lower + upper = 0)
        low = np.where((place == LOWER) | (place == FIXED), np.maximum(g, 0.0), 0.0)
        high = np.where((place == UPPER) | (place == FIXED), np.maximum(-g, 0.0), 0.0)
        first = float(np.max(np.abs(g - low + high), initial=0.0))
        x, residual, norm, lower, upper = column(r.x), column(-r.residual), float(np.sum(r.residual ** 2)), column(low), column(high)
    _o._say(display, message + "\n" if flag != 1 else message)
    out = [x, norm, residual, flag,
           _o._struct([("message", _m.Char(message.strip("\n"))), ("algorithm", _m.Char("active-set")), ("firstorderopt", first),
                       ("constrviolation", off), ("iterations", float(changes)), ("linearsolver", none()), ("cgiterations", none())]),
           _o._struct([("lower", lower), ("upper", upper), ("eqlin", equal), ("ineqlin", unequal)])]
    return out[0] if nargout <= 1 else out[:nargout]
