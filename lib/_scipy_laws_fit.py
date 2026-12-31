# Adapted from SciPy 1.18.1, scipy/stats/_continuous_distns.py and _distn_infrastructure.py (BSD 3-Clause; Copyright (c)
# 2001-2002 Enthought, Inc. 2003, SciPy Developers; see NOTICE.md): the fit() methods of the laws in _scipy_laws.py that have
# formulas or equations of their own, as functions of the law; without censored data, which this library doesn't have.
import numpy as np
import scipy.special as sc
from scipy import optimize
from _scipy_rv import FitDataError, fit as _general


class _NoValue(Exception):
    pass


class root_scalar:
    # (scipy.optimize.root_scalar with a bracket: brentq)
    def __init__(self, f, args=(), bracket=None):
        # (SciPy's: where the function has no value the search ends there, not converged)
        at = [np.nan]

        def seen(x, *args):
            at[0] = x
            y = f(x, *args)
            if y != y:
                raise _NoValue
            return y
        try:
            self.root, info = optimize.brentq(seen, *bracket, args=args, full_output=True, disp=False)
            self.converged = info.converged
        except _NoValue:
            self.root, self.converged = at[0], False


def _penalized(dist, theta, x):
    # the negative log-likelihood, with SciPy's penalty for each point outside the support
    *shapes, loc, scale = theta
    if not dist._argcheck(*shapes) or scale <= 0:
        return np.inf
    z = (x - loc) / scale
    logp = dist._logpdf(z[dist._support_mask(z, *shapes)], *shapes)
    logp = logp[np.isfinite(logp)]
    return -np.sum(logp) + (x.size - logp.size) * np.log(np.finfo(float).max) * 100 + len(x) * np.log(scale)


def _get_fixed_fit_value(kwds, names):
    """
    Given names such as ``['f0', 'fa', 'fix_a']``, check that there is
    at most one non-None value in `kwds` associated with those names.
    Return that value, or None if none of the names occur in `kwds`.
    As a side effect, all occurrences of those names in `kwds` are
    removed.
    """
    vals = [(name, kwds.pop(name)) for name in names if name in kwds]
    if len(vals) > 1:
        repeated = [name for name, val in vals]
        raise ValueError("fit method got multiple keyword arguments to "
                         "specify the same fixed parameter: " +
                         ', '.join(repeated))
    return vals[0][1] if vals else None


def _check_fit_input_parameters(dist, data, args, kwds):
    data = np.asarray(data)

    floc = kwds.get('floc', None)
    fscale = kwds.get('fscale', None)

    num_shapes = len(dist.shapes.split(",")) if dist.shapes else 0
    fshape_keys = []
    fshapes = []

    # user has many options for fixing the shape, so here we standardize it
    # into 'f' + the number of the shape.
    # Adapted from `_reduce_func` in `_distn_infrastructure.py`:
    if dist.shapes:
        shapes = dist.shapes.replace(',', ' ').split()
        for j, s in enumerate(shapes):
            key = 'f' + str(j)
            names = [key, 'f' + s, 'fix_' + s]
            val = _get_fixed_fit_value(kwds, names)
            fshape_keys.append(key)
            fshapes.append(val)
            if val is not None:
                kwds[key] = val

    # determine if there are any unknown arguments in kwds
    known_keys = {'loc', 'scale', 'optimizer', 'method',
                  'floc', 'fscale', *fshape_keys}
    unknown_keys = set(kwds).difference(known_keys)
    if unknown_keys:
        raise TypeError(f"Unknown keyword arguments: {unknown_keys}.")

    if len(args) > num_shapes:
        raise TypeError("Too many positional arguments.")

    if None not in {floc, fscale, *fshapes}:
        # This check is for consistency with `rv_continuous.fit`.
        # Without this check, this function would just return the
        # parameters that were given.
        raise RuntimeError("All parameters fixed. There is nothing to "
                           "optimize.")

    if not np.isfinite(data).all():
        raise ValueError("The data contains non-finite values.")

    return (data, *fshapes, floc, fscale)


