"""Numerical differentiation for Sagebrush, over the kernels of engine/algo-approx-taylor-diff.

`derivative`, `jacobian` and `hessian` are scipy.differentiate's of SciPy 1.18.1: arguments, checks, messages, steps and
results (scipy/differentiate/_differentiate.py and scipy/_lib/_elementwise_iterative_method.py, BSD 3-Clause, see
NOTICE.md, rewritten for NumPy alone).  They differ on purpose in three things:
- the weights of the differences come from the kernel, correct to the last digits, where SciPy solves a Vandermonde
  system: so the last digits of results differ, and orders for which SciPy's system is singular (100) work;
- a result isn't called a success where the roundings of f and of x + h, as the weights multiply them, are over 16
  times the tolerance (SciPy's central differences of order 20 and more converge to wrong values); the derivative of an f that is
  constant over all steps is 0, and a success;
- an x so large that a step is rounded away gives NaN with status -5, where SciPy may call what it gets a success
  (x**2 at 1e17: 0).

The others are Sagebrush's own, for functions of one point at a time: `nth_derivative` (orders 1 to 8),
`jacobian_matrix`, `hessian_matrix` and `complex_step`, whose errors are estimates, not bounds
(engine/algo-approx-taylor-diff/SPEC.md says how good), and `difference_weights`, whose errors are proved bounds.
"""

import warnings
from functools import lru_cache
from operator import index

import numpy as np
import _algos

from scipy.optimize import _RichResult

_CONVERGED, _PROCEEDING, _ERROR_INCREASE, _MAXITER, _NOT_FINITE, _CALLBACK, _STEP_LOST = 0, 1, -1, -2, -3, -4, -5
_NOT_REAL = "Abscissae and function output must be real numbers."


@lru_cache(maxsize=16)
def _weights(n, factor, central):
    """the first derivative at 0 from the values at 0 and at the steps of one iteration, in units of the longest"""
    with np.errstate(all="ignore"):
        if central:
            steps = np.float64(factor) ** -np.arange(n, dtype=float)
            nodes = np.concatenate([-steps[::-1], [0.0], steps])
        else:
            nodes = np.concatenate([[0.0], np.sqrt(np.float64(factor)) ** -np.arange(2 * n, dtype=float)])
    if not np.all(np.isfinite(nodes)):
        return np.full(2 * n + 1, np.nan)
    got = _algos.call("approx", "difference-weights", (nodes,), (0.0, 1, 0))
    if type(got) is int:  # (steps that are equal, or too small to be told from 0)
        raise np.linalg.LinAlgError("Singular matrix")
    return got[0][1]


def _checked(f, x, args, tolerances, maxiter, order, initial_step, step_factor, step_direction, preserve_shape, callback):
    x = np.asarray(x)
    if not callable(f):
        raise ValueError("`f` must be callable.")
    if not np.iterable(args):
        args = (args,)
    tolerances = {} if tolerances is None else tolerances
    atol, rtol = tolerances.get("atol", None), tolerances.get("rtol", None)
    tols = np.asarray([1 if atol is None else atol, 1 if rtol is None else rtol, step_factor])
    if not np.issubdtype(tols.dtype, np.number) or np.any(tols < 0) or np.any(np.isnan(tols)) or tols.shape != (3,):
        raise ValueError("Tolerances and step parameters must be non-negative scalars.")
    if maxiter != int(maxiter) or maxiter <= 0:
        raise ValueError("`maxiter` must be a positive integer.")
    if order != int(order) or order <= 0:
        raise ValueError("`order` must be a positive integer.")
    x, step_direction, initial_step = np.broadcast_arrays(x, np.asarray(step_direction), np.asarray(initial_step))
    if preserve_shape not in {True, False}:
        raise ValueError("`preserve_shape` must be True or False.")
    if callback is not None and not callable(callback):
        raise ValueError("`callback` must be callable.")
    return x, args, atol, rtol, int(maxiter), int(order), initial_step, float(tols[2]), step_direction


