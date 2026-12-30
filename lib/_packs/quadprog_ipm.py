"""MATLAB's quadprog for Sagebrush, over the kernels of engine/algo-quadprog-ipm: an interior point method for convex
quadratic programs, dense or sparse.

`solve` is the method on NumPy arrays, `quadprog` the MATLAB function (its arguments, results and exit flags from its
documentation page; lib/_matlab_optim.py has its options).  What the kernel calls optimal meets its conditions within a
tolerance.  Two kinds of answers can do that and still be far off (engine/algo-quadprog-ipm/SPEC.md, "Not claimed"): a slow
fall of the objective toward a bound that is very far away, and variables so small that a violated row is within the
tolerance.  `quadprog` looks for both, tries again, and says so where it can't settle them.  Programs that quadprog_quick.py has a faster
method for go there first; those with H as a function, and those whose local minimum is asked for, only there.
"""

import numpy as np
import _algos

from _packs import quadprog_quick as _quick

_AREA = "quadprog"
OPTIMAL, INFEASIBLE, INFEASIBLE_WITHIN, UNBOUNDED, NEARLY_UNBOUNDED, NOT_CONVEX, ITERATIONS, NUMERICAL = range(8)
_ERRORS = {-10: "a number of the problem is below 1e-150 or above 1e150 in magnitude: rescale the problem",
           -11: "the problem holds a number that is not finite",
           -12: "the sides of a row are crossed",
           -13: "the bounds of a variable are crossed"}


class Result:
    """x, y (the rows' multipliers, >= 0 at a lower side and <= 0 at an upper one), z (the bounds' ones, likewise), status,
    fun, gap, violation, stationarity, iterations"""


def _call(kernel, arrays, numbers):
    out = _algos.call(_AREA, kernel, arrays, numbers)
    if isinstance(out, int):
        raise ValueError(_ERRORS[out])
    return out


def solve(P, q, A, rl, ru, l, u, tol=1e-8, maxiter=200):
    """minimize x'Px/2 + q'x with rl <= Ax <= ru and l <= x <= u.  P (its upper triangle) and A are (values, column
    starts, row indices)"""
    arrays = [np.ascontiguousarray(a, dtype=t) for M in (P, A) for a, t in zip(M, (np.float64, np.uint32, np.uint32))]
    arrays += [np.ascontiguousarray(v, dtype=np.float64) for v in (q, rl, ru, l, u)]
    numbers, _rows, every, rows = _call("ipm-needs", arrays, (tol,))[0].tolist()
    try:
        out = _call("ipm", arrays, (tol, maxiter, every, rows))
    except MemoryError:
        if every == numbers:
            raise
        # (enough for the problem, but not for each program that looks for a proof that it has no optimum: at worst
        # the status is then NUMERICAL)
        out = _call("ipm", arrays, (tol, maxiter, numbers, rows))
    r = Result()
    r.x, r.y, r.z, facts = out[:4]
    status, r.fun, r.gap, r.violation, r.stationarity, iterations = facts.tolist()[:6]
    r.status, r.iterations = int(status), int(iterations)
    return r


def _product(M, x, m):
    """M x, and the sums of the terms' sizes"""
    v, start, row = M
    t = v * np.repeat(x, np.diff(start))
    return np.bincount(row, weights=t, minlength=m), np.bincount(row, weights=np.abs(t), minlength=m)


def _transposed(M, y, n):
    v, start, row = M
    return np.bincount(np.repeat(np.arange(n), np.diff(start)), weights=v * y[row], minlength=n)


def _symmetric(P, x):
    """P x for P's upper triangle"""
    v, start, row = P
    n = x.size
    col = np.repeat(np.arange(n), np.diff(start))
    off = row != col
    return np.bincount(row, weights=v * x[col], minlength=n) + np.bincount(col[off], weights=(v * x[row])[off], minlength=n)


# what the objective may still fall by, and a row be off by, relative to the objective's and the row's own size
_CLOSE = 1e-6


