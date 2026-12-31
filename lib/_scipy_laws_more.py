# The densities, moments, draws and fits here follow SciPy 1.18.1, scipy/stats/_continuous_distns.py (BSD 3-Clause; Copyright (c)
# 2001-2002 Enthought, Inc. 2003, SciPy Developers; see NOTICE.md), and the draws of RandomState.wald, vonmises, beta and
# noncentral_f NumPy's legacy-distributions.c (BSD 3-Clause; Copyright (c) 2005-2025, NumPy Developers; see NOTICE.md), so that a
# seed gives their numbers.  The distribution functions and quantiles are written here: a law's tail is an integral or a
# sum of positive terms, taken from the side where it is small, so it keeps its digits there.
"""24 more continuous laws of scipy.stats, loaded when one of them is first asked for"""
import math as _math
import numpy as np
import scipy.special as _sc
from scipy.stats import rv_continuous, gamma, chi2, norm

_LOG_2PI = _math.log(2 * _math.pi)
_SQRT_2PI = _math.sqrt(2 * _math.pi)
_LOG_HALF = -_math.log(2)


# ------------------------------------------------------------------ functions that keep their digits

def _where(cond, args, f, g):
    cond, *args = np.broadcast_arrays(cond, *args)
    out = np.empty(cond.shape)
    if np.any(cond):
        out[cond] = f(*[a[cond] for a in args])
    if not np.all(cond):
        out[~cond] = g(*[a[~cond] for a in args])
    return out


def _log1mexp(u):
    # log(1 - e^u), u <= 0
    return np.where(u > _LOG_HALF, np.log(-np.expm1(u)), np.log1p(-np.exp(u)))


def _softplus(u):
    # log(1 + e^u)
    return np.logaddexp(0., u)


def _log1pmx(e):
    # log(1 + e) - e, by the series of log((1 + r)/(1 - r)), r = e/(2 + e), where that difference would cancel
    near = np.abs(e) < 0.5
    e0 = np.where(near, e, 0.)
    r = e0 / (2 + e0)
    y = r * r
    s = 0.
    for k in range(17, -1, -1):
        s = s * y + 1 / (2 * k + 3)
    return np.where(near, r * (2 * y * s - e0), np.log1p(e) - e)


def _bend(t):
    # t + e^-t - 1, by its power series near 0
    near = np.abs(t) < 0.5
    v = np.where(near, t, 0.)
    s = 0.
    for k in range(17, 1, -1):
        s = 1 / _math.factorial(k) - v * s
    return np.where(near, v * v * s, t + np.expm1(-t))


def _stirling(a):
    # log Gamma(a) - ((a - 1/2) log a - a + log(2 pi)/2), DLMF 5.11.1
    big = np.maximum(a, 10.)
    v = 1 / (big * big)
    far = (1/12 - v*(1/360 - v*(1/1260 - v*(1/1680 - v*(1/1188 - v*(691/360360 - v/156)))))) / big
    low = np.minimum(a, 10.)
    return np.where(a >= 10, far, _sc.gammaln(low) - ((low - 0.5) * np.log(low) - low + _LOG_2PI / 2))


def _log_mills(z):
    # log of Mills's ratio (1 - Phi(z))/phi(z); from 4 up by Laplace's continued fraction, DLMF 7.9.1
    big = np.maximum(z, 4.)
    c = big
    for k in range(40, 0, -1):
        c = big + k / c
    low = np.minimum(z, 4.)
    return np.where(z > 4, -np.log(c), np.log(_sc.ndtr(-low)) + low * low / 2 + _LOG_2PI / 2)


def _log_phi(z):
    return -z * z / 2 - _LOG_2PI / 2


def _log_ndtr(z):
    low = np.maximum(z, -4.)
    near = np.where(low > 0, np.log1p(-_sc.ndtr(-low)), np.log(_sc.ndtr(low)))
    return np.where(z < -4, _log_phi(z) + _log_mills(np.maximum(-z, 4.)), near)


# ------------------------------------------------------------------ integrals of e^f

def _rule(first, step=1 / 12):
    # points e^v, v = pi/2 sinh t, t = first, first + step .., of the double exponential rule and the logs of its weights
    t = np.arange(-52, 73) * step + first
    v = np.pi / 2 * np.sinh(t)
    return np.exp(v), np.log(np.pi / 24 * np.cosh(t)) + v


# (each rule lies between the points of those before it, for a step half as long)
_RULES = [_rule(0.)]


def _between_points(level):
    if len(_RULES) <= level:
        n = 2 ** (level - 1)
        parts = [_rule((2 * i + 1) / (24 * n)) for i in range(n)]
        _RULES.append(tuple(np.concatenate(c) for c in zip(*parts)))
    return _RULES[level]


def _refined(terms):
    # log of the sums of e^terms(points, log weights) along the rows, with the step halved until halving it changes the
    # sum by less than 2e-8: the error is about squared each time
    a = terms(*_RULES[0])
    total, before = _log_sum(a), _log_sum(a[:, ::2]) + np.log(2)
    level = 1
    while level < 7 and np.any(np.abs(total - before) > 2e-8 + 1e-13 * np.abs(total)):
        n = 2 ** (level - 1)
        new = _log_sum(terms(*_between_points(level))) - np.log(n)
        total, before = np.logaddexp(total, new) - np.log(2), total
        level += 1
    return total


_GRID = np.linspace(-1., 1., 41)


def _log_sum(a):
    m = np.max(a, axis=1)
    m = np.where(m > -np.inf, m, 0.)
    return m + np.log(np.sum(np.exp(a - m[:, None]), axis=1))


def _clean(f, y):
    v = np.broadcast_to(f(y), y.shape)
    return np.where(v == v, v, -np.inf)


def _peak(f, c, w, n):
    # where f, which rises and then falls, is largest: grids in t, y = c + w sinh t, each inside the one before
    t, span = np.zeros((n, 1)), 700.
    for _ in range(8):
        ts = np.clip(t + span * _GRID, -700, 700)
        i = np.argmax(_clean(f, c + w * np.sinh(ts)), axis=1)
        t = np.take_along_axis(ts, i[:, None], axis=1)
        span /= 18
    return c + w * np.sinh(t)


def _drop(f, y, side):
    # about how far from y, to that side, f has fallen by 1
    top = _clean(f, y) - 1
    e, span = np.zeros(y.shape), 700.
    for _ in range(4):
        es = np.clip(e + span * _GRID, -740, 700)
        inside = _clean(f, y + side * np.exp(es)) > top
        i = np.maximum(np.sum(np.cumprod(inside, axis=1), axis=1) - 1, 0)
        e = np.take_along_axis(es, i[:, None], axis=1)
        span /= 18
    return np.exp(e)


def _ray(f, y, side):
    # log of the integral of e^f from y to infinity, on that side, where f falls
    s = _drop(f, y, side)
    return _refined(lambda e, w: _clean(f, y + side * (s * e)) + w + np.log(s))


def _between(f, y, side, length):
    # log of the integral of e^f over that length from the peak y
    s = np.minimum(_drop(f, y, side), length)

    def terms(e, w):
        q = e * (s / length)
        g = _clean(f, y + side * (length * (q / (1 + q)))) + w + np.log(s) - 2 * np.log1p(q)
        return np.where(g == g, g, -np.inf)
    with np.errstate(divide="ignore", invalid="ignore"):
        return np.where(length[:, 0] > 0, _refined(terms), -np.inf)


def _whole(f, c, w, n):
    # log of the integral of e^f over the line
    m = _peak(f, c, w, n)
    return np.logaddexp(_ray(f, m, 1), _ray(f, m, -1))


def _mean_of(f, g, c, w):
    # the integral of g e^f over the line, for one set of parameters, with the step halved as in _refined
    m = _peak(f, c, w, 1)
    ends = [(side, _drop(f, m, side)) for side in (-1, 1)]

    def part(e, w):
        out = size = 0.
        for side, s in ends:
            y = m + side * (s * e)
            p = np.exp(_clean(f, y) + w + np.log(s))
            v = np.where(p > 0, p * np.where(p > 0, g(y), 0.), 0.)
            out, size = out + np.sum(v), size + np.sum(np.abs(v))
        return out, size
    total, size = part(*_RULES[0])
    level = 1
    while level < 7:
        n = 2 ** (level - 1)
        new = (total + part(*_between_points(level))[0] / n) / 2
        done = not abs(new - total) > 2e-8 * size
        total = new
        level += 1
        if done:
            break
    return total


def _columns(args):
    # the parameters as columns, one row where they are the same everywhere
    if all(np.all(a == a[:1]) for a in args):
        args = [a[:1] for a in args]
    return [a[:, None] for a in args]


def _by_blocks(f, x, args, block=2000):
    x, *args = np.broadcast_arrays(np.asarray(x, dtype=float), *args)
    shape = x.shape
    x, args = x.ravel(), [np.asarray(a, dtype=float).ravel() for a in args]
    if not x.size:
        return x.reshape(shape)
    with np.errstate(all="ignore"):
        out = [f(x[i:i + block], [a[i:i + block] for a in args]) for i in range(0, len(x), block)]
    return np.concatenate(out).reshape(shape)


def _two_sided(direct, x, upper, want_upper):
    # log of the tail that is wanted, from direct(rows, up), the log of a tail as an integral: the one on x's own side of the
    # middle, or its complement, unless that would be too small to keep its digits
    out = np.empty(x.shape)
    for up in (False, True):
        rows = np.flatnonzero(upper == up)
        if not len(rows):
            continue
        t = np.minimum(direct(rows, up), 0.)
        if up != want_upper:
            full = t > -0.1
            t = np.where(full, 0., _log1mexp(t))
            if np.any(full):
                t[full] = np.minimum(direct(rows[full], want_upper), 0.)
        out[rows] = t
    return out


def _solve(tail, logq, up, c, w):
    # y = c + w sinh t with tail(y)[0] = logq, tail(y) = (log of the tail, log of the density): Newton's steps on
    # log(-log tail), which is nearly a straight line in t both for normal and for power tails, inside a bracket.  A step that
    # leaves the bracket, or comes after one that didn't halve the distance from the goal, is a bisection.
    n = len(logq)
    lo, hi, t = np.full(n, -700.), np.full(n, 700.), np.zeros(n)
    goal = np.log(-logq)
    done, blind_lo, blind_hi = np.zeros((3, n), dtype=bool)
    last = np.full(n, np.inf)
    for _ in range(400):
        y = c + w * np.sinh(t)
        lt, ld = tail(y)
        h = np.log(-lt)
        off = np.abs(h - goal)
        # (where the tail has no value, too far out, the quantile is nearer to the middle)
        blind = h != h
        above = np.where(blind, t > 0, (h > goal) if up else (h < goal))
        hi, lo = np.where(above, t, hi), np.where(above, lo, t)
        blind_hi, blind_lo = np.where(above, blind, blind_hi), np.where(above, blind_lo, blind)
        slope = np.exp(ld - lt) * w * np.cosh(t) / -lt * (1 if up else -1)
        new = t - (h - goal) / slope
        # (as near as the rounding of the tail lets it come)
        same = off <= 2e-15 * np.maximum(np.abs(goal), 1)
        # (far out the slope is rounding: a step too small for how far off the value is isn't one)
        near = off < 1e-3
        ok = (new >= lo) & (new <= hi) & (near | (np.abs(new - t) > 1e-6)) & (off <= last / 2)
        # (one that is found stays: a further step, all rounding, could leave its bracket)
        new = np.where(same | done, t, np.where(ok, new, (lo + hi) / 2))
        last = np.where(ok, off, np.inf)
        step = np.abs(new - t)
        t = new
        shut = hi - lo <= 1e-15 * np.maximum(np.abs(t), 1e-3)
        done |= (step <= 1e-9 * np.maximum(np.abs(t), 1e-3) * ((ok & near) | same)) | shut
        if np.all(done):
            break
    # (a bracket that closed where the tail has no value holds no quantile)
    lost = ~done | (shut & (blind_lo | blind_hi))
    if np.any(lost):
        import warnings
        warnings.warn("a quantile was not found: nan is returned for it", RuntimeWarning, stacklevel=2)
    # (at the ends of the range of floats the quantile itself is beyond them)
    return np.where(np.abs(t) > 699.9, np.sign(t) * np.inf, np.where(lost, np.nan, c + w * np.sinh(t)))


