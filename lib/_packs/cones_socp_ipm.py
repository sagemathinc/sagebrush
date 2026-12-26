"""MATLAB's coneprog for Sagebrush, over the kernels of engine/algo-cones-socp-ipm.

The arguments, exit flags, options and the fields and signs of output and lambda are those of MATLAB's reference pages of
coneprog and secondordercone (R2026b).  The iterates are the pack's own (an interior point method on the self-dual embedding).

What the kernel calls infeasible or unbounded holds up to a tolerance, and does not exclude a solution of norm 1e8 or
more, which small numbers can lead to (x1 >= 1, x2 >= 2*x1, ... x28 >= 2*x27).  So coneprog says it only of a certificate that
holds to 1e-12 too, and unbounded only of a problem that has a feasible point.
"""

import numpy as np
import _algos

import _matlab as _m
from _matlab import Char, _err, _isnumlike, _istext, _text
from _matlab_optim import _display, _empty, _num, _options, _say, _struct

OPTIMAL, INFEASIBLE, UNBOUNDED, NEARLY_OPTIMAL, STALLED = 0, 1, 2, 3, 6
_FINE = 1e-12  # (the least tolerance the kernel takes)


def solve(c, G, h, dims, A, b, maxiter, tol, good_enough):
    """Minimize c'x with G x + s = h, A x = b, where s >= 0 but for its last sum(dims) numbers: those are cones (t, u) with
    t >= ||u||, of these dimensions.  G and A are (rows, columns, values), each position once.  Gives x, s, y, z (empty where a
    certificate has none) and the list [status, 1 if maxiter ended it, iterations, c'x, -h'z - b'y]; the statuses are above, and
    1 and 2 more than NEARLY_OPTIMAL for the certificates to the tolerance good_enough."""
    n = c.size
    dims = np.asarray(dims, dtype=np.uint32)

    def columns(M):
        rows, cols, values = M
        order = np.argsort(cols, kind="stable")
        starts = np.concatenate([[0], np.cumsum(np.bincount(cols, minlength=n))])
        return starts.astype(np.uint32), rows[order].astype(np.uint32), np.ascontiguousarray(values[order])

    arrays = (c, *columns(G), h, *columns(A), b, dims)
    in_cones = int(dims.sum())
    plan = _call("socp_plan", arrays, (in_cones,))
    x, s, y, z, numbers = _call("socp", arrays + (plan[0],), (in_cones, maxiter, tol, good_enough, *plan[1].tolist()))
    return x, s, y, z, numbers.tolist()


def _call(kernel, arrays, numbers):
    got = _algos.call("cones", kernel, arrays, numbers)
    if type(got) is int:
        if got == -10:
            raise MemoryError("coneprog: the factorization of this problem has more numbers than one array can hold")
        raise _err("coneprog: " + ("the numbers of the problem must be finite." if got == -11 else "the kernel refused the problem."))
    return got


# ------------------------------------------------------------------ the arguments

def _isempty(v):
    return v is None or not _istext(v) and _isnumlike(v) and _m._numel(v) == 0


def _entries(v, what, inf=False):
    """(number of rows, of columns, and the rows, columns and values of the nonzeros) of a full or sparse matrix"""
    if _istext(v) or not _isnumlike(v):
        raise _err("coneprog: %s must be numeric." % what)
    if type(v) is _m.Sparse:
        m, n, rows, values = v.m, v.n, np.asarray(v.ir), v.pr
        cols = np.repeat(np.arange(n), np.diff(np.asarray(v.jc)[:n + 1]))
    else:
        if len(_m._dims(v)) > 2:
            raise _err("coneprog: %s must be a matrix." % what)
        M = _m._farr(v)  # (its first axis is the columns)
        n, m = M.shape
        cols, rows = np.nonzero(M)
        values = M[cols, rows]
    if values.dtype.kind == "c":
        if np.any(values.imag != 0):
            raise _err("coneprog: %s must be real." % what)
        values = values.real
    if np.any(np.isnan(values)):
        raise _err("coneprog: %s must not contain NaN." % what)
    if not inf and np.any(np.isinf(values)):
        raise _err("coneprog: %s must not contain Inf." % what)
    return m, n, rows, cols, values.astype(np.float64)


def _vector(v, what, inf=False):
    m, n, rows, cols, values = _entries(v, what, inf)
    out = np.zeros(m * n)
    out[cols * m + rows] = values
    return out


