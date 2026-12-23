"""scipy.stats for Sagebrush in the browser: the distributions William's
QRPM book corpus uses (norm, t, f, chi2, cauchy, levy and binom), as SciPy
1.18's: frozen or not, loc and scale, NumPy's broadcasting, SciPy's values at
the support's ends and nan for an invalid parameter.  The statistics
functions (skew, kurtosis, pearsonr, spearmanr, linregress, rankdata,
ttest_ind, levene, bartlett, fligner, fisher_exact, jarque_bera, describe,
zscore, iqr, sem, kendalltau, tests of normality, Kolmogorov-Smirnov
tests and multiscale graph correlation) are lib/_scipy_stats_py.py's,
a chunk of its own, imported at the first call of one of them.  (Under CPython, use SciPy
itself.)

The values come from scipy.special (lib/_special.py and
lib/_special_ibeta.py), each tail computed directly rather than as 1 minus
the other: a cdf of 1e-300 or an sf of 1e-300 keeps its digits.  Where
Sagebrush computes no value (levy_stable, the fit methods, ...) it raises
NotImplementedError, never a guess."""

try:
    from _not_yet import missing as _missing
except ImportError:  # (this file under CPython, loaded by path: the plain AttributeError)
    def _missing(msg, name, mod):
        return AttributeError(msg)
import math as _math

import numpy as np

import scipy.special as _sc

__all__ = ["norm", "t", "f", "chi2", "cauchy", "levy", "binom",
           "rv_continuous", "rv_discrete", "rv_frozen", "levy_stable", "genextreme", "genpareto",
           "skew", "kurtosis", "pearsonr", "spearmanr", "linregress", "rankdata", "ttest_ind", "levene", "bartlett",
           "fligner", "fisher_exact", "jarque_bera", "describe", "zscore", "iqr", "sem", "kendalltau", "bootstrap", "BootstrapResult",
           "DegenerateDataWarning", "skewtest", "kurtosistest", "normaltest", "shapiro", "anderson",
           "ks_1samp", "ks_2samp", "kstest", "kstwo", "kstwobign", "multiscale_graphcorr",
           "gaussian_kde"]

_NAN = float("nan")
_INF = float("inf")
_LOG_SQRT_2PI = 0.9189385332046727


def _scalar_or(a):
    # (SciPy's result for scalar input: a NumPy scalar, not a 0-d array; a NumPy scalar already one)
    if isinstance(a, np.ndarray):
        return a[()] if a.ndim == 0 else a
    return np.float64(a) if isinstance(a, float) else a


def _ibeta_root(a, b, p):
    """(x, y, log x) with I_x(a, b) = p and y = 1 - x, each to its own
    precision: y by the symmetry I_y(b, a) = 1 - p (betainccinv, p given
    exactly) where x > 1/2, so a root near 1 keeps 1 - x's digits; log x by
    the tail's leading term x^a / (a B(a, b)) = p where x underflows"""
    a, b, p = [np.array(v, dtype=float).reshape(-1) for v in np.broadcast_arrays(a, b, p)]
    x = np.asarray(_sc.betaincinv(a, b, p), dtype=float).reshape(-1).copy()
    y = 1 - x
    big = x > 0.5
    if np.any(big):
        y[big] = np.asarray(_sc.betainccinv(b[big], a[big], p[big]), dtype=float).reshape(-1)
        x[big] = 1 - y[big]
    with np.errstate(divide="ignore"):
        lx = np.log(x)
    tiny = (x < 1e-300) & (p > 0)
    if np.any(tiny):
        lx[tiny] = (np.log(p[tiny]) + np.log(a[tiny]) + _sc.betaln(a[tiny], b[tiny])) / a[tiny]
    return x, y, lx


def _flat(*arrays):
    """the arguments broadcast together, as float64 copies flattened to 1-d (the
    computation's masks need an axis), and the broadcast shape to restore"""
    b = np.broadcast_arrays(*[np.asarray(a, dtype=float) for a in arrays])
    shape = b[0].shape
    return shape, [np.array(x, dtype=float).reshape(-1) for x in b]


def _done(out, shape):
    return _scalar_or(np.asarray(out, dtype=float).reshape(shape))


def _unsupported(what):
    return NotImplementedError("scipy.stats.%s is not in Sagebrush yet (the distributions here: %s)"
                               % (what, ", ".join(__all__[:7])))


class rv_frozen:
    """a distribution with its shape parameters, loc and scale fixed (SciPy's
    rv_continuous_frozen / rv_discrete_frozen)"""

    def __init__(self, dist, *args, **kwds):
        self.dist = dist
        self.args = args
        self.kwds = kwds

    def __getattr__(self, name):
        method = getattr(self.dist, name)
        if name in ("pdf", "logpdf", "pmf", "logpmf", "cdf", "logcdf", "sf", "logsf", "ppf", "isf"):
            return lambda x: method(x, *self.args, **self.kwds)
        if name in ("mean", "var", "std", "median", "entropy", "support"):
            return lambda: method(*self.args, **self.kwds)
        if name == "stats":
            return lambda moments="mv": method(*self.args, moments=moments, **self.kwds)
        if name == "interval":
            return lambda confidence: method(confidence, *self.args, **self.kwds)
        if name == "rvs":
            return lambda size=None, random_state=None: method(*self.args, size=size, random_state=random_state, **self.kwds)
        if name == "moment":
            return lambda order: method(order, *self.args, **self.kwds)
        raise AttributeError("'rv_frozen' object has no attribute %r" % name)


class _Dist:
    """What a continuous and a discrete distribution share: the parsing of
    shapes, loc and scale, their checks, broadcasting"""
    name = ""
    shapes = ()
    discrete = False

    def __call__(self, *args, **kwds):
        return rv_frozen(self, *args, **kwds)

    def freeze(self, *args, **kwds):
        return rv_frozen(self, *args, **kwds)

    def _parse(self, args, kwds, scale_ok=True):
        n = len(self.shapes)
        kwds = dict(kwds)
        args = list(args)
        for i, s in enumerate(self.shapes):
            if s in kwds:
                if i < len(args):
                    raise TypeError("_parse_args() got multiple values for argument '%s'" % s)
                args.append(kwds.pop(s))
        if len(args) < n:
            missing = self.shapes[len(args):]
            raise TypeError("_parse_args() missing %d required positional argument%s: %s"
                            % (len(missing), "" if len(missing) == 1 else "s", ", ".join("'%s'" % m for m in missing)))
        extra = args[n:]
        args = args[:n]
        for i, kw in enumerate(("loc", "scale")[:len(extra)]):
            if kw in kwds:
                raise TypeError("_parse_args() got multiple values for argument '%s'" % kw)
        loc = kwds.pop("loc", 0)
        scale = kwds.pop("scale", 1)
        if extra:
            loc = extra[0]
            if len(extra) > 1:
                if not scale_ok:
                    raise TypeError("_parse_args() takes from %d to %d positional arguments but %d were given" % (n, n + 1, n + len(extra)))
                scale = extra[1]
            if len(extra) > (2 if scale_ok else 1):
                raise TypeError("_parse_args() takes from %d to %d positional arguments but %d were given"
                                % (n, n + (2 if scale_ok else 1), n + len(extra)))
        if kwds:
            raise TypeError("%s() got an unexpected keyword argument '%s'" % (self.name, next(iter(kwds))))
        return args, loc, scale

    def _argcheck(self, *args):
        ok = True
        for a in args:
            ok = ok & (a > 0)
        return ok

    def support(self, *args, **kwds):
        """(a, b) for the parameters: broadcast together, nan where they are invalid, as SciPy's (a discrete
        distribution's in its parameters' own dtype where none is)"""
        args, loc, scale = self._parse(args, kwds, scale_ok=not self.discrete)
        fargs = [np.asarray(x, dtype=float) for x in args]
        a, b = self._support(*fargs)
        if all(np.ndim(x) == 0 for x in list(args) + [loc, scale]):
            ok = bool(self._argcheck(*fargs)) and (self.discrete or float(scale) > 0)
            if not ok:
                # (SciPy's: two Python floats, nan, for invalid parameters)
                return _NAN, _NAN
        if self.discrete:
            raw = [np.asarray(x) for x in args]
            ra, rb = self._support_raw(*raw)
            lo, hi = np.asarray(ra) + np.asarray(loc), np.asarray(rb) + np.asarray(loc)
        else:
            lo = np.asarray(loc, dtype=float) + np.asarray(scale, dtype=float) * a
            hi = np.asarray(loc, dtype=float) + np.asarray(scale, dtype=float) * b
        ok = self._argcheck(*fargs) & (True if self.discrete else (np.asarray(scale, dtype=float) > 0))
        shape = np.broadcast_arrays(np.asarray(lo), np.asarray(hi), np.asarray(ok))[0].shape
        lo, hi, ok = [np.broadcast_to(np.asarray(v), shape) for v in (lo, hi, ok)]
        if not np.all(ok):
            lo = np.where(ok, lo.astype(float), _NAN)
            hi = np.where(ok, hi.astype(float), _NAN)
        return _scalar_or(np.array(lo)), _scalar_or(np.array(hi))

    def fit(self, *args, **kwds):
        raise _unsupported("%s.fit" % self.name)

    def mean(self, *args, **kwds):
        return self.stats(*args, moments="m", **kwds)

    def var(self, *args, **kwds):
        return self.stats(*args, moments="v", **kwds)

    def std(self, *args, **kwds):
        return _scalar_or(np.sqrt(self.stats(*args, moments="v", **kwds)))

    def median(self, *args, **kwds):
        return self.ppf(0.5, *args, **kwds)

    def interval(self, confidence, *args, **kwds):
        c = np.asarray(confidence, dtype=float)
        if np.any((c > 1) | (c < 0)):
            raise ValueError("confidence must be in [0, 1]")
        return self.ppf((1 - c) / 2, *args, **kwds), self.ppf((1 + c) / 2, *args, **kwds)