class _Program:
    def __init__(self, P, q, A, rl, ru, l, u, tol, contol, maxiter):
        self.data, self.tol, self.contol, self.maxiter = (P, q, A, rl, ru, l, u), tol, contol, maxiter
        self.iterations = 0

    def run(self, tol, scale=None):
        P, q, A, rl, ru, l, u = self.data
        if scale is None:
            r = solve(P, q, A, rl, ru, l, u, tol, self.maxiter)
        else:
            # (x = scale * the solver's variables; powers of 2, so that nothing is rounded)
            ps, as_ = np.repeat(scale, np.diff(P[1])), np.repeat(scale, np.diff(A[1]))
            r = solve((P[0] * ps * scale[P[2]], P[1], P[2]), q * scale, (A[0] * as_, A[1], A[2]), rl, ru, l / scale, u / scale,
                      tol, self.maxiter)
            r.x, r.z = r.x * scale, r.z / scale
        self.iterations += r.iterations
        return r

    def rows_hold(self, r):
        """whether each row is met within ConstraintTolerance, or to six digits of its own terms"""
        _P, _q, A, rl, ru, _l, _u = self.data
        if not rl.size:
            return True
        ax, size = _product(A, r.x, rl.size)
        for side, out in ((rl, rl - ax), (ru, ax - ru)):
            some = np.isfinite(side)
            if np.any(out[some] > np.maximum(self.contol, _CLOSE * (np.abs(side[some]) + size[some]))):
                return False
        return True

    def fall(self, r):
        """a bound for what the objective can still fall by toward the finite bounds: what is left of the gradient times
        the distance, or, where that is large, what the curvature allows"""
        P, q, A, _rl, _ru, l, u = self.data
        n = q.size
        g = _symmetric(P, r.x) + q - _transposed(A, r.y, n) - r.z
        far = np.where(g > 0, r.x - l, np.where(g < 0, u - r.x, 0.0))
        loss = np.where(np.isfinite(far), np.abs(g) * far, 0.0)
        total = float(np.sum(loss))
        enough = _CLOSE * (1.0 + abs(r.fun))
        if total <= enough:
            return 0.0
        big = loss > 0.5 * enough / n
        # (-g'd - d'Pd/2 is at most g'P^-1 g/2: another program, without rows and bounds)
        top = float(np.max(np.abs(g[big])))
        none, free = (np.zeros(0), np.zeros(n + 1), np.zeros(0)), np.full(n, np.inf)
        c = solve(P, np.where(big, g / top, 0.0), none, np.zeros(0), np.zeros(0), -free, free)
        if c.status == OPTIMAL:
            total = min(total, float(np.sum(loss[~big])) + top * (abs(c.fun) + abs(c.gap)) * top)
        return total if total > enough else 0.0

    def scale(self):
        """a power of 2 near the size that each variable has: the largest of the values at which it meets a side by itself, or
        is best by itself"""
        P, q, A, rl, ru, l, u = self.data
        n = q.size
        size = np.zeros(n)
        for v in (l, u):
            size = np.maximum(size, np.where(np.isfinite(v), np.abs(v), 0.0))
        diag = np.zeros(n)
        col = np.repeat(np.arange(n), np.diff(P[1]))
        on = P[2] == col
        diag[col[on]] = P[0][on]
        some = diag > 0
        size[some] = np.maximum(size[some], np.abs(q[some]) / diag[some])
        if rl.size:
            side = np.maximum(np.where(np.isfinite(rl), np.abs(rl), 0.0), np.where(np.isfinite(ru), np.abs(ru), 0.0))
            some = A[0] != 0
            np.maximum.at(size, np.repeat(np.arange(n), np.diff(A[1]))[some], side[A[2][some]] / np.abs(A[0][some]))
        ok = (size > 0) & np.isfinite(size)
        return np.where(ok, np.exp2(np.clip(np.round(np.log2(np.where(ok, size, 1.0))), -300, 300)), 1.0)

    def pinned(self):
        """the program with what its rows leave no choice about taken out: an equality in one variable gives its value, and a
        row that its variables' bounds only just meet holds them all at those bounds.  Such a program has no interior, so
        that the multipliers can be without limit and the method may not settle.  (None where nothing is pinned; else the
        program, and the function that gives its result the multipliers of the whole one)"""
        P, q, A, rl, ru, l, u = self.data
        n, m = q.size, rl.size
        col = np.repeat(np.arange(n), np.diff(A[1]))
        some = A[0] != 0
        val, row, col = A[0][some], A[2][some], col[some]
        lo, hi, left = l.copy(), u.copy(), np.ones(m, dtype=bool)
        owner, steps = np.full(n, -1), []
        while val.size:
            free = lo[col] < hi[col]
            count = np.bincount(row[free], minlength=m)
            with np.errstate(over="ignore", invalid="ignore"):
                low, high = val * np.where(val > 0, lo[col], hi[col]), val * np.where(val > 0, hi[col], lo[col])
                least, most = np.bincount(row, weights=low, minlength=m), np.bincount(row, weights=high, minlength=m)
                near = lambda end, side, t: np.isfinite(end) & np.isfinite(side) & (
                    np.abs(end - side) <= 1e-13 * (np.abs(side) + np.bincount(row, weights=np.abs(t), minlength=m)))
                bottom, top = near(least, ru, low), near(most, rl, high)
            left &= count > 0
            single = left & (count == 1) & (rl == ru)
            bottom, top = bottom & left & ~single, top & left & ~single
            top &= ~bottom
            if not np.any(single | bottom | top):
                break
            fixed = np.bincount(row[~free], weights=(val * lo[col])[~free], minlength=m)
            for kind, at in ((0, single), (1, bottom), (-1, top)):
                on = np.flatnonzero(free & at[row])
                if kind == 0:
                    v = np.clip((rl[row[on]] - fixed[row[on]]) / val[on], lo[col[on]], hi[col[on]])
                else:
                    v = np.where(val[on] * kind > 0, lo[col[on]], hi[col[on]])
                # (a variable that several rows pin belongs to the first of them)
                new, first = np.unique(col[on], return_index=True)
                mine = owner[new] < 0
                new, first = new[mine], first[mine]
                owner[new] = row[on][first]
                lo[new] = hi[new] = v[first]
                steps += [(i, kind) for i in np.unique(row[on][first]).tolist()]
            left &= ~(single | bottom | top)
        if not steps:
            return None
        gone = np.zeros(m, dtype=bool)
        gone[[i for i, _ in steps]] = True
        keep = ~gone[A[2]]
        start = np.concatenate([[0], np.cumsum(keep)])[np.asarray(A[1], dtype=np.int64)]
        less = _Program(P, q, (A[0][keep], start, A[2][keep]), np.where(gone, -np.inf, rl), np.where(gone, np.inf, ru), lo, hi,
                        self.tol, self.contol, self.maxiter)

        order = np.argsort(row, kind="stable")
        begin = np.concatenate([[0], np.cumsum(np.bincount(row, minlength=m))])

        def whole(r):
            # (the last row first: what it takes over changes only its own variables and those of the rows before it)
            for i, kind in reversed(steps):
                e = order[begin[i]:begin[i + 1]]
                j, a = col[e], val[e]
                own = owner[j] == i
                if kind == 0:
                    y = float((r.z[j] / a)[own][0])
                else:
                    y = kind * min(0.0, float(np.min((kind * r.z[j] / a)[own])))
                r.y[i] += y
                r.z[j] -= a * y
                if kind == 0:
                    r.z[j[own]] = 0.0
            r.stationarity = float(np.max(np.abs(_symmetric(P, r.x) + q - _transposed(A, r.y, n) - r.z)))
            ax = _product(A, r.x, m)[0]
            r.violation = float(max(0.0, np.max(rl - ax), np.max(ax - ru), np.max(l - r.x), np.max(r.x - u)))
            return r
        return less, whole

    def solve(self):
        """(result, whether it is optimal beyond doubt, what the objective may still fall by)"""
        P, q, A, rl = self.data[:4]
        best, left, fine = None, np.inf, min(self.tol, 1e-12)
        # (x is only as good as the root of the tolerance where a bound is met with a multiplier of 0: 0.9999 for 1.  In a small
        # problem the finer tolerance costs nothing that anyone notices, so it comes first)
        small = q.size + rl.size <= 2000 and P[0].size + A[0].size <= 100000
        tries = (fine, self.tol) if small else (self.tol, fine)
        for k, (tol, scaled) in enumerate(((tries[0], False), (tries[1], False), (self.tol, True), (fine, True))):
            r = self.run(tol, self.scale() if scaled else None)
            if r.status == ITERATIONS and k == 0 and small and fine < self.tol:
                continue
            if r.status not in (OPTIMAL, NUMERICAL):
                # (a proof, or the limit of iterations; next to an optimum only a first answer counts)
                if best is None:
                    return r, False, np.inf
                continue
            if r.status == OPTIMAL and self.rows_hold(r):
                fall = self.fall(r)
                if fall == 0.0:
                    return r, True, 0.0
                if fall < left:
                    best, left = r, fall
            elif best is None:
                r.status = NUMERICAL
                best = r
        if best.status == NUMERICAL:
            other = self.pinned()
            if other is not None:
                less, whole = other
                r, sure, fall = less.solve()
                self.iterations += less.iterations
                if r.status == UNBOUNDED:
                    return r, False, np.inf
                if r.status == OPTIMAL and self.rows_hold(whole(r)):
                    fall = max(fall, self.fall(r))
                    return r, sure and fall == 0.0, fall
        return best, False, left


