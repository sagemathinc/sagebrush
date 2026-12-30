"""scipy.optimize.linprog, and large problems of MATLAB's linprog, over the dual simplex method of
engine/algo-linprog-dual-simplex; by the interior point method of linprog_ipm.py where that is asked for or much quicker, and with
integers by the branch and bound of mip_mip_branch_bound.py.

The arguments, their checks and messages, the warnings and the fields of the result are those of SciPy 1.18.1's
scipy/optimize/_linprog.py, _linprog_util.py, _linprog_highs.py and _highspy/_highs_wrapper.py (BSD 3-Clause, see
NOTICE.md), rewritten.  The solver is another one than SciPy's HiGHS: where an optimum is reached in several points it
may give another of them, and it counts its own iterations.
"""

import sys
from operator import index
from warnings import warn

import numpy as np
import _algos

from scipy.optimize import OptimizeResult, OptimizeWarning, _unsupported

INF = float("inf")
OPTIMAL, INFEASIBLE, INFEASIBLE_WITHIN, UNBOUNDED, NEAR_UNBOUNDED, LIMIT, NUMERICAL = range(7)
_ROOM, _LATE = -18, -19  # (the kernel's own errors 8 and 9)
_MB = 1 << 20


def _least(entries, m):
    """the least room for the factors that a problem is tried with"""
    return 65536 + 256 * (entries + m)