class _Tails(rv_continuous):
    # a law whose tails are computed as logs
    def _pdf(self, x, *args):
        return np.exp(self._logpdf(x, *args))

    def _cdf(self, x, *args):
        return np.exp(self._logcdf(x, *args))

    def _sf(self, x, *args):
        return np.exp(self._logsf(x, *args))

    def _logcdf(self, x, *args):
        return _by_blocks(lambda x, a: self._log_tail(x, a, False), x, args)

    def _logsf(self, x, *args):
        return _by_blocks(lambda x, a: self._log_tail(x, a, True), x, args)

    def _ppf(self, q, *args):
        return self._quantiles(q, args, False)

    def _isf(self, q, *args):
        return self._quantiles(q, args, True)

    def _quantiles(self, q, args, up):
        def f(q, args):
            out = np.empty(q.shape)
            for far in (False, True):
                rows = np.flatnonzero((q > 0.5) == far)
                if len(rows):
                    # (from the smaller tail)
                    lq = np.log1p(-q[rows]) if far else np.log(q[rows])
                    out[rows] = self._from_tail(lq, [a[rows] for a in args], up != far)
            return out
        return _by_blocks(f, q, args)

    def _from_tail(self, logq, args, up):
        c, w = self._middle(*args)
        y = _solve(lambda y: self._tail_and_density(y, args, up), logq, up, c, w)
        return self._from_line(y, *args)

    # x as a function of a variable y on the whole line, in which the density is smooth and has one peak
    def _from_line(self, y, *args):
        return y

    def _to_line(self, x, *args):
        return x

    def _middle(self, *args):
        return 0., 1.


class _Smooth(_Tails):
    # a law given by the log of its density in y, _line(y, *args): the tails are its integrals
    def _line(self, y, *args):
        return self._logpdf(y, *args)

    def _log_tail(self, x, args, up):
        return self._line_tail(self._to_line(x, *args), args, up)

    def _line_tail(self, y, args, up):
        cols = _columns(args)
        c, w = self._middle(*cols)
        m = _peak(lambda t: self._line(t, *cols), c, w, len(cols[0]) if cols else 1)[:, 0]
        m = np.broadcast_to(m, y.shape)
        single = not cols or len(cols[0]) == 1

        def direct(rows, up):
            p = cols if single else [a[rows] for a in cols]
            f = lambda t: self._line(t, *p)
            side = 1 if up else -1
            yr, mr = y[rows], m[rows]
            past = side * (yr - mr) >= 0
            t = _ray(f, np.where(past, yr, mr)[:, None], side)
            if not np.all(past):
                t = np.logaddexp(t, _between(f, mr[:, None], -side, np.where(past, 0., np.abs(yr - mr))[:, None]))
            return t
        return _two_sided(direct, y, y > m, up)

    def _tail_and_density(self, y, args, up):
        return self._line_tail(y, args, up), self._line(y, *args)

    def _integral(self, g, *args):
        # the mean of g(x)
        args = [np.full((1, 1), float(a)) for a in args]
        with np.errstate(all="ignore"):
            return float(_mean_of(lambda y: self._line(y, *args), lambda y: g(self._from_line(y, *args)), *self._middle(*args)))

    def _munp(self, n, *args):
        # (for the laws whose tails are light; the others have their own)
        return _each(lambda *a: self._integral(lambda x: x ** int(n), *a) if n else 1., *args)

    def _entropy(self, *args):
        cols = [np.full((1, 1), float(a)) for a in args]
        with np.errstate(all="ignore"):
            f = lambda y: self._line(y, *cols)
            return -float(_mean_of(f, lambda y: f(y) - self._log_step(y, *cols), *self._middle(*cols)))

    def _log_step(self, y, *args):
        # log dx/dy
        return 0.


def _each(f, *args):
    # f of each set of parameters: an array of rows, or of numbers
    args = np.broadcast_arrays(*[np.asarray(a, dtype=float) for a in args])
    rows = [f(*[float(v) for v in p]) for p in zip(*[a.ravel() for a in args])]
    if rows and isinstance(rows[0], tuple):
        return tuple(np.array(c, dtype=float).reshape(args[0].shape) for c in zip(*rows))
    return np.array(rows, dtype=float).reshape(args[0].shape)


def _central(m, m2, m3, m4):
    # (mean, variance, skewness, excess kurtosis) from the mean and the central moments
    return m, m2, m3 / m2 ** 1.5, m4 / m2 ** 2 - 3


# ------------------------------------------------------------------ draws

def _shape_of(size):
    return () if size is None else size if isinstance(size, tuple) else (size,)


def _one_by_one(draw, size, args, random_state):
    shape = _shape_of(size)
    out = np.empty(shape)
    cols = [np.broadcast_to(np.asarray(a, dtype=float), shape).ravel() for a in args]
    for i in range(out.size):
        out.flat[i] = draw(random_state, *[float(c[i]) for c in cols])
    return out


def _draw_wald(rs, mean):
    # (Michael, Schucany and Haas's method, the scale 1)
    half = mean / 2
    y = rs.standard_normal()
    y = mean * y * y
    x = mean + half * (y - _math.sqrt(4 * y + y * y))
    return x if rs.random() <= mean / (mean + x) else mean * mean / x


def _draw_beta(rs, a, b):
    if a <= 1 and b <= 1:
        while True:
            u, v = rs.random(), rs.random()
            x, y = u ** (1 / a), v ** (1 / b)
            if x + y <= 1 and u + v > 0:
                break
        if x + y > 0:
            return x / (x + y)
        x, y = _math.log(u) / a, _math.log(v) / b
        top = max(x, y)
        x, y = x - top, y - top
        return _math.exp(x - _math.log(_math.exp(x) + _math.exp(y)))
    x = rs.standard_gamma(a)
    return x / (x + rs.standard_gamma(b))


def _draw_ncf(rs, dfn, dfd, nc):
    if nc == 0:
        top = 2 * rs.standard_gamma(dfn / 2)
    elif dfn > 1:
        top = 2 * rs.standard_gamma((dfn - 1) / 2)
        top += (rs.standard_normal() + _math.sqrt(nc)) ** 2
    else:
        top = 2 * rs.standard_gamma((dfn + 2 * rs.poisson(nc / 2)) / 2)
    return top * dfd / (2 * rs.standard_gamma(dfd / 2) * dfn)


def _draw_vonmises(rs, kappa):
    # (Best and Fisher's method)
    if kappa < 1e-8:
        return _math.pi * (2 * rs.random() - 1)
    if kappa < 1e-5:
        s = 1 / kappa + kappa
    else:
        r = 1 + _math.sqrt(1 + 4 * kappa * kappa)
        rho = (r - _math.sqrt(2 * r)) / (2 * kappa)
        s = (1 + rho * rho) / (2 * rho)
    while True:
        z = _math.cos(_math.pi * rs.random())
        w = (1 + s * z) / (s + z)
        y = kappa * (s - w)
        v = rs.random()
        if y * (2 - y) - v >= 0 or _math.log(y / v) + 1 - y >= 0:
            break
    x = _math.acos(w)
    return -x if rs.random() < 0.5 else x


# ------------------------------------------------------------------ on (0, 1): x = 1/(1 + e^-y)

def _logit(x):
    return np.log(x) - np.log1p(-x)


def _logs01(y):
    # log x and log(1 - x)
    return -_softplus(-y), -_softplus(y)


class _Unit(_Smooth):
    def _from_line(self, y, *args):
        return _sc.expit(y)

    def _to_line(self, x, *args):
        return _logit(x)

    def _log_step(self, y, *args):
        return -_softplus(y) - _softplus(-y)


class argus_gen(_Unit):
    def _log_constant(self, chi):
        z = chi * chi / 2
        return 3 * np.log(chi) - _LOG_2PI / 2 - np.log(0.5) - np.log(_sc.gammainc(1.5, z))

    def _logpdf(self, x, chi):
        with np.errstate(divide="ignore"):
            return (self._log_constant(chi) + np.log(x) + 0.5 * np.log((1 - x) * (1 + x)) - chi * chi * ((1 - x) * (1 + x)) / 2)

    def _line(self, y, chi):
        lx, lr = _logs01(y)
        rest = np.exp(lr)
        return self._log_constant(chi) + 2 * lx + 1.5 * lr + 0.5 * np.log(2 - rest) - chi * chi * (rest * (2 - rest)) / 2

    def _logsf(self, x, chi):
        z = chi * chi / 2
        with np.errstate(divide="ignore"):
            return np.log(_sc.gammainc(1.5, z * ((1 - x) * (1 + x)))) - np.log(_sc.gammainc(1.5, z))

    def _stats(self, chi):
        def one(chi):
            # (of 1 - x, as x is close to 1 for a large chi)
            p = np.full((1, 1), chi)
            f = lambda y: self._line(y, p)
            m = _mean_of(f, lambda y: _sc.expit(-y), 0., 1.)
            v, s, k = [_mean_of(f, lambda y: (_sc.expit(-y) - m) ** i, 0., 1.) for i in (2, 3, 4)]
            return _central(1 - m, v, -s, k)
        with np.errstate(all="ignore"):
            return _each(one, chi)

    def _rvs(self, chi, size=None, random_state=None):
        return _blocks_of_draws(self._draw, (chi,), size, random_state)

    def _draw(self, chi, n, rs):
        x = np.zeros(n)
        got = 0
        chi2 = chi * chi
        while got < n:
            k = n - got
            if chi <= 0.5:
                u = rs.uniform(size=k)
                z = rs.uniform(size=k) ** (2 / 3)
                r = np.sqrt(1 - z[np.log(u) <= -chi2 / 2 * z])
            elif chi <= 1.8:
                u = rs.uniform(size=k)
                v = rs.uniform(size=k)
                z = 2 * np.log(np.exp(-chi2 / 2) * (1 - v) + v) / chi2
                r = np.sqrt(1 + z[u ** 2 + z <= 0])
            else:
                g = rs.standard_gamma(1.5, size=k)
                r = np.sqrt(1 - 2 * g[g <= chi2 / 2] / chi2)
            x[got:got + len(r)] = r
            got += len(r)
        return x


argus = argus_gen(name="argus", longname="An Argus Function", a=0.0, b=1.0, shapes="chi")


class gausshyper_gen(_Unit):
    def _argcheck(self, a, b, c, z):
        return (a > 0) & (b > 0) & (c == c) & (z > -1)

    def _kernel(self, y, a, b, c, z):
        lx, lr = _logs01(y)
        # (1 + z x = (1 - x) + (1 + z) x)
        return a * lx + b * lr - c * np.logaddexp(lr, np.log1p(z) + lx)

    def _log_constant(self, a, b, c, z):
        shape = np.broadcast_arrays(a, b, c, z)[0].shape
        cols = _columns([np.broadcast_to(np.asarray(v, dtype=float), shape).ravel() for v in (a, b, c, z)])
        with np.errstate(all="ignore"):
            r = _whole(lambda y: self._kernel(y, *cols), 0., 1., len(cols[0]))
        return np.broadcast_to(r, (int(np.prod(shape)),)).reshape(shape) if len(r) > 1 or not shape else np.full(shape, r[0])

    def _logpdf(self, x, a, b, c, z):
        return _sc.xlogy(a - 1, x) + _sc.xlog1py(b - 1, -x) - c * np.log1p(z * x) - self._log_constant(a, b, c, z)

    def _line(self, y, a, b, c, z):
        return self._kernel(y, a, b, c, z) - self._log_constant(a, b, c, z)

    def _line_tail(self, y, args, up):
        law = _Kernel(self, args)
        return law._line_tail(y, args, up)

    def _munp(self, n, a, b, c, z):
        return np.exp(self._log_constant(a + n, b, c, z) - self._log_constant(a, b, c, z))


