"""Dense nonlinear least squares, following SciPy 1.18.1 (BSD 3-Clause,
see NOTICE.md), optimize/_lsq/{least_squares,trf,common}.py. The dense
TRF branches share their iteration and differ in scaling and step selection.
"""
from math import copysign
from warnings import warn
import numpy as np
from scipy.optimize import (Bounds, OptimizeResult, approx_derivative,
                            _call_callback_maybe_halt, _unsupported, _workers_map, _wrap_callback)
from scipy._minpack import c_double, c_int, lm, multiply_add, workspace

EPS = np.finfo(float).eps


TERMINATION_MESSAGES = {
    -2: "Stopped because `callback` function raised `StopIteration` or returned `True`",
    -1: "Improper input parameters status returned from `leastsq`",
    0: "The maximum number of function evaluations is exceeded.",
    1: "`gtol` termination condition is satisfied.",
    2: "`ftol` termination condition is satisfied.",
    3: "`xtol` termination condition is satisfied.",
    4: "Both `ftol` and `xtol` termination conditions are satisfied."
}


FROM_MINPACK_TO_COMMON = {
    0: -1,  # Improper input parameters from MINPACK.
    1: 2,
    2: 3,
    3: 4,
    4: 1,
    5: 0
    # There are 6, 7, 8 for too small tolerance parameters,
    # but we guard against it by checking ftol, xtol, gtol beforehand.
}


def product(a, b):
    # Contiguous double vectors use four 4-lane FMA accumulators on
    # the Haswell oracle. Keep the scalar tail after the horizontal sum.
    n = a.size
    if n < 16 or a.dtype != np.float64 or b.dtype != np.float64:
        return np.dot(a, b)
    lanes = [0.0] * 16
    end = n - n % 16
    for i in range(end):
        k = i % 16
        lanes[k] = multiply_add(float(a[i]), float(b[i]), lanes[k])
    for offset in (2, 4, 8, 1):
        for k in range(16 - offset):
            if not k & offset:
                lanes[k] += lanes[k+offset]
    total = lanes[0]
    for i in range(end, n):
        total += float(a[i]) * float(b[i])
    return np.float64(total)


def norm(x, ord=None):
    if ord == np.inf:
        return np.linalg.norm(x, ord=np.inf)
    return np.sqrt(product(x, x))


def gradient(J, f):
    if J.shape[1] == 1:
        return np.array([product(J[:, 0], f)])
    return J.T.dot(f)


def prepare_bounds(bounds, n):
    lb, ub = (np.asarray(b, dtype=float) for b in bounds)
    if lb.ndim == 0:
        lb = np.full(n, lb.item())

    if ub.ndim == 0:
        ub = np.full(n, ub.item())

    return lb, ub


def check_tolerance(ftol, xtol, gtol, method):
    def check(tol, name):
        if tol is None:
            tol = 0
        elif tol < EPS:
            warn(f"Setting `{name}` below the machine epsilon ({EPS:.2e}) effectively "
                 f"disables the corresponding termination condition.",
                 stacklevel=3)
        return tol

    ftol = check(ftol, "ftol")
    xtol = check(xtol, "xtol")
    gtol = check(gtol, "gtol")

    if method == "lm" and (ftol < EPS or xtol < EPS or gtol < EPS):
        raise ValueError("All tolerances must be higher than machine epsilon "
                         f"({EPS:.2e}) for method 'lm'.")
    elif ftol < EPS and xtol < EPS and gtol < EPS:
        raise ValueError("At least one of the tolerances must be higher than "
                         f"machine epsilon ({EPS:.2e}).")

    return ftol, xtol, gtol


def check_x_scale(x_scale, x0, method):
    # normalise the default scaling
    if x_scale is None:
        if method == 'lm':
            return 'jac'
        else:   # dogbox, trf
            x_scale = 1.0

    if isinstance(x_scale, str) and x_scale == 'jac':
        return x_scale

    try:
        x_scale = np.asarray(x_scale, dtype=float)
        valid = np.all(np.isfinite(x_scale)) and np.all(x_scale > 0)
    except (ValueError, TypeError):
        valid = False

    if not valid:
        raise ValueError("`x_scale` must be 'jac' or array_like with "
                         "positive numbers.")

    if x_scale.ndim == 0:
        x_scale = np.full(x0.shape, x_scale.item())

    if x_scale.shape != x0.shape:
        raise ValueError("Inconsistent shapes between `x_scale` and `x0`.")

    return x_scale


