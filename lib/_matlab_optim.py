"""MATLAB's Optimization Toolbox solvers most used in teaching, for lib/_matlab.py: optimoptions, fsolve, fminunc,
fmincon, lsqcurvefit, lsqlin, quadprog, linprog, intlinprog, coneprog and secondordercone.  Each is written from its documentation page and a published method:

- fsolve: Powell's dogleg trust-region method on the sum of squares of F (Nocedal and Wright, Numerical
  Optimization, 2nd ed., section 4.1), the Jacobian by forward differences;
- fminunc: the BFGS quasi-Newton method with a line search satisfying the strong Wolfe conditions (Nocedal and
  Wright, algorithms 3.5, 3.6 and 6.1), the gradient by forward differences unless the function supplies it;
- fmincon: a filter SQP method, by the kernel that lib/_packs/nonlinear_sqp_filter.py calls (no MATLAB run was observed for this
  one: its flags and fields are the documentation's);
- lsqcurvefit: the Levenberg-Marquardt method (Marquardt, J. SIAM 11, 1963), its steps projected onto the bounds;
- lsqlin: an active set method for bounds (lib/_packs/bounded_nnls_bvls.py);
- linprog: the two-phase simplex method with Bland's rule (Dantzig; Bland, Math. Oper. Res. 2, 1977), the
  Lagrange multipliers from the final basis; larger problems go to the kernels' dual simplex method
  (lib/_packs/linprog_dual_simplex.py);
- intlinprog: branch and bound (lib/_packs/mip_mip_branch_bound.py);
- quadprog: an active-set method, an interior point method for sparse and large problems (lib/_packs/quadprog_active_set.py,
  quadprog_ipm.py);
- coneprog: an interior point method (lib/_packs/cones_socp_ipm.py).

Texts have one of three origins.  A documentation page shows them; or, for optimoptions, fsolve, fminunc, lsqcurvefit
and linprog, a row of the observed MATLAB R2026b run in test/matlab-optim.test.ts has them (exit flags, the output
structures' fields in MATLAB's order, a few errors with their identifiers), each for the function it was observed with;
or they are Sagebrush's own words, with no identifier or one that starts with Sagebrush:.  The iterates are this
module's own: the solutions agree with MATLAB's within the solvers' tolerances, the iteration counts do not.
Loaded lazily: lib/_matlab.py registers each name as a stub that imports this module the first time one of them is
called (the lazy matlab-more chunk, web/lib-chunks.mts).
"""

import math as _math

import numpy as np

import _matlab as _m
from _matlab import Char, NOVAL, HandleObj, _bi, _err, _istext, _text
from _matlab_data import _md, _out

_EPS = 2.220446049250313e-16
_SQRT_EPS = _math.sqrt(_EPS)

# ------------------------------------------------------------------ optimoptions

# (each solver's options and defaults, from its documentation page; MaxFunctionEvaluations' default depends on
# the number of variables, resolved by the solver)
_SOLVER_OPTIONS = {
    "fsolve": {"Algorithm": "trust-region-dogleg", "Display": "final", "FiniteDifferenceType": "forward",
               "FunctionTolerance": 1e-6, "MaxFunctionEvaluations": "100*numberOfVariables", "MaxIterations": 400.0,
               "OptimalityTolerance": 1e-6, "SpecifyObjectiveGradient": False, "StepTolerance": 1e-6},
    "fminunc": {"Algorithm": "quasi-newton", "Display": "final", "FiniteDifferenceType": "forward",
                "FunctionTolerance": 1e-6, "MaxFunctionEvaluations": "100*numberOfVariables", "MaxIterations": 400.0,
                "OptimalityTolerance": 1e-6, "SpecifyObjectiveGradient": False, "StepTolerance": 1e-6},
    "fmincon": {"Algorithm": "interior-point", "ConstraintTolerance": 1e-6, "Display": "final", "FiniteDifferenceType": "forward",
                "MaxFunctionEvaluations": 3000.0, "MaxIterations": 1000.0, "OptimalityTolerance": 1e-6,
                "SpecifyConstraintGradient": False, "SpecifyObjectiveGradient": False, "StepTolerance": 1e-10},
    "lsqcurvefit": {"Algorithm": "trust-region-reflective", "Display": "final", "FiniteDifferenceType": "forward",
                    "FunctionTolerance": 1e-6, "MaxFunctionEvaluations": "100*numberOfVariables",
                    "MaxIterations": 400.0, "OptimalityTolerance": 1e-6, "SpecifyObjectiveGradient": False,
                    "StepTolerance": 1e-6},
    "lsqlin": {"Algorithm": "interior-point", "ConstraintTolerance": 1e-8, "Display": "final", "MaxIterations": 200.0,
               "OptimalityTolerance": 1e-8, "StepTolerance": 1e-12},
    "linprog": {"Algorithm": "dual-simplex-highs", "ConstraintTolerance": 1e-7, "Display": "final",
                "MaxIterations": "10*(numberOfEqualities+numberOfInequalities+numberOfVariables)",
                "OptimalityTolerance": 1e-7},
    "intlinprog": {"AbsoluteGapTolerance": 1e-6, "ConstraintTolerance": 1e-6, "Display": "iter", "MaxNodes": 1e7,
                   "MaxTime": 7200.0, "RelativeGapTolerance": 1e-4},
    "coneprog": {"ConstraintTolerance": 1e-6, "Display": "final", "LinearSolver": "auto", "MaxIterations": 200.0,
                 "MaxTime": _math.inf, "OptimalityTolerance": 1e-6},
    "quadprog": {"Algorithm": "interior-point-convex", "ConstraintTolerance": 1e-8, "Display": "final",
                 "LinearSolver": "auto", "MaxIterations": 200.0, "OptimalityTolerance": 1e-8, "StepTolerance": 1e-12},
}

# (the older names optimset uses, as the optimoptions page maps them)
_ALIASES = {"tolfun": "FunctionTolerance", "tolx": "StepTolerance", "maxiter": "MaxIterations",
            "maxfunevals": "MaxFunctionEvaluations", "gradobj": "SpecifyObjectiveGradient",
            "jacobian": "SpecifyObjectiveGradient", "tolcon": "ConstraintTolerance", "gradconstr": "SpecifyConstraintGradient"}


class OptimOptions(HandleObj):
    """optimoptions' object: a value (an assignment copies it, as MATLAB's options objects are values), class
    optim.options.<Solver>, its properties the solver's options"""
    _value_class = True

    def __init__(self, solver):
        HandleObj.__init__(self)
        self.solver = solver
        self._mclass = "optim.options." + solver[0].upper() + solver[1:]
        self.props = {k: _value(v) for k, v in _SOLVER_OPTIONS[solver].items()}
        self.set_names = []

    def copy(self):
        o = OptimOptions(self.solver)
        o.props = {k: _m.cp(v) for k, v in self.props.items()}
        o.set_names = list(self.set_names)
        return o

    def canonical(self, name):
        low = name.lower()
        for k in self.props:
            if k.lower() == low:
                return k
        a = _ALIASES.get(low)
        if a is not None and a in self.props:
            return a
        if low == "tolfun" and "OptimalityTolerance" in self.props:
            return "OptimalityTolerance"
        raise _err("'%s' is not an option for %s. A list of options can be found on the %s documentation page."
                   % (name, self.solver.upper(), self.solver.upper()), "optimlib:optimoptions:UnmatchedParameter")

    def mget(self, name):
        return self.props[self.canonical(name)]

    def mset(self, name, value):
        k = self.canonical(name)
        self.props[k] = _check(k, value)
        if k not in self.set_names:
            self.set_names.append(k)


def _value(v):
    if type(v) is bool:
        return v
    if type(v) is str:
        return Char(v)
    if v is None:
        return _empty()
    return float(v)


def _check(name, v):
    """an option's value: on/off text for the logical options as optimset gives them, otherwise as given"""
    if name in ("SpecifyObjectiveGradient", "SpecifyConstraintGradient") and _istext(v):
        t = _text(v).lower()
        if t not in ("on", "off"):
            raise _err("The option %s must be true or false, or 'on' or 'off'." % name)
        return t == "on"
    return v


def _solver_name(v):
    if _istext(v):
        return _text(v)
    if _m._iscallable(v):
        return (getattr(v, "name", None) or _text(_m._B["func2str"].f(1, v))).lstrip("@")
    raise _err("optimoptions: the first argument must be a solver name or handle, or an options object.")


@_bi("optimoptions")
def optimoptions_(nargout, *args):
    """options = optimoptions(solver), optimoptions(solver, Name, Value, ...), optimoptions(oldoptions, Name,
    Value, ...): an options object for one of the solvers here (class optim.options.<Solver>),
    the solver's defaults with the options given set; the older optimset names (TolFun, TolX, MaxIter,
    MaxFunEvals, GradObj, Jacobian) are accepted for the current ones"""
    if not args:
        raise _err("optimoptions: the solver is required.")
    args = list(args)
    first = args.pop(0)
    if isinstance(first, OptimOptions):
        o = first.copy()
    else:
        name = _solver_name(first)
        if name not in _SOLVER_OPTIONS:
            raise _err("optimoptions: '%s' is not supported in Sagebrush (%s and %s are)."
                       % (name, ", ".join([*_SOLVER_OPTIONS][:-1]), [*_SOLVER_OPTIONS][-1]))
        o = OptimOptions(name)
    if len(args) % 2:
        raise _err("optimoptions: name-value arguments must come in pairs.")
    for k in range(0, len(args), 2):
        if not _istext(args[k]):
            raise _err("optimoptions: an option name must be text.")
        o.mset(_text(args[k]), args[k + 1])
    return o


def _options(options, solver):
    """the solver's options as a dict of canonical names: from an optimoptions object (of any solver: the names it
    shares), an optimset structure (its older names mapped), or the defaults"""
    d = {k: _value(v) for k, v in _SOLVER_OPTIONS[solver].items()}
    if options is None or (_m._isnumlike(options) and not _istext(options) and _m._numel(options) == 0):
        return d
    if isinstance(options, OptimOptions):
        for k, v in options.props.items():
            if k in d and (options.solver == solver or k in options.set_names):
                d[k] = v
        return d
    if type(options) is _m.Struct and _m._numel(options) == 1:
        for k, v in options.a[0].items():
            if _m._isnumlike(v) and not _istext(v) and _m._numel(v) == 0:
                continue
            low = k.lower()
            name = next((n for n in d if n.lower() == low), None) or _ALIASES.get(low)
            if name in d:
                d[name] = _check(name, v)
        return d
    raise _err("%s: OPTIONS must be an optimoptions object or an optimset structure." % solver)


