"""Minimizing from values alone, over the kernels of engine/algo-descent-derivative-free: scipy.optimize.minimize's
methods Powell, COBYLA and COBYQA (in a box), fmin_powell and fmin_cobyla.

Arguments, defaults, messages and results are those of SciPy 1.18.1's scipy/optimize/_optimize.py, _cobyla_py.py and
_cobyqa_py.py and of the messages of the packages pyprima and cobyqa in it (all BSD 3-Clause, see NOTICE.md).

Powell takes SciPy's steps, but never moves to a higher value, and in a box makes sure of its end.  COBYLA and COBYQA are methods of the same kind as
SciPy's and not the same steps: linear and quadratic models of the values, so x agrees to the tolerance and nfev and
nit are others.  Where SciPy says success and nothing was shown (no finite value beside x, a direction that was not
searched) the result has success=False.

SciPy's _optimize.py has this notice at its head:

    optimize.py module by Travis E. Oliphant

    You may copy and use this module as you see fit with no
    guarantee implied provided you keep this notice in all copies.
"""
import warnings

import numpy as np
import _algos

from scipy.optimize import (OptimizeResult, OptimizeWarning, _MaxFuncCallError, _call_callback_maybe_halt,
                            _check_unknown_options, _print_success_message_or_warn, _status_message, _unsupported,
                            _wrap_callback, _wrap_scalar_function, wrapped_inspect_signature)

# the order of the ends of a run, and of the refused options, in engine/algos-descent/src/derivative_free.rs
CONVERGED, MAXFEV, MAXITER, TARGET, NOISE, STALLED, STOPPED = range(7)
_NAMED = ("x0", "scale", "target", "repeats", "noise", "noise_factor", "maxfev", "xtol", "ftol", "direc", "the first radius",
          "the last radius", "the tolerance for constraints", "the number of points", "step", "step_tol", "max_step", "f_tol",
          "forcing", "A_ub, b_ub", "xatol", "fatol", "theta", "initial_simplex")
_ERRORS = {-10: "x0 must have at least one variable, and the other arrays its length",
           -11: "the problem has more numbers than can be addressed",
           -12: "the bounds leave no room: NaN, crossed, infinite on the wrong side, or a gap that can't be halved",
           -14: "x0 must satisfy A_ub @ x <= b_ub",
           -15: "initial_simplex has no volume"}
NOT_FINITE = -13


def _refuse(code, what):
    raise ValueError(f"{what}: " + (_ERRORS[code] if code in _ERRORS else
                                    f"{_NAMED[-16 - code]} is out of range" if -16 - code < len(_NAMED) else
                                    "an option is out of range"))


def _row(x):
    return np.array(x, dtype=np.float64).reshape(-1)


def _count(limit):
    # (the most calls or rounds as the kernel counts them; its 0 means a default of its own.  2**32 - 1 is all it counts.)
    if limit != limit:
        raise ValueError("a limit can't be NaN")
    return 2**32 - 1 if limit >= 2**32 - 1 else max(1, int(np.ceil(limit)))


def _number(fx):
    if fx is None or isinstance(fx, (str, bytes)) or np.iscomplexobj(fx):
        raise TypeError(f"the objective function must return a real number, not {type(fx).__name__}")
    return float(fx)


class _Objective:
    """func as the kernel calls it, with the best value as func gave it (its type is that of the result's fun)"""

    def __init__(self, func, args):
        self.calls, self.func = _wrap_scalar_function(func, args)
        self.first = self.best = None
        self.least = np.inf
        self.out = np.zeros(1)

    def value(self, x):
        fx = self.func(x)
        v = _number(fx)
        if self.first is None:
            self.first = fx
        if v < self.least and v != -np.inf:
            self.least, self.best = v, fx
        return v

    def __call__(self, X):
        self.out[0] = self.value(X[0])
        return self.out

    def as_given(self, f):
        return self.best if self.best is not None and self.least == f else np.float64(f)


_GO_ON, _ENOUGH = 0.0, 1.0


def _watcher(tell):
    out = np.zeros(1)

    def watch(row):
        r = row[0]
        f, violation, evals, iters = r[-4:].tolist()
        out[0] = _ENOUGH if tell(r[:-4].copy(), f, violation, int(evals), int(iters)) else _GO_ON
        return out
    return watch


