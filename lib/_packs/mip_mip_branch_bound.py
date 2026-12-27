"""scipy.optimize.milp and MATLAB's intlinprog for Sagebrush, over the kernel of engine/algo-mip-mip-branch-bound.

milp's arguments, their checks and messages and the result are those of SciPy 1.18.1's scipy/optimize/_milp.py (BSD 3-Clause,
see NOTICE.md); intlinprog is written from its documentation page.  The solver behind both is our own branch and bound, not
HiGHS: it has no cutting planes, so it gives the same optimum, but another of several optimal points and other node counts,
and hard problems take it much longer (engine/algo-mip-mip-branch-bound/RESULTS.md).
"""

import time
import warnings
from fractions import Fraction
from math import ceil, floor, gcd, lcm
from operator import index

import numpy as np
import _algos

_INF = np.inf
# (the kernel's row in engine/algos-mip/src/mip_branch_bound.rs has the numbers of its statuses and errors)
_OPTIMAL, _INFEASIBLE, _RAY, _NEAR_RAY, _UNPROVED, _NODES, _TIME, _MEMORY = range(8)
_EMPTY = (-11, -12, -13)  # crossed bounds, crossed rows, no integer between the bounds
_NEAR = 1e-7  # (the solver's tolerance for a row)
_MB = 1 << 20


def _room(lengths, enough):
    """The bytes for the tree and the most for a whole call: as much as there is room for.

    With all that the kernel can need at most (an infinite second number) no call is refused on its way.  For a few
    thousand rows that is far more than nearly every problem takes, so where it is refused the call gets what there is, and
    ends with a MemoryError if that really runs out.  The tree gets no more than `enough`."""
    sizes = [s * _MB for s in (384, 256, 128, 64, 32, 16, 8, 4, 2, 1, 0.5, 0.25, 0.125)]
    tries = [(min(t, enough), _INF) for t in sizes if t < 2 * enough]
    tries += [(s * 0.7 * _MB / 16, s * 0.7 * _MB) for s in (5800, 4096, 2896, 2048, 1448, 1024, 724, 512, 362, 256, 181, 128, 64, 32, 16)]
    for tree, most in tries:
        try:
            _algos.room("mip", "mip_branch_bound", lengths, (0, 0, 0, -1, tree, most, 0))
            return tree, most
        except MemoryError:
            pass
    return _MB, _INF  # (the call says what is missing)


