# Adapted from SciPy 1.18.1, scipy/stats/_continuous_distns.py (BSD 3-Clause; Copyright (c) 2001-2002 Enthought, Inc. 2003,
# SciPy Developers; see NOTICE.md): each class X_gen below is that file's class of the same name, without its docstring and
# its own fit(), on this library's rv_continuous.  What stands under "own" in a class is written here, not SciPy's: the
# tails and quantiles computed from the side where they are small, so that they keep their digits there.
"""58 more continuous laws of scipy.stats, loaded when one of them is first asked for"""
import math as _math
import warnings
import numpy as np
import scipy.special as _sc
from scipy.stats import rv_continuous, gamma, cauchy, chi2, norm, _gamma_gen as gamma_gen
_EULER = 0.5772156649015329
_ZETA3 = 1.2020569031595942
_MEAN_LOG, _MEAN_LOG_LOG = 0.596347362323194074, -0.897309993998158188  # (the means of log(1 + E) and log(log(1 + E)), E exponential: mpmath)
_XMIN = 2.2250738585072014e-308
_LOGXMIN = _math.log(_XMIN)
_SQRT_2_OVER_PI = 0.7978845608028654
_LOG_SQRT_2_OVER_PI = -0.22579135264472744
_norm_pdf = lambda x: np.exp(-x**2/2.0) / _math.sqrt(2*_math.pi)
_norm_logpdf = lambda x: -x**2 / 2.0 - _math.log(_math.sqrt(2*_math.pi))
_norm_cdf = lambda x: _sc.ndtr(x)
_norm_logcdf = lambda x: _sc.log_ndtr(x)
_norm_ppf = lambda q: _sc.ndtri(q)
_norm_sf = lambda x: _sc.ndtr(-x)
_norm_isf = lambda q: -_sc.ndtri(q)


def _pow1pm1(x, y):
    return np.expm1(_sc.xlog1py(y, x))


def _lognorm_logpdf(x, s):
    return -np.log(x)**2 / (2*s**2) - np.log(s*x*np.sqrt(2*np.pi))


def _where(cond, args, f, g=None, fill_value=None):
    args = args if isinstance(args, tuple) else (args,)
    cond, *args = np.broadcast_arrays(cond, *args)
    out = np.full(cond.shape, np.nan if fill_value is None else fill_value, dtype=float)
    if np.any(cond):
        out[cond] = f(*[a[cond] for a in args])
    if g is not None and not np.all(cond):
        out[~cond] = g(*[a[~cond] for a in args])
    return out


def _select(conds, fs, args, default=np.nan):
    args = np.broadcast_arrays(*args)
    out = np.full(args[0].shape, default, dtype=float)
    left = np.ones(args[0].shape, dtype=bool)
    for c, f in zip(conds, fs):
        c = np.broadcast_to(c, left.shape) & left
        if np.any(c):
            out[c] = f(*[a[c] for a in args])
        left = left & ~c
    return out


class beta:
    # the beta law's functions on [0, 1], for rdist and betaprime
    _logpdf = lambda x, a, b: _sc.xlog1py(b - 1, -x) + _sc.xlogy(a - 1, x) - _sc.betaln(a, b)
    _cdf = lambda x, a, b: _sc.betainc(a, b, x)
    _sf = lambda x, a, b: _sc.betaincc(a, b, x)
    _ppf = lambda q, a, b: _sc.betaincinv(a, b, q)


def _fit_start(dist, data, shapes):
    from _scipy_rv import fit_start
    return fit_start(dist, data, shapes)


def _fit(dist, data, args, kwds):
    # (SciPy's _call_super_mom: the laws' own fits are for the maximum likelihood)
    import _scipy_laws_fit
    own = _scipy_laws_fit._general if kwds.get('method', 'mle').lower() == 'mm' else getattr(_scipy_laws_fit, dist.name)
    return own(dist, data, *args, **kwds)


def _scaled_exp1(x):
    # x e^x E1(x); above 50 by its asymptotic series, DLMF 6.12.1, as e^x overflows (19!/50^19 is below the rounding)
    x = np.asarray(x, dtype=float)
    t = -1 / np.maximum(x, 50.)
    far = 1.
    for k in range(18, 0, -1):
        far = 1 + k * t * far
    near = np.minimum(x, 50.)
    return np.where(x > 50, far, near * np.exp(near) * _sc.exp1(near))


def _log1mexp(u):
    # log(1 - e^u), u <= 0
    return np.where(u > -0.6931471805599453, np.log(-np.expm1(u)), np.log1p(-np.exp(u)))


def _softplus(u):
    # log(1 + e^u)
    return np.logaddexp(0., u)


def _logexpm1(t):
    # log(e^t - 1), t > 0
    return t + _log1mexp(-t)


def _log_ratio(a, b):
    # log(b/a), 0 < a <= b, also where they are close, or b/a overflows
    return np.where(b < 2 * a, np.log1p((b - a) / a), np.log(b) - np.log(a))


def _grown(r, L, b):
    # (e^(b r) - 1)/(e^(b L) - 1), 0 <= r <= L
    return np.where(b > 0, np.exp(-b * (L - r)) * np.expm1(-b * r) / np.expm1(-b * L), np.expm1(b * r) / np.expm1(b * L))


def _gamma_root(q, a, power, inv, lower):
    # y^power, y the quantile inv(a, q) of the gamma law; its lower one underflows for small a, where y^a = q Gamma(a + 1)
    y = inv(a, q)
    p = np.exp((np.log(q if lower else 1 - q) + _sc.gammaln(a + 1)) / a * power)
    return np.where(y < 1e-280, p, y ** power)


def _gamma_low(a, x, c):
    # the lower gamma law at y = x^c, also where y underflows: there y^a/Gamma(a + 1)
    y = x ** c
    return np.where(y < 1e-280, np.exp(_sc.xlogy(a * c, x) - _sc.gammaln(a + 1)), _sc.gammainc(a, y))


def _norm_ppf_log(t):
    # the normal quantile of e^t, t <= 0; below e^-600 by Newton's steps on log Phi from -sqrt(-2 t)
    x = np.where(t > -1e-3, -_sc.ndtri(-np.expm1(t)), _sc.ndtri(np.exp(np.maximum(t, -600.))))
    far = t < -600
    if np.any(far):
        x = np.where(far, -np.sqrt(-2 * np.where(far, t, -1.)), x)
        for _ in range(6):
            # (Phi(x)/phi(x) = sqrt(pi/2) erfcx(-x/sqrt 2))
            m = np.sqrt(np.pi / 2) * _sc.erfcx(np.where(far, -x, 0.) / np.sqrt(2))
            x = np.where(far, x - (_sc.log_ndtr(x) - t) * m, x)
    return x


def _draw_chi2(df, size, random_state):
    return 2 * random_state.standard_gamma(df / 2, size=size)


def _draw_beta(a, size, random_state):
    # the beta law with both shapes a, as NumPy's RandomState.beta draws it (legacy-distributions.c, BSD 3-Clause): from two
    # gamma numbers, or for a <= 1 by Joehnk's rejection from pairs of uniform ones
    shape = np.shape(a) if size is None else size if isinstance(size, tuple) else (size,)
    out = np.empty(shape)
    for i, a in enumerate(np.broadcast_to(a, shape).ravel()):
        if a > 1:
            x, y = random_state.standard_gamma(a, size=2)
        else:
            while True:
                u, v = random_state.uniform(size=2)
                x, y = u ** (1 / a), v ** (1 / a)
                if x + y <= 1 and u + v > 0:
                    break
            if x + y == 0:
                x, y = np.log(u) / a, np.log(v) / a
                top = max(x, y)
                x, y = np.exp(x - top), np.exp(y - top)
        out.flat[i] = x / (x + y)
    return out


def _strip(a, h):
    # Phi(a) - Phi(a - h), h >= 0: narrow strips by Gauss-Legendre's rule, as the difference would cancel
    a, h = np.broadcast_arrays(np.asarray(a, dtype=float), h)
    t, w = np.polynomial.legendre.leggauss(16)
    t = (t + 1) / 2
    thin = h < 1
    d = np.where(thin, h, 0.)
    part = d * np.sum(w / 2 * _norm_pdf(a[..., None] - d[..., None] * t), axis=-1)
    return np.where(thin, part, np.where(a - h > 0, _sc.ndtr(h - a) - _sc.ndtr(-a), _sc.ndtr(a) - _sc.ndtr(a - h)))


def _power_ppf(q, c):
    # z with Phi(-z)^c = 1 - q, by whichever of Phi(-z) and Phi(z) is the smaller
    u = np.log1p(-q) / c
    return np.where(u < -0.6931471805599453, -_norm_ppf_log(u), _sc.ndtri(-np.expm1(u)))


def _power_line(c, s):
    # points and weights for integrals over the density c phi(z) Phi(-z)^(c - 1) times e^(s z): it is smooth and falls like
    # e^(-min(c, 1) z^2/2) or faster, so the trapezoidal rule on the line is exact to rounding
    w = 1 / np.sqrt(np.minimum(c, 1.))
    top = s / np.minimum(c, 1.) + 14 * w
    z = np.linspace(-14 - 3 * np.sqrt(np.log1p(c)), top, 2001)
    logf = np.log(c) + _norm_logpdf(z) + (c - 1) * _norm_logcdf(-z)
    return z, logf, (z[1] - z[0]) * np.exp(logf + s * z)


def _power_gap(a, b, c):
    # b^c - a^c, 0 <= a <= b, also where they are close
    def f(a, b, c):
        A, B = a ** c, b ** c
        close = _where(a > 0, (a, b, c), lambda a, b, c: np.expm1(c * np.log1p((b - a) / a)), lambda a, b, c: 0 * b)
        apart = (B > 2 * A) | (A == 0)
        return np.where(a == b, 0., np.where(apart | (A == np.inf), B, A * close) - np.where(apart, A, 0.))
    with np.errstate(all="ignore"):
        return f(*np.broadcast_arrays(a, b, c))


class alpha_gen(rv_continuous):
    _support_mask = rv_continuous._open_support_mask

    def _pdf(self, x, a):
        return 1.0 / x ** 2 / _norm_cdf(a) * _norm_pdf(a - 1.0 / x)

    def _logpdf(self, x, a):
        return -2 * np.log(x) + _norm_logpdf(a - 1.0 / x) - np.log(_norm_cdf(a))

    def _cdf(self, x, a):
        return _norm_cdf(a - 1.0 / x) / _norm_cdf(a)

    def _ppf(self, q, a):
        return 1.0 / np.asarray(a - _norm_ppf(q * _norm_cdf(a)))

    def _stats(self, a):
        return [np.inf] * 2 + [np.nan] * 2

    # own:
    def _munp(self, n, a):
        return np.where(n > 0, np.inf, np.ones(np.shape(a)))

    def _sf(self, x, a):
        return _strip(a, 1 / x) / _sc.ndtr(a)

    def _isf(self, q, a):
        # (h = 1/x takes away the mass q Phi(a) from Phi(a).  Above it, Phi(h - a) is a sum without cancelling, unless q is
        # much smaller than Phi(-a): then Newton's steps on the narrow strip)
        want = q * _sc.ndtr(a)
        rest = _sc.ndtr(-a)
        thin = want < 0.1 * rest
        h = np.where(thin, want / np.where(thin, _norm_pdf(a), 1.), a + _sc.ndtri(rest + want))
        for _ in range(8):
            h = np.where(thin, np.maximum(h - (_strip(a, h) - want) / np.where(thin, _norm_pdf(a - h), 1.), h / 4), h)
        return 1 / h

alpha = alpha_gen(a=0.0, name='alpha')


class anglit_gen(rv_continuous):
    def _pdf(self, x):
        return np.cos(2 * x)

    def _ppf(self, q):
        return np.arcsin(np.sqrt(q)) - np.pi / 4

    def _stats(self):
        return (0.0, np.pi * np.pi / 16 - 0.5, 0.0, -2 * (np.pi ** 4 - 96) / (np.pi * np.pi - 8) ** 2)

    def _entropy(self):
        return 1 - np.log(2)

    # own:
    def _cdf(self, x):
        # (the angle from the end; pi/4 is its float and 3.06e-17)
        return np.sin((x + _math.pi / 4) + 3.061616997868383e-17) ** 2

    def _sf(self, x):
        return self._cdf(-x)

    def _isf(self, q):
        return -self._ppf(q)

anglit = anglit_gen(a=-np.pi / 4, b=np.pi / 4, name='anglit')


class arcsine_gen(rv_continuous):
    def _pdf(self, x):
        with np.errstate(divide='ignore'):
            return 1.0 / np.pi / np.sqrt(x * (1 - x))

    def _cdf(self, x):
        return 2.0 / np.pi * np.arcsin(np.sqrt(x))

    def _ppf(self, q):
        return np.sin(np.pi / 2.0 * q) ** 2.0

    def _stats(self):
        mu = 0.5
        mu2 = 1.0 / 8
        g1 = 0
        g2 = -3.0 / 2.0
        return (mu, mu2, g1, g2)

    def _entropy(self):
        return -0.24156447527049044

