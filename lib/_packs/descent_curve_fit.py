"""scipy.optimize.curve_fit for Sagebrush, over the kernel of engine/algo-descent-curve-fit.

The arguments, their checks and messages, and the result are those of SciPy 1.18.1's scipy/optimize/_minpack_py.py
(BSD 3-Clause, see NOTICE.md).  Two ways lead to the parameters:

* The kernel's search, for least squares and SciPy's losses but arctan, wherever no option is meant for one algorithm.
  Its answer is taken only if its own test at the end shows a stationary point at which the data determine every parameter,
  and the second differences of the sum there show no way down (_way_down): a maximum or a saddle point is left, and the
  search goes on.
* SciPy's algorithms (scipy/_minpack.py and _lsq.py) for everything else: an option of theirs (epsfcn, diag ...), a small
  maxfev or max_nfev, and every fit that the first way doesn't settle, so that such a fit ends as it does in SciPy.  (Of
  trf there is a part only, and dogbox is missing: there such a fit is a RuntimeError, or what the caller's function raised.)

Where this differs from SciPy: the parameters agree to the digits the data give, not to the last bit; the covariance is made
from better derivatives; a fit that SciPy gives up may succeed; and with full_output, nfev is the number of calls of f that
were made, all of them (SciPy leaves out those for differences with trf and dogbox), ier is 1 and mesg says what the
kernel's test found.  Where there are several minima, the one that is found from a start need not be the one SciPy finds from
there; neither is more often the lower one.
"""

import warnings

import numpy as np

from scipy.optimize import Bounds, OptimizeWarning, approx_derivative, wrapped_inspect_signature


class _Leave(Exception):
    """the kernel's search is given up, for SciPy's"""


def _transformed(transform, r):
    from scipy.linalg import solve_triangular
    if transform is None:
        return r
    if transform.size == 1 or transform.ndim == 1:
        return transform * r
    return solve_triangular(transform, r, lower=True)


def _wrap_jac(jac, xdata, transform):
    def jac_wrapped(params):
        J = jac(xdata, *params)
        if transform is None:
            return J
        if transform.ndim == 1:
            return transform[:, np.newaxis] * np.asarray(J)
        return _transformed(transform, np.asarray(J))
    return jac_wrapped


def _once(f):
    """f, which remembers its value at the first point for as long as that is asked for: both algorithms begin with it twice"""
    first = None
    looking = True

    def _memoized_func(params):  # (the name is in a message)
        nonlocal first, looking
        if looking and first is not None:
            if np.all(first[0] == params):
                return first[1]
            looking = False
        value = f(params)
        if first is None:
            first = np.copy(params), value
        return value
    return _memoized_func


def _start(lb, ub):
    p0 = np.ones_like(lb)
    lo, hi = np.isfinite(lb), np.isfinite(ub)
    p0[lo & hi] = 0.5 * (lb[lo & hi] + ub[lo & hi])
    p0[lo & ~hi] = lb[lo & ~hi] + 1
    p0[~lo & hi] = ub[~lo & hi] - 1
    return p0


def _parameters(f):
    kinds = [p.kind for p in wrapped_inspect_signature(f).parameters.values()]
    return sum(k in (k.POSITIONAL_OR_KEYWORD, k.POSITIONAL_ONLY) for k in kinds)


def _has_nan(a, nan_policy):
    found = a.dtype.kind in "fc" and a.size > 0 and bool(np.isnan(a).any())
    if found and nan_policy == "raise":
        raise ValueError("The input contains nan values")
    return found


def _pseudo_inverse(J):
    """(J'J)^+, as SciPy takes it for the methods trf and dogbox"""
    from scipy.linalg import svd
    _, s, VT = svd(J, full_matrices=False)
    s = s[s > np.finfo(float).eps * max(J.shape) * s[0]]
    VT = VT[:s.size]
    return np.dot(VT.T / s**2, VT)


_LIMIT = "The maximum number of function evaluations is exceeded."
_UNCERTAIN = "the search from this start ended at no certain minimum, or the data don't determine every parameter"
_LOSSES = {"linear": 0, "soft_l1": 1, "huber": 2, "cauchy": 3}