def _rows(M, r, n, what, right):
    """the rows of a linear constraint: (rows, columns, values) and the right side"""
    if _isempty(M):
        if not _isempty(r):
            raise _err("coneprog: %s is empty but %s is not." % (what, right))
        none = np.zeros(0, dtype=np.int64)
        return (none, none, np.zeros(0)), np.zeros(0)
    m, k, rows, cols, values = _entries(M, what)
    if k != n:
        raise _err("The number of columns in %s must be the same as the number of elements of f." % what)
    r = np.zeros(0) if _isempty(r) else _vector(r, right, inf=right == "b")
    if r.size != m:
        raise _err("The number of rows in %s must be the same as the number of elements of %s." % (what, right))
    return (rows, cols, values), r


def _bounds(v, n, which, fill):
    out = np.full(n, fill)
    if _isempty(v):
        return out
    b = _vector(v, "lb" if which == "lower" else "ub", inf=True)
    tag = "Lb" if which == "lower" else "Ub"
    if b.size < n:
        _m.warning_("Length of %s bounds is < length(x); filling in missing %s bounds with %s." % (which, which, "-Inf" if fill < 0 else "+Inf"),
                    "optimlib:checkbounds:Pad%sWith%sInf" % (tag, "Minus" if fill < 0 else ""))
    elif b.size > n:
        _m.warning_("Length of %s bounds is > length(x); ignoring extra bounds." % which, "optimlib:checkbounds:IgnoringExtra%ss" % tag)
    out[:min(n, b.size)] = b[:n]
    return out


def _cones(v, n):
    """the cones of socConstraints, an array of them or a cell array (of arrays): their A, b, d and gamma"""
    if _isempty(v):
        return []
    if type(v) is _m.Cell:
        return [k for e in v.a for k in _cones(e, n)]
    held = [v] if type(v) is _m.Obj else v.a if type(v) is _m.ObjArr else None
    if held is None or v.cls.name != "optim.coneprog.SecondOrderConeConstraint":
        raise _err("coneprog: the second-order cone constraints must be made by secondordercone.")
    out = []
    for i, k in enumerate(held):
        A, b, d, gamma = (k.props[p] for p in ("A", "b", "d", "gamma"))
        m, columns, rows, cols, values = _entries(A, "A of a cone")
        b, d, gamma = _vector(b, "b of a cone"), _vector(d, "d of a cone"), _vector(gamma, "gamma of a cone")
        # (an element of the array that was never assigned has no A, b, d and gamma; and they can be set one by one)
        if columns != n or d.size != n:
            raise _err("coneprog: A and d of a second-order cone constraint must have as many columns and elements as f has elements "
                       "(%d); constraint %d does not." % (n, i + 1))
        if b.size != m or gamma.size != 1:
            raise _err("coneprog: constraint %d needs a b with as many elements as its A has rows, and a scalar gamma." % (i + 1))
        out.append((m, rows, cols, values, b, d, gamma[0]))
    return out


def _from_problem(p):
    if type(p) is not _m.Struct or len(p.a) != 1:
        raise _err("coneprog: the problem must be a scalar structure (put a cell array of cones in braces: "
                   "struct('socConstraints', {{soc1 soc2}}, ...)).")
    p = p.a[0]
    if "f" not in p:
        raise _err("coneprog: the problem structure needs the field f.")
    if "solver" in p and not (_istext(p["solver"]) and _text(p["solver"]) == "coneprog"):
        raise _err("coneprog: the problem structure's field solver must be 'coneprog'.")
    return [p.get(k) for k in ("f", "socConstraints", "Aineq", "bineq", "Aeq", "beq", "lb", "ub", "options")]


# ------------------------------------------------------------------ coneprog

_SOLVERS = ("auto", "augmented", "normal", "normal-dense", "prodchol", "schur")
_MESSAGES = {
    1: "Optimal solution found.",
    0: "Solver stopped prematurely.\n\nconeprog stopped because it exceeded the iteration limit.",
    -2: "No feasible solution found.\n\nconeprog stopped because no point satisfies the constraints.",
    -3: "Problem is unbounded.",
    -7: "coneprog stopped because no further progress could be made: x does not satisfy the tolerances.",
    -10: "coneprog stopped because the problem is numerically unstable: neither a solution nor a proof that there is none was found.",
}


def _times(M, x, m):
    rows, cols, values = M
    return np.bincount(rows, values * x[cols], minlength=m) if rows.size else np.zeros(m)


