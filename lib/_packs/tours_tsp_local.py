"""Short tours and paths through all cities (the travelling salesman problem), over the kernel of
engine/algo-tours-tsp-local; its SPEC.md has the rules.

    points(coords)     cities in the plane or in space
    matrix(costs)      any complete matrix of costs, symmetric or not

A tour is built by a construction and improved by local search: good, but not proved to be the shortest.  The same
input, options and seed give the same tour.
"""

from collections import namedtuple
from operator import index

import numpy as np
import _algos

__all__ = ["Tour", "matrix", "points"]

Tour = namedtuple("Tour", "order length start_length optimal_for moves kicks")
Tour.__doc__ = """What a search found.

order: the cities, each once (the first isn't repeated at the end).  length: its length, an int where the costs are
integers (exact), else a float.  start_length: that of the first tour, before it was improved.  optimal_for: the
moves of which none makes it shorter, "2-opt", "or-opt", "2-opt+or-opt" or None if that wasn't checked.  moves,
kicks: the improving moves made, and the kicks."""

_STARTS = {"nearest": 0, "greedy": 1, "savings": 2, "insertion": 3}
_IMPROVE = {None: 0, "2-opt": 1, "or-opt": 2, "2-opt+or-opt": 3, "lin-kernighan": 4, "auto": 5}
_CLASS = (None, None, "2-opt", "or-opt", "2-opt+or-opt")
_ERRORS = {-10: "there are too many cities",
           -11: "the points must have 2 or 3 coordinates",
           -12: "the costs must be a square matrix",
           -15: "first and last must be two different cities",
           -16: "begin is no city, or conflicts with the path's ends",
           -17: "the given order must have every city once, and the path's ends at its ends",
           -18: "an asymmetric matrix takes start 'nearest', 'greedy', 'insertion' or an order, and improve 'or-opt' or None",
           -19: "neighbors must be at least 1, and max_depth at least 3 and, unless the costs are integers, at most 2000"}
_MOST = 2**53  # (counts go to the kernel as doubles)


def _numbers(a, what):
    """an array of float64, and whether it had integers"""
    a = np.asarray(a)
    if a.dtype.kind in "biu":
        if a.dtype.kind == "u" and a.size and a.max() > 2**63 - 1:
            raise ValueError(f"{what} are too large")
        return a.astype(np.float64, copy=False), True  # (NumPy's int64 here holds only what a double does)
    if a.dtype.kind == "O":
        # (Python integers beyond int64, fractions; None is no number)
        if any(x is None or isinstance(x, (str, bytes)) for x in a.flat):
            raise TypeError(f"{what} must be real numbers")
        if a.size and all(isinstance(x, (int, np.integer)) for x in a.flat):
            raise ValueError(f"{what} are too large")
    elif a.dtype.kind != "f":
        raise TypeError(f"{what} must be real numbers, not {a.dtype}")
    return a.astype(np.float64, copy=False), False


def _city(c, n, name):
    if c is None:
        return -1
    c = index(c)
    if not 0 <= c < n:
        raise ValueError(f"{name} must be a city, 0 to {n - 1}, not {c}" if n else f"{name}: there are no cities")
    return c


