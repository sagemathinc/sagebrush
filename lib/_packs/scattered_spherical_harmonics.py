"""Spherical harmonics over the kernels of engine/algo-scattered-spherical-harmonics.

scipy.special's sph_harm_y, sph_harm_y_all, sph_legendre_p and sph_legendre_p_all, with the arguments, results and messages of SciPy
1.18.1.  Where they part: a value that SciPy loses is given (SciPy has NaN or 0 for many functions of a degree of some hundreds,
sph_harm_y(700, 0, 1.0, 0.4) say); a longitude beyond 2 pi is reduced first, so its digits count; and single precision rounds the
result in double precision once.
"""

from operator import index

import numpy as np
import _algos

_MAX_DEGREE = 2**29  # (where one order is computed; engine/algo-scattered-spherical-harmonics)
_ERRORS = {
    -10: (ValueError, "the degree is beyond the index arithmetic, 536870912"),
    -11: (ValueError, "more numbers than the address space has places for"),
}

# ------------------------------------------------------------------ scipy.special


def _refused(name):
    return TypeError(f"ufunc '{name}' not supported for the input types, and the inputs could not be safely coerced to any "
                     "supported types according to the casting rule ''safe''")


def _order(diff_n, orders="0, 1, and 2", table=False):
    """diff_n as SciPy takes it: an array of one number without a dimension is a number too, and 1.0 where no table is asked for"""
    if isinstance(diff_n, np.ndarray) and diff_n.ndim == 0:
        diff_n = diff_n[()]
    if isinstance(diff_n, (str, complex)) or not np.isscalar(diff_n):
        raise TypeError("diff_n must be a non-negative integer")
    d = int(diff_n) if np.isfinite(diff_n) else -1
    if d != diff_n or d < 0:
        raise ValueError("diff_n must be a non-negative integer")
    if d > 2:
        raise ValueError(f"diff_n is currently only implemented for orders {orders}, received: {diff_n}.")
    return index(diff_n) if table and not isinstance(diff_n, np.bool_) else d


def _angles(name, args):
    """float64 arrays, and whether SciPy's loop for them is the one in single precision"""
    args = [np.asarray(a) for a in args]
    if not all(a.dtype.kind in "biuf" and np.can_cast(a.dtype, "d", "safe") or a.dtype in ("int64", "uint64") for a in args):
        raise _refused(name)
    single = all(np.can_cast(a.dtype, "f", "safe") for a in args)
    return [a.astype(np.float64) for a in args], single


def _integers(name, args):
    args = [np.asarray(a) for a in args]
    if not all(a.dtype.kind in "biu" and np.can_cast(a.dtype, "l", "safe") for a in args):
        raise _refused(name)
    return [a.astype(np.int64) for a in args]


def _broadcast(args, extra, diff):
    try:
        return np.broadcast_shapes(*(a.shape for a in args))
    except ValueError:
        new = ",newaxis" * extra
        shown = " ".join("()->()" if a.ndim == 0 else "({0}{1})->({0}{2})".format(",".join(map(str, a.shape)), "," * (a.ndim == 1), new)
                         for a in args)
        raise ValueError(f"operands could not be broadcast together with remapped shapes [original->remapped]: {shown}  "
                         f"and requested shape ({','.join([str(diff + 1)] * extra)})") from None


def _colatitudes(theta):
    """theta in [0, pi] with the same cosine and |sine|, the factor of d/dtheta, and where theta is no number"""
    bad = ~np.isfinite(theta)
    t = np.where(bad, 0.0, theta)
    out = (t < 0) | (t > np.pi)
    if not out.any():
        return t, None, bad
    s = np.sin(t)
    return np.where(out, np.arctan2(np.abs(s), np.cos(t)), t), np.where(out & (s < 0), -1.0, 1.0), bad


def _turns(phi):
    """phi, brought to [-pi, pi] where it is beyond a turn: m times a large angle has lost the digits that count"""
    far = np.abs(phi) > 2 * np.pi
    if not far.any():
        return phi
    with np.errstate(invalid="ignore"):
        return np.where(far, np.arctan2(np.sin(phi), np.cos(phi)), phi)


def _call(kernel, arrays, numbers):
    r = _algos.call("scattered", "spherical-harmonics-" + kernel, arrays, numbers)
    if type(r) is int:
        raise _ERRORS[r][0](_ERRORS[r][1])
    return r


def _legendre(n, m, theta, shape, diff):
    """the orthonormal functions with SciPy's sign and their derivatives, of the shape (diff + 1,) + shape"""
    n, m, theta = (np.broadcast_to(a, shape).reshape(-1) for a in (n, m, theta))
    if n.size and n.max() > _MAX_DEGREE:
        raise ValueError(f"degrees above {_MAX_DEGREE} are beyond the arithmetic of the recurrence")
    t, sign, bad = _colatitudes(theta)
    none = (n < 0) | (m > n) | (m < -n)
    l = np.where(none, 0, n)
    q = np.where(none, 1, np.abs(m))
    p, = _call("at", (l.astype(np.uint32), q.astype(np.uint32), np.ascontiguousarray(t)),
               (diff, int(l.max()) if l.size else 0, int(q.max()) if q.size else 0))
    if sign is not None and diff:
        p[1] *= sign
    odd = (m > 0) & (m % 2 == 1)
    if odd.any():
        p = np.where(odd, 0.0 - p, p)
        # (SciPy's zero at the pole is -0 where its recurrence has just begun)
        p[0, odd & (m == 1) & (n > 0) & (n <= 2) & (theta == 0)] = -0.0
    if bad.any():
        p[:, bad & ~none & (n > 0)] = np.nan
    return p.reshape((diff + 1,) + shape)


