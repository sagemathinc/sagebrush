"""MATLAB's integral and quadgk with waypoints, integral2, integral3 and quad2d on the kernels of
engine/algo-quadrature-quadgk (engine/algos-quadrature/src/quadgk.rs), for lib/_matlab_funfun.py.  That file reads the options
and has the same method in Python: for a line without waypoints, where the kernel gives the same and saves less than it takes
to load; for where the kernels' code can't be fetched; and for what the kernel gives back undone (None)."""

import math

import numpy as np

import _algos
import _matlab as _m
import _matlab_funfun as _f

# the endings of a computation (`ending` in quadgk.rs)
_DONE, _INTERVALS, _CALLS_PASS, _CALLS_FAIL, _SHORT, _INFINITE_LATER, _INNER, _INFINITE = range(8)

# the first try with a large MaxIntervalCount or MaxFunEvals has room for so many, since the kernel asks for the memory of
# all of them at its start, and few integrals need them; then for 8 times as many
_INTERVALS_FIRST, _VALUES_FIRST, _CALLS_FIRST = 5000, 1 << 20, 20000


def _parts(y):
    """values as the kernel takes them: real and imaginary part by turns"""
    out = np.zeros((y.size, 2))
    y = y.reshape(-1)
    out[:, 0] = y.real
    if np.iscomplexobj(y):
        out[:, 1] = y.imag
    return out


def _numbers(q):
    return q[0::2] + 1j * q[1::2] if np.any(q[1::2]) else q[0::2].copy()


def _cuts(size, last):
    """how many of size, 8 size, 64 size, .. are below last, at most"""
    return (math.log2(last) - math.log2(size)) / 3 + 2 if last > size else 0


def _pieces(p, cplx):
    """at least as many subintervals as the first step has (path.rs, real_path): 10, or 2 a segment, and the cuts beside a
    waypoint, at the length of the segment on its other side times 1, 8, 64, ...  p: the limits and waypoints in order"""
    n = 16.0 + 3 * len(p)
    if cplx:
        return n
    endless = math.isinf(p[0]) or math.isinf(p[-1])
    if math.isinf(p[0]) and math.isinf(p[-1]) and 0.0 not in p:
        p = sorted(p + [0.0])
    gaps = [y - x for x, y in zip(p, p[1:])]
    for i, x in enumerate(p):
        if math.isinf(x):
            continue
        left, right = gaps[i - 1] if i else math.inf, gaps[i] if i < len(gaps) else math.inf
        for own, other, there in ((right, left, i < len(gaps)), (left, right, i > 0)):
            size = min(other, 1.0) if endless else other
            if there and size > 0:
                n += _cuts(size, own / 2 if own < math.inf else max(abs(x), 1.0, 8 * other if other < math.inf else 0.0))
    return math.ceil(n)


class _Size(Exception):
    """an array-valued integrand has this many components"""


