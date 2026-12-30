"""Minimization under constraints, over the kernel of engine/algo-nonlinear-sqp-filter: scipy.optimize's SLSQP and MATLAB's fmincon.

The kernel is a filter SQP method with a trust region, not Kraft's SLSQP: the arguments, checks, messages, printing and results of
`slsqp` and `new_constraint_to_old` are those of SciPy 1.18.1's scipy/optimize/_slsqp_py.py and _constraints.py (BSD 3-Clause, see
NOTICE.md), the iterates and their number are not.  An answer is called a success only if the first-order conditions
hold at it, and no function is called outside the bounds.
"""

import numpy as np
import _algos

_CONVERGED, _INFEASIBLE, _ITERATIONS, _UNBOUNDED, _STALLED, _NO_F, _NO_G, _NO_C, _NO_J, _NO_H = range(10)


class Answer:
    """what the kernel returned: x, y (>= 0 at cl, <= 0 at cu), z (the same for xl and xu), c, and its numbers"""

    def __init__(self, got):
        self.x, self.y, self.z, self.c, numbers = got
        (self.fun, status, self.stationarity, self.violation, self.complementarity, iterations, _, _) = numbers.tolist()
        self.status, self.iterations = int(status), int(iterations)

    def holds(self, stationarity, violation, complementarity):
        """do the first-order conditions hold this well?  (not with a number that is NaN)"""
        return (self.stationarity <= stationarity and self.violation <= violation
                and self.complementarity <= complementarity)


def _filled(v, n):
    return np.ascontiguousarray(np.asarray(v, dtype=np.float64).reshape(n))


def minimize(f, g, c, J, H, cl, cu, xl, xu, x0, tols, maxiter):
    """f(x) at its least subject to cl <= c(x) <= cu, xl <= x <= xu from x0 (finite), by functions of one row; H([x, s, y]) is
    the Hessian of s f - y'c, or None"""
    m, n = len(cl), len(xl)
    sides = np.count_nonzero(np.isfinite(cl)) + np.count_nonzero(np.isfinite(cu))

    def one(of, size):
        return lambda X: _filled(of(X.reshape(-1)), size)

    # (the rows of MINIMIZE in engine/algos-nonlinear/src/sqp_filter.rs)
    got = _algos.call("nonlinear", "sqp-filter", tuple(np.ascontiguousarray(v, dtype=np.float64) for v in (cl, cu, xl, xu, x0)),
                      (H is not None, *tols, maxiter, np.nan, sides),
                      (one(f, 1), one(g, n), one(c, m), one(J, m * n), one(H, n * n)))
    if type(got) is int:
        raise ValueError("constrained minimization: " + _ERRORS.get(got, "the kernel refused the problem"))
    return Answer(got)


_ERRORS = {-10: "the bounds and the start must have the same number of variables, at least one",
           -11: "the start must be finite, and no bound NaN",
           -12: "a lower bound is above its upper bound",
           -13: "a lower bound is inf, or an upper bound -inf",
           -14: "a tolerance is out of range"}


class _Halt(Exception):
    """the caller's callback asked to stop"""


class _Limit(Exception):
    """a step beyond the most steps"""


class _Noise(Exception):
    """steps that change no more than the rounding of the values"""