class _Kernel(_Unit):
    # gausshyper with its constant, an integral itself, computed once
    def __init__(self, law, args):
        self._law, self._const = law, law._log_constant(*args)
        self._all = args

    def _line(self, y, a, b, c, z):
        k = self._const
        if np.ndim(a) == 2:
            rows = [np.flatnonzero((self._all[0] == p) & (self._all[1] == q) & (self._all[2] == r) & (self._all[3] == s))[0]
                    for p, q, r, s in zip(a[:, 0], b[:, 0], c[:, 0], z[:, 0])]
            k = k[rows][:, None]
        return self._law._kernel(y, a, b, c, z) - k


gausshyper = gausshyper_gen(a=0.0, b=1.0, name="gausshyper", shapes="a, b, c, z")


# ------------------------------------------------------------------ on (0, inf)

class geninvgauss_gen(_Smooth):
    def _argcheck(self, p, b):
        return (p == p) & (b > 0)

    # y = log x
    def _from_line(self, y, p, b):
        return np.exp(y)

    def _to_line(self, x, p, b):
        return np.log(x)

    def _line(self, y, p, b):
        return p * y - 2 * b * np.sinh(y / 2) ** 2 - np.log(2) - _log_kve(p, b)

    def _log_step(self, y, p, b):
        return y

    def _middle(self, p, b):
        return np.arcsinh(p / b), 1.

    def _logpdf(self, x, p, b):
        with np.errstate(divide="ignore", invalid="ignore"):
            return np.where(x > 0, self._line(np.log(x), p, b) - np.log(x), -np.inf)

    def _munp(self, n, p, b):
        return np.exp(_log_kve(p + n, b) - _log_kve(p, b))

    def _mode(self, p, b):
        if p < 1:
            return b / (np.sqrt((p - 1) ** 2 + b ** 2) + 1 - p)
        return (np.sqrt((1 - p) ** 2 + b ** 2) - (1 - p)) / b

    def _quasi(self, x, p, b):
        return np.where(x > 0, (p - 1) * np.log(np.where(x > 0, x, 1.)) - b * (x + 1 / np.where(x > 0, x, 1.)) / 2, -np.inf)

    def _rvs(self, p, b, size=None, random_state=None):
        return _blocks_of_draws(self._draw, (p, b), size, random_state)

    def _draw(self, p, b, n, rs):
        # Hoermann and Leydold's three methods, as SciPy's _rvs_scalar
        invert = p < 0
        p = abs(p)
        m = self._mode(p, b)
        x, got = np.zeros(n), 0
        if p >= 1 or b > 1:
            a2 = -2 * (p + 1) / b - m
            a1 = 2 * m * (p - 1) / b - 1
            p1 = a1 - a2 ** 2 / 3
            q1 = 2 * a2 ** 3 / 27 - a2 * a1 / 3 + m
            phi = np.arccos(-q1 * np.sqrt(-27 / p1 ** 3) / 2)
            s1 = -np.sqrt(-4 * p1 / 3)
            root1 = s1 * np.cos(phi / 3 + np.pi / 3) - a2 / 3
            root2 = -s1 * np.cos(phi / 3) - a2 / 3
            lm = self._quasi(m, p, b)
            vmin = (root1 - m) * np.exp(0.5 * (self._quasi(root1, p, b) - lm))
            vmax = (root2 - m) * np.exp(0.5 * (self._quasi(root2, p, b) - lm))
            umax, shift = 1., m
        elif b >= min(0.5, 2 * np.sqrt(1 - p) / 3):
            umax = np.exp(0.5 * self._quasi(m, p, b))
            xplus = (1 + p + np.sqrt((1 + p) ** 2 + b ** 2)) / b
            vmin, vmax = 0., xplus * np.exp(0.5 * self._quasi(xplus, p, b))
            lm = shift = 0.
        else:
            return self._draw_small(p, b, n, rs, m, invert)
        while got < n:
            k = n - got
            u = umax * rs.uniform(size=k)
            v = vmin + (vmax - vmin) * rs.uniform(size=k)
            r = v / u + shift
            r = r[2 * np.log(u) <= self._quasi(r, p, b) - lm]
            x[got:got + len(r)] = r
            got += len(r)
        return 1 / x if invert else x

    def _draw_small(self, p, b, n, rs, m, invert):
        x, got = np.zeros(n), 0
        x0 = b / (1 - p)
        xs = max(x0, 2 / b)
        k1 = np.exp(self._quasi(m, p, b))
        a1 = k1 * x0
        k2 = a2 = 0.
        if x0 < 2 / b:
            k2 = np.exp(-b)
            a2 = k2 * ((2 / b) ** p - x0 ** p) / p if p > 0 else k2 * np.log(2 / b ** 2)
        k3 = xs ** (p - 1)
        total = a1 + a2 + 2 * k3 * np.exp(-xs * b / 2) / b
        while got < n:
            k = n - got
            h, r = np.zeros(k), np.zeros(k)
            u = rs.uniform(size=k)
            v = total * rs.uniform(size=k)
            one = v <= a1
            two = ~one & (v <= a1 + a2)
            three = ~(one | two)
            r[one] = x0 * v[one] / a1
            h[one] = k1
            if np.any(two):
                r[two] = (x0 ** p + (v[two] - a1) * p / k2) ** (1 / p) if p > 0 else b * np.exp((v[two] - a1) * np.exp(b))
                h[two] = k2 * r[two] ** (p - 1)
            z = np.exp(-xs * b / 2) - b * (v[three] - a1 - a2) / (2 * k3)
            r[three] = -2 / b * np.log(z)
            h[three] = k3 * np.exp(-r[three] * b / 2)
            r = r[np.log(u * h) <= self._quasi(r, p, b)]
            x[got:got + len(r)] = r
            got += len(r)
        return 1 / x if invert else x


def _log_kve(p, z):
    # log(e^z K_p(z)); where K_p overflows, by e^z K_p(z) = int e^(p t - 2 z sinh^2(t/2)) dt/2 (DLMF 10.32.9)
    p, z = np.broadcast_arrays(np.abs(np.asarray(p, dtype=float)), np.asarray(z, dtype=float))
    with np.errstate(all="ignore"):
        v = np.asarray(_sc.kve(p, z))
        out = np.array(np.log(v))
        bad = ~(np.isfinite(v) & (v > 0)) & (z > 0) & np.isfinite(p) & np.isfinite(z)
        if np.any(bad):
            q, y = p[bad].reshape(-1, 1), z[bad].reshape(-1, 1)
            c = np.arcsinh(q / y)
            out[bad] = _whole(lambda t: q * t - 2 * y * np.sinh(t / 2) ** 2, c, 1., len(q)) - np.log(2)
    return out


def _blocks_of_draws(draw, args, size, random_state):
    # a block of draws for each set of parameters, over the axes along which these don't change, as SciPy's _check_shape
    shape = _shape_of(size)
    args = [np.broadcast_to(np.asarray(a, dtype=float), shape) for a in args]
    n = int(np.prod(shape))
    if not n:
        return np.empty(shape)
    if all(np.all(a == a.flat[0]) for a in args):
        return np.asarray(draw(*[float(a.flat[0]) for a in args], n, random_state)).reshape(shape)
    keep = [i for i in range(len(shape)) if not all(np.all(a == np.take(a, [0], axis=i)) for a in args)]
    out = np.empty(shape)
    for idx in np.ndindex(*[shape[i] for i in keep]):
        at = [slice(None)] * len(shape)
        for i, k in zip(keep, idx):
            at[i] = k
        at = tuple(at)
        block = np.shape(out[at])
        out[at] = np.reshape(draw(*[float(np.ravel(a[at])[0]) for a in args], int(np.prod(block)), random_state), block)
    return out


geninvgauss = geninvgauss_gen(a=0.0, name="geninvgauss", shapes="p, b")


class invgauss_gen(_Smooth):
    _support_mask = rv_continuous._open_support_mask

    # y = log(x/mu): (x/mu - 1)^2/(2 x) = 2 sinh(y/2)^2/mu
    def _from_line(self, y, mu):
        return mu * np.exp(y)

    def _to_line(self, x, mu):
        return np.where((x > mu / 2) & (x < 2 * mu), np.log1p((x - mu) / mu), np.log(x) - np.log(mu))

    def _line(self, y, mu):
        return -0.5 * (_LOG_2PI + y + np.log(mu)) - 2 * np.sinh(y / 2) ** 2 / mu

    def _logpdf(self, x, mu):
        return self._line(self._to_line(x, mu), mu) - np.log(x)

    def _rvs(self, mu, size=None, random_state=None):
        return _one_by_one(_draw_wald, size, (mu,), random_state)

    def _stats(self, mu):
        return mu, mu ** 3.0, 3 * np.sqrt(mu), 15 * mu

    def _entropy(self, mu):
        from _scipy_laws import _scaled_exp1
        r = 2 / mu
        return 0.5 * (1.0 + _LOG_2PI + 3 * np.log(mu)) - 1.5 * _scaled_exp1(r) / r

    def fit(self, data, *args, **kwds):
        return _fit(self, data, args, kwds)


invgauss = invgauss_gen(a=0.0, name="invgauss", shapes="mu")


class wald_gen(_Tails):
    _support_mask = rv_continuous._open_support_mask
    _logpdf = lambda self, x: invgauss._logpdf(x, np.ones(np.shape(x)))
    _logcdf = lambda self, x: invgauss._logcdf(x, 1.0)
    _logsf = lambda self, x: invgauss._logsf(x, 1.0)
    _ppf = lambda self, q: invgauss._ppf(q, 1.0)
    _isf = lambda self, q: invgauss._isf(q, 1.0)
    _stats = lambda self: (1.0, 1.0, 3.0, 15.0)
    _entropy = lambda self: invgauss._entropy(1.0)
    _munp = lambda self, n: invgauss._munp(n, 1.0)

    def _rvs(self, size=None, random_state=None):
        return invgauss._rvs(1.0, size, random_state)


wald = wald_gen(a=0.0, name="wald")


class recipinvgauss_gen(_Tails):
    def _logpdf(self, x, mu):
        with np.errstate(all="ignore"):
            v = -(1 - mu * x) ** 2.0 / (2 * x * mu ** 2.0) - 0.5 * np.log(2 * np.pi * x)
        return np.where(x > 0, v, -np.inf)

    def _logcdf(self, x, mu):
        return invgauss._logsf(1 / x, mu)

    def _logsf(self, x, mu):
        return invgauss._logcdf(1 / x, mu)

    def _ppf(self, q, mu):
        return 1 / invgauss._isf(q, mu)

    def _isf(self, q, mu):
        return 1 / invgauss._ppf(q, mu)

    def _stats(self, mu):
        # (1/x is distributed as x/mu^2 plus the square of a normal number: their cumulants add)
        r = 1 / mu
        v = r + 2
        return r + 1, v, (3 * r + 8) / v ** 1.5, (15 * r + 48) / v ** 2

    def _munp(self, n, mu):
        return _each(lambda mu: invgauss._integral(lambda x: x ** -int(n), mu) if n else 1., mu)

    def _entropy(self, mu):
        # (that of invgauss less the mean of log(x^2))
        p = np.full((1, 1), float(mu))
        return -invgauss._integral(lambda x: self._logpdf(1 / x, p), mu)

    def _rvs(self, mu, size=None, random_state=None):
        return 1.0 / invgauss._rvs(mu, size, random_state)


recipinvgauss = recipinvgauss_gen(a=0.0, name="recipinvgauss", shapes="mu")


