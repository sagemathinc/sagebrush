"""Adapted from SciPy 1.18.1 signal/_spline_filters.py (BSD-3-Clause, see NOTICE.md)."""

import math

import numpy as np
from _numpy import _admit_work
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
from ._support import xp_promote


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
    signal = np.asarray(xp_promote(signal, force_floating=True))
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
    precision = float(_precision(input, precision))
    # The boundary values are full sums over the mirrored signal, and a
    # float32 signal is filtered in double and rounded once. SciPy cuts the
    # last two samples' sums at sqrt(precision), rounds every step to float32
    # for such a signal, and has the wrong sign in those samples' weights at
    # omega = pi (test/scipy_signal_mirror.py).
    x = input.astype(np.float64)
    r = float(r)
    omega = float(omega)
    if r <= -1:
        # The mirrored signal's sums diverge: SciPy's, cut at the precision
        out = _symiirorder2_diverging(input, r, omega, precision)
        return out[0] if squeeze_dim else out
    _scipy_boundary_weights(x.shape[1], input.dtype, r, omega, precision)
    pole = _pole(r, omega)
    ic_fwd, ic_bwd = _symiirorder2_ends(x, pole)

    # Apply first the system cs / (1 - a2 * z^-1 - a3 * z^-2), then
    # cs / (1 - a2 * z^1 - a3 * z^2).
    if pole[2] < 1e-2 and x.shape[1] > 2:
        y_fwd = _smooth_near(x, ic_fwd, pole)
        out = _smooth_near(y_fwd[:, ::-1], ic_bwd, pole)[:, ::-1]
    else:
        out = _smooth(x, ic_fwd, ic_bwd, pole[3], 2 * r * math.cos(omega), -r * r)
    out = out.astype(input.dtype)

    if squeeze_dim:
        out = out[0]

    return np.asarray(out)


def _smooth(x, ic_fwd, ic_bwd, cs, a2, a3):
    sos = np.asarray([cs, 0, 0, 1, -a2, -a3], dtype=x.dtype)
    # The states sosfilt expects
    coef = np.asarray([[a3, a2], [0, a3]], dtype=x.dtype)
    zi = np.matmul(coef, ic_fwd[:, :, None])[:, :, 0]
    y_fwd, _ = sosfilt(sos, axis_slice(x, 2), zi=zi[None])
    y_fwd = np.c_[ic_fwd, y_fwd]
    zi = np.matmul(coef, ic_bwd[:, :, None])[:, :, 0]
    y, _ = sosfilt(sos, axis_slice(y_fwd, -3, step=-1), zi=zi[None])
    return np.c_[axis_reverse(y), axis_reverse(ic_bwd)]


def _pole(r, omega):
    """(m, delta, near, cs, fall, flip) for the pole r * exp(i * omega), abs(r) < 1.

    m = abs(r), and delta is its angle from the real axis, from pi where flip
    is set. near = abs(1 - m * exp(i * delta))**2, the gain cs =
    1 - 2 * r * cos(omega) + r**2 and fall = 1 - r**2, each without the
    cancellation of those formulas as the pole approaches 1 or -1."""
    m = abs(r)
    cosine, sine = math.cos(omega), abs(math.sin(omega))
    flip = (cosine < 0) != (r < 0)
    # (measured without subtracting a rounded pi)
    delta = math.atan2(sine, abs(cosine))
    near = (1 - m) ** 2 + 4 * m * math.sin(delta / 2) ** 2
    cs = (1 - m) ** 2 + 4 * m * math.cos(delta / 2) ** 2 if flip else near
    return m, delta, near, cs, (1 - m) * (1 + m), flip


def _smooth_near(x, ends, pole):
    """One pass of the filter from its first two outputs, for a pole near 1 or -1.

    The usual recurrence y[k] = cs x[k] + a2 y[k-1] + a3 y[k-2] loses the
    gain to rounding there. This is the same one for the steps d[k] =
    y[k] - y[k-1]: d[k] = d[k-1] - fall d[k-1] + cs x[k] - near y[k-1].
    A pole near -1 becomes one near 1 when every other sign changes."""
    _, _, near, cs, fall, flip = pole
    sign = -1.0 if flip else 1.0
    out = np.empty(x.shape)
    for i, (row, (y0, y1)) in enumerate(zip(x.tolist(), ends.tolist())):
        y = sign * y1
        d = y - y0
        done, s = [y0, y1], 1.0
        for v in row[2:]:
            d += cs * s * v - near * y - fall * d
            y += d
            done.append(s * y)
            s *= sign
        out[i] = done
    return out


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
    # Sum each row's own samples. SciPy reads consecutive storage here, so for
    # a strided or Fortran-ordered input it sums samples of other rows or
    # samples outside the input (test/scipy_signal_mirror.py).
    value = signal[:, :1].copy()
    weight = signal.dtype.type(1)
    for j in range(signal.shape[1] - 1):
        weight *= z1
        value += weight * signal[:, j : j + 1]
        # (squares, as SciPy compares: float32 ones may both underflow to 0)
        if abs(weight) ** 2 <= precision * precision:
            return value
    raise ValueError("Sum to find symmetric boundary conditions did not converge.")


