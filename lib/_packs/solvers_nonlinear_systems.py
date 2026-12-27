"""scipy.optimize's newton_krylov, broyden1 and anderson, and the methods of root of the same names, over the kernels of
engine/algo-solvers-nonlinear-systems.

Arguments, checks, messages, the tests for the end and the results are those of SciPy 1.18.1 (scipy/optimize/_nonlin.py and
_root.py, BSD 3-Clause, see NOTICE.md).  The steps are the kernels' own, so x agrees with SciPy's within the tolerances
asked for and not in every digit, and where there are several roots another one may be found:

- newton_krylov: Newton's method with GMRES(100), GMRES(30) above 100,000 variables, or GMRES(inner_maxiter) for
  method='gmres', in the place of LGMRES, restarted until the linear system is solved well enough for the next step; outer_k has no effect.
- broyden1: Broyden's good method.  Without max_rank, and up to _WHOLE variables, it starts from the Jacobian by differences and
  not from -1/alpha; else it keeps max_rank updates (20 by default) and starts again when they are used up (every
  reduction_method).
- anderson: Anderson mixing of the last M steps; ill-conditioned ones are dropped, in the place of the regularization w0.

Every search is globalized by step control, whatever line_search says.  A search that can't go on ends at once with
NoConvergence, and not only after maxiter steps.  F gets float64 while it searches.  x is float64 too,
or in the type of a narrower start if F keeps that type and x is a solution there as well.
"""

import sys
import warnings
from operator import index

import numpy as np

from scipy.optimize import NoConvergence, OptimizeResult, _check_unknown_options, _unsupported

_AREA, _SOLVE, _FIXED = "solvers", "nonlinear-systems", "nonlinear-systems-fixed-point"
_BROYDEN, _LIMITED, _KRYLOV = 0, 1, 2
_NAN = float("nan")
# up to this many variables Broyden's method keeps the whole matrix: n more values of F, and n^2 numbers
_WHOLE = 1000
# up to this many variables GMRES keeps 100 vectors, beyond that 30
_LONG = 100_000

_FOUND = "A solution was found at the specified tolerance."
_LIMIT = "The maximum number of iterations allowed has been reached."
_STUCK = "No solution was found: no step from the last point makes the residual smaller."


def _inexact(x, what):
    """x as SciPy takes it: an array of floats"""
    x = np.asarray(x)
    if x.dtype.kind == "c":
        _unsupported(f"a complex {what} of a nonlinear system")
    return x if x.dtype.kind == "f" else np.asarray(x, dtype=np.float64)


def _maxnorm(x):
    return np.absolute(x).max()


