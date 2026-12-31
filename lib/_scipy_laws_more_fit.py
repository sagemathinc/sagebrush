# Adapted from SciPy 1.18.1, scipy/stats/_continuous_distns.py (BSD 3-Clause; Copyright (c) 2001-2002 Enthought, Inc. 2003,
# SciPy Developers; see NOTICE.md): the fit() methods of the laws in _scipy_laws_more.py that have formulas or equations of
# their own, as functions of the law; without censored data, which this library doesn't have.
import numpy as np
import scipy.special as sc
from _scipy_laws_fit import FitDataError, _check_fit_input_parameters, _general, root_scalar


def invgauss(self, data, *args, **kwds):
    if kwds.get("method", "mle").lower() == "mm":
        return _general(self, data, *args, **kwds)
    data, fshape_s, floc, fscale = _check_fit_input_parameters(self, data, args, kwds)
    if floc is None or fshape_s is not None:
        return _general(self, data, *args, **kwds)
    if np.any(data - floc < 0):
        raise FitDataError("invgauss", lower=0, upper=np.inf)
    # Evans, Hastings and Peacock, Statistical Distributions, 3rd ed. (2000), p. 121; their shape is mu times the scale
    data = data - floc
    fshape_n = np.mean(data)
    if fscale is None:
        fscale = len(data) / (np.sum(data ** -1 - fshape_n ** -1))
    return fshape_n / fscale, floc, fscale


def skewnorm(self, data, *args, **kwds):
    if kwds.pop("superfit", False):
        return _general(self, data, *args, **kwds)
    data, fa, floc, fscale = _check_fit_input_parameters(self, data, args, kwds)
    method = kwds.get("method", "mle").lower()

    def skew_d(d):  # skewness in terms of delta
        return (4 - np.pi) / 2 * ((d * np.sqrt(2 / np.pi)) ** 3 / (1 - 2 * d ** 2 / np.pi) ** (3 / 2))

    def d_skew(skew):  # delta in terms of skewness
        s_23 = np.abs(skew) ** (2 / 3)
        return np.sign(skew) * np.sqrt(np.pi / 2 * s_23 / (s_23 + ((4 - np.pi) / 2) ** (2 / 3)))

    if method == "mm":
        a, loc, scale = None, None, None
    else:
        a = args[0] if len(args) else None
        loc = kwds.pop("loc", None)
        scale = kwds.pop("scale", None)

    if fa is None and a is None:  # not fixed and no guess: by the skewness
        from scipy.stats import skew
        s = skew(data)
        if method == "mle":
            s = np.clip(s, -0.99, 0.99)
        else:
            s_max = skew_d(1)
            s = np.clip(s, -s_max, s_max)
        d = d_skew(s)
        with np.errstate(divide="ignore"):
            a = np.sqrt(np.divide(d ** 2, (1 - d ** 2))) * np.sign(s)
    else:
        a = fa if fa is not None else a
        d = a / np.sqrt(1 + a ** 2)

    if fscale is None and scale is None:
        scale = np.sqrt(np.var(data) / (1 - 2 * d ** 2 / np.pi))
    elif fscale is not None:
        scale = fscale

    if floc is None and loc is None:
        loc = np.mean(data) - scale * d * np.sqrt(2 / np.pi)
    elif floc is not None:
        loc = floc

    if method == "mm":
        return a, loc, scale
    # (the guesses may be the fixed values; no harm in passing them)
    return _general(self, data, a, loc=loc, scale=scale, **kwds)


def vonmises(self, data, *args, **kwds):
    if kwds.pop("superfit", False):
        return _general(self, data, *args, **kwds)
    data, fshape, floc, fscale = _check_fit_input_parameters(self, data, args, kwds)
    if self.a == -np.pi or kwds.get("method", "mle").lower() == "mm":
        return _general(self, data, *args, **kwds)

    data = np.mod(data, 2 * np.pi)

    def find_kappa(data, loc):
        # I1(kappa)/I0(kappa) = r, the mean of the cosines
        r = np.sum(np.cos(loc - data)) / len(data)
        if r == 1:
            # all observations are (almost) equal to the mean
            return 1e16
        elif r > 0:
            def solve_for_kappa(kappa):
                return sc.i1e(kappa) / sc.i0e(kappa) - r

            # bounds: D. E. Amos, Computation of modified Bessel functions and their ratios, Math. Comp. 28 (1973),
            # eqs. 11 and 16; where rounding breaks one, that one is the better answer
            lower_bound = r / (1 - r) / (1 + r)
            upper_bound = 2 * lower_bound
            if solve_for_kappa(lower_bound) >= 0:
                return lower_bound
            elif solve_for_kappa(upper_bound) <= 0:
                return upper_bound
            return root_scalar(solve_for_kappa, bracket=(lower_bound, upper_bound)).root
        # (a fixed loc far from the data: the likelihood is largest at kappa = 0, which is not allowed)
        return np.finfo(float).tiny

    # the circular mean solves the location's equation whatever kappa is
    loc = floc if floc is not None else np.arctan2(np.mean(np.sin(data)), np.mean(np.cos(data)))
    shape = fshape if fshape is not None else find_kappa(data, loc)
    loc = np.mod(loc + np.pi, 2 * np.pi) - np.pi  # in [-pi, pi]
    return shape, loc, 1  # the scale is not fitted


def rel_breitwigner(self, data, *args, **kwds):
    data, _, floc, fscale = _check_fit_input_parameters(self, data, args, kwds)
    if floc is None:
        return _general(self, data, *args, **kwds)
    if fscale is None:
        # the quartiles' distance is about the scale, the median about rho times it
        p25, p50, p75 = np.quantile(data - floc, [0.25, 0.5, 0.75])
        scale_0 = p75 - p25
        if not args:
            args = [p50 / scale_0]
        if "scale" not in kwds:
            kwds["scale"] = scale_0
    elif not args:
        args = [np.median(data - floc) / fscale]
    return _general(self, data, *args, **kwds)