class rv_continuous(_Dist):
    """A continuous distribution, as SciPy's rv_continuous: the standardized
    _pdf, _cdf, _sf, _ppf, _isf (and their logs where they lose digits) of
    each subclass, with loc and scale applied here"""
    _pdf_at_ends = False

    def _support(self, *args):
        return -_INF, _INF

    def _logpdf(self, z, *args):
        with np.errstate(divide="ignore"):
            return np.log(self._pdf(z, *args))

    def _logcdf(self, z, *args):
        # (log1p(-sf) where the cdf is above 1/2: log(cdf) would lose the sf's digits there)
        c = np.asarray(self._cdf(z, *args), dtype=float)
        with np.errstate(divide="ignore"):
            return np.where(c > 0.5, np.log1p(-np.asarray(self._sf(z, *args), dtype=float)), np.log(c))

    def _logsf(self, z, *args):
        c = np.asarray(self._sf(z, *args), dtype=float)
        with np.errstate(divide="ignore"):
            return np.where(c > 0.5, np.log1p(-np.asarray(self._cdf(z, *args), dtype=float)), np.log(c))

    def _isf(self, q, *args):
        return self._ppf(1 - q, *args)

    def _prep(self, x, args, kwds):
        args, loc, scale = self._parse(args, kwds)
        shape, arrs = _flat(x, loc, scale, *args)
        x, loc, scale = arrs[:3]
        shp = arrs[3:]
        ok = (scale > 0) & self._argcheck(*shp) & (loc == loc) & np.ones(x.shape, dtype=bool)
        a, b = self._support(*shp)
        a = a + np.zeros(x.shape)
        b = b + np.zeros(x.shape)
        return shape, x, loc, scale, shp, ok, a, b

    def _eval(self, which, x, args, kwds, inside, below, above):
        shape, x, loc, scale, shp, ok, a, b = self._prep(x, args, kwds)
        with np.errstate(invalid="ignore", divide="ignore", over="ignore"):
            z = (x - loc) / scale
        out = np.full(x.shape, _NAN)
        lo = ok & (z <= a) & (z == z)
        hi = ok & (z >= b) & (z == z)
        mid = ok & (z > a) & (z < b)
        out[lo] = below
        out[hi] = above
        if self._pdf_at_ends and which in ("pdf", "logpdf"):
            # (SciPy evaluates these distributions' density formula at the support's ends, 0 and inf: inf, a
            # value, 0 or nan by the shape, as chi2.pdf(0, 1) = inf, f.pdf(inf, 3, 7.5) = nan)
            ends = ok & ((z == a) | (z == b))
            if np.any(ends):
                with np.errstate(divide="ignore", invalid="ignore", over="ignore"):
                    v = np.asarray(self._logpdf(z[ends], *[s_[ends] for s_ in shp]), dtype=float)
                    out[ends] = np.exp(v) / scale[ends] if which == "pdf" else v - np.log(scale[ends])
        if np.any(mid):
            sub = [s[mid] for s in shp]
            v = inside(z[mid], *sub)
            if which in ("pdf",):
                v = v / scale[mid]
            elif which == "logpdf":
                v = v - np.log(scale[mid])
            out[mid] = v
        return _done(out, shape)

    def pdf(self, x, *args, **kwds):
        return self._eval("pdf", x, args, kwds, self._pdf, 0.0, 0.0)

    def logpdf(self, x, *args, **kwds):
        return self._eval("logpdf", x, args, kwds, self._logpdf, -_INF, -_INF)

    def cdf(self, x, *args, **kwds):
        return self._eval("cdf", x, args, kwds, self._cdf, 0.0, 1.0)

    def logcdf(self, x, *args, **kwds):
        return self._eval("logcdf", x, args, kwds, self._logcdf, -_INF, 0.0)

    def sf(self, x, *args, **kwds):
        return self._eval("sf", x, args, kwds, self._sf, 1.0, 0.0)

    def logsf(self, x, *args, **kwds):
        return self._eval("logsf", x, args, kwds, self._logsf, 0.0, -_INF)

    def _quantile(self, q, args, kwds, inner, end0, end1):
        shape, q, loc, scale, shp, ok, a, b = self._prep(q, args, kwds)
        out = np.full(q.shape, _NAN)
        e0 = ok & (q == 0)
        e1 = ok & (q == 1)
        mid = ok & (q > 0) & (q < 1)
        out[e0] = (end0(a, b) * scale + loc)[e0]
        out[e1] = (end1(a, b) * scale + loc)[e1]
        if np.any(mid):
            out[mid] = inner(q[mid], *[s[mid] for s in shp]) * scale[mid] + loc[mid]
        return _done(out, shape)

    def ppf(self, q, *args, **kwds):
        return self._quantile(q, args, kwds, self._ppf, lambda a, b: a, lambda a, b: b)

    def isf(self, q, *args, **kwds):
        return self._quantile(q, args, kwds, self._isf, lambda a, b: b, lambda a, b: a)

    def stats(self, *args, moments="mv", **kwds):
        args, loc, scale = self._parse(args, kwds)
        shape, arrs = _flat(loc, scale, *args)
        loc, scale = arrs[:2]
        shp = arrs[2:]
        ok = (scale > 0) & self._argcheck(*shp) & np.ones(loc.shape, dtype=bool)
        m, v, s, k = self._stats(*shp)
        res = []
        for c in moments:
            if c == "m":
                r = np.asarray(m, dtype=float) * scale + loc
            elif c == "v":
                r = np.asarray(v, dtype=float) * scale * scale
            elif c == "s":
                r = np.broadcast_to(np.asarray(s, dtype=float), loc.shape).copy()
            elif c == "k":
                r = np.broadcast_to(np.asarray(k, dtype=float), loc.shape).copy()
            else:
                continue
            r = np.where(ok, r, _NAN)
            res.append(_done(r, shape))
        return res[0] if len(res) == 1 else tuple(res)

    def rvs(self, *args, size=None, random_state=None, **kwds):
        args, loc, scale = self._parse(args, kwds)
        shape, z_args = _rvs_shape(self, args, loc, scale, size, True)
        rs = _random_state(random_state)
        z = self._rvs(rs, shape, *[np.broadcast_to(np.asarray(a, dtype=float), shape) for a in args])
        out = np.asarray(z, dtype=float) * np.asarray(scale, dtype=float) + np.asarray(loc, dtype=float)
        return _scalar_or(np.asarray(out, dtype=float).reshape(shape))

    def _rvs(self, rs, shape, *args):
        # (by inversion of a uniform draw: SciPy's own default, rv_continuous._rvs, so the same seed gives
        # SciPy's numbers)
        u = rs.uniform(size=None if shape == () else shape)
        flat = np.asarray(u, dtype=float).reshape(-1)
        return np.asarray(self._ppf(flat, *[np.asarray(a, dtype=float).reshape(-1) for a in args]), dtype=float).reshape(shape)


_DOMAIN = ("Domain error in arguments. The `scale` parameter must be positive for all distributions, and many "
           "distributions have restrictions on shape parameters. Please see the `scipy.stats.%s` documentation for details.")


def _rvs_shape(dist, args, loc, scale, size, continuous):
    """the sample's shape (size, else the parameters' broadcast shape) after SciPy's checks: every parameter in its
    domain (ValueError otherwise) and the parameters broadcasting to size"""
    fargs = [np.asarray(a, dtype=float) for a in args]
    ok = dist._argcheck(*fargs) & (np.asarray(scale, dtype=float) > 0 if continuous else True)
    if not np.all(ok):
        raise ValueError(_DOMAIN % dist.name)
    bshape = np.broadcast_arrays(np.asarray(loc), np.asarray(scale), *fargs)[0].shape
    if size is None:
        return bshape, fargs
    # (SciPy's, from NumPy's: a scalar bool is refused; an array gives its elements, a sequence its items, a bool
    # among them taken as 0 or 1; a dimension that isn't an integer is a TypeError, never truncated; checked before
    # any array is made of them, Sagebrush's numpy having no string arrays)
    if isinstance(size, (bool, np.bool_)):
        raise TypeError("an integer is required")
    if isinstance(size, np.ndarray) and size.size == 0 and size.ndim <= 1:
        # (an empty array, of any dtype: no dimensions, a scalar's shape)
        size = ()
    if isinstance(size, np.ndarray):
        # (an integer array of rank 0 or 1: a bool array is refused as a bool is, a higher rank by NumPy's index rule)
        if size.dtype.kind == "b":
            raise TypeError("an integer is required")
        if size.ndim > 1:
            raise TypeError("only integer scalar arrays can be converted to a scalar index")
        if size.dtype.kind not in "iu":
            raise TypeError("'numpy.%s' object cannot be interpreted as an integer" % size.dtype.name)
        dims = [int(v) for v in size.reshape(-1).tolist()]
    else:
        dims = list(size) if isinstance(size, (tuple, list)) else [size]
    for v in dims:
        if isinstance(v, str):
            raise TypeError("'numpy.str_' object cannot be interpreted as an integer")
        if not isinstance(v, (int, np.integer, bool, np.bool_)):
            raise TypeError("'numpy.%s' object cannot be interpreted as an integer" % type(np.asarray(v)[()]).__name__)
    size_ = tuple(int(v) for v in dims)
    if any(v < 0 for v in size_):
        raise ValueError("negative dimensions are not allowed")
    try:
        fits = np.broadcast_arrays(np.zeros(size_), np.zeros(bshape))[0].shape == size_
    except ValueError:
        fits = False
    if not fits:
        raise ValueError("size does not match the broadcast shape of the parameters. %s, %s, %s"
                         % (size, tuple(np.int64(v) for v in size_), bshape))
    return size_, fargs


def _no_sampler(name, method):
    def f(self, rs, shape, *args):
        raise NotImplementedError("scipy.stats.%s.rvs is not in Sagebrush yet: Sagebrush's numpy.random has no %s, "
                                  "SciPy's sampler for it" % (name, method))
    return f


def _random_state(seed):
    # (SciPy's check_random_state)
    if seed is None or seed is np.random:
        # (NumPy's global RandomState: numpy.random.mtrand._rand there, Sagebrush's numpy.random._global here; the
        # same stream np.random.seed sets)
        mt = getattr(np.random, "mtrand", None)
        return mt._rand if mt is not None else np.random._global
    if isinstance(seed, (int, np.integer)):
        return np.random.RandomState(seed)
    if isinstance(seed, (np.random.RandomState, np.random.Generator)):
        return seed
    raise ValueError("%r cannot be used to seed a numpy.random.RandomState instance" % (seed,))


# ------------------------------------------------------------------ norm

class norm_gen(rv_continuous):
    """the normal distribution: Phi by ndtr, its log by log_ndtr, the
    quantile by ndtri, each tail directly"""
    name = "norm"

    def _pdf(self, z):
        return np.exp(-0.5 * z * z - _LOG_SQRT_2PI)

    def _logpdf(self, z):
        return -0.5 * z * z - _LOG_SQRT_2PI

    def _cdf(self, z):
        return _sc.ndtr(z)

    def _sf(self, z):
        return _sc.ndtr(-z)

    def _logcdf(self, z):
        return _sc.log_ndtr(z)

    def _logsf(self, z):
        return _sc.log_ndtr(-z)

    def _ppf(self, q):
        return _sc.ndtri(q)

    def _isf(self, q):
        return -_sc.ndtri(q)

    def _stats(self):
        return 0.0, 1.0, 0.0, 0.0

    def _rvs(self, rs, shape):
        return rs.standard_normal(None if shape == () else shape)


norm = norm_gen()


# ------------------------------------------------------------------ Student's t

class t_gen(rv_continuous):
    """Student's t with df degrees of freedom: its cdf by the incomplete beta
    function, I_(df/(df+x^2))(df/2, 1/2)/2 in the tails, and
    1/2 + I_(x^2/(df+x^2))(1/2, df/2)/2 near 0, where the first argument
    would round to 1 (DLMF 8.17.4's symmetry, each form where its argument
    keeps its digits); the quantile by the inverse of the same form; df = inf
    is the standard normal, the limit, as SciPy's"""
    name = "t"
    shapes = ("df",)

    def _by_df(self, finite, normal, z, df):
        # (df = inf is the standard normal, its limit, as SciPy's; the other elements by the finite formulas)
        inf = df == _INF
        if not np.any(inf):
            return finite(z, df)
        out = np.empty(df.shape)
        out[inf] = normal(z[inf])
        if not np.all(inf):
            out[~inf] = finite(z[~inf], df[~inf])
        return out

    def _pdf(self, z, df):
        return np.exp(self._logpdf(z, df))

    def _logpdf(self, z, df):
        return self._by_df(self._logpdf_finite, norm._logpdf, z, df)

    def _logpdf_finite(self, z, df):
        # (Gamma((df+1)/2) / (sqrt(df pi) Gamma(df/2)) = 1 / (sqrt(df) B(df/2, 1/2)))
        return -0.5 * np.log(df) - _sc.betaln(df / 2, 0.5) - (df + 1) / 2 * np.log1p(z * z / df)

    def _tail(self, z, df):
        # (P(T > |z|): the one-sided tail)
        z2 = z * z
        # At df=2, I_x(1, 1/2) = 1 - sqrt(1-x). Use expm1 as in
        # stdtr, retaining the last bits that decide ties in KS tests.
        two = df == 2
        near = (z2 < df) & ~two
        w = np.empty(z.shape)
        if np.any(two):
            v = z2[two]
            x = 2 / (2 + v)
            with np.errstate(divide="ignore", invalid="ignore"):
                u = np.where(v < 1, v / (2 + v), 1 - x)
                w[two] = -0.5 * np.expm1(0.5 * np.where(x < 0.5, np.log1p(-x), np.log(u)))
        if np.any(near):
            u = z2[near] / (df[near] + z2[near])
            w[near] = 0.5 * _sc.betaincc(0.5, df[near] / 2, u)
        far = ~(near | two)
        if np.any(far):
            v = df[far] / (df[far] + z2[far])
            w[far] = 0.5 * _sc.betainc(df[far] / 2, 0.5, v)
        return w

    def _cdf(self, z, df):
        return self._by_df(self._cdf_finite, norm._cdf, z, df)

    def _cdf_finite(self, z, df):
        w = self._tail(z, df)
        return np.where(z < 0, w, 1 - w)

    def _sf(self, z, df):
        return self._by_df(self._sf_finite, norm._sf, z, df)

    def _sf_finite(self, z, df):
        w = self._tail(z, df)
        return np.where(z > 0, w, 1 - w)

    def _ppf(self, q, df):
        return self._by_df(self._ppf_finite, norm._ppf, q, df)

    def _ppf_finite(self, q, df):
        # (the two tails 2 min(q, 1 - q) = I_v(df/2, 1/2), v = df/(df + x^2), so x = sqrt(df (1 - v)/v), v and 1 - v
        # each to its precision (_ibeta_root), and through log v where v underflows; near the centre,
        # |1 - 2q| = I_u(1/2, df/2), u = x^2/(df + x^2), x = sqrt(df u/(1 - u)))
        s = np.minimum(q, 1 - q)
        two = 2 * s
        x = np.empty(q.shape)
        tail = two < 0.5
        if np.any(tail):
            v, w, lv = _ibeta_root(df[tail] / 2, 0.5, two[tail])
            dft = df[tail]
            with np.errstate(divide="ignore", over="ignore"):
                x[tail] = np.where(v >= 1e-300, np.sqrt(dft * (w / np.where(v > 0, v, 1.0))), np.exp(0.5 * (np.log(dft) - lv)))
        mid = ~tail
        if np.any(mid):
            u, w, lu = _ibeta_root(0.5, df[mid] / 2, np.abs(1 - 2 * q[mid]))
            x[mid] = np.sqrt(df[mid] * (u / w))
        return np.where(q < 0.5, -x, x)

    def _isf(self, q, df):
        return -self._ppf(q, df)

    def _stats(self, df):
        # (df = inf: the standard normal's 0, 1, 0, 0)
        fin = np.where(df == _INF, 5.0, df)
        m = np.where(df > 1, 0.0, _INF)
        v = np.where(df == _INF, 1.0, np.where(df > 2, fin / np.where(df > 2, fin - 2, 1.0), np.where(df > 1, _INF, _NAN)))
        s = np.where(df > 3, 0.0, _NAN)
        k = np.where(df == _INF, 0.0, np.where(df > 4, 6.0 / np.where(df > 4, fin - 4, 1.0), np.where(df > 2, _INF, _NAN)))
        return m, v, s, k

    _rvs = _no_sampler("t", "standard_t")


