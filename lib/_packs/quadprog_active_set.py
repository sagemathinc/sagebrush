"""Quadratic programs over the kernel of engine/algo-quadprog-active-set: `solve`, for any front end, and MATLAB's quadprog.

quadprog's arguments, exit flags, output and multipliers are those of its documentation page.  The method is an active-set
method with a proof of what is claimed (engine/algo-quadprog-active-set/SPEC.md), whatever algorithm the options name; larger problems
that quadprog_quick.py has a special method for go there first.
"""

import numpy as np
import _algos

from _packs import quadprog_quick as _quick

GLOBAL, NEAR_GLOBAL, STRICT_LOCAL, KKT_POINT, UNBOUNDED, INFEASIBLE, ITERATION_LIMIT, UNRESOLVED, NOT_CONVEX = range(9)
_EPS = 2.220446049250313e-16
_INFO = ("verdict", "fun", "nit", "convexity", "strict", "rows", "bounds", "stationarity", "positive", "negative", "zero", "mark",
         "curved")
_ERRORS = ("the data must be finite, and the bounds not NaN", "H must be symmetric", "a lower bound is above its upper bound",
           "a lower bound is Inf or an upper bound is -Inf",
           "the numbers of the problem are too large or too small, or too different in size, for double precision")


class Solution:
    """What the kernel gives back: x, y (rows) and z (variables) with Hx + g = A'y + z, positive at lower bounds and negative at
    upper ones, and by name the numbers of _INFO; proof: a ray, or the multipliers that show that no point is feasible (`mark`: the ray
    is exact, or the point of an iteration limit feasible); working: the constraints that hold with equality (a variable, or n + a row)
    and their sides; rounded: H was taken for semidefinite, which it is up to rounding"""

    def __init__(self, results):
        self.x, self.y, self.z, info, self.proof, constraints, sides = results
        for name, value in zip(_INFO, info.tolist()):
            setattr(self, name, value)
        self.verdict, self.nit, self.convexity = int(self.verdict), int(self.nit), int(self.convexity)
        self.working = constraints, sides
        self.rounded = self.verdict == NEAR_GLOBAL


def _doubles(v):
    return np.ascontiguousarray(v, dtype=np.float64)


def solve(H, g, A, cl, cu, l, u, x0=None, max_iter=None, convex=False):
    """Minimize 1/2 x'Hx + g'x over cl <= Ax <= cu, l <= x <= u, for a symmetric H of any inertia.  convex: only if H isn't proved to have a
    negative eigenvalue, else the verdict is NOT_CONVEX.  A ValueError says what is wrong with the data."""
    A = _doubles(A)
    m, n = A.shape
    limit = -1 if max_iter is None else max_iter
    start = None if x0 is None else _doubles(x0)
    r = _algos.call("quadprog", "active_set", [_doubles(H), _doubles(g), A, *map(_doubles, (cl, cu, l, u)), start],
                    [n, m, limit, int(convex)])
    if isinstance(r, int):
        raise ValueError(_ERRORS[-10 - r])
    return Solution(r)


def _positive_there(H, Aeq, fixed):
    """whether H is positive semidefinite, but for rounding, on the directions that keep Aeq*x and the fixed variables"""
    free = ~fixed
    H, Aeq = H[free][:, free], Aeq[:, free]
    if Aeq.size:
        size = np.max(np.abs(Aeq), axis=1)
        Aeq = Aeq[size > 0] / size[size > 0][:, None]
    if Aeq.size:
        _, s, V = np.linalg.svd(Aeq, full_matrices=True)
        Z = V[int(np.sum(s > max(Aeq.shape) * _EPS * s[0])):].T
        H = Z.T @ H @ Z
    if not H.size:
        return True
    w = np.linalg.eigvalsh((H + H.T) / 2)
    return bool(w[0] >= -8 * H.shape[0] * _EPS * np.max(np.abs(w)))


def _slope(g, d):
    """by how much g'd falls, relative to its terms"""
    return -float(g @ d) / max(float(np.abs(g) @ np.abs(d)), 1e-300)