def _solve(a, n, dim, integral, what, path, first, last, start, begin, improve, neighbors, certify, kicks, seed, max_depth):
    first, last, begin = _city(first, n, "first"), _city(last, n, "last"), _city(begin, n, "begin")
    if not path and (first >= 0 or last >= 0):
        raise ValueError("first and last are the ends of a path: pass path=True")
    order = None
    if isinstance(start, str):
        if start not in _STARTS:
            raise ValueError(f"start must be one of {', '.join(map(repr, _STARTS))} or an order of the cities, not {start!r}")
        construct = _STARTS[start]
        if construct == 1 and begin >= 0:
            raise ValueError("start='greedy' has no city to begin at")
    else:
        given = np.asarray(start)
        if given.size == 0:
            given = given.astype(np.int64)
        if given.dtype.kind not in "iu":
            raise TypeError("start must be the name of a construction or an order of the cities, integers")
        if begin >= 0:
            raise ValueError("a given order has no city to begin at")
        if given.shape != (n,) or n and (given.min() < 0 or given.max() >= n):
            raise ValueError(_ERRORS[-17])
        construct, order = 4, np.ascontiguousarray(given.astype(np.uint32))
    if not (improve is None or isinstance(improve, str)) or improve not in _IMPROVE:
        raise ValueError(f"improve must be one of {', '.join(map(repr, _IMPROVE))}, not {improve!r}")
    neighbors, kicks, seed, max_depth = index(neighbors), index(kicks), index(seed), index(max_depth)
    if neighbors < 1 or max_depth < 3:
        raise ValueError(_ERRORS[-19])
    if kicks < 0:
        raise ValueError("kicks must not be negative")
    if not 0 <= seed < 2**64:
        raise ValueError("seed must be in 0 to 2**64 - 1")
    # (more neighbours than cities, or a chain of more edges, are no different)
    neighbors = min(neighbors, max(n, 1))
    if integral:
        max_depth = min(max_depth, max(n + 2, 3))
    # arrays: the costs, the order to begin with; numbers: the row of TOUR in engine/algos-tours/src/tsp_local.rs
    got = _algos.call("tours", "tsp", (a, order), (
        n, dim, integral, bool(path), first, last, construct, begin, _IMPROVE[improve], neighbors, bool(certify),
        min(kicks, _MOST), seed & 0xffffffff, seed >> 32, min(max_depth, _MOST)))
    if type(got) is int:
        if got in (-13, -14):
            raise ValueError(f"{what} must be finite" + ("" if dim else " and not negative") if got == -13
                             else f"{what} are too large: the length of a tour could overflow")
        raise ValueError(_ERRORS[got])
    tour, known, lengths = got
    kind, moves, kicked, _, whole = known.tolist()
    if whole:
        x = lengths.tolist()
        length, before = x[0] | x[1] << 32, x[2] | x[3] << 32
    else:
        length, before = lengths.tolist()
    return Tour(tour.astype(np.int64), length, before, _CLASS[int(kind)], int(moves), int(kicked))


def points(coords, *, rounded=False, path=False, first=None, last=None, start="greedy", begin=None, improve="auto",
           neighbors=10, certify=True, kicks=0, seed=0, max_depth=50):
    """A short closed tour through points, an array of a row for each with 2 or 3 coordinates: a Tour.

    rounded: take each Euclidean distance to the nearest integer (TSPLIB's EUC_2D and EUC_3D).
    path: a path instead of a closed tour, from city `first` to city `last` if these are given.
    start: the first tour, "greedy" (shortest edges first), "nearest" (nearest neighbour), "insertion" (cheapest
        insertion), "savings" (Clarke and Wright), or an order of the cities; `begin` is the city the second and the
        third begin at, or the hub of the fourth (0).
    improve: "lin-kernighan" (also "auto"), "2-opt", "or-opt", "2-opt+or-opt" or None.
    neighbors: the search looks at this many nearest cities of each; certify: then look at all, until no move is left.
    kicks: change the tour at a random place this many times (drawn from `seed`), search again there, and keep what is
        shorter.  As many as cities give clearly better tours.
    max_depth: the longest chain of exchanges of Lin and Kernighan's search."""
    a, _ = _numbers(coords, "the coordinates")
    if a.ndim != 2 and a.size == 0:
        a = np.zeros((0, 2))
    if a.ndim != 2:
        raise ValueError("the points must be a 2-D array, one point a row")
    if a.shape[1] not in (2, 3):
        raise ValueError(_ERRORS[-11])
    return _solve(np.ascontiguousarray(a), len(a), a.shape[1], bool(rounded),
                  "the coordinates", path, first, last, start, begin, improve, neighbors, certify, kicks, seed, max_depth)


def matrix(costs, *, path=False, first=None, last=None, start="greedy", begin=None, improve="auto", neighbors=10,
           certify=True, kicks=0, seed=0, max_depth=50):
    """A short closed tour for a square matrix, costs[i, j] from city i to city j: a Tour.

    The costs are finite and not negative; the diagonal isn't used.  Integers are added exactly.  The options are those
    of `points`; an asymmetric matrix takes improve "or-opt" (which "auto" then is) or None, and no start "savings"."""
    a, integral = _numbers(costs, "the costs")
    if a.size == 0 and a.ndim < 2:
        a = a.reshape(0, 0)
    if a.ndim != 2 or a.shape[0] != a.shape[1]:
        raise ValueError(_ERRORS[-12])
    return _solve(np.ascontiguousarray(a), len(a), 0, integral, "the costs", path, first, last, start, begin, improve, neighbors, certify, kicks,
                  seed, max_depth)
