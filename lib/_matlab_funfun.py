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
    [] for unset; PlotFcns, whose predefined plot functions Sagebrush does
    not have, is refused"""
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
        raise _err("optimset: the PlotFcns option is not supported in Sagebrush.")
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


def _tolerance(options, name, solver, default=None):
    """TolX or TolFun: a nonnegative real number.  (The solvers' pages say "positive scalar", optimset's "nonnegative scalar",
    and none what 0 does: here only rounding limits the result then, our rule)"""
    v = _opt(options, name, solver) if default is None else _opt(options, name)
    if v is None:
        return default
    v = _m._arr(v).reshape(-1) if _m._isnumlike(v) and not _istext(v) and _m._numel(v) == 1 else [_math.nan]
    if np.iscomplexobj(v) or not 0 <= v[0] < _math.inf:
        raise _err("%s: %s must be a nonnegative real number." % (solver, name))
    return float(v[0])


def _display(options, solver):
    v = _opt(options, "Display", solver)
    v = "off" if v == "none" else v
    if v not in ("off", "iter", "final", "notify"):
        raise _err("%s: Display must be 'notify', 'final', 'off', 'none' or 'iter'." % solver)
    return v


def _output_fcns(options, solver):
    """the OutputFcn option as a list of functions; PlotFcns, which would
    need MATLAB's predefined plot functions, is refused"""
    if _opt(options, "PlotFcns", solver) is not None:
        raise _err("%s: the PlotFcns option is not supported in Sagebrush." % solver)
    v = _opt(options, "OutputFcn", solver)
    if v is None:
        return []
    fs = v.a if type(v) is _m.Cell else [v]
    return [_m._fn_arg(f) for f in fs]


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


# ------------------------------------------------------------------ fzero

class _ZeroFun:
    """fun for fzero: the value at a real scalar x, a float or a complex; x is given in x0's class.  seen: every
    (x, value) in order.  The points of x0 are asked first, as the caller gave them, so that the class of fun's values
    is known when the solver starts; the solver's own first calls get these values and fun isn't called again"""

    def __init__(self, f, single, check, xs):
        self.f, self.single, self.check, self.seen, self.points, self.mark = f, single, check, [], [], 0
        self.singles = single  # x0 or a value there is single
        self.given = [(x, self.value(x, len(xs) == 1)) for x in xs]
        self.ready = [v for _, v in self.given]

    def value(self, x, start=False):
        r = _m._call(self.f, [_m._canon(np.array([[x]], dtype=np.float32)) if self.single else x])
        if not _m._isnumlike(r) or type(r) is _m.Char or _m._numel(r) != 1:
            raise _err("fzero: the function must return a numeric scalar.")
        a = _m._arr(r).reshape(-1)[0]
        v = complex(a) if np.iscomplexobj(a) and a.imag != 0 else float(a.real) if np.iscomplexobj(a) else float(a)
        bad = type(v) is complex or not _math.isfinite(v)
        if start and bad:
            raise _err("fzero: the function's value at the start x = %g must be real and finite." % x, "MATLAB:fzero:ValueAtInitGuessComplexOrNotFinite")
        if self.check and bad:
            raise _Checked("fzero: the function returned %s at x = %g (FunValCheck is on)."
                           % ("a complex value" if type(v) is complex else _m._special(v), x))
        if not self.seen and _m.class_(r) == "single":
            self.singles = True
        return v

    def __call__(self, x):
        try:
            v = self.ready.pop(0) if self.ready else self.value(x)
        except Exception:
            self.seen.append((x, _math.nan))  # (counted: fun was called)
            raise
        self.seen.append((x, v))
        return v

    def asked(self, x, fx):
        """x as fun got it: a point of x0 is the caller's own, before the solver rounded it to single"""
        return next((p for p, v in self.given if v == fx and self.singles and float(np.float32(p)) == x), x)

    def searched(self, n, pole, tol):
        """the points asked for since the last call, up to the n-th, are the search's, but for the up to four looks around a
        pole that the solver took first; points: the search's, where fun has a finite value"""
        new = self.seen[self.mark:n]
        self.mark = n
        k = 0
        while pole is not None and k < min(4, len(new)) and abs(new[k][0] - pole) <= tol:
            k += 1
        self.points += [s for s in new[k:] if type(s[1]) is float and _math.isfinite(s[1])]

    def around(self, x):
        """(a, f(a), b, f(b)): the search's neighboring points around x where the sign changes; for a zero that is itself
        such a point, x and the nearest point toward x0 with a value other than 0"""
        ps = sorted(set(s for s in self.points if s[1] != 0))
        if (x, 0.0) in self.points:
            up = x > self.seen[0][0]
            near = [s for s in ps if (s[0] < x) == up]
            q = (near[-1] if up else near[0]) if near else (x, 0.0)
            return q + (x, 0.0) if up else (x, 0.0) + q
        pairs = [(p, q) for p, q in zip(ps, ps[1:]) if p[0] <= x <= q[0] and (p[1] < 0) != (q[1] < 0)]
        p, q = next((pq for pq in pairs if self.points[-1] in pq), pairs[0] if pairs else (ps[0], ps[-1]))
        return p + q