arcsine = arcsine_gen(a=0.0, b=1.0, name='arcsine')


class bradford_gen(rv_continuous):
    def _pdf(self, x, c):
        return c / (c * x + 1.0) / np.log1p(c)

    def _cdf(self, x, c):
        return np.log1p(c * x) / np.log1p(c)

    def _ppf(self, q, c):
        return np.expm1(q * np.log1p(c)) / c

    def _entropy(self, c):
        k = np.log1p(c)
        return k / 2.0 - np.log(c / k)

    # own:
    def _sf(self, x, c):
        return np.log1p(c * (1 - x) / (1 + c * x)) / np.log1p(c)

    def _isf(self, q, c):
        return np.minimum((np.expm1(-q * np.log1p(c)) * (1 + c) + c) / c, 1.)

bradford = bradford_gen(a=0.0, b=1.0, name='bradford')


class burr_gen(rv_continuous):
    def _stats(self, c, d):
        nc = np.arange(1, 5).reshape(4, 1) / c
        e1, e2, e3, e4 = _sc.beta(d + nc, 1.0 - nc) * d
        # (the mean is infinite for c <= 1, the variance for c <= 2)
        mu = np.where(c > 1.0, e1, np.where(c <= 1, np.inf, np.nan))
        mu2_if_c = e2 - mu ** 2
        mu2 = np.where(c > 2.0, mu2_if_c, np.where(c <= 2, np.inf, np.nan))
        g1 = _where(c > 3.0, (e1, e2, e3, mu2_if_c), lambda e1, e2, e3, mu2_if_c: (e3 - 3 * e2 * e1 + 2 * e1 ** 3) / np.sqrt(mu2_if_c ** 3), fill_value=np.nan)
        g2 = _where(c > 4.0, (e1, e2, e3, e4, mu2_if_c), lambda e1, e2, e3, e4, mu2_if_c: (e4 - 4 * e3 * e1 + 6 * e2 * e1 ** 2 - 3 * e1 ** 4) / mu2_if_c ** 2 - 3, fill_value=np.nan)
        if np.ndim(c) == 0:
            return (mu.item(), mu2.item(), g1.item(), g2.item())
        return (mu, mu2, g1, g2)

    def _munp(self, n, c, d):

        def __munp(n, c, d):
            nc = 1.0 * n / c
            return d * _sc.beta(1.0 - nc, d + nc)
        n, c, d = (np.asarray(n), np.asarray(c), np.asarray(d))
        return _where(c > n, (n, c, d), __munp, fill_value=np.inf)

    # own:
    def _cdf(self, x, c, d):
        return np.exp(self._logcdf(x, c, d))

    def _sf(self, x, c, d):
        return -np.expm1(self._logcdf(x, c, d))

    def _logsf(self, x, c, d):
        return _log1mexp(self._logcdf(x, c, d))

    def _ppf(self, q, c, d):
        u = np.log(q) / d
        return np.exp((u - _log1mexp(u)) / c)

    def _logpdf(self, x, c, d):
        return _where(x == 0, (x, c, d), lambda x, c, d: np.log(c) + np.log(d) + _sc.xlogy(c * d - 1, x),
                      lambda x, c, d: np.log(c) + np.log(d) - (c + 1) * np.log(x) - (d + 1) * _softplus(-c * np.log(x)))

    def _pdf(self, x, c, d):
        return np.exp(self._logpdf(x, c, d))

    def _logcdf(self, x, c, d):
        return -d * _softplus(-c * np.log(x))

    def _isf(self, q, c, d):
        return np.exp(-_logexpm1(-np.log1p(-q) / d) / c)

burr = burr_gen(a=0.0, name='burr')


class burr12_gen(rv_continuous):
    def _pdf(self, x, c, d):
        return np.exp(self._logpdf(x, c, d))

    def _cdf(self, x, c, d):
        return -np.expm1(self._logsf(x, c, d))

    def _sf(self, x, c, d):
        return np.exp(self._logsf(x, c, d))

    def _munp(self, n, c, d):

        def moment_if_exists(n, c, d):
            nc = 1.0 * n / c
            return d * _sc.beta(1.0 + nc, d - nc)
        return _where(c * d > n, (n, c, d), moment_if_exists, fill_value=np.inf)

    # own:
    def _logcdf(self, x, c, d):
        return _log1mexp(self._logsf(x, c, d))

    def _logpdf(self, x, c, d):
        return np.log(c) + np.log(d) + _sc.xlogy(c - 1, x) - (d + 1) * _softplus(c * np.log(x))

    def _logsf(self, x, c, d):
        return -d * _softplus(c * np.log(x))

    def _ppf(self, q, c, d):
        return np.exp(_logexpm1(-np.log1p(-q) / d) / c)

    def _isf(self, q, c, d):
        return np.exp(_logexpm1(-np.log(q) / d) / c)

burr12 = burr12_gen(a=0.0, name='burr12')


class dweibull_gen(rv_continuous):
    def _pdf(self, x, c):
        ax = abs(x)
        Px = c / 2.0 * ax ** (c - 1.0) * np.exp(-ax ** c)
        return Px

    def _logpdf(self, x, c):
        ax = abs(x)
        return np.log(c) - np.log(2.0) + _sc.xlogy(c - 1.0, ax) - ax ** c

    def _cdf(self, x, c):
        Cx1 = 0.5 * np.exp(-abs(x) ** c)
        return np.where(x > 0, 1 - Cx1, Cx1)

    def _ppf(self, q, c):
        fac = 2.0 * np.where(q <= 0.5, q, 1.0 - q)
        fac = np.power(-np.log(fac), 1.0 / c)
        return np.where(q > 0.5, fac, -fac)

    def _sf(self, x, c):
        half_weibull_min_sf = 0.5 * np.exp(-np.abs(x) ** c)
        return np.where(x > 0, half_weibull_min_sf, 1 - half_weibull_min_sf)

    def _isf(self, q, c):
        double_q = 2.0 * np.where(q <= 0.5, q, 1.0 - q)
        weibull_min_isf = (-np.log(double_q)) ** (1 / c)
        return np.where(q > 0.5, -weibull_min_isf, weibull_min_isf)

    def _munp(self, n, c):
        return (1 - n % 2) * _sc.gamma(1.0 + 1.0 * n / c)

    def _stats(self, c):
        return (0, None, 0, None)

    def _entropy(self, c):
        h = -_EULER / c - np.log(c) + _EULER + 1 - np.log(0.5)
        return h

    # own:
    def _rvs(self, c, size=None, random_state=None):
        u = random_state.uniform(size=size)
        w = (-np.log1p(-random_state.uniform(size=size))) ** (1 / c)
        return np.where(u >= 0.5, w, -w)

dweibull = dweibull_gen(name='dweibull')


class exponpow_gen(rv_continuous):
    def _pdf(self, x, b):
        return np.exp(self._logpdf(x, b))

    def _logpdf(self, x, b):
        xb = x ** b
        f = 1 + np.log(b) + _sc.xlogy(b - 1.0, x) + xb - np.exp(xb)
        return f

    def _cdf(self, x, b):
        return -np.expm1(-np.expm1(x ** b))

    def _sf(self, x, b):
        return np.exp(-np.expm1(x ** b))

    def _isf(self, x, b):
        return np.log1p(-np.log(x)) ** (1.0 / b)

    def _ppf(self, q, b):
        return pow(np.log1p(-np.log1p(-q)), 1.0 / b)

    def _entropy(self, b):
        # (x^b = log(1 + E), E exponential: the numbers are the means of log(x^b) and of x^b)
        return -np.log(b) - (1 - 1 / b) * _MEAN_LOG_LOG + (1 - _MEAN_LOG)

exponpow = exponpow_gen(a=0.0, name='exponpow')


class exponweib_gen(rv_continuous):
    def _pdf(self, x, a, c):
        return np.exp(self._logpdf(x, a, c))

    def _logpdf(self, x, a, c):
        negxc = -x ** c
        exm1c = -np.expm1(negxc)
        logp = np.log(a) + np.log(c) + _sc.xlogy(a - 1.0, exm1c) + negxc + _sc.xlogy(c - 1.0, x)
        # (near 0 the density is a c x^(a c - 1))
        return np.where(x == 0, _sc.xlogy(a * c - 1.0, 0.0) + np.log(a * c), logp)

    def _cdf(self, x, a, c):
        exm1c = -np.expm1(-x ** c)
        return exm1c ** a

    def _sf(self, x, a, c):
        # (1 - (1 - e^-x^c)^a, by the smaller of e^-x^c and its complement)
        t = x ** c
        with np.errstate(divide="ignore"):
            return np.where(t < 0.6931471805599453, -np.expm1(a * np.log(-np.expm1(-t))), -_pow1pm1(-np.exp(-t), a))

    def _isf(self, p, a, c):
        return self._upper(np.log1p(-p) / a, c)

    # own:
    def _ppf(self, q, a, c):
        return self._upper(np.log(q) / a, c)

    def _upper(self, u, c):
        # x with log(1 - e^-x^c) = u
        with np.errstate(divide="ignore"):
            return np.exp(np.where(u < -37, u, np.log(-np.where(u > -0.6931471805599453, np.log(-np.expm1(u)), np.log1p(-np.exp(u))))) / c)

exponweib = exponweib_gen(a=0.0, name='exponweib')


class fatiguelife_gen(rv_continuous):
    _support_mask = rv_continuous._open_support_mask

    def _rvs(self, c, size=None, random_state=None):
        z = random_state.standard_normal(size)
        x = 0.5 * c * z
        x2 = x * x
        t = 1.0 + 2 * x2 + 2 * x * np.sqrt(1 + x2)
        return t

    def _pdf(self, x, c):
        return np.exp(self._logpdf(x, c))

    def _logpdf(self, x, c):
        return np.log(x + 1) - (x - 1) ** 2 / (2.0 * x * c ** 2) - np.log(2 * c) - 0.5 * (np.log(2 * np.pi) + 3 * np.log(x))

    def _cdf(self, x, c):
        return _norm_cdf(1.0 / c * (np.sqrt(x) - 1.0 / np.sqrt(x)))

    def _sf(self, x, c):
        return _norm_sf(1.0 / c * (np.sqrt(x) - 1.0 / np.sqrt(x)))

    def _stats(self, c):
        c2 = c * c
        mu = c2 / 2.0 + 1.0
        den = 5.0 * c2 + 4.0
        mu2 = c2 * den / 4.0
        g1 = 4 * c * (11 * c2 + 6.0) / np.power(den, 1.5)
        g2 = 6 * c2 * (93 * c2 + 40.0) / den ** 2.0
        return (mu, mu2, g1, g2)

    # own:
    def _root(self, t):
        # the square of t + sqrt(t^2 + 1), t = c z/2
        r = np.abs(t) + np.sqrt(t * t + 1)
        return np.where(t < 0, 1 / r, r) ** 2

    def _ppf(self, q, c):
        return self._root(c * _norm_ppf(q) / 2)

    def _isf(self, q, c):
        return self._root(-c * _norm_ppf(q) / 2)

fatiguelife = fatiguelife_gen(a=0.0, name='fatiguelife')


class fisk_gen(burr_gen):
    def _pdf(self, x, c):
        return burr._pdf(x, c, 1.0)

    def _cdf(self, x, c):
        return burr._cdf(x, c, 1.0)

    def _sf(self, x, c):
        return burr._sf(x, c, 1.0)

    def _logpdf(self, x, c):
        return burr._logpdf(x, c, 1.0)

    def _logcdf(self, x, c):
        return burr._logcdf(x, c, 1.0)

    def _logsf(self, x, c):
        return burr._logsf(x, c, 1.0)

    def _ppf(self, x, c):
        return burr._ppf(x, c, 1.0)

    def _isf(self, q, c):
        return burr._isf(q, c, 1.0)

    def _munp(self, n, c):
        return burr._munp(n, c, 1.0)

    def _stats(self, c):
        return burr._stats(c, 1.0)

    def _entropy(self, c):
        return 2 - np.log(c)

fisk = fisk_gen(a=0.0, name='fisk')


class foldcauchy_gen(rv_continuous):
    def _argcheck(self, c):
        return c >= 0

    def _pdf(self, x, c):
        return 1.0 / np.pi * (1.0 / (1 + (x - c) ** 2) + 1.0 / (1 + (x + c) ** 2))

    def _stats(self, c):
        return (np.inf, np.inf, np.nan, np.nan)

    # own:
    def _rvs(self, c, size=None, random_state=None):
        return np.abs(c + cauchy._ppf(random_state.uniform(size=size)))
    # (tan(pi cdf) = 2 x/(1 + c^2 - x^2), by the sum of the two arctangents)
    def _cdf(self, x, c):
        return np.arctan2(2 * x, 1 + c * c - x * x) / np.pi

    def _sf(self, x, c):
        return np.arctan2(2 / x, 1 - (1 + c * c) / x / x) / np.pi

    def _ppf(self, q, c):
        return np.where(q <= 0.5, self._low(q, c), self._high(1 - q, c))

    def _isf(self, q, c):
        return np.where(q <= 0.5, self._high(q, c), self._low(1 - q, c))

    def _low(self, q, c):
        t, k = np.tan(np.pi * q), 1 + c * c
        return t * k / (1 + np.sqrt(1 + t * t * k))

    def _high(self, q, c):
        t = np.tan(np.pi * q)
        return (1 + np.sqrt(1 + t * t * (1 + c * c))) / t

