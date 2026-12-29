"""MATLAB's nonstiff ODE solvers, for lib/_matlab.py: odeset and odeget,
ode45, ode23 and ode113 (lib/_packs/ode_adams_pece.py), and deval for their
solution structures; and for delay equations ddeset, ddeget and dde23
(lib/_packs/delays_dde.py).

ode45's and ode23's integration itself is lib/_matlab_rk.py's, whose head names its
public sources; here are the arguments, options, outputs and messages of the
documentation pages of odeset, odeget, ode45, ode23 and deval.
"""

import math as _math

import numpy as np

import _matlab as _m
import _matlab_rk as _rk
from _matlab import _bi, _err, _istext, _text

_EPS = 2.0 ** -52

# ------------------------------------------------------------------ odeset, odeget

# (the fields of an options structure, in the order the odeset page's
# published structures show them)
_FIELDS = ["AbsTol", "BDF", "Events", "InitialStep", "Jacobian", "JConstant", "JPattern", "Mass", "MassSingular",
           "MaxOrder", "MaxStep", "MinStep", "NonNegative", "NormControl", "OutputFcn", "OutputSel", "Refine", "RelTol",
           "Stats", "Vectorized", "MStateDependence", "MvPattern", "InitialSlope"]
_BY_LOWER = {f.lower(): f for f in _FIELDS}


def _empty():
    return np.zeros((0, 0))


def _is_empty(v):
    return _m._isnumlike(v) and type(v) is not _m.Char and _m._numel(v) == 0


def _field(name):
    if not _istext(name) or _text(name).lower() not in _BY_LOWER:
        raise _err("odeset: unrecognized property name%s." % (" '%s'" % _text(name) if _istext(name) else ""), "MATLAB:odeset:InvalidPropName")
    return _BY_LOWER[_text(name).lower()]


def _real_vector(v):
    return _m._isnumlike(v) and type(v) is not _m.Char and not np.iscomplexobj(_m._arr(v))


def _check(name, v):
    """a value as the odeset page allows it, text stored as a character
    vector (as its published structures show "on" stored as 'on')"""
    if _is_empty(v):
        return v
    if _istext(v):
        v = _m.Char(_text(v))
    if name == "RelTol" or name in ("InitialStep", "MaxStep", "MinStep"):
        if not _real_vector(v) or _m._numel(v) != 1 or not _m._scalar(v) > 0:
            raise _err("odeset: %s must be a positive scalar." % name, "MATLAB:odearguments:RelTolNotPosScalar" if name == "RelTol" else "")
    elif name == "AbsTol":
        if not _real_vector(v) or not np.all(np.array(_m._arr(v), dtype=float) > 0):
            raise _err("odeset: AbsTol must be a positive scalar or vector.", "MATLAB:odearguments:AbsTolNotPos")
    elif name == "Refine":
        if not _real_vector(v) or _m._numel(v) != 1 or not _m._scalar(v) >= 1 or _m._scalar(v) != _math.floor(_m._scalar(v)):
            raise _err("odeset: Refine must be a positive integer.")
    elif name in ("NormControl", "Stats"):
        if not _istext(v) or _text(v).lower() not in ("on", "off"):
            raise _err("odeset: %s must be \"on\" or \"off\"." % name)
    elif name in ("Events", "OutputFcn"):
        if not (_m._iscallable(v) or _istext(v)):
            raise _err("odeset: %s must be a function handle." % name)
    elif name in ("OutputSel", "NonNegative"):
        a = np.array(_m._arr(v), dtype=float).reshape(-1) if _real_vector(v) else None
        if a is None or np.any(a < 1) or np.any(a != np.floor(a)):
            raise _err("odeset: %s must be a vector of indices." % name)
    return v


