"""MATLAB's dde23 for Sagebrush, over the kernel of engine/algo-delays-dde: delay differential equations
y'(t) = f(t, y(t), y(t - L1), ..., y(t - Lm)) with constant lags.

dde23 follows its documentation page and the ddeset page (lib/_matlab_ode.py has ddeset, ddeget and deval).  The method and
where its steps differ from MATLAB's: engine/algo-delays-dde/SPEC.md.  `solve` below knows nothing of MATLAB.
"""

import numpy as np
import _algos

DONE, EVENT, STOPPED, TOO_SMALL, NOT_FINITE, EVENT_NAN, PAUSED = range(7)
_ROOM = 1 << 16  # numbers
_COUNTS = 8


class Solution:
    """The steps of a run, each a cubic, and what a later run needs to go on from it.  `parts`: the kernel's results
    (engine/algos-delays/src/dde.rs)."""
    __slots__ = ("n", "history", "parts", "status", "steps", "failed", "f_calls")

    def __init__(self, n, history, parts, numbers):
        self.n, self.history, self.parts = n, history, parts
        self.status, self.steps, rejected, failed, _, self.f_calls = (int(x) for x in numbers[:6])
        self.failed = rejected + failed

    @property
    def end(self):
        t = self.parts[0]
        return float(t[-1]) if t.size else float(self.parts[6][0])

    @property
    def start(self):
        return float(self.parts[6][0])

    def events(self):
        """the times, the function's numbers from 0, and y in rows"""
        e = self.parts[2].reshape(-1, self.n + 2)
        return e[:, 0], e[:, 1].astype(int), e[:, 2:]

    def mesh(self):
        """the times, and y and y' in rows"""
        t, d = self.parts[0].reshape(-1, 3), self.parts[1].reshape(-1, 4, self.n)
        y, yp = self.at(np.array([self.end]))
        return np.append(t[:, 0], self.end), np.concatenate([d[:, 0], y]), np.concatenate([d[:, 1], yp])

    def at(self, s):
        """y and y' at the times s (float64, in [start, end]), in rows; at a jump the values after it"""
        t, d, tail = self.parts[0].reshape(-1, 3), self.parts[1].reshape(-1, 4, self.n), self.parts[4]
        if not len(t):
            return tuple(np.tile(v, (len(s), 1)) for v in tail.reshape(2, self.n))
        # (the sums in the order of the pack's src/dense.rs `cubic`, which gives the kernel its earlier values: the same doubles)
        i = np.minimum(np.searchsorted(t[:, 2], s, side="right"), len(t) - 1)
        a, b = t[i, 0][:, None], t[i, 1][:, None]
        y0, f0, y1, f1 = (d[i, j] for j in range(4))
        h = b - a
        x = (s[:, None] - a) / h
        e, p, q = y1 - y0, h * f0, h * f1
        y = y0 + x * (p + x * ((3.0 * e - 2.0 * p - q) + x * (p + q - 2.0 * e)))
        e = e / h
        yp = f0 + x * (2.0 * (3.0 * e - 2.0 * f0 - f1) + x * 3.0 * (f0 + f1 - 2.0 * e))
        first, last = s[:, None] == a, s[:, None] == b
        y, yp = np.where(first, y0, np.where(last, y1, y)), np.where(first, f0, np.where(last, f1, yp))
        if tail.size:
            y[s >= self.end], yp[s >= self.end] = tail.reshape(2, self.n)
        return y, yp


def _numbers(v):
    return np.ascontiguousarray(v, dtype=np.float64).reshape(-1)


