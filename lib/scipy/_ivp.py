"""Dense implicit IVP kernels, ported from SciPy 1.18.1 (BSD-3).

See NOTICE.md and scipy/integrate/_ivp/{common,radau,bdf}.py. Matrix
products and triangular solves round in a different order from BLAS.
"""
import math
import warnings
import numpy as np
from _numpy import _ivp_dot

EPS = 2.220446049250313e-16


def _dot(a, b):
    # A single row/column takes the matrix-vector path instead.
    if a.shape[0] <= 1 or b.shape[1] <= 1 or b.dtype.kind == "c":
        return a.dot(b)
    return _ivp_dot(a, b)


def less(a, b):
    # NumPy orders complex values lexicographically.
    if a.dtype.kind == "c":
        return (a.real < b) | ((a.real == b) & (a.imag < 0))
    return a < b


def greater(a, b):
    if a.dtype.kind == "c":
        return (a.real > b) | ((a.real == b) & (a.imag > 0))
    return a > b


def string_comparison(other, reverse=False):
    op, left, right = ("greater", other, "StrDType") if reverse else ("less", "StrDType", other)
    raise np._UFuncTypeError("ufunc '%s' did not contain a loop with signature matching types "
                             "(<class 'numpy.dtypes.%s'>, <class 'numpy.dtypes.%s'>) -> None" % (op, left, right))


def validate_grid(te, t0, tf):
    if te.dtype.kind == "U":
        string_comparison("_PyFloatDType")
    if np.any(less(te, min(t0, tf))) or np.any(greater(te, max(t0, tf))):
        raise ValueError("Values in `t_eval` are not within `t_span`.")
    # Keep subtraction in the grid dtype (unsigned wrap, boolean XOR).
    d = np.diff(te)
    if (tf > t0 and np.any(less(d, 0) | (d == 0))) or (tf < t0 and np.any(greater(d, 0) | (d == 0))):
        raise ValueError("Values in `t_eval` are not properly sorted.")


def interp_x(t, t_old, h):
    # A Python t_old is weakly typed: the first subtraction takes
    # place in the grid dtype, before division by the double step.
    if isinstance(t, np.float32):
        return float(t - np.float32(t_old)) / h
    if isinstance(t, np.complex64):
        return complex(t - np.complex64(t_old)) / h
    return (t - t_old) / h


def divide_by_zero(op):
    # Scalar division doesn't signal here. Use NumPy's error state, including
    # the modes that require a callback or a log (seterrcall is unavailable).
    mode = np.geterr()["divide"]
    if mode == "print":
        import sys
        print("Warning: divide by zero encountered in " + op, file=sys.stderr)
    elif mode == "call":
        raise NameError("python callback specified for divide by zero (in  %s) but no function found." % op)
    elif mode == "log":
        raise NameError("log specified for divide by zero (in %s) but no object with write method found." % op)
    else:
        np.linalg._fp_error("divide", op)


def norm(x):
    if not x.size:
        np.linalg._fp_error("invalid", "scalar divide")
        return math.nan
    return np.float64(np.linalg.norm(x)) / x.size ** 0.5


def initial_step(fun, t, y, f, direction, order, rtol, atol, span, max_step):
    if not y.size:
        return math.inf
    if not span:
        return 0.0
    scale = atol + np.abs(y) * rtol
    d0 = norm(y / scale)
    d1 = norm(f / scale)
    h0 = 1e-6 if d0 < 1e-5 or d1 < 1e-5 else 0.01 * d0 / d1
    h0 = min(h0, span)
    f1 = fun(t + direction * h0, y + direction * h0 * f)
    d2 = norm((f1 - f) / scale) / h0 if h0 else math.nan
    if d1 <= 1e-15 and d2 <= 1e-15:
        h1 = max(1e-6, h0 * 1e-3)
    else:
        h1 = (0.01 / max(d1, d2)) ** (1 / (order + 1))
    return min(100 * h0, h1, span, max_step)


def finite(a):
    if not np.all(np.isfinite(a)):
        raise ValueError("array must not contain infs or NaNs")


