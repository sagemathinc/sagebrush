"""scipy.optimize.minimize's methods dogleg, trust-krylov, trust-exact for a dense Hessian, and TNC, for Sagebrush, over the
kernels of engine/algo-descent-large-unconstrained.

The three trust-region methods run in SciPy's own loop (_minimize_trust_region in lib/scipy/optimize.py), so the options, the
stopping test, the counts and the messages are SciPy's; the step of each iteration is the kernel's.  The dogleg step is
SciPy's up to rounding.  The other two are more accurate than SciPy's (trust-exact: within 1 % of the least value in the
ball, and never outside it), so a run takes about as many iterations, not the same ones.

TNC is another algorithm than SciPy's: a projected Newton method, with SciPy's arguments, result and return codes.

The arguments' checks, the messages and the return codes follow SciPy 1.18.1's scipy/optimize/_trustregion_dogleg.py,
_trustregion_krylov.py and _tnc.py (BSD 3-Clause, see NOTICE.md).
"""

import math
import sys

import numpy as np
import _algos

from scipy import optimize as _so

_AREA = "descent"
_LinAlgError = np.linalg.LinAlgError
# (the kernel's own errors)
_NO_STEP, _BAD_START = -10, -11
_NOT_FINITE = "array must not contain infs or NaNs"
# The most vectors a trust-krylov step keeps, as in the pack.  A step from fewer is still a step of descent.
_KEPT = 300


def _doubles(a):
    return np.ascontiguousarray(a, dtype=np.float64)


def _step(name, arrays, numbers, functions=()):
    got = _algos.call(_AREA, name, arrays, numbers, functions)
    if type(got) is int:
        # (what the loop answers with status 3)
        raise _LinAlgError("no step")
    p, (mu, edge, _) = got
    return p, float(mu), bool(edge)


class _Subproblem(_so._BaseQuadraticSubproblem):
    # (where f isn't a number the loop asks for the same step again and again)
    _last = None

    def solve(self, trust_radius):
        if self._last is None or self._last[0] != trust_radius:
            self._last = trust_radius, self._solve(trust_radius)
        return self._last[1]


class _Dogleg(_Subproblem):
    METHOD = "dogleg"

    def _solve(self, trust_radius):
        g, B = self.jac, self.hess
        if B.ndim != 2 or B.shape[0] != B.shape[1]:
            raise ValueError(f"Expected a square matrix or batch thereof, got a1.shape={B.shape}")
        if not np.all(np.isfinite(B)):
            raise ValueError(_NOT_FINITE)
        if len(B) != len(g):
            raise ValueError(f"incompatible dimensions ({B.shape} and {g.shape})")
        p, _, edge = _step("trust-step", (_doubles(B), _doubles(g)), (1, trust_radius, 0))
        return p, edge


def exact(m, trust_radius):
    """trust-exact's step for the model m, whose Hessian is dense"""
    B, g = m.hess, m.jac
    if len(B) != len(g):
        raise ValueError(f"incompatible dimensions ({B.shape} and {g.shape})")
    p, m.lambda_current, edge = _step("trust-step", (_doubles(B), _doubles(g)),
                                      (0, trust_radius, getattr(m, "lambda_current", 0)))
    return p, edge


class _Operator(_so.LinearOperator):
    """a Hessian that isn't an array: `whole` as the caller's function gave it"""

    def __init__(self, whole):
        super().__init__(None, whole.shape)
        self.whole = whole

    def _matvec(self, x):
        return self.whole.dot(x)


def _operator(H):
    sparse = sys.modules.get("scipy.sparse")
    if sparse is not None and sparse.issparse(H):
        return _Operator(sparse.csr_array(H))
    if isinstance(H, _so.LinearOperator) or not hasattr(H, "matvec"):
        return H
    return _Operator(H)


