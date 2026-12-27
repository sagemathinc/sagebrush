"""The core of ode23 and ode45, for lib/_matlab_ode.py: one stepping core, the two Runge-Kutta pairs as data.

Written from public sources, all of them read:
  [R]  SciPy 1.18, scipy/integrate/_ivp/rk.py and common.py, BSD-3-Clause
       (Copyright SciPy Developers): both tableaux (Bogacki-Shampine 3(2),
       Dormand-Prince 5(4)), their error weights, the fourth-order interpolant,
       the first step and the constants of the step control
  [SR] L. F. Shampine, M. W. Reichelt, The MATLAB ODE Suite, SIAM J. Sci.
       Comput. 18 (1997) 1-22: the choice of pairs, local extrapolation,
       cubic Hermite output for the (2,3) pair
  [O]  www.mathworks.com/help/matlab/ref/odeset.html
  [T]  www.mathworks.com/help/matlab/ref/ode45.html and ode23.html
  [V]  www.mathworks.com/help/matlab/ref/deval.html
  [E]  www.mathworks.com/help/matlab/math/ode-event-location.html
The papers of the two pairs (Bogacki and Shampine 1989; Dormand and Prince
1980) were not consulted: the coefficients are [R]'s.
"Own rule" marks what no source settles (design/matlab.md lists these rules).
"""
import math

import numpy as np


class Pair:
    """An embedded pair whose last stage is the next step's first (FSAL).

    a: the stages' rows, the last being the weights of the step taken (local
    extrapolation); e: weights of the error estimate, one more than the
    row; d: weights of the term that raises the cubic Hermite interpolant's order, None if it has none;
    guard: None, or two more rows for a pair whose estimate can vanish (_GUARD).
    """

    def __init__(self, a, e, d, refine, order, guard=None):
        self.a = [[float(w) for w in row] for row in a]
        self.c = [0.0] + [float(sum(row)) for row in a[:-1]] + [1.0]
        self.e, self.d, self.guard = e, d, guard
        self.refine = refine
        self.power = 1.0 / order         # error estimate ~ h^order
        c = sorted(self.c)
        self.ulps = 1.0 / min(q - p for p, q in zip(c, c[1:]) if q - p > 1e-10)


# Own derivation from the tableau.  On y' = L y, z = h L, the (2,3) pair's estimate
# is (z^3 + z^4)/48 times y: 0 at z = -1, and below the true error from z = -0.4 on.
# Two more combinations of the same stages are 0 whenever f is linear in t:
#   D: z^3/48 there, the estimate without the term that cancels it;
#   G: z^4/24, the leading term of the true error exp(z) - R(z), and above it for
#      -5 < z < 0.
# |estimate| < |D| in a component shows such a cancellation (there |1 + z| < 1);
# the step must then pass with G in its place too.
# The (4,5) pair's estimate has only the zeros z = 3.9 +- 2.05i and needs none.
_GUARD = ([1/36, -1/12, 1/18, 0], [1/12, 0, -1/3, 1/4])


PAIRS = {
    'ode23': Pair(                       # [R] class RK23; output: cubic Hermite [SR]
        [[1/2], [0, 3/4], [2/9, 1/3, 4/9]],
        [5/72, -1/12, -1/9, 1/8], None, 1, 3, _GUARD),
    'ode45': Pair(                       # [R] class RK45
        [[1/5], [3/40, 9/40], [44/45, -56/15, 32/9],
         [19372/6561, -25360/2187, 64448/6561, -212/729],
         [9017/3168, -355/33, 46732/5247, 49/176, -5103/18656],
         [35/384, 0, 500/1113, 125/192, -2187/6784, 11/84]],
        [-71/57600, 0, 71/16695, -71/1920, 17253/339200, -22/525, 1/40],
        # Last column of [R]'s RK45.P.  The order conditions to order 4 and least
        # mean square fifth-order terms give the same numbers.
        [-12715105075/11282082432, 0, 87487479700/32700410799,
         -10690763975/1880347072, 701980252875/199316789632,
         -1453857185/822651844, 69997945/29380423], 4, 5),
}