foldcauchy = foldcauchy_gen(a=0.0, name='foldcauchy')


class genhalflogistic_gen(rv_continuous):
    def _get_support(self, c):
        return (self.a, 1.0 / c)

    def _entropy(self, c):
        return 2 - (2 * c + 1) * np.log(2)

    # own:
    def _pdf(self, x, c):
        y = np.log1p(-c * x) / c
        # (y is -inf at 1/c, the end of the support)
        return 2 * np.exp(np.where(c == 1, 0., y * (1 - c))) / (1 + np.exp(y)) ** 2

    def _cdf(self, x, c):
        return np.tanh(-np.log1p(-c * x) / c / 2)

    def _sf(self, x, c):
        return 2 * _sc.expit(np.log1p(-c * x) / c)

    def _ppf(self, q, c):
        return -np.expm1(-2 * c * np.arctanh(q)) / c

    def _isf(self, q, c):
        return -np.expm1(c * np.log(q / (2 - q))) / c

genhalflogistic = genhalflogistic_gen(a=0.0, name='genhalflogistic')


class genlogistic_gen(rv_continuous):
    def _pdf(self, x, c):
        return np.exp(self._logpdf(x, c))

    def _logpdf(self, x, c):
        mult = -(c - 1) * (x < 0) - 1
        absx = np.abs(x)
        return np.log(c) + mult * absx - (c + 1) * np.log1p(np.exp(-absx))

    def _sf(self, x, c):
        return -np.expm1(self._logcdf(x, c))

    def _stats(self, c):
        mu = _EULER + _sc.psi(c)
        mu2 = np.pi * np.pi / 6.0 + _sc.zeta(2, c)
        g1 = -2 * _sc.zeta(3, c) + 2 * _ZETA3
        g1 /= np.power(mu2, 1.5)
        g2 = np.pi ** 4 / 15.0 + 6 * _sc.zeta(4, c)
        g2 /= mu2 ** 2.0
        return (mu, mu2, g1, g2)

    def _entropy(self, c):
        return _where(c < 8000000.0, c, lambda c: -np.log(c) + _sc.psi(c + 1) + _EULER + 1, lambda c: 1 / (2 * c) + _EULER + 1)

    # own:
    def _cdf(self, x, c):
        return np.exp(self._logcdf(x, c))

    def _logcdf(self, x, c):
        return -c * _softplus(-x)

    def _ppf(self, q, c):
        return -_logexpm1(-np.log(q) / c)

    def _isf(self, q, c):
        return -_logexpm1(-np.log1p(-q) / c)

genlogistic = genlogistic_gen(name='genlogistic')


class gibrat_gen(rv_continuous):
    _support_mask = rv_continuous._open_support_mask

    def _rvs(self, size=None, random_state=None):
        return np.exp(random_state.standard_normal(size))

    def _pdf(self, x):
        return np.exp(self._logpdf(x))

    def _logpdf(self, x):
        return _lognorm_logpdf(x, 1.0)

    def _cdf(self, x):
        return _norm_cdf(np.log(x))

    def _ppf(self, q):
        return np.exp(_norm_ppf(q))

    def _sf(self, x):
        return _norm_sf(np.log(x))

    def _isf(self, p):
        return np.exp(_norm_isf(p))

    def _stats(self):
        p = np.e
        mu = np.sqrt(p)
        mu2 = p * (p - 1)
        g1 = np.sqrt(p - 1) * (2 + p)
        g2 = np.polyval([1, 2, 3, 0, -6.0], p)
        return (mu, mu2, g1, g2)

    def _entropy(self):
        return 0.5 * np.log(2 * np.pi) + 0.5

gibrat = gibrat_gen(a=0.0, name='gibrat')


class gompertz_gen(rv_continuous):
    def _pdf(self, x, c):
        return np.exp(self._logpdf(x, c))

    def _logpdf(self, x, c):
        return np.log(c) + x - c * np.expm1(x)

    def _cdf(self, x, c):
        return -np.expm1(-c * np.expm1(x))

    def _ppf(self, q, c):
        return np.log1p(-1.0 / c * np.log1p(-q))

    def _sf(self, x, c):
        return np.exp(-c * np.expm1(x))

    def _isf(self, p, c):
        return np.log1p(-np.log(p) / c)

    def _entropy(self, c):
        return 1.0 - np.log(c) - _scaled_exp1(c) / c

gompertz = gompertz_gen(a=0.0, name='gompertz')


class halfcauchy_gen(rv_continuous):
    def _pdf(self, x):
        return 2.0 / np.pi / (1.0 + x * x)

    def _logpdf(self, x):
        return np.log(2.0 / np.pi) - np.log1p(x * x)

    def _cdf(self, x):
        return 2.0 / np.pi * np.arctan(x)

    def _ppf(self, q):
        return np.tan(np.pi / 2 * q)

    def _sf(self, x):
        return 2.0 / np.pi * np.arctan2(1, x)

    def _isf(self, p):
        return 1.0 / np.tan(np.pi * p / 2)

    def _stats(self):
        return (np.inf, np.inf, np.nan, np.nan)

    def _entropy(self):
        return np.log(2 * np.pi)

    def fit(self, data, *args, **kwds):
        return _fit(self, data, args, kwds)

halfcauchy = halfcauchy_gen(a=0.0, name='halfcauchy')


class halflogistic_gen(rv_continuous):
    def _pdf(self, x):
        return np.exp(self._logpdf(x))

    def _logpdf(self, x):
        return np.log(2) - x - 2.0 * np.log1p(np.exp(-x))

    def _cdf(self, x):
        return np.tanh(x / 2.0)

    def _ppf(self, q):
        return 2 * np.arctanh(q)

    def _sf(self, x):
        return 2 * _sc.expit(-x)

    def _isf(self, q):
        return _where(q < 0.5, q, lambda q: -_sc.logit(0.5 * q), lambda q: 2 * np.arctanh(1 - q))

    def _munp(self, n):
        if n == 0:
            return 1
        if n == 1:
            return 2 * np.log(2)
        if n == 2:
            return np.pi * np.pi / 3.0
        if n == 3:
            return 9 * _ZETA3
        if n == 4:
            return 7 * np.pi ** 4 / 15.0
        return 2 * (1 - pow(2.0, 1 - n)) * _sc.gamma(n + 1) * _sc.zeta(n, 1)

    def _entropy(self):
        return 2 - np.log(2)

    def fit(self, data, *args, **kwds):
        return _fit(self, data, args, kwds)

halflogistic = halflogistic_gen(a=0.0, name='halflogistic')


class hypsecant_gen(rv_continuous):
    def _pdf(self, x):
        return 1.0 / (np.pi * np.cosh(x))

    def _cdf(self, x):
        return 2.0 / np.pi * np.arctan(np.exp(x))

    def _ppf(self, q):
        return np.log(np.tan(np.pi * q / 2.0))

    def _sf(self, x):
        return 2.0 / np.pi * np.arctan(np.exp(-x))

    def _isf(self, q):
        return -np.log(np.tan(np.pi * q / 2.0))

    def _stats(self):
        return (0, np.pi * np.pi / 4, 0, 2)

    def _entropy(self):
        return np.log(2 * np.pi)

hypsecant = hypsecant_gen(name='hypsecant')


class invweibull_gen(rv_continuous):
    _support_mask = rv_continuous._open_support_mask

    def _pdf(self, x, c):
        xc1 = np.power(x, -c - 1.0)
        xc2 = np.power(x, -c)
        xc2 = np.exp(-xc2)
        return c * xc1 * xc2

    def _cdf(self, x, c):
        xc1 = np.power(x, -c)
        return np.exp(-xc1)

    def _sf(self, x, c):
        return -np.expm1(-x ** (-c))

    def _ppf(self, q, c):
        return np.power(-np.log(q), -1.0 / c)

    def _isf(self, p, c):
        return (-np.log1p(-p)) ** (-1 / c)

    def _munp(self, n, c):
        # (infinite from order c on, where the gamma function's formula goes on with finite values)
        return _where(n < c, (c,), lambda c: _sc.gamma(1 - n / c), fill_value=np.inf)

    def _entropy(self, c):
        return 1 + _EULER + _EULER / c - np.log(c)

    def _fitstart(self, data):
        return _fit_start(self, data, (2.0,))

invweibull = invweibull_gen(a=0, name='invweibull')


class johnsonsb_gen(rv_continuous):
    _support_mask = rv_continuous._open_support_mask

    def _argcheck(self, a, b):
        return (b > 0) & (a == a)

    def _pdf(self, x, a, b):
        trm = _norm_pdf(a + b * _sc.logit(x))
        return b * 1.0 / (x * (1 - x)) * trm

    def _cdf(self, x, a, b):
        return _norm_cdf(a + b * _sc.logit(x))

    def _ppf(self, q, a, b):
        return _sc.expit(1.0 / b * (_norm_ppf(q) - a))

    def _sf(self, x, a, b):
        return _norm_sf(a + b * _sc.logit(x))

    def _isf(self, q, a, b):
        return _sc.expit(1.0 / b * (_norm_isf(q) - a))

    def _entropy(self, a, b):
        # (x = 1/(1 + e^-y), y = (z - a)/b, z normal: the normal law's entropy - log(b) + E log(x (1 - x)), by the trapezoidal
        # rule; for small b that mean is -E|y| less what the bend at y = 0 adds)
        def one(a, b):
            if b < 1e-3:
                mean = 2 * _norm_pdf(a) + a * _sc.erf(a / np.sqrt(2))
                return -mean / b - _norm_pdf(a) * b * np.pi ** 2 / 3
            h = min(0.25, b / 2)
            z = h * np.arange(-_math.ceil(39 / h), _math.ceil(39 / h) + 1)
            y = np.abs(z - a) / b
            return -h * np.sum(_norm_pdf(z) * (y + 2 * np.log1p(np.exp(-y))))
        return norm._entropy() - np.log(b) + np.vectorize(one, otypes=[float])(a, b)

johnsonsb = johnsonsb_gen(a=0.0, b=1.0, name='johnsonsb')


class johnsonsu_gen(rv_continuous):
    def _argcheck(self, a, b):
        return (b > 0) & (a == a)

    def _pdf(self, x, a, b):
        x2 = x * x
        trm = _norm_pdf(a + b * np.arcsinh(x))
        return b * 1.0 / np.sqrt(x2 + 1.0) * trm

    def _cdf(self, x, a, b):
        return _norm_cdf(a + b * np.arcsinh(x))

    def _ppf(self, q, a, b):
        return np.sinh((_norm_ppf(q) - a) / b)

    def _sf(self, x, a, b):
        return _norm_sf(a + b * np.arcsinh(x))

    def _isf(self, x, a, b):
        return np.sinh((_norm_isf(x) - a) / b)

    def _stats(self, a, b, moments='mv'):
        mu, mu2, g1, g2 = (None, None, None, None)
        bn2 = b ** (-2.0)
        expbn2 = np.exp(bn2)
        a_b = a / b
        if 'm' in moments:
            mu = -expbn2 ** 0.5 * np.sinh(a_b)
        if 'v' in moments:
            mu2 = 0.5 * np.expm1(bn2) * (expbn2 * np.cosh(2 * a_b) + 1)
        if 's' in moments:
            t1 = expbn2 ** 0.5 * np.expm1(bn2) ** 0.5
            t2 = 3 * np.sinh(a_b)
            t3 = expbn2 * (expbn2 + 2) * np.sinh(3 * a_b)
            denom = np.sqrt(2) * (1 + expbn2 * np.cosh(2 * a_b)) ** (3 / 2)
            g1 = -t1 * (t2 + t3) / denom
        if 'k' in moments:
            t1 = 3 + 6 * expbn2
            t2 = 4 * expbn2 ** 2 * (expbn2 + 2) * np.cosh(2 * a_b)
            t3 = expbn2 ** 2 * np.cosh(4 * a_b)
            t4 = -3 + 3 * expbn2 ** 2 + 2 * expbn2 ** 3 + expbn2 ** 4
            denom = 2 * (1 + expbn2 * np.cosh(2 * a_b)) ** 2
            g2 = (t1 + t2 + t3 * t4) / denom - 3
        return (mu, mu2, g1, g2)

johnsonsu = johnsonsu_gen(name='johnsonsu')


