"""CMA-ES, particle swarm, a genetic algorithm and simulated annealing for Sagebrush, over the kernels of
engine/algo-evolution-evolutionary.

In public, in sagebrush.optimize: cma_es, particle_swarm, genetic_algorithm, genetic_order, simulated_annealing.  The conventions are scipy.optimize.differential_evolution's: func(x, *args) gives a number; with vectorized=True it
gets an array of shape (len(x), S) and gives S numbers; bounds are (min, max) pairs or a scipy.optimize.Bounds; rng is
anything numpy.random.default_rng takes, of which one 64-bit seed is drawn; the result is an OptimizeResult.

What all of them take beside their own options:
    maxiter, maxfun     the most generations and evaluations; None: the method's default; numpy.inf: no limit
    target              end as soon as a value <= target is found
    polish              True, or a dict with step, tol and maxfun: a compass search, without derivatives, from the best point
    history             how many rows of the table of generations to keep
and give:
    x, fun              the best point evaluated and its value; fun is inf if no value was finite
    success             True if a rule of the method or the target ended the run, not a limit.  It never means that the
                        minimum is known to be the global one.
    stops, message      the names of the rules and limits that held at the end, and what they say
    nfev, nit           evaluations (those of the polish included), generations
    history             (if asked for) rows of: run, generation, evaluations, best value, the generation's best and median, a
                        measure of its spread, and one of the method's own (SPEC.md of the kernel's folder, section 1)
Values that are not finite rank last.  An exception in func ends the run and reaches the caller.
"""

import math
from operator import index

import numpy as np
import _algos

from scipy.optimize import Bounds, OptimizeResult

__all__ = ["cma", "particle_swarm", "genetic", "genetic_order", "annealing"]

# (in the order of the pack's enum Stop: the name, whether the run ended by itself, what it says)
_STOPS = [
    ("TolFun", True, "the function values of the last generations are within tol_fun"),
    ("TolX", True, "the steps are below tol_x"),
    ("TolXUp", False, "the steps grew 10000 times: the start was far off, or the function is unbounded"),
    ("NoEffectAxis", True, "a step along an axis no longer changes the mean"),
    ("NoEffectCoord", True, "a step in a coordinate no longer changes the mean"),
    ("ConditionCov", False, "the covariance matrix is too ill-conditioned to go on"),
    ("EqualFunValues", True, "the best values of the last generations are equal"),
    ("Stagnation", True, "the values no longer improve"),
    ("Target", True, "the target is reached"),
    ("Stall", True, "the best value has improved by no more than tol over the last stall generations"),
    ("MaxEvals", False, "the maximum number of function evaluations is reached"),
    ("MaxGenerations", False, "the maximum number of iterations is reached"),
    ("MaxRestarts", False, "all restarts are done"),
    ("PopulationLimit", False, "a larger population doesn't fit into the address space"),
    ("NumericalFailure", False, "the search left the range of floating-point numbers"),
    ("DrawsExhausted", False, "the random numbers are used up"),
    ("Cancelled", False, "stopped"),
]

_ERRORS = {-10: "there are no variables", -11: "the problem or the population is too large for the address space",
           -12: "the bounds can't be used", -13: "x0 is outside the bounds, or not an integer where it must be",
           -14: "x0 must be finite", -15: "arrays of different lengths", -16: "an option is out of its range"}


def _real(name, v, good, words):
    v = float(v)
    if not good(v):  # (written so that NaN fails)
        raise ValueError(f"{name} must be {words}")
    return v


def _count(name, v, least=1):
    v = index(v)
    if v < least:
        raise ValueError(f"{name} must be at least {least}")
    return v


def _most(name, v):
    """a limit for the kernel: NaN for its default"""
    return math.nan if v is None else 2.0 ** 64 if v == math.inf else _count(name, v)


def _positive(name, v):
    return _real(name, v, lambda t: 0 < t < math.inf, "positive and finite")


def _between(name, v, lo, hi):
    return _real(name, v, lambda t: lo <= t <= hi, f"between {lo} and {hi}")


def _choice(name, v, among):
    if v not in among:
        raise ValueError(f"{name} must be one of {', '.join(map(repr, among))}, not {v!r}")
    return among.index(v)