# ------------------------------------------------------------------ quadprog

_FOUND = ("\nMinimum found that satisfies the constraints.\n\nOptimization completed because the objective function is "
          "non-decreasing in \nfeasible directions, to within the value of the optimality tolerance,\nand constraints are "
          "satisfied to within the value of the constraint tolerance.\n\n<stopping criteria details>\n\n")
_POSSIBLE = ("\nMinimum possible.\n\nquadprog stopped at a point that satisfies the constraints. The objective function may still "
             "fall\nslowly toward a bound that is far away, by %.1e at most.\n\n")
_LIMIT = "\nNot finished.\n\nquadprog has taken as many iterations as options.MaxIterations allows.\n\n"
_INFEASIBLE = "\nNo feasible solution found.\n\nThe constraints contradict each other: no point satisfies them all.\n\n"
_WITHIN = "\nNo feasible solution found.\n\nNo point within 1e8 of the bounds satisfies the constraints.\n\n"
_UNBOUNDED = ("\nThe problem is unbounded.\n\nquadprog stopped because the objective function falls without limit along a feasible "
              "direction.\n\n")
_NONCONVEX = "\nThe problem is non-convex.\n\nquadprog stopped because H is not positive semidefinite.\n\n"
_LOCAL = ("\nLocal minimum possible. Constraints satisfied.\n\nThe problem is not convex: x satisfies the first-order conditions, and no "
          "direction of\nnegative curvature that the bounds leave open was found, but x was not shown to be a local minimum.\n\n")