class Search:
    """The way from x (finite, n >= 1, within its bounds) to a minimum: `x`, `fun` and `grad` are those of the last point the method went
    to, `steps` how many there were, `status` the kernel's, `y` and `z` its multipliers; `success`: the first-order conditions hold as well as
    `opt` (for the derivatives) and `con` (for the constraints) ask.

    Functions: f, its gradient, the constraints, their derivatives; the derivatives are asked for only at points that the
    method goes to.  `finer` (or None): makes derivatives by differences more exact, once.  `seen(self)` is called after each step."""

    def __init__(self, f, gradient, values, normals, x, finer=None):
        self.f, self.gradient, self.values, self.normals, self.finer = f, gradient, values, normals, finer
        self.x, self.fun, self.grad, self.steps = x.copy(), f(x), gradient(x), 0
        self.success, self.status, self.answer, self.single = False, _STALLED, None, False

    def _arrived(self, x):
        if np.array_equal(x, self.x):
            return
        if self.steps >= self.most:
            raise _Limit
        x, fx = x.copy(), self.f(x)
        self.x, self.fun, self.grad, self.steps = x, fx, self.gradient(x), self.steps + 1
        self.seen(self)
        if self.single:
            cl, cu, _, _ = self.limits
            c = self.values(x)
            v = float(np.max(np.concatenate([cl - c, c - cu]), initial=0.0))
            f0, v0 = self.lowest
            if v < 0.5 * v0 and v0 > 1e-6 or v <= max(v0, 1e-6) and fx < f0 - 2.0 ** -21 * abs(f0):
                self.lowest, self.idle = (fx, v), 0
            else:
                self.idle += 1
                if self.idle >= 20:
                    raise _Noise

    def _g(self, x):
        self._arrived(x)
        return self.grad

    def _J(self, x):
        self._arrived(x)
        return self.normals(x)

    def _kernel(self, tols, iterations):
        self.answer = minimize(self.f, self._g, self.values, self._J, None, *self.limits, self.x, tols, iterations)
        self.y, self.z = self.answer.y, self.answer.z
        return self.answer

    def run(self, cl, cu, xl, xu, opt, con, most, seen, exact, single=False):
        # The kernel is asked for more than opt and con, as its steps get short fast near a solution.  But differences are inexact, and
        # so is any f: a search that ends for want of accuracy is a success if the conditions hold as well as they ask.
        # `single`: the functions have only the digits of single precision.  A central difference with the step
        # 2^(-23/3) max(1, |x_j|) is then off by about 2^(-46/3) |f| / max(1, |x_j|), and no more is asked for than that allows
        # at the present point: when f got smaller on the way, the search goes on.  It ends after 20 steps without progress
        # beyond the rounding.
        self.limits, self.most, self.seen, self.single = (cl, cu, xl, xu), most, seen, single
        self.lowest, self.idle = (np.inf, np.inf), 0
        self.y, self.z = np.zeros(len(cl)), np.zeros(len(xl))

        def close(tol):
            return min(max(0.01 * tol, 1e-12), 1.0)

        def error():
            """of the gradient, at most, by the rounding of f; over 1 + its size, by which the kernel multiplies its tolerance"""
            if not single:
                return 0.0
            return 8 * 2.0 ** (-46 / 3) * abs(self.fun) / max(1.0, float(np.min(np.abs(self.x)))) / (1 + float(np.max(np.abs(self.grad))))

        def loose():
            return tuple(min(max(tol, least), 1.0) for tol, least in
                         ((opt, max(1e-6, error())), (con, 1e-6 if single else 1e-10), (opt, 1e-6 if single else 1e-10)))

        def least(again):
            return min(max(0.01 * opt, 0.1 * error(), 1e-10 if exact else 1e-9 if again else 1e-7), 1.0)
        try:
            for again in (False, True):
                while True:
                    stat = least(again)
                    # (the kernel counts steps it takes back too; each is half of the last, from one that is taken to the next)
                    r = self._kernel((stat, close(con), close(opt)), min(100 * most, 2 ** 53))
                    if not (r.status == _CONVERGED and least(again) < 0.5 * stat):
                        break
                self.status, self.success = r.status, r.status == _CONVERGED
                if r.status != _STALLED:
                    break
                size = 1 + float(np.max(np.abs(self.grad)))
                asked = loose()
                if r.holds(asked[0] * size, asked[1], asked[2] + (1e-6 if single else 1e-13) * abs(r.fun)):
                    self.success = True
                    break
                # once more from there, without what the method has learnt on the way
                if self.finer is not None:
                    self.finer, finer = None, self.finer
                    finer()
                    self.grad = self.gradient(self.x)
                elif self.steps == 0:
                    break
        except (_Limit, _Noise) as e:
            # (steps can go on where only the differences' errors are left: does the last point pass as it is?)
            self.status = _ITERATIONS if type(e) is _Limit else _STALLED
            self.most, self.single = self.steps, False
            try:
                self.success = self._kernel(loose(), 1).status == _CONVERGED
            except _Limit:
                pass


# --------------------------------------------------------------------------------------------- scipy.optimize

_EXIT_MODES = {-1: "Gradient evaluation required (g & a)",
               0: "Optimization terminated successfully",
               1: "Function evaluation required (f & c)",
               2: "More equality constraints than independent variables",
               4: "Inequality constraints incompatible",
               6: "Singular matrix C in LSQ subproblem",
               7: "Rank-deficient equality constraint subproblem HFTI",
               8: "Positive directional derivative for linesearch",
               9: "Iteration limit reached"}


def _dense(a):
    # (as float64 first: two entries at one place, 100 + 100, are -56 in int8)
    return a.astype(np.float64).toarray() if hasattr(a, "toarray") else a


