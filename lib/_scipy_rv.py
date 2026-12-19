"""Numerical fallbacks for scipy.stats distributions (SciPy 1.18.1,
_distn_infrastructure.py, BSD 3-Clause, see NOTICE.md)."""
import math

import numpy as np


def shape_names(shapes, *methods):
    import inspect
    import keyword
    if shapes:
        if not isinstance(shapes, str):
            raise TypeError("shapes must be a string")
        names = shapes.replace(",", " ").split()
        for name in names:
            if not name.isascii() or not name.isidentifier() or keyword.iskeyword(name):
                raise SyntaxError("shapes must be valid python identifiers")
        if len(set(names)) != len(names) or set(names).intersection(("loc", "scale", "size", "moments", "self")):
            raise SyntaxError("duplicate argument in function definition")
        return names
    names = []
    for method in methods:
        params = list(inspect.signature(method).parameters.values())[1:]
        positional = [p.name for p in params if p.kind == p.POSITIONAL_OR_KEYWORD]
        if not positional:
            continue
        if any(p.default is not p.empty for p in params):
            raise TypeError("defaults are not allowed for shapes")
        if any(p.kind != p.POSITIONAL_OR_KEYWORD for p in params):
            raise TypeError("Shape arguments must be positional without defaults.")
        if names and names != positional:
            raise TypeError("Shape arguments are inconsistent.")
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
    m, v, s, k = (None,) * 4
    if 0 < n <= 4:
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
                    third = s * np.power(v, 1.5)
                    if i == 3:
                        return third + 3*m*v + m**3
                    if i == 4 and k is not None:
                        return (k + 3)*v*v + 4*m*third + 6*m*m*v + m**4
        return dist._munp(i, *args)

    result = scale**n * raw(n)
    if np.any(loc != 0):
        for i in range(n):
            result = result + math.comb(n, i) * loc**(n-i) * scale**i * raw(i)
    return result


def discrete_sum(dist, term, args, lo, hi, maxcount=1000, tolerance=1e-10, chunksize=32):
    """Sum outwards from the median, using SciPy's expect convergence options."""
    inc = dist.inc
    if chunksize <= 0 or inc <= 0:
        raise ValueError("chunksize and inc must be positive")
    if hi - lo <= chunksize:
        return np.sum(term(np.arange(lo, hi + 1, inc)))
    middle = min(hi, max(lo, dist._ppf(0.5, *args)))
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
        raise ValueError("Data below fixed location.")
    if dist.name == "uniform":
        if fscale is not None:
            if fscale < high - low:
                raise ValueError("Scale smaller than data range.")
            loc = low - (fscale - (high - low)) / 2
        scale = high - loc
    else:
        scale = np.mean(data) - loc
    return float(loc), float(scale if fscale is None else fscale)


def fit_start(dist, data):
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
        a, b = dist._support(*shapes)
        good = z[(a <= z) & (z <= b)]
        logp = np.broadcast_to(dist._logpdf(good, *shapes), good.shape)
        finite = logp[np.isfinite(logp)]
        penalty = (x.size - finite.size) * math.log(np.finfo(float).max) * 100
        return -np.sum(finite) + penalty + len(x)*np.log(scale)

    values = solver(objective, [params[i] for i in free], args=(data,), disp=0)
    result = restore(values)
    if not dist._argcheck(*result[:-2]) or result[-1] <= 0:
        raise RuntimeError("Optimization converged to invalid parameters.")
    return tuple(result)