def halfcauchy(self, data, *args, **kwds):
    data, floc, fscale = _check_fit_input_parameters(self, data,
                                                     args, kwds)

    # location is independent from the scale
    data_min = np.min(data)
    if floc is not None:
        if data_min < floc:
            # There are values that are less than the specified loc.
            raise FitDataError("halfcauchy", lower=floc, upper=np.inf)
        loc = floc
    else:
        # if not provided, location MLE is the minimal data point
        loc = data_min

    # find scale
    def find_scale(loc, data):
        shifted_data = data - loc
        n = data.size
        shifted_data_squared = np.square(shifted_data)

        def fun_to_solve(scale):
            denominator = scale**2 + shifted_data_squared
            return 2 * np.sum(shifted_data_squared/denominator) - n

        small = np.finfo(float).tiny**0.5  # avoid underflow
        res = root_scalar(fun_to_solve, bracket=(small, np.max(shifted_data)))
        return res.root

    if fscale is not None:
        scale = fscale
    else:
        scale = find_scale(loc, data)

    return loc, scale


def halflogistic(self, data, *args, **kwds):
    data, floc, fscale = _check_fit_input_parameters(self, data,
                                                     args, kwds)

    def find_scale(data, loc):
        # scale is solution to a fix point problem ([1] 2.6)
        # use approximate MLE as starting point ([1] 3.1)
        n_observations = data.shape[0]
        sorted_data = np.sort(data, axis=0)
        p = np.arange(1, n_observations + 1)/(n_observations + 1)
        q = 1 - p
        pp1 = 1 + p
        alpha = p - 0.5 * q * pp1 * np.log(pp1 / q)
        beta = 0.5 * q * pp1
        sorted_data = sorted_data - loc
        B = 2 * np.sum(alpha[1:] * sorted_data[1:])
        C = 2 * np.sum(beta[1:] * sorted_data[1:]**2)
        # starting guess
        scale = ((B + np.sqrt(B**2 + 8 * n_observations * C))
                /(4 * n_observations))

        # relative tolerance of fix point iterator
        rtol = 1e-8
        relative_residual = 1
        shifted_mean = sorted_data.mean()  # y_mean - y_min

        # find fix point by repeated application of eq. (2.6)
        # simplify as
        # exp(-x) / (1 + exp(-x)) = 1 / (1 + exp(x))
        #                         = expit(-x))
        while relative_residual > rtol:
            sum_term = sorted_data * sc.expit(-sorted_data/scale)
            scale_new = shifted_mean - 2/n_observations * sum_term.sum()
            relative_residual = abs((scale - scale_new)/scale)
            scale = scale_new
        return scale

    # location is independent from the scale
    data_min = np.min(data)
    if floc is not None:
        if data_min < floc:
            # There are values that are less than the specified loc.
            raise FitDataError("halflogistic", lower=floc, upper=np.inf)
        loc = floc
    else:
        # if not provided, location MLE is the minimal data point
        loc = data_min

    # scale depends on location
    scale = fscale if fscale is not None else find_scale(data, loc)

    return loc, scale


def laplace(self, data, *args, **kwds):
    data, floc, fscale = _check_fit_input_parameters(self, data,
                                                     args, kwds)

    # Source: Statistical Distributions, 3rd Edition. Evans, Hastings,
    # and Peacock (2000), Page 124

    if floc is None:
        floc = np.median(data)

    if fscale is None:
        fscale = (np.sum(np.abs(data - floc))) / len(data)

    return floc, fscale