class kappa3_gen(rv_continuous):
    # own: the cdf is x (a + x^a)^(-1/a) = (1 + a x^-a)^(-1/a), the power taken in logs, where it can't overflow
    def _logpdf(self, x, a):
        with np.errstate(divide="ignore"):
            return np.log(a) - (1 / a + 1) * np.logaddexp(np.log(a), a * np.log(x))

    def _plain(self, x, a, extra, factor, logs):
        # factor (a + x^a)^(-1/a - extra), as long as x^a doesn't overflow and a isn't so small that 1/a costs digits
        with np.errstate(over="ignore", under="ignore", invalid="ignore"):
            t = a + x ** a
            return np.where((a >= 0.01) & (t < 1e300), factor * t ** (-1.0 / a - extra), np.exp(logs(x, a)))

    def _pdf(self, x, a):
        return self._plain(x, a, 1, a, self._logpdf)

    def _logcdf(self, x, a):
        with np.errstate(divide="ignore"):
            return -_softplus(np.log(a) - a * np.log(x)) / a

    def _cdf(self, x, a):
        return self._plain(x, a, 0, x, self._logcdf)

    def _sf(self, x, a):
        return -np.expm1(self._logcdf(x, a))

    def _logsf(self, x, a):
        # (far out, where a x^-a may be below the floats, its logarithm less log(a))
        with np.errstate(divide="ignore"):
            d = np.log(a) - a * np.log(x)
            return np.where(d < -40, d - np.log(a), _log1mexp(self._logcdf(x, a)))

    def _isf(self, q, a):
        return np.exp((np.log(a) - _logexpm1(-a * np.log1p(-q))) / a)

    def _stats(self, a):
        # (mean and variance by _munp, inf where they are)
        return [None, None] + [None if np.any(i < a) else np.nan for i in (3, 4)]

    # own:
    def _ppf(self, q, a):
        return q * (a / -np.expm1(a * np.log(q))) ** (1 / a)

    def _munp(self, n, a):
        # (F(x)^a = x^a/(a + x^a) has the beta law with 1/a and 1)
        return _where(n < a, (a,), lambda a: a ** (n / a - 1) * _sc.beta((n + 1) / a, 1 - n / a), fill_value=np.inf)

    def _entropy(self, a):
        # -log f = -log a + (1 + 1/a) (log a - log(1 - W)) with W = F^a of the beta law (1/a, 1), whose mean of -log(1 - W) is psi(1 + 1/a) + Euler's
        # constant; that sum by its power series (the values of zeta) where 1/a is small
        e = 1 / np.asarray(a, dtype=float)
        zetas = [_sc.zeta(k) for k in (2., 3., 4., 5., 6.)]
        series = e * (zetas[0] - e * (zetas[1] - e * (zetas[2] - e * (zetas[3] - e * zetas[4]))))
        return e * np.log(a) + (1 + e) * np.where(e < 0.002, series, _sc.digamma(1 + e) + np.euler_gamma)

kappa3 = kappa3_gen(a=0.0, name='kappa3')


class kappa4_gen(rv_continuous):
    def _argcheck(self, h, k):
        shape = np.broadcast_arrays(h, k)[0].shape
        return np.full(shape, fill_value=True)

    def _get_support(self, h, k):
        condlist = [np.logical_and(h > 0, k > 0), np.logical_and(h > 0, k == 0), np.logical_and(h > 0, k < 0), np.logical_and(h <= 0, k > 0), np.logical_and(h <= 0, k == 0), np.logical_and(h <= 0, k < 0)]

        def f0(h, k):
            return (1.0 - np.float_power(h, -k)) / k

        def f1(h, k):
            return np.log(h)

        def f3(h, k):
            a = np.empty(np.shape(h))
            a[:] = -np.inf
            return a

        def f5(h, k):
            return 1.0 / k
        _a = _select(condlist, [f0, f1, f0, f3, f3, f5], [h, k], default=np.nan)

        def f0(h, k):
            return 1.0 / k

        def f1(h, k):
            a = np.empty(np.shape(h))
            a[:] = np.inf
            return a
        _b = _select(condlist, [f0, f1, f1, f0, f1, f1], [h, k], default=np.nan)
        return (_a, _b)

    def _pdf(self, x, h, k):
        return np.exp(self._logpdf(x, h, k))

    def _logpdf(self, x, h, k):
        condlist = [np.logical_and(h != 0, k != 0), np.logical_and(h == 0, k != 0), np.logical_and(h != 0, k == 0), np.logical_and(h == 0, k == 0)]

        def f0(x, h, k):
            """pdf = (1.0 - k*x)**(1.0/k - 1.0)*(
                      1.0 - h*(1.0 - k*x)**(1.0/k))**(1.0/h-1.0)
               logpdf = ...
            """
            out = _sc.xlog1py(1.0 / k - 1.0, -k * x) + _sc.xlog1py(1.0 / h - 1.0, np.maximum(-h * (1.0 - k * x) ** (1.0 / k), -1.0))
            # (h, k < 0, at 1/k, the end of the support: near it the pdf is (-h)**(1.0/h - 1.0)*(1.0 - k*x)**(1.0/(h*k) - 1.0))
            low = (h < 0) & (k < 0) & (1.0 - k * x == 0)
            return np.where(low, _sc.xlogy(1.0 / h - 1.0, np.abs(h)) + _sc.xlogy(1.0 / np.where(low, h * k, 1.0) - 1.0, 0.0), out)

        def f1(x, h, k):
            """pdf = (1.0 - k*x)**(1.0/k - 1.0)*np.exp(-(
                      1.0 - k*x)**(1.0/k))
               logpdf = ...
            """
            out = _sc.xlog1py(1.0 / k - 1.0, -k * x) - (1.0 - k * x) ** (1.0 / k)
            return np.where((k < 0) & (1.0 - k * x == 0), -np.inf, out)

        def f2(x, h, k):
            """pdf = np.exp(-x)*(1.0 - h*np.exp(-x))**(1.0/h - 1.0)
               logpdf = ...
            """
            return -x + _sc.xlog1py(1.0 / h - 1.0, np.maximum(-h * np.exp(-x), -1.0))

        def f3(x, h, k):
            """pdf = np.exp(-x-np.exp(-x))
               logpdf = ...
            """
            return -x - np.exp(-x)
        return _select(condlist, [f0, f1, f2, f3], [x, h, k], default=np.nan)

    def _cdf(self, x, h, k):
        return np.exp(self._logcdf(x, h, k))

    # own:
    # with y = (1 - k x)^(1/k), or e^-x at k = 0: cdf = (1 - h y)^(1/h), or e^-y at h = 0

    def _munp(self, n, h, k):
        # the moment exists for orders below -1/k (the upper tail, k < 0) or -1/(h k) (the lower one, h < 0 < k)
        def one(h, k):
            top = -1 / k if k < 0 else -1 / (h * k) if h < 0 < k else np.inf
            if n >= top:
                return np.nan
            if abs(k) < 0.1:
                return float(rv_continuous._munp(self, n, np.array([h]), np.array([k]))[0])
            # x = (1 - y^k)/k, the powers of y by the beta function (Hosking 1994, IBM J. Res. Dev. 38, 251-258)
            total = 0.
            for j in range(int(n) + 1):
                s = k * j
                if h > 0:
                    e = h ** (-1 - s) * _sc.beta(1 + s, 1 / h)
                elif h < 0:
                    e = (-h) ** (-1 - s) * _sc.beta(1 + s, -1 / h - s)
                else:
                    e = _sc.gamma(1 + s)
                total += (-1) ** j * _math.comb(int(n), j) * e
            return total / k ** int(n)
        h, k = np.broadcast_arrays(np.asarray(h, dtype=float), k)
        return np.array([one(float(a), float(b)) for a, b in zip(h.ravel(), k.ravel())], dtype=float).reshape(h.shape)

    def _logy(self, x, k):
        return _where(k != 0, (x, k), lambda x, k: np.log1p(np.maximum(-k * x, -1)) / k, lambda x, k: -x)

    def _x(self, logy, k):
        return _where(k != 0, (logy, k), lambda u, k: -np.expm1(k * u) / k, lambda u, k: -u)

    def _logcdf(self, x, h, k):
        u = self._logy(x, k)
        return _select([h > 0, h < 0, h == 0], [lambda u, h: _log1mexp(np.minimum(u + np.log(h), 0)) / h,
                                                lambda u, h: np.log1p(-h * np.exp(u)) / h, lambda u, h: -np.exp(u)], [u, h])

    def _sf(self, x, h, k):
        return -np.expm1(self._logcdf(x, h, k))

    def _logsf(self, x, h, k):
        return _log1mexp(self._logcdf(x, h, k))

    def _inverse(self, logq, h, k):
        u = _select([h > 0, h < 0, h == 0], [lambda v, h: _log1mexp(h * v) - np.log(h), lambda v, h: _logexpm1(h * v) - np.log(-h),
                                             lambda v, h: np.log(-v)], [logq, h])
        return self._x(u, k)

    def _ppf(self, q, h, k):
        return self._inverse(np.log(q), h, k)

    def _isf(self, q, h, k):
        return self._inverse(np.log1p(-q), h, k)

kappa4 = kappa4_gen(name='kappa4')


class laplace_gen(rv_continuous):
    def _pdf(self, x):
        return 0.5 * np.exp(-abs(x))

    def _cdf(self, x):
        with np.errstate(over='ignore'):
            return np.where(x > 0, 1.0 - 0.5 * np.exp(-x), 0.5 * np.exp(x))

    def _sf(self, x):
        return self._cdf(-x)

    def _ppf(self, q):
        return np.where(q > 0.5, -np.log(2 * (1 - q)), np.log(2 * q))

    def _isf(self, q):
        return -self._ppf(q)

    def _stats(self):
        return (0, 2, 0, 3)

    def _entropy(self):
        return np.log(2) + 1

    def fit(self, data, *args, **kwds):
        return _fit(self, data, args, kwds)

    # own:
    def _rvs(self, size=None, random_state=None):
        # (as NumPy's laplace draws it, one uniform number each)
        return self._ppf(random_state.uniform(size=size))

laplace = laplace_gen(name='laplace')


class laplace_asymmetric_gen(rv_continuous):
    def _pdf(self, x, kappa):
        return np.exp(self._logpdf(x, kappa))

    def _logpdf(self, x, kappa):
        kapinv = 1 / kappa
        lPx = x * np.where(x >= 0, -kappa, kapinv)
        lPx -= np.log(kappa + kapinv)
        return lPx

    def _stats(self, kappa):
        kapinv = 1 / kappa
        mn = kapinv - kappa
        var = kapinv * kapinv + kappa * kappa
        g1 = 2.0 * (1 - np.power(kappa, 6)) / np.power(1 + np.power(kappa, 4), 1.5)
        g2 = 6.0 * (1 + np.power(kappa, 8)) / np.power(1 + np.power(kappa, 4), 2)
        return (mn, var, g1, g2)

    def _entropy(self, kappa):
        return 1 + np.log(kappa + 1 / kappa)

    # own:
    def _ppf(self, q, kappa):
        k2 = kappa * kappa
        return np.where(q >= k2 / (1 + k2), -np.log1p(k2 - q * (1 + k2)) / kappa, np.log(q * (1 + 1 / k2)) * kappa)

    def _isf(self, q, kappa):
        return -self._ppf(q, 1 / kappa)

    def _cdf(self, x, kappa):
        k2 = kappa * kappa
        return np.where(x >= 0, (k2 - np.expm1(-x * kappa)) / (1 + k2), np.exp(x / kappa) * k2 / (1 + k2))

    def _sf(self, x, kappa):
        return self._cdf(-x, 1 / kappa)

laplace_asymmetric = laplace_asymmetric_gen(name='laplace_asymmetric')


class levy_l_gen(rv_continuous):
    _support_mask = rv_continuous._open_support_mask

    def _pdf(self, x):
        ax = abs(x)
        return 1 / np.sqrt(2 * np.pi * ax) / ax * np.exp(-1 / (2 * ax))

    def _sf(self, x):
        ax = abs(x)
        return 2 * _norm_sf(1 / np.sqrt(ax))

    def _isf(self, p):
        return -1 / _norm_isf(p / 2) ** 2

    def _stats(self):
        return (np.inf, np.inf, np.nan, np.nan)

    # own:
    def _cdf(self, x):
        return _sc.erf(1 / np.sqrt(-2 * x))

    def _ppf(self, q):
        return -0.5 / _sc.erfinv(q) ** 2

levy_l = levy_l_gen(b=0.0, name='levy_l')