def _user_set(options, name):
    """whether the options given to a solver set this one, to its default's value or another"""
    if isinstance(options, OptimOptions):
        return name in options.set_names
    if type(options) is not _m.Struct:
        return False
    return any((k.lower() == name.lower() or _ALIASES.get(k.lower()) == name)
               and not (_m._isnumlike(v) and not _istext(v) and _m._numel(v) == 0) for k, v in options.a[0].items())


def _num(d, name, n=1):
    """an option's numeric value, a default given as an expression of the problem's size resolved"""
    v = d[name]
    if _istext(v):
        t = _text(v)
        if t.startswith("100*"):
            return 100.0 * n
        if t.startswith("10*"):
            return 10.0 * n
        raise _err("The option %s must be a number." % name)
    return float(_m._scalar(v))


def _display(d):
    v = d["Display"]
    t = _text(v).lower() if _istext(v) else "final"
    return t


def _flag(d, name):
    v = d[name]
    return bool(v) if type(v) is bool else bool(_m._scalar(v))


# ------------------------------------------------------------------ evaluation

def _fun(f, solver):
    if _istext(f):
        return _m._B["str2func"].call(1, [f])
    if not _m._iscallable(f):
        if solver != "fsolve":
            raise _err("%s: a function handle or the name of a function is needed." % solver)
        # (as observed)
        raise _err("FUN must be a function, a valid character vector expression, or an inline function object.",
                   "MATLAB:fcnchk:invalidFunctionSpecifier")
    return f


def _start(x0, solver):
    if _istext(x0) or not _m._isnumlike(x0) or _m.class_(x0) != "double":
        if solver != "fsolve":
            raise _err("%s: X0 must be numeric, of class double." % solver)
        # (as observed)
        raise _err("FSOLVE requires the following inputs to be of data type double: 'X0'.", "optim:fsolve:NonDoubleInput")
    M = _md(x0)
    if np.iscomplexobj(M):
        raise _err("%s: complex X0 is not supported in Sagebrush." % solver)
    return M.T.reshape(-1).astype(np.float64), M.shape


def _shaped(z, shape):
    r, c = shape
    return _out(np.asarray(z, dtype=np.float64).reshape((c, r)).T)


def _flat(v, what):
    if _istext(v) or not _m._isnumlike(v):
        raise _err("%s must return a numeric value." % what)
    M = _md(v)
    if np.iscomplexobj(M):
        raise _err("%s returned a complex value: complex values are not supported in Sagebrush." % what)
    return M.T.reshape(-1).astype(np.float64), M.shape


class _Counter:
    def __init__(self):
        self.n = 0
        self.steps = None


def _fd_jacobian(F, x, f0, count, lo=None, hi=None, base=None, fine=False, limit=_math.inf):
    """forward differences: column j from x + h_j e_j, h_j = sqrt(eps) max(|x_j|, 1) with x_j's sign, or the other one
    where that point is outside the bounds lo and hi and the other is not. Where the rounding of the values (of F + base
    and base, for an F that subtracts base) is over 0.1 (fine: 1e-7) of the column, as for the constant term of a line
    through data near 1e8, once more with a longer step (fine: up to three times), if the limit of evaluations allows
    it. A value of the longer step counts only where it is within the rounding of the shorter one's: there it is the
    more accurate one, elsewhere the function's curvature spoils it. The steps are kept in count.steps: with fine, columns
    already there are taken from it"""
    J = np.zeros((f0.size, x.size))
    size = np.abs(f0) if base is None else np.maximum(np.abs(f0 + base), np.abs(base))
    known = count.steps if count.steps is not None and count.steps[0] is fine else None
    steps = np.zeros(x.size)

    def inside(j, h):
        return lo is None or lo[j] <= x[j] + h <= hi[j]

    def column(j, h):
        xj = x.copy()
        xj[j] += h
        h = float(xj[j] - x[j])
        count.n += 1
        return (F(xj) - f0) / h, h

    for j in range(x.size):
        if known is not None:
            c, h = fine[:, j], known[1][j]
        else:
            h = _SQRT_EPS * max(abs(x[j]), 1.0) * (1.0 if x[j] >= 0 else -1.0)
            if not inside(j, h) and inside(j, -h):
                h = -h
            c, h = column(j, h)
        steps[j] = h
        noise = _EPS * size / abs(h)
        for aim in () if not f0.size else (1e7, 1e9, 1e11) if fine is not False else (1e7,):
            most, worst = float(np.max(np.abs(c))), float(np.max(noise))
            # (a column of zeros is left alone unless fine: a decay long over is one too)
            if not (fine is not False or most > 0) or not (0.1 if fine is False else 1e-7) * most < worst < _math.inf or count.n >= limit:
                break
            # (as little longer as brings the rounding to 1e-7 of the column, then further)
            h2 = h * (min(worst / most * aim, 2.0 ** 20) if most > 0 else 2.0 ** 20)
            if not inside(j, h2):
                h2 = -h2
            if not inside(j, h2):
                break
            try:
                c2, h2 = column(j, h2)
            except _m.MatlabError:
                # (fun isn't defined that far)
                break
            good = np.abs(c2 - c) <= 1.5 * noise
            if not np.any(good & (noise > 0)):
                break
            c = np.where(good, c2, c)
            noise = np.where(good, noise * abs(h / h2), noise)
            h = h2
        J[:, j] = c
    count.steps = (J, steps)
    return J


def _say(display, text):
    if display in ("final", "iter", "final-detailed", "iter-detailed"):
        _m._write(text)


def _struct(pairs):
    return _m._struct1({k: v for k, v in pairs})


def _empty():
    return _m._empty_double()


# ------------------------------------------------------------------ fsolve

_FSOLVE_SOLVED = ("\nEquation solved.\n\nfsolve completed because the vector of function values is near zero\n"
                  "as measured by the value of the function tolerance, and\nthe problem appears regular as measured "
                  "by the gradient.\n\n<stopping criteria details>\n")
_FSOLVE_NOT_SOLVED = ("\nNo solution found.\n\nfsolve found no step that brings the function values closer to zero, and they are not "
                      "zero here.\nThere may be a solution that can be reached from another start.\n\n")
# (for fsolve, fminunc and lsqcurvefit)
_AT_LIMIT = "\nNot finished.\n\n%s used up the iterations or function evaluations it was allowed\n(MaxIterations, MaxFunctionEvaluations).\n\n"


@_bi("fsolve")
def fsolve_(nargout, fun, x0, options=None):
    """[x, fval, exitflag, output, jacobian] = fsolve(fun, x0, options): x with fun(x) = 0 for the system of
    equations fun, from x0, by Powell's dogleg trust-region method on sum(fun(x).^2) (MATLAB's default algorithm,
    'trust-region-dogleg'), the Jacobian by forward differences unless SpecifyObjectiveGradient is set and fun
    returns it second. exitflag 1: the equations are solved (sum(fval.^2) within FunctionTolerance squared); -2:
    stopped at a point that is not a root; 0: the iteration or evaluation limit. With Display 'final' (the
    default) it says why it stopped."""
    f = _fun(fun, "fsolve")
    x, shape = _start(x0, "fsolve")
    d = _options(options, "fsolve")
    display = _display(d)
    n = x.size
    ftol, xtol, otol = _num(d, "FunctionTolerance"), _num(d, "StepTolerance"), _num(d, "OptimalityTolerance")
    maxit, maxfev = _num(d, "MaxIterations"), _num(d, "MaxFunctionEvaluations", n)
    jac = _flag(d, "SpecifyObjectiveGradient")
    count = _Counter()
    fshape = [None]

    def F(z):
        r = _m._call(f, [_shaped(z, shape)], 1)
        v, s = _flat(r, "FUN")
        fshape[0] = s
        return v

    def FJ(z):
        r = _m._call(f, [_shaped(z, shape)], 2)
        v, s = _flat(r[0], "FUN")
        fshape[0] = s
        Jm = _md(r[1]).astype(np.float64)
        return v, Jm

    def evaluate(z):
        count.n += 1
        if jac:
            return FJ(z)
        v = F(z)
        return v, _fd_jacobian(F, z, v, count, limit=maxfev)

    Fx, J = evaluate(x)
    if Fx.size == 0:
        raise _err("fsolve: FUN must return a nonempty vector.")
    delta = max(1.0, float(np.linalg.norm(x)))
    it = 0
    flag = None
    while True:
        ss = float(Fx @ Fx)
        g = J.T @ Fx
        fo = float(np.max(np.abs(g))) if g.size else 0.0
        # (solved once the sum of squares is down to FunctionTolerance * eps: near a root the steps converge
        # quadratically, so they go on until then; stopped elsewhere when the trust region shrinks below
        # StepTolerance (a root if the sum of squares is within FunctionTolerance), or at a point that is not a
        # root where the gradient of the sum of squares vanishes)
        if ss <= ftol * _EPS:
            flag = 1
            break
        if delta <= xtol * (xtol + float(np.linalg.norm(x))):
            flag = 1 if ss <= ftol else -2
            break
        if fo <= otol and ss > ftol:
            flag = -2
            break
        if it >= maxit or count.n >= maxfev:
            flag = 0
            break
        # (the dogleg step in the trust region: Gauss-Newton when it fits, else along the steepest descent
        # direction to the Cauchy point and on towards Gauss-Newton up to the region's edge)
        pgn = np.linalg.lstsq(J, -Fx, rcond=None)[0]
        Jg = J @ g
        gg = float(g @ g)
        alpha = gg / float(Jg @ Jg) if float(Jg @ Jg) > 0 else 0.0
        pc = -alpha * g
        if np.linalg.norm(pgn) <= delta:
            p = pgn
        elif np.linalg.norm(pc) >= delta:
            p = -delta * g / _math.sqrt(gg) if gg > 0 else pgn * (delta / np.linalg.norm(pgn))
        else:
            dd = pgn - pc
            a, b, c = float(dd @ dd), 2.0 * float(pc @ dd), float(pc @ pc) - delta * delta
            tau = (-b + _math.sqrt(max(b * b - 4 * a * c, 0.0))) / (2 * a) if a > 0 else 0.0
            p = pc + tau * dd
        Fn, Jn = evaluate(x + p)
        pred = ss - float((Fx + J @ p) @ (Fx + J @ p))
        actual = ss - float(Fn @ Fn)
        rho = actual / pred if pred > 0 else -1.0
        pn = float(np.linalg.norm(p))
        if rho < 0.25:
            delta = 0.25 * pn
        elif rho > 0.75 and pn >= 0.99 * delta:
            delta = 2.0 * delta
        if rho > 1e-4:
            x, Fx, J = x + p, Fn, Jn
        it += 1
    msg = {1: _FSOLVE_SOLVED, -2: _FSOLVE_NOT_SOLVED, 0: _AT_LIMIT % "fsolve"}[flag]
    _say(display, msg)
    xo = _shaped(x, shape)
    if nargout <= 1:
        return xo
    out = [xo, _shaped(Fx, fshape[0] or (Fx.size, 1)), float(flag),
           _struct([("iterations", float(it)), ("funcCount", float(count.n)), ("algorithm", Char("trust-region-dogleg")),
                    ("firstorderopt", float(np.max(np.abs(J.T @ Fx))) if Fx.size else 0.0),
                    ("message", Char(msg.strip("\n")))]),
           _out(J)]
    return out[:nargout]