class _Checked(BaseException):
    """FunValCheck's error: not an Exception, as the solver holds back those that fun raises across 0 from x0"""


def _solver_values(info, iteration=None):
    """the structure an output function gets"""
    return {"funccount": float(info["funccount"]), "fval": info["fval"],
            "iteration": float(info["iteration"] if iteration is None else iteration), "procedure": _m.Char(info["procedure"])}


def _run(solver, name, *args, **options):
    """a solver of lib/_matlab_minimize.py, what it refuses as an error of the built-in"""
    import _matlab_minimize as mz
    try:
        return getattr(mz, solver)(*args, **options)
    except mz.Refusal as e:
        raise _err("%s: %s." % (name, e), "MATLAB:fzero:ValuesAtEndPtsSameSign" if "differ in sign" in str(e) else "")


@_bi("fzero")
def fzero_(nargout, *args):
    """fzero as its documentation page describes it: fzero(fun, x0),
    fzero(fun, x0, options) and fzero(problem), with outputs
    [x, fval, exitflag, output].  A two-element x0 must bracket a sign
    change (an error otherwise); from a scalar x0 one is searched for first.
    The method is zero in lib/_matlab_minimize.py, Brent's.  The options are
    Display, FunValCheck, OutputFcn and TolX (default eps, or eps('single')
    for a single x0, whose points, x and fval are single).  Where fun's value
    at x0 is single, the points are rounded to single precision too.

    Sagebrush's own choices, where the page fixes nothing: the points the
    search tries, on both sides of x0, each until fun has no finite real value
    there; that it goes on after a pole; that an error fun raises across 0 from
    x0 is held back while the other side goes on for a few steps, except
    FunValCheck's; a NaN or complex value inside the bracket is an error
    rather than a guess, and so is an infinite one at an interval end; a
    point of x0 where fun is 0 is a zero, and what a 0 on a stretch met by the
    search means; how exitflag -5 is told, and that a jump over 0 is
    given it too (lib/_matlab_minimize.py);
    output functions see the search's steps as iterations too; the messages
    other than 'Zero found in the interval [a, b]'; and PlotFcns is refused"""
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
    for v in xs:
        if not _math.isfinite(v):
            raise _err("fzero: x0 must be finite." if len(xs) == 1 else "fzero: the interval x0 must be finite.")
    try:
        return _fzero(nargout, f, _m.class_(x0) == "single", check, xs, options, disp, outs)
    except _Checked as e:
        raise _err(str(e))


