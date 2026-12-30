"""MATLAB's ode113 for Sagebrush, over the kernel of engine/algo-ode-adams-pece: Adams PECE formulas of variable order
and step.

The arguments, their checks and messages, Events, OutputFcn and the results are those of ode45 (lib/_matlab_ode.py).
The kernel integrates and calls back after each step; the output is made here, so there is no limit on it but memory.
Sagebrush's own choices: the control of order and step (engine/algo-ode-adams-pece/SPEC.md), so the steps and
statistics differ from MATLAB's, and the smallest step, 4 spacings of the numbers at t.
"""

import math

import numpy as np
import _algos

import _matlab as _m
import _matlab_ode as _ode
import _matlab_rk as _rk
from _matlab import _err, _text

_NAME = "ode113"


def interp(step, s):
    """the solution and its derivative at the fractions s of a step (an array), from (t0, h, y0, the coefficients of
    1, s, s^2, ... for each component)"""
    _, h, _, c = step
    k = np.arange(c.shape[1])
    p = np.asarray(s, dtype=float) ** k[:, None]
    return c @ p, (c[:, 1:] * k[1:]) @ p[:-1] / h


def _tspan(v):
    t = np.array(_m._arr(v), dtype=float).reshape(-1) if _ode._real_vector(v) else None
    if t is None or t.size < 2:
        raise _err("ode113: tspan must be a vector of at least two real times.")
    if not np.all(np.isfinite(t)):
        raise _err("ode113: tspan must be finite.")
    if t[0] == t[-1]:
        raise _err("ode113: the last entry of tspan must differ from the first.", "MATLAB:odearguments:TspanEndpointsNotDistinct")
    if not (np.all(t[1:] > t[:-1]) or np.all(t[1:] < t[:-1])):
        raise _err("ode113: the entries of tspan must be strictly increasing or strictly decreasing.",
                   "MATLAB:odearguments:TspanNotMonotonic")
    return t


def _start(v):
    if not _m._isnumlike(v) or type(v) is _m.Char or np.iscomplexobj(_m._arr(v)):
        raise _err("ode113: y0 must be a real vector.")
    y0 = np.array(_m._arr(v), dtype=float).reshape(-1)
    if y0.size == 0:
        raise _err("ode113: y0 must have at least one value.")
    _ode._finite_start(_NAME, y0)
    return y0