def huber(z, rho, cost_only):
    mask = z <= 1
    rho[0, mask] = z[mask]
    rho[0, ~mask] = 2 * z[~mask]**0.5 - 1
    if cost_only:
        return
    rho[1, mask] = 1
    rho[1, ~mask] = z[~mask]**-0.5
    rho[2, mask] = 0
    rho[2, ~mask] = -0.5 * z[~mask]**-1.5


def soft_l1(z, rho, cost_only):
    t = 1 + z
    rho[0] = 2 * (t**0.5 - 1)
    if cost_only:
        return
    rho[1] = t**-0.5
    rho[2] = -0.5 * t**-1.5


def cauchy(z, rho, cost_only):
    rho[0] = np.log1p(z)
    if cost_only:
        return
    t = 1 + z
    rho[1] = 1 / t
    rho[2] = -1 / t**2


def arctan(z, rho, cost_only):
    rho[0] = np.arctan(z)
    if cost_only:
        return
    t = 1 + z**2
    rho[1] = 1 / t
    rho[2] = -2 * z / t**2


IMPLEMENTED_LOSSES = dict(linear=None, huber=huber, soft_l1=soft_l1,
                          cauchy=cauchy, arctan=arctan)


def construct_loss_function(m, loss, f_scale):
    if loss == 'linear':
        return None

    if not callable(loss):
        loss = IMPLEMENTED_LOSSES[loss]
        rho = np.empty((3, m))

        def loss_function(f, cost_only=False):
            z = (f / f_scale) ** 2
            loss(z, rho, cost_only=cost_only)
            if cost_only:
                return 0.5 * f_scale ** 2 * np.sum(rho[0])
            rho[0] *= f_scale ** 2
            rho[2] /= f_scale ** 2
            return rho
    else:
        def loss_function(f, cost_only=False):
            z = (f / f_scale) ** 2
            rho = loss(z)
            if cost_only:
                return 0.5 * f_scale ** 2 * np.sum(rho[0])
            rho[0] *= f_scale ** 2
            rho[2] /= f_scale ** 2
            return rho

    return loss_function


def intersect_trust_region(x, s, Delta):
    a = product(s, s)
    if a == 0:
        raise ValueError("`s` is zero.")

    b = product(x, s)

    c = product(x, x) - Delta**2
    if c > 0:
        raise ValueError("`x` is not within the trust region.")

    d = np.sqrt(b*b - a*c)  # Root from one fourth of the discriminant.

    # Computations below avoid loss of significance, see "Numerical Recipes".
    q = -(b + copysign(d, b))
    t1 = q / a
    t2 = c / q

    if t1 < t2:
        return t1, t2
    else:
        return t2, t1


def solve_lsq_trust_region(n, m, uf, s, V, Delta, initial_alpha=None,
                           rtol=0.01, max_iter=10):
    def phi_and_derivative(alpha, suf, s, Delta):
        denom = s**2 + alpha
        p_norm = norm(suf / denom)
        phi = p_norm - Delta
        phi_prime = -np.sum(suf ** 2 / denom**3) / p_norm
        return phi, phi_prime

    suf = s * uf

    # Check if J has full rank and try Gauss-Newton step.
    if m >= n:
        threshold = EPS * m * s[0]
        full_rank = s[-1] > threshold
    else:
        full_rank = False

    if full_rank:
        p = -V.dot(uf / s)
        if norm(p) <= Delta:
            return p, 0.0, 0

    alpha_upper = norm(suf) / Delta

    if full_rank:
        phi, phi_prime = phi_and_derivative(0.0, suf, s, Delta)
        alpha_lower = -phi / phi_prime
    else:
        alpha_lower = 0.0

    if initial_alpha is None or not full_rank and initial_alpha == 0:
        alpha = max(0.001 * alpha_upper, (alpha_lower * alpha_upper)**0.5)
    else:
        alpha = initial_alpha

    for it in range(max_iter):
        if alpha < alpha_lower or alpha > alpha_upper:
            alpha = max(0.001 * alpha_upper, (alpha_lower * alpha_upper)**0.5)

        phi, phi_prime = phi_and_derivative(alpha, suf, s, Delta)

        if phi < 0:
            alpha_upper = alpha

        ratio = phi / phi_prime
        alpha_lower = max(alpha_lower, alpha - ratio)
        alpha -= (phi + Delta) * ratio / Delta

        if np.abs(phi) < rtol * Delta:
            break

    p = -V.dot(suf / (s**2 + alpha))

    # Make the norm of p equal to Delta, p is changed only slightly during
    # this. It is done to prevent p lie outside the trust region (which can
    # cause problems later).
    p *= Delta / norm(p)

    return p, alpha, it + 1