def _units(H):
    """the units of the variables in which the diagonal of a semidefinite H is 1 (1 for a variable without curvature)"""
    d = H.reshape(-1)[::len(H) + 1]
    return 1 / np.sqrt(np.where(d > 0, d, 1.0))


def _flat(H, level, size=0.0):
    """The directions in which a semidefinite H has no curvature but for rounding: a basis N, and a bound for the error of each entry.  None if H
    isn't semidefinite.  size: that of the terms H was summed from, if they were larger than H.

    An H known to `level` has its null space known to level / gap, where gap is the smallest eigenvalue that isn't 0.  So an entry of N that is 0
    comes out as some 1e-17, and only this bound says that it can be 0: its own size doesn't.  A row of zeros in H is a variable with an exact
    direction."""
    n, curved = len(H), np.any(H != 0, axis=1)
    whole = bool(curved.all())
    c, free = np.flatnonzero(curved), np.flatnonzero(~curved)
    w, V = np.linalg.eigh(H if whole else H[c][:, c]) if c.size else (np.zeros(0), np.zeros((0, 0)))
    size = max(float(w[-1]), size) if c.size else 1.0
    if c.size and w[0] < -level * size:
        return None
    # (w ascends)
    k = int(np.sum(w <= level * size))
    blur = min(level * size / float(w[k]), 1.0) if k < c.size else level
    if whole:
        return V[:, :k].copy(), np.full((n, k), blur)
    N, error = np.zeros((n, k + free.size)), np.zeros((n, k + free.size))
    N[c, :k] = V[:, :k]
    N[free, np.arange(k, k + free.size)] = 1.0
    error[c, :k] = blur
    return N, error


def _way_down(H, problem):
    """A direction d in which the objective, convex within the constraints, falls for ever: no curvature, g'd < 0, and d keeps every side of A
    and of the bounds.  None if there is none; False if rounding errors hide which of the two it is.

    With N a basis of the directions without curvature, d = N z for the z that solves the linear program: minimize c'z, c = N'g, where N z keeps the
    sides, |z| <= 1.  If it is 0 the multipliers y of the sides are the proof that no direction falls: c = (R N)'y (Farkas' lemma).  What c'z and y are
    worth is what the errors of N and of the data can make of them: a number is never compared with itself.  These are bounds, far above the errors that
    occur: a fall near them is neither."""
    g, A, cl, cu, l, u = problem
    n = len(g)
    level = 4 * (n + 10) * _EPS
    low, high = np.concatenate([cl, l]), np.concatenate([cu, u])
    unit, sides = _units(H), np.flatnonzero((low > -np.inf) | (high < np.inf))
    G = H * unit * unit[:, None]
    flat = _flat(G, level)
    if flat is not None:
        g, A = g * unit, A * unit
        size = np.abs(g)
        N, error = flat
    else:
        # (semidefinite only where the equations and the fixed variables leave x free: Z.  The slope of the objective along d is that at any point p there)
        unit, G = np.ones(n), H
        for _ in range(8):
            top = np.sqrt(np.max(np.abs(G), axis=1))
            unit = unit / np.where(top > 0, top, 1.0)
            G = H * unit * unit[:, None]
        g, A = g * unit, A * unit
        E, e = np.vstack([A, np.diag(unit)])[low == high], low[low == high]
        length = np.max(np.abs(E), axis=1, initial=0.0)
        E, e = E[length > 0] / length[length > 0][:, None], e[length > 0] / length[length > 0]
        if not len(E):
            return False
        U, t, V = np.linalg.svd(E, full_matrices=True)
        rank = int(np.sum(t > max(E.shape) * _EPS * t[0]))
        Z, p = V[rank:].T, V[:rank].T @ ((U[:, :rank].T @ e) / t[:rank])
        g, size = g + G @ p, np.abs(g) + np.abs(G) @ np.abs(p)
        K, off = Z.T @ G @ Z, level * t[0] / t[rank - 1]
        flat = _flat((K + K.T) / 2, off, float(np.max(np.abs(G)))) if K.size else (np.zeros((0, 0)), np.zeros((0, 0)))
        if flat is None:
            return False
        N, error = Z @ flat[0], np.abs(Z) @ flat[1] + off
        sides = sides[low[sides] < high[sides]]
    k = N.shape[1]
    if not k or not size.any():
        return None
    low, high = low[sides] > -np.inf, high[sides] < np.inf
    rows = lambda A, v: np.concatenate([A @ v, (unit * v.T).T])[sides]
    error = error + level * np.abs(N)
    c, off, M, loose = N.T @ g, size @ error, rows(A, N), rows(np.abs(A), error)
    c[np.abs(c) <= off / 16] = 0.0
    M[np.abs(M) <= loose] = 0.0
    loose, most = np.sum(loose, axis=1), 1e-8 * float(np.max(size @ np.abs(N)))
    if not c.any():
        return None if np.sum(off) <= most else False
    # (sides that meet in one line can miss it by their errors: then no direction is left, by large multipliers, and it is looked for within the errors)
    for slack in (0.0 * loose, loose):
        s = solve(np.zeros((k, k)), c, M, np.where(low, -slack, -np.inf), np.where(high, slack, np.inf), np.full(k, -1.0), np.ones(k))
        if s.verdict > KKT_POINT and s.verdict != UNRESOLVED:
            continue
        z, y = np.abs(s.x), np.abs(s.y)
        rounding = 32 * (k + 10) * _EPS * (np.abs(M) @ z)
        noise = float(off @ z + y @ (loose + rounding)) + 32 * (k + 10) * _EPS * float(np.abs(c) @ z)
        fall = -float(c @ s.x) - float(y @ slack)
        if fall > 2 * noise:
            # (what is claimed is seen of d itself)
            d = N @ s.x
            blur = error @ z
            d[np.abs(d) <= blur] = 0.0
            side, bend, keep = rows(A, d), G @ d if N is flat[0] else Z.T @ (G @ d), 4 * loose + rounding
            if (g @ d < -(size @ blur) and np.all(side[high] <= keep[high]) and np.all(side[low] >= -keep[low])
                    and np.max(np.abs(bend), initial=0.0) <= 8 * level * np.max(np.abs(G) @ np.abs(d)) + np.max(np.abs(G) @ blur)):
                return unit * d
        elif s.verdict != UNRESOLVED and fall <= noise / 16 and noise <= most:
            return None
    return False


