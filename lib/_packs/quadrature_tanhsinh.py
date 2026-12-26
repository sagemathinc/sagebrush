"""scipy.integrate.tanhsinh and nsum for Sagebrush, over the kernels of engine/algo-quadrature-tanhsinh.

Arguments, checks, messages and results are those that SciPy 1.18.1 documents and shows.  The methods are not SciPy's
(engine/algo-quadrature-tanhsinh/SPEC.md), so the last digits, `error` and `nfev` differ, and a result says success only
where two different looks at f agree:
- an integral is split at 0, and results are first given on level 5, so that narrow peaks and kinks are seen;
- the terms of a sum need not be positive or have one maximum;
- f always gets float64 points, also for float32 limits (the result then is float32, as in SciPy).
"""

import operator

import numpy as np
import _algos

# the kernels' numbers for how an integral or a sum ended (engine/algos-quadrature/src/tanhsinh.rs, `number`)
_ZERO, _LIMIT, _SLOW = 1, 2, 3
_INTEGRAL = np.array([0, -2, -2, -2, -2, -2, -2, -3, -3, -3, -3], np.int32)
_SUM = np.array([0, -2, -2, -2, -2, -2, -2, -3, -3, -1, -1], np.int32)
# the levels of the kernel, the one where results begin, and the one up to which it goes at once: beyond it a level at a
# time, as each needs twice the memory of the one before
_LEAST, _MOST, _FIRST, _AT_ONCE = 3, 24, 5, 10


class _Complex(Exception):
    """f gave complex values after real ones"""


def _limits(names, *given):
    """the limits in their common floating type, broadcast"""
    # (Python's numbers don't make float32 limits float64; text and other objects are numbers if float() takes them)
    given = [x if isinstance(x, (bool, int, float)) else np.asarray(x) for x in given]
    given = [np.array([float(v) for v in x.reshape(-1).tolist()]).reshape(x.shape)
             if isinstance(x, np.ndarray) and x.dtype.kind in "OUS" else x for x in given]
    dt = np.result_type(*given)
    if dt.kind == "c":
        raise ValueError(f"All elements of {names} must be real numbers.")
    if dt.kind != "f":
        dt = np.dtype(np.float64)
    return [np.asarray(x).astype(dt) for x in given], dt


def _shaped(limits, args):
    try:
        shape = np.broadcast_shapes(*[np.shape(x) for x in limits])
    except ValueError as e:
        raise ValueError("Array shapes are incompatible for broadcasting.") from e
    shape = np.broadcast_shapes(shape, *[np.shape(x) for x in args])
    return [np.broadcast_to(x, shape) for x in (*limits, *args)]


def _function(f, args, kwargs):
    """f with positional arguments only, and those"""
    if not callable(f):
        raise ValueError("`f` must be callable.")
    args = tuple(args) if np.iterable(args) else (args,)
    if kwargs is None:
        return f, args
    given, names, n = tuple(kwargs.values()), list(kwargs), len(args)
    return (lambda x, *a: f(x, *a[:n], **dict(zip(names, a[n:])))), args + given


def _log(log):
    if not (isinstance(log, (bool, int, np.bool_, np.integer)) and log in (0, 1)):
        raise ValueError("`log` must be True or False.")
    return bool(log)


def _tolerances(atol, rtol, log, dt, power, words, nan):
    """atol and rtol as the kernels take them, by default those for the type of the results"""
    both = np.asarray([0.0 if t is None else t for t in (atol, rtol)])
    if both.dtype.kind not in "biuf":
        raise ValueError("`atol` and `rtol` must be real numbers.")
    both = both.astype(np.float64)
    if log:
        if np.any(both == np.inf) or np.any(np.isnan(both)):
            raise ValueError(nan)
    elif np.any(both < 0) or not np.all(np.isfinite(both)):
        raise ValueError(words)
    eps = float(np.finfo(dt).eps) ** power
    atol = (-np.inf if log else 0.0) if atol is None else float(both[0])
    rtol = (float(np.log(eps)) if log else eps) if rtol is None else float(both[1])
    # (logarithms beyond these say no more than these do)
    return (min(atol, 1e9), min(rtol, 700.0)) if log else (atol, rtol)