def _fzero(nargout, f, single, check, xs, options, disp, outs):
    """fzero with its arguments checked"""
    F = _ZeroFun(f, single, check, xs)
    tolx = _tolerance(options, "TolX", "fzero", 1.1920928955078125e-07 if F.single else _EPS)
    show = disp == "iter"
    # (the intervals in which the sign changed, in the order met, each (a, f(a), b, f(b)); whether the solver is in the last;
    # and the best point it had there)
    met, inside, best = [], False, None

    def begin(ends, n):
        """a new interval after n evaluations: its heading and first row"""
        nonlocal inside
        met.append(ends)
        inside = True
        if show:
            a, fa, b, fb = ends
            if len(xs) == 1:
                _m._write("\nSearch for a zero in the interval [%g, %g]:\n" % (a, b))
            _m._write(" Func-count    x          f(x)             Procedure\n")
            _m._write("%5.0f%16.6g%14.6g        %s\n" % ((n,) + ((a, fa) if abs(fa) < abs(fb) else (b, fb)) + ("initial",)))

    def out(state, info):
        nonlocal inside, best
        step, n = info["intervaliteration"] + info["iteration"], info["funccount"]
        if info["phase"] == "search":
            # (the search goes on after a pole)
            F.searched(n, best, tolx + 300 * (1.2e-7 if F.singles else _EPS) * abs(best or 0.0))
            if show and (state == "init" or inside):
                _m._write("Search for an interval around %g containing a sign change:\n" % xs[0] if state == "init" else
                          "\nThe sign changes near %g as at a pole. The search around %g goes on:\n" % (best, xs[0]))
                _m._write(" Func-count    a          f(a)             b          f(b)                    Procedure\n")
            inside, best = False, None
            if show:
                _m._write("%5.0f%16.6g%14.6g%14.6g%14.6g               %s\n" % (
                    n, info["a"], info["fa"], info["b"], info["fb"], "initial interval" if state == "init" else info["procedure"]))
        elif state == "init":
            begin(F.seen[0] + F.seen[1], n)
        elif state == "iter":
            p = F.seen[-1][0]
            if len(xs) == 1:
                F.mark = n
                if not (inside and met[-1][0] < p < met[-1][2]):
                    begin(F.around(p), n - 1)
            best = info["x"]
            if show:
                _m._write("%5.0f%16.6g%14.6g        %s\n" % (n, best, info["fval"], info["procedure"]))
        if state == "done" or not outs:
            return False
        return _call_output(outs, num(F.asked(info["x"], info["fval"])), _solver_values(info, step), state)

    def num(v):
        return _m._canon(np.array([[v]], dtype=np.float32)) if F.single else float(v)

    r = _run("zero", "fzero", F, xs[0] if len(xs) == 1 else xs, tolx, out=out, single=F.singles)
    flag, x, fx = r.exitflag, F.asked(r.x, r.fval), r.fval
    if flag in (1, -5):
        # (the interval x was found in: the first pole's, or the last one; without a step of the solver none was begun)
        ends = met[0] if len(xs) == 2 else None if (r.x, 0.0) in F.points else next(
            (e for e in (met if flag == -5 else met[::-1]) if e[0] <= r.x <= e[2]), None)
        if ends is None:
            ends = F.around(r.x)
            if flag == 1 or not met:
                begin(ends, F.mark)
        a0, b0 = ends[0], ends[2]
    if flag == 1:
        msg = "Zero found in the interval [%g, %g]" % (a0, b0)
    elif flag == -5:
        why = ("the function jumps over 0 there." if "jumps" in r.reason
               else "the function may jump over 0 there: its values don't tell." if "jump" in r.reason
               else "abs(f(x)) grows toward that point, so x may be a singular point.")
        msg = "fzero found no zero: the sign changes near x = %g, in the interval [%g, %g], but %s" % (x, a0, b0, why)
    elif flag == -1:
        msg = "fzero stopped: an output function asked it to stop."
    elif flag == -6:
        msg = ("fzero found no sign change: the search from %g tried points up to the largest %s on both sides."
               % (xs[0], "number in single precision" if F.singles else "double"))
    else:
        at, v = next(s for s in F.seen if type(s[1]) is complex or flag == -3 and not _math.isfinite(s[1]))
        msg = ("fzero found no interval containing a sign change: the function value at x = %g is %s."
               % (at, "complex" if flag == -4 else _m._special(v)))
    if outs:
        _call_output(outs, num(x), {"funccount": float(r.funccount), "fval": fx, "iteration": float(r.intervaliterations + r.iterations),
                                    "procedure": _m.Char("")}, "done")
    if disp == "iter" or disp == "final" or (disp == "notify" and flag != 1):
        _m._write(("\n" if show else "") + msg + "\n")
    out = [num(x), num(fx), num(float(flag)),
           _m._struct1({"intervaliterations": float(r.intervaliterations), "iterations": float(r.iterations), "funcCount": float(r.funccount),
                        "algorithm": _m.Char(r.algorithm), "message": _m.Char(msg)})]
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


class _Objective:
    """the objective of a minimizer: _real_value at x (of the shape `shaped` gives it).  Inf and NaN go to the solver as fun
    gave them"""

    def __init__(self, f, solver, check, shaped=lambda x: x):
        self.f, self.solver, self.check, self.shaped = f, solver, check, shaped

    def __call__(self, x):
        return _real_value(self.f, self.shaped(x), self.solver, self.check)


# (the page's words, and those for a tolerance of 0)
_CONVERGED = "Optimization terminated:\n the current x satisfies the termination criteria using OPTIONS.TolX of %e "
_EXACT = "Optimization terminated:\n with OPTIONS.TolX of 0, the current x is as exact as rounding allows "


def _stopped(solver, r, maxfun, maxit, unmet):
    """the message for exitflag 0: the limit met, or the solver's words where no value below Inf was found"""
    if not r.fval < _math.inf:
        return "%s stopped: %s." % (solver, r.reason)
    which, lim = ("MaxFunEvals", maxfun) if r.funccount >= maxfun else ("MaxIter", maxit)
    return "%s stopped: it reached the %s limit of %d before meeting %s." % (solver, which, lim, unmet)