class _Search:
    """What SciPy's nonlin_solve does around a Jacobian approximation: the start, the report of every step, the end."""

    def __init__(self, F, x0, iter, verbose, maxiter, f_tol, f_rtol, x_tol, x_rtol, tol_norm, line_search, callback):
        self.F, self.iter, self.verbose, self.callback = F, iter, verbose, callback
        self.norm = _maxnorm if tol_norm is None else tol_norm
        self.f_tol = np.finfo(np.float64).eps ** (1. / 3) if f_tol is None else f_tol
        self.f_rtol, self.x_tol, self.x_rtol = (np.inf if t is None else t for t in (f_rtol, x_tol, x_rtol))
        self.like = _inexact(x0, "start")
        self.wrap = getattr(x0, "__array_wrap__", None) if type(x0) is not np.ndarray else None
        self.x = np.array(self.like, dtype=np.float64).reshape(-1)
        self.n = self.x.size
        self.f = self.value(self.x)
        if not (np.isfinite(self.x).all() and np.isfinite(self.f).all()):
            raise ValueError("array must not contain infs or NaNs")
        if maxiter is None:
            maxiter = iter + 1 if iter is not None else 100 * (self.n + 1)
        if line_search not in (None, True, False, "armijo", "wolfe"):
            raise ValueError("Invalid line search")
        self.most = max(0, index(maxiter))
        self.steps, self.checks, self.status = 0, 0, 0
        self.f0 = None
        self.dx = np.full(self.n, np.inf)

    def shaped(self, x):
        x = np.reshape(np.asarray(x), self.like.shape)
        return x if self.wrap is None else self.wrap(x)

    def value(self, x):
        """F at a flat x, flat"""
        f = _inexact(self.F(self.shaped(x)), "value")
        return np.array(f, dtype=np.float64).reshape(-1)

    def square(self, f):
        if f.size != self.n:
            raise ValueError(f"operands could not be broadcast together with shapes ({self.n},) ({f.size},) ")
        return f

    def small(self, f, x, dx_norm):
        """SciPy's test for the end"""
        f_norm = self.norm(f)
        if f_norm == 0:
            return True
        with np.errstate(divide="ignore", invalid="ignore"):
            return bool(f_norm <= self.f_tol and np.float64(f_norm) / self.f_rtol <= self.f0
                        and dx_norm <= self.x_tol and np.float64(dx_norm) / self.x_rtol <= self.norm(x))

    def check(self):
        """0 to go on, 1 for a solution, 2 for the end of `iter` steps"""
        self.checks += 1
        f_norm = self.norm(self.f)
        if self.f0 is None:
            self.f0 = f_norm
        if self.iter is not None and f_norm != 0:
            return 2 if self.checks > self.iter else 0
        return int(self.small(self.f, self.x, self.norm(self.dx)))

    def step(self, x, f, factor):
        """a step was taken; whether to stop there"""
        self.dx = (x - self.x) / factor
        self.x, self.f = x, f
        if self.callback:
            self.callback(x.copy(), f.copy())
        if self.verbose:
            sys.stdout.write(f"{self.steps}:  |F(x)| = {self.norm(f):g}; step {factor:g}\n")
            sys.stdout.flush()
        self.steps += 1
        self.status = self.check()
        return self.status != 0

    def target(self):
        """the residual that ends the search, for the kernel; 0 where only `step` can tell"""
        if self.iter is not None or self.norm is not _maxnorm or self.x_tol != np.inf or self.x_rtol != np.inf:
            return 0.0
        t = min(self.f_tol, self.f_rtol * self.f0 if self.f_rtol != np.inf else np.inf)
        # (a start that is good enough already gets one step all the same, as in SciPy)
        return float(t) if 0 <= t < self.f0 else 0.0

    def run(self, solve):
        """the search; `solve` calls the kernel and returns the reason it gave up"""
        self.message = _LIMIT
        if self.most > 0:
            self.status = self.check()
            if self.status == 0:
                reason = solve(self)
                if self.status == 0 and reason not in (3, 4):
                    self.message = _STUCK
                    if self.iter is None:
                        self.status = int(self.last())
        if self.status == 1:
            self.message = _FOUND
        return self

    def last(self):
        """whether the point where no step lowers the residual is a solution, as it is where the residual is all rounding: it
        must be small enough, and so must the step that Newton's method would take next"""
        if not self.small(self.f, self.x, 0.0):
            return False
        if self.x_tol == np.inf and self.x_rtol == np.inf:
            return True
        import _algos
        r = _algos.call(_AREA, _SOLVE, (self.x,), (_KRYLOV, float(np.abs(self.f).max()), 0, 30, _NAN, False, False, True),
                        (lambda X: self.square(self.value(X[0])),))
        size = r[2][2]
        return bool(np.isfinite(size)) and self.small(self.f, self.x, self.norm(np.full(self.n, size)))

    def answer(self):
        """x, and self.f to go with it.  Rounded to the type of a float32 start x is another point, with another residual: that one
        is the answer only if F keeps the type (else SciPy's x is float64 too) and if it is as good.  So too the start itself, where no
        step was made: F has seen it in float64."""
        x = self.x.astype(self.like.dtype)
        if x.dtype != np.float64:
            f = _inexact(self.F(self.shaped(x)), "value").reshape(-1)
            if f.dtype == np.float64 or self.status == 1 and self.iter is None and not self.small(f, x, 0.0):
                x = self.x
            else:
                self.f = np.array(f, dtype=np.float64)
        return self.shaped(x)


def _call(s, kernel, numbers, functions):
    """a kernel's run for the search s: the kernel's reason for the end"""
    import _algos
    r = _algos.call(_AREA, kernel, (s.x,), numbers, functions)
    return int(r[2][0]) if len(r) else 0


