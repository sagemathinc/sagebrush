"""The kernel of the dense singular value decomposition (engine/algo-linear-svd-dense): for numpy.linalg.svd and
scipy.linalg.svd of large matrices, and of complex ones."""

import numpy as np
import _algos

NONE, THIN, FULL = 0, 1, 2


def graded(s):
    """whether the singular values of one of the matrices span 2^30 or more: divide and conquer is accurate only beside the
    largest one, QR iteration keeps the digits of the small ones too (as far as the bidiagonal matrix has them)"""
    return bool(np.any(s[..., -1] < 2.0**-30 * s[..., 0]))


def decompose(a, vectors=THIN, qr=None):
    """The decomposition of each matrix of a stack (..., m, n), none of them empty, real or complex: (u, s, vh), or s alone
    for vectors=NONE, in double precision.  qr: True for QR iteration (LAPACK's gesvd), False for divide and
    conquer (gesdd), None for the second, and the first after it where `graded`.

    None if an entry is a NaN or an infinity, or if the iteration doesn't end (which was never seen)."""
    lead, (m, n) = a.shape[:-2], a.shape[-2:]
    cplx = a.dtype.kind == "c"
    if cplx:
        # (the kernel's complex numbers are two float64 beside each other)
        pairs = np.empty(a.shape + (2,))
        pairs[..., 0], pairs[..., 1] = a.real, a.imag
    else:
        pairs = np.ascontiguousarray(a, dtype=np.float64)
    count = a.size // (m * n)
    got = _algos.call("linear", "svd-dense", (pairs,), (count, m, n, cplx, vectors, bool(qr)))
    if type(got) is int:
        return None
    s = got[0].reshape(lead + (min(m, n),))
    if vectors == NONE:
        return s
    if qr is None and graded(s):
        return decompose(a, vectors, True)
    u, vh = (_joined(x) if cplx else x for x in got[1:])
    return u.reshape(lead + u.shape[1:]), s, vh.reshape(lead + vh.shape[1:])


def _joined(x):
    z = np.empty(x.shape[:-1] + (x.shape[-1] // 2,), dtype=np.complex128)
    z.real, z.imag = x[..., ::2], x[..., 1::2]
    return z