def _minimum(nargout, r, x, msg, disp, outs):
    """the end of a minimizer's run: 'done', the message and the outputs"""
    fx = r.fval
    if outs and r.exitflag != -2:
        _call_output(outs, x, {"funccount": float(r.funccount), "fval": fx, "iteration": float(r.iterations), "procedure": _m.Char("")}, "done")
    if disp == "iter" or disp == "final" or (disp == "notify" and r.exitflag != 1):
        _m._write(("\n" if disp == "iter" else "") + msg + "\n")
    out = [x, fx, float(r.exitflag), _m._struct1({"iterations": float(r.iterations), "funcCount": float(r.funccount),
                                                  "algorithm": _m.Char(r.algorithm), "message": _m.Char(msg)})]
    return out[0] if nargout <= 1 else out[:nargout]


def _positive_count(options, name, solver):
    v = _opt(options, name, solver)
    v = float(_m._scalar(v)) if not isinstance(v, float) else v
    return v


@_bi("fminbnd")
def fminbnd_(nargout, *args):
    """fminbnd as its documentation page describes it: fminbnd(fun, x1, x2),
    fminbnd(fun, x1, x2, options) and fminbnd(problem), with outputs
    [x, fval, exitflag, output].  The method is minimum_in in
    lib/_matlab_minimize.py, Brent's golden section search with parabolic
    interpolation, which never evaluates fun at the ends of the interval;
    its tolerance keeps the bound 2*(TolX + 3*abs(x)*sqrt(eps)) of the page.
    The options are Display, FunValCheck, MaxFunEvals and MaxIter (500
    each), OutputFcn and TolX (1e-4).

    Sagebrush's own choices, where the page fixes nothing: x1 > x2 returns
    NaN with exitflag -2 without evaluating fun; a complex value is an
    error even with FunValCheck off, while Inf is worse than every finite
    value and NaN worse than Inf; where fun is NaN or Inf at every point
    tried the exitflag is 0; output functions are called after each evaluation;
    the messages other than the converged one; and PlotFcns is refused"""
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
    tolx = _tolerance(options, "TolX", "fminbnd")
    maxfun = _positive_count(options, "MaxFunEvals", "fminbnd")
    maxit = _positive_count(options, "MaxIter", "fminbnd")
    show = disp == "iter"
    if show and a <= b:
        _m._write(" Func-count     x          f(x)         Procedure\n")

    def out(state, info):
        if state == "done":
            return False
        if show:
            _m._write("%5.0f%15.6g%13.6g        %s\n" % (info["funccount"], info.get("trial", info["x"]),
                                                       info.get("ftrial", info["fval"]), info["procedure"]))
        return outs and _call_output(outs, info["x"], _solver_values(info), state)

    V = _Objective(f, "fminbnd", check)
    r = _run("minimum_in", "fminbnd", V, a, b, tolx, maxit, maxfun, out if show or outs else None)
    if r.exitflag == -2:
        msg = "fminbnd stopped: the bounds are inconsistent (x1 > x2)."
    elif r.exitflag == -1:
        msg = "fminbnd stopped: an output function asked it to stop."
    elif r.exitflag == 0:
        msg = _stopped("fminbnd", r, maxfun, maxit, "TolX")
    else:
        msg = _CONVERGED % tolx if tolx else _EXACT
    return _minimum(nargout, r, r.x, msg, disp, outs)


# ------------------------------------------------------------------ fminsearch

@_bi("fminsearch")
def fminsearch_(nargout, *args):
    """fminsearch as its documentation page describes it:
    fminsearch(fun, x0), fminsearch(fun, x0, options) and
    fminsearch(problem), with outputs [x, fval, exitflag, output]; fun gets
    x in x0's shape.  The method is simplex in lib/_matlab_minimize.py, the
    Nelder-Mead search of Lagarias, Reeds, Wright and Wright in the form of
    the documentation's "fminsearch Algorithm".  The options are TolX and
    TolFun, which must both hold, Display, FunValCheck, MaxFunEvals and
    MaxIter (each 200 times the number of variables by default) and
    OutputFcn.

    Sagebrush's own choices, where the page fixes nothing: what is
    measured against TolX and TolFun (the simplex's diameter and the spread
    of its values); a complex value is an error even with FunValCheck off,
    while Inf is worse than every finite value and NaN worse than Inf; where
    fun is NaN or Inf at every point tried the exitflag is 0; output functions
    are called after each iteration; the messages other than the converged
    one; and PlotFcns is refused"""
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
    tolx, tolf = _tolerance(options, "TolX", "fminsearch"), _tolerance(options, "TolFun", "fminsearch")
    mf, mi = _opt(options, "MaxFunEvals"), _opt(options, "MaxIter")
    maxfun = 200.0 * n if mf is None else float(_m._scalar(mf))
    maxit = 200.0 * n if mi is None else float(_m._scalar(mi))
    show = disp == "iter"

    def shaped(v):
        return _m._box(np.array(v, dtype=float).reshape(shape))

    def out(state, info):
        if state == "done":
            return False
        if show:
            _m._write("%6.0f%13.0f%17.6g         %s\n" % (info["iteration"], info["funccount"], info["fval"], info["procedure"]))
        return outs and _call_output(outs, shaped(info["x"]), _solver_values(info), state)

    V = _Objective(f, "fminsearch", check, shaped)
    if show:
        _m._write(" Iteration   Func-count         f(x)         Procedure\n")
    r = _run("simplex", "fminsearch", V, start, tolx, tolf, maxit, maxfun, out if show or outs else None)
    if r.exitflag == -1:
        msg = "fminsearch stopped: an output function asked it to stop."
    elif r.exitflag == 0:
        msg = _stopped("fminsearch", r, maxfun, maxit, "TolX and TolFun")
    else:
        msg = (_CONVERGED % tolx if tolx else _EXACT) + (
            "\n and F(X) satisfies the convergence criteria using OPTIONS.TolFun of %e " % tolf if tolf else
            "\n and, with OPTIONS.TolFun of 0, the last points or their values are as close together as rounding allows ")
    return _minimum(nargout, r, shaped(r.x), msg, disp, outs)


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