@_bi("odeset")
def odeset_(nargout, *args):
    """odeset as its documentation page describes it: odeset(Name, Value,
    ...), odeset(oldopts, Name, Value, ...) and odeset(oldopts, newopts)
    (newopts' values other than [] overwrite), a structure of the page's 23
    options in its order, names in any case.  The values the page fixes are
    checked (tolerances and step sizes positive, Refine a positive integer,
    "on"/"off" switches, functions, index vectors).  With neither arguments
    nor an output it lists the options (in Sagebrush's own format)"""
    args = list(args)
    if not args and nargout == 0:
        for f in _FIELDS:
            _m._write("%17s: %s\n" % (f, "[ positive scalar | vector ]" if f == "AbsTol" else "[ ]"))
        return _m.NOVAL
    opts = {f: _empty() for f in _FIELDS}
    if args and type(args[0]) is _m.Struct:
        old = args.pop(0)
        for k, v in old.a[0].items():
            opts[_field(_m.Char(k))] = v
        if args and type(args[0]) is _m.Struct:
            new = args.pop(0)
            if args:
                raise _err("odeset: odeset(oldopts, newopts) takes two options structures.")
            for k, v in new.a[0].items():
                if not _is_empty(v):
                    f = _field(_m.Char(k))
                    opts[f] = _check(f, v)
            return _m._struct1(opts)
    if len(args) % 2:
        raise _err("odeset: name-value arguments must come in pairs.")
    for i in range(0, len(args), 2):
        f = _field(args[i])
        opts[f] = _check(f, args[i + 1])
    return _m._struct1(opts)


@_bi("odeget")
def odeget_(nargout, options, name, *default):
    """odeget as its documentation page describes it: the named option's
    value (the name in any case), or the default when it is [] or absent"""
    if type(options) is not _m.Struct or _m._numel(options) != 1:
        raise _err("odeget: the first input must be an options structure.")
    if len(default) > 1:
        raise _err("Too many input arguments.")
    f = _field(name)
    d = options.a[0]
    v = next((d[k] for k in d if k.lower() == f.lower()), None)
    if v is None or _is_empty(v):
        return default[0] if default else _empty()
    return v


# ------------------------------------------------------------------ ddeset, ddeget, dde23

_DDE_FIELDS = ["AbsTol", "Events", "InitialStep", "InitialY", "Jumps", "MaxStep", "NormControl", "OutputFcn", "OutputSel",
               "RelTol", "Stats"]


def _dde_field(name, who="ddeset"):
    """the option a name means: any case, and as few leading characters as tell it from the others"""
    key = _text(name).lower() if _istext(name) else ""
    found = [f for f in _DDE_FIELDS if f.lower() == key] or [f for f in _DDE_FIELDS if key and f.lower().startswith(key)]
    if len(found) != 1:
        raise _err("%s: %s property name%s." % (who, "ambiguous" if found else "unrecognized", " '%s'" % _text(name) if _istext(name) else ""))
    return found[0]


def _dde_check(name, v):
    if _is_empty(v):
        return v
    if name in ("InitialY", "Jumps"):
        if not _real_vector(v):
            raise _err("ddeset: %s must be a real vector." % name)
        return v
    try:
        return _check(name, v)
    except _m.MatlabError as e:
        raise _err(str(e).replace("odeset:", "ddeset:", 1)) from None


def dde_options(opts):
    """the values of an options structure that aren't [], by their full names, checked as ddeset checks them"""
    if opts is None:
        return {}
    return {f: _dde_check(f, v) for f, v in ((_dde_field(_m.Char(k)), v) for k, v in opts.a[0].items() if not _is_empty(v))}


@_bi("ddeset")
def ddeset_(nargout, *args):
    """ddeset as its documentation page describes it: ddeset(Name, Value,
    ...), ddeset(oldopts, Name, Value, ...) and ddeset(oldopts, newopts)
    (newopts' values other than [] overwrite), a structure of the page's 11
    options; a name in any case, or its first letters where they are
    enough.  With neither arguments nor an output it lists the options (in
    Sagebrush's own format)"""
    args = list(args)
    if not args and nargout == 0:
        shown = {"AbsTol": "[ positive scalar or vector {1e-6} ]", "RelTol": "[ positive scalar {1e-3} ]", "NormControl": "[ on | {off} ]", "Stats": "[ on | {off} ]"}
        for f in _DDE_FIELDS:
            _m._write("%17s: %s\n" % (f, shown.get(f, "[ ]")))
        return _m.NOVAL
    opts = {f: _empty() for f in _DDE_FIELDS}
    while args and type(args[0]) is _m.Struct:
        opts.update(dde_options(args.pop(0)))
    if len(args) % 2:
        raise _err("ddeset: name-value arguments must come in pairs.")
    for name, v in zip(args[::2], args[1::2]):
        f = _dde_field(name)
        opts[f] = _dde_check(f, v)
    return _m._struct1(opts)