def _nearest(H, problem):
    """the answer to: which point within the constraints is nearest to 0, in the units of the variables?"""
    return solve(np.diag(_units(H) ** -2.0), 0 * problem[0], *problem[1:])


def _falls(H, problem, s):
    """`_way_down`, but False for a g below the rounding errors of Hx wherever x can be: -H*w for a w with H*w = 0 comes out as some 1e-18"""
    way, unit = _way_down(H, problem), _units(H)
    if way is None or way is False or np.any(np.diag(H) < 0) or np.any((np.diag(H) == 0) & np.any(H != 0, axis=1)):
        return way
    level, slope = 4 * (len(unit) + 10) * _EPS, np.max(unit * np.abs(problem[0]))
    if slope <= level * np.max(unit * (np.abs(H) @ np.abs(s.x))):
        t = _nearest(H, problem)
        if t.verdict <= KKT_POINT and slope <= level * np.max(unit * (np.abs(H) @ np.abs(t.x))):
            return False
    return way


def _curved(H, unit):
    """whether H has a curvature beyond rounding errors in every direction"""
    n = len(H)
    try:
        np.linalg.cholesky(H * unit * unit[:, None] - 8 * (n + 10) * n * _EPS * np.eye(n))
    except np.linalg.LinAlgError:
        return False
    return True


