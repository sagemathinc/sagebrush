"""scipy.optimize.differential_evolution for Sagebrush, over the kernel of engine/algo-diffevol.

The arguments, their checks and messages, the polishing and the result are those of SciPy 1.18.1's
scipy/optimize/_differentialevolution.py (BSD 3-Clause, see NOTICE.md), its DifferentialEvolutionSolver rewritten as
one function.  The kernel draws from the caller's NumPy generator in SciPy's order, so a seeded run gives SciPy's
points (engine/algo-diffevol/SPEC.md lists where the two part).
"""

import warnings
from operator import index

import numpy as np
import _algos

from scipy.optimize import (Bounds, OptimizeResult, minimize, new_bounds_to_old, _status_message, _unsupported,
                            _workers_map, _wrap_callback)

_MUTATIONS = {"best1": 0, "best2": 1, "rand1": 2, "rand2": 3, "currenttobest1": 4, "randtobest1": 5}
_INIT_ERROR = ("The population initialization method must be one of 'latinhypercube' or 'random', or an array of "
               "shape (S, N) where N is the number of parameters and S>5")
_DEFAULT = object()


def _generator(rng, seed):
    """the generator, as SciPy reads rng= (np.random.default_rng) and seed= (the legacy RandomState)"""
    if rng is not _DEFAULT:
        return np.random.default_rng(rng)
    if seed is _DEFAULT or seed is None or seed is np.random:
        return np.random.mtrand._rand
    if isinstance(seed, (int, np.integer)):
        return np.random.RandomState(seed)
    if isinstance(seed, (np.random.RandomState, np.random.Generator)):
        return seed
    raise ValueError(f"'{seed}' cannot be used to seed a numpy.random.RandomState instance")


class _Constraint:
    """bounds on x given as a constraint: how much each is violated"""

    def __init__(self, bounds, n):
        self.lb, self.ub = (np.asarray(b, dtype=float) for b in (bounds.lb, bounds.ub))
        if self.lb.size == 1:
            self.lb = np.resize(self.lb, n)
        if self.ub.size == 1:
            self.ub = np.resize(self.ub, n)

    def violation(self, x):
        return np.maximum(self.lb - x, 0) + np.maximum(x - self.ub, 0)