t = t_gen()


# ------------------------------------------------------------------ F

def _f_logpdf(z, n, m, old):
    """the F density's log at 0 < z < inf (old: SciPy's formula's value, n/2 log(n/m) + (n/2 - 1) log z -
    (n + m)/2 log1p(u) - log B(n/2, m/2), u = n z/m).  As the beta density's: with w = n z/(n z + m), f(z) =
    w^(n/2) (1 - w)^(m/2) / (B(n/2, m/2) z).  For n/2, m/2 >= 15 near the mean, w within half of
    a/(a + b) of it, by DiDonato and Morris's cancellation-free prefactor (lib/_special_ibeta.py's
    _betainc_logpre): there n/2 log w and log B(n/2, m/2) are large and cancel.  Else for u > 1 from 1/u:
    -(n + m)/2 log1p(1/u) - m/2 log u - log B - log z, with log u from logs where u or n/m leaves the
    doubles' normal range, so that n z/m doesn't overflow (B29 F3) and the large terms (n/2) log u don't
    cancel; for u <= 1 SciPy's formula, whose (n/2 - 1) log z keeps a small z's digits, from logs where n/m or u
    leaves the normal doubles.  A degree of freedom below 2^-1021, whose half rounds (or is 0), by _f_logpdf_tiny;
    one below 1e-200 (_DOF_TINY) by it too where log B(n/2, m/2) and log z, about the tiny dof's log and z's,
    cancel (F(1.9, 2.5e-306) at z = 1e-310: 1294 ulps by log B)"""
    if n < _HALF_EXACT or m < _HALF_EXACT:
        return _f_logpdf_tiny(z, n, m)
    v = _f_logpdf_main(z, n, m, old)
    if min(n, m) < _DOF_TINY:
        # (the tiny-dof form where its rounding bound is below an eighth of the general one's, whose log B and log z
        # are each about the tiny dof's log and z's)
        vt, bt = _f_logpdf_tiny(z, n, m, True)
        if not abs(v) < _INF or bt * _F_SWITCH < _bound(_math.log(min(n, m)), _math.log(min(n, m)), _math.log(z), v):
            return vt
    return v


def _f_logpdf_main(z, n, m, old):
    """_f_logpdf for both dofs at least 2^-1021"""
    a, b = n / 2, m / 2
    q = n / m
    u = q * z
    if _TINY <= q < _INF and _TINY <= u < _INF:
        lu = _math.log(u)
        w, c = (u / (1 + u), 1 / (1 + u)) if u <= 1 else (1 / (1 + 1 / u), (1 / u) / (1 + 1 / u))
    else:
        # (u = n z/m by whichever order keeps it and its intermediate normal doubles, (n z)/m or n (z/m), so that
        # log u keeps its digits (a subnormal n z has lost them already: z = 5e-324); else from the logs)
        exact_u = True
        for p, f in ((n * z, lambda p: p / m), (z / m, lambda p: n * p)):
            if _TINY <= p < _INF:
                u = f(p)
                if _TINY <= u < _INF:
                    lu = _math.log(u)
                    break
        else:
            exact_u = False
            lu = _math.log(n) - _math.log(m) + _math.log(z)
            u = _math.exp(lu) if lu < 709 else _INF
        w = c = None
    if a >= 15 and b >= 15 and w is not None:
        x0, y0 = a / (a + b), b / (a + b)
        d = w - x0 if w <= 0.5 else y0 - c
        if abs(d) <= 0.5 * min(x0, y0):
            # (_betainc_logpre's form, log(ab/(a+b))/2 - log(2 pi)/2 + a (log1p(e1) - e1) + b (log1p(e2) - e2) - (mu(a)
            # + mu(b) - mu(a + b)), with e1 = (w - x0)/x0 = (z - 1)/(u + 1) and e2 = (c - y0)/y0 = -(n/m) e1 formed
            # from z - 1, a double's one rounding, not from the rounded w, whose last bit times a's size would be
            # the error near z = 1)
            import _special
            e1 = (z - 1) / (u + 1)
            e2 = -q * e1
            s = a + b
            mu = _special._stirling_mu
            return (0.5 * _math.log(a / s * b) - 0.5 * _math.log(2 * _math.pi) + a * _special._log1pmx(e1)
                    + b * _special._log1pmx(e2) - (mu(a) + mu(b) - mu(s)) - _math.log(z))
    if w is not None:
        # (n/m and u normal doubles: the formula of the smallest rounding bound, _f_logpdf_best)
        return _f_logpdf_best(z, a, b, q, u, lu, old)
    if u <= 1:
        if w is not None:
            return old
        # (n/m or u out of the normal doubles, where SciPy's formula takes log 0: the same formula from logs, and
        # (n + m)/2 log1p(u) as (n + m)/2 u from its log where u is that small)
        if u >= 1e-300:
            big = (a + b) * _math.log1p(u)
        elif _TINY <= n * z < _INF and n / m < _INF:
            # ((n + m)/2 u = (n z)(1 + n/m)/2, its parts doubles)
            big = 0.5 * (n * z) * (1 + n / m)
        else:
            big = _math.exp(_math.log(a + b) + lu)
        if n == 2:
            # (F(2, m): a log(n/m) - log B(1, m/2) = log(2/m) + log(m/2) = 0 exactly, so log f = -(1 + m/2) log1p(u),
            # with (1 + m/2) u = z (1 + 2/m) where u is below 1e-300: no Stirling remainder of 3e-20 for -5e-324
            # (F(2, 1600) at z = 5e-324), nor a log B that rounds for m/2 below 15 m/2's size)
            return -(z * (1 + q)) if u < 1e-300 else -big
        if b >= 15 and b >= 100 * a:
            # (m/2 far above n/2: a log(n/m) - log B(a, b) = a log a - log Gamma(a) + D, D = log Gamma(a + b)
            # - log Gamma(b) - a log b, by Stirling's series with its large terms cancelled analytically:
            # D = (a - 1/2) log1p(t) + a g(t) - (mu(b) - mu(a + b)), t = a/b, g(t) = (log1p(t) - t)/t, so that no
            # term of a's size cancels (F(2, m) is -(m/2 + 1) log1p(2x/m) to its last bit at x = 5e-324))
            d = _lgamma_shift(a, b)
            head = _f_head(a)
            return head + d + (a - 1) * _math.log(z) - big
        if exact_u:
            # (a log(n/m) + (a - 1) log z as a log u - log z, u a double: no a log z to cancel)
            return a * lu - _math.log(z) - big - _special_betaln(a, b)
        return a * (_math.log(n) - _math.log(m)) + (a - 1) * _math.log(z) - big - _special_betaln(a, b)
    r = 1 / u if u < _INF else _math.exp(-lu)
    lz, lb = _math.log(z), _special_betaln(a, b)
    t1 = (a + b) * _math.log1p(r)
    v = -t1 - b * lu - lb - lz
    # (its rounding bound (_bound): the terms' sizes, log B's counted twice, and b times log u's rounding, log u's
    # size if u is a double, else the sizes of the three logs it is formed from)
    lerr = abs(lu) if exact_u else abs(_math.log(n)) + abs(_math.log(m)) + abs(lz)
    size = _bound(t1, b * lerr, lb, lb, lz)
    if not (a >= 15 and a >= 100 * b) or (abs(v) < _INF and size <= _F_KEEP * _BS * max(1.0, abs(v))):
        return v
    # (n/2 far above m/2, where -b log u and log B cancel to the value's size (F(1e308, 2) at z = 10: the logs' 711
    # against log B's 709): -b log u - log B(a, b) = b log b - log Gamma(b) - b log z + D(b, a), its large terms
    # b log a cancelled analytically, as in _f_logpdf_best; and (a + b) log1p(1/u), where 1/u is subnormal or below,
    # as ((a + b)/n)(m/z), its parts doubles)
    if r < 1e-300:
        t1 = ((a + b) / n) * (m / z)
        if not (0 < t1 < _INF):
            t1 = _math.exp(_math.log(a + b) - lu)
    head, d = _f_head(b, z, -1), _lgamma_shift(b, a)
    v2 = _fsum((-t1, head, -lz, d))
    # (kept only where its bound is below an eighth of the first's (_F_SWITCH), as in _f_logpdf_best: at a tiny
    # m/2, log Gamma(m/2) and log z cancel in both)
    return v2 if not abs(v) < _INF or _bound(t1, head, lz, d) * _F_SWITCH < size else v


def _bound(*terms):
    """a rounding bound in units of 2^60 eps: the sum of the terms' sizes, each scaled by 2^-60 (exactly), so that
    the bound of a value near the largest double is finite"""
    return _math.fsum([abs(t) * _BS for t in terms])


_BS = 2.0 ** -60
_EPS = 2.0 ** -52


def _fsum(xs):
    """math.fsum, or the plain sum where a partial sum overflows (fsum raises there): an infinite log density is
    -inf, never an error that discards the array"""
    try:
        return _math.fsum(xs)
    except OverflowError:
        return sum(xs)


def _f_logpdf_best(z, a, b, q, u, lu, old):
    """log f for q = n/m and u = q z normal doubles, by whichever of these formulas has the smallest rounding
    bound, each bound eps times the sum of its terms' sizes (log B's counted twice, its own error a unit or two of
    its size) and its arguments' propagated roundings, SciPy's formula (old) kept where its bound is within
    the tolerance (_F_KEEP) or no other's is below an eighth of its (_F_SWITCH): at F(67.4, 22.4) near z = 1
    SciPy's terms are 62 and the 1/u form's 25, for a value 0.14, where DiDonato and Morris's form's are 1.
    - for a, b >= 2, DiDonato and Morris's form (_f_logpdf_dm);
    - for u <= 1, SciPy's formula (old), and the same with a log(n/m) + (a - 1) log z as a log u - log z, so that
      no a log z cancels;
    - for u > 1, from 1/u: -(a + b) log1p(1/u) - b log u - log B - log z;
    - for u <= 1, b >= 15 and b >= 100 a, b far above a: a log a - log Gamma(a) + D(a, b) + (a - 1) log z
      - (a + b) log1p(u), D(a, b) = log Gamma(a + b) - log Gamma(b) - a log b (_lgamma_shift), as for n/m out of
      the doubles, with a + a log z as a log(e z) (_f_head);
    - for u > 1, a >= 15 and a >= 100 b, a far above b: -(a + b) log1p(1/u) + b log b - log Gamma(b) - (b + 1)
      log z + D(b, a), where -b log u - log B's large terms, b log a, cancel analytically (u = a z/b), with
      b - b log z as b log(e/z)"""
    lz = _math.log(z)
    lb = _special_betaln(a, b)
    l1 = _math.log1p(u)
    # (each bound in units of 2^60 eps (_bound), so that a sum of terms each below the largest double doesn't overflow)
    size = _bound(a * _math.log(q), (a - 1) * lz, (a + b) * l1, lb, lb)
    # (old is inf or nan where SciPy's n z/m overflows though u = (n/m) z doesn't: then not a candidate)
    finite = abs(old) < _INF
    if finite and size <= _F_KEEP * _BS * max(1.0, abs(old)):
        return old
    cands = [(size, old)] if finite else []
    if min(a, b) >= 2:
        cands.append(_f_logpdf_dm(z, a, b, q, u)[::-1])
    if u <= 1:
        cands.append((_bound(a * lu, lz, (a + b) * l1, lb, lb), a * lu - lz - (a + b) * l1 - lb))
        if b >= 15 and b >= 100 * a:
            d, head = _lgamma_shift(a, b), _f_head(a, z, 1)
            cands.append((_bound(head, d, lz, (a + b) * l1), _fsum((head, d, -lz, -(a + b) * l1))))
    else:
        t1 = (a + b) * _math.log1p(1 / u)
        cands.append((_bound(t1, b * lu, lb, lb, lz), -t1 - b * lu - lb - lz))
        if a >= 15 and a >= 100 * b:
            d, head = _lgamma_shift(b, a), _f_head(b, z, -1)
            cands.append((_bound(t1, head, lz, d), _fsum((-t1, head, -lz, d))))
    # (a formula whose value is nan, its terms inf - inf or its deviation e1 at -1, is not a candidate: where the
    # value is beyond the doubles another's is -inf, f = 0, not nan)
    cands = [c for c in cands if c[1] == c[1]]
    if not cands:
        return old
    best = min(cands, key=lambda c: c[0])
    if finite and best[0] * _F_SWITCH >= size:
        return old
    return best[1]