def solve(columns, c, rl, ru, l, u, maxiter=None, primal_tol=1e-7, dual_tol=1e-7, clock=None):
    """Minimize c'x, rl <= A x <= ru, l <= x <= u; columns: A as (starts, rows, values) by columns, no entry twice.

    x, the rows' multipliers, those of the bounds, the places in the basis, and the numbers of the kernel's last result
    (engine/algos-linprog/src/dual_simplex.rs); None when the clock (a function, true when the time is up) ended it."""
    starts, rows, values = columns
    m = len(rl)
    arrays = [np.ascontiguousarray(a, dtype=t) for a, t in ((starts, np.uint32), (rows, np.uint32), (values, np.float64),
              (c, np.float64), (rl, np.float64), (ru, np.float64), (l, np.float64), (u, np.float64))]
    functions = () if clock is None else (lambda _: np.array([1.0 if clock() else 0.0]),)

    def numbers(room):
        return (-1 if maxiter is None else maxiter, primal_tol, dual_tol, room, clock is not None)

    # What the factors of the bases need is known only at the end: a room that a small problem can't outgrow and most
    # large ones don't, then four times as much, up to the largest array there can be.  Each call is admitted for all it may
    # take, so none is refused halfway; the last one says how much memory there would have to be.
    most = 1900 * _MB
    room = min(256 * _MB, 65536 + 600 * m * (m + 8))
    least = min(room, _least(len(values), m))
    while room > least:
        try:
            _algos.room("linprog", "dual-simplex", [a.size for a in arrays], numbers(room))
            break
        except MemoryError:
            room = max(least, room // 4)
    while True:
        got = _algos.call("linprog", "dual-simplex", arrays, numbers(room), functions)
        if got != _ROOM if type(got) is int else True:
            break
        # (at the largest array there can be: the kernel's refusal of one byte more explains it)
        room = min(most, room * 4) if room < most else 1 << 31
    if type(got) is int:
        if got == _LATE:
            return None
        raise SystemError("linprog: the kernel refused the problem (%d)" % got)
    return got


def _ipm():
    from _packs import linprog_ipm
    return linprog_ipm


def _bounds_multipliers(z, places, l, u):
    """z as the multipliers of the lower and of the upper bounds; what a basic variable has is rounding"""
    basic, at_upper = places == 0, np.where(l == u, z < 0, places == 2)
    return np.where(basic | at_upper, 0.0, z), np.where(~basic & at_upper, z, 0.0)


def _dense_columns(*parts):
    """dense matrices, one below the other, by columns and without their zeros"""
    e, m, n = sum(np.count_nonzero(A) for A in parts), sum(map(len, parts)), parts[0].shape[1]
    if e > 1 << 20:
        # (a problem there is no room for is refused here: finding this many entries takes a long time)
        _algos.room("linprog", "dual-simplex", [n + 1, e, e, n, m, m, n, n], (-1, 1e-7, 1e-7, min(256 * _MB, _least(e, m)), False))
    T = np.vstack(parts).T
    j, i = np.nonzero(T)
    return np.concatenate(([0], np.cumsum(np.bincount(j, minlength=len(T))))), i, T[j, i]


# ---------------------------------------------------------------- scipy.optimize.linprog

def _format_A(A, n, sps):
    if sps is not None:
        return sps.coo_array((0, n) if A is None else A, dtype=float, copy=True)
    return np.zeros((0, n)) if A is None else np.array(A, dtype=float, copy=True)


def _format_b(b):
    if b is None:
        return np.array([], dtype=float)
    b = np.array(b, dtype=float, copy=True).squeeze()
    return b if b.size != 1 else b.reshape(-1)


def _clean(c, A_ub, b_ub, A_eq, b_eq, bounds, x0, sps):
    if c is None:
        raise TypeError
    try:
        c = np.array(c, dtype=np.float64, copy=True).squeeze()
    except ValueError as e:
        raise TypeError("Invalid input for linprog: c must be a 1-D array of numerical coefficients") from e
    if c.size == 1:
        c = c.reshape(-1)
    n = len(c)
    if n == 0 or len(c.shape) != 1:
        raise ValueError("Invalid input for linprog: c must be a 1-D array and must not have more than one "
                         "non-singleton dimension")
    if not np.isfinite(c).all():
        raise ValueError("Invalid input for linprog: c must not contain values inf, nan, or None")

    def rows(A, b, name, bname, dense, meaning):
        try:
            A = _format_A(A, n, sps)
        except ValueError as e:
            raise TypeError(f"Invalid input for linprog: {name} must be a 2-D array of numerical values") from e
        count = A.shape[0]
        if len(A.shape) != 2 or A.shape[1] != n:
            raise ValueError(f"Invalid input for linprog: {name} must have exactly two dimensions, and the number of "
                             f"columns in {name} must be equal to the size of c")
        if not np.isfinite(A if sps is None else A.data).all():
            raise ValueError(f"Invalid input for linprog: {name} must not contain values inf, nan, or None")
        try:
            b = _format_b(b)
        except ValueError as e:
            raise TypeError(f"Invalid input for linprog: {bname} must be a {dense}1-D array of numerical values, each "
                            f"representing the {meaning} constraint (row) in {name}") from e
        if b.shape != (count,):
            raise ValueError(f"Invalid input for linprog: {bname} must be a 1-D array; {bname} must not have more than "
                             f"one non-singleton dimension and the number of rows in {name} must equal the number of "
                             f"values in {bname}")
        if not np.isfinite(b).all():
            raise ValueError(f"Invalid input for linprog: {bname} must not contain values inf, nan, or None")
        return A, b

    A_ub, b_ub = rows(A_ub, b_ub, "A_ub", "b_ub", "", "upper bound of an inequality")
    A_eq, b_eq = rows(A_eq, b_eq, "A_eq", "b_eq", "dense, ", "right hand side of an equality")

    if x0 is not None:
        try:
            x0 = np.array(x0, dtype=float, copy=True).squeeze()
        except ValueError as e:
            raise TypeError("Invalid input for linprog: x0 must be a 1-D array of numerical coefficients") from e
        if x0.ndim == 0:
            x0 = x0.reshape(-1)
        if len(x0) == 0 or x0.ndim != 1:
            raise ValueError("Invalid input for linprog: x0 should be a 1-D array; it must not have more than one "
                             "non-singleton dimension")
        if x0.size != c.size:
            raise ValueError("Invalid input for linprog: x0 and c should contain the same number of elements")
        if not np.isfinite(x0).all():
            raise ValueError("Invalid input for linprog: x0 must not contain values inf, nan, or None")

    wrong = "Invalid input for linprog: unable to interpret bounds, check values and dimensions: "
    try:
        given = np.atleast_2d(np.array((0, np.inf) if bounds is None else bounds, dtype=float))
        if given.shape == (1, 0):  # ([] or [[]])
            given = np.array([[0, np.inf]])
    except ValueError as e:
        raise ValueError(wrong + e.args[0]) from e
    except TypeError as e:
        raise TypeError(wrong + e.args[0]) from e
    shape = given.shape
    if len(shape) > 2:
        raise ValueError(f"Invalid input for linprog: provide a 2-D array for bounds, not a {len(shape):d}-D array.")
    if shape == (n, 2):
        l, u = given.T.copy()
    elif shape in ((2, 1), (1, 2)):
        l, u = (np.full(n, v) for v in given.flatten())
    elif shape == (2, n):
        raise ValueError(f"Invalid input for linprog: provide a {n:d} x 2 array for bounds, not a 2 x {n:d} array.")
    else:
        raise ValueError(f"Invalid input for linprog: unable to interpret bounds with this dimension tuple: {shape}.")
    # (None is no bound)
    l[np.isnan(l)] = -np.inf
    u[np.isnan(u)] = np.inf
    return c, A_ub, b_ub, A_eq, b_eq, l, u


def _options(options):
    """(maxiter, primal tolerance, dual tolerance, time limit, presolve, disp, the interior point method's tolerance, most nodes, relative
    gap), checked in the order and with the warnings of SciPy and HiGHS's own checks"""
    options = {k: v for k, v in options.items()}
    options.pop("_sparse_presolve", None)
    known = {k: options.pop(k, d) for k, d in (("time_limit", None), ("presolve", True), ("disp", False), ("maxiter", None),
             ("dual_feasibility_tolerance", None), ("primal_feasibility_tolerance", None), ("ipm_optimality_tolerance", None),
             ("simplex_dual_edge_weight_strategy", None), ("mip_rel_gap", None), ("mip_max_nodes", None))}

    def say(message):
        warn(message, OptimizeWarning, stacklevel=5)

    if options:
        say(f"Unrecognized options detected: {options}. These will be passed to HiGHS verbatim.")
    strategy = known["simplex_dual_edge_weight_strategy"]
    strategies = ("dantzig", "devex", "steepest-devex", "steepest", None)
    if (strategy.lower() if isinstance(strategy, str) else strategy) not in strategies:
        say(f"Option simplex_dual_edge_weight_strategy is {strategy}, but only values in {set(strategies)} are allowed. "
            "Using default: None.")

    def flag(name, value, default):
        if value is None or isinstance(value, bool):
            return default if value is None else value
        say(f'Option f"{name}" is "{value}", but only True or False is allowed. Using default.')
        return default

    def number(name, least, whole=False):
        value = known[name]
        if value is None:
            return None
        value = index(value) if whole else float(value)
        if value >= least and not (whole and value >= 2 ** 31):
            return value
        say("Invalid option value.")  # (and the default)
        return None

    presolve = flag("presolve", known["presolve"], True)
    time_limit = number("time_limit", 0)
    dual = number("dual_feasibility_tolerance", 1e-10)
    eps = number("ipm_optimality_tolerance", 1e-12)
    disp = flag("log_to_console", known["disp"], False)
    nodes = number("mip_max_nodes", 0, True)
    flag("output_flag", known["disp"], False)
    primal = number("primal_feasibility_tolerance", 1e-10)
    maxiter = number("maxiter", 0, True)
    if known["maxiter"] is not None and maxiter is None:
        say("Invalid option value.")  # (said for the interior point method and for the simplex method)
    gap = number("mip_rel_gap", 0)
    for k, v in options.items():
        say(f"Unrecognized options detected: {dict({k: v})}")
    return maxiter, primal, dual, time_limit, presolve, disp, eps, nodes, gap


_NOTHING = (None, None, None, None, None)


def _activity(columns, x, m):
    """A x, and the sum of the sizes of its terms, by row"""
    starts, rows, values = columns
    terms = values * np.repeat(x, np.diff(starts))
    return (np.bincount(rows, weights=t, minlength=m) for t in (terms, np.abs(terms)))


def linprog(c, A_ub, b_ub, A_eq, b_eq, bounds, method, callback, options, x0, integrality):
    meth = method.lower()
    if meth not in ("highs", "highs-ds", "highs-ipm", "simplex", "revised simplex", "interior-point"):
        raise ValueError(f"Unknown solver '{method}'")
    if x0 is not None and meth != "revised simplex":
        warn("x0 is used only when method is 'revised simplex'. ", OptimizeWarning, stacklevel=3)
    whole = integrality is not None and np.any(integrality)
    if whole and meth != "highs":
        whole = False
        warn("Only `method='highs'` supports integer constraints. Ignoring `integrality`.", OptimizeWarning, stacklevel=3)
    if not meth.startswith("highs"):
        _unsupported(f"linprog(method={method!r}), deprecated in SciPy (method='highs' solves the same problems),")
    # (a sparse matrix comes from scipy.sparse, which is loaded then)
    sps = sys.modules.get("scipy.sparse")
    if sps is not None and not (sps.issparse(A_ub) or sps.issparse(A_eq)):
        sps = None
    options = {} if options is None else options
    c, A_ub, b_ub, A_eq, b_eq, l, u = _clean(c, A_ub, b_ub, A_eq, b_eq, bounds, x0, sps)
    if callback is not None:
        raise NotImplementedError("HiGHS solvers do not support the callback interface.")
    maxiter, primal_tol, dual_tol, time_limit, presolve, disp, eps, nodes, gap = _options(options)
    n, m_ub = len(c), len(b_ub)
    ru = np.concatenate((b_ub, b_eq))
    rl = np.concatenate((np.full(m_ub, -np.inf), b_eq))
    m = len(ru)

    by = "Dual simplex method"

    def result(status, message, nit, x=None, fun=None, slack=None, y=None, lower=None, upper=None, crossover=0):
        parts = (_NOTHING if x is None else (slack[:m_ub], slack[m_ub:], y[:m_ub], y[m_ub:], None))
        r = OptimizeResult({
            "x": x, "slack": parts[0], "con": parts[1],
            "ineqlin": OptimizeResult({"residual": parts[0], "marginals": parts[2]}),
            "eqlin": OptimizeResult({"residual": parts[1], "marginals": parts[3]}),
            "lower": OptimizeResult({"residual": None if x is None else x - l, "marginals": lower}),
            "upper": OptimizeResult({"residual": None if x is None else u - x, "marginals": upper}),
            "fun": fun, "status": status, "success": status == 0, "message": message, "nit": nit, "crossover_nit": crossover})
        if x is not None and np.any(x):
            r.update({"mip_node_count": 0, "mip_dual_bound": 0.0, "mip_gap": 0.0})
        if disp:
            print(f"{by}: {m} rows, {n} columns, {len(columns[2])} nonzeros\n{message}\n"
                  f"Iterations: {nit}" + ("" if fun is None else f"\nObjective value: {fun!r}"))
        return r

    if sps is None:
        columns = _dense_columns(A_ub, A_eq)
    else:
        A = sps.csc_array(sps.vstack((A_ub, A_eq)))
        A.sum_duplicates()
        columns = A.indptr, A.indices, A.data
    if np.any(l == np.inf) or np.any(u == -np.inf):
        return result(2, "(HiGHS Status 2: Model error)", 0, crossover=None)

    if whole:
        from _packs import mip_mip_branch_bound as side
        by = "Branch and bound"
        kinds = np.broadcast_to(integrality, c.shape)
        limits = {"time_limit": time_limit, "node_limit": nodes, "mip_rel_gap": gap}
        A = np.vstack((A_ub, A_eq)) if sps is None else A
        r = side.milp(c, kinds, (l, u), (A, rl, ru), {k: v for k, v in limits.items() if v is not None})
        if r.x is None:
            return result(r.status, r.message, 0)
        # (as in SciPy: there are no multipliers)
        found = result(r.status, r.message, 0, r.x, r.fun, ru - next(_activity(columns, r.x, m)), np.zeros(m), np.zeros(n), np.zeros(n))
        if np.any(r.x):
            found.update({k: r[k] for k in ("mip_node_count", "mip_dual_bound", "mip_gap")})
        return found

    clock = None
    if time_limit is not None and time_limit < INF:
        from time import monotonic
        end = monotonic() + time_limit

        def clock():
            return monotonic() >= end

    # (the kernels take tolerances up to 1e-3: a stricter answer is one for a looser tolerance too)
    problem = columns, c, rl, ru, l, u
    limits = maxiter, *(min(1e-7 if t is None else t, 1e-3) for t in (primal_tol, dual_tol)), clock
    got, pushes = False, 0
    if meth == "highs-ipm" or meth == "highs" and maxiter is None and _ipm().quicker(*problem):
        by = "Interior point method"
        got = _ipm().solve(*problem, *limits, 1e-8 if eps is None else eps)
        if got:
            got, pushes = got
    if got is False:
        by = "Dual simplex method"
        got = solve(*problem, *limits)
    if got is None:
        return result(1, "Time limit reached. (HiGHS Status 13: model_status is Time limit reached; primal_status is None)", 0)
    x, y, z, places, (status, fun, nit, violation, _, proof) = got
    nit = int(nit)

    def said(text, number, model, primal, more=""):
        return f"{text} (HiGHS Status {number}: model_status is {model}; primal_status is {primal}){more}"

    if status in (INFEASIBLE, INFEASIBLE_WITHIN):
        # (a proof with rounding dust in it covers the points up to a distance only)
        more = "" if status == INFEASIBLE else f" No feasible point has all its variables within {proof:.1e} of 0."
        return result(2, said("The problem is infeasible.", 8, "Infeasible", "None" if presolve else "Infeasible", more), nit)
    if status in (UNBOUNDED, NEAR_UNBOUNDED):
        more = "" if status == UNBOUNDED else (f" The direction found leaves the constraints by {proof:.1e} of its length, "
                                               "so this is not proved.")
        return result(3, said("The problem is unbounded.", 10, "Unbounded", "Feasible", more), nit)
    if status == LIMIT:
        return result(1, said("Iteration limit reached.", 14, "Iteration limit reached",
                              "Feasible" if violation <= 1e-7 else "Infeasible"), nit)
    if status == NUMERICAL:
        return result(4, "Numerical difficulties encountered. No point was found that satisfies the constraints within "
                         "primal_feasibility_tolerance and is known to be optimal; if the constraints' coefficients or the "
                         "bounds have very different sizes, other units or a larger tolerance can help.", nit)

    # a constraint that is met as an equation has no slack
    lower, upper = _bounds_multipliers(z, places[:n], l, u)
    activity, size = _activity(columns, x, m)
    slack = ru - activity
    slack[(places[n:] != 0) & (np.abs(slack) <= 1e-14 * (size + np.abs(ru)))] = 0.0
    status, message = 0, "Optimization terminated successfully. (HiGHS Status 7: Optimal)"
    tol = np.sqrt(options.get("tol", 1e-9)) * 10
    if violation > tol:
        status, message = 4, (
            "The solution does not satisfy the constraints within the required tolerance of " + f"{tol:.2E}" + ", yet no "
            "errors were raised and there is no certificate of infeasibility or unboundedness. Check whether the slack and "
            "constraint residuals are acceptable; if not, consider enabling presolve, adjusting the tolerance option(s), "
            "and/or using a different method. Please consider submitting a bug report.")
    return result(status, message, nit, x, float(fun), slack, y, lower, upper, pushes)


# ---------------------------------------------------------------- MATLAB's linprog

def matlab(c, A, b, Aeq, beq, lb, ub, maxiter, final, interior=False, columns=None):
    """(status, x, ineqlin, eqlin, (lower, upper), iterations) as _simplex in lib/_matlab_optim.py: 0 optimal, 1 infeasible,
    2 unbounded, 3 stopped by maxiter (None: no limit).  None where the method has no answer.  Its tolerance of 1e-9 is
    absolute, so the caller checks: an optimum by its basis, 1 by the multipliers, 2 by x (the ray from there is exact).
    The places of x, A x and Aeq x in the optimal basis go into the list `final`, for _packs/mip_ranging.py.
    interior: by the interior point method if it has an answer.  columns: A above Aeq, by columns, for matrices that aren't given full;
    then there is always an answer: 7 means that no point up to a size of 1e7 or more is feasible, 8 that rounding hides
    the answer, 9 that the objective falls without limit as far as rounding lets that be seen."""
    m = len(b)
    rl, ru = np.concatenate((np.full(m, -np.inf), beq)), np.concatenate((b, beq))
    problem = _dense_columns(A, Aeq) if columns is None else columns, c, rl, ru, lb, ub
    got = False
    if interior or maxiter is None and _ipm().quicker(*problem):
        got = _ipm().solve(*problem, maxiter, 1e-9, 1e-9)
    x, y, z, places, numbers = got[0] if got else solve(*problem, maxiter, 1e-9, 1e-9)
    status, nit = numbers[0], int(numbers[2])
    if status == OPTIMAL:
        lower, upper = _bounds_multipliers(z, places[:len(c)], lb, ub)
        final[:] = [places]
        return 0, x, 0.0 - y[:m], 0.0 - y[m:], (lower, 0.0 - upper), nit
    if status == INFEASIBLE:
        return 1, None, 0.0 - y[:m], 0.0 - y[m:], None, nit
    if status == UNBOUNDED:
        return 2, x, None, None, None, nit
    if status == LIMIT:
        return 3, None, None, None, None, nit
    if columns is None:
        return None
    # (nothing else can decide a large sparse problem: what is known within a distance, or up to rounding)
    return {INFEASIBLE_WITHIN: 7, NEAR_UNBOUNDED: 9}.get(status, 8), None, None, None, None, nit