def solve(func, bounds, args, strategy, maxiter, popsize, tol, mutation, recombination, rng, seed, callback, disp,
          polish, init, atol, updating, workers, constraints, x0, integrality, vectorized):
    gen = _generator(rng, seed)
    if callable(strategy):
        _unsupported("differential_evolution with a strategy given as a function")
    if strategy not in {m + c for m in _MUTATIONS for c in ("bin", "exp")}:
        raise ValueError("Please select a valid mutation strategy")
    callback = _wrap_callback(callback, "differential_evolution")
    if updating not in ("immediate", "deferred"):  # (SciPy: an AttributeError of its own, about '_updating')
        raise ValueError(f"differential_evolution: updating must be 'immediate' or 'deferred', not {updating!r}")
    deferred = updating == "deferred"
    if workers != 1 and updating == "immediate":
        warnings.warn("differential_evolution: the 'workers' keyword has overridden updating='immediate' to "
                      "updating='deferred'", UserWarning, stacklevel=3)
        deferred = True
    if vectorized and workers != 1:
        warnings.warn("differential_evolution: the 'workers' keyword overrides the 'vectorized' keyword", stacklevel=3)
        vectorized = False
    if vectorized and updating == "immediate":
        warnings.warn("differential_evolution: the 'vectorized' keyword has overridden updating='immediate' to "
                      "updating='deferred'", UserWarning, stacklevel=3)
        deferred = True
    if not vectorized and not workers and int(workers) != 1:
        raise RuntimeError("Number of workers specified must be -1, an int >= 1, or an object with a 'map' method")
    mapper = None if vectorized else _workers_map(workers)

    if (not np.all(np.isfinite(mutation)) or np.any(np.array(mutation) >= 2) or np.any(np.array(mutation) < 0)):
        raise ValueError('The mutation constant must be a float in '
                         'U[0, 2), or specified as a tuple(min, max)'
                         ' where min < max and min, max are in U[0, 2).')
    if hasattr(mutation, "__iter__") and len(mutation) > 1:
        factors = sorted([float(mutation[0]), float(mutation[1])])
    else:
        factors = [float(np.asarray(mutation).reshape(-1)[0]), np.nan]

    if isinstance(bounds, Bounds):
        limits = np.array(new_bounds_to_old(bounds.lb, bounds.ub, len(bounds.lb)), dtype=float).T
    else:
        limits = np.array(bounds, dtype=float).T
    if np.size(limits, 0) != 2 or not np.all(np.isfinite(limits)):
        raise ValueError('bounds should be a sequence containing finite '
                         'real valued (min, max) pairs for each value'
                         ' in x')
    maxiter = 1000 if maxiter is None else maxiter
    # (SciPy takes a pair in either order)
    lo, hi = np.minimum(limits[0], limits[1]), np.maximum(limits[0], limits[1])
    n = lo.size
    whole = None
    if integrality is not None and np.any(integrality):
        whole = np.asarray(np.broadcast_to(integrality, n), bool)
        if not (np.ceil(limits[0])[whole] <= np.floor(limits[1])[whole]).all():
            raise ValueError("One of the integrality constraints does not"
                             " have any possible integer values between"
                             " the lower/upper bounds.")
    varying = n - np.count_nonzero((lo == hi) & ~(np.zeros(n, bool) if whole is None else whole))
    size = max(5, popsize * max(1, varying))

    # the units of the population: of the bounds as given, for an integer variable too, as in SciPy (and in the kernel)
    width = hi - lo

    def unit(points):
        with np.errstate(divide="ignore"):
            per = 1 / width
        per[~np.isfinite(per)] = 0
        return (points - 0.5 * (lo + hi)) * per + 0.5

    members, start = None, 0
    if isinstance(init, str):
        if init == "random":
            start = 1
        elif init in ("sobol", "halton"):
            _unsupported(f"differential_evolution(init={init!r})")
        elif init != "latinhypercube":
            raise ValueError(_INIT_ERROR)
        size = index(size)  # (3.5 * 2 members, a float: a TypeError)
    else:
        given = np.asarray(init, dtype=np.float64)
        if np.size(given, 0) < 5 or len(given.shape) != 2 or given.shape[1] != n:
            raise ValueError("The population supplied needs to have shape (S, len(x)), where S > 4.")
        members, start = np.ascontiguousarray(np.clip(unit(given), 0, 1)), 2
        size = len(given)
    if x0 is not None:
        x0 = np.asarray(x0, dtype=float)
        t = unit(x0)
        if ((t > 1.0) | (t < 0.0)).any():
            raise ValueError("Some entries in x0 lay outside the specified bounds")
        # (a number for all, or one row in any shape, as NumPy assigns it)
        row = np.empty(n)
        row[:] = np.clip(x0, lo, hi)
        x0 = row

    held = []
    for c in (constraints if hasattr(constraints, "__len__") else [constraints]):
        if not isinstance(c, Bounds):
            _unsupported("a constraint of differential_evolution other than Bounds")
        held.append(_Constraint(c, n))
    count = sum(c.lb.size for c in held)
    polished = polish and not (whole is not None and np.all(whole))
    if polished and held and not callable(polish):
        # (known now, so said before func is called)
        _unsupported("differential_evolution with constraints and polish=True (method='trust-constr'; pass "
                     "polish=False or a function)")

    calls = 0

    def values(X):
        # (one point: a trial of its own, or a population)
        nonlocal calls
        members = len(X)
        if members == 1 and not vectorized and not deferred and begun:
            y = func(X[0], *args)
            calls += 1
            return np.array([np.asarray(np.squeeze(y), dtype=float).item()])
        try:
            got = np.atleast_1d(func(X.T, *args)) if vectorized else list(mapper(lambda x: func(x, *args), X))
            got = np.squeeze(got)
        except (TypeError, ValueError) as e:
            raise RuntimeError("The map-like callable must be of the form f(func, iterable), "
                               "returning a sequence of numbers the same length as 'iterable'") from e
        if got.size != members:
            if vectorized:
                raise RuntimeError("The vectorized function must return an array of shape (S,) when given an array"
                                   " of shape (len(x), S)")
            raise RuntimeError("func(x, *args) must return a scalar value")
        calls += 1 if vectorized else members
        return np.ascontiguousarray(np.reshape(got, (members,)).astype(np.float64))

    def population_values(X):
        nonlocal begun
        r = values(X.reshape(len(X), n))  # (no rows come without their columns)
        begun = True
        return r

    begun = False

    def violations(X):
        x = X.reshape(-1)
        return np.ascontiguousarray(np.concatenate([c.violation(x) for c in held]))

    def result(x, fun, nit, message, success, population, energies):
        r = OptimizeResult(x=x, fun=np.float64(fun), nfev=calls, nit=nit, message=message, success=success,
                           population=population, population_energies=energies)
        if held:
            r.constr = [c.violation(x) for c in held]
            r.constr_violation = np.max(np.concatenate(r.constr))
            r.maxcv = r.constr_violation
            if r.maxcv > 0:
                r.success = False
        return r

    go_on, enough = np.zeros(1), np.ones(1)

    def generation(X):
        # (one row: x, the least value, nit, nfev, the convergence, the energies and the population)
        (fun, nit, _, convergence), nit = X[0, n:n + 4].tolist(), int(X[0, n + 1])
        if disp:
            print(f"differential_evolution step {nit}: f(x)= {np.float64(fun)}")
        if not callback:
            return go_on
        x, energies, population = X[0, :n].copy(), X[0, n + 4:n + 4 + size].copy(), X[0, n + 4 + size:].reshape(size, n).copy()
        r = result(x, fun, nit, "in progress", True, population, energies)
        r.convergence = np.float64(convergence)
        try:
            return enough if callback(r) else go_on
        except StopIteration:
            return enough

    # arrays: the ends of the box, a population in units of it, a start point, which variables are integers; numbers: the
    # rows of MINIMIZE in engine/algos-optimize/src/diffevol.rs; gives x, five numbers, the population and its energies
    got = _algos.call("optimize", "diffevol",
                      (np.ascontiguousarray(lo), np.ascontiguousarray(hi), members, x0,
                       None if whole is None else whole.astype(np.uint32)),
                      (_MUTATIONS[strategy[:-3]], strategy.endswith("exp"), popsize, *factors, recombination, tol, atol,
                       max(0, maxiter), -1, deferred, start, count, size, bool(callback or disp)),
                      (population_values, violations, generation), gen)
    if type(got) is int:
        raise ValueError("differential_evolution: " + _ERRORS.get(got, "the kernel refused the problem"))
    x, numbers, population, energies = got
    fun, nit, nfev, status, feasible = numbers.tolist()
    nit = int(nit)
    message = (_status_message["success"] if status == 0 else _status_message["maxiter"] if status == 1
               else "callback function requested stop early")
    res = result(x, fun, nit, message, status == 0, population, energies)

    if polished:
        # (the bounds as they were given: polishing refuses reversed ones)
        a, b = np.copy(limits)
        if whole is not None:
            a[whole] = b[whole] = res.x[whole]
        if held and np.any(violations(res.x) > 0):
            warnings.warn("differential evolution didn't find a solution satisfying the constraints, attempting to "
                          "polish from the least infeasible solution", UserWarning, stacklevel=3)
        pf, objective = polish, func
        if not callable(pf):
            def pf(f, x, bounds, constraints):
                return minimize(f, x, method="L-BFGS-B", bounds=bounds, constraints=constraints)

            def objective(x):
                # (as SciPy: one row of a population, through `workers`)
                x = np.atleast_2d(x)
                if vectorized:
                    return np.atleast_1d(func(x.T, *args))[0]
                return list(mapper(lambda x: func(x, *args), x))[0]
            if disp:
                print("Polishing solution with 'L-BFGS-B'")
        better = pf(objective, np.copy(res.x), bounds=Bounds(lb=a, ub=b), constraints=constraints)
        if not isinstance(better, OptimizeResult):
            raise ValueError("The result from a user defined polishing function should return an OptimizeResult.")
        res.nfev = calls + better.get("nfev", 0)
        if better.fun < res.fun and better.success and np.all(better.x <= b) and np.all(a <= better.x):
            res.fun, res.x, res.jac = better.fun, better.x, better.get("jac", None)
            res.population_energies[0] = better.fun
            # (res.population keeps the member as it was, as SciPy's does)
            if held:
                res.constr = [c.violation(res.x) for c in held]
                res.constr_violation = res.maxcv = np.max(np.concatenate(res.constr))

    if held and res.maxcv > 0:
        res.success = False
        res.message = f"The solution does not satisfy the constraints, MAXCV = {res.maxcv}"
    return res


_ERRORS = {-10: "the bounds, the start and the integrality must have the same number of variables, at least one",
           -11: "the bounds must be finite, and not too far apart for a double",
           -12: "an integer variable has no integer between its bounds",
           -13: "recombination must be in [0, 1], and tol and atol finite",
           -14: "x0 and a given population must be finite and within the bounds",
           -15: "the population needs at least 5 members, 6 for rand2",
           -16: "the population is too large for the address space"}