class loglaplace_gen(rv_continuous):
    def _pdf(self, x, c):
        cd2 = c / 2.0
        c = np.where(x < 1, c, -c)
        return cd2 * x ** (c - 1)

    def _cdf(self, x, c):
        return np.where(x < 1, 0.5 * x ** c, 1 - 0.5 * x ** (-c))

    def _sf(self, x, c):
        return np.where(x < 1, 1 - 0.5 * x ** c, 0.5 * x ** (-c))

    def _ppf(self, q, c):
        return np.where(q < 0.5, (2.0 * q) ** (1.0 / c), (2 * (1.0 - q)) ** (-1.0 / c))

    def _isf(self, q, c):
        return np.where(q > 0.5, (2.0 * (1.0 - q)) ** (1.0 / c), (2 * q) ** (-1.0 / c))

    def _munp(self, n, c):
        with np.errstate(divide='ignore'):
            c2, n2 = (c ** 2, n ** 2)
            return np.where(n2 < c2, c2 / (c2 - n2), np.inf)

    def _entropy(self, c):
        return np.log(2.0 / c) + 1.0

    def fit(self, data, *args, **kwds):
        return _fit(self, data, args, kwds)

loglaplace = loglaplace_gen(a=0.0, name='loglaplace')


class reciprocal_gen(rv_continuous):
    def _argcheck(self, a, b):
        return (a > 0) & (b > a)

    def _get_support(self, a, b):
        return (a, b)

    def _pdf(self, x, a, b):
        return np.exp(self._logpdf(x, a, b))

    def _munp(self, n, a, b):
        if n == 0:
            return 1.0
        t = n * _log_ratio(a, b)
        with np.errstate(over="ignore"):
            return b ** n * -np.expm1(-t) / t

    def _entropy(self, a, b):
        return 0.5 * (np.log(a) + np.log(b)) + np.log(_log_ratio(a, b))
    fit_note = '        `loguniform`/`reciprocal` is over-parameterized. `fit` automatically\n         fixes `scale` to 1 unless `fscale` is provided by the user.\n\n'

    def fit(self, data, *args, **kwds):
        return super().fit(data, *args, fscale=kwds.pop('fscale', 1), **kwds)

    def _fitstart(self, data):
        return _fit_start(self, data, (np.min(data), np.max(data)))

    # own:
    def _logpdf(self, x, a, b):
        return -np.log(x) - np.log(_log_ratio(a, b))

    def _cdf(self, x, a, b):
        return _log_ratio(a, x) / _log_ratio(a, b)

    def _sf(self, x, a, b):
        return _log_ratio(x, b) / _log_ratio(a, b)

    def _ppf(self, q, a, b):
        L = q * _log_ratio(a, b)
        return np.clip(np.where(L < 700, a * np.exp(np.minimum(L, 700)), np.exp(np.log(a) + L)), a, b)

    def _isf(self, q, a, b):
        L = q * _log_ratio(a, b)
        return np.clip(np.where(L < 700, b * np.exp(-L), np.exp(np.log(b) - L)), a, b)

loguniform = reciprocal_gen(name='loguniform')

reciprocal = reciprocal_gen(name='reciprocal')


class lomax_gen(rv_continuous):
    def _pdf(self, x, c):
        return c * 1.0 / (1.0 + x) ** (c + 1.0)

    def _logpdf(self, x, c):
        return np.log(c) - (c + 1) * np.log1p(x)

    def _cdf(self, x, c):
        return -np.expm1(-c * np.log1p(x))

    def _sf(self, x, c):
        return np.exp(-c * np.log1p(x))

    def _logsf(self, x, c):
        return -c * np.log1p(x)

    def _ppf(self, q, c):
        return np.expm1(-np.log1p(-q) / c)

    def _isf(self, q, c):
        return q ** (-1.0 / c) - 1

    def _stats(self, c):
        mu, mu2, g1, g2 = pareto.stats(c, loc=-1.0, moments='mvsk')
        return (mu, mu2, g1, g2)

    def _entropy(self, c):
        return 1 + 1.0 / c - np.log(c)

lomax = lomax_gen(a=0.0, name='lomax')


class maxwell_gen(rv_continuous):
    def _pdf(self, x):
        return _SQRT_2_OVER_PI * x * x * np.exp(-x * x / 2.0)

    def _logpdf(self, x):
        with np.errstate(divide='ignore'):
            return _LOG_SQRT_2_OVER_PI + 2 * np.log(x) - 0.5 * x * x

    def _cdf(self, x):
        return _sc.gammainc(1.5, x * x / 2.0)

    def _ppf(self, q):
        return np.sqrt(2 * _sc.gammaincinv(1.5, q))

    def _sf(self, x):
        return _sc.gammaincc(1.5, x * x / 2.0)

    def _isf(self, q):
        return np.sqrt(2 * _sc.gammainccinv(1.5, q))

    def _stats(self):
        val = 3 * np.pi - 8
        return (2 * np.sqrt(2.0 / np.pi), 3 - 8 / np.pi, np.sqrt(2) * (32 - 10 * np.pi) / val ** 1.5, (-12 * np.pi * np.pi + 160 * np.pi - 384) / val ** 2.0)

    def _entropy(self):
        return _EULER + 0.5 * np.log(2 * np.pi) - 0.5

    # own:
    def _rvs(self, size=None, random_state=None):
        return np.sqrt(_draw_chi2(3., size, random_state))

maxwell = maxwell_gen(a=0.0, name='maxwell')


class mielke_gen(rv_continuous):
    def _munp(self, n, k, s):

        def nth_moment(n, k, s):
            return _sc.gamma((k + n) / s) * _sc.gamma(1 - n / s) / _sc.gamma(k / s)
        return _where(n < s, (n, k, s), nth_moment, fill_value=np.inf)

    # own:
    # (Burr's law with c = s and d = k/s)
    def _cdf(self, x, k, s):
        return burr._cdf(x, s, k / s)

    def _logcdf(self, x, k, s):
        return burr._logcdf(x, s, k / s)

    def _sf(self, x, k, s):
        return burr._sf(x, s, k / s)

    def _logsf(self, x, k, s):
        return burr._logsf(x, s, k / s)

    def _ppf(self, q, k, s):
        return burr._ppf(q, s, k / s)

    def _isf(self, q, k, s):
        return burr._isf(q, s, k / s)

    def _pdf(self, x, k, s):
        return burr._pdf(x, s, k / s)

    def _logpdf(self, x, k, s):
        return burr._logpdf(x, s, k / s)

mielke = mielke_gen(a=0.0, name='mielke')


class pareto_gen(rv_continuous):
    def _pdf(self, x, b):
        return b * x ** (-b - 1)

    def _sf(self, x, b):
        return x ** (-b)

    def _isf(self, q, b):
        return np.power(q, -1.0 / b)

    def _stats(self, b, moments='mv'):
        mu, mu2, g1, g2 = (None, None, None, None)
        if 'm' in moments:
            mask = b > 1
            bt = np.extract(mask, b)
            mu = np.full(np.shape(b), fill_value=np.inf)
            np.place(mu, mask, bt / (bt - 1.0))
        if 'v' in moments:
            mask = b > 2
            bt = np.extract(mask, b)
            mu2 = np.full(np.shape(b), fill_value=np.inf)
            np.place(mu2, mask, bt / (bt - 2.0) / (bt - 1.0) ** 2)
        if 's' in moments:
            mask = b > 3
            bt = np.extract(mask, b)
            g1 = np.full(np.shape(b), fill_value=np.nan)
            vals = 2 * (bt + 1.0) * np.sqrt(bt - 2.0) / ((bt - 3.0) * np.sqrt(bt))
            np.place(g1, mask, vals)
        if 'k' in moments:
            mask = b > 4
            bt = np.extract(mask, b)
            g2 = np.full(np.shape(b), fill_value=np.nan)
            vals = 6.0 * np.polyval([1.0, 1.0, -6, -2], bt) / np.polyval([1.0, -7.0, 12.0, 0.0], bt)
            np.place(g2, mask, vals)
        return (mu, mu2, g1, g2)

    def _munp(self, n, b):
        return _where(b > n, (b,), lambda b: b / (b - n), fill_value=np.inf)

    def _entropy(self, b):
        return 1 + 1.0 / b - np.log(b)

    def fit(self, data, *args, **kwds):
        return _fit(self, data, args, kwds)

    # own:
    def _cdf(self, x, b):
        return -np.expm1(-b * np.log(x))

    def _ppf(self, q, b):
        return np.exp(-np.log1p(-q) / b)

pareto = pareto_gen(a=1.0, name='pareto')


class powerlaw_gen(rv_continuous):
    def _pdf(self, x, a):
        return a * x ** (a - 1.0)

    def _logpdf(self, x, a):
        return np.log(a) + _sc.xlogy(a - 1, x)

    def _cdf(self, x, a):
        return x ** (a * 1.0)

    def _logcdf(self, x, a):
        return a * np.log(x)

    def _ppf(self, q, a):
        return pow(q, 1.0 / a)

    def _munp(self, n, a):
        return a / (a + n)

    def _stats(self, a):
        return (a / (a + 1.0), a / (a + 2.0) / (a + 1.0) ** 2, -2.0 * ((a - 1.0) / (a + 3.0)) * np.sqrt((a + 2.0) / a), 6 * np.polyval([1, -1, -6, 2], a) / (a * (a + 3.0) * (a + 4)))

    def _entropy(self, a):
        return 1 - 1.0 / a - np.log(a)

    def _support_mask(self, x, a):
        return super()._support_mask(x, a) & ((x != 0) | (a >= 1))

    def fit(self, data, *args, **kwds):
        return _fit(self, data, args, kwds)

    # own:
    def _sf(self, x, a):
        return -np.expm1(a * np.log(x))

    def _isf(self, q, a):
        return np.exp(np.log1p(-q) / a)

powerlaw = powerlaw_gen(a=0.0, b=1.0, name='powerlaw')


class powerlognorm_gen(rv_continuous):
    _support_mask = rv_continuous._open_support_mask

    def _logpdf(self, x, c, s):
        return np.log(c) - np.log(x) - np.log(s) + _norm_logpdf(np.log(x) / s) + _norm_logcdf(-np.log(x) / s) * (c - 1.0)

    def _cdf(self, x, c, s):
        return -np.expm1(self._logsf(x, c, s))

    def _sf(self, x, c, s):
        return np.exp(self._logsf(x, c, s))

    def _logsf(self, x, c, s):
        return _norm_logcdf(-np.log(x) / s) * c

    # own:
    def _pdf(self, x, c, s):
        return np.exp(self._logpdf(x, c, s))

    def _ppf(self, q, c, s):
        return np.exp(s * _power_ppf(q, c))

    def _munp(self, n, c, s):
        return np.vectorize(lambda c, s: np.sum(_power_line(c, n * s)[2]), otypes=[float])(c, s)

    def _stats(self, c, s):
        # (the variance and the others from moments about the mean, as the raw ones cancel for small s)
        def four(c, s):
            m = np.sum(_power_line(c, s)[2])
            z, _, w = _power_line(c, 4 * s)
            w = w * np.exp(-4 * s * z)
            v, t, k = [np.sum(w * (np.exp(s * z) - m) ** i) for i in (2, 3, 4)]
            return m, v, t / v ** 1.5, k / v ** 2 - 3
        return np.vectorize(four, otypes=[float] * 4)(c, s)

    def _entropy(self, c, s):
        z, logf, w = _power_line(c, 0.)
        return np.sum(w * (s * z - logf)) + np.log(s)

    def _isf(self, q, c, s):
        return np.exp(-s * _norm_ppf_log(np.log(q) / c))

powerlognorm = powerlognorm_gen(a=0.0, name='powerlognorm')


class powernorm_gen(rv_continuous):
    def _logpdf(self, x, c):
        return np.log(c) + _norm_logpdf(x) + (c - 1) * _norm_logcdf(-x)

    def _cdf(self, x, c):
        return -np.expm1(self._logsf(x, c))

    def _sf(self, x, c):
        return np.exp(self._logsf(x, c))

    def _logsf(self, x, c):
        return c * _norm_logcdf(-x)

    # own:
    def _pdf(self, x, c):
        return np.exp(self._logpdf(x, c))

    def _ppf(self, q, c):
        return _power_ppf(q, c)

    def _munp(self, n, c):
        def raw(c):
            z, _, w = _power_line(c, 0.)
            return np.sum(w * z ** n)
        return np.vectorize(raw, otypes=[float])(c)

    def _entropy(self, c):
        z, logf, w = _power_line(c, 0.)
        return -np.sum(w * logf)

    def _isf(self, q, c):
        return -_norm_ppf_log(np.log(q) / c)

powernorm = powernorm_gen(name='powernorm')