_YES, _NO = np.ones(1), np.zeros(1)


def _steps(s):
    n = s.n
    return lambda X: _YES if s.step(X[0, :n].copy(), X[0, n:2 * n].copy(), float(X[0, 2 * n])) else _NO


# (the parameters of SciPy's linear solvers, that inner_... may name; those of _KNOWN do something here)
_INNER = {"lgmres": ("A", "b", "x0", "rtol", "atol", "maxiter", "M", "callback", "inner_m", "outer_k", "outer_v", "store_outer_Av",
                     "prepend_outer_v"),
          "gmres": ("A", "b", "x0", "rtol", "atol", "restart", "maxiter", "M", "callback", "callback_type")}
_KNOWN = {"lgmres": ("rtol", "inner_m"), "gmres": ("rtol", "restart")}


def krylov_jacobian(rdiff=None, method="lgmres", inner_maxiter=20, inner_M=None, outer_k=10, **kw):
    if not isinstance(method, str) or method in ("bicgstab", "cgs", "minres", "tfqmr"):
        if not callable(method) and not isinstance(method, str):
            raise TypeError(f"{method!r} is not a callable object")
        _unsupported("newton_krylov with a method other than 'lgmres' and 'gmres'")
    if method not in _INNER:
        raise TypeError(f"{method!r} is not a callable object")
    inner = {}
    for key, value in kw.items():
        if not key.startswith("inner_"):
            raise ValueError(f"Unknown parameter {key}")
        if key[6:] not in _INNER[method]:
            from difflib import get_close_matches
            near = get_close_matches(key[6:], _INNER[method], n=1)
            warnings.warn(f"Option '{key}' is invalid for the inner method: {method}. It will be ignored."
                          "Please check inner method documentation for valid options."
                          + (f" Did you mean '{near[0]}'?" if near else ""), UserWarning, stacklevel=4)
        elif key[6:] not in _KNOWN[method]:
            _unsupported(f"newton_krylov with {key}")
        else:
            inner[key[6:]] = value
    vectors = index(inner.get("inner_m", 0) if method == "lgmres" else inner.get("restart", inner_maxiter))
    if vectors < (0 if method == "lgmres" and "inner_m" not in inner else 1):
        raise ValueError("newton_krylov needs at least one inner iteration")
    linear = inner.get("rtol", _NAN)
    if linear == linear and not 0 <= linear < 1:
        raise ValueError("inner_rtol must be in [0, 1)")

    def solve(s):
        n = s.n
        if s.f.size != n:
            raise ValueError(f"expected square matrix, but got shape=({(s.f.size, n)},)")
        operator = None
        if inner_M is not None:
            if hasattr(inner_M, "setup"):
                inner_M.setup(s.x.copy(), s.f.copy(), s.value)
            from scipy.sparse.linalg import aslinearoperator
            operator = aslinearoperator(inner_M)
            if operator.shape != (n, n):
                raise ValueError("matrix and preconditioner have different shapes")

        def precondition(X):
            return np.array(operator.matvec(X[0, n:].copy()), dtype=np.float64).reshape(-1)

        def product(X):
            # (SciPy's difference for a step of the caller's)
            v = X[0, n:]
            size = np.linalg.norm(v)
            if size == 0:
                return np.zeros(n)
            h = rdiff * max(1, abs(s.x).max()) / max(1, abs(s.f).max()) / size
            return (s.square(s.value(s.x + h * v)) - s.f) / h

        report = _steps(s)

        def step(X):
            end = report(X)
            if hasattr(inner_M, "update"):
                inner_M.update(s.x.copy(), s.f.copy())
            return end

        return _call(s, _SOLVE, (_KRYLOV, s.target(), s.most, min(vectors or (100 if n <= _LONG else 30), n), linear, inner_M is not None, rdiff is not None, False),
                     (lambda X: s.square(s.value(X[0])), precondition, product, step))
    return solve


def _no_more(name, kw):
    for key in kw:
        raise TypeError(f"{name}.__init__() got an unexpected keyword argument '{key}'")