class rel_breitwigner_gen(_Smooth):
    # y = log(x/rho): (x^2 - rho^2)/rho = rho (e^(2 y) - 1)
    def _from_line(self, y, rho):
        return rho * np.exp(y)

    def _to_line(self, x, rho):
        return np.where((x > rho / 2) & (x < 2 * rho), np.log1p((x - rho) / rho), np.log(x) - np.log(rho))

    def _log_constant(self, rho):
        r = np.hypot(1, 1 / rho)
        return np.log(2 * r / np.sqrt((1 + r) / 2) / np.pi)

    def _line(self, y, rho):
        return self._log_constant(rho) + np.log(rho) + y - _log1p_square(rho * np.expm1(2 * y))

    def _log_step(self, y, rho):
        return np.log(rho) + y

    def _middle(self, rho):
        return 0., 1.

    def _logpdf(self, x, rho):
        with np.errstate(over="ignore"):
            return self._log_constant(rho) - _log1p_square((x - rho) * ((x + rho) / rho))

    def _munp(self, n, rho):
        if n == 0:
            return np.ones(np.shape(rho))
        if n > 2:
            return np.full(np.shape(rho), np.inf)
        if n == 1:
            return np.exp(self._log_constant(rho)) * rho / 2 * (np.pi / 2 + np.arctan(rho))
        # (the mean of x^2 by partial fractions: rho sqrt(rho^2 + 1))
        return rho * np.hypot(rho, 1)

    def _shifted_moment(self, n, rho, loc, scale):
        out = 0.
        for k in range(n + 1):
            c = _math.comb(n, k) * np.asarray(loc, dtype=float) ** (n - k) * scale ** k
            with np.errstate(invalid="ignore"):
                out = out + np.where(c == 0, 0., c * self._munp(k, rho))
        return out

    def _stats(self, rho):
        def one(rho):
            m = float(self._munp(1, rho))
            p = np.full((1, 1), rho)
            # (in y the mean's own place is at log(m/rho), so the difference keeps its digits)
            d = _math.log(m / rho)
            v = _mean_of(lambda y: self._line(y, p), lambda y: (m * np.expm1(y - d)) ** 2, 0., 1.)
            return m, v, np.nan, np.nan
        with np.errstate(all="ignore"):
            return _each(one, rho)

    def fit(self, data, *args, **kwds):
        return _fit(self, data, args, kwds)


def _log1p_square(t):
    # log(1 + t^2), also where t^2 overflows
    t = np.abs(t)
    return np.where(t > 1e8, 2 * np.log(np.maximum(t, 1.)), np.log1p(np.minimum(t, 1e8) ** 2))


rel_breitwigner = rel_breitwigner_gen(a=0.0, name="rel_breitwigner", shapes="rho")


class dpareto_lognorm_gen(_Tails):
    # log x = u + s Z + E1/a - E2/b, Z normal and E1, E2 exponential
    def _argcheck(self, u, s, a, b):
        return (s > 0) & (a > 0) & (b > 0)

    def _logpdf(self, x, u, s, a, b):
        with np.errstate(all="ignore"):
            y = np.log(x)
            out = self._line(y, u, s, a, b) - y
        return np.where((x == 0) | np.isinf(x), -np.inf, out)

    def _line(self, y, u, s, a, b):
        z = (y - u) / s
        return (np.log(a) + np.log(b) - np.log(a + b)
                + np.logaddexp(_tilted(z, a * s), _tilted(-z, b * s)))

    def _line_tail(self, y, args, up):
        # P(log x > y) = (Phi(-z) + phi(z) (b R(a s - z) - a R(b s + z))/(a + b)), R Mills's ratio, its terms in positive pairs
        u, s, a, b = args
        z = (y - u) / s
        if not up:
            z, a, b = -z, b, a
        own = _log_ndtr(-z)
        far = _log1mexp(np.minimum(_tilted(-z, b * s) - own, 0.))
        # (R(z) > R(z + b s) and R(a s - z) > 0)
        t = np.logaddexp(np.log(b) + np.logaddexp(own, _tilted(z, a * s)), np.log(a) + own + far) - np.log(a + b)
        return np.minimum(t, 0.)

    def _log_tail(self, x, args, up):
        return self._line_tail(np.log(x), args, up)

    def _tail_and_density(self, y, args, up):
        return self._line_tail(y, args, up), self._line(y, *args)

    def _from_line(self, y, *args):
        return np.exp(y)

    def _middle(self, u, s, a, b):
        return u + 1 / a - 1 / b, s + 1 / a + 1 / b

    def _munp(self, n, u, s, a, b):
        n = float(n)
        with np.errstate(all="ignore"):
            out = a * b / ((a - n) * (b + n)) * np.exp(n * u + n ** 2 * s ** 2 / 2)
        return np.where(a <= n, np.nan, out)

    def _rvs(self, u, s, a, b, size=None, random_state=None):
        z = random_state.normal(u, s, size=size)
        e = random_state.standard_exponential(size=size)
        f = random_state.standard_exponential(size=size)
        return np.exp(z + e / a - f / b)


def _tilted(z, k):
    # log(phi(z) R(k - z)) = log Phi(z - k) + k^2/2 - k z, k > 0
    return np.where(z < k, _log_phi(z) + _log_mills(np.maximum(k - z, 0.)),
                    _log_ndtr(np.maximum(z - k, 0.)) + k * (k / 2 - z))


dpareto_lognorm = dpareto_lognorm_gen(a=0, name="dpareto_lognorm", shapes="u, s, a, b")


class genexpon_gen(rv_continuous):
    # the survival function is e^-H, H = a x + b (c x + e^(-c x) - 1)/c
    def _hazard(self, x, a, b, c):
        return a * x + b * (_bend(c * x) / c)

    def _pdf(self, x, a, b, c):
        return np.exp(self._logpdf(x, a, b, c))

    def _logpdf(self, x, a, b, c):
        return np.log(a - b * np.expm1(-c * x)) - self._hazard(x, a, b, c)

    def _cdf(self, x, a, b, c):
        return -np.expm1(-self._hazard(x, a, b, c))

    def _sf(self, x, a, b, c):
        return np.exp(-self._hazard(x, a, b, c))

    def _logsf(self, x, a, b, c):
        return -self._hazard(x, a, b, c)

    def _means(self, g, a, b, c):
        p = [np.full((1, 1), float(v)) for v in (a, b, c)]
        with np.errstate(all="ignore"):
            return float(_mean_of(lambda y: self._logpdf(np.exp(y), *p) + y, lambda y: g(np.exp(y)), -np.log(a + b), 1.))

    def _munp(self, n, a, b, c):
        return _each(lambda *p: self._means(lambda x: x ** int(n), *p) if n else 1., a, b, c)

    def _stats(self, a, b, c):
        def one(a, b, c):
            m = self._means(lambda x: x, a, b, c)
            return _central(m, *[self._means(lambda x: (x - m) ** k, a, b, c) for k in (2, 3, 4)])
        return _each(one, a, b, c)

    def _root(self, h, a, b, c):
        # H(x) = h: H is convex, so Newton's steps from its asymptote's root, to the right of its own, fall to it
        with np.errstate(all="ignore"):
            x = np.minimum(h / a, (h + b / c) / (a + b))
            for _ in range(200):
                step = (self._hazard(x, a, b, c) - h) / (a - b * np.expm1(-c * x))
                x = np.maximum(x - step, 0.)
                if np.all(np.abs(step) <= 1e-15 * x):
                    break
        return x

    def _ppf(self, q, a, b, c):
        return self._root(-np.log1p(-q), a, b, c)

    def _isf(self, q, a, b, c):
        return self._root(-np.log(q), a, b, c)


genexpon = genexpon_gen(a=0.0, name="genexpon", shapes="a, b, c")


# ------------------------------------------------------------------ noncentral F and t

class ncf_gen(_Tails):
    # x's law given J, a Poisson number with the mean nc/2: with Y = dfn x/(dfn x + dfd), a = dfn/2 and b = dfd/2, Y's is the
    # beta law with a + J and b, and I_y(a + j, b) = the sum over i >= j of t_i, t_i = y^(a+i) (1-y)^b/((a+i) B(a+i, b))
    # (DLMF 8.17.20): so P(Y <= y) = sum t_i P(J <= i) and P(Y > y) = sum t_i P(J > i) + 1 - I_y(a, b)
    def _argcheck(self, dfn, dfd, nc):
        return (dfn > 0) & (dfd > 0) & (nc >= 0)

    def _terms(self, x, dfn, dfd, nc, first, last):
        # the logs of P(J = i) and t_i, i = first .. last
        a, b, lam = dfn / 2, dfd / 2, nc / 2
        s = dfn * x + dfd
        ly, lr = -np.log1p(dfd / (dfn * x)), -np.log1p(dfn * x / dfd)
        i = np.arange(first, last + 1, dtype=float)
        k = a + first
        n = k + b
        # y^k (1-y)^b/B(k, b), from the distance of y from k/n
        gap = (dfn * x * b - k * dfd) / s
        part = lambda e, l, c: c * (_log1pmx(e) if abs(e) < 0.5 else l + np.log(n / c) - e)
        t0 = (part(gap / k, ly, k) + part(-gap / b, lr, b) + 0.5 * (np.log(k) + np.log(b) - np.log(n) - _LOG_2PI)
              + _stirling(n) - _stirling(k) - _stirling(b)) - np.log(k)
        lt = t0 + np.concatenate([[0.], np.cumsum(ly + np.log((a + b + i[:-1]) / (a + i[1:])))])
        if lam == 0:
            lp = np.where(i == 0, 0., -np.inf)
        else:
            if first == 0:
                p0 = -lam
            else:
                e = (lam - first) / first
                p0 = first * _log1pmx(e) - 0.5 * (_LOG_2PI + np.log(first)) - _stirling(float(first))
            lp = p0 + np.concatenate([[0.], np.cumsum(np.log(lam / i[1:]))])
        return i, lp, lt

    def _window(self, x, dfn, dfd, nc, up):
        # where P(J = i) t_i is largest, the root of i (a + i) = lam y (a + b + i), and 10 widths around
        a, b, lam = dfn / 2, dfd / 2, nc / 2
        y = 1 / (1 + dfd / (dfn * x))
        g = a - lam * y
        c = lam * y * (a + b)
        r = np.sqrt(g * g + 4 * c)
        i = 2 * c / (g + r) if g > 0 else (r - g) / 2
        lo, hi = min(i, lam), max(i, lam)
        if up is None or (up and i > lam):
            lo = i
        if up is None or (up is False and i < lam):
            hi = i
        return max(0, int(lo - 11 * lo ** 0.5 - 50)), int(hi + 11 * hi ** 0.5 + 60)

    def _logpdf(self, x, dfn, dfd, nc):
        def one(x, dfn, dfd, nc):
            if x == 0:
                # (near 0 it is e^(-nc/2) times the central law's, a multiple of x^(dfn/2 - 1); for dfn = 2 that is 1 at 0)
                return np.inf if dfn < 2 else -nc / 2 if dfn == 2 else -np.inf
            if not 0 < dfn * x / dfd < np.inf:
                return -np.inf
            i, lp, lt = self._terms(x, dfn, dfd, nc, *self._window(x, dfn, dfd, nc, None))
            return _log_sum((lp + lt + np.log(dfn / 2 + i))[None])[0] - np.log(x)
        with np.errstate(all="ignore"):
            return _each(one, x, dfn, dfd, nc)

    def _direct(self, x, dfn, dfd, nc, up):
        if not 0 < dfn * x / dfd < np.inf:
            return 0. if (dfn * x / dfd > 1) != up else -np.inf
        first, last = self._window(x, dfn, dfd, nc, up)
        i, lp, lt = self._terms(x, dfn, dfd, nc, first, last)
        top = np.max(lp)
        p = np.exp(lp - top)
        y, r = 1 / (1 + dfd / (dfn * x)), 1 / (1 + dfn * x / dfd)
        if up:
            # (P(J > i), and the tail of the beta law with a + first)
            later = np.concatenate([np.cumsum(p[::-1])[::-1][1:], [0.]])
            end = (_sc.betaincc(dfn / 2 + first, dfd / 2, y) if y < 0.5 else _sc.betainc(dfd / 2, dfn / 2 + first, r)) * np.sum(p)
        else:
            later = np.cumsum(p)
            k = dfn / 2 + last + 1
            end = (_sc.betainc(k, dfd / 2, y) if y < 0.5 else _sc.betaincc(dfd / 2, k, r)) * later[-1]
        return top + np.logaddexp(_log_sum((lt + np.log(later))[None])[0], np.log(end))

    def _log_tail(self, x, args, up):
        dfn, dfd, nc = args
        middle = (dfn + nc) / dfn

        def direct(rows, up):
            return np.array([self._direct(float(x[i]), float(dfn[i]), float(dfd[i]), float(nc[i]), up) for i in rows])
        return _two_sided(direct, x, x > middle, up)

    def _tail_and_density(self, y, args, up):
        # (for dfn x/dfd beyond e^600, or below e^-600, the tail there and the density of log x are powers of x to all digits)
        dfn, dfd, nc = args
        k = np.log(dfn) - np.log(dfd)
        near = np.clip(y + k, -600., 600.) - k
        x = np.exp(near)
        more = np.where(y > near, dfd / 2 * (near - y), dfn / 2 * (y - near))
        own = more * ((y > near) == up)
        return self._log_tail(x, args, up) + own, self._logpdf(x, *args) + near + more

    def _from_line(self, y, *args):
        return np.exp(y)

    def _middle(self, dfn, dfd, nc):
        return np.log1p(nc / dfn), np.sqrt(2 * (dfn + 2 * nc) / (dfn + nc) ** 2 + 2 / dfd)

    def _stats(self, dfn, dfd, nc):
        # the product of a noncentral chi-square X and an independent W = dfd/chi-square, from the central moments of both
        def one(n, d, nc):
            m, k2, k3, k4 = n + nc, 2 * (n + 2 * nc), 8 * (n + 3 * nc), 48 * (n + 4 * nc)
            f = d / 2
            w = f / (f - 1) if f > 1 else np.nan
            v2 = w * w / (f - 2) if f > 2 else np.nan
            v3 = 4 * np.sqrt(f - 2) / (f - 3) * v2 ** 1.5 if f > 3 else np.nan
            v4 = (6 * (5 * f - 11) / ((f - 3) * (f - 4)) + 3) * v2 ** 2 if f > 4 else np.nan
            mu2 = m * m * v2 + k2 * (w * w + v2)
            mu3 = m ** 3 * v3 + 3 * m * k2 * (2 * w * v2 + v3) + k3 * (w ** 3 + 3 * w * v2 + v3)
            mu4 = (m ** 4 * v4 + 6 * m * m * k2 * (w * w * v2 + 2 * w * v3 + v4) + 4 * m * k3 * (3 * w * w * v2 + 3 * w * v3 + v4)
                   + (k4 + 3 * k2 * k2) * (w ** 4 + 6 * w * w * v2 + 4 * w * v3 + v4))
            return m * w / n, mu2 / n ** 2, mu3 / mu2 ** 1.5 if f > 3 else np.nan, mu4 / mu2 ** 2 - 3 if f > 4 else np.nan
        return _each(one, dfn, dfd, nc)

    def _munp(self, n, dfn, dfd, nc):
        # X's by the factorial moments (nc/2)^k of the Poisson number J, all terms positive, times those of dfd/chi-square
        n = int(n)

        def one(a, b, lam):
            if n >= b:
                return np.nan
            up = [_math.comb(n, k) * lam ** k * _math.exp(_math.lgamma(a + n) - _math.lgamma(a + k)) for k in range(n + 1)]
            return _math.fsum(up) * (b / a) ** n / float(np.prod([b - i for i in range(1, n + 1)]))
        return _each(one, dfn / 2, dfd / 2, nc / 2)

    def _rvs(self, dfn, dfd, nc, size=None, random_state=None):
        return _one_by_one(_draw_ncf, size, (dfn, dfd, nc), random_state)