class rdist_gen(rv_continuous):
    def _pdf(self, x, c):
        return np.exp(self._logpdf(x, c))

    def _logpdf(self, x, c):
        return -np.log(2) + beta._logpdf((x + 1) / 2, c / 2, c / 2)

    def _cdf(self, x, c):
        return beta._cdf((x + 1) / 2, c / 2, c / 2)

    def _ppf(self, q, c):
        return 2 * beta._ppf(q, c / 2, c / 2) - 1

    def _munp(self, n, c):
        numerator = (1 - n % 2) * _sc.beta((n + 1.0) / 2, c / 2.0)
        return numerator / _sc.beta(1.0 / 2, c / 2.0)

    # own:
    def _rvs(self, c, size=None, random_state=None):
        return 2 * _draw_beta(c / 2, size, random_state) - 1

    def _sf(self, x, c):
        return self._cdf(-x, c)

    def _isf(self, q, c):
        return -self._ppf(q, c)

    def _entropy(self, c):
        # (X^2 has the beta law of 1/2 and c/2)
        return _sc.betaln(0.5, c / 2) - (c / 2 - 1) * (_sc.digamma(c / 2) - _sc.digamma(c / 2 + 0.5))

rdist = rdist_gen(a=-1.0, b=1.0, name='rdist')


class semicircular_gen(rv_continuous):
    def _pdf(self, x):
        return 2.0 / np.pi * np.sqrt(1 - x * x)

    def _logpdf(self, x):
        return np.log(2 / np.pi) + 0.5 * np.log1p(-x * x)

    def _ppf(self, q):
        return rdist._ppf(q, 3)

    def _rvs(self, size=None, random_state=None):
        r = np.sqrt(random_state.uniform(size=size))
        a = np.cos(np.pi * random_state.uniform(size=size))
        return r * a

    def _stats(self):
        return (0, 0.25, 0, -1.0)

    def _entropy(self):
        return 0.6447298858494002

    # own:
    def _cdf(self, x):
        return _sc.betainc(1.5, 1.5, (x + 1) / 2)

    def _sf(self, x):
        return self._cdf(-x)

    def _isf(self, q):
        return -self._ppf(q)

semicircular = semicircular_gen(a=-1.0, b=1.0, name='semicircular')


class skewcauchy_gen(rv_continuous):
    def _argcheck(self, a):
        return np.abs(a) < 1

    def _pdf(self, x, a):
        return 1 / (np.pi * (x ** 2 / (a * np.sign(x) + 1) ** 2 + 1))

    def _stats(self, a, moments='mvsk'):
        return (np.nan, np.nan, np.nan, np.nan)

    def _fitstart(self, data):
        p25, p50, p75 = np.percentile(data, [25, 50, 75])
        return 0.0, p50, (p75 - p25) / 2

    # own:
    def _cdf(self, x, a):
        return np.where(x <= 0, (1 - a) / np.pi * np.arctan2(1 - a, -x), 1 - (1 + a) / np.pi * np.arctan2(1 + a, np.abs(x)))

    def _sf(self, x, a):
        return self._cdf(-x, -a)

    def _ppf(self, q, a):
        # (the lower part has the mass (1 - a)/2; just above it the angle from the middle is the small one)
        d = q - (1 - a) / 2
        return np.where(d <= 0, -(1 - a) / np.tan(np.pi * np.minimum(q / (1 - a), 0.5)), (1 + a) * np.tan(np.pi * d / (1 + a)))

    def _isf(self, q, a):
        return -self._ppf(q, -a)

    def _entropy(self, a):
        # (each side is a half of the Cauchy law, widened)
        return np.log(4 * np.pi) + 0 * a

skewcauchy = skewcauchy_gen(name='skewcauchy')


class trapezoid_gen(rv_continuous):
    def _argcheck(self, c, d):
        return (c >= 0) & (c <= 1) & (d >= 0) & (d <= 1) & (d >= c)

    def _pdf(self, x, c, d):
        u = 2 / (d - c + 1)
        return _select([x < c, (c <= x) & (x <= d), x > d], [lambda x, c, d, u: u * x / c, lambda x, c, d, u: u, lambda x, c, d, u: u * (1 - x) / (1 - d)], (x, c, d, u))

    def _munp(self, n, c, d):
        ab_term = c ** (n + 1)
        dc_term = _select([d == 0.0, (0.0 < d) & (d < 1.0), d == 1.0], [lambda d: 1.0, lambda d: np.expm1((n + 2) * np.log(d)) / (d - 1.0), lambda d: n + 2], [d])
        val = 2.0 / (1.0 + d - c) * (dc_term - ab_term) / ((n + 1) * (n + 2))
        return val

    def _entropy(self, c, d):
        return 0.5 * (1.0 - d + c) / (1.0 + d - c) + np.log(0.5 * (1.0 + d - c))

    def _fitstart(self, data):
        return _fit_start(self, data, (0.33, 0.66))

    # own:
    def _sf(self, x, c, d):
        return self._cdf(1 - x, 1 - d, 1 - c)

    def _isf(self, q, c, d):
        return 1 - self._ppf(q, 1 - d, 1 - c)

    def _cdf(self, x, c, d):
        # (above d: 1 - (1 - x)^2/M, M = (1 + d - c)(1 - d), without its difference)
        M = (1 + d - c) * (1 - d)
        return _select([x < c, x <= d, x > d], [lambda x, c, d, M: x ** 2 / c / (d - c + 1), lambda x, c, d, M: (c + 2 * (x - c)) / (d - c + 1),
                                                lambda x, c, d, M: (x * (2 - x) - d * d - c * (1 - d)) / M], (x, c, d, M))

    def _ppf(self, q, c, d):
        qc, qd = self._cdf(c, c, d), self._cdf(d, c, d)
        M = (1 + d - c) * (1 - d)
        return np.where(q < qc, np.sqrt(q * c * (1 + d - c)), np.where(q <= qd, 0.5 * q * (1 + d - c) + 0.5 * c,
                                                                       (q * M + d * d + c * (1 - d)) / (1 + np.sqrt((1 - q) * M))))

trapezoid = trapezoid_gen(a=0.0, b=1.0, name='trapezoid')


class triang_gen(rv_continuous):
    def _argcheck(self, c):
        return (c >= 0) & (c <= 1)

    def _pdf(self, x, c):
        r = _select([c == 0, x < c, (x >= c) & (c != 1), c == 1], [lambda x, c: 2 - 2 * x, lambda x, c: 2 * x / c, lambda x, c: 2 * (1 - x) / (1 - c), lambda x, c: 2 * x], (x, c))
        return r

    def _cdf(self, x, c):
        r = _select([c == 0, x < c, (x >= c) & (c != 1), c == 1], [lambda x, c: 2 * x - x * x, lambda x, c: x * x / c, lambda x, c: (x * x - 2 * x + c) / (c - 1), lambda x, c: x * x], (x, c))
        return r

    def _stats(self, c):
        return ((c + 1.0) / 3.0, (1.0 - c + c * c) / 18, np.sqrt(2) * (2 * c - 1) * (c + 1) * (c - 2) / (5 * np.power(1.0 - c + c * c, 1.5)), -3.0 / 5.0)

    def _entropy(self, c):
        return 0.5 - np.log(2)

    # own:
    def _rvs(self, c, size=None, random_state=None):
        # (as NumPy's triangular draws it, one uniform number each)
        return self._ppf(random_state.uniform(size=size), c)

    def _sf(self, x, c):
        return self._cdf(1 - x, 1 - c)

    def _ppf(self, q, c):
        r = np.sqrt((1 - c) * (1 - q))
        return np.where(q < c, np.sqrt(c * q), (c + q * (1 - c)) / (1 + r))

    def _isf(self, q, c):
        return np.where(q < 1 - c, 1 - np.sqrt((1 - c) * q), np.sqrt(c * (1 - q)))

triang = triang_gen(a=0.0, b=1.0, name='triang')


class truncexpon_gen(rv_continuous):
    def _get_support(self, b):
        return (self.a, b)

    def _pdf(self, x, b):
        return np.exp(-x) / -np.expm1(-b)

    def _logpdf(self, x, b):
        return -x - np.log(-np.expm1(-b))

    def _cdf(self, x, b):
        return np.expm1(-x) / np.expm1(-b)

    def _ppf(self, q, b):
        return -np.log1p(q * np.expm1(-b))

    def _entropy(self, b):
        with np.errstate(over="ignore"):
            return np.log(-np.expm1(-b)) + 1 - b / np.expm1(b)

    # own:
    def _sf(self, x, b):
        return np.exp(-x) * np.expm1(x - b) / np.expm1(-b)

    def _isf(self, q, b):
        return np.where(b < 1, b - np.log1p(q * np.expm1(np.minimum(b, 1.))), -np.log(q + (1 - q) * np.exp(-b)))

truncexpon = truncexpon_gen(a=0.0, name='truncexpon')


class truncpareto_gen(rv_continuous):
    def _argcheck(self, b, c):
        return (b != 0.0) & (c > 1.0)

    def _get_support(self, b, c):
        return (self.a, c)

    def _logpdf_pos_b(self, x, b, c):
        return np.log(b) - np.log(-np.expm1(-b * np.log(c))) - (b + 1) * np.log(x)

    def _logcdf_pos_b(self, x, b, c):
        return np.log1p(-x ** (-b)) - np.log1p(-1 / c ** b)

    def _logsf_pos_b(self, x, b, c):
        return np.log(x ** (-b) - 1 / c ** b) - np.log1p(-1 / c ** b)

    def _entropy(self, b, c):
        # (E log X = L (1/t - 1/(e^t - 1)), L = log c, t = b L)
        L = np.log(c)
        t = b * L
        near = np.abs(t) < 0.03
        s = np.where(near, 1., t)
        with np.errstate(over="ignore"):
            g = np.where(near, 0.5 - t / 12 + t ** 3 / 720 - t ** 5 / 30240, 1 / s - 1 / np.expm1(s))
        return -np.log(b / -np.expm1(-t)) + (b + 1) * L * g

    def _munp(self, n, b, c):
        # (b/(1 - c^-b) times the integral of x^(n - b - 1), each by its logarithm)
        L = np.log(c)

        def grown(t):
            # log((e^t - 1)/t)
            a = np.where(t == 0, 1., np.abs(t))
            return np.where(t == 0, 0., np.maximum(t, 0.) + np.log(-np.expm1(-a) / a))
        with np.errstate(over="ignore"):
            return np.exp(grown((n - b) * L) - grown(-b * L))

    def fit(self, data, *args, **kwds):
        return _fit(self, data, args, kwds)

    def _fitstart(self, data):
        b, loc, scale = pareto.fit(data)
        return b, (max(data) - loc) / scale, loc, scale

    # own:
    def _logcdf(self, x, b, c):
        return np.log(self._cdf(x, b, c))

    def _logsf(self, x, b, c):
        return np.log(self._sf(x, b, c))

    def _pdf(self, x, b, c):
        return np.exp(self._logpdf(x, b, c))

    def _logpdf(self, x, b, c):
        return np.log(b / -np.expm1(-b * np.log(c))) - (b + 1) * np.log(x)

    def _cdf(self, x, b, c):
        return _grown(np.log(x), np.log(c), -b)

    def _sf(self, x, b, c):
        return _grown(_log_ratio(x, c), np.log(c), b)

    def _ppf(self, q, b, c):
        # (from the end where the mass is measured; c/x has the law with -b)
        return np.minimum(np.exp(self._low(q, b, np.log(c))), c)

    def _isf(self, q, b, c):
        return np.maximum(c * np.exp(-self._low(q, -b, np.log(c))), 1.)

    def _low(self, q, b, L):
        # r with (e^(-b r) - 1)/(e^(-b L) - 1) = q
        t = np.abs(b) * L
        up = np.where(t < 700, np.log1p(q * np.expm1(np.minimum(t, 700.))), t + np.log(q + (1 - q) * np.exp(-t)))
        return np.where(b > 0, -np.log1p(q * np.expm1(-t)), up) / np.abs(b)

truncpareto = truncpareto_gen(a=1.0, name='truncpareto')