def loglaplace(self, data, *args, **kwds):
    data, fc, floc, fscale = _check_fit_input_parameters(self, data,
                                                         args, kwds)

    # Specialize MLE only when location is known.
    if floc is None:
        return _general(self, data, *args, **kwds)

    # Raise an error if any observation has zero likelihood.
    if np.any(data <= floc):
        raise FitDataError("loglaplace", lower=floc, upper=np.inf)

    # Remove location from data.
    if floc != 0:
        data = data - floc

    # When location is zero, the log-Laplace distribution is related to
    # the Laplace distribution in that if X ~ Laplace(loc=a, scale=b),
    # then Y = exp(X) ~ LogLaplace(c=1/b, loc=0, scale=exp(a)).  It can
    # be shown that the MLE for Y is the same as the MLE for X = ln(Y).
    # Therefore, we use the formulas from laplace.fit() and transform
    # the result back into log-laplace's parameter space.
    y = np.log(data)
    a = np.log(fscale) if fscale is not None else np.median(y)
    b = 1/fc if fc is not None else np.sum(np.abs(y - a)) / len(y)
    loc = floc
    scale = np.exp(a) if fscale is None else fscale
    c = 1 / b if fc is None else fc
    return c, loc, scale


def pareto(self, data, *args, **kwds):
    parameters = _check_fit_input_parameters(self, data, args, kwds)
    data, fshape, floc, fscale = parameters

    # ensure that any fixed parameters don't violate constraints of the
    # distribution before continuing.
    if floc is not None and np.min(data) - floc < (fscale or 0):
        raise FitDataError("pareto", lower=1, upper=np.inf)

    ndata = data.shape[0]

    def get_shape(scale, location):
        # The first-order necessary condition on `shape` can be solved in
        # closed form
        return ndata / np.sum(np.log((data - location) / scale))

    if floc is fscale is None:
        # The support of the distribution is `(x - loc)/scale > 0`.
        # The method of Lagrange multipliers turns this constraint
        # into an equation that can be solved numerically.
        # See gh-12545 for details.

        def dL_dScale(shape, scale):
            # The partial derivative of the log-likelihood function w.r.t.
            # the scale.
            return ndata * shape / scale

        def dL_dLocation(shape, location):
            # The partial derivative of the log-likelihood function w.r.t.
            # the location.
            return (shape + 1) * np.sum(1 / (data - location))

        def fun_to_solve(scale):
            # optimize the scale by setting the partial derivatives
            # w.r.t. location and scale equal and solving.
            location = np.min(data) - scale
            shape = fshape or get_shape(scale, location)
            return dL_dLocation(shape, location) - dL_dScale(shape, scale)

        def interval_contains_root(lbrack, rbrack):
            # return true if the signs disagree.
            return (np.sign(fun_to_solve(lbrack)) !=
                    np.sign(fun_to_solve(rbrack)))

        # set brackets for `root_scalar` to use when optimizing over the
        # scale such that a root is likely between them. Use user supplied
        # guess or default 1.
        brack_start = float(kwds.get('scale', 1))
        lbrack, rbrack = brack_start / 2, brack_start * 2
        # if a root is not between the brackets, iteratively expand them
        # until they include a sign change, checking after each bracket is
        # modified.
        while (not interval_contains_root(lbrack, rbrack)
               and (lbrack > 0 or rbrack < np.inf)):
            lbrack /= 2
            rbrack *= 2
        res = root_scalar(fun_to_solve, bracket=[lbrack, rbrack])
        if res.converged:
            scale = res.root
            loc = np.min(data) - scale
            shape = fshape or get_shape(scale, loc)

            # The Pareto distribution requires that its parameters satisfy
            # the condition `fscale + floc <= min(data)`. However, to
            # avoid numerical issues, we require that `fscale + floc`
            # is strictly less than `min(data)`. If this condition
            # is not satisfied, reduce the scale with `np.nextafter` to
            # ensure that data does not fall outside of the support.
            if not (scale + loc) < np.min(data):
                scale = np.min(data) - loc
                scale = np.nextafter(scale, 0)
            return shape, loc, scale
        else:
            return _general(self, data, **kwds)
    elif floc is None:
        loc = np.min(data) - fscale
    else:
        loc = floc
    # Source: Evans, Hastings, and Peacock (2000), Statistical
    # Distributions, 3rd. Ed., John Wiley and Sons. Page 149.
    scale = fscale or np.min(data) - loc
    shape = fshape or get_shape(scale, loc)
    return shape, loc, scale


