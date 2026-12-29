"""The generalized eigenproblem A x = lambda B x by the QZ algorithm, over the kernels of engine/algo-linear-qz.

Matrices are NumPy arrays of float64 or complex128, both of a pencil of the same type.  Eigenvalues are pairs (alpha, beta),
beta >= 0, and quotients w by SciPy's rule: beta = 0 is infinity, (0, 0) NaN.  A real Schur form's 2 x 2 blocks are LAPACK's
standard ones.  The order of the eigenvalues is not LAPACK's.
"""

import numpy as np
import _algos

# the kernels' errors (engine/algos-linear/src/qz.rs)
NOT_FINITE, NO_CONVERGENCE, OVERFLOW, INACCURATE, NOT_SCHUR = -10, -11, -12, -13, -14


class QZError(Exception):
    """a pencil the kernel gives no result for: `code` is one of the numbers above"""

    def __init__(self, code):
        super().__init__({NOT_FINITE: "the matrices must not contain infs or NaNs",
                          NO_CONVERGENCE: "the QZ iteration did not converge",
                          OVERFLOW: "a result is outside the range of double precision",
                          INACCURATE: "the result's residual is too large",
                          NOT_SCHUR: "the matrices are no generalized Schur form"}.get(code, "the kernel failed"))
        self.code = code


def _call(kernel, arrays, numbers):
    got = _algos.call("linear", kernel, arrays, numbers)
    if type(got) is int:
        raise QZError(got)
    return got


def _columns(m):
    # (the kernels take matrices by columns, complex ones as pairs of numbers)
    t = m.T
    if m.dtype.kind != "c":
        return np.ascontiguousarray(t, dtype=np.float64)
    out = np.empty((len(m), 2 * len(m)))
    out[:, 0::2], out[:, 1::2] = t.real, t.imag
    return out


def _complex(re, im):
    z = np.empty(re.shape, dtype=np.complex128)
    z.real, z.imag = re, im
    return z


def _matrix(m, is_complex):
    return _complex(m[:, 0::2], m[:, 1::2]).T if is_complex else m.T


def _pairs(rows):
    return _complex(rows[:, 0], rows[:, 1]), rows[:, 2].copy(), _complex(rows[:, 3], rows[:, 4])


def _vectors(m, alpha, is_complex):
    # a real pencil's, a column for each eigenvalue: a real array if all are real, as SciPy gives them
    if is_complex:
        return _matrix(m, True)
    v, first = m.T, np.nonzero(alpha.imag > 0)[0]
    if not len(first):
        return v
    out = v.astype(np.complex128)
    out.imag[:, first], out.imag[:, first + 1] = v[:, first + 1], -v[:, first + 1]
    out.real[:, first + 1] = v[:, first]
    return out


def eig(a, b, left=False, right=False):
    """(alpha, beta, w, left vectors or None, right vectors or None, whether the pencil can't be told from a singular one, whose
    eigenvalues are arbitrary).  The vectors are columns of 2-norm 1, the first of the largest entries real and positive."""
    is_complex = a.dtype.kind == "c"
    rows, singular, *vectors = _call("qz.eig", (_columns(a), _columns(b)), (len(a), is_complex, bool(left), bool(right)))
    alpha, beta, w = _pairs(rows)
    vectors = [_vectors(v, alpha, is_complex) for v in vectors]
    return alpha, beta, w, vectors.pop() if left else None, vectors.pop() if right else None, bool(singular[0])


def _form(got, is_complex):
    rows, singular, *factors = got
    return [_matrix(m, is_complex) for m in factors[:4]], *_pairs(rows), bool(singular[0])


def schur(a, b):
    """([S, T, Q, Z], alpha, beta, w, singular) with A = Q S Z*, B = Q T Z*."""
    is_complex = a.dtype.kind == "c"
    return _form(_call("qz.schur", (_columns(a), _columns(b)), (len(a), is_complex)), is_complex)


def reorder(s, t, q, z, clusters):
    """`schur` of a given form sorted so that rows with larger cluster numbers come first, and whether an exchange was refused:
    then the form is valid, but sorted only in part.  A pair of complex eigenvalues takes the larger of its two numbers."""
    is_complex = s.dtype.kind == "c"
    numbers = np.ascontiguousarray(clusters, dtype=np.uint32)
    got = _call("qz.reorder", (*(_columns(m) for m in (s, t, q, z)), numbers), (len(s), is_complex))
    return *_form(got[:6], is_complex), bool(got[6][0])


def ordeig(s, t):
    """(alpha, beta, w) of a quasi-triangular pair in the order of its diagonal"""
    return _pairs(_call("qz.ordeig", (_columns(s), _columns(t)), (len(s), s.dtype.kind == "c"))[0])