class _Krylov(_Subproblem):
    METHOD = "trust-krylov"
    inexact = True

    def hessp(self, p):
        if self._hessp is None and isinstance(self.hess, _so.LinearOperator):
            q = self.hess.dot(p)
        else:
            q = super().hessp(p)
        q = np.asarray(q)
        if q.shape != p.shape:
            raise ValueError(f"could not broadcast input array from shape {_so._shape_text(q)} into shape {_so._shape_text(p)}")
        return q

    def _solve(self, trust_radius):
        g = _doubles(self.jac)
        n = len(g)
        B = None
        if self._hessp is None and not isinstance(self.hess, _so.LinearOperator):
            B = self.hess
            if B.shape != (n, n):
                self.hessp(g)  # (says what is wrong)
            B = _doubles(B)
        # (the relative residual: the pack's own rule, and for inexact=False SciPy's number)
        tol = min(0.1, float(np.sqrt(self.jac_mag))) if self.inexact else 1e-8
        kept = min(n, _KEPT)
        # fewer vectors where there is no room for as many
        while kept > 10:
            try:
                _algos.room(_AREA, "trust-krylov", (n, 0 if B is None else n * n), (trust_radius, tol, kept, 0))
                break
            except MemoryError:
                kept //= 2
        p, _, edge = _step("trust-krylov", (g, B), (trust_radius, tol, kept, not self.inexact),
                           (lambda v: _doubles(self.hessp(v.reshape(-1))),))
        return p, edge


class _KrylovExact(_Krylov):
    inexact = False


def _in_doubles(x0, jac):
    # (SciPy asks for f at a float32 x0 in single precision; here all is in doubles)
    x0 = np.asarray(x0)
    if x0.dtype.kind == "f":
        x0 = x0.astype(np.float64)

    def gradient(x, *args):
        g = np.atleast_1d(np.asarray(jac(x, *args)))
        return g.astype(np.float64) if g.dtype.kind == "f" else g
    return x0, gradient


def dogleg(fun, x0, args=(), jac=None, hess=None, **options):
    if jac is None:
        raise ValueError("Jacobian is required for dogleg minimization")
    if not callable(hess):
        raise ValueError("Hessian is required for dogleg minimization")
    x0, jac = _in_doubles(x0, jac)
    return _so._minimize_trust_region(fun, x0, args=args, jac=jac, hess=hess, subproblem=_Dogleg, **options)


def krylov(fun, x0, args=(), jac=None, hess=None, hessp=None, inexact=True, **options):
    if jac is None:
        raise ValueError("Jacobian is required for trust region ", "exact minimization.")
    if hess is None and hessp is None:
        raise ValueError("Either the Hessian or the Hessian-vector product is required for Krylov trust-region minimization")
    x0, jac = _in_doubles(x0, jac)
    differences = [0]
    if callable(hess):
        given = hess

        def hess(x, *args):
            return _operator(given(x, *args))
    elif callable(hessp):
        hess = None
    elif isinstance(hess, str) and hess in ("2-point", "3-point"):
        hessp, hess = _by_differences(jac, hess == "3-point", differences), None
    r = _so._minimize_trust_region(fun, x0, args=args, jac=jac, hess=hess, hessp=hessp,
                                   subproblem=_Krylov if inexact else _KrylovExact, **options)
    r.njev += differences[0]
    if isinstance(r.get("hess"), _Operator):
        r.hess = r.hess.whole
    return r


def _by_differences(jac, central, count):
    """the product of the Hessian with a vector, by differences of the gradient"""
    eps = np.finfo(float).eps
    at = [None, None]

    def hessp(x, p, *args):
        size = float(np.linalg.norm(p))
        if size == 0:
            return np.zeros_like(p)
        h = eps ** (1 / 3 if central else 1 / 2) * max(1.0, float(np.linalg.norm(x))) / size
        if central:
            count[0] += 2
            return (jac(x + h * p, *args) - jac(x - h * p, *args)) / (2 * h)
        if at[0] is None or not np.array_equal(at[0], x):
            count[0] += 1
            at[:] = np.copy(x), jac(np.copy(x), *args)
        count[0] += 1
        return (jac(x + h * p, *args) - at[1]) / h
    return hessp


_CODES = {-1: "Infeasible (lower bound > upper bound)",
          0: "Local minimum reached (|pg| ~= 0)",
          1: "Converged (|f_n-f_(n-1)| ~= 0)",
          2: "Converged (|x_n-x_(n-1)| ~= 0)",
          3: "Max. number of function evaluations reached",
          4: "Linear search failed",
          5: "All lower bounds are equal to the upper bounds",
          6: "Unable to progress"}


