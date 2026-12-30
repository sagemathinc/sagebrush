"""Linear programs by an interior point method and a crossover to an optimal basis, over the kernels of
engine/algo-linprog-ipm and engine/algo-linprog-crossover: SciPy's method 'highs-ipm', MATLAB's 'interior-point', and the
problems for which it is much quicker than the dual simplex method (`quicker`).

`solve` takes and gives what `solve` of linprog_dual_simplex.py does.  An optimum is given only as a basis whose point and
multipliers the kernel has checked against the problem as it was given, and an infeasible problem only with multipliers that prove
it; for all else the answer is that there is none, and the caller asks the dual simplex method.
"""

import numpy as np
import _algos

from _packs.linprog_dual_simplex import INFEASIBLE, INFEASIBLE_WITHIN, LIMIT, OPTIMAL

_LATE, _MORE = -15, -10  # (`LATE` and `MORE` of engine/algos-linprog/src/{ipm,crossover}.rs)
# the crossover's statuses, 0 lower, 1 basic, 2 upper, 3 free, in the dual simplex kernel's numbers
_PLACES = np.array([1, 0, 2, 3], dtype=np.uint8)


def _arrays(columns, c, rl, ru, l, u):
    return [np.ascontiguousarray(a, dtype=np.uint32 if k < 2 else np.float64) for k, a in enumerate((*columns, c, rl, ru, l, u))]


def cost(columns, c, rl, ru, l, u):
    """the bytes of the largest factor, and the multiplications of a factorisation, one for each iteration; infinite if there can't be one"""
    got = _algos.call("linprog", "ipm-cost", _arrays(columns, c, rl, ru, l, u), (len(rl), len(c)))
    return (np.inf, np.inf) if type(got) is int else got[0].tolist()  # (an error: no memory holds the factor, or the bounds cross)


def quicker(columns, c, rl, ru, l, u):
    """Whether `solve` is likely to take less time than the dual simplex method.  A rule from sizes and the factor's work alone, so that the same
    problem always goes the same way.  It was fitted to 170 problems, Netlib's among them: about 22 iterations, a factorisation
    and some 2000 multiplications for each number of the problem in each; against m pivots or a few times as many, which get dearer
    with the entries.  Below 5000 rows neither is much ahead."""
    m, n, entries = len(rl), len(c), len(columns[2])
    if m < 5000:
        return False
    try:
        work = cost(columns, c, rl, ru, l, u)[1]
    except MemoryError:
        return False
    return 22 * (work + 2000 * (m + n + entries)) < 1400 * m * entries ** 0.7


def corner(arrays, tol=1e-7, most=None, functions=()):
    """From x and y, the last two arrays, near an optimal pair to a basis: the kernel's results, or its number for an error.

    How far the factors of a basis fill in isn't known before, and room for the worst, a full square, would refuse large sparse
    problems.  So there is room for some fill at first, and for more when that is not enough."""
    m, n = len(arrays[4]), len(arrays[3])
    full = m * (m + 101)  # (L and U, and the 100 rows of the updates between two factorisations)
    entries = max(1, min(full, max(8 * (len(arrays[2]) + m), 250_000)))
    while True:
        got = _algos.call("linprog", "crossover", arrays, (m, n, tol, -1 if most is None else most, 1, entries, len(functions)), functions)
        if not (type(got) is int and got == _MORE and entries < full):
            return got
        entries = min(full, 4 * entries)


def solve(columns, c, rl, ru, l, u, maxiter=None, primal_tol=1e-7, dual_tol=1e-7, clock=None, eps=1e-8):
    """The results of linprog_dual_simplex.solve and how many pushes the crossover made; None when the clock ended it, False when
    the method has no answer that is proved."""
    m, n = len(rl), len(c)
    functions = () if clock is None else (lambda _: np.array([1.0 if clock() else 0.0]),)
    most = 2 ** 31 - 1 if maxiter is None else maxiter
    try:
        arrays = _arrays(columns, c, rl, ru, l, u)
        # (a full factor of few rows takes a few MB: no need to look for the pattern's)
        room = 0 if m <= 500 else cost(columns, c, rl, ru, l, u)[0]
        if room == np.inf:
            return False
        got = _algos.call("linprog", "ipm", arrays, (m, n, min(max(eps, 1e-12), 1e-2), most, room, len(functions)), functions)
        if type(got) is int:
            return None if got == _LATE else False
        (status, nit, _, radius), x, y, z = got
        if status == 1:
            return (x, y, z, np.zeros(m + n, np.uint8), np.array([INFEASIBLE if radius == np.inf else INFEASIBLE_WITHIN, np.nan, nit, 0, 0, radius])), 0
        if status == 3 and nit >= most:
            return (x, y, z, np.zeros(m + n, np.uint8), np.array([LIMIT, np.nan, nit, np.inf, np.inf, 0])), 0
        if status != 0:
            return False
        got = corner([*arrays, x, y], max(1e-10, min(primal_tol, dual_tol, 1e-3)), 2000 + (m + n) // 10, functions)
    except MemoryError:
        return False
    if type(got) is int:
        return None if got == _LATE else False
    cols, rows, x, _, y, z, (why, fun, given, off, wrong, _, *counts) = got
    # (a wrong sign within the tolerance can still cost something when the variable may go far)
    if why != 0 or not fun <= given + 1e-7 * (1 + abs(given)):
        return False
    return (x, y, z, _PLACES[np.concatenate((cols, rows))], np.array([OPTIMAL, fun, nit, off, wrong, 0])), int(counts[0] + counts[2])
