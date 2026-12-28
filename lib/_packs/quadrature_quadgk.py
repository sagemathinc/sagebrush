"""MATLAB's integral2, integral3 and quad2d on the kernel quadgk_nested of engine/algo-quadrature-quadgk
(engine/algos-quadrature/src/quadgk.rs), for lib/_matlab_funfun.py.  That file reads the options and has the iterated method in
Python: for where the kernels' code can't be fetched, and for what the kernel gives back undone (None).  integral and quadgk
are lib/_matlab_quadrature.py's, with waypoints too."""

import math
from types import SimpleNamespace

import numpy as np

import _algos
import _matlab as _m
import _matlab_funfun as _f

# the endings of a computation (`ending` in quadgk.rs)
_DONE, _INTERVALS, _CALLS_PASS, _CALLS_FAIL, _SHORT, _INFINITE_LATER, _INNER, _INFINITE = range(8)

# the first try with a large MaxFunEvals has room for so many, since the kernel asks for the memory of all of them at its
# start, and few integrals need them; then for 8 times as many
_CALLS_FIRST = 20000
# (the endings that integral has too, as lib/_matlab_quadrature.py names them; engine/algo-quadrature-quadgk has 650 intervals)
_STATUS = {_INTERVALS: "intervals", _SHORT: "minstep", _INFINITE_LATER: "nonfinite"}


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
    elif ending in _STATUS:
        _f._quality(solver, SimpleNamespace(status=_STATUS[ending], errbnd=err), 650, _m.warning_)
    elif ending == _INNER:
        _m.warning_("%s: the errors of the inner integrals add up to more than the tolerances. The error bound is %.1e." % (solver, err))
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
    return _f._finish_integral(nargout, got[0], got[1], single)