_STALLED = ("\nSolver stopped at a feasible point.\n\nquadprog stopped because rounding errors allow no further progress, but the first-order"
            "\noptimality measure is not less than the optimality tolerance.\n\n")
_FALLS = ("\nThe problem is unbounded.\n\nquadprog stopped because the objective function falls without limit, or as far as rounding errors "
          "let\nthat be seen, along a feasible direction.\n\n")
_NO_ANSWER = "\nNo solution found.\n\nquadprog stopped because it could not compute a step to a point it can vouch for.\n\n"

_ALGORITHMS = ("interior-point-convex", "trust-region-reflective", "active-set")
_FIELDS = ("H", "f", "Aineq", "bineq", "Aeq", "beq", "lb", "ub", "x0", "options")


def quadprog(nargout, H, f, A, b, Aeq, beq, lb, ub, x0, options):
    import _matlab as m
    import _matlab_optim as o
    from _matlab_data import _md, _out
    err, Char = m._err, m.Char

    def absent(v):
        return v is None or (not m._istext(v) and m._isnumlike(v) and m._numel(v) == 0)

    if type(H) is m.Struct:
        if m._numel(H) != 1 or any(v is not None for v in (f, A, b, Aeq, beq, lb, ub, x0, options)):
            raise err("quadprog: a problem structure must be the only input argument.")
        given = H.a[0]
        if "H" not in given or "f" not in given:
            raise err("quadprog: the problem structure must have the fields H and f.")
        if "solver" in given and not (m._istext(given["solver"]) and m._text(given["solver"]) == "quadprog"):
            raise err("quadprog: the problem structure's solver must be 'quadprog'.")
        H, f, A, b, Aeq, beq, lb, ub, x0, options = (given.get(k) for k in _FIELDS)
    elif f is None:
        raise err("quadprog: the input must be a problem structure or at least H and f.")

    d = o._options(options, "quadprog")
    display = o._display(d)
    algorithm = m._text(d["Algorithm"]) if m._istext(d["Algorithm"]) else ""
    if algorithm not in _ALGORITHMS:
        raise err("quadprog: Algorithm must be 'interior-point-convex', 'trust-region-reflective' or 'active-set'.")
    contol, opttol, maxiter = o._num(d, "ConstraintTolerance"), o._num(d, "OptimalityTolerance"), o._num(d, "MaxIterations")
    if not (contol >= 0 and opttol >= 0 and maxiter >= 0):
        raise err("quadprog: the tolerances and MaxIterations must be nonnegative.")
    product = None if absent(d["HessianMultiplyFcn"]) else d["HessianMultiplyFcn"]
    if product is not None and algorithm != "trust-region-reflective":
        raise err("quadprog: HessianMultiplyFcn is an option of the Algorithm 'trust-region-reflective'.")

    names = ("H", "f", "A", "b", "Aeq", "beq", "lb", "ub", "x0")
    values = (H, f, A, b, Aeq, beq, lb, ub, x0)
    wrong = [k for k, v in zip(names, values) if v is not None and not (k == "H" and product is not None) and (m._istext(v) or not m._isnumlike(v) or (m.class_(v) != "double" and not absent(v)))]
    if wrong:
        raise err("quadprog: %s must be numeric, of class double." % " and ".join(wrong))

    def coordinates(v, name):
        """(rows, columns, values column by column, m, n) of a matrix, checked"""
        if type(v) is m.Sparse:
            shape, val = (v.m, v.n), v.pr
            row, col = np.asarray(v.ir), np.repeat(np.arange(v.n), np.diff(v.jc))
        else:
            M = _md(v)
            if M.ndim != 2:
                raise err("quadprog: %s must be a matrix." % name)
            shape, T = M.shape, np.ascontiguousarray(M.T)
            col, row = np.nonzero(T)
            val = T[col, row]
        val = numbers(val, name, False)
        return row, col, val, shape[0], shape[1]

    def numbers(val, name, inf):
        if np.iscomplexobj(val):
            if np.any(val.imag != 0):
                raise err("quadprog: %s must be real." % name)
            val = val.real
        if np.any(np.isnan(val)):
            raise err("quadprog: %s must not contain NaN." % name)
        if not inf and np.any(np.isinf(val)):
            raise err("quadprog: %s must not contain Inf." % name)
        return np.asarray(val, dtype=np.float64)

    def vector(v, name, inf=False):
        if type(v) is m.Sparse:
            row, col, val, k, n = coordinates(v, name)
            out = np.zeros(k * n)
            out[col * k + row] = val
            return out
        return numbers(_md(v).T.reshape(-1), name, inf)

    def starts(col, n):
        return np.concatenate([[0], np.cumsum(np.bincount(col, minlength=n))])

    # the objective
    q = None if absent(f) else vector(f, "f")
    if product is not None:
        if q is None and absent(x0):
            raise err("quadprog: with HessianMultiplyFcn f or x0 must say how many variables there are.")
        n = m._numel(x0) if q is None else q.size
        q, P = np.zeros(n) if q is None else q, None
    elif absent(H):
        if q is None:
            raise err("quadprog: H and f must not both be empty.")
        n, P = q.size, (np.zeros(0), np.zeros(q.size + 1, dtype=np.int64), np.zeros(0, dtype=np.int64))
    else:
        row, col, val, k, n = coordinates(H, "H")
        if k != n:
            raise err("quadprog: H must be a square matrix.")
        if q is None:
            q = np.zeros(n)
        if q.size != n:
            raise err("quadprog: f must have an element for each row of H (%d), not %d." % (n, q.size))
        P = _upper(row, col, val, n, starts)
        if P is None:
            m.warning_("Your Hessian is not symmetric. Resetting H=(H+H')/2.", "Sagebrush:quadprog:notSymmetric")
            P = _upper(row, col, val, n, starts, True)

    # the rows: A*x <= b, then Aeq*x = beq
    parts, sides = [], []
    for M, v, name, rhs in ((A, b, "A", "b"), (Aeq, beq, "Aeq", "beq")):
        if absent(M):
            if not absent(v):
                raise err("quadprog: %s is given without %s." % (rhs, name))
            parts.append((np.zeros(0, dtype=np.int64), np.zeros(0, dtype=np.int64), np.zeros(0)))
            sides.append(np.zeros(0))
            continue
        row, col, val, k, c = coordinates(M, name)
        if c != n:
            raise err("quadprog: %s must have a column for each variable (%d), not %d." % (name, n, c))
        s = np.zeros(0) if absent(v) else vector(v, rhs, name == "A")
        if s.size != k:
            raise err("quadprog: %s must have an element for each row of %s (%d), not %d." % (rhs, name, k, s.size))
        parts.append((row, col, val))
        sides.append(s)
    (r1, c1, v1), (r2, c2, v2) = parts
    bi, be = sides
    col = np.concatenate([c1, c2])
    order = np.argsort(col, kind="stable")
    rows = (np.concatenate([v1, v2])[order], starts(col, n), np.concatenate([r1, r2 + bi.size])[order])
    rl, ru = np.concatenate([np.full(bi.size, -np.inf), be]), np.concatenate([bi, be])

    lo, hi = (np.full(n, end) if absent(v) else o._fill_bound(vector(v, name, True), n, end, name)
              for v, end, name in ((lb, -np.inf, "lb"), (ub, np.inf, "ub")))
    if not absent(x0) and m._numel(x0) != n:
        raise err("quadprog: x0 must have as many elements as there are variables (%d)." % n)

    tol = min(max(min(contol, opttol), 1e-12), 1e-2)

    x = fval = None
    iterations, r, crossed = 0, None, bool(np.any(lo > hi))
    local, steps = algorithm == "trust-region-reflective", None
    if product is not None and bi.size + be.size:
        raise err("quadprog: with HessianMultiplyFcn only bounds are supported in Sagebrush, no A*x <= b and no Aeq*x = beq.")
    if crossed or np.any(bi == -np.inf) or np.any(lo == np.inf) or np.any(hi == -np.inf):
        flag, message = -2, _INFEASIBLE
        if crossed and not absent(x0):
            # (as the page says: inconsistent bounds give x0 back, and no fval)
            x = vector(x0, "x0")
    else:
        start = vector(x0, "x0") if local and not absent(x0) else None
        program, answer = _Program(P, q, rows, rl, ru, lo, hi, tol, contol, min(maxiter, 2.0**31)), None
        try:
            if local and not rl.size:
                # (an iteration of MATLAB's has up to n/2 products with H; this method counts the products alone)
                answer, convex = _quick.bounded(_quick._both(P) if product is None else _function(product, H, n), q, lo, hi, start, tol,
                                                max(1.0, min(maxiter * max(500, n), 1e15))) or (None, True)
            elif n + rl.size >= 1000 and (maxiter >= 200 or not o._user_set(options, "MaxIterations")):
                answer = _quick.quick(P, q, rows, rl, ru, lo, hi, start, tol, True)
            if answer is None:
                try:
                    r, sure, left = program.solve()
                except MemoryError:
                    # (no room for a factor of H: with bounds only products are enough)
                    answer, convex = (None if rl.size else _quick.bounded(_quick._both(P), q, lo, hi, None, tol)) or (None, False)
                    if not convex or answer.status > _quick.CONVERGED:
                        raise
        except ValueError as e:
            raise err("quadprog: %s." % e)
        if answer is None:
            iterations = program.iterations
            if r.status == OPTIMAL:
                flag, message = (1, _FOUND) if sure else (2, _POSSIBLE % left)
            else:
                flag, message = {INFEASIBLE: (-2, _INFEASIBLE), INFEASIBLE_WITHIN: (-2, _WITHIN), UNBOUNDED: (-3, _UNBOUNDED),
                                 NEARLY_UNBOUNDED: (-3, _UNBOUNDED), NOT_CONVEX: (-6, _NONCONVEX), ITERATIONS: (0, _LIMIT),
                                 NUMERICAL: (-8, _NO_ANSWER)}[r.status]
        else:
            r, iterations, steps, flag, message = answer, answer.iterations, answer.steps, 1, _FOUND
            if local and not rl.size:
                # (the statuses of quadprog_bound_constrained.py: optimal, converged, a point that meets the conditions, unbounded, nearly
                # so, the limit, stalled, a number that isn't finite)
                flag, message = ((1, _FOUND), (1, _FOUND), (3, _LOCAL), (-3, _UNBOUNDED), (-3, _FALLS), (0, _LIMIT), (3, _STALLED),
                                 (-8, _NO_ANSWER))[r.status]
                if flag == 1 and not convex:
                    flag, message = 3, _LOCAL
        if flag >= 0:
            x, fval = r.x, r.fun
        else:
            r = None
    o._say(display, message)
    column = lambda v: _out(np.asarray(v, dtype=np.float64).reshape((-1, 1)))
    xo = o._empty() if x is None else column(x)
    if nargout <= 1:
        return xo
    if r is None:
        first = violation = o._empty()
        multipliers = [o._empty()] * 4
    else:
        # (+ 0.0: no negative zeros)
        yi, ye = 0.0 - r.y[:bi.size], 0.0 - r.y[bi.size:]
        multipliers = [np.maximum(yi, 0.0), ye, np.maximum(r.z, 0.0), np.maximum(-r.z, 0.0)]
        violation, first = max(r.violation, 0.0), r.stationarity
        ax = _product(rows, x, rl.size)[0] if rl.size else np.zeros(0)
        for w, slack in ((multipliers[0], bi - ax[:bi.size]), (multipliers[2], x - lo), (multipliers[3], hi - x)):
            on = w > 0
            if np.any(on):
                first = max(first, float(np.max(np.abs(w[on] * slack[on]))))
        multipliers = [column(v + 0.0) for v in multipliers]
    output = o._struct([("message", Char(message.strip("\n"))), ("algorithm", Char(algorithm)), ("firstorderopt", first),
                        ("constrviolation", violation), ("iterations", float(iterations)),
                        ("linearsolver", o._empty() if local else Char("sparse" if type(H) is m.Sparse else "dense")),
                        ("cgiterations", o._empty() if steps is None or not local else float(steps))])
    out = [xo, o._empty() if fval is None else fval, float(flag), output,
           o._struct(list(zip(("ineqlin", "eqlin", "lower", "upper"), multipliers)))]
    return out[:nargout]