def _call(kernel, x0, lower, upper, scale, extra, numbers, functions, maxfev, maxiter, target=np.nan, noise=(1, 0.0, 4.0)):
    """a run: x, a dict of the nine numbers, and the kernel's further arrays; or the kernel's error"""
    got = _algos.call("descent", kernel, (_row(x0), lower, upper, scale, *extra),
                      (maxfev, maxiter, target, *noise, len(functions) > 1, *numbers), functions)
    if type(got) is int:
        return got
    keys = ("f", "violation", "nfev", "nit", "restarts", "f_start", "radius", "noise", "status")
    info = dict(zip(keys, got[1].tolist()))
    for k in ("nfev", "nit", "restarts", "status"):
        info[k] = int(info[k])
    return got[0], info, got[2:]


def _box(bounds):
    if bounds is None:
        return None, None
    lower, upper = _row(bounds.lb), _row(bounds.ub)
    if np.isnan(lower).any() or np.isnan(upper).any():
        raise ValueError("a bound can't be NaN: -inf, inf or None is no bound")
    return lower, upper


def _real(x0, what):
    if np.iscomplexobj(x0):
        raise TypeError(f"{what}: x0 must be real")
    return _row(x0)


# ---------------------------------------------------------------------------------------------- Powell

def minimize_powell(func, x0, args=(), callback=None, bounds=None, xtol=1e-4, ftol=1e-4, maxiter=None, maxfev=None,
                    disp=False, direc=None, return_all=False, **unknown_options):
    _check_unknown_options(unknown_options)
    x = _real(x0, "Powell's method")
    n = len(x)
    if maxiter is None and maxfev is None:
        maxiter = maxfev = n * 1000
    elif maxiter is None:
        maxiter = n * 1000 if maxfev == np.inf else np.inf
    elif maxfev is None:
        maxfev = n * 1000 if maxiter == np.inf else np.inf
    if maxfev <= 0:
        raise _MaxFuncCallError("Too many function calls")
    if not xtol >= 0:
        raise ValueError(f"tolerance should be >= 0, got {xtol * 100!r}")
    lower, upper = _box(bounds)
    free = np.ones(n, bool) if bounds is None else lower != upper
    if direc is None:
        whole, given = np.eye(n), None
    else:
        whole = np.array(direc, dtype=float)
        if whole.shape != (n, n):
            raise ValueError(f"direc must have shape ({n}, {n}), not {whole.shape}")
        if np.linalg.matrix_rank(whole) != n:
            _unsupported("Powell's method with direc that is not full rank (it leaves some variables as they are)")
        if not free.all():
            _unsupported("Powell's method with direc and variables fixed by their bounds")
        given = whole.reshape(-1).copy()
    if bounds is not None and (np.any(lower > x) or np.any(x > upper)):
        warnings.warn("Initial guess is not within the specified bounds", OptimizeWarning, stacklevel=3)

    f = _Objective(func, args)
    vecs, rounds, before = [x.copy()], 0, 0

    def tell(xk, fk, _violation, _evals, iters):
        nonlocal rounds
        rounds = before + iters
        if return_all:
            vecs.append(xk)
        return _call_callback_maybe_halt(callback, OptimizeResult(x=xk, fun=f.as_given(fk)))

    got = None
    if np.isfinite(x).all():
        # (xtol 0 is allowed, as in SciPy: the line searches have an absolute tolerance beside it)
        got = _call("powell", x, lower, upper, None, (given,), (max(xtol, 1e-300), ftol), (f, _watcher(tell)),
                    _count(maxfev), _count(maxiter))
        # In a box the directions may come to lie so that the bounds stop each of them where f still falls, and SciPy
        # says success there.  So a run in a box starts again along the axes, until their first round finds nothing
        # lower: then no variable by itself can lower f, which for a smooth f is the condition for a minimum in a box.
        # (Beside one infinite bound SciPy searches over the arctangent, too coarse for a start of 1e5.  The new runs have
        # a window of 10 times the size of x there, which moves with x.)
        half = np.zeros(n, bool) if bounds is None else np.isinf(lower) != np.isinf(upper)
        more = bounds is not None and (half.any() or rounds > 1)
        while (more and type(got) is tuple and got[1]["status"] == CONVERGED and f.calls[0] < maxfev and rounds < maxiter):
            before, at = rounds, got[0]
            reach = 10 * np.maximum(1, np.abs(at))
            got = _call("powell", at, np.where(half, np.maximum(lower, at - reach), lower),
                        np.where(half, np.minimum(upper, at + reach), upper), None, (None,), (max(xtol, 1e-300), ftol),
                        (f, _watcher(tell)), _count(maxfev - f.calls[0]), _count(maxiter - rounds))
            more = rounds - before > 1
    if got is None or got == NOT_FINITE:
        # SciPy goes on from here and gives a point of NaN, or says success where all it saw was infinite
        if got is None:
            f.value(x)
        elif bounds is not None:
            x = np.clip(x, lower, upper)
        fval, nit, status = f.first, 0, 3
        message = _status_message["nan"] if got is None or np.isnan(fval) else "The function is not finite at the start."
    elif type(got) is int:
        _refuse(got, "Powell's method")
    else:
        x, info, (last,) = got
        fval, nit = f.as_given(info["f"]), rounds
        if free.any():
            whole = whole.copy()
            whole[np.ix_(free, free)] = last
        if f.calls[0] >= maxfev:
            status, message = 1, _status_message["maxfev"]
        elif nit >= maxiter:
            status, message = 2, _status_message["maxiter"]
        elif info["status"] == STALLED:
            status, message = 5, "Stopped: not every direction could be searched from this point."
        elif not abs(info["f"]) < 1e300 or np.abs(x).max() > 1e300:
            status, message = 5, "Stopped: the function falls beyond the range of the numbers."
        else:
            status, message = 0, _status_message["success"]
    if disp:
        _print_success_message_or_warn(status, message, RuntimeWarning)
        print(f"         Current function value: {fval:f}")
        print(f"         Iterations: {nit:d}")
        print(f"         Function evaluations: {f.calls[0]:d}")
    result = OptimizeResult(fun=fval, direc=whole, nit=nit, nfev=f.calls[0], status=status, success=status == 0,
                            message=message, x=x)
    if return_all:
        result["allvecs"] = vecs
    return result