def _scipy_boundary_weights(n, dtype, r, omega, precision):
    """SciPy's boundary weights, each with the number of samples that reach the precision.

    Refuse a signal too short for that. These are SciPy's formulas, in the
    signal's dtype and with its wrong sign at pi, so that the same calls are
    refused. They play no other part in the result unless r <= -1."""
    rsq = r * r
    gamma = (1 - rsq) / (1 + rsq)
    ends = omega == 0 or omega == math.pi
    alternate = -1.0 if omega == math.pi else 1.0
    cs = float(dtype.type(1 - 2 * r * math.cos(omega) + rsq))
    cssq = float(dtype.type(cs * cs))
    if ends:
        c0 = cssq * ((1 + rsq) / (1 - rsq) ** 3) if rsq != 1 else math.inf * cssq  # (nan for 0 / 0)
    else:
        c0 = (1 - rsq) * (1 - 2 * rsq * math.cos(2 * omega) + rsq * rsq)
        c0 = cssq * (1 + rsq) / c0 if c0 else math.inf * cssq
    c0 = float(dtype.type(c0))

    def hc(k):
        if ends:
            return (cs * (alternate * r) ** k * (k + 1)).astype(dtype)
        return (cs * r**k * sin(omega * (k + 1)) / math.sin(omega)).astype(dtype)

    def hs(k):
        k = abs(k)
        factor = 1 + gamma * k * alternate**k if ends else cos(omega * k) + gamma / math.tan(omega) * sin(omega * k)
        return (c0 * abs(r) ** k * factor).astype(dtype)

    sums = [
        (lambda k: hc(k + 1), precision * precision),
        (lambda k: hc(k + 2), precision * precision),
        (lambda k: hs(k) + hs(k + 1), precision),
        (lambda k: hs(k - 1) + hs(k + 2), precision),
    ]
    found = []
    for f, limit in sums:
        # Most weights get there within a few hundred samples.
        start, stop = 0, 256
        while start < n - 1:
            # (a nan weight passes, as in SciPy)
            small = np.flatnonzero(~(f(np.arange(start, min(stop, n - 1))) ** 2 > limit))
            if len(small):
                break
            start, stop = stop, 4 * stop
        else:
            raise ValueError("Sum to find symmetric boundary conditions did not converge.")
        found.append((f, start + int(small[0]) + 1))
    return cs, hc(np.arange(2)), found


def _symiirorder2_diverging(x, r, omega, precision):
    """What SciPy returns for r <= -1, in the signal's dtype."""
    cs, hc, found = _scipy_boundary_weights(x.shape[1], x.dtype, r, omega, precision)

    def add(total, signal, weights):
        # (each addition rounded in the signal's dtype, as SciPy's loop)
        f, count = weights
        for j, w in enumerate(f(np.arange(count))):
            total = total + w * signal[:, j]
        return total

    back = x[:, ::-1]
    zero = np.zeros(x.shape[0], dtype=x.dtype)
    ic_fwd = np.column_stack((add(hc[0] * x[:, 0], x, found[0]), add(hc[0] * x[:, 1] + hc[1] * x[:, 0], x, found[1])))
    ic_bwd = np.column_stack((add(zero, back, found[2]), add(zero, back, found[3])))
    return _smooth(x, ic_fwd, ic_bwd, cs, 2 * r * math.cos(omega), -r * r)


def _symiirorder2_ends(x, pole):
    """The first two samples after the causal half of the filter and the last two (last first) after both halves."""
    n = x.shape[1]
    r, delta, near, cs, fall, flip = pole
    cosine = math.cos(delta)
    # The weights are combinations of r**k cos(k omega) and r**k sin(k omega).
    # The mirrored signal repeats after 2n samples, so those weights and their
    # sums over all repeats are enough, as far as r**k matters to a double.
    size = 2 * n
    if 0 < r:
        size = min(size, math.ceil(math.log(1e-31) / math.log(r)))
    elif r == 0:
        size = 0
    size += 4
    _admit_work(12 * 8 * size, "scipy.signal.symiirorder2")
    k = np.arange(size)
    # s = r**k sin(k angle) / sin(angle), or its limit
    tiny = delta < 1e-15
    c = r**k * cos(delta * k)
    s = r**k * (k if tiny else sin(delta * k) / math.sin(delta))
    q = r * r
    c0 = cs * cs * (1 + q) / (fall * (fall * fall + 4 * q * math.sin(delta) ** 2))
    sign = 1.0 - 2.0 * (k % 2) if flip else 1.0

    def responses(c, s):
        # The impulse responses of the causal half and of both halves
        return cs * sign * (c + cosine * s), c0 * sign * (c + fall / (1 + q) * cosine * s)

    hc, hs = responses(c, s)
    # Sum each weight over the repeats: z**k / (1 - z**(2n)), z = r exp(i delta).
    repeat = r ** (2 * n)
    u = (-math.expm1(2 * n * math.log(r)) if r else 1.0) + 2 * repeat * math.sin(n * delta) ** 2
    v = repeat * (2 * n if tiny else math.sin(2 * n * delta) / math.sin(delta))
    square = math.sin(delta) ** 2
    norm = u * u + v * v * square
    gc, gs = responses((c * u - s * v * square) / norm, (c * v + s * u) / norm)

    def folded(weights):
        # The weight of each sample of the signal mirrored at both ends
        weights = weights[: 2 * n]
        i = np.arange(len(weights))
        return np.bincount(np.minimum(i, 2 * n - 1 - i), weights, n)

    first, second = folded(gc[1:]), folded(gc[2:])
    first[0] += hc[0]
    second[1] += hc[0]
    second[0] += hc[1]
    before = hs[1] + (gs[2 * n - 1] if size >= 2 * n else 0.0)
    last, previous = folded(gs[:-1] + gs[1:]), folded(np.r_[before, gs[:-3]] + gs[2:])
    back = x[:, ::-1]
    return np.column_stack((x @ first, x @ second)), np.column_stack((back @ last, back @ previous))