def _hides(H, g, A, l, u, s):
    """whether the minimum s leaves room for a way down.  Along a d without curvature that keeps the sides g'd >= (g + Hx - A'y - z)'d, as y and z have the
    right signs: so a slope of g is hidden only by what is left of that gradient and by the rounding errors of H times x.  1000 of them for each term
    count as nothing beside g; for more, x has to be far beyond g, and H without curvature somewhere."""
    unit = _units(H)
    enough = 1000 * len(g) * _EPS * float((unit * np.abs(g)).max())
    # (first with bounds that cost less: the kernel's residual, and |h_ij| <= sqrt(h_ii h_jj) if H is semidefinite)
    if s.convexity != 3 and s.stationarity * float(unit.max()) + _EPS * float(np.abs(s.x) @ (1 / unit)) <= enough / 4:
        return False
    if (l > -np.inf).all() and (u < np.inf).all():
        return False  # (a box holds no direction at all)
    if s.convexity == 0 and _curved(H, unit):
        return False
    left = np.abs(g + H @ s.x - A.T @ s.y - s.z)
    blur = _EPS * (np.abs(H) @ np.abs(s.x))
    return float((unit * np.maximum(left, blur)).max()) > enough and (s.convexity == 0 or not _curved(H, unit))


def _reach(H, problem, x):
    """how many times farther out x is than the data ask for, the sides and the gradient at 0, in the units of the variables"""
    g, A, cl, cu, l, u = problem
    unit = _units(H)
    ends = np.abs(np.stack([np.concatenate([cl, l]), np.concatenate([cu, u])]))
    ends = np.max(np.where(ends < np.inf, ends, 0.0), axis=0) / np.maximum(np.append(np.max(np.abs(A) * unit, axis=1, initial=0.0), unit), 1e-300)
    return float(np.max(np.abs(x) / unit)) / max(float(np.max(ends)), float(np.max(unit * np.abs(g))), 1e-300)


def minimize(H, g, A, cl, cu, l, u, x0=None, max_iter=None, local=False):
    """`solve` for data that are rounded themselves, as nearly all are.  Unless local, an H that has a negative eigenvalue where the equations
    leave x free gives NOT_CONVEX; one that is semidefinite there up to rounding counts as convex.

    The solver answers for the doubles given, and beside a singular H = C'*C their last bits decide: g has a slope of 1e-16 of its terms along a direction
    in which H has no curvature, or H a curvature of 1e-16 where the problem falls for ever.  So a convex problem is called unbounded only with a direction in
    which the objective falls by more than rounding errors (`_way_down`; `proof` is that direction), and a minimum counts only if there is none, or if the
    conditions of Karush, Kuhn and Tucker at x leave no room for one.  Without one, x comes from the problem with the diagonal of H larger by some eps, solved again
    around the last x until that changes nothing: it is the answer (`rounded` is then True) if it is one for the problem given, after a change of g by rounding
    errors, and no farther out than the data can tell.  If it isn't, the verdict is UNRESOLVED."""
    H, A = _doubles(H), _doubles(A).reshape((-1, len(g)))
    problem = [_doubles(v) for v in (g, A, cl, cu, l, u)]
    g, A, cl, cu, l, u = problem
    s = solve(H, *problem, x0, max_iter, not local)
    convex = s.convexity != 3
    if s.verdict == NOT_CONVEX or (not convex and s.verdict in (UNBOUNDED, UNRESOLVED)):
        convex = _positive_there(H, A[cl == cu], l == u)
        if s.verdict == NOT_CONVEX:
            if not convex:
                return s
            s = solve(H, *problem, x0, max_iter)
            if s.verdict in (STRICT_LOCAL, KKT_POINT):
                s.verdict = GLOBAL
    if not convex or s.verdict not in (GLOBAL, NEAR_GLOBAL, UNBOUNDED, UNRESOLVED):
        return s
    found, reach = s.verdict in (GLOBAL, NEAR_GLOBAL), 0.0
    if found:
        if not (g.any() and s.x.any() and _hides(H, g, A, l, u, s)):
            return s
        reach = _reach(H, problem, s.x)
    way = _falls(H, problem, s)
    if way is not None and way is not False:
        if s.verdict == UNRESOLVED and _nearest(H, problem).verdict > KKT_POINT:
            return s  # (no point within the constraints was found)
        if s.verdict != UNBOUNDED or not (len(s.proof) and _slope(g, s.proof) > 1e-10):
            s.proof, s.mark = way, 0.0
        s.verdict = UNBOUNDED
        return s
    if found and way is None and reach <= 1e3:
        return s
    d, unit = np.diag(H).clip(0.0, None), _units(H)
    level = 2 * (d.size + 10) * _EPS
    more = level * d
    x, nit, solved = np.zeros(d.size), s.nit, False
    for _ in range(4):
        again = solve(H + np.diag(more), g - more * x, *problem[1:], x0, max_iter)
        nit += again.nit
        if again.verdict > KKT_POINT:
            break
        t = again
        # (x solves the problem whose g is off by this much)
        off, x = more * np.abs(t.x - x), t.x
        size = np.abs(g) + (np.abs(H) @ np.abs(x) if way is None else 0.0)
        solved = bool(np.max(unit * off) <= (1 if way is False else 32) * level * np.max(unit * size))
        if np.max(unit * off) <= level * np.max(unit * np.abs(g)):
            break
    # (farther out than that the rounding errors of Hx are as large as the data, and nothing is known of the objective)
    limit = 1e-3 / (2 * level)
    if not solved or _reach(H, problem, t.x) > limit:
        if not found or way is False or reach > limit:
            s.verdict = UNRESOLVED
        return s
    t.verdict, t.rounded = GLOBAL, True
    t.fun = float(t.x @ (0.5 * (H @ t.x) + g))
    t.stationarity += float(np.max(off))
    t.nit = nit
    return t