class _Asked:
    """f, as the kernels ask for it: at points, each with the number of its integral."""

    def __init__(self, f, x, args, whole, words):
        # x: a point of each, for the type and the shape of f; whole: f gets all of them at once (preserve_shape)
        self.f, self.whole, self.words = f, whole, words
        with np.errstate(all="ignore"):
            y = np.asarray(f(x.copy(), *args))
        self.shape = np.broadcast_shapes(x.shape, y.shape) if whole else x.shape
        if y.shape != self.shape:
            raise ValueError(words)
        self.y, self.n = y, y.size
        if whole:
            self.x, self.args = x, [np.asarray(c)[..., None] for c in args]
            self.row = np.broadcast_to(np.arange(x.size).reshape(x.shape), self.shape).reshape(-1)
        else:
            self.args = [np.asarray(c).reshape(-1) for c in args]

    def __call__(self, x, of):
        with np.errstate(all="ignore"):
            return self._whole(x, of) if self.whole else self._some(x, of)

    def _some(self, x, of):
        # a row for each integral if they all want as many points, as mostly; else a row of points
        k = 1 if of[0] == of[-1] else 1 + int(np.count_nonzero(of[1:] != of[:-1]))
        if x.size % k == 0:
            m = x.size // k
            table, rows = of.reshape(k, m), of[::m]
            if k == 1 or bool((table == rows[:, None]).all()):
                x, of = x.reshape(k, m), rows[:, None]
        y = np.asarray(self.f(x, *[c[of] for c in self.args]))
        if y.shape != x.shape:
            raise ValueError(self.words)
        return y.reshape(-1)

    def _whole(self, x, of):
        # each element of f's argument gets the points of all integrals that are over it, one behind the other
        rows = self.row[of]
        order = np.argsort(rows, kind="stable")
        there = rows[order]
        at = np.empty(rows.size, np.intp)
        at[order] = np.arange(rows.size) - np.searchsorted(there, there)
        width = int(at.max()) + 1
        full = np.repeat(self.x.reshape(-1).astype(np.float64)[:, None], width, axis=1)
        full[rows, at] = x
        y = np.asarray(self.f(full.reshape(self.x.shape + (width,)), *self.args))
        if y.shape != self.shape + (width,):
            raise ValueError(self.words)
        return y.reshape(self.n, width)[of, at]


def _plain(y):
    if y.dtype.kind == "c":
        raise _Complex
    return np.ascontiguousarray(y.astype(np.float64))


def _pairs(y):
    if y.dtype.kind != "c":
        return np.concatenate([y.astype(np.float64), np.zeros(y.size)])
    return np.concatenate([y.real.astype(np.float64), y.imag.astype(np.float64)])


def _run(kernel, asked, give, arrays, numbers, which):
    def points(X):
        return give(asked(X[0], which[X[1].astype(np.intp)]))

    got = _algos.call("quadrature", kernel, tuple(np.ascontiguousarray(x[which]) for x in arrays), numbers, (points,))
    if type(got) is int:
        raise ValueError(f"{kernel}: the tolerances are out of range")
    return got


def _counts(n):
    return n.astype(np.int32 if n.size == 0 or n.max() < 2 ** 31 else np.int64)


def _result(shape, **fields):
    from scipy.optimize import _RichResult
    return _RichResult({k: v.reshape(shape)[()] for k, v in fields.items()})


def _whole_numbers(*given):
    out = []
    for x in given:
        try:
            i = operator.index(x) if not isinstance(x, (float, np.floating)) else int(x)
        except (TypeError, ValueError, OverflowError):
            i = None
        if i is None or i != x:
            raise ValueError("`maxfun`, `maxlevel`, and `minlevel` must be integers.")
        out.append(i)
    if min(out) < 0:
        raise ValueError("`maxfun`, `maxlevel`, and `minlevel` must be non-negative.")
    return out


def tanhsinh(f, a, b, args, kwargs, log, maxlevel, minlevel, atol, rtol, preserve_shape, callback):
    f, args = _function(f, args, kwargs)
    (a, b), dt = _limits("`a` and `b`", a, b)
    log = _log(log)
    top, low = _whole_numbers(_AT_ONCE if maxlevel is None else maxlevel, minlevel)
    top = min(max(top, _LEAST), _MOST)
    low = min(max(low, _FIRST), top)
    if preserve_shape not in (True, False):
        raise ValueError("`preserve_shape` must be True or False.")
    if callback is not None and not callable(callback):
        raise ValueError("`callback` must be callable.")
    words = ("`atol` and `rtol` must be non-negative and finite.", "`atol` and `rtol` may not be positive infinity.")
    _tolerances(atol, rtol, log, dt, 0.75, *words)  # (before f is called)

    a, b, *args = _shaped((a, b), args)
    # a point inside, to see what f gives
    with np.errstate(all="ignore"):
        x = np.where(np.isinf(a), np.where(np.isinf(b), 0, b - 1), np.where(np.isinf(b), a + 1, a / 2 + b / 2)).astype(dt)
        x = np.where(np.isinf(a) & np.isinf(b) | ~np.isnan(a + b), x, np.nan).astype(dt)
    asked = _Asked(f, x, args, bool(preserve_shape),
                   "When `preserve_shape=True`, the shape of the array returned by `f` must be the shape of `x`, or one that "
                   "it broadcasts to." if preserve_shape else
                   "When `preserve_shape=False`, the shape of the array returned by `func` must be the same as the "
                   "broadcasted shape of `x` and all other `args`.")
    if asked.y.dtype.kind not in "biufc":
        raise TypeError("ufunc 'isinf' not supported for the input types, and the inputs could not be safely coerced to any "
                        "supported types according to the casting rule ''safe''")
    out = np.result_type(dt, asked.y.dtype)
    try:
        return _integrals(asked, a, b, log, out, top, low, atol, rtol, words, callback)
    except _Complex:
        return _integrals(asked, a, b, log, np.result_type(out, np.complex64), top, low, atol, rtol, words, callback)


