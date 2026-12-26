"""scipy.optimize.curve_fit for Sagebrush, over the kernel of engine/algo-descent-curve-fit.

The arguments, their checks and messages, and the result are those of SciPy 1.18.1's scipy/optimize/_minpack_py.py
(BSD 3-Clause, see NOTICE.md).  Two ways lead to the parameters:

* The kernel's search, for least squares and SciPy's losses but arctan, wherever no option is meant for one algorithm.  Its answer is taken only if its own test at
  the end shows a stationary point at which the data determine every parameter.
* SciPy's algorithms (scipy/_minpack.py and _lsq.py) for everything else: an option of theirs (epsfcn, diag ...), and
  every fit that the first way doesn't settle, so that such a fit ends as it does in SciPy.  (Of trf there is a part only.)

Where this differs from SciPy: the parameters agree to the digits the data give, not to the last bit; the covariance is made
from better derivatives; a fit that SciPy gives up may succeed; and with full_output, nfev counts the kernel's
evaluations, ier is 1 and mesg says what the kernel's test found.  Where there are several minima, the one that is found from
a start need not be the one SciPy finds from there; neither is more often the lower one.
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


def _kernel(f, xdata, ydata, p0, sigma, transform, absolute, lb, ub, bounded, jac, asked):
    """(popt, pcov or None, numbers) by the kernel, or where SciPy's algorithm has to decide None, or "limit": the evaluations
    allowed were used up"""
    m, n = ydata.size, p0.size
    limit, loss, scale = asked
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
    calls = 0

    def values(B):
        nonlocal calls
        calls += 1
        if calls > limit:
            raise _Leave
        try:
            v = np.asarray(f(xdata, *B[0].copy()))
            if v.dtype.kind not in "biuf" or v.ndim > 1:
                raise _Leave
            v = np.broadcast_to(v.astype(np.float64), (m,))
            return np.ascontiguousarray(v if transform is None or transform.ndim != 2 else _transformed(transform, v))
        except Exception as e:
            # (at a point SciPy wouldn't have tried, perhaps: if not, its algorithm meets the same exception)
            raise _Leave from e

    def derivatives(B):
        try:
            J = np.asarray(jac(xdata, *B[0].copy()))
            if J.dtype.kind not in "biuf" or J.shape != (m, n):
                raise _Leave
            J = J.astype(np.float64)
            return np.ascontiguousarray((J if transform is None or transform.ndim != 2 else _transformed(transform, J)).T).reshape(-1)
        except Exception as e:
            raise _Leave from e

    import _algos
    start = np.array(p0, dtype=np.float64)
    box = (np.array(lb, dtype=np.float64), np.array(ub, dtype=np.float64)) if bounded else (None, None)
    weighted = y if sy is None else y / sy
    # (a long first step can go past a pole of the model, k < 0 in v x / (k + x), and end in a worse minimum behind it; so can a
    # short one, where the x begin close to 0.  So the best of three)
    best, least = None, np.inf
    for radius in (0.1, 0.01, 1.0):
        try:
            # (its long difference steps may overflow in the model where nothing is wrong with the fit)
            with np.errstate(all="ignore"):
                # arrays, numbers, functions and results: FIT in engine/algos-descent/src/curve_fit.rs
                got = _algos.call("descent", "curve-fit", (np.ascontiguousarray(y), sy, start, *box),
                                  (callable(jac), bool(absolute), _LOSSES[loss], scale, radius), (values, derivatives))
                if type(got) is int:
                    break
                popt, pcov, numbers = got
                status, rank, free = numbers[:3].tolist()
                # (status 1: as many rows as parameters; rank below free: some direction has no effect here, and this may be no
                # minimum)
                if status > 1 or rank != free or not np.all(np.isfinite(popt)):
                    continue
                cost = numbers[3]
                if loss != "linear":
                    # (that is the sum of squares; what a loss makes least is another sum)
                    from scipy._lsq import construct_loss_function
                    r = values([popt]) - y
                    cost = construct_loss_function(m, loss, scale)(r if sy is None else r / sy, cost_only=True)
        except _Leave:
            if best is None:
                return "limit" if calls > limit else None
            break
        if best is None or cost < least:
            best, least = got, cost
        # (an exact fit: none is better)
        if loss == "linear" and cost <= 1e-20 * np.sum(weighted**2):
            break
    if best is None:
        return None
    popt, pcov, numbers = best
    free = numbers[2]
    # (with a loss, or a parameter at its bound, SciPy's covariance is another one)
    return popt, pcov if free == n and loss == "linear" and np.all(np.isfinite(pcov)) else None, numbers


def _covariance(residuals, jac, popt, bounds, asked, absolute):
    """SciPy's for the methods trf and dogbox: all parameters count as free, and a loss weighs the rows"""
    from scipy._lsq import construct_loss_function, scale_for_robust_loss_function
    r = np.array(residuals(popt), dtype=float)
    J = np.array(jac(popt), dtype=float) if callable(jac) else approx_derivative(residuals, popt, bounds=bounds)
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
        return _transformed(transform, f(xdata, *params) - ydata)

    given = _wrap_jac(jac, xdata, transform) if callable(jac) else jac
    if "args" in kwargs:
        raise ValueError("'args' is not a supported keyword argument.")
    if method == "lm" and ydata.size != 1 and n > ydata.size:
        raise TypeError(f"The number of func parameters={n} must not exceed the number of data points={ydata.size}")

    found, tried = None, False
    if method in ("lm", "trf", "dogbox") and (jac is None or callable(jac) or method != "lm" and jac in ("2-point", "3-point", "cs")):
        asked = _asked(method, kwargs, p0)
        if asked is not None:
            found = _kernel(f, xdata, ydata, p0, sigma, transform, absolute_sigma, lb, ub, bounded, jac, asked)
            tried = 0 < n <= ydata.size
            if found == "limit":
                found, tried = None, "limit"

    no_covariance = False
    if found is not None:
        popt, pcov, numbers = found
        if ydata.size == n and not absolute_sigma:
            no_covariance = True
        elif pcov is None:
            pcov = _covariance(residuals, given, popt, (lb, ub), asked, absolute_sigma)
        if full_output:
            fvec = np.array(residuals(popt), dtype=float)
            infodict = {"nfev": int(numbers[4]), "fvec": fvec}
            if method == "lm":
                infodict = {"fvec": fvec, "nfev": int(numbers[4])}
                if callable(jac):
                    infodict["njev"] = int(numbers[5])
                J = np.asarray(given(popt), dtype=float) if callable(jac) else approx_derivative(residuals, popt)
                infodict.update(_factors(J, fvec))
            errmsg = ("The curve passes through as many points as it has parameters" if numbers[0] == 1 else
                      f"The part of the residuals that other parameters could take away is {numbers[7]:.1e} of the rest")
            ier = 1
    elif method == "lm":
        popt, pcov, infodict, errmsg, ier = leastsq(_once(residuals), p0, Dfun=_once(given) if callable(jac) else given, **kwargs)
        ysize = len(infodict["fvec"])
        cost = np.sum(infodict["fvec"] ** 2)
        if ier not in (1, 2, 3, 4):
            raise RuntimeError("Optimal parameters not found: " + errmsg)
    else:
        # (leastsq's name for the limit is taken, too)
        if "max_nfev" not in kwargs:
            kwargs["max_nfev"] = kwargs.pop("maxfev", None)
        try:
            res = least_squares(_once(residuals), p0, jac="2-point" if jac is None else _once(given) if callable(jac) else given,
                                bounds=bounds, method=method, **kwargs)
        except NotImplementedError:
            if not tried:
                raise
            why = ("The maximum number of function evaluations is exceeded." if tried == "limit" else
                   "the search from this start ended at no certain minimum, or the data don't determine every parameter")
            raise RuntimeError("Optimal parameters not found: " + why) from None
        if not res.success:
            raise RuntimeError("Optimal parameters not found: " + res.message)
        infodict = dict(nfev=res.nfev, fvec=res.fun)
        ier, errmsg, ysize, cost, popt = res.status, res.message, len(res.fun), 2 * res.cost, res.x
        pcov = _pseudo_inverse(res.jac)

    if found is None:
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
        return popt, pcov, infodict, errmsg, ier
    return popt, pcov