def _asked(method, options, p0):
    """what the options mean to the kernel: the most evaluations (inf: nothing said), the loss and its scale; or None if one
    of them is for SciPy's algorithms alone, or wrong, which they say"""
    from scipy._lsq import EPS, check_x_scale

    def real(v):
        return isinstance(v, (int, float, np.integer, np.floating)) and not isinstance(v, bool)

    limit = options.get("maxfev")
    if method == "lm":
        if options and (len(options) > 1 or limit is None):
            return None
    else:
        # (the kernel goes on to the last digits the data give, whatever the tolerances, and finds the scales itself)
        if not options.keys() <= {"maxfev", "max_nfev", "ftol", "xtol", "gtol", "x_scale", "loss", "f_scale", "verbose",
                                 "tr_solver"} or len(options.keys() & {"maxfev", "max_nfev"}) > 1:
            return None
        # (verbose and tr_solver: as if they weren't there)
        if options.get("verbose", 0) != 0 or options.get("tr_solver") not in (None, "exact"):
            return None
        limit = options.get("max_nfev", limit)
        tolerances = [options.get(k, 1e-8) for k in ("ftol", "xtol", "gtol")]
        if not all(t is None or real(t) and t >= EPS for t in tolerances) or tolerances == [None] * 3:
            return None
        try:
            check_x_scale(options.get("x_scale"), p0, method)
        except ValueError:
            return None
    loss, scale = options.get("loss", "linear"), options.get("f_scale", 1.0)
    if not isinstance(loss, str) or loss not in _LOSSES or loss != "linear" and not (real(scale) and 0 < scale < np.inf):
        return None
    if limit is None:
        limit = np.inf
    elif not isinstance(limit, (int, np.integer)) or isinstance(limit, bool) or limit <= 0:
        # (0 and less have a meaning of their own there, or a message)
        return None
    return limit, loss, 1.0 if loss == "linear" else scale


def _watched(cost, c0, lower):
    """the function cost, whose values below c0 by more than rounding go to the list `lower` with their points, the lowest last"""
    least = c0 - 1e-9 * abs(c0)

    def look(p):
        nonlocal least
        c = cost(p)
        if c < least:
            least = c
            lower.append((c, p))
        return c
    return look


def _descend(look, at, c0, steps):
    """looks at the points at(t d) for the d in `steps` and t = 1, 2, 4 ..., as long as the cost falls"""
    for d in steps:
        last = c0
        for k in range(60):
            c = look(at(2.0**k * d))
            if not c < last:
                break
            last = c


def _way_down(cost, x, J, r, gradient, lb, ub, lower):
    """To `lower` (see _watched) the points with a lower cost if x, where the gradient is 0, is no minimum, or if such are met on the
    way.  J: the Jacobian, r: the residuals.

    J'J alone doesn't tell: the Hessian of the sum has the residuals times the model's second derivatives too.  So it is taken
    from second differences of the cost, in directions in which J is orthonormal: there J'J is the unit matrix, whatever the
    parameters' units and correlations.  q parameters cost q (q + 3) / 2 values; more only where the cost isn't quadratic over
    such a step, which then says nothing of the curvature at x: a shorter one is taken."""
    n = x.size
    c0 = cost(x)
    look, before = _watched(cost, c0, lower), len(lower)
    free = np.flatnonzero(((x > lb) | (gradient <= 0)) & ((x < ub) | (gradient >= 0)))
    J = J[:, free]
    size = np.sqrt(np.sum(J * J, axis=0))
    if not free.size or not np.all(size > 0) or not np.isfinite(size).all():
        return
    _, s, Vt = np.linalg.svd(J / size, full_matrices=False)
    turned = np.zeros((n, free.size))
    if s.size == free.size and s[-1] > 0:
        turned[free] = (Vt / s[:, None]).T / size[:, None]
    # where a bound is in the way: along the axes, away from it
    axes = np.zeros((n, free.size))
    axes[free, np.arange(free.size)] = np.where(ub[free] - x[free] < x[free] - lb[free], -1, 1) / size
    q = free.size
    # how far: a hundredth of what the residuals are, and then less, and no more than a tenth of a parameter
    length = 0.01 * np.sqrt(np.sum(r * r))
    for shorter in (1, 1 / 30, 1 / 900, 1 / 27000):
        for U in turned, axes:
            U = U * length
            if shorter < 1:
                far = np.max(np.abs(U) / np.maximum(1.0, np.abs(x))[:, None])
                U = U * min(shorter, 3 * shorter / far if far > 0 else 1)
            # (the sums of two, and twice each, make all the points)
            points = [x + U[:, a] + U[:, b] for a in range(q) for b in range(a, q)] + [x + U[:, a] for a in range(q)]
            if U.any() and all(np.all((p >= lb) & (p <= ub)) for p in points):
                break
        else:
            continue
        one = [look(p) - c0 for p in points[-q:]]
        H = np.zeros((q, q))
        quadratic = True
        k = 0
        for a in range(q):
            for b in range(a, q):
                two = look(points[k]) - c0
                H[a, b] = H[b, a] = two - one[a] - one[b]
                k += 1
                if a == b:
                    quadratic = quadratic and abs(two - 4 * one[a]) <= 0.5 * max(abs(two), 4 * abs(one[a]))
        if len(lower) > before:
            return
        if not np.isfinite(H).all():
            continue
        values, vectors = np.linalg.eigh(H)
        steps = []
        for v, d in zip(values, vectors.T):
            if v < 0:
                d = U @ d
                d = d if d[np.argmax(np.abs(d))] > 0 else -d
                steps += [d, -d]
        if steps:
            _descend(look, lambda d: np.clip(x + d, lb, ub), c0, steps)
        if len(lower) > before or quadratic and not steps:
            return