def derivative(f, x, *, args=(), kwargs=None, tolerances=None, maxiter=10, order=8, initial_step=0.5, step_factor=2.0,
               step_direction=0, preserve_shape=False, callback=None):
    """scipy.differentiate.derivative: the first derivative of the elementwise function f at each element of x."""
    x, args, atol, rtol, maxiter, order, initial_step, c, step_direction = _checked(
        f, x, args, tolerances, maxiter, order, initial_step, step_factor, step_direction, preserve_shape, callback)
    names, positional = tuple(kwargs or ()), len(args)
    args = (*args, *(kwargs or {}).values())

    def func(x, *args):
        return np.asarray(f(x, *args[:positional], **dict(zip(names, args[positional:]))))

    # one evaluation at x: it says the shape and the type of the result
    x, *args = np.broadcast_arrays(x, *args)
    if x.dtype.kind in "biuSU":
        x = x.astype(np.float64)
    fx, shape = func(x, *args), x.shape
    own, lead = shape, ()
    if preserve_shape:
        lead, shape = (0,) * (fx.ndim - len(shape)), np.broadcast_shapes(fx.shape, shape)
        x = np.broadcast_to(x, shape)
    if fx.shape != shape:
        raise ValueError("When `preserve_shape=False`, the shape of the array returned by `func` must be the same as "
                         "the broadcasted shape of `x` and all other `args`.")
    if not all(t.kind in "biuf" for t in (fx.dtype, x.dtype)):
        raise ValueError(_NOT_REAL)
    dtype = np.result_type(fx.dtype, x.dtype)
    # (a last axis for the steps: one row for each element, or, with preserve_shape, the shape of f's own argument)
    args = [np.array(a).reshape((*own, 1) if preserve_shape else (-1, 1)) for a in args]

    finfo = np.finfo(dtype)
    atol = finfo.smallest_normal if atol is None else atol
    rtol = finfo.eps ** 0.5 if rtol is None else rtol

    size, n, d = fx.size, (order + 1) // 2, c ** 0.5
    x = np.array(x, dtype=dtype).reshape(-1)
    fs = np.array(fx, dtype=dtype).reshape(-1, 1)
    side = np.sign(np.broadcast_to(step_direction, shape).reshape(-1)).astype(dtype)
    h = np.array(np.broadcast_to(initial_step, shape), dtype=dtype).reshape(-1)
    h[h <= 0] = np.nan
    df, error, last = (np.full(size, np.nan, dtype) for _ in range(3))
    drift = np.zeros(size, dtype)  # how far an x + h was from the point asked for, at most
    status = np.full(size, _PROCEEDING, np.int32)
    active, nit, nfev = np.arange(size), 0, 1
    done = {"status": status.copy(), **{k: np.zeros(size, dtype) for k in ("df", "error")},
            **{k: np.zeros(size, np.int32) for k in ("nit", "nfev")}, "x": np.zeros(size, dtype),
            "success": np.zeros(size, bool)}

    def record(into, which, rows):
        # `rows` of the running arrays are the elements `which`
        for name, value in (("status", status), ("df", df), ("error", error), ("x", x), ("success", status == 0)):
            into[name][which] = value[rows]
        into["nit"][which], into["nfev"][which] = nit, nfev

    def result():
        r = {k: v.copy() for k, v in done.items()}
        record(r, active, active if preserve_shape else slice(None))
        r = {k: v.reshape(shape)[()] for k, v in r.items()}
        return _RichResult(**r, _order_keys=["success", "status", "df", "error", "nit", "nfev", "x"])

    def halted():
        if callback is None:
            return False
        try:
            callback(result())
        except StopIteration:
            return True
        return False

    stopped = halted()
    while nit < maxiter and active.size and not stopped:
        # the elements with central differences, and those with steps to one side (each a slice where that is all of them)
        centre, aside = side == 0, side != 0
        groups = [(slice(None) if g.all() else g, which) for g, which in ((centre, True), (aside, False)) if g.any()]
        H = h[:, None]
        s = np.empty((len(x), 2 * n if nit == 0 else 2), dtype)
        for rows, central in groups:
            if nit == 0:
                one = H[rows] / (c if central else d) ** np.arange(n if central else 2 * n, dtype=dtype)
                s[rows] = np.concatenate([-one[:, ::-1], one], axis=-1) if central else one * side[rows][:, None]
            elif central:
                s[rows] = np.concatenate([-H[rows], H[rows]], axis=-1) / c ** (n - 1)
            else:
                s[rows] = np.concatenate([H[rows], H[rows] / d], axis=-1) / c ** (n - 1) * side[rows][:, None]
        at = x[:, None] + s
        lost = np.zeros(len(x), bool)
        with np.errstate(all="ignore"):
            off = np.abs((at - x[:, None]) - s)
            if not np.all(off == 0):
                off = np.where(np.isfinite(at), off, 0)
                lost = np.any(off > np.abs(s) / 4, axis=-1)
                drift = np.maximum(drift, off.max(axis=-1))
        if preserve_shape:
            new = func(at.reshape(*shape, -1)[lead], *args)
        else:
            new = func(at, *args)
        new = np.asarray(new, dtype=dtype).reshape(at.shape)
        nfev += at.shape[-1]

        # the values so far, by position for central differences and by age for the others; those of this formula
        k = n if nit == 0 else 1
        wide = np.empty((len(x), fs.shape[1] + 2 * k), dtype)
        last_df, last, df, noise = df, error, df.copy(), np.empty(len(x), dtype)
        for rows, central in groups:
            old, now = fs[rows], new[rows]
            v = np.concatenate([now[:, :k], old, now[:, -k:]] if central else [old, now], axis=-1)
            wide[rows] = v
            if nit > 0:
                mid = v.shape[1] // 2
                v = np.concatenate([v[:, :n], v[:, mid:mid + 1], v[:, -n:]] if central else [v[:, :1], v[:, -2 * n:]],
                                   axis=-1)
            w = _weights(n, c, central).astype(dtype)
            value = v @ w / h[rows]
            df[rows] = value if central else value * side[rows]
            w = np.abs(w)
            noise[rows] = (finfo.eps / 2 * (np.abs(v) @ w) + drift[rows] * np.abs(value) * w.sum()) / h[rows]
        fs = wide
        h = h / c
        flat = np.all(fs == fs[:, :1], axis=-1) & np.isfinite(fs[:, 0]) & np.isfinite(df)
        df[flat] = 0
        with np.errstate(invalid="ignore"):
            error = np.abs(df - last_df)
        nit += 1

        ends = np.zeros(len(x), bool)

        def end(rows, why):
            status[rows & ~ends] = why
            ends[rows] = True

        end(lost, _STEP_LOST)
        df[lost] = error[lost] = np.nan
        within = atol + rtol * np.abs(df)
        # (two results may agree by being the same rounding error: exp at 1 with order 100 is 2.5 twice, and 1e6 + sin x in
        # single precision is constant over short steps.  An f that was constant over the long ones too has the derivative 0)
        end((error < within) & (flat | ~(noise > 16 * within)), _CONVERGED)
        bad = ~(np.isfinite(x) & np.isfinite(df)) & ~ends
        df[bad] = np.nan
        end(bad, _NOT_FINITE)
        end(error > last * 10, _ERROR_INCREASE)
        if ends.any():
            if preserve_shape:
                rows = active[ends[active]]
                record(done, rows, rows)
                active = active[~ends[active]]
            else:
                record(done, active[ends], ends)
                go = ~ends
                active, x, h, side, fs, df, error, status, drift = (
                    a[go] for a in (active, x, h, side, fs, df, error, status, drift))
                args = [a[go] for a in args]
        stopped = halted()

    status[:] = _CALLBACK if stopped else _MAXITER
    return result()