# ------------------------------------------------------------------ fminunc

_LOCAL_MIN = ("\nLocal minimum found.\n\nOptimization completed because the size of the gradient is less than\n"
              "the value of the optimality tolerance.\n\n<stopping criteria details>\n")
_FMINUNC_POSSIBLE = ("\nLocal minimum possible.\n\nfminunc found no step that lowers the function any further, but the gradient is not as "
                     "small as\nOptimalityTolerance asks for.\n\n")


def _scalar_obj(v, solver):
    if not _istext(v) and _m._isnumlike(v) and _m._numel(v) == 1:
        z = _md(v).reshape(-1)[0]
        if not np.iscomplexobj(z):
            return float(z)
    if solver != "fminunc":
        raise _err("%s: the objective function must return one real number." % solver)
    # (as observed for fminunc, identifier included)
    raise _err("Supplied objective function must return a scalar value.", "optimlib:fmincon:NonScalarObj")


@_bi("fminunc")
def fminunc_(nargout, fun, x0, options=None):
    """[x, fval, exitflag, output, grad, hessian] = fminunc(fun, x0, options): a local minimum of the scalar
    function fun from x0, by the BFGS quasi-Newton method with a line search (MATLAB's default algorithm,
    'quasi-newton'); the gradient by forward differences unless SpecifyObjectiveGradient is set and fun returns
    it second. grad is a column; hessian the quasi-Newton approximation. exitflag 1: the gradient is below
    OptimalityTolerance (relative to the first), and unless it is below OptimalityTolerance itself no point down the slope is lower; 2: the step is below StepTolerance; 0: the limits."""
    f = _fun(fun, "fminunc")
    x, shape = _start(x0, "fminunc")
    d = _options(options, "fminunc")
    display = _display(d)
    n = x.size
    otol, xtol = _num(d, "OptimalityTolerance"), _num(d, "StepTolerance")
    maxit, maxfev = _num(d, "MaxIterations"), _num(d, "MaxFunctionEvaluations", n)
    grad = _flag(d, "SpecifyObjectiveGradient")
    count = _Counter()

    def fval(z):
        count.n += 1
        return _scalar_obj(_m._call(f, [_shaped(z, shape)], 1), "fminunc")

    def fg(z):
        if grad:
            count.n += 1
            r = _m._call(f, [_shaped(z, shape)], 2)
            g, _s = _flat(r[1], "The gradient")
            return _scalar_obj(r[0], "fminunc"), g
        v = fval(z)
        g = np.zeros(n)
        for j in range(n):
            h = _SQRT_EPS * max(abs(z[j]), 1.0) * (1.0 if z[j] >= 0 else -1.0)
            zj = z.copy()
            zj[j] += h
            g[j] = (fval(zj) - v) / (zj[j] - z[j])
        return v, g

    fx, g = fg(x)
    g0 = max(1.0, float(np.max(np.abs(g)))) if n else 1.0
    Hinv = np.eye(n)
    it = 0
    flag = None
    stepsize, lsstep = 0.0, 0.0

    def lower():
        """a point down the slope from x, up to its own size or 1 away, where the function falls as the slope says (by a
        tenth of it at least), or None where steps longer than StepTolerance don't. From x = 15, exp(x) - x has the gradient 3e6 at the start; at x = -4470, where
        it is -1, it is small only against that"""
        size = max(1.0, float(np.linalg.norm(x)))
        slope = float(np.linalg.norm(g))
        k = 1.0
        # (no shorter than StepTolerance, where the steps end too)
        while count.n < maxfev and k >= 0.99 * xtol and k * size * slope > 1000 * _EPS * abs(fx):
            z = x - k * size / slope * g
            k /= 10.0
            try:
                fz = fg(z)[0] if grad else fval(z)
            except _m.MatlabError:
                # (fun isn't defined there)
                continue
            if fx - fz < _math.inf and fx - fz > k * size * slope:
                return z
        return None

    def go_on():
        """at a stop with a gradient small only against the first one: whether to go on from a lower point instead"""
        nonlocal x, fx, g, g0, Hinv, stepsize, lsstep
        z = lower() if otol < fo <= otol * g0 else None
        if z is None:
            return False
        size = stepsize = float(np.linalg.norm(z - x))
        lsstep = 1.0
        x = z
        fx, g = fg(x)
        # (a new start: the gradient is judged against the one here)
        g0 = max(1.0, float(np.max(np.abs(g))))
        Hinv = np.eye(n) * (size / max(float(np.linalg.norm(g)), 1e-300))
        return True

    while True:
        fo = float(np.max(np.abs(g))) if n else 0.0
        if fo <= otol * g0:
            if it < maxit and go_on():
                it += 1
                continue
            flag = 1
            break
        if it >= maxit or count.n >= maxfev:
            flag = 0
            break
        p = -Hinv @ g
        if float(p @ g) >= 0:
            Hinv = np.eye(n)
            p = -g
        a, fn, gn = _wolfe(fg, x, fx, g, p)
        cut = 1.0
        if it == 0 and (a == 0.0 or a >= 1.0):
            # (the first direction has the gradient's length, which says nothing about the distance to a minimum: a
            # step that is longer than x, or 1, is only taken if the function is not lower at that distance; and that
            # length is tried if no step was found)
            size = max(1.0, float(np.linalg.norm(x))) / float(np.linalg.norm(p))
            if size < a or a == 0.0 and size < 1:
                # (a function with its own gradient is only ever asked for both)
                near = fg(x + size * p)[0] if grad else fval(x + size * p)
                if a == 0.0 or near < fn:
                    a2, f2, g2 = _wolfe(fg, x, fx, g, size * p)
                    if a2 > 0 and (a == 0.0 or f2 < fn):
                        a, fn, gn, cut = a2, f2, g2, size
                        p = size * p
        if a == 0.0:
            # (no decrease along the search direction: as far as the gradient's accuracy allows)
            flag = 5
            break
        s = a * p
        y = gn - g
        sy = float(s @ y)
        if it == 0 and sy > 0:
            Hinv = np.eye(n) * (sy / float(y @ y))
        if sy > 1e-12 * float(np.linalg.norm(s)) * float(np.linalg.norm(y)):
            rho = 1.0 / sy
            V = np.eye(n) - rho * np.outer(s, y)
            Hinv = V @ Hinv @ V.T + rho * np.outer(s, s)
        x, fx, g = x + s, fn, gn
        stepsize, lsstep = float(np.linalg.norm(s)), a * cut
        it += 1
        if stepsize <= xtol * (1.0 + float(np.linalg.norm(x))):
            if float(np.max(np.abs(g))) <= otol * g0:
                continue
            flag = 2
            break
    msg = _LOCAL_MIN if flag == 1 else (_AT_LIMIT % "fminunc" if flag == 0 else _FMINUNC_POSSIBLE)
    _say(display, msg)
    xo = _shaped(x, shape)
    if nargout <= 1:
        return xo
    H = np.linalg.inv(Hinv) if n else np.zeros((0, 0))
    out = [xo, fx, float(flag),
           _struct([("iterations", float(it)), ("funcCount", float(count.n)), ("stepsize", stepsize),
                    ("lssteplength", lsstep), ("firstorderopt", float(np.max(np.abs(g))) if n else 0.0),
                    ("algorithm", Char("quasi-newton")), ("message", Char(msg.strip("\n")))]),
           _out(g.reshape((-1, 1))), _out((H + H.T) / 2)]
    return out[:nargout]


def _wolfe(fg, x, f0, g0, p, c1=1e-4, c2=0.9):
    """a step length along p satisfying the strong Wolfe conditions (Nocedal and Wright, algorithms 3.5 and 3.6),
    with the function value and gradient there; 0 when none is found"""
    d0 = float(g0 @ p)
    a_prev, f_prev, d_prev = 0.0, f0, d0
    a = 1.0
    best = (0.0, f0, g0)
    for i in range(30):
        fa, ga = fg(x + a * p)
        da = float(ga @ p)
        # (a value or slope that is NaN is outside the function's domain: too far, like a value that is too large)
        if da != da or not fa <= f0 + c1 * a * d0 or (i > 0 and fa >= f_prev):
            return _zoom(fg, x, f0, d0, p, a_prev, f_prev, d_prev, a, fa, da, c1, c2) or best
        if abs(da) <= -c2 * d0:
            return a, fa, ga
        if fa < best[1]:
            best = (a, fa, ga)
        if da >= 0:
            return _zoom(fg, x, f0, d0, p, a, fa, da, a_prev, f_prev, d_prev, c1, c2) or best
        a_prev, f_prev, d_prev = a, fa, da
        a *= 2.0
    return best