def _off_the_flat(cost, x, lb, ub, lower):
    """To `lower` the points with a lower cost near x, where some parameters have no effect to first order"""
    n = x.size
    unit = np.maximum(1.0, np.abs(x))
    room = np.where(np.isfinite(ub - lb), ub - lb, np.inf)
    unit = np.minimum(unit, room)
    steps = [s * 1e-3 * d * unit for d in [*np.eye(n), *([np.ones(n)] if n > 1 else [])] for s in (1, -1)]
    c0 = cost(x)
    _descend(_watched(cost, c0, lower), lambda d: np.clip(x + d, lb, ub), c0, steps)


def _kernel(f, xdata, ydata, p0, sigma, transform, absolute, lb, ub, bounded, jac, asked, calls, limit, flat, trouble, lower):
    """(popt, pcov or None, numbers, cost) by the kernel, or where SciPy's algorithm has to decide None, or "limit": the `limit`
    calls of f allowed were used up.  calls: how many there were, to go on counting.  flat: to go on from a start where the
    model is flat.  trouble: gets the exception of f or jac that ended the search; one at the start is raised, as every
    algorithm calls them there.  lower: gets the points below an end of the search (see _watched)."""
    m, n = ydata.size, p0.size
    _, loss, scale = asked
    if (ydata.ndim != 1 or p0.ndim != 1 or not 0 < n <= m or p0.dtype.kind not in "biuf" or lb.shape != (n,) or ub.shape != (n,)
            or not np.all(lb < ub) or not np.all((lb <= p0) & (p0 <= ub))):
        return None
    y, sy = ydata, None
    if transform is not None:
        if transform.dtype.kind != "f":
            return None
        if transform.ndim == 2:
            if transform.size == 1:
                return None
            y = _transformed(transform, ydata)
        else:
            sy = np.array(np.broadcast_to(np.abs(np.asarray(sigma, dtype=float)), (m,)))
    if sy is None and absolute:
        sy = np.ones(m)
    before = calls["f"]
    spent = False
    # what the search leaves for the look at its end: the cost, the residuals and their differences, and _way_down's
    kept = n * (n + 3) // 2 + n + 2

    def values(B):
        nonlocal spent
        if calls["f"] - before >= limit - kept:
            spent = True
            raise _Leave
        calls["f"] += 1
        try:
            v = f(xdata, *B[0].copy())
        except Exception as e:
            if calls["f"] == before + 1:
                raise
            if isinstance(e, OverflowError):
                # (math.exp's word for a value that numpy.exp calls inf)
                return np.full(m, np.nan)
            # (at a point SciPy wouldn't have tried, perhaps: if not, its algorithm meets the same exception)
            trouble.append(e)
            raise _Leave from e
        try:
            v = np.asarray(v)
            if v.dtype.kind not in "biuf" or v.ndim > 1:
                raise _Leave
            v = np.broadcast_to(v.astype(np.float64), (m,))
            return np.ascontiguousarray(v if transform is None or transform.ndim != 2 else _transformed(transform, v))
        except Exception as e:
            raise _Leave from e

    asked_before = False

    def derivatives(B):
        nonlocal asked_before
        first, asked_before = not asked_before, True
        try:
            J = jac(xdata, *B[0].copy())
        except Exception as e:
            if first:
                raise
            trouble.append(e)
            raise _Leave from e
        try:
            J = np.asarray(J)
            if J.dtype.kind not in "biuf" or J.shape != (m, n):
                raise _Leave
            J = J.astype(np.float64)
            return np.ascontiguousarray((J if transform is None or transform.ndim != 2 else _transformed(transform, J)).T).reshape(-1)
        except Exception as e:
            raise _Leave from e

    import _algos
    box = (np.array(lb, dtype=np.float64), np.array(ub, dtype=np.float64)) if bounded else (None, None)
    weighted = y if sy is None else y / sy
    rho = None
    if loss != "linear":
        from scipy._lsq import construct_loss_function
        rho = construct_loss_function(m, loss, scale)

    def residuals(b):
        r = values(b[None]) - y
        return r if sy is None else r / sy

    def cost(b):
        r = residuals(b)
        c = float(np.dot(r, r)) if rho is None else 2 * float(rho(r, cost_only=True))
        return c if c == c else np.inf

    def slopes(b):
        """the Jacobian, the residuals, the gradient of the cost"""
        r = residuals(b)
        if callable(jac):
            J = derivatives(b[None]).reshape(n, m).T
            J = J if sy is None else J / sy[:, None]
        else:
            J = approx_derivative(residuals, b, method="2-point", f0=r, bounds=(lb, ub)).reshape(m, n)
        return J, r, J.T @ (r if rho is None else r * rho(r)[1])

    def search(start):
        """(the kernel's best answer, its cost), or None and the lowest point where the data don't determine every parameter"""
        # (a long first step can go past a pole of the model, k < 0 in v x / (k + x), and end in a worse minimum behind it; so can
        # a short one, where the x begin close to 0.  So the best of three)
        best, least, level, lowest = None, np.inf, None, np.inf
        for radius in (0.1, 0.01, 1.0):
            try:
                # arrays, numbers, functions and results: FIT in engine/algos-descent/src/curve_fit.rs
                got = _algos.call("descent", "curve-fit", (np.ascontiguousarray(y), sy, start, *box),
                                  (callable(jac), bool(absolute), _LOSSES[loss], scale, radius), (values, derivatives))
                if type(got) is int:
                    break
                popt, pcov, numbers = got
                status, rank, free = numbers[:3].tolist()
                if not np.all(np.isfinite(popt)):
                    continue
                # (status 1: as many rows as parameters; rank below free: some direction has no effect here, and this may be no
                # minimum)
                if status > 1 or rank != free:
                    if flat and rank != free:
                        c = cost(popt)
                        if c < lowest:
                            level, lowest = popt, c
                    continue
                # (with a loss, numbers[3] is the sum of squares; what a loss makes least is another sum)
                c = numbers[3] if rho is None else cost(popt)
            except _Leave:
                if best is None:
                    raise
                break
            if best is None or c < least:
                best, least = got, c
            # (an exact fit: none is better)
            if rho is None and c <= exact:
                break
        return best, least, level

    exact = 1e-20 * np.sum(weighted**2)
    start = np.array(p0, dtype=np.float64)
    try:
        # (its long difference steps may overflow in the model where nothing is wrong with the fit)
        with np.errstate(all="ignore"):
            # (each round begins below the end of the one before)
            for _ in range(10):
                best, least, level = search(start)
                known = len(lower)
                if best is not None:
                    kept = 0
                    if least > exact:
                        _way_down(cost, best[0], *slopes(best[0]), lb, ub, lower)
                    if len(lower) == known:
                        break
                else:
                    if level is not None:
                        _off_the_flat(cost, level, lb, ub, lower)
                    if len(lower) == known:
                        return None
                start = lower[-1][1]
            else:
                return None
    except _Leave:
        return "limit" if spent else None
    popt, pcov, numbers = best
    free = numbers[2]
    # (with a loss, or a parameter at its bound, SciPy's covariance is another one)
    return popt, pcov if free == n and loss == "linear" and np.all(np.isfinite(pcov)) else None, numbers, least


