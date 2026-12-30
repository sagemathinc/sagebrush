"""Numerical fallbacks for scipy.stats distributions (SciPy 1.18.1,
_distn_infrastructure.py, BSD 3-Clause, see NOTICE.md)."""
import math

import numpy as np


def shape_names(shapes, *methods):
    import inspect
    import keyword
    reserved = ("loc", "scale", "size", "moments", "self")
    if shapes:
        if not isinstance(shapes, str):
            raise TypeError("shapes must be a string")
        names = shapes.replace(",", " ").split()
        for name in names:
            if not name.isascii() or not name.isidentifier() or keyword.iskeyword(name):
                raise SyntaxError("shapes must be valid python identifiers")
        if len(set(names)) != len(names) or set(names).intersection(reserved):
            raise SyntaxError("duplicate argument in function definition")
        return names
    names = []
    for method in methods:
        params = list(inspect.signature(method).parameters.values())[1:]
        positional = [p.name for p in params if p.kind in (p.POSITIONAL_ONLY, p.POSITIONAL_OR_KEYWORD)]
        if not positional:
            continue
        if any(p.default is not p.empty for p in params):
            raise TypeError("defaults are not allowed for shapes")
        if len(positional) != len(params):
            raise TypeError("Shape arguments must be positional without defaults.")
        if names and names != positional:
            raise TypeError("Shape arguments are inconsistent.")
        if set(positional).intersection(reserved):
            raise SyntaxError("duplicate argument in function definition")
        names = positional
    return names


def map_scalar(func, *args):
    arrays = np.broadcast_arrays(*args)
    if not arrays[0].ndim:
        return func(*(x[()] for x in arrays))
    out = np.empty(arrays[0].shape)
    for i, row in enumerate(zip(*(a.flat for a in arrays))):
        out.flat[i] = func(*row)
    return out


def complete_stats(dist, args, moments):
    """Fill only requested, missing statistics from raw moments."""
    m, v, s, k = dist._summary(moments, args)
    need_k = "k" in moments and k is None
    need_s = "s" in moments and s is None
    need_v = "v" in moments and v is None
    if m is None and ("m" in moments or need_v or need_s or need_k):
        m = np.asarray(dist._munp(1, *args), dtype=float)
    with np.errstate(invalid="ignore", divide="ignore"):
        if v is None and (need_v or need_s or need_k):
            v = np.where(np.isinf(m), np.inf, dist._munp(2, *args) - m*m)
        if need_s or need_k:
            third = ((-m*m - 3*v)*m + dist._munp(3, *args) if s is None else s * np.power(v, 1.5))
            if need_s:
                s = third / np.power(v, 1.5)
            if need_k:
                fourth = ((-m*m - 6*v)*m - 4*third)*m + dist._munp(4, *args)
                k = fourth / np.square(v) - 3.
    return m, v, s, k


def shifted_moment(dist, n, args, loc, scale):
    if n and hasattr(dist, "_shifted_moment"):
        return dist._shifted_moment(n, *args, loc, scale)
    m, v, s, k = (None,) * 4
    if 0 < n <= 4 and not dist._own_moments:
        m, v, s, k = dist._summary(("", "m", "v", "vs", "mvsk")[n], args)

    def raw(i):
        if i == 0:
            return 1.
        if m is not None:
            if i == 1:
                return m
            if v is not None:
                if i == 2:
                    return v + m*m
                if s is not None:
                    # (a law on one point has no skewness and no kurtosis, and nothing about its mean)
                    point = v == 0
                    third = np.where(point, 0., s * np.power(v, 1.5))
                    if i == 3:
                        return third + 3*m*v + m**3
                    if i == 4 and k is not None:
                        return np.where(point, 0., (k + 3)*v*v) + 4*m*third + 6*m*m*v + m**4
        return dist._munp(i, *args)

    top = raw(n)
    result = scale**n * top
    if np.any(loc != 0):
        for i in range(n):
            result = result + math.comb(n, i) * loc**(n-i) * scale**i * raw(i)
    # (an infinite moment is so wherever the law is moved, though its lower ones may be infinite of the other sign beside loc)
    return np.where(np.isinf(top), top, result)