def _zoom(fg, x, f0, d0, p, lo, flo, dlo, hi, fhi, dhi, c1, c2):
    best = None
    for _i in range(40):
        # (the minimizer of the cubic through both ends, kept inside the bracket; bisection when it falls out)
        d1 = dlo + dhi - 3 * (flo - fhi) / (lo - hi) if lo != hi else 0.0
        rad = d1 * d1 - dlo * dhi
        if rad >= 0 and lo != hi:
            d2 = _math.copysign(_math.sqrt(rad), hi - lo)
            den = dhi - dlo + 2 * d2
            a = hi - (hi - lo) * (dhi + d2 - d1) / den if den != 0 else 0.5 * (lo + hi)
        else:
            a = 0.5 * (lo + hi)
        lo_b, hi_b = min(lo, hi), max(lo, hi)
        if not (lo_b + 0.1 * (hi_b - lo_b) <= a <= hi_b - 0.1 * (hi_b - lo_b)):
            a = 0.5 * (lo + hi)
        fa, ga = fg(x + a * p)
        da = float(ga @ p)
        if da != da or not fa <= f0 + c1 * a * d0 or fa >= flo:
            hi, fhi, dhi = a, fa, da
        else:
            if abs(da) <= -c2 * d0:
                return a, fa, ga
            if best is None or fa < best[1]:
                best = (a, fa, ga)
            if da * (hi - lo) >= 0:
                hi, fhi, dhi = lo, flo, dlo
            lo, flo, dlo = a, fa, da
        if abs(hi - lo) <= _EPS * max(1.0, abs(lo)):
            break
    if best is None and flo < f0:
        return lo, flo, fg(x + lo * p)[1]
    return best


# ------------------------------------------------------------------ fmincon

@_bi("fmincon")
def fmincon_(nargout, fun, x0=None, A=None, b=None, Aeq=None, beq=None, lb=None, ub=None, nonlcon=None, options=None):
    """[x, fval, exitflag, output, lambda, grad, hessian] = fmincon(fun, x0, A, b, Aeq, beq, lb, ub, nonlcon, options): a
    local minimum of the scalar function fun from x0 subject to A*x <= b, Aeq*x = beq, lb <= x <= ub and, with
    [c, ceq] = nonlcon(x), c <= 0 and ceq = 0; [] for what there is none of. By a filter SQP method, whichever Algorithm is
    set; derivatives by differences unless SpecifyObjectiveGradient or SpecifyConstraintGradient is set (then fun returns
    its gradient second, nonlcon its gradients third and fourth, a column for each constraint). No function is called
    outside lb and ub. exitflag 1: the first-order conditions hold; 2: it can't go on, at a feasible point; 0: the limits;
    -2: no feasible point found; -3: fun is below -1e20. fmincon(problem) takes a structure of these."""
    from _packs import nonlinear_sqp_filter
    return nonlinear_sqp_filter.fmincon(nargout, fun, x0, A, b, Aeq, beq, lb, ub, nonlcon, options)


# ------------------------------------------------------------------ lsqcurvefit

_LSQ_POSSIBLE = ("\nLocal minimum possible.\n\nlsqcurvefit stopped because the final change in the sum of squares "
                 "relative to \nits initial value is less than the value of the function tolerance.\n\n"
                 "<stopping criteria details>\n")
_LSQ_STEP = ("\nLocal minimum possible.\n\nlsqcurvefit stopped because the relative size of the current step is less than\n"
             "the value of the step size tolerance.\n\n<stopping criteria details>\n")
_LSQ_CROSSED = "\nNo feasible point found.\n\nA lower bound exceeds its upper bound: x is x0, as it was given.\n\n"


@_bi("lsqcurvefit")
def lsqcurvefit_(nargout, fun, x0, xdata, ydata, lb=None, ub=None, options=None):
    """[x, resnorm, residual, exitflag, output, lambda, jacobian] = lsqcurvefit(fun, x0, xdata, ydata, lb, ub,
    options): the coefficients x minimizing sum((fun(x, xdata) - ydata).^2), within the bounds lb <= x <= ub, by
    the Levenberg-Marquardt method with its steps projected onto the bounds; the Jacobian by forward differences
    unless SpecifyObjectiveGradient is set. exitflag 1: the gradient is below OptimalityTolerance; 2: the step is
    below StepTolerance; 3: the change in the sum of squares relative to it is below FunctionTolerance; 0: the
    limits."""
    f = _fun(fun, "lsqcurvefit")
    x, shape = _start(x0, "lsqcurvefit")
    d = _options(options, "lsqcurvefit")
    display = _display(d)
    n = x.size
    yv, yshape = _flat(ydata, "YDATA")
    lo = _bound(lb, n, -np.inf, "lb")
    hi = _bound(ub, n, np.inf, "ub")
    if np.any(lo > hi):
        # (as the page says: x is x0, resnorm and residual are [], exitflag -2)
        _say(display, _LSQ_CROSSED)
        none = _empty()
        out = [_shaped(x, shape), none, none, -2.0,
               _struct([("firstorderopt", none), ("iterations", 0.0), ("funcCount", 0.0), ("cgiterations", none),
                        ("algorithm", Char("trust-region-reflective")), ("stepsize", none), ("message", Char(_LSQ_CROSSED.strip("\n"))),
                        ("bestfeasible", none), ("constrviolation", none)]),
               _struct([("lower", none), ("upper", none)]), none]
        return out[:nargout] if nargout > 1 else out[0]
    start = x = np.minimum(np.maximum(x, lo), hi)
    ftol, xtol, otol = _num(d, "FunctionTolerance"), _num(d, "StepTolerance"), _num(d, "OptimalityTolerance")
    maxit, maxfev = _num(d, "MaxIterations"), _num(d, "MaxFunctionEvaluations", n)
    jac = _flag(d, "SpecifyObjectiveGradient")
    count = _Counter()

    def R(z):
        r = _m._call(f, [_shaped(z, shape), xdata], 1)
        v, s = _flat(r, "FUN")
        if s != yshape:
            raise _err("Function value and YDATA sizes are not equal.", "optimlib:lsqcurvefit:YdataSizeMismatchFunVal")
        return v - yv

    def evaluate(z):
        """the residuals, and the Jacobian when fun returns it too"""
        count.n += 1
        if jac:
            rr = _m._call(f, [_shaped(z, shape), xdata], 2)
            v, s = _flat(rr[0], "FUN")
            if s != yshape:
                raise _err("Function value and YDATA sizes are not equal.",
                           "optimlib:lsqcurvefit:YdataSizeMismatchFunVal")
            return v - yv, _md(rr[1]).astype(np.float64)
        return R(z), None

    def scaled(J):
        d = np.sqrt(np.sum(J * J, axis=0))
        d = np.where(d > 0, d, 1.0)
        return J / d, d

    def settled(J, r, rn, close=True):
        """whether no step can lower the sum of squares rn by over 1e-6 of it, to first order, or it is rounding.
        The gradient against the one at the start doesn't show that for nearly dependent columns: in a line through the
        days 738000 to 738005 the slope 1 for 2 left a small one"""
        size = max(float(np.max(np.abs(r + yv))), float(np.max(np.abs(yv)))) if r.size else 0.0
        if rn <= r.size * (100 * _EPS * size) ** 2:
            return True
        if not (jac or close or np.all(np.any(J, axis=0))):
            # (a column of zeros may be one that rounding hides: longer steps show it)
            return False
        if not np.any(J):
            return True
        Js, _d = scaled(J)
        left = r - Js @ np.linalg.lstsq(Js, r, rcond=None)[0]
        return rn - float(left @ left) <= 1e-6 * rn

    def finer(x, r, J, maxfev):
        """J with the longer difference steps that settled's answer may need"""
        return J if jac else _fd_jacobian(R, x, r, count, lo, hi, yv, J, maxfev)

    def fit(x, r, J, mu, maxit, maxfev, later=False):
        """(x, residuals, Jacobian, sum of squares, iterations, exitflag, last step's length) from x with the
        damping mu. A later fit, which the user did not ask for, ends at the last step it took when fun fails"""
        rn = float(r @ r)
        g = J.T @ r
        fo0 = max(1.0, float(np.max(np.abs(g)))) if n else 1.0
        it, step = 0, 0.0
        # (slow: how often it would have stopped since without a gain; close: the steps by the scaled Jacobian itself, for nearly dependent columns, where J'*J has lost their
        # difference; from the first stop that isn't settled)
        close, slow = False, 0
        while True:
            g = J.T @ r
            fo = float(np.max(np.abs(g))) if n else 0.0
            if fo <= otol * fo0 * _SQRT_EPS:
                if close or settled(J, r, rn, close):
                    return x, r, J, rn, it, 1, step
                close, mu = True, 1e-20
                J = finer(x, r, J, maxfev)
                g = J.T @ r
            if it >= maxit or count.n >= maxfev:
                return x, r, J, rn, it, 0, step
            # (the variables at a bound that the gradient pushes outward stay there; the step is over the others)
            free = ~(((x <= lo) & (g > 0)) | ((x >= hi) & (g < 0)))
            if not np.any(free):
                return x, r, J, rn, it, 1, step
            Jf = J[:, free]
            A = Jf.T @ Jf
            gf = g[free]
            accepted = False
            try:
                for _k in range(60):
                    p = np.zeros(n)
                    if close:
                        Js, dj = scaled(Jf)
                        p[free] = np.linalg.lstsq(np.concatenate([Js, _math.sqrt(mu) * np.eye(gf.size)]),
                                                  np.concatenate([-r, np.zeros(gf.size)]), rcond=None)[0] / dj
                    else:
                        p[free] = np.linalg.solve(A + mu * np.diag(np.maximum(np.diag(A), 1e-12)), -gf)
                    xn = np.minimum(np.maximum(x + p, lo), hi)
                    rnew, Jn = evaluate(xn)
                    rnn = float(rnew @ rnew)
                    if rnn < rn:
                        accepted = True
                        break
                    mu *= 10.0
                    if count.n >= maxfev:
                        break
                if not accepted:
                    return x, r, J, rn, it, 2 if count.n < maxfev else 0, step
                if Jn is None:
                    # (the differences only where the step is taken: a refused one costs one evaluation)
                    Jn = _fd_jacobian(R, xn, rnew, count, lo, hi, yv, close, maxfev)
            except (_m.MatlabError, np.linalg.LinAlgError):
                if not later:
                    raise
                return x, r, J, rn, it, 2, step
            mu = max(mu / 10.0, 1e-20)
            change = rn - rnn
            step = float(np.linalg.norm(xn - x))
            x, r, J = xn, rnew, Jn
            old, rn = rn, rnn
            it += 1
            g = J.T @ r
            if np.any(free != ~(((x <= lo) & (g > 0)) | ((x >= hi) & (g < 0)))):
                # (a variable reached its bound, or may leave it now: this small step says nothing about the next one)
                continue
            if change <= ftol * old and rn > 0:
                # (the sum of squares has stopped changing: done once the variables not held at a bound have a small
                # gradient too, flag 1 when every component's is, 3 when a bound holds the rest)
                held = ((x <= lo) & (g > 0)) | ((x >= hi) & (g < 0))
                gfree = float(np.max(np.abs(g[~held]))) if np.any(~held) else 0.0
                if gfree <= otol * fo0:
                    slow += close and change <= 1e-6 * old
                    if slow < 3 and not settled(J[:, ~held], r, rn, close):
                        close, mu = True, min(mu, 1e-20)
                        J = finer(x, r, J, maxfev)
                        continue
                    return x, r, J, rn, it, 1 if float(np.max(np.abs(g))) <= otol * fo0 * _SQRT_EPS else 3, step
            if step <= xtol * (xtol + float(np.linalg.norm(x))):
                slow += close and change <= 1e-6 * old
                if slow < 3 and not settled(J[:, free], r, rn, close):
                    close, mu = True, min(mu, 1e-20)
                    J = finer(x, r, J, maxfev)
                    continue
                return x, r, J, rn, it, 1 if float(np.max(np.abs(g))) <= otol * fo0 else 2, step

    r0, J0 = evaluate(x)
    if J0 is None:
        J0 = _fd_jacobian(R, x, r0, count, lo, hi, yv, limit=maxfev)
    # (the damping multiplies diag(J'*J) in the step.  The first fit starts it at 1e-3 of that diagonal's largest entry.
    # That has the units of the data: far above 1 the steps are short, and the fit can stop where it started.  So it
    # goes on from its result with a damping of at most 1, and, if it is still at a limit, once more from x0.  The
    # smallest sum of squares counts, so it is never larger than the first fit's.  A default limit is for each fit, one
    # the user set for all of them, the first one first)
    def damping(J):
        return 1e-3 * max(float(np.max(np.diag(J.T @ J))) if n else 1.0, 1e-12)

    first = otol * max(1.0, float(np.max(np.abs(J0.T @ r0)))) if n else otol
    best = fit(start, r0, J0, damping(J0), maxit, maxfev)
    it = best[4]
    if damping(J0) > 1.0 and best[3] > 0:
        for again in (True, False):
            if not again and best[5] != 0:
                break
            x, r, J = best[:3] if again else (start, r0, J0)
            more = maxit - it if _user_set(options, "MaxIterations") else maxit
            upto = maxfev if _user_set(options, "MaxFunctionEvaluations") else count.n + maxfev
            if more <= 0 or count.n >= upto:
                break
            try:
                other = fit(x, r, J, min(damping(J), 1.0), more, upto, True)
            except (_m.MatlabError, np.linalg.LinAlgError):
                # (fun fails somewhere on this way: the best result so far stands)
                continue
            it += other[4]
            if other[3] < best[3]:
                # (the gradient is judged against the one at x0, as in the first fit: a last small step from a minimum
                # found is still at that minimum)
                if (other[5] == 2 or best[5] == 1) and float(np.max(np.abs(other[2].T @ other[1]))) <= first:
                    other = other[:5] + (1,) + other[6:]
                best = other
    x, r, J, rn, _it, flag, step = best
    msg = {1: _LOCAL_MIN, 2: _LSQ_STEP, 3: _LSQ_POSSIBLE, 0: _AT_LIMIT % "lsqcurvefit"}[flag]
    _say(display, msg)
    xo = _shaped(x, shape)
    if nargout <= 1:
        return xo
    gfinal = J.T @ r
    lam_lo = np.where((x <= lo) & (gfinal > 0), 2 * gfinal, 0.0)
    lam_hi = np.where((x >= hi) & (gfinal < 0), -2 * gfinal, 0.0)
    out = [xo, rn, _shaped(r, yshape), float(flag),
           _struct([("firstorderopt", float(np.max(np.abs(2 * gfinal))) if n else 0.0), ("iterations", float(it)),
                    ("funcCount", float(count.n)), ("cgiterations", 0.0), ("algorithm", Char("trust-region-reflective")),
                    ("stepsize", step), ("message", Char(msg.strip("\n"))), ("bestfeasible", _empty()),
                    ("constrviolation", _empty())]),
           _struct([("lower", _out(lam_lo.reshape((-1, 1)))), ("upper", _out(lam_hi.reshape((-1, 1))))]),
           _out(J)]
    return out[:nargout]