def new_constraint_to_old(con, x0):
    """a NonlinearConstraint or LinearConstraint as SLSQP's dicts: the equations, the inequalities"""
    from warnings import warn
    from scipy.optimize import BFGS, NonlinearConstraint, OptimizeWarning
    if isinstance(con, NonlinearConstraint):
        if (con.finite_diff_jac_sparsity is not None or con.finite_diff_rel_step is not None
                or not isinstance(con.hess, BFGS) or np.any(con.keep_feasible)):
            warn("Constraint options `finite_diff_jac_sparsity`, `finite_diff_rel_step`, `keep_feasible`, and `hess`"
                 "are ignored by this method.", OptimizeWarning, stacklevel=4)
        fun = con.fun
        jac = con.jac if callable(con.jac) else None
    else:
        if np.any(con.keep_feasible):
            warn("Constraint option `keep_feasible` is ignored by this method.", OptimizeWarning, stacklevel=4)
        A = _dense(con.A)

        def fun(x):
            return np.dot(A, x)

        def jac(x):
            return A
    lb, ub, keep, f0 = _limits(con, fun, x0)
    held = keep & (lb != ub)
    if np.any(f0[held] < lb[held]) or np.any(f0[held] > ub[held]):
        raise ValueError("`x0` is infeasible with respect to some inequality constraint with `keep_feasible` set to True.")
    eq = lb == ub
    below, above = (lb != -np.inf) & ~eq, (ub != np.inf) & ~eq
    if np.any((lb == -np.inf) & (ub == np.inf)):
        warn("At least one constraint is unbounded above and below. Such constraints are ignored.", OptimizeWarning,
             stacklevel=4)

    def rows(x):
        return np.atleast_2d(_dense(jac(x)))

    old = []
    if np.any(eq):
        old.append({"type": "eq", "fun": lambda x: np.array(fun(x)).flatten()[eq] - lb[eq]})
        if jac is not None:
            old[-1]["jac"] = lambda x: rows(x)[eq, :]
    if np.any(below) or np.any(above):
        def f_ineq(x):
            y = np.array(fun(x)).flatten()
            return np.concatenate([y[below] - lb[below], -(y[above] - ub[above])])

        def j_ineq(x):
            dy = rows(x)
            return np.concatenate([dy[below], -dy[above]])
        old.append({"type": "ineq", "fun": f_ineq})
        if jac is not None:
            old[-1]["jac"] = j_ineq
    if len(old) > 1:
        warn("Equality and inequality constraints are specified in the same element of the constraint list. For efficient use "
             "with this method, equality and inequality constraints should be specified in separate elements of the "
             "constraint list. ", OptimizeWarning, stacklevel=4)
    return old


def _limits(con, fun, x0):
    """a constraint's limits and keep_feasible, one for each of its values, and the values at x0"""
    f0 = np.atleast_1d(np.asarray(fun(np.copy(x0)))).reshape(-1)
    return (*(np.broadcast_to(np.asarray(v, dtype=t), f0.shape)
              for v, t in ((con.lb, float), (con.ub, float), (con.keep_feasible, bool))), f0)


def at_fixed(constraints, x0):
    """the largest violation of the constraints at x0, where the bounds leave no choice"""
    worst = 0
    for i, con in enumerate(constraints):
        if isinstance(con, dict):
            kind, fun, args = _dict_constraint(i, con, 'Constraints must be a sequence of dictionaries.')
            v = np.atleast_1d(np.asarray(fun(np.copy(x0), *args), dtype=float)).reshape(-1)
            over = np.abs(v) if kind == "eq" else np.maximum(-v, 0)
        else:
            fun = con.fun if hasattr(con, "fun") else lambda x: _dense(con.A) @ x
            lb, ub, _, v = _limits(con, fun, x0)
            over = np.maximum(lb - v, 0) + np.maximum(v - ub, 0)
        # (a violation that is NaN counts, as NumPy's sum in SciPy lets it)
        if np.sum(over):
            worst = max(worst, np.nanmax(over)) if np.nanmax(over, initial=0) > 0 else worst or np.nan
    return worst


def _dict_constraint(i, con, not_dict='Constraints must be defined using a dictionary.'):
    try:
        kind = con["type"].lower()
    except KeyError as e:
        raise KeyError(f"Constraint {i} has no type defined.") from e
    except TypeError as e:
        raise TypeError(not_dict) from e
    except AttributeError as e:
        raise TypeError("Constraint's type must be a string.") from e
    if kind not in ("eq", "ineq"):
        raise ValueError(f"Unknown constraint type '{con['type']}'.")
    if "fun" not in con:
        raise ValueError(f"Constraint {i} has no function defined.")
    return kind, con["fun"], con.get("args", ())