def _doubles(name, v, n):
    # (a complex x0 is a TypeError here, not a warning)
    v = np.asarray(v)
    if v.dtype.kind == "c":
        raise TypeError(f"{name} must be real")
    v = np.array(v, dtype=np.float64)
    if v.ndim > 1 or (n is not None and v.size not in (1, n)) or (n is None and v.size == 0):
        raise ValueError(f"{name} must be a list of {'numbers' if n is None else f'{n} numbers'}")
    return v.reshape(-1) if n is None or v.size == n else np.full(n, v.item())


def _box(bounds, n, finite):
    """the lower and upper bounds; n is None if they are to say how many variables there are"""
    if bounds is None:
        if finite:
            raise ValueError("bounds are needed")
        return np.full(n, -np.inf), np.full(n, np.inf)
    if isinstance(bounds, Bounds):
        lo, hi = (np.asarray(b, dtype=np.float64) for b in (bounds.lb, bounds.ub))
        lo, hi = (np.array(b).reshape(-1) for b in np.broadcast_arrays(lo, hi))
        if n is not None and lo.size == 1:
            lo, hi = np.full(n, lo[0]), np.full(n, hi[0])
    else:
        pairs = [tuple(pair) for pair in bounds]
        if any(len(pair) != 2 for pair in pairs):
            raise ValueError("bounds must be (min, max) pairs")
        lo = np.array([-np.inf if a is None else a for a, _ in pairs], dtype=np.float64)
        hi = np.array([np.inf if b is None else b for _, b in pairs], dtype=np.float64)
    if lo.size == 0:
        raise ValueError("there must be at least one variable")
    if n is not None and lo.size != n:
        raise ValueError(f"there are {n} variables, but bounds for {lo.size}")
    for i in np.flatnonzero(~(lo <= hi) | (lo == np.inf) | (hi == -np.inf)):
        raise ValueError(f"the bounds of variable {i} must be a lower one and an upper one that is not smaller")
    if finite and not (np.isfinite(lo).all() and np.isfinite(hi).all()):
        raise ValueError("the bounds must be finite")
    with np.errstate(over="ignore", invalid="ignore"):
        if (np.isfinite(lo) & np.isfinite(hi) & ~np.isfinite(2 * (hi - lo))).any():
            raise ValueError("the bounds are too far apart for a double")
    return lo, hi


def _inside(x0, lo, hi):
    if not np.isfinite(x0).all():
        raise ValueError("x0 must be finite")
    for i in np.flatnonzero((x0 < lo) | (x0 > hi)):
        raise ValueError(f"x0 violates the bounds of variable {i}")
    return x0


def _values(func, args, vectorized, what="func"):
    """what the kernel calls with the points of a generation as rows"""
    if not callable(func):
        raise TypeError(f"{what} must be callable")
    if not isinstance(args, tuple):
        args = (args,)

    def many(X):
        y = np.asarray(func(X.T, *args))
        if y.size != len(X):
            raise ValueError(f"the vectorized {what} must return an array of shape (S,) when given one of shape (len(x), S)")
        return _reals(y, what).reshape(-1)

    def one(X):
        out = np.empty(len(X))
        for i, x in enumerate(X):
            y = np.asarray(func(x, *args))
            if y.size != 1:
                raise ValueError(f"{what}(x, *args) must return a scalar value")
            out[i] = _reals(y, what).item()
        return out

    return many if vectorized else one


def _reals(y, what):
    if y.dtype.kind not in "fiubO":  # (None would count as a value that isn't finite: float() refuses it)
        raise TypeError(f"{what} must return real numbers")
    if y.dtype.kind == "O":
        y = np.array([float(v) for v in y.flat]).reshape(y.shape)
    return np.ascontiguousarray(y, dtype=np.float64)


def _common(rng, maxiter, maxfun, target, history, polish):
    """the nine numbers that every kernel's end with"""
    if polish is None or polish is False:
        polish = (math.nan, 1.0, 0)
    else:
        given = {"step": 0.01, "tol": 1e-9, "maxfun": 100000}
        if polish is not True:
            if not isinstance(polish, dict) or set(polish) - set(given):
                raise ValueError("polish must be True, False or a dict with 'step', 'tol' and 'maxfun'")
            given.update(polish)
        polish = (_real("the polish's step", given["step"], lambda t: 0 < t <= 1, "in (0, 1]"),
                  _positive("the polish's tol", given["tol"]), _most("the polish's maxfun", given["maxfun"]))
    target = math.nan if target is None else _real("target", target, lambda t: t == t, "a number")
    limits = _most("maxfun", maxfun), _most("maxiter", maxiter), target, _count("history", history, 0)
    # (drawn last: a refused call leaves the generator as it was)
    high, low = np.random.default_rng(rng).integers(2 ** 32, size=2, dtype=np.uint64).tolist()
    return (high, low, *limits, *polish)


