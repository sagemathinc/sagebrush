"""scipy.linalg.lapack for Sagebrush: of SciPy's low-level LAPACK functions, strsen, dtrsen, ctrsen and ztrsen, which
reorder a Schur form and say how sensitive the leading eigenvalues are, and the queries of their work space, ?trsen_lwork.

Arguments, results and messages are SciPy 1.18's.  Differences: a T that isn't a square Schur form, or that has infs or
NaNs, is a ValueError, where LAPACK returns numbers without a meaning; when a swap is refused (info = 1), nothing has
moved; sep is never above the last pivots of the equation it is estimated from, where LAPACK's can be far too large; strsen
and ctrsen compute in double precision.  A work space is only checked, not used."""

try:
    from _not_yet import missing as _missing
except ImportError:  # (this file under CPython, loaded by path: the plain AttributeError)
    def _missing(msg, name, mod):
        return AttributeError(msg)

import numpy as np
from scipy.linalg import _c_int, _flapack_error, _reuse, _selection

__all__ = []
_DTYPES = {"s": np.float32, "d": np.float64, "c": np.complex64, "z": np.complex128}


def __getattr__(name):
    raise _missing("module 'scipy.linalg.lapack' has no attribute %r" % name, name, __name__)


def _fail(name, condition, what, value):
    raise _flapack_error("(%s) failed for %s: %s:%s" % (condition, what, name, value))


def _matrices(name, select, t, q, given_q):
    """the selection as numbers, T and Q as the wrapper casts them"""
    dt = _DTYPES[name[0]]
    t = np.asarray(t, dtype=dt) if np.asarray(t).dtype.kind != "c" else np.asarray(t).astype(dt)
    if t.ndim != 2 or t.shape[0] != t.shape[1]:
        raise ValueError("%s: `t` must be a square matrix, not of shape %s" % (name, t.shape))
    n = len(t)
    if given_q:
        q = np.asarray(q)
        q = q.astype(dt) if q.dtype.kind in "cO" and q.ndim else q if q.dtype == dt else np.array(q, dtype=dt)
        if q.ndim == 0:
            raise ValueError("0-th dimension must be %d but got 0 (not defined).\n" % n)
        if q.ndim != 2:
            raise ValueError("%s: `q` must be a square matrix, not of shape %s" % (name, q.shape))
        for i in (0, 1):
            if q.shape[i] != n:
                raise ValueError("_flapack._flapack.%s: failed to create array from the 3rd argument `q` -- %d-th dimension "
                                 "must be fixed to %d but got %d" % (name, i, n, q.shape[i]))
    if n == 0:
        raise ValueError("unexpected array size: new_size=1, got array with arr_size=0\n")
    return _selection(select, n, name), t, q


def _selected(t, select):
    """What a selection moves: of a complex pair of a real form both, if one is selected."""
    select = [bool(s) for s in select]
    if t.dtype.kind != "c":
        for i in np.flatnonzero(np.diag(t, -1)).tolist():
            select[i] = select[i + 1] = select[i] or select[i + 1]
    return select


def _job(name, job):
    if isinstance(job, (list, tuple)) and job:
        job = job[0]
    if not isinstance(job, (str, bytes)):
        raise TypeError("_flapack.%s() 1st keyword (job) can't be converted to character -- expected "
                        "str|bytes|sequence-of-str-or-bytes, got %s instance" % (name, type(job).__name__))
    job = (job.decode("latin-1") if isinstance(job, bytes) else job)[:1]
    if job not in ("N", "E", "V", "B"):
        _fail(name, "job=='N'||job=='E'||job=='V'||job=='B'", "1st keyword job", "job='%s'" % job)
    return job


def _space(name, job, n, m):
    """the least lwork and liwork"""
    pairs = m * (n - m)
    if job == "N":
        return (n if name[0] in "sd" else 1), 1
    return max(1, pairs if job == "E" else 2 * pairs), 1 if job == "E" else max(1, pairs)


