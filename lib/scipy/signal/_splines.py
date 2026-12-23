"""Adapted from SciPy 1.18.1 signal/_spline_filters.py (BSD-3-Clause, see NOTICE.md)."""

import math

import numpy as np
from numpy import (
    abs,
    add,
    arange,
    atleast_1d,
    complex64,
    cos,
    float32,
    floor,
    greater,
    moveaxis,
    r_,
    sin,
    tan,
    zeros_like,
)

from ._arraytools import axis_reverse, axis_slice
from ._filter import lfilter, lfiltic, sosfilt
from ._support import _unsupported, xp_promote


def _coeff_smooth(lam):
    xi = 1 - 96 * lam + 24 * lam * math.sqrt(3 + 144 * lam)
    omeg = math.atan2(math.sqrt(144 * lam - 1), math.sqrt(xi))
    rho = (24 * lam - 1 - math.sqrt(xi)) / (24 * lam)
    rho = rho * math.sqrt((48 * lam + 24 * lam * math.sqrt(3 + 144 * lam)) / xi)
    return (rho, omeg)


def _hc(k, cs, rho, omega):
    return cs / sin(omega) * rho**k * sin(omega * (k + 1)) * greater(k, -1)


def _hs(k, cs, rho, omega):
    c0 = cs * cs * (1 + rho * rho) / (1 - rho * rho) / (1 - 2 * rho * rho * cos(2 * omega) + rho**4)
    ak = abs(k)
    gamma = (1 - rho * rho) / (1 + rho * rho) / tan(omega)
    return c0 * rho**ak * (cos(omega * ak) + gamma * sin(omega * ak))


def _cubic_smooth_coeff(signal, lamb):
    signal = np.asarray(signal)
    rho, omega = _coeff_smooth(lamb)
    cs = 1 - 2 * rho * cos(omega) + rho * rho
    K = len(signal)
    k = arange(K)
    zi_2 = _hc(0, cs, rho, omega) * signal[0] + add.reduce(_hc(k + 1, cs, rho, omega) * signal)
    zi_1 = (
        _hc(0, cs, rho, omega) * signal[0]
        + _hc(1, cs, rho, omega) * signal[1]
        + add.reduce(_hc(k + 2, cs, rho, omega) * signal)
    )
    zi = lfiltic(cs, r_[1, -2 * rho * cos(omega), rho * rho], r_[zi_1, zi_2])
    zi = zi.reshape(1, -1)
    sos = r_[cs, 0, 0, 1, -2 * rho * cos(omega), rho * rho]
    sos = sos.reshape(1, -1)
    yp, _ = sosfilt(sos, signal[2:], zi=zi)
    yp = r_[zi_2, zi_1, yp]
    zi_2 = add.reduce((_hs(k, cs, rho, omega) + _hs(k + 1, cs, rho, omega)) * signal[::-1])
    zi_1 = add.reduce((_hs(k - 1, cs, rho, omega) + _hs(k + 2, cs, rho, omega)) * signal[::-1])
    zi = lfiltic(cs, r_[1, -2 * rho * cos(omega), rho * rho], r_[zi_1, zi_2])
    zi = zi.reshape(1, -1)
    y, _ = sosfilt(sos, yp[-3::-1], zi=zi)
    y = r_[y[::-1], zi_1, zi_2]
    return y


def _cubic_coeff(signal):
    signal = np.asarray(signal)
    zi = -2 + math.sqrt(3)
    K = len(signal)
    powers = zi ** np.arange(K)
    if K == 1:
        yplus = signal[0] + zi * add.reduce(powers * signal)
        output = zi / (zi - 1) * yplus
        return atleast_1d(output)
    state = lfiltic(1, np.r_[1, -zi], np.atleast_1d(add.reduce(powers * signal)))
    b = np.ones(1)
    a = np.r_[1, -zi]
    yplus, _ = lfilter(b, a, signal, zi=state)
    out_last = zi / (zi - 1) * yplus[K - 1]
    state = lfiltic(-zi, r_[1, -zi], np.atleast_1d(out_last))
    b = np.asarray([-zi])
    output, _ = lfilter(b, a, yplus[-2::-1], zi=state)
    output = np.r_[output[::-1], out_last]
    return output * 6.0