def _nonneg(C, d, tolx, maxiter):
    """lib/_matlab_nnls.py's answer; for a problem too large for its exact arithmetic the compiled kernel's
    (lib/_packs/bounded_nnls_bvls.py), the minimum to rounding whatever tolx is, unless rounding hides whether it is one"""
    import _matlab_nnls
    m, n = C.shape
    if maxiter is None and (tolx is None or 0 < tolx < _math.inf) and d.size == m and m * n * (n + 3) // 2 > _matlab_nnls.EXACT_WORK:
        try:
            from _packs import bounded_nnls_bvls as _bounded
            r = _bounded.lsqnonneg(C, d)
        except (ImportError, MemoryError, RuntimeError, ValueError):
            r = None  # (no kernel here, no room for it, or numbers too far apart for it)
        if r is not None:
            return r
    return _matlab_nnls.nonneg(C, d, tolx, maxiter)


@_bi("lsqnonneg")
def lsqnonneg_(nargout, *args):
    """lsqnonneg as its documentation page describes it: lsqnonneg(C, d),
    lsqnonneg(C, d, options) and lsqnonneg(problem), with outputs
    [x, resnorm, residual, exitflag, output, lambda].  The method, its
    sources and its own rules are lib/_matlab_nnls.py's; a large problem goes
    to a compiled kernel (_nonneg).  The options are
    Display ('notify', 'final', 'off' or 'none') and TolX; MaxIter, which the
    page does not list, limits the iterations if set (exitflag 0).  A sparse
    C is used as a full matrix"""
    import _matlab_nnls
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

    def limit(name):
        v = _opt(options, name)
        return None if v is None else float(_m._scalar(v))
    try:
        r = _nonneg(A, _real_matrix(d, "d").reshape(-1), limit("TolX"), limit("MaxIter"))
    except _matlab_nnls.Refusal as e:
        raise _err("lsqnonneg: %s." % e)
    msg = "lsqnonneg: %s." % r.reason
    if disp == "final" or (disp == "notify" and r.exitflag != 1):
        _m._write(msg + "\n")

    def column(v):
        return _m._unmat(v.reshape((-1, 1)))
    out = [column(r.x), float(r.resnorm), column(r.residual), float(r.exitflag),
           _m._struct1({"iterations": float(r.iterations), "algorithm": _m.Char(r.algorithm), "message": _m.Char(msg)}),
           column(r.lambda_)]
    return out[0] if nargout <= 1 else out[:nargout]


# ------------------------------------------------------------------ quad, integral, quadgk

def _quadrature(solver, f, *args, **kw):
    """f(...) of lib/_matlab_quadrature.py, its refusal as the solver's error"""
    try:
        return f(*args, **kw)
    except ValueError as e:
        raise _err("%s: %s" % (solver, e))


def _points(x):
    """points as the integrand gets them: a row"""
    return _m._box(np.array(x).reshape((-1, 1)))


def _numeric(v):
    return _m._isnumlike(v) and type(v) is not _m.Char


def _limit_arg(v, solver):
    """a limit of integration: a double or single scalar"""
    if not _numeric(v) or _m._numel(v) != 1 or _m.class_(v) not in ("double", "single"):
        raise _err("%s: the limits must be double or single scalars." % solver)
    return _m._arr(v).reshape(-1)[0]


def _double_points(*vs):
    """limits or an array of waypoints as doubles, and whether one of them was single: the integrand gets double points
    for single limits too (our rule: the pages don't say), so its values near an end or in a far tail keep their digits"""
    single = any(_m.class_(_number_value(v) if np.ndim(v) == 0 else _m._box(v)) == "single" for v in vs)
    return [v.astype(np.complex128 if np.iscomplexobj(v) else np.float64) for v in map(np.asarray, vs)], single