class truncweibull_min_gen(rv_continuous):
    def _argcheck(self, c, a, b):
        return (a >= 0.0) & (b > a) & (c > 0.0)

    def _get_support(self, c, a, b):
        return (a, b)

    def _fitstart(self, data):
        return _fit_start(self, data, (1, 0, 1))

    # own:
    # (x^c is exponential between A = a^c and B = b^c; where B is so small that e^-B is 1, it is uniform between them, and all
    # is in the logarithms of a^c, x^c and b^c, which are far from any underflow)
    def _pdf(self, x, c, a, b):
        return np.exp(self._logpdf(x, c, a, b))

    def _logpdf(self, x, c, a, b):
        return np.log(c) + _sc.xlogy(c - 1, x) - _power_gap(a, x, c) - self._log_mass(a, b, c, b)

    def _cdf(self, x, c, a, b):
        return np.exp(self._logcdf(x, c, a, b))

    def _logcdf(self, x, c, a, b):
        return self._log_mass(a, x, c, b) - self._log_mass(a, b, c, b)

    def _sf(self, x, c, a, b):
        return np.exp(self._logsf(x, c, a, b))

    def _logsf(self, x, c, a, b):
        return -_power_gap(a, x, c) + self._log_mass(x, b, c, b) - self._log_mass(a, b, c, b)

    def _tiny(self, c, b):
        with np.errstate(under="ignore"):
            return b ** c < 1e-17

    def _log_mass(self, a, x, c, b):
        # log(1 - e^-(x^c - a^c))
        def small(a, x, c):
            with np.errstate(divide="ignore"):
                return c * np.log(x) + np.where(a > 0, _log1mexp(-c * _log_ratio(np.where(a > 0, a, x), x)), 0.)
        return _where(self._tiny(c, b), (a, x, c), small, lambda a, x, c: _log1mexp(-_power_gap(a, x, c)))

    def _between(self, p, q, c, a, b):
        # (p a^c + q b^c)^(1/c)
        with np.errstate(divide="ignore"):
            return np.clip(b * np.exp(np.logaddexp(np.log(p) + c * np.where(a > 0, -_log_ratio(np.where(a > 0, a, b), b), -np.inf), np.log(q)) / c), a, b)

    def _ppf(self, q, c, a, b):
        return _where(self._tiny(c, b), (q, c, a, b), lambda q, c, a, b: self._between(1 - q, q, c, a, b),
                      lambda q, c, a, b: self._from(a, -np.log1p(q * np.expm1(-_power_gap(a, b, c))), c, a, b))

    def _isf(self, q, c, a, b):
        return _where(self._tiny(c, b), (q, c, a, b), lambda q, c, a, b: self._between(q, 1 - q, c, a, b), self._isf_wide)

    def _isf_wide(self, q, c, a, b):
        # (from the nearer end, as a^c + s, or b^c - t)
        d = _power_gap(a, b, c)
        s = np.where(d < 1, -np.log1p((1 - q) * np.expm1(-d)), -np.log(q + (1 - q) * np.exp(-d)))
        t = np.where(d < 700, np.log1p(q * np.expm1(np.minimum(d, 700.))), np.logaddexp(np.log1p(-q), np.log(q) + d))
        return np.where(s < t, self._from(a, s, c, a, b), self._from(b, -t, c, a, b))

    def _from(self, x, s, c, a, b):
        # (x^c + s)^(1/c)
        with np.errstate(all="ignore"):
            return np.clip(_where(x ** c > np.abs(s) / 2, (x, s, c), lambda x, s, c: x * np.exp(np.log1p(np.maximum(s / x ** c, -1.)) / c),
                                  lambda x, s, c: np.maximum(x ** c + s, 0.) ** (1 / c)), a, b)

truncweibull_min = truncweibull_min_gen(name='truncweibull_min')


class weibull_max_gen(rv_continuous):
    def _pdf(self, x, c):
        return c * pow(-x, c - 1) * np.exp(-pow(-x, c))

    def _logpdf(self, x, c):
        return np.log(c) + _sc.xlogy(c - 1, -x) - pow(-x, c)

    def _cdf(self, x, c):
        return np.exp(-pow(-x, c))

    def _logcdf(self, x, c):
        return -pow(-x, c)

    def _sf(self, x, c):
        return -np.expm1(-pow(-x, c))

    def _ppf(self, q, c):
        return -pow(-np.log(q), 1.0 / c)

    def _munp(self, n, c):
        val = _sc.gamma(1.0 + n * 1.0 / c)
        if int(n) % 2:
            sgn = -1
        else:
            sgn = 1
        return sgn * val

    def _entropy(self, c):
        return -_EULER / c - np.log(c) + _EULER + 1

    # own:
    def _isf(self, q, c):
        return -(-np.log1p(-q)) ** (1 / c)

weibull_max = weibull_max_gen(b=0.0, name='weibull_max')


class wrapcauchy_gen(rv_continuous):
    def _argcheck(self, c):
        return (c > 0) & (c < 1)

    def _pdf(self, x, c):
        return (1.0 - c * c) / (2 * np.pi * (1 + c * c - 2 * c * np.cos(x)))

    def _cdf(self, x, c):

        def f1(x, cr):
            return 1 / np.pi * np.arctan(cr * np.tan(x / 2))

        def f2(x, cr):
            return 1 - 1 / np.pi * np.arctan(cr * np.tan((2 * np.pi - x) / 2))
        cr = (1 + c) / (1 - c)
        return _where(x < np.pi, (x, cr), f1, f2)

    def _ppf(self, q, c):
        val = (1.0 - c) / (1.0 + c)
        rcq = 2 * np.arctan(val * np.tan(np.pi * q))
        rcmq = 2 * np.pi - 2 * np.arctan(val * np.tan(np.pi * (1 - q)))
        return np.where(q < 1.0 / 2, rcq, rcmq)

    def _entropy(self, c):
        return np.log(2 * np.pi * (1 - c * c))

    def rvs(self, *args, **kwds):
        rvs = super().rvs(*args, **kwds)
        return np.mod(rvs, 2 * np.pi)

    def _fitstart(self, data):
        return 0.5, np.min(data), np.ptp(data) / (2 * np.pi)

    # own:
    def _sf(self, x, c):
        return self._cdf(2 * _math.pi - x, c)

    def _isf(self, q, c):
        return 2 * _math.pi - self._ppf(q, c)

wrapcauchy = wrapcauchy_gen(a=0.0, b=2 * np.pi, name='wrapcauchy')


class invgamma_gen(rv_continuous):
    _support_mask = rv_continuous._open_support_mask

    def _pdf(self, x, a):
        return np.exp(self._logpdf(x, a))

    def _logpdf(self, x, a):
        return -(a + 1) * np.log(x) - _sc.gammaln(a) - 1.0 / x

    def _cdf(self, x, a):
        return _sc.gammaincc(a, 1.0 / x)

    def _ppf(self, q, a):
        return 1.0 / _sc.gammainccinv(a, q)

    def _sf(self, x, a):
        return _sc.gammainc(a, 1.0 / x)

    def _isf(self, q, a):
        return 1.0 / _sc.gammaincinv(a, q)

    def _stats(self, a, moments='mvsk'):
        m1 = _where(a > 1, a, lambda x: 1.0 / (x - 1.0), fill_value=np.inf)
        m2 = _where(a > 2, a, lambda x: 1.0 / (x - 1.0) ** 2 / (x - 2.0), fill_value=np.inf)
        g1, g2 = (None, None)
        if 's' in moments:
            g1 = _where(a > 3, a, lambda x: 4.0 * np.sqrt(x - 2.0) / (x - 3.0), fill_value=np.nan)
        if 'k' in moments:
            g2 = _where(a > 4, a, lambda x: 6.0 * (5.0 * x - 11.0) / (x - 3.0) / (x - 4.0), fill_value=np.nan)
        return (m1, m2, g1, g2)

    def _entropy(self, a):

        def regular(a):
            h = a - (a + 1.0) * _sc.psi(a) + _sc.gammaln(a)
            return h

        def asymptotic(a):
            h = (1 - 3 * np.log(a) + np.log(2) + np.log(np.pi)) / 2 + 2 / 3 * a ** (-1.0) + a ** (-2.0) / 12 - a ** (-3.0) / 90 - a ** (-4.0) / 120
            return h
        h = _where(a >= 200, a, asymptotic, regular)
        return h

invgamma = invgamma_gen(a=0.0, name='invgamma')


class dgamma_gen(rv_continuous):
    def _rvs(self, a, size=None, random_state=None):
        u = random_state.uniform(size=size)
        gm = gamma.rvs(a, size=size, random_state=random_state)
        return gm * np.where(u >= 0.5, 1, -1)

    def _logpdf(self, x, a):
        ax = abs(x)
        return _sc.xlogy(a - 1.0, ax) - ax - np.log(2) - _sc.gammaln(a)

    def _cdf(self, x, a):
        return np.where(x > 0, 0.5 + 0.5 * _sc.gammainc(a, x), 0.5 * _sc.gammaincc(a, -x))

    def _sf(self, x, a):
        return np.where(x > 0, 0.5 * _sc.gammaincc(a, x), 0.5 + 0.5 * _sc.gammainc(a, -x))

    def _entropy(self, a):
        return gamma._entropy(a) - np.log(0.5)

    def _ppf(self, q, a):
        return np.where(q > 0.5, _sc.gammaincinv(a, 2 * q - 1), -_sc.gammainccinv(a, 2 * q))

    def _isf(self, q, a):
        return np.where(q > 0.5, -_sc.gammaincinv(a, 2 * q - 1), _sc.gammainccinv(a, 2 * q))

    def _stats(self, a):
        mu2 = a * (a + 1.0)
        return (0.0, mu2, 0.0, (a + 2.0) * (a + 3.0) / mu2 - 3.0)

    # own:
    def _pdf(self, x, a):
        return np.exp(self._logpdf(x, a))

dgamma = dgamma_gen(name='dgamma')


class loggamma_gen(rv_continuous):
    def _rvs(self, c, size=None, random_state=None):
        return np.log(random_state.gamma(c + 1, size=size)) + np.log(random_state.uniform(size=size)) / c

    def _pdf(self, x, c):
        return np.exp(c * x - np.exp(x) - _sc.gammaln(c))

    def _logpdf(self, x, c):
        return c * x - np.exp(x) - _sc.gammaln(c)

    def _cdf(self, x, c):
        return _where(x < _LOGXMIN, (x, c), lambda x, c: np.exp(c * x - _sc.gammaln(c + 1)), lambda x, c: _sc.gammainc(c, np.exp(x)))

    def _ppf(self, q, c):
        g = _sc.gammaincinv(c, q)
        return _where(g < _XMIN, (g, q, c), lambda g, q, c: (np.log(q) + _sc.gammaln(c + 1)) / c, lambda g, q, c: np.log(g))

    def _sf(self, x, c):
        return _where(x < _LOGXMIN, (x, c), lambda x, c: -np.expm1(c * x - _sc.gammaln(c + 1)), lambda x, c: _sc.gammaincc(c, np.exp(x)))

    def _isf(self, q, c):
        g = _sc.gammainccinv(c, q)
        return _where(g < _XMIN, (g, q, c), lambda g, q, c: (np.log1p(-q) + _sc.gammaln(c + 1)) / c, lambda g, q, c: np.log(g))

    def _stats(self, c):
        mean = _sc.digamma(c)
        var = _sc.polygamma(1, c)
        skewness = _sc.polygamma(2, c) / np.power(var, 1.5)
        excess_kurtosis = _sc.polygamma(3, c) / (var * var)
        return (mean, var, skewness, excess_kurtosis)

    def _entropy(self, c):

        def regular(c):
            h = _sc.gammaln(c) - c * _sc.digamma(c) + c
            return h

        def asymptotic(c):
            term = -0.5 * np.log(c) + c ** (-1.0) / 6 - c ** (-3.0) / 90 + c ** (-5.0) / 210
            h = norm._entropy() + term
            return h
        return _where(c >= 45, c, asymptotic, regular)

loggamma = loggamma_gen(name='loggamma')


class gennorm_gen(rv_continuous):
    def _pdf(self, x, beta):
        return np.exp(self._logpdf(x, beta))

    def _logpdf(self, x, beta):
        return np.log(0.5 * beta) - _sc.gammaln(1.0 / beta) - abs(x) ** beta

    def _sf(self, x, beta):
        return self._cdf(-x, beta)

    def _isf(self, x, beta):
        return -self._ppf(x, beta)

    def _munp(self, n, beta):
        if n == 0:
            return 1.0
        if n % 2 == 0:
            c1, cn = _sc.gammaln([1.0 / beta, (n + 1.0) / beta])
            return np.exp(cn - c1)
        else:
            return 0.0

    def _stats(self, beta):
        c1, c3, c5 = _sc.gammaln([1.0 / beta, 3.0 / beta, 5.0 / beta])
        return (0.0, np.exp(c3 - c1), 0.0, np.exp(c5 + c1 - 2.0 * c3) - 3.0)

    def _entropy(self, beta):
        return 1.0 / beta - np.log(0.5 * beta) + _sc.gammaln(1.0 / beta)

    def _rvs(self, beta, size=None, random_state=None):
        z = random_state.gamma(1 / beta, size=size)
        y = z ** (1 / beta)
        y = np.asarray(y)
        mask = random_state.random(size=y.shape) < 0.5
        y[mask] = -y[mask]
        return y

    # own:
    def _ppf(self, q, beta):
        # (|x| has the upper tail 2 min(q, 1 - q))
        return np.sign(q - 0.5) * _gamma_root(2 * np.minimum(q, 1 - q), 1 / beta, 1 / beta, _sc.gammainccinv, False)

    def _cdf(self, x, beta):
        t = np.abs(x)
        return np.where((x < 0) & (t > 0.5), 0.5 * _sc.gammaincc(1 / beta, t ** beta), 0.5 + 0.5 * np.sign(x) * _gamma_low(1 / beta, t, beta))

gennorm = gennorm_gen(name='gennorm')