def tnc(fun, x0, args=(), jac=None, bounds=None, eps=1e-8, scale=None, offset=None, mesg_num=None, maxCGit=-1, eta=-1,
        stepmx=0, accuracy=0, minfev=0, ftol=-1, xtol=-1, gtol=-1, rescale=-1, disp=False, callback=None,
        finite_diff_rel_step=None, maxfun=None, workers=None, **unknown_options):
    """minimize(method="TNC") by the pack's projected Newton method.

    scale holds the unit of each variable, in which the end is judged, as in SciPy: gtol is for the gradient, and xtol for a step,
    in these units (upper - lower where both bounds are there, else 1 + |x0|); a variable with the scale 0 stays where it is.
    Where nothing is said of gtol and xtol, a small gradient at the start makes gtol smaller, and a short step isn't believed
    before the search without that test has found nothing lower.
    offset, eta, stepmx, minfev and rescale steer SciPy's iteration, not its answer: they are accepted and not used."""
    _so._check_unknown_options(unknown_options)
    x0 = np.atleast_1d(np.asarray(x0)).astype(np.float64).reshape(-1)
    n = len(x0)
    if bounds is None:
        bounds = [(None, None)] * n
    if len(bounds) != n:
        raise ValueError("length of x0 != length of bounds")
    lo, hi = (_doubles(b) for b in _so.old_bound_to_new(bounds))
    if maxfun is None:
        maxfun = max(100, 10 * n)
    accuracy = accuracy if accuracy > np.finfo(float).eps else float(np.sqrt(np.finfo(float).eps))
    default_g, default_x = gtol < 0, xtol < 0
    gtol = 1e-2 * float(np.sqrt(accuracy)) if default_g else gtol
    xtol = float(np.sqrt(np.finfo(float).eps)) if default_x else xtol
    ftol = max(ftol, 0)
    feasible = not np.any(lo > hi)
    if feasible and callable(jac):
        # (with differences a start outside its bounds is an error, as in SciPy)
        x0 = np.clip(x0, lo, hi)
    if offset is not None and np.size(offset) != n or scale is not None and np.size(scale) != n:
        raise ValueError("tnc: vector sizes must be equal")
    if scale is None:
        with np.errstate(over="ignore"):
            scale = np.where(np.isfinite(hi - lo), hi - lo, 1 + np.abs(x0))
    else:
        scale = np.abs(np.asarray(scale, dtype=np.float64).reshape(-1))
        if not np.all(np.isfinite(scale)):
            raise ValueError("tnc: scale must be finite")
    sf = _so._prepare_scalar_function(fun, x0, jac=jac, args=args, epsilon=eps, finite_diff_rel_step=finite_diff_rel_step,
                                      bounds=(lo, hi), workers=workers)
    if feasible:
        lo, hi = np.where(scale == 0, x0, lo), np.where(scale == 0, x0, hi)
    # (powers of 2, so that no digit of x is lost)
    whole = np.array([math.ldexp(1.0, math.frexp(s)[1] - 1) if s > 0 else 1.0 for s in scale.tolist()])
    asked = 0

    def gradient_at(x):
        g = np.asarray(sf.grad(x))
        if g.shape != (n,):
            raise ValueError("tnc: gradient must have shape (len(x0),)")
        return _doubles(g)

    def below(f, than):
        return f < than - 1e-9 * abs(than)

    def run(x, f, unit):
        """the kernel from x on, with the variables in these units: x, f, the gradient, iterations, status"""
        plain = bool(np.all(unit == 1))

        def value(X):
            nonlocal asked
            asked += 1
            return _doubles([sf.fun(X[0] if plain else X[0] * unit)])

        def gradient(X):
            return gradient_at(X[0]) if plain else _doubles(gradient_at(X[0] * unit) * unit)

        def each(X):
            callback(X[0] * unit)
            return np.zeros(1)

        def kernel(x, xtol, most):
            got = _algos.call(_AREA, "projected-newton", (_doubles(x / unit), _doubles(lo / unit), _doubles(hi / unit)),
                              (least, ftol, xtol, max(most, 1), max(maxCGit, 1) if maxCGit >= 0 else 0, callback is not None),
                              (value, gradient, each))
            if type(got) is int:
                raise ValueError("TNC: the kernel refused the problem")
            z, g, (f, nit, status, _) = got
            return z * unit, f, g / unit, int(nit), int(status)

        def further(x, f, xtol):
            """from a point that may be the end: more than twice the values of f so far only where there is something lower"""
            nit = 0
            while True:
                new = kernel(x, xtol, min(maxfun - asked, 2 * asked + 20))
                nit += new[3]
                short = new[4] == 3 and asked < maxfun
                if not short or not below(new[1], f):
                    return *new[:3], nit, 5 if short else new[4]
                x, f = new[:2]

        new = kernel(x, xtol, maxfun) if asked == 0 else further(x, f, xtol)
        if new[4] == 2 and default_x and asked < maxfun:
            # (1e-8 is no short step for a variable of the size 1e-8)
            on = further(*new[:2], 0.0)
            lower = below(on[1], new[1])
            nit = new[3] + on[3]
            if lower:
                new = on
            # (a search that ran out of calls has confirmed nothing: then the gradient decides)
            sure = on[4] != 3 or np.max(inward(*new[:3:2], near)) <= least and np.max(inward(*new[:3:2], whole)) <= gtol
            new = (*new[:3], nit, 3 if not sure else on[4] if lower and on[4] not in (3, 5) else 2)
        return new

    def inward(x, g, unit):
        """the largest component of the gradient in these units, without what pushes against a bound"""
        z = x / unit
        return np.abs(z - np.clip(z - g * unit, lo / unit, hi / unit))

    x, f, g, nit = x0, sf.fun(x0), gradient_at(x0), 0
    kind, unbounded = type(f), False
    if not feasible:
        status = -1
    elif n and np.all(lo == hi):
        status = 5
    elif np.isnan(f) or f == np.inf:
        status = 4
    elif not np.all(np.isfinite(g)):
        status = 6
    else:
        # First with the variables as they are, but for those in a narrow box: so a box that is only there to be safe does no
        # harm.  But where x is of the size 1e7, a gradient of 1e-7 is a large one.  So then in the units of `scale`, and in turn
        # for as long as the one finds something lower than the other.
        near = np.where(np.isfinite(hi - lo), np.minimum(1.0, whole), 1.0)
        least = gtol * min(1.0, float(np.max(inward(x, g, near)))) if default_g else gtol
        x, f, g, nit, status = run(x0, f, near)
        unit = near
        while status != 3 and status != 6:
            pg = inward(x, g, whole)
            if np.max(pg) <= gtol or np.sum(pg) <= 1e-8 * abs(f):
                break
            if asked >= maxfun:
                status = 3
                break
            unit = whole if unit is near else near
            new = run(x, f, unit)
            nit += new[3]
            lower = below(new[1], f)
            if lower or new[1] <= f and new[4] < 3:
                x, f, g, _, status = new
            if not lower:
                if new[4] == 3:
                    # (the gradient is large in these units, and there are no calls left to see whether f gets lower)
                    status = 3
                break
        if status in (4, 5) and np.max(inward(x, g, near)) <= gtol:
            status = 0
        elif status == 5:
            # f no longer changes by more than its rounding.  With a gradient that is small beside f, as near a minimum where the
            # rounding of f or of its differences hides the rest, that is convergence; with a large one it isn't.
            status = 1 if np.max(inward(x, g, near)) <= 1e-5 * max(1, abs(f)) else 6
        elif status == 6:
            unbounded, status = True, 4
        # (a number of the type that the function gave)
        f = kind(f) if kind is float else np.float64(f)
    message = "The function has no lower bound" if unbounded else _CODES[status]
    if mesg_num if mesg_num is not None else disp:
        print("tnc: " + message)
    return _so.OptimizeResult(x=x, fun=f, jac=g, nfev=sf.nfev, nit=nit, status=status, message=message,
                              success=-1 < status < 3)


def fmin_tnc(func, x0, fprime, args, approx_grad, bounds, epsilon, scale, offset, messages, maxCGit, maxfun, eta, stepmx,
             accuracy, fmin, ftol, xtol, pgtol, rescale, disp, callback):
    if approx_grad:
        jac = None
    elif fprime is None:
        func = _so.MemoizeJac(func)
        jac = func.derivative
    else:
        jac = fprime
    r = tnc(func, x0, args, jac, bounds, epsilon, scale, offset, messages if disp is None else disp, maxCGit, eta, stepmx,
            accuracy, fmin, ftol, xtol, pgtol, rescale, False, callback, maxfun=maxfun)
    return r["x"], r["nfev"], r["status"]