def _stall(stall):
    return 2.0 ** 64 if stall == math.inf else _count("stall", stall)


def _tol(tol):
    return _real("tol", tol, lambda t: t == t, "a number")


def _solve(kernel, arrays, numbers, functions, history):
    """the kernel's call; its result, and the arrays that are only this kernel's"""
    got = _algos.call("evolution", kernel, arrays, numbers, functions)
    if type(got) is int:
        raise ValueError(f"{kernel}: {_ERRORS.get(got, 'the kernel refused the problem')}")
    x, info, stops, table, *more = got
    fun, violation, nfev, _, nit, _, tried, before = info.tolist()
    stops = [_STOPS[i] for i in stops.tolist()]
    if fun == math.inf:
        message = "no point satisfied the constraint" if violation > 0 else "no function value was finite"
    else:
        message = "; ".join(words for _, _, words in stops)
    res = OptimizeResult(x=x, fun=fun, nfev=int(nfev), nit=int(nit), success=fun < math.inf and any(ok for _, ok, _ in stops),
                         message=message[0].upper() + message[1:] + ".", stops=[name for name, _, _ in stops])
    if history:
        res.history = table
    if tried == tried:
        res.before_polish = before
    return res, info, more


def _population(name, population, default, maxfun, least=1):
    size = default if population is None else _count(name, population, least)
    if maxfun is not None and maxfun < size:
        raise ValueError(f"maxfun must allow one generation, {size} evaluations")
    return size


def cma(func, x0, sigma0, bounds=None, args=(), *, population=None, maxiter=None, maxfun=None, restarts=0, strategy="ipop",
        active=True, diagonal=None, scales=None, reflect=False, tol_fun=1e-12, tol_x=None, target=None, polish=False, rng=None,
        vectorized=False, history=0):
    """Minimize by CMA-ES (Hansen's tutorial, arXiv:1604.00772) from x0 with the initial standard deviation sigma0, times
    scales in each coordinate.  Bounds may be infinite or left out.  At a bound func gets the nearest point inside, and a
    penalty is added for the ranking; with reflect=True it gets the reflected point.  population: 4 + floor(3 ln n);
    diagonal: only variances are learned, by default for n > 200; maxfun: 10000 n.  restarts > 0 with strategy 'ipop': the
    population doubles each time; 'bipop': small and large populations take turns.  Memory is set aside for the largest
    population that restarts and maxfun allow.

    The result also has mean, the final mean of the distribution, and runs, a dict for each run between restarts."""
    x0 = _doubles("x0", x0, None)
    n = x0.size
    lo, hi = _box(bounds, n, False)
    _inside(x0, lo, hi)
    if scales is not None:
        scales = _doubles("scales", scales, n)
        with np.errstate(over="ignore", under="ignore", invalid="ignore"):
            squares = scales * scales
        if not ((scales > 0) & (squares >= np.finfo(float).tiny) & (squares < np.inf)).all():
            raise ValueError("scales must be positive, and their squares within the range of a double")
    size = 4 + math.floor(3 * math.log(n)) if population is None else _count("population", population, 2)
    restarts = _count("restarts", restarts, 0)
    numbers = (_positive("sigma0", sigma0), size, bool(active), n > 200 if diagonal is None else bool(diagonal), bool(reflect),
               _real("tol_fun", tol_fun, lambda t: t == t, "a number"),
               math.nan if tol_x is None else _real("tol_x", tol_x, lambda t: t == t, "a number"), min(restarts, 2 ** 32 - 1),
               _choice("strategy", strategy, ["ipop", "bipop"]))
    res, _, (mean, runs) = _solve("cma", (x0, lo, hi, scales), numbers + _common(rng, maxiter, maxfun, target, history, polish),
                                  (_values(func, args, vectorized),), history)
    res.mean = mean
    res.runs = [dict(population=int(l), sigma0=s, small=small != 0, nfev=int(nfev), nit=int(nit), fun=fun,
                     stops=[stop[0] for i, stop in enumerate(_STOPS) if int(bits) >> i & 1])
                for l, s, small, nfev, nit, fun, bits in runs.tolist()]
    return res