def _table(n, m, theta, diff):
    """the same for all degrees to n and the orders 0, 1, ..., m, -m, ..., -1"""
    t, sign, bad = _colatitudes(theta.reshape(-1))
    top = min(n, m)
    got, = _call("table", (np.ascontiguousarray(t),), (diff, n, top))
    if sign is not None and diff:
        got[1] *= sign
    if bad.any():
        # (0 above the degree, and degree 0 is constant)
        for l in range(1, n + 1):
            got[:, l, :min(l, top) + 1, bad] = np.nan
    p = np.zeros((diff + 1, n + 1, 2 * m + 1, t.size))
    p[:, :, 0:top + 1:2] = got[:, :, 0::2]
    p[:, :, 1:top + 1:2] = 0.0 - got[:, :, 1::2]
    if top:
        p[0, 1:3, 1, theta.reshape(-1) == 0] = -0.0
        p[:, :, -top:] = got[:, :, :0:-1]
    return p.reshape(p.shape[:3] + theta.shape)


def _harmonics(p, m, phi, diff, single):
    """p e^(i m phi), and the first and second derivatives with respect to theta and phi in new last axes"""
    with np.errstate(invalid="ignore"):
        angle = m * _turns(phi)
        turn = np.cos(angle) + 1j * np.sin(angle)
        kind = np.complex64 if single else np.complex128
        y = np.asarray(p[0] * turn)
        if diff == 0:
            return y.astype(kind)
        dy = np.asarray(p[1] * turn)
        grad = np.empty(y.shape + (2,), kind)
        # (+ 0: SciPy's zeros among the derivatives have no sign)
        grad[..., 0], grad[..., 1] = dy + 0, 1j * m * y + 0
        if diff == 1:
            return y.astype(kind), grad
        hess = np.empty(y.shape + (2, 2), kind)
        hess[..., 0, 0] = p[2] * turn + 0
        hess[..., 0, 1] = hess[..., 1, 0] = 1j * m * dy + 0
        # (as floats: the square of a large order is no int64)
        hess[..., 1, 1] = 0.0 - np.asarray(m, float) ** 2 * y
        return y.astype(kind), grad, hess


def sph_harm_y(n, m, theta, phi, diff_n):
    diff = _order(diff_n)
    n, m = _integers("sph_harm_y", (n, m))
    (theta, phi), single = _angles("sph_harm_y", (theta, phi))
    _broadcast((n, m, theta, phi), 2, diff)
    # (the longitudes cost nothing but their sines)
    p = _legendre(n, m, theta, np.broadcast_shapes(n.shape, m.shape, theta.shape), diff)
    r = _harmonics(p, m, phi, diff, single)
    if n.size and n.min() < 0 and not np.isfinite(phi).all():
        # (a negative degree is 0 whatever the longitude; an order above the degree isn't)
        for d, y in enumerate((r,) if diff == 0 else r):
            y[np.broadcast_to(n < 0, y.shape[:y.ndim - d])] = 0
    return r


def sph_legendre_p(n, m, theta, diff_n):
    diff = _order(diff_n)
    n, m = _integers("sph_legendre_p", (n, m))
    (theta,), _ = _angles("sph_legendre_p", (theta,))
    return _legendre(n, m, theta, _broadcast((n, m, theta), 1, diff), diff)


def _limits(n, m):
    if not isinstance(n, (int, np.integer)) or n < 0:
        raise ValueError("n must be a non-negative integer.")
    return int(n), index(abs(m))


def sph_harm_y_all(n, m, theta, phi, diff_n):
    n, m = _limits(n, m)
    diff = _order(diff_n, "2", table=True)
    (theta, phi), single = _angles("sph_harm_y_all", (theta, phi))
    shape = np.broadcast_shapes(theta.shape, phi.shape)
    p = _table(n, m, theta.reshape((1,) * (len(shape) - theta.ndim) + theta.shape), diff)
    orders = np.concatenate([np.arange(m + 1), np.arange(-m, 0)])
    return _harmonics(p, orders.reshape((-1,) + (1,) * len(shape)), phi, diff, single)


def sph_legendre_p_all(n, m, theta, diff_n):
    n, m = _limits(n, m)
    diff = _order(diff_n, table=True)
    (theta,), single = _angles("sph_legendre_p_all", (theta,))
    p = _table(n, m, theta, diff)
    return p.astype(np.float32) if single else p