def _points(x):
    x = np.asarray(x)
    x = x if x.dtype.kind in "fcO" else x.astype(np.float64)
    if x.ndim < 1:
        raise ValueError("Argument `x` must be at least 1-D.")
    return x


def jacobian(f, x, *, tolerances=None, maxiter=10, order=8, initial_step=0.5, step_factor=2.0, step_direction=0):
    """scipy.differentiate.jacobian: the first derivatives of f, which takes arrays of shape (m, ...)."""
    x0 = _points(x)
    m = x0.shape[0]
    i = np.arange(m)

    def moved(x):
        # (a copy of x0 for each variable, with that variable moved)
        steps = () if x.ndim == x0.ndim else (x.shape[-1],)
        points = x0[:, None] if x.ndim == x0.ndim else x0[:, None, ..., None]
        points = np.array(np.broadcast_to(points, (m, m) + x0.shape[1:] + steps))
        points[i, i] = x
        return f(points)

    r = derivative(moved, x, tolerances=tolerances, maxiter=maxiter, order=order, initial_step=initial_step,
                   step_factor=step_factor, preserve_shape=True, step_direction=step_direction)
    del r.x
    return r


def hessian(f, x, *, tolerances=None, maxiter=10, order=8, initial_step=0.5, step_factor=2.0):
    """scipy.differentiate.hessian: the second derivatives of f, which takes arrays of shape (m, ...)."""
    options = dict(maxiter=maxiter, order=order, initial_step=initial_step, step_factor=step_factor)
    tolerances = {} if tolerances is None else tolerances
    atol, rtol = tolerances.get("atol", None), tolerances.get("rtol", None)
    x0 = _points(x)
    eps = np.finfo(x0.dtype).eps
    rtol = eps ** 0.5 if rtol is None else rtol
    rtol_min = eps * 100
    if 0 < rtol < rtol_min:
        # (the caller of the public function, which calls this one)
        warnings.warn(f"The specified `{rtol=}`, but error estimates are likely to be "
                      f"unreliable when `rtol < {rtol_min}`.", RuntimeWarning, stacklevel=3)
        rtol = rtol_min
    nfev = []

    def df(x):
        r = jacobian(f, x, tolerances=dict(rtol=rtol / 100, atol=atol), **options)
        nfev.append(r.nfev.sum(axis=-1) if nfev else r.nfev)
        return r.df

    r = jacobian(df, x, tolerances=tolerances, **options)
    r.nfev = np.take_along_axis(np.cumsum(np.stack(nfev), axis=0), r.nit[None, ...].astype(np.int64), axis=0)[0]
    r.ddf = r.df
    del r.df, r.nit
    return r