# ------------------------------------------------------------------ MATLAB's quadprog

_ALGORITHMS = ("interior-point-convex", "trust-region-reflective", "active-set")
_SOLVED = ("\nMinimum found that satisfies the constraints.\n\nOptimization completed because the objective function is "
           "non-decreasing in \nfeasible directions, to within the value of the optimality tolerance,\nand constraints are "
           "satisfied to within the value of the constraint tolerance.\n\n<stopping criteria details>\n")
_LOCAL = ("\nLocal minimum found that satisfies the constraints.\n\nThe problem is not convex: another point may have a smaller "
          "objective.\n\n")
_STATIONARY = ("\nLocal minimum possible. Constraints satisfied.\n\nThe problem is not convex: x satisfies the first-order "
               "conditions, and no direction of\nnegative curvature was found, but x was not shown to be a local minimum.\n\n")
_NOT_CONVEX_TEXT = ("\nThe problem is non-convex.\n\nquadprog stopped because H is not positive semidefinite on the null space of "
                    "Aeq.\nThe 'trust-region-reflective' algorithm finds a local minimum.\n\n")
_UNBOUNDED_TEXT = "\nThe problem is unbounded.\n\nquadprog stopped because the objective decreases forever along a feasible direction.\n\n"
_INFEASIBLE_TEXT = "\nNo feasible solution found.\n\nThe constraints contradict each other: no point satisfies them all.\n\n"
_CROSSED = ("\nNo feasible solution found.\n\nA lower bound exceeds its upper bound.\n\n")
_LIMIT = "\nNot finished.\n\nquadprog has taken all %.15g iterations it was allowed (options.MaxIterations).\n\n"
_UNRESOLVED_TEXT = ("\nNo solution found.\n\nquadprog stopped because rounding errors hide the answer: no point it reached passes the "
                    "final checks.\nRows that are nearly parallel, or numbers of very different size, are the usual reasons.\n\n")
_ROUNDED = ("H is positive semidefinite only up to rounding errors, and was taken for semidefinite: other points can have the same "
            "objective up to rounding.")
_ROUNDED_RAY = "The direction was found up to rounding errors only: with data this close to a bounded problem there can be a minimum far out."


def _given(v):
    """whether an argument is there: not [] and not left out"""
    import _matlab as _m
    return v is not None and (_m._istext(v) or not _m._isnumlike(v) or _m._numel(v) != 0)


def _real(v, what, inf=False):
    """an argument as a real array in MATLAB's axis order"""
    import _matlab as _m
    from _matlab_data import _md
    if _m._istext(v) or not _m._isnumlike(v):
        raise _m._err("quadprog: %s must be numeric." % what)
    M = _md(v)
    if M.ndim > 2:
        raise _m._err("quadprog: %s must be a matrix." % what)
    if np.iscomplexobj(M):
        if np.any(M.imag != 0):
            raise _m._err("quadprog: %s must be real." % what)
        M = M.real
    M = M.astype(np.float64)
    if np.any(np.isnan(M)):
        raise _m._err("quadprog: %s must not contain NaN." % what)
    if not inf and np.any(np.isinf(M)):
        raise _m._err("quadprog: %s must not contain Inf." % what)
    return M


