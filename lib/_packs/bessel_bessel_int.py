"""The Bessel functions J, Y, I and K of real order and argument (engine/algo-bessel-bessel-int): the values behind
scipy.special's jv, yv, iv, kv, their scaled forms and those of fixed order, and MATLAB's besselj, bessely, besseli
and besselk."""

import numpy as np
import _algos

# (the places of engine/algos-bessel/src/bessel_int.rs' two tables; i_limit and k_limit are ive and kve with their
# limit 0 at infinity, as i0e, i1e, k0e and k1e have it)
_SCIPY = {"jv": 0, "yv": 1, "iv": 2, "kv": 3, "ive": 4, "kve": 5, "i_limit": 6, "k_limit": 7}
_MATLAB = {"besselj": 0, "bessely": 1, "besseli": 2, "besselk": 3}


def _pairs(orders, arguments):
    """the two arrays for the kernel, in C order, one of a single number as it is; and the shape they broadcast to"""
    v, x = np.asarray(orders, dtype=np.float64), np.asarray(arguments, dtype=np.float64)
    # (a single value, the usual call, without the work of broadcasting)
    shape = v.shape if v.shape == x.shape else x.shape if v.shape == () else np.broadcast_shapes(v.shape, x.shape)
    return [a.reshape(1) if a.size == 1 else np.ascontiguousarray(a if a.shape == shape else np.broadcast_to(a, shape)).reshape(-1)
            for a in (v, x)], shape


def values(which, orders, arguments):
    """the function named `which` in _SCIPY of each order and argument, broadcast together: a float64 array"""
    arrays, shape = _pairs(orders, arguments)
    return _algos.call("bessel", "bessel_int", arrays, (_SCIPY[which],))[0].reshape(shape)


def matlab(which, orders, arguments, scaled=False):
    """MATLAB's function `which` of real orders and arguments, broadcast together: a float64 array, or a complex128 one
    where a value isn't real"""
    arrays, shape = _pairs(orders, arguments)
    re, im = _algos.call("bessel", "bessel_int_matlab", arrays, (_MATLAB[which], bool(scaled)))
    if not im.any():
        return re.reshape(shape)
    # (part by part: re + 1j * im would make NaN of an infinite part)
    out = np.empty(re.size, dtype=np.complex128)
    out.real, out.imag = re, im
    return out.reshape(shape)