def fmin_powell(func, x0, args, xtol, ftol, maxiter, maxfun, full_output, disp, retall, callback, direc):
    res = minimize_powell(func, x0, args, callback=_wrap_callback(callback), xtol=xtol, ftol=ftol, maxiter=maxiter,
                          maxfev=maxfun, disp=disp, direc=direc, return_all=retall)
    if full_output:
        got = (res["x"], res["fun"], res["direc"], res["nit"], res["nfev"], res["status"])
        return got + (res["allvecs"],) if retall else got
    return (res["x"], res["allvecs"]) if retall else res["x"]


# ---------------------------------------------------------------------------------------------- COBYLA

_COBYLA = {0: "the trust region radius reaches its lower bound.", 1: "the target function value is achieved.",
           3: "the objective function has been evaluated MAXFUN times.", -1: "NaN or Inf occurs in x.",
           -2: "the objective function returns NaN/+Inf.", 7: "rounding errors are becoming damaging.",
           30: "the callback function requested termination"}
_INFEASIBLE = ("Did not converge to a solution satisfying the constraints. See `maxcv` for the magnitude of the "
               "violation.")


def _constraint(i, con):
    """whether a constraint given as a dict is an equation, and its function of x"""
    try:
        kind = con["type"].lower()
    except KeyError as e:
        raise KeyError(f"Constraint {i} has no type defined.") from e
    except TypeError as e:
        raise TypeError("Constraints must be a sequence of dictionaries.") from e
    except AttributeError as e:
        raise TypeError("Constraint's type must be a string.") from e
    if kind not in ("eq", "ineq"):
        raise ValueError(f"Unknown constraint type '{con['type']}'.")
    if "fun" not in con:
        raise ValueError(f"Constraint {i} has no function defined.")
    fun, args = con["fun"], tuple(con.get("args", ()))
    return kind == "eq", lambda x: fun(x, *args)


