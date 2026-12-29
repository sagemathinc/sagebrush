"""Interpolative decompositions with SciPy 1.18's calls: a matrix from a few of its own columns.

A[:, idx[k:]] is about A[:, idx[:k]] @ proj.  The columns come from the strong rank-revealing QR factorization of
Gu and Eisenstat (SIAM J. Sci. Comput. 17, 1996), so every entry of proj is at most 2, where SciPy's can be large.
The matrix itself is used, not a random sketch: the same call gives the same answer.
A LinearOperator is made into its matrix first, but in estimate_spectral_norm."""
try:
    from _not_yet import missing as _missing
except ImportError:  # (this file under CPython, loaded by path: the plain AttributeError)
    def _missing(msg, name, mod):
        return AttributeError(msg)
import numpy as np

__all__ = []

# (SciPy's other names here, as in scipy/linalg.py)
_NOT_YET = ("estimate_spectral_norm_diff", "id_to_svd", "svd")


def __getattr__(name):
    msg = "module 'scipy.linalg.interpolative' has no attribute %r" % name
    raise _missing(msg, name, __name__)


def __dir__():
    return sorted(list(globals()) + list(_NOT_YET))


def interp_decomp(A, eps_or_k, rand=True, rng=None):
    """An interpolative decomposition of A: (k, idx, proj) for a precision eps_or_k < 1, (idx, proj) for a rank from 1 on.

    The precision is relative to the longest column, as in SciPy: k is the number of diagonal entries |R_ii| > eps |R_11|
    in QR with column pivoting. rand and rng are accepted, and change nothing."""
    from _packs import leastsq_strong_rrqr_id as _side
    return _side.interp_decomp(A, eps_or_k, rand, rng)


def estimate_rank(A, eps, rng=None):
    """The rank of A to the relative precision eps, by the rule of interp_decomp; SciPy's estimate is mostly some 8 higher."""
    from _packs import leastsq_strong_rrqr_id as _side
    return _side.estimate_rank(A, eps, rng)


def estimate_spectral_norm(A, its=20, rng=None):
    """The 2-norm of a matrix or LinearOperator, from below, by its steps of the power method."""
    from _packs import leastsq_strong_rrqr_id as _side
    return _side.estimate_spectral_norm(A, its, rng)


def _known(a):
    if a.dtype != np.float64 and a.dtype != np.complex128:
        raise ValueError("invalid input dtype (input must be float64 or complex128)")
    return a


def _columns(first, rest, idx):
    """[first, rest] with column j at idx[j]"""
    idx = np.asarray(idx)
    k, n = first.shape[1], len(idx)
    a = np.empty((first.shape[0], n), dtype=np.result_type(first, rest))
    a[:, idx[:k]] = first
    a[:, idx[k:]] = rest
    # (SciPy leaves the columns that a list with gaps doesn't name as they are)
    if n != k + rest.shape[1] or np.unique(idx % max(n, 1)).size != n:
        raise ValueError("idx must be a permutation of the column numbers")
    return a


def reconstruct_interp_matrix(idx, proj):
    """The k x n matrix P with A about A[:, idx[:k]] @ P."""
    return _columns(np.eye(proj.shape[0]), _known(proj), idx)


def reconstruct_matrix_from_id(B, idx, proj):
    """A from its chosen columns B = A[:, idx[:k]] and proj."""
    B = _known(np.atleast_2d(B))
    return _columns(B, B @ np.asarray(proj), idx)


def reconstruct_skel_matrix(A, k, idx):
    """The chosen columns, A[:, idx[:k]]."""
    return A[:, idx[:k]]


try:
    __import__("_not_yet").install(__name__)
except ImportError:  # (this file under CPython, loaded by path: no hook to install)
    pass