@_bi("ddeget")
def ddeget_(nargout, options, name, *default):
    """ddeget as its documentation page describes it: the named option's
    value (the name as in ddeset), or the default when it is [] or absent;
    options may be []"""
    if len(default) > 1:
        raise _err("Too many input arguments.")
    f = _dde_field(name, "ddeget")
    if not _is_empty(options):
        if type(options) is not _m.Struct or _m._numel(options) != 1:
            raise _err("ddeget: the first input must be an options structure.")
        v = next((v for k, v in options.a[0].items() if k.lower() == f.lower()), None)
        if v is not None and not _is_empty(v):
            return v
    return default[0] if default else _empty()


@_bi("dde23")
def dde23_(nargout, *args):
    """dde23 as its documentation page describes it: sol = dde23(ddefun,
    delays, history, [t0 tf], options) for y'(t) = ddefun(t, y, Z) with
    constant delays, Z(:,j) being y(t - delays(j)); history is a function, a
    constant vector, or an earlier sol to go on from; the options are
    ddeset's.  sol has solver, history, x, y, yp, with Events xe, ye and ie, and
    Sagebrush's stats and idata; deval gives y and its slope at any time.
    Every point where a derivative up to the third may jump is a mesh
    point.  Sagebrush's own choices: the step size control (SciPy's, with a second
    error estimate), so its steps differ from MATLAB's, isterminal and
    direction must stay the same during a run, and a plot after the run
    when there is no output"""
    from _packs import delays_dde
    return delays_dde.dde23(nargout, args)


# ------------------------------------------------------------------ the solvers

def _opt(opts, name):
    if opts is None:
        return None
    d = opts.a[0]
    v = next((d[k] for k in d if k.lower() == name.lower()), None)
    return None if v is None or _is_empty(v) else v


def _checked_options(solver, opts):
    """an options structure as the solver reads it: a field assigned after odeset made it is checked as odeset checks
    it, and MinStep is not above MaxStep"""
    if opts is None:
        return
    for k, v in opts.a[0].items():
        _check(_field(_m.Char(k)), v)
    lo, hi = _opt(opts, "MinStep"), _opt(opts, "MaxStep")
    if lo is not None and hi is not None and float(_m._scalar(lo)) > float(_m._scalar(hi)):
        raise _err("%s: MinStep must not be greater than MaxStep." % solver)


def _finite_start(solver, y0):
    if not np.all(np.isfinite(y0)):
        raise _err("%s: the initial conditions must be finite." % solver)


def _called(solver, f, *args, **kw):
    """f(...), its refusal as the solver's error"""
    try:
        return f(*args, **kw)
    except ValueError as e:
        raise _err("%s: %s" % (solver, e))


def _column(y):
    """the values y as a column, in their class"""
    return _m._box(np.array(y).reshape((1, -1)))