def _in_single(q):
    """a result (a number or an array) rounded to single"""
    with np.errstate(over="ignore", under="ignore"):
        return np.asarray(q).astype(np.complex64 if np.iscomplexobj(q) else np.float32)[()]


def _number_value(q):
    """a result of one element"""
    return _m._box(np.array([[q]]))


@_bi("quad")
def quad_(nargout, fun, *args):
    """quad as its documentation page describes it: quad(fun, a, b),
    quad(fun, a, b, tol), quad(fun, a, b, tol, trace) and
    [q, fcnEvals] = quad(...), with tol an absolute error tolerance (1e-6).
    The method, its sources and its own rules (the first cuts, the limit of
    evaluations) are lib/_matlab_quadrature.py's simpson.  The trace's rows,
    [fcnEvals, left end, length, value], come level by level"""
    import _matlab_quadrature as quadrature
    if len(args) < 2:
        raise _err("Not enough input arguments.")
    if len(args) > 4:
        raise _err("Too many input arguments.")
    f = _m._fn_arg(fun)
    (a, b), single = _double_points(*(_limit_arg(v, "quad") for v in args[:2]))
    tol = None
    if len(args) > 2 and not _is_empty(args[2]):
        tol = args[2]
        if not _numeric(tol) or _m._numel(tol) != 1 or np.iscomplexobj(_m._arr(tol)):
            raise _err("quad: tol must be a nonnegative scalar.")
        tol = float(_m._scalar(tol))

    def values(x):
        r = _m._call(f, [_points(x)])
        if not _numeric(r) or _m._numel(r) != x.size:
            raise _err("quad: the integrand must return a vector of the same length as its input "
                       "(use array operators such as .* and ./).")
        return np.array(_m._arr(r)).reshape(-1)

    def show(count, left, length, q):
        _m._write("%8d %16.10g %16.8e %16.10g\n" % (count, complex(left).real, complex(length).real, complex(q).real))
    trace = show if len(args) > 3 and not _is_empty(args[3]) and _m._logical_val(args[3]) else None
    r = _quadrature("quad", quadrature.simpson, values, a[()], b[()], tol, trace)
    q = _number_value(_in_single(r.q) if single else r.q)
    if r.status == "evaluations":
        _m.warning_("quad: stopped after %d function evaluations; the result may miss the tolerance." % r.fcnt)
    elif r.status == "minstep":
        _m.warning_("quad: some subintervals are as short as the numbers there allow; the result may miss the tolerance.")
    elif r.status == "nonfinite":
        _m.warning_("quad: the integrand is Inf or NaN inside the interval.")
    return q if nargout <= 1 else [q, float(r.fcnt)][:nargout]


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


def _name_values(solver, opts, names):
    """name-value arguments as a dict by the option's name (names: each spelling in lower case -> the option)"""
    if len(opts) % 2:
        raise _err("%s: name-value arguments must come in pairs." % solver)
    o = {}
    for k in range(0, len(opts), 2):
        if not _istext(opts[k]) or _text(opts[k]).lower() not in names:
            raise _err("%s: unknown option%s." % (solver, " '%s'" % _text(opts[k]) if _istext(opts[k]) else ""),
                       "MATLAB:TooManyInputs" if solver == "integral" else "")
        o[names[_text(opts[k]).lower()]] = opts[k + 1]
    return o


def _number_opt(o, name, default, solver):
    if name not in o:
        return default
    v = o[name]
    if not _numeric(v) or _m._numel(v) != 1 or np.iscomplexobj(_m._arr(v)) or not _m._scalar(v) >= 0:
        raise _err("%s: %s must be a nonnegative real scalar." % (solver, name))
    return float(_m._scalar(v))


_TOLERANCES = {"abstol": "AbsTol", "reltol": "RelTol", "absolutetolerance": "AbsTol", "relativetolerance": "RelTol"}


def _quality(solver, r, maxcount, warn):
    """warn, if the quadrature result r is not one that met the tolerances"""
    if r.status == "converged":
        return
    bound = "The error bound is %.1e." % float(np.max(np.abs(r.errbnd)))
    if r.status == "intervals":
        warn("%s: more than the limit of %g subintervals would be needed. %s Check that the "
             "integral exists; splitting the interval at hard points can help." % (solver, maxcount, bound))
    elif r.status == "minstep":
        warn("%s: the subintervals are as short as the numbers there allow, and the tolerances are not met. %s" % (solver, bound))
    else:
        warn("%s: the integrand is Inf or NaN inside the interval." % solver)