def _bound(v, n, default, what):
    """lb or ub, a vector or a matrix, as its elements column by column, for n variables"""
    if v is None or (not _istext(v) and _m._isnumlike(v) and _m._numel(v) == 0):
        return np.full(n, default)
    return _fill_bound(_md(v).T.reshape(-1).astype(np.float64), n, default, what)


def _fill_bound(b, n, default, what):
    """the bounds b for n variables.  If there are fewer the last variables have no bound, with a warning, as "Bound Constraints"
    says for every solver; no page says what more of them mean, so that is an error"""
    if b.size < n:
        k = n - b.size
        _m.warning_("%s has %d element%s, but there are %d variables: the last %s no %s bound."
                    % (what, b.size, "" if b.size == 1 else "s", n, "one has" if k == 1 else "%d have" % k, "lower" if default < 0 else "upper"),
                    "Sagebrush:optim:shortBounds")
        return np.concatenate([b, np.full(k, default)])
    if b.size != n:
        raise _err("%s has %d elements, but there %s: MATLAB's documentation doesn't say what extra bounds mean."
                   % (what, b.size, "is 1 variable" if n == 1 else "are %d variables" % n))
    return b


# ------------------------------------------------------------------ lsqlin

@_bi("lsqlin")
def lsqlin_(nargout, C, d, A=None, b=None, Aeq=None, beq=None, lb=None, ub=None, x0=None, options=None):
    """[x, resnorm, residual, exitflag, output, lambda] = lsqlin(C, d, A, b, Aeq, beq, lb, ub, x0, options): x
    minimizing norm(C*x - d) subject to lb <= x <= ub, with resnorm = norm(C*x - d)^2, residual = C*x - d and the
    Lagrange multipliers lambda (lower, upper, eqlin, ineqlin). A, b, Aeq and beq must be empty: general linear
    constraints aren't supported. x is the minimizer to rounding, with the active bounds met exactly, whatever the
    tolerances, and x0 isn't needed. exitflag 1: optimal; 0: the MaxIterations given; -2: a lower bound above an
    upper one; -8: rounding hides whether x is optimal."""
    from _packs import bounded_nnls_bvls as _bounded
    return _bounded.lsqlin(nargout, C, d, (A, b, Aeq, beq), lb, ub, x0, options)


# ------------------------------------------------------------------ linprog

_LP_OPTIMAL = "\nOptimal solution found.\n\n"
_LP_UNBOUNDED = "\nProblem is unbounded.\n\n"
_LP_INFEASIBLE = "\nNo feasible solution found.\n\nLinprog stopped because no point satisfies the constraints.\n\n"
_LP_MAX = "\nlinprog exceeded the iteration limit.\n\n"


def _mat(v, rows, cols, what):
    """a constraint matrix (rows x cols, rows unknown when None), empty as 0 x cols"""
    if v is None or (not _istext(v) and _m._isnumlike(v) and _m._numel(v) == 0):
        return np.zeros((0, cols))
    M = _md(v).astype(np.float64)
    if M.shape[1] != cols:
        if what != "A":
            raise _err("linprog: %s must have a column for each element of f (%d), not %d." % (what, cols, M.shape[1]))
        # (as observed)
        raise _err("The number of columns in A must be the same as the number of elements of f.", "optim:linprog:SizeMismatchColsOfA")
    return M


def _lp_data(v, what, inf=False):
    """an input of linprog, refused when it is complex or holds NaN, or Inf where that has no meaning"""
    if v is None or _istext(v) or not _m._isnumlike(v) or _m._numel(v) == 0:
        return v
    M = _md(v)
    if np.iscomplexobj(M) and np.any(M.imag != 0):
        raise _err("linprog: %s must be real." % what)
    if np.any(np.isnan(M)):
        raise _err("linprog: %s must not contain NaN." % what)
    if not inf and np.any(np.isinf(M)):
        raise _err("linprog: %s must not contain Inf." % what)
    return v


def _vecarg(v, n, what):
    if v is None or (not _istext(v) and _m._isnumlike(v) and _m._numel(v) == 0):
        return np.zeros(0)
    b = _md(v).T.reshape(-1).astype(np.float64)
    if b.size != n:
        raise _err("linprog: %s must have an element for each row of %s (%d), not %d." % (what, "A" if what == "b" else "Aeq", n, b.size))
    return b