def slsqp(func, x0, args=(), jac=None, bounds=None, constraints=(), maxiter=100, ftol=1.0E-6, iprint=1, disp=False,
          eps=1.4901161193847656e-08, callback=None, finite_diff_rel_step=None, workers=None, **unknown_options):
    from scipy.optimize import (OptimizeResult, approx_derivative, old_bound_to_new, _arr_to_scalar, _call_callback_maybe_halt,
                                _check_unknown_options, _prepare_scalar_function)
    _check_unknown_options(unknown_options)
    if not disp:
        iprint = 0
    # (float32 too becomes float64; SciPy 1.18's own code refuses it)
    x = np.atleast_1d(np.asarray(x0)).astype(np.float64).reshape(-1)
    n = x.size
    if bounds is None or len(bounds) == 0:
        box = xl, xu = np.full(n, -np.inf), np.full(n, np.inf)
    else:
        pairs = np.array([(_arr_to_scalar(lo), _arr_to_scalar(up)) for lo, up in bounds], float)
        # (None is NaN there: no bound)
        box = old_bound_to_new(bounds)
        if len(pairs) != n:
            raise IndexError("SLSQP Error: the length of bounds is not compatible with that of x0.")
        with np.errstate(invalid="ignore"):
            wrong = pairs[:, 0] > pairs[:, 1]
        if wrong.any():
            raise ValueError(f"SLSQP Error: lb > ub in bounds {', '.join(str(b) for b in wrong)}.")
        xl, xu = box
    x = np.clip(x, box[0], box[1])

    if isinstance(constraints, dict):
        constraints = (constraints,)
    cons = {"eq": [], "ineq": []}

    # derivatives by forward differences, until they turn out to be too coarse: then by central ones
    forward, central = not callable(jac) and jac not in ("3-point", "cs"), False

    def differences(own):
        def fun(x, *args):
            # (a copy: one that writes into its argument would move the point that the differences are taken at, as in SciPy)
            return own(np.copy(x), *args)

        def cjac(x, *args):
            if central:
                return approx_derivative(fun, x, method="3-point", args=args, bounds=box)
            if jac in ("2-point", "3-point", "cs"):
                return approx_derivative(fun, x, method=jac, args=args, rel_step=finite_diff_rel_step, bounds=box)
            return approx_derivative(fun, x, method="2-point", abs_step=eps, args=args, bounds=box)
        return cjac

    exact = not forward
    for i, con in enumerate(constraints):
        kind, fun, more = _dict_constraint(i, con)
        cjac = con.get("jac")
        if cjac is None and jac not in ("3-point", "cs"):
            exact, forward = False, True
            if np.ndim(fun(np.copy(x), *more)) > 1:
                raise RuntimeError("`fun` return value has more than 1 dimension.")
        cons[kind].append((fun, differences(fun) if cjac is None else cjac, more))
    sizes = [len(np.atleast_1d(fun(np.copy(x), *more))) for fun, _, more in cons["eq"] + cons["ineq"]]
    m, meq = sum(sizes), sum(sizes[:len(cons["eq"])])
    cons = list(zip(cons["eq"] + cons["ineq"], np.cumsum([0] + sizes).tolist(), sizes))
    cl, cu = np.zeros(m), np.full(m, np.inf)
    cu[:meq] = 0

    sf = _prepare_scalar_function(func, x, jac=jac, args=args, epsilon=eps, finite_diff_rel_step=finite_diff_rel_step,
                                  bounds=box, workers=workers)

    def values(x):
        d = np.zeros(m)
        for (fun, _, more), at, size in cons:
            d[at:at + size] = np.atleast_1d(fun(np.copy(x), *more)).ravel()
        return d

    def normals(x):
        C = np.zeros((m, n))
        for (_, cjac, more), at, size in cons:
            C[at:at + size, :] = np.atleast_2d(_dense(cjac(np.copy(x), *more)))
        return C

    if iprint >= 2:
        print(f"{'NIT':>5} {'FC':>5} {'OBJFUN':>16} {'GNORM':>16}")
    more = 0  # calls for central differences

    def gradient(x):
        nonlocal more, central
        # (a step that rounding in x changes by a hundredth and more, or swallows, as eps at 7e7: the gradient would be 0 there)
        if forward and np.any(np.abs(x) * 2.0 ** -52 > 0.01 * np.abs(eps)):
            central = True
        if central and not callable(jac):
            g, info = approx_derivative(sf._wrapped_fun, x, method="3-point", f0=sf.fun(x), bounds=box, full_output=True,
                                        workers=workers)
            more += info["nfev"]
        else:
            g = sf.grad(x)
        if np.shape(g) != (n,):
            raise ValueError(f"SLSQP Error: jac must return {n} numbers, not an array of shape {np.shape(g)}.")
        return g

    def finer():
        nonlocal central
        central = True

    def seen(at):
        if callback is not None and _call_callback_maybe_halt(callback, OptimizeResult(x=np.copy(at.x), fun=at.fun)):
            raise _Halt
        if iprint >= 2:
            print(f"{at.steps:5d} {sf.nfev + more:5d} {at.fun:16.6E} {np.linalg.norm(at.grad):16.6E}")

    acc = float(ftol) if ftol > 0 else 0.0
    way, mult, mode = Search(sf.fun, gradient, values, normals, x, finer if forward else None), np.zeros(m), 7
    if n == 0:
        d = values(x)
        mode = 0 if np.all(np.abs(d[:meq]) <= acc) and np.all(d[meq:] >= -acc) else 4
    elif np.all(np.isfinite(x)):
        try:
            way.run(cl, cu, xl, xu, acc, acc, max(0, int(maxiter)), seen, exact)
            mode = 0 if way.success else _MODES[way.status]
            if mode == 4 and meq > n:
                mode = 2
        except _Halt:
            mode = -1
        mult = way.y
    x, fx, gx, steps = way.x, way.fun, way.grad, way.steps
    if iprint >= 1:
        print(_EXIT_MODES[mode] + f"    (Exit mode {mode})")
        print("            Current function value:", fx)
        print("            Iterations:", steps)
        print("            Function evaluations:", sf.nfev + more)
        print("            Gradient evaluations:", sf.ngev)
    return OptimizeResult(x=x, fun=fx, jac=gx, nit=steps, nfev=sf.nfev + more, njev=sf.ngev, status=mode, message=_EXIT_MODES[mode],
                          success=mode == 0, multipliers=mult)