def _jacobian(residuals, jac, x, m, **bounds):
    """(approx_derivative gives a vector where there is one residual)"""
    J = np.array(jac(x), dtype=float) if callable(jac) else approx_derivative(residuals, x, **bounds)
    return J.reshape(m, x.size)


def _check_start(residuals, jac, p0, m):
    """what least_squares says of a start that it can't begin from"""
    r = np.atleast_1d(residuals(p0))
    if r.ndim > 1:
        raise ValueError(f"`fun` must return at most 1-d array_like. f0.shape: {r.shape}")
    if not np.all(np.isfinite(r)):
        raise ValueError("Residuals are not finite in the initial point.")
    if callable(jac):
        shape = np.atleast_2d(jac(p0)).shape
        if shape != (m, p0.size):
            raise ValueError(f"The return value of `jac` has wrong shape: expected {(m, p0.size)}, actual {shape}.")


def _covariance(residuals, jac, popt, bounds, asked, absolute):
    """SciPy's for the methods trf and dogbox: all parameters count as free, and a loss weighs the rows"""
    from scipy._lsq import construct_loss_function, scale_for_robust_loss_function
    r = np.array(residuals(popt), dtype=float)
    J = _jacobian(residuals, jac, popt, r.size, bounds=bounds)
    cost = 0.5 * np.dot(r, r)
    rho = construct_loss_function(r.size, *asked[1:])
    if rho is not None:
        cost = rho(r, cost_only=True)
        J, _ = scale_for_robust_loss_function(J, r.copy(), rho(r))
    pcov = _pseudo_inverse(J)
    return pcov if absolute or r.size == popt.size else pcov * (2 * cost / (r.size - popt.size))


