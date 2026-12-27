"""Quadratic programs over the kernel of engine/algo-quadprog-active-set: `solve`, for any front end, and MATLAB's quadprog.

quadprog's arguments, exit flags, output and multipliers are those of its documentation page.  The method is an active-set
method with a proof of what is claimed (engine/algo-quadprog-active-set/SPEC.md), whatever algorithm the options name.
"""

import numpy as np
import _algos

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


def _way_down(H, problem):
    """A direction in which the convex objective falls for ever: H d = 0 to rounding, g'd < 0 by more than rounding errors, and d keeps every
    side of A and of the bounds.  None if there is none; False if that couldn't be told.

    It is the solution of a linear program: the coordinates z of d in the eigenvectors of H whose eigenvalue is 0 but for rounding, |z| <= 1."""
    g, A, cl, cu, l, u = problem
    n = len(g)
    d = np.diag(H).clip(0.0, None)
    unit = 1 / np.sqrt(np.where(d > 0, d, 1.0))
    w, V = np.linalg.eigh(H * unit * unit[:, None])
    level = 4 * (n + 10) * _EPS
    N = unit[:, None] * V[:, w <= level * max(w[-1], 0.0)]
    N = N / np.max(np.abs(N), axis=0, initial=0.0)
    if not N.shape[1] or not g.any():
        return None
    low, high = np.concatenate([cl, l]) > -np.inf, np.concatenate([cu, u]) < np.inf
    sides = low | high
    R = np.vstack([A, np.eye(n)])[sides]
    # (a side counts as kept if it is but for the rounding errors of its terms)
    slack = level * np.sum(np.abs(R) @ np.abs(N), axis=1)
    k = N.shape[1]
    s = solve(np.zeros((k, k)), N.T @ g, R @ N, np.where(low[sides], -slack, -np.inf), np.where(high[sides], slack, np.inf),
              np.full(k, -1.0), np.ones(k))
    if s.verdict > KKT_POINT:
        return False
    # (a direction reaches |z| = 1: a shorter one is of the sides' rounding errors)
    d = N @ s.x
    return d if np.max(np.abs(s.x)) > 0.5 and _slope(g, d) > 1e-10 else None


def minimize(H, g, A, cl, cu, l, u, x0=None, max_iter=None, local=False):
    """`solve` for data that are rounded themselves, as nearly all are.  Unless local, an H that has a negative eigenvalue where the equations
    leave x free gives NOT_CONVEX; one that is semidefinite there up to rounding counts as convex.

    The solver answers for the doubles given, and beside a singular H = C'*C these are often unbounded by their last bits: g has a
    slope of 1e-16 of its terms along a direction in which H has no curvature.  So a convex problem is called unbounded only with a
    direction in which the objective falls by more than rounding errors (`_way_down`; `proof` is that direction).  Else it has a minimum, and x comes from the
    problem with the diagonal of H larger by some eps, solved again around the last x until that changes nothing: it is the answer (`rounded` is then
    True) if it is one for the problem given, after a change of g by rounding errors.  If it isn't, the verdict is UNRESOLVED."""
    A = _doubles(A).reshape((-1, len(g)))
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
    if not convex:
        return s
    if s.verdict in (GLOBAL, NEAR_GLOBAL):
        # (for the doubles given there is a minimum: is it so far out only because of the last bits of a curvature that is 0?)
        turn = float(np.abs(s.x) @ np.abs(H) @ np.abs(s.x))
        if not (turn > 0 and float(s.x @ H @ s.x) <= 4 * (len(g) + 10) * _EPS * turn and _slope(g, s.x) > 1e-10):
            return s
        way = _way_down(H, problem)
        if way is None or way is False:
            return s
        s.verdict, s.proof, s.mark = UNBOUNDED, way, 0.0
        return s
    if s.verdict not in (UNBOUNDED, UNRESOLVED):
        return s
    d = np.diag(H).clip(0.0, None)
    level = 2 * (d.size + 10) * _EPS
    more = level * d
    unit = 1 / np.sqrt(np.where(d > 0, d, 1.0))
    way = _way_down(H, problem)
    if way is not None and way is not False:
        if s.verdict == UNRESOLVED and solve(H + np.diag(more), 0 * g, *problem[1:], x0, max_iter).verdict <= KKT_POINT:
            s.verdict = UNBOUNDED  # (there is a point within the constraints)
        if s.verdict == UNBOUNDED and not (len(s.proof) and _slope(g, s.proof) > 1e-10):
            s.proof, s.mark = way, 0.0
        return s
    x, nit, solved = np.zeros(d.size), s.nit, False
    for _ in range(4):
        t = solve(H + np.diag(more), g - more * x, *problem[1:], x0, max_iter)
        nit += t.nit
        if t.verdict > KKT_POINT:
            break
        # (x solves the problem whose g is off by this much)
        off, x = more * np.abs(t.x - x), t.x
        size = np.abs(g) + (np.abs(H) @ np.abs(x) if way is None else 0.0)
        solved = bool(np.max(unit * off) <= 32 * level * np.max(unit * size))
        if np.max(unit * off) <= level * np.max(unit * np.abs(g)):
            break
    if not solved:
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
_INFEASIBLE_TEXT = "\nNo feasible solution found.\n\nquadprog stopped because no point satisfies the constraints.\n\n"
_CROSSED = ("\nNo feasible solution found.\n\nquadprog stopped because a lower bound exceeds the corresponding upper bound.\n\n")
_LIMIT = "\nSolver stopped prematurely.\n\nquadprog stopped because it exceeded the iteration limit,\noptions.MaxIterations = %.15g.\n\n"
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
        raise _m._err("Too many input arguments.", "MATLAB:TooManyInputs")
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
            _m.warning_("Your Hessian is not symmetric. Resetting H=(H+H')/2.", "optim:quadprog:HessianNotSym")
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
    lo = _vector(lb, n, "lb", needs, True, -np.inf)
    hi = _vector(ub, n, "ub", needs, True, np.inf)
    start = _vector(x0, n, "x0", needs) if _given(x0) else None
    # (as its page says: the default algorithm takes no start)
    used = None if algorithm == "interior-point-convex" else start

    m = bi.size + be.size
    if _o._user_set(options, "MaxIterations"):
        limit = _o._num(d, "MaxIterations")
        if not limit >= 0:
            raise _m._err("Invalid value for OPTIONS parameter MaxIterations.")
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
        try:
            s = minimize(H, f, np.vstack([Ai, Ae]), np.concatenate([np.full(bi.size, -np.inf), be]), np.concatenate([bi, be]), lo, hi,
                         used, limit, algorithm == "trust-region-reflective")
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