def _solve(solver, nargout, args):
    if len(args) < 3:
        raise _err("Not enough input arguments.")
    if len(args) > 4:
        raise _err("Too many input arguments.")
    f = _m._fn_arg(args[0])
    tspan = np.array(_m._arr(args[1])).reshape(-1) if _real_vector(args[1]) else None
    if tspan is None or tspan.size < 2:
        raise _err("%s: tspan must be a vector of at least two real times." % solver)
    if not np.all(np.isfinite(tspan)):
        raise _err("%s: tspan must be finite." % solver)
    if tspan[0] == tspan[-1]:
        raise _err("%s: the last entry of tspan must differ from the first." % solver, "MATLAB:odearguments:TspanEndpointsNotDistinct")
    d = np.diff(tspan.astype(float))
    if not (np.all(d > 0) or np.all(d < 0)):
        raise _err("%s: the entries of tspan must be strictly increasing or strictly decreasing." % solver,
                   "MATLAB:odearguments:TspanNotMonotonic")
    if not _m._isnumlike(args[2]) or type(args[2]) is _m.Char:
        raise _err("%s: y0 must be a vector of numbers." % solver)
    y0 = np.array(_m._arr(args[2])).reshape(-1)
    if y0.dtype.kind not in "fc":
        y0 = y0.astype(float)
    n = y0.size
    opts = args[3] if len(args) == 4 and not _is_empty(args[3]) else None
    if opts is not None and (type(opts) is not _m.Struct or _m._numel(opts) != 1):
        raise _err("%s: options must be a structure made by odeset." % solver)
    _checked_options(solver, opts)
    _finite_start(solver, y0)
    for name in ("Mass", "MvPattern", "InitialSlope"):
        if _opt(opts, name) is not None:
            raise _err("%s: the %s option is not supported in Sagebrush." % (solver, name))

    def number(name):
        v = _opt(opts, name)
        return None if v is None else float(_m._scalar(v))

    def vector(name):
        v = _opt(opts, name)
        return None if v is None else np.array(_m._arr(v), dtype=float).reshape(-1)

    def on(name):
        v = _opt(opts, name)
        return v is not None and _text(v).lower() == "on"

    def fun(t, y):
        r = _m._call(f, [_m._box(np.array([[t]])), _column(y)])
        if not _m._isnumlike(r) or type(r) is _m.Char or _m._numel(r) != n:
            raise _err("%s: the ODE function must return a vector of length %d (as y0)." % (solver, n), "MATLAB:odearguments:SizeIC")
        if _m._dims(r) != (n, 1):
            raise _err("%s: the ODE function must return a column vector." % solver, "MATLAB:odearguments:FoNotColumnVector")
        return np.array(_m._arr(r)).reshape(-1)

    events, outfn = _opt(opts, "Events"), _opt(opts, "OutputFcn")
    evfun = out = None
    if events is not None:
        events = _m._fn_arg(events)

        def evfun(t, y):
            return [np.array(_m._arr(v)).reshape(-1) for v in _m._call(events, [_m._box(np.array([[t]])), _column(y)], 3)]
    if outfn is not None:
        outfn = _m._fn_arg(outfn)

        def out(t, y, flag):
            if flag == "done":
                _m._call(outfn, [_empty(), _empty(), _m.Char(flag)], 0)
                return False
            y = y.reshape((-1, 1)) if y.ndim == 1 else y
            a = [_m._box(np.array(t).reshape((-1, 1))), _m._unmat(y)]
            if flag:
                _m._call(outfn, a + [_m.Char(flag)], 0)
                return False
            r = _m._call(outfn, a + [_empty()])
            return r is not _m.NOVAL and _m._isnumlike(r) and _m._numel(r) > 0 and bool(_m._logical_val(r))

    sol = _called(solver, _rk.solve, solver, fun, tspan, y0, reltol=number("RelTol"), abstol=vector("AbsTol"),
                  normcontrol=on("NormControl"), initialstep=number("InitialStep"), maxstep=number("MaxStep"),
                  refine=number("Refine"), nonnegative=vector("NonNegative"), events=evfun, outputfcn=out,
                  outputsel=vector("OutputSel"), minstep=number("MinStep"))
    if sol.status == "minstep":
        _m.warning_("%s: the integration stopped at t = %g: the tolerances cannot be met there with a step of %.3g, the "
                    "least allowed. The solution up to that time is returned." % (solver, sol.tstop, sol.hmin))
    elif sol.status == "nonfinite":
        _m.warning_("%s: the ODE function's value at the start is Inf or NaN, so no step was taken." % solver)
    if on("Stats"):
        _m._write("%d successful steps\n%d failed attempts\n%d function evaluations\n" % (sol.nsteps, sol.nfailed, sol.nfevals))

    def num(a):
        """an array in MATLAB's axis order as a value of its class"""
        return _m._unmat(a)

    def row(a):
        return num(np.asarray(a).reshape((1, -1)))

    if nargout == 1:
        # (x, y: the steps' ends, without Refine's points; the last is where the integration ended)
        cls, ycls = sol.t.dtype, sol.y.dtype
        xs = [tspan[0]] + [s.t1 for s in sol.steps[:-1]] + ([sol.tstop] if sol.steps else [])
        ys = [y0] + [s.y1 for s in sol.steps[:-1]] + ([sol.steps[-1](sol.tstop)] if sol.steps else [])
        d = {"solver": _m.Char(solver),
             "extdata": _m._struct1({"odefun": f, "options": opts if opts is not None else _empty(),
                                     "varargin": _m.Cell([], (1, 0))}),
             "x": row(np.array(xs, dtype=cls)), "y": num(np.array(ys, dtype=ycls).T)}
        if events is not None:
            # (in MATLAB's order: xe, ye and ie after y, before stats and idata, as observed in MATLAB R2026b)
            d["xe"], d["ye"], d["ie"] = row(sol.te), num(sol.ye.T), row(sol.ie.astype(float))
        d["stats"] = _m._struct1({"nsteps": float(sol.nsteps), "nfailed": float(sol.nfailed), "nfevals": float(sol.nfevals),
                                  "tfinal": float(sol.tstop)})
        d["idata"] = _m._struct1({"_steps": _StepData(solver, list(sol.steps), sol.tstop)})
        return _m._struct1(d)
    T, Y = num(sol.t.reshape((-1, 1))), num(sol.y)
    if nargout == 0:
        if outfn is None:
            _m._B["plot"].f(0, T, Y)
        # (else the OutputFcn takes the place of the plot)
        return _m.NOVAL
    return [T, Y, num(sol.te.reshape((-1, 1))), num(sol.ye), num(sol.ie.astype(float).reshape((-1, 1)))][:nargout]