# Sagebrush's own

_ERRORS = {-10: "at least one point is needed",
           -11: "the points must be finite",
           -12: "two points are equal: give repeated=True if they stand for derivatives there",
           -13: "a derivative of order m needs more than m points",
           -14: "the order of the derivative must be from 1 to 8",
           -15: "the result is too large for the address space",
           -16: "a weight is outside the range of floating point",
           -17: "too many repeated points for the precision used",
           -18: "x must lie within its bounds, lower < upper",
           -19: "an option is outside its range"}
_STATUS = ("converged", "noise limit", "max levels", "inconsistent", "not smooth", "unresolved", "not finite")
_SCHEMES = ("central", "forward", "backward")
_DIRECTIONS = {"auto": 0, "central": 1, "forward": 2, "backward": 3}


def _call(kernel, arrays, numbers, functions=()):
    got = _algos.call("approx", kernel, arrays, numbers, functions)
    if type(got) is int:
        raise ValueError(_ERRORS[got])
    return got


def _options(scale, direction, rtol, atol, noise, max_levels):
    if direction not in _DIRECTIONS:
        raise ValueError("direction must be 'auto', 'central', 'forward' or 'backward'")
    if scale is not None and not 0 < scale < np.inf:
        raise ValueError("scale must be positive and finite")
    if not (rtol >= 0 and atol >= 0 and 0 <= noise < np.inf):
        raise ValueError("rtol, atol and noise must not be negative")
    if index(max_levels) < 4:
        raise ValueError("max_levels must be at least 4")
    # (no search has more steps than there are exponents)
    return np.nan if scale is None else scale, _DIRECTIONS[direction], rtol, atol, noise, min(index(max_levels), 10**6)


def _bounds(bounds, m):
    lower, upper = (-np.inf, np.inf) if bounds is None else bounds
    ends = []
    for b, none in ((lower, -np.inf), (upper, np.inf)):
        ends.append(np.array(np.broadcast_to(np.asarray(none if b is None else b, dtype=np.float64), (m,))))
    return ends


def _numbers(y, count, dtype=np.float64):
    """what a function returned, as `count` numbers"""
    y = np.asarray(y)
    if y.dtype.kind == "c" and dtype is np.float64:
        raise TypeError("f must return real numbers")
    if y.size != count:
        raise ValueError(f"f must return {count} number{'s' * (count != 1)}, not an array of shape {y.shape}")
    return np.array(y, dtype=dtype).reshape(-1)


