"""Fresnel integrals of complex argument, the modified ones and the complex zeros, for scipy.special, over the kernels of
engine/algo-airy-fresnel.  Each real and imaginary part is the double nearest to the exact value, or next to it."""

import numpy as np
import _algos


# The most values of one call (engine/algos-airy/src/fresnel.rs, BLOCK).
_BLOCK = 4096


def _rows(kernel, n, count, arguments):
    """count complex rows of n values, computed in blocks; arguments(i, j): the arrays and numbers for values i to j - 1"""
    out = [np.empty(n, dtype=np.complex128) for _ in range(count)]
    for i in range(0, n, _BLOCK):
        j = min(i + _BLOCK, n)
        got = _algos.call("airy", kernel, *arguments(i, j))
        if isinstance(got, int):  # (no such zero is known: engine/algo-airy-fresnel/SPEC.md)
            raise NotImplementedError("scipy.special: a zero of the Fresnel integrals could not be certified")
        for z, re, im in zip(out, got[::2], got[1::2]):
            # (not re + 1j*im, which loses infinities and the signs of zeros)
            z.real[i:j] = re
            z.imag[i:j] = im
    return out


def fresnel(z):
    """(S, C) at each number of the complex128 row z"""
    return _rows("fresnel", z.size, 2, lambda i, j: ((z.real[i:j].copy(), z.imag[i:j].copy()), ()))


def modfresnelp(x):
    """(F+, K+) at each number of the float64 row x"""
    return _rows("fresnel_modified", x.size, 2, lambda i, j: ((x[i:j].copy(),), ()))


def modfresnelm(x):
    """(F-, K-), the conjugates of (F+, K+) at a real x"""
    f, k = modfresnelp(x)
    return f.conj(), k.conj()


def _count(nt):
    # (SciPy's check: a whole number of any type, 2.0 too, but no array; and its messages for what is no real number)
    if nt is None:
        raise TypeError("must be real number, not NoneType")
    if isinstance(nt, (str, bytes, complex)):
        raise TypeError("ufunc 'floor' not supported for the input types, and the inputs could not be safely coerced to "
                        "any supported types according to the casting rule ''safe''")
    if np.floor(nt) != nt or nt <= 0 or not np.isscalar(nt):
        raise ValueError("Argument must be positive scalar integer.")
    return int(nt)


def _zeros(cosine, n):
    return _rows("fresnel_zeros", n, 1, lambda i, j: ((), (cosine, i + 1, j - i)))[0]


def fresnel_zeros(nt):
    n = _count(nt)
    return _zeros(0, n), _zeros(1, n)


def fresnelc_zeros(nt):
    return _zeros(1, _count(nt))


def fresnels_zeros(nt):
    return _zeros(0, _count(nt))