def _integrals(asked, a, b, log, out, top, low, atol, rtol, words, callback):
    shape, n = asked.shape, asked.n
    a, b = (np.broadcast_to(x, shape).reshape(-1).astype(np.float64) for x in (a, b))
    kind = 2 if log else 1 if out.kind == "c" else 0
    atol, rtol = _tolerances(atol, rtol, log, out, 0.75, *words)
    if kind == 2:
        def give(y):
            if y.dtype.kind == "c" and out.kind != "c":
                raise _Complex
            return _pairs(y)
    else:
        give = _pairs if kind == 1 else _plain
    # (from the larger limit to the smaller one the integral is negative, and its logarithm complex)
    typ = np.result_type(out, np.complex64) if log and bool(np.any(a > b)) else out
    value = np.full(n, -np.inf if log else 0.0, np.complex128 if typ.kind == "c" else np.float64)
    error, nfev, level = np.full(n, np.nan), np.ones(n), np.full(n, -1)
    # (known before f is called; the others proceed: 1)
    same, lost = a == b, np.isnan(a) | np.isnan(b)
    status, done = np.where(same, 0, np.where(lost, -3, 1)).astype(np.int32), same | lost
    error[same], value[lost] = value[same].real, np.nan

    def result():
        res = _result(shape, status=status.copy(), integral=value.astype(typ), error=error.astype(out),
                      nfev=_counts(nfev), success=status == 0, maxlevel=level.astype(np.int64))
        res._order_keys = ["success", "status", "integral", "error", "nit", "nfev"]  # (how it is printed)
        return res

    def stopped():
        if callback is None:
            return False
        try:
            callback(result())
        except StopIteration:
            status[~done] = -4
            return True
        return False

    if stopped():
        return result()
    start = low if callback is not None else max(low, min(top, _AT_ONCE))
    for now in range(start, top + 1):
        which = np.flatnonzero(~done)
        if which.size == 0:
            break
        v, e, (how, asks, levels) = _run("tanhsinh", asked, give, (a, b), (atol, rtol, low, now, kind), which)
        value[which] = v[0] if kind == 0 or value.dtype.kind != "c" else v[0] + 1j * v[1]
        error[which] = e
        nfev[which] += asks
        level[which] = np.where(levels > 0, levels, -1)
        how = how.astype(np.intp)
        # (that every value was 0 is believed from level 6 on)
        going = (how == _LIMIT) | (how == _SLOW) | ((how == _ZERO) & (now < 6))
        done[which] = ~going
        status[which] = np.where(going, 1, _INTEGRAL[how])
        if stopped():
            return result()
    status[~done] = -2
    return result()


def nsum(f, a, b, step, args, kwargs, log, maxterms, tolerances):
    f, args = _function(f, args, kwargs)
    (a, b, step), dt = _limits("`a`, `b`, and `step`", a, b, step)
    log = _log(log)
    if int(maxterms) != maxterms or maxterms < 0:
        raise ValueError("`maxterms` must be a non-negative integer.")
    most = min(max(int(maxterms), 128), 1 << 51)  # (the kernel's bounds)
    tolerances = {} if tolerances is None else tolerances
    atol, rtol = tolerances.get("atol", None), tolerances.get("rtol", None)
    words = ("`atol`, and `rtol` must be non-negative and finite.", "`atol`, `rtol` may not be positive infinity or NaN.")
    _tolerances(atol, rtol, log, dt, 0.5, *words)  # (before f is called)

    a, b, step, *args = _shaped((a, b, step), args)
    x = np.where(np.isinf(a), np.where(np.isinf(b), 0, b), a).astype(dt)
    asked = _Asked(f, x, args, False, "The shape of the array returned by `func` must be the same as the broadcasted shape of "
                                      "`x` and all other `args`.")
    real = ValueError("Abscissae and function output must be real numbers.")
    if asked.y.dtype.kind not in "biuf":
        raise real
    out, shape, n = np.result_type(dt, asked.y.dtype), asked.shape, asked.n
    atol, rtol = _tolerances(atol, rtol, log, out, 0.5, *words)
    a, b, step = (x.reshape(-1).astype(np.float64) for x in (a, b, step))
    # how many terms the longest one has
    with np.errstate(all="ignore"):
        terms = (b - a) / step + 1
    terms = float(np.max(np.where(terms >= 0, terms, 0), initial=0.0))
    try:
        v, e, (how, asks, _) = _run("nsum", asked, _plain, (a, b, step), (atol, rtol, most, log, min(terms, float(most))), np.arange(n))
    except _Complex:
        raise real from None
    status = _SUM[how.astype(np.intp)]
    return _result(shape, sum=v[0].astype(out), error=e.astype(out), status=status, success=status == 0, nfev=_counts(asks + 1))