class _StepData:
    """a solution's steps, for deval (an opaque value in sol.idata), and
    where the solution ends (sol.x(end): a terminal event's, inside its
    step's interpolant).  ode45's and ode23's steps are lib/_matlab_rk.py's,
    the others' tuples that begin with the time and the length of the step"""
    __slots__ = ("solver", "steps", "end")

    def __init__(self, solver, steps, end):
        self.solver, self.steps, self.end = solver, steps, end

    def bounds(self, i):
        s = self.steps[i]
        return (s.t0, s.t1) if isinstance(s, _rk.Step) else (s[0], s[0] + s[1])

    def value(self, i, t, slope):
        """the solution and, if asked, its slope at t in step i"""
        s = self.steps[i]
        if isinstance(s, _rk.Step):
            return s(t), s.slope(t) if slope else None
        at = [(t - s[0]) / s[1]]
        if self.solver == "ode113":
            from _packs import ode_adams_pece
            y, yp = ode_adams_pece.interp(s, at)
        elif self.solver == "ode15i":
            from _packs import implicit_dae_bdf
            y, yp = implicit_dae_bdf.interp(s, at)
        else:
            import _matlab_ode_stiff
            y, yp = _matlab_ode_stiff.interp(self.solver, s, at)
        return y[:, 0], yp[:, 0]


@_bi("ode45")
def ode45_(nargout, *args):
    """ode45 as its documentation page describes it: [t, y] = ode45(odefun,
    tspan, y0, options), [t, y, te, ye, ie] with Events, and sol =
    ode45(...) for deval.  Refine is 4 by default; the options are odeset's
    RelTol, AbsTol, NormControl, NonNegative, InitialStep, MinStep,
    MaxStep, Refine, Stats, Events, OutputFcn and OutputSel.  Mass and the
    DAE options are refused.  The steps are lib/_matlab_rk.py's, so their number
    and places are Sagebrush's own.  Without an output the solution is
    plotted after the integration (MATLAB plots it as it goes)"""
    return _solve("ode45", nargout, list(args))


@_bi("ode23")
def ode23_(nargout, *args):
    """ode23 as its documentation page describes it: the interface and options of ode45, Refine 1 by default"""
    return _solve("ode23", nargout, list(args))


@_bi("ode113")
def ode113_(nargout, *args):
    """ode113 as its documentation page describes it: as ode45 (the same interface and options, Refine 1 by default),
    with the Adams-Bashforth-Moulton PECE formulas of variable order (1 to 13) and step of Shampine and Gordon.  For
    nonstiff problems with tight tolerances or a function that takes long: it calls the function twice a step at most.
    A component that starts far below AbsTol and
    grows can end wrong in size, time or sign, without a warning: lower AbsTol for such a component, below the smallest amount
    that matters.
    Mass, NonNegative, MinStep and the DAE options are refused"""
    from _packs import ode_adams_pece as _side
    return _side.solve(nargout, list(args))