@_bi("linprog")
def linprog_(nargout, f, A=None, b=None, Aeq=None, beq=None, lb=None, ub=None, options=None):
    """[x, fval, exitflag, output, lambda, sensitivity] = linprog(f, A, b, Aeq, beq, lb, ub, options): x minimizing f'*x subject
    to A*x <= b, Aeq*x = beq and lb <= x <= ub (no bounds when lb and ub are empty, as the page says), by the
    two-phase simplex method, or by the dual one from 20 variables and constraints on; lambda the Lagrange multipliers
    (lower, upper, eqlin, ineqlinLower, ineqlin), as f + A'*ineqlin + Aeq'*eqlin - lower + upper = 0;
    sensitivity (_sensitivity) for each number of f, lb, ub, b and beq the interval on which the optimal basis stays
    optimal, [] without a solution. exitflag 1: optimal; -2: no feasible point; -3: unbounded (x and fval are then
    empty)."""
    if _istext(f) or not _m._isnumlike(f):
        raise _err("linprog: f must be a numeric vector.")
    for v, what in ((f, "f"), (A, "A"), (Aeq, "Aeq"), (beq, "beq")):
        _lp_data(v, what)
    for v, what in ((b, "b"), (lb, "lb"), (ub, "ub")):
        _lp_data(v, what, inf=True)
    c = _md(f).T.reshape(-1).astype(np.float64)
    n = c.size
    Ai = _mat(A, None, n, "A")
    bi = _vecarg(b, Ai.shape[0], "b")
    Ae = _mat(Aeq, None, n, "Aeq")
    be = _vecarg(beq, Ae.shape[0], "beq")
    lo = _bound(lb, n, -np.inf, "lb")
    hi = _bound(ub, n, np.inf, "ub")
    d = _options(options, "linprog")
    display = _display(d)
    maxit = _num(d, "MaxIterations", Ai.shape[0] + Ae.shape[0] + n)
    # (a right side of Inf is no constraint, as a one-sided constraint is written; one of -Inf, a lower bound of Inf
    # and an upper bound of -Inf hold for no point)
    rows = bi != np.inf
    if np.any(bi == -np.inf) or np.any(lo == np.inf) or np.any(hi == -np.inf):
        status, x, y_ineq, y_eq, red, it = 1, None, None, None, None, 0
    else:
        A1, b1 = Ai[rows], bi[rows]
        user, final = _user_set(options, "MaxIterations"), []
        large = _large_lp(c, A1, b1, Ae, be, lo, hi, maxit if user else None, final)
        status, x, y_rows, y_eq, red, it = large or _solved(c, A1, b1, Ae, be, lo, hi, maxit, user, final)
        if status == 1 and not large:
            # (rows of very different sizes can end phase 1 too early: no feasible point only if there is none with
            # every row divided by a power of 2 near its largest coefficient either)
            r1, r2 = _row_scales(A1), _row_scales(Ae)
            if np.any(r1 != 1) or np.any(r2 != 1):
                # (a limit the user set is for both; the answer must hold for the constraints as they were given)
                again = _simplex(c, A1 / r1[:, None], b1 / r1, Ae / r2[:, None], be / r2, lo, hi, maxit - it if user else maxit, final)
                if again[0] == 3 and user or again[0] in (0, 2) and _holds(again, A1, b1, Ae, be, lo, hi):
                    status, x, y_rows, y_eq, red, more = again
                    it += more
                    if status == 0:
                        y_rows, y_eq = y_rows / r1, y_eq / r2
        if status == 0:
            y_ineq = np.zeros(bi.size)
            y_ineq[rows] = y_rows
    if status == 0:
        msg = _LP_OPTIMAL
        flag = 1.0
    elif status == 2:
        msg, flag = _LP_UNBOUNDED, -3.0
    elif status == 3:
        msg, flag = _LP_MAX, 0.0
    else:
        msg, flag = _LP_INFEASIBLE, -2.0
    _say(display, msg)
    if status != 0:
        xo, fv = _empty(), _empty()
        lam = _struct([("lower", _empty()), ("upper", _empty()), ("eqlin", _empty()), ("ineqlinLower", _empty()),
                       ("ineqlin", _empty())])
        viol = _empty()
    else:
        xo, fv = _out(x.reshape((-1, 1))), float(c @ x)
        lam = _struct([("lower", _out(red[0].reshape((-1, 1)))), ("upper", _out(red[1].reshape((-1, 1)))),
                       ("eqlin", _out(y_eq.reshape((-1, 1)))), ("ineqlinLower", _out(np.zeros((y_ineq.size, 1)))),
                       ("ineqlin", _out(y_ineq.reshape((-1, 1))))])
        v = [0.0]
        if n:
            v += [float(np.max(lo - x)), float(np.max(x - hi))]
        if Ai.shape[0]:
            v.append(float(np.max(Ai @ x - bi)))
        if Ae.shape[0]:
            v.append(float(np.max(np.abs(Ae @ x - be))))
        viol = max(v)
    if nargout <= 1:
        return xo
    out = [xo, fv, flag,
           _struct([("iterations", float(it)), ("constrviolation", viol), ("message", Char(msg.strip("\n"))),
                    ("algorithm", Char("dual-simplex-highs")), ("firstorderopt", 0.0 if status == 0 else _empty())]),
           lam]
    if nargout > 5:
        out.append(_sensitivity(c, Ai, bi, Ae, be, lo, hi, final) if status == 0 else _empty())
    return out[:nargout]


def _large_lp(c, Ai, bi, Ae, be, lo, hi, maxit, final):
    """_simplex's result by the dual simplex method of the kernels, for a problem large enough to be worth loading them;
    None if it is smaller, if they can't be had, or if the method has no answer"""
    if c.size + bi.size + be.size < 20:
        return None
    try:
        from _packs.linprog_dual_simplex import matlab
        return matlab(c, Ai, bi, Ae, be, lo, hi, maxit, final)
    except (ImportError, RuntimeError):
        return None


class SensitivityAnalysis(HandleObj):
    """linprog's sensitivity: a value whose properties can't be set"""
    _value_class = True
    _mclass = "optim.linprog.SensitivityAnalysis"

    def copy(self):
        return self

    def mset(self, name, value):
        raise _err("linprog: the property %s of the sensitivity output is read-only." % self._key(name))


def _sensitivity(c, Ai, bi, Ae, be, lo, hi, final):
    """linprog's sixth output, its properties and their columns as on the page of SensitivityAnalysis; each property is a
    structure of columns, since there are no tables here: s.EqualityRHS.LowerLimit reads the same"""
    from _packs import mip_ranging as _side
    try:
        tables, unsure = _side.sensitivity(c, Ai, bi, Ae, be, lo, hi, final)
    except _side.NoAnswer as e:
        raise _err("linprog: no sensitivity for this problem: %s." % e)
    if np.any(unsure):
        _m.warning_("linprog: rounding may have decided some of the limits in the sensitivity output.", note=True)
    s = SensitivityAnalysis()
    for name, t in tables.items():
        s.props[name] = _struct([(k, _out(t[:, i:i + 1])) for i, k in enumerate((
            "LowerLimit", "UpperLimit", "ObjectiveValueAtLowerLimit", "ObjectiveValueAtUpperLimit", "ObjectiveValueChangeRate"))])
    return s


@_bi("intlinprog")
def intlinprog_(nargout, f, intcon, A=None, b=None, Aeq=None, beq=None, lb=None, ub=None, x0=None, options=None):
    """[x, fval, exitflag, output] = intlinprog(f, intcon, A, b, Aeq, beq, lb, ub, x0, options): x minimizing f'*x subject
    to A*x <= b, Aeq*x = beq and lb <= x <= ub (no bounds when lb and ub are empty) with integers in x(intcon), by branch
    and bound. exitflag 1: optimal; 2: stopped early with a feasible point; 0: stopped without one; -2: no feasible point;
    -3: the problem without the integers is unbounded."""
    from _packs import mip_mip_branch_bound as _side
    return _side.intlinprog(nargout, f, intcon, A, b, Aeq, beq, lb, ub, x0, options)


def _allowed(size):
    """by how much a constraint may be off whose terms add up to size: 1e-9 of that size, but no more than
    ConstraintTolerance's default, unless rounding needs it"""
    return np.minimum(1e-9 * np.maximum(1.0, size), np.maximum(1e-7, 1e-12 * size))


def _satisfies(x, Ai, bi, Ae, be, lo, hi):
    """whether x satisfies Ai*x <= bi, Ae*x = be and lo <= x <= hi but for rounding: each row by itself, against the size
    of its own terms, however small. x is moved into its bounds first: with a large coefficient the least step past one
    can satisfy a row"""
    near = np.minimum(np.maximum(x, lo), hi)
    size = np.abs(near)
    return bool(np.all(np.abs(near - x) <= 1e-12 * np.maximum(1.0, size))
                and np.all(Ai @ near - bi <= 1e-12 * (np.abs(Ai) @ size + np.abs(bi)))
                and np.all(np.abs(Ae @ near - be) <= 1e-12 * (np.abs(Ae) @ size + np.abs(be))))


def _holds(res, Ai, bi, Ae, be, lo, hi):
    """whether _simplex's result is one for these constraints: its point satisfies them, and with status 2 so does every
    point in its direction"""
    if res[0] == 0:
        return _satisfies(res[1], Ai, bi, Ae, be, lo, hi)
    x, d = res[1]
    return _satisfies(x, Ai, bi, Ae, be, lo, hi) and _satisfies(
        d, Ai, 0.0 * bi, Ae, 0.0 * be, np.where(np.isfinite(lo), 0.0, lo), np.where(np.isfinite(hi), 0.0, hi))


def _row_scales(A):
    """for each row a power of 2 near its largest coefficient (1 for a row of zeros)"""
    big = np.max(np.abs(A), axis=1) if A.size else np.zeros(A.shape[0])
    return np.array([_math.ldexp(1.0, _math.frexp(v)[1] - 1) if v > 0 else 1.0 for v in big.tolist()])


def _power2(v):
    """the power of 2 at or below each v > 0; 1 for a 0"""
    return np.array([_math.ldexp(1.0, _math.frexp(t)[1] - 1) if t > 0 else 1.0 for t in v.tolist()])


def _least(g, lo, hi, size):
    """the least of g'*x over the box, as each variable's part and the bound it takes (NaN where g has rounding only,
    judged by size); a part of -Inf where that bound is infinite"""
    at = np.where(g > 0, lo, hi)
    free = np.abs(g) <= 1e-11 * size
    with np.errstate(invalid="ignore"):
        return np.where(free, 0.0, g * at), np.where(free, np.nan, at)


def _optimal(res, c, Ai, bi, Ae, be, lo, hi):
    """whether res's point satisfies the constraints and its multipliers prove that no point is cheaper: they are
    nonnegative for the rows of Ai, and the bound they give (weak duality) is the point's cost, up to 1e-9 of the size
    of the terms"""
    if not _satisfies(res[1], Ai, bi, Ae, be, lo, hi):
        return False
    x, y, z = res[1], res[2], res[3]
    if np.any(y < 0):
        return False
    left = c + Ai.T @ y + Ae.T @ z
    part, at = _least(left, lo, hi, np.abs(c) + np.abs(Ai).T @ y + np.abs(Ae).T @ np.abs(z))
    if not np.all(np.isfinite(part)):
        return False
    held = ~np.isnan(at)
    gap = np.sum(np.abs(left[held] * (x[held] - at[held]))) + np.sum(np.abs(y * (bi - Ai @ x)))
    return bool(gap <= 1e-9 * (np.abs(c) @ np.abs(x) + np.abs(bi) @ y + np.abs(be) @ np.abs(z)))