def coneprog(nargout, args):
    if len(args) == 1 and type(args[0]) is _m.Struct:
        args = _from_problem(args[0])
    elif len(args) < 2:
        raise _err("Not enough input arguments.", "MATLAB:minrhs")
    elif len(args) > 9:
        raise _err("Too many input arguments.", "MATLAB:TooManyInputs")
    f, soc, Ai, bi, Ae, be, lb, ub, options = list(args) + [None] * (9 - len(args))
    f = _vector(f, "f")
    n = f.size
    Ai, bi = _rows(Ai, bi, n, "A", "b")
    Ae, be = _rows(Ae, be, n, "Aeq", "beq")
    lo, hi = _bounds(lb, n, "lower", -np.inf), _bounds(ub, n, "upper", np.inf)
    cones = _cones(soc, n)
    d = _options(options, "coneprog")
    display, maxiter = _display(d), _num(d, "MaxIterations")
    if not (maxiter >= 0 and maxiter == np.floor(maxiter)):
        raise _err("coneprog: MaxIterations must be a nonnegative integer.")
    if not (_istext(d["LinearSolver"]) and _text(d["LinearSolver"]) in _SOLVERS):
        raise _err("coneprog: LinearSolver must be one of %s." % ", ".join("'%s'" % s for s in _SOLVERS))
    if _num(d, "MaxTime") != np.inf:
        raise _err("coneprog: a finite MaxTime is not supported in Sagebrush (MaxIterations is).")
    feasible, optimal = _num(d, "ConstraintTolerance"), _num(d, "OptimalityTolerance")
    if not (feasible >= 0 and optimal >= 0):
        raise _err("coneprog: the tolerances must be nonnegative.")

    if np.any(bi == -np.inf) or np.any(lo > hi) or np.any(lo == np.inf) or np.any(hi == -np.inf):
        flag, x, it, y, z, dual = -2, None, 0, None, None, None
    else:
        P = _Problem(f, cones, Ai, bi, Ae, be, lo, hi)
        flag, x, it, y, z, dual = _decide(P, int(min(maxiter, 2 ** 31)), feasible, min(feasible, optimal))
    message = _MESSAGES[flag]
    _say(display, "\n" + message + "\n\n")
    if x is None:
        out = [_empty(), _empty(), float(flag)]
        measured = [_empty()] * 3
        lam = [_empty()] * 5
        names = [_empty()] * 2
    else:
        value = float(f @ x)
        out = [_column(x), value, float(flag)]
        measured = [P.violation(x), P.dual_violation(y, z), abs(value - dual)]
        lam = [_column(v) for v in P.multipliers(y, z)]
        names = [Char("interior-point"), Char("augmented")]
    out.append(_struct([("iterations", float(it)), ("primalfeasibility", measured[0]), ("dualfeasibility", measured[1]),
                        ("dualitygap", measured[2]), ("algorithm", names[0]), ("linearsolver", names[1]), ("message", Char(message))]))
    out.append(_struct(list(zip(("lower", "upper", "ineqlin", "eqlin", "soc"), lam))))
    return out[0] if nargout <= 1 else out[:nargout]


def _column(v):
    return _m._finish(np.asarray(v, dtype=np.float64).reshape((1, -1)), "double")