def line(values, a, b, ways, atol, rtol, most, array):
    """(Q, E, what to say or None) of integral and quadgk, Q an array of the integrand's components; None if the Python
    method is to do it.  values(x), for an array of points, gives an array with a row for each; `array`: how long the rows
    are is known only when it has been called"""
    cplx = any(isinstance(v, complex) for v in [a, b] + ways)
    ab = [complex(v) for v in (a, b)]
    w = np.array(ways, dtype=complex if cplx else float)
    w = None if not ways else _parts(w).reshape(-1) if cplx else w
    path = [a, *ways, b] if cplx else sorted([a, *ways, b])
    pieces, components, first = _pieces(path, cplx), 1, None

    def f(X):
        nonlocal first, array
        x = X[0] + 1j * X[1] if cplx else X[0].copy()
        if array and first is None:
            first = values(x[:1])
            if first.size != components:
                raise _Size(first.size)
        if first is None:
            return _parts(values(x))
        # (the point tried before)
        y, first, array = np.concatenate([first, values(x[1:])]), None, False
        return _parts(y)

    room = None
    while True:
        if room is None:
            room = min(most, max(2 * pieces, min(_INTERVALS_FIRST, _VALUES_FIRST // components)))
        numbers = (cplx, ab[0].real, ab[0].imag, ab[1].real, ab[1].imag, atol, rtol, room, components, False, pieces)
        try:
            _algos.room("quadrature", "quadgk", (0 if w is None else w.size,), numbers)
        except MemoryError:
            return None
        try:
            got = _algos.call("quadrature", "quadgk", (w,), numbers, (f,))
        except _Size as e:
            components, room = e.args[0], None
            continue
        if type(got) is int:
            return None
        q, (err, ending, needed, _, _) = got[0], got[1].tolist()
        if ending == _INTERVALS and room < most:
            room = min(most, max(8 * room, needed))
            continue
        if ending == _INFINITE:
            return None
        q, said = _numbers(q), _LINE.get(ending)
        if said is None:
            steep = _steep(values, path, cplx)
            if steep > max(atol, rtol * float(np.max(abs(q)))):
                err, said = max(err, steep), _STEEP
        return q, err, said


def _steep(values, p, cplx):
    """how much the rounding of x beside a waypoint may change the integral: 4 |f| at the next number on each side, times
    the distance to it.  abs(x-0.3).^-0.8 there is 1e13 at the distance 6e-17, which no estimate from samples sees.  (The
    integral over that distance is |f| times it over 1 + r for a power r.)  p: the limits and waypoints in order"""
    x, steps = [], []
    for i in range(1, len(p) - 1):
        step = math.ulp(abs(p[i]))
        for q in (p[i - 1], p[i + 1]):
            away = q - p[i]
            # (not as far as the next waypoint or limit)
            if abs(away) > step:
                to = p[i] + step * (away / abs(away)) if cplx else p[i] + math.copysign(step, away)
                if to != p[i]:
                    x.append(to)
                    steps.append(step)
    if not x:
        return 0.0
    y = abs(np.asarray(values(np.array(x)))).reshape(len(x), -1)
    size = [t * step for t, step in zip((y if y.shape[1] == 1 else y.max(axis=1)).reshape(-1).tolist(), steps)]
    return 4 * sum(v for v in size if math.isfinite(v))


_BOUND = "Approximate bound on error is %.1e."
# (the words of _integrate_panels, with the bound; whether integral puts its name before the first)
_LIMIT = "Reached the limit on the maximum number of intervals in use. " + _BOUND
_LATER = "the integrand is Inf or NaN at some points; the last approximation is returned. " + _BOUND
_TOO_SHORT = "a subinterval became too short for the precision of the arithmetic. " + _BOUND + " The tolerances may not be met."
_STEEP = ("the integrand is so steep beside a waypoint that the rounding of x changes the integral. " + _BOUND +
          " Substitute x to move the waypoint to 0.")
_LINE = {_INTERVALS: _LIMIT, _INFINITE_LATER: _LATER, _SHORT: _TOO_SHORT}


def say_line(solver, ending, err):
    text = ending % err
    if ending is _LIMIT:
        return "%s: %s The tolerances were not met." % (solver, text) if solver == "integral" else text
    return "%s: %s" % (solver, text)


def _function(solver, fn, vectorized, whole):
    """a function of MATLAB's as the kernel calls it, for the rows of X; `whole`: real numbers (a limit)"""
    def f(X):
        n = X.shape[1]
        # (the tiled method: MATLAB's two matrices, x the same down a column)
        shape = (14, 14) if n == 196 else (n, 1)
        if vectorized:
            r = _m._call(fn, [_m._box(np.array(x).reshape(shape)) for x in X])
            y = np.array(_m._arr(r)) if _m._isnumlike(r) and type(r) is not _m.Char else None
            if y is None or y.size != n or n == 196 and y.shape != shape:
                raise _m._err("%s: the integrand and limit functions must return arrays the size of their inputs; use "
                              "array operators (.*, ./, .^) or set Vectorized to false." % solver if solver != "quad2d" else
                              "quad2d: the integrand and limit functions must return arrays the size of their inputs; use "
                              "array operators (.*, ./, .^).")
        else:
            y = []
            for i in range(n):
                r = _m._call(fn, [float(x[i]) for x in X])
                if not _m._isnumlike(r) or type(r) is _m.Char or _m._numel(r) != 1:
                    raise _m._err("%s: with Vectorized false, the integrand and limit functions must return scalars." % solver)
                y.append(np.array(_m._arr(r)).reshape(-1)[0])
            y = np.array(y)
        if not whole:
            return _parts(y)
        if np.iscomplexobj(y) and np.any(y.imag != 0):
            raise _m._err("%s: complex limits are not supported in Sagebrush." % solver)
        return np.array(y.real, dtype=float).reshape(-1)
    return f


def nested(solver, fun, lims, method, atol, rtol, vectorized, evals=10000, singular=True, single=False):
    """(Q, E) of a double or triple integral, Q a number, with its warning; None if there is no value at the first points.
    lims: numbers, or MATLAB functions of the variables before; method: 0 auto, 1 tiled, 2 iterated, 3 quad2d's"""
    ends, functions = [], [_function(solver, fun, vectorized, False)]
    for v in lims[2:]:
        number = isinstance(v, float)
        ends += [not number, v if number else 0.0]
        functions.append(None if number else _function(solver, v, vectorized, True))
    room, tight, tries = min(evals, _CALLS_FIRST), rtol, 0
    while True:
        got = _algos.call("quadrature", "quadgk_nested", (), (len(lims) // 2, method, atol, tight, room, singular, single, *lims[:2], *ends), functions)
        if type(got) is int:
            # (the numbers were looked at before)
            raise _m._err("%s: the limits must not be NaN%s." % (solver, "" if method == 2 else ", and must be finite for the tiled method"))
        q, (err, ending, failed, _, _) = got[0], got[1].tolist()
        if ending in (_CALLS_PASS, _CALLS_FAIL) and room < evals:
            room = min(evals, 8 * room)
            continue
        if ending == _INNER:
            # (where the inner integrals cancel, their relative tolerances allow more than that of the whole:
            # again, with less for all, which is no help to one that failed)
            full = max(atol, rtol * float(abs(_numbers(q)[0])))
            if err <= full:
                ending = _DONE
            elif not failed and tries < 4 and tight * full / err > 400 * 2.0 ** -52:
                tight, tries = tight * full / err / 4, tries + 1
                continue
        break
    if ending == _INFINITE:
        return None
    if ending in (_CALLS_PASS, _CALLS_FAIL):
        passes = ending == _CALLS_PASS
        _m.warning_("Reached the maximum number of function evaluations (%d). The result %s the global error test."
                    % (evals, "passes" if passes else "fails"), "MATLAB:%s:maxFunEvals%s" % (solver, "Pass" if passes else "Fail"))
    elif ending == _INTERVALS:
        _m.warning_("%s: %s The tolerances were not met." % (solver, _LIMIT % err))
    elif ending == _SHORT:
        _m.warning_("%s: %s" % (solver, _TOO_SHORT % err))
    elif ending == _INFINITE_LATER:
        _m.warning_("%s: %s" % (solver, _LATER % err))
    elif ending == _INNER:
        _m.warning_("%s: the errors of the inner integrals add up to more than the tolerances. %s" % (solver, _BOUND % err))
    return _numbers(q)[0], err


def quad2d(nargout, fun, a, b, c, d, opts):
    """quad2d as its documentation page describes it; lib/_matlab_funfun.py has the built-in"""
    names = {"abstol": "AbsTol", "reltol": "RelTol", "maxfunevals": "MaxFunEvals", "failureplot": "FailurePlot", "singular": "Singular"}
    f = _m._fn_arg(fun)
    if len(opts) % 2:
        raise _m._err("quad2d: name-value arguments must come in pairs.")
    o = {}
    for name, v in zip(opts[0::2], opts[1::2]):
        if not _m._istext(name) or _m._text(name).lower() not in names:
            raise _m._err("quad2d: unknown option%s." % (" '%s'" % _m._text(name) if _m._istext(name) else ""))
        o[names[_m._text(name).lower()]] = v

    def num(name, default):
        if name not in o:
            return default
        v = o[name]
        if type(v) is _m.Char or not _m._isnumlike(v) or _m._numel(v) != 1 or np.iscomplexobj(_m._arr(v)) or not _m._scalar(v) >= 0:
            raise _m._err("quad2d: %s must be a nonnegative real scalar." % name)
        return float(_m._scalar(v))

    evals = num("MaxFunEvals", 2000.0)
    if evals < 1 or evals != math.floor(evals):
        raise _m._err("quad2d: MaxFunEvals must be a positive integer.")
    if _f._flag_opt(o, "FailurePlot", False, "quad2d"):
        raise _m._err("quad2d: FailurePlot is not supported in Sagebrush.")
    singular = _f._flag_opt(o, "Singular", True, "quad2d")
    lims, single = [], False
    for i, v in enumerate((a, b, c, d)):
        if i > 1 and (_m._iscallable(v) or _m._istext(v)):
            lims.append(_m._fn_arg(v))
            continue
        if type(v) is _m.Char or not _m._isnumlike(v) or _m._numel(v) != 1 or _m.class_(v) not in ("double", "single") \
                or np.iscomplexobj(_m._arr(v)) or not math.isfinite(_m._scalar(v)):
            raise _m._err("quad2d: a and b must be finite real scalars of class double or single." if i < 2 else
                          "quad2d: c and d must be finite real scalars of class double or single, or function handles.")
        single = single or _m.class_(v) == "single"
        lims.append(float(_m._scalar(v)))
    # (a relative tolerance below 100 eps of the class is raised to that by the kernel; this is the default)
    got = nested("quad2d", f, lims, 3, num("AbsTol", 1e-5), num("RelTol", 100 * 2.0 ** -52), True, evals, singular, single)
    if got is None:
        raise _m._err("quad2d: the integrand is Inf or NaN at the first points tried; no approximation of the integral is possible.")
    return _f._finish_integral(nargout, got[0], got[1], single, None)
