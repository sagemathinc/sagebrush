"""MATLAB's ode15i over the kernel of engine/algo-implicit-dae-bdf: F(t, y, y') = 0 of index 0 or 1 by the variable-order
backward differentiation formulas of SLATEC's DASSL.  The interface (tspan, outputs, Events, OutputFcn, the solution structure
for deval) is that of lib/_matlab_ode.py; the function is in lib/_matlab_ode_stiff.py."""

import numpy as np

import _algos
import _matlab as _m
import _matlab_ode as _ode
from _matlab import _err, _text
from _matlab_ode_stiff import _real_matrix

# (options that would change the problem, and mean nothing for F(t, y, y') = 0)
_REFUSED = ("Mass", "MassSingular", "MStateDependence", "MvPattern", "InitialSlope", "NonNegative")

_ERRORS = {
    -11: "the function, its Jacobian or an event function is not finite at the start.",
    -12: "the initial values are not consistent: f(t0, y0, yp0) is not 0 within 10 times the tolerances. Change yp0, and y0 where "
         "an equation has no derivative, so that it is.",
    -13: "the equations seem to have index 2 or more at the start, or to be singular, which this method can't solve. The test "
         "works with numerical ranks and can err, mostly without a Jacobian: if the index is 0 or 1, give the exact Jacobian, both parts "
         "(odeset 'Jacobian').",
}
_TROUBLE = {
    3: "the step size fell below its minimum, so the tolerances cannot be met",
    4: "the iteration matrix is singular for all step sizes (the index may be 2 or more there, or the equations don't determine y)",
    5: "the implicit equations cannot be solved for any step size (the solution may end there, or the index be 2 or more)",
    6: "the function, its Jacobian or an event function is not finite",
    7: "a tolerance became 0 or infinite",
    8: "the tolerances are below the rounding of y",
}


def interp(step, s):
    """y and y' at the fractions s of a step: Newton's form of the interpolating polynomial, from the step's end"""
    _, h, _, hist, phi = step
    s = np.asarray(s, dtype=float)
    back = (s - 1.0) * h
    y, yp = np.tile(phi[0][:, None], (1, s.size)), np.zeros((phi.shape[1], s.size))
    p, d = np.ones(s.size), np.zeros(s.size)
    for i in range(1, len(hist)):
        w = hist[0] - hist[i]
        q = (back + (hist[0] - hist[i - 1])) / w
        d = d * q + p / w
        p = p * q
        y += np.outer(phi[i], p)
        yp += np.outer(phi[i], d)
    return y, yp


def _vector(v, name):
    if not _ode._real_vector(v):
        raise _err("ode15i: %s must be a real vector." % name)
    v = np.array(_m._arr(v), dtype=float).reshape(-1)
    if not np.all(np.isfinite(v)):
        raise _err("ode15i: %s must be finite." % name)
    return v