def update_tr_radius(Delta, actual_reduction, predicted_reduction,
                     step_norm, bound_hit):
    if predicted_reduction > 0:
        ratio = actual_reduction / predicted_reduction
    elif predicted_reduction == actual_reduction == 0:
        ratio = 1
    else:
        ratio = 0

    if ratio < 0.25:
        Delta = 0.25 * step_norm
    elif ratio > 0.75 and bound_hit:
        Delta *= 2.0

    return Delta, ratio


def build_quadratic_1d(J, g, s, diag=None, s0=None):
    v = J.dot(s)
    a = product(v, v)
    if diag is not None:
        a += product(s * diag, s)
    a *= 0.5

    b = product(g, s)

    if s0 is not None:
        u = J.dot(s0)
        b += product(u, v)
        c = 0.5 * product(u, u) + product(g, s0)
        if diag is not None:
            b += product(s0 * diag, s)
            c += 0.5 * product(s0 * diag, s0)
        return a, b, c
    else:
        return a, b


def minimize_quadratic_1d(a, b, lb, ub, c=0):
    t = [lb, ub]
    if a != 0:
        extremum = -0.5 * b / a
        if lb < extremum < ub:
            t.append(extremum)
    t = np.asarray(t)
    y = t * (a * t + b) + c
    min_index = np.argmin(y)
    return t[min_index], y[min_index]


def evaluate_quadratic(J, g, s, diag=None):
    Js = J.dot(s)
    q = product(Js, Js)
    if diag is not None:
        q += product(s * diag, s)

    l = product(s, g)

    return 0.5 * q + l


def in_bounds(x, lb, ub):
    return np.all((x >= lb) & (x <= ub))


def step_size_to_bound(x, s, lb, ub):
    non_zero = np.nonzero(s)
    s_non_zero = s[non_zero]
    steps = np.empty_like(x)
    steps.fill(np.inf)
    with np.errstate(over='ignore'):
        steps[non_zero] = np.maximum((lb - x)[non_zero] / s_non_zero,
                                     (ub - x)[non_zero] / s_non_zero)
    min_step = np.min(steps)
    return min_step, np.equal(steps, min_step) * np.sign(s).astype(int)


def find_active_constraints(x, lb, ub, rtol=1e-10):
    active = np.zeros_like(x, dtype=int)

    if rtol == 0:
        active[x <= lb] = -1
        active[x >= ub] = 1
        return active

    lower_dist = x - lb
    upper_dist = ub - x

    lower_threshold = rtol * np.maximum(1, np.abs(lb))
    upper_threshold = rtol * np.maximum(1, np.abs(ub))

    lower_active = (np.isfinite(lb) &
                    (lower_dist <= np.minimum(upper_dist, lower_threshold)))
    active[lower_active] = -1

    upper_active = (np.isfinite(ub) &
                    (upper_dist <= np.minimum(lower_dist, upper_threshold)))
    active[upper_active] = 1

    return active


def make_strictly_feasible(x, lb, ub, rstep=1e-10):
    x_new = x.copy()

    active = find_active_constraints(x, lb, ub, rstep)
    lower_mask = np.equal(active, -1)
    upper_mask = np.equal(active, 1)

    if rstep == 0:
        x_new[lower_mask] = np.nextafter(lb[lower_mask], ub[lower_mask])
        x_new[upper_mask] = np.nextafter(ub[upper_mask], lb[upper_mask])
    else:
        x_new[lower_mask] = (lb[lower_mask] +
                             rstep * np.maximum(1, np.abs(lb[lower_mask])))
        x_new[upper_mask] = (ub[upper_mask] -
                             rstep * np.maximum(1, np.abs(ub[upper_mask])))

    tight_bounds = (x_new < lb) | (x_new > ub)
    x_new[tight_bounds] = 0.5 * (lb[tight_bounds] + ub[tight_bounds])

    return x_new