# Step control and constants of [R] rk.py: h * SAFETY * err^(-1/order),
# between MIN_FACTOR and MAX_FACTOR, and no growth right after a failure.
SAFETY, MIN_FACTOR, MAX_FACTOR = 0.9, 0.2, 10.0


# Own rule, for speed only: systems of up to _SMALL equations are computed with
# lists of plain numbers, larger ones with arrays.  The formulas are the same.
_SMALL = 8


class Step:
    """One accepted step and its continuous extension.

    y(t0 + s h) = Hermite cubic of (y0, h f0, y1, h f1) + s^2 (1-s)^2 h d.
    The fields are arrays, or lists for a small system.
    """
    __slots__ = ('t0', 't1', 'y0', 'y1', 'f0', 'f1', 'bump', 'floor')

    def __init__(self, t0, t1, y0, y1, f0, f1, bump, floor):
        self.t0, self.t1, self.y0, self.y1 = t0, t1, y0, y1
        self.f0, self.f1, self.bump, self.floor = f0, f1, bump, floor

    def __call__(self, t):
        return np.array(self.at(t))

    def at(self, t):
        """y at t, as a list for a small system."""
        if t == self.t1:
            return self.y1
        h = self.t1 - self.t0
        s = (t - self.t0) / h
        r = 1.0 - s
        # The same polynomial by the weights of dy, h f0, h f1 and h d.
        w = s * s * (3.0 - 2.0 * s)
        w0, w1, w2 = h * s * r * r, -h * s * s * r, (s * r) ** 2
        if type(self.y0) is list:
            if self.bump is None:
                y = [a + w * (b - a) + w0 * f + w1 * g for a, b, f, g in
                     zip(self.y0, self.y1, self.f0, self.f1)]
            else:
                y = [a + w * (b - a) + w0 * f + w1 * g + w2 * d for a, b, f, g, d in
                     zip(self.y0, self.y1, self.f0, self.f1, self.bump)]
            if self.floor is not None:
                for i in self.floor.tolist():
                    y[i] = max(y[i], 0.0)
            return y
        y = self.y0 + w * (self.y1 - self.y0) + w0 * self.f0 + w1 * self.f1
        if self.bump is not None:
            y = y + w2 * self.bump
        if self.floor is not None:       # own rule: also between the steps
            y[self.floor] = np.maximum(y[self.floor], 0.0)
        return y

    def slope(self, t):
        """dy/dt of the interpolant, deval's second output ([V]).

        With A = h f0 - dy, B = h f1 - dy, r = 1 - s the interpolant is
        y0 + s dy + s r^2 A - s^2 r B + s^2 r^2 h d, and d/ds of it is
        dy + r (1-3s) A - s (2-3s) B + 2 s r (r-s) h d; so h f0 at s = 0 and
        h f1 at s = 1.  Where NonNegative holds a component at 0, it is 0.
        """
        if t == self.t0:
            return np.array(self.f0)
        if t == self.t1:
            return np.array(self.f1)
        h = self.t1 - self.t0
        s = (t - self.t0) / h
        r = 1.0 - s
        dy = np.asarray(self.y1) - np.asarray(self.y0)
        v = (dy + r * (1 - 3 * s) * (h * np.asarray(self.f0) - dy)
             - s * (2 - 3 * s) * (h * np.asarray(self.f1) - dy))
        if self.bump is not None:
            v = v + 2 * s * r * (r - s) * np.asarray(self.bump)
        v = v / h
        if self.floor is not None:
            v[self.floor[self(t)[self.floor] <= 0]] = 0.0
        return v