class _Problem:
    """the problem as the kernel takes it: the half-lines are A x <= b (without the rows whose b is Inf) and the finite bounds; a variable
    whose bounds are equal is an equation, since no point is strictly between them"""

    def __init__(self, f, cones, Ai, bi, Ae, be, lo, hi):
        n = f.size
        self.f, self.cones, self.Ai, self.bi, self.Ae, self.be, self.lo, self.hi = f, cones, Ai, bi, Ae, be, lo, hi
        self.kept = np.flatnonzero(bi != np.inf)
        self.fixed = np.flatnonzero(lo == hi)
        self.below = np.flatnonzero((lo != hi) & (lo > -np.inf))
        self.above = np.flatnonzero((lo != hi) & (hi < np.inf))
        place = np.full(bi.size, -1)
        place[self.kept] = np.arange(self.kept.size)
        rows, cols, values = Ai
        use = place[rows] >= 0 if rows.size else np.zeros(0, dtype=bool)
        parts = [(place[rows[use]], cols[use], values[use])]
        right = [bi[self.kept]]
        at = self.kept.size
        for which, sign, bound in ((self.below, -1.0, lo), (self.above, 1.0, hi)):
            parts.append((at + np.arange(which.size), which, np.full(which.size, sign)))
            right.append(sign * bound[which])
            at += which.size
        # (norm(A x - b) <= d'x - gamma: s = (d'x - gamma, A x - b) is in the cone)
        self.heads = []
        for m, rows, cols, values, b, d, gamma in cones:
            on = np.flatnonzero(d)
            parts.append((np.full(on.size, at), on, -d[on]))
            parts.append((at + 1 + rows, cols, -values))
            right += [[-gamma], -b]
            self.heads.append(at)
            at += m + 1
        self.G = tuple(np.concatenate([p[i] for p in parts]) for i in range(3))
        self.h = np.concatenate(right).astype(np.float64)
        k = self.fixed.size
        self.A = tuple(np.concatenate([a, b]) for a, b in zip(Ae, (be.size + np.arange(k), self.fixed, np.ones(k))))
        self.b = np.concatenate([be, lo[self.fixed]])

    def solve(self, f, maxiter, tol, good_enough):
        return solve(f, self.G, self.h, [c[0] + 1 for c in self.cones], self.A, self.b, maxiter, tol, good_enough)

    def violation(self, x):
        """by how much x is outside the constraint it violates most"""
        off = [0.0]
        for v in (_times(self.Ai, x, self.bi.size) - self.bi, np.abs(_times(self.Ae, x, self.be.size) - self.be), self.lo - x, x - self.hi):
            if v.size:
                off.append(float(np.max(v)))
        for m, rows, cols, values, b, d, gamma in self.cones:
            off.append(float(np.linalg.norm(_times((rows, cols, values), x, m) - b) - (d @ x - gamma)))
        return max(off)

    def dual_violation(self, y, z):
        n = self.f.size
        turned = lambda M: (M[1], M[0], M[2])
        r = self.f + _times(turned(self.G), z, n) + _times(turned(self.A), y, n)
        return float(np.max(np.abs(r))) if n else 0.0

    def multipliers(self, y, z):
        """lower, upper, ineqlin, eqlin, soc: f + A'*ineqlin + Aeq'*eqlin - lower + upper + the sum of soc(i) times the gradient of
        norm(A x - b) - d'x + gamma is 0"""
        n, k = self.f.size, self.kept.size
        lower, upper, ineq = np.zeros(n), np.zeros(n), np.zeros(self.bi.size)
        ineq[self.kept] = z[:k]
        lower[self.below] = z[k:k + self.below.size]
        k += self.below.size
        upper[self.above] = z[k:k + self.above.size]
        rest = y[self.be.size:]
        lower[self.fixed], upper[self.fixed] = np.maximum(-rest, 0.0), np.maximum(rest, 0.0)
        return lower, upper, ineq, y[:self.be.size], z[np.asarray(self.heads, dtype=np.int64)]


def _decide(P, maxiter, feasible, asked):
    """(exit flag, x or None, iterations, y, z, the dual's value)"""
    # (more exact than what was asked for where that costs an iteration or two; `asked` is what decides)
    good = min(max(asked, _FINE), 0.1)
    tol = min(good, 1e-10)
    x, _, y, z, (status, limit, it, _, dual) = P.solve(P.f, maxiter, tol, good)
    spent = it
    if status in (OPTIMAL, NEARLY_OPTIMAL) and P.violation(x) <= feasible:
        return 1, x, int(spent), y, z, dual
    if status == STALLED:
        return (0 if limit else -7), x, int(spent), y, z, dual
    # A certificate, or a point that is as good as asked for only against large right sides: again, as exact as can be.
    first = (x, y, z, dual) if x.size == P.f.size and z.size == P.h.size else None
    x, _, y, z, (status, limit, it, _, dual) = P.solve(P.f, maxiter, _FINE, max(_FINE, min(good, 1e-10)))
    spent += it
    if status in (OPTIMAL, NEARLY_OPTIMAL):
        return 1, x, int(spent), y, z, dual
    if status == INFEASIBLE:
        return -2, None, int(spent), None, None, None
    if status == UNBOUNDED:
        # (the objective falls without end from a feasible point, if there is one)
        *_, (status, limit, it, _, _) = P.solve(np.zeros(P.f.size), maxiter, _FINE, tol)
        spent += it
        if status in (OPTIMAL, NEARLY_OPTIMAL, INFEASIBLE):
            return (-2 if status == INFEASIBLE else -3), None, int(spent), None, None, None
    if first is not None:
        return -7, first[0], int(spent), *first[1:]
    return (0 if limit else -10), None, int(spent), None, None, None
