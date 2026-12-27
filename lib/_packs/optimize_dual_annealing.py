"""scipy.optimize.dual_annealing and basinhopping for Sagebrush, over the kernels of engine/algo-optimize-dual-annealing.

The arguments, their checks and messages, the local searches and the results are those of SciPy 1.18.1's
scipy/optimize/_dual_annealing.py and _basinhopping.py (BSD 3-Clause, see NOTICE.md).  The kernels draw from the caller's
NumPy generator in SciPy's order, so a seeded run takes SciPy's path up to rounding (SPEC.md there lists where they part).
"""

from inspect import Parameter, Signature
from math import ceil, floor, inf, isfinite
from operator import index
from sys import float_info

import numpy as np
import _algos

from _packs.diffevol import _DEFAULT, _generator
from scipy.optimize import Bounds, OptimizeResult, minimize, new_bounds_to_old, wrapped_inspect_signature

_MOST = 2**53  # (a count crosses to the kernel as a double)


def _number(y):
    """a value of the caller's function as a float"""
    if isinstance(y, float):
        return y
    a = np.asarray(y)
    if a.dtype.kind in "US":
        raise TypeError("the objective function must return a number, not text")
    if a.size != 1:
        bool(a != 0)  # (NumPy's ValueError, as SciPy's comparison gives it)
        raise ValueError("The user-provided objective function must return a scalar value.")
    return float(a.reshape(-1)[0])


def anneal(func, bounds, args, maxiter, minimizer_kwargs, initial_temp, restart_temp_ratio, visit, accept, maxfun, rng,
           seed, no_local_search, callback, x0):
    if isinstance(bounds, Bounds):
        bounds = new_bounds_to_old(bounds.lb, bounds.ub, len(bounds.lb))
    if x0 is not None and not len(x0) == len(bounds):
        raise ValueError('Bounds size does not match x0')
    lu = list(zip(*bounds))
    lower, upper = np.array(lu[0]), np.array(lu[1])
    if lower.dtype.kind not in "biuf" or upper.dtype.kind not in "biuf":
        raise TypeError("the bounds must be numbers")  # (None, too: a box has to be finite)
    if restart_temp_ratio <= 0. or restart_temp_ratio >= 1.:
        raise ValueError('Restart temperature ratio has to be in range (0, 1)')
    if np.any(np.isinf(lower)) or np.any(np.isinf(upper)) or np.any(np.isnan(lower)) or np.any(np.isnan(upper)):
        raise ValueError('Some bounds values are inf values or nan values')
    if not np.all(lower < upper):
        raise ValueError('Bounds are not consistent min < max')
    args = (*args,)
    maxiter = index(maxiter)
    if maxiter < 0:
        raise ValueError("maxiter must be 0 or more")  # (SciPy: a loop without end)
    if x0 is not None:
        x0 = np.array(x0, dtype=np.float64)
        if x0.shape != lower.shape:
            raise ValueError('Bounds size does not match x0')

    # the local search, as SciPy sets it up
    options = dict(minimizer_kwargs or {})
    options.pop("args", None)
    if not options:
        options = {"method": "L-BFGS-B", "options": {"maxiter": min(max(6 * len(lower), 100), 1000)},
                   "bounds": list(zip(lower, upper))}
    else:
        def with_args(f):
            return lambda *x: f(*x, *args)
        for name in ("jac", "hess", "hessp"):
            if callable(options.get(name)):
                options[name] = with_args(options[name])
    gen = _generator(rng, seed)

    nfev = njev = nhev = 0
    # the last value as func returned it, and the best one (the result has it in the type that func gave it)
    last = best = None
    searched = "annealing"
    one, found = np.empty(1), np.empty(len(lower) + 2)

    def evaluate(x):
        nonlocal nfev
        nfev += 1
        return func(x, *args)

    def value(X):
        nonlocal last, best, searched
        searched = "annealing"
        last = evaluate(X[0])
        if last is None:
            raise ValueError('Objective function is returning None')
        one[0] = y = _number(last)
        if best is None and isfinite(y):
            best = last
        return one

    def normals(X):
        return gen.normal(size=int(X[0, 0]))

    def search(X):
        nonlocal last, njev, nhev, searched
        before = nfev
        r = minimize(evaluate, X[0, 2:].copy(), **options)
        njev += r.get("njev", 0)
        nhev += r.get("nhev", 0)
        last, searched = r.fun, "local search" if X[0, 0] == 1 else "dual annealing"
        found[0], found[1] = nfev - before, _number(last)
        found[2:] = r.x
        return found

    def improved(X):
        nonlocal best
        best = last
        by = int(X[0, 0])
        # (a new start that is the best point yet: SciPy doesn't keep it)
        one[0] = callback is not None and bool(callback(X[0, 2:].copy(), best, 0 if by == 3 else by))
        return one

    # arrays and numbers: the row ANNEAL in engine/algos-optimize/src/dual_annealing.rs; gives x and four numbers
    got = _algos.call("optimize", "dual-annealing",
                      (np.ascontiguousarray(lower, dtype=np.float64), np.ascontiguousarray(upper, dtype=np.float64), x0),
                      (min(maxiter, _MOST), initial_temp, restart_temp_ratio, visit, accept,
                       max(1, ceil(maxfun)) if maxfun < _MOST else -1, bool(no_local_search)),
                      (value, normals, search, improved), gen)
    if type(got) is int:
        raise ValueError(_ANNEALING.get(got, "dual_annealing: the kernel refused the problem"))
    x, (_, nit, _, status) = got[0], got[1].tolist()
    message = ("Maximum number of iteration reached" if status == 0
               else f"Maximum number of function call reached during {searched}" if status == 1
               else "Callback function requested to stop early by returning True")
    return OptimizeResult(success=status == 0, status=0, x=x, fun=best, nit=int(nit), nfev=nfev, njev=njev, nhev=nhev,
                          message=[message])