def discrete_sum(dist, term, args, lo, hi, maxcount=1000, tolerance=1e-10, chunksize=32):
    """Sum outwards from the median, using SciPy's expect convergence options."""
    inc = dist.inc
    if chunksize <= 0 or inc <= 0:
        raise ValueError("chunksize and inc must be positive")
    if hi - lo <= chunksize:
        return np.sum(term(np.arange(lo, hi + 1, inc)))
    middle = min(hi, max(lo, dist.ppf(0.5, *args)))
    count, total = 0, 0.
    for start, stop, step in ((middle, hi + 1, inc), (middle - 1, lo - 1, -inc)):
        while (stop - start) * step > 0:
            end = start + chunksize * step
            x = np.arange(start, min(stop, end) if step > 0 else max(stop, end), step)
            delta = np.sum(term(x))
            total += delta
            count += x.size
            if abs(delta) < tolerance * x.size:
                break
            if count > maxcount:
                import warnings
                warnings.warn("expect(): sum did not converge", RuntimeWarning)
                return total
            start = end
    return total


def whole_sum(dist, term, args):
    """The sum of term over the support of a law whose chances fall faster than every power, outwards from the median until
    nothing is added.  It ends for sure: at the support's end, or where the chances themselves are 0 in floats."""
    lo, hi = dist._support(*args)
    middle = float(min(hi, max(lo, dist.ppf(0.5, *args))))
    total = size_of_all = 0.
    for start, stop, step in ((middle, hi, dist.inc), (middle - dist.inc, lo, -dist.inc)):
        size = 256
        while (stop - start) * step >= 0:
            x = start + step * np.arange(min(size, (stop - start) // step + 1))
            v = term(x)
            total += np.sum(v)
            added = np.sum(np.abs(v))
            size_of_all += added
            # (a term may be 0 where the chance is not, as in a mean about 0; and a nan or an inf stays one)
            if not np.isfinite(total) or 0 < added <= 1e-17 * size_of_all or added == 0 and not np.any(dist.pmf(x, *args)):
                break
            start += step * len(x)
            size = min(2 * size, 1 << 18)
    return total


def powers_entropy(logp, args, start, power, r):
    """The entropy of a law on start, start + 1, ... with the chances exp(logp(k)), smooth as k^power is and in the end like
    k^(-1 - r): the first terms one by one, the rest as their integral, in log k, by the midpoint rule with its first correction.
    Both loops end by counting: the first at n, the second at u = 600."""
    n = max(5000, 400 * math.ceil(power))
    total, first, size = 0., start, 512
    while first <= n:
        w = logp(np.arange(float(first), min(first + size, n + 1)), *args)
        delta = np.sum((-np.exp(w) * w)[::-1])
        total += delta
        # (not before the law's bulk, where the chances still grow)
        if total and delta <= 1e-17 * total and w[-1] <= w[0]:
            return total
        first, size = first + size, min(2 * size, 1 << 18)
    w = logp(np.array([n, n + 1.]), *args)
    total += np.diff(-np.exp(w) * w)[0] / 24
    t, c = np.polynomial.legendre.leggauss(20)
    u, half = math.log(n + 0.5), min(0.25, 2 / math.sqrt(power + 1))
    while u < 600:
        v = u + half + half * t
        w = logp(np.exp(v), *args)
        delta = half * np.sum(c * -w * np.exp(w + v))
        total += delta
        u += 2 * half
        if total and delta <= 1e-17 * total and w[-1] + v[-1] <= w[0] + v[0]:
            return total
    # (from here on the power itself, C e^(-(1 + r) u))
    here = logp(np.array([math.exp(u)]), *args)[0]
    return total + math.exp(here + u) * ((1 - here) / r + 1 / r / r)


def factorial_powers(n):
    """Stirling's numbers of the second kind, x^n as a sum of falling factorials."""
    row = [1]
    for _ in range(n):
        row = [(row[k - 1] if k else 0) + (k * row[k] if k < len(row) else 0) for k in range(len(row) + 1)]
    return row


def geometric_moment(n, a):
    """E K^n where K = k has the chance (1 - e^-a) e^(-a k), k = 0, 1, ...: its falling factorial of order i has the mean i! (e^a - 1)^-i."""
    total, term = 0., 1.
    with np.errstate(over="ignore"):
        q = 1 / np.expm1(a)
    for i, c in enumerate(factorial_powers(n)):
        total = total + c * term
        term = term * (i + 1) * q
    return total


def fit_simple(dist, data, *args, floc=None, fscale=None, method="MLE", **kwds):
    """Closed-form MLE for uniform and exponential samples."""
    if method.lower() == "mm":
        if floc is not None:
            kwds["floc"] = floc
        if fscale is not None:
            kwds["fscale"] = fscale
        return fit(dist, data, *args, method=method, **kwds)
    if args or set(kwds) - {"loc", "scale", "optimizer"}:
        raise TypeError("Unexpected fit arguments.")
    if floc is not None and fscale is not None:
        raise ValueError("All parameters fixed. There is nothing to optimize.")
    data = np.asarray(data)
    if not np.all(np.isfinite(data)):
        raise ValueError("The data contains non-finite values.")
    low, high = np.min(data), np.max(data)
    loc = low if floc is None else floc
    if loc > low:
        raise FitDataError(dist.name, loc, high if dist.name == "uniform" else np.inf)
    if dist.name == "uniform":
        if fscale is not None:
            if fscale < high - low:
                raise FitUniformFixedScaleDataError(high - low, fscale)
            loc = low - (fscale - (high - low)) / 2
        scale = high - loc
    else:
        scale = np.mean(data) - loc
    return float(loc), float(scale if fscale is None else fscale)


class FitDataError(ValueError):
    def __init__(self, distr, lower, upper):
        super().__init__("Invalid values in `data`.  Maximum likelihood "
                         f"estimation with {distr!r} requires that {lower!r} < "
                         f"(x - loc)/scale  < {upper!r} for each x in `data`.")


class FitUniformFixedScaleDataError(FitDataError):
    def __init__(self, ptp, fscale):
        ValueError.__init__(self, "Invalid values in `data`.  Maximum likelihood estimation with the uniform "
                            "distribution and fixed scale requires that np.ptp(data) <= fscale, but "
                            f"np.ptp(data) = {ptp} and fscale = {fscale}.")


class FitError(RuntimeError):
    """An error condition when fitting a distribution to data (scipy.stats.FitError)"""
    def __init__(self, msg=None):
        self.args = ("An error occurred when fitting a distribution to data." if msg is None else msg,)


def fit_gamma(dist, data, *args, floc=None, fscale=None, method="MLE", **kwds):
    """Gamma MLE and method of moments (SciPy's _continuous_distns.py)."""
    from scipy import optimize, special
    if floc is None and method.lower() != "mm":
        if fscale is not None:
            kwds["fscale"] = fscale
        return fit(dist, data, *args, method=method, **kwds)
    keys = [key for key in ("f0", "fa", "fix_a") if key in kwds]
    if len(keys) > 1:
        raise ValueError("fit method got multiple keyword arguments to specify the same fixed parameter: "
                         + ", ".join(keys))
    a = kwds.pop(keys[0]) if keys else None
    for key in ("loc", "scale", "optimizer"):
        kwds.pop(key, None)
    if kwds:
        raise TypeError("Unknown arguments: %s." % kwds)
    if a is not None and floc is not None and fscale is not None:
        raise ValueError("All parameters fixed. There is nothing to optimize.")
    data = np.asarray(data)
    if not np.all(np.isfinite(data)):
        raise ValueError("The data contains non-finite values.")
    if method.lower() == "mm":
        m1, m2 = np.mean(data), np.var(data)
        loc, scale = floc, fscale
        if a is None and loc is None and scale is None:
            scale = np.mean((data - m1)**3) / (2 * m2)
        if loc is None and scale is None:
            scale = np.sqrt(m2 / a)
        if a is None and scale is None:
            scale = m2 / (m1 - loc)
        if a is None and loc is None:
            a = m2 / scale**2
        if a is None:
            a = (m1 - loc) / scale
        if loc is None:
            loc = m1 - a * scale
        if scale is None:
            scale = (m1 - loc) / a
        return a, loc, scale

    if np.any(data <= floc):
        raise FitDataError("gamma", floc, np.inf)
    if floc != 0:
        data = data - floc
    mean = np.mean(data)
    if fscale is None:
        if a is None:
            s = np.log(mean) - np.mean(np.log(data))
            estimate = (3-s + np.sqrt((s-3)**2 + 24*s)) / (12*s)
            a = optimize.brentq(lambda x: np.log(x) - special.digamma(x) - s,
                                estimate * .6, estimate * 1.4, disp=False)
        return a, floc, mean / a

    # Invert digamma on the positive axis. Its monotonicity and
    # psi(x) < log(x) < psi(x+1) give a bracket [exp(y), exp(y)+1].
    y = np.mean(np.log(data)) - np.log(fscale)
    if not np.isfinite(y):
        raise RuntimeError(f"_digammainv: fsolve failed, y = {y!r}")
    lo = np.exp(y)
    a = optimize.brentq(lambda x: special.digamma(x) - y, max(lo, np.finfo(float).tiny),
                        lo + 1., xtol=np.finfo(float).tiny)
    return np.float64(a), floc, fscale


def fit_start(dist, data, shapes=None):
    if shapes is None:
        shapes = (1.,) * dist.numargs
    loc, scale = dist.fit_loc_scale(data, *shapes)
    a, b = dist._support(*shapes)
    low, high = np.min(data), np.max(data)
    if b > a and not (loc + a * scale < low and high < loc + b * scale):
        margin = .1 * (high - low)
        if np.isfinite(b - a):
            loc, scale = low - a - margin, (high - low + 2 * margin) / (b - a)
        elif np.isfinite(a):
            loc, scale = low - a - margin, 1.
        else:
            loc, scale = high - b + margin, 1.
    return shapes + (loc, scale)


def fit(dist, data, *args, **kwds):
    """Generic uncensored MLE and method of moments, using scipy.optimize.fmin."""
    from scipy import optimize
    data = np.asarray(data).ravel()
    if not np.all(np.isfinite(data)):
        raise ValueError("The data contains non-finite values.")
    if len(args) > dist.numargs:
        raise TypeError("Too many input arguments.")
    if len(args) < dist.numargs or "loc" not in kwds or "scale" not in kwds:
        defaults = dist._fitstart(data)
    else:
        defaults = (None,) * (dist.numargs + 2)
    params = list(args) + list(defaults[len(args):-2])
    params.extend([kwds.pop("loc", defaults[-2]), kwds.pop("scale", defaults[-1])])
    free = []
    for i, name in enumerate(dist._names + ("loc", "scale")):
        keys = ["f" + name]
        if i < dist.numargs:
            keys.extend(["f%d" % i, "fix_" + name])
        fixed = [kwds.pop(key) for key in keys if key in kwds]
        if len(fixed) > 1:
            raise ValueError("Multiple fixed values for " + name)
        if fixed:
            params[i] = fixed[0]
        else:
            free.append(i)
    if not free:
        raise ValueError("All parameters fixed. There is nothing to optimize.")
    method = kwds.pop("method", "mle").lower()
    if method not in ("mle", "mm"):
        raise ValueError("Unknown fit method: " + method)
    solver = kwds.pop("optimizer", optimize.fmin)
    if isinstance(solver, str):
        if not solver.startswith("fmin_"):
            solver = "fmin_" + solver
        solver = getattr(optimize, solver, None)
        if solver is None:
            raise ValueError("Invalid optimizer")
    if kwds:
        raise TypeError("Unknown arguments: %s." % kwds)
    if method == "mm":
        target = np.array([np.sum(data**i / len(data)) for i in range(1, len(free) + 1)])

    def restore(values):
        result = params.copy()
        for i, v in zip(free, values):
            result[i] = v
        return result

    def objective(values, x):
        *shapes, loc, scale = restore(values)
        if not dist._argcheck(*shapes) or scale <= 0:
            return np.inf
        if method == "mm":
            moments = np.array([dist.moment(i, *shapes, loc=loc, scale=scale) for i in range(1, len(free) + 1)])
            if np.any(np.isnan(moments)):
                raise ValueError("Method of moments encountered a non-finite distribution moment.")
            return np.sum(((target - moments) / np.maximum(np.abs(target), 1e-8))**2)
        z = (x - loc) / scale
        good = z[dist._support_mask(z, *shapes)]
        logp = np.broadcast_to(dist._logpdf(good, *shapes), good.shape)
        finite = logp[np.isfinite(logp)]
        penalty = (x.size - finite.size) * math.log(np.finfo(float).max) * 100
        return -np.sum(finite) + penalty + len(x)*np.log(scale)

    values = solver(objective, [params[i] for i in free], args=(data,), disp=0)
    result = restore(values)
    if method == "mm" and not np.isfinite(objective(values, data)):
        raise FitError("Optimization failed: either a data moment or fitted distribution moment is non-finite.")
    if not dist._argcheck(*result[:-2]) or result[-1] <= 0:
        raise FitError("Optimization converged to parameters that are outside the range allowed by the distribution.")
    return tuple(result)


# When the truncated interval crosses zero, log(Phi(a)) and log of the
# interval mass nearly cancel in the inverse CDF at q near 1. Reproduce
# the rounding of SciPy's two different normal probability kernels here.
# Cephes erfc, 1 <= x < 8 (xsf/cephes/ndtr.h, BSD 3-Clause).
_ERFC_P = (2.46196981473530512524E-10, 5.64189564831068821977E-1, 7.46321056442269912687,
           4.86371970985681366614E1, 1.96520832956077098242E2, 5.26445194995477358631E2,
           9.34528527171957607540E2, 1.02755188689515710272E3, 5.57535335369399327526E2)
_ERFC_Q = (1.32281951154744992508E1, 8.67072140885989742329E1, 3.54937778887819891062E2,
           9.75708501743205489753E2, 1.82390916687909736289E3, 2.24633760818710981792E3,
           1.65666309194161350182E3, 5.57535340817727675546E2)


def normal_left_mass(t):
    from scipy import special
    return .5 * math.exp(-t*t) * special._polevl(t, _ERFC_P) / special._p1evl(t, _ERFC_Q)


# Midpoints of Faddeeva's erfcx intervals for 1/sqrt(2) < t < 8.
# Generated with mpmath at 50 digits: for i in range(33, 85),
# t = 400/(mp.mpf(i)+.5)-4, float(mp.exp(t*t)*mp.erfc(t)).
_ERFCX_CENTERS = (
    0.07050336551333886, 0.0736641140379446, 0.07691579242081956, 0.08026207557809462,
    0.08370682200898036, 0.08725408428446171, 0.09090812018217274, 0.09467340450807549,
    0.09855464164800445, 0.1025567788947009, 0.10668502059865094, 0.11094484319386444,
    0.11534201115268805, 0.11988259392684095, 0.12457298393509812, 0.12941991566142438,
    0.13443048593088697, 0.13961217543434562, 0.144972871576738, 0.15052089272774619,
    0.1562650139577461, 0.16221449434620738, 0.1683791059541213, 0.1747691645565937,
    0.18139556223643702, 0.18826980194443665, 0.19540403413693969, 0.20281109560651886,
    0.21050455062669335, 0.21849873453703333, 0.2268087999004323, 0.23545076536988704,
    0.24444156740777434, 0.25379911500634267, 0.26354234756393613, 0.27369129607732345,
    0.28426714781640317, 0.2952923146534852, 0.3067905052252884, 0.3187868011117332,
    0.33130773722152623, 0.34438138658041334, 0.35803744972380175, 0.37230734890119727,
    0.3872243273055545, 0.4028235535461694, 0.4191422315891379, 0.43621971639463786,
    0.4540976354853433, 0.4728200166851233, 0.4924334222717984, 0.5129870897920926,
)


def normal_left_logmass(t):
    # Expand erfcx about the midpoint, using f'(x) = 2*x*f(x) - 2/sqrt(pi).
    # Keep the offset in the transformed coordinate until the last division.
    y = 400 / (4 + t)
    i = int(y)
    z = i + .5
    x = 400/z - 4
    dx = 400*(z-y)/(y*z)
    f = _ERFCX_CENTERS[i-33]
    coeff = [f, 2*x*f - 2/math.sqrt(math.pi)]
    for j in range(2, 10):
        coeff.append(2*(x*coeff[-1] + coeff[-2])/j)
    value = 0.
    for c in reversed(coeff):
        value = value*dx + c
    return math.log(value/2) - t*t