def _impossible(res, Ai, bi, Ae, be, lo, hi):
    """whether the multipliers of res's phase 1 prove that no point satisfies the constraints: with y >= 0 the rows give
    (Ai'*y + Ae'*z)'*x <= bi'*y + be'*z, and the left side is more than that everywhere in the box (Farkas's lemma)"""
    y, z = res[2], res[3]
    if y is None or np.any(y < 0):
        return False
    part, _ = _least(Ai.T @ y + Ae.T @ z, lo, hi, np.abs(Ai).T @ y + np.abs(Ae).T @ np.abs(z))
    if not np.all(np.isfinite(part)):
        return False
    return bool(np.sum(part) - bi @ y - be @ z > 1e-9 * (np.sum(np.abs(part)) + np.abs(bi) @ y + np.abs(be) @ np.abs(z)))


def _solved(c, Ai, bi, Ae, be, lo, hi, maxit, user, final):
    """_simplex's result where the constraints and the multipliers prove it.  Its tolerances are for coefficients of
    ordinary size, so where the proof fails _balanced_simplex is asked, whose answer needs the same proof.  A limit on
    the pivots that the user set is for both"""
    given = Ai, bi, Ae, be, lo, hi

    def proved(r):
        return _optimal(r, c, *given) if r[0] == 0 else _impossible(r, *given) if r[0] == 1 else r[0] == 2 and _holds(r, *given)
    first = _simplex(c, *given, maxit, final)
    if first[0] == 3 or proved(first):
        return first
    last = []
    other = _balanced_simplex(c, *given, maxit - first[5] if user else maxit, last)
    it = first[5] + other[5]
    if proved(other) or other[0] == 3 and user:
        final[:] = last  # (the basis of the result that is given)
        return other[:5] + (it,)
    if other[0] == 0 and _satisfies(other[1], *given) and (
            first[0] == 0 and (c @ other[1] < c @ first[1] or not _satisfies(first[1], *given))):
        # (neither is proved: the cheaper point of the two that satisfy the constraints)
        final[:] = last
        return other[:5] + (it,)
    # (without a feasible point linprog_ tries once more, and counts these pivots only then)
    return first[:5] + (it if first[0] != 1 else first[5],)


def _balanced_simplex(c, Ai, bi, Ae, be, lo, hi, maxit, final):
    """_simplex with each row, each column and the costs divided by a power of 2 near the geometric middle of their
    coefficients, which changes no pivot but for rounding, and with reduced costs judged by the size of their terms"""
    A = np.abs(np.vstack([Ai, Ae]))
    rs, cs = np.ones(A.shape[0]), np.ones(c.size)

    def middle(B, axis):
        # (the geometric middle of the least and the largest nonzero)
        if not B.size:
            return np.ones(B.shape[1 - axis])
        least = np.min(np.where(B > 0, B, np.inf), axis=axis)
        most = np.max(B, axis=axis)
        return _power2(np.where(most > 0, np.sqrt(np.where(most > 0, least, 1.0)) * np.sqrt(most), 0.0))
    for _ in range(3):
        k = middle(A, 1)
        A, rs = A / k[:, None], rs * k
        k = middle(A, 0)
        A, cs = A / k[None, :], cs * k
    rs = rs * (_power2(np.max(A, axis=1)) if A.size else np.ones(A.shape[0]))
    m = Ai.shape[0]
    c1 = c / cs
    cost = float(_power2(np.array([float(np.max(np.abs(c1))) if c.size else 0.0]))[0])
    status, x, y, y_eq, red, it = _simplex(c1 / cost, Ai / cs[None, :] / rs[:m, None], bi / rs[:m], Ae / cs[None, :] / rs[m:, None],
                                           be / rs[m:], lo * cs, hi * cs, maxit, final, True)
    if status == 0:
        return 0, x / cs, y * cost / rs[:m], y_eq * cost / rs[m:], (red[0] * cost * cs, red[1] * cost * cs), it
    if status == 2:
        d = x[1] / cs
        return 2, (x[0] / cs, d / (float(np.max(np.abs(d))) or 1.0)), None, None, None, it
    if status == 1 and y is not None:
        return 1, None, y / rs[:m], y_eq / rs[m:], None, it
    return status, None, None, None, None, it


def _simplex(c, Ai, bi, Ae, be, lo, hi, maxit, final, relative=False):
    """(status, x, ineqlin, eqlin, (lower, upper), iterations) for min c'x, Ai x <= bi, Ae x = be, lo <= x <= hi:
    status 0 optimal, 1 infeasible, 2 unbounded (x is then a point and a direction), 3 stopped at MaxIterations pivots. Each variable becomes nonnegative
    ones (x = lo + z, x = hi - z, or z1 - z2 when free), its other finite bounds rows, slacks make every row an equation;
    phase 1 drives artificial variables out, phase 2 minimizes, Bland's rule throughout. The last basis goes into the list
    `final`: cols, side and bound_rows as below, and the basic columns, with the artificial ones of the rows left out. With
    relative, a reduced cost counts as negative by the size of its own terms, not by a fixed one."""
    n = c.size
    cols = []  # (variable j, sign): x_j = base + sign * z
    base = np.zeros(n)
    side = np.zeros(n)  # (the bound that x_j is counted from: 1 the lower one, -1 the upper one, 0 none)
    for j in range(n):
        # (not from a bound far out, whose size would hide what the other constraints are off by: that one is a row)
        near = [(b, s) for b, s in ((lo[j], 1.0), (hi[j], -1.0)) if abs(b) <= 1e6]
        if near:
            base[j], side[j] = near[0]
            cols.append((j, side[j]))
        else:
            cols.append((j, 1.0))
            cols.append((j, -1.0))
    nz = len(cols)
    T = np.zeros((n, nz))
    for k, (j, s) in enumerate(cols):
        T[j, k] = s
    rows_ineq = [Ai @ T]
    rhs_ineq = [bi - Ai @ base]
    bound_rows = []  # (variable j, 1 for its upper bound and -1 for its lower one)
    for j in range(n):
        for s, v in ((1.0, hi[j]), (-1.0, lo[j])):
            if np.isfinite(v) and side[j] != -s:
                rows_ineq.append((s * T[j]).reshape((1, -1)))
                rhs_ineq.append(np.array([s * (v - base[j])]))
                bound_rows.append((j, s))
    Gi = np.vstack(rows_ineq) if rows_ineq else np.zeros((0, nz))
    hi_rhs = np.concatenate(rhs_ineq) if rhs_ineq else np.zeros(0)
    Ge, he = Ae @ T, be - Ae @ base
    mi, me = Gi.shape[0], Ge.shape[0]
    m = mi + me
    # (standard form: [Gi I; Ge 0] [z; s] = [hi_rhs; he], z, s >= 0; rows with a negative right side negated)
    M = np.zeros((m, nz + mi))
    M[:mi, :nz] = Gi
    M[:mi, nz:] = np.eye(mi)
    M[mi:, :nz] = Ge
    rhs = np.concatenate([hi_rhs, he])
    sgn = np.where(rhs < 0, -1.0, 1.0)
    M = M * sgn.reshape((-1, 1))
    rhs = rhs * sgn
    cz = np.concatenate([T.T @ c, np.zeros(mi)])
    N = nz + mi
    # (phase 1: artificial variables on every row)
    tab = np.hstack([M, np.eye(m), rhs.reshape((-1, 1))])
    basis = list(range(N, N + m))
    cost1 = np.concatenate([np.zeros(N), np.ones(m), [0.0]])
    it = [0]
    status = _pivot_loop(tab, basis, cost1, N + m, it, maxit, relative)
    if status == 3:
        return 3, None, None, None, None, it[0]
    if m and tab[:, -1] @ cost1[_ix(basis)] > 1e-9:
        # (each constraint by itself, against the size of its own terms: another one's large right side does not
        # excuse it.  The basic variables from the rows as given, without the pivots' rounding)
        zb = np.zeros(N + m)
        zb[_ix(basis)] = tab[:, -1]
        full = np.hstack([M, np.eye(m)])
        try:
            zb[_ix(basis)] = np.linalg.solve(full[:, _ix(basis)], rhs)
        except np.linalg.LinAlgError:
            pass
        x1 = T @ zb[:nz]
        size = np.concatenate([np.abs(Ai) @ (np.abs(x1) + np.abs(base)) + np.abs(bi),
                               [abs(x1[j]) + abs(base[j]) + abs(hi[j] if s > 0 else lo[j]) for j, s in bound_rows],
                               np.abs(Ae) @ (np.abs(x1) + np.abs(base)) + np.abs(be)])
        if np.any(np.abs(zb[N:]) > _allowed(size)):
            # (phase 1's multipliers, which show why there is none)
            try:
                y1 = np.linalg.solve(full[:, _ix(basis)].T, cost1[_ix(basis)]) * sgn
            except np.linalg.LinAlgError:
                return 1, None, None, None, None, it[0]
            k = Ai.shape[0]
            y1 = np.where(np.abs(y1) <= 1e-12 * float(np.max(np.abs(y1))), 0.0, y1)
            return 1, None, -y1[:k], -y1[mi:], None, it[0]
    # (drive the remaining artificial variables out of the basis, or drop their redundant rows)
    for r in range(m):
        if basis[r] >= N:
            cand = [k for k in range(N) if abs(tab[r, k]) > 1e-9]
            if cand:
                _pivot(tab, basis, r, cand[0])
    keep = [r for r in range(m) if basis[r] < N]
    # (the rows that others imply: those whose artificial variables stay)
    implied = {basis[r] - N for r in range(m) if basis[r] >= N}
    own = _ix([r for r in range(m) if r not in implied])
    kept = tab[_ix(keep)] if keep else np.zeros((0, tab.shape[1]))
    tab2 = np.hstack([kept[:, :N], kept[:, -1:]])
    basis2 = [basis[r] for r in keep]
    cost2 = np.concatenate([cz, [0.0]])
    status = _pivot_loop(tab2, basis2, cost2, N, it, maxit, relative)
    if status == 3:
        return 3, None, None, None, None, it[0]
    zs = np.zeros(N)
    for r, k in enumerate(basis2):
        zs[k] = tab2[r, -1]
    if status == 0 and basis2:
        off = lambda z: np.abs(M @ z - rhs) / np.maximum(np.abs(M) @ np.abs(z) + np.abs(rhs), 1e-300)
        if np.any(off(zs) > 1e-12):
            # (the pivots' rounding, from a large number in one row, has reached a row of small ones: the basic variables
            # from the constraints as given)
            zr = np.zeros(N)
            try:
                zr[_ix(basis2)] = np.linalg.solve(M[own][:, _ix(basis2)], rhs[own])
            except np.linalg.LinAlgError:
                zr[0] = np.nan
            if np.all(np.isfinite(zr)) and np.max(off(np.maximum(zr, 0.0))) < np.max(off(zs)):
                zs = np.maximum(zr, 0.0)
    x = base + T @ zs[:nz]
    if status == 2:
        # (the direction: the entering variable grows, the basic ones follow it)
        ds = np.zeros(N)
        ds[it[1]] = 1.0
        for r, k in enumerate(basis2):
            # (as in the ratio test, below 1e-12 is rounding)
            ds[k] = 0.0 if relative and abs(tab2[r, it[1]]) <= 1e-12 else -tab2[r, it[1]]
        d = T @ ds[:nz]
        return 2, (x, d / (float(np.max(np.abs(d))) or 1.0)), None, None, None, it[0]
    # (the multipliers from the final basis: y = c_B B^-1 on the original rows, B from the standard form's columns)
    b2 = _ix(basis2)
    if m == 0:
        y = np.zeros(0)
    elif len(basis2) == m and _regular(M[:, b2]):
        y = np.linalg.solve(M[:, b2].T, cz[b2])
    else:
        y = np.linalg.lstsq(M[:, b2].T, cz[b2], rcond=None)[0]
    y = y * sgn
    red_z = cz - (M * sgn.reshape((-1, 1))).T @ y if m else cz.copy()
    ineq = -y[:mi]
    y_ineq = ineq[:Ai.shape[0]]
    upper, lower = np.zeros(n), np.zeros(n)
    for k, (j, s) in enumerate(bound_rows):
        (upper if s > 0 else lower)[j] = ineq[Ai.shape[0] + k]
    for k, (j, s) in enumerate(cols):
        if side[j]:
            (lower if s > 0 else upper)[j] = red_z[k]
    final[:] = [cols, side, bound_rows, basis2 + [k for k in basis if k >= N]]
    if relative:
        # (zero up to rounding: a bound's by the size of its variable's terms, a row's where its slack is free)
        size = np.abs(c) + np.abs(Ai).T @ np.abs(y_ineq) + np.abs(Ae).T @ np.abs(y[mi:])
        lower = np.where(np.abs(lower) < 1e-12 * size, 0.0, lower)
        upper = np.where(np.abs(upper) < 1e-12 * size, 0.0, upper)
        for k in basis2:
            if nz <= k < nz + y_ineq.size:
                y_ineq[k - nz] = 0.0
        return 0, x, y_ineq, -y[mi:], (lower, upper), it[0]
    lower = np.where(np.abs(lower) < 1e-12, 0.0, lower)
    upper = np.where(np.abs(upper) < 1e-12, 0.0, upper)
    y_ineq = np.where(np.abs(y_ineq) < 1e-12, 0.0, y_ineq)
    return 0, x, y_ineq, -y[mi:], (lower, upper), it[0]