def solve(nargout, args):
    if len(args) < 4:
        raise _err("Not enough input arguments.")
    if len(args) > 5:
        raise _err("Too many input arguments.")
    f = _m._fn_arg(args[0])
    tspan = _vector(args[1], "tspan")
    if tspan.size < 2:
        raise _err("ode15i: tspan must be a vector of at least two real times.")
    if tspan[0] == tspan[-1]:
        raise _err("The last entry in tspan must be different from the first entry.",
                   "MATLAB:odearguments:TspanEndpointsNotDistinct")
    dts = np.diff(tspan)
    if not (np.all(dts > 0) or np.all(dts < 0)):
        raise _err("ode15i: the entries of tspan must be strictly increasing or strictly decreasing.",
                   "MATLAB:odearguments:TspanNotMonotonic")
    y0, yp0 = _vector(args[2], "y0"), _vector(args[3], "yp0")
    n = y0.size
    if n == 0:
        raise _err("ode15i: y0 must not be empty.")
    if yp0.size != n:
        raise _err("ode15i: y0 and yp0 must have the same length, not %d and %d." % (n, yp0.size))
    single = any(_m.class_(v) == "single" for v in args[1:4])
    opts = args[4] if len(args) == 5 and not _ode._is_empty(args[4]) else None
    if opts is not None and (type(opts) is not _m.Struct or _m._numel(opts) != 1):
        raise _err("ode15i: options must be a structure made by odeset.")
    _ode._checked_options("ode15i", opts)

    def o(name, default=None):
        v = _ode._opt(opts, name)
        return default if v is None else v

    def number(name, default):
        v = o(name)
        return default if v is None else float(_m._scalar(v))

    for name in _REFUSED:
        if o(name) is not None:
            raise _err("ode15i: the %s option is not supported in Sagebrush." % name)
    rtol = max(number("RelTol", 1e-3), 100 * _ode._EPS)
    atol = np.array(_m._arr(o("AbsTol", 1e-6)), dtype=float).reshape(-1)
    if atol.size not in (1, n):
        raise _err("ode15i: AbsTol must be a scalar or have one value per solution component.")
    # (Inf, no tolerance at all, as a number larger than any error, which the kernel takes)
    atol = np.ascontiguousarray(np.minimum(np.broadcast_to(atol, n), 1e200))
    t0, tf = float(tspan[0]), float(tspan[-1])
    least = number("MinStep", 0.0)
    longest = number("MaxStep", max(0.1 * abs(tf - t0), least))
    order = number("MaxOrder", 5)
    if order not in (1, 2, 3, 4, 5):
        raise _err("ode15i: MaxOrder must be 1, 2, 3, 4 or 5.")
    whole = _text(o("NormControl", _m.Char("off"))).lower() == "on"
    events, outfn, jacobian = o("Events"), o("OutputFcn"), o("Jacobian")
    events = _m._fn_arg(events) if events is not None else None
    outfn = _m._fn_arg(outfn) if outfn is not None else None
    outsel = o("OutputSel")
    outsel = np.arange(n) if outsel is None else np.array(_m._arr(outsel), dtype=int).reshape(-1) - 1
    if np.any(outsel >= n):
        raise _err("ode15i: OutputSel must index the solution's components.")
    parts = None  # (the constant ones)
    if type(jacobian) is _m.Cell:
        if _m._numel(jacobian) != 2:
            raise _err("ode15i: the Jacobian must be a cell array of two matrices, {dfdy, dfdyp}, or a function that returns them.")
        parts = list(jacobian.a)
        if all(_ode._is_empty(p) for p in parts):
            jacobian = parts = None
    elif jacobian is not None:
        if not (_m._iscallable(jacobian) or _m._istext(jacobian)):
            raise _err("ode15i: the Jacobian must be a cell array of two matrices, {dfdy, dfdyp}, or a function that returns them.")
        jacobian = _m._fn_arg(jacobian)

    def split(X):
        """t, y and y' as the caller's functions take them"""
        return [float(X[0, 0]), _m._unmat(X[0, 1:n + 1].reshape((-1, 1))), _m._unmat(X[0, n + 1:].reshape((-1, 1)))]

    def fun(X):
        r = _m._call(f, split(X))
        if not _m._isnumlike(r) or type(r) is _m.Char or _m._numel(r) != n:
            raise _err("ode15i: the function must return a vector of length %d (as y0)." % n, "MATLAB:odearguments:SizeIC")
        v = np.array(_m._farr(r)).reshape(-1)
        if np.iscomplexobj(v):
            if np.any(v.imag != 0):
                raise _err("ode15i: complex values are not supported in Sagebrush.")
            v = v.real
        return np.ascontiguousarray(v, dtype=float)

    def flat(both):
        out, empty = np.zeros(2 * n * n + 1), [_ode._is_empty(p) for p in both]
        if all(empty):
            raise _err("ode15i: the Jacobian's function returned neither dfdy nor dfdyp.")
        for i, p in enumerate(both):
            if not empty[i]:
                J = _real_matrix(p, "ode15i", "The Jacobian")
                if J.shape != (n, n):
                    raise _err("ode15i: the Jacobian must be two %d by %d matrices, dfdy and dfdyp." % (n, n))
                out[i * n * n:(i + 1) * n * n] = J.reshape(-1)
        # (0: both are given, 1: dfdy alone, 2: dfdyp alone)
        out[-1] = 1 if empty[1] else 2 if empty[0] else 0
        return out

    if parts is not None:
        parts = flat(parts)

    def jac(X):
        return parts if parts is not None else flat(_m._call(jacobian, split(X), 2))

    def evaluated(X):
        r = [np.array(_m._arr(v), dtype=float).reshape(-1) for v in _m._call(events, split(X), 3)]
        if not r[0].size == r[1].size == r[2].size:
            raise _err("ode15i: the event function's value, isterminal and direction must have the same length.")
        return np.ascontiguousarray(r[0]), np.stack((r[1] != 0, np.sign(r[2])), axis=1).astype(float)

    first, kinds = None, None
    if events is not None:
        first, kinds = evaluated(np.concatenate(([t0], y0, yp0))[None])
        if first.size == 0:
            events, first, kinds = None, None, None

    def evfun(X):
        # (the solver begins with the start, which is known)
        nonlocal first
        if first is not None:
            value, first = first, None
            return value
        value, now = evaluated(X)
        if now.shape != kinds.shape or np.any(now != kinds):
            raise _err("ode15i: the number of events and their isterminal and direction must stay the same during the "
                       "integration in Sagebrush.")
        return value

    go_on, enough = np.zeros(1), np.ones(1)
    rows, found, steps = [], [], []

    def output(X):
        rows.append(X)
        if outfn is not None:
            st = _m._call(outfn, [_m._unmat(X[:, 0].reshape((1, -1))), _m._unmat(X[:, 1:].T[outsel, :]), _ode._empty()])
            if st is not _m.NOVAL and _m._isnumlike(st) and _m._numel(st) and _m._logical_val(st):
                return enough
        return go_on

    def event(X):
        found.append(X[0])
        return go_on

    def step(X):
        end, k = float(X[0, 0]), int(X[0, 1])
        hist = X[0, 2:k + 3]
        steps.append((end, (float(hist[1]), float(hist[0] - hist[1]), X[0, k + 3:k + 3 + n], hist, X[0, k + 3:].reshape((k + 1, n)))))
        return go_on

    structure = nargout == 1
    if outfn is not None:
        _m._call(outfn, [_m._unmat(np.array([[t0, tf]])), _m._unmat(y0[outsel].reshape((-1, 1))), _m.Char("init")], 0)
    # arrays, numbers and functions: the row SOLVE of engine/algos-implicit/src/dae_bdf.rs
    got = _algos.call("implicit", "dae-bdf",
                      (y0, yp0, np.full(n, rtol), atol, tspan if tspan.size > 2 else None,
                       None if kinds is None else kinds.reshape(-1)),
                      (t0, tf, number("Refine", 1), whole, order, number("InitialStep", 0), longest, least,
                       jacobian is not None, outfn is not None or not structure, outfn is not None, structure),
                      (fun, jac, evfun, output, event, step))
    if type(got) is int:
        raise _err("ode15i: " + _ERRORS.get(got, "the solver refused its input."))
    how, reached, nsteps, bad_steps, bad_iterations, nfev, njac, rejected, nlu, nsolve = got[0].tolist()
    if outfn is not None:
        _m._call(outfn, [_ode._empty(), _ode._empty(), _m.Char("done")], 0)
    if rejected:
        _m.warning_("ode15i: the Jacobian given disagrees with the function, so finite differences were used instead.")
    if how >= 3:
        _m.warning_("ode15i: at t = %g %s; the solution so far is returned." % (reached, _TROUBLE.get(int(how), "the integration stopped")))
    nfailed = bad_steps + bad_iterations
    if _text(o("Stats", _m.Char("off"))).lower() == "on":
        _m._write("%d successful steps\n%d failed attempts\n%d function evaluations\n%d partial derivatives\n"
                  "%d LU decompositions\n%d solutions of linear systems\n" % (nsteps, nfailed, nfev, njac, nlu, nsolve))

    def num(a):
        r = _m._unmat(np.asarray(a))
        return _m._B["single"].f(1, r) if single else r

    found = np.array(found).reshape((-1, n + 2))
    ie, te, ye = found[:, 0] + 1, found[:, 1], found[:, 2:]
    if structure:
        # (a terminal event is the solution's end, inside its step)
        ys = [y0] + [st[2] if end == st[3][0] else ye[-1] for end, st in steps]
        ends = [t0] + [end for end, _ in steps]
        d = {"solver": _m.Char("ode15i"),
             "extdata": _m._struct1({"odefun": f, "options": opts if opts is not None else _ode._empty(),
                                     "varargin": _m.Cell([], (1, 0))}),
             "x": num(np.array(ends).reshape((1, -1))),
             "y": num(np.array(ys).T)}
        if o("Events") is not None:
            d["xe"], d["ye"], d["ie"] = num(te.reshape((1, -1))), num(ye.T), num(ie.reshape((1, -1)))
        d["stats"] = _m._struct1({"nsteps": nsteps, "nfailed": nfailed, "nfevals": nfev, "npds": njac, "ndecomps": nlu,
                                  "nsolves": nsolve, "tfinal": ends[-1]})
        d["idata"] = _m._struct1({"_steps": _ode._StepData("ode15i", [st for _, st in steps], ends[-1])})
        return _m._struct1(d)
    if nargout == 0 and outfn is not None:
        # (an OutputFcn takes the place of the plot)
        return _m.NOVAL
    every = np.concatenate([np.concatenate(([t0], y0))[None]] + rows)
    T, Y = every[:, :1], every[:, 1:]
    if nargout == 0:
        _m._B["plot"].f(0, _m._unmat(T), _m._unmat(Y))
        return _m.NOVAL
    out = [num(T), num(Y)]
    if nargout > 2:
        out += [num(te.reshape((-1, 1))), num(ye), num(ie.reshape((-1, 1)))]
    return out[:nargout]