def _vector(v, size, what, needs, inf=False, default=None):
    import _matlab as _m
    if not _given(v):
        if default is None and size:
            raise _m._err("quadprog: %s is empty, but %s." % (what, needs))
        return np.full(size, default or 0.0)
    r = _real(v, what, inf).T.reshape(-1)
    if r.size != size:
        raise _m._err("quadprog: %s has %d element%s, but %s." % (what, r.size, "" if r.size == 1 else "s", needs))
    return r


def _variables(n):
    return "the problem has %d variable%s" % (n, "" if n == 1 else "s")


def _rows(M, r, n, names, inf):
    """a block of constraints: the matrix, and its right side"""
    import _matlab as _m
    if not _given(M):
        if _given(r):
            raise _m._err("quadprog: %s is given without %s." % (names[1], names[0]))
        return np.zeros((0, n)), np.zeros(0)
    M = _real(M, names[0])
    if M.shape[1] != n:
        raise _m._err("quadprog: %s has %d column%s, but %s." % (names[0], M.shape[1], "" if M.shape[1] == 1 else "s", _variables(n)))
    return M, _vector(r, M.shape[0], names[1], "%s has %d row%s" % (names[0], M.shape[0], "" if M.shape[0] == 1 else "s"), inf)


def _unpack(problem):
    """quadprog(problem)'s fields as the arguments"""
    import _matlab as _m
    d = problem.a[0]
    solver = d.get("solver")
    if solver is not None and _m._text(solver) != "quadprog":
        raise _m._err("quadprog: the problem structure's solver is '%s', not 'quadprog'." % _m._text(solver))
    return [d.get(k) for k in ("H", "f", "Aineq", "bineq", "Aeq", "beq", "lb", "ub", "x0", "options")]


