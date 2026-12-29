"""Eigenvalues of a matrix polynomial A0 + x A1 + ... + x^d Ad, over the kernel of engine/algo-spectra-polyeig.

MATLAB's polyeig (lib/_matlab_linalg.py) calls it.  The problem is scaled, the zero and infinite eigenvalues that A0 and
Ad show are split off, the rest goes through QZ, and pairs with a large backward error are improved on the polynomial.
"""

from collections import namedtuple

import numpy as np
import _algos

# z: the d n eigenvalues, by ascending abs(z), then angle, infinite ones (inf + 0j) last.  x: n x d n, their vectors, of
# 2-norm 1.  condition: of each eigenvalue as a point (alpha : beta), so a number for 0 and infinity too; or None.
# error: the largest backward error.  The marks (engine/algo-spectra-polyeig/SPEC.md, "Result"): singular: det P(x) may be 0
# for every x, and then the eigenvalues are arbitrary; complete: they fit det P as a set; blind: at some sizes of x that couldn't be tested
Result = namedtuple("Result", "z x condition error singular complete blind")

_ERRORS = (
    "the problem is too large",
    "the input must not contain Inf or NaN",
    "all coefficient matrices are zero, so every number is an eigenvalue",
    "the sizes of the coefficient matrices are too far apart for double precision",
    "the QZ algorithm did not give an accurate result",
)


def _complex(pairs):
    z = np.empty(pairs.shape[:-1], np.complex128)
    z.real, z.imag = pairs[..., 0], pairs[..., 1]
    return z


def solve(coefficients, condition=False):
    """The Result for A0, ..., Ad (d >= 1), n x n matrices of floats or complex numbers; ValueError where there is none."""
    d, n = len(coefficients) - 1, len(coefficients[0])
    if n == 0:
        return Result(np.zeros(0), np.zeros((0, 0)), np.zeros(0) if condition else None, 0.0, False, True, False)
    a = np.stack([np.asarray(c).T for c in coefficients])
    # (zero imaginary parts everywhere: the real problem, which gives exact conjugate pairs)
    pairs = np.iscomplexobj(a) and bool(np.any(a.imag))
    a = np.stack([a.real, a.imag], axis=-1) if pairs else a.real
    a = np.ascontiguousarray(a, dtype=np.float64).reshape(-1)
    got = _algos.call("spectra", "polyeig", (a,), (n, d, pairs, bool(condition)))
    if type(got) is int:
        raise ValueError(_ERRORS[-10 - got])
    z, x, s, (error, singular, complete, blind) = got
    return Result(_complex(z), _complex(x).T, s if condition else None, float(error), bool(singular), bool(complete), bool(blind))