_MODES = {_CONVERGED: 0, _INFEASIBLE: 4, _ITERATIONS: 9, _UNBOUNDED: 7, _STALLED: 8, _NO_F: 7, _NO_G: 7, _NO_C: 6, _NO_J: 6}



# --------------------------------------------------------------------------------------------- MATLAB's fmincon

_FOUND = ("\nLocal minimum found that satisfies the constraints.\n\nOptimization completed because the objective function is "
          "non-decreasing in \nfeasible directions, to within the value of the optimality tolerance,\nand constraints are "
          "satisfied to within the value of the constraint tolerance.\n\n<stopping criteria details>\n")
_POSSIBLE = ("\nLocal minimum possible. Constraints satisfied.\n\nfmincon stopped because the size of the current step is less than"
             "\nthe value of the step size tolerance and constraints are \nsatisfied to within the value of the constraint "
             "tolerance.\n\n<stopping criteria details>\n")
_NO_POINT = ("\nConverged to an infeasible point.\n\nfmincon found no step that brings the constraints closer to being satisfied. "
             "There may be\na feasible point that can be reached from another start.\n\n")
_EARLY = "\nSolver stopped prematurely.\n\nfmincon used up the %s it was allowed.\n\n"
_NO_END = ("\nProblem appears unbounded.\n\nThe objective function falls below -1e20 at points that satisfy the constraints.\n\n")
_CROSSED = ("\nNo feasible point.\n\nA lower bound exceeds its upper bound, or a bound is infinite on the wrong side: x is x0, as it was "
            "given.\n\n")


def _last(fun):
    """fun, asked only once for the same x in a row"""
    at = got = None

    def call(x):
        nonlocal at, got
        if at is None or not np.array_equal(x, at):
            at, got = None, fun(x)
            at = x.copy()
        return got
    return call


def _differences(F, x, size, lo, hi, central, bits=52):
    """the derivatives of F (which gives `size` numbers, right to 2^-bits) at x, a column for each variable, never asking outside the bounds"""
    D = np.zeros((size, x.size))
    least = 2.0 ** (-bits / 3 if central else -bits / 2)
    for j in range(x.size):
        if lo[j] == hi[j]:
            continue  # (a fixed variable: nothing depends on it)
        h, ends = least * max(1.0, abs(x[j])), []
        up, down = min(x[j] + h, hi[j]), max(x[j] - h, lo[j])
        if not central:
            up, down = (up, x[j]) if up - x[j] >= x[j] - down else (x[j], down)
        elif min(up - x[j], x[j] - down) < 0.5 * h:
            # (at a bound: the parabola through x and two points on the other side)
            s = 1.0 if up - x[j] > x[j] - down else -1.0
            a, b = np.clip([x[j] + s * h, x[j] + 2 * s * h], lo[j], hi[j]).tolist()
            if a != x[j] and a != b:
                a, b, f0 = a - x[j], b - x[j], F(x)
                for t in (a, b):
                    y = x.copy()
                    y[j] += t
                    ends.append((F(y) - f0) / t)
                D[:, j] = (ends[0] * b - ends[1] * a) / (b - a)
                continue
        for t in (up, down):
            y = x.copy()
            y[j] = t
            ends.append(F(y))
        D[:, j] = (ends[0] - ends[1]) / (up - down)
    return D