def leastsq(func, x0, Dfun=None, col_deriv=False, ftol=1.49012e-8, xtol=1.49012e-8, gtol=0.0, maxfev=0, epsfcn=None,
             factor=100, diag=None):
    """scipy.optimize.leastsq with full_output"""
    from scipy._minpack import EPS, solve
    calls = 0

    def counted(x):
        nonlocal calls
        calls += 1
        return func(x)

    options = dict(col_deriv=col_deriv, ftol=ftol, xtol=xtol, gtol=gtol, maxiter=maxfev, factor=factor, diag=diag,
                   eps=EPS if epsfcn is None else epsfcn)
    sol = solve(counted, x0, (), "lm", Dfun, options)
    # (MINPACK doesn't count the two calls before it starts)
    info = {"fvec": sol.fun, "nfev": calls - 2}
    if Dfun is not None:
        info["njev"] = sol.njev
    info.update(fjac=sol.fjac, ipvt=sol.ipvt, qtf=sol.qtf)
    return sol.x, sol.cov_x, info, sol.message, sol.status


def _factors(J, r):
    """MINPACK's fjac, ipvt and qtf for the Jacobian J and the residuals r"""
    from scipy._minpack import qrfac
    a = J.T.tolist()
    _, rdiag, perm, qtf = qrfac(a, r.tolist(), True)
    for j, d in enumerate(rdiag):
        a[j][j] = d
    return dict(fjac=np.array(a), ipvt=np.array(perm, dtype=np.int32), qtf=np.array(qtf))


