"""scipy.stats for Sagebrush in the browser: continuous and discrete
distributions, their frozen forms and generic methods, as SciPy 1.18's.
The numerical fallbacks follow scipy/stats/_distn_infrastructure.py and
the distribution formulas _continuous_distns.py and _discrete_distns.py
(BSD 3-Clause, see NOTICE.md).  The statistics
functions (skew, kurtosis, pearsonr, spearmanr, linregress, rankdata,
ttest_ind, levene, bartlett, fligner, fisher_exact, jarque_bera, describe,
zscore, iqr, sem, kendalltau, tests of normality, Kolmogorov-Smirnov
tests and multiscale graph correlation) are lib/_scipy_stats_py.py's,
a chunk of its own, imported at the first call of one of them.  (Under CPython, use SciPy
itself.)

The values come from scipy.special (lib/_special.py and
lib/_special_ibeta.py), each tail computed directly rather than as 1 minus
the other: a cdf of 1e-300 or an sf of 1e-300 keeps its digits.  Where
Sagebrush computes no value (levy_stable, some fit methods, ...) it raises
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
           "uniform", "expon", "gamma", "truncnorm", "hypergeom", "chisquare",
           "rv_continuous", "rv_discrete", "rv_frozen", "levy_stable", "genextreme", "genpareto",
           "skew", "kurtosis", "pearsonr", "spearmanr", "linregress", "rankdata", "ttest_ind", "levene", "bartlett",
           "fligner", "fisher_exact", "jarque_bera", "describe", "zscore", "iqr", "sem", "kendalltau", "bootstrap", "BootstrapResult",
           "DegenerateDataWarning", "ortho_group", "skewtest", "kurtosistest", "normaltest", "shapiro", "anderson",
           "ks_1samp", "ks_2samp", "kstest", "kstwo", "kstwobign", "multiscale_graphcorr",
           "gaussian_kde", "wasserstein_distance", "wasserstein_distance_nd", "energy_distance"]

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


def _real(a):
    """a as float64.  Its imaginary part isn't dropped and text isn't read as a number"""
    a = np.asarray(a)
    if a.dtype.kind == "c":
        if np.any(a.imag != 0):
            raise NotImplementedError("scipy.stats distributions of complex numbers are not in Sagebrush")
        a = a.real
    elif a.dtype.kind in "US":
        raise TypeError("scipy.stats distributions take numbers, not text (dtype %s)" % (a.dtype,))
    elif a.dtype.kind == "O":
        # (each element by the same rules; a Fraction or Decimal is an object by itself)
        a = np.array([float(v if np.asarray(v).dtype.kind == "O" else _real(v)) for v in a.reshape(-1).tolist()],
                     dtype=float).reshape(a.shape)
    return np.asarray(a, dtype=float)


def _flat(*arrays):
    """the arguments broadcast together, as float64 copies flattened to 1-d (the
    computation's masks need an axis), and the broadcast shape to restore"""
    b = np.broadcast_arrays(*[_real(a) for a in arrays])
    shape = b[0].shape
    return shape, [np.array(x, dtype=float).reshape(-1) for x in b]


def _done(out, shape):
    return _scalar_or(np.asarray(out, dtype=float).reshape(shape))


def _unsupported(what):
    return NotImplementedError("scipy.stats.%s is not in Sagebrush yet (the distributions here: %s)"
                               % (what, ", ".join(d for d in __all__ if isinstance(globals().get(d), _Dist))))


class rv_frozen:
    """a distribution with its shape parameters, loc and scale fixed (SciPy's
    rv_continuous_frozen / rv_discrete_frozen)"""

    def __init__(self, dist, *args, **kwds):
        self.args = args
        self.kwds = kwds
        self.dist = type(dist)(**dist._ctor_param)
        shapes, _, _ = self.dist._parse(args, kwds, not dist.discrete)
        self.a, self.b = self.dist._support(*shapes)

    @property
    def random_state(self):
        return self.dist.random_state

    @random_state.setter
    def random_state(self, seed):
        self.dist.random_state = seed

    def expect(self, func=None, lb=None, ub=None, conditional=False, **kwds):
        args, loc, scale = self.dist._parse(self.args, self.kwds, not self.dist.discrete)
        if not self.dist.discrete:
            kwds["scale"] = scale
        return self.dist.expect(func, args=args, loc=loc, lb=lb, ub=ub, conditional=conditional, **kwds)

    def __dir__(self):
        # Include forwarded methods and the CPython class metadata absent in the browser.
        names = set(object.__dir__(self)) - {"__getattr__", "__sagebrush_missing__"}
        names.update(("__annotate_func__", "__class_getitem__", "__sizeof__", "__static_attributes__", "__weakref__"))
        return names.union(self.dist._frozen_methods)

    def __getattr__(self, name):
        # ("dist" itself is asked for here only before it's set, as when unpickling)
        if name == "dist" or name not in self.dist._frozen_methods:
            raise AttributeError(name)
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


class _Dist:
    """What a continuous and a discrete distribution share: the parsing of
    shapes, loc and scale, their checks, broadcasting"""
    name = ""
    shapes = ()
    discrete = False
    _specialized = False
    # (True for the laws of this library, not for a subclass of the user's, which decides about its shapes itself)
    _ours = False
    # (True where _munp is exact at every order, inf too: then _stats, with its nan, isn't asked)
    _own_moments = False
    _frozen_methods = ("cdf", "logcdf", "sf", "logsf", "ppf", "isf", "mean", "var", "std", "median",
                       "entropy", "support", "stats", "interval", "rvs", "moment")

    def _breaks(self, *args):
        # where the density isn't smooth, for integrals over it
        return []

    def _configure(self, name, shapes, badvalue, seed):
        # The original generators already declare shape names as class tuples
        # and have vectorized stats implementations with their own edge cases.
        self.name = name if name is not None else self.name or "Distribution"
        self._ours = type(self).__module__.startswith(("scipy.", "_scipy_laws"))
        self.badvalue = _NAN if badvalue is None else badvalue
        self._random_state = None if seed is None else _random_state(seed)
        if self._specialized:
            names = self.shapes or ()
            self._stats_has_moments = False
        else:
            from _scipy_rv import shape_names
            import inspect
            names = shape_names(shapes, self._pmf if self.discrete else self._pdf, self._cdf)
            params = inspect.signature(self._stats).parameters
            self._stats_has_moments = "moments" in params or any(p.kind == p.VAR_KEYWORD for p in params.values())
        self._names = tuple(names)
        self.numargs = len(names)
        if not self._specialized:
            self.shapes = ", ".join(names) or None

    @property
    def random_state(self):
        return _random_state(None) if self._random_state is None else self._random_state

    @random_state.setter
    def random_state(self, seed):
        self._random_state = _random_state(seed)

    def _get_support(self, *args):
        return self.a, self.b

    def _support(self, *args):
        return self._get_support(*args)

    def _support_mask(self, x, *args):
        a, b = self._support(*args)
        return (a <= x) & (x <= b)

    def _open_support_mask(self, x, *args):
        a, b = self._support(*args)
        return (a < x) & (x < b)

    def _sf(self, x, *args):
        return 1 - self._cdf(x, *args)

    def _stats(self, *args):
        return None, None, None, None

    def _summary(self, moments, args):
        if self._stats_has_moments:
            return self._stats(*args, moments=moments)
        return self._stats(*args)

    def _valid(self, *args):
        # (a shape that is nan has no law, whatever _argcheck says of it)
        ok = self._argcheck(*args)
        if self._ours:
            for a in args:
                ok = ok & (a == a)
        return ok

    def _optional(self, args, value, default, name):
        # The last optional positional argument of _parse_args_stats / _parse_args_rvs.
        if len(args) == self.numargs + (2 if self.discrete else 3):
            if value != default:
                raise TypeError("multiple values for argument '%s'" % name)
            return args[:-1], args[-1]
        return args, value

    def _parameters(self, args, kwds):
        args, loc, scale = self._parse(args, kwds, not self.discrete)
        shape, (loc, scale, *shp) = _flat(loc, scale, *args)
        ok = (scale > 0) & self._valid(*shp) & (loc == loc)
        return shape, ok, loc[ok], scale[ok], [s[ok] for s in shp]

    def _generic_stats(self, args, kwds, moments):
        from _scipy_rv import complete_stats
        args, moments = self._optional(args, moments, "mv", "moments")
        shape, ok, loc, scale, shp = self._parameters(args, kwds)
        out = []
        if np.any(ok):
            values = complete_stats(self, shp, moments)
        for i, c in enumerate("mvsk"):
            if c in moments:
                r = np.full(ok.shape, self.badvalue, dtype=float)
                if np.any(ok):
                    v = values[i]
                    r[ok] = v * scale + loc if c == "m" else v * scale * scale if c == "v" else v
                out.append(_done(r, shape))
        return out[0] if len(out) == 1 else tuple(out)

    def moment(self, order, *args, **kwds):
        from _scipy_rv import shifted_moment
        if order != _math.floor(order):
            raise ValueError("Moment must be an integer.")
        if order < 0:
            raise ValueError("Moment must be positive.")
        shape, ok, loc, scale, shp = self._parameters(args, kwds)
        out = np.full(ok.shape, self.badvalue, dtype=float)
        if np.any(ok):
            out[ok] = shifted_moment(self, int(order), shp, loc, scale)
        return _done(out, shape)

    def entropy(self, *args, **kwds):
        """the entropy in nats: a continuous distribution's is the standard one's plus log(scale)"""
        from _scipy_rv import map_scalar
        args, loc, scale = self._parse(args, kwds, not self.discrete)
        # (what cannot be ordered or is not real is refused here: made a float64 below, it would lose its imaginary part
        # or be read as text.  loc only has to equal itself)
        for v in args:
            v = np.asarray(v)
            if v.dtype.kind == "c":
                raise TypeError("'>=' not supported between instances of 'complex' and 'int'")
            v > 0
        scale = np.asarray(scale)
        if scale.dtype.kind == "c":
            raise TypeError("Cannot cast array data from dtype('complex128') to dtype('float64') according to the rule 'safe'")
        scale > 0
        loc = np.asarray(loc)
        shape, (same, scale, *shp) = _flat(loc == loc, scale, *args)
        ok = (same != 0) & (scale > 0) & self._valid(*shp)
        out = np.full(ok.shape, self.badvalue, dtype=float)
        if np.any(ok):
            shp = [v[ok] for v in shp]
            h = map_scalar(self._entropy, *shp) if shp else self._entropy()
            out[ok] = h + np.log(scale[ok])
        return _done(out, shape)

    def nnlf(self, theta, x):
        n = 1 if self.discrete else 2
        if len(theta) < n:
            raise ValueError("Not enough input arguments.")
        args, loc = theta[:-n], theta[-n]
        scale = 1 if self.discrete else theta[-1]
        if not self._argcheck(*args) or scale <= 0:
            return _INF
        z = (np.asarray(x) - loc) / scale
        if not np.all(self._support_mask(z, *args)):
            return _INF
        logp = self._logpmf if self.discrete else self._logpdf
        return -np.sum(logp(z, *args), axis=0) + len(z) * np.log(scale)


    def __call__(self, *args, **kwds):
        return rv_frozen(self, *args, **kwds)

    def freeze(self, *args, **kwds):
        return rv_frozen(self, *args, **kwds)

    def _parse(self, args, kwds, scale_ok=True):
        n = self.numargs
        kwds = dict(kwds)
        args = list(args)
        if not scale_ok and "scale" in kwds:
            raise TypeError("_parse_args() got an unexpected keyword argument 'scale'")
        for i, s in enumerate(self._names):
            if i < len(args):
                if s in kwds:
                    raise TypeError("_parse_args() got multiple values for argument '%s'" % s)
            elif s in kwds:
                args.append(kwds.pop(s))
            else:
                missing = [k for k in self._names[i:] if k not in kwds]
                raise TypeError("_parse_args() missing %d required positional argument%s: %s"
                                % (len(missing), "" if len(missing) == 1 else "s", " and ".join(repr(k) for k in missing)))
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
        fargs = [_real(x) for x in args]
        _real(loc), _real(scale)
        a, b = self._support(*fargs)
        if all(np.ndim(x) == 0 for x in list(args) + [loc, scale]):
            ok = bool(self._argcheck(*fargs)) and (self.discrete or float(scale) > 0)
            if not ok:
                # (SciPy's: two Python floats, nan, for invalid parameters)
                return self.badvalue, self.badvalue
        if self.discrete:
            raw = [np.asarray(x) for x in args]
            ra, rb = self._support_raw(*raw)
            # (times SciPy's scale, the int64 1: a narrow integer n and loc add without wrapping)
            one = np.asarray(1)
            lo, hi = np.asarray(ra) * one + np.asarray(loc), np.asarray(rb) * one + np.asarray(loc)
        elif not self._specialized:
            ra, rb = self._support(*[np.asarray(x) for x in args])
            lo = np.asarray(loc) + np.asarray(scale) * ra
            hi = np.asarray(loc) + np.asarray(scale) * rb
        else:
            lo = np.asarray(loc, dtype=float) + np.asarray(scale, dtype=float) * a
            hi = np.asarray(loc, dtype=float) + np.asarray(scale, dtype=float) * b
        ok = self._argcheck(*fargs) & (True if self.discrete else (np.asarray(scale, dtype=float) > 0))
        shape = np.broadcast_arrays(np.asarray(lo), np.asarray(hi), np.asarray(ok))[0].shape
        lo, hi, ok = [np.broadcast_to(np.asarray(v), shape) for v in (lo, hi, ok)]
        if not np.all(ok):
            lo = np.where(ok, lo.astype(float), self.badvalue)
            hi = np.where(ok, hi.astype(float), self.badvalue)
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
        c = _real(confidence)
        if np.any((c > 1) | (c < 0)):
            raise ValueError("confidence must be in [0, 1]")
        return self.ppf((1 - c) / 2, *args, **kwds), self.ppf((1 + c) / 2, *args, **kwds)


class rv_continuous(_Dist):
    """A continuous distribution, as SciPy's rv_continuous: the standardized
    _pdf, _cdf, _sf, _ppf, _isf (and their logs where they lose digits) of
    each subclass, with loc and scale applied here"""
    _pdf_at_ends = False
    # (the density goes to 0 at -inf and inf: True of all but a density with a period on the whole line)
    _pdf_dies_out = True
    _frozen_methods = _Dist._frozen_methods + ("pdf", "logpdf")

    def __init__(self, momtype=1, a=None, b=None, xtol=1e-14, badvalue=None, name=None,
                 longname=None, shapes=None, seed=None):
        self._ctor_param = dict(momtype=momtype, a=a, b=b, xtol=xtol, badvalue=badvalue,
                                name=name, longname=longname, shapes=shapes, seed=seed)
        self.a = -_INF if a is None else a
        self.b = _INF if b is None else b
        self.xtol = xtol
        self.moment_type = momtype
        self._configure(name, shapes, badvalue, seed)

    def _pdf(self, x, *args):
        # SciPy's five-point derivative, including the order of the additions.
        dx = 1e-5
        value = 0.0
        for i, w in enumerate((1, -8, 0, 8, -1)):
            value = value + (w / 12.0) * self._cdf(x + (i - 2) * dx, *args)
        return value / dx

    def _cdf_single(self, x, *args):
        from scipy.integrate import quad
        return quad(self._pdf, self._support(*args)[0], x, args=args)[0]

    def _cdf(self, x, *args):
        from _scipy_rv import map_scalar
        return map_scalar(self._cdf_single, x, *args)

    def _ppf_single(self, q, *args):
        from scipy.optimize import brentq
        a, b = self._support(*args)

        def residual(x):
            if x <= a:
                return -q
            if x >= b:
                return 1 - q
            return self.cdf(x, *args) - q

        left, right = a, b
        if not _math.isfinite(left):
            left = min(-10., right)
            while residual(left) > 0:
                left, right = left * 10, left
        if not _math.isfinite(right):
            right = max(10., left)
            while residual(right) < 0:
                left, right = right, right * 10
        return brentq(residual, left, right, xtol=self.xtol)

    def _ppf(self, q, *args):
        from _scipy_rv import map_scalar
        return map_scalar(self._ppf_single, q, *args)

    def _munp(self, n, *args):
        from scipy.integrate import quad
        from _scipy_rv import map_scalar, raw_moment

        def raw(*params):
            if self._ours:
                return raw_moment(self, n, params)
            if self.moment_type == 0:
                a, b = self._support(*params)
                return quad(lambda x: x**n * self.pdf(x, *params), a, b)[0]
            return quad(lambda q: self.ppf(q, *params)**n, 0., 1.)[0]

        return map_scalar(raw, *args) if args else raw()

    def _entropy(self, *args):
        if self._ours:
            from _scipy_rv import entropy_by_quantiles
            return entropy_by_quantiles(self, args)
        from scipy.integrate import quad
        a, b = self._support(*args)
        return quad(lambda x: _sc.entr(self._pdf(x, *args)), a, b)[0]

    def expect(self, func=None, args=(), loc=0, scale=1, lb=None, ub=None, conditional=False, **kwds):
        from scipy.integrate import quad
        a, b = self._support(*args)
        if lb is None:
            lb = loc + scale * a
        if ub is None:
            ub = loc + scale * b

        def integrand(x):
            return (x if func is None else func(x)) * self.pdf(x, *args, loc=loc, scale=scale)

        # Split off the tails to integrate even when a bound is infinite.
        lo, hi = self.cdf([lb, ub], *args, loc=loc, scale=scale)
        mass = hi - lo
        c, d = self.ppf(lo + mass * np.array([.05, .95]), *args, loc=loc, scale=scale)
        value = sum(quad(integrand, l, r, **kwds)[0] for l, r in ((lb, c), (c, d), (d, ub)))
        return _scalar_or(value / mass if conditional else value)

    def fit_loc_scale(self, data, *args):
        m, v = self.stats(*args)
        scale = np.sqrt(np.var(data) / v)
        loc = np.mean(data) - scale * m
        return (loc if np.isfinite(loc) else 0, scale if np.isfinite(scale) and scale > 0 else 1)

    def _fitstart(self, data):
        from _scipy_rv import fit_start
        return fit_start(self, data)

    def fit(self, *args, **kwds):
        if self._specialized:
            raise _unsupported("%s.fit" % self.name)
        from _scipy_rv import fit
        return fit(self, *args, **kwds)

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
        ok = (scale > 0) & self._valid(*shp) & (loc == loc) & np.ones(x.shape, dtype=bool)
        a, b = self._support(*shp)
        a = a + np.zeros(x.shape)
        b = b + np.zeros(x.shape)
        return shape, x, loc, scale, shp, ok, a, b

    def _eval(self, which, x, args, kwds, inside, below, above):
        shape, x, loc, scale, shp, ok, a, b = self._prep(x, args, kwds)
        with np.errstate(invalid="ignore", divide="ignore", over="ignore"):
            z = (x - loc) / scale
        out = np.full(x.shape, self.badvalue, dtype=float)
        lo = ok & (z <= a) & (z == z)
        hi = ok & (z >= b) & (z == z)
        mid = ok & (z > a) & (z < b)
        out[lo] = below
        out[hi] = above
        if not self._specialized and which in ("pdf", "logpdf"):
            mid = ok & self._support_mask(z, *shp)
            out[ok & (z == z) & ~mid] = below
        if self._pdf_at_ends and which in ("pdf", "logpdf"):
            # (SciPy evaluates these distributions' density formula at the support's end 0: inf, a
            # value or 0 by the shape, as chi2.pdf(0, 1) = inf)
            ends = ok & ((z == a) | (z == b)) & np.isfinite(z)
            if np.any(ends):
                with np.errstate(divide="ignore", invalid="ignore", over="ignore"):
                    v = np.asarray(self._logpdf(z[ends], *[s_[ends] for s_ in shp]), dtype=float)
                    out[ends] = np.exp(v) / scale[ends] if which == "pdf" else v - np.log(scale[ends])
        if self._pdf_dies_out and which in ("pdf", "logpdf"):
            # (a formula makes inf - inf of these points, as SciPy's do for some 30 laws: gamma.pdf(inf, 2) = nan there)
            far = ok & np.isinf(z)
            out[far] = below
            mid &= ~far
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
        out = np.full(q.shape, self.badvalue, dtype=float)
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
        if not self._specialized:
            return self._generic_stats(args, kwds, moments)
        args, loc, scale = self._parse(args, kwds)
        shape, arrs = _flat(loc, scale, *args)
        loc, scale = arrs[:2]
        shp = arrs[2:]
        ok = (scale > 0) & self._valid(*shp) & (loc == loc) & np.ones(loc.shape, dtype=bool)
        m, v, s, k = self._stats(*shp)
        res = []
        # (in this order, each once, whatever order moments has them in; with no valid parameters a nan for each
        # letter: SciPy's)
        for c in [c for c in "mvsk" if c in moments] if np.any(ok) else moments:
            if c == "m":
                r = np.asarray(m, dtype=float) * scale + loc
            elif c == "v":
                r = np.asarray(v, dtype=float) * scale * scale
            elif c == "s":
                r = np.broadcast_to(np.asarray(s, dtype=float), loc.shape).copy()
            else:
                r = np.broadcast_to(np.asarray(k, dtype=float), loc.shape).copy()
            r = np.where(ok, r, _NAN)
            res.append(_done(r, shape))
        return res[0] if len(res) == 1 else tuple(res)

    def rvs(self, *args, size=None, random_state=None, **kwds):
        args, size = self._optional(args, size, None, "size")
        args, loc, scale = self._parse(args, kwds)
        shape, z_args = _rvs_shape(self, args, loc, scale, size, True)
        rs = self.random_state if random_state is None else _random_state(random_state)
        if np.all(np.asarray(scale) == 0):
            z = np.zeros(shape)
        else:
            z = self._rvs(*z_args, size=shape, random_state=rs)
        out = np.asarray(z, dtype=float) * np.asarray(scale, dtype=float) + np.asarray(loc, dtype=float)
        return _scalar_or(np.asarray(out, dtype=float).reshape(shape))

    def _rvs(self, *args, size=None, random_state=None):
        rs, shape = random_state, size
        # (by inversion of a uniform draw: SciPy's own default, rv_continuous._rvs, so the same seed gives
        # SciPy's numbers)
        u = rs.uniform(size=None if shape == () else shape)
        flat = np.asarray(u, dtype=float).reshape(-1)
        return np.asarray(self._ppf(flat, *[np.broadcast_to(a, shape).reshape(-1) for a in args]), dtype=float).reshape(shape)


_DOMAIN = ("Domain error in arguments. The `scale` parameter must be positive for all distributions, and many "
           "distributions have restrictions on shape parameters. Please see the `scipy.stats.%s` documentation for details.")


def _no_leading_ones(shape):
    # (SciPy's rvs drops the parameters' leading dimensions of length 1)
    while shape and shape[0] == 1:
        shape = shape[1:]
    return shape


def _rvs_shape(dist, args, loc, scale, size, continuous):
    """the sample's shape (size, else the parameters' broadcast shape) after SciPy's checks: every parameter in its
    domain (ValueError otherwise) and the parameters broadcasting to size"""
    fargs = [_real(a) for a in args]
    scales = _real(scale)
    _real(loc)
    ok = dist._argcheck(*fargs)
    if continuous:
        ok = ok & (scales >= 0)
    if not np.all(ok):
        raise ValueError(_DOMAIN % dist.name)
    bshape = np.broadcast_arrays(np.asarray(loc), np.asarray(scale), *fargs)[0].shape
    bshape = _no_leading_ones(bshape)
    fargs = [a.reshape(bshape) for a in np.broadcast_arrays(*fargs, np.asarray(loc), scales)[:-2]]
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
    _specialized = True
    name = "norm"

    def _entropy(self):
        return _LOG_SQRT_2PI + 0.5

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

    def _rvs(self, size=None, random_state=None):
        return random_state.standard_normal(None if size == () else size)


norm = norm_gen()


# ------------------------------------------------------------------ Student's t

# (t's entropy less the normal's: the coefficients of df^-16, ..., df^-1)
_T_ENTROPY = (-929569 / 32, -929569 / 30, 5461 / 4, 38227 / 26, -691 / 8, -2073 / 22, 31 / 4, 155 / 18, -17 / 16,
              -17 / 14, 1 / 4, 3 / 10, -1 / 8, -1 / 6, 1 / 4, 1.0)


def _psi_half_step(x):
    """psi(x + 1/2) - psi(x) for x > 0, without that difference's cancellation: DLMF 5.5.2's steps up to x >= 10, each a
    positive term, then the derivative of DLMF 5.11.8's series for log Gamma(x + 1/2) - log Gamma(x)"""
    s = 0.0
    while x < 10:
        s += 0.5 / (x * (x + 0.5))
        x += 1
    y = 1 / (x * x)
    return s + 0.5 / x + y * (1 / 8 + y * (-1 / 64 + y * (1 / 128 + y * (-17 / 2048 + y * (31 / 2048 + y * (-691 / 16384 + y * (5461 / 32768 + y * (-929569 / 1048576))))))))


class t_gen(rv_continuous):
    """Student's t with df degrees of freedom: its cdf by the incomplete beta
    function, I_(df/(df+x^2))(df/2, 1/2)/2 in the tails, and
    1/2 + I_(x^2/(df+x^2))(1/2, df/2)/2 near 0, where the first argument
    would round to 1 (DLMF 8.17.4's symmetry, each form where its argument
    keeps its digits); the quantile by the inverse of the same form; df = inf
    is the standard normal, the limit, as SciPy's"""
    _specialized = True
    _own_moments = True
    name = "t"
    shapes = ("df",)

    def _entropy(self, df):
        # ((df+1)/2 (psi((df+1)/2) - psi(df/2)) + log(df)/2 + log B(df/2, 1/2); from df = 20 up its asymptotic series
        # in 1/df (from DLMF 5.11.8's for log Gamma), whose next term is below 1e-16: the normal's entropy, exactly,
        # at df = inf; 1/df alone below 1e-17)
        n = float(df)
        if n >= 20:
            s = 0.0
            for c in _T_ENTROPY:
                s = (s + c) / n
            return _LOG_SQRT_2PI + (0.5 + s)
        if n > 1e-17:
            x = n / 2
            return (x + 0.5) * _psi_half_step(x) + 0.5 * np.log(n) + _sc.betaln(x, 0.5)
        return 1 / n

    def _munp(self, n, df):
        # (E T^n for even n < df: the product of (2i - 1) df/(df - 2i), i = 1..n/2; an odd one is 0)
        df = np.asarray(df, dtype=float)
        if n % 2:
            return np.where(df > n, 0., _NAN)
        out = np.ones(df.shape)
        with np.errstate(divide="ignore", invalid="ignore", over="ignore"):
            for i in range(1, n // 2 + 1):
                out = out * (2 * i - 1) / (1 - 2 * i / df)
        return np.where(df > n, out, _INF)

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

    def _rvs(self, df, size=None, random_state=None):
        return random_state.standard_t(df, size=size)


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
    _specialized = True
    _own_moments = True
    name = "f"
    shapes = ("dfn", "dfd")
    _pdf_at_ends = True

    def _entropy(self, dfn, dfd):
        a, b, c = dfn/2, dfd/2, (dfn + dfd)/2
        return (np.log(dfd) - np.log(dfn) + _sc.betaln(a, b)
                + (1-a)*_sc.psi(a) - (1+b)*_sc.psi(b) + c*_sc.psi(c))

    def _munp(self, n, dfn, dfd):
        # (E F^n for 2n < dfd: the product of (1 + 2i/dfn) dfd/(dfd - 2i - 2), i = 0..n-1)
        dfn, dfd = np.broadcast_arrays(np.asarray(dfn, dtype=float), np.asarray(dfd, dtype=float))
        out = np.ones(dfn.shape)
        with np.errstate(divide="ignore", invalid="ignore", over="ignore"):
            for i in range(n):
                out = out * (1 + 2 * i / dfn) / (1 - (2 * i + 2) / dfd)
        return np.where(dfd > 2 * n, out, _INF)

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
        # (nan at an infinite dfn or dfd, as SciPy's: w is no longer the finite distribution's)
        bad = np.isinf(dfn) | np.isinf(dfd)
        return (np.where(bad, _NAN, cdf), np.where(bad, _NAN, sf)) if np.any(bad) else (cdf, sf)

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

    def _rvs(self, dfn, dfd, size=None, random_state=None):
        return random_state.f(dfn, dfd, size)


f = f_gen(a=0.)


# ------------------------------------------------------------------ chi-squared

class chi2_gen(rv_continuous):
    """the chi-squared distribution: P(df/2, x/2) and Q(df/2, x/2), the
    quantile by their inverses"""
    _specialized = True
    name = "chi2"
    shapes = ("df",)
    _pdf_at_ends = True

    def _entropy(self, df):
        a = df / 2
        if a < 125:
            return a + np.log(2) + _sc.gammaln(a) + (1-a)*_sc.psi(a)
        h = .5/a
        c = np.log(2) + norm._entropy()
        return h*(-2/3 + h*(-1/3 + h*(-4/45 + h/7.5))) + .5*np.log(a) + c

    def _support(self, df):
        return 0.0, _INF

    def _logpdf(self, z, df):
        out = _sc.xlogy(df / 2 - 1, z) - z / 2 - _sc.gammaln(df / 2) - (_math.log(2) * df / 2)
        # (z not so small, itself or beside df, that halving it or their ratio loses digits: nothing cancels there)
        big = (df >= 1e4) & np.isfinite(df) & (z > np.maximum(1e-290, 1e-290 * df)) & np.isfinite(z)
        if np.any(big):
            # (those terms, of size df log df, cancel to a few units near the mean; the density of P(df/2, z/2) in
            # Temme's form, DLMF 8.12, doesn't form them)
            from _special_ibeta import _gammainc_logdx
            out = np.asarray(out, dtype=float)
            out[big] = [_gammainc_logdx(a / 2, x / 2) - _math.log(2) for a, x in zip(df[big].tolist(), z[big].tolist())]
        return out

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

    def _rvs(self, df, size=None, random_state=None):
        return random_state.chisquare(df, size)


chi2 = chi2_gen(a=0.)


# ------------------------------------------------------------------ Cauchy

class cauchy_gen(rv_continuous):
    """the Cauchy distribution: 1/2 + atan(x)/pi, each tail as atan(1/|x|)/pi
    where it is the smaller (no 1 - ... for large |x|)"""
    _specialized = True
    name = "cauchy"

    def _entropy(self):
        return np.log(4*np.pi)

    def _pdf(self, z):
        # (SciPy's 1/pi/(1 + z^2), which keeps pdf(1e154) = 3.183098861837906e-309, a subnormal, where
        # 1/(pi (1 + z^2)) overflowed; and (1/pi)/|z|/|z| where z^2 itself overflows, pdf(1e155) about 3.18e-311)
        az = np.abs(z)
        with np.errstate(over="ignore", divide="ignore"):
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

    def _shifted_moment(self, n, loc, scale):
        return _NAN if n % 2 else _INF

    def _rvs(self, size=None, random_state=None):
        # (SciPy has no sampler of its own here: the quantiles of uniform numbers)
        return self._ppf(random_state.uniform(size=size))


cauchy = cauchy_gen()


# ------------------------------------------------------------------ Levy

class levy_gen(rv_continuous):
    """the Levy distribution: cdf erfc(1/sqrt(2x)), sf erf(1/sqrt(2x)) (by
    erfc's complement only where that is the larger), the quantile
    1/(2 erfcinv(q)^2)"""
    _specialized = True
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

    def _shifted_moment(self, n, loc, scale):
        return _INF



levy = levy_gen(a=0.)


# ------------------------------------------------------------------ binomial

class rv_discrete(_Dist):
    """A discrete distribution on the integers, as SciPy's rv_discrete: loc
    shifts it; there is no scale"""
    discrete = True
    _frozen_methods = _Dist._frozen_methods + ("pmf", "logpmf")

    def __init__(self, a=0, b=_INF, name=None, badvalue=None, moment_tol=1e-8, values=None,
                 inc=1, longname=None, shapes=None, seed=None):
        self.a, self.b = a, b
        self.inc, self.moment_tol = inc, moment_tol
        self._sample = values is not None
        self._ctor_param = dict(a=a, b=b, name=name, badvalue=badvalue, moment_tol=moment_tol,
                                values=values, inc=inc, longname=longname, shapes=shapes, seed=seed)
        if self._sample:
            x, p = [np.asarray(v) for v in values]
            if x.shape != p.shape:
                raise ValueError("xk and pk must have the same shape.")
            if np.any(p < 0):
                raise ValueError("All elements of pk must be non-negative.")
            if not np.allclose(np.sum(p), 1):
                raise ValueError("The sum of provided pk is not 1.")
            order = np.argsort(x.ravel())
            self.xk, self.pk = x.ravel()[order], p.ravel()[order]
            if np.any(self.xk[1:] == self.xk[:-1]):
                raise ValueError("xk may not contain duplicate values.")
            self.a, self.b = self.xk[0], self.xk[-1]
            self.qvals = np.cumsum(self.pk)
            shapes = " "
        self._configure(name, shapes, badvalue, seed)

    def _support_raw(self, *args):
        return self._support(*args)

    def _nonzero(self, k, *args):
        return k == np.floor(k)

    def _pmf(self, k, *args):
        if self._sample:
            i = np.searchsorted(self.xk, k)
            return np.where(self.xk[i] == k, self.pk[i], 0.)
        return self._cdf(k, *args) - self._cdf(k - 1, *args)

    def _logpmf(self, k, *args):
        with np.errstate(divide="ignore"):
            return np.log(self._pmf(k, *args))

    def _cdf(self, k, *args):
        from _scipy_rv import map_scalar
        if self._sample:
            return self.qvals[np.searchsorted(self.xk, k, side="right") - 1]

        def cumulative(x, *params):
            a, _ = self._support(*params)
            if not _math.isfinite(a):
                raise _unsupported("rv_discrete.cdf with unbounded lower support")
            return np.sum(self._pmf(np.arange(a, np.floor(x) + 1), *params))

        return map_scalar(cumulative, k, *args)

    def _ppf(self, q, *args):
        from _scipy_rv import map_scalar
        if self._sample:
            # First cumulative mass >= q, including exact hits and zero-mass ties.
            # As in SciPy's argmax, an all-false row selects the first point.
            i = np.searchsorted(self.qvals, q)
            return self.xk[np.where(i == len(self.xk), 0, i)]

        def quantile(p, *params):
            a, b = self._support(*params)
            lo, hi = a - 1, b
            if not _math.isfinite(lo):
                lo = min(-10., b - 1)
                while self._cdf(lo, *params) >= p:
                    lo *= 2.
                    if not _math.isfinite(lo):
                        raise ValueError("Could not bracket the discrete quantile.")
            if not _math.isfinite(hi):
                hi = max(a, 1)
                while self._cdf(hi, *params) < p:
                    hi *= 2.
                    if not _math.isfinite(hi):
                        raise ValueError("Could not bracket the discrete quantile.")
            while hi - lo > 1:
                mid = (hi + lo) // 2
                if mid == lo or mid == hi:
                    raise _unsupported("rv_discrete.ppf outside integer precision")
                if self._cdf(mid, *params) >= p:
                    hi = mid
                else:
                    lo = mid
            return hi

        return map_scalar(quantile, q, *args)

    def _rvs(self, *args, size=None, random_state=None):
        return self._ppf(random_state.uniform(size=size), *args)

    def expect(self, func=None, args=(), loc=0, lb=None, ub=None, conditional=False,
               maxcount=1000, tolerance=1e-10, chunksize=32):
        from _scipy_rv import discrete_sum
        a, b = self._support(*args)
        lo = a if lb is None else lb - loc
        hi = b if ub is None else ub - loc
        if not self._sample:
            # The terms are at the support's points between the bounds: a bound between two points is not one itself.
            start = a if _math.isfinite(a) else 0

            def point(bound, rounded):
                n = round((bound - loc - start) / self.inc)
                x = start + n * self.inc
                # (1.4 is the point 1 + .4, though 1.4 - .4 is less than 1)
                if abs(x + loc - bound) > 1e-15 * max(abs(x), abs(loc), abs(bound)):
                    x = start + rounded((bound - loc - start) / self.inc) * self.inc
                return x
            if lb is not None and _math.isfinite(lo):
                lo = point(lb, _math.ceil)
            if ub is not None and _math.isfinite(hi):
                hi = point(ub, _math.floor)

        def term(x):
            return (x + loc if func is None else func(x + loc)) * self.pmf(x, *args)
        if self._sample:
            value = np.sum(term(self.xk[(self.xk >= lo) & (self.xk <= hi)]))
        else:
            value = discrete_sum(self, term, args, lo, hi, maxcount, tolerance, chunksize)
        if conditional:
            value /= self.sf(lo - 1, *args) - self.sf(hi, *args)
        return value

    def _munp(self, n, *args):
        from _scipy_rv import map_scalar
        if self._sample:
            return np.sum(self.xk**n * self.pk)

        def raw(*params):
            if self._ours:
                from _scipy_rv import whole_sum
                return whole_sum(self, lambda x: x**n * self.pmf(x, *params), params)
            return self.expect(lambda x: x**n, args=params, tolerance=self.moment_tol)
        return map_scalar(raw, *args) if args else raw()

    def _entropy(self, *args):
        if self._sample:
            return np.sum(_sc.entr(self.pk / np.sum(self.pk)))
        if self._ours:
            from _scipy_rv import whole_sum
            return whole_sum(self, lambda x: _sc.entr(self.pmf(x, *args)), args)
        a, b = self._support(*args)
        from _scipy_rv import discrete_sum
        return discrete_sum(self, lambda x: _sc.entr(self.pmf(x, *args)), args, a, b, tolerance=self.moment_tol)

    def _prep(self, k, args, kwds, shift=True):
        args, loc, _ = self._parse(args, kwds, scale_ok=False)
        shape, arrs = _flat(k, loc, *args)
        k, loc = arrs[:2]
        shp = arrs[2:]
        ok = self._valid(*shp) & (loc == loc) & np.ones(k.shape, dtype=bool)
        a, b = self._support(*shp)
        return shape, (k - loc if shift else k), loc, shp, ok, a + np.zeros(k.shape), b + np.zeros(k.shape)

    def pmf(self, k, *args, **kwds):
        shape, k, loc, shp, ok, a, b = self._prep(k, args, kwds)
        out = np.where(ok & (k == k), 0.0, self.badvalue)
        mid = ok & (k >= a) & (k <= b) & (self._sample | self._nonzero(k, *shp))
        if np.any(mid):
            v = self._pmf(k[mid], *[s[mid] for s in shp])
            out[mid] = v if self._specialized else np.clip(v, 0, 1)
        return _done(out, shape)

    def logpmf(self, k, *args, **kwds):
        shape, k, loc, shp, ok, a, b = self._prep(k, args, kwds)
        out = np.where(ok & (k == k), -_INF, self.badvalue)
        mid = ok & (k >= a) & (k <= b) & (self._sample | self._nonzero(k, *shp))
        if np.any(mid):
            out[mid] = self._logpmf(k[mid], *[s[mid] for s in shp])
        return _done(out, shape)

    def _logcdf(self, k, *args):
        with np.errstate(divide="ignore"):
            return np.log(self._cdf(k, *args))

    def _logsf(self, k, *args):
        with np.errstate(divide="ignore"):
            return np.log(self._sf(k, *args))

    def _tail(self, k, args, kwds, inner, upper, log):
        shape, k, loc, shp, ok, a, b = self._prep(k, args, kwds)
        out = np.full(k.shape, self.badvalue, dtype=float)
        zero, one = (-_INF, 0.) if log else (0., 1.)
        out[ok & (k < a)] = one if upper else zero
        # SciPy's logcdf is zero above support even for invalid parameters.
        out[(k >= b) & (ok | (log and not upper))] = zero if upper else one
        mid = ok & (k >= a) & (k < b)
        if np.any(mid):
            v = inner(k[mid], *[s[mid] for s in shp])
            out[mid] = v if log or self._specialized else np.clip(v, 0, 1)
        return _done(out, shape)

    def cdf(self, k, *args, **kwds):
        return self._tail(k, args, kwds, self._cdf, False, False)

    def sf(self, k, *args, **kwds):
        return self._tail(k, args, kwds, self._sf, True, False)

    def logcdf(self, k, *args, **kwds):
        return self._tail(k, args, kwds, self._logcdf, False, True)

    def logsf(self, k, *args, **kwds):
        return self._tail(k, args, kwds, self._logsf, True, True)

    def _quantile(self, q, args, kwds, inner, upper):
        shape, q, loc, shp, ok, a, b = self._prep(q, args, kwds, shift=False)
        out = np.full(q.shape, self.badvalue, dtype=float)
        low = ok & (q == (1 if upper else 0))
        high = ok & (q == (0 if upper else 1))
        out[low] = (a - 1 + loc)[low]
        out[high] = (b + loc)[high]
        mid = ok & (q > 0) & (q < 1)
        if np.any(mid):
            out[mid] = inner(q[mid], *[s[mid] for s in shp]) + loc[mid]
        return _done(out, shape)

    def _isf(self, q, *args):
        return self.ppf(1. - q, *args)

    def ppf(self, q, *args, **kwds):
        return self._quantile(q, args, kwds, self._ppf, False)

    def isf(self, q, *args, **kwds):
        return self._quantile(q, args, kwds, self._isf, True)

    def stats(self, *args, moments="mv", **kwds):
        if not self._specialized:
            return self._generic_stats(args, kwds, moments)
        args, loc, _ = self._parse(args, kwds, scale_ok=False)
        shape, arrs = _flat(loc, *args)
        loc = arrs[0]
        shp = arrs[1:]
        ok = self._valid(*shp) & (loc == loc) & np.ones(loc.shape, dtype=bool)
        m, v, s, k = self._stats(*shp)
        res = []
        if not np.any(ok):
            res = [_done(np.full(loc.shape, _NAN), shape) for _ in moments]  # (one for each letter: SciPy's)
            moments = ""
        # (in this order, each once, as SciPy's; only the mean moves with loc, an infinite one too, and a -0.0 of the
        # others is 0.0)
        for c, r in (("m", np.asarray(m, dtype=float) + loc), *[(c, np.asarray(r, dtype=float) + 0.0) for c, r in (("v", v), ("s", s), ("k", k))]):
            if c not in moments:
                continue
            r = np.broadcast_to(np.asarray(r, dtype=float), loc.shape)
            res.append(_done(np.where(ok, r, _NAN), shape))
        return res[0] if len(res) == 1 else tuple(res)

    def rvs(self, *args, size=None, random_state=None, **kwds):
        args, size = self._optional(args, size, None, "size")
        args, loc, _ = self._parse(args, kwds, scale_ok=False)
        shape, fargs = _rvs_shape(self, args, loc, 1, size, False)
        rs = self.random_state if random_state is None else _random_state(random_state)
        if self._specialized:
            # (as given: a count past 2**53 stays an integer)
            fargs = [np.asarray(a) for a in args]
            fargs = [np.broadcast_to(a.reshape(_no_leading_ones(a.shape)), shape) for a in fargs]
        z = self._rvs(*fargs, size=shape, random_state=rs)
        if self._sample:
            return _scalar_or(np.asarray(z + np.asarray(loc)).reshape(shape))
        if not shape:
            return int((np.asarray(z) + np.asarray(loc)).reshape(()))
        return _scalar_or(np.asarray(np.asarray(z) + np.asarray(loc), dtype=np.int64).reshape(shape))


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


def _binom_logpmf(k, n, p):
    """log C(n, k) p^k (1 - p)^(n - k) for 0 < k < n and 0 < p < 1 without the cancellation of terms of size
    n log n (C. Loader, "Fast and accurate computation of binomial probabilities", 2000): with d = k - n p, formed
    exactly and rounded once, it is k log(n p / k) + d plus (n - k) log(n (1 - p) / (n - k)) - d, each near the
    mean as x (log(1 + u) - u), plus log(n / (2 pi k (n - k))) / 2 and Stirling's corrections"""
    from _special import _log1pmx, _stirling_mu, _two_prod
    m = n - k
    c = 2.0 ** -60 if n > 1e290 else 1.0  # (the splitting of a huge n would overflow)
    np_, err = (v / c for v in _two_prod(n * c, p))
    d = (k - np_) - err

    def mu(x):
        if x >= 15:
            return _stirling_mu(x)
        return _math.lgamma(x) - ((x - 0.5) * _math.log(x) - x + _LOG_SQRT_2PI)

    def dev(x, mean, d):
        return x * _log1pmx(-d / x) if abs(d) < 0.25 * x else x * _math.log(mean / x) + d
    return (dev(k, np_, d) + dev(m, n * (1 - p), -d) + mu(n) - mu(k) - mu(m)
            + 0.5 * (_math.log(n / m) - _math.log(k)) - _LOG_SQRT_2PI)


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
    _specialized = True
    name = "binom"
    shapes = ("n", "p")

    def _argcheck(self, n, p):
        return (n >= 0) & (n == np.floor(n)) & (p >= 0) & (p <= 1)

    def _support(self, n, p):
        return 0.0, n

    def _logpmf(self, k, n, p):
        # (log C(n, k) exactly 0 at k = 0 and k = n, so a pmf of 1 there, p = 0 or 1, is exactly 1)
        logc = np.where((k == 0) | (k == n), 0.0, -np.log1p(n) - _sc.betaln(n - k + 1, k + 1))
        out = logc + _sc.xlogy(k, p) + _sc.xlog1py(n - k, -p)
        # (p so small that k log p is all there is: nothing cancels, and n p would lose digits)
        big = (n >= 1000) & np.isfinite(n) & (k > 0) & (k < n) & (p > 1e-280) & (p < 1)
        if np.any(big):
            out[big] = [_binom_logpmf(*v) for v in zip(k[big].tolist(), n[big].tolist(), p[big].tolist())]
        return out

    def _pmf(self, k, n, p):
        return np.exp(self._logpmf(k, n, p))

    def _tails(self, k, n, p, upper):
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
        return self._tails(np.floor(k), n, p, False)

    def _sf(self, k, n, p):
        return self._tails(np.floor(k), n, p, True)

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

    def _rvs(self, n, p, size=None, random_state=None):
        # (SciPy's: the random state's binomial, NumPy's draws)
        return random_state.binomial(n, p, size)

    def _support_raw(self, n, p):
        return np.zeros(np.shape(n), dtype=np.int64), n


binom = binom_gen()


# ------------------------------------------------------------------ examples in the probability distributions guide

class _uniform_gen(rv_continuous):
    def _entropy(self):
        return 0.

    def fit(self, data, *args, **kwds):
        from _scipy_rv import fit_simple
        return fit_simple(self, data, *args, **kwds)

    def _pdf(self, x):
        return np.ones_like(x)

    def _cdf(self, x):
        return x

    def _ppf(self, q):
        return q

    def _stats(self):
        return .5, 1./12, 0., -1.2


class _expon_gen(rv_continuous):
    def _entropy(self):
        return 1.

    def fit(self, data, *args, **kwds):
        from _scipy_rv import fit_simple
        return fit_simple(self, data, *args, **kwds)

    def _pdf(self, x):
        return np.exp(-x)

    def _logpdf(self, x):
        return -x

    def _cdf(self, x):
        return -np.expm1(-x)

    def _sf(self, x):
        return np.exp(-x)

    def _logsf(self, x):
        return -x

    def _ppf(self, q):
        return -np.log1p(-q)

    def _isf(self, q):
        return -np.log(q)

    def _stats(self):
        return 1., 1., 2., 6.

    def _rvs(self, size=None, random_state=None):
        return random_state.standard_exponential(size)


class _gamma_gen(rv_continuous):
    def _fitstart(self, data):
        from _scipy_rv import fit_start
        centered = np.asarray(data) - np.mean(data)
        skew = np.mean(centered**3) / np.power(np.mean(centered**2), 1.5)
        return fit_start(self, data, (4 / (1e-8 + skew**2),))

    def fit(self, data, *args, **kwds):
        from _scipy_rv import fit_gamma
        return fit_gamma(self, data, *args, **kwds)

    def _entropy(self, a):
        if a < 250:
            return _sc.psi(a)*(1-a) + a + _sc.gammaln(a)
        return (.5*(1. + np.log(2*np.pi) + np.log(a)) - 1/(3*a)
                - a**-2./12 - a**-3./90 + a**-4./120)

    def _pdf(self, x, a):
        return np.exp(self._logpdf(x, a))

    def _logpdf(self, x, a):
        return _sc.xlogy(a - 1, x) - x - _sc.gammaln(a)

    def _cdf(self, x, a):
        return _sc.gammainc(a, x)

    def _sf(self, x, a):
        return _sc.gammaincc(a, x)

    def _ppf(self, q, a):
        return _sc.gammaincinv(a, q)

    def _isf(self, q, a):
        return _sc.gammainccinv(a, q)

    def _munp(self, n, a):
        return _sc.poch(a, n)

    def _stats(self, a):
        return a, a, 2 / np.sqrt(a), 6 / a

    def _rvs(self, a, size=None, random_state=None):
        if not hasattr(random_state, "standard_gamma"):
            raise _unsupported("gamma.rvs with this generator")
        return random_state.standard_gamma(a, size)


def _normal_logmass(a, b):
    # Reflect the right tail into the left before differencing log probabilities.
    x = _sc.log_ndtr(np.where(a > 0, -a, b))
    y = _sc.log_ndtr(np.where(a > 0, -b, a))
    with np.errstate(divide="ignore", invalid="ignore"):
        return np.where((a <= 0) & (b > 0), np.log1p(-_sc.ndtr(a) - _sc.ndtr(-b)),
                        x + np.log(-np.expm1(y - x)))


def _in_blocks(f, *arrs):
    """f's results on 1-D arrays, 2,000 elements at a time: it holds 1,000 points for each"""
    arrs = np.broadcast_arrays(*[np.atleast_1d(np.asarray(v, dtype=float)) for v in arrs])
    parts = [f(*[v[i:i + 2000] for v in arrs]) for i in range(0, max(arrs[0].size, 1), 2000)]
    return tuple([np.concatenate(p) for p in zip(*parts)])


class _truncnorm_gen(rv_continuous):
    def _fitstart(self, data):
        from _scipy_rv import fit_start
        return fit_start(self, data, (np.min(data), np.max(data)))

    def _entropy(self, a, b):
        # (log z cancels against the ends' a^2/2 far out in a tail)
        near = max(a, -b, 0.)
        if near > 3000:
            raise NotImplementedError("the entropy of truncnorm for these shapes isn't found to enough digits")
        z = float(_normal_logmass(np.array([float(a)]), np.array([float(b)]))[0])
        ends = [v * np.exp(norm._logpdf(v) - z) if np.isfinite(v) else 0. for v in (a, b)]
        return _LOG_SQRT_2PI + 0.5 + z + (ends[0] - ends[1]) / 2

    def _stats(self, a, b, moments="mvsk"):
        # Boundary terms in the first two moments, including infinite limits.
        pa, pb = self._pdf(a, a, b), self._pdf(b, a, b)
        mu = pa - pb
        with np.errstate(invalid="ignore"):
            var = 1 + (np.where(pa == 0, 0., (a-mu)*pa) - np.where(pb == 0, 0., (b-mu)*pb))
        if "s" not in moments and "k" not in moments:
            return mu, var, None, None

        # (these terms would cancel in the central moments on a narrow interval: they are the density's own, in units of
        # the interval's width)
        def shape(a, b):
            near, width, u, p = self._points(a, b)
            p = p / np.sum(p, axis=-1, keepdims=True)
            d = u - np.sum(u*p, axis=-1, keepdims=True)
            m2, m3, m4 = (np.sum(d**k*p, axis=-1) for k in (2, 3, 4))
            return np.where(a == -b, 0., m3 / m2**1.5), m4 / m2**2 - 3

        return mu, var, *_in_blocks(shape, a, b)

    def _points(self, a, b):
        """near, width, u, p: near is the interval's point of largest density, near + width*u points of it (on a last axis) and
        width*p their masses, for a density of 1 at near. Gauss's rule of 20 points on 50 parts of the interval, cut where the
        density is below the doubles."""
        near = np.where(a > 0, a, np.where(b < 0, b, 0.))
        far = 1490. / (np.hypot(near, 1490.**.5) + np.abs(near))  # (x**2/2 is larger by 745 there)
        lo, hi = np.maximum(a - near, -far), np.minimum(b - near, far)
        from numpy.polynomial.legendre import leggauss
        nodes, weights = leggauss(20)
        near, width, lo = near[:, None], (hi - lo)[:, None], lo[:, None]
        u = lo/width + ((np.arange(50)[:, None] + (nodes + 1) / 2) / 50).ravel()
        d = width*u
        return near, width, u, np.exp(-d*(near + d/2)) * np.tile(weights / 100, 50)

    def _shifted_moment(self, n, a, b, loc, scale):
        """the mean of (loc + scale*x)**n, summed as it is: the powers of loc, or the moments' own terms, would cancel"""
        def moment(a, b, loc, scale):
            near, width, u, p = self._points(a, b)
            p = p / np.sum(p, axis=-1, keepdims=True)
            # (an odd power: what is left of the interval without its part symmetric about 0)
            odd = (n % 2 == 1) & (loc == 0) & (a < 0) & (b > 0)
            fold = odd & (a != -b)
            half = np.ones((a.size, 1))
            if np.any(fold):
                c, e = np.minimum(-a, b)[fold], np.maximum(-a, b)[fold]
                near2, width2, u2, p2 = self._points(c, e)
                whole = width[fold] * np.sum(self._points(a[fold], b[fold])[3], axis=-1, keepdims=True)
                near[fold], width[fold], u[fold], p[fold] = near2, width2, u2, p2 * (width2/whole)
                half[fold] = np.exp(-c*c/4)[:, None]  # (twice: the density at c, for one of 1 at 0)
            y = (loc[:, None] + scale[:, None]*near) + scale[:, None]*width*u
            # (half the power on each side of the mass: x**n alone may be past the doubles)
            with np.errstate(over="ignore", invalid="ignore"):
                r = np.sum(np.where(p == 0, 0., half * y**(n//2) * p * (half * y**(n - n//2))), axis=-1)
            return np.where(fold & (-a > b), -r, np.where(odd & ~fold, 0., r)),

        return _in_blocks(moment, a, b, loc, scale)[0]

    def _ppf(self, q, a, b):
        from _scipy_rv import map_scalar
        left = a < 0
        x = _sc.log_ndtr(np.where(left, a, -b))
        mass = _normal_logmass(a, b)
        # Match the normal kernels used in the two terms when a < 0 < b.
        # Even a one-ulp shift can dominate the sum for q close to one.
        central = left & (b > 0)
        if np.any(central):
            from _scipy_rv import normal_left_logmass, normal_left_mass
            t = -a[central] * np.sqrt(.5)
            p = _sc.ndtr(a[central])
            tail = (t >= 1) & (t < 8)
            p[tail] = map_scalar(normal_left_mass, t[tail])
            near = a[central] >= -1
            p[near] = .5 * _sc.erfc(-a[central][near] / np.sqrt(2.))
            logp = x[central]
            logp[near] = np.log(p[near])
            scaled = ~near & (t < 8)
            logp[scaled] = map_scalar(normal_left_logmass, t[scaled])
            x[central] = logp
            mass[central] = np.log1p(-p - _sc.ndtr(-b[central]))
        y = np.where(left, np.log(q), np.log1p(-q)) + mass
        z = map_scalar(_sc._ndtri_exp, _sc.logsumexp([x, y], axis=0))
        return np.where(left, z, -z)

    def _isf(self, q, a, b):
        from _scipy_rv import map_scalar
        left = b < 0
        x = _sc.log_ndtr(np.where(left, b, -a))
        y = np.where(left, np.log(q), np.log1p(-q)) + _normal_logmass(a, b)
        # Real part of SciPy's complex logsumexp(x, y + pi*1j).
        # The imaginary component remains significant when exp(y-x) rounds to 1.
        r = np.exp(y - x)
        with np.errstate(divide="ignore", invalid="ignore"):
            logp = x + np.where(r < .5, np.log1p(-r), np.log(np.hypot(1 - r, r * _math.sin(_math.pi))))
        z = map_scalar(_sc._ndtri_exp, logp)
        return np.where(left, z, -z)

    def _argcheck(self, a, b):
        return a < b

    def _get_support(self, a, b):
        return a, b

    def _logpdf(self, x, a, b):
        return norm._logpdf(x) - _normal_logmass(a, b)

    def _pdf(self, x, a, b):
        return np.exp(self._logpdf(x, a, b))

    def _logcdf(self, x, a, b):
        mass = _normal_logmass(a, b)
        left = _normal_logmass(a, x) - mass
        right = _normal_logmass(x, b) - mass
        with np.errstate(divide="ignore", invalid="ignore"):
            return np.where(left > -.1, np.log1p(-np.exp(right)), left)

    def _logsf(self, x, a, b):
        return self._logcdf(-x, -b, -a)

    def _cdf(self, x, a, b):
        return np.exp(self._logcdf(x, a, b))

    def _sf(self, x, a, b):
        return np.exp(self._logsf(x, a, b))


class _hypergeom_gen(rv_discrete):
    def _entropy(self, M, n, N):
        lo, hi = self._get_support(M, n, N)
        return np.sum(_sc.entr(self.pmf(np.arange(lo, hi + 1), M, n, N)))

    def _logpmf(self, k, M, n, N):
        bad = M - n
        return (_sc.betaln(n+1, 1) + _sc.betaln(bad+1, 1) + _sc.betaln(M-N+1, N+1)
                - _sc.betaln(k+1, n-k+1) - _sc.betaln(N-k+1, bad-N+k+1) - _sc.betaln(M+1, 1))

    def _logtail(self, k, M, n, N, upper):
        from _scipy_rv import map_scalar

        def tail(x, total, good, draws):
            # Sum the smaller tail directly, using log1p for its complement.
            lo, hi = self._get_support(total, good, draws)
            d = (x + .5)*(total + .5) - (good - .5)*(draws - .5)
            right = d > 0 or (d == 0 and upper)
            # Only integer steps outside the support have zero mass in
            # the betaln formula. Fractional steps continue up to draws.
            end = hi if x == np.floor(x) else draws
            points = np.arange(x + 1, end + 1) if right else np.arange(lo, x + 1)
            logp = _sc.logsumexp(self._logpmf(points, total, good, draws))
            return logp if right == upper else np.log1p(-np.exp(logp))

        return map_scalar(tail, k, M, n, N)

    def _logcdf(self, k, M, n, N):
        return self._logtail(k, M, n, N, False)

    def _logsf(self, k, M, n, N):
        return self._logtail(k, M, n, N, True)

    def _get_support(self, M, n, N):
        return np.maximum(N - (M - n), 0), np.minimum(n, N)

    def _argcheck(self, M, n, N):
        return ((M > 0) & (n >= 0) & (N >= 0) & (n <= M) & (N <= M)
                & (M == np.floor(M)) & (n == np.floor(n)) & (N == np.floor(N)))

    def _evaluate(self, method, k, M, n, N):
        # Share Fisher's exact test's scalar hypergeometric probabilities.
        from _scipy_rv import map_scalar

        def evaluate(x, total, good, draws):
            # SciPy's hypergeometric cdf and sf reject fractional counts
            # inside the support, after subtracting loc.
            if x != int(x):
                return _NAN
            return method(int(x), int(total), int(good), int(draws))

        return map_scalar(evaluate, k, M, n, N)

    def _pmf(self, k, M, n, N):
        from _scipy_stats_py import _hypergeom_pmf
        return self._evaluate(_hypergeom_pmf, k, M, n, N)

    def _cdf(self, k, M, n, N):
        from _scipy_stats_py import _hypergeom_cdf
        return self._evaluate(_hypergeom_cdf, k, M, n, N)

    def _sf(self, k, M, n, N):
        from _scipy_stats_py import _hypergeom_sf
        return self._evaluate(_hypergeom_sf, k, M, n, N)

    def _stats(self, M, n, N):
        product = n * N * (M - N) * (M - n)
        with np.errstate(divide="ignore", invalid="ignore"):
            v = product / (M*M * (M - 1))
            skew = (M - 2*n) * (M - 2*N) * np.sqrt(M - 1) / ((M - 2) * np.sqrt(product))
            excess = (M*(M + 1) - 6*N*(M - N) - 6*n*(M - n)) * (M - 1) * M*M
            excess = (excess + 6*product*(5*M - 6)) / (product * (M - 2) * (M - 3))
        return n*N/M, v, skew, excess

    def _rvs(self, M, n, N, size=None, random_state=None):
        if not hasattr(random_state, "hypergeometric"):
            raise _unsupported("hypergeom.rvs with this generator")
        return random_state.hypergeometric(n.astype(np.int64), (M - n).astype(np.int64), N.astype(np.int64), size=size)


hypergeom = _hypergeom_gen(name="hypergeom")
uniform = _uniform_gen(a=0., b=1., name="uniform")
expon = _expon_gen(a=0., name="expon")
gamma = _gamma_gen(a=0., name="gamma")
truncnorm = _truncnorm_gen(name="truncnorm")


# ------------------------------------------------------------------ two-sided Kolmogorov-Smirnov

class _KSTwo(rv_continuous):
    _specialized = True
    name = "kstwo"
    shapes = ("n",)

    def _argcheck(self, n):
        return np.isfinite(n) & (n >= 1) & (n == np.floor(n))

    def _support(self, n):
        # (a frozen distribution gives its shapes as they were given)
        return 0.5/(np.asanyarray(n) if hasattr(n, "__iter__") else n), 1.

    def _breaks(self, *args):
        # the density is a polynomial between multiples of 1/(2n), the first ones the roughest
        return [j / (2. * float(args[0])) for j in range(1, 41)] if args else []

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


kstwo = _KSTwo(a=0., b=1.)
kstwobign = _KSTwoBigN(a=0.)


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
        # (Sagebrush: a compiled kernel, where that saves more than it costs to
        # load, whether it is loaded or not, so that a call gives the same
        # digits each time; without it, below)
        if self.n * (1500 + m * self.d) >= 3_000_000:
            found = None
            try:
                from _packs.modes_kde_meanshift import whitened
                found = whitened(data, x, self.weights, np.diag(self.cho_cov), log)
            except (ImportError, MemoryError, RuntimeError):
                pass
            if found is not None:
                return found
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


chisquare = _py("chisquare")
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


def wasserstein_distance(u_values, v_values, u_weights=None, v_weights=None):
    """The Wasserstein-1 (earth mover's) distance between two samples or weighted distributions on the line."""
    from _packs import convex_transport as _side
    return _side.wasserstein_distance(u_values, v_values, u_weights, v_weights)


def wasserstein_distance_nd(u_values, v_values, u_weights=None, v_weights=None):
    """The Wasserstein-1 distance, in the Euclidean norm, between two sets of points (rows), weighted or not."""
    from _packs import convex_transport as _side
    return _side.wasserstein_distance_nd(u_values, v_values, u_weights, v_weights)


def energy_distance(u_values, v_values, u_weights=None, v_weights=None):
    """The energy distance between two samples or weighted distributions on the line."""
    from _packs import convex_transport as _side
    return _side.energy_distance(u_values, v_values, u_weights, v_weights)


class _OrthoGroup:
    """Haar orthogonal samples by QR with a positive diagonal in R."""

    def rvs(self, dim, size=1, random_state=None):
        rng = np.random if random_state is None else random_state
        if isinstance(rng, (int, np.integer)):
            rng = np.random.RandomState(rng)
        shape = ((size,) if size > 1 else ()) + (dim, dim)
        q, r = np.linalg.qr(rng.standard_normal(shape))
        return q * np.sign(np.diagonal(r, axis1=-2, axis2=-1))[..., None, :]


ortho_group = _OrthoGroup()


# (the laws of _scipy_laws.py, _scipy_laws_more.py and _scipy_laws_discrete.py: each file is loaded when one of its laws is
# first asked for)
_LAWS = frozenset("""
alpha anglit arcsine betaprime bradford burr burr12 chi dgamma dweibull erlang exponpow exponweib fatiguelife fisk
foldcauchy foldnorm gengamma genhalflogistic genlogistic gennorm gibrat gompertz halfcauchy halfgennorm
halflogistic hypsecant invgamma invweibull johnsonsb johnsonsu kappa3 kappa4 laplace laplace_asymmetric levy_l
loggamma loglaplace loguniform lomax maxwell mielke moyal pareto powerlaw powerlognorm powernorm rdist reciprocal
semicircular skewcauchy trapezoid triang truncexpon truncpareto truncweibull_min weibull_max wrapcauchy
""".split())
_LAWS_MORE = frozenset("""
argus cosine crystalball dpareto_lognorm exponnorm gausshyper genexpon genhyperbolic geninvgauss invgauss irwinhall
jf_skew_t ksone landau ncf nct norminvgauss pearson3 recipinvgauss rel_breitwigner skewnorm vonmises vonmises_line wald
""".split())
_LAWS_DISCRETE = frozenset("""
bernoulli betabinom betanbinom boltzmann dlaplace logser nchypergeom_fisher nchypergeom_wallenius nhypergeom planck
poisson_binom skellam yulesimon zipf zipfian
""".split())


__all__ += sorted(_LAWS | _LAWS_MORE | _LAWS_DISCRETE)


def __dir__():
    return sorted(set(globals()) | _LAWS | _LAWS_MORE | _LAWS_DISCRETE)


def __getattr__(name):
    if name in _LAWS:
        import _scipy_laws
        globals()[name] = law = getattr(_scipy_laws, name)
        return law
    if name in _LAWS_MORE:
        import _scipy_laws_more
        globals()[name] = law = getattr(_scipy_laws_more, name)
        return law
    if name in _LAWS_DISCRETE:
        import _scipy_laws_discrete
        globals()[name] = law = getattr(_scipy_laws_discrete, name)
        return law
    # (the bootstrap's result and warning classes, from the statistics chunk when first asked for)
    if name == "FitError":
        from _scipy_rv import FitError
        return FitError
    if name in ("BootstrapResult", "DegenerateDataWarning", "ConstantInputWarning", "NearConstantInputWarning"):
        import _scipy_stats_py
        return getattr(_scipy_stats_py, name)
    msg = "module 'scipy.stats' has no attribute %r" % (name,)
    raise _missing(msg, name, __name__)



try:
    __import__("_not_yet").install(__name__)
except ImportError:  # (this file under CPython, loaded by path: no hook to install)
    pass