ncf = ncf_gen(a=0.0, name="ncf", shapes="dfn, dfd, nc")


class nct_gen(_Tails):
    # x = (Z + nc)/S, Z normal and df S^2 a chi-square with df degrees of freedom: the tails and the density are means over S
    def _argcheck(self, df, nc):
        return (df > 0) & (nc == nc)

    def _log_s(self, w, df):
        # the log of the density of w = log S
        return 0.5 * np.log(df / np.pi) - _stirling(df / 2) - df / 2 * _bend(-2 * w)

    def _over_s(self, kernel, x, args):
        df, nc = [a[:, None] for a in args]
        df = np.minimum(df, 1e20)
        x = x[:, None]
        c = np.zeros(x.shape)
        return _whole(lambda w: self._log_s(w, df) + kernel(np.exp(w), w, x, nc), c, 1 / np.sqrt(1 + df), len(x))

    def _logpdf(self, x, df, nc):
        f = lambda x, args: self._over_s(lambda s, w, x, nc: w + _log_phi(x * s - nc), x, args)
        return _by_blocks(f, x, (df, nc))

    def _log_tail(self, x, args, up):
        side = 1 if up else -1

        def direct(rows, up):
            side = -1 if up else 1
            return self._over_s(lambda s, w, x, nc: _log_ndtr(side * (x * s - nc)), x[rows], [a[rows] for a in args])
        return _two_sided(direct, x, x > args[1], up)

    def _tail_and_density(self, y, args, up):
        return self._log_tail(y, args, up), self._logpdf(y, *args)

    def _middle(self, df, nc):
        return nc, np.sqrt(1 + nc * nc / (2 * df)) + 1 / df

    def _stats(self, df, nc):
        def one(f, nc):
            # the central moments of 1/S
            if f <= 30:
                r = [_math.exp(k / 2 * _math.log(f / 2) + _math.lgamma((f - k) / 2) - _math.lgamma(f / 2)) if f > k else np.nan
                     for k in range(5)]
                w = r[1]
                v2, v3 = r[2] - w * w, r[3] - 3 * w * r[2] + 2 * w ** 3
                v4 = r[4] - 4 * w * r[3] + 6 * w * w * r[2] - 3 * w ** 4
            else:
                p = np.full((1, 1), min(f, 1e20))
                e = lambda g: _mean_of(lambda w: self._log_s(w, p), g, 0., 1 / _math.sqrt(1 + min(f, 1e20)))
                d = e(lambda y: np.expm1(-y))
                v2, v3, v4 = [e(lambda y: (np.expm1(-y) - d) ** k) for k in (2, 3, 4)]
                w = 1 + d
            mean = nc * w if f > 1 else np.nan
            mu2 = nc * nc * v2 + w * w + v2 if f > 2 else np.nan
            mu3 = nc ** 3 * v3 + 3 * nc * (2 * w * v2 + v3)
            mu4 = (nc ** 4 * v4 + 6 * nc * nc * (w * w * v2 + 2 * w * v3 + v4)
                   + 3 * (w ** 4 + 6 * w * w * v2 + 4 * w * v3 + v4))
            return mean, mu2, mu3 / mu2 ** 1.5 if f > 3 else np.nan, mu4 / mu2 ** 2 - 3 if f > 4 else np.nan
        with np.errstate(all="ignore"):
            return _each(one, df, nc)

    def _munp(self, n, df, nc):
        n = int(n)

        def one(f, nc):
            if n >= f:
                return np.nan
            z = _math.fsum(_math.comb(n, k) * nc ** (n - k) * _math.prod(range(k - 1, 0, -2)) for k in range(0, n + 1, 2))
            return z * _math.exp(n / 2 * _math.log(f / 2) - float(np.log(_sc.poch((f - n) / 2, n / 2))))
        return _each(one, df, nc)

    def _entropy(self, df, nc):
        # the trapezoidal rule in t, x = c + w sinh t, with the step halved until the sum stays
        c, w = [float(v) for v in self._middle(df, nc)]
        far = min(max(10., 60 / min(df, 60.)), 700.)

        def part(t):
            f = self._logpdf(c + w * np.sinh(t), np.full(t.shape, float(df)), np.full(t.shape, float(nc)))
            p = np.exp(f) * w * np.cosh(t)
            return np.sum(np.where(p > 0, p * -np.where(p > 0, f, 0.), 0.))
        with np.errstate(all="ignore"):
            h = 0.25
            t = np.arange(-far, far + h, h)
            p = np.exp(self._logpdf(c + w * np.sinh(t), np.full(t.shape, float(df)), np.full(t.shape, float(nc)))) * np.cosh(t)
            seen = np.flatnonzero(p > 1e-18 * np.max(p))
            t = t[max(seen[0] - 4, 0):seen[-1] + 5]
            total = part(t) * h
            for _ in range(6):
                before, total = total, total / 2 + part(t + h / 2) * h / 2
                t, h = np.sort(np.concatenate([t, t + h / 2])), h / 2
                if abs(total - before) < 1e-7 * max(1, abs(total)):
                    break
        return total

    def _rvs(self, df, nc, size=None, random_state=None):
        n = nc + random_state.standard_normal(size)
        return n * np.sqrt(df) / np.sqrt(2 * random_state.standard_gamma(np.asarray(df) / 2, size))


nct = nct_gen(name="nct", shapes="df, nc")


# ------------------------------------------------------------------ on the line

class exponnorm_gen(_Smooth):
    def _logpdf(self, x, K):
        return _tilted(x, 1 / K) - np.log(K)

    def _middle(self, K):
        return 0., 1 + K

    def _rvs(self, K, size=None, random_state=None):
        e = random_state.standard_exponential(size) * K
        return e + random_state.standard_normal(size)

    def _stats(self, K):
        v = 1.0 + K * K
        return K, v, 2 * K ** 3 * v ** (-1.5), 6.0 * K ** 4 * v ** (-2)


exponnorm = exponnorm_gen(name="exponnorm", shapes="K")


def _mixture_middle(p, a, b):
    # x = b G + sqrt(G) Z, Z normal and log G's density largest at G = (p + sqrt(p^2 + t^2))/t^2, t^2 = a^2 - b^2
    with np.errstate(all="ignore"):
        t = np.sqrt(a + b) * np.sqrt(a - b)
        r = np.hypot(p, t)
        g = np.minimum(np.where(p > 0, (p + r) / t / t, 1 / (r - np.minimum(p, 0.))), 1e300)
        return b * g, np.sqrt(g) + np.abs(b) * g