def difference_weights(z, x, m=1, *, repeated=False):
    """(weights, bounds), each of shape (m + 1, len(x)): sum(weights[k] * p(x)) is the k-th derivative at z of every
    polynomial p of a degree below len(x), and no weight is off by more than its bound.  With repeated=True a point given
    for the second time stands for p' there, the third time for p'', and so on."""
    x = np.array(x, dtype=np.float64)
    if x.ndim != 1:
        raise ValueError("x must be one-dimensional")
    m = index(m)
    if m < 0:
        raise ValueError("m must not be negative")
    return _call("difference-weights", (x,), (float(z), m, bool(repeated)))


def nth_derivative(f, x, n=1, *, scale=None, bounds=None, direction="auto", rtol=2**-26, atol=0.0, noise=0.0,
                   max_levels=64):
    """The n-th derivative (n = 1 to 8) at x of a function of one number, with an estimate of its error.

    scale: the length over which f changes, if it isn't about max(|x|, 1).  bounds: (lower, upper), outside of which f
    is never called.  noise: a relative error of f's values, if known.  `success` says that the error estimate stands,
    though it may be above the tolerance (status "noise limit").  It is an estimate: a part of f too small or too fast to show
    in the values can make it wrong."""
    n = index(n)
    lower, upper = _bounds(bounds, 1)

    def values(a):
        return _numbers(f(a[0, 0]), 1)

    got = _call("derivative", (), (float(x), max(n, 0), lower[0], upper[0],
                                   *_options(scale, direction, rtol, atol, noise, max_levels)), (values,))
    value, error, status, scheme, step, nfev = got[0].tolist()
    return _RichResult(value=value, error=error, success=status <= 1 and error < np.inf, status=_STATUS[int(status)],
                       scheme=_SCHEMES[int(scheme)], step=step, nfev=int(nfev))


def _matrix(got):
    value, error, status, nfev = got
    return _RichResult(value=value, error=error, success=(status <= 1) & (error < np.inf),
                       status=np.array(_STATUS)[status], nfev=int(nfev[0]))


def _vector(x):
    x = np.array(x, dtype=np.float64)
    if x.ndim != 1:
        raise ValueError("x must be one-dimensional")
    return x


def jacobian_matrix(f, x, *, scale=None, bounds=None, direction="auto", rtol=2**-26, atol=0.0, noise=0.0,
                    max_levels=64):
    """The matrix of df_i/dx_j at x, each with an estimate of its error, for f that takes one point.  Options as for
    `nth_derivative`; the bounds may be arrays."""
    x = _vector(x)
    options, ends = _options(scale, direction, rtol, atol, noise, max_levels), _bounds(bounds, x.size)
    if not (np.all(np.isfinite(x)) and np.all(ends[0] <= x) and np.all(x <= ends[1])):
        raise ValueError(_ERRORS[-11 if not np.all(np.isfinite(x)) else -18])
    # (how many values f has must be known first; the kernel asks for these as its first ones)
    first = np.array(np.atleast_1d(f(x.copy())))
    if first.ndim != 1:
        raise ValueError("f must return a one-dimensional array or a number")
    count, first = first.size, [_numbers(first, first.size)]

    def values(a):
        return first.pop() if first else _numbers(f(a[0]), count)

    return _matrix(_call("jacobian", (x, *ends), (count, *options), (values,)))


def hessian_matrix(f, x, *, scale=None, bounds=None, direction="auto", rtol=2**-26, atol=0.0, noise=0.0,
                   max_levels=64):
    """The symmetric matrix of second derivatives at x, each with an estimate of its error, for f that takes one point
    and returns a number.  Options as for `jacobian_matrix`."""
    x = _vector(x)

    def values(a):
        return _numbers(f(a[0]), 1)

    return _matrix(_call("hessian", (x, *_bounds(bounds, x.size)),
                         _options(scale, direction, rtol, atol, noise, max_levels), (values,)))


def complex_step(f, x, *, check=False):
    """f'(x) from f at complex numbers next to x, without cancellation, for a function that is analytic there and real for
    real arguments.  check=True compares it with real values: `success` is False where they don't confirm it."""

    def values(a):
        y = _numbers(f(complex(a[0, 0], a[0, 1])), 1, np.complex128)[0]
        return np.array([y.real, y.imag])

    value, error, suspect, nfev = _call("complex-step", (), (float(x), bool(check)), (values,))[0].tolist()
    return _RichResult(value=value, error=error, success=not suspect and error < np.inf, nfev=int(nfev))
