"""scipy.special's wofz, dawsn and voigt_profile, erf, erfc, erfcx and erfi at complex arguments, and fresnel, over the
kernel of engine/algo-special-faddeeva: each real and imaginary part is the nearest double, or next to it."""

import numpy as np
import _algos

_REAL = {"erf": 1, "erfc": 2, "erfcx": 3, "erfi": 4, "dawsn": 5}

_ZERO = {"erf": lambda x, y: np.where(x * x > 750, 0.0, y), "erfc": lambda x, y: np.where(x == 0, -y, 0.0), "dawsn": lambda x, y: -y}


# (the values the kernel is given at once, as in engine/algos-special/src/faddeeva.rs: so the memory of its module doesn't grow
# with the arrays)
_BLOCK = 32768


def _call(op, *arrays):
    n, out = arrays[0].size, None
    for i in range(0, n or 1, _BLOCK):
        got = _algos.call("special", "faddeeva", tuple(np.ascontiguousarray(a[i:i + _BLOCK], dtype=np.float64) for a in arrays), (op,))
        if type(got) is int:  # (the kernel has no errors of its own)
            raise RuntimeError("scipy.special: the kernel of the error functions refused its arguments")
        if n <= _BLOCK:
            return got
        if out is None:
            out = tuple(np.empty(n) for _ in got)
        for whole, part in zip(out, got):
            whole[i:i + _BLOCK] = part
    return out


def values(name, columns):
    """The values of a function of scipy.special at its flat columns of arguments, all float64 or all complex128: an array
    for each result."""
    x = columns[0]
    if name == "voigt_profile":
        return _call(7, *columns)
    if name == "fresnel":
        return _call(6, x)
    if x.dtype.kind != "c":
        return _call(_REAL[name], x)
    re, im = _call(0 if name == "wofz" else _REAL[name], x.real, x.imag)
    if name in _ZERO:
        # (on the real axis the imaginary part is 0, with the sign SciPy gives it)
        axis = x.imag == 0
        im[axis] = _ZERO[name](x.real[axis], x.imag[axis])
    z = np.empty(x.shape, dtype=np.complex128)
    z.real, z.imag = re, im
    return (z,)