def minimize_cobyla(fun, x0, args=(), constraints=(), rhobeg=1.0, tol=1e-4, maxiter=1000, disp=0, catol=None,
                    f_target=-np.inf, callback=None, bounds=None, **unknown_options):
    held = [_constraint(i, con) for i, con in enumerate(constraints)]
    return _cobyla(fun, x0, args, held, rhobeg, tol, maxiter, disp, catol, f_target, callback, bounds, unknown_options)


def _cobyla(fun, x0, args, held, rhobeg, tol, maxiter, disp, catol, f_target, callback, bounds, unknown_options):
    _check_unknown_options(unknown_options)
    disp = 0 if disp is None else disp
    if disp not in (0, 1, 2, 3):
        raise ValueError("disp argument to minimize must be 0, 1, 2, or 3,                          "
                         f"received {disp}")
    x = _real(x0, "COBYLA")
    n = len(x)
    if n == 0:
        raise ValueError(f"COBYLA: {_ERRORS[-10]}")
    eps = float(np.finfo(float).eps)

    def invalid(name, rule, value):
        warnings.warn(f"COBYLA: Invalid {name}; it should be {rule}; it is set to {value}", UserWarning, stacklevel=5)
        return value

    # (what SciPy takes instead of an option it can't use, with its warning)
    if maxiter < n + 2:
        maxiter = invalid("MAXFUN", "at least num_vars + 2", n + 2)
    if not (0 < rhobeg < np.inf):
        rhobeg = invalid("RHOBEG", "a positive number", max(10 * tol, 1) if 0 < tol < np.inf else 1)
    if abs(rhobeg - tol) < 100 * eps * max(abs(rhobeg), 1):
        tol = rhobeg
    if not (0 < tol <= rhobeg):
        tol = invalid("RHOEND", "a positive number and RHOEND <= RHOBEG", max(eps, min(0.1 * rhobeg, 1e-6)))
    catol = eps ** 0.5 if catol is None else catol
    if not 0 <= catol < np.inf:
        catol = invalid("CTOL", "a nonnegative number", eps ** 0.5)
    target = np.nan if f_target == -np.inf else f_target

    lower, upper = _box(bounds)
    if bounds is not None:
        x = np.clip(x, lower, upper)
    f = _Objective(fun, args)
    # The equations go last.  How many numbers each constraint has is known after its first call, so the first point is
    # computed here, once, in SciPy's order: f, then the constraints.
    order = [i for i, h in enumerate(held) if not h[0]] + [i for i, h in enumerate(held) if h[0]]
    sizes = None

    def point(x):
        nonlocal sizes
        fx = f.value(x)
        c = [np.atleast_1d(np.asarray(h[1](np.copy(x)), dtype=np.float64)).reshape(-1) for h in held]
        if sizes is None:
            sizes = [len(v) for v in c]
        elif sizes != [len(v) for v in c]:
            raise ValueError("COBYLA: a constraint must give the same number of values at each point")
        return np.concatenate([[fx], *[c[i] for i in order]])

    start = point(x) if np.isfinite(x).all() else None
    waiting = start

    def values(X):
        nonlocal waiting
        if waiting is not None:
            v, waiting = waiting, None
            return v
        return point(X[0])

    functions = [values]
    if callback is not None:
        named = set(wrapped_inspect_signature(callback).parameters) == {"intermediate_result"}

        def tell(xk, fk, violation, evals, iters):
            try:
                if named:
                    callback(intermediate_result=OptimizeResult(x=xk, fun=np.float64(fk), nfev=before[0] + evals,
                                                                nit=before[1] + iters - 1,
                                                                maxcv=np.float64(violation)))
                else:
                    callback(xk)
                return False
            except StopIteration:
                return True
        functions.append(_watcher(tell))

    got, c, before = None, np.zeros(0), [0, 0]
    if start is not None:
        equations = sum(sizes[i] for i, h in enumerate(held) if h[0])

        def search(x, last):
            return _call("constrained", x, lower, upper, None, (),
                         (sum(sizes) - equations, equations, rhobeg, last, catol),
                         functions, _count(maxiter - before[0]), 2**32 - 1, target)
        got, last = search(x, tol), tol
        # A curved constraint is broken by about the square of the last radius at the end of a search, which can be more
        # than catol; the kernel then has an older point and says that it stalled.  A smaller radius breaks it by less.
        while (type(got) is tuple and got[1]["status"] == STALLED and before[0] + got[1]["nfev"] < maxiter
               and last > max(tol * 1e-4, 1e-9)):
            before[:] = before[0] + got[1]["nfev"], before[1] + got[1]["nit"]
            last = max(last * 0.01, 1e-9)
            got = search(got[0], last)
        if type(got) is int and got != NOT_FINITE:
            _refuse(got, "COBYLA")
    if type(got) is tuple:
        x, info, (c,) = got
        fval, maxcv, nfev = info["f"], info["violation"], before[0] + info["nfev"]
        status = {CONVERGED: 0, MAXFEV: 3, TARGET: 1, STALLED: 7, STOPPED: 30}[info["status"]]
    elif start is None:
        fval, maxcv, nfev, status = f.value(x), 0.0, 1, -1
    else:
        fval, c, nfev, status = start[0], start[1:], 1, -2
        broken = np.abs(c)
        k = len(c) - equations
        broken[:k] = np.maximum(-c[:k], 0)
        maxcv = float(np.max(broken)) if len(c) else 0.0
    fval, maxcv = np.float64(fval), np.float64(maxcv)
    if not maxcv <= catol:
        success, message = False, _INFEASIBLE
    else:
        success, message = status in (0, 1), f"Return from COBYLA because {_COBYLA[status]}"
    if disp:
        between = " " if n <= 2 else "\n"
        print(("\n" if disp >= 2 else "") + f"Return from COBYLA because {_COBYLA[status]}\n"
              f"Number of function values = {nfev}   Least value of F = {fval}"
              + (f"   Constraint violation = {maxcv}" if len(c) else "") + f"\nThe corresponding X is:{between}{x}"
              + (f"\nThe constraint value is:{' ' if len(c) <= 2 else chr(10)}{-c}" if len(c) else "") + "\n")
    return OptimizeResult(x=x, status=status, success=bool(success), message=message, nfev=np.int64(nfev), fun=fval,
                          maxcv=maxcv)