def curve_fit(f, xdata, ydata, p0, sigma, absolute_sigma, check_finite, bounds, method, jac, full_output, nan_policy, kwargs):
    from scipy._lsq import least_squares, prepare_bounds
    if p0 is None:
        n = _parameters(f)
        if n < 2:
            raise ValueError("Unable to determine number of fit parameters.")
        n -= 1
    else:
        p0 = np.atleast_1d(p0)
        n = p0.size

    derivative = jac
    calls = {"f": 0, "jac": 0}  # (f is called in `residuals` here, and in `values` of _kernel)
    if callable(derivative):
        def jac(*args):
            calls["jac"] += 1
            return derivative(*args)

    if isinstance(bounds, Bounds):
        lb, ub = bounds.lb, bounds.ub
    else:
        lb, ub = prepare_bounds(bounds, n)
    if p0 is None:
        p0 = _start(lb, ub)

    bounded = np.any((lb > -np.inf) | (ub < np.inf))
    if method is None:
        method = "trf" if bounded else "lm"
    if method == "lm" and bounded:
        raise ValueError("Method 'lm' only works for unconstrained problems. Use 'trf' or 'dogbox' instead.")

    if check_finite is None:
        check_finite = nan_policy is None

    def as_floats(a):
        a = np.asarray(a, float)
        if check_finite and not np.isfinite(a).all():
            raise ValueError("array must not contain infs or NaNs")
        return a

    ydata = as_floats(ydata)
    if isinstance(xdata, (list, tuple, np.ndarray)):
        # (anything else is f's own business)
        xdata = as_floats(xdata)
    if ydata.size == 0:
        raise ValueError("`ydata` must not be empty!")

    if not check_finite and nan_policy is not None:
        if nan_policy == "propagate":
            raise ValueError("`nan_policy='propagate'` is not supported by this function.")
        if nan_policy not in ("raise", "omit"):
            raise ValueError("nan_policy must be one of {None, 'raise', 'omit'}")
        x_nan = _has_nan(np.asarray(xdata), nan_policy)
        y_nan = _has_nan(ydata, nan_policy)
        if x_nan or y_nan:
            nan = np.isnan(xdata)
            nan = nan.any(axis=tuple(range(nan.ndim - 1)))
            nan |= np.isnan(ydata)
            xdata, ydata = xdata[..., ~nan], ydata[~nan]
            if sigma is not None:
                sigma = np.asarray(sigma)
                if sigma.ndim == 1:
                    sigma = sigma[~nan]
                elif sigma.ndim == 2:
                    sigma = sigma[~nan, :][:, ~nan]

    transform = None
    if sigma is not None:
        sigma = np.asarray(sigma)
        if sigma.size == 1 or sigma.shape == (ydata.size,):
            transform = 1.0 / sigma
        elif sigma.shape == (ydata.size, ydata.size):
            # the covariance matrix C = L L': the residuals are L^-1 (f - y)
            from scipy.linalg import LinAlgError, cholesky
            try:
                transform = cholesky(sigma, lower=True)
            except LinAlgError as e:
                raise ValueError("`sigma` must be positive definite.") from e
        else:
            raise ValueError("`sigma` has incorrect shape.")

    def residuals(params):
        calls["f"] += 1
        return _transformed(transform, f(xdata, *params) - ydata)

    given = _wrap_jac(jac, xdata, transform) if callable(jac) else jac
    if "args" in kwargs:
        raise ValueError("'args' is not a supported keyword argument.")
    if method == "lm" and ydata.size != 1 and n > ydata.size:
        raise TypeError(f"The number of func parameters={n} must not exceed the number of data points={ydata.size}")

    asked = None
    if method in ("lm", "trf", "dogbox") and (jac is None or callable(jac)
                                              or method != "lm" and jac in ("2-point", "3-point", "cs")):
        asked = _asked(method, kwargs, p0)
    trouble, lower, kernel_ran = [], [], False

    def kernels(limit):
        nonlocal kernel_ran
        kernel_ran = True
        return _kernel(f, xdata, ydata, p0, sigma, transform, absolute_sigma, lb, ub, bounded, jac, asked, calls, limit,
                       method != "lm", trouble, lower)

    def scipys(left):
        """SciPy's algorithm: the parameters, J'J^-1, infodict, message, number, sum of squares or twice the cost"""
        options = dict(kwargs)
        if method == "lm":
            if left is not None:
                options["maxfev"] = left
            popt, pcov, infodict, errmsg, ier = leastsq(_once(residuals), p0, Dfun=_once(given) if callable(jac) else given, **options)
            if ier not in (1, 2, 3, 4):
                if left is not None:
                    errmsg = errmsg.replace(f"maxfev = {left}.", f"maxfev = {asked[0]}.")
                raise RuntimeError("Optimal parameters not found: " + errmsg)
            return popt, pcov, infodict, errmsg, ier, np.sum(infodict["fvec"] ** 2)
        # (leastsq's name for the limit is taken, too)
        if "max_nfev" not in options:
            options["max_nfev"] = options.pop("maxfev", None)
        if left is not None:
            options["max_nfev"] = left
        res = least_squares(_once(residuals), p0, jac="2-point" if jac is None else _once(given) if callable(jac) else given,
                            bounds=bounds, method=method, **options)
        if not res.success:
            raise RuntimeError("Optimal parameters not found: " + res.message)
        return res.x, _pseudo_inverse(res.jac), dict(nfev=res.nfev, fvec=res.fun), res.message, res.status, 2 * res.cost

    def refused(e, found):
        """what to raise where the part of trf that is there, or dogbox, would have to go on after the kernel"""
        if not 0 < n <= ydata.size:
            return e
        if found == "limit":
            return RuntimeError("Optimal parameters not found: " + _LIMIT)
        if trouble:
            return trouble[0]
        _check_start(residuals, given, p0, ydata.size)
        return RuntimeError("Optimal parameters not found: " + _UNCERTAIN)

    found = other = failed = ended = None
    if asked is None:
        other = scipys(None)
    else:
        # calls of f for each that the limit counts, and for all those that SciPy's algorithm takes where nothing is said
        # (with trf and dogbox neither counts the calls for differences)
        each = 1 if method == "lm" or callable(jac) else 2 * n + 1 if jac == "3-point" else n + 1
        usual = 200 * (n + 1) if method == "lm" else 100 * n * each
        budget, spare = asked[0] * each, 4 * (n + 1)
        if budget >= 2 * usual or method == "dogbox" or method == "trf" and n > 1:
            room = budget - (usual if budget >= 2 * usual else spare)
            found = kernels(room) if room > 0 else "limit"
            if found is None or found == "limit":
                ended = found
                left = None if budget == np.inf else int((budget - calls["f"]) // each)
                if left is not None and left <= 0:
                    raise refused(None, "limit")
                try:
                    other = scipys(left)
                except NotImplementedError as e:
                    failed = e
                if failed is not None:
                    raise refused(failed, ended)
                found = None
        else:
            # few calls: SciPy's algorithm, which needs the least, is first, and the kernel has what is left
            try:
                other = scipys(None)
            except (NotImplementedError, RuntimeError) as e:
                failed = e
            room = budget - calls["f"] - spare
            if 0 < n <= ydata.size:
                found = kernels(room) if room > 0 else "limit"
            if found is None or found == "limit":
                if failed is not None:
                    raise refused(failed, found) if isinstance(failed, NotImplementedError) else failed
                ended, found = found, None
            elif other is not None and other[5] < (1 - 1e-9) * found[3]:
                found = None

    if found is None and lower and min(c for c, _ in lower) < (1 - 1e-9) * other[5]:
        # (a point with a smaller sum is known, but the search from there didn't come to its end)
        raise refused(None, ended)

    no_covariance = False
    if found is not None:
        popt, pcov, numbers, _ = found
        if ydata.size == n and not absolute_sigma:
            no_covariance = True
        elif pcov is None:
            pcov = _covariance(residuals, given, popt, (lb, ub), asked, absolute_sigma)
        if full_output:
            fvec = np.array(residuals(popt), dtype=float)
            infodict = {"nfev": 0, "fvec": fvec}
            if method == "lm":
                infodict = {"fvec": fvec, "nfev": 0}
                if callable(jac):
                    infodict["njev"] = 0
                infodict.update(_factors(_jacobian(residuals, given, popt, fvec.size), fvec))
            errmsg = ("The curve passes through as many points as it has parameters" if numbers[0] == 1 else
                      f"The part of the residuals that other parameters could take away is {numbers[7]:.1e} of the rest")
            ier = 1
    else:
        popt, pcov, infodict, errmsg, ier, cost = other
        ysize = len(infodict["fvec"])
        if pcov is None or np.isnan(pcov).any():
            no_covariance = True
        elif not absolute_sigma:
            if ysize > p0.size:
                pcov = pcov * (cost / (ysize - p0.size))
            else:
                no_covariance = True
    if no_covariance:
        pcov = np.full((len(popt), len(popt)), np.inf)
        warnings.warn("Covariance of the parameters could not be estimated", category=OptimizeWarning, stacklevel=3)
    if full_output:
        if method == "lm" or kernel_ran:
            infodict["nfev"] = calls["f"]
            if "njev" in infodict:
                infodict["njev"] = calls["jac"]
        return popt, pcov, infodict, errmsg, ier
    return popt, pcov