def solve(nargout, args):
    if len(args) < 3:
        raise _err("Not enough input arguments.")
    if len(args) > 4:
        raise _err("Too many input arguments.")
    f, tspan = _m._fn_arg(args[0]), _tspan(args[1])
    opts = args[3] if len(args) == 4 and not _ode._is_empty(args[3]) else None
    if opts is not None and (type(opts) is not _m.Struct or _m._numel(opts) != 1):
        raise _err("ode113: options must be a structure made by odeset.")
    _ode._checked_options(_NAME, opts)
    y0 = _start(args[2])
    n = y0.size
    single = "single" in (_m.class_(args[1]), _m.class_(args[2]))

    def option(name):
        return _ode._opt(opts, name)

    def number(name, default):
        v = option(name)
        return default if v is None else float(_m._scalar(v))

    def on(name):
        v = option(name)
        return v is not None and _text(v).lower() == "on"

    def function(name):
        v = option(name)
        return None if v is None else _m._fn_arg(v)

    for name in ("Mass", "NonNegative", "MinStep", "MvPattern", "InitialSlope"):
        if option(name) is not None:
            raise _err("ode113: the %s option is not supported in Sagebrush." % name)
    atol = option("AbsTol")
    atol = np.array([1e-6]) if atol is None else np.array(_m._arr(atol), dtype=float).reshape(-1)
    if atol.size not in (1, n):
        raise _err("ode113: AbsTol must be a scalar or have one value per solution component.")
    if atol.size != n:
        atol = np.full(n, atol[0])
    # (Inf, no tolerance at all, as the largest number, which the kernel takes)
    most = np.finfo(float).max
    atol = np.minimum(atol, most)
    refine, events, outfn = int(number("Refine", 1)), function("Events"), function("OutputFcn")
    outsel = option("OutputSel")
    outsel = slice(None) if outsel is None else np.array(_m._arr(outsel), dtype=int).reshape(-1) - 1
    structure, times = nargout == 1, tspan.size > 2
    t0, tf = float(tspan[0]), float(tspan[-1])
    direction = 1.0 if tf > t0 else -1.0
    along = direction * tspan
    calls = 0

    def slope(X):
        nonlocal calls
        r = _m._call(f, [float(X[0, 0]), _m._unmat(X[0, 1:].reshape((-1, 1)))])
        calls += 1
        if not _m._isnumlike(r) or type(r) is _m.Char or _m._numel(r) != n:
            raise _err("ode113: the ODE function must return a vector of length %d (as y0)." % n, "MATLAB:odearguments:SizeIC")
        if _m._dims(r) != (n, 1):
            raise _err("ode113: the ODE function must return a column vector.")
        v = np.array(_m._arr(r)).reshape(-1)
        if np.iscomplexobj(v):
            if np.any(v.imag != 0):
                raise _err("ode113: complex values are not supported in Sagebrush.")
            v = v.real
        return np.ascontiguousarray(v.astype(float))

    def event(t, y):
        r = _m._call(events, [float(t), _m._unmat(y.reshape((-1, 1)))], 3)
        value, terminal, way = (np.array(_m._arr(a), dtype=float).reshape(-1) for a in r)
        if not (value.size == terminal.size == way.size):
            raise _err("ode113: the event function's value, isterminal and direction must have the same length.")
        return value, terminal, way

    # (the output: times and columns of y, a chunk for each step; the ends of the steps for a structure)
    out_t, out_y = [tspan[:1]], [y0[:, None]]
    ends_t, ends_y, steps = [t0], [y0], []
    te, ye, ie = [], [], []
    nsteps, reached, k_out, before = 0, t0, 1, None
    stop, never, always = np.array([math.nan]), direction * math.inf, -direction * math.inf
    every = structure or events is not None or (refine > 1 and not times)

    def wanted():
        # (from when on the kernel has to bring a step's polynomial)
        return np.array([always if every else float(tspan[k_out]) if times and k_out < tspan.size else never])

    def begin():
        nonlocal before
        if outfn is not None:
            _m._call(outfn, [_m._unmat(np.array([[t0, tf]])), _m._unmat(y0[outsel].reshape((-1, 1))), _m.Char("init")], 0)
        if events is not None:
            before = event(t0, y0)[0]

    def located(step, tn, ynew):
        """the events of a step, noted, and where a terminal one ends the solution: (fraction of the step, t, y).  A
        terminal event in the first step counts as not terminal, as the odeset page says"""
        nonlocal before
        t, h = step[:2]
        after, terminal, way = event(tn, ynew)

        def at(s):
            return (tn, ynew) if s == 1 else (t + s * h, interp(step, [s])[0][:, 0])

        found = []
        for j in range(after.size):
            a, b = before[j], after[j]
            if (a < 0 <= b or a > 0 >= b) and (way[j] == 0 or (way[j] > 0 and b > a) or (way[j] < 0 and b < a)):
                time = _ode._called("ode113", _rk._find_event, event, lambda v: interp(step, [(v - t) / h])[0][:, 0], j, t, a, tn, b,
                                    float(max(np.spacing(abs(t)), np.spacing(abs(tn)))))
                found.append((1.0 if time == tn else (time - t) / h, j))
        found.sort()
        end = None
        for s, j in found:
            if end is not None and s > end[0] + 8 * _ode._EPS:
                break  # (events at the time of the terminal one are reported with it)
            t_event, y_event = at(s)
            te.append(t_event)
            ye.append(y_event)
            ie.append(j + 1)
            if terminal[j] and nsteps > 1 and end is None:
                end = s, t_event, y_event
        before = after
        return end

    def chunk(step, ended, t_end, y_end):
        """the output of a step: times, and y in columns.  ended: a terminal event ends the solution there, which is a row
        of its own if tspan doesn't have that time"""
        nonlocal k_out
        t, h = step[:2]
        if times:
            k = int(np.searchsorted(along, direction * t_end, side="right"))
            ts, k_out = tspan[k_out:k], k
            inside = ts[:-1] if ts.size and ts[-1] == t_end else ts
            last = inside.size < ts.size or ended
        else:
            inside = t + np.arange(1, refine) / refine * h
            # (a step of a few spacings of t has no room for all)
            inside = inside[(direction * np.diff(inside, prepend=t) > 0) & (direction * (t_end - inside) > 0)]
            last = True
        parts_t, parts_y = [], []
        if inside.size:
            parts_t.append(inside)
            parts_y.append(interp(step, (inside - t) / h)[0])
        if last:
            parts_t.append(np.array([t_end]))
            parts_y.append(y_end[:, None])
        if not parts_t:
            return None
        return (parts_t[0], parts_y[0]) if len(parts_t) == 1 else (np.concatenate(parts_t), np.concatenate(parts_y, axis=1))

    def taken(X):
        nonlocal nsteps, reached
        t, tn, y = float(X[0, 0]), float(X[0, 1]), X[0, 2:2 + n]
        if t == tn:
            begin()
            return wanted()
        nsteps += 1
        # (y at the step's start is the constant term, so nothing of the step before is kept)
        c = X[0, 2 + n:].reshape((n, -1))
        step = (t, tn - t, c[:, 0] if c.size else None, c)
        end = located(step, tn, y) if events is not None else None
        _, reached, y_end = end or (1.0, tn, y)
        if structure:
            steps.append(step)
            ends_t.append(reached)
            ends_y.append(y_end)
        new = chunk(step, end is not None, reached, y_end) if not structure or outfn is not None else None
        halt = end is not None
        if new is not None:
            if not structure:
                out_t.append(new[0])
                out_y.append(new[1])
            if outfn is not None:
                r = _m._call(outfn, [_m._unmat(new[0].reshape((1, -1))), _m._unmat(new[1][outsel, :]), _ode._empty()])
                halt = halt or bool(r is not _m.NOVAL and _m._isnumlike(r) and _m._numel(r) and _m._logical_val(r))
        return stop if halt else wanted()

    # (NaN: the kernel's own first and largest step, engine/algos-ode/src/adams_pece.rs)
    got = _algos.call("ode", "adams_pece", (y0, atol),
                      (t0, tf, min(number("RelTol", 1e-3), most), on("NormControl"), number("InitialStep", math.nan),
                       number("MaxStep", math.nan), every or times), (slope, taken))
    if type(got) is int:
        raise _err("ode113: the length of tspan must be finite.")
    status, accepted, rejected, failed = got[0].tolist()
    if status == 4:
        begin()
    if status > 1:
        _m.warning_("ode113: at t = %g the step size fell below its minimum (%g), so the tolerances cannot be met; the "
                    "solution so far is returned." % (reached, 4 * np.spacing(abs(reached))))
    if outfn is not None:
        _m._call(outfn, [_ode._empty(), _ode._empty(), _m.Char("done")], 0)
    if on("Stats"):
        _m._write("%d successful steps\n%d failed attempts\n%d function evaluations\n" % (accepted, rejected + failed, calls))

    def num(a):
        r = _m._unmat(np.asarray(a))
        return _m._B["single"].f(1, r) if single else r

    def columns(ys):
        return np.array(ys).T if ys else np.zeros((n, 0))

    if structure:
        d = {"solver": _m.Char(_NAME),
             "extdata": _m._struct1({"odefun": f, "options": opts if opts is not None else _ode._empty(),
                                     "varargin": _m.Cell([], (1, 0))}),
             "x": num(np.array(ends_t).reshape((1, -1))), "y": num(columns(ends_y))}
        if events is not None:
            d["xe"], d["ye"] = num(np.array(te).reshape((1, -1))), num(columns(ye))
            d["ie"] = num(np.array(ie, dtype=float).reshape((1, -1)))
        d["stats"] = _m._struct1({"nsteps": accepted, "nfailed": rejected + failed, "nfevals": float(calls), "tfinal": reached})
        d["idata"] = _m._struct1({"_steps": _ode._StepData(_NAME, steps, reached)})
        return _m._struct1(d)
    T, Y = np.concatenate(out_t).reshape((-1, 1)), np.concatenate(out_y, axis=1).T
    if nargout == 0:
        if outfn is None:  # (an OutputFcn takes the place of the plot)
            _m._B["plot"].f(0, _m._unmat(T), _m._unmat(Y))
        return _m.NOVAL
    out = [num(T), num(Y)]
    if nargout > 2:
        out += [num(np.array(te).reshape((-1, 1))), num(columns(ye).T), num(np.array(ie, dtype=float).reshape((-1, 1)))]
    return out[:nargout]