def powerlaw(self, data, *args, **kwds):
    # Summary of the strategy:
    #
    # 1) If the scale and location are fixed, return the shape according
    #    to a formula.
    #
    # 2) If the scale is fixed, there are two possibilities for the other
    #    parameters - one corresponding with shape less than one, and
    #    another with shape greater than one. Calculate both, and return
    #    whichever has the better log-likelihood.
    #
    # At this point, the scale is known to be free.
    #
    # 3) If the location is fixed, return the scale and shape according to
    #    formulas (or, if the shape is fixed, the fixed shape).
    #
    # At this point, the location and scale are both free. There are
    # separate equations depending on whether the shape is less than one or
    # greater than one.
    #
    # 4a) If the shape is less than one, there are formulas for shape,
    #     location, and scale.
    # 4b) If the shape is greater than one, there are formulas for shape
    #     and scale, but there is a condition for location to be solved
    #     numerically.
    #
    # If the shape is fixed and less than one, we use 4a.
    # If the shape is fixed and greater than one, we use 4b.
    # If the shape is also free, we calculate fits using both 4a and 4b
    # and choose the one that results a better log-likelihood.
    #
    # In many cases, the use of `np.nextafter` is used to avoid numerical
    # issues.
    if len(np.unique(data)) == 1:
        return _general(self, data, *args, **kwds)

    data, fshape, floc, fscale = _check_fit_input_parameters(self, data,
                                                             args, kwds)

    # ensure that any fixed parameters don't violate constraints of the
    # distribution before continuing. The support of the distribution
    # is `0 < (x - loc)/scale < 1`.
    if floc is not None:
        if not data.min() > floc:
            raise FitDataError('powerlaw', 0, 1)
        if fscale is not None and not data.max() <= floc + fscale:
            raise FitDataError('powerlaw', 0, 1)

    if fscale is not None:
        if fscale <= 0:
            raise ValueError("Negative or zero `fscale` is outside the "
                             "range allowed by the distribution.")
        if fscale <= np.ptp(data):
            msg = "`fscale` must be greater than the range of data."
            raise ValueError(msg)

    def get_shape(data, loc, scale):
        # The first-order necessary condition on `shape` can be solved in
        # closed form. It can be used no matter the assumption of the
        # value of the shape.
        N = len(data)
        return - N / (np.sum(np.log(data - loc)) - N*np.log(scale))

    def get_scale(data, loc):
        # analytical solution for `scale` based on the location.
        # It can be used no matter the assumption of the value of the
        # shape.
        return data.max() - loc

    # 1) The location and scale are both fixed. Analytically determine the
    # shape.
    if fscale is not None and floc is not None:
        return get_shape(data, floc, fscale), floc, fscale

    # 2) The scale is fixed. There are two possibilities for the other
    # parameters. Choose the option with better log-likelihood.
    if fscale is not None:
        # using `data.min()` as the optimal location
        loc_lt1 = np.nextafter(data.min(), -np.inf)
        shape_lt1 = fshape or get_shape(data, loc_lt1, fscale)
        ll_lt1 = _penalized(self, (shape_lt1, loc_lt1, fscale), data)

        # using `data.max() - scale` as the optimal location
        loc_gt1 = np.nextafter(data.max() - fscale, np.inf)
        shape_gt1 = fshape or get_shape(data, loc_gt1, fscale)
        ll_gt1 = _penalized(self, (shape_gt1, loc_gt1, fscale), data)

        if ll_lt1 < ll_gt1:
            return shape_lt1, loc_lt1, fscale
        else:
            return shape_gt1, loc_gt1, fscale

    # 3) The location is fixed. Return the analytical scale and the
    # analytical (or fixed) shape.
    if floc is not None:
        scale = get_scale(data, floc)
        shape = fshape or get_shape(data, floc, scale)
        return shape, floc, scale

    # 4) Location and scale are both free
    # 4a) Use formulas that assume `shape <= 1`.

    def fit_loc_scale_w_shape_lt_1():
        loc = np.nextafter(data.min(), -np.inf)
        if np.abs(loc) < np.finfo(loc.dtype).tiny:
            loc = np.sign(loc) * np.finfo(loc.dtype).tiny
        scale = np.nextafter(get_scale(data, loc), np.inf)
        shape = fshape or get_shape(data, loc, scale)
        return shape, loc, scale

    # 4b) Fit under the assumption that `shape > 1`. The support
    # of the distribution is `(x - loc)/scale <= 1`. The method of Lagrange
    # multipliers turns this constraint into the condition that
    # dL_dScale - dL_dLocation must be zero, which is solved numerically.
    # (Alternatively, substitute the constraint into the objective
    # function before deriving the likelihood equation for location.)

    def dL_dScale(data, shape, scale):
        # The partial derivative of the log-likelihood function w.r.t.
        # the scale.
        return -data.shape[0] * shape / scale

    def dL_dLocation(data, shape, loc):
        # The partial derivative of the log-likelihood function w.r.t.
        # the location.
        return (shape - 1) * np.sum(1 / (loc - data))  # -1/(data-loc)

    def dL_dLocation_star(loc):
        # The derivative of the log-likelihood function w.r.t.
        # the location, given optimal shape and scale
        scale = np.nextafter(get_scale(data, loc), -np.inf)
        shape = fshape or get_shape(data, loc, scale)
        return dL_dLocation(data, shape, loc)

    def fun_to_solve(loc):
        # optimize the location by setting the partial derivatives
        # w.r.t. location and scale equal and solving.
        scale = np.nextafter(get_scale(data, loc), -np.inf)
        shape = fshape or get_shape(data, loc, scale)
        return (dL_dScale(data, shape, scale)
                - dL_dLocation(data, shape, loc))

    def fit_loc_scale_w_shape_gt_1():
        # set brackets for `root_scalar` to use when optimizing over the
        # location such that a root is likely between them.
        rbrack = np.nextafter(data.min(), -np.inf)

        # if the sign of `dL_dLocation_star` is positive at rbrack,
        # we're not going to find the root we're looking for
        delta = (data.min() - rbrack)
        while dL_dLocation_star(rbrack) > 0:
            rbrack = data.min() - delta
            delta *= 2

        def interval_contains_root(lbrack, rbrack):
            # Check if the interval (lbrack, rbrack) contains the root.
            return (np.sign(fun_to_solve(lbrack))
                    != np.sign(fun_to_solve(rbrack)))

        lbrack = rbrack - 1

        # if the sign doesn't change between the brackets, move the left
        # bracket until it does. (The right bracket remains fixed at the
        # maximum permissible value.)
        i = 1.0
        while (not interval_contains_root(lbrack, rbrack)
               and lbrack != -np.inf):
            lbrack = (data.min() - i)
            i *= 2

        root = root_scalar(fun_to_solve, bracket=(lbrack, rbrack))

        loc = np.nextafter(root.root, -np.inf)
        scale = np.nextafter(get_scale(data, loc), np.inf)
        shape = fshape or get_shape(data, loc, scale)
        return shape, loc, scale

    # Shape is fixed - choose 4a or 4b accordingly.
    if fshape is not None and fshape <= 1:
        return fit_loc_scale_w_shape_lt_1()
    elif fshape is not None and fshape > 1:
        return fit_loc_scale_w_shape_gt_1()

    # Shape is free
    fit_shape_lt1 = fit_loc_scale_w_shape_lt_1()
    ll_lt1 = self.nnlf(fit_shape_lt1, data)

    fit_shape_gt1 = fit_loc_scale_w_shape_gt_1()
    ll_gt1 = self.nnlf(fit_shape_gt1, data)

    if ll_lt1 <= ll_gt1 and fit_shape_lt1[0] <= 1:
        return fit_shape_lt1
    elif ll_lt1 > ll_gt1 and fit_shape_gt1[0] > 1:
        return fit_shape_gt1
    else:
        return _general(self, data, *args, **kwds)