class genhyperbolic_gen(_Smooth):
    def _argcheck(self, p, a, b):
        return ((np.abs(b) < a) & (p >= 0)) | ((np.abs(b) <= a) & (p < 0))

    def _logpdf(self, x, p, a, b):
        t = np.sqrt((a + b) * (a - b))
        # (at |b| = a, p < 0: the limit, by DLMF 10.30.2)
        with np.errstate(all="ignore"):
            edge = np.where(p < 0, (1 + np.minimum(p, 0.)) * np.log(2) - _sc.gammaln(np.maximum(-p, 1e-300)), np.nan)
            c = np.where(t > 0, p * np.log(np.where(t > 0, t, 1.)) - _log_kve(p, np.where(t > 0, t, 1.)) + t, edge)
        h = np.hypot(1, x)
        # b x - a h = -(a - |b|) |x| - a/(h + |x|), or with -b for |b| where b x < 0
        bx = np.where(x < 0, -b, b)
        return (c - (p - 0.5) * np.log(a) - _LOG_2PI / 2 + _log_kve(p - 0.5, a * h) + (p - 0.5) * np.log(h)
                - (a - bx) * np.abs(x) - a / (h + np.abs(x)))

    def _middle(self, p, a, b):
        return _mixture_middle(p, a, b)

    def _rvs(self, p, a, b, size=None, random_state=None):
        t = np.float_power(np.float_power(a, 2) - np.float_power(b, 2), 0.5)
        g = geninvgauss.rvs(p, t, size=size, random_state=random_state) / t
        return b * g + np.sqrt(g) * random_state.standard_normal(size)

    def _munp(self, n, p, a, b):
        # by the moments of G and of the normal number; at |b| = a, p < 0, 1/(2 G) has the gamma law with -p
        n = int(n)

        def one(p, a, b):
            t = np.sqrt((a + b) * (a - b))
            total = 0.
            for j in range(0, n + 1, 2):
                k = n - j // 2
                if t > 0:
                    g = float(np.exp(_log_kve(p + k, t) - _log_kve(p, t))) / t ** k
                else:
                    g = 2. ** -k * _math.exp(_math.lgamma(-p - k) - _math.lgamma(-p)) if -p > k else np.nan
                total += _math.comb(n, j) * b ** (n - j) * _math.prod(range(j - 1, 0, -2)) * g
            return total if n else 1.
        return _each(one, p, a, b)

    def _stats(self, p, a, b):
        def one(p, a, b):
            if abs(b) == a:
                m = [self._munp(k, p, a, b) for k in range(1, 5)]
                v = m[1] - m[0] ** 2
                return _central(m[0], v, m[2] - 3 * m[0] * m[1] + 2 * m[0] ** 3,
                                m[3] - 4 * m[0] * m[2] + 6 * m[0] ** 2 * m[1] - 3 * m[0] ** 4)
            # x = b G + sqrt(G) Z, G the geninvgauss law with p and t, over t
            t = np.sqrt((a + b) * (a - b))
            q = [np.full((1, 1), v) for v in (p, t)]
            law = geninvgauss
            f = lambda y: law._line(y, *q)
            mid = law._middle(*q)
            m = float(np.exp(_log_kve(p + 1, t) - _log_kve(p, t)))
            d = _math.log(m)
            v2, v3, v4 = [_mean_of(f, lambda y: (m * np.expm1(y - d)) ** k, *mid) for k in (2, 3, 4)]
            m, v2, v3, v4 = m / t, v2 / t ** 2, v3 / t ** 3, v4 / t ** 4
            mu2 = b * b * v2 + m
            mu3 = b ** 3 * v3 + 3 * b * v2
            mu4 = b ** 4 * v4 + 6 * b * b * (v3 + m * v2) + 3 * (v2 + m * m)
            return _central(b * m, mu2, mu3, mu4)
        with np.errstate(all="ignore"):
            return _each(one, p, a, b)

    def _fitstart(self, data):
        return _fit_start(self, data, (1, 1, 0.5))


genhyperbolic = genhyperbolic_gen(name="genhyperbolic", shapes="p, a, b")


class norminvgauss_gen(_Smooth):
    _support_mask = rv_continuous._open_support_mask

    def _argcheck(self, a, b):
        return (a > 0) & (np.absolute(b) < a)

    def _logpdf(self, x, a, b):
        t = np.sqrt((a + b) * (a - b))
        h = np.hypot(1, x)
        bx = np.where(x < 0, -b, b)
        return (np.log(a / np.pi) + np.log(_sc.k1e(a * h)) - np.log(h) + t - (a - bx) * np.abs(x) - a / (h + np.abs(x)))

    def _middle(self, a, b):
        return _mixture_middle(-0.5, a, b)

    def _rvs(self, a, b, size=None, random_state=None):
        t = np.sqrt((a + b) * (a - b))
        g = invgauss.rvs(mu=1 / t, size=size, random_state=random_state)
        return b * g + np.sqrt(g) * random_state.standard_normal(size)

    def _stats(self, a, b):
        t = np.sqrt((a + b) * (a - b))
        return b / t, a ** 2 / t ** 3, 3.0 * b / (a * np.sqrt(t)), 3.0 * (1 + 4 * b ** 2 / a ** 2) / t

    def _fitstart(self, data):
        return _fit_start(self, data, (1, 0.5))


norminvgauss = norminvgauss_gen(name="norminvgauss", shapes="a, b")