def CL_scaling_vector(x, g, lb, ub):
    v = np.ones_like(x)
    dv = np.zeros_like(x)

    mask = (g < 0) & np.isfinite(ub)
    v[mask] = ub[mask] - x[mask]
    dv[mask] = -1

    mask = (g > 0) & np.isfinite(lb)
    v[mask] = x[mask] - lb[mask]
    dv[mask] = 1

    return v, dv


def print_header_nonlinear():
    print("{:^15}{:^15}{:^15}{:^15}{:^15}{:^15}"
          .format("Iteration", "Total nfev", "Cost", "Cost reduction",
                  "Step norm", "Optimality"))


def print_iteration_nonlinear(iteration, nfev, cost, cost_reduction,
                              step_norm, optimality):
    if cost_reduction is None:
        cost_reduction = " " * 15
    else:
        cost_reduction = f"{cost_reduction:^15.2e}"

    if step_norm is None:
        step_norm = " " * 15
    else:
        step_norm = f"{step_norm:^15.2e}"

    print(f"{iteration:^15}{nfev:^15}{cost:^15.4e}{cost_reduction}{step_norm}{optimality:^15.2e}")


def compute_jac_scale(J, scale_inv_old=None):
    scale_inv = np.sum(J**2, axis=0)**0.5

    if scale_inv_old is None:
        scale_inv[scale_inv == 0] = 1
    else:
        scale_inv = np.maximum(scale_inv, scale_inv_old)

    return 1 / scale_inv, scale_inv


def check_termination(dF, F, dx_norm, x_norm, ratio, ftol, xtol):
    ftol_satisfied = dF < ftol * F and ratio > 0.25
    xtol_satisfied = dx_norm < xtol * (xtol + x_norm)

    if ftol_satisfied and xtol_satisfied:
        return 4
    elif ftol_satisfied:
        return 2
    elif xtol_satisfied:
        return 3
    else:
        return None


def scale_for_robust_loss_function(J, f, rho):
    J_scale = rho[1] + 2 * rho[2] * f**2
    J_scale[J_scale < EPS] = EPS
    J_scale **= 0.5

    f *= rho[1] / J_scale

    J *= J_scale[:, None]
    return J, f


def select_step(x, J_h, diag_h, g_h, p, p_h, d, Delta, lb, ub, theta):
    if in_bounds(x + p, lb, ub):
        p_value = evaluate_quadratic(J_h, g_h, p_h, diag=diag_h)
        return p, p_h, -p_value

    p_stride, hits = step_size_to_bound(x, p, lb, ub)

    # Compute the reflected direction.
    r_h = np.copy(p_h)
    r_h[hits.astype(bool)] *= -1
    r = d * r_h

    # Restrict trust-region step, such that it hits the bound.
    p *= p_stride
    p_h *= p_stride
    x_on_bound = x + p

    # Reflected direction will cross first either feasible region or trust
    # region boundary.
    _, to_tr = intersect_trust_region(p_h, r_h, Delta)
    to_bound, _ = step_size_to_bound(x_on_bound, r, lb, ub)

    # Find lower and upper bounds on a step size along the reflected
    # direction, considering the strict feasibility requirement. There is no
    # single correct way to do that, the chosen approach seems to work best
    # on test problems.
    r_stride = min(to_bound, to_tr)
    if r_stride > 0:
        r_stride_l = (1 - theta) * p_stride / r_stride
        if r_stride == to_bound:
            r_stride_u = theta * to_bound
        else:
            r_stride_u = to_tr
    else:
        r_stride_l = 0
        r_stride_u = -1

    # Check if reflection step is available.
    if r_stride_l <= r_stride_u:
        a, b, c = build_quadratic_1d(J_h, g_h, r_h, s0=p_h, diag=diag_h)
        r_stride, r_value = minimize_quadratic_1d(
            a, b, r_stride_l, r_stride_u, c=c)
        r_h *= r_stride
        r_h += p_h
        r = r_h * d
    else:
        r_value = np.inf

    # Now correct p_h to make it strictly interior.
    p *= theta
    p_h *= theta
    p_value = evaluate_quadratic(J_h, g_h, p_h, diag=diag_h)

    ag_h = -g_h
    ag = d * ag_h

    to_tr = Delta / norm(ag_h)
    to_bound, _ = step_size_to_bound(x, ag, lb, ub)
    if to_bound < to_tr:
        ag_stride = theta * to_bound
    else:
        ag_stride = to_tr

    a, b = build_quadratic_1d(J_h, g_h, ag_h, diag=diag_h)
    ag_stride, ag_value = minimize_quadratic_1d(a, b, 0, ag_stride)
    ag_h *= ag_stride
    ag *= ag_stride

    if p_value < r_value and p_value < ag_value:
        return p, p_h, -p_value
    elif r_value < p_value and r_value < ag_value:
        return r, r_h, -r_value
    else:
        return ag, ag_h, -ag_value