def broyden_first(alpha=None, reduction_method="restart", max_rank=None, **kw):
    _no_more("BroydenFirst", kw)
    if not isinstance(reduction_method, str):
        reduction_method = reduction_method[0]
    if reduction_method not in ("svd", "simple", "restart"):
        raise ValueError(f"Unknown rank reduction method '{reduction_method}'")
    if max_rank is not None and max_rank != np.inf:
        max_rank = index(max_rank)
        if max_rank < 1:
            raise ValueError("max_rank must be at least 1")
    else:
        max_rank = None

    def solve(s):
        s.square(s.f)
        whole = max_rank is None and s.n <= _WHOLE
        return _call(s, _SOLVE, (_BROYDEN if whole else _LIMITED, s.target(), s.most, min(max_rank or 20, 2 * s.n + 10, s.most), _NAN, False, False, False),
                     (lambda X: s.square(s.value(X[0])), None, None, _steps(s)))
    return solve


def anderson_mixing(alpha=None, w0=0.01, M=5, **kw):
    _no_more("Anderson", kw)
    memory = index(M)
    if memory < 0:
        raise ValueError("M must not be negative")

    def mixing(s):
        """the a with the least |F + a J F|, J F by a difference: it has the sign that F needs.  SciPy's guess where there is none"""
        size = np.linalg.norm(s.f)
        h = 1e-7 * max(np.linalg.norm(s.x), 1) / size
        d = (s.square(s.value(s.x + h * s.f)) - s.f) / h
        dd = float(d @ d)
        most = 0.5 * max(np.linalg.norm(s.x), 1) / size
        # (J F = 0, or at a right angle to F but for rounding)
        if not (0 < dd < np.inf and abs(float(d @ s.f)) > 1e-8 * np.sqrt(dd) * size):
            return most
        return min(max(-float(d @ s.f) / dd, -most), most)

    def solve(s):
        s.square(s.f)
        n = s.n
        a = mixing(s) if alpha is None else float(alpha)
        near = [s.f]

        def image(X):
            near[0] = s.square(s.value(X[0].copy()))
            return X[0] + a * near[0]

        def step(X):
            # (the point reached is the last one where F was asked)
            return _YES if s.step(X[0, :n].copy(), near[0], float(X[0, 2 * n])) else _NO

        return _call(s, _FIXED, (0.0, s.most, memory), (image, None, None, step))
    return solve


def solve(F, x0, jacobian, iter, verbose, maxiter, f_tol, f_rtol, x_tol, x_rtol, tol_norm, line_search, callback):
    s = _Search(F, x0, iter, verbose, maxiter, f_tol, f_rtol, x_tol, x_rtol, tol_norm, line_search, callback).run(jacobian)
    if s.status == 0:
        raise NoConvergence(s.answer())
    return s.answer()


_JACOBIANS = {"krylov": krylov_jacobian, "broyden1": broyden_first, "anderson": anderson_mixing}


def root(fun, x0, args, method, jac, tol, callback, options):
    """scipy.optimize.root with one of these methods; jac is only looked at to know what fun returns"""
    meth = method.lower()
    calls = 0
    options = dict(options or {})
    if tol is not None:
        for name, value in (("xtol", tol), ("xatol", np.inf), ("ftol", np.inf), ("fatol", np.inf)):
            options.setdefault(name, value)
    if jac is not None:
        warnings.warn(f"Method {method} does not use the jacobian (jac).", RuntimeWarning, stacklevel=4)

    def f(x):
        nonlocal calls
        calls += 1
        y = fun(x, *args)
        return y[0] if args and jac is True else y

    def take(nit=None, disp=False, maxiter=None, ftol=None, fatol=None, xtol=None, xatol=None, tol_norm=None, line_search="armijo",
             jac_options=None, **unknown):
        _check_unknown_options(unknown)
        jacobian = _JACOBIANS[meth](**(jac_options or {}))
        return _Search(f, x0, nit, disp, maxiter, fatol, ftol, xatol, xtol, tol_norm, line_search, callback).run(jacobian)

    s = take(**options)
    return OptimizeResult(x=s.answer(), method=meth, nit=min(s.checks, s.most), fun=s.f, status=1 if s.status == 1 else 2, success=s.status == 1,
                          message=s.message, nfev=calls)