# (SciPy's formula is kept where its bound is at most this many eps of max(1, |log f|), the 4e-15 tolerance, or
# where no other formula's bound is below 1/_F_SWITCH of its: bounds within a small factor of each other say
# nothing of which value is closer, and a switch there moved values by a unit or two either way)
_F_KEEP = 18
_F_SWITCH = 8


def _f_head(a, z=None, sign=0):
    """a log a - log Gamma(a), by Stirling's series from 15: 1/2 log a - 1/2 log(2 pi) + a - mu(a); with z, plus
    sign a log z, where for a >= 15 a + sign a log z is a log(e z) or a log(e/z), one log of a product, so that a
    huge a's two large terms round once"""
    import _special
    if a < 15:
        h = a * _math.log(a) - _math.lgamma(a)
        return h if z is None else h + sign * a * _math.log(z)
    if z is None:
        return 0.5 * _math.log(a) - 0.5 * _math.log(2 * _math.pi) + a - _special._stirling_mu(a)
    rest = 0.5 * _math.log(a) - 0.5 * _math.log(2 * _math.pi) - _special._stirling_mu(a)
    ez = _math.e * z if sign > 0 else _math.e / z
    big = a * _math.log(ez) if _TINY <= ez < _INF else a + sign * a * _math.log(z)
    return big + rest


def _lgamma_shift(a, b):
    """D = log Gamma(a + b) - log Gamma(b) - a log b for b >= 15 and b >= 100 a, by Stirling's series with its large
    terms cancelled analytically: D = (a - 1/2) log1p(t) + a g(t) - (mu(b) - mu(a + b)), t = a/b, g(t) = (log1p(t) -
    t)/t, so that no term of a's size cancels"""
    import _special
    mu = _special._stirling_mu
    if max(a, 1.0) / b < 1e-3:
        # (b far above a and 1: D's asymptotic series, sum_k (-1)^(k+1) (B_(k+1)(a) - B_(k+1)) / (k (k + 1) b^k)
        # (Bernoulli polynomials; DLMF 5.11.13 and 24.2.3), its terms to k = 5 each with the factor a (a - 1),
        # so that D is 0 exactly at a = 1, where log Gamma(b + 1) - log Gamma(b) = log b)
        # (in ratios that stay small: t = a/b, v = (a - 1)/b, w = (2a - 1)/b, so no coefficient overflows)
        t, v, w = a / b, (a - 1) / b, (2 * a - 1) / b
        q, q2 = t * v - 1 / (3 * b * b), t * v - 1 / (2 * b * b)
        return a * v * (0.5 - w / 12 + t * v / 12 - w * q / 40 + t * v * q2 / 30)
    t = a / b
    g = _special._log1pmx(t) / t if t > 1e-4 else t * (-1 / 2 + t * (1 / 3 + t * (-1 / 4 + t * (1 / 5 - t / 6))))
    dmu = mu(b) - mu(a + b) if b < 1e10 else t / (12 * (a + b))
    return (a - 0.5) * _math.log1p(t) + a * g - dmu


def _f_logpdf_dm(z, a, b, q, u):
    """(log f, the sum of its terms' sizes and its arguments' propagated roundings, in units of 2^60 eps (_bound)) by
    DiDonato and Morris's form, log(ab/(a+b))/2 - log(2 pi)/2 + a (log1p(e1) - e1) + b (log1p(e2) - e2) - (mu(a)
    + mu(b) - mu(a + b)) - log z, e1 = (z - 1)/(u + 1), e2 = -q e1, for a, b >= 2 and q = n/m, u = q z normal doubles"""
    import _special
    e1 = (z - 1) / (u + 1)
    e2 = -q * e1
    if not (e1 > -1 and e2 > -1):
        return _NAN, _INF
    s = a + b
    # (e1, e2 a few roundings each, log1pmx's slope -e/(1 + e): a e1^2/(1 + e1) and b e2^2/(1 + e2) more, large where w
    # is far below or above the mean, where 1 + e1 = w/x0 is formed by cancellation)
    if 1 + e1 < 64 * _EPS * abs(e1) or 1 + e2 < 64 * _EPS * abs(e2):
        # (1 + e1 or 1 + e2 formed by a cancellation that leaves none of its digits, beyond the first-order bound
        # below: not a candidate, its value finite but meaningless, e.g. F(7.6e303, 6.8e306) at z = 3.8e100, -1.24e308
        # for a log density below -1.8e308)
        return _NAN, _INF
    prop = 4 * (a * _BS * e1 * e1 / (1 + e1) + b * _BS * e2 * e2 / (1 + e2))
    terms = (0.5 * _math.log(a / s * b), -0.5 * _math.log(2 * _math.pi), a * _special._log1pmx(e1),
             b * _special._log1pmx(e2), -(_stirling_mu_ext(a) + _stirling_mu_ext(b) - _stirling_mu_ext(s)),
             -_math.log(z))
    return (terms[0] + terms[1] + terms[2] + terms[3] + terms[4] + terms[5]), _bound(*terms) + prop


def _stirling_mu_ext(x):
    """log Gamma(x) - ((x - 1/2) log x - x + log(2 pi)/2) for x >= 2: Stirling's series (_stirling_mu) from 15, below
    by mu(y) = mu(y + 1) + g(y), g(y) = (y + 1/2) log1p(1/y) - 1 = sum_{j >= 2} (-1)^j (j - 1)/(2 j (j + 1)) y^-j, the
    series summed (t = 1/y <= 1/2), so that no term of the size of log Gamma cancels"""
    import _special
    if x >= 15:
        return _special._stirling_mu(x)
    k = int(_math.ceil(15 - x))
    total = _special._stirling_mu(x + k)
    for i in range(k):
        t = 1 / (x + i)
        tj, g = t * t, 0.0
        for j in range(2, 200):
            term = (j - 1) / (2 * j * (j + 1)) * tj
            g += term if j % 2 == 0 else -term
            if term < 1e-18 * g:
                break
            tj *= t
        total += g
    return total


def _f_logpdf_tiny(z, n, m, bound=False):
    """the F density's log at 0 < z < inf for n or m below 1e-200, where n/2 or m/2 may round (5e-324/2 is 0) and
    -log B(n/2, m/2), near log(2/s), cancels against log z: log f =
    a log w - b log1p(u) - log B(a, b) - log z, a, b = n/2, m/2, u = n z/m, w = u/(1 + u), with log B from n and
    m themselves: B(a, b) = 1/s + O(1) for the smaller half s, log 2 - log of the smaller dof (the O(1) is psi
    and Euler's constant, below the doubles' resolution of 1/s where the other dof is at least 1e-150), and
    for both below 1e-150, B(a, b) = 1/a + 1/b, log 2 + log(n + m) - log n - log m (s below 1e-200: the O(1),
    at most 711 + Euler's constant, is below 1e-190 of 1/s, and 1/(other half) within 1e-50 of it or in the second
    form), with log X = -log B - log z as one log of a ratio (_log_ratio).  The small half's terms are below the
    rounding of |log B| > 460, so its rounding doesn't matter.  With bound, (log f, its rounding bound, _bound)"""
    a, b = n / 2, m / 2
    lu = None
    # (u by an order whose intermediate is a normal double, so that u keeps its digits; else from the logs)
    for p, f in ((n * z, lambda p: p / m), (z / m, lambda p: n * p), (n / m, lambda p: p * z)):
        if _TINY <= p < _INF:
            u = f(p)
            if _TINY <= u < _INF:
                lu = _math.log(u)
                break
    exact_u = lu is not None
    if lu is None:
        lu = _math.log(n) - _math.log(m) + _math.log(z)
        u = _math.exp(lu) if lu < 709 else _INF
    # (-log B(a, b) - log z = log X, X = s/(2 z) or n m/(2 (n + m) z), as one log of its mantissas' product plus its
    # power of 2, so that the large logs of the tiny dof and z don't cancel in rounding (z = 1e-300))
    if max(n, m) >= 1e-150:
        hi, lo = _log_ratio((min(n, m),), (z,), -1)
    else:
        hi, lo = _log_ratio((n, m), (n + m, z), -1)
    # (a log w - b log1p(u), w = u/(1 + u), by terms each rounded once and summed exactly with log X's two parts:
    # for u > 1, a log w - b log1p(u), log w = -log1p(1/u); else a log u - a log1p(u) - b log1p(u), with
    # b log1p(u) = b u, from logs, where u underflows: n z/2, up to a few units for n near 2^-1021 and z near the
    # doubles' top)
    if u > 1:
        r = 1 / u if u < _INF else _math.exp(-lu)
        lw = -_math.log1p(r)
        aw = a * lw
        if r < 1e-300 and _TINY <= m / z < _INF:
            # (a log w = -a/u = -(a/n)(m/z), its parts doubles, not a times a subnormal 1/u or exp(-log u), whose
            # error is log u's times 709: F(1e308, 1e-250) at z = 2e-250, 175 ulps)
            aw = -(a / n) * (m / z)
        t = (hi, lo, aw, -b * (_math.log1p(u) if u < _INF else lu - lw))
        return (_fsum(t), _bound(hi + lo, *t[2:])) if bound else _fsum(t)
    l1 = _math.log1p(u)
    big = b * l1 if u >= 1e-300 or b == 0 else _math.exp(_math.log(b) + lu)
    if exact_u and m <= n and n >= 1e-150:
        # (m the tiny dof: X = m/(2 z) = a/u, so log f = log a + (a - 1) log u - (a + b) log1p(u), where log X and
        # a log u cancel to the value's size: F(2, 3e-308) at z = 5e-324 is -u to its last bit, not 1e-15 off; taken
        # where its large terms are smaller than log X's and a log u's: at a tiny a, log a and log u cancel instead)
        la = _math.log(a)
        if abs(la) + abs((a - 1) * lu) < abs(hi + lo) + abs(a * lu):
            t = (la, (a - 1) * lu, -a * l1, -big)
            return (_fsum(t), _bound(*t)) if bound else _fsum(t)
    t = (hi, lo, a * lu, -a * l1, -big)
    return (_fsum(t), _bound(hi + lo, *t[2:])) if bound else _fsum(t)


def _log_ratio(num, den, e):
    """log(prod num / prod den * 2^e), positive finite doubles, as hi + lo: the mantissas' ratio (near 1, one
    rounding a factor) and the exponents' sum k, with log 2 in two parts, hi = k log 2's first part (exact) and lo
    the rest, so a caller adds its small terms to lo before the one rounding of hi + lo"""
    r, k = 1.0, e
    for v in num:
        mv, ev = _math.frexp(v)
        r, k = r * mv, k + ev
    for v in den:
        mv, ev = _math.frexp(v)
        r, k = r / mv, k - ev
    return k * 0.6931471803691238, k * 1.9082149292705877e-10 + _math.log(r)


_TINY = 2.2250738585072014e-308
_HALF_EXACT = 4.450147717014403e-308
_DOF_TINY = 1e-200


def _special_betaln(a, b):
    import _special
    return _special._betaln_pos(a, b)