class VectorFunction:
    # Cache f and J at the current x, as _differentiable_functions does.
    # In particular lmder can re-request both values at x0 and last x.
    def __init__(self, fun, jac, args, kwargs, diff_step, bounds, workers):
        self.fun = fun
        self.jac = jac
        self.args = args
        self.kwargs = kwargs or {}
        self.diff_step = diff_step
        self.bounds = bounds
        self.workers = workers
        self.x = None

    def evaluate(self, x, /, *args, **kwargs):
        # A copy: the function may return one buffer from every call, which
        # makes SciPy's differences vanish (a stated difference).
        return np.array(np.atleast_1d(self.fun(x, *args, **kwargs)))

    def update(self, x):
        if self.x is None or not np.array_equal(self.x, x):
            self.x = x.copy()
            self.f = self.J = None

    def residual(self, x):
        self.update(x)
        if self.f is None:
            self.f = self.evaluate(x.copy(), *self.args, **self.kwargs)
        return self.f.copy()

    def derivative(self, x):
        self.update(x)
        if self.J is None:
            if callable(self.jac):
                J = self.jac(x.copy(), *self.args, **self.kwargs)
            else:
                J = approx_derivative(self.evaluate, x, method=self.jac, f0=self.residual(x),
                                      rel_step=self.diff_step, bounds=self.bounds,
                                      args=self.args, kwargs=self.kwargs, workers=self.workers)
            self.J = np.atleast_2d(J)
        # Preserve column-major finite differences for the gradient BLAS path.
        if self.J.flags.f_contiguous:
            return self.J.T.copy().T
        return self.J.copy()


def call_minpack(vector, x0, f0, ftol, xtol, gtol, max_nfev, x_scale):
    diag = None if isinstance(x_scale, str) else (1 / x_scale).tolist()
    if max_nfev is None:
        max_nfev = 100 * x0.size
    ftol, xtol, gtol = c_double(ftol), c_double(xtol), c_double(gtol)
    max_nfev = c_int(max_nfev)

    def residual(x):
        f = vector.residual(np.array(x))
        if f.shape != f0.shape:
            raise ValueError("The array returned by a function changed size between calls")
        return f.astype(float).tolist()

    def jacobian(x, f):
        J = vector.derivative(np.array(x))
        if J.shape != (f0.size, x0.size):
            raise ValueError("The array returned by a function changed size between calls")
        return J.astype(float).T.tolist(), 0

    x, f, status, nf, nj, _, _, _ = lm(residual, jacobian, x0.tolist(), f0.astype(float).tolist(),
                                       diag, 100.0, ftol, xtol, gtol, max_nfev)
    x = np.array(x)
    f = np.array(f)
    J = vector.derivative(x)
    g = gradient(J, f)
    return OptimizeResult(x=x, cost=0.5 * product(f, f), fun=f, jac=J, grad=g,
                          optimality=norm(g, ord=np.inf), active_mask=np.zeros_like(x0, dtype=int),
                          nfev=nf, njev=nj if callable(vector.jac) else None,
                          status=FROM_MINPACK_TO_COMMON[status])