def _quadratic_coeff(signal):
    signal = np.asarray(signal)
    zi = -3 + 2 * math.sqrt(2.0)
    K = len(signal)
    powers = zi ** np.arange(K)
    if K == 1:
        yplus = signal[0] + zi * np.add.reduce(powers * signal)
        output = zi / (zi - 1) * yplus
        return atleast_1d(output)
    state = lfiltic(1, np.r_[1, -zi], np.atleast_1d(np.add.reduce(powers * signal)))
    b = np.ones(1)
    a = np.r_[1, -zi]
    yplus, _ = lfilter(b, a, signal, zi=state)
    out_last = zi / (zi - 1) * yplus[K - 1]
    state = lfiltic(-zi, r_[1, -zi], np.atleast_1d(out_last))
    b = np.asarray([-zi])
    output, _ = lfilter(b, a, yplus[-2::-1], zi=state)
    output = np.r_[output[::-1], out_last]
    return output * 8.0


def compute_root_from_lambda(lamb):
    tmp = math.sqrt(3 + 144 * lamb)
    xi = 1 - 96 * lamb + 24 * lamb * tmp
    omega = math.atan(math.sqrt((144 * lamb - 1.0) / xi))
    tmp2 = math.sqrt(xi)
    r = (24 * lamb - 1 - tmp2) / (24 * lamb) * math.sqrt(48 * lamb + 24 * lamb * tmp) / tmp2
    return (r, omega)


def cspline1d(signal, lamb=0.0):
    """Compute cubic spline coefficients for rank-1 array."""
    if lamb != 0.0:
        ret = _cubic_smooth_coeff(signal, lamb)
    else:
        ret = _cubic_coeff(signal)
    return np.asarray(ret)


def qspline1d(signal, lamb=0.0):
    """Compute quadratic spline coefficients for rank-1 array."""
    if lamb != 0.0:
        raise ValueError("Smoothing quadratic splines not supported yet.")
    else:
        return np.asarray(_quadratic_coeff(signal))


def collapse_2d(x, axis):
    x = moveaxis(x, axis, -1)
    x_shape = x.shape
    x = x.reshape(-1, x.shape[-1])
    if not x.flags.c_contiguous:
        x = x.copy()
    return (x, x_shape)


def symiirorder_nd(func, input, *args, axis=-1, **kwargs):
    axis = axis % input.ndim
    input_shape = input.shape
    input_ndim = input.ndim
    if input.ndim > 1:
        input, input_shape = collapse_2d(input, axis)
    out = func(input, *args, **kwargs)
    if input_ndim > 1:
        out = out.reshape(input_shape)
        out = moveaxis(out, -1, axis)
        if not out.flags.c_contiguous:
            out = out.copy()
    return out


def qspline2d(signal, lamb=0.0, precision=-1.0):
    """Coefficients for 2-D quadratic (2nd order) B-spline."""
    if precision < 0.0 or precision >= 1.0:
        if signal.dtype in [float32, complex64]:
            precision = 0.001
        else:
            precision = 1e-06
    if lamb > 0:
        raise ValueError("lambda must be negative or zero")
    r = -3 + 2 * math.sqrt(2.0)
    c0 = -r * 8.0
    z1 = r
    out = symiirorder_nd(symiirorder1, signal, c0, z1, precision, axis=-1)
    out = symiirorder_nd(symiirorder1, out, c0, z1, precision, axis=0)
    return out