class Solution:
    """What solve returns; y, ye have a row per time, as [T] documents."""
    t = y = te = ye = ie = None
    status = 'done'         # 'event', 'outputfcn', 'minstep', 'nonfinite'
    nsteps = nfailed = nfevals = 0
    reltol = None           # the relative tolerance used
    tstop = None            # where the integration ended
    hmin = None             # with 'minstep': the least step at which it failed
    steps = ()              # the accepted steps, for deval

    def interpolate(self, t):
        """The solution at one time inside the interval covered."""
        return self._step(t)(t)

    def slope(self, t):
        """dy/dt of the interpolant at one time inside the interval covered."""
        return self._step(t).slope(t)

    def _step(self, t):
        if not self.steps:
            raise ValueError('The solution has no steps.')
        way = 1 if self.steps[0].t1 > self.steps[0].t0 else -1
        if not way * self.steps[0].t0 <= way * t <= way * self.tstop:
            raise ValueError('The time is outside the interval of the solution.')
        ends = np.array([s.t1 for s in self.steps])
        return self.steps[int(np.searchsorted(way * ends, way * t))]


def _positive(v, name):
    a = np.asarray(v)
    if a.size != 1 or a.dtype.kind not in 'fiu' or not a.reshape(-1)[0] > 0:
        raise ValueError(f'{name} must be a positive real scalar.')
    return float(a.reshape(-1)[0])


def _norm2(v):
    m = np.abs(v).max(initial=0.0)       # scaled, so that squares stay finite
    return float(m * np.sqrt(((np.abs(v) / m) ** 2).sum())) if 0 < m < np.inf else float(m)


def _finite(v):
    if type(v) is list:
        for a in v:
            if a - a != 0:
                return False
        return True
    return bool(np.isfinite(v).all())


def _advance(y, h, row, k):
    """y + h sum(w k) over the stages, or h sum(w k) if y is None."""
    if type(k[0]) is not list:
        total = None
        for w, v in zip(row, k):
            if w:
                total = h * w * v if total is None else total + h * w * v
        return total if y is None else y + total
    pairs = [(h * w, v) for w, v in zip(row, k) if w]
    out = []
    for i in range(len(k[0])):
        a = 0.0
        for w, v in pairs:
            a += w * v[i]
        out.append(a if y is None else y[i] + a)
    return out


def _uncancelled(e, d, g):
    """The estimate e with g in each component where |e| < |d| (_GUARD); None if there is none."""
    if type(e) is not list:
        low = np.abs(e) < np.abs(d)
        return np.where(low, g, e) if low.any() else None
    try:
        low = [abs(p) < abs(q) for p, q in zip(e, d)]
    except OverflowError:                        # |z| of a complex number
        return g
    return [r if v else p for v, p, r in zip(low, e, g)] if True in low else None


def _spacing(t, single):
    """The distance from |t| to the next number of the class."""
    if single:                                   # frexp(0) has the exponent 0
        return 2.0 ** (max(math.frexp(t)[1], -125) - 24) if t else 2.0 ** -149
    return math.ulp(t)


def _find_event(value, s, i, t0, g0, t1, g1, spacing):
    """The time in the step where event i stops having the sign it starts with.

    g0 is not 0; g1 is 0 or has the other sign.  The search keeps a bracket whose
    left end has g0's sign and whose right end has not, so 0 counts as arrived:
    an event that becomes 0 and stays 0, or jumps to 0, is found where it does so.

    Regula falsi on the interpolant.  When the same end is kept twice, the value
    used for it is halved, which moves the next point towards that end, so that
    both ends close in.  Safeguard: a bisection whenever two steps have not
    quartered the bracket, which alone would end the search too.  At a right end
    with value 0 the point just before it is tried: for a simple zero the search
    ends there.  If that is 0 as well, the values right of the place sought say
    nothing about it, and only bisection follows.  Ends when the bracket is a few
    spacings of t wide and returns its later end.
    """
    a, wa, b, wb = t0, g0, t1, g1
    tol = 2 * spacing
    before = abs(b - a) * 8
    side, count, flat = 0, 0, False
    while abs(b - a) > tol:
        count += 1
        if flat or not (np.isfinite(wa) and np.isfinite(wb)):
            m = a + (b - a) / 2
        else:
            m = a + (b - a) * (wa / (wa - wb))
        if count % 3 == 0:
            if abs(b - a) > before / 4:
                m = a + (b - a) / 2
            before = abs(b - a)
        # Keep half a tolerance from the ends, so that the bracket closes.
        if abs(m - a) < tol / 2:
            m = a + np.sign(b - a) * tol / 2
        if abs(b - m) < tol / 2:
            m = b - np.sign(b - a) * tol / 2
        if m == a or m == b:
            break
        gm = value(m, s(m))[0][i]
        if np.isnan(gm):
            raise ValueError('An event function is NaN.')
        if gm != 0 and (gm > 0) == (g0 > 0):
            a, wa = m, gm
            wb = wb / 2 if side == 1 else wb
            side = 1
        else:
            flat = flat or (gm == 0 and wb == 0)
            b, wb = m, gm
            wa = wa / 2 if side == -1 else wa
            side = -1
    return b