def project(J, f, m):
    # For a single column the reduced SVD is the first Householder
    # reflector from raw QR, with the sign of R folded into U. The general
    # SVD on this runtime does not reproduce gesdd's rounding.
    if not np.all(np.isfinite(J)):
        raise ValueError("array must not contain infs or NaNs")
    largest = np.max(np.abs(J))
    if largest and not 2.0**-459 <= largest <= 2.0**459:
        _unsupported("least_squares method='trf' requiring scaled gesdd")
    n = J.shape[1]
    if n > 1:
        # A diagonal Jacobian remains separable after the Coleman-Li
        # augmentation. Each column has one entry in the residual rows
        # and at most one in the appended rows, whose RHS is zero.
        if m < n or np.any(J[:n] != np.diag(np.diag(J[:n]))) or np.any(J[n:m]):
            _unsupported("least_squares method='trf' with coupled Jacobian (gesdd)")
        from numpy._random_more import _mvn_diagonal
        h, tau = np.linalg.qr(J, mode='raw')
        beta = np.diag(h)
        # Reuse the runtime's dgesdd ordering, including ties.
        _, inverse, singular, _ = _mvn_diagonal(np.diag(beta), 'svd')
        order = np.argsort(inverse)
        uf = ((1 - tau) * f[:n])[order]
        # dbdsdc (n > 25) raises tiny values to its eps keeping the sign,
        # also that of -0.0; dbdsqr leaves a zero alone.
        negative = np.signbit(beta) if n > 25 and largest else beta < 0
        V = np.diag(np.where(negative, -1.0, 1.0))
        return uf, singular[order], V[:, order]
    h, tau = np.linalg.qr(J, mode='raw')
    u = h[0].copy()
    beta = u[0]
    u[0] = 1.0 - tau[0]
    u[1:] *= -tau[0]
    if beta < 0:
        u = -u
    return np.array([product(u, f)]), np.array([abs(beta)]), np.ones((1, 1))


def trf(vector, x, f, J, lb, ub, ftol, xtol, gtol, max_nfev, x_scale, loss_function, verbose, callback):
    m, n = J.shape
    bounded = not (np.all(lb == -np.inf) and np.all(ub == np.inf))
    f_true = f.copy()
    nfev = njev = 1
    if loss_function is not None:
        rho = loss_function(f)
        cost = 0.5 * np.sum(rho[0])
        J, f = scale_for_robust_loss_function(J, f, rho)
    else:
        cost = 0.5 * product(f, f)
    g = gradient(J, f)
    jac_scale = isinstance(x_scale, str)
    if jac_scale:
        scale, scale_inv = compute_jac_scale(J)
    else:
        scale, scale_inv = x_scale, 1 / x_scale
    if bounded:
        v, dv = CL_scaling_vector(x, g, lb, ub)
        v[dv != 0] *= scale_inv[dv != 0]
        Delta = norm(x * scale_inv / v**0.5)
    else:
        Delta = norm(x * scale_inv)
    if Delta == 0:
        Delta = 1.0
    if max_nfev is None:
        max_nfev = n * 100
    alpha = 0.0
    status = None
    iteration = 0
    step_norm = actual_reduction = None
    if verbose == 2:
        print_header_nonlinear()
    while True:
        if bounded:
            v, dv = CL_scaling_vector(x, g, lb, ub)
            g_norm = norm(g * v, ord=np.inf)
        else:
            g_norm = norm(g, ord=np.inf)
        if g_norm < gtol:
            status = 1
        if verbose == 2:
            print_iteration_nonlinear(iteration, nfev, cost, actual_reduction, step_norm, g_norm)
        if status is not None or nfev == max_nfev:
            break
        if bounded:
            v[dv != 0] *= scale_inv[dv != 0]
            d = v**0.5 * scale
            diag_h = g * dv * scale
            J_h = J * d
            uf, s, V = project(np.vstack((J_h, np.diag(diag_h**0.5))), np.append(f, np.zeros(n)), m)
            theta = max(0.995, 1 - g_norm)
        else:
            d = scale
            J_h = J * d
            uf, s, V = project(J_h, f, m)
        g_h = d * g
        actual_reduction = -1
        while actual_reduction <= 0 and nfev < max_nfev:
            step_h, alpha, _ = solve_lsq_trust_region(n, m, uf, s, V, Delta, initial_alpha=alpha)
            step = d * step_h
            if bounded:
                step, step_h, predicted_reduction = select_step(
                    x, J_h, diag_h, g_h, step, step_h, d, Delta, lb, ub, theta)
                x_new = make_strictly_feasible(x + step, lb, ub, rstep=0)
            else:
                predicted_reduction = -evaluate_quadratic(J_h, g_h, step_h)
                x_new = x + step
            f_new = vector.residual(x_new)
            nfev += 1
            step_h_norm = norm(step_h)
            if not np.all(np.isfinite(f_new)):
                Delta = 0.25 * step_h_norm
                continue
            if loss_function is not None:
                cost_new = loss_function(f_new, cost_only=True)
            else:
                cost_new = 0.5 * product(f_new, f_new)
            actual_reduction = cost - cost_new
            Delta_new, ratio = update_tr_radius(Delta, actual_reduction, predicted_reduction,
                                                step_h_norm, step_h_norm > 0.95 * Delta)
            step_norm = norm(step)
            status = check_termination(actual_reduction, cost, step_norm, norm(x), ratio, ftol, xtol)
            if status is not None:
                break
            alpha *= Delta / Delta_new
            Delta = Delta_new
        if actual_reduction > 0:
            x, f, cost = x_new, f_new, cost_new
            f_true = f.copy()
            J = vector.derivative(x)
            njev += 1
            if loss_function is not None:
                J, f = scale_for_robust_loss_function(J, f, loss_function(f))
            g = gradient(J, f)
            if jac_scale:
                scale, scale_inv = compute_jac_scale(J, scale_inv)
        else:
            step_norm = actual_reduction = 0
        iteration += 1
        if callback is not None:
            state = OptimizeResult(x=x, fun=f_true, nit=iteration, nfev=nfev, cost=cost)
            if _call_callback_maybe_halt(callback, state):
                status = -2
                break
    active = find_active_constraints(x, lb, ub, rtol=xtol) if bounded else np.zeros_like(x)
    return OptimizeResult(x=x, cost=cost, fun=f_true, jac=J, grad=g, optimality=g_norm,
                          active_mask=active, nfev=nfev, njev=njev, status=status or 0)


