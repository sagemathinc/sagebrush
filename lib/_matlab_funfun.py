"""MATLAB's function functions, for lib/_matlab.py: the optimization
options (optimset, optimget) and, as they are added, the solvers that take
them.  Each comes from MATLAB's documentation pages and the published
algorithms its docstring cites; where neither fixes a detail, the choice is
Sagebrush's own and says so.  Each registers a built-in in _matlab's table
(_bs/_bi), the same way lib/_matlab.py's do.
"""

import math as _math

import numpy as np

import _matlab as _m
from _matlab import _bs, _bi, _err, _istext, _text

# ------------------------------------------------------------------ optimset, optimget

# (the options the optimset page documents, in its order)
_OPTIONS = ["Display", "FunValCheck", "MaxFunEvals", "MaxIter", "OutputFcn", "PlotFcns", "TolFun", "TolX"]
# (and the older names, from the optimoptions page's table, of those of the Optimization Toolbox solvers' options that
# fsolve, fminunc, lsqcurvefit and linprog read from such a structure, lib/_matlab_optim._options; in a structure only
# when they are set)
_TOOLBOX_OPTIONS = ["Algorithm", "GradObj", "Jacobian", "TolCon"]

# (each solver's defaults, as the optimset page gives them; a default that
# depends on the problem, such as fminsearch's 200 times the number of
# variables, stays empty, and the solver applies it)
_EPS = 2.220446049250313e-16
_DEFAULTS = {
    "fzero": {"Display": "notify", "FunValCheck": "off", "TolX": _EPS},
    "fminbnd": {"Display": "notify", "FunValCheck": "off", "MaxFunEvals": 500.0, "MaxIter": 500.0, "TolX": 1e-4},
    "fminsearch": {"Display": "notify", "FunValCheck": "off", "TolFun": 1e-4, "TolX": 1e-4},
    "lsqnonneg": {"Display": "notify"},
}


def _option_name(name, fname="optimset"):
    """an option's full name from enough leading characters, case ignored,
    as the optimset page allows"""
    low = name.lower()
    known = _OPTIONS + _TOOLBOX_OPTIONS
    exact = [o for o in known if o.lower() == low]
    if exact:
        return exact[0]
    hits = [o for o in known if o.lower().startswith(low)]
    if len(hits) == 1 and low:
        return hits[0]
    if not hits:
        raise _err("%s: unrecognized parameter name '%s'." % (fname, name), "MATLAB:optimset:InvalidParamNameWithLink" if fname == "optimset" else "")
    raise _err("%s: ambiguous parameter name '%s' (%s)." % (fname, name, ", ".join(hits)))


def _check_value(name, v):
    """an option's value as the optimset page allows it (its listing:
    Display and FunValCheck one of their words, stored in lower case;
    MaxFunEvals and MaxIter positive integers; TolFun and TolX nonnegative
    real scalars; OutputFcn a function handle or a cell array of them), or
    [] for unset; PlotFcns a function's name (kept as a character vector, as
    the page's display shows it) or handle, or a cell array of them"""
    if v is None or _is_empty(v):
        return v
    if name == "Algorithm":
        if not _istext(v):
            raise _err("optimset: Algorithm must be text.")
        return v
    if name in ("Display", "FunValCheck", "GradObj", "Jacobian"):
        words = ("notify", "final", "off", "none", "iter") if name == "Display" else ("on", "off")
        if not _istext(v) or _text(v).lower() not in words:
            raise _err("optimset: %s must be %s." % (name, ", ".join("'%s'" % w for w in words[:-1]) + " or '%s'" % words[-1]))
        return _m.Char(_text(v).lower())
    if name in ("MaxFunEvals", "MaxIter", "TolFun", "TolX", "TolCon"):
        ok = not _istext(v) and _m._isnumlike(v) and type(v) is not _m.Sparse and _m._numel(v) == 1 \
            and not np.iscomplexobj(_m._arr(v))
        x = float(_m._scalar(v)) if ok else _math.nan
        if name in ("MaxFunEvals", "MaxIter"):
            if not (ok and x > 0 and x == _math.floor(x) and _math.isfinite(x)):
                raise _err("optimset: %s must be a positive integer." % name)
        elif not (ok and x >= 0):
            raise _err("optimset: %s must be a nonnegative real scalar." % name)
        return v
    if name == "OutputFcn":
        fs = v.a if type(v) is _m.Cell else [v]
        if not all(_m._iscallable(f) for f in fs):
            raise _err("optimset: OutputFcn must be a function handle or a cell array of function handles.")
        return v
    if name == "PlotFcns":
        fs = v.a if type(v) is _m.Cell else [v]
        if not all(_m._iscallable(f) or _istext(f) and _text(f) for f in fs):
            raise _err("optimset: PlotFcns must be a function name or handle, or a cell array of function names or handles.")
        return _m.Char(_text(v)) if _istext(v) else v
    return v


def _empty():
    return np.zeros((0, 0))


def _value(v):
    return _m.Char(v) if isinstance(v, str) else v


def _new_options():
    return {o: _empty() for o in _OPTIONS}


def _is_empty(v):
    return _m._isnumlike(v) and type(v) is not _m.Char and _m._numel(v) == 0


@_bi("optimset")
def optimset_(nargout, *args):
    """optimset as documented: optimset() is a structure of every option,
    all []; optimset(solver) (a name or handle of fzero, fminbnd,
    fminsearch or lsqnonneg) holds that solver's defaults; Name, Value pairs
    (enough leading characters, case ignored) set options, starting from an
    old structure if one is given; optimset(oldopts, newopts) takes
    newopts' nonempty values over oldopts'.  With neither arguments nor an
    output it lists the options and their values (in Sagebrush's own
    format).  The Optimization Toolbox names Algorithm, GradObj, Jacobian and
    TolCon are taken too, for fsolve, fminunc, lsqcurvefit and linprog"""
    args = list(args)
    if not args:
        if nargout == 0:
            for o, vals in (("Display", "'notify' | 'final' | 'off' | 'none' | 'iter'"), ("FunValCheck", "'off' | 'on'"),
                            ("MaxFunEvals", "positive integer"), ("MaxIter", "positive integer"),
                            ("OutputFcn", "function | cell array of functions"), ("PlotFcns", "function | cell array of functions"),
                            ("TolFun", "nonnegative scalar"), ("TolX", "nonnegative scalar")):
                _m._write("%15s: %s\n" % (o, vals))
            return _m.NOVAL
        return _m._struct1(_new_options())
    opts = _new_options()
    if len(args) == 1 and (_istext(args[0]) or _m._iscallable(args[0])):
        name = _text(args[0]) if _istext(args[0]) else getattr(args[0], "name", None) or _text(_m._B["func2str"].f(1, args[0])).lstrip("@")
        if name not in _DEFAULTS:
            raise _err("optimset: no default options for '%s' (fzero, fminbnd, fminsearch and lsqnonneg have them)." % name)
        for k, v in _DEFAULTS[name].items():
            opts[k] = _value(v)
        return _m._struct1(opts)
    if args and type(args[0]) is _m.Struct:
        old = args.pop(0)
        if _m._numel(old) != 1:
            raise _err("optimset: an options structure must be a scalar structure.")
        for k, v in old.a[0].items():
            name = _option_name(k)
            opts[name] = _check_value(name, v)
        if args and type(args[0]) is _m.Struct:
            new = args.pop(0)
            if args or _m._numel(new) != 1:
                raise _err("optimset: optimset(oldopts, newopts) takes two options structures.")
            for k, v in new.a[0].items():
                if not _is_empty(v):
                    name = _option_name(k)
                    opts[name] = _check_value(name, v)
            return _m._struct1(opts)
    if len(args) % 2:
        raise _err("optimset: name-value arguments must come in pairs.")
    for k in range(0, len(args), 2):
        if not _istext(args[k]):
            raise _err("optimset: a parameter name must be text.")
        name = _option_name(_text(args[k]))
        opts[name] = _check_value(name, args[k + 1])
    return _m._struct1(opts)


@_bi("optimget")
def optimget_(nargout, options, name, *default):
    """optimget as documented: the value of the option with that name
    (enough leading characters, case ignored) in an options structure, or
    the given default when it is not set (absent or [])"""
    if type(options) is not _m.Struct or _m._numel(options) != 1:
        raise _err("optimget: the first input must be an options structure.")
    if not _istext(name):
        raise _err("optimget: the parameter name must be text.")
    if len(default) > 1:
        raise _err("Too many input arguments.")
    full = _option_name(_text(name), "optimget")
    d = options.a[0]
    v = next((d[k] for k in d if k.lower() == full.lower()), None)
    if v is None or _is_empty(v):
        return default[0] if default else _empty()
    return v


# ------------------------------------------------------------------ the solvers' common parts

def _opt(options, name, solver=None):
    """an option's value from an options structure, or the solver's
    default (as optimset gives it) when it is absent or [] (None with no
    solver)"""
    v = None
    if options is not None:
        d = options.a[0]
        v = next((d[k] for k in d if k.lower() == name.lower()), None)
    if v is None or _is_empty(v):
        v = _DEFAULTS[solver].get(name) if solver else None
    if v is not None and _istext(v):
        # (the option words in any case, also from a structure built by hand)
        v = _text(v).lower() if name in ("Display", "FunValCheck") else _text(v)
    return v


def _options_arg(options, solver):
    if options is None or _is_empty(options):
        return None
    if type(options) is not _m.Struct or _m._numel(options) != 1:
        raise _err("%s: options must be a scalar structure, typically made by optimset." % solver)
    return options


def _display(options, solver):
    v = _opt(options, "Display", solver)
    v = "off" if v == "none" else v
    if v not in ("off", "iter", "final", "notify"):
        raise _err("%s: Display must be 'notify', 'final', 'off', 'none' or 'iter'." % solver)
    return v


def _output_fcns(options, solver):
    """the functions to call at each iteration: the OutputFcn option's, then
    PlotFcns', each with its axes"""
    v = _opt(options, "OutputFcn", solver)
    fs = [] if v is None else v.a if type(v) is _m.Cell else [v]
    return [_m._fn_arg(f) for f in fs] + _plot_fcns(options, solver)


def _plot_fcns(options, solver):
    """the PlotFcns option as a list of _PlotFcn, all in one new figure.
    optimplotfunccount is refused: the documentation does not say how its
    figure looks, and that it is not for fzero"""
    v = _opt(options, "PlotFcns", solver)
    fs = [] if v is None else v.a if type(v) is _m.Cell else [_m.Char(v) if isinstance(v, str) else v]
    for f in fs:
        if (_text(f) if _istext(f) else getattr(f, "name", None)) == "optimplotfunccount":
            raise _err("fzero: the plot function optimplotfunccount is not available for fzero." if solver == "fzero" else
                       "%s: the plot function optimplotfunccount is not supported in Sagebrush (optimplotx and optimplotfval are)." % solver)
    shared = {}
    return [_PlotFcn(_m._fn_arg(f), shared, k + 1, len(fs)) for k, f in enumerate(fs)]


_PLOT_NAME = "Optimization Plot Function"


class _PlotFcn:
    """a plot function of a solver's run: called as an output function is,
    with its own axes the current one.  The figure's name is the documented
    one.  Sagebrush's own choices, where the pages fix nothing: each run has
    a new figure, the axes are one below the other, and after each call the
    figure that was current before is current again (unless it is an earlier
    run's), so that an output function or the program goes on drawing where
    it was"""

    def __init__(self, f, shared, k, n):
        self.f, self.shared, self.k, self.n, self.ax = f, shared, k, n, None

    def call(self, nargout, args):
        p = _m._plot_module()
        before = p._current_figure()
        fig = self.shared.get("figure")
        if fig is None:
            fig = self.shared["figure"] = p.call("figure", 1, [_m.Char(t) for t in (
                "Name", _PLOT_NAME, "NumberTitle", "off")])
        if fig.valid:
            p._select(fig)
            if self.ax is None:
                self.ax = p.call("subplot", 1, [float(self.n), 1.0, float(self.k)])
            elif self.ax.valid and self.ax.figure() is fig:
                fig.current_axes = self.ax
        try:
            return self.f.call(nargout, args)
        finally:
            if before is not None and before.valid and _text(before.props["Name"]) != _PLOT_NAME:
                p._select(before)


def _call_output(fcns, x, values, state):
    """call each output function as stop = outfun(x, optimValues, state);
    true if any asks to stop.  The start is two calls, 'init' and then
    'iter' for iteration 0, as the published history an fminsearch output
    function records shows"""
    stop = False
    for st in (("init", "iter") if state == "init" else (state,)):
        for f in fcns:
            r = _m._call(f, [x, _m._struct1(dict(values)), _m.Char(st)])
            stop = _m._logical_val(r) or stop
        if stop:
            break
    return stop


def _single_round(v):
    return float(np.float32(v))


def _same_round(v):
    return v


# ------------------------------------------------------------------ fzero