def lu_factor(a):
    """Partial pivoting for both real and complex Newton systems.

    scipy.linalg.lu_solve here only handles real factors. Keep the packed
    rows and pivot sequence across Newton iterations and accepted steps.
    """
    finite(a)
    rows = a.tolist()
    piv = []
    n = len(rows)
    singular = False
    for i in range(n):
        # LAPACK's complex pivot criterion is abs(real) + abs(imag).
        p = max(range(i, n), key=lambda j: abs(rows[j][i].real) + abs(rows[j][i].imag))
        piv.append(p)
        rows[i], rows[p] = rows[p], rows[i]
        row = rows[i]
        if row[i] == 0:
            if not singular:
                from scipy.linalg import LinAlgWarning
                warnings.warn("Diagonal number %d is exactly zero. Singular matrix." % (i + 1), LinAlgWarning)
                singular = True
            continue
        inv = _complex_reciprocal(row[i]) if isinstance(row[i], complex) else 1 / row[i]
        for j in range(i + 1, n):
            other = rows[j]
            m = other[i] * inv
            other[i] = m
            for k in range(i + 1, n):
                other[k] -= m * row[k]
    return rows, piv


def _complex_reciprocal(z):
    # Match the order of operations in the complex triangular solve:
    # scale by the larger component before squaring the ratio.
    a, b = z.real, z.imag
    if abs(a) >= abs(b):
        r = b / a
        x = 1 / (a * (1 + r*r))
        return complex(x, -r*x)
    r = a / b
    x = 1 / (b * (1 + r*r))
    return complex(r*x, -x)


def solve_lu(lu, b):
    finite(b)
    rows, piv = lu
    n = len(rows)
    if b.ndim > 2:
        return np.stack([solve_lu(lu, v) for v in b])
    if b.ndim and b.shape[0] != n:
        raise ValueError("Shapes of lu %s and b %s are incompatible" % ((n, n), b.shape))
    if b.ndim > 1:
        # (a derivative with extra axes: each column is a right-hand side of its own, as scipy.linalg.lu_solve's)
        return np.stack([solve_lu(lu, b[:, j]) for j in range(b.shape[1])], axis=1)
    x = b.tolist()
    for i, p in enumerate(piv):
        x[i], x[p] = x[p], x[i]
    for i in range(n):
        for j in range(i + 1, n):
            x[j] -= x[i] * rows[j][i]
    for i in reversed(range(n)):
        pivot = rows[i][i]
        if not pivot:
            x[i] = math.nan
        elif isinstance(pivot, complex):
            x[i] *= _complex_reciprocal(pivot)
        else:
            x[i] /= pivot
        for j in range(i):
            x[j] -= x[i] * rows[j][i]
    return np.array(x, dtype=b.dtype)


NUM_JAC_DIFF_REJECT = EPS ** 0.875
NUM_JAC_DIFF_SMALL = EPS ** 0.75
NUM_JAC_DIFF_BIG = EPS ** 0.25
NUM_JAC_MIN_FACTOR = 1e3 * EPS
NUM_JAC_FACTOR_INCREASE = 10
NUM_JAC_FACTOR_DECREASE = 0.1