class f_gen(rv_continuous):
    """the F distribution: cdf I_w(dfn/2, dfd/2), w = dfn x/(dfn x + dfd), and
    sf I_(1-w)(dfd/2, dfn/2) with 1 - w = dfd/(dfn x + dfd) formed directly"""
    name = "f"
    shapes = ("dfn", "dfd")
    _pdf_at_ends = True

    def _support(self, dfn, dfd):
        return 0.0, _INF

    def _logpdf(self, z, dfn, dfd):
        # (at the support's ends, 0 and inf, SciPy's formula, n/2 log(n/m) + (n/2 - 1) log z - (n + m)/2
        # log1p(n z/m) - log B(n/2, m/2), whose values there are SciPy's; inside, _f_logpdf)
        n, m = np.broadcast_arrays(*[np.asarray(v, dtype=float) for v in (dfn, dfd)])
        z = np.broadcast_to(np.asarray(z, dtype=float), n.shape)
        with np.errstate(divide="ignore", invalid="ignore", over="ignore"):
            out = _sc.xlogy(n / 2, n / m) + _sc.xlogy(n / 2 - 1, z) - (n + m) / 2 * np.log1p(n * z / m) - _sc.betaln(n / 2, m / 2)
        out = np.array(out, dtype=float)
        inner = (z > 0) & (z < _INF) & (n > 0) & (n < _INF) & (m > 0) & (m < _INF)
        if np.any(inner):
            out[inner] = [_f_logpdf(zi, ni, mi, oi) for zi, ni, mi, oi in
                          zip(z[inner].tolist(), n[inner].tolist(), m[inner].tolist(), out[inner].tolist())]
        return out[()] if out.ndim == 0 else out

    def _pdf(self, z, dfn, dfd):
        return np.exp(self._logpdf(z, dfn, dfd))

    def _tails(self, z, dfn, dfd):
        # (cdf, sf) through whichever of w = dfn z/(dfn z + dfd) and 1 - w = dfd/(dfn z + dfd) is at most 1/2, so the
        # incomplete beta function's argument is never one that rounded near 1 (its complement would lose digits)
        d = dfn * z + dfd
        w = dfn * z / d
        c = dfd / d
        small = w <= 0.5
        cdf = np.where(small, _sc.betainc(dfn / 2, dfd / 2, np.where(small, w, 0.25)), _sc.betaincc(dfd / 2, dfn / 2, np.where(small, 0.25, c)))
        sf = np.where(small, _sc.betaincc(dfn / 2, dfd / 2, np.where(small, w, 0.25)), _sc.betainc(dfd / 2, dfn / 2, np.where(small, 0.25, c)))
        return cdf, sf

    def _cdf(self, z, dfn, dfd):
        return self._tails(z, dfn, dfd)[0]

    def _sf(self, z, dfn, dfd):
        return self._tails(z, dfn, dfd)[1]

    def _upper(self, c, w, lc, dfn, dfd):
        # (x = dfd (1 - c)/(dfn c) from c and w = 1 - c, through log c where c underflows)
        with np.errstate(divide="ignore", over="ignore"):
            return np.where(c >= 1e-300, dfd * w / (dfn * np.where(c > 0, c, 1.0)), np.exp(np.log(dfd / dfn) + np.log(w) - lc))

    def _ppf(self, q, dfn, dfd):
        # (q <= 1/2 by w with I_w(dfn/2, dfd/2) = q; above, by c = 1 - w with I_c(dfd/2, dfn/2) = 1 - q; each with its
        # complement to its own precision, _ibeta_root)
        out = np.empty(q.shape)
        lo = q <= 0.5
        if np.any(lo):
            w, c, lw = _ibeta_root(dfn[lo] / 2, dfd[lo] / 2, q[lo])
            out[lo] = dfd[lo] * w / (dfn[lo] * c)
        hi = ~lo
        if np.any(hi):
            c, w, lc = _ibeta_root(dfd[hi] / 2, dfn[hi] / 2, 1 - q[hi])
            out[hi] = self._upper(c, w, lc, dfn[hi], dfd[hi])
        return out

    def _isf(self, q, dfn, dfd):
        # (the upper tail q: c = 1 - w with I_c(dfd/2, dfn/2) = q directly)
        c, w, lc = _ibeta_root(dfd / 2, dfn / 2, q)
        return self._upper(c, w, lc, dfn, dfd)

    def _stats(self, dfn, dfd):
        v1, v2 = dfn, dfd
        m = np.where(v2 > 2, v2 / np.where(v2 > 2, v2 - 2, 1.0), _INF)
        v = np.where(v2 > 4, 2 * v2 * v2 * (v1 + v2 - 2) / (v1 * (v2 - 2) ** 2 * np.where(v2 > 4, v2 - 4, 1.0)), _INF)
        s = np.where(v2 > 6, (2 * v1 + v2 - 2) * np.sqrt(8 * np.where(v2 > 4, v2 - 4, 1.0)) / (np.where(v2 > 6, v2 - 6, 1.0) * np.sqrt(v1 * (v1 + v2 - 2))), _NAN)
        k = np.where(v2 > 8, 12 * (v1 * (5 * v2 - 22) * (v1 + v2 - 2) + (v2 - 4) * (v2 - 2) ** 2)
                     / (v1 * np.where(v2 > 8, v2 - 6, 1.0) * np.where(v2 > 8, v2 - 8, 1.0) * (v1 + v2 - 2)), _NAN)
        return m, v, s, k

    _rvs = _no_sampler("f", "f")


f = f_gen()


# ------------------------------------------------------------------ chi-squared

class chi2_gen(rv_continuous):
    """the chi-squared distribution: P(df/2, x/2) and Q(df/2, x/2), the
    quantile by their inverses"""
    name = "chi2"
    shapes = ("df",)
    _pdf_at_ends = True

    def _support(self, df):
        return 0.0, _INF

    def _logpdf(self, z, df):
        return _sc.xlogy(df / 2 - 1, z) - z / 2 - _sc.gammaln(df / 2) - (_math.log(2) * df / 2)

    def _pdf(self, z, df):
        return np.exp(self._logpdf(z, df))

    def _cdf(self, z, df):
        return _sc.gammainc(df / 2, z / 2)

    def _sf(self, z, df):
        return _sc.gammaincc(df / 2, z / 2)

    def _ppf(self, q, df):
        return 2 * _sc.gammaincinv(df / 2, q)

    def _isf(self, q, df):
        return 2 * _sc.gammainccinv(df / 2, q)

    def _stats(self, df):
        return df, 2 * df, 2 * np.sqrt(2.0 / df), 12.0 / df

    _rvs = _no_sampler("chi2", "chisquare")


chi2 = chi2_gen()


# ------------------------------------------------------------------ Cauchy

class cauchy_gen(rv_continuous):
    """the Cauchy distribution: 1/2 + atan(x)/pi, each tail as atan(1/|x|)/pi
    where it is the smaller (no 1 - ... for large |x|)"""
    name = "cauchy"

    def _pdf(self, z):
        # (SciPy's 1/pi/(1 + z^2), which keeps pdf(1e154) = 3.183098861837906e-309, a subnormal, where
        # 1/(pi (1 + z^2)) overflowed; and (1/pi)/|z|/|z| where z^2 itself overflows, pdf(1e155) about 3.18e-311)
        az = np.abs(z)
        with np.errstate(over="ignore"):
            z2 = z * z
            return np.where(z2 < _INF, 1.0 / np.pi / (1.0 + z2), (1.0 / np.pi) / az / az)

    def _logpdf(self, z):
        # (-log(pi (1 + z^2)), through log|z| where z^2 overflows)
        az = np.abs(z)
        with np.errstate(over="ignore", divide="ignore"):
            return np.where(az < 1e150, -np.log(np.pi) - np.log1p(z * z), -np.log(np.pi) - 2 * np.log(az))

    def _cdf(self, z):
        return np.arctan2(1., -z) / np.pi

    def _sf(self, z):
        return self._cdf(-z)

    def _ppf(self, q):
        # (SciPy's tan(pi (q - 1/2)); for q < 1/4, -1/tan(pi q), whose argument is exact)
        return np.where(q < 0.25, -1.0 / np.tan(np.pi * q), np.where(q > 0.75, 1.0 / np.tan(np.pi * (1 - q)), np.tan(np.pi * (q - 0.5))))

    def _isf(self, q):
        return -self._ppf(q)

    def _stats(self):
        return _NAN, _NAN, _NAN, _NAN

    _rvs = _no_sampler("cauchy", "standard_cauchy")


cauchy = cauchy_gen()


# ------------------------------------------------------------------ Levy

class levy_gen(rv_continuous):
    """the Levy distribution: cdf erfc(1/sqrt(2x)), sf erf(1/sqrt(2x)) (by
    erfc's complement only where that is the larger), the quantile
    1/(2 erfcinv(q)^2)"""
    name = "levy"

    def _support(self):
        return 0.0, _INF

    def _pdf(self, z):
        return 1 / np.sqrt(2 * np.pi * z) / z * np.exp(-1 / (2 * z))

    def _cdf(self, z):
        return _sc.erfc(np.sqrt(0.5 / z))

    def _sf(self, z):
        return _sc.erf(np.sqrt(0.5 / z))

    def _ppf(self, q):
        val = _sc.erfcinv(q)
        return 1.0 / (2 * val * val)

    def _isf(self, q):
        val = _sc.erfinv(q)
        return 1.0 / (2 * val * val)

    def _stats(self):
        return _INF, _INF, _NAN, _NAN



levy = levy_gen()


# ------------------------------------------------------------------ binomial

class rv_discrete(_Dist):
    """A discrete distribution on the integers, as SciPy's rv_discrete: loc
    shifts it; there is no scale"""
    discrete = True

    def _prep(self, k, args, kwds, shift=True):
        args, loc, _ = self._parse(args, kwds, scale_ok=False)
        shape, arrs = _flat(k, loc, *args)
        k, loc = arrs[:2]
        shp = arrs[2:]
        ok = self._argcheck(*shp) & (loc == loc) & np.ones(k.shape, dtype=bool)
        a, b = self._support(*shp)
        return shape, (k - loc if shift else k), loc, shp, ok, a + np.zeros(k.shape), b + np.zeros(k.shape)

    def pmf(self, k, *args, **kwds):
        shape, k, loc, shp, ok, a, b = self._prep(k, args, kwds)
        out = np.where(ok & (k == k), 0.0, _NAN)
        mid = ok & (k >= a) & (k <= b) & (k == np.floor(k))
        if np.any(mid):
            out[mid] = self._pmf(k[mid], *[s[mid] for s in shp])
        return _done(out, shape)

    def logpmf(self, k, *args, **kwds):
        shape, k, loc, shp, ok, a, b = self._prep(k, args, kwds)
        out = np.where(ok & (k == k), -_INF, _NAN)
        mid = ok & (k >= a) & (k <= b) & (k == np.floor(k))
        if np.any(mid):
            out[mid] = self._logpmf(k[mid], *[s[mid] for s in shp])
        return _done(out, shape)

    def cdf(self, k, *args, **kwds):
        shape, k, loc, shp, ok, a, b = self._prep(k, args, kwds)
        k = np.floor(k)
        out = np.full(k.shape, _NAN)
        out[ok & (k < a)] = 0.0
        out[ok & (k >= b)] = 1.0
        mid = ok & (k >= a) & (k < b)
        if np.any(mid):
            out[mid] = self._cdf(k[mid], *[s[mid] for s in shp])
        return _done(out, shape)

    def sf(self, k, *args, **kwds):
        shape, k, loc, shp, ok, a, b = self._prep(k, args, kwds)
        k = np.floor(k)
        out = np.full(k.shape, _NAN)
        out[ok & (k < a)] = 1.0
        out[ok & (k >= b)] = 0.0
        mid = ok & (k >= a) & (k < b)
        if np.any(mid):
            out[mid] = self._sf(k[mid], *[s[mid] for s in shp])
        return _done(out, shape)

    def logcdf(self, k, *args, **kwds):
        # (SciPy's: log(cdf), and 0 at k >= the support's end even where the parameters are invalid)
        shape, kk, loc, shp, ok, a, b = self._prep(k, args, kwds)
        with np.errstate(divide="ignore"):
            out = np.log(np.asarray(self.cdf(k, *args, **kwds), dtype=float)).reshape(-1)
        out[np.floor(kk) >= b] = 0.0
        return _done(out, shape)

    def logsf(self, k, *args, **kwds):
        # (SciPy's: log(sf), and 0 below the support's start even where the parameters are invalid)
        shape, kk, loc, shp, ok, a, b = self._prep(k, args, kwds)
        with np.errstate(divide="ignore"):
            out = np.log(np.asarray(self.sf(k, *args, **kwds), dtype=float)).reshape(-1)
        out[ok & (np.floor(kk) < a)] = 0.0
        return _done(out, shape)

    def ppf(self, q, *args, **kwds):
        return self._quantile(q, args, kwds, False)

    def isf(self, q, *args, **kwds):
        return self._quantile(q, args, kwds, True)

    def _quantile(self, q, args, kwds, upper):
        shape, q, loc, shp, ok, a, b = self._prep(q, args, kwds, shift=False)
        out = np.full(q.shape, _NAN)
        e0 = ok & (q == (1 if upper else 0))
        e1 = ok & (q == (0 if upper else 1))
        out[e0] = (a - 1)[e0]
        out[e1] = b[e1]
        mid = ok & (q > 0) & (q < 1)
        if np.any(mid):
            fn = self._isf if upper else self._ppf
            out[mid] = fn(q[mid], *[s[mid] for s in shp])
        return _done(out + loc, shape)

    def stats(self, *args, moments="mv", **kwds):
        args, loc, _ = self._parse(args, kwds, scale_ok=False)
        shape, arrs = _flat(loc, *args)
        loc = arrs[0]
        shp = arrs[1:]
        ok = self._argcheck(*shp) & np.ones(loc.shape, dtype=bool)
        m, v, s, k = self._stats(*shp)
        res = []
        for c in moments:
            r = {"m": np.asarray(m, dtype=float) + loc, "v": np.asarray(v, dtype=float) + 0 * loc,
                 "s": np.asarray(s, dtype=float) + 0 * loc, "k": np.asarray(k, dtype=float) + 0 * loc}.get(c)
            if r is None:
                continue
            res.append(_done(np.where(ok, r, _NAN), shape))
        return res[0] if len(res) == 1 else tuple(res)

    def rvs(self, *args, size=None, random_state=None, **kwds):
        args, loc, _ = self._parse(args, kwds, scale_ok=False)
        shape, fargs = _rvs_shape(self, args, loc, 1, size, False)
        rs = _random_state(random_state)
        z = self._rvs(rs, shape, *[np.broadcast_to(np.asarray(a), shape) for a in args])
        values = np.asarray(np.asarray(z) + np.asarray(loc), dtype=np.int64).reshape(shape)
        return int(values[()]) if not shape else values