def solve(name, f, tspan, y0, reltol=1e-3, abstol=1e-6, normcontrol=False,
          initialstep=None, maxstep=None, refine=None, nonnegative=(),
          events=None, outputfcn=None, outputsel=None, minstep=None):
    """Integrate y' = f(t, y) with 'ode23' or 'ode45'; returns a Solution.

    f gets a scalar and a 1-D array.  Options are [O]'s, None or empty for the
    default.  events(t, y) returns value, isterminal, direction ([E]);
    outputfcn(t, y, flag) gets flag 'init', '' or 'done' ([O]; y with a column
    per time) and stops the integration by returning true.

    minstep ([O] MinStep) bounds every step from below, up to the rounding of t;
    only the last step, to the end of tspan, may be shorter.  Points of tspan in
    between and events are interpolated and shorten no step.  Own rule, as [O]
    is silent: if the tolerances are not met at that length, the step is not
    taken and the integration ends with status 'minstep' at the last good point,
    just as at the least step which the rounding of t allows.
    """
    pair = PAIRS[name]
    ts, y = np.asarray(tspan), np.asarray(y0)
    for v, what in ((ts, 'tspan'), (y, 'y0')):
        if v.dtype.kind not in 'fciu' or v.size == 0:
            raise ValueError(f'{what} must be a nonempty numeric vector.')
    single = ts.dtype == np.float32 or y.dtype in (np.float32, np.complex64)
    if ts.dtype.kind == 'c':
        raise ValueError('tspan must be real.')
    ts = ts.astype(float).reshape(-1)
    y = y.astype(complex if y.dtype.kind == 'c' else float).reshape(-1)
    if ts.size < 2 or not np.isfinite(ts).all() or not (
            (np.diff(ts) > 0).all() or (np.diff(ts) < 0).all()):
        raise ValueError('tspan must have at least two finite elements, all '
                         'increasing or all decreasing.')
    n, t, tf = y.size, float(ts[0]), float(ts[-1])
    small = n <= _SMALL
    way = 1.0 if tf > t else -1.0
    span = abs(tf - t)

    def default(v, d):
        return d if v is None or np.size(v) == 0 else v

    rtol = _positive(default(reltol, 1e-3), 'RelTol')
    atol = np.asarray(default(abstol, 1e-6))
    if atol.dtype.kind not in 'fiu' or atol.size not in (1, n) or not (atol > 0).all():
        raise ValueError('AbsTol must be a positive scalar or a positive vector '
                         'with an element for each component of y0.')
    atol = atol.astype(float).reshape(-1)
    if normcontrol and atol.size > 1:
        raise ValueError('AbsTol must be a scalar when NormControl is on.')
    hmax = _positive(default(maxstep, 0.1 * span), 'MaxStep')
    least = default(minstep, None)
    least = 0.0 if least is None else _positive(least, 'MinStep')
    if least >= hmax:                            # [O]
        raise ValueError('MinStep must be less than MaxStep (a tenth of the '
                         'interval by default).')
    hmax = min(span, hmax)
    first = default(initialstep, None)
    if first is not None:
        first = _positive(first, 'InitialStep')
    refine = default(refine, pair.refine)
    if np.size(refine) != 1 or refine != int(refine) or refine < 1:
        raise ValueError('Refine must be a positive integer.')
    refine = int(refine)
    nonneg = np.asarray(default(nonnegative, ()), float).reshape(-1)
    if ((nonneg < 1) | (nonneg > n) | (nonneg != np.floor(nonneg))).any():
        raise ValueError('NonNegative must hold indices of components of y0.')
    nonneg = np.unique(nonneg).astype(int) - 1 if nonneg.size else None
    if nonneg is not None and (y.dtype.kind == 'c' or (y[nonneg] < 0).any()):
        raise ValueError('NonNegative needs real initial values that are not '
                         'negative.')
    sel = None
    if outputsel is not None and np.size(outputsel):
        sel = np.asarray(outputsel, float).reshape(-1)
        if ((sel < 1) | (sel > n) | (sel != np.floor(sel))).any():
            raise ValueError('OutputSel must hold indices of components of y0.')
        sel = sel.astype(int) - 1

    sol = Solution()

    def out(v):
        v = np.asarray(v)
        if single:
            with np.errstate(over='ignore'):
                v = v.astype(np.complex64 if v.dtype.kind == 'c' else np.float32)
        return v

    if small:
        y = y.tolist()
    bounds = atol.tolist() * (n if atol.size == 1 else 1)

    def rhs(t, y):
        nonlocal single
        if single:
            v = f(np.float32(t), np.array(out(y)))
        else:
            v = f(np.float64(t), np.array(y))
        if type(v) is not np.ndarray:
            v = np.asarray(v)
        sol.nfevals += 1
        if v.size != n:
            raise ValueError(f'The function returned {v.size} values, but y0 '
                             f'has {n}.')
        if v.dtype != np.float64:
            if v.dtype.kind not in 'fcbiu':
                raise ValueError('The function must return numbers.')
            single = single or v.dtype in (np.float32, np.complex64)
            v = v.astype(complex if v.dtype.kind == 'c' else float)
        if v.ndim != 1:
            v = v.reshape(-1)
        if nonneg is not None:
            if v.dtype.kind == 'c':
                raise ValueError('NonNegative needs a real function.')
            # Own rule: a solution that stays >= 0 cannot fall from 0 in
            # the direction of integration, so this
            # changes f only where the solution never is.
            low = nonneg[np.asarray(y)[nonneg] <= 0]
            v = v.copy()
            v[low] = way * np.maximum(way * v[low], 0.0)
        return v.tolist() if small else v

    def ratio(e, y0, y1):
        """The error over what [O] allows; y is the larger of the step's ends."""
        if normcontrol:
            return _norm2(np.asarray(e)) / max(rtol * max(_norm2(np.asarray(y0)),
                                                          _norm2(np.asarray(y1))), bounds[0])
        if small:
            worst = 0.0
            try:
                for d, a, b, most in zip(e, y0, y1, bounds):
                    d, a, b = abs(d), abs(a), abs(b)
                    d /= max(rtol * (a if a > b else b), most)
                    if d != d:
                        return math.inf
                    if d > worst:
                        worst = d
            except OverflowError:                # |z| of a complex number
                return math.inf
            return worst
        return float((np.abs(e) / np.maximum(
            rtol * np.maximum(np.abs(y0), np.abs(y1)), atol)).max())

    def event_values(t, y):
        r = events(out(np.float64(t))[()], np.array(out(y)))
        v = np.asarray(r[0])
        if v.dtype.kind not in 'fbiu':
            raise ValueError('The event function must return real values.')
        v = v.astype(float).reshape(-1)
        stop = np.asarray(r[1]).reshape(-1) != 0
        d = np.asarray(r[2], float).reshape(-1)
        if d.size == 0:                          # [E]: [] is 0 for all
            d = np.zeros(v.size)
        if stop.size != v.size or d.size != v.size:
            raise ValueError('value, isterminal and direction must have the '
                             'same number of elements.')
        return v, stop, d

    tout, yout, te, ye, ie, steps = [t], [y], [], [], [], []

    def emit(points, values):
        """Append output; true if the output function asks to stop."""
        tout.extend(points)
        yout.extend(values)
        if outputfcn is None or not points:
            return False
        cols = np.array(values).T
        return bool(np.any(outputfcn(out(points), out(cols if sel is None else cols[sel]), '')))

    k0 = rhs(t, y)
    # Own rule: below 100 eps the rounding of the stages decides, not the
    # method; quadgk's page and Shampine's 2008 paper set the same floor for quadrature.
    rtol = sol.reltol = max(rtol, 100 * float(np.finfo(np.float32 if single else float).eps))
    if outputfcn is not None:
        outputfcn(out([t, tf]), out(y if sel is None else np.asarray(y)[sel]), 'init')
    if events is not None:
        g0, _, _ = event_values(t, y)
        if np.isnan(g0).any():
            raise ValueError('An event function is NaN.')

    if not (_finite(k0) and _finite(y)):
        sol.status = 'nonfinite'
        h = 0.0
    elif first is not None:
        h = min(first, hmax)
    else:
        # [R] common.py, select_initial_step: a step of explicit Euler shows the
        # size of the second derivative.
        with np.errstate(all='ignore'):
            d0, d1 = ratio(y, y, y), ratio(k0, y, y)
            h0 = min(1e-6 if d0 < 1e-5 or d1 < 1e-5 else 0.01 * d0 / d1, hmax)
            h0 = max(h0, min(pair.ulps * _spacing(t, single), hmax))
            y1 = _advance(y, way * h0, (1.0,), [k0])
        k1 = rhs(t + way * h0, y1)
        with np.errstate(all='ignore'):
            d2 = ratio(_advance(None, 1.0, (1.0, -1.0), [k1, k0]), y, y) / h0
            big = max(d1, d2)
            if not np.isfinite(big):
                h = h0
            elif big <= 1e-15:
                h = max(1e-6, h0 * 1e-3)
            else:
                h = (0.01 / big) ** pair.power
            h = min(100 * h0, h, hmax)

    ask = 1                                      # next element of tspan wanted
    running = sol.status == 'done'
    while running:
        failed = False
        while True:
            left = abs(tf - t)
            hmin = max(least, pair.ulps * _spacing(max(abs(t), min(abs(t) + h, abs(tf))), single))
            h = min(max(h, hmin), hmax)
            # Own rule: no sliver at the end but two equal steps, unless they
            # would be shorter than allowed.
            if left <= h * (1 + 1e-6) or left <= hmin:
                h, tnew = left, tf
            else:
                if left < 2 * h and left / 2 >= hmin:
                    h = left / 2
                tnew = t + way * h
            hs = tnew - t
            if hs == 0:                  # MaxStep below the spacing of t
                sol.status, sol.hmin, running = 'minstep', hmin, False
                break
            k = [k0]
            for row, c in zip(pair.a, pair.c[1:]):
                if small:
                    ynew = _advance(y, hs, row, k)
                else:
                    with np.errstate(all='ignore'):
                        ynew = _advance(y, hs, row, k)
                if not _finite(ynew):
                    break
                k.append(rhs(tnew if c == 1 else t + c * hs, ynew))
            err = np.inf
            if len(k) == len(pair.c):
                if small:
                    est = _advance(None, hs, pair.e, k)
                    err = ratio(est, y, ynew)
                else:
                    with np.errstate(all='ignore'):
                        est = _advance(None, hs, pair.e, k)
                        err = ratio(est, y, ynew)
                if nonneg is not None:
                    # The solution is >= 0, so what is below 0 is error.
                    below = np.zeros(n)
                    below[nonneg] = np.maximum(-np.asarray(ynew)[nonneg], 0.0)
                    err = max(err, ratio(below.tolist() if small else below, y, ynew))
                if pair.guard and err <= 1:
                    # The estimate may be small by cancellation only.
                    with np.errstate(all='ignore'):
                        parts = _uncancelled(est, *[_advance(None, hs, w, k) for w in pair.guard])
                        if parts is not None:
                            err = max(err, ratio(parts, y, ynew))
                if not (_finite(k[-1]) and err - err == 0):
                    err = np.inf
            if err <= 1:
                break
            sol.nfailed += 1
            failed = True
            if h <= hmin:                # h, not hs: t + h was rounded
                sol.status, sol.hmin, running = 'minstep', hmin, False
                break
            h = abs(hs) * max(MIN_FACTOR, SAFETY * err ** -pair.power)
        if not running:
            break

        sol.nsteps += 1
        k1 = k[-1]
        if nonneg is not None and (np.asarray(ynew)[nonneg] < 0).any():
            ynew = np.array(ynew)
            ynew[nonneg] = np.maximum(ynew[nonneg], 0.0)
            if small:
                ynew = ynew.tolist()
            k1 = rhs(tnew, ynew)
        bump = None if pair.d is None else _advance(None, hs, pair.d, k)
        step = Step(t, tnew, y, ynew, k0, k1, bump, nonneg)

        tend, yend, stopped = tnew, ynew, False
        if events is not None:
            g1, stop, direction = event_values(tnew, ynew)
            if g1.size != g0.size or np.isnan(g1).any():
                raise ValueError('An event function must keep its number of '
                                 'values and not be NaN.')
            found = []
            for i in np.flatnonzero((g0 != 0) & (np.sign(g0) != np.sign(g1))
                                    & ((direction == 0) | (direction * (g1 - g0) > 0))):
                at = _find_event(
                    event_values, step, i, t, g0[i], tnew, g1[i],
                    max(_spacing(t, single), _spacing(tnew, single)))
                found.append((way * at, int(i), at))
            found.sort()
            terminal = [e for e in found if stop[e[1]]]
            if terminal and sol.nsteps == 1:
                # [E]: in the first step a terminal event does not stop, and of
                # several only the first is registered.
                found = [e for e in found if not stop[e[1]] or e is terminal[0]]
            elif terminal:
                tend, stopped = terminal[0][2], True
                found = [e for e in found if e[0] <= way * tend]
                yend = step.at(tend)
            for _, i, at in found:
                te.append(at)
                ye.append(yend if at == tend else step.at(at))
                ie.append(i + 1)
            g0 = g1
        steps.append(step)

        if ts.size == 2:                         # [T], [O]: every step, refined
            points = [t + (tend - t) * j / refine for j in range(1, refine)] + [tend]
        else:                                    # [T]: only tspan's points
            points = []
            while ask < ts.size and way * ts[ask] <= way * tend:
                points.append(float(ts[ask]))
                ask += 1
        halt = emit(points, [yend if p == tend else step.at(p) for p in points])
        t, y, k0 = tend, yend, k1
        if stopped:
            sol.status = 'event'
            break
        if halt:
            sol.status = 'outputfcn'
            break
        if t == tf:
            break
        grow = MAX_FACTOR if err == 0 else min(MAX_FACTOR, max(MIN_FACTOR, SAFETY * err ** -pair.power))
        h = abs(hs) * (min(1.0, grow) if failed else grow)

    if outputfcn is not None:
        outputfcn(out(np.zeros(0)), out(np.zeros((0, 0))), 'done')
    sol.t, sol.y = out(np.array(tout)), out(np.array(yout))
    sol.te = out(np.array(te, float))
    sol.ye = out(np.array(ye) if ye else np.zeros((0, n)))
    sol.ie = np.array(ie, int)
    sol.tstop, sol.steps = float(t), steps
    return sol