def fmin_cobyla(func, x0, cons, args, consargs, rhobeg, rhoend, maxfun, disp, catol, callback):
    err = "cons must be a sequence of callable functions or a single callable function."
    try:
        len(cons)
    except TypeError as e:
        if not callable(cons):
            raise TypeError(err) from e
        cons = [cons]
    else:
        for c in cons:
            if not callable(c):
                raise TypeError(err)
    consargs = args if consargs is None else consargs
    held = [(False, lambda x, c=c: c(x, *consargs)) for c in cons]
    x0 = np.atleast_1d(np.asarray(x0, dtype=float))
    sol = _cobyla(func, x0, args, held, rhobeg, rhoend, maxfun, disp, catol, -np.inf, callback, None, {})
    if disp and not sol["success"]:
        print(f"COBYLA failed to find a solution: {sol.message}")
    return sol["x"]


# ---------------------------------------------------------------------------------------------- COBYQA

_COBYQA = {0: "The lower bound for the trust-region radius has been reached",
           1: "The target objective function value has been reached",
           2: "All variables are fixed by the bound constraints",
           3: "The callback requested to stop the optimization procedure",
           5: "The maximum number of function evaluations has been exceeded",
           6: "The maximum number of iterations has been exceeded",
           -2: "The trust-region radius can't be made smaller without rounding errors"}