def least_squares(
        fun, x0, jac='2-point', bounds=(-np.inf, np.inf), method='trf',
        ftol=1e-8, xtol=1e-8, gtol=1e-8, x_scale=None, loss='linear',
        f_scale=1.0, diff_step=None, tr_solver=None, tr_options=None,
        jac_sparsity=None, max_nfev=None, verbose=0, args=(), kwargs=None,
        callback=None, workers=None
):
    if workers is not None and not callable(workers):
        # (SciPy's MapWrapper reads it first, for any method and jac, and takes no false value for map)
        if isinstance(workers, np.ndarray) and workers.ndim:
            raise TypeError("only 0-dimensional arrays can be converted to Python scalars")
        if int(workers) < 1 and int(workers) != -1:
            raise RuntimeError("Number of workers specified must be -1, an int >= 1, or an object with a 'map' method")
        workers = _workers_map(workers)
    if method not in ['trf', 'dogbox', 'lm']:
        raise ValueError("`method` must be 'trf', 'dogbox' or 'lm'.")

    if jac not in ['2-point', '3-point', 'cs'] and not callable(jac):
        raise ValueError("`jac` must be '2-point', '3-point', 'cs' or "
                         "callable.")

    if tr_solver not in [None, 'exact', 'lsmr']:
        raise ValueError("`tr_solver` must be None, 'exact' or 'lsmr'.")

    if loss not in IMPLEMENTED_LOSSES and not callable(loss):
        raise ValueError(f"`loss` must be one of {IMPLEMENTED_LOSSES.keys()}"
                         " or a callable.")

    if method == 'lm' and loss != 'linear':
        raise ValueError("method='lm' supports only 'linear' loss function.")

    if verbose not in [0, 1, 2]:
        raise ValueError("`verbose` must be in [0, 1, 2].")

    if max_nfev is not None and max_nfev <= 0:
        raise ValueError("`max_nfev` must be None or positive integer.")

    if np.iscomplexobj(x0):
        raise ValueError("`x0` must be real.")

    x0 = np.atleast_1d(x0).astype(float)

    if x0.ndim > 1:
        raise ValueError("`x0` must have at most 1 dimension.")

    if isinstance(bounds, Bounds):
        lb, ub = bounds.lb, bounds.ub
        bounds = (lb, ub)
    else:
        if len(bounds) == 2:
            lb, ub = prepare_bounds(bounds, x0.shape[0])
        else:
            raise ValueError("`bounds` must contain 2 elements.")

    if method == 'lm' and not np.all((lb == -np.inf) & (ub == np.inf)):
        raise ValueError("Method 'lm' doesn't support bounds.")

    if lb.shape != x0.shape or ub.shape != x0.shape:
        raise ValueError("Inconsistent shapes between bounds and `x0`.")

    if np.any(lb >= ub):
        raise ValueError("Each lower bound must be strictly less than each "
                         "upper bound.")

    if not in_bounds(x0, lb, ub):
        raise ValueError("Initial guess is outside of provided bounds")

    x_scale = check_x_scale(x_scale, x0, method)

    ftol, xtol, gtol = check_tolerance(ftol, xtol, gtol, method)

    if method == 'trf':
        x0 = make_strictly_feasible(x0, lb, ub)

    if tr_options is None:
        tr_options = {}

    if method == 'dogbox':
        _unsupported("least_squares method='dogbox'")
    if tr_solver == 'lsmr':
        _unsupported("least_squares tr_solver='lsmr'")
    if jac == 'cs':
        _unsupported("least_squares jac='cs'")
    if jac_sparsity is not None:
        if method == 'lm':
            raise ValueError("method='lm' does not support `jac_sparsity`.")
        _unsupported("least_squares jac_sparsity")
    if method != 'lm' and isinstance(max_nfev, np.ndarray):
        max_nfev = max_nfev.item()  # (one number, or the test above had no truth value)
    if max_nfev is not None and method != 'lm' and max_nfev != np.inf and (max_nfev != max_nfev or int(max_nfev) != max_nfev):
        # (SciPy stops when the count equals the limit, so never)
        _unsupported("least_squares with non-integer max_nfev")
    if not x0.size:
        _unsupported("least_squares with empty x0")
    vector = VectorFunction(fun, jac, args, kwargs, diff_step, bounds, workers)
    f0 = vector.residual(x0)
    workspace(f0.size, x0.size)
    if f0.dtype == np.float32:
        _unsupported("least_squares with float32 residuals")
    if np.iscomplexobj(f0):
        _unsupported("least_squares with complex residuals")
    J0 = vector.derivative(x0)
    if f0.ndim != 1:
        raise ValueError("`fun` must return at most 1-d array_like. "
                         f"f0.shape: {f0.shape}")

    if not np.all(np.isfinite(f0)):
        raise ValueError("Residuals are not finite in the initial point.")

    n = x0.size
    m = f0.size

    if method == 'lm' and m < n:
        raise ValueError("Method 'lm' doesn't work when the number of "
                         "residuals is less than the number of variables.")

    loss_function = construct_loss_function(m, loss, f_scale)
    if callable(loss):
        rho = loss_function(f0)
        if rho.shape != (3, m):
            raise ValueError("The return value of `loss` callable has wrong "
                             "shape.")
        initial_cost = 0.5 * np.sum(rho[0])
    elif loss_function is not None:
        initial_cost = loss_function(f0, cost_only=True)
    else:
        initial_cost = 0.5 * product(f0, f0)

    if J0.shape != (m, n):
        raise ValueError(
            f"The return value of `jac` has wrong shape: expected {(m, n)}, "
            f"actual {J0.shape}."
        )

    if method == 'trf' and f0.size == 0:
        _unsupported("least_squares method='trf' with empty residual")
    if method == 'trf' and loss != 'linear' and (f0.dtype != np.float64 or J0.dtype != np.float64):
        _unsupported("least_squares robust loss with non-float64 residual or Jacobian")
    if np.iscomplexobj(J0):
        _unsupported("least_squares with complex Jacobian")
    if method == 'lm':
        if callback is not None:
            warn("Callback function specified, but not supported with `lm` method.",
                 stacklevel=2)
        result = call_minpack(vector, x0, f0, ftol, xtol, gtol, max_nfev, x_scale)
    else:
        tr_options.copy()  # (SciPy's exact solver reads nothing of it, but takes a copy)
        result = trf(vector, x0, f0, J0, lb, ub, ftol, xtol, gtol, max_nfev,
                     x_scale, loss_function, verbose, _wrap_callback(callback))

    result.message = TERMINATION_MESSAGES[result.status]
    result.success = result.status > 0

    if verbose >= 1:
        print(result.message)
        print(f"Function evaluations {result.nfev}, initial cost {initial_cost:.4e}, "
              f"final cost {result.cost:.4e}, "
              f"first-order optimality {result.optimality:.2e}.")

    return result