def _finish_integral(nargout, Q, E, single, array=False):
    """the integral Q and its error bound E as MATLAB values, in single where `single` says so"""
    v = _in_single(Q) if single else Q
    q = _m._box(np.array(v)) if array else _number_value(v)
    if nargout <= 1:
        return q
    e = E
    if v.dtype in (np.float32, np.complex64):
        # (the sum is made in double: a single result is off by its own rounding too, our rule)
        z = complex(v)
        if np.isfinite(v):
            e = e + _math.hypot(*(_math.ldexp(1.0, max(_math.frexp(t)[1], -125) - 25) for t in (z.real, z.imag) if t))
        elif np.isfinite(Q):
            e = _math.inf
        e = np.float32(e)
    return [q, _number_value(e)][:nargout]


def _integrate(nargout, solver, fun, a, b, opts):
    import _matlab_quadrature as quadrature
    f = _m._fn_arg(fun)
    a, b = _limit_arg(a, solver), _limit_arg(b, solver)
    names = dict(_TOLERANCES, waypoints="Waypoints")
    names.update({"arrayvalued": "ArrayValued", "vectorized": "Vectorized"} if solver == "integral" else
                 {"maxintervalcount": "MaxIntervalCount"})
    o = _name_values(solver, opts, names)
    maxcount = _number_opt(o, "MaxIntervalCount", 650, solver)
    arrayvalued = _flag_opt(o, "ArrayValued", False, solver)
    vectorized = _flag_opt(o, "Vectorized", True, solver)
    ways = np.zeros(0)
    if "Waypoints" in o:
        w = o["Waypoints"]
        dims = _m._dims(w) if _numeric(w) else ()
        if not _numeric(w) or (_m._numel(w) > 0 and (len(dims) != 2 or min(dims) != 1)):
            raise _err("%s: Waypoints must be a vector of numbers." % solver)
        ways = np.array(_m._arr(w)).reshape(-1)
        if not np.all(np.isfinite(ways)):
            raise _err("%s: Waypoints must be finite." % solver)
    (a, b, ways), single = _double_points(a, b, ways)
    # (quadgk's page has defaults by class, and a least RelTol of 100 eps of the result's; None: by the class of the
    # integrand's values. integral's page has these two only)
    by_class = solver == "quadgk"
    atol = _number_opt(o, "AbsTol", 1e-10 if not by_class else 1e-5 if single else None, solver)
    rtol = _number_opt(o, "RelTol", 1e-6 if not by_class else 1e-4 if single else None, solver)
    if by_class and single and rtol > 0:
        rtol = max(rtol, 100 * 2.0 ** -23)

    def one(x):
        r = _m._call(f, [_number_value(x)])
        if not _numeric(r):
            raise _err("%s: the integrand must return numbers." % solver)
        r = np.array(_m._arr(r))
        if arrayvalued and r.size == 0:
            raise _EmptyValue(r.shape)
        if not arrayvalued and r.size != 1:
            raise _err("%s: with Vectorized false, the integrand must return a scalar; set ArrayValued for "
                       "array values." % solver)
        return r

    def many(x):
        r = _m._call(f, [_points(x)])
        if not _numeric(r) or _m._numel(r) != x.size:
            raise _err("%s: the integrand must return an array the size of its input; use array operators "
                       "(.*, ./, .^) or set ArrayValued." % solver,
                       "MATLAB:integral:FxNotSameSizeAsX" if solver == "integral" else "")
        return np.array(_m._arr(r)).reshape(-1)

    def each(x):
        return np.array([one(v).reshape(-1)[0] for v in x])
    try:
        r = _quadrature(solver, quadrature.gauss_kronrod, one if arrayvalued else many if vectorized else each, a[()], b[()],
                        atol, rtol, ways, maxcount, arrayvalued)
    except _EmptyValue as e:
        return np.zeros(e.args[0]) if nargout <= 1 else [np.zeros(e.args[0]), 0.0]
    _quality(solver, r, maxcount, _m.warning_)
    return _finish_integral(nargout, r.q, r.errbnd, single, arrayvalued)


@_bi("integral")
def integral_(nargout, fun=None, a=None, b=None, *opts):
    """integral as its documentation page describes it: integral(fun, xmin,
    xmax) and the name-value options AbsoluteTolerance (AbsTol, default
    1e-10), RelativeTolerance (RelTol, 1e-6), ArrayValued, Vectorized and
    Waypoints; infinite limits, and complex limits or waypoints for a
    path of straight lines.  The method, its sources and its own rules are
    lib/_matlab_quadrature.py's gauss_kronrod"""
    if b is None:
        raise _err("Not enough input arguments.")
    if nargout > 1:
        raise _err("Too many output arguments.")
    return _integrate(nargout, "integral", fun, a, b, list(opts))