def minimize_cobyqa(fun, x0, args=(), bounds=None, constraints=(), callback=None, disp=False, maxfev=None, maxiter=None,
                    f_target=-np.inf, feasibility_tol=1e-8, initial_tr_radius=1.0, final_tr_radius=1e-6, scale=False,
                    **unknown_options):
    _check_unknown_options(unknown_options)
    if len(constraints):
        _unsupported("minimize's method 'COBYQA' with constraints (method='COBYLA' takes them; bounds are taken)")
    x = _real(x0, "COBYQA")
    n = len(x)
    if n == 0:
        raise ValueError("`lb` and `ub` must be non-empty.")
    if callback is not None and not callable(callback):
        raise TypeError("The callback must be a callable function.")
    maxfev = int(maxfev) if maxfev is not None else 500 * n
    maxiter = int(maxiter) if maxiter is not None else 1000 * n
    first, last, target = float(initial_tr_radius), float(final_tr_radius), float(f_target)
    if not first > 0:
        raise ValueError("The initial trust-region radius must be positive.")
    if not last >= 0:
        raise ValueError("The final trust-region radius must be nonnegative.")
    if first < last:
        raise ValueError("The initial trust-region radius must be greater than or equal to the final trust-region radius.")
    if maxfev <= 0:
        raise ValueError("The maximum number of function evaluations must be positive.")
    if maxiter <= 0:
        raise ValueError("The maximum number of iterations must be positive.")
    lower, upper = _box(bounds)
    size, fixed = None, False
    if bounds is not None:
        x, fixed = np.clip(x, lower, upper), bool(np.all(lower == upper))
        if scale and np.isfinite(lower).all() and np.isfinite(upper).all():
            # (to [-1, 1], up to a factor below 2: the kernel takes powers of two, which round nothing)
            size = np.where(lower == upper, 1.0, 0.5 * upper - 0.5 * lower)

    name = getattr(fun, "__name__", "fun")
    shown = {"precision": 3, "threshold": 1000, "edgeitems": 3}
    asked = 0
    best = [None, np.inf]
    named = callback is not None and set(wrapped_inspect_signature(callback).parameters) == {"intermediate_result"}
    halted = False

    def value(X):
        nonlocal asked, halted
        x = X[0].copy()
        fx = _number(np.squeeze(fun(np.copy(x), *args))[()])
        asked += 1
        if disp:
            with np.printoptions(**shown):
                print(f"{name}({x}) = {fx}")
        if best[0] is None or fx < best[1] or best[1] != best[1]:
            best[:] = x, fx
        # (after each value, as SciPy does, not after each iteration)
        if callback is not None:
            try:
                if named:
                    callback(intermediate_result=OptimizeResult(x=best[0].copy(), fun=np.float64(best[1])))
                else:
                    callback(best[0].copy())
            except StopIteration:
                halted = True
                raise
        out[0] = fx
        return out

    out = np.zeros(1)
    if disp and not fixed:
        print("Starting the optimization procedure.")
        print(f"Initial trust-region radius: {first}.")
        print(f"Final trust-region radius: {last}.")
        print(f"Maximum number of function evaluations: {maxfev}.")
        print(f"Maximum number of iterations: {maxiter}.")
        print()
    nit, got = 0, None
    if np.isfinite(x).all():
        try:
            got = _call("quadratic", x, lower, upper, size, (), (first, max(last, 1e-300)), (value,), _count(maxfev),
                        _count(maxiter), np.nan if target == -np.inf else target)
        except StopIteration:
            if not halted:
                raise
            got = STOPPED
        if type(got) is int and got not in (NOT_FINITE, STOPPED):
            _refuse(got, "COBYQA")
    else:
        value(x[None, :])
    if type(got) is tuple:
        x, info, _ = got
        fval, nit = info["f"], info["nit"]
        status = {CONVERGED: 2 if fixed else 0, MAXFEV: 5, MAXITER: 6, TARGET: 1, STALLED: -2}[info["status"]]
        if status == -2 and last < info["radius"] <= 1e-7 * max(1.0, np.abs(x).max()):
            # (a last radius that the numbers can't resolve: the values are flat to rounding from here on)
            status = 0
    elif got == STOPPED:
        x, fval, status = *best, 3
    else:
        fval, status = best[1], -2
    message = _COBYQA[status] if status != -2 or type(got) is tuple else "The function is not finite at the start"
    if disp:
        print(f"\n{message}.\nNumber of function evaluations: {asked}.\nNumber of iterations: {nit}.\n"
              f"Least value of {name}: {fval}.\nMaximum constraint violation: 0.0.")
        with np.printoptions(**shown):
            print(f"Corresponding point: {x}.")
    return OptimizeResult(message=message, success=bool(status in (0, 1, 2, 3) and np.isfinite(fval)), status=status, x=x,
                          fun=np.float64(fval), maxcv=np.float64(0.0), nfev=asked, nit=nit)