def particle_swarm(func, bounds, args=(), *, x0=None, swarm=40, inertia=0.7298, c1=1.49618, c2=1.49618, neighbors="adaptive",
                   stall=20, tol=1e-6, maxiter=None, maxfun=None, target=None, polish=False, rng=None, vectorized=False,
                   history=0):
    """Minimize over a finite box by a particle swarm.  c1 and c2 pull a particle to its own best point and to the best of
    its neighbours: 'all', a 'ring', or 'adaptive': random ones, more of them while nothing improves.  It ends when the best
    value has improved by no more than tol max(1, |best|) over stall generations.  maxiter: 200 n."""
    lo, hi = _box(bounds, None, True)
    if x0 is not None:
        x0 = _inside(_doubles("x0", x0, lo.size), lo, hi)
    size = _population("swarm", swarm, 40, maxfun)
    numbers = (size, *(_between(k, v, -1000, 1000) for k, v in (("inertia", inertia), ("c1", c1), ("c2", c2))),
               _choice("neighbors", neighbors, ["all", "ring", "adaptive"]), _stall(stall), _tol(tol))
    return _solve("particle_swarm", (lo, hi, x0), numbers + _common(rng, maxiter, maxfun, target, history, polish),
                  (_values(func, args, vectorized),), history)[0]