# (the exact sum's work, in bit operations, run at once below _BINOM_EXACT_EASY (about 10 ms) and refused above
# _BINOM_EXACT_WORK (about 3 s, measured: 6.6e9 at n = 20000, p = 0.3 took 1.4 s, 1e10 at n = 99999, p = 1/2 1.2 s); a true tie, where the
# bounds never separate, is the only case that needs it above the first)
_BINOM_EXACT_EASY = 2 ** 26
_BINOM_EXACT_WORK = 2 ** 34


def _binom_lower(k, n, a, c, B):
    """A lower bound L = m 2^x on S = sum over j <= k of C(n, j) a^j c^(n - j), k < n: Horner's rule from j = k
    down, every product, quotient and sum floored to B bits, all quantities positive (no cancellation). Each term
    of S passes through at most 13 n + 128 floors counted with their multiplicity (C(n, k)'s k quotients, the
    comb, cpow and acc chains' 3 per step, A's floor j times and c's n - j times, and c^(n - k) by squaring,
    whose floors are used at most 2 (n - k) times over), each a factor at least 1 - 2^(1 - B)."""

    def fl(m, x):
        # (normalized to exactly B bits: shifted left exactly, or floored)
        b = m.bit_length() - B
        return (m >> b, x + b) if b > 0 else (m << -b, x + b)

    def mul(u, v):
        return fl(u[0] * v[0], u[1] + v[1])

    def add(u, v):
        # (the smaller-exponent operand floored onto the larger's exponent: below 2^(1 - B) of the larger, which
        # has B bits; then the sum floored)
        if u[1] < v[1]:
            u, v = v, u
        return fl(u[0] + (v[0] >> (u[1] - v[1])), u[1])

    def pw(u, t):
        r = fl(1, 0)
        while t:
            if t & 1:
                r = mul(r, u)
            t >>= 1
            if t:
                u = mul(u, u)
        return r

    sh = B + n.bit_length() + 2
    A, Cc = fl(a, 0), fl(c, 0)
    comb = fl(1, 0)
    for i in range(k):
        comb = fl((comb[0] << sh) * (n - i) // (i + 1), comb[1] - sh)
    acc, cpow = None, fl(1, 0)
    for j in range(k, -1, -1):
        t = mul(comb, cpow)
        acc = t if acc is None else add(mul(acc, A), t)
        cpow = mul(cpow, Cc)
        if j:
            comb = fl((comb[0] << sh) * j // (n - j + 1), comb[1] - sh)
    return mul(acc, pw(Cc, n - k))


def _binom_cdf_cmp(k, n, p, q, upper=False):
    """The sign of (exact cdf(k) - q), or of (exact sf(k) - q) (upper), for the binomial of n trials of
    probability p, p and q the doubles they are (exact binary fractions p = a / 2^e, r = u / 2^s). cdf(k) 2^(en)
    is S = sum over j <= k of C(n, j) a^j (2^e - a)^(n - j), compared with r 2^(en): first through rigorous
    bounds on S at 128 bits, then 4x the bits while they straddle, then exactly (a tie: S equal to it). The
    smaller tail is summed: cdf(k; n, p) = 1 - cdf(n - k - 1; n, 1 - p)."""
    a, d = float(p).as_integer_ratio()
    e = d.bit_length() - 1
    u, qd = float(q).as_integer_ratio()
    s = qd.bit_length() - 1
    if upper:
        # (sf(k) <= q is cdf(k) >= 1 - q: compare with r = 1 - q, sign reversed)
        u, sign = qd - u, -1
    else:
        sign = 1
    c = d - a
    if k < 0:
        return sign * (0 > u) - sign * (0 < u)
    if k >= n:
        return sign * ((qd > u) - (qd < u))
    if 2 * a == d and 2 * k + 1 == n:
        # (p = 1/2, n odd: cdf(k) + cdf(n - 1 - k) = 1, so cdf((n - 1)/2) is exactly 1/2, the tie median and
        # interval meet at any n; no sum)
        return sign * ((qd > 2 * u) - (qd < 2 * u))
    if k > n // 2:
        # (cdf(k) vs r is, through the other tail, cdf(n - k - 1; 1 - p) vs 1 - r, the sign reversed)
        k, a, c, u, sign = n - k - 1, c, a, qd - u, -sign
    en = e * n
    # (the exact sum's work, in bit operations: k + 1 Horner steps on numbers of up to n (e + 1) bits)
    work = (k + 1) * n * (e + 1)
    if work <= _BINOM_EXACT_EASY:
        return sign * _binom_exact_cmp(k, n, a, c, u, s, en)
    M = 13 * n + 128
    B = 128
    while B <= 2048:
        # (S in [L, L (1 + M 2^(2 - B))]: (1 - 2^(1 - B))^-M <= 1 + M 2^(2 - B) while M 2^(1 - B) <= 1/2; the
        # target T = u 2^(en - s))
        if M <= 2 ** (B - 2):
            m, x = _binom_lower(k, n, a, c, B)
            if _cmp2(m, x, u, en - s) > 0:
                return sign
            if _cmp2(m * (2 ** (B - 2) + M), x - (B - 2), u, en - s) < 0:
                return -sign
        B *= 4
    # (a tie, or within 2^-2000 of one: the exact sum, refused past its measured budget, never guessed)
    if work > _BINOM_EXACT_WORK:
        raise NotImplementedError(
            "scipy.stats.binom: q = %r is within 2^-2000 of cdf(%d) for n = %d, p = %r; deciding it exactly takes "
            "about %d bit operations, above Sagebrush's %d" % (q, k, n, p, work, _BINOM_EXACT_WORK))
    return sign * _binom_exact_cmp(k, n, a, c, u, s, en)


def _binom_exact_cmp(k, n, a, c, u, s, en):
    """The sign of S - u 2^(en - s), S = sum over j <= k of C(n, j) a^j c^(n - j), exactly (Horner's rule)."""
    acc, cpow, comb = 0, 1, _math.comb(n, k)
    for j in range(k, -1, -1):
        acc = acc * a + comb * cpow
        cpow *= c
        if j:
            comb = comb * j // (n - j + 1)
    lhs, rhs = (acc * c ** (n - k)) << s, u << en
    return (lhs > rhs) - (lhs < rhs)


def _cmp2(m, x, u, y):
    """The sign of m 2^x - u 2^y, m and u nonnegative integers."""
    if m == 0 or u == 0:
        return (m > 0) - (u > 0)
    bm, bu = m.bit_length() + x, u.bit_length() + y
    if bm != bu:
        return 1 if bm > bu else -1
    z = min(x, y)
    l, r = m << (x - z), u << (y - z)
    return (l > r) - (l < r)


def _lanczos53(x):
    """Boost.Math lanczos13m53, exp(-g) scaled, with even and odd powers summed separately."""
    num = (56906521.913471565, 103794043.11634454, 86363131.2881386, 43338889.32467614,
           14605578.087685067, 3481712.154980646, 601859.6171681099, 75999.29304014542,
           6955.999602515376, 449.9445569063168, 19.519927882476175, 0.5098416655656676,
           0.006061842346248907)
    den = (0, 39916800, 120543840, 150917976, 105258076, 45995730, 13339535, 2637558, 357423,
           32670, 1925, 66, 1)
    x2 = x * x
    def poly(p):
        u, v = p[12], p[11]
        for j in range(10, 0, -2):
            u, v = u * x2 + p[j], v * x2 + p[j-1]
        return (u * x2 + p[0]) + v * x
    return poly(num) / poly(den)


def _binom_power(a, b, x, y, scale=1.0):
    """Boost.Math's ibeta_power_terms, scale * x**a * y**b / B(a,b), for the continued
    fraction and the zero-success mass. Combine opposing powers before exponentiating."""
    g = 5.52468004077673
    c = a + b
    ag, bg, cg = a + g, b + g, c + g
    u = (x*b - y*a - y*g) / ag
    v = (y*a - x*b - x*g) / bg
    r = _lanczos53(c) / (_lanczos53(a) * _lanczos53(b))
    r *= scale
    r *= _math.sqrt(bg / _math.e)
    r *= _math.sqrt(ag / cg)
    if min(abs(u), abs(v)) >= 0.2:
        # Outside the centre use the general incomplete beta for extreme powers.
        if max(abs(a * _math.log(x*cg/ag)), abs(b * _math.log(y*cg/bg))) >= -_math.log(np.finfo(float).tiny):
            return None
        return r * ((x*cg/ag)**a * (y*cg/bg)**b)
    if u * v > 0:
        r *= _math.exp(a * _math.log1p(u)) if abs(u) < 0.1 else (x*cg/ag)**a
        r *= _math.exp(b * _math.log1p(v)) if abs(v) < 0.1 else (y*cg/bg)**b
        return r
    if max(abs(u), abs(v)) < 0.5:
        ratio = b / a
        if (a < b and ratio*v < 0.1) or (a >= b and u/ratio > 0.1):
            z = _math.expm1(ratio * _math.log1p(v))
            return r * _math.exp(a * _math.log1p(u + z + z*u))
        z = _math.expm1(_math.log1p(u) / ratio)
        return r * _math.exp(b * _math.log1p(v + z + z*v))
    if abs(u) < abs(v):
        return r * _math.exp(a * _math.log1p(u) + b * _math.log(y*cg/bg))
    return r * _math.exp(b * _math.log1p(v) + a * _math.log(x*cg/ag))


def _binom_fraction(a, b, x, y):
    """Boost's ibeta_fraction2. The rounding of the prefactor and of the continued
    fraction both matter at a median."""
    r = _binom_power(a, b, x, y)
    if not r or not _math.isfinite(r):
        return None
    return r / _binom_denominator(a, b, x, y)


def _binom_denominator(a, b, x, y):
    c = a + b
    h = a * (a*y - b*x + 1) / (a + 1)
    C, D = h, 0.
    # The fraction terminates at m=b for integer b.
    for m in range(1, int(b) + 1):
        den = a + 2*m - 1
        an = ((a+m-1)*m/den) * ((c+m-1)/den) * (b-m) * x * x
        bn = m + m*(b-m)*x/den + (a+m)*(a*y - b*x + 1 + m*(2-x))/(den+2)
        D = 1 / (bn + an*D)
        C = bn + an/C
        delta = C*D
        h *= delta
        if abs(delta - 1) <= 2**-52:
            break
    return h


def _binom_denominators(a, b, x, y):
    """_binom_denominator of many arguments (arrays) at once, by the same operations"""
    out = np.empty(a.shape)
    at = np.arange(a.size)
    c = a + b
    e = a*y - b*x + 1
    h = a * e / (a + 1)
    C, D, w = h, np.zeros(a.shape), 2 - x
    m = 1
    while at.size:
        den = a + 2*m - 1
        an = ((a+m-1)*m/den) * ((c+m-1)/den) * (b-m) * x * x
        bn = m + m*(b-m)*x/den + (a+m)*(e + m*w)/(den+2)
        D = 1 / (bn + an*D)
        C = bn + an/C
        delta = C*D
        h = h * delta
        done = (np.abs(delta - 1) <= 2**-52) | (b <= m)
        if np.any(done):
            out[at[done]] = h[done]
            at, a, b, c, x, e, w, h, C, D = [v[~done] for v in (at, a, b, c, x, e, w, h, C, D)]
        m += 1
    return out


def _binom_bound(j, n, p):
    """Chernoff's bound for the binomial tail that begins at j and leaves the mean out: its probability is at most
    exp(-_binom_bound(j, n, p)), j log(j/(n p)) + (n - j) log((n - j)/(n (1 - p))). 0 for an n so large that the
    rounding of the two terms matters, or a degenerate p."""
    if n > 1e12 or n * p == 0 or p == 1:
        return 0.
    return ((j * _math.log(j / (n*p)) if j > 0 else 0.)
            + ((n - j) * _math.log((n - j) / (n * (1 - p))) if j < n else 0.))


def _binom_tail(k, n, p, upper, later=None):
    """Boost.Math's ibeta(k+1, n-k, p) or its complement, where its rounding decides a tie.
    Return None to use the general incomplete beta in the remaining regimes. With a list later,
    a tail by the continued fraction is left to _binom_denominators: its prefactor and arguments
    are appended to the list, and the list returned."""
    if p == 0 or p == 1:
        return p if upper else 1 - p
    a, b, x, y = k + 1, n - k, p, 1 - p
    invert = not upper
    if a == 1:
        a, b, x, y, invert = b, a, y, x, not invert
    if b == 1:
        if a == 1:
            return y if invert else x
        if y < 0.5:
            z = a * _math.log1p(-y)
            return -_math.expm1(z) if invert else _math.exp(z)
        return 1 - x**a if invert else x**a
    if (a - (a+b)*x if a < b else (a+b)*y - b) < 0:
        a, b, x, y, invert = b, a, y, x, not invert
    if b < 40 and a >= np.iinfo(np.int32).max:
        # Beyond the integer-indexed binomial sum, start with I_x(a, 1)
        # and step b up (DLMF 8.17.21). Keep y itself even when 1-y
        # rounds to 1: raising the rounded x to n magnifies its error.
        if y >= 1:
            return None
        r = _binom_power(1., a, y, x)
        if r is None or not _math.isfinite(r) or r <= np.finfo(float).tiny:
            return None
        step = term = 1.
        for j in range(1, int(b) - 1):
            term *= (a + j) * y / (j + 1)
            step += term
        tail = _math.exp(a * _math.log1p(-y)) + r * step
    elif b < 40 and y != 1:
        # Boost's binomial_ccdf finite sum, starting at n. If that term underflows, use
        # the general incomplete beta, which can still resolve the tail.
        tail = term = x**n
        if term <= np.finfo(float).tiny:
            return None
        for j in range(int(n) - 1, int(a) - 1, -1):
            term *= ((j+1)*y) / ((n-j)*x)
            tail += term
    elif b >= 40 and n + 1 != n:
        if later is not None:
            r = _binom_power(a, b, x, y)
            if not r or not _math.isfinite(r):
                return None
            later.append((r, a, b, x, y, invert))
            return later
        tail = _binom_fraction(a, b, x, y)
        if tail is None:
            return None
    else:
        return None
    return 1 - tail if invert else tail


class binom_gen(rv_discrete):
    """the binomial distribution: its pmf through log C(n, k) =
    -log(n + 1) - betaln(n - k + 1, k + 1), its cdf and sf by the incomplete
    beta function, P(X <= k) = I_(1-p)(n - k, k + 1) and P(X > k) =
    I_p(k + 1, n - k), each computed directly (betaincc and betainc of p);
    the quantiles by integer search with Boost's rounded probabilities at
    ties (Boost.Math binomial.hpp and beta.hpp, see NOTICE.md)"""
    name = "binom"
    shapes = ("n", "p")

    def _argcheck(self, n, p):
        return (n >= 0) & (n == np.floor(n)) & (p >= 0) & (p <= 1)

    def _support(self, n, p):
        return 0.0, n

    def _logpmf(self, k, n, p):
        # (log C(n, k) exactly 0 at k = 0 and k = n, so a pmf of 1 there, p = 0 or 1, is exactly 1)
        logc = np.where((k == 0) | (k == n), 0.0, -np.log1p(n) - _sc.betaln(n - k + 1, k + 1))
        return logc + _sc.xlogy(k, p) + _sc.xlog1py(n - k, -p)

    def _pmf(self, k, n, p):
        return np.exp(self._logpmf(k, n, p))

    def _tail(self, k, n, p, upper):
        # Each distinct (k, n, p) once. A tail that Chernoff's bound shows to round to 0, or its
        # complement to 1, needs no computing; the continued fractions and the general
        # incomplete betas are computed together.
        args = list(zip(*[np.broadcast_to(v, k.shape).ravel().tolist() for v in (k, n, p)]))
        vals, later, fractions, general = {}, [], [], []
        for t in args:
            if t in vals:
                continue
            ki, ni, pi = map(float, t)
            above = ki + 1 > ni*pi
            if _binom_bound(ki + 1 if above else ki, ni, pi) > (800 if above == upper else 45):
                vals[t] = 0. if above == upper else 1.
                continue
            v = vals[t] = _binom_tail(ki, ni, pi, upper, later)
            if v is later:
                fractions.append(t)
            elif v is None:
                general.append(t)
        if fractions:
            r, a, b, x, y, invert = [np.array(v) for v in zip(*later)]
            tail = r / (_binom_denominators(a, b, x, y) if len(later) > 4 else
                        np.array([_binom_denominator(*v[1:5]) for v in later]))
            vals.update(zip(fractions, np.where(invert, 1 - tail, tail).tolist()))
        if general:
            ki, ni, pi = [np.array(v, dtype=float) for v in zip(*general)]
            vals.update(zip(general, (_sc.betainc if upper else _sc.betaincc)(ki + 1, ni - ki, pi).tolist()))
        return np.array([vals[t] for t in args], dtype=float).reshape(k.shape)

    def _cdf(self, k, n, p):
        return self._tail(k, n, p, False)

    def _sf(self, k, n, p):
        return self._tail(k, n, p, True)

    def _search(self, q, n, p, upper):
        out = np.empty(q.shape)
        seen = {}
        for i in range(q.size):
            qi, ni, pi = float(q.flat[i]), float(n.flat[i]), float(p.flat[i])
            prob = 1 - qi if upper else qi
            if prob == 1 or pi == 1:
                out.flat[i] = ni
                continue
            zero = (1 - pi)**ni
            # Boost checks both the direct power and pdf(0), via the beta derivative.
            if ni + 1 != ni and abs(prob - zero) <= 1e-9 * prob and pi*(1-pi) > np.finfo(float).tiny:
                mass = _binom_power(1., ni + 1, pi, 1 - pi, 1 / (pi*(1-pi)))
                if mass is not None:
                    zero = max(zero, mass / (ni + 1))
            if prob <= zero:
                out.flat[i] = 0
                continue
            # Boost's Cornish-Fisher guess and integer_round_up. Bisect on integers as in
            # SciPy's _drv2_ppfsingle, testing the supplied tail directly, including equality.
            z = float(_sc.ndtri(qi))
            if upper:
                z = -z
            start = ni*pi + z*_math.sqrt(ni*pi*(1-pi)) + (1-2*pi)*(z*z-1)/6
            lo, hi = -1, int(ni)
            tie = None
            k = min(max(_math.ceil(start), 0), hi - 1)
            while hi - lo > 1:
                # Far from the quantile Chernoff's bound decides the comparison.
                above = k + 1 > ni*pi
                far = 2 * _math.exp(-_binom_bound(k + 1 if above else k, ni, pi))
                if (far < qi) if above == upper else (far + 1e-9 < 1 - qi):
                    if above:
                        hi = k
                    else:
                        lo = k
                    k = (lo + hi) // 2
                    continue
                t, general = seen.get((k, ni, pi), (None, None))
                if t is None:
                    t = _binom_tail(float(k), ni, pi, upper)
                    general = t is None
                    if general:
                        fn = _sc.betainc if upper else _sc.betaincc
                        t = float(fn(k + 1, ni - k, pi))
                    seen[k, ni, pi] = t, general
                if general:
                    # A subnormal tail may have lost most of its significant bits.
                    if t == qi and t < np.finfo(float).tiny:
                        sign = _binom_cdf_cmp(k, int(ni), pi, qi, upper)
                    else:
                        sign = t - qi
                else:
                    sign = t - qi
                if sign == 0:
                    # SciPy selects the last k on a plateau of equal
                    # rounded probabilities near one. Keep bisecting
                    # above this tie, including for the survival function.
                    if qi <= 0.5:
                        hi = k
                        break
                    lo = tie = k
                elif (sign < 0) == upper:
                    hi = k
                else:
                    lo = k
                k = (lo + hi) // 2
            out.flat[i] = hi if tie is None else tie
        return out

    def _isf(self, q, n, p):
        return self._search(q, n, p, True)

    def _ppf(self, q, n, p):
        return self._search(q, n, p, False)

    def _stats(self, n, p):
        q = 1 - p
        mu = n * p
        var = n * p * q
        # (SciPy's form, whose inf and nan at a variance of 0 it keeps: 1/sqrt(npq) - 2p/sqrt(npq) and
        # 1/(npq) - 6/n)
        with np.errstate(divide="ignore", invalid="ignore"):
            sq = np.sqrt(var)
            g1 = 1.0 / sq - 2.0 * p / sq
            g2 = 1.0 / var - 6.0 / n
        return mu, var, g1, g2

    def _rvs(self, rs, shape, n, p):
        # (SciPy's: the random state's binomial, NumPy's draws)
        return rs.binomial(n, p, shape)

    def _support_raw(self, n, p):
        return np.zeros_like(n), n


binom = binom_gen()


# ------------------------------------------------------------------ two-sided Kolmogorov-Smirnov

class _KSTwo(rv_continuous):
    name = "kstwo"
    shapes = ("n",)

    def _argcheck(self, n):
        return np.isfinite(n) & (n >= 1) & (n == np.floor(n))

    def _support(self, n):
        return 0.5/n, 1.

    def _cdf(self, z, *args):
        return _py("_ks_dist")("cdf", z, *args)

    def _sf(self, z, *args):
        return _py("_ks_dist")("sf", z, *args)

    def _pdf(self, z, *args):
        return _py("_ks_dist")("pdf", z, *args)

    def _ppf(self, q, *args):
        return _py("_ks_dist")("ppf", q, *args)

    def _isf(self, q, *args):
        return _py("_ks_dist")("isf", q, *args)

    def _stats(self, *args):
        raise NotImplementedError("scipy.stats.%s.stats is not supported in Sagebrush" % self.name)


class _KSTwoBigN(_KSTwo):
    name = "kstwobign"
    shapes = ()

    def _argcheck(self):
        return True

    def _support(self):
        return 0., _INF


kstwo = _KSTwo()
kstwobign = _KSTwoBigN()


# ------------------------------------------------------------------ not in Sagebrush yet

class _NotYet:
    def __init__(self, name):
        self._name = name

    def __getattr__(self, attr):
        if attr.startswith("__"):
            raise AttributeError(attr)
        raise _unsupported("%s.%s" % (self._name, attr))

    def __call__(self, *args, **kwds):
        raise _unsupported(self._name)


levy_stable = _NotYet("levy_stable")
genextreme = _NotYet("genextreme")
genpareto = _NotYet("genpareto")


# ------------------------------------------------------------------ Gaussian kernel density estimation
# Adapted from SciPy 1.18.1, scipy/stats/_kde.py and _stats.pyx (see NOTICE.md).

def _kde_cov(dataset, weights):
    # np.cov(rowvar=True, bias=False, aweights=weights). Even uniform weights
    # take this path, including its rounding before bandwidth scaling.
    if np.any(weights < 0):
        raise ValueError("aweights cannot be negative")
    x = np.asarray(dataset, dtype=complex if np.iscomplexobj(dataset) else float)
    w = np.sum(weights)
    # np.cov copies the observations in memory order. When observations
    # occupy contiguous columns, average reduces the slow axis in order.
    if len(dataset) > 1 and abs(dataset.strides[0]) < abs(dataset.strides[1]):
        avg = np.sum(np.ascontiguousarray(x.T * weights[:, None]), axis=0) / w
    else:
        avg = np.sum(x * weights, axis=1) / w
    x = x - avg[:, None]
    fact = w - np.sum(weights * weights) / w
    if fact <= 0:
        fact = np.float64(0)
    from _nplinalg import mvn_dot
    y = x * weights
    if np.iscomplexobj(x):
        # x @ y.conj().T, with separate real and imaginary products.
        real = mvn_dot(x.real, y.real) + mvn_dot(x.imag, y.imag)
        imag = mvn_dot(x.imag, y.real) - mvn_dot(x.real, y.imag)
        return (real + 1j * imag) * (1.0 / fact)
    return mvn_dot(x, y) * (1.0 / fact)


def _kde_cholesky(cov):
    if not np.all(np.isfinite(cov)):
        raise ValueError("array must not contain infs or NaNs")
    if not np.iscomplexobj(cov):
        import _nplinalg
        return _nplinalg.mvn_cholesky(cov)
    # Hermitian factorization precedes the real cast of the scaled factor.
    cho = np.zeros_like(cov)
    for j in range(len(cov)):
        prev = cho[j, :j].conj()
        pivot = (cov[j, j] - np.dot(cho[j, :j], prev)).real
        if pivot <= 0:
            raise np.linalg.LinAlgError("Matrix is not positive definite")
        cho[j, j] = np.sqrt(pivot)
        if j + 1 < len(cov):
            column = cov[j+1:, j]
            if j:
                column = column - cho[j+1:, :j] @ prev
            cho[j+1:, j] = column * (1.0 / cho[j, j].real)
    return cho


def _kde_solve(cho, x):
    # Forward substitution on all columns together.
    if not np.all(np.isfinite(x)) or not np.all(np.isfinite(cho)):
        raise ValueError("array must not contain infs or NaNs")
    import _nplinalg
    y = np.array(x, dtype=float)
    n = len(cho)
    for i in range(n):
        if cho[i, i] == 0:
            raise np.linalg.LinAlgError("singular matrix: resolution failed at diagonal %d" % i)
    # TRTRS uses a vector solve for one RHS. For multiple RHS the
    # Haswell TRSM kernel solves blocks of four rows, then two and one,
    # multiplying by reciprocals. The distinction matters before centring
    # the whitened observations and points at large offsets.
    if y.shape[1] == 1:
        for i in range(n):
            if i:
                y[i] -= _nplinalg.mvn_dot(cho[i:i+1, :i], y[:i].T)[0]
            y[i] /= cho[i, i]
    else:
        start = 0
        while start < n:
            end = start + (4 if n - start >= 4 else 2 if n - start >= 2 else 1)
            if start:
                y[start:end] -= _nplinalg.mvn_dot(y[:start].T, cho[start:end, :start]).T
            for i in range(start, end):
                for j in range(start, i):
                    y[i] -= cho[i, j] * y[j]
                y[i] *= 1.0 / cho[i, i]
            start = end
    return y


class gaussian_kde:
    """Gaussian kernel density estimate. Each column of dataset is one observation."""

    def __init__(self, dataset, bw_method=None, weights=None):
        self.dataset = np.atleast_2d(np.asarray(dataset))
        if self.dataset.size <= 1:
            raise ValueError("`dataset` input should have multiple elements.")
        self.d, self.n = self.dataset.shape
        if weights is None:
            self._weights = np.ones(self.n) / self.n
        else:
            self._weights = np.atleast_1d(weights).astype(float)
            self._weights /= np.sum(self._weights)
            if self.weights.ndim != 1:
                raise ValueError("`weights` input should be one-dimensional.")
            if len(self.weights) != self.n:
                raise ValueError("`weights` input should be of length n")
        import _nplinalg
        w = self.weights[None, :]
        self._neff = 1 / _nplinalg.mvn_dot(w, w)[0, 0]
        if self.d > self.n:
            raise ValueError("Number of dimensions is greater than number of samples. "
                             "This results in a singular data covariance matrix, which "
                             "cannot be treated using the algorithms implemented in "
                             "`gaussian_kde`. Note that `gaussian_kde` interprets each "
                             "*column* of `dataset` to be a point; consider transposing "
                             "the input to `dataset`.")
        try:
            self.set_bandwidth(bw_method)
        except np.linalg.LinAlgError as e:
            raise np.linalg.LinAlgError(
                "The data appears to lie in a lower-dimensional subspace of the space in which "
                "it is expressed. This has resulted in a singular data covariance matrix, "
                "which cannot be treated using the algorithms implemented in `gaussian_kde`. "
                "Consider performing principal component analysis / dimensionality reduction "
                "and using `gaussian_kde` with the transformed data.") from e

    @property
    def weights(self):
        return self._weights

    @property
    def neff(self):
        return self._neff

    def scotts_factor(self):
        return np.power(self.neff, -1.0 / (self.d + 4))

    covariance_factor = scotts_factor

    def silverman_factor(self):
        return np.power(self.neff * (self.d + 2.0) / 4.0, -1.0 / (self.d + 4))

    def set_bandwidth(self, bw_method=None):
        """Recompute the kernel covariance, retaining the current rule for None."""
        if bw_method is None:
            pass
        elif bw_method == "scott":
            self.covariance_factor = self.scotts_factor
        elif bw_method == "silverman":
            self.covariance_factor = self.silverman_factor
        elif np.isscalar(bw_method) and not isinstance(bw_method, str):
            self._bw_method = "use constant"
            self.covariance_factor = lambda: bw_method
        elif callable(bw_method):
            self._bw_method = bw_method
            self.covariance_factor = lambda: self._bw_method(self)
        else:
            raise ValueError("`bw_method` should be 'scott', 'silverman', a scalar or a callable.")
        self._compute_covariance()

    def _compute_covariance(self):
        self.factor = self.covariance_factor()
        if not hasattr(self, "_data_cho_cov"):
            self._data_covariance = _kde_cov(self.dataset, self.weights)
            self._data_cho_cov = _kde_cholesky(self._data_covariance)
        self.covariance = self._data_covariance * self.factor**2
        self.cho_cov = (self._data_cho_cov * self.factor).astype(np.float64)
        self.log_det = 2 * np.log(np.diag(self.cho_cov * np.sqrt(2 * np.pi))).sum()

    @property
    def inv_cov(self):
        # SciPy recomputes this property even after an in-place dataset edit.
        from scipy import linalg
        self.factor = self.covariance_factor()
        self._data_covariance = _kde_cov(self.dataset, self.weights)
        return linalg.inv(self._data_covariance) / self.factor**2

    def _estimate(self, points, log):
        points = np.atleast_2d(np.asarray(points))
        d, m = points.shape
        if d != self.d:
            if d != 1 or m != self.d:
                raise ValueError(f"points have dimension {d}, dataset has dimension {self.d}")
            points = points.reshape(self.d, 1)
            m = 1
        dtype = np.common_type(self.covariance, points)
        if np.issubdtype(dtype, np.complexfloating):
            raise ValueError("Buffer dtype mismatch, expected 'long double' but got 'complex double'")
        data = _kde_solve(self.cho_cov, self.dataset)
        x = _kde_solve(self.cho_cov, points)
        # Accumulate one kernel at a time as in _stats.pyx. The workspace is
        # linear in the number of points even for a dense evaluation grid.
        if log:
            norm = -self.d / 2 * _math.log(2 * np.pi) - np.log(np.diag(self.cho_cov)).sum()
            with np.errstate(divide="ignore"):
                log_weights = np.log(self.weights)
        else:
            norm = (2 * np.pi)**(-self.d / 2)
            for v in np.diag(self.cho_cov):
                norm /= v
            result = np.zeros(m)
        for i in range(self.n):
            dist = (data[0, i] - x[0])**2
            for j in range(1, self.d):
                dist += (data[j, i] - x[j])**2
            if log:
                term = -0.5 * dist + norm + log_weights[i]
                if i == 0:
                    # _stats.pyx starts at -inf and its two-term logsumexp
                    # gives NaN when both arguments are -inf.
                    result = np.where(term == -np.inf, np.nan, term)
                else:
                    peak = np.maximum(result, term)
                    result = peak + np.log(np.exp(result - peak) + np.exp(term - peak))
            else:
                result += self.weights[i] * (np.exp(-0.5 * dist) * norm)
        return result

    def evaluate(self, points):
        return self._estimate(points, False)

    __call__ = evaluate

    def pdf(self, x):
        return self.evaluate(x)

    def logpdf(self, x):
        return self._estimate(x, True)

    def resample(self, size=None, seed=None):
        """Sample Gaussian displacements, then choose their centers by weight."""
        if size is None:
            size = int(self.neff)
        rng = _random_state(seed)
        if isinstance(size, bool):
            raise TypeError("an integer is required")
        if isinstance(size, (int, np.integer)):
            shape = (size,)
        elif hasattr(type(size), "__getitem__"):
            shape = tuple(size[:])
        else:
            raise TypeError(f"'{type(size).__name__}' object is unsliceable")
        # NumPy's multivariate_normal uses the right singular vectors
        # for RandomState and the left ones for Generator.
        import _nplinalg
        ut, s, vt = _nplinalg.mvn_svd(self.covariance)
        if isinstance(rng, np.random.RandomState):
            transform = np.sqrt(s)[:, None] * vt
        else:
            transform = np.ascontiguousarray(ut.T * np.sqrt(s)).T
        z = rng.standard_normal(shape + (self.d,)).reshape(-1, self.d)
        noise = z @ transform if len(z) == 1 else _nplinalg.mvn_dot(z, transform.T)
        indices = rng.choice(self.n, size=size, p=self.weights)
        return self.dataset[:, indices] + noise.reshape(shape + (self.d,)).T

    def _overlap(self, means, cov, weights):
        # The integral of a pair of kernels is their convolution evaluated
        # at the difference of their means. Factor the covariance sum once.
        from scipy import linalg
        cho = linalg.cholesky(self.covariance + cov).T
        norm = (2 * np.pi)**(self.d / 2) * np.prod(np.diag(cho))
        result = 0.0
        for i in range(means.shape[1]):
            y = _kde_solve(cho, self.dataset - means[:, i:i+1])
            result += weights[i] * np.dot(np.exp(-0.5 * np.sum(y*y, axis=0)), self.weights)
        return result / norm

    def integrate_gaussian(self, mean, cov):
        mean = np.atleast_1d(np.squeeze(mean))
        cov = np.atleast_2d(cov)
        if mean.shape != (self.d,):
            raise ValueError(f"mean does not have dimension {self.d}")
        if cov.shape != (self.d, self.d):
            raise ValueError(f"covariance does not have dimension {self.d}")
        return self._overlap(mean[:, None], cov, [1.0])

    def integrate_kde(self, other):
        if self.d != other.d:
            raise ValueError("KDEs are not the same dimensionality")
        small, large = (self, other) if self.n <= other.n else (other, self)
        return large._overlap(small.dataset, small.covariance, small.weights)

    def integrate_box_1d(self, low, high):
        if self.d != 1:
            raise ValueError("integrate_box_1d() only handles 1D pdfs")
        sd = np.sqrt(self.covariance[0, 0])
        a = _sc.ndtr(((low - self.dataset) / sd).ravel())
        b = _sc.ndtr(((high - self.dataset) / sd).ravel())
        return np.dot(self.weights, b - a)

    def integrate_box(self, low_bounds, high_bounds, maxpts=None, *, rng=None):
        from scipy._kde_box import _box
        low, high = low_bounds - self.dataset.T, high_bounds - self.dataset.T
        values = _box(self.covariance, low, high, maxpts, _random_state(rng))
        return np.sum(values * self.weights, axis=-1)

    def marginal(self, dimensions):
        dims = np.atleast_1d(dimensions)
        if not np.issubdtype(dims.dtype, np.integer):
            raise ValueError("Elements of `dimensions` must be integers - the indices "
                             "of the marginal variables being retained.")
        original = dims.copy()
        dims[dims < 0] += self.d
        if len(np.unique(dims)) != len(dims):
            raise ValueError("All elements of `dimensions` must be unique.")
        invalid = (dims < 0) | (dims >= self.d)
        if np.any(invalid):
            raise ValueError(f"Dimensions {original[invalid]} are invalid "
                             f"for a distribution in {self.d} dimensions.")
        return gaussian_kde(self.dataset[dims], bw_method=self.covariance_factor(), weights=self.weights)


# ------------------------------------------------------------------ the statistics functions

def _py(name):
    # (lib/_scipy_stats_py.py's function, imported at its first call: its own library chunk in the browser,
    # mod-scipy-stats-py, so the distributions' users don't fetch it)
    def f(*args, **kwds):
        import _scipy_stats_py
        return getattr(_scipy_stats_py, name)(*args, **kwds)
    f.__name__ = f.__qualname__ = name
    return f


skew = _py("skew")
kurtosis = _py("kurtosis")
pearsonr = _py("pearsonr")
spearmanr = _py("spearmanr")
linregress = _py("linregress")
rankdata = _py("rankdata")
ttest_ind = _py("ttest_ind")
levene = _py("levene")
bartlett = _py("bartlett")
fligner = _py("fligner")
fisher_exact = _py("fisher_exact")
jarque_bera = _py("jarque_bera")
describe = _py("describe")
zscore = _py("zscore")
iqr = _py("iqr")
sem = _py("sem")
kendalltau = _py("kendalltau")
bootstrap = _py("bootstrap")
skewtest = _py("skewtest")
kurtosistest = _py("kurtosistest")
normaltest = _py("normaltest")
shapiro = _py("shapiro")
anderson = _py("anderson")
ks_1samp = _py("ks_1samp")
ks_2samp = _py("ks_2samp")
kstest = _py("kstest")
multiscale_graphcorr = _py("multiscale_graphcorr")


def __getattr__(name):
    # (the bootstrap's result and warning classes, from the statistics chunk when first asked for)
    if name in ("BootstrapResult", "DegenerateDataWarning", "ConstantInputWarning", "NearConstantInputWarning"):
        import _scipy_stats_py
        return getattr(_scipy_stats_py, name)
    msg = "module 'scipy.stats' has no attribute %r" % (name,)
    raise _missing(msg, name, __name__)



try:
    __import__("_not_yet").install(__name__)
except ImportError:  # (this file under CPython, loaded by path: no hook to install)
    pass