def solve(f, lags, history, t0, tf, n, rtol=1e-3, atol=1e-6, two=False, max_step=None, first_step=None, y0=None, jumps=(),
          events=None, on_step=None, prior=None):
    """The solution from t0 to tf of n equations.  f(t, y, z): y' as n float64 numbers, z[j] being y(t - lags[j]).
    history: n numbers, or a function of t that gives them.  two: errors in the Euclidean norm (then one atol).  y0: y(t0) if
    it isn't the history's.  jumps: times where the history (up to t0) or f may jump.  events: (g(t, y, z), 1 for each
    function whose zero ends the run, the direction of each).  on_step(t, y): true to stop.  prior: a Solution to go on
    from, whose range has t0; `history` is then what was before it.

    The kernel runs in parts, each with twice the room of what there is: it says before each what it needs, and the run may be
    of any length.  The points and the calls are the same as in one part."""
    lags, m = _numbers(lags), np.size(lags)
    shape = (m, n)
    one = np.empty(1)

    def slope(row):
        return f(row[0, 0], row[0, 1:n + 1], row[0, n + 1:].reshape(shape))

    def before(row):
        return history(row[0, 0])

    def zeros(row):
        return events[0](row[0, 0], row[0, 1:n + 1], row[0, n + 1:].reshape(shape))

    def watch(row):
        one[0] = bool(on_step(row[0, 0], row[0, 1:]))
        return one

    nan = float("nan")
    jumps = _numbers(jumps)
    # (a jump up to t0 is one of the history itself, one after it a jump of f)
    pairs = np.ascontiguousarray(np.stack([jumps, (jumps > t0) * 1.0], axis=1)).reshape(-1) if jumps.size else None
    fixed = (None if y0 is None else _numbers(y0), None if callable(history) else _numbers(history), pairs)
    ends = (None, None) if events is None else (_numbers(events[1]), _numbers(events[2]))
    parts, numbers = [None] * 6 + [np.zeros(2)], np.zeros(1 + _COUNTS)
    if prior is not None:
        parts = list(prior.parts)
    room, breaks = max(_ROOM, 4 * (4 * n + 3)), 1024
    while True:
        got = _algos.call("delays", "dde", (lags, _numbers(atol), *parts[:6], *fixed, *ends),
                          (n, t0, tf, rtol, two, nan if max_step is None else max_step, nan if first_step is None else first_step,
                           room, breaks, *parts[6].tolist(), *numbers[1:].tolist(), on_step is not None),
                          (slope, before, zeros, watch))
        if type(got) is int:
            if got != -10:
                raise ValueError("the kernel refused the delay differential equation")
            # (more points where a derivative may jump than there was room for; f hasn't been called yet)
            breaks *= 4
            continue
        *parts, numbers = got
        if numbers[0] != PAUSED:
            return Solution(n, history, parts, numbers)
        room = max(room, sum(p.size for p in parts[:3]))