def _breeding(population, elite, tournament, n, maxfun):
    size = _population("population", population, min(200, max(50, 10 * n)), maxfun, 2)
    elite = -(-size // 20) if elite is None else _count("elite", elite)
    if elite >= size:
        raise ValueError("elite must be less than the population")
    return size, elite, math.nan if tournament is None else _count("tournament", tournament)


def genetic(func, bounds, args=(), *, x0=None, integrality=None, constraint=None, population=None, elite=None, tournament=2,
            crossover="sbx", crossover_parameter=None, crossover_fraction=0.8, mutation="polynomial", mutation_parameter=None,
            mutation_probability=None, integer_power=4.0, stall=50, tol=1e-6, maxiter=None, maxfun=None, target=None,
            polish=False, rng=None, vectorized=False, history=0):
    """Minimize over a finite box by a genetic algorithm.  integrality: which variables are integers (one for all, or one for
    each).  constraint(x, *args) gives how much x violates the constraints, <= 0 if it doesn't (several: the sum or the
    largest); func is called only where it is satisfied, and a point that satisfies it is always better.  population:
    min(200, max(50, 10 n)); elite: a 20th of it; tournament: its size, or None for stochastic uniform selection.
    crossover: 'sbx' (parameter 15), 'blend' (0.5) or 'scattered'; mutation: 'polynomial' (20) or 'power' (4), in each
    variable with probability 1/n; integers always mutate by the power mutation with integer_power.  It ends as
    particle_swarm does.  maxiter: 100 n.

    The result also has maxcv, the violation at x: if it isn't 0, no point satisfied the constraint and fun is inf."""
    lo, hi = _box(bounds, None, True)
    n = lo.size
    whole = None
    if integrality is not None and np.any(integrality):
        whole = np.array(np.broadcast_to(np.asarray(integrality).astype(bool), (n,)))
        a, b = np.ceil(lo), np.floor(hi)
        for i in np.flatnonzero(whole & ~((a <= b) & (a >= -2.0 ** 53) & (b <= 2.0 ** 53))):
            raise ValueError(f"integer variable {i} needs an integer between its bounds, and these within 2**53")
    if x0 is not None:
        x0 = _inside(_doubles("x0", x0, n), lo, hi)
        if whole is not None and (x0[whole] != np.floor(x0[whole])).any():
            raise ValueError("x0 must be an integer where the variable is one")
    size, elite, tournament = _breeding(population, elite, tournament, n, maxfun)
    cross = _choice("crossover", crossover, ["scattered", "blend", "sbx"])
    spread = [0.0, 0.5, 15.0][cross] if crossover_parameter is None else crossover_parameter
    mutate = _choice("mutation", mutation, ["polynomial", "power"])
    strength = [20.0, 4.0][mutate] if mutation_parameter is None else mutation_parameter
    power = (lambda t: 0 < t <= 1000, "in (0, 1000]")
    numbers = (size, elite, tournament, cross, _between("crossover_parameter", spread, 0, 10 if cross == 1 else 1000),
               _between("crossover_fraction", crossover_fraction, 0, 1), mutate,
               _real("mutation_parameter", strength, *power) if mutate else _between("mutation_parameter", strength, 0, 1000),
               math.nan if mutation_probability is None else _between("mutation_probability", mutation_probability, 0, 1),
               _real("integer_power", integer_power, *power), _stall(stall), _tol(tol), constraint is not None)
    functions = (_values(func, args, vectorized),)
    if constraint is not None:
        functions += (_values(constraint, args, vectorized, "constraint"),)
    res, info, _ = _solve("genetic", (lo, hi, x0, None if whole is None else whole.astype(np.uint32)),
                          numbers + _common(rng, maxiter, maxfun, target, history, polish), functions, history)
    if constraint is not None:
        res.maxcv = info.tolist()[1]
    return res


def genetic_order(func, n, args=(), *, x0=None, population=None, elite=None, tournament=2, crossover_fraction=0.8,
                  mutation="inversion", mutation_probability=0.2, stall=50, tol=1e-6, maxiter=None, maxfun=None, target=None,
                  rng=None, vectorized=False, history=0):
    """Minimize over the orders of 0, ..., n-1 by a genetic algorithm: func gets an array of integers.  x0: an order to start
    from (default 0, 1, ...); mutation: 'inversion' reverses a part of a child, 'swap' exchanges two entries.  The
    other options are genetic's."""
    n = _count("n", n)
    if x0 is None:
        x0 = np.arange(n)
    else:
        x0 = np.asarray(x0)
        if x0.shape != (n,) or x0.dtype.kind not in "iu" or (np.sort(x0) != np.arange(n)).any():
            raise ValueError(f"x0 must be an order of 0, ..., {n - 1}")
    size, elite, tournament = _breeding(population, elite, tournament, n, maxfun)
    numbers = (size, elite, tournament, _between("crossover_fraction", crossover_fraction, 0, 1),
               _choice("mutation", mutation, ["swap", "inversion"]), _between("mutation_probability", mutation_probability, 0, 1),
               _stall(stall), _tol(tol))
    values = _values(func, args, vectorized)
    res = _solve("genetic_order", (np.ascontiguousarray(x0, dtype=np.uint32),),
                 numbers + _common(rng, maxiter, maxfun, target, history, False), (lambda X: values(X.astype(np.intp)),),
                 history)[0]
    res.x = res.x.astype(np.intp)
    return res


def annealing(func, x0, bounds=None, args=(), *, chains=1, scale=None, step_temperature=1.0, temperature=None, reanneal=100,
              schedule="fast", stall=None, tol=1e-6, maxiter=None, maxfun=None, target=None, polish=False, rng=None,
              vectorized=False, history=0):
    """Minimize by simulated annealing from x0; bounds may be infinite or left out.  schedule: 'fast' (temperature T0/k,
    Cauchy steps) or 'boltzmann' (T0 ln 2/ln(k + 1), Gaussian steps, which hardly shrink: it ends near a minimum, not at
    it); scale: the unit of a step in each variable, by default half the width of the box, or max(1, |x0|);
    step_temperature: the first step's length in these units; temperature: T0 of the acceptance, by default measured at 20
    points, and the best of them is then the start; reanneal: the accepted steps between two re-annealings (0: none),
    where a chain goes back to its best point and the temperatures are adapted; chains: independent ones.  It ends as
    particle_swarm does, with stall 500 n, if each chain is also within tol of its best value: one that isn't goes on from
    its best point at half the temperature or less.  maxfun: 3000 n."""
    x0 = _doubles("x0", x0, None)
    n = x0.size
    lo, hi = _box(bounds, n, False)
    _inside(x0, lo, hi)
    if scale is not None:
        scale = _doubles("scale", scale, n)
        if not ((scale > 0) & (scale < np.inf)).all():
            raise ValueError("scale must be positive and finite")
    numbers = (_choice("schedule", schedule, ["fast", "boltzmann"]), _count("chains", chains),
               _real("step_temperature", step_temperature, lambda t: 0 < t <= 1e100, "in (0, 1e100]"),
               math.nan if temperature is None else _positive("temperature", temperature), _count("reanneal", reanneal, 0),
               math.nan if stall is None else _stall(stall), _tol(tol))
    return _solve("annealing", (x0, lo, hi, scale), numbers + _common(rng, maxiter, maxfun, target, history, polish),
                  (_values(func, args, vectorized),), history)[0]