def num_jac(fun, t, y, f, threshold, factor):
    """Forward differences with adaptive increments and batched retries."""
    y = np.asarray(y)
    n = y.shape[0]
    if n == 0:
        return np.empty((0, 0)), factor

    if factor is None:
        factor = np.full(n, EPS ** 0.5)
    else:
        factor = factor.copy()

    # Direct the step as ODE dictates, hoping that such a step won't lead to
    # a problematic region. For complex ODEs it makes sense to use the real
    # part of f as we use steps along real axis.
    f_sign = 2 * (np.real(f) >= 0).astype(float) - 1
    y_scale = f_sign * np.maximum(threshold, np.abs(y))
    h = (y + factor * y_scale) - y

    # Increase increments that rounded away. With both y and threshold
    # zero no finite multiplier can give a usable increment.
    for i in np.nonzero(h == 0)[0]:
        if y_scale[i] == 0:
            raise ValueError("array must not contain infs or NaNs")
        while h[i] == 0:
            factor[i] *= 10
            h[i] = (y[i] + factor[i] * y_scale[i]) - y[i]

    h_vecs = np.diag(h)
    f_new = fun(t, y[:, None] + h_vecs)
    diff = f_new - f[:, None]
    max_ind = np.argmax(np.abs(diff), axis=0)
    r = np.arange(n)
    max_diff = np.abs(diff[max_ind, r])
    scale = np.maximum(np.abs(f[max_ind]), np.abs(f_new[max_ind, r]))

    diff_too_small = max_diff < NUM_JAC_DIFF_REJECT * scale
    if np.any(diff_too_small):
        ind, = np.nonzero(diff_too_small)
        new_factor = NUM_JAC_FACTOR_INCREASE * factor[ind]
        h_new = (y[ind] + new_factor * y_scale[ind]) - y[ind]
        h_vecs[ind, ind] = h_new
        f_new = fun(t, y[:, None] + h_vecs[:, ind])
        diff_new = f_new - f[:, None]
        max_ind = np.argmax(np.abs(diff_new), axis=0)
        r = np.arange(ind.shape[0])
        max_diff_new = np.abs(diff_new[max_ind, r])
        scale_new = np.maximum(np.abs(f[max_ind]), np.abs(f_new[max_ind, r]))

        update = max_diff[ind] * scale_new < max_diff_new * scale[ind]
        if np.any(update):
            update, = np.nonzero(update)
            update_ind = ind[update]
            factor[update_ind] = new_factor[update]
            h[update_ind] = h_new[update]
            diff[:, update_ind] = diff_new[:, update]
            scale[update_ind] = scale_new[update]
            max_diff[update_ind] = max_diff_new[update]

    if h.dtype.kind != "c" and np.any(np.isinf(h)) and np.any(np.isinf(diff) & np.isinf(h)):
        np.linalg._fp_error("invalid", "divide")
    diff /= h

    factor[max_diff < NUM_JAC_DIFF_SMALL * scale] *= NUM_JAC_FACTOR_INCREASE
    factor[max_diff > NUM_JAC_DIFF_BIG * scale] *= NUM_JAC_FACTOR_DECREASE
    factor = np.maximum(factor, NUM_JAC_MIN_FACTOR)

    return diff, factor


S6 = 6 ** 0.5

# Butcher tableau. A is not used directly, see below.
C = np.array([(4 - S6) / 10, (4 + S6) / 10, 1])
E = np.array([-13 - 7 * S6, -13 + 7 * S6, -1]) / 3

# Eigendecomposition of A is done: A = T L T**-1. There is 1 real eigenvalue
# and a complex conjugate pair. They are written below.
MU_REAL = 3 + 3 ** (2 / 3) - 3 ** (1 / 3)
MU_COMPLEX = (3 + 0.5 * (3 ** (1 / 3) - 3 ** (2 / 3))
              - 0.5j * (3 ** (5 / 6) + 3 ** (7 / 6)))

# These are transformation matrices.
T = np.array([
    [0.09443876248897524, -0.14125529502095421, 0.03002919410514742],
    [0.25021312296533332, 0.20412935229379994, -0.38294211275726192],
    [1, 1, 0]])
TI = np.array([
    [4.17871859155190428, 0.32768282076106237, 0.52337644549944951],
    [-4.17871859155190428, -0.32768282076106237, 0.47662355450055044],
    [0.50287263494578682, -2.57192694985560522, 0.59603920482822492]])
# These linear combinations are used in the algorithm.
TI_REAL = TI[0]
TI_COMPLEX = TI[1] + 1j * TI[2]

# Interpolator coefficients.
P = np.array([
    [13/3 + 7*S6/3, -23/3 - 22*S6/3, 10/3 + 5 * S6],
    [13/3 - 7*S6/3, -23/3 + 22*S6/3, 10/3 - 5 * S6],
    [1/3, -8/3, 10/3]])


RADAU_MAXITER = 6  # Maximum number of Newton iterations.


def solve_collocation_system(fun, t, y, h, Z0, scale, tol, LU_real, LU_complex):
    n = y.shape[0]
    M_real = MU_REAL / h
    M_complex = MU_COMPLEX / h
    multiplier = np.array([M_complex.real, M_complex.imag])

    W = _dot(TI, Z0)
    Z = Z0

    F = np.empty((3, n))
    ch = h * C

    dW_norm_old = None
    dW = np.empty_like(W)
    converged = False
    rate = None
    for k in range(RADAU_MAXITER):
        for i in range(3):
            F[i] = fun(t + ch[i], y + Z[i])

        if not np.all(np.isfinite(F)):
            break

        f_real = F.T.dot(TI_REAL) - M_real * W[0]
        # NumPy fuses the first product in each part of this complex
        # multiply. Use two real dot products with the same rounding.
        parts = np.vstack((np.column_stack((W[1], -W[2])), np.column_stack((W[2], W[1]))))
        mw = parts.dot(multiplier)
        f_complex = F.T.dot(TI_COMPLEX) - (mw[:n] + 1j * mw[n:])

        dW_real = solve_lu(LU_real, f_real)
        dW_complex = solve_lu(LU_complex, f_complex)

        dW[0] = dW_real
        dW[1] = dW_complex.real
        dW[2] = dW_complex.imag

        dW_norm = norm(dW / scale)
        if dW_norm_old is not None:
            rate = dW_norm / dW_norm_old

        if (rate is not None and (rate >= 1 or
                rate ** (RADAU_MAXITER - k) / (1 - rate) * dW_norm > tol)):
            break

        W += dW
        Z = _dot(T, W)

        if (dW_norm == 0 or
                rate is not None and rate / (1 - rate) * dW_norm < tol):
            converged = True
            break

        dW_norm_old = dW_norm

    return converged, k + 1, Z, rate