def truncpareto(self, data, *args, **kwds):
    def log_mean(x):
        return np.mean(np.log(x))

    def harm_mean(x):
        return 1/np.mean(1/x)

    def get_b(c, loc, scale):
        u = (data-loc)/scale
        harm_m = harm_mean(u)
        log_m = log_mean(u)
        quot = (harm_m-1)/log_m
        return (1 - (quot-1) / (quot - (1 - 1/c)*harm_m/np.log(c)))/log_m

    def get_c(loc, scale):
        return (mx - loc)/scale

    def get_loc(fc, fscale):
        if fscale:  # (fscale and fc) or (fscale and not fc)
            loc = mn - fscale
            return loc
        if fc:
            loc = (fc*mn - mx)/(fc - 1)
            return loc

    def get_scale(loc):
        return mn - loc

    # Functions used for optimisation; partial derivatives of
    # the Lagrangian, set to equal 0.

    def dL_dLoc(loc, b_=None):
        # Partial derivative wrt location.
        # Optimised upon when no parameters, or only b, are fixed.
        scale = get_scale(loc)
        c = get_c(loc, scale)
        b = get_b(c, loc, scale) if b_ is None else b_
        harm_m = harm_mean((data - loc)/scale)
        return 1 - (1 + (c - 1)/(c**(b+1) - c)) * (1 - 1/(b+1)) * harm_m

    def dL_dB(b, logc, logm):
        # Partial derivative wrt b.
        # Optimised upon whenever at least one parameter but b is fixed,
        # and b is free.
        return b - np.log1p(b*logc / (1 - b*logm)) / logc

    def fallback(data, *args, **kwargs):
        # Should any issue arise, default to the general fit method.
        return _general(self, data, *args, **kwargs)

    parameters = _check_fit_input_parameters(self, data, args, kwds)
    data, fb, fc, floc, fscale = parameters
    mn, mx = data.min(), data.max()
    mn_inf = np.nextafter(mn, -np.inf)

    if (fb is not None
            and fc is not None
            and floc is not None
            and fscale is not None):
        raise ValueError("All parameters fixed."
                         "There is nothing to optimize.")
    elif fc is None and floc is None and fscale is None:
        if fb is None:
            def cond_b(loc):
                # b is positive only if this function is positive
                scale = get_scale(loc)
                c = get_c(loc, scale)
                harm_m = harm_mean((data - loc)/scale)
                return (1 + 1/(c-1)) * np.log(c) / harm_m - 1

            # This gives an upper bound on loc allowing for a positive b.
            # Iteratively look for a bracket for root_scalar.
            mn_inf = np.nextafter(mn, -np.inf)
            rbrack = mn_inf
            i = 0
            lbrack = rbrack - 1
            while ((lbrack > -np.inf)
                   and (cond_b(lbrack)*cond_b(rbrack) >= 0)):
                i += 1
                lbrack = rbrack - np.power(2., i)
            if not lbrack > -np.inf:
                return fallback(data, *args, **kwds)
            res = root_scalar(cond_b, bracket=(lbrack, rbrack))
            if not res.converged:
                return fallback(data, *args, **kwds)

            # Determine the MLE for loc.
            # Iteratively look for a bracket for root_scalar.
            rbrack = res.root - 1e-3  # grad_loc is numerically ill-behaved
            lbrack = rbrack - 1
            i = 0
            while ((lbrack > -np.inf)
                   and (dL_dLoc(lbrack)*dL_dLoc(rbrack) >= 0)):
                i += 1
                lbrack = rbrack - np.power(2., i)
            if not lbrack > -np.inf:
                return fallback(data, *args, **kwds)
            res = root_scalar(dL_dLoc, bracket=(lbrack, rbrack))
            if not res.converged:
                return fallback(data, *args, **kwds)
            loc = res.root
            scale = get_scale(loc)
            c = get_c(loc, scale)
            b = get_b(c, loc, scale)

            std_data = (data - loc)/scale
            # The expression of b relies on b being bounded above.
            up_bound_b = min(1/log_mean(std_data),
                             1/(harm_mean(std_data)-1))
            if not (b < up_bound_b):
                return fallback(data, *args, **kwds)
        else:
            # We know b is positive (or a FitError will be triggered)
            # so we let loc get close to min(data).
            rbrack = mn_inf
            lbrack = mn_inf - 1
            i = 0
            # Iteratively look for a bracket for root_scalar.
            while (lbrack > -np.inf
                   and (dL_dLoc(lbrack, fb)
                        * dL_dLoc(rbrack, fb) >= 0)):
                i += 1
                lbrack = rbrack - 2**i
            if not lbrack > -np.inf:
                return fallback(data, *args, **kwds)
            res = root_scalar(dL_dLoc, (fb,),
                              bracket=(lbrack, rbrack))
            if not res.converged:
                return fallback(data, *args, **kwds)
            loc = res.root
            scale = get_scale(loc)
            c = get_c(loc, scale)
            b = fb
    else:
        # At least one of the parameters determining the support is fixed;
        # the others then have analytical expressions from the constraints.
        # The completely determined case (fixed c, loc and scale)
        # has to be checked for not overflowing the support.
        # If not fixed, b has to be determined numerically.
        loc = floc if floc is not None else get_loc(fc, fscale)
        scale = fscale or get_scale(loc)
        c = fc or get_c(loc, scale)

        # Unscaled, translated values should be positive when the location
        # is fixed. If it is not the case, we end up with negative `scale`
        # and `c`, which would trigger a FitError before exiting the
        # method.
        if floc is not None and data.min() - floc < 0:
            raise FitDataError("truncpareto", lower=1, upper=c)

        # Standardised values should be within the distribution support
        # when all parameters controlling it are fixed. If it not the case,
        # `fc` is overridden by `c` determined from `floc` and `fscale` when
        # raising the exception.
        if fc and (floc is not None) and fscale:
            if data.max() > fc*fscale + floc:
                raise FitDataError("truncpareto", lower=1,
                                   upper=get_c(loc, scale))

        # The other constraints should be automatically satisfied
        # from the analytical expressions of the parameters.
        # If fc or fscale are respectively less than one or less than 0,
        # a FitError is triggered before exiting the method.

        if fb is None:
            std_data = (data - loc)/scale
            logm = log_mean(std_data)
            logc = np.log(c)
            # Condition for a positive root to exist.
            if not (2*logm < logc):
                return fallback(data, *args, **kwds)

            lbrack = 1/logm + 1/(logm - logc)
            rbrack = np.nextafter(1/logm, 0)
            try:
                res = root_scalar(dL_dB, (logc, logm),
                                  bracket=(lbrack, rbrack))
                # we should then never get there
                if not res.converged:
                    return fallback(data, *args, **kwds)
                b = res.root
            except ValueError:
                b = rbrack
        else:
            b = fb

    # The distribution requires that `scale+loc <= data <= c*scale+loc`.
    # To avoid numerical issues, some tuning may be necessary.
    # We adjust `scale` to satisfy the lower bound, and we adjust
    # `c` to satisfy the upper bound.
    if not (scale+loc) < mn:
        if fscale:
            loc = np.nextafter(loc, -np.inf)
        else:
            scale = get_scale(loc)
            scale = np.nextafter(scale, 0)
    if not (c*scale+loc) > mx:
        c = get_c(loc, scale)
        c = np.nextafter(c, np.inf)

    if not (np.all(self._argcheck(b, c)) and (scale > 0)):
        return fallback(data, *args, **kwds)

    params_override = b, c, loc, scale
    if floc is None and fscale is None:
        # Based on testing in gh-16782, the following methods are only
        # reliable if either `floc` or `fscale` are provided. They are
        # fast, though, so might as well see if they are better than the
        # generic method.
        params_super = fallback(data, *args, **kwds)
        nllf_override = self.nnlf(params_override, data)
        nllf_super = self.nnlf(params_super, data)
        if nllf_super < nllf_override:
            return params_super

    return params_override