class _ZeroFun:
    """fun for fzero: a real scalar value of a real scalar x, counted; its
    precision is x0's, and single too when the values at the start are all
    single and the starting points are single numbers (settle). Later, a
    single value is only a value: the points stay double, and fval is fun's
    value at the x returned"""

    def __init__(self, f, single, check):
        self.f, self.single, self.check, self.count = f, single, check, 0
        self.values_single = True

    def settle(self, xs):
        if self.values_single and all(_single_round(x) == x for x in xs):
            self.single = True

    def __call__(self, x):
        arg = _m._canon(np.array([[x]], dtype=np.float32)) if self.single else x
        r = _m._call(self.f, [arg])
        self.count += 1
        if not _m._isnumlike(r) or type(r) is _m.Char or _m._numel(r) != 1:
            raise _err("fzero: the function must return a numeric scalar.")
        if _m.class_(r) != "single":
            self.values_single = False
        a = _m._arr(r).reshape(-1)[0]
        if np.iscomplexobj(a) and a.imag != 0:
            if self.check:
                raise _err("fzero: the function returned a complex value at x = %g (FunValCheck is on)." % x)
            return complex(a)
        v = float(a.real) if np.iscomplexobj(a) else float(a)
        if self.check and not _math.isfinite(v):
            raise _err("fzero: the function returned %s at x = %g (FunValCheck is on)." % (_m._special(v), x))
        return _single_round(v) if self.single else v


def _changes_sign(u, v):
    return u == 0 or v == 0 or (u < 0) != (v < 0)


def _fzero_row(count, x, fx, proc):
    _m._write("%5.0f%16.6g%14.6g        %s\n" % (count, x, fx, proc))


def _fzero_search_row(count, a, fa, b, fb, proc):
    _m._write("%5.0f%16.6g%14.6g%14.6g%14.6g               %s\n" % (count, a, fa, b, fb, proc))