class _Model:
    """min c'x, bl <= Ax <= bu, lb <= x <= ub, x integer where `whole`; A by columns: ptr, rows, vals"""

    def __init__(self, c, A, bl, bu, lb, ub, whole):
        self.c, self.bl, self.bu, self.lb, self.ub = (np.array(v, dtype=np.float64) for v in (c, bl, bu, lb, ub))
        self.whole = np.array(whole, dtype=np.uint8)
        cols, rows, self.vals = A
        self.cols, self.rows = cols, rows.astype(np.uint32)
        self.ptr = np.concatenate([[0], np.cumsum(np.bincount(cols, minlength=self.c.size))]).astype(np.uint32)
        self._divide()
        self._whole_rows()

    def _divide(self):
        """A row of integers over integer variables takes only multiples of their common divisor, so its sides move to
        such: 2x + 2y = 3 has no solution, and the search would look for one for ever where x and y have no bounds.
        (By 1e-7, the solver's tolerance, a side may be off a multiple.)"""
        m = self.bl.size
        if not self.vals.size:
            return
        odd = (self.whole[self.cols] == 0) | (self.vals != np.rint(self.vals)) | (np.abs(self.vals) >= 2.0**53)
        good = np.bincount(self.rows, minlength=m) > 0
        good[self.rows[odd]] = False
        use = good[self.rows]
        order = np.argsort(self.rows[use], kind="stable")
        r, v = self.rows[use][order], np.abs(self.vals[use][order]).astype(np.int64)
        if not r.size:
            return
        first = np.flatnonzero(np.concatenate([[True], r[1:] != r[:-1]]))
        # (most rows have a 1 among their entries)
        at, ones = r[first], np.bincount(r[v == 1], minlength=m)
        ends = np.append(first[1:], r.size)
        g = np.ones(at.size)
        for i in np.flatnonzero(ones[at] == 0).tolist():
            g[i] = gcd(*v[first[i]:ends[i]].tolist())
        for side, up, off in ((self.bl, np.ceil, -1e-7), (self.bu, np.floor, 1e-7)):
            now = side[at]
            fit = (np.abs(now) < 1e8) & (g > 0) & (g < 2.0**53)
            side[at[fit]] = up((now[fit] + off) / g[fit]) * g[fit] + 0.0

    def _whole_rows(self):
        """The same for rows of fractions, 0.5x - 0.5y = 0.25, whose sides are moved only if no multiple is between them; and
        `equal`: the equations in whole numbers, each as its variables, coefficients and right side, for `_no_whole_point`."""
        m, self.equal = self.bl.size, []
        if not self.vals.size:
            return
        # (rows with both sides, over integer variables only; of those with whole numbers the equations)
        good = (np.bincount(self.rows, minlength=m) > 0) & np.isfinite(self.bl) & np.isfinite(self.bu)
        good[self.rows[self.whole[self.cols] == 0]] = False
        broken = np.zeros(m, bool)
        broken[self.rows[self.vals != np.rint(self.vals)]] = True
        want = np.flatnonzero(good & (broken | (self.bu - self.bl <= 2 * _NEAR)))
        if not want.size:
            return
        use = np.isin(self.rows, want)
        order = np.argsort(self.rows[use], kind="stable")
        rows, cols, vals = self.rows[use][order], self.cols[use][order], self.vals[use][order]
        size, place = np.unique(np.abs(vals), return_inverse=True)
        if size.size > 20000:
            return  # (numbers without a pattern)
        ratios = [_ratio(v) for v in size.tolist()]
        begin = np.searchsorted(rows, want).tolist() + [rows.size]
        for i, a, b in zip(want.tolist(), begin, begin[1:]):
            parts = [ratios[k] for k in place[a:b].tolist()]
            if None in parts:
                # (perhaps in the unit of the smallest one: 2^-30 (x - y))
                least = float(np.abs(vals[a:b]).min())
                parts = [_ratio(v / least) for v in np.abs(vals[a:b]).tolist()] if least > 0 else [None]
                if None in parts:
                    continue
            else:
                least = 1.0
            many = lcm(*(p.denominator for p in parts))
            whole = [int(p * many) for p in parts]
            d = gcd(*whole)
            if d == 0:
                continue
            # (the row takes the multiples of `unit`)
            unit = d * least / many
            low, high = float(self.bl[i]), float(self.bu[i])
            if not unit > 4 * _NEAR or max(abs(low), abs(high)) > 1e8 * min(unit, 1.0):
                continue
            first, last = ceil((low - _NEAR) / unit), floor((high + _NEAR) / unit)
            if first > last:
                self.bl[i], self.bu[i] = first * unit, last * unit
            elif first == last:
                signs = np.sign(vals[a:b]).astype(int).tolist()
                self.equal.append((cols[a:b].tolist(), [s * w // d for s, w in zip(signs, whole)], first))

    def finite(self):
        """whether the numbers are ones a problem can have"""
        return (np.isfinite(self.vals).all() and not (np.isnan(self.bl) | np.isnan(self.bu) | (self.bl == _INF) | (self.bu == -_INF)).any()
                and not (np.isnan(self.lb) | np.isnan(self.ub) | (self.lb == _INF) | (self.ub == -_INF)).any())

    def spread(self):
        """by how many times the largest cost and the largest entry exceed the smallest"""
        s = 1.0
        for v in (np.abs(self.c), np.abs(self.vals)):
            v = v[v != 0]
            if v.size:
                s *= v.max() / v.min()
        return s


def _ratio(v):
    """the fraction with a small denominator that v is but for rounding, or None"""
    if not 1e-9 < v < 1e9:
        return Fraction(v) if v.is_integer() and v < 2.0 ** 53 else None
    f = Fraction(v).limit_denominator(1000000)
    return f if abs(float(f) - v) <= 4 * 2.0 ** -53 * v else None


def _no_whole_point(equal):
    """Whether the equations in whole numbers have no solution in whole numbers at all, wherever the bounds are.  The search never
    learns that where variables have no bounds: x - y = 2z and x - y = 2w + 1 have no solution, and each branch has another
    fraction.  All solutions of the equations so far are x = start + sum z_k way_k with whole z; the next one gives one z_k, or
    shows that there is none (the Hermite normal form, row by row)."""
    if len(equal) < 2:
        return False  # (one alone has been looked at)
    used = sorted({j for cols, _, _ in equal for j in cols})
    if len(used) ** 2 * len(equal) > 2_000_000:
        return False
    start = {}
    ways = [{j: 1} for j in used]
    for cols, a, b in equal:
        row = dict(zip(cols, a))
        dot = lambda v: sum(row[j] * t for j, t in v.items() if j in row) if len(v) < len(row) else sum(t * v[j] for j, t in row.items() if j in v)
        b -= dot(start)
        some, rest = [], []
        for w in ways:
            c = dot(w)
            if c:
                some.append((c, w))
            else:
                rest.append(w)
        # Euclid's algorithm on the coefficients, until one is left
        while len(some) > 1:
            k = min(range(len(some)), key=lambda k: abs(some[k][0]))
            some[0], some[k] = some[k], some[0]
            c, w = some[0]
            left = [some[0]]
            for d, v in some[1:]:
                q = d // c
                v = dict(v)
                for j, t in w.items():
                    v[j] = v.get(j, 0) - q * t
                v = {j: t for j, t in v.items() if t}
                d -= q * c
                if d:
                    left.append((d, v))
                else:
                    rest.append(v)
            some = left
        if not some:
            if b:
                return True
            continue
        c, w = some[0]
        if b % c:
            return True
        for j, t in w.items():
            start[j] = start.get(j, 0) + b // c * t
        ways = rest
        if any(abs(t) > 1 << 200 for w in ways for t in w.values()):
            return False  # (the numbers grow without end)
    return False


class _Answer:
    def __init__(self, status, x=None, numbers=(_INF, 0.0, _INF, 1.0, 0.0, 0.0)):
        self.status, self.x = status, x if x is not None and x.size else None
        self.fun, self.violation, self.bound, proved, nodes, _ = numbers
        self.proved, self.nodes = proved != 0, int(nodes)
        if self.x is None:
            self.fun = _INF


def _run(p, rel, gap, nodes=-1, end=None, start=None, safe=False, c=None, whole=None, enough=8 * _MB):
    """One call of the kernel; `end` on the clock of time.monotonic.

    With a clock the kernel calls a function, and then its memory is made at once, which takes seconds for all there is.  So
    the tree gets a little first, and eight times as much whenever that is used up.  Without one, all from the start."""
    c = p.c if c is None else c
    whole = p.whole if whole is None else whole
    n, m, z = c.size, p.bl.size, p.vals.size
    tree, most = _room((n + 1, z, z, n, m, m, n, n, n, 0 if start is None else n), _INF if end is None else enough)
    functions = ()
    if end is not None:
        go_on, over = np.zeros(1), np.ones(1)
        functions = (lambda X: over if time.monotonic() >= end else go_on,)
    # arrays: A by columns, c, the rows' sides, the bounds, which are integers, a start; numbers: the gaps, 1 for proved bounds
    # only, the most nodes, bytes for the tree and in all, 1 with a clock; gives x and seven numbers
    got = _algos.call("mip", "mip_branch_bound", (p.ptr, p.rows, p.vals, c, p.bl, p.bu, p.lb, p.ub, whole, start),
                      (min(rel, 1 - 2.0**-53), gap, safe, nodes, tree, most, end is not None), functions)
    if type(got) is int:
        if got in _EMPTY:
            return _Answer(_INFEASIBLE)
        raise ValueError("integer programming: the solver doesn't take these numbers")
    x, numbers = got
    status, *numbers = numbers.tolist()
    if status == _MEMORY and end is not None and tree >= enough:
        return _run(p, rel, gap, nodes, end, x if x.size else start, safe, c, whole, 8 * enough)
    return _Answer(int(status), x, numbers)


def _solve(p, rel, gap, nodes=-1, end=None, start=None):
    """The optimum, or what is known when a limit is reached.

    The solver's answer may rest on the tolerances of its linear programs (`proved` is false).  Where costs and entries are
    of very different sizes that has given a wrong optimum, so there the search is done again with bounds that are theorems,
    and what these don't confirm is called unproved."""
    if _no_whole_point(p.equal):
        return _Answer(_INFEASIBLE)
    a = _run(p, rel, gap, nodes, end, start)
    if a.proved or a.status not in (_OPTIMAL, _INFEASIBLE) or p.spread() <= 1e10:
        return a
    again = max(1000, 10 * a.nodes)
    b = _run(p, rel, gap, again if nodes < 0 else min(again, nodes), end, a.x, True)
    if b.status in (_OPTIMAL, _INFEASIBLE):
        return b
    if a.x is not None and (b.x is None or a.fun < b.fun):
        b.x, b.fun, b.violation = a.x, a.fun, a.violation
    b.status = _UNPROVED
    return b


def _ray(p, end):
    """The status where the problem without the integers is unbounded.  So is the problem itself if any point is feasible, as
    the ray is rational; a search for one, without costs, tells."""
    b = _run(p, 0, 0, 10000, end, None, False, np.zeros(p.c.size))
    return _INFEASIBLE if b.status == _INFEASIBLE else _NEAR_RAY if b.x is None else _RAY


# ---------------------------------------------------------------------------------------------------------------- milp

_MESSAGES = {  # (SciPy's status, and its text: the numbers in brackets are HiGHS's, which callers may look for)
    _OPTIMAL: (0, "Optimization terminated successfully. (HiGHS Status 7: Optimal)"),
    _INFEASIBLE: (2, "The problem is infeasible. (HiGHS Status 8: model_status is Infeasible; primal_status is None)"),
    _RAY: (3, "The problem is unbounded. (HiGHS Status 10: model_status is Unbounded; primal_status is Feasible)"),
    _NEAR_RAY: (4, "The problem is unbounded or infeasible. (HiGHS Status 9: model_status is Primal infeasible or unbounded; "
                   "primal_status is None)"),
    _UNPROVED: (4, "No optimum could be proved: the numbers of the problem are of too different sizes. x, if given, is "
                   "feasible, and mip_dual_bound holds."),
    _NODES: (4, "The HiGHS status code was not recognized. (HiGHS Status 16: Solution limit reached)"),
    _TIME: (1, "Time limit reached. (HiGHS Status 13: Time limit reached)"),
    _MEMORY: (4, "Memory limit reached. x, if given, is feasible, and mip_dual_bound holds."),
}
_LIMITS = {_NODES: (4, "The HiGHS status code was not recognized. (HiGHS Status 16: model_status is Solution limit reached; "
                       "primal_status is None)"),
           _TIME: (1, "Time limit reached. (HiGHS Status 13: model_status is Time limit reached; primal_status is None)")}
_MODEL_ERROR = (2, "(HiGHS Status 2: Model error)")
_SOLVE_ERROR = (4, "(HiGHS Status 4: Solve error)")
_NO_BOUND = (4, "A semi-continuous or semi-integer variable needs a finite upper bound here: without one the optimum could "
                "not be told.")


def _entries(A):
    """a matrix as (columns, rows, values) in the order of the columns, no place twice"""
    if isinstance(A, np.ndarray):
        z = np.count_nonzero(A)
        if z > 1 << 20:
            # (a problem there is no room for is refused here: finding this many entries takes a long time)
            m, n = A.shape
            lengths = (n + 1, z, z, n, m, m, n, n, n, 0)
            _algos.room("mip", "mip_branch_bound", lengths, (0, 0, 0, -1, *_room(lengths, _INF), 0))
        cols, rows = np.nonzero(A.T)
        return cols, rows, A[rows, cols].astype(np.float64)
    # (as float64 first: 100 + 100 is -56 in int8)
    A = A.astype(np.float64).tocsc(copy=True)
    A.sum_duplicates()
    A = A.tocoo()
    return np.asarray(A.col), np.asarray(A.row), np.asarray(A.data).astype(np.float64)


def _constraints(constraints):
    from scipy.optimize import LinearConstraint
    message = ("`constraints` (or each element within `constraints`) must be "
               "convertible into an instance of "
               "`scipy.optimize.LinearConstraint`.")
    if isinstance(constraints, LinearConstraint):
        constraints = [constraints]
    else:
        try:
            iter(constraints)
        except TypeError as exc:
            raise ValueError(message) from exc
        if len(constraints) == 3:
            # (one constraint, given as (A, lb, ub), or three)
            try:
                constraints = [LinearConstraint(*constraints)]
            except (TypeError, ValueError, np.exceptions.VisibleDeprecationWarning):
                pass
    parts, lows, highs, m, n = [], [], [], 0, None
    for constraint in constraints:
        if not isinstance(constraint, LinearConstraint):
            try:
                constraint = LinearConstraint(*constraint)
            except (TypeError, ValueError) as exc:
                raise ValueError(message) from exc
        A = constraint.A
        if n is not None and A.shape[1] != n:
            raise ValueError(message)
        n = A.shape[1]
        cols, rows, vals = _entries(A)
        parts.append((cols, rows + m, vals))
        lows.append(np.atleast_1d(constraint.lb).astype(np.float64))
        highs.append(np.atleast_1d(constraint.ub).astype(np.float64))
        m += A.shape[0]
    cols, rows, vals = (np.concatenate(v) for v in zip(*parts))
    if len(parts) > 1:
        order = np.argsort(cols, kind="stable")
        cols, rows, vals = cols[order], rows[order], vals[order]
    return (cols, rows, vals), (m, n), np.concatenate(lows), np.concatenate(highs)


def _real(value, name):
    try:
        if isinstance(value, (str, bytes)):
            raise TypeError
        return float(value)
    except TypeError:
        raise TypeError(f"milp: the option {name} must be a real number, not {type(value).__name__}") from None


def _options(options):
    """(disp, the most nodes or -1, seconds or None, the relative gap)"""
    options = dict(options or {})
    unsupported = set(options).difference({"disp", "presolve", "time_limit", "node_limit", "mip_rel_gap"})
    from scipy.optimize import OptimizeWarning

    def warn(text, category=OptimizeWarning):
        warnings.warn(text, category, stacklevel=5)
    if unsupported:
        warn(f"Unrecognized options detected: {unsupported}. These will be passed to HiGHS verbatim.", RuntimeWarning)
        warn(f"Unrecognized options detected: { {k: v for k, v in options.items() if k in unsupported} }")
    presolve = options.get("presolve")
    if presolve is not None and not isinstance(presolve, (bool, np.bool_)):
        warn(f'Option f"presolve" is "{presolve}", but only True or False is allowed. Using default.')
    nodes, limit, rel = options.get("node_limit"), options.get("time_limit"), options.get("mip_rel_gap")
    if nodes is None:
        nodes = -1
    else:
        nodes = index(nodes)
        if nodes < 0:
            warn("Invalid option value.")
            nodes = -1
    limit = _INF if limit is None else _real(limit, "time_limit")
    rel = 1e-4 if rel is None else _real(rel, "mip_rel_gap")
    if limit < 0 or rel < 0:
        warn("Invalid option value.")
    return (bool(options.get("disp", False)), nodes, None if not 0 <= limit < _INF else limit,
            rel if rel >= 0 else 1e-4)


def _semi(c, A, bl, bu, lb, ub, kind, big):
    """The same problem without semi-continuous (2) and semi-integer (3) variables.  Those are 0 or within their bounds: a
    further variable z, 0 or 1, says which, with lb z <= x <= ub z.  An infinite ub is `big` meanwhile."""
    cols, rows, vals = A
    n, m = c.size, bl.size
    whole, lb, ub = (kind == 1) | (kind == 3), lb.copy(), ub.copy()
    three = kind == 3
    lb[three], ub[three] = np.ceil(lb[three]), np.floor(ub[three])
    zero = (kind > 1) & (lb > ub)  # (nothing between the bounds: 0 is left)
    lb[zero] = ub[zero] = 0.0
    js = np.flatnonzero((kind > 1) & (lb > 0))
    low, high = lb[js], ub[js]
    high = np.where(high == _INF, big, high)
    k = js.size
    z, r = n + np.arange(k), m + np.arange(k)
    one = np.ones(k)
    cols = np.concatenate([cols, js, js, z, z])
    rows = np.concatenate([rows, r, r + k, r, r + k])
    vals = np.concatenate([vals, one, one, -low, -high])
    order = np.argsort(cols, kind="stable")
    lb[js], ub[js] = 0.0, high
    zeros, none = np.zeros(k), np.full(k, _INF)
    return js, low, high, _Model(np.concatenate([c, zeros]), (cols[order], rows[order], vals[order]),
                                 np.concatenate([bl, zeros, -none]), np.concatenate([bu, none, zeros]),
                                 np.concatenate([lb, zeros]), np.concatenate([ub, one]), np.concatenate([whole, one > 0]))


def _solve_semi(c, A, bl, bu, lb, ub, kind, rel, nodes, end):
    """milp with semi-continuous or semi-integer variables: an _Answer, or a status with its message"""
    if (lb[kind > 1] < 0).any():
        return _SOLVE_ERROR
    relaxed = np.where(kind > 1, 0.0, lb)
    loose = np.flatnonzero((kind > 1) & (lb > 0) & (ub == _INF))
    big = max(1e5, 10.0 * float(lb[loose].max())) if loose.size else 0.0
    for _ in range(3):
        js, low, high, p = _semi(c, A, bl, bu, lb, ub, kind, big)
        if not p.finite():
            return _MODEL_ERROR
        a = _solve(p, rel, 1e-6, nodes, end)
        if a.status == _RAY:
            a.status = _ray(p, end)
        if a.x is not None:
            # (what the rows' tolerance left)
            on, x = a.x[c.size:], a.x[:c.size]
            x[js] = np.where(on > 0, np.minimum(np.maximum(x[js], low), high), 0.0)
            a.x, a.fun = x, float(c @ x)
        if a.status not in (_OPTIMAL, _INFEASIBLE):
            return a
        # Is there a better point beyond `big`?  Not if no linear program with one of these variables beyond it has a
        # smaller optimum.
        beyond = False
        for j in loose:
            far = relaxed.copy()
            far[j] = big
            b = _run(_Model(c, A, bl, bu, far, ub, np.zeros(c.size)), 1e-9, 1e-9, -1, end)
            if b.status == _INFEASIBLE or (b.status == _OPTIMAL and a.x is not None
                                           and b.bound >= a.fun - max(1e-6, rel * abs(a.fun))):
                continue
            if b.status == _TIME:
                a.status = _TIME
                return a
            beyond = True
            break
        if not beyond:
            return a
        big *= 1000.0
    return _NO_BOUND


def milp(c, integrality, bounds, constraints, options):
    from scipy.optimize import Bounds, LinearConstraint, OptimizeResult, _issparse
    if _issparse(c):
        raise ValueError("`c` must be a dense array.")
    c = np.atleast_1d(c).astype(np.float64)
    if c.ndim != 1 or c.size == 0 or not np.all(np.isfinite(c)):
        raise ValueError("`c` must be a one-dimensional array of finite numbers with at least one element.")
    if _issparse(integrality):
        raise ValueError("`integrality` must be a dense array.")
    message = "`integrality` must contain integers 0-3 and be broadcastable to `c.shape`."
    try:
        kind = np.broadcast_to(0 if integrality is None else integrality, c.shape)
        # (SciPy's cast to uint8 makes 256 a 0 and leaves NaN to the machine: here such a number is refused)
        if not np.all((kind > -1) & (kind < 4)):
            raise ValueError
        kind = kind.astype(np.uint8)
    except ValueError:
        raise ValueError(message) from None
    if bounds is None:
        bounds = Bounds(0, np.inf)
    elif not isinstance(bounds, Bounds):
        try:
            bounds = Bounds(*bounds)
        except TypeError as exc:
            raise ValueError("`bounds` must be convertible into an instance of `scipy.optimize.Bounds`.") from exc
    try:
        lb = np.broadcast_to(bounds.lb, c.shape).astype(np.float64)
        ub = np.broadcast_to(bounds.ub, c.shape).astype(np.float64)
    except (ValueError, TypeError) as exc:
        raise ValueError("`bounds.lb` and `bounds.ub` must contain reals and be broadcastable to `c.shape`.") from exc
    if not constraints:
        constraints = [LinearConstraint(np.empty((0, c.size)), np.empty((0,)), np.empty((0,)))]
    A, shape, bl, bu = _constraints(constraints)
    if shape != (bl.size, c.size):
        raise ValueError("The shape of `A` must be (len(b_l), len(c)).")
    disp, nodes, limit, rel = _options(options)
    end = None if limit is None else time.monotonic() + limit

    mixed = bool(kind.any())
    p = _Model(c, A, bl, bu, lb, ub, kind == 1)
    if not p.finite():
        a = _MODEL_ERROR
    elif (kind > 1).any():
        a = _solve_semi(c, A, bl, bu, lb, ub, kind, rel, nodes, end)
    else:
        # (a linear program has no gap: its optimum is a vertex, up to the solver's tolerances)
        a = _solve(p, rel if mixed else 1e-9, 1e-6 if mixed else 1e-9, nodes, end)
        if a.status == _UNPROVED and not mixed and a.x is not None and p.spread() <= 1e10:
            a.status = _OPTIMAL
        if a.status == _RAY and mixed:
            a.status = _ray(p, end)
    if not isinstance(a, _Answer):
        (status, text), a = a, _Answer(_UNPROVED)
    elif a.x is None:
        status, text = _LIMITS.get(a.status, _MESSAGES[a.status])
    else:
        status, text = _MESSAGES[a.status]
    res = dict(status=status, message=text, success=status == 0, x=a.x, fun=None, mip_node_count=None,
               mip_dual_bound=None, mip_gap=None)
    if a.x is not None:
        res["fun"] = a.fun
        if mixed:
            off = max(0.0, a.fun - a.bound)
            res.update(mip_node_count=a.nodes, mip_dual_bound=min(a.bound, a.fun) + 0.0,
                       mip_gap=off / abs(a.fun) if a.fun else _INF if off else 0.0)
    if disp:
        print(f"milp: {shape[0]} rows, {c.size} columns, {np.count_nonzero(kind)} of them integer or semi-continuous\n"
              f"{text}\nprimal bound {res['fun']}, dual bound {res['mip_dual_bound']}, nodes {res['mip_node_count']}")
    return OptimizeResult(res)


# ---------------------------------------------------------------------------------------------------------- intlinprog

def intlinprog(nargout, f, intcon, A, b, Aeq, beq, lb, ub, x0, options):
    import _matlab as _m
    import _matlab_optim as _o
    from _matlab import Char, _err, _istext, _text
    from _matlab_data import _md, _out

    def refuse(text, name):
        return _err("intlinprog: " + text, "optim:intlinprog:" + name)

    def empty(v):
        return v is None or (not _istext(v) and _m._isnumlike(v) and _m._numel(v) == 0)

    def numbers(v, what, infinite=False):
        """the elements, column by column, as MATLAB's v(:)"""
        if _istext(v) or not _m._isnumlike(v):
            raise refuse("%s must be numeric." % what, "NotNumeric")
        M = _md(v)
        if np.iscomplexobj(M):
            if np.any(M.imag != 0):
                raise refuse("%s must be real." % what, "NotReal")
            M = M.real
        M = M.astype(np.float64)
        if np.isnan(M).any() or not infinite and np.isinf(M).any():
            raise refuse("%s must not contain NaN%s." % (what, "" if infinite else " or Inf"), "NotFinite")
        return M

    if type(f) is _m.Struct:
        raise refuse("the problem structure form is not supported in Sagebrush: pass f, intcon, A, b, ... as arguments.", "Problem")
    given = [(None if empty(M) else numbers(M, what), None if empty(v) else numbers(v, side, side == "b").T.reshape(-1), what, side)
             for M, v, what, side in ((A, b, "A", "b"), (Aeq, beq, "Aeq", "beq"))]
    if empty(f):
        # (only a feasible point is asked for)
        n = next((M.shape[1] for M, *_ in given if M is not None), 0)
        if n == 0:
            raise refuse("f, A and Aeq are empty: the number of variables is not known.", "Empty")
        c = np.zeros(n)
    else:
        c = numbers(f, "f").T.reshape(-1)
        n = c.size
    parts = []
    for M, v, what, side in given:
        if M is None:
            M = np.zeros((0, n))
        if v is None:
            v = np.zeros(0)
        if M.shape[1] != n:
            raise refuse("The number of columns in %s must be the same as the number of elements of f." % what, "SizeMismatchColsOf" + what)
        if v.size != M.shape[0]:
            raise refuse("The number of rows in %s must be the same as the number of elements of %s." % (what, side), "SizeMismatchRowsOf" + what)
        parts.append((M, v))
    (Ai, bi), (Ae, be) = parts
    whole = np.zeros(n, bool)
    if not empty(intcon):
        at = numbers(intcon, "intcon").reshape(-1)
        if np.any((at != np.rint(at)) | (at < 1) | (at > n)):
            raise refuse("intcon must be a vector of integers from 1 to the number of variables.", "BadIntcon")
        whole[at.astype(np.int64) - 1] = True
    ends = []
    for v, default, what in ((lb, -_INF, "lb"), (ub, _INF, "ub"), (x0, None, "x0")):
        if empty(v):
            ends.append(None if default is None else np.full(n, default))
            continue
        M = numbers(v, what, default is not None)
        # (fewer bounds than variables: the others have none, with a warning)
        v = M.T.reshape(-1) if default is None else _o._bound(v, n, default, what)
        if v.size != n:
            raise refuse("The number of elements in %s must equal the number of variables (%d)." % (what, n), "SizeMismatch" + what)
        ends.append(v)
    lo, hi, start = ends

    d = _o._options(options, "intlinprog")
    display = _o._display(d)
    rel, gap, tol = (_o._num(d, k) for k in ("RelativeGapTolerance", "AbsoluteGapTolerance", "ConstraintTolerance"))
    if not (0 <= rel <= 1 and 0 <= gap < _INF and 1e-10 <= tol <= 1e-3):
        raise refuse("RelativeGapTolerance must be from 0 through 1, AbsoluteGapTolerance nonnegative and ConstraintTolerance "
                     "from 1e-10 through 1e-3.", "BadTolerance")
    # (its defaults for these two, 1e7 nodes and two hours, are not taken over: Stop ends a computation)
    nodes, limit = (_o._num(d, k) if _o._user_set(options, k) else _INF for k in ("MaxNodes", "MaxTime"))
    if not (nodes >= 1 and limit >= 0):
        raise refuse("MaxNodes must be a positive integer and MaxTime nonnegative.", "BadLimit")
    end = None if limit == _INF else time.monotonic() + limit

    # (a right side of Inf is no constraint; one of -Inf, a lower bound of Inf and an upper bound of -Inf hold for no point)
    if np.any(bi == -_INF) or np.any(lo == _INF) or np.any(hi == -_INF):
        a = _Answer(_INFEASIBLE)
    else:
        rows = bi != _INF
        M = np.vstack([Ai[rows], Ae])
        p = _Model(c, _entries(M), np.concatenate([np.full(np.count_nonzero(rows), -_INF), be]),
                   np.concatenate([bi[rows], be]), lo, hi, whole)
        mixed = bool(whole.any())
        a = _solve(p, rel if mixed else 1e-9, gap if mixed else 1e-9, -1 if nodes == _INF else int(nodes), end, start)
        if a.status == _UNPROVED and not mixed and a.x is not None and p.spread() <= 1e10:
            a.status = _OPTIMAL
    if a.x is not None and a.violation > tol:
        raise refuse("the solver keeps to the constraints up to 1e-7, not to the ConstraintTolerance asked for.", "Tolerance")

    found = a.x is not None
    flag = {_OPTIMAL: 1.0, _INFEASIBLE: -2.0, _RAY: -3.0, _NEAR_RAY: -3.0}.get(a.status, 2.0 if found else 0.0)
    why = {_UNPROVED: "it could not prove that a point is optimal", _NODES: "it reached the maximum number of nodes, options.MaxNodes",
           _TIME: "it exceeded the time limit, options.MaxTime", _MEMORY: "it exceeded its allocated memory"}.get(a.status)
    off = max(0.0, a.fun - a.bound) if found else _INF
    if flag == 1:
        text = "Optimal solution found.\n\n"
        if not whole.any():
            text += "No integer variables specified. Intlinprog solved the linear problem."
        else:
            which = "AbsoluteGapTolerance = %g" % gap if off <= gap else "RelativeGapTolerance = %g" % rel
            text += ("Intlinprog stopped %sbecause the objective value is within a gap tolerance of the optimal value,\noptions.%s. "
                     "The intcon variables are\ninteger within tolerance, options.ConstraintTolerance = %g."
                     % ("at the root node " if a.nodes <= 1 else "", which, tol))
    elif flag == -2:
        text = "No feasible solution found.\n\nIntlinprog stopped because no point satisfies the constraints."
    elif flag == -3:
        text = "Problem is unbounded.\n\nIntlinprog stopped because the root LP problem is unbounded."
    else:
        text = ("Solver stopped prematurely. %s found.\n\nIntlinprog stopped because %s."
                % ("Integer feasible point" if found else "No integer feasible point", why))
    _o._say(display, "\n" + text + "\n\n")
    if nargout <= 1:
        return _out(a.x.reshape((-1, 1))) if found else _o._empty()
    size = np.abs(a.fun) if found else 0.0
    violation = 0.0
    if found:
        for v in (np.abs(Ae @ a.x - be), lo - a.x, a.x - hi, Ai @ a.x - bi):
            violation = max(violation, float(np.max(v))) if v.size else violation
    known = found and bool(whole.any())
    out = _o._struct([("relativegap", (float(off / size) if size else _INF if off else 0.0) if known else _o._empty()),
                      ("absolutegap", float(off) if known else _o._empty()),
                      # (not counted by the solver)
                      ("numfeaspoints", _o._empty()),
                      ("numnodes", float(a.nodes) if whole.any() else _o._empty()),
                      ("constrviolation", violation if found else _o._empty()), ("message", Char(text))])
    return [_out(a.x.reshape((-1, 1))) if found else _o._empty(), float(a.fun) if found else _o._empty(), flag, out][:nargout]