class halfgennorm_gen(rv_continuous):
    def _pdf(self, x, beta):
        return np.exp(self._logpdf(x, beta))

    def _logpdf(self, x, beta):
        return np.log(beta) - _sc.gammaln(1.0 / beta) - x ** beta

    def _munp(self, n, beta):
        return _sc.poch(1 / beta, n / beta)

    def _entropy(self, beta):
        return 1.0 / beta - np.log(beta) + _sc.gammaln(1.0 / beta)

    # own:
    def _ppf(self, q, beta):
        return _gamma_root(q, 1 / beta, 1 / beta, _sc.gammaincinv, True)

    def _isf(self, q, beta):
        return _gamma_root(q, 1 / beta, 1 / beta, _sc.gammainccinv, False)

    def _cdf(self, x, beta):
        return _gamma_low(1 / beta, x, beta)

    def _sf(self, x, beta):
        return np.where(x < 0.5, 1 - _gamma_low(1 / beta, x, beta), _sc.gammaincc(1 / beta, x ** beta))

halfgennorm = halfgennorm_gen(a=0, name='halfgennorm')


class chi_gen(rv_continuous):
    def _pdf(self, x, df):
        return np.exp(self._logpdf(x, df))

    def _logpdf(self, x, df):
        l = np.log(2) - 0.5 * np.log(2) * df - _sc.gammaln(0.5 * df)
        return l + _sc.xlogy(df - 1.0, x) - 0.5 * x ** 2

    def _cdf(self, x, df):
        return _sc.gammainc(0.5 * df, 0.5 * x ** 2)

    def _sf(self, x, df):
        return _sc.gammaincc(0.5 * df, 0.5 * x ** 2)

    def _ppf(self, q, df):
        return np.sqrt(2 * _sc.gammaincinv(0.5 * df, q))

    def _isf(self, q, df):
        return np.sqrt(2 * _sc.gammainccinv(0.5 * df, q))

    def _entropy(self, df):

        def regular_formula(df):
            return _sc.gammaln(0.5 * df) + 0.5 * (df - np.log(2) - (df - 1) * _sc.digamma(0.5 * df))

        def asymptotic_formula(df):
            return 0.5 + np.log(np.pi) / 2 - df ** (-1) / 6 - df ** (-2) / 6 - 4 / 45 * df ** (-3) + df ** (-4) / 15
        return _where(df < 300, df, regular_formula, asymptotic_formula)

    # own:
    def _rvs(self, df, size=None, random_state=None):
        return np.sqrt(_draw_chi2(df, size, random_state))

    def _stats(self, df):
        # (df - mu^2 cancels for large df: from 40 on by the series of log(Gamma(z + 1/2)/Gamma(z)) in 1/z, DLMF 5.11.8, z = df/2)
        z = df / 2
        mu = np.sqrt(2) * _sc.poch(z, 0.5)
        t = 1 / np.where(df < 40, 40., df)
        u = t * t
        v = np.where(df < 40, df - mu * mu, -df * np.expm1(-t / 2 + u * t * (1 / 12 - u * (1 / 10 - u * (17 / 56 - u * (31 / 18))))))
        g1 = mu * (1 - 2 * v) / v ** 1.5
        return mu, v, g1, 2 / v * (1 - mu * np.sqrt(v) * g1 - v)

chi = chi_gen(a=0.0, name='chi')


class erlang_gen(gamma_gen):
    def _argcheck(self, a):
        allint = np.all(np.floor(a) == a)
        if not allint:
            message = f'The shape parameter of the erlang distribution has been given a non-integer value {(np.reshape(a, ()) if np.size(a) == 1 else a)!r}.'
            warnings.warn(message, RuntimeWarning, stacklevel=3)
        return a > 0

    def _fitstart(self, data):
        y = data - np.mean(data)
        skew = np.mean(y ** 3) / np.mean(y ** 2) ** 1.5
        return _fit_start(self, data, (int(4.0 / (1e-8 + skew ** 2)),))

erlang = erlang_gen(a=0.0, name='erlang')


class gengamma_gen(rv_continuous):
    def _argcheck(self, a, c):
        return (a > 0) & (c != 0)

    def _pdf(self, x, a, c):
        return np.exp(self._logpdf(x, a, c))

    def _logpdf(self, x, a, c):
        return _where((x != 0) | (c > 0), (x, c, a), lambda x, c, a: np.log(abs(c)) + _sc.xlogy(c * a - 1, x) - x ** c - _sc.gammaln(a), fill_value=-np.inf)

    def _rvs(self, a, c, size=None, random_state=None):
        r = random_state.standard_gamma(a, size=size)
        return r ** (1.0 / c)

    def _munp(self, n, a, c):
        # (infinite for a + n/c <= 0, where the gamma function's formula goes on with finite values)
        return _where(a + n / c > 0, (a, c), lambda a, c: _sc.poch(a, n * 1.0 / c), fill_value=np.inf)

    def _entropy(self, a, c):

        def regular(a, c):
            val = _sc.psi(a)
            A = a * (1 - val) + val / c
            B = _sc.gammaln(a) - np.log(abs(c))
            h = A + B
            return h

        def asymptotic(a, c):
            return norm._entropy() - np.log(a) / 2 - np.log(np.abs(c)) + a ** (-1.0) / 6 - a ** (-3.0) / 90 + (np.log(a) - a ** (-1.0) / 2 - a ** (-2.0) / 12 + a ** (-4.0) / 120) / c
        return _where(a >= 200, (a, c), asymptotic, regular)

    # own:
    def _ppf(self, q, a, c):
        return np.where(c > 0, _gamma_root(q, a, 1 / c, _sc.gammaincinv, True), _gamma_root(q, a, 1 / c, _sc.gammainccinv, False))

    def _isf(self, q, a, c):
        return np.where(c > 0, _gamma_root(q, a, 1 / c, _sc.gammainccinv, False), _gamma_root(q, a, 1 / c, _sc.gammaincinv, True))

    def _cdf(self, x, a, c):
        return np.where(c > 0, _gamma_low(a, x, c), _sc.gammaincc(a, x ** c))

    def _sf(self, x, a, c):
        return np.where(c > 0, _sc.gammaincc(a, x ** c), _gamma_low(a, x, c))

gengamma = gengamma_gen(a=0.0, name='gengamma')


class foldnorm_gen(rv_continuous):
    def _argcheck(self, c):
        return c >= 0

    def _rvs(self, c, size=None, random_state=None):
        return abs(random_state.standard_normal(size) + c)

    def _pdf(self, x, c):
        return _norm_pdf(x + c) + _norm_pdf(x - c)

    def _sf(self, x, c):
        return _norm_sf(x - c) + _norm_sf(x + c)

    def _stats(self, c):
        c2 = c * c
        expfac = np.exp(-0.5 * c2) / np.sqrt(2.0 * np.pi)
        mu = 2.0 * expfac + c * _sc.erf(c / np.sqrt(2))
        mu2 = c2 + 1 - mu * mu
        g1 = 2.0 * (mu * mu * mu - c2 * mu - expfac)
        g1 /= np.power(mu2, 1.5)
        g2 = c2 * (c2 + 6.0) + 3 + 8.0 * expfac * mu
        g2 += (2.0 * (c2 - 3.0) - 3.0 * mu ** 2) * mu ** 2
        g2 = g2 / mu2 ** 2.0 - 3.0
        # (far out it is the normal law about c)
        far = c > 9.5
        return tuple(np.where(far, a, b) for a, b in ((c, mu), (1., mu2), (0., g1), (0., g2)))

    # own:
    def _cdf(self, x, c):
        return _strip(x - c, 2 * x)

    def _isf(self, q, c):
        # (bisection between |z| and |z| + c, z the normal quantile, then Newton's steps on log sf)
        lo, hi = np.maximum(c - _norm_ppf(q), 0.), c + np.abs(_norm_ppf(q / 2))
        for _ in range(60):
            m = (lo + hi) / 2
            up = self._sf(m, c) > q
            lo, hi = np.where(up, m, lo), np.where(up, hi, m)
        return (lo + hi) / 2

    def _ppf(self, q, c):
        # (where the other half matters not, the normal quantile; else Newton's steps on log cdf over log x)
        z = c + _norm_ppf(q)
        flat = _norm_pdf(c)
        x = np.where(z > 1, z, np.minimum(q / (2 * np.where(flat > 0, flat, 1.)), 40.))
        low = q <= 0.1
        if not np.all(low):
            x = np.where(low, x, self._isf(np.where(low, 0.5, 1 - q), c))
        for _ in range(30):
            f = self._cdf(x, c)
            x = np.where(low, x * np.exp(np.clip((np.log(q) - np.log(f)) * f / (x * self._pdf(x, c)), -2, 2)), x)
        return x

foldnorm = foldnorm_gen(a=0.0, name='foldnorm')


class moyal_gen(rv_continuous):
    def _rvs(self, size=None, random_state=None):
        u1 = gamma.rvs(a=0.5, scale=2, size=size, random_state=random_state)
        return -np.log(u1)

    def _pdf(self, x):
        return np.exp(-0.5 * (x + np.exp(-x))) / np.sqrt(2 * np.pi)

    def _cdf(self, x):
        return _sc.erfc(np.exp(-0.5 * x) / np.sqrt(2))

    def _sf(self, x):
        return _sc.erf(np.exp(-0.5 * x) / np.sqrt(2))

    def _ppf(self, x):
        return -np.log(2 * _sc.erfcinv(x) ** 2)

    def _stats(self):
        mu = np.log(2) + np.euler_gamma
        mu2 = np.pi ** 2 / 2
        g1 = 28 * np.sqrt(2) * _sc.zeta(3) / np.pi ** 3
        g2 = 4.0
        return (mu, mu2, g1, g2)

    def _munp(self, n):
        if n == 1.0:
            return np.log(2) + np.euler_gamma
        elif n == 2.0:
            return np.pi ** 2 / 2 + (np.log(2) + np.euler_gamma) ** 2
        elif n == 3.0:
            tmp1 = 1.5 * np.pi ** 2 * (np.log(2) + np.euler_gamma)
            tmp2 = (np.log(2) + np.euler_gamma) ** 3
            tmp3 = 14 * _sc.zeta(3)
            return tmp1 + tmp2 + tmp3
        elif n == 4.0:
            tmp1 = 4 * 14 * _sc.zeta(3) * (np.log(2) + np.euler_gamma)
            tmp2 = 3 * np.pi ** 2 * (np.log(2) + np.euler_gamma) ** 2
            tmp3 = (np.log(2) + np.euler_gamma) ** 4
            tmp4 = 7 * np.pi ** 4 / 4
            return tmp1 + tmp2 + tmp3 + tmp4
        else:
            return super()._munp(n)

    # own:
    def _isf(self, q):
        return -np.log(2) - 2 * np.log(_sc.erfinv(q))

moyal = moyal_gen(name='moyal')


class betaprime_gen(rv_continuous):
    _support_mask = rv_continuous._open_support_mask

    def _rvs(self, a, b, size=None, random_state=None):
        u1 = gamma.rvs(a, size=size, random_state=random_state)
        u2 = gamma.rvs(b, size=size, random_state=random_state)
        return u1 / u2

    def _pdf(self, x, a, b):
        return np.exp(self._logpdf(x, a, b))

    def _logpdf(self, x, a, b):
        return _sc.xlogy(a - 1.0, x) - _sc.xlog1py(a + b, x) - _sc.betaln(a, b)

    def _cdf(self, x, a, b):
        return _where(x > 1, (x, a, b), lambda x_, a_, b_: beta._sf(1 / (1 + x_), b_, a_), lambda x_, a_, b_: beta._cdf(x_ / (1 + x_), a_, b_))

    def _sf(self, x, a, b):
        return _where(x > 1, (x, a, b), lambda x_, a_, b_: beta._cdf(1 / (1 + x_), b_, a_), lambda x_, a_, b_: beta._sf(x_ / (1 + x_), a_, b_))

    def _ppf(self, p, a, b):
        p, a, b = np.broadcast_arrays(p, a, b)
        r = _sc.betaincinv(a, b, p)
        with np.errstate(divide='ignore'):
            out = r / (1 - r)
        rnear1 = r > 0.9999
        if np.isscalar(r):
            if rnear1:
                out = 1 / _sc.betainccinv(b, a, p) - 1
        else:
            out[rnear1] = 1 / _sc.betainccinv(b[rnear1], a[rnear1], p[rnear1]) - 1
        return out

    def _munp(self, n, a, b):
        return _where(b > n, (a, b), lambda a, b: np.prod([(a + i - 1) / (b - i) for i in range(1, int(n) + 1)], axis=0), fill_value=np.inf)

    # own:
    def _isf(self, q, a, b):
        # (w = 1/(1 + x) and its complement, whichever is the smaller one)
        w = _sc.betaincinv(b, a, q)
        v = _sc.betainccinv(a, b, q)
        return np.where(w < 0.5, (1 - w) / w, v / (1 - v))

    def _entropy(self, a, b):
        return _sc.betaln(a, b) - (a - 1) * (_sc.digamma(a) - _sc.digamma(b)) + (a + b) * (_sc.digamma(a + b) - _sc.digamma(b))

betaprime = betaprime_gen(a=0.0, name='betaprime')