def predict_factor(h_abs, h_abs_old, error_norm, error_norm_old):
    """Hairer and Wanner's one- or two-step controller (II, IV.8)."""
    if error_norm == 0:
        return math.inf
    multiplier = 1
    if error_norm_old is not None and h_abs_old is not None:
        multiplier = h_abs / h_abs_old * (error_norm_old / error_norm) ** 0.25
    return min(1, multiplier) * error_norm ** -0.25


class RadauInterp:
    def __init__(self, t_old, t, y_old, Z):
        self.t_old = t_old
        self.h = t - t_old
        self.y_old = y_old
        self.Q = _dot(Z.T, P)

    def at_many(self, t):
        # Radau extrapolates all three stage guesses together. Preserve
        # the matrix product's rounding for the next Newton iteration.
        x = (t - self.t_old) / self.h
        return self.y_old[:, None] + _dot(self.Q, np.array([x, x*x, x*x*x]))

    def at(self, t):
        x = interp_x(t, self.t_old, self.h)
        # Q already contains the step size.
        return (self.y_old + self.Q.dot(np.array([x, x*x, x*x*x]))).tolist()


MAX_ORDER = 5
BDF_MAXITER = 4


def compute_R(order, factor):
    """Compute the matrix for changing the differences array."""
    I = np.arange(1, order + 1)[:, None]
    J = np.arange(1, order + 1)
    M = np.zeros((order + 1, order + 1))
    M[1:, 1:] = (I - 1 - factor * J) / I
    M[0] = 1
    return np.cumprod(M, axis=0)


def change_D(D, order, factor):
    """Change differences array in-place when step size is changed."""
    R = compute_R(order, factor)
    U = compute_R(order, 1)
    RU = _dot(R, U)
    D[:order + 1] = _dot(RU.T, D[:order + 1])


def solve_bdf_system(fun, t_new, y_predict, c, psi, LU, scale, tol):
    """Solve the algebraic system resulting from BDF method."""
    d = 0
    y = y_predict.copy()
    dy_norm_old = None
    converged = False
    for k in range(BDF_MAXITER):
        f = fun(t_new, y)
        if not np.all(np.isfinite(f)):
            break

        dy = solve_lu(LU, c * f - psi - d)
        dy_norm = norm(dy / scale)

        if dy_norm_old is None:
            rate = None
        else:
            rate = dy_norm / dy_norm_old

        if (rate is not None and (rate >= 1 or
                rate ** (BDF_MAXITER - k) / (1 - rate) * dy_norm > tol)):
            break

        if dy.ndim > 1:
            # (a derivative with extra axes: the state cannot hold it, NumPy's in-place addition refuses)
            raise ValueError("non-broadcastable output operand with shape (%d,) doesn't match the broadcast shape (%s)"
                             % (len(y), ",".join(map(str, dy.shape))))
        y += dy
        d += dy

        if (dy_norm == 0 or
                rate is not None and rate / (1 - rate) * dy_norm < tol):
            converged = True
            break

        dy_norm_old = dy_norm

    return converged, k + 1, y, d


class BdfInterp:
    def __init__(self, t, h, order, D):
        self.shift = t - h * np.arange(order)
        self.denom = h * (1 + np.arange(order))
        self.D = D[:order + 1].copy()
        self.y_old = self.D[0]  # DenseOutput needs the state dimension.

    def at(self, t):
        p = np.cumprod((t - self.shift) / self.denom)
        return (self.D[0] + self.D[1:].T.dot(p)).tolist()
