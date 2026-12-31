# Adapted from SciPy 1.18.1, scipy/stats/_discrete_distns.py (BSD 3-Clause; Copyright (c) 2001-2002 Enthought, Inc. 2003,
# SciPy Developers; see NOTICE.md): the shapes, their checks, the supports, the moments' formulas and the way numbers are
# drawn.  The probabilities, tails and quantiles are written here from the laws' definitions (own choice, because each tail is
# summed or written from its own side, so that it keeps its digits far out); nothing of BiasedUrn, which SciPy uses for the
# two noncentral hypergeometric laws, was read.
"""15 more discrete laws of scipy.stats, loaded when one of them is first asked for"""
import math as _math
import numpy as np
import scipy.special as _sc
from scipy.stats import rv_discrete
from _scipy_rv import factorial_powers, geometric_moment, map_scalar, powers_entropy


def _whole(x):
    return np.floor(x) == x


def _step(k, q, cdf, a):
    # the least integer >= a with cdf >= q, from a guess k that rounding can have put one off
    k = np.maximum(k, a)
    k = np.where((k - 1 >= a) & (cdf(k - 1) >= q), k - 1, k)
    return np.where(cdf(k) < q, k + 1, k)


def _sum_of(first, ratio, count, *args):
    # the sum of count(*args) terms: e^first(*args), and each next one ratio(i, *args) times the i-th
    args = [np.asarray(v, dtype=float) for v in np.broadcast_arrays(*args)]
    shape = args[0].shape
    args = [v.ravel() for v in args]
    out = np.empty(args[0].shape)
    m = count(*args)
    start = 0
    while start < len(out):
        rows = slice(start, start + max(1, int(2e6 // max(np.max(m[start:]), 1))))
        part = [v[rows][:, None] for v in args]
        i = np.arange(max(np.max(m[rows]), 1.))
        with np.errstate(divide="ignore", invalid="ignore"):
            steps = np.log(np.maximum(ratio(i[:-1], *part), 0.))
        logs = np.cumsum(np.concatenate([first(*part), steps], axis=1), axis=1)
        out[rows] = np.sum(np.where(i < m[rows][:, None], np.exp(logs), 0.), axis=1)
        start = rows.stop
    return np.minimum(out, 1.).reshape(shape)


def _log_near(p, other):
    # log(p), from p's complement where p is near 1
    with np.errstate(divide="ignore"):
        return np.where(p > 0.5, np.log1p(-np.minimum(other, 0.75)), np.log(p))


class _Law(rv_discrete):
    def _logcdf(self, k, *args):
        return _log_near(self._cdf(k, *args), self._sf(k, *args))

    def _logsf(self, k, *args):
        return _log_near(self._sf(k, *args), self._cdf(k, *args))

    def _ppf(self, q, *args):
        return self._search(lambda k, q, *p: self._cdf(k, *p) >= q, q, args)

    def _isf(self, q, *args):
        # the least k with sf(k) <= q, by the upper tail itself, where 1 - q has no digits of q
        return self._search(lambda k, q, *p: self._sf(k, *p) <= q, q, args)

    def _search(self, reached, q, args):
        # the least integer of the support where reached(k, q, *args) holds, for all q at once: ends doubled away from the
        # support's where it has none, then halved
        q, *args = np.broadcast_arrays(np.asarray(q, dtype=float), *args)
        shape = q.shape
        q, args = q.ravel(), [np.asarray(p).ravel() for p in args]
        a, b = [np.array(np.broadcast_to(np.asarray(v, dtype=float), q.shape)) for v in self._support(*args)]
        lo, hi = a - 1, b
        for end, start, sign in ((lo, -8., 1), (hi, np.where(np.isfinite(a), np.maximum(a, 1.), 1.), -1)):
            open_ = ~np.isfinite(end)
            end[open_] = np.broadcast_to(start, q.shape)[open_]
            while np.any(open_):
                at = np.flatnonzero(open_)
                # (the lower end has to be below the quantile, the upper one at or above it)
                wrong = reached(end[at], q[at], *[p[at] for p in args]) == (sign > 0)
                open_[at[~wrong]] = False
                end[at[wrong]] *= 2.
                gone = at[wrong][np.abs(end[at[wrong]]) > 2. ** 1000]
                end[gone], open_[gone] = -sign * np.inf, False
        going = np.isfinite(lo) & np.isfinite(hi)
        while True:
            mid = (hi + lo) // 2
            at = np.flatnonzero(going & (hi - lo > 1) & (mid != lo) & (mid != hi))
            if not len(at):
                return hi.reshape(shape)
            ok = reached(mid[at], q[at], *[p[at] for p in args])
            hi[at[ok]] = mid[at[ok]]
            lo[at[~ok]] = mid[at[~ok]]


class _Table(_Law):
    # a law on the integers a .. b whose logarithms are all computed at once, one row of shapes at a time; the last is kept
    _kept = None

    def _table(self, *params):
        key = tuple(float(p) for p in params)
        if self._kept is None or self._kept[0] != key:
            a, logw = self._logs(*key)
            p = np.exp(logw - np.max(logw))
            total = np.sum(p)
            p = p / total
            upper = np.append(np.cumsum(p[::-1])[::-1][1:], 0.)      # (sf: from the far end)
            lower = np.cumsum(p)
            self._kept = key, a, logw - np.max(logw) - np.log(total), p, lower, upper
        return self._kept[1:]

    def _look(self, which, k, args):
        k = np.floor(k)
        shape = np.broadcast_shapes(np.shape(k), *[np.shape(x) for x in args])
        rows = [np.broadcast_to(x, shape).ravel() for x in (k,) + args]
        out = np.empty(rows[0].shape)
        for row in set(zip(*[r.tolist() for r in rows[1:]])):
            at = np.ones(out.shape, dtype=bool)
            for r, v in zip(rows[1:], row):
                at &= r == v
            a, *cols = self._table(*row)
            i = rows[0][at] - a
            n = len(cols[0])
            far = (-np.inf, 0., 1., 0.)[which]                       # (outside the table, above and below it)
            low = (-np.inf, 0., 0., 1.)[which]
            col = cols[which][np.clip(i, 0, n - 1).astype(int)]
            if which >= 2:                                           # (the nearer 1 from the side that is small)
                other = 1 - cols[5 - which][np.clip(i, 0, n - 1).astype(int)]
                col = np.where(col > 0.5, other, col)
            out[at] = np.where(i < 0, low, np.where(i >= n, far, col))
        return out.reshape(shape)

    def _logpmf(self, k, *args):
        return self._look(0, k, args)

    def _pmf(self, k, *args):
        return self._look(1, k, args)

    def _cdf(self, k, *args):
        return self._look(2, k, args)

    def _sf(self, k, *args):
        return self._look(3, k, args)

    def _central(self, *args):
        # the mean, variance, skewness and excess kurtosis as sums over the table
        def one(i):
            def f(*params):
                a, _, p, _, _ = self._table(*params)
                x = np.arange(len(p)) + a
                m = np.sum(x * p)
                d = x - m
                v = np.sum(d * d * p)
                return (m, v, np.sum(d ** 3 * p) / v ** 1.5 if v else np.nan, np.sum(d ** 4 * p) / v ** 2 - 3 if v else np.nan)[i]
            return map_scalar(f, *args)
        return tuple(one(i) for i in range(4))

    def _munp(self, n, *args):
        def raw(*params):
            a, _, p, _, _ = self._table(*params)
            return np.sum((np.arange(float(len(p))) + a) ** n * p)
        return map_scalar(raw, *args)

    def _entropy(self, *args):
        return np.sum(_sc.entr(self._table(*args)[2]))


def _logs_from_ratios(r):
    # the logarithms of terms whose quotients, each to the next, are r
    return np.append(0., np.cumsum(np.log(r)))


def _draw_gamma_pair(a, b, random_state):
    # one beta number as NumPy's RandomState.beta draws it (legacy-distributions.c, BSD 3-Clause): from two gamma numbers,
    # or for a, b <= 1 by Joehnk's rejection from pairs of uniform ones
    if a > 1 or b > 1:
        x = random_state.standard_gamma(a)
        return x / (x + random_state.standard_gamma(b))
    while True:
        u, v = random_state.uniform(size=2)
        x, y = u ** (1 / a), v ** (1 / b)
        if x + y <= 1 and u + v > 0:
            break
    if x + y > 0:
        return x / (x + y)
    x, y = np.log(u) / a, np.log(v) / b
    top = max(x, y)
    return np.exp(x - top - np.logaddexp(x - top, y - top))


def _each(size, draw, *args):
    # one number after another, as NumPy's legacy generators draw them
    out = np.empty(size)
    for i, row in enumerate(zip(*[np.broadcast_to(a, size).ravel() for a in args])):
        out.flat[i] = draw(*row)
    return out


def _geometric(p, size, random_state):
    # as NumPy's RandomState.geometric: by search for p >= 1/3 (0.333333333333333333333333), else by inversion
    def draw(p):
        u = random_state.uniform()
        if p < 1 / 3:
            return np.ceil(np.log1p(-u) / np.log1p(-p))
        x, total, prod = 1, p, p
        while u > total:
            prod *= 1 - p
            if prod == 0:
                break
            total += prod
            x += 1
        return x
    return _each(size, draw, p)


class bernoulli_gen(_Law):
    def _argcheck(self, p):
        return (p >= 0) & (p <= 1)

    def _pmf(self, k, p):
        return np.where(k == 1, p, 1 - p)

    def _logpmf(self, k, p):
        return np.where(k == 1, np.log(p), np.log1p(-p))

    def _cdf(self, k, p):
        return np.where(k >= 1, 1., 1 - p)

    def _sf(self, k, p):
        return np.where(k >= 1, 0., p)

    def _ppf(self, q, p):
        return np.where(q <= 1 - p, 0., 1.)

    def _isf(self, q, p):
        return np.where(p <= q, 0., 1.)

    def _stats(self, p):
        v = p * (1 - p)
        w = np.where(v > 0, v, np.nan)
        return p, v, (1 - 2 * p) / np.sqrt(w), (1 - 6 * v) / w

    def _entropy(self, p):
        return _sc.entr(p) + _sc.entr(1 - p)

    def _rvs(self, p, size=None, random_state=None):
        return random_state.binomial(1, p, size)


bernoulli = bernoulli_gen(b=1, name="bernoulli")


class planck_gen(_Law):
    def _argcheck(self, lambda_):
        return lambda_ > 0

    def _pmf(self, k, lambda_):
        return -np.expm1(-lambda_) * np.exp(-lambda_ * k)

    def _logpmf(self, k, lambda_):
        return np.log(-np.expm1(-lambda_)) - lambda_ * k

    def _cdf(self, k, lambda_):
        return -np.expm1(-lambda_ * (np.floor(k) + 1))

    def _sf(self, k, lambda_):
        return np.exp(-lambda_ * (np.floor(k) + 1))

    def _logsf(self, k, lambda_):
        return -lambda_ * (np.floor(k) + 1)

    def _ppf(self, q, lambda_):
        return _step(np.ceil(-np.log1p(-q) / lambda_ - 1), q, lambda k: self._cdf(k, lambda_), 0)

    def _isf(self, q, lambda_):
        return _step(np.ceil(-np.log(q) / lambda_ - 1), -q, lambda k: -self._sf(k, lambda_), 0)

    def _rvs(self, lambda_, size=None, random_state=None):
        return _geometric(-np.expm1(-lambda_), size, random_state) - 1

    def _stats(self, lambda_):
        return (1 / np.expm1(lambda_), np.exp(-lambda_) / np.expm1(-lambda_) ** 2, 2 * np.cosh(lambda_ / 2),
                4 + 2 * np.cosh(lambda_))

    def _munp(self, n, lambda_):
        return geometric_moment(n, lambda_)

    def _entropy(self, lambda_):
        c = -np.expm1(-lambda_)
        return lambda_ * np.exp(-lambda_) / c - np.log(c)


planck = planck_gen(a=0, name="planck", longname="A discrete exponential ")


class boltzmann_gen(_Law):
    def _argcheck(self, lambda_, N):
        return (lambda_ > 0) & (N > 0) & _whole(N)

    def _get_support(self, lambda_, N):
        return self.a, N - 1

    def _pmf(self, k, lambda_, N):
        return np.exp(-lambda_ * k) * np.expm1(-lambda_) / np.expm1(-lambda_ * N)

    def _logpmf(self, k, lambda_, N):
        return -lambda_ * k + np.log(np.expm1(-lambda_) / np.expm1(-lambda_ * N))

    def _cdf(self, k, lambda_, N):
        return np.expm1(-lambda_ * (np.floor(k) + 1)) / np.expm1(-lambda_ * N)

    def _sf(self, k, lambda_, N):
        k = np.floor(k)
        return np.exp(-lambda_ * (k + 1)) * np.expm1(-lambda_ * (N - 1 - k)) / np.expm1(-lambda_ * N)

    def _ppf(self, q, lambda_, N):
        return np.minimum(_step(np.ceil(-np.log1p(q * np.expm1(-lambda_ * N)) / lambda_ - 1), q, lambda k: self._cdf(k, lambda_, N), 0), N - 1)

    def _entropy(self, lambda_, N):
        # -E(log pmf); for large lambda the normaliser is 1 and little more
        z = np.where(lambda_ > 1, np.log1p(-np.exp(-lambda_ * N)) - np.log1p(-np.exp(-lambda_)), np.log(np.expm1(-lambda_ * N) / np.expm1(-lambda_)))
        return z + lambda_ * self._stats(lambda_, N)[0]

    def _stats(self, lambda_, N):
        # (x and N - 1 - x turned about: 1/(e^t - 1)'s derivatives at lambda less N's at N lambda; both are near 1/t for small
        # t, so their difference there is taken from the series t/12 - t^3/720 + ... of 1/(e^t - 1) - 1/t + 1/2)
        def derivatives(t, n):
            # n^(j+1) d_j(n t), d_j the j-th derivative, with sign, of 1/(e^t - 1)
            u = n * t
            z = np.exp(-u)
            w = -np.expm1(-u)
            far = z / w, z / w ** 2, z * (1 + z) / w ** 3, z * (1 + 4 * z + z * z) / w ** 4
            return [n ** (j + 1.) * f for j, f in enumerate(far)]

        def series(t, n):
            # the same less 1/u, and less its -1/2
            u = n * t
            c = [1 / 12, -1 / 720, 1 / 30240, -1 / 1209600, 1 / 47900160, -691 / 1307674368000, 1 / 74724249600]
            out = []
            for j in range(4):
                f = 0.
                for i, b in enumerate(c):
                    e = 2 * i + 1
                    fall = _math.prod(range(e - j + 1, e + 1)) if e >= j else 0
                    f = f + (b * fall * u ** (e - j) * (-1) ** j if fall else 0.)
                out.append(n ** (j + 1.) * (f + (0. if j else -0.5)))
            return out
        small = lambda_ * N < 1
        d = [np.where(small, p - q, r - s) for p, q, r, s in zip(series(lambda_, 1.), series(lambda_, N), derivatives(lambda_, 1.), derivatives(lambda_, N))]
        with np.errstate(divide="ignore", invalid="ignore"):
            return d[0], d[1], d[2] / d[1] ** 1.5, d[3] / d[1] ** 2


boltzmann = boltzmann_gen(name="boltzmann", a=0, longname="A truncated discrete exponential ")


class dlaplace_gen(_Law):
    def _argcheck(self, a):
        return a > 0

    def _pmf(self, k, a):
        return np.tanh(a / 2) * np.exp(-a * np.abs(k))

    def _logpmf(self, k, a):
        return np.log(np.tanh(a / 2)) - a * np.abs(k)

    def _cdf(self, k, a):
        k = np.floor(k)
        tail = np.exp(-a * np.where(k < 0, -k, k + 1)) / (1 + np.exp(-a))
        return np.where(k < 0, tail, 1 - tail)

    def _sf(self, k, a):
        return self._cdf(-np.floor(k) - 1, a)

    def _ppf(self, q, a):
        low = -np.floor(-(np.log(q) + np.log1p(np.exp(-a))) / a)
        up = np.ceil(-(np.log1p(-q) + np.log1p(np.exp(-a))) / a - 1)
        return _step(np.where(q < 1 / (1 + np.exp(-a)), np.minimum(low, 0), up), q, lambda k: self._cdf(k, a), -np.inf)

    def _isf(self, q, a):
        # (the least k with cdf(-k - 1) <= q)
        k = self._ppf(q, a)
        return -np.where(self._cdf(k, a) <= q, k, k - 1) - 1

    def _stats(self, a):
        return 0., 0.5 / np.sinh(a / 2) ** 2, 0., np.cosh(a) + 2

    def _munp(self, n, a):
        # (|X| is 0, or else like the geometric one of planck)
        return 0. * a if n % 2 else 2 / (1 + np.exp(-a)) * geometric_moment(n, a)

    def _entropy(self, a):
        return a / np.sinh(a) - np.log(np.tanh(a / 2))

    def _rvs(self, a, size=None, random_state=None):
        p = -np.expm1(-np.asarray(a))
        x = _geometric(p, size, random_state)
        return x - _geometric(p, size, random_state)


dlaplace = dlaplace_gen(a=-np.inf, name="dlaplace", longname="A discrete Laplacian")


class logser_gen(_Law):
    def _argcheck(self, p):
        return (p > 0) & (p < 1)

    def _pmf(self, k, p):
        return -np.power(p, k) / k / np.log1p(-p)

    def _logpmf(self, k, p):
        return k * np.log(p) - np.log(k) - np.log(-np.log1p(-p))

    def _sf(self, k, p):
        # (the sum over j > k of p^j/j is the integral of t^k/(1 - t) from 0 to p, SciPy's way: an incomplete beta function
        # with second shape nearly 0)
        k, p = np.broadcast_arrays(np.floor(k), p)
        tiny = 1e-100
        return -_sc.betainc(k + 1, tiny, p) * _sc.beta(k + 1, tiny) / np.log1p(-p)

    def _cdf(self, k, p):
        # (where most lies above k, its few terms)
        k, p = np.broadcast_arrays(np.floor(k), p)
        out = np.asarray(1 - self._sf(k, p))
        few = (out < 0.5) & (k <= 1000)
        if np.any(few):
            j = np.arange(1, np.max(k[few]) + 1)
            terms = p[few][..., None] ** j / j * (j <= k[few][..., None])
            out[few] = np.sum(terms[..., ::-1], axis=-1) / -np.log1p(-p[few])
        return out

    def _stats(self, p):
        r = np.log1p(-p)
        mu = p / (p - 1.0) / r
        mu2p = -p / r / (p - 1.0) ** 2
        var = mu2p - mu * mu
        mu3p = -p / r * (1.0 + p) / (1.0 - p) ** 3
        mu3 = mu3p - 3 * mu * mu2p + 2 * mu ** 3
        mu4p = -p / r * (1.0 / (p - 1) ** 2 - 6 * p / (p - 1) ** 3 + 6 * p * p / (p - 1) ** 4)
        mu4 = mu4p - 4 * mu3p * mu + 6 * mu2p * mu * mu - 3 * mu ** 4
        return mu, var, mu3 / np.power(var, 1.5), mu4 / var ** 2 - 3.0

    def _entropy(self, p):
        # log(-log(1 - p)) - log(p) E(k) + E(log k); the terms of the last from 1e5 on as the integral of
        # log(x) p^x/x from 1e5 + 1/2, which the midpoint rule puts within 1e-15 of their sum, with u = log(x)
        c = -np.log1p(-p)
        k = np.arange(2., min(40 / (1 - p), 1e5) + 1)
        total = np.sum((p ** k / k * np.log(k))[::-1])
        rate = -np.log(p)
        lo, hi = np.log(k[-1] + 0.5), np.log(45 / rate)
        if hi > lo:
            t, w = np.polynomial.legendre.leggauss(20)
            h = (hi - lo) / 2 / 20
            u = lo + h * (np.arange(1, 40, 2)[:, None] + t)
            total += h * np.sum(w * u * np.exp(-rate * np.exp(u)))
        return np.log(c) - np.log(p) * p / (1 - p) / c + total / c

    def _rvs(self, p, size=None, random_state=None):
        # (as NumPy's logseries, legacy-distributions.c: Kemp's algorithm LK)
        def draw(p):
            r = np.log1p(-p)
            while True:
                v = random_state.uniform()
                if v >= p:
                    return 1
                q = -np.expm1(r * random_state.uniform())
                if v <= q * q:
                    x = np.floor(1 + np.log(v) / np.log(q)) if v > 0 else 0
                    if x < 1:
                        continue
                    return x
                return 1 if v >= q else 2
        return _each(size, draw, p)


logser = logser_gen(a=1, name="logser", longname="A logarithmic")

# B_2i/(2i)!, for Euler and Maclaurin's formula, DLMF 2.10.1
_EM = (1 / 12, -1 / 720, 1 / 30240, -1 / 1209600, 1 / 47900160, -691 / 1307674368000, 1 / 74724249600, -3617 / 10670622842880000)


def _powers(lo, hi, a):
    # the sum of (j/lo)^-a over j = lo .. hi (none: 0): the first terms one by one, the rest by Euler and Maclaurin's formula
    lo, hi, a = [np.asarray(x, dtype=float) for x in np.broadcast_arrays(lo, hi, a)]
    m = 24 + 2 * _math.ceil(min(np.max(np.abs(a)), 500.)) if a.size else 1
    j = lo[..., None] + np.arange(m)
    rows = np.where(j <= hi[..., None], np.exp(-a[..., None] * np.log1p((j - lo[..., None]) / lo[..., None])), 0.)
    s = np.sum(rows[..., ::-1], axis=-1)
    K = lo + m
    more = hi >= K
    top = np.where(more, hi, K)
    x = np.log(top / K)
    e = (1 - a) * x
    f, g = np.exp(-a * np.log(K / lo)), np.exp(-a * np.log(top / lo))
    with np.errstate(over="ignore", invalid="ignore"):
        rest = f * K * x * np.where(e == 0, 1., np.expm1(e) / np.where(e == 0, 1., e)) + (f + g) / 2
        rise, u, v = a, f / K, g / top
        for i, b in enumerate(_EM):
            rest = rest + b * rise * (u - v)
            rise = rise * (a + 2 * i + 1) * (a + 2 * i + 2)
            u, v = u / K ** 2, v / top ** 2
    return np.where(more, s + rest, s)


def _log_powers(n, a):
    # the sum of log(k) k^-a over k = 1 .. n, n = inf too (then a > 1), as _powers' sum: the n-th derivative of log(x) x^-a is
    # (-1)^n (a)_n x^(-a - n) (log x - 1/a - ... - 1/(a + n - 1)), (a)_n times that sum being the derivative of (a)_n
    k = np.arange(2., min(n, 49.) + 1)
    s = np.sum((np.log(k) * k ** -a)[::-1])
    if n < 50:
        return s
    K, L, e = 50., _math.log(50.), 1 - a
    if n == np.inf:
        s += K ** e * (L / -e + 1 / e ** 2)
    elif abs(e) > 0.5:
        T = _math.log(n)
        s += _math.exp(e * T) * (T / e - 1 / e ** 2) - K ** e * (L / e - 1 / e ** 2)
    else:                                                            # (the integral of u e^(e u), u = log x)
        T = _math.log(n)
        t, w = np.polynomial.legendre.leggauss(40)
        u = (T + L) / 2 + (T - L) / 2 * t
        s += (T - L) / 2 * np.sum(w * u * np.exp(e * u))
    ends = [(K, L, 1.)] + ([(n, _math.log(n), -1.)] if n < np.inf else [])
    for x, l, sign in ends:
        s += l * x ** -a / 2
        rise, slope, m = 1., 0., 0
        for i, b in enumerate(_EM[:6]):
            while m < 2 * i + 1:
                rise, slope, m = rise * (a + m) / x, (slope * (a + m) + rise) / x, m + 1
            s += sign * b * x ** -a * (rise * l - slope)
    return s


class zipf_gen(_Law):
    def _argcheck(self, a):
        return a > 1

    def _pmf(self, k, a):
        return np.power(k, -a) / _sc.zeta(a, 1)

    def _logpmf(self, k, a):
        return -a * np.log(k) - np.log(_sc.zeta(a, 1))

    def _cdf(self, k, a):
        return _powers(1., np.floor(k), a) / _sc.zeta(a, 1)

    def _sf(self, k, a):
        return _sc.zeta(a, np.floor(k) + 1) / _sc.zeta(a, 1)

    def _ppf(self, q, a):
        # (from the side that is small; the last k can be beyond the integers a float holds)
        return np.where(q < 0.5, super()._ppf(np.minimum(q, 0.5), a), self._isf(1 - q, a))

    def _entropy(self, a):
        # log zeta(a) - a zeta'(a)/zeta(a)
        z = _sc.zeta(a, 1)
        return np.log(z) + a * _log_powers(np.inf, a) / z

    def _munp(self, n, a):
        above = a > n + 1
        b = np.where(above, a, n + 2.)
        return np.where(above, _sc.zeta(b - n, 1) / _sc.zeta(b, 1), np.inf)

    def _rvs(self, a, size=None, random_state=None):
        # (as NumPy's zipf, legacy-distributions.c: Devroye's rejection)
        def draw(a):
            b = 2. ** (a - 1)
            while True:
                u = 1 - random_state.uniform()
                v = random_state.uniform()
                x = np.floor(u ** (-1 / (a - 1)))
                if x > 9223372036854775807 or x < 1:
                    continue
                t = (1 + 1 / x) ** (a - 1)
                if v * x * (t - 1) / (b - 1) <= t / b:
                    return x
        return _each(size, draw, a)


zipf = zipf_gen(a=1, name="zipf", longname="A Zipf")


class zipfian_gen(_Law):
    def _argcheck(self, a, n):
        return (a >= 0) & (n >= 1) & (n <= 2 ** 31 - 1) & _whole(n)

    def _get_support(self, a, n):
        return 1, np.floor(n)

    def _pmf(self, k, a, n):
        return np.power(np.floor(k), -a) / _powers(1., n, a)

    def _logpmf(self, k, a, n):
        return -a * np.log(np.floor(k)) - np.log(_powers(1., n, a))

    def _cdf(self, k, a, n):
        return _powers(1., np.floor(k), a) / _powers(1., n, a)

    def _sf(self, k, a, n):
        k = np.floor(k)
        return np.power(k + 1, -a) * _powers(k + 1, n, a) / _powers(1., n, a)

    def _search(self, reached, q, args):
        # for up to a million values, one table of both tails for each pair of shapes
        q, a, n = [np.asarray(v, dtype=float) for v in np.broadcast_arrays(q, *args)]
        out = np.empty(q.shape)
        large = n > 1e6
        if np.any(large):
            out[large] = super()._search(reached, q[large], (a[large], n[large]))
        upper = reached(1., 0., 1., 2.) == False
        for a1, n1 in set(zip(a[~large].tolist(), n[~large].tolist())):
            at = (a == a1) & (n == n1)
            p = np.exp(-a1 * np.log(np.arange(1., n1 + 1)))
            up = np.cumsum(p[::-1])[::-1]
            if upper:
                k = np.searchsorted(-up / up[0], -q[at]) + 0.
            else:
                k = np.searchsorted(np.cumsum(p) / up[0], q[at]) + 1.
            # (a rounding of the table can put it one off)
            k = np.clip(k, 1, n1)
            rows = q[at], a[at], n[at]
            k = np.where((k > 1) & reached(np.maximum(k - 1, 1), *rows), k - 1, k)
            out[at] = np.where(reached(k, *rows) | (k == n1), k, k + 1)
        return out

    def _entropy(self, a, n):
        h = _powers(1., n, a)
        return np.log(h) + a * _log_powers(n, a) / h

    def _stats(self, a, n):
        h, h1, h2, h3, h4 = [_powers(1., n, a - i) for i in range(5)]
        m = h1 / h
        v = h2 / h - m * m
        with np.errstate(divide="ignore", invalid="ignore"):
            return (m, v, (h3 / h - 3 * m * h2 / h + 2 * m ** 3) / v ** 1.5,
                    (h4 / h - 4 * m * h3 / h + 6 * m * m * h2 / h - 3 * m ** 4) / v ** 2 - 3)


zipfian = zipfian_gen(a=1, name="zipfian", longname="A Zipfian")


class yulesimon_gen(_Law):
    def _argcheck(self, alpha):
        return alpha > 0

    def _pmf(self, k, alpha):
        return alpha * _sc.beta(k, alpha + 1)

    def _logpmf(self, k, alpha):
        return np.log(alpha) + _sc.betaln(k, alpha + 1)

    def _cdf(self, k, alpha):
        return 1 - self._sf(k, alpha)

    def _sf(self, k, alpha):
        k = np.floor(k)
        return k * _sc.beta(k, alpha + 1)

    def _logsf(self, k, alpha):
        k = np.floor(k)
        return np.log(k) + _sc.betaln(k, alpha + 1)

    def _ppf(self, q, alpha):
        return np.where(q < 0.5, super()._ppf(np.minimum(q, 0.5), alpha), self._isf(1 - q, alpha))

    def _stats(self, alpha):
        with np.errstate(divide="ignore", invalid="ignore"):
            mu = np.where(alpha <= 1, np.inf, alpha / (alpha - 1))
            mu2 = np.where(alpha > 2, alpha ** 2 / ((alpha - 2.0) * (alpha - 1) ** 2), np.inf)
            mu2 = np.where(alpha <= 1, np.nan, mu2)
            g1 = np.where(alpha > 3, np.sqrt(alpha - 2) * (alpha + 1) ** 2 / (alpha * (alpha - 3)), np.inf)
            g1 = np.where(alpha <= 2, np.nan, g1)
            g2 = np.where(alpha > 4, alpha + 3 + (11 * alpha ** 3 - 49 * alpha - 22) / (alpha * (alpha - 4) * (alpha - 3)), np.inf)
            g2 = np.where(alpha <= 2, np.nan, g2)
        return mu, mu2, g1, g2

    def _munp(self, n, alpha):
        # (X - 1 is geometric with a chance p that is itself random, of density alpha p^(alpha - 1): its falling factorial of
        # order k has the mean k! k!/((alpha - 1) ... (alpha - k)); x^n in those of x - 1 has the coefficients of order n + 1)
        alpha = np.asarray(alpha, dtype=float)
        out, term = np.zeros(alpha.shape), np.ones(alpha.shape)
        with np.errstate(divide="ignore", invalid="ignore"):
            for k, c in enumerate(factorial_powers(n + 1)[1:]):
                out = out + c * term
                term = term * (k + 1) ** 2 / (alpha - k - 1)
        return np.where(alpha > n, out, np.inf)

    def _entropy(self, alpha):
        return powers_entropy(self._logpmf, (alpha,), 1, alpha, alpha)

    def _rvs(self, alpha, size=None, random_state=None):
        e1 = random_state.standard_exponential(size)
        e2 = random_state.standard_exponential(size)
        return np.ceil(-e1 / np.log1p(-np.exp(-e2 / alpha)))


yulesimon = yulesimon_gen(name="yulesimon", a=1)


class betabinom_gen(_Table):
    def _argcheck(self, n, a, b):
        return (n >= 0) & _whole(n) & (a > 0) & (b > 0)

    def _get_support(self, n, a, b):
        return 0, n

    def _logs(self, n, a, b):
        k = np.arange(n)
        return 0, _logs_from_ratios((n - k) * (k + a) / ((k + 1) * (n - k - 1 + b)))

    def _stats(self, n, a, b, moments="mv"):
        p = a / (a + b)
        pq = p * (b / (a + b))
        mu = n * p
        var = n * (a + b + n) * pq / (a + b + 1)
        g1 = g2 = None
        with np.errstate(divide="ignore", invalid="ignore"):
            if "s" in moments:
                g1 = (a + b + 2 * n) * (b - a) / np.sqrt(var) / ((a + b + 2) * (a + b))
            if "k" in moments:
                g2 = ((a + b) * (a + b - 1 + 6 * n) + 3 * a * b * (n - 2) + 6 * n ** 2 - 3 * p * b * n * (6 - n) - 18 * pq * n ** 2)
                g2 = g2 * (a + b) ** 2 * (1 + a + b) / (n * a * b * (a + b + 2) * (a + b + 3) * (a + b + n)) - 3
        return mu, var, g1, g2

    def _rvs(self, n, a, b, size=None, random_state=None):
        p = _each(size, lambda a, b: _draw_gamma_pair(a, b, random_state), a, b)
        return random_state.binomial(np.asarray(n, dtype=int), p, size)


betabinom = betabinom_gen(name="betabinom", shapes="n, a, b")


class betanbinom_gen(_Law):
    def _argcheck(self, n, a, b):
        return (n >= 0) & _whole(n) & (a > 0) & (b > 0)

    def _logpmf(self, k, n, a, b):
        k = np.floor(k)
        with np.errstate(divide="ignore", invalid="ignore"):
            r = -np.log(n + k) - _sc.betaln(n, k + 1) + _sc.betaln(a + n, b + k) - _sc.betaln(a, b)
        return np.where(n == 0, np.where(k == 0, 0., -np.inf), r)

    def _pmf(self, k, n, a, b):
        return np.exp(self._logpmf(k, n, a, b))

    # X <= k says that n + k trials have n successes or more: so P(X > k) is the sum of the n chances of 0 .. n - 1 of them,
    # which have the beta-binomial law.  Each is the one before times (N - i) (a + i)/((i + 1) (b + N - i - 1)), N = n + k
    def _sf(self, k, n, a, b):
        def first(k, n, a, b):
            return _sc.betaln(a, b + n + k) - _sc.betaln(a, b)
        return _sum_of(first, lambda i, k, n, a, b: (n + k - i) * (a + i) / ((i + 1) * (b + n + k - i - 1)),
                       lambda k, n, a, b: n, np.floor(k), n, a, b)

    def _cdf(self, k, n, a, b):
        k, n, a, b = [np.asarray(v, dtype=float) for v in np.broadcast_arrays(np.floor(k), n, a, b)]
        upper = self._sf(k, n, a, b)
        out = np.array(1 - upper)
        low = upper > 0.9
        if np.any(low):
            out[low] = _sum_of(lambda k, n, a, b: _sc.betaln(a + n, b) - _sc.betaln(a, b),
                               lambda i, k, n, a, b: (n + i) * (b + i) / ((i + 1) * (a + n + b + i)),
                               lambda k, n, a, b: k + 1, k[low], n[low], a[low], b[low])
        return out

    def _stats(self, n, a, b, moments="mv"):
        with np.errstate(divide="ignore", invalid="ignore"):
            mu = np.where(a > 1, n * b / (a - 1.0), np.inf)
            var = np.where(a > 2, n * b * (n + a - 1.0) * (a + b - 1.0) / ((a - 2.0) * (a - 1.0) ** 2), np.inf)
            g1 = g2 = None
            if "s" in moments:
                g1 = np.where(a > 3, (2 * n + a - 1.0) * (2 * b + a - 1.0) / (a - 3.0)
                              / np.sqrt(n * b * (n + a - 1.0) * (b + a - 1.0) / np.where(a > 3, a - 2.0, 1.)), np.inf)
            if "k" in moments:
                w = (a + 5.0) * b ** 2 + (a + 5.0) * (a - 1.0) * b + 2.0 * (a - 1.0) ** 2
                t = ((a - 1.0) ** 2 * (a ** 2 + a * (6 * b - 1.0) + 6.0 * (b - 1.0) * b) + 3.0 * n ** 2 * w + 3 * (a - 1.0) * n * w)
                g2 = np.where(a > 4, (a - 2.0) * t / ((a - 4.0) * (a - 3.0) * b * n * (a + b - 1.0) * (a + n - 1.0)) - 3.0, np.inf)
        return mu, var, g1, g2

    def _munp(self, i, n, a, b):
        # (the falling factorial of order k has the mean n (n + 1) ... (n + k - 1) B(a - k, b + k)/B(a, b))
        n, a, b = np.broadcast_arrays(*[np.asarray(v, dtype=float) for v in (n, a, b)])
        out, term = np.zeros(n.shape), np.ones(n.shape)
        with np.errstate(divide="ignore", invalid="ignore"):
            for k, c in enumerate(factorial_powers(i)):
                out = out + c * term
                term = term * (n + k) * (b + k) / (a - k - 1)
        return np.where(n == 0, float(i == 0), np.where(a > i, out, np.inf))

    def _entropy(self, n, a, b):
        def logs(k, n, a, b):
            return -np.log(n + k) - _sc.betaln(n, k + 1) + _sc.betaln(a + n, b + k) - _sc.betaln(a, b)
        # (the chances are the same with n and b exchanged: k d/dk of their logarithm is at most the smaller one, and a and it below 0)
        return powers_entropy(logs, (n, a, b), 0, a + min(n, b) + 1, a) if n else 0.

    def _rvs(self, n, a, b, size=None, random_state=None):
        p = _each(size, lambda a, b: _draw_gamma_pair(a, b, random_state), a, b)
        return _each(size, lambda n, p: random_state.poisson(random_state.standard_gamma(n) * ((1 - p) / p)), n, p)


betanbinom = betanbinom_gen(name="betanbinom")


class nhypergeom_gen(_Table):
    def _argcheck(self, M, n, r):
        return (n >= 0) & (n <= M) & (r >= 0) & (r <= M - n) & _whole(M) & _whole(n) & _whole(r)

    def _get_support(self, M, n, r):
        return 0, n

    def _logs(self, M, n, r):
        k = np.arange(n)
        with np.errstate(divide="ignore"):
            return 0, _logs_from_ratios((k + r) * (n - k) / ((k + 1) * (M - r - k))) if r else np.where(np.arange(n + 1) == 0, 0., -np.inf)

    def _stats(self, M, n, r):
        mu = r * n / (M - n + 1)
        return (mu, r * (M + 1) * n / ((M - n + 1) * (M - n + 2)) * (1 - r / (M - n + 1))) + self._central(M, n, r)[2:]


nhypergeom = nhypergeom_gen(name="nhypergeom", shapes="M, n, r")


class _nchypergeom_gen(_Table):
    # (M balls, n of them of the first kind, each with the weight odds; N are taken.  x: how many of the first kind)
    def _argcheck(self, M, n, N, odds):
        return (M >= 0) & _whole(M) & (n >= 0) & _whole(n) & (N >= 0) & _whole(N) & (odds > 0) & (N <= M) & (n <= M)

    def _get_support(self, M, n, N, odds):
        return np.maximum(0, N - (M - n)), np.minimum(N, n)

    def _stats(self, M, n, N, odds):
        return self._central(M, n, N, odds)


class nchypergeom_fisher_gen(_nchypergeom_gen):
    # independent draws of the two kinds, given their sum: C(n, x) C(M - n, N - x) odds^x, divided by its sum
    def _logs(self, M, n, N, odds):
        a, b = self._get_support(M, n, N, odds)
        x = np.arange(a, b)
        return a, _logs_from_ratios((n - x) / (x + 1) * ((N - x) / (M - n - N + x + 1)) * odds)


nchypergeom_fisher = nchypergeom_fisher_gen(name="nchypergeom_fisher", longname="A Fisher's noncentral hypergeometric", shapes="M, n, N, odds")


class nchypergeom_wallenius_gen(_nchypergeom_gen):
    # balls taken one by one, each with a chance in proportion to its weight among those left: the law of x after each draw
    # from the one before it.  All terms are positive, so nothing cancels
    def _logs(self, M, n, N, odds):
        p = np.zeros(int(min(n, N)) + 1)
        p[0] = 1.
        x = np.arange(len(p))
        for taken in range(int(N)):
            first = np.maximum(n - x, 0) * odds
            second = np.maximum(M - n - (taken - x), 0.)
            both = first + second
            share = np.divide(first, both, out=np.zeros(len(p)), where=(both > 0) & (p > 0))
            up = p * share
            p = p * np.where(p > 0, second / np.where(both > 0, both, 1.), 0.)
            p[1:] += up[:-1]
        a, b = self._get_support(M, n, N, odds)
        with np.errstate(divide="ignore"):
            return a, np.log(p[int(a):int(b) + 1])


nchypergeom_wallenius = nchypergeom_wallenius_gen(name="nchypergeom_wallenius", longname="A Wallenius' noncentral hypergeometric", shapes="M, n, N, odds")


class skellam_gen(_Table):
    # the difference of two Poisson numbers: e^-(mu1 + mu2) (mu1/mu2)^(k/2) I_k(2 sqrt(mu1 mu2)), DLMF 10.32 and Skellam (1946)
    def _argcheck(self, mu1, mu2):
        return (mu1 > 0) & (mu2 > 0)

    def _logs(self, mu1, mu2):
        wide = _math.ceil(40 * _math.sqrt(mu1 + mu2) + 200)
        mid = _math.floor(mu1 - mu2)
        k = np.arange(mid - wide, mid + wide + 1.)
        z = 2 * _math.sqrt(mu1) * _math.sqrt(mu2)
        i = _sc.ive(np.abs(k), z)
        out = np.full(k.shape, -np.inf)
        good = i > 1e-280
        head = -(_math.sqrt(mu1) - _math.sqrt(mu2)) ** 2 + k / 2 * (_math.log(mu1) - _math.log(mu2))
        out[good] = head[good] + np.log(i[good])
        if not np.all(good):
            # (an order n so large that it underflows: from 100 on by Debye's expansion, DLMF 10.41.3, and below, where z is
            # small, by I_n's own series, DLMF 10.25.2)
            n = np.abs(k[~good])
            m = np.maximum(n, 100.)
            h = np.hypot(m, z)
            p = m / h
            v = p * p
            u = (p * (3 - 5 * v) / 24 / m, v * (81 + v * (385 * v - 462)) / 1152 / m ** 2,
                 p * v * (30375 + v * (-369603 + v * (765765 - 425425 * v))) / 414720 / m ** 3,
                 v * v * (4465125 + v * (-94121676 + v * (349922430 + v * (185910725 * v - 446185740)))) / 39813120 / m ** 4)
            mu = np.where(k[~good] > 0, mu1, mu2)                    # ((mu1/mu2)^(k/2) (z/2)^n = mu^n)
            far = m * (m / (h + z)) + m * np.log(2 * mu / (m + h)) - 0.5 * np.log(2 * np.pi * h) + np.log1p(sum(u))
            t = s = np.ones(n.shape)
            for j in range(1, 40):
                t = t * (min(z, 10.) / 2) ** 2 / (j * (n + j))
                s = s + t
            near = -z + n * np.log(mu) - _sc.gammaln(n + 1) + np.log(s)
            out[~good] = -(_math.sqrt(mu1) - _math.sqrt(mu2)) ** 2 + np.where(n < 100, near, far)
        return k[0], out

    def _stats(self, mu1, mu2):
        var = mu1 + mu2
        return mu1 - mu2, var, (mu1 - mu2) / np.sqrt(var ** 3), 1 / var

    def _rvs(self, mu1, mu2, size=None, random_state=None):
        x = random_state.poisson(mu1, size)
        return x - random_state.poisson(mu2, size)


skellam = skellam_gen(a=-np.inf, name="skellam", longname="A Skellam", shapes="mu1, mu2")


class poisson_binom_gen(_Table):
    # one argument p, whose last axis has the chance of each trial: inside, a shape for each trial
    def _parse(self, args, kwds, scale_ok=True):
        def parse(p, loc=0):
            return tuple(np.moveaxis(np.atleast_1d(np.asarray(p, dtype=float)), -1, 0)), loc, 1.0
        return parse(*args, **kwds)

    def _optional(self, args, value, default, name):
        if len(args) == 3:
            if value != default:
                raise TypeError("multiple values for argument '%s'" % name)
            return args[:-1], args[-1]
        return args, value

    def _argcheck(self, *args):
        p = np.stack(args, axis=0)
        return np.all((0 <= p) & (p <= 1), axis=0)

    def _get_support(self, *args):
        return 0, len(args)

    def _pmf(self, k, *args):
        return super()._pmf(k, *args)

    def _cdf(self, k, *args):
        return super()._cdf(k, *args)

    def expect(self, func=None, args=(), loc=0, lb=None, ub=None, conditional=False, maxcount=1000, tolerance=1e-10, chunksize=32):
        # args: the one argument p, or, from the law with p fixed, the chance of each trial; the whole sum
        if len(args) == 1 and np.ndim(args[0]):
            args = self._parse(args, {})[0]
        if any(np.ndim(p) for p in args):
            raise ValueError("poisson_binom.expect takes the chances of one law, a one-dimensional p.")
        args = [np.float64(p) for p in args]
        if not self._argcheck(*args) or loc != loc:
            return np.nan
        k = np.arange(len(args) + 1.) + loc
        k = k[(k >= (-np.inf if lb is None else lb)) & (k <= (np.inf if ub is None else ub))]
        w = self._pmf(k - loc, *args)
        value = np.sum((k if func is None else func(k)) * w)
        return value / np.sum(w) if conditional else value

    def _logs(self, *args):
        # one trial after another
        t = np.ones(1)
        for p in args:
            t = np.append(t * (1 - p), 0.) + np.append(0., t * p)
        with np.errstate(divide="ignore"):
            return 0, np.log(t)

    def _stats(self, *args):
        p = np.stack(args, axis=0)
        return (np.sum(p, axis=0), np.sum(p * (1 - p), axis=0)) + self._central(*args)[2:]

    def _rvs(self, *args, size=None, random_state=None):
        p = np.stack([np.broadcast_to(a, size) for a in args], axis=-1)
        return np.sum(random_state.binomial(1, p, p.shape), axis=-1)


poisson_binom = poisson_binom_gen(name="poisson_binom", longname="A Poisson binomial", shapes="p")
