"""Polynomial fits whose coefficients would lose digits, over the kernels of engine/algo-polyfit-lsq-polyfit: for
numpy.polyfit and numpy.polynomial's fits (`refit`), and MATLAB's polyfit and polyval (`matlab_fit`, `matlab_delta`).

The kernel computes in twice the precision of doubles, and in 1280 bits where that isn't enough, so its coefficients are those of
the least-squares fit to the last digit or so.  A solution in doubles has an error of about its condition number times 1e-16:
the callers use it where that is good, and ask here where it isn't.  Where this differs from NumPy 2.5.1:
- an ill-conditioned fit that isn't cut has the digits NumPy's loses, and so has its covariance;
- the covariance for complex x is that of the conjugate transpose, inv(A* A): NumPy leaves out the conjugate, and its
  "variances" are complex numbers.
"""

import numpy as np
import _algos

_BASES = {"vander": 0, "polyvander": 0, "chebvander": 1, "legvander": 2, "lagvander": 3, "hermvander": 4, "hermevander": 5}


def _parts(a):
    """The real parts of an array as the kernel takes them, and the imaginary ones or None."""
    a = np.asarray(a)
    if a.dtype.kind == "c":
        return np.array(a.real, dtype=np.float64, order="C"), np.array(a.imag, dtype=np.float64, order="C")
    return np.array(a, dtype=np.float64, order="C"), None


def _whole(a, is_complex):
    """A result: its first axis has the real and the imaginary parts if it is complex."""
    return a[0] + 1j * a[1] if is_complex else a


def refit(vander, degrees, x, y, w, rcond, cov=False):
    """The fit sum c_j B_j(x) to y, a column of y each, by NumPy's rule: (c, residual sums, singular values, base of the
    covariance or None, its factors).  c has a row for each degree up to the highest, the lowest first, and so has the base.

    None if the problem isn't one for the kernel (complex weights, values that aren't finite), or its answer is
    no better than the caller's: a rank that is another, or digits it can't vouch for."""
    basis = _BASES.get(getattr(vander, "__name__", None))
    if basis is None or x.dtype.char not in "fdFD" or y.dtype.char not in "fdFD" or w is not None and w.dtype.char not in "fd":
        return None
    if not (np.isfinite(x).all() and np.isfinite(y).all() and (w is None or np.isfinite(w).all())):
        return None
    degrees = np.asarray(degrees, dtype=np.uint32)
    p, n, columns = len(degrees), int(degrees.max()), 1 if y.ndim == 1 else y.shape[1]
    is_complex = "c" in (x.dtype.kind, y.dtype.kind)
    used = len(x) if w is None else int(np.count_nonzero(w))
    kind = 0 if not cov else 2 if cov == "unscaled" else 1
    got = _algos.call("polyfit", "polyfit",
                      (*_parts(x), *_parts(y.T), None if w is None else _parts(w)[0], degrees),
                      (basis, rcond, columns, kind, used, n, p))
    if type(got) is int:
        return None
    c, (rank, precise), s, residuals, *rest = got
    if not precise or rank != p or kind and not rest:
        return None
    c = _whole(c, is_complex)
    base, factor = (_whole(rest[0], is_complex), rest[1]) if rest else (None, None)
    if base is not None and x.dtype.kind != "c":
        base = base.real
    return c[0].copy() if y.ndim == 1 else c.T.copy(), residuals, s, base, factor


def matlab_fit(x, y, n, normalize):
    """[p, S, mu] = polyfit(x, y, n) of two 1-D arrays: (p, R with a positive diagonal, normr, rsquared, mu, whether p is badly
    determined by the data), or None if the kernel can't vouch for p's digits."""
    is_complex = "c" in (x.dtype.kind, y.dtype.kind)
    got = _algos.call("polyfit", "matlab-polyfit", (*_parts(x), *_parts(y)), (n, bool(normalize)))
    if type(got) is int:
        return None
    p, r, (_, normr, rsquared, re, im, sd, deficient, ill, equal, precise) = got
    if deficient or equal or not precise:
        return None
    mean = complex(re, im) if im else float(re)
    return _whole(p, is_complex), _whole(r, is_complex).T, float(normr), float(rsquared), (mean, float(sd)), bool(ill)


def matlab_delta(p, x, r, df, normr, mu, single):
    """delta of [y, delta] = polyval(p, x, S, mu) at the 1-D array x, or None if S.R has too few digits left for one
    (`single`: S.R was rounded to single)."""
    mean = complex(mu[0])
    got = _algos.call("polyfit", "polyval-delta", (*_parts(p), *_parts(x), *_parts(r.T)),
                      (df, normr, mean.real, mean.imag, mu[1]))
    if type(got) is int:
        return None
    delta, error = got
    # (the kernel's estimate is for an R rounded to double)
    if single:
        error = error * 2.0 ** 29
    return None if np.any(error > 1e-2 * delta) else delta