def cspline2d(signal, lamb=0.0, precision=-1.0):
    """Coefficients for 2-D cubic (3rd order) B-spline."""
    signal = np.asarray(signal)
    if precision < 0.0 or precision >= 1.0:
        if signal.dtype in [np.float32, np.complex64]:
            precision = 0.001
        else:
            precision = 1e-06
    if lamb <= 1 / 144.0:
        r = -2 + math.sqrt(3.0)
        out = symiirorder_nd(symiirorder1, signal, -r * 6.0, r, precision=precision, axis=-1)
        out = symiirorder_nd(symiirorder1, out, -r * 6.0, r, precision=precision, axis=0)
        return out
    r, omega = compute_root_from_lambda(lamb)
    out = symiirorder_nd(symiirorder2, signal, r, omega, precision=precision, axis=-1)
    out = symiirorder_nd(symiirorder2, out, r, omega, precision=precision, axis=0)
    return np.asarray(out)


def cspline1d_eval(cj, newx, dx=1.0, x0=0):
    """Evaluate a cubic spline at the new set of points."""
    newx = (np.asarray(newx) - x0) / float(dx)
    cj = np.asarray(cj)
    if cj.size == 0:
        raise ValueError("Spline coefficients 'cj' must not be empty.")
    res = zeros_like(newx, dtype=cj.dtype)
    if res.size == 0:
        return np.asarray(res)
    N = len(cj)
    cond1 = newx < 0
    cond2 = newx > N - 1
    cond3 = ~(cond1 | cond2)
    res[cond1] = cspline1d_eval(cj, -newx[cond1])
    res[cond2] = cspline1d_eval(cj, 2 * (N - 1) - newx[cond2])
    newx = newx[cond3]
    if newx.size == 0:
        return np.asarray(res)
    result = zeros_like(newx, dtype=cj.dtype)
    jlower = floor(newx - 2).astype(int) + 1
    for i in range(4):
        thisj = jlower + i
        indj = thisj.clip(0, N - 1)
        result += cj[indj] * _cubic(newx - thisj)
    res[cond3] = result
    return np.asarray(res)


def qspline1d_eval(cj, newx, dx=1.0, x0=0):
    """Evaluate a quadratic spline at the new set of points."""
    newx = (np.asarray(newx) - x0) / dx
    res = np.zeros_like(newx)
    if res.size == 0:
        return np.asarray(res)
    cj = np.asarray(cj)
    if cj.size == 0:
        raise ValueError("Spline coefficients 'cj' must not be empty.")
    N = len(cj)
    cond1 = newx < 0
    cond2 = newx > N - 1
    cond3 = ~(cond1 | cond2)
    res[cond1] = qspline1d_eval(cj, -newx[cond1])
    res[cond2] = qspline1d_eval(cj, 2 * (N - 1) - newx[cond2])
    newx = newx[cond3]
    if newx.size == 0:
        return np.asarray(res)
    result = zeros_like(newx)
    jlower = floor(newx - 1.5).astype(int) + 1
    for i in range(3):
        thisj = jlower + i
        indj = thisj.clip(0, N - 1)
        result += cj[indj] * _quadratic(newx - thisj)
    res[cond3] = result
    return np.asarray(res)


def symiirorder1(signal, c0, z1, precision=-1.0):
    """Implement a smoothing IIR filter with mirror-symmetric boundary conditions using a cascade of first-order sections."""
    signal = xp_promote(signal, force_floating=True)
    signal = np.asarray(signal)
    if abs(z1) >= 1:
        raise ValueError("|z1| must be less than 1.0")
    if signal.ndim > 2:
        raise ValueError("Input must be 1D or 2D")
    squeeze_dim = False
    if signal.ndim == 1:
        signal = signal[None, :]
        squeeze_dim = True
    y0 = symiirorder1_ic(signal, z1, precision)
    b = np.ones(1, dtype=signal.dtype)
    a = np.r_[1, -z1]
    a = a.astype(signal.dtype)
    zii = y0 * z1
    y1, _ = lfilter(b, a, axis_slice(signal, 1), zi=zii)
    y1 = np.c_[y0, y1]
    b = np.asarray([c0], dtype=signal.dtype)
    out_last = -c0 / (z1 - 1.0) * axis_slice(y1, -1)
    zii = out_last * z1
    out, _ = lfilter(b, a, axis_slice(y1, -2, step=-1), zi=zii)
    out = np.c_[axis_reverse(out), out_last]
    if squeeze_dim:
        out = out[0]
    return np.asarray(out)