_ANNEALING = {-11: "dual_annealing: the bounds are too far apart for a double",
              -12: "dual_annealing: visit must be above 1 and below 3, accept finite and below 1, and initial_temp "
                   "positive and finite",
              -13: "dual_annealing: x0 must be within the bounds",
              -14: "Stopping algorithm because function create NaN or (+/-) infinity values even with trying new random "
                   "parameters",
              -15: "dual_annealing: the generator gave a number out of its range"}


class _Displacement:
    """SciPy's default step, for the runs in which Python takes the steps"""

    def __init__(self, stepsize, gen):
        self.stepsize, self.gen = stepsize, gen

    def __call__(self, x):
        x += self.gen.uniform(-self.stepsize, self.stepsize, np.shape(x))
        return x


_NEW_TEST = Signature([Parameter(name, Parameter.KEYWORD_ONLY) for name in ("res_new", "res_old")])


def hop(func, x0, niter, T, stepsize, minimizer_kwargs, take_step, accept_test, callback, interval, disp, niter_success,
        rng, seed, target_accept_rate, stepwise_factor):
    if target_accept_rate <= 0. or target_accept_rate >= 1.:
        raise ValueError('target_accept_rate has to be in range (0, 1)')
    if stepwise_factor <= 0. or stepwise_factor >= 1.:
        raise ValueError('stepwise_factor has to be in range (0, 1)')
    x0 = np.array(x0)
    gen = _generator(rng, seed)
    options = {} if minimizer_kwargs is None else dict(minimizer_kwargs)
    if take_step is not None and not callable(take_step):
        raise TypeError("take_step must be callable")
    if accept_test is not None and not callable(accept_test):
        raise TypeError("accept_test must be callable")
    by_result = accept_test is not None and wrapped_inspect_signature(accept_test) == _NEW_TEST
    # the kernel takes the default steps, but for those that report themselves or that only NumPy can take
    own = take_step
    if own is None and (disp or np.ndim(stepsize) or not isinstance(interval, (int, np.integer))):
        own = _Displacement(stepsize, gen)
    adapts = own is None or hasattr(own, "stepsize")
    if adapts and interval == 0:
        raise ValueError("interval must not be 0")
    # (a run that is never warmer than any rise: 1/T is 0 in SciPy, too)
    T = float_info.max if T == inf else T
    niter = max(0, index(niter))

    res = OptimizeResult(minimization_failures=0)
    # the last minimization, the current minimum and the best one: each its result, value, and whether it counts
    new = now = best = None
    steps = accepted = 0
    one, out = np.empty(1), np.empty(x0.size + 2)

    def displaced(x):
        nonlocal steps
        steps += 1
        if adapts and steps % interval == 0:
            old, rate = own.stepsize, accepted / steps
            if rate > target_accept_rate:
                own.stepsize /= stepwise_factor
            else:
                own.stepsize *= stepwise_factor
            if disp:
                print(f"adaptive stepsize: acceptance rate {rate:f} target {target_accept_rate:f} new stepsize "
                      f"{own.stepsize:g} old stepsize {old:g}")
        return own(x)

    def descend(X):
        nonlocal new
        if now is None:
            x = np.copy(x0)
        else:
            # (in the precision of the minimum it starts from, as the caller's function had it)
            x = X[0].astype(now[0].x.dtype)
            x = x if own is None else displaced(x)
        r = minimize(func, x, **options)
        fun = _number(r.fun)
        good = bool(r.success) and isfinite(fun) and bool(np.all(np.isfinite(r.x)))
        new = r, fun, good
        for name in ("nfev", "njev", "nhev"):
            if name in r:
                res[name] = res.get(name, 0) + r[name]
        if disp and not good:
            print("warning: basinhopping: local minimization failure")
        out[0], out[1] = fun, good
        out[2:] = r.x
        return out

    def tested(X):
        r, old = new[0], now[0]
        answer = (accept_test(res_new=r, res_old=old) if by_result
                  else accept_test(f_new=r.fun, x_new=r.x, f_old=old.fun, x_old=np.copy(old.x)))
        if answer is None:
            raise ValueError("accept_tests must return True, False, or 'force accept'")
        one[0] = 2 if isinstance(answer, str) and answer == 'force accept' else not answer
        return one

    def hopped(X):
        nonlocal now, best, accepted
        r, fun, good = new
        one[0] = 0
        if now is None:
            now = best = new
            if disp:
                print(f"basinhopping step 0: f {fun:g}")
            if callable(callback):
                callback(r.x, r.fun, True)
            return one
        taken = bool(X[0, 0] != 0)  # (SciPy's is Python's, too)
        accepted += taken
        if own is not None and not adapts and hasattr(own, "report"):
            own.report(taken, f_new=r.fun, x_new=r.x, f_old=now[0].fun, x_old=np.copy(now[0].x))
        # (the kernel's rule for the best minimum, whose whole result is kept here)
        better = taken and good and (fun < best[1] or not best[2])
        if taken:
            now = new
        if better:
            best = new
        if disp:
            print(f"basinhopping step {steps}: f {now[1]:g} trial_f {fun:g} accepted {taken} lowest_f {best[1]:g}")
            if better:
                print(f"found new global minimum on step {steps} with function value {fun:g}")
        if callable(callback):
            one[0] = bool(callback(r.x, r.fun, taken))
        return one

    # array and numbers: the row HOP in engine/algos-optimize/src/dual_annealing.rs
    got = _algos.call("optimize", "basin-hopping", (np.array(x0, dtype=np.float64).reshape(-1),),
                      (min(niter, _MOST), T, *((stepsize, abs(interval)) if own is None else (0, 1)),
                       -1 if niter_success is None or not niter_success < _MOST else max(0, floor(niter_success)),
                       target_accept_rate, stepwise_factor, own is not None, accept_test is not None),
                      (descend, tested, hopped), gen)
    if type(got) is int:
        raise ValueError(_HOPPING.get(got, "basinhopping: the kernel refused the problem"))
    nit, failures, status = got[0].tolist()
    res.minimization_failures = int(failures)
    lowest = res.lowest_optimization_result = best[0]
    res.x, res.fun = np.copy(lowest.x), lowest.fun
    # (SciPy's words, the missing space too)
    res.message = ["requested number of basinhopping iterations completed successfully" if status == 0
                   else "success condition satisfied" if status == 2
                   else "callback function requested stop early byreturning True"]
    res.nit, res.success = int(nit), best[2]
    return res


_HOPPING = {-10: "basinhopping: x0 has no variables",
            -12: "basinhopping: T must be 0 or more, stepsize 0 or more and finite",
            -13: "basinhopping: x0 must be finite",
            -15: "basinhopping: the generator gave a number out of its range"}