class skewnorm_gen(_Smooth):
    def _argcheck(self, a):
        return np.isfinite(a)

    def _logpdf(self, x, a):
        return np.log(2) + _log_phi(x) + _log_ndtr(a * x)

    def _log_tail(self, x, args, up):
        # P(x > t) = Phi(-t) + 2 T(t, a), Owen's function T >= 0 for a >= 0; the other tail where it is small is an integral
        a, = args
        flip = (a < 0) != (not up)
        t = np.where(a < 0, -x, x)
        upper = np.minimum(np.log(_sc.ndtr(-t) + 2 * _sc.owens_t(t, np.abs(a))), 0.)
        good = ~flip
        out = np.where(good, upper, _log1mexp(upper))
        bad = np.where(good, t > 30, upper > -0.05)
        if np.any(bad):
            out[bad] = _Smooth._line_tail(self, x[bad], [a[bad]], up)
        return out

    def _tail_and_density(self, y, args, up):
        return self._log_tail(y, args, up), self._line(y, *args)

    def _rvs(self, a, size=None, random_state=None):
        u = random_state.normal(size=size)
        v = random_state.normal(size=size)
        d = a / np.sqrt(1 + a ** 2)
        x = d * u + v * np.sqrt(1 - d ** 2)
        return np.where(u >= 0, x, -x)

    def _stats(self, a):
        c = np.sqrt(2 / np.pi) * (a / np.hypot(1, a))
        v = 1 - c ** 2
        return c, v, (4 - np.pi) / 2 * (c / np.sqrt(v)) ** 3, 2 * (np.pi - 3) * (c ** 4 / v ** 2)

    def _munp(self, order, a):
        # even: the normal law's; odd: with d = a/sqrt(1 + a^2), x = d |u| + sqrt(1 - d^2) v, u and v normal, term by term
        order = int(order)
        d = np.asarray(a / np.hypot(1, a), dtype=float)
        half = lambda k: 2 ** (k / 2) * _math.gamma((k + 1) / 2) / _math.sqrt(_math.pi)
        out = 0.
        for k in range(order % 2, order + 1, 2):
            out = out + _math.comb(order, k) * d ** k * half(k) * (1 - d * d) ** ((order - k) // 2) * half(order - k)
        return out

    def fit(self, data, *args, **kwds):
        return _fit(self, data, args, kwds)


skewnorm = skewnorm_gen(name="skewnorm", shapes="a")


class vonmises_gen(_Smooth):
    _pdf_dies_out = False  # (it has a period)

    def _argcheck(self, kappa):
        return kappa >= 0

    # x = pi tanh(y/2)
    def _from_line(self, y, kappa):
        return np.pi * np.tanh(y / 2)

    def _to_line(self, x, kappa):
        return 2 * np.arctanh(np.clip(x / np.pi, -1, 1))

    def _logpdf(self, x, kappa):
        return kappa * _sc.cosm1(x) - _LOG_2PI - np.log(_sc.i0e(kappa))

    def _line(self, y, kappa):
        return self._logpdf(np.pi * np.tanh(y / 2), kappa) + _LOG_2PI - _softplus(y) - _softplus(-y)

    def _log_step(self, y, kappa):
        return _LOG_2PI - _softplus(y) - _softplus(-y)

    def _middle(self, kappa):
        return 0., 1 / np.sqrt(1 + kappa)

    def _wrapped(self, x, kappa, name):
        # on the whole line the distribution function goes up by 1 each turn, as SciPy's
        turns = np.round(x / (2 * np.pi))
        own = getattr(super(), name)
        if self.a == -np.pi or not np.any(turns):
            return own(x, kappa)
        t = own(x - 2 * np.pi * turns, kappa)
        with np.errstate(all="ignore"):
            return np.where(turns == 0, t, np.log(np.exp(t) + (turns if name == "_logcdf" else -turns)))

    def _logcdf(self, x, kappa):
        return self._wrapped(x, kappa, "_logcdf")

    def _logsf(self, x, kappa):
        return self._wrapped(x, kappa, "_logsf")

    def _cdf(self, x, kappa):
        turns = np.round(x / (2 * np.pi))
        if self.a == -np.pi:
            turns = 0 * turns
        return turns + np.exp(super()._logcdf(x - 2 * np.pi * turns, kappa))

    def _sf(self, x, kappa):
        turns = np.round(x / (2 * np.pi))
        if self.a == -np.pi:
            turns = 0 * turns
        return np.exp(super()._logsf(x - 2 * np.pi * turns, kappa)) - turns

    def _stats(self, kappa):
        def one(kappa):
            v, k = [self._integral(lambda x: x ** i, kappa) for i in (2, 4)]
            return 0., v, 0., k / v ** 2 - 3
        return _each(one, kappa)

    def _munp(self, n, kappa):
        return _each(lambda k: 0. if n % 2 else self._integral(lambda x: x ** int(n), k), kappa)

    def _rvs(self, kappa, size=None, random_state=None):
        return _one_by_one(_draw_vonmises, size, (kappa,), random_state)

    def rvs(self, *args, **kwds):
        x = super().rvs(*args, **kwds)
        return np.mod(x + np.pi, 2 * np.pi) - np.pi

    def expect(self, func=None, args=(), loc=0, scale=1, lb=None, ub=None, conditional=False, **kwds):
        return super().expect(func, args, loc, scale, loc - np.pi if lb is None else lb, loc + np.pi if ub is None else ub,
                              conditional, **kwds)

    def fit(self, data, *args, **kwds):
        return _fit(self, data, args, kwds, "vonmises")


vonmises = vonmises_gen(name="vonmises", shapes="kappa")
vonmises_line = vonmises_gen(a=-np.pi, b=np.pi, name="vonmises_line", shapes="kappa")


class cosine_gen(_Tails):
    def _pdf(self, x):
        return np.cos(x / 2) ** 2 / np.pi

    def _logpdf(self, x):
        with np.errstate(divide="ignore"):
            return 2 * np.log(np.abs(np.cos(x / 2))) - np.log(np.pi)

    def _cdf(self, x):
        return self._gap(np.pi + np.asarray(x, dtype=float)) / (2 * np.pi)

    def _sf(self, x):
        return self._cdf(-x)

    def _logcdf(self, x):
        with np.errstate(divide="ignore"):
            return np.where(x < 0, np.log(self._cdf(x)), np.log1p(-self._cdf(-x)))

    def _logsf(self, x):
        return self._logcdf(-x)

    def _ppf(self, q):
        # t - sin t = 2 pi q for the smaller tail, by Newton's steps from below, (12 pi q)^(1/3)
        low = np.minimum(q, 1 - q)
        t = np.minimum(np.cbrt(12 * np.pi * low), np.pi)
        for _ in range(60):
            step = (self._gap(t) - 2 * np.pi * low) / np.maximum(2 * np.sin(t / 2) ** 2, 1e-300)
            t = np.minimum(t - step, np.pi)
            if np.all(np.abs(step) <= 1e-15 * t):
                break
        return np.where(q > 0.5, np.pi - t, t - np.pi)

    def _gap(self, t):
        # t - sin t, by its series near 0
        u = np.minimum(t, 1.)
        s = 0.
        for k in range(12, 0, -1):
            s = 1 / _math.factorial(2 * k + 1) - u * u * s
        return np.where(t < 1, u ** 3 * s, t - np.sin(t))

    def _isf(self, q):
        return -self._ppf(q)

    def _stats(self):
        v = np.pi * np.pi / 3.0 - 2.0
        return 0.0, v, 0.0, -6.0 * (np.pi ** 4 - 90) / (5.0 * (np.pi * np.pi - 6) ** 2)

    def _entropy(self):
        return np.log(4 * np.pi) - 1.0


cosine = cosine_gen(a=-np.pi, b=np.pi, name="cosine")


class crystalball_gen(rv_continuous):
    # a normal density above -beta and (1 + (-beta - x)/r)^-m, r = m/beta, below; C and G are the weights of the two parts
    def _argcheck(self, beta, m):
        return (m > 1) & (beta > 0)

    def _parts(self, beta, m):
        r = m / beta
        return r, r / (m - 1) * np.exp(-beta ** 2 / 2), _SQRT_2PI * _sc.ndtr(beta)

    def _pdf(self, x, beta, m):
        return np.exp(self._logpdf(x, beta, m))

    def _logpdf(self, x, beta, m):
        r, C, G = self._parts(beta, m)
        y = np.maximum(-beta - x, 0.)
        return np.where(x > -beta, -x * x / 2, -beta ** 2 / 2 - m * np.log1p(y / r)) - np.log(C + G)

    def _cdf(self, x, beta, m):
        r, C, G = self._parts(beta, m)
        y = np.maximum(-beta - x, 0.)
        up = np.maximum(x, -beta)
        return np.where(x > -beta, C + _SQRT_2PI * (_sc.ndtr(up) - _sc.ndtr(-beta)), C * np.exp((1 - m) * np.log1p(y / r))) / (C + G)

    def _sf(self, x, beta, m):
        r, C, G = self._parts(beta, m)
        y = np.maximum(-beta - x, 0.)
        return np.where(x > -beta, _SQRT_2PI * _sc.ndtr(-x), G - C * np.expm1((1 - m) * np.log1p(y / r))) / (C + G)

    def _logcdf(self, x, beta, m):
        r, C, G = self._parts(beta, m)
        y = np.maximum(-beta - x, 0.)
        # (in logs, as C and the normal tail are too small beside 1, or underflow, for a large beta)
        lc = np.log(r / (m - 1)) - beta ** 2 / 2
        up = np.maximum(x, -beta)
        own = _LOG_2PI / 2 + _log_ndtr(up)
        with np.errstate(under="ignore"):
            low = own + np.log1p(np.exp(lc - own) - np.exp(_LOG_2PI / 2 + _log_ndtr(-beta) - own)) - np.log(C + G)
            sf = self._sf(up, beta, m)
            return np.where(x > -beta, np.where(sf < 0.5, np.log1p(-np.minimum(sf, 0.5)), low), lc - np.log(C + G) + (1 - m) * np.log1p(y / r))

    def _logsf(self, x, beta, m):
        r, C, G = self._parts(beta, m)
        with np.errstate(divide="ignore"):
            return np.where(x > -beta, np.log(_SQRT_2PI / (C + G)) + _log_ndtr(-x), np.log1p(-self._cdf(np.minimum(x, -beta), beta, m)))

    def _ppf(self, q, beta, m):
        r, C, G = self._parts(beta, m)
        with np.errstate(all="ignore"):
            low = -beta - r * np.expm1(np.log(np.minimum(q * (C + G) / C, 1.)) / (1 - m))
            w = _sc.ndtr(-beta) + np.maximum(q * (C + G) - C, 0.) / _SQRT_2PI
            high = np.where(w < 0.5, _sc.ndtri(np.minimum(w, 0.5)), -_sc.ndtri(np.minimum((1 - q) * (C + G) / _SQRT_2PI, 1.)))
        return np.where(q * (C + G) < C, low, high)

    def _isf(self, q, beta, m):
        r, C, G = self._parts(beta, m)
        with np.errstate(all="ignore"):
            t = np.clip((q * (C + G) - G) / C, 0., 1.)
            low = -beta - r * np.expm1(np.log1p(-t) / (1 - m))
            high = -_sc.ndtri(np.minimum(q * (C + G) / _SQRT_2PI, 1.))
        return np.where(q * (C + G) > G, low, high)

    def _munp(self, n, beta, m):
        n = int(n)
        r, C, G = self._parts(beta, m)
        with np.errstate(all="ignore"):
            top = 2 ** ((n - 1) / 2) * _math.gamma((n + 1) / 2)
            z = beta ** 2 / 2
            body = top * (1 + _sc.gammainc((n + 1) / 2, z) if n % 2 == 0 else _sc.gammaincc((n + 1) / 2, z))
            # (the mean of (beta + y)^n over the power tail, term by term)
            tail, part = 0., r / (m - 1)
            for k in range(n + 1):
                tail = tail + _math.comb(n, k) * beta ** (n - k) * part
                part = part * r * (k + 1) / (m - k - 2)
            out = (body + (-1) ** n * np.exp(-z) * tail) / (C + G)
        # (the power tail is on the left)
        return np.where(n + 1 < m, out, -np.inf if n % 2 else np.inf)

    def _entropy(self, beta, m):
        # log Z less the mean of the logarithm of the density times Z = C + G, over the power tail and over the normal part
        r, C, G = self._parts(beta, m)
        f = np.exp(-beta ** 2 / 2)
        tail = -C * (beta ** 2 / 2 + m / (m - 1))
        return np.log(C + G) - (tail - (G - beta * f) / 2) / (C + G)

    def _fitstart(self, data):
        return _fit_start(self, data, (1, 1.5))


crystalball = crystalball_gen(name="crystalball", longname="A Crystalball Function", shapes="beta, m")


class jf_skew_t_gen(_Smooth):
    # x = sqrt(a + b) (2 B - 1)/(2 sqrt(B (1 - B))), B the beta law with a and b
    def _halves(self, x, a, b):
        # B and 1 - B
        h = np.hypot(np.sqrt(a + b), x)
        small = (a + b) / h / (2 * (h + np.abs(x)))
        big = (1 + np.abs(x) / h) / 2
        return np.where(x < 0, small, big), np.where(x < 0, big, small)

    def _logpdf(self, x, a, b):
        u, v = self._halves(x, a, b)
        return (a + 0.5) * np.log(u) + (b + 0.5) * np.log(v) - _sc.betaln(a, b) - 0.5 * np.log(a + b) + np.log(4)

    def _cdf(self, x, a, b):
        u, v = self._halves(x, a, b)
        return np.where(u < 0.5, _sc.betainc(a, b, np.minimum(u, 0.5)), _sc.betaincc(b, a, np.minimum(v, 0.5)))

    def _sf(self, x, a, b):
        return self._cdf(-x, b, a)

    _logcdf = rv_continuous._logcdf
    _logsf = rv_continuous._logsf

    def _ppf(self, q, a, b):
        u = _sc.betaincinv(a, b, q)
        v = _sc.betainccinv(b, a, q)
        v = np.where(u < 0.5, 1 - u, v)
        u = np.where(u < 0.5, u, 1 - v)
        with np.errstate(all="ignore"):
            return (u - v) * np.sqrt(a + b) / (2 * np.sqrt(u) * np.sqrt(v))

    def _isf(self, q, a, b):
        return -self._ppf(q, b, a)

    def _munp(self, n, a, b):
        n = int(n)

        def one(a, b):
            if not (a > 0.5 * n and b > 0.5 * n):
                return np.nan
            if a + b > 50:
                return self._integral(lambda x: x ** n, a, b)
            return ((a + b) ** (0.5 * n) / 2 ** n / _sc.beta(a, b)
                    * _math.fsum((-1) ** k * _math.comb(n, k) * _sc.beta(a + 0.5 * n - k, b - 0.5 * n + k) for k in range(n + 1)))
        return _each(one, a, b)

    def _rvs(self, a, b, size=None, random_state=None):
        d = _one_by_one(_draw_beta, size, (a, b), random_state)
        return (2 * d - 1) * np.sqrt(a + b) / (2 * np.sqrt(d * (1 - d)))


jf_skew_t = jf_skew_t_gen(name="jf_skew_t", shapes="a, b")


class pearson3_gen(rv_continuous):
    # sqrt(A) (g/A - 1), g the gamma law with A = 4/skew^2, and its mirror image for skew < 0
    def _argcheck(self, skew):
        return np.isfinite(skew)

    def _logpdf(self, x, skew):
        # with u = x skew/2 and Stirling's remainder d: A (log(1 + u) - u) - log(1 + u) - log(2 pi)/2 - d(A), the normal
        # law's at skew = 0
        with np.errstate(all="ignore"):
            u = x * skew / 2
            s2 = skew * skew / 4
            tiny = np.abs(skew) < 1e-150
            A = 1 / np.where(tiny, 1., s2)
            out = A * _log1pmx(u) - np.log1p(u) - _LOG_2PI / 2 - _stirling(A)
            # (at the end of the support, u = -1, the density of g^(A - 1) e^-g: 0, 1 or infinite)
            end = np.where(A > 1, -np.inf, np.where(A < 1, np.inf, 0.))
        return np.where(tiny, _log_phi(x), np.where(u > -1, out, np.where(u == -1, end, -np.inf)))

    def _pdf(self, x, skew):
        return np.exp(self._logpdf(x, skew))

    def _tail(self, x, skew, up):
        x, skew = np.broadcast_arrays(np.asarray(x, dtype=float), skew)
        flip = skew < 0
        x, s, up = np.where(flip, -x, x), np.abs(skew), flip != up
        small = s < 1e-6
        A = 4 / np.where(small, 1., s) ** 2
        y = np.maximum(A * (1 + x * s / 2), 0.)
        with np.errstate(all="ignore"):
            out = np.where(up, _sc.gammaincc(A, np.where(small, 0.5, y)), _sc.gammainc(A, np.where(small, 0.5, y)))
            # (the normal law and the first term of Edgeworth's series, for skews with squares below the rounding)
            near = np.where(up, _sc.ndtr(-x), _sc.ndtr(x)) + np.where(up, 1, -1) * s / 6 * (x * x - 1) * np.exp(_log_phi(x))
        return np.where(small, np.clip(near, 0, 1), out)

    def _cdf(self, x, skew):
        return self._tail(x, skew, False)

    def _sf(self, x, skew):
        return self._tail(x, skew, True)

    def _quantiles(self, q, skew, up):
        q, skew = np.broadcast_arrays(np.asarray(q, dtype=float), skew)
        flip = skew < 0
        s, up = np.abs(skew), flip != up
        small = s < 1e-6
        A = 4 / np.where(small, 1., s) ** 2
        y = np.where(up, _sc.gammainccinv(A, q), _sc.gammaincinv(A, q))
        z = _sc.ndtri(q)
        z = np.where(up, -z, z)
        x = np.where(small, z + s / 6 * (z * z - 1), (y - A) / np.sqrt(A))
        return np.where(flip, -x, x)

    def _ppf(self, q, skew):
        return self._quantiles(q, skew, False)

    def _isf(self, q, skew):
        return self._quantiles(q, skew, True)

    def _stats(self, skew):
        return 0.0, 1.0, skew, 1.5 * skew ** 2

    def _entropy(self, skew):
        s = abs(float(skew))
        if s < 1e-6:
            return _LOG_2PI / 2 + 0.5
        A = 4 / s ** 2
        return float(gamma.entropy(A)) - 0.5 * _math.log(A)

    def _rvs(self, skew, size=None, random_state=None):
        shape = _shape_of(size)
        skew = np.broadcast_to(np.asarray(skew, dtype=float), shape)
        out = np.empty(shape)
        small = np.abs(skew) < 1.6e-5
        out[small] = random_state.standard_normal(int(np.sum(small)))
        s = skew[~small]
        if s.size:
            out[~small] = random_state.standard_gamma(4 / s ** 2, s.size) / (2 / s) - 2 / s
        return out

    def fit(self, data, *args, **kwds):
        if kwds.get("method", None) == "MM":
            raise NotImplementedError("Fit `method='MM'` is not available for the Pearson3 distribution. Please try the default "
                                      "`method='MLE'`.")
        return super().fit(data, *args, **kwds)


pearson3 = pearson3_gen(name="pearson3", shapes="skew")


class irwinhall_gen(_Tails):
    # the sum of n uniform numbers: its density is the cardinal B-spline M_n, by M_k(x) = (x M_(k-1)(x) + (k - x)
    # M_(k-1)(x - 1))/(k - 1), whose terms are all positive, and P(X <= x) = sum of M_(n+1)(x - j), j >= 0
    def _argcheck(self, n):
        return (n > 0) & (n == np.round(n)) & np.isrealobj(n)

    def _get_support(self, n):
        return 0 * n, n

    def _splines(self, x, n):
        # M_n(x - j), a row of j = 0 .. n - 1 for each x
        t = x[:, None] - np.arange(n)
        m = ((t >= 0) & (t < 1)).astype(float)
        for k in range(2, n + 1):
            m[:, :-1] = (t[:, :-1] * m[:, :-1] + (k - t[:, :-1]) * m[:, 1:]) / (k - 1)
            m[:, -1] = t[:, -1] * m[:, -1] / (k - 1)
            m = np.where((t > 0) & (t < k), m, 0.)
        return m

    def _rows(self, f, x, n):
        x, n = np.broadcast_arrays(np.asarray(x, dtype=float), n)
        out = np.empty(x.shape)
        for k in np.unique(n):
            at = n == k
            out[at] = f(x[at], int(k))
        return out

    def _pdf(self, x, n):
        return self._rows(lambda x, k: self._splines(x, k)[:, 0], np.where(2 * x > n, n - x, x), n)

    def _logpdf(self, x, n):
        with np.errstate(divide="ignore"):
            return np.log(self._pdf(x, n))

    def _cdf(self, x, n):
        return self._rows(lambda x, k: np.sum(self._splines(x, k + 1), axis=1), x, n)

    def _sf(self, x, n):
        return self._cdf(n - x, n)

    _logcdf = rv_continuous._logcdf
    _logsf = rv_continuous._logsf

    def _isf(self, q, n):
        return n - self._ppf(q, n)

    def _ppf(self, q, n):
        up = q > 0.5
        x = super()._ppf(np.where(up, 1 - q, q), n)
        return np.where(up, n - x, x)

    def _from_line(self, y, n):
        return n * _sc.expit(y)

    def _tail_and_density(self, y, args, up):
        n, = args
        x = n * _sc.expit(y)
        with np.errstate(divide="ignore"):
            return np.log(self._cdf(x, n)), np.log(self._pdf(x, n)) + np.log(x) + np.log1p(-x / n)

    def _munp(self, order, n):
        from math import comb

        def one(n):
            # the Stirling number of the second kind S(n + order, n) over the binomial coefficient, in whole numbers
            n, k = int(n), int(order)
            row = [1] + [0] * k
            for j in range(1, n + 1):
                for i in range(1, k + 1):
                    row[i] += j * row[i - 1]
            return row[k] / comb(n + k, n)
        return _each(one, n)

    def _stats(self, n):
        return n / 2, n / 12, 0 * n, -6 / (5 * n)

    def _rvs(self, n, size=None, random_state=None):
        def draw(n, size, rs):
            return np.sum(rs.uniform(size=(int(n), size)), axis=0)
        return _blocks_of_draws(draw, (n,), size, random_state)

    def fit(self, data, *args, **kwds):
        raise NotImplementedError("The generic `fit` implementation is unreliable for this distribution, and no custom "
                                  "implementation is available. Consider using `scipy.stats.fit`.")


irwinhall = irwinhall_gen(name="irwinhall", shapes="n")


class ksone_gen(_Tails):
    # Smirnov's one-sided statistic; n^(1/2) times it has nearly the tail e^(-2 x^2)
    def _argcheck(self, n):
        return (n >= 1) & (n == np.round(n))

    def _pdf(self, x, n):
        from _scipy_stats_py import _smirnov
        return _each(lambda x, n: _smirnov(int(n), x, True), x, n)

    def _logpdf(self, x, n):
        with np.errstate(divide="ignore"):
            return np.log(self._pdf(x, n))

    def _sf(self, x, n):
        from _scipy_stats_py import _smirnov
        return _each(lambda x, n: _smirnov(int(n), x), x, n)

    def _cdf(self, x, n):
        from _scipy_stats_py import _smirnov

        def one(x, n):
            if x <= 0:
                return 0.
            sf = _smirnov(int(n), x)
            if sf < 0.9:
                return 1 - sf
            # By Abel's identity (Birnbaum and Tingey's sum over all j is 1) the rest of the sum: with i = n - j < n x,
            # x C(n, i) (x + 1 - i/n)^(n - i - 1) (i/n - x)^i, whose signs change; taken where it cancels less than 1 - sf
            terms, c = [], 1.
            for i in range(min(int(_math.ceil(n * x)), 60)):
                if i:
                    c *= (1 - (i - 1) / n) / i
                terms.append(x * c * (i - n * x) ** i * _math.exp((n - i - 1) * _math.log1p(x - i / n)))
            total = _math.fsum(terms)
            if n * x < 60 and max(abs(t) for t in terms) < abs(total) / max(1 - sf, 1e-300):
                return total
            return 1 - sf
        return _each(one, x, n)

    _logcdf = rv_continuous._logcdf
    _logsf = rv_continuous._logsf

    def _points(self, n):
        # Gauss and Legendre's rule on pieces of (0, 1): a piece for each of the density's polynomials where there are few, and
        # otherwise for the first 12 (the density jumps at 1/n, its derivative at 2/n, ..) and then up to where the tail is e^-98
        t, w = np.polynomial.legendre.leggauss(24)
        cuts = np.linspace(0, 1, n + 1)
        if n > 24:
            cuts = np.concatenate([cuts[:12], np.linspace(12 / n, max(min(1., 7 / _math.sqrt(n)), 13 / n), 13)])
        a, h = cuts[:-1, None], np.diff(cuts)[:, None] / 2
        return (a + h * (t + 1)).ravel(), (h * w).ravel()

    def _munp(self, k, n):
        def one(n):
            x, w = self._points(int(n))
            return np.sum(w * k * x ** (k - 1) * self._sf(x, n)) if k else 1.
        return _each(one, n)

    def _stats(self, n):
        m = [self._munp(k, n) for k in range(1, 5)]
        v = m[1] - m[0] ** 2
        return _central(m[0], v, m[2] - 3 * m[0] * m[1] + 2 * m[0] ** 3,
                        m[3] - 4 * m[0] * m[2] + 6 * m[0] ** 2 * m[1] - 3 * m[0] ** 4)

    def _entropy(self, n):
        x, w = self._points(int(n))
        return float(np.sum(w * _sc.entr(self._pdf(x, n))))

    def _from_line(self, y, n):
        return _sc.expit(y)

    def _middle(self, n):
        return _logit(1 / (1 + np.sqrt(2 * n))), 1.

    def _tail_and_density(self, y, args, up):
        n, = args
        x = _sc.expit(y)
        with np.errstate(divide="ignore"):
            return (self._logsf if up else self._logcdf)(x, n), self._logpdf(x, n) + np.log(x) + np.log1p(-x)


ksone = ksone_gen(a=0.0, b=1.0, name="ksone", shapes="n")


class landau_gen(_Tails):
    _table = None

    # The law of (2/pi) ((pi/2 + U) tan U - log((pi/2) W cos U/(pi/2 + U))), U uniform on (-pi/2, pi/2) and W exponential
    # (Chambers, Mallows and Stuck, JASA 71 (1976), eq. 2.4): x is above it where W > V(U) e^(-pi x/2), so P(X <= x) is the mean of
    # exp(-V e^(-pi x/2)) over U.  For large x, with s = pi x/2 + log(pi/2), Landau's own integral of e^(-s t - t log t) sin(pi t)/pi.
    def _log_v(self, y, x):
        # pi/2 - U = pi/(1 + e^-y); the second value is the log of the density of y
        a, b = np.pi * _sc.expit(y), np.pi * _sc.expit(-y)
        s = np.sin(np.minimum(a, b))
        cos = np.where(a < b, 1, -1) * np.cos(np.minimum(a, b))
        q = np.where(b > 0, b / s, 1.)
        return np.log(2 / np.pi) + np.log(q) + q * cos - np.pi / 2 * x, -_softplus(y) - _softplus(-y)

    def _far(self, x, density):
        s = (np.pi / 2 * x + np.log(np.pi / 2))[:, None]

        def part(e, w):
            # (t = 1/s times the points)
            t = e / s
            si = np.where(t < 0.1, np.pi * np.sinc(np.minimum(t, 1.)), np.sin(np.pi * np.minimum(t, 1e6)) / t)
            return np.sum(np.exp(w - e - t * np.log(t)) * si / np.pi * (t if density else 1.), axis=1)
        total = part(*_RULES[0])
        for level in (1, 2, 3):
            total = (total + part(*_between_points(level)) / 2 ** (level - 1)) / 2
        return np.log(total / s[:, 0]) + (np.log(np.pi / 2) if density else 0)

    def _middle_part(self, x, density):
        # The same integral for s from -1 to 10, by Gauss and Legendre's rule on [0, 24], where e^(-s t - t log t) falls to e^-52 and
        # is at most e: the points are the same for every x.
        if self._table is None:
            t, w = np.polynomial.legendre.leggauss(16)
            cuts = np.concatenate([[0.], 2. ** np.arange(-40, 0), np.arange(1., 25.)])
            h = np.diff(cuts)[:, None] / 2
            t = (cuts[:-1, None] + h * (t + 1)).ravel()
            self._table = t, (h * w).ravel() * np.exp(-t * np.log(t)) * np.sin(np.pi * t) / np.pi
        t, w = self._table
        with np.errstate(under="ignore"):
            out = np.log(np.exp(-(np.pi / 2 * x + np.log(np.pi / 2))[:, None] * t) @ (w if density else w / t))
        return out + (np.log(np.pi / 2) if density else 0)

    def _mean(self, kernel, x):
        x = x[:, None]

        def f(y):
            lv, lj = self._log_v(y, x)
            return kernel(lv, np.exp(lv)) + lj
        return _whole(f, 0., 1., len(x))

    def _by_size(self, near, density, x):
        out = np.empty(x.shape)
        big = x > 6
        middle = (x > -0.9) & ~big
        for rows, f in ((big, lambda x: self._far(x, density)), (middle, lambda x: self._middle_part(x, density)), (~(big | middle), near)):
            if np.any(rows):
                out[rows] = f(x[rows])
        return out

    def _logpdf(self, x):
        near = lambda x: self._mean(lambda lv, v: lv - v, x) + np.log(np.pi / 2)
        return _by_blocks(lambda x, a: self._by_size(near, True, x), x, ())

    def _log_tail(self, x, args, up):
        def direct(rows, up):
            if up:
                near = lambda x: self._mean(lambda lv, v: np.where(lv > -30, np.log(-np.expm1(-v)), lv), x)
                return self._by_size(near, False, x[rows])
            return self._mean(lambda lv, v: -v, x[rows])
        return _two_sided(direct, x, x > 1, up)

    def _tail_and_density(self, y, args, up):
        return self._log_tail(y, args, up), self._logpdf(y)

    def _isf(self, q):
        # (far out the tail is 2/(pi x), and what follows is less by log(x)/x)
        far = q < 1e-20
        with np.errstate(divide="ignore", over="ignore"):
            return np.where(far, 2 / np.pi / q, super()._isf(np.where(far, 0.5, q)))

    def _entropy(self):
        return 2.3726364400044817

    def _stats(self):
        return np.nan, np.nan, np.nan, np.nan

    def _munp(self, n):
        return np.nan if n > 0 else 1

    def _fitstart(self, data):
        low, mid, high = np.percentile(data, [25, 50, 75])
        return mid, (high - low) / 2

    def _rvs(self, size=None, random_state=None):
        u = random_state.uniform(-np.pi / 2, np.pi / 2, size=size)
        w = random_state.standard_exponential(size=size)
        h = np.pi / 2
        return 2 / np.pi * ((h + u) * np.tan(u) - np.log(h * w * np.cos(u) / (h + u)))


landau = landau_gen(name="landau")


# ------------------------------------------------------------------ fits

def _fit_start(law, data, shapes):
    from _scipy_rv import fit_start
    return fit_start(law, data, shapes)


def _fit(law, data, args, kwds, name=None):
    import _scipy_laws_more_fit
    return getattr(_scipy_laws_more_fit, name or law.name)(law, data, *args, **kwds)