def _fzero_search(F, x0, show, outs):
    """Look outward from a scalar x0 for a sign change.  As fzero's
    published iterative displays show, step k tries a = x0 - dx*sqrt(2)^k
    and then b = x0 + dx*sqrt(2)^k, with dx = x0/50, and stops at the first
    value whose sign differs from the other end's.  For x0 = 0, where that
    rule gives no step, the search is on the scale of 0.1: dx = 0.1/50.
    That scale is GNU Octave's (observed: Octave's fzero tries the same
    multiples of x0 from any start, 0.99 x0, 1.025 x0, 0.95 x0, ..., and
    from x0 = 0 exactly those multiples of 0.1: 0.099, 0.1025, 0.095, ...).
    Ending the search (exitflag -6) when the next a or b would overflow is
    Sagebrush's own choice.  Returns
    (a, fa, b, fb, k, flag, x, fx) where flag is None when it found a sign
    change"""
    fx0 = F(x0)
    if type(fx0) is complex or not _math.isfinite(fx0):
        raise _err("Initial function value must be finite and real.", "MATLAB:fzero:ValueAtInitGuessComplexOrNotFinite")
    F.settle([x0])
    R = _single_round if F.single else _same_round
    if show:
        _m._write("Search for an interval around %g containing a sign change:\n" % x0)
        _m._write(" Func-count    a          f(a)             b          f(b)                    Procedure\n")
        _fzero_search_row(1, x0, fx0, x0, fx0, "initial interval")
    vals = {"funccount": 1.0, "fval": fx0, "iteration": 0.0, "procedure": _m.Char("initial interval")}
    if outs and _call_output(outs, x0, vals, "init"):
        return None, None, None, None, 0, -1, x0, fx0
    a = b = x0
    fa = fb = fx0
    if fx0 == 0:
        return a, fa, b, fb, 0, None, x0, fx0
    dx = (x0 if x0 != 0 else 0.1) / 50 or _math.copysign(5e-324, x0)  # (never 0, for a subnormal x0)
    k = 0
    while True:
        k += 1
        try:
            step = R(_math.ldexp(dx, k // 2) * (_math.sqrt(2) if k % 2 else 1.0))
        except OverflowError:
            # (math.ldexp raises, as CPython's, beyond the doubles: out of range, below)
            step = _math.inf
        na, nb = R(x0 - step), R(x0 + step)
        if not (_math.isfinite(na) and _math.isfinite(nb)):
            return a, fa, b, fb, k - 1, -6, None, None
        a = na
        fa = F(a)
        bad = type(fa) is complex or not _math.isfinite(fa)
        if bad or not _changes_sign(fa, fb):
            if not bad:
                b = nb
                fb = F(b)
                bad = type(fb) is complex or not _math.isfinite(fb)
        if show:
            if type(fa) is complex or type(fb) is complex:
                _m._write("%5.0f%16.6g%14s%14.6g%14s               search\n" % (F.count, a, _fmt_val(fa), b, _fmt_val(fb)))
            else:
                _fzero_search_row(F.count, a, fa, b, fb, "search")
        for x, fx in ((a, fa), (b, fb)):
            if type(fx) is complex:
                return a, fa, b, fb, k, -4, x, fx
            if not _math.isfinite(fx):
                return a, fa, b, fb, k, -3, x, fx
        vals = {"funccount": float(F.count), "fval": fb, "iteration": float(k), "procedure": _m.Char("search")}
        if outs and _call_output(outs, b, vals, "iter"):
            return a, fa, b, fb, k, -1, b, fb
        if _changes_sign(fa, fb):
            return a, fa, b, fb, k, None, None, None


def _fmt_val(v):
    return "complex" if type(v) is complex else "%.6g" % v


_FMAX = 1.7976931348623157e308


def _fzero_brent(F, a, fa, b, fb, tol, show, outs, it0):
    """Brent's zero-finder (R. P. Brent, Algorithms for Minimization without
    Derivatives, Prentice-Hall 1973, chapter 4, procedure zero; the Fortran
    zeroin of Forsythe, Malcolm and Moler, Computer Methods for Mathematical
    Computations, Prentice-Hall 1976, section 7.2): on [a, b], where f
    changes sign, keep b the best point and c the other end of the
    bracket, and take an inverse quadratic (or, with two points, secant)
    step when it falls well inside the bracket and shrinks fast enough, and
    bisection otherwise, until the bracket is within
    tol1 = 2*u*|b| + tol/2 (u the unit roundoff, 2^-53 or 2^-24 in single)
    or f(b) = 0.  Each step rounds in the working precision.  Returns
    (b, fb, iterations, stopped by an output function)"""
    R = _single_round if F.single else _same_round
    u = 2.0 ** -24 if F.single else 2.0 ** -53
    tol = R(tol)
    c, fc = a, fa
    # (a bracket wider than the largest double, [-1e308 1e308]: its width is that double)
    width = lambda p, q: max(-_FMAX, min(_FMAX, R(p - q))) if not F.single else R(p - q)
    d = e = width(b, a)
    proc = "initial"
    it = 0
    while True:
        if abs(fc) < abs(fb):
            a, b, c = b, c, b
            fa, fb, fc = fb, fc, fb
        if show:
            _fzero_row(F.count, b, fb, proc)
        if it and outs:
            vals = {"funccount": float(F.count), "fval": fb, "iteration": float(it0 + it), "procedure": _m.Char(proc)}
            if _call_output(outs, b, vals, "iter"):
                return b, fb, it, True
        tol1 = R(R(2 * u * abs(b)) + R(0.5 * tol))
        wide = _math.isinf(c - b)
        xm = R(0.5 * c - 0.5 * b) if wide else R(0.5 * R(c - b))
        if abs(xm) <= tol1 or fb == 0:
            return b, fb, it, False
        proc = "bisection"
        if not wide and _math.isfinite(fa) and _math.isfinite(fc) and abs(e) >= tol1 and abs(fa) > abs(fb):
            s = R(fb / fa)
            if a == c:
                p = R(R(2 * xm) * s)
                q = R(1 - s)
            else:
                q = R(fa / fc)
                r = R(fb / fc)
                p = R(s * R(R(R(R(2 * xm) * q) * R(q - r)) - R(R(b - a) * R(r - 1))))
                q = R(R(R(q - 1) * R(r - 1)) * R(s - 1))
            if p > 0:
                q = -q
            else:
                p = -p
            if R(2 * p) < R(R(R(3 * xm) * q) - abs(R(tol1 * q))) and p < abs(R(R(0.5 * e) * q)):
                e = d
                d = R(p / q)
                proc = "interpolation"
        if proc == "bisection":
            d = e = xm
        a, fa = b, fb
        b = R(b + d) if abs(d) > tol1 else R(b + (tol1 if xm > 0 else -tol1))
        fb = F(b)
        it += 1
        if type(fb) is complex or fb != fb:
            raise _err("fzero: the function returned %s at x = %g, inside the interval; fzero cannot continue."
                       % ("a complex value" if type(fb) is complex else "NaN", b))
        if (fb > 0 and fc > 0) or (fb < 0 and fc < 0):
            c, fc = a, fa
            d = e = width(b, a)


@_bi("fzero")
def fzero_(nargout, *args):
    """fzero as its documentation page describes it: fzero(fun, x0),
    fzero(fun, x0, options) and fzero(problem), with outputs
    [x, fval, exitflag, output].  A two-element x0 must bracket a sign
    change (an error otherwise); from a scalar x0 it first searches outward
    for one (_fzero_search).  The zero itself is Brent's method
    (_fzero_brent), which the page cites.  The options are Display,
    FunValCheck, OutputFcn, PlotFcns and TolX (default eps, or eps('single') when x0
    or fun(x0) is single, when the arithmetic is single too).

    Sagebrush's own choices, where the page fixes nothing: a NaN or
    complex value inside the bracket is an error rather than a guess;
    exitflag -5 (a possible singular point; the page does not say how it is
    detected) is given when abs(fval) is larger than at both ends of the
    interval that held the sign change, as at a pole, whose x and fval are
    still returned; output functions see
    the search's steps as iterations too; and the messages other than 'Zero
    found in the interval [a, b]' are Sagebrush's own"""
    if len(args) == 1 and type(args[0]) is _m.Struct:
        p = args[0]
        if _m._numel(p) != 1:
            raise _err("fzero: the problem must be a scalar structure.")
        d = p.a[0]
        for k in ("objective", "x0", "solver"):
            if k not in d:
                raise _err("fzero: the problem structure needs the field '%s'." % k)
        if not _istext(d["solver"]) or _text(d["solver"]) != "fzero":
            raise _err("fzero: the problem structure's solver must be 'fzero'.")
        fun, x0, options = d["objective"], d["x0"], d.get("options")
    elif len(args) in (2, 3):
        fun, x0 = args[0], args[1]
        options = args[2] if len(args) == 3 else None
    elif len(args) < 2:
        raise _err("Not enough input arguments.")
    else:
        raise _err("Too many input arguments.")
    if nargout > 4:
        raise _err("Too many output arguments.")
    options = _options_arg(options, "fzero")
    f = _m._fn_arg(fun)
    disp = _display(options, "fzero")
    outs = _output_fcns(options, "fzero")
    check = _opt(options, "FunValCheck", "fzero") == "on"
    if type(x0) is _m.Char or not _m._isnumlike(x0) or _m._numel(x0) not in (1, 2):
        raise _err("fzero: x0 must be a real scalar or a two-element real vector.")
    if _m.class_(x0) not in ("double", "single"):
        # (the page's x0 is single or double)
        raise _err("fzero: x0 must be of class double or single.")
    xa = _m._arr(x0).T.reshape(-1)
    if np.iscomplexobj(xa) and np.any(xa.imag != 0):
        raise _err("fzero: x0 must be real.")
    xs = [float(v.real) if np.iscomplexobj(xa) else float(v) for v in xa]
    F = _ZeroFun(f, _m.class_(x0) == "single", check)
    if F.single:
        xs = [_single_round(v) for v in xs]
    tolx = _opt(options, "TolX")
    show = disp == "iter"
    intervals, iters, flag, x, fx = 0, 0, None, None, None
    if len(xs) == 2:
        if not all(_math.isfinite(v) for v in xs):
            raise _err("fzero: the interval x0 must be finite.")
        a, b = xs
        fa = F(a)
        fb = F(b)
        F.settle([a, b])
        for v, fv in ((a, fa), (b, fb)):
            if type(fv) is complex or not _math.isfinite(fv):
                raise _err("fzero: the function value at the interval end x = %g must be real and finite." % v)
        if not _changes_sign(fa, fb):
            raise _err("fzero: the function values at the interval endpoints must differ in sign.", "MATLAB:fzero:ValuesAtEndPtsSameSign")
        if show:
            _m._write(" Func-count    x          f(x)             Procedure\n")
    else:
        if not _math.isfinite(xs[0]):
            raise _err("fzero: x0 must be finite.")
        a, fa, b, fb, intervals, flag, x, fx = _fzero_search(F, xs[0], show, outs)
        if flag is None and show:
            _m._write("\nSearch for a zero in the interval [%g, %g]:\n" % (a, b))
            _m._write(" Func-count    x          f(x)             Procedure\n")
    if tolx is None:
        tolx = 1.1920928955078125e-07 if F.single else _EPS
    a0, b0, fa0, fb0 = a, b, fa, fb
    if flag is None:
        if len(xs) == 2 and outs:
            best = (b, fb) if abs(fb) <= abs(fa) else (a, fa)
            vals = {"funccount": float(F.count), "fval": best[1], "iteration": 0.0, "procedure": _m.Char("initial")}
            if _call_output(outs, best[0], vals, "init"):
                flag, x, fx = -1, best[0], best[1]
        if flag is None:
            x, fx, iters, stopped = _fzero_brent(F, a, fa, b, fb, float(_m._scalar(tolx)), show, outs, intervals)
            # (|f| grew while the interval shrank to nothing: no zero but a pole or a jump)
            flag = -1 if stopped else -5 if abs(fx) > max(abs(fa0), abs(fb0)) else 1
    if flag == 1:
        msg = "Zero found in the interval [%g, %g]" % (a0, b0)
    elif flag == -5:
        msg = ("fzero found a change of sign near x = %g, but no zero there: abs(f(x)) is larger than at the ends of the "
               "interval [%g, %g], so x may be a singular point." % (x, a0, b0))
    elif flag == -1:
        msg = "fzero stopped: an output function or plot function asked it to stop."
    elif flag == -6:
        msg = "fzero found no sign change: the search interval around %g grew as far as [%g, %g]." % (xs[0], a0, b0)
    else:
        msg = ("fzero stopped searching for an interval containing a sign change: the function value at x = %g is %s."
               % (x, "complex" if flag == -4 else _m._special(fx)))
    if flag in (-3, -4, -6):
        x = fx = _math.nan
    if outs:
        vals = {"funccount": float(F.count), "fval": fx if type(fx) is not complex else _math.nan,
                "iteration": float(intervals + iters), "procedure": _m.Char("")}
        _call_output(outs, x, vals, "done")
    if disp == "iter" or disp == "final" or (disp == "notify" and flag != 1):
        _m._write(("\n" if show else "") + msg + "\n")

    def num(v):
        return _m._canon(np.array([[v]], dtype=np.float32)) if F.single else float(v)
    out = [num(x), num(fx), num(float(flag)),
           _m._struct1({"intervaliterations": float(intervals), "iterations": float(iters), "funcCount": float(F.count),
                        "algorithm": _m.Char("bisection, interpolation"), "message": _m.Char(msg)})]
    return out[0] if nargout <= 1 else out[:nargout]


# ------------------------------------------------------------------ fminbnd

def _problem(args, solver, fields, nargs):
    """the arguments of solver(fun, ..., options) or solver(problem), the
    problem structure holding the given fields and solver"""
    if len(args) == 1 and type(args[0]) is _m.Struct:
        p = args[0]
        if _m._numel(p) != 1:
            raise _err("%s: the problem must be a scalar structure." % solver)
        d = p.a[0]
        for k in fields + ["solver"]:
            if k not in d:
                raise _err("%s: the problem structure needs the field '%s'." % (solver, k))
        if not _istext(d["solver"]) or _text(d["solver"]) != solver:
            raise _err("%s: the problem structure's solver must be '%s'." % (solver, solver))
        return [d[k] for k in fields] + [d.get("options")]
    if len(args) < nargs:
        raise _err("Not enough input arguments.")
    if len(args) > nargs + 1:
        raise _err("Too many input arguments.")
    return list(args) + [None] * (nargs + 1 - len(args))


def _real_value(f, x, solver, check):
    """fun(x) for a minimizer: a real scalar (NaN allowed unless
    FunValCheck is on; a complex value is always an error)"""
    r = _m._call(f, [x])
    if not _m._isnumlike(r) or type(r) is _m.Char or _m._numel(r) != 1:
        # (MATLAB's fminsearch, given a vector, fails where it stores the value: MATLAB:subsassigndimmismatch)
        ident = "MATLAB:subsassigndimmismatch" if solver == "fminsearch" and _m._isnumlike(r) and type(r) is not _m.Char and _m._numel(r) > 1 else ""
        raise _err("%s: the objective function must return a numeric scalar." % solver, ident)
    a = _m._arr(r).reshape(-1)[0]
    if np.iscomplexobj(a):
        if a.imag != 0:
            raise _err("%s: the objective function returned a complex value; only real values can be minimized." % solver,
                       "MATLAB:fminsearch:checkfun:ComplexFval" if solver == "fminsearch" else "")
        a = a.real
    v = float(a)
    if check and v != v:
        raise _err("%s: the objective function returned NaN (FunValCheck is on)." % solver,
                   "MATLAB:fminsearch:checkfun:NaNFval" if solver == "fminsearch" else "")
    return v


def _positive_count(options, name, solver):
    v = _opt(options, name, solver)
    v = float(_m._scalar(v)) if not isinstance(v, float) else v
    return v


@_bi("fminbnd")
def fminbnd_(nargout, *args):
    """fminbnd as its documentation page describes it: fminbnd(fun, x1, x2),
    fminbnd(fun, x1, x2, options) and fminbnd(problem), with outputs
    [x, fval, exitflag, output].  The method is the one the page cites:
    Brent's localmin (R. P. Brent, Algorithms for Minimization without
    Derivatives, 1973, chapter 5; the Fortran fmin of Forsythe, Malcolm and
    Moler, Computer Methods for Mathematical Computations, 1976, section
    8.2), golden section search with parabolic interpolation, which never
    evaluates fun at the ends of the interval.  Its tolerance is
    sqrt(eps)*|x| + TolX/3, the one whose bound
    2*(TolX + 3*abs(x)*sqrt(eps)) the page gives.  The options are Display,
    FunValCheck, MaxFunEvals and MaxIter (500 each), OutputFcn and TolX
    (1e-4), and PlotFcns.  As the published displays show, the first evaluation is not
    an iteration.

    Sagebrush's own choices, where the page fixes nothing: x1 > x2 returns
    NaN with exitflag -2 without evaluating fun; a complex value is an
    error even with FunValCheck off; the limits are checked after the
    convergence test, before each new evaluation; output functions are
    called after each evaluation (the first with state 'init', then
    'iter'); and the
    messages other than the converged one are Sagebrush's own"""
    fun, x1, x2, options = _problem(args, "fminbnd", ["objective", "x1", "x2"], 3)
    if nargout > 4:
        raise _err("Too many output arguments.")
    options = _options_arg(options, "fminbnd")
    f = _m._fn_arg(fun)
    disp = _display(options, "fminbnd")
    outs = _output_fcns(options, "fminbnd")
    check = _opt(options, "FunValCheck", "fminbnd") == "on"
    ends = []
    for v in (x1, x2):
        if type(v) is _m.Char or not _m._isnumlike(v) or _m._numel(v) != 1 or _m.class_(v) != "double":
            raise _err("fminbnd: the bounds x1 and x2 must be double scalars.")
        a = _m._arr(v).reshape(-1)[0]
        if np.iscomplexobj(a) and a.imag != 0:
            raise _err("fminbnd: the bounds x1 and x2 must be real.")
        e = float(a.real)
        if not _math.isfinite(e):
            raise _err("fminbnd: the bounds x1 and x2 must be finite.")
        ends.append(e)
    a, b = ends
    tolx = float(_m._scalar(_opt(options, "TolX", "fminbnd")))
    maxfun = _positive_count(options, "MaxFunEvals", "fminbnd")
    maxit = _positive_count(options, "MaxIter", "fminbnd")
    show = disp == "iter"
    count, it = 0, 0
    algorithm = "golden section search, parabolic interpolation"

    def result(x, fx, flag, msg):
        if outs and flag != -2:
            _call_output(outs, x, {"funccount": float(count), "fval": fx, "iteration": float(it),
                                   "procedure": _m.Char("")}, "done")
        if disp == "iter" or disp == "final" or (disp == "notify" and flag != 1):
            _m._write(("\n" if show else "") + msg + "\n")
        out = [x, fx, float(flag), _m._struct1({"iterations": float(it), "funcCount": float(count),
                                               "algorithm": _m.Char(algorithm), "message": _m.Char(msg)})]
        return out[0] if nargout <= 1 else out[:nargout]

    if a > b:
        return result(_math.nan, _math.nan, -2, "fminbnd stopped: the bounds are inconsistent (x1 > x2).")
    if show:
        _m._write(" Func-count     x          f(x)         Procedure\n")

    def row(x, fx, proc):
        if show:
            _m._write("%5.0f%15.6g%13.6g        %s\n" % (count, x, fx, proc))

    c = 0.5 * (3.0 - _math.sqrt(5.0))
    seps = _math.sqrt(_EPS)
    v = w = x = a + c * (b - a)
    d = e = 0.0
    fx = _real_value(f, x, "fminbnd", check)
    count = 1
    fv = fw = fx
    row(x, fx, "initial")
    if outs and _call_output(outs, x, {"funccount": 1.0, "fval": fx, "iteration": 0.0,
                                       "procedure": _m.Char("initial")}, "init"):
        return result(x, fx, -1, "fminbnd stopped: an output function or plot function asked it to stop.")
    while True:
        xm = 0.5 * (a + b)
        tol1 = seps * abs(x) + tolx / 3.0
        tol2 = 2.0 * tol1
        if abs(x - xm) <= tol2 - 0.5 * (b - a):
            return result(x, fx, 1, "Optimization terminated:\n the current x satisfies the termination criteria "
                                    "using OPTIONS.TolX of %e " % tolx)
        if count >= maxfun or it >= maxit:
            which = "MaxFunEvals" if count >= maxfun else "MaxIter"
            return result(x, fx, 0, "fminbnd stopped: it reached the %s limit of %d before meeting TolX."
                          % (which, maxfun if which == "MaxFunEvals" else maxit))
        golden = True
        if abs(e) > tol1:
            r = (x - w) * (fx - fv)
            q = (x - v) * (fx - fw)
            p = (x - v) * q - (x - w) * r
            q = 2.0 * (q - r)
            if q > 0.0:
                p = -p
            q = abs(q)
            r, e = e, d
            if abs(p) < abs(0.5 * q * r) and p > q * (a - x) and p < q * (b - x):
                d = p / q
                u = x + d
                if u - a < tol2 or b - u < tol2:
                    d = tol1 if xm >= x else -tol1
                golden = False
        if golden:
            e = (b - x) if x < xm else (a - x)
            d = c * e
        u = x + (d if abs(d) >= tol1 else (tol1 if d > 0 else -tol1))
        fu = _real_value(f, u, "fminbnd", check)
        count += 1
        it += 1
        row(u, fu, "golden" if golden else "parabolic")
        if fu <= fx:
            if u >= x:
                a = x
            else:
                b = x
            v, fv, w, fw, x, fx = w, fw, x, fx, u, fu
        else:
            if u < x:
                a = u
            else:
                b = u
            if fu <= fw or w == x:
                v, fv, w, fw = w, fw, u, fu
            elif fu <= fv or v == x or v == w:
                v, fv = u, fu
        if outs and _call_output(outs, x, {"funccount": float(count), "fval": fx, "iteration": float(it),
                                           "procedure": _m.Char("golden" if golden else "parabolic")}, "iter"):
            return result(x, fx, -1, "fminbnd stopped: an output function or plot function asked it to stop.")


# ------------------------------------------------------------------ fminsearch

@_bi("fminsearch")
def fminsearch_(nargout, *args):
    """fminsearch as its documentation page describes it:
    fminsearch(fun, x0), fminsearch(fun, x0, options) and
    fminsearch(problem), with outputs [x, fval, exitflag, output]; fun gets
    x in x0's shape.  The method is the Nelder-Mead simplex search of
    Lagarias, Reeds, Wright and Wright (SIAM J. Optim. 9, 1998, section 2,
    with its standard coefficients 1, 2, 1/2 and 1/2), in the form MATLAB's
    "fminsearch Algorithm" page spells out step by step: the initial
    simplex adds 5% to each component of x0 in turn (0.00025 for a zero
    one); each iteration reflects the worst point through the centroid m of
    the others, then expands, accepts the reflection, contracts outside or
    inside, or shrinks toward the best point, with that page's tests.  The
    points are kept sorted by value, a new point after any it ties with
    (Lagarias et al.'s rule).  As the published display shows, building the
    initial simplex is iteration 1.

    It stops when both tolerances hold, as the page says it must; the
    measures are Sagebrush's own: every vertex within TolX of the best in
    each component, and every value within TolFun of the best value.  The
    other options are Display, FunValCheck, MaxFunEvals and MaxIter (each
    200 times the number of variables by default), OutputFcn and
    PlotFcns.  Also Sagebrush's own: a complex value is an error even with
    FunValCheck off; output functions are called after each iteration
    (x0, iteration 0, with state 'init' and then 'iter'); and the messages
    other than the converged one"""
    fun, x0, options = _problem(args, "fminsearch", ["objective", "x0"], 2)
    if nargout > 4:
        raise _err("Too many output arguments.")
    options = _options_arg(options, "fminsearch")
    f = _m._fn_arg(fun)
    disp = _display(options, "fminsearch")
    outs = _output_fcns(options, "fminsearch")
    check = _opt(options, "FunValCheck", "fminsearch") == "on"
    if type(x0) is _m.Char or not _m._isnumlike(x0) or _m.class_(x0) != "double" or _m._numel(x0) == 0:
        raise _err("fminsearch: x0 must be a nonempty double array.")
    a0 = _m._arr(x0)
    if np.iscomplexobj(a0):
        if np.any(a0.imag != 0):
            raise _err("fminsearch: x0 must be real.")
        a0 = a0.real
    shape = a0.shape
    start = np.array(a0, dtype=float).reshape(-1)  # (x0(:): the storage is transposed, so C order is MATLAB's)
    n = start.size
    tolx = float(_m._scalar(_opt(options, "TolX", "fminsearch")))
    tolf = float(_m._scalar(_opt(options, "TolFun", "fminsearch")))
    mf, mi = _opt(options, "MaxFunEvals"), _opt(options, "MaxIter")
    maxfun = 200.0 * n if mf is None else float(_m._scalar(mf))
    maxit = 200.0 * n if mi is None else float(_m._scalar(mi))
    show = disp == "iter"
    algorithm = "Nelder-Mead simplex direct search"

    def shaped(v):
        return _m._box(np.array(v, dtype=float).reshape(shape))

    count = [0]

    def value(v):
        count[0] += 1
        return _real_value(f, shaped(v), "fminsearch", check)

    def row(it, fbest, proc):
        if show:
            _m._write("%6.0f%13.0f%17.6g         %s\n" % (it, count[0], fbest, proc))

    def output(state, it, x, fx, proc):
        return outs and _call_output(outs, shaped(x), {"funccount": float(count[0]), "fval": fx,
                                                         "iteration": float(it), "procedure": _m.Char(proc)}, state)

    def result(x, fx, it, flag, msg):
        if outs:
            output("done", it, x, fx, "")
        if disp == "iter" or disp == "final" or (disp == "notify" and flag != 1):
            _m._write(("\n" if show else "") + msg + "\n")
        out = [shaped(x), fx, float(flag), _m._struct1({"iterations": float(it), "funcCount": float(count[0]),
                                                        "algorithm": _m.Char(algorithm), "message": _m.Char(msg)})]
        return out[0] if nargout <= 1 else out[:nargout]

    stopped = "fminsearch stopped: an output function or plot function asked it to stop."
    if show:
        _m._write(" Iteration   Func-count         f(x)         Procedure\n")
    pts = [start.copy()]
    vals = [value(start)]
    row(0, vals[0], "")
    if output("init", 0, pts[0], vals[0], ""):
        return result(pts[0], vals[0], 0, -1, stopped)
    for i in range(n):
        y = start.copy()
        y[i] = 1.05 * y[i] if y[i] != 0 else 0.00025
        pts.append(y)
        vals.append(value(y))

    def order():
        idx = sorted(range(n + 1), key=lambda k: vals[k])
        pts[:] = [pts[k] for k in idx]
        vals[:] = [vals[k] for k in idx]

    order()
    it = 1
    row(it, vals[0], "initial simplex")
    if output("iter", it, pts[0], vals[0], "initial simplex"):
        return result(pts[0], vals[0], it, -1, stopped)
    while True:
        best = pts[0]
        if (max(float(np.max(np.abs(p - best))) for p in pts[1:]) <= tolx
                and max(abs(v - vals[0]) for v in vals[1:]) <= tolf):
            return result(best, vals[0], it, 1,
                          "Optimization terminated:\n the current x satisfies the termination criteria using OPTIONS.TolX of %e \n"
                          " and F(X) satisfies the convergence criteria using OPTIONS.TolFun of %e " % (tolx, tolf))
        if count[0] >= maxfun or it >= maxit:
            which, lim = ("MaxFunEvals", maxfun) if count[0] >= maxfun else ("MaxIter", maxit)
            return result(best, vals[0], it, 0,
                          "fminsearch stopped: it reached the %s limit of %d before meeting TolX and TolFun." % (which, lim))
        it += 1
        worst, fworst = pts[n], vals[n]
        m = np.sum(np.array(pts[:n]), axis=0) / n
        r = 2 * m - worst
        fr = value(r)
        if vals[0] <= fr < vals[n - 1]:
            new, fnew, proc = r, fr, "reflect"
        elif fr < vals[0]:
            s = m + 2 * (m - worst)
            fs = value(s)
            new, fnew, proc = (s, fs, "expand") if fs < fr else (r, fr, "reflect")
        else:
            new = None
            if fr < fworst:
                c = m + (r - m) / 2
                fc = value(c)
                if fc < fr:
                    new, fnew, proc = c, fc, "contract outside"
            else:
                cc = m + (worst - m) / 2
                fcc = value(cc)
                if fcc < fworst:
                    new, fnew, proc = cc, fcc, "contract inside"
            if new is None:
                proc = "shrink"
                for i in range(1, n + 1):
                    pts[i] = pts[0] + (pts[i] - pts[0]) / 2
                    vals[i] = value(pts[i])
        if new is not None:
            pts[n], vals[n] = new, fnew
        order()
        row(it, vals[0], proc)
        if output("iter", it, pts[0], vals[0], proc):
            return result(pts[0], vals[0], it, -1, stopped)


# ------------------------------------------------------------------ lsqnonneg

def _real_matrix(v, what):
    if type(v) is _m.Sparse:
        v = _m._B["full"].f(1, v)
    if type(v) is _m.Char or not _m._isnumlike(v) or _m.class_(v) != "double":
        raise _err("lsqnonneg: %s must be a real double matrix." % what)
    a = _m._mat(v)
    if a.dtype.kind == "c":
        if np.any(a.imag != 0):
            raise _err("lsqnonneg: %s must be real." % what)
        a = a.real
    return np.array(a, dtype=float)


@_bi("lsqnonneg")
def lsqnonneg_(nargout, *args):
    """lsqnonneg as its documentation page describes it: lsqnonneg(C, d),
    lsqnonneg(C, d, options) and lsqnonneg(problem), with outputs
    [x, resnorm, residual, exitflag, output, lambda]: the x >= 0 that
    minimizes norm(C*x - d), with resnorm = norm(d - C*x)^2, the residual
    d - C*x and the dual vector lambda = C'*(d - C*x).  The method is the
    one the page cites, Lawson and Hanson's NNLS active-set algorithm
    (Solving Least Squares Problems, Prentice-Hall 1974, chapter 23): move
    the variable of largest positive lambda into the passive set, solve
    the least-squares problem on that set (here by mldivide's QR), and
    while the solution has a nonpositive entry, step back toward the
    previous x as far as keeps it nonnegative and free the variables that
    reach 0.  It stops when no free variable has lambda above TolX
    (default 10*eps*norm(C,1)*length(C), as the page gives it).  The
    options are Display ('notify', 'final', 'off' or 'none') and TolX.

    TolX is the threshold for entering (lambda above it); a passive
    solution's entries are tested for positivity exactly, and the variable
    that limits the step back reaches 0 exactly, as in Lawson and Hanson's
    steps 6 to 11, so that a solution of any scale is kept (TolX, which
    scales with C, is a dual tolerance, not a size for x).

    Sagebrush's own choices, where the page fixes nothing: the limit behind exitflag 0 is MaxIter if set and
    otherwise Lawson and Hanson's 3 times the number of variables;
    iterations counts the least-squares solves; a sparse C is used as a
    full matrix; and the message for exitflag 0 is Sagebrush's own"""
    C, d, options = _problem(args, "lsqnonneg", ["C", "d"], 2)
    if nargout > 6:
        raise _err("Too many output arguments.")
    options = _options_arg(options, "lsqnonneg")
    disp = _display(options, "lsqnonneg")
    if disp == "iter":
        raise _err("lsqnonneg: Display 'iter' is not supported; use 'notify', 'final', 'off' or 'none'.")
    A = _real_matrix(C, "C")
    if type(d) is not _m.Sparse and _m._isnumlike(d) and _m._numel(d) and min(_m._arr(d).shape) != 1:
        raise _err("lsqnonneg: d must be a vector.")
    b = _real_matrix(d, "d").T.reshape((-1, 1))
    m, n = A.shape
    if b.shape[0] != m:
        raise _err("lsqnonneg: the length of d must equal the number of rows of C.")
    if not (np.all(np.isfinite(A)) and np.all(np.isfinite(b))):
        raise _err("lsqnonneg: C and d must be finite.")
    tol = _opt(options, "TolX")
    tol = 10 * _EPS * (float(np.max(np.sum(np.abs(A), axis=0))) if A.size else 0.0) * max(m, n) if tol is None \
        else float(_m._scalar(tol))
    mi = _opt(options, "MaxIter")
    maxit = 3.0 * n if mi is None else float(_m._scalar(mi))
    x = np.zeros((n, 1))
    passive = np.zeros(n, dtype=bool)
    it = 0
    flag = 1

    def dual(x):
        return (A.T @ (b - A @ x)).reshape(-1)

    def solve(P):
        z = np.zeros((n, 1))
        if np.any(P):
            z[P] = _m._qr_solve(A[:, P], b)
        return z

    w = dual(x)
    while np.any(~passive) and np.max(np.where(passive, -np.inf, w)) > tol:
        if it >= maxit:
            flag = 0
            break
        t = int(np.argmax(np.where(passive, -np.inf, w)))
        passive[t] = True
        z = solve(passive)
        it += 1
        # (Lawson and Hanson's steps 6 to 11: the passive solution's entries
        # are tested for positivity exactly, whatever the scale of C; the
        # step back stops where the first of them reaches 0, which leaves
        # with every other passive variable at 0 or below)
        while np.any(z[passive] <= 0):
            if it >= maxit:
                flag = 0
                break
            neg = passive & (z.reshape(-1) <= 0)
            xs, zs = x.reshape(-1)[neg], z.reshape(-1)[neg]
            gap = xs - zs
            ratios = np.where(gap > 0, xs / np.where(gap > 0, gap, 1.0), 0.0)
            k = int(np.argmin(ratios))
            x = x + float(ratios[k]) * (z - x)
            x[np.flatnonzero(neg)[k]] = 0.0
            passive &= ~(x.reshape(-1) <= 0)
            x[~passive] = 0.0
            z = solve(passive)
            it += 1
        if flag == 0:
            break
        x = z
        w = dual(x)
    residual = b - A @ x
    lam = dual(x).reshape((-1, 1))
    if flag == 1:
        msg = "Optimization terminated."
    else:
        msg = "lsqnonneg stopped: it reached the iteration limit of %d before finishing." % maxit
    if disp == "final" or (disp == "notify" and flag != 1):
        _m._write(msg + "\n")
    out = [_m._unmat(x), float(np.sum(residual ** 2)), _m._unmat(residual), float(flag),
           _m._struct1({"iterations": float(it), "algorithm": _m.Char("active-set"), "message": _m.Char(msg)}),
           _m._unmat(lam)]
    return out[0] if nargout <= 1 else out[:max(nargout, 1)]


# ------------------------------------------------------------------ quad

# quad's evaluation limit: GNU Octave's for its adaptive Simpson quadrature,
# quadv, observed with Octave 11.1 (it stops at exactly 10001 evaluations,
# whatever the integrand, warning "maximum iteration count reached")
_QUAD_MAX_EVALS = 10001

# (quad's check of a wide subinterval: the two further points, as fractions of its width, and the rounding allowed)
_QUAD_CHECK = (0.1382, 0.6459)
_QUAD_ROUND = 1e-13


@_bi("quad")
def quad_(nargout, fun, *args):
    """quad as its documentation page describes it: quad(fun, a, b),
    quad(fun, a, b, tol), quad(fun, a, b, tol, trace) and
    [q, fcnEvals] = quad(...), recursive adaptive Simpson quadrature of a
    vectorized fun over finite a and b, with tol an absolute error
    tolerance on each subinterval (default 1e-6).  On a subinterval of
    width w, f at its ends and midpoint is known and f at the two quarter
    points is computed.  Simpson's rule for the points 0, 2 and 4 of the
    five gives S = w/6 (f0 + 4 f2 + f4), and on each half, added,
    T = w/12 (f0 + 4 f1 + 2 f2 + 4 f3 + f4).  For a smooth f the leading term
    of the rule's error is a multiple of w^4 per unit length, so T's is 1/16
    of S's, and the Romberg step R = T + (T - S)/15 cancels it.  The
    subinterval is accepted, with the value R, when |R - T| is at most tol,
    or when it holds no machine number between its ends and its midpoint
    (with a warning that tol may not be met); otherwise its halves are
    integrated in turn, to any depth.  Five equally spaced points can
    miss an integrand altogether (sin(pi*x).^2 on [0, 4] is 0 at all of
    them), so a subinterval of at least 1/16 of the whole, or inside one
    that failed this check, is accepted only
    if f at two more points, unequally spaced, is near the quartic through the five
    (Sagebrush's own check, two evaluations; the value stays R).  (Its two tests are those of Gander
    and Gautschi, "Adaptive quadrature -- revisited", BIT 40, 2000, the
    reference the page gives, with the page's absolute tolerance.)

    At most 10001 evaluations, the limit of GNU Octave's adaptive Simpson
    quadrature (quadv: observed, it stops at exactly 10001 whatever the
    integrand): a subinterval whose step or halves would go beyond it is
    accepted with the value it has, with a warning that the tolerance may
    not be met; the count never goes beyond it.

    Sagebrush's own choices, where the page fixes nothing: a subinterval
    with an Inf or NaN value is not subdivided further, and the warning
    says the integrand is not finite; the
    trace's number format; and single precision: a single a, b or value
    gives a single result, computed in double"""
    if len(args) < 2:
        raise _err("Not enough input arguments.")
    if len(args) > 4:
        raise _err("Too many input arguments.")
    f = _m._fn_arg(fun)
    single = False
    ends = []
    for v in args[:2]:
        if type(v) is _m.Char or not _m._isnumlike(v) or _m._numel(v) != 1 or _m.class_(v) not in ("double", "single"):
            raise _err("quad: the limits a and b must be double or single scalars.")
        single = single or _m.class_(v) == "single"
        e = _m._arr(v).reshape(-1)[0]
        if np.iscomplexobj(e) and e.imag != 0:
            raise _err("quad: the limits a and b must be real.")
        e = float(e.real)
        if not _math.isfinite(e):
            raise _err("quad: the limits a and b must be finite.")
        ends.append(e)
    tol = 1e-6
    if len(args) > 2 and not _is_empty(args[2]):
        t = args[2]
        if type(t) is _m.Char or not _m._isnumlike(t) or _m._numel(t) != 1 or np.iscomplexobj(_m._arr(t)) \
                or not _m._scalar(t) >= 0:
            raise _err("quad: tol must be a nonnegative scalar.")
        tol = float(_m._scalar(t))
    trace = len(args) > 3 and not _is_empty(args[3]) and bool(_m._logical_val(args[3]))
    count = [0]
    cplx = [False]

    def values(xs):
        r = _m._call(f, [_m._box(np.array(xs, dtype=float).reshape((-1, 1)))])
        if not _m._isnumlike(r) or type(r) is _m.Char or _m._numel(r) != len(xs):
            raise _err("quad: the integrand must return a vector of the same length as its input "
                       "(use array operators such as .* and ./).")
        nonlocal single
        single = single or _m.class_(r) == "single"
        y = np.array(_m._arr(r)).reshape(-1)
        count[0] += len(xs)
        if np.iscomplexobj(y) and np.any(y.imag != 0):
            cplx[0] = True
            return [complex(v) for v in y]
        return [float(v.real) if np.iscomplexobj(y) else float(v) for v in y]

    def simpson(w, fs):
        # (one interval's value and |R - T| for real samples; the plain S for three of them. An exact power of two
        # keeps the sums from overflowing, or from losing digits below the normal range, before the width multiplies
        # them)
        big = max(abs(v) for v in fs)
        c = 2.0 ** -8 if big > 2.0 ** 1015 else 2.0 ** 60 if 0 < big < 2.0 ** -960 else 1.0
        if c != 1:
            fs = [c * v for v in fs]
        s = w * ((fs[0] + fs[-1] + 4 * fs[len(fs) // 2]) / 6)
        if len(fs) == 3:
            return s / c, 0.0
        t = w * ((fs[0] + fs[4] + 4 * (fs[1] + fs[3]) + 2 * fs[2]) / 12)
        r = t + (t - s) / 15
        return r / c, abs(r - t) / c

    def estimate(w, fs):
        # (the value and |R - T|, the parts of complex samples each by itself)
        if not any(isinstance(v, complex) for v in fs):
            return simpson(w, fs)
        r, d = simpson(w, [complex(v).real for v in fs])
        ri, di = simpson(w, [complex(v).imag for v in fs])
        return complex(r, ri), _math.hypot(d, di)

    def isfinite(v):
        return _math.isfinite(v.real) and _math.isfinite(v.imag)

    def seen(lo, w, fs, share):
        # (whether the five samples show the integrand: at two more points it differs from the quartic through them by
        # little over the interval's width: by 15 tol, which is what |R - T| <= tol allows |T - S|, times share, or by rounding.
        # An infinite or NaN value there is not that)
        if lo + 0.1382 * w == lo or not w:
            return True
        big = max(max(abs(v.real), abs(v.imag)) for v in fs)
        c = 2.0 ** -8 if big > 2.0 ** 1000 else 2.0 ** 60 if 0 < big < 2.0 ** -960 else 1.0
        got = values([lo + s * w for s in _QUAD_CHECK])
        for s, g in zip(_QUAD_CHECK, got):
            p = 0.0
            for i in range(5):
                u = 1.0
                for j in range(5):
                    if j != i:
                        u *= (4 * s - j) / (i - j)
                p += u * (c * fs[i])
            if not abs(w) * abs(c * g - p) <= c * max(15 * tol * share, _QUAD_ROUND * abs(w) * big):
                return False
        return True

    a, b = ends
    fa, fm, fb = values([a, (a + b) / 2, b])
    warned = set()

    def warn(key, msg):
        if key not in warned:
            warned.add(key)
            _m.warning_(msg)

    # (the recursion as an explicit stack of intervals, each "new", or
    # waiting for its left or its right half; the halves' values are added
    # as the recursion would add them)
    stack = [{"lo": a, "hi": b, "f": (fa, fm, fb), "state": "new", "look": False}]
    result = None
    parts = []
    while stack:
        fr = stack[-1]
        lo, hi = fr["lo"], fr["hi"]
        f0, f2, f4 = fr["f"]
        m = (lo + hi) / 2
        w = hi - lo
        if count[0] + 2 > _QUAD_MAX_EVALS:
            # (no evaluations left for this interval's step: its Simpson
            # value from the three it has)
            value, _ = estimate(w, (f0, f2, f4))
            finite = all(isfinite(v) for v in (f0, f2, f4))
            met = tiny = False
            full = True
        else:
            f1, f3 = values([lo + w / 4, hi - w / 4])
            value, change = estimate(w, (f0, f1, f2, f3, f4))
            finite = all(isfinite(v) for v in (f0, f1, f2, f3, f4))
            # (the correction as it was added, so 0 once it is below the
            # last digit of T: with tol = 0 that is where the halving ends)
            met = change <= tol
            tiny = m <= min(lo, hi) or max(lo, hi) <= m
            # (no evaluations left for its halves' steps: this value)
            full = count[0] + 2 > _QUAD_MAX_EVALS
            if met and finite and not (tiny or full) and (fr["look"] or abs(w) >= abs(b - a) / 16):
                # (inside one that failed: its share of the whole interval, but at least 1/16, as such errors can add up)
                share = min(1.0, max(abs(w / (b - a)), 0.0625)) if fr["look"] else 1.0
                met = seen(lo, w, (f0, f1, f2, f3, f4), share)
                # (samples that missed the integrand once can miss it in the halves too)
                fr["look"] = not met
        if not (met or tiny or not finite or full):
            fr["state"] = "left"
            fr["quarters"] = (f1, f3)
            stack.append({"lo": lo, "hi": m, "f": (f0, f1, f2), "state": "new", "look": fr["look"]})
            continue
        if not finite:
            warn("finite", "quad: the integrand is Inf or NaN in the interval, so the result is not finite.")
        elif tiny and not met:
            warn("tiny", "quad: a subinterval holds no more machine numbers; the tolerance may not be met.")
        elif not met:
            warn("count", "quad: the limit of %d function evaluations was reached; the tolerance may not be met." % _QUAD_MAX_EVALS)
        if trace:
            _m._write("%10d %21.14g %21.14g %21.14g\n" % (count[0], lo, w, value.real))
        parts.append(value)
        q = value
        stack.pop()
        # (deliver q to the waiting parents)
        while stack:
            parent = stack[-1]
            if parent["state"] == "left":
                parent["left"] = q
                parent["state"] = "right"
                pm = (parent["lo"] + parent["hi"]) / 2
                pf = parent["f"]
                stack.append({"lo": pm, "hi": parent["hi"], "f": (pf[1], parent["quarters"][1], pf[2]), "state": "new",
                              "look": parent["look"]})
                break
            q = parent["left"] + q
            stack.pop()
        else:
            result = q
    q = result
    if not isfinite(q) and all(map(isfinite, parts)):
        # (only a partial sum overflowed: that part's values added again, scaled)
        def total(v, vs):
            return v if _math.isfinite(v) else _math.fsum(2.0 ** -16 * u for u in vs) * 2.0 ** 16

        re = total(q.real, [v.real for v in parts])
        q = complex(re, total(q.imag, [v.imag for v in parts])) if isinstance(q, complex) else re
    out = _m._canon(np.array([[q]], dtype=np.complex64 if cplx[0] else np.float32)) if single else q
    return out if nargout <= 1 else [out, float(count[0])][:nargout]


# ------------------------------------------------------------------ integral, quadgk

# (the Gauss-Kronrod (7, 15) pair on [-1, 1] that Shampine's paper uses,
# computed for Sagebrush from its definition: the 7 Gauss-Legendre nodes,
# the 8 Kronrod nodes as the zeros of the Stieltjes polynomial of degree 8
# for the weight P7, and the weights from exactness for polynomials of
# degree 22, all in 60-digit arithmetic, then rounded)
_GK_NODES = np.array([-0.9914553711208126, -0.9491079123427585, -0.8648644233597691, -0.7415311855993945,
                      -0.5860872354676911, -0.4058451513773972, -0.20778495500789848, 0.0, 0.20778495500789848,
                      0.4058451513773972, 0.5860872354676911, 0.7415311855993945, 0.8648644233597691,
                      0.9491079123427585, 0.9914553711208126])
_GK_KRONROD = np.array([0.022935322010529224, 0.06309209262997856, 0.10479001032225019, 0.14065325971552592,
                        0.1690047266392679, 0.19035057806478542, 0.20443294007529889, 0.20948214108472782,
                        0.20443294007529889, 0.19035057806478542, 0.1690047266392679, 0.14065325971552592,
                        0.10479001032225019, 0.06309209262997856, 0.022935322010529224])
_GK_GAUSS = np.zeros(15)
_GK_GAUSS[1::2] = [0.1294849661688697, 0.27970539148927664, 0.3818300505051189, 0.4179591836734694,
                   0.3818300505051189, 0.27970539148927664, 0.1294849661688697]


def _integrate_panels(F, breaks, xmap, atol, rtol, max_panels, solver, name_in_warning, warn=None, extras=(), scale=1.0):
    """(Q, E): the integral of F over [breaks[0], breaks[-1]] and an error estimate.

    On a panel [a, b] with midpoint c and half-width h, with the 15 Kronrod nodes x_j,
    the Kronrod weights w_j and the 7-point Gauss weights g_j (0 at the other nodes),
        q = h * sum_j w_j F(c + h x_j),    e = |q - h * sum_j g_j F(c + h x_j)|.
    Q and E are the sums of q and e over all panels. The integral is accepted when
    E <= tol = max(atol, rtol |Q|) in every component. Until then a panel with
    e <= tol (b - a) / (total length) is closed, keeping its q and e, and the others
    are halved; one call of F evaluates all open panels. E is returned for the worst
    component. extras are further points at which the starting panels are cut. F and
    atol are scale times the caller's; the messages give the caller's bound.
    Method: L. F. Shampine, Vectorized adaptive quadrature in MATLAB, J. Comput.
    Appl. Math. 211 (2008).
    """
    if warn is None:
        warn = _m.warning_
    pieces = -(-10 // (len(breaks) - 1))
    # (every break is a panel's end exactly)
    grid = [a + (b - a) * (i / pieces) for a, b in zip(breaks[:-1], breaks[1:]) for i in range(pieces)]
    grid = np.array(sorted(grid + [breaks[-1]] + [t for t in set(extras).difference(grid) if breaks[0] < t < breaks[-1]]), dtype=float)
    lo, hi = grid[:-1], grid[1:]
    length = grid[-1] - grid[0]
    q_closed = e_closed = 0.0
    Q = E = None
    while True:
        half = (hi - lo) / 2
        mid = (lo + hi) / 2
        y = np.asarray(F((mid[:, None] + half[:, None] * _GK_NODES).reshape(-1)))
        if not np.isfinite(y).all():
            if Q is None:
                raise _err("%s: the integrand is Inf or NaN at the first points tried; "
                           "no approximation of the integral is possible." % solver)
            warn("%s: the integrand is Inf or NaN at some points; the last approximation is "
                 "returned. Approximate bound on error is %.1e." % (solver, E / scale))
            return Q, E
        # Axes: panel, node, then those of the value. cumsum adds in node order;
        # + 0.0 stands for the start from 0 (it only turns -0.0 into 0.0).
        y = y.reshape((len(lo), 15) + y.shape[1:])
        ones = (1,) * (y.ndim - 2)
        h = half.reshape((-1,) + ones)
        q = h * (np.cumsum(y * _GK_KRONROD.reshape((15,) + ones), axis=1)[:, -1] + 0.0)
        e = abs(q - h * (np.cumsum(y * _GK_GAUSS.reshape((15,) + ones), axis=1)[:, -1] + 0.0))
        Q = q_closed + np.sum(q, axis=0)
        e_total = e_closed + np.sum(e, axis=0)
        E = float(np.max(e_total)) if np.size(e_total) else 0.0
        tol = np.maximum(atol, rtol * abs(Q))
        if np.all(e_total <= tol):
            return Q, E
        done = (e <= tol * (2 * h / length)).reshape(len(lo), -1).all(axis=1)
        if done.all():
            return Q, E
        if done.any():
            q_closed = q_closed + np.sum(q[done], axis=0)
            e_closed = e_closed + np.sum(e[done], axis=0)
        lo, mid, hi = lo[~done], mid[~done], hi[~done]
        if 2 * len(lo) > max_panels:
            text = ("Reached the limit on the maximum number of intervals in use. "
                    "Approximate bound on error is %.1e." % (E / scale))
            warn("%s: %s The tolerances were not met." % (solver, text) if name_in_warning else text)
            return Q, E
        lo, hi = np.repeat(lo, 2), np.repeat(hi, 2)
        hi[0::2] = mid
        lo[1::2] = mid
        with np.errstate(divide="ignore", invalid="ignore"):
            u, v = xmap(lo), xmap(hi)
            short = abs(v - u) <= 100 * _EPS * np.maximum(abs(u), abs(v))
        if (short & np.isfinite(u) & np.isfinite(v)).any():
            warn("%s: a subinterval became too short for the precision of the arithmetic. "
                 "Approximate bound on error is %.1e. The tolerances may not be met." % (solver, E / scale))
            return Q, E


def _short_gaps(pts):
    """(points, short): the points without those within 100*eps, relatively, of the one before (the width at which
    section 6 stops), whose intervals have next to no doubles to sample; short is those intervals"""
    out, short = [pts[0]], []
    for i, w in enumerate(pts[1:]):
        if _math.isfinite(w - out[-1]) and abs(w - out[-1]) <= 100 * _EPS * max(abs(w), abs(out[-1])):
            if w != out[-1]:
                short.append((out[-1], w))
            if i == len(pts) - 2 and len(out) > 1:
                out[-1] = w  # (the limit stays, not the waypoint beside it)
            elif i == len(pts) - 2:
                out.append(w)
                short.pop()
        else:
            out.append(w)
    return out, short


def _graded(pts):
    """further breaks beside a waypoint with a short interval on one side and one over 10 times as long on the other,
    at 1, 8, 64, ... times the short one's length into the long one, whose own samples may all miss what the
    waypoints mark: exp(-(x-100).^2) left of Waypoints=[97 100 103] on the whole line.  A single waypoint w on the
    whole line: at 1, 8, ... from it, up to |w|"""
    out = []
    for p, w, q in zip(pts, pts[1:], pts[2:]):
        left, right = w - p, q - w
        both = _math.isinf(left) and _math.isinf(right)
        for size, far, way in ((left, right, 1.0), (right, left, -1.0)):
            if not (both or far > 10 * size):
                continue
            d = 1.0 if both else size
            last = abs(w) if both else max(abs(w), 8 * d) if _math.isinf(far) else far / 2
            for _ in range(20):
                if not d < last:
                    break
                out.append(w + way * d)
                d *= 8
    return out


def _pieces(pts):
    """finite increasing points as runs whose gaps are all at least 1e-6 of the run's length: one change of variable
    over a run places its breaks accurately, while a shorter gap is a run of its own"""
    todo, out = [pts], []
    while todo:
        p = todo.pop()
        k = min(range(len(p) - 1), key=lambda i: p[i + 1] - p[i])
        if len(p) == 2 or p[k + 1] / 2 - p[k] / 2 >= 1e-6 * (p[-1] / 2 - p[0] / 2):
            out.append(p)
        else:
            todo += [q for q in (p[:k + 1], p[k:k + 2], p[k + 1:]) if len(q) > 1]
    return sorted(out)


def _narrow(pts, a, b):
    """whether two of the points, or ends, are closer than 1e-6 of the size of the interval, or on a line without an
    end of its points' distance from its map's origin, or 1"""
    if len(pts) < 2:
        return False
    if _math.isfinite(a) and _math.isfinite(b):
        size = b / 2 - a / 2
    else:
        at = a if _math.isfinite(a) else b if _math.isfinite(b) else 0.0
        size = max([0.5] + [abs(w / 2 - at / 2) for w in pts])
    return min(q / 2 - p / 2 for p, q in zip(pts, pts[1:])) < 1e-6 * size


def _cubic_start(g):
    """the s in [0, 1] with s^2 (3 - s)/2 = g, 0 <= g <= 1, to full relative accuracy for small g"""
    s = _math.sqrt(2 * g / 3)
    for _ in range(100):
        ns = s - (s * s * (3 - s) / 2 - g) / (1.5 * s * (2 - s)) if s else s
        if abs(ns - s) <= 2 * _EPS * s:
            return ns
        s = ns
    return s


def _runs(pts, extras):
    """(_pieces of the points, the extras). Where a run is so long that one change of variable over it could not place an
    extra beside its end (exp(-x.^2) on [-1e100 1e100] with waypoints -1 and 1), the runs are of the extras too"""
    runs = _pieces(pts)
    if any(p[0] < w < p[-1] and min(w / 2 - p[0] / 2, p[-1] / 2 - w / 2) < 1e-24 * (p[-1] / 2 - p[0] / 2) for w in extras for p in runs):
        return _pieces(sorted(set(pts + extras))), ()
    return runs, extras


def _pieces_path(runs, extras, sign, sc=1.0, below=False, above=False):
    """what _gk_path returns, of its finite map on each run apart, run k on [2k, 2k + 2]: x is reckoned from the
    nearer end of its run, so that a run of any length keeps its digits, and is never rounded to an end, where the
    integrand may be another's. below and above: a first and a last run with no end, by the map of a half line"""
    ends = [(p[0], p[-1]) for p in runs]
    breaks = [0.0]
    if below:
        ends = [(runs[0][0], runs[0][0])] + ends
        breaks.append(2.0)
    for run in runs:
        k = breaks[-1]
        h = run[-1] / 2 - run[0] / 2
        for w in run[1:-1]:
            breaks.append(k + _cubic_start((w - run[0]) / h) if w - run[0] <= h else k + 2 - _cubic_start((run[-1] - w) / h))
        breaks.append(k + 2)
    if above:
        ends.append((runs[-1][-1], runs[-1][-1]))
        breaks.append(breaks[-1] + 2)
    marks = []
    for w in extras:
        k = next((i for i, (p, q) in enumerate(ends) if p < w < q), None)
        if k is not None:
            p, q = ends[k]
            h = q / 2 - p / 2
            marks.append(2 * k + _cubic_start((w - p) / h) if w - p <= h else 2 * k + 2 - _cubic_start((q - w) / h))
        elif below and w < ends[0][0]:
            marks.append(2 / (1 + _math.sqrt(ends[0][0] - w)))
        elif above and w > ends[-1][0]:
            r = _math.sqrt(w - ends[-1][0])
            marks.append(2 * len(ends) - 2 + 2 * r / (1 + r))
    lo, hi = (np.array([e[i] for e in ends]) for i in (0, 1))
    h = hi / 2 - lo / 2
    last = len(ends) - 1

    def split(t):
        t = np.asarray(t, dtype=float)
        k = np.clip(np.floor(t / 2), 0, last).astype(int)
        return k, t - 2 * k

    def X(t):
        k, s = split(t)
        u = 2 - s
        with np.errstate(all="ignore"):
            x = np.where(s < 1, lo[k] + h[k] * (s * s * (3 - s) / 2), hi[k] - h[k] * (u * u * (3 - u) / 2))
            x = np.where((s > 0) & (s < 2), np.clip(x, np.nextafter(lo[k], hi[k]), np.nextafter(hi[k], lo[k])), x)
            if below:
                x = np.where(k == 0, lo[0] - (u / s) ** 2, x)
            if above:
                x = np.where(k == last, lo[last] + (s / u) ** 2, x)
        return x

    def D(t):
        k, s = split(t)
        u = 2 - s
        with np.errstate(all="ignore"):
            d = h[k] * sc * (1.5 * s * u)
            if below:
                d = np.where(k == 0, 4 * u / s ** 3, d)
            if above:
                d = np.where(k == last, 4 * s / u ** 3, d)
        return d
    return breaks, X, D, sign, marks, sc


def _gk_path(a, b, ways):
    """the integration path from a to b through the waypoints, as
    (breaks in t, x(t), sc dx/dt(t), sign, extras, sc), extras further
    breaks (_graded) and sc 1, or for limits near the largest double a
    power of 2 that keeps sums in range: the changes of variable of
    Shampine's section 4.2 for a real interval (finite: Davis and
    Rabinowitz's x = h/2 t (3 - t^2) + c on [-1, 1], with the center
    c = a/2 + b/2 and half-width h = b/2 - a/2 taken by halves first, so
    that ends near the largest double do not overflow; [a, Inf):
    x = a + (t/(1-t))^2 on [0, 1); (-Inf, b] the same reflected), and for
    (-Inf, Inf) Sagebrush's own x = t/(1-t^2) on [-1, 1].  Waypoints become
    breaks by inverting the map (Newton's method from alpha/3 for the
    finite one, as section 5 says).  A complex path, Sagebrush's own way,
    is piecewise linear through the waypoints in a parameter s, one unit
    per segment, with the finite map applied to s"""
    pts = [a] + list(ways) + [b]
    if any(isinstance(p, complex) for p in pts):
        if not all(_math.isfinite(abs(p)) for p in pts):
            raise _err("Contour integration requires all limits and waypoints to be finite.")
        P = np.array(pts, dtype=complex)
        nseg = len(pts) - 1

        def lin(s):
            k = np.clip(np.floor(s).astype(int), 0, nseg - 1)
            return P[k] + (P[k + 1] - P[k]) * (s - k), P[k + 1] - P[k]
        X = lambda t: lin(0.25 * nseg * t * (3 - t * t) + 0.5 * nseg)[0]
        D = lambda t: lin(0.25 * nseg * t * (3 - t * t) + 0.5 * nseg)[1] * (0.75 * nseg * (1 - t * t))
        breaks = [-1.0] + [_cubic_inverse(4 * (j - 0.5 * nseg) / nseg) for j in range(1, nseg)] + [1.0]
        return breaks, X, D, 1.0, (), 1.0
    a, b = float(a), float(b)
    sign = 1.0
    if a > b:
        a, b, sign = b, a, -1.0
        ways = list(reversed(ways))
    ways = sorted(float(w) for w in ways)
    if any(not (a < w < b) for w in ways):
        raise _err("Waypoints must lie strictly between the limits of integration.")
    extras = _graded([a] + ways + [b]) if ways else []
    sc = 1.0
    pts = [w for w in [a] + ways + [b] if _math.isfinite(w)]
    if ways and len(pts) > 1 and not (_math.isfinite(a) and _math.isfinite(b)) and _narrow(pts, a, b):
        # (waypoints closer than the map of a line without an end can tell apart)
        return _pieces_path(*_runs(pts, extras), sign, 1.0, not _math.isfinite(a), not _math.isfinite(b))
    if _math.isfinite(a) and _math.isfinite(b):
        sc = 2.0 ** -10 if b / 2 - a / 2 > 1e300 else 1.0
        runs, more = _runs([a] + ways + [b], extras)
        if len(runs) > 1:
            return _pieces_path(runs, more, sign, sc)
        # (the center and half-width by halves first, so that limits near
        # the largest double do not overflow)
        c, h = a / 2 + b / 2, b / 2 - a / 2
        X = lambda t: h * (0.5 * t * (3 - t * t)) + c
        D = lambda t: h * sc * (1.5 * (1 - t * t))
        inv = lambda w: _cubic_inverse(2 * ((w - c) / h))
        breaks = [-1.0] + [inv(w) for w in ways] + [1.0]
    elif _math.isfinite(a):
        X = lambda t: a + (t / (1 - t)) ** 2
        D = lambda t: 2 * t / (1 - t) ** 3
        inv = lambda w: _math.sqrt(w - a) / (1 + _math.sqrt(w - a))
        breaks = [0.0] + [inv(w) for w in ways] + [1.0]
    elif _math.isfinite(b):
        X = lambda t: b - (t / (1 - t)) ** 2
        D = lambda t: 2 * t / (1 - t) ** 3
        inv = lambda w: _math.sqrt(b - w) / (1 + _math.sqrt(b - w))
        breaks = [0.0] + sorted(inv(w) for w in ways) + [1.0]
    else:
        X = lambda t: t / (1 - t * t)
        D = lambda t: (1 + t * t) / (1 - t * t) ** 2
        inv = lambda w: 2 * w / (1 + _math.sqrt(1 + 4 * w * w))
        breaks = [-1.0] + [inv(w) for w in ways] + [1.0]
    return breaks, X, D, sign, [inv(w) for w in extras], sc


def _cubic_inverse(alpha):
    """the t in (-1, 1) with t^3 - 3t + alpha = 0, |alpha| < 2: Newton's
    method from alpha/3, which converges monotonically (Shampine, section 5)"""
    t = alpha / 3.0
    for _ in range(100):
        nt = t - (t ** 3 - 3 * t + alpha) / (3 * t * t - 3)
        if nt == t:
            break
        t = nt
    return t


def _flag_opt(o, name, default, solver):
    """a true/false option (ArrayValued, Vectorized): a logical or numeric
    scalar 0 or 1, as the pages state"""
    if name not in o:
        return default
    v = o[name]
    if type(v) is _m.Char or not _m._isnumlike(v) or _m._numel(v) != 1 or np.iscomplexobj(_m._arr(v)) \
            or _m._scalar(v) not in (0, 1):
        raise _err("%s: %s must be true or false (1 or 0)." % (solver, name))
    return bool(_m._scalar(v))


class _EmptyValue(Exception):
    """an array-valued integrand's value with no elements: the integral is
    an array of that size with no elements, with no quadrature to do"""


def _scalar_limit(v, solver):
    if type(v) is _m.Char or not _m._isnumlike(v) or _m._numel(v) != 1 or _m.class_(v) not in ("double", "single"):
        raise _err("%s: the limits must be double or single scalars." % solver)
    e = _m._arr(v).reshape(-1)[0]
    if np.iscomplexobj(e) and e.imag != 0:
        return complex(e)
    e = float(e.real)
    if e != e:
        raise _err("%s: the limits must not be NaN." % solver)
    return e


def _integrate(nargout, solver, fun, a, b, opts):
    f = _m._fn_arg(fun)
    single = _m.class_(a) == "single" or _m.class_(b) == "single"
    A0, B0 = _scalar_limit(a, solver), _scalar_limit(b, solver)
    names = {"abstol": "AbsTol", "reltol": "RelTol", "waypoints": "Waypoints"}
    if solver == "integral":
        names.update({"absolutetolerance": "AbsTol", "relativetolerance": "RelTol", "arrayvalued": "ArrayValued",
                      "vectorized": "Vectorized"})
    else:
        names["maxintervalcount"] = "MaxIntervalCount"
    if len(opts) % 2:
        raise _err("%s: name-value arguments must come in pairs." % solver)
    o = {}
    for k in range(0, len(opts), 2):
        if not _istext(opts[k]) or _text(opts[k]).lower() not in names:
            raise _err("%s: unknown option%s." % (solver, " '%s'" % _text(opts[k]) if _istext(opts[k]) else ""),
                       "MATLAB:TooManyInputs" if solver == "integral" else "")
        o[names[_text(opts[k]).lower()]] = opts[k + 1]

    def num(name, default):
        if name not in o:
            return default
        v = o[name]
        if type(v) is _m.Char or not _m._isnumlike(v) or _m._numel(v) != 1 or np.iscomplexobj(_m._arr(v)) \
                or not _m._scalar(v) >= 0:
            raise _err("%s: %s must be a nonnegative real scalar." % (solver, name))
        return float(_m._scalar(v))
    sgl = single and solver == "quadgk"
    atol = num("AbsTol", 1e-5 if sgl else 1e-10)
    rtol = num("RelTol", 1e-4 if sgl else 1e-6)
    if rtol > 0:
        rtol = max(rtol, 100 * (1.1920928955078125e-07 if single else _EPS))
    maxint = num("MaxIntervalCount", 650.0)
    arrayvalued = _flag_opt(o, "ArrayValued", False, solver)
    vectorized = _flag_opt(o, "Vectorized", True, solver)
    ways = []
    if "Waypoints" in o:
        w = o["Waypoints"]
        dims = _m._dims(w) if _m._isnumlike(w) else ()
        if type(w) is _m.Char or not _m._isnumlike(w) or (_m._numel(w) > 0 and (len(dims) != 2 or min(dims) != 1)):
            raise _err("%s: Waypoints must be a vector of numbers." % solver)
        wa = _m._arr(w).reshape(-1)
        ways = [complex(v) if np.iscomplexobj(wa) and v.imag != 0 else float(v.real) for v in wa]
        if any(isinstance(v, float) and not _math.isfinite(v) for v in ways):
            raise _err("%s: Waypoints must be finite." % solver)
    if A0 == B0 and not any(isinstance(v, complex) for v in ways):
        q, e = 0.0, 0.0
        shape = None
        if arrayvalued:
            r = _m._call(f, [A0 if not isinstance(A0, complex) else complex(A0)])
            shape = _m._arr(r).shape
            q = np.zeros(shape)
        return _finish_integral(nargout, q, e, single, shape)
    short = []
    if ways and not any(isinstance(v, complex) for v in [A0, B0] + ways):
        lo, hi = min(A0, B0), max(A0, B0)
        if all(lo < v < hi for v in ways):
            pts, short = _short_gaps([lo] + sorted(ways) + [hi])
            ways = pts[1:-1]
    breaks, X, D, sign, extras, sc = _gk_path(A0, B0, ways)
    shape = [None]

    def F(t):
        x = X(t)
        if arrayvalued or not vectorized:
            vals = []
            for xv in x:
                r = _m._call(f, [complex(xv) if np.iscomplexobj(x) else float(xv)])
                if not _m._isnumlike(r) or type(r) is _m.Char:
                    raise _err("%s: the integrand must return numbers." % solver)
                ra = np.array(_m._arr(r))
                if shape[0] is None:
                    shape[0] = ra.shape
                    if arrayvalued and ra.size == 0:
                        raise _EmptyValue()
                    if not arrayvalued and _m._numel(r) != 1:
                        raise _err("%s: with Vectorized false, the integrand must return a scalar; set ArrayValued for "
                                   "array values." % solver)
                elif ra.shape != shape[0]:
                    raise _err("%s: the integrand's output must have the same size at every point." % solver)
                vals.append(ra.reshape(-1))
            y = np.array(vals)
            if not arrayvalued:
                y = y.reshape(-1)
        else:
            xin = _m._box(np.array(x).reshape((-1, 1)))
            r = _m._call(f, [xin])
            if not _m._isnumlike(r) or type(r) is _m.Char or _m._numel(r) != len(x):
                raise _err("%s: the integrand must return an array the size of its input; use array operators "
                           "(.*, ./, .^) or set ArrayValued." % solver, "MATLAB:integral:FxNotSameSizeAsX" if solver == "integral" else "")
            y = np.array(_m._arr(r)).reshape(-1)
        nonlocal single
        if (arrayvalued or not vectorized) is False and _m.class_(r) == "single":
            single = True
        d = D(t)
        return y * (d if y.ndim == 1 else d[:, None])
    try:
        Q, E = _integrate_panels(F, breaks, lambda t: X(np.asarray(t, dtype=float)), atol * sc, rtol, maxint, solver, solver == "integral",
                        extras=extras, scale=sc)
    except _EmptyValue:
        return _finish_integral(nargout, np.zeros(shape[0]), 0.0, single, shape[0])
    Q = Q * sign / sc
    E = E / sc
    if short:
        # (an interval too short for the method, left out as a break: the same rule on the doubles inside it, with a
        # warning when its part of the integral matters; refused if there are none and it could)
        tol = max(atol, rtol * float(np.max(np.abs(Q))))
        for p, q in short:
            lo, hi = _math.nextafter(p, q), _math.nextafter(q, p)
            if lo <= hi:
                ys = np.array([np.asarray(_m._arr(_m._call(f, [min(hi, max(lo, p + (q - p) * (1 + float(t)) / 2))]))).reshape(-1)
                               for t in _GK_NODES])
                part, less = (np.sum(ys * w[:, None], axis=0) * ((q - p) / 2) for w in (_GK_KRONROD, _GK_GAUSS))
                if np.all(np.isfinite(part)):
                    big = float(np.max(np.abs(part)))
                    err = max(float(np.max(np.abs(part - less))), big * (q - hi) / (q - p))
                    if big > tol:
                        _m.warning_("%s: the points %.17g and %.17g are close together for the precision of the arithmetic. "
                                    "Approximate bound on error is %.1e. The tolerances may not be met." % (solver, p, q, E + err))
                    Q = Q + (part * sign if np.ndim(Q) else part[0] * sign)
                    E = E + err
                    continue
            at = [np.abs(np.asarray(_m._arr(_m._call(f, [v])))).reshape(-1) for v in (p, q)]
            big = max([float(v) for y in at for v in y if _math.isfinite(v)], default=_math.inf)
            if big * (q - p) > tol:
                raise _err("%s: the points %.17g and %.17g are too close together for the integral between them to be "
                           "computed." % (solver, p, q))
    if ways and not E and not np.any(Q) and not any(isinstance(v, complex) for v in [A0, B0] + ways) \
            and _narrow([v for v in [min(A0, B0)] + sorted(ways) + [max(A0, B0)] if _math.isfinite(v)], min(A0, B0), max(A0, B0)):
        _m.warning_("%s: the integrand was 0 at every point tried, and the waypoints are close together; a narrow feature "
                    "may have been missed." % solver)
    return _finish_integral(nargout, Q, E, single, shape[0] if arrayvalued else None)


def _finish_integral(nargout, Q, E, single, shape):
    Q = np.asarray(Q)
    if shape is not None:
        Q = Q.reshape(shape)
        out = _m._canon(Q.astype(np.complex64 if Q.dtype.kind == "c" else np.float32)) if single else _m._box(np.array(Q))
    else:
        q = complex(Q) if Q.dtype.kind == "c" else float(Q)
        if isinstance(q, complex) and q.imag == 0:
            q = q.real
        out = _m._canon(np.array([[q]], dtype=np.complex64 if isinstance(q, complex) else np.float32)) if single else q
        if single and _math.isfinite(abs(q)):
            # (the error bound is of the value returned, rounded to single, and covers the sums' own rounding in double)
            E = float(E) + abs(complex(_m._arr(out).reshape(-1)[0]) - q) + 8 * _EPS * abs(q)
    return out if nargout <= 1 else [out, float(E)][:nargout]


@_bi("integral")
def integral_(nargout, fun=None, a=None, b=None, *opts):
    """integral as its documentation page describes it: integral(fun, xmin,
    xmax) and the name-value options AbsoluteTolerance (AbsTol, default
    1e-10), RelativeTolerance (RelTol, 1e-6), ArrayValued, Vectorized and
    Waypoints; infinite limits, and complex limits or waypoints for a
    straight-line contour.  The method is the one the page cites,
    Shampine's vectorized adaptive Gauss-Kronrod quadrature (_integrate_panels,
    _gk_path), with up to 650 subintervals.  Sagebrush's own choices: the
    map for (-Inf, Inf) and the parametrization of a complex path
    (_gk_path), the infinity norm for an array-valued integrand's error, a
    result for xmin > xmax as minus the integral from xmax to xmin, and the
    wording of the warnings"""
    if b is None:
        raise _err("Not enough input arguments.")
    if nargout > 1:
        raise _err("Too many output arguments.")
    return _integrate(nargout, "integral", fun, a, b, list(opts))


@_bi("quadgk")
def quadgk_(nargout, fun=None, a=None, b=None, *opts):
    """quadgk as its documentation page describes it: [q, errbnd] =
    quadgk(fun, a, b, Name, Value) with AbsTol (1e-10, or 1e-5 for
    single), RelTol (1e-6, or 1e-4), Waypoints and MaxIntervalCount (650);
    RelTol at least 100*eps of the class unless it is 0.  The same method
    as integral (Shampine 2008, the page's reference), whose own choices
    apply here too; the warning on reaching MaxIntervalCount begins as the
    page's published one"""
    if b is None:
        raise _err("Not enough input arguments.")
    if nargout > 2:
        raise _err("Too many output arguments.")
    return _integrate(nargout, "quadgk", fun, a, b, list(opts))


# ------------------------------------------------------------------ integral2, integral3

def _quad1(g, a, b, atol, rtol, solver, warn):
    """the integral of g (a function of a numpy array of points) from a to b
    by integral's method (_gk_path, _integrate_panels)"""
    if a == b:
        return 0.0
    breaks, X, D, sign, _, sc = _gk_path(a, b, [])

    def F(t):
        return np.asarray(g(X(t)), dtype=float).reshape(-1) * D(t)
    Q, _ = _integrate_panels(F, breaks, lambda t: X(np.asarray(t, dtype=float)), atol * sc, rtol, 650.0, solver, True, warn, scale=sc)
    return float(Q) * sign / sc


def _tiled(g, a, b, lower, upper, atol, rtol, solver, warn):
    """the integral of g(x, y) over a <= x <= b, lower(x) <= y <= upper(x), by tiles of a rectangle, what integral2's page
    says of its "tiled" method. Derived here: with w(s) = s (3 - s^2) / 2, which maps [-1, 1] onto itself with w' = 0 at
    both ends (so a singularity on the region's edge is weakened),
        x = (a + b)/2 + (b - a)/2 w(s),   y = (c + d)/2 + (d - c)/2 w(t),   c = lower(x), d = upper(x),
    the integral is that of g (b - a)/2 w'(s) (d - c)/2 w'(t) over the square [-1, 1]^2. On a tile, the product of the
    15-point Kronrod rule with itself gives the value, and its difference from the 7-point Gauss rule's the error
    estimate. The sum is accepted when the estimates add up to at most max(atol, rtol |Q|); until then the tiles of the
    largest estimates are cut in four, all but those whose estimates add up to at most half of that. Where a tile becomes too small for the arithmetic,
    the value so far is returned with a warning."""
    if a == b:
        return 0.0
    if not (_math.isfinite(a) and _math.isfinite(b)):
        raise _err("%s: the \"tiled\" method needs finite limits; use \"iterated\"." % solver)
    WK = (_GK_KRONROD.reshape((-1, 1)) * _GK_KRONROD).reshape(-1)
    WG = (_GK_GAUSS.reshape((-1, 1)) * _GK_GAUSS).reshape(-1)

    def tiles(s0, t0, h):
        """(q, e) of each tile with its center at (s0, t0) and half-width h; None where g isn't finite"""
        # (a tile's 15 values of x, with c and d there, then its 15 values of y at each)
        h = h.reshape((-1, 1))
        s = (s0.reshape((-1, 1)) + h * _GK_NODES).reshape(-1)
        x = (a + b) / 2 + (b - a) / 2 * (s * (3 - s * s) / 2)
        c, d = lower(x), upper(x)
        if not (np.isfinite(c).all() and np.isfinite(d).all()):
            raise _err("%s: the \"tiled\" method needs finite limits; use \"iterated\"." % solver)
        t = np.repeat(t0.reshape((-1, 1)) + h * _GK_NODES, 15, axis=0)
        y = ((c + d) / 2).reshape((-1, 1)) + ((d - c) / 2).reshape((-1, 1)) * (t * (3 - t * t) / 2)
        jac = ((b - a) / 2 * 1.5 * (1 - s * s) * ((d - c) / 2)).reshape((-1, 1)) * (1.5 * (1 - t * t))
        v = g(np.repeat(x, 15), y.reshape(-1))
        if not np.isfinite(v).all():
            return None
        v = (v * jac.reshape(-1)).reshape((s0.size, 225)) * (h * h)
        q = np.sum(v * WK, axis=1)
        e = np.abs(q - np.sum(v * WG, axis=1))
        # (no estimate can be smaller than the rounding of the sum itself)
        return q, np.where(e <= 50 * _EPS * np.sum(np.abs(v) * WK, axis=1), 0.0, e)
    # (every tile: center, half-width, value and error estimate; new: those still to be evaluated)
    S, T, H, q, e = (np.zeros(0) for _ in range(5))
    s0, t0, h = np.array([-0.5, -0.5, 0.5, 0.5]), np.array([-0.5, 0.5, -0.5, 0.5]), np.full(4, 0.5)
    Q = E = None
    while True:
        # (1000 tiles at a time: the points of all the new ones needn't be in memory together)
        for k in range(0, s0.size, 1000):
            part = [v[k:k + 1000] for v in (s0, t0, h)]
            got = tiles(*part)
            if got is None:
                if Q is None:
                    raise _err("%s: the integrand is Inf or NaN at the first points tried; "
                               "no approximation of the integral is possible." % solver)
                warn("%s: the integrand is Inf or NaN at some points; the last approximation is "
                     "returned. Approximate bound on error is %.1e." % (solver, E))
                return Q
            S, T, H, q, e = (np.concatenate(p) for p in zip((S, T, H, q, e), part + list(got)))
        Q, E = float(np.sum(q)), float(np.sum(e))
        tol = max(atol, rtol * abs(Q))
        if E <= tol:
            return Q
        order = np.argsort(e, kind="stable")
        n = int(np.sum(2 * np.cumsum(e[order]) <= tol))
        keep, cut = order[:n], order[n:]
        s0, t0, h = S[cut], T[cut], H[cut] / 2
        if np.min(h) < 1e-12:
            warn("%s: a tile became too small for the precision of the arithmetic. Approximate bound on error is %.1e. "
                 "The tolerances may not be met." % (solver, E))
            return Q
        S, T, H, q, e = (v[keep] for v in (S, T, H, q, e))
        s0, t0, h = (np.concatenate([s0 - h, s0 - h, s0 + h, s0 + h]), np.concatenate([t0 - h, t0 + h, t0 - h, t0 + h]),
                     np.concatenate([h, h, h, h]))


def _multi(nargout, solver, fun, lims, opts):
    """integral2 and integral3 by the iterated method their pages describe:
    integral over x of the integral over y (of the integral over z), each
    by integral's method, the inner limits functions of the outer
    variables or numbers"""
    f = _m._fn_arg(fun)
    names = {"abstol": "AbsTol", "absolutetolerance": "AbsTol", "reltol": "RelTol", "relativetolerance": "RelTol",
             "method": "Method", "vectorized": "Vectorized", "waypoints": "Waypoints"}
    if len(opts) % 2:
        raise _err("%s: name-value arguments must come in pairs." % solver)
    o = {}
    for k in range(0, len(opts), 2):
        if not _istext(opts[k]) or _text(opts[k]).lower() not in names:
            raise _err("%s: unknown option%s." % (solver, " '%s'" % _text(opts[k]) if _istext(opts[k]) else ""))
        o[names[_text(opts[k]).lower()]] = opts[k + 1]

    def num(name, default):
        if name not in o:
            return default
        v = o[name]
        if type(v) is _m.Char or not _m._isnumlike(v) or _m._numel(v) != 1 or np.iscomplexobj(_m._arr(v)) \
                or not _m._scalar(v) >= 0:
            raise _err("%s: %s must be a nonnegative real scalar." % (solver, name))
        return float(_m._scalar(v))
    atol, rtol = num("AbsTol", 1e-10), num("RelTol", 1e-6)
    if rtol > 0:
        rtol = max(rtol, 100 * _EPS)
    if "Method" in o and not _istext(o["Method"]):
        raise _err("%s: Method must be \"auto\", \"tiled\" or \"iterated\"." % solver)
    method = _text(o["Method"]).lower() if "Method" in o else "auto"
    if method not in ("auto", "tiled", "iterated"):
        raise _err("%s: Method must be \"auto\", \"tiled\" or \"iterated\"." % solver)
    if "Waypoints" in o:
        raise _err("%s: Waypoints are not supported in Sagebrush." % solver)
    vectorized = _flag_opt(o, "Vectorized", True, solver)
    single = False
    lim = []
    for v in lims:
        if _m._iscallable(v) or _istext(v):
            lim.append(_m._fn_arg(v))
        else:
            if type(v) is _m.Char or not _m._isnumlike(v) or _m._numel(v) != 1 or np.iscomplexobj(_m._arr(v)):
                raise _err("%s: the limits must be real scalars or function handles." % solver)
            if _m.class_(v) not in ("double", "single"):
                raise _err("%s: the bounds of integration must be of class double or single." % solver)
            single = single or _m.class_(v) == "single"
            x = float(_m._scalar(v))
            if x != x:
                raise _err("%s: the limits must not be NaN." % solver)
            if method == "tiled" and _math.isinf(x):
                raise _err("%s: the \"tiled\" method needs finite limits; use \"iterated\"." % solver)
            lim.append(x)
    for v in lim[:2]:
        if callable(getattr(v, "call", None)):
            raise _err("%s: xmin and xmax must be real scalars." % solver)
    failed = []

    def warn(msg):
        failed.append(msg)

    def real(y):
        # (complex values, of the integrand or a limit function, are refused,
        # before anything is stored as real numbers)
        if np.iscomplexobj(y):
            if np.any(np.imag(y) != 0):
                raise _err("%s: complex integrands and limits are not supported in Sagebrush." % solver)
            y = np.real(y)
        return np.array(y, dtype=float)

    def call(fn, args):
        """fn at arrays of points: vectorized, or one point at a time"""
        n = args[0].size
        if vectorized:
            r = _m._call(fn, [_m._box(np.array(a, dtype=float).reshape((-1, 1))) for a in args])
            y = np.array(_m._arr(r)).reshape(-1) if _m._isnumlike(r) and type(r) is not _m.Char else None
            if y is not None:
                y = real(y)
            if y is None or y.size != n:
                raise _err("%s: the integrand and limit functions must return arrays the size of their inputs; use "
                           "array operators (.*, ./, .^) or set Vectorized to false." % solver)
            return y
        out = np.empty(n)
        for i in range(n):
            r = _m._call(fn, [float(a[i]) for a in args])
            if not _m._isnumlike(r) or type(r) is _m.Char or _m._numel(r) != 1:
                raise _err("%s: with Vectorized false, the integrand and limit functions must return scalars." % solver)
            out[i] = real(np.array(_m._arr(r)).reshape(-1))[0]
        return out

    def limit(v, args):
        return call(v, args) if not isinstance(v, float) else np.full(args[0].size, v)

    def inner_tol(tol, lo, hi):
        # (an inner integral's absolute error is integrated over the outer
        # variable's range, so the inner AbsTol is the outer one over that
        # range's length when it is more than 1: the errors of the inner
        # integrals then add up to at most the requested AbsTol.  Sagebrush's
        # own choice; an infinite range keeps the outer AbsTol)
        w = abs(hi - lo)
        return tol / w if _math.isfinite(w) and w > 1 else tol
    if method == "tiled":
        def plane(k, at, a, b, atol, rtol):
            """the double integral over the last two variables, the first of them from a to b; at: the values of those before"""
            def g(*uv):
                return call(f, [np.full(uv[0].size, t) for t in at] + list(uv))

            def edge(v):
                return lambda u: limit(v, [np.full(u.size, t) for t in at] + [u])
            return _tiled(g, a, b, edge(lim[k]), edge(lim[k + 1]), atol, rtol, solver, warn)
        if len(lim) == 4:
            q = plane(2, [], lim[0], lim[1], atol, rtol)
        else:
            atol, rtol = atol / 2, rtol / 2
            atol_x = inner_tol(atol, lim[0], lim[1])

            def slices(xs):
                lo, hi = limit(lim[2], [xs]), limit(lim[3], [xs])
                return np.array([plane(4, [x], lo[i], hi[i], atol_x, rtol) for i, x in enumerate(xs)])
            q = _quad1(slices, lim[0], lim[1], atol, rtol, solver, warn)
        if failed:
            _m.warning_(failed[-1])
        return _m._canon(np.array([[q]], dtype=np.float32)) if single else q
    # (each of the 2 or 3 nested integrals gets its share of the tolerances: their errors add up)
    atol, rtol = atol / (len(lim) // 2), rtol / (len(lim) // 2)
    atol_y = inner_tol(atol, lim[0], lim[1])
    if len(lim) == 4:
        def outer(xs):
            lo, hi = limit(lim[2], [xs]), limit(lim[3], [xs])
            return np.array([_quad1(lambda ys, x=x: call(f, [np.full(ys.size, x), ys]), lo[i], hi[i], atol_y, rtol,
                                    solver, warn) for i, x in enumerate(xs)])
    else:
        def outer(xs):
            lo, hi = limit(lim[2], [xs]), limit(lim[3], [xs])
            vals = []
            for i, x in enumerate(xs):
                atol_z = inner_tol(atol_y, lo[i], hi[i])

                def middle(ys, x=x, atol_z=atol_z):
                    xv = np.full(ys.size, x)
                    zl, zu = limit(lim[4], [xv, ys]), limit(lim[5], [xv, ys])
                    return np.array([_quad1(lambda zs, y=y: call(f, [np.full(zs.size, x), np.full(zs.size, y), zs]),
                                            zl[j], zu[j], atol_z, rtol, solver, warn) for j, y in enumerate(ys)])
                vals.append(_quad1(middle, lo[i], hi[i], atol_y, rtol, solver, warn))
            return np.array(vals)
    q = _quad1(outer, lim[0], lim[1], atol, rtol, solver, warn)
    if failed:
        _m.warning_("%s: %s" % (solver, failed[-1].split(": ", 1)[-1] if failed[-1].startswith(solver) else failed[-1]))
    if single:
        return _m._canon(np.array([[q]], dtype=np.float32))
    return q


@_bi("integral2")
def integral2_(nargout, fun=None, xmin=None, xmax=None, ymin=None, ymax=None, *opts):
    """integral2 as its documentation page describes it: the integral of
    fun(x, y) over xmin <= x <= xmax, ymin(x) <= y <= ymax(x) (limits
    numbers, possibly infinite, or functions of x), with AbsoluteTolerance
    (AbsTol, 1e-10), RelativeTolerance (RelTol, 1e-6), Method and
    Vectorized.  The method is the page's "iterated" one: integral over x
    of integral over y, each by integral's (Shampine 2008).  Sagebrush's
    own choices: "auto" is "iterated"; "tiled" (_tiled) has its own rule and
    map, where its page only says that tiles are cut;
    the inner integrals use the same RelTol and an AbsTol divided by the
    outer range's length when that is finite and more than 1 (so that their
    errors, integrated, stay within AbsTol), and their warnings are
    reported once; Waypoints are refused"""
    if ymax is None:
        raise _err("Not enough input arguments.")
    if nargout > 1:
        raise _err("Too many output arguments.")
    return _multi(nargout, "integral2", fun, [xmin, xmax, ymin, ymax], list(opts))


@_bi("integral3")
def integral3_(nargout, fun=None, xmin=None, xmax=None, ymin=None, ymax=None, zmin=None, zmax=None, *opts):
    """integral3 as its documentation page describes it: the integral of
    fun(x, y, z) over xmin <= x <= xmax, ymin(x) <= y <= ymax(x),
    zmin(x, y) <= z <= zmax(x, y), with the options and the iterated method
    of integral2 (and its own choices)"""
    if zmax is None:
        raise _err("Not enough input arguments.")
    if nargout > 1:
        raise _err("Too many output arguments.")
    return _multi(nargout, "integral3", fun, [xmin, xmax, ymin, ymax, zmin, zmax], list(opts))


# (loaded lazily: wrapped for sparse arguments as the start's built-ins are, if sparse matrices are already active)
_m._lazy_loaded(__name__)