def _trsen(name, select, t, q, job, wantq, lwork, liwork, overwrite_t, overwrite_q):
    select, t0, q0 = _matrices(name, select, t, q, True)
    n, real = len(t0), name[0] in "sd"
    job = _job(name, job)
    wantq = bool(wantq) if isinstance(wantq, str) else _c_int(wantq, "_flapack.%s() 2nd keyword (wantq)" % name) != 0
    sizes = []
    for k, (size, default, what) in enumerate(((lwork, max(1, n), "3rd keyword"), (liwork, 1, "4th keyword"))[:1 + real]):
        word = ("lwork", "liwork")[k]
        size = default if size is None else _c_int(size, "_flapack.%s() %s (%s)" % (name, what, word))
        if size != -1 and size < 1:
            _fail(name, "%s == -1 || %s >= 1" % (word, word), "%s %s" % (what, word), "%s=%d" % (word, size))
        sizes.append(size)
    select = _selected(t0, select.tolist())
    m, info, s, sep = sum(select), 0, 0.0, 0.0
    least = _space(name, job, n, m)
    ts, qs, w = t0, q0, np.zeros(n, dtype=np.complex128)
    if -1 not in sizes:
        short = [i for i, size in enumerate(sizes) if size < least[i]]
        if short:
            info = (-15 if real else -14) - 2 * short[0]
        else:
            from _packs import linear_schur_reorder as _side
            double = np.float64 if real else np.complex128
            ts, qs, w, s, sep, info = _side.trsen(select, t0.astype(double), q0.astype(double) if wantq else None, job)
            qs = q0 if qs is None else qs
    out = [np.array(x, dtype=t0.dtype, order="F") for x in (ts, qs)]
    ts = _reuse(t, out[0], overwrite_t) if isinstance(t, np.ndarray) else out[0]
    qs = _reuse(q, out[1], overwrite_q) if isinstance(q, np.ndarray) else out[1]
    w = (w.real.astype(t0.dtype), w.imag.astype(t0.dtype)) if real else (w.astype(t0.dtype),)
    return (ts, qs, *w, m, s, sep, info)


def _trsen_lwork(name, select, t, job):
    select, t, _ = _matrices(name, select, t, None, False)
    m = sum(_selected(t, select.tolist()))
    lwork, liwork = _space(name, _job(name, job), len(t), m)
    return (float(lwork), liwork, 0) if name[0] in "sd" else (complex(lwork), 0)


def strsen(select, t, q, job="B", wantq=1, lwork=None, liwork=None, overwrite_t=0, overwrite_q=0):
    """ts, qs, wr, wi, m, s, sep, info: dtrsen for float32."""
    return _trsen("strsen", select, t, q, job, wantq, lwork, liwork, overwrite_t, overwrite_q)


def dtrsen(select, t, q, job="B", wantq=1, lwork=None, liwork=None, overwrite_t=0, overwrite_q=0):
    """ts, qs, wr, wi, m, s, sep, info: the real Schur form q @ t @ q.T with the eigenvalues where `select` is not 0
    first (of a complex pair both, if one is selected).

    m is their number, wr + 1j * wi the eigenvalues in the new order.  s, the reciprocal condition number of the mean
    of the first m, is computed for job 'E' and 'B'; sep, an estimate of the separation of the two groups, on which the
    first m columns of qs depend, for 'V' and 'B'; for 'N' neither.  lwork and liwork must be at least what dtrsen_lwork
    says, else info is -15 or -17 and nothing is done, as in LAPACK."""
    return _trsen("dtrsen", select, t, q, job, wantq, lwork, liwork, overwrite_t, overwrite_q)


def ctrsen(select, t, q, job="B", wantq=1, lwork=None, overwrite_t=0, overwrite_q=0):
    """ts, qs, w, m, s, sep, info: ztrsen for complex64."""
    return _trsen("ctrsen", select, t, q, job, wantq, lwork, None, overwrite_t, overwrite_q)


def ztrsen(select, t, q, job="B", wantq=1, lwork=None, overwrite_t=0, overwrite_q=0):
    """ts, qs, w, m, s, sep, info: as dtrsen, for a complex upper triangular t and a unitary q."""
    return _trsen("ztrsen", select, t, q, job, wantq, lwork, None, overwrite_t, overwrite_q)


def strsen_lwork(select, t, job="B"):
    """work, iwork, info: the least lwork and liwork of strsen."""
    return _trsen_lwork("strsen_lwork", select, t, job)


def dtrsen_lwork(select, t, job="B"):
    """work, iwork, info: the least lwork and liwork of dtrsen."""
    return _trsen_lwork("dtrsen_lwork", select, t, job)


def ctrsen_lwork(select, t, job="B"):
    """work, info: the least lwork of ctrsen."""
    return _trsen_lwork("ctrsen_lwork", select, t, job)


def ztrsen_lwork(select, t, job="B"):
    """work, info: the least lwork of ztrsen."""
    return _trsen_lwork("ztrsen_lwork", select, t, job)


try:
    __import__("_not_yet").install(__name__)
except ImportError:  # (this file under CPython, loaded by path: no hook to install)
    pass