@_bi("deval")
def deval_(nargout, *args):
    """deval as its documentation page describes it: deval(sol, x) or
    deval(x, sol), with idx for some components, and [y, yp], the
    interpolated solution and its slope at points of [sol.x(1) sol.x(end)],
    for the ODE solvers' solution structures (the solvers' own interpolants)"""
    args = list(args)
    if len(args) < 2:
        raise _err("Not enough input arguments.")
    if type(args[0]) is _m.Struct:
        sol, x = args[0], args[1]
    elif type(args[1]) is _m.Struct:
        x, sol = args[0], args[1]
    else:
        raise _err("deval: the solution structure must be the first or second input.")
    idx = args[2] if len(args) > 2 else None
    dd = sol.a[0]
    if _istext(dd.get("solver")) and _text(dd["solver"]) == "bvp4c":
        import _matlab_bvp
        return _deval_out(nargout, *_matlab_bvp.values(sol, np.array(_m._arr(x), dtype=float).reshape(-1)), idx)
    data = dd.get("idata")
    sd = data.a[0].get("_steps") if type(data) is _m.Struct else None
    # (sol.x in single: its ends are the interval's, rounded, and can lie beyond it)
    single = "x" in dd and _m.class_(dd["x"]) == "single"
    if hasattr(sd, "at"):
        # (a solution of dde23, lib/_packs/delays_dde.py)
        return _deval_dde(nargout, sd, x, idx, single)
    if not isinstance(sd, _StepData):
        raise _err("deval: the solution structure must come from ode45, ode23, ode113, ode15s, ode23s, ode23tb, ode15i, bvp4c or dde23 in Sagebrush.")
    xs = np.array(_m._arr(x), dtype=float).reshape(-1)
    steps = sd.steps
    if not steps:
        raise _err("deval: the solution has no steps.")
    # (the solution's own interval, [sol.x(1) sol.x(end)], as the page says:
    # it ends where a terminal event ended it, inside its last step)
    first = sd.bounds(0)
    way = 1 if first[1] > first[0] else -1
    lo, hi = min(first[0], sd.end), max(first[0], sd.end)
    if single:
        xs = _within(xs, lo, hi)
    slack = 4 * np.spacing(max(abs(lo), abs(hi)))
    ends = np.array([way * sd.bounds(i)[1] for i in range(len(steps))])
    Y, YP = [], []
    for xv in xs:
        # (a few spacings of the numbers there beyond an end are the end, rounded)
        if not lo - slack <= xv <= hi + slack:
            raise _err("deval: the points must lie in the interval of integration, [sol.x(1) sol.x(end)].")
        xv = min(max(float(xv), lo), hi)
        i = min(int(np.searchsorted(ends, way * xv)), len(steps) - 1)
        yv, ypv = sd.value(i, xv, nargout > 1)
        Y.append(yv)
        YP.append(ypv)
    n = np.size(sd.value(0, first[0], False)[0])
    Y = np.array(Y).T if Y else np.zeros((n, 0))
    YP = np.array(YP).T if nargout > 1 and YP else np.zeros((n, 0))
    return _deval_out(nargout, Y, YP, idx)


def _within(xs, lo, hi):
    """points between lo and hi rounded to single, those beyond lo and hi moved there"""
    a, b = float(np.float32(lo)), float(np.float32(hi))
    return np.where((xs < lo) & (xs >= a), lo, np.where((xs > hi) & (xs <= b), hi, xs))


def _deval_out(nargout, Y, YP, idx):
    """deval's results: the solution's components idx (None: all)"""
    if idx is not None:
        fi = np.array(_m._arr(idx), dtype=float).reshape(-1) if _real_vector(idx) else np.array([0.5])
        ii = np.where(fi == np.floor(fi), fi, 0).astype(int) - 1
        if np.any(ii < 0) or np.any(ii >= len(Y)):
            raise _err("deval: idx must index the solution's components.")
        Y, YP = Y[ii, :], YP[ii, :] if nargout > 1 else YP
    return _m._unmat(Y) if nargout <= 1 else [_m._unmat(Y), _m._unmat(YP)][:nargout]


def _deval_dde(nargout, sol, x, idx, single=False):
    if not _real_vector(x):
        raise _err("deval: the points must be real numbers.")
    xs = np.array(_m._arr(x), dtype=float).reshape(-1)
    lo, hi = sol.start, sol.end
    if single:
        xs = _within(xs, lo, hi)
    # (a few spacings of the numbers there beyond an end are the end, rounded)
    slack = 4 * np.spacing(max(abs(lo), abs(hi)))
    if not np.all((xs >= lo - slack) & (xs <= hi + slack)):
        raise _err("deval: the points must lie in the interval of integration, [sol.x(1) sol.x(end)].")
    y, yp = sol.at(np.clip(xs, lo, hi))
    return _deval_out(nargout, np.ascontiguousarray(y.T), np.ascontiguousarray(yp.T), idx)


# (loaded lazily: wrapped for sparse arguments as the start's built-ins are, if sparse matrices are already active)
_m._lazy_loaded(__name__)
