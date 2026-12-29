"""The kernels of engine/algo-linear-schur-reorder: a Schur form with its eigenvalues in another order, for
scipy.linalg.schur(sort=...), scipy.linalg.lapack's ?trsen and MATLAB's ordschur and ordeig.

T and Q are float64 or complex128 matrices here; the callers convert."""

import numpy as np
import _algos

# the kernels' own errors, in their order (engine/algos-linear/src/schur_reorder.rs)
NOT_FINITE, NOT_SCHUR, NOT_UNITARY, REFUSED, INACCURATE, OVERFLOW, CUTS_BLOCK = range(7)
SAYS = ("the matrices must not contain infs or NaNs",
        "T is not a Schur form (upper triangular; for a real one, with 2-by-2 blocks on the diagonal)",
        "the Schur vectors are not orthonormal",
        "the eigenvalues can't be separated well enough to be reordered",
        "the reordered form is inaccurate",
        "the result has numbers beyond the range of doubles",
        "the leading part ends inside a 2-by-2 block")


class Failed(Exception):
    """A kernel's own error: its number, and what it says."""

    def __init__(self, error):
        self.error = error
        super().__init__(SAYS[error])


def _call(kernel, arrays, numbers):
    got = _algos.call("linear", kernel, arrays, numbers)
    if type(got) is int:
        raise Failed(-10 - got)  # (own errors are counted down from -10: engine/algo-host)
    return got


def _columns(a, complex_):
    """a matrix as the kernels take it: by columns, a complex one as pairs"""
    if not complex_:
        return np.ascontiguousarray(a.T, dtype=np.float64)
    out = np.empty(a.shape + (2,))
    out[..., 0], out[..., 1] = a.real.T, a.imag.T
    return out


def _complex(pairs):
    out = np.empty(pairs.shape[:-1], dtype=np.complex128)
    out.real, out.imag = pairs[..., 0], pairs[..., 1]
    return out


def _matrix(a):
    """a matrix the kernels gave, in Fortran order as LAPACK's are"""
    return (_complex(a) if a.ndim == 3 else a).T


def reorder(t, q, keys, clusters=False):
    """T', Q' = Q W, the eigenvalues in their new order and how many the first group has.  keys: a number for each
    eigenvalue; those not 0 come first or, with clusters, those with the largest number.  q None: I."""
    complex_ = "c" in (t.dtype.kind, "f" if q is None else q.dtype.kind)
    t, q, w, more = _call("schur-reorder", (_columns(t, complex_), None if q is None else _columns(q, complex_),
                                            np.array(keys, dtype=np.float64)), (len(t), complex_, clusters))
    return _matrix(t), _matrix(q), _complex(w), int(more[0])


def eigenvalues(t):
    """The eigenvalues of a Schur form in the order of its diagonal, complex."""
    complex_ = t.dtype.kind == "c"
    return _complex(_call("schur-reorder-eigenvalues", (_columns(t, complex_),), (len(t), complex_))[0])


def condition(t, m):
    """The first m eigenvalues of a Schur form: their mean, the reciprocal condition number s of the mean, an estimate
    of the separation sep from the others, and the 1-norm of T."""
    complex_ = t.dtype.kind == "c"
    re, im, s, sep, norm = _call("schur-reorder-condition", (_columns(t, complex_),), (len(t), complex_, m))[0].tolist()
    return complex(re, im), s, sep, norm


def trsen(select, t, q, job):
    """LAPACK's xTRSEN: T', Q', the eigenvalues, s, sep and info.  s and sep are 0 if `job` doesn't ask for them."""
    # (Q may be any matrix here, and one in single precision isn't orthonormal to double: so it is multiplied afterwards)
    try:
        ts, u, w, m = reorder(t, None, select)
    except Failed as e:
        if e.error != REFUSED:
            raise ValueError(str(e)) from None
        # (nothing moved: T and Q as they were are a Schur form still)
        return t, q, eigenvalues(t), 0.0, 0.0, 1
    s = sep = 0.0
    if job != "N":
        try:
            _, s, sep, _ = condition(ts, m)
        except Failed as e:
            raise ValueError(str(e)) from None
    return ts, None if q is None else q @ u, w, s if job in "EB" else 0.0, sep if job in "VB" else 0.0, 0


# ------------------------------------------------------------------ MATLAB's

def _matlab_matrix(m, x, name):
    m._need_float(x, name)
    a = m._mat(x)
    if a.shape[0] != a.shape[1]:
        raise m._err(name + ": the Schur form must be a square matrix.")
    return a


def _matlab_call(m, name, f, *args):
    try:
        return f(*args)
    except Failed as e:
        raise m._err("%s: %s." % (name, e)) from None


def matlab_ordeig(T):
    """E = ordeig(T): the eigenvalues of a Schur form in the order of its diagonal"""
    import _matlab as m
    w = _matlab_call(m, "ordeig", eigenvalues, _matlab_matrix(m, T, "ordeig"))
    return m._unmat(w.reshape(-1, 1))


# (the disks are open here and closed in SciPy)
_KEYWORDS = {"lhp": lambda w: w.real < 0, "rhp": lambda w: w.real >= 0, "udi": lambda w: abs(w) < 1,
             "udo": lambda w: abs(w) >= 1}


def matlab_ordschur(nargout, U, T, order):
    """[US, TS] = ordschur(U, T, select), (U, T, keyword) or (U, T, clusters)"""
    import _matlab as m
    if nargout > 2:
        raise m._err("Too many output arguments.")
    t, u = _matlab_matrix(m, T, "ordschur"), _matlab_matrix(m, U, "ordschur")
    if t.shape != u.shape:
        raise m._err("ordschur: U and T must be square matrices of the same size.")
    clusters = False
    if m._istext(order):
        word = m._text(order).lower()
        if word not in _KEYWORDS:
            raise m._err("ordschur: the keyword must be 'lhp', 'rhp', 'udi' or 'udo'.")
        keys = _KEYWORDS[word](_matlab_call(m, "ordschur", eigenvalues, t))
    else:
        if not m._isnumlike(order) or m._numel(order) != len(t):
            raise m._err("ordschur: SELECT or CLUSTERS must be a vector with an element for each eigenvalue.")
        clusters = m.class_(order) != "logical"
        keys = m._farr(order).reshape(-1)
        if keys.dtype.kind == "c" or not (np.isfinite(keys) & (keys >= 0) & (keys == np.floor(keys))).all():
            raise m._err("ordschur: CLUSTERS must be a vector of positive integers.")
    # (U in single precision isn't orthonormal to double)
    single = "single" in (m.class_(U), m.class_(T))
    if single:
        size = np.linalg.norm(u.conj().T @ u - np.eye(len(u)))
        if not size <= 100 * len(u) * 2.0**-24:
            raise m._err("ordschur: %s." % SAYS[NOT_UNITARY])
    ts, us, *_ = _matlab_call(m, "ordschur", reorder, t, None if single else u, keys, clusters)
    us = m._unmat(u @ us if single else us)
    return [us, m._unmat(ts)] if nargout == 2 else us