def symiirorder2(input, r, omega, precision=-1.0):
    """Implement a smoothing IIR filter with mirror-symmetric boundary conditions using a cascade of second-order sections."""
    input = xp_promote(input, force_floating=True)
    input = np.ascontiguousarray(input)
    if r >= 1.0:
        raise ValueError("r must be less than 1.0")
    if input.ndim > 2:
        raise ValueError("Input must be 1D or 2D")
    squeeze_dim = False
    if input.ndim == 1:
        input = input[None, :]
        squeeze_dim = True
    if np.iscomplexobj(input):
        raise TypeError(f"Cannot cast array data from {input.dtype!r} to dtype('float64') according to the rule 'safe'")
    precision = _precision(input, precision)
    rsq = r * r
    a2 = 2 * r * math.cos(omega)
    a3 = -rsq
    cs = 1 - 2 * r * math.cos(omega) + rsq
    sos = np.asarray([cs, 0, 0, 1, -a2, -a3], dtype=input.dtype)

    # SciPy's boundary routines take C doubles, even for float32 signals.
    # Comparing a NumPy float32 directly with pi would round pi to float32.
    r = float(r)
    omega = float(omega)
    gain = float(input.dtype.type(1 - 2 * r * math.cos(omega) + r * r))
    ic_fwd = symiirorder2_ic_fwd(input, gain, r, omega, precision)

    # Apply first the system cs / (1 - a2 * z^-1 - a3 * z^-2)
    # Compute the initial conditions in the form expected by sosfilt
    coef = np.asarray([[a3, a2], [0, a3]], dtype=input.dtype)
    zi = np.matmul(coef, ic_fwd[:, :, None])[:, :, 0]

    y_fwd, _ = sosfilt(sos, axis_slice(input, 2), zi=zi[None])
    y_fwd = np.c_[ic_fwd, y_fwd]

    # Then compute the symmetric backward starting conditions
    ic_bwd = symiirorder2_ic_bwd(input, gain, r, omega, precision)

    # Apply the system cs / (1 - a2 * z^1 - a3 * z^2)
    # Compute the initial conditions in the form expected by sosfilt
    zi = np.matmul(coef, ic_bwd[:, :, None])[:, :, 0]
    y, _ = sosfilt(sos, axis_slice(y_fwd, -3, step=-1), zi=zi[None])
    out = np.c_[axis_reverse(y), axis_reverse(ic_bwd)]

    if squeeze_dim:
        out = out[0]

    return np.asarray(out)


def sepfir2d(input, hrow, hcol):
    """Filter rows and columns with odd FIR kernels and mirror extension."""
    from ._filter import _direct

    x = np.asarray(input)
    dtype = np.result_type(x, np.float32)
    row, col = np.asarray(hrow, dtype), np.asarray(hcol, dtype)
    for a, rank in ((x, 2), (row, 1), (col, 1)):
        if a.ndim != rank:
            depth = "small" if a.ndim < rank else "large"
            raise ValueError(f"object of too {depth} depth for desired array")
    if row.size % 2 != 1 or col.size % 2 != 1:
        raise ValueError("hrow and hcol must be odd length")
    y = _direct(x.astype(dtype), row[None, :], "same", True, 4)
    return _direct(y, col[:, None], "same", True, 4)


def _cubic(x):
    t = abs(x)
    return np.where(t < 1, 2 / 3 - t * t + t**3 / 2, np.maximum(2 - t, 0) ** 3 / 6)


def _quadratic(x):
    t = abs(x)
    return np.where(t < 0.5, 0.75 - t * t, np.maximum(1.5 - t, 0) ** 2 / 2)