@_bi("quadgk")
def quadgk_(nargout, fun=None, a=None, b=None, *opts):
    """quadgk as its documentation page describes it: [q, errbnd] =
    quadgk(fun, a, b, Name, Value) with AbsTol (1e-10, or 1e-5 for
    single), RelTol (1e-6, or 1e-4), Waypoints and MaxIntervalCount (650).
    The same method as integral"""
    if b is None:
        raise _err("Not enough input arguments.")
    if nargout > 2:
        raise _err("Too many output arguments.")
    return _integrate(nargout, "quadgk", fun, a, b, list(opts))


# ------------------------------------------------------------------ integral2, integral3, quad2d

def _kernels():
    """the kernels of these integrals (lib/_packs/quadrature_quadgk.py), or None where their code can't be had (a page
    without a connection): then the iterated method below does what it can"""
    if _KERNELS[0] is None:
        try:
            import _algos
            from _packs import quadrature_quadgk
            _algos.room("quadrature", "quadgk_nested", (), (2, 2, 0, 0, 1, 1, 0, 0, 1, 0, 0, 0, 1))
        except (ImportError, MemoryError, RuntimeError):
            return None  # (asked again by the next call)
        _KERNELS[0] = quadrature_quadgk
    return _KERNELS[0]


_KERNELS = [None]


def _quad1(g, a, b, atol, rtol, solver, warn):
    """the integral of g (a function of a numpy array of points) from a to b by integral's method"""
    import _matlab_quadrature as quadrature
    if a == b:
        return 0.0
    r = _quadrature(solver, quadrature.gauss_kronrod, g, a, b, atol, rtol)
    _quality(solver, r, 650, warn)
    return float(r.q)


def _multi(nargout, solver, fun, lims, opts):
    """integral2 and integral3 by the methods their pages describe, on the
    kernels of _kernels(); without them the iterated one here: integral over x of the integral over y (of the integral over z), each
    by integral's method, the inner limits functions of the outer
    variables or numbers"""
    f = _m._fn_arg(fun)
    names = {"abstol": "AbsTol", "absolutetolerance": "AbsTol", "reltol": "RelTol", "relativetolerance": "RelTol",
             "method": "Method", "vectorized": "Vectorized", "waypoints": "Waypoints"}
    o = _name_values(solver, opts, names)
    atol, rtol = _number_opt(o, "AbsTol", 1e-10, solver), _number_opt(o, "RelTol", 1e-6, solver)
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
            lim.append(x)
    for v in lim[:2]:
        if callable(getattr(v, "call", None)):
            raise _err("%s: xmin and xmax must be real scalars." % solver)
    if method == "tiled" and not all(_math.isfinite(v) for v in lim if isinstance(v, float)):
        raise _err("%s: the \"tiled\" method needs finite limits; use \"iterated\"." % solver)
    side = _kernels()
    if side is None and method == "tiled":
        raise _err("%s: the code of the \"tiled\" method could not be loaded; use \"iterated\"." % solver)
    if side is not None:
        got = side.nested(solver, f, lim, 1 if method == "tiled" else 2, atol, rtol, vectorized)
        if got is not None:
            return _finish_integral(1, got[0], got[1], single)
        if method == "tiled":
            raise _err("%s: the integrand is Inf or NaN at the first points tried; no approximation of the integral is "
                       "possible." % solver)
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
    own choices: "auto" is "iterated", which is right more often than the
    "tiled" one of quad2d where the integrand has a kink or a jump inside;
    the outer integral has half of the tolerances and the inner ones the
    rest, by their weight in the outer one, and their errors are part of
    the estimate that is tested; Waypoints are refused.  "tiled" needs
    finite limits and far fewer evaluations of a smooth integrand"""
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


@_bi("quad2d")
def quad2d_(nargout, fun=None, a=None, b=None, c=None, d=None, *opts):
    """quad2d as its documentation page describes it: [q, errbnd] = quad2d(fun, a, b, c, d, Name, Value), the integral of
    fun(x, y) over a <= x <= b, c(x) <= y <= d(x) (c and d finite numbers or functions of x), with AbsTol (1e-5), RelTol
    (100*eps), MaxFunEvals (2000 calls of fun, each with two 14-by-14 matrices) and Singular (true).  The method is that
    of the page's reference, L. F. Shampine, Matlab program for quadrature in 2D, Appl. Math. Comput. 202 (2008).
    FailurePlot is refused, and an integrand that is Inf or NaN at the first points is an error"""
    if d is None:
        raise _err("Not enough input arguments.")
    if nargout > 2:
        raise _err("Too many output arguments.")
    from _packs import quadrature_quadgk as _side
    return _side.quad2d(nargout, fun, a, b, c, d, opts)


# (loaded lazily: wrapped for sparse arguments as the start's built-ins are, if sparse matrices are already active)
_m._lazy_loaded(__name__)