def _second(L, dL, x, lo, hi, bits=52):
    """the matrix of the second derivatives of L near x, by differences of its gradient dL (or None) or of its values, right to 2^-bits"""
    n = x.size
    H, h = np.zeros((n, n)), np.minimum(2.0 ** (-bits / 3 if dL else -bits / 4) * np.maximum(1.0, np.abs(x)), (hi - lo) / 2)
    # (at a point so far inside the bounds that all the steps are too)
    x = np.clip(x, lo + h, hi - h)
    free = np.flatnonzero(h > 0).tolist()

    def at(*steps):
        y = x.copy()
        for j, t in steps:
            y[j] += t * h[j]
        return np.clip(y, lo, hi)
    for j in free:
        if dL:
            H[:, j] = (dL(at((j, 1))) - dL(at((j, -1)))) / (2 * h[j])
            continue
        for i in free[:free.index(j)]:
            H[i, j] = H[j, i] = (L(at((i, 1), (j, 1))) - L(at((i, 1), (j, -1))) - L(at((i, -1), (j, 1)))
                                 + L(at((i, -1), (j, -1)))) / (4 * h[i] * h[j])
        H[j, j] = (L(at((j, 1))) - 2 * L(x) + L(at((j, -1)))) / h[j] ** 2
    H = (H + H.T) / 2
    H[h == 0, :] = H[:, h == 0] = 0.0
    return H