def dde23(nargout, args):
    import _matlab as _m
    import _matlab_ode as _o
    err = _m._err
    if len(args) < 4:
        raise err("Not enough input arguments.")
    if len(args) > 5:
        raise err("Too many input arguments.")

    def vector(v, what):
        if not _o._real_vector(v):
            raise err("dde23: %s." % what)
        v = np.array(_m._arr(v), dtype=float)
        if v.size and max(v.shape) != v.size:
            raise err("dde23: %s." % what)
        return v.reshape(-1)

    f = _m._fn_arg(args[0])
    lags = vector(args[1], "the delays must be a vector of positive numbers")
    if not np.all((lags > 0) & np.isfinite(lags)):
        raise err("dde23: the delays must be positive and finite.")
    tspan = vector(args[3], "tspan must be a vector of two real times, [t0 tf]")
    if tspan.size != 2:
        raise err("dde23: tspan must be a vector of two times, [t0 tf]; deval gives the solution at others.")
    t0, tf = tspan.tolist()
    if not np.isfinite(tf - t0):
        raise err("dde23: tspan must be finite.")
    if t0 >= tf:
        raise err("dde23: tspan must be increasing, t0 < tf.")
    if lags.size and lags.min() <= 100 * 2.0 ** -52 * max(abs(t0), abs(tf)):
        raise err("dde23: the delay %g is too short to tell t - delay from t at the times in tspan." % lags.min())
    opts = args[4] if len(args) == 5 and not _o._is_empty(args[4]) else None
    if opts is not None and (type(opts) is not _m.Struct or _m._numel(opts) != 1):
        raise err("dde23: options must be a structure made by ddeset.")
    given = _o.dde_options(opts)
    single = "single" in (_m.class_(args[2]), _m.class_(args[3]))

    # the history: a function, a constant, or a solution to go on from
    prior, initial, shown = None, given.get("InitialY"), args[2]
    if type(shown) is _m.Struct:
        data = shown.a[0].get("idata") if _m._numel(shown) == 1 else None
        prior = data.a[0].get("_steps") if type(data) is _m.Struct else None
        if not isinstance(prior, Solution):
            raise err("dde23: a history given as a solution must come from dde23 in Sagebrush.")
        single = single or _m.class_(args[2].a[0]["x"]) == "single"
        if single:
            # (sol.x(end) in single can lie beyond the solution's end)
            t0 = float(_o._within(np.array([t0]), prior.start, prior.end)[0])
        if not prior.start <= t0 <= prior.end:
            raise err("dde23: tspan must start in the interval of the solution given as the history.")
        shown, history, n = shown.a[0]["history"], prior.history, prior.n
    elif _m._iscallable(shown):
        fn, n = shown, None

        def history(t):
            v = _m._call(fn, [float(t)])
            if not _o._real_vector(v) or (n is not None and _m._numel(v) != n):
                raise err("dde23: the history function must return a real vector%s." % ("" if n is None else " of length %d" % n))
            return np.array(_m._arr(v), dtype=np.float64).reshape(-1)
        n = history(t0).size
    else:
        history = vector(shown, "the history must be a function, a real vector or a solution of dde23")
        n = history.size
    if n == 0:
        raise err("dde23: the history is empty.")

    def option(name):
        v = given.get(name)
        return None if v is None else float(_m._scalar(v))

    if initial is not None:
        initial = vector(initial, "InitialY must be a real vector")
        if initial.size != n:
            raise err("dde23: InitialY must have as many values as the history, %d." % n)
    if initial is not None:
        start = initial
    elif prior is not None:
        start = prior.at(np.array([t0]))[0][0]
    else:
        start = history(t0) if callable(history) else history
    if not np.all(np.isfinite(start)):
        raise err("dde23: the initial value must be finite.")
    rtol, atol = option("RelTol") or 1e-3, given.get("AbsTol")
    atol = np.full(1, 1e-6) if atol is None else vector(atol, "AbsTol must be a positive scalar or vector")
    two = given.get("NormControl") is not None and _m._text(given["NormControl"]).lower() == "on"
    if atol.size not in (1, 1 if two else n):
        raise err("dde23: AbsTol must be a scalar%s." % (" with NormControl" if two else " or have one value per solution component"))
    if np.any(np.isnan(atol)) or not np.isfinite(rtol):
        raise err("dde23: RelTol must be finite, and AbsTol must not be NaN.")
    # (Inf, no tolerance at all, as a number larger than any error, which the kernel takes)
    atol = np.minimum(atol, 1e200)
    jumps = vector(given.get("Jumps", np.zeros(0)), "Jumps must be a vector of times")
    if not np.all(np.isfinite(jumps)):
        raise err("dde23: Jumps must be finite.")

    def column(y):
        return _m._unmat(y.reshape((-1, 1)))

    def delayed(z):
        return _m._unmat(z.T.copy())

    def slope(t, y, z):
        r = _m._call(f, [float(t), column(y), delayed(z)])
        if not _m._isnumlike(r) or type(r) is _m.Char or _m._dims(r) != (n, 1):
            raise err("dde23: the DDE function must return a column vector of length %d." % n)
        v = np.array(_m._arr(r)).reshape(-1)
        if np.iscomplexobj(v):
            if np.any(v.imag != 0):
                raise err("dde23: complex values are not supported in Sagebrush.")
            v = v.real
        return v.astype(np.float64)

    events = None
    if given.get("Events") is not None:
        ev = _m._fn_arg(given["Events"])

        def three(t, y, z):
            r = [np.array(_m._arr(v), dtype=np.float64).reshape(-1) for v in _m._call(ev, [float(t), column(y), delayed(z)], 3)]
            if not r[0].size == r[1].size == r[2].size:
                raise err("dde23: the event function's value, isterminal and direction must have the same length.")
            return r

        def earlier(s):
            if prior is not None and s >= prior.start:
                return prior.at(np.array([s]))[0][0]
            return history(s) if callable(history) else history
        _, terminal, direction = three(t0, start, np.array([earlier(t0 - lag) for lag in lags]).reshape(-1, n))
        terminal, direction = (terminal != 0) * 1.0, np.sign(direction)

        def zeros(t, y, z):
            v, a, b = three(t, y, z)
            # (which zeros count is settled before the run, so that one that changes would be found wrongly)
            if not (np.array_equal((a != 0) * 1.0, terminal) and np.array_equal(np.sign(b), direction)):
                raise err("dde23: isterminal and direction of the event function must not change during a run in Sagebrush.")
            return v
        if terminal.size:
            events = zeros, terminal, direction

    out, on_step = given.get("OutputFcn"), None
    sel = np.arange(n)
    if given.get("OutputSel") is not None:
        sel = np.array(_m._arr(given["OutputSel"]), dtype=float).reshape(-1).astype(int) - 1
        if np.any(sel >= n):
            raise err("dde23: OutputSel must index the solution's components.")
    if out is not None:
        out = _m._fn_arg(out)
        _m._call(out, [_m._unmat(np.array([[t0, tf]])), column(start[sel]), _m.Char("init")], 0)

        def on_step(t, y):
            st = _m._call(out, [float(t), column(y[sel]), _o._empty()])
            return st is not _m.NOVAL and _m._isnumlike(st) and _m._numel(st) and _m._logical_val(st)

    s = solve(slope, lags, history, t0, tf, n, rtol, atol, two, option("MaxStep"), option("InitialStep"), initial, jumps, events,
              on_step, prior)
    if s.status in _UNFINISHED:
        _m.warning_("dde23: at t = %g %s; the solution so far is returned." % (s.end, _UNFINISHED[s.status]))
    if out is not None:
        _m._call(out, [_o._empty(), _o._empty(), _m.Char("done")], 0)
    if given.get("Stats") is not None and _m._text(given["Stats"]).lower() == "on":
        _m._write("%d successful steps\n%d failed attempts\n%d function evaluations\n" % (s.steps, s.failed, s.f_calls))

    def num(a):
        r = _m._unmat(np.ascontiguousarray(a))
        return _m._B["single"].f(1, r) if single else r

    x, y, yp = s.mesh()
    if nargout == 0 and out is None:
        _m._B["plot"].f(0, _m._unmat(x.reshape((-1, 1))), _m._unmat(y[:, sel]))
    if nargout == 0:
        return _m.NOVAL
    d = {"solver": _m.Char("dde23"), "history": shown, "x": num(x.reshape((1, -1))), "y": num(y.T), "yp": num(yp.T)}
    if events is not None or s.parts[2].size:
        te, ie, ye = s.events()
        d["xe"], d["ye"], d["ie"] = num(te.reshape((1, -1))), num(ye.T), num(ie.reshape((1, -1)) + 1.0)
    d["stats"] = _m._struct1({"nsteps": float(s.steps), "nfailed": float(s.failed), "nfevals": float(s.f_calls)})
    d["idata"] = _m._struct1({"_steps": s})
    return _m._struct1(d)


_UNFINISHED = {
    TOO_SMALL: "the step size fell below the spacing of the numbers there, so the tolerances cannot be met",
    NOT_FINITE: "the DDE function's value or the solution is not finite",
    EVENT_NAN: "the event function's value is NaN",
}