def _function(product, info, n):
    """HessianMultiplyFcn as a function of a vector: W = product(Hinfo, Y), where Hinfo is quadprog's first argument"""
    import _matlab as m
    from _matlab_data import _md, _out

    def h(v):
        w = m._call(product, [info, _out(v.reshape(-1, 1))], 1)
        if m._istext(w) or not m._isnumlike(w) or tuple(m._dims(w)) != (n, 1):
            raise m._err("quadprog: HessianMultiplyFcn must return a matrix of the size of its second argument.")
        w = _md(w)
        if w.dtype.kind == "c":
            raise m._err("quadprog: HessianMultiplyFcn returned a complex value.")
        return np.array(w, dtype=np.float64).reshape(-1)
    h.diagonal = None
    return h


def _upper(row, col, val, n, starts, forced=False):
    """the upper triangle of (H + H')/2 by columns, or None if H is not symmetric but for rounding"""
    low = row > col
    i, j = np.where(low, col, row), np.where(low, row, col)
    key = j * n + i
    order = np.argsort(key, kind="stable")
    key, off = key[order], (i != j)[order]
    v = val[order]
    first = np.ones(key.size, dtype=bool)
    first[1:] = key[1:] != key[:-1]
    at = np.cumsum(first) - 1
    k = int(at[-1]) + 1 if key.size else 0
    # (two entries at most at one place)
    mean = np.bincount(at, weights=np.where(off, 0.5 * v, v), minlength=k)
    if not forced and k:
        apart = np.bincount(at, weights=np.where(off, np.where(low[order], -v, v), 0.0), minlength=k)
        if np.any(np.abs(apart) > 8 * 2.220446049250313e-16 * np.max(np.abs(val))):
            return None
    key = key[first]
    return mean, starts(key // n, n), key % n
