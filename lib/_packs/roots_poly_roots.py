"""The roots of a polynomial by the kernel of engine/algo-roots-poly-roots: for numpy.roots, poly1d.roots,
numpy.polynomial.polynomial.polyroots and MATLAB's roots.

Each root is refined with the polynomial itself, in twice the precision, so it doesn't carry the error of the companion
matrix's eigenvalues, which NumPy returns: (x-1)^3 has the roots 1, 1, 1 here, and there 1.0000066 and 0.9999967+-5.7e-6j.
numpy._poly_roots asks it where the eigenvalues are not good roots, and gives it their order, which is NumPy's; and above
degree 75 (complex coefficients: 16), where NumPy's order depends on its BLAS: they have another order there."""

import numpy as np
import _algos


def roots(p, order=None):
    """The roots of p, highest power first, a vector of float32, float64, complex64 or complex128 with ends that aren't 0:
    complex, or None where the kernel gives no answer (NaN or an infinity in p, a root beyond the largest double).
    order: approximate roots, in whose order they come."""
    if p.dtype.name not in ("float32", "float64", "complex64", "complex128"):
        return None
    # arrays: the coefficients and the order wanted, real and imaginary parts (engine/algos-roots/src/poly_roots.rs)
    like = (None, None) if order is None else _parts(np.asarray(order, complex))
    got = _algos.call("roots", "poly_roots", (*_parts(p), *like), ())
    if type(got) is int:
        return None
    z = np.empty(len(got[0]), complex)
    z.real, z.imag = got
    return z


def _parts(a):
    """the real and imaginary parts as float64, None for the imaginary part of a real array"""
    if a.dtype.kind == "c":
        return np.ascontiguousarray(a.real, dtype=np.float64), np.ascontiguousarray(a.imag, dtype=np.float64)
    return np.ascontiguousarray(a, dtype=np.float64), None