def _regular(B):
    """whether np.linalg.solve takes B: a basis of numbers of very different sizes can be singular to rounding"""
    try:
        np.linalg.solve(B, np.zeros(B.shape[0]))
        return True
    except np.linalg.LinAlgError:
        return False


def _ix(basis):
    """the basis as an integer index array (empty when there are no rows)"""
    return np.asarray(basis, dtype=np.int64)


def _pivot(tab, basis, r, k):
    tab[r] = tab[r] / tab[r, k]
    for i in range(tab.shape[0]):
        if i != r and tab[i, k] != 0:
            tab[i] = tab[i] - tab[i, k] * tab[r]
    basis[r] = k


def _pivot_loop(tab, basis, cost, ncols, it, maxit, relative=False):
    """the simplex iterations on the tableau for the costs: 0 optimal, 2 unbounded, 3 at the MaxIterations option's
    count of pivots (both phases together) (Bland's rule: the first column with a negative reduced cost enters; the
    ratio test's ties go to the smallest basic index). With 2 the entering column is it[1]"""
    while True:
        if it[0] >= maxit:
            return 3
        red = cost[:ncols] - cost[_ix(basis)] @ tab[:, :ncols] if basis else cost[:ncols].copy()
        if relative:
            size = np.abs(cost[:ncols]) + (np.abs(cost[_ix(basis)]) @ np.abs(tab[:, :ncols]) if basis else 0.0)
            enter = next((k for k in range(ncols) if red[k] < -1e-11 * size[k]), None)
        else:
            enter = next((k for k in range(ncols) if red[k] < -1e-10), None)
        if enter is None:
            return 0
        col = tab[:, enter]
        best, row = None, None
        for i in range(tab.shape[0]):
            if col[i] > 1e-12:
                ratio = tab[i, -1] / col[i]
                if best is None or ratio < best - 1e-12 or (abs(ratio - best) <= 1e-12 and basis[i] < basis[row]):
                    best, row = ratio, i
        if row is None:
            it[1:] = [enter]
            return 2
        _pivot(tab, basis, row, enter)
        it[0] += 1


# ------------------------------------------------------------------ coneprog

_CONE = []  # the class of secondordercone's objects, once one is made


@_bi("secondordercone")
def secondordercone_(nargout, A, b, d, gamma):
    """soc = secondordercone(A, b, d, gamma): the constraint norm(A*x - b) <= d'*x - gamma for coneprog, an object with these four
    properties; several make an array, soc(2) = secondordercone(...) or [soc1; soc2]"""
    import _matlab_classdef as _cd
    for v, what in ((A, "A"), (b, "b"), (d, "d"), (gamma, "gamma")):
        if _istext(v) or not _m._isnumlike(v):
            raise _err("secondordercone: %s must be numeric." % what)
        M = v.pr if type(v) is _m.Sparse else _m._farr(v)
        if np.iscomplexobj(M) and np.any(M.imag != 0):
            raise _err("secondordercone: %s must be real." % what)
        if not np.all(np.isfinite(M)):
            raise _err("secondordercone: %s must not contain NaN or Inf." % what)
    m, n = _m._dims(A)[:2]
    if len(_m._dims(A)) > 2:
        raise _err("secondordercone: A must be a matrix.")
    if _m._numel(b) != m:
        raise _err("secondordercone: the number of elements of b must be the number of rows of A (%d)." % m)
    if _m._numel(d) != n:
        raise _err("secondordercone: the number of elements of d must be the number of columns of A (%d)." % n)
    if _m._numel(gamma) != 1:
        raise _err("secondordercone: gamma must be a scalar.")
    if not _CONE:
        cls = _cd.ClassDef("optim.coneprog.SecondOrderConeConstraint", None)
        cls.props = ["A", "b", "d", "gamma"]
        _CONE.append(cls)
    return _m.Obj(_CONE[0], {"A": _m.cp(A), "b": _m.cp(b), "d": _m.cp(d), "gamma": _m.cp(gamma)})


@_bi("coneprog")
def coneprog_(nargout, *args):
    """[x, fval, exitflag, output, lambda] = coneprog(f, socConstraints, A, b, Aeq, beq, lb, ub, options), or coneprog(problem): x
    minimizing f'*x subject to norm(soc.A*x - soc.b) <= soc.d'*x - soc.gamma for each of the second-order cone constraints (made
    by secondordercone), A*x <= b, Aeq*x = beq and lb <= x <= ub. exitflag 1: optimal; 0: MaxIterations reached; -2: no
    feasible point; -3: unbounded; -7: no further progress; -10: numerically unstable (x and fval are empty for -2, -3
    and -10)."""
    from _packs import cones_socp_ipm as _side
    return _side.coneprog(nargout, args)


# ------------------------------------------------------------------ quadprog

@_bi("quadprog")
def quadprog_(nargout, *args):
    """[x, fval, exitflag, output, lambda] = quadprog(H, f, A, b, Aeq, beq, lb, ub, x0, options), or quadprog(problem):
    x minimizing 1/2*x'*H*x + f'*x subject to A*x <= b, Aeq*x = beq and lb <= x <= ub; lambda the Lagrange multipliers
    (ineqlin, eqlin, lower, upper), as H*x + f + A'*ineqlin + Aeq'*eqlin - lower + upper = 0. exitflag 1: solved; 0:
    MaxIterations reached; -2: no feasible point; -3: unbounded; -6: not convex (the algorithm
    'trust-region-reflective' finds a local minimum then); -8: no answer that passes the solver's own checks."""
    from _packs import quadprog_active_set as _side
    if len(args) == 1 and type(args[0]) is _m.Struct and _m._numel(args[0]) == 1:
        args = _side._unpack(args[0])
    if _large_qp(*args[:5], options=args[9] if len(args) > 9 else None):
        from _packs import quadprog_ipm as _side
        args = [*args, *[None] * (10 - len(args))]
    return _side.quadprog(nargout, *args)


def _large_qp(H=None, f=None, A=None, b=None, Aeq=None, options=None):
    """whether quadprog is asked of the interior point method: with the default algorithm, from 1000 variables on, or 100 if a
    matrix is sparse.  The active-set method is the more exact one, but computes with full matrices"""
    n = _m._dims(H)[0] or (0 if f is None else _m._numel(f)) if H is not None else 0
    if n < 100 or n < 1000 and not any(type(M) is _m.Sparse for M in (H, A, Aeq)):
        return False
    d = _options(options, "quadprog")["Algorithm"]
    return _istext(d) and _text(d) == "interior-point-convex"


_m._lazy_loaded(__name__)
