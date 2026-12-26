"""The Airy functions of scipy.special and MATLAB mode, over the kernels of engine/algo-airy-airy.

Each real and imaginary part is right to within 0.502 units in its last place, next to zeros and for large arguments
too (engine/algo-airy-airy/SPEC.md, which lists where SciPy 1.18.1 differs).
"""

import numpy as np
import _algos


def _floats(a):
    """the numbers of an array in a row, as the kernels take them"""
    return np.ascontiguousarray(a, dtype=np.float64).reshape(-1)


def _parts(z):
    """real and imaginary parts, the latter None for real numbers"""
    return (_floats(z.real), _floats(z.imag)) if z.dtype.kind == "c" else (_floats(z), None)


def _complex(re, im):
    # (not re + 1j*im, which makes a NaN of an infinite part)
    z = np.empty(re.shape, dtype=np.complex128)
    z.real = re
    z.imag = im
    return z


def _done(got):
    if type(got) is int:
        raise ValueError("Airy functions: the kernel refused the arguments")
    return got


def airy(z, scaled=False):
    """(Ai, Ai', Bi, Bi') at the numbers of an array, float64 or complex128 in a row; scaled: as scipy.special.airye"""
    got = _done(_algos.call("airy", "airy", _parts(z), (bool(scaled),)))
    return tuple(got) if len(got) == 4 else tuple(_complex(*got[i:i + 2]) for i in (0, 2, 4, 6))


def one(k, z, scaled):
    """MATLAB's airy(k, z, scaled) in a row; real for real z, but for the scaled Ai and Ai' where some z < 0"""
    re, im = _done(_algos.call("airy", "airy-one", _parts(z), (k, bool(scaled))))
    if z.dtype.kind == "c" or scaled and k < 2 and bool(np.any(z < 0)):
        return _complex(re, im)
    return re


def itairy(x):
    """the integrals from 0 to x of Ai(t), Bi(t), Ai(-t) and Bi(-t), in a row"""
    return tuple(_done(_algos.call("airy", "airy-integrals", (_floats(x),), ())))


def zeros(nt, bi):
    """the first nt zeros of Ai (Bi) and of its derivative, the function at the latter, the derivative at the former"""
    return tuple(_done(_algos.call("airy", "airy-zeros", (), (nt, bool(bi)))))