def _precision(x, precision):
    single = x.dtype in (np.float32, np.complex64)
    if not 0 < precision <= 1:
        precision = 1e-6 if single else 1e-11
    return np.float32(precision) if single else float(precision)


def symiirorder1_ic(signal, z1, precision):
    precision = _precision(signal, precision)
    # The initial condition uses the pole in the signal's precision.
    z1 = signal.dtype.type(z1 if np.iscomplexobj(signal) else np.real(z1))
    if abs(z1) >= 1:
        raise ValueError("|z1| must be less than 1.0")
    # Only the initial sum walks consecutive storage in row-sized blocks.
    # Fortran-contiguous arrays expose all those values in memory order.
    if signal.flags.f_contiguous and not signal.flags.c_contiguous:
        signal = signal.ravel(order="K").reshape(signal.shape)
    value = signal[:, :1].copy()
    weight = signal.dtype.type(1)
    for j in range(signal.shape[1] - 1):
        weight *= z1
        value += weight * signal[:, j : j + 1]
        if abs(weight) <= precision:
            # A strided view may not contain the samples that walk needs.
            if not signal.flags.c_contiguous and (j or signal.shape[0] > 1):
                _unsupported("symiirorder1 with noncontiguous boundary samples")
            return value
    raise ValueError("Sum to find symmetric boundary conditions did not converge.")


def _boundary_sum(x, weights, tol_sq, total=None):
    # Accumulate directly into the starting value to round each addition
    # in the signal dtype. The last sample is the convergence limit.
    if total is None:
        total = np.zeros(x.shape[0], dtype=x.dtype)
    for j in range(x.shape[1] - 1):
        weight = weights[j]
        total += weight * x[:, j]
        if weight * weight <= tol_sq:
            return total
    raise ValueError("Sum to find symmetric boundary conditions did not converge.")


def symiirorder2_ic_fwd(x, cs, rho, omega, precision):
    k = np.arange(x.shape[1] + 2)
    if omega == 0 or omega == math.pi:
        pole = rho if omega == 0 else -rho
        hc = cs * pole**k * (k + 1)
    else:
        hc = cs * rho**k * sin(omega * (k + 1)) / math.sin(omega)
    hc = hc.astype(x.dtype)
    tol_sq = precision * precision
    first = _boundary_sum(x, hc[1:], tol_sq, hc[0] * x[:, 0])
    second = _boundary_sum(x, hc[2:], tol_sq, hc[0] * x[:, 1] + hc[1] * x[:, 0])
    return np.column_stack((first, second))


def symiirorder2_ic_bwd(x, cs, rho, omega, precision):
    k = abs(np.arange(-1, x.shape[1] + 2))
    rsq = rho * rho
    gamma = (1 - rsq) / (1 + rsq)
    # SciPy rounds both cs squared and the resulting gain before using
    # them in double-precision expressions.
    cssq = float(x.dtype.type(cs * cs))
    if omega == 0 or omega == math.pi:
        d = 1 - rsq
        c0 = cssq * ((1 + rsq) / (d * d * d))
        # At pi only the linear term alternates.
        linear = k if omega == 0 else k * (-1.0) ** k
        factor = 1 + gamma * linear
    else:
        c0 = cssq * (1 + rsq) / (1 - rsq) / (1 - 2 * rsq * math.cos(2 * omega) + rsq * rsq)
        factor = cos(omega * k) + (gamma / math.tan(omega)) * sin(omega * k)
    hs = (float(x.dtype.type(c0)) * rsq ** (0.5 * k) * factor).astype(x.dtype)
    # Unlike the forward sum, the backward sum compares the squared
    # weight directly with precision.
    last = _boundary_sum(x[:, ::-1], hs[1:-2] + hs[2:-1], precision)
    prev = _boundary_sum(x[:, ::-1], hs[:-3] + hs[3:], precision)
    return np.column_stack((last, prev))