def fmincon(nargout, fun, x0, A, b, Aeq, beq, lb, ub, nonlcon, options):
    """the body of fmincon_ in lib/_matlab_optim.py"""
    import _matlab as M
    import _matlab_optim as O

    def none(v):
        return v is None or (M._isnumlike(v) and not M._istext(v) and M._numel(v) == 0)

    if type(fun) is M.Struct:
        if M._numel(fun) != 1 or any(v is not None for v in (x0, A, b, Aeq, beq, lb, ub, nonlcon, options)):
            raise M._err("fmincon: a problem structure must be the only input argument.")
        given = fun.a[0]
        solver = given.get("solver")
        if solver is not None and not (M._istext(solver) and M._text(solver) == "fmincon"):
            raise M._err("fmincon: the problem structure's solver must be 'fmincon'.")
        if "objective" not in given or "x0" not in given:
            raise M._err("fmincon: the problem structure must have the fields objective and x0.")
        fun, x0, A, b, Aeq, beq, lb, ub, nonlcon, options = (given.get(k) for k in (
            "objective", "x0", "Aineq", "bineq", "Aeq", "beq", "lb", "ub", "nonlcon", "options"))
    f = O._fun(fun, "fmincon")
    x, shape = O._start(x0, "fmincon")
    n = x.size
    if n == 0:
        raise M._err("fmincon: X0 must not be empty.")
    if not np.all(np.isfinite(x)):
        raise M._err("fmincon: X0 must be finite.")

    def real(v, what):
        a = O._md(v) if M._isnumlike(v) and not M._istext(v) else None
        if a is None or np.iscomplexobj(a) or np.any(np.isnan(a)):
            raise M._err("fmincon: %s must be a real matrix without NaN." % what)
        return a.astype(np.float64)

    def linear(A, b, names):
        if none(A) and none(b):
            return np.zeros((0, n)), np.zeros(0)
        if none(A) or none(b):
            raise M._err("fmincon: %s and %s must be given together." % names)
        A, b = real(A, names[0]), real(b, names[1]).T.reshape(-1)
        if A.shape[1] != n:
            raise M._err("fmincon: %s must have %d column(s), one for each element of X0." % (names[0], n))
        if A.shape[0] != b.size:
            raise M._err("fmincon: the number of rows in %s must be the same as the number of elements of %s." % names)
        if not np.all(np.isfinite(A)):
            raise M._err("fmincon: %s must be finite." % names[0])
        return A, b

    (Ai, bi), (Ae, be) = linear(A, b, ("A", "B")), linear(Aeq, beq, ("Aeq", "Beq"))
    if not np.all(np.isfinite(be)) or np.any(bi == -np.inf):
        raise M._err("fmincon: Beq must be finite, and B must not be -Inf.")

    def bound(v, other, what):
        # (the elements column by column, as x has them)
        return np.full(n, other) if none(v) else O._fill_bound(real(v, what).T.reshape(-1), n, other, what)
    lo, hi = bound(lb, -np.inf, "lb"), bound(ub, np.inf, "ub")
    con = None if none(nonlcon) else O._fun(nonlcon, "fmincon")

    d = O._options(options, "fmincon")
    display, algorithm = O._display(d), M._text(d["Algorithm"]) if M._istext(d["Algorithm"]) else ""
    if algorithm not in ("interior-point", "sqp", "sqp-legacy", "active-set", "trust-region-reflective"):
        raise M._err("fmincon: Algorithm must be 'interior-point', 'sqp', 'sqp-legacy', 'active-set' or 'trust-region-reflective'.")
    opt, tol = O._num(d, "OptimalityTolerance"), O._num(d, "ConstraintTolerance")
    maxit, maxfev = O._num(d, "MaxIterations"), O._num(d, "MaxFunctionEvaluations", n)
    if algorithm != "interior-point":
        maxit = maxit if O._user_set(options, "MaxIterations") else 400.0
        maxfev = maxfev if O._user_set(options, "MaxFunctionEvaluations") else 100.0 * n
    if not (opt >= 0 and tol >= 0 and maxit >= 0 and maxfev >= 0):
        raise M._err("fmincon: the tolerances and limits in OPTIONS must be nonnegative numbers.")
    kind = M._text(d["FiniteDifferenceType"]) if M._istext(d["FiniteDifferenceType"]) else ""
    if kind not in ("forward", "central"):
        raise M._err("fmincon: FiniteDifferenceType must be 'forward' or 'central'.")
    own_g, own_J = O._flag(d, "SpecifyObjectiveGradient"), O._flag(d, "SpecifyConstraintGradient") or con is None
    central, count, sizes = kind == "central", O._Counter(), None

    def answer(x, fval, flag, message, output, lam=None, grad=None, hessian=None):
        O._say(display, message)
        if nargout <= 1:
            return O._shaped(x, shape)
        fields = [("iterations", 0.0), ("funcCount", float(count.n)), ("constrviolation", O._empty()), ("stepsize", O._empty()),
                  ("algorithm", M.Char(algorithm)), ("firstorderopt", O._empty()), ("cgiterations", O._empty()),
                  ("message", M.Char(message.strip("\n"))), ("bestfeasible", O._empty())]
        names = ("eqlin", "eqnonlin", "ineqlin", "lower", "upper", "ineqnonlin")
        out = [O._shaped(x, shape), fval, flag, O._struct([(k, output.get(k, v)) for k, v in fields]),
               O._struct([(k, O._out(lam[k].reshape((-1, 1))) if lam else O._empty()) for k in names]),
               O._empty() if grad is None else O._out(grad.reshape((-1, 1))),
               O._empty() if hessian is None else O._out(hessian() if nargout > 6 else np.zeros((0, 0)))]
        return out[:nargout]

    if np.any(lo > hi) or np.any(lo == np.inf) or np.any(hi == -np.inf):
        return answer(x, O._empty(), -2.0, _CROSSED, {})
    x = np.clip(x, lo, hi)

    def outputs(g, x, k):
        """the k outputs, two or more, of a function of the caller's; an anonymous function has as many as its expression gives"""
        r = M._call(g, [O._shaped(x, shape)], k)
        if not isinstance(r, (list, tuple)) or len(r) < k:
            raise M._err("Too many output arguments.")
        return r[:k]

    @_last
    def value(x):
        count.n += 1
        return O._scalar_obj(count.seen(M._call(f, [O._shaped(x, shape)], 1)), "fmincon")

    @_last
    def nonlinear(x):
        nonlocal sizes
        if con is None:
            sizes = (0, 0)
            return np.zeros(0)
        c = [np.zeros(0) if none(v) else O._flat(count.seen(v), "The constraint function")[0] for v in outputs(con, x, 2)]
        now = c[0].size, c[1].size
        if sizes is not None and now != sizes:
            raise M._err("fmincon: the constraint function must return as many values at every x.")
        sizes = now
        return np.concatenate(c)

    def matrix(v, rows, columns, what):
        a = np.zeros((rows, columns)) if none(v) and rows * columns == 0 else real_or_nan(v, what)
        if a.shape != (rows, columns):
            raise M._err("fmincon: %s must be %d-by-%d, a column for each constraint." % (what, rows, columns))
        return a

    def real_or_nan(v, what):
        a = O._md(v) if M._isnumlike(v) and not M._istext(v) else None
        if a is None or np.iscomplexobj(a):
            raise M._err("fmincon: %s must be real." % what)
        return a.astype(np.float64)

    def gradient(x):
        if own_g:
            g = O._flat(outputs(f, x, 2)[1], "The gradient of the objective function")[0]
            if g.size != n:
                raise M._err("fmincon: the gradient of the objective function must have %d element(s)." % n)
            return g
        return _differences(lambda y: np.array([value(y)]), x, 1, lo, hi, central, bits)[0]

    def jacobian(x):
        """of the nonlinear constraints"""
        if con is None:
            return np.zeros((0, n))
        if own_J:
            _, _, G, Geq = outputs(con, x, 4)
            return np.concatenate([matrix(G, n, sizes[0], "the gradient of the inequalities").T,
                                   matrix(Geq, n, sizes[1], "the gradient of the equations").T])
        nonlinear(x)
        return _differences(nonlinear, x, sum(sizes), lo, hi, central, bits)

    def values(x):
        return np.concatenate([Ai @ x, Ae @ x, nonlinear(x)])

    def normals(x):
        return np.concatenate([Ai, Ae, jacobian(x)])

    start = values(x)
    mi, me, (mc, mq) = bi.size, be.size, sizes
    cl = np.concatenate([np.full(mi, -np.inf), be, np.full(mc, -np.inf), np.zeros(mq)])
    cu = np.concatenate([bi, be, np.zeros(mc + mq)])
    if not np.all(np.isfinite(start)):
        raise M._err("fmincon: the constraints are not all finite at x0 (moved into its bounds).")
    if not np.isfinite(value(x)):
        raise M._err("fmincon: the objective function is not finite at x0 (moved into its bounds).")

    # (values in single precision: the steps for doubles vanish in its rounding, and forward differences would keep three digits)
    bits, central = (23, True) if count.eps > O._EPS else (52, central)

    def violation(c):
        # (NaN if one of them is: max of Python's numbers can pass over it)
        return float(np.max(np.concatenate([cl - c, c - cu]), initial=0.0))

    def finer():
        nonlocal central
        central = True

    last, step, best, enough = x, 0.0, None, False

    def note(at):
        nonlocal best
        v = violation(values(at.x))
        if v <= tol and (best is None or at.fun < best[1]):
            best = at.x, at.fun, v

    def seen(at):
        nonlocal last, step, enough
        step, last = float(np.linalg.norm(at.x - last)), at.x
        note(at)
        if count.n >= maxfev:
            enough = True
            raise _Halt

    exact = own_g and own_J
    way = Search(value, gradient, values, normals, x, None if exact or central else finer)
    note(way)
    try:
        way.run(cl, cu, lo, hi, opt, tol, int(min(maxit, 2 ** 53)), seen, exact, bits == 23)
    except _Halt:
        pass
    x, status = way.x, way.status
    if status in (_NO_G, _NO_J):
        raise M._err("fmincon: the derivatives of the %s are not finite at the initial point."
                     % ("objective function" if status == _NO_G else "constraints"))
    c, J = values(x), normals(x)
    off = violation(c)
    y, z = way.y, way.z
    # (y >= 0 at a lower limit; MATLAB's multipliers are those of c <= 0, and of -x <= -lb and x <= ub)
    first = max(float(np.max(np.abs(way.grad - J.T @ y - z))),
                float(np.max(np.minimum(np.abs(y), np.abs(cu - c))[cl != cu], initial=0.0)))
    if way.success:
        flag, message = 1.0, _FOUND
    elif status == _UNBOUNDED:
        flag, message = -3.0, _NO_END
    elif enough or status == _ITERATIONS:
        flag, message = 0.0, _EARLY % ("function evaluations (MaxFunctionEvaluations)" if enough else "iterations (MaxIterations)")
    elif off <= tol:
        flag, message = 2.0, _POSSIBLE
    else:
        flag, message = -2.0, _NO_POINT
    at = np.cumsum([mi, me, mc]).tolist()
    ineqlin, eqlin, ineqnonlin, eqnonlin = np.split(0.0 - y, at)
    output = {"iterations": float(way.steps), "constrviolation": off, "stepsize": step, "firstorderopt": first, "cgiterations": 0.0,
              "funcCount": float(count.n)}
    if best is not None:
        output["bestfeasible"] = O._struct([("x", O._shaped(best[0], shape)), ("fval", float(best[1])), ("constrviolation", best[2]),
                                            ("firstorderopt", first if np.array_equal(best[0], x) else O._empty())])

    def hessian():
        def L(v):
            return value(v) - float(y @ values(v))
        return _second(L, (lambda v: gradient(v) - normals(v).T @ y) if exact else None, x, lo, hi, bits)
    return answer(x, float(way.fun), flag, message, output,
                  {"ineqlin": ineqlin, "eqlin": eqlin, "ineqnonlin": ineqnonlin, "eqnonlin": eqnonlin,
                   "lower": np.maximum(z, 0.0), "upper": np.maximum(-z, 0.0)}, way.grad, hessian)