def quadprog(nargout, *args):
    import _matlab as _m
    import _matlab_optim as _o
    if len(args) == 1 and type(args[0]) is _m.Struct and _m._numel(args[0]) == 1:
        args = _unpack(args[0])
    if len(args) > 10:
        raise _m._err("Too many input arguments.")
    H, f, A, b, Aeq, beq, lb, ub, x0, options = list(args) + [None] * (10 - len(args))
    d = _o._options(options, "quadprog")
    display = _o._display(d)
    algorithm = _m._text(d["Algorithm"]) if _m._istext(d["Algorithm"]) else ""
    if algorithm not in _ALGORITHMS:
        raise _m._err("quadprog: the Algorithm option must be 'interior-point-convex', 'trust-region-reflective' or 'active-set'.")

    if _given(H):
        H = _real(H, "H")
        n = H.shape[0]
        if H.shape[1] != n:
            raise _m._err("quadprog: H must be a square matrix.")
        if np.max(np.sum(np.abs(H - H.T), axis=1)) > _EPS:
            _m.warning_("Your Hessian is not symmetric. Resetting H=(H+H')/2.", "Sagebrush:quadprog:notSymmetric")
        H = H / 2 + H.T / 2 if np.any(H != H.T) else H
    elif _given(f):
        n = _m._numel(f)
        H = np.zeros((n, n))
    else:
        raise _m._err("quadprog: H and f must not both be empty.")
    f = _vector(f, n, "f", "H has %d row%s" % (n, "" if n == 1 else "s"), default=0.0)
    Ai, bi = _rows(A, b, n, ("A", "b"), True)
    Ae, be = _rows(Aeq, beq, n, ("Aeq", "beq"), False)
    needs = _variables(n)
    lo, hi = (_o._fill_bound(_real(v, what, True).T.reshape(-1), n, end, what) if _given(v) else np.full(n, end)
              for v, what, end in ((lb, "lb", -np.inf), (ub, "ub", np.inf)))
    start = _vector(x0, n, "x0", needs) if _given(x0) else None
    # (as its page says: the default algorithm takes no start)
    used = None if algorithm == "interior-point-convex" else start

    m = bi.size + be.size
    if _o._user_set(options, "MaxIterations"):
        limit = _o._num(d, "MaxIterations")
        if not limit >= 0:
            raise _m._err("quadprog: MaxIterations must be a nonnegative number.")
    else:
        # (an active-set method takes more and cheaper steps than MATLAB's 200 are meant for; a problem that isn't convex can have
        # about n^2/4 saddle points on its way)
        limit = 50.0 * (n + m) + 1000 + n * n

    s = None
    if np.any(lo > hi):
        text = _CROSSED
    elif np.any(bi == -np.inf) or np.any(lo == np.inf) or np.any(hi == -np.inf):
        text = _INFEASIBLE_TEXT
    else:
        problem = np.vstack([Ai, Ae]), np.concatenate([np.full(bi.size, -np.inf), be]), np.concatenate([bi, be]), lo, hi
        try:
            if n + m >= _quick.FEW and not _o._user_set(options, "MaxIterations"):
                s = _quick.quick(H, f, *problem, used, min(1e-8, _o._num(d, "OptimalityTolerance")))
            if s is not None:
                s.verdict, s.rounded, s.rows, s.bounds, s.nit = GLOBAL, False, s.violation, 0.0, s.iterations
            else:
                s = minimize(H, f, *problem, used, limit, algorithm == "trust-region-reflective")
        except ValueError as e:
            raise _m._err("quadprog: %s." % e) from None
    note = ""
    if s is None:
        flag = -2.0
    elif s.verdict in (GLOBAL, NEAR_GLOBAL):
        flag, text = 1.0, _SOLVED
        note = _ROUNDED if s.rounded else ""
    elif s.verdict == STRICT_LOCAL:
        flag, text = 1.0, _LOCAL
    elif s.verdict == KKT_POINT:
        flag, text = 3.0, _STATIONARY
    elif s.verdict == UNBOUNDED:
        flag, text = -3.0, _UNBOUNDED_TEXT
        note = "" if s.mark else _ROUNDED_RAY
    elif s.verdict == INFEASIBLE:
        flag, text = -2.0, _INFEASIBLE_TEXT
    elif s.verdict == ITERATION_LIMIT:
        flag, text = 0.0, _LIMIT % limit
    elif s.verdict == NOT_CONVEX:
        flag, text = -6.0, _NOT_CONVEX_TEXT
    else:
        flag, text = -8.0, _UNRESOLVED_TEXT
    _o._say(display, text)
    if flag < 0:
        # (inconsistent bounds: x is x0, as the page says)
        x = _column(start) if text is _CROSSED and start is not None else _o._empty()
        if nargout <= 1:
            return x
        fval, violation, first = _o._empty(), _o._empty(), _o._empty()
        lam = [_o._empty()] * 4
    else:
        x = _column(s.x)
        if nargout <= 1:
            return x
        fval, violation, first = s.fun, max(s.rows, s.bounds), s.stationarity if flag else _o._empty()
        y, z = 0.0 - s.y, s.z
        # (lower and upper are never negative, and one of the two is 0)
        lam = [_column(v) for v in (y[:bi.size], y[bi.size:], np.maximum(z, 0.0), np.maximum(-z, 0.0) + 0.0)]
        if not flag:
            lam = [_o._empty()] * 4
    message = text.strip("\n") + ("\n\n" + note if note else "")
    out = [x, fval, flag,
           _o._struct([("message", _m.Char(message)), ("algorithm", _m.Char(algorithm)), ("firstorderopt", first),
                       ("constrviolation", violation), ("iterations", float(s.nit if s else 0)),
                       ("linearsolver", _m.Char("dense")), ("cgiterations", _o._empty())]),
           _o._struct(list(zip(("ineqlin", "eqlin", "lower", "upper"), lam)))]
    return out[:nargout]


def _column(v):
    from _matlab_data import _out
    return _out(v.reshape((-1, 1)))
